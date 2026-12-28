"""
GPFIRE v3.0 — Engineering Calculation Engines
Foam Demand (NFPA 11), Pipe Hydraulics (Hazen-Williams & Darcy-Weisbach),
Pump Duty Point (NFPA 20 / IEC Sizing), and NFPA / UAE FLS Code References.
"""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional

GRAVITY = 9.80665  # m/s^2
WATER_DENSITY = 998.2  # kg/m^3 at 20 C
FOAM_DENSITY = 1015.0  # kg/m^3 typical foam solution
WATER_KINEMATIC_VISCOSITY = 1.004e-6  # m^2/s at 20 C
FOAM_KINEMATIC_VISCOSITY = 1.85e-6  # m^2/s typical 3%/6% foam solution (conservative)
STEEL_ROUGHNESS_MM = 0.0457  # Commercial carbon steel Schedule 40 absolute roughness (mm)

# Schedule 40 Carbon Steel Pipe Catalog (DN50 to DN200) per ASME B36.10M
PIPE_CATALOG: List[Dict[str, Any]] = [
    {"dn": "DN50", "nps": '2"', "od_mm": 60.3, "wall_mm": 3.91, "id_mm": 52.48, "area_m2": math.pi * (0.05248 ** 2) / 4.0},
    {"dn": "DN65", "nps": '2-1/2"', "od_mm": 73.0, "wall_mm": 5.16, "id_mm": 62.68, "area_m2": math.pi * (0.06268 ** 2) / 4.0},
    {"dn": "DN80", "nps": '3"', "od_mm": 88.9, "wall_mm": 5.49, "id_mm": 77.92, "area_m2": math.pi * (0.07792 ** 2) / 4.0},
    {"dn": "DN100", "nps": '4"', "od_mm": 114.3, "wall_mm": 6.02, "id_mm": 102.26, "area_m2": math.pi * (0.10226 ** 2) / 4.0},
    {"dn": "DN125", "nps": '5"', "od_mm": 141.3, "wall_mm": 6.55, "id_mm": 128.20, "area_m2": math.pi * (0.12820 ** 2) / 4.0},
    {"dn": "DN150", "nps": '6"', "od_mm": 168.3, "wall_mm": 7.11, "id_mm": 154.08, "area_m2": math.pi * (0.15408 ** 2) / 4.0},
    {"dn": "DN200", "nps": '8"', "od_mm": 219.1, "wall_mm": 8.18, "id_mm": 202.74, "area_m2": math.pi * (0.20274 ** 2) / 4.0},
]

PIPE_BY_DN: Dict[str, Dict[str, Any]] = {p["dn"]: p for p in PIPE_CATALOG}

# Standard IEC Three-Phase Motor Frame Power Ratings (kW)
IEC_MOTOR_RATINGS_KW: List[float] = [
    1.5, 2.2, 3.0, 4.0, 5.5, 7.5, 11.0, 15.0, 18.5, 22.0,
    30.0, 37.0, 45.0, 55.0, 75.0, 90.0, 110.0, 132.0, 160.0,
    200.0, 250.0, 315.0, 355.0, 400.0, 450.0, 500.0,
]

