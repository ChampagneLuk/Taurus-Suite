$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$DllSrc = Join-Path $Root "build\version.dll"
$ExtSrc = Join-Path $Root "spicetify\taurus-suite.js"
if (-not (Test-Path $ExtSrc)) { $ExtSrc = Join-Path $Root "dist\taurus-suite.js" }
$ThemeSrc = Join-Path $Root "theme\TaurusGlass"
$SlskSrc = Join-Path $Root "scripts\soulseek_helper.py"
$GenHrirSrc = Join-Path $Root "scripts\gen_hrir.py"
$UninstallSrc = Join-Path $Root "uninstall.ps1"
$IrSrc = Join-Path $Root "ir"

$SpotifyDir = Join-Path $env:APPDATA "Spotify"
$DllDst = Join-Path $SpotifyDir "version.dll"
$ExtDir = Join-Path $env:APPDATA "spicetify\Extensions"
$ThemeDst = Join-Path $env:APPDATA "spicetify\Themes\TaurusGlass"
$TaurusDataDir = Join-Path $env:APPDATA "TaurusReverb"
$SlskDst = Join-Path $TaurusDataDir "soulseek_helper.py"
$IrDst = Join-Path $TaurusDataDir "ir"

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

$SpicetifyLocalDir = Join-Path $env:LOCALAPPDATA "spicetify"
$pathParts = ($env:PATH -split ';') | Where-Object { $_ }
if ((Test-Path (Join-Path $SpicetifyLocalDir "spicetify.exe")) -and ($pathParts -notcontains $SpicetifyLocalDir)) {
    $env:PATH = "$SpicetifyLocalDir;$env:PATH"
}
if (-not (Get-Command spicetify -ErrorAction SilentlyContinue)) {
    throw "Spicetify CLI not found. Install Spicetify first (or use web-install.ps1 which installs Spicetify automatically)."
}

$IsAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)

function Invoke-SpicetifySafe {
    param([string[]]$SpArgs, [switch]$IgnoreError)
    $allArgs = @($SpArgs)
    if ($IsAdmin) { $allArgs += "--bypass-admin" }
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        # Pipe output directly to host so stdout never pollutes the integer return code!
        & spicetify @allArgs | Out-Host
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevEap
    }
    if (-not $IgnoreError -and $code -ne 0) {
        throw "spicetify $($SpArgs -join ' ') failed with exit code $code"
    }
    return [int]$code
}

$RealPy = Get-RealPython
$BundleScript = Join-Path $Root "scripts\bundle_ext.py"
if ((Test-Path $BundleScript) -and $RealPy) {
    Write-Host "==> Bundling Spicetify v4.1 extension..."
    & $RealPy $BundleScript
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
for ($i = 0; $i -lt 25; $i++) {
    if (-not (Get-Process Spotify -ErrorAction SilentlyContinue)) { break }
    Start-Sleep -Milliseconds 200
}
Start-Sleep -Milliseconds 300

Write-Host "==> Installing Taurus Audio Suite v4.1 WASAPI + Lossless DLL to $DllDst"
try {
    Copy-Item -Force $DllSrc $DllDst
} catch {
    # Fallback if Windows/AV briefly holds a file lock on the existing DLL: rename aside then copy.
    $oldDll = "$DllDst.old"
    if (Test-Path $oldDll) { Remove-Item -Force $oldDll -ErrorAction SilentlyContinue }
    if (Test-Path $DllDst) { Move-Item -Force $DllDst $oldDll }
    Copy-Item -Force $DllSrc $DllDst
}

Write-Host "==> Installing helper daemon, HRIR rooms & local uninstaller to $TaurusDataDir"
New-Item -ItemType Directory -Force -Path $TaurusDataDir, (Join-Path $TaurusDataDir "lossless"), $IrDst | Out-Null
if (Test-Path $SlskSrc) { Copy-Item -Force $SlskSrc $SlskDst }
if (Test-Path $UninstallSrc) { Copy-Item -Force $UninstallSrc (Join-Path $TaurusDataDir "uninstall.ps1") }
if (Test-Path $IrSrc) {
    Copy-Item -Force (Join-Path $IrSrc "*.wav") $IrDst -ErrorAction SilentlyContinue
}
$irCount = (Get-ChildItem -Path $IrDst -Filter "*.wav" -ErrorAction SilentlyContinue | Measure-Object).Count
if ($irCount -eq 0 -and (Test-Path $GenHrirSrc) -and $RealPy) {
    Write-Host "    Generating built-in 7-room HRIR files..."
    & $RealPy $GenHrirSrc
}

Write-Host "==> Installing Taurus PC Suite v4.1 Spicetify extension..."
New-Item -ItemType Directory -Force -Path $ExtDir | Out-Null
Copy-Item -Force $ExtSrc (Join-Path $ExtDir "taurus-suite.js")
if (Test-Path (Join-Path $ExtDir "taurus-reverb.js")) {
    Remove-Item -Force (Join-Path $ExtDir "taurus-reverb.js")
}

Write-Host "==> Installing TaurusGlass Liquid Glass theme..."
New-Item -ItemType Directory -Force -Path $ThemeDst | Out-Null
Copy-Item -Recurse -Force (Join-Path $ThemeSrc "*") $ThemeDst

# Optimize Spotify Desktop prefs cache cap (idempotent: only adds if user hasn't set storage.size)
$SpotifyPrefs = Join-Path $SpotifyDir "prefs"
if (Test-Path $SpotifyPrefs) {
    try {
        $prefsRaw = Get-Content -Raw -Path $SpotifyPrefs -Encoding UTF8
        if ($prefsRaw -and ($prefsRaw -notmatch "(?m)^storage\.size=")) {
            Add-Content -Path $SpotifyPrefs -Value "`nstorage.size=1024" -Encoding UTF8
            Write-Host "==> Applied Spotify cache cap (storage.size=1024 MB) in prefs"
        }
    } catch {}
}

Write-Host "==> Configuring Spicetify (TaurusGlass + Taurus Suite v4.1 + Spotify Performance flags)..."
Invoke-SpicetifySafe @("config", "extensions", "taurus-reverb.js-") -IgnoreError | Out-Null
Invoke-SpicetifySafe @("config", "extensions", "taurus-suite.js") | Out-Null
Invoke-SpicetifySafe @(
    "config",
    "current_theme", "TaurusGlass",
    "color_scheme", "TaurusDark",
    "inject_css", "1",
    "inject_theme_js", "1",
    "replace_colors", "1",
    "disable_sentry", "1",
    "disable_ui_logging", "1",
    "remove_rtl_rule", "1",
    "expose_apis", "1"
) | Out-Null

$HasBackup = Test-Path (Join-Path $env:APPDATA "spicetify\Backup\xpui.spa")
if ($HasBackup) {
    $applyCode = Invoke-SpicetifySafe @("apply") -IgnoreError
    if ($applyCode -ne 0) {
        Write-Host "    spicetify apply needed fresh backup; running spicetify restore backup apply..."
        $rbCode = Invoke-SpicetifySafe @("restore", "backup", "apply") -IgnoreError
        if ($rbCode -ne 0) {
            Invoke-SpicetifySafe @("backup", "apply") | Out-Null
        }
    }
} else {
    Invoke-SpicetifySafe @("backup", "apply") | Out-Null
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

Write-Host "==> Taurus Suite v4.1 installed cleanly."
