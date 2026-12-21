  const API = "http://127.0.0.1:49731";
  const SLSK_API = "http://127.0.0.1:49733";
  const TAURUS_VER = "4.1.0";
  const LS_KEY = "taurus_pc_suite_local_v40";
  const PLAYLOG_KEY = "taurus_pc_suite_playlog_v30";
  const STYLE_ID = "taurus-suite-style";
  const UI_STYLE_ID = "taurus-ui-tweaks-style";
  const PANEL_ID = "taurus-suite-panel";
  const VIZ_ID = "taurus-fft-visualizer";
  const LYRICS_ID = "taurus-lyrics-overlay";
  const FULLSCREEN_ID = "taurus-fullscreen-overlay";
  const BG_VIDEO_ID = "taurus-animated-bg-video";
  const WEBGL_BG_ID = "taurus-webgl-mesh-bg";

  const EQ_FREQS = [25, 40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000];
  const EQ_LABELS = ["25", "40", "63", "100", "160", "250", "400", "630", "1k", "1.6k", "2.5k", "4k", "6.3k", "10k", "16k"];
  const ALLOWED_FONTS = new Set(["", "Segoe UI Variable", "Inter", "Consolas", "Georgia", "SF Pro Display", "JetBrains Mono"]);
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

  // Clean base reset merged under every built-in DSP snapshot so omitted flags never leak across profile switches.
  const BASE_DSP_RESET = {
    masterEnabled: true, reverbEnabled: false, spatialEnabled: false, wideEnabled: false,
    crossfeedEnabled: false, bassEnabled: false, eqEnabled: false, peqEnabled: false, tubeEnabled: false,
    pan8DEnabled: false, convolverEnabled: false, headTrackEnabled: false, vocalEnabled: false, stemsEnabled: false,
    pitchEnabled: false, pitchSemitones: 0, losslessSpeed: 1.0, timeStretchPreservePitch: false,
    nightModeEnabled: false, multibandEnabled: false, exciterEnabled: false,
    lofiEnabled: false, vintageMode: 0, subBassEnabled: false, deesserEnabled: false,
    smartGainEnabled: false, subsonicHz: 0, djFilter: 0,
    sideOnlyMode: false, monoMode: false, swapLR: false, invertPhaseL: false, invertPhaseR: false,
    binauralEnabled: false, metronomeEnabled: false, exclusiveMode: false,
    duckEnabled: false, webJamEnabled: false, lanStreamEnabled: false,
  };

  // Keys captured by Per-Track/Album DSP pins and Custom DSP Snapshots (excludes global system/network toggles).
  const DSP_ONLY_KEYS = [
    "masterEnabled", "reverbEnabled", "reverbPreset", "reverbAmount", "reverbDecayScale", "reverbDamping", "reverbWidth",
    "spatialEnabled", "spatialWidth", "spatialDepth", "spatialVocalFocus", "wideEnabled", "wideLevel",
    "crossfeedEnabled", "crossfeedPreset", "crossfeedFcut", "crossfeedFeed",
    "bassEnabled", "bassGainDb", "eqEnabled", "eqGains", "peqEnabled", "peqPreampDb", "peqBands",
    "tubeEnabled", "tubeDriveDb", "pan8DEnabled", "pan8DPattern", "pan8DSpeedHz", "pan8DDepth",
    "convolverEnabled", "convolverFile", "convolverMix", "headTrackEnabled",
    "vocalEnabled", "vocalLevel", "stemsEnabled", "stemVocals", "stemDrums", "stemBass", "stemOther",
    "pitchEnabled", "pitchSemitones", "losslessSpeed", "timeStretchPreservePitch",
    "nightModeEnabled", "nightModeAmount", "multibandEnabled", "multibandDrive", "djFilter",
    "exciterEnabled", "exciterDrive", "exciterFreqHz",
    "lofiEnabled", "vintageMode", "lofiWowFlutter", "lofiCrackle", "lofiWarmth",
    "monoMode", "sideOnlyMode", "swapLR", "invertPhaseL", "invertPhaseR", "subsonicHz",
    "deesserEnabled", "deesserAmount", "subBassEnabled", "subBassLevel",
    "smartGainEnabled", "smartGainTargetLufs", "trackGainDb", "limiterCeilingDb",
    "balance", "outputGainDb",
  ];

  function cloneDspConfig(src) {
    const out = {};
    for (const k of DSP_ONLY_KEYS) {
      if (!(k in src)) continue;
      const v = src[k];
      if (k === "eqGains" && Array.isArray(v)) out[k] = v.slice(0, 15).map((x) => Number(x) || 0);
      else if (k === "peqBands" && Array.isArray(v)) out[k] = v.slice(0, 10).map((b) => ({ ...b }));
      else out[k] = v;
    }
    return out;
  }

  function lruSet(map, key, val, maxSize = 150) {
    if (map.has(key)) map.delete(key);
    map.set(key, val);
    while (map.size > maxSize) {
      const oldest = map.keys().next().value;
      map.delete(oldest);
    }
  }

  function lruAddSet(set, key, maxSize = 200) {
    if (set.has(key)) set.delete(key);
    set.add(key);
    while (set.size > maxSize) {
      const oldest = set.values().next().value;
      set.delete(oldest);
    }
  }

  function localDateKey(d = new Date()) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  async function safeFetchJson(url, opts) {
    try {
      const res = await fetch(url, opts);
      let data = null;
      try { data = await res.json(); } catch {}
      return { ok: res.ok, status: res.status, data };
    } catch {
      return { ok: false, status: 0, data: null };
    }
  }

  const BUILTIN_SNAPSHOTS = {
    "Pure Lossless": { ...BASE_DSP_RESET },
    "Cinema Hall": {
      ...BASE_DSP_RESET, reverbEnabled: true, reverbPreset: 7, reverbAmount: 105,
      spatialEnabled: true, spatialWidth: 80, spatialDepth: 65, bassEnabled: true, bassGainDb: 4.5,
      exciterEnabled: true, exciterDrive: 35,
    },
    "IEM Headphones": {
      ...BASE_DSP_RESET, reverbEnabled: true, reverbPreset: 1, reverbAmount: 65,
      crossfeedEnabled: true, crossfeedPreset: 0, spatialEnabled: true, spatialWidth: 55,
      deesserEnabled: true, deesserAmount: 35,
    },
    "Late Night": {
      ...BASE_DSP_RESET, nightModeEnabled: true, nightModeAmount: 75, multibandEnabled: true,
      multibandDrive: 40,
    },
    "Vinyl Lo-Fi": {
      ...BASE_DSP_RESET, lofiEnabled: true, vintageMode: 1, lofiWowFlutter: 45, lofiCrackle: 38, lofiWarmth: 65,
      tubeEnabled: true, tubeDriveDb: 4.0, reverbEnabled: true, reverbPreset: 1, reverbAmount: 80,
    },
    "Analog Tape": {
      ...BASE_DSP_RESET, lofiEnabled: true, vintageMode: 2, lofiWowFlutter: 28, lofiCrackle: 0, lofiWarmth: 75,
      tubeEnabled: true, tubeDriveDb: 3.5,
    },
    "Slowed + Reverb": {
      ...BASE_DSP_RESET, reverbEnabled: true, reverbPreset: 7, reverbAmount: 130, reverbDecayScale: 1.4,
      pitchEnabled: true, pitchSemitones: -2.0, losslessSpeed: 0.85,
    },
    "Nightcore": {
      ...BASE_DSP_RESET, reverbEnabled: true, reverbPreset: 2, reverbAmount: 55,
      pitchEnabled: true, pitchSemitones: 3.0, losslessSpeed: 1.22, exciterEnabled: true, exciterDrive: 40,
    },
    "Karaoke (No Vocals)": {
      ...BASE_DSP_RESET, vocalEnabled: true, vocalLevel: 0, reverbEnabled: true,
      reverbPreset: 2, reverbAmount: 65,
    },
    "Acapella (Vocals Only)": {
      ...BASE_DSP_RESET, vocalEnabled: true, vocalLevel: 200,
    },
  };

  function makeDefaultPeqBands() {
    return Array.from({ length: 10 }, () => ({ enabled: false, type: 0, freqHz: 1000, gainDb: 0, q: 1.414 }));
  }

  function makeDefaultLocalPrefs() {
    return {
      perfMode: false,
      uiThemesEnabled: true,
      harmonicQueueSortEnabled: false,
      trueShuffleEnabled: false,
      visualizer: false,
      vizMode: "bars", // bars | mirror | scope | vu | vector | waterfall
      webglMesh: false,
      fullscreenMode: "apple", // apple | vinyl | cd | cassette
      layoutPreset: "default", // default | appleMusic | tidal | compact | winamp
      themeStudio: { enabled: false, blurPx: 22, opacity: 0.72, radiusPx: 14, accentHex: "#1ed760" },
      cleanLinks: true,
      sponsorBlock: true,
      sponsorSkips: 0,
      themePreset: "taurusGlass",
      customFont: "",
      zenMode: false,
      glassBackdrop: true,
      bloat: {
        merch: true, concerts: true, videos: false, homeChips: false,
        podcasts: false, audiobooks: false, smartShuffle: false, nowPlayingRight: false,
      },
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
      sleepMode: "mins", // mins | endTrack | endAlbum
      sleepFadeSec: 30,
      sleepPc: false,
      autoLossless: true,
      predictiveQueueCache: false,
      slskMaxGb: 0,
      autoMixEnabled: false,
      autoMixSec: 6,
      autoMixBassSwap: true,
      stopAfterTrack: false,
      lyricsEnabled: false,
      lyricsTranslate: false,
      lyricsTranslateLang: "en",
      lyricsRomanize: false,
      langStudyMode: false,
      glossary: [],
      lrcOffsets: {},
      customLrcs: {},
      autoDeviceProfiles: false,
      deviceProfiles: {},
      perTrackDsp: {},
      customSnapshots: {},
      hotCues: {},
      blockedArtists: [],
      blockedKeywords: [],
      radioRules: {
        skipLive: false, skipRemix: false, skipSpedSlow: false, skipClean: false,
        skipAcoustic: false, skipInstrumental: false, minSec: 0, maxSec: 0, artistCooldownMin: 0,
      },
      fatigueCooldown: { enabled: false, maxPlays: 5, windowDays: 7 },
      trackTags: {},
      ratings: {},
      smartPlaylists: [],
      bookmarks: {},
      rgb: { enabled: false, mode: "cover", wledIp: "", openRgbHost: "", openRgbPort: 6742, hueIp: "", hueKey: "" },
      userProfileMode: "custom",
      lastAutoEqName: "",
      peqBypassed: false,
    };
  }

  function mergeLocalPrefs(base, incoming) {
    const saved = incoming && typeof incoming === "object" ? incoming : {};
    // Migrate legacy v3 boolean flags into bloat.* once so unhiding Merch/Concerts works properly.
    const migratedBloat = { ...base.bloat, ...(saved.bloat || {}) };
    if (!saved.bloat) {
      if (typeof saved.hideMerchConcerts === "boolean") {
        migratedBloat.merch = saved.hideMerchConcerts;
        migratedBloat.concerts = saved.hideMerchConcerts;
      }
      if (typeof saved.hideHomeChips === "boolean") migratedBloat.homeChips = saved.hideHomeChips;
      if (typeof saved.hideVideosDj === "boolean") migratedBloat.videos = saved.hideVideosDj;
    }
    const merged = {
      ...base,
      ...saved,
      sleepMinutes: 0,
      stopAfterTrack: false,
      sleepFadeSec: Math.max(5, Math.min(120, Number(saved.sleepFadeSec) || 30)),
      uiThemesEnabled: typeof saved.uiThemesEnabled === "boolean" ? saved.uiThemesEnabled : base.uiThemesEnabled,
      harmonicQueueSortEnabled: Boolean(saved.harmonicQueueSortEnabled),
      trueShuffleEnabled: Boolean(saved.trueShuffleEnabled) && !saved.harmonicQueueSortEnabled,
      customFont: ALLOWED_FONTS.has(saved.customFont || "") ? (saved.customFont || "") : "",
      slskMaxGb: typeof saved.slskMaxGb === "number" && saved.slskMaxGb !== 10 ? saved.slskMaxGb : 0,
      themeStudio: { ...base.themeStudio, ...(saved.themeStudio || {}) },
      bloat: migratedBloat,
      ambientLevels: { ...base.ambientLevels, ...(saved.ambientLevels || {}) },
      radioRules: { ...base.radioRules, ...(saved.radioRules || {}) },
      fatigueCooldown: { ...base.fatigueCooldown, ...(saved.fatigueCooldown || {}) },
      rgb: { ...base.rgb, ...(saved.rgb || {}) },
      deviceProfiles: { ...(saved.deviceProfiles || {}) },
      perTrackDsp: { ...(saved.perTrackDsp || {}) },
      customSnapshots: { ...(saved.customSnapshots || {}) },
      hotCues: { ...(saved.hotCues || {}) },
      trackTags: { ...(saved.trackTags || {}) },
      ratings: { ...(saved.ratings || {}) },
      lrcOffsets: { ...(saved.lrcOffsets || {}) },
      customLrcs: { ...(saved.customLrcs || {}) },
      bookmarks: { ...(saved.bookmarks || {}) },
      glossary: Array.isArray(saved.glossary) ? saved.glossary.slice(-200) : base.glossary,
      smartPlaylists: Array.isArray(saved.smartPlaylists) ? saved.smartPlaylists : base.smartPlaylists,
      blockedArtists: Array.isArray(saved.blockedArtists) ? saved.blockedArtists : base.blockedArtists,
      blockedKeywords: Array.isArray(saved.blockedKeywords) ? saved.blockedKeywords : base.blockedKeywords,
    };
    delete merged.hideMerchConcerts;
    delete merged.hideHomeChips;
    delete merged.hideVideosDj;
    return merged;
  }

  function loadLocalPrefs() {
    const def = makeDefaultLocalPrefs();
    try {
      const saved = JSON.parse(
        localStorage.getItem(LS_KEY) ||
        localStorage.getItem("taurus_pc_suite_local_v31") ||
        localStorage.getItem("taurus_pc_suite_local_v30") || "{}"
      );
      return mergeLocalPrefs(def, saved);
    } catch {
      return def;
    }
  }

  let local = loadLocalPrefs();
  let savePrefsTimer = null;
  function flushLocalPrefsNow() {
    if (savePrefsTimer) { clearTimeout(savePrefsTimer); savePrefsTimer = null; }
    try { localStorage.setItem(LS_KEY, JSON.stringify(local)); } catch {}
  }
  function saveLocalPrefs(immediate = false) {
    if (immediate) { flushLocalPrefsNow(); return; }
    if (savePrefsTimer) return;
    savePrefsTimer = setTimeout(flushLocalPrefsNow, 300);
  }
  window.addEventListener("pagehide", flushLocalPrefsNow);
  window.addEventListener("beforeunload", flushLocalPrefsNow);

  let state = {
    connected: false,
    version: TAURUS_VER,
    config: {
      masterEnabled: true,
      reverbEnabled: true, reverbPreset: 2, reverbAmount: 100, reverbDecayScale: 1.0, reverbDamping: 50, reverbWidth: 100,
      spatialEnabled: false, spatialWidth: 65, spatialDepth: 45, spatialVocalFocus: 50,
      wideEnabled: false, wideLevel: 75,
      crossfeedEnabled: false, crossfeedPreset: 0, crossfeedFcut: 700, crossfeedFeed: 45,
      bassEnabled: false, bassGainDb: 4.5,
      eqEnabled: false, eqGains: new Array(15).fill(0),
      peqEnabled: false, peqPreampDb: 0, peqBands: makeDefaultPeqBands(),
      tubeEnabled: false, tubeDriveDb: 3.0,
      pan8DEnabled: false, pan8DPattern: 0, pan8DSpeedHz: 0.25, pan8DDepth: 75,
      convolverEnabled: false, convolverFile: "", convolverMix: 70,
      headTrackEnabled: false,
      vocalEnabled: false, vocalLevel: 100,
      stemsEnabled: false, stemVocals: 100, stemDrums: 100, stemBass: 100, stemOther: 100,
      pitchEnabled: false, pitchSemitones: 0, losslessSpeed: 1.0, timeStretchPreservePitch: false,
      nightModeEnabled: false, nightModeAmount: 60,
      multibandEnabled: false, multibandDrive: 50,
      djFilter: 0,
      exciterEnabled: false, exciterDrive: 45, exciterFreqHz: 6500,
      lofiEnabled: false, vintageMode: 0, lofiWowFlutter: 35, lofiCrackle: 30, lofiWarmth: 50,
      monoMode: false, sideOnlyMode: false, swapLR: false, invertPhaseL: false, invertPhaseR: false,
      subsonicHz: 0, deesserEnabled: false, deesserAmount: 45,
      subBassEnabled: false, subBassLevel: 45,
      smartGainEnabled: false, smartGainTargetLufs: -14, trackGainDb: 0, limiterCeilingDb: -0.3,
      smoothFadeEnabled: true, smoothFadeMs: 180,
      trimSilenceEnabled: false, trimSilenceDb: -52, trimSilenceSec: 3.0,
      exclusiveMode: false,
      ambientEnabled: false, ambientMaster: 0.50, ambientRain: 0.55, ambientFire: 0, ambientOcean: 0, ambientBrown: 0, ambientCafe: 0,
      binauralEnabled: false, binauralCarrierHz: 200, binauralBeatHz: 10, binauralLevel: 25,
      metronomeEnabled: false, metronomeBpm: 120, metronomeSubdiv: 1, metronomeLevel: 35,
      balance: 0, outputGainDb: 0,
      webJamEnabled: false, lanStreamEnabled: false, hotkeysEnabled: true,
      duckEnabled: false, duckAmountDb: -12, miniHudEnabled: false, osdToastEnabled: false,
      ramTrimmerEnabled: true,
      gamingModeEnabled: false, wallpaperSyncEnabled: false, windowBackdropMode: 0,
      windowAccentBorder: false, taskbarProgressEnabled: true,
    },
    telemetry: { hookInstalled: false, exclusiveActive: false, activeStreams: 0, sampleRate: 0, channels: 0, bitsPerSample: 0, isFloat: false, framesProcessed: 0, callbackCount: 0, lastProcessUs: 0 },
    system: { audioDeviceName: "", audioDeviceId: "", recording: false, recordPostDsp: true, recordFile: "", recordSec: 0, duckingActive: false, gamingFullscreenActive: false, safeModeActive: false, cacheSizeMb: 0, lastTrimFreedMb: 0, lastSampleFile: "" },
    presets: DEFAULT_PRESETS,
    irFiles: [],
    audioDevices: [],
    webJam: { running: false, streamClients: 0, onlineGuests: 0, urls: [] },
    lossless: { active: false, state: "idle", file: "", fileSampleRate: 0, fileBitDepth: 0, fileChannels: 0, matchScore: 0, gain: 1, replacedSec: 0, filePosSec: 0, abxMode: 0, error: "" },
    losslessFiles: [],
    extraLosslessDirs: [],
    slsk: {
      available: false, configured: false, username: "", rejectFakeFlac: true,
      job: { state: "idle", track: "", file: "", progress: 0, detail: "", error: "", bytesDone: 0, bytesTotal: 0, spectral: null },
      queue: { paused: false, remaining: 0, total: 0, completed: 0, failed: 0, maxGb: 0, diskUsedMb: 0, diskFreeGb: 0, diskTotalGb: 0, next: [] },
      scrobble: { enabled: false, lastfmConfigured: false, lbConfigured: false, librefmConfigured: false, queuedCount: 0, last: { detail: "Idle", totalSubmitted: 0 } },
      tunnel: { running: false, url: "", error: "", available: false },
      demucs: { running: false, available: false, status: "idle", file: "", error: "" },
    },
    meters: { rms: 0, peak: 0, vuL: 0, vuR: 0, lufs: -70, lufsIntegrated: -70, truePeakDb: -90, dynamicRangeDb: 0, phaseCorr: 1, subBassEnergy: 0, clipping: false, bpm: 0, silenceSec: 0, duckGain: 1, chroma: new Array(12).fill(0) },
    motion: { squareMp4: "", tallMp4: "", hudStripUrl: "", hdCover: "", source: "" },
    customArt: {},
    pipeline: null,
    taurusQueueOwner: "",
  };

  async function clearTaurusQueue(notice = "", force = false) {
    if (!force && !state.taurusQueueOwner) return false;
    state.taurusQueueOwner = "";
    try {
      if (Spicetify.Platform?.PlayerAPI?.clearQueue) {
        await Spicetify.Platform.PlayerAPI.clearQueue();
      }
      if (notice) Spicetify.showNotification?.(notice);
      return true;
    } catch {
      return false;
    }
  }

  let activeTab = "reverb";
  let isOpen = false;
  let playbarBtn = null;
  let panelEl = null;
  let dragging = false;
  let sendTimer = null;
  let pendingPatch = null;
  let configEpoch = 0;
  let configChain = Promise.resolve();
  let pollTimer = null;
  let pollIntervalMs = 0;
  let fetchInFlight = false;
  let slskUserDraft = "";
  let slskPassDraft = "";
  let slskFeedback = "";
  let slskBusy = false;
  let lastAutoDevice = "";

  function isTypingInPanel() {
    const ae = document.activeElement;
    if (!ae) return false;
    if (ae.closest?.(".ts-modal, #taurus-cmd-palette")) return true;
    return Boolean(panelEl && panelEl.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/i.test(ae.tagName));
  }

  function escHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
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

  function playerIsPlaying() {
    try { return Boolean(window.Spicetify?.Player?.isPlaying?.()); } catch { return false; }
  }
  function playerGetProgress() {
    try { return Number(window.Spicetify?.Player?.getProgress?.()) || 0; } catch { return 0; }
  }
  function playerGetDuration() {
    try { return Number(window.Spicetify?.Player?.getDuration?.()) || 0; } catch { return 0; }
  }
  function playerGetVolume() {
    try {
      const v = typeof window.Spicetify?.Player?.getVolume === "function" ? window.Spicetify.Player.getVolume() : 1;
      return Number.isFinite(v) ? v : 1;
    } catch { return 1; }
  }

  function getCurrentTrack() {
    const item = window.Spicetify?.Player?.data?.item;
    if (!item) return null;
    const meta = item.metadata || {};
    const uri = item.uri || "";
    const isEpisode = item.type === "episode" || uri.startsWith("spotify:episode:");
    const rawTitle = meta.title || item.name || "";
    const artist = meta.artist_name || (item.artists || []).map((a) => a.name).join(", ") || "";
    const album = meta.album_title || item.album?.name || "";
    const albumUri = meta.album_uri || item.album?.uri || "";
    const contextUri = window.Spicetify?.Player?.data?.context?.uri || "";
    let cover = meta.image_xlarge_url || meta.image_url || item.album?.images?.[0]?.url || "";
    if (cover.startsWith("spotify:image:")) cover = "https://i.scdn.co/image/" + cover.slice("spotify:image:".length);
    const canvasUrl = (String(meta["canvas.type"] || "").toLowerCase().includes("video") && meta["canvas.url"]) ? String(meta["canvas.url"]) : "";
    const durationMs = Math.round(playerGetDuration());
    const positionMs = Math.round(playerGetProgress());
    const rawId = uri.startsWith("spotify:track:") ? (uri.split(":")[2] || "").split("?")[0] : "";
    const trackId = /^[A-Za-z0-9]{22}$/.test(rawId) ? rawId : "";
    const trackUrl = trackId ? `https://open.spotify.com/track/${trackId}` : "";
    return {
      uri, trackId, trackUrl, albumUri, contextUri, isEpisode, rawTitle,
      title: cleanDisplayTitle(rawTitle), artist, album, cover, canvasUrl,
      durationMs, positionMs, durationSec: Math.round(durationMs / 1000), positionSec: positionMs / 1000,
      isPlaying: playerIsPlaying(),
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
      return text
        .replace(/([?&])(si|pt|pi|context|nd|dlsi|utm_source|utm_medium|utm_campaign)=[^&\s#]+(&?)/g, (_, pre, _k, post) => (pre === "?" && post === "&" ? "?" : (pre === "&" && post === "&" ? "&" : "")))
        .replace(/[?&](?=#|\s|$)/g, "");
    }
  }

  function installCleanLinks() {
    try {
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
    } catch {}
  }

  function installTelemetryBlocker() {
    if (window._taurusTelPatched) return;
    window._taurusTelPatched = true;
    try {
      if (typeof navigator.sendBeacon === "function") {
        const origBeacon = navigator.sendBeacon.bind(navigator);
        navigator.sendBeacon = function (url, data) {
          if (local.telemetryBlock && typeof url === "string" && /(event-sender|log\.spotify|analytics|crashdump|sentry)/i.test(url)) {
            return true;
          }
          return origBeacon(url, data);
        };
      }
    } catch {}
  }

  // Attach non-passive wheel listener ONLY on .Root__now-playing-bar (preserves GPU compositor scrolling everywhere else!)
  function installWheelFineControl() {
    const onBarWheel = (e) => {
      if (!local.wheelFineControl || !window.Spicetify?.Player) return;
      const target = e.target;
      if (!target || !target.closest) return;
      const volBar = target.closest('.volume-bar, [data-testid="volume-bar"]');
      if (volBar) {
        e.preventDefault(); e.stopPropagation();
        const cur = playerGetVolume();
        const delta = e.deltaY < 0 ? 0.02 : -0.02;
        try { Spicetify.Player.setVolume(Math.max(0, Math.min(1, Number((cur + delta).toFixed(2))))); } catch {}
        return;
      }
      const progBar = target.closest('.playback-bar, [data-testid="playback-progressbar"]');
      if (progBar) {
        e.preventDefault(); e.stopPropagation();
        const pos = playerGetProgress();
        const dur = playerGetDuration();
        if (dur > 0) {
          try { Spicetify.Player.seek(Math.max(0, Math.min(dur - 500, pos + (e.deltaY < 0 ? 5000 : -5000)))); } catch {}
        }
      }
    };
    const bindBar = () => {
      const bar = document.querySelector(".Root__now-playing-bar, footer");
      if (bar && !bar._taurusWheelBound) {
        bar._taurusWheelBound = true;
        bar.addEventListener("wheel", onBarWheel, { passive: false, capture: true });
        return true;
      }
      return Boolean(bar?._taurusWheelBound);
    };
    if (!bindBar()) {
      let tries = 0;
      const retry = setInterval(() => {
        if (bindBar() || ++tries > 20) clearInterval(retry);
      }, 600);
    }
  }

  // ---- Themes, Theme Studio, Layout Presets, Performance Mode, Modular Bloat Cleaner ----
  function buildThemeStudioCss() {
    if (local.uiThemesEnabled === false) return "";
    const ts = local.themeStudio;
    if (!ts || !ts.enabled) return "";
    const blur = Math.max(0, Math.min(48, Number(ts.blurPx) || 22));
    const op = Math.max(0.25, Math.min(0.98, Number(ts.opacity) || 0.72));
    const rad = Math.max(0, Math.min(28, Number(ts.radiusPx) || 14));
    const acc = /^#[0-9a-fA-F]{6}$/.test(ts.accentHex || "") ? ts.accentHex : "#1ed760";
    // Apply backdrop-filter ONLY on the single playbar (never per-card!) so GPU VRAM stays minimal.
    const barBlur = local.perfMode ? "backdrop-filter: none !important; -webkit-backdrop-filter: none !important;"
      : `backdrop-filter: blur(${blur}px) saturate(165%) !important; -webkit-backdrop-filter: blur(${blur}px) saturate(165%) !important;`;
    return `
      :root {
        --taurus-glass-bg: rgba(14,16,22,${op.toFixed(2)}) !important;
        --taurus-glass-card: rgba(26,28,36,${Math.min(0.96, op + 0.08).toFixed(2)}) !important;
        --spice-button: ${acc} !important; --spice-button-active: ${acc} !important;
        --text-bright-accent: ${acc} !important; --essential-bright-accent: ${acc} !important;
      }
      .Root__now-playing-bar { ${barBlur} border-radius: ${rad}px !important; }
      .Root__nav-bar, .Root__right-sidebar, .main-card-card { border-radius: ${rad}px !important; }
    `;
  }

  let uiTweaksRaf = 0;
  function scheduleUiTweaks() {
    if (uiTweaksRaf) return;
    uiTweaksRaf = requestAnimationFrame(() => {
      uiTweaksRaf = 0;
      applyUiTweaks();
    });
  }

  function applyUiTweaks() {
    let el = document.getElementById(UI_STYLE_ID);
    if (!el) {
      el = document.createElement("style");
      el.id = UI_STYLE_ID;
      document.head.appendChild(el);
    }
    const themesOn = local.uiThemesEnabled !== false;
    try {
      document.documentElement?.classList?.toggle?.("taurus-themes-off", !themesOn);
      if (typeof window !== "undefined" && typeof window.dispatchEvent === "function" && typeof CustomEvent === "function") {
        window.dispatchEvent(new CustomEvent("taurus-themes-toggle", { detail: { enabled: themesOn } }));
      }
    } catch {}
    const rules = [
      // Power-saver: halt all animations, transitions & GPU blurs while minimized/hidden
      `html.taurus-hidden *, html.taurus-hidden *::before, html.taurus-hidden *::after { animation-play-state: paused !important; transition: none !important; backdrop-filter: none !important; -webkit-backdrop-filter: none !important; }`,
    ];

    if (!themesOn) {
      // Restore native Spotify dark palette even when TaurusGlass color.ini is loaded by Spicetify
      rules.push(`
        html.taurus-themes-off, :root.taurus-themes-off {
          --spice-text: #ffffff !important;
          --spice-subtext: #b3b3b3 !important;
          --spice-main: #121212 !important;
          --spice-main-elevated: #242424 !important;
          --spice-highlight: #1a1a1a !important;
          --spice-highlight-elevated: #2a2a2a !important;
          --spice-sidebar: #000000 !important;
          --spice-player: #181818 !important;
          --spice-card: #282828 !important;
          --spice-shadow: #000000 !important;
          --spice-selected-row: #ffffff !important;
          --spice-button: #1db954 !important;
          --spice-button-active: #1ed760 !important;
          --spice-button-disabled: #535353 !important;
          --spice-tab-active: #333333 !important;
          --spice-misc: #7f7f7f !important;
          --spice-rgb-text: 255,255,255 !important;
          --spice-rgb-subtext: 179,179,179 !important;
          --spice-rgb-main: 18,18,18 !important;
          --spice-rgb-main-elevated: 36,36,36 !important;
          --spice-rgb-highlight: 26,26,26 !important;
          --spice-rgb-highlight-elevated: 42,42,42 !important;
          --spice-rgb-sidebar: 0,0,0 !important;
          --spice-rgb-player: 24,24,24 !important;
          --spice-rgb-card: 40,40,40 !important;
          --spice-rgb-button: 29,185,84 !important;
          --spice-rgb-button-active: 30,215,96 !important;
          --spice-rgb-tab-active: 51,51,51 !important;
        }
        html.taurus-themes-off body::before,
        html.taurus-themes-off #${BG_VIDEO_ID},
        html.taurus-themes-off #${WEBGL_BG_ID} {
          display: none !important;
          opacity: 0 !important;
        }
      `);
    } else if (local.themePreset === "amoled") {
      rules.push(`
        :root, body, .Root__main-view, .Root__nav-bar, .Root__right-sidebar, .main-view-container {
          --taurus-glass-bg:#000000 !important; --taurus-glass-card:#0b0b0d !important; --taurus-glass-border:rgba(255,255,255,0.08) !important;
          --spice-main:#000000 !important; --spice-sidebar:#000000 !important; --spice-player:#000000 !important;
          --spice-card:#0b0b0d !important; --background-base:#000000 !important; --background-elevated-base:#0c0c0f !important;
          background-color:#000000 !important;
        }
        body::before, #${BG_VIDEO_ID}, #${WEBGL_BG_ID} { opacity: 0 !important; }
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
        body::before, #${BG_VIDEO_ID}, #${WEBGL_BG_ID} { opacity:0 !important; }
        .Root__nav-bar, .Root__right-sidebar, .main-yourLibraryX-entryPoints,
        .main-yourLibraryX-libraryContainer, .main-buddyFeed-container {
          background:#ebebf0 !important; color:#1d1d1f !important; border-color:rgba(0,0,0,0.08) !important; box-shadow:none !important;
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
          background:#ffffff !important; border-color:rgba(0,0,0,0.08) !important; box-shadow:0 2px 10px rgba(0,0,0,0.05) !important;
        }
        .main-topBar-background, .main-topBar-overlay { background:rgba(245,245,247,0.94) !important; border-color:rgba(0,0,0,0.07) !important; }
        .main-entityHeader-backgroundColor, .main-actionBarBackground-background {
          background:linear-gradient(180deg, rgba(250,35,59,0.10), #f5f5f7 88%) !important;
        }
        /* Scoped away from Taurus dark overlay inputs so Apple Light never breaks panel/modal text fields */
        input:not(#${PANEL_ID} input):not(.ts-modal input):not(#taurus-cmd-palette input),
        [data-testid="search-input"] { background:#ffffff !important; color:#1d1d1f !important; border:1px solid rgba(0,0,0,0.14) !important; }
        [data-testid="control-button-playpause"], [data-testid="play-button"] > span { background:#fa233b !important; color:#ffffff !important; }
        [data-testid="control-button-playpause"] svg, [data-testid="play-button"] svg { color:#ffffff !important; fill:#ffffff !important; }
      `);
    } else if (local.themePreset === "spotifyClean") {
      rules.push(`
        :root { --taurus-glass-bg:#121212 !important; --taurus-glass-card:#181818 !important; --taurus-glass-border:rgba(255,255,255,0.06) !important; }
        body::before, #${BG_VIDEO_ID}, #${WEBGL_BG_ID} { opacity:0 !important; }
        .Root__now-playing-bar { backdrop-filter:none !important; background:#121212 !important; }
      `);
    } else if ((local.animatedWallpaper || local.webglMesh) && !local.perfMode) {
      rules.push(`:root { --taurus-glass-bg:rgba(12,14,20,0.62) !important; }`);
    }

    if (themesOn) {
      if (local.layoutPreset === "appleMusic") {
        rules.push(`
          .Root__now-playing-bar { margin:8px 16px 10px !important; border-radius:18px !important; border:1px solid rgba(255,255,255,0.12) !important; }
          .main-card-card, [data-testid="card"] { border-radius:16px !important; }
        `);
      } else if (local.layoutPreset === "tidal") {
        rules.push(`
          :root { --spice-button:#00ffff !important; --text-bright-accent:#00ffff !important; --taurus-glass-bg:rgba(8,10,14,0.92) !important; }
          .main-card-card, [data-testid="card"], .Root__now-playing-bar { border-radius:4px !important; }
          .main-trackList-trackListRow { border-bottom:1px solid rgba(255,255,255,0.04) !important; }
        `);
      } else if (local.layoutPreset === "compact") {
        rules.push(`
          .main-trackList-trackListRow { height:40px !important; }
          .Root__now-playing-bar { height:68px !important; padding:0 10px !important; }
          .main-card-card { padding:8px !important; }
        `);
      } else if (local.layoutPreset === "winamp") {
        rules.push(`
          :root { --spice-button:#00ff66 !important; --text-bright-accent:#00ff66 !important; --taurus-glass-bg:#1a1d24 !important; --taurus-glass-card:#232730 !important; }
          .Root__now-playing-bar { border:2px outset #4a5263 !important; background:linear-gradient(180deg,#2c313d,#181b22) !important; font-family:Consolas,monospace !important; }
          .main-card-card, [data-testid="card"] { border-radius:2px !important; border:1px solid #3f4758 !important; }
        `);
      }

      const tsCss = buildThemeStudioCss();
      if (tsCss) rules.push(tsCss);

      if (local.customFont && ALLOWED_FONTS.has(local.customFont)) {
        rules.push(`body, button, input, select { font-family: "${local.customFont}", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important; }`);
      }
      if (!local.glassBackdrop && local.themePreset === "taurusGlass") {
        rules.push(`body::before { opacity:0 !important; } .Root__now-playing-bar { backdrop-filter:none !important; -webkit-backdrop-filter:none !important; background:#121212 !important; }`);
      }
    }
    if (local.perfMode) {
      rules.push(`
        .Root__now-playing-bar, #${PANEL_ID}, #${LYRICS_ID} { backdrop-filter:none !important; -webkit-backdrop-filter:none !important; }
        #${BG_VIDEO_ID}, #${WEBGL_BG_ID} { display:none !important; }
        .main-card-card, .view-homeShortcutsGrid-shortcut { transition:none !important; }
      `);
    }
    if (local.zenMode) {
      rules.push(`.Root__nav-bar, .Root__right-sidebar, .Root__globalNav { display:none !important; }`);
    }

    const bl = local.bloat || {};
    if (bl.homeChips) {
      rules.push(`[data-testid="home-page"] [role="list"][aria-label*="Filter"], .main-home-filterChipsContainer { display:none !important; }`);
    }
    if (bl.merch) {
      rules.push(`[data-testid="merch-shelf"], [data-testid="artist-merch-card"], [aria-label*="Merch"], section[aria-label*="Merch"] { display:none !important; }`);
    }
    if (bl.concerts) {
      rules.push(`[aria-label*="On Tour"], [aria-label*="Concerts"], section[aria-label*="Events"], section[aria-label*="Live Events"] { display:none !important; }`);
    }
    if (bl.videos) {
      rules.push(`[data-testid="canvas-video"], [aria-label*="Music Videos"], section[aria-label*="Music videos"], [data-testid="short-form-video-carousel"] { display:none !important; }`);
    }
    if (bl.podcasts) {
      rules.push(`section[aria-label*="Podcasts"], section[aria-label*="Episodes"], a[href*="/show/"] { display:none !important; }`);
    }
    if (bl.audiobooks) {
      rules.push(`section[aria-label*="Audiobooks"], a[href*="/audiobook/"] { display:none !important; }`);
    }
    if (bl.smartShuffle) {
      rules.push(`[data-testid="enhance-button"], [aria-label*="Smart Shuffle"] { display:none !important; }`);
    }
    if (bl.nowPlayingRight) {
      rules.push(`.Root__right-sidebar { display:none !important; }`);
    }

    el.textContent = rules.join("\n");
    if (typeof visualizer?.refreshAccent === "function") visualizer.refreshAccent();
  }

  function applyDomTitleCleaner() {
    if (!local.titleCleaner) return;
    const el = document.querySelector('[data-testid="context-item-link"]');
    if (el && el.textContent) {
      const cleaned = cleanDisplayTitle(el.textContent);
      if (cleaned && cleaned !== el.textContent) el.textContent = cleaned;
    }
  }

  // ---- SponsorBlock for Podcasts (Race-Safe + LRU Capped) ----
  const sponsorBlock = (() => {
    const cache = new Map();
    let currentUri = "", segments = [], lastSkipKey = "", fetchSeq = 0;
    async function loadSegmentsForEpisode(item) {
      const uri = item?.uri || "";
      if (!uri || uri === currentUri) return;
      currentUri = uri; segments = []; lastSkipKey = "";
      if (!local.sponsorBlock || !uri.startsWith("spotify:episode:")) return;
      if (cache.has(uri)) { segments = cache.get(uri); return; }
      const epId = uri.split(":")[2] || "";
      if (!epId) return;
      const seq = ++fetchSeq;
      let loaded = [];
      try {
        const res = await fetch(`https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(epId)}&categories=${encodeURIComponent(JSON.stringify(["sponsor", "intro", "outro", "selfpromo", "interaction"]))}`);
        if (res.ok) {
          const arr = await res.json();
          if (Array.isArray(arr)) {
            loaded = arr.filter((s) => Array.isArray(s.segment) && s.segment[1] > s.segment[0] + 1)
              .map((s) => ({ start: s.segment[0], end: s.segment[1], category: s.category || "sponsor" }));
          }
        }
      } catch {}
      lruSet(cache, uri, loaded, 120);
      if (seq === fetchSeq && currentUri === uri) segments = loaded;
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

  // ---- Config Export / Import (with Prototype-Pollution Guard & Deep Merge) ----
  function stripUnsafeKeys(obj) {
    if (!obj || typeof obj !== "object") return {};
    const out = Array.isArray(obj) ? [] : {};
    for (const [k, v] of Object.entries(obj)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      out[k] = (v && typeof v === "object") ? stripUnsafeKeys(v) : v;
    }
    return out;
  }

  function exportAllConfigJson() {
    const bundle = {
      taurusSuiteVersion: TAURUS_VER,
      exportedAt: new Date().toISOString(),
      dspConfig: state.config,
      localPrefs: { ...local, rgb: { ...local.rgb, hueKey: "" } },
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `taurus-suite-backup-${localDateKey()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    Spicetify.showNotification?.("Taurus Suite backup exported (.json)");
  }

  function importAllConfigJson() {
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = ".json,application/json";
    inp.onchange = async () => {
      const f = inp.files?.[0]; if (!f) return;
      if (f.size > 4 * 1024 * 1024) { Spicetify.showNotification?.("Backup file too large (>4 MB)", true); return; }
      try {
        const parsed = stripUnsafeKeys(JSON.parse(await f.text()));
        if (parsed.localPrefs && typeof parsed.localPrefs === "object") {
          local = mergeLocalPrefs(local, parsed.localPrefs);
          saveLocalPrefs(true);
          applyUiTweaks();
          ambientEngine.sync();
          coverEngine.syncVisuals();
          webglBackdrop.sync();
          djTools.ensureAutoMixLoop();
          lyricsEngine.renderOverlay();
          visualizer.sync();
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

  // ---- Non-destructive live header/meter/progress updater (NEVER resets panel scroll!) ----
  function updateLivePanelIndicators() {
    if (!isOpen || !panelEl) return;
    const t = state.telemetry;
    const sys = state.system;
    const ll = state.lossless;
    const subEl = panelEl.querySelector("#ts-live-sub");
    if (subEl) {
      subEl.textContent = !state.connected
        ? "Standalone Spicetify Mode (install native engine for WASAPI/CoreAudio DSP & Lossless)"
        : t.hookInstalled && t.framesProcessed > 0
          ? `${t.exclusiveActive ? "EXCLUSIVE" : "WASAPI"} · ${(t.sampleRate / 1000).toFixed(t.sampleRate % 1000 ? 1 : 0)} kHz/${t.bitsPerSample}b · ${t.lastProcessUs} µs${sys.duckingActive ? " · DUCK" : ""}${sys.gamingFullscreenActive ? " · GAME" : ""}`
          : `WASAPI v${TAURUS_VER} ready${sys.safeModeActive ? " (SAFE MODE)" : ""}`;
    }
    const dotEl = panelEl.querySelector("#ts-live-dot");
    if (dotEl) dotEl.className = "ts-dot" + (state.connected && t.hookInstalled ? " live" : "");
    const badgesEl = panelEl.querySelector("#ts-live-badges");
    if (badgesEl) {
      let h = "";
      if (sys.safeModeActive) h += `<span class="ts-badge-rec">SAFE</span>`;
      if (t.exclusiveActive) h += `<span class="ts-badge-ll">BIT-PERFECT</span>`;
      if (ll.active) h += `<span class="ts-badge-ll">LOSSLESS ${ll.fileBitDepth || 16}b/${Math.round((ll.fileSampleRate || 44100) / 1000)}k</span>`;
      if (sys.recording) h += `<span class="ts-badge-rec">REC ${Math.round(sys.recordSec)}s</span>`;
      if (badgesEl.dataset.h !== h) { badgesEl.dataset.h = h; badgesEl.innerHTML = h; }
    }
    const footEl = panelEl.querySelector("#ts-live-blks");
    if (footEl) footEl.textContent = t.callbackCount ? `${t.callbackCount} blks` : (state.connected ? "idle" : "standalone");

    // In-place Soulseek progress update without destroying panel DOM!
    const job = state.slsk.job || {};
    const progBar = panelEl.querySelector("#ts-slsk-prog-bar");
    if (progBar) progBar.style.width = `${Math.max(6, Math.round((job.progress || 0) * 100))}%`;
    const jobDet = panelEl.querySelector("#ts-slsk-job-detail");
    if (jobDet) jobDet.textContent = job.error || job.detail || job.state || "";

    const m = state.meters;
    const setT = (sel, txt) => { const el = panelEl.querySelector(sel); if (el && el.textContent !== txt) el.textContent = txt; };
    setT("#ts-m-bpm", m.bpm > 0 ? `${Math.round(m.bpm)} BPM` : "Detecting...");
    setT("#ts-m-lufs", m.lufs > -65 ? `${Number(m.lufs).toFixed(1)} LUFS` : "-∞");
    setT("#ts-m-lufs-int", m.lufsIntegrated > -65 ? `${Number(m.lufsIntegrated).toFixed(1)} LUFS` : "-∞");
    setT("#ts-m-peak", m.truePeakDb > -80 ? `${Number(m.truePeakDb).toFixed(1)} dBTP` : "-∞");
    setT("#ts-m-dr", m.dynamicRangeDb > 0.1 ? `DR ${Number(m.dynamicRangeDb).toFixed(1)} dB` : "--");
    setT("#ts-m-phase", `${m.phaseCorr >= 0 ? "+" : ""}${Number(m.phaseCorr || 0).toFixed(2)}`);
    const clipEl = panelEl.querySelector("#ts-m-clip");
    if (clipEl) {
      const txt = m.clipping ? "CLIP!" : "CLEAN";
      if (clipEl.textContent !== txt) { clipEl.textContent = txt; clipEl.style.color = m.clipping ? "#f87171" : "#86efac"; }
    }
    if (typeof studioPro?.detectLiveChord === "function") {
      setT("#ts-m-chord", studioPro.detectLiveChord(m.chroma));
    }
    setT("#ts-am-status", djTools.getAutoMixStatus());
    setT("#ts-jam-clients", `Room: ${state.webJam.onlineGuests || 0} online · ${state.webJam.streamClients || 0} listening`);
    if (typeof coverEngine?.getMotionStatusText === "function") setT("#ts-motion-status", coverEngine.getMotionStatusText());
    const lyPrev = panelEl.querySelector("#ts-lyrics-preview");
    if (lyPrev && typeof lyricsEngine?.renderPreviewHtml === "function") {
      const html = lyricsEngine.renderPreviewHtml();
      if (lyPrev.dataset.h !== html) { lyPrev.dataset.h = html; lyPrev.innerHTML = html; }
    }
  }

  // ---- Adaptive State Poller (works even while panel is closed for Gaming Mode, Device Profiles & Soulseek!) ----
  function syncBackgroundPolling() {
    const slskBusyJob = ["searching", "queued", "downloading"].includes(state.slsk.job?.state) ||
      (state.slsk.queue?.remaining > 0 && !state.slsk.queue?.paused) ||
      state.slsk.demucs?.running;
    const needBg = Boolean(
      isOpen || slskBusyJob ||
      (state.connected && (state.config.gamingModeEnabled || local.autoDeviceProfiles || state.config.webJamEnabled || state.system.recording))
    );
    let desiredMs = 0;
    if (isOpen) {
      desiredMs = document.hidden ? 6000 : 1800;
    } else if (!state.connected) {
      desiredMs = document.hidden ? 0 : 12000;
    } else if (needBg) {
      desiredMs = slskBusyJob ? 2500 : (document.hidden ? (state.config.gamingModeEnabled ? 5000 : 0) : 5000);
    }
    if (desiredMs === pollIntervalMs) return;
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    pollIntervalMs = desiredMs;
    if (desiredMs > 0) {
      pollTimer = setInterval(() => fetchState(false), desiredMs);
    }
  }

  // ---- DSP API Sync (Epoch-Guarded + In-Flight Guarded) + Auto-Device Profile Switching ----
  async function fetchState(forceRender = false) {
    if (fetchInFlight && !forceRender) return;
    fetchInFlight = true;
    const startEpoch = configEpoch;
    const prevLlState = state.lossless.state;
    const prevLlActive = state.lossless.active;
    const prevRec = state.system.recording;
    const prevJamGuests = state.webJam.onlineGuests || 0;
    const prevJamStream = state.webJam.streamClients || 0;
    const prevGame = state.system.gamingFullscreenActive;
    const prevJobState = state.slsk.job?.state;
    const prevConnected = state.connected;

    try {
      const res = await fetch(`${API}/api/state`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      const d = await res.json();
      state.connected = true;
      if (d.version) state.version = d.version;
      if (d.config && !dragging && startEpoch === configEpoch && !pendingPatch) {
        state.config = { ...state.config, ...d.config };
      }
      if (d.telemetry) state.telemetry = d.telemetry;
      if (d.system) state.system = { ...state.system, ...d.system };
      if (Array.isArray(d.presets) && d.presets.length) state.presets = d.presets;
      if (Array.isArray(d.irFiles)) state.irFiles = d.irFiles;
      if (d.webJam) state.webJam = d.webJam;
      if (d.lossless) state.lossless = { ...state.lossless, ...d.lossless };

      const dev = state.system.audioDeviceName || "";
      if (dev && dev !== lastAutoDevice) {
        lastAutoDevice = dev;
        if (local.autoDeviceProfiles && local.deviceProfiles[dev]) {
          applySnapshotByName(local.deviceProfiles[dev]);
        }
      }
      if (prevGame !== state.system.gamingFullscreenActive) {
        coverEngine.syncVisuals();
        visualizer.sync();
      }
      webJamBridge.sync();
      visualizer.sync();
    } catch {
      state.connected = false;
      webJamBridge.sync();
      visualizer.sync();
    } finally {
      fetchInFlight = false;
    }

    const slskBusyJob = ["searching", "queued", "downloading"].includes(state.slsk.job?.state) ||
      (state.slsk.queue?.remaining > 0 && !state.slsk.queue?.paused) ||
      state.slsk.demucs?.running;
    if ((isOpen && (activeTab === "lossless" || activeTab === "system" || activeTab === "reverb")) || slskBusyJob) {
      await losslessMgr.fetchSlsk();
    }
    if (isOpen && activeTab === "system" && state.connected && state.config.webJamEnabled && typeof refreshJamChat === "function") {
      await refreshJamChat();
    }
    syncButton();
    syncBackgroundPolling();

    const structuralChange =
      forceRender ||
      prevConnected !== state.connected ||
      prevLlState !== state.lossless.state ||
      prevLlActive !== state.lossless.active ||
      prevRec !== state.system.recording ||
      (activeTab === "system" && (prevJamGuests !== (state.webJam.onlineGuests || 0) || prevJamStream !== (state.webJam.streamClients || 0))) ||
      (activeTab === "lossless" && prevJobState !== state.slsk.job?.state);

    if (structuralChange) safeRenderPanel();
    else updateLivePanelIndicators();
  }

  function pushConfig(patch, rerender = true) {
    configEpoch++;
    pendingPatch = { ...(pendingPatch || {}), ...patch };
    state.config = { ...state.config, ...patch };
    syncButton();
    if (rerender) safeRenderPanel(); else updateLivePanelIndicators();

    if (sendTimer) return;
    sendTimer = setTimeout(() => {
      sendTimer = null;
      const body = pendingPatch;
      pendingPatch = null;
      const sendEpoch = configEpoch;
      if (!body) return;
      configChain = configChain.then(async () => {
        try {
          const res = await fetch(`${API}/api/config`, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
          });
          if (res.ok) {
            const d = await res.json();
            state.connected = true;
            if (d.config && !dragging && sendEpoch === configEpoch && !pendingPatch) {
              state.config = { ...state.config, ...d.config };
            }
            if (d.telemetry) state.telemetry = d.telemetry;
            if (d.system) state.system = { ...state.system, ...d.system };
            if (Array.isArray(d.irFiles)) state.irFiles = d.irFiles;
            if (d.webJam) state.webJam = d.webJam;
            if (d.lossless) state.lossless = { ...state.lossless, ...d.lossless };
            webJamBridge.sync();
            syncBackgroundPolling();
          }
        } catch {
          state.connected = false;
          webJamBridge.sync();
        }
        syncButton();
        updateLivePanelIndicators();
      });
    }, 35);
  }
