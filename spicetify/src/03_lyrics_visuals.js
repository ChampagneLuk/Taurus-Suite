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
