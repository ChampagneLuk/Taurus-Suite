$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$AvrtSrc = Join-Path $Root "build\avrt.dll"
$ExtSrc = Join-Path $Root "mystify\taurus-audio.js"
$SlskSrc = Join-Path $Root "scripts\soulseek_helper.py"
$GenHrirSrc = Join-Path $Root "scripts\gen_hrir.py"
$IrSrc = Join-Path $Root "ir"

$MystifyDataDir = Join-Path $env:LOCALAPPDATA "Mystify"
$MystifyExtDir = Join-Path $MystifyDataDir "extensions"
$TaurusDataDir = Join-Path $env:APPDATA "TaurusReverb"
$SlskDst = Join-Path $TaurusDataDir "soulseek_helper.py"
$IrDst = Join-Path $TaurusDataDir "ir"

$MystifyExe = $null
foreach ($cand in @(
    (Join-Path $env:LOCALAPPDATA "Programs\Mystify\Mystify.exe"),
    (Join-Path $env:LOCALAPPDATA "Mystify\Mystify.exe"),
    "C:\Program Files\Mystify\Mystify.exe",
    "C:\Program Files (x86)\Mystify\Mystify.exe"
)) {
    if (Test-Path $cand) { $MystifyExe = $cand; break }
}
if (-not $MystifyExe) {
    $proc = Get-Process Mystify -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($proc -and $proc.Path) { $MystifyExe = $proc.Path }
}
if (-not $MystifyExe) {
    throw "Mystify.exe not found. Install Mystify first (https://github.com/Angelydapeely56/Mystify)."
}
if (-not (Test-Path $AvrtSrc)) {
    throw "Missing $AvrtSrc. Run build.bat first."
}
if (-not (Test-Path $ExtSrc)) {
    throw "Missing $ExtSrc."
}

$MystifyDir = Split-Path -Parent $MystifyExe
$AvrtDst = Join-Path $MystifyDir "avrt.dll"

function Get-RealPython {
    foreach ($name in @("python", "python3", "py")) {
        foreach ($cmd in (Get-Command $name -All -ErrorAction SilentlyContinue)) {
            $p = $cmd.Source
            if (-not $p -or $p -like "*\WindowsApps\*") { continue }
            $prevEap = $ErrorActionPreference
            $ErrorActionPreference = "Continue"
            try {
                $ver = & $p -c "import sys; print(sys.version_info[0]*100+sys.version_info[1])" 2>$null
                if ($LASTEXITCODE -eq 0 -and [int]$ver -ge 308) { return $p }
            } catch {} finally { $ErrorActionPreference = $prevEap }
        }
    }
    return $null
}

Write-Host "==> Closing running Mystify & Soulseek helper instances..."
Get-Process Mystify -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name LIKE 'python%' AND CommandLine LIKE '%soulseek_helper.py%'" -ErrorAction SilentlyContinue |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
for ($i = 0; $i -lt 25; $i++) {
    if (-not (Get-Process Mystify -ErrorAction SilentlyContinue)) { break }
    Start-Sleep -Milliseconds 200
}
Start-Sleep -Milliseconds 300

Write-Host "==> Installing Taurus Audio Engine (avrt.dll) to $AvrtDst"
try {
    Copy-Item -Force $AvrtSrc $AvrtDst
} catch {
    $oldDll = "$AvrtDst.old"
    if (Test-Path $oldDll) { Remove-Item -Force $oldDll -ErrorAction SilentlyContinue }
    if (Test-Path $AvrtDst) { Move-Item -Force $AvrtDst $oldDll }
    Copy-Item -Force $AvrtSrc $AvrtDst
}

Write-Host "==> Installing helper daemon & 7-room HRIR impulses to $TaurusDataDir"
New-Item -ItemType Directory -Force -Path $TaurusDataDir, (Join-Path $TaurusDataDir "lossless"), $IrDst | Out-Null
if (Test-Path $SlskSrc) { Copy-Item -Force $SlskSrc $SlskDst }
if (Test-Path $IrSrc) { Copy-Item -Force (Join-Path $IrSrc "*.wav") $IrDst -ErrorAction SilentlyContinue }
$irCount = (Get-ChildItem -Path $IrDst -Filter "*.wav" -ErrorAction SilentlyContinue | Measure-Object).Count
$RealPy = Get-RealPython
if ($irCount -eq 0 -and (Test-Path $GenHrirSrc) -and $RealPy) {
    Write-Host "    Generating built-in 7-room HRIR files..."
    & $RealPy $GenHrirSrc
}

Write-Host "==> Installing native Mystify extension to $MystifyExtDir\taurus-audio.js"
New-Item -ItemType Directory -Force -Path $MystifyExtDir | Out-Null
Copy-Item -Force $ExtSrc (Join-Path $MystifyExtDir "taurus-audio.js")
$OldSpicetifyExt = Join-Path $MystifyExtDir "taurus-suite.js"
if (Test-Path $OldSpicetifyExt) {
    Write-Host "    Removing incompatible Spicetify taurus-suite.js from Mystify extensions folder..."
    Remove-Item -Force $OldSpicetifyExt -ErrorAction SilentlyContinue
}

Write-Host "==> Ensuring Windows Firewall allows LAN Web Jam (TCP 49732, Private profile only)..."
try {
    $ruleName = "Taurus Web Jam (Spotify LAN)"
    if (-not (Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue)) {
        New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Action Allow -Protocol TCP -LocalPort 49732 -Profile Private | Out-Null
    }
} catch {
    Write-Host "    (Firewall rule skipped: $($_.Exception.Message))"
}

Write-Host ""
Write-Host "==> Taurus Audio Engine for Mystify installed cleanly!" -ForegroundColor Green
Write-Host "    1. Open Mystify -> Settings -> Extensions -> enable 'Taurus Audio Engine'."
Write-Host "    2. Adjust DSP in Mystify Settings, or press Ctrl+Shift+T to open the Live Console at http://127.0.0.1:49731/ui."
