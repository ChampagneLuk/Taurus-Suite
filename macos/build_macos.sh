#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BUILD_DIR="$ROOT_DIR/build-macos"

echo "==> Configuring Taurus Suite v4.0 macOS Universal Build (arm64 + x86_64, macOS 14.2+)..."
cmake -S "$ROOT_DIR/macos" -B "$BUILD_DIR" \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_OSX_DEPLOYMENT_TARGET=14.2 \
  -DCMAKE_OSX_ARCHITECTURES="arm64;x86_64"

echo "==> Building taurus-audio-daemon and test_dsp..."
cmake --build "$BUILD_DIR" --parallel

echo "==> Verifying Universal Binary architectures..."
lipo -info "$BUILD_DIR/taurus-audio-daemon"

echo "==> Running native macOS C++ DSP unit test suite..."
"$BUILD_DIR/test_dsp"

echo "==> Packaging taurus-suite-macos-universal.tar.gz..."
STAGE="$BUILD_DIR/stage"
rm -rf "$STAGE"
mkdir -p "$STAGE/bin" "$STAGE/dist" "$STAGE/scripts" "$STAGE/theme/TaurusGlass" "$STAGE/ir"
cp "$BUILD_DIR/taurus-audio-daemon" "$STAGE/bin/taurus-audio-daemon"
chmod +x "$STAGE/bin/taurus-audio-daemon"
cp "$ROOT_DIR/dist/taurus-suite.js" "$STAGE/dist/taurus-suite.js"
cp "$ROOT_DIR/scripts/soulseek_helper.py" "$STAGE/scripts/soulseek_helper.py"
cp "$ROOT_DIR/scripts/gen_hrir.py" "$STAGE/scripts/gen_hrir.py"
cp "$ROOT_DIR/theme/TaurusGlass/"* "$STAGE/theme/TaurusGlass/"
cp "$ROOT_DIR/README.md" "$ROOT_DIR/LICENSE" "$STAGE/"
IR_DIR="$HOME/Library/Application Support/TaurusReverb/ir"
if [ -d "$IR_DIR" ]; then
  cp "$IR_DIR/"*.wav "$STAGE/ir/" 2>/dev/null || true
fi

tar -czf "$ROOT_DIR/taurus-suite-macos-universal.tar.gz" -C "$STAGE" .
echo "==> Done: $ROOT_DIR/taurus-suite-macos-universal.tar.gz"