# Reference Library: NFPA 11 / 13 / 15 / 20 / 30 & UAE FLS Code
NFPA_REFERENCES: List[Dict[str, str]] = [
    {
        "code": "NFPA 11",
        "category": "NFPA 11",
        "clause": "Section 4.3 / 5.2",
        "title": "Low-, Medium-, and High-Expansion Foam Systems",
        "summary": "Minimum foam solution application rates, discharge durations (typically 30–65 min for flammable liquids), and reserve concentrate supply requirements.",
        "edition_note": "Verify adopted edition with AHJ (DCD / Civil Defence).",
    },
    {
        "code": "NFPA 11",
        "category": "NFPA 11",
        "clause": "Section 4.3.2.5",
        "title": "Foam Concentrate Reserve Supply",
        "summary": "Requires 100% reserve foam concentrate unless alternate approved supply is available within 24 hours; verify exact project specification.",
        "edition_note": "Manual edition check required prior to submittal.",
    },
    {
        "code": "NFPA 11",
        "category": "NFPA 11",
        "clause": "Section 4.4 / Annex A",
        "title": "Hydraulic Design for Foam Solution Piping",
        "summary": "When calculating foam concentrate or viscous AR-AFFF lines, Darcy-Weisbach with actual fluid viscosity and density should be used rather than water Hazen-Williams.",
        "edition_note": "Manual edition check required prior to submittal.",
    },
    {
        "code": "NFPA 13",
        "category": "NFPA 13",
        "clause": "Chapter 27 / 28",
        "title": "Hydraulic Calculation Procedures & C-Factors",
        "summary": "Standard Hazen-Williams friction factors: Black steel wet systems C=120, dry/preaction C=100, galvanized C=120, copper/stainless C=150, cement-lined ductile iron C=140.",
        "edition_note": "Verify adopted edition with AHJ (DCD / Civil Defence).",
    },
    {
        "code": "NFPA 13",
        "category": "NFPA 13",
        "clause": "Section 27.2.4",
        "title": "Equivalent Pipe Length & Minor Losses",
        "summary": "Fittings, elbows, tees, and control valves must be accounted for using equivalent length tables or validated minor loss coefficients (K).",
        "edition_note": "Verify adopted edition with AHJ (DCD / Civil Defence).",
    },
    {
        "code": "NFPA 15",
        "category": "NFPA 15",
        "clause": "Chapter 7 / 8",
        "title": "Water Spray Fixed Systems for Fire Protection",
        "summary": "Exposure protection and cooling spray densities (e.g. 10.2 L/min/m² for vessels), pipe velocity recommendations (max 6.1 m/s typical), and strainer sizing.",
        "edition_note": "Verify adopted edition with AHJ (DCD / Civil Defence).",
    },
    {
        "code": "NFPA 20",
        "category": "NFPA 20",
        "clause": "Section 4.7 / 4.8",
        "title": "Stationary Fire Pumps — Rated Capacity & Churn",
        "summary": "Pumps shall furnish not less than 150% of rated capacity at 65% of rated head. Maximum shutoff (churn) head shall not exceed 140% of rated head.",
        "edition_note": "Verify adopted edition with AHJ (DCD / Civil Defence).",
    },
    {
        "code": "NFPA 20",
        "category": "NFPA 20",
        "clause": "Section 9.5 / Table 4.27",
        "title": "Electric Motor Driver Sizing & Service Factor",
        "summary": "Electric motor horsepower/kW must be non-overloading across the entire pump curve including 150% rated flow duty, sized to standard IEC/NEMA frames.",
        "edition_note": "Manual edition check required prior to submittal.",
    },
    {
        "code": "NFPA 30",
        "category": "NFPA 30",
        "clause": "Chapter 16 / 22",
        "title": "Flammable and Combustible Liquids Code",
        "summary": "Hazard classification (Class I, II, III liquids), dike/bund containment sizing, tank spacing, and fire protection requirements for storage tank farms.",
        "edition_note": "Verify adopted edition with AHJ (DCD / Civil Defence).",
    },
    {
        "code": "UAE FLS Code",
        "category": "UAE FLS Code",
        "clause": "Chapter 9 / 11",
        "title": "Fire Protection Systems — Civil Defence Submittal",
        "summary": "Local UAE design submittal criteria for foam suppression, fire pumps, hydraulic calculation sheets, consultant stamping, and contractor BOQ approvals.",
        "edition_note": "Check latest UAE Fire & Life Safety Code of Practice edition.",
    },
    {
        "code": "UAE FLS Code",
        "category": "UAE FLS Code",
        "clause": "Chapter 13",
        "title": "Industrial & Hazardous Occupancy Suppression",
        "summary": "Additional requirements for industrial warehouses, oil & gas depots, bunded tank areas, and Civil Defence approved hydraulic software reports.",
        "edition_note": "Check latest UAE Fire & Life Safety Code of Practice edition.",
    },
]


def get_pipe_catalog() -> List[Dict[str, Any]]:
    """Return DN50-DN200 Sch 40 pipe catalog with actual inner diameters."""
    return [
        {
            "dn": p["dn"],
            "nps": p["nps"],
            "od_mm": p["od_mm"],
            "wall_mm": p["wall_mm"],
            "id_mm": p["id_mm"],
            "area_mm2": round(p["area_m2"] * 1_000_000, 1),
        }
        for p in PIPE_CATALOG
    ]


