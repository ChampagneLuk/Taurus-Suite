# Taurus Suite v4.1 — 1-Line Full Windows Suite Installer (Auto-installs Spicetify + Marketplace if missing)
# Usage: irm https://raw.githubusercontent.com/ChampagneLuk/Taurus-Suite/main/web-install.ps1 | iex
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$Repo = "ChampagneLuk/Taurus-Suite"
$ZipUrl = "https://github.com/$Repo/releases/latest/download/taurus-suite-win64.zip"
$SpotifyDir = Join-Path $env:APPDATA "Spotify"
$SpotifyExe = Join-Path $SpotifyDir "Spotify.exe"
$SpotifyPrefs = Join-Path $SpotifyDir "prefs"

Write-Host ""
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  Taurus Suite v4.1 — Full Windows WASAPI + Lossless Setup  " -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan

if (-not [Environment]::Is64BitOperatingSystem -or $env:PROCESSOR_ARCHITECTURE -eq "ARM64") {
    throw "Taurus Suite Windows native WASAPI engine requires 64-bit x64 Windows."
}

[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

if (-not (Test-Path $SpotifyExe)) {
    throw "Classic Spotify Desktop not found at $SpotifyExe. Install the standard Spotify Desktop client from https://www.spotify.com/download/windows/ (not Microsoft Store), open it once, and re-run this installer."
}
if (-not (Test-Path $SpotifyPrefs)) {
    Write-Host "==> Starting Spotify briefly to generate initial prefs file..." -ForegroundColor Yellow
    $sp = Start-Process $SpotifyExe -PassThru
    for ($i = 0; $i -lt 30 -and -not (Test-Path $SpotifyPrefs); $i++) { Start-Sleep -Milliseconds 500 }
    if (-not (Test-Path $SpotifyPrefs)) {
        throw "Spotify prefs file not found at $SpotifyPrefs. Open Spotify, sign in once, then re-run this command."
    }
    Get-Process Spotify -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 600
}

$IsAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)

function Invoke-SpicetifySafe {
    param([string[]]$SpArgs)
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
    if ($code -ne 0) {
        throw "spicetify $($SpArgs -join ' ') failed with exit code $code"
    }
}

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

# 1. Check / auto-install Spicetify CLI (non-interactive, works elevated or standard)
$SpicetifyLocalDir = Join-Path $env:LOCALAPPDATA "spicetify"
$pathParts = ($env:PATH -split ';') | Where-Object { $_ }
if ((Test-Path (Join-Path $SpicetifyLocalDir "spicetify.exe")) -and ($pathParts -notcontains $SpicetifyLocalDir)) {
    $env:PATH = "$SpicetifyLocalDir;$env:PATH"
}
if (-not (Get-Command spicetify -ErrorAction SilentlyContinue)) {
    Write-Host "==> Spicetify CLI not found. Installing latest Spicetify automatically..." -ForegroundColor Cyan
    $rel = Invoke-RestMethod -Uri "https://api.github.com/repos/spicetify/cli/releases/latest" -Headers @{ "User-Agent" = "TaurusSuite-Installer" }
    $tag = $rel.tag_name
    $ver = $tag.TrimStart("v")
    $spZipUrl = "https://github.com/spicetify/cli/releases/download/$tag/spicetify-$ver-windows-x64.zip"
    $spZip = Join-Path $env:TEMP ("spicetify-" + $ver + "-" + [guid]::NewGuid().ToString("N").Substring(0, 6) + ".zip")

    New-Item -ItemType Directory -Force -Path $SpicetifyLocalDir | Out-Null
    Write-Host "    Downloading Spicetify $tag..."
    try {
        Invoke-WebRequest -Uri $spZipUrl -OutFile $spZip -UseBasicParsing
        Expand-Archive -Path $spZip -DestinationPath $SpicetifyLocalDir -Force
    } finally {
        Remove-Item -Force $spZip -ErrorAction SilentlyContinue
    }

    $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
    $uParts = @($userPath -split ';') | Where-Object { $_ }
    if ($uParts -notcontains $SpicetifyLocalDir) {
        $newPath = if ($userPath) { "$userPath;$SpicetifyLocalDir" } else { $SpicetifyLocalDir }
        [Environment]::SetEnvironmentVariable("Path", $newPath, "User")
    }
    $env:PATH = "$SpicetifyLocalDir;$env:PATH"
    Write-Host "    Spicetify $tag installed to $SpicetifyLocalDir" -ForegroundColor Green
}

