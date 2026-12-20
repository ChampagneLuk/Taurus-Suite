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
