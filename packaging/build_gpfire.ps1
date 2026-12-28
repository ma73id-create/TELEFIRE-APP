# GPFIRE v3.0 — Windows Build & Packaging Script (PowerShell)
# Run from the repository root or adjust paths accordingly.

$ErrorActionPreference = "Stop"

Write-Host "=== 1. Setting up Python environment ===" -ForegroundColor Cyan
Set-Location -Path ".\backend"
if (-not (Test-Path ".\.venv\Scripts\python.exe")) {
    python -m venv .venv
}
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\pip.exe install -r requirements.txt

Write-Host "=== 2. Building standalone GPFIRE.exe via PyInstaller ===" -ForegroundColor Cyan
.\.venv\Scripts\pyinstaller.exe `
    --noconfirm `
    --clean `
    --onefile `
    --name "GPFIRE" `
    --add-data "..\web;web" `
    --hidden-import openpyxl `
    --hidden-import uvicorn `
    --hidden-import uvicorn.logging `
    --hidden-import uvicorn.loops.auto `
    --hidden-import uvicorn.protocols.http.auto `
    --hidden-import uvicorn.protocols.websockets.auto `
    --hidden-import uvicorn.lifespan.on `
    app\main.py

Write-Host "=== 3. Checking compiled executable ===" -ForegroundColor Green
if (-not (Test-Path ".\dist\GPFIRE.exe")) {
    throw "PyInstaller build failed: dist\GPFIRE.exe not found."
}
Write-Host "Built: $((Resolve-Path '.\dist\GPFIRE.exe').Path)" -ForegroundColor Green

Write-Host "=== 4. Packaging Windows installer via Inno Setup 6 ===" -ForegroundColor Cyan
Set-Location -Path ".."
$iscc = "C:\Program Files (x86)\Inno Setup 6\ISCC.exe"
if (Test-Path $iscc) {
    & $iscc ".\packaging\GPFIRE_Setup.iss"
    Write-Host "Installer built in .\dist_installer\GPFIRE_v3.0_Setup.exe" -ForegroundColor Green
} else {
    Write-Warning "Inno Setup 6 not found at '$iscc'. Install Inno Setup 6 and run: ISCC.exe .\packaging\GPFIRE_Setup.iss"
}