def filter_references(query: str = "", category: str = "") -> List[Dict[str, str]]:
    """Search and filter NFPA / UAE FLS Code references."""
    q = (query or "").strip().lower()
    cat = (category or "").strip().lower()

    results: List[Dict[str, str]] = []
    for item in NFPA_REFERENCES:
        if cat and cat != "all" and item["category"].lower() != cat:
            continue
        if q:
            haystack = " ".join([
                item["code"],
                item["category"],
                item["clause"],
                item["title"],
                item["summary"],
                item["edition_note"],
            ]).lower()
            if q not in haystack:
                continue
        results.append(item)
    return results


def calculate_foam_demand(
    solution_flow_lpm: float,
    concentration_pct: float,
    duration_min: float,
    reserve_pct: float = 0.0,
) -> Dict[str, Any]:
    """
    Phase 2 — Foam Demand Calculator (NFPA 11).

    Parameters:
      solution_flow_lpm : Total foam solution discharge rate Qs (L/min)
      concentration_pct : Proportioning concentration c (%) — e.g. 1, 3, or 6
      duration_min      : Required discharge duration t (min)
      reserve_pct       : Reserve foam concentrate factor (%) — e.g. 100
    """
    if solution_flow_lpm < 0 or concentration_pct <= 0 or concentration_pct > 100 or duration_min < 0 or reserve_pct < 0:
        raise ValueError("Invalid foam demand inputs. Ensure positive values and concentration in (0, 100].")

    total_solution_l = solution_flow_lpm * duration_min
    concentrate_flow_lpm = solution_flow_lpm * (concentration_pct / 100.0)
    water_flow_lpm = solution_flow_lpm - concentrate_flow_lpm

    concentrate_required_l = total_solution_l * (concentration_pct / 100.0)
    water_required_l = total_solution_l - concentrate_required_l
    reserve_concentrate_l = concentrate_required_l * (reserve_pct / 100.0)
    total_concentrate_with_reserve_l = concentrate_required_l + reserve_concentrate_l
    total_with_reserve_l = water_required_l + total_concentrate_with_reserve_l

    return {
        "solution_flow_lpm": round(solution_flow_lpm, 2),
        "concentration_pct": round(concentration_pct, 2),
        "duration_min": round(duration_min, 2),
        "reserve_pct": round(reserve_pct, 2),
        "concentrate_flow_lpm": round(concentrate_flow_lpm, 2),
        "water_flow_lpm": round(water_flow_lpm, 2),
        "total_solution_l": round(total_solution_l, 2),
        "concentrate_required_l": round(concentrate_required_l, 2),
        "reserve_concentrate_l": round(reserve_concentrate_l, 2),
        "total_concentrate_with_reserve_l": round(total_concentrate_with_reserve_l, 2),
        "water_required_l": round(water_required_l, 2),
        "total_with_reserve_l": round(total_with_reserve_l, 2),
    }


def _swamee_jain_friction_factor(reynolds: float, rel_roughness: float) -> float:
    """Explicit Darcy friction factor f via Swamee-Jain correlation (turbulent flow)."""
    if reynolds <= 0:
        return 0.0
    if reynolds < 2300:
        return 64.0 / reynolds
    term = (rel_roughness / 3.7) + (5.74 / (reynolds ** 0.9))
    return 0.25 / (math.log10(term) ** 2)


