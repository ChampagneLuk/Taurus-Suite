  // =========================================================================
  // 8-TAB LIQUID GLASS CONTROL PANEL UI (ALL 50 FEATURES, STANDALONE + FULL)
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
    if (c.vocalEnabled) out.push(c.vocalLevel < 50 ? "Karaoke" : "Vocal");
    if (c.pitchEnabled) out.push("Pitch");
    if (c.spatialEnabled) out.push("Spatial");
    if (c.crossfeedEnabled) out.push("BS2B");
    if (c.bassEnabled || c.subBassEnabled) out.push("Bass");
    if (c.eqEnabled) out.push("EQ");
    if (c.lofiEnabled) out.push("Lo-Fi");
    if (c.pan8DEnabled) out.push("8D");
    if (c.convolverEnabled && c.convolverFile) out.push("HRIR");
    if (local.ambientEnabled) out.push("Ambient");
    if (c.webJamEnabled) out.push("Jam");
    return out;
  }

  function syncButton() {
    if (!playbarBtn) return;
    const active = activeFeatureNames();
    playbarBtn.active = Boolean(state.lossless.active || (state.connected && state.config.masterEnabled && active.length > 0) || local.ambientEnabled);
    playbarBtn.label = state.connected
      ? `Taurus Audio Suite v3 (${active.length ? active.join(" · ") : "Off"})`
      : "Taurus Suite v3 (Modo Spicetify Standalone)";
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent = `
      #${PANEL_ID} {
        position:fixed; right:18px; bottom:92px; width:472px; max-height:80vh;
        display:none; flex-direction:column; overflow:hidden;
        border-radius:20px; color:#f5f5f7; z-index:999999; user-select:none;
        font-family:var(--encore-body-font-stack,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);
        background:linear-gradient(155deg,rgba(26,28,36,0.92),rgba(12,13,18,0.96));
        backdrop-filter:blur(18px) saturate(160%); -webkit-backdrop-filter:blur(18px) saturate(160%);
        border:1px solid rgba(255,255,255,0.14);
        box-shadow:0 24px 64px rgba(0,0,0,0.65), inset 0 1px 0 rgba(255,255,255,0.14);
      }
      #${PANEL_ID}.open { display:flex; animation:tsFade 130ms ease-out; }
      @keyframes tsFade { from { opacity:0; transform:translateY(8px) scale(0.985);} to { opacity:1; transform:none; } }
      .ts-head { display:flex; align-items:center; justify-content:space-between; padding:13px 16px 9px; gap:8px; }
      .ts-title-row { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
      .ts-title { font-size:15px; font-weight:750; color:#fff; }
      .ts-badge-ll { font-size:9.5px; font-weight:800; letter-spacing:0.05em; padding:2px 6px; border-radius:6px; background:linear-gradient(135deg,#1ed760,#0ea5e9); color:#04120a; }
      .ts-badge-rec { font-size:9.5px; font-weight:800; padding:2px 6px; border-radius:6px; background:#ef4444; color:#fff; }
      .ts-sub { display:flex; align-items:center; gap:6px; font-size:11px; color:rgba(255,255,255,0.62); margin-top:2px; }
      .ts-dot { width:7px; height:7px; border-radius:50%; background:#f59e0b; flex-shrink:0; }
      .ts-dot.live { background:var(--spice-button,#1ed760); box-shadow:0 0 8px rgba(30,215,96,0.75); }
      .ts-tabs { display:grid; grid-template-columns:repeat(4,1fr); gap:4px; padding:0 12px 10px; border-bottom:1px solid rgba(255,255,255,0.09); }
      .ts-tab { padding:5px 4px; border-radius:9px; border:1px solid transparent; background:rgba(255,255,255,0.03); color:rgba(255,255,255,0.64); font-size:11px; font-weight:650; cursor:pointer; transition:all 110ms; }
      .ts-tab:hover { background:rgba(255,255,255,0.09); color:#fff; }
      .ts-tab.active { background:rgba(255,255,255,0.16); border-color:rgba(255,255,255,0.18); color:#fff; }
      .ts-body { padding:12px 15px 14px; overflow-y:auto; display:flex; flex-direction:column; gap:9px; }
      .ts-body::-webkit-scrollbar { width:5px; }
      .ts-body::-webkit-scrollbar-thumb { background:rgba(255,255,255,0.18); border-radius:99px; }
      .ts-card { background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.08); border-radius:13px; padding:10px 12px; display:flex; flex-direction:column; gap:7px; }
      .ts-row { display:flex; align-items:center; justify-content:space-between; gap:8px; }
      .ts-wrap { display:flex; flex-wrap:wrap; gap:5px; }
      .ts-label { font-size:12.5px; font-weight:650; color:#fff; }
      .ts-hint { font-size:11px; color:rgba(255,255,255,0.56); line-height:1.3; }
      .ts-sw { position:relative; width:40px; height:22px; border-radius:999px; background:rgba(255,255,255,0.16); border:1px solid rgba(255,255,255,0.12); cursor:pointer; padding:0; flex-shrink:0; transition:background 140ms; }
      .ts-sw.on { background:var(--spice-button,#1ed760); border-color:transparent; }
      .ts-sw::after { content:""; position:absolute; top:2px; left:2px; width:16px; height:16px; border-radius:50%; background:#fff; transition:transform 140ms; box-shadow:0 1px 4px rgba(0,0,0,0.4); }
      .ts-sw.on::after { transform:translateX(18px); }
      .ts-grid3 { display:grid; grid-template-columns:repeat(3,1fr); gap:5px; }
      .ts-grid4 { display:grid; grid-template-columns:repeat(4,1fr); gap:5px; }
      .ts-pill { background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.08); border-radius:9px; padding:5px 7px; text-align:left; cursor:pointer; color:rgba(255,255,255,0.88); font-size:11px; font-weight:600; transition:all 110ms; }
      .ts-pill:hover { background:rgba(255,255,255,0.13); }
      .ts-pill.sel { background:rgba(30,215,96,0.2); border-color:var(--spice-button,#1ed760); color:#fff; }
      .ts-pill small { display:block; font-size:9.5px; color:rgba(255,255,255,0.52); font-weight:500; }
      .ts-sl { display:flex; flex-direction:column; gap:3px; }
      .ts-sl-top { display:flex; justify-content:space-between; font-size:11.5px; color:rgba(255,255,255,0.84); }
      .ts-sl-top span:last-child { color:rgba(255,255,255,0.58); font-variant-numeric:tabular-nums; }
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
      .ts-sel-input { width:100%; padding:6px 9px; border-radius:8px; background:rgba(0,0,0,0.4); border:1px solid rgba(255,255,255,0.14); color:#fff; font-size:12px; outline:none; }
      .ts-url { font-family:monospace; font-size:11.5px; padding:6px 9px; border-radius:8px; background:rgba(30,215,96,0.13); border:1px solid rgba(30,215,96,0.36); color:#d8ffe5; word-break:break-all; cursor:pointer; }
      .ts-prog { width:100%; height:6px; border-radius:99px; background:rgba(255,255,255,0.12); overflow:hidden; }
      .ts-prog-bar { height:100%; background:linear-gradient(90deg,#1ed760,#38bdf8); transition:width 200ms; }
      .ts-ll-item { display:flex; align-items:center; justify-content:space-between; gap:6px; padding:6px 8px; border-radius:9px; background:rgba(255,255,255,0.045); border:1px solid rgba(255,255,255,0.07); }
      .ts-ll-item.active { border-color:var(--spice-button,#1ed760); background:rgba(30,215,96,0.12); }
      .ts-ll-name { font-size:11.5px; font-weight:600; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:240px; }
      .ts-ll-meta { font-size:10px; color:rgba(255,255,255,0.52); }
      .ts-foot { display:flex; align-items:center; justify-content:space-between; padding:8px 15px 11px; border-top:1px solid rgba(255,255,255,0.09); font-size:10.5px; color:rgba(255,255,255,0.52); }
      .ts-banner { padding:8px 10px; border-radius:10px; background:rgba(245,158,11,0.14); border:1px solid rgba(245,158,11,0.38); font-size:11px; color:#fde68a; line-height:1.35; }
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
    row.innerHTML = `<div style="min-width:0;flex:1"><div class="ts-label">${title}</div>${hint ? `<div class="ts-hint">${hint}</div>` : ""}</div>`;
    row.appendChild(makeToggle(isOn, onChange));
    return row;
  }

  function parseAutoEqText(txt) {
    const clean = txt.replace(/^GraphicEQ:\s*/i, "");
    const pts = [];
    for (const part of clean.split(";")) {
      const m = part.trim().match(/^([0-9.]+)\s+([-+]?[0-9.]+)/);
      if (m) pts.push({ f: parseFloat(m[1]), g: parseFloat(m[2]) });
    }
    if (pts.length < 2) return null;
    pts.sort((a, b) => a.f - b.f);
    return EQ_FREQS.map((freq) => {
      if (freq <= pts[0].f) return Math.max(-12, Math.min(12, pts[0].g));
      if (freq >= pts[pts.length - 1].f) return Math.max(-12, Math.min(12, pts[pts.length - 1].g));
      for (let i = 0; i < pts.length - 1; i++) {
        if (freq >= pts[i].f && freq <= pts[i + 1].f) {
          const t = (Math.log(freq) - Math.log(pts[i].f)) / Math.max(1e-6, Math.log(pts[i + 1].f) - Math.log(pts[i].f));
          return Math.max(-12, Math.min(12, Number((pts[i].g + t * (pts[i + 1].g - pts[i].g)).toFixed(1))));
        }
      }
      return 0;
    });
  }

  function buildPanel() {
    if (panelEl) return panelEl;
    panelEl = document.createElement("div");
    panelEl.id = PANEL_ID;
    panelEl.addEventListener("click", (e) => e.stopPropagation());
    document.body.appendChild(panelEl);
    document.addEventListener("click", () => { if (isOpen) setOpen(false); });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (fullscreenView.isOpen()) fullscreenView.setOpen(false);
        else if (isOpen) setOpen(false);
      } else if (e.shiftKey && e.key.toLowerCase() === "f" && !/^(INPUT|TEXTAREA)$/i.test(document.activeElement?.tagName || "")) {
        fullscreenView.setOpen(!fullscreenView.isOpen());
      }
    });
    return panelEl;
  }

  let creditsPreview = "";
  let historyQuery = "";

  function renderPanel() {
    buildPanel();
    const c = state.config;
    const t = state.telemetry;
    const ll = state.lossless;
    const sys = state.system;
    panelEl.innerHTML = "";

    // Header
    const head = document.createElement("div"); head.className = "ts-head";
    const hLeft = document.createElement("div");
    const statusLabel = !state.connected
      ? "Modo Spicetify Standalone (instala version.dll para DSP/Lossless)"
      : t.hookInstalled && t.framesProcessed > 0
        ? `WASAPI · ${(t.sampleRate / 1000).toFixed(t.sampleRate % 1000 ? 1 : 0)} kHz · ${t.lastProcessUs} µs${sys.duckingActive ? " · DUCK" : ""}`
        : "WASAPI v3.0 listo (solo Spotify.exe)";
    const llBadge = ll.active ? `<span class="ts-badge-ll">LOSSLESS ${ll.fileBitDepth || 16}b/${Math.round((ll.fileSampleRate || 44100) / 1000)}k</span>` : "";
    const recBadge = sys.recording ? `<span class="ts-badge-rec">REC ${Math.round(sys.recordSec)}s</span>` : "";
    hLeft.innerHTML = `<div class="ts-title-row"><span class="ts-title">Taurus Suite v3</span>${llBadge}${recBadge}</div><div class="ts-sub"><span class="ts-dot ${state.connected && t.hookInstalled ? "live" : ""}"></span><span>${statusLabel}</span></div>`;
    head.append(hLeft, makeToggle(c.masterEnabled, (v) => pushConfig({ masterEnabled: v })));
    panelEl.appendChild(head);

    // 8 Tabs (2 neat rows of 4)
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
        activeTab = id;
        visualizer.sync();
        if (id === "lossless" || id === "system") Promise.all([losslessMgr.refreshFiles(), losslessMgr.fetchSlsk()]).then(() => safeRenderPanel());
        renderPanel();
      });
      tabs.appendChild(tb);
    }
    panelEl.appendChild(tabs);

    const body = document.createElement("div"); body.className = "ts-body";
    if (!state.connected && ["reverb", "spatial", "lossless"].includes(activeTab)) {
      const bn = document.createElement("div"); bn.className = "ts-banner";
      bn.textContent = "Motor nativo WASAPI (version.dll) no detectado. Todas las funciones de DJ, Lyrics, Stats, Temas, Playlists y Ambient WebAudio funcionan aquí; para DSP en tiempo real y Lossless FLAC ejecuta install.ps1 del repositorio en Windows.";
      body.appendChild(bn);
    }

    if (activeTab === "reverb") {
      // #26 Snapshots A/B
      const cSnap = document.createElement("div"); cSnap.className = "ts-card";
      const sr = document.createElement("div"); sr.className = "ts-row";
      sr.innerHTML = `<span class="ts-label">Perfiles DSP instantáneos (A/B)</span>`;
      const bSaveS = document.createElement("button"); bSaveS.className = "ts-btn"; bSaveS.textContent = "+ Guardar actual";
      bSaveS.addEventListener("click", () => {
        const nm = window.prompt("Nombre para este perfil DSP:");
        if (!nm) return;
        local.customSnapshots[nm.trim()] = { ...state.config };
        saveLocalPrefs(); renderPanel();
      });
      sr.appendChild(bSaveS); cSnap.appendChild(sr);
      const sWrap = document.createElement("div"); sWrap.className = "ts-wrap";
      for (const nm of Object.keys(getAllSnapshots())) {
        const b = document.createElement("button"); b.className = "ts-btn"; b.textContent = nm;
        b.addEventListener("click", () => applySnapshotByName(nm));
        sWrap.appendChild(b);
      }
      cSnap.appendChild(sWrap); body.appendChild(cSnap);

      // FDN Reverb (9 Taurus presets)
      const cRev = document.createElement("div"); cRev.className = "ts-card";
      cRev.appendChild(makeOptRow("FDN Reverb (9 Presets Taurus)", "", c.reverbEnabled, (v) => pushConfig({ reverbEnabled: v })));
      const grid = document.createElement("div"); grid.className = "ts-grid3";
      for (const p of state.presets) {
        const b = document.createElement("button");
        b.className = "ts-pill" + (c.reverbPreset === p.index ? " sel" : "");
        b.innerHTML = `${p.name}<small>${p.mix}% · ${p.decay}s</small>`;
        b.addEventListener("click", () => pushConfig({ reverbPreset: p.index, reverbEnabled: true }));
        grid.appendChild(b);
      }
      cRev.append(grid,
        makeSlider("Amount", Math.round(c.reverbAmount), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ reverbAmount: v })),
        makeSlider("Decay", Number(c.reverbDecayScale).toFixed(2), 0.3, 2.5, 0.05, (v) => `${Number(v).toFixed(2)}x`, (v) => pushConfig({ reverbDecayScale: v })),
        makeSlider("Damping", Math.round(c.reverbDamping), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ reverbDamping: v })),
        makeSlider("Width", Math.round(c.reverbWidth), 0, 150, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ reverbWidth: v }))
      );
      body.appendChild(cRev);

      // #1 Karaoke / Vocal Remover & Isolator
      const cVoc = document.createElement("div"); cVoc.className = "ts-card";
      cVoc.appendChild(makeOptRow("Karaoke / Control de Voz (Sing)", "0% = Karaoke · 100% = Normal · 200% = A Capella", c.vocalEnabled, (v) => pushConfig({ vocalEnabled: v })));
      cVoc.appendChild(makeSlider("Nivel Vocal", Math.round(c.vocalLevel), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ vocalLevel: v, vocalEnabled: true })));
      body.appendChild(cVoc);

      // #2 Pitch Shift (432 Hz, ±12 st) + Varispeed FLAC
      const cPit = document.createElement("div"); cPit.className = "ts-card";
      cPit.appendChild(makeOptRow("Pitch Shift & Varispeed (432 Hz / Slowed / Nightcore)", "Pitch en tiempo real + velocidad analógica en FLAC", c.pitchEnabled, (v) => pushConfig({ pitchEnabled: v })));
      const pBtns = document.createElement("div"); pBtns.className = "ts-grid4";
      [["440 Hz", 0, 1.0], ["432 Hz", -0.32, 1.0], ["Slowed", -2.0, 0.85], ["Nightcore", 3.0, 1.22]].forEach(([lbl, st, sp]) => {
        const b = document.createElement("button"); b.className = "ts-pill"; b.textContent = lbl;
        b.addEventListener("click", () => pushConfig({ pitchEnabled: st !== 0, pitchSemitones: st, losslessSpeed: sp }));
        pBtns.appendChild(b);
      });
      cPit.append(pBtns,
        makeSlider("Afinación (Semitonos)", Number(c.pitchSemitones).toFixed(2), -12, 12, 0.05, (v) => `${v >= 0 ? "+" : ""}${Number(v).toFixed(2)} st`, (v) => pushConfig({ pitchSemitones: v, pitchEnabled: Math.abs(v) > 0.01 })),
        makeSlider("Velocidad Varispeed (FLAC)", Number(c.losslessSpeed).toFixed(2), 0.5, 2.0, 0.02, (v) => `${Number(v).toFixed(2)}x`, (v) => pushConfig({ losslessSpeed: v }))
      );
      body.appendChild(cPit);

      // #12 Vinyl / Analog Tape Lo-Fi + #4 Manual DJ Filter
      const cLofi = document.createElement("div"); cLofi.className = "ts-card";
      cLofi.appendChild(makeOptRow("Vinilo / Cinta Lo-Fi (Analog FX)", "Wow & flutter + calidez de cinta + crepitación", c.lofiEnabled, (v) => pushConfig({ lofiEnabled: v })));
      cLofi.append(
        makeSlider("Wow & Flutter", Math.round(c.lofiWowFlutter), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ lofiWowFlutter: v })),
        makeSlider("Crepitación Vinilo", Math.round(c.lofiCrackle), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ lofiCrackle: v })),
        makeSlider("Calidez Cinta", Math.round(c.lofiWarmth), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ lofiWarmth: v })),
        makeSlider("Filtro DJ (LPF <-> HPF)", Number(c.djFilter).toFixed(2), -1, 1, 0.02, (v) => (Math.abs(v) < 0.03 ? "Off" : v < 0 ? `LPF ${Math.round(-v * 100)}%` : `HPF ${Math.round(v * 100)}%`), (v) => pushConfig({ djFilter: v }))
      );
      body.appendChild(cLofi);

    } else if (activeTab === "spatial") {
      // Spatial + Wide + BS2B + 8D + Tube
      const cSp = document.createElement("div"); cSp.className = "ts-card";
      cSp.append(
        makeOptRow("Spatial Audio", "Bajos centrados <180Hz + fase all-pass + foco vocal", c.spatialEnabled, (v) => pushConfig({ spatialEnabled: v })),
        makeSlider("Width", Math.round(c.spatialWidth), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ spatialWidth: v })),
        makeSlider("Depth", Math.round(c.spatialDepth), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ spatialDepth: v })),
        makeSlider("Vocal Focus", Math.round(c.spatialVocalFocus), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ spatialVocalFocus: v })),
        makeOptRow("BS2B Crossfeed (Audífonos)", "", c.crossfeedEnabled, (v) => pushConfig({ crossfeedEnabled: v }))
      );
      const cg = document.createElement("div"); cg.className = "ts-grid3";
      ["Jan Meier", "Chu Moy", "Default"].forEach((nm, idx) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (c.crossfeedPreset === idx ? " sel" : ""); b.textContent = nm;
        b.addEventListener("click", () => pushConfig({ crossfeedPreset: idx, crossfeedEnabled: true }));
        cg.appendChild(b);
      });
      cSp.append(cg,
        makeOptRow("Stereo Widener (>150 Hz)", "", c.wideEnabled, (v) => pushConfig({ wideEnabled: v })),
        makeSlider("Wide Level", Math.round(c.wideLevel), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ wideLevel: v })),
        makeOptRow("8D Audio", "", c.pan8DEnabled, (v) => pushConfig({ pan8DEnabled: v })),
        makeSlider("Velocidad 8D", Number(c.pan8DSpeedHz).toFixed(2), 0.05, 1.5, 0.05, (v) => `${Number(v).toFixed(2)} Hz`, (v) => pushConfig({ pan8DSpeedHz: v }))
      );
      body.appendChild(cSp);

      // Bass + #21 Sub-Bass + #11 Exciter + #20 De-Esser & Subsonic + Tube
      const cEnh = document.createElement("div"); cEnh.className = "ts-card";
      cEnh.append(
        makeOptRow("Dynamic Bass Boost", "Low-shelf 100 Hz sin saturación", c.bassEnabled, (v) => pushConfig({ bassEnabled: v })),
        makeSlider("Bass Gain", Number(c.bassGainDb).toFixed(1), 0, 12, 0.5, (v) => `+${Number(v).toFixed(1)} dB`, (v) => pushConfig({ bassGainDb: v })),
        makeOptRow("Sub-Bass Synthesizer (MaxxBass)", "Genera sub-armónicos 35–70 Hz", c.subBassEnabled, (v) => pushConfig({ subBassEnabled: v })),
        makeSlider("Sub-Bass", Math.round(c.subBassLevel), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ subBassLevel: v })),
        makeOptRow("Aural Exciter (Restaurador Agudos)", "Armónicos >6 kHz para Ogg/MP3", c.exciterEnabled, (v) => pushConfig({ exciterEnabled: v })),
        makeSlider("Exciter Drive", Math.round(c.exciterDrive), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ exciterDrive: v })),
        makeOptRow("De-Esser Vocal (5–8 kHz)", "Suaviza sibilancias chillonas", c.deesserEnabled, (v) => pushConfig({ deesserEnabled: v })),
        makeSlider("De-Esser", Math.round(c.deesserAmount), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ deesserAmount: v })),
        makeSlider("Filtro Sub-sónico HPF", Math.round(c.subsonicHz), 0, 80, 5, (v) => (v < 15 ? "Off" : `${Math.round(v)} Hz`), (v) => pushConfig({ subsonicHz: v < 15 ? 0 : v })),
        makeOptRow("Tube Warmth (Válvulas)", "", c.tubeEnabled, (v) => pushConfig({ tubeEnabled: v })),
        makeSlider("Tube Drive", Number(c.tubeDriveDb).toFixed(1), 0, 12, 0.5, (v) => `${Number(v).toFixed(1)} dB`, (v) => pushConfig({ tubeDriveDb: v }))
      );
      body.appendChild(cEnh);

      // 15-Band EQ + AutoEq
      const cEq = document.createElement("div"); cEq.className = "ts-card";
      cEq.appendChild(makeOptRow("Ecualizador 15 Bandas + AutoEq", "", c.eqEnabled, (v) => pushConfig({ eqEnabled: v })));
      const pGrid = document.createElement("div"); pGrid.className = "ts-grid3";
      for (const [name, arr] of Object.entries(EQ_PRESETS)) {
        const b = document.createElement("button"); b.className = "ts-pill"; b.textContent = name;
        b.addEventListener("click", () => pushConfig({ eqEnabled: name !== "Flat", eqGains: [...arr] }));
        pGrid.appendChild(b);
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
        sl.addEventListener("input", () => { gains[i] = Number(sl.value); pushConfig({ eqEnabled: true, eqGains: [...gains] }); });
        const lb = document.createElement("span"); lb.textContent = EQ_LABELS[i];
        col.append(sl, lb); rack.appendChild(col);
      }
      const bAuto = document.createElement("button"); bAuto.className = "ts-btn"; bAuto.textContent = "Importar curva AutoEq (GraphicEQ: ...)";
      bAuto.addEventListener("click", () => {
        const pasted = window.prompt("Pega texto AutoEq (GraphicEQ: 20 -1.2; 40 0.5; ...):");
        if (!pasted) return;
        const mapped = parseAutoEqText(pasted);
        if (mapped) { pushConfig({ eqEnabled: true, eqGains: mapped }); Spicetify.showNotification?.("AutoEq aplicado"); }
        else Spicetify.showNotification?.("Formato no reconocido", true);
      });
      cEq.append(rack, bAuto); body.appendChild(cEq);

      // #23 7-Room Convolver + #3 Night + #22 Multiband + #19 Channel Tools + #25 Smart ReplayGain
      const cMast = document.createElement("div"); cMast.className = "ts-card";
      cMast.appendChild(makeOptRow("Convolver HRIR / Salas Reales (7 incluidos)", "%APPDATA%\\TaurusReverb\\ir", c.convolverEnabled, (v) => pushConfig({ convolverEnabled: v, convolverFile: c.convolverFile || state.irFiles[0] || "" })));
      const sel = document.createElement("select"); sel.className = "ts-sel-input";
      const o0 = document.createElement("option"); o0.value = ""; o0.textContent = "-- Selecciona sala / HRIR --"; sel.appendChild(o0);
      for (const fn of state.irFiles) {
        const o = document.createElement("option"); o.value = fn; o.textContent = fn;
        if (fn === c.convolverFile) o.selected = true; sel.appendChild(o);
      }
      sel.addEventListener("change", () => pushConfig({ convolverFile: sel.value, convolverEnabled: Boolean(sel.value) }));
      cMast.append(sel,
        makeSlider("Mezcla Convolver", Math.round(c.convolverMix), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ convolverMix: v })),
        makeOptRow("Compresor Nocturno (Late Night)", "Sube pasajes bajos y controla picos de noche", c.nightModeEnabled, (v) => pushConfig({ nightModeEnabled: v })),
        makeSlider("Nivel Nocturno", Math.round(c.nightModeAmount), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ nightModeAmount: v })),
        makeOptRow("Compresor Multibanda 3 Bandas (Broadcast)", "Densidad constante tipo radio/mastering", c.multibandEnabled, (v) => pushConfig({ multibandEnabled: v })),
        makeSlider("Drive Multibanda", Math.round(c.multibandDrive), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ multibandDrive: v })),
        makeOptRow("Smart ReplayGain (LUFS automático)", "Nivela volumen real entre Ogg y FLAC", c.smartGainEnabled, (v) => pushConfig({ smartGainEnabled: v })),
        makeSlider("Objetivo LUFS", Math.round(c.smartGainTargetLufs), -23, -8, 1, (v) => `${Math.round(v)} LUFS`, (v) => pushConfig({ smartGainTargetLufs: v })),
        makeSlider("Balance L / R", Number(c.balance).toFixed(2), -1, 1, 0.02, (v) => (Math.abs(v) < 0.02 ? "Centro" : v < 0 ? `L ${Math.round(-v * 100)}%` : `R ${Math.round(v * 100)}%`), (v) => pushConfig({ balance: v })),
        makeSlider("Ganancia Salida", Number(c.outputGainDb).toFixed(1), -12, 6, 0.5, (v) => `${v >= 0 ? "+" : ""}${Number(v).toFixed(1)} dB`, (v) => pushConfig({ outputGainDb: v }))
      );
      const chRow = document.createElement("div"); chRow.className = "ts-grid4";
      [["Mono", "monoMode"], ["Swap L/R", "swapLR"], ["Fase L", "invertPhaseL"], ["Fase R", "invertPhaseR"]].forEach(([lbl, key]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (c[key] ? " sel" : ""); b.textContent = lbl;
        b.addEventListener("click", () => pushConfig({ [key]: !c[key] }));
        chRow.appendChild(b);
      });
      cMast.appendChild(chRow); body.appendChild(cMast);

    } else if (activeTab === "lossless") {
      const cSt = document.createElement("div"); cSt.className = "ts-card";
      cSt.appendChild(makeOptRow("Auto-Lossless (FLAC / WAV)", "Sustituye el PCM de Spotify por FLAC local antes del DSP", local.autoLossless, (v) => {
        local.autoLossless = v; saveLocalPrefs(); if (v) losslessMgr.onSongChange(); else losslessMgr.stop(); renderPanel();
      }));
      const stMap = {
        idle: "En espera (reproduce una canción con FLAC local o descárgala)",
        capturing: `Capturando 3 s de referencia para sincronizar ${ll.file}...`,
        matching: `Correlación cruzada en ${ll.file}...`,
        playing: `ACTIVO · ${ll.file} (${ll.fileBitDepth}b/${(ll.fileSampleRate / 1000).toFixed(1)}kHz · match ${(ll.matchScore * 100).toFixed(1)}% · ${ll.replacedSec.toFixed(0)}s)`,
        no_match: ll.error || "El FLAC no coincide con la pista.",
        error: ll.error || "Error Lossless.",
      };
      const stBox = document.createElement("div"); stBox.className = "ts-hint";
      stBox.style.color = ll.active ? "#86efac" : (ll.state === "error" || ll.state === "no_match") ? "#fca5a5" : "rgba(255,255,255,0.72)";
      stBox.textContent = stMap[ll.state] || ll.state;
      cSt.appendChild(stBox);
      if (ll.active || ll.state === "capturing" || ll.state === "matching") {
        const acts = document.createElement("div"); acts.className = "ts-row";
        const bStop = document.createElement("button"); bStop.className = "ts-btn ts-btn-danger"; bStop.textContent = "Detener Lossless";
        bStop.addEventListener("click", () => losslessMgr.stop());
        const bRe = document.createElement("button"); bRe.className = "ts-btn"; bRe.textContent = "Re-anclar";
        bRe.addEventListener("click", () => { const cur = getCurrentTrack(); losslessMgr.attachFile(ll.file, cur ? cur.positionSec : -1); });
        acts.append(bStop, bRe); cSt.appendChild(acts);
      }
      body.appendChild(cSt);

      // Soulseek 1-Click + #16 Batch Playlist Queue
      const cDl = document.createElement("div"); cDl.className = "ts-card";
      const tr = getCurrentTrack();
      const job = state.slsk.job || {};
      const q = state.slsk.queue || {};
      const jobActive = ["searching", "queued", "downloading"].includes(job.state);
      const r1 = document.createElement("div"); r1.className = "ts-row";
      r1.innerHTML = `<div style="min-width:0;flex:1"><div class="ts-label">Soulseek FLAC Downloader</div><div class="ts-hint" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${tr?.rawTitle ? `${tr.artist} - ${tr.rawTitle}` : "Sin canción"}</div></div>`;
      if (jobActive) {
        const bc = document.createElement("button"); bc.className = "ts-btn ts-btn-danger"; bc.textContent = "Cancelar";
        bc.addEventListener("click", () => losslessMgr.cancelDownload()); r1.appendChild(bc);
      } else {
        const bg = document.createElement("button"); bg.className = "ts-btn ts-btn-pri"; bg.textContent = "Descargar FLAC";
        bg.disabled = !state.slsk.available || !state.slsk.configured || !tr?.rawTitle || tr.isEpisode;
        bg.style.opacity = bg.disabled ? "0.45" : "1";
        bg.addEventListener("click", () => losslessMgr.downloadCurrentTrack()); r1.appendChild(bg);
      }
      cDl.appendChild(r1);
      if (jobActive || job.state === "done" || job.state === "error") {
        const ji = document.createElement("div"); ji.className = "ts-hint";
        ji.style.color = job.state === "error" ? "#fca5a5" : job.state === "done" ? "#86efac" : "rgba(255,255,255,0.78)";
        ji.textContent = job.error || job.detail || job.state; cDl.appendChild(ji);
        if (jobActive) {
          const pr = document.createElement("div"); pr.className = "ts-prog";
          pr.innerHTML = `<div class="ts-prog-bar" style="width:${Math.max(6, Math.round((job.progress || 0) * 100))}%"></div>`;
          cDl.appendChild(pr);
        }
      }
      // #16 Batch Queue Controls
      const qr = document.createElement("div"); qr.className = "ts-wrap";
      const bEnq = document.createElement("button"); bEnq.className = "ts-btn"; bEnq.textContent = "Encolar playlist actual (FLAC)";
      bEnq.disabled = !state.slsk.available || !state.slsk.configured;
      bEnq.addEventListener("click", () => losslessMgr.enqueueCurrentContext());
      qr.appendChild(bEnq);
      if (q.remaining > 0) {
        const bP = document.createElement("button"); bP.className = "ts-btn"; bP.textContent = q.paused ? "Reanudar cola" : "Pausar cola";
        bP.addEventListener("click", () => losslessMgr.queueAction(q.paused ? "resume" : "pause"));
        const bC = document.createElement("button"); bC.className = "ts-btn ts-btn-danger"; bC.textContent = "Limpiar";
        bC.addEventListener("click", () => losslessMgr.queueAction("clear"));
        qr.append(bP, bC);
      }
      cDl.appendChild(qr);
      if (q.total > 0 || q.diskUsedMb > 0) {
        const qi = document.createElement("div"); qi.className = "ts-hint";
        qi.textContent = `Cola: ${q.completed || 0}/${q.total || 0} listas (${q.remaining || 0} pendientes) · Disco: ${q.diskUsedMb || 0} MB / ${local.slskMaxGb} GB`;
        cDl.appendChild(qi);
      }
      body.appendChild(cDl);

      // Soulseek Account
      const cAcc = document.createElement("div"); cAcc.className = "ts-card";
      if (state.slsk.configured) {
        const r = document.createElement("div"); r.className = "ts-row";
        r.innerHTML = `<div><div class="ts-label">Soulseek: ${state.slsk.username}</div><div class="ts-hint">Credenciales cifradas con Windows DPAPI</div></div>`;
        const bo = document.createElement("button"); bo.className = "ts-btn ts-btn-danger"; bo.textContent = "Salir";
        bo.addEventListener("click", () => losslessMgr.logoutAccount()); r.appendChild(bo); cAcc.appendChild(r);
      } else {
        const h = document.createElement("div"); h.innerHTML = `<div class="ts-label">Cuenta Soulseek (gratuita)</div><div class="ts-hint">Se cifra con DPAPI local</div>`;
        const uI = document.createElement("input"); uI.className = "ts-sel-input"; uI.placeholder = "Usuario Soulseek"; uI.value = slskUserDraft;
        uI.addEventListener("input", () => { slskUserDraft = uI.value; });
        const pI = document.createElement("input"); pI.className = "ts-sel-input"; pI.type = "password"; pI.placeholder = "Contraseña"; pI.value = slskPassDraft;
        pI.addEventListener("input", () => { slskPassDraft = pI.value; });
        const bs = document.createElement("button"); bs.className = "ts-btn ts-btn-pri"; bs.textContent = slskBusy ? "Verificando..." : "Verificar y guardar";
        bs.disabled = slskBusy || !state.slsk.available;
        bs.addEventListener("click", () => losslessMgr.saveAccount(slskUserDraft.trim(), slskPassDraft));
        cAcc.append(h, uI, pI, bs);
      }
      if (slskFeedback) { const fb = document.createElement("div"); fb.className = "ts-hint"; fb.style.color = "#fcd34d"; fb.textContent = slskFeedback; cAcc.appendChild(fb); }
      body.appendChild(cAcc);

      // #13 24-bit WAV Stream Recorder
      const cRec = document.createElement("div"); cRec.className = "ts-card";
      const rr = document.createElement("div"); rr.className = "ts-row";
      rr.innerHTML = `<div><div class="ts-label">Grabador Interno 24-bit WAV</div><div class="ts-hint">${sys.recording ? `Grabando ${sys.recordFile} (${sys.recordSec.toFixed(1)}s)` : "%APPDATA%\\TaurusReverb\\recordings\\"}</div></div>`;
      if (sys.recording) {
        const bSt = document.createElement("button"); bSt.className = "ts-btn ts-btn-danger"; bSt.textContent = "Detener REC";
        bSt.addEventListener("click", () => fetch(`${API}/api/record/stop`, { method: "POST" }).then(() => fetchState()));
        rr.appendChild(bSt);
      } else {
        const bPost = document.createElement("button"); bPost.className = "ts-btn ts-btn-pri"; bPost.textContent = "REC Post-DSP";
        bPost.addEventListener("click", () => fetch(`${API}/api/record/start`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: tr?.rawTitle ? `${tr.artist} - ${tr.rawTitle}` : "Spotify-Mix", postDsp: true }) }).then(() => fetchState()));
        const bDry = document.createElement("button"); bDry.className = "ts-btn"; bDry.textContent = "REC Seco";
        bDry.addEventListener("click", () => fetch(`${API}/api/record/start`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: tr?.rawTitle ? `${tr.artist} - ${tr.rawTitle} (Dry)` : "Spotify-Dry", postDsp: false }) }).then(() => fetchState()));
        rr.append(bPost, bDry);
      }
      cRec.appendChild(rr); body.appendChild(cRec);

      // Local Library
      const cLib = document.createElement("div"); cLib.className = "ts-card";
      const lr = document.createElement("div"); lr.className = "ts-row";
      lr.innerHTML = `<div><div class="ts-label">Biblioteca Lossless local (${state.losslessFiles.length})</div><div class="ts-hint">%APPDATA%\\TaurusReverb\\lossless</div></div>`;
      const bRf = document.createElement("button"); bRf.className = "ts-btn"; bRf.textContent = "Actualizar";
      bRf.addEventListener("click", () => losslessMgr.refreshFiles().then(() => renderPanel())); lr.appendChild(bRf); cLib.appendChild(lr);
      if (!state.losslessFiles.length) {
        const emp = document.createElement("div"); emp.className = "ts-hint"; emp.textContent = "Sin archivos .flac/.wav aún."; cLib.appendChild(emp);
      } else {
        for (const f of state.losslessFiles.slice(0, 25)) {
          const it = document.createElement("div"); it.className = "ts-ll-item" + (ll.active && ll.file === f.name ? " active" : "");
          const mb = (f.sizeBytes / 1048576).toFixed(1);
          const rk = f.sampleRate ? `${(f.sampleRate / 1000).toFixed(f.sampleRate % 1000 ? 1 : 0)} kHz` : "?";
          it.innerHTML = `<div style="min-width:0"><div class="ts-ll-name">${f.name}</div><div class="ts-ll-meta">${f.bitDepth || "?"}b · ${rk} · ${mb} MB</div></div>`;
          const bs = document.createElement("div"); bs.style.cssText = "display:flex;gap:4px";
          const bp = document.createElement("button"); bp.className = "ts-btn"; bp.textContent = "Anclar";
          bp.addEventListener("click", () => { const cur = getCurrentTrack(); losslessMgr.attachFile(f.name, cur ? cur.positionSec : -1); });
          const bd = document.createElement("button"); bd.className = "ts-btn ts-btn-danger"; bd.textContent = "✕";
          bd.addEventListener("click", () => losslessMgr.deleteFile(f.name));
          bs.append(bp, bd); it.appendChild(bs); cLib.appendChild(it);
        }
      }
      body.appendChild(cLib);

    } else if (activeTab === "ambient") {
      // FIXED Native WASAPI Ambient Sounds + Sleep Timer
      const cAmb = document.createElement("div"); cAmb.className = "ts-card";
      cAmb.appendChild(makeOptRow(
        "Ambient Sounds (Motor WASAPI Nativo)",
        state.connected ? "Mezclado en C++ directo en WASAPI (100% audible incluso en pausa)" : "Modo WebAudio Standalone",
        local.ambientEnabled,
        (v) => { local.ambientEnabled = v; saveLocalPrefs(); ambientEngine.sync(); syncButton(); renderPanel(); }
      ));
      cAmb.appendChild(makeSlider("Volumen Maestro Ambient", Math.round(local.ambientMaster * 100), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => {
        local.ambientMaster = v / 100; saveLocalPrefs(); ambientEngine.sync();
      }));
      for (const [key, label] of [["rain", "Lluvia (Rain)"], ["fire", "Fuego (Crackling Fire)"], ["ocean", "Océano (Waves)"], ["brown", "Ruido Marrón (Focus)"], ["cafe", "Café (Murmur)"]]) {
        cAmb.appendChild(makeSlider(label, Math.round((local.ambientLevels[key] || 0) * 100), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => {
          local.ambientLevels[key] = v / 100;
          if (v > 0 && !local.ambientEnabled) local.ambientEnabled = true;
          saveLocalPrefs(); ambientEngine.sync(); syncButton();
        }));
      }
      cAmb.appendChild(makeOptRow("Pausar Ambient en podcasts", "", local.ambientPodcastPause, (v) => { local.ambientPodcastPause = v; saveLocalPrefs(); renderPanel(); }));
      const rem = ambientEngine.remainingText();
      const sLbl = document.createElement("div"); sLbl.className = "ts-hint";
      sLbl.textContent = rem ? `Temporizador activo: ${rem}` : "Temporizador de sueño:";
      const sg = document.createElement("div"); sg.className = "ts-grid3";
      for (const mins of [0, 15, 30, 45, 60]) {
        const b = document.createElement("button"); b.className = "ts-pill" + (local.sleepMinutes === mins ? " sel" : "");
        b.textContent = mins === 0 ? "Off" : `${mins} min`;
        b.addEventListener("click", () => { ambientEngine.setSleepTimer(mins); renderPanel(); });
        sg.appendChild(b);
      }
      cAmb.append(sLbl, sg); body.appendChild(cAmb);

    } else if (activeTab === "dj") {
      // Live Meters (#3 LUFS / True Peak + #31 BPM)
      const cM = document.createElement("div"); cM.className = "ts-card";
      const mt = state.meters;
      cM.innerHTML = `<div class="ts-label">Medidores en vivo (WASAPI)</div>
        <div class="ts-grid3">
          <div class="ts-pill" style="cursor:default">BPM<small>${mt.bpm > 0 ? Math.round(mt.bpm) + " BPM" : "Detectando..."}</small></div>
          <div class="ts-pill" style="cursor:default">LUFS<small>${mt.lufs > -65 ? mt.lufs.toFixed(1) + " LUFS" : "-∞"}</small></div>
          <div class="ts-pill" style="cursor:default">True Peak<small>${mt.truePeakDb > -80 ? mt.truePeakDb.toFixed(1) + " dBFS" : "-∞"}</small></div>
        </div>`;
      body.appendChild(cM);

      // #4 AutoMix DJ + #30 Stop After Track + #14 Trim Silence + #29 Smooth Fade + #47 Wheel Control
      const cDj = document.createElement("div"); cDj.className = "ts-card";
      cDj.append(
        makeOptRow("AutoMix DJ (EQ-Swap Crossfade)", "Barre graves al final de cada pista y enlaza la siguiente", local.autoMixEnabled, (v) => { local.autoMixEnabled = v; saveLocalPrefs(); renderPanel(); }),
        makeSlider("Duración AutoMix", local.autoMixSec || 6, 3, 12, 1, (v) => `${Math.round(v)} s`, (v) => { local.autoMixSec = v; saveLocalPrefs(); }),
        makeOptRow("Pausar al terminar esta canción", "Stop After Current Track", local.stopAfterTrack, (v) => { local.stopAfterTrack = v; saveLocalPrefs(); renderPanel(); }),
        makeOptRow("Fade suave en Play/Pause (WASAPI)", "Elimina clics/cortes secos al reanudar", c.smoothFadeEnabled, (v) => pushConfig({ smoothFadeEnabled: v })),
        makeOptRow("Recortar silencios largos (Trim Silence)", "Salta silencios muertos / hidden tracks", c.trimSilenceEnabled, (v) => { pushConfig({ trimSilenceEnabled: v }); visualizer.sync(); }),
        makeOptRow("Control fino con rueda del ratón", "Volumen ±2% y progreso ±5s en barra inferior", local.wheelFineControl, (v) => { local.wheelFineControl = v; saveLocalPrefs(); renderPanel(); })
      );
      const qActs = document.createElement("div"); qActs.className = "ts-wrap";
      const bShuf = document.createElement("button"); bShuf.className = "ts-btn ts-btn-pri"; bShuf.textContent = "True Shuffle (Fisher-Yates)";
      bShuf.addEventListener("click", () => djTools.trueShuffleQueue());
      const bRad = document.createElement("button"); bRad.className = "ts-btn"; bRad.textContent = "Smart Radio (sin repetidas hoy)";
      bRad.addEventListener("click", () => djTools.startSmartRadio());
      qActs.append(bShuf, bRad); cDj.appendChild(qActs);
      body.appendChild(cDj);

      // #27 A-B Loop & #28 Track Bookmarks
      const cLp = document.createElement("div"); cLp.className = "ts-card";
      const lp = djTools.getLoop();
      const fmtS = (ms) => ms == null ? "--:--" : `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
      cLp.innerHTML = `<div class="ts-label">A-B Loop & Marcadores</div><div class="ts-hint">Bucle actual: A = ${fmtS(lp.a)} · B = ${fmtS(lp.b)}</div>`;
      const lpBtns = document.createElement("div"); lpBtns.className = "ts-wrap";
      const bA = document.createElement("button"); bA.className = "ts-btn"; bA.textContent = "Marcar A"; bA.addEventListener("click", djTools.setA);
      const bB = document.createElement("button"); bB.className = "ts-btn"; bB.textContent = "Marcar B"; bB.addEventListener("click", djTools.setB);
      const bCl = document.createElement("button"); bCl.className = "ts-btn ts-btn-danger"; bCl.textContent = "Limpiar Loop"; bCl.addEventListener("click", djTools.clearLoop);
      const bBm = document.createElement("button"); bBm.className = "ts-btn ts-btn-pri"; bBm.textContent = "+ Guardar Timestamp";
      bBm.addEventListener("click", () => {
        const cur = getCurrentTrack(); if (!cur?.uri) return;
        const lbl = window.prompt("Etiqueta del marcador:", `Drop ${fmtS(cur.positionMs)}`) || fmtS(cur.positionMs);
        local.bookmarks[cur.uri] = local.bookmarks[cur.uri] || [];
        local.bookmarks[cur.uri].push({ ms: cur.positionMs, label: lbl });
        saveLocalPrefs(); renderPanel();
      });
      lpBtns.append(bA, bB, bCl, bBm); cLp.appendChild(lpBtns);
      const curTr = getCurrentTrack();
      const bms = (curTr?.uri && local.bookmarks[curTr.uri]) || [];
      if (bms.length) {
        const bWrap = document.createElement("div"); bWrap.className = "ts-wrap";
        bms.forEach((bm, idx) => {
          const b = document.createElement("button"); b.className = "ts-btn"; b.textContent = `${bm.label} (${fmtS(bm.ms)})`;
          b.addEventListener("click", () => Spicetify.Player?.seek?.(bm.ms));
          b.addEventListener("contextmenu", (e) => { e.preventDefault(); bms.splice(idx, 1); saveLocalPrefs(); renderPanel(); });
          bWrap.appendChild(b);
        });
        cLp.appendChild(bWrap);
      }
      body.appendChild(cLp);

      // #7 Artist & Keyword Blocklist Auto-Skip
      const cBlk = document.createElement("div"); cBlk.className = "ts-card";
      cBlk.innerHTML = `<div class="ts-label">Bloqueo de Artistas / Palabras (Auto-Skip)</div><div class="ts-hint">Salta al instante si aparece en radio, mix o feat</div>`;
      const blkBtns = document.createElement("div"); blkBtns.className = "ts-wrap";
      const bBA = document.createElement("button"); bBA.className = "ts-btn"; bBA.textContent = "+ Bloquear artista actual";
      bBA.addEventListener("click", () => {
        const cur = getCurrentTrack();
        const name = window.prompt("Artista a bloquear:", cur?.artist?.split(",")[0] || "");
        if (name && !local.blockedArtists.includes(name.trim())) { local.blockedArtists.push(name.trim()); saveLocalPrefs(); renderPanel(); }
      });
      const bBK = document.createElement("button"); bBK.className = "ts-btn"; bBK.textContent = "+ Bloquear palabra (ej. remix, live)";
      bBK.addEventListener("click", () => {
        const kw = window.prompt("Palabra en título a saltar automáticamente:");
        if (kw && !local.blockedKeywords.includes(kw.trim())) { local.blockedKeywords.push(kw.trim()); saveLocalPrefs(); renderPanel(); }
      });
      blkBtns.append(bBA, bBK); cBlk.appendChild(blkBtns);
      const chips = document.createElement("div"); chips.className = "ts-wrap";
      local.blockedArtists.forEach((a, i) => {
        const ch = document.createElement("button"); ch.className = "ts-btn ts-btn-danger"; ch.textContent = `Artista: ${a} ✕`;
        ch.addEventListener("click", () => { local.blockedArtists.splice(i, 1); saveLocalPrefs(); renderPanel(); }); chips.appendChild(ch);
      });
      local.blockedKeywords.forEach((k, i) => {
        const ch = document.createElement("button"); ch.className = "ts-btn ts-btn-danger"; ch.textContent = `Palabra: ${k} ✕`;
        ch.addEventListener("click", () => { local.blockedKeywords.splice(i, 1); saveLocalPrefs(); renderPanel(); }); chips.appendChild(ch);
      });
      if (chips.childElementCount) cBlk.appendChild(chips);
      body.appendChild(cBlk);

    } else if (activeTab === "lyrics") {
      // #5 LRCLIB Lightweight Lyrics + #33 Fullscreen + #34 HD Covers + #37 Credits
      const cLy = document.createElement("div"); cLy.className = "ts-card";
      cLy.append(
        makeOptRow("Letras Sincronizadas Ligeras (LRCLIB)", "Sin login, <5 MB RAM, clic para ocultar", local.lyricsEnabled, (v) => {
          local.lyricsEnabled = v; saveLocalPrefs(); if (v) lyricsEngine.loadForTrack(getCurrentTrack()); lyricsEngine.renderOverlay(); renderPanel();
        }),
        makeOptRow("Traducir letras en vivo (Español)", "", local.lyricsTranslate, (v) => { local.lyricsTranslate = v; saveLocalPrefs(); lyricsEngine.renderOverlay(); renderPanel(); }),
        makeOptRow("Romanizar letras (Japonés / Cirílico)", "", local.lyricsRomanize, (v) => { local.lyricsRomanize = v; saveLocalPrefs(); lyricsEngine.renderOverlay(); renderPanel(); }),
        makeOptRow("Portadas HD (Apple/iTunes 1400px+)", "", local.hdCovers, (v) => { local.hdCovers = v; saveLocalPrefs(); renderPanel(); })
      );
      const lyActs = document.createElement("div"); lyActs.className = "ts-wrap";
      const bFs = document.createElement("button"); bFs.className = "ts-btn ts-btn-pri"; bFs.textContent = "Pantalla Completa Cinemática (Shift+F)";
      bFs.addEventListener("click", () => { setOpen(false); fullscreenView.setOpen(true); });
      const bCr = document.createElement("button"); bCr.className = "ts-btn"; bCr.textContent = "Créditos / Info (MusicBrainz)";
      bCr.addEventListener("click", async () => { creditsPreview = "Consultando MusicBrainz..."; renderPanel(); creditsPreview = await fetchTrackCredits(getCurrentTrack()); renderPanel(); });
      lyActs.append(bFs, bCr); cLy.appendChild(lyActs);
      if (creditsPreview) { const cp = document.createElement("div"); cp.className = "ts-hint"; cp.style.color = "#bae6fd"; cp.textContent = creditsPreview; cLy.appendChild(cp); }
      body.appendChild(cLy);

      // #36 4-Mode Visualizer
      const cViz = document.createElement("div"); cViz.className = "ts-card";
      cViz.appendChild(makeOptRow("Visualizador en vivo", "4 modos sobre el PCM real de Spotify", local.visualizer, (v) => { local.visualizer = v; saveLocalPrefs(); visualizer.sync(); renderPanel(); }));
      const vm = document.createElement("div"); vm.className = "ts-grid4";
      [["bars", "FFT Barras"], ["mirror", "Espejo"], ["scope", "Osciloscopio"], ["vu", "VU Meter"]].forEach(([id, lbl]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (local.vizMode === id ? " sel" : ""); b.textContent = lbl;
        b.addEventListener("click", () => { local.vizMode = id; local.visualizer = true; saveLocalPrefs(); visualizer.sync(); renderPanel(); });
        vm.appendChild(b);
      });
      cViz.appendChild(vm); body.appendChild(cViz);

      // #35 Themes, Fonts, #38 Zen Mode, #41 Title Cleaner, Declutter
      const cTh = document.createElement("div"); cTh.className = "ts-card";
      cTh.innerHTML = `<div class="ts-label">Tema Visual y Tipografía</div>`;
      const tg = document.createElement("div"); tg.className = "ts-grid3";
      [["taurusGlass", "TaurusGlass"], ["amoled", "AMOLED #000"], ["appleDark", "Apple Dark"], ["appleLight", "Apple Light"], ["spotifyClean", "Spotify Clean"]].forEach(([id, lbl]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (local.themePreset === id ? " sel" : ""); b.textContent = lbl;
        b.addEventListener("click", () => { local.themePreset = id; saveLocalPrefs(); applyUiTweaks(); renderPanel(); });
        tg.appendChild(b);
      });
      const fSel = document.createElement("select"); fSel.className = "ts-sel-input";
      [["", "Fuente por defecto"], ["Segoe UI Variable", "Segoe UI Variable"], ["Inter", "Inter"], ["Consolas", "Consolas Mono"], ["Georgia", "Georgia Serif"]].forEach(([val, lbl]) => {
        const o = document.createElement("option"); o.value = val; o.textContent = lbl; if (local.customFont === val) o.selected = true; fSel.appendChild(o);
      });
      fSel.addEventListener("change", () => { local.customFont = fSel.value; saveLocalPrefs(); applyUiTweaks(); });
      cTh.append(tg, fSel,
        makeOptRow("Zen Mode (Ocultar barras laterales)", "", local.zenMode, (v) => { local.zenMode = v; saveLocalPrefs(); applyUiTweaks(); renderPanel(); }),
        makeOptRow("Limpiador de títulos (Title Cleaner)", "Oculta '- Remastered' / '(Deluxe)' en la vista", local.titleCleaner, (v) => { local.titleCleaner = v; saveLocalPrefs(); applyDomTitleCleaner(); renderPanel(); }),
        makeOptRow("Ocultar Merch y Conciertos", "", local.hideMerchConcerts, (v) => { local.hideMerchConcerts = v; saveLocalPrefs(); applyUiTweaks(); renderPanel(); }),
        makeOptRow("Ocultar chips Home / videos Canvas", "", local.hideHomeChips, (v) => { local.hideHomeChips = v; local.hideVideosDj = v; saveLocalPrefs(); applyUiTweaks(); renderPanel(); })
      );
      body.appendChild(cTh);

    } else if (activeTab === "stats") {
      // #6 Listening Stats / Local Wrapped
      const sum = playStats.computeSummary();
      const cWr = document.createElement("div"); cWr.className = "ts-card";
      cWr.innerHTML = `<div class="ts-label">Wrapped Local en Vivo (Play Log)</div>
        <div class="ts-grid3">
          <div class="ts-pill" style="cursor:default">Reproducciones<small>${sum.totalPlays}</small></div>
          <div class="ts-pill" style="cursor:default">Minutos<small>${sum.totalMins} min</small></div>
          <div class="ts-pill" style="cursor:default">Hora pico<small>${String(sum.peakHour).padStart(2, "0")}:00</small></div>
        </div>`;
      if (sum.topArtists.length) {
        const ta = document.createElement("div"); ta.className = "ts-hint";
        ta.innerHTML = `<b>Top Artistas:</b> ` + sum.topArtists.slice(0, 5).map(([n, cnt]) => `${n} (${cnt})`).join(" · ");
        cWr.appendChild(ta);
      }
      if (sum.topTracks.length) {
        const tt = document.createElement("div"); tt.className = "ts-hint";
        tt.innerHTML = `<b>Top Canciones:</b><br>` + sum.topTracks.slice(0, 5).map(([n, cnt]) => `• ${n} (${cnt}x)`).join("<br>");
        cWr.appendChild(tt);
      }
      body.appendChild(cWr);

      // #40 Custom Tags
      const cTag = document.createElement("div"); cTag.className = "ts-card";
      const rT = document.createElement("div"); rT.className = "ts-row";
      rT.innerHTML = `<span class="ts-label">Etiquetas Personalizadas (Custom Tags)</span>`;
      const bAddTag = document.createElement("button"); bAddTag.className = "ts-btn ts-btn-pri"; bAddTag.textContent = "+ Etiquetar actual";
      bAddTag.addEventListener("click", () => {
        const cur = getCurrentTrack(); if (!cur?.uri) return;
        const tag = window.prompt("Etiqueta (ej. gym, noche, drop):")?.trim().toLowerCase().replace(/^#/, "");
        if (!tag) return;
        const rec = local.trackTags[cur.uri] || { title: cur.rawTitle, artist: cur.artist, tags: [] };
        if (!rec.tags.includes(tag)) rec.tags.push(tag);
        local.trackTags[cur.uri] = rec; saveLocalPrefs(); renderPanel();
      });
      rT.appendChild(bAddTag); cTag.appendChild(rT);
      const tagMap = new Map();
      for (const [uri, rec] of Object.entries(local.trackTags || {})) {
        for (const tg of rec.tags || []) { if (!tagMap.has(tg)) tagMap.set(tg, []); tagMap.get(tg).push(uri); }
      }
      const tw = document.createElement("div"); tw.className = "ts-wrap";
      for (const [tg, uris] of tagMap.entries()) {
        const b = document.createElement("button"); b.className = "ts-btn"; b.textContent = `#${tg} (${uris.length}) ▶`;
        b.addEventListener("click", async () => {
          await Spicetify.addToQueue(uris.map((uri) => ({ uri })));
          Spicetify.showNotification?.(`Encoladas ${uris.length} pistas de #${tg}`);
        });
        tw.appendChild(b);
      }
      if (!tw.childElementCount) tw.innerHTML = `<span class="ts-hint">Etiqueta canciones para lanzar colas rápidas por mood.</span>`;
      cTag.appendChild(tw); body.appendChild(cTag);

      // #18 Playlist Deduplicator & Backup + #42 Quick Search Filters
      const cPl = document.createElement("div"); cPl.className = "ts-card";
      cPl.innerHTML = `<div class="ts-label">Playlists: Anti-Duplicados, Backup y Filtros Rápidos</div>`;
      const pb = document.createElement("div"); pb.className = "ts-wrap";
      const bDedup = document.createElement("button"); bDedup.className = "ts-btn ts-btn-danger"; bDedup.textContent = "Eliminar duplicados";
      bDedup.addEventListener("click", () => playlistTools.removeDuplicates());
      const bJson = document.createElement("button"); bJson.className = "ts-btn"; bJson.textContent = "Exportar JSON";
      bJson.addEventListener("click", () => playlistTools.exportPlaylist("json"));
      const bCsv = document.createElement("button"); bCsv.className = "ts-btn"; bCsv.textContent = "CSV";
      bCsv.addEventListener("click", () => playlistTools.exportPlaylist("csv"));
      const bM3u = document.createElement("button"); bM3u.className = "ts-btn"; bM3u.textContent = "M3U";
      bM3u.addEventListener("click", () => playlistTools.exportPlaylist("m3u"));
      pb.append(bDedup, bJson, bCsv, bM3u); cPl.appendChild(pb);

      const sf = document.createElement("div"); sf.className = "ts-wrap";
      [["90s", "year:1990-1999"], ["2000s", "year:2000-2009"], ["2010s", "year:2010-2019"], ["2020s", "year:2020-2026"]].forEach(([lbl, q]) => {
        const b = document.createElement("button"); b.className = "ts-btn"; b.textContent = `Buscar ${lbl}`;
        b.addEventListener("click", () => { Spicetify.Platform?.History?.push?.(`/search/${encodeURIComponent(q)}`); setOpen(false); });
        sf.appendChild(b);
      });
      cPl.appendChild(sf); body.appendChild(cPl);

      // #39 Extended History Search (up to 10,000 plays)
      const cHi = document.createElement("div"); cHi.className = "ts-card";
      const hIn = document.createElement("input"); hIn.className = "ts-sel-input"; hIn.placeholder = "Buscar en historial local (hasta 10,000 pistas)...";
      hIn.value = historyQuery;
      hIn.addEventListener("input", () => { historyQuery = hIn.value; });
      const bH = document.createElement("button"); bH.className = "ts-btn"; bH.textContent = "Filtrar historial";
      bH.addEventListener("click", () => renderPanel());
      cHi.append(hIn, bH);
      const qLow = historyQuery.trim().toLowerCase();
      const hits = playStats.loadLog().slice().reverse().filter((e) => !qLow || `${e.artist} ${e.title}`.toLowerCase().includes(qLow)).slice(0, 12);
      for (const h of hits) {
        const row = document.createElement("div"); row.className = "ts-ll-item";
        const dt = new Date(h.ts).toLocaleString([], { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
        row.innerHTML = `<div style="min-width:0"><div class="ts-ll-name">${h.artist} — ${h.title}</div><div class="ts-ll-meta">${dt}${h.lossless ? " · LOSSLESS" : ""}</div></div>`;
        cHi.appendChild(row);
      }
      body.appendChild(cHi);

    } else if (activeTab === "system") {
      // #9 Auto-Device Profiles + #10 Auto-Ducking + #8 Hotkeys + #24 Exclusive
      const cSys = document.createElement("div"); cSys.className = "ts-card";
      cSys.append(
        makeOptRow("Perfiles automáticos por dispositivo", `Actual: ${sys.audioDeviceName || "Detectando..."}`, local.autoDeviceProfiles, (v) => { local.autoDeviceProfiles = v; saveLocalPrefs(); renderPanel(); })
      );
      if (sys.audioDeviceName) {
        const dSel = document.createElement("select"); dSel.className = "ts-sel-input";
        const d0 = document.createElement("option"); d0.value = ""; d0.textContent = `-- Asociar perfil a "${sys.audioDeviceName.slice(0, 32)}" --`; dSel.appendChild(d0);
        for (const nm of Object.keys(getAllSnapshots())) {
          const o = document.createElement("option"); o.value = nm; o.textContent = nm;
          if (local.deviceProfiles[sys.audioDeviceName] === nm) o.selected = true; dSel.appendChild(o);
        }
        dSel.addEventListener("change", () => {
          if (dSel.value) local.deviceProfiles[sys.audioDeviceName] = dSel.value;
          else delete local.deviceProfiles[sys.audioDeviceName];
          saveLocalPrefs();
        });
        cSys.appendChild(dSel);
      }
      cSys.append(
        makeOptRow("Auto-Ducking (Discord / Apps)", sys.duckingActive ? "Atención: atenuando Spotify ahora" : "Baja Spotify si otra app emite voz/audio", c.duckEnabled, (v) => pushConfig({ duckEnabled: v })),
        makeSlider("Atenuación Ducking", Math.round(c.duckAmountDb), -24, -3, 1, (v) => `${Math.round(v)} dB`, (v) => pushConfig({ duckAmountDb: v })),
        makeOptRow("Atajos Globales Windows", "Ctrl+Alt+R Reverb · K Karaoke · L Lossless · S Spatial · M Master · B Ambient · H HUD", c.hotkeysEnabled, (v) => pushConfig({ hotkeysEnabled: v })),
        makeOptRow("Mini-HUD Flotante Always-on-Top", "Estilo Dynamic Island sobre juegos/apps", c.miniHudEnabled, (v) => pushConfig({ miniHudEnabled: v })),
        makeOptRow("Notificación OSD al cambiar canción", "Aviso discreto cuando Spotify está minimizado", c.osdToastEnabled, (v) => pushConfig({ osdToastEnabled: v })),
        makeOptRow("Discord Rich Presence propio", sys.discordConnected ? "Conectado a Discord IPC" : "Muestra badge Lossless/DSP en Discord", c.discordRpcEnabled, (v) => pushConfig({ discordRpcEnabled: v })),
        makeOptRow("WASAPI Exclusive (Bit-Perfect experimental)", "Aplica en el siguiente cambio de dispositivo/pista", c.exclusiveMode, (v) => pushConfig({ exclusiveMode: v }))
      );
      body.appendChild(cSys);

      // #45 OBS + #46 Web Jam LAN Audio Stream + #43 RGB Ambilight
      const cNet = document.createElement("div"); cNet.className = "ts-card";
      cNet.append(
        makeOptRow("Web Jam LAN (Control Wi-Fi)", "Controla Spotify desde celular en tu red", c.webJamEnabled, (v) => pushConfig({ webJamEnabled: v })),
        makeOptRow("Audio Streaming LAN (/stream.wav)", "Escucha el audio procesado desde tu celular/otra PC", c.lanStreamEnabled, (v) => pushConfig({ lanStreamEnabled: v }))
      );
      if ((c.webJamEnabled || c.lanStreamEnabled) && state.webJam.urls.length) {
        const u = state.webJam.urls[0];
        const ub = document.createElement("div"); ub.className = "ts-url"; ub.textContent = `${u}  (clic para copiar)`;
        ub.addEventListener("click", () => { navigator.clipboard?.writeText?.(u); Spicetify.showNotification?.("URL copiada: " + u); });
        cNet.appendChild(ub);
      }
      const obsBox = document.createElement("div"); obsBox.className = "ts-url"; obsBox.textContent = `OBS Browser Source: ${API}/obs  (clic para copiar)`;
      obsBox.addEventListener("click", () => { navigator.clipboard?.writeText?.(`${API}/obs`); Spicetify.showNotification?.("URL de widget OBS copiada"); });
      cNet.appendChild(obsBox);

      // #43 RGB / Ambilight
      cNet.appendChild(makeOptRow("RGB / Ambilight (WLED / OpenRGB / Hue)", "Sincroniza LEDs con color de portada o graves", local.rgb.enabled, (v) => {
        local.rgb.enabled = v; saveLocalPrefs(); coverEngine.syncRgbConfig(); visualizer.sync(); renderPanel();
      }));
      if (local.rgb.enabled) {
        const wIn = document.createElement("input"); wIn.className = "ts-sel-input"; wIn.placeholder = "IP WLED (ej. 192.168.1.50)"; wIn.value = local.rgb.wledIp || "";
        wIn.addEventListener("change", () => { local.rgb.wledIp = wIn.value.trim(); saveLocalPrefs(); coverEngine.syncRgbConfig(); });
        const oIn = document.createElement("input"); oIn.className = "ts-sel-input"; oIn.placeholder = "Host OpenRGB (ej. 127.0.0.1)"; oIn.value = local.rgb.openRgbHost || "";
        oIn.addEventListener("change", () => { local.rgb.openRgbHost = oIn.value.trim(); saveLocalPrefs(); coverEngine.syncRgbConfig(); });
        const modeBtn = document.createElement("button"); modeBtn.className = "ts-btn"; modeBtn.textContent = `Modo RGB: ${local.rgb.mode === "beat" ? "Pulso de Graves (FFT)" : "Color de Portada"}`;
        modeBtn.addEventListener("click", () => { local.rgb.mode = local.rgb.mode === "beat" ? "cover" : "beat"; saveLocalPrefs(); coverEngine.syncRgbConfig(); visualizer.sync(); renderPanel(); });
        cNet.append(wIn, oIn, modeBtn);
      }
      body.appendChild(cNet);

      // #48 Telemetry + Cache + #49 RAM Trimmer + Clean Links + SponsorBlock + #50 Config Backup
      const cMnt = document.createElement("div"); cMnt.className = "ts-card";
      cMnt.append(
        makeOptRow("Auto-Trimmer de RAM al minimizar", sys.lastTrimFreedMb > 0 ? `Último recorte: -${sys.lastTrimFreedMb.toFixed(0)} MB` : "Compacta working set inactivo sin cortar música", c.ramTrimmerEnabled, (v) => pushConfig({ ramTrimmerEnabled: v })),
        makeOptRow("Clean Links (?si=) + Bloqueo Telemetría", "Limpia enlaces y bloquea analítica extra", local.cleanLinks, (v) => { local.cleanLinks = v; local.telemetryBlock = v; saveLocalPrefs(); renderPanel(); }),
        makeOptRow("SponsorBlock (Podcasts)", `${local.sponsorSkips || 0} segmentos saltados`, local.sponsorBlock, (v) => { local.sponsorBlock = v; saveLocalPrefs(); renderPanel(); })
      );
      const mActs = document.createElement("div"); mActs.className = "ts-wrap";
      const bTrim = document.createElement("button"); bTrim.className = "ts-btn ts-btn-pri"; bTrim.textContent = "Compactar RAM ahora";
      bTrim.addEventListener("click", async () => {
        try { const r = await (await fetch(`${API}/api/system/trim-ram`, { method: "POST" })).json(); Spicetify.showNotification?.(`RAM compactada: -${Number(r.freedMb || 0).toFixed(0)} MB`); fetchState(); } catch {}
      });
      const bCache = document.createElement("button"); bCache.className = "ts-btn"; bCache.textContent = `Limpiar caché (${Math.round(sys.cacheSizeMb || 0)} MB → 512 MB)`;
      bCache.addEventListener("click", async () => {
        try { const r = await (await fetch(`${API}/api/system/clean-cache`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ maxMb: 512 }) })).json(); Spicetify.showNotification?.(`Caché liberada: ${Number(r.freedMb || 0).toFixed(0)} MB`); fetchState(); } catch {}
      });
      const bExp = document.createElement("button"); bExp.className = "ts-btn"; bExp.textContent = "Exportar Config (.json)";
      bExp.addEventListener("click", exportAllConfigJson);
      const bImp = document.createElement("button"); bImp.className = "ts-btn"; bImp.textContent = "Importar Config";
      bImp.addEventListener("click", importAllConfigJson);
      mActs.append(bTrim, bCache, bExp, bImp); cMnt.appendChild(mActs);
      body.appendChild(cMnt);
    }

    panelEl.appendChild(body);
    const foot = document.createElement("div"); foot.className = "ts-foot";
    foot.innerHTML = `<span>Taurus PC Suite v3.0 · 50 Tweaks</span><span>${t.callbackCount ? t.callbackCount + " blks" : (state.connected ? "idle" : "standalone")}</span>`;
    panelEl.appendChild(foot);
  }

  function setOpen(next) {
    isOpen = next;
    buildPanel();
    panelEl.classList.toggle("open", isOpen);
    visualizer.sync();
    if (isOpen) {
      fetchState();
      if (activeTab === "lossless") losslessMgr.refreshFiles().then(() => safeRenderPanel());
      if (!pollTimer) pollTimer = setInterval(fetchState, 1600);
    } else if (pollTimer) {
      clearInterval(pollTimer); pollTimer = null;
    }
  }

  // =========================================================================
  // MOUNT & GLOBAL SPOTIFY EVENT HOOKS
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

    playbarBtn = new Spicetify.Playbar.Button("Taurus Audio Suite v3", ICON_SVG, () => setOpen(!isOpen), false, false);
    if (playbarBtn.element) {
      playbarBtn.element.addEventListener("click", (e) => e.stopPropagation());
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
      if (local.lyricsEnabled || fullscreenView.isOpen()) lyricsEngine.loadForTrack(tr);
      if (tr?.cover) coverEngine.extractColorAndPushRgb(tr.cover);
      applyDomTitleCleaner();
      fullscreenView.refresh();
      webJamBridge.pushTrackState();
    };

    if (Spicetify.Player?.addEventListener) {
      Spicetify.Player.addEventListener("songchange", handleTrackChange);
      Spicetify.Player.addEventListener("onprogress", (ev) => {
        const pos = typeof ev?.data === "number" ? ev.data : Spicetify.Player.getProgress?.() || 0;
        sponsorBlock.onProgress(pos);
        losslessMgr.onProgress(pos);
        djTools.onProgress(pos);
        if (local.lyricsEnabled || fullscreenView.isOpen()) lyricsEngine.onProgress(pos);
      });
    }

    fetchState().then(() => {
      ambientEngine.sync();
      losslessMgr.refreshFiles();
      losslessMgr.fetchSlsk().then(() => coverEngine.syncRgbConfig());
      handleTrackChange();
    });
    setTimeout(fetchState, 2200);
  }

  mount();
