"""
GPFIRE v3.0 — FastAPI Backend Server
Serves REST API endpoints, SQLite project persistence (with strict UNIQUE code upsert),
OpenPyXL Excel exports with live formulas, and bundled static web UI.
"""

from __future__ import annotations

import io
import json
import os
import re
import sqlite3
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from fastapi import FastAPI, File, HTTPException, Query, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.engines import (
    calculate_foam_demand,
    calculate_hydraulic_loss,
    calculate_pump_duty,
    filter_references,
    get_pipe_catalog,
)


def get_app_base_dir() -> Path:
    """Resolve writable directory next to the executable when frozen via PyInstaller."""
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parents[2]


def get_web_dir() -> Path:
    """Resolve bundled web/ folder for both PyInstaller (--add-data) and source runs."""
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        meipass_web = Path(getattr(sys, "_MEIPASS")) / "web"
        if meipass_web.exists():
            return meipass_web
    return get_app_base_dir() / "web"


BASE_DIR = get_app_base_dir()
WEB_DIR = get_web_dir()
DB_PATH = BASE_DIR / "green_pen_projects.db"
UPLOADS_DIR = BASE_DIR / "uploads"

ALLOWED_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".dwf", ".dwfx", ".pdf"}
MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024
SAFE_CODE_RE = re.compile(r"^[A-Z0-9][A-Z0-9_-]{0,63}$")
MIME_BY_EXT: Dict[str, str] = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".dwf": "model/vnd.dwf",
    ".dwfx": "model/vnd.dwfx",
    ".pdf": "application/pdf",
}

BRAND_CONFIG: Dict[str, Dict[str, str]] = {
    "GP": {
        "name": "GREEN PEN CONSULTANCY L.L.C.",
        "role": "Fire Protection Engineering Consultancy",
        "prefix": "GP-",
        "hex_primary": "14532D",
        "hex_tint": "ECFDF5",
    },
    "TEL": {
        "name": "TELE FIRE ELECTROMECHANICAL WORKS L.L.C.",
        "role": "Fire Protection Contracting & Systems",
        "prefix": "TEL-",
        "hex_primary": "991B1B",
        "hex_tint": "FEF2F2",
    },
}


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")


def get_db_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


