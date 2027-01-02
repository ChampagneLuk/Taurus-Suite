# Taurus Suite — All-in-One Spicetify Extension & Native Windows WASAPI / macOS CoreAudio Engine

[![1-Line Windows Installer](https://img.shields.io/badge/1--Line_Windows_Installer-PowerShell-1ed760?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/ChampagneLuk/Taurus-Suite/blob/main/web-install.ps1)
[![1-Line macOS Installer](https://img.shields.io/badge/1--Line_macOS_14.2%2B_Installer-CoreAudio-0ea5e9?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/ChampagneLuk/Taurus-Suite/blob/main/web-install.sh)
[![Download Windows Suite](https://img.shields.io/badge/Download_Windows_Suite-v4.1_ZIP-111827?style=for-the-badge&logo=github&logoColor=white)](https://github.com/ChampagneLuk/Taurus-Suite/releases/latest/download/taurus-suite-win64.zip)

A complete, lightweight studio & audiophile suite for Spotify Desktop that runs both as a **Spicetify Marketplace extension** (Windows / macOS / Linux) and paired with optional **native zero-latency C++20 audio engines** — Windows x64 in-process WASAPI (`version.dll`) or macOS 14.2+ CoreAudio Process Tap (`taurus-audio-daemon`, Apple Silicon + Intel universal binary, no SIP disable).

![Taurus Suite Preview](https://raw.githubusercontent.com/ChampagneLuk/Taurus-Suite/main/assets/preview.png?v=2)

## 1-Line Installers (Full Native Suite — Zero Compilation)

### Windows x64 (PowerShell — Recommended)
Auto-installs Spicetify CLI, Spicetify Marketplace, Python 3, FFmpeg, 7-room HRIRs, `version.dll` WASAPI DSP + Lossless Engine, and `TaurusGlass` theme:

```powershell
irm https://raw.githubusercontent.com/ChampagneLuk/Taurus-Suite/main/web-install.ps1 | iex
```

### macOS 14.2+ Universal (Apple Silicon & Intel — Terminal)
Auto-installs Spicetify CLI, `taurus-suite.js`, `TaurusGlass` theme, Python helper, 7-room HRIRs, and the native CoreAudio Process Tap `LaunchAgent` daemon (`taurus-audio-daemon`):

```bash
curl -fsSL https://raw.githubusercontent.com/ChampagneLuk/Taurus-Suite/main/web-install.sh | bash
```

[![Download Pre-Built Windows Suite](https://img.shields.io/badge/Direct_Download-taurus--suite--win64.zip-1ed760?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/ChampagneLuk/Taurus-Suite/releases/latest/download/taurus-suite-win64.zip)
[![Download Pre-Built macOS Universal](https://img.shields.io/badge/Direct_Download-taurus--suite--macos--universal.tar.gz-0ea5e9?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/ChampagneLuk/Taurus-Suite/releases/latest/download/taurus-suite-macos-universal.tar.gz)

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

> **Marketplace users:** Click **Copy Windows Installer** or **Copy macOS Installer** inside the Taurus Suite panel banner to unlock the native WASAPI / CoreAudio DSP, Auto-Lossless FLAC, 1080p Apple Music Animated Artworks, and Hardware Integrations.

### Option B: Build From Source
- **Windows x64 (MSVC C++20):**
  ```powershell
  git clone https://github.com/ChampagneLuk/Taurus-Suite.git
  cd Taurus-Suite
  .\build.bat
  powershell -ExecutionPolicy Bypass -File .\install.ps1
  ```
- **macOS 14.2+ (Apple Clang Universal `arm64;x86_64`):**
  ```bash
  git clone https://github.com/ChampagneLuk/Taurus-Suite.git
  cd Taurus-Suite
  bash macos/build_macos.sh
  ```

### Mystify (Native Rust Spotify Client for Windows)
Taurus Suite also supports [**Mystify**](https://github.com/Angelydapeely56/Mystify) natively with zero UI/theme modifications — attaching the full WASAPI DSP + Auto-Lossless FLAC (including live playbar quality status `Lossless · 16-bit` / `Lossless · 24-bit` when anchored) + Soulseek (DPAPI login, auto-download missing FLAC, predictive next-2 queue pre-download) engine via `avrt.dll` and a dedicated QuickJS extension (`mystify/taurus-audio.js`) plus an embedded Live Audio Console at `http://127.0.0.1:49731/ui`:

```powershell
# From source or extracted taurus-suite-win64.zip:
powershell -ExecutionPolicy Bypass -File .\install-mystify.ps1
```
Then enable **Taurus Audio Engine** inside **Mystify → Settings → Extensions**, or press `Ctrl+Shift+T` to open the live EQ / AutoEQ / Meters / FLAC console. To remove:
```powershell
powershell -ExecutionPolicy Bypass -File .\uninstall-mystify.ps1
```

### Uninstall (Windows — Classic Spotify)
```powershell
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1
```

## What's New in Taurus Suite v4.1

### Extreme Performance, Low-RAM & Stability Engine (v4.1)
- **Zero-Allocation Hot-Path C++20 DSP (`/O2 /Ob3 /GL /LTCG`)**: Hardware SSE FTZ+DAZ denormal flushing (`_MM_SET_FLUSH_ZERO_MODE`), 256-phase × 16-tap polyphase Lanczos sinc resampler LUT, zero-overhead bypass fast-paths when DSP stages are flat/disabled, atomic lock-free `ReverbEngine` parameter snapshots, and `TCP_NODELAY` HTTP/1.1 keep-alive servers.
- **Spotify Desktop RAM & CPU Booster**: Built-in **Spotify Performance Mode** (disables heavy blur/video/WebGL/canvas compositing while keeping native audio DSP untouched), Windows 10/11 **EcoQoS (`PROCESS_POWER_THROTTLING_EXECUTION_SPEED`) + Smart RAM Trimmer** applied automatically to minimized Spotify CEF renderer/GPU child processes, zero-idle-wakeup extension timers when hidden/paused, Spicetify telemetry/Sentry/RTL stripping, and bounded `storage.size=1024` cache.
- **Hardened Security & Concurrency**: Strict CORS Origin parsing across Windows DLL, macOS daemon, and Python helper; redirect-validated HTTPS allowlisting; deadlock-free Scrobbler queue; bounded worker concurrency; and clean resource teardown on unload/shutdown.

### Studio Audiophile DSP
- **10-Band True Biquad AutoEQ / REW PEQ + Live 8,850+ Online AutoEQ Search**: Full PK/LS/HS biquad parametric EQ with preamp & A/B bypass, live search & 1-click download across the entire official AutoEQ headphone/IEM database (8,850+ models), built-in offline presets, and a **CEF Copy/Paste-Safe Import Modal** supporting AutoEQ `ParametricEQ.txt`, `GraphicEQ.txt`, and Room EQ Wizard (REW) files with Paste Clipboard + `.txt` upload buttons.
- **Auto-Switch DSP Per Output Device & Quick Audio Output Switcher**: Switch Windows (`IPolicyConfig`) or macOS CoreAudio devices directly inside Spotify and bind distinct DSP profiles to headphones, speakers, or DACs automatically.
- **Hardened Bit-Perfect WASAPI Exclusive Mode**: 32-bit float -> 24-bit -> 16-bit automatic negotiation with alignment-safe retry.
- **Real-Time 4-Stem Spectral Mixer**: Zero-latency C++ STFT Vocals / Drums / Bass / Other faders + optional offline local Demucs separation.
- **BS2B Custom Crossfeed**, **Analog/Vintage Mastering FX (Vinyl, Analog Tape, Radio AM, Car Stereo, Lo-Fi)**, **EBU R128 K-Weighted Smart ReplayGain + 4x Oversampled True Peak Lookahead Limiter**, **Dynamic Bass + Sub-Bass Exciter**, **Per-Track/Album/Playlist DSP Auto-Switch**, **L/R Balance, Mono, Side-Only L-R & Phase Invert**, and **Binaural Beats Focus Engine**.
- **Real-Time Webcam Head-Tracking Spatial Audio & Custom HRIR `.wav`/`.sofa` Importer**: 3D ITD micro-delay + ILD head-shadow + elevation filtering driven by live webcam pose tracking.

### Visualizers, Decks & UI Customization
- **60 FPS Multi-Mode Visualizer**: FFT Bars, Mirrored, Oscilloscope, Stereo Lissajous Vectorscope + Phase Correlation, Scrolling Waterfall Spectrogram, and Live Audiophile Metering (Momentary/Integrated LUFS, dBTP, Dynamic Range DR, Clip LED) — plus playbar & Mini-HUD micro-visualizers.
- **Audio-Reactive WebGL Liquid Mesh Shader** and **Interactive Vintage Fullscreen Decks**: Switch Cinematic Fullscreen (`Shift+F`) between Apple Split-Screen, Spinning Vinyl Turntable, Jewel-Case CD Player, and Dual-Reel Cassette Deck.
- **3D Cover Flow Navigator (`Ctrl+Shift+C`)**, **Global Command Palette (`Ctrl+K`)**, **Multi-Monitor Theater Pop-Out**, **Theme Studio**, **5 Layout Presets**, **Custom Local Cover/Video Overrides**, **Dynamic Windows Desktop Wallpaper Sync**, **Win11 Native Mica/Acrylic + Reactive Border**, and **Windows Taskbar Playback Progress Bar**.

### Lossless, DJ, Musician & Library Power Tools
- **Anti-Fake-FLAC Spectral Cutoff Analyzer**, **Predictive Queue Auto-Cache**, **Multi-Folder Local/NAS Library**, **Auto FLAC/ID3 Tagger & ALAC/Opus/MP3/WAV Converter**, **Offline Fast FX Renderer**, and **Blind ABX Comparator** with instant glitch-free C++ audio-thread switching and exact binomial p-value.
- **Harmonic Camelot AutoMix w/ 220 Hz EQ Bass-Swap**, **DJ-Set Harmonic Queue Sorter**, **CDJ Hot-Cues 1–4 (`Alt+1..4`)**, **Smart Sleep Timer w/ PC Sleep**, **Leading/Trailing Silence Trimmer**, and **Smart Radio Filter Rules**.
- **Musician Toolkit**: WSOLA Musical Transposer (±12 st + 432/444 Hz), Pitch-Preserved Time-Stretch, Real-Time 4096-pt Chromagram Live Chord & Camelot Key Tracker, Sample-Accurate Metronome & Tap Tempo, Progressive Speed-Ramp A-B Loop Trainer, and 4/8/16-Bar 24-bit WAV Loop Micro-Sampler.
- **Lyrics Pro**: Word-by-Word ELRC Karaoke Sync, Language Learning clickable word lookup + CSV glossary export, LRC Sync Offset + Tap-to-Sync Editor, Track Dossier (MusicBrainz + Wikipedia), and HD 1:1 / 9:16 PNG Lyric Card Generator.
- **Social, Library & Ops**: Multi-Platform Scrobbling (Last.fm, ListenBrainz, Libre.fm w/ offline queue), Listen Together Outside LAN via Cloudflare Quick Tunnel (auto-installs `cloudflared`) + Live WebAudio Party Stream & Room Chat, Smart Playlists, Ghost Track Fixer, Playlist Set Ops (Merge/Intersect/Diff), Fatigue Auto-Skip, Universal Playlist Importer, Clean New Releases Radar, 52-Week Listening Heatmap SVG, Star Ratings & Notes, Modular Bloat Cleaner, Full Account Backup, Live Audio Pipeline Inspector, Safe Boot (`Shift`) & 1-Click Auto-Repair, Gaming Low-RAM Mode, and 1-Click GitHub Auto-Updater.

## Feature Availability

| Capability | Standalone (Spicetify Marketplace) | Full Native Suite (Windows `version.dll` / macOS `taurus-audio-daemon`) |
|---|:---:|:---:|
| Split-Screen & Vintage Decks Fullscreen (`Shift+F`), ELRC Lyrics + Study + Lyric Cards | Yes | Yes |
| 3D Cover Flow (`Ctrl+Shift+C`), Command Palette (`Ctrl+K`), Theme Studio, WebGL Shader | Yes | Yes |
| Smart Playlists, Ghost Fixer, Set Ops, Universal Importer, Heatmap, Ratings, Wrapped | Yes | Yes |
| Ambient Sounds & Sleep Timer | WebAudio | Native C++ (even paused) |
| 1080p Apple Music Animated Artwork & Wallpaper + Custom Local Artwork | Spotify Canvas | Full 1080p VP8 WebM + Queue Prefetch |
| Auto-Lossless FLAC/WAV, Anti-Fake-FLAC FFT, Blind ABX, Multi-Folder NAS, Soulseek | — | Yes |
| Real-Time Studio DSP (10-Band AutoEQ/REW PEQ, 4-Stem STFT, WSOLA, HRIR, HeadTrack, Reverb) | — | Yes |
| 60 FPS PCM Visualizer/Vectorscope/LUFS, Device Switcher, Scrobble, Cloudflare Web Jam & Live Party Audio | — | Yes |
