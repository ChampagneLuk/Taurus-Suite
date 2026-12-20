// Taurus Suite v3.1 — All-in-One Spicetify Extension + Native Windows WASAPI Audio Engine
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

  // --- 01_core.js ---
  const API = "http://127.0.0.1:49731";
  const SLSK_API = "http://127.0.0.1:49733";
  const LS_KEY = "taurus_pc_suite_local_v31";
  const PLAYLOG_KEY = "taurus_pc_suite_playlog_v30";
  const STYLE_ID = "taurus-suite-style";
  const UI_STYLE_ID = "taurus-ui-tweaks-style";
  const PANEL_ID = "taurus-suite-panel";
  const VIZ_ID = "taurus-fft-visualizer";
  const LYRICS_ID = "taurus-lyrics-overlay";
  const FULLSCREEN_ID = "taurus-fullscreen-overlay";
  const BG_VIDEO_ID = "taurus-animated-bg-video";

  const EQ_FREQS = [25, 40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000];
  const EQ_LABELS = ["25", "40", "63", "100", "160", "250", "400", "630", "1k", "1.6k", "2.5k", "4k", "6.3k", "10k", "16k"];
  const EQ_PRESETS = {
    Flat:      [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    Bass:      [6, 5.5, 4.5, 3, 1.5, 0, 0, 0, 0, 0, 0.5, 1, 1, 0.5, 0],
    Vocal:     [-2, -1.5, -1, -0.5, 0, 1, 2.5, 3.5, 4, 3.5, 2.5, 1.5, 0.5, 0, -0.5],
    "V-Shape": [5, 4.5, 3.5, 2, 0, -1.5, -2.5, -2, -1, 0.5, 2, 3.5, 4.5, 4, 3],
    Acoustic:  [2, 1.5, 1, 0.5, 1, 1.5, 1, 0.5, 1, 1.5, 2, 2.5, 2, 1.5, 1],
    Warm:      [3.5, 3, 2.5, 2, 1.5, 1, 0.5, 0, -0.5, -1, -1.5, -2, -2.5, -3, -3.5],
  };

  const DEFAULT_PRESETS = [
    { index: 0, name: "Ambience", mix: 10, decay: 0.28 },
    { index: 1, name: "Small Room", mix: 14, decay: 0.42 },
    { index: 2, name: "Medium Room", mix: 18, decay: 0.72 },
    { index: 3, name: "Large Room", mix: 21, decay: 1.10 },
    { index: 4, name: "Chamber", mix: 22, decay: 1.05 },
    { index: 5, name: "Plate", mix: 19, decay: 1.55 },
    { index: 6, name: "Small Hall", mix: 22, decay: 1.65 },
    { index: 7, name: "Large Hall", mix: 25, decay: 2.45 },
    { index: 8, name: "Cathedral", mix: 27, decay: 4.80 },
  ];

  // Built-in DSP Snapshots
  const BUILTIN_SNAPSHOTS = {
    "Pure Lossless": {
      masterEnabled: true, reverbEnabled: false, spatialEnabled: false, wideEnabled: false,
      crossfeedEnabled: false, bassEnabled: false, eqEnabled: false, tubeEnabled: false,
      pan8DEnabled: false, convolverEnabled: false, vocalEnabled: false, pitchEnabled: false,
      losslessSpeed: 1.0, nightModeEnabled: false, multibandEnabled: false, exciterEnabled: false,
      lofiEnabled: false, subBassEnabled: false, deesserEnabled: false, djFilter: 0,
    },
    "Cinema Hall": {
      masterEnabled: true, reverbEnabled: true, reverbPreset: 7, reverbAmount: 105,
      spatialEnabled: true, spatialWidth: 80, spatialDepth: 65, bassEnabled: true, bassGainDb: 4.5,
      exciterEnabled: true, exciterDrive: 35, lofiEnabled: false, vocalEnabled: false,
    },
    "IEM Headphones": {
      masterEnabled: true, reverbEnabled: true, reverbPreset: 1, reverbAmount: 65,
      crossfeedEnabled: true, crossfeedPreset: 0, spatialEnabled: true, spatialWidth: 55,
      deesserEnabled: true, deesserAmount: 35, bassEnabled: false, lofiEnabled: false,
    },
    "Late Night": {
      masterEnabled: true, nightModeEnabled: true, nightModeAmount: 75, multibandEnabled: true,
      multibandDrive: 40, reverbEnabled: false, bassEnabled: false, lofiEnabled: false,
    },
    "Vinyl Lo-Fi": {
      masterEnabled: true, lofiEnabled: true, lofiWowFlutter: 45, lofiCrackle: 38, lofiWarmth: 65,
      tubeEnabled: true, tubeDriveDb: 4.0, reverbEnabled: true, reverbPreset: 1, reverbAmount: 80,
    },
    "Slowed + Reverb": {
      masterEnabled: true, reverbEnabled: true, reverbPreset: 7, reverbAmount: 130, reverbDecayScale: 1.4,
      pitchEnabled: true, pitchSemitones: -2.0, losslessSpeed: 0.85, lofiEnabled: false,
    },
    "Nightcore": {
      masterEnabled: true, reverbEnabled: true, reverbPreset: 2, reverbAmount: 55,
      pitchEnabled: true, pitchSemitones: 3.0, losslessSpeed: 1.22, exciterEnabled: true, exciterDrive: 40,
    },
    "Karaoke (No Vocals)": {
      masterEnabled: true, vocalEnabled: true, vocalLevel: 0, reverbEnabled: true,
      reverbPreset: 2, reverbAmount: 65, pitchEnabled: false, losslessSpeed: 1.0,
    },
    "Acapella (Vocals Only)": {
      masterEnabled: true, vocalEnabled: true, vocalLevel: 200, reverbEnabled: false,
      pitchEnabled: false, losslessSpeed: 1.0,
    },
  };

  function loadLocalPrefs() {
    const def = {
      visualizer: false,
      vizMode: "bars", // bars | mirror | scope | vu
      cleanLinks: true,
      sponsorBlock: true,
      sponsorSkips: 0,
      themePreset: "taurusGlass", // taurusGlass | amoled | appleDark | appleLight | spotifyClean
      customFont: "",
      zenMode: false,
      glassBackdrop: true,
      hideHomeChips: false,
      hideMerchConcerts: true,
      hideVideosDj: false,
      titleCleaner: false,
      hdCovers: true,
      animatedArtwork: true,
      animatedWallpaper: true,
      wheelFineControl: true,
      telemetryBlock: true,
      ambientEnabled: false,
      ambientMaster: 0.50,
      ambientPodcastPause: true,
      ambientLevels: { rain: 0.55, fire: 0.0, ocean: 0.0, brown: 0.0, cafe: 0.0 },
      sleepMinutes: 0,
      autoLossless: true,
      slskMaxGb: 0, // 0 = unlimited (uses real free disk space)
      autoMixEnabled: false,
      autoMixSec: 6,
      stopAfterTrack: false,
      lyricsEnabled: false,
      lyricsTranslate: false,
      lyricsTranslateLang: "en",
      lyricsRomanize: false,
      autoDeviceProfiles: false,
      deviceProfiles: {},
      customSnapshots: {},
      blockedArtists: [],
      blockedKeywords: [],
      trackTags: {},
      bookmarks: {},
      rgb: { enabled: false, mode: "cover", wledIp: "", openRgbHost: "", openRgbPort: 6742, hueIp: "", hueKey: "" },
    };
    try {
      const saved = JSON.parse(
        localStorage.getItem(LS_KEY) ||
        localStorage.getItem("taurus_pc_suite_local_v30") ||
        localStorage.getItem("taurus_pc_suite_local_v21") || "{}"
      );
      return {
        ...def,
        ...saved,
        slskMaxGb: typeof saved.slskMaxGb === "number" && saved.slskMaxGb !== 10 ? saved.slskMaxGb : 0,
        ambientLevels: { ...def.ambientLevels, ...(saved.ambientLevels || {}) },
        rgb: { ...def.rgb, ...(saved.rgb || {}) },
        deviceProfiles: { ...(saved.deviceProfiles || {}) },
        customSnapshots: { ...(saved.customSnapshots || {}) },
        trackTags: { ...(saved.trackTags || {}) },
        bookmarks: { ...(saved.bookmarks || {}) },
        blockedArtists: Array.isArray(saved.blockedArtists) ? saved.blockedArtists : [],
        blockedKeywords: Array.isArray(saved.blockedKeywords) ? saved.blockedKeywords : [],
      };
    } catch {
      return def;
    }
  }

  let local = loadLocalPrefs();
  function saveLocalPrefs() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(local)); } catch {}
  }

  let state = {
    connected: false,
    version: "3.1.0",
    config: {
      masterEnabled: true,
      reverbEnabled: true, reverbPreset: 2, reverbAmount: 100, reverbDecayScale: 1.0, reverbDamping: 50, reverbWidth: 100,
      spatialEnabled: false, spatialWidth: 65, spatialDepth: 45, spatialVocalFocus: 50,
      wideEnabled: false, wideLevel: 75,
      crossfeedEnabled: false, crossfeedPreset: 0,
      bassEnabled: false, bassGainDb: 4.5,
      eqEnabled: false, eqGains: new Array(15).fill(0),
      tubeEnabled: false, tubeDriveDb: 3.0,
      pan8DEnabled: false, pan8DPattern: 0, pan8DSpeedHz: 0.25, pan8DDepth: 75,
      convolverEnabled: false, convolverFile: "", convolverMix: 70,
      vocalEnabled: false, vocalLevel: 100,
      pitchEnabled: false, pitchSemitones: 0, losslessSpeed: 1.0,
      nightModeEnabled: false, nightModeAmount: 60,
      multibandEnabled: false, multibandDrive: 50,
      djFilter: 0,
      exciterEnabled: false, exciterDrive: 45, exciterFreqHz: 6500,
      lofiEnabled: false, lofiWowFlutter: 35, lofiCrackle: 30, lofiWarmth: 50,
      monoMode: false, swapLR: false, invertPhaseL: false, invertPhaseR: false,
      subsonicHz: 0, deesserEnabled: false, deesserAmount: 45,
      subBassEnabled: false, subBassLevel: 45,
      smartGainEnabled: false, smartGainTargetLufs: -14, trackGainDb: 0,
      smoothFadeEnabled: true, smoothFadeMs: 180,
      trimSilenceEnabled: false, trimSilenceDb: -52, trimSilenceSec: 3.0,
      exclusiveMode: false,
      ambientEnabled: false, ambientMaster: 0.50, ambientRain: 0.55, ambientFire: 0, ambientOcean: 0, ambientBrown: 0, ambientCafe: 0,
      balance: 0, outputGainDb: 0,
      webJamEnabled: false, lanStreamEnabled: false, hotkeysEnabled: true,
      duckEnabled: false, duckAmountDb: -12, miniHudEnabled: false, osdToastEnabled: false,
      discordRpcEnabled: false, ramTrimmerEnabled: true,
    },
    telemetry: { hookInstalled: false, activeStreams: 0, sampleRate: 0, channels: 0, bitsPerSample: 0, isFloat: false, framesProcessed: 0, callbackCount: 0, lastProcessUs: 0 },
    system: { audioDeviceName: "", recording: false, recordPostDsp: true, recordFile: "", recordSec: 0, duckingActive: false, discordConnected: false, cacheSizeMb: 0, lastTrimFreedMb: 0 },
    presets: DEFAULT_PRESETS,
    irFiles: [],
    webJam: { running: false, urls: [] },
    lossless: { active: false, state: "idle", file: "", fileSampleRate: 0, fileBitDepth: 0, fileChannels: 0, matchScore: 0, gain: 1, replacedSec: 0, filePosSec: 0, error: "" },
    losslessFiles: [],
    slsk: {
      available: false, configured: false, username: "",
      job: { state: "idle", track: "", file: "", progress: 0, detail: "", error: "", bytesDone: 0, bytesTotal: 0 },
      queue: { paused: false, remaining: 0, total: 0, completed: 0, failed: 0, maxGb: 0, diskUsedMb: 0, diskFreeGb: 0, diskTotalGb: 0, next: [] },
    },
    meters: { rms: 0, peak: 0, vuL: 0, vuR: 0, lufs: -70, truePeakDb: -90, bpm: 0, silenceSec: 0, duckGain: 1 },
    motion: { squareMp4: "", tallMp4: "", hudStripUrl: "", hdCover: "", source: "" },
  };

  let activeTab = "reverb";
  let isOpen = false;
  let playbarBtn = null;
  let panelEl = null;
  let dragging = false;
  let sendTimer = null;
  let pendingPatch = null;
  let pollTimer = null;
  let slskUserDraft = "";
  let slskPassDraft = "";
  let slskFeedback = "";
  let slskBusy = false;
  let lastAutoDevice = "";

  function isTypingInPanel() {
    if (!panelEl || !document.activeElement) return false;
    return panelEl.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/i.test(document.activeElement.tagName);
  }

  function escHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function safeRenderPanel() {
    if (isOpen && !dragging && !isTypingInPanel()) renderPanel();
  }

  function cleanDisplayTitle(t) {
    if (!local.titleCleaner || !t) return t || "";
    return String(t)
      .replace(/\s*-\s*(\d{4}\s+)?(remaster(ed)?|deluxe|bonus|anniversary|mono|stereo|single|radio edit|explicit).*$/i, "")
      .replace(/\s*\((remaster(ed)?|deluxe|bonus|anniversary|\d{4}\s+remaster)[^)]*\)/gi, "")
      .replace(/\s*\[(remaster(ed)?|deluxe|bonus)[^\]]*\]/gi, "")
      .trim() || t;
  }

  function getCurrentTrack() {
    const item = window.Spicetify?.Player?.data?.item;
    if (!item) return null;
    const meta = item.metadata || {};
    const uri = item.uri || "";
    const isEpisode = item.type === "episode" || uri.startsWith("spotify:episode:");
    const rawTitle = meta.title || item.name || "";
    const artist = meta.artist_name || (item.artists || []).map((a) => a.name).join(", ") || "";
    const album = meta.album_title || "";
    let cover = meta.image_xlarge_url || meta.image_url || "";
    if (cover.startsWith("spotify:image:")) cover = "https://i.scdn.co/image/" + cover.slice("spotify:image:".length);
    const canvasUrl = (String(meta["canvas.type"] || "").toLowerCase().includes("video") && meta["canvas.url"]) ? String(meta["canvas.url"]) : "";
    const durationMs = Math.round(Spicetify.Player.getDuration?.() || 0);
    const positionMs = Math.round(Spicetify.Player.getProgress?.() || 0);
    return {
      uri, isEpisode, rawTitle, title: cleanDisplayTitle(rawTitle), artist, album, cover, canvasUrl,
      durationMs, positionMs, durationSec: Math.round(durationMs / 1000), positionSec: positionMs / 1000,
      isPlaying: Boolean(Spicetify.Player.isPlaying?.()),
    };
  }

  // ---- Clean Links (?si= strip) ----
  function cleanSpotifyUrl(text) {
    if (typeof text !== "string" || !text.includes("spotify.com")) return text;
    try {
      const u = new URL(text.trim());
      if (!u.hostname.endsWith("spotify.com")) return text;
      ["si", "pt", "pi", "context", "nd", "dlsi", "utm_source", "utm_medium", "utm_campaign"].forEach((k) => u.searchParams.delete(k));
      return u.toString();
    } catch {
      return text.replace(/([?&])(si|pt|pi|nd|dlsi)=[^&\s]+/g, "").replace(/[?&]$/, "");
    }
  }

  function installCleanLinks() {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function" && !navigator.clipboard._taurusClean) {
      const origWrite = navigator.clipboard.writeText.bind(navigator.clipboard);
      navigator.clipboard.writeText = function (text) {
        if (local.cleanLinks && typeof text === "string" && text.includes("spotify.com")) {
          const cleaned = cleanSpotifyUrl(text);
          if (cleaned !== text) Spicetify.showNotification?.("Taurus: tracking params (?si=) removed");
          return origWrite(cleaned);
        }
        return origWrite(text);
      };
      navigator.clipboard._taurusClean = true;
    }
  }

  // ---- Lightweight Client Telemetry Blocker ----
  function installTelemetryBlocker() {
    if (window._taurusTelPatched) return;
    window._taurusTelPatched = true;
    if (typeof navigator.sendBeacon === "function") {
      const origBeacon = navigator.sendBeacon.bind(navigator);
      navigator.sendBeacon = function (url, data) {
        if (local.telemetryBlock && typeof url === "string" && /(event-sender|log\.spotify|analytics|crashdump|sentry)/i.test(url)) {
          return true;
        }
        return origBeacon(url, data);
      };
    }
  }

  // ---- Mouse Wheel Fine Control ----
  function installWheelFineControl() {
    if (window._taurusWheelInstalled) return;
    window._taurusWheelInstalled = true;
    window.addEventListener("wheel", (e) => {
      if (!local.wheelFineControl || !window.Spicetify?.Player) return;
      const target = e.target;
      if (!target || !target.closest) return;
      const volBar = target.closest('.volume-bar, [data-testid="volume-bar"]');
      if (volBar) {
        e.preventDefault(); e.stopPropagation();
        const cur = typeof Spicetify.Player.getVolume === "function" ? Spicetify.Player.getVolume() : 1;
        const delta = e.deltaY < 0 ? 0.02 : -0.02;
        Spicetify.Player.setVolume(Math.max(0, Math.min(1, Number((cur + delta).toFixed(2)))));
        return;
      }
      const progBar = target.closest('.playback-bar, [data-testid="playback-progressbar"]');
      if (progBar) {
        e.preventDefault(); e.stopPropagation();
        const pos = Spicetify.Player.getProgress?.() || 0;
        const dur = Spicetify.Player.getDuration?.() || 0;
        if (dur > 0) {
          Spicetify.Player.seek(Math.max(0, Math.min(dur - 500, pos + (e.deltaY < 0 ? 5000 : -5000))));
        }
      }
    }, { passive: false, capture: true });
  }

  // ---- Themes (FIXED Apple Light + AMOLED + Apple Dark + TaurusGlass + Clean), Fonts, Zen, Declutter ----
  function applyUiTweaks() {
    let el = document.getElementById(UI_STYLE_ID);
    if (!el) {
      el = document.createElement("style");
      el.id = UI_STYLE_ID;
      document.head.appendChild(el);
    }
    const rules = [];

    if (local.themePreset === "amoled") {
      rules.push(`
        :root, body, .Root__main-view, .Root__nav-bar, .Root__right-sidebar, .main-view-container {
          --taurus-glass-bg:#000000 !important; --taurus-glass-card:#0b0b0d !important; --taurus-glass-border:rgba(255,255,255,0.08) !important;
          --spice-main:#000000 !important; --spice-sidebar:#000000 !important; --spice-player:#000000 !important;
          --spice-card:#0b0b0d !important; --background-base:#000000 !important; --background-elevated-base:#0c0c0f !important;
          background-color:#000000 !important;
        }
        body::before, #${BG_VIDEO_ID} { opacity: 0 !important; }
        .Root__now-playing-bar { background:#000000 !important; border-top:1px solid rgba(255,255,255,0.08) !important; }
      `);
    } else if (local.themePreset === "appleDark") {
      rules.push(`
        :root {
          --taurus-glass-bg:rgba(20,20,25,0.78) !important; --taurus-glass-card:rgba(34,34,42,0.72) !important; --taurus-glass-border:rgba(255,255,255,0.10) !important;
          --spice-button:#fa233b !important; --spice-button-active:#ff3b52 !important;
          --spice-main:#111114 !important; --spice-sidebar:#16161b !important; --spice-card:#1e1e24 !important;
          --background-base:#111114 !important; --background-elevated-base:#1c1c22 !important;
          --text-bright-accent:#fa233b !important;
        }
        .Root__now-playing-bar { background:rgba(24,24,29,0.90) !important; border-top:1px solid rgba(255,255,255,0.10) !important; }
      `);
    } else if (local.themePreset === "appleLight") {
      // Complete crisp high-contrast Apple Music Light theme (overrides TaurusGlass dark & Encore tokens cleanly!)
      rules.push(`
        :root, .encore-dark-theme, .encore-base-set, .encore-bright-accent-set {
          --taurus-glass-bg:#f5f5f7 !important; --taurus-glass-card:#ffffff !important; --taurus-glass-border:rgba(0,0,0,0.08) !important;
          --spice-main:#f5f5f7 !important; --spice-sidebar:#ebebf0 !important; --spice-player:#ffffff !important;
          --spice-card:#ffffff !important; --spice-shadow:rgba(0,0,0,0.08) !important;
          --spice-text:#1d1d1f !important; --spice-subtext:#6e6e73 !important;
          --spice-button:#fa233b !important; --spice-button-active:#d91b31 !important;
          --spice-button-disabled:#c7c7cc !important; --spice-tab-active:#e5e5ea !important;
          --spice-misc:#d1d1d6 !important; --spice-selected-row:#e5e5ea !important;
          --background-base:#f5f5f7 !important; --background-highlight:#e8e8ed !important;
          --background-press:#dcdce2 !important; --background-elevated-base:#ffffff !important;
          --background-elevated-highlight:#f0f0f5 !important; --background-elevated-press:#e5e5ea !important;
          --background-tinted-base:rgba(0,0,0,0.05) !important; --background-tinted-highlight:rgba(0,0,0,0.09) !important;
          --text-base:#1d1d1f !important; --text-subdued:#6e6e73 !important;
          --text-bright-accent:#fa233b !important; --essential-base:#1d1d1f !important;
          --essential-subdued:#8e8e93 !important; --essential-bright-accent:#fa233b !important;
          color-scheme: light !important;
        }
        body, .Root__top-container, .Root__main-view, .main-view-container, .Root__globalNav {
          background:#f5f5f7 !important; color:#1d1d1f !important;
        }
        body::before, #${BG_VIDEO_ID} { opacity:0 !important; }
        .Root__nav-bar, .Root__right-sidebar, .main-yourLibraryX-entryPoints,
        .main-yourLibraryX-libraryContainer, .main-buddyFeed-container {
          background:#ebebf0 !important; color:#1d1d1f !important; border-color:rgba(0,0,0,0.08) !important;
          box-shadow:none !important;
        }
        .Root__now-playing-bar, .main-nowPlayingBar-container {
          background:rgba(255,255,255,0.95) !important; color:#1d1d1f !important;
          border-top:1px solid rgba(0,0,0,0.10) !important; backdrop-filter:blur(16px) !important;
          box-shadow:0 -2px 16px rgba(0,0,0,0.06) !important;
        }
        .Root__main-view a, .Root__nav-bar a, .Root__now-playing-bar a, .Root__globalNav a,
        .Root__main-view h1, .Root__main-view h2, .Root__main-view h3,
        .Root__main-view span, .Root__nav-bar span, .Root__now-playing-bar span, .Root__globalNav span,
        .Root__main-view p, .Root__main-view svg, .Root__nav-bar svg, .Root__now-playing-bar svg, .Root__globalNav svg {
          color:#1d1d1f;
        }
        .main-card-card, [data-testid="card"], .view-homeShortcutsGrid-shortcut, .main-trackList-trackListRow:hover {
          background:#ffffff !important; border-color:rgba(0,0,0,0.08) !important;
          box-shadow:0 2px 10px rgba(0,0,0,0.05) !important;
        }
        .main-topBar-background, .main-topBar-overlay { background:rgba(245,245,247,0.94) !important; border-color:rgba(0,0,0,0.07) !important; }
        .main-entityHeader-backgroundColor, .main-actionBarBackground-background {
          background:linear-gradient(180deg, rgba(250,35,59,0.10), #f5f5f7 88%) !important;
        }
        input, [data-testid="search-input"] { background:#ffffff !important; color:#1d1d1f !important; border:1px solid rgba(0,0,0,0.14) !important; }
        [data-testid="control-button-playpause"], [data-testid="play-button"] > span { background:#fa233b !important; color:#ffffff !important; }
        [data-testid="control-button-playpause"] svg, [data-testid="play-button"] svg { color:#ffffff !important; fill:#ffffff !important; }
      `);
    } else if (local.themePreset === "spotifyClean") {
      rules.push(`
        :root { --taurus-glass-bg:#121212 !important; --taurus-glass-card:#181818 !important; --taurus-glass-border:rgba(255,255,255,0.06) !important; }
        body::before, #${BG_VIDEO_ID} { opacity:0 !important; }
        .Root__now-playing-bar { backdrop-filter:none !important; background:#121212 !important; }
      `);
    } else if (local.animatedWallpaper) {
      // Gently let the live animated wallpaper shine through TaurusGlass
      rules.push(`
        :root { --taurus-glass-bg:rgba(12,14,20,0.62) !important; }
      `);
    }

    if (local.customFont) {
      const f = local.customFont.replace(/["';{}]/g, "");
      rules.push(`body, button, input, select { font-family: "${f}", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important; }`);
    }
    if (!local.glassBackdrop && local.themePreset === "taurusGlass") {
      rules.push(`body::before { opacity:0 !important; } .Root__now-playing-bar { backdrop-filter:none !important; background:#121212 !important; }`);
    }
    if (local.zenMode) {
      rules.push(`.Root__nav-bar, .Root__right-sidebar, .Root__globalNav { display:none !important; }`);
    }
    if (local.hideHomeChips) {
      rules.push(`[data-testid="home-page"] [role="list"][aria-label*="Filter"], .main-home-filterChipsContainer { display:none !important; }`);
    }
    if (local.hideMerchConcerts) {
      rules.push(`[data-testid="merch-shelf"], [data-testid="artist-merch-card"], [aria-label*="Merch"], [aria-label*="On Tour"], [aria-label*="Concerts"], section[aria-label*="Events"], section[aria-label*="Merch"] { display:none !important; }`);
    }
    if (local.hideVideosDj) {
      rules.push(`[data-testid="canvas-video"], [aria-label*="Music Videos"], section[aria-label*="Music videos"], [data-testid="short-form-video-carousel"] { display:none !important; }`);
    }
    el.textContent = rules.join("\n");
  }

  function applyDomTitleCleaner() {
    if (!local.titleCleaner) return;
    const el = document.querySelector('[data-testid="context-item-link"]');
    if (el && el.textContent) {
      const cleaned = cleanDisplayTitle(el.textContent);
      if (cleaned && cleaned !== el.textContent) el.textContent = cleaned;
    }
  }

  // ---- SponsorBlock for Podcasts ----
  const sponsorBlock = (() => {
    const cache = new Map();
    let currentUri = "", segments = [], lastSkipKey = "";
    async function loadSegmentsForEpisode(item) {
      const uri = item?.uri || "";
      if (!uri || uri === currentUri) return;
      currentUri = uri; segments = []; lastSkipKey = "";
      if (!local.sponsorBlock || !uri.startsWith("spotify:episode:")) return;
      if (cache.has(uri)) { segments = cache.get(uri); return; }
      const epId = uri.split(":")[2] || "";
      if (!epId) return;
      try {
        const res = await fetch(`https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(epId)}&categories=${encodeURIComponent(JSON.stringify(["sponsor", "intro", "outro", "selfpromo", "interaction"]))}`);
        if (res.ok) {
          const arr = await res.json();
          if (Array.isArray(arr)) {
            segments = arr.filter((s) => Array.isArray(s.segment) && s.segment[1] > s.segment[0] + 1)
              .map((s) => ({ start: s.segment[0], end: s.segment[1], category: s.category || "sponsor" }));
          }
        }
      } catch {}
      cache.set(uri, segments);
    }
    function onProgress(posMs) {
      if (!local.sponsorBlock || !segments.length) return;
      const sec = posMs / 1000;
      for (const seg of segments) {
        const key = `${currentUri}:${seg.start}:${seg.end}`;
        if (sec >= seg.start && sec < seg.end - 0.5 && key !== lastSkipKey) {
          lastSkipKey = key;
          try {
            Spicetify.Player.seek(Math.round(seg.end * 1000));
            local.sponsorSkips = (local.sponsorSkips || 0) + 1;
            saveLocalPrefs();
            Spicetify.showNotification?.(`SponsorBlock: skipped ${seg.category} (${Math.round(seg.end - seg.start)}s)`);
          } catch {}
          break;
        }
      }
    }
    return { loadSegmentsForEpisode, onProgress };
  })();

  // ---- Config Export / Import ----
  function exportAllConfigJson() {
    const bundle = {
      taurusSuiteVersion: "3.1.0",
      exportedAt: new Date().toISOString(),
      dspConfig: state.config,
      localPrefs: { ...local, rgb: { ...local.rgb, hueKey: "" } },
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `taurus-suite-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    Spicetify.showNotification?.("Taurus Suite backup exported (.json)");
  }

  function importAllConfigJson() {
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = ".json,application/json";
    inp.onchange = async () => {
      const f = inp.files?.[0]; if (!f) return;
      try {
        const parsed = JSON.parse(await f.text());
        if (parsed.localPrefs && typeof parsed.localPrefs === "object") {
          local = { ...local, ...parsed.localPrefs };
          saveLocalPrefs(); applyUiTweaks(); visualizer.sync();
        }
        if (parsed.dspConfig && typeof parsed.dspConfig === "object") pushConfig(parsed.dspConfig);
        Spicetify.showNotification?.("Taurus Suite backup restored");
        renderPanel();
      } catch { Spicetify.showNotification?.("Invalid JSON backup file", true); }
    };
    inp.click();
  }

  function getAllSnapshots() {
    return { ...BUILTIN_SNAPSHOTS, ...(local.customSnapshots || {}) };
  }

  function applySnapshotByName(name) {
    const snap = getAllSnapshots()[name];
    if (!snap) return;
    pushConfig(snap);
    Spicetify.showNotification?.(`DSP Profile: ${name}`);
  }

  // ---- Non-destructive live header/meter updater (NEVER resets panel scroll!) ----
  function updateLivePanelIndicators() {
    if (!isOpen || !panelEl) return;
    const t = state.telemetry;
    const sys = state.system;
    const ll = state.lossless;
    const subEl = panelEl.querySelector("#ts-live-sub");
    if (subEl) {
      subEl.textContent = !state.connected
        ? "Standalone Spicetify Mode (install version.dll for WASAPI DSP & Lossless)"
        : t.hookInstalled && t.framesProcessed > 0
          ? `WASAPI · ${(t.sampleRate / 1000).toFixed(t.sampleRate % 1000 ? 1 : 0)} kHz · ${t.lastProcessUs} µs${sys.duckingActive ? " · DUCK" : ""}`
          : "WASAPI v3.1 ready (Spotify.exe only)";
    }
    const dotEl = panelEl.querySelector("#ts-live-dot");
    if (dotEl) dotEl.className = "ts-dot" + (state.connected && t.hookInstalled ? " live" : "");
    const badgesEl = panelEl.querySelector("#ts-live-badges");
    if (badgesEl) {
      let h = "";
      if (ll.active) h += `<span class="ts-badge-ll">LOSSLESS ${ll.fileBitDepth || 16}b/${Math.round((ll.fileSampleRate || 44100) / 1000)}k</span>`;
      if (sys.recording) h += `<span class="ts-badge-rec">REC ${Math.round(sys.recordSec)}s</span>`;
      badgesEl.innerHTML = h;
    }
    const footEl = panelEl.querySelector("#ts-live-blks");
    if (footEl) footEl.textContent = t.callbackCount ? `${t.callbackCount} blks` : (state.connected ? "idle" : "standalone");

    // Live DJ meters update in-place without rebuilding DOM
    const bpmEl = panelEl.querySelector("#ts-m-bpm");
    if (bpmEl) bpmEl.textContent = state.meters.bpm > 0 ? `${Math.round(state.meters.bpm)} BPM` : "Detecting...";
    const lufsEl = panelEl.querySelector("#ts-m-lufs");
    if (lufsEl) lufsEl.textContent = state.meters.lufs > -65 ? `${state.meters.lufs.toFixed(1)} LUFS` : "-∞";
    const pkEl = panelEl.querySelector("#ts-m-peak");
    if (pkEl) pkEl.textContent = state.meters.truePeakDb > -80 ? `${state.meters.truePeakDb.toFixed(1)} dBFS` : "-∞";
    const amEl = panelEl.querySelector("#ts-am-status");
    if (amEl) amEl.textContent = djTools.getAutoMixStatus();
    const motEl = panelEl.querySelector("#ts-motion-status");
    if (motEl && typeof coverEngine?.getMotionStatusText === "function") {
      motEl.textContent = coverEngine.getMotionStatusText();
    }
    const lyPrev = panelEl.querySelector("#ts-lyrics-preview");
    if (lyPrev && typeof lyricsEngine?.renderPreviewHtml === "function") {
      lyPrev.innerHTML = lyricsEngine.renderPreviewHtml();
    }
  }

  // ---- DSP API Sync + Auto-Device Profile Switching ----
  async function fetchState(forceRender = false) {
    const prevLlState = state.lossless.state;
    const prevLlActive = state.lossless.active;
    const prevRec = state.system.recording;
    const prevJobState = state.slsk.job?.state;
    const prevJobProg = Math.round((state.slsk.job?.progress || 0) * 100);
    const prevConnected = state.connected;

    try {
      const res = await fetch(`${API}/api/state`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      const d = await res.json();
      state.connected = true;
      if (d.version) state.version = d.version;
      if (d.config && !dragging) state.config = { ...state.config, ...d.config };
      if (d.telemetry) state.telemetry = d.telemetry;
      if (d.system) state.system = { ...state.system, ...d.system };
      if (Array.isArray(d.presets) && d.presets.length) state.presets = d.presets;
      if (Array.isArray(d.irFiles)) state.irFiles = d.irFiles;
      if (d.webJam) state.webJam = d.webJam;
      if (d.lossless) state.lossless = { ...state.lossless, ...d.lossless };

      const dev = state.system.audioDeviceName || "";
      if (dev && dev !== lastAutoDevice) {
        const prev = lastAutoDevice;
        lastAutoDevice = dev;
        if (prev && local.autoDeviceProfiles && local.deviceProfiles[dev]) {
          applySnapshotByName(local.deviceProfiles[dev]);
        }
      }
      webJamBridge.sync();
    } catch {
      state.connected = false;
    }

    const slskBusyJob = ["searching", "queued", "downloading"].includes(state.slsk.job?.state) || (state.slsk.queue?.remaining > 0 && !state.slsk.queue?.paused);
    if ((isOpen && (activeTab === "lossless" || activeTab === "system")) || slskBusyJob) {
      await losslessMgr.fetchSlsk();
    }
    syncButton();

    const structuralChange =
      forceRender ||
      prevConnected !== state.connected ||
      prevLlState !== state.lossless.state ||
      prevLlActive !== state.lossless.active ||
      prevRec !== state.system.recording ||
      (activeTab === "lossless" && (prevJobState !== state.slsk.job?.state || prevJobProg !== Math.round((state.slsk.job?.progress || 0) * 100)));

    if (structuralChange) safeRenderPanel();
    else updateLivePanelIndicators();
  }

  function pushConfig(patch, rerender = true) {
    pendingPatch = { ...(pendingPatch || {}), ...patch };
    state.config = { ...state.config, ...patch };
    syncButton();
    if (rerender) safeRenderPanel(); else updateLivePanelIndicators();

    if (sendTimer) return;
    sendTimer = setTimeout(async () => {
      sendTimer = null;
      const body = pendingPatch;
      pendingPatch = null;
      if (!body) return;
      try {
        const res = await fetch(`${API}/api/config`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        });
        if (res.ok) {
          const d = await res.json();
          state.connected = true;
          if (d.config && !dragging) state.config = { ...state.config, ...d.config };
          if (d.telemetry) state.telemetry = d.telemetry;
          if (d.system) state.system = { ...state.system, ...d.system };
          if (Array.isArray(d.irFiles)) state.irFiles = d.irFiles;
          if (d.webJam) state.webJam = d.webJam;
          if (d.lossless) state.lossless = { ...state.lossless, ...d.lossless };
          webJamBridge.sync();
        }
      } catch {
        state.connected = false;
      }
      syncButton();
      updateLivePanelIndicators();
    }, 35);
  }

  // --- 02_playback_lib.js ---
  // =========================================================================
  // FIXED AMBIENT ENGINE (Native WASAPI in version.dll + loud WebAudio fallback)
  // =========================================================================
  const ambientEngine = (() => {
    let ctx = null, masterGain = null, nodes = {};
    let podcastPaused = false;
    let sleepTimerId = null, sleepEndAt = 0;

    function createNoiseBuffer(audioCtx, type) {
      const len = audioCtx.sampleRate * 4;
      const buf = audioCtx.createBuffer(2, len, audioCtx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        if (type === "pink") {
          let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
          for (let i = 0; i < len; i++) {
            const w = Math.random() * 2 - 1;
            b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
            b2 = 0.96900 * b2 + w * 0.1538520; b3 = 0.86650 * b3 + w * 0.3104856;
            b4 = 0.55000 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.0168980;
            d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.18;
            b6 = w * 0.115926;
          }
        } else if (type === "brown") {
          let last = 0;
          for (let i = 0; i < len; i++) { last = (last + 0.03 * (Math.random() * 2 - 1)) / 1.03; d[i] = last * 3.5; }
        } else {
          let last = 0;
          for (let i = 0; i < len; i++) {
            const w = Math.random() * 2 - 1;
            last = (last + 0.03 * w) / 1.03;
            d[i] = last * 2.2 + (Math.random() < 0.0012 ? w * 0.95 : 0);
          }
        }
      }
      return buf;
    }

    function ensureWebAudio() {
      if (ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      masterGain = ctx.createGain(); masterGain.gain.value = 0; masterGain.connect(ctx.destination);
      const make = (key, bt, ft, freq, q) => {
        const s = ctx.createBufferSource(); s.buffer = createNoiseBuffer(ctx, bt); s.loop = true;
        const f = ctx.createBiquadFilter(); f.type = ft; f.frequency.value = freq; f.Q.value = q;
        const g = ctx.createGain(); g.gain.value = 0;
        s.connect(f); f.connect(g); g.connect(masterGain); s.start(); nodes[key] = g;
      };
      make("rain", "pink", "bandpass", 1300, 0.5);
      make("fire", "crackle", "lowpass", 1800, 0.7);
      make("ocean", "pink", "lowpass", 620, 0.7);
      make("brown", "brown", "lowpass", 280, 0.6);
      make("cafe", "pink", "bandpass", 700, 0.9);
    }

    function sync() {
      const active = Boolean(local.ambientEnabled && !podcastPaused);
      if (state.connected) {
        if (ctx && masterGain) masterGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
        pushConfig({
          ambientEnabled: active,
          ambientMaster: local.ambientMaster,
          ambientRain: local.ambientLevels.rain || 0,
          ambientFire: local.ambientLevels.fire || 0,
          ambientOcean: local.ambientLevels.ocean || 0,
          ambientBrown: local.ambientLevels.brown || 0,
          ambientCafe: local.ambientLevels.cafe || 0,
        }, false);
        return;
      }
      if (active) ensureWebAudio();
      if (!ctx || !masterGain) return;
      if (active && ctx.state === "suspended") ctx.resume().catch(() => {});
      const now = ctx.currentTime;
      masterGain.gain.setTargetAtTime(active ? local.ambientMaster * 0.85 : 0, now, 0.1);
      for (const [k, g] of Object.entries(nodes)) g.gain.setTargetAtTime(Number(local.ambientLevels[k] || 0), now, 0.08);
    }

    function setPodcastPaused(p) { if (podcastPaused !== p) { podcastPaused = p; sync(); } }

    function setSleepTimer(minutes) {
      if (sleepTimerId) { clearInterval(sleepTimerId); sleepTimerId = null; }
      local.sleepMinutes = minutes; saveLocalPrefs();
      if (minutes <= 0) { sleepEndAt = 0; return; }
      sleepEndAt = Date.now() + minutes * 60000;
      sleepTimerId = setInterval(() => {
        const rem = sleepEndAt - Date.now();
        if (rem <= 0) {
          clearInterval(sleepTimerId); sleepTimerId = null; sleepEndAt = 0;
          local.ambientEnabled = false; local.sleepMinutes = 0; saveLocalPrefs(); sync();
          try { if (Spicetify?.Player?.isPlaying?.()) Spicetify.Player.pause(); } catch {}
          safeRenderPanel();
        }
      }, 1000);
    }

    function remainingText() {
      if (!sleepEndAt) return "";
      const s = Math.max(0, Math.ceil((sleepEndAt - Date.now()) / 1000));
      return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    }

    return { sync, setPodcastPaused, setSleepTimer, remainingText };
  })();

  // =========================================================================
  // FIXED LOSSLESS AUTO-DETECTION + SOULSEEK DOWNLOADER & BATCH QUEUE
  // =========================================================================
  const losslessMgr = (() => {
    let lastUri = "", lastProgressMs = 0, matchedFile = "";
    let songChangeTimer = null, seekTimer = null, retryTimer = null, watchTimer = null;
    let lastFilesRefresh = 0, lastSlskJobState = "idle";
    let attemptCount = 0, waitingForPlay = false;

    function rawKey(s) {
      return String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
        .toLowerCase().replace(/[^a-z0-9]+/g, "");
    }

    // Never eats across the "Artist - Title" separator (uses [^-]* on trailing suffix only!)
    function cleanTitleKey(s) {
      return String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
        .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
        .replace(/\s+-\s+[^-]*\b(remaster|remastered|version|edit|mix|single|radio|deluxe|bonus|explicit|acoustic|live|mono|stereo)\b[^-]*$/i, " ")
        .toLowerCase().replace(/[^a-z0-9]+/g, "");
    }

    function titleWords(s) {
      return String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
        .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
        .replace(/\s+-\s+[^-]*\b(remaster|remastered|version|edit|mix|single|radio|deluxe|bonus|explicit)\b[^-]*$/i, " ")
        .toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
    }

    function findLocalMatch(track) {
      if (!track || !track.rawTitle || track.isEpisode || !state.losslessFiles.length) return "";
      const tClean = cleanTitleKey(track.rawTitle);
      const tRaw = rawKey(track.rawTitle);
      const tWords = titleWords(track.rawTitle);
      const aKey = rawKey((track.artist || "").split(",")[0] || "");
      if (!tClean && !tRaw) return "";

      let bestName = "", bestScore = -1;
      for (const f of state.losslessFiles) {
        const base = f.name.replace(/\.(flac|wav)$/i, "");
        const sepIdx = base.indexOf(" - ");
        const fArtistRaw = sepIdx > 0 ? base.slice(0, sepIdx) : "";
        const fTitleRaw = sepIdx > 0 ? base.slice(sepIdx + 3) : base;

        const fTitleClean = cleanTitleKey(fTitleRaw);
        const fTitleRawK = rawKey(fTitleRaw);
        const fAllRaw = rawKey(base);
        const fArtistK = rawKey(fArtistRaw || base);

        let sc = 0;
        if (tClean && fTitleClean && fTitleClean === tClean) {
          sc = 32;
        } else if (tRaw.length >= 3 && (fTitleRawK.includes(tRaw) || fAllRaw.includes(tRaw))) {
          sc = 26;
        } else if (tClean.length >= 3 && (fTitleClean.includes(tClean) || fTitleRawK.includes(tClean))) {
          sc = 22;
        } else if (fTitleClean.length >= 4 && tClean.includes(fTitleClean)) {
          sc = 18;
        } else if (tWords.length >= 2) {
          const fw = new Set(titleWords(fTitleRaw));
          const hits = tWords.filter((w) => fw.has(w)).length;
          if (hits / tWords.length >= 0.75) sc = 14;
        }
        if (sc === 0) continue;

        if (aKey.length >= 2 && (fArtistK.includes(aKey) || aKey.includes(fArtistK) || fAllRaw.includes(aKey))) {
          sc += 18;
        }
        if (track.durationSec > 0 && f.durationSec > 0) {
          const diff = Math.abs(f.durationSec - track.durationSec);
          if (diff <= 4) sc += 14;
          else if (diff <= 12) sc += 6;
          else if (diff > 30) continue;
        }
        if (f.name.toLowerCase().endsWith(".flac")) sc += 2;
        if (sc > bestScore) { bestScore = sc; bestName = f.name; }
      }
      return bestName;
    }

    async function refreshFiles() {
      try {
        const res = await fetch(`${API}/api/lossless/files`, { cache: "no-store" });
        if (!res.ok) return;
        const d = await res.json();
        const files = Array.isArray(d.files) ? d.files : [];
        delete d.files;
        state.lossless = { ...state.lossless, ...d };
        state.losslessFiles = files;
        lastFilesRefresh = Date.now();
      } catch {}
    }

    async function fetchSlsk() {
      try {
        const res = await fetch(`${SLSK_API}/slsk/status`, { cache: "no-store" });
        if (!res.ok) throw new Error();
        const d = await res.json();
        const prev = lastSlskJobState;
        state.slsk = {
          available: true, configured: Boolean(d.configured), username: d.username || "",
          job: d.job || state.slsk.job, queue: d.queue || state.slsk.queue,
        };
        lastSlskJobState = state.slsk.job?.state || "idle";
        if (prev !== "done" && lastSlskJobState === "done") {
          await refreshFiles();
          Spicetify.showNotification?.(`Taurus Lossless: ${state.slsk.job.file} ready`);
          setTimeout(() => fetchState(true), 1800);
          setTimeout(() => fetchState(true), 4200);
        }
      } catch {
        state.slsk.available = false;
      }
    }

    async function attachFile(filename, hintSec) {
      if (!filename || !state.connected) return;
      try {
        const res = await fetch(`${API}/api/lossless/attach`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ file: filename, hintSec: typeof hintSec === "number" ? hintSec : -1 }),
        });
        if (res.ok) {
          state.lossless = { ...state.lossless, ...(await res.json()) };
          syncButton(); updateLivePanelIndicators();
          setTimeout(() => fetchState(true), 1800);
          setTimeout(() => fetchState(true), 4000);
        }
      } catch {}
    }

    async function stop() {
      if (!state.connected) return;
      try {
        const res = await fetch(`${API}/api/lossless/stop`, { method: "POST" });
        if (res.ok) { state.lossless = { ...state.lossless, ...(await res.json()) }; syncButton(); updateLivePanelIndicators(); }
      } catch {}
    }

    async function deleteFile(filename) {
      try {
        const res = await fetch(`${API}/api/lossless/delete`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file: filename }),
        });
        if (res.ok) {
          const d = await res.json();
          state.losslessFiles = Array.isArray(d.files) ? d.files : [];
          delete d.files;
          state.lossless = { ...state.lossless, ...d };
          syncButton(); safeRenderPanel();
        }
      } catch {}
    }

    async function saveAccount(username, password) {
      slskBusy = true; slskFeedback = "Verifying Soulseek login..."; renderPanel();
      try {
        const res = await fetch(`${SLSK_API}/slsk/account`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password }),
        });
        const d = await res.json();
        if (res.ok && d.ok) {
          slskUserDraft = ""; slskPassDraft = "";
          slskFeedback = `Connected as ${d.username} (DPAPI encrypted)`;
          await fetchSlsk();
        } else { slskFeedback = d.error || "Login failed."; }
      } catch { slskFeedback = "Soulseek helper (127.0.0.1:49733) not responding."; }
      finally { slskBusy = false; renderPanel(); }
    }

    async function logoutAccount() {
      try { await fetch(`${SLSK_API}/slsk/logout`, { method: "POST" }); slskFeedback = "Signed out."; await fetchSlsk(); renderPanel(); } catch {}
    }

    async function downloadCurrentTrack() {
      const tr = getCurrentTrack();
      if (!tr || !tr.rawTitle || tr.isEpisode) { Spicetify.showNotification?.("Play a song first to download FLAC", true); return; }
      try {
        const res = await fetch(`${SLSK_API}/slsk/download`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: tr.rawTitle, artist: tr.artist, durationSec: tr.durationSec, hintSec: tr.positionSec, autoAttach: true }),
        });
        const d = await res.json();
        slskFeedback = res.ok ? "" : (d.error || "Download failed to start.");
        await fetchSlsk(); renderPanel();
      } catch { slskFeedback = "Soulseek helper unavailable."; renderPanel(); }
    }

    async function enqueueCurrentContext() {
      const tracks = await playlistTools.getActivePlaylistTracks();
      if (!tracks.length) { Spicetify.showNotification?.("Open a playlist or queue first", true); return; }
      try {
        const res = await fetch(`${SLSK_API}/slsk/queue`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tracks, maxGb: local.slskMaxGb || 0 }),
        });
        const d = await res.json();
        Spicetify.showNotification?.(d.message || d.error || "Queue updated");
        await fetchSlsk(); renderPanel();
      } catch { Spicetify.showNotification?.("Soulseek helper unavailable", true); }
    }

    async function queueAction(act) {
      try { await fetch(`${SLSK_API}/slsk/queue/${act}`, { method: "POST" }); await fetchSlsk(); renderPanel(); } catch {}
    }

    async function cancelDownload() {
      try { await fetch(`${SLSK_API}/slsk/cancel`, { method: "POST" }); await fetchSlsk(); renderPanel(); } catch {}
    }

    // FIXED: debounced post-track-switch detection + clean stop + pause/resume awareness + auto-retry!
    async function tryAutoAttachCurrent(targetUri) {
      const tr = getCurrentTrack();
      if (!tr || tr.uri !== targetUri || tr.isEpisode || !state.connected || !local.autoLossless) return;
      if (!tr.isPlaying) {
        waitingForPlay = true;
        return;
      }
      waitingForPlay = false;

      if (!state.losslessFiles.length || (Date.now() - lastFilesRefresh) > 6000) {
        await refreshFiles();
      }
      const hit = findLocalMatch(tr);
      matchedFile = hit;
      if (!hit) return;

      // Avoid double-attaching if already playing or capturing this exact file
      if (state.lossless.file === hit && (state.lossless.active || state.lossless.state === "capturing" || state.lossless.state === "matching")) {
        return;
      }

      attemptCount++;
      await attachFile(hit, tr.positionSec);

      // Single safety retry if Spotify's audio buffer hadn't finished switching during the first 3s capture
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      if (attemptCount < 2) {
        retryTimer = setTimeout(async () => {
          retryTimer = null;
          const cur = getCurrentTrack();
          if (!cur || cur.uri !== targetUri || !cur.isPlaying || !local.autoLossless) return;
          await fetchState(false);
          const st = state.lossless.state;
          if (!state.lossless.active && st !== "capturing" && st !== "matching") {
            attemptCount++;
            attachFile(hit, cur.positionSec);
          }
        }, 4600);
      }
    }

    function onSongChange() {
      if (songChangeTimer) { clearTimeout(songChangeTimer); songChangeTimer = null; }
      if (seekTimer) { clearTimeout(seekTimer); seekTimer = null; }
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      matchedFile = "";
      attemptCount = 0;
      waitingForPlay = false;

      const immediateTr = getCurrentTrack();
      lastUri = immediateTr?.uri || "";
      lastProgressMs = immediateTr?.positionMs || 0;

      // Stop any previous track's lossless stream/capture/no_match state immediately
      const stopPromise = (state.connected && (state.lossless.active || state.lossless.state !== "idle"))
        ? stop()
        : Promise.resolve();

      songChangeTimer = setTimeout(async () => {
        songChangeTimer = null;
        await stopPromise;
        const tr = getCurrentTrack();
        lastUri = tr?.uri || "";
        lastProgressMs = tr?.positionMs || 0;
        if (tr?.uri) await tryAutoAttachCurrent(tr.uri);
      }, 650);
    }

    function ensureWatcher() {
      if (watchTimer) return;
      watchTimer = setInterval(() => {
        if (!state.connected || !local.autoLossless) return;
        const tr = getCurrentTrack();
        if (!tr || tr.isEpisode || !tr.uri) return;
        if (tr.uri !== lastUri) {
          onSongChange();
          return;
        }
        if (waitingForPlay && tr.isPlaying) {
          tryAutoAttachCurrent(tr.uri);
        }
      }, 1200);
    }

    function onProgress(posMs) {
      const tr = getCurrentTrack();
      const uri = tr?.uri || "";
      if (uri && uri === lastUri && matchedFile && local.autoLossless && state.connected) {
        if (Math.abs(posMs - lastProgressMs) > 2800) {
          if (seekTimer) clearTimeout(seekTimer);
          const hint = posMs / 1000;
          seekTimer = setTimeout(() => { seekTimer = null; if (matchedFile && local.autoLossless) attachFile(matchedFile, hint); }, 550);
        }
      }
      lastProgressMs = posMs;
    }

    return {
      refreshFiles, fetchSlsk, attachFile, stop, deleteFile,
      saveAccount, logoutAccount, downloadCurrentTrack, enqueueCurrentContext,
      queueAction, cancelDownload, onSongChange, onProgress, ensureWatcher,
    };
  })();

  // =========================================================================
  // FIXED AUTOMIX DJ (100ms timer + transient /api/automix + Test AutoMix button)
  // + A-B Loop, Bookmarks, Stop After Track, Trim Silence, Blocklist, True Shuffle
  // =========================================================================
  const djTools = (() => {
    let loopA = null, loopB = null;
    let automixTimer = null;
    let amPhase = "idle"; // idle | outro | intro | test_outro | test_intro
    let amStatus = "Idle";
    let amTriggeredUri = "";
    let amIntroStartMs = 0;
    let amTestStartMs = 0;
    let lastSilenceSkipAt = 0;

    function pushAutoMix(filter, gain) {
      if (!state.connected) return;
      fetch(`${API}/api/automix`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filter, gain }),
      }).catch(() => {});
    }

    function resetAutoMixDsp() {
      amPhase = "idle";
      amStatus = local.autoMixEnabled ? "Armed (waiting for track end)" : "Off";
      pushAutoMix(0.0, 1.0);
    }

    function automixTick() {
      const tr = getCurrentTrack();
      if (!tr || !tr.isPlaying) return;

      // Test AutoMix Demo (runs a live 5-second transition immediately!)
      if (amPhase === "test_outro") {
        const el = (Date.now() - amTestStartMs) / 1000;
        const frac = Math.min(1.0, el / 2.6);
        const flt = Number((frac * 0.82).toFixed(2));
        const g = Number((1.0 - frac * 0.52).toFixed(2));
        pushAutoMix(flt, g);
        amStatus = `Testing Outro HPF (${Math.round(frac * 100)}%)...`;
        if (el >= 2.6) {
          amPhase = "test_intro";
          amIntroStartMs = Date.now();
          amStatus = "Switching track -> Intro LPF sweep...";
          try { Spicetify.Player.next(); } catch {}
        }
        return;
      }

      if (amPhase === "test_intro" || amPhase === "intro") {
        const el = (Date.now() - amIntroStartMs) / 1000;
        const frac = Math.min(1.0, el / 2.4);
        const flt = Number((-0.52 * (1.0 - frac)).toFixed(2));
        const g = Number((0.52 + 0.48 * frac).toFixed(2));
        pushAutoMix(flt, g);
        amStatus = `Intro LPF drop-in (${Math.round(frac * 100)}%)`;
        if (frac >= 1.0) {
          resetAutoMixDsp();
          if (isOpen && activeTab === "dj") updateLivePanelIndicators();
        }
        return;
      }

      if (!local.autoMixEnabled || tr.isEpisode || tr.durationMs < 20000) return;
      const posMs = Spicetify.Player?.getProgress?.() || 0;
      const remSec = (tr.durationMs - posMs) / 1000;
      const win = Math.max(3, Math.min(12, local.autoMixSec || 6));

      if (remSec <= win && remSec > 0.2) {
        amPhase = "outro";
        const frac = Math.max(0, Math.min(1, 1 - remSec / win));
        pushAutoMix(Number((frac * 0.82).toFixed(2)), Number((1.0 - frac * 0.50).toFixed(2)));
        amStatus = `Outro HPF sweep (${remSec.toFixed(1)}s left)`;
        if (remSec <= 1.0 && amTriggeredUri !== tr.uri) {
          amTriggeredUri = tr.uri;
          amPhase = "intro";
          amIntroStartMs = Date.now();
          try { Spicetify.Player.next(); } catch {}
        }
      } else if (amPhase === "outro") {
        resetAutoMixDsp();
      }
    }

    function ensureAutoMixLoop() {
      const want = local.autoMixEnabled || amPhase !== "idle";
      if (want && !automixTimer) automixTimer = setInterval(automixTick, 100);
      else if (!want && automixTimer) { clearInterval(automixTimer); automixTimer = null; pushAutoMix(0, 1); }
    }

    function testAutoMixNow() {
      if (!state.connected) {
        Spicetify.showNotification?.("Install version.dll for real-time WASAPI AutoMix filter", true);
        return;
      }
      const tr = getCurrentTrack();
      if (!tr || !tr.isPlaying) {
        Spicetify.showNotification?.("Play a song first to test AutoMix DJ", true);
        return;
      }
      amPhase = "test_outro";
      amTestStartMs = Date.now();
      amStatus = "Testing AutoMix transition...";
      ensureAutoMixLoop();
      Spicetify.showNotification?.("AutoMix Test: HPF outro sweep -> next track -> LPF intro drop!");
      updateLivePanelIndicators();
    }

    function checkBlocklist(tr) {
      if (!tr || tr.isEpisode) return false;
      const aLow = (tr.artist || "").toLowerCase();
      const tLow = (tr.rawTitle || "").toLowerCase();
      for (const ba of local.blockedArtists || []) {
        if (ba && aLow.includes(ba.toLowerCase())) {
          Spicetify.showNotification?.(`Taurus Block: skipped artist "${ba}"`);
          Spicetify.Player.next(); return true;
        }
      }
      for (const kw of local.blockedKeywords || []) {
        if (kw && tLow.includes(kw.toLowerCase())) {
          Spicetify.showNotification?.(`Taurus Block: skipped keyword "${kw}"`);
          Spicetify.Player.next(); return true;
        }
      }
      return false;
    }

    function onSongChange() {
      loopA = null; loopB = null;
      amTriggeredUri = "";
      if (amPhase !== "intro" && amPhase !== "test_intro") resetAutoMixDsp();
      ensureAutoMixLoop();
      if (local.stopAfterTrack) {
        local.stopAfterTrack = false; saveLocalPrefs();
        setTimeout(() => { try { Spicetify.Player.pause(); } catch {} }, 120);
        Spicetify.showNotification?.("Taurus: paused after previous track");
        safeRenderPanel();
        return;
      }
      const tr = getCurrentTrack();
      if (tr) checkBlocklist(tr);
    }

    function onProgress(posMs) {
      const tr = getCurrentTrack();
      if (!tr || !tr.isPlaying) return;
      if (loopA !== null && loopB !== null && loopB > loopA + 500 && posMs >= loopB) {
        try { Spicetify.Player.seek(loopA); } catch {}
        return;
      }
      if (state.connected && state.config.trimSilenceEnabled && tr.durationMs > 20000) {
        const sil = state.meters.silenceSec || 0;
        const posSec = posMs / 1000;
        const remSec = (tr.durationMs - posMs) / 1000;
        if (sil >= (state.config.trimSilenceSec || 3.0) && (Date.now() - lastSilenceSkipAt) > 6000 && remSec < 45 && posSec > 15) {
          lastSilenceSkipAt = Date.now();
          Spicetify.showNotification?.(`Trim Silence: skipping dead air (${sil.toFixed(1)}s)`);
          try { Spicetify.Player.next(); } catch {}
        }
      }
    }

    async function trueShuffleQueue() {
      try {
        const q = Spicetify.Queue?.nextTracks || [];
        const uris = q.map((x) => x?.contextTrack?.uri).filter((u) => u && u.startsWith("spotify:track:"));
        if (uris.length < 2) { Spicetify.showNotification?.("Need at least 2 tracks in queue", true); return; }
        for (let i = uris.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [uris[i], uris[j]] = [uris[j], uris[i]];
        }
        if (Spicetify.Platform?.PlayerAPI?.clearQueue) await Spicetify.Platform.PlayerAPI.clearQueue();
        await Spicetify.addToQueue(uris.slice(0, 60).map((uri) => ({ uri })));
        Spicetify.showNotification?.(`True Shuffle: ${Math.min(60, uris.length)} tracks shuffled (Fisher-Yates)`);
      } catch { Spicetify.showNotification?.("Could not reshuffle queue here", true); }
    }

    async function startSmartRadio() {
      const tr = getCurrentTrack();
      if (!tr || !tr.uri.startsWith("spotify:track:")) { Spicetify.showNotification?.("Play a song to start Smart Radio", true); return; }
      const id = tr.uri.split(":")[2];
      try {
        const resp = await Spicetify.CosmosAsync.get(`https://api.spotify.com/v1/recommendations?seed_tracks=${id}&limit=30`);
        const todayCutoff = Date.now() - 18 * 3600 * 1000;
        const recentUris = new Set(playStats.loadLog().filter((e) => e.ts > todayCutoff).map((e) => e.uri));
        const blockedA = (local.blockedArtists || []).map((x) => x.toLowerCase());
        const blockedK = (local.blockedKeywords || []).map((x) => x.toLowerCase());
        const picked = (resp?.tracks || []).filter((t) => {
          if (!t?.uri || recentUris.has(t.uri)) return false;
          const a = (t.artists || []).map((x) => x.name).join(" ").toLowerCase();
          const nm = (t.name || "").toLowerCase();
          return !blockedA.some((b) => b && a.includes(b)) && !blockedK.some((k) => k && nm.includes(k));
        });
        if (!picked.length) { Spicetify.showNotification?.("No fresh recommendations found", true); return; }
        await Spicetify.addToQueue(picked.slice(0, 20).map((t) => ({ uri: t.uri })));
        Spicetify.showNotification?.(`Smart Radio: added ${Math.min(20, picked.length)} fresh tracks`);
      } catch { Spicetify.showNotification?.("Recommendations API unavailable in this session", true); }
    }

    return {
      onSongChange, onProgress, trueShuffleQueue, startSmartRadio,
      ensureAutoMixLoop, testAutoMixNow, resetAutoMixDsp,
      getAutoMixStatus: () => amStatus,
      setA: () => { loopA = Math.round(Spicetify.Player?.getProgress?.() || 0); safeRenderPanel(); },
      setB: () => { loopB = Math.round(Spicetify.Player?.getProgress?.() || 0); safeRenderPanel(); },
      clearLoop: () => { loopA = null; loopB = null; safeRenderPanel(); },
      getLoop: () => ({ a: loopA, b: loopB }),
    };
  })();

  // =========================================================================
  // LISTENING STATS & 10,000-TRACK LOCAL PLAY LOG
  // =========================================================================
  const playStats = (() => {
    let loggedUri = "", startMs = 0, playTimer = null;

    function loadLog() {
      try { const a = JSON.parse(localStorage.getItem(PLAYLOG_KEY) || "[]"); return Array.isArray(a) ? a : []; }
      catch { return []; }
    }

    function saveEntry(entry) {
      const arr = loadLog();
      arr.push(entry);
      if (arr.length > 10000) arr.splice(0, arr.length - 10000);
      try { localStorage.setItem(PLAYLOG_KEY, JSON.stringify(arr)); } catch {}
      if (state.connected) {
        fetch(`${API}/api/playlog`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(entry) }).catch(() => {});
      }
    }

    function onSongChange() {
      if (playTimer) { clearTimeout(playTimer); playTimer = null; }
      const tr = getCurrentTrack();
      if (!tr || !tr.rawTitle || tr.isEpisode) return;
      const uri = tr.uri;
      if (uri === loggedUri && Date.now() - startMs < 20000) return;
      startMs = Date.now();
      playTimer = setTimeout(() => {
        const cur = getCurrentTrack();
        if (!cur || cur.uri !== uri) return;
        loggedUri = uri;
        saveEntry({ ts: Date.now(), uri: cur.uri, title: cur.rawTitle, artist: cur.artist, durSec: cur.durationSec || 180, lossless: Boolean(state.lossless.active) });
      }, 25000);
    }

    function computeSummary() {
      const log = loadLog();
      let totalSec = 0;
      const byTrack = new Map(), byArtist = new Map();
      const hours = new Array(24).fill(0);
      for (const e of log) {
        totalSec += Number(e.durSec || 180);
        const tk = `${e.artist} — ${e.title}`;
        byTrack.set(tk, (byTrack.get(tk) || 0) + 1);
        const ar = (e.artist || "Unknown").split(",")[0].trim();
        byArtist.set(ar, (byArtist.get(ar) || 0) + 1);
        if (e.ts) hours[new Date(e.ts).getHours()]++;
      }
      let peakHour = 0;
      for (let h = 1; h < 24; h++) if (hours[h] > hours[peakHour]) peakHour = h;
      return {
        totalPlays: log.length, totalMins: Math.round(totalSec / 60),
        topTracks: [...byTrack.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8),
        topArtists: [...byArtist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8),
        peakHour, recent: log.slice(-40).reverse(),
      };
    }

    return { loadLog, onSongChange, computeSummary };
  })();

  // =========================================================================
  // PLAYLIST DEDUPLICATOR & JSON / CSV / M3U BACKUP
  // =========================================================================
  const playlistTools = (() => {
    function activePlaylistUri() {
      const path = Spicetify.Platform?.History?.location?.pathname || "";
      const m = path.match(/\/playlist\/([A-Za-z0-9]{22})/);
      return m ? `spotify:playlist:${m[1]}` : null;
    }

    async function getActivePlaylistTracks() {
      const plUri = activePlaylistUri();
      if (plUri && Spicetify.Platform?.PlaylistAPI?.getContents) {
        try {
          const res = await Spicetify.Platform.PlaylistAPI.getContents(plUri, { limit: 500, offset: 0 });
          return (res?.items || []).map((it) => ({
            uri: it.uri, uid: it.uid, title: it.name || "",
            artist: (it.artists || []).map((a) => a.name).join(", "),
            durationSec: Math.round((it.duration?.milliseconds || 0) / 1000),
          })).filter((x) => x.uri && x.title);
        } catch {}
      }
      const q = Spicetify.Queue?.nextTracks || [];
      return q.map((x) => ({
        uri: x?.contextTrack?.uri || "", uid: "",
        title: x?.contextTrack?.metadata?.title || "",
        artist: x?.contextTrack?.metadata?.artist_name || "",
        durationSec: Math.round(Number(x?.contextTrack?.metadata?.duration || 0) / 1000),
      })).filter((x) => x.uri && x.title);
    }

    async function removeDuplicates() {
      const plUri = activePlaylistUri();
      if (!plUri) { Spicetify.showNotification?.("Open one of your playlists first", true); return; }
      const items = await getActivePlaylistTracks();
      const seen = new Set(), dups = [];
      for (const it of items) {
        const key = `${it.artist.toLowerCase()}::${it.title.toLowerCase()}`;
        if (seen.has(it.uri) || seen.has(key)) dups.push({ uri: it.uri, uid: it.uid });
        else { seen.add(it.uri); seen.add(key); }
      }
      if (!dups.length) { Spicetify.showNotification?.("No duplicate tracks in this playlist"); return; }
      try {
        await Spicetify.Platform.PlaylistAPI.remove(plUri, dups);
        Spicetify.showNotification?.(`Removed ${dups.length} duplicates`);
      } catch { Spicetify.showNotification?.("No edit permission for this playlist", true); }
    }

    async function exportPlaylist(format) {
      const items = await getActivePlaylistTracks();
      if (!items.length) { Spicetify.showNotification?.("Open a playlist first to export", true); return; }
      let content = "", mime = "text/plain";
      if (format === "json") { content = JSON.stringify(items, null, 2); mime = "application/json"; }
      else if (format === "csv") {
        const esc = (s) => `"${String(s || "").replace(/"/g, '""')}"`;
        content = "Artist,Title,DurationSec,URI\n" + items.map((i) => `${esc(i.artist)},${esc(i.title)},${i.durationSec},${esc(i.uri)}`).join("\n");
        mime = "text/csv";
      } else {
        content = "#EXTM3U\n" + items.map((i) => `#EXTINF:${i.durationSec},${i.artist} - ${i.title}\n${i.uri}`).join("\n");
      }
      const blob = new Blob([content], { type: mime });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `spotify-playlist-${new Date().toISOString().slice(0, 10)}.${format}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      Spicetify.showNotification?.(`Exported ${items.length} tracks as .${format.toUpperCase()}`);
    }

    return { activePlaylistUri, getActivePlaylistTracks, removeDuplicates, exportPlaylist };
  })();

  // =========================================================================
  // TRACK / WEB JAM / MINI-HUD / DISCORD RPC / OBS BRIDGE
  // =========================================================================
  const webJamBridge = (() => {
    let stateTimer = null, cmdTimer = null;

    async function pushTrackState() {
      if (!state.connected || !window.Spicetify?.Player) return;
      const needPush = state.config.webJamEnabled || state.config.lanStreamEnabled ||
        state.config.miniHudEnabled || state.config.osdToastEnabled || state.config.discordRpcEnabled;
      if (!needPush) return;
      try {
        const tr = getCurrentTrack();
        if (!tr) return;
        const ll = state.lossless;
        const qBadge = ll.active ? `LOSSLESS ${ll.fileBitDepth || 16}b/${Math.round((ll.fileSampleRate || 44100) / 1000)}k` : "";
        const dspBadge = activeFeatureNames().filter((x) => x !== "Lossless").slice(0, 3).join(" · ");
        const payload = {
          title: tr.title || "Spotify", artist: tr.artist, album: tr.album,
          cover: state.motion.hdCover || tr.cover,
          motionStripUrl: local.animatedArtwork ? (state.motion.hudStripUrl || "") : "",
          isPlaying: tr.isPlaying, positionMs: tr.positionMs, durationMs: tr.durationMs,
          volume: typeof Spicetify.Player.getVolume === "function" ? Spicetify.Player.getVolume() : 1,
          lyric: lyricsEngine.currentLine() || "",
          qualityBadge: qBadge, dspBadge,
        };
        await fetch(`${API}/api/track`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
        });
      } catch {}
    }

    function normalizeTrackUri(raw) {
      if (!raw || typeof raw !== "string") return null;
      const s = raw.trim();
      if (s.startsWith("spotify:track:")) return s.split("?")[0];
      const m = s.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]{22})/);
      return m ? `spotify:track:${m[1]}` : null;
    }

    async function pollCommands() {
      if (!state.connected || !window.Spicetify?.Player) return;
      if (!state.config.webJamEnabled && !state.config.miniHudEnabled) return;
      try {
        const res = await fetch(`${API}/api/jam/commands`, { cache: "no-store" });
        if (!res.ok) return;
        const d = await res.json();
        for (const cmd of d.commands || []) {
          if (cmd.action === "toggle") Spicetify.Player.togglePlay();
          else if (cmd.action === "next") Spicetify.Player.next();
          else if (cmd.action === "prev") Spicetify.Player.back();
          else if (cmd.action === "seek" && typeof cmd.positionMs === "number") Spicetify.Player.seek(cmd.positionMs);
          else if (cmd.action === "volume" && typeof cmd.volume === "number") Spicetify.Player.setVolume(Math.max(0, Math.min(1, cmd.volume)));
          else if (cmd.action === "queue" && cmd.uri) {
            const uri = normalizeTrackUri(cmd.uri);
            if (uri && Spicetify.addToQueue) {
              await Spicetify.addToQueue([{ uri }]);
              Spicetify.showNotification?.("Web Jam: track added to queue");
            }
          }
        }
      } catch {}
    }

    function sync() {
      const needState = state.connected && (state.config.webJamEnabled || state.config.lanStreamEnabled ||
        state.config.miniHudEnabled || state.config.osdToastEnabled || state.config.discordRpcEnabled);
      const needCmd = state.connected && (state.config.webJamEnabled || state.config.miniHudEnabled);
      if (needState && !stateTimer) { pushTrackState(); stateTimer = setInterval(pushTrackState, 900); }
      else if (!needState && stateTimer) { clearInterval(stateTimer); stateTimer = null; }
      if (needCmd && !cmdTimer) { cmdTimer = setInterval(pollCommands, 350); }
      else if (!needCmd && cmdTimer) { clearInterval(cmdTimer); cmdTimer = null; }
    }

    return { sync, pushTrackState };
  })();

  // --- 03_lyrics_visuals.js ---
  // =========================================================================
  // ANIMATED ARTWORK & ANIMATED WALLPAPER ENGINE (Apple Music + Spotify Canvas -> VP8 WebM for CEF)
  // Zero fake shaking on static covers — ONLY plays real animated artwork videos!
  // + RGB Dominant Color Extractor
  // =========================================================================
  const coverEngine = (() => {
    const motionCache = new Map();
    const hdCache = new Map();
    let dominantRgb = [30, 215, 96];
    let lastMotionKey = "";
    let activeTrackCoverSuffix = "";
    let activeSquareVideo = "";
    let activeTallVideo = "";
    let activeHudStripUrl = "";
    let activeHdCover = "";
    let activeSource = "";
    let bgWrapEl = null;
    let bgStyleInjected = false;
    let coverObserver = null;
    let coverObsTimer = null;

    // Spotify Desktop's open-source CEF (libcef.dll) has VpxVideoDecoder (VP8/VP9) & Dav1d (AV1)
    // but NO H.264 decoder (proprietary_codecs=false). Detect once so we route MP4 -> local VP8 WebM!
    const CAN_PLAY_H264 = (() => {
      try {
        const v = document.createElement("video");
        return Boolean(v.canPlayType('video/mp4; codecs="avc1.42E01E"') || v.canPlayType('video/mp4; codecs="avc1.64001F"'));
      } catch {
        return false;
      }
    })();

    function toPlayableVideoUrl(mp4Url, webmUrl, size = 1080) {
      if (webmUrl) return webmUrl;
      if (!mp4Url) return "";
      if (!CAN_PLAY_H264) {
        return `${SLSK_API}/artwork/video?url=${encodeURIComponent(mp4Url)}&size=${size}`;
      }
      return mp4Url;
    }

    function extractSpotifyImgSuffix(url) {
      const m = String(url || "").match(/\/image\/(?:ab67616d0000[0-9a-f]{4})?([0-9a-f]{20,40})/i);
      if (m) return m[1].slice(-20).toLowerCase();
      return "";
    }

    function ensureMotionCss() {
      if (bgStyleInjected) return;
      bgStyleInjected = true;
      const st = document.createElement("style");
      st.id = "taurus-motion-style";
      st.textContent = `
        .taurus-motion-cover-vid {
          position: absolute !important;
          inset: 0 !important;
          width: 100% !important;
          height: 100% !important;
          object-fit: cover !important;
          border-radius: inherit !important;
          pointer-events: none !important;
          z-index: 10 !important;
          transform: translateZ(2px) !important;
          opacity: 0;
          transition: opacity 260ms ease;
        }
        .taurus-motion-cover-vid.ready { opacity: 1 !important; }
        .taurus-cinema-bg-vid {
          position: absolute !important;
          inset: 0 !important;
          width: 100% !important;
          height: 100% !important;
          object-fit: cover !important;
          transform: scale(1.16) !important;
          filter: blur(32px) saturate(165%) brightness(0.45) !important;
          pointer-events: none !important;
          z-index: 0 !important;
          opacity: 0;
          transition: opacity 500ms ease;
        }
        .taurus-cinema-bg-vid.ready { opacity: 0.96 !important; }
      `;
      document.head.appendChild(st);
    }

    function shouldShowAnimatedBackdrop() {
      return Boolean(
        local.animatedWallpaper &&
        (activeTallVideo || activeSquareVideo) &&
        local.themePreset !== "amoled" &&
        local.themePreset !== "appleLight" &&
        local.themePreset !== "spotifyClean"
      );
    }

    function applyAnimatedBackdrop() {
      ensureMotionCss();
      const vidUrl = activeTallVideo || activeSquareVideo;
      if (!shouldShowAnimatedBackdrop() || !vidUrl) {
        if (bgWrapEl) {
          const v = bgWrapEl.querySelector("video");
          if (v) { try { v.pause(); v.removeAttribute("src"); v.load(); } catch {} }
          bgWrapEl.style.display = "none";
        }
        return;
      }

      if (!bgWrapEl || !document.body.contains(bgWrapEl)) {
        bgWrapEl = document.createElement("div");
        bgWrapEl.id = BG_VIDEO_ID;
        bgWrapEl.style.cssText =
          "position:fixed;inset:0;z-index:0;pointer-events:none;overflow:hidden;contain:strict;transition:opacity 400ms ease;";
        document.body.prepend(bgWrapEl);
      }

      bgWrapEl.style.display = "block";
      let vid = bgWrapEl.querySelector("video");
      const curSrc = vid?.dataset?.src || "";
      if (!vid || curSrc !== vidUrl) {
        bgWrapEl.innerHTML = "";
        vid = document.createElement("video");
        vid.autoplay = true;
        vid.loop = true;
        vid.muted = true;
        vid.playsInline = true;
        vid.dataset.src = vidUrl;
        vid.style.cssText =
          "width:100%;height:100%;object-fit:cover;transform:scale(1.14);filter:blur(24px) saturate(165%) brightness(0.46);opacity:0;transition:opacity 550ms ease;";
        vid.addEventListener("loadeddata", () => { vid.style.opacity = "0.96"; }, { once: true });
        vid.addEventListener("playing", () => { vid.style.opacity = "0.96"; }, { once: true });
        vid.addEventListener("error", () => {
          if (bgWrapEl) bgWrapEl.style.display = "none";
        }, { once: true });
        vid.src = vidUrl;
        bgWrapEl.appendChild(vid);
        vid.play().catch(() => {});
      } else if (!document.hidden && vid.paused) {
        vid.play().catch(() => {});
      }
    }

    function clearAppCoverVideos() {
      document.querySelectorAll(".taurus-motion-cover-vid, .taurus-cinema-bg-vid").forEach((el) => {
        try { el.pause(); el.removeAttribute("src"); el.load(); } catch {}
        el.remove();
      });
    }

    function applyCinemaBgVideo() {
      const bgVidUrl = activeTallVideo || activeSquareVideo;
      const bgHosts = new Set();
      document.querySelectorAll('.f5IimFOcWI6VZcJ1ilua, [style*="--cinema-mode-bg-color-from"] > div:first-child').forEach((el) => {
        if (el.offsetWidth >= 300 && el.offsetHeight >= 200) bgHosts.add(el);
      });

      if (!local.animatedWallpaper || !bgVidUrl || !bgHosts.size) {
        document.querySelectorAll(".taurus-cinema-bg-vid").forEach((v) => {
          try { v.pause(); v.removeAttribute("src"); v.load(); } catch {}
          v.remove();
        });
        return;
      }

      document.querySelectorAll(".taurus-cinema-bg-vid").forEach((v) => {
        if (!bgHosts.has(v.parentElement)) {
          try { v.pause(); v.removeAttribute("src"); v.load(); } catch {}
          v.remove();
        }
      });

      bgHosts.forEach((host) => {
        const cs = getComputedStyle(host);
        if (cs.overflow !== "hidden") host.style.overflow = "hidden";
        const existing = host.querySelector(":scope > .taurus-cinema-bg-vid");
        if (existing && existing.dataset.src === bgVidUrl) {
          if (!document.hidden && existing.paused) existing.play().catch(() => {});
          return;
        }
        if (existing) {
          try { existing.pause(); existing.removeAttribute("src"); existing.load(); } catch {}
          existing.remove();
        }
        const v = document.createElement("video");
        v.className = "taurus-cinema-bg-vid";
        v.autoplay = true;
        v.loop = true;
        v.muted = true;
        v.playsInline = true;
        v.dataset.src = bgVidUrl;
        v.addEventListener("loadeddata", () => v.classList.add("ready"), { once: true });
        v.addEventListener("playing", () => v.classList.add("ready"), { once: true });
        v.addEventListener("error", () => v.remove(), { once: true });
        v.src = bgVidUrl;
        host.appendChild(v);
        v.play().catch(() => {});
      });
    }

    function attachVideoToContainer(container, vidUrl) {
      if (!container) return;
      const existing = container.querySelector(":scope > .taurus-motion-cover-vid");
      if (existing && existing.dataset.src === vidUrl) {
        if (!document.hidden && existing.paused) existing.play().catch(() => {});
        return;
      }
      if (existing) {
        try { existing.pause(); existing.removeAttribute("src"); existing.load(); } catch {}
        existing.remove();
      }
      const cs = getComputedStyle(container);
      if (cs.position === "static") container.style.position = "relative";
      if (cs.overflow !== "hidden") container.style.overflow = "hidden";

      const v = document.createElement("video");
      v.className = "taurus-motion-cover-vid";
      v.autoplay = true;
      v.loop = true;
      v.muted = true;
      v.playsInline = true;
      v.dataset.src = vidUrl;
      v.addEventListener("loadeddata", () => v.classList.add("ready"), { once: true });
      v.addEventListener("playing", () => v.classList.add("ready"), { once: true });
      v.addEventListener("error", () => v.remove(), { once: true });
      v.src = vidUrl;
      container.appendChild(v);
      v.play().catch(() => {});
    }

    function applyAppCoverVideos() {
      ensureMotionCss();
      const squareUrl = activeSquareVideo || activeTallVideo;
      applyCinemaBgVideo();
      if (!local.animatedArtwork || !squareUrl) {
        document.querySelectorAll(".taurus-motion-cover-vid").forEach((el) => {
          try { el.pause(); el.removeAttribute("src"); el.load(); } catch {}
          el.remove();
        });
        return;
      }

      const targets = new Set();
      // 1. Playbar, Now Playing View, AND Spotify Native Fullscreen (Cinema Mode 3D artwork card!)
      const selectors = [
        '[data-testid="cover-art-container"]',
        '[data-testid="cover-art-slot"]',
        '[data-testid="cover-art-button"]',
        '[data-testid="CoverSlotCollapsed__container"]',
        '[data-testid="now-playing-widget-v2"] img',
        '.Root__now-playing-bar img[src*="scdn.co/image"]',
        '.main-nowPlayingWidget-coverArt .cover-art',
        '.main-coverSlotCollapsed-container',
        '.main-coverSlotExpanded-container',
        '.main-nowPlayingView-coverArtContainer',
        '.main-nowPlayingView-coverArt',
        '[data-testid="NPV_Panel_OpenDiv"] img[src*="scdn.co/image"]',
        // Spotify Native Fullscreen / Cinema Mode center 3D artwork card
        '[role="img"][aria-label$=" artwork"] img',
        '.jJ2WrAc0zo7qrUl1gywD .BGHUeQm5hyByuP4VnuHT',
        '.BGHUeQm5hyByuP4VnuHT',
        'img.p9vvoXq64iqrRhC3S2St',
        '[style*="--cinema-mode-bg-color-from"] img[alt$=" artwork"]',
      ];
      for (const sel of selectors) {
        document.querySelectorAll(sel).forEach((el) => {
          const box = el.tagName === "IMG" ? el.parentElement : el;
          if (!box || box.closest("#" + PANEL_ID) || box.closest("#" + FULLSCREEN_ID)) return;
          if (box.offsetWidth >= 32 && box.offsetHeight >= 32) targets.add(box);
        });
      }

      // 2. Hash-matched covers in Playbar, Right Sidebar (NPV), Native Fullscreen, and Album/Track Entity Header
      if (activeTrackCoverSuffix) {
        document.querySelectorAll('img[src*="scdn.co/image"]').forEach((img) => {
          if (img.closest("#" + PANEL_ID) || img.closest("#" + FULLSCREEN_ID)) return;
          if (img.closest('[data-testid="tracklist-row"], .main-trackList-trackListRow')) return;
          const suf = extractSpotifyImgSuffix(img.currentSrc || img.src);
          if (suf !== activeTrackCoverSuffix) return;
          const w = img.offsetWidth, h = img.offsetHeight;
          const inPlaybarOrNpv = Boolean(img.closest('.Root__now-playing-bar, footer, .Root__right-sidebar, aside'));
          const isBigHeader = w >= 120 && h >= 120;
          if ((inPlaybarOrNpv && w >= 32 && h >= 32) || isBigHeader) {
            if (img.parentElement) targets.add(img.parentElement);
          }
        });
      }

      // Clean up stale videos on containers no longer matching
      document.querySelectorAll(".taurus-motion-cover-vid").forEach((v) => {
        if (!targets.has(v.parentElement)) {
          try { v.pause(); v.removeAttribute("src"); v.load(); } catch {}
          v.remove();
        }
      });

      targets.forEach((box) => attachVideoToContainer(box, squareUrl));
    }

    function ensureCoverObserver() {
      if (coverObserver) return;
      const scheduleSync = (delay = 320) => {
        if (!local.animatedArtwork && !local.animatedWallpaper) return;
        if (!activeSquareVideo && !activeTallVideo) return;
        if (coverObsTimer) return;
        coverObsTimer = setTimeout(() => {
          coverObsTimer = null;
          applyAppCoverVideos();
        }, delay);
      };
      coverObserver = new MutationObserver(() => scheduleSync(350));
      coverObserver.observe(document.body, { childList: true, subtree: true });
      // Re-attach immediately when entering/exiting Spotify Native Fullscreen or Cinema Mode transitions
      document.addEventListener("fullscreenchange", () => {
        setTimeout(applyAppCoverVideos, 120);
        setTimeout(applyAppCoverVideos, 650);
      });
      window.addEventListener("resize", () => scheduleSync(250));
      setInterval(() => {
        if (!document.hidden && (activeSquareVideo || activeTallVideo) && (local.animatedArtwork || local.animatedWallpaper)) {
          applyAppCoverVideos();
        }
      }, 1200);
      document.addEventListener("visibilitychange", () => {
        document.querySelectorAll(".taurus-motion-cover-vid, .taurus-cinema-bg-vid, #" + BG_VIDEO_ID + " video").forEach((v) => {
          if (document.hidden) { try { v.pause(); } catch {} }
          else { v.play().catch(() => {}); }
        });
      });
    }

    async function getHdCover(track) {
      if (!track) return "";
      if (activeHdCover && lastMotionKey === `${track.artist}::${track.album || track.rawTitle}`) {
        return activeHdCover;
      }
      if (!local.hdCovers) return track.cover || "";
      const key = `${track.artist}::${track.rawTitle}`;
      if (hdCache.has(key)) return hdCache.get(key) || track.cover || "";
      let best = track.cover || "";
      try {
        const q = encodeURIComponent(`${(track.artist || "").split(",")[0]} ${track.rawTitle}`.trim());
        const res = await fetch(`https://itunes.apple.com/search?term=${q}&entity=song&limit=3`);
        if (res.ok) {
          const d = await res.json();
          const art = d?.results?.[0]?.artworkUrl100;
          if (art) best = art.replace(/100x100bb/i, "1400x1400bb");
        }
      } catch {}
      hdCache.set(key, best);
      return best;
    }

    async function loadMotionForTrack(tr) {
      ensureCoverObserver();
      if (!tr || !tr.rawTitle || tr.isEpisode) {
        lastMotionKey = "";
        activeTrackCoverSuffix = "";
        activeSquareVideo = "";
        activeTallVideo = "";
        activeHudStripUrl = "";
        activeHdCover = "";
        activeSource = "";
        state.motion = { squareMp4: "", tallMp4: "", hudStripUrl: "", hdCover: "", source: "" };
        applyAnimatedBackdrop();
        clearAppCoverVideos();
        updateLivePanelIndicators();
        return;
      }

      const key = `${tr.artist}::${tr.album || tr.rawTitle}`;
      lastMotionKey = key;
      activeTrackCoverSuffix = extractSpotifyImgSuffix(tr.cover);

      const canvasPlayable = tr.canvasUrl ? toPlayableVideoUrl(tr.canvasUrl, "", 1080) : "";
      const canvasHudStrip = tr.canvasUrl ? `${SLSK_API}/artwork/hud-frames?url=${encodeURIComponent(tr.canvasUrl)}` : "";
      let sq = canvasPlayable;
      let tl = canvasPlayable;
      let hudStrip = canvasHudStrip;
      let hd = tr.cover || "";
      let src = canvasPlayable ? "Spotify Canvas" : "";

      if (motionCache.has(key)) {
        const c = motionCache.get(key);
        const aSq = toPlayableVideoUrl(c.squareMp4, c.squareWebm, 1080);
        const aTl = toPlayableVideoUrl(c.tallMp4 || c.squareMp4, c.tallWebm || c.squareWebm, 1080);
        sq = aSq || canvasPlayable;
        tl = aTl || aSq || canvasPlayable;
        hudStrip = c.hudStripUrl || (c.squareMp4 ? `${SLSK_API}/artwork/hud-frames?url=${encodeURIComponent(c.squareMp4)}` : canvasHudStrip);
        hd = c.hdCover || tr.cover || "";
        src = (aSq || aTl) ? (c.source || "Apple Music") : (canvasPlayable ? "Spotify Canvas" : "");
      } else {
        // Clear previous track's video immediately while resolving new track
        activeSquareVideo = sq;
        activeTallVideo = tl;
        activeHudStripUrl = hudStrip;
        activeHdCover = hd;
        activeSource = src;
        state.motion = { squareMp4: sq, tallMp4: tl, hudStripUrl: hudStrip, hdCover: hd, source: src };
        applyAnimatedBackdrop();
        applyAppCoverVideos();
        webJamBridge.pushTrackState();

        try {
          const qs = new URLSearchParams({
            artist: (tr.artist || "").split(",")[0].trim(),
            album: tr.album || "",
            title: tr.rawTitle || "",
          });
          const res = await fetch(`${SLSK_API}/artwork/motion?${qs.toString()}`, { cache: "no-store" });
          if (res.ok) {
            const d = await res.json();
            motionCache.set(key, d);
            if (lastMotionKey !== key) return;
            const aSq = toPlayableVideoUrl(d.squareMp4, d.squareWebm, 1080);
            const aTl = toPlayableVideoUrl(d.tallMp4 || d.squareMp4, d.tallWebm || d.squareWebm, 1080);
            sq = aSq || canvasPlayable;
            tl = aTl || aSq || canvasPlayable;
            hudStrip = d.hudStripUrl || (d.squareMp4 ? `${SLSK_API}/artwork/hud-frames?url=${encodeURIComponent(d.squareMp4)}` : canvasHudStrip);
            hd = d.hdCover || tr.cover || "";
            src = (aSq || aTl) ? (d.source || "Apple Music") : (canvasPlayable ? "Spotify Canvas" : "");
          }
        } catch {
          const itunesCov = await getHdCover(tr);
          if (lastMotionKey !== key) return;
          hd = itunesCov || tr.cover || "";
          motionCache.set(key, { squareMp4: "", tallMp4: "", squareWebm: "", tallWebm: "", hudStripUrl: "", hdCover: hd, source: "" });
        }
      }

      activeSquareVideo = sq;
      activeTallVideo = tl;
      activeHudStripUrl = hudStrip;
      activeHdCover = hd;
      activeSource = src;
      state.motion = { squareMp4: sq, tallMp4: tl, hudStripUrl: hudStrip, hdCover: hd, source: src };

      applyAnimatedBackdrop();
      applyAppCoverVideos();
      fullscreenView.refresh();
      floatingPipBar.refresh();
      webJamBridge.pushTrackState();
      updateLivePanelIndicators();
      scheduleQueuePrefetch();
    }

    let prefetchTimer = null;
    const prefetchedKeys = new Set();
    function scheduleQueuePrefetch() {
      if (!local.animatedArtwork && !local.animatedWallpaper) return;
      if (prefetchTimer) clearTimeout(prefetchTimer);
      // Pre-warm Apple Music 1080p WebM + 360p backdrop + Mini-HUD filmstrip for next 2 tracks in queue!
      prefetchTimer = setTimeout(() => {
        prefetchTimer = null;
        const upcoming = (window.Spicetify?.Queue?.nextTracks || []).slice(0, 2);
        upcoming.forEach((entry, idx) => {
          const meta = entry?.contextTrack?.metadata || {};
          const artist = (meta.artist_name || "").split(",")[0].trim();
          const album = meta.album_title || "";
          const title = meta.title || "";
          if (!artist || (!album && !title)) return;
          const pk = `${artist.toLowerCase()}||${(album || title).toLowerCase()}`;
          if (prefetchedKeys.has(pk) || motionCache.has(`${meta.artist_name || artist}::${album || title}`)) return;
          prefetchedKeys.add(pk);
          setTimeout(() => {
            const qs = new URLSearchParams({ artist, album, title, prefetch: "1" });
            fetch(`${SLSK_API}/artwork/motion?${qs.toString()}`, { cache: "no-store" })
              .then((r) => (r.ok ? r.json() : null))
              .then((d) => { if (d) motionCache.set(`${meta.artist_name || artist}::${album || title}`, d); })
              .catch(() => {});
          }, idx * 1400);
        });
      }, 1500);
    }

    function syncVisuals() {
      applyAnimatedBackdrop();
      applyAppCoverVideos();
      fullscreenView.refresh();
      floatingPipBar.refresh();
    }

    function extractColorAndPushRgb(imgUrl) {
      if (!imgUrl) return;
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const cv = document.createElement("canvas");
          cv.width = 16; cv.height = 16;
          const cx = cv.getContext("2d");
          cx.drawImage(img, 0, 0, 16, 16);
          const d = cx.getImageData(0, 0, 16, 16).data;
          let r = 0, g = 0, b = 0, n = 0;
          for (let i = 0; i < d.length; i += 4) {
            const lum = d[i] + d[i + 1] + d[i + 2];
            if (lum < 45 || lum > 710) continue;
            r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
          }
          if (n > 0) dominantRgb = [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
          if (local.rgb?.enabled) pushRgbColor(1.0);
        } catch {}
      };
      img.src = imgUrl;
    }

    function pushRgbColor(bass) {
      if (!local.rgb?.enabled || !state.slsk.available) return;
      fetch(`${SLSK_API}/rgb/color`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ r: dominantRgb[0], g: dominantRgb[1], b: dominantRgb[2], bass }),
      }).catch(() => {});
    }

    async function syncRgbConfig() {
      if (!state.slsk.available) return;
      try {
        await fetch(`${SLSK_API}/rgb/config`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(local.rgb),
        });
      } catch {}
    }

    function getMotionStatusText() {
      if (!local.animatedArtwork && !local.animatedWallpaper) return "Animated artwork disabled";
      if (activeSquareVideo || activeTallVideo) {
        return `Active: ${activeSource || "Apple Music"} Animated Artwork (${CAN_PLAY_H264 ? "H.264" : "VP8 WebM"})`;
      }
      if (lastMotionKey) return "Static HD cover (no animated artwork published for this album)";
      return "Waiting for track...";
    }

    return {
      getHdCover, loadMotionForTrack, syncVisuals, applyAppCoverVideos, applyAnimatedBackdrop,
      extractColorAndPushRgb, pushRgbColor, syncRgbConfig, getMotionStatusText,
      getRgb: () => dominantRgb,
      getMotion: () => ({ squareMp4: activeSquareVideo, tallMp4: activeTallVideo, hudStripUrl: activeHudStripUrl, hdCover: activeHdCover, source: activeSource }),
    };
  })();

  // =========================================================================
  // FIXED SYNCED LYRICS (LRCLIB + Batch Kanji/Hangul/Kana/Cyrillic Romanization + Translation)
  // =========================================================================
  const lyricsEngine = (() => {
    const cache = new Map();
    let curUri = "", lines = [], activeIdx = -1, overlayEl = null;
    let statusText = "";
    let processedKey = "";

    const HANGUL_LEAD  = ["g","kk","n","d","tt","r","m","b","pp","s","ss","","j","jj","ch","k","t","p","h"];
    const HANGUL_VOWEL = ["a","ae","ya","yae","eo","e","yeo","ye","o","wa","wae","oe","yo","u","wo","we","wi","yu","eu","ui","i"];
    const HANGUL_TAIL  = ["","k","k","k","n","n","n","t","l","k","m","p","l","l","p","l","m","p","p","t","t","ng","t","t","k","t","p","t"];

    const CYR = {
      а:"a",б:"b",в:"v",г:"g",д:"d",е:"e",ё:"yo",ж:"zh",з:"z",и:"i",й:"y",к:"k",л:"l",м:"m",
      н:"n",о:"o",п:"p",р:"r",с:"s",т:"t",у:"u",ф:"f",х:"kh",ц:"ts",ч:"ch",ш:"sh",щ:"shch",
      ъ:"",ы:"y",ь:"",э:"e",ю:"yu",я:"ya",
    };
    const GRK = {
      α:"a",β:"v",γ:"g",δ:"d",ε:"e",ζ:"z",η:"i",θ:"th",ι:"i",κ:"k",λ:"l",μ:"m",ν:"n",ξ:"x",
      ο:"o",π:"p",ρ:"r",σ:"s",ς:"s",τ:"t",υ:"y",φ:"f",χ:"ch",ψ:"ps",ω:"o",
      ά:"a",έ:"e",ή:"i",ί:"i",ό:"o",ύ:"y",ώ:"o",
    };
    const KANA_DIGRAPHS = {
      きゃ:"kya",きゅ:"kyu",きょ:"kyo",しゃ:"sha",しゅ:"shu",しょ:"sho",ちゃ:"cha",ちゅ:"chu",ちょ:"cho",
      にゃ:"nya",にゅ:"nyu",にょ:"nyo",ひゃ:"hya",ひゅ:"hyu",ひょ:"hyo",みゃ:"mya",みゅ:"myu",みょ:"myo",
      りゃ:"rya",りゅ:"ryu",りょ:"ryo",ぎゃ:"gya",ぎゅ:"gyu",ぎょ:"gyo",じゃ:"ja",じゅ:"ju",じょ:"jo",
      びゃ:"bya",びゅ:"byu",びょ:"byo",ぴゃ:"pya",ぴゅ:"pyu",ぴょ:"pyo",
      キャ:"kya",キュ:"kyu",キョ:"kyo",シャ:"sha",シュ:"shu",ショ:"sho",チャ:"cha",チュ:"chu",チョ:"cho",
      ニャ:"nya",ニュ:"nyu",ニョ:"nyo",ヒャ:"hya",ヒュ:"hyu",ヒョ:"hyo",ミャ:"mya",ミュ:"myu",ミョ:"myo",
      リャ:"rya",リュ:"ryu",リョ:"ryo",ギャ:"gya",ギュ:"gyu",ギョ:"gyo",ジャ:"ja",ジュ:"ju",ジョ:"jo",
      ビャ:"bya",ビュ:"byu",ビョ:"byo",ピャ:"pya",ピュ:"pyu",ピョ:"pyo",
    };
    const KANA = {
      あ:"a",い:"i",う:"u",え:"e",お:"o",か:"ka",き:"ki",く:"ku",け:"ke",こ:"ko",さ:"sa",し:"shi",す:"su",せ:"se",そ:"so",
      た:"ta",ち:"chi",つ:"tsu",て:"te",と:"to",な:"na",に:"ni",ぬ:"nu",ね:"ne",の:"no",は:"ha",ひ:"hi",ふ:"fu",へ:"he",ほ:"ho",
      ま:"ma",み:"mi",む:"mu",め:"me",も:"mo",や:"ya",ゆ:"yu",よ:"yo",ら:"ra",り:"ri",る:"ru",れ:"re",ろ:"ro",わ:"wa",を:"o",ん:"n",
      が:"ga",ぎ:"gi",ぐ:"gu",げ:"ge",ご:"go",ざ:"za",じ:"ji",ず:"zu",ぜ:"ze",ぞ:"zo",だ:"da",ぢ:"ji",づ:"zu",で:"de",ど:"do",
      ば:"ba",び:"bi",ぶ:"bu",べ:"be",ぼ:"bo",ぱ:"pa",ぴ:"pi",ぷ:"pu",ぺ:"pe",ぽ:"po",
      ア:"a",イ:"i",ウ:"u",エ:"e",オ:"o",カ:"ka",キ:"ki",ク:"ku",ケ:"ke",コ:"ko",サ:"sa",シ:"shi",ス:"su",セ:"se",ソ:"so",
      タ:"ta",チ:"chi",ツ:"tsu",テ:"te",ト:"to",ナ:"na",ニ:"ni",ヌ:"nu",ネ:"ne",ノ:"no",ハ:"ha",ヒ:"hi",フ:"fu",ヘ:"he",ホ:"ho",
      マ:"ma",ミ:"mi",ム:"mu",メ:"me",モ:"mo",ヤ:"ya",ユ:"yu",ヨ:"yo",ラ:"ra",リ:"ri",ル:"ru",レ:"re",ロ:"ro",ワ:"wa",ヲ:"o",ン:"n",
      ガ:"ga",ギ:"gi",グ:"gu",ゲ:"ge",ゴ:"go",ザ:"za",ジ:"ji",ズ:"zu",ゼ:"ze",ゾ:"zo",ダ:"da",デ:"de",ド:"do",
      バ:"ba",ビ:"bi",ブ:"bu",ベ:"be",ボ:"bo",パ:"pa",ピ:"pi",プ:"pu",ペ:"pe",ポ:"po",ー:"-",
    };

    function hasNonLatin(txt) {
      return /[^\x00-\x7F\u00C0-\u024F\u2000-\u206F\u3000-\u303F]/.test(txt || "");
    }

    function offlineRomanize(txt) {
      if (!txt || !hasNonLatin(txt)) return "";
      let out = "";
      for (let i = 0; i < txt.length; i++) {
        const pair = txt.slice(i, i + 2);
        if (KANA_DIGRAPHS[pair]) {
          out += KANA_DIGRAPHS[pair];
          i++;
          continue;
        }
        const ch = txt[i];
        const code = ch.charCodeAt(0);
        if (ch === "っ" || ch === "ッ") {
          const nxt = KANA_DIGRAPHS[txt.slice(i + 1, i + 3)] || KANA[txt[i + 1]] || "";
          if (nxt && /^[bcdfghjklmnpqrstvwxyz]/i.test(nxt)) out += nxt[0];
          continue;
        }
        if (code >= 0xAC00 && code <= 0xD7A3) {
          const s = code - 0xAC00;
          out += HANGUL_LEAD[Math.floor(s / 588)] + HANGUL_VOWEL[Math.floor((s % 588) / 28)] + HANGUL_TAIL[s % 28];
          continue;
        }
        const lo = ch.toLowerCase();
        if (CYR[lo] !== undefined) out += CYR[lo];
        else if (GRK[lo] !== undefined) out += GRK[lo];
        else if (KANA[ch] !== undefined) out += KANA[ch];
        else out += ch;
      }
      return out !== txt ? out : "";
    }

    async function batchProcessLines(targetLines, wantRom, wantTr, lang) {
      if (!targetLines.length || (!wantRom && !wantTr)) return;

      // 1. Instant offline romanization for Hangul / Kana / Cyrillic / Greek
      if (wantRom) {
        for (const ln of targetLines) {
          if (!ln.rom && hasNonLatin(ln.text)) ln.rom = offlineRomanize(ln.text);
        }
      }

      const texts = targetLines.map((l) => l.text);
      const needsServerRom = wantRom && texts.some((t) => hasNonLatin(t));
      if (!wantTr && !needsServerRom) return;

      // 2. Try local Python helper first (handles Japanese Kanji, Chinese Pinyin, Arabic, etc. via Safari UA)
      let doneViaHelper = false;
      try {
        const res = await fetch(`${SLSK_API}/lyrics/process`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lines: texts, romanize: wantRom, translate: wantTr, targetLang: lang }),
        });
        if (res.ok) {
          const d = await res.json();
          if (Array.isArray(d.romanized)) {
            for (let i = 0; i < targetLines.length && i < d.romanized.length; i++) {
              if (d.romanized[i]) targetLines[i].rom = d.romanized[i];
            }
          }
          if (Array.isArray(d.translated)) {
            for (let i = 0; i < targetLines.length && i < d.translated.length; i++) {
              if (d.translated[i]) targetLines[i].trans = d.translated[i];
            }
          }
          doneViaHelper = true;
        }
      } catch {}

      // 3. Standalone browser fallback if helper is offline
      if (!doneViaHelper) {
        for (let start = 0; start < targetLines.length; start += 16) {
          const chunk = targetLines.slice(start, start + 16);
          const joined = chunk.map((c) => c.text.replace(/\n/g, " ").replace(/§/g, " ")).join("\n§\n");
          try {
            const u = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(lang)}&dt=t&dt=rm&q=${encodeURIComponent(joined)}`;
            const r = await fetch(u);
            if (!r.ok) continue;
            const d = await r.json();
            const blocks = Array.isArray(d?.[0]) ? d[0] : [];
            const trFull = blocks.map((b) => (typeof b?.[0] === "string" ? b[0] : "")).join("");
            const rmFull = blocks.map((b) => (typeof b?.[3] === "string" ? b[3] : "")).join("");
            if (wantTr && trFull) {
              trFull.split("§").forEach((val, j) => {
                const v = val.trim();
                if (chunk[j] && v && v.toLowerCase() !== chunk[j].text.trim().toLowerCase()) {
                  chunk[j].trans = v;
                }
              });
            }
            if (wantRom && rmFull) {
              rmFull.split("§").forEach((val, j) => {
                const v = val.trim();
                if (chunk[j] && v && hasNonLatin(chunk[j].text)) {
                  chunk[j].rom = v;
                }
              });
            }
          } catch {}
        }
      }
    }

    async function processAnnotations(force = false) {
      if (!lines.length) return;
      if (!local.lyricsRomanize && !local.lyricsTranslate) return;
      const lang = local.lyricsTranslateLang || "en";
      const key = `${curUri}|${local.lyricsRomanize ? 1 : 0}|${local.lyricsTranslate ? 1 : 0}|${lang}`;
      if (!force && processedKey === key) return;
      processedKey = key;
      const uriSnap = curUri;
      await batchProcessLines(lines, local.lyricsRomanize, local.lyricsTranslate, lang);
      if (curUri !== uriSnap) return;
      renderOverlay();
      fullscreenView.updateLyric();
      floatingPipBar.updateLyric();
      updateLivePanelIndicators();
    }

    function parseLrc(lrcText) {
      const out = [];
      for (const raw of String(lrcText || "").split(/\r?\n/)) {
        const m = raw.match(/\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)/);
        if (m) {
          const ms = (parseInt(m[1], 10) * 60 + parseFloat(m[2])) * 1000;
          const text = m[3].trim();
          if (text) out.push({ ms, text, trans: "", rom: offlineRomanize(text) });
        }
      }
      return out.sort((a, b) => a.ms - b.ms);
    }

    async function loadForTrack(tr, force = false) {
      if (!tr || !tr.rawTitle || tr.isEpisode) {
        curUri = ""; lines = []; activeIdx = -1; processedKey = ""; statusText = "No music track playing";
        renderOverlay(); updateLivePanelIndicators(); return;
      }
      if (!force && tr.uri === curUri && lines.length) {
        await processAnnotations(false);
        return;
      }
      const sameUri = (tr.uri === curUri);
      curUri = tr.uri;
      if (!sameUri) { activeIdx = -1; processedKey = ""; }

      if (cache.has(curUri)) {
        lines = cache.get(curUri);
        statusText = lines.length ? `${lines.length} synced lines loaded` : "No lyrics found on LRCLIB for this track";
        syncActiveIndex(Spicetify.Player?.getProgress?.() || 0);
        renderOverlay();
        await processAnnotations(force);
        return;
      }

      lines = [];
      statusText = "Fetching lyrics from LRCLIB...";
      renderOverlay();
      updateLivePanelIndicators();

      const leadArtist = (tr.artist || "").split(",")[0].trim();
      const cleanTitle = cleanDisplayTitle(tr.rawTitle);
      let found = null;
      try {
        const qs = new URLSearchParams({
          track_name: tr.rawTitle,
          artist_name: leadArtist,
          duration: String(tr.durationSec || 0),
        });
        const res = await fetch(`https://lrclib.net/api/get?${qs.toString()}`);
        if (res.ok) found = await res.json();
      } catch {}

      // Fallback search if exact /api/get missed (remasters, featured artists, J-Pop/K-Pop variants)
      if (!found || (!found.syncedLyrics && !found.plainLyrics)) {
        try {
          const sq = encodeURIComponent(`${leadArtist} ${cleanTitle}`.trim());
          const res = await fetch(`https://lrclib.net/api/search?q=${sq}`);
          if (res.ok) {
            const arr = await res.json();
            if (Array.isArray(arr) && arr.length) {
              found = arr.find((x) => x.syncedLyrics) || arr.find((x) => x.plainLyrics) || null;
            }
          }
        } catch {}
      }

      if (curUri !== tr.uri) return;
      if (found?.syncedLyrics) {
        lines = parseLrc(found.syncedLyrics);
      } else if (found?.plainLyrics) {
        lines = found.plainLyrics.split(/\r?\n/).filter(Boolean).map((text, idx) => ({
          ms: idx * 3500, text, trans: "", rom: offlineRomanize(text),
        }));
      }
      cache.set(curUri, lines);
      statusText = lines.length ? `${lines.length} lines loaded` : "No lyrics found on LRCLIB for this track";
      syncActiveIndex(Spicetify.Player?.getProgress?.() || 0);
      renderOverlay();
      fullscreenView.updateLyric();
      await processAnnotations(true);
      updateLivePanelIndicators();
    }

    function syncActiveIndex(posMs) {
      if (!lines.length) { activeIdx = -1; return false; }
      let idx = -1;
      for (let i = 0; i < lines.length; i++) {
        if (posMs + 180 >= lines[i].ms) idx = i; else break;
      }
      if (idx !== activeIdx) { activeIdx = idx; return true; }
      return false;
    }

    function ensureOverlay() {
      if (overlayEl && document.body.contains(overlayEl)) return overlayEl;
      overlayEl = document.createElement("div");
      overlayEl.id = LYRICS_ID;
      overlayEl.style.cssText =
        "position:fixed;left:50%;transform:translateX(-50%);bottom:102px;max-width:min(660px,82vw);padding:10px 18px;border-radius:16px;" +
        "background:rgba(14,16,22,0.84);backdrop-filter:blur(14px);border:1px solid rgba(255,255,255,0.14);color:#fff;text-align:center;z-index:9998;" +
        "box-shadow:0 12px 34px rgba(0,0,0,0.48);display:none;cursor:pointer;";
      overlayEl.title = "Click to hide floating lyrics";
      overlayEl.addEventListener("click", () => { local.lyricsEnabled = false; saveLocalPrefs(); renderOverlay(); safeRenderPanel(); });
      document.body.appendChild(overlayEl);
      return overlayEl;
    }

    function onProgress(posMs) {
      if (!lines.length) return;
      if (syncActiveIndex(posMs)) {
        renderOverlay();
        fullscreenView.updateLyric();
        floatingPipBar.updateLyric();
        updateLivePanelIndicators();
      }
    }

    function renderOverlay() {
      if (!local.lyricsEnabled || fullscreenView.isOpen()) {
        if (overlayEl) overlayEl.style.display = "none";
        return;
      }
      ensureOverlay();
      if (!lines.length || activeIdx < 0) {
        overlayEl.style.display = "none";
        return;
      }
      const cur = lines[activeIdx];
      const next = lines[activeIdx + 1]?.text || "";
      let html = `<div style="font-size:16px;font-weight:750;line-height:1.3">${escHtml(cur.text)}</div>`;
      if (local.lyricsRomanize && cur.rom) html += `<div style="font-size:12.5px;color:#93c5fd;margin-top:2px">${escHtml(cur.rom)}</div>`;
      if (local.lyricsTranslate && cur.trans) html += `<div style="font-size:12.5px;color:#86efac;margin-top:2px">${escHtml(cur.trans)}</div>`;
      if (next) html += `<div style="font-size:11.5px;color:rgba(255,255,255,0.44);margin-top:3px">${escHtml(next)}</div>`;
      overlayEl.innerHTML = html;
      overlayEl.style.display = "block";
    }

    function renderPreviewHtml() {
      if (!lines.length) return `<span style="opacity:0.65">${escHtml(statusText || "Enable Synced Lyrics to preview live lyrics & romanization.")}</span>`;
      const idx = activeIdx >= 0 ? activeIdx : 0;
      const cur = lines[idx];
      if (!cur) return "";
      let h = `<div style="color:#fff;font-weight:650;font-size:12px">${escHtml(cur.text)}</div>`;
      if (local.lyricsRomanize) {
        h += cur.rom
          ? `<div style="color:#93c5fd;font-size:11.5px;margin-top:2px">${escHtml(cur.rom)}</div>`
          : `<div style="color:rgba(255,255,255,0.45);font-size:10.5px;margin-top:2px">(Line is already in Latin script)</div>`;
      }
      if (local.lyricsTranslate && cur.trans) {
        h += `<div style="color:#86efac;font-size:11.5px;margin-top:2px">${escHtml(cur.trans)}</div>`;
      }
      return h;
    }

    return {
      loadForTrack, processAnnotations, onProgress, renderOverlay, renderPreviewHtml,
      currentLine: () => {
        if (activeIdx < 0 || !lines[activeIdx]) return "";
        const cur = lines[activeIdx];
        return (local.lyricsRomanize && cur.rom) ? cur.rom : cur.text;
      },
      getLines: () => lines,
      getActiveIdx: () => activeIdx,
    };
  })();

  // =========================================================================
  // EXTENDED CREDITS & TRACK INFO (MusicBrainz public API)
  // =========================================================================
  async function fetchTrackCredits(tr) {
    if (!tr || !tr.rawTitle) return "No track currently playing.";
    try {
      const q = encodeURIComponent(`recording:"${tr.rawTitle}" AND artist:"${(tr.artist || "").split(",")[0]}"`);
      const res = await fetch(`https://musicbrainz.org/ws/2/recording/?query=${q}&fmt=json&limit=1`, {
        headers: { Accept: "application/json" },
      });
      if (!res.ok) throw new Error();
      const d = await res.json();
      const rec = d?.recordings?.[0];
      if (!rec) return "Not found on MusicBrainz.";
      const rel = rec.releases?.[0];
      const tags = (rec.tags || []).slice(0, 5).map((t) => t.name).join(", ");
      const parts = [
        `Recording: ${rec.title}`,
        rec["first-release-date"] ? `First Release: ${rec["first-release-date"]}` : "",
        rel?.title ? `Edition: ${rel.title} (${rel.country || "?"})` : "",
        tags ? `Tags: ${tags}` : "",
      ].filter(Boolean);
      return parts.join(" · ");
    } catch {
      return "Could not query MusicBrainz.";
    }
  }

  // =========================================================================
  // APPLE MUSIC / APPLE TV SPLIT-SCREEN CINEMATIC FULLSCREEN (Shift+F)
  // 1080p Animated Artwork & Ambient Backdrop + Scrolling Synced Lyrics + Scrub Timeline
  // =========================================================================
  const fullscreenView = (() => {
    let el = null, open = false, timer = null, progTimer = null, idleTimer = null;
    let lastBgSrc = "", lastCovSrc = "", renderedLinesSig = "", lastScrolledIdx = -999;
    let styleInjected = false;

    const SVG_PREV = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2.2v12H6V6zm3.5 6l9.5 6.5V5.5L9.5 12z"/></svg>';
    const SVG_NEXT = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M15.8 6H18v12h-2.2V6zM5 18.5L14.5 12 5 5.5v13z"/></svg>';
    const SVG_PLAY = '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M7.5 4.8l12.2 7.2-12.2 7.2V4.8z"/></svg>';
    const SVG_PAUSE = '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/></svg>';
    const SVG_CLOSE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';

    function fmtTime(ms) {
      const s = Math.max(0, Math.floor((ms || 0) / 1000));
      return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    }

    function ensureFsStyles() {
      if (styleInjected) return;
      styleInjected = true;
      const st = document.createElement("style");
      st.id = "taurus-fs-style";
      st.textContent = `
        #${FULLSCREEN_ID} {
          position:fixed; inset:0; z-index:999998; display:none;
          align-items:center; justify-content:center; overflow:hidden;
          background:#080c16; color:#fff; user-select:none;
          font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","Segoe UI",sans-serif;
        }
        #${FULLSCREEN_ID} .tfs-bg { position:absolute; inset:0; z-index:0; overflow:hidden; pointer-events:none; }
        #${FULLSCREEN_ID} .tfs-bg video, #${FULLSCREEN_ID} .tfs-bg img {
          width:100%; height:100%; object-fit:cover; transform:scale(1.24);
          filter:blur(58px) saturate(195%) brightness(0.46);
        }
        #${FULLSCREEN_ID} .tfs-bg-wash {
          position:absolute; inset:0;
          background:radial-gradient(ellipse at 28% 42%, rgba(255,255,255,0.06), rgba(5,10,22,0.52) 78%);
        }
        #${FULLSCREEN_ID} .tfs-close {
          position:absolute; top:24px; right:26px; z-index:5;
          width:36px; height:36px; border-radius:50%;
          display:flex; align-items:center; justify-content:center;
          background:rgba(255,255,255,0.12); backdrop-filter:blur(14px);
          border:1px solid rgba(255,255,255,0.16); color:rgba(255,255,255,0.88);
          cursor:pointer; transition:opacity 320ms ease, background 160ms ease, transform 160ms ease;
        }
        #${FULLSCREEN_ID} .tfs-close:hover { background:rgba(255,255,255,0.24); transform:scale(1.06); }
        #${FULLSCREEN_ID}.tfs-idle .tfs-close { opacity:0; pointer-events:none; }
        #${FULLSCREEN_ID}.tfs-idle .tfs-ctrls { opacity:0.22; }
        #${FULLSCREEN_ID} .tfs-grid {
          position:relative; z-index:2; width:min(1440px, 90vw); height:100vh;
          display:grid; grid-template-columns:minmax(320px, 44%) minmax(0, 1fr);
          align-items:center; gap:clamp(36px, 5.5vw, 96px); padding:0 clamp(18px, 3vw, 48px);
        }
        #${FULLSCREEN_ID}.no-lyrics .tfs-grid {
          grid-template-columns:1fr; justify-items:center;
        }
        #${FULLSCREEN_ID}.no-lyrics .tfs-right { display:none; }
        #${FULLSCREEN_ID} .tfs-left {
          display:flex; flex-direction:column; align-items:center; width:100%;
          max-width:min(460px, 40vw, 56vh); margin:0 auto;
        }
        #${FULLSCREEN_ID}.no-lyrics .tfs-left { max-width:min(520px, 56vh); }
        #${FULLSCREEN_ID} .tfs-art {
          position:relative; width:100%; aspect-ratio:1/1; border-radius:14px; overflow:hidden;
          box-shadow:0 32px 84px rgba(0,0,0,0.56), 0 4px 16px rgba(0,0,0,0.28);
          border:1px solid rgba(255,255,255,0.10); background:rgba(255,255,255,0.04);
        }
        #${FULLSCREEN_ID} .tfs-art img, #${FULLSCREEN_ID} .tfs-art video {
          position:absolute; inset:0; width:100%; height:100%; object-fit:cover; display:block;
        }
        #${FULLSCREEN_ID} .tfs-art video { opacity:0; transition:opacity 360ms ease; }
        #${FULLSCREEN_ID} .tfs-timeline { width:100%; margin-top:26px; }
        #${FULLSCREEN_ID} .tfs-times {
          display:flex; justify-content:space-between; font-size:12px; font-weight:500;
          color:rgba(255,255,255,0.62); font-variant-numeric:tabular-nums; margin-bottom:7px;
        }
        #${FULLSCREEN_ID} .tfs-bar-hit { padding:6px 0; cursor:pointer; }
        #${FULLSCREEN_ID} .tfs-bar {
          width:100%; height:4px; border-radius:99px; background:rgba(255,255,255,0.22);
          overflow:hidden; transition:height 140ms ease;
        }
        #${FULLSCREEN_ID} .tfs-bar-hit:hover .tfs-bar { height:6px; }
        #${FULLSCREEN_ID} .tfs-bar-fill {
          height:100%; width:0%; border-radius:99px; background:#ffffff;
          transition:width 240ms linear;
        }
        #${FULLSCREEN_ID} .tfs-meta { text-align:center; margin-top:10px; width:100%; }
        #${FULLSCREEN_ID} .tfs-title-line {
          display:flex; align-items:center; justify-content:center; gap:8px;
        }
        #${FULLSCREEN_ID} .tfs-title {
          font-size:19px; font-weight:750; letter-spacing:-0.015em; color:#ffffff;
          white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:100%;
        }
        #${FULLSCREEN_ID} .tfs-sub {
          font-size:15px; font-weight:500; color:rgba(255,255,255,0.66); margin-top:3px;
          white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
        }
        #${FULLSCREEN_ID} .tfs-ctrls {
          display:flex; align-items:center; justify-content:center; gap:20px; margin-top:18px;
          transition:opacity 320ms ease;
        }
        #${FULLSCREEN_ID} .tfs-ctl {
          width:38px; height:38px; border-radius:50%; border:none;
          background:transparent; color:rgba(255,255,255,0.82); cursor:pointer;
          display:flex; align-items:center; justify-content:center;
          transition:background 150ms ease, color 150ms ease, transform 150ms ease;
        }
        #${FULLSCREEN_ID} .tfs-ctl:hover { background:rgba(255,255,255,0.14); color:#fff; transform:scale(1.08); }
        #${FULLSCREEN_ID} .tfs-ctl-play {
          width:46px; height:46px; background:rgba(255,255,255,0.14); backdrop-filter:blur(10px);
          color:#fff; border:1px solid rgba(255,255,255,0.16);
        }
        #${FULLSCREEN_ID} .tfs-ctl-play:hover { background:rgba(255,255,255,0.24); }
        #${FULLSCREEN_ID} .tfs-right {
          height:78vh; overflow-y:auto; scrollbar-width:none; padding:26vh 6px 38vh 0;
          -webkit-mask-image:linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.92) 15%, rgba(0,0,0,1) 74%, transparent 100%);
          mask-image:linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.92) 15%, rgba(0,0,0,1) 74%, transparent 100%);
        }
        #${FULLSCREEN_ID} .tfs-right::-webkit-scrollbar { display:none; }
        #${FULLSCREEN_ID} .tfs-line {
          padding:11px 0; cursor:pointer; transform-origin:left center;
          transition:opacity 380ms cubic-bezier(0.22,1,0.36,1), transform 380ms cubic-bezier(0.22,1,0.36,1), color 380ms ease, filter 380ms ease;
        }
        #${FULLSCREEN_ID} .tfs-line-main {
          font-size:clamp(26px, 2.95vw, 42px); font-weight:800; line-height:1.18; letter-spacing:-0.02em;
          color:rgba(255,255,255,0.28);
        }
        #${FULLSCREEN_ID} .tfs-line.past .tfs-line-main { color:rgba(255,255,255,0.18); }
        #${FULLSCREEN_ID} .tfs-line.far .tfs-line-main { filter:blur(0.7px); }
        #${FULLSCREEN_ID} .tfs-line:hover .tfs-line-main { color:rgba(255,255,255,0.68); filter:none; }
        #${FULLSCREEN_ID} .tfs-line.active { transform:scale(1.02); }
        #${FULLSCREEN_ID} .tfs-line.active .tfs-line-main {
          color:#ffffff; filter:none; text-shadow:0 2px 28px rgba(255,255,255,0.18);
        }
        #${FULLSCREEN_ID} .tfs-line-rom {
          font-size:clamp(15px, 1.35vw, 20px); font-weight:600; color:rgba(186,230,253,0.42); margin-top:4px;
        }
        #${FULLSCREEN_ID} .tfs-line.active .tfs-line-rom { color:#bae6fd; }
        #${FULLSCREEN_ID} .tfs-line-tr {
          font-size:clamp(14px, 1.25vw, 18px); font-weight:500; color:rgba(187,247,208,0.40); margin-top:3px;
        }
        #${FULLSCREEN_ID} .tfs-line.active .tfs-line-tr { color:#bbf7d0; }
      `;
      document.head.appendChild(st);
    }

    function bumpIdle() {
      if (!el) return;
      el.classList.remove("tfs-idle");
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => { if (el && open) el.classList.add("tfs-idle"); }, 2800);
    }

    function build() {
      if (el) return el;
      ensureFsStyles();
      el = document.createElement("div");
      el.id = FULLSCREEN_ID;
      el.innerHTML = `
        <div class="tfs-bg">
          <video id="tfs-bg-vid" autoplay loop muted playsinline style="display:none"></video>
          <img id="tfs-bg-img" src=""/>
          <div id="tfs-bg-wash" class="tfs-bg-wash"></div>
        </div>
        <button id="tfs-close" class="tfs-close" title="Close (ESC)">${SVG_CLOSE}</button>
        <div class="tfs-grid">
          <div class="tfs-left">
            <div class="tfs-art">
              <img id="tfs-cover" src=""/>
              <video id="tfs-cover-vid" autoplay loop muted playsinline></video>
            </div>
            <div class="tfs-timeline">
              <div class="tfs-times"><span id="tfs-elapsed">0:00</span><span id="tfs-remain">-0:00</span></div>
              <div id="tfs-bar-hit" class="tfs-bar-hit"><div class="tfs-bar"><div id="tfs-bar-fill" class="tfs-bar-fill"></div></div></div>
            </div>
            <div class="tfs-meta">
              <div class="tfs-title-line">
                <span id="tfs-title" class="tfs-title"></span>
                <span id="tfs-ll-pill" class="ts-badge-ll" style="display:none">LOSSLESS</span>
              </div>
              <div id="tfs-sub" class="tfs-sub"></div>
            </div>
            <div class="tfs-ctrls">
              <button id="tfs-prev" class="tfs-ctl" title="Previous">${SVG_PREV}</button>
              <button id="tfs-play" class="tfs-ctl tfs-ctl-play" title="Play / Pause">${SVG_PLAY}</button>
              <button id="tfs-next" class="tfs-ctl" title="Next">${SVG_NEXT}</button>
            </div>
          </div>
          <div id="tfs-lyrics-col" class="tfs-right"></div>
        </div>
      `;
      document.body.appendChild(el);
      el.addEventListener("mousemove", bumpIdle);
      el.addEventListener("pointerdown", bumpIdle);
      el.querySelector("#tfs-close").addEventListener("click", () => setOpen(false));
      el.querySelector("#tfs-prev").addEventListener("click", () => Spicetify.Player?.back?.());
      el.querySelector("#tfs-play").addEventListener("click", () => { Spicetify.Player?.togglePlay?.(); setTimeout(updateTimeline, 80); });
      el.querySelector("#tfs-next").addEventListener("click", () => Spicetify.Player?.next?.());
      el.querySelector("#tfs-bar-hit").addEventListener("click", (e) => {
        const dur = Spicetify.Player?.getDuration?.() || 0;
        if (dur <= 0) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
        Spicetify.Player?.seek?.(Math.round(frac * dur));
        updateTimeline();
      });
      return el;
    }

    function updateTimeline() {
      if (!open || !el) return;
      const pos = Spicetify.Player?.getProgress?.() || 0;
      const dur = Spicetify.Player?.getDuration?.() || 0;
      const playing = Boolean(Spicetify.Player?.isPlaying?.());
      el.querySelector("#tfs-elapsed").textContent = fmtTime(pos);
      el.querySelector("#tfs-remain").textContent = dur > 0 ? `-${fmtTime(Math.max(0, dur - pos))}` : "-0:00";
      const pct = dur > 0 ? Math.max(0, Math.min(100, (pos / dur) * 100)) : 0;
      el.querySelector("#tfs-bar-fill").style.width = `${pct.toFixed(2)}%`;
      el.querySelector("#tfs-play").innerHTML = playing ? SVG_PAUSE : SVG_PLAY;
    }

    async function refresh() {
      if (!open || !el) return;
      const tr = getCurrentTrack();
      const mot = coverEngine.getMotion();

      if (tr) {
        el.querySelector("#tfs-title").textContent = tr.title || "Spotify";
        const subText = tr.album && tr.album.toLowerCase() !== tr.title.toLowerCase()
          ? `${tr.artist} — ${tr.album}`
          : (tr.artist || "");
        el.querySelector("#tfs-sub").textContent = subText;
        el.querySelector("#tfs-ll-pill").style.display = state.lossless.active ? "inline-block" : "none";

        const covUrl = mot.hdCover || (await coverEngine.getHdCover(tr)) || tr.cover;
        const imgEl = el.querySelector("#tfs-cover");
        const bgImg = el.querySelector("#tfs-bg-img");
        if (covUrl) {
          if (imgEl.src !== covUrl) imgEl.src = covUrl;
          if (bgImg.src !== covUrl) bgImg.src = covUrl;
        }

        const rgb = coverEngine.getRgb();
        el.querySelector("#tfs-bg-wash").style.background =
          `radial-gradient(ellipse at 30% 42%, rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.22), rgba(5,10,22,0.58) 78%)`;

        // 1080p VP8 WebM animated artwork on the left square stage
        const covVid = el.querySelector("#tfs-cover-vid");
        const wantCovVid = local.animatedArtwork ? (mot.squareMp4 || mot.tallMp4) : "";
        if (wantCovVid) {
          if (lastCovSrc !== wantCovVid) {
            lastCovSrc = wantCovVid;
            covVid.style.opacity = "0";
            covVid.src = wantCovVid;
            covVid.onloadeddata = () => { covVid.style.opacity = "1"; };
            covVid.onplaying = () => { covVid.style.opacity = "1"; };
            covVid.play().catch(() => {});
          } else if (covVid.paused) {
            covVid.play().catch(() => {});
          }
        } else if (lastCovSrc) {
          lastCovSrc = ""; covVid.pause(); covVid.removeAttribute("src"); covVid.load(); covVid.style.opacity = "0";
        }

        // Animated blurred wallpaper video in background
        const bgVid = el.querySelector("#tfs-bg-vid");
        const wantBgVid = local.animatedWallpaper ? (mot.tallMp4 || mot.squareMp4) : "";
        if (wantBgVid) {
          if (lastBgSrc !== wantBgVid) {
            lastBgSrc = wantBgVid;
            bgVid.src = wantBgVid;
            bgVid.style.display = "block";
            bgImg.style.display = "none";
            bgVid.play().catch(() => {});
          } else if (bgVid.paused) {
            bgVid.play().catch(() => {});
          }
        } else {
          if (lastBgSrc) { lastBgSrc = ""; bgVid.pause(); bgVid.removeAttribute("src"); bgVid.load(); }
          bgVid.style.display = "none";
          bgImg.style.display = "block";
        }
      }

      updateTimeline();
      updateLyric();
    }

    function updateLyric() {
      if (!open || !el) return;
      const all = lyricsEngine.getLines();
      const idx = lyricsEngine.getActiveIdx();
      const col = el.querySelector("#tfs-lyrics-col");

      el.classList.toggle("no-lyrics", !all.length);
      if (!all.length) {
        if (renderedLinesSig) { renderedLinesSig = ""; col.innerHTML = ""; }
        return;
      }

      // Rebuild lyrics list only when song lines or romanize/translate content changes
      const sig = `${all.length}|${all[0]?.text || ""}|${local.lyricsRomanize ? 1 : 0}|${local.lyricsTranslate ? 1 : 0}|${all[0]?.rom || ""}|${all[0]?.trans || ""}`;
      if (sig !== renderedLinesSig) {
        renderedLinesSig = sig;
        lastScrolledIdx = -999;
        col.innerHTML = all.map((ln, i) => {
          const romHtml = (local.lyricsRomanize && ln.rom) ? `<div class="tfs-line-rom">${escHtml(ln.rom)}</div>` : "";
          const trHtml = (local.lyricsTranslate && ln.trans) ? `<div class="tfs-line-tr">${escHtml(ln.trans)}</div>` : "";
          return `<div class="tfs-line" data-i="${i}" data-ms="${Math.round(ln.ms)}"><div class="tfs-line-main">${escHtml(ln.text)}</div>${romHtml}${trHtml}</div>`;
        }).join("");
        col.querySelectorAll(".tfs-line").forEach((node) => {
          node.addEventListener("click", () => {
            const ms = Number(node.dataset.ms || 0);
            Spicetify.Player?.seek?.(ms);
            updateTimeline();
          });
        });
      }

      const effIdx = idx >= 0 ? idx : 0;
      const nodes = col.children;
      for (let i = 0; i < nodes.length; i++) {
        const nd = nodes[i];
        nd.classList.toggle("active", i === effIdx);
        nd.classList.toggle("past", i < effIdx);
        nd.classList.toggle("far", Math.abs(i - effIdx) >= 3);
      }

      if (effIdx !== lastScrolledIdx && nodes[effIdx]) {
        lastScrolledIdx = effIdx;
        const target = nodes[effIdx];
        const scrollTop = Math.max(0, target.offsetTop - col.clientHeight * 0.30);
        col.scrollTo({ top: scrollTop, behavior: "smooth" });
      }
    }

    function setOpen(next) {
      build();
      open = next;
      el.style.display = open ? "flex" : "none";
      lyricsEngine.renderOverlay();
      if (open) {
        renderedLinesSig = "";
        lastScrolledIdx = -999;
        bumpIdle();
        lyricsEngine.loadForTrack(getCurrentTrack(), false);
        refresh();
        if (!timer) timer = setInterval(refresh, 1600);
        if (!progTimer) progTimer = setInterval(updateTimeline, 250);
        try { document.documentElement.requestFullscreen?.(); } catch {}
      } else {
        if (timer) { clearInterval(timer); timer = null; }
        if (progTimer) { clearInterval(progTimer); progTimer = null; }
        if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
        el.querySelectorAll("video").forEach((v) => { try { v.pause(); } catch {} });
        try { if (document.fullscreenElement) document.exitFullscreen?.(); } catch {}
      }
    }

    return { setOpen, refresh, updateLyric, isOpen: () => open };
  })();

  // =========================================================================
  // ANIMATED FLOATING MINI-BAR (Always-on-Top Document Picture-in-Picture + In-App Fallback)
  // Displays looping Apple Music / Spotify Canvas video artwork + HD cover + lyrics + controls!
  // =========================================================================
  const floatingPipBar = (() => {
    let pipWin = null;
    let fallbackEl = null;
    let fallbackShadow = null;
    let tickTimer = null;
    let lastVidUrl = "", lastBgUrl = "";

    const PIP_CSS = `
      * { box-sizing:border-box; margin:0; padding:0; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; user-select:none; }
      body { background:#0c0e14; color:#fff; overflow:hidden; width:100vw; height:100vh; }
      .wrap { position:relative; width:100%; height:100%; display:flex; align-items:center; gap:12px; padding:12px 14px 16px; overflow:hidden; }
      .bg-layer { position:absolute; inset:0; z-index:0; overflow:hidden; }
      .bg-layer video, .bg-layer img { width:100%; height:100%; object-fit:cover; transform:scale(1.22); filter:blur(22px) saturate(175%) brightness(0.42); }
      .bg-tint { position:absolute; inset:0; background:linear-gradient(125deg, rgba(16,18,26,0.52), rgba(8,10,16,0.78)); }
      .art { position:relative; z-index:2; width:74px; height:74px; border-radius:14px; overflow:hidden; flex-shrink:0; box-shadow:0 8px 24px rgba(0,0,0,0.55); border:1px solid rgba(255,255,255,0.18); background:#181b24; }
      .art img, .art video { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; }
      .art video { opacity:0; transition:opacity 280ms ease; }
      .art video.ready { opacity:1; }
      .info { position:relative; z-index:2; flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; }
      .title-row { display:flex; align-items:center; gap:6px; min-width:0; }
      .title { font-size:14px; font-weight:750; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .pill { font-size:9px; font-weight:800; padding:2px 6px; border-radius:99px; background:linear-gradient(135deg,#1ed760,#38bdf8); color:#04120a; flex-shrink:0; display:none; }
      .artist { font-size:11.5px; color:rgba(255,255,255,0.72); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .lyric { font-size:11px; color:#93c5fd; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-height:15px; margin-top:2px; }
      .ctrls { position:relative; z-index:2; display:flex; align-items:center; gap:6px; flex-shrink:0; }
      .btn { width:30px; height:30px; border-radius:50%; border:1px solid rgba(255,255,255,0.14); background:rgba(255,255,255,0.10); color:#fff; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:12px; transition:all 120ms; }
      .btn:hover { background:rgba(255,255,255,0.22); transform:scale(1.06); }
      .btn-play { width:34px; height:34px; background:#1ed760; color:#04120a; border-color:transparent; font-weight:800; font-size:13px; }
      .prog { position:absolute; left:14px; right:14px; bottom:7px; height:4px; border-radius:99px; background:rgba(255,255,255,0.16); overflow:hidden; z-index:2; }
      .prog-fill { height:100%; width:0%; border-radius:99px; background:linear-gradient(90deg,#1ed760,#38bdf8); transition:width 350ms linear; }
    `;

    function getRootDoc() {
      if (pipWin && !pipWin.closed) return pipWin.document;
      if (fallbackEl && document.body.contains(fallbackEl) && fallbackShadow) return fallbackShadow;
      return null;
    }

    function buildInnerHtml() {
      return `
        <div class="wrap">
          <div class="bg-layer">
            <img id="tp-bg-img" src=""/>
            <video id="tp-bg-vid" autoplay loop muted playsinline style="display:none"></video>
            <div class="bg-tint"></div>
          </div>
          <div class="art">
            <img id="tp-cov-img" src=""/>
            <video id="tp-cov-vid" autoplay loop muted playsinline></video>
          </div>
          <div class="info">
            <div class="title-row"><span id="tp-title" class="title">Spotify</span><span id="tp-ll" class="pill">LOSSLESS</span></div>
            <div id="tp-artist" class="artist"></div>
            <div id="tp-lyric" class="lyric"></div>
          </div>
          <div class="ctrls">
            <button id="tp-prev" class="btn" title="Previous"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2.2v12H6V6zm3.5 6l9.5 6.5V5.5L9.5 12z"/></svg></button>
            <button id="tp-play" class="btn btn-play" title="Play / Pause"><svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M7.5 4.8l12.2 7.2-12.2 7.2V4.8z"/></svg></button>
            <button id="tp-next" class="btn" title="Next"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M15.8 6H18v12h-2.2V6zM5 18.5L14.5 12 5 5.5v13z"/></svg></button>
          </div>
          <div class="prog"><div id="tp-prog" class="prog-fill"></div></div>
        </div>
      `;
    }

    function bindTransport(root) {
      root.querySelector("#tp-prev")?.addEventListener("click", () => Spicetify.Player?.back?.());
      root.querySelector("#tp-play")?.addEventListener("click", () => Spicetify.Player?.togglePlay?.());
      root.querySelector("#tp-next")?.addEventListener("click", () => Spicetify.Player?.next?.());
    }

    function updateLyric() {
      const root = getRootDoc();
      if (!root) return;
      const el = root.querySelector("#tp-lyric");
      if (el) el.textContent = lyricsEngine.currentLine() || (state.motion.source ? `✦ ${state.motion.source}` : "");
    }

    function refresh() {
      const root = getRootDoc();
      if (!root) return;
      const tr = getCurrentTrack();
      const mot = coverEngine.getMotion();
      if (tr) {
        const tEl = root.querySelector("#tp-title");
        const aEl = root.querySelector("#tp-artist");
        const pBtn = root.querySelector("#tp-play");
        const prEl = root.querySelector("#tp-prog");
        const llEl = root.querySelector("#tp-ll");
        if (tEl) tEl.textContent = tr.title || "Spotify";
        if (aEl) aEl.textContent = tr.artist || "";
        if (pBtn) pBtn.innerHTML = tr.isPlaying
          ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/></svg>'
          : '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M7.5 4.8l12.2 7.2-12.2 7.2V4.8z"/></svg>';
        if (prEl && tr.durationMs > 0) prEl.style.width = `${Math.max(0, Math.min(100, (tr.positionMs / tr.durationMs) * 100)).toFixed(1)}%`;
        if (llEl) llEl.style.display = state.lossless.active ? "inline-block" : "none";

        const covUrl = mot.hdCover || tr.cover || "";
        const covImg = root.querySelector("#tp-cov-img");
        const bgImg = root.querySelector("#tp-bg-img");
        if (covUrl) {
          if (covImg && covImg.src !== covUrl) covImg.src = covUrl;
          if (bgImg && bgImg.src !== covUrl) bgImg.src = covUrl;
        }

        const wantVid = local.animatedArtwork ? (mot.squareMp4 || mot.tallMp4) : "";
        const covVid = root.querySelector("#tp-cov-vid");
        if (covVid) {
          if (wantVid) {
            if (lastVidUrl !== wantVid || covVid.getAttribute("src") !== wantVid) {
              lastVidUrl = wantVid;
              covVid.classList.remove("ready");
              covVid.src = wantVid;
              covVid.onloadeddata = () => covVid.classList.add("ready");
              covVid.onplaying = () => covVid.classList.add("ready");
              covVid.play().catch(() => {});
            }
          } else {
            lastVidUrl = "";
            covVid.classList.remove("ready");
            if (covVid.getAttribute("src")) { covVid.pause(); covVid.removeAttribute("src"); covVid.load(); }
          }
        }

        const wantBg = local.animatedWallpaper ? (mot.tallMp4 || mot.squareMp4) : "";
        const bgVid = root.querySelector("#tp-bg-vid");
        if (bgVid) {
          if (wantBg) {
            if (lastBgUrl !== wantBg || bgVid.getAttribute("src") !== wantBg) {
              lastBgUrl = wantBg;
              bgVid.src = wantBg;
              bgVid.style.display = "block";
              if (bgImg) bgImg.style.display = "none";
              bgVid.play().catch(() => {});
            }
          } else {
            lastBgUrl = "";
            bgVid.style.display = "none";
            if (bgImg) bgImg.style.display = "block";
            if (bgVid.getAttribute("src")) { bgVid.pause(); bgVid.removeAttribute("src"); bgVid.load(); }
          }
        }
      }
      updateLyric();
    }

    function startTimer() {
      if (!tickTimer) tickTimer = setInterval(refresh, 500);
    }

    function stopTimer() {
      if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
    }

    function close() {
      stopTimer();
      lastVidUrl = ""; lastBgUrl = "";
      if (pipWin && !pipWin.closed) { try { pipWin.close(); } catch {} }
      pipWin = null;
      if (fallbackEl) { fallbackEl.remove(); fallbackEl = null; fallbackShadow = null; }
    }

    async function open() {
      close();
      // Preferred: Chromium Document Picture-in-Picture (true Always-on-Top OS floating window with live <video>!)
      if (window.documentPictureInPicture?.requestWindow) {
        try {
          pipWin = await window.documentPictureInPicture.requestWindow({ width: 436, height: 112 });
          pipWin.document.title = "Taurus Animated Mini-Bar";
          const st = pipWin.document.createElement("style");
          st.textContent = PIP_CSS;
          pipWin.document.head.appendChild(st);
          pipWin.document.body.innerHTML = buildInnerHtml();
          bindTransport(pipWin.document);
          pipWin.addEventListener("pagehide", () => { pipWin = null; stopTimer(); safeRenderPanel(); });
          refresh();
          startTimer();
          safeRenderPanel();
          return;
        } catch {}
      }

      // Clean fallback: draggable floating glass bar inside Spotify window
      fallbackEl = document.createElement("div");
      fallbackEl.id = "taurus-floating-bar";
      fallbackEl.style.cssText =
        "position:fixed;right:22px;top:72px;width:430px;height:108px;border-radius:18px;overflow:hidden;z-index:999990;" +
        "box-shadow:0 18px 48px rgba(0,0,0,0.65);border:1px solid rgba(255,255,255,0.16);cursor:grab;";
      const shadow = fallbackEl.attachShadow({ mode: "open" });
      fallbackShadow = shadow;
      shadow.innerHTML = `<style>${PIP_CSS} .close-x{position:absolute;top:5px;right:8px;z-index:5;background:none;border:none;color:rgba(255,255,255,0.55);cursor:pointer;font-size:12px}</style>` +
        `<button class="close-x" id="tp-x">✕</button>` + buildInnerHtml();
      document.body.appendChild(fallbackEl);
      shadow.querySelector("#tp-x")?.addEventListener("click", () => { close(); safeRenderPanel(); });
      bindTransport(shadow);

      // Drag support
      let dx = 0, dy = 0, moving = false;
      fallbackEl.addEventListener("pointerdown", (e) => {
        if (e.composedPath().some((n) => n?.tagName === "BUTTON")) return;
        moving = true;
        const r = fallbackEl.getBoundingClientRect();
        dx = e.clientX - r.left; dy = e.clientY - r.top;
        fallbackEl.style.right = "auto";
        fallbackEl.style.left = r.left + "px";
        fallbackEl.style.top = r.top + "px";
      });
      window.addEventListener("pointermove", (e) => {
        if (!moving || !fallbackEl) return;
        fallbackEl.style.left = Math.max(8, Math.min(window.innerWidth - 440, e.clientX - dx)) + "px";
        fallbackEl.style.top = Math.max(8, Math.min(window.innerHeight - 120, e.clientY - dy)) + "px";
      });
      window.addEventListener("pointerup", () => { moving = false; });

      refresh();
      startTimer();
      safeRenderPanel();
    }

    return { open, close, refresh, updateLyric, isOpen: () => Boolean((pipWin && !pipWin.closed) || fallbackEl) };
  })();

  // =========================================================================
  // SILKY 60 FPS LIVE VISUALIZER (requestAnimationFrame + 35 Hz Spectrum Poll)
  // + Live LUFS / True Peak / BPM / Silence / RGB Beat Feed
  // =========================================================================
  const visualizer = (() => {
    let canvas = null, ctx = null, pollTimer = null, rafId = 0, inFlight = false;
    let cachedAccent = "#1ed760", wasIdleCleared = false, lastFrameTs = 0, lastMeterUiTs = 0;
    const targetBands = new Float32Array(32);
    const smooth = new Float32Array(32);
    const peaks = new Float32Array(32);
    let latestWave = [];
    let smoothVuL = 0, smoothVuR = 0, peakVuL = 0, peakVuR = 0;

    function refreshAccent() {
      const v = getComputedStyle(document.documentElement).getPropertyValue("--spice-button").trim();
      if (v) cachedAccent = v;
    }

    function ensureCanvas() {
      if (canvas && document.body.contains(canvas)) return canvas;
      canvas = document.createElement("canvas");
      canvas.id = VIZ_ID;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(480 * dpr);
      canvas.height = Math.round(36 * dpr);
      canvas.style.cssText =
        "position:fixed;left:50%;transform:translateX(-50%);bottom:0;width:min(480px,44vw);height:36px;pointer-events:none;z-index:9999;opacity:0.92;will-change:transform;contain:strict;";
      document.body.appendChild(canvas);
      ctx = canvas.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      refreshAccent();
      return canvas;
    }

    function needSpectrumPolling() {
      return state.connected && (
        local.visualizer ||
        (isOpen && (activeTab === "dj" || activeTab === "lyrics")) ||
        state.config.trimSilenceEnabled ||
        (local.rgb?.enabled && local.rgb?.mode === "beat")
      );
    }

    async function pollSpectrum() {
      if (!state.connected) return;
      if (document.hidden || !window.Spicetify?.Player?.isPlaying?.()) {
        targetBands.fill(0);
        latestWave = [];
        return;
      }
      if (inFlight) return;
      inFlight = true;
      try {
        const res = await fetch(`${API}/api/spectrum`, { cache: "no-store" });
        if (!res.ok) return;
        const d = await res.json();
        state.meters = {
          rms: d.rms || 0, peak: d.peak || 0, vuL: d.vuL || 0, vuR: d.vuR || 0,
          lufs: d.lufs ?? -70, truePeakDb: d.truePeakDb ?? -90,
          bpm: d.bpm || 0, silenceSec: d.silenceSec || 0, duckGain: d.duckGain ?? 1,
        };
        const bands = d.bands || [];
        for (let i = 0; i < 32; i++) targetBands[i] = Number(bands[i] || 0);
        if (Array.isArray(d.waveform)) latestWave = d.waveform;
        if (local.rgb?.enabled && local.rgb?.mode === "beat") {
          const bass = (targetBands[0] + targetBands[1] + targetBands[2]) / 3;
          coverEngine.pushRgbColor(bass);
        }
        const now = performance.now();
        if (isOpen && activeTab === "dj" && now - lastMeterUiTs > 320) {
          lastMeterUiTs = now;
          updateLivePanelIndicators();
        }
      } catch {} finally { inFlight = false; }
    }

    function drawFrame(ts) {
      if (!local.visualizer || !state.connected) {
        rafId = 0;
        if (canvas) canvas.style.display = "none";
        return;
      }
      rafId = requestAnimationFrame(drawFrame);

      if (document.hidden || !window.Spicetify?.Player?.isPlaying?.()) {
        if (ctx && !wasIdleCleared) {
          ctx.clearRect(0, 0, 480, 36);
          smooth.fill(0); peaks.fill(0); smoothVuL = 0; smoothVuR = 0;
          wasIdleCleared = true;
        }
        return;
      }

      wasIdleCleared = false;
      ensureCanvas();
      canvas.style.display = "block";

      const dt = lastFrameTs ? Math.min(0.05, Math.max(0.004, (ts - lastFrameTs) / 1000)) : 0.016;
      lastFrameTs = ts;
      const attack = 1 - Math.exp(-dt * 34);
      const decay = 1 - Math.exp(-dt * 12);
      const peakFall = dt * 0.52;

      const w = 480, h = 36;
      ctx.clearRect(0, 0, w, h);
      const mode = local.vizMode || "bars";

      if (mode === "scope" && latestWave.length > 1) {
        const grad = ctx.createLinearGradient(0, 0, w, 0);
        grad.addColorStop(0, "#1ed760"); grad.addColorStop(0.5, "#38bdf8"); grad.addColorStop(1, "#a78bfa");
        ctx.strokeStyle = grad;
        ctx.lineWidth = 2.2;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        for (let i = 0; i < latestWave.length; i++) {
          const x = (i / (latestWave.length - 1)) * w;
          const y = h * 0.5 - Math.max(-1, Math.min(1, latestWave[i])) * (h * 0.44);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      } else if (mode === "vu") {
        const tL = Math.max(0, Math.min(1, state.meters.vuL || 0));
        const tR = Math.max(0, Math.min(1, state.meters.vuR || 0));
        smoothVuL += (tL - smoothVuL) * (tL > smoothVuL ? attack : decay);
        smoothVuR += (tR - smoothVuR) * (tR > smoothVuR ? attack : decay);
        peakVuL = Math.max(smoothVuL, Math.max(0, peakVuL - peakFall));
        peakVuR = Math.max(smoothVuR, Math.max(0, peakVuR - peakFall));

        const drawVu = (y, label, lvl, pk) => {
          const trackX = 24, trackW = w - 34;
          ctx.fillStyle = "rgba(255,255,255,0.14)";
          ctx.fillRect(trackX, y, trackW, 10);
          const fw = Math.max(2, trackW * lvl);
          const grad = ctx.createLinearGradient(trackX, 0, trackX + trackW, 0);
          grad.addColorStop(0, "#1ed760"); grad.addColorStop(0.72, "#facc15"); grad.addColorStop(1, "#ef4444");
          ctx.fillStyle = grad;
          ctx.fillRect(trackX, y, fw, 10);
          if (pk > 0.02) {
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(trackX + trackW * pk - 2, y, 2, 10);
          }
          ctx.fillStyle = "#fff"; ctx.font = "bold 10px sans-serif"; ctx.fillText(label, 6, y + 9);
        };
        drawVu(5, "L", smoothVuL, peakVuL);
        drawVu(20, "R", smoothVuR, peakVuR);
      } else {
        const n = 32;
        const slot = w / n;
        const bw = Math.max(4, slot - 4);
        const grad = ctx.createLinearGradient(0, h, 0, 2);
        grad.addColorStop(0, cachedAccent);
        grad.addColorStop(0.65, "#22d3ee");
        grad.addColorStop(1, "#e0f2fe");

        for (let i = 0; i < n; i++) {
          const t = Math.max(0, Math.min(1, targetBands[i]));
          smooth[i] += (t - smooth[i]) * (t > smooth[i] ? attack : decay);
          peaks[i] = Math.max(smooth[i], Math.max(0, peaks[i] - peakFall));

          const bh = Math.max(2, smooth[i] * (h - 5));
          const x = i * slot + 2;
          ctx.fillStyle = grad;
          ctx.globalAlpha = 0.48 + smooth[i] * 0.52;
          if (mode === "mirror") {
            ctx.fillRect(x, (h - bh) * 0.5, bw, bh);
          } else {
            ctx.fillRect(x, h - bh, bw, bh);
            // Floating peak-hold cap
            if (peaks[i] > 0.04) {
              const py = Math.max(1, h - peaks[i] * (h - 5) - 2);
              ctx.globalAlpha = 0.92;
              ctx.fillStyle = "#ffffff";
              ctx.fillRect(x, py, bw, 2);
            }
          }
        }
        ctx.globalAlpha = 1;
      }
    }

    let currentPollMs = 0;
    function sync() {
      const want = needSpectrumPolling();
      const desiredMs = local.visualizer ? 28 : 320;
      if (want) {
        refreshAccent();
        if (!pollTimer || currentPollMs !== desiredMs) {
          if (pollTimer) clearInterval(pollTimer);
          currentPollMs = desiredMs;
          pollTimer = setInterval(pollSpectrum, desiredMs);
        }
        if (local.visualizer && !rafId) {
          lastFrameTs = 0;
          rafId = requestAnimationFrame(drawFrame);
        }
      } else {
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; currentPollMs = 0; inFlight = false; }
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        if (canvas) canvas.style.display = "none";
      }
    }

    return { sync, refreshAccent };
  })();

  // --- 04_ui_panel.js ---
  // =========================================================================
  // 8-TAB LIQUID GLASS CONTROL PANEL UI (v3.1 — 100% English, Scroll-Safe)
  // =========================================================================
  const ICON_SVG =
    '<svg role="img" height="16" width="16" viewBox="0 0 16 16" fill="currentColor">' +
    '<circle cx="8" cy="8" r="2.1"/>' +
    '<path d="M5.1 5.1a4.1 4.1 0 0 0 0 5.8l.9-.9a2.8 2.8 0 0 1 0-4zM10.9 5.1l-.9.9a2.8 2.8 0 0 1 0 4l.9.9a4.1 4.1 0 0 0 0-5.8z"/>' +
    '<path d="M2.9 2.9a7.2 7.2 0 0 0 0 10.2l.9-.9a5.9 5.9 0 0 1 0-8.4zM13.1 2.9l-.9.9a5.9 5.9 0 0 1 0 8.4l.9.9a7.2 7.2 0 0 0 0-10.2z" opacity="0.65"/>' +
    "</svg>";

  function activeFeatureNames() {
    const c = state.config;
    const out = [];
    if (state.lossless.active) out.push("Lossless");
    if (state.system.recording) out.push("REC");
    if (!c.masterEnabled) return out.length ? out : ["Bypass"];
    if (c.reverbEnabled) out.push("Reverb");
    if (c.vocalEnabled) out.push(c.vocalLevel < 50 ? "Karaoke" : c.vocalLevel > 150 ? "Acapella" : "Vocal");
    if (c.pitchEnabled) out.push("Pitch");
    if (c.spatialEnabled) out.push("Spatial");
    if (c.crossfeedEnabled) out.push("BS2B");
    if (c.bassEnabled || c.subBassEnabled) out.push("Bass");
    if (c.eqEnabled) out.push("EQ");
    if (c.lofiEnabled) out.push("Lo-Fi");
    if (c.pan8DEnabled) out.push("8D");
    if (c.convolverEnabled && c.convolverFile) out.push("HRIR");
    if (local.ambientEnabled) out.push("Ambient");
    if (local.autoMixEnabled) out.push("AutoMix");
    if (c.webJamEnabled) out.push("Jam");
    return out;
  }

  function syncButton() {
    if (!playbarBtn) return;
    const active = activeFeatureNames();
    playbarBtn.active = Boolean(state.lossless.active || (state.connected && state.config.masterEnabled && active.length > 0) || local.ambientEnabled);
    playbarBtn.label = state.connected
      ? `Taurus Audio Suite v3.1 (${active.length ? active.join(" · ") : "Off"})`
      : "Taurus Suite v3.1 (Standalone Spicetify Mode)";
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent = `
      #${PANEL_ID} {
        position:fixed; right:18px; bottom:92px; width:476px; max-height:80vh;
        display:none; flex-direction:column; overflow:hidden;
        border-radius:20px; color:#f5f5f7; z-index:999999; user-select:none;
        font-family:var(--encore-body-font-stack,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);
        background:linear-gradient(155deg,rgba(24,26,34,0.94),rgba(11,12,17,0.97));
        backdrop-filter:blur(18px) saturate(160%); -webkit-backdrop-filter:blur(18px) saturate(160%);
        border:1px solid rgba(255,255,255,0.14);
        box-shadow:0 24px 64px rgba(0,0,0,0.65), inset 0 1px 0 rgba(255,255,255,0.14);
      }
      #${PANEL_ID}.open { display:flex; animation:tsFade 130ms ease-out; }
      @keyframes tsFade { from { opacity:0; transform:translateY(8px) scale(0.985);} to { opacity:1; transform:none; } }
      .ts-head { display:flex; align-items:center; justify-content:space-between; padding:13px 16px 9px; gap:8px; }
      .ts-title-row { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
      .ts-title { font-size:15px; font-weight:750; color:#fff; }
      .ts-badge-ll { font-size:9.5px; font-weight:800; letter-spacing:0.05em; padding:2px 6px; border-radius:6px; background:linear-gradient(135deg,#1ed760,#0ea5e9); color:#04120a; }
      .ts-badge-rec { font-size:9.5px; font-weight:800; padding:2px 6px; border-radius:6px; background:#ef4444; color:#fff; }
      .ts-sub { display:flex; align-items:center; gap:6px; font-size:11px; color:rgba(255,255,255,0.62); margin-top:2px; }
      .ts-dot { width:7px; height:7px; border-radius:50%; background:#f59e0b; flex-shrink:0; }
      .ts-dot.live { background:var(--spice-button,#1ed760); box-shadow:0 0 8px rgba(30,215,96,0.75); }
      .ts-tabs { display:grid; grid-template-columns:repeat(4,1fr); gap:4px; padding:0 12px 10px; border-bottom:1px solid rgba(255,255,255,0.09); }
      .ts-tab { padding:5px 4px; border-radius:9px; border:1px solid transparent; background:rgba(255,255,255,0.03); color:rgba(255,255,255,0.66); font-size:11px; font-weight:650; cursor:pointer; transition:all 110ms; }
      .ts-tab:hover { background:rgba(255,255,255,0.09); color:#fff; }
      .ts-tab.active { background:rgba(255,255,255,0.16); border-color:rgba(255,255,255,0.18); color:#fff; }
      .ts-body { padding:12px 15px 14px; overflow-y:auto; display:flex; flex-direction:column; gap:9px; }
      .ts-body::-webkit-scrollbar { width:5px; }
      .ts-body::-webkit-scrollbar-thumb { background:rgba(255,255,255,0.18); border-radius:99px; }
      .ts-card { background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.08); border-radius:13px; padding:10px 12px; display:flex; flex-direction:column; gap:7px; }
      .ts-row { display:flex; align-items:center; justify-content:space-between; gap:8px; }
      .ts-wrap { display:flex; flex-wrap:wrap; gap:5px; }
      .ts-label { font-size:12.5px; font-weight:650; color:#fff; }
      .ts-hint { font-size:11px; color:rgba(255,255,255,0.58); line-height:1.35; }
      .ts-preview { padding:8px 10px; border-radius:10px; background:rgba(0,0,0,0.34); border:1px solid rgba(255,255,255,0.09); min-height:38px; line-height:1.35; }
      .ts-sw { position:relative; width:40px; height:22px; border-radius:999px; background:rgba(255,255,255,0.16); border:1px solid rgba(255,255,255,0.12); cursor:pointer; padding:0; flex-shrink:0; transition:background 140ms; }
      .ts-sw.on { background:var(--spice-button,#1ed760); border-color:transparent; }
      .ts-sw::after { content:""; position:absolute; top:2px; left:2px; width:16px; height:16px; border-radius:50%; background:#fff; transition:transform 140ms; box-shadow:0 1px 4px rgba(0,0,0,0.4); }
      .ts-sw.on::after { transform:translateX(18px); }
      .ts-grid3 { display:grid; grid-template-columns:repeat(3,1fr); gap:5px; }
      .ts-grid4 { display:grid; grid-template-columns:repeat(4,1fr); gap:5px; }
      .ts-pill { background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.08); border-radius:9px; padding:5px 7px; text-align:left; cursor:pointer; color:rgba(255,255,255,0.88); font-size:11px; font-weight:600; transition:all 110ms; }
      .ts-pill:hover { background:rgba(255,255,255,0.13); }
      .ts-pill.sel { background:rgba(30,215,96,0.2); border-color:var(--spice-button,#1ed760); color:#fff; }
      .ts-pill small { display:block; font-size:9.5px; color:rgba(255,255,255,0.56); font-weight:500; }
      .ts-sl { display:flex; flex-direction:column; gap:3px; }
      .ts-sl-top { display:flex; justify-content:space-between; font-size:11.5px; color:rgba(255,255,255,0.84); }
      .ts-sl-top span:last-child { color:rgba(255,255,255,0.60); font-variant-numeric:tabular-nums; }
      .ts-range { -webkit-appearance:none; width:100%; height:4px; border-radius:99px; background:rgba(255,255,255,0.18); outline:none; cursor:pointer; }
      .ts-range::-webkit-slider-thumb { -webkit-appearance:none; width:13px; height:13px; border-radius:50%; background:#fff; border:2px solid var(--spice-button,#1ed760); }
      .ts-eq-rack { display:grid; grid-template-columns:repeat(15,1fr); gap:2px; align-items:end; padding:4px 0; }
      .ts-eq-col { display:flex; flex-direction:column; align-items:center; gap:3px; }
      .ts-eq-v { writing-mode:vertical-lr; direction:rtl; -webkit-appearance:slider-vertical; width:16px; height:80px; cursor:pointer; accent-color:var(--spice-button,#1ed760); }
      .ts-eq-col span { font-size:8.5px; color:rgba(255,255,255,0.55); }
      .ts-btn { font-size:11px; font-weight:650; padding:5px 9px; border-radius:8px; background:rgba(255,255,255,0.09); border:1px solid rgba(255,255,255,0.12); color:#fff; cursor:pointer; }
      .ts-btn:hover { background:rgba(255,255,255,0.18); }
      .ts-btn-pri { background:var(--spice-button,#1ed760); color:#04120a; border-color:transparent; font-weight:750; }
      .ts-btn-pri:hover { filter:brightness(1.08); background:var(--spice-button,#1ed760); }
      .ts-btn-danger { background:rgba(239,68,68,0.18); border-color:rgba(239,68,68,0.4); color:#fecaca; }
      .ts-sel-input { width:100%; padding:6px 9px; border-radius:8px; background:rgba(0,0,0,0.42); border:1px solid rgba(255,255,255,0.14); color:#fff; font-size:12px; outline:none; }
      .ts-url { font-family:monospace; font-size:11.5px; padding:6px 9px; border-radius:8px; background:rgba(30,215,96,0.13); border:1px solid rgba(30,215,96,0.36); color:#d8ffe5; word-break:break-all; cursor:pointer; }
      .ts-prog { width:100%; height:6px; border-radius:99px; background:rgba(255,255,255,0.12); overflow:hidden; }
      .ts-prog-bar { height:100%; background:linear-gradient(90deg,#1ed760,#38bdf8); transition:width 200ms; }
      .ts-ll-item { display:flex; align-items:center; justify-content:space-between; gap:6px; padding:6px 8px; border-radius:9px; background:rgba(255,255,255,0.045); border:1px solid rgba(255,255,255,0.07); }
      .ts-ll-item.active { border-color:var(--spice-button,#1ed760); background:rgba(30,215,96,0.12); }
      .ts-ll-name { font-size:11.5px; font-weight:600; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:240px; }
      .ts-ll-meta { font-size:10px; color:rgba(255,255,255,0.54); }
      .ts-foot { display:flex; align-items:center; justify-content:space-between; padding:8px 15px 11px; border-top:1px solid rgba(255,255,255,0.09); font-size:10.5px; color:rgba(255,255,255,0.54); }
      .ts-banner { padding:8px 10px; border-radius:10px; background:rgba(245,158,11,0.14); border:1px solid rgba(245,158,11,0.38); font-size:11px; color:#fde68a; line-height:1.35; }
    `;
    document.head.appendChild(s);
  }

  function makeToggle(isOn, onChange) {
    const b = document.createElement("button");
    b.className = "ts-sw" + (isOn ? " on" : "");
    b.addEventListener("click", () => onChange(!isOn));
    return b;
  }

  function makeSlider(label, val, min, max, step, fmtFn, onChange) {
    const wrap = document.createElement("div"); wrap.className = "ts-sl";
    const top = document.createElement("div"); top.className = "ts-sl-top";
    const lEl = document.createElement("span"); lEl.textContent = label;
    const vEl = document.createElement("span"); vEl.textContent = fmtFn(val);
    top.append(lEl, vEl);
    const inp = document.createElement("input");
    inp.className = "ts-range"; inp.type = "range";
    inp.min = String(min); inp.max = String(max); inp.step = String(step); inp.value = String(val);
    inp.addEventListener("pointerdown", () => { dragging = true; });
    const done = () => { dragging = false; };
    inp.addEventListener("pointerup", done); inp.addEventListener("pointercancel", done); inp.addEventListener("change", done);
    inp.addEventListener("input", () => { const nv = Number(inp.value); vEl.textContent = fmtFn(nv); onChange(nv); });
    wrap.append(top, inp);
    return wrap;
  }

  function makeOptRow(title, hint, isOn, onChange) {
    const row = document.createElement("div"); row.className = "ts-row";
    row.innerHTML = `<div style="min-width:0;flex:1"><div class="ts-label">${escHtml(title)}</div>${hint ? `<div class="ts-hint">${escHtml(hint)}</div>` : ""}</div>`;
    row.appendChild(makeToggle(isOn, onChange));
    return row;
  }

  function parseAutoEqText(txt) {
    const clean = txt.replace(/^GraphicEQ:\s*/i, "");
    const pts = [];
    for (const part of clean.split(";")) {
      const m = part.trim().match(/^([0-9.]+)\s+([-+]?[0-9.]+)/);
      if (m) pts.push({ f: parseFloat(m[1]), g: parseFloat(m[2]) });
    }
    if (pts.length < 2) return null;
    pts.sort((a, b) => a.f - b.f);
    return EQ_FREQS.map((freq) => {
      if (freq <= pts[0].f) return Math.max(-12, Math.min(12, pts[0].g));
      if (freq >= pts[pts.length - 1].f) return Math.max(-12, Math.min(12, pts[pts.length - 1].g));
      for (let i = 0; i < pts.length - 1; i++) {
        if (freq >= pts[i].f && freq <= pts[i + 1].f) {
          const t = (Math.log(freq) - Math.log(pts[i].f)) / Math.max(1e-6, Math.log(pts[i + 1].f) - Math.log(pts[i].f));
          return Math.max(-12, Math.min(12, Number((pts[i].g + t * (pts[i + 1].g - pts[i].g)).toFixed(1))));
        }
      }
      return 0;
    });
  }

  function buildPanel() {
    if (panelEl) return panelEl;
    panelEl = document.createElement("div");
    panelEl.id = PANEL_ID;
    panelEl.addEventListener("click", (e) => e.stopPropagation());
    document.body.appendChild(panelEl);
    document.addEventListener("click", () => { if (isOpen) setOpen(false); });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (fullscreenView.isOpen()) fullscreenView.setOpen(false);
        else if (isOpen) setOpen(false);
      } else if (e.shiftKey && e.key.toLowerCase() === "f" && !/^(INPUT|TEXTAREA)$/i.test(document.activeElement?.tagName || "")) {
        fullscreenView.setOpen(!fullscreenView.isOpen());
      }
    });
    return panelEl;
  }

  let creditsPreview = "";
  let historyQuery = "";

  function renderPanel(resetScroll = false) {
    buildPanel();
    const prevScroll = resetScroll ? 0 : (panelEl.querySelector(".ts-body")?.scrollTop || 0);
    const c = state.config;
    const t = state.telemetry;
    const ll = state.lossless;
    const sys = state.system;
    panelEl.innerHTML = "";

    // Header (uses live IDs so background polls NEVER reset panel scroll)
    const head = document.createElement("div"); head.className = "ts-head";
    const hLeft = document.createElement("div");
    const statusLabel = !state.connected
      ? "Standalone Spicetify Mode (install version.dll for WASAPI DSP & Lossless)"
      : t.hookInstalled && t.framesProcessed > 0
        ? `WASAPI · ${(t.sampleRate / 1000).toFixed(t.sampleRate % 1000 ? 1 : 0)} kHz · ${t.lastProcessUs} µs${sys.duckingActive ? " · DUCK" : ""}`
        : "WASAPI v3.1 ready (Spotify.exe only)";
    const llBadge = ll.active ? `<span class="ts-badge-ll">LOSSLESS ${ll.fileBitDepth || 16}b/${Math.round((ll.fileSampleRate || 44100) / 1000)}k</span>` : "";
    const recBadge = sys.recording ? `<span class="ts-badge-rec">REC ${Math.round(sys.recordSec)}s</span>` : "";
    hLeft.innerHTML =
      `<div class="ts-title-row"><span class="ts-title">Taurus Suite v3.1</span><span id="ts-live-badges" style="display:inline-flex;gap:5px">${llBadge}${recBadge}</span></div>` +
      `<div class="ts-sub"><span id="ts-live-dot" class="ts-dot ${state.connected && t.hookInstalled ? "live" : ""}"></span><span id="ts-live-sub">${escHtml(statusLabel)}</span></div>`;
    head.append(hLeft, makeToggle(c.masterEnabled, (v) => pushConfig({ masterEnabled: v })));
    panelEl.appendChild(head);

    // 8 Tabs
    const tabs = document.createElement("div"); tabs.className = "ts-tabs";
    const tabDefs = [
      ["reverb", "Reverb/FX"], ["spatial", "Spatial/EQ"], ["lossless", "Lossless"], ["ambient", "Ambient"],
      ["dj", "DJ/Play"], ["lyrics", "Lyrics/UI"], ["stats", "Stats/Lib"], ["system", "System"],
    ];
    for (const [id, label] of tabDefs) {
      const tb = document.createElement("button");
      tb.className = "ts-tab" + (activeTab === id ? " active" : "");
      tb.textContent = label;
      tb.addEventListener("click", () => {
        const changed = activeTab !== id;
        activeTab = id;
        visualizer.sync();
        if (id === "lossless" || id === "system") Promise.all([losslessMgr.refreshFiles(), losslessMgr.fetchSlsk()]).then(() => safeRenderPanel());
        if (id === "lyrics") lyricsEngine.loadForTrack(getCurrentTrack());
        renderPanel(changed);
      });
      tabs.appendChild(tb);
    }
    panelEl.appendChild(tabs);

    const body = document.createElement("div"); body.className = "ts-body";
    if (!state.connected && ["reverb", "spatial", "lossless", "system"].includes(activeTab)) {
      const WIN_INSTALL_CMD = "irm https://raw.githubusercontent.com/ChampagneLuk/Taurus-Suite/main/web-install.ps1 | iex";
      const bn = document.createElement("div"); bn.className = "ts-banner";
      bn.innerHTML = `<div style="margin-bottom:6px"><b>Standalone Spicetify Mode:</b> Native Windows WASAPI engine (<code>version.dll</code>) is not installed yet. Unlock Lossless FLAC, STFT Karaoke, 1080p Apple Music Animated Artworks, 60 FPS Visualizer, and GDI+ Mini-HUD in one PowerShell line (no Visual Studio required):</div>`;
      const bRow = document.createElement("div"); bRow.className = "ts-wrap";
      const bCopy = document.createElement("button"); bCopy.className = "ts-btn ts-btn-pri"; bCopy.textContent = "Copy 1-Line Windows Installer";
      bCopy.addEventListener("click", () => {
        navigator.clipboard?.writeText?.(WIN_INSTALL_CMD);
        Spicetify.showNotification?.("Copied PowerShell installer! Paste in Windows PowerShell to unlock Full Suite.");
      });
      const bRel = document.createElement("button"); bRel.className = "ts-btn"; bRel.textContent = "GitHub Releases";
      bRel.addEventListener("click", () => window.open("https://github.com/ChampagneLuk/Taurus-Suite/releases/latest", "_blank"));
      bRow.append(bCopy, bRel);
      bn.appendChild(bRow);
      body.appendChild(bn);
    }

    if (activeTab === "reverb") {
      // Instant DSP Snapshots (A/B)
      const cSnap = document.createElement("div"); cSnap.className = "ts-card";
      const sr = document.createElement("div"); sr.className = "ts-row";
      sr.innerHTML = `<span class="ts-label">Instant DSP Profiles (A/B)</span>`;
      const bSaveS = document.createElement("button"); bSaveS.className = "ts-btn"; bSaveS.textContent = "+ Save Current";
      bSaveS.addEventListener("click", () => {
        const nm = window.prompt("Profile name:");
        if (!nm) return;
        local.customSnapshots[nm.trim()] = { ...state.config };
        saveLocalPrefs(); renderPanel();
      });
      sr.appendChild(bSaveS); cSnap.appendChild(sr);
      const sWrap = document.createElement("div"); sWrap.className = "ts-wrap";
      for (const nm of Object.keys(getAllSnapshots())) {
        const b = document.createElement("button"); b.className = "ts-btn"; b.textContent = nm;
        b.addEventListener("click", () => applySnapshotByName(nm));
        sWrap.appendChild(b);
      }
      cSnap.appendChild(sWrap); body.appendChild(cSnap);

      // FDN Reverb (9 Taurus Presets)
      const cRev = document.createElement("div"); cRev.className = "ts-card";
      cRev.appendChild(makeOptRow("FDN Reverb (9 Taurus Presets)", "8-channel Hadamard Feedback Delay Network", c.reverbEnabled, (v) => pushConfig({ reverbEnabled: v })));
      const grid = document.createElement("div"); grid.className = "ts-grid3";
      for (const p of state.presets) {
        const b = document.createElement("button");
        b.className = "ts-pill" + (c.reverbPreset === p.index ? " sel" : "");
        b.innerHTML = `${escHtml(p.name)}<small>${p.mix}% · ${p.decay}s</small>`;
        b.addEventListener("click", () => pushConfig({ reverbPreset: p.index, reverbEnabled: true }));
        grid.appendChild(b);
      }
      cRev.append(grid,
        makeSlider("Amount", Math.round(c.reverbAmount), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ reverbAmount: v }, false)),
        makeSlider("Decay", Number(c.reverbDecayScale).toFixed(2), 0.3, 2.5, 0.05, (v) => `${Number(v).toFixed(2)}x`, (v) => pushConfig({ reverbDecayScale: v }, false)),
        makeSlider("Damping", Math.round(c.reverbDamping), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ reverbDamping: v }, false)),
        makeSlider("Width", Math.round(c.reverbWidth), 0, 150, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ reverbWidth: v }, false))
      );
      body.appendChild(cRev);

      // STFT Spectral Karaoke / Vocal Isolation (FIXED v3.1)
      const cVoc = document.createElement("div"); cVoc.className = "ts-card";
      cVoc.appendChild(makeOptRow(
        "Karaoke / Vocal Isolation (STFT Spectral)",
        "0% = Deep Karaoke (suppress vocals) · 100% = Normal · 200% = Acapella (isolate vocals)",
        c.vocalEnabled,
        (v) => pushConfig({ vocalEnabled: v })
      ));
      const vGrid = document.createElement("div"); vGrid.className = "ts-grid3";
      [["Karaoke 0%", 0, true], ["Normal 100%", 100, false], ["Acapella 200%", 200, true]].forEach(([lbl, lvl, en]) => {
        const b = document.createElement("button");
        b.className = "ts-pill" + ((en ? (c.vocalEnabled && Math.abs(c.vocalLevel - lvl) < 6) : !c.vocalEnabled) ? " sel" : "");
        b.textContent = lbl;
        b.addEventListener("click", () => pushConfig({ vocalEnabled: en, vocalLevel: lvl }));
        vGrid.appendChild(b);
      });
      cVoc.append(vGrid, makeSlider("Vocal Level", Math.round(c.vocalLevel), 0, 200, 1, (v) => {
        const r = Math.round(v);
        if (r <= 10) return `${r}% (Karaoke)`;
        if (r >= 190) return `${r}% (Acapella)`;
        return `${r}%`;
      }, (v) => pushConfig({ vocalLevel: v, vocalEnabled: true }, false)));
      body.appendChild(cVoc);

      // Pitch Shift (432 Hz, ±12 st) + Analog Varispeed FLAC
      const cPit = document.createElement("div"); cPit.className = "ts-card";
      cPit.appendChild(makeOptRow("Pitch Shift & Varispeed (432 Hz / Slowed / Nightcore)", "Real-time pitch shift + analog speed control for FLAC", c.pitchEnabled, (v) => pushConfig({ pitchEnabled: v })));
      const pBtns = document.createElement("div"); pBtns.className = "ts-grid4";
      [["440 Hz", 0, 1.0], ["432 Hz", -0.32, 1.0], ["Slowed", -2.0, 0.85], ["Nightcore", 3.0, 1.22]].forEach(([lbl, st, sp]) => {
        const b = document.createElement("button"); b.className = "ts-pill"; b.textContent = lbl;
        b.addEventListener("click", () => pushConfig({ pitchEnabled: st !== 0, pitchSemitones: st, losslessSpeed: sp }));
        pBtns.appendChild(b);
      });
      cPit.append(pBtns,
        makeSlider("Pitch (Semitones)", Number(c.pitchSemitones).toFixed(2), -12, 12, 0.05, (v) => `${v >= 0 ? "+" : ""}${Number(v).toFixed(2)} st`, (v) => pushConfig({ pitchSemitones: v, pitchEnabled: Math.abs(v) > 0.01 }, false)),
        makeSlider("Varispeed Rate (FLAC)", Number(c.losslessSpeed).toFixed(2), 0.5, 2.0, 0.02, (v) => `${Number(v).toFixed(2)}x`, (v) => pushConfig({ losslessSpeed: v }, false))
      );
      body.appendChild(cPit);

      // Vinyl / Analog Tape Lo-Fi + Manual DJ Filter
      const cLofi = document.createElement("div"); cLofi.className = "ts-card";
      cLofi.appendChild(makeOptRow("Vinyl / Analog Tape Lo-Fi", "Wow & flutter, tape warmth, and vinyl crackle", c.lofiEnabled, (v) => pushConfig({ lofiEnabled: v })));
      cLofi.append(
        makeSlider("Wow & Flutter", Math.round(c.lofiWowFlutter), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ lofiWowFlutter: v }, false)),
        makeSlider("Vinyl Crackle", Math.round(c.lofiCrackle), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ lofiCrackle: v }, false)),
        makeSlider("Tape Warmth", Math.round(c.lofiWarmth), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ lofiWarmth: v }, false)),
        makeSlider("Manual DJ Filter (LPF <-> HPF)", Number(c.djFilter).toFixed(2), -1, 1, 0.02, (v) => (Math.abs(v) < 0.03 ? "Off" : v < 0 ? `LPF ${Math.round(-v * 100)}%` : `HPF ${Math.round(v * 100)}%`), (v) => pushConfig({ djFilter: v }, false))
      );
      body.appendChild(cLofi);

    } else if (activeTab === "spatial") {
      // Spatial + Wide + BS2B + 8D
      const cSp = document.createElement("div"); cSp.className = "ts-card";
      cSp.append(
        makeOptRow("Spatial Audio", "Centered bass <180 Hz + all-pass depth + vocal focus", c.spatialEnabled, (v) => pushConfig({ spatialEnabled: v })),
        makeSlider("Width", Math.round(c.spatialWidth), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ spatialWidth: v }, false)),
        makeSlider("Depth", Math.round(c.spatialDepth), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ spatialDepth: v }, false)),
        makeSlider("Vocal Focus", Math.round(c.spatialVocalFocus), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ spatialVocalFocus: v }, false)),
        makeOptRow("BS2B Headphone Crossfeed", "Natural speaker-like stereo imaging on headphones", c.crossfeedEnabled, (v) => pushConfig({ crossfeedEnabled: v }))
      );
      const cg = document.createElement("div"); cg.className = "ts-grid3";
      ["Jan Meier", "Chu Moy", "Default"].forEach((nm, idx) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (c.crossfeedPreset === idx ? " sel" : ""); b.textContent = nm;
        b.addEventListener("click", () => pushConfig({ crossfeedPreset: idx, crossfeedEnabled: true }));
        cg.appendChild(b);
      });
      cSp.append(cg,
        makeOptRow("Stereo Widener (>150 Hz)", "", c.wideEnabled, (v) => pushConfig({ wideEnabled: v })),
        makeSlider("Wide Level", Math.round(c.wideLevel), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ wideLevel: v }, false)),
        makeOptRow("8D Orbit Audio", "", c.pan8DEnabled, (v) => pushConfig({ pan8DEnabled: v })),
        makeSlider("8D Orbit Speed", Number(c.pan8DSpeedHz).toFixed(2), 0.05, 1.5, 0.05, (v) => `${Number(v).toFixed(2)} Hz`, (v) => pushConfig({ pan8DSpeedHz: v }, false))
      );
      body.appendChild(cSp);

      // Enhancements
      const cEnh = document.createElement("div"); cEnh.className = "ts-card";
      cEnh.append(
        makeOptRow("Dynamic Bass Boost", "Clean 100 Hz low-shelf without clipping", c.bassEnabled, (v) => pushConfig({ bassEnabled: v })),
        makeSlider("Bass Gain", Number(c.bassGainDb).toFixed(1), 0, 12, 0.5, (v) => `+${Number(v).toFixed(1)} dB`, (v) => pushConfig({ bassGainDb: v }, false)),
        makeOptRow("Sub-Bass Synthesizer (MaxxBass)", "Generates deep 35–70 Hz sub-harmonics", c.subBassEnabled, (v) => pushConfig({ subBassEnabled: v })),
        makeSlider("Sub-Bass Level", Math.round(c.subBassLevel), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ subBassLevel: v }, false)),
        makeOptRow("Aural Exciter (Air Restorer)", "Restores sparkle >6 kHz on lossy streams", c.exciterEnabled, (v) => pushConfig({ exciterEnabled: v })),
        makeSlider("Exciter Drive", Math.round(c.exciterDrive), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ exciterDrive: v }, false)),
        makeOptRow("Vocal De-Esser (5–8 kHz)", "Tames harsh sibilance", c.deesserEnabled, (v) => pushConfig({ deesserEnabled: v })),
        makeSlider("De-Esser Amount", Math.round(c.deesserAmount), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ deesserAmount: v }, false)),
        makeSlider("Subsonic HPF Filter", Math.round(c.subsonicHz), 0, 80, 5, (v) => (v < 15 ? "Off" : `${Math.round(v)} Hz`), (v) => pushConfig({ subsonicHz: v < 15 ? 0 : v }, false)),
        makeOptRow("Analog Tube Warmth", "", c.tubeEnabled, (v) => pushConfig({ tubeEnabled: v })),
        makeSlider("Tube Drive", Number(c.tubeDriveDb).toFixed(1), 0, 12, 0.5, (v) => `${Number(v).toFixed(1)} dB`, (v) => pushConfig({ tubeDriveDb: v }, false))
      );
      body.appendChild(cEnh);

      // 15-Band EQ + AutoEq
      const cEq = document.createElement("div"); cEq.className = "ts-card";
      cEq.appendChild(makeOptRow("15-Band Parametric EQ + AutoEq", "", c.eqEnabled, (v) => pushConfig({ eqEnabled: v })));
      const pGrid = document.createElement("div"); pGrid.className = "ts-grid3";
      for (const [name, arr] of Object.entries(EQ_PRESETS)) {
        const b = document.createElement("button"); b.className = "ts-pill"; b.textContent = name;
        b.addEventListener("click", () => pushConfig({ eqEnabled: name !== "Flat", eqGains: [...arr] }));
        pGrid.appendChild(b);
      }
      cEq.appendChild(pGrid);
      const rack = document.createElement("div"); rack.className = "ts-eq-rack";
      const gains = Array.isArray(c.eqGains) && c.eqGains.length === 15 ? [...c.eqGains] : new Array(15).fill(0);
      for (let i = 0; i < 15; i++) {
        const col = document.createElement("div"); col.className = "ts-eq-col";
        const sl = document.createElement("input");
        sl.className = "ts-eq-v"; sl.type = "range"; sl.min = "-12"; sl.max = "12"; sl.step = "0.5"; sl.value = String(gains[i]);
        sl.addEventListener("pointerdown", () => { dragging = true; });
        sl.addEventListener("pointerup", () => { dragging = false; });
        sl.addEventListener("change", () => { dragging = false; });
        sl.addEventListener("input", () => { gains[i] = Number(sl.value); pushConfig({ eqEnabled: true, eqGains: [...gains] }, false); });
        const lb = document.createElement("span"); lb.textContent = EQ_LABELS[i];
        col.append(sl, lb); rack.appendChild(col);
      }
      const bAuto = document.createElement("button"); bAuto.className = "ts-btn"; bAuto.textContent = "Import AutoEq Curve (GraphicEQ: ...)";
      bAuto.addEventListener("click", () => {
        const pasted = window.prompt("Paste AutoEq curve (GraphicEQ: 20 -1.2; 40 0.5; ...):");
        if (!pasted) return;
        const mapped = parseAutoEqText(pasted);
        if (mapped) { pushConfig({ eqEnabled: true, eqGains: mapped }); Spicetify.showNotification?.("AutoEq curve applied"); }
        else Spicetify.showNotification?.("Unrecognized AutoEq format", true);
      });
      cEq.append(rack, bAuto); body.appendChild(cEq);

      // 7-Room HRIR Convolver + Dynamics + Channel Tools
      const cMast = document.createElement("div"); cMast.className = "ts-card";
      cMast.appendChild(makeOptRow("HRIR / Real Room Convolver (7 Rooms)", "%APPDATA%\\TaurusReverb\\ir", c.convolverEnabled, (v) => pushConfig({ convolverEnabled: v, convolverFile: c.convolverFile || state.irFiles[0] || "" })));
      const sel = document.createElement("select"); sel.className = "ts-sel-input";
      const o0 = document.createElement("option"); o0.value = ""; o0.textContent = "-- Select room / HRIR --"; sel.appendChild(o0);
      for (const fn of state.irFiles) {
        const o = document.createElement("option"); o.value = fn; o.textContent = fn;
        if (fn === c.convolverFile) o.selected = true; sel.appendChild(o);
      }
      sel.addEventListener("change", () => pushConfig({ convolverFile: sel.value, convolverEnabled: Boolean(sel.value) }));
      cMast.append(sel,
        makeSlider("Convolver Mix", Math.round(c.convolverMix), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ convolverMix: v }, false)),
        makeOptRow("Late-Night Compressor", "Lifts quiet passages and tames sudden peaks", c.nightModeEnabled, (v) => pushConfig({ nightModeEnabled: v })),
        makeSlider("Night Mode Strength", Math.round(c.nightModeAmount), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ nightModeAmount: v }, false)),
        makeOptRow("3-Band Multiband Compressor (Broadcast)", "Consistent mastering-style loudness density", c.multibandEnabled, (v) => pushConfig({ multibandEnabled: v })),
        makeSlider("Multiband Drive", Math.round(c.multibandDrive), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ multibandDrive: v }, false)),
        makeOptRow("Smart ReplayGain (Auto LUFS)", "Matches real loudness across Ogg and FLAC tracks", c.smartGainEnabled, (v) => pushConfig({ smartGainEnabled: v })),
        makeSlider("Target Loudness", Math.round(c.smartGainTargetLufs), -23, -8, 1, (v) => `${Math.round(v)} LUFS`, (v) => pushConfig({ smartGainTargetLufs: v }, false)),
        makeSlider("L / R Balance", Number(c.balance).toFixed(2), -1, 1, 0.02, (v) => (Math.abs(v) < 0.02 ? "Center" : v < 0 ? `L ${Math.round(-v * 100)}%` : `R ${Math.round(v * 100)}%`), (v) => pushConfig({ balance: v }, false)),
        makeSlider("Output Gain", Number(c.outputGainDb).toFixed(1), -12, 6, 0.5, (v) => `${v >= 0 ? "+" : ""}${Number(v).toFixed(1)} dB`, (v) => pushConfig({ outputGainDb: v }, false))
      );
      const chRow = document.createElement("div"); chRow.className = "ts-grid4";
      [["Mono", "monoMode"], ["Swap L/R", "swapLR"], ["Phase L", "invertPhaseL"], ["Phase R", "invertPhaseR"]].forEach(([lbl, key]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (c[key] ? " sel" : ""); b.textContent = lbl;
        b.addEventListener("click", () => pushConfig({ [key]: !c[key] }));
        chRow.appendChild(b);
      });
      cMast.appendChild(chRow); body.appendChild(cMast);

    } else if (activeTab === "lossless") {
      // Auto-Lossless FLAC Engine
      const cSt = document.createElement("div"); cSt.className = "ts-card";
      cSt.appendChild(makeOptRow("Auto-Lossless (FLAC / WAV)", "Automatically replaces Spotify PCM with local FLAC before DSP", local.autoLossless, (v) => {
        local.autoLossless = v; saveLocalPrefs(); if (v) losslessMgr.onSongChange(); else losslessMgr.stop(); renderPanel();
      }));
      const stMap = {
        idle: "Idle (play a track with a matching local FLAC or download one below)",
        capturing: `Capturing 3 s audio fingerprint to sync ${ll.file}...`,
        matching: `Cross-correlating position in ${ll.file}...`,
        playing: `ACTIVE · ${ll.file} (${ll.fileBitDepth}b/${(ll.fileSampleRate / 1000).toFixed(1)} kHz · match ${(ll.matchScore * 100).toFixed(1)}% · ${ll.replacedSec.toFixed(0)}s)`,
        no_match: ll.error || "Local FLAC did not match the playing track.",
        error: ll.error || "Lossless playback error.",
      };
      const stBox = document.createElement("div"); stBox.className = "ts-hint";
      stBox.style.color = ll.active ? "#86efac" : (ll.state === "error" || ll.state === "no_match") ? "#fca5a5" : "rgba(255,255,255,0.74)";
      stBox.textContent = stMap[ll.state] || ll.state;
      cSt.appendChild(stBox);
      if (ll.active || ll.state === "capturing" || ll.state === "matching") {
        const acts = document.createElement("div"); acts.className = "ts-row";
        const bStop = document.createElement("button"); bStop.className = "ts-btn ts-btn-danger"; bStop.textContent = "Stop Lossless";
        bStop.addEventListener("click", () => losslessMgr.stop());
        const bRe = document.createElement("button"); bRe.className = "ts-btn"; bRe.textContent = "Re-Anchor";
        bRe.addEventListener("click", () => { const cur = getCurrentTrack(); losslessMgr.attachFile(ll.file, cur ? cur.positionSec : -1); });
        acts.append(bStop, bRe); cSt.appendChild(acts);
      }
      body.appendChild(cSt);

      // Soulseek 1-Click + Batch Playlist Queue + Real Free Disk Readout
      const cDl = document.createElement("div"); cDl.className = "ts-card";
      const tr = getCurrentTrack();
      const job = state.slsk.job || {};
      const q = state.slsk.queue || {};
      const jobActive = ["searching", "queued", "downloading"].includes(job.state);
      const r1 = document.createElement("div"); r1.className = "ts-row";
      r1.innerHTML = `<div style="min-width:0;flex:1"><div class="ts-label">Soulseek FLAC Downloader</div><div class="ts-hint" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(tr?.rawTitle ? `${tr.artist} - ${tr.rawTitle}` : "No track playing")}</div></div>`;
      if (jobActive) {
        const bc = document.createElement("button"); bc.className = "ts-btn ts-btn-danger"; bc.textContent = "Cancel";
        bc.addEventListener("click", () => losslessMgr.cancelDownload()); r1.appendChild(bc);
      } else {
        const bg = document.createElement("button"); bg.className = "ts-btn ts-btn-pri"; bg.textContent = "Download FLAC";
        bg.disabled = !state.slsk.available || !state.slsk.configured || !tr?.rawTitle || tr.isEpisode;
        bg.style.opacity = bg.disabled ? "0.45" : "1";
        bg.addEventListener("click", () => losslessMgr.downloadCurrentTrack()); r1.appendChild(bg);
      }
      cDl.appendChild(r1);
      if (jobActive || job.state === "done" || job.state === "error") {
        const ji = document.createElement("div"); ji.className = "ts-hint";
        ji.style.color = job.state === "error" ? "#fca5a5" : job.state === "done" ? "#86efac" : "rgba(255,255,255,0.80)";
        ji.textContent = job.error || job.detail || job.state; cDl.appendChild(ji);
        if (jobActive) {
          const pr = document.createElement("div"); pr.className = "ts-prog";
          pr.innerHTML = `<div class="ts-prog-bar" style="width:${Math.max(6, Math.round((job.progress || 0) * 100))}%"></div>`;
          cDl.appendChild(pr);
        }
      }
      const qr = document.createElement("div"); qr.className = "ts-wrap";
      const bEnq = document.createElement("button"); bEnq.className = "ts-btn"; bEnq.textContent = "Queue Active Playlist (FLAC)";
      bEnq.disabled = !state.slsk.available || !state.slsk.configured;
      bEnq.addEventListener("click", () => losslessMgr.enqueueCurrentContext());
      qr.appendChild(bEnq);
      if (q.remaining > 0) {
        const bP = document.createElement("button"); bP.className = "ts-btn"; bP.textContent = q.paused ? "Resume Queue" : "Pause Queue";
        bP.addEventListener("click", () => losslessMgr.queueAction(q.paused ? "resume" : "pause"));
        const bC = document.createElement("button"); bC.className = "ts-btn ts-btn-danger"; bC.textContent = "Clear";
        bC.addEventListener("click", () => losslessMgr.queueAction("clear"));
        qr.append(bP, bC);
      }
      cDl.appendChild(qr);

      // Real disk space stats (never hardcoded 10 GB)
      const diskUsedStr = (q.diskUsedMb || 0) >= 1024 ? `${((q.diskUsedMb || 0) / 1024).toFixed(2)} GB` : `${Math.round(q.diskUsedMb || 0)} MB`;
      const freeStr = q.diskFreeGb > 0 ? `${Number(q.diskFreeGb).toFixed(1)} GB free / ${Number(q.diskTotalGb || 0).toFixed(0)} GB drive` : "Checking disk space...";
      const limitStr = local.slskMaxGb > 0 ? ` · Limit: ${local.slskMaxGb} GB` : " · Limit: Unlimited";
      const qi = document.createElement("div"); qi.className = "ts-hint";
      qi.textContent = (q.total > 0 ? `Queue: ${q.completed || 0}/${q.total || 0} done (${q.remaining || 0} left) · ` : "") +
        `Library: ${diskUsedStr} · Disk: ${freeStr}${limitStr}`;
      cDl.appendChild(qi);

      const qLimSel = document.createElement("select"); qLimSel.className = "ts-sel-input";
      [[0, "Download Quota: Unlimited (use real free disk space)"], [25, "Download Quota: 25 GB"], [50, "Download Quota: 50 GB"], [100, "Download Quota: 100 GB"]].forEach(([gb, lbl]) => {
        const o = document.createElement("option"); o.value = String(gb); o.textContent = lbl;
        if ((local.slskMaxGb || 0) === gb) o.selected = true;
        qLimSel.appendChild(o);
      });
      qLimSel.addEventListener("change", () => { local.slskMaxGb = Number(qLimSel.value); saveLocalPrefs(); renderPanel(); });
      cDl.appendChild(qLimSel);
      body.appendChild(cDl);

      // Soulseek Account
      const cAcc = document.createElement("div"); cAcc.className = "ts-card";
      if (state.slsk.configured) {
        const r = document.createElement("div"); r.className = "ts-row";
        r.innerHTML = `<div><div class="ts-label">Soulseek: ${escHtml(state.slsk.username)}</div><div class="ts-hint">Credentials encrypted with Windows DPAPI</div></div>`;
        const bo = document.createElement("button"); bo.className = "ts-btn ts-btn-danger"; bo.textContent = "Sign Out";
        bo.addEventListener("click", () => losslessMgr.logoutAccount()); r.appendChild(bo); cAcc.appendChild(r);
      } else {
        const h = document.createElement("div"); h.innerHTML = `<div class="ts-label">Soulseek Account (Free)</div><div class="ts-hint">Stored locally with Windows DPAPI encryption</div>`;
        const uI = document.createElement("input"); uI.className = "ts-sel-input"; uI.placeholder = "Soulseek username"; uI.value = slskUserDraft;
        uI.addEventListener("input", () => { slskUserDraft = uI.value; });
        const pI = document.createElement("input"); pI.className = "ts-sel-input"; pI.type = "password"; pI.placeholder = "Password"; pI.value = slskPassDraft;
        pI.addEventListener("input", () => { slskPassDraft = pI.value; });
        const bs = document.createElement("button"); bs.className = "ts-btn ts-btn-pri"; bs.textContent = slskBusy ? "Verifying..." : "Verify & Save";
        bs.disabled = slskBusy || !state.slsk.available;
        bs.addEventListener("click", () => losslessMgr.saveAccount(slskUserDraft.trim(), slskPassDraft));
        cAcc.append(h, uI, pI, bs);
      }
      if (slskFeedback) { const fb = document.createElement("div"); fb.className = "ts-hint"; fb.style.color = "#fcd34d"; fb.textContent = slskFeedback; cAcc.appendChild(fb); }
      body.appendChild(cAcc);

      // 24-bit WAV Internal Stream Recorder
      const cRec = document.createElement("div"); cRec.className = "ts-card";
      const rr = document.createElement("div"); rr.className = "ts-row";
      rr.innerHTML = `<div><div class="ts-label">Internal 24-bit WAV Recorder</div><div class="ts-hint">${escHtml(sys.recording ? `Recording ${sys.recordFile} (${sys.recordSec.toFixed(1)}s)` : "%APPDATA%\\TaurusReverb\\recordings\\")}</div></div>`;
      if (sys.recording) {
        const bSt = document.createElement("button"); bSt.className = "ts-btn ts-btn-danger"; bSt.textContent = "Stop REC";
        bSt.addEventListener("click", () => fetch(`${API}/api/record/stop`, { method: "POST" }).then(() => fetchState(true)));
        rr.appendChild(bSt);
      } else {
        const bPost = document.createElement("button"); bPost.className = "ts-btn ts-btn-pri"; bPost.textContent = "REC Post-DSP";
        bPost.addEventListener("click", () => fetch(`${API}/api/record/start`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: tr?.rawTitle ? `${tr.artist} - ${tr.rawTitle}` : "Spotify-Mix", postDsp: true }) }).then(() => fetchState(true)));
        const bDry = document.createElement("button"); bDry.className = "ts-btn"; bDry.textContent = "REC Dry";
        bDry.addEventListener("click", () => fetch(`${API}/api/record/start`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: tr?.rawTitle ? `${tr.artist} - ${tr.rawTitle} (Dry)` : "Spotify-Dry", postDsp: false }) }).then(() => fetchState(true)));
        rr.append(bPost, bDry);
      }
      cRec.appendChild(rr); body.appendChild(cRec);

      // Local Lossless Library
      const cLib = document.createElement("div"); cLib.className = "ts-card";
      const lr = document.createElement("div"); lr.className = "ts-row";
      lr.innerHTML = `<div><div class="ts-label">Local Lossless Library (${state.losslessFiles.length})</div><div class="ts-hint">%APPDATA%\\TaurusReverb\\lossless</div></div>`;
      const bRf = document.createElement("button"); bRf.className = "ts-btn"; bRf.textContent = "Refresh";
      bRf.addEventListener("click", () => losslessMgr.refreshFiles().then(() => renderPanel())); lr.appendChild(bRf); cLib.appendChild(lr);
      if (!state.losslessFiles.length) {
        const emp = document.createElement("div"); emp.className = "ts-hint"; emp.textContent = "No local .flac/.wav files yet."; cLib.appendChild(emp);
      } else {
        for (const f of state.losslessFiles.slice(0, 30)) {
          const it = document.createElement("div"); it.className = "ts-ll-item" + (ll.active && ll.file === f.name ? " active" : "");
          const mb = (f.sizeBytes / 1048576).toFixed(1);
          const rk = f.sampleRate ? `${(f.sampleRate / 1000).toFixed(f.sampleRate % 1000 ? 1 : 0)} kHz` : "?";
          it.innerHTML = `<div style="min-width:0"><div class="ts-ll-name">${escHtml(f.name)}</div><div class="ts-ll-meta">${f.bitDepth || "?"}b · ${rk} · ${mb} MB</div></div>`;
          const bs = document.createElement("div"); bs.style.cssText = "display:flex;gap:4px";
          const bp = document.createElement("button"); bp.className = "ts-btn"; bp.textContent = "Anchor";
          bp.addEventListener("click", () => { const cur = getCurrentTrack(); losslessMgr.attachFile(f.name, cur ? cur.positionSec : -1); });
          const bd = document.createElement("button"); bd.className = "ts-btn ts-btn-danger"; bd.textContent = "✕";
          bd.addEventListener("click", () => losslessMgr.deleteFile(f.name));
          bs.append(bp, bd); it.appendChild(bs); cLib.appendChild(it);
        }
      }
      body.appendChild(cLib);

    } else if (activeTab === "ambient") {
      // Native WASAPI Ambient Sounds + Sleep Timer
      const cAmb = document.createElement("div"); cAmb.className = "ts-card";
      cAmb.appendChild(makeOptRow(
        "Ambient Sounds (Native WASAPI Mixer)",
        state.connected ? "Synthesized directly in C++ WASAPI (plays smoothly even while paused)" : "Standalone WebAudio Mode",
        local.ambientEnabled,
        (v) => { local.ambientEnabled = v; saveLocalPrefs(); ambientEngine.sync(); syncButton(); renderPanel(); }
      ));
      cAmb.appendChild(makeSlider("Ambient Master Volume", Math.round(local.ambientMaster * 100), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => {
        local.ambientMaster = v / 100; saveLocalPrefs(); ambientEngine.sync();
      }));
      for (const [key, label] of [["rain", "Rain"], ["fire", "Crackling Fire"], ["ocean", "Ocean Waves"], ["brown", "Brown Noise (Focus)"], ["cafe", "Coffee Shop Murmur"]]) {
        cAmb.appendChild(makeSlider(label, Math.round((local.ambientLevels[key] || 0) * 100), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => {
          local.ambientLevels[key] = v / 100;
          if (v > 0 && !local.ambientEnabled) local.ambientEnabled = true;
          saveLocalPrefs(); ambientEngine.sync(); syncButton();
        }));
      }
      cAmb.appendChild(makeOptRow("Pause ambient during podcasts", "", local.ambientPodcastPause, (v) => { local.ambientPodcastPause = v; saveLocalPrefs(); renderPanel(); }));
      const rem = ambientEngine.remainingText();
      const sLbl = document.createElement("div"); sLbl.className = "ts-hint";
      sLbl.textContent = rem ? `Sleep timer active: ${rem}` : "Sleep Timer:";
      const sg = document.createElement("div"); sg.className = "ts-grid3";
      for (const mins of [0, 15, 30, 45, 60]) {
        const b = document.createElement("button"); b.className = "ts-pill" + (local.sleepMinutes === mins ? " sel" : "");
        b.textContent = mins === 0 ? "Off" : `${mins} min`;
        b.addEventListener("click", () => { ambientEngine.setSleepTimer(mins); renderPanel(); });
        sg.appendChild(b);
      }
      cAmb.append(sLbl, sg); body.appendChild(cAmb);

    } else if (activeTab === "dj") {
      // Live Meters (updated in-place without rebuilding DOM)
      const cM = document.createElement("div"); cM.className = "ts-card";
      const mt = state.meters;
      cM.innerHTML = `<div class="ts-label">Live WASAPI Meters</div>
        <div class="ts-grid3">
          <div class="ts-pill" style="cursor:default">BPM<small id="ts-m-bpm">${mt.bpm > 0 ? Math.round(mt.bpm) + " BPM" : "Detecting..."}</small></div>
          <div class="ts-pill" style="cursor:default">LUFS<small id="ts-m-lufs">${mt.lufs > -65 ? mt.lufs.toFixed(1) + " LUFS" : "-∞"}</small></div>
          <div class="ts-pill" style="cursor:default">True Peak<small id="ts-m-peak">${mt.truePeakDb > -80 ? mt.truePeakDb.toFixed(1) + " dBFS" : "-∞"}</small></div>
        </div>`;
      body.appendChild(cM);

      // AutoMix DJ + Live Test Button
      const cDj = document.createElement("div"); cDj.className = "ts-card";
      cDj.append(
        makeOptRow(
          "AutoMix DJ (EQ-Swap Crossfade)",
          "Sweeps HPF out at track end, transitions cleanly, and drops LPF into next track",
          local.autoMixEnabled,
          (v) => { local.autoMixEnabled = v; saveLocalPrefs(); djTools.resetAutoMixDsp(); djTools.ensureAutoMixLoop(); syncButton(); renderPanel(); }
        ),
        makeSlider("AutoMix Transition Window", local.autoMixSec || 6, 3, 12, 1, (v) => `${Math.round(v)} s`, (v) => { local.autoMixSec = v; saveLocalPrefs(); })
      );
      const amRow = document.createElement("div"); amRow.className = "ts-row";
      amRow.innerHTML = `<div class="ts-hint">Status: <b id="ts-am-status" style="color:#93c5fd">${escHtml(djTools.getAutoMixStatus())}</b></div>`;
      const bTestAm = document.createElement("button"); bTestAm.className = "ts-btn ts-btn-pri"; bTestAm.textContent = "Test AutoMix Now";
      bTestAm.addEventListener("click", () => djTools.testAutoMixNow());
      amRow.appendChild(bTestAm);
      cDj.appendChild(amRow);

      cDj.append(
        makeOptRow("Stop After Current Track", "Automatically pauses once this song ends", local.stopAfterTrack, (v) => { local.stopAfterTrack = v; saveLocalPrefs(); renderPanel(); }),
        makeOptRow("Smooth Play/Pause Fade (WASAPI)", "Eliminates harsh clicks on play/pause", c.smoothFadeEnabled, (v) => pushConfig({ smoothFadeEnabled: v })),
        makeOptRow("Trim Silence", "Automatically skips long dead air / hidden tracks", c.trimSilenceEnabled, (v) => { pushConfig({ trimSilenceEnabled: v }); visualizer.sync(); }),
        makeOptRow("Mouse Wheel Fine Control", "Volume ±2% & Seek ±5s over playbar controls", local.wheelFineControl, (v) => { local.wheelFineControl = v; saveLocalPrefs(); renderPanel(); })
      );
      const qActs = document.createElement("div"); qActs.className = "ts-wrap";
      const bShuf = document.createElement("button"); bShuf.className = "ts-btn ts-btn-pri"; bShuf.textContent = "True Shuffle (Fisher-Yates)";
      bShuf.addEventListener("click", () => djTools.trueShuffleQueue());
      const bRad = document.createElement("button"); bRad.className = "ts-btn"; bRad.textContent = "Smart Radio (Fresh Tracks)";
      bRad.addEventListener("click", () => djTools.startSmartRadio());
      qActs.append(bShuf, bRad); cDj.appendChild(qActs);
      body.appendChild(cDj);

      // A-B Loop & Track Bookmarks
      const cLp = document.createElement("div"); cLp.className = "ts-card";
      const lp = djTools.getLoop();
      const fmtS = (ms) => ms == null ? "--:--" : `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
      cLp.innerHTML = `<div class="ts-label">A-B Loop & Timestamps</div><div class="ts-hint">Active Loop: A = ${fmtS(lp.a)} · B = ${fmtS(lp.b)}</div>`;
      const lpBtns = document.createElement("div"); lpBtns.className = "ts-wrap";
      const bA = document.createElement("button"); bA.className = "ts-btn"; bA.textContent = "Set A"; bA.addEventListener("click", djTools.setA);
      const bB = document.createElement("button"); bB.className = "ts-btn"; bB.textContent = "Set B"; bB.addEventListener("click", djTools.setB);
      const bCl = document.createElement("button"); bCl.className = "ts-btn ts-btn-danger"; bCl.textContent = "Clear Loop"; bCl.addEventListener("click", djTools.clearLoop);
      const bBm = document.createElement("button"); bBm.className = "ts-btn ts-btn-pri"; bBm.textContent = "+ Bookmark";
      bBm.addEventListener("click", () => {
        const cur = getCurrentTrack(); if (!cur?.uri) return;
        const lbl = window.prompt("Bookmark label:", `Drop ${fmtS(cur.positionMs)}`) || fmtS(cur.positionMs);
        local.bookmarks[cur.uri] = local.bookmarks[cur.uri] || [];
        local.bookmarks[cur.uri].push({ ms: cur.positionMs, label: lbl });
        saveLocalPrefs(); renderPanel();
      });
      lpBtns.append(bA, bB, bCl, bBm); cLp.appendChild(lpBtns);
      const curTr = getCurrentTrack();
      const bms = (curTr?.uri && local.bookmarks[curTr.uri]) || [];
      if (bms.length) {
        const bWrap = document.createElement("div"); bWrap.className = "ts-wrap";
        bms.forEach((bm, idx) => {
          const b = document.createElement("button"); b.className = "ts-btn"; b.textContent = `${bm.label} (${fmtS(bm.ms)})`;
          b.title = "Click to jump · Right-click to remove";
          b.addEventListener("click", () => Spicetify.Player?.seek?.(bm.ms));
          b.addEventListener("contextmenu", (e) => { e.preventDefault(); bms.splice(idx, 1); saveLocalPrefs(); renderPanel(); });
          bWrap.appendChild(b);
        });
        cLp.appendChild(bWrap);
      }
      body.appendChild(cLp);

      // Artist & Keyword Blocklist Auto-Skip
      const cBlk = document.createElement("div"); cBlk.className = "ts-card";
      cBlk.innerHTML = `<div class="ts-label">Artist & Keyword Blocklist (Auto-Skip)</div><div class="ts-hint">Instantly skips matching tracks in radio, mixes, or playlists</div>`;
      const blkBtns = document.createElement("div"); blkBtns.className = "ts-wrap";
      const bBA = document.createElement("button"); bBA.className = "ts-btn"; bBA.textContent = "+ Block Artist";
      bBA.addEventListener("click", () => {
        const cur = getCurrentTrack();
        const name = window.prompt("Artist to block:", cur?.artist?.split(",")[0] || "");
        if (name && !local.blockedArtists.includes(name.trim())) { local.blockedArtists.push(name.trim()); saveLocalPrefs(); renderPanel(); }
      });
      const bBK = document.createElement("button"); bBK.className = "ts-btn"; bBK.textContent = "+ Block Keyword (e.g. remix, live)";
      bBK.addEventListener("click", () => {
        const kw = window.prompt("Title keyword to auto-skip:");
        if (kw && !local.blockedKeywords.includes(kw.trim())) { local.blockedKeywords.push(kw.trim()); saveLocalPrefs(); renderPanel(); }
      });
      blkBtns.append(bBA, bBK); cBlk.appendChild(blkBtns);
      const chips = document.createElement("div"); chips.className = "ts-wrap";
      local.blockedArtists.forEach((a, i) => {
        const ch = document.createElement("button"); ch.className = "ts-btn ts-btn-danger"; ch.textContent = `Artist: ${a} ✕`;
        ch.addEventListener("click", () => { local.blockedArtists.splice(i, 1); saveLocalPrefs(); renderPanel(); }); chips.appendChild(ch);
      });
      local.blockedKeywords.forEach((k, i) => {
        const ch = document.createElement("button"); ch.className = "ts-btn ts-btn-danger"; ch.textContent = `Keyword: ${k} ✕`;
        ch.addEventListener("click", () => { local.blockedKeywords.splice(i, 1); saveLocalPrefs(); renderPanel(); }); chips.appendChild(ch);
      });
      if (chips.childElementCount) cBlk.appendChild(chips);
      body.appendChild(cBlk);

    } else if (activeTab === "lyrics") {
      // Animated Artwork, Animated Wallpapers & Floating PiP Bar
      const cMot = document.createElement("div"); cMot.className = "ts-card";
      cMot.append(
        makeOptRow("Animated Artwork (Apple Music + Canvas)", "Loops official Apple Music motion art / Spotify Canvas on app covers, floating bar & fullscreen", local.animatedArtwork, (v) => {
          local.animatedArtwork = v; saveLocalPrefs(); coverEngine.syncVisuals(); renderPanel();
        }),
        makeOptRow("Animated Wallpaper Backdrop", "Live blurred Apple Music / Spotify Canvas video behind Spotify (when album has animated art)", local.animatedWallpaper, (v) => {
          local.animatedWallpaper = v; saveLocalPrefs(); applyUiTweaks(); coverEngine.syncVisuals(); renderPanel();
        }),
        makeOptRow("HD Cover Art (Apple Music / Deezer 1400px)", "", local.hdCovers, (v) => {
          local.hdCovers = v; saveLocalPrefs(); coverEngine.loadMotionForTrack(getCurrentTrack()); renderPanel();
        })
      );
      const mStat = document.createElement("div"); mStat.className = "ts-hint"; mStat.id = "ts-motion-status";
      mStat.style.color = "#bae6fd";
      mStat.textContent = coverEngine.getMotionStatusText();
      cMot.appendChild(mStat);

      const motBtns = document.createElement("div"); motBtns.className = "ts-wrap";
      const bPip = document.createElement("button"); bPip.className = "ts-btn ts-btn-pri";
      bPip.textContent = floatingPipBar.isOpen() ? "Close Animated Floating Bar" : "Open Animated Floating Bar (PiP)";
      bPip.addEventListener("click", () => { if (floatingPipBar.isOpen()) { floatingPipBar.close(); renderPanel(); } else floatingPipBar.open(); });
      const bFs = document.createElement("button"); bFs.className = "ts-btn"; bFs.textContent = "Cinematic Fullscreen (Shift+F)";
      bFs.addEventListener("click", () => { setOpen(false); fullscreenView.setOpen(true); });
      motBtns.append(bPip, bFs);
      cMot.appendChild(motBtns);
      body.appendChild(cMot);

      // Synced Lyrics + Fixed Romanization & Translation
      const cLy = document.createElement("div"); cLy.className = "ts-card";
      cLy.append(
        makeOptRow("Synced Lyrics Overlay (LRCLIB)", "Zero login, <5 MB RAM · click overlay to hide", local.lyricsEnabled, (v) => {
          local.lyricsEnabled = v; saveLocalPrefs(); if (v) lyricsEngine.loadForTrack(getCurrentTrack(), true); lyricsEngine.renderOverlay(); renderPanel();
        }),
        makeOptRow("Romanize Lyrics (JP Kanji/Kana, KR, RU, GR)", "Instant phonetics for Japanese, Korean, Cyrillic, Greek & more", local.lyricsRomanize, (v) => {
          local.lyricsRomanize = v;
          if (v) local.lyricsEnabled = true;
          saveLocalPrefs();
          lyricsEngine.loadForTrack(getCurrentTrack(), true);
          renderPanel();
        }),
        makeOptRow("Live Lyrics Translation", "Translates current track lines into target language", local.lyricsTranslate, (v) => {
          local.lyricsTranslate = v;
          if (v) local.lyricsEnabled = true;
          saveLocalPrefs();
          lyricsEngine.loadForTrack(getCurrentTrack(), true);
          renderPanel();
        })
      );
      const lSel = document.createElement("select"); lSel.className = "ts-sel-input";
      [["en", "Translate to: English"], ["es", "Translate to: Spanish"], ["fr", "Translate to: French"], ["de", "Translate to: German"], ["pt", "Translate to: Portuguese"], ["ja", "Translate to: Japanese"], ["ko", "Translate to: Korean"]].forEach(([code, lbl]) => {
        const o = document.createElement("option"); o.value = code; o.textContent = lbl;
        if ((local.lyricsTranslateLang || "en") === code) o.selected = true;
        lSel.appendChild(o);
      });
      lSel.addEventListener("change", () => {
        local.lyricsTranslateLang = lSel.value; saveLocalPrefs();
        if (local.lyricsTranslate) lyricsEngine.loadForTrack(getCurrentTrack(), true);
      });
      const lyPrev = document.createElement("div"); lyPrev.className = "ts-preview"; lyPrev.id = "ts-lyrics-preview";
      lyPrev.innerHTML = lyricsEngine.renderPreviewHtml();
      const bCr = document.createElement("button"); bCr.className = "ts-btn"; bCr.textContent = "Track Credits & Info (MusicBrainz)";
      bCr.addEventListener("click", async () => { creditsPreview = "Querying MusicBrainz..."; renderPanel(); creditsPreview = await fetchTrackCredits(getCurrentTrack()); renderPanel(); });
      cLy.append(lSel, lyPrev, bCr);
      if (creditsPreview) { const cp = document.createElement("div"); cp.className = "ts-hint"; cp.style.color = "#bae6fd"; cp.textContent = creditsPreview; cLy.appendChild(cp); }
      body.appendChild(cLy);

      // 60 FPS Live Visualizer
      const cViz = document.createElement("div"); cViz.className = "ts-card";
      cViz.appendChild(makeOptRow("Live 60 FPS Audio Visualizer", "Smooth requestAnimationFrame rendering over real WASAPI PCM", local.visualizer, (v) => { local.visualizer = v; saveLocalPrefs(); visualizer.sync(); renderPanel(); }));
      const vm = document.createElement("div"); vm.className = "ts-grid4";
      [["bars", "FFT Bars"], ["mirror", "Mirrored"], ["scope", "Oscilloscope"], ["vu", "VU Meter"]].forEach(([id, lbl]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (local.vizMode === id ? " sel" : ""); b.textContent = lbl;
        b.addEventListener("click", () => { local.vizMode = id; local.visualizer = true; saveLocalPrefs(); visualizer.sync(); renderPanel(); });
        vm.appendChild(b);
      });
      cViz.appendChild(vm); body.appendChild(cViz);

      // Themes, Typography, Zen Mode, Title Cleaner
      const cTh = document.createElement("div"); cTh.className = "ts-card";
      cTh.innerHTML = `<div class="ts-label">Visual Theme & Typography</div>`;
      const tg = document.createElement("div"); tg.className = "ts-grid3";
      [["taurusGlass", "TaurusGlass"], ["amoled", "AMOLED #000"], ["appleDark", "Apple Dark"], ["appleLight", "Apple Light"], ["spotifyClean", "Spotify Clean"]].forEach(([id, lbl]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (local.themePreset === id ? " sel" : ""); b.textContent = lbl;
        b.addEventListener("click", () => { local.themePreset = id; saveLocalPrefs(); applyUiTweaks(); coverEngine.applyAnimatedBackdrop(); renderPanel(); });
        tg.appendChild(b);
      });
      const fSel = document.createElement("select"); fSel.className = "ts-sel-input";
      [["", "Default System Font"], ["Segoe UI Variable", "Segoe UI Variable"], ["Inter", "Inter"], ["Consolas", "Consolas Mono"], ["Georgia", "Georgia Serif"]].forEach(([val, lbl]) => {
        const o = document.createElement("option"); o.value = val; o.textContent = lbl; if (local.customFont === val) o.selected = true; fSel.appendChild(o);
      });
      fSel.addEventListener("change", () => { local.customFont = fSel.value; saveLocalPrefs(); applyUiTweaks(); });
      cTh.append(tg, fSel,
        makeOptRow("Zen Mode (Hide Sidebars)", "", local.zenMode, (v) => { local.zenMode = v; saveLocalPrefs(); applyUiTweaks(); renderPanel(); }),
        makeOptRow("Title Cleaner", "Strips '- Remastered' / '(Deluxe)' tags in Now Playing", local.titleCleaner, (v) => { local.titleCleaner = v; saveLocalPrefs(); applyDomTitleCleaner(); renderPanel(); }),
        makeOptRow("Hide Merch & Concert Shelves", "", local.hideMerchConcerts, (v) => { local.hideMerchConcerts = v; saveLocalPrefs(); applyUiTweaks(); renderPanel(); }),
        makeOptRow("Hide Home Chips & Short Videos", "", local.hideHomeChips, (v) => { local.hideHomeChips = v; local.hideVideosDj = v; saveLocalPrefs(); applyUiTweaks(); renderPanel(); })
      );
      body.appendChild(cTh);

    } else if (activeTab === "stats") {
      // Listening Stats / Local Wrapped
      const sum = playStats.computeSummary();
      const cWr = document.createElement("div"); cWr.className = "ts-card";
      cWr.innerHTML = `<div class="ts-label">Live Local Wrapped (Play Log)</div>
        <div class="ts-grid3">
          <div class="ts-pill" style="cursor:default">Plays<small>${sum.totalPlays}</small></div>
          <div class="ts-pill" style="cursor:default">Minutes<small>${sum.totalMins} min</small></div>
          <div class="ts-pill" style="cursor:default">Peak Hour<small>${String(sum.peakHour).padStart(2, "0")}:00</small></div>
        </div>`;
      if (sum.topArtists.length) {
        const ta = document.createElement("div"); ta.className = "ts-hint";
        ta.innerHTML = `<b>Top Artists:</b> ` + sum.topArtists.slice(0, 5).map(([n, cnt]) => `${escHtml(n)} (${cnt})`).join(" · ");
        cWr.appendChild(ta);
      }
      if (sum.topTracks.length) {
        const tt = document.createElement("div"); tt.className = "ts-hint";
        tt.innerHTML = `<b>Top Tracks:</b><br>` + sum.topTracks.slice(0, 5).map(([n, cnt]) => `• ${escHtml(n)} (${cnt}x)`).join("<br>");
        cWr.appendChild(tt);
      }
      body.appendChild(cWr);

      // Custom Tags
      const cTag = document.createElement("div"); cTag.className = "ts-card";
      const rT = document.createElement("div"); rT.className = "ts-row";
      rT.innerHTML = `<span class="ts-label">Custom Mood Tags</span>`;
      const bAddTag = document.createElement("button"); bAddTag.className = "ts-btn ts-btn-pri"; bAddTag.textContent = "+ Tag Current";
      bAddTag.addEventListener("click", () => {
        const cur = getCurrentTrack(); if (!cur?.uri) return;
        const tag = window.prompt("Tag name (e.g. gym, night, focus):")?.trim().toLowerCase().replace(/^#/, "");
        if (!tag) return;
        const rec = local.trackTags[cur.uri] || { title: cur.rawTitle, artist: cur.artist, tags: [] };
        if (!rec.tags.includes(tag)) rec.tags.push(tag);
        local.trackTags[cur.uri] = rec; saveLocalPrefs(); renderPanel();
      });
      rT.appendChild(bAddTag); cTag.appendChild(rT);
      const tagMap = new Map();
      for (const [uri, rec] of Object.entries(local.trackTags || {})) {
        for (const tg of rec.tags || []) { if (!tagMap.has(tg)) tagMap.set(tg, []); tagMap.get(tg).push(uri); }
      }
      const tw = document.createElement("div"); tw.className = "ts-wrap";
      for (const [tg, uris] of tagMap.entries()) {
        const b = document.createElement("button"); b.className = "ts-btn"; b.textContent = `#${tg} (${uris.length}) ▶`;
        b.addEventListener("click", async () => {
          await Spicetify.addToQueue(uris.map((uri) => ({ uri })));
          Spicetify.showNotification?.(`Queued ${uris.length} tracks from #${tg}`);
        });
        tw.appendChild(b);
      }
      if (!tw.childElementCount) tw.innerHTML = `<span class="ts-hint">Tag tracks to launch instant mood queues anytime.</span>`;
      cTag.appendChild(tw); body.appendChild(cTag);

      // Playlist Deduplicator & Backup + Era Search
      const cPl = document.createElement("div"); cPl.className = "ts-card";
      cPl.innerHTML = `<div class="ts-label">Playlists: Deduplicator, Export & Quick Filters</div>`;
      const pb = document.createElement("div"); pb.className = "ts-wrap";
      const bDedup = document.createElement("button"); bDedup.className = "ts-btn ts-btn-danger"; bDedup.textContent = "Remove Duplicates";
      bDedup.addEventListener("click", () => playlistTools.removeDuplicates());
      const bJson = document.createElement("button"); bJson.className = "ts-btn"; bJson.textContent = "Export JSON";
      bJson.addEventListener("click", () => playlistTools.exportPlaylist("json"));
      const bCsv = document.createElement("button"); bCsv.className = "ts-btn"; bCsv.textContent = "CSV";
      bCsv.addEventListener("click", () => playlistTools.exportPlaylist("csv"));
      const bM3u = document.createElement("button"); bM3u.className = "ts-btn"; bM3u.textContent = "M3U";
      bM3u.addEventListener("click", () => playlistTools.exportPlaylist("m3u"));
      pb.append(bDedup, bJson, bCsv, bM3u); cPl.appendChild(pb);

      const sf = document.createElement("div"); sf.className = "ts-wrap";
      [["90s", "year:1990-1999"], ["2000s", "year:2000-2009"], ["2010s", "year:2010-2019"], ["2020s", "year:2020-2026"]].forEach(([lbl, q]) => {
        const b = document.createElement("button"); b.className = "ts-btn"; b.textContent = `Search ${lbl}`;
        b.addEventListener("click", () => { Spicetify.Platform?.History?.push?.(`/search/${encodeURIComponent(q)}`); setOpen(false); });
        sf.appendChild(b);
      });
      cPl.appendChild(sf); body.appendChild(cPl);

      // Extended History Search (up to 10,000 plays)
      const cHi = document.createElement("div"); cHi.className = "ts-card";
      const hIn = document.createElement("input"); hIn.className = "ts-sel-input"; hIn.placeholder = "Search local play history (up to 10,000 tracks)...";
      hIn.value = historyQuery;
      hIn.addEventListener("input", () => { historyQuery = hIn.value; });
      const bH = document.createElement("button"); bH.className = "ts-btn"; bH.textContent = "Filter History";
      bH.addEventListener("click", () => renderPanel());
      cHi.append(hIn, bH);
      const qLow = historyQuery.trim().toLowerCase();
      const hits = playStats.loadLog().slice().reverse().filter((e) => !qLow || `${e.artist} ${e.title}`.toLowerCase().includes(qLow)).slice(0, 12);
      for (const h of hits) {
        const row = document.createElement("div"); row.className = "ts-ll-item";
        const dt = new Date(h.ts).toLocaleString([], { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
        row.innerHTML = `<div style="min-width:0"><div class="ts-ll-name">${escHtml(h.artist)} — ${escHtml(h.title)}</div><div class="ts-ll-meta">${dt}${h.lossless ? " · LOSSLESS" : ""}</div></div>`;
        cHi.appendChild(row);
      }
      body.appendChild(cHi);

    } else if (activeTab === "system") {
      // Desktop Integrations & Audio Device Profiles
      const cSys = document.createElement("div"); cSys.className = "ts-card";
      cSys.append(
        makeOptRow("Auto-Switch DSP Profile per Output Device", `Current: ${sys.audioDeviceName || "Detecting..."}`, local.autoDeviceProfiles, (v) => { local.autoDeviceProfiles = v; saveLocalPrefs(); renderPanel(); })
      );
      if (sys.audioDeviceName) {
        const dSel = document.createElement("select"); dSel.className = "ts-sel-input";
        const d0 = document.createElement("option"); d0.value = ""; d0.textContent = `-- Assign profile to "${sys.audioDeviceName.slice(0, 32)}" --`; dSel.appendChild(d0);
        for (const nm of Object.keys(getAllSnapshots())) {
          const o = document.createElement("option"); o.value = nm; o.textContent = nm;
          if (local.deviceProfiles[sys.audioDeviceName] === nm) o.selected = true; dSel.appendChild(o);
        }
        dSel.addEventListener("change", () => {
          if (dSel.value) local.deviceProfiles[sys.audioDeviceName] = dSel.value;
          else delete local.deviceProfiles[sys.audioDeviceName];
          saveLocalPrefs();
        });
        cSys.appendChild(dSel);
      }
      cSys.append(
        makeOptRow("Smart Auto-Ducking (Discord / Apps)", sys.duckingActive ? "Active: lowering Spotify volume right now" : "Ducks Spotify when another app plays voice/audio", c.duckEnabled, (v) => pushConfig({ duckEnabled: v })),
        makeSlider("Ducking Attenuation", Math.round(c.duckAmountDb), -24, -3, 1, (v) => `${Math.round(v)} dB`, (v) => pushConfig({ duckAmountDb: v }, false)),
        makeOptRow("Global Windows Hotkeys", "Ctrl+Alt+R Reverb · K Karaoke · L Lossless · S Spatial · M Master · B Ambient · H HUD", c.hotkeysEnabled, (v) => pushConfig({ hotkeysEnabled: v })),
        makeOptRow("Native Glass Mini-HUD (Always-on-Top)", "GDI+ translucent Dynamic Island pill with real cover art & transport controls", c.miniHudEnabled, (v) => pushConfig({ miniHudEnabled: v }))
      );
      const bPipSys = document.createElement("button"); bPipSys.className = "ts-btn ts-btn-pri";
      bPipSys.textContent = floatingPipBar.isOpen() ? "Close Animated Floating Bar (PiP)" : "Open Animated Floating Bar (Video Artwork PiP)";
      bPipSys.addEventListener("click", () => { if (floatingPipBar.isOpen()) { floatingPipBar.close(); renderPanel(); } else floatingPipBar.open(); });
      cSys.append(bPipSys,
        makeOptRow("Track Change OSD Toast", "Discreet desktop notification when Spotify is minimized", c.osdToastEnabled, (v) => pushConfig({ osdToastEnabled: v })),
        makeOptRow("Native Discord Rich Presence", sys.discordConnected ? "Connected to Discord IPC" : "Displays Lossless/DSP badge in Discord", c.discordRpcEnabled, (v) => pushConfig({ discordRpcEnabled: v })),
        makeOptRow("WASAPI Exclusive Mode (Experimental)", "Applies on next output device or track switch", c.exclusiveMode, (v) => pushConfig({ exclusiveMode: v }))
      );
      body.appendChild(cSys);

      // Web Jam LAN, OBS Widget & RGB Ambilight
      const cNet = document.createElement("div"); cNet.className = "ts-card";
      cNet.append(
        makeOptRow("Web Jam LAN Remote (Wi-Fi)", "Control Spotify from any phone or browser on your LAN", c.webJamEnabled, (v) => pushConfig({ webJamEnabled: v })),
        makeOptRow("LAN Audio Streaming (/stream.wav)", "Listen to processed WASAPI audio from another device", c.lanStreamEnabled, (v) => pushConfig({ lanStreamEnabled: v }))
      );
      if ((c.webJamEnabled || c.lanStreamEnabled) && state.webJam.urls.length) {
        const u = state.webJam.urls[0];
        const ub = document.createElement("div"); ub.className = "ts-url"; ub.textContent = `${u}  (click to copy)`;
        ub.addEventListener("click", () => { navigator.clipboard?.writeText?.(u); Spicetify.showNotification?.("Copied URL: " + u); });
        cNet.appendChild(ub);
      }
      const obsBox = document.createElement("div"); obsBox.className = "ts-url"; obsBox.textContent = `OBS Browser Source: ${API}/obs  (click to copy)`;
      obsBox.addEventListener("click", () => { navigator.clipboard?.writeText?.(`${API}/obs`); Spicetify.showNotification?.("OBS widget URL copied"); });
      cNet.appendChild(obsBox);

      cNet.appendChild(makeOptRow("RGB / Ambilight Bridge (WLED / OpenRGB / Hue)", "Syncs LEDs with dominant cover color or live bass", local.rgb.enabled, (v) => {
        local.rgb.enabled = v; saveLocalPrefs(); coverEngine.syncRgbConfig(); visualizer.sync(); renderPanel();
      }));
      if (local.rgb.enabled) {
        const wIn = document.createElement("input"); wIn.className = "ts-sel-input"; wIn.placeholder = "WLED IP (e.g. 192.168.1.50)"; wIn.value = local.rgb.wledIp || "";
        wIn.addEventListener("change", () => { local.rgb.wledIp = wIn.value.trim(); saveLocalPrefs(); coverEngine.syncRgbConfig(); });
        const oIn = document.createElement("input"); oIn.className = "ts-sel-input"; oIn.placeholder = "OpenRGB Host (e.g. 127.0.0.1)"; oIn.value = local.rgb.openRgbHost || "";
        oIn.addEventListener("change", () => { local.rgb.openRgbHost = oIn.value.trim(); saveLocalPrefs(); coverEngine.syncRgbConfig(); });
        const modeBtn = document.createElement("button"); modeBtn.className = "ts-btn"; modeBtn.textContent = `RGB Mode: ${local.rgb.mode === "beat" ? "Bass Pulse (FFT)" : "Cover Dominant Color"}`;
        modeBtn.addEventListener("click", () => { local.rgb.mode = local.rgb.mode === "beat" ? "cover" : "beat"; saveLocalPrefs(); coverEngine.syncRgbConfig(); visualizer.sync(); renderPanel(); });
        cNet.append(wIn, oIn, modeBtn);
      }
      body.appendChild(cNet);

      // Maintenance, Privacy & Config Backup
      const cMnt = document.createElement("div"); cMnt.className = "ts-card";
      cMnt.append(
        makeOptRow("Auto RAM Trimmer on Minimize", sys.lastTrimFreedMb > 0 ? `Last trim freed: -${sys.lastTrimFreedMb.toFixed(0)} MB` : "Trims idle working set without interrupting audio", c.ramTrimmerEnabled, (v) => pushConfig({ ramTrimmerEnabled: v })),
        makeOptRow("Clean Links (?si=) + Telemetry Blocker", "Strips tracking params and blocks extra analytics beacons", local.cleanLinks, (v) => { local.cleanLinks = v; local.telemetryBlock = v; saveLocalPrefs(); renderPanel(); }),
        makeOptRow("SponsorBlock (Podcasts)", `${local.sponsorSkips || 0} segments skipped`, local.sponsorBlock, (v) => { local.sponsorBlock = v; saveLocalPrefs(); renderPanel(); })
      );
      const mActs = document.createElement("div"); mActs.className = "ts-wrap";
      const bTrim = document.createElement("button"); bTrim.className = "ts-btn ts-btn-pri"; bTrim.textContent = "Trim RAM Now";
      bTrim.addEventListener("click", async () => {
        try { const r = await (await fetch(`${API}/api/system/trim-ram`, { method: "POST" })).json(); Spicetify.showNotification?.(`RAM trimmed: -${Number(r.freedMb || 0).toFixed(0)} MB`); fetchState(true); } catch {}
      });
      const bCache = document.createElement("button"); bCache.className = "ts-btn"; bCache.textContent = `Clean Cache (${Math.round(sys.cacheSizeMb || 0)} MB -> 512 MB)`;
      bCache.addEventListener("click", async () => {
        try { const r = await (await fetch(`${API}/api/system/clean-cache`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ maxMb: 512 }) })).json(); Spicetify.showNotification?.(`Cache freed: ${Number(r.freedMb || 0).toFixed(0)} MB`); fetchState(true); } catch {}
      });
      const bExp = document.createElement("button"); bExp.className = "ts-btn"; bExp.textContent = "Export Config (.json)";
      bExp.addEventListener("click", exportAllConfigJson);
      const bImp = document.createElement("button"); bImp.className = "ts-btn"; bImp.textContent = "Import Config";
      bImp.addEventListener("click", importAllConfigJson);
      mActs.append(bTrim, bCache, bExp, bImp); cMnt.appendChild(mActs);
      body.appendChild(cMnt);
    }

    panelEl.appendChild(body);
    const foot = document.createElement("div"); foot.className = "ts-foot";
    foot.innerHTML = `<span>Taurus PC Suite v3.1 · All-in-One</span><span id="ts-live-blks">${t.callbackCount ? t.callbackCount + " blks" : (state.connected ? "idle" : "standalone")}</span>`;
    panelEl.appendChild(foot);

    // Preserve scroll position smoothly across any re-render!
    if (prevScroll > 0) {
      body.scrollTop = prevScroll;
      requestAnimationFrame(() => { if (body.isConnected) body.scrollTop = prevScroll; });
    }
  }

  function setOpen(next) {
    isOpen = next;
    buildPanel();
    panelEl.classList.toggle("open", isOpen);
    visualizer.sync();
    if (isOpen) {
      renderPanel(false);
      fetchState(false);
      if (activeTab === "lossless" || activeTab === "system") {
        Promise.all([losslessMgr.refreshFiles(), losslessMgr.fetchSlsk()]).then(() => safeRenderPanel());
      }
      if (activeTab === "lyrics") lyricsEngine.loadForTrack(getCurrentTrack());
      if (!pollTimer) pollTimer = setInterval(() => fetchState(false), 1600);
    } else if (pollTimer) {
      clearInterval(pollTimer); pollTimer = null;
    }
  }

  // =========================================================================
  // MOUNT & GLOBAL SPOTIFY EVENT HOOKS
  // =========================================================================
  function mount() {
    if (!window.Spicetify || !Spicetify.Playbar || !Spicetify.Playbar.Button) {
      setTimeout(mount, 300);
      return;
    }
    injectStyles();
    applyUiTweaks();
    installCleanLinks();
    installTelemetryBlocker();
    installWheelFineControl();
    visualizer.sync();
    djTools.ensureAutoMixLoop();
    losslessMgr.ensureWatcher();

    playbarBtn = new Spicetify.Playbar.Button("Taurus Audio Suite v3.1", ICON_SVG, () => setOpen(!isOpen), false, false);
    if (playbarBtn.element) {
      playbarBtn.element.addEventListener("click", (e) => e.stopPropagation());
      playbarBtn.element.addEventListener("contextmenu", (e) => {
        e.preventDefault(); e.stopPropagation(); pushConfig({ masterEnabled: !state.config.masterEnabled });
      });
    }

    const handleTrackChange = () => {
      const tr = getCurrentTrack();
      const item = Spicetify.Player.data?.item;
      const isEp = Boolean(tr?.isEpisode);
      ambientEngine.setPodcastPaused(Boolean(local.ambientPodcastPause && isEp));
      sponsorBlock.loadSegmentsForEpisode(item);
      losslessMgr.onSongChange();
      djTools.onSongChange();
      playStats.onSongChange();
      coverEngine.loadMotionForTrack(tr);
      if (local.lyricsEnabled || local.lyricsRomanize || local.lyricsTranslate || fullscreenView.isOpen() || floatingPipBar.isOpen() || (isOpen && activeTab === "lyrics")) {
        lyricsEngine.loadForTrack(tr);
      }
      if (tr?.cover) coverEngine.extractColorAndPushRgb(tr.cover);
      applyDomTitleCleaner();
      fullscreenView.refresh();
      floatingPipBar.refresh();
      webJamBridge.pushTrackState();
    };

    if (Spicetify.Player?.addEventListener) {
      Spicetify.Player.addEventListener("songchange", handleTrackChange);
      Spicetify.Player.addEventListener("onprogress", (ev) => {
        const pos = typeof ev?.data === "number" ? ev.data : Spicetify.Player.getProgress?.() || 0;
        sponsorBlock.onProgress(pos);
        losslessMgr.onProgress(pos);
        djTools.onProgress(pos);
        if (local.lyricsEnabled || local.lyricsRomanize || local.lyricsTranslate || fullscreenView.isOpen() || floatingPipBar.isOpen() || (isOpen && activeTab === "lyrics")) {
          lyricsEngine.onProgress(pos);
        }
      });
    }

    fetchState(false).then(() => {
      ambientEngine.sync();
      losslessMgr.refreshFiles();
      losslessMgr.fetchSlsk().then(() => coverEngine.syncRgbConfig());
      handleTrackChange();
    });
    setTimeout(() => fetchState(false), 2200);
  }

  mount();

})();
