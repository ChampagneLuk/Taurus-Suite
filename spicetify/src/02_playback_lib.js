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