def init_db() -> None:
    """Create schema, deduplicate legacy duplicate project codes keeping MAX(id), and add UNIQUE index."""
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with get_db_connection() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS projects (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_code TEXT NOT NULL,
                name TEXT NOT NULL,
                client TEXT DEFAULT '',
                consultant TEXT DEFAULT '',
                location TEXT DEFAULT '',
                revision TEXT DEFAULT 'Rev 00',
                review_status TEXT DEFAULT 'Draft',
                data_json TEXT DEFAULT '{}',
                updated_at TEXT NOT NULL
            )
            """
        )

        # Clean any legacy duplicates by keeping MAX(id) per project_code
        conn.execute(
            """
            DELETE FROM projects
            WHERE id NOT IN (
                SELECT MAX(id)
                FROM projects
                GROUP BY UPPER(TRIM(project_code))
            )
            """
        )

        # Normalize whitespace around existing codes
        conn.execute(
            """
            UPDATE projects
            SET project_code = TRIM(project_code),
                name = TRIM(name)
            """
        )

        # Enforce strict uniqueness going forward
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_code ON projects(project_code)"
        )

        # Per-project documents & attachments table
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS project_attachments (
                id TEXT PRIMARY KEY,
                project_code TEXT NOT NULL,
                original_filename TEXT NOT NULL,
                file_ext TEXT NOT NULL,
                file_type TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                size_bytes INTEGER NOT NULL,
                storage_rel_path TEXT NOT NULL,
                uploaded_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_attachments_code ON project_attachments(project_code)"
        )
        conn.commit()
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)


# Pydantic Request Schemas
class FoamRequest(BaseModel):
    solution_flow_lpm: float = Field(..., ge=0)
    concentration_pct: float = Field(..., gt=0, le=100)
    duration_min: float = Field(..., ge=0)
    reserve_pct: float = Field(0.0, ge=0)


class HydraulicRequest(BaseModel):
    flow_lpm: float = Field(..., ge=0)
    pipe_length_m: float = Field(..., ge=0)
    method: str = Field("Hazen-Williams")
    pipe_dn: str = Field("DN100")
    c_factor: float = Field(120.0, gt=0)
    minor_loss_k: float = Field(0.0, ge=0)
    elevation_m: float = Field(0.0)
    is_foam_fluid: bool = Field(False)


class PumpRequest(BaseModel):
    flow_lpm: float = Field(..., ge=0)
    head_m: float = Field(..., ge=0)
    efficiency: float = Field(0.72, gt=0, le=1.0)


class BoqItem(BaseModel):
    description: str = ""
    unit: str = "No."
    qty: float = 0.0
    unit_rate: float = 0.0
    notes: str = ""


class ProjectUpsertRequest(BaseModel):
    project_code: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=200)
    client: str = ""
    consultant: str = ""
    location: str = ""
    revision: str = "Rev 00"
    review_status: str = "Draft"
    data: Dict[str, Any] = Field(default_factory=dict)


class ExportBoqRequest(BaseModel):
    brand: str = "GP"
    project_code: str = "GP-2026-001"
    project_name: str = "Untitled Fire Protection Project"
    client: str = ""
    consultant: str = ""
    location: str = ""
    revision: str = "Rev 00"
    items: List[BoqItem] = Field(default_factory=list)


class ExportFullRequest(ExportBoqRequest):
    foam: Dict[str, Any] = Field(default_factory=dict)
    hydraulic: Dict[str, Any] = Field(default_factory=dict)
    pump: Dict[str, Any] = Field(default_factory=dict)


def _brand_meta(brand_code: str) -> Dict[str, str]:
    key = (brand_code or "GP").strip().upper()
    if key.startswith("TEL"):
        return BRAND_CONFIG["TEL"]
    return BRAND_CONFIG["GP"]


def _safe_filename(raw: str, fallback: str) -> str:
    cleaned = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in (raw or "").strip())
    return cleaned[:64] or fallback


def _style_excel_header(ws: openpyxl.worksheet.worksheet.Worksheet, brand: Dict[str, str], title: str, meta_rows: List[tuple]) -> int:
    primary = brand["hex_primary"]
    tint = brand["hex_tint"]
    thin_side = Side(style="thin", color="CBD5E1")
    border_all = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)

    ws.merge_cells("A1:G1")
    c_brand = ws["A1"]
    c_brand.value = brand["name"]
    c_brand.font = Font(name="Calibri", size=14, bold=True, color="FFFFFF")
    c_brand.fill = PatternFill(fill_type="solid", start_color=primary, end_color=primary)
    c_brand.alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[1].height = 28

    ws.merge_cells("A2:G2")
    c_title = ws["A2"]
    c_title.value = f"GPFIRE v3.0 — {title}"
    c_title.font = Font(name="Calibri", size=11, bold=True, color=primary)
    c_title.fill = PatternFill(fill_type="solid", start_color=tint, end_color=tint)
    c_title.alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[2].height = 20

    row_idx = 4
    for label, value in meta_rows:
        ws.cell(row=row_idx, column=1, value=label).font = Font(name="Calibri", size=10, bold=True, color="334155")
        ws.merge_cells(start_row=row_idx, start_column=2, end_row=row_idx, end_column=7)
        cell_val = ws.cell(row=row_idx, column=2, value=value)
        cell_val.font = Font(name="Calibri", size=10, color="0F172A")
        for col in range(1, 8):
            ws.cell(row=row_idx, column=col).border = border_all
        row_idx += 1

    return row_idx + 1


def _build_boq_sheet(ws: openpyxl.worksheet.worksheet.Worksheet, payload: ExportBoqRequest) -> None:
    brand = _brand_meta(payload.brand)
    consultant = payload.consultant or brand["name"]
    start_row = _style_excel_header(
        ws,
        brand,
        "Bill of Quantities (BOQ — AED)",
        [
            ("Project Code", payload.project_code),
            ("Project Name", payload.project_name),
            ("Client", payload.client or "-"),
            ("Consultant / Contractor", consultant),
            ("Location / Revision", f"{payload.location or '-'}  |  {payload.revision or 'Rev 00'}"),
            ("Generated On", utc_now_iso()),
        ],
    )

    headers = ["#", "Description", "Unit", "Qty", "Unit Rate (AED)", "Total (AED)", "Notes"]
    col_widths = [6, 44, 10, 11, 18, 18, 28]
    for i, width in enumerate(col_widths, start=1):
        ws.column_dimensions[get_column_letter(i)].width = width

    primary = brand["hex_primary"]
    thin = Side(style="thin", color="CBD5E1")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)

    for col_idx, text in enumerate(headers, start=1):
        cell = ws.cell(row=start_row, column=col_idx, value=text)
        cell.font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
        cell.fill = PatternFill(fill_type="solid", start_color=primary, end_color=primary)
        cell.alignment = Alignment(horizontal="center" if col_idx in (1, 3) else ("right" if col_idx in (4, 5, 6) else "left"), vertical="center", wrap_text=True)
        cell.border = border
    ws.row_dimensions[start_row].height = 24

    first_data_row = start_row + 1
    rows = payload.items if payload.items else [BoqItem(description="", unit="No.", qty=0, unit_rate=0, notes="")]
    for idx, item in enumerate(rows, start=1):
        r = start_row + idx
        c_num = ws.cell(row=r, column=1, value=idx)
        c_desc = ws.cell(row=r, column=2, value=item.description)
        c_unit = ws.cell(row=r, column=3, value=item.unit)
        c_qty = ws.cell(row=r, column=4, value=float(item.qty))
        c_rate = ws.cell(row=r, column=5, value=float(item.unit_rate))
        c_total = ws.cell(row=r, column=6, value=f"=D{r}*E{r}")
        c_notes = ws.cell(row=r, column=7, value=item.notes)

        c_num.alignment = Alignment(horizontal="center", vertical="center")
        c_desc.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
        c_unit.alignment = Alignment(horizontal="center", vertical="center")
        c_qty.alignment = Alignment(horizontal="right", vertical="center")
        c_rate.alignment = Alignment(horizontal="right", vertical="center")
        c_total.alignment = Alignment(horizontal="right", vertical="center")
        c_notes.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)

        c_qty.number_format = "#,##0.00"
        c_rate.number_format = "#,##0.00"
        c_total.number_format = "#,##0.00"

        for col_idx in range(1, 8):
            cell = ws.cell(row=r, column=col_idx)
            cell.font = Font(name="Calibri", size=10, color="0F172A")
            cell.border = border
        ws.row_dimensions[r].height = 20

    last_data_row = start_row + len(rows)
    total_row = last_data_row + 1
    ws.merge_cells(start_row=total_row, start_column=1, end_row=total_row, end_column=5)
    lbl = ws.cell(row=total_row, column=1, value="GRAND TOTAL (AED)")
    lbl.font = Font(name="Calibri", size=11, bold=True, color=primary)
    lbl.alignment = Alignment(horizontal="right", vertical="center")
    lbl.fill = PatternFill(fill_type="solid", start_color=brand["hex_tint"], end_color=brand["hex_tint"])

    tot = ws.cell(row=total_row, column=6, value=f"=SUM(F{first_data_row}:F{last_data_row})")
    tot.font = Font(name="Calibri", size=11, bold=True, color=primary)
    tot.number_format = "#,##0.00"
    tot.alignment = Alignment(horizontal="right", vertical="center")
    tot.fill = PatternFill(fill_type="solid", start_color=brand["hex_tint"], end_color=brand["hex_tint"])

    end_note = ws.cell(row=total_row, column=7, value="Excl. VAT unless noted")
    end_note.font = Font(name="Calibri", size=9, italic=True, color="475569")
    end_note.alignment = Alignment(horizontal="left", vertical="center")
    end_note.fill = PatternFill(fill_type="solid", start_color=brand["hex_tint"], end_color=brand["hex_tint"])

    for col_idx in range(1, 8):
        ws.cell(row=total_row, column=col_idx).border = border
    ws.row_dimensions[total_row].height = 24

    ws.page_setup.orientation = ws.ORIENTATION_LANDSCAPE
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0


def _build_summary_sheet(ws: openpyxl.worksheet.worksheet.Worksheet, payload: ExportFullRequest) -> None:
    brand = _brand_meta(payload.brand)
    consultant = payload.consultant or brand["name"]
    row_idx = _style_excel_header(
        ws,
        brand,
        "Consolidated Engineering Results Summary",
        [
            ("Project Code", payload.project_code),
            ("Project Name", payload.project_name),
            ("Client", payload.client or "-"),
            ("Consultant / Contractor", consultant),
            ("Location / Revision", f"{payload.location or '-'}  |  {payload.revision or 'Rev 00'}"),
            ("Generated On", utc_now_iso()),
        ],
    )

    widths = [24, 30, 20, 14, 18, 18, 22]
    for i, w in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(i)].width = w

    thin = Side(style="thin", color="CBD5E1")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    primary = brand["hex_primary"]

    def write_section(title: str, rows: List[tuple]) -> None:
        nonlocal row_idx
        ws.merge_cells(start_row=row_idx, start_column=1, end_row=row_idx, end_column=7)
        h = ws.cell(row=row_idx, column=1, value=title)
        h.font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
        h.fill = PatternFill(fill_type="solid", start_color=primary, end_color=primary)
        h.alignment = Alignment(horizontal="left", vertical="center", indent=1)
        ws.row_dimensions[row_idx].height = 22
        row_idx += 1

        for param, val, unit, note in rows:
            ws.cell(row=row_idx, column=1, value=param).font = Font(name="Calibri", size=10, bold=True, color="334155")
            ws.merge_cells(start_row=row_idx, start_column=2, end_row=row_idx, end_column=3)
            c_val = ws.cell(row=row_idx, column=2, value=val)
            c_val.font = Font(name="Calibri", size=10, color="0F172A")
            c_val.alignment = Alignment(horizontal="right", vertical="center")
            ws.cell(row=row_idx, column=4, value=unit).alignment = Alignment(horizontal="center", vertical="center")
            ws.merge_cells(start_row=row_idx, start_column=5, end_row=row_idx, end_column=7)
            ws.cell(row=row_idx, column=5, value=note).font = Font(name="Calibri", size=9, color="475569")
            for c in range(1, 8):
                ws.cell(row=row_idx, column=c).border = border
            row_idx += 1
        row_idx += 1

    foam = payload.foam or {}
    hyd = payload.hydraulic or {}
    pump = payload.pump or {}

    write_section("Phase 2 — Foam Demand (NFPA 11)", [
        ("Solution Flow Qs", foam.get("solution_flow_lpm", "-"), "L/min", "Design discharge rate"),
        ("Concentration", foam.get("concentration_pct", "-"), "%", "Proportioning ratio"),
        ("Duration", foam.get("duration_min", "-"), "min", "Required application time"),
        ("Reserve Factor", foam.get("reserve_pct", "-"), "%", "Reserve foam concentrate"),
        ("Foam Concentrate Required", foam.get("concentrate_required_l", "-"), "L", "Primary discharge"),
        ("Water Required", foam.get("water_required_l", "-"), "L", "Primary solution water"),
        ("Total Concentrate w/ Reserve", foam.get("total_concentrate_with_reserve_l", "-"), "L", "Primary + reserve concentrate"),
        ("Total Solution w/ Reserve", foam.get("total_with_reserve_l", "-"), "L", "Combined total volume"),
    ])

    write_section("Phase 3 & 5 — Hydraulic Loss", [
        ("Calculation Method", hyd.get("method", "-"), "-", "Hazen-Williams / Darcy-Weisbach"),
        ("Pipe Size (Sch 40)", f"{hyd.get('pipe_dn', '-')} (ID {hyd.get('pipe_id_mm', '-')} mm)", "mm", "ASME B36.10M internal diameter"),
        ("Velocity", hyd.get("velocity_ms", "-"), "m/s", "Check <= 6.1 m/s typical limit"),
        ("Friction Loss Rate", hyd.get("friction_loss_bar_per_m", "-"), "bar/m", f"Length: {hyd.get('pipe_length_m', '-')} m"),
        ("Friction Loss Total", hyd.get("friction_loss_bar", "-"), "bar", f"{hyd.get('friction_loss_m', '-')} m head"),
        ("Minor Loss (K)", hyd.get("minor_loss_bar", "-"), "bar", f"{hyd.get('minor_loss_m', '-')} m head"),
        ("Elevation Head", hyd.get("elevation_loss_bar", "-"), "bar", f"{hyd.get('elevation_head_m', '-')} m static"),
        ("Total Pressure Drop", hyd.get("total_pressure_drop_bar", "-"), "bar", f"{hyd.get('total_head_m', '-')} m total head"),
    ])

    write_section("Phase 6 — Pump Duty Point (NFPA 20)", [
        ("Rated Flow", pump.get("flow_lpm", "-"), "L/min", f"{pump.get('flow_m3h', '-')} m³/h"),
        ("Rated Head", pump.get("head_m", "-"), "m", f"{pump.get('head_bar', '-')} bar"),
        ("Efficiency", pump.get("efficiency", "-"), "ratio", "0–1 hydraulic efficiency"),
        ("Hydraulic Power", pump.get("hydraulic_power_kw", "-"), "kW", "Water power"),
        ("Brake Power", pump.get("brake_power_kw", "-"), "kW", "Shaft input power"),
        ("Recommended Motor", pump.get("recommended_motor_kw", "-"), "kW", pump.get("motor_sizing_note", "")),
    ])


# Initialize database at import/startup time
init_db()

app = FastAPI(title="GPFIRE v3.0 API", version="3.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# 1) Favicon handler MUST be mounted before StaticFiles
@app.get("/favicon.ico", include_in_schema=False)
def favicon() -> Response:
    return Response(status_code=204)


# 2) Health Check
@app.get("/api/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "app": "GPFIRE v3.0",
        "db_path": str(DB_PATH),
        "timestamp": utc_now_iso(),
    }


# 3) Reference & Catalog Endpoints
@app.get("/api/hydraulic/pipe-sizes")
def api_pipe_sizes() -> Dict[str, Any]:
    return {"pipe_sizes": get_pipe_catalog()}


@app.get("/api/references/nfpa")
def api_nfpa_references(
    q: str = Query(default="", max_length=120),
    category: str = Query(default="", max_length=40),
) -> Dict[str, Any]:
    items = filter_references(q, category)
    return {
        "count": len(items),
        "manual_check_notice": "Reference summaries are provided for engineering guidance only. Verify the adopted edition against AHJ (Civil Defence) requirements.",
        "references": items,
    }


# 4) Calculation Endpoints
@app.post("/api/foam/calculate")
def api_foam_calculate(req: FoamRequest) -> Dict[str, Any]:
    try:
        return calculate_foam_demand(
            solution_flow_lpm=req.solution_flow_lpm,
            concentration_pct=req.concentration_pct,
            duration_min=req.duration_min,
            reserve_pct=req.reserve_pct,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/hydraulic/calculate")
def api_hydraulic_calculate(req: HydraulicRequest) -> Dict[str, Any]:
    try:
        return calculate_hydraulic_loss(
            flow_lpm=req.flow_lpm,
            pipe_length_m=req.pipe_length_m,
            method=req.method,
            pipe_dn=req.pipe_dn,
            c_factor=req.c_factor,
            minor_loss_k=req.minor_loss_k,
            elevation_m=req.elevation_m,
            is_foam_fluid=req.is_foam_fluid,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/pump/duty")
def api_pump_duty(req: PumpRequest) -> Dict[str, Any]:
    try:
        return calculate_pump_duty(
            flow_lpm=req.flow_lpm,
            head_m=req.head_m,
            efficiency=req.efficiency,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# 5) SQLite Projects CRUD with STRICT Upsert by project_code
def _row_to_dict(row: sqlite3.Row) -> Dict[str, Any]:
    raw_data = row["data_json"] or "{}"
    try:
        parsed_data = json.loads(raw_data)
    except json.JSONDecodeError:
        parsed_data = {}
    return {
        "id": row["id"],
        "project_code": row["project_code"],
        "name": row["name"],
        "client": row["client"] or "",
        "consultant": row["consultant"] or "",
        "location": row["location"] or "",
        "revision": row["revision"] or "Rev 00",
        "review_status": row["review_status"] or "Draft",
        "data": parsed_data,
        "updated_at": row["updated_at"],
    }


@app.get("/api/projects")
def api_list_projects() -> Dict[str, Any]:
    with get_db_connection() as conn:
        rows = conn.execute(
            """
            SELECT p.id, p.project_code, p.name, p.client, p.consultant, p.location,
                   p.revision, p.review_status, p.data_json, p.updated_at,
                   COUNT(a.id) AS attachment_count
            FROM projects p
            LEFT JOIN project_attachments a ON UPPER(TRIM(a.project_code)) = UPPER(TRIM(p.project_code))
            GROUP BY p.id
            ORDER BY p.updated_at DESC, p.id DESC
            """
        ).fetchall()
    result = []
    for r in rows:
        item = _row_to_dict(r)
        item["attachment_count"] = int(r["attachment_count"] or 0)
        result.append(item)
    return {"projects": result}


@app.get("/api/projects/by-code/{project_code}")
def api_get_project_by_code(project_code: str) -> Dict[str, Any]:
    code = project_code.strip()
    if not code:
        raise HTTPException(status_code=400, detail="Project code is required.")
    with get_db_connection() as conn:
        row = conn.execute(
            """
            SELECT id, project_code, name, client, consultant, location,
                   revision, review_status, data_json, updated_at
            FROM projects
            WHERE UPPER(TRIM(project_code)) = UPPER(?)
            LIMIT 1
            """,
            (code,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail=f"Project '{code}' not found.")
    return {"project": _row_to_dict(row)}


@app.post("/api/projects")
def api_upsert_project(req: ProjectUpsertRequest) -> Dict[str, Any]:
    code = req.project_code.strip().upper()
    name = req.name.strip()
    if not code or not name:
        raise HTTPException(status_code=400, detail="Both project_code and name are required.")

    now = utc_now_iso()
    data_str = json.dumps(req.data, ensure_ascii=False)

    with get_db_connection() as conn:
        existing = conn.execute(
            "SELECT id FROM projects WHERE UPPER(TRIM(project_code)) = ? LIMIT 1",
            (code,),
        ).fetchone()

        if existing:
            project_id = existing["id"]
            conn.execute(
                """
                UPDATE projects
                SET project_code = ?,
                    name = ?,
                    client = ?,
                    consultant = ?,
                    location = ?,
                    revision = ?,
                    review_status = ?,
                    data_json = ?,
                    updated_at = ?
                WHERE id = ?
                """,
                (
                    code,
                    name,
                    req.client.strip(),
                    req.consultant.strip(),
                    req.location.strip(),
                    req.revision.strip() or "Rev 00",
                    req.review_status.strip() or "Saved",
                    data_str,
                    now,
                    project_id,
                ),
            )
            action = "updated"
        else:
            cursor = conn.execute(
                """
                INSERT INTO projects (
                    project_code, name, client, consultant, location,
                    revision, review_status, data_json, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    code,
                    name,
                    req.client.strip(),
                    req.consultant.strip(),
                    req.location.strip(),
                    req.revision.strip() or "Rev 00",
                    req.review_status.strip() or "Saved",
                    data_str,
                    now,
                ),
            )
            project_id = int(cursor.lastrowid)
            action = "created"

        conn.commit()
        saved = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()

    return {
        "action": action,
        "id": project_id,
        "project_code": code,
        "project": _row_to_dict(saved),
    }


