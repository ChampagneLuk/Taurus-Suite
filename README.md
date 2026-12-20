# Taurus Suite v3.1 — All-in-One Spicetify Extension + Native Windows WASAPI Audio Engine

A complete, lightweight, 100% suite for Spotify Desktop built to work both as a **Spicetify  extension** (Windows / macOS / Linux) and paired with the optional **native Windows x64 in-process WASAPI audio engine (`version.dll`)** for true Auto-Lossless FLAC/WAV replacement and studio-grade real-time DSP.

![Taurus Suite v3.1 Preview](assets/preview.png)

## Installation

### Option A: Spicetify Marketplace (Windows / macOS / Linux — Standalone Mode)
Works immediately with Animated Artwork (Spotify Canvas), Animated Wallpaper Backdrop, Animated Floating PiP Bar, Synced Lyrics (LRCLIB + Japanese/Korean/Cyrillic/Greek Romanization & Translation), Apple Music-style Split-Screen Cinematic Fullscreen (`Shift+F`), 5 Visual Themes (`TaurusGlass`, `AMOLED #000`, `Apple Dark`, `Apple Light`, `Spotify Clean`), Local Wrapped & 10,000-track History Search, Custom Mood Tags, True Shuffle (Fisher-Yates), Smart Radio, Artist/Keyword Blocklist Auto-Skip, A-B Loop, Track Bookmarks, Stop After Track, Playlist Deduplicator & JSON/CSV/M3U Export, Clean Links (`?si=`), SponsorBlock, Mouse Wheel Fine Control, WebAudio Ambient Sounds, and Config Backup/Restore:

1. Search **Taurus Suite** in **Spicetify Marketplace** (or add this repository URL as a custom extension).
2. Or install manually:
   - Copy [`dist/taurus-suite.js`](dist/taurus-suite.js) into your Spicetify `Extensions` folder.
   - Run:
     ```bash
     spicetify config extensions taurus-suite.js
     spicetify apply
     ```

### Option B: Full Windows Suite — 1-Line Installer (Pre-Built, Zero Compilation!)
Unlocks **true Auto-Lossless FLAC/WAV replacement**, **1080p Apple Music Animated Artworks (live VP8 WebM streaming + queue prefetch)**, **Soulseek FLAC Downloader**, **STFT Spectral Karaoke / Acapella**, **60 FPS PCM Visualizer**, **Native GDI+ Glass Mini-HUD with Animated Cover Art**, **AutoMix DJ Filter**, **Native WASAPI Ambient Mixer**, **Discord RPC**, **OBS Widget**, and **Web Jam LAN Audio Stream** strictly inside classic Spotify Desktop (`%APPDATA%\Spotify\Spotify.exe`, zero virtual audio cables):

Run this single line in **Windows PowerShell** (automatically downloads the pre-built `version.dll` from [GitHub Releases](https://github.com/ChampagneLuk/Taurus-Suite/releases/latest), sets up the Python/FFmpeg helper, installs the 7 HRIR rooms + `TaurusGlass` theme, and applies Spicetify):

```powershell
irm https://raw.githubusercontent.com/ChampagneLuk/Taurus-Suite/main/web-install.ps1 | iex
```

### Option C: Build From Source (Windows x64 MSVC)
```powershell
git clone https://github.com/ChampagneLuk/Taurus-Suite.git
cd Taurus-Suite
.\build.bat
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

To uninstall cleanly:
```powershell
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1
```

## Key Highlights in v3.1
- **1080p Animated Artworks & Animated Wallpapers**: Fetches official Apple Music `editorialVideo` master loops (with Spotify Canvas fallback), automatically transcoded and cached as crisp 1080p VP8 WebM for Spotify Desktop CEF across **app covers**, **Spotify Native Fullscreen (Cinema Mode)**, **blurred animated wallpaper backdrop**, **Apple Music-style Split-Screen Cinematic Fullscreen (`Shift+F`)**, and the **Always-on-Top Animated Floating Bar (PiP)**.
- **Upgraded Floating Bars**: Both an **Always-on-Top Animated Floating Bar (PiP)** with live looping video artwork/lyrics and a redesigned **32-bit GDI+ Glass Native Mini-HUD** playing real looping animated artwork filmstrips (or crisp static cover art with zero shake), LOSSLESS pill badge, and crisp vector transport controls.
- **STFT Spectral Karaoke & Vocal Isolation**: 512-point Sqrt-Hann 50%-OLA frequency-domain Center/Side masking engine (>40 dB vocal suppression at `0%`, >26 dB backing music suppression at `200%`) with 1-click `Karaoke 0%`, `Normal 100%`, and `Acapella 200%` presets.
- **Auto-Lossless FLAC/WAV & Soulseek**: Automatic track-switch detection with post-reset recovery, 3s cross-correlation sample-accurate sync, real drive free-space reporting, and Windows DPAPI-encrypted Soulseek login + batch playlist queue.
- **60 FPS Live Visualizer**: Decoupled `requestAnimationFrame` renderer with peak-hold caps across 4 modes (`FFT Bars`, `Mirrored`, `Oscilloscope`, `VU Meter`).
- **AutoMix DJ + Live Test Button**: Dedicated 100 ms lock-free WASAPI transition engine (HPF outro sweep -> track switch -> LPF intro drop-in) with an instant **"Test AutoMix Now"** 5-second live demo button.
- **Fixed Romanization & Translation**: Batch Kanji/Hiragana/Katakana/Hangul/Cyrillic/Greek romanization and multi-language translation on LRCLIB synced lyrics with an inline live preview.
- **Full Audio & Desktop Suite**: 9-Preset Hadamard FDN Reverb, 7-Room HRIR Convolver, 15-Band EQ + AutoEq, 432 Hz Pitch Shift & FLAC Varispeed, Spatial Audio, BS2B Crossfeed, Sub-Bass Synth, Aural Exciter, De-Esser, Vinyl Lo-Fi, Multiband & Late-Night Compressors, Smart ReplayGain (LUFS), Native WASAPI 5-Channel Ambient Mixer, Auto-Ducking, Global Hotkeys, 24-bit WAV Recorder, Discord RPC, OBS Browser Source, Web Jam LAN (`/stream.wav`), RGB/Ambilight Bridge, RAM Trimmer, and Cache Cleaner.

## Publishing to Spicetify Marketplace
This repository follows the [Spicetify Marketplace Publishing Guide](https://github.com/spicetify/marketplace/wiki/Publishing-to-Marketplace):
- Root `manifest.json` with relative paths to `assets/preview.png`, `dist/taurus-suite.js`, and `README.md`.
- Public GitHub repository tagged with the topic **`spicetify-extensions`**.
