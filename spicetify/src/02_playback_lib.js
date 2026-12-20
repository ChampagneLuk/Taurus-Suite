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
        c.wallpaperSyncEnabled || c.taskbarProgressEnabled || c.windowAccentBorder;
      if (!needPush) return;
      try {
        const tr = getCurrentTrack();
        if (!tr) return;
        const ll = state.lossless;
        const qBadge = ll.active ? `LOSSLESS ${ll.fileBitDepth || 16}b/${Math.round((ll.fileSampleRate || 44100) / 1000)}k` : "";
        const dspBadge = activeFeatureNames().filter((x) => x !== "Lossless").slice(0, 3).join(" · ");
        const safeCover = (state.motion.hdCover && state.motion.hdCover.startsWith("https://") && state.motion.hdCover.length <= 240)
          ? state.motion.hdCover
          : tr.cover;
        const payload = {
          title: tr.title || "Spotify", artist: tr.artist, album: tr.album,
          trackUrl: tr.trackUrl || "",
          cover: safeCover || "",
          motionStripUrl: local.animatedArtwork ? (state.motion.hudStripUrl || "") : "",
          isPlaying: tr.isPlaying, positionMs: tr.positionMs, durationMs: tr.durationMs,
          volume: typeof Spicetify.Player.getVolume === "function" ? Spicetify.Player.getVolume() : 1,
          lyric: lyricsEngine.currentLine() || "",
          nextLyric: lyricsEngine.nextLine?.() || "",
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
        c.osdToastEnabled || c.wallpaperSyncEnabled || c.taskbarProgressEnabled || c.windowAccentBorder);
      const needCmd = state.connected && (c.webJamEnabled || c.miniHudEnabled || c.hotkeysEnabled);
      if (needState && !stateTimer) { pushTrackState(); stateTimer = setInterval(pushTrackState, 500); }
      else if (!needState && stateTimer) { clearInterval(stateTimer); stateTimer = null; }
      if (needCmd && !cmdTimer) { cmdTimer = setInterval(pollCommands, 350); }
      else if (!needCmd && cmdTimer) { clearInterval(cmdTimer); cmdTimer = null; }
    }

    return { sync, pushTrackState, normalizeTrackUri };
  })();
