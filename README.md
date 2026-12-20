# Taurus Suite v3.2 — All-in-One Spicetify Extension & Native Windows WASAPI Audio Engine

[![1-Line Windows Installer](https://img.shields.io/badge/1--Line_Windows_Installer-PowerShell-1ed760?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/ChampagneLuk/Taurus-Suite/blob/main/web-install.ps1)
[![Download Windows Suite](https://img.shields.io/badge/Download_Windows_Suite-v3.2.2_ZIP-0ea5e9?style=for-the-badge&logo=github&logoColor=white)](https://github.com/ChampagneLuk/Taurus-Suite/releases/latest/download/taurus-suite-win64.zip)

A lightweight, all-in-one suite for Spotify Desktop that runs both as a **Spicetify Marketplace extension** (Windows / macOS / Linux) and paired with the optional **native Windows x64 in-process WASAPI audio engine (`version.dll`)** for true Auto-Lossless FLAC/WAV replacement, 1080p Apple Music Animated Artworks, and zero-latency studio DSP.

![Taurus Suite Preview](https://raw.githubusercontent.com/ChampagneLuk/Taurus-Suite/main/assets/preview.png?v=2)

## 1-Line Windows Installer (Full Suite — Recommended, Zero Compilation)

Unlocks **Auto-Lossless FLAC/WAV**, **1080p Apple Music Animated Artworks**, **STFT Karaoke / Acapella**, **60 FPS Visualizer**, **Animated GDI+ Mini-HUD**, **9-Preset Reverb**, **AutoMix DJ**, **Discord RPC**, **OBS**, and **Web Jam LAN** inside classic Spotify Desktop (`%APPDATA%\Spotify\Spotify.exe`, no Visual Studio needed). Automatically installs **Spicetify CLI**, **Spicetify Marketplace**, **Python 3**, and **FFmpeg** if not already installed.

Run this single line in **Windows PowerShell**:

```powershell
irm https://raw.githubusercontent.com/ChampagneLuk/Taurus-Suite/main/web-install.ps1 | iex
```

[![Download Pre-Built Windows Suite](https://img.shields.io/badge/Direct_Download-taurus--suite--win64.zip-1ed760?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/ChampagneLuk/Taurus-Suite/releases/latest/download/taurus-suite-win64.zip)

## Installation

### Option A: Spicetify Marketplace (Windows / macOS / Linux — Standalone Mode)
1. Open **Spicetify Marketplace** -> **Extensions** and search for **Taurus Suite**, then click **Install**.
2. Or install manually:
   - Copy [`dist/taurus-suite.js`](dist/taurus-suite.js) into your Spicetify `Extensions` folder.
   - Run:
     ```bash
     spicetify config extensions taurus-suite.js
     spicetify apply
     ```

> **Windows users who installed from Marketplace:** Open the Taurus Suite panel inside Spotify and click **Copy 1-Line Windows Installer** at the top banner to unlock the native WASAPI DSP, Auto-Lossless FLAC, 1080p Apple Music Animated Artworks, and Animated Mini-HUD.

### Option B: Build From Source (Windows x64 MSVC)
```powershell
git clone https://github.com/ChampagneLuk/Taurus-Suite.git
cd Taurus-Suite
.\build.bat
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

### Uninstall
```powershell
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1
```

## Highlights in v3.2
- **1080p Animated Artworks & Animated Wallpapers**: Resolves official Apple Music `editorialVideo` master loops (with Spotify Canvas fallback), streamed live via chunked 1080p VP8 WebM (`-cpu-used 16 -slices 4`) with local disk caching and automatic next-2-tracks queue pre-fetching (~2.8 ms cached playback). Works across **playbar & sidebar covers**, **Spotify Native Fullscreen (Cinema Mode)**, **blurred ambient wallpaper backdrop**, **Cinematic Fullscreen (`Shift+F`)**, and the **Animated Floating Bar (PiP)**.
- **Apple Music-Style Split-Screen Cinematic Fullscreen (`Shift+F`)**: Two-column layout with 1080p animated artwork, interactive scrubbable timeline (`elapsed` / `-remaining`), centered Track / Artist — Album metadata, minimalist vector controls, and a full scrolling synced lyrics stage with click-to-seek, romanization, and translation.
- **Always-on-Top Floating Bars**:
  - **Native 32-bit GDI+ Glass Mini-HUD**: Plays real looping animated artwork filmstrips (12 fps PNG strip) or crisp static covers with zero fake shake, LOSSLESS pill badge, and vector Prev / Play-Pause / Next buttons.
  - **Animated Floating Bar (Document PiP)**: Always-on-top browser mini-bar with live looping video artwork, blurred background, and live lyrics.
- **STFT Spectral Karaoke & Vocal Isolation**: 512-point Sqrt-Hann 50%-OLA frequency-domain Center/Side masking engine (>40 dB vocal suppression at `0%`, >26 dB backing music suppression at `200%`) with 1-click `Karaoke 0%`, `Normal 100%`, and `Acapella 200%` presets.
- **Auto-Lossless FLAC/WAV & Soulseek**: Automatic track-switch detection with pause/resume watcher & retry, 3 s cross-correlation sample-accurate sync, real drive free-space reporting, and Windows DPAPI-encrypted Soulseek login + batch playlist queue.
- **60 FPS Live Audio Visualizer**: Decoupled `requestAnimationFrame` renderer with peak-hold caps across 4 modes (`FFT Bars`, `Mirrored`, `Oscilloscope`, `VU Meter`).
- **AutoMix DJ + Instant Test Button**: Lock-free 100 ms WASAPI transition engine (HPF outro sweep -> track switch -> LPF intro drop-in) with an instant **Test AutoMix Now** 5-second live demo button.
- **Synced Lyrics, Romanization & Translation**: Zero-login LRCLIB synced lyrics (<5 MB RAM) with batch Japanese Kanji/Kana, Korean Hangul, Cyrillic, and Greek romanization + multi-language translation.
- **5 Visual Themes & Customization**: `TaurusGlass`, `AMOLED #000`, `Apple Dark`, `Apple Light`, and `Spotify Clean`, custom fonts, Zen Mode, Title Cleaner, and UI declutter toggles.
- **Studio DSP & Desktop Integrations**: 9-Preset Hadamard FDN Reverb, 7-Room HRIR Convolver, 15-Band Parametric EQ + AutoEq import, 432 Hz Pitch Shift & FLAC Varispeed, Spatial Audio, BS2B Crossfeed, Sub-Bass Synth, Aural Exciter, Vocal De-Esser, Vinyl Lo-Fi, 3-Band Multiband & Late-Night Compressors, Smart ReplayGain (LUFS), Native WASAPI 5-Channel Ambient Mixer, Auto-Ducking, Global Windows Hotkeys (`Ctrl+Alt+R/K/L/S/M/B/H`), 24-bit WAV Recorder, Native Discord Rich Presence, OBS Transparent Widget (`http://127.0.0.1:49731/obs`), Web Jam LAN Remote + Live Audio Stream (`/stream.wav`), RGB/Ambilight Bridge (WLED / OpenRGB / Hue), Smart RAM Trimmer, Local Wrapped & 10,000-track History Search, Custom Tags, True Shuffle, Smart Radio, A-B Loop, Bookmarks, Playlist Deduplicator & JSON/CSV/M3U Export, Clean Links, and SponsorBlock.

## Feature Availability

| Capability | Standalone (Spicetify Marketplace) | Full Windows Suite (`+ version.dll`) |
|---|:---:|:---:|
| Split-Screen Fullscreen (`Shift+F`), Lyrics + Romanization & Translation | Yes | Yes |
| 5 Themes (`TaurusGlass`, `AMOLED`, `Apple Dark/Light`, `Clean`), Zen Mode | Yes | Yes |
| Local Wrapped, 10k PlayLog, Tags, True Shuffle, A-B Loop, Playlist Tools | Yes | Yes |
| Ambient Sounds & Sleep Timer | WebAudio | Native WASAPI C++ (even paused) |
| 1080p Apple Music Animated Artwork (Covers, Fullscreen, PiP, Mini-HUD) | Spotify Canvas | Full 1080p VP8 WebM + Queue Prefetch |
| Auto-Lossless FLAC/WAV Replacement + Soulseek Downloader | — | Yes |
| Real-Time WASAPI DSP (Reverb, STFT Karaoke, EQ, HRIR, Spatial, AutoMix) | — | Yes |
| 60 FPS PCM Visualizer, GDI+ Mini-HUD, Discord RPC, OBS, Web Jam LAN | — | Yes |
