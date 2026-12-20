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

HEADER = """// Taurus Suite v3.1 — All-in-One Spicetify Extension + Native Windows WASAPI Audio Engine
// Standalone Mode (Windows/macOS/Linux): Animated Artwork & Wallpapers (Apple Music + Spotify Canvas + HD Ken Burns),
// Animated Floating PiP Bar, Synced Lyrics (LRCLIB + Kanji/Hangul/Kana/Cyrillic Romanization + Translation),
// Cinematic Fullscreen, HD Covers, 5 Themes (TaurusGlass/AMOLED/Apple Dark/Apple Light/Clean),
// Local Wrapped & 10k PlayLog, Custom Tags, True Shuffle, Smart Radio, Blocklist Auto-Skip, A-B Loop,
// Bookmarks, Playlist Dedup & Export, Clean Links, SponsorBlock, Wheel Fine Control, Ambient Sounds, Config Backup.
// Full Windows Mode (+ version.dll): Auto-Lossless FLAC/WAV Replacement, Soulseek Downloader & Real-Disk Queue,
// Native WASAPI Ambient Mixer, STFT Spectral Karaoke/Vocal Isolation, 9-Preset FDN Reverb, 432Hz Pitch/Varispeed,
// Spatial, BS2B Crossfeed, 15-Band EQ + AutoEq, 7-Room HRIR Convolver, Multiband/Night/Exciter/Lo-Fi/Sub-Bass,
// AutoMix DJ Filter, 60 FPS Visualizer, Auto-Ducking, Global Hotkeys, GDI+ Glass Mini-HUD w/ Cover Art,
// 24-bit WAV Recorder, Discord RPC, OBS Widget, Web Jam + LAN Audio Stream (/stream.wav), RGB Bridge, RAM Trimmer.
(function taurusPcSuiteV31() {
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
