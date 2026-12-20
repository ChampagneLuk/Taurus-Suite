# Taurus Suite v3.0 — All-in-One Spicetify Extension + Native Windows WASAPI Audio Suite

Complete 50-tweak suite for Spotify Desktop, designed to run both as a **standalone Spicetify extension** (Windows/macOS/Linux) and paired with the **native in-process Windows x64 WASAPI audio engine (`version.dll`)** for true Lossless FLAC/WAV replacement and zero-latency studio DSP.

## Installation

### Option A: Spicetify Extension Only (Windows / macOS / Linux)
Works out-of-the-box with LRCLIB Synced Lyrics (+ translation/romanization), Cinematic Fullscreen, HD Covers (iTunes/Apple), Themes (TaurusGlass / AMOLED Black / Apple Dark & Light), Local Wrapped & 10,000-track Play Log, Custom Tags, True Shuffle (Fisher-Yates), Smart Radio, Artist/Word Blocklist Auto-Skip, A-B Loop, Track Timestamps, Stop After Track, Playlist Deduplicator & JSON/CSV/M3U Backup, Clean Links, SponsorBlock, Mouse Wheel Control, WebAudio Ambient Sounds, and Config Backup:

1. Copy [`dist/taurus-suite.js`](dist/taurus-suite.js) to your Spicetify `Extensions` folder (or add this repository URL as a custom Spicetify Marketplace extension via `manifest.json`).
2. Run:
```bash
spicetify config extensions taurus-suite.js
spicetify apply
```

### Option B: Full Windows Suite (Extension + Native WASAPI DSP + Lossless FLAC + Soulseek + HUD/OBS/RPC)
Unlocks all 50 features exclusively inside classic Spotify Desktop (`%APPDATA%\Spotify\Spotify.exe`, zero virtual audio cables):

```powershell
# 1. Build native version.dll (MSVC x64) + run DSP & Lossless tests
.\build.bat

# 2. Install DLL, Soulseek helper, TaurusGlass theme, and Spicetify extension
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

To uninstall cleanly:
```powershell
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1
```

## Full 50-Feature Summary
- **Native WASAPI DSP (`version.dll`, `/O2 /MT /guard:cf`)**:
  - Lossless FLAC/WAV PCM replacement (`dr_flac`, 16-tap Blackman-sinc resampler, 3s normalized cross-correlation anchor, gain matching, 40 ms crossfade) + Analog Varispeed (`0.5x–2.0x`)
  - 8-Channel Hadamard FDN Reverb (all 9 Taurus presets) + 7-Room HRIR Convolver (`Spatial Stage`, `Nearfield Monitors`, `Concert Hall`, `Mastering Room`, `Car Cabin`, `Night Club`, `Arena Stadium`)
  - Karaoke / Vocal Remover & Isolator (Sing), Real-Time Pitch Shift (`432 Hz`, `±12 st`), Analog Vinyl / Tape Lo-Fi, AutoMix DJ Filter
  - Spatial Audio, Stereo Widener, `libbs2b` Crossfeed, Dynamic Bass Boost, Sub-Bass Synthesizer, Aural Exciter, De-Esser, Subsonic HPF, 15-Band Parametric EQ + AutoEq import, Tube Warmth, 8D Audio, 3-Band Multiband Broadcast Compressor, Late-Night Dynamics, Smart ReplayGain (LUFS), Channel Tools (Mono / Swap / Phase), Smooth Play/Pause Fade, Trim Silence Detector, Experimental WASAPI Exclusive mode
  - **Native WASAPI Ambient Sounds Mixer** (Rain, Fire, Ocean, Brown Noise, Cafe — mixed in C++ right on WASAPI so it plays reliably even when paused)
  - Real-Time FFT + Oscilloscope + Dual VU + LUFS + True Peak + Live BPM Detector
- **Windows Desktop & Network Integrations**:
  - Integrated Pure-Python Soulseek FLAC Downloader + Playlist Batch Queue + Windows DPAPI credential encryption (`scripts/soulseek_helper.py`)
  - Global Windows Hotkeys (`Ctrl+Alt+R/K/L/S/M/B/H`), Auto-Device DSP Profiles, Smart Auto-Ducking (`IAudioSessionManager2`), 24-bit WAV Stream Recorder (Pre/Post-DSP), Always-on-Top Mini-HUD & Track Change OSD Toast, Native Discord Rich Presence (`discord-ipc-0`), OBS Transparent Browser Source (`http://127.0.0.1:49731/obs`), Web Jam LAN + Live LAN Audio Stream (`/stream.wav`), RGB / Ambilight Bridge (WLED / OpenRGB / Philips Hue), Smart RAM Trimmer (`EmptyWorkingSet`), Spotify Storage Cache Cleaner.
- **Spicetify Client Suite**:
  - 8-tab Liquid Glass UI (`Reverb/FX`, `Spatial/EQ`, `Lossless`, `Ambient`, `DJ/Play`, `Lyrics/UI`, `Stats/Lib`, `System`), DSP Snapshots A/B, LRCLIB Synced Lyrics + Translation & Romanization, Cinematic Fullscreen (`Shift+F`), HD Covers, 4-Mode Visualizer, 5 Themes + Fonts + Zen Mode + Title Cleaner, MusicBrainz Credits, Local Wrapped & 10,000-track History Search, Custom Tags, Playlist Dedup + JSON/CSV/M3U Export, True Shuffle, Smart Radio, Blocklist Auto-Skip, A-B Loop, Bookmarks, Stop After Track, Clean Links, SponsorBlock, Wheel Fine Control, Full Config Backup/Restore.
