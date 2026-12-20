# Taurus Suite — 1-Line Full Windows Suite Installer
# Usage: irm https://raw.githubusercontent.com/ChampagneLuk/Taurus-Suite/main/web-install.ps1 | iex
$ErrorActionPreference = "Stop"

$Repo = "ChampagneLuk/Taurus-Suite"
$ZipUrl = "https://github.com/$Repo/releases/latest/download/taurus-suite-win64.zip"
$SpotifyExe = Join-Path $env:APPDATA "Spotify\Spotify.exe"

Write-Host ""
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  Taurus Suite — Full Windows WASAPI + Lossless Installer " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

if (-not (Test-Path $SpotifyExe)) {
    throw "Classic Spotify Desktop not found at $SpotifyExe. Install the standard Spotify Desktop client (not Microsoft Store)."
}

# Refresh PATH if Spicetify was just installed in this session
$SpicetifyLocalDir = Join-Path $env:LOCALAPPDATA "spicetify"
if ((Test-Path (Join-Path $SpicetifyLocalDir "spicetify.exe")) -and ($env:PATH -notlike "*$SpicetifyLocalDir*")) {
    $env:PATH = "$SpicetifyLocalDir;$env:PATH"
}
if (-not (Get-Command spicetify -ErrorAction SilentlyContinue)) {
    throw "Spicetify CLI not found. Install Spicetify first: iwr -useb https://raw.githubusercontent.com/spicetify/cli/main/install.ps1 | iex"
}

# Ensure Spicetify config-xpui.ini exists on brand-new Spicetify installs
$SpicetifyCfg = Join-Path $env:APPDATA "spicetify\config-xpui.ini"
if (-not (Test-Path $SpicetifyCfg)) {
    Write-Host "==> Initializing fresh Spicetify config..."
    $isAdm = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    if ($isAdm) { & spicetify --bypass-admin | Out-Null } else { & spicetify | Out-Null }
}

# Ensure Python 3 and FFmpeg are available (used for Apple Music 1080p Animated Artworks + Soulseek FLAC)
if (-not (Get-Command python -ErrorAction SilentlyContinue) -and -not (Get-Command pythonw -ErrorAction SilentlyContinue)) {
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        Write-Host "==> Installing Python 3 via winget (for Animated Artwork & Soulseek helper)..."
        winget install -e --id Python.Python.3.12 --accept-source-agreements --accept-package-agreements --silent
    } else {
        Write-Host "[!] Python 3 not found. Install Python 3 to enable Apple Music Animated Artwork & Soulseek FLAC." -ForegroundColor Yellow
    }
}
if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        Write-Host "==> Installing FFmpeg via winget (for 1080p VP8 WebM Animated Artworks)..."
        winget install -e --id Gyan.FFmpeg --accept-source-agreements --accept-package-agreements --silent
    } else {
        Write-Host "[!] FFmpeg not found. Install FFmpeg to enable 1080p Animated Artworks in Spotify Desktop." -ForegroundColor Yellow
    }
}

$TmpDir = Join-Path $env:TEMP ("taurus-suite-install-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
$ZipPath = Join-Path $TmpDir "taurus-suite-win64.zip"
New-Item -ItemType Directory -Force -Path $TmpDir | Out-Null

try {
    Write-Host "==> Downloading latest pre-built Taurus Suite release from GitHub..."
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -Uri $ZipUrl -OutFile $ZipPath -UseBasicParsing

    Write-Host "==> Extracting package..."
    Expand-Archive -Path $ZipPath -DestinationPath $TmpDir -Force

    $IrSrc = Join-Path $TmpDir "ir"
    if (Test-Path $IrSrc) {
        $IrDst = Join-Path $env:APPDATA "TaurusReverb\ir"
        New-Item -ItemType Directory -Force -Path $IrDst | Out-Null
        Copy-Item -Force "$IrSrc\*.wav" $IrDst
    }

    Write-Host "==> Running Taurus Suite installer..."
    & powershell -ExecutionPolicy Bypass -File (Join-Path $TmpDir "install.ps1")
    if ($LASTEXITCODE -ne 0) { throw "install.ps1 exited with code $LASTEXITCODE" }

    Write-Host ""
    Write-Host "==> Done! Launching Spotify Desktop with Taurus Suite..." -ForegroundColor Green
    Start-Process $SpotifyExe
} finally {
    if (Test-Path $TmpDir) {
        Remove-Item -Recurse -Force $TmpDir -ErrorAction SilentlyContinue
    }
}
