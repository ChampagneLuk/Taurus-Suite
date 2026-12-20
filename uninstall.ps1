$ErrorActionPreference = "Stop"

$SpotifyDir = Join-Path $env:APPDATA "Spotify"
$DllDst = Join-Path $SpotifyDir "version.dll"
$ExtDir = Join-Path $env:APPDATA "spicetify\Extensions"
$ThemeDst = Join-Path $env:APPDATA "spicetify\Themes\TaurusGlass"

Write-Host "==> Closing running Spotify & Soulseek helper instances..."
Get-Process Spotify -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name LIKE 'python%' AND CommandLine LIKE '%soulseek_helper.py%'" -ErrorAction SilentlyContinue |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 800

$SlskDst = Join-Path $env:APPDATA "TaurusReverb\soulseek_helper.py"
foreach ($p in @($DllDst, $SlskDst, (Join-Path $ExtDir "taurus-suite.js"), (Join-Path $ExtDir "taurus-reverb.js"), (Join-Path $ExtDir "spicy-lyrics.mjs"))) {
    if (Test-Path $p) {
        Remove-Item -Force $p
        Write-Host "==> Removed $p"
    }
}
if (Test-Path $ThemeDst) {
    Remove-Item -Recurse -Force $ThemeDst
    Write-Host "==> Removed $ThemeDst"
}

try {
    Remove-NetFirewallRule -DisplayName "Taurus Web Jam (Spotify LAN)" -ErrorAction SilentlyContinue
} catch {}

$IsAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)
$Bypass = if ($IsAdmin) { "--bypass-admin" } else { "" }

if ($Bypass) {
    & spicetify config extensions taurus-suite.js- $Bypass 2>$null
    & spicetify config extensions taurus-reverb.js- $Bypass 2>$null
    & spicetify config extensions spicy-lyrics.mjs- $Bypass 2>$null
    & spicetify config current_theme marketplace color_scheme "" $Bypass
    & spicetify apply $Bypass
} else {
    & spicetify config extensions taurus-suite.js- 2>$null
    & spicetify config extensions taurus-reverb.js- 2>$null
    & spicetify config extensions spicy-lyrics.mjs- 2>$null
    & spicetify config current_theme marketplace color_scheme ""
    & spicetify apply
}

Write-Host "==> Taurus PC Suite completely uninstalled from Spotify."
