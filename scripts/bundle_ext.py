"""Bundles spicetify/src/01..04 into publish-ready spicetify/taurus-suite.js and dist/taurus-suite.js."""
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_DIR = os.path.join(ROOT, "spicetify", "src")
OUT_FILES = [
    os.path.join(ROOT, "spicetify", "taurus-suite.js"),
    os.path.join(ROOT, "dist", "taurus-suite.js"),
]

PARTS = [
    "01_core.js",
    "02_playback_lib.js",
    "03_lyrics_visuals.js",
    "04_ui_panel.js",
]

HEADER = """// Taurus PC Suite v3.0 — All-in-One Spicetify Extension + Native Windows WASAPI Audio Engine
// Standalone Mode (Windows/macOS/Linux): Lyrics (LRCLIB + Translation/Romanization), Fullscreen,
// HD Covers, Themes (TaurusGlass/AMOLED/Apple), Wrapped Stats + 10k PlayLog, Custom Tags,
// True Shuffle, Smart Radio, Blocklist Auto-Skip, A-B Loop, Bookmarks, Playlist Dedup & Backup,
// Clean Links, SponsorBlock, Mouse Wheel Control, Ambient Sounds (WebAudio fallback), Config Backup.
// Full Windows Mode (+ version.dll): Lossless FLAC/WAV Replacement, Soulseek Downloader & Batch Queue,
// Native WASAPI Ambient Mixer, 9-Preset FDN Reverb, Karaoke/Sing, Pitch 432Hz/Varispeed, Spatial,
// BS2B Crossfeed, 15-Band EQ + AutoEq, 7-Room HRIR Convolver, Multiband/Night/Exciter/Lo-Fi/Sub-Bass,
// Auto-Ducking, Global Hotkeys, Mini-HUD/OSD, 24-bit WAV Recorder, Discord RPC, OBS Widget,
// Web Jam + LAN Audio Stream (/stream.wav), RGB/Ambilight Bridge, RAM Trimmer & Cache Cleaner.
(function taurusPcSuiteV3() {
  "use strict";
"""

FOOTER = "\n})();\n"


def main():
    chunks = [HEADER]
    for name in PARTS:
        path = os.path.join(SRC_DIR, name)
        with open(path, "r", encoding="utf-8") as f:
            chunks.append(f"\n  // --- {name} ---\n")
            chunks.append(f.read().rstrip() + "\n")
    chunks.append(FOOTER)
    bundle = "".join(chunks)

    for out_path in OUT_FILES:
        os.makedirs(os.path.dirname(out_path), exist_ok=True)
        with open(out_path, "w", encoding="utf-8", newline="\n") as f:
            f.write(bundle)
        print(f"Wrote {out_path} ({len(bundle):,} bytes)")

    try:
        res = subprocess.run(["node", "--check", OUT_FILES[0]], capture_output=True, text=True)
        if res.returncode != 0:
            print(res.stderr, file=sys.stderr)
            sys.exit(res.returncode)
        print("JS syntax check PASSED (node --check)")
    except FileNotFoundError:
        print("Note: node not found, skipped node --check")


if __name__ == "__main__":
    main()
