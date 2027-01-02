# Taurus Suite

Real-time C++20 audio DSP and local lossless FLAC replacement for **Spotify Desktop** (Windows `version.dll` / macOS 14.2+ CoreAudio Process Tap + Spicetify extension) and **Mystify** (Windows `avrt.dll` + native QuickJS extension + embedded `/ui` console).

[![1-Line Windows Installer](https://img.shields.io/badge/Windows_1--Line_Installer-PowerShell-1ed760?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/ChampagneLuk/Taurus-Suite/blob/main/web-install.ps1)
[![1-Line macOS Installer](https://img.shields.io/badge/macOS_14.2%2B_Installer-CoreAudio-0ea5e9?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/ChampagneLuk/Taurus-Suite/blob/main/web-install.sh)
[![Latest Release](https://img.shields.io/badge/Download_Latest-GitHub_Release-111827?style=for-the-badge&logo=github&logoColor=white)](https://github.com/ChampagneLuk/Taurus-Suite/releases/latest)

![Taurus Suite Preview](https://raw.githubusercontent.com/ChampagneLuk/Taurus-Suite/main/assets/preview.png?v=2)

## Install

### Windows x64 — Spotify Desktop (1-line installer)
Installs Spicetify CLI, Spicetify Marketplace, Python 3, FFmpeg, 7 HRIR room impulses, `version.dll` (WASAPI DSP + Lossless engine), `taurus-suite.js`, and the `TaurusGlass` theme:

```powershell
irm https://raw.githubusercontent.com/ChampagneLuk/Taurus-Suite/main/web-install.ps1 | iex
```

### Windows x64 — Mystify (Native Rust Client)
Attaches `avrt.dll` + `mystify/taurus-audio.js` without altering Mystify's UI, themes, covers, or lyrics. Download and extract [`taurus-suite-win64.zip`](https://github.com/ChampagneLuk/Taurus-Suite/releases/latest/download/taurus-suite-win64.zip) (or build from source) and run:

```powershell
powershell -ExecutionPolicy Bypass -File .\install-mystify.ps1
```

Then enable **Taurus Audio Engine** under **Mystify -> Settings -> Extensions**. Press `Ctrl+Shift+T` (or open `http://127.0.0.1:49731/ui`) for live meters, 15-band EQ, 10-band AutoEQ/REW PEQ, and Soulseek/FLAC controls.

### macOS 14.2+ (Apple Silicon & Intel)
Installs Spicetify CLI, `taurus-suite.js`, `TaurusGlass`, the Python helper, HRIR impulses, and the `taurus-audio-daemon` CoreAudio Process Tap `LaunchAgent` (no SIP disable required):

```bash
curl -fsSL https://raw.githubusercontent.com/ChampagneLuk/Taurus-Suite/main/web-install.sh | bash
```

### Spicetify Marketplace (Standalone — Windows / macOS / Linux)
Search for **Taurus Suite** in **Spicetify Marketplace -> Extensions** and install, or copy [`dist/taurus-suite.js`](dist/taurus-suite.js) into your Spicetify `Extensions` directory and run:

```bash
spicetify config extensions taurus-suite.js
spicetify apply
```

### Build From Source
- **Windows x64 (MSVC C++20):**
  ```powershell
  git clone https://github.com/ChampagneLuk/Taurus-Suite.git
  cd Taurus-Suite
  .\build.bat
  powershell -ExecutionPolicy Bypass -File .\install.ps1          # Spotify Desktop
  powershell -ExecutionPolicy Bypass -File .\install-mystify.ps1  # Mystify
  ```
- **macOS 14.2+ (Universal `arm64;x86_64`):**
  ```bash
  git clone https://github.com/ChampagneLuk/Taurus-Suite.git
  cd Taurus-Suite
  bash macos/build_macos.sh
  ```

### Uninstall
```powershell
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1          # Spotify Desktop
powershell -ExecutionPolicy Bypass -File .\uninstall-mystify.ps1  # Mystify
```

## How Lossless FLAC Works

Taurus replaces the lossy Spotify audio stream in-process with matching local `.flac` / `.wav` files before any DSP runs. You can supply your own local/NAS folders or fetch FLAC files automatically via Soulseek.

### 1. Soulseek Login
1. Use any free Soulseek account (no subscription required).
2. Enter your credentials in:
   - **Spotify Desktop:** Taurus panel -> **Lossless** tab -> **Soulseek Sign In**, or
   - **Mystify:** **Settings -> Extensions -> Taurus Audio Engine -> Soulseek Username / Password -> Sign In / Save Soulseek Credentials** (or in the Live Console at `http://127.0.0.1:49731/ui` -> **Lossless, Soulseek & Rec**).
3. The local helper daemon (`scripts/soulseek_helper.py` on `127.0.0.1:49733`) verifies the login against `server.slsknet.org:2242` and stores the credentials encrypted with **Windows DPAPI** in `%APPDATA%\TaurusReverb\soulseek.json`. On Mystify, the plaintext password field is wiped from extension storage immediately after saving.

### 2. Acquiring FLAC Files
Files are stored in `%APPDATA%\TaurusReverb\lossless` (plus any extra local or NAS folders configured in the Lossless tab). Three download modes are available:
- **Manual:** click **Download FLAC** for the current track or queue a full playlist.
- **Auto-download current track:** when a song starts and no matching local file exists, Taurus searches Soulseek, ranks lossless peers by format/duration/transfer speed, downloads the FLAC, and checks its high-frequency spectrum via FFT to reject transcoded MP3-to-FLAC fakes.
- **Predictive queue prefetch:** optionally pre-downloads the next 2 tracks in your queue in the background so files are already on disk before the track changes.

### 3. Sample-Accurate Anchoring & Playback
1. When a track starts (or finishes downloading), `lossless_engine.cpp` captures a 3-second mono fingerprint from the live audio stream.
2. It runs coarse + fine normalized cross-correlation against the local `.flac` / `.wav` file (with automatic full-track fallback if playback moved ahead during download) and locks to the exact sample offset.
3. Once locked, the audio thread crossfades smoothly into decoded local PCM (resampled with a 256-phase × 16-tap polyphase sinc table when file and device sample rates differ) before the EQ/Reverb/Spatial DSP chain runs.
4. **Volume, pause, and seek:** a real-time least-squares gain tracker follows Spotify and Mystify software volume changes continuously (~15 ms), mutes immediately when playback pauses or volume hits 0%, and automatically detaches and re-anchors after resuming or seeking.
5. **Status & ABX:**
   - Use **Blind ABX** (`Normal` / `Force Original` / `Force Lossless`) to compare the original stream and local FLAC instantaneously on the audio thread.
   - In **Mystify**, the native playbar quality readout automatically switches from `160 kbps` / `320 kbps` to **`Lossless · 16-bit`** or **`Lossless · 24-bit`** while local FLAC playback is active, and reverts immediately when paused, detached, or switched to dry ABX.

## Features

### Native Audio Engine (`version.dll` / `avrt.dll` / `taurus-audio-daemon`)
- **EQ & AutoEQ:** 15-band graphic EQ and 10-band biquad Parametric EQ (PK/LS/HS + preamp) with live search across 8,850+ AutoEQ headphone/IEM profiles and clipboard/`.txt` import for AutoEQ & REW files.
- **Space & Reverb:** 9-room algorithmic reverb, 7-room HRIR binaural convolver (plus custom `.wav`/`.sofa` IR import), stereo width, BS2B headphone crossfeed, and optional webcam head-tracking.
- **Tone & Dynamics:** harmonic bass boost, sub-bass exciter, tube saturation, exciter, vintage/lo-fi modes, night-mode DRC, multiband compressor, vocal de-esser, EBU R128 smart gain + lookahead peak limiter, L/R balance, mono, side-only, and phase invert.
- **Vocals, Pitch & Recording:** real-time STFT vocal suppression/isolation (karaoke/acapella) & 4-stem mixer, WSOLA pitch shift & FLAC time-stretch, 24-bit WAV post/dry recorder, 4/8/16-bar loop chopper, native C++ ambient soundscapes, binaural beats, metronome, and optional WASAPI Exclusive mode.
- **Telemetry & Network:** 60 FPS FFT/waveform/vectorscope/LUFS/chromagram feed, Windows/macOS output device switcher with per-device DSP profiles, and Web Jam LAN + Cloudflare Quick Tunnel live audio stream.

### Spotify Desktop Extension (`dist/taurus-suite.js`)
- Apple Music 1080p animated artwork and backdrop (with Spotify Canvas fallback), floating PiP bar, and fullscreen modes (`Shift+F`: split-screen, vinyl, CD, cassette).
- Synced lyrics (LRCLIB + word-by-word ELRC) with romanization, translation, click-to-lookup study mode, sync offset editor, and PNG lyric cards.
- 3D Cover Flow (`Ctrl+Shift+C`), Command Palette (`Ctrl+K`), themes (`TaurusGlass`, `AMOLED`, `Apple Dark/Light`, `Spotify Clean`), and optional low-RAM Performance Mode + Windows EcoQoS trimming.
- Harmonic Camelot AutoMix (220 Hz bass-swap), harmonic queue sort, Fisher-Yates true shuffle, CDJ hot-cues (`Alt+1..4`), sleep timer, smart skip rules, playlist tools, and Last.fm / ListenBrainz / Libre.fm scrobbling.

## Availability by Mode

| Feature | Spicetify Standalone | Spotify + Native Engine | Mystify (`avrt.dll`) |
|---|:---:|:---:|:---:|
| Real-time WASAPI / CoreAudio DSP (EQ, AutoEQ, Reverb, HRIR, STFT, WSOLA) | — | Yes | Yes |
| Auto-Lossless FLAC/WAV, Soulseek DPAPI, Auto-Download & Next-2 Prefetch | — | Yes | Yes |
| Anti-Fake-FLAC FFT Check, Blind ABX, 24-bit WAV Recorder & Loop Chopper | — | Yes | Yes |
| Native Playbar `Lossless · 16-bit / 24-bit` Readout | — | Panel badge | Native playbar |
| Live Console (`http://127.0.0.1:49731/ui`), 60 FPS Meters & Web Jam | — | Yes | Yes |
| Ambient Soundscapes, Binaural Beats, Metronome & Sleep Timer | WebAudio | Native C++ | Native C++ |
| AutoMix, Harmonic Queue Sort, True Shuffle, Hot-Cues & Skip Rules | Yes | Yes | Yes |
| Animated Artwork, Fullscreen Decks, Lyrics, Themes & Cover Flow | Yes | Yes | Uses Mystify native UI |
