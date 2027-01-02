// @name Taurus Audio Engine
// @description Native WASAPI DSP engine bridge for Mystify (Reverb, HRIR Spatial, BS2B, Karaoke, WSOLA Pitch, Lossless FLAC, WAV Recorder & Web Jam).
// @about Connects Mystify natively to Taurus Suite's in-process WASAPI audio engine (avrt.dll) without altering Mystify's UI, themes, covers, or lyrics.
// @about Control DSP directly in Settings -> Extensions -> Taurus Audio Engine, or open the Live Audio Console (Ctrl+Shift+T) for 60 FPS meters, 15-Band EQ, 10-Band Parametric EQ (AutoEQ/REW), and Lossless FLAC management.
// @version 4.2.0
// @author Taurus Suite
// @homepage https://github.com/ChampagneLuk/Taurus-Suite
// @icon Sliders
// @category Audio, DSP, Lossless
// @example Open Live Audio Console: Press Ctrl+Shift+T or click "Taurus Console" in the player menu (opens http://127.0.0.1:49731/ui).
// @example Quick Master DSP Toggle: Press Ctrl+Shift+D or click "Taurus DSP" in the player menu.
// @example CDJ Hot-Cues: Press Alt+1..4 to save and jump to cue timestamps per track.
// @permission library

