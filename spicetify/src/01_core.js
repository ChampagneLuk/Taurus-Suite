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