def _sanitize_display_filename(raw: str) -> str:
    cleaned = re.sub(r"[/\\]", "_", raw or "document")
    cleaned = re.sub(r'[\x00-\x1F\x7F"<>|:*?]', "", cleaned).strip()
    return cleaned[:180] or "document"


def _file_category(ext: str) -> str:
    lower = ext.lower()
    if lower == ".pdf":
        return "PDF Document"
    if lower in (".dwf", ".dwfx"):
        return "CAD Drawing"
    return "Image"


def _resolve_upload_path(rel_path: str) -> Optional[Path]:
    base = UPLOADS_DIR.resolve()
    target = (base / rel_path).resolve()
    try:
        target.relative_to(base)
    except ValueError:
        return None
    return target


@app.delete("/api/projects/{project_id}")
def api_delete_project(project_id: int) -> Dict[str, Any]:
    with get_db_connection() as conn:
        row = conn.execute("SELECT project_code FROM projects WHERE id = ?", (project_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"Project ID {project_id} not found.")
        code = row["project_code"]
        att_rows = conn.execute(
            "SELECT storage_rel_path FROM project_attachments WHERE UPPER(TRIM(project_code)) = UPPER(?)",
            (code,),
        ).fetchall()
        for ar in att_rows:
            p = _resolve_upload_path(ar["storage_rel_path"])
            if p and p.exists():
                try:
                    p.unlink()
                except OSError:
                    pass
        conn.execute("DELETE FROM project_attachments WHERE UPPER(TRIM(project_code)) = UPPER(?)", (code,))
        conn.execute("DELETE FROM projects WHERE id = ?", (project_id,))
        conn.commit()
    return {"deleted": True, "id": project_id}


# 5b) Per-Project Documents & Attachments
@app.get("/api/projects/{project_code}/attachments")
def api_list_attachments(project_code: str) -> Dict[str, Any]:
    code = project_code.strip().upper()
    if not SAFE_CODE_RE.match(code):
        raise HTTPException(status_code=400, detail="Invalid project code.")
    with get_db_connection() as conn:
        rows = conn.execute(
            """
            SELECT id, project_code, original_filename, file_ext, file_type,
                   mime_type, size_bytes, uploaded_at
            FROM project_attachments
            WHERE UPPER(TRIM(project_code)) = ?
            ORDER BY uploaded_at DESC
            """,
            (code,),
        ).fetchall()
    items = [dict(r) for r in rows]
    return {"project_code": code, "count": len(items), "attachments": items}


@app.post("/api/projects/{project_code}/attachments", status_code=201)
async def api_upload_attachment(project_code: str, file: UploadFile = File(...)) -> Dict[str, Any]:
    code = project_code.strip().upper()
    if not SAFE_CODE_RE.match(code):
        raise HTTPException(status_code=400, detail="Invalid project code.")

    with get_db_connection() as conn:
        exists = conn.execute(
            "SELECT id FROM projects WHERE UPPER(TRIM(project_code)) = ? LIMIT 1",
            (code,),
        ).fetchone()
    if not exists:
        raise HTTPException(status_code=404, detail=f"Project '{code}' not found. Save the project first.")

    display_name = _sanitize_display_filename(file.filename or "document")
    ext = Path(display_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail="Unsupported file type. Allowed: .png, .jpg, .jpeg, .webp, .dwf, .dwfx, .pdf",
        )

    content = await file.read(MAX_ATTACHMENT_BYTES + 1)
    if len(content) == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(content) > MAX_ATTACHMENT_BYTES:
        raise HTTPException(status_code=400, detail="File exceeds maximum allowed size of 25 MB.")

    att_id = str(uuid.uuid4())
    rel_path = f"{code}/{att_id}{ext}"
    disk_path = _resolve_upload_path(rel_path)
    if disk_path is None:
        raise HTTPException(status_code=400, detail="Invalid storage path.")
    disk_path.parent.mkdir(parents=True, exist_ok=True)
    disk_path.write_bytes(content)

    uploaded_at = utc_now_iso()
    mime_type = MIME_BY_EXT.get(ext, "application/octet-stream")
    file_type = _file_category(ext)

    with get_db_connection() as conn:
        conn.execute(
            """
            INSERT INTO project_attachments (
                id, project_code, original_filename, file_ext, file_type,
                mime_type, size_bytes, storage_rel_path, uploaded_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (att_id, code, display_name, ext, file_type, mime_type, len(content), rel_path, uploaded_at),
        )
        conn.commit()

    return {
        "attachment": {
            "id": att_id,
            "project_code": code,
            "original_filename": display_name,
            "file_ext": ext,
            "file_type": file_type,
            "mime_type": mime_type,
            "size_bytes": len(content),
            "uploaded_at": uploaded_at,
        }
    }


@app.get("/api/attachments/{attachment_id}/download")
def api_download_attachment(attachment_id: str) -> FileResponse:
    with get_db_connection() as conn:
        row = conn.execute(
            "SELECT * FROM project_attachments WHERE id = ? LIMIT 1",
            (attachment_id.strip(),),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Attachment not found.")
    disk_path = _resolve_upload_path(row["storage_rel_path"])
    if disk_path is None or not disk_path.exists():
        raise HTTPException(status_code=404, detail="Attachment file is missing from storage.")
    safe_name = row["original_filename"].replace('"', "_").replace("\r", "").replace("\n", "")
    return FileResponse(
        str(disk_path),
        media_type=row["mime_type"] or "application/octet-stream",
        filename=safe_name,
        headers={
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": f'attachment; filename="{safe_name}"',
        },
    )


@app.delete("/api/attachments/{attachment_id}")
def api_delete_attachment(attachment_id: str) -> Dict[str, Any]:
    with get_db_connection() as conn:
        row = conn.execute(
            "SELECT project_code, storage_rel_path FROM project_attachments WHERE id = ? LIMIT 1",
            (attachment_id.strip(),),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Attachment not found.")
        disk_path = _resolve_upload_path(row["storage_rel_path"])
        if disk_path and disk_path.exists():
            try:
                disk_path.unlink()
            except OSError:
                pass
        conn.execute("DELETE FROM project_attachments WHERE id = ?", (attachment_id.strip(),))
        conn.commit()
    return {"deleted": True, "id": attachment_id, "project_code": row["project_code"]}


# 6) OpenPyXL Excel Export Endpoints (Live Formulas)
@app.post("/api/export/boq")
def api_export_boq(req: ExportBoqRequest) -> StreamingResponse:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "BOQ (AED)"
    _build_boq_sheet(ws, req)

    stream = io.BytesIO()
    wb.save(stream)
    stream.seek(0)

    filename = f"{_safe_filename(req.project_code, 'GPFIRE')}_BOQ.xlsx"
    return StreamingResponse(
        stream,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.post("/api/export/xlsx")
def api_export_full_xlsx(req: ExportFullRequest) -> StreamingResponse:
    wb = openpyxl.Workbook()
    ws_summary = wb.active
    ws_summary.title = "Phase 9 Summary"
    _build_summary_sheet(ws_summary, req)

    ws_boq = wb.create_sheet(title="BOQ (AED)")
    _build_boq_sheet(ws_boq, req)

    stream = io.BytesIO()
    wb.save(stream)
    stream.seek(0)

    filename = f"{_safe_filename(req.project_code, 'GPFIRE')}_Report.xlsx"
    return StreamingResponse(
        stream,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# 7) Explicit root fallback + StaticFiles mounted LAST
@app.get("/", include_in_schema=False)
def serve_root() -> FileResponse:
    index_path = WEB_DIR / "index.html"
    if not index_path.exists():
        raise HTTPException(status_code=500, detail=f"Web UI not found at {index_path}")
    return FileResponse(str(index_path), media_type="text/html; charset=utf-8")


if WEB_DIR.exists():
    app.mount("/", StaticFiles(directory=str(WEB_DIR), html=True), name="static")


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("GPFIRE_PORT", "8050"))
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="info")
