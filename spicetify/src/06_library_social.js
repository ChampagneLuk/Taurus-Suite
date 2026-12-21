  // =========================================================================
  // LIBRARY, DISCOVERY, VISUALS & SYSTEM SUITE (v4.1):
  // - DJ-Set Harmonic Queue Sorter (Camelot Wheel + BPM)
  // - Dynamic Smart Playlists, Ghost Track Fixer, Playlist Set Ops
  // - Universal Playlist Importer, Clean New Releases Radar
  // - 52-Week Listening Heatmap SVG (Local TZ), 1-5 Star Ratings & Notes
  // - Multi-Monitor Theater Pop-Out Window, Classic 3D Cover Flow (Ctrl+Shift+C)
  // - Quick Audio Output Device Switcher, Full Account Snapshot Backup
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
        // Guard against Spotify blocking audio-features so we never destructively clear/scramble the queue
        if (byId.size === 0) {
          Spicetify.showNotification?.("Spotify returned no audio features for this queue", true);
          return;
        }
        const pool = tracks.map((t) => ({ ...t, af: byId.get(t.id) || { bpm: 120, num: 8, mode: "A", energy: 0.5 } }));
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
        if (!me?.id) throw new Error("no_user");
        const pl = await Spicetify.CosmosAsync.post(`https://api.spotify.com/v1/users/${encodeURIComponent(me.id)}/playlists`, {
          name: name || "Taurus Smart Playlist", description: `Generated by Taurus Suite v${TAURUS_VER} Smart Rules`, public: false,
        });
        if (pl?.id) {
          await Spicetify.CosmosAsync.post(`https://api.spotify.com/v1/playlists/${pl.id}/tracks`, { uris });
          Spicetify.showNotification?.(`Created Smart Playlist "${name}" (${uris.length} tracks)`);
          return;
        }
      } catch {}
      await Spicetify.addToQueue(uris.slice(0, 50).map((uri) => ({ uri })));
      Spicetify.showNotification?.(`Queued ${Math.min(50, uris.length)} tracks from Smart Rules`);
    }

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
          const cleanT = String(g.title || "").replace(/"/g, " ").trim();
          const cleanA = String((g.artist || "").split(",")[0] || "").replace(/"/g, " ").trim();
          const q = encodeURIComponent(`track:"${cleanT}" artist:"${cleanA}"`);
          const res = await Spicetify.CosmosAsync.get(`https://api.spotify.com/v1/search?q=${q}&type=track&market=from_token&limit=3`);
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
        if (!me?.id) throw new Error("no_user");
        const pl = await Spicetify.CosmosAsync.post(`https://api.spotify.com/v1/users/${encodeURIComponent(me.id)}/playlists`, {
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

    function parsePlainTextTrackList(s) {
      return s.split(/\r?\n/).map((ln) => {
        const clean = ln.replace(/^\d+[\.\)]\s*/, "").trim();
        if (!clean) return null;
        const p = clean.split(/\s+[-—]\s+/);
        return p.length >= 2 ? { artist: p[0].trim(), title: p.slice(1).join(" - ").trim() } : { artist: "", title: clean };
      }).filter((x) => x && x.title);
    }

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
            const res = await safeFetchJson(`${SLSK_API}/import/parse-url`, {
              method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify(isUrl ? { url: s } : { text: s }),
            });
            if (res.ok && res.data?.ok && Array.isArray(res.data.tracks)) parsedTracks = res.data.tracks;
            else if (isUrl && res.data?.error) Spicetify.showNotification?.(res.data.error, true);
          }
          // Always fall back to local plain-text parsing if helper failed or was offline on plain text!
          if (!parsedTracks.length && !isUrl) {
            parsedTracks = parsePlainTextTrackList(s);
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
            if (!me?.id) throw new Error("no_user");
            const pl = await Spicetify.CosmosAsync.post(`https://api.spotify.com/v1/users/${encodeURIComponent(me.id)}/playlists`, {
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

    function renderHeatmapSvg(byDayMap) {
      const today = new Date();
      const cells = [];
      const maxDay = Math.max(4, ...Array.from(byDayMap.values()));
      for (let w = 0; w < 36; w++) {
        for (let d = 0; d < 7; d++) {
          const daysAgo = (35 - w) * 7 + (6 - d);
          const dt = new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysAgo);
          const dk = localDateKey(dt);
          const cnt = byDayMap.get(dk) || 0;
          const intensity = cnt === 0 ? 0 : Math.min(1, 0.25 + (cnt / maxDay) * 0.75);
          const fill = cnt === 0 ? "rgba(255,255,255,0.07)" : `rgba(30,215,96,${intensity.toFixed(2)})`;
          cells.push(`<rect x="${w * 11}" y="${d * 11}" width="9" height="9" rx="2" fill="${fill}"><title>${dk}: ${cnt} plays</title></rect>`);
        }
      }
      return `<svg viewBox="0 0 ${36 * 11} ${7 * 11}" style="width:100%;height:auto;display:block">${cells.join("")}</svg>`;
    }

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

    // ---- Multi-Monitor Theater Mode Pop-Out Window (Cached Canvas Context + Video Cleanup) ----
    let theaterWin = null, theaterTimer = null, theaterVizCv = null, theaterVizCtx = null;
    function closeTheaterPopout() {
      if (theaterTimer) { clearInterval(theaterTimer); theaterTimer = null; }
      if (theaterWin && !theaterWin.closed) {
        try {
          theaterWin.document?.querySelectorAll("video").forEach((v) => { v.pause(); v.removeAttribute("src"); v.load(); });
          theaterWin.close();
        } catch {}
      }
      theaterWin = null; theaterVizCv = null; theaterVizCtx = null;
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
            <div class="art"><img id="tt-img" src=""/><video id="tt-vid" loop muted playsinline style="display:none"></video></div>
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
      theaterVizCv = theaterWin.document.getElementById("tt-viz");
      theaterVizCtx = theaterVizCv ? theaterVizCv.getContext("2d") : null;
      let lastV = "", lastCov = "";
      const tick = () => {
        if (!theaterWin || theaterWin.closed) { closeTheaterPopout(); return; }
        const d = theaterWin.document;
        const tr = getCurrentTrack();
        const mot = coverEngine.getMotion();
        if (tr) {
          d.getElementById("tt-t").textContent = tr.title || "Spotify";
          d.getElementById("tt-a").textContent = `${tr.artist}${tr.album ? " — " + tr.album : ""}`;
          const cov = mot.hdCover || tr.cover || "";
          if (cov && cov !== lastCov) {
            lastCov = cov;
            d.getElementById("tt-img").src = cov;
            d.getElementById("tt-bg").style.backgroundImage = `url(${JSON.stringify(cov)})`;
          }
          const v = d.getElementById("tt-vid");
          const wantV = local.animatedArtwork && !coverEngine.isGamingPaused() ? (mot.squareMp4 || mot.tallMp4) : "";
          if (wantV) {
            if (lastV !== wantV) { lastV = wantV; v.src = wantV; v.style.display = "block"; if (tr.isPlaying) v.play().catch(() => {}); }
            else if (tr.isPlaying && v.paused) v.play().catch(() => {});
            else if (!tr.isPlaying && !v.paused) v.pause();
          } else if (lastV) {
            lastV = ""; v.pause(); v.removeAttribute("src"); v.load(); v.style.display = "none";
          }
        }
        const all = lyricsEngine.getLines(), idx = lyricsEngine.getActiveIdx();
        const cur = idx >= 0 ? all[idx] : null;
        d.getElementById("tt-ly").textContent = cur ? cur.text : (tr ? tr.title : "");
        d.getElementById("tt-sub").textContent = cur ? (cur.trans || cur.rom || "") : "";
      };
      tick();
      theaterTimer = setInterval(tick, 450);
      theaterWin.addEventListener("beforeunload", closeTheaterPopout);
      visualizer.sync();
    }

    function drawTheaterViz(bands) {
      if (!theaterWin || theaterWin.closed || !theaterVizCtx || !theaterVizCv) return;
      theaterVizCtx.clearRect(0, 0, theaterVizCv.width, theaterVizCv.height);
      const w = theaterVizCv.width / 32;
      theaterVizCtx.fillStyle = "rgba(30,215,96,0.72)";
      for (let i = 0; i < 32; i++) {
        const bh = Math.max(3, (bands[i] || 0) * (theaterVizCv.height - 6));
        theaterVizCtx.fillRect(i * w + 4, theaterVizCv.height - bh, Math.max(6, w - 8), bh);
      }
    }

    // ---- Classic 3D Cover Flow Navigator (Leak-Free AbortController + Opening Lock) ----
    const coverFlow = (() => {
      let el = null, items = [], active = 0, opening = false, keyAC = null;
      function close() {
        if (keyAC) { keyAC.abort(); keyAC = null; }
        if (el) { el.remove(); el = null; }
      }
      async function open() {
        if (el) { close(); return; }
        if (opening) return;
        opening = true;
        items = [];
        try {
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
            c.innerHTML = `<img src="${escHtml(it.cover)}" loading="lazy" style="width:100%;height:100%;object-fit:cover;display:block"/>`;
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
              if (abs > 6) { c.style.opacity = "0"; c.style.visibility = "hidden"; c.style.pointerEvents = "none"; return; }
              c.style.visibility = "visible";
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
          keyAC = new AbortController();
          window.addEventListener("keydown", (e) => {
            if (!el) return;
            if (e.key === "Escape") { e.preventDefault(); close(); }
            else if (e.key === "ArrowRight") { e.preventDefault(); active = Math.min(items.length - 1, active + 1); layout(); }
            else if (e.key === "ArrowLeft") { e.preventDefault(); active = Math.max(0, active - 1); layout(); }
            else if (e.key === "Enter") { e.preventDefault(); try { Spicetify.Player.playUri(items[active].uri); } catch {} close(); }
          }, { capture: true, signal: keyAC.signal });
          layout();
        } finally {
          opening = false;
        }
      }
      return { open, close, isOpen: () => Boolean(el) };
    })();

    // ---- Full Account Snapshot Backup ----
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
      a.download = `taurus-full-account-snapshot-${localDateKey()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      Spicetify.showNotification?.(`Snapshot exported: ${snap.playlists.length} playlists + ${snap.likedTracks.length} likes + full config!`);
    }

    // ---- Quick Audio Output Device Switcher ----
    async function refreshAudioDevices() {
      if (!state.connected) return [];
      const res = await safeFetchJson(`${API}/api/audio/devices`, { cache: "no-store" });
      if (res.ok && Array.isArray(res.data?.devices)) state.audioDevices = res.data.devices;
      return state.audioDevices;
    }

    async function switchAudioDevice(deviceId) {
      if (!state.connected || !deviceId) return;
      const res = await safeFetchJson(`${API}/api/audio/device`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: deviceId }),
      });
      if (res.ok) {
        Spicetify.showNotification?.("Switched Audio Output Device");
        setTimeout(() => { refreshAudioDevices(); fetchState(true); }, 600);
      } else {
        Spicetify.showNotification?.("Failed to switch audio device", true);
      }
    }

    return {
      sortQueueHarmonically, runSmartPlaylistRules, fixGhostTracks, openPlaylistSetOpsModal,
      openUniversalImporterModal, fetchCleanNewReleases, getCachedReleases: () => cachedReleases,
      renderHeatmapSvg, setTrackRating, editTrackNote, openTheaterPopout, closeTheaterPopout,
      drawTheaterViz, isTheaterOpen: () => Boolean(theaterWin && !theaterWin.closed),
      coverFlow, exportFullAccountSnapshot, refreshAudioDevices, switchAudioDevice,
    };
  })();
