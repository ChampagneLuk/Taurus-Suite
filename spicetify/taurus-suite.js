// Taurus PC Suite v3.0 — All-in-One Spicetify Extension + Native Windows WASAPI Audio Engine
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

  // --- 01_core.js ---
  const API = "http://127.0.0.1:49731";
  const SLSK_API = "http://127.0.0.1:49733";
  const LS_KEY = "taurus_pc_suite_local_v30";
  const PLAYLOG_KEY = "taurus_pc_suite_playlog_v30";
  const STYLE_ID = "taurus-suite-style";
  const UI_STYLE_ID = "taurus-ui-tweaks-style";
  const PANEL_ID = "taurus-suite-panel";
  const VIZ_ID = "taurus-fft-visualizer";
  const LYRICS_ID = "taurus-lyrics-overlay";
  const FULLSCREEN_ID = "taurus-fullscreen-overlay";

  const EQ_FREQS = [25, 40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000];
  const EQ_LABELS = ["25", "40", "63", "100", "160", "250", "400", "630", "1k", "1.6k", "2.5k", "4k", "6.3k", "10k", "16k"];
  const EQ_PRESETS = {
    Flat:     [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    Bass:     [6, 5.5, 4.5, 3, 1.5, 0, 0, 0, 0, 0, 0.5, 1, 1, 0.5, 0],
    Vocal:    [-2, -1.5, -1, -0.5, 0, 1, 2.5, 3.5, 4, 3.5, 2.5, 1.5, 0.5, 0, -0.5],
    "V-Shape":[5, 4.5, 3.5, 2, 0, -1.5, -2.5, -2, -1, 0.5, 2, 3.5, 4.5, 4, 3],
    Acoustic: [2, 1.5, 1, 0.5, 1, 1.5, 1, 0.5, 1, 1.5, 2, 2.5, 2, 1.5, 1],
    Warm:     [3.5, 3, 2.5, 2, 1.5, 1, 0.5, 0, -0.5, -1, -1.5, -2, -2.5, -3, -3.5],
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

  // Built-in DSP Snapshots (#26)
  const BUILTIN_SNAPSHOTS = {
    "Lossless Puro": {
      masterEnabled: true, reverbEnabled: false, spatialEnabled: false, wideEnabled: false,
      crossfeedEnabled: false, bassEnabled: false, eqEnabled: false, tubeEnabled: false,
      pan8DEnabled: false, convolverEnabled: false, vocalEnabled: false, pitchEnabled: false,
      losslessSpeed: 1.0, nightModeEnabled: false, multibandEnabled: false, exciterEnabled: false,
      lofiEnabled: false, subBassEnabled: false, deesserEnabled: false, djFilter: 0,
    },
    "Cine / Hall": {
      masterEnabled: true, reverbEnabled: true, reverbPreset: 7, reverbAmount: 105,
      spatialEnabled: true, spatialWidth: 80, spatialDepth: 65, bassEnabled: true, bassGainDb: 4.5,
      exciterEnabled: true, exciterDrive: 35, lofiEnabled: false, vocalEnabled: false,
    },
    "Audifonos IEM": {
      masterEnabled: true, reverbEnabled: true, reverbPreset: 1, reverbAmount: 65,
      crossfeedEnabled: true, crossfeedPreset: 0, spatialEnabled: true, spatialWidth: 55,
      deesserEnabled: true, deesserAmount: 35, bassEnabled: false, lofiEnabled: false,
    },
    "Noche (Late Night)": {
      masterEnabled: true, nightModeEnabled: true, nightModeAmount: 75, multibandEnabled: true,
      multibandDrive: 40, reverbEnabled: false, bassEnabled: false, lofiEnabled: false,
    },
    "Vinilo Lo-Fi": {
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
    "Karaoke (Sin Voz)": {
      masterEnabled: true, vocalEnabled: true, vocalLevel: 0, reverbEnabled: true,
      reverbPreset: 2, reverbAmount: 70, pitchEnabled: false, losslessSpeed: 1.0,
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
      wheelFineControl: true,
      telemetryBlock: true,
      ambientEnabled: false,
      ambientMaster: 0.50,
      ambientPodcastPause: true,
      ambientLevels: { rain: 0.55, fire: 0.0, ocean: 0.0, brown: 0.0, cafe: 0.0 },
      sleepMinutes: 0,
      autoLossless: true,
      slskMaxGb: 10,
      autoMixEnabled: false,
      autoMixSec: 6,
      stopAfterTrack: false,
      lyricsEnabled: false,
      lyricsTranslate: false,
      lyricsTranslateLang: "es",
      lyricsRomanize: false,
      autoDeviceProfiles: false,
      deviceProfiles: {}, // { deviceName: snapshotName }
      customSnapshots: {}, // { name: configSubset }
      blockedArtists: [], // string[]
      blockedKeywords: [], // string[]
      trackTags: {}, // { uri: { title, artist, tags: [] } }
      bookmarks: {}, // { uri: [{ sec, label }] }
      rgb: { enabled: false, mode: "cover", wledIp: "", openRgbHost: "", openRgbPort: 6742, hueIp: "", hueKey: "" },
    };
    try {
      const saved = JSON.parse(localStorage.getItem(LS_KEY) || localStorage.getItem("taurus_pc_suite_local_v21") || "{}");
      return {
        ...def,
        ...saved,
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
    version: "3.0.0",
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
      queue: { paused: false, remaining: 0, total: 0, completed: 0, failed: 0, maxGb: 10, diskUsedMb: 0, next: [] },
    },
    meters: { rms: 0, peak: 0, vuL: 0, vuR: 0, lufs: -70, truePeakDb: -90, bpm: 0, silenceSec: 0, duckGain: 1 },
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
    const durationMs = Math.round(Spicetify.Player.getDuration?.() || 0);
    const positionMs = Math.round(Spicetify.Player.getProgress?.() || 0);
    return {
      uri, isEpisode, rawTitle, title: cleanDisplayTitle(rawTitle), artist, album, cover,
      durationMs, positionMs, durationSec: Math.round(durationMs / 1000), positionSec: positionMs / 1000,
      isPlaying: Boolean(Spicetify.Player.isPlaying?.()),
    };
  }

  // ---- #2 Clean Links (?si= strip) ----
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
          if (cleaned !== text) Spicetify.showNotification?.("Taurus: enlace limpio sin ?si=");
          return origWrite(cleaned);
        }
        return origWrite(text);
      };
      navigator.clipboard._taurusClean = true;
    }
  }

  // ---- #48 Lightweight Client Telemetry Block ----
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

  // ---- #47 Mouse Wheel Fine Control (Playbar Volume ±2% & Progress ±5s) ----
  function installWheelFineControl() {
    if (window._taurusWheelInstalled) return;
    window._taurusWheelInstalled = true;
    window.addEventListener("wheel", (e) => {
      if (!local.wheelFineControl || !window.Spicetify?.Player) return;
      const target = e.target;
      if (!target || !target.closest) return;
      const volBar = target.closest('.volume-bar, [data-testid="volume-bar"]');
      if (volBar) {
        e.preventDefault();
        e.stopPropagation();
        const cur = typeof Spicetify.Player.getVolume === "function" ? Spicetify.Player.getVolume() : 1;
        const delta = e.deltaY < 0 ? 0.02 : -0.02;
        Spicetify.Player.setVolume(Math.max(0, Math.min(1, Number((cur + delta).toFixed(2)))));
        return;
      }
      const progBar = target.closest('.playback-bar, [data-testid="playback-progressbar"]');
      if (progBar) {
        e.preventDefault();
        e.stopPropagation();
        const pos = Spicetify.Player.getProgress?.() || 0;
        const dur = Spicetify.Player.getDuration?.() || 0;
        if (dur > 0) {
          const next = Math.max(0, Math.min(dur - 500, pos + (e.deltaY < 0 ? 5000 : -5000)));
          Spicetify.Player.seek(next);
        }
      }
    }, { passive: false, capture: true });
  }

  // ---- #35 Themes, Fonts, #38 Zen Mode, #41 Title Cleaner, UI Declutter ----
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
          --spice-main: #000000 !important; --spice-sidebar: #000000 !important;
          --spice-player: #000000 !important; --spice-card: #0a0a0a !important;
          background-color: #000000 !important;
        }
        body::before { opacity: 0 !important; }
        .Root__now-playing-bar { background: #000000 !important; border-top: 1px solid rgba(255,255,255,0.08) !important; }
      `);
    } else if (local.themePreset === "appleDark") {
      rules.push(`
        :root { --spice-button: #fa233b !important; --spice-button-active: #ff3b52 !important; --spice-main: #111114 !important; --spice-sidebar: #16161a !important; }
        .Root__now-playing-bar { background: rgba(24,24,28,0.88) !important; }
      `);
    } else if (local.themePreset === "appleLight") {
      rules.push(`
        :root { --spice-main: #f5f5f7 !important; --spice-sidebar: #ececef !important; --spice-card: #ffffff !important;
                --spice-text: #111114 !important; --spice-subtext: #555560 !important; --spice-button: #fa233b !important; }
        body::before { opacity: 0.12 !important; }
      `);
    } else if (local.themePreset === "spotifyClean") {
      rules.push(`body::before { opacity: 0 !important; } .Root__now-playing-bar { backdrop-filter:none !important; background:#121212 !important; }`);
    }

    if (local.customFont) {
      const f = local.customFont.replace(/["';{}]/g, "");
      rules.push(`body, button, input, select { font-family: "${f}", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important; }`);
    }
    if (!local.glassBackdrop && local.themePreset === "taurusGlass") {
      rules.push(`body::before { opacity: 0 !important; } .Root__now-playing-bar { backdrop-filter:none !important; background:#121212 !important; }`);
    }
    if (local.zenMode) {
      rules.push(`.Root__nav-bar, .Root__right-sidebar, .Root__globalNav { display: none !important; }`);
    }
    if (local.hideHomeChips) {
      rules.push(`[data-testid="home-page"] [role="list"][aria-label*="Filter"], .main-home-filterChipsContainer { display: none !important; }`);
    }
    if (local.hideMerchConcerts) {
      rules.push(`[data-testid="merch-shelf"], [data-testid="artist-merch-card"], [aria-label*="Merch"], [aria-label*="On Tour"], [aria-label*="Concerts"], section[aria-label*="Events"], section[aria-label*="Merch"] { display: none !important; }`);
    }
    if (local.hideVideosDj) {
      rules.push(`[data-testid="canvas-video"], [aria-label*="Music Videos"], section[aria-label*="Music videos"], [data-testid="short-form-video-carousel"] { display: none !important; }`);
    }
    el.textContent = rules.join("\n");
  }

  // ---- #41 DOM Title Cleaner for Now Playing bar ----
  function applyDomTitleCleaner() {
    if (!local.titleCleaner) return;
    const el = document.querySelector('[data-testid="context-item-link"]');
    if (el && el.textContent) {
      const cleaned = cleanDisplayTitle(el.textContent);
      if (cleaned && cleaned !== el.textContent) el.textContent = cleaned;
    }
  }

  // ---- #3 SponsorBlock for Podcasts ----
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
            Spicetify.showNotification?.(`SponsorBlock: saltado ${seg.category} (${Math.round(seg.end - seg.start)}s)`);
          } catch {}
          break;
        }
      }
    }
    return { loadSegmentsForEpisode, onProgress };
  })();

  // ---- #50 Full Taurus Config Export / Import (zero credentials) ----
  function exportAllConfigJson() {
    const bundle = {
      taurusSuiteVersion: "3.0.0",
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
    Spicetify.showNotification?.("Backup de Taurus Suite exportado (.json)");
  }

  function importAllConfigJson() {
    const inp = document.createElement("input");
    inp.type = "file";
    inp.accept = ".json,application/json";
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return;
      try {
        const parsed = JSON.parse(await f.text());
        if (parsed.localPrefs && typeof parsed.localPrefs === "object") {
          local = { ...local, ...parsed.localPrefs };
          saveLocalPrefs();
          applyUiTweaks();
          visualizer.sync();
        }
        if (parsed.dspConfig && typeof parsed.dspConfig === "object") {
          pushConfig(parsed.dspConfig);
        }
        Spicetify.showNotification?.("Backup de Taurus Suite restaurado correctamente");
        renderPanel();
      } catch {
        Spicetify.showNotification?.("Archivo JSON inválido", true);
      }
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
    Spicetify.showNotification?.(`Perfil DSP: ${name}`);
  }

  // ---- DSP API Sync + #9 Auto-Device Profile Switching ----
  async function fetchState() {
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

      // #9 Auto-switch DSP snapshot when Windows output device changes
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
    safeRenderPanel();
  }

  function pushConfig(patch) {
    pendingPatch = { ...(pendingPatch || {}), ...patch };
    state.config = { ...state.config, ...patch };
    syncButton();
    safeRenderPanel();

    if (sendTimer) return;
    sendTimer = setTimeout(async () => {
      sendTimer = null;
      const body = pendingPatch;
      pendingPatch = null;
      if (!body) return;
      try {
        const res = await fetch(`${API}/api/config`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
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
      safeRenderPanel();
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
          for (let i = 0; i < len; i++) {
            last = (last + 0.03 * (Math.random() * 2 - 1)) / 1.03;
            d[i] = last * 3.5;
          }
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
      masterGain = ctx.createGain();
      masterGain.gain.value = 0;
      masterGain.connect(ctx.destination);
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
      // Primary path: Native C++ WASAPI Ambient Mixer inside version.dll (100% reliable!)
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
        });
        return;
      }
      // Standalone Spicetify fallback (calibrated louder WebAudio gain)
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
  // LOSSLESS ENGINE + SOULSEEK DOWNLOADER + #16 PLAYLIST BATCH QUEUE
  // =========================================================================
  const losslessMgr = (() => {
    let lastUri = "", lastProgressMs = 0, matchedFile = "", seekTimer = null, lastSlskJobState = "idle";

    function normKey(s) {
      return String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
        .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
        .replace(/\s-\s.*\b(remaster|remastered|version|edit|mix|single|radio|deluxe|bonus)\b.*$/i, " ")
        .toLowerCase().replace(/[^a-z0-9]+/g, "");
    }

    function findLocalMatch(track) {
      if (!track || !track.rawTitle || track.isEpisode || !state.losslessFiles.length) return "";
      const tKey = normKey(track.rawTitle);
      const aKey = normKey(track.artist.split(",")[0] || "");
      if (!tKey) return "";
      let bestName = "", bestScore = -1;
      for (const f of state.losslessFiles) {
        const fKey = normKey(f.name.replace(/\.(flac|wav)$/i, ""));
        if (!fKey.includes(tKey)) continue;
        let sc = 10;
        if (aKey.length >= 2 && fKey.includes(aKey)) sc += 15;
        if (track.durationSec > 0 && f.durationSec > 0) {
          const diff = Math.abs(f.durationSec - track.durationSec);
          if (diff <= 3) sc += 12; else if (diff <= 10) sc += 5; else if (diff > 22) continue;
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
          Spicetify.showNotification?.(`Taurus Lossless: ${state.slsk.job.file} listo`);
          setTimeout(fetchState, 1800); setTimeout(fetchState, 4200);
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
          syncButton(); safeRenderPanel();
          setTimeout(fetchState, 1600); setTimeout(fetchState, 3800);
        }
      } catch {}
    }

    async function stop() {
      if (!state.connected) return;
      try {
        const res = await fetch(`${API}/api/lossless/stop`, { method: "POST" });
        if (res.ok) { state.lossless = { ...state.lossless, ...(await res.json()) }; syncButton(); safeRenderPanel(); }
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
      slskBusy = true; slskFeedback = "Verificando con Soulseek..."; renderPanel();
      try {
        const res = await fetch(`${SLSK_API}/slsk/account`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password }),
        });
        const d = await res.json();
        if (res.ok && d.ok) {
          slskUserDraft = ""; slskPassDraft = "";
          slskFeedback = `Conectado como ${d.username} (DPAPI)`;
          await fetchSlsk();
        } else { slskFeedback = d.error || "No se pudo iniciar sesión."; }
      } catch { slskFeedback = "Helper Soulseek (puerto 49733) no responde."; }
      finally { slskBusy = false; renderPanel(); }
    }

    async function logoutAccount() {
      try { await fetch(`${SLSK_API}/slsk/logout`, { method: "POST" }); slskFeedback = "Sesión cerrada."; await fetchSlsk(); renderPanel(); } catch {}
    }

    async function downloadCurrentTrack() {
      const tr = getCurrentTrack();
      if (!tr || !tr.rawTitle || tr.isEpisode) { Spicetify.showNotification?.("Reproduce una canción primero", true); return; }
      try {
        const res = await fetch(`${SLSK_API}/slsk/download`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: tr.rawTitle, artist: tr.artist, durationSec: tr.durationSec, hintSec: tr.positionSec, autoAttach: true }),
        });
        const d = await res.json();
        slskFeedback = res.ok ? "" : (d.error || "Error al iniciar descarga.");
        await fetchSlsk(); renderPanel();
      } catch { slskFeedback = "Helper Soulseek no disponible."; renderPanel(); }
    }

    // #16 Enqueue current playlist or album to Soulseek batch queue
    async function enqueueCurrentContext() {
      const tracks = await playlistTools.getActivePlaylistTracks();
      if (!tracks.length) {
        Spicetify.showNotification?.("Abre una playlist o cola primero para encolar FLAC", true);
        return;
      }
      try {
        const res = await fetch(`${SLSK_API}/slsk/queue`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tracks, maxGb: local.slskMaxGb || 10 }),
        });
        const d = await res.json();
        Spicetify.showNotification?.(d.message || d.error || "Cola actualizada");
        await fetchSlsk(); renderPanel();
      } catch { Spicetify.showNotification?.("Helper Soulseek no responde", true); }
    }

    async function queueAction(act) {
      try { await fetch(`${SLSK_API}/slsk/queue/${act}`, { method: "POST" }); await fetchSlsk(); renderPanel(); } catch {}
    }

    async function cancelDownload() {
      try { await fetch(`${SLSK_API}/slsk/cancel`, { method: "POST" }); await fetchSlsk(); renderPanel(); } catch {}
    }

    async function onSongChange() {
      const tr = getCurrentTrack();
      lastUri = tr?.uri || "";
      lastProgressMs = tr?.positionMs || 0;
      if (seekTimer) { clearTimeout(seekTimer); seekTimer = null; }
      matchedFile = "";
      if (!tr || tr.isEpisode) {
        if (state.lossless.active || state.lossless.state === "capturing" || state.lossless.state === "matching") stop();
        return;
      }
      if (!state.losslessFiles.length && state.connected) await refreshFiles();
      const hit = findLocalMatch(tr);
      matchedFile = hit;
      if (local.autoLossless && hit && state.connected) attachFile(hit, tr.positionSec);
      else if (state.lossless.active || state.lossless.state === "capturing" || state.lossless.state === "matching") stop();
    }

    function onProgress(posMs) {
      const tr = getCurrentTrack();
      const uri = tr?.uri || "";
      if (uri && uri === lastUri && matchedFile && local.autoLossless && state.connected) {
        if (Math.abs(posMs - lastProgressMs) > 2800) {
          if (seekTimer) clearTimeout(seekTimer);
          const hint = posMs / 1000;
          seekTimer = setTimeout(() => { seekTimer = null; if (matchedFile && local.autoLossless) attachFile(matchedFile, hint); }, 450);
        }
      }
      lastProgressMs = posMs;
    }

    return {
      refreshFiles, fetchSlsk, attachFile, stop, deleteFile,
      saveAccount, logoutAccount, downloadCurrentTrack, enqueueCurrentContext,
      queueAction, cancelDownload, onSongChange, onProgress,
    };
  })();

  // =========================================================================
  // PLAYBACK TOOLS: #4 AutoMix DJ, #7 Blocklist & True Shuffle, #14 Trim Silence,
  // #27 A-B Loop, #28 Bookmarks, #30 Stop After Track, #32 Smart Radio
  // =========================================================================
  const djTools = (() => {
    let loopA = null, loopB = null;
    let automixTriggeredUri = "";
    let lastSilenceSkipAt = 0;

    function checkBlocklist(tr) {
      if (!tr || tr.isEpisode) return false;
      const aLow = (tr.artist || "").toLowerCase();
      const tLow = (tr.rawTitle || "").toLowerCase();
      for (const ba of local.blockedArtists || []) {
        if (ba && aLow.includes(ba.toLowerCase())) {
          Spicetify.showNotification?.(`Taurus Block: saltado artista "${ba}"`);
          Spicetify.Player.next();
          return true;
        }
      }
      for (const kw of local.blockedKeywords || []) {
        if (kw && tLow.includes(kw.toLowerCase())) {
          Spicetify.showNotification?.(`Taurus Block: saltada palabra "${kw}"`);
          Spicetify.Player.next();
          return true;
        }
      }
      return false;
    }

    function onSongChange() {
      loopA = null; loopB = null;
      automixTriggeredUri = "";
      if (state.connected && Math.abs(state.config.djFilter) > 0.02) {
        pushConfig({ djFilter: 0 });
      }
      if (local.stopAfterTrack) {
        local.stopAfterTrack = false;
        saveLocalPrefs();
        setTimeout(() => { try { Spicetify.Player.pause(); } catch {} }, 120);
        Spicetify.showNotification?.("Taurus: pausado tras la canción anterior");
        safeRenderPanel();
        return;
      }
      const tr = getCurrentTrack();
      if (tr) checkBlocklist(tr);
    }

    function onProgress(posMs) {
      const tr = getCurrentTrack();
      if (!tr || !tr.isPlaying) return;

      // #27 A-B Loop
      if (loopA !== null && loopB !== null && loopB > loopA + 500 && posMs >= loopB) {
        try { Spicetify.Player.seek(loopA); } catch {}
        return;
      }

      // #4 AutoMix DJ (EQ-Swap sweep in last N seconds)
      if (local.autoMixEnabled && tr.durationMs > 25000 && !tr.isEpisode) {
        const remSec = (tr.durationMs - posMs) / 1000;
        const win = Math.max(3, Math.min(12, local.autoMixSec || 6));
        if (remSec <= win && remSec > 0.3) {
          const frac = 1 - remSec / win; // 0..1
          if (state.connected) pushConfig({ djFilter: Number((frac * 0.78).toFixed(2)) });
          if (remSec <= 1.2 && automixTriggeredUri !== tr.uri) {
            automixTriggeredUri = tr.uri;
            try { Spicetify.Player.next(); } catch {}
          }
        }
      }

      // #14 Trim Silence / Hidden Track Skip
      if (state.connected && state.config.trimSilenceEnabled && tr.durationMs > 20000) {
        const sil = state.meters.silenceSec || 0;
        const posSec = posMs / 1000;
        const remSec = (tr.durationMs - posMs) / 1000;
        if (sil >= (state.config.trimSilenceSec || 3.0) && (Date.now() - lastSilenceSkipAt) > 6000) {
          if (remSec < 45 && posSec > 15) {
            lastSilenceSkipAt = Date.now();
            Spicetify.showNotification?.(`Trim Silence: saltando silencio (${sil.toFixed(1)}s)`);
            try { Spicetify.Player.next(); } catch {}
          }
        }
      }
    }

    // #7 True Shuffle (Fisher-Yates over upcoming queue)
    async function trueShuffleQueue() {
      try {
        const q = Spicetify.Queue?.nextTracks || [];
        const uris = q.map((x) => x?.contextTrack?.uri).filter((u) => u && u.startsWith("spotify:track:"));
        if (uris.length < 2) {
          Spicetify.showNotification?.("Necesitas al menos 2 canciones en la cola", true);
          return;
        }
        // Fisher-Yates shuffle
        for (let i = uris.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [uris[i], uris[j]] = [uris[j], uris[i]];
        }
        if (Spicetify.Platform?.PlayerAPI?.clearQueue) await Spicetify.Platform.PlayerAPI.clearQueue();
        await Spicetify.addToQueue(uris.slice(0, 60).map((uri) => ({ uri })));
        Spicetify.showNotification?.(`True Shuffle: ${Math.min(60, uris.length)} pistas reordenadas (Fisher-Yates)`);
      } catch {
        Spicetify.showNotification?.("No se pudo reordenar la cola en esta vista", true);
      }
    }

    // #32 Smart Radio Queue Generator (filters blocked artists & today's plays)
    async function startSmartRadio() {
      const tr = getCurrentTrack();
      if (!tr || !tr.uri.startsWith("spotify:track:")) {
        Spicetify.showNotification?.("Reproduce una canción para generar Smart Radio", true);
        return;
      }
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
          if (blockedA.some((b) => b && a.includes(b))) return false;
          if (blockedK.some((k) => k && nm.includes(k))) return false;
          return true;
        });
        if (!picked.length) { Spicetify.showNotification?.("Sin recomendaciones nuevas disponibles", true); return; }
        await Spicetify.addToQueue(picked.slice(0, 20).map((t) => ({ uri: t.uri })));
        Spicetify.showNotification?.(`Smart Radio: ${Math.min(20, picked.length)} pistas frescas añadidas a la cola`);
      } catch {
        Spicetify.showNotification?.("API de recomendaciones no disponible en esta sesión", true);
      }
    }

    return {
      onSongChange, onProgress, trueShuffleQueue, startSmartRadio,
      setA: () => { loopA = Math.round(Spicetify.Player?.getProgress?.() || 0); safeRenderPanel(); },
      setB: () => { loopB = Math.round(Spicetify.Player?.getProgress?.() || 0); safeRenderPanel(); },
      clearLoop: () => { loopA = null; loopB = null; safeRenderPanel(); },
      getLoop: () => ({ a: loopA, b: loopB }),
    };
  })();

  // =========================================================================
  // #6 LISTENING STATS + #39 EXTENDED 10,000-TRACK PLAY LOG
  // =========================================================================
  const playStats = (() => {
    let loggedUri = "", startMs = 0, playTimer = null;

    function loadLog() {
      try {
        const arr = JSON.parse(localStorage.getItem(PLAYLOG_KEY) || "[]");
        return Array.isArray(arr) ? arr : [];
      } catch { return []; }
    }

    function saveEntry(entry) {
      const arr = loadLog();
      arr.push(entry);
      if (arr.length > 10000) arr.splice(0, arr.length - 10000);
      try { localStorage.setItem(PLAYLOG_KEY, JSON.stringify(arr)); } catch {}
      if (state.connected) {
        fetch(`${API}/api/playlog`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(entry),
        }).catch(() => {});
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
        saveEntry({
          ts: Date.now(), uri: cur.uri, title: cur.rawTitle, artist: cur.artist,
          durSec: cur.durationSec || 180, lossless: Boolean(state.lossless.active),
        });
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
        const ar = (e.artist || "Desconocido").split(",")[0].trim();
        byArtist.set(ar, (byArtist.get(ar) || 0) + 1);
        if (e.ts) hours[new Date(e.ts).getHours()]++;
      }
      const topTracks = [...byTrack.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
      const topArtists = [...byArtist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
      let peakHour = 0;
      for (let h = 1; h < 24; h++) if (hours[h] > hours[peakHour]) peakHour = h;
      return { totalPlays: log.length, totalMins: Math.round(totalSec / 60), topTracks, topArtists, peakHour, recent: log.slice(-40).reverse() };
    }

    return { loadLog, onSongChange, computeSummary };
  })();

  // =========================================================================
  // #18 PLAYLIST DEDUPLICATOR + JSON / CSV / M3U BACKUP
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
          const items = res?.items || [];
          return items.map((it) => ({
            uri: it.uri, uid: it.uid, title: it.name || "",
            artist: (it.artists || []).map((a) => a.name).join(", "),
            durationSec: Math.round((it.duration?.milliseconds || 0) / 1000),
          })).filter((x) => x.uri && x.title);
        } catch {}
      }
      // Fallback: current queue tracks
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
      if (!plUri) { Spicetify.showNotification?.("Abre una playlist propia primero", true); return; }
      const items = await getActivePlaylistTracks();
      const seen = new Set();
      const dups = [];
      for (const it of items) {
        const key = `${it.artist.toLowerCase()}::${it.title.toLowerCase()}`;
        if (seen.has(it.uri) || seen.has(key)) dups.push({ uri: it.uri, uid: it.uid });
        else { seen.add(it.uri); seen.add(key); }
      }
      if (!dups.length) { Spicetify.showNotification?.("Sin canciones duplicadas en esta playlist"); return; }
      try {
        await Spicetify.Platform.PlaylistAPI.remove(plUri, dups);
        Spicetify.showNotification?.(`Eliminados ${dups.length} duplicados de la playlist`);
      } catch {
        Spicetify.showNotification?.("No tienes permiso de edición en esta playlist", true);
      }
    }

    async function exportPlaylist(format) {
      const items = await getActivePlaylistTracks();
      if (!items.length) { Spicetify.showNotification?.("Abre una playlist para exportarla", true); return; }
      let content = "", mime = "text/plain", ext = format;
      if (format === "json") {
        content = JSON.stringify(items, null, 2); mime = "application/json";
      } else if (format === "csv") {
        const esc = (s) => `"${String(s || "").replace(/"/g, '""')}"`;
        content = "Artist,Title,DurationSec,URI\n" + items.map((i) => `${esc(i.artist)},${esc(i.title)},${i.durationSec},${esc(i.uri)}`).join("\n");
        mime = "text/csv";
      } else {
        content = "#EXTM3U\n" + items.map((i) => `#EXTINF:${i.durationSec},${i.artist} - ${i.title}\n${i.uri}`).join("\n");
      }
      const blob = new Blob([content], { type: mime });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `spotify-playlist-${new Date().toISOString().slice(0, 10)}.${ext}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      Spicetify.showNotification?.(`Exportadas ${items.length} pistas en .${ext.toUpperCase()}`);
    }

    return { activePlaylistUri, getActivePlaylistTracks, removeDuplicates, exportPlaylist };
  })();

  // =========================================================================
  // TRACK / WEB JAM / MINI-HUD / DISCORD RPC / OBS / RGB BRIDGE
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
          title: tr.title || "Spotify", artist: tr.artist, album: tr.album, cover: tr.cover,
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
      const needCmd = state.config.webJamEnabled || state.config.miniHudEnabled;
      if (!needCmd) return;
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
              Spicetify.showNotification?.("Web Jam: canción añadida a la cola");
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
  // #34 APPLE/ITUNES 3000x3000 HD COVER ART + #43 RGB DOMINANT COLOR EXTRACTOR
  // =========================================================================
  const coverEngine = (() => {
    const hdCache = new Map();
    let dominantRgb = [30, 215, 96];

    async function getHdCover(track) {
      if (!track) return "";
      if (!local.hdCovers) return track.cover || "";
      const key = `${track.artist}::${track.rawTitle}`;
      if (hdCache.has(key)) return hdCache.get(key) || track.cover || "";
      let best = track.cover || "";
      try {
        const q = encodeURIComponent(`${track.artist} ${track.rawTitle}`.trim());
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

    function extractColorAndPushRgb(imgUrl) {
      if (!imgUrl || !local.rgb?.enabled) return;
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
          pushRgbColor(1.0);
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

    return { getHdCover, extractColorAndPushRgb, pushRgbColor, syncRgbConfig, getRgb: () => dominantRgb };
  })();

  // =========================================================================
  // #5 LIGHTWEIGHT SYNCED LYRICS (LRCLIB + Translation + Romanization, <5MB RAM)
  // =========================================================================
  const lyricsEngine = (() => {
    const cache = new Map();
    const transCache = new Map();
    let curUri = "", lines = [], activeIdx = -1, overlayEl = null;

    // Compact phonetic romanizer for Cyrillic, Greek, Hiragana/Katakana
    const CYR = {
      а:"a",б:"b",в:"v",г:"g",д:"d",е:"e",ё:"yo",ж:"zh",з:"z",и:"i",й:"y",к:"k",л:"l",м:"m",
      н:"n",о:"o",п:"p",р:"r",с:"s",т:"t",у:"u",ф:"f",х:"kh",ц:"ts",ч:"ch",ш:"sh",щ:"shch",
      ъ:"",ы:"y",ь:"",э:"e",ю:"yu",я:"ya",
    };
    const KANA = {
      あ:"a",い:"i",う:"u",え:"e",お:"o",か:"ka",き:"ki",く:"ku",け:"ke",こ:"ko",さ:"sa",し:"shi",す:"su",せ:"se",そ:"so",
      た:"ta",ち:"chi",つ:"tsu",て:"te",と:"to",な:"na",に:"ni",ぬ:"nu",ね:"ne",の:"no",は:"ha",ひ:"hi",ふ:"fu",へ:"he",ほ:"ho",
      ま:"ma",み:"mi",む:"mu",め:"me",も:"mo",や:"ya",ゆ:"yu",よ:"yo",ら:"ra",り:"ri",る:"ru",れ:"re",ろ:"ro",わ:"wa",を:"o",ん:"n",
      が:"ga",ぎ:"gi",ぐ:"gu",げ:"ge",ご:"go",ざ:"za",じ:"ji",ず:"zu",ぜ:"ze",ぞ:"zo",だ:"da",で:"de",ど:"do",
      ば:"ba",び:"bi",ぶ:"bu",べ:"be",ぼ:"bo",ぱ:"pa",ぴ:"pi",ぷ:"pu",ぺ:"pe",ぽ:"po",
      ア:"a",イ:"i",ウ:"u",エ:"e",オ:"o",カ:"ka",キ:"ki",ク:"ku",ケ:"ke",コ:"ko",サ:"sa",シ:"shi",ス:"su",セ:"se",ソ:"so",
      タ:"ta",チ:"chi",ツ:"tsu",テ:"te",ト:"to",ナ:"na",ニ:"ni",ヌ:"nu",ネ:"ne",ノ:"no",ハ:"ha",ヒ:"hi",フ:"fu",ヘ:"he",ホ:"ho",
      マ:"ma",ミ:"mi",ム:"mu",メ:"me",モ:"mo",ヤ:"ya",ユ:"yu",ヨ:"yo",ラ:"ra",リ:"ri",ル:"ru",レ:"re",ロ:"ro",ワ:"wa",ヲ:"o",ン:"n",
    };

    function romanizeText(txt) {
      if (!txt || /^[\x00-\x7F\u00C0-\u024F]+$/.test(txt)) return "";
      let out = "";
      for (const ch of txt) {
        const lo = ch.toLowerCase();
        if (CYR[lo] !== undefined) out += CYR[lo];
        else if (KANA[ch] !== undefined) out += KANA[ch];
        else out += ch;
      }
      return out !== txt ? out : "";
    }

    async function translateLine(txt) {
      if (!txt || !local.lyricsTranslate) return "";
      const lang = local.lyricsTranslateLang || "es";
      const k = `${lang}:${txt}`;
      if (transCache.has(k)) return transCache.get(k);
      try {
        const u = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(lang)}&dt=t&q=${encodeURIComponent(txt)}`;
        const r = await fetch(u);
        if (r.ok) {
          const d = await r.json();
          const res = (d?.[0] || []).map((x) => x[0]).join("");
          if (res && res.toLowerCase() !== txt.toLowerCase()) {
            transCache.set(k, res);
            return res;
          }
        }
      } catch {}
      transCache.set(k, "");
      return "";
    }

    function parseLrc(lrcText) {
      const out = [];
      for (const raw of String(lrcText || "").split(/\r?\n/)) {
        const m = raw.match(/\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)/);
        if (m) {
          const ms = (parseInt(m[1], 10) * 60 + parseFloat(m[2])) * 1000;
          const text = m[3].trim();
          if (text) out.push({ ms, text, trans: "", rom: romanizeText(text) });
        }
      }
      return out.sort((a, b) => a.ms - b.ms);
    }

    async function loadForTrack(tr) {
      if (!tr || !tr.rawTitle || tr.isEpisode) { curUri = ""; lines = []; activeIdx = -1; renderOverlay(); return; }
      if (tr.uri === curUri) return;
      curUri = tr.uri;
      activeIdx = -1;
      if (cache.has(curUri)) { lines = cache.get(curUri); renderOverlay(); return; }
      lines = [];
      renderOverlay();
      try {
        const qs = new URLSearchParams({
          track_name: tr.rawTitle,
          artist_name: (tr.artist || "").split(",")[0].trim(),
          duration: String(tr.durationSec || 0),
        });
        const res = await fetch(`https://lrclib.net/api/get?${qs.toString()}`);
        if (res.ok) {
          const d = await res.json();
          if (d?.syncedLyrics) lines = parseLrc(d.syncedLyrics);
          else if (d?.plainLyrics) {
            lines = d.plainLyrics.split(/\r?\n/).filter(Boolean).map((text, idx) => ({ ms: idx * 3500, text, trans: "", rom: romanizeText(text) }));
          }
        }
      } catch {}
      cache.set(curUri, lines);
      renderOverlay();
    }

    function ensureOverlay() {
      if (overlayEl && document.body.contains(overlayEl)) return overlayEl;
      overlayEl = document.createElement("div");
      overlayEl.id = LYRICS_ID;
      overlayEl.style.cssText =
        "position:fixed;left:50%;transform:translateX(-50%);bottom:102px;max-width:min(640px,80vw);padding:10px 18px;border-radius:16px;" +
        "background:rgba(16,18,24,0.82);border:1px solid rgba(255,255,255,0.14);color:#fff;text-align:center;z-index:9998;" +
        "box-shadow:0 12px 32px rgba(0,0,0,0.45);display:none;cursor:pointer;";
      overlayEl.title = "Clic para ocultar letras flotantes";
      overlayEl.addEventListener("click", () => { local.lyricsEnabled = false; saveLocalPrefs(); renderOverlay(); safeRenderPanel(); });
      document.body.appendChild(overlayEl);
      return overlayEl;
    }

    async function onProgress(posMs) {
      if (!lines.length) return;
      let idx = -1;
      for (let i = 0; i < lines.length; i++) {
        if (posMs + 150 >= lines[i].ms) idx = i; else break;
      }
      if (idx !== activeIdx) {
        activeIdx = idx;
        if (idx >= 0 && local.lyricsTranslate && !lines[idx].trans) {
          lines[idx].trans = await translateLine(lines[idx].text);
        }
        renderOverlay();
        fullscreenView.updateLyric();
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
      let html = `<div style="font-size:16px;font-weight:750;line-height:1.3">${cur.text}</div>`;
      if (local.lyricsRomanize && cur.rom) html += `<div style="font-size:12px;color:#93c5fd;margin-top:2px">${cur.rom}</div>`;
      if (local.lyricsTranslate && cur.trans) html += `<div style="font-size:12.5px;color:#86efac;margin-top:2px">${cur.trans}</div>`;
      if (next) html += `<div style="font-size:11.5px;color:rgba(255,255,255,0.45);margin-top:3px">${next}</div>`;
      overlayEl.innerHTML = html;
      overlayEl.style.display = "block";
    }

    return {
      loadForTrack, onProgress, renderOverlay,
      currentLine: () => (activeIdx >= 0 && lines[activeIdx] ? lines[activeIdx].text : ""),
      getLines: () => lines,
      getActiveIdx: () => activeIdx,
    };
  })();

  // =========================================================================
  // #37 EXTENDED CREDITS & SONG INFO (MusicBrainz public API, zero key)
  // =========================================================================
  async function fetchTrackCredits(tr) {
    if (!tr || !tr.rawTitle) return "Sin canción reproduciéndose.";
    try {
      const q = encodeURIComponent(`recording:"${tr.rawTitle}" AND artist:"${(tr.artist || "").split(",")[0]}"`);
      const res = await fetch(`https://musicbrainz.org/ws/2/recording/?query=${q}&fmt=json&limit=1`, {
        headers: { Accept: "application/json" },
      });
      if (!res.ok) throw new Error();
      const d = await res.json();
      const rec = d?.recordings?.[0];
      if (!rec) return "No encontrado en MusicBrainz.";
      const rel = rec.releases?.[0];
      const tags = (rec.tags || []).slice(0, 5).map((t) => t.name).join(", ");
      const parts = [
        `Grabación: ${rec.title}`,
        rec["first-release-date"] ? `Año original: ${rec["first-release-date"]}` : "",
        rel?.title ? `Edición: ${rel.title} (${rel.country || "?"})` : "",
        tags ? `Géneros/Tags: ${tags}` : "",
      ].filter(Boolean);
      return parts.join(" · ");
    } catch {
      return "Error consultando MusicBrainz.";
    }
  }

  // =========================================================================
  // #33 CINEMATIC FULLSCREEN MODE (Lightweight, HD Cover, Lyrics, Clock, Lossless)
  // =========================================================================
  const fullscreenView = (() => {
    let el = null, open = false, timer = null;

    function build() {
      if (el) return el;
      el = document.createElement("div");
      el.id = FULLSCREEN_ID;
      el.style.cssText =
        "position:fixed;inset:0;z-index:999998;display:none;flex-direction:column;align-items:center;justify-content:center;gap:18px;" +
        "background:radial-gradient(circle at 50% 35%, rgba(30,45,60,0.95), #07080c 85%);color:#fff;padding:36px;user-select:none;";
      el.innerHTML = `
        <button id="tfs-close" style="position:absolute;top:22px;right:26px;background:rgba(255,255,255,0.12);border:1px solid rgba(255,255,255,0.18);color:#fff;border-radius:10px;padding:7px 14px;cursor:pointer;font-weight:700">Cerrar (ESC)</button>
        <div id="tfs-clock" style="position:absolute;top:24px;left:28px;font-size:15px;font-weight:650;color:rgba(255,255,255,0.68)"></div>
        <img id="tfs-cover" style="width:min(340px,42vh);height:min(340px,42vh);border-radius:24px;object-fit:cover;box-shadow:0 26px 70px rgba(0,0,0,0.72)"/>
        <div style="text-align:center;max-width:720px">
          <div id="tfs-title" style="font-size:30px;font-weight:800;letter-spacing:-0.02em"></div>
          <div id="tfs-artist" style="font-size:17px;color:rgba(255,255,255,0.7);margin-top:4px"></div>
          <div id="tfs-badges" style="margin-top:10px;display:flex;gap:8px;justify-content:center"></div>
        </div>
        <div id="tfs-lyric" style="min-height:56px;max-width:740px;text-align:center;font-size:21px;font-weight:700;color:#fff;line-height:1.35"></div>
        <div style="display:flex;gap:18px;align-items:center">
          <button id="tfs-prev" class="ts-btn" style="padding:10px 16px;font-size:15px">⏮</button>
          <button id="tfs-play" class="ts-btn ts-btn-pri" style="padding:12px 24px;font-size:16px">⏯</button>
          <button id="tfs-next" class="ts-btn" style="padding:10px 16px;font-size:15px">⏭</button>
        </div>
      `;
      document.body.appendChild(el);
      el.querySelector("#tfs-close").addEventListener("click", () => setOpen(false));
      el.querySelector("#tfs-prev").addEventListener("click", () => Spicetify.Player?.back?.());
      el.querySelector("#tfs-play").addEventListener("click", () => Spicetify.Player?.togglePlay?.());
      el.querySelector("#tfs-next").addEventListener("click", () => Spicetify.Player?.next?.());
      return el;
    }

    async function refresh() {
      if (!open || !el) return;
      const tr = getCurrentTrack();
      const now = new Date();
      el.querySelector("#tfs-clock").textContent = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      if (tr) {
        el.querySelector("#tfs-title").textContent = tr.title || "Spotify";
        el.querySelector("#tfs-artist").textContent = tr.artist || "";
        const covUrl = await coverEngine.getHdCover(tr);
        if (covUrl) el.querySelector("#tfs-cover").src = covUrl;
        const rgb = coverEngine.getRgb();
        el.style.background = `radial-gradient(circle at 50% 30%, rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.34), #07080c 78%)`;
      }
      const ll = state.lossless;
      let badges = "";
      if (ll.active) badges += `<span class="ts-badge-ll">LOSSLESS · ${ll.fileBitDepth || 16}b/${Math.round((ll.fileSampleRate || 44100) / 1000)}kHz</span>`;
      if (state.meters.bpm > 0) badges += `<span class="ts-btn" style="cursor:default">${Math.round(state.meters.bpm)} BPM</span>`;
      if (state.meters.lufs > -60) badges += `<span class="ts-btn" style="cursor:default">${state.meters.lufs.toFixed(1)} LUFS</span>`;
      el.querySelector("#tfs-badges").innerHTML = badges;
      updateLyric();
    }

    function updateLyric() {
      if (!open || !el) return;
      const idx = lyricsEngine.getActiveIdx();
      const all = lyricsEngine.getLines();
      const cur = idx >= 0 ? all[idx] : null;
      const nxt = idx >= 0 ? all[idx + 1] : null;
      el.querySelector("#tfs-lyric").innerHTML = cur
        ? `<div>${cur.text}</div>${cur.trans && local.lyricsTranslate ? `<div style="font-size:15px;color:#86efac;margin-top:4px">${cur.trans}</div>` : ""}${nxt ? `<div style="font-size:14px;color:rgba(255,255,255,0.42);margin-top:5px">${nxt.text}</div>` : ""}`
        : "";
    }

    function setOpen(next) {
      build();
      open = next;
      el.style.display = open ? "flex" : "none";
      lyricsEngine.renderOverlay();
      if (open) {
        refresh();
        if (!timer) timer = setInterval(refresh, 1500);
        try { document.documentElement.requestFullscreen?.(); } catch {}
      } else {
        if (timer) { clearInterval(timer); timer = null; }
        try { if (document.fullscreenElement) document.exitFullscreen?.(); } catch {}
      }
    }

    return { setOpen, refresh, updateLyric, isOpen: () => open };
  })();

  // =========================================================================
  // #36 4-MODE LIVE VISUALIZER (Bars / Mirrored / Oscilloscope / Analog VU)
  // + #3 LUFS/Peak + #31 BPM + #14 Silence + #43 Beat RGB Feed
  // =========================================================================
  const visualizer = (() => {
    let canvas = null, ctx = null, timer = null, inFlight = false;
    let cachedAccent = "#1ed760", wasIdleCleared = false;
    let smooth = new Float32Array(32);

    function refreshAccent() {
      const v = getComputedStyle(document.documentElement).getPropertyValue("--spice-button").trim();
      if (v) cachedAccent = v;
    }

    function ensureCanvas() {
      if (canvas && document.body.contains(canvas)) return canvas;
      canvas = document.createElement("canvas");
      canvas.id = VIZ_ID;
      canvas.width = 480; canvas.height = 32;
      canvas.style.cssText =
        "position:fixed;left:50%;transform:translateX(-50%);bottom:0;width:min(460px,42vw);height:30px;pointer-events:none;z-index:9999;opacity:0.84;will-change:transform;contain:strict;";
      document.body.appendChild(canvas);
      ctx = canvas.getContext("2d");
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

    async function tick() {
      if (!state.connected) return;
      if (!local.visualizer && canvas) canvas.style.display = "none";
      if (document.hidden || !window.Spicetify?.Player?.isPlaying?.()) {
        if (ctx && !wasIdleCleared) { ctx.clearRect(0, 0, canvas.width, canvas.height); smooth.fill(0); wasIdleCleared = true; }
        return;
      }
      if (inFlight) return;
      inFlight = true;
      wasIdleCleared = false;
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
        if (local.rgb?.enabled && local.rgb?.mode === "beat") {
          const bass = ((bands[0] || 0) + (bands[1] || 0) + (bands[2] || 0)) / 3;
          coverEngine.pushRgbColor(bass);
        }
        if (!local.visualizer) return;
        ensureCanvas();
        canvas.style.display = "block";
        const w = canvas.width, h = canvas.height;
        ctx.clearRect(0, 0, w, h);
        const mode = local.vizMode || "bars";

        if (mode === "scope" && Array.isArray(d.waveform) && d.waveform.length) {
          ctx.strokeStyle = cachedAccent;
          ctx.lineWidth = 2;
          ctx.beginPath();
          const pts = d.waveform;
          for (let i = 0; i < pts.length; i++) {
            const x = (i / (pts.length - 1)) * w;
            const y = h * 0.5 - Math.max(-1, Math.min(1, pts[i])) * (h * 0.45);
            if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.stroke();
        } else if (mode === "vu") {
          const drawVu = (y, label, lvl) => {
            ctx.fillStyle = "rgba(255,255,255,0.14)";
            ctx.fillRect(24, y, w - 32, 9);
            const fw = Math.max(2, (w - 32) * Math.max(0, Math.min(1, lvl)));
            const grad = ctx.createLinearGradient(24, 0, w - 8, 0);
            grad.addColorStop(0, "#1ed760"); grad.addColorStop(0.75, "#facc15"); grad.addColorStop(1, "#ef4444");
            ctx.fillStyle = grad;
            ctx.fillRect(24, y, fw, 9);
            ctx.fillStyle = "#fff"; ctx.font = "bold 9px sans-serif"; ctx.fillText(label, 6, y + 8);
          };
          drawVu(4, "L", d.vuL || 0);
          drawVu(18, "R", d.vuR || 0);
        } else {
          const n = Math.min(32, bands.length);
          const slot = w / Math.max(1, n);
          ctx.fillStyle = cachedAccent;
          for (let i = 0; i < n; i++) {
            const target = Number(bands[i] || 0);
            smooth[i] = target > smooth[i] ? target * 0.7 + smooth[i] * 0.3 : smooth[i] * 0.78;
            const bh = Math.max(1.5, smooth[i] * (h - 2));
            const x = i * slot + 3, bw = Math.max(3, slot - 6);
            ctx.globalAlpha = 0.35 + smooth[i] * 0.65;
            if (mode === "mirror") ctx.fillRect(x, (h - bh) * 0.5, bw, bh);
            else ctx.fillRect(x, h - bh, bw, bh);
          }
          ctx.globalAlpha = 1;
        }
      } catch {} finally { inFlight = false; }
    }

    function sync() {
      const want = needSpectrumPolling();
      const interval = local.visualizer ? 66 : 350;
      if (want && !timer) {
        refreshAccent();
        timer = setInterval(tick, interval);
      } else if (!want && timer) {
        clearInterval(timer); timer = null; inFlight = false;
        if (canvas) canvas.style.display = "none";
      }
    }

    return { sync, refreshAccent };
  })();

  // --- 04_ui_panel.js ---
  // =========================================================================
  // 8-TAB LIQUID GLASS CONTROL PANEL UI (ALL 50 FEATURES, STANDALONE + FULL)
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
    if (c.vocalEnabled) out.push(c.vocalLevel < 50 ? "Karaoke" : "Vocal");
    if (c.pitchEnabled) out.push("Pitch");
    if (c.spatialEnabled) out.push("Spatial");
    if (c.crossfeedEnabled) out.push("BS2B");
    if (c.bassEnabled || c.subBassEnabled) out.push("Bass");
    if (c.eqEnabled) out.push("EQ");
    if (c.lofiEnabled) out.push("Lo-Fi");
    if (c.pan8DEnabled) out.push("8D");
    if (c.convolverEnabled && c.convolverFile) out.push("HRIR");
    if (local.ambientEnabled) out.push("Ambient");
    if (c.webJamEnabled) out.push("Jam");
    return out;
  }

  function syncButton() {
    if (!playbarBtn) return;
    const active = activeFeatureNames();
    playbarBtn.active = Boolean(state.lossless.active || (state.connected && state.config.masterEnabled && active.length > 0) || local.ambientEnabled);
    playbarBtn.label = state.connected
      ? `Taurus Audio Suite v3 (${active.length ? active.join(" · ") : "Off"})`
      : "Taurus Suite v3 (Modo Spicetify Standalone)";
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent = `
      #${PANEL_ID} {
        position:fixed; right:18px; bottom:92px; width:472px; max-height:80vh;
        display:none; flex-direction:column; overflow:hidden;
        border-radius:20px; color:#f5f5f7; z-index:999999; user-select:none;
        font-family:var(--encore-body-font-stack,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);
        background:linear-gradient(155deg,rgba(26,28,36,0.92),rgba(12,13,18,0.96));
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
      .ts-tab { padding:5px 4px; border-radius:9px; border:1px solid transparent; background:rgba(255,255,255,0.03); color:rgba(255,255,255,0.64); font-size:11px; font-weight:650; cursor:pointer; transition:all 110ms; }
      .ts-tab:hover { background:rgba(255,255,255,0.09); color:#fff; }
      .ts-tab.active { background:rgba(255,255,255,0.16); border-color:rgba(255,255,255,0.18); color:#fff; }
      .ts-body { padding:12px 15px 14px; overflow-y:auto; display:flex; flex-direction:column; gap:9px; }
      .ts-body::-webkit-scrollbar { width:5px; }
      .ts-body::-webkit-scrollbar-thumb { background:rgba(255,255,255,0.18); border-radius:99px; }
      .ts-card { background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.08); border-radius:13px; padding:10px 12px; display:flex; flex-direction:column; gap:7px; }
      .ts-row { display:flex; align-items:center; justify-content:space-between; gap:8px; }
      .ts-wrap { display:flex; flex-wrap:wrap; gap:5px; }
      .ts-label { font-size:12.5px; font-weight:650; color:#fff; }
      .ts-hint { font-size:11px; color:rgba(255,255,255,0.56); line-height:1.3; }
      .ts-sw { position:relative; width:40px; height:22px; border-radius:999px; background:rgba(255,255,255,0.16); border:1px solid rgba(255,255,255,0.12); cursor:pointer; padding:0; flex-shrink:0; transition:background 140ms; }
      .ts-sw.on { background:var(--spice-button,#1ed760); border-color:transparent; }
      .ts-sw::after { content:""; position:absolute; top:2px; left:2px; width:16px; height:16px; border-radius:50%; background:#fff; transition:transform 140ms; box-shadow:0 1px 4px rgba(0,0,0,0.4); }
      .ts-sw.on::after { transform:translateX(18px); }
      .ts-grid3 { display:grid; grid-template-columns:repeat(3,1fr); gap:5px; }
      .ts-grid4 { display:grid; grid-template-columns:repeat(4,1fr); gap:5px; }
      .ts-pill { background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.08); border-radius:9px; padding:5px 7px; text-align:left; cursor:pointer; color:rgba(255,255,255,0.88); font-size:11px; font-weight:600; transition:all 110ms; }
      .ts-pill:hover { background:rgba(255,255,255,0.13); }
      .ts-pill.sel { background:rgba(30,215,96,0.2); border-color:var(--spice-button,#1ed760); color:#fff; }
      .ts-pill small { display:block; font-size:9.5px; color:rgba(255,255,255,0.52); font-weight:500; }
      .ts-sl { display:flex; flex-direction:column; gap:3px; }
      .ts-sl-top { display:flex; justify-content:space-between; font-size:11.5px; color:rgba(255,255,255,0.84); }
      .ts-sl-top span:last-child { color:rgba(255,255,255,0.58); font-variant-numeric:tabular-nums; }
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
      .ts-sel-input { width:100%; padding:6px 9px; border-radius:8px; background:rgba(0,0,0,0.4); border:1px solid rgba(255,255,255,0.14); color:#fff; font-size:12px; outline:none; }
      .ts-url { font-family:monospace; font-size:11.5px; padding:6px 9px; border-radius:8px; background:rgba(30,215,96,0.13); border:1px solid rgba(30,215,96,0.36); color:#d8ffe5; word-break:break-all; cursor:pointer; }
      .ts-prog { width:100%; height:6px; border-radius:99px; background:rgba(255,255,255,0.12); overflow:hidden; }
      .ts-prog-bar { height:100%; background:linear-gradient(90deg,#1ed760,#38bdf8); transition:width 200ms; }
      .ts-ll-item { display:flex; align-items:center; justify-content:space-between; gap:6px; padding:6px 8px; border-radius:9px; background:rgba(255,255,255,0.045); border:1px solid rgba(255,255,255,0.07); }
      .ts-ll-item.active { border-color:var(--spice-button,#1ed760); background:rgba(30,215,96,0.12); }
      .ts-ll-name { font-size:11.5px; font-weight:600; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:240px; }
      .ts-ll-meta { font-size:10px; color:rgba(255,255,255,0.52); }
      .ts-foot { display:flex; align-items:center; justify-content:space-between; padding:8px 15px 11px; border-top:1px solid rgba(255,255,255,0.09); font-size:10.5px; color:rgba(255,255,255,0.52); }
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
    row.innerHTML = `<div style="min-width:0;flex:1"><div class="ts-label">${title}</div>${hint ? `<div class="ts-hint">${hint}</div>` : ""}</div>`;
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

  function renderPanel() {
    buildPanel();
    const c = state.config;
    const t = state.telemetry;
    const ll = state.lossless;
    const sys = state.system;
    panelEl.innerHTML = "";

    // Header
    const head = document.createElement("div"); head.className = "ts-head";
    const hLeft = document.createElement("div");
    const statusLabel = !state.connected
      ? "Modo Spicetify Standalone (instala version.dll para DSP/Lossless)"
      : t.hookInstalled && t.framesProcessed > 0
        ? `WASAPI · ${(t.sampleRate / 1000).toFixed(t.sampleRate % 1000 ? 1 : 0)} kHz · ${t.lastProcessUs} µs${sys.duckingActive ? " · DUCK" : ""}`
        : "WASAPI v3.0 listo (solo Spotify.exe)";
    const llBadge = ll.active ? `<span class="ts-badge-ll">LOSSLESS ${ll.fileBitDepth || 16}b/${Math.round((ll.fileSampleRate || 44100) / 1000)}k</span>` : "";
    const recBadge = sys.recording ? `<span class="ts-badge-rec">REC ${Math.round(sys.recordSec)}s</span>` : "";
    hLeft.innerHTML = `<div class="ts-title-row"><span class="ts-title">Taurus Suite v3</span>${llBadge}${recBadge}</div><div class="ts-sub"><span class="ts-dot ${state.connected && t.hookInstalled ? "live" : ""}"></span><span>${statusLabel}</span></div>`;
    head.append(hLeft, makeToggle(c.masterEnabled, (v) => pushConfig({ masterEnabled: v })));
    panelEl.appendChild(head);

    // 8 Tabs (2 neat rows of 4)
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
        activeTab = id;
        visualizer.sync();
        if (id === "lossless" || id === "system") Promise.all([losslessMgr.refreshFiles(), losslessMgr.fetchSlsk()]).then(() => safeRenderPanel());
        renderPanel();
      });
      tabs.appendChild(tb);
    }
    panelEl.appendChild(tabs);

    const body = document.createElement("div"); body.className = "ts-body";
    if (!state.connected && ["reverb", "spatial", "lossless"].includes(activeTab)) {
      const bn = document.createElement("div"); bn.className = "ts-banner";
      bn.textContent = "Motor nativo WASAPI (version.dll) no detectado. Todas las funciones de DJ, Lyrics, Stats, Temas, Playlists y Ambient WebAudio funcionan aquí; para DSP en tiempo real y Lossless FLAC ejecuta install.ps1 del repositorio en Windows.";
      body.appendChild(bn);
    }

    if (activeTab === "reverb") {
      // #26 Snapshots A/B
      const cSnap = document.createElement("div"); cSnap.className = "ts-card";
      const sr = document.createElement("div"); sr.className = "ts-row";
      sr.innerHTML = `<span class="ts-label">Perfiles DSP instantáneos (A/B)</span>`;
      const bSaveS = document.createElement("button"); bSaveS.className = "ts-btn"; bSaveS.textContent = "+ Guardar actual";
      bSaveS.addEventListener("click", () => {
        const nm = window.prompt("Nombre para este perfil DSP:");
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

      // FDN Reverb (9 Taurus presets)
      const cRev = document.createElement("div"); cRev.className = "ts-card";
      cRev.appendChild(makeOptRow("FDN Reverb (9 Presets Taurus)", "", c.reverbEnabled, (v) => pushConfig({ reverbEnabled: v })));
      const grid = document.createElement("div"); grid.className = "ts-grid3";
      for (const p of state.presets) {
        const b = document.createElement("button");
        b.className = "ts-pill" + (c.reverbPreset === p.index ? " sel" : "");
        b.innerHTML = `${p.name}<small>${p.mix}% · ${p.decay}s</small>`;
        b.addEventListener("click", () => pushConfig({ reverbPreset: p.index, reverbEnabled: true }));
        grid.appendChild(b);
      }
      cRev.append(grid,
        makeSlider("Amount", Math.round(c.reverbAmount), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ reverbAmount: v })),
        makeSlider("Decay", Number(c.reverbDecayScale).toFixed(2), 0.3, 2.5, 0.05, (v) => `${Number(v).toFixed(2)}x`, (v) => pushConfig({ reverbDecayScale: v })),
        makeSlider("Damping", Math.round(c.reverbDamping), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ reverbDamping: v })),
        makeSlider("Width", Math.round(c.reverbWidth), 0, 150, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ reverbWidth: v }))
      );
      body.appendChild(cRev);

      // #1 Karaoke / Vocal Remover & Isolator
      const cVoc = document.createElement("div"); cVoc.className = "ts-card";
      cVoc.appendChild(makeOptRow("Karaoke / Control de Voz (Sing)", "0% = Karaoke · 100% = Normal · 200% = A Capella", c.vocalEnabled, (v) => pushConfig({ vocalEnabled: v })));
      cVoc.appendChild(makeSlider("Nivel Vocal", Math.round(c.vocalLevel), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ vocalLevel: v, vocalEnabled: true })));
      body.appendChild(cVoc);

      // #2 Pitch Shift (432 Hz, ±12 st) + Varispeed FLAC
      const cPit = document.createElement("div"); cPit.className = "ts-card";
      cPit.appendChild(makeOptRow("Pitch Shift & Varispeed (432 Hz / Slowed / Nightcore)", "Pitch en tiempo real + velocidad analógica en FLAC", c.pitchEnabled, (v) => pushConfig({ pitchEnabled: v })));
      const pBtns = document.createElement("div"); pBtns.className = "ts-grid4";
      [["440 Hz", 0, 1.0], ["432 Hz", -0.32, 1.0], ["Slowed", -2.0, 0.85], ["Nightcore", 3.0, 1.22]].forEach(([lbl, st, sp]) => {
        const b = document.createElement("button"); b.className = "ts-pill"; b.textContent = lbl;
        b.addEventListener("click", () => pushConfig({ pitchEnabled: st !== 0, pitchSemitones: st, losslessSpeed: sp }));
        pBtns.appendChild(b);
      });
      cPit.append(pBtns,
        makeSlider("Afinación (Semitonos)", Number(c.pitchSemitones).toFixed(2), -12, 12, 0.05, (v) => `${v >= 0 ? "+" : ""}${Number(v).toFixed(2)} st`, (v) => pushConfig({ pitchSemitones: v, pitchEnabled: Math.abs(v) > 0.01 })),
        makeSlider("Velocidad Varispeed (FLAC)", Number(c.losslessSpeed).toFixed(2), 0.5, 2.0, 0.02, (v) => `${Number(v).toFixed(2)}x`, (v) => pushConfig({ losslessSpeed: v }))
      );
      body.appendChild(cPit);

      // #12 Vinyl / Analog Tape Lo-Fi + #4 Manual DJ Filter
      const cLofi = document.createElement("div"); cLofi.className = "ts-card";
      cLofi.appendChild(makeOptRow("Vinilo / Cinta Lo-Fi (Analog FX)", "Wow & flutter + calidez de cinta + crepitación", c.lofiEnabled, (v) => pushConfig({ lofiEnabled: v })));
      cLofi.append(
        makeSlider("Wow & Flutter", Math.round(c.lofiWowFlutter), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ lofiWowFlutter: v })),
        makeSlider("Crepitación Vinilo", Math.round(c.lofiCrackle), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ lofiCrackle: v })),
        makeSlider("Calidez Cinta", Math.round(c.lofiWarmth), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ lofiWarmth: v })),
        makeSlider("Filtro DJ (LPF <-> HPF)", Number(c.djFilter).toFixed(2), -1, 1, 0.02, (v) => (Math.abs(v) < 0.03 ? "Off" : v < 0 ? `LPF ${Math.round(-v * 100)}%` : `HPF ${Math.round(v * 100)}%`), (v) => pushConfig({ djFilter: v }))
      );
      body.appendChild(cLofi);

    } else if (activeTab === "spatial") {
      // Spatial + Wide + BS2B + 8D + Tube
      const cSp = document.createElement("div"); cSp.className = "ts-card";
      cSp.append(
        makeOptRow("Spatial Audio", "Bajos centrados <180Hz + fase all-pass + foco vocal", c.spatialEnabled, (v) => pushConfig({ spatialEnabled: v })),
        makeSlider("Width", Math.round(c.spatialWidth), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ spatialWidth: v })),
        makeSlider("Depth", Math.round(c.spatialDepth), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ spatialDepth: v })),
        makeSlider("Vocal Focus", Math.round(c.spatialVocalFocus), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ spatialVocalFocus: v })),
        makeOptRow("BS2B Crossfeed (Audífonos)", "", c.crossfeedEnabled, (v) => pushConfig({ crossfeedEnabled: v }))
      );
      const cg = document.createElement("div"); cg.className = "ts-grid3";
      ["Jan Meier", "Chu Moy", "Default"].forEach((nm, idx) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (c.crossfeedPreset === idx ? " sel" : ""); b.textContent = nm;
        b.addEventListener("click", () => pushConfig({ crossfeedPreset: idx, crossfeedEnabled: true }));
        cg.appendChild(b);
      });
      cSp.append(cg,
        makeOptRow("Stereo Widener (>150 Hz)", "", c.wideEnabled, (v) => pushConfig({ wideEnabled: v })),
        makeSlider("Wide Level", Math.round(c.wideLevel), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ wideLevel: v })),
        makeOptRow("8D Audio", "", c.pan8DEnabled, (v) => pushConfig({ pan8DEnabled: v })),
        makeSlider("Velocidad 8D", Number(c.pan8DSpeedHz).toFixed(2), 0.05, 1.5, 0.05, (v) => `${Number(v).toFixed(2)} Hz`, (v) => pushConfig({ pan8DSpeedHz: v }))
      );
      body.appendChild(cSp);

      // Bass + #21 Sub-Bass + #11 Exciter + #20 De-Esser & Subsonic + Tube
      const cEnh = document.createElement("div"); cEnh.className = "ts-card";
      cEnh.append(
        makeOptRow("Dynamic Bass Boost", "Low-shelf 100 Hz sin saturación", c.bassEnabled, (v) => pushConfig({ bassEnabled: v })),
        makeSlider("Bass Gain", Number(c.bassGainDb).toFixed(1), 0, 12, 0.5, (v) => `+${Number(v).toFixed(1)} dB`, (v) => pushConfig({ bassGainDb: v })),
        makeOptRow("Sub-Bass Synthesizer (MaxxBass)", "Genera sub-armónicos 35–70 Hz", c.subBassEnabled, (v) => pushConfig({ subBassEnabled: v })),
        makeSlider("Sub-Bass", Math.round(c.subBassLevel), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ subBassLevel: v })),
        makeOptRow("Aural Exciter (Restaurador Agudos)", "Armónicos >6 kHz para Ogg/MP3", c.exciterEnabled, (v) => pushConfig({ exciterEnabled: v })),
        makeSlider("Exciter Drive", Math.round(c.exciterDrive), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ exciterDrive: v })),
        makeOptRow("De-Esser Vocal (5–8 kHz)", "Suaviza sibilancias chillonas", c.deesserEnabled, (v) => pushConfig({ deesserEnabled: v })),
        makeSlider("De-Esser", Math.round(c.deesserAmount), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ deesserAmount: v })),
        makeSlider("Filtro Sub-sónico HPF", Math.round(c.subsonicHz), 0, 80, 5, (v) => (v < 15 ? "Off" : `${Math.round(v)} Hz`), (v) => pushConfig({ subsonicHz: v < 15 ? 0 : v })),
        makeOptRow("Tube Warmth (Válvulas)", "", c.tubeEnabled, (v) => pushConfig({ tubeEnabled: v })),
        makeSlider("Tube Drive", Number(c.tubeDriveDb).toFixed(1), 0, 12, 0.5, (v) => `${Number(v).toFixed(1)} dB`, (v) => pushConfig({ tubeDriveDb: v }))
      );
      body.appendChild(cEnh);

      // 15-Band EQ + AutoEq
      const cEq = document.createElement("div"); cEq.className = "ts-card";
      cEq.appendChild(makeOptRow("Ecualizador 15 Bandas + AutoEq", "", c.eqEnabled, (v) => pushConfig({ eqEnabled: v })));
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
        sl.addEventListener("input", () => { gains[i] = Number(sl.value); pushConfig({ eqEnabled: true, eqGains: [...gains] }); });
        const lb = document.createElement("span"); lb.textContent = EQ_LABELS[i];
        col.append(sl, lb); rack.appendChild(col);
      }
      const bAuto = document.createElement("button"); bAuto.className = "ts-btn"; bAuto.textContent = "Importar curva AutoEq (GraphicEQ: ...)";
      bAuto.addEventListener("click", () => {
        const pasted = window.prompt("Pega texto AutoEq (GraphicEQ: 20 -1.2; 40 0.5; ...):");
        if (!pasted) return;
        const mapped = parseAutoEqText(pasted);
        if (mapped) { pushConfig({ eqEnabled: true, eqGains: mapped }); Spicetify.showNotification?.("AutoEq aplicado"); }
        else Spicetify.showNotification?.("Formato no reconocido", true);
      });
      cEq.append(rack, bAuto); body.appendChild(cEq);

      // #23 7-Room Convolver + #3 Night + #22 Multiband + #19 Channel Tools + #25 Smart ReplayGain
      const cMast = document.createElement("div"); cMast.className = "ts-card";
      cMast.appendChild(makeOptRow("Convolver HRIR / Salas Reales (7 incluidos)", "%APPDATA%\\TaurusReverb\\ir", c.convolverEnabled, (v) => pushConfig({ convolverEnabled: v, convolverFile: c.convolverFile || state.irFiles[0] || "" })));
      const sel = document.createElement("select"); sel.className = "ts-sel-input";
      const o0 = document.createElement("option"); o0.value = ""; o0.textContent = "-- Selecciona sala / HRIR --"; sel.appendChild(o0);
      for (const fn of state.irFiles) {
        const o = document.createElement("option"); o.value = fn; o.textContent = fn;
        if (fn === c.convolverFile) o.selected = true; sel.appendChild(o);
      }
      sel.addEventListener("change", () => pushConfig({ convolverFile: sel.value, convolverEnabled: Boolean(sel.value) }));
      cMast.append(sel,
        makeSlider("Mezcla Convolver", Math.round(c.convolverMix), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ convolverMix: v })),
        makeOptRow("Compresor Nocturno (Late Night)", "Sube pasajes bajos y controla picos de noche", c.nightModeEnabled, (v) => pushConfig({ nightModeEnabled: v })),
        makeSlider("Nivel Nocturno", Math.round(c.nightModeAmount), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ nightModeAmount: v })),
        makeOptRow("Compresor Multibanda 3 Bandas (Broadcast)", "Densidad constante tipo radio/mastering", c.multibandEnabled, (v) => pushConfig({ multibandEnabled: v })),
        makeSlider("Drive Multibanda", Math.round(c.multibandDrive), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ multibandDrive: v })),
        makeOptRow("Smart ReplayGain (LUFS automático)", "Nivela volumen real entre Ogg y FLAC", c.smartGainEnabled, (v) => pushConfig({ smartGainEnabled: v })),
        makeSlider("Objetivo LUFS", Math.round(c.smartGainTargetLufs), -23, -8, 1, (v) => `${Math.round(v)} LUFS`, (v) => pushConfig({ smartGainTargetLufs: v })),
        makeSlider("Balance L / R", Number(c.balance).toFixed(2), -1, 1, 0.02, (v) => (Math.abs(v) < 0.02 ? "Centro" : v < 0 ? `L ${Math.round(-v * 100)}%` : `R ${Math.round(v * 100)}%`), (v) => pushConfig({ balance: v })),
        makeSlider("Ganancia Salida", Number(c.outputGainDb).toFixed(1), -12, 6, 0.5, (v) => `${v >= 0 ? "+" : ""}${Number(v).toFixed(1)} dB`, (v) => pushConfig({ outputGainDb: v }))
      );
      const chRow = document.createElement("div"); chRow.className = "ts-grid4";
      [["Mono", "monoMode"], ["Swap L/R", "swapLR"], ["Fase L", "invertPhaseL"], ["Fase R", "invertPhaseR"]].forEach(([lbl, key]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (c[key] ? " sel" : ""); b.textContent = lbl;
        b.addEventListener("click", () => pushConfig({ [key]: !c[key] }));
        chRow.appendChild(b);
      });
      cMast.appendChild(chRow); body.appendChild(cMast);

    } else if (activeTab === "lossless") {
      const cSt = document.createElement("div"); cSt.className = "ts-card";
      cSt.appendChild(makeOptRow("Auto-Lossless (FLAC / WAV)", "Sustituye el PCM de Spotify por FLAC local antes del DSP", local.autoLossless, (v) => {
        local.autoLossless = v; saveLocalPrefs(); if (v) losslessMgr.onSongChange(); else losslessMgr.stop(); renderPanel();
      }));
      const stMap = {
        idle: "En espera (reproduce una canción con FLAC local o descárgala)",
        capturing: `Capturando 3 s de referencia para sincronizar ${ll.file}...`,
        matching: `Correlación cruzada en ${ll.file}...`,
        playing: `ACTIVO · ${ll.file} (${ll.fileBitDepth}b/${(ll.fileSampleRate / 1000).toFixed(1)}kHz · match ${(ll.matchScore * 100).toFixed(1)}% · ${ll.replacedSec.toFixed(0)}s)`,
        no_match: ll.error || "El FLAC no coincide con la pista.",
        error: ll.error || "Error Lossless.",
      };
      const stBox = document.createElement("div"); stBox.className = "ts-hint";
      stBox.style.color = ll.active ? "#86efac" : (ll.state === "error" || ll.state === "no_match") ? "#fca5a5" : "rgba(255,255,255,0.72)";
      stBox.textContent = stMap[ll.state] || ll.state;
      cSt.appendChild(stBox);
      if (ll.active || ll.state === "capturing" || ll.state === "matching") {
        const acts = document.createElement("div"); acts.className = "ts-row";
        const bStop = document.createElement("button"); bStop.className = "ts-btn ts-btn-danger"; bStop.textContent = "Detener Lossless";
        bStop.addEventListener("click", () => losslessMgr.stop());
        const bRe = document.createElement("button"); bRe.className = "ts-btn"; bRe.textContent = "Re-anclar";
        bRe.addEventListener("click", () => { const cur = getCurrentTrack(); losslessMgr.attachFile(ll.file, cur ? cur.positionSec : -1); });
        acts.append(bStop, bRe); cSt.appendChild(acts);
      }
      body.appendChild(cSt);

      // Soulseek 1-Click + #16 Batch Playlist Queue
      const cDl = document.createElement("div"); cDl.className = "ts-card";
      const tr = getCurrentTrack();
      const job = state.slsk.job || {};
      const q = state.slsk.queue || {};
      const jobActive = ["searching", "queued", "downloading"].includes(job.state);
      const r1 = document.createElement("div"); r1.className = "ts-row";
      r1.innerHTML = `<div style="min-width:0;flex:1"><div class="ts-label">Soulseek FLAC Downloader</div><div class="ts-hint" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${tr?.rawTitle ? `${tr.artist} - ${tr.rawTitle}` : "Sin canción"}</div></div>`;
      if (jobActive) {
        const bc = document.createElement("button"); bc.className = "ts-btn ts-btn-danger"; bc.textContent = "Cancelar";
        bc.addEventListener("click", () => losslessMgr.cancelDownload()); r1.appendChild(bc);
      } else {
        const bg = document.createElement("button"); bg.className = "ts-btn ts-btn-pri"; bg.textContent = "Descargar FLAC";
        bg.disabled = !state.slsk.available || !state.slsk.configured || !tr?.rawTitle || tr.isEpisode;
        bg.style.opacity = bg.disabled ? "0.45" : "1";
        bg.addEventListener("click", () => losslessMgr.downloadCurrentTrack()); r1.appendChild(bg);
      }
      cDl.appendChild(r1);
      if (jobActive || job.state === "done" || job.state === "error") {
        const ji = document.createElement("div"); ji.className = "ts-hint";
        ji.style.color = job.state === "error" ? "#fca5a5" : job.state === "done" ? "#86efac" : "rgba(255,255,255,0.78)";
        ji.textContent = job.error || job.detail || job.state; cDl.appendChild(ji);
        if (jobActive) {
          const pr = document.createElement("div"); pr.className = "ts-prog";
          pr.innerHTML = `<div class="ts-prog-bar" style="width:${Math.max(6, Math.round((job.progress || 0) * 100))}%"></div>`;
          cDl.appendChild(pr);
        }
      }
      // #16 Batch Queue Controls
      const qr = document.createElement("div"); qr.className = "ts-wrap";
      const bEnq = document.createElement("button"); bEnq.className = "ts-btn"; bEnq.textContent = "Encolar playlist actual (FLAC)";
      bEnq.disabled = !state.slsk.available || !state.slsk.configured;
      bEnq.addEventListener("click", () => losslessMgr.enqueueCurrentContext());
      qr.appendChild(bEnq);
      if (q.remaining > 0) {
        const bP = document.createElement("button"); bP.className = "ts-btn"; bP.textContent = q.paused ? "Reanudar cola" : "Pausar cola";
        bP.addEventListener("click", () => losslessMgr.queueAction(q.paused ? "resume" : "pause"));
        const bC = document.createElement("button"); bC.className = "ts-btn ts-btn-danger"; bC.textContent = "Limpiar";
        bC.addEventListener("click", () => losslessMgr.queueAction("clear"));
        qr.append(bP, bC);
      }
      cDl.appendChild(qr);
      if (q.total > 0 || q.diskUsedMb > 0) {
        const qi = document.createElement("div"); qi.className = "ts-hint";
        qi.textContent = `Cola: ${q.completed || 0}/${q.total || 0} listas (${q.remaining || 0} pendientes) · Disco: ${q.diskUsedMb || 0} MB / ${local.slskMaxGb} GB`;
        cDl.appendChild(qi);
      }
      body.appendChild(cDl);

      // Soulseek Account
      const cAcc = document.createElement("div"); cAcc.className = "ts-card";
      if (state.slsk.configured) {
        const r = document.createElement("div"); r.className = "ts-row";
        r.innerHTML = `<div><div class="ts-label">Soulseek: ${state.slsk.username}</div><div class="ts-hint">Credenciales cifradas con Windows DPAPI</div></div>`;
        const bo = document.createElement("button"); bo.className = "ts-btn ts-btn-danger"; bo.textContent = "Salir";
        bo.addEventListener("click", () => losslessMgr.logoutAccount()); r.appendChild(bo); cAcc.appendChild(r);
      } else {
        const h = document.createElement("div"); h.innerHTML = `<div class="ts-label">Cuenta Soulseek (gratuita)</div><div class="ts-hint">Se cifra con DPAPI local</div>`;
        const uI = document.createElement("input"); uI.className = "ts-sel-input"; uI.placeholder = "Usuario Soulseek"; uI.value = slskUserDraft;
        uI.addEventListener("input", () => { slskUserDraft = uI.value; });
        const pI = document.createElement("input"); pI.className = "ts-sel-input"; pI.type = "password"; pI.placeholder = "Contraseña"; pI.value = slskPassDraft;
        pI.addEventListener("input", () => { slskPassDraft = pI.value; });
        const bs = document.createElement("button"); bs.className = "ts-btn ts-btn-pri"; bs.textContent = slskBusy ? "Verificando..." : "Verificar y guardar";
        bs.disabled = slskBusy || !state.slsk.available;
        bs.addEventListener("click", () => losslessMgr.saveAccount(slskUserDraft.trim(), slskPassDraft));
        cAcc.append(h, uI, pI, bs);
      }
      if (slskFeedback) { const fb = document.createElement("div"); fb.className = "ts-hint"; fb.style.color = "#fcd34d"; fb.textContent = slskFeedback; cAcc.appendChild(fb); }
      body.appendChild(cAcc);

      // #13 24-bit WAV Stream Recorder
      const cRec = document.createElement("div"); cRec.className = "ts-card";
      const rr = document.createElement("div"); rr.className = "ts-row";
      rr.innerHTML = `<div><div class="ts-label">Grabador Interno 24-bit WAV</div><div class="ts-hint">${sys.recording ? `Grabando ${sys.recordFile} (${sys.recordSec.toFixed(1)}s)` : "%APPDATA%\\TaurusReverb\\recordings\\"}</div></div>`;
      if (sys.recording) {
        const bSt = document.createElement("button"); bSt.className = "ts-btn ts-btn-danger"; bSt.textContent = "Detener REC";
        bSt.addEventListener("click", () => fetch(`${API}/api/record/stop`, { method: "POST" }).then(() => fetchState()));
        rr.appendChild(bSt);
      } else {
        const bPost = document.createElement("button"); bPost.className = "ts-btn ts-btn-pri"; bPost.textContent = "REC Post-DSP";
        bPost.addEventListener("click", () => fetch(`${API}/api/record/start`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: tr?.rawTitle ? `${tr.artist} - ${tr.rawTitle}` : "Spotify-Mix", postDsp: true }) }).then(() => fetchState()));
        const bDry = document.createElement("button"); bDry.className = "ts-btn"; bDry.textContent = "REC Seco";
        bDry.addEventListener("click", () => fetch(`${API}/api/record/start`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: tr?.rawTitle ? `${tr.artist} - ${tr.rawTitle} (Dry)` : "Spotify-Dry", postDsp: false }) }).then(() => fetchState()));
        rr.append(bPost, bDry);
      }
      cRec.appendChild(rr); body.appendChild(cRec);

      // Local Library
      const cLib = document.createElement("div"); cLib.className = "ts-card";
      const lr = document.createElement("div"); lr.className = "ts-row";
      lr.innerHTML = `<div><div class="ts-label">Biblioteca Lossless local (${state.losslessFiles.length})</div><div class="ts-hint">%APPDATA%\\TaurusReverb\\lossless</div></div>`;
      const bRf = document.createElement("button"); bRf.className = "ts-btn"; bRf.textContent = "Actualizar";
      bRf.addEventListener("click", () => losslessMgr.refreshFiles().then(() => renderPanel())); lr.appendChild(bRf); cLib.appendChild(lr);
      if (!state.losslessFiles.length) {
        const emp = document.createElement("div"); emp.className = "ts-hint"; emp.textContent = "Sin archivos .flac/.wav aún."; cLib.appendChild(emp);
      } else {
        for (const f of state.losslessFiles.slice(0, 25)) {
          const it = document.createElement("div"); it.className = "ts-ll-item" + (ll.active && ll.file === f.name ? " active" : "");
          const mb = (f.sizeBytes / 1048576).toFixed(1);
          const rk = f.sampleRate ? `${(f.sampleRate / 1000).toFixed(f.sampleRate % 1000 ? 1 : 0)} kHz` : "?";
          it.innerHTML = `<div style="min-width:0"><div class="ts-ll-name">${f.name}</div><div class="ts-ll-meta">${f.bitDepth || "?"}b · ${rk} · ${mb} MB</div></div>`;
          const bs = document.createElement("div"); bs.style.cssText = "display:flex;gap:4px";
          const bp = document.createElement("button"); bp.className = "ts-btn"; bp.textContent = "Anclar";
          bp.addEventListener("click", () => { const cur = getCurrentTrack(); losslessMgr.attachFile(f.name, cur ? cur.positionSec : -1); });
          const bd = document.createElement("button"); bd.className = "ts-btn ts-btn-danger"; bd.textContent = "✕";
          bd.addEventListener("click", () => losslessMgr.deleteFile(f.name));
          bs.append(bp, bd); it.appendChild(bs); cLib.appendChild(it);
        }
      }
      body.appendChild(cLib);

    } else if (activeTab === "ambient") {
      // FIXED Native WASAPI Ambient Sounds + Sleep Timer
      const cAmb = document.createElement("div"); cAmb.className = "ts-card";
      cAmb.appendChild(makeOptRow(
        "Ambient Sounds (Motor WASAPI Nativo)",
        state.connected ? "Mezclado en C++ directo en WASAPI (100% audible incluso en pausa)" : "Modo WebAudio Standalone",
        local.ambientEnabled,
        (v) => { local.ambientEnabled = v; saveLocalPrefs(); ambientEngine.sync(); syncButton(); renderPanel(); }
      ));
      cAmb.appendChild(makeSlider("Volumen Maestro Ambient", Math.round(local.ambientMaster * 100), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => {
        local.ambientMaster = v / 100; saveLocalPrefs(); ambientEngine.sync();
      }));
      for (const [key, label] of [["rain", "Lluvia (Rain)"], ["fire", "Fuego (Crackling Fire)"], ["ocean", "Océano (Waves)"], ["brown", "Ruido Marrón (Focus)"], ["cafe", "Café (Murmur)"]]) {
        cAmb.appendChild(makeSlider(label, Math.round((local.ambientLevels[key] || 0) * 100), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => {
          local.ambientLevels[key] = v / 100;
          if (v > 0 && !local.ambientEnabled) local.ambientEnabled = true;
          saveLocalPrefs(); ambientEngine.sync(); syncButton();
        }));
      }
      cAmb.appendChild(makeOptRow("Pausar Ambient en podcasts", "", local.ambientPodcastPause, (v) => { local.ambientPodcastPause = v; saveLocalPrefs(); renderPanel(); }));
      const rem = ambientEngine.remainingText();
      const sLbl = document.createElement("div"); sLbl.className = "ts-hint";
      sLbl.textContent = rem ? `Temporizador activo: ${rem}` : "Temporizador de sueño:";
      const sg = document.createElement("div"); sg.className = "ts-grid3";
      for (const mins of [0, 15, 30, 45, 60]) {
        const b = document.createElement("button"); b.className = "ts-pill" + (local.sleepMinutes === mins ? " sel" : "");
        b.textContent = mins === 0 ? "Off" : `${mins} min`;
        b.addEventListener("click", () => { ambientEngine.setSleepTimer(mins); renderPanel(); });
        sg.appendChild(b);
      }
      cAmb.append(sLbl, sg); body.appendChild(cAmb);

    } else if (activeTab === "dj") {
      // Live Meters (#3 LUFS / True Peak + #31 BPM)
      const cM = document.createElement("div"); cM.className = "ts-card";
      const mt = state.meters;
      cM.innerHTML = `<div class="ts-label">Medidores en vivo (WASAPI)</div>
        <div class="ts-grid3">
          <div class="ts-pill" style="cursor:default">BPM<small>${mt.bpm > 0 ? Math.round(mt.bpm) + " BPM" : "Detectando..."}</small></div>
          <div class="ts-pill" style="cursor:default">LUFS<small>${mt.lufs > -65 ? mt.lufs.toFixed(1) + " LUFS" : "-∞"}</small></div>
          <div class="ts-pill" style="cursor:default">True Peak<small>${mt.truePeakDb > -80 ? mt.truePeakDb.toFixed(1) + " dBFS" : "-∞"}</small></div>
        </div>`;
      body.appendChild(cM);

      // #4 AutoMix DJ + #30 Stop After Track + #14 Trim Silence + #29 Smooth Fade + #47 Wheel Control
      const cDj = document.createElement("div"); cDj.className = "ts-card";
      cDj.append(
        makeOptRow("AutoMix DJ (EQ-Swap Crossfade)", "Barre graves al final de cada pista y enlaza la siguiente", local.autoMixEnabled, (v) => { local.autoMixEnabled = v; saveLocalPrefs(); renderPanel(); }),
        makeSlider("Duración AutoMix", local.autoMixSec || 6, 3, 12, 1, (v) => `${Math.round(v)} s`, (v) => { local.autoMixSec = v; saveLocalPrefs(); }),
        makeOptRow("Pausar al terminar esta canción", "Stop After Current Track", local.stopAfterTrack, (v) => { local.stopAfterTrack = v; saveLocalPrefs(); renderPanel(); }),
        makeOptRow("Fade suave en Play/Pause (WASAPI)", "Elimina clics/cortes secos al reanudar", c.smoothFadeEnabled, (v) => pushConfig({ smoothFadeEnabled: v })),
        makeOptRow("Recortar silencios largos (Trim Silence)", "Salta silencios muertos / hidden tracks", c.trimSilenceEnabled, (v) => { pushConfig({ trimSilenceEnabled: v }); visualizer.sync(); }),
        makeOptRow("Control fino con rueda del ratón", "Volumen ±2% y progreso ±5s en barra inferior", local.wheelFineControl, (v) => { local.wheelFineControl = v; saveLocalPrefs(); renderPanel(); })
      );
      const qActs = document.createElement("div"); qActs.className = "ts-wrap";
      const bShuf = document.createElement("button"); bShuf.className = "ts-btn ts-btn-pri"; bShuf.textContent = "True Shuffle (Fisher-Yates)";
      bShuf.addEventListener("click", () => djTools.trueShuffleQueue());
      const bRad = document.createElement("button"); bRad.className = "ts-btn"; bRad.textContent = "Smart Radio (sin repetidas hoy)";
      bRad.addEventListener("click", () => djTools.startSmartRadio());
      qActs.append(bShuf, bRad); cDj.appendChild(qActs);
      body.appendChild(cDj);

      // #27 A-B Loop & #28 Track Bookmarks
      const cLp = document.createElement("div"); cLp.className = "ts-card";
      const lp = djTools.getLoop();
      const fmtS = (ms) => ms == null ? "--:--" : `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
      cLp.innerHTML = `<div class="ts-label">A-B Loop & Marcadores</div><div class="ts-hint">Bucle actual: A = ${fmtS(lp.a)} · B = ${fmtS(lp.b)}</div>`;
      const lpBtns = document.createElement("div"); lpBtns.className = "ts-wrap";
      const bA = document.createElement("button"); bA.className = "ts-btn"; bA.textContent = "Marcar A"; bA.addEventListener("click", djTools.setA);
      const bB = document.createElement("button"); bB.className = "ts-btn"; bB.textContent = "Marcar B"; bB.addEventListener("click", djTools.setB);
      const bCl = document.createElement("button"); bCl.className = "ts-btn ts-btn-danger"; bCl.textContent = "Limpiar Loop"; bCl.addEventListener("click", djTools.clearLoop);
      const bBm = document.createElement("button"); bBm.className = "ts-btn ts-btn-pri"; bBm.textContent = "+ Guardar Timestamp";
      bBm.addEventListener("click", () => {
        const cur = getCurrentTrack(); if (!cur?.uri) return;
        const lbl = window.prompt("Etiqueta del marcador:", `Drop ${fmtS(cur.positionMs)}`) || fmtS(cur.positionMs);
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
          b.addEventListener("click", () => Spicetify.Player?.seek?.(bm.ms));
          b.addEventListener("contextmenu", (e) => { e.preventDefault(); bms.splice(idx, 1); saveLocalPrefs(); renderPanel(); });
          bWrap.appendChild(b);
        });
        cLp.appendChild(bWrap);
      }
      body.appendChild(cLp);

      // #7 Artist & Keyword Blocklist Auto-Skip
      const cBlk = document.createElement("div"); cBlk.className = "ts-card";
      cBlk.innerHTML = `<div class="ts-label">Bloqueo de Artistas / Palabras (Auto-Skip)</div><div class="ts-hint">Salta al instante si aparece en radio, mix o feat</div>`;
      const blkBtns = document.createElement("div"); blkBtns.className = "ts-wrap";
      const bBA = document.createElement("button"); bBA.className = "ts-btn"; bBA.textContent = "+ Bloquear artista actual";
      bBA.addEventListener("click", () => {
        const cur = getCurrentTrack();
        const name = window.prompt("Artista a bloquear:", cur?.artist?.split(",")[0] || "");
        if (name && !local.blockedArtists.includes(name.trim())) { local.blockedArtists.push(name.trim()); saveLocalPrefs(); renderPanel(); }
      });
      const bBK = document.createElement("button"); bBK.className = "ts-btn"; bBK.textContent = "+ Bloquear palabra (ej. remix, live)";
      bBK.addEventListener("click", () => {
        const kw = window.prompt("Palabra en título a saltar automáticamente:");
        if (kw && !local.blockedKeywords.includes(kw.trim())) { local.blockedKeywords.push(kw.trim()); saveLocalPrefs(); renderPanel(); }
      });
      blkBtns.append(bBA, bBK); cBlk.appendChild(blkBtns);
      const chips = document.createElement("div"); chips.className = "ts-wrap";
      local.blockedArtists.forEach((a, i) => {
        const ch = document.createElement("button"); ch.className = "ts-btn ts-btn-danger"; ch.textContent = `Artista: ${a} ✕`;
        ch.addEventListener("click", () => { local.blockedArtists.splice(i, 1); saveLocalPrefs(); renderPanel(); }); chips.appendChild(ch);
      });
      local.blockedKeywords.forEach((k, i) => {
        const ch = document.createElement("button"); ch.className = "ts-btn ts-btn-danger"; ch.textContent = `Palabra: ${k} ✕`;
        ch.addEventListener("click", () => { local.blockedKeywords.splice(i, 1); saveLocalPrefs(); renderPanel(); }); chips.appendChild(ch);
      });
      if (chips.childElementCount) cBlk.appendChild(chips);
      body.appendChild(cBlk);

    } else if (activeTab === "lyrics") {
      // #5 LRCLIB Lightweight Lyrics + #33 Fullscreen + #34 HD Covers + #37 Credits
      const cLy = document.createElement("div"); cLy.className = "ts-card";
      cLy.append(
        makeOptRow("Letras Sincronizadas Ligeras (LRCLIB)", "Sin login, <5 MB RAM, clic para ocultar", local.lyricsEnabled, (v) => {
          local.lyricsEnabled = v; saveLocalPrefs(); if (v) lyricsEngine.loadForTrack(getCurrentTrack()); lyricsEngine.renderOverlay(); renderPanel();
        }),
        makeOptRow("Traducir letras en vivo (Español)", "", local.lyricsTranslate, (v) => { local.lyricsTranslate = v; saveLocalPrefs(); lyricsEngine.renderOverlay(); renderPanel(); }),
        makeOptRow("Romanizar letras (Japonés / Cirílico)", "", local.lyricsRomanize, (v) => { local.lyricsRomanize = v; saveLocalPrefs(); lyricsEngine.renderOverlay(); renderPanel(); }),
        makeOptRow("Portadas HD (Apple/iTunes 1400px+)", "", local.hdCovers, (v) => { local.hdCovers = v; saveLocalPrefs(); renderPanel(); })
      );
      const lyActs = document.createElement("div"); lyActs.className = "ts-wrap";
      const bFs = document.createElement("button"); bFs.className = "ts-btn ts-btn-pri"; bFs.textContent = "Pantalla Completa Cinemática (Shift+F)";
      bFs.addEventListener("click", () => { setOpen(false); fullscreenView.setOpen(true); });
      const bCr = document.createElement("button"); bCr.className = "ts-btn"; bCr.textContent = "Créditos / Info (MusicBrainz)";
      bCr.addEventListener("click", async () => { creditsPreview = "Consultando MusicBrainz..."; renderPanel(); creditsPreview = await fetchTrackCredits(getCurrentTrack()); renderPanel(); });
      lyActs.append(bFs, bCr); cLy.appendChild(lyActs);
      if (creditsPreview) { const cp = document.createElement("div"); cp.className = "ts-hint"; cp.style.color = "#bae6fd"; cp.textContent = creditsPreview; cLy.appendChild(cp); }
      body.appendChild(cLy);

      // #36 4-Mode Visualizer
      const cViz = document.createElement("div"); cViz.className = "ts-card";
      cViz.appendChild(makeOptRow("Visualizador en vivo", "4 modos sobre el PCM real de Spotify", local.visualizer, (v) => { local.visualizer = v; saveLocalPrefs(); visualizer.sync(); renderPanel(); }));
      const vm = document.createElement("div"); vm.className = "ts-grid4";
      [["bars", "FFT Barras"], ["mirror", "Espejo"], ["scope", "Osciloscopio"], ["vu", "VU Meter"]].forEach(([id, lbl]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (local.vizMode === id ? " sel" : ""); b.textContent = lbl;
        b.addEventListener("click", () => { local.vizMode = id; local.visualizer = true; saveLocalPrefs(); visualizer.sync(); renderPanel(); });
        vm.appendChild(b);
      });
      cViz.appendChild(vm); body.appendChild(cViz);

      // #35 Themes, Fonts, #38 Zen Mode, #41 Title Cleaner, Declutter
      const cTh = document.createElement("div"); cTh.className = "ts-card";
      cTh.innerHTML = `<div class="ts-label">Tema Visual y Tipografía</div>`;
      const tg = document.createElement("div"); tg.className = "ts-grid3";
      [["taurusGlass", "TaurusGlass"], ["amoled", "AMOLED #000"], ["appleDark", "Apple Dark"], ["appleLight", "Apple Light"], ["spotifyClean", "Spotify Clean"]].forEach(([id, lbl]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (local.themePreset === id ? " sel" : ""); b.textContent = lbl;
        b.addEventListener("click", () => { local.themePreset = id; saveLocalPrefs(); applyUiTweaks(); renderPanel(); });
        tg.appendChild(b);
      });
      const fSel = document.createElement("select"); fSel.className = "ts-sel-input";
      [["", "Fuente por defecto"], ["Segoe UI Variable", "Segoe UI Variable"], ["Inter", "Inter"], ["Consolas", "Consolas Mono"], ["Georgia", "Georgia Serif"]].forEach(([val, lbl]) => {
        const o = document.createElement("option"); o.value = val; o.textContent = lbl; if (local.customFont === val) o.selected = true; fSel.appendChild(o);
      });
      fSel.addEventListener("change", () => { local.customFont = fSel.value; saveLocalPrefs(); applyUiTweaks(); });
      cTh.append(tg, fSel,
        makeOptRow("Zen Mode (Ocultar barras laterales)", "", local.zenMode, (v) => { local.zenMode = v; saveLocalPrefs(); applyUiTweaks(); renderPanel(); }),
        makeOptRow("Limpiador de títulos (Title Cleaner)", "Oculta '- Remastered' / '(Deluxe)' en la vista", local.titleCleaner, (v) => { local.titleCleaner = v; saveLocalPrefs(); applyDomTitleCleaner(); renderPanel(); }),
        makeOptRow("Ocultar Merch y Conciertos", "", local.hideMerchConcerts, (v) => { local.hideMerchConcerts = v; saveLocalPrefs(); applyUiTweaks(); renderPanel(); }),
        makeOptRow("Ocultar chips Home / videos Canvas", "", local.hideHomeChips, (v) => { local.hideHomeChips = v; local.hideVideosDj = v; saveLocalPrefs(); applyUiTweaks(); renderPanel(); })
      );
      body.appendChild(cTh);

    } else if (activeTab === "stats") {
      // #6 Listening Stats / Local Wrapped
      const sum = playStats.computeSummary();
      const cWr = document.createElement("div"); cWr.className = "ts-card";
      cWr.innerHTML = `<div class="ts-label">Wrapped Local en Vivo (Play Log)</div>
        <div class="ts-grid3">
          <div class="ts-pill" style="cursor:default">Reproducciones<small>${sum.totalPlays}</small></div>
          <div class="ts-pill" style="cursor:default">Minutos<small>${sum.totalMins} min</small></div>
          <div class="ts-pill" style="cursor:default">Hora pico<small>${String(sum.peakHour).padStart(2, "0")}:00</small></div>
        </div>`;
      if (sum.topArtists.length) {
        const ta = document.createElement("div"); ta.className = "ts-hint";
        ta.innerHTML = `<b>Top Artistas:</b> ` + sum.topArtists.slice(0, 5).map(([n, cnt]) => `${n} (${cnt})`).join(" · ");
        cWr.appendChild(ta);
      }
      if (sum.topTracks.length) {
        const tt = document.createElement("div"); tt.className = "ts-hint";
        tt.innerHTML = `<b>Top Canciones:</b><br>` + sum.topTracks.slice(0, 5).map(([n, cnt]) => `• ${n} (${cnt}x)`).join("<br>");
        cWr.appendChild(tt);
      }
      body.appendChild(cWr);

      // #40 Custom Tags
      const cTag = document.createElement("div"); cTag.className = "ts-card";
      const rT = document.createElement("div"); rT.className = "ts-row";
      rT.innerHTML = `<span class="ts-label">Etiquetas Personalizadas (Custom Tags)</span>`;
      const bAddTag = document.createElement("button"); bAddTag.className = "ts-btn ts-btn-pri"; bAddTag.textContent = "+ Etiquetar actual";
      bAddTag.addEventListener("click", () => {
        const cur = getCurrentTrack(); if (!cur?.uri) return;
        const tag = window.prompt("Etiqueta (ej. gym, noche, drop):")?.trim().toLowerCase().replace(/^#/, "");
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
          Spicetify.showNotification?.(`Encoladas ${uris.length} pistas de #${tg}`);
        });
        tw.appendChild(b);
      }
      if (!tw.childElementCount) tw.innerHTML = `<span class="ts-hint">Etiqueta canciones para lanzar colas rápidas por mood.</span>`;
      cTag.appendChild(tw); body.appendChild(cTag);

      // #18 Playlist Deduplicator & Backup + #42 Quick Search Filters
      const cPl = document.createElement("div"); cPl.className = "ts-card";
      cPl.innerHTML = `<div class="ts-label">Playlists: Anti-Duplicados, Backup y Filtros Rápidos</div>`;
      const pb = document.createElement("div"); pb.className = "ts-wrap";
      const bDedup = document.createElement("button"); bDedup.className = "ts-btn ts-btn-danger"; bDedup.textContent = "Eliminar duplicados";
      bDedup.addEventListener("click", () => playlistTools.removeDuplicates());
      const bJson = document.createElement("button"); bJson.className = "ts-btn"; bJson.textContent = "Exportar JSON";
      bJson.addEventListener("click", () => playlistTools.exportPlaylist("json"));
      const bCsv = document.createElement("button"); bCsv.className = "ts-btn"; bCsv.textContent = "CSV";
      bCsv.addEventListener("click", () => playlistTools.exportPlaylist("csv"));
      const bM3u = document.createElement("button"); bM3u.className = "ts-btn"; bM3u.textContent = "M3U";
      bM3u.addEventListener("click", () => playlistTools.exportPlaylist("m3u"));
      pb.append(bDedup, bJson, bCsv, bM3u); cPl.appendChild(pb);

      const sf = document.createElement("div"); sf.className = "ts-wrap";
      [["90s", "year:1990-1999"], ["2000s", "year:2000-2009"], ["2010s", "year:2010-2019"], ["2020s", "year:2020-2026"]].forEach(([lbl, q]) => {
        const b = document.createElement("button"); b.className = "ts-btn"; b.textContent = `Buscar ${lbl}`;
        b.addEventListener("click", () => { Spicetify.Platform?.History?.push?.(`/search/${encodeURIComponent(q)}`); setOpen(false); });
        sf.appendChild(b);
      });
      cPl.appendChild(sf); body.appendChild(cPl);

      // #39 Extended History Search (up to 10,000 plays)
      const cHi = document.createElement("div"); cHi.className = "ts-card";
      const hIn = document.createElement("input"); hIn.className = "ts-sel-input"; hIn.placeholder = "Buscar en historial local (hasta 10,000 pistas)...";
      hIn.value = historyQuery;
      hIn.addEventListener("input", () => { historyQuery = hIn.value; });
      const bH = document.createElement("button"); bH.className = "ts-btn"; bH.textContent = "Filtrar historial";
      bH.addEventListener("click", () => renderPanel());
      cHi.append(hIn, bH);
      const qLow = historyQuery.trim().toLowerCase();
      const hits = playStats.loadLog().slice().reverse().filter((e) => !qLow || `${e.artist} ${e.title}`.toLowerCase().includes(qLow)).slice(0, 12);
      for (const h of hits) {
        const row = document.createElement("div"); row.className = "ts-ll-item";
        const dt = new Date(h.ts).toLocaleString([], { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
        row.innerHTML = `<div style="min-width:0"><div class="ts-ll-name">${h.artist} — ${h.title}</div><div class="ts-ll-meta">${dt}${h.lossless ? " · LOSSLESS" : ""}</div></div>`;
        cHi.appendChild(row);
      }
      body.appendChild(cHi);

    } else if (activeTab === "system") {
      // #9 Auto-Device Profiles + #10 Auto-Ducking + #8 Hotkeys + #24 Exclusive
      const cSys = document.createElement("div"); cSys.className = "ts-card";
      cSys.append(
        makeOptRow("Perfiles automáticos por dispositivo", `Actual: ${sys.audioDeviceName || "Detectando..."}`, local.autoDeviceProfiles, (v) => { local.autoDeviceProfiles = v; saveLocalPrefs(); renderPanel(); })
      );
      if (sys.audioDeviceName) {
        const dSel = document.createElement("select"); dSel.className = "ts-sel-input";
        const d0 = document.createElement("option"); d0.value = ""; d0.textContent = `-- Asociar perfil a "${sys.audioDeviceName.slice(0, 32)}" --`; dSel.appendChild(d0);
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
        makeOptRow("Auto-Ducking (Discord / Apps)", sys.duckingActive ? "Atención: atenuando Spotify ahora" : "Baja Spotify si otra app emite voz/audio", c.duckEnabled, (v) => pushConfig({ duckEnabled: v })),
        makeSlider("Atenuación Ducking", Math.round(c.duckAmountDb), -24, -3, 1, (v) => `${Math.round(v)} dB`, (v) => pushConfig({ duckAmountDb: v })),
        makeOptRow("Atajos Globales Windows", "Ctrl+Alt+R Reverb · K Karaoke · L Lossless · S Spatial · M Master · B Ambient · H HUD", c.hotkeysEnabled, (v) => pushConfig({ hotkeysEnabled: v })),
        makeOptRow("Mini-HUD Flotante Always-on-Top", "Estilo Dynamic Island sobre juegos/apps", c.miniHudEnabled, (v) => pushConfig({ miniHudEnabled: v })),
        makeOptRow("Notificación OSD al cambiar canción", "Aviso discreto cuando Spotify está minimizado", c.osdToastEnabled, (v) => pushConfig({ osdToastEnabled: v })),
        makeOptRow("Discord Rich Presence propio", sys.discordConnected ? "Conectado a Discord IPC" : "Muestra badge Lossless/DSP en Discord", c.discordRpcEnabled, (v) => pushConfig({ discordRpcEnabled: v })),
        makeOptRow("WASAPI Exclusive (Bit-Perfect experimental)", "Aplica en el siguiente cambio de dispositivo/pista", c.exclusiveMode, (v) => pushConfig({ exclusiveMode: v }))
      );
      body.appendChild(cSys);

      // #45 OBS + #46 Web Jam LAN Audio Stream + #43 RGB Ambilight
      const cNet = document.createElement("div"); cNet.className = "ts-card";
      cNet.append(
        makeOptRow("Web Jam LAN (Control Wi-Fi)", "Controla Spotify desde celular en tu red", c.webJamEnabled, (v) => pushConfig({ webJamEnabled: v })),
        makeOptRow("Audio Streaming LAN (/stream.wav)", "Escucha el audio procesado desde tu celular/otra PC", c.lanStreamEnabled, (v) => pushConfig({ lanStreamEnabled: v }))
      );
      if ((c.webJamEnabled || c.lanStreamEnabled) && state.webJam.urls.length) {
        const u = state.webJam.urls[0];
        const ub = document.createElement("div"); ub.className = "ts-url"; ub.textContent = `${u}  (clic para copiar)`;
        ub.addEventListener("click", () => { navigator.clipboard?.writeText?.(u); Spicetify.showNotification?.("URL copiada: " + u); });
        cNet.appendChild(ub);
      }
      const obsBox = document.createElement("div"); obsBox.className = "ts-url"; obsBox.textContent = `OBS Browser Source: ${API}/obs  (clic para copiar)`;
      obsBox.addEventListener("click", () => { navigator.clipboard?.writeText?.(`${API}/obs`); Spicetify.showNotification?.("URL de widget OBS copiada"); });
      cNet.appendChild(obsBox);

      // #43 RGB / Ambilight
      cNet.appendChild(makeOptRow("RGB / Ambilight (WLED / OpenRGB / Hue)", "Sincroniza LEDs con color de portada o graves", local.rgb.enabled, (v) => {
        local.rgb.enabled = v; saveLocalPrefs(); coverEngine.syncRgbConfig(); visualizer.sync(); renderPanel();
      }));
      if (local.rgb.enabled) {
        const wIn = document.createElement("input"); wIn.className = "ts-sel-input"; wIn.placeholder = "IP WLED (ej. 192.168.1.50)"; wIn.value = local.rgb.wledIp || "";
        wIn.addEventListener("change", () => { local.rgb.wledIp = wIn.value.trim(); saveLocalPrefs(); coverEngine.syncRgbConfig(); });
        const oIn = document.createElement("input"); oIn.className = "ts-sel-input"; oIn.placeholder = "Host OpenRGB (ej. 127.0.0.1)"; oIn.value = local.rgb.openRgbHost || "";
        oIn.addEventListener("change", () => { local.rgb.openRgbHost = oIn.value.trim(); saveLocalPrefs(); coverEngine.syncRgbConfig(); });
        const modeBtn = document.createElement("button"); modeBtn.className = "ts-btn"; modeBtn.textContent = `Modo RGB: ${local.rgb.mode === "beat" ? "Pulso de Graves (FFT)" : "Color de Portada"}`;
        modeBtn.addEventListener("click", () => { local.rgb.mode = local.rgb.mode === "beat" ? "cover" : "beat"; saveLocalPrefs(); coverEngine.syncRgbConfig(); visualizer.sync(); renderPanel(); });
        cNet.append(wIn, oIn, modeBtn);
      }
      body.appendChild(cNet);

      // #48 Telemetry + Cache + #49 RAM Trimmer + Clean Links + SponsorBlock + #50 Config Backup
      const cMnt = document.createElement("div"); cMnt.className = "ts-card";
      cMnt.append(
        makeOptRow("Auto-Trimmer de RAM al minimizar", sys.lastTrimFreedMb > 0 ? `Último recorte: -${sys.lastTrimFreedMb.toFixed(0)} MB` : "Compacta working set inactivo sin cortar música", c.ramTrimmerEnabled, (v) => pushConfig({ ramTrimmerEnabled: v })),
        makeOptRow("Clean Links (?si=) + Bloqueo Telemetría", "Limpia enlaces y bloquea analítica extra", local.cleanLinks, (v) => { local.cleanLinks = v; local.telemetryBlock = v; saveLocalPrefs(); renderPanel(); }),
        makeOptRow("SponsorBlock (Podcasts)", `${local.sponsorSkips || 0} segmentos saltados`, local.sponsorBlock, (v) => { local.sponsorBlock = v; saveLocalPrefs(); renderPanel(); })
      );
      const mActs = document.createElement("div"); mActs.className = "ts-wrap";
      const bTrim = document.createElement("button"); bTrim.className = "ts-btn ts-btn-pri"; bTrim.textContent = "Compactar RAM ahora";
      bTrim.addEventListener("click", async () => {
        try { const r = await (await fetch(`${API}/api/system/trim-ram`, { method: "POST" })).json(); Spicetify.showNotification?.(`RAM compactada: -${Number(r.freedMb || 0).toFixed(0)} MB`); fetchState(); } catch {}
      });
      const bCache = document.createElement("button"); bCache.className = "ts-btn"; bCache.textContent = `Limpiar caché (${Math.round(sys.cacheSizeMb || 0)} MB → 512 MB)`;
      bCache.addEventListener("click", async () => {
        try { const r = await (await fetch(`${API}/api/system/clean-cache`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ maxMb: 512 }) })).json(); Spicetify.showNotification?.(`Caché liberada: ${Number(r.freedMb || 0).toFixed(0)} MB`); fetchState(); } catch {}
      });
      const bExp = document.createElement("button"); bExp.className = "ts-btn"; bExp.textContent = "Exportar Config (.json)";
      bExp.addEventListener("click", exportAllConfigJson);
      const bImp = document.createElement("button"); bImp.className = "ts-btn"; bImp.textContent = "Importar Config";
      bImp.addEventListener("click", importAllConfigJson);
      mActs.append(bTrim, bCache, bExp, bImp); cMnt.appendChild(mActs);
      body.appendChild(cMnt);
    }

    panelEl.appendChild(body);
    const foot = document.createElement("div"); foot.className = "ts-foot";
    foot.innerHTML = `<span>Taurus PC Suite v3.0 · 50 Tweaks</span><span>${t.callbackCount ? t.callbackCount + " blks" : (state.connected ? "idle" : "standalone")}</span>`;
    panelEl.appendChild(foot);
  }

  function setOpen(next) {
    isOpen = next;
    buildPanel();
    panelEl.classList.toggle("open", isOpen);
    visualizer.sync();
    if (isOpen) {
      fetchState();
      if (activeTab === "lossless") losslessMgr.refreshFiles().then(() => safeRenderPanel());
      if (!pollTimer) pollTimer = setInterval(fetchState, 1600);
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

    playbarBtn = new Spicetify.Playbar.Button("Taurus Audio Suite v3", ICON_SVG, () => setOpen(!isOpen), false, false);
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
      if (local.lyricsEnabled || fullscreenView.isOpen()) lyricsEngine.loadForTrack(tr);
      if (tr?.cover) coverEngine.extractColorAndPushRgb(tr.cover);
      applyDomTitleCleaner();
      fullscreenView.refresh();
      webJamBridge.pushTrackState();
    };

    if (Spicetify.Player?.addEventListener) {
      Spicetify.Player.addEventListener("songchange", handleTrackChange);
      Spicetify.Player.addEventListener("onprogress", (ev) => {
        const pos = typeof ev?.data === "number" ? ev.data : Spicetify.Player.getProgress?.() || 0;
        sponsorBlock.onProgress(pos);
        losslessMgr.onProgress(pos);
        djTools.onProgress(pos);
        if (local.lyricsEnabled || fullscreenView.isOpen()) lyricsEngine.onProgress(pos);
      });
    }

    fetchState().then(() => {
      ambientEngine.sync();
      losslessMgr.refreshFiles();
      losslessMgr.fetchSlsk().then(() => coverEngine.syncRgbConfig());
      handleTrackChange();
    });
    setTimeout(fetchState, 2200);
  }

  mount();

})();
