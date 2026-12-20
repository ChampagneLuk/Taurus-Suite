  // =========================================================================
  // 8-TAB LIQUID GLASS CONTROL PANEL UI (v3.1 — 100% English, Scroll-Safe)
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
    if (c.vocalEnabled) out.push(c.vocalLevel < 50 ? "Karaoke" : c.vocalLevel > 150 ? "Acapella" : "Vocal");
    if (c.pitchEnabled) out.push("Pitch");
    if (c.spatialEnabled) out.push("Spatial");
    if (c.crossfeedEnabled) out.push("BS2B");
    if (c.bassEnabled || c.subBassEnabled) out.push("Bass");
    if (c.eqEnabled) out.push("EQ");
    if (c.lofiEnabled) out.push("Lo-Fi");
    if (c.pan8DEnabled) out.push("8D");
    if (c.convolverEnabled && c.convolverFile) out.push("HRIR");
    if (local.ambientEnabled) out.push("Ambient");
    if (local.autoMixEnabled) out.push("AutoMix");
    if (c.webJamEnabled) out.push("Jam");
    return out;
  }

  function syncButton() {
    if (!playbarBtn) return;
    const active = activeFeatureNames();
    playbarBtn.active = Boolean(state.lossless.active || (state.connected && state.config.masterEnabled && active.length > 0) || local.ambientEnabled);
    playbarBtn.label = state.connected
      ? `Taurus Audio Suite v3.1 (${active.length ? active.join(" · ") : "Off"})`
      : "Taurus Suite v3.1 (Standalone Spicetify Mode)";
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent = `
      #${PANEL_ID} {
        position:fixed; right:18px; bottom:92px; width:476px; max-height:80vh;
        display:none; flex-direction:column; overflow:hidden;
        border-radius:20px; color:#f5f5f7; z-index:999999; user-select:none;
        font-family:var(--encore-body-font-stack,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);
        background:linear-gradient(155deg,rgba(24,26,34,0.94),rgba(11,12,17,0.97));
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
      .ts-grid3 { display:grid; grid-template-columns:repeat(3,1fr); gap:5px; }
      .ts-grid4 { display:grid; grid-template-columns:repeat(4,1fr); gap:5px; }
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
      .ts-sel-input { width:100%; padding:6px 9px; border-radius:8px; background:rgba(0,0,0,0.42); border:1px solid rgba(255,255,255,0.14); color:#fff; font-size:12px; outline:none; }
      .ts-url { font-family:monospace; font-size:11.5px; padding:6px 9px; border-radius:8px; background:rgba(30,215,96,0.13); border:1px solid rgba(30,215,96,0.36); color:#d8ffe5; word-break:break-all; cursor:pointer; }
      .ts-prog { width:100%; height:6px; border-radius:99px; background:rgba(255,255,255,0.12); overflow:hidden; }
      .ts-prog-bar { height:100%; background:linear-gradient(90deg,#1ed760,#38bdf8); transition:width 200ms; }
      .ts-ll-item { display:flex; align-items:center; justify-content:space-between; gap:6px; padding:6px 8px; border-radius:9px; background:rgba(255,255,255,0.045); border:1px solid rgba(255,255,255,0.07); }
      .ts-ll-item.active { border-color:var(--spice-button,#1ed760); background:rgba(30,215,96,0.12); }
      .ts-ll-name { font-size:11.5px; font-weight:600; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:240px; }
      .ts-ll-meta { font-size:10px; color:rgba(255,255,255,0.54); }
      .ts-foot { display:flex; align-items:center; justify-content:space-between; padding:8px 15px 11px; border-top:1px solid rgba(255,255,255,0.09); font-size:10.5px; color:rgba(255,255,255,0.54); }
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
    row.innerHTML = `<div style="min-width:0;flex:1"><div class="ts-label">${escHtml(title)}</div>${hint ? `<div class="ts-hint">${escHtml(hint)}</div>` : ""}</div>`;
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

  function renderPanel(resetScroll = false) {
    buildPanel();
    const prevScroll = resetScroll ? 0 : (panelEl.querySelector(".ts-body")?.scrollTop || 0);
    const c = state.config;
    const t = state.telemetry;
    const ll = state.lossless;
    const sys = state.system;
    panelEl.innerHTML = "";

    // Header (uses live IDs so background polls NEVER reset panel scroll)
    const head = document.createElement("div"); head.className = "ts-head";
    const hLeft = document.createElement("div");
    const statusLabel = !state.connected
      ? "Standalone Spicetify Mode (install version.dll for WASAPI DSP & Lossless)"
      : t.hookInstalled && t.framesProcessed > 0
        ? `WASAPI · ${(t.sampleRate / 1000).toFixed(t.sampleRate % 1000 ? 1 : 0)} kHz · ${t.lastProcessUs} µs${sys.duckingActive ? " · DUCK" : ""}`
        : "WASAPI v3.1 ready (Spotify.exe only)";
    const llBadge = ll.active ? `<span class="ts-badge-ll">LOSSLESS ${ll.fileBitDepth || 16}b/${Math.round((ll.fileSampleRate || 44100) / 1000)}k</span>` : "";
    const recBadge = sys.recording ? `<span class="ts-badge-rec">REC ${Math.round(sys.recordSec)}s</span>` : "";
    hLeft.innerHTML =
      `<div class="ts-title-row"><span class="ts-title">Taurus Suite v3.1</span><span id="ts-live-badges" style="display:inline-flex;gap:5px">${llBadge}${recBadge}</span></div>` +
      `<div class="ts-sub"><span id="ts-live-dot" class="ts-dot ${state.connected && t.hookInstalled ? "live" : ""}"></span><span id="ts-live-sub">${escHtml(statusLabel)}</span></div>`;
    head.append(hLeft, makeToggle(c.masterEnabled, (v) => pushConfig({ masterEnabled: v })));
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
        if (id === "lossless" || id === "system") Promise.all([losslessMgr.refreshFiles(), losslessMgr.fetchSlsk()]).then(() => safeRenderPanel());
        if (id === "lyrics") lyricsEngine.loadForTrack(getCurrentTrack());
        renderPanel(changed);
      });
      tabs.appendChild(tb);
    }
    panelEl.appendChild(tabs);

    const body = document.createElement("div"); body.className = "ts-body";
    if (!state.connected && ["reverb", "spatial", "lossless", "system"].includes(activeTab)) {
      const WIN_INSTALL_CMD = "irm https://raw.githubusercontent.com/ChampagneLuk/Taurus-Suite/main/web-install.ps1 | iex";
      const bn = document.createElement("div"); bn.className = "ts-banner";
      bn.innerHTML = `<div style="margin-bottom:6px"><b>Standalone Spicetify Mode:</b> Native Windows WASAPI engine (<code>version.dll</code>) is not installed yet. Unlock Lossless FLAC, STFT Karaoke, 1080p Apple Music Animated Artworks, 60 FPS Visualizer, and GDI+ Mini-HUD in one PowerShell line (no Visual Studio required):</div>`;
      const bRow = document.createElement("div"); bRow.className = "ts-wrap";
      const bCopy = document.createElement("button"); bCopy.className = "ts-btn ts-btn-pri"; bCopy.textContent = "Copy 1-Line Windows Installer";
      bCopy.addEventListener("click", () => {
        navigator.clipboard?.writeText?.(WIN_INSTALL_CMD);
        Spicetify.showNotification?.("Copied PowerShell installer! Paste in Windows PowerShell to unlock Full Suite.");
      });
      const bRel = document.createElement("button"); bRel.className = "ts-btn"; bRel.textContent = "GitHub Releases";
      bRel.addEventListener("click", () => window.open("https://github.com/ChampagneLuk/Taurus-Suite/releases/latest", "_blank"));
      bRow.append(bCopy, bRel);
      bn.appendChild(bRow);
      body.appendChild(bn);
    }

    if (activeTab === "reverb") {
      // Instant DSP Snapshots (A/B)
      const cSnap = document.createElement("div"); cSnap.className = "ts-card";
      const sr = document.createElement("div"); sr.className = "ts-row";
      sr.innerHTML = `<span class="ts-label">Instant DSP Profiles (A/B)</span>`;
      const bSaveS = document.createElement("button"); bSaveS.className = "ts-btn"; bSaveS.textContent = "+ Save Current";
      bSaveS.addEventListener("click", () => {
        const nm = window.prompt("Profile name:");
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

      // FDN Reverb (9 Taurus Presets)
      const cRev = document.createElement("div"); cRev.className = "ts-card";
      cRev.appendChild(makeOptRow("FDN Reverb (9 Taurus Presets)", "8-channel Hadamard Feedback Delay Network", c.reverbEnabled, (v) => pushConfig({ reverbEnabled: v })));
      const grid = document.createElement("div"); grid.className = "ts-grid3";
      for (const p of state.presets) {
        const b = document.createElement("button");
        b.className = "ts-pill" + (c.reverbPreset === p.index ? " sel" : "");
        b.innerHTML = `${escHtml(p.name)}<small>${p.mix}% · ${p.decay}s</small>`;
        b.addEventListener("click", () => pushConfig({ reverbPreset: p.index, reverbEnabled: true }));
        grid.appendChild(b);
      }
      cRev.append(grid,
        makeSlider("Amount", Math.round(c.reverbAmount), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ reverbAmount: v }, false)),
        makeSlider("Decay", Number(c.reverbDecayScale).toFixed(2), 0.3, 2.5, 0.05, (v) => `${Number(v).toFixed(2)}x`, (v) => pushConfig({ reverbDecayScale: v }, false)),
        makeSlider("Damping", Math.round(c.reverbDamping), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ reverbDamping: v }, false)),
        makeSlider("Width", Math.round(c.reverbWidth), 0, 150, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ reverbWidth: v }, false))
      );
      body.appendChild(cRev);

      // STFT Spectral Karaoke / Vocal Isolation (FIXED v3.1)
      const cVoc = document.createElement("div"); cVoc.className = "ts-card";
      cVoc.appendChild(makeOptRow(
        "Karaoke / Vocal Isolation (STFT Spectral)",
        "0% = Deep Karaoke (suppress vocals) · 100% = Normal · 200% = Acapella (isolate vocals)",
        c.vocalEnabled,
        (v) => pushConfig({ vocalEnabled: v })
      ));
      const vGrid = document.createElement("div"); vGrid.className = "ts-grid3";
      [["Karaoke 0%", 0, true], ["Normal 100%", 100, false], ["Acapella 200%", 200, true]].forEach(([lbl, lvl, en]) => {
        const b = document.createElement("button");
        b.className = "ts-pill" + ((en ? (c.vocalEnabled && Math.abs(c.vocalLevel - lvl) < 6) : !c.vocalEnabled) ? " sel" : "");
        b.textContent = lbl;
        b.addEventListener("click", () => pushConfig({ vocalEnabled: en, vocalLevel: lvl }));
        vGrid.appendChild(b);
      });
      cVoc.append(vGrid, makeSlider("Vocal Level", Math.round(c.vocalLevel), 0, 200, 1, (v) => {
        const r = Math.round(v);
        if (r <= 10) return `${r}% (Karaoke)`;
        if (r >= 190) return `${r}% (Acapella)`;
        return `${r}%`;
      }, (v) => pushConfig({ vocalLevel: v, vocalEnabled: true }, false)));
      body.appendChild(cVoc);

      // Pitch Shift (432 Hz, ±12 st) + Analog Varispeed FLAC
      const cPit = document.createElement("div"); cPit.className = "ts-card";
      cPit.appendChild(makeOptRow("Pitch Shift & Varispeed (432 Hz / Slowed / Nightcore)", "Real-time pitch shift + analog speed control for FLAC", c.pitchEnabled, (v) => pushConfig({ pitchEnabled: v })));
      const pBtns = document.createElement("div"); pBtns.className = "ts-grid4";
      [["440 Hz", 0, 1.0], ["432 Hz", -0.32, 1.0], ["Slowed", -2.0, 0.85], ["Nightcore", 3.0, 1.22]].forEach(([lbl, st, sp]) => {
        const b = document.createElement("button"); b.className = "ts-pill"; b.textContent = lbl;
        b.addEventListener("click", () => pushConfig({ pitchEnabled: st !== 0, pitchSemitones: st, losslessSpeed: sp }));
        pBtns.appendChild(b);
      });
      cPit.append(pBtns,
        makeSlider("Pitch (Semitones)", Number(c.pitchSemitones).toFixed(2), -12, 12, 0.05, (v) => `${v >= 0 ? "+" : ""}${Number(v).toFixed(2)} st`, (v) => pushConfig({ pitchSemitones: v, pitchEnabled: Math.abs(v) > 0.01 }, false)),
        makeSlider("Varispeed Rate (FLAC)", Number(c.losslessSpeed).toFixed(2), 0.5, 2.0, 0.02, (v) => `${Number(v).toFixed(2)}x`, (v) => pushConfig({ losslessSpeed: v }, false))
      );
      body.appendChild(cPit);

      // Vinyl / Analog Tape Lo-Fi + Manual DJ Filter
      const cLofi = document.createElement("div"); cLofi.className = "ts-card";
      cLofi.appendChild(makeOptRow("Vinyl / Analog Tape Lo-Fi", "Wow & flutter, tape warmth, and vinyl crackle", c.lofiEnabled, (v) => pushConfig({ lofiEnabled: v })));
      cLofi.append(
        makeSlider("Wow & Flutter", Math.round(c.lofiWowFlutter), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ lofiWowFlutter: v }, false)),
        makeSlider("Vinyl Crackle", Math.round(c.lofiCrackle), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ lofiCrackle: v }, false)),
        makeSlider("Tape Warmth", Math.round(c.lofiWarmth), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ lofiWarmth: v }, false)),
        makeSlider("Manual DJ Filter (LPF <-> HPF)", Number(c.djFilter).toFixed(2), -1, 1, 0.02, (v) => (Math.abs(v) < 0.03 ? "Off" : v < 0 ? `LPF ${Math.round(-v * 100)}%` : `HPF ${Math.round(v * 100)}%`), (v) => pushConfig({ djFilter: v }, false))
      );
      body.appendChild(cLofi);

    } else if (activeTab === "spatial") {
      // Spatial + Wide + BS2B + 8D
      const cSp = document.createElement("div"); cSp.className = "ts-card";
      cSp.append(
        makeOptRow("Spatial Audio", "Centered bass <180 Hz + all-pass depth + vocal focus", c.spatialEnabled, (v) => pushConfig({ spatialEnabled: v })),
        makeSlider("Width", Math.round(c.spatialWidth), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ spatialWidth: v }, false)),
        makeSlider("Depth", Math.round(c.spatialDepth), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ spatialDepth: v }, false)),
        makeSlider("Vocal Focus", Math.round(c.spatialVocalFocus), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ spatialVocalFocus: v }, false)),
        makeOptRow("BS2B Headphone Crossfeed", "Natural speaker-like stereo imaging on headphones", c.crossfeedEnabled, (v) => pushConfig({ crossfeedEnabled: v }))
      );
      const cg = document.createElement("div"); cg.className = "ts-grid3";
      ["Jan Meier", "Chu Moy", "Default"].forEach((nm, idx) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (c.crossfeedPreset === idx ? " sel" : ""); b.textContent = nm;
        b.addEventListener("click", () => pushConfig({ crossfeedPreset: idx, crossfeedEnabled: true }));
        cg.appendChild(b);
      });
      cSp.append(cg,
        makeOptRow("Stereo Widener (>150 Hz)", "", c.wideEnabled, (v) => pushConfig({ wideEnabled: v })),
        makeSlider("Wide Level", Math.round(c.wideLevel), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ wideLevel: v }, false)),
        makeOptRow("8D Orbit Audio", "", c.pan8DEnabled, (v) => pushConfig({ pan8DEnabled: v })),
        makeSlider("8D Orbit Speed", Number(c.pan8DSpeedHz).toFixed(2), 0.05, 1.5, 0.05, (v) => `${Number(v).toFixed(2)} Hz`, (v) => pushConfig({ pan8DSpeedHz: v }, false))
      );
      body.appendChild(cSp);

      // Enhancements
      const cEnh = document.createElement("div"); cEnh.className = "ts-card";
      cEnh.append(
        makeOptRow("Dynamic Bass Boost", "Clean 100 Hz low-shelf without clipping", c.bassEnabled, (v) => pushConfig({ bassEnabled: v })),
        makeSlider("Bass Gain", Number(c.bassGainDb).toFixed(1), 0, 12, 0.5, (v) => `+${Number(v).toFixed(1)} dB`, (v) => pushConfig({ bassGainDb: v }, false)),
        makeOptRow("Sub-Bass Synthesizer (MaxxBass)", "Generates deep 35–70 Hz sub-harmonics", c.subBassEnabled, (v) => pushConfig({ subBassEnabled: v })),
        makeSlider("Sub-Bass Level", Math.round(c.subBassLevel), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ subBassLevel: v }, false)),
        makeOptRow("Aural Exciter (Air Restorer)", "Restores sparkle >6 kHz on lossy streams", c.exciterEnabled, (v) => pushConfig({ exciterEnabled: v })),
        makeSlider("Exciter Drive", Math.round(c.exciterDrive), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ exciterDrive: v }, false)),
        makeOptRow("Vocal De-Esser (5–8 kHz)", "Tames harsh sibilance", c.deesserEnabled, (v) => pushConfig({ deesserEnabled: v })),
        makeSlider("De-Esser Amount", Math.round(c.deesserAmount), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ deesserAmount: v }, false)),
        makeSlider("Subsonic HPF Filter", Math.round(c.subsonicHz), 0, 80, 5, (v) => (v < 15 ? "Off" : `${Math.round(v)} Hz`), (v) => pushConfig({ subsonicHz: v < 15 ? 0 : v }, false)),
        makeOptRow("Analog Tube Warmth", "", c.tubeEnabled, (v) => pushConfig({ tubeEnabled: v })),
        makeSlider("Tube Drive", Number(c.tubeDriveDb).toFixed(1), 0, 12, 0.5, (v) => `${Number(v).toFixed(1)} dB`, (v) => pushConfig({ tubeDriveDb: v }, false))
      );
      body.appendChild(cEnh);

      // 15-Band EQ + AutoEq
      const cEq = document.createElement("div"); cEq.className = "ts-card";
      cEq.appendChild(makeOptRow("15-Band Parametric EQ + AutoEq", "", c.eqEnabled, (v) => pushConfig({ eqEnabled: v })));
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
        sl.addEventListener("input", () => { gains[i] = Number(sl.value); pushConfig({ eqEnabled: true, eqGains: [...gains] }, false); });
        const lb = document.createElement("span"); lb.textContent = EQ_LABELS[i];
        col.append(sl, lb); rack.appendChild(col);
      }
      const bAuto = document.createElement("button"); bAuto.className = "ts-btn"; bAuto.textContent = "Import AutoEq Curve (GraphicEQ: ...)";
      bAuto.addEventListener("click", () => {
        const pasted = window.prompt("Paste AutoEq curve (GraphicEQ: 20 -1.2; 40 0.5; ...):");
        if (!pasted) return;
        const mapped = parseAutoEqText(pasted);
        if (mapped) { pushConfig({ eqEnabled: true, eqGains: mapped }); Spicetify.showNotification?.("AutoEq curve applied"); }
        else Spicetify.showNotification?.("Unrecognized AutoEq format", true);
      });
      cEq.append(rack, bAuto); body.appendChild(cEq);

      // 7-Room HRIR Convolver + Dynamics + Channel Tools
      const cMast = document.createElement("div"); cMast.className = "ts-card";
      cMast.appendChild(makeOptRow("HRIR / Real Room Convolver (7 Rooms)", "%APPDATA%\\TaurusReverb\\ir", c.convolverEnabled, (v) => pushConfig({ convolverEnabled: v, convolverFile: c.convolverFile || state.irFiles[0] || "" })));
      const sel = document.createElement("select"); sel.className = "ts-sel-input";
      const o0 = document.createElement("option"); o0.value = ""; o0.textContent = "-- Select room / HRIR --"; sel.appendChild(o0);
      for (const fn of state.irFiles) {
        const o = document.createElement("option"); o.value = fn; o.textContent = fn;
        if (fn === c.convolverFile) o.selected = true; sel.appendChild(o);
      }
      sel.addEventListener("change", () => pushConfig({ convolverFile: sel.value, convolverEnabled: Boolean(sel.value) }));
      cMast.append(sel,
        makeSlider("Convolver Mix", Math.round(c.convolverMix), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ convolverMix: v }, false)),
        makeOptRow("Late-Night Compressor", "Lifts quiet passages and tames sudden peaks", c.nightModeEnabled, (v) => pushConfig({ nightModeEnabled: v })),
        makeSlider("Night Mode Strength", Math.round(c.nightModeAmount), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ nightModeAmount: v }, false)),
        makeOptRow("3-Band Multiband Compressor (Broadcast)", "Consistent mastering-style loudness density", c.multibandEnabled, (v) => pushConfig({ multibandEnabled: v })),
        makeSlider("Multiband Drive", Math.round(c.multibandDrive), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ multibandDrive: v }, false)),
        makeOptRow("Smart ReplayGain (Auto LUFS)", "Matches real loudness across Ogg and FLAC tracks", c.smartGainEnabled, (v) => pushConfig({ smartGainEnabled: v })),
        makeSlider("Target Loudness", Math.round(c.smartGainTargetLufs), -23, -8, 1, (v) => `${Math.round(v)} LUFS`, (v) => pushConfig({ smartGainTargetLufs: v }, false)),
        makeSlider("L / R Balance", Number(c.balance).toFixed(2), -1, 1, 0.02, (v) => (Math.abs(v) < 0.02 ? "Center" : v < 0 ? `L ${Math.round(-v * 100)}%` : `R ${Math.round(v * 100)}%`), (v) => pushConfig({ balance: v }, false)),
        makeSlider("Output Gain", Number(c.outputGainDb).toFixed(1), -12, 6, 0.5, (v) => `${v >= 0 ? "+" : ""}${Number(v).toFixed(1)} dB`, (v) => pushConfig({ outputGainDb: v }, false))
      );
      const chRow = document.createElement("div"); chRow.className = "ts-grid4";
      [["Mono", "monoMode"], ["Swap L/R", "swapLR"], ["Phase L", "invertPhaseL"], ["Phase R", "invertPhaseR"]].forEach(([lbl, key]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (c[key] ? " sel" : ""); b.textContent = lbl;
        b.addEventListener("click", () => pushConfig({ [key]: !c[key] }));
        chRow.appendChild(b);
      });
      cMast.appendChild(chRow); body.appendChild(cMast);

    } else if (activeTab === "lossless") {
      // Auto-Lossless FLAC Engine
      const cSt = document.createElement("div"); cSt.className = "ts-card";
      cSt.appendChild(makeOptRow("Auto-Lossless (FLAC / WAV)", "Automatically replaces Spotify PCM with local FLAC before DSP", local.autoLossless, (v) => {
        local.autoLossless = v; saveLocalPrefs(); if (v) losslessMgr.onSongChange(); else losslessMgr.stop(); renderPanel();
      }));
      const stMap = {
        idle: "Idle (play a track with a matching local FLAC or download one below)",
        capturing: `Capturing 3 s audio fingerprint to sync ${ll.file}...`,
        matching: `Cross-correlating position in ${ll.file}...`,
        playing: `ACTIVE · ${ll.file} (${ll.fileBitDepth}b/${(ll.fileSampleRate / 1000).toFixed(1)} kHz · match ${(ll.matchScore * 100).toFixed(1)}% · ${ll.replacedSec.toFixed(0)}s)`,
        no_match: ll.error || "Local FLAC did not match the playing track.",
        error: ll.error || "Lossless playback error.",
      };
      const stBox = document.createElement("div"); stBox.className = "ts-hint";
      stBox.style.color = ll.active ? "#86efac" : (ll.state === "error" || ll.state === "no_match") ? "#fca5a5" : "rgba(255,255,255,0.74)";
      stBox.textContent = stMap[ll.state] || ll.state;
      cSt.appendChild(stBox);
      if (ll.active || ll.state === "capturing" || ll.state === "matching") {
        const acts = document.createElement("div"); acts.className = "ts-row";
        const bStop = document.createElement("button"); bStop.className = "ts-btn ts-btn-danger"; bStop.textContent = "Stop Lossless";
        bStop.addEventListener("click", () => losslessMgr.stop());
        const bRe = document.createElement("button"); bRe.className = "ts-btn"; bRe.textContent = "Re-Anchor";
        bRe.addEventListener("click", () => { const cur = getCurrentTrack(); losslessMgr.attachFile(ll.file, cur ? cur.positionSec : -1); });
        acts.append(bStop, bRe); cSt.appendChild(acts);
      }
      body.appendChild(cSt);

      // Soulseek 1-Click + Batch Playlist Queue + Real Free Disk Readout
      const cDl = document.createElement("div"); cDl.className = "ts-card";
      const tr = getCurrentTrack();
      const job = state.slsk.job || {};
      const q = state.slsk.queue || {};
      const jobActive = ["searching", "queued", "downloading"].includes(job.state);
      const r1 = document.createElement("div"); r1.className = "ts-row";
      r1.innerHTML = `<div style="min-width:0;flex:1"><div class="ts-label">Soulseek FLAC Downloader</div><div class="ts-hint" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(tr?.rawTitle ? `${tr.artist} - ${tr.rawTitle}` : "No track playing")}</div></div>`;
      if (jobActive) {
        const bc = document.createElement("button"); bc.className = "ts-btn ts-btn-danger"; bc.textContent = "Cancel";
        bc.addEventListener("click", () => losslessMgr.cancelDownload()); r1.appendChild(bc);
      } else {
        const bg = document.createElement("button"); bg.className = "ts-btn ts-btn-pri"; bg.textContent = "Download FLAC";
        bg.disabled = !state.slsk.available || !state.slsk.configured || !tr?.rawTitle || tr.isEpisode;
        bg.style.opacity = bg.disabled ? "0.45" : "1";
        bg.addEventListener("click", () => losslessMgr.downloadCurrentTrack()); r1.appendChild(bg);
      }
      cDl.appendChild(r1);
      if (jobActive || job.state === "done" || job.state === "error") {
        const ji = document.createElement("div"); ji.className = "ts-hint";
        ji.style.color = job.state === "error" ? "#fca5a5" : job.state === "done" ? "#86efac" : "rgba(255,255,255,0.80)";
        ji.textContent = job.error || job.detail || job.state; cDl.appendChild(ji);
        if (jobActive) {
          const pr = document.createElement("div"); pr.className = "ts-prog";
          pr.innerHTML = `<div class="ts-prog-bar" style="width:${Math.max(6, Math.round((job.progress || 0) * 100))}%"></div>`;
          cDl.appendChild(pr);
        }
      }
      const qr = document.createElement("div"); qr.className = "ts-wrap";
      const bEnq = document.createElement("button"); bEnq.className = "ts-btn"; bEnq.textContent = "Queue Active Playlist (FLAC)";
      bEnq.disabled = !state.slsk.available || !state.slsk.configured;
      bEnq.addEventListener("click", () => losslessMgr.enqueueCurrentContext());
      qr.appendChild(bEnq);
      if (q.remaining > 0) {
        const bP = document.createElement("button"); bP.className = "ts-btn"; bP.textContent = q.paused ? "Resume Queue" : "Pause Queue";
        bP.addEventListener("click", () => losslessMgr.queueAction(q.paused ? "resume" : "pause"));
        const bC = document.createElement("button"); bC.className = "ts-btn ts-btn-danger"; bC.textContent = "Clear";
        bC.addEventListener("click", () => losslessMgr.queueAction("clear"));
        qr.append(bP, bC);
      }
      cDl.appendChild(qr);

      // Real disk space stats (never hardcoded 10 GB)
      const diskUsedStr = (q.diskUsedMb || 0) >= 1024 ? `${((q.diskUsedMb || 0) / 1024).toFixed(2)} GB` : `${Math.round(q.diskUsedMb || 0)} MB`;
      const freeStr = q.diskFreeGb > 0 ? `${Number(q.diskFreeGb).toFixed(1)} GB free / ${Number(q.diskTotalGb || 0).toFixed(0)} GB drive` : "Checking disk space...";
      const limitStr = local.slskMaxGb > 0 ? ` · Limit: ${local.slskMaxGb} GB` : " · Limit: Unlimited";
      const qi = document.createElement("div"); qi.className = "ts-hint";
      qi.textContent = (q.total > 0 ? `Queue: ${q.completed || 0}/${q.total || 0} done (${q.remaining || 0} left) · ` : "") +
        `Library: ${diskUsedStr} · Disk: ${freeStr}${limitStr}`;
      cDl.appendChild(qi);

      const qLimSel = document.createElement("select"); qLimSel.className = "ts-sel-input";
      [[0, "Download Quota: Unlimited (use real free disk space)"], [25, "Download Quota: 25 GB"], [50, "Download Quota: 50 GB"], [100, "Download Quota: 100 GB"]].forEach(([gb, lbl]) => {
        const o = document.createElement("option"); o.value = String(gb); o.textContent = lbl;
        if ((local.slskMaxGb || 0) === gb) o.selected = true;
        qLimSel.appendChild(o);
      });
      qLimSel.addEventListener("change", () => { local.slskMaxGb = Number(qLimSel.value); saveLocalPrefs(); renderPanel(); });
      cDl.appendChild(qLimSel);
      body.appendChild(cDl);

      // Soulseek Account
      const cAcc = document.createElement("div"); cAcc.className = "ts-card";
      if (state.slsk.configured) {
        const r = document.createElement("div"); r.className = "ts-row";
        r.innerHTML = `<div><div class="ts-label">Soulseek: ${escHtml(state.slsk.username)}</div><div class="ts-hint">Credentials encrypted with Windows DPAPI</div></div>`;
        const bo = document.createElement("button"); bo.className = "ts-btn ts-btn-danger"; bo.textContent = "Sign Out";
        bo.addEventListener("click", () => losslessMgr.logoutAccount()); r.appendChild(bo); cAcc.appendChild(r);
      } else {
        const h = document.createElement("div"); h.innerHTML = `<div class="ts-label">Soulseek Account (Free)</div><div class="ts-hint">Stored locally with Windows DPAPI encryption</div>`;
        const uI = document.createElement("input"); uI.className = "ts-sel-input"; uI.placeholder = "Soulseek username"; uI.value = slskUserDraft;
        uI.addEventListener("input", () => { slskUserDraft = uI.value; });
        const pI = document.createElement("input"); pI.className = "ts-sel-input"; pI.type = "password"; pI.placeholder = "Password"; pI.value = slskPassDraft;
        pI.addEventListener("input", () => { slskPassDraft = pI.value; });
        const bs = document.createElement("button"); bs.className = "ts-btn ts-btn-pri"; bs.textContent = slskBusy ? "Verifying..." : "Verify & Save";
        bs.disabled = slskBusy || !state.slsk.available;
        bs.addEventListener("click", () => losslessMgr.saveAccount(slskUserDraft.trim(), slskPassDraft));
        cAcc.append(h, uI, pI, bs);
      }
      if (slskFeedback) { const fb = document.createElement("div"); fb.className = "ts-hint"; fb.style.color = "#fcd34d"; fb.textContent = slskFeedback; cAcc.appendChild(fb); }
      body.appendChild(cAcc);

      // 24-bit WAV Internal Stream Recorder
      const cRec = document.createElement("div"); cRec.className = "ts-card";
      const rr = document.createElement("div"); rr.className = "ts-row";
      rr.innerHTML = `<div><div class="ts-label">Internal 24-bit WAV Recorder</div><div class="ts-hint">${escHtml(sys.recording ? `Recording ${sys.recordFile} (${sys.recordSec.toFixed(1)}s)` : "%APPDATA%\\TaurusReverb\\recordings\\")}</div></div>`;
      if (sys.recording) {
        const bSt = document.createElement("button"); bSt.className = "ts-btn ts-btn-danger"; bSt.textContent = "Stop REC";
        bSt.addEventListener("click", () => fetch(`${API}/api/record/stop`, { method: "POST" }).then(() => fetchState(true)));
        rr.appendChild(bSt);
      } else {
        const bPost = document.createElement("button"); bPost.className = "ts-btn ts-btn-pri"; bPost.textContent = "REC Post-DSP";
        bPost.addEventListener("click", () => fetch(`${API}/api/record/start`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: tr?.rawTitle ? `${tr.artist} - ${tr.rawTitle}` : "Spotify-Mix", postDsp: true }) }).then(() => fetchState(true)));
        const bDry = document.createElement("button"); bDry.className = "ts-btn"; bDry.textContent = "REC Dry";
        bDry.addEventListener("click", () => fetch(`${API}/api/record/start`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: tr?.rawTitle ? `${tr.artist} - ${tr.rawTitle} (Dry)` : "Spotify-Dry", postDsp: false }) }).then(() => fetchState(true)));
        rr.append(bPost, bDry);
      }
      cRec.appendChild(rr); body.appendChild(cRec);

      // Local Lossless Library
      const cLib = document.createElement("div"); cLib.className = "ts-card";
      const lr = document.createElement("div"); lr.className = "ts-row";
      lr.innerHTML = `<div><div class="ts-label">Local Lossless Library (${state.losslessFiles.length})</div><div class="ts-hint">%APPDATA%\\TaurusReverb\\lossless</div></div>`;
      const bRf = document.createElement("button"); bRf.className = "ts-btn"; bRf.textContent = "Refresh";
      bRf.addEventListener("click", () => losslessMgr.refreshFiles().then(() => renderPanel())); lr.appendChild(bRf); cLib.appendChild(lr);
      if (!state.losslessFiles.length) {
        const emp = document.createElement("div"); emp.className = "ts-hint"; emp.textContent = "No local .flac/.wav files yet."; cLib.appendChild(emp);
      } else {
        for (const f of state.losslessFiles.slice(0, 30)) {
          const it = document.createElement("div"); it.className = "ts-ll-item" + (ll.active && ll.file === f.name ? " active" : "");
          const mb = (f.sizeBytes / 1048576).toFixed(1);
          const rk = f.sampleRate ? `${(f.sampleRate / 1000).toFixed(f.sampleRate % 1000 ? 1 : 0)} kHz` : "?";
          it.innerHTML = `<div style="min-width:0"><div class="ts-ll-name">${escHtml(f.name)}</div><div class="ts-ll-meta">${f.bitDepth || "?"}b · ${rk} · ${mb} MB</div></div>`;
          const bs = document.createElement("div"); bs.style.cssText = "display:flex;gap:4px";
          const bp = document.createElement("button"); bp.className = "ts-btn"; bp.textContent = "Anchor";
          bp.addEventListener("click", () => { const cur = getCurrentTrack(); losslessMgr.attachFile(f.name, cur ? cur.positionSec : -1); });
          const bd = document.createElement("button"); bd.className = "ts-btn ts-btn-danger"; bd.textContent = "✕";
          bd.addEventListener("click", () => losslessMgr.deleteFile(f.name));
          bs.append(bp, bd); it.appendChild(bs); cLib.appendChild(it);
        }
      }
      body.appendChild(cLib);

    } else if (activeTab === "ambient") {
      // Native WASAPI Ambient Sounds + Sleep Timer
      const cAmb = document.createElement("div"); cAmb.className = "ts-card";
      cAmb.appendChild(makeOptRow(
        "Ambient Sounds (Native WASAPI Mixer)",
        state.connected ? "Synthesized directly in C++ WASAPI (plays smoothly even while paused)" : "Standalone WebAudio Mode",
        local.ambientEnabled,
        (v) => { local.ambientEnabled = v; saveLocalPrefs(); ambientEngine.sync(); syncButton(); renderPanel(); }
      ));
      cAmb.appendChild(makeSlider("Ambient Master Volume", Math.round(local.ambientMaster * 100), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => {
        local.ambientMaster = v / 100; saveLocalPrefs(); ambientEngine.sync();
      }));
      for (const [key, label] of [["rain", "Rain"], ["fire", "Crackling Fire"], ["ocean", "Ocean Waves"], ["brown", "Brown Noise (Focus)"], ["cafe", "Coffee Shop Murmur"]]) {
        cAmb.appendChild(makeSlider(label, Math.round((local.ambientLevels[key] || 0) * 100), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => {
          local.ambientLevels[key] = v / 100;
          if (v > 0 && !local.ambientEnabled) local.ambientEnabled = true;
          saveLocalPrefs(); ambientEngine.sync(); syncButton();
        }));
      }
      cAmb.appendChild(makeOptRow("Pause ambient during podcasts", "", local.ambientPodcastPause, (v) => { local.ambientPodcastPause = v; saveLocalPrefs(); renderPanel(); }));
      const rem = ambientEngine.remainingText();
      const sLbl = document.createElement("div"); sLbl.className = "ts-hint";
      sLbl.textContent = rem ? `Sleep timer active: ${rem}` : "Sleep Timer:";
      const sg = document.createElement("div"); sg.className = "ts-grid3";
      for (const mins of [0, 15, 30, 45, 60]) {
        const b = document.createElement("button"); b.className = "ts-pill" + (local.sleepMinutes === mins ? " sel" : "");
        b.textContent = mins === 0 ? "Off" : `${mins} min`;
        b.addEventListener("click", () => { ambientEngine.setSleepTimer(mins); renderPanel(); });
        sg.appendChild(b);
      }
      cAmb.append(sLbl, sg); body.appendChild(cAmb);

    } else if (activeTab === "dj") {
      // Live Meters (updated in-place without rebuilding DOM)
      const cM = document.createElement("div"); cM.className = "ts-card";
      const mt = state.meters;
      cM.innerHTML = `<div class="ts-label">Live WASAPI Meters</div>
        <div class="ts-grid3">
          <div class="ts-pill" style="cursor:default">BPM<small id="ts-m-bpm">${mt.bpm > 0 ? Math.round(mt.bpm) + " BPM" : "Detecting..."}</small></div>
          <div class="ts-pill" style="cursor:default">LUFS<small id="ts-m-lufs">${mt.lufs > -65 ? mt.lufs.toFixed(1) + " LUFS" : "-∞"}</small></div>
          <div class="ts-pill" style="cursor:default">True Peak<small id="ts-m-peak">${mt.truePeakDb > -80 ? mt.truePeakDb.toFixed(1) + " dBFS" : "-∞"}</small></div>
        </div>`;
      body.appendChild(cM);

      // AutoMix DJ + Live Test Button
      const cDj = document.createElement("div"); cDj.className = "ts-card";
      cDj.append(
        makeOptRow(
          "AutoMix DJ (EQ-Swap Crossfade)",
          "Sweeps HPF out at track end, transitions cleanly, and drops LPF into next track",
          local.autoMixEnabled,
          (v) => { local.autoMixEnabled = v; saveLocalPrefs(); djTools.resetAutoMixDsp(); djTools.ensureAutoMixLoop(); syncButton(); renderPanel(); }
        ),
        makeSlider("AutoMix Transition Window", local.autoMixSec || 6, 3, 12, 1, (v) => `${Math.round(v)} s`, (v) => { local.autoMixSec = v; saveLocalPrefs(); })
      );
      const amRow = document.createElement("div"); amRow.className = "ts-row";
      amRow.innerHTML = `<div class="ts-hint">Status: <b id="ts-am-status" style="color:#93c5fd">${escHtml(djTools.getAutoMixStatus())}</b></div>`;
      const bTestAm = document.createElement("button"); bTestAm.className = "ts-btn ts-btn-pri"; bTestAm.textContent = "Test AutoMix Now";
      bTestAm.addEventListener("click", () => djTools.testAutoMixNow());
      amRow.appendChild(bTestAm);
      cDj.appendChild(amRow);

      cDj.append(
        makeOptRow("Stop After Current Track", "Automatically pauses once this song ends", local.stopAfterTrack, (v) => { local.stopAfterTrack = v; saveLocalPrefs(); renderPanel(); }),
        makeOptRow("Smooth Play/Pause Fade (WASAPI)", "Eliminates harsh clicks on play/pause", c.smoothFadeEnabled, (v) => pushConfig({ smoothFadeEnabled: v })),
        makeOptRow("Trim Silence", "Automatically skips long dead air / hidden tracks", c.trimSilenceEnabled, (v) => { pushConfig({ trimSilenceEnabled: v }); visualizer.sync(); }),
        makeOptRow("Mouse Wheel Fine Control", "Volume ±2% & Seek ±5s over playbar controls", local.wheelFineControl, (v) => { local.wheelFineControl = v; saveLocalPrefs(); renderPanel(); })
      );
      const qActs = document.createElement("div"); qActs.className = "ts-wrap";
      const bShuf = document.createElement("button"); bShuf.className = "ts-btn ts-btn-pri"; bShuf.textContent = "True Shuffle (Fisher-Yates)";
      bShuf.addEventListener("click", () => djTools.trueShuffleQueue());
      const bRad = document.createElement("button"); bRad.className = "ts-btn"; bRad.textContent = "Smart Radio (Fresh Tracks)";
      bRad.addEventListener("click", () => djTools.startSmartRadio());
      qActs.append(bShuf, bRad); cDj.appendChild(qActs);
      body.appendChild(cDj);

      // A-B Loop & Track Bookmarks
      const cLp = document.createElement("div"); cLp.className = "ts-card";
      const lp = djTools.getLoop();
      const fmtS = (ms) => ms == null ? "--:--" : `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
      cLp.innerHTML = `<div class="ts-label">A-B Loop & Timestamps</div><div class="ts-hint">Active Loop: A = ${fmtS(lp.a)} · B = ${fmtS(lp.b)}</div>`;
      const lpBtns = document.createElement("div"); lpBtns.className = "ts-wrap";
      const bA = document.createElement("button"); bA.className = "ts-btn"; bA.textContent = "Set A"; bA.addEventListener("click", djTools.setA);
      const bB = document.createElement("button"); bB.className = "ts-btn"; bB.textContent = "Set B"; bB.addEventListener("click", djTools.setB);
      const bCl = document.createElement("button"); bCl.className = "ts-btn ts-btn-danger"; bCl.textContent = "Clear Loop"; bCl.addEventListener("click", djTools.clearLoop);
      const bBm = document.createElement("button"); bBm.className = "ts-btn ts-btn-pri"; bBm.textContent = "+ Bookmark";
      bBm.addEventListener("click", () => {
        const cur = getCurrentTrack(); if (!cur?.uri) return;
        const lbl = window.prompt("Bookmark label:", `Drop ${fmtS(cur.positionMs)}`) || fmtS(cur.positionMs);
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
          b.title = "Click to jump · Right-click to remove";
          b.addEventListener("click", () => Spicetify.Player?.seek?.(bm.ms));
          b.addEventListener("contextmenu", (e) => { e.preventDefault(); bms.splice(idx, 1); saveLocalPrefs(); renderPanel(); });
          bWrap.appendChild(b);
        });
        cLp.appendChild(bWrap);
      }
      body.appendChild(cLp);

      // Artist & Keyword Blocklist Auto-Skip
      const cBlk = document.createElement("div"); cBlk.className = "ts-card";
      cBlk.innerHTML = `<div class="ts-label">Artist & Keyword Blocklist (Auto-Skip)</div><div class="ts-hint">Instantly skips matching tracks in radio, mixes, or playlists</div>`;
      const blkBtns = document.createElement("div"); blkBtns.className = "ts-wrap";
      const bBA = document.createElement("button"); bBA.className = "ts-btn"; bBA.textContent = "+ Block Artist";
      bBA.addEventListener("click", () => {
        const cur = getCurrentTrack();
        const name = window.prompt("Artist to block:", cur?.artist?.split(",")[0] || "");
        if (name && !local.blockedArtists.includes(name.trim())) { local.blockedArtists.push(name.trim()); saveLocalPrefs(); renderPanel(); }
      });
      const bBK = document.createElement("button"); bBK.className = "ts-btn"; bBK.textContent = "+ Block Keyword (e.g. remix, live)";
      bBK.addEventListener("click", () => {
        const kw = window.prompt("Title keyword to auto-skip:");
        if (kw && !local.blockedKeywords.includes(kw.trim())) { local.blockedKeywords.push(kw.trim()); saveLocalPrefs(); renderPanel(); }
      });
      blkBtns.append(bBA, bBK); cBlk.appendChild(blkBtns);
      const chips = document.createElement("div"); chips.className = "ts-wrap";
      local.blockedArtists.forEach((a, i) => {
        const ch = document.createElement("button"); ch.className = "ts-btn ts-btn-danger"; ch.textContent = `Artist: ${a} ✕`;
        ch.addEventListener("click", () => { local.blockedArtists.splice(i, 1); saveLocalPrefs(); renderPanel(); }); chips.appendChild(ch);
      });
      local.blockedKeywords.forEach((k, i) => {
        const ch = document.createElement("button"); ch.className = "ts-btn ts-btn-danger"; ch.textContent = `Keyword: ${k} ✕`;
        ch.addEventListener("click", () => { local.blockedKeywords.splice(i, 1); saveLocalPrefs(); renderPanel(); }); chips.appendChild(ch);
      });
      if (chips.childElementCount) cBlk.appendChild(chips);
      body.appendChild(cBlk);

    } else if (activeTab === "lyrics") {
      // Animated Artwork, Animated Wallpapers & Floating PiP Bar
      const cMot = document.createElement("div"); cMot.className = "ts-card";
      cMot.append(
        makeOptRow("Animated Artwork (Apple Music + Canvas)", "Loops official Apple Music motion art / Spotify Canvas on app covers, floating bar & fullscreen", local.animatedArtwork, (v) => {
          local.animatedArtwork = v; saveLocalPrefs(); coverEngine.syncVisuals(); renderPanel();
        }),
        makeOptRow("Animated Wallpaper Backdrop", "Live blurred Apple Music / Spotify Canvas video behind Spotify (when album has animated art)", local.animatedWallpaper, (v) => {
          local.animatedWallpaper = v; saveLocalPrefs(); applyUiTweaks(); coverEngine.syncVisuals(); renderPanel();
        }),
        makeOptRow("HD Cover Art (Apple Music / Deezer 1400px)", "", local.hdCovers, (v) => {
          local.hdCovers = v; saveLocalPrefs(); coverEngine.loadMotionForTrack(getCurrentTrack()); renderPanel();
        })
      );
      const mStat = document.createElement("div"); mStat.className = "ts-hint"; mStat.id = "ts-motion-status";
      mStat.style.color = "#bae6fd";
      mStat.textContent = coverEngine.getMotionStatusText();
      cMot.appendChild(mStat);

      const motBtns = document.createElement("div"); motBtns.className = "ts-wrap";
      const bPip = document.createElement("button"); bPip.className = "ts-btn ts-btn-pri";
      bPip.textContent = floatingPipBar.isOpen() ? "Close Animated Floating Bar" : "Open Animated Floating Bar (PiP)";
      bPip.addEventListener("click", () => { if (floatingPipBar.isOpen()) { floatingPipBar.close(); renderPanel(); } else floatingPipBar.open(); });
      const bFs = document.createElement("button"); bFs.className = "ts-btn"; bFs.textContent = "Cinematic Fullscreen (Shift+F)";
      bFs.addEventListener("click", () => { setOpen(false); fullscreenView.setOpen(true); });
      motBtns.append(bPip, bFs);
      cMot.appendChild(motBtns);
      body.appendChild(cMot);

      // Synced Lyrics + Fixed Romanization & Translation
      const cLy = document.createElement("div"); cLy.className = "ts-card";
      cLy.append(
        makeOptRow("Synced Lyrics Overlay (LRCLIB)", "Zero login, <5 MB RAM · click overlay to hide", local.lyricsEnabled, (v) => {
          local.lyricsEnabled = v; saveLocalPrefs(); if (v) lyricsEngine.loadForTrack(getCurrentTrack(), true); lyricsEngine.renderOverlay(); renderPanel();
        }),
        makeOptRow("Romanize Lyrics (JP Kanji/Kana, KR, RU, GR)", "Instant phonetics for Japanese, Korean, Cyrillic, Greek & more", local.lyricsRomanize, (v) => {
          local.lyricsRomanize = v;
          if (v) local.lyricsEnabled = true;
          saveLocalPrefs();
          lyricsEngine.loadForTrack(getCurrentTrack(), true);
          renderPanel();
        }),
        makeOptRow("Live Lyrics Translation", "Translates current track lines into target language", local.lyricsTranslate, (v) => {
          local.lyricsTranslate = v;
          if (v) local.lyricsEnabled = true;
          saveLocalPrefs();
          lyricsEngine.loadForTrack(getCurrentTrack(), true);
          renderPanel();
        })
      );
      const lSel = document.createElement("select"); lSel.className = "ts-sel-input";
      [["en", "Translate to: English"], ["es", "Translate to: Spanish"], ["fr", "Translate to: French"], ["de", "Translate to: German"], ["pt", "Translate to: Portuguese"], ["ja", "Translate to: Japanese"], ["ko", "Translate to: Korean"]].forEach(([code, lbl]) => {
        const o = document.createElement("option"); o.value = code; o.textContent = lbl;
        if ((local.lyricsTranslateLang || "en") === code) o.selected = true;
        lSel.appendChild(o);
      });
      lSel.addEventListener("change", () => {
        local.lyricsTranslateLang = lSel.value; saveLocalPrefs();
        if (local.lyricsTranslate) lyricsEngine.loadForTrack(getCurrentTrack(), true);
      });
      const lyPrev = document.createElement("div"); lyPrev.className = "ts-preview"; lyPrev.id = "ts-lyrics-preview";
      lyPrev.innerHTML = lyricsEngine.renderPreviewHtml();
      const bCr = document.createElement("button"); bCr.className = "ts-btn"; bCr.textContent = "Track Credits & Info (MusicBrainz)";
      bCr.addEventListener("click", async () => { creditsPreview = "Querying MusicBrainz..."; renderPanel(); creditsPreview = await fetchTrackCredits(getCurrentTrack()); renderPanel(); });
      cLy.append(lSel, lyPrev, bCr);
      if (creditsPreview) { const cp = document.createElement("div"); cp.className = "ts-hint"; cp.style.color = "#bae6fd"; cp.textContent = creditsPreview; cLy.appendChild(cp); }
      body.appendChild(cLy);

      // 60 FPS Live Visualizer
      const cViz = document.createElement("div"); cViz.className = "ts-card";
      cViz.appendChild(makeOptRow("Live 60 FPS Audio Visualizer", "Smooth requestAnimationFrame rendering over real WASAPI PCM", local.visualizer, (v) => { local.visualizer = v; saveLocalPrefs(); visualizer.sync(); renderPanel(); }));
      const vm = document.createElement("div"); vm.className = "ts-grid4";
      [["bars", "FFT Bars"], ["mirror", "Mirrored"], ["scope", "Oscilloscope"], ["vu", "VU Meter"]].forEach(([id, lbl]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (local.vizMode === id ? " sel" : ""); b.textContent = lbl;
        b.addEventListener("click", () => { local.vizMode = id; local.visualizer = true; saveLocalPrefs(); visualizer.sync(); renderPanel(); });
        vm.appendChild(b);
      });
      cViz.appendChild(vm); body.appendChild(cViz);

      // Themes, Typography, Zen Mode, Title Cleaner
      const cTh = document.createElement("div"); cTh.className = "ts-card";
      cTh.innerHTML = `<div class="ts-label">Visual Theme & Typography</div>`;
      const tg = document.createElement("div"); tg.className = "ts-grid3";
      [["taurusGlass", "TaurusGlass"], ["amoled", "AMOLED #000"], ["appleDark", "Apple Dark"], ["appleLight", "Apple Light"], ["spotifyClean", "Spotify Clean"]].forEach(([id, lbl]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (local.themePreset === id ? " sel" : ""); b.textContent = lbl;
        b.addEventListener("click", () => { local.themePreset = id; saveLocalPrefs(); applyUiTweaks(); coverEngine.applyAnimatedBackdrop(); renderPanel(); });
        tg.appendChild(b);
      });
      const fSel = document.createElement("select"); fSel.className = "ts-sel-input";
      [["", "Default System Font"], ["Segoe UI Variable", "Segoe UI Variable"], ["Inter", "Inter"], ["Consolas", "Consolas Mono"], ["Georgia", "Georgia Serif"]].forEach(([val, lbl]) => {
        const o = document.createElement("option"); o.value = val; o.textContent = lbl; if (local.customFont === val) o.selected = true; fSel.appendChild(o);
      });
      fSel.addEventListener("change", () => { local.customFont = fSel.value; saveLocalPrefs(); applyUiTweaks(); });
      cTh.append(tg, fSel,
        makeOptRow("Zen Mode (Hide Sidebars)", "", local.zenMode, (v) => { local.zenMode = v; saveLocalPrefs(); applyUiTweaks(); renderPanel(); }),
        makeOptRow("Title Cleaner", "Strips '- Remastered' / '(Deluxe)' tags in Now Playing", local.titleCleaner, (v) => { local.titleCleaner = v; saveLocalPrefs(); applyDomTitleCleaner(); renderPanel(); }),
        makeOptRow("Hide Merch & Concert Shelves", "", local.hideMerchConcerts, (v) => { local.hideMerchConcerts = v; saveLocalPrefs(); applyUiTweaks(); renderPanel(); }),
        makeOptRow("Hide Home Chips & Short Videos", "", local.hideHomeChips, (v) => { local.hideHomeChips = v; local.hideVideosDj = v; saveLocalPrefs(); applyUiTweaks(); renderPanel(); })
      );
      body.appendChild(cTh);

    } else if (activeTab === "stats") {
      // Listening Stats / Local Wrapped
      const sum = playStats.computeSummary();
      const cWr = document.createElement("div"); cWr.className = "ts-card";
      cWr.innerHTML = `<div class="ts-label">Live Local Wrapped (Play Log)</div>
        <div class="ts-grid3">
          <div class="ts-pill" style="cursor:default">Plays<small>${sum.totalPlays}</small></div>
          <div class="ts-pill" style="cursor:default">Minutes<small>${sum.totalMins} min</small></div>
          <div class="ts-pill" style="cursor:default">Peak Hour<small>${String(sum.peakHour).padStart(2, "0")}:00</small></div>
        </div>`;
      if (sum.topArtists.length) {
        const ta = document.createElement("div"); ta.className = "ts-hint";
        ta.innerHTML = `<b>Top Artists:</b> ` + sum.topArtists.slice(0, 5).map(([n, cnt]) => `${escHtml(n)} (${cnt})`).join(" · ");
        cWr.appendChild(ta);
      }
      if (sum.topTracks.length) {
        const tt = document.createElement("div"); tt.className = "ts-hint";
        tt.innerHTML = `<b>Top Tracks:</b><br>` + sum.topTracks.slice(0, 5).map(([n, cnt]) => `• ${escHtml(n)} (${cnt}x)`).join("<br>");
        cWr.appendChild(tt);
      }
      body.appendChild(cWr);

      // Custom Tags
      const cTag = document.createElement("div"); cTag.className = "ts-card";
      const rT = document.createElement("div"); rT.className = "ts-row";
      rT.innerHTML = `<span class="ts-label">Custom Mood Tags</span>`;
      const bAddTag = document.createElement("button"); bAddTag.className = "ts-btn ts-btn-pri"; bAddTag.textContent = "+ Tag Current";
      bAddTag.addEventListener("click", () => {
        const cur = getCurrentTrack(); if (!cur?.uri) return;
        const tag = window.prompt("Tag name (e.g. gym, night, focus):")?.trim().toLowerCase().replace(/^#/, "");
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
          Spicetify.showNotification?.(`Queued ${uris.length} tracks from #${tg}`);
        });
        tw.appendChild(b);
      }
      if (!tw.childElementCount) tw.innerHTML = `<span class="ts-hint">Tag tracks to launch instant mood queues anytime.</span>`;
      cTag.appendChild(tw); body.appendChild(cTag);

      // Playlist Deduplicator & Backup + Era Search
      const cPl = document.createElement("div"); cPl.className = "ts-card";
      cPl.innerHTML = `<div class="ts-label">Playlists: Deduplicator, Export & Quick Filters</div>`;
      const pb = document.createElement("div"); pb.className = "ts-wrap";
      const bDedup = document.createElement("button"); bDedup.className = "ts-btn ts-btn-danger"; bDedup.textContent = "Remove Duplicates";
      bDedup.addEventListener("click", () => playlistTools.removeDuplicates());
      const bJson = document.createElement("button"); bJson.className = "ts-btn"; bJson.textContent = "Export JSON";
      bJson.addEventListener("click", () => playlistTools.exportPlaylist("json"));
      const bCsv = document.createElement("button"); bCsv.className = "ts-btn"; bCsv.textContent = "CSV";
      bCsv.addEventListener("click", () => playlistTools.exportPlaylist("csv"));
      const bM3u = document.createElement("button"); bM3u.className = "ts-btn"; bM3u.textContent = "M3U";
      bM3u.addEventListener("click", () => playlistTools.exportPlaylist("m3u"));
      pb.append(bDedup, bJson, bCsv, bM3u); cPl.appendChild(pb);

      const sf = document.createElement("div"); sf.className = "ts-wrap";
      [["90s", "year:1990-1999"], ["2000s", "year:2000-2009"], ["2010s", "year:2010-2019"], ["2020s", "year:2020-2026"]].forEach(([lbl, q]) => {
        const b = document.createElement("button"); b.className = "ts-btn"; b.textContent = `Search ${lbl}`;
        b.addEventListener("click", () => { Spicetify.Platform?.History?.push?.(`/search/${encodeURIComponent(q)}`); setOpen(false); });
        sf.appendChild(b);
      });
      cPl.appendChild(sf); body.appendChild(cPl);

      // Extended History Search (up to 10,000 plays)
      const cHi = document.createElement("div"); cHi.className = "ts-card";
      const hIn = document.createElement("input"); hIn.className = "ts-sel-input"; hIn.placeholder = "Search local play history (up to 10,000 tracks)...";
      hIn.value = historyQuery;
      hIn.addEventListener("input", () => { historyQuery = hIn.value; });
      const bH = document.createElement("button"); bH.className = "ts-btn"; bH.textContent = "Filter History";
      bH.addEventListener("click", () => renderPanel());
      cHi.append(hIn, bH);
      const qLow = historyQuery.trim().toLowerCase();
      const hits = playStats.loadLog().slice().reverse().filter((e) => !qLow || `${e.artist} ${e.title}`.toLowerCase().includes(qLow)).slice(0, 12);
      for (const h of hits) {
        const row = document.createElement("div"); row.className = "ts-ll-item";
        const dt = new Date(h.ts).toLocaleString([], { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
        row.innerHTML = `<div style="min-width:0"><div class="ts-ll-name">${escHtml(h.artist)} — ${escHtml(h.title)}</div><div class="ts-ll-meta">${dt}${h.lossless ? " · LOSSLESS" : ""}</div></div>`;
        cHi.appendChild(row);
      }
      body.appendChild(cHi);

    } else if (activeTab === "system") {
      // Desktop Integrations & Audio Device Profiles
      const cSys = document.createElement("div"); cSys.className = "ts-card";
      cSys.append(
        makeOptRow("Auto-Switch DSP Profile per Output Device", `Current: ${sys.audioDeviceName || "Detecting..."}`, local.autoDeviceProfiles, (v) => { local.autoDeviceProfiles = v; saveLocalPrefs(); renderPanel(); })
      );
      if (sys.audioDeviceName) {
        const dSel = document.createElement("select"); dSel.className = "ts-sel-input";
        const d0 = document.createElement("option"); d0.value = ""; d0.textContent = `-- Assign profile to "${sys.audioDeviceName.slice(0, 32)}" --`; dSel.appendChild(d0);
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
        makeOptRow("Smart Auto-Ducking (Discord / Apps)", sys.duckingActive ? "Active: lowering Spotify volume right now" : "Ducks Spotify when another app plays voice/audio", c.duckEnabled, (v) => pushConfig({ duckEnabled: v })),
        makeSlider("Ducking Attenuation", Math.round(c.duckAmountDb), -24, -3, 1, (v) => `${Math.round(v)} dB`, (v) => pushConfig({ duckAmountDb: v }, false)),
        makeOptRow("Global Windows Hotkeys", "Ctrl+Alt+R Reverb · K Karaoke · L Lossless · S Spatial · M Master · B Ambient · H HUD", c.hotkeysEnabled, (v) => pushConfig({ hotkeysEnabled: v })),
        makeOptRow("Native Glass Mini-HUD (Always-on-Top)", "GDI+ translucent Dynamic Island pill with real cover art & transport controls", c.miniHudEnabled, (v) => pushConfig({ miniHudEnabled: v }))
      );
      const bPipSys = document.createElement("button"); bPipSys.className = "ts-btn ts-btn-pri";
      bPipSys.textContent = floatingPipBar.isOpen() ? "Close Animated Floating Bar (PiP)" : "Open Animated Floating Bar (Video Artwork PiP)";
      bPipSys.addEventListener("click", () => { if (floatingPipBar.isOpen()) { floatingPipBar.close(); renderPanel(); } else floatingPipBar.open(); });
      cSys.append(bPipSys,
        makeOptRow("Track Change OSD Toast", "Discreet desktop notification when Spotify is minimized", c.osdToastEnabled, (v) => pushConfig({ osdToastEnabled: v })),
        makeOptRow("Native Discord Rich Presence", sys.discordConnected ? "Connected to Discord IPC" : "Displays Lossless/DSP badge in Discord", c.discordRpcEnabled, (v) => pushConfig({ discordRpcEnabled: v })),
        makeOptRow("WASAPI Exclusive Mode (Experimental)", "Applies on next output device or track switch", c.exclusiveMode, (v) => pushConfig({ exclusiveMode: v }))
      );
      body.appendChild(cSys);

      // Web Jam LAN, OBS Widget & RGB Ambilight
      const cNet = document.createElement("div"); cNet.className = "ts-card";
      cNet.append(
        makeOptRow("Web Jam LAN Remote (Wi-Fi)", "Control Spotify from any phone or browser on your LAN", c.webJamEnabled, (v) => pushConfig({ webJamEnabled: v })),
        makeOptRow("LAN Audio Streaming (/stream.wav)", "Listen to processed WASAPI audio from another device", c.lanStreamEnabled, (v) => pushConfig({ lanStreamEnabled: v }))
      );
      if ((c.webJamEnabled || c.lanStreamEnabled) && state.webJam.urls.length) {
        const u = state.webJam.urls[0];
        const ub = document.createElement("div"); ub.className = "ts-url"; ub.textContent = `${u}  (click to copy)`;
        ub.addEventListener("click", () => { navigator.clipboard?.writeText?.(u); Spicetify.showNotification?.("Copied URL: " + u); });
        cNet.appendChild(ub);
      }
      const obsBox = document.createElement("div"); obsBox.className = "ts-url"; obsBox.textContent = `OBS Browser Source: ${API}/obs  (click to copy)`;
      obsBox.addEventListener("click", () => { navigator.clipboard?.writeText?.(`${API}/obs`); Spicetify.showNotification?.("OBS widget URL copied"); });
      cNet.appendChild(obsBox);

      cNet.appendChild(makeOptRow("RGB / Ambilight Bridge (WLED / OpenRGB / Hue)", "Syncs LEDs with dominant cover color or live bass", local.rgb.enabled, (v) => {
        local.rgb.enabled = v; saveLocalPrefs(); coverEngine.syncRgbConfig(); visualizer.sync(); renderPanel();
      }));
      if (local.rgb.enabled) {
        const wIn = document.createElement("input"); wIn.className = "ts-sel-input"; wIn.placeholder = "WLED IP (e.g. 192.168.1.50)"; wIn.value = local.rgb.wledIp || "";
        wIn.addEventListener("change", () => { local.rgb.wledIp = wIn.value.trim(); saveLocalPrefs(); coverEngine.syncRgbConfig(); });
        const oIn = document.createElement("input"); oIn.className = "ts-sel-input"; oIn.placeholder = "OpenRGB Host (e.g. 127.0.0.1)"; oIn.value = local.rgb.openRgbHost || "";
        oIn.addEventListener("change", () => { local.rgb.openRgbHost = oIn.value.trim(); saveLocalPrefs(); coverEngine.syncRgbConfig(); });
        const modeBtn = document.createElement("button"); modeBtn.className = "ts-btn"; modeBtn.textContent = `RGB Mode: ${local.rgb.mode === "beat" ? "Bass Pulse (FFT)" : "Cover Dominant Color"}`;
        modeBtn.addEventListener("click", () => { local.rgb.mode = local.rgb.mode === "beat" ? "cover" : "beat"; saveLocalPrefs(); coverEngine.syncRgbConfig(); visualizer.sync(); renderPanel(); });
        cNet.append(wIn, oIn, modeBtn);
      }
      body.appendChild(cNet);

      // Maintenance, Privacy & Config Backup
      const cMnt = document.createElement("div"); cMnt.className = "ts-card";
      cMnt.append(
        makeOptRow("Auto RAM Trimmer on Minimize", sys.lastTrimFreedMb > 0 ? `Last trim freed: -${sys.lastTrimFreedMb.toFixed(0)} MB` : "Trims idle working set without interrupting audio", c.ramTrimmerEnabled, (v) => pushConfig({ ramTrimmerEnabled: v })),
        makeOptRow("Clean Links (?si=) + Telemetry Blocker", "Strips tracking params and blocks extra analytics beacons", local.cleanLinks, (v) => { local.cleanLinks = v; local.telemetryBlock = v; saveLocalPrefs(); renderPanel(); }),
        makeOptRow("SponsorBlock (Podcasts)", `${local.sponsorSkips || 0} segments skipped`, local.sponsorBlock, (v) => { local.sponsorBlock = v; saveLocalPrefs(); renderPanel(); })
      );
      const mActs = document.createElement("div"); mActs.className = "ts-wrap";
      const bTrim = document.createElement("button"); bTrim.className = "ts-btn ts-btn-pri"; bTrim.textContent = "Trim RAM Now";
      bTrim.addEventListener("click", async () => {
        try { const r = await (await fetch(`${API}/api/system/trim-ram`, { method: "POST" })).json(); Spicetify.showNotification?.(`RAM trimmed: -${Number(r.freedMb || 0).toFixed(0)} MB`); fetchState(true); } catch {}
      });
      const bCache = document.createElement("button"); bCache.className = "ts-btn"; bCache.textContent = `Clean Cache (${Math.round(sys.cacheSizeMb || 0)} MB -> 512 MB)`;
      bCache.addEventListener("click", async () => {
        try { const r = await (await fetch(`${API}/api/system/clean-cache`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ maxMb: 512 }) })).json(); Spicetify.showNotification?.(`Cache freed: ${Number(r.freedMb || 0).toFixed(0)} MB`); fetchState(true); } catch {}
      });
      const bExp = document.createElement("button"); bExp.className = "ts-btn"; bExp.textContent = "Export Config (.json)";
      bExp.addEventListener("click", exportAllConfigJson);
      const bImp = document.createElement("button"); bImp.className = "ts-btn"; bImp.textContent = "Import Config";
      bImp.addEventListener("click", importAllConfigJson);
      mActs.append(bTrim, bCache, bExp, bImp); cMnt.appendChild(mActs);
      body.appendChild(cMnt);
    }

    panelEl.appendChild(body);
    const foot = document.createElement("div"); foot.className = "ts-foot";
    foot.innerHTML = `<span>Taurus PC Suite v3.1 · All-in-One</span><span id="ts-live-blks">${t.callbackCount ? t.callbackCount + " blks" : (state.connected ? "idle" : "standalone")}</span>`;
    panelEl.appendChild(foot);

    // Preserve scroll position smoothly across any re-render!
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
        Promise.all([losslessMgr.refreshFiles(), losslessMgr.fetchSlsk()]).then(() => safeRenderPanel());
      }
      if (activeTab === "lyrics") lyricsEngine.loadForTrack(getCurrentTrack());
      if (!pollTimer) pollTimer = setInterval(() => fetchState(false), 1600);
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
    djTools.ensureAutoMixLoop();
    losslessMgr.ensureWatcher();

    playbarBtn = new Spicetify.Playbar.Button("Taurus Audio Suite v3.1", ICON_SVG, () => setOpen(!isOpen), false, false);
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
      coverEngine.loadMotionForTrack(tr);
      if (local.lyricsEnabled || local.lyricsRomanize || local.lyricsTranslate || fullscreenView.isOpen() || floatingPipBar.isOpen() || (isOpen && activeTab === "lyrics")) {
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
        if (local.lyricsEnabled || local.lyricsRomanize || local.lyricsTranslate || fullscreenView.isOpen() || floatingPipBar.isOpen() || (isOpen && activeTab === "lyrics")) {
          lyricsEngine.onProgress(pos);
        }
      });
    }

    fetchState(false).then(() => {
      ambientEngine.sync();
      losslessMgr.refreshFiles();
      losslessMgr.fetchSlsk().then(() => coverEngine.syncRgbConfig());
      handleTrackChange();
    });
    setTimeout(() => fetchState(false), 2200);
  }

  mount();