def calculate_hydraulic_loss(
    flow_lpm: float,
    pipe_length_m: float,
    method: str = "Hazen-Williams",
    pipe_dn: str = "DN100",
    c_factor: float = 120.0,
    minor_loss_k: float = 0.0,
    elevation_m: float = 0.0,
    is_foam_fluid: bool = False,
) -> Dict[str, Any]:
    """
    Phase 3 & 5 — Hydraulic Loss Calculator.

    Supports Hazen-Williams (SI) and Darcy-Weisbach (Swamee-Jain friction factor).
    Converts pressure loss between bar and metres of fluid column.
    """
    if pipe_dn not in PIPE_BY_DN:
        raise ValueError(f"Unsupported pipe size '{pipe_dn}'. Choose from: {', '.join(PIPE_BY_DN.keys())}")
    if flow_lpm < 0 or pipe_length_m < 0 or c_factor <= 0 or minor_loss_k < 0:
        raise ValueError("Invalid hydraulic inputs. Flow, length, and K must be >= 0 and C-factor > 0.")

    method_norm = method.strip().lower()
    if method_norm not in ("hazen-williams", "darcy-weisbach"):
        raise ValueError("Method must be 'Hazen-Williams' or 'Darcy-Weisbach'.")

    pipe = PIPE_BY_DN[pipe_dn]
    d_m = pipe["id_mm"] / 1000.0
    area_m2 = pipe["area_m2"]

    flow_m3s = flow_lpm / 60000.0
    velocity_ms = flow_m3s / area_m2 if area_m2 > 0 else 0.0

    density = FOAM_DENSITY if is_foam_fluid else WATER_DENSITY
    viscosity = FOAM_KINEMATIC_VISCOSITY if is_foam_fluid else WATER_KINEMATIC_VISCOSITY

    # Conversion factor: 1 m of fluid column in bar = rho * g / 100,000
    m_to_bar = (density * GRAVITY) / 100000.0

    reynolds = (velocity_ms * d_m / viscosity) if velocity_ms > 0 else 0.0
    friction_factor_f: Optional[float] = None
    notes: List[str] = []

    if is_foam_fluid and method_norm == "hazen-williams":
        notes.append("Foam fluid selected: consider switching to Darcy-Weisbach per NFPA 11 for higher accuracy on viscous solutions.")

    method_label = "Hazen-Williams" if method_norm == "hazen-williams" else "Darcy-Weisbach"

    if flow_lpm == 0 or pipe_length_m == 0:
        friction_loss_bar_per_m = 0.0
        friction_loss_bar = 0.0
        friction_loss_m = 0.0
    elif method_norm == "hazen-williams":
        # SI Hazen-Williams: Delta_P_bar_per_m = 6.05e5 * (Q_lpm^1.85) / (C^1.85 * d_mm^4.87)
        d_mm = pipe["id_mm"]
        friction_loss_bar_per_m = (6.05e5 * (flow_lpm ** 1.85)) / ((c_factor ** 1.85) * (d_mm ** 4.87))
        friction_loss_bar = friction_loss_bar_per_m * pipe_length_m
        friction_loss_m = friction_loss_bar / m_to_bar
    else:
        rel_roughness = (STEEL_ROUGHNESS_MM / 1000.0) / d_m
        friction_factor_f = _swamee_jain_friction_factor(reynolds, rel_roughness)
        velocity_head_m = (velocity_ms ** 2) / (2.0 * GRAVITY)
        friction_loss_m = friction_factor_f * (pipe_length_m / d_m) * velocity_head_m
        friction_loss_bar = friction_loss_m * m_to_bar
        friction_loss_bar_per_m = friction_loss_bar / pipe_length_m

    # Minor losses: h_m = K * V^2 / (2g)
    velocity_head_m = (velocity_ms ** 2) / (2.0 * GRAVITY)
    minor_loss_m = minor_loss_k * velocity_head_m
    minor_loss_bar = minor_loss_m * m_to_bar

    # Elevation head: positive = upward (pressure drop), negative = downward (static gain)
    elevation_head_m = elevation_m
    elevation_loss_bar = elevation_head_m * m_to_bar

    total_head_m = friction_loss_m + minor_loss_m + elevation_head_m
    total_pressure_drop_bar = friction_loss_bar + minor_loss_bar + elevation_loss_bar

    if velocity_ms > 6.1:
        notes.append(f"High velocity ({velocity_ms:.2f} m/s > 6.1 m/s typical limit). Consider increasing pipe size.")
    elif velocity_ms > 4.5:
        notes.append(f"Elevated velocity ({velocity_ms:.2f} m/s). Verify noise, surge, and erosion limits.")
    else:
        notes.append(f"Velocity ({velocity_ms:.2f} m/s) is within typical fire protection limits.")

    return {
        "method": method_label,
        "pipe_dn": pipe["dn"],
        "pipe_id_mm": pipe["id_mm"],
        "flow_lpm": round(flow_lpm, 2),
        "pipe_length_m": round(pipe_length_m, 2),
        "c_factor": round(c_factor, 1),
        "minor_loss_k": round(minor_loss_k, 2),
        "elevation_m": round(elevation_m, 2),
        "is_foam_fluid": bool(is_foam_fluid),
        "fluid_density_kg_m3": density,
        "velocity_ms": round(velocity_ms, 3),
        "reynolds_number": round(reynolds, 0),
        "friction_factor_f": round(friction_factor_f, 5) if friction_factor_f is not None else None,
        "friction_loss_bar_per_m": round(friction_loss_bar_per_m, 5),
        "friction_loss_bar": round(friction_loss_bar, 4),
        "friction_loss_m": round(friction_loss_m, 3),
        "minor_loss_bar": round(minor_loss_bar, 4),
        "minor_loss_m": round(minor_loss_m, 3),
        "elevation_loss_bar": round(elevation_loss_bar, 4),
        "elevation_head_m": round(elevation_head_m, 3),
        "total_pressure_drop_bar": round(total_pressure_drop_bar, 4),
        "total_head_m": round(total_head_m, 3),
        "notes": " ".join(notes),
    }


