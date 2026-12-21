  // =========================================================================
  // ANIMATED ARTWORK, CUSTOM OVERRIDES & ANIMATED WALLPAPER ENGINE (Power-Saver + 360p/1080p Smart Scaling)
  // =========================================================================
  const coverEngine = (() => {
    const motionCache = new Map();
    const hdCache = new Map();
    const prefetchedKeys = new Set();
    let dominantRgb = [30, 215, 96];
    let lastMotionKey = "", activeTrackCoverSuffix = "";
    let motionLookupState = "idle"; // idle | pending | done | ratelimited | offline
    let motionRetryAt = 0, motionRetryTimer = null;
    let activeSquareVideo = "", activeTallVideo = "", activeLowSqVideo = "", activeLowTallVideo = "";
    let activeHudStripUrl = "", activeHdCover = "", activeSource = "";
    let bgWrapEl = null, bgStyleInjected = false, coverObserver = null, coverIntObs = null;
    let coverObsTimer = null, colorGen = 0;

    // Persistent 16x16 color-extraction canvas (zero GC allocations per track)
    const colorCanvas = document.createElement("canvas");
    colorCanvas.width = 16; colorCanvas.height = 16;
    const colorCtx = colorCanvas.getContext?.("2d", { willReadFrequently: true }) || null;

    const CAN_PLAY_H264 = (() => {
      try {
        const v = document.createElement("video");
        return Boolean(v.canPlayType('video/mp4; codecs="avc1.42E01E"') || v.canPlayType('video/mp4; codecs="avc1.64001F"'));
      } catch { return false; }
    })();

    function isGamingPaused() {
      return Boolean((state.config.gamingModeEnabled && state.system.gamingFullscreenActive) || local.perfMode);
    }

    function isPlaybackRunning() {
      return Boolean(!document.hidden && playerIsPlaying());
    }

    function toPlayableVideoUrl(mp4Url, webmUrl, size = 1080) {
      if (webmUrl) {
        if (size <= 480 && webmUrl.includes("size=")) return webmUrl.replace(/size=\d+/, `size=${size}`);
        return webmUrl;
      }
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
      try {
        if (coverIntObs) coverIntObs.unobserve(v);
        v.pause(); v.removeAttribute("src"); v.load();
      } catch {}
    }

    function safePlayVideo(v) {
      if (!v || !isPlaybackRunning() || isGamingPaused()) return;
      if (v.dataset.offscreen === "1") return;
      if (v.paused) v.play().catch(() => {});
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
        local.uiThemesEnabled !== false &&
        local.animatedWallpaper && !local.webglMesh && !isGamingPaused() && !fullscreenView.isOpen() &&
        (activeLowTallVideo || activeLowSqVideo || activeTallVideo || activeSquareVideo) &&
        local.themePreset !== "amoled" && local.themePreset !== "appleLight" && local.themePreset !== "spotifyClean"
      );
    }

    function applyAnimatedBackdrop() {
      ensureMotionCss();
      // Blurred backdrop uses 360p stream (9x cheaper decode than 1080p with identical blurred look!)
      const vidUrl = activeLowTallVideo || activeLowSqVideo || activeTallVideo || activeSquareVideo;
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
        vid.loop = true; vid.muted = true; vid.playsInline = true;
        vid.dataset.src = vidUrl;
        vid.style.cssText = "width:100%;height:100%;object-fit:cover;transform:scale(1.14);filter:blur(24px) saturate(165%) brightness(0.46);opacity:0;transition:opacity 550ms ease;";
        vid.addEventListener("loadeddata", () => { vid.style.opacity = "0.96"; }, { once: true });
        vid.addEventListener("playing", () => { vid.style.opacity = "0.96"; }, { once: true });
        vid.addEventListener("error", () => { if (bgWrapEl) bgWrapEl.style.display = "none"; }, { once: true });
        vid.src = vidUrl;
        bgWrapEl.appendChild(vid);
        safePlayVideo(vid);
      } else {
        if (isPlaybackRunning()) safePlayVideo(vid);
        else try { vid.pause(); } catch {}
      }
    }

    function clearAppCoverVideos() {
      document.querySelectorAll(".taurus-motion-cover-vid, .taurus-cinema-bg-vid").forEach((el) => {
        releaseVideo(el); el.remove();
      });
    }

    function applyCinemaBgVideo() {
      const bgVidUrl = activeLowTallVideo || activeLowSqVideo || activeTallVideo || activeSquareVideo;
      const bgHosts = new Set();
      document.querySelectorAll('.f5IimFOcWI6VZcJ1ilua, [style*="--cinema-mode-bg-color-from"] > div:first-child').forEach((el) => {
        if (el.offsetWidth >= 300 && el.offsetHeight >= 200) bgHosts.add(el);
      });
      if (!local.animatedWallpaper || isGamingPaused() || fullscreenView.isOpen() || !bgVidUrl || !bgHosts.size) {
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
          if (isPlaybackRunning()) safePlayVideo(existing);
          else try { existing.pause(); } catch {}
          return;
        }
        if (existing) { releaseVideo(existing); existing.remove(); }
        const v = document.createElement("video");
        v.className = "taurus-cinema-bg-vid";
        v.loop = true; v.muted = true; v.playsInline = true;
        v.dataset.src = bgVidUrl;
        v.addEventListener("loadeddata", () => v.classList.add("ready"), { once: true });
        v.addEventListener("playing", () => v.classList.add("ready"), { once: true });
        v.addEventListener("error", () => v.remove(), { once: true });
        v.src = bgVidUrl;
        host.appendChild(v);
        safePlayVideo(v);
      });
    }

    function attachVideoToContainer(container, vidUrl) {
      if (!container) return;
      const existing = container.querySelector(":scope > .taurus-motion-cover-vid");
      if (existing && existing.dataset.src === vidUrl) {
        if (isPlaybackRunning() && !fullscreenView.isOpen()) safePlayVideo(existing);
        else try { existing.pause(); } catch {}
        return;
      }
      if (existing) { releaseVideo(existing); existing.remove(); }
      const cs = getComputedStyle(container);
      if (cs.position === "static") container.style.position = "relative";
      if (cs.overflow !== "hidden") container.style.overflow = "hidden";

      const v = document.createElement("video");
      v.className = "taurus-motion-cover-vid";
      v.loop = true; v.muted = true; v.playsInline = true;
      v.dataset.src = vidUrl;
      v.addEventListener("loadeddata", () => v.classList.add("ready"), { once: true });
      v.addEventListener("playing", () => v.classList.add("ready"), { once: true });
      v.addEventListener("error", () => { if (coverIntObs) coverIntObs.unobserve(v); v.remove(); }, { once: true });
      v.src = vidUrl;
      container.appendChild(v);
      if (coverIntObs) coverIntObs.observe(v);
      if (!fullscreenView.isOpen()) safePlayVideo(v);
    }

    function applyAppCoverVideos() {
      ensureMotionCss();
      const hiUrl = activeSquareVideo || activeTallVideo;
      const loUrl = activeLowSqVideo || activeLowTallVideo || hiUrl;
      applyCinemaBgVideo();
      if (!local.animatedArtwork || isGamingPaused() || !hiUrl) {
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
          const inEntityHeader = Boolean(img.closest('.main-entityHeader-imageContainer, [data-testid="entity-header"], [style*="--cinema-mode-bg-color-from"]'));
          if ((inPlaybarOrNpv && w >= 32 && h >= 32) || (inEntityHeader && w >= 120 && h >= 120)) {
            if (img.parentElement) rawTargets.add(img.parentElement);
          }
        });
      }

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
      targets.forEach((box) => {
        // Use 360p for small <=120px thumbnails (playbar, sidebar mini) and 1080p for large hero artwork
        const useUrl = (box.offsetWidth <= 120 && box.offsetHeight <= 120) ? loUrl : hiUrl;
        attachVideoToContainer(box, useUrl);
      });
    }

    // Pause/resume ALL videos (Taurus + Spotify native Canvas) on hide, pause, gaming mode, or fullscreen
    function syncPlaybackMediaState() {
      const hidden = Boolean(document.hidden);
      document.documentElement.classList.toggle("taurus-hidden", hidden);
      const playing = isPlaybackRunning();
      const fsOpen = fullscreenView.isOpen();
      const allowMain = playing && !isGamingPaused() && !fsOpen;
      const allowFs = playing && !isGamingPaused() && fsOpen;

      document.querySelectorAll(".taurus-motion-cover-vid, .taurus-cinema-bg-vid, #" + BG_VIDEO_ID + " video").forEach((v) => {
        if (allowMain && v.dataset.offscreen !== "1") {
          if (v.paused) v.play().catch(() => {});
        } else {
          try { if (!v.paused) v.pause(); } catch {}
        }
      });
      // Also pause Spotify's own native Canvas video decoders when hidden, paused, or in perfMode!
      document.querySelectorAll('[data-testid="canvas-video"] video, .canvasVideoContainer video').forEach((v) => {
        if (allowMain) {
          if (v.paused) v.play().catch(() => {});
        } else {
          try { if (!v.paused) v.pause(); } catch {}
        }
      });
      const fsEl = document.getElementById(FULLSCREEN_ID);
      if (fsEl) {
        fsEl.querySelectorAll("video").forEach((v) => {
          if (allowFs && v.getAttribute("src")) {
            if (v.paused) v.play().catch(() => {});
          } else {
            try { if (!v.paused) v.pause(); } catch {}
          }
        });
      }
    }

    function ensureCoverObserver() {
      if (coverObserver) return;
      if (typeof IntersectionObserver === "function") {
        coverIntObs = new IntersectionObserver((entries) => {
          for (const ent of entries) {
            const v = ent.target;
            v.dataset.offscreen = ent.isIntersecting ? "0" : "1";
            if (!ent.isIntersecting) { try { v.pause(); } catch {} }
            else if (!fullscreenView.isOpen()) safePlayVideo(v);
          }
        }, { threshold: 0.05 });
      }
      const scheduleSync = (delay = 360) => {
        if (document.hidden || (!local.animatedArtwork && !local.animatedWallpaper) || isGamingPaused()) return;
        if (!activeSquareVideo && !activeTallVideo) return;
        if (coverObsTimer) return;
        coverObsTimer = setTimeout(() => { coverObsTimer = null; applyAppCoverVideos(); }, delay);
      };
      coverObserver = new MutationObserver((muts) => {
        for (const m of muts) {
          const t = m.target;
          if (!t || t.nodeType !== 1) continue;
          if (t.id?.startsWith("taurus-") || t.classList?.contains("taurus-motion-cover-vid") ||
              t.closest?.("#" + PANEL_ID + ",#" + FULLSCREEN_ID + ",#" + LYRICS_ID)) continue;
          scheduleSync(380);
          return;
        }
      });
      const roots = [".Root__now-playing-bar", ".Root__right-sidebar", ".Root__main-view"]
        .map((sel) => document.querySelector(sel)).filter(Boolean);
      if (roots.length) {
        roots.forEach((r) => coverObserver.observe(r, { childList: true, subtree: true }));
      } else {
        coverObserver.observe(document.body, { childList: true, subtree: true });
      }
      document.addEventListener("fullscreenchange", () => {
        setTimeout(applyAppCoverVideos, 120);
        setTimeout(applyAppCoverVideos, 650);
      });
      window.addEventListener("resize", () => scheduleSync(250));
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
      lruSet(hdCache, key, best, 120);
      return best;
    }

    async function loadMotionForTrack(tr, opts = {}) {
      ensureCoverObserver();
      if (!tr || !tr.rawTitle || tr.isEpisode) {
        lastMotionKey = ""; activeTrackCoverSuffix = "";
        activeSquareVideo = ""; activeTallVideo = ""; activeLowSqVideo = ""; activeLowTallVideo = "";
        activeHudStripUrl = ""; activeHdCover = ""; activeSource = "";
        state.motion = { squareMp4: "", tallMp4: "", lowSq: "", lowTall: "", hudStripUrl: "", hdCover: "", source: "" };
        applyAnimatedBackdrop(); clearAppCoverVideos(); updateLivePanelIndicators();
        return;
      }

      const key = `${tr.artist}::${tr.album || tr.rawTitle}`;
      if (key !== lastMotionKey && motionRetryTimer) { clearTimeout(motionRetryTimer); motionRetryTimer = null; motionRetryAt = 0; }
      lastMotionKey = key;
      activeTrackCoverSuffix = extractSpotifyImgSuffix(tr.cover);

      const custom = state.customArt?.[tr.uri] || state.customArt?.[tr.albumUri];
      if (custom && custom.url) {
        activeSquareVideo = custom.isVideo ? custom.url : "";
        activeTallVideo = custom.isVideo ? custom.url : "";
        activeLowSqVideo = activeSquareVideo; activeLowTallVideo = activeTallVideo;
        activeHudStripUrl = "";
        activeHdCover = !custom.isVideo ? custom.url : (tr.cover || "");
        activeSource = "Custom Local";
        state.motion = { squareMp4: activeSquareVideo, tallMp4: activeTallVideo, lowSq: activeLowSqVideo, lowTall: activeLowTallVideo, hudStripUrl: "", hdCover: activeHdCover, source: activeSource };
        applyAnimatedBackdrop(); applyAppCoverVideos(); fullscreenView.refresh(); floatingPipBar.refresh();
        webJamBridge.pushTrackState(true); updateLivePanelIndicators();
        return;
      }

      const canvasHi = tr.canvasUrl ? toPlayableVideoUrl(tr.canvasUrl, "", 1080) : "";
      const canvasLo = tr.canvasUrl ? toPlayableVideoUrl(tr.canvasUrl, "", 360) : "";
      const canvasHudStrip = tr.canvasUrl ? `${SLSK_API}/artwork/hud-frames?url=${encodeURIComponent(tr.canvasUrl)}` : "";
      let sq = canvasHi, tl = canvasHi, loSq = canvasLo, loTl = canvasLo, hudStrip = canvasHudStrip, hd = tr.cover || "";
      let src = canvasHi ? "Spotify Canvas" : "";

      const applyCachedRecord = (c) => {
        const aSq = toPlayableVideoUrl(c.squareMp4, c.squareWebm, 1080);
        const aTl = toPlayableVideoUrl(c.tallMp4 || c.squareMp4, c.tallWebm || c.squareWebm, 1080);
        const aLoSq = toPlayableVideoUrl(c.squareMp4, c.squareWebm, 360);
        const aLoTl = toPlayableVideoUrl(c.tallMp4 || c.squareMp4, c.tallWebm || c.squareWebm, 360);
        sq = aSq || canvasHi;
        tl = aTl || aSq || canvasHi;
        loSq = aLoSq || canvasLo;
        loTl = aLoTl || aLoSq || canvasLo;
        hudStrip = c.hudStripUrl || (c.squareMp4 ? `${SLSK_API}/artwork/hud-frames?url=${encodeURIComponent(c.squareMp4)}` : canvasHudStrip);
        hd = c.hdCover || tr.cover || "";
        src = (aSq || aTl) ? (c.source || "Apple Music") : (canvasHi ? "Spotify Canvas" : "");
      };

      if (motionCache.has(key) && !opts.refresh) {
        applyCachedRecord(motionCache.get(key));
        motionLookupState = "done";
      } else {
        motionLookupState = "pending";
        activeSquareVideo = sq; activeTallVideo = tl; activeLowSqVideo = loSq; activeLowTallVideo = loTl;
        activeHudStripUrl = hudStrip; activeHdCover = hd; activeSource = src;
        state.motion = { squareMp4: sq, tallMp4: tl, lowSq: loSq, lowTall: loTl, hudStripUrl: hudStrip, hdCover: hd, source: src };
        applyAnimatedBackdrop(); applyAppCoverVideos(); webJamBridge.pushTrackState(true); updateLivePanelIndicators();

        // Short debounce on uncached track switches so rapid skipping does not spam Apple Music APIs.
        if (!opts.refresh) {
          await new Promise((r) => setTimeout(r, 320));
          if (lastMotionKey !== key) return;
        }

        try {
          const qs = new URLSearchParams({ artist: (tr.artist || "").split(",")[0].trim(), album: tr.album || "", title: tr.rawTitle || "" });
          if (opts.refresh) qs.set("refresh", "1");
          const res = await fetch(`${SLSK_API}/artwork/motion?${qs.toString()}`, { cache: "no-store" });
          if (lastMotionKey !== key) return;
          if (res.ok) {
            const d = await res.json();
            if (lastMotionKey !== key) return;
            if (d && d.incomplete && !d.squareMp4 && !d.tallMp4) {
              // Apple lookup did not complete (429 / network): never treat as "no animated artwork"; retry automatically.
              motionLookupState = "ratelimited";
              scheduleMotionRetry(key, Number(d.retryAfterSec) || 45);
            } else {
              lruSet(motionCache, key, d, 120);
              motionLookupState = "done";
            }
            applyCachedRecord(d);
          } else {
            motionLookupState = "offline";
          }
        } catch {
          motionLookupState = "offline";
          const itunesCov = await getHdCover(tr);
          if (lastMotionKey !== key) return;
          hd = itunesCov || tr.cover || "";
        }
      }

      activeSquareVideo = sq; activeTallVideo = tl; activeLowSqVideo = loSq; activeLowTallVideo = loTl;
      activeHudStripUrl = hudStrip; activeHdCover = hd; activeSource = src;
      state.motion = { squareMp4: sq, tallMp4: tl, lowSq: loSq, lowTall: loTl, hudStripUrl: hudStrip, hdCover: hd, source: src };

      applyAnimatedBackdrop(); applyAppCoverVideos(); fullscreenView.refresh(); floatingPipBar.refresh();
      webJamBridge.pushTrackState(true); updateLivePanelIndicators(); scheduleQueuePrefetch();
    }

    function scheduleMotionRetry(key, delaySec) {
      if (motionRetryTimer) clearTimeout(motionRetryTimer);
      const sec = Math.max(15, Math.min(900, Math.round(delaySec)));
      motionRetryAt = Date.now() + sec * 1000;
      motionRetryTimer = setTimeout(() => {
        motionRetryTimer = null; motionRetryAt = 0;
        const cur = getCurrentTrack();
        if (cur && lastMotionKey === key && `${cur.artist}::${cur.album || cur.rawTitle}` === key) loadMotionForTrack(cur);
      }, sec * 1000);
    }

    function retryMotionLookup() {
      const cur = getCurrentTrack();
      if (!cur) return;
      const key = `${cur.artist}::${cur.album || cur.rawTitle}`;
      motionCache.delete(key);
      if (motionRetryTimer) { clearTimeout(motionRetryTimer); motionRetryTimer = null; motionRetryAt = 0; }
      loadMotionForTrack(cur, { refresh: true });
    }

    let prefetchTimer = null;
    function scheduleQueuePrefetch() {
      if ((!local.animatedArtwork && !local.animatedWallpaper) || isGamingPaused()) return;
      if (prefetchTimer) clearTimeout(prefetchTimer);
      prefetchTimer = setTimeout(() => {
        prefetchTimer = null;
        const upcoming = (window.Spicetify?.Queue?.nextTracks || []).slice(0, 1);
        upcoming.forEach((entry, idx) => {
          const meta = entry?.contextTrack?.metadata || {};
          const artist = (meta.artist_name || "").split(",")[0].trim();
          const album = meta.album_title || "", title = meta.title || "";
          if (!artist || (!album && !title)) return;
          const pk = `${artist.toLowerCase()}||${(album || title).toLowerCase()}`;
          if (prefetchedKeys.has(pk) || motionCache.has(`${meta.artist_name || artist}::${album || title}`)) return;
          lruAddSet(prefetchedKeys, pk, 120);
          setTimeout(() => {
            const qs = new URLSearchParams({ artist, album, title, prefetch: "1" });
            fetch(`${SLSK_API}/artwork/motion?${qs.toString()}`, { cache: "no-store" })
              .then((r) => (r.ok ? r.json() : null))
              .then((d) => { if (d && !d.incomplete) lruSet(motionCache, `${meta.artist_name || artist}::${album || title}`, d, 120); })
              .catch(() => {});
          }, idx * 1400);
        });
      }, 2400);
    }

    function syncVisuals() {
      applyAnimatedBackdrop();
      applyAppCoverVideos();
      webglBackdrop.sync();
      fullscreenView.refresh();
      floatingPipBar.refresh();
      syncPlaybackMediaState();
    }

    function extractColorAndPushRgb(imgUrl) {
      if (!imgUrl || !colorCtx) return;
      const gen = ++colorGen;
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        if (gen !== colorGen) return;
        try {
          colorCtx.clearRect(0, 0, 16, 16);
          colorCtx.drawImage(img, 0, 0, 16, 16);
          const d = colorCtx.getImageData(0, 0, 16, 16).data;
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
      if (local.perfMode) return "Paused by Spotify Performance Mode";
      if (isGamingPaused()) return "Paused by Gaming / Low-RAM Mode";
      if (!local.animatedArtwork && !local.animatedWallpaper) return "Animated artwork disabled";
      if (activeSquareVideo || activeTallVideo) {
        return `Active: ${activeSource || "Apple Music"} Animated Artwork (${CAN_PLAY_H264 ? "H.264" : "VP8 WebM"})`;
      }
      if (motionLookupState === "pending") return "Looking up animated artwork (Apple Music)...";
      if (motionLookupState === "ratelimited") {
        const s = motionRetryAt ? Math.max(0, Math.round((motionRetryAt - Date.now()) / 1000)) : 0;
        return `Apple Music is rate-limiting lookups — static cover for now, auto-retry${s ? ` in ${s}s` : ""}`;
      }
      if (motionLookupState === "offline") return "Artwork helper offline — showing static cover";
      if (lastMotionKey) return "Static HD cover (no animated artwork published for this album)";
      return "Waiting for track...";
    }

    return {
      getHdCover, loadMotionForTrack, syncVisuals, syncPlaybackMediaState, applyAppCoverVideos, applyAnimatedBackdrop,
      refreshCustomArtIndex, extractColorAndPushRgb, pushRgbColor, syncRgbConfig, getMotionStatusText, retryMotionLookup,
      isGamingPaused, getRgb: () => dominantRgb,
      getMotion: () => ({ squareMp4: activeSquareVideo, tallMp4: activeTallVideo, lowSq: activeLowSqVideo, lowTall: activeLowTallVideo, hudStripUrl: activeHudStripUrl, hdCover: activeHdCover, source: activeSource }),
    };
  })();

  // =========================================================================
  // AUDIO-REACTIVE WEBGL LIQUID MESH SHADER BACKGROUND (Frees GPU VRAM on Disable!)
  // =========================================================================
  const webglBackdrop = (() => {
    let cv = null, gl = null, prog = null, rafId = 0, startTs = 0, glFailed = false;
    let uTime = null, uBass = null, uCol = null;

    function destroyGl() {
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      if (gl) {
        try { gl.getExtension("WEBGL_lose_context")?.loseContext(); } catch {}
        gl = null;
      }
      prog = null; uTime = null; uBass = null; uCol = null;
      if (cv) { cv.remove(); cv = null; }
    }

    function initGl() {
      if (glFailed) return false;
      if (cv && document.body.contains(cv) && gl && prog) return true;
      destroyGl();
      cv = document.createElement("canvas");
      cv.id = WEBGL_BG_ID;
      cv.width = 480; cv.height = 270;
      cv.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;z-index:0;pointer-events:none;opacity:0.85;";
      document.body.prepend(cv);
      gl = cv.getContext("webgl", { alpha: false, antialias: false, powerPreference: "low-power" });
      if (!gl) { glFailed = true; destroyGl(); return false; }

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
      if (!vs || !fs) { glFailed = true; destroyGl(); return false; }
      prog = gl.createProgram();
      gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { glFailed = true; destroyGl(); return false; }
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

    function wantEnabled() {
      return Boolean(
        local.uiThemesEnabled !== false &&
        local.webglMesh && !coverEngine.isGamingPaused() &&
        local.themePreset !== "amoled" && local.themePreset !== "appleLight" && local.themePreset !== "spotifyClean"
      );
    }

    function wantRunning() {
      return wantEnabled() && !document.hidden && !fullscreenView.isOpen() && playerIsPlaying();
    }

    function frame(now) {
      if (!wantRunning() || !gl || !prog) {
        rafId = 0;
        return;
      }
      rafId = requestAnimationFrame(frame);
      const rgb = coverEngine.getRgb();
      gl.uniform1f(uTime, (now - startTs) * 0.001);
      gl.uniform1f(uBass, Number(state.meters.subBassEnergy || 0));
      gl.uniform3f(uCol, rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    function sync() {
      if (!wantEnabled()) {
        destroyGl();
        return;
      }
      if (wantRunning()) {
        if (initGl()) {
          cv.style.display = "block";
          if (!rafId) rafId = requestAnimationFrame(frame);
        }
      } else {
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      }
    }
    return { sync };
  })();

  // =========================================================================
  // WORD-BY-WORD SYNCED LYRICS + LANGUAGE STUDY MODE + LRC OFFSET & TAP-TO-SYNC
  // =========================================================================
  const lyricsEngine = (() => {
    const cache = new Map();
    let curUri = "", lines = [], activeIdx = -1, overlayEl = null, wordPopupEl = null;
    let statusText = "", processedKey = "", annotationVersion = 0;
    let lastOverlaySig = "", inspectSeq = 0;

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

    // Supports multi-timestamp LRC ([mm:ss.xx][mm:ss.xx]Chorus) AND Enhanced ELRC word timestamps <mm:ss.xx>
    function parseLrc(lrcText) {
      const out = [];
      for (const raw of String(lrcText || "").split(/\r?\n/)) {
        const tsRe = /\[(\d+):(\d+(?:\.\d+)?)\]/g;
        const times = [];
        let m, lastEnd = 0;
        while ((m = tsRe.exec(raw)) !== null) {
          times.push((parseInt(m[1], 10) * 60 + parseFloat(m[2])) * 1000);
          lastEnd = tsRe.lastIndex;
        }
        if (!times.length) continue;
        const body = raw.slice(lastEnd).trim();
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
        if (!cleanText) continue;
        const rom = offlineRomanize(cleanText);
        for (const ms of times) {
          out.push({ ms, text: cleanText, words: times.length === 1 ? words : [], trans: "", rom });
        }
      }
      return out.sort((a, b) => a.ms - b.ms);
    }

    function getOffsetMs() { return Number((curUri && local.lrcOffsets?.[curUri]) || 0); }

    function adjustOffsetMs(deltaMs) {
      if (!curUri) return;
      local.lrcOffsets[curUri] = Math.max(-15000, Math.min(15000, getOffsetMs() + deltaMs));
      saveLocalPrefs();
      syncActiveIndex(playerGetProgress());
      lastOverlaySig = "";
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

    function closeWordPopup() {
      if (wordPopupEl) wordPopupEl.style.display = "none";
    }

    async function inspectWord(word) {
      const clean = String(word || "").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
      if (!clean) return;
      const seq = ++inspectSeq;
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
      if (seq !== inspectSeq) return;
      wordPopupEl.innerHTML =
        `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px">` +
        `<div><b style="font-size:14px">${escHtml(info.word)}</b> <span style="opacity:0.6;font-size:11px">${escHtml(info.phonetic || info.romanized || "")}</span></div>` +
        `<button id="ts-wp-x" style="background:none;border:none;color:#fff;cursor:pointer;font-size:13px">✕</button></div>` +
        (info.translation ? `<div style="color:#86efac;margin-top:4px;font-weight:650">→ ${escHtml(info.translation)}</div>` : "") +
        (info.definition ? `<div style="opacity:0.82;margin-top:4px;font-size:11.5px"><i>${escHtml(info.partOfSpeech)}</i> ${escHtml(info.definition)}</div>` : "") +
        `<div style="margin-top:8px;display:flex;gap:6px"><button id="ts-wp-save" class="ts-btn ts-btn-pri">+ Save to Glossary</button></div>`;
      wordPopupEl.querySelector("#ts-wp-x").onclick = closeWordPopup;
      wordPopupEl.querySelector("#ts-wp-save").onclick = () => {
        local.glossary = local.glossary || [];
        if (!local.glossary.some((g) => g.word.toLowerCase() === info.word.toLowerCase())) {
          local.glossary.push({ word: info.word, translation: info.translation, romanized: info.romanized, definition: info.definition, ts: Date.now() });
          saveLocalPrefs();
        }
        Spicetify.showNotification?.(`Saved "${info.word}" to glossary (${local.glossary.length})`);
        closeWordPopup();
      };
    }

    function exportGlossaryCsv() {
      const g = local.glossary || [];
      if (!g.length) { Spicetify.showNotification?.("Glossary is empty — enable Language Study Mode and click words", true); return; }
      const esc = (s) => {
        let v = String(s || "").replace(/\r?\n/g, " ");
        if (/^[=+\-@\t]/.test(v)) v = "'" + v;
        return `"${v.replace(/"/g, '""')}"`;
      };
      const csv = "Word,Romanized,Translation,Definition\n" + g.map((x) => `${esc(x.word)},${esc(x.romanized)},${esc(x.translation)},${esc(x.definition)}`).join("\n");
      const blob = new Blob([csv], { type: "text/csv" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "taurus-lyrics-glossary.csv"; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }

    async function batchProcessLines(targetLines, wantRom, wantTr, lang) {
      if (!targetLines.length || (!wantRom && !wantTr)) return true;
      if (wantRom) {
        for (const ln of targetLines) { if (!ln.rom && hasNonLatin(ln.text)) ln.rom = offlineRomanize(ln.text); }
      }
      const texts = targetLines.map((l) => l.text);
      const needsServerRom = wantRom && texts.some((t) => hasNonLatin(t));
      if (!wantTr && !needsServerRom) return true;

      let ok = false;
      try {
        const res = await fetch(`${SLSK_API}/lyrics/process`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lines: texts, romanize: wantRom, translate: wantTr, targetLang: lang }),
        });
        if (res.ok) {
          const d = await res.json();
          if (Array.isArray(d.romanized)) d.romanized.forEach((v, i) => { if (v && targetLines[i]) targetLines[i].rom = v; });
          if (Array.isArray(d.translated)) d.translated.forEach((v, i) => { if (v && targetLines[i]) targetLines[i].trans = v; });
          ok = true;
        }
      } catch {}

      if (!ok) {
        let anyChunkOk = false;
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
            anyChunkOk = true;
          } catch {}
        }
        ok = anyChunkOk;
      }
      return ok;
    }

    async function processAnnotations(force = false) {
      if (!lines.length || (!local.lyricsRomanize && !local.lyricsTranslate)) return;
      const lang = local.lyricsTranslateLang || "en";
      const key = `${curUri}|${local.lyricsRomanize ? 1 : 0}|${local.lyricsTranslate ? 1 : 0}|${lang}`;
      if (!force && processedKey === key) return;
      processedKey = key;
      const uriSnap = curUri;
      const ok = await batchProcessLines(lines, local.lyricsRomanize, local.lyricsTranslate, lang);
      if (curUri !== uriSnap) return;
      if (!ok) { processedKey = ""; return; }
      annotationVersion++;
      lastOverlaySig = "";
      renderOverlay(); fullscreenView.updateLyric(); floatingPipBar.updateLyric(); updateLivePanelIndicators();
    }

    async function loadForTrack(tr, force = false) {
      if (!tr || !tr.rawTitle || tr.isEpisode) {
        curUri = ""; lines = []; activeIdx = -1; processedKey = ""; lastOverlaySig = "";
        statusText = "No music track playing";
        renderOverlay(); updateLivePanelIndicators(); return;
      }
      if (!force && tr.uri === curUri && lines.length) { await processAnnotations(false); return; }
      const sameUri = (tr.uri === curUri);
      curUri = tr.uri;
      if (!sameUri) { activeIdx = -1; processedKey = ""; lastOverlaySig = ""; }

      if (local.customLrcs?.[curUri]) {
        lines = parseLrc(local.customLrcs[curUri]);
        statusText = `${lines.length} custom synced lines loaded`;
        syncActiveIndex(playerGetProgress());
        renderOverlay(); fullscreenView.updateLyric(); floatingPipBar.updateLyric();
        if (state.config.webJamEnabled) webJamBridge.pushTrackState(true);
        await processAnnotations(true);
        return;
      }
      if (cache.has(curUri)) {
        lines = cache.get(curUri);
        statusText = lines.length ? `${lines.length} synced lines loaded` : "No lyrics found on LRCLIB";
        syncActiveIndex(playerGetProgress());
        lastOverlaySig = "";
        renderOverlay(); fullscreenView.updateLyric(); floatingPipBar.updateLyric(); updateLivePanelIndicators();
        if (state.config.webJamEnabled) webJamBridge.pushTrackState(true);
        await processAnnotations(force);
        return;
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
      lruSet(cache, curUri, lines, 120);
      statusText = lines.length ? `${lines.length} lines loaded` : "No lyrics found on LRCLIB";
      syncActiveIndex(playerGetProgress());
      lastOverlaySig = "";
      renderOverlay(); fullscreenView.updateLyric(); floatingPipBar.updateLyric();
      if (state.config.webJamEnabled) webJamBridge.pushTrackState(true);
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

    function computeLitWordCount(ln, lineIdx, posMs) {
      if (lineIdx !== activeIdx) return -1;
      const adj = posMs + getOffsetMs();
      if (ln.words && ln.words.length) {
        let lit = 0;
        for (const w of ln.words) if (adj >= w.ms) lit++;
        return lit;
      }
      const nonSpace = ln.text.split(/\s+/).filter(Boolean);
      const nextMs = lines[lineIdx + 1]?.ms || (ln.ms + 3200);
      const frac = Math.max(0, Math.min(1, (adj - ln.ms) / Math.max(400, nextMs - ln.ms)));
      return Math.ceil(frac * nonSpace.length);
    }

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
      const litWords = computeLitWordCount(ln, lineIdx, posMs);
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
      if (changed || (local.lyricsEnabled && activeIdx >= 0)) renderOverlay(posMs);
      if (changed) {
        fullscreenView.updateLyric();
        floatingPipBar.updateLyric();
        updateLivePanelIndicators();
        if (state.config.webJamEnabled) webJamBridge.pushTrackState(true);
      } else if (fullscreenView.isOpen() && activeIdx >= 0) {
        fullscreenView.updateWordHighlight(posMs);
      }
    }

    function renderOverlay(posMsOverride) {
      if (!local.lyricsEnabled || fullscreenView.isOpen()) {
        if (overlayEl) overlayEl.style.display = "none";
        return;
      }
      ensureOverlay();
      if (!lines.length || activeIdx < 0) { overlayEl.style.display = "none"; return; }
      const cur = lines[activeIdx];
      const posMs = typeof posMsOverride === "number" ? posMsOverride : playerGetProgress();
      const litCnt = computeLitWordCount(cur, activeIdx, posMs);
      const sig = `${curUri}|${activeIdx}|${litCnt}|${local.lyricsRomanize ? 1 : 0}|${local.lyricsTranslate ? 1 : 0}|${local.langStudyMode ? 1 : 0}|${annotationVersion}`;
      if (sig === lastOverlaySig && overlayEl.style.display === "block") return;
      lastOverlaySig = sig;
      const next = lines[activeIdx + 1]?.text || "";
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
      renderLineWordsHtml, computeLitWordCount, inspectWord, closeWordPopup, exportGlossaryCsv,
      getOffsetMs, adjustOffsetMs, setCustomLrc,
      getAnnotationVersion: () => annotationVersion,
      getCurrentUri: () => curUri,
      currentLine: () => {
        if (activeIdx < 0 || !lines[activeIdx]) return "";
        const cur = lines[activeIdx];
        return (local.lyricsRomanize && cur.rom) ? cur.rom : cur.text;
      },
      nextLine: () => {
        if (activeIdx < 0 || !lines[activeIdx + 1]) return "";
        const nxt = lines[activeIdx + 1];
        return (local.lyricsRomanize && nxt.rom) ? nxt.rom : nxt.text;
      },
      getLines: () => lines,
      getActiveIdx: () => activeIdx,
    };
  })();

  // =========================================================================
  // TRACK DOSSIER (Samples, Credits, Releases & Wikipedia via Python Helper / MusicBrainz)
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
      const escLucene = (s) => String(s || "").replace(/[\\"]/g, " ");
      const q = encodeURIComponent(`recording:"${escLucene(tr.rawTitle)}" AND artist:"${escLucene((tr.artist || "").split(",")[0])}"`);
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
  // APPLE SPLIT-SCREEN + INTERACTIVE VINTAGE DECK FULLSCREEN (Vinyl / CD / Cassette)
  // =========================================================================
  const fullscreenView = (() => {
    let el = null, open = false, timer = null, progTimer = null, idleTimer = null;
    let lastBgSrc = "", lastCovSrc = "", renderedLinesSig = "", lastScrolledIdx = -999;
    let lastPlayingIcon = null, lastWordHighlightKey = "", refreshSeq = 0;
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
          <video id="tfs-bg-vid" loop muted playsinline></video>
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
              <video id="tfs-cover-vid" loop muted playsinline></video>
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
        const dur = playerGetDuration();
        if (dur <= 0) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
        Spicetify.Player?.seek?.(Math.round(frac * dur));
        updateTimeline();
      });
      if (!fsListenerBound) {
        fsListenerBound = true;
        document.addEventListener("fullscreenchange", () => {
          if (open && !document.fullscreenElement) setOpen(false);
        });
      }
      applyDeckModeClass();
      return el;
    }

    function updateTimeline() {
      if (!open || !el) return;
      const pos = playerGetProgress();
      const dur = playerGetDuration();
      const playing = playerIsPlaying();
      el.classList.toggle("is-playing", playing);
      el.querySelector("#tfs-elapsed").textContent = fmtTime(pos);
      el.querySelector("#tfs-remain").textContent = dur > 0 ? `-${fmtTime(Math.max(0, dur - pos))}` : "-0:00";
      const pct = dur > 0 ? Math.max(0, Math.min(100, (pos / dur) * 100)) : 0;
      el.querySelector("#tfs-bar-fill").style.width = `${pct.toFixed(2)}%`;
      if (playing !== lastPlayingIcon) {
        lastPlayingIcon = playing;
        el.querySelector("#tfs-play").innerHTML = playing ? SVG_PAUSE : SVG_PLAY;
      }
    }

    async function refresh() {
      if (!open || !el) return;
      const seq = ++refreshSeq;
      applyDeckModeClass();
      const tr = getCurrentTrack();
      const mot = coverEngine.getMotion();
      if (tr) {
        el.querySelector("#tfs-title").textContent = tr.title || "Spotify";
        const subText = tr.album && tr.album.toLowerCase() !== tr.title.toLowerCase() ? `${tr.artist} — ${tr.album}` : (tr.artist || "");
        el.querySelector("#tfs-sub").textContent = subText;
        el.querySelector("#tfs-ll-pill").style.display = state.lossless.active ? "inline-block" : "none";

        const covUrl = mot.hdCover || (await coverEngine.getHdCover(tr)) || tr.cover;
        if (seq !== refreshSeq || !open || !el) return;
        const imgEl = el.querySelector("#tfs-cover");
        const bgImg = el.querySelector("#tfs-bg-img");
        if (covUrl) {
          if (imgEl.src !== covUrl) imgEl.src = covUrl;
          if (bgImg.src !== covUrl) bgImg.src = covUrl;
        }
        const rgb = coverEngine.getRgb();
        el.querySelector("#tfs-bg-wash").style.background =
          `radial-gradient(ellipse at 30% 42%, rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.22), rgba(5,10,22,0.58) 78%)`;

        const canPlay = Boolean(!document.hidden && tr.isPlaying && !coverEngine.isGamingPaused());
        const covVid = el.querySelector("#tfs-cover-vid");
        const wantCovVid = local.animatedArtwork && !coverEngine.isGamingPaused() ? (mot.squareMp4 || mot.tallMp4) : "";
        if (wantCovVid) {
          if (lastCovSrc !== wantCovVid) {
            lastCovSrc = wantCovVid; covVid.style.opacity = "0"; covVid.src = wantCovVid;
            covVid.onloadeddata = () => { covVid.style.opacity = "1"; };
            covVid.onplaying = () => { covVid.style.opacity = "1"; };
            if (canPlay) covVid.play().catch(() => {});
          } else if (canPlay && covVid.paused) covVid.play().catch(() => {});
          else if (!canPlay && !covVid.paused) covVid.pause();
        } else if (lastCovSrc) {
          lastCovSrc = ""; covVid.pause(); covVid.removeAttribute("src"); covVid.load(); covVid.style.opacity = "0";
        }

        // Blurred fullscreen background uses 360p stream for 9x lower decode cost
        const bgVid = el.querySelector("#tfs-bg-vid");
        const wantBgVid = local.animatedWallpaper && !coverEngine.isGamingPaused() ? (mot.lowTall || mot.lowSq || mot.tallMp4 || mot.squareMp4) : "";
        if (wantBgVid) {
          if (lastBgSrc !== wantBgVid) {
            lastBgSrc = wantBgVid; bgVid.classList.remove("ready"); bgVid.src = wantBgVid;
            bgVid.onplaying = () => bgVid.classList.add("ready");
            bgVid.onloadeddata = () => bgVid.classList.add("ready");
            if (canPlay) bgVid.play().catch(() => {});
          } else if (canPlay && bgVid.paused) bgVid.play().catch(() => {});
          else if (!canPlay && !bgVid.paused) bgVid.pause();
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
      const litCnt = lyricsEngine.computeLitWordCount(all[idx], idx, posMs);
      const key = `${lyricsEngine.getCurrentUri()}|${idx}|${litCnt}|${local.langStudyMode ? 1 : 0}`;
      if (key === lastWordHighlightKey) return;
      lastWordHighlightKey = key;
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

      const sig = `${lyricsEngine.getCurrentUri()}|${all.length}|${all[0]?.text || ""}|${local.lyricsRomanize ? 1 : 0}|${local.lyricsTranslate ? 1 : 0}|${local.langStudyMode ? 1 : 0}|${lyricsEngine.getAnnotationVersion()}`;
      if (sig !== renderedLinesSig) {
        renderedLinesSig = sig; lastScrolledIdx = -999; lastWordHighlightKey = "";
        const posMs = playerGetProgress();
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
      updateWordHighlight(playerGetProgress());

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
      coverEngine.syncPlaybackMediaState();
      webglBackdrop.sync();
      if (open) {
        renderedLinesSig = ""; lastScrolledIdx = -999; lastPlayingIcon = null; lastWordHighlightKey = "";
        bumpIdle();
        lyricsEngine.loadForTrack(getCurrentTrack(), false);
        refresh();
        if (!timer) timer = setInterval(refresh, 1800);
        if (!progTimer) progTimer = setInterval(updateTimeline, 250);
        try { document.documentElement.requestFullscreen?.()?.catch?.(() => {}); } catch {}
      } else {
        refreshSeq++;
        if (timer) { clearInterval(timer); timer = null; }
        if (progTimer) { clearInterval(progTimer); progTimer = null; }
        if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
        lastBgSrc = ""; lastCovSrc = "";
        el.querySelectorAll("video").forEach((v) => { try { v.pause(); v.removeAttribute("src"); v.load(); } catch {} });
        try { if (document.fullscreenElement) document.exitFullscreen?.()?.catch?.(() => {}); } catch {}
      }
    }

    return { setOpen, refresh, updateLyric, updateWordHighlight, isOpen: () => open };
  })();

  // =========================================================================
  // ANIMATED FLOATING MINI-BAR + LIVE MINI-VISUALIZER (Leak-Free + 360p Smart Decode)
  // =========================================================================
  const floatingPipBar = (() => {
    let pipWin = null, fallbackEl = null, fallbackShadow = null, dragAC = null;
    let tickTimer = null, lastVidUrl = "", lastBgUrl = "", lastPipPlaying = null, pipVizCtx = null, pipVizCv = null;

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
          <div class="bg-layer"><img id="tp-bg-img" src=""/><video id="tp-bg-vid" loop muted playsinline style="display:none"></video><div class="bg-tint"></div></div>
          <div class="art"><img id="tp-cov-img" src=""/><video id="tp-cov-vid" loop muted playsinline></video></div>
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
      pipVizCv = root.querySelector("#tp-viz");
      pipVizCtx = pipVizCv ? pipVizCv.getContext("2d") : null;
    }

    function updateLyric() {
      const root = getRootDoc();
      if (!root) return;
      const el = root.querySelector("#tp-lyric");
      if (el) el.textContent = lyricsEngine.currentLine() || (state.motion.source ? `✦ ${state.motion.source}` : "");
    }

    function drawPipSpectrum(bands) {
      if (!pipVizCtx || !pipVizCv || !getRootDoc()) return;
      pipVizCtx.clearRect(0, 0, pipVizCv.width, pipVizCv.height);
      pipVizCtx.fillStyle = "rgba(30,215,96,0.85)";
      const n = 16, bw = pipVizCv.width / n;
      for (let i = 0; i < n; i++) {
        const v = Number.isFinite(bands[i * 2]) ? Math.max(0, Math.min(1, bands[i * 2])) : 0;
        const h = Math.max(1.5, v * pipVizCv.height);
        pipVizCtx.fillRect(i * bw + 1, pipVizCv.height - h, Math.max(2, bw - 2.5), h);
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
        if (pBtn && tr.isPlaying !== lastPipPlaying) {
          lastPipPlaying = tr.isPlaying;
          pBtn.innerHTML = tr.isPlaying
            ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/></svg>'
            : '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M7.5 4.8l12.2 7.2-12.2 7.2V4.8z"/></svg>';
        }
        if (prEl && tr.durationMs > 0) prEl.style.width = `${Math.max(0, Math.min(100, (tr.positionMs / tr.durationMs) * 100)).toFixed(1)}%`;
        if (llEl) llEl.style.display = state.lossless.active ? "inline-block" : "none";

        const covUrl = mot.hdCover || tr.cover || "";
        const covImg = root.querySelector("#tp-cov-img"), bgImg = root.querySelector("#tp-bg-img");
        if (covUrl) {
          if (covImg && covImg.src !== covUrl) covImg.src = covUrl;
          if (bgImg && bgImg.src !== covUrl) bgImg.src = covUrl;
        }
        // Use 360p stream for 74px PiP cover and blurred background
        const wantVid = local.animatedArtwork && !coverEngine.isGamingPaused() ? (mot.lowSq || mot.lowTall || mot.squareMp4 || mot.tallMp4) : "";
        const covVid = root.querySelector("#tp-cov-vid");
        if (covVid) {
          if (wantVid) {
            if (lastVidUrl !== wantVid || covVid.getAttribute("src") !== wantVid) {
              lastVidUrl = wantVid; covVid.classList.remove("ready"); covVid.src = wantVid;
              covVid.onloadeddata = () => covVid.classList.add("ready");
              covVid.onplaying = () => covVid.classList.add("ready");
              if (tr.isPlaying) covVid.play().catch(() => {});
            } else if (tr.isPlaying && covVid.paused) covVid.play().catch(() => {});
            else if (!tr.isPlaying && !covVid.paused) covVid.pause();
          } else {
            lastVidUrl = ""; covVid.classList.remove("ready");
            if (covVid.getAttribute("src")) { covVid.pause(); covVid.removeAttribute("src"); covVid.load(); }
          }
        }
        const wantBg = local.animatedWallpaper && !coverEngine.isGamingPaused() ? (mot.lowTall || mot.lowSq || mot.tallMp4 || mot.squareMp4) : "";
        const bgVid = root.querySelector("#tp-bg-vid");
        if (bgVid) {
          if (wantBg) {
            if (lastBgUrl !== wantBg || bgVid.getAttribute("src") !== wantBg) {
              lastBgUrl = wantBg; bgVid.src = wantBg; bgVid.style.display = "block";
              if (bgImg) bgImg.style.display = "none";
              if (tr.isPlaying) bgVid.play().catch(() => {});
            } else if (tr.isPlaying && bgVid.paused) bgVid.play().catch(() => {});
            else if (!tr.isPlaying && !bgVid.paused) bgVid.pause();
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
      lastVidUrl = ""; lastBgUrl = ""; lastPipPlaying = null; pipVizCtx = null; pipVizCv = null;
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
          pipWin.addEventListener("pagehide", () => {
            try { pipWin?.document?.querySelectorAll("video").forEach((v) => { v.pause(); v.removeAttribute("src"); v.load(); }); } catch {}
            pipWin = null; lastVidUrl = ""; lastBgUrl = ""; lastPipPlaying = null; pipVizCtx = null; pipVizCv = null;
            stopTimer(); visualizer.sync(); safeRenderPanel();
          });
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
  // 60 FPS VISUALIZER (Zero Idle Wakeups, 256-Color Waterfall LUT, 2-Pass Bars, ?chroma=0)
  // =========================================================================
  const visualizer = (() => {
    let canvas = null, ctx = null, pollTimer = null, rafId = 0, inFlight = false;
    let cachedAccent = "#1ed760", lastFrameTs = 0, lastMeterUiTs = 0, lastRgbPushTs = 0;
    let barGrad = null, scopeGrad = null, vuGrad = null;
    const targetBands = new Float32Array(32), smooth = new Float32Array(32), peaks = new Float32Array(32);
    let latestWave = [], latestWaveL = [], latestWaveR = [];
    let smoothVuL = 0, smoothVuR = 0, peakVuL = 0, peakVuR = 0;

    // Precomputed 256-entry color LUT + scrolling 32x36 offscreen canvas for Waterfall (0 string allocs/frame!)
    const WF_LUT = Array.from({ length: 256 }, (_, idx) => {
      const v = idx / 255;
      const hue = Math.round(240 - v * 200);
      return `hsla(${hue},90%,${Math.round(25 + v * 45)}%,${Math.min(1, v * 1.15).toFixed(2)})`;
    });
    let wfCanvas = null, wfCtx = null;
    function ensureWaterfallBuf() {
      if (wfCanvas) return;
      wfCanvas = document.createElement("canvas");
      wfCanvas.width = 32; wfCanvas.height = 36;
      wfCtx = wfCanvas.getContext("2d");
    }
    function pushWaterfallRow(bands) {
      ensureWaterfallBuf();
      if (!wfCtx) return;
      wfCtx.drawImage(wfCanvas, 0, 1);
      wfCtx.clearRect(0, 0, 32, 1);
      for (let b = 0; b < 32; b++) {
        const v = bands[b];
        if (v < 0.05) continue;
        wfCtx.fillStyle = WF_LUT[Math.min(255, Math.floor(v * 255))];
        wfCtx.fillRect(b, 0, 1, 1);
      }
    }

    function refreshAccent() {
      if (typeof getComputedStyle !== "function") return;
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

    function isAudioActive() {
      return playerIsPlaying();
    }

    function needHeadlessPolling() {
      if (!state.connected || !isAudioActive()) return false;
      return Boolean(
        state.config.trimSilenceEnabled ||
        floatingPipBar.isOpen() ||
        (typeof librarySocial?.isTheaterOpen === "function" && librarySocial.isTheaterOpen()) ||
        (local.rgb?.enabled && local.rgb?.mode === "beat")
      );
    }

    function needVisiblePolling() {
      if (!state.connected || document.hidden || !isAudioActive() || coverEngine.isGamingPaused()) return false;
      return Boolean(
        local.visualizer || local.webglMesh ||
        (isOpen && activeTab === "dj")
      );
    }

    async function pollSpectrum() {
      if (!state.connected || inFlight) return;
      if (!isAudioActive()) {
        targetBands.fill(0); latestWave = []; latestWaveL = []; latestWaveR = [];
        sync();
        return;
      }
      inFlight = true;
      try {
        // Request chromagram only while DJ tab is open (skips heavy 4096-pt C++ chroma FFT otherwise!)
        const wantChroma = Boolean(isOpen && activeTab === "dj");
        const res = await fetch(`${API}/api/spectrum${wantChroma ? "" : "?chroma=0"}`, { cache: "no-store" });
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
          chroma: (wantChroma && Array.isArray(d.chroma)) ? d.chroma : state.meters.chroma,
        };
        const bands = d.bands || [];
        for (let i = 0; i < 32; i++) {
          const v = Number(bands[i]);
          targetBands[i] = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
        }
        if (Array.isArray(d.waveform)) latestWave = d.waveform;
        if (Array.isArray(d.waveL)) latestWaveL = d.waveL;
        if (Array.isArray(d.waveR)) latestWaveR = d.waveR;
        if (local.visualizer && local.vizMode === "waterfall" && !document.hidden) {
          pushWaterfallRow(targetBands);
        }
        if (floatingPipBar.isOpen()) floatingPipBar.drawPipSpectrum(targetBands);
        if (typeof librarySocial?.drawTheaterViz === "function" && librarySocial.isTheaterOpen()) {
          librarySocial.drawTheaterViz(targetBands);
        }

        const now = performance.now();
        if (local.rgb?.enabled && local.rgb?.mode === "beat" && now - lastRgbPushTs > 240) {
          lastRgbPushTs = now;
          coverEngine.pushRgbColor((targetBands[0] + targetBands[1] + targetBands[2]) / 3);
        }
        if (isOpen && activeTab === "dj" && now - lastMeterUiTs > 280) {
          lastMeterUiTs = now;
          updateLivePanelIndicators();
        }
      } catch {} finally { inFlight = false; }
    }

    function drawFrame(ts) {
      if (!local.visualizer || !state.connected || coverEngine.isGamingPaused() || document.hidden || !isAudioActive()) {
        rafId = 0;
        if (ctx) { ctx.clearRect(0, 0, 480, 40); smooth.fill(0); peaks.fill(0); smoothVuL = 0; smoothVuR = 0; }
        if (canvas && (!local.visualizer || !state.connected || coverEngine.isGamingPaused())) canvas.style.display = "none";
        return;
      }
      rafId = requestAnimationFrame(drawFrame);

      ensureCanvas();
      canvas.style.display = "block";

      const dt = lastFrameTs ? Math.min(0.05, Math.max(0.004, (ts - lastFrameTs) / 1000)) : 0.016;
      lastFrameTs = ts;
      const attack = 1 - Math.exp(-dt * 34), decay = 1 - Math.exp(-dt * 12), peakFall = dt * 0.52;
      const w = 480, h = 40;
      ctx.clearRect(0, 0, w, h);
      const mode = local.vizMode || "bars";

      if (mode === "vector" && latestWaveL.length > 2) {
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
        ensureWaterfallBuf();
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(wfCanvas, 0, 0, w, h);
        ctx.imageSmoothingEnabled = true;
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
        // 2-pass batched Bars render (2 state switches total instead of 64!)
        const n = 32, slot = w / n, bw = Math.max(4, slot - 4);
        if (!barGrad) {
          barGrad = ctx.createLinearGradient(0, h, 0, 2);
          barGrad.addColorStop(0, cachedAccent); barGrad.addColorStop(0.65, "#22d3ee"); barGrad.addColorStop(1, "#e0f2fe");
        }
        ctx.fillStyle = barGrad;
        for (let i = 0; i < n; i++) {
          const t = targetBands[i];
          smooth[i] += (t - smooth[i]) * (t > smooth[i] ? attack : decay);
          peaks[i] = Math.max(smooth[i], Math.max(0, peaks[i] - peakFall));
          const bh = Math.max(2, smooth[i] * (h - 5));
          const x = i * slot + 2;
          ctx.fillRect(x, mode === "mirror" ? (h - bh) * 0.5 : (h - bh), bw, bh);
        }
        if (mode !== "mirror") {
          ctx.fillStyle = "rgba(255,255,255,0.92)";
          for (let i = 0; i < n; i++) {
            if (peaks[i] > 0.04) ctx.fillRect(i * slot + 2, Math.max(1, h - peaks[i] * (h - 5) - 2), bw, 2);
          }
        }
      }
    }

    let currentPollMs = 0;
    function sync() {
      const vis = needVisiblePolling();
      const head = needHeadlessPolling();
      const want = vis || head;
      const fast = Boolean((vis && (local.visualizer || local.webglMesh)) || floatingPipBar.isOpen() || (typeof librarySocial?.isTheaterOpen === "function" && librarySocial.isTheaterOpen()));
      const desiredMs = !want ? 0 : (fast ? 45 : (vis ? 300 : 500));
      if (desiredMs !== currentPollMs) {
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        currentPollMs = desiredMs;
        if (desiredMs > 0) pollTimer = setInterval(pollSpectrum, desiredMs);
        else inFlight = false;
      }
      const wantRaf = Boolean(local.visualizer && state.connected && !coverEngine.isGamingPaused() && !document.hidden && isAudioActive());
      if (wantRaf) {
        if (!rafId) { lastFrameTs = 0; rafId = requestAnimationFrame(drawFrame); }
      } else {
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        if (ctx) { ctx.clearRect(0, 0, 480, 40); smooth.fill(0); peaks.fill(0); }
        if (canvas && (!local.visualizer || !state.connected || coverEngine.isGamingPaused())) canvas.style.display = "none";
      }
    }

    return { sync, refreshAccent };
  })();
