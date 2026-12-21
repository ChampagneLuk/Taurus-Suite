$ErrorActionPreference = "Stop"

$SpotifyDir = Join-Path $env:APPDATA "Spotify"
$DllDst = Join-Path $SpotifyDir "version.dll"
$ExtDir = Join-Path $env:APPDATA "spicetify\Extensions"
$ThemeDst = Join-Path $env:APPDATA "spicetify\Themes\TaurusGlass"

$IsAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)

function Invoke-SpicetifySafe {
    param([string[]]$SpArgs, [switch]$IgnoreError)
    $allArgs = @()
    if ($IsAdmin) { $allArgs += "--bypass-admin" }
    $allArgs += $SpArgs
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        & spicetify @allArgs
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevEap
    }
    if (-not $IgnoreError -and $code -ne 0) {
        throw "spicetify $($SpArgs -join ' ') failed with exit code $code"
    }
}

Write-Host "==> Closing running Spotify & Soulseek helper instances..."
Get-Process Spotify -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name LIKE 'python%' AND CommandLine LIKE '%soulseek_helper.py%'" -ErrorAction SilentlyContinue |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
for ($i = 0; $i -lt 25; $i++) {
    if (-not (Get-Process Spotify -ErrorAction SilentlyContinue)) { break }
    Start-Sleep -Milliseconds 200
}
Start-Sleep -Milliseconds 300

$SlskDst = Join-Path $env:APPDATA "TaurusReverb\soulseek_helper.py"
foreach ($p in @($DllDst, "$DllDst.old", $SlskDst, (Join-Path $ExtDir "taurus-suite.js"), (Join-Path $ExtDir "taurus-reverb.js"), (Join-Path $ExtDir "spicy-lyrics.mjs"))) {
    if (Test-Path $p) {
        Remove-Item -Force $p -ErrorAction SilentlyContinue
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

if (Get-Command spicetify -ErrorAction SilentlyContinue) {
    Invoke-SpicetifySafe @("config", "extensions", "taurus-suite.js-") -IgnoreError
    Invoke-SpicetifySafe @("config", "extensions", "taurus-reverb.js-") -IgnoreError
    Invoke-SpicetifySafe @("config", "extensions", "spicy-lyrics.mjs-") -IgnoreError
    Invoke-SpicetifySafe @("config", "current_theme", "marketplace", "color_scheme", "") -IgnoreError
    Invoke-SpicetifySafe @("apply") -IgnoreError
}

Write-Host "==> Taurus PC Suite completely uninstalled from Spotify."