# Initialize Spicetify config-xpui.ini if this is a brand-new install
$SpicetifyCfg = Join-Path $env:APPDATA "spicetify\config-xpui.ini"
if (-not (Test-Path $SpicetifyCfg)) {
    Write-Host "==> Initializing Spicetify configuration..."
    Invoke-SpicetifySafe @("path", "userdata") | Out-Null
}

# 2. Auto-install Spicetify Marketplace if not already present (non-interactive)
$MarketDir = Join-Path $env:APPDATA "spicetify\CustomApps\marketplace"
if (-not (Test-Path (Join-Path $MarketDir "index.js"))) {
    Write-Host "==> Installing Spicetify Marketplace..." -ForegroundColor Cyan
    $mkTmp = Join-Path $env:TEMP ("spicetify-mp-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
    $mkZip = Join-Path $mkTmp "marketplace.zip"
    New-Item -ItemType Directory -Force -Path $mkTmp, $MarketDir | Out-Null
    try {
        Invoke-WebRequest -Uri "https://github.com/spicetify/marketplace/releases/latest/download/marketplace.zip" -OutFile $mkZip -UseBasicParsing
        Expand-Archive -Path $mkZip -DestinationPath $mkTmp -Force
        Remove-Item -Force $mkZip -ErrorAction SilentlyContinue
        $distDir = Join-Path $mkTmp "marketplace-dist"
        if (Test-Path $distDir) {
            Copy-Item -Recurse -Force "$distDir\*" $MarketDir
        } else {
            Copy-Item -Recurse -Force "$mkTmp\*" $MarketDir
        }
        Invoke-SpicetifySafe @("config", "custom_apps", "marketplace") | Out-Null
        Write-Host "    Spicetify Marketplace installed." -ForegroundColor Green
    } catch {
        Write-Host "    (Spicetify Marketplace skipped: $($_.Exception.Message))" -ForegroundColor Yellow
    } finally {
        Remove-Item -Recurse -Force $mkTmp -ErrorAction SilentlyContinue
    }
}

# 3. Ensure real Python 3.8+ (ignoring WindowsApps Store stubs) and FFmpeg are available
$PathNeedsRefresh = $false
if (-not (Get-RealPython)) {
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        Write-Host "==> Installing Python 3 via winget (for Animated Artwork & Soulseek helper)..."
        winget install -e --id Python.Python.3.12 --accept-source-agreements --accept-package-agreements --silent
        $PathNeedsRefresh = $true
    } else {
        Write-Host "[!] Python 3.8+ not found. Install Python 3 to enable Apple Music Animated Artwork & Soulseek FLAC." -ForegroundColor Yellow
    }
}
if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        Write-Host "==> Installing FFmpeg via winget (for 1080p VP8 WebM Animated Artworks)..."
        winget install -e --id Gyan.FFmpeg --accept-source-agreements --accept-package-agreements --silent
        $PathNeedsRefresh = $true
    } else {
        Write-Host "[!] FFmpeg not found. Install FFmpeg to enable 1080p Animated Artworks in Spotify Desktop." -ForegroundColor Yellow
    }
}
if ($PathNeedsRefresh) {
    $mPath = [Environment]::GetEnvironmentVariable("Path", "Machine")
    $uPath = [Environment]::GetEnvironmentVariable("Path", "User")
    $env:PATH = "$SpicetifyLocalDir;$uPath;$mPath"
}

# 4. Download & install latest pre-built Taurus Suite Windows package
$TmpDir = Join-Path $env:TEMP ("taurus-suite-install-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
$ZipPath = Join-Path $TmpDir "taurus-suite-win64.zip"
New-Item -ItemType Directory -Force -Path $TmpDir | Out-Null

try {
    Write-Host "==> Downloading latest pre-built Taurus Suite release from GitHub..."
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
    & (Join-Path $TmpDir "install.ps1")

    Write-Host ""
    Write-Host "==> Done! Launching Spotify Desktop with Taurus Suite..." -ForegroundColor Green
    if ($IsAdmin) {
        # Launch via explorer.exe so Spotify runs non-elevated (preserves drag-and-drop and UIPI compatibility).
        Start-Process "explorer.exe" -ArgumentList "`"$SpotifyExe`""
    } else {
        Start-Process $SpotifyExe
    }
} finally {
    if (Test-Path $TmpDir) {
        Remove-Item -Recurse -Force $TmpDir -ErrorAction SilentlyContinue
    }
}
