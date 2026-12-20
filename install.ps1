$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$DllSrc = Join-Path $Root "build\version.dll"
$ExtSrc = Join-Path $Root "spicetify\taurus-suite.js"
if (-not (Test-Path $ExtSrc)) { $ExtSrc = Join-Path $Root "dist\taurus-suite.js" }
$ThemeSrc = Join-Path $Root "theme\TaurusGlass"
$SlskSrc = Join-Path $Root "scripts\soulseek_helper.py"
$IrSrc = Join-Path $Root "ir"

$SpotifyDir = Join-Path $env:APPDATA "Spotify"
$DllDst = Join-Path $SpotifyDir "version.dll"
$ExtDir = Join-Path $env:APPDATA "spicetify\Extensions"
$ThemeDst = Join-Path $env:APPDATA "spicetify\Themes\TaurusGlass"
$TaurusDataDir = Join-Path $env:APPDATA "TaurusReverb"
$SlskDst = Join-Path $TaurusDataDir "soulseek_helper.py"

$BundleScript = Join-Path $Root "scripts\bundle_ext.py"
if (Test-Path $BundleScript) {
    Write-Host "==> Bundling Spicetify v4.0 extension..."
    python $BundleScript
    if ($LASTEXITCODE -ne 0) { throw "bundle_ext.py failed" }
    $ExtSrc = Join-Path $Root "spicetify\taurus-suite.js"
}

if (-not (Test-Path $DllSrc)) {
    throw "Missing $DllSrc. Run build.bat first."
}
if (-not (Test-Path (Join-Path $SpotifyDir "Spotify.exe"))) {
    throw "Classic Spotify Desktop not found at $SpotifyDir"
}

Write-Host "==> Closing running Spotify & Soulseek helper instances..."
Get-Process Spotify -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name LIKE 'python%' AND CommandLine LIKE '%soulseek_helper.py%'" -ErrorAction SilentlyContinue |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 800

Write-Host "==> Installing Taurus Audio Suite v4.0 WASAPI + Lossless DLL to $DllDst"
Copy-Item -Force $DllSrc $DllDst

Write-Host "==> Installing Soulseek Lossless helper to $SlskDst"
New-Item -ItemType Directory -Force -Path $TaurusDataDir | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $TaurusDataDir "lossless") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $TaurusDataDir "ir") | Out-Null
if (Test-Path $SlskSrc) {
    Copy-Item -Force $SlskSrc $SlskDst
}
if (Test-Path $IrSrc) {
    Copy-Item -Force (Join-Path $IrSrc "*.wav") (Join-Path $TaurusDataDir "ir") -ErrorAction SilentlyContinue
}

Write-Host "==> Installing Taurus PC Suite Spicetify extension..."
New-Item -ItemType Directory -Force -Path $ExtDir | Out-Null
Copy-Item -Force $ExtSrc (Join-Path $ExtDir "taurus-suite.js")
if (Test-Path (Join-Path $ExtDir "taurus-reverb.js")) {
    Remove-Item -Force (Join-Path $ExtDir "taurus-reverb.js")
}

Write-Host "==> Installing TaurusGlass Liquid Glass theme..."
New-Item -ItemType Directory -Force -Path $ThemeDst | Out-Null
Copy-Item -Force (Join-Path $ThemeSrc "*") $ThemeDst

$IsAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)
$Bypass = if ($IsAdmin) { "--bypass-admin" } else { "" }

$HasBackup = Test-Path (Join-Path $env:APPDATA "spicetify\Backup\xpui.spa")
Write-Host "==> Configuring Spicetify (TaurusGlass + Taurus Suite v4.0)..."
if ($Bypass) {
    & spicetify config extensions taurus-reverb.js- $Bypass 2>$null
    & spicetify config extensions taurus-suite.js $Bypass
    & spicetify config current_theme TaurusGlass color_scheme TaurusDark inject_css 1 inject_theme_js 1 replace_colors 1 $Bypass
    if ($HasBackup) { & spicetify apply $Bypass } else { & spicetify backup apply $Bypass }
} else {
    & spicetify config extensions taurus-reverb.js- 2>$null
    & spicetify config extensions taurus-suite.js
    & spicetify config current_theme TaurusGlass color_scheme TaurusDark inject_css 1 inject_theme_js 1 replace_colors 1
    if ($HasBackup) { & spicetify apply } else { & spicetify backup apply }
}
if ($LASTEXITCODE -ne 0) {
    throw "spicetify apply failed with exit code $LASTEXITCODE"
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

Write-Host "==> Taurus Suite v4.0 installed cleanly."
