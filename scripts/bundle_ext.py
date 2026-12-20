"""Bundles spicetify/src modules into publish-ready spicetify/taurus-suite.js and dist/taurus-suite.js."""
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_DIR = os.path.join(ROOT, "spicetify", "src")
OUT_FILES = [
    os.path.join(ROOT, "spicetify", "taurus-suite.js"),
    os.path.join(ROOT, "dist", "taurus-suite.js"),
]

# Order guarantees all runtime engines & helpers are initialized before 04_ui_panel.js binds UI controls.
PARTS = [
    "01_core.js",
    "02_playback_lib.js",
    "03_lyrics_visuals.js",
    "05_studio_pro.js",
    "06_library_social.js",
    "04_ui_panel.js",
]

HEADER = """// Taurus Suite v4.0 — All-in-One Spicetify Extension + Native Windows WASAPI / macOS CoreAudio Audio Engine
// Audiophile DSP: 10-Band True AutoEQ/REW Parametric EQ + 40+ Headphone DB, 15-Band EQ, 4-Stem Real-Time STFT Mixer,
// WSOLA Pitch Transposer (432/444Hz, ±12st) & Pitch-Preserved Time-Stretch, BS2B Crossfeed, Vintage Mastering FX,
// EBU R128 K-Weighted Smart ReplayGain + 4x True Peak Lookahead Limiter, Dynamic Sub-Bass Exciter, Binaural Focus Beats,
// Head-Tracking 3D Spatial Audio (Webcam ITD/ILD), HRIR Convolver + .wav/.sofa Importer, FDN Reverb, Metronome & Tap Tempo.
// Visuals & UI: 60 FPS FFT + Oscilloscope + Lissajous Vectorscope + Waterfall Spectrogram + Audiophile LUFS/DR/dBTP Meter,
// WebGL Liquid Mesh Shader, Interactive Vintage Deck Fullscreen (Vinyl/CD/Cassette), Classic 3D Cover Flow,
// Multi-Monitor Theater Pop-Out, Theme Studio, 5 Layout Presets, Win11 Mica/Acrylic & Taskbar Progress, Global Ctrl+K Palette.
// Lossless & DJ: Auto-Lossless FLAC/WAV + Anti-Fake-FLAC Spectral Analyzer, Predictive Queue Cache, Multi-Folder Library,
// Blind ABX Comparator, Tag/Convert (ALAC/Opus/MP3), Offline FX Renderer, Harmonic Camelot AutoMix w/ 220Hz Bass-Swap,
// DJ-Set Queue Sorter, CDJ Hot-Cues, Leading+Trailing Silence Trimmer, Smart Radio Filter Rules, Micro-Sampler 24-bit WAV.
// Lyrics, Library & Social: Word-by-Word ELRC Sync, Language Study Mode + Glossary, LRC Tap-to-Sync Editor, Track Dossier,
// HD Lyric Cards (1:1 & 9:16 PNG), Smart Playlists, Ghost Track Fixer, Set Ops, Fatigue Cooldown, Universal Importer,
// Clean New Releases Radar, 52-Week Heatmap, 1-5 Star Ratings & Notes, Discord RPC Pro, Multi-Platform Scrobbler,
// Listen Together + Cloudflare Quick Tunnel + Live Room Chat, Modular Bloat Cleaner, Account Snapshot, Pipeline Inspector, Safe Boot.
(function taurusPcSuiteV40() {
  "use strict";
"""

FOOTER = "\n})();\n"


def main():
    chunks = [HEADER]
    for name in PARTS:
        path = os.path.join(SRC_DIR, name)
        if not os.path.isfile(path):
            print(f"ERROR: missing source module {path}", file=sys.stderr)
            sys.exit(1)
        with open(path, "r", encoding="utf-8-sig") as f:
            chunks.append(f"\n  // --- {name} ---\n")
            chunks.append(f.read().rstrip() + "\n")
    chunks.append(FOOTER)
    bundle = "".join(chunks)

    # Atomic validate-before-replace so a syntax error never corrupts published extension files.
    tmp_check = os.path.join(ROOT, "spicetify", f".taurus-suite.{os.getpid()}.tmp.js")
    try:
        with open(tmp_check, "w", encoding="utf-8", newline="\n") as f:
            f.write(bundle)
        try:
            res = subprocess.run(["node", "--check", tmp_check], capture_output=True, text=True, timeout=15)
            if res.returncode != 0:
                print(res.stderr, file=sys.stderr)
                sys.exit(res.returncode)
            print("JS syntax check PASSED (node --check)")
        except FileNotFoundError:
            print("Note: node not found, skipped node --check")

        for out_path in OUT_FILES:
            os.makedirs(os.path.dirname(out_path), exist_ok=True)
            tmp_out = f"{out_path}.{os.getpid()}.tmp"
            with open(tmp_out, "w", encoding="utf-8", newline="\n") as f:
                f.write(bundle)
            os.replace(tmp_out, out_path)
            print(f"Wrote {out_path} ({len(bundle):,} bytes)")
    finally:
        if os.path.exists(tmp_check):
            try:
                os.remove(tmp_check)
            except OSError:
                pass


if __name__ == "__main__":
    main()
