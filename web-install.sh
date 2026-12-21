#!/usr/bin/env bash
# Taurus Suite v4.1 — 1-Line Full macOS (14.2+ Apple Silicon & Intel) Installer
# Usage: curl -fsSL https://raw.githubusercontent.com/ChampagneLuk/Taurus-Suite/main/web-install.sh | bash
set -euo pipefail

REPO="ChampagneLuk/Taurus-Suite"
TAR_URL="https://github.com/$REPO/releases/latest/download/taurus-suite-macos-universal.tar.gz"
APP_SUPPORT="$HOME/Library/Application Support/TaurusReverb"
LAUNCH_AGENTS="$HOME/Library/LaunchAgents"
PLIST_PATH="$LAUNCH_AGENTS/com.taurus.suite.daemon.plist"

echo "=================================================================="
echo "  Taurus Suite v4.1 — Native macOS CoreAudio + Lossless Installer "
echo "=================================================================="

if [ "$(uname -s)" != "Darwin" ]; then
  echo "Error: This installer is for macOS (Darwin). On Windows use web-install.ps1."
  exit 1
fi

if [ ! -d "/Applications/Spotify.app" ] && [ ! -d "$HOME/Applications/Spotify.app" ]; then
  echo "Error: Spotify Desktop (/Applications/Spotify.app) not found. Install Spotify Desktop first."
  exit 1
fi

# 1. Check / auto-install Spicetify CLI
export PATH="$HOME/.spicetify:/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v spicetify >/dev/null 2>&1; then
  echo "==> Installing Spicetify CLI..."
  curl -fsSL https://raw.githubusercontent.com/spicetify/cli/main/install.sh | sh
  export PATH="$HOME/.spicetify:$PATH"
fi

# 2. Download & unpack latest universal macOS release bundle
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "==> Downloading latest Taurus Suite macOS universal release..."
curl -fsSL "$TAR_URL" -o "$TMP_DIR/taurus-suite-macos.tar.gz"
tar -xzf "$TMP_DIR/taurus-suite-macos.tar.gz" -C "$TMP_DIR"

# 3. Install Spicetify extension & TaurusGlass theme
SP_USERDATA="$(spicetify path userdata)"
mkdir -p "$SP_USERDATA/Extensions" "$SP_USERDATA/Themes/TaurusGlass"
cp -f "$TMP_DIR/dist/taurus-suite.js" "$SP_USERDATA/Extensions/taurus-suite.js"
cp -f "$TMP_DIR/theme/TaurusGlass/"* "$SP_USERDATA/Themes/TaurusGlass/"

spicetify config extensions taurus-suite.js >/dev/null
spicetify config current_theme TaurusGlass color_scheme TaurusDark inject_css 1 inject_theme_js 1 replace_colors 1 disable_sentry 1 disable_ui_logging 1 remove_rtl_rule 1 expose_apis 1 >/dev/null

echo "==> Applying Spicetify..."
if ! spicetify apply >/dev/null 2>&1; then
  spicetify backup apply
fi

# 4. Install native CoreAudio daemon, Python helper & 7-room HRIRs
mkdir -p "$APP_SUPPORT/bin" "$APP_SUPPORT/ir" "$APP_SUPPORT/lossless" "$LAUNCH_AGENTS"
cp -f "$TMP_DIR/bin/taurus-audio-daemon" "$APP_SUPPORT/bin/taurus-audio-daemon"
chmod +x "$APP_SUPPORT/bin/taurus-audio-daemon"
cp -f "$TMP_DIR/scripts/soulseek_helper.py" "$APP_SUPPORT/soulseek_helper.py"
if [ -d "$TMP_DIR/ir" ] && ls "$TMP_DIR/ir/"*.wav >/dev/null 2>&1; then
  cp -f "$TMP_DIR/ir/"*.wav "$APP_SUPPORT/ir/"
elif command -v python3 >/dev/null 2>&1 && [ -f "$TMP_DIR/scripts/gen_hrir.py" ]; then
  python3 "$TMP_DIR/scripts/gen_hrir.py" || true
fi

# Clear Gatekeeper quarantine flag on downloaded unsigned binary
xattr -dr com.apple.quarantine "$APP_SUPPORT/bin/taurus-audio-daemon" 2>/dev/null || true

# 5. Install & start LaunchAgent so daemon starts automatically on login
cat > "$PLIST_PATH" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>com.taurus.suite.daemon</string>
    <key>ProgramArguments</key>
    <array>
        <string>$APP_SUPPORT/bin/taurus-audio-daemon</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>StandardOutPath</key>
    <string>$APP_SUPPORT/daemon.out.log</string>
    <key>StandardErrorPath</key>
    <string>$APP_SUPPORT/daemon.err.log</string>
</dict>
</plist>
EOF

launchctl bootout "gui/$(id -u)" "$PLIST_PATH" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST_PATH"

echo ""
echo "==> Taurus Suite v4.1 installed on macOS!"
echo "    Note: On first Spotify launch, allow 'System Audio Recording Only' when macOS prompts"
echo "    for CoreAudio Process Tap audio routing."
open -a Spotify || true
