# Taurus Suite v4.0 — All-in-One Spicetify Extension & Native Windows WASAPI / macOS CoreAudio Engine

[![1-Line Windows Installer](https://img.shields.io/badge/1--Line_Windows_Installer-PowerShell-1ed760?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/ChampagneLuk/Taurus-Suite/blob/main/web-install.ps1)
[![1-Line macOS Installer](https://img.shields.io/badge/1--Line_macOS_14.2%2B_Installer-CoreAudio-0ea5e9?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/ChampagneLuk/Taurus-Suite/blob/main/web-install.sh)
[![Download Windows Suite](https://img.shields.io/badge/Download_Windows_Suite-v4.0_ZIP-111827?style=for-the-badge&logo=github&logoColor=white)](https://github.com/ChampagneLuk/Taurus-Suite/releases/latest/download/taurus-suite-win64.zip)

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

### Uninstall (Windows)
```powershell
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1
```

## What's New in Taurus Suite v4.0

### Studio Audiophile DSP (`A1`–`A10`, `M4`–`M5`, `N1`–`N3`)
- **10-Band True Biquad AutoEQ / REW PEQ + Built-in Headphone Database (`A1`, `N3`)**: Full PK/LS/HS biquad parametric EQ with preamp & A/B bypass, searchable presets (HD 650, Sundara, AirPods Pro 2, XM5, DT 990 Pro, Aria, Blessing 3, etc.), and a **CEF Copy/Paste-Safe Import Modal** supporting AutoEQ `ParametricEQ.txt`, `GraphicEQ.txt`, and Room EQ Wizard (REW) files with Paste Clipboard + `.txt` upload buttons.
- **Auto-Switch DSP Per Output Device (`A2`) & Quick Audio Output Switcher (`M4`)**: Switch Windows (`IPolicyConfig`) or macOS CoreAudio devices directly inside Spotify and bind distinct DSP profiles to headphones, speakers, or DACs automatically.
- **Hardened Bit-Perfect WASAPI Exclusive Mode (`M5`)**: 32-bit float -> 24-bit -> 16-bit automatic negotiation with alignment-safe retry.
- **Real-Time 4-Stem Spectral Mixer (`A3`)**: Zero-latency C++ STFT Vocals / Drums / Bass / Other faders + optional offline local Demucs separation.
- **BS2B Custom Crossfeed (`A4`)**, **Analog/Vintage Mastering FX (`A5` — Vinyl, Analog Tape, Radio AM, Car Stereo, Lo-Fi)**, **EBU R128 K-Weighted Smart ReplayGain + 4x Oversampled True Peak Lookahead Limiter (`A6`)**, **Dynamic Bass + Sub-Bass Exciter (`A7`)**, **Per-Track/Album/Playlist DSP Auto-Switch (`A8`)**, **L/R Balance, Mono, Side-Only L-R & Phase Invert (`A9`)**, and **Binaural Beats Focus Engine (`A10`)**.
- **Real-Time Webcam Head-Tracking Spatial Audio (`N1`) & Custom HRIR `.wav`/`.sofa` Importer (`N2`)**: 3D ITD micro-delay + ILD head-shadow + elevation filtering driven by live webcam pose tracking.

### Visualizers, Decks & UI Customization (`B1`–`B6`, `L1`–`L7`, `G1`–`G6`)
- **60 FPS Multi-Mode Visualizer (`B1`, `B3`, `B4`, `B5`)**: FFT Bars, Mirrored, Oscilloscope, Stereo Lissajous Vectorscope + Phase Correlation, Scrolling Waterfall Spectrogram, and Live Audiophile Metering (Momentary/Integrated LUFS, dBTP, Dynamic Range DR, Clip LED) — plus playbar & Mini-HUD micro-visualizers.
- **Audio-Reactive WebGL Liquid Mesh Shader (`B2`)** and **Interactive Vintage Fullscreen Decks (`B6`)**: Switch Cinematic Fullscreen (`Shift+F`) between Apple Split-Screen, Spinning Vinyl Turntable, Jewel-Case CD Player, and Dual-Reel Cassette Deck.
- **3D Cover Flow Navigator (`L7` — `Ctrl+Shift+C`)**, **Global Command Palette (`G1` — `Ctrl+K`)**, **Multi-Monitor Theater Pop-Out (`L5`)**, **Theme Studio (`G3`)**, **5 Layout Presets (`L6`)**, **Custom Local Cover/Video Overrides (`L1`)**, **Dynamic Windows Desktop Wallpaper Sync (`L2`)**, **Win11 Native Mica/Acrylic + Reactive Border (`L3`)**, and **Windows Taskbar Playback Progress Bar (`L4`)**.

### Lossless, DJ, Musician & Library Power Tools (`C1`–`C6`, `D1`–`D6`, `E1`–`E5`, `F5`–`F6`, `H2`, `J1`–`J6`, `K1`–`K8`, `O1`–`O5`)
- **Anti-Fake-FLAC Spectral Cutoff Analyzer (`C1`)**, **Predictive Queue Auto-Cache (`C2`)**, **Multi-Folder Local/NAS Library (`C3`)**, **Auto FLAC/ID3 Tagger & ALAC/Opus/MP3/WAV Converter (`C4`)**, **Offline Fast FX Renderer (`C5`)**, and **Blind ABX Comparator (`C6`)** with instant glitch-free C++ audio-thread switching and exact binomial p-value.
- **Harmonic Camelot AutoMix w/ 220 Hz EQ Bass-Swap (`D1`)**, **DJ-Set Harmonic Queue Sorter (`D2`)**, **CDJ Hot-Cues 1–4 (`D3` — `Alt+1..4`)**, **Smart Sleep Timer w/ PC Sleep (`D4`)**, **Leading/Trailing Silence Trimmer (`D5`)**, and **Smart Radio Filter Rules (`D6`)**.
- **Musician Toolkit (`J1`–`J6`)**: WSOLA Musical Transposer (±12 st + 432/444 Hz), Pitch-Preserved Time-Stretch, Real-Time 4096-pt Chromagram Live Chord & Camelot Key Tracker, Sample-Accurate Metronome & Tap Tempo, Progressive Speed-Ramp A-B Loop Trainer, and 4/8/16-Bar 24-bit WAV Loop Micro-Sampler.
- **Lyrics Pro (`E1`–`E5`)**: Word-by-Word ELRC Karaoke Sync, Language Learning clickable word lookup + CSV glossary export, LRC Sync Offset + Tap-to-Sync Editor, Track Dossier (MusicBrainz + Wikipedia), and HD 1:1 / 9:16 PNG Lyric Card Generator.
- **Social, Library & Ops (`F5`–`F6`, `H2`, `K1`–`K8`, `O1`–`O5`)**: Discord Rich Presence Pro, Multi-Platform Scrobbling (Last.fm, ListenBrainz, Libre.fm w/ offline queue), Listen Together Outside LAN via Cloudflare Quick Tunnel + Live Room Chat, Smart Playlists, Ghost Track Fixer, Playlist Set Ops (Merge/Intersect/Diff), Fatigue Auto-Skip, Universal Playlist Importer, Clean New Releases Radar, 52-Week Listening Heatmap SVG, Star Ratings & Notes, Modular Bloat Cleaner, Full Account Backup, Live Audio Pipeline Inspector, Safe Boot (`Shift`) & 1-Click Auto-Repair, Gaming Low-RAM Mode, and 1-Click GitHub Auto-Updater.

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
| 60 FPS PCM Visualizer/Vectorscope/LUFS, Device Switcher, Discord Pro, Scrobble, Cloudflare Jam | — | Yes |