(function taurusMystifyBridge() {
    "use strict";

    const M = (typeof Mystify !== "undefined" ? Mystify : Spicetify);
    const { Player, LocalStorage, Playbar, Keyboard, showNotification, settings, ui } = M;

    const PATCH_VER_KEY = "taurus_patch_ver";
    const CMD_SEQ_KEY = "taurus_cmd_seq";
    const AM_VER_KEY = "taurus_am_ver";
    const HOTCUE_KEY = "taurus_hotcues_v1";

    const BASE_RESET = {
        masterEnabled: true,
        reverbEnabled: false,
        reverbPreset: 2,
        reverbAmount: 100,
        reverbDecayScale: 1.0,
        convolverEnabled: false,
        convolverFile: "Studio-Nearfield-Monitors.wav",
        convolverMix: 70,
        spatialEnabled: false,
        spatialLevel: 50,
        wideEnabled: false,
        wideLevel: 75,
        crossfeedEnabled: false,
        crossfeedPreset: 0,
        bassEnabled: false,
        bassGainDb: 4.5,
        subBassEnabled: false,
        subBassLevel: 45,
        tubeEnabled: false,
        tubeDriveDb: 3.0,
        exciterEnabled: false,
        exciterDrive: 45,
        pan8DEnabled: false,
        vocalEnabled: false,
        vocalLevel: 100,
        pitchEnabled: false,
        pitchSemitones: 0,
        losslessSpeed: 1.0,
        timeStretchPreservePitch: false,
        nightModeEnabled: false,
        nightModeAmount: 60,
        multibandEnabled: false,
        multibandDrive: 50,
        deesserEnabled: false,
        lofiEnabled: false,
        vintageMode: 0,
        djFilter: 0,
        smartGainEnabled: false,
    };

    const STUDIO_PRESETS = {
        clean: { label: "Clean Bypass", patch: { ...BASE_RESET } },
        hall: { label: "Concert Hall", patch: { ...BASE_RESET, reverbEnabled: true, reverbPreset: 7, reverbAmount: 105, reverbDecayScale: 1.15, spatialEnabled: true, spatialLevel: 55 } },
        appleSpatial: { label: "Apple Spatial + Hall", patch: { ...BASE_RESET, convolverEnabled: true, convolverFile: "Spatial-Stage-Binaural.wav", convolverMix: 65, reverbEnabled: true, reverbPreset: 6, reverbAmount: 50, wideEnabled: true, wideLevel: 70 } },
        clubBass: { label: "Club Bass + Exciter", patch: { ...BASE_RESET, bassEnabled: true, bassGainDb: 6.5, subBassEnabled: true, subBassLevel: 55, exciterEnabled: true, exciterDrive: 45, multibandEnabled: true, multibandDrive: 55 } },
        audiophile: { label: "Audiophile BS2B + Tube", patch: { ...BASE_RESET, crossfeedEnabled: true, crossfeedPreset: 0, tubeEnabled: true, tubeDriveDb: 2.2 } },
        lateNight: { label: "Late Night (DRC)", patch: { ...BASE_RESET, nightModeEnabled: true, nightModeAmount: 75, crossfeedEnabled: true, crossfeedPreset: 0 } },
        slowedReverb: { label: "Slowed + Reverb", patch: { ...BASE_RESET, reverbEnabled: true, reverbPreset: 7, reverbAmount: 130, reverbDecayScale: 1.4, pitchEnabled: true, pitchSemitones: -2.0, losslessSpeed: 0.85 } },
        nightcore: { label: "Nightcore", patch: { ...BASE_RESET, reverbEnabled: true, reverbPreset: 2, reverbAmount: 55, pitchEnabled: true, pitchSemitones: 3.0, losslessSpeed: 1.22, exciterEnabled: true, exciterDrive: 40 } },
        karaoke: { label: "Karaoke (0% Vocals)", patch: { ...BASE_RESET, vocalEnabled: true, vocalLevel: 0, reverbEnabled: true, reverbPreset: 2, reverbAmount: 65 } },
        acapella: { label: "Acapella (Vocals Only)", patch: { ...BASE_RESET, vocalEnabled: true, vocalLevel: 200 } },
    };

    const HRIR_OPTIONS = [
        { value: "Studio-Nearfield-Monitors.wav", label: "Studio Nearfield Monitors" },
        { value: "Spatial-Stage-Binaural.wav", label: "Spatial Stage Binaural" },
        { value: "Acoustic-Mastering-Room.wav", label: "Acoustic Mastering Room" },
        { value: "Warm-Concert-Hall.wav", label: "Warm Concert Hall" },
        { value: "Arena-Stadium.wav", label: "Arena / Stadium" },
        { value: "Night-Club-PA.wav", label: "Night Club PA" },
        { value: "Car-Cabin-Acoustics.wav", label: "Car Cabin Acoustics" },
    ];

    const REVERB_OPTIONS = [
        { value: "0", label: "Ambience" },
        { value: "1", label: "Small Room" },
        { value: "2", label: "Medium Room" },
        { value: "3", label: "Large Room" },
        { value: "4", label: "Chamber" },
        { value: "5", label: "Plate" },
        { value: "6", label: "Small Hall" },
        { value: "7", label: "Large Hall" },
        { value: "8", label: "Cathedral" },
    ];

    const VINTAGE_OPTIONS = [
        { value: "0", label: "Custom" },
        { value: "1", label: "Vinyl Warm" },
        { value: "2", label: "Analog Tape" },
        { value: "3", label: "Radio AM" },
        { value: "4", label: "Car Stereo" },
        { value: "5", label: "Lo-Fi Bedroom" },
    ];

    const CROSSFEED_OPTIONS = [
        { value: "0", label: "Default (700 Hz / 4.5 dB)" },
        { value: "1", label: "C.Moy (700 Hz / 6.0 dB)" },
        { value: "2", label: "Jan Meier (650 Hz / 9.5 dB)" },
    ];

    let patchVer = Number(LocalStorage.get(PATCH_VER_KEY) || 0) || 0;
    let cmdSeq = Number(LocalStorage.get(CMD_SEQ_KEY) || 0) || 0;
    let amVer = Number(LocalStorage.get(AM_VER_KEY) || 0) || 0;
    let suppressSettingPush = false;
    let recordingActive = false;

    // Playback automation state
    let loopA = null, loopB = null;
    let sleepEndAt = 0, sleepStartVol = 1.0, sleepTimer = null;
    let amPhase = "idle", amTriggeredUri = "";
    let consecutiveSkips = 0, lastAutoSkipMs = 0;
    let lastHarmonicSig = "", lastHarmonicFirst = "", lastHarmonicEdges = new Set();
    let lastShuffleSig = "", lastContextUri = "";
    const prefetchedFlacUris = new Set();
    let prefetchFlacTimer = null;
    let lastProgUri = "", lastProgMs = 0, lastProgWall = 0;

    function loadHotCues() {
        try { return JSON.parse(LocalStorage.get(HOTCUE_KEY) || "{}") || {}; } catch { return {}; }
    }
    function saveHotCues(map) {
        try {
            const keys = Object.keys(map);
            if (keys.length > 200) {
                for (const k of keys.slice(0, keys.length - 200)) delete map[k];
            }
            LocalStorage.set(HOTCUE_KEY, JSON.stringify(map));
        } catch {}
    }

    function getTrackInfo() {
        const d = Player.data;
        const item = d?.item;
        if (!item) return null;
        const artists = Array.isArray(item.artists)
            ? item.artists.map((a) => (typeof a === "string" ? a : (a?.name || ""))).filter(Boolean).join(", ")
            : String(item.artists || item.metadata?.artist_name || "");
        const album = typeof item.album === "string" ? item.album : (item.album?.name || item.metadata?.album_title || "");
        let cover = "";
        if (item.album?.images?.[0]?.url) cover = item.album.images[0].url;
        else if (item.metadata?.image_url) cover = item.metadata.image_url;
        if (cover.startsWith("spotify:image:")) cover = "https://i.scdn.co/image/" + cover.slice("spotify:image:".length);
        const durMs = typeof item.duration === "number"
            ? item.duration
            : Number(item.duration?.milliseconds ?? Player.getDuration?.() ?? 0);
        let posMs = 0;
        try { posMs = Number(Player.getProgress?.() || 0); } catch {}
        let playing = false;
        try { playing = Boolean(Player.isPlaying?.()); } catch {}
        return {
            uri: String(item.uri || ""),
            title: String(item.name || item.metadata?.title || ""),
            artist: artists,
            album: String(album || ""),
            cover,
            durationMs: Math.max(0, Math.round(durMs || 0)),
            positionMs: Math.max(0, Math.round(posMs || 0)),
            isPlaying: playing,
            contextUri: String(d?.context?.uri || ""),
        };
    }

    // ---- Native Settings Definition (No Mystify UI/theme/lyrics clutter) ----
    settings.define([
        { id: "sec_main", type: "section", label: "Taurus WASAPI Audio Engine (avrt.dll)" },
        { id: "statusInfo", type: "info", text: "Synced via Mystify storage bridge -> Taurus avrt.dll (:49731). Press Ctrl+Shift+T for live meters & 15-Band/AutoEQ." },
        { id: "masterEnabled", type: "toggle", label: "Master WASAPI DSP", description: "Master bypass switch for all Taurus audio processing", default: true },
        { id: "showStatusBadge", type: "toggle", label: "Show DSP Badge in Player", description: "Displays active Taurus DSP tags using Mystify's native status badge", default: true },
        {
            id: "quickPreset",
            type: "select",
            label: "Studio DSP Preset",
            options: [{ value: "custom", label: "Custom" }, ...Object.entries(STUDIO_PRESETS).map(([k, v]) => ({ value: k, label: v.label }))],
            default: "custom",
        },
        { id: "btnOpenConsole", type: "button", label: "Open Live Audio Console (EQ, AutoEQ, Meters & FLAC)" },
        { id: "btnResetDsp", type: "button", label: "Reset All DSP Effects to Clean Bypass" },

        { id: "sec_reverb", type: "section", label: "Reverb & Spatial Acoustics" },
        { id: "reverbEnabled", type: "toggle", label: "Algorithmic Reverb", default: false },
        { id: "reverbPreset", type: "select", label: "Reverb Room Preset", options: REVERB_OPTIONS, default: "2" },
        { id: "reverbAmount", type: "number", label: "Reverb Wet Mix (%)", min: 0, max: 200, step: 5, default: 100 },
        { id: "reverbDecayScale", type: "number", label: "Reverb Decay Scale", min: 0.3, max: 2.5, step: 0.1, default: 1.0 },
        { id: "convolverEnabled", type: "toggle", label: "HRIR Spatial Room Convolver", default: false },
        { id: "convolverFile", type: "select", label: "HRIR Room Impulse", options: HRIR_OPTIONS, default: "Studio-Nearfield-Monitors.wav" },
        { id: "convolverMix", type: "number", label: "HRIR Wet Mix (%)", min: 0, max: 100, step: 5, default: 70 },
        { id: "spatialEnabled", type: "toggle", label: "Spatial Stage Enhancer", default: false },
        { id: "wideEnabled", type: "toggle", label: "Stereo 3D Wide", default: false },
        { id: "wideLevel", type: "number", label: "Stereo Width (%)", min: 0, max: 100, step: 5, default: 75 },
        { id: "crossfeedEnabled", type: "toggle", label: "BS2B Headphone Crossfeed", default: false },
        { id: "crossfeedPreset", type: "select", label: "BS2B Curve", options: CROSSFEED_OPTIONS, default: "0" },

        { id: "sec_tone", type: "section", label: "Bass, Dynamics & Creative FX" },
        { id: "bassEnabled", type: "toggle", label: "Harmonic Bass Boost", default: false },
        { id: "bassGainDb", type: "number", label: "Bass Gain (dB)", min: 0, max: 12, step: 0.5, default: 4.5 },
        { id: "subBassEnabled", type: "toggle", label: "Sub-Bass Exciter", default: false },
        { id: "subBassLevel", type: "number", label: "Sub-Bass Level (%)", min: 0, max: 100, step: 5, default: 45 },
        { id: "tubeEnabled", type: "toggle", label: "Analog Tube Saturation", default: false },
        { id: "tubeDriveDb", type: "number", label: "Tube Drive (dB)", min: 0, max: 12, step: 0.5, default: 3.0 },
        { id: "exciterEnabled", type: "toggle", label: "Harmonic Exciter", default: false },
        { id: "exciterDrive", type: "number", label: "Exciter Drive (%)", min: 0, max: 100, step: 5, default: 45 },
        { id: "nightModeEnabled", type: "toggle", label: "Night Mode (Dynamic Range Compression)", default: false },
        { id: "multibandEnabled", type: "toggle", label: "Multiband Compressor", default: false },
        { id: "deesserEnabled", type: "toggle", label: "Vocal De-Esser", default: false },
        { id: "pan8DEnabled", type: "toggle", label: "8D Audio Auto-Pan", default: false },
        { id: "lofiEnabled", type: "toggle", label: "Analog Vintage / Lo-Fi", default: false },
        { id: "vintageMode", type: "select", label: "Vintage Mode", options: VINTAGE_OPTIONS, default: "0" },
        { id: "djFilter", type: "number", label: "DJ Filter (-1 LPF .. 0 Off .. +1 HPF)", min: -1, max: 1, step: 0.05, default: 0 },

        { id: "sec_vocal", type: "section", label: "STFT Karaoke / Vocal Control & WSOLA Pitch" },
        { id: "vocalEnabled", type: "toggle", label: "STFT Vocal Control", default: false },
        { id: "vocalLevel", type: "number", label: "Vocal Level (0%=Karaoke, 100%=Normal, 200%=Acapella)", min: 0, max: 200, step: 5, default: 100 },
        { id: "pitchEnabled", type: "toggle", label: "WSOLA Pitch Shift & FLAC Time-Stretch", default: false },
        { id: "pitchSemitones", type: "number", label: "Pitch Shift (Semitones; -0.32 = 432 Hz)", min: -12, max: 12, step: 0.05, default: 0 },
        { id: "losslessSpeed", type: "number", label: "FLAC Varispeed (0.5x .. 2.0x)", min: 0.5, max: 2.0, step: 0.02, default: 1.0 },
        { id: "timeStretchPreservePitch", type: "toggle", label: "Preserve Pitch during FLAC Speed Change", default: false },

        { id: "sec_lossless", type: "section", label: "Auto-Lossless FLAC, Soulseek & Recording" },
        { id: "autoLossless", type: "toggle", label: "Auto-Lossless Local FLAC Replacement", description: "Automatically replaces Spotify audio with matching FLAC/WAV in %APPDATA%\\TaurusReverb\\lossless", default: true },
        { id: "autoDownloadFlac", type: "toggle", label: "Auto-Download Missing FLAC (Current Track)", description: "Automatically downloads missing FLAC via Soulseek when a song starts and auto-anchors it", default: false },
        { id: "predictiveQueueCache", type: "toggle", label: "Pre-Download Next 2 Queue Tracks (Predictive Cache)", description: "Automatically pre-downloads the next 2 upcoming songs in your queue via Soulseek", default: false },
        { id: "rejectFakeFlac", type: "toggle", label: "Reject Fake / Transcoded FLAC (Spectral Check)", description: "Rejects upscaled MP3-to-FLAC files with sharp frequency cutoffs", default: true },
        { id: "slskMaxGb", type: "number", label: "Soulseek Download Quota (GB, 0 = Unlimited)", min: 0, max: 500, step: 5, default: 0 },
        { id: "slskUser", type: "text", label: "Soulseek Username", placeholder: "Your Soulseek username", default: "" },
        { id: "slskPass", type: "secret", label: "Soulseek Password", placeholder: "Encrypted via Windows DPAPI (auto-cleared after Save)", default: "" },
        { id: "btnSlskLogin", type: "button", label: "Sign In / Save Soulseek Credentials" },
        { id: "btnSlskLogout", type: "button", label: "Sign Out Soulseek" },
        { id: "btnDownloadFlac", type: "button", label: "Download Current Track FLAC Now (Soulseek)" },
        { id: "btnPrefetchNext2", type: "button", label: "Pre-Download Next 2 Queue Tracks Now" },
        { id: "btnQueueClear", type: "button", label: "Clear Soulseek Download Queue" },
        { id: "btnAnchorFlac", type: "button", label: "Anchor Local FLAC for Current Track" },
        { id: "btnStopFlac", type: "button", label: "Detach Active Local FLAC" },
        { id: "btnAbxCycle", type: "button", label: "Cycle Blind ABX Mode (Auto / Original / FLAC)" },
        { id: "btnRecToggle", type: "button", label: "Start / Stop 24-Bit WAV Recording (Post-DSP)" },
        { id: "btnChopLoop", type: "button", label: "Capture 8-Bar Zero-Crossing WAV Loop" },
        { id: "exclusiveMode", type: "toggle", label: "WASAPI Exclusive Mode (Bit-Perfect)", default: false },
        { id: "smartGainEnabled", type: "toggle", label: "Smart Gain (LUFS Loudness Target)", default: false },
        { id: "duckEnabled", type: "toggle", label: "Auto-Duck when Other Apps Play Audio", default: false },
        { id: "webJamEnabled", type: "toggle", label: "Web Jam LAN Server (:49732)", default: false },
        { id: "lanStreamEnabled", type: "toggle", label: "Live Party Audio Stream over LAN", default: false },

        { id: "sec_ambient", type: "section", label: "Native C++ Ambient, Binaural & Metronome" },
        { id: "ambientEnabled", type: "toggle", label: "Native Ambient Soundscapes", default: false },
        { id: "ambientMaster", type: "number", label: "Ambient Master Level (0..1)", min: 0, max: 1, step: 0.05, default: 0.5 },
        { id: "ambientRain", type: "number", label: "Rain (0..1)", min: 0, max: 1, step: 0.05, default: 0.55 },
        { id: "ambientFire", type: "number", label: "Fireplace (0..1)", min: 0, max: 1, step: 0.05, default: 0 },
        { id: "ambientOcean", type: "number", label: "Ocean (0..1)", min: 0, max: 1, step: 0.05, default: 0 },
        { id: "ambientBrown", type: "number", label: "Brown Noise (0..1)", min: 0, max: 1, step: 0.05, default: 0 },
        { id: "ambientCafe", type: "number", label: "Cafe Ambience (0..1)", min: 0, max: 1, step: 0.05, default: 0 },
        { id: "binauralEnabled", type: "toggle", label: "Binaural Beats", default: false },
        { id: "binauralBeatHz", type: "number", label: "Binaural Beat Frequency (Hz)", min: 1, max: 40, step: 0.5, default: 10 },
        { id: "metronomeEnabled", type: "toggle", label: "Sample-Accurate Metronome", default: false },
        { id: "metronomeBpm", type: "number", label: "Metronome BPM", min: 40, max: 240, step: 1, default: 120 },

        { id: "sec_dj", type: "section", label: "DJ & Queue Automation (Non-UI Extras)" },
        { id: "autoMixEnabled", type: "toggle", label: "Harmonic AutoMix (220 Hz Bass-Swap)", default: false },
        { id: "autoMixSec", type: "number", label: "AutoMix Transition Window (sec)", min: 3, max: 12, step: 1, default: 6 },
        { id: "harmonicQueueSortEnabled", type: "toggle", label: "Harmonic Queue Sort (Camelot + BPM)", description: "Non-repeating harmonic queue progression", default: false },
        { id: "trueShuffleEnabled", type: "toggle", label: "True Shuffle (Fisher-Yates)", description: "Mutually exclusive with Harmonic Queue Sort", default: false },
        { id: "btnQueueProcess", type: "button", label: "Run Active Queue Sort / Shuffle Now" },
        { id: "stopAfterTrack", type: "toggle", label: "Stop After Current Track", default: false },
        { id: "sleepMinutes", type: "number", label: "Sleep Timer (minutes, 0 = off)", min: 0, max: 180, step: 5, default: 0 },
        { id: "skipLive", type: "toggle", label: "Auto-Skip Live Versions", default: false },
        { id: "skipRemix", type: "toggle", label: "Auto-Skip Remixes", default: false },
        { id: "skipSpedSlow", type: "toggle", label: "Auto-Skip Sped-Up / Slowed", default: false },
        { id: "skipAcoustic", type: "toggle", label: "Auto-Skip Acoustic Versions", default: false },
        { id: "skipInstrumental", type: "toggle", label: "Auto-Skip Instrumentals", default: false },
        { id: "blockedArtists", type: "text", label: "Blocked Artists (comma-separated)", placeholder: "Artist A, Artist B", default: "" },
        { id: "blockedKeywords", type: "text", label: "Blocked Title Keywords (comma-separated)", placeholder: "commentary, skit", default: "" },
    ]);

    function buildActiveDspBadge(s) {
        if (!s.masterEnabled) return "TAURUS OFF";
        const tags = [];
        if (s.reverbEnabled) tags.push("Reverb");
        if (s.convolverEnabled) tags.push("HRIR");
        if (s.crossfeedEnabled) tags.push("BS2B");
        if (s.bassEnabled || s.subBassEnabled) tags.push("Bass");
        if (s.tubeEnabled) tags.push("Tube");
        if (s.vocalEnabled) tags.push(Number(s.vocalLevel) <= 20 ? "Karaoke" : Number(s.vocalLevel) >= 160 ? "Acapella" : "Vocal");
        if (s.pitchEnabled) tags.push("Pitch");
        if (s.lofiEnabled) tags.push("Lo-Fi");
        if (s.ambientEnabled) tags.push("Ambient");
        if (recordingActive) tags.push("REC");
        return tags.length ? ("TAURUS · " + tags.slice(0, 3).join(" · ")) : "TAURUS DSP";
    }

    function updateBadge() {
        const s = settings.getAll();
        const badge = buildActiveDspBadge(s);
        if (typeof M.player?.setStatusBadge === "function") {
            if (s.showStatusBadge) {
                M.player.setStatusBadge(badge, s.masterEnabled ? "#1ed760" : "#71717a");
            } else {
                M.player.setStatusBadge(null, null);
            }
        }
        if (masterBtn) {
            masterBtn.active = Boolean(s.masterEnabled);
            masterBtn.label = s.masterEnabled ? "Taurus DSP: ON" : "Taurus DSP: OFF";
        }
        settings.setInfo("statusInfo", `Bridge active (${badge}) · Live EQ & Meters: http://127.0.0.1:49731/ui (Ctrl+Shift+T)`);
    }

    function pushDspStateToDll() {
        const s = settings.getAll();
        patchVer += 1;
        LocalStorage.set(PATCH_VER_KEY, String(patchVer));
        const pitchOn = Boolean(s.pitchEnabled);
        const payload = {
            ver: patchVer,
            autoLossless: Boolean(s.autoLossless),
            autoDownloadFlac: Boolean(s.autoDownloadFlac),
            predictiveQueueCache: Boolean(s.predictiveQueueCache),
            rejectFakeFlac: Boolean(s.rejectFakeFlac),
            slskMaxGb: Math.max(0, Number(s.slskMaxGb || 0)),
            masterEnabled: Boolean(s.masterEnabled),
            reverbEnabled: Boolean(s.reverbEnabled),
            reverbPreset: Number(s.reverbPreset || 0),
            reverbAmount: Number(s.reverbAmount ?? 100),
            reverbDecayScale: Number(s.reverbDecayScale ?? 1.0),
            convolverEnabled: Boolean(s.convolverEnabled),
            convolverFile: String(s.convolverFile || "Studio-Nearfield-Monitors.wav"),
            convolverMix: Number(s.convolverMix ?? 70),
            spatialEnabled: Boolean(s.spatialEnabled),
            wideEnabled: Boolean(s.wideEnabled),
            wideLevel: Number(s.wideLevel ?? 75),
            crossfeedEnabled: Boolean(s.crossfeedEnabled),
            crossfeedPreset: Number(s.crossfeedPreset || 0),
            bassEnabled: Boolean(s.bassEnabled),
            bassGainDb: Number(s.bassGainDb ?? 4.5),
            subBassEnabled: Boolean(s.subBassEnabled),
            subBassLevel: Number(s.subBassLevel ?? 45),
            tubeEnabled: Boolean(s.tubeEnabled),
            tubeDriveDb: Number(s.tubeDriveDb ?? 3.0),
            exciterEnabled: Boolean(s.exciterEnabled),
            exciterDrive: Number(s.exciterDrive ?? 45),
            pan8DEnabled: Boolean(s.pan8DEnabled),
            vocalEnabled: Boolean(s.vocalEnabled),
            vocalLevel: Number(s.vocalLevel ?? 100),
            pitchEnabled: pitchOn,
            pitchSemitones: Number(s.pitchSemitones ?? 0),
            losslessSpeed: pitchOn ? Number(s.losslessSpeed ?? 1.0) : 1.0,
            timeStretchPreservePitch: pitchOn && Boolean(s.timeStretchPreservePitch),
            nightModeEnabled: Boolean(s.nightModeEnabled),
            multibandEnabled: Boolean(s.multibandEnabled),
            deesserEnabled: Boolean(s.deesserEnabled),
            lofiEnabled: Boolean(s.lofiEnabled),
            vintageMode: Number(s.vintageMode || 0),
            djFilter: Number(s.djFilter ?? 0),
            exclusiveMode: Boolean(s.exclusiveMode),
            smartGainEnabled: Boolean(s.smartGainEnabled),
            duckEnabled: Boolean(s.duckEnabled),
            webJamEnabled: Boolean(s.webJamEnabled),
            lanStreamEnabled: Boolean(s.lanStreamEnabled),
            ambientEnabled: Boolean(s.ambientEnabled),
            ambientMaster: Number(s.ambientMaster ?? 0.5),
            ambientRain: Number(s.ambientRain ?? 0.55),
            ambientFire: Number(s.ambientFire ?? 0),
            ambientOcean: Number(s.ambientOcean ?? 0),
            ambientBrown: Number(s.ambientBrown ?? 0),
            ambientCafe: Number(s.ambientCafe ?? 0),
            binauralEnabled: Boolean(s.binauralEnabled),
            binauralBeatHz: Number(s.binauralBeatHz ?? 10),
            metronomeEnabled: Boolean(s.metronomeEnabled),
            metronomeBpm: Number(s.metronomeBpm ?? 120),
        };
        LocalStorage.set("taurus_dsp_patch", JSON.stringify(payload));
        updateBadge();
    }

    function sendDllCommand(type, extra = {}) {
        cmdSeq += 1;
        LocalStorage.set(CMD_SEQ_KEY, String(cmdSeq));
        LocalStorage.set("taurus_cmd", JSON.stringify({ seq: cmdSeq, type, ...extra }));
    }

    function sendAutoMixTransient(filter, gain, bassSwap) {
        amVer += 1;
        LocalStorage.set(AM_VER_KEY, String(amVer));
        LocalStorage.set("taurus_automix", JSON.stringify({ ver: amVer, filter, gain, bassSwap }));
    }

    function pushTrackToDll() {
        const tr = getTrackInfo();
        if (!tr) return;
        const s = settings.getAll();
        LocalStorage.set("taurus_track", JSON.stringify({
            ts: Date.now(),
            uri: tr.uri,
            title: tr.title,
            artist: tr.artist,
            album: tr.album,
            cover: tr.cover,
            durationMs: tr.durationMs,
            positionMs: tr.positionMs,
            isPlaying: tr.isPlaying,
            dspBadge: buildActiveDspBadge(s),
        }));
    }

    function applyStudioPreset(key) {
        const p = STUDIO_PRESETS[key];
        if (!p) return;
        suppressSettingPush = true;
        try {
            for (const [k, v] of Object.entries(p.patch)) {
                if (k === "reverbPreset" || k === "crossfeedPreset" || k === "vintageMode") {
                    settings.set(k, String(v));
                } else if (settings.get(k) !== undefined) {
                    settings.set(k, v);
                }
            }
            settings.set("quickPreset", key);
        } finally {
            suppressSettingPush = false;
        }
        pushDspStateToDll();
        showNotification(`Taurus DSP Preset: ${p.label}`);
    }

    // ---- Non-UI Playback Extras (Hot-Cues, Sleep Timer, Auto-Skip, AutoMix, Harmonic Sort, True Shuffle) ----
    function triggerHotCue(slotIdx) {
        const tr = getTrackInfo();
        if (!tr?.uri) return;
        const map = loadHotCues();
        const cues = Array.isArray(map[tr.uri]) ? map[tr.uri] : [null, null, null, null];
        if (cues[slotIdx] == null) {
            cues[slotIdx] = Math.max(1, Math.round(tr.positionMs));
            map[tr.uri] = cues;
            saveHotCues(map);
            showNotification(`Taurus Hot-Cue ${slotIdx + 1} saved at ${Player.formatTime(cues[slotIdx])}`);
        } else {
            try { Player.seek(Math.max(2, cues[slotIdx])); } catch {}
            showNotification(`Taurus Hot-Cue ${slotIdx + 1} -> ${Player.formatTime(cues[slotIdx])}`);
        }
    }

    function syncSleepTimer(mins) {
        if (sleepTimer) { clearInterval(sleepTimer); sleepTimer = null; }
        const m = Number(mins || 0);
        if (m <= 0) { sleepEndAt = 0; return; }
        try { sleepStartVol = Number(Player.getVolume?.() ?? 1.0); } catch { sleepStartVol = 1.0; }
        sleepEndAt = Date.now() + m * 60000;
        showNotification(`Taurus Sleep Timer set for ${m} min`);
        sleepTimer = setInterval(() => {
            if (!sleepEndAt) return;
            const rem = sleepEndAt - Date.now();
            if (rem <= 0) {
                clearInterval(sleepTimer); sleepTimer = null; sleepEndAt = 0;
                try { if (Player.isPlaying?.()) Player.pause(); Player.setVolume?.(sleepStartVol); } catch {}
                suppressSettingPush = true;
                try { settings.set("sleepMinutes", 0); } finally { suppressSettingPush = false; }
                showNotification("Taurus Sleep Timer finished — playback paused");
                return;
            }
            if (rem <= 30000) {
                const frac = Math.max(0.02, rem / 30000);
                try { Player.setVolume?.(Number((sleepStartVol * frac).toFixed(3))); } catch {}
            }
        }, 1000);
    }

    function shouldAutoSkip(tr) {
        if (!tr || !tr.title) return "";
        const s = settings.getAll();
        const t = tr.title.toLowerCase();
        const a = tr.artist.toLowerCase();
        if (s.skipLive && /\b(live at|live from|live version|\(live\)|- live\b)/i.test(t)) return "live version";
        if (s.skipRemix && /\b(remix|club mix|extended mix)\b/i.test(t)) return "remix";
        if (s.skipSpedSlow && /\b(sped up|speed up|slowed|reverb|nightcore)\b/i.test(t)) return "sped/slowed";
        if (s.skipAcoustic && /\b(acoustic|unplugged)\b/i.test(t)) return "acoustic";
        if (s.skipInstrumental && /\b(instrumental|karaoke)\b/i.test(t)) return "instrumental";
        const bArt = String(s.blockedArtists || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
        for (const ba of bArt) { if (a.includes(ba)) return `blocked artist (${ba})`; }
        const bKw = String(s.blockedKeywords || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
        for (const bk of bKw) { if (t.includes(bk)) return `blocked keyword (${bk})`; }
        return "";
    }

    const CAMELOT_MAJ = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1];
    const CAMELOT_MIN = [5, 12, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10];
    function camelotDist(a, b) {
        if (!a || !b) return 6;
        const d = Math.abs(a.num - b.num);
        return Math.min(d, 12 - d) + (a.mode === b.mode ? 0 : 0.7);
    }

    function getUpcomingQueueMeta(count = 2) {
        const curUri = getTrackInfo()?.uri || "";
        const raw = Player.data?.nextItems || M.Queue?.nextTracks || [];
        const seen = new Set();
        const out = [];
        for (const x of raw) {
            const ct = x?.contextTrack || x || {};
            const meta = ct.metadata || x?.metadata || {};
            const uri = String(ct.uri || x?.uri || "");
            if (!uri.startsWith("spotify:track:") || uri === curUri || seen.has(uri)) continue;
            seen.add(uri);
            const title = String(x?.name || meta.title || "");
            const artist = Array.isArray(x?.artists)
                ? x.artists.map((a) => (typeof a === "string" ? a : (a?.name || ""))).filter(Boolean)[0] || ""
                : String(meta.artist_name || x?.artists || "").split(",")[0].trim();
            const durMs = typeof x?.duration === "number"
                ? x.duration
                : Number(x?.duration?.milliseconds ?? meta.duration ?? 0);
            if (title) {
                out.push({ uri, artist, title, durationSec: Math.max(0, Math.round(durMs / 1000)) });
            }
            if (out.length >= count) break;
        }
        return out;
    }

    function runPredictiveFlacPrefetch(force = false) {
        if (!force && !settings.get("predictiveQueueCache")) return 0;
        const upcoming = getUpcomingQueueMeta(2);
        const toQueue = upcoming.filter((t) => force || !prefetchedFlacUris.has(t.uri));
        if (!toQueue.length) return 0;
        for (const t of toQueue) {
            prefetchedFlacUris.add(t.uri);
            if (prefetchedFlacUris.size > 300) {
                const first = prefetchedFlacUris.values().next().value;
                if (first) prefetchedFlacUris.delete(first);
            }
        }
        sendDllCommand("slsk_prefetch", {
            maxGb: Math.max(0, Number(settings.get("slskMaxGb") || 0)),
            tracks: toQueue.map(({ artist, title, durationSec }) => ({ artist, title, durationSec })),
        });
        return toQueue.length;
    }

    function schedulePredictiveFlacPrefetch() {
        if (prefetchFlacTimer) { clearTimeout(prefetchFlacTimer); prefetchFlacTimer = null; }
        if (!settings.get("predictiveQueueCache")) return;
        prefetchFlacTimer = setTimeout(() => {
            prefetchFlacTimer = null;
            runPredictiveFlacPrefetch(false);
        }, 1800);
    }

    function getQueueTrackUris() {
        const curUri = getTrackInfo()?.uri || "";
        const raw = M.Queue?.nextTracks || Player.data?.nextItems || [];
        const seen = new Set();
        const out = [];
        for (const x of raw) {
            const u = x?.contextTrack?.uri || x?.uri || "";
            if (!u.startsWith("spotify:track:") || u === curUri || seen.has(u)) continue;
            seen.add(u);
            out.push(u);
            if (out.length >= 45) break;
        }
        return out;
    }

    async function runTrueShuffle(silent = false) {
        const uris = getQueueTrackUris();
        if (uris.length < 2) { if (!silent) showNotification("Need at least 2 tracks in queue to shuffle", true); return; }
        for (let i = uris.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [uris[i], uris[j]] = [uris[j], uris[i]];
        }
        if (uris.join("|") === lastShuffleSig) uris.push(uris.shift());
        lastShuffleSig = uris.join("|");
        try {
            await M.addToQueue(uris.map((uri) => ({ uri })));
            showNotification(`Taurus True Shuffle: queued ${uris.length} tracks (Fisher-Yates)`);
        } catch {
            if (!silent) showNotification("Could not queue shuffled tracks", true);
        }
    }

    async function runHarmonicQueueSort(silent = false) {
        const uris = getQueueTrackUris();
        if (uris.length < 3) { if (!silent) showNotification("Need at least 3 tracks in queue for Harmonic Sort", true); return; }
        if (typeof M.catalog?.getTempos !== "function") {
            if (!silent) showNotification("Mystify catalog.getTempos unavailable (grant library permission)", true);
            return;
        }
        try {
            const curUri = getTrackInfo()?.uri || "";
            const reqUris = curUri.startsWith("spotify:track:") ? [curUri, ...uris] : uris;
            const tempos = await M.catalog.getTempos(reqUris);
            const byUri = new Map();
            const list = Array.isArray(tempos) ? tempos : (tempos?.tracks || Object.entries(tempos || {}).map(([u, v]) => ({ uri: u, ...v })));
            for (const t of list) {
                const u = t?.uri;
                if (!u) continue;
                const k = typeof t.key === "number" && t.key >= 0 && t.key < 12 ? t.key : 0;
                const maj = t.mode === 1 || t.mode === "major";
                byUri.set(u, { bpm: Number(t.tempo || t.bpm || 120), num: maj ? CAMELOT_MAJ[k] : CAMELOT_MIN[k], mode: maj ? "B" : "A" });
            }
            if (byUri.size === 0) { if (!silent) showNotification("No BPM/key data returned for queue", true); return; }
            const pool = uris.map((uri) => ({ uri, af: byUri.get(uri) || { bpm: 120, num: 8, mode: "A" } }));
            for (let i = pool.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [pool[i], pool[j]] = [pool[j], pool[i]];
            }
            const pickWeighted = (scored) => {
                scored.sort((a, b) => a.cost - b.cost);
                const best = scored[0].cost;
                const cands = scored.filter((x) => x.cost <= best + 8).slice(0, 4);
                return cands[Math.floor(Math.random() * cands.length)].idx;
            };
            const anchor = byUri.get(curUri) || null;
            let startIdx = 0;
            if (anchor) {
                startIdx = pickWeighted(pool.map((x, idx) => ({
                    idx,
                    cost: camelotDist(anchor, x.af) * 14 + Math.abs(x.af.bpm - anchor.bpm) * 0.45 + (x.uri === lastHarmonicFirst ? 24 : 0),
                })));
            } else {
                const fresh = pool.map((x, i) => (x.uri !== lastHarmonicFirst ? i : -1)).filter((i) => i >= 0);
                startIdx = fresh.length ? fresh[Math.floor(Math.random() * fresh.length)] : 0;
            }
            const ordered = [pool.splice(startIdx, 1)[0]];
            while (pool.length) {
                const prev = ordered[ordered.length - 1];
                const bestI = pickWeighted(pool.map((x, idx) => ({
                    idx,
                    cost: camelotDist(prev.af, x.af) * 14 + Math.abs(x.af.bpm - prev.af.bpm) * 0.45 +
                        (lastHarmonicEdges.has(`${prev.uri}>${x.uri}`) ? 18 : 0) + Math.random() * 0.4,
                })));
                ordered.push(pool.splice(bestI, 1)[0]);
            }
            if (lastHarmonicSig && ordered.map((x) => x.uri).join("|") === lastHarmonicSig) ordered.push(ordered.shift());
            lastHarmonicSig = ordered.map((x) => x.uri).join("|");
            lastHarmonicFirst = ordered[0].uri;
            lastHarmonicEdges = new Set();
            for (let i = 0; i < ordered.length - 1; i++) lastHarmonicEdges.add(`${ordered[i].uri}>${ordered[i + 1].uri}`);
            await M.addToQueue(ordered.map((x) => ({ uri: x.uri })));
            showNotification(`Taurus Harmonic Sort: queued ${ordered.length} tracks smoothly (Camelot + BPM)`);
        } catch {
            if (!silent) showNotification("Harmonic Sort unavailable for this queue", true);
        }
    }

    function openQuickPresetsModal() {
        const s = settings.getAll();
        const tr = getTrackInfo();
        ui.showModal({
            title: "Taurus Audio Engine (WASAPI DLL)",
            text: tr ? `Playing: ${tr.artist} — ${tr.title}` : "Connected to Taurus avrt.dll (:49731)",
            sections: [
                {
                    heading: "Active Audio Pipeline",
                    items: [
                        `Master DSP: ${s.masterEnabled ? "ON" : "OFF"}`,
                        `Active FX: ${buildActiveDspBadge(s)}`,
                        `Auto-Lossless FLAC: ${s.autoLossless ? "ON" : "OFF"}`,
                        `Live EQ / AutoEQ / Meters Console: http://127.0.0.1:49731/ui`,
                    ],
                },
            ],
            buttons: [
                { id: "console", label: "Open Live EQ & Meters Console", primary: true, onClick: () => { sendDllCommand("open_console"); showNotification("Opening Taurus Audio Console (127.0.0.1:49731/ui)"); } },
                { id: "hall", label: "Concert Hall", onClick: () => applyStudioPreset("hall") },
                { id: "spatial", label: "Apple Spatial", onClick: () => applyStudioPreset("appleSpatial") },
                { id: "bass", label: "Club Bass", onClick: () => applyStudioPreset("clubBass") },
                { id: "karaoke", label: "Karaoke", onClick: () => applyStudioPreset("karaoke") },
                { id: "clean", label: "Clean Bypass", danger: true, onClick: () => applyStudioPreset("clean") },
            ],
        });
    }

    // ---- Native Player Menu Buttons & Global Shortcuts ----
    const masterBtn = new Playbar.Button("Taurus DSP: ON", "Sliders", () => {
        const next = !settings.get("masterEnabled");
        settings.set("masterEnabled", next);
        showNotification(`Taurus WASAPI DSP ${next ? "ON" : "OFF"}`);
    }, false, Boolean(settings.get("masterEnabled")));

    new Playbar.Button("Taurus Audio Console (EQ / Meters)", "Sparkles", () => {
        sendDllCommand("open_console");
        showNotification("Opening Taurus Audio Console at http://127.0.0.1:49731/ui");
    });

    new Playbar.Button("Taurus Quick Presets", "Music", openQuickPresetsModal);

    Keyboard.registerShortcut("ctrl+shift+t", () => {
        sendDllCommand("open_console");
        showNotification("Opening Taurus Audio Console");
    });
    Keyboard.registerShortcut("ctrl+shift+d", () => {
        const next = !settings.get("masterEnabled");
        settings.set("masterEnabled", next);
        showNotification(`Taurus WASAPI DSP ${next ? "ON" : "OFF"}`);
    });
    for (let i = 0; i < 4; i++) {
        Keyboard.registerShortcut(`alt+${i + 1}`, () => triggerHotCue(i));
    }

    // ---- Settings & Action Listeners ----
    settings.onChange((id, value) => {
        if (suppressSettingPush) return;
        if (id === "quickPreset" && value && value !== "custom" && STUDIO_PRESETS[value]) {
            applyStudioPreset(value);
            return;
        }
        if (id === "pitchEnabled" && !value) {
            suppressSettingPush = true;
            try {
                settings.set("losslessSpeed", 1.0);
                settings.set("timeStretchPreservePitch", false);
            } finally {
                suppressSettingPush = false;
            }
        } else if (id === "losslessSpeed" && Math.abs(Number(value) - 1.0) > 0.005) {
            suppressSettingPush = true;
            try { settings.set("pitchEnabled", true); } finally { suppressSettingPush = false; }
        } else if (id === "pitchSemitones" && Math.abs(Number(value)) > 0.01) {
            suppressSettingPush = true;
            try { settings.set("pitchEnabled", true); } finally { suppressSettingPush = false; }
        } else if (id === "harmonicQueueSortEnabled" && value) {
            suppressSettingPush = true;
            try { settings.set("trueShuffleEnabled", false); } finally { suppressSettingPush = false; }
            runHarmonicQueueSort(true);
            return;
        } else if (id === "trueShuffleEnabled" && value) {
            suppressSettingPush = true;
            try { settings.set("harmonicQueueSortEnabled", false); } finally { suppressSettingPush = false; }
            runTrueShuffle(true);
            return;
        } else if (id === "slskUser" || id === "slskPass") {
            return; // Credentials are only sent when clicking "Sign In / Save Soulseek Credentials".
        } else if (id === "predictiveQueueCache") {
            pushDspStateToDll();
            if (value) {
                const n = runPredictiveFlacPrefetch(true);
                if (n > 0) showNotification(`Taurus: pre-downloading next ${n} queue track(s) in FLAC`);
            }
            return;
        } else if (id === "sleepMinutes") {
            syncSleepTimer(value);
            return;
        } else if (id === "showStatusBadge") {
            updateBadge();
            return;
        }
        pushDspStateToDll();
    });

    settings.onAction((id) => {
        const tr = getTrackInfo();
        if (id === "btnOpenConsole") {
            sendDllCommand("open_console");
            showNotification("Opening Taurus Audio Console (http://127.0.0.1:49731/ui)");
        } else if (id === "btnResetDsp") {
            applyStudioPreset("clean");
            sendDllCommand("reset_dsp");
        } else if (id === "btnAnchorFlac") {
            pushTrackToDll();
            sendDllCommand("lossless_anchor");
            showNotification("Taurus: anchoring matching local FLAC...");
        } else if (id === "btnStopFlac") {
            sendDllCommand("lossless_stop");
            showNotification("Taurus: detached local FLAC");
        } else if (id === "btnSlskLogin") {
            const u = String(settings.get("slskUser") || "").trim();
            const p = String(settings.get("slskPass") || "");
            if (!u || !p) { showNotification("Enter both Soulseek username and password first", true); return; }
            sendDllCommand("slsk_login", { username: u, password: p });
            // Clear plaintext password from Mystify settings immediately; helper encrypts it via Windows DPAPI.
            suppressSettingPush = true;
            try { settings.set("slskPass", ""); } finally { suppressSettingPush = false; }
            setTimeout(() => {
                // Scrub password from taurus_cmd once avrt.dll has consumed it
                LocalStorage.set("taurus_cmd", JSON.stringify({ seq: cmdSeq, type: "noop" }));
            }, 3500);
            showNotification(`Taurus Soulseek: saving DPAPI-encrypted credentials for ${u}...`);
        } else if (id === "btnSlskLogout") {
            sendDllCommand("slsk_logout");
            suppressSettingPush = true;
            try { settings.set("slskPass", ""); } finally { suppressSettingPush = false; }
            showNotification("Taurus Soulseek: signed out");
        } else if (id === "btnDownloadFlac") {
            if (!tr?.title) { showNotification("Play a track first to download FLAC", true); return; }
            sendDllCommand("slsk_download", {
                artist: tr.artist.split(",")[0].trim(),
                title: tr.title,
                durationSec: Math.round(tr.durationMs / 1000),
                hintSec: Math.round(tr.positionMs / 1000),
            });
            showNotification(`Taurus Soulseek: queued FLAC download for ${tr.title}`);
        } else if (id === "btnPrefetchNext2") {
            const n = runPredictiveFlacPrefetch(true);
            showNotification(n > 0 ? `Taurus Soulseek: pre-downloading next ${n} queue track(s)` : "No upcoming tracks in queue to pre-download", n === 0);
        } else if (id === "btnQueueClear") {
            sendDllCommand("slsk_queue_clear");
            showNotification("Taurus Soulseek: cleared download queue");
        } else if (id === "btnAbxCycle") {
            sendDllCommand("abx_cycle");
            showNotification("Taurus: cycled Blind ABX mode (Normal -> Dry -> Lossless)");
        } else if (id === "btnRecToggle") {
            recordingActive = !recordingActive;
            sendDllCommand("record_toggle", { postDsp: true });
            updateBadge();
            showNotification(recordingActive ? "Taurus: 24-bit WAV recording started" : "Taurus: recording stopped & saved");
        } else if (id === "btnChopLoop") {
            sendDllCommand("sample_capture", { bars: 8, bpm: Number(settings.get("metronomeBpm") || 120) });
            showNotification("Taurus: captured 8-bar zero-crossing WAV loop");
        } else if (id === "btnQueueProcess") {
            if (settings.get("harmonicQueueSortEnabled")) runHarmonicQueueSort(false);
            else if (settings.get("trueShuffleEnabled")) runTrueShuffle(false);
            else showNotification("Enable Harmonic Queue Sort or True Shuffle toggle first", true);
        }
    });

    // ---- Player Event Hooks ----
    Player.addEventListener("songchange", () => {
        loopA = null; loopB = null;
        if (amPhase !== "idle") { amPhase = "idle"; sendAutoMixTransient(0, 1, 0); }
        amTriggeredUri = "";

        const tr = getTrackInfo();
        if (settings.get("stopAfterTrack")) {
            suppressSettingPush = true;
            try { settings.set("stopAfterTrack", false); } finally { suppressSettingPush = false; }
            setTimeout(() => { try { Player.pause(); } catch {} }, 120);
            showNotification("Taurus: paused after previous track");
            return;
        }
        if (tr) {
            const skipReason = shouldAutoSkip(tr);
            if (skipReason) {
                const now = Date.now();
                if (now - lastAutoSkipMs > 12000) consecutiveSkips = 0;
                if (consecutiveSkips < 5) {
                    consecutiveSkips++;
                    lastAutoSkipMs = now;
                    showNotification(`Taurus Skip: ${skipReason}`);
                    try { Player.next(); } catch {}
                    return;
                }
            } else {
                consecutiveSkips = 0;
            }
            if (tr.contextUri && tr.contextUri !== lastContextUri) {
                lastContextUri = tr.contextUri;
                if (settings.get("harmonicQueueSortEnabled")) setTimeout(() => runHarmonicQueueSort(true), 600);
                else if (settings.get("trueShuffleEnabled")) setTimeout(() => runTrueShuffle(true), 600);
            }
        }
        pushTrackToDll();
        schedulePredictiveFlacPrefetch();
    });

    Player.addEventListener("onplaypause", () => {
        pushTrackToDll();
        schedulePredictiveFlacPrefetch();
    });

    Player.addEventListener("onprogress", (ev) => {
        const posMs = typeof ev?.data === "number" ? ev.data : Number(Player.getProgress?.() || 0);
        const tr = getTrackInfo();
        if (!tr || !tr.isPlaying) return;
        const now = Date.now();
        if (lastProgUri === tr.uri && lastProgWall > 0) {
            const expectedMs = lastProgMs + (now - lastProgWall);
            if (Math.abs(posMs - expectedMs) > 2500) {
                pushTrackToDll();
            }
        }
        lastProgUri = tr.uri;
        lastProgMs = posMs;
        lastProgWall = now;
        if (loopA !== null && loopB !== null && loopB > loopA + 500 && posMs >= loopB) {
            try { Player.seek(loopA); } catch {}
            return;
        }
        if (settings.get("autoMixEnabled") && tr.durationMs > 25000 && amTriggeredUri !== tr.uri) {
            const winMs = Math.max(3000, Math.min(12000, Number(settings.get("autoMixSec") || 6) * 1000));
            const remMs = tr.durationMs - posMs;
            if (remMs > 800 && remMs <= winMs) {
                amTriggeredUri = tr.uri;
                amPhase = "outro";
                sendAutoMixTransient(0.28, 0.88, 0.85);
            }
        }
    });

    // Initial sync to avrt.dll on extension load
    pushDspStateToDll();
    pushTrackToDll();
})();
