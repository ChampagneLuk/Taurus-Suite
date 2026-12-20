// Taurus Suite v4.0 — All-in-One Spicetify Extension + Native Windows WASAPI / macOS CoreAudio Audio Engine
// Audiophile DSP: 10-Band True AutoEQ/REW Parametric EQ + 40+ Headphone DB, 15-Band EQ, 4-Stem Real-Time STFT Mixer,
// WSOLA Pitch Transposer (432/444Hz, ±12st) & Pitch-Preserved Time-Stretch, BS2B Crossfeed, Vintage Mastering FX,
// EBU R128 K-Weighted Smart ReplayGain + 4x True Peak Lookahead Limiter, Dynamic Sub-Bass Exciter, Binaural Focus Beats,
// Head-Tracking 3D Spatial Audio (Webcam ITD/ILD), HRIR Convolver + .wav/.sofa Importer, FDN Reverb, Metronome & Tap Tempo.
// Visuals & UI: 60 FPS FFT + Oscilloscope + Lissajous Vectorscope + Waterfall Spectrogram + Audiophile LUFS/DR/dBTP Meter,
// WebGL Liquid Mesh Shader, Interactive Vintage Deck Fullscreen (Vinyl/CD/Cassette), Classic 3D Cover Flow,
// Multi-Monitor Theater Pop-Out, Theme Studio, 5 Layout Presets, Win11 Mica/Acrylic & Taskbar Progress, Global Ctrl+K Palette.
// Lossless & DJ: Auto-Lossless FLAC/WAV + Anti-Fake-FLAC Spectral Analyzer, Predictive Queue Cache, Multi-Folder Library,
// Blind ABX Comparator, Tag/Convert (ALAC/Opus/MP3), Offline FX Renderer, Harmonic Camelot AutoMix w/ 220Hz Bass-Swap,
// DJ-Set Queue Sorter, CDJ Hot-Cues, Leading+Trailing Silence Trimmer, Smart Radio Filter Rules, Micro-Sampler 24-bit WAV.
// Lyrics, Library & Social: Word-by-Word ELRC Sync, Language Study Mode + Glossary, LRC Tap-to-Sync Editor, Track Dossier,
// HD Lyric Cards (1:1 & 9:16 PNG), Smart Playlists, Ghost Track Fixer, Set Ops, Fatigue Cooldown, Universal Importer,
// Clean New Releases Radar, 52-Week Heatmap, 1-5 Star Ratings & Notes, Discord RPC Pro, Multi-Platform Scrobbler,
// Listen Together + Cloudflare Quick Tunnel + Live Room Chat, Modular Bloat Cleaner, Account Snapshot, Pipeline Inspector, Safe Boot.
(function taurusPcSuiteV40() {
  "use strict";

  // --- 01_core.js ---
  const API = "http://127.0.0.1:49731";
  const SLSK_API = "http://127.0.0.1:49733";
  const TAURUS_VER = "4.0.0";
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
    crossfeedEnabled: false, bassEnabled: false, eqEnabled: false, tubeEnabled: false,
    pan8DEnabled: false, convolverEnabled: false, vocalEnabled: false, stemsEnabled: false,
    pitchEnabled: false, pitchSemitones: 0, losslessSpeed: 1.0, timeStretchPreservePitch: false,
    nightModeEnabled: false, multibandEnabled: false, exciterEnabled: false,
    lofiEnabled: false, vintageMode: 0, subBassEnabled: false, deesserEnabled: false,
    djFilter: 0, sideOnlyMode: false, monoMode: false,
  };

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

  function loadLocalPrefs() {
    const def = {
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
      hideHomeChips: false,
      hideMerchConcerts: true,
      hideVideosDj: false,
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
    try {
      const saved = JSON.parse(
        localStorage.getItem(LS_KEY) ||
        localStorage.getItem("taurus_pc_suite_local_v31") ||
        localStorage.getItem("taurus_pc_suite_local_v30") || "{}"
      );
      return {
        ...def,
        ...saved,
        // Never restore stale one-shot timers across Spotify restarts.
        sleepMinutes: 0,
        stopAfterTrack: false,
        customFont: ALLOWED_FONTS.has(saved.customFont || "") ? (saved.customFont || "") : "",
        slskMaxGb: typeof saved.slskMaxGb === "number" && saved.slskMaxGb !== 10 ? saved.slskMaxGb : 0,
        themeStudio: { ...def.themeStudio, ...(saved.themeStudio || {}) },
        bloat: { ...def.bloat, ...(saved.bloat || {}) },
        ambientLevels: { ...def.ambientLevels, ...(saved.ambientLevels || {}) },
        radioRules: { ...def.radioRules, ...(saved.radioRules || {}) },
        fatigueCooldown: { ...def.fatigueCooldown, ...(saved.fatigueCooldown || {}) },
        rgb: { ...def.rgb, ...(saved.rgb || {}) },
        deviceProfiles: { ...(saved.deviceProfiles || {}) },
        perTrackDsp: { ...(saved.perTrackDsp || {}) },
        customSnapshots: { ...(saved.customSnapshots || {}) },
        hotCues: { ...(saved.hotCues || {}) },
        trackTags: { ...(saved.trackTags || {}) },
        ratings: { ...(saved.ratings || {}) },
        lrcOffsets: { ...(saved.lrcOffsets || {}) },
        customLrcs: { ...(saved.customLrcs || {}) },
        bookmarks: { ...(saved.bookmarks || {}) },
        glossary: Array.isArray(saved.glossary) ? saved.glossary.slice(-200) : [],
        smartPlaylists: Array.isArray(saved.smartPlaylists) ? saved.smartPlaylists : [],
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
      discordRpcEnabled: false, discordShowLyrics: false, discordClientId: "1458014647193047042", ramTrimmerEnabled: true,
      gamingModeEnabled: false, wallpaperSyncEnabled: false, windowBackdropMode: 0,
      windowAccentBorder: false, taskbarProgressEnabled: true,
    },
    telemetry: { hookInstalled: false, exclusiveActive: false, activeStreams: 0, sampleRate: 0, channels: 0, bitsPerSample: 0, isFloat: false, framesProcessed: 0, callbackCount: 0, lastProcessUs: 0 },
    system: { audioDeviceName: "", audioDeviceId: "", recording: false, recordPostDsp: true, recordFile: "", recordSec: 0, duckingActive: false, discordConnected: false, gamingFullscreenActive: false, safeModeActive: false, cacheSizeMb: 0, lastTrimFreedMb: 0, lastSampleFile: "" },
    presets: DEFAULT_PRESETS,
    irFiles: [],
    audioDevices: [],
    webJam: { running: false, streamClients: 0, urls: [] },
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
  };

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
    const durationMs = Math.round(Spicetify.Player.getDuration?.() || 0);
    const positionMs = Math.round(Spicetify.Player.getProgress?.() || 0);
    const rawId = uri.startsWith("spotify:track:") ? (uri.split(":")[2] || "").split("?")[0] : "";
    const trackId = /^[A-Za-z0-9]{22}$/.test(rawId) ? rawId : "";
    const trackUrl = trackId ? `https://open.spotify.com/track/${trackId}` : "";
    return {
      uri, trackId, trackUrl, albumUri, contextUri, isEpisode, rawTitle,
      title: cleanDisplayTitle(rawTitle), artist, album, cover, canvasUrl,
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

  // ---- Themes, Theme Studio, Layout Presets, Modular Bloat Cleaner ----
  function buildThemeStudioCss() {
    const ts = local.themeStudio;
    if (!ts || !ts.enabled) return "";
    const blur = Math.max(0, Math.min(60, Number(ts.blurPx) || 22));
    const op = Math.max(0.25, Math.min(0.98, Number(ts.opacity) || 0.72));
    const rad = Math.max(0, Math.min(28, Number(ts.radiusPx) || 14));
    const acc = /^#[0-9a-fA-F]{6}$/.test(ts.accentHex || "") ? ts.accentHex : "#1ed760";
    return `
      :root {
        --taurus-glass-bg: rgba(14,16,22,${op.toFixed(2)}) !important;
        --taurus-glass-card: rgba(26,28,36,${Math.min(0.96, op + 0.08).toFixed(2)}) !important;
        --spice-button: ${acc} !important; --spice-button-active: ${acc} !important;
        --text-bright-accent: ${acc} !important; --essential-bright-accent: ${acc} !important;
      }
      .Root__now-playing-bar, .Root__nav-bar, .Root__right-sidebar, .main-card-card {
        backdrop-filter: blur(${blur}px) saturate(165%) !important;
        border-radius: ${rad}px !important;
      }
    `;
  }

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
    } else if (local.animatedWallpaper || local.webglMesh) {
      rules.push(`:root { --taurus-glass-bg:rgba(12,14,20,0.62) !important; }`);
    }

    // L6: Full Layout Presets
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

    // G3: Theme Studio overrides
    const tsCss = buildThemeStudioCss();
    if (tsCss) rules.push(tsCss);

    // Font allowlist (prevents CSS injection)
    if (local.customFont && ALLOWED_FONTS.has(local.customFont)) {
      rules.push(`body, button, input, select { font-family: "${local.customFont}", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important; }`);
    }
    if (!local.glassBackdrop && local.themePreset === "taurusGlass") {
      rules.push(`body::before { opacity:0 !important; } .Root__now-playing-bar { backdrop-filter:none !important; background:#121212 !important; }`);
    }
    if (local.zenMode) {
      rules.push(`.Root__nav-bar, .Root__right-sidebar, .Root__globalNav { display:none !important; }`);
    }

    // O1: Modular Bloat & Clutter Cleaner
    const bl = local.bloat || {};
    if (bl.homeChips || local.hideHomeChips) {
      rules.push(`[data-testid="home-page"] [role="list"][aria-label*="Filter"], .main-home-filterChipsContainer { display:none !important; }`);
    }
    if (bl.merch || local.hideMerchConcerts) {
      rules.push(`[data-testid="merch-shelf"], [data-testid="artist-merch-card"], [aria-label*="Merch"], section[aria-label*="Merch"] { display:none !important; }`);
    }
    if (bl.concerts || local.hideMerchConcerts) {
      rules.push(`[aria-label*="On Tour"], [aria-label*="Concerts"], section[aria-label*="Events"], section[aria-label*="Live Events"] { display:none !important; }`);
    }
    if (bl.videos || local.hideVideosDj) {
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

  // ---- Config Export / Import (with Prototype-Pollution Guard) ----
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
        const parsed = stripUnsafeKeys(JSON.parse(await f.text()));
        if (parsed.localPrefs && typeof parsed.localPrefs === "object") {
          const clean = parsed.localPrefs;
          if (!ALLOWED_FONTS.has(clean.customFont || "")) clean.customFont = "";
          local = { ...local, ...clean, sleepMinutes: 0, stopAfterTrack: false };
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
      badgesEl.innerHTML = h;
    }
    const footEl = panelEl.querySelector("#ts-live-blks");
    if (footEl) footEl.textContent = t.callbackCount ? `${t.callbackCount} blks` : (state.connected ? "idle" : "standalone");

    // Live Audiophile & DJ meters update in-place without rebuilding DOM
    const m = state.meters;
    const setT = (sel, txt) => { const el = panelEl.querySelector(sel); if (el) el.textContent = txt; };
    setT("#ts-m-bpm", m.bpm > 0 ? `${Math.round(m.bpm)} BPM` : "Detecting...");
    setT("#ts-m-lufs", m.lufs > -65 ? `${m.lufs.toFixed(1)} LUFS` : "-∞");
    setT("#ts-m-lufs-int", m.lufsIntegrated > -65 ? `${m.lufsIntegrated.toFixed(1)} LUFS` : "-∞");
    setT("#ts-m-peak", m.truePeakDb > -80 ? `${m.truePeakDb.toFixed(1)} dBTP` : "-∞");
    setT("#ts-m-dr", m.dynamicRangeDb > 0.1 ? `DR ${m.dynamicRangeDb.toFixed(1)} dB` : "--");
    setT("#ts-m-phase", `${m.phaseCorr >= 0 ? "+" : ""}${Number(m.phaseCorr || 0).toFixed(2)}`);
    const clipEl = panelEl.querySelector("#ts-m-clip");
    if (clipEl) { clipEl.textContent = m.clipping ? "CLIP!" : "CLEAN"; clipEl.style.color = m.clipping ? "#f87171" : "#86efac"; }
    if (typeof studioPro?.detectLiveChord === "function") {
      setT("#ts-m-chord", studioPro.detectLiveChord(m.chroma));
    }
    setT("#ts-am-status", djTools.getAutoMixStatus());
    if (typeof coverEngine?.getMotionStatusText === "function") setT("#ts-motion-status", coverEngine.getMotionStatusText());
    const lyPrev = panelEl.querySelector("#ts-lyrics-preview");
    if (lyPrev && typeof lyricsEngine?.renderPreviewHtml === "function") lyPrev.innerHTML = lyricsEngine.renderPreviewHtml();
  }

  // ---- DSP API Sync (Epoch-Guarded) + A2 Auto-Device Profile Switching (including on launch!) ----
  async function fetchState(forceRender = false) {
    const startEpoch = configEpoch;
    const prevLlState = state.lossless.state;
    const prevLlActive = state.lossless.active;
    const prevRec = state.system.recording;
    const prevDiscord = state.system.discordConnected;
    const prevGame = state.system.gamingFullscreenActive;
    const prevJobState = state.slsk.job?.state;
    const prevJobProg = Math.round((state.slsk.job?.progress || 0) * 100);
    const prevConnected = state.connected;

    try {
      const res = await fetch(`${API}/api/state`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      const d = await res.json();
      state.connected = true;
      if (d.version) state.version = d.version;
      // Only merge polled config if no newer local pushConfig() occurred while GET was in flight.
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
    }

    const slskBusyJob = ["searching", "queued", "downloading"].includes(state.slsk.job?.state) ||
      (state.slsk.queue?.remaining > 0 && !state.slsk.queue?.paused) ||
      state.slsk.demucs?.running;
    if ((isOpen && (activeTab === "lossless" || activeTab === "system" || activeTab === "reverb")) || slskBusyJob) {
      await losslessMgr.fetchSlsk();
    }
    syncButton();

    const structuralChange =
      forceRender ||
      prevConnected !== state.connected ||
      prevLlState !== state.lossless.state ||
      prevLlActive !== state.lossless.active ||
      prevRec !== state.system.recording ||
      prevDiscord !== state.system.discordConnected ||
      (activeTab === "lossless" && (prevJobState !== state.slsk.job?.state || prevJobProg !== Math.round((state.slsk.job?.progress || 0) * 100)));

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
      // Serialize POSTs through configChain so rapid tweaks arrive in exact causal order.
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

  // --- 02_playback_lib.js ---
  // =========================================================================
  // AMBIENT ENGINE (Native WASAPI + Memory-Lean WebAudio Fallback) & D4 SMART SLEEP TIMER
  // =========================================================================
  const ambientEngine = (() => {
    let ctx = null, masterGain = null, nodes = {}, suspendTimer = null;
    let podcastPaused = false;
    let sleepTimerId = null, sleepEndAt = 0, sleepModeActive = "off", sleepStartVol = 1.0, sleepAlbumUri = "";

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
      // Reuse a single pink-noise buffer across rain/ocean/cafe to cut WebAudio RAM by 60%.
      const sharedPink = createNoiseBuffer(ctx, "pink");
      const sharedBrown = createNoiseBuffer(ctx, "brown");
      const sharedCrackle = createNoiseBuffer(ctx, "crackle");
      const make = (key, buf, ft, freq, q) => {
        const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true;
        const f = ctx.createBiquadFilter(); f.type = ft; f.frequency.value = freq; f.Q.value = q;
        const g = ctx.createGain(); g.gain.value = 0;
        s.connect(f); f.connect(g); g.connect(masterGain); s.start(); nodes[key] = g;
      };
      make("rain", sharedPink, "bandpass", 1300, 0.5);
      make("fire", sharedCrackle, "lowpass", 1800, 0.7);
      make("ocean", sharedPink, "lowpass", 620, 0.7);
      make("brown", sharedBrown, "lowpass", 280, 0.6);
      make("cafe", sharedPink, "bandpass", 700, 0.9);
    }

    function sync() {
      const active = Boolean(local.ambientEnabled && !podcastPaused);
      if (suspendTimer) { clearTimeout(suspendTimer); suspendTimer = null; }
      if (state.connected) {
        if (ctx && masterGain) {
          masterGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
          suspendTimer = setTimeout(() => { if (ctx && ctx.state === "running") ctx.suspend().catch(() => {}); }, 400);
        }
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
      if (!active) {
        suspendTimer = setTimeout(() => { if (ctx && ctx.state === "running" && !local.ambientEnabled) ctx.suspend().catch(() => {}); }, 500);
      }
    }

    function setPodcastPaused(p) { if (podcastPaused !== p) { podcastPaused = p; sync(); } }

    function finishSleep() {
      if (sleepTimerId) { clearInterval(sleepTimerId); sleepTimerId = null; }
      sleepEndAt = 0; sleepModeActive = "off"; sleepAlbumUri = "";
      local.ambientEnabled = false; local.sleepMinutes = 0; saveLocalPrefs(); sync();
      try {
        if (Spicetify?.Player?.isPlaying?.()) Spicetify.Player.pause();
        // Restore volume cleanly for next morning after fade-out!
        if (typeof Spicetify?.Player?.setVolume === "function") Spicetify.Player.setVolume(sleepStartVol);
      } catch {}
      if (local.sleepPc && state.slsk.available) {
        fetch(`${SLSK_API}/system/sleep-pc`, { method: "POST" }).catch(() => {});
      }
      Spicetify.showNotification?.("Taurus Sleep Timer: playback paused");
      safeRenderPanel();
    }

    // D4: Smart Sleep Timer (minutes / endTrack / endAlbum + progressive fade-out + optional PC sleep)
    function setSleepTimer(minutes, mode = "mins") {
      if (sleepTimerId) { clearInterval(sleepTimerId); sleepTimerId = null; }
      local.sleepMinutes = minutes;
      local.sleepMode = mode;
      saveLocalPrefs();
      sleepStartVol = typeof Spicetify?.Player?.getVolume === "function" ? Spicetify.Player.getVolume() : 1.0;

      if (mode === "endTrack") {
        sleepModeActive = "endTrack";
        sleepEndAt = 0;
        local.stopAfterTrack = true;
        Spicetify.showNotification?.("Sleep Timer: will pause at end of current track");
        return;
      }
      if (mode === "endAlbum") {
        const tr = getCurrentTrack();
        sleepModeActive = "endAlbum";
        sleepAlbumUri = tr?.albumUri || "";
        sleepEndAt = 0;
        Spicetify.showNotification?.("Sleep Timer: will pause when current album finishes");
        return;
      }
      if (minutes <= 0) {
        sleepEndAt = 0; sleepModeActive = "off"; sleepAlbumUri = "";
        return;
      }
      sleepModeActive = "mins";
      sleepEndAt = Date.now() + minutes * 60000;
      const fadeMs = Math.max(5, Math.min(60, local.sleepFadeSec || 30)) * 1000;
      sleepTimerId = setInterval(() => {
        const rem = sleepEndAt - Date.now();
        if (rem <= 0) {
          finishSleep();
          return;
        }
        if (rem <= fadeMs && typeof Spicetify?.Player?.setVolume === "function") {
          const frac = Math.max(0.05, rem / fadeMs);
          Spicetify.Player.setVolume(Number((sleepStartVol * frac).toFixed(3)));
        }
      }, 500);
    }

    function onSongChangeSleepCheck(tr) {
      if (sleepModeActive === "endAlbum" && sleepAlbumUri && tr && tr.albumUri && tr.albumUri !== sleepAlbumUri) {
        finishSleep();
      }
    }

    function remainingText() {
      if (sleepModeActive === "endTrack") return "End of track";
      if (sleepModeActive === "endAlbum") return "End of album";
      if (!sleepEndAt) return "";
      const s = Math.max(0, Math.ceil((sleepEndAt - Date.now()) / 1000));
      return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    }

    return { sync, setPodcastPaused, setSleepTimer, onSongChangeSleepCheck, remainingText, finishSleep };
  })();

  // =========================================================================
  // LOSSLESS AUTO-DETECTION (Unicode Safe) + C2 PREDICTIVE CACHE + C3 MULTI-FOLDER + C6 BLIND ABX
  // =========================================================================
  const losslessMgr = (() => {
    let lastUri = "", lastProgressMs = 0, matchedFile = "";
    let songChangeTimer = null, seekTimer = null, retryTimer = null, watchTimer = null, predictTimer = null;
    let lastFilesRefresh = 0, lastSlskJobState = "idle";
    let attemptCount = 0, waitingForPlay = false, attachGen = 0;

    // Unicode-aware key normalization preserves CJK, Cyrillic, Korean, and accented track titles.
    function rawKey(s) {
      return String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
        .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
    }

    function cleanTitleKey(s) {
      return String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
        .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
        .replace(/\s+-\s+[^-]*\b(remaster|remastered|version|edit|mix|single|radio|deluxe|bonus|explicit|acoustic|live|mono|stereo)\b[^-]*$/i, " ")
        .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
    }

    function titleWords(s) {
      return String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
        .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
        .replace(/\s+-\s+[^-]*\b(remaster|remastered|version|edit|mix|single|radio|deluxe|bonus|explicit)\b[^-]*$/i, " ")
        .toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2);
    }

    function findLocalMatch(track) {
      if (!track || !track.rawTitle || track.isEpisode || !state.losslessFiles.length) return "";
      const tClean = cleanTitleKey(track.rawTitle);
      const tRaw = rawKey(track.rawTitle);
      const tWords = titleWords(track.rawTitle);
      const aKey = rawKey((track.artist || "").split(",")[0] || "");
      if (!tClean && !tRaw) return "";

      let bestName = "", bestScore = 0;
      for (const f of state.losslessFiles) {
        const cleanFname = f.name.replace(/^\[dir#\d+\]\s*/, "");
        const base = cleanFname.replace(/\.(flac|wav)$/i, "");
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

        if (aKey.length >= 2 && fArtistK.length >= 2 && (fArtistK.includes(aKey) || aKey.includes(fArtistK) || fAllRaw.includes(aKey))) {
          sc += 18;
        }
        if (track.durationSec > 0 && f.durationSec > 0) {
          const diff = Math.abs(f.durationSec - track.durationSec);
          if (diff <= 4) sc += 14;
          else if (diff <= 12) sc += 6;
          else if (diff > 30) continue;
        }
        if (cleanFname.toLowerCase().endsWith(".flac")) sc += 2;
        if (sc >= 24 && sc > bestScore) { bestScore = sc; bestName = f.name; }
      }
      return bestName;
    }

    async function refreshFiles() {
      try {
        const res = await fetch(`${API}/api/lossless/files`, { cache: "no-store" });
        if (!res.ok) return;
        const d = await res.json();
        const files = Array.isArray(d.files) ? d.files : [];
        const extraDirs = Array.isArray(d.extraDirs) ? d.extraDirs : state.extraLosslessDirs;
        delete d.files; delete d.extraDirs;
        state.lossless = { ...state.lossless, ...d };
        state.losslessFiles = files;
        state.extraLosslessDirs = extraDirs;
        lastFilesRefresh = Date.now();
      } catch {}
    }

    // C3: Save extra read-only NAS/local lossless directories
    async function saveExtraDirs(dirs) {
      try {
        const res = await fetch(`${API}/api/lossless/dirs`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dirs }),
        });
        if (res.ok) {
          const d = await res.json();
          state.losslessFiles = Array.isArray(d.files) ? d.files : state.losslessFiles;
          state.extraLosslessDirs = Array.isArray(d.extraDirs) ? d.extraDirs : dirs;
          Spicetify.showNotification?.(`Lossless library scanned (${state.losslessFiles.length} files)`);
          safeRenderPanel();
        }
      } catch {}
    }

    // C6: Instant lock-free Blind ABX toggle in C++ audio thread (0=Normal, 1=Spotify, 2=Lossless)
    async function setAbxMode(mode) {
      if (!state.connected) return;
      try {
        const res = await fetch(`${API}/api/lossless/abx`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode }),
        });
        if (res.ok) state.lossless = { ...state.lossless, ...(await res.json()) };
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
          rejectFakeFlac: d.rejectFakeFlac !== false,
          job: d.job || state.slsk.job, queue: d.queue || state.slsk.queue,
          scrobble: d.scrobble || state.slsk.scrobble,
          tunnel: d.tunnel || state.slsk.tunnel,
          demucs: d.demucs || state.slsk.demucs,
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
          slskFeedback = `Connected as ${d.username} (encrypted locally)`;
          await fetchSlsk();
        } else { slskFeedback = d.error || "Login failed."; }
      } catch { slskFeedback = "Helper daemon (127.0.0.1:49733) not responding."; }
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
      } catch { slskFeedback = "Helper daemon unavailable."; renderPanel(); }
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
      } catch { Spicetify.showNotification?.("Helper daemon unavailable", true); }
    }

    // C2: Predictive Queue Lossless Auto-Cache (pre-downloads next 2 upcoming tracks into local FLAC library)
    const predictedUris = new Set();
    function schedulePredictiveCache() {
      if (!local.predictiveQueueCache || !state.slsk.available || !state.slsk.configured) return;
      if (predictTimer) clearTimeout(predictTimer);
      predictTimer = setTimeout(async () => {
        predictTimer = null;
        const upcoming = (Spicetify.Queue?.nextTracks || []).slice(0, 2);
        const missing = [];
        for (const x of upcoming) {
          const uri = x?.contextTrack?.uri || "";
          const meta = x?.contextTrack?.metadata || {};
          if (!uri.startsWith("spotify:track:") || predictedUris.has(uri)) continue;
          const pseudo = { rawTitle: meta.title || "", artist: meta.artist_name || "", durationSec: Math.round(Number(meta.duration || 0) / 1000), isEpisode: false };
          if (pseudo.rawTitle && !findLocalMatch(pseudo)) {
            predictedUris.add(uri);
            missing.push({ title: pseudo.rawTitle, artist: pseudo.artist, durationSec: pseudo.durationSec });
          }
        }
        if (missing.length) {
          fetch(`${SLSK_API}/slsk/queue`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ tracks: missing, maxGb: local.slskMaxGb || 0 }),
          }).catch(() => {});
        }
      }, 4500);
    }

    async function queueAction(act) {
      try { await fetch(`${SLSK_API}/slsk/queue/${act}`, { method: "POST" }); await fetchSlsk(); renderPanel(); } catch {}
    }

    async function cancelDownload() {
      try { await fetch(`${SLSK_API}/slsk/cancel`, { method: "POST" }); await fetchSlsk(); renderPanel(); } catch {}
    }

    async function tryAutoAttachCurrent(targetUri, gen) {
      const tr = getCurrentTrack();
      if (gen !== attachGen || !tr || tr.uri !== targetUri || tr.isEpisode || !state.connected || !local.autoLossless) return;
      if (!tr.isPlaying) { waitingForPlay = true; return; }
      waitingForPlay = false;

      if (!state.losslessFiles.length || (Date.now() - lastFilesRefresh) > 6000) {
        await refreshFiles();
        if (gen !== attachGen) return;
      }
      const hit = findLocalMatch(tr);
      matchedFile = hit;
      if (!hit) { schedulePredictiveCache(); return; }

      if (state.lossless.file === hit && (state.lossless.active || state.lossless.state === "capturing" || state.lossless.state === "matching")) {
        schedulePredictiveCache();
        return;
      }

      attemptCount++;
      await attachFile(hit, tr.positionSec);
      schedulePredictiveCache();

      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      if (attemptCount < 2) {
        retryTimer = setTimeout(async () => {
          retryTimer = null;
          if (gen !== attachGen) return;
          const cur = getCurrentTrack();
          if (!cur || cur.uri !== targetUri || !cur.isPlaying || !local.autoLossless) return;
          await fetchState(false);
          const st = state.lossless.state;
          if (gen === attachGen && !state.lossless.active && st !== "capturing" && st !== "matching") {
            attemptCount++;
            attachFile(hit, cur.positionSec);
          }
        }, 4600);
      }
    }

    function onSongChange() {
      attachGen++;
      const gen = attachGen;
      if (songChangeTimer) { clearTimeout(songChangeTimer); songChangeTimer = null; }
      if (seekTimer) { clearTimeout(seekTimer); seekTimer = null; }
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      matchedFile = ""; attemptCount = 0; waitingForPlay = false;

      const immediateTr = getCurrentTrack();
      lastUri = immediateTr?.uri || "";
      lastProgressMs = immediateTr?.positionMs || 0;

      const stopPromise = (state.connected && (state.lossless.active || state.lossless.state !== "idle"))
        ? stop()
        : Promise.resolve();

      songChangeTimer = setTimeout(async () => {
        songChangeTimer = null;
        await stopPromise;
        if (gen !== attachGen) return;
        const tr = getCurrentTrack();
        lastUri = tr?.uri || "";
        lastProgressMs = tr?.positionMs || 0;
        if (tr?.uri) await tryAutoAttachCurrent(tr.uri, gen);
      }, 650);
    }

    function ensureWatcher() {
      if (watchTimer) return;
      watchTimer = setInterval(() => {
        if (!state.connected || !local.autoLossless) return;
        const tr = getCurrentTrack();
        if (!tr || tr.isEpisode || !tr.uri) return;
        if (tr.uri !== lastUri) { onSongChange(); return; }
        if (waitingForPlay && tr.isPlaying) tryAutoAttachCurrent(tr.uri, attachGen);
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
      refreshFiles, saveExtraDirs, setAbxMode, fetchSlsk, attachFile, stop, deleteFile,
      saveAccount, logoutAccount, downloadCurrentTrack, enqueueCurrentContext,
      queueAction, cancelDownload, onSongChange, onProgress, ensureWatcher, findLocalMatch,
    };
  })();

  // =========================================================================
  // DJ ENGINE: D1 HARMONIC AUTOMIX (220Hz BASS-SWAP), D3 CDJ HOT-CUES, D5 LEADING+TRAILING SILENCE,
  // D6 SMART RADIO RULES, K4 FATIGUE COOLDOWN, J5 SPEED-RAMP A-B TRAINER
  // =========================================================================
  const djTools = (() => {
    let loopA = null, loopB = null, rampEnabled = false, rampStep = 0.05, rampCount = 0;
    let automixTimer = null;
    let amPhase = "idle";
    let amStatus = "Idle";
    let amTriggeredUri = "";
    let amIntroStartMs = 0, amTestStartMs = 0;
    let lastSilenceSkipAt = 0, leadingSilenceCheckedUri = "";
    let consecutiveSkips = 0, lastAutoSkipMs = 0;

    function pushAutoMix(filter, gain, bassSwap = 0.0) {
      if (!state.connected) return;
      fetch(`${API}/api/automix`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filter, gain, bassSwap }),
      }).catch(() => {});
    }

    function resetAutoMixDsp() {
      amPhase = "idle";
      amStatus = local.autoMixEnabled ? "Armed (Harmonic + Bass-Swap)" : "Off";
      pushAutoMix(0.0, 1.0, 0.0);
    }

    function automixTick() {
      const tr = getCurrentTrack();
      if (!tr || !tr.isPlaying) return;
      const useBassSwap = local.autoMixBassSwap !== false;

      if (amPhase === "test_outro") {
        const el = (Date.now() - amTestStartMs) / 1000;
        const frac = Math.min(1.0, el / 2.6);
        pushAutoMix(Number((frac * 0.72).toFixed(2)), Number((1.0 - frac * 0.45).toFixed(2)), useBassSwap ? Number((-frac).toFixed(2)) : 0);
        amStatus = `Testing Outro Bass-Swap (${Math.round(frac * 100)}%)...`;
        if (el >= 2.6) {
          amPhase = "test_intro";
          amIntroStartMs = Date.now();
          amStatus = "Switching -> Intro Bass Drop-In...";
          try { Spicetify.Player.next(); } catch {}
        }
        return;
      }

      if (amPhase === "test_intro" || amPhase === "intro") {
        const el = (Date.now() - amIntroStartMs) / 1000;
        const frac = Math.min(1.0, el / 2.4);
        pushAutoMix(Number((-0.45 * (1.0 - frac)).toFixed(2)), Number((0.55 + 0.45 * frac).toFixed(2)), useBassSwap ? Number((-(1.0 - frac)).toFixed(2)) : 0);
        amStatus = `Intro Bass Drop (${Math.round(frac * 100)}%)`;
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
        pushAutoMix(Number((frac * 0.72).toFixed(2)), Number((1.0 - frac * 0.45).toFixed(2)), useBassSwap ? Number((-frac).toFixed(2)) : 0);
        amStatus = `Harmonic Outro (${remSec.toFixed(1)}s left)`;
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
      else if (!want && automixTimer) { clearInterval(automixTimer); automixTimer = null; pushAutoMix(0, 1, 0); }
    }

    function testAutoMixNow() {
      if (!state.connected) { Spicetify.showNotification?.("Install native engine for real-time AutoMix DSP", true); return; }
      const tr = getCurrentTrack();
      if (!tr || !tr.isPlaying) { Spicetify.showNotification?.("Play a song first to test AutoMix DJ", true); return; }
      amPhase = "test_outro"; amTestStartMs = Date.now(); amStatus = "Testing Harmonic Bass-Swap...";
      ensureAutoMixLoop();
      Spicetify.showNotification?.("AutoMix Test: 220Hz Bass-Swap outro -> next track -> bass drop!");
      updateLivePanelIndicators();
    }

    // D6: Smart Radio / Queue Filter Rules + Blocklist + K4 Fatigue Cooldown (with circuit breaker!)
    function shouldAutoSkipTrack(tr) {
      if (!tr || tr.isEpisode) return "";
      const aLow = (tr.artist || "").toLowerCase();
      const tLow = (tr.rawTitle || "").toLowerCase();
      for (const ba of local.blockedArtists || []) {
        if (ba && aLow.includes(ba.toLowerCase())) return `blocked artist "${ba}"`;
      }
      for (const kw of local.blockedKeywords || []) {
        if (kw && tLow.includes(kw.toLowerCase())) return `blocked keyword "${kw}"`;
      }
      const r = local.radioRules || {};
      if (r.skipLive && /\b(live|en vivo|unplugged|concert)\b/i.test(tr.rawTitle)) return "Live version rule";
      if (r.skipRemix && /\b(re-?mix|rmx|club mix|vip mix)\b/i.test(tr.rawTitle)) return "Remix rule";
      if (r.skipSpedSlow && /\b(sped up|slowed|reverb|nightcore|8d)\b/i.test(tr.rawTitle)) return "Sped/Slowed rule";
      if (r.skipClean && /\b(clean|radio edit|censored)\b/i.test(tr.rawTitle)) return "Clean/Radio edit rule";
      if (r.skipAcoustic && /\b(acoustic)\b/i.test(tr.rawTitle)) return "Acoustic rule";
      if (r.skipInstrumental && /\b(instrumental|karaoke)\b/i.test(tr.rawTitle)) return "Instrumental rule";
      if (r.minSec > 0 && tr.durationSec > 0 && tr.durationSec < r.minSec) return `shorter than ${r.minSec}s`;
      if (r.maxSec > 0 && tr.durationSec > r.maxSec) return `longer than ${r.maxSec}s`;

      // D6 Artist Repeat Cooldown
      if (r.artistCooldownMin > 0 && tr.artist) {
        const leadA = tr.artist.split(",")[0].trim().toLowerCase();
        const cutoff = Date.now() - r.artistCooldownMin * 60000;
        const recent = playStats.loadLog().slice(-40);
        if (recent.some((e) => e.ts > cutoff && e.uri !== tr.uri && (e.artist || "").split(",")[0].trim().toLowerCase() === leadA)) {
          return `artist cooldown (${r.artistCooldownMin}m)`;
        }
      }

      // K4 Fatigue / Cooldown Auto-Skip (played >= N times in last M days)
      const fc = local.fatigueCooldown || {};
      if (fc.enabled && tr.uri) {
        const winMs = Math.max(1, fc.windowDays || 7) * 86400000;
        const since = Date.now() - winMs;
        const cnt = playStats.loadLog().filter((e) => e.ts > since && e.uri === tr.uri).length;
        if (cnt >= (fc.maxPlays || 5)) return `fatigue (${cnt} plays in ${fc.windowDays || 7}d)`;
      }
      return "";
    }

    function checkAutoSkip(tr) {
      const reason = shouldAutoSkipTrack(tr);
      if (!reason) { consecutiveSkips = 0; return false; }
      const now = Date.now();
      if (now - lastAutoSkipMs > 12000) consecutiveSkips = 0;
      if (consecutiveSkips >= 5) {
        Spicetify.showNotification?.("Taurus Auto-Skip paused (5 consecutive matches) to prevent skip loop", true);
        consecutiveSkips = 0;
        return false;
      }
      consecutiveSkips++;
      lastAutoSkipMs = now;
      Spicetify.showNotification?.(`Taurus Skip: ${reason}`);
      try { Spicetify.Player.next(); } catch {}
      return true;
    }

    // D3: CDJ Hot-Cues 1-4 (Alt+1..4)
    function triggerHotCue(slotIdx, forceSet = false) {
      const tr = getCurrentTrack();
      if (!tr || !tr.uri) return;
      const cues = local.hotCues[tr.uri] || [null, null, null, null];
      if (forceSet || cues[slotIdx] == null) {
        cues[slotIdx] = Math.round(Spicetify.Player?.getProgress?.() || 0);
        local.hotCues[tr.uri] = cues;
        saveLocalPrefs();
        Spicetify.showNotification?.(`Hot-Cue ${slotIdx + 1} set at ${(cues[slotIdx] / 1000).toFixed(1)}s`);
        safeRenderPanel();
      } else {
        try { Spicetify.Player.seek(cues[slotIdx]); } catch {}
      }
    }

    function clearHotCue(slotIdx) {
      const tr = getCurrentTrack();
      if (!tr || !tr.uri || !local.hotCues[tr.uri]) return;
      local.hotCues[tr.uri][slotIdx] = null;
      saveLocalPrefs();
      safeRenderPanel();
    }

    function onSongChange() {
      loopA = null; loopB = null; rampCount = 0;
      amTriggeredUri = ""; leadingSilenceCheckedUri = "";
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
      if (tr) {
        ambientEngine.onSongChangeSleepCheck(tr);
        checkAutoSkip(tr);
      }
    }

    function onProgress(posMs) {
      const tr = getCurrentTrack();
      if (!tr || !tr.isPlaying) return;
      // J5: A-B Loop + Progressive Speed-Ramp Practice Trainer
      if (loopA !== null && loopB !== null && loopB > loopA + 500 && posMs >= loopB) {
        try { Spicetify.Player.seek(loopA); } catch {}
        if (rampEnabled && state.connected) {
          rampCount++;
          const nextSp = Math.min(1.0, Number(((state.config.losslessSpeed || 0.75) + rampStep).toFixed(2)));
          if (nextSp > (state.config.losslessSpeed || 0.75)) {
            pushConfig({ losslessSpeed: nextSp, timeStretchPreservePitch: true }, false);
            Spicetify.showNotification?.(`Speed-Ramp Loop #${rampCount}: ${Math.round(nextSp * 100)}%`);
          }
        }
        return;
      }

      // D5: Leading + Trailing Automatic Silence Trimmer
      if (state.connected && state.config.trimSilenceEnabled && tr.durationMs > 20000) {
        const sil = state.meters.silenceSec || 0;
        const posSec = posMs / 1000;
        const remSec = (tr.durationMs - posMs) / 1000;
        // Leading silence nudge: if first 1.8s..8s of track are completely silent, nudge forward 2s once
        if (posSec >= 1.5 && posSec < 8.0 && sil >= 1.5 && leadingSilenceCheckedUri !== tr.uri) {
          leadingSilenceCheckedUri = tr.uri;
          try { Spicetify.Player.seek(posMs + 2200); } catch {}
          Spicetify.showNotification?.("Trim Silence: skipped silent intro");
          return;
        }
        // Trailing silence skip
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
        const picked = (resp?.tracks || []).filter((t) => {
          if (!t?.uri || recentUris.has(t.uri)) return false;
          const pseudo = {
            uri: t.uri, rawTitle: t.name || "", artist: (t.artists || []).map((x) => x.name).join(", "),
            durationSec: Math.round((t.duration_ms || 0) / 1000), isEpisode: false,
          };
          return !shouldAutoSkipTrack(pseudo);
        });
        if (!picked.length) { Spicetify.showNotification?.("No fresh recommendations passed your filter rules", true); return; }
        await Spicetify.addToQueue(picked.slice(0, 20).map((t) => ({ uri: t.uri })));
        Spicetify.showNotification?.(`Smart Radio: added ${Math.min(20, picked.length)} filtered fresh tracks`);
      } catch { Spicetify.showNotification?.("Recommendations API unavailable in this session", true); }
    }

    return {
      onSongChange, onProgress, trueShuffleQueue, startSmartRadio,
      ensureAutoMixLoop, testAutoMixNow, resetAutoMixDsp, triggerHotCue, clearHotCue,
      getAutoMixStatus: () => amStatus,
      setA: () => { loopA = Math.round(Spicetify.Player?.getProgress?.() || 0); safeRenderPanel(); },
      setB: () => { loopB = Math.round(Spicetify.Player?.getProgress?.() || 0); safeRenderPanel(); },
      clearLoop: () => { loopA = null; loopB = null; rampCount = 0; safeRenderPanel(); },
      setRamp: (en, step = 0.05) => { rampEnabled = en; rampStep = step; rampCount = 0; safeRenderPanel(); },
      getLoop: () => ({ a: loopA, b: loopB, rampEnabled, rampStep }),
    };
  })();

  // =========================================================================
  // LISTENING STATS (Cached + Quota-Safe) + F6 MULTI-PLATFORM SCROBBLER HOOK + K7 HEATMAP
  // =========================================================================
  const playStats = (() => {
    let loggedUri = "", startMs = 0, playTimer = null;
    let _cache = null;

    function loadLog() {
      if (_cache) return _cache;
      try {
        const a = JSON.parse(localStorage.getItem(PLAYLOG_KEY) || "[]");
        _cache = Array.isArray(a) ? a : [];
      } catch {
        _cache = [];
      }
      return _cache;
    }

    function persistLog(arr) {
      try {
        localStorage.setItem(PLAYLOG_KEY, JSON.stringify(arr));
      } catch {
        // QuotaExceededError protection: trim oldest 1500 entries and retry once
        arr.splice(0, Math.min(1500, Math.floor(arr.length / 2)));
        try { localStorage.setItem(PLAYLOG_KEY, JSON.stringify(arr)); } catch {}
      }
    }

    function saveEntry(entry) {
      const arr = loadLog();
      arr.push(entry);
      if (arr.length > 10000) arr.splice(0, arr.length - 10000);
      persistLog(arr);
      if (state.connected) {
        fetch(`${API}/api/playlog`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(entry) }).catch(() => {});
      }
    }

    function onSongChange() {
      if (playTimer) { clearTimeout(playTimer); playTimer = null; }
      const tr = getCurrentTrack();
      if (!tr || !tr.rawTitle || tr.isEpisode) return;
      const uri = tr.uri;
      // F6: Send Now-Playing to Last.fm / ListenBrainz / Libre.fm helper
      if (state.slsk.available && state.slsk.scrobble?.enabled) {
        fetch(`${SLSK_API}/scrobble/now-playing`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ artist: tr.artist, track: tr.rawTitle, album: tr.album }),
        }).catch(() => {});
      }
      if (uri === loggedUri && Date.now() - startMs < 20000) return;
      startMs = Date.now();
      const scrobbleWaitMs = Math.max(25000, Math.min(240000, Math.round((tr.durationMs || 60000) * 0.45)));
      playTimer = setTimeout(() => {
        const cur = getCurrentTrack();
        // Verify track is still playing (prevents logging paused tracks!)
        if (!cur || cur.uri !== uri || !cur.isPlaying) return;
        loggedUri = uri;
        saveEntry({ ts: Date.now(), uri: cur.uri, title: cur.rawTitle, artist: cur.artist, album: cur.album, durSec: cur.durationSec || 180, lossless: Boolean(state.lossless.active) });
        if (state.slsk.available && state.slsk.scrobble?.enabled) {
          fetch(`${SLSK_API}/scrobble/submit`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ artist: cur.artist, track: cur.rawTitle, album: cur.album, ts: Math.floor(Date.now() / 1000) }),
          }).catch(() => {});
        }
      }, scrobbleWaitMs);
    }

    function computeSummary() {
      const log = loadLog();
      let totalSec = 0;
      const byTrack = new Map(), byArtist = new Map(), byDay = new Map();
      const hours = new Array(24).fill(0);
      for (const e of log) {
        totalSec += Number(e.durSec || 180);
        const tk = `${e.artist} — ${e.title}`;
        byTrack.set(tk, (byTrack.get(tk) || 0) + 1);
        const ar = (e.artist || "Unknown").split(",")[0].trim();
        byArtist.set(ar, (byArtist.get(ar) || 0) + 1);
        if (e.ts) {
          const d = new Date(e.ts);
          hours[d.getHours()]++;
          const dk = d.toISOString().slice(0, 10);
          byDay.set(dk, (byDay.get(dk) || 0) + 1);
        }
      }
      let peakHour = 0;
      for (let h = 1; h < 24; h++) if (hours[h] > hours[peakHour]) peakHour = h;
      return {
        totalPlays: log.length, totalMins: Math.round(totalSec / 60),
        topTracks: [...byTrack.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8),
        topArtists: [...byArtist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8),
        peakHour, byDay, recent: log.slice(-40).reverse(),
      };
    }

    return { loadLog, onSongChange, computeSummary };
  })();

  // =========================================================================
  // PLAYLIST TOOLS (Paginated >500, Safe Dedup, Safe CSV/M3U Export)
  // =========================================================================
  const playlistTools = (() => {
    function activePlaylistUri() {
      const path = Spicetify.Platform?.History?.location?.pathname || "";
      const m = path.match(/\/playlist\/([A-Za-z0-9]{22})/);
      return m ? `spotify:playlist:${m[1]}` : null;
    }

    async function getPlaylistTracksByUri(plUri) {
      if (!plUri || !Spicetify.Platform?.PlaylistAPI?.getContents) return [];
      const all = [];
      let offset = 0;
      const pageSz = 250;
      for (let page = 0; page < 20; page++) {
        try {
          const res = await Spicetify.Platform.PlaylistAPI.getContents(plUri, { limit: pageSz, offset });
          const items = res?.items || [];
          for (const it of items) {
            if (!it?.uri) continue;
            all.push({
              uri: it.uri, uid: it.uid || "", title: it.name || "",
              artist: (it.artists || []).map((a) => a.name).join(", "),
              album: it.album?.name || "",
              isPlayable: it.isPlayable !== false && !it.isLocal,
              durationSec: Math.round((it.duration?.milliseconds || 0) / 1000),
            });
          }
          if (items.length < pageSz) break;
          offset += items.length;
        } catch { break; }
      }
      return all;
    }

    async function getActivePlaylistTracks(allowQueueFallback = true) {
      const plUri = activePlaylistUri();
      if (plUri) {
        const items = await getPlaylistTracksByUri(plUri);
        if (items.length || !allowQueueFallback) return items;
      }
      if (!allowQueueFallback) return [];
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
      // Never fall back to queue for playlist deletion!
      const items = await getActivePlaylistTracks(false);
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
      const items = await getActivePlaylistTracks(true);
      if (!items.length) { Spicetify.showNotification?.("Open a playlist first to export", true); return; }
      let content = "", mime = "text/plain";
      if (format === "json") { content = JSON.stringify(items, null, 2); mime = "application/json"; }
      else if (format === "csv") {
        // Prevent CSV spreadsheet formula injection (=, +, -, @, tab, CR)
        const esc = (s) => {
          let v = String(s ?? "").replace(/\r?\n/g, " ");
          if (/^[=+\-@\t]/.test(v)) v = "'" + v;
          return `"${v.replace(/"/g, '""')}"`;
        };
        content = "Artist,Title,DurationSec,URI\n" + items.map((i) => `${esc(i.artist)},${esc(i.title)},${i.durationSec},${esc(i.uri)}`).join("\n");
        mime = "text/csv";
      } else {
        const cleanLn = (s) => String(s || "").replace(/[\r\n]+/g, " ");
        content = "#EXTM3U\n" + items.map((i) => `#EXTINF:${i.durationSec},${cleanLn(i.artist)} - ${cleanLn(i.title)}\n${cleanLn(i.uri)}`).join("\n");
      }
      const blob = new Blob([content], { type: mime });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `spotify-playlist-${new Date().toISOString().slice(0, 10)}.${format}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      Spicetify.showNotification?.(`Exported ${items.length} tracks as .${format.toUpperCase()}`);
    }

    return { activePlaylistUri, getPlaylistTracksByUri, getActivePlaylistTracks, removeDuplicates, exportPlaylist };
  })();

  // =========================================================================
  // TRACK / WEB JAM / MINI-HUD / F5 DISCORD RPC PRO / L2-L4 WINDOWS / OBS BRIDGE
  // =========================================================================
  const webJamBridge = (() => {
    let stateTimer = null, cmdTimer = null;

    async function pushTrackState() {
      if (!state.connected || !window.Spicetify?.Player) return;
      const c = state.config;
      const needPush = c.webJamEnabled || c.lanStreamEnabled || c.miniHudEnabled || c.osdToastEnabled ||
        c.discordRpcEnabled || c.wallpaperSyncEnabled || c.taskbarProgressEnabled || c.windowAccentBorder;
      if (!needPush) return;
      try {
        const tr = getCurrentTrack();
        if (!tr) return;
        const ll = state.lossless;
        const qBadge = ll.active ? `LOSSLESS ${ll.fileBitDepth || 16}b/${Math.round((ll.fileSampleRate || 44100) / 1000)}k` : "";
        const dspBadge = activeFeatureNames().filter((x) => x !== "Lossless").slice(0, 3).join(" · ");
        const rpcCover = (state.motion.hdCover && state.motion.hdCover.startsWith("https://") && state.motion.hdCover.length <= 240)
          ? state.motion.hdCover
          : tr.cover;
        const payload = {
          title: tr.title || "Spotify", artist: tr.artist, album: tr.album,
          trackUrl: tr.trackUrl || "",
          cover: rpcCover || "",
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
      const mUri = s.match(/^spotify:track:([A-Za-z0-9]{22})(?:\?.*)?$/);
      if (mUri) return `spotify:track:${mUri[1]}`;
      const mUrl = s.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]{22})/);
      return mUrl ? `spotify:track:${mUrl[1]}` : null;
    }

    async function pollCommands() {
      if (!state.connected || !window.Spicetify?.Player) return;
      if (!state.config.webJamEnabled && !state.config.miniHudEnabled && !state.config.hotkeysEnabled) return;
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
      const c = state.config;
      const needState = state.connected && (c.webJamEnabled || c.lanStreamEnabled || c.miniHudEnabled ||
        c.osdToastEnabled || c.discordRpcEnabled || c.wallpaperSyncEnabled || c.taskbarProgressEnabled || c.windowAccentBorder);
      const needCmd = state.connected && (c.webJamEnabled || c.miniHudEnabled || c.hotkeysEnabled);
      if (needState && !stateTimer) { pushTrackState(); stateTimer = setInterval(pushTrackState, 900); }
      else if (!needState && stateTimer) { clearInterval(stateTimer); stateTimer = null; }
      if (needCmd && !cmdTimer) { cmdTimer = setInterval(pollCommands, 350); }
      else if (!needCmd && cmdTimer) { clearInterval(cmdTimer); cmdTimer = null; }
    }

    return { sync, pushTrackState, normalizeTrackUri };
  })();

  // --- 03_lyrics_visuals.js ---
  // =========================================================================
  // ANIMATED ARTWORK, L1 CUSTOM OVERRIDES & ANIMATED WALLPAPER ENGINE (G4 Gaming-Aware)
  // =========================================================================
  const coverEngine = (() => {
    const motionCache = new Map();
    const hdCache = new Map();
    let dominantRgb = [30, 215, 96];
    let lastMotionKey = "", activeTrackCoverSuffix = "";
    let activeSquareVideo = "", activeTallVideo = "", activeHudStripUrl = "", activeHdCover = "", activeSource = "";
    let bgWrapEl = null, bgStyleInjected = false, coverObserver = null, coverObsTimer = null, colorGen = 0;

    const CAN_PLAY_H264 = (() => {
      try {
        const v = document.createElement("video");
        return Boolean(v.canPlayType('video/mp4; codecs="avc1.42E01E"') || v.canPlayType('video/mp4; codecs="avc1.64001F"'));
      } catch { return false; }
    })();

    function isGamingPaused() {
      return Boolean(state.config.gamingModeEnabled && state.system.gamingFullscreenActive);
    }

    function toPlayableVideoUrl(mp4Url, webmUrl, size = 1080) {
      if (webmUrl) return webmUrl;
      if (!mp4Url) return "";
      if (!CAN_PLAY_H264 && !mp4Url.startsWith(SLSK_API)) {
        return `${SLSK_API}/artwork/video?url=${encodeURIComponent(mp4Url)}&size=${size}`;
      }
      return mp4Url;
    }

    function extractSpotifyImgSuffix(url) {
      const m = String(url || "").match(/\/image\/(?:ab67616d0000[0-9a-f]{4})?([0-9a-f]{20,40})/i);
      return m ? m[1].slice(-20).toLowerCase() : "";
    }

    function releaseVideo(v) {
      if (!v) return;
      try { v.pause(); v.removeAttribute("src"); v.load(); } catch {}
    }

    function ensureMotionCss() {
      if (bgStyleInjected) return;
      bgStyleInjected = true;
      const st = document.createElement("style");
      st.id = "taurus-motion-style";
      st.textContent = `
        .taurus-motion-cover-vid {
          position:absolute !important; inset:0 !important; width:100% !important; height:100% !important;
          object-fit:cover !important; border-radius:inherit !important; pointer-events:none !important;
          z-index:10 !important; transform:translateZ(2px) !important; opacity:0; transition:opacity 260ms ease;
        }
        .taurus-motion-cover-vid.ready { opacity:1 !important; }
        .taurus-cinema-bg-vid {
          position:absolute !important; inset:0 !important; width:100% !important; height:100% !important;
          object-fit:cover !important; transform:scale(1.16) !important; filter:blur(32px) saturate(165%) brightness(0.45) !important;
          pointer-events:none !important; z-index:0 !important; opacity:0; transition:opacity 500ms ease;
        }
        .taurus-cinema-bg-vid.ready { opacity:0.96 !important; }
      `;
      document.head.appendChild(st);
    }

    function shouldShowAnimatedBackdrop() {
      return Boolean(
        local.animatedWallpaper && !local.webglMesh && !isGamingPaused() &&
        (activeTallVideo || activeSquareVideo) &&
        local.themePreset !== "amoled" && local.themePreset !== "appleLight" && local.themePreset !== "spotifyClean"
      );
    }

    function applyAnimatedBackdrop() {
      ensureMotionCss();
      const vidUrl = activeTallVideo || activeSquareVideo;
      if (!shouldShowAnimatedBackdrop() || !vidUrl) {
        if (bgWrapEl) {
          releaseVideo(bgWrapEl.querySelector("video"));
          bgWrapEl.style.display = "none";
        }
        return;
      }
      if (!bgWrapEl || !document.body.contains(bgWrapEl)) {
        bgWrapEl = document.createElement("div");
        bgWrapEl.id = BG_VIDEO_ID;
        bgWrapEl.style.cssText = "position:fixed;inset:0;z-index:0;pointer-events:none;overflow:hidden;contain:strict;transition:opacity 400ms ease;";
        document.body.prepend(bgWrapEl);
      }
      bgWrapEl.style.display = "block";
      let vid = bgWrapEl.querySelector("video");
      if (!vid || vid.dataset.src !== vidUrl) {
        if (vid) releaseVideo(vid);
        bgWrapEl.innerHTML = "";
        vid = document.createElement("video");
        vid.autoplay = true; vid.loop = true; vid.muted = true; vid.playsInline = true;
        vid.dataset.src = vidUrl;
        vid.style.cssText = "width:100%;height:100%;object-fit:cover;transform:scale(1.14);filter:blur(24px) saturate(165%) brightness(0.46);opacity:0;transition:opacity 550ms ease;";
        vid.addEventListener("loadeddata", () => { vid.style.opacity = "0.96"; }, { once: true });
        vid.addEventListener("playing", () => { vid.style.opacity = "0.96"; }, { once: true });
        vid.addEventListener("error", () => { if (bgWrapEl) bgWrapEl.style.display = "none"; }, { once: true });
        vid.src = vidUrl;
        bgWrapEl.appendChild(vid);
        vid.play().catch(() => {});
      } else if (!document.hidden && vid.paused) {
        vid.play().catch(() => {});
      }
    }

    function clearAppCoverVideos() {
      document.querySelectorAll(".taurus-motion-cover-vid, .taurus-cinema-bg-vid").forEach((el) => {
        releaseVideo(el); el.remove();
      });
    }

    function applyCinemaBgVideo() {
      const bgVidUrl = activeTallVideo || activeSquareVideo;
      const bgHosts = new Set();
      document.querySelectorAll('.f5IimFOcWI6VZcJ1ilua, [style*="--cinema-mode-bg-color-from"] > div:first-child').forEach((el) => {
        if (el.offsetWidth >= 300 && el.offsetHeight >= 200) bgHosts.add(el);
      });
      if (!local.animatedWallpaper || isGamingPaused() || !bgVidUrl || !bgHosts.size) {
        document.querySelectorAll(".taurus-cinema-bg-vid").forEach((v) => { releaseVideo(v); v.remove(); });
        return;
      }
      document.querySelectorAll(".taurus-cinema-bg-vid").forEach((v) => {
        if (!bgHosts.has(v.parentElement)) { releaseVideo(v); v.remove(); }
      });
      bgHosts.forEach((host) => {
        const cs = getComputedStyle(host);
        if (cs.overflow !== "hidden") host.style.overflow = "hidden";
        const existing = host.querySelector(":scope > .taurus-cinema-bg-vid");
        if (existing && existing.dataset.src === bgVidUrl) {
          if (!document.hidden && existing.paused) existing.play().catch(() => {});
          return;
        }
        if (existing) { releaseVideo(existing); existing.remove(); }
        const v = document.createElement("video");
        v.className = "taurus-cinema-bg-vid";
        v.autoplay = true; v.loop = true; v.muted = true; v.playsInline = true;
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
      if (existing) { releaseVideo(existing); existing.remove(); }
      const cs = getComputedStyle(container);
      if (cs.position === "static") container.style.position = "relative";
      if (cs.overflow !== "hidden") container.style.overflow = "hidden";

      const v = document.createElement("video");
      v.className = "taurus-motion-cover-vid";
      v.autoplay = true; v.loop = true; v.muted = true; v.playsInline = true;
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
      if (!local.animatedArtwork || isGamingPaused() || !squareUrl) {
        document.querySelectorAll(".taurus-motion-cover-vid").forEach((el) => { releaseVideo(el); el.remove(); });
        return;
      }

      const rawTargets = new Set();
      const selectors = [
        '[data-testid="cover-art-container"]', '[data-testid="cover-art-slot"]',
        '[data-testid="cover-art-button"]', '[data-testid="CoverSlotCollapsed__container"]',
        '[data-testid="now-playing-widget-v2"] img', '.Root__now-playing-bar img[src*="scdn.co/image"]',
        '.main-nowPlayingWidget-coverArt .cover-art', '.main-coverSlotCollapsed-container',
        '.main-coverSlotExpanded-container', '.main-nowPlayingView-coverArtContainer',
        '.main-nowPlayingView-coverArt', '[data-testid="NPV_Panel_OpenDiv"] img[src*="scdn.co/image"]',
        '[role="img"][aria-label$=" artwork"] img', '.BGHUeQm5hyByuP4VnuHT',
        'img.p9vvoXq64iqrRhC3S2St', '[style*="--cinema-mode-bg-color-from"] img[alt$=" artwork"]',
      ];
      for (const sel of selectors) {
        document.querySelectorAll(sel).forEach((el) => {
          const box = el.tagName === "IMG" ? el.parentElement : el;
          if (!box || box.closest("#" + PANEL_ID) || box.closest("#" + FULLSCREEN_ID)) return;
          if (box.offsetWidth >= 32 && box.offsetHeight >= 32) rawTargets.add(box);
        });
      }

      if (activeTrackCoverSuffix) {
        document.querySelectorAll('img[src*="scdn.co/image"]').forEach((img) => {
          if (img.closest("#" + PANEL_ID) || img.closest("#" + FULLSCREEN_ID)) return;
          if (img.closest('[data-testid="tracklist-row"], .main-trackList-trackListRow, [data-testid="card"]')) return;
          if (extractSpotifyImgSuffix(img.currentSrc || img.src) !== activeTrackCoverSuffix) return;
          const w = img.offsetWidth, h = img.offsetHeight;
          const inPlaybarOrNpv = Boolean(img.closest('.Root__now-playing-bar, footer, .Root__right-sidebar, aside'));
          // Scope large header replacement strictly to Entity Header or Cinema Mode (never home/album grid cards!)
          const inEntityHeader = Boolean(img.closest('.main-entityHeader-imageContainer, [data-testid="entity-header"], [style*="--cinema-mode-bg-color-from"]'));
          if ((inPlaybarOrNpv && w >= 32 && h >= 32) || (inEntityHeader && w >= 120 && h >= 120)) {
            if (img.parentElement) rawTargets.add(img.parentElement);
          }
        });
      }

      // Prune ancestor containers when a more specific descendant is already targeted (prevents stacked 1080p decoders!).
      const targets = new Set();
      for (const box of rawTargets) {
        let hasChildTarget = false;
        for (const other of rawTargets) {
          if (other !== box && box.contains(other)) { hasChildTarget = true; break; }
        }
        if (!hasChildTarget) targets.add(box);
      }

      document.querySelectorAll(".taurus-motion-cover-vid").forEach((v) => {
        if (!targets.has(v.parentElement)) { releaseVideo(v); v.remove(); }
      });
      targets.forEach((box) => attachVideoToContainer(box, squareUrl));
    }

    function ensureCoverObserver() {
      if (coverObserver) return;
      const scheduleSync = (delay = 360) => {
        if ((!local.animatedArtwork && !local.animatedWallpaper) || isGamingPaused()) return;
        if (!activeSquareVideo && !activeTallVideo) return;
        if (coverObsTimer) return;
        coverObsTimer = setTimeout(() => { coverObsTimer = null; applyAppCoverVideos(); }, delay);
      };
      coverObserver = new MutationObserver((muts) => {
        // Ignore mutations triggered inside Taurus's own UI/overlays to avoid feedback loops.
        for (const m of muts) {
          const t = m.target;
          if (t && t.closest && (t.closest("#" + PANEL_ID) || t.closest("#" + FULLSCREEN_ID) || t.closest("#" + LYRICS_ID))) continue;
          scheduleSync(380);
          return;
        }
      });
      coverObserver.observe(document.body, { childList: true, subtree: true });
      document.addEventListener("fullscreenchange", () => {
        setTimeout(applyAppCoverVideos, 120);
        setTimeout(applyAppCoverVideos, 650);
      });
      window.addEventListener("resize", () => scheduleSync(250));
      setInterval(() => {
        if (!document.hidden && !isGamingPaused() && (activeSquareVideo || activeTallVideo) && (local.animatedArtwork || local.animatedWallpaper)) {
          applyAppCoverVideos();
        }
      }, 1500);
      document.addEventListener("visibilitychange", () => {
        document.querySelectorAll(".taurus-motion-cover-vid, .taurus-cinema-bg-vid, #" + BG_VIDEO_ID + " video").forEach((v) => {
          if (document.hidden || isGamingPaused()) { try { v.pause(); } catch {} }
          else { v.play().catch(() => {}); }
        });
      });
    }

    async function refreshCustomArtIndex() {
      try {
        const res = await fetch(`${SLSK_API}/artwork/custom`, { cache: "no-store" });
        if (res.ok) {
          const d = await res.json();
          if (d.items) state.customArt = d.items;
        }
      } catch {}
    }

    async function getHdCover(track) {
      if (!track) return "";
      const custom = state.customArt?.[track.uri] || state.customArt?.[track.albumUri];
      if (custom && !custom.isVideo && custom.url) return custom.url;
      if (activeHdCover && lastMotionKey === `${track.artist}::${track.album || track.rawTitle}`) return activeHdCover;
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
        lastMotionKey = ""; activeTrackCoverSuffix = "";
        activeSquareVideo = ""; activeTallVideo = ""; activeHudStripUrl = ""; activeHdCover = ""; activeSource = "";
        state.motion = { squareMp4: "", tallMp4: "", hudStripUrl: "", hdCover: "", source: "" };
        applyAnimatedBackdrop(); clearAppCoverVideos(); updateLivePanelIndicators();
        return;
      }

      const key = `${tr.artist}::${tr.album || tr.rawTitle}`;
      lastMotionKey = key;
      activeTrackCoverSuffix = extractSpotifyImgSuffix(tr.cover);

      // L1: Check user's Custom Local Cover/Video Override first!
      const custom = state.customArt?.[tr.uri] || state.customArt?.[tr.albumUri];
      if (custom && custom.url) {
        activeSquareVideo = custom.isVideo ? custom.url : "";
        activeTallVideo = custom.isVideo ? custom.url : "";
        activeHudStripUrl = "";
        activeHdCover = !custom.isVideo ? custom.url : (tr.cover || "");
        activeSource = "Custom Local";
        state.motion = { squareMp4: activeSquareVideo, tallMp4: activeTallVideo, hudStripUrl: "", hdCover: activeHdCover, source: activeSource };
        applyAnimatedBackdrop(); applyAppCoverVideos(); fullscreenView.refresh(); floatingPipBar.refresh();
        webJamBridge.pushTrackState(); updateLivePanelIndicators();
        return;
      }

      const canvasPlayable = tr.canvasUrl ? toPlayableVideoUrl(tr.canvasUrl, "", 1080) : "";
      const canvasHudStrip = tr.canvasUrl ? `${SLSK_API}/artwork/hud-frames?url=${encodeURIComponent(tr.canvasUrl)}` : "";
      let sq = canvasPlayable, tl = canvasPlayable, hudStrip = canvasHudStrip, hd = tr.cover || "";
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
        activeSquareVideo = sq; activeTallVideo = tl; activeHudStripUrl = hudStrip; activeHdCover = hd; activeSource = src;
        state.motion = { squareMp4: sq, tallMp4: tl, hudStripUrl: hudStrip, hdCover: hd, source: src };
        applyAnimatedBackdrop(); applyAppCoverVideos(); webJamBridge.pushTrackState();

        try {
          const qs = new URLSearchParams({ artist: (tr.artist || "").split(",")[0].trim(), album: tr.album || "", title: tr.rawTitle || "" });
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
          // Helper offline during startup — fetch HD cover via iTunes without permanently negative-caching motion!
          const itunesCov = await getHdCover(tr);
          if (lastMotionKey !== key) return;
          hd = itunesCov || tr.cover || "";
        }
      }

      activeSquareVideo = sq; activeTallVideo = tl; activeHudStripUrl = hudStrip; activeHdCover = hd; activeSource = src;
      state.motion = { squareMp4: sq, tallMp4: tl, hudStripUrl: hudStrip, hdCover: hd, source: src };

      applyAnimatedBackdrop(); applyAppCoverVideos(); fullscreenView.refresh(); floatingPipBar.refresh();
      webJamBridge.pushTrackState(); updateLivePanelIndicators(); scheduleQueuePrefetch();
    }

    let prefetchTimer = null;
    const prefetchedKeys = new Set();
    function scheduleQueuePrefetch() {
      if ((!local.animatedArtwork && !local.animatedWallpaper) || isGamingPaused()) return;
      if (prefetchTimer) clearTimeout(prefetchTimer);
      prefetchTimer = setTimeout(() => {
        prefetchTimer = null;
        const upcoming = (window.Spicetify?.Queue?.nextTracks || []).slice(0, 2);
        upcoming.forEach((entry, idx) => {
          const meta = entry?.contextTrack?.metadata || {};
          const artist = (meta.artist_name || "").split(",")[0].trim();
          const album = meta.album_title || "", title = meta.title || "";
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
      webglBackdrop.sync();
      fullscreenView.refresh();
      floatingPipBar.refresh();
    }

    function extractColorAndPushRgb(imgUrl) {
      if (!imgUrl) return;
      const gen = ++colorGen;
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        if (gen !== colorGen) return;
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
      if (isGamingPaused()) return "Paused by Gaming / Low-RAM Mode";
      if (!local.animatedArtwork && !local.animatedWallpaper) return "Animated artwork disabled";
      if (activeSquareVideo || activeTallVideo) {
        return `Active: ${activeSource || "Apple Music"} Animated Artwork (${CAN_PLAY_H264 ? "H.264" : "VP8 WebM"})`;
      }
      if (lastMotionKey) return "Static HD cover (no animated artwork published for this album)";
      return "Waiting for track...";
    }

    return {
      getHdCover, loadMotionForTrack, syncVisuals, applyAppCoverVideos, applyAnimatedBackdrop,
      refreshCustomArtIndex, extractColorAndPushRgb, pushRgbColor, syncRgbConfig, getMotionStatusText,
      isGamingPaused, getRgb: () => dominantRgb,
      getMotion: () => ({ squareMp4: activeSquareVideo, tallMp4: activeTallVideo, hudStripUrl: activeHudStripUrl, hdCover: activeHdCover, source: activeSource }),
    };
  })();

  // =========================================================================
  // B2: AUDIO-REACTIVE WEBGL LIQUID MESH SHADER BACKGROUND
  // =========================================================================
  const webglBackdrop = (() => {
    let cv = null, gl = null, prog = null, rafId = 0, startTs = 0;
    let uTime = null, uBass = null, uCol = null;

    function initGl() {
      if (cv && document.body.contains(cv) && gl) return true;
      cv = document.createElement("canvas");
      cv.id = WEBGL_BG_ID;
      cv.width = 480; cv.height = 270;
      cv.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;z-index:0;pointer-events:none;opacity:0.85;";
      document.body.prepend(cv);
      gl = cv.getContext("webgl", { alpha: false, antialias: false, powerPreference: "low-power" });
      if (!gl) { cv.remove(); cv = null; return false; }

      const vsSrc = "attribute vec2 p; varying vec2 v; void main(){ v=p*0.5+0.5; gl_Position=vec4(p,0.0,1.0); }";
      const fsSrc = `
        precision mediump float;
        varying vec2 v;
        uniform float u_time;
        uniform float u_bass;
        uniform vec3 u_col;
        void main(){
          vec2 uv = v * 2.0 - 1.0;
          float t = u_time * 0.45;
          float w1 = sin(uv.x * 2.6 + t + u_bass * 1.4) * cos(uv.y * 2.2 - t * 0.8);
          float w2 = cos((uv.x - uv.y) * 3.1 - t * 1.1) * sin(uv.x * 1.7 + uv.y * 2.4 + u_bass);
          float blend = clamp(0.5 + 0.35 * w1 + 0.25 * w2, 0.0, 1.0);
          vec3 c1 = u_col * (0.34 + u_bass * 0.28);
          vec3 c2 = vec3(u_col.b * 0.55, u_col.r * 0.30, u_col.g * 0.65) * 0.45;
          vec3 base = vec3(0.03, 0.04, 0.07);
          vec3 col = mix(base, mix(c2, c1, blend), 0.78);
          gl_FragColor = vec4(col, 1.0);
        }
      `;
      const compile = (type, src) => {
        const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh);
        return gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? sh : null;
      };
      const vs = compile(gl.VERTEX_SHADER, vsSrc);
      const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
      if (!vs || !fs) return false;
      prog = gl.createProgram();
      gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
      gl.useProgram(prog);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, "p");
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      uTime = gl.getUniformLocation(prog, "u_time");
      uBass = gl.getUniformLocation(prog, "u_bass");
      uCol = gl.getUniformLocation(prog, "u_col");
      startTs = performance.now();
      return true;
    }

    function frame(now) {
      if (!local.webglMesh || coverEngine.isGamingPaused() || local.themePreset === "amoled" || local.themePreset === "appleLight") {
        rafId = 0; if (cv) cv.style.display = "none"; return;
      }
      rafId = requestAnimationFrame(frame);
      if (document.hidden || !gl || !prog) return;
      cv.style.display = "block";
      const rgb = coverEngine.getRgb();
      gl.uniform1f(uTime, (now - startTs) * 0.001);
      gl.uniform1f(uBass, Number(state.meters.subBassEnergy || 0));
      gl.uniform3f(uCol, rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    function sync() {
      const want = Boolean(local.webglMesh && !coverEngine.isGamingPaused() && local.themePreset !== "amoled" && local.themePreset !== "appleLight");
      if (want) {
        if (initGl() && !rafId) rafId = requestAnimationFrame(frame);
      } else {
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        if (cv) cv.style.display = "none";
      }
    }
    return { sync };
  })();

  // =========================================================================
  // E1 WORD-BY-WORD SYNCED LYRICS + E2 LANGUAGE STUDY MODE + E3 LRC OFFSET & TAP-TO-SYNC
  // =========================================================================
  const lyricsEngine = (() => {
    const cache = new Map();
    let curUri = "", lines = [], activeIdx = -1, overlayEl = null, wordPopupEl = null;
    let statusText = "", processedKey = "", annotationVersion = 0;

    const HANGUL_LEAD  = ["g","kk","n","d","tt","r","m","b","pp","s","ss","","j","jj","ch","k","t","p","h"];
    const HANGUL_VOWEL = ["a","ae","ya","yae","eo","e","yeo","ye","o","wa","wae","oe","yo","u","wo","we","wi","yu","eu","ui","i"];
    const HANGUL_TAIL  = ["","k","k","k","n","n","n","t","l","k","m","p","l","l","p","l","m","p","p","t","t","ng","t","t","k","t","p","t"];
    const CYR = { а:"a",б:"b",в:"v",г:"g",д:"d",е:"e",ё:"yo",ж:"zh",з:"z",и:"i",й:"y",к:"k",л:"l",м:"m",н:"n",о:"o",п:"p",р:"r",с:"s",т:"t",у:"u",ф:"f",х:"kh",ц:"ts",ч:"ch",ш:"sh",щ:"shch",ъ:"",ы:"y",ь:"",э:"e",ю:"yu",я:"ya" };
    const GRK = { α:"a",β:"v",γ:"g",δ:"d",ε:"e",ζ:"z",η:"i",θ:"th",ι:"i",κ:"k",λ:"l",μ:"m",ν:"n",ξ:"x",ο:"o",π:"p",ρ:"r",σ:"s",ς:"s",τ:"t",υ:"y",φ:"f",χ:"ch",ψ:"ps",ω:"o",ά:"a",έ:"e",ή:"i",ί:"i",ό:"o",ύ:"y",ώ:"o" };
    const KANA_DIGRAPHS = { きゃ:"kya",きゅ:"kyu",きょ:"kyo",しゃ:"sha",しゅ:"shu",しょ:"sho",ちゃ:"cha",ちゅ:"chu",ちょ:"cho",にゃ:"nya",にゅ:"nyu",にょ:"nyo",ひゃ:"hya",ひゅ:"hyu",ひょ:"hyo",みゃ:"mya",みゅ:"myu",みょ:"myo",りゃ:"rya",りゅ:"ryu",りょ:"ryo",ぎゃ:"gya",ぎゅ:"gyu",ぎょ:"gyo",じゃ:"ja",じゅ:"ju",じょ:"jo",びゃ:"bya",びゅ:"byu",びょ:"byo",ぴゃ:"pya",ぴゅ:"pyu",ぴょ:"pyo",キャ:"kya",キュ:"kyu",キョ:"kyo",シャ:"sha",シュ:"shu",ショ:"sho",チャ:"cha",チュ:"chu",チョ:"cho",ニャ:"nya",ニュ:"nyu",ニョ:"nyo",ヒャ:"hya",ヒュ:"hyu",ヒョ:"hyo",ミャ:"mya",ミュ:"myu",ミョ:"myo",リャ:"rya",リュ:"ryu",リョ:"ryo",ギャ:"gya",ギュ:"gyu",ギョ:"gyo",ジャ:"ja",ジュ:"ju",ジョ:"jo",ビャ:"bya",ビュ:"byu",ビョ:"byo",ピャ:"pya",ピュ:"pyu",ピョ:"pyo" };
    const KANA = { あ:"a",い:"i",う:"u",え:"e",お:"o",ぁ:"a",ぃ:"i",ぅ:"u",ぇ:"e",ぉ:"o",か:"ka",き:"ki",く:"ku",け:"ke",こ:"ko",さ:"sa",し:"shi",す:"su",せ:"se",そ:"so",た:"ta",ち:"chi",つ:"tsu",て:"te",と:"to",な:"na",に:"ni",ぬ:"nu",ね:"ne",の:"no",は:"ha",ひ:"hi",ふ:"fu",へ:"he",ほ:"ho",ま:"ma",み:"mi",む:"mu",め:"me",も:"mo",や:"ya",ゆ:"yu",よ:"yo",ら:"ra",り:"ri",る:"ru",れ:"re",ろ:"ro",わ:"wa",を:"o",ん:"n",が:"ga",ぎ:"gi",ぐ:"gu",げ:"ge",ご:"go",ざ:"za",じ:"ji",ず:"zu",ぜ:"ze",ぞ:"zo",だ:"da",ぢ:"ji",づ:"zu",で:"de",ど:"do",ば:"ba",び:"bi",ぶ:"bu",べ:"be",ぼ:"bo",ぱ:"pa",ぴ:"pi",ぷ:"pu",ぺ:"pe",ぽ:"po",ア:"a",イ:"i",ウ:"u",エ:"e",オ:"o",カ:"ka",キ:"ki",ク:"ku",ケ:"ke",コ:"ko",サ:"sa",シ:"shi",ス:"su",セ:"se",ソ:"so",タ:"ta",チ:"chi",ツ:"tsu",テ:"te",ト:"to",ナ:"na",ニ:"ni",ヌ:"nu",ネ:"ne",ノ:"no",ハ:"ha",ヒ:"hi",フ:"fu",ヘ:"he",ホ:"ho",マ:"ma",ミ:"mi",ム:"mu",メ:"me",モ:"mo",ヤ:"ya",ユ:"yu",ヨ:"yo",ラ:"ra",リ:"ri",ル:"ru",レ:"re",ロ:"ro",ワ:"wa",ヲ:"o",ン:"n",ガ:"ga",ギ:"gi",グ:"gu",ゲ:"ge",ゴ:"go",ザ:"za",ジ:"ji",ズ:"zu",ゼ:"ze",ゾ:"zo",ダ:"da",デ:"de",ド:"do",バ:"ba",ビ:"bi",ブ:"bu",ベ:"be",ボ:"bo",パ:"pa",ピ:"pi",プ:"pu",ペ:"pe",ポ:"po",ー:"-" };

    function hasNonLatin(txt) {
      return /[^\x00-\x7F\u00C0-\u024F\u2000-\u206F\u3000-\u303F]/.test(txt || "");
    }

    function offlineRomanize(txt) {
      if (!txt || !hasNonLatin(txt)) return "";
      let out = "";
      for (let i = 0; i < txt.length; i++) {
        const pair = txt.slice(i, i + 2);
        if (KANA_DIGRAPHS[pair]) { out += KANA_DIGRAPHS[pair]; i++; continue; }
        const ch = txt[i], code = ch.charCodeAt(0);
        if (ch === "っ" || ch === "ッ") {
          const nxt = KANA_DIGRAPHS[txt.slice(i + 1, i + 3)] || KANA[txt[i + 1]] || "";
          if (nxt && /^[bcdfghjklmnpqrstvwxyz]/i.test(nxt)) out += nxt.startsWith("ch") ? "t" : nxt[0];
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

    // E1: Supports both standard LRC [mm:ss.xx] AND Enhanced ELRC word timestamps <mm:ss.xx>word
    function parseLrc(lrcText) {
      const out = [];
      for (const raw of String(lrcText || "").split(/\r?\n/)) {
        const m = raw.match(/\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)/);
        if (!m) continue;
        const ms = (parseInt(m[1], 10) * 60 + parseFloat(m[2])) * 1000;
        const body = m[3].trim();
        if (!body) continue;
        const words = [];
        const wRe = /<(\d+):(\d+(?:\.\d+)?)>([^<]+)/g;
        let wm;
        while ((wm = wRe.exec(body)) !== null) {
          const wms = (parseInt(wm[1], 10) * 60 + parseFloat(wm[2])) * 1000;
          const wt = wm[3].trim();
          if (wt) words.push({ ms: wms, text: wt });
        }
        const cleanText = words.length ? words.map((w) => w.text).join(" ") : body.replace(/<\d+:\d+(?:\.\d+)?>/g, "").trim();
        if (cleanText) out.push({ ms, text: cleanText, words, trans: "", rom: offlineRomanize(cleanText) });
      }
      return out.sort((a, b) => a.ms - b.ms);
    }

    function getOffsetMs() { return Number((curUri && local.lrcOffsets?.[curUri]) || 0); }

    function adjustOffsetMs(deltaMs) {
      if (!curUri) return;
      local.lrcOffsets[curUri] = Math.max(-15000, Math.min(15000, getOffsetMs() + deltaMs));
      saveLocalPrefs();
      syncActiveIndex(Spicetify.Player?.getProgress?.() || 0);
      renderOverlay(); fullscreenView.updateLyric(); updateLivePanelIndicators();
      Spicetify.showNotification?.(`Lyric sync offset: ${local.lrcOffsets[curUri] >= 0 ? "+" : ""}${local.lrcOffsets[curUri]} ms`);
    }

    function setCustomLrc(uri, lrcText) {
      if (!uri) return;
      local.customLrcs[uri] = lrcText;
      saveLocalPrefs();
      cache.delete(uri);
      const tr = getCurrentTrack();
      if (tr && tr.uri === uri) loadForTrack(tr, true);
    }

    // E2: Clickable word definition / translation popup + Glossary export
    async function inspectWord(word) {
      const clean = String(word || "").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
      if (!clean) return;
      if (!wordPopupEl || !document.body.contains(wordPopupEl)) {
        wordPopupEl = document.createElement("div");
        wordPopupEl.style.cssText =
          "position:fixed;left:50%;transform:translateX(-50%);bottom:170px;z-index:9999999;max-width:360px;padding:12px 15px;" +
          "border-radius:14px;background:rgba(16,18,26,0.96);border:1px solid rgba(255,255,255,0.18);color:#fff;" +
          "box-shadow:0 18px 44px rgba(0,0,0,0.7);backdrop-filter:blur(16px);font-size:12.5px;";
        document.body.appendChild(wordPopupEl);
      }
      wordPopupEl.style.display = "block";
      wordPopupEl.innerHTML = `<div style="font-weight:750">${escHtml(clean)}</div><div style="opacity:0.65;margin-top:4px">Looking up definition & translation...</div>`;
      let info = { word: clean, translation: "", romanized: offlineRomanize(clean), phonetic: "", partOfSpeech: "", definition: "" };
      try {
        const qs = new URLSearchParams({ word: clean, targetLang: local.lyricsTranslateLang || "en" });
        const r = await fetch(`${SLSK_API}/lyrics/define?${qs.toString()}`);
        if (r.ok) info = { ...info, ...(await r.json()) };
      } catch {
        try {
          const r = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(clean.toLowerCase())}`);
          if (r.ok) {
            const d = await r.json();
            info.phonetic = d?.[0]?.phonetic || "";
            info.partOfSpeech = d?.[0]?.meanings?.[0]?.partOfSpeech || "";
            info.definition = d?.[0]?.meanings?.[0]?.definitions?.[0]?.definition || "";
          }
        } catch {}
      }
      wordPopupEl.innerHTML =
        `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px">` +
        `<div><b style="font-size:14px">${escHtml(info.word)}</b> <span style="opacity:0.6;font-size:11px">${escHtml(info.phonetic || info.romanized || "")}</span></div>` +
        `<button id="ts-wp-x" style="background:none;border:none;color:#fff;cursor:pointer;font-size:13px">✕</button></div>` +
        (info.translation ? `<div style="color:#86efac;margin-top:4px;font-weight:650">→ ${escHtml(info.translation)}</div>` : "") +
        (info.definition ? `<div style="opacity:0.82;margin-top:4px;font-size:11.5px"><i>${escHtml(info.partOfSpeech)}</i> ${escHtml(info.definition)}</div>` : "") +
        `<div style="margin-top:8px;display:flex;gap:6px"><button id="ts-wp-save" class="ts-btn ts-btn-pri">+ Save to Glossary</button></div>`;
      wordPopupEl.querySelector("#ts-wp-x").onclick = () => { wordPopupEl.style.display = "none"; };
      wordPopupEl.querySelector("#ts-wp-save").onclick = () => {
        local.glossary = local.glossary || [];
        if (!local.glossary.some((g) => g.word.toLowerCase() === info.word.toLowerCase())) {
          local.glossary.push({ word: info.word, translation: info.translation, romanized: info.romanized, definition: info.definition, ts: Date.now() });
          saveLocalPrefs();
        }
        Spicetify.showNotification?.(`Saved "${info.word}" to glossary (${local.glossary.length})`);
        wordPopupEl.style.display = "none";
      };
    }

    function exportGlossaryCsv() {
      const g = local.glossary || [];
      if (!g.length) { Spicetify.showNotification?.("Glossary is empty — enable Language Study Mode and click words", true); return; }
      const esc = (s) => `"${String(s || "").replace(/"/g, '""')}"`;
      const csv = "Word,Romanized,Translation,Definition\n" + g.map((x) => `${esc(x.word)},${esc(x.romanized)},${esc(x.translation)},${esc(x.definition)}`).join("\n");
      const blob = new Blob([csv], { type: "text/csv" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "taurus-lyrics-glossary.csv"; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }

    async function batchProcessLines(targetLines, wantRom, wantTr, lang) {
      if (!targetLines.length || (!wantRom && !wantTr)) return;
      if (wantRom) {
        for (const ln of targetLines) { if (!ln.rom && hasNonLatin(ln.text)) ln.rom = offlineRomanize(ln.text); }
      }
      const texts = targetLines.map((l) => l.text);
      const needsServerRom = wantRom && texts.some((t) => hasNonLatin(t));
      if (!wantTr && !needsServerRom) return;

      let doneViaHelper = false;
      try {
        const res = await fetch(`${SLSK_API}/lyrics/process`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lines: texts, romanize: wantRom, translate: wantTr, targetLang: lang }),
        });
        if (res.ok) {
          const d = await res.json();
          if (Array.isArray(d.romanized)) d.romanized.forEach((v, i) => { if (v && targetLines[i]) targetLines[i].rom = v; });
          if (Array.isArray(d.translated)) d.translated.forEach((v, i) => { if (v && targetLines[i]) targetLines[i].trans = v; });
          doneViaHelper = true;
        }
      } catch {}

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
                if (chunk[j] && v && v.toLowerCase() !== chunk[j].text.trim().toLowerCase()) chunk[j].trans = v;
              });
            }
            if (wantRom && rmFull) {
              rmFull.split("§").forEach((val, j) => {
                const v = val.trim();
                if (chunk[j] && v && hasNonLatin(chunk[j].text)) chunk[j].rom = v;
              });
            }
          } catch {}
        }
      }
    }

    async function processAnnotations(force = false) {
      if (!lines.length || (!local.lyricsRomanize && !local.lyricsTranslate)) return;
      const lang = local.lyricsTranslateLang || "en";
      const key = `${curUri}|${local.lyricsRomanize ? 1 : 0}|${local.lyricsTranslate ? 1 : 0}|${lang}`;
      if (!force && processedKey === key) return;
      processedKey = key;
      const uriSnap = curUri;
      await batchProcessLines(lines, local.lyricsRomanize, local.lyricsTranslate, lang);
      if (curUri !== uriSnap) return;
      annotationVersion++;
      renderOverlay(); fullscreenView.updateLyric(); floatingPipBar.updateLyric(); updateLivePanelIndicators();
    }

    async function loadForTrack(tr, force = false) {
      if (!tr || !tr.rawTitle || tr.isEpisode) {
        curUri = ""; lines = []; activeIdx = -1; processedKey = ""; statusText = "No music track playing";
        renderOverlay(); updateLivePanelIndicators(); return;
      }
      if (!force && tr.uri === curUri && lines.length) { await processAnnotations(false); return; }
      const sameUri = (tr.uri === curUri);
      curUri = tr.uri;
      if (!sameUri) { activeIdx = -1; processedKey = ""; }

      if (local.customLrcs?.[curUri]) {
        lines = parseLrc(local.customLrcs[curUri]);
        statusText = `${lines.length} custom synced lines loaded`;
        syncActiveIndex(Spicetify.Player?.getProgress?.() || 0);
        renderOverlay(); fullscreenView.updateLyric();
        await processAnnotations(true);
        return;
      }
      if (cache.has(curUri)) {
        lines = cache.get(curUri);
        statusText = lines.length ? `${lines.length} synced lines loaded` : "No lyrics found on LRCLIB";
        syncActiveIndex(Spicetify.Player?.getProgress?.() || 0);
        renderOverlay(); await processAnnotations(force); return;
      }

      lines = []; statusText = "Fetching lyrics from LRCLIB...";
      renderOverlay(); updateLivePanelIndicators();
      const leadArtist = (tr.artist || "").split(",")[0].trim();
      const cleanTitle = cleanDisplayTitle(tr.rawTitle);
      let found = null;
      try {
        const qs = new URLSearchParams({ track_name: tr.rawTitle, artist_name: leadArtist, duration: String(tr.durationSec || 0) });
        const res = await fetch(`https://lrclib.net/api/get?${qs.toString()}`);
        if (res.ok) found = await res.json();
      } catch {}
      if (!found || (!found.syncedLyrics && !found.plainLyrics)) {
        try {
          const sq = encodeURIComponent(`${leadArtist} ${cleanTitle}`.trim());
          const res = await fetch(`https://lrclib.net/api/search?q=${sq}`);
          if (res.ok) {
            const arr = await res.json();
            if (Array.isArray(arr) && arr.length) found = arr.find((x) => x.syncedLyrics) || arr.find((x) => x.plainLyrics) || null;
          }
        } catch {}
      }
      if (curUri !== tr.uri) return;
      if (found?.syncedLyrics) lines = parseLrc(found.syncedLyrics);
      else if (found?.plainLyrics) {
        lines = found.plainLyrics.split(/\r?\n/).filter(Boolean).map((text, idx) => ({
          ms: idx * 3500, text, words: [], trans: "", rom: offlineRomanize(text),
        }));
      }
      cache.set(curUri, lines);
      statusText = lines.length ? `${lines.length} lines loaded` : "No lyrics found on LRCLIB";
      syncActiveIndex(Spicetify.Player?.getProgress?.() || 0);
      renderOverlay(); fullscreenView.updateLyric();
      await processAnnotations(true);
      updateLivePanelIndicators();
    }

    function syncActiveIndex(posMs) {
      if (!lines.length) { activeIdx = -1; return false; }
      const adjPos = posMs + getOffsetMs() + 180;
      let idx = -1;
      for (let i = 0; i < lines.length; i++) {
        if (adjPos >= lines[i].ms) idx = i; else break;
      }
      if (idx !== activeIdx) { activeIdx = idx; return true; }
      return false;
    }

    // E1: Compute smooth word-by-word highlight HTML for active line (ELRC exact or interpolated)
    function renderLineWordsHtml(ln, lineIdx, posMs) {
      const adj = posMs + getOffsetMs();
      const clickable = Boolean(local.langStudyMode);
      const cls = clickable ? "ts-study-w" : "";
      const isCur = (lineIdx === activeIdx);
      if (ln.words && ln.words.length) {
        return ln.words.map((w) => {
          const lit = isCur && adj >= w.ms;
          return `<span class="${cls}" data-w="${escHtml(w.text)}" style="opacity:${lit ? "1" : "0.52"};transition:opacity 120ms">${escHtml(w.text)}</span>`;
        }).join(" ");
      }
      const tokens = ln.text.split(/(\s+)/);
      if (!isCur) {
        if (!clickable) return escHtml(ln.text);
        return tokens.map((tok) => /\s+/.test(tok) ? tok : `<span class="${cls}" data-w="${escHtml(tok)}">${escHtml(tok)}</span>`).join("");
      }
      const nextMs = lines[lineIdx + 1]?.ms || (ln.ms + 3200);
      const frac = Math.max(0, Math.min(1, (adj - ln.ms) / Math.max(400, nextMs - ln.ms)));
      const nonSpace = tokens.filter((t) => !/^\s+$/.test(t));
      const litWords = Math.ceil(frac * nonSpace.length);
      let wi = 0;
      return tokens.map((tok) => {
        if (/^\s+$/.test(tok)) return tok;
        const lit = wi < litWords;
        wi++;
        return `<span class="${cls}" data-w="${escHtml(tok)}" style="opacity:${lit ? "1" : "0.48"};transition:opacity 140ms">${escHtml(tok)}</span>`;
      }).join("");
    }

    function ensureOverlay() {
      if (overlayEl && document.body.contains(overlayEl)) return overlayEl;
      overlayEl = document.createElement("div");
      overlayEl.id = LYRICS_ID;
      overlayEl.style.cssText =
        "position:fixed;left:50%;transform:translateX(-50%);bottom:102px;max-width:min(680px,84vw);padding:10px 18px;border-radius:16px;" +
        "background:rgba(14,16,22,0.86);backdrop-filter:blur(14px);border:1px solid rgba(255,255,255,0.14);color:#fff;text-align:center;z-index:9998;" +
        "box-shadow:0 12px 34px rgba(0,0,0,0.48);display:none;cursor:pointer;";
      overlayEl.title = "Click to hide floating lyrics (or click a word in Language Study Mode)";
      overlayEl.addEventListener("click", (e) => {
        const wSpan = e.target?.closest?.(".ts-study-w");
        if (wSpan && local.langStudyMode) { e.stopPropagation(); inspectWord(wSpan.dataset.w || wSpan.textContent); return; }
        local.lyricsEnabled = false; saveLocalPrefs(); renderOverlay(); safeRenderPanel();
      });
      document.body.appendChild(overlayEl);
      return overlayEl;
    }

    function onProgress(posMs) {
      if (!lines.length) return;
      const changed = syncActiveIndex(posMs);
      if (changed || (local.lyricsEnabled && activeIdx >= 0)) renderOverlay();
      if (changed) {
        fullscreenView.updateLyric();
        floatingPipBar.updateLyric();
        updateLivePanelIndicators();
      } else if (fullscreenView.isOpen() && activeIdx >= 0) {
        fullscreenView.updateWordHighlight(posMs);
      }
    }

    function renderOverlay() {
      if (!local.lyricsEnabled || fullscreenView.isOpen()) {
        if (overlayEl) overlayEl.style.display = "none";
        return;
      }
      ensureOverlay();
      if (!lines.length || activeIdx < 0) { overlayEl.style.display = "none"; return; }
      const cur = lines[activeIdx];
      const next = lines[activeIdx + 1]?.text || "";
      const posMs = Spicetify.Player?.getProgress?.() || 0;
      let html = `<div style="font-size:16px;font-weight:750;line-height:1.3">${renderLineWordsHtml(cur, activeIdx, posMs)}</div>`;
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
      if (local.lyricsTranslate && cur.trans) h += `<div style="color:#86efac;font-size:11.5px;margin-top:2px">${escHtml(cur.trans)}</div>`;
      return h;
    }

    return {
      loadForTrack, processAnnotations, onProgress, renderOverlay, renderPreviewHtml, parseLrc,
      renderLineWordsHtml, inspectWord, exportGlossaryCsv, getOffsetMs, adjustOffsetMs, setCustomLrc,
      getAnnotationVersion: () => annotationVersion,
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
  // E4: TRACK DOSSIER (Samples, Credits, Releases & Wikipedia via Python Helper / MusicBrainz)
  // =========================================================================
  async function fetchTrackDossierData(tr) {
    if (!tr || !tr.rawTitle) return { ok: false, summary: "No track currently playing." };
    if (state.slsk.available) {
      try {
        const qs = new URLSearchParams({ artist: tr.artist || "", title: tr.rawTitle || "" });
        const r = await fetch(`${SLSK_API}/track/dossier?${qs.toString()}`);
        if (r.ok) return await r.json();
      } catch {}
    }
    try {
      const q = encodeURIComponent(`recording:"${tr.rawTitle}" AND artist:"${(tr.artist || "").split(",")[0]}"`);
      const res = await fetch(`https://musicbrainz.org/ws/2/recording/?query=${q}&fmt=json&limit=1`, { headers: { Accept: "application/json" } });
      if (res.ok) {
        const d = await res.json();
        const rec = d?.recordings?.[0];
        if (rec) {
          return {
            ok: true, artist: tr.artist, title: rec.title, releaseDate: rec["first-release-date"] || "",
            tags: (rec.tags || []).slice(0, 5).map((t) => t.name), credits: [], summary: "",
            links: {
              whoSampled: "https://www.whosampled.com/search/?q=" + encodeURIComponent(`${tr.artist} ${tr.rawTitle}`),
              genius: "https://genius.com/search?q=" + encodeURIComponent(`${tr.artist} ${tr.rawTitle}`),
            },
          };
        }
      }
    } catch {}
    return { ok: false, summary: "Could not query track dossier." };
  }

  // =========================================================================
  // APPLE SPLIT-SCREEN + B6 INTERACTIVE VINTAGE DECK FULLSCREEN (Vinyl / CD / Cassette)
  // =========================================================================
  const fullscreenView = (() => {
    let el = null, open = false, timer = null, progTimer = null, idleTimer = null;
    let lastBgSrc = "", lastCovSrc = "", renderedLinesSig = "", lastScrolledIdx = -999;
    let styleInjected = false, fsListenerBound = false;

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
        @keyframes tfsSpin { from { transform:rotate(0deg); } to { transform:rotate(360deg); } }
        #${FULLSCREEN_ID} {
          position:fixed; inset:0; z-index:999998; display:none; align-items:center; justify-content:center;
          overflow:hidden; background:#080c16; color:#fff; user-select:none;
          font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","Segoe UI",sans-serif;
        }
        #${FULLSCREEN_ID} .tfs-bg { position:absolute; inset:0; z-index:0; overflow:hidden; pointer-events:none; }
        #${FULLSCREEN_ID} .tfs-bg video, #${FULLSCREEN_ID} .tfs-bg img {
          position:absolute; inset:0; width:100%; height:100%; object-fit:cover; transform:scale(1.24);
          filter:blur(58px) saturate(195%) brightness(0.46);
        }
        #${FULLSCREEN_ID} .tfs-bg video { opacity:0; transition:opacity 450ms ease; }
        #${FULLSCREEN_ID} .tfs-bg video.ready { opacity:1; }
        #${FULLSCREEN_ID} .tfs-bg-wash { position:absolute; inset:0; background:radial-gradient(ellipse at 28% 42%, rgba(255,255,255,0.06), rgba(5,10,22,0.52) 78%); }
        #${FULLSCREEN_ID} .tfs-topbar {
          position:absolute; top:22px; right:26px; z-index:6; display:flex; align-items:center; gap:8px;
          transition:opacity 320ms ease;
        }
        #${FULLSCREEN_ID} .tfs-mode-btn {
          padding:6px 12px; border-radius:999px; border:1px solid rgba(255,255,255,0.16);
          background:rgba(255,255,255,0.10); backdrop-filter:blur(12px); color:rgba(255,255,255,0.82);
          font-size:11.5px; font-weight:650; cursor:pointer;
        }
        #${FULLSCREEN_ID} .tfs-mode-btn.active { background:#fff; color:#000; border-color:#fff; }
        #${FULLSCREEN_ID} .tfs-close {
          width:36px; height:36px; border-radius:50%; display:flex; align-items:center; justify-content:center;
          background:rgba(255,255,255,0.12); backdrop-filter:blur(14px); border:1px solid rgba(255,255,255,0.16);
          color:rgba(255,255,255,0.88); cursor:pointer;
        }
        #${FULLSCREEN_ID}.tfs-idle .tfs-topbar { opacity:0; pointer-events:none; }
        #${FULLSCREEN_ID}.tfs-idle .tfs-ctrls { opacity:0.22; }
        #${FULLSCREEN_ID} .tfs-grid {
          position:relative; z-index:2; width:min(1440px, 90vw); height:100vh;
          display:grid; grid-template-columns:minmax(320px, 44%) minmax(0, 1fr);
          align-items:center; gap:clamp(36px, 5.5vw, 96px); padding:0 clamp(18px, 3vw, 48px);
        }
        #${FULLSCREEN_ID}.no-lyrics .tfs-grid { grid-template-columns:1fr; justify-items:center; }
        #${FULLSCREEN_ID}.no-lyrics .tfs-right { display:none; }
        #${FULLSCREEN_ID} .tfs-left { display:flex; flex-direction:column; align-items:center; width:100%; max-width:min(460px, 40vw, 56vh); margin:0 auto; }
        #${FULLSCREEN_ID}.no-lyrics .tfs-left { max-width:min(520px, 56vh); }
        #${FULLSCREEN_ID} .tfs-art {
          position:relative; width:100%; aspect-ratio:1/1; border-radius:14px; overflow:hidden;
          box-shadow:0 32px 84px rgba(0,0,0,0.56); border:1px solid rgba(255,255,255,0.10); background:rgba(255,255,255,0.04);
          transition:border-radius 360ms ease, transform 360ms ease;
        }
        #${FULLSCREEN_ID} .tfs-art img, #${FULLSCREEN_ID} .tfs-art video { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; display:block; }
        #${FULLSCREEN_ID} .tfs-art video { opacity:0; transition:opacity 360ms ease; }
        /* B6: Interactive Vintage Deck Modes (Vinyl / CD / Cassette) */
        #${FULLSCREEN_ID}.mode-vinyl .tfs-art {
          border-radius:50%; background:radial-gradient(circle, #111 0%, #111 32%, #1a1a1f 34%, #0c0c10 48%, #1a1a1f 52%, #0a0a0d 72%, #1d1d22 76%, #09090b 100%);
          padding:24%; box-shadow:0 32px 90px rgba(0,0,0,0.75), inset 0 0 0 8px rgba(255,255,255,0.05);
          animation:tfsSpin 9s linear infinite; animation-play-state:paused;
        }
        #${FULLSCREEN_ID}.mode-vinyl.is-playing .tfs-art { animation-play-state:running; }
        #${FULLSCREEN_ID}.mode-vinyl .tfs-art img, #${FULLSCREEN_ID}.mode-vinyl .tfs-art video {
          inset:26%; width:48%; height:48%; border-radius:50%; box-shadow:0 0 0 6px #09090b;
        }
        #${FULLSCREEN_ID}.mode-vinyl .tfs-art::after {
          content:""; position:absolute; left:50%; top:50%; width:14px; height:14px; transform:translate(-50%,-50%);
          border-radius:50%; background:#0c0e14; border:2px solid rgba(255,255,255,0.35); z-index:4;
        }
        #${FULLSCREEN_ID}.mode-cd .tfs-art {
          border-radius:50%; box-shadow:0 28px 80px rgba(0,0,0,0.65), inset 0 0 40px rgba(255,255,255,0.22);
          animation:tfsSpin 5.5s linear infinite; animation-play-state:paused;
        }
        #${FULLSCREEN_ID}.mode-cd.is-playing .tfs-art { animation-play-state:running; }
        #${FULLSCREEN_ID}.mode-cd .tfs-art::after {
          content:""; position:absolute; left:50%; top:50%; width:22%; height:22%; transform:translate(-50%,-50%);
          border-radius:50%; background:radial-gradient(circle,#090b10 46%, rgba(255,255,255,0.38) 48%, rgba(200,230,255,0.18) 100%); z-index:4;
        }
        #${FULLSCREEN_ID}.mode-cassette .tfs-art {
          aspect-ratio:16/10; border-radius:18px; border:3px solid rgba(255,255,255,0.22);
          box-shadow:0 24px 72px rgba(0,0,0,0.7), inset 0 0 0 12px rgba(15,17,24,0.85);
        }
        #${FULLSCREEN_ID}.mode-cassette .tfs-cassette-reels { display:flex; }
        #${FULLSCREEN_ID} .tfs-cassette-reels {
          display:none; position:absolute; inset:0; z-index:4; align-items:center; justify-content:space-evenly;
          background:linear-gradient(180deg, rgba(14,16,22,0.52), rgba(10,12,18,0.68));
        }
        #${FULLSCREEN_ID} .tfs-reel {
          width:64px; height:64px; border-radius:50%; border:6px dashed rgba(255,255,255,0.75);
          background:rgba(0,0,0,0.55); animation:tfsSpin 2.6s linear infinite; animation-play-state:paused;
        }
        #${FULLSCREEN_ID}.mode-cassette.is-playing .tfs-reel { animation-play-state:running; }
        #${FULLSCREEN_ID} .tfs-timeline { width:100%; margin-top:26px; }
        #${FULLSCREEN_ID} .tfs-times { display:flex; justify-content:space-between; font-size:12px; font-weight:500; color:rgba(255,255,255,0.62); font-variant-numeric:tabular-nums; margin-bottom:7px; }
        #${FULLSCREEN_ID} .tfs-bar-hit { padding:6px 0; cursor:pointer; }
        #${FULLSCREEN_ID} .tfs-bar { width:100%; height:4px; border-radius:99px; background:rgba(255,255,255,0.22); overflow:hidden; transition:height 140ms ease; }
        #${FULLSCREEN_ID} .tfs-bar-hit:hover .tfs-bar { height:6px; }
        #${FULLSCREEN_ID} .tfs-bar-fill { height:100%; width:0%; border-radius:99px; background:#ffffff; transition:width 240ms linear; }
        #${FULLSCREEN_ID} .tfs-meta { text-align:center; margin-top:10px; width:100%; }
        #${FULLSCREEN_ID} .tfs-title-line { display:flex; align-items:center; justify-content:center; gap:8px; }
        #${FULLSCREEN_ID} .tfs-title { font-size:19px; font-weight:750; letter-spacing:-0.015em; color:#ffffff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:100%; }
        #${FULLSCREEN_ID} .tfs-sub { font-size:15px; font-weight:500; color:rgba(255,255,255,0.66); margin-top:3px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
        #${FULLSCREEN_ID} .tfs-ctrls { display:flex; align-items:center; justify-content:center; gap:20px; margin-top:18px; transition:opacity 320ms ease; }
        #${FULLSCREEN_ID} .tfs-ctl { width:38px; height:38px; border-radius:50%; border:none; background:transparent; color:rgba(255,255,255,0.82); cursor:pointer; display:flex; align-items:center; justify-content:center; transition:all 150ms ease; }
        #${FULLSCREEN_ID} .tfs-ctl:hover { background:rgba(255,255,255,0.14); color:#fff; transform:scale(1.08); }
        #${FULLSCREEN_ID} .tfs-ctl-play { width:46px; height:46px; background:rgba(255,255,255,0.14); backdrop-filter:blur(10px); color:#fff; border:1px solid rgba(255,255,255,0.16); }
        #${FULLSCREEN_ID} .tfs-right {
          position:relative; height:78vh; overflow-y:auto; scrollbar-width:none; padding:26vh 6px 38vh 0;
          -webkit-mask-image:linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.92) 15%, rgba(0,0,0,1) 74%, transparent 100%);
          mask-image:linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.92) 15%, rgba(0,0,0,1) 74%, transparent 100%);
        }
        #${FULLSCREEN_ID} .tfs-right::-webkit-scrollbar { display:none; }
        #${FULLSCREEN_ID} .tfs-line { padding:11px 0; cursor:pointer; transform-origin:left center; transition:opacity 380ms cubic-bezier(0.22,1,0.36,1), transform 380ms cubic-bezier(0.22,1,0.36,1), color 380ms ease, filter 380ms ease; }
        #${FULLSCREEN_ID} .tfs-line-main { font-size:clamp(26px, 2.95vw, 42px); font-weight:800; line-height:1.18; letter-spacing:-0.02em; color:rgba(255,255,255,0.28); }
        #${FULLSCREEN_ID} .tfs-line.past .tfs-line-main { color:rgba(255,255,255,0.18); }
        #${FULLSCREEN_ID} .tfs-line.far .tfs-line-main { filter:blur(0.7px); }
        #${FULLSCREEN_ID} .tfs-line:hover .tfs-line-main { color:rgba(255,255,255,0.68); filter:none; }
        #${FULLSCREEN_ID} .tfs-line.active { transform:scale(1.02); }
        #${FULLSCREEN_ID} .tfs-line.active .tfs-line-main { color:#ffffff; filter:none; text-shadow:0 2px 28px rgba(255,255,255,0.18); }
        #${FULLSCREEN_ID} .tfs-line-rom { font-size:clamp(15px, 1.35vw, 20px); font-weight:600; color:rgba(186,230,253,0.42); margin-top:4px; }
        #${FULLSCREEN_ID} .tfs-line.active .tfs-line-rom { color:#bae6fd; }
        #${FULLSCREEN_ID} .tfs-line-tr { font-size:clamp(14px, 1.25vw, 18px); font-weight:500; color:rgba(187,247,208,0.40); margin-top:3px; }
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

    function applyDeckModeClass() {
      if (!el) return;
      const m = local.fullscreenMode || "apple";
      el.classList.remove("mode-apple", "mode-vinyl", "mode-cd", "mode-cassette");
      el.classList.add("mode-" + m);
      el.querySelectorAll(".tfs-mode-btn").forEach((b) => b.classList.toggle("active", b.dataset.mode === m));
    }

    function build() {
      if (el) return el;
      ensureFsStyles();
      el = document.createElement("div");
      el.id = FULLSCREEN_ID;
      el.innerHTML = `
        <div class="tfs-bg">
          <img id="tfs-bg-img" src=""/>
          <video id="tfs-bg-vid" autoplay loop muted playsinline></video>
          <div id="tfs-bg-wash" class="tfs-bg-wash"></div>
        </div>
        <div class="tfs-topbar">
          <button class="tfs-mode-btn" data-mode="apple">Apple</button>
          <button class="tfs-mode-btn" data-mode="vinyl">Vinyl</button>
          <button class="tfs-mode-btn" data-mode="cd">CD</button>
          <button class="tfs-mode-btn" data-mode="cassette">Cassette</button>
          <button id="tfs-close" class="tfs-close" title="Close (ESC)">${SVG_CLOSE}</button>
        </div>
        <div class="tfs-grid">
          <div class="tfs-left">
            <div class="tfs-art">
              <img id="tfs-cover" src=""/>
              <video id="tfs-cover-vid" autoplay loop muted playsinline></video>
              <div class="tfs-cassette-reels"><div class="tfs-reel"></div><div class="tfs-reel"></div></div>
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
      el.querySelectorAll(".tfs-mode-btn").forEach((b) => {
        b.addEventListener("click", () => { local.fullscreenMode = b.dataset.mode; saveLocalPrefs(); applyDeckModeClass(); });
      });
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
      if (!fsListenerBound) {
        fsListenerBound = true;
        // Sync ESC native fullscreen exit so overlay closes cleanly in one keypress!
        document.addEventListener("fullscreenchange", () => {
          if (open && !document.fullscreenElement) setOpen(false);
        });
      }
      applyDeckModeClass();
      return el;
    }

    function updateTimeline() {
      if (!open || !el) return;
      const pos = Spicetify.Player?.getProgress?.() || 0;
      const dur = Spicetify.Player?.getDuration?.() || 0;
      const playing = Boolean(Spicetify.Player?.isPlaying?.());
      el.classList.toggle("is-playing", playing);
      el.querySelector("#tfs-elapsed").textContent = fmtTime(pos);
      el.querySelector("#tfs-remain").textContent = dur > 0 ? `-${fmtTime(Math.max(0, dur - pos))}` : "-0:00";
      const pct = dur > 0 ? Math.max(0, Math.min(100, (pos / dur) * 100)) : 0;
      el.querySelector("#tfs-bar-fill").style.width = `${pct.toFixed(2)}%`;
      el.querySelector("#tfs-play").innerHTML = playing ? SVG_PAUSE : SVG_PLAY;
    }

    async function refresh() {
      if (!open || !el) return;
      applyDeckModeClass();
      const tr = getCurrentTrack();
      const mot = coverEngine.getMotion();
      if (tr) {
        el.querySelector("#tfs-title").textContent = tr.title || "Spotify";
        const subText = tr.album && tr.album.toLowerCase() !== tr.title.toLowerCase() ? `${tr.artist} — ${tr.album}` : (tr.artist || "");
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

        const covVid = el.querySelector("#tfs-cover-vid");
        const wantCovVid = local.animatedArtwork && !coverEngine.isGamingPaused() ? (mot.squareMp4 || mot.tallMp4) : "";
        if (wantCovVid) {
          if (lastCovSrc !== wantCovVid) {
            lastCovSrc = wantCovVid; covVid.style.opacity = "0"; covVid.src = wantCovVid;
            covVid.onloadeddata = () => { covVid.style.opacity = "1"; };
            covVid.onplaying = () => { covVid.style.opacity = "1"; };
            covVid.play().catch(() => {});
          } else if (covVid.paused) covVid.play().catch(() => {});
        } else if (lastCovSrc) {
          lastCovSrc = ""; covVid.pause(); covVid.removeAttribute("src"); covVid.load(); covVid.style.opacity = "0";
        }

        // Crossfade bgVid over bgImg on playing (eliminates black flash while WebM streams!)
        const bgVid = el.querySelector("#tfs-bg-vid");
        const wantBgVid = local.animatedWallpaper && !coverEngine.isGamingPaused() ? (mot.tallMp4 || mot.squareMp4) : "";
        if (wantBgVid) {
          if (lastBgSrc !== wantBgVid) {
            lastBgSrc = wantBgVid; bgVid.classList.remove("ready"); bgVid.src = wantBgVid;
            bgVid.onplaying = () => bgVid.classList.add("ready");
            bgVid.onloadeddata = () => bgVid.classList.add("ready");
            bgVid.play().catch(() => {});
          } else if (bgVid.paused) bgVid.play().catch(() => {});
        } else if (lastBgSrc) {
          lastBgSrc = ""; bgVid.classList.remove("ready"); bgVid.pause(); bgVid.removeAttribute("src"); bgVid.load();
        }
      }
      updateTimeline();
      updateLyric();
    }

    function updateWordHighlight(posMs) {
      if (!open || !el) return;
      const all = lyricsEngine.getLines();
      const idx = lyricsEngine.getActiveIdx();
      if (idx < 0 || !all[idx]) return;
      const node = el.querySelector(`#tfs-lyrics-col .tfs-line[data-i="${idx}"] .tfs-line-main`);
      if (node) node.innerHTML = lyricsEngine.renderLineWordsHtml(all[idx], idx, posMs);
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

      const sig = `${all.length}|${all[0]?.text || ""}|${local.lyricsRomanize ? 1 : 0}|${local.lyricsTranslate ? 1 : 0}|${local.langStudyMode ? 1 : 0}|${lyricsEngine.getAnnotationVersion()}`;
      if (sig !== renderedLinesSig) {
        renderedLinesSig = sig; lastScrolledIdx = -999;
        const posMs = Spicetify.Player?.getProgress?.() || 0;
        col.innerHTML = all.map((ln, i) => {
          const romHtml = (local.lyricsRomanize && ln.rom) ? `<div class="tfs-line-rom">${escHtml(ln.rom)}</div>` : "";
          const trHtml = (local.lyricsTranslate && ln.trans) ? `<div class="tfs-line-tr">${escHtml(ln.trans)}</div>` : "";
          return `<div class="tfs-line" data-i="${i}" data-ms="${Math.round(ln.ms)}"><div class="tfs-line-main">${lyricsEngine.renderLineWordsHtml(ln, i, posMs)}</div>${romHtml}${trHtml}</div>`;
        }).join("");
        col.querySelectorAll(".tfs-line").forEach((node) => {
          node.addEventListener("click", (e) => {
            const w = e.target?.closest?.(".ts-study-w");
            if (w && local.langStudyMode) { e.stopPropagation(); lyricsEngine.inspectWord(w.dataset.w || w.textContent); return; }
            Spicetify.Player?.seek?.(Number(node.dataset.ms || 0));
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
      updateWordHighlight(Spicetify.Player?.getProgress?.() || 0);

      if (effIdx !== lastScrolledIdx && nodes[effIdx]) {
        lastScrolledIdx = effIdx;
        const scrollTop = Math.max(0, nodes[effIdx].offsetTop - col.clientHeight * 0.30);
        col.scrollTo({ top: scrollTop, behavior: "smooth" });
      }
    }

    function setOpen(next) {
      build();
      open = next;
      el.style.display = open ? "flex" : "none";
      lyricsEngine.renderOverlay();
      if (open) {
        renderedLinesSig = ""; lastScrolledIdx = -999; bumpIdle();
        lyricsEngine.loadForTrack(getCurrentTrack(), false);
        refresh();
        if (!timer) timer = setInterval(refresh, 1600);
        if (!progTimer) progTimer = setInterval(updateTimeline, 250);
        try { document.documentElement.requestFullscreen?.(); } catch {}
      } else {
        if (timer) { clearInterval(timer); timer = null; }
        if (progTimer) { clearInterval(progTimer); progTimer = null; }
        if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
        lastBgSrc = ""; lastCovSrc = "";
        el.querySelectorAll("video").forEach((v) => { try { v.pause(); v.removeAttribute("src"); v.load(); } catch {} });
        try { if (document.fullscreenElement) document.exitFullscreen?.(); } catch {}
      }
    }

    return { setOpen, refresh, updateLyric, updateWordHighlight, isOpen: () => open };
  })();

  // =========================================================================
  // ANIMATED FLOATING MINI-BAR + B5 LIVE MINI-VISUALIZER (Leak-Free AbortController)
  // =========================================================================
  const floatingPipBar = (() => {
    let pipWin = null, fallbackEl = null, fallbackShadow = null, dragAC = null;
    let tickTimer = null, lastVidUrl = "", lastBgUrl = "";

    const PIP_CSS = `
      * { box-sizing:border-box; margin:0; padding:0; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; user-select:none; }
      body { background:#0c0e14; color:#fff; overflow:hidden; width:100vw; height:100vh; }
      .wrap { position:relative; width:100%; height:100%; display:flex; align-items:center; gap:12px; padding:10px 14px 18px; overflow:hidden; }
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
      .lyric { font-size:11px; color:#93c5fd; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-height:14px; margin-top:1px; }
      .viz-cv { width:100%; height:12px; margin-top:2px; opacity:0.88; }
      .ctrls { position:relative; z-index:2; display:flex; align-items:center; gap:6px; flex-shrink:0; }
      .btn { width:30px; height:30px; border-radius:50%; border:1px solid rgba(255,255,255,0.14); background:rgba(255,255,255,0.10); color:#fff; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:12px; transition:all 120ms; }
      .btn:hover { background:rgba(255,255,255,0.22); transform:scale(1.06); }
      .btn-play { width:34px; height:34px; background:#1ed760; color:#04120a; border-color:transparent; font-weight:800; }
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
          <div class="bg-layer"><img id="tp-bg-img" src=""/><video id="tp-bg-vid" autoplay loop muted playsinline style="display:none"></video><div class="bg-tint"></div></div>
          <div class="art"><img id="tp-cov-img" src=""/><video id="tp-cov-vid" autoplay loop muted playsinline></video></div>
          <div class="info">
            <div class="title-row"><span id="tp-title" class="title">Spotify</span><span id="tp-ll" class="pill">LOSSLESS</span></div>
            <div id="tp-artist" class="artist"></div>
            <div id="tp-lyric" class="lyric"></div>
            <canvas id="tp-viz" class="viz-cv" width="160" height="12"></canvas>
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

    // B5: Draw 16-bar live spectrum inside Floating PiP Bar
    function drawPipSpectrum(bands) {
      const root = getRootDoc();
      if (!root) return;
      const cv = root.querySelector("#tp-viz");
      if (!cv) return;
      const cx = cv.getContext("2d");
      if (!cx) return;
      cx.clearRect(0, 0, cv.width, cv.height);
      cx.fillStyle = "rgba(30,215,96,0.85)";
      const n = 16, bw = cv.width / n;
      for (let i = 0; i < n; i++) {
        const v = Number.isFinite(bands[i * 2]) ? Math.max(0, Math.min(1, bands[i * 2])) : 0;
        const h = Math.max(1.5, v * cv.height);
        cx.fillRect(i * bw + 1, cv.height - h, Math.max(2, bw - 2.5), h);
      }
    }

    function refresh() {
      const root = getRootDoc();
      if (!root) return;
      const tr = getCurrentTrack();
      const mot = coverEngine.getMotion();
      if (tr) {
        const tEl = root.querySelector("#tp-title"), aEl = root.querySelector("#tp-artist");
        const pBtn = root.querySelector("#tp-play"), prEl = root.querySelector("#tp-prog"), llEl = root.querySelector("#tp-ll");
        if (tEl) tEl.textContent = tr.title || "Spotify";
        if (aEl) aEl.textContent = tr.artist || "";
        if (pBtn) pBtn.innerHTML = tr.isPlaying
          ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/></svg>'
          : '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M7.5 4.8l12.2 7.2-12.2 7.2V4.8z"/></svg>';
        if (prEl && tr.durationMs > 0) prEl.style.width = `${Math.max(0, Math.min(100, (tr.positionMs / tr.durationMs) * 100)).toFixed(1)}%`;
        if (llEl) llEl.style.display = state.lossless.active ? "inline-block" : "none";

        const covUrl = mot.hdCover || tr.cover || "";
        const covImg = root.querySelector("#tp-cov-img"), bgImg = root.querySelector("#tp-bg-img");
        if (covUrl) {
          if (covImg && covImg.src !== covUrl) covImg.src = covUrl;
          if (bgImg && bgImg.src !== covUrl) bgImg.src = covUrl;
        }
        const wantVid = local.animatedArtwork && !coverEngine.isGamingPaused() ? (mot.squareMp4 || mot.tallMp4) : "";
        const covVid = root.querySelector("#tp-cov-vid");
        if (covVid) {
          if (wantVid) {
            if (lastVidUrl !== wantVid || covVid.getAttribute("src") !== wantVid) {
              lastVidUrl = wantVid; covVid.classList.remove("ready"); covVid.src = wantVid;
              covVid.onloadeddata = () => covVid.classList.add("ready");
              covVid.onplaying = () => covVid.classList.add("ready");
              covVid.play().catch(() => {});
            }
          } else {
            lastVidUrl = ""; covVid.classList.remove("ready");
            if (covVid.getAttribute("src")) { covVid.pause(); covVid.removeAttribute("src"); covVid.load(); }
          }
        }
        const wantBg = local.animatedWallpaper && !coverEngine.isGamingPaused() ? (mot.tallMp4 || mot.squareMp4) : "";
        const bgVid = root.querySelector("#tp-bg-vid");
        if (bgVid) {
          if (wantBg) {
            if (lastBgUrl !== wantBg || bgVid.getAttribute("src") !== wantBg) {
              lastBgUrl = wantBg; bgVid.src = wantBg; bgVid.style.display = "block";
              if (bgImg) bgImg.style.display = "none";
              bgVid.play().catch(() => {});
            }
          } else {
            lastBgUrl = ""; bgVid.style.display = "none";
            if (bgImg) bgImg.style.display = "block";
            if (bgVid.getAttribute("src")) { bgVid.pause(); bgVid.removeAttribute("src"); bgVid.load(); }
          }
        }
      }
      updateLyric();
    }

    function startTimer() { if (!tickTimer) tickTimer = setInterval(refresh, 500); }
    function stopTimer() { if (tickTimer) { clearInterval(tickTimer); tickTimer = null; } }

    function close() {
      stopTimer();
      lastVidUrl = ""; lastBgUrl = "";
      if (dragAC) { dragAC.abort(); dragAC = null; }
      const root = getRootDoc();
      if (root) root.querySelectorAll("video").forEach((v) => { try { v.pause(); v.removeAttribute("src"); v.load(); } catch {} });
      if (pipWin && !pipWin.closed) { try { pipWin.close(); } catch {} }
      pipWin = null;
      if (fallbackEl) { fallbackEl.remove(); fallbackEl = null; fallbackShadow = null; }
      visualizer.sync();
    }

    async function open() {
      close();
      if (window.documentPictureInPicture?.requestWindow) {
        try {
          pipWin = await window.documentPictureInPicture.requestWindow({ width: 444, height: 118 });
          pipWin.document.title = "Taurus Animated Mini-Bar";
          const st = pipWin.document.createElement("style"); st.textContent = PIP_CSS;
          pipWin.document.head.appendChild(st);
          pipWin.document.body.innerHTML = buildInnerHtml();
          bindTransport(pipWin.document);
          pipWin.addEventListener("pagehide", () => { pipWin = null; stopTimer(); visualizer.sync(); safeRenderPanel(); });
          refresh(); startTimer(); visualizer.sync(); safeRenderPanel();
          return;
        } catch {}
      }

      fallbackEl = document.createElement("div");
      fallbackEl.id = "taurus-floating-bar";
      fallbackEl.style.cssText =
        "position:fixed;right:22px;top:72px;width:438px;height:116px;border-radius:18px;overflow:hidden;z-index:999990;" +
        "box-shadow:0 18px 48px rgba(0,0,0,0.65);border:1px solid rgba(255,255,255,0.16);cursor:grab;";
      const shadow = fallbackEl.attachShadow({ mode: "open" });
      fallbackShadow = shadow;
      shadow.innerHTML = `<style>${PIP_CSS} .close-x{position:absolute;top:5px;right:8px;z-index:5;background:none;border:none;color:rgba(255,255,255,0.55);cursor:pointer;font-size:12px}</style>` +
        `<button class="close-x" id="tp-x">✕</button>` + buildInnerHtml();
      document.body.appendChild(fallbackEl);
      shadow.querySelector("#tp-x")?.addEventListener("click", () => { close(); safeRenderPanel(); });
      bindTransport(shadow);

      // AbortController prevents leaking global window listeners on repeated open/close cycles.
      dragAC = new AbortController();
      let dx = 0, dy = 0, moving = false;
      fallbackEl.addEventListener("pointerdown", (e) => {
        if (e.composedPath().some((n) => n?.tagName === "BUTTON")) return;
        moving = true;
        const r = fallbackEl.getBoundingClientRect();
        dx = e.clientX - r.left; dy = e.clientY - r.top;
        fallbackEl.style.right = "auto";
        fallbackEl.style.left = r.left + "px"; fallbackEl.style.top = r.top + "px";
      }, { signal: dragAC.signal });
      window.addEventListener("pointermove", (e) => {
        if (!moving || !fallbackEl) return;
        fallbackEl.style.left = Math.max(8, Math.min(window.innerWidth - 446, e.clientX - dx)) + "px";
        fallbackEl.style.top = Math.max(8, Math.min(window.innerHeight - 124, e.clientY - dy)) + "px";
      }, { signal: dragAC.signal });
      window.addEventListener("pointerup", () => { moving = false; }, { signal: dragAC.signal });
      window.addEventListener("pointercancel", () => { moving = false; }, { signal: dragAC.signal });

      refresh(); startTimer(); visualizer.sync(); safeRenderPanel();
    }

    return { open, close, refresh, updateLyric, drawPipSpectrum, isOpen: () => Boolean((pipWin && !pipWin.closed) || fallbackEl) };
  })();

  // =========================================================================
  // B1/B3/B4/B5: 60 FPS VISUALIZER (FFT, Mirror, Scope, VU, Stereo Vectorscope, Waterfall Spectrogram)
  // =========================================================================
  const visualizer = (() => {
    let canvas = null, ctx = null, pollTimer = null, rafId = 0, inFlight = false;
    let cachedAccent = "#1ed760", wasIdleCleared = false, lastFrameTs = 0, lastMeterUiTs = 0, lastRgbPushTs = 0;
    let barGrad = null, scopeGrad = null, vuGrad = null;
    const targetBands = new Float32Array(32), smooth = new Float32Array(32), peaks = new Float32Array(32);
    let latestWave = [], latestWaveL = [], latestWaveR = [];
    let smoothVuL = 0, smoothVuR = 0, peakVuL = 0, peakVuR = 0;
    const wfHistory = []; // B4 Waterfall Spectrogram circular buffer (up to 64 rows)

    function refreshAccent() {
      const v = getComputedStyle(document.documentElement).getPropertyValue("--spice-button").trim();
      if (v && v !== cachedAccent) { cachedAccent = v; barGrad = null; }
    }

    function ensureCanvas() {
      if (canvas && document.body.contains(canvas)) return canvas;
      canvas = document.createElement("canvas");
      canvas.id = VIZ_ID;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(480 * dpr); canvas.height = Math.round(40 * dpr);
      canvas.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:0;width:min(480px,44vw);height:40px;pointer-events:none;z-index:9999;opacity:0.94;will-change:transform;contain:strict;";
      document.body.appendChild(canvas);
      ctx = canvas.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      refreshAccent();
      barGrad = null; scopeGrad = null; vuGrad = null;
      return canvas;
    }

    function needSpectrumPolling() {
      if (!state.connected || coverEngine.isGamingPaused()) return false;
      return Boolean(
        local.visualizer || local.webglMesh || floatingPipBar.isOpen() ||
        (typeof librarySocial?.isTheaterOpen === "function" && librarySocial.isTheaterOpen()) ||
        (isOpen && (activeTab === "dj" || activeTab === "lyrics" || activeTab === "reverb")) ||
        state.config.trimSilenceEnabled ||
        (local.rgb?.enabled && local.rgb?.mode === "beat")
      );
    }

    async function pollSpectrum() {
      if (!state.connected) return;
      if (document.hidden || !window.Spicetify?.Player?.isPlaying?.()) {
        targetBands.fill(0); latestWave = []; latestWaveL = []; latestWaveR = [];
        return;
      }
      if (inFlight) return;
      inFlight = true;
      try {
        const res = await fetch(`${API}/api/spectrum`, { cache: "no-store" });
        if (!res.ok) return;
        const d = await res.json();
        state.meters = {
          rms: Number.isFinite(d.rms) ? d.rms : 0,
          peak: Number.isFinite(d.peak) ? d.peak : 0,
          vuL: Number.isFinite(d.vuL) ? d.vuL : 0,
          vuR: Number.isFinite(d.vuR) ? d.vuR : 0,
          lufs: Number.isFinite(d.lufs) ? d.lufs : -70,
          lufsIntegrated: Number.isFinite(d.lufsIntegrated) ? d.lufsIntegrated : -70,
          truePeakDb: Number.isFinite(d.truePeakDb) ? d.truePeakDb : -90,
          dynamicRangeDb: Number.isFinite(d.dynamicRangeDb) ? d.dynamicRangeDb : 0,
          phaseCorr: Number.isFinite(d.phaseCorr) ? d.phaseCorr : 1,
          subBassEnergy: Number.isFinite(d.subBassEnergy) ? d.subBassEnergy : 0,
          clipping: Boolean(d.clipping),
          bpm: Number.isFinite(d.bpm) ? d.bpm : 0,
          silenceSec: Number.isFinite(d.silenceSec) ? d.silenceSec : 0,
          duckGain: Number.isFinite(d.duckGain) ? d.duckGain : 1,
          chroma: Array.isArray(d.chroma) ? d.chroma : state.meters.chroma,
        };
        const bands = d.bands || [];
        for (let i = 0; i < 32; i++) {
          const v = Number(bands[i]);
          targetBands[i] = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
        }
        if (Array.isArray(d.waveform)) latestWave = d.waveform;
        if (Array.isArray(d.waveL)) latestWaveL = d.waveL;
        if (Array.isArray(d.waveR)) latestWaveR = d.waveR;
        if (local.vizMode === "waterfall") {
          wfHistory.push(new Float32Array(targetBands));
          if (wfHistory.length > 36) wfHistory.shift();
        }
        if (floatingPipBar.isOpen()) floatingPipBar.drawPipSpectrum(targetBands);
        if (typeof librarySocial?.drawTheaterViz === "function" && librarySocial.isTheaterOpen()) {
          librarySocial.drawTheaterViz(targetBands);
        }

        const now = performance.now();
        // Throttle RGB beat updates to max 4 Hz so Wi-Fi/WLED lights stay smooth without flooding sockets.
        if (local.rgb?.enabled && local.rgb?.mode === "beat" && now - lastRgbPushTs > 240) {
          lastRgbPushTs = now;
          coverEngine.pushRgbColor((targetBands[0] + targetBands[1] + targetBands[2]) / 3);
        }
        if (isOpen && (activeTab === "dj" || activeTab === "reverb") && now - lastMeterUiTs > 280) {
          lastMeterUiTs = now;
          updateLivePanelIndicators();
        }
      } catch {} finally { inFlight = false; }
    }

    function drawFrame(ts) {
      if (!local.visualizer || !state.connected || coverEngine.isGamingPaused()) {
        rafId = 0; if (canvas) canvas.style.display = "none"; return;
      }
      rafId = requestAnimationFrame(drawFrame);

      if (document.hidden || !window.Spicetify?.Player?.isPlaying?.()) {
        if (ctx && !wasIdleCleared) {
          ctx.clearRect(0, 0, 480, 40); smooth.fill(0); peaks.fill(0); smoothVuL = 0; smoothVuR = 0;
          wasIdleCleared = true;
        }
        return;
      }

      wasIdleCleared = false;
      ensureCanvas();
      canvas.style.display = "block";

      const dt = lastFrameTs ? Math.min(0.05, Math.max(0.004, (ts - lastFrameTs) / 1000)) : 0.016;
      lastFrameTs = ts;
      const attack = 1 - Math.exp(-dt * 34), decay = 1 - Math.exp(-dt * 12), peakFall = dt * 0.52;
      const w = 480, h = 40;
      ctx.clearRect(0, 0, w, h);
      const mode = local.vizMode || "bars";

      if (mode === "vector" && latestWaveL.length > 2) {
        // B1: Stereo Lissajous Vectorscope + Phase Correlation Bar
        const cx = w * 0.5, cy = h * 0.5, rad = h * 0.45;
        ctx.strokeStyle = "rgba(255,255,255,0.14)";
        ctx.beginPath(); ctx.moveTo(cx - rad, cy); ctx.lineTo(cx + rad, cy); ctx.moveTo(cx, cy - rad); ctx.lineTo(cx, cy + rad); ctx.stroke();
        ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let i = 0; i < latestWaveL.length; i++) {
          const l = Number.isFinite(latestWaveL[i]) ? latestWaveL[i] : 0;
          const r = Number.isFinite(latestWaveR[i]) ? latestWaveR[i] : 0;
          const mid = (l + r) * 0.707, side = (l - r) * 0.707;
          const x = cx + Math.max(-1, Math.min(1, side)) * rad * 1.4;
          const y = cy - Math.max(-1, Math.min(1, mid)) * rad;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
        const pc = Math.max(-1, Math.min(1, state.meters.phaseCorr || 0));
        ctx.fillStyle = pc < 0 ? "#f87171" : "#1ed760";
        ctx.font = "bold 10px monospace";
        ctx.fillText(`PHASE ${pc >= 0 ? "+" : ""}${pc.toFixed(2)}`, cx + 46, cy + 4);
      } else if (mode === "waterfall") {
        // B4: Real-Time Waterfall Spectrogram (scrolls top-to-bottom across 32 log frequency bands)
        const rows = wfHistory.length;
        const bw = w / 32;
        const rh = h / Math.max(1, 36);
        for (let r = 0; r < rows; r++) {
          const row = wfHistory[rows - 1 - r];
          const y = r * rh;
          for (let b = 0; b < 32; b++) {
            const v = row[b];
            if (v < 0.05) continue;
            const hue = Math.round(240 - v * 200);
            ctx.fillStyle = `hsla(${hue},90%,${Math.round(25 + v * 45)}%,${Math.min(1, v * 1.15).toFixed(2)})`;
            ctx.fillRect(b * bw, y, bw + 0.5, rh + 0.5);
          }
        }
      } else if (mode === "scope" && latestWave.length > 1) {
        if (!scopeGrad) {
          scopeGrad = ctx.createLinearGradient(0, 0, w, 0);
          scopeGrad.addColorStop(0, "#1ed760"); scopeGrad.addColorStop(0.5, "#38bdf8"); scopeGrad.addColorStop(1, "#a78bfa");
        }
        ctx.strokeStyle = scopeGrad; ctx.lineWidth = 2.2; ctx.lineCap = "round"; ctx.lineJoin = "round";
        ctx.beginPath();
        for (let i = 0; i < latestWave.length; i++) {
          const val = Number.isFinite(latestWave[i]) ? latestWave[i] : 0;
          const x = (i / (latestWave.length - 1)) * w;
          const y = h * 0.5 - Math.max(-1, Math.min(1, val)) * (h * 0.44);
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
        const trackX = 24, trackW = w - 34;
        if (!vuGrad) {
          vuGrad = ctx.createLinearGradient(trackX, 0, trackX + trackW, 0);
          vuGrad.addColorStop(0, "#1ed760"); vuGrad.addColorStop(0.72, "#facc15"); vuGrad.addColorStop(1, "#ef4444");
        }
        const drawVu = (y, label, lvl, pk) => {
          ctx.fillStyle = "rgba(255,255,255,0.14)"; ctx.fillRect(trackX, y, trackW, 11);
          ctx.fillStyle = vuGrad; ctx.fillRect(trackX, y, Math.max(2, trackW * lvl), 11);
          if (pk > 0.02) { ctx.fillStyle = "#ffffff"; ctx.fillRect(trackX + trackW * pk - 2, y, 2, 11); }
          ctx.fillStyle = "#fff"; ctx.font = "bold 10px sans-serif"; ctx.fillText(label, 6, y + 9);
        };
        drawVu(6, "L", smoothVuL, peakVuL);
        drawVu(22, "R", smoothVuR, peakVuR);
      } else {
        const n = 32, slot = w / n, bw = Math.max(4, slot - 4);
        if (!barGrad) {
          barGrad = ctx.createLinearGradient(0, h, 0, 2);
          barGrad.addColorStop(0, cachedAccent); barGrad.addColorStop(0.65, "#22d3ee"); barGrad.addColorStop(1, "#e0f2fe");
        }
        for (let i = 0; i < n; i++) {
          const t = targetBands[i];
          smooth[i] += (t - smooth[i]) * (t > smooth[i] ? attack : decay);
          peaks[i] = Math.max(smooth[i], Math.max(0, peaks[i] - peakFall));
          const bh = Math.max(2, smooth[i] * (h - 5));
          const x = i * slot + 2;
          ctx.fillStyle = barGrad;
          ctx.globalAlpha = 0.48 + smooth[i] * 0.52;
          if (mode === "mirror") {
            ctx.fillRect(x, (h - bh) * 0.5, bw, bh);
          } else {
            ctx.fillRect(x, h - bh, bw, bh);
            if (peaks[i] > 0.04) {
              ctx.globalAlpha = 0.92; ctx.fillStyle = "#ffffff";
              ctx.fillRect(x, Math.max(1, h - peaks[i] * (h - 5) - 2), bw, 2);
            }
          }
        }
        ctx.globalAlpha = 1;
      }
    }

    let currentPollMs = 0;
    function sync() {
      const want = needSpectrumPolling();
      const fast = Boolean(local.visualizer || local.webglMesh || floatingPipBar.isOpen());
      const desiredMs = fast ? 30 : 300;
      if (want) {
        refreshAccent();
        if (!pollTimer || currentPollMs !== desiredMs) {
          if (pollTimer) clearInterval(pollTimer);
          currentPollMs = desiredMs;
          pollTimer = setInterval(pollSpectrum, desiredMs);
        }
        if (local.visualizer && !rafId) { lastFrameTs = 0; rafId = requestAnimationFrame(drawFrame); }
      } else {
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; currentPollMs = 0; inFlight = false; }
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        if (canvas) canvas.style.display = "none";
      }
    }

    return { sync, refreshAccent };
  })();

  // --- 05_studio_pro.js ---
  // =========================================================================
  // STUDIO PRO MODULE (v4.0):
  // - Custom Inline Liquid Glass Modal (FIXES AutoEQ Copy/Paste + replaces ALL window.prompt!)
  // - A1/N3 AutoEQ 30+ Headphone DB & Dual GraphicEQ/ParametricEQ/REW Parser
  // - A8 Per-Track/Album/Playlist DSP Auto-Profiles
  // - Blind ABX Lossless Comparator (Exact Binomial p-value)
  // - E3 Tap-to-Sync LRC Editor, E5 HD Lyric Card Generator (1:1 & 9:16 PNG)
  // - G1 Global Command Palette (Ctrl+K), J3 Live Chord Detector, J4 Tap Tempo
  // - N1 Real-Time Webcam Head-Tracking Spatial Audio, O5 Multi-Profile Switcher
  // =========================================================================
  const studioPro = (() => {
    // ---- Custom Copy/Paste-Safe Liquid Glass Modal (replaces broken CEF window.prompt everywhere!) ----
    let activeModal = null;

    function closeModal() {
      if (activeModal) { activeModal.remove(); activeModal = null; }
    }

    function openInputModal({ title, hint = "", placeholder = "", initialValue = "", multiline = false, allowFile = false, fileAccept = ".txt", okLabel = "Apply", onConfirm }) {
      closeModal();
      const wrap = document.createElement("div");
      wrap.className = "ts-modal";
      wrap.style.cssText =
        "position:fixed;inset:0;z-index:9999999;display:flex;align-items:center;justify-content:center;" +
        "background:rgba(4,6,12,0.72);backdrop-filter:blur(10px);";
      const box = document.createElement("div");
      box.style.cssText =
        "width:min(490px,92vw);padding:16px 18px;border-radius:18px;background:linear-gradient(155deg,rgba(26,28,38,0.98),rgba(13,15,22,0.99));" +
        "border:1px solid rgba(255,255,255,0.18);box-shadow:0 24px 64px rgba(0,0,0,0.75);color:#fff;display:flex;flex-direction:column;gap:10px;" +
        "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;";

      // Isolate all pointer/keyboard/clipboard/contextmenu events from Spotify's global CEF interceptors!
      ["click", "pointerdown", "mousedown", "keydown", "keyup", "keypress", "paste", "copy", "cut", "contextmenu"].forEach((ev) => {
        box.addEventListener(ev, (e) => e.stopPropagation());
      });
      wrap.addEventListener("pointerdown", (e) => { if (e.target === wrap) closeModal(); });

      const hdr = document.createElement("div");
      hdr.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:8px";
      hdr.innerHTML = `<div style="font-size:14.5px;font-weight:750">${escHtml(title)}</div>`;
      const xBtn = document.createElement("button");
      xBtn.className = "ts-btn"; xBtn.textContent = "✕"; xBtn.onclick = closeModal;
      hdr.appendChild(xBtn);
      box.appendChild(hdr);

      if (hint) {
        const hEl = document.createElement("div");
        hEl.className = "ts-hint"; hEl.textContent = hint;
        box.appendChild(hEl);
      }

      const field = document.createElement(multiline ? "textarea" : "input");
      field.className = "ts-sel-input ts-selectable";
      field.placeholder = placeholder;
      field.value = initialValue;
      field.spellcheck = false;
      if (multiline) {
        field.rows = 8;
        field.style.cssText = "width:100%;min-height:145px;resize:vertical;font-family:Consolas,monospace;font-size:11.5px;line-height:1.4;user-select:text !important;-webkit-user-select:text !important;";
      } else {
        field.style.cssText = "width:100%;user-select:text !important;-webkit-user-select:text !important;";
      }
      box.appendChild(field);

      // Dedicated Clipboard & File toolbar so Copy/Paste works 100% even if CEF shortcuts are remapped!
      const tools = document.createElement("div");
      tools.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:space-between";
      const leftTools = document.createElement("div"); leftTools.style.cssText = "display:flex;gap:5px;flex-wrap:wrap";

      const bPaste = document.createElement("button"); bPaste.className = "ts-btn"; bPaste.textContent = "Paste Clipboard";
      bPaste.onclick = async () => {
        try {
          const clip = await navigator.clipboard.readText();
          if (clip) { field.value = clip; field.focus(); Spicetify.showNotification?.("Pasted from clipboard"); }
          else Spicetify.showNotification?.("Clipboard is empty", true);
        } catch {
          field.focus();
          try { document.execCommand("paste"); } catch {}
          Spicetify.showNotification?.("Press Ctrl+V inside the text box");
        }
      };
      const bCopy = document.createElement("button"); bCopy.className = "ts-btn"; bCopy.textContent = "Copy";
      bCopy.onclick = async () => {
        try { await navigator.clipboard.writeText(field.value); Spicetify.showNotification?.("Copied text"); } catch {}
      };
      leftTools.append(bPaste, bCopy);

      if (allowFile) {
        const bFile = document.createElement("button"); bFile.className = "ts-btn"; bFile.textContent = "Load .txt";
        bFile.onclick = () => {
          const fi = document.createElement("input"); fi.type = "file"; fi.accept = fileAccept;
          fi.onchange = async () => { const f = fi.files?.[0]; if (f) { field.value = await f.text(); field.focus(); } };
          fi.click();
        };
        leftTools.appendChild(bFile);
      }

      const rightTools = document.createElement("div"); rightTools.style.cssText = "display:flex;gap:6px";
      const bCancel = document.createElement("button"); bCancel.className = "ts-btn"; bCancel.textContent = "Cancel"; bCancel.onclick = closeModal;
      const bOk = document.createElement("button"); bOk.className = "ts-btn ts-btn-pri"; bOk.textContent = okLabel;
      const submit = () => { const val = field.value; closeModal(); if (onConfirm) onConfirm(val); };
      bOk.onclick = submit;
      if (!multiline) field.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } });
      rightTools.append(bCancel, bOk);
      tools.append(leftTools, rightTools);
      box.appendChild(tools);

      wrap.appendChild(box);
      document.body.appendChild(wrap);
      activeModal = wrap;
      setTimeout(() => { field.focus(); if (!multiline) field.select(); }, 30);
    }

    // ---- A1 / N3: AutoEQ & Room EQ Wizard (REW) Dual Parser (ParametricEQ + GraphicEQ) ----
    function parseAutoEqOrRew(rawTxt) {
      const txt = String(rawTxt || "").replace(/^\uFEFF/, "").replace(/\u2212/g, "-").trim();
      if (!txt) return null;

      // 1. Detect ParametricEQ.txt / REW Filter format ("Filter 1: ON PK Fc 105 Hz Gain 3.2 dB Q 0.71")
      let preampDb = 0;
      const preM = txt.match(/Preamp\s*:\s*([-+]?\d+(?:\.\d+)?)\s*dB/i);
      if (preM) preampDb = Math.max(-15, Math.min(6, parseFloat(preM[1])));

      const peqBands = [];
      const lineRe = /Filter\s*\d*\s*:\s*(ON|OFF)?\s*(PK|PEQ|LS|LSC|LSQ|HS|HSC|HSQ)\s+Fc\s+(\d+(?:\.\d+)?)\s*(?:Hz)?\s+Gain\s+([-+]?\d+(?:\.\d+)?)\s*(?:dB)?(?:\s+Q\s+(\d+(?:\.\d+)?))?/gi;
      let m;
      while ((m = lineRe.exec(txt)) !== null && peqBands.length < 10) {
        const isOn = !m[1] || m[1].toUpperCase() === "ON";
        const kind = m[2].toUpperCase();
        const type = kind.startsWith("LS") ? 1 : (kind.startsWith("HS") ? 2 : 0);
        const freqHz = parseFloat(m[3]);
        const gainDb = parseFloat(m[4]);
        const q = m[5] ? parseFloat(m[5]) : 0.71;
        if (Number.isFinite(freqHz) && freqHz >= 20 && freqHz <= 20000 && Number.isFinite(gainDb) && Number.isFinite(q) && q > 0) {
          peqBands.push({
            enabled: isOn, type,
            freqHz: Math.max(20, Math.min(20000, Number(freqHz.toFixed(1)))),
            gainDb: Math.max(-18, Math.min(18, Number(gainDb.toFixed(2)))),
            q: Math.max(0.1, Math.min(18, Number(q.toFixed(3)))),
          });
        }
      }
      if (peqBands.length > 0) {
        while (peqBands.length < 10) peqBands.push({ enabled: false, type: 0, freqHz: 1000, gainDb: 0, q: 1.414 });
        return { mode: "peq", peqPreampDb: preampDb, peqBands };
      }

      // 2. Detect GraphicEQ format ("GraphicEQ: 20 -1.2; 25 -0.8; ...")
      const clean = txt.replace(/^GraphicEQ\s*:\s*/i, "");
      const pts = [];
      for (const part of clean.split(/[;\r\n]+/)) {
        const gm = part.trim().match(/^([0-9]+(?:\.[0-9]+)?)\s+([-+]?[0-9]+(?:\.[0-9]+)?)/);
        if (gm) {
          const f = parseFloat(gm[1]), g = parseFloat(gm[2]);
          // Guard f > 0 to eliminate Math.log(0) -> NaN corruption!
          if (Number.isFinite(f) && f > 0 && Number.isFinite(g)) pts.push({ f, g });
        }
      }
      if (pts.length < 2) return null;
      pts.sort((a, b) => a.f - b.f);
      const eqGains = EQ_FREQS.map((freq) => {
        if (freq <= pts[0].f) return Math.max(-12, Math.min(12, Number(pts[0].g.toFixed(1))));
        if (freq >= pts[pts.length - 1].f) return Math.max(-12, Math.min(12, Number(pts[pts.length - 1].g.toFixed(1))));
        for (let i = 0; i < pts.length - 1; i++) {
          if (freq >= pts[i].f && freq <= pts[i + 1].f) {
            const denom = Math.log(pts[i + 1].f) - Math.log(pts[i].f);
            const t = denom > 1e-6 ? (Math.log(freq) - Math.log(pts[i].f)) / denom : 0;
            const v = pts[i].g + t * (pts[i + 1].g - pts[i].g);
            return Number.isFinite(v) ? Math.max(-12, Math.min(12, Number(v.toFixed(1)))) : 0;
          }
        }
        return 0;
      });
      return { mode: "graphic", eqGains };
    }

    // Curated A1 AutoEQ Parametric EQ Headphone / IEM Database (Oratory1990 / Harman 2019 targets)
    const AUTOEQ_DB = [
      { name: "Apple AirPods Pro 2 (ANC)", pre: -3.2, b: [[1, 105, 1.5, 0.71], [0, 210, -1.8, 1.4], [0, 1250, -1.2, 2.0], [0, 3100, 2.4, 2.2], [0, 6200, -2.1, 3.0], [2, 10000, 1.8, 0.71]] },
      { name: "Apple AirPods Max", pre: -4.1, b: [[1, 85, 2.0, 0.71], [0, 220, -2.5, 1.2], [0, 1400, 1.5, 1.8], [0, 3300, 3.8, 2.0], [0, 6000, 2.1, 3.2], [2, 11000, 2.2, 0.71]] },
      { name: "Sony WH-1000XM5", pre: -5.4, b: [[1, 105, -2.8, 0.71], [0, 210, -4.2, 0.9], [0, 950, 1.4, 1.8], [0, 2800, 4.6, 1.6], [0, 5600, 2.8, 2.5], [0, 8200, -2.4, 4.0]] },
      { name: "Sony WH-1000XM4", pre: -6.0, b: [[1, 95, -3.5, 0.71], [0, 185, -4.8, 0.8], [0, 1100, 1.8, 1.7], [0, 2900, 5.2, 1.5], [0, 6400, -2.6, 3.5], [2, 10500, 2.5, 0.71]] },
      { name: "Sony WF-1000XM5", pre: -4.5, b: [[1, 100, -1.8, 0.71], [0, 240, -2.4, 1.2], [0, 1800, 2.2, 1.6], [0, 3600, 3.4, 2.2], [0, 7500, -2.0, 3.5]] },
      { name: "Sennheiser HD 600", pre: -5.8, b: [[1, 105, 5.5, 0.71], [0, 200, -1.6, 1.1], [0, 1300, -1.4, 2.2], [0, 3200, -2.2, 2.5], [0, 5800, 1.8, 2.8], [2, 11000, 2.0, 0.71]] },
      { name: "Sennheiser HD 650 / HD 6XX", pre: -6.2, b: [[1, 105, 5.8, 0.71], [0, 195, -2.4, 1.0], [0, 1150, -1.1, 2.0], [0, 3400, -1.8, 2.6], [0, 6500, 2.2, 2.4], [2, 10000, 2.4, 0.71]] },
      { name: "Sennheiser HD 660S / S2", pre: -5.2, b: [[1, 100, 4.8, 0.71], [0, 220, -1.8, 1.2], [0, 2600, 1.8, 2.1], [0, 5500, 2.8, 2.5], [2, 11500, 1.8, 0.71]] },
      { name: "Sennheiser HD 800S", pre: -5.9, b: [[1, 105, 5.6, 0.71], [0, 220, -1.4, 1.1], [0, 2200, 2.6, 1.8], [0, 5900, -4.6, 3.2], [0, 9800, -2.2, 4.0]] },
      { name: "Beyerdynamic DT 770 Pro (80Ω)", pre: -5.0, b: [[1, 95, 2.4, 0.71], [0, 210, 3.2, 2.2], [0, 3900, 3.0, 2.4], [0, 6100, -4.5, 3.5], [0, 8400, -5.8, 4.2]] },
      { name: "Beyerdynamic DT 990 Pro", pre: -5.6, b: [[1, 105, 4.5, 0.71], [0, 175, -3.2, 1.1], [0, 2900, 2.0, 2.2], [0, 5800, -4.4, 3.0], [0, 8600, -6.2, 3.8]] },
      { name: "Beyerdynamic DT 1990 Pro", pre: -5.2, b: [[1, 105, 4.0, 0.71], [0, 180, -2.0, 1.2], [0, 3100, 1.8, 2.0], [0, 8100, -6.8, 4.5], [2, 12000, -1.5, 0.71]] },
      { name: "Audio-Technica ATH-M50x", pre: -4.8, b: [[1, 95, -1.6, 0.71], [0, 165, -3.4, 1.1], [0, 390, 2.4, 1.6], [0, 1500, -2.0, 2.4], [0, 4200, 2.8, 2.6], [0, 9500, -3.2, 3.8]] },
      { name: "HiFiMAN Sundara", pre: -5.8, b: [[1, 105, 5.5, 0.71], [0, 2000, 2.4, 1.8], [0, 4600, -2.2, 3.5], [0, 6400, 1.8, 3.0], [0, 8800, -2.8, 4.2]] },
      { name: "Philips SHP9500", pre: -6.4, b: [[1, 105, 6.2, 0.71], [0, 240, -1.6, 1.3], [0, 1600, -1.5, 2.0], [0, 5600, -3.8, 3.2], [0, 8400, -3.2, 4.0]] },
      { name: "Moondrop Chu II (IEM)", pre: -2.4, b: [[1, 90, 1.2, 0.71], [0, 220, -1.2, 1.4], [0, 2800, -1.4, 2.5], [0, 5800, -2.2, 3.5], [2, 11000, 1.6, 0.71]] },
      { name: "Moondrop Blessing 3 (IEM)", pre: -3.6, b: [[1, 105, 3.4, 0.71], [0, 180, -1.1, 1.5], [0, 3000, -1.5, 2.6], [0, 6200, -2.0, 3.8], [2, 12000, 1.4, 0.71]] },
      { name: "Moondrop Aria (IEM)", pre: -2.8, b: [[1, 100, 1.4, 0.71], [0, 240, -1.6, 1.3], [0, 2700, 1.2, 2.0], [0, 5600, -1.8, 3.2], [2, 11500, 2.0, 0.71]] },
      { name: "Truthear x Crinacle Zero:RED", pre: -2.2, b: [[1, 95, 1.8, 0.71], [0, 250, -0.9, 1.5], [0, 3100, 1.1, 2.4], [0, 7400, -1.8, 4.0], [2, 12000, 1.5, 0.71]] },
      { name: "Truthear Hexa (IEM)", pre: -3.2, b: [[1, 105, 3.0, 0.71], [0, 260, -0.8, 1.4], [0, 3200, 1.4, 2.2], [0, 6500, -1.8, 3.8]] },
      { name: "KZ ZSN Pro (IEM)", pre: -4.4, b: [[1, 95, -2.2, 0.71], [0, 220, -2.8, 1.1], [0, 1100, 2.6, 1.4], [0, 2600, -3.5, 2.5], [0, 4800, -4.8, 3.2], [0, 8500, -3.5, 3.6]] },
      { name: "Bose QuietComfort 45", pre: -4.6, b: [[1, 105, 2.2, 0.71], [0, 230, -2.5, 1.2], [0, 1300, 1.8, 1.8], [0, 3400, 3.2, 2.0], [0, 6800, -4.0, 3.2]] },
      { name: "Beats Studio Pro", pre: -4.2, b: [[1, 100, 2.0, 0.71], [0, 210, -2.6, 1.1], [0, 1800, 2.4, 1.6], [0, 4500, -2.2, 2.8], [2, 10500, 2.6, 0.71]] },
      { name: "HyperX Cloud II", pre: -4.5, b: [[1, 100, -1.4, 0.71], [0, 240, -3.2, 1.2], [0, 1100, 2.2, 1.6], [0, 3800, 3.4, 2.2], [0, 7800, -4.2, 3.8]] },
      { name: "SteelSeries Arctis Nova Pro", pre: -3.8, b: [[1, 95, 2.0, 0.71], [0, 220, -2.2, 1.2], [0, 1500, 1.6, 1.8], [0, 4100, 3.0, 2.4], [0, 8200, -2.8, 3.5]] },
      { name: "Samsung Galaxy Buds2 Pro", pre: -2.8, b: [[1, 100, -1.5, 0.71], [0, 220, -1.2, 1.3], [0, 2900, 1.5, 2.2], [0, 6800, -3.6, 3.8], [2, 11000, 1.8, 0.71]] },
      { name: "Focal Bathys", pre: -3.5, b: [[1, 105, 1.2, 0.71], [0, 240, -1.8, 1.3], [0, 1450, -1.4, 2.4], [0, 3100, 2.6, 2.0], [0, 6000, 1.8, 3.0]] },
      { name: "Harman 2019 Bass-Shelf Target", pre: -4.0, b: [[1, 105, 4.0, 0.71], [0, 220, -1.0, 1.2], [2, 10000, 1.2, 0.71]] },
      { name: "Flat Reference (Reset PEQ)", pre: 0.0, b: [] },
    ];

    function applyAutoEqProfile(entry) {
      const bands = makeDefaultPeqBands();
      (entry.b || []).slice(0, 10).forEach(([type, freqHz, gainDb, q], idx) => {
        bands[idx] = { enabled: true, type, freqHz, gainDb, q };
      });
      local.lastAutoEqName = entry.name;
      local.peqBypassed = false;
      saveLocalPrefs();
      pushConfig({ peqEnabled: entry.b.length > 0, peqPreampDb: entry.pre || 0, peqBands: bands });
      Spicetify.showNotification?.(`AutoEQ PEQ applied: ${entry.name}`);
    }

    // Live AutoEQ Online Search & Fetch (8,850+ official jaakkopasanen/AutoEq profiles via helper OR direct GitHub fallback)
    const AUTOEQ_INDEX_URL = "https://raw.githubusercontent.com/jaakkopasanen/AutoEq/master/results/INDEX.md";
    const AUTOEQ_RAW_BASE = "https://raw.githubusercontent.com/jaakkopasanen/AutoEq/master/results/";
    let autoEqWebIndex = null;
    let autoEqWebLoading = null;

    function parseAutoEqIndexMarkdown(mdText) {
      const out = [];
      // Match nested parentheses inside model paths (e.g. `(ANC%20Off)`) before closing `) by ...`
      const lineRe = /^\s*-\s+\[(.+?)\]\(\.\/(.+)\)(?:\s+by\s+(.+))?$/;
      for (const line of String(mdText || "").split(/\r?\n/)) {
        const m = line.match(lineRe);
        if (!m) continue;
        const name = m[1].trim(), relPath = m[2].trim(), source = (m[3] || "").trim();
        if (!name || !relPath || relPath.includes("..") || relPath.includes("://")) continue;
        out.push({ name, relPath, source });
      }
      return out;
    }

    async function ensureDirectAutoEqIndex() {
      if (Array.isArray(autoEqWebIndex) && autoEqWebIndex.length > 100) return autoEqWebIndex;
      if (autoEqWebLoading) return autoEqWebLoading;
      autoEqWebLoading = (async () => {
        try {
          const r = await fetch(AUTOEQ_INDEX_URL);
          if (!r.ok) return [];
          const txt = await r.text();
          autoEqWebIndex = parseAutoEqIndexMarkdown(txt);
          return autoEqWebIndex;
        } catch {
          return [];
        } finally {
          autoEqWebLoading = null;
        }
      })();
      return autoEqWebLoading;
    }

    function rankAutoEqList(pool, query, limit = 25) {
      const q = String(query || "").trim().toLowerCase();
      const tokens = q.split(/[\s\-_/]+/).filter(Boolean);
      const pref = [
        ["oratory1990", 95], ["crinacle", 75], ["rtings", 60],
        ["innerfidelity", 45], ["headphone.com", 38], ["jaakkopasanen", 35],
      ];
      const scored = [];
      for (const ent of pool) {
        const nl = ent.name.toLowerCase(), sl = (ent.source || "").toLowerCase();
        const hay = `${nl} ${sl}`;
        if (tokens.length && !tokens.every((t) => hay.includes(t))) continue;
        let sc = 0;
        if (q) {
          if (nl === q) sc += 600;
          else if (nl.startsWith(q)) sc += 240;
          else if (nl.includes(q)) sc += 120;
          else sc += 40;
        }
        for (const [k, bonus] of pref) { if (sl.includes(k)) { sc += bonus; break; } }
        sc -= Math.min(40, Math.floor(nl.length / 3));
        scored.push([sc, ent]);
      }
      scored.sort((a, b) => (b[0] - a[0]) || a[1].name.localeCompare(b[1].name));
      return scored.slice(0, limit).map((x) => x[1]);
    }

    async function searchAutoEqWeb(query, limit = 25) {
      const q = String(query || "").trim();
      // 1. Try fast local Python helper cache (0-5 ms after first index load)
      if (state.slsk.available) {
        try {
          const r = await fetch(`${SLSK_API}/autoeq/search?q=${encodeURIComponent(q)}&limit=${limit}`);
          if (r.ok) {
            const d = await r.json();
            if (d.ok && Array.isArray(d.results)) {
              return { ok: true, source: "web", totalIndexed: d.totalIndexed || 0, results: d.results };
            }
          }
        } catch {}
      }
      // 2. Direct browser fallback to official AutoEQ GitHub index (works even in Standalone Mode!)
      const pool = await ensureDirectAutoEqIndex();
      if (pool.length > 0) {
        return { ok: true, source: "web", totalIndexed: pool.length, results: rankAutoEqList(pool, q, limit) };
      }
      // 3. Offline fallback to built-in presets
      const localHits = AUTOEQ_DB
        .filter((hp) => !q || hp.name.toLowerCase().includes(q.toLowerCase()))
        .slice(0, limit)
        .map((hp) => ({ name: hp.name, source: "Built-in Offline", builtin: hp }));
      return { ok: true, source: "offline", totalIndexed: AUTOEQ_DB.length, results: localHits };
    }

    async function fetchAndApplyAutoEqWeb(entry) {
      if (!entry) return false;
      if (entry.builtin) { applyAutoEqProfile(entry.builtin); return true; }
      const rel = String(entry.relPath || "").trim().replace(/^\.?\//, "");
      if (!rel || rel.includes("..") || rel.includes("://")) {
        Spicetify.showNotification?.("Invalid AutoEQ profile path", true);
        return false;
      }
      Spicetify.showNotification?.(`Downloading AutoEQ curve: ${entry.name}...`);
      let rawText = "";
      if (state.slsk.available) {
        try {
          const r = await fetch(`${SLSK_API}/autoeq/fetch`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ relPath: rel, name: entry.name }),
          });
          const d = await r.json();
          if (r.ok && d.ok && d.rawText) rawText = d.rawText;
        } catch {}
      }
      if (!rawText) {
        const leaf = rel.split("/").pop() || "";
        for (const suffix of ["%20ParametricEQ.txt", "%20GraphicEQ.txt"]) {
          try {
            const r = await fetch(`${AUTOEQ_RAW_BASE}${rel}/${leaf}${suffix}`);
            if (r.ok) {
              const t = await r.text();
              if (t && t.trim()) { rawText = t; break; }
            }
          } catch {}
        }
      }
      if (!rawText) {
        Spicetify.showNotification?.(`Could not download AutoEQ curve for ${entry.name}`, true);
        return false;
      }
      const parsed = parseAutoEqOrRew(rawText);
      if (!parsed) {
        Spicetify.showNotification?.(`AutoEQ curve format unrecognized for ${entry.name}`, true);
        return false;
      }
      const label = entry.source ? `${entry.name} (${entry.source.split(" on ")[0]})` : entry.name;
      if (parsed.mode === "peq") {
        local.lastAutoEqName = label;
        local.peqBypassed = false;
        saveLocalPrefs();
        pushConfig({ peqEnabled: true, peqPreampDb: parsed.peqPreampDb, peqBands: parsed.peqBands });
        const cnt = parsed.peqBands.filter((b) => b.enabled).length;
        Spicetify.showNotification?.(`Applied AutoEQ: ${label} (${cnt} bands, ${parsed.peqPreampDb.toFixed(1)} dB preamp)`);
      } else {
        local.lastAutoEqName = label;
        saveLocalPrefs();
        pushConfig({ eqEnabled: true, eqGains: parsed.eqGains });
        Spicetify.showNotification?.(`Applied AutoEQ GraphicEQ: ${label}`);
      }
      return true;
    }

    function openAutoEqPasteModal(modeHint = "AutoEQ / REW") {
      const sample = "Preamp: -4.2 dB\nFilter 1: ON LS Fc 105 Hz Gain 3.5 dB Q 0.71\nFilter 2: ON PK Fc 210 Hz Gain -2.2 dB Q 1.40\nFilter 3: ON PK Fc 3200 Hz Gain 2.8 dB Q 2.10";
      openInputModal({
        title: `Import ${modeHint} Curve (Copy/Paste or Load .txt)`,
        hint: "Supports AutoEQ ParametricEQ.txt (10-band biquad PEQ), Room EQ Wizard (REW) filters, AND AutoEQ GraphicEQ curves.",
        placeholder: sample,
        multiline: true,
        allowFile: true,
        fileAccept: ".txt,.cfg",
        okLabel: "Parse & Apply EQ",
        onConfirm: (pasted) => {
          const res = parseAutoEqOrRew(pasted);
          if (!res) { Spicetify.showNotification?.("Unrecognized AutoEQ / REW format", true); return; }
          if (res.mode === "peq") {
            local.lastAutoEqName = `Custom ${modeHint}`;
            local.peqBypassed = false;
            saveLocalPrefs();
            pushConfig({ peqEnabled: true, peqPreampDb: res.peqPreampDb, peqBands: res.peqBands });
            Spicetify.showNotification?.(`Applied ${res.peqBands.filter((b) => b.enabled).length}-band true biquad PEQ (preamp ${res.peqPreampDb} dB)`);
          } else {
            pushConfig({ eqEnabled: true, eqGains: res.eqGains });
            Spicetify.showNotification?.("Applied AutoEQ GraphicEQ to 15-band EQ");
          }
        },
      });
    }

    // ---- A8: Per-Track / Album / Playlist DSP Auto-Profiles ----
    function savePerTrackDsp(scope = "track") {
      const tr = getCurrentTrack();
      if (!tr) return;
      const key = scope === "album" ? tr.albumUri : (scope === "playlist" ? tr.contextUri : tr.uri);
      if (!key) { Spicetify.showNotification?.(`No ${scope} URI available`, true); return; }
      const label = scope === "album" ? `Album: ${tr.album}` : (scope === "playlist" ? "Playlist Context" : `${tr.artist} - ${tr.title}`);
      local.perTrackDsp[key] = { label, config: { ...state.config } };
      saveLocalPrefs();
      Spicetify.showNotification?.(`Saved DSP for ${label}`);
      safeRenderPanel();
    }

    function applyPerTrackDspIfMatched(tr) {
      if (!tr || !local.perTrackDsp) return;
      const hit = local.perTrackDsp[tr.uri] || local.perTrackDsp[tr.albumUri] || local.perTrackDsp[tr.contextUri];
      if (hit && hit.config) {
        pushConfig(hit.config, false);
        Spicetify.showNotification?.(`Auto-DSP loaded: ${hit.label}`);
      }
    }

    // ---- C6: Interactive Blind ABX Lossless Comparator (Exact Binomial p-value) ----
    const abx = {
      active: false, trials: 0, correct: 0, hiddenIsB: false, currentListen: "A", totalTarget: 10,
      binomP(hits, n) {
        if (n <= 0) return 1.0;
        let sum = 0;
        const comb = (nn, kk) => {
          let r = 1;
          for (let i = 1; i <= kk; i++) r = (r * (nn - i + 1)) / i;
          return r;
        };
        for (let k = hits; k <= n; k++) sum += comb(n, k) * Math.pow(0.5, n);
        return Math.min(1.0, sum);
      },
      start() {
        if (!state.lossless.active) { Spicetify.showNotification?.("Attach a local FLAC first to run Blind ABX", true); return; }
        this.active = true; this.trials = 0; this.correct = 0;
        this.hiddenIsB = Math.random() >= 0.5;
        this.listen("A");
        renderPanel();
      },
      listen(which) {
        this.currentListen = which;
        const mode = which === "A" ? 1 : (which === "B" ? 2 : (this.hiddenIsB ? 2 : 1));
        losslessMgr.setAbxMode(mode);
        safeRenderPanel();
      },
      guess(choice) {
        if (!this.active) return;
        this.trials++;
        if ((choice === "B") === this.hiddenIsB) this.correct++;
        this.hiddenIsB = Math.random() >= 0.5;
        this.listen("X");
        renderPanel();
      },
      stop() {
        this.active = false;
        losslessMgr.setAbxMode(0);
        renderPanel();
      },
    };

    // ---- J3: Live Musical Chord & Camelot Key Tracker ----
    const CHORD_NOTES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
    const CAM_MAJ = ["8B", "3B", "10B", "5B", "12B", "7B", "2B", "9B", "4B", "11B", "6B", "1B"];
    const CAM_MIN = ["5A", "12A", "7A", "2A", "9A", "4A", "11A", "6A", "1A", "8A", "3A", "10A"];
    function detectLiveChord(chroma) {
      if (!Array.isArray(chroma) || chroma.length !== 12) return "--";
      let sum = 0;
      for (let i = 0; i < 12; i++) sum += chroma[i] || 0;
      if (sum < 0.25) return "--";
      let best = "--", bestScore = -1;
      for (let r = 0; r < 12; r++) {
        const maj = chroma[r] * 1.15 + chroma[(r + 4) % 12] + chroma[(r + 7) % 12] - 0.35 * chroma[(r + 3) % 12];
        if (maj > bestScore) { bestScore = maj; best = `${CHORD_NOTES[r]} Maj · ${CAM_MAJ[r]}`; }
        const min = chroma[r] * 1.15 + chroma[(r + 3) % 12] + chroma[(r + 7) % 12] - 0.35 * chroma[(r + 4) % 12];
        if (min > bestScore) { bestScore = min; best = `${CHORD_NOTES[r]}m · ${CAM_MIN[r]}`; }
      }
      return best;
    }

    // ---- J4: Tap Tempo ----
    let taps = [];
    function tapTempo() {
      const now = performance.now();
      if (taps.length && now - taps[taps.length - 1] > 2200) taps = [];
      taps.push(now);
      if (taps.length > 6) taps.shift();
      if (taps.length >= 2) {
        const avgMs = (taps[taps.length - 1] - taps[0]) / (taps.length - 1);
        const bpm = Math.max(40, Math.min(240, Math.round(60000 / avgMs)));
        pushConfig({ metronomeBpm: bpm, metronomeEnabled: true });
        Spicetify.showNotification?.(`Tap Tempo: ${bpm} BPM`);
      }
    }

    // ---- N1: Real-Time Webcam Head-Tracking Spatial Audio ----
    const headTracker = (() => {
      let running = false, stream = null, vid = null, cv = null, cx = null, timer = null;
      let refX = 0.5, refY = 0.5, curYaw = 0, curPitch = 0, calibrated = false;

      function pushPose(yaw, pitch) {
        curYaw = Math.max(-90, Math.min(90, yaw));
        curPitch = Math.max(-45, Math.min(45, pitch));
        if (!state.connected) return;
        fetch(`${API}/api/headtrack`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ yaw: curYaw, pitch: curPitch }),
        }).catch(() => {});
      }

      async function start() {
        if (running) return;
        if (!navigator.mediaDevices?.getUserMedia) {
          Spicetify.showNotification?.("Webcam API unavailable — use manual Head-Track Yaw slider", true);
          return;
        }
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: { width: 160, height: 120, facingMode: "user" }, audio: false });
          vid = document.createElement("video"); vid.muted = true; vid.playsInline = true; vid.srcObject = stream;
          await vid.play();
          cv = document.createElement("canvas"); cv.width = 48; cv.height = 36;
          cx = cv.getContext("2d", { willReadFrequently: true });
          running = true; calibrated = false;
          pushConfig({ headTrackEnabled: true });
          timer = setInterval(() => {
            if (!running || !vid || vid.readyState < 2) return;
            cx.drawImage(vid, 0, 0, 48, 36);
            const d = cx.getImageData(0, 0, 48, 36).data;
            let sx = 0, sy = 0, sw = 0;
            for (let y = 2; y < 34; y++) {
              for (let x = 4; x < 44; x++) {
                const i = (y * 48 + x) * 4;
                const r = d[i], g = d[i + 1], b = d[i + 2];
                // Lightweight skin-tone + foreground luminance centroid
                const isSkin = (r > 75 && g > 40 && b > 20 && r > g && r > b && (r - g) > 12);
                const w = isSkin ? 4.0 : ((r + g + b) > 220 ? 0.5 : 0.0);
                if (w > 0) { sx += x * w; sy += y * w; sw += w; }
              }
            }
            if (sw > 40) {
              const nx = (sx / sw) / 48.0, ny = (sy / sw) / 36.0;
              if (!calibrated) { refX = nx; refY = ny; calibrated = true; }
              const yaw = (refX - nx) * 190.0;
              const pitch = (refY - ny) * 110.0;
              pushPose(curYaw * 0.65 + yaw * 0.35, curPitch * 0.65 + pitch * 0.35);
            }
          }, 70);
          Spicetify.showNotification?.("Webcam Head-Tracking Active (look center to calibrate)");
          safeRenderPanel();
        } catch {
          Spicetify.showNotification?.("Webcam denied or missing — use manual Head-Track slider", true);
        }
      }

      function recenter() { calibrated = false; pushPose(0, 0); Spicetify.showNotification?.("Head-Tracking centered"); }

      function stop() {
        running = false;
        if (timer) { clearInterval(timer); timer = null; }
        if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
        vid = null; cv = null; cx = null;
        pushPose(0, 0);
        pushConfig({ headTrackEnabled: false });
        safeRenderPanel();
      }

      return { start, stop, recenter, pushPose, isRunning: () => running, getYaw: () => Math.round(curYaw) };
    })();

    // ---- E3: Tap-to-Sync LRC Timestamp Editor ----
    function openTapToSyncEditor() {
      const tr = getCurrentTrack();
      if (!tr || !tr.uri) { Spicetify.showNotification?.("Play a song first to Tap-to-Sync lyrics", true); return; }
      const existingText = lyricsEngine.getLines().map((l) => l.text).join("\n");
      openInputModal({
        title: "Step 1: Paste Plain Lyrics (Tap-to-Sync Editor)",
        hint: "Paste one line per row, then click Start Tapping and tap each line in rhythm with the song.",
        initialValue: existingText,
        multiline: true,
        okLabel: "Start Tap-to-Sync",
        onConfirm: (raw) => {
          const rows = raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
          if (!rows.length) return;
          closeModal();
          const stamped = [];
          let idx = 0;
          const wrap = document.createElement("div");
          wrap.className = "ts-modal";
          wrap.style.cssText = "position:fixed;inset:0;z-index:9999999;display:flex;align-items:center;justify-content:center;background:rgba(4,6,12,0.78);backdrop-filter:blur(10px);";
          const box = document.createElement("div");
          box.style.cssText = "width:min(480px,92vw);padding:18px;border-radius:18px;background:#141620;border:1px solid rgba(255,255,255,0.18);color:#fff;display:flex;flex-direction:column;gap:12px;";
          const renderStep = () => {
            const done = idx >= rows.length;
            box.innerHTML = `<div style="font-weight:750;font-size:14.5px">Tap-to-Sync (${idx}/${rows.length})</div>` +
              `<div class="ts-hint">${done ? "All lines stamped! Save to apply." : "Click STAMP LINE (or press Space) exactly when this line begins:"}</div>` +
              `<div style="padding:14px;border-radius:12px;background:rgba(30,215,96,0.14);border:1px solid rgba(30,215,96,0.4);font-size:16px;font-weight:700;text-align:center">${escHtml(done ? "Complete!" : rows[idx])}</div>` +
              `<div style="font-size:11.5px;opacity:0.55;text-align:center">${escHtml(rows[idx + 1] ? "Next: " + rows[idx + 1] : "")}</div>` +
              `<div style="display:flex;gap:8px;justify-content:flex-end">` +
              `<button id="ts-sync-cancel" class="ts-btn">Cancel</button>` +
              (done ? `<button id="ts-sync-save" class="ts-btn ts-btn-pri">Save Synced LRC</button>`
                    : `<button id="ts-sync-tap" class="ts-btn ts-btn-pri">STAMP LINE (Space)</button>`) +
              `</div>`;
            box.querySelector("#ts-sync-cancel").onclick = () => { window.removeEventListener("keydown", onKey, true); closeModal(); };
            const tapFn = () => {
              if (idx >= rows.length) return;
              const ms = Spicetify.Player?.getProgress?.() || 0;
              const mm = String(Math.floor(ms / 60000)).padStart(2, "0");
              const ss = ((ms % 60000) / 1000).toFixed(2).padStart(5, "0");
              stamped.push(`[${mm}:${ss}] ${rows[idx]}`);
              idx++;
              renderStep();
            };
            const tapBtn = box.querySelector("#ts-sync-tap");
            if (tapBtn) tapBtn.onclick = tapFn;
            const saveBtn = box.querySelector("#ts-sync-save");
            if (saveBtn) saveBtn.onclick = () => {
              window.removeEventListener("keydown", onKey, true);
              lyricsEngine.setCustomLrc(tr.uri, stamped.join("\n"));
              Spicetify.showNotification?.(`Saved ${stamped.length} custom synced lyric lines!`);
              closeModal();
            };
          };
          const onKey = (e) => {
            if (e.code === "Space" && idx < rows.length) {
              e.preventDefault(); e.stopPropagation();
              box.querySelector("#ts-sync-tap")?.click();
            }
          };
          window.addEventListener("keydown", onKey, true);
          renderStep();
          wrap.appendChild(box); document.body.appendChild(wrap); activeModal = wrap;
        },
      });
    }

    // ---- E5: HD Lyric Card Generator (1:1 Instagram & 9:16 Stories PNG Canvas) ----
    async function generateLyricCard(aspect = "1:1") {
      const tr = getCurrentTrack();
      if (!tr) { Spicetify.showNotification?.("Play a song first", true); return; }
      const allLines = lyricsEngine.getLines();
      const idx = Math.max(0, lyricsEngine.getActiveIdx());
      const defaultSnippet = allLines.length
        ? allLines.slice(idx, idx + 4).map((l) => l.text).join("\n")
        : (tr.title || "Now Playing");

      openInputModal({
        title: `HD Lyric Card Generator (${aspect} PNG)`,
        hint: "Edit up to 4 lyric lines to render onto a high-res gradient artwork card:",
        initialValue: defaultSnippet,
        multiline: true,
        okLabel: `Render & Save ${aspect} PNG`,
        onConfirm: async (txt) => {
          const cardLines = txt.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, 5);
          if (!cardLines.length) return;
          const W = 1080, H = aspect === "9:16" ? 1920 : 1080;
          const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
          const cx = cv.getContext("2d");
          const rgb = coverEngine.getRgb();

          const bg = cx.createLinearGradient(0, 0, W, H);
          bg.addColorStop(0, `rgb(${Math.max(18, rgb[0] * 0.55)},${Math.max(18, rgb[1] * 0.55)},${Math.max(24, rgb[2] * 0.55)})`);
          bg.addColorStop(1, "#080a12");
          cx.fillStyle = bg; cx.fillRect(0, 0, W, H);

          const pad = 96;
          const cardTop = aspect === "9:16" ? 360 : 120;
          // Draw glass panel
          cx.fillStyle = "rgba(18,20,30,0.58)";
          cx.beginPath(); cx.roundRect(pad - 24, cardTop - 24, W - (pad - 24) * 2, H - cardTop * 2 + 48, 36); cx.fill();
          cx.strokeStyle = "rgba(255,255,255,0.16)"; cx.lineWidth = 2; cx.stroke();

          // Load album cover
          const covUrl = state.motion.hdCover || tr.cover;
          if (covUrl) {
            await new Promise((resolve) => {
              const img = new Image(); img.crossOrigin = "anonymous";
              img.onload = () => {
                cx.save();
                cx.beginPath(); cx.roundRect(pad + 16, cardTop + 16, 150, 150, 22); cx.clip();
                cx.drawImage(img, pad + 16, cardTop + 16, 150, 150);
                cx.restore();
                resolve();
              };
              img.onerror = resolve;
              img.src = covUrl;
            });
          }

          cx.fillStyle = "#ffffff"; cx.font = "800 36px -apple-system,Segoe UI,sans-serif";
          cx.fillText((tr.title || "").slice(0, 32), pad + 190, cardTop + 82);
          cx.fillStyle = "rgba(255,255,255,0.68)"; cx.font = "600 28px -apple-system,Segoe UI,sans-serif";
          cx.fillText((tr.artist || "").slice(0, 38), pad + 190, cardTop + 128);

          // Wrap lyric lines cleanly
          cx.fillStyle = "#ffffff"; cx.font = "800 50px -apple-system,Segoe UI,sans-serif";
          let y = cardTop + 260;
          for (const ln of cardLines) {
            const words = ln.split(" ");
            let row = "";
            for (const w of words) {
              const test = row ? row + " " + w : w;
              if (cx.measureText(test).width > W - pad * 2 - 40) {
                cx.fillText(row, pad + 18, y); y += 64; row = w;
              } else row = test;
            }
            if (row) { cx.fillText(row, pad + 18, y); y += 78; }
          }

          // Footer badge
          cx.fillStyle = "rgba(255,255,255,0.52)"; cx.font = "700 22px -apple-system,Segoe UI,sans-serif";
          cx.fillText(state.lossless.active ? "TAURUS SUITE · LOSSLESS FLAC" : "TAURUS SUITE", pad + 18, H - cardTop - 22);

          cv.toBlob(async (blob) => {
            if (!blob) return;
            try {
              if (window.ClipboardItem && navigator.clipboard?.write) {
                await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
              }
            } catch {}
            const a = document.createElement("a");
            a.href = URL.createObjectURL(blob);
            a.download = `lyric-card-${aspect.replace(":", "x")}-${Date.now()}.png`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 4000);
            Spicetify.showNotification?.(`HD ${aspect} Lyric Card saved (& copied if supported)!`);
          }, "image/png");
        },
      });
    }

    // ---- O5: Instant Multi-Profile Switcher (Audiophile / Gaming / Work / Party / Late Night) ----
    function applyUserProfileMode(mode) {
      local.userProfileMode = mode;
      if (mode === "audiophile") {
        local.themePreset = "taurusGlass"; local.visualizer = true; local.vizMode = "bars";
        local.ambientEnabled = false;
        pushConfig({ ...BASE_DSP_RESET, masterEnabled: true, smartGainEnabled: false, gamingModeEnabled: false, exclusiveMode: true });
      } else if (mode === "gaming") {
        local.themePreset = "amoled"; local.visualizer = false; local.webglMesh = false;
        local.animatedArtwork = false; local.animatedWallpaper = false; local.ambientEnabled = false;
        pushConfig({ ...BASE_DSP_RESET, masterEnabled: true, gamingModeEnabled: true, duckEnabled: true, ramTrimmerEnabled: true });
      } else if (mode === "work") {
        local.themePreset = "appleDark"; local.zenMode = true; local.ambientEnabled = true;
        local.ambientMaster = 0.42; local.ambientLevels.rain = 0.6; local.ambientLevels.brown = 0.35;
        pushConfig({ ...BASE_DSP_RESET, masterEnabled: true, binauralEnabled: true, binauralBeatHz: 14, binauralLevel: 20, gamingModeEnabled: false });
      } else if (mode === "party") {
        local.themePreset = "taurusGlass"; local.visualizer = true; local.vizMode = "mirror";
        local.autoMixEnabled = true; local.autoMixBassSwap = true; local.zenMode = false;
        pushConfig({ ...BASE_DSP_RESET, masterEnabled: true, bassEnabled: true, bassGainDb: 5.5, multibandEnabled: true, multibandDrive: 55, webJamEnabled: true, lanStreamEnabled: true });
      } else if (mode === "latenight") {
        local.themePreset = "amoled"; local.visualizer = false; local.zenMode = true;
        pushConfig({ ...BASE_DSP_RESET, masterEnabled: true, nightModeEnabled: true, nightModeAmount: 78, crossfeedEnabled: true, crossfeedPreset: 0 });
      }
      saveLocalPrefs();
      applyUiTweaks();
      ambientEngine.sync();
      coverEngine.syncVisuals();
      visualizer.sync();
      djTools.ensureAutoMixLoop();
      Spicetify.showNotification?.(`Taurus Mode switched -> ${mode.toUpperCase()}`);
      renderPanel();
    }

    // ---- G1: Global Command Palette (Ctrl+K) ----
    const commandPalette = (() => {
      let el = null;
      function close() { if (el) { el.remove(); el = null; } }
      function getCommands() {
        const cmds = [
          { name: "Toggle Taurus Panel", k: "UI", fn: () => setOpen(!isOpen) },
          { name: "Cinematic Fullscreen (Apple Split-Screen)", k: "Shift+F", fn: () => { local.fullscreenMode = "apple"; saveLocalPrefs(); fullscreenView.setOpen(true); } },
          { name: "Vintage Vinyl Turntable Fullscreen", k: "Deck", fn: () => { local.fullscreenMode = "vinyl"; saveLocalPrefs(); fullscreenView.setOpen(true); } },
          { name: "Vintage CD Jewel Player Fullscreen", k: "Deck", fn: () => { local.fullscreenMode = "cd"; saveLocalPrefs(); fullscreenView.setOpen(true); } },
          { name: "Retro Cassette Deck Fullscreen", k: "Deck", fn: () => { local.fullscreenMode = "cassette"; saveLocalPrefs(); fullscreenView.setOpen(true); } },
          { name: "Classic 3D Cover Flow Navigator", k: "Ctrl+Shift+C", fn: () => librarySocial.coverFlow.open() },
          { name: "Open Multi-Monitor Theater Window", k: "Theater", fn: () => librarySocial.openTheaterPopout() },
          { name: "Toggle Animated Floating Bar (PiP)", k: "PiP", fn: () => floatingPipBar.isOpen() ? floatingPipBar.close() : floatingPipBar.open() },
          { name: "Import AutoEQ / REW Parametric EQ Curve", k: "PEQ", fn: () => openAutoEqPasteModal("AutoEQ / REW") },
          { name: "Toggle Master Audio DSP", k: "DSP", fn: () => pushConfig({ masterEnabled: !state.config.masterEnabled }) },
          { name: "Toggle Karaoke (0% Vocals)", k: "STFT", fn: () => pushConfig({ vocalEnabled: !state.config.vocalEnabled, vocalLevel: 0 }) },
          { name: "Toggle 432 Hz Musical Tuning", k: "Pitch", fn: () => pushConfig({ pitchEnabled: !state.config.pitchEnabled, pitchSemitones: -0.31767 }) },
          { name: "Start Blind ABX Lossless Test", k: "ABX", fn: () => { activeTab = "lossless"; setOpen(true); abx.start(); } },
          { name: "DJ-Set Harmonic Queue Sort (Camelot)", k: "DJ", fn: () => librarySocial.sortQueueHarmonically() },
          { name: "True Shuffle Queue (Fisher-Yates)", k: "DJ", fn: () => djTools.trueShuffleQueue() },
          { name: "Generate HD Lyric Card (1:1 PNG)", k: "Card", fn: () => generateLyricCard("1:1") },
          { name: "Generate HD Lyric Card (9:16 Story)", k: "Card", fn: () => generateLyricCard("9:16") },
          { name: "Open Tap-to-Sync LRC Editor", k: "LRC", fn: () => openTapToSyncEditor() },
          { name: "Universal Playlist Importer (Apple/YT/Deezer)", k: "Import", fn: () => librarySocial.openUniversalImporterModal() },
          { name: "Fix Ghost / Unavailable Tracks in Playlist", k: "Fix", fn: () => librarySocial.fixGhostTracks() },
          { name: "Export Full Account Snapshot Backup", k: "Backup", fn: () => librarySocial.exportFullAccountSnapshot() },
          { name: "Profile: Audiophile Bit-Perfect Mode", k: "Mode", fn: () => applyUserProfileMode("audiophile") },
          { name: "Profile: Gaming Low-RAM Mode", k: "Mode", fn: () => applyUserProfileMode("gaming") },
          { name: "Profile: Work Focus (Ambient + Binaural)", k: "Mode", fn: () => applyUserProfileMode("work") },
          { name: "Profile: Party DJ + Listen Together", k: "Mode", fn: () => applyUserProfileMode("party") },
          { name: "Profile: Late Night Dynamics", k: "Mode", fn: () => applyUserProfileMode("latenight") },
        ];
        for (const hp of AUTOEQ_DB.slice(0, 12)) {
          cmds.push({ name: `AutoEQ: ${hp.name}`, k: "AutoEQ", fn: () => applyAutoEqProfile(hp) });
        }
        for (const dev of state.audioDevices || []) {
          cmds.push({ name: `Switch Audio Output -> ${dev.name}`, k: "Audio", fn: () => librarySocial.switchAudioDevice(dev.id) });
        }
        return cmds;
      }
      function open() {
        if (el) { close(); return; }
        el = document.createElement("div");
        el.id = "taurus-cmd-palette";
        el.style.cssText = "position:fixed;inset:0;z-index:9999999;display:flex;align-items:flex-start;justify-content:center;padding-top:14vh;background:rgba(4,6,12,0.68);backdrop-filter:blur(8px);";
        const box = document.createElement("div");
        box.style.cssText = "width:min(540px,92vw);border-radius:16px;background:rgba(20,22,30,0.98);border:1px solid rgba(255,255,255,0.18);box-shadow:0 24px 64px rgba(0,0,0,0.75);overflow:hidden;color:#fff;";
        ["click", "pointerdown", "keydown", "keyup", "paste", "copy", "contextmenu"].forEach((ev) => box.addEventListener(ev, (e) => e.stopPropagation()));
        el.addEventListener("pointerdown", (e) => { if (e.target === el) close(); });

        const inp = document.createElement("input");
        inp.className = "ts-selectable";
        inp.placeholder = "Taurus Command Palette (Ctrl+K)... search presets, AutoEQ, devices, modes";
        inp.style.cssText = "width:100%;padding:14px 16px;background:transparent;border:none;border-bottom:1px solid rgba(255,255,255,0.12);color:#fff;font-size:14px;outline:none;user-select:text !important;";
        const list = document.createElement("div");
        list.style.cssText = "max-height:360px;overflow-y:auto;padding:6px;";

        const cmds = getCommands();
        let sel = 0, filtered = cmds;
        const draw = () => {
          const q = inp.value.trim().toLowerCase();
          filtered = cmds.filter((c) => !q || c.name.toLowerCase().includes(q) || c.k.toLowerCase().includes(q)).slice(0, 14);
          if (sel >= filtered.length) sel = 0;
          list.innerHTML = "";
          filtered.forEach((c, i) => {
            const row = document.createElement("div");
            row.style.cssText = `display:flex;justify-content:space-between;align-items:center;padding:9px 12px;border-radius:10px;cursor:pointer;font-size:13px;background:${i === sel ? "rgba(30,215,96,0.22)" : "transparent"};`;
            row.innerHTML = `<span>${escHtml(c.name)}</span><span style="font-size:10.5px;opacity:0.6;font-family:monospace">${escHtml(c.k)}</span>`;
            row.onmouseenter = () => { sel = i; draw(); };
            row.onclick = () => { close(); c.fn(); };
            list.appendChild(row);
          });
        };
        inp.oninput = () => { sel = 0; draw(); };
        inp.onkeydown = (e) => {
          if (e.key === "Escape") { e.preventDefault(); close(); }
          else if (e.key === "ArrowDown") { e.preventDefault(); sel = (sel + 1) % Math.max(1, filtered.length); draw(); }
          else if (e.key === "ArrowUp") { e.preventDefault(); sel = (sel - 1 + Math.max(1, filtered.length)) % Math.max(1, filtered.length); draw(); }
          else if (e.key === "Enter" && filtered[sel]) { e.preventDefault(); const fn = filtered[sel].fn; close(); fn(); }
        };
        box.append(inp, list); el.appendChild(box); document.body.appendChild(el);
        draw(); setTimeout(() => inp.focus(), 20);
      }
      return { open, close, isOpen: () => Boolean(el) };
    })();

    return {
      openInputModal, closeModal, parseAutoEqOrRew, AUTOEQ_DB, applyAutoEqProfile, openAutoEqPasteModal,
      searchAutoEqWeb, fetchAndApplyAutoEqWeb, parseAutoEqIndexMarkdown,
      savePerTrackDsp, applyPerTrackDspIfMatched, abx, detectLiveChord, tapTempo, headTracker,
      openTapToSyncEditor, generateLyricCard, applyUserProfileMode, commandPalette,
    };
  })();

  // --- 06_library_social.js ---
  // =========================================================================
  // LIBRARY, DISCOVERY, VISUALS & SYSTEM SUITE (v4.0):
  // - D2 DJ-Set Harmonic Queue Sorter (Camelot Wheel + BPM)
  // - K1 Dynamic Smart Playlists, K2 Ghost Track Fixer, K3 Playlist Set Ops
  // - K5 Universal Playlist Importer, K6 Clean New Releases Radar
  // - K7 52-Week Listening Heatmap SVG, K8 1-5 Star Ratings & Notes
  // - L5 Multi-Monitor Theater Pop-Out Window, L7 Classic 3D Cover Flow (Ctrl+Shift+C)
  // - M4 Quick Windows Audio Output Device Switcher, O2 Full Account Snapshot Backup
  // =========================================================================
  const librarySocial = (() => {
    const CAMELOT_MAJ = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1];
    const CAMELOT_MIN = [5, 12, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10];

    function camelotDistance(a, b) {
      if (!a || !b) return 6;
      const d = Math.abs(a.num - b.num);
      const ring = Math.min(d, 12 - d);
      return ring + (a.mode === b.mode ? 0 : 0.7);
    }

    // ---- D2: DJ-Set Harmonic Queue Sorter (Camelot Wheel + BPM Ramp) ----
    async function sortQueueHarmonically() {
      const q = Spicetify.Queue?.nextTracks || [];
      const tracks = q.map((x) => ({
        uri: x?.contextTrack?.uri || "",
        id: (x?.contextTrack?.uri || "").split(":")[2] || "",
        title: x?.contextTrack?.metadata?.title || "",
      })).filter((x) => x.uri.startsWith("spotify:track:") && x.id).slice(0, 50);
      if (tracks.length < 3) { Spicetify.showNotification?.("Need at least 3 tracks in queue for Harmonic Sort", true); return; }

      try {
        const ids = tracks.map((t) => t.id).join(",");
        const feat = await Spicetify.CosmosAsync.get(`https://api.spotify.com/v1/audio-features?ids=${ids}`);
        const byId = new Map();
        for (const af of feat?.audio_features || []) {
          if (!af?.id) continue;
          const k = typeof af.key === "number" && af.key >= 0 && af.key < 12 ? af.key : 0;
          const num = af.mode === 1 ? CAMELOT_MAJ[k] : CAMELOT_MIN[k];
          byId.set(af.id, { bpm: af.tempo || 120, num, mode: af.mode === 1 ? "B" : "A", energy: af.energy || 0.5 });
        }
        const pool = tracks.map((t) => ({ ...t, af: byId.get(t.id) || { bpm: 120, num: 8, mode: "A", energy: 0.5 } }));
        // Greedy nearest-neighbor minimizing Camelot wheel jump + BPM delta
        pool.sort((a, b) => a.af.bpm - b.af.bpm);
        const ordered = [pool.shift()];
        while (pool.length) {
          const cur = ordered[ordered.length - 1].af;
          let bestI = 0, bestCost = 1e9;
          for (let i = 0; i < pool.length; i++) {
            const c = pool[i].af;
            const cost = camelotDistance(cur, c) * 14 + Math.abs(c.bpm - cur.bpm) * 0.45 + Math.abs(c.energy - cur.energy) * 8;
            if (cost < bestCost) { bestCost = cost; bestI = i; }
          }
          ordered.push(pool.splice(bestI, 1)[0]);
        }
        if (Spicetify.Platform?.PlayerAPI?.clearQueue) await Spicetify.Platform.PlayerAPI.clearQueue();
        await Spicetify.addToQueue(ordered.map((x) => ({ uri: x.uri })));
        Spicetify.showNotification?.(`DJ-Set Sort: ${ordered.length} tracks ordered harmonically (Camelot + BPM)`);
      } catch {
        Spicetify.showNotification?.("Audio Features API unavailable in this Spotify session", true);
      }
    }

    // ---- K1: Dynamic Smart Playlists by Rules ----
    async function runSmartPlaylistRules({ minRating = 0, tag = "", minDur = 0, maxDur = 0, onlyLossless = false, name = "Taurus Smart Mix" }) {
      const items = await playlistTools.getActivePlaylistTracks(true);
      const log = playStats.loadLog();
      const poolMap = new Map();
      for (const it of items) poolMap.set(it.uri, it);
      for (const e of log) {
        if (e.uri && !poolMap.has(e.uri)) {
          poolMap.set(e.uri, { uri: e.uri, title: e.title, artist: e.artist, durationSec: e.durSec || 180 });
        }
      }
      const wantTag = (tag || "").trim().toLowerCase().replace(/^#/, "");
      const matched = [];
      for (const tr of poolMap.values()) {
        if (!tr.uri?.startsWith("spotify:track:")) continue;
        if (minRating > 0 && (local.ratings?.[tr.uri]?.stars || 0) < minRating) continue;
        if (wantTag && !(local.trackTags?.[tr.uri]?.tags || []).includes(wantTag)) continue;
        if (minDur > 0 && (tr.durationSec || 0) < minDur) continue;
        if (maxDur > 0 && (tr.durationSec || 0) > maxDur) continue;
        if (onlyLossless && !losslessMgr.findLocalMatch({ rawTitle: tr.title, artist: tr.artist, durationSec: tr.durationSec })) continue;
        matched.push(tr);
      }
      if (!matched.length) { Spicetify.showNotification?.("No tracks matched your Smart Playlist rules", true); return; }
      const uris = matched.slice(0, 100).map((t) => t.uri);
      try {
        const me = await Spicetify.CosmosAsync.get("https://api.spotify.com/v1/me");
        if (me?.id) {
          const pl = await Spicetify.CosmosAsync.post(`https://api.spotify.com/v1/users/${me.id}/playlists`, {
            name: name || "Taurus Smart Playlist", description: "Generated by Taurus Suite v4.0 Smart Rules", public: false,
          });
          if (pl?.id) {
            await Spicetify.CosmosAsync.post(`https://api.spotify.com/v1/playlists/${pl.id}/tracks`, { uris });
            Spicetify.showNotification?.(`Created Smart Playlist "${name}" (${uris.length} tracks)`);
            return;
          }
        }
      } catch {}
      await Spicetify.addToQueue(uris.slice(0, 50).map((uri) => ({ uri })));
      Spicetify.showNotification?.(`Queued ${Math.min(50, uris.length)} tracks from Smart Rules`);
    }

    // ---- K2: Ghost / Unavailable Track Fixer ----
    async function fixGhostTracks() {
      const plUri = playlistTools.activePlaylistUri();
      if (!plUri) { Spicetify.showNotification?.("Open one of your playlists first", true); return; }
      const items = await playlistTools.getPlaylistTracksByUri(plUri);
      const ghosts = items.filter((it) => !it.isPlayable && it.title);
      if (!ghosts.length) { Spicetify.showNotification?.("No greyed-out / unavailable tracks found in this playlist!"); return; }

      Spicetify.showNotification?.(`Scanning replacements for ${ghosts.length} unavailable track(s)...`);
      let fixed = 0;
      const toRemove = [], toAdd = [];
      for (const g of ghosts.slice(0, 25)) {
        try {
          const q = encodeURIComponent(`track:${g.title} artist:${(g.artist || "").split(",")[0]}`);
          const res = await Spicetify.CosmosAsync.get(`https://api.spotify.com/v1/search?q=${q}&type=track&limit=3`);
          const rep = (res?.tracks?.items || []).find((t) => t?.uri && t.uri !== g.uri && t.is_playable !== false);
          if (rep) {
            toRemove.push({ uri: g.uri, uid: g.uid });
            toAdd.push(rep.uri);
            fixed++;
          }
        } catch {}
      }
      if (!fixed) { Spicetify.showNotification?.("Could not find playable catalog replacements", true); return; }
      try {
        await Spicetify.Platform.PlaylistAPI.add(plUri, toAdd, { after: "end" });
        await Spicetify.Platform.PlaylistAPI.remove(plUri, toRemove);
        Spicetify.showNotification?.(`Ghost Fixer: replaced ${fixed} unavailable track(s)!`);
      } catch {
        Spicetify.showNotification?.("No edit permission for this playlist", true);
      }
    }

    // ---- K3: Playlist Set Operations (Merge / Intersect / Diff) ----
    async function runPlaylistSetOp(op, uriA, uriB, newName) {
      const [a, b] = await Promise.all([playlistTools.getPlaylistTracksByUri(uriA), playlistTools.getPlaylistTracksByUri(uriB)]);
      const setB = new Set(b.map((x) => x.uri));
      let result = [];
      if (op === "merge") {
        const seen = new Set();
        for (const it of [...a, ...b]) { if (!seen.has(it.uri)) { seen.add(it.uri); result.push(it.uri); } }
      } else if (op === "intersect") {
        result = [...new Set(a.filter((x) => setB.has(x.uri)).map((x) => x.uri))];
      } else {
        result = [...new Set(a.filter((x) => !setB.has(x.uri)).map((x) => x.uri))];
      }
      if (!result.length) { Spicetify.showNotification?.("Set operation resulted in 0 tracks", true); return; }
      try {
        const me = await Spicetify.CosmosAsync.get("https://api.spotify.com/v1/me");
        const pl = await Spicetify.CosmosAsync.post(`https://api.spotify.com/v1/users/${me.id}/playlists`, {
          name: newName || `Taurus ${op.toUpperCase()}`, public: false,
        });
        for (let i = 0; i < result.length; i += 100) {
          await Spicetify.CosmosAsync.post(`https://api.spotify.com/v1/playlists/${pl.id}/tracks`, { uris: result.slice(i, i + 100) });
        }
        Spicetify.showNotification?.(`Created "${pl.name}" with ${result.length} tracks (${op})`);
      } catch {
        await Spicetify.addToQueue(result.slice(0, 50).map((uri) => ({ uri })));
        Spicetify.showNotification?.(`Queued ${Math.min(50, result.length)} tracks (${op})`);
      }
    }

    function openPlaylistSetOpsModal() {
      const curPl = playlistTools.activePlaylistUri() || "";
      studioPro.openInputModal({
        title: "Playlist Set Operations (Merge / Intersect / Subtract)",
        hint: "Format: op | playlistUrlA | playlistUrlB | NewName  (op = merge, intersect, or diff)",
        placeholder: `merge | ${curPl || "spotify:playlist:..."} | https://open.spotify.com/playlist/... | Combined Mix`,
        initialValue: curPl ? `merge | ${curPl} | ` : "",
        okLabel: "Execute Set Op",
        onConfirm: (val) => {
          const parts = val.split("|").map((s) => s.trim());
          const normPl = (s) => {
            const m = String(s || "").match(/([A-Za-z0-9]{22})/);
            return m ? `spotify:playlist:${m[1]}` : "";
          };
          const op = (parts[0] || "merge").toLowerCase();
          const pA = normPl(parts[1]), pB = normPl(parts[2]);
          if (!pA || !pB) { Spicetify.showNotification?.("Provide two valid Spotify playlist links or URIs", true); return; }
          runPlaylistSetOp(op, pA, pB, parts[3] || `Taurus ${op}`);
        },
      });
    }

    // ---- K5: Universal Playlist Importer (Apple Music / Deezer / YouTube / SoundCloud / Plain Text) ----
    function openUniversalImporterModal() {
      studioPro.openInputModal({
        title: "Universal Playlist Importer (Apple Music / Deezer / YouTube / SoundCloud / Text)",
        hint: "Paste a public playlist URL OR lines of 'Artist - Track' text:",
        placeholder: "https://music.apple.com/... OR\nDaft Punk - Digital Love\nRadiohead - Reckoner",
        multiline: true,
        allowFile: true,
        okLabel: "Import to Spotify",
        onConfirm: async (raw) => {
          const s = raw.trim();
          if (!s) return;
          const isUrl = /^https?:\/\//i.test(s) && !s.includes("\n");
          let parsedTracks = [];
          if (state.slsk.available) {
            try {
              const res = await fetch(`${SLSK_API}/import/parse-url`, {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify(isUrl ? { url: s } : { text: s }),
              });
              const d = await res.json();
              if (d.ok && Array.isArray(d.tracks)) parsedTracks = d.tracks;
              else if (d.error) Spicetify.showNotification?.(d.error, true);
            } catch {}
          } else if (!isUrl) {
            parsedTracks = s.split(/\r?\n/).map((ln) => {
              const p = ln.replace(/^\d+[\.\)]\s*/, "").split(/\s+[-—]\s+/);
              return p.length >= 2 ? { artist: p[0].trim(), title: p.slice(1).join(" - ").trim() } : { artist: "", title: ln.trim() };
            }).filter((x) => x.title);
          }
          if (!parsedTracks.length) { Spicetify.showNotification?.("No tracks extracted (install Python helper for URL scraping)", true); return; }

          Spicetify.showNotification?.(`Matching ${parsedTracks.length} tracks on Spotify...`);
          const foundUris = [];
          for (const t of parsedTracks.slice(0, 60)) {
            try {
              const q = encodeURIComponent(`${t.artist} ${t.title}`.trim());
              const r = await Spicetify.CosmosAsync.get(`https://api.spotify.com/v1/search?q=${q}&type=track&limit=1`);
              const u = r?.tracks?.items?.[0]?.uri;
              if (u) foundUris.push(u);
            } catch {}
          }
          if (!foundUris.length) { Spicetify.showNotification?.("No tracks matched on Spotify", true); return; }
          try {
            const me = await Spicetify.CosmosAsync.get("https://api.spotify.com/v1/me");
            const pl = await Spicetify.CosmosAsync.post(`https://api.spotify.com/v1/users/${me.id}/playlists`, {
              name: `Imported Playlist (${new Date().toLocaleDateString()})`, public: false,
            });
            await Spicetify.CosmosAsync.post(`https://api.spotify.com/v1/playlists/${pl.id}/tracks`, { uris: foundUris });
            Spicetify.showNotification?.(`Imported ${foundUris.length}/${parsedTracks.length} tracks into "${pl.name}"!`);
          } catch {
            await Spicetify.addToQueue(foundUris.map((uri) => ({ uri })));
            Spicetify.showNotification?.(`Queued ${foundUris.length} imported tracks!`);
          }
        },
      });
    }

    // ---- K6: Clean New Releases Radar (Followed Artists, filtered) ----
    let cachedReleases = [];
    async function fetchCleanNewReleases(albumsOnly = false) {
      try {
        const fol = await Spicetify.CosmosAsync.get("https://api.spotify.com/v1/me/following?type=artist&limit=25");
        const artists = fol?.artists?.items || [];
        const groups = albumsOnly ? "album" : "album,single";
        const out = [];
        const cutoff = Date.now() - 45 * 86400000;
        for (const a of artists.slice(0, 18)) {
          try {
            const r = await Spicetify.CosmosAsync.get(`https://api.spotify.com/v1/artists/${a.id}/albums?include_groups=${groups}&limit=3`);
            for (const alb of r?.items || []) {
              const ts = Date.parse(alb.release_date || "");
              if (!Number.isFinite(ts) || ts < cutoff) continue;
              if (/\b(sped up|slowed|instrumental|karaoke|commentary)\b/i.test(alb.name || "")) continue;
              out.push({
                uri: alb.uri, name: alb.name, artist: a.name, date: alb.release_date,
                type: alb.album_type, cover: alb.images?.[0]?.url || "", ts,
              });
            }
          } catch {}
        }
        out.sort((a, b) => b.ts - a.ts);
        cachedReleases = out.slice(0, 20);
        return cachedReleases;
      } catch {
        return [];
      }
    }

    // ---- K7: 52-Week Annual Listening Heatmap SVG ----
    function renderHeatmapSvg(byDayMap) {
      const today = new Date();
      const cells = [];
      const maxDay = Math.max(4, ...Array.from(byDayMap.values()));
      for (let w = 0; w < 36; w++) {
        for (let d = 0; d < 7; d++) {
          const daysAgo = (35 - w) * 7 + (6 - d);
          const dt = new Date(today.getTime() - daysAgo * 86400000);
          const dk = dt.toISOString().slice(0, 10);
          const cnt = byDayMap.get(dk) || 0;
          const intensity = cnt === 0 ? 0 : Math.min(1, 0.25 + (cnt / maxDay) * 0.75);
          const fill = cnt === 0 ? "rgba(255,255,255,0.07)" : `rgba(30,215,96,${intensity.toFixed(2)})`;
          cells.push(`<rect x="${w * 11}" y="${d * 11}" width="9" height="9" rx="2" fill="${fill}"><title>${dk}: ${cnt} plays</title></rect>`);
        }
      }
      return `<svg viewBox="0 0 ${36 * 11} ${7 * 11}" style="width:100%;height:auto;display:block">${cells.join("")}</svg>`;
    }

    // ---- K8: 1-5 Star Ratings & Private Track Notes ----
    function setTrackRating(uri, stars) {
      if (!uri) return;
      const cur = local.ratings[uri] || { stars: 0, note: "" };
      cur.stars = cur.stars === stars ? 0 : stars;
      local.ratings[uri] = cur;
      saveLocalPrefs();
      safeRenderPanel();
    }

    function editTrackNote(uri) {
      if (!uri) return;
      const cur = local.ratings[uri] || { stars: 0, note: "" };
      studioPro.openInputModal({
        title: "Private Track Note",
        hint: "Saved locally with your track rating (included in backups).",
        initialValue: cur.note || "",
        multiline: true,
        okLabel: "Save Note",
        onConfirm: (txt) => {
          cur.note = txt.trim();
          local.ratings[uri] = cur;
          saveLocalPrefs();
          renderPanel();
        },
      });
    }

    // ---- L5: Multi-Monitor Theater Mode Pop-Out Window ----
    let theaterWin = null, theaterTimer = null;
    function closeTheaterPopout() {
      if (theaterTimer) { clearInterval(theaterTimer); theaterTimer = null; }
      if (theaterWin && !theaterWin.closed) { try { theaterWin.close(); } catch {} }
      theaterWin = null;
      visualizer.sync();
    }

    function openTheaterPopout() {
      closeTheaterPopout();
      theaterWin = window.open("", "TaurusTheater", "width=1180,height=720,menubar=no,toolbar=no,location=no,status=no");
      if (!theaterWin) { Spicetify.showNotification?.("Pop-out blocked by browser window policy", true); return; }
      theaterWin.document.title = "Taurus Theater — Multi-Monitor Stage";
      theaterWin.document.head.innerHTML = `<style>
        *{box-sizing:border-box;margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
        body{background:#070910;color:#fff;height:100vh;overflow:hidden;display:flex;align-items:center;justify-content:center}
        .bg{position:fixed;inset:-40px;background-size:cover;background-position:center;filter:blur(54px) saturate(180%) brightness(0.4);z-index:0}
        .stage{position:relative;z-index:2;width:90vw;max-width:1280px;display:grid;grid-template-columns:380px 1fr;gap:56px;align-items:center}
        .art{width:380px;height:380px;border-radius:20px;overflow:hidden;position:relative;box-shadow:0 30px 80px rgba(0,0,0,0.65);border:1px solid rgba(255,255,255,0.14)}
        .art img,.art video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
        .t{font-size:28px;font-weight:800;margin-top:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .a{font-size:17px;color:rgba(255,255,255,0.68);margin-top:4px}
        .ly{font-size:40px;font-weight:800;line-height:1.25;text-shadow:0 4px 28px rgba(0,0,0,0.4)}
        .ly-sub{font-size:20px;color:#93c5fd;margin-top:14px}
        .viz{position:fixed;left:0;right:0;bottom:0;width:100vw;height:68px;z-index:2;opacity:0.85}
      </style>`;
      theaterWin.document.body.innerHTML = `
        <div class="bg" id="tt-bg"></div>
        <div class="stage">
          <div>
            <div class="art"><img id="tt-img" src=""/><video id="tt-vid" autoplay loop muted playsinline style="display:none"></video></div>
            <div class="t" id="tt-t">Taurus Theater</div>
            <div class="a" id="tt-a"></div>
          </div>
          <div>
            <div class="ly" id="tt-ly">Waiting for lyrics...</div>
            <div class="ly-sub" id="tt-sub"></div>
          </div>
        </div>
        <canvas class="viz" id="tt-viz" width="960" height="68"></canvas>
      `;
      let lastV = "";
      const tick = () => {
        if (!theaterWin || theaterWin.closed) { closeTheaterPopout(); return; }
        const d = theaterWin.document;
        const tr = getCurrentTrack();
        const mot = coverEngine.getMotion();
        if (tr) {
          d.getElementById("tt-t").textContent = tr.title || "Spotify";
          d.getElementById("tt-a").textContent = `${tr.artist}${tr.album ? " — " + tr.album : ""}`;
          const cov = mot.hdCover || tr.cover || "";
          if (cov) {
            d.getElementById("tt-img").src = cov;
            d.getElementById("tt-bg").style.backgroundImage = `url(${JSON.stringify(cov)})`;
          }
          const v = d.getElementById("tt-vid");
          const wantV = local.animatedArtwork ? (mot.squareMp4 || mot.tallMp4) : "";
          if (wantV && lastV !== wantV) { lastV = wantV; v.src = wantV; v.style.display = "block"; v.play().catch(() => {}); }
          else if (!wantV && lastV) { lastV = ""; v.pause(); v.style.display = "none"; }
        }
        const all = lyricsEngine.getLines(), idx = lyricsEngine.getActiveIdx();
        const cur = idx >= 0 ? all[idx] : null;
        d.getElementById("tt-ly").textContent = cur ? cur.text : (tr ? tr.title : "");
        d.getElementById("tt-sub").textContent = cur ? (cur.trans || cur.rom || "") : "";
      };
      tick();
      theaterTimer = setInterval(tick, 350);
      theaterWin.addEventListener("beforeunload", closeTheaterPopout);
      visualizer.sync();
    }

    function drawTheaterViz(bands) {
      if (!theaterWin || theaterWin.closed) return;
      const cv = theaterWin.document.getElementById("tt-viz");
      if (!cv) return;
      const cx = cv.getContext("2d");
      cx.clearRect(0, 0, cv.width, cv.height);
      const w = cv.width / 32;
      cx.fillStyle = "rgba(30,215,96,0.72)";
      for (let i = 0; i < 32; i++) {
        const bh = Math.max(3, (bands[i] || 0) * (cv.height - 6));
        cx.fillRect(i * w + 4, cv.height - bh, Math.max(6, w - 8), bh);
      }
    }

    // ---- L7: Classic 3D Cover Flow Navigator (Ctrl+Shift+C) ----
    const coverFlow = (() => {
      let el = null, items = [], active = 0;
      function close() { if (el) { el.remove(); el = null; } }
      async function open() {
        if (el) { close(); return; }
        items = [];
        try {
          const r = await Spicetify.CosmosAsync.get("https://api.spotify.com/v1/me/playlists?limit=30");
          for (const p of r?.items || []) {
            if (p?.images?.[0]?.url) items.push({ name: p.name, sub: `${p.tracks?.total || 0} tracks`, uri: p.uri, cover: p.images[0].url });
          }
        } catch {}
        try {
          const albs = await Spicetify.CosmosAsync.get("https://api.spotify.com/v1/me/albums?limit=24");
          for (const a of albs?.items || []) {
            const alb = a?.album;
            if (alb?.images?.[0]?.url) items.push({ name: alb.name, sub: (alb.artists || []).map((x) => x.name).join(", "), uri: alb.uri, cover: alb.images[0].url });
          }
        } catch {}
        if (!items.length) {
          const cur = getCurrentTrack();
          if (cur?.cover) items.push({ name: cur.album || cur.title, sub: cur.artist, uri: cur.albumUri || cur.uri, cover: cur.cover });
        }
        if (!items.length) { Spicetify.showNotification?.("No albums or playlists loaded for Cover Flow", true); return; }

        active = Math.floor(items.length / 2);
        el = document.createElement("div");
        el.id = "taurus-coverflow";
        el.style.cssText =
          "position:fixed;inset:0;z-index:9999998;background:radial-gradient(ellipse at 50% 42%,#1a1f2e,#05060a 78%);" +
          "display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff;user-select:none;";
        el.innerHTML = `
          <div style="position:absolute;top:22px;right:26px;display:flex;gap:8px;align-items:center">
            <span style="font-size:12px;opacity:0.65">←/→ or Scroll · Click center to Play · ESC to close</span>
            <button id="tcf-x" class="ts-btn">✕ Close</button>
          </div>
          <div id="tcf-stage" style="position:relative;width:100vw;height:420px;perspective:1150px;overflow:hidden;display:flex;align-items:center;justify-content:center"></div>
          <div id="tcf-title" style="font-size:24px;font-weight:800;margin-top:16px"></div>
          <div id="tcf-sub" style="font-size:15px;opacity:0.68;margin-top:4px"></div>
        `;
        document.body.appendChild(el);
        el.querySelector("#tcf-x").onclick = close;
        const stage = el.querySelector("#tcf-stage");
        const cards = items.map((it, i) => {
          const c = document.createElement("div");
          c.style.cssText =
            "position:absolute;width:290px;height:290px;border-radius:14px;overflow:hidden;cursor:pointer;" +
            "box-shadow:0 26px 64px rgba(0,0,0,0.75);border:1px solid rgba(255,255,255,0.16);" +
            "transition:transform 320ms cubic-bezier(0.22,1,0.36,1), opacity 260ms ease;";
          c.innerHTML = `<img src="${escHtml(it.cover)}" style="width:100%;height:100%;object-fit:cover;display:block"/>`;
          c.onclick = () => {
            if (i === active) {
              try { Spicetify.Player.playUri(it.uri); } catch {}
              close();
            } else { active = i; layout(); }
          };
          stage.appendChild(c);
          return c;
        });

        const layout = () => {
          cards.forEach((c, i) => {
            const off = i - active;
            const abs = Math.abs(off);
            if (abs > 6) { c.style.opacity = "0"; c.style.pointerEvents = "none"; return; }
            c.style.pointerEvents = "auto";
            const tx = off === 0 ? 0 : (off > 0 ? 180 + off * 96 : -180 + off * 96);
            const tz = off === 0 ? 90 : -110 - abs * 30;
            const ry = off === 0 ? 0 : (off > 0 ? -52 : 52);
            c.style.transform = `translateX(${tx}px) translateZ(${tz}px) rotateY(${ry}deg)`;
            c.style.zIndex = String(100 - abs);
            c.style.opacity = String(Math.max(0.18, 1 - abs * 0.16));
          });
          el.querySelector("#tcf-title").textContent = items[active]?.name || "";
          el.querySelector("#tcf-sub").textContent = items[active]?.sub || "";
        };

        el.addEventListener("wheel", (e) => {
          e.preventDefault();
          active = Math.max(0, Math.min(items.length - 1, active + (e.deltaY > 0 ? 1 : -1)));
          layout();
        }, { passive: false });
        const onKey = (e) => {
          if (!el) { window.removeEventListener("keydown", onKey, true); return; }
          if (e.key === "Escape") { e.preventDefault(); close(); window.removeEventListener("keydown", onKey, true); }
          else if (e.key === "ArrowRight") { e.preventDefault(); active = Math.min(items.length - 1, active + 1); layout(); }
          else if (e.key === "ArrowLeft") { e.preventDefault(); active = Math.max(0, active - 1); layout(); }
          else if (e.key === "Enter") { e.preventDefault(); try { Spicetify.Player.playUri(items[active].uri); } catch {} close(); window.removeEventListener("keydown", onKey, true); }
        };
        window.addEventListener("keydown", onKey, true);
        layout();
      }
      return { open, close, isOpen: () => Boolean(el) };
    })();

    // ---- O2: Full Account Snapshot Backup ----
    async function exportFullAccountSnapshot() {
      Spicetify.showNotification?.("Building Full Account Snapshot...");
      const snap = {
        taurusSuiteVersion: TAURUS_VER,
        exportedAt: new Date().toISOString(),
        dspConfig: state.config,
        localPrefs: { ...local, rgb: { ...local.rgb, hueKey: "" } },
        playLogCount: playStats.loadLog().length,
        likedTracks: [], playlists: [], followedArtists: [],
      };
      try {
        const likes = await Spicetify.CosmosAsync.get("https://api.spotify.com/v1/me/tracks?limit=50");
        snap.likedTracks = (likes?.items || []).map((x) => ({ uri: x.track?.uri, name: x.track?.name, artist: (x.track?.artists || []).map((a) => a.name).join(", ") }));
      } catch {}
      try {
        const pls = await Spicetify.CosmosAsync.get("https://api.spotify.com/v1/me/playlists?limit=50");
        for (const p of pls?.items || []) {
          const trs = await playlistTools.getPlaylistTracksByUri(p.uri);
          snap.playlists.push({ name: p.name, uri: p.uri, tracks: trs.map((t) => ({ uri: t.uri, title: t.title, artist: t.artist })) });
        }
      } catch {}
      try {
        const fol = await Spicetify.CosmosAsync.get("https://api.spotify.com/v1/me/following?type=artist&limit=50");
        snap.followedArtists = (fol?.artists?.items || []).map((a) => ({ id: a.id, name: a.name }));
      } catch {}
      const blob = new Blob([JSON.stringify(snap, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `taurus-full-account-snapshot-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      Spicetify.showNotification?.(`Snapshot exported: ${snap.playlists.length} playlists + ${snap.likedTracks.length} likes + full config!`);
    }

    // ---- M4: Quick Windows Audio Output Device Switcher ----
    async function refreshAudioDevices() {
      if (!state.connected) return [];
      try {
        const r = await fetch(`${API}/api/audio/devices`, { cache: "no-store" });
        if (r.ok) {
          const d = await r.json();
          if (Array.isArray(d.devices)) state.audioDevices = d.devices;
        }
      } catch {}
      return state.audioDevices;
    }

    async function switchAudioDevice(deviceId) {
      if (!state.connected || !deviceId) return;
      try {
        const r = await fetch(`${API}/api/audio/device`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: deviceId }),
        });
        if (r.ok) {
          Spicetify.showNotification?.("Switched Windows Audio Output Device");
          setTimeout(() => { refreshAudioDevices(); fetchState(true); }, 600);
        } else Spicetify.showNotification?.("Failed to switch audio device", true);
      } catch {}
    }

    return {
      sortQueueHarmonically, runSmartPlaylistRules, fixGhostTracks, openPlaylistSetOpsModal,
      openUniversalImporterModal, fetchCleanNewReleases, getCachedReleases: () => cachedReleases,
      renderHeatmapSvg, setTrackRating, editTrackNote, openTheaterPopout, closeTheaterPopout,
      drawTheaterViz, isTheaterOpen: () => Boolean(theaterWin && !theaterWin.closed),
      coverFlow, exportFullAccountSnapshot, refreshAudioDevices, switchAudioDevice,
    };
  })();

  // --- 04_ui_panel.js ---
  // =========================================================================
  // 8-TAB LIQUID GLASS CONTROL PANEL UI (v4.0 — Copy/Paste Safe, Scroll-Safe)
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
    if (c.stemsEnabled) out.push("4-Stem");
    else if (c.vocalEnabled) out.push(c.vocalLevel < 50 ? "Karaoke" : c.vocalLevel > 150 ? "Acapella" : "Vocal");
    if (c.pitchEnabled) out.push("Pitch");
    if (c.peqEnabled) out.push("AutoEQ");
    if (c.spatialEnabled || c.headTrackEnabled) out.push(c.headTrackEnabled ? "HeadTrack" : "Spatial");
    if (c.crossfeedEnabled) out.push("BS2B");
    if (c.bassEnabled || c.subBassEnabled) out.push("Bass");
    if (c.eqEnabled) out.push("EQ");
    if (c.lofiEnabled) out.push("Vintage");
    if (c.pan8DEnabled) out.push("8D");
    if (c.convolverEnabled && c.convolverFile) out.push("HRIR");
    if (local.ambientEnabled) out.push("Ambient");
    if (c.binauralEnabled) out.push("Binaural");
    if (local.autoMixEnabled) out.push("AutoMix");
    if (c.webJamEnabled) out.push("Jam");
    return out;
  }

  function syncButton() {
    if (!playbarBtn) return;
    const active = activeFeatureNames();
    playbarBtn.active = Boolean(state.lossless.active || (state.connected && state.config.masterEnabled && active.length > 0) || local.ambientEnabled);
    playbarBtn.label = state.connected
      ? `Taurus Audio Suite v4.0 (${active.length ? active.join(" · ") : "Off"})`
      : "Taurus Suite v4.0 (Standalone Spicetify Mode)";
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent = `
      #${PANEL_ID} {
        position:fixed; right:18px; bottom:92px; width:496px; max-height:82vh;
        display:none; flex-direction:column; overflow:hidden; box-sizing:border-box;
        border-radius:20px; color:#f5f5f7; z-index:999999; user-select:none;
        font-family:var(--encore-body-font-stack,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);
        background:linear-gradient(155deg,rgba(24,26,34,0.95),rgba(11,12,17,0.98));
        backdrop-filter:blur(18px) saturate(160%); -webkit-backdrop-filter:blur(18px) saturate(160%);
        border:1px solid rgba(255,255,255,0.14);
        box-shadow:0 24px 64px rgba(0,0,0,0.68), inset 0 1px 0 rgba(255,255,255,0.14);
      }
      #${PANEL_ID} *, .ts-modal * { box-sizing:border-box; }
      /* Re-enable native text selection & copy/paste inside every input/textarea/select! */
      #${PANEL_ID} input, #${PANEL_ID} textarea, #${PANEL_ID} select, .ts-modal input, .ts-modal textarea, .ts-selectable {
        user-select:text !important; -webkit-user-select:text !important;
      }
      #${PANEL_ID} select option, .ts-modal select option { background:#14161e; color:#f5f5f7; }
      #${PANEL_ID}.open { display:flex; animation:tsFade 130ms ease-out; }
      @keyframes tsFade { from { opacity:0; transform:translateY(8px) scale(0.985);} to { opacity:1; transform:none; } }
      .ts-head { display:flex; align-items:center; justify-content:space-between; padding:12px 16px 8px; gap:8px; }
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
      .ts-grid2 { display:grid; grid-template-columns:repeat(2,1fr); gap:5px; }
      .ts-grid3 { display:grid; grid-template-columns:repeat(3,1fr); gap:5px; }
      .ts-grid4 { display:grid; grid-template-columns:repeat(4,1fr); gap:5px; }
      .ts-grid5 { display:grid; grid-template-columns:repeat(5,1fr); gap:4px; }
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
      .ts-sel-input { width:100%; padding:6px 9px; border-radius:8px; background:rgba(0,0,0,0.44); border:1px solid rgba(255,255,255,0.15); color:#fff; font-size:12px; outline:none; }
      .ts-url { font-family:monospace; font-size:11.5px; padding:6px 9px; border-radius:8px; background:rgba(30,215,96,0.13); border:1px solid rgba(30,215,96,0.36); color:#d8ffe5; word-break:break-all; cursor:pointer; }
      .ts-prog { width:100%; height:6px; border-radius:99px; background:rgba(255,255,255,0.12); overflow:hidden; }
      .ts-prog-bar { height:100%; background:linear-gradient(90deg,#1ed760,#38bdf8); transition:width 200ms; }
      .ts-ll-item { display:flex; align-items:center; justify-content:space-between; gap:6px; padding:6px 8px; border-radius:9px; background:rgba(255,255,255,0.045); border:1px solid rgba(255,255,255,0.07); }
      .ts-ll-item.active { border-color:var(--spice-button,#1ed760); background:rgba(30,215,96,0.12); }
      .ts-ll-name { font-size:11.5px; font-weight:600; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:210px; }
      .ts-ll-meta { font-size:10px; color:rgba(255,255,255,0.54); }
      .ts-foot { display:flex; align-items:center; justify-content:space-between; padding:8px 15px 11px; border-top:1px solid rgba(255,255,255,0.09); font-size:10.5px; color:rgba(255,255,255,0.54); }
      .ts-banner { padding:8px 10px; border-radius:10px; background:rgba(245,158,11,0.14); border:1px solid rgba(245,158,11,0.38); font-size:11px; color:#fde68a; line-height:1.35; }
      .ts-study-w { cursor:pointer; border-radius:4px; padding:0 1px; }
      .ts-study-w:hover { background:rgba(56,189,248,0.28); text-decoration:underline; }
      .ts-spec-bar { display:flex; align-items:flex-end; gap:2px; height:32px; padding:4px; border-radius:8px; background:rgba(0,0,0,0.36); }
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

  function buildPanel() {
    if (panelEl) return panelEl;
    panelEl = document.createElement("div");
    panelEl.id = PANEL_ID;
    // Protect inputs/textareas inside panel from Spotify's global keyboard/clipboard/contextmenu hijacking!
    ["click", "pointerdown", "mousedown"].forEach((ev) => panelEl.addEventListener(ev, (e) => e.stopPropagation()));
    ["keydown", "keyup", "keypress", "paste", "copy", "cut", "contextmenu"].forEach((ev) => {
      panelEl.addEventListener(ev, (e) => {
        if (e.target && /^(INPUT|TEXTAREA|SELECT)$/i.test(e.target.tagName)) e.stopPropagation();
      });
    });
    document.body.appendChild(panelEl);
    // Close on pointerdown outside panel (never closes when dragging a text selection outside panel bounds!).
    document.addEventListener("pointerdown", (e) => {
      if (!isOpen) return;
      if (panelEl.contains(e.target) || playbarBtn?.element?.contains?.(e.target)) return;
      if (e.target?.closest?.(".ts-modal, #taurus-cmd-palette")) return;
      setOpen(false);
    });
    return panelEl;
  }

  let dossierPreview = null;
  let spectralPreview = null;
  let historyQuery = "";
  let autoEqSearch = "";
  let autoEqWebResults = [];
  let autoEqWebStatus = "Search 8,850+ official AutoEQ headphone & IEM profiles online";
  let autoEqSearchTimer = null;
  let updateStatus = "";
  let updateAvailable = false;
  let jamChatMessages = [];
  let jamChatDraft = "";

  async function refreshJamChat() {
    if (!state.connected || !state.config.webJamEnabled) return;
    try {
      const r = await fetch(`${API}/api/jam/chat`);
      if (r.ok) {
        const j = await r.json();
        jamChatMessages = Array.isArray(j.messages) ? j.messages.slice(-12) : [];
      }
    } catch {}
  }

  function renderPanel(resetScroll = false) {
    buildPanel();
    const prevScroll = resetScroll ? 0 : (panelEl.querySelector(".ts-body")?.scrollTop || 0);
    const c = state.config, t = state.telemetry, ll = state.lossless, sys = state.system;
    panelEl.innerHTML = "";

    // Header
    const head = document.createElement("div"); head.className = "ts-head";
    const hLeft = document.createElement("div");
    const statusLabel = !state.connected
      ? "Standalone Spicetify Mode (install native engine for WASAPI/CoreAudio DSP)"
      : t.hookInstalled && t.framesProcessed > 0
        ? `${t.exclusiveActive ? "EXCLUSIVE" : "WASAPI"} · ${(t.sampleRate / 1000).toFixed(t.sampleRate % 1000 ? 1 : 0)} kHz/${t.bitsPerSample}b · ${t.lastProcessUs} µs${sys.duckingActive ? " · DUCK" : ""}`
        : `WASAPI v${TAURUS_VER} ready`;
    const llBadge = ll.active ? `<span class="ts-badge-ll">LOSSLESS ${ll.fileBitDepth || 16}b/${Math.round((ll.fileSampleRate || 44100) / 1000)}k</span>` : "";
    const recBadge = sys.recording ? `<span class="ts-badge-rec">REC ${Math.round(sys.recordSec)}s</span>` : "";
    const safeBadge = sys.safeModeActive ? `<span class="ts-badge-rec">SAFE</span>` : "";
    hLeft.innerHTML =
      `<div class="ts-title-row"><span class="ts-title">Taurus Suite v4.0</span><span id="ts-live-badges" style="display:inline-flex;gap:5px">${safeBadge}${llBadge}${recBadge}</span></div>` +
      `<div class="ts-sub"><span id="ts-live-dot" class="ts-dot ${state.connected && t.hookInstalled ? "live" : ""}"></span><span id="ts-live-sub">${escHtml(statusLabel)}</span></div>`;
    const hRight = document.createElement("div"); hRight.style.cssText = "display:flex;align-items:center;gap:6px";
    const bCmd = document.createElement("button"); bCmd.className = "ts-btn"; bCmd.textContent = "⌘K"; bCmd.title = "Command Palette (Ctrl+K)";
    bCmd.onclick = () => studioPro.commandPalette.open();
    hRight.append(bCmd, makeToggle(c.masterEnabled, (v) => pushConfig({ masterEnabled: v })));
    head.append(hLeft, hRight);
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
        if (id === "lossless" || id === "system") Promise.all([losslessMgr.refreshFiles(), losslessMgr.fetchSlsk(), librarySocial.refreshAudioDevices()]).then(() => safeRenderPanel());
        if (id === "lyrics") lyricsEngine.loadForTrack(getCurrentTrack());
        renderPanel(changed);
      });
      tabs.appendChild(tb);
    }
    panelEl.appendChild(tabs);

    const body = document.createElement("div"); body.className = "ts-body";
    if (!state.connected && ["reverb", "spatial", "lossless", "system"].includes(activeTab)) {
      const WIN_INSTALL_CMD = "irm https://raw.githubusercontent.com/ChampagneLuk/Taurus-Suite/main/web-install.ps1 | iex";
      const MAC_INSTALL_CMD = "curl -fsSL https://raw.githubusercontent.com/ChampagneLuk/Taurus-Suite/main/web-install.sh | bash";
      const bn = document.createElement("div"); bn.className = "ts-banner";
      bn.innerHTML = `<div style="margin-bottom:6px"><b>Standalone Spicetify Mode:</b> Install the native WASAPI (Windows) or CoreAudio Process Tap (macOS 14.2+) engine for Lossless FLAC, 10-band AutoEQ, 4-Stem Mixer, Head-Tracking, and 60 FPS Visualizer:</div>`;
      const bRow = document.createElement("div"); bRow.className = "ts-wrap";
      const bWin = document.createElement("button"); bWin.className = "ts-btn ts-btn-pri"; bWin.textContent = "Copy Windows Installer";
      bWin.onclick = () => { navigator.clipboard?.writeText?.(WIN_INSTALL_CMD); Spicetify.showNotification?.("Copied Windows PowerShell installer!"); };
      const bMac = document.createElement("button"); bMac.className = "ts-btn"; bMac.textContent = "Copy macOS Installer";
      bMac.onclick = () => { navigator.clipboard?.writeText?.(MAC_INSTALL_CMD); Spicetify.showNotification?.("Copied macOS bash installer!"); };
      const bRel = document.createElement("button"); bRel.className = "ts-btn"; bRel.textContent = "Releases";
      bRel.onclick = () => window.open("https://github.com/ChampagneLuk/Taurus-Suite/releases/latest", "_blank", "noopener,noreferrer");
      bRow.append(bWin, bMac, bRel); bn.appendChild(bRow); body.appendChild(bn);
    }

    // ==================== TAB 1: REVERB / FX ====================
    if (activeTab === "reverb") {
      // O5: Multi-Profile Mode Switcher
      const cMode = document.createElement("div"); cMode.className = "ts-card";
      cMode.innerHTML = `<div class="ts-label">Instant Suite Modes (DSP + Theme + System)</div>`;
      const mg = document.createElement("div"); mg.className = "ts-grid5";
      [["audiophile", "Audiophile"], ["gaming", "Gaming"], ["work", "Work"], ["party", "Party"], ["latenight", "Night"]].forEach(([id, lbl]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (local.userProfileMode === id ? " sel" : "");
        b.style.textAlign = "center"; b.textContent = lbl;
        b.onclick = () => studioPro.applyUserProfileMode(id);
        mg.appendChild(b);
      });
      cMode.appendChild(mg); body.appendChild(cMode);

      // A8: Instant DSP Profiles + Per-Track/Album/Playlist Saver
      const cSnap = document.createElement("div"); cSnap.className = "ts-card";
      const sr = document.createElement("div"); sr.className = "ts-row";
      sr.innerHTML = `<span class="ts-label">DSP Profiles & Per-Track Auto-DSP</span>`;
      const sActs = document.createElement("div"); sActs.className = "ts-wrap";
      const bSaveS = document.createElement("button"); bSaveS.className = "ts-btn"; bSaveS.textContent = "+ Profile";
      bSaveS.onclick = () => studioPro.openInputModal({
        title: "Save Current DSP Profile", placeholder: "e.g. Studio Headphones",
        okLabel: "Save", onConfirm: (nm) => { if (!nm.trim()) return; local.customSnapshots[nm.trim()] = { ...state.config }; saveLocalPrefs(); renderPanel(); },
      });
      const bTrDsp = document.createElement("button"); bTrDsp.className = "ts-btn"; bTrDsp.textContent = "Pin to Track";
      bTrDsp.onclick = () => studioPro.savePerTrackDsp("track");
      const bAlbDsp = document.createElement("button"); bAlbDsp.className = "ts-btn"; bAlbDsp.textContent = "Pin to Album";
      bAlbDsp.onclick = () => studioPro.savePerTrackDsp("album");
      sActs.append(bSaveS, bTrDsp, bAlbDsp); sr.appendChild(sActs); cSnap.appendChild(sr);
      const sWrap = document.createElement("div"); sWrap.className = "ts-wrap";
      for (const nm of Object.keys(getAllSnapshots())) {
        const b = document.createElement("button"); b.className = "ts-btn"; b.textContent = nm;
        b.onclick = () => applySnapshotByName(nm); sWrap.appendChild(b);
      }
      cSnap.appendChild(sWrap); body.appendChild(cSnap);

      // FDN Reverb (9 Presets)
      const cRev = document.createElement("div"); cRev.className = "ts-card";
      cRev.appendChild(makeOptRow("FDN Studio Reverb (9 Taurus Presets)", "8-channel Hadamard Feedback Delay Network", c.reverbEnabled, (v) => pushConfig({ reverbEnabled: v })));
      const grid = document.createElement("div"); grid.className = "ts-grid3";
      for (const p of state.presets) {
        const b = document.createElement("button"); b.className = "ts-pill" + (c.reverbPreset === p.index ? " sel" : "");
        b.innerHTML = `${escHtml(p.name)}<small>${p.mix}% · ${p.decay}s</small>`;
        b.onclick = () => pushConfig({ reverbPreset: p.index, reverbEnabled: true }); grid.appendChild(b);
      }
      cRev.append(grid,
        makeSlider("Amount", Math.round(c.reverbAmount), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ reverbAmount: v }, false)),
        makeSlider("Decay", Number(c.reverbDecayScale).toFixed(2), 0.3, 2.5, 0.05, (v) => `${Number(v).toFixed(2)}x`, (v) => pushConfig({ reverbDecayScale: v }, false)),
        makeSlider("Damping", Math.round(c.reverbDamping), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ reverbDamping: v }, false)),
        makeSlider("Width", Math.round(c.reverbWidth), 0, 150, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ reverbWidth: v }, false))
      );
      body.appendChild(cRev);

      // A3: Real-Time 4-Stem Spectral Mixer + STFT Karaoke + Local Demucs
      const cVoc = document.createElement("div"); cVoc.className = "ts-card";
      cVoc.appendChild(makeOptRow("4-Stem Real-Time Mixer (Vocals / Drums / Bass / Other)", "Zero-latency C++ STFT spectral separation", c.stemsEnabled, (v) => pushConfig({ stemsEnabled: v })));
      if (c.stemsEnabled) {
        cVoc.append(
          makeSlider("Vocals Stem", Math.round(c.stemVocals), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ stemVocals: v }, false)),
          makeSlider("Drums Stem", Math.round(c.stemDrums), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ stemDrums: v }, false)),
          makeSlider("Bass Stem", Math.round(c.stemBass), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ stemBass: v }, false)),
          makeSlider("Other / Harmony", Math.round(c.stemOther), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ stemOther: v }, false))
        );
      }
      cVoc.appendChild(makeOptRow("Karaoke / Vocal Isolation (STFT)", "0% = Deep Karaoke · 200% = Acapella", c.vocalEnabled, (v) => pushConfig({ vocalEnabled: v })));
      const vGrid = document.createElement("div"); vGrid.className = "ts-grid3";
      [["Karaoke 0%", 0, true], ["Normal 100%", 100, false], ["Acapella 200%", 200, true]].forEach(([lbl, lvl, en]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + ((en ? (c.vocalEnabled && Math.abs(c.vocalLevel - lvl) < 6) : !c.vocalEnabled) ? " sel" : "");
        b.textContent = lbl; b.onclick = () => pushConfig({ vocalEnabled: en, vocalLevel: lvl }); vGrid.appendChild(b);
      });
      cVoc.append(vGrid, makeSlider("Vocal Level", Math.round(c.vocalLevel), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ vocalLevel: v, vocalEnabled: true }, false)));
      const dm = state.slsk.demucs || {};
      const bDem = document.createElement("button"); bDem.className = "ts-btn";
      bDem.textContent = dm.running ? `Demucs AI separating ${dm.file}...` : (dm.available ? "Offline AI 4-Stem Export (Local Demucs)" : "Local Demucs AI (pip install demucs)");
      bDem.onclick = async () => {
        if (!ll.file) { Spicetify.showNotification?.("Play/anchor a local FLAC first for Demucs separation", true); return; }
        const r = await (await fetch(`${SLSK_API}/stems/separate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file: ll.file }) })).json();
        Spicetify.showNotification?.(r.ok ? "Demucs 4-stem separation started in background!" : (r.error || "Demucs failed"), !r.ok);
        losslessMgr.fetchSlsk().then(safeRenderPanel);
      };
      cVoc.appendChild(bDem); body.appendChild(cVoc);

      // J1/J2: WSOLA Musical Transposer (432/440/444 Hz) & Clean Time-Stretching
      const cPit = document.createElement("div"); cPit.className = "ts-card";
      cPit.appendChild(makeOptRow("WSOLA Musical Transposer & Time-Stretch", "±12 st pitch shift · 432/444 Hz · Pitch-preserved speed", c.pitchEnabled, (v) => pushConfig({ pitchEnabled: v })));
      const pBtns = document.createElement("div"); pBtns.className = "ts-grid5";
      [["440 Hz", 0, 1.0], ["432 Hz", -0.32, 1.0], ["444 Hz", 0.16, 1.0], ["Slowed", -2.0, 0.85], ["Nightcore", 3.0, 1.22]].forEach(([lbl, st, sp]) => {
        const b = document.createElement("button"); b.className = "ts-pill"; b.style.textAlign = "center"; b.textContent = lbl;
        b.onclick = () => pushConfig({ pitchEnabled: st !== 0, pitchSemitones: st, losslessSpeed: sp, timeStretchPreservePitch: false }); pBtns.appendChild(b);
      });
      cPit.append(pBtns,
        makeOptRow("Preserve Pitch during Speed Change (Time-Stretch)", "Changes tempo 0.5x–1.5x on FLAC without altering musical key", c.timeStretchPreservePitch, (v) => pushConfig({ timeStretchPreservePitch: v })),
        makeSlider("Pitch (Semitones)", Number(c.pitchSemitones).toFixed(2), -12, 12, 0.05, (v) => `${v >= 0 ? "+" : ""}${Number(v).toFixed(2)} st`, (v) => pushConfig({ pitchSemitones: v, pitchEnabled: Math.abs(v) > 0.01 }, false)),
        makeSlider("Playback Speed (FLAC)", Number(c.losslessSpeed).toFixed(2), 0.5, 2.0, 0.02, (v) => `${Number(v).toFixed(2)}x`, (v) => pushConfig({ losslessSpeed: v }, false))
      );
      body.appendChild(cPit);

      // A5: Analog Mastering & Vintage FX
      const cLofi = document.createElement("div"); cLofi.className = "ts-card";
      cLofi.appendChild(makeOptRow("Analog Mastering & Vintage FX", "Vinyl warm, analog tape, AM radio, car stereo & bedroom lo-fi", c.lofiEnabled, (v) => pushConfig({ lofiEnabled: v })));
      const vg = document.createElement("div"); vg.className = "ts-grid3";
      [["Custom", 0], ["Vinyl Warm", 1], ["Analog Tape", 2], ["Radio AM", 3], ["Car Stereo", 4], ["Lo-Fi", 5]].forEach(([lbl, id]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (c.vintageMode === id && c.lofiEnabled ? " sel" : "");
        b.textContent = lbl; b.onclick = () => pushConfig({ lofiEnabled: true, vintageMode: id }); vg.appendChild(b);
      });
      cLofi.append(vg,
        makeSlider("Wow & Flutter", Math.round(c.lofiWowFlutter), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ lofiWowFlutter: v }, false)),
        makeSlider("Vinyl Crackle", Math.round(c.lofiCrackle), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ lofiCrackle: v }, false)),
        makeSlider("Tape Warmth", Math.round(c.lofiWarmth), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ lofiWarmth: v }, false)),
        makeSlider("Manual DJ Filter (LPF <-> HPF)", Number(c.djFilter).toFixed(2), -1, 1, 0.02, (v) => (Math.abs(v) < 0.03 ? "Off" : v < 0 ? `LPF ${Math.round(-v * 100)}%` : `HPF ${Math.round(v * 100)}%`), (v) => pushConfig({ djFilter: v }, false))
      );
      body.appendChild(cLofi);

    // ==================== TAB 2: SPATIAL / EQ ====================
    } else if (activeTab === "spatial") {
      // 10-Band True AutoEQ / REW Parametric EQ + Live 8,850+ AutoEQ Web Search
      const cPeq = document.createElement("div"); cPeq.className = "ts-card";
      const activePeqCount = (c.peqBands || []).filter((b) => b && b.enabled).length;
      cPeq.appendChild(makeOptRow(
        "10-Band True Parametric EQ (AutoEQ + Room EQ)",
        local.lastAutoEqName ? `Loaded: ${local.lastAutoEqName} (${activePeqCount} biquad bands)` : "Exact biquad PK / LowShelf / HighShelf filters",
        c.peqEnabled, (v) => pushConfig({ peqEnabled: v })
      ));
      const hpSearchRow = document.createElement("div"); hpSearchRow.className = "ts-row";
      const hpSearch = document.createElement("input");
      hpSearch.className = "ts-sel-input";
      hpSearch.placeholder = "Search AutoEQ online (e.g. AirPods, HyperX, HD 650, KZ, Sony XM5)...";
      hpSearch.value = autoEqSearch;
      const bSearchWeb = document.createElement("button"); bSearchWeb.className = "ts-btn ts-btn-pri"; bSearchWeb.textContent = "Search";
      hpSearchRow.append(hpSearch, bSearchWeb);

      const hpStatusEl = document.createElement("div"); hpStatusEl.className = "ts-hint"; hpStatusEl.style.color = "#bae6fd";
      hpStatusEl.textContent = autoEqWebStatus;
      const hpResultsEl = document.createElement("div");
      hpResultsEl.style.cssText = "display:flex;flex-direction:column;gap:4px;max-height:175px;overflow-y:auto;";

      const drawAutoEqResults = () => {
        hpStatusEl.textContent = autoEqWebStatus;
        hpResultsEl.innerHTML = "";
        for (const item of autoEqWebResults.slice(0, 20)) {
          const row = document.createElement("div"); row.className = "ts-ll-item";
          const srcLabel = item.source || "AutoEQ";
          row.innerHTML = `<div style="min-width:0;flex:1"><div class="ts-ll-name" title="${escHtml(item.name)}">${escHtml(item.name)}</div><div class="ts-ll-meta">${escHtml(srcLabel)}</div></div>`;
          const bAp = document.createElement("button"); bAp.className = "ts-btn ts-btn-pri"; bAp.textContent = "Apply";
          bAp.onclick = async () => {
            bAp.disabled = true; bAp.textContent = "...";
            await studioPro.fetchAndApplyAutoEqWeb(item);
            bAp.disabled = false; bAp.textContent = "Apply";
          };
          row.appendChild(bAp);
          hpResultsEl.appendChild(row);
        }
      };

      const runWebAutoEqSearch = async (qStr) => {
        const q = String(qStr || "").trim();
        if (!q) {
          autoEqWebResults = [];
          autoEqWebStatus = "Type any headphone or IEM model to search 8,850+ official AutoEQ curves";
          drawAutoEqResults();
          return;
        }
        autoEqWebStatus = `Searching AutoEQ online for "${q}"...`;
        hpStatusEl.textContent = autoEqWebStatus;
        const res = await studioPro.searchAutoEqWeb(q, 24);
        if (autoEqSearch.trim() !== q) return; // stale async reply
        autoEqWebResults = res.results || [];
        if (autoEqWebResults.length) {
          autoEqWebStatus = res.source === "web"
            ? `Found ${autoEqWebResults.length} match(es) across ${res.totalIndexed.toLocaleString()} official AutoEQ profiles`
            : `Offline mode: ${autoEqWebResults.length} built-in match(es)`;
        } else {
          autoEqWebStatus = `No AutoEQ match for "${q}" (try shorter keywords, e.g. "HD 600" or "Cloud II")`;
        }
        drawAutoEqResults();
      };

      hpSearch.addEventListener("input", () => {
        autoEqSearch = hpSearch.value;
        if (autoEqSearchTimer) clearTimeout(autoEqSearchTimer);
        autoEqSearchTimer = setTimeout(() => runWebAutoEqSearch(autoEqSearch), 220);
      });
      hpSearch.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); if (autoEqSearchTimer) clearTimeout(autoEqSearchTimer); runWebAutoEqSearch(hpSearch.value); }
      });
      bSearchWeb.onclick = () => { if (autoEqSearchTimer) clearTimeout(autoEqSearchTimer); runWebAutoEqSearch(hpSearch.value); };
      drawAutoEqResults();

      const hpSel = document.createElement("select"); hpSel.className = "ts-sel-input";
      hpSel.innerHTML = `<option value="">-- Quick Offline Presets (${studioPro.AUTOEQ_DB.length} Popular Models) --</option>`;
      studioPro.AUTOEQ_DB.forEach((hp, idx) => {
        const o = document.createElement("option"); o.value = String(idx); o.textContent = hp.name;
        if (local.lastAutoEqName === hp.name) o.selected = true;
        hpSel.appendChild(o);
      });
      hpSel.addEventListener("change", () => {
        const idx = parseInt(hpSel.value, 10);
        if (Number.isFinite(idx) && studioPro.AUTOEQ_DB[idx]) studioPro.applyAutoEqProfile(studioPro.AUTOEQ_DB[idx]);
      });
      const peqActs = document.createElement("div"); peqActs.className = "ts-wrap";
      const bPasteEq = document.createElement("button"); bPasteEq.className = "ts-btn ts-btn-pri"; bPasteEq.textContent = "Paste / Load AutoEQ or REW (.txt)";
      bPasteEq.onclick = () => studioPro.openAutoEqPasteModal("AutoEQ / REW");
      const bAb = document.createElement("button"); bAb.className = "ts-btn"; bAb.textContent = c.peqEnabled ? "A/B: Bypass PEQ" : "A/B: Engage PEQ";
      bAb.onclick = () => pushConfig({ peqEnabled: !c.peqEnabled });
      peqActs.append(bPasteEq, bAb);
      cPeq.append(hpSearchRow, hpStatusEl, hpResultsEl, hpSel,
        makeSlider("PEQ Preamp Gain", Number(c.peqPreampDb || 0).toFixed(1), -15, 6, 0.2, (v) => `${v >= 0 ? "+" : ""}${Number(v).toFixed(1)} dB`, (v) => pushConfig({ peqPreampDb: v }, false)),
        peqActs
      );
      body.appendChild(cPeq);

      // 15-Band Graphic EQ
      const cEq = document.createElement("div"); cEq.className = "ts-card";
      cEq.appendChild(makeOptRow("15-Band Graphic EQ", "", c.eqEnabled, (v) => pushConfig({ eqEnabled: v })));
      const pGrid = document.createElement("div"); pGrid.className = "ts-grid3";
      for (const [name, arr] of Object.entries(EQ_PRESETS)) {
        const b = document.createElement("button"); b.className = "ts-pill"; b.textContent = name;
        b.onclick = () => pushConfig({ eqEnabled: name !== "Flat", eqGains: [...arr] }); pGrid.appendChild(b);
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
      cEq.appendChild(rack); body.appendChild(cEq);

      // Spatial, N1 Head-Tracking, A4 BS2B Custom, Wide, 8D
      const cSp = document.createElement("div"); cSp.className = "ts-card";
      cSp.append(
        makeOptRow("Spatial Audio", "Centered bass <180 Hz + all-pass depth + vocal focus", c.spatialEnabled, (v) => pushConfig({ spatialEnabled: v })),
        makeSlider("Width", Math.round(c.spatialWidth), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ spatialWidth: v }, false)),
        makeSlider("Depth", Math.round(c.spatialDepth), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ spatialDepth: v }, false)),
        makeSlider("Vocal Focus", Math.round(c.spatialVocalFocus), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ spatialVocalFocus: v }, false)),
        makeOptRow("Real-Time Head-Tracking 3D Audio", studioPro.headTracker.isRunning() ? `Webcam tracking live (Yaw ${studioPro.headTracker.getYaw()}°)` : "ITD + ILD head-shadow rotation anchored to screen", c.headTrackEnabled, (v) => pushConfig({ headTrackEnabled: v }))
      );
      const htRow = document.createElement("div"); htRow.className = "ts-wrap";
      const bCam = document.createElement("button"); bCam.className = "ts-btn ts-btn-pri";
      bCam.textContent = studioPro.headTracker.isRunning() ? "Stop Webcam Tracking" : "Start Webcam Head-Tracking";
      bCam.onclick = () => studioPro.headTracker.isRunning() ? studioPro.headTracker.stop() : studioPro.headTracker.start();
      const bRec = document.createElement("button"); bRec.className = "ts-btn"; bRec.textContent = "Recenter 0°";
      bRec.onclick = () => studioPro.headTracker.recenter();
      htRow.append(bCam, bRec);
      cSp.append(htRow,
        makeSlider("Manual Head Yaw (Test / No Cam)", studioPro.headTracker.getYaw(), -75, 75, 1, (v) => `${Math.round(v)}°`, (v) => {
          if (!c.headTrackEnabled) pushConfig({ headTrackEnabled: true }, false);
          studioPro.headTracker.pushPose(v, 0);
        }),
        makeOptRow("BS2B Headphone Crossfeed", "Natural speaker-like stereo imaging on headphones", c.crossfeedEnabled, (v) => pushConfig({ crossfeedEnabled: v }))
      );
      const cg = document.createElement("div"); cg.className = "ts-grid4";
      ["Jan Meier", "Chu Moy", "Default", "Custom"].forEach((nm, idx) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (c.crossfeedPreset === idx ? " sel" : ""); b.textContent = nm;
        b.onclick = () => pushConfig({ crossfeedPreset: idx, crossfeedEnabled: true }); cg.appendChild(b);
      });
      cSp.appendChild(cg);
      if (c.crossfeedPreset === 3) {
        cSp.append(
          makeSlider("Crossfeed Cutoff", c.crossfeedFcut || 700, 300, 2000, 25, (v) => `${Math.round(v)} Hz`, (v) => pushConfig({ crossfeedFcut: v }, false)),
          makeSlider("Crossfeed Feed Level", ((c.crossfeedFeed || 45) / 10).toFixed(1), 1.0, 15.0, 0.5, (v) => `${Number(v).toFixed(1)} dB`, (v) => pushConfig({ crossfeedFeed: Math.round(v * 10) }, false))
        );
      }
      cSp.append(
        makeOptRow("Stereo Widener (>150 Hz)", "", c.wideEnabled, (v) => pushConfig({ wideEnabled: v })),
        makeSlider("Wide Level", Math.round(c.wideLevel), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ wideLevel: v }, false)),
        makeOptRow("8D Orbit Audio", "", c.pan8DEnabled, (v) => pushConfig({ pan8DEnabled: v })),
        makeSlider("8D Orbit Speed", Number(c.pan8DSpeedHz).toFixed(2), 0.05, 1.5, 0.05, (v) => `${Number(v).toFixed(2)} Hz`, (v) => pushConfig({ pan8DSpeedHz: v }, false))
      );
      body.appendChild(cSp);

      // A7/A6/A9/N2: Enhancements, HRIR Importer, EBU R128 + Lookahead Limiter, Channel Tools
      const cMast = document.createElement("div"); cMast.className = "ts-card";
      cMast.append(
        makeOptRow("Dynamic Bass Boost", "Envelope-tracked 100 Hz low-shelf", c.bassEnabled, (v) => pushConfig({ bassEnabled: v })),
        makeSlider("Bass Gain", Number(c.bassGainDb).toFixed(1), 0, 12, 0.5, (v) => `+${Number(v).toFixed(1)} dB`, (v) => pushConfig({ bassGainDb: v }, false)),
        makeOptRow("Sub-Bass Harmonic Exciter (MaxxBass)", "35–70 Hz psychoacoustic sub-harmonics", c.subBassEnabled, (v) => pushConfig({ subBassEnabled: v })),
        makeSlider("Sub-Bass Level", Math.round(c.subBassLevel), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ subBassLevel: v }, false)),
        makeOptRow("Aural Exciter (Air Restorer)", "", c.exciterEnabled, (v) => pushConfig({ exciterEnabled: v })),
        makeSlider("Exciter Drive", Math.round(c.exciterDrive), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ exciterDrive: v }, false)),
        makeOptRow("Vocal De-Esser & Tube Warmth", "", c.deesserEnabled, (v) => pushConfig({ deesserEnabled: v })),
        makeSlider("Tube Warmth Drive", Number(c.tubeDriveDb).toFixed(1), 0, 12, 0.5, (v) => `${Number(v).toFixed(1)} dB`, (v) => pushConfig({ tubeDriveDb: v, tubeEnabled: v > 0.2 }, false)),
        makeSlider("Subsonic HPF", Math.round(c.subsonicHz), 0, 80, 5, (v) => (v < 15 ? "Off" : `${Math.round(v)} Hz`), (v) => pushConfig({ subsonicHz: v < 15 ? 0 : v }, false)),
        makeOptRow("HRIR Convolver (.wav / .sofa Importer)", "", c.convolverEnabled, (v) => pushConfig({ convolverEnabled: v, convolverFile: c.convolverFile || state.irFiles[0] || "" }))
      );
      const sel = document.createElement("select"); sel.className = "ts-sel-input";
      sel.innerHTML = `<option value="">-- Select HRIR / Room --</option>` + state.irFiles.map((fn) => `<option value="${escHtml(fn)}" ${fn === c.convolverFile ? "selected" : ""}>${escHtml(fn)}</option>`).join("");
      sel.onchange = () => pushConfig({ convolverFile: sel.value, convolverEnabled: Boolean(sel.value) });
      const bImpIr = document.createElement("button"); bImpIr.className = "ts-btn"; bImpIr.textContent = "+ Import Custom HRIR (.wav / .sofa)";
      bImpIr.onclick = () => {
        const fi = document.createElement("input"); fi.type = "file"; fi.accept = ".wav,.sofa";
        fi.onchange = async () => {
          const f = fi.files?.[0]; if (!f) return;
          const b64 = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result || "")); r.readAsDataURL(f); });
          const resp = await (await fetch(`${SLSK_API}/ir/import`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: f.name, dataBase64: b64 }) })).json();
          Spicetify.showNotification?.(resp.ok ? `Imported HRIR: ${resp.file}` : (resp.error || "HRIR import failed"), !resp.ok);
          if (resp.ok) { await fetchState(true); pushConfig({ convolverFile: resp.file, convolverEnabled: true }); }
        };
        fi.click();
      };
      cMast.append(sel, bImpIr,
        makeSlider("Convolver Mix", Math.round(c.convolverMix), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ convolverMix: v }, false)),
        makeOptRow("Late-Night & 3-Band Broadcast Dynamics", "", c.nightModeEnabled, (v) => pushConfig({ nightModeEnabled: v })),
        makeOptRow("3-Band Broadcast Compressor", "", c.multibandEnabled, (v) => pushConfig({ multibandEnabled: v })),
        makeOptRow("EBU R128 K-Weighted Smart ReplayGain", "Matches true perceived loudness across Ogg & FLAC", c.smartGainEnabled, (v) => pushConfig({ smartGainEnabled: v })),
        makeSlider("Target Loudness", Math.round(Number(c.smartGainTargetLufs ?? -14)), -23, -8, 1, (v) => `${Math.round(v)} LUFS`, (v) => pushConfig({ smartGainTargetLufs: v }, false)),
        makeSlider("True Peak Limiter Ceiling", Number(c.limiterCeilingDb ?? -0.3).toFixed(1), -3.0, -0.1, 0.1, (v) => `${Number(v).toFixed(1)} dBTP`, (v) => pushConfig({ limiterCeilingDb: v }, false)),
        makeSlider("L / R Balance", Number(c.balance ?? 0).toFixed(2), -1, 1, 0.02, (v) => (Math.abs(v) < 0.02 ? "Center" : v < 0 ? `L ${Math.round(-v * 100)}%` : `R ${Math.round(v * 100)}%`), (v) => pushConfig({ balance: v }, false)),
        makeSlider("Output Gain", Number(c.outputGainDb ?? 0).toFixed(1), -12, 6, 0.5, (v) => `${v >= 0 ? "+" : ""}${Number(v).toFixed(1)} dB`, (v) => pushConfig({ outputGainDb: v }, false))
      );
      const chRow = document.createElement("div"); chRow.className = "ts-grid5";
      [["Mono", "monoMode"], ["Side L-R", "sideOnlyMode"], ["Swap", "swapLR"], ["Inv L", "invertPhaseL"], ["Inv R", "invertPhaseR"]].forEach(([lbl, key]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (c[key] ? " sel" : ""); b.style.textAlign = "center"; b.textContent = lbl;
        b.onclick = () => pushConfig({ [key]: !c[key] }); chRow.appendChild(b);
      });
      cMast.appendChild(chRow); body.appendChild(cMast);

    // ==================== TAB 3: LOSSLESS ====================
    } else if (activeTab === "lossless") {
      const cSt = document.createElement("div"); cSt.className = "ts-card";
      cSt.append(
        makeOptRow("Auto-Lossless (FLAC / WAV)", "Automatically replaces Spotify PCM with local FLAC before DSP", local.autoLossless, (v) => {
          local.autoLossless = v; saveLocalPrefs(); if (v) losslessMgr.onSongChange(); else losslessMgr.stop(); renderPanel();
        }),
        makeOptRow("Predictive Queue Auto-Cache", "Pre-downloads next 2 queued tracks in FLAC via Soulseek", local.predictiveQueueCache, (v) => {
          local.predictiveQueueCache = v; saveLocalPrefs(); renderPanel();
        }),
        makeOptRow("Auto-Reject Fake FLAC Transcodes (<17 kHz)", "Verifies real FFT spectrum shelf before saving downloads", state.slsk.rejectFakeFlac !== false, (v) => {
          state.slsk.rejectFakeFlac = v;
          fetch(`${SLSK_API}/slsk/options`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rejectFakeFlac: v }) }).catch(() => {});
          renderPanel();
        })
      );
      const stMap = {
        idle: "Idle (play a track with a matching local FLAC or download one below)",
        capturing: `Capturing 3 s audio fingerprint to sync ${ll.file || "file"}...`,
        matching: `Cross-correlating position in ${ll.file || "file"}...`,
        playing: `ACTIVE · ${ll.file || ""} (${ll.fileBitDepth || 16}b/${(Number(ll.fileSampleRate || 44100) / 1000).toFixed(1)} kHz · match ${(Number(ll.matchScore || 0) * 100).toFixed(1)}% · ${Number(ll.replacedSec || 0).toFixed(0)}s)`,
        no_match: ll.error || "Local FLAC did not match the playing track.",
        error: ll.error || "Lossless playback error.",
      };
      const stBox = document.createElement("div"); stBox.className = "ts-hint";
      stBox.style.color = ll.active ? "#86efac" : (ll.state === "error" || ll.state === "no_match") ? "#fca5a5" : "rgba(255,255,255,0.74)";
      stBox.textContent = stMap[ll.state] || ll.state; cSt.appendChild(stBox);
      if (ll.active || ll.state === "capturing" || ll.state === "matching") {
        const acts = document.createElement("div"); acts.className = "ts-wrap";
        const bStop = document.createElement("button"); bStop.className = "ts-btn ts-btn-danger"; bStop.textContent = "Stop Lossless"; bStop.onclick = () => losslessMgr.stop();
        const bRe = document.createElement("button"); bRe.className = "ts-btn"; bRe.textContent = "Re-Anchor";
        bRe.onclick = () => { const cur = getCurrentTrack(); losslessMgr.attachFile(ll.file, cur ? cur.positionSec : -1); };
        acts.append(bStop, bRe); cSt.appendChild(acts);
      }
      body.appendChild(cSt);

      // C6: Blind ABX Lossless Comparator
      const cAbx = document.createElement("div"); cAbx.className = "ts-card";
      const abx = studioPro.abx;
      cAbx.innerHTML = `<div class="ts-label">Blind ABX Comparator (Spotify Ogg vs Local FLAC)</div><div class="ts-hint">${abx.active ? `Trial ${abx.trials + 1}/${abx.totalTarget} · Listening to: <b>${abx.currentListen}</b> · Score: ${abx.correct}/${abx.trials} (p = ${abx.binomP(abx.correct, abx.trials).toFixed(3)})` : "Instant glitch-free C++ audio-thread switching to test if you can hear Lossless."}</div>`;
      const abxBtns = document.createElement("div"); abxBtns.className = "ts-wrap";
      if (!abx.active) {
        const bGo = document.createElement("button"); bGo.className = "ts-btn ts-btn-pri"; bGo.textContent = "Start Blind ABX Test"; bGo.onclick = () => abx.start();
        abxBtns.appendChild(bGo);
      } else {
        [["Listen A (Spotify)", "A"], ["Listen B (FLAC)", "B"], ["Listen X (Hidden)", "X"]].forEach(([lbl, k]) => {
          const b = document.createElement("button"); b.className = "ts-btn" + (abx.currentListen === k ? " ts-btn-pri" : ""); b.textContent = lbl;
          b.onclick = () => abx.listen(k); abxBtns.appendChild(b);
        });
        const bGA = document.createElement("button"); bGA.className = "ts-btn"; bGA.textContent = "Guess: X = A"; bGA.onclick = () => abx.guess("A");
        const bGB = document.createElement("button"); bGB.className = "ts-btn"; bGB.textContent = "Guess: X = B"; bGB.onclick = () => abx.guess("B");
        const bEnd = document.createElement("button"); bEnd.className = "ts-btn ts-btn-danger"; bEnd.textContent = "End Test"; bEnd.onclick = () => abx.stop();
        abxBtns.append(bGA, bGB, bEnd);
      }
      cAbx.appendChild(abxBtns); body.appendChild(cAbx);

      // Soulseek Downloader & Queue
      const cDl = document.createElement("div"); cDl.className = "ts-card";
      const tr = getCurrentTrack();
      const job = state.slsk.job || {}, q = state.slsk.queue || {};
      const jobActive = ["searching", "queued", "downloading"].includes(job.state);
      const r1 = document.createElement("div"); r1.className = "ts-row";
      r1.innerHTML = `<div style="min-width:0;flex:1"><div class="ts-label">Soulseek FLAC Downloader</div><div class="ts-hint" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(tr?.rawTitle ? `${tr.artist} - ${tr.rawTitle}` : "No track playing")}</div></div>`;
      if (jobActive) {
        const bc = document.createElement("button"); bc.className = "ts-btn ts-btn-danger"; bc.textContent = "Cancel"; bc.onclick = () => losslessMgr.cancelDownload(); r1.appendChild(bc);
      } else {
        const bg = document.createElement("button"); bg.className = "ts-btn ts-btn-pri"; bg.textContent = "Download FLAC";
        bg.disabled = !state.slsk.available || !state.slsk.configured || !tr?.rawTitle || tr.isEpisode; bg.style.opacity = bg.disabled ? "0.45" : "1";
        bg.onclick = () => losslessMgr.downloadCurrentTrack(); r1.appendChild(bg);
      }
      cDl.appendChild(r1);
      if (jobActive || job.state === "done" || job.state === "error") {
        const ji = document.createElement("div"); ji.className = "ts-hint";
        ji.style.color = job.state === "error" ? "#fca5a5" : job.state === "done" ? "#86efac" : "rgba(255,255,255,0.80)";
        ji.textContent = job.error || job.detail || job.state; cDl.appendChild(ji);
        if (jobActive) { const pr = document.createElement("div"); pr.className = "ts-prog"; pr.innerHTML = `<div class="ts-prog-bar" style="width:${Math.max(6, Math.round((job.progress || 0) * 100))}%"></div>`; cDl.appendChild(pr); }
      }
      const qr = document.createElement("div"); qr.className = "ts-wrap";
      const bEnq = document.createElement("button"); bEnq.className = "ts-btn"; bEnq.textContent = "Queue Active Playlist"; bEnq.disabled = !state.slsk.available || !state.slsk.configured;
      bEnq.onclick = () => losslessMgr.enqueueCurrentContext(); qr.appendChild(bEnq);
      if (q.remaining > 0) {
        const bP = document.createElement("button"); bP.className = "ts-btn"; bP.textContent = q.paused ? "Resume" : "Pause"; bP.onclick = () => losslessMgr.queueAction(q.paused ? "resume" : "pause");
        const bC = document.createElement("button"); bC.className = "ts-btn ts-btn-danger"; bC.textContent = "Clear"; bC.onclick = () => losslessMgr.queueAction("clear");
        qr.append(bP, bC);
      }
      cDl.appendChild(qr);
      const diskUsedStr = (q.diskUsedMb || 0) >= 1024 ? `${((q.diskUsedMb || 0) / 1024).toFixed(2)} GB` : `${Math.round(q.diskUsedMb || 0)} MB`;
      const freeStr = q.diskFreeGb > 0 ? `${Number(q.diskFreeGb).toFixed(1)} GB free / ${Number(q.diskTotalGb || 0).toFixed(0)} GB` : "Checking disk...";
      const qi = document.createElement("div"); qi.className = "ts-hint";
      qi.textContent = (q.total > 0 ? `Queue: ${q.completed || 0}/${q.total || 0} (${q.remaining || 0} left) · ` : "") + `Library: ${diskUsedStr} · Disk: ${freeStr}`;
      cDl.appendChild(qi);
      body.appendChild(cDl);

      // Soulseek Account
      const cAcc = document.createElement("div"); cAcc.className = "ts-card";
      if (state.slsk.configured) {
        const r = document.createElement("div"); r.className = "ts-row";
        r.innerHTML = `<div><div class="ts-label">Soulseek: ${escHtml(state.slsk.username)}</div><div class="ts-hint">Encrypted locally (DPAPI / Keychain)</div></div>`;
        const bo = document.createElement("button"); bo.className = "ts-btn ts-btn-danger"; bo.textContent = "Sign Out"; bo.onclick = () => losslessMgr.logoutAccount();
        r.appendChild(bo); cAcc.appendChild(r);
      } else {
        const h = document.createElement("div"); h.innerHTML = `<div class="ts-label">Soulseek Account (Free)</div>`;
        const uI = document.createElement("input"); uI.className = "ts-sel-input"; uI.placeholder = "Soulseek username"; uI.value = slskUserDraft; uI.oninput = () => { slskUserDraft = uI.value; };
        const pI = document.createElement("input"); pI.className = "ts-sel-input"; pI.type = "password"; pI.placeholder = "Password"; pI.value = slskPassDraft; pI.oninput = () => { slskPassDraft = pI.value; };
        const bs = document.createElement("button"); bs.className = "ts-btn ts-btn-pri"; bs.textContent = slskBusy ? "Verifying..." : "Verify & Save"; bs.disabled = slskBusy || !state.slsk.available;
        bs.onclick = () => losslessMgr.saveAccount(slskUserDraft.trim(), slskPassDraft);
        cAcc.append(h, uI, pI, bs);
      }
      if (slskFeedback) { const fb = document.createElement("div"); fb.className = "ts-hint"; fb.style.color = "#fcd34d"; fb.textContent = slskFeedback; cAcc.appendChild(fb); }
      body.appendChild(cAcc);

      // C3 Multi-Folder + C4 Tagger/Converter + C5 Offline FX Render + Local Library
      const cLib = document.createElement("div"); cLib.className = "ts-card";
      const lr = document.createElement("div"); lr.className = "ts-row";
      lr.innerHTML = `<div><div class="ts-label">Local Lossless Library (${state.losslessFiles.length})</div><div class="ts-hint">Primary + ${state.extraLosslessDirs.length} extra folder(s)</div></div>`;
      const lActs = document.createElement("div"); lActs.className = "ts-wrap";
      const bAddDir = document.createElement("button"); bAddDir.className = "ts-btn"; bAddDir.textContent = "+ Folder";
      bAddDir.onclick = () => studioPro.openInputModal({
        title: "Add External Local/NAS Lossless Folder (Read-Only)",
        hint: "Enter one folder path per line (Taurus scans .flac/.wav and never deletes external files):",
        initialValue: (state.extraLosslessDirs || []).join("\n"), multiline: true, okLabel: "Save Folders",
        onConfirm: (txt) => losslessMgr.saveExtraDirs(txt.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)),
      });
      const bRf = document.createElement("button"); bRf.className = "ts-btn"; bRf.textContent = "Refresh";
      bRf.onclick = () => losslessMgr.refreshFiles().then(() => renderPanel());
      lActs.append(bAddDir, bRf); lr.appendChild(lActs); cLib.appendChild(lr);

      if (spectralPreview) {
        const spBox = document.createElement("div"); spBox.className = "ts-preview";
        const col = spectralPreview.isFake ? "#f87171" : (spectralPreview.verdict === "verified_lossless" ? "#86efac" : "#fcd34d");
        spBox.innerHTML = `<div style="font-size:11.5px;font-weight:700;color:${col}">${escHtml(spectralPreview.file)}: ${escHtml(spectralPreview.label)}</div>` +
          `<div class="ts-spec-bar" style="margin-top:5px">${(spectralPreview.spectrum || []).map((v, i) => `<div title="${i + 1} kHz" style="flex:1;height:${Math.max(8, Math.round(v * 100))}%;background:${i >= 16 ? "#38bdf8" : "#1ed760"};border-radius:2px"></div>`).join("")}</div>`;
        cLib.appendChild(spBox);
      }

      for (const f of state.losslessFiles.slice(0, 25)) {
        const it = document.createElement("div"); it.className = "ts-ll-item" + (ll.active && ll.file === f.name ? " active" : "");
        const mb = (f.sizeBytes / 1048576).toFixed(1);
        const rk = f.sampleRate ? `${(f.sampleRate / 1000).toFixed(f.sampleRate % 1000 ? 1 : 0)} kHz` : "?";
        it.innerHTML = `<div style="min-width:0"><div class="ts-ll-name">${escHtml(f.name)}</div><div class="ts-ll-meta">${f.bitDepth || "?"}b · ${rk} · ${mb} MB${f.deletable === false ? " · EXT" : ""}</div></div>`;
        const bs = document.createElement("div"); bs.style.cssText = "display:flex;gap:3px;flex-shrink:0";
        const bp = document.createElement("button"); bp.className = "ts-btn"; bp.textContent = "Anchor";
        bp.onclick = () => { const cur = getCurrentTrack(); losslessMgr.attachFile(f.name, cur ? cur.positionSec : -1); };
        const bSpec = document.createElement("button"); bSpec.className = "ts-btn"; bSpec.textContent = "FFT"; bSpec.title = "Anti-Fake-FLAC Spectral Check";
        bSpec.onclick = async () => {
          Spicetify.showNotification?.("Analyzing FFT spectrum shelf...");
          const r = await (await fetch(`${SLSK_API}/lossless/analyze?file=${encodeURIComponent(f.name)}`)).json();
          if (r.ok) { spectralPreview = { ...r, file: f.name }; renderPanel(); }
          else Spicetify.showNotification?.(r.error || "Analysis failed", true);
        };
        const bCvt = document.createElement("button"); bCvt.className = "ts-btn"; bCvt.textContent = "Export"; bCvt.title = "Tag / Convert / Offline FX Render";
        bCvt.onclick = () => studioPro.openInputModal({
          title: `Export / Tag: ${f.name}`,
          hint: "Enter action: 'tag' (embed Spotify metadata & HD cover), 'alac', 'opus', 'mp3', 'slowed' (Offline Slowed+Reverb), or 'fx' (render active PEQ/Bass/Karaoke).",
          initialValue: "alac", okLabel: "Run FFmpeg Job",
          onConfirm: async (act) => {
            const a = act.trim().toLowerCase();
            let resp = { ok: false, error: "Unknown action" };
            if (a === "tag") {
              const cur = getCurrentTrack();
              resp = await (await fetch(`${SLSK_API}/lossless/tag`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file: f.name, title: cur?.rawTitle || "", artist: cur?.artist || "", album: cur?.album || "", coverUrl: state.motion.hdCover || cur?.cover || "" }) })).json();
            } else if (["alac", "opus", "mp3", "wav"].includes(a)) {
              resp = await (await fetch(`${SLSK_API}/lossless/convert`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file: f.name, format: a }) })).json();
            } else if (a === "slowed" || a === "fx") {
              resp = await (await fetch(`${SLSK_API}/lossless/render-fx`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file: f.name, speed: a === "slowed" ? 0.85 : c.losslessSpeed, reverb: a === "slowed" ? true : c.reverbEnabled, karaoke: c.vocalEnabled && c.vocalLevel < 40, bassDb: c.bassEnabled ? c.bassGainDb : 0, peqBands: c.peqEnabled ? c.peqBands : [], format: "flac" }) })).json();
            }
            Spicetify.showNotification?.(resp.ok ? `Done: ${resp.file} (in TaurusReverb\\exports)` : (resp.error || "Failed"), !resp.ok);
          },
        });
        bs.append(bp, bSpec, bCvt);
        if (f.deletable !== false) {
          const bd = document.createElement("button"); bd.className = "ts-btn ts-btn-danger"; bd.textContent = "✕"; bd.onclick = () => losslessMgr.deleteFile(f.name);
          bs.appendChild(bd);
        }
        it.appendChild(bs); cLib.appendChild(it);
      }
      body.appendChild(cLib);

      // 24-bit WAV Stream Recorder
      const cRec = document.createElement("div"); cRec.className = "ts-card";
      const rr = document.createElement("div"); rr.className = "ts-row";
      rr.innerHTML = `<div><div class="ts-label">Internal 24-bit WAV Recorder</div><div class="ts-hint">${escHtml(sys.recording ? `Recording ${sys.recordFile} (${sys.recordSec.toFixed(1)}s)` : "TaurusReverb\\recordings\\")}</div></div>`;
      if (sys.recording) {
        const bSt = document.createElement("button"); bSt.className = "ts-btn ts-btn-danger"; bSt.textContent = "Stop REC";
        bSt.onclick = () => fetch(`${API}/api/record/stop`, { method: "POST" }).then(() => fetchState(true)); rr.appendChild(bSt);
      } else {
        const bPost = document.createElement("button"); bPost.className = "ts-btn ts-btn-pri"; bPost.textContent = "REC Post-DSP";
        bPost.onclick = () => fetch(`${API}/api/record/start`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: tr?.rawTitle ? `${tr.artist} - ${tr.rawTitle}` : "Spotify-Mix", postDsp: true }) }).then(() => fetchState(true));
        const bDry = document.createElement("button"); bDry.className = "ts-btn"; bDry.textContent = "REC Dry";
        bDry.onclick = () => fetch(`${API}/api/record/start`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: tr?.rawTitle ? `${tr.artist} - ${tr.rawTitle} (Dry)` : "Spotify-Dry", postDsp: false }) }).then(() => fetchState(true));
        rr.append(bPost, bDry);
      }
      cRec.appendChild(rr); body.appendChild(cRec);

    // ==================== TAB 4: AMBIENT / FOCUS / SLEEP ====================
    } else if (activeTab === "ambient") {
      const cAmb = document.createElement("div"); cAmb.className = "ts-card";
      cAmb.appendChild(makeOptRow("Ambient Sounds (Native WASAPI Mixer)", state.connected ? "Synthesized in C++ audio engine" : "Standalone WebAudio Mode", local.ambientEnabled, (v) => { local.ambientEnabled = v; saveLocalPrefs(); ambientEngine.sync(); syncButton(); renderPanel(); }));
      cAmb.appendChild(makeSlider("Ambient Master", Math.round(local.ambientMaster * 100), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => { local.ambientMaster = v / 100; saveLocalPrefs(); ambientEngine.sync(); }));
      for (const [key, label] of [["rain", "Rain"], ["fire", "Crackling Fire"], ["ocean", "Ocean Waves"], ["brown", "Brown Noise (Focus)"], ["cafe", "Coffee Shop Murmur"]]) {
        cAmb.appendChild(makeSlider(label, Math.round((local.ambientLevels[key] || 0) * 100), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => {
          local.ambientLevels[key] = v / 100; if (v > 0 && !local.ambientEnabled) local.ambientEnabled = true; saveLocalPrefs(); ambientEngine.sync(); syncButton();
        }));
      }
      cAmb.appendChild(makeOptRow("Pause ambient during podcasts", "", local.ambientPodcastPause, (v) => { local.ambientPodcastPause = v; saveLocalPrefs(); renderPanel(); }));
      body.appendChild(cAmb);

      // A10: Binaural Beats Focus Engine
      const cBin = document.createElement("div"); cBin.className = "ts-card";
      cBin.appendChild(makeOptRow("Binaural Beats Focus Engine (Headphones)", "Pure stereo L/R phase-locked oscillators in C++", c.binauralEnabled, (v) => pushConfig({ binauralEnabled: v })));
      const bg = document.createElement("div"); bg.className = "ts-grid5";
      [["Delta 2Hz", 2], ["Theta 6Hz", 6], ["Alpha 10Hz", 10], ["Beta 16Hz", 16], ["Gamma 40Hz", 40]].forEach(([lbl, hz]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (c.binauralEnabled && Math.abs(c.binauralBeatHz - hz) < 1 ? " sel" : "");
        b.style.textAlign = "center"; b.textContent = lbl;
        b.onclick = () => pushConfig({ binauralEnabled: true, binauralBeatHz: hz }); bg.appendChild(b);
      });
      cBin.append(bg,
        makeSlider("Carrier Pitch", Math.round(c.binauralCarrierHz || 200), 100, 400, 5, (v) => `${Math.round(v)} Hz`, (v) => pushConfig({ binauralCarrierHz: v }, false)),
        makeSlider("Beat Frequency", Number(c.binauralBeatHz || 10).toFixed(1), 1, 40, 0.5, (v) => `${Number(v).toFixed(1)} Hz`, (v) => pushConfig({ binauralBeatHz: v }, false)),
        makeSlider("Binaural Level", Math.round(c.binauralLevel || 25), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ binauralLevel: v }, false))
      );
      body.appendChild(cBin);

      // D4: Smart Sleep Timer (Mins / End-of-Track / End-of-Album + Fade + PC Sleep)
      const cSlp = document.createElement("div"); cSlp.className = "ts-card";
      const rem = ambientEngine.remainingText();
      cSlp.innerHTML = `<div class="ts-label">Smart Sleep Timer (with ${local.sleepFadeSec || 30}s Fade-Out)</div><div class="ts-hint">${rem ? `Active: ${rem}` : "Select minutes or end-of-track/album"}</div>`;
      const sg = document.createElement("div"); sg.className = "ts-grid4";
      [[0, "mins", "Off"], [15, "mins", "15 min"], [30, "mins", "30 min"], [60, "mins", "60 min"], [0, "endTrack", "End Track"], [0, "endAlbum", "End Album"]].forEach(([m, md, lbl]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + ((md === "mins" ? (local.sleepMode === "mins" && local.sleepMinutes === m) : local.sleepMode === md) ? " sel" : "");
        b.textContent = lbl; b.onclick = () => { ambientEngine.setSleepTimer(m, md); renderPanel(); }; sg.appendChild(b);
      });
      cSlp.append(sg, makeOptRow("Suspend PC when sleep timer finishes", "Calls Windows SetSuspendState / macOS pmset", local.sleepPc, (v) => { local.sleepPc = v; saveLocalPrefs(); renderPanel(); }));
      body.appendChild(cSlp);

    // ==================== TAB 5: DJ / PLAY / PRACTICE ====================
    } else if (activeTab === "dj") {
      // B3 + J3: Live Audiophile & Musical Key/Chord Meters
      const cM = document.createElement("div"); cM.className = "ts-card";
      const mt = state.meters;
      cM.innerHTML = `<div class="ts-label">Live Audiophile & Musical Meters</div>
        <div class="ts-grid4">
          <div class="ts-pill" style="cursor:default">BPM<small id="ts-m-bpm">${mt.bpm > 0 ? Math.round(mt.bpm) + " BPM" : "..."}</small></div>
          <div class="ts-pill" style="cursor:default">Chord/Key<small id="ts-m-chord">${escHtml(studioPro.detectLiveChord(mt.chroma))}</small></div>
          <div class="ts-pill" style="cursor:default">LUFS<small id="ts-m-lufs">${mt.lufs > -65 ? mt.lufs.toFixed(1) : "-∞"}</small></div>
          <div class="ts-pill" style="cursor:default">Int LUFS<small id="ts-m-lufs-int">${mt.lufsIntegrated > -65 ? mt.lufsIntegrated.toFixed(1) : "-∞"}</small></div>
          <div class="ts-pill" style="cursor:default">True Peak<small id="ts-m-peak">${mt.truePeakDb > -80 ? mt.truePeakDb.toFixed(1) + " dBTP" : "-∞"}</small></div>
          <div class="ts-pill" style="cursor:default">Dynamic DR<small id="ts-m-dr">${mt.dynamicRangeDb > 0.1 ? "DR " + mt.dynamicRangeDb.toFixed(1) : "--"}</small></div>
          <div class="ts-pill" style="cursor:default">Phase<small id="ts-m-phase">${mt.phaseCorr >= 0 ? "+" : ""}${Number(mt.phaseCorr || 0).toFixed(2)}</small></div>
          <div class="ts-pill" style="cursor:default">Limiter<small id="ts-m-clip" style="color:${mt.clipping ? "#f87171" : "#86efac"}">${mt.clipping ? "CLIP!" : "CLEAN"}</small></div>
        </div>`;
      body.appendChild(cM);

      // D1/D2: Harmonic AutoMix + DJ-Set Queue Sorter
      const cDj = document.createElement("div"); cDj.className = "ts-card";
      cDj.append(
        makeOptRow("Harmonic AutoMix (220 Hz Bass-Swap)", "Smooth bass-cut outro into next track bass drop", local.autoMixEnabled, (v) => { local.autoMixEnabled = v; saveLocalPrefs(); djTools.resetAutoMixDsp(); djTools.ensureAutoMixLoop(); syncButton(); renderPanel(); }),
        makeSlider("AutoMix Window", local.autoMixSec || 6, 3, 12, 1, (v) => `${Math.round(v)} s`, (v) => { local.autoMixSec = v; saveLocalPrefs(); })
      );
      const amRow = document.createElement("div"); amRow.className = "ts-row";
      amRow.innerHTML = `<div class="ts-hint">Status: <b id="ts-am-status" style="color:#93c5fd">${escHtml(djTools.getAutoMixStatus())}</b></div>`;
      const bTestAm = document.createElement("button"); bTestAm.className = "ts-btn ts-btn-pri"; bTestAm.textContent = "Test AutoMix"; bTestAm.onclick = () => djTools.testAutoMixNow();
      amRow.appendChild(bTestAm); cDj.appendChild(amRow);
      const qActs = document.createElement("div"); qActs.className = "ts-wrap";
      const bHarm = document.createElement("button"); bHarm.className = "ts-btn ts-btn-pri"; bHarm.textContent = "Harmonic Queue Sort (Camelot)"; bHarm.onclick = () => librarySocial.sortQueueHarmonically();
      const bShuf = document.createElement("button"); bShuf.className = "ts-btn"; bShuf.textContent = "True Shuffle"; bShuf.onclick = () => djTools.trueShuffleQueue();
      const bRad = document.createElement("button"); bRad.className = "ts-btn"; bRad.textContent = "Smart Radio"; bRad.onclick = () => djTools.startSmartRadio();
      qActs.append(bHarm, bShuf, bRad); cDj.appendChild(qActs);
      cDj.append(
        makeOptRow("Leading + Trailing Silence Trimmer", "Auto-skips silent intros & dead air tails", c.trimSilenceEnabled, (v) => { pushConfig({ trimSilenceEnabled: v }); visualizer.sync(); }),
        makeOptRow("Stop After Current Track", "", local.stopAfterTrack, (v) => { local.stopAfterTrack = v; saveLocalPrefs(); renderPanel(); }),
        makeOptRow("Smooth Play/Pause Fade", "", c.smoothFadeEnabled, (v) => pushConfig({ smoothFadeEnabled: v })),
        makeOptRow("Mouse Wheel Fine Control", "", local.wheelFineControl, (v) => { local.wheelFineControl = v; saveLocalPrefs(); renderPanel(); })
      );
      body.appendChild(cDj);

      // D3: CDJ Hot-Cues 1-4 + J4 Metronome & Tap Tempo + J5 Speed-Ramp A-B Loop + J6 Micro-Sampler
      const cLp = document.createElement("div"); cLp.className = "ts-card";
      const curTr = getCurrentTrack();
      const cues = (curTr?.uri && local.hotCues?.[curTr.uri]) || [null, null, null, null];
      const fmtS = (ms) => ms == null ? "--:--" : `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
      cLp.innerHTML = `<div class="ts-label">CDJ Hot-Cues (Alt+1..4) & Practice Loop / Micro-Sampler</div>`;
      const cueG = document.createElement("div"); cueG.className = "ts-grid4";
      [0, 1, 2, 3].forEach((idx) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (cues[idx] != null ? " sel" : "");
        b.innerHTML = `CUE ${idx + 1}<small>${fmtS(cues[idx])}</small>`; b.title = "Click: Set/Jump · Right-click: Clear";
        b.onclick = () => djTools.triggerHotCue(idx);
        b.oncontextmenu = (e) => { e.preventDefault(); djTools.clearHotCue(idx); };
        cueG.appendChild(b);
      });
      cLp.appendChild(cueG);

      const lp = djTools.getLoop();
      const lpBtns = document.createElement("div"); lpBtns.className = "ts-wrap";
      const bA = document.createElement("button"); bA.className = "ts-btn"; bA.textContent = `Set A (${fmtS(lp.a)})`; bA.onclick = djTools.setA;
      const bB = document.createElement("button"); bB.className = "ts-btn"; bB.textContent = `Set B (${fmtS(lp.b)})`; bB.onclick = djTools.setB;
      const bRamp = document.createElement("button"); bRamp.className = "ts-btn" + (lp.rampEnabled ? " ts-btn-pri" : ""); bRamp.textContent = lp.rampEnabled ? "Speed-Ramp ON (+5%)" : "Speed-Ramp";
      bRamp.onclick = () => djTools.setRamp(!lp.rampEnabled, 0.05);
      const bCl = document.createElement("button"); bCl.className = "ts-btn ts-btn-danger"; bCl.textContent = "Clear"; bCl.onclick = djTools.clearLoop;
      lpBtns.append(bA, bB, bRamp, bCl); cLp.appendChild(lpBtns);

      // Micro-Sampler 24-bit WAV Loop Chopper
      const smpRow = document.createElement("div"); smpRow.className = "ts-wrap";
      [4, 8, 16].forEach((bars) => {
        const b = document.createElement("button"); b.className = "ts-btn"; b.textContent = `Chop ${bars}-Bar WAV`;
        b.onclick = async () => {
          const bpm = state.meters.bpm > 55 ? state.meters.bpm : (c.metronomeBpm || 120);
          const r = await (await fetch(`${API}/api/sample/capture`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bars, bpm, name: curTr?.title || "Loop" }) })).json();
          Spicetify.showNotification?.(r.ok ? `Captured 24-bit zero-crossing loop: ${r.file}` : "Need audio playing to capture loop", !r.ok);
        };
        smpRow.appendChild(b);
      });
      cLp.appendChild(smpRow);

      // J4 Sample-Accurate Metronome & Tap Tempo
      cLp.append(
        makeOptRow("Sample-Accurate Metronome", `Click track in C++ (${Math.round(c.metronomeBpm || 120)} BPM)`, c.metronomeEnabled, (v) => pushConfig({ metronomeEnabled: v })),
        makeSlider("Metronome BPM", Math.round(c.metronomeBpm || 120), 40, 240, 1, (v) => `${Math.round(v)} BPM`, (v) => pushConfig({ metronomeBpm: v }, false))
      );
      const metBtns = document.createElement("div"); metBtns.className = "ts-wrap";
      const bTap = document.createElement("button"); bTap.className = "ts-btn ts-btn-pri"; bTap.textContent = "Tap Tempo"; bTap.onclick = studioPro.tapTempo;
      const bSub = document.createElement("button"); bSub.className = "ts-btn"; bSub.textContent = c.metronomeSubdiv === 2 ? "Subdiv: Eighth (8th)" : "Subdiv: Quarter (4th)";
      bSub.onclick = () => pushConfig({ metronomeSubdiv: c.metronomeSubdiv === 2 ? 1 : 2 });
      metBtns.append(bTap, bSub); cLp.appendChild(metBtns); body.appendChild(cLp);

      // D6 Smart Radio Filter Rules + K4 Fatigue Cooldown + Blocklist
      const cBlk = document.createElement("div"); cBlk.className = "ts-card";
      cBlk.innerHTML = `<div class="ts-label">Smart Queue Rules, Fatigue Cooldown & Blocklist</div>`;
      const rr = local.radioRules;
      const rGrid = document.createElement("div"); rGrid.className = "ts-grid3";
      [["Skip Live", "skipLive"], ["Skip Remix", "skipRemix"], ["Skip Sped/Slow", "skipSpedSlow"], ["Skip Clean", "skipClean"], ["Skip Acoustic", "skipAcoustic"], ["Skip Instrum.", "skipInstrumental"]].forEach(([lbl, k]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (rr[k] ? " sel" : ""); b.textContent = lbl;
        b.onclick = () => { rr[k] = !rr[k]; saveLocalPrefs(); renderPanel(); }; rGrid.appendChild(b);
      });
      cBlk.append(rGrid,
        makeOptRow("Song Fatigue Auto-Skip", `Skips songs played >=${local.fatigueCooldown.maxPlays}x in last ${local.fatigueCooldown.windowDays} days`, local.fatigueCooldown.enabled, (v) => { local.fatigueCooldown.enabled = v; saveLocalPrefs(); renderPanel(); })
      );
      const blkBtns = document.createElement("div"); blkBtns.className = "ts-wrap";
      const bBA = document.createElement("button"); bBA.className = "ts-btn"; bBA.textContent = "+ Block Artist";
      bBA.onclick = () => studioPro.openInputModal({ title: "Block Artist (Auto-Skip)", initialValue: curTr?.artist?.split(",")[0] || "", okLabel: "Block", onConfirm: (name) => { if (name.trim() && !local.blockedArtists.includes(name.trim())) { local.blockedArtists.push(name.trim()); saveLocalPrefs(); renderPanel(); } } });
      const bBK = document.createElement("button"); bBK.className = "ts-btn"; bBK.textContent = "+ Block Keyword";
      bBK.onclick = () => studioPro.openInputModal({ title: "Block Title Keyword", placeholder: "e.g. remix, live", okLabel: "Block", onConfirm: (kw) => { if (kw.trim() && !local.blockedKeywords.includes(kw.trim())) { local.blockedKeywords.push(kw.trim()); saveLocalPrefs(); renderPanel(); } } });
      blkBtns.append(bBA, bBK); cBlk.appendChild(blkBtns);
      const chips = document.createElement("div"); chips.className = "ts-wrap";
      local.blockedArtists.forEach((a, i) => { const ch = document.createElement("button"); ch.className = "ts-btn ts-btn-danger"; ch.textContent = `Artist: ${a} ✕`; ch.onclick = () => { local.blockedArtists.splice(i, 1); saveLocalPrefs(); renderPanel(); }; chips.appendChild(ch); });
      local.blockedKeywords.forEach((k, i) => { const ch = document.createElement("button"); ch.className = "ts-btn ts-btn-danger"; ch.textContent = `KW: ${k} ✕`; ch.onclick = () => { local.blockedKeywords.splice(i, 1); saveLocalPrefs(); renderPanel(); }; chips.appendChild(ch); });
      if (chips.childElementCount) cBlk.appendChild(chips);
      body.appendChild(cBlk);

    // ==================== TAB 6: LYRICS / VISUALS / UI ====================
    } else if (activeTab === "lyrics") {
      // Animated Art, B2 WebGL Shader, L1 Custom Override, L5 Theater, L7 Cover Flow, B6 Deck Mode
      const cMot = document.createElement("div"); cMot.className = "ts-card";
      cMot.append(
        makeOptRow("Animated Artwork (Apple Music + Canvas)", "", local.animatedArtwork, (v) => { local.animatedArtwork = v; saveLocalPrefs(); coverEngine.syncVisuals(); renderPanel(); }),
        makeOptRow("Animated Wallpaper Backdrop", "", local.animatedWallpaper, (v) => { local.animatedWallpaper = v; saveLocalPrefs(); applyUiTweaks(); coverEngine.syncVisuals(); renderPanel(); }),
        makeOptRow("WebGL Audio-Reactive Liquid Mesh Shader", "GPU procedural fluid mesh driven by real sub-bass energy", local.webglMesh, (v) => { local.webglMesh = v; saveLocalPrefs(); applyUiTweaks(); coverEngine.syncVisuals(); visualizer.sync(); renderPanel(); })
      );
      const mStat = document.createElement("div"); mStat.className = "ts-hint"; mStat.id = "ts-motion-status"; mStat.style.color = "#bae6fd"; mStat.textContent = coverEngine.getMotionStatusText();
      cMot.appendChild(mStat);
      const motBtns = document.createElement("div"); motBtns.className = "ts-wrap";
      const bPip = document.createElement("button"); bPip.className = "ts-btn ts-btn-pri"; bPip.textContent = floatingPipBar.isOpen() ? "Close Floating Bar" : "Floating PiP Bar";
      bPip.onclick = () => floatingPipBar.isOpen() ? (floatingPipBar.close(), renderPanel()) : floatingPipBar.open();
      const bFs = document.createElement("button"); bFs.className = "ts-btn"; bFs.textContent = "Fullscreen (Shift+F)"; bFs.onclick = () => { setOpen(false); fullscreenView.setOpen(true); };
      const bCf = document.createElement("button"); bCf.className = "ts-btn"; bCf.textContent = "3D Cover Flow"; bCf.onclick = () => { setOpen(false); librarySocial.coverFlow.open(); };
      const bTh = document.createElement("button"); bTh.className = "ts-btn"; bTh.textContent = "2nd-Monitor Theater"; bTh.onclick = () => librarySocial.openTheaterPopout();
      const bL1 = document.createElement("button"); bL1.className = "ts-btn"; bL1.textContent = "Custom Cover/Video";
      bL1.onclick = () => {
        const cur = getCurrentTrack(); if (!cur?.uri) return;
        const fi = document.createElement("input"); fi.type = "file"; fi.accept = "image/*,video/webm,video/mp4";
        fi.onchange = async () => {
          const f = fi.files?.[0]; if (!f) return;
          const b64 = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result || "")); r.readAsDataURL(f); });
          const resp = await (await fetch(`${SLSK_API}/artwork/custom`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trackKey: cur.uri, dataBase64: b64, mime: f.type || "image/jpeg" }) })).json();
          if (resp.ok) { state.customArt = resp.items || {}; coverEngine.loadMotionForTrack(cur); Spicetify.showNotification?.("Custom local cover/video applied!"); }
          else Spicetify.showNotification?.(resp.error || "Upload failed", true);
        };
        fi.click();
      };
      motBtns.append(bPip, bFs, bCf, bTh, bL1); cMot.appendChild(motBtns); body.appendChild(cMot);

      // E1-E5: Lyrics Engine, Language Study, LRC Offset, Tap-to-Sync, Lyric Card, Dossier
      const cLy = document.createElement("div"); cLy.className = "ts-card";
      cLy.append(
        makeOptRow("Word-by-Word Synced Lyrics (ELRC / LRCLIB)", "", local.lyricsEnabled, (v) => { local.lyricsEnabled = v; saveLocalPrefs(); if (v) lyricsEngine.loadForTrack(getCurrentTrack(), true); lyricsEngine.renderOverlay(); renderPanel(); }),
        makeOptRow("Romanize Lyrics (JP/KR/RU/GR)", "", local.lyricsRomanize, (v) => { local.lyricsRomanize = v; if (v) local.lyricsEnabled = true; saveLocalPrefs(); lyricsEngine.loadForTrack(getCurrentTrack(), true); renderPanel(); }),
        makeOptRow("Live Lyrics Translation", "", local.lyricsTranslate, (v) => { local.lyricsTranslate = v; if (v) local.lyricsEnabled = true; saveLocalPrefs(); lyricsEngine.loadForTrack(getCurrentTrack(), true); renderPanel(); }),
        makeOptRow("Language Learning Mode (Click Words)", `Click any lyric word to define & save (${(local.glossary || []).length} saved)`, local.langStudyMode, (v) => { local.langStudyMode = v; saveLocalPrefs(); lyricsEngine.renderOverlay(); fullscreenView.updateLyric(); renderPanel(); })
      );
      const offRow = document.createElement("div"); offRow.className = "ts-wrap";
      [[-250, "-250ms"], [-50, "-50ms"], [50, "+50ms"], [250, "+250ms"]].forEach(([d, lbl]) => {
        const b = document.createElement("button"); b.className = "ts-btn"; b.textContent = lbl; b.onclick = () => lyricsEngine.adjustOffsetMs(d); offRow.appendChild(b);
      });
      const bTapSync = document.createElement("button"); bTapSync.className = "ts-btn"; bTapSync.textContent = "Tap-to-Sync"; bTapSync.onclick = () => studioPro.openTapToSyncEditor();
      const bCard1 = document.createElement("button"); bCard1.className = "ts-btn ts-btn-pri"; bCard1.textContent = "Lyric Card 1:1"; bCard1.onclick = () => studioPro.generateLyricCard("1:1");
      const bCard9 = document.createElement("button"); bCard9.className = "ts-btn"; bCard9.textContent = "Lyric Card 9:16"; bCard9.onclick = () => studioPro.generateLyricCard("9:16");
      const bGlos = document.createElement("button"); bGlos.className = "ts-btn"; bGlos.textContent = "Export Glossary"; bGlos.onclick = lyricsEngine.exportGlossaryCsv;
      const bDos = document.createElement("button"); bDos.className = "ts-btn"; bDos.textContent = "Track Dossier";
      bDos.onclick = async () => { dossierPreview = { loading: true }; renderPanel(); dossierPreview = await fetchTrackDossierData(getCurrentTrack()); renderPanel(); };
      offRow.append(bTapSync, bCard1, bCard9, bGlos, bDos);
      const lyPrev = document.createElement("div"); lyPrev.className = "ts-preview"; lyPrev.id = "ts-lyrics-preview"; lyPrev.innerHTML = lyricsEngine.renderPreviewHtml();
      cLy.append(lyPrev, offRow);
      if (dossierPreview) {
        const dp = document.createElement("div"); dp.className = "ts-preview";
        if (dossierPreview.loading) dp.textContent = "Loading MusicBrainz credits & Wikipedia dossier...";
        else {
          const crs = (dossierPreview.credits || []).slice(0, 6).map((x) => `${escHtml(x.role)}: ${escHtml(x.name)}`).join(" · ");
          dp.innerHTML = `<div style="font-size:11.5px;color:#bae6fd">${escHtml(dossierPreview.releaseDate || "")} ${dossierPreview.isrc ? "· ISRC " + escHtml(dossierPreview.isrc) : ""}</div>` +
            (crs ? `<div class="ts-hint" style="margin-top:3px"><b>Credits:</b> ${crs}</div>` : "") +
            (dossierPreview.summary ? `<div class="ts-hint" style="margin-top:3px">${escHtml(dossierPreview.summary)}</div>` : "");
        }
        cLy.appendChild(dp);
      }
      body.appendChild(cLy);

      // B1/B4: 60 FPS Visualizer (6 Modes)
      const cViz = document.createElement("div"); cViz.className = "ts-card";
      cViz.appendChild(makeOptRow("Live 60 FPS Visualizer", "FFT, Oscilloscope, VU, Stereo Vectorscope & Waterfall Spectrogram", local.visualizer, (v) => { local.visualizer = v; saveLocalPrefs(); visualizer.sync(); renderPanel(); }));
      const vm = document.createElement("div"); vm.className = "ts-grid3";
      [["bars", "FFT Bars"], ["mirror", "Mirrored"], ["scope", "Oscilloscope"], ["vu", "VU Meter"], ["vector", "Vectorscope"], ["waterfall", "Waterfall"]].forEach(([id, lbl]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (local.vizMode === id ? " sel" : ""); b.textContent = lbl;
        b.onclick = () => { local.vizMode = id; local.visualizer = true; saveLocalPrefs(); visualizer.sync(); renderPanel(); }; vm.appendChild(b);
      });
      cViz.appendChild(vm); body.appendChild(cViz);

      // Theme Studio + Layout Presets + Modular Bloat Cleaner
      const cTh = document.createElement("div"); cTh.className = "ts-card";
      cTh.innerHTML = `<div class="ts-label">Themes, Layouts, Theme Studio & Bloat Cleaner</div>`;
      const tg = document.createElement("div"); tg.className = "ts-grid3";
      [["taurusGlass", "TaurusGlass"], ["amoled", "AMOLED #000"], ["appleDark", "Apple Dark"], ["appleLight", "Apple Light"], ["spotifyClean", "Spotify Clean"]].forEach(([id, lbl]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (local.themePreset === id ? " sel" : ""); b.textContent = lbl;
        b.onclick = () => { local.themePreset = id; saveLocalPrefs(); applyUiTweaks(); coverEngine.syncVisuals(); renderPanel(); }; tg.appendChild(b);
      });
      const lg = document.createElement("div"); lg.className = "ts-grid5";
      [["default", "Default"], ["appleMusic", "Apple"], ["tidal", "Tidal"], ["compact", "Compact"], ["winamp", "Winamp"]].forEach(([id, lbl]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (local.layoutPreset === id ? " sel" : ""); b.style.textAlign = "center"; b.textContent = lbl;
        b.onclick = () => { local.layoutPreset = id; saveLocalPrefs(); applyUiTweaks(); renderPanel(); }; lg.appendChild(b);
      });
      cTh.append(tg, lg,
        makeOptRow("Theme Studio (Custom Blur / Opacity / Accent)", "", local.themeStudio.enabled, (v) => { local.themeStudio.enabled = v; saveLocalPrefs(); applyUiTweaks(); renderPanel(); })
      );
      if (local.themeStudio.enabled) {
        cTh.append(
          makeSlider("Glass Blur", local.themeStudio.blurPx, 0, 48, 2, (v) => `${v} px`, (v) => { local.themeStudio.blurPx = v; saveLocalPrefs(); applyUiTweaks(); }),
          makeSlider("Surface Opacity", Math.round(local.themeStudio.opacity * 100), 30, 96, 2, (v) => `${v}%`, (v) => { local.themeStudio.opacity = v / 100; saveLocalPrefs(); applyUiTweaks(); }),
          makeSlider("Corner Radius", local.themeStudio.radiusPx, 0, 26, 2, (v) => `${v} px`, (v) => { local.themeStudio.radiusPx = v; saveLocalPrefs(); applyUiTweaks(); })
        );
        const tsRow = document.createElement("div"); tsRow.className = "ts-row";
        const cPick = document.createElement("input"); cPick.type = "color"; cPick.value = local.themeStudio.accentHex || "#1ed760";
        cPick.oninput = () => { local.themeStudio.accentHex = cPick.value; saveLocalPrefs(); applyUiTweaks(); };
        const bExpCss = document.createElement("button"); bExpCss.className = "ts-btn"; bExpCss.textContent = "Export Theme .css";
        bExpCss.onclick = () => {
          const blob = new Blob([buildThemeStudioCss()], { type: "text/css" });
          const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "taurus-custom-theme.css"; a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        };
        tsRow.append(cPick, bExpCss); cTh.appendChild(tsRow);
      }
      // O1 Modular Bloat Cleaner pills
      const bl = local.bloat;
      const blG = document.createElement("div"); blG.className = "ts-grid4";
      [["Merch", "merch"], ["Concerts", "concerts"], ["Videos", "videos"], ["Home Chips", "homeChips"], ["Podcasts", "podcasts"], ["Audiobooks", "audiobooks"], ["SmartShuf", "smartShuffle"], ["RightBar", "nowPlayingRight"]].forEach(([lbl, k]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (bl[k] ? " sel" : ""); b.textContent = `Hide ${lbl}`;
        b.onclick = () => { bl[k] = !bl[k]; saveLocalPrefs(); applyUiTweaks(); renderPanel(); }; blG.appendChild(b);
      });
      cTh.append(blG,
        makeOptRow("Zen Mode (Hide Sidebars)", "", local.zenMode, (v) => { local.zenMode = v; saveLocalPrefs(); applyUiTweaks(); renderPanel(); }),
        makeOptRow("Title Cleaner", "", local.titleCleaner, (v) => { local.titleCleaner = v; saveLocalPrefs(); applyDomTitleCleaner(); renderPanel(); })
      );
      body.appendChild(cTh);

    // ==================== TAB 7: STATS / LIBRARY ====================
    } else if (activeTab === "stats") {
      // K7: Wrapped + 52-Week Annual Heatmap
      const sum = playStats.computeSummary();
      const cWr = document.createElement("div"); cWr.className = "ts-card";
      cWr.innerHTML = `<div class="ts-label">Live Local Wrapped & Activity Heatmap</div>
        <div class="ts-grid3">
          <div class="ts-pill" style="cursor:default">Plays<small>${sum.totalPlays}</small></div>
          <div class="ts-pill" style="cursor:default">Minutes<small>${sum.totalMins} min</small></div>
          <div class="ts-pill" style="cursor:default">Peak Hour<small>${String(sum.peakHour).padStart(2, "0")}:00</small></div>
        </div>
        <div style="margin-top:4px">${librarySocial.renderHeatmapSvg(sum.byDay)}</div>`;
      if (sum.topArtists.length) {
        const ta = document.createElement("div"); ta.className = "ts-hint";
        ta.innerHTML = `<b>Top Artists:</b> ` + sum.topArtists.slice(0, 5).map(([n, cnt]) => `${escHtml(n)} (${cnt})`).join(" · ");
        cWr.appendChild(ta);
      }
      body.appendChild(cWr);

      // K8: 1-5 Star Ratings & Private Track Notes + Mood Tags
      const cRate = document.createElement("div"); cRate.className = "ts-card";
      const curTr = getCurrentTrack();
      const curRec = (curTr?.uri && local.ratings?.[curTr.uri]) || { stars: 0, note: "" };
      cRate.innerHTML = `<div class="ts-label">Star Rating, Notes & Mood Tags</div><div class="ts-hint">${escHtml(curTr?.title ? `${curTr.artist} — ${curTr.title}` : "Play a track to rate or tag")}</div>`;
      const stRow = document.createElement("div"); stRow.className = "ts-wrap";
      [1, 2, 3, 4, 5].forEach((n) => {
        const b = document.createElement("button"); b.className = "ts-btn" + (curRec.stars >= n ? " ts-btn-pri" : ""); b.textContent = "★";
        b.onclick = () => { if (curTr?.uri) librarySocial.setTrackRating(curTr.uri, n); }; stRow.appendChild(b);
      });
      const bNote = document.createElement("button"); bNote.className = "ts-btn"; bNote.textContent = curRec.note ? "Edit Note" : "+ Note";
      bNote.onclick = () => { if (curTr?.uri) librarySocial.editTrackNote(curTr.uri); };
      const bAddTag = document.createElement("button"); bAddTag.className = "ts-btn"; bAddTag.textContent = "+ Mood Tag";
      bAddTag.onclick = () => {
        if (!curTr?.uri) return;
        studioPro.openInputModal({
          title: "Add Mood Tag", placeholder: "gym, focus, late-night", okLabel: "Add Tag",
          onConfirm: (raw) => {
            const tag = raw.trim().toLowerCase().replace(/^#/, ""); if (!tag) return;
            const rec = local.trackTags[curTr.uri] || { title: curTr.rawTitle, artist: curTr.artist, tags: [] };
            if (!rec.tags.includes(tag)) rec.tags.push(tag);
            local.trackTags[curTr.uri] = rec; saveLocalPrefs(); renderPanel();
          },
        });
      };
      stRow.append(bNote, bAddTag); cRate.appendChild(stRow);
      if (curRec.note) { const nt = document.createElement("div"); nt.className = "ts-preview"; nt.style.fontSize = "11.5px"; nt.textContent = curRec.note; cRate.appendChild(nt); }
      body.appendChild(cRate);

      // K1-K6: Library Super-Tools (Smart Playlists, Ghost Fixer, Set Ops, Universal Importer, Clean Releases)
      const cPl = document.createElement("div"); cPl.className = "ts-card";
      cPl.innerHTML = `<div class="ts-label">Playlist & Discovery Power Tools</div>`;
      const pb = document.createElement("div"); pb.className = "ts-wrap";
      const mkB = (lbl, cls, fn) => { const b = document.createElement("button"); b.className = "ts-btn " + cls; b.textContent = lbl; b.onclick = fn; return b; };
      pb.append(
        mkB("Smart Playlist (4★+)", "ts-btn-pri", () => librarySocial.runSmartPlaylistRules({ minRating: 4, name: "Taurus 4★+ Favorites" })),
        mkB("Local FLAC Mix", "", () => librarySocial.runSmartPlaylistRules({ onlyLossless: true, name: "Taurus True Lossless" })),
        mkB("Fix Ghost Tracks", "", () => librarySocial.fixGhostTracks()),
        mkB("Set Ops (Merge/Diff)", "", () => librarySocial.openPlaylistSetOpsModal()),
        mkB("Universal Importer", "ts-btn-pri", () => librarySocial.openUniversalImporterModal()),
        mkB("Clean Releases Radar", "", async () => { Spicetify.showNotification?.("Scanning followed artists..."); await librarySocial.fetchCleanNewReleases(false); renderPanel(); }),
        mkB("Remove Duplicates", "ts-btn-danger", () => playlistTools.removeDuplicates()),
        mkB("JSON", "", () => playlistTools.exportPlaylist("json")),
        mkB("CSV", "", () => playlistTools.exportPlaylist("csv")),
        mkB("M3U", "", () => playlistTools.exportPlaylist("m3u"))
      );
      cPl.appendChild(pb);
      const rels = librarySocial.getCachedReleases();
      if (rels.length) {
        for (const r of rels.slice(0, 6)) {
          const row = document.createElement("div"); row.className = "ts-ll-item";
          row.innerHTML = `<div style="min-width:0"><div class="ts-ll-name">${escHtml(r.name)}</div><div class="ts-ll-meta">${escHtml(r.artist)} · ${escHtml(r.type)} · ${escHtml(r.date)}</div></div>`;
          const bPlay = document.createElement("button"); bPlay.className = "ts-btn"; bPlay.textContent = "▶";
          bPlay.onclick = () => Spicetify.Player?.playUri?.(r.uri); row.appendChild(bPlay); cPl.appendChild(row);
        }
      }
      body.appendChild(cPl);

      // Extended History Search (live focus-safe filtering)
      const cHi = document.createElement("div"); cHi.className = "ts-card";
      const hIn = document.createElement("input"); hIn.className = "ts-sel-input"; hIn.placeholder = "Search local play history (up to 10,000 plays)...";
      hIn.value = historyQuery;
      const hList = document.createElement("div"); hList.style.cssText = "display:flex;flex-direction:column;gap:5px;";
      const drawHistory = () => {
        hList.innerHTML = "";
        const qLow = historyQuery.trim().toLowerCase();
        for (const h of playStats.loadLog().slice().reverse().filter((e) => !qLow || `${e.artist} ${e.title}`.toLowerCase().includes(qLow)).slice(0, 12)) {
          const row = document.createElement("div"); row.className = "ts-ll-item";
          const dt = new Date(h.ts).toLocaleString([], { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
          row.innerHTML = `<div style="min-width:0"><div class="ts-ll-name">${escHtml(h.artist)} — ${escHtml(h.title)}</div><div class="ts-ll-meta">${dt}${h.lossless ? " · LOSSLESS" : ""}</div></div>`;
          hList.appendChild(row);
        }
      };
      hIn.oninput = () => { historyQuery = hIn.value; drawHistory(); };
      drawHistory();
      cHi.append(hIn, hList);
      body.appendChild(cHi);

    // ==================== TAB 8: SYSTEM / SOCIAL / DIAGNOSTICS ====================
    } else if (activeTab === "system") {
      // Audio Output Switcher + Exclusive Mode + Auto-Device Profile
      const cAud = document.createElement("div"); cAud.className = "ts-card";
      cAud.innerHTML = `<div class="ts-label">Audio Output & Bit-Perfect Exclusive</div>`;
      if (state.audioDevices.length) {
        const oSel = document.createElement("select"); oSel.className = "ts-sel-input";
        for (const dev of state.audioDevices) {
          const o = document.createElement("option"); o.value = dev.id; o.textContent = (dev.isDefault ? "★ " : "") + dev.name;
          if (dev.isDefault) o.selected = true; oSel.appendChild(o);
        }
        oSel.onchange = () => librarySocial.switchAudioDevice(oSel.value);
        cAud.appendChild(oSel);
      }
      cAud.append(
        makeOptRow("Bit-Perfect WASAPI Exclusive Mode", t.exclusiveActive ? "ACTIVE: Hardware exclusive stream locked" : "Bypasses Windows mixer on next device/track switch", c.exclusiveMode, (v) => pushConfig({ exclusiveMode: v })),
        makeOptRow("Auto-Switch DSP per Output Device", `Current: ${sys.audioDeviceName || "Detecting..."}`, local.autoDeviceProfiles, (v) => { local.autoDeviceProfiles = v; saveLocalPrefs(); renderPanel(); })
      );
      if (sys.audioDeviceName) {
        const dSel = document.createElement("select"); dSel.className = "ts-sel-input";
        dSel.innerHTML = `<option value="">-- Assign DSP profile to "${escHtml(sys.audioDeviceName.slice(0, 32))}" --</option>` +
          Object.keys(getAllSnapshots()).map((nm) => `<option value="${escHtml(nm)}" ${local.deviceProfiles[sys.audioDeviceName] === nm ? "selected" : ""}>${escHtml(nm)}</option>`).join("");
        dSel.onchange = () => { if (dSel.value) local.deviceProfiles[sys.audioDeviceName] = dSel.value; else delete local.deviceProfiles[sys.audioDeviceName]; saveLocalPrefs(); };
        cAud.appendChild(dSel);
      }
      body.appendChild(cAud);

      // Native Windows Desktop Integrations
      const cSys = document.createElement("div"); cSys.className = "ts-card";
      cSys.append(
        makeOptRow("Gaming & Low-RAM Mode", sys.gamingFullscreenActive ? "Fullscreen game detected -> visuals paused!" : "Auto-pauses animated video & visualizer during fullscreen games", c.gamingModeEnabled, (v) => pushConfig({ gamingModeEnabled: v })),
        makeOptRow("Dynamic Desktop Wallpaper Sync", "Blurs current album cover onto Windows wallpaper (restores on disable)", c.wallpaperSyncEnabled, (v) => pushConfig({ wallpaperSyncEnabled: v })),
        makeOptRow("Win11 Reactive Album Window Border", "", c.windowAccentBorder, (v) => pushConfig({ windowAccentBorder: v })),
        makeOptRow("Windows Taskbar Playback Progress Bar", "Shows live track progress directly on Spotify taskbar icon", c.taskbarProgressEnabled, (v) => pushConfig({ taskbarProgressEnabled: v })),
        makeOptRow("Smart Auto-Ducking (Discord / Apps)", sys.duckingActive ? "Active right now" : "Ducks Spotify during voice chat", c.duckEnabled, (v) => pushConfig({ duckEnabled: v })),
        makeOptRow("Expanded Global Hotkeys (Ctrl+Alt+...)", "R Reverb · K Karaoke · L Lossless · S Spatial · M Master · B Ambient · H HUD · W Wall · P Pause · N Next", c.hotkeysEnabled, (v) => pushConfig({ hotkeysEnabled: v })),
        makeOptRow("Native Glass Mini-HUD (w/ Live FFT)", "", c.miniHudEnabled, (v) => pushConfig({ miniHudEnabled: v })),
        makeOptRow("Track Change OSD Toast", "", c.osdToastEnabled, (v) => pushConfig({ osdToastEnabled: v }))
      );
      const bdSel = document.createElement("select"); bdSel.className = "ts-sel-input";
      [[0, "Win11 Window Material: Default"], [1, "Win11 Mica"], [2, "Win11 Acrylic"], [3, "Win11 Tabbed Mica"]].forEach(([v, l]) => {
        const o = document.createElement("option"); o.value = String(v); o.textContent = l; if ((c.windowBackdropMode || 0) === v) o.selected = true; bdSel.appendChild(o);
      });
      bdSel.onchange = () => pushConfig({ windowBackdropMode: Number(bdSel.value) });
      cSys.appendChild(bdSel); body.appendChild(cSys);

      // Discord Rich Presence Pro + Multi-Platform Scrobbler
      const cSoc = document.createElement("div"); cSoc.className = "ts-card";
      const sc = state.slsk.scrobble || {};
      cSoc.append(
        makeOptRow(
          "Discord Rich Presence Pro",
          sys.discordConnected ? "Connected to Discord (Album Cover + Listen Button + Badge)" : (c.discordRpcEnabled ? "Connecting to local Discord Desktop IPC..." : "Shows Listening status with album art & Lossless/DSP badge"),
          c.discordRpcEnabled,
          (v) => { pushConfig({ discordRpcEnabled: v }); if (v) setTimeout(() => webJamBridge.pushTrackState(), 180); }
        ),
        makeOptRow(
          "Discord Pro: Show Live Synced Lyric Line",
          "Replaces artist line in Discord with the current synced lyric",
          c.discordShowLyrics,
          (v) => {
            pushConfig({ discordShowLyrics: v });
            if (v) { lyricsEngine.loadForTrack(getCurrentTrack(), true); setTimeout(() => webJamBridge.pushTrackState(), 300); }
          }
        )
      );
      const rpcRow = document.createElement("div"); rpcRow.className = "ts-wrap";
      const rpcPresets = [
        ["Spotify", "1458014647193047042"],
        ["Apple Music", "842112189618978897"],
        ["Qobuz", "921861694190407730"],
      ];
      for (const [nm, cid] of rpcPresets) {
        const b = document.createElement("button");
        b.className = "ts-btn" + ((c.discordClientId || "1458014647193047042") === cid ? " ts-btn-pri" : "");
        b.textContent = `RPC: ${nm}`;
        b.onclick = () => { pushConfig({ discordClientId: cid, discordRpcEnabled: true }); setTimeout(() => webJamBridge.pushTrackState(), 180); };
        rpcRow.appendChild(b);
      }
      const bRpcCid = document.createElement("button"); bRpcCid.className = "ts-btn"; bRpcCid.textContent = "Custom App ID";
      bRpcCid.onclick = () => studioPro.openInputModal({
        title: "Custom Discord Application Client ID",
        hint: "Optional: paste a numeric Application ID from discord.com/developers/applications (16-22 digits):",
        initialValue: c.discordClientId || "1458014647193047042",
        okLabel: "Save & Reconnect",
        onConfirm: (val) => {
          const clean = val.replace(/\D/g, "");
          if (clean.length < 16 || clean.length > 22) { Spicetify.showNotification?.("Discord Application ID must be 16–22 digits", true); return; }
          pushConfig({ discordClientId: clean, discordRpcEnabled: true });
          setTimeout(() => webJamBridge.pushTrackState(), 200);
        },
      });
      rpcRow.appendChild(bRpcCid);
      cSoc.appendChild(rpcRow);
      cSoc.appendChild(
        makeOptRow("Multi-Platform Scrobbling", `Last.fm: ${sc.lastfmConfigured ? "ON" : "Off"} · ListenBrainz: ${sc.lbConfigured ? "ON" : "Off"} · Queued: ${sc.queuedCount || 0}`, Boolean(sc.enabled), async (v) => {
          await fetch(`${SLSK_API}/scrobble/config`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: v }) }).catch(() => {});
          losslessMgr.fetchSlsk().then(renderPanel);
        })
      );
      const bScrCfg = document.createElement("button"); bScrCfg.className = "ts-btn"; bScrCfg.textContent = "Configure ListenBrainz / Last.fm Tokens";
      bScrCfg.onclick = () => studioPro.openInputModal({
        title: "Configure Scrobbler (Encrypted Locally)",
        hint: "Enter ListenBrainz User Token (or JSON: {\"lbToken\":\"...\",\"lastfmUser\":\"...\",\"lastfmApiKey\":\"...\",\"lastfmApiSecret\":\"...\",\"lastfmPassword\":\"...\"})",
        placeholder: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx", okLabel: "Save Scrobbler",
        onConfirm: async (val) => {
          let payload = { enabled: true, lbEnabled: true, lbToken: val.trim() };
          if (val.trim().startsWith("{")) {
            try { payload = { enabled: true, ...JSON.parse(val) }; } catch {}
          }
          const r = await (await fetch(`${SLSK_API}/scrobble/config`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })).json();
          Spicetify.showNotification?.(r.ok ? "Scrobbler credentials saved!" : (r.error || "Auth failed"), !r.ok);
          losslessMgr.fetchSlsk().then(renderPanel);
        },
      });
      cSoc.appendChild(bScrCfg); body.appendChild(cSoc);

      // Listen Together (LAN + Cloudflare Quick Tunnel + Live Chat) + OBS
      const cNet = document.createElement("div"); cNet.className = "ts-card";
      const tun = state.slsk.tunnel || {};
      cNet.append(
        makeOptRow("Web Jam Listen Together + Live Room Chat", `Streaming clients: ${state.webJam.streamClients || 0}`, c.webJamEnabled, (v) => pushConfig({ webJamEnabled: v })),
        makeOptRow("Party Audio Stream (/stream.wav)", "", c.lanStreamEnabled, (v) => pushConfig({ lanStreamEnabled: v }))
      );
      const tRow = document.createElement("div"); tRow.className = "ts-wrap";
      const bTun = document.createElement("button"); bTun.className = "ts-btn ts-btn-pri";
      bTun.textContent = tun.running ? "Stop Cloudflare Tunnel" : "Share Outside LAN (Cloudflare Tunnel)";
      bTun.onclick = async () => {
        if (!c.webJamEnabled) pushConfig({ webJamEnabled: true, lanStreamEnabled: true });
        const ep = tun.running ? "/jam/tunnel/stop" : "/jam/tunnel/start";
        Spicetify.showNotification?.(tun.running ? "Stopping tunnel..." : "Opening Cloudflare Quick Tunnel...");
        const r = await (await fetch(`${SLSK_API}${ep}`, { method: "POST" })).json();
        Spicetify.showNotification?.(r.url ? `Public room live: ${r.url}` : (r.error || "Tunnel updated"), !r.ok);
        losslessMgr.fetchSlsk().then(renderPanel);
      };
      tRow.appendChild(bTun); cNet.appendChild(tRow);
      if (tun.url) {
        const tu = document.createElement("div"); tu.className = "ts-url"; tu.textContent = `Public Tunnel: ${tun.url}  (click to copy)`;
        tu.onclick = () => { navigator.clipboard?.writeText?.(tun.url); Spicetify.showNotification?.("Copied public room URL!"); };
        cNet.appendChild(tu);
      } else if ((c.webJamEnabled || c.lanStreamEnabled) && state.webJam.urls.length) {
        const u = state.webJam.urls[0];
        const ub = document.createElement("div"); ub.className = "ts-url"; ub.textContent = `LAN: ${u}  (click to copy)`;
        ub.onclick = () => { navigator.clipboard?.writeText?.(u); Spicetify.showNotification?.("Copied LAN URL"); };
        cNet.appendChild(ub);
      }
      if (c.webJamEnabled) {
        const chatBox = document.createElement("div"); chatBox.className = "ts-preview";
        chatBox.innerHTML = jamChatMessages.length
          ? jamChatMessages.slice(-6).map((m) => `<div style="font-size:10.5px"><b style="color:#86efac">${escHtml(m.user || "Guest")}:</b> ${escHtml(m.text || "")}</div>`).join("")
          : `<div class="ts-hint">Room Chat active — share the LAN or Cloudflare Tunnel URL so friends can chat & control queue.</div>`;
        const chatRow = document.createElement("div"); chatRow.className = "ts-row";
        const chatInp = document.createElement("input"); chatInp.className = "ts-sel-input"; chatInp.placeholder = "Reply in Jam Room chat..."; chatInp.value = jamChatDraft;
        chatInp.oninput = () => { jamChatDraft = chatInp.value; };
        const sendChat = async () => {
          const txt = jamChatDraft.trim(); if (!txt) return;
          jamChatDraft = "";
          await fetch(`${API}/api/jam/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ user: "Host", text: txt }) }).catch(() => {});
          await refreshJamChat(); renderPanel();
        };
        chatInp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); sendChat(); } });
        const bSend = document.createElement("button"); bSend.className = "ts-btn ts-btn-pri"; bSend.textContent = "Send"; bSend.onclick = sendChat;
        const bRefC = document.createElement("button"); bRefC.className = "ts-btn"; bRefC.textContent = "Sync"; bRefC.onclick = () => refreshJamChat().then(() => renderPanel());
        chatRow.append(chatInp, bSend, bRefC);
        cNet.append(chatBox, chatRow);
      }
      const obsBox = document.createElement("div"); obsBox.className = "ts-url"; obsBox.textContent = `OBS Browser Source: ${API}/obs  (click to copy)`;
      obsBox.onclick = () => { navigator.clipboard?.writeText?.(`${API}/obs`); Spicetify.showNotification?.("OBS URL copied"); };
      cNet.appendChild(obsBox);
      body.appendChild(cNet);

      // O2/O3/O4/G5: Pipeline Inspector, Auto-Updater, Safe Boot & Repair, Full Snapshot
      const cMnt = document.createElement("div"); cMnt.className = "ts-card";
      cMnt.append(
        makeOptRow("Auto RAM Trimmer on Minimize", sys.lastTrimFreedMb > 0 ? `Last freed: -${sys.lastTrimFreedMb.toFixed(0)} MB` : "", c.ramTrimmerEnabled, (v) => pushConfig({ ramTrimmerEnabled: v })),
        makeOptRow("Clean Links (?si=) + Telemetry Blocker", "", local.cleanLinks, (v) => { local.cleanLinks = v; local.telemetryBlock = v; saveLocalPrefs(); renderPanel(); }),
        makeOptRow("SponsorBlock (Podcasts)", `${local.sponsorSkips || 0} skipped`, local.sponsorBlock, (v) => { local.sponsorBlock = v; saveLocalPrefs(); renderPanel(); })
      );
      const mActs = document.createElement("div"); mActs.className = "ts-wrap";
      const addM = (lbl, cls, fn) => { const b = document.createElement("button"); b.className = "ts-btn " + cls; b.textContent = lbl; b.onclick = fn; mActs.appendChild(b); };
      addM("Audio Pipeline Inspector", "ts-btn-pri", async () => {
        try { state.pipeline = await (await fetch(`${API}/api/pipeline`)).json(); renderPanel(); } catch {}
      });
      addM("Check Updates", "", async () => {
        try {
          const r = await (await fetch(`${SLSK_API}/system/check-update`)).json();
          updateAvailable = Boolean(r.ok && r.updateAvailable);
          updateStatus = r.ok ? (r.updateAvailable ? `Update v${r.latestVersion} available!` : `Up to date (v${r.currentVersion})`) : (r.error || "Check failed");
        } catch { updateStatus = "Update check failed (helper offline)"; updateAvailable = false; }
        renderPanel();
      });
      if (updateAvailable) {
        addM("Install Update Now", "ts-btn-pri", async () => {
          Spicetify.showNotification?.("Starting Taurus Suite 1-click updater...");
          const r = await (await fetch(`${SLSK_API}/system/apply-update`, { method: "POST" })).json().catch(() => ({ ok: false }));
          Spicetify.showNotification?.(r.ok ? "Updater launched!" : (r.error || "Update failed"), !r.ok);
        });
      }
      addM("1-Click Repair", "", async () => {
        const r = await (await fetch(`${SLSK_API}/system/repair`, { method: "POST" })).json();
        await fetch(`${API}/api/safemode`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: false }) }).catch(() => {});
        Spicetify.showNotification?.(`Repair: ${(r.actions || []).join(" · ")}`); fetchState(true);
      });
      addM("Full Account Backup", "", () => librarySocial.exportFullAccountSnapshot());
      addM("Trim RAM", "", async () => { const r = await (await fetch(`${API}/api/system/trim-ram`, { method: "POST" })).json(); Spicetify.showNotification?.(`RAM trimmed: -${Number(r.freedMb || 0).toFixed(0)} MB`); fetchState(true); });
      addM("Clean Cache", "", async () => { const r = await (await fetch(`${API}/api/system/clean-cache`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ maxMb: 512 }) })).json(); Spicetify.showNotification?.(`Cache freed: ${Number(r.freedMb || 0).toFixed(0)} MB`); fetchState(true); });
      addM("Export Config", "", exportAllConfigJson);
      addM("Import Config", "", importAllConfigJson);
      cMnt.appendChild(mActs);
      if (updateStatus) { const us = document.createElement("div"); us.className = "ts-hint"; us.style.color = "#86efac"; us.textContent = updateStatus; cMnt.appendChild(us); }
      if (state.pipeline && Array.isArray(state.pipeline.stages)) {
        const pBox = document.createElement("div"); pBox.className = "ts-preview";
        pBox.innerHTML = `<div style="font-size:11px;font-weight:750;margin-bottom:4px">Live Signal Chain (${state.pipeline.sampleRate} Hz · ${state.pipeline.processUs} µs · DR ${Number(state.pipeline.dynamicRangeDb || 0).toFixed(1)} dB)</div>` +
          state.pipeline.stages.map((st) => `<div style="font-size:10.5px;display:flex;justify-content:space-between;color:${st.active ? "#86efac" : "rgba(255,255,255,0.42)"}"><span>${st.active ? "●" : "○"} ${escHtml(st.name)}</span><span>${escHtml(st.detail)}</span></div>`).join("");
        cMnt.appendChild(pBox);
      }
      body.appendChild(cMnt);
    }

    panelEl.appendChild(body);
    const foot = document.createElement("div"); foot.className = "ts-foot";
    foot.innerHTML = `<span>Taurus Suite v4.0 · Ctrl+K Palette · Ctrl+Shift+C Cover Flow</span><span id="ts-live-blks">${t.callbackCount ? t.callbackCount + " blks" : (state.connected ? "idle" : "standalone")}</span>`;
    panelEl.appendChild(foot);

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
        Promise.all([losslessMgr.refreshFiles(), losslessMgr.fetchSlsk(), librarySocial.refreshAudioDevices(), refreshJamChat()]).then(() => safeRenderPanel());
      }
      if (activeTab === "lyrics") lyricsEngine.loadForTrack(getCurrentTrack());
      if (!pollTimer) pollTimer = setInterval(() => fetchState(false), 1600);
    } else if (pollTimer) {
      clearInterval(pollTimer); pollTimer = null;
    }
  }

  // =========================================================================
  // MOUNT & GLOBAL SPOTIFY EVENT HOOKS (All Shortcuts Active Immediately!)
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
    webglBackdrop.sync();
    djTools.ensureAutoMixLoop();
    losslessMgr.ensureWatcher();

    // Global safety reset so slider dragging never gets stuck if pointer leaves the element!
    const clearDrag = () => { dragging = false; };
    window.addEventListener("pointerup", clearDrag);
    window.addEventListener("pointercancel", clearDrag);
    window.addEventListener("blur", clearDrag);

    // Bind global shortcuts directly in mount() so Shift+F, Ctrl+K, Ctrl+Shift+C, and Alt+1..4 work immediately!
    document.addEventListener("keydown", (e) => {
      const ae = document.activeElement;
      const inEditable = Boolean(ae && (/^(INPUT|TEXTAREA|SELECT)$/i.test(ae.tagName) || ae.isContentEditable));
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault(); studioPro.commandPalette.open(); return;
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === "c" && !inEditable) {
        e.preventDefault(); librarySocial.coverFlow.open(); return;
      }
      if (e.key === "Escape") {
        if (studioPro.commandPalette.isOpen()) studioPro.commandPalette.close();
        else if (librarySocial.coverFlow.isOpen()) librarySocial.coverFlow.close();
        else if (fullscreenView.isOpen()) fullscreenView.setOpen(false);
        else if (isOpen) setOpen(false);
        return;
      }
      if (inEditable) return;
      if (e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === "f") {
        fullscreenView.setOpen(!fullscreenView.isOpen());
      } else if (e.altKey && !e.ctrlKey && !e.metaKey && ["1", "2", "3", "4"].includes(e.key)) {
        e.preventDefault(); djTools.triggerHotCue(Number(e.key) - 1, e.shiftKey);
      }
    });

    playbarBtn = new Spicetify.Playbar.Button("Taurus Audio Suite v4.0", ICON_SVG, () => setOpen(!isOpen), false, false);
    if (playbarBtn.element) {
      playbarBtn.element.addEventListener("click", (e) => e.stopPropagation());
      playbarBtn.element.addEventListener("pointerdown", (e) => e.stopPropagation());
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
      studioPro.applyPerTrackDspIfMatched(tr);
      coverEngine.loadMotionForTrack(tr);
      if (local.lyricsEnabled || local.lyricsRomanize || local.lyricsTranslate || state.config.discordShowLyrics || fullscreenView.isOpen() || floatingPipBar.isOpen() || librarySocial.isTheaterOpen() || (isOpen && activeTab === "lyrics")) {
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
        if (local.lyricsEnabled || local.lyricsRomanize || local.lyricsTranslate || state.config.discordShowLyrics || fullscreenView.isOpen() || floatingPipBar.isOpen() || librarySocial.isTheaterOpen() || (isOpen && activeTab === "lyrics")) {
          lyricsEngine.onProgress(pos);
        }
      });
    }

    fetchState(false).then(() => {
      ambientEngine.sync();
      losslessMgr.refreshFiles();
      librarySocial.refreshAudioDevices();
      coverEngine.refreshCustomArtIndex();
      losslessMgr.fetchSlsk().then(() => coverEngine.syncRgbConfig());
      handleTrackChange();
    });
    setTimeout(() => fetchState(false), 2200);
  }

  mount();

})();