def calculate_pump_duty(
    flow_lpm: float,
    head_m: float,
    efficiency: float = 0.72,
) -> Dict[str, Any]:
    """
    Phase 6 — Pump Duty Point Calculator (NFPA 20).

    Parameters:
      flow_lpm   : Rated pump flow Q (L/min)
      head_m     : Total dynamic head H (m)
      efficiency : Pump hydraulic efficiency eta (0 < eta <= 1)
    """
    if flow_lpm < 0 or head_m < 0 or efficiency <= 0 or efficiency > 1:
        raise ValueError("Invalid pump inputs. Flow and head must be >= 0 and efficiency in (0, 1].")

    flow_m3s = flow_lpm / 60000.0
    flow_m3h = flow_lpm * 0.06
    head_bar = head_m * ((WATER_DENSITY * GRAVITY) / 100000.0)

    # Hydraulic power Ph (kW) = (rho * g * Q * H) / 1000
    hydraulic_power_kw = (WATER_DENSITY * GRAVITY * flow_m3s * head_m) / 1000.0
    brake_power_kw = hydraulic_power_kw / efficiency if efficiency > 0 else 0.0

    # Conservative motor sizing margin (1.15x non-overloading allowance per NFPA 20 practice)
    min_recommended_kw = brake_power_kw * 1.15
    recommended_motor_kw = next(
        (rating for rating in IEC_MOTOR_RATINGS_KW if rating >= min_recommended_kw),
        math.ceil(min_recommended_kw / 50.0) * 50.0,
    ) if min_recommended_kw > 0 else 0.0

    # NFPA 20 reference check points
    flow_150_lpm = flow_lpm * 1.5
    head_at_150_m = head_m * 0.65
    max_churn_head_m = head_m * 1.40

    sizing_note = (
        f"Select standard {recommended_motor_kw:g} kW IEC electric motor (15% non-overloading margin over "
        f"{brake_power_kw:.2f} kW brake power). Verify against vendor curve at 150% flow "
        f"({flow_150_lpm:.0f} L/min @ ≥ {head_at_150_m:.1f} m) and max churn ≤ {max_churn_head_m:.1f} m."
    )

    return {
        "flow_lpm": round(flow_lpm, 2),
        "flow_m3h": round(flow_m3h, 2),
        "head_m": round(head_m, 2),
        "head_bar": round(head_bar, 3),
        "efficiency": round(efficiency, 3),
        "hydraulic_power_kw": round(hydraulic_power_kw, 3),
        "brake_power_kw": round(brake_power_kw, 3),
        "recommended_motor_kw": recommended_motor_kw,
        "nfpa20_150_flow_lpm": round(flow_150_lpm, 1),
        "nfpa20_min_head_at_150_m": round(head_at_150_m, 2),
        "nfpa20_max_churn_head_m": round(max_churn_head_m, 2),
        "motor_sizing_note": sizing_note,
    }
