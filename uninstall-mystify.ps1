$ErrorActionPreference = "Stop"

Write-Host "==> Closing Mystify..."
Get-Process Mystify -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 600

foreach ($cand in @(
    (Join-Path $env:LOCALAPPDATA "Programs\Mystify\avrt.dll"),
    (Join-Path $env:LOCALAPPDATA "Mystify\avrt.dll"),
    "C:\Program Files\Mystify\avrt.dll",
    "C:\Program Files (x86)\Mystify\avrt.dll"
)) {
    if (Test-Path $cand) {
        Remove-Item -Force $cand
        Write-Host "    Removed $cand"
    }
}

$ExtPath = Join-Path $env:LOCALAPPDATA "Mystify\extensions\taurus-audio.js"
if (Test-Path $ExtPath) {
    Remove-Item -Force $ExtPath
    Write-Host "    Removed $ExtPath"
}

Write-Host "==> Taurus Audio Engine uninstalled from Mystify cleanly." -ForegroundColor Green
