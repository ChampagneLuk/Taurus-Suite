  // =========================================================================
  // STUDIO PRO MODULE (v4.1):
  // - Custom Inline Liquid Glass Modal (Copy/Paste Safe + Leak-Free AbortController)
  // - AutoEQ 8,850+ Online Search + 29 Built-In Presets + Dual ParametricEQ/GraphicEQ/REW Parser
  // - Per-Track/Album/Playlist DSP Auto-Profiles (with automatic unpinned restore)
  // - Blind ABX Lossless Comparator (Exact Binomial p-value + auto-verdict)
  // - Tap-to-Sync LRC Editor, HD Lyric Card Generator (1:1 & 9:16 PNG)
  // - Global Command Palette (Ctrl+K), Live Chord Detector, Tap Tempo
  // - Real-Time Webcam Head-Tracking Spatial Audio, Multi-Profile Switcher
  // =========================================================================
  const studioPro = (() => {
    let activeModal = null;
    let modalAC = null;

    function closeModal() {
      if (modalAC) { modalAC.abort(); modalAC = null; }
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

      ["click", "pointerdown", "mousedown", "keydown", "keyup", "keypress", "paste", "copy", "cut", "contextmenu"].forEach((ev) => {
        box.addEventListener(ev, (e) => {
          if (ev === "keydown" && e.key === "Escape") { e.preventDefault(); closeModal(); }
          e.stopPropagation();
        });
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

    // ---- AutoEQ & Room EQ Wizard (REW) Dual Parser (supports LSC/HSC slope tokens & >10 filter prioritization) ----
    function parseAutoEqOrRew(rawTxt) {
      const txt = String(rawTxt || "").replace(/^\uFEFF/, "").replace(/\u2212/g, "-").trim();
      if (!txt) return null;

      let preampDb = 0;
      const preM = txt.match(/Preamp\s*:\s*([-+]?\d+(?:\.\d+)?)\s*dB/i);
      if (preM) preampDb = Math.max(-15, Math.min(6, parseFloat(preM[1])));

      const parsedBands = [];
      const lineRe = /Filter\s*\d*\s*:\s*(ON|OFF)?\s*(PK|PEQ|LSC|LSQ|LS|HSC|HSQ|HS)(?:\s+\d+(?:\.\d+)?\s*dB)?\s+Fc\s+(\d+(?:\.\d+)?)\s*(?:Hz)?\s+Gain\s+([-+]?\d+(?:\.\d+)?)\s*(?:dB)?(?:\s+Q\s+(\d+(?:\.\d+)?))?/gi;
      let m;
      while ((m = lineRe.exec(txt)) !== null) {
        const isOn = !m[1] || m[1].toUpperCase() === "ON";
        const kind = m[2].toUpperCase();
        const type = kind.startsWith("LS") ? 1 : (kind.startsWith("HS") ? 2 : 0);
        const freqHz = parseFloat(m[3]);
        const gainDb = parseFloat(m[4]);
        const q = m[5] ? parseFloat(m[5]) : 0.71;
        if (Number.isFinite(freqHz) && freqHz >= 20 && freqHz <= 20000 && Number.isFinite(gainDb) && Number.isFinite(q) && q > 0) {
          parsedBands.push({
            enabled: isOn, type,
            freqHz: Math.max(20, Math.min(20000, Number(freqHz.toFixed(1)))),
            gainDb: Math.max(-18, Math.min(18, Number(gainDb.toFixed(2)))),
            q: Math.max(0.1, Math.min(18, Number(q.toFixed(3)))),
          });
        }
      }
      if (parsedBands.length > 0) {
        let peqBands = parsedBands;
        // If REW/AutoEQ supplies >10 filters, keep the 10 enabled filters with largest |gainDb| sorted by frequency.
        if (peqBands.length > 10) {
          peqBands = peqBands
            .filter((b) => b.enabled)
            .sort((a, b) => Math.abs(b.gainDb) - Math.abs(a.gainDb))
            .slice(0, 10)
            .sort((a, b) => a.freqHz - b.freqHz);
        }
        while (peqBands.length < 10) peqBands.push({ enabled: false, type: 0, freqHz: 1000, gainDb: 0, q: 1.414 });
        return { mode: "peq", peqPreampDb: preampDb, peqBands };
      }

      const clean = txt.replace(/^GraphicEQ\s*:\s*/i, "");
      const pts = [];
      for (const part of clean.split(/[;\r\n]+/)) {
        const gm = part.trim().match(/^([0-9]+(?:\.[0-9]+)?)\s+([-+]?[0-9]+(?:\.[0-9]+)?)/);
        if (gm) {
          const f = parseFloat(gm[1]), g = parseFloat(gm[2]);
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

    const AUTOEQ_INDEX_URL = "https://raw.githubusercontent.com/jaakkopasanen/AutoEq/master/results/INDEX.md";
    const AUTOEQ_RAW_BASE = "https://raw.githubusercontent.com/jaakkopasanen/AutoEq/master/results/";
    let autoEqWebIndex = null;
    let autoEqWebLoading = null;

    // Balanced-parenthesis Markdown link parser so both `(ANC%20Off)` in path AND `by Crinacle (GRAS)` parse cleanly!
    function parseAutoEqIndexMarkdown(mdText) {
      const out = [];
      for (const rawLine of String(mdText || "").split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line.startsWith("- [")) continue;
        const mid = line.indexOf("](./");
        if (mid < 4) continue;
        const name = line.slice(3, mid).trim();
        let depth = 1, i = mid + 4;
        while (i < line.length && depth > 0) {
          const ch = line[i];
          if (ch === "(") depth++;
          else if (ch === ")") depth--;
          if (depth > 0) i++;
        }
        if (depth !== 0) continue;
        const relPath = line.slice(mid + 4, i).trim();
        const rest = line.slice(i + 1).trim();
        const source = rest.startsWith("by ") ? rest.slice(3).trim() : "";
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
      if (state.slsk.available) {
        const res = await safeFetchJson(`${SLSK_API}/autoeq/search?q=${encodeURIComponent(q)}&limit=${limit}`);
        if (res.ok && res.data?.ok && Array.isArray(res.data.results)) {
          return { ok: true, source: "web", totalIndexed: res.data.totalIndexed || 0, results: res.data.results };
        }
      }
      const pool = await ensureDirectAutoEqIndex();
      if (pool.length > 0) {
        return { ok: true, source: "web", totalIndexed: pool.length, results: rankAutoEqList(pool, q, limit) };
      }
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
        const res = await safeFetchJson(`${SLSK_API}/autoeq/fetch`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ relPath: rel, name: entry.name }),
        });
        if (res.ok && res.data?.ok && res.data.rawText) rawText = res.data.rawText;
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

    // ---- Per-Track / Album / Playlist DSP Auto-Profiles (deep-cloned DSP keys + unpinned restore!) ----
    let prePinnedDsp = null;
    function savePerTrackDsp(scope = "track") {
      const tr = getCurrentTrack();
      if (!tr) return;
      const key = scope === "album" ? tr.albumUri : (scope === "playlist" ? tr.contextUri : tr.uri);
      if (!key) { Spicetify.showNotification?.(`No ${scope} URI available`, true); return; }
      const label = scope === "album" ? `Album: ${tr.album}` : (scope === "playlist" ? "Playlist Context" : `${tr.artist} - ${tr.title}`);
      local.perTrackDsp[key] = { label, config: cloneDspConfig(state.config) };
      saveLocalPrefs();
      Spicetify.showNotification?.(`Saved DSP for ${label}`);
      safeRenderPanel();
    }

    function applyPerTrackDspIfMatched(tr) {
      if (!tr || !local.perTrackDsp) return;
      const hit = local.perTrackDsp[tr.uri] || local.perTrackDsp[tr.albumUri] || local.perTrackDsp[tr.contextUri];
      if (hit && hit.config) {
        if (!prePinnedDsp) prePinnedDsp = cloneDspConfig(state.config);
        pushConfig(cloneDspConfig(hit.config), false);
        Spicetify.showNotification?.(`Auto-DSP loaded: ${hit.label}`);
      } else if (prePinnedDsp) {
        const restore = prePinnedDsp;
        prePinnedDsp = null;
        pushConfig(restore, false);
      }
    }

    // ---- Interactive Blind ABX Lossless Comparator (Exact Binomial p-value + Auto-Finish) ----
    const abx = {
      active: false, trials: 0, correct: 0, hiddenIsB: false, currentListen: "A", totalTarget: 10, lastSummary: "",
      binomP(hits, n) {
        if (n <= 0) return 1.0;
        let sum = 0;
        const comb = (nn, kk) => {
          let r = 1;
          for (let i = 1; i <= kk; i++) r = (r * (nn - i + 1)) / i;
          return r;
        };
        for (let k = hits; k <= n; k++) sum += comb(n, k) * Math.pow(0.5, n);
        return Math.min(1.0, Math.max(0.0, sum));
      },
      start() {
        if (!state.lossless.active) { Spicetify.showNotification?.("Attach a local FLAC first to run Blind ABX", true); return; }
        this.active = true; this.trials = 0; this.correct = 0; this.lastSummary = "";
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
        if (this.trials >= this.totalTarget) {
          const p = this.binomP(this.correct, this.trials);
          const verdict = p < 0.05 ? "Statistically significant!" : "Indistinguishable from chance";
          this.lastSummary = `Final: ${this.correct}/${this.trials} (p = ${p.toFixed(3)}) — ${verdict}`;
          this.active = false;
          losslessMgr.setAbxMode(0);
          Spicetify.showNotification?.(`ABX Complete: ${this.lastSummary}`);
          renderPanel();
          return;
        }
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

    // ---- Live Musical Chord & Camelot Key Tracker ----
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

    // ---- Tap Tempo ----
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

    // ---- Real-Time Webcam Head-Tracking Spatial Audio (Race-Safe & Power-Aware) ----
    const headTracker = (() => {
      let running = false, starting = false, stream = null, vid = null, cv = null, cx = null, timer = null;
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
        if (running || starting) return;
        if (!navigator.mediaDevices?.getUserMedia) {
          Spicetify.showNotification?.("Webcam API unavailable — use manual Head-Track Yaw slider", true);
          return;
        }
        starting = true;
        let acquired = null;
        try {
          acquired = await navigator.mediaDevices.getUserMedia({ video: { width: 160, height: 120, facingMode: "user" }, audio: false });
          if (!starting) { acquired.getTracks().forEach((t) => t.stop()); return; }
          stream = acquired;
          vid = document.createElement("video"); vid.muted = true; vid.playsInline = true; vid.srcObject = stream;
          await vid.play();
          cv = document.createElement("canvas"); cv.width = 48; cv.height = 36;
          cx = cv.getContext("2d", { willReadFrequently: true });
          running = true; calibrated = false;
          pushConfig({ headTrackEnabled: true });
          timer = setInterval(() => {
            if (!running || !vid || vid.readyState < 2 || document.hidden || !window.Spicetify?.Player?.isPlaying?.()) return;
            cx.drawImage(vid, 0, 0, 48, 36);
            const d = cx.getImageData(0, 0, 48, 36).data;
            let sx = 0, sy = 0, sw = 0;
            for (let y = 2; y < 34; y++) {
              for (let x = 4; x < 44; x++) {
                const i = (y * 48 + x) * 4;
                const r = d[i], g = d[i + 1], b = d[i + 2];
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
          }, 80);
          Spicetify.showNotification?.("Webcam Head-Tracking Active (look center to calibrate)");
          safeRenderPanel();
        } catch {
          if (acquired) acquired.getTracks().forEach((t) => t.stop());
          stream = null; vid = null;
          Spicetify.showNotification?.("Webcam denied or missing — use manual Head-Track slider", true);
        } finally {
          starting = false;
        }
      }

      function recenter() { calibrated = false; pushPose(0, 0); Spicetify.showNotification?.("Head-Tracking centered"); }

      function stop(pushOff = true) {
        starting = false;
        running = false;
        if (timer) { clearInterval(timer); timer = null; }
        if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
        if (vid) { try { vid.pause(); vid.srcObject = null; } catch {} vid = null; }
        cv = null; cx = null;
        pushPose(0, 0);
        if (pushOff) pushConfig({ headTrackEnabled: false });
        safeRenderPanel();
      }

      return { start, stop, recenter, pushPose, isRunning: () => running, getYaw: () => Math.round(curYaw) };
    })();

    // ---- Tap-to-Sync LRC Timestamp Editor (Leak-Free AbortController + Carry-Safe Timestamp) ----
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
          modalAC = new AbortController();
          const stamped = [];
          let idx = 0;
          const wrap = document.createElement("div");
          wrap.className = "ts-modal";
          wrap.style.cssText = "position:fixed;inset:0;z-index:9999999;display:flex;align-items:center;justify-content:center;background:rgba(4,6,12,0.78);backdrop-filter:blur(10px);";
          wrap.addEventListener("pointerdown", (e) => { if (e.target === wrap) closeModal(); });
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
            box.querySelector("#ts-sync-cancel").onclick = closeModal;
            const tapFn = () => {
              if (idx >= rows.length) return;
              const totalCs = Math.max(0, Math.round((Spicetify.Player?.getProgress?.() || 0) / 10));
              const mm = String(Math.floor(totalCs / 6000)).padStart(2, "0");
              const ss = ((totalCs % 6000) / 100).toFixed(2).padStart(5, "0");
              stamped.push(`[${mm}:${ss}] ${rows[idx]}`);
              idx++;
              renderStep();
            };
            const tapBtn = box.querySelector("#ts-sync-tap");
            if (tapBtn) tapBtn.onclick = tapFn;
            const saveBtn = box.querySelector("#ts-sync-save");
            if (saveBtn) saveBtn.onclick = () => {
              lyricsEngine.setCustomLrc(tr.uri, stamped.join("\n"));
              Spicetify.showNotification?.(`Saved ${stamped.length} custom synced lyric lines!`);
              closeModal();
            };
          };
          window.addEventListener("keydown", (e) => {
            if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeModal(); return; }
            if (e.code === "Space" && idx < rows.length) {
              e.preventDefault(); e.stopPropagation();
              box.querySelector("#ts-sync-tap")?.click();
            }
          }, { capture: true, signal: modalAC.signal });
          renderStep();
          wrap.appendChild(box); document.body.appendChild(wrap); activeModal = wrap;
        },
      });
    }

    // ---- HD Lyric Card Generator (1:1 & 9:16 PNG Canvas with Footer Clamping) ----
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
          cx.fillStyle = "rgba(18,20,30,0.58)";
          cx.beginPath(); cx.roundRect(pad - 24, cardTop - 24, W - (pad - 24) * 2, H - cardTop * 2 + 48, 36); cx.fill();
          cx.strokeStyle = "rgba(255,255,255,0.16)"; cx.lineWidth = 2; cx.stroke();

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

          cx.fillStyle = "#ffffff"; cx.font = "800 50px -apple-system,Segoe UI,sans-serif";
          let y = cardTop + 260;
          const maxY = H - cardTop - 76;
          for (const ln of cardLines) {
            if (y > maxY) break;
            const words = ln.split(" ");
            let row = "";
            for (const w of words) {
              const test = row ? row + " " + w : w;
              if (cx.measureText(test).width > W - pad * 2 - 40) {
                if (y <= maxY) cx.fillText(row, pad + 18, y);
                y += 64; row = w;
                if (y > maxY) break;
              } else row = test;
            }
            if (row && y <= maxY) { cx.fillText(row, pad + 18, y); y += 78; }
          }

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

    // ---- Instant Multi-Profile Switcher ----
    function applyUserProfileMode(mode) {
      local.userProfileMode = mode;
      if (mode === "audiophile") {
        local.perfMode = false; local.themePreset = "taurusGlass"; local.visualizer = true; local.vizMode = "bars";
        local.ambientEnabled = false;
        pushConfig({ ...BASE_DSP_RESET, masterEnabled: true, smartGainEnabled: false, gamingModeEnabled: false, exclusiveMode: true });
      } else if (mode === "gaming") {
        local.perfMode = true; local.themePreset = "amoled"; local.visualizer = false; local.webglMesh = false;
        local.animatedArtwork = false; local.animatedWallpaper = false; local.ambientEnabled = false;
        pushConfig({ ...BASE_DSP_RESET, masterEnabled: true, gamingModeEnabled: true, duckEnabled: true, ramTrimmerEnabled: true });
      } else if (mode === "work") {
        local.perfMode = false; local.themePreset = "appleDark"; local.zenMode = true; local.ambientEnabled = true;
        local.ambientMaster = 0.42; local.ambientLevels.rain = 0.6; local.ambientLevels.brown = 0.35;
        pushConfig({ ...BASE_DSP_RESET, masterEnabled: true, binauralEnabled: true, binauralBeatHz: 14, binauralLevel: 20, gamingModeEnabled: false });
      } else if (mode === "party") {
        local.perfMode = false; local.themePreset = "taurusGlass"; local.visualizer = true; local.vizMode = "mirror";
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

    // ---- Global Command Palette (Ctrl+K toggle + zero-thrash hover selection) ----
    const commandPalette = (() => {
      let el = null;
      function close() { if (el) { el.remove(); el = null; } }
      function getCommands() {
        const cmds = [
          { name: "Toggle Taurus Panel", k: "UI", fn: () => setOpen(!isOpen) },
          { name: "Toggle Spotify Performance Mode (Low RAM/GPU)", k: "Perf", fn: () => { local.perfMode = !local.perfMode; saveLocalPrefs(); applyUiTweaks(); coverEngine.syncVisuals(); visualizer.sync(); renderPanel(); } },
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
          { name: "Toggle UI Themes (TaurusGlass & Presets)", k: "UI", fn: () => { local.uiThemesEnabled = !(local.uiThemesEnabled !== false); saveLocalPrefs(); applyUiTweaks(); coverEngine.syncVisuals(); visualizer.sync(); renderPanel(); } },
          { name: "Toggle Harmonic Queue Sort (Camelot + BPM)", k: "DJ", fn: () => librarySocial.setHarmonicQueueSortEnabled(!local.harmonicQueueSortEnabled) },
          { name: "Toggle True Shuffle (Fisher-Yates)", k: "DJ", fn: () => djTools.setTrueShuffleEnabled(!local.trueShuffleEnabled) },
          { name: "Clear Manual Queue (Restore Playlist Order)", k: "DJ", fn: () => clearTaurusQueue("Manual queue cleared — restored normal playlist order", true) },
          { name: "Re-Sort Queue Harmonically Now", k: "DJ", fn: () => librarySocial.sortQueueHarmonically() },
          { name: "Reshuffle Queue Now (True Shuffle)", k: "DJ", fn: () => djTools.trueShuffleQueue() },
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
        let sel = 0, filtered = cmds, rowEls = [];
        const updateSelection = () => {
          for (let i = 0; i < rowEls.length; i++) {
            rowEls[i].style.background = i === sel ? "rgba(30,215,96,0.22)" : "transparent";
          }
        };
        const draw = () => {
          const q = inp.value.trim().toLowerCase();
          filtered = cmds.filter((c) => !q || c.name.toLowerCase().includes(q) || c.k.toLowerCase().includes(q)).slice(0, 14);
          if (sel >= filtered.length) sel = 0;
          list.innerHTML = "";
          rowEls = filtered.map((c, i) => {
            const row = document.createElement("div");
            row.style.cssText = `display:flex;justify-content:space-between;align-items:center;padding:9px 12px;border-radius:10px;cursor:pointer;font-size:13px;background:${i === sel ? "rgba(30,215,96,0.22)" : "transparent"};`;
            row.innerHTML = `<span>${escHtml(c.name)}</span><span style="font-size:10.5px;opacity:0.6;font-family:monospace">${escHtml(c.k)}</span>`;
            row.onmouseenter = () => { sel = i; updateSelection(); };
            row.onclick = () => { close(); c.fn(); };
            list.appendChild(row);
            return row;
          });
        };
        inp.oninput = () => { sel = 0; draw(); };
        inp.onkeydown = (e) => {
          if (e.key === "Escape" || ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k")) {
            e.preventDefault(); close();
          } else if (e.key === "ArrowDown") { e.preventDefault(); sel = (sel + 1) % Math.max(1, filtered.length); updateSelection(); }
          else if (e.key === "ArrowUp") { e.preventDefault(); sel = (sel - 1 + Math.max(1, filtered.length)) % Math.max(1, filtered.length); updateSelection(); }
          else if (e.key === "Enter" && filtered[sel]) { e.preventDefault(); const fn = filtered[sel].fn; close(); fn(); }
        };
        box.append(inp, list); el.appendChild(box); document.body.appendChild(el);
        draw(); setTimeout(() => inp.focus(), 20);
      }
      return { open, close, isOpen: () => Boolean(el) };
    })();

    return {
      openInputModal, closeModal, isModalOpen: () => Boolean(activeModal),
      parseAutoEqOrRew, AUTOEQ_DB, applyAutoEqProfile, openAutoEqPasteModal,
      searchAutoEqWeb, fetchAndApplyAutoEqWeb, parseAutoEqIndexMarkdown,
      savePerTrackDsp, applyPerTrackDspIfMatched, abx, detectLiveChord, tapTempo, headTracker,
      openTapToSyncEditor, generateLyricCard, applyUserProfileMode, commandPalette,
    };
  })();
