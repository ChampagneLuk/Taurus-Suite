  // =========================================================================
  // 8-TAB LIQUID GLASS CONTROL PANEL UI (v4.1 — Copy/Paste Safe, Scroll-Safe, Perf-Tuned)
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
    if (c.stemsEnabled) out.push("4-Stem");
    else if (c.vocalEnabled) out.push(c.vocalLevel < 50 ? "Karaoke" : c.vocalLevel > 150 ? "Acapella" : "Vocal");
    if (c.pitchEnabled) out.push("Pitch");
    if (c.peqEnabled) out.push("AutoEQ");
    if (c.spatialEnabled || c.headTrackEnabled) out.push(c.headTrackEnabled ? "HeadTrack" : "Spatial");
    if (c.crossfeedEnabled) out.push("BS2B");
    if (c.bassEnabled || c.subBassEnabled) out.push("Bass");
    if (c.eqEnabled) out.push("EQ");
    if (c.lofiEnabled) out.push("Vintage");
    if (c.pan8DEnabled) out.push("8D");
    if (c.convolverEnabled && c.convolverFile) out.push("HRIR");
    if (local.ambientEnabled) out.push("Ambient");
    if (c.binauralEnabled) out.push("Binaural");
    if (local.autoMixEnabled) out.push("AutoMix");
    if (c.webJamEnabled) out.push("Jam");
    return out;
  }

  function syncButton() {
    if (!playbarBtn) return;
    const active = activeFeatureNames();
    playbarBtn.active = Boolean(state.lossless.active || (state.connected && state.config.masterEnabled && active.length > 0) || local.ambientEnabled);
    playbarBtn.label = state.connected
      ? `Taurus Audio Suite v${TAURUS_VER} (${active.length ? active.join(" · ") : "Off"})`
      : `Taurus Suite v${TAURUS_VER} (Standalone Spicetify Mode)`;
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent = `
      #${PANEL_ID} {
        position:fixed; right:18px; bottom:92px; width:496px; max-height:82vh;
        display:none; flex-direction:column; overflow:hidden; box-sizing:border-box;
        border-radius:20px; color:#f5f5f7; z-index:999999; user-select:none;
        font-family:var(--encore-body-font-stack,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);
        background:linear-gradient(155deg,rgba(24,26,34,0.95),rgba(11,12,17,0.98));
        backdrop-filter:blur(18px) saturate(160%); -webkit-backdrop-filter:blur(18px) saturate(160%);
        border:1px solid rgba(255,255,255,0.14);
        box-shadow:0 24px 64px rgba(0,0,0,0.68), inset 0 1px 0 rgba(255,255,255,0.14);
      }
      #${PANEL_ID} *, .ts-modal * { box-sizing:border-box; }
      #${PANEL_ID} input, #${PANEL_ID} textarea, #${PANEL_ID} select, .ts-modal input, .ts-modal textarea, .ts-selectable {
        user-select:text !important; -webkit-user-select:text !important;
      }
      #${PANEL_ID} select option, .ts-modal select option { background:#14161e; color:#f5f5f7; }
      #${PANEL_ID}.open { display:flex; animation:tsFade 130ms ease-out; }
      @keyframes tsFade { from { opacity:0; transform:translateY(8px) scale(0.985);} to { opacity:1; transform:none; } }
      .ts-head { display:flex; align-items:center; justify-content:space-between; padding:12px 16px 8px; gap:8px; }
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
      .ts-grid2 { display:grid; grid-template-columns:repeat(2,1fr); gap:5px; }
      .ts-grid3 { display:grid; grid-template-columns:repeat(3,1fr); gap:5px; }
      .ts-grid4 { display:grid; grid-template-columns:repeat(4,1fr); gap:5px; }
      .ts-grid5 { display:grid; grid-template-columns:repeat(5,1fr); gap:4px; }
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
      .ts-sel-input { width:100%; padding:6px 9px; border-radius:8px; background:rgba(0,0,0,0.44); border:1px solid rgba(255,255,255,0.15); color:#fff; font-size:12px; outline:none; }
      .ts-url { font-family:monospace; font-size:11.5px; padding:6px 9px; border-radius:8px; background:rgba(30,215,96,0.13); border:1px solid rgba(30,215,96,0.36); color:#d8ffe5; word-break:break-all; cursor:pointer; }
      .ts-prog { width:100%; height:6px; border-radius:99px; background:rgba(255,255,255,0.12); overflow:hidden; }
      .ts-prog-bar { height:100%; background:linear-gradient(90deg,#1ed760,#38bdf8); transition:width 200ms; }
      .ts-ll-item { display:flex; align-items:center; justify-content:space-between; gap:6px; padding:6px 8px; border-radius:9px; background:rgba(255,255,255,0.045); border:1px solid rgba(255,255,255,0.07); }
      .ts-ll-item.active { border-color:var(--spice-button,#1ed760); background:rgba(30,215,96,0.12); }
      .ts-ll-name { font-size:11.5px; font-weight:600; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:210px; }
      .ts-ll-meta { font-size:10px; color:rgba(255,255,255,0.54); }
      .ts-foot { display:flex; align-items:center; justify-content:space-between; padding:8px 15px 11px; border-top:1px solid rgba(255,255,255,0.09); font-size:10.5px; color:rgba(255,255,255,0.54); }
      .ts-banner { padding:8px 10px; border-radius:10px; background:rgba(245,158,11,0.14); border:1px solid rgba(245,158,11,0.38); font-size:11px; color:#fde68a; line-height:1.35; }
      .ts-study-w { cursor:pointer; border-radius:4px; padding:0 1px; }
      .ts-study-w:hover { background:rgba(56,189,248,0.28); text-decoration:underline; }
      .ts-spec-bar { display:flex; align-items:flex-end; gap:2px; height:32px; padding:4px; border-radius:8px; background:rgba(0,0,0,0.36); }
    `;
    document.head.appendChild(s);
  }

  function makeToggle(isOn, onChange, toggleId = "") {
    const b = document.createElement("button");
    b.className = "ts-sw" + (isOn ? " on" : "");
    if (toggleId) b.id = toggleId;
    b.addEventListener("click", () => onChange(!b.classList.contains("on")));
    return b;
  }

  function setToggleVisual(toggleId, isOn) {
    const el = panelEl?.querySelector("#" + toggleId);
    if (el) el.classList.toggle("on", Boolean(isOn));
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

  function makeOptRow(title, hint, isOn, onChange, toggleId = "") {
    const row = document.createElement("div"); row.className = "ts-row";
    row.innerHTML = `<div style="min-width:0;flex:1"><div class="ts-label">${escHtml(title)}</div>${hint ? `<div class="ts-hint">${escHtml(hint)}</div>` : ""}</div>`;
    row.appendChild(makeToggle(isOn, onChange, toggleId));
    return row;
  }

  function buildPanel() {
    if (panelEl) return panelEl;
    panelEl = document.createElement("div");
    panelEl.id = PANEL_ID;
    ["click", "pointerdown", "mousedown"].forEach((ev) => panelEl.addEventListener(ev, (e) => e.stopPropagation()));
    ["keydown", "keyup", "keypress", "paste", "copy", "cut", "contextmenu"].forEach((ev) => {
      panelEl.addEventListener(ev, (e) => {
        if (e.target && /^(INPUT|TEXTAREA|SELECT)$/i.test(e.target.tagName)) e.stopPropagation();
      });
    });
    document.body.appendChild(panelEl);
    document.addEventListener("pointerdown", (e) => {
      if (!isOpen) return;
      if (panelEl.contains(e.target) || playbarBtn?.element?.contains?.(e.target)) return;
      if (e.target?.closest?.(".ts-modal, #taurus-cmd-palette")) return;
      setOpen(false);
    });
    return panelEl;
  }

  let dossierPreview = null;
  let spectralPreview = null;
  let historyQuery = "";
  let autoEqSearch = "";
  let autoEqWebResults = [];
  let autoEqWebStatus = "Search 8,850+ official AutoEQ headphone & IEM profiles online";
  let autoEqSearchTimer = null;
  let updateStatus = "";
  let updateAvailable = false;
  let jamChatMessages = [];
  let jamChatDraft = "";

  async function refreshJamChat() {
    if (!state.connected || !state.config.webJamEnabled) return;
    const res = await safeFetchJson(`${API}/api/jam/chat`, { cache: "no-store" });
    if (res.ok && res.data) {
      const nextMsgs = Array.isArray(res.data.messages) ? res.data.messages.slice(-12) : [];
      const changed = JSON.stringify(nextMsgs) !== JSON.stringify(jamChatMessages);
      jamChatMessages = nextMsgs;
      if (changed && isOpen && activeTab === "system") {
        const box = panelEl?.querySelector("#ts-jam-chat-box");
        if (box) {
          box.innerHTML = jamChatMessages.length
            ? jamChatMessages.slice(-6).map((m) => `<div style="font-size:10.5px"><b style="color:#86efac">${escHtml(m.user || "Guest")}:</b> ${escHtml(m.text || "")}</div>`).join("")
            : `<div class="ts-hint">Room Chat active — share the LAN or Cloudflare Tunnel URL so friends can chat & control queue.</div>`;
        }
      }
    }
  }

  function renderPanel(resetScroll = false) {
    buildPanel();
    const prevScroll = resetScroll ? 0 : (panelEl.querySelector(".ts-body")?.scrollTop || 0);
    const c = state.config, t = state.telemetry, ll = state.lossless, sys = state.system;
    panelEl.innerHTML = "";

    const head = document.createElement("div"); head.className = "ts-head";
    const hLeft = document.createElement("div");
    const statusLabel = !state.connected
      ? "Standalone Spicetify Mode (install native engine for WASAPI/CoreAudio DSP)"
      : t.hookInstalled && t.framesProcessed > 0
        ? `${t.exclusiveActive ? "EXCLUSIVE" : "WASAPI"} · ${(t.sampleRate / 1000).toFixed(t.sampleRate % 1000 ? 1 : 0)} kHz/${t.bitsPerSample}b · ${t.lastProcessUs} µs${sys.duckingActive ? " · DUCK" : ""}`
        : `WASAPI v${TAURUS_VER} ready`;
    const llBadge = ll.active ? `<span class="ts-badge-ll">LOSSLESS ${ll.fileBitDepth || 16}b/${Math.round((ll.fileSampleRate || 44100) / 1000)}k</span>` : "";
    const recBadge = sys.recording ? `<span class="ts-badge-rec">REC ${Math.round(sys.recordSec || 0)}s</span>` : "";
    const safeBadge = sys.safeModeActive ? `<span class="ts-badge-rec">SAFE</span>` : "";
    hLeft.innerHTML =
      `<div class="ts-title-row"><span class="ts-title">Taurus Suite v${TAURUS_VER}</span><span id="ts-live-badges" style="display:inline-flex;gap:5px">${safeBadge}${llBadge}${recBadge}</span></div>` +
      `<div class="ts-sub"><span id="ts-live-dot" class="ts-dot ${state.connected && t.hookInstalled ? "live" : ""}"></span><span id="ts-live-sub">${escHtml(statusLabel)}</span></div>`;
    const hRight = document.createElement("div"); hRight.style.cssText = "display:flex;align-items:center;gap:6px";
    const bCmd = document.createElement("button"); bCmd.className = "ts-btn"; bCmd.textContent = "⌘K"; bCmd.title = "Command Palette (Ctrl+K)";
    bCmd.onclick = () => studioPro.commandPalette.open();
    hRight.append(bCmd, makeToggle(c.masterEnabled, (v) => pushConfig({ masterEnabled: v })));
    head.append(hLeft, hRight);
    panelEl.appendChild(head);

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
        if (id === "lossless" || id === "system") Promise.all([losslessMgr.refreshFiles(), losslessMgr.fetchSlsk(), librarySocial.refreshAudioDevices(), refreshJamChat()]).then(() => safeRenderPanel());
        if (id === "lyrics") lyricsEngine.loadForTrack(getCurrentTrack());
        renderPanel(changed);
      });
      tabs.appendChild(tb);
    }
    panelEl.appendChild(tabs);

    const body = document.createElement("div"); body.className = "ts-body";
    if (!state.connected && ["reverb", "spatial", "lossless", "system"].includes(activeTab)) {
      const WIN_INSTALL_CMD = "irm https://raw.githubusercontent.com/ChampagneLuk/Taurus-Suite/main/web-install.ps1 | iex";
      const MAC_INSTALL_CMD = "curl -fsSL https://raw.githubusercontent.com/ChampagneLuk/Taurus-Suite/main/web-install.sh | bash";
      const bn = document.createElement("div"); bn.className = "ts-banner";
      bn.innerHTML = `<div style="margin-bottom:6px"><b>Standalone Spicetify Mode:</b> Install the native WASAPI (Windows) or CoreAudio Process Tap (macOS 14.2+) engine for Lossless FLAC, 10-band AutoEQ, 4-Stem Mixer, Head-Tracking, and 60 FPS Visualizer:</div>`;
      const bRow = document.createElement("div"); bRow.className = "ts-wrap";
      const bWin = document.createElement("button"); bWin.className = "ts-btn ts-btn-pri"; bWin.textContent = "Copy Windows Installer";
      bWin.onclick = () => { navigator.clipboard?.writeText?.(WIN_INSTALL_CMD); Spicetify.showNotification?.("Copied Windows PowerShell installer!"); };
      const bMac = document.createElement("button"); bMac.className = "ts-btn"; bMac.textContent = "Copy macOS Installer";
      bMac.onclick = () => { navigator.clipboard?.writeText?.(MAC_INSTALL_CMD); Spicetify.showNotification?.("Copied macOS bash installer!"); };
      const bRel = document.createElement("button"); bRel.className = "ts-btn"; bRel.textContent = "Releases";
      bRel.onclick = () => window.open("https://github.com/ChampagneLuk/Taurus-Suite/releases/latest", "_blank", "noopener,noreferrer");
      bRow.append(bWin, bMac, bRel); bn.appendChild(bRow); body.appendChild(bn);
    }

    // ==================== TAB 1: REVERB / FX ====================
    if (activeTab === "reverb") {
      const cMode = document.createElement("div"); cMode.className = "ts-card";
      cMode.innerHTML = `<div class="ts-label">Instant Suite Modes (DSP + Theme + System)</div>`;
      const mg = document.createElement("div"); mg.className = "ts-grid5";
      [["audiophile", "Audiophile"], ["gaming", "Gaming"], ["work", "Work"], ["party", "Party"], ["latenight", "Night"]].forEach(([id, lbl]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (local.userProfileMode === id ? " sel" : "");
        b.style.textAlign = "center"; b.textContent = lbl;
        b.onclick = () => studioPro.applyUserProfileMode(id);
        mg.appendChild(b);
      });
      cMode.appendChild(mg); body.appendChild(cMode);

      const cSnap = document.createElement("div"); cSnap.className = "ts-card";
      const sr = document.createElement("div"); sr.className = "ts-row";
      sr.innerHTML = `<span class="ts-label">DSP Profiles & Per-Track Auto-DSP</span>`;
      const sActs = document.createElement("div"); sActs.className = "ts-wrap";
      const bSaveS = document.createElement("button"); bSaveS.className = "ts-btn"; bSaveS.textContent = "+ Profile";
      bSaveS.onclick = () => studioPro.openInputModal({
        title: "Save Current DSP Profile", placeholder: "e.g. Studio Headphones",
        okLabel: "Save", onConfirm: (nm) => { if (!nm.trim()) return; local.customSnapshots[nm.trim()] = cloneDspConfig(state.config); saveLocalPrefs(); renderPanel(); },
      });
      const bTrDsp = document.createElement("button"); bTrDsp.className = "ts-btn"; bTrDsp.textContent = "Pin to Track";
      bTrDsp.onclick = () => studioPro.savePerTrackDsp("track");
      const bAlbDsp = document.createElement("button"); bAlbDsp.className = "ts-btn"; bAlbDsp.textContent = "Pin to Album";
      bAlbDsp.onclick = () => studioPro.savePerTrackDsp("album");
      sActs.append(bSaveS, bTrDsp, bAlbDsp); sr.appendChild(sActs); cSnap.appendChild(sr);
      const sWrap = document.createElement("div"); sWrap.className = "ts-wrap";
      for (const nm of Object.keys(getAllSnapshots())) {
        const b = document.createElement("button"); b.className = "ts-btn"; b.textContent = nm;
        b.onclick = () => applySnapshotByName(nm); sWrap.appendChild(b);
      }
      cSnap.appendChild(sWrap); body.appendChild(cSnap);

      const cRev = document.createElement("div"); cRev.className = "ts-card";
      cRev.appendChild(makeOptRow("FDN Studio Reverb (9 Taurus Presets)", "8-channel Hadamard Feedback Delay Network", c.reverbEnabled, (v) => pushConfig({ reverbEnabled: v })));
      const grid = document.createElement("div"); grid.className = "ts-grid3";
      for (const p of state.presets) {
        const b = document.createElement("button"); b.className = "ts-pill" + (c.reverbPreset === p.index ? " sel" : "");
        b.innerHTML = `${escHtml(p.name)}<small>${p.mix}% · ${p.decay}s</small>`;
        b.onclick = () => pushConfig({ reverbPreset: p.index, reverbEnabled: true }); grid.appendChild(b);
      }
      cRev.append(grid,
        makeSlider("Amount", Math.round(c.reverbAmount), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ reverbAmount: v }, false)),
        makeSlider("Decay", Number(c.reverbDecayScale ?? 1).toFixed(2), 0.3, 2.5, 0.05, (v) => `${Number(v).toFixed(2)}x`, (v) => pushConfig({ reverbDecayScale: v }, false)),
        makeSlider("Damping", Math.round(c.reverbDamping), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ reverbDamping: v }, false)),
        makeSlider("Width", Math.round(c.reverbWidth), 0, 150, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ reverbWidth: v }, false))
      );
      body.appendChild(cRev);

      const cVoc = document.createElement("div"); cVoc.className = "ts-card";
      cVoc.appendChild(makeOptRow("4-Stem Real-Time Mixer (Vocals / Drums / Bass / Other)", "Zero-latency C++ STFT spectral separation", c.stemsEnabled, (v) => pushConfig({ stemsEnabled: v })));
      if (c.stemsEnabled) {
        cVoc.append(
          makeSlider("Vocals Stem", Math.round(c.stemVocals), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ stemVocals: v }, false)),
          makeSlider("Drums Stem", Math.round(c.stemDrums), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ stemDrums: v }, false)),
          makeSlider("Bass Stem", Math.round(c.stemBass), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ stemBass: v }, false)),
          makeSlider("Other / Harmony", Math.round(c.stemOther), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ stemOther: v }, false))
        );
      }
      cVoc.appendChild(makeOptRow("Karaoke / Vocal Isolation (STFT)", "0% = Deep Karaoke · 200% = Acapella", c.vocalEnabled, (v) => pushConfig({ vocalEnabled: v }), "ts-sw-vocal"));
      const vGrid = document.createElement("div"); vGrid.className = "ts-grid3";
      [["Karaoke 0%", 0, true], ["Normal 100%", 100, false], ["Acapella 200%", 200, true]].forEach(([lbl, lvl, en]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + ((en ? (c.vocalEnabled && Math.abs(c.vocalLevel - lvl) < 6) : !c.vocalEnabled) ? " sel" : "");
        b.textContent = lbl; b.onclick = () => pushConfig({ vocalEnabled: en, vocalLevel: lvl }); vGrid.appendChild(b);
      });
      cVoc.append(vGrid, makeSlider("Vocal Level", Math.round(c.vocalLevel), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => { setToggleVisual("ts-sw-vocal", true); pushConfig({ vocalLevel: v, vocalEnabled: true }, false); }));
      const dm = state.slsk.demucs || {};
      const bDem = document.createElement("button"); bDem.className = "ts-btn";
      bDem.textContent = dm.running ? `Demucs AI separating ${dm.file}...` : (dm.available ? "Offline AI 4-Stem Export (Local Demucs)" : "Local Demucs AI (pip install demucs)");
      bDem.onclick = async () => {
        if (!ll.file) { Spicetify.showNotification?.("Play/anchor a local FLAC first for Demucs separation", true); return; }
        const res = await safeFetchJson(`${SLSK_API}/stems/separate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file: ll.file }) });
        Spicetify.showNotification?.(res.ok && res.data?.ok ? "Demucs 4-stem separation started in background!" : (res.data?.error || "Demucs failed (helper offline?)"), !(res.ok && res.data?.ok));
        losslessMgr.fetchSlsk().then(safeRenderPanel);
      };
      cVoc.appendChild(bDem); body.appendChild(cVoc);

      const cPit = document.createElement("div"); cPit.className = "ts-card";
      cPit.appendChild(makeOptRow("WSOLA Musical Transposer & Time-Stretch", "±12 st pitch shift · 432/444 Hz · Pitch-preserved speed", c.pitchEnabled, (v) => pushConfig(v ? { pitchEnabled: true } : { pitchEnabled: false, losslessSpeed: 1.0, timeStretchPreservePitch: false }), "ts-sw-pitch"));
      const pBtns = document.createElement("div"); pBtns.className = "ts-grid5";
      [["440 Hz", 0, 1.0], ["432 Hz", -0.32, 1.0], ["444 Hz", 0.16, 1.0], ["Slowed", -2.0, 0.85], ["Nightcore", 3.0, 1.22]].forEach(([lbl, st, sp]) => {
        const b = document.createElement("button"); b.className = "ts-pill"; b.style.textAlign = "center"; b.textContent = lbl;
        b.onclick = () => pushConfig({ pitchEnabled: st !== 0 || Math.abs(sp - 1.0) > 0.005, pitchSemitones: st, losslessSpeed: sp, timeStretchPreservePitch: false }); pBtns.appendChild(b);
      });
      cPit.append(pBtns,
        makeOptRow("Preserve Pitch during Speed Change (Time-Stretch)", "Changes tempo 0.5x–1.5x on FLAC without altering musical key", c.timeStretchPreservePitch, (v) => pushConfig({ timeStretchPreservePitch: v })),
        makeSlider("Pitch (Semitones)", Number(c.pitchSemitones ?? 0).toFixed(2), -12, 12, 0.05, (v) => `${v >= 0 ? "+" : ""}${Number(v).toFixed(2)} st`, (v) => { const on = Math.abs(v) > 0.01 || Math.abs((state.config.losslessSpeed ?? 1) - 1) > 0.005; setToggleVisual("ts-sw-pitch", on); pushConfig({ pitchSemitones: v, pitchEnabled: on }, false); }),
        makeSlider("Playback Speed (FLAC)", Number(c.losslessSpeed ?? 1).toFixed(2), 0.5, 2.0, 0.02, (v) => `${Number(v).toFixed(2)}x`, (v) => { const on = Math.abs(v - 1.0) > 0.005 || Math.abs(state.config.pitchSemitones ?? 0) > 0.01; setToggleVisual("ts-sw-pitch", on); pushConfig({ losslessSpeed: v, pitchEnabled: on }, false); })
      );
      body.appendChild(cPit);

      const cLofi = document.createElement("div"); cLofi.className = "ts-card";
      cLofi.appendChild(makeOptRow("Analog Mastering & Vintage FX", "Vinyl warm, analog tape, AM radio, car stereo & bedroom lo-fi", c.lofiEnabled, (v) => pushConfig({ lofiEnabled: v })));
      const vg = document.createElement("div"); vg.className = "ts-grid3";
      [["Custom", 0], ["Vinyl Warm", 1], ["Analog Tape", 2], ["Radio AM", 3], ["Car Stereo", 4], ["Lo-Fi", 5]].forEach(([lbl, id]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (c.vintageMode === id && c.lofiEnabled ? " sel" : "");
        b.textContent = lbl; b.onclick = () => pushConfig({ lofiEnabled: true, vintageMode: id }); vg.appendChild(b);
      });
      cLofi.append(vg,
        makeSlider("Wow & Flutter", Math.round(c.lofiWowFlutter), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ lofiWowFlutter: v }, false)),
        makeSlider("Vinyl Crackle", Math.round(c.lofiCrackle), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ lofiCrackle: v }, false)),
        makeSlider("Tape Warmth", Math.round(c.lofiWarmth), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ lofiWarmth: v }, false)),
        makeSlider("Manual DJ Filter (LPF <-> HPF)", Number(c.djFilter ?? 0).toFixed(2), -1, 1, 0.02, (v) => (Math.abs(v) < 0.03 ? "Off" : v < 0 ? `LPF ${Math.round(-v * 100)}%` : `HPF ${Math.round(v * 100)}%`), (v) => pushConfig({ djFilter: v }, false))
      );
      body.appendChild(cLofi);

    // ==================== TAB 2: SPATIAL / EQ ====================
    } else if (activeTab === "spatial") {
      const cPeq = document.createElement("div"); cPeq.className = "ts-card";
      const activePeqCount = (c.peqBands || []).filter((b) => b && b.enabled).length;
      cPeq.appendChild(makeOptRow(
        "10-Band True Parametric EQ (AutoEQ + Room EQ)",
        local.lastAutoEqName ? `Loaded: ${local.lastAutoEqName} (${activePeqCount} biquad bands)` : "Exact biquad PK / LowShelf / HighShelf filters",
        c.peqEnabled, (v) => pushConfig({ peqEnabled: v })
      ));
      const hpSearchRow = document.createElement("div"); hpSearchRow.className = "ts-row";
      const hpSearch = document.createElement("input");
      hpSearch.className = "ts-sel-input";
      hpSearch.placeholder = "Search AutoEQ online (e.g. AirPods, HyperX, HD 650, KZ, Sony XM5)...";
      hpSearch.value = autoEqSearch;
      const bSearchWeb = document.createElement("button"); bSearchWeb.className = "ts-btn ts-btn-pri"; bSearchWeb.textContent = "Search";
      hpSearchRow.append(hpSearch, bSearchWeb);

      const hpStatusEl = document.createElement("div"); hpStatusEl.className = "ts-hint"; hpStatusEl.style.color = "#bae6fd";
      hpStatusEl.textContent = autoEqWebStatus;
      const hpResultsEl = document.createElement("div");
      hpResultsEl.style.cssText = "display:flex;flex-direction:column;gap:4px;max-height:175px;overflow-y:auto;";

      const drawAutoEqResults = () => {
        if (!hpResultsEl.isConnected) return;
        hpStatusEl.textContent = autoEqWebStatus;
        hpResultsEl.innerHTML = "";
        for (const item of autoEqWebResults.slice(0, 20)) {
          const row = document.createElement("div"); row.className = "ts-ll-item";
          const srcLabel = item.source || "AutoEQ";
          row.innerHTML = `<div style="min-width:0;flex:1"><div class="ts-ll-name" title="${escHtml(item.name)}">${escHtml(item.name)}</div><div class="ts-ll-meta">${escHtml(srcLabel)}</div></div>`;
          const bAp = document.createElement("button"); bAp.className = "ts-btn ts-btn-pri"; bAp.textContent = "Apply";
          bAp.onclick = async () => {
            bAp.disabled = true; bAp.textContent = "...";
            await studioPro.fetchAndApplyAutoEqWeb(item);
            if (bAp.isConnected) { bAp.disabled = false; bAp.textContent = "Apply"; }
          };
          row.appendChild(bAp);
          hpResultsEl.appendChild(row);
        }
      };

      const runWebAutoEqSearch = async (qStr) => {
        const q = String(qStr || "").trim();
        if (!q) {
          autoEqWebResults = [];
          autoEqWebStatus = "Type any headphone or IEM model to search 8,850+ official AutoEQ curves";
          drawAutoEqResults();
          return;
        }
        autoEqWebStatus = `Searching AutoEQ online for "${q}"...`;
        if (hpStatusEl.isConnected) hpStatusEl.textContent = autoEqWebStatus;
        const res = await studioPro.searchAutoEqWeb(q, 24);
        if (autoEqSearch.trim() !== q) return;
        autoEqWebResults = res.results || [];
        if (autoEqWebResults.length) {
          autoEqWebStatus = res.source === "web"
            ? `Found ${autoEqWebResults.length} match(es) across ${res.totalIndexed.toLocaleString()} official AutoEQ profiles`
            : `Offline mode: ${autoEqWebResults.length} built-in match(es)`;
        } else {
          autoEqWebStatus = `No AutoEQ match for "${q}" (try shorter keywords, e.g. "HD 600" or "Cloud II")`;
        }
        drawAutoEqResults();
      };

      hpSearch.addEventListener("input", () => {
        autoEqSearch = hpSearch.value;
        if (autoEqSearchTimer) clearTimeout(autoEqSearchTimer);
        autoEqSearchTimer = setTimeout(() => runWebAutoEqSearch(autoEqSearch), 220);
      });
      hpSearch.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); if (autoEqSearchTimer) clearTimeout(autoEqSearchTimer); runWebAutoEqSearch(hpSearch.value); }
      });
      bSearchWeb.onclick = () => { if (autoEqSearchTimer) clearTimeout(autoEqSearchTimer); runWebAutoEqSearch(hpSearch.value); };

      const hpSel = document.createElement("select"); hpSel.className = "ts-sel-input";
      hpSel.innerHTML = `<option value="">-- Quick Offline Presets (${studioPro.AUTOEQ_DB.length} Popular Models) --</option>`;
      studioPro.AUTOEQ_DB.forEach((hp, idx) => {
        const o = document.createElement("option"); o.value = String(idx); o.textContent = hp.name;
        if (local.lastAutoEqName === hp.name) o.selected = true;
        hpSel.appendChild(o);
      });
      hpSel.addEventListener("change", () => {
        const idx = parseInt(hpSel.value, 10);
        if (Number.isFinite(idx) && studioPro.AUTOEQ_DB[idx]) studioPro.applyAutoEqProfile(studioPro.AUTOEQ_DB[idx]);
      });
      const peqActs = document.createElement("div"); peqActs.className = "ts-wrap";
      const bPasteEq = document.createElement("button"); bPasteEq.className = "ts-btn ts-btn-pri"; bPasteEq.textContent = "Paste / Load AutoEQ or REW (.txt)";
      bPasteEq.onclick = () => studioPro.openAutoEqPasteModal("AutoEQ / REW");
      const bAb = document.createElement("button"); bAb.className = "ts-btn"; bAb.textContent = c.peqEnabled ? "A/B: Bypass PEQ" : "A/B: Engage PEQ";
      bAb.onclick = () => pushConfig({ peqEnabled: !c.peqEnabled });
      peqActs.append(bPasteEq, bAb);
      cPeq.append(hpSearchRow, hpStatusEl, hpResultsEl, hpSel,
        makeSlider("PEQ Preamp Gain", Number(c.peqPreampDb ?? 0).toFixed(1), -15, 6, 0.2, (v) => `${v >= 0 ? "+" : ""}${Number(v).toFixed(1)} dB`, (v) => pushConfig({ peqPreampDb: v }, false)),
        peqActs
      );
      body.appendChild(cPeq);
      setTimeout(drawAutoEqResults, 0);

      const cEq = document.createElement("div"); cEq.className = "ts-card";
      cEq.appendChild(makeOptRow("15-Band Graphic EQ", "", c.eqEnabled, (v) => pushConfig({ eqEnabled: v }), "ts-sw-eq"));
      const pGrid = document.createElement("div"); pGrid.className = "ts-grid3";
      for (const [name, arr] of Object.entries(EQ_PRESETS)) {
        const b = document.createElement("button"); b.className = "ts-pill"; b.textContent = name;
        b.onclick = () => pushConfig({ eqEnabled: name !== "Flat", eqGains: [...arr] }); pGrid.appendChild(b);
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
        sl.addEventListener("input", () => { gains[i] = Number(sl.value); setToggleVisual("ts-sw-eq", true); pushConfig({ eqEnabled: true, eqGains: [...gains] }, false); });
        const lb = document.createElement("span"); lb.textContent = EQ_LABELS[i];
        col.append(sl, lb); rack.appendChild(col);
      }
      cEq.appendChild(rack); body.appendChild(cEq);

      const cSp = document.createElement("div"); cSp.className = "ts-card";
      cSp.append(
        makeOptRow("Spatial Audio", "Centered bass <180 Hz + all-pass depth + vocal focus", c.spatialEnabled, (v) => pushConfig({ spatialEnabled: v })),
        makeSlider("Width", Math.round(c.spatialWidth), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ spatialWidth: v }, false)),
        makeSlider("Depth", Math.round(c.spatialDepth), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ spatialDepth: v }, false)),
        makeSlider("Vocal Focus", Math.round(c.spatialVocalFocus), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ spatialVocalFocus: v }, false)),
        makeOptRow("Real-Time Head-Tracking 3D Audio", studioPro.headTracker.isRunning() ? `Webcam tracking live (Yaw ${studioPro.headTracker.getYaw()}°)` : "ITD + ILD head-shadow rotation anchored to screen", c.headTrackEnabled, (v) => {
          if (!v && studioPro.headTracker.isRunning()) studioPro.headTracker.stop(true);
          else pushConfig({ headTrackEnabled: v });
        }, "ts-sw-ht")
      );
      const htRow = document.createElement("div"); htRow.className = "ts-wrap";
      const bCam = document.createElement("button"); bCam.className = "ts-btn ts-btn-pri";
      bCam.textContent = studioPro.headTracker.isRunning() ? "Stop Webcam Tracking" : "Start Webcam Head-Tracking";
      bCam.onclick = () => studioPro.headTracker.isRunning() ? studioPro.headTracker.stop() : studioPro.headTracker.start();
      const bRec = document.createElement("button"); bRec.className = "ts-btn"; bRec.textContent = "Recenter 0°";
      bRec.onclick = () => studioPro.headTracker.recenter();
      htRow.append(bCam, bRec);
      cSp.append(htRow,
        makeSlider("Manual Head Yaw (Test / No Cam)", studioPro.headTracker.getYaw(), -75, 75, 1, (v) => `${Math.round(v)}°`, (v) => {
          if (!state.config.headTrackEnabled) { setToggleVisual("ts-sw-ht", true); pushConfig({ headTrackEnabled: true }, false); }
          studioPro.headTracker.pushPose(v, 0);
        }),
        makeOptRow("BS2B Headphone Crossfeed", "Natural speaker-like stereo imaging on headphones", c.crossfeedEnabled, (v) => pushConfig({ crossfeedEnabled: v }))
      );
      const cg = document.createElement("div"); cg.className = "ts-grid4";
      ["Jan Meier", "Chu Moy", "Default", "Custom"].forEach((nm, idx) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (c.crossfeedPreset === idx ? " sel" : ""); b.textContent = nm;
        b.onclick = () => pushConfig({ crossfeedPreset: idx, crossfeedEnabled: true }); cg.appendChild(b);
      });
      cSp.appendChild(cg);
      if (c.crossfeedPreset === 3) {
        cSp.append(
          makeSlider("Crossfeed Cutoff", c.crossfeedFcut || 700, 300, 2000, 25, (v) => `${Math.round(v)} Hz`, (v) => pushConfig({ crossfeedFcut: v }, false)),
          makeSlider("Crossfeed Feed Level", ((c.crossfeedFeed || 45) / 10).toFixed(1), 1.0, 15.0, 0.5, (v) => `${Number(v).toFixed(1)} dB`, (v) => pushConfig({ crossfeedFeed: Math.round(v * 10) }, false))
        );
      }
      cSp.append(
        makeOptRow("Stereo Widener (>150 Hz)", "", c.wideEnabled, (v) => pushConfig({ wideEnabled: v })),
        makeSlider("Wide Level", Math.round(c.wideLevel), 0, 200, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ wideLevel: v }, false)),
        makeOptRow("8D Orbit Audio", "", c.pan8DEnabled, (v) => pushConfig({ pan8DEnabled: v })),
        makeSlider("8D Orbit Speed", Number(c.pan8DSpeedHz ?? 0.25).toFixed(2), 0.05, 1.5, 0.05, (v) => `${Number(v).toFixed(2)} Hz`, (v) => pushConfig({ pan8DSpeedHz: v }, false))
      );
      body.appendChild(cSp);

      const cMast = document.createElement("div"); cMast.className = "ts-card";
      cMast.append(
        makeOptRow("Dynamic Bass Boost", "Envelope-tracked 100 Hz low-shelf", c.bassEnabled, (v) => pushConfig({ bassEnabled: v })),
        makeSlider("Bass Gain", Number(c.bassGainDb ?? 4.5).toFixed(1), 0, 12, 0.5, (v) => `+${Number(v).toFixed(1)} dB`, (v) => pushConfig({ bassGainDb: v }, false)),
        makeOptRow("Sub-Bass Harmonic Exciter (MaxxBass)", "35–70 Hz psychoacoustic sub-harmonics", c.subBassEnabled, (v) => pushConfig({ subBassEnabled: v })),
        makeSlider("Sub-Bass Level", Math.round(c.subBassLevel), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ subBassLevel: v }, false)),
        makeOptRow("Aural Exciter (Air Restorer)", "", c.exciterEnabled, (v) => pushConfig({ exciterEnabled: v })),
        makeSlider("Exciter Drive", Math.round(c.exciterDrive), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ exciterDrive: v }, false)),
        makeOptRow("Vocal De-Esser (5–9 kHz)", "Tames harsh sibilance on bright headphones", c.deesserEnabled, (v) => pushConfig({ deesserEnabled: v })),
        makeOptRow("Analog Tube Warmth", "Even-order triode harmonic saturation", c.tubeEnabled, (v) => pushConfig({ tubeEnabled: v }), "ts-sw-tube"),
        makeSlider("Tube Warmth Drive", Number(c.tubeDriveDb ?? 3).toFixed(1), 0, 12, 0.5, (v) => `${Number(v).toFixed(1)} dB`, (v) => { const on = v > 0.2; setToggleVisual("ts-sw-tube", on); pushConfig({ tubeDriveDb: v, tubeEnabled: on }, false); }),
        makeSlider("Subsonic HPF", Math.round(c.subsonicHz), 0, 80, 5, (v) => (v < 15 ? "Off" : `${Math.round(v)} Hz`), (v) => pushConfig({ subsonicHz: v < 15 ? 0 : v }, false)),
        makeOptRow("HRIR Convolver (.wav / .sofa Importer)", "", c.convolverEnabled, (v) => pushConfig({ convolverEnabled: v, convolverFile: c.convolverFile || state.irFiles[0] || "" }))
      );
      const sel = document.createElement("select"); sel.className = "ts-sel-input";
      sel.innerHTML = `<option value="">-- Select HRIR / Room --</option>` + state.irFiles.map((fn) => `<option value="${escHtml(fn)}" ${fn === c.convolverFile ? "selected" : ""}>${escHtml(fn)}</option>`).join("");
      sel.onchange = () => pushConfig({ convolverFile: sel.value, convolverEnabled: Boolean(sel.value) });
      const bImpIr = document.createElement("button"); bImpIr.className = "ts-btn"; bImpIr.textContent = "+ Import Custom HRIR (.wav / .sofa)";
      bImpIr.onclick = () => {
        const fi = document.createElement("input"); fi.type = "file"; fi.accept = ".wav,.sofa";
        fi.onchange = async () => {
          const f = fi.files?.[0]; if (!f) return;
          if (f.size > 10 * 1024 * 1024) { Spicetify.showNotification?.("HRIR file too large (>10 MB)", true); return; }
          const b64 = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result || "")); r.readAsDataURL(f); });
          const res = await safeFetchJson(`${SLSK_API}/ir/import`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: f.name, dataBase64: b64 }) });
          Spicetify.showNotification?.(res.ok && res.data?.ok ? `Imported HRIR: ${res.data.file}` : (res.data?.error || "HRIR import failed"), !(res.ok && res.data?.ok));
          if (res.ok && res.data?.ok) { await fetchState(true); pushConfig({ convolverFile: res.data.file, convolverEnabled: true }); }
        };
        fi.click();
      };
      cMast.append(sel, bImpIr,
        makeSlider("Convolver Mix", Math.round(c.convolverMix), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ convolverMix: v }, false)),
        makeOptRow("Late-Night & 3-Band Broadcast Dynamics", "", c.nightModeEnabled, (v) => pushConfig({ nightModeEnabled: v })),
        makeOptRow("3-Band Broadcast Compressor", "", c.multibandEnabled, (v) => pushConfig({ multibandEnabled: v })),
        makeOptRow("EBU R128 K-Weighted Smart ReplayGain", "Matches true perceived loudness across Ogg & FLAC", c.smartGainEnabled, (v) => pushConfig({ smartGainEnabled: v })),
        makeSlider("Target Loudness", Math.round(Number(c.smartGainTargetLufs ?? -14)), -23, -8, 1, (v) => `${Math.round(v)} LUFS`, (v) => pushConfig({ smartGainTargetLufs: v }, false)),
        makeSlider("True Peak Limiter Ceiling", Number(c.limiterCeilingDb ?? -0.3).toFixed(1), -3.0, -0.1, 0.1, (v) => `${Number(v).toFixed(1)} dBTP`, (v) => pushConfig({ limiterCeilingDb: v }, false)),
        makeSlider("L / R Balance", Number(c.balance ?? 0).toFixed(2), -1, 1, 0.02, (v) => (Math.abs(v) < 0.02 ? "Center" : v < 0 ? `L ${Math.round(-v * 100)}%` : `R ${Math.round(v * 100)}%`), (v) => pushConfig({ balance: v }, false)),
        makeSlider("Output Gain", Number(c.outputGainDb ?? 0).toFixed(1), -12, 6, 0.5, (v) => `${v >= 0 ? "+" : ""}${Number(v).toFixed(1)} dB`, (v) => pushConfig({ outputGainDb: v }, false))
      );
      const chRow = document.createElement("div"); chRow.className = "ts-grid5";
      [["Mono", "monoMode"], ["Side L-R", "sideOnlyMode"], ["Swap", "swapLR"], ["Inv L", "invertPhaseL"], ["Inv R", "invertPhaseR"]].forEach(([lbl, key]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (c[key] ? " sel" : ""); b.style.textAlign = "center"; b.textContent = lbl;
        b.onclick = () => pushConfig({ [key]: !c[key] }); chRow.appendChild(b);
      });
      cMast.appendChild(chRow); body.appendChild(cMast);

    // ==================== TAB 3: LOSSLESS ====================
    } else if (activeTab === "lossless") {
      const cSt = document.createElement("div"); cSt.className = "ts-card";
      cSt.append(
        makeOptRow("Auto-Lossless (FLAC / WAV)", "Automatically replaces Spotify PCM with local FLAC before DSP", local.autoLossless, (v) => {
          local.autoLossless = v; saveLocalPrefs(); if (v) losslessMgr.onSongChange(); else losslessMgr.stop(); renderPanel();
        }),
        makeOptRow("Predictive Queue Auto-Cache", "Pre-downloads next 2 queued tracks in FLAC via Soulseek", local.predictiveQueueCache, (v) => {
          local.predictiveQueueCache = v; saveLocalPrefs(); renderPanel();
        }),
        makeOptRow("Auto-Reject Fake FLAC Transcodes (<17 kHz)", "Verifies real FFT spectrum shelf before saving downloads", state.slsk.rejectFakeFlac !== false, (v) => {
          state.slsk.rejectFakeFlac = v;
          fetch(`${SLSK_API}/slsk/options`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rejectFakeFlac: v }) }).catch(() => {});
          renderPanel();
        })
      );
      const stMap = {
        idle: "Idle (play a track with a matching local FLAC or download one below)",
        capturing: `Capturing 3 s audio fingerprint to sync ${ll.file || "file"}...`,
        matching: `Cross-correlating position in ${ll.file || "file"}...`,
        playing: `ACTIVE · ${ll.file || ""} (${ll.fileBitDepth || 16}b/${(Number(ll.fileSampleRate || 44100) / 1000).toFixed(1)} kHz · match ${(Number(ll.matchScore || 0) * 100).toFixed(1)}% · ${Number(ll.replacedSec || 0).toFixed(0)}s)`,
        paused: `Paused · ${ll.file || "file"} (will auto-resume when playback continues)`,
        no_match: ll.error || "Local FLAC did not match the playing track.",
        error: ll.error || "Lossless playback error.",
      };
      const stBox = document.createElement("div"); stBox.className = "ts-hint";
      stBox.style.color = ll.active ? "#86efac" : (ll.state === "error" || ll.state === "no_match") ? "#fca5a5" : "rgba(255,255,255,0.74)";
      stBox.textContent = stMap[ll.state] || ll.state; cSt.appendChild(stBox);
      if (ll.active || ll.state === "capturing" || ll.state === "matching" || ll.state === "paused") {
        const acts = document.createElement("div"); acts.className = "ts-wrap";
        const bStop = document.createElement("button"); bStop.className = "ts-btn ts-btn-danger"; bStop.textContent = "Stop Lossless"; bStop.onclick = () => losslessMgr.stop();
        const bRe = document.createElement("button"); bRe.className = "ts-btn"; bRe.textContent = "Re-Anchor";
        bRe.onclick = () => { const cur = getCurrentTrack(); losslessMgr.attachFile(ll.file, cur ? cur.positionSec : -1); };
        acts.append(bStop, bRe); cSt.appendChild(acts);
      }
      body.appendChild(cSt);

      const cAbx = document.createElement("div"); cAbx.className = "ts-card";
      const abx = studioPro.abx;
      cAbx.innerHTML = `<div class="ts-label">Blind ABX Comparator (Spotify Ogg vs Local FLAC)</div><div class="ts-hint">${abx.active ? `Trial ${abx.trials + 1}/${abx.totalTarget} · Listening to: <b>${abx.currentListen}</b> · Score: ${abx.correct}/${abx.trials} (p = ${abx.binomP(abx.correct, abx.trials).toFixed(3)})` : (abx.lastSummary ? escHtml(abx.lastSummary) : "Instant glitch-free C++ audio-thread switching to test if you can hear Lossless.")}</div>`;
      const abxBtns = document.createElement("div"); abxBtns.className = "ts-wrap";
      if (!abx.active) {
        const bGo = document.createElement("button"); bGo.className = "ts-btn ts-btn-pri"; bGo.textContent = "Start Blind ABX Test"; bGo.onclick = () => abx.start();
        abxBtns.appendChild(bGo);
      } else {
        [["Listen A (Spotify)", "A"], ["Listen B (FLAC)", "B"], ["Listen X (Hidden)", "X"]].forEach(([lbl, k]) => {
          const b = document.createElement("button"); b.className = "ts-btn" + (abx.currentListen === k ? " ts-btn-pri" : ""); b.textContent = lbl;
          b.onclick = () => abx.listen(k); abxBtns.appendChild(b);
        });
        const bGA = document.createElement("button"); bGA.className = "ts-btn"; bGA.textContent = "Guess: X = A"; bGA.onclick = () => abx.guess("A");
        const bGB = document.createElement("button"); bGB.className = "ts-btn"; bGB.textContent = "Guess: X = B"; bGB.onclick = () => abx.guess("B");
        const bEnd = document.createElement("button"); bEnd.className = "ts-btn ts-btn-danger"; bEnd.textContent = "End Test"; bEnd.onclick = () => abx.stop();
        abxBtns.append(bGA, bGB, bEnd);
      }
      cAbx.appendChild(abxBtns); body.appendChild(cAbx);

      const cDl = document.createElement("div"); cDl.className = "ts-card";
      const tr = getCurrentTrack();
      const job = state.slsk.job || {}, q = state.slsk.queue || {};
      const jobActive = ["searching", "queued", "downloading"].includes(job.state);
      const r1 = document.createElement("div"); r1.className = "ts-row";
      r1.innerHTML = `<div style="min-width:0;flex:1"><div class="ts-label">Soulseek FLAC Downloader</div><div class="ts-hint" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(tr?.rawTitle ? `${tr.artist} - ${tr.rawTitle}` : "No track playing")}</div></div>`;
      if (jobActive) {
        const bc = document.createElement("button"); bc.className = "ts-btn ts-btn-danger"; bc.textContent = "Cancel"; bc.onclick = () => losslessMgr.cancelDownload(); r1.appendChild(bc);
      } else {
        const bg = document.createElement("button"); bg.className = "ts-btn ts-btn-pri"; bg.textContent = "Download FLAC";
        bg.disabled = !state.slsk.available || !state.slsk.configured || !tr?.rawTitle || tr.isEpisode; bg.style.opacity = bg.disabled ? "0.45" : "1";
        bg.onclick = () => losslessMgr.downloadCurrentTrack(); r1.appendChild(bg);
      }
      cDl.appendChild(r1);
      if (jobActive || job.state === "done" || job.state === "error") {
        const ji = document.createElement("div"); ji.className = "ts-hint"; ji.id = "ts-slsk-job-detail";
        ji.style.color = job.state === "error" ? "#fca5a5" : job.state === "done" ? "#86efac" : "rgba(255,255,255,0.80)";
        ji.textContent = job.error || job.detail || job.state; cDl.appendChild(ji);
        if (jobActive) {
          const pr = document.createElement("div"); pr.className = "ts-prog";
          pr.innerHTML = `<div id="ts-slsk-prog-bar" class="ts-prog-bar" style="width:${Math.max(6, Math.round((job.progress || 0) * 100))}%"></div>`;
          cDl.appendChild(pr);
        }
      }
      const qr = document.createElement("div"); qr.className = "ts-wrap";
      const bEnq = document.createElement("button"); bEnq.className = "ts-btn"; bEnq.textContent = "Queue Active Playlist"; bEnq.disabled = !state.slsk.available || !state.slsk.configured;
      bEnq.onclick = () => losslessMgr.enqueueCurrentContext(); qr.appendChild(bEnq);
      if (q.remaining > 0) {
        const bP = document.createElement("button"); bP.className = "ts-btn"; bP.textContent = q.paused ? "Resume" : "Pause"; bP.onclick = () => losslessMgr.queueAction(q.paused ? "resume" : "pause");
        const bC = document.createElement("button"); bC.className = "ts-btn ts-btn-danger"; bC.textContent = "Clear"; bC.onclick = () => losslessMgr.queueAction("clear");
        qr.append(bP, bC);
      }
      cDl.appendChild(qr);
      const diskUsedStr = (q.diskUsedMb || 0) >= 1024 ? `${((q.diskUsedMb || 0) / 1024).toFixed(2)} GB` : `${Math.round(q.diskUsedMb || 0)} MB`;
      const freeStr = q.diskFreeGb > 0 ? `${Number(q.diskFreeGb).toFixed(1)} GB free / ${Number(q.diskTotalGb || 0).toFixed(0)} GB` : "Checking disk...";
      const qi = document.createElement("div"); qi.className = "ts-hint";
      qi.textContent = (q.total > 0 ? `Queue: ${q.completed || 0}/${q.total || 0} (${q.remaining || 0} left) · ` : "") + `Library: ${diskUsedStr} · Disk: ${freeStr}`;
      cDl.appendChild(qi);
      body.appendChild(cDl);

      const cAcc = document.createElement("div"); cAcc.className = "ts-card";
      if (state.slsk.configured) {
        const r = document.createElement("div"); r.className = "ts-row";
        r.innerHTML = `<div><div class="ts-label">Soulseek: ${escHtml(state.slsk.username)}</div><div class="ts-hint">Encrypted locally (DPAPI / Keychain)</div></div>`;
        const bo = document.createElement("button"); bo.className = "ts-btn ts-btn-danger"; bo.textContent = "Sign Out"; bo.onclick = () => losslessMgr.logoutAccount();
        r.appendChild(bo); cAcc.appendChild(r);
      } else {
        const h = document.createElement("div"); h.innerHTML = `<div class="ts-label">Soulseek Account (Free)</div>`;
        const uI = document.createElement("input"); uI.className = "ts-sel-input"; uI.placeholder = "Soulseek username"; uI.value = slskUserDraft; uI.oninput = () => { slskUserDraft = uI.value; };
        const pI = document.createElement("input"); pI.className = "ts-sel-input"; pI.type = "password"; pI.placeholder = "Password"; pI.value = slskPassDraft; pI.oninput = () => { slskPassDraft = pI.value; };
        const bs = document.createElement("button"); bs.className = "ts-btn ts-btn-pri"; bs.textContent = slskBusy ? "Verifying..." : "Verify & Save"; bs.disabled = slskBusy || !state.slsk.available;
        bs.onclick = () => losslessMgr.saveAccount(slskUserDraft.trim(), slskPassDraft);
        cAcc.append(h, uI, pI, bs);
      }
      if (slskFeedback) { const fb = document.createElement("div"); fb.className = "ts-hint"; fb.style.color = "#fcd34d"; fb.textContent = slskFeedback; cAcc.appendChild(fb); }
      body.appendChild(cAcc);

      const cLib = document.createElement("div"); cLib.className = "ts-card";
      const lr = document.createElement("div"); lr.className = "ts-row";
      lr.innerHTML = `<div><div class="ts-label">Local Lossless Library (${state.losslessFiles.length})</div><div class="ts-hint">Primary + ${state.extraLosslessDirs.length} extra folder(s)</div></div>`;
      const lActs = document.createElement("div"); lActs.className = "ts-wrap";
      const bAddDir = document.createElement("button"); bAddDir.className = "ts-btn"; bAddDir.textContent = "+ Folder";
      bAddDir.onclick = () => studioPro.openInputModal({
        title: "Add External Local/NAS Lossless Folder (Read-Only)",
        hint: "Enter one folder path per line (Taurus scans .flac/.wav and never deletes external files):",
        initialValue: (state.extraLosslessDirs || []).join("\n"), multiline: true, okLabel: "Save Folders",
        onConfirm: (txt) => losslessMgr.saveExtraDirs(txt.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)),
      });
      const bRf = document.createElement("button"); bRf.className = "ts-btn"; bRf.textContent = "Refresh";
      bRf.onclick = () => losslessMgr.refreshFiles().then(() => renderPanel());
      lActs.append(bAddDir, bRf); lr.appendChild(lActs); cLib.appendChild(lr);

      if (spectralPreview) {
        const spBox = document.createElement("div"); spBox.className = "ts-preview";
        const col = spectralPreview.isFake ? "#f87171" : (spectralPreview.verdict === "verified_lossless" ? "#86efac" : "#fcd34d");
        spBox.innerHTML = `<div style="font-size:11.5px;font-weight:700;color:${col}">${escHtml(spectralPreview.file)}: ${escHtml(spectralPreview.label)}</div>` +
          `<div class="ts-spec-bar" style="margin-top:5px">${(spectralPreview.spectrum || []).map((v, i) => `<div title="${i + 1} kHz" style="flex:1;height:${Math.max(8, Math.round(v * 100))}%;background:${i >= 16 ? "#38bdf8" : "#1ed760"};border-radius:2px"></div>`).join("")}</div>`;
        cLib.appendChild(spBox);
      }

      for (const f of state.losslessFiles.slice(0, 25)) {
        const it = document.createElement("div"); it.className = "ts-ll-item" + (ll.active && ll.file === f.name ? " active" : "");
        const mb = (f.sizeBytes / 1048576).toFixed(1);
        const rk = f.sampleRate ? `${(f.sampleRate / 1000).toFixed(f.sampleRate % 1000 ? 1 : 0)} kHz` : "?";
        it.innerHTML = `<div style="min-width:0"><div class="ts-ll-name">${escHtml(f.name)}</div><div class="ts-ll-meta">${f.bitDepth || "?"}b · ${rk} · ${mb} MB${f.deletable === false ? " · EXT" : ""}</div></div>`;
        const bs = document.createElement("div"); bs.style.cssText = "display:flex;gap:3px;flex-shrink:0";
        const bp = document.createElement("button"); bp.className = "ts-btn"; bp.textContent = "Anchor";
        bp.onclick = () => { const cur = getCurrentTrack(); losslessMgr.attachFile(f.name, cur ? cur.positionSec : -1); };
        const bSpec = document.createElement("button"); bSpec.className = "ts-btn"; bSpec.textContent = "FFT"; bSpec.title = "Anti-Fake-FLAC Spectral Check";
        bSpec.onclick = async () => {
          Spicetify.showNotification?.("Analyzing FFT spectrum shelf...");
          const res = await safeFetchJson(`${SLSK_API}/lossless/analyze?file=${encodeURIComponent(f.name)}`);
          if (res.ok && res.data?.ok) { spectralPreview = { ...res.data, file: f.name }; renderPanel(); }
          else Spicetify.showNotification?.(res.data?.error || "Analysis failed (helper offline?)", true);
        };
        const bCvt = document.createElement("button"); bCvt.className = "ts-btn"; bCvt.textContent = "Export"; bCvt.title = "Tag / Convert / Offline FX Render";
        bCvt.onclick = () => studioPro.openInputModal({
          title: `Export / Tag: ${f.name}`,
          hint: "Enter action: 'tag' (embed Spotify metadata & HD cover), 'alac', 'opus', 'mp3', 'slowed' (Offline Slowed+Reverb), or 'fx' (render active PEQ/Bass/Karaoke).",
          initialValue: "alac", okLabel: "Run FFmpeg Job",
          onConfirm: async (act) => {
            const a = act.trim().toLowerCase();
            let res = { ok: false, data: { error: "Unknown action" } };
            if (a === "tag") {
              const cur = getCurrentTrack();
              res = await safeFetchJson(`${SLSK_API}/lossless/tag`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file: f.name, title: cur?.rawTitle || "", artist: cur?.artist || "", album: cur?.album || "", coverUrl: state.motion.hdCover || cur?.cover || "" }) });
            } else if (["alac", "opus", "mp3", "wav"].includes(a)) {
              res = await safeFetchJson(`${SLSK_API}/lossless/convert`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file: f.name, format: a }) });
            } else if (a === "slowed" || a === "fx") {
              res = await safeFetchJson(`${SLSK_API}/lossless/render-fx`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file: f.name, speed: a === "slowed" ? 0.85 : (c.pitchEnabled ? c.losslessSpeed : 1.0), reverb: a === "slowed" ? true : c.reverbEnabled, karaoke: c.vocalEnabled && c.vocalLevel < 40, bassDb: c.bassEnabled ? c.bassGainDb : 0, peqBands: c.peqEnabled ? c.peqBands : [], format: "flac" }) });
            }
            const ok = Boolean(res.ok && res.data?.ok);
            Spicetify.showNotification?.(ok ? `Done: ${res.data.file} (in TaurusReverb\\exports)` : (res.data?.error || "Failed"), !ok);
          },
        });
        bs.append(bp, bSpec, bCvt);
        if (f.deletable !== false) {
          const bd = document.createElement("button"); bd.className = "ts-btn ts-btn-danger"; bd.textContent = "✕"; bd.onclick = () => losslessMgr.deleteFile(f.name);
          bs.appendChild(bd);
        }
        it.appendChild(bs); cLib.appendChild(it);
      }
      body.appendChild(cLib);

      const cRec = document.createElement("div"); cRec.className = "ts-card";
      const rr = document.createElement("div"); rr.className = "ts-row";
      rr.innerHTML = `<div><div class="ts-label">Internal 24-bit WAV Recorder</div><div class="ts-hint">${escHtml(sys.recording ? `Recording ${sys.recordFile} (${Number(sys.recordSec || 0).toFixed(1)}s)` : "TaurusReverb\\recordings\\")}</div></div>`;
      if (sys.recording) {
        const bSt = document.createElement("button"); bSt.className = "ts-btn ts-btn-danger"; bSt.textContent = "Stop REC";
        bSt.onclick = () => fetch(`${API}/api/record/stop`, { method: "POST" }).catch(() => {}).then(() => fetchState(true)); rr.appendChild(bSt);
      } else {
        const bPost = document.createElement("button"); bPost.className = "ts-btn ts-btn-pri"; bPost.textContent = "REC Post-DSP";
        bPost.onclick = () => fetch(`${API}/api/record/start`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: tr?.rawTitle ? `${tr.artist} - ${tr.rawTitle}` : "Spotify-Mix", postDsp: true }) }).catch(() => {}).then(() => fetchState(true));
        const bDry = document.createElement("button"); bDry.className = "ts-btn"; bDry.textContent = "REC Dry";
        bDry.onclick = () => fetch(`${API}/api/record/start`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: tr?.rawTitle ? `${tr.artist} - ${tr.rawTitle} (Dry)` : "Spotify-Dry", postDsp: false }) }).catch(() => {}).then(() => fetchState(true));
        rr.append(bPost, bDry);
      }
      cRec.appendChild(rr); body.appendChild(cRec);

    // ==================== TAB 4: AMBIENT / FOCUS / SLEEP ====================
    } else if (activeTab === "ambient") {
      const cAmb = document.createElement("div"); cAmb.className = "ts-card";
      cAmb.appendChild(makeOptRow("Ambient Sounds (Native WASAPI Mixer)", state.connected ? "Synthesized in C++ audio engine" : "Standalone WebAudio Mode", local.ambientEnabled, (v) => { local.ambientEnabled = v; saveLocalPrefs(); ambientEngine.sync(); syncButton(); renderPanel(); }, "ts-sw-amb"));
      cAmb.appendChild(makeSlider("Ambient Master", Math.round(local.ambientMaster * 100), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => { local.ambientMaster = v / 100; saveLocalPrefs(); ambientEngine.sync(); }));
      for (const [key, label] of [["rain", "Rain"], ["fire", "Crackling Fire"], ["ocean", "Ocean Waves"], ["brown", "Brown Noise (Focus)"], ["cafe", "Coffee Shop Murmur"]]) {
        cAmb.appendChild(makeSlider(label, Math.round((local.ambientLevels[key] || 0) * 100), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => {
          local.ambientLevels[key] = v / 100;
          if (v > 0 && !local.ambientEnabled) { local.ambientEnabled = true; setToggleVisual("ts-sw-amb", true); }
          saveLocalPrefs(); ambientEngine.sync(); syncButton();
        }));
      }
      cAmb.appendChild(makeOptRow("Pause ambient during podcasts", "", local.ambientPodcastPause, (v) => { local.ambientPodcastPause = v; saveLocalPrefs(); renderPanel(); }));
      body.appendChild(cAmb);

      const cBin = document.createElement("div"); cBin.className = "ts-card";
      cBin.appendChild(makeOptRow("Binaural Beats Focus Engine (Headphones)", "Pure stereo L/R phase-locked oscillators in C++", c.binauralEnabled, (v) => pushConfig({ binauralEnabled: v })));
      const bg = document.createElement("div"); bg.className = "ts-grid5";
      [["Delta 2Hz", 2], ["Theta 6Hz", 6], ["Alpha 10Hz", 10], ["Beta 16Hz", 16], ["Gamma 40Hz", 40]].forEach(([lbl, hz]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (c.binauralEnabled && Math.abs(c.binauralBeatHz - hz) < 1 ? " sel" : "");
        b.style.textAlign = "center"; b.textContent = lbl;
        b.onclick = () => pushConfig({ binauralEnabled: true, binauralBeatHz: hz }); bg.appendChild(b);
      });
      cBin.append(bg,
        makeSlider("Carrier Pitch", Math.round(c.binauralCarrierHz || 200), 100, 400, 5, (v) => `${Math.round(v)} Hz`, (v) => pushConfig({ binauralCarrierHz: v }, false)),
        makeSlider("Beat Frequency", Number(c.binauralBeatHz || 10).toFixed(1), 1, 40, 0.5, (v) => `${Number(v).toFixed(1)} Hz`, (v) => pushConfig({ binauralBeatHz: v }, false)),
        makeSlider("Binaural Level", Math.round(c.binauralLevel || 25), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => pushConfig({ binauralLevel: v }, false))
      );
      body.appendChild(cBin);

      const cSlp = document.createElement("div"); cSlp.className = "ts-card";
      const rem = ambientEngine.remainingText();
      const safeFade = Math.max(5, Math.min(120, Math.round(Number(local.sleepFadeSec) || 30)));
      cSlp.innerHTML = `<div class="ts-label">Smart Sleep Timer (with ${safeFade}s Fade-Out)</div><div class="ts-hint">${rem ? `Active: ${escHtml(rem)}` : "Select minutes or end-of-track/album"}</div>`;
      const sg = document.createElement("div"); sg.className = "ts-grid4";
      [[0, "mins", "Off"], [15, "mins", "15 min"], [30, "mins", "30 min"], [60, "mins", "60 min"], [0, "endTrack", "End Track"], [0, "endAlbum", "End Album"]].forEach(([m, md, lbl]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + ((md === "mins" ? (local.sleepMode === "mins" && local.sleepMinutes === m) : local.sleepMode === md) ? " sel" : "");
        b.textContent = lbl; b.onclick = () => { ambientEngine.setSleepTimer(m, md); renderPanel(); }; sg.appendChild(b);
      });
      cSlp.append(sg, makeOptRow("Suspend PC when sleep timer finishes", "Calls Windows SetSuspendState / macOS pmset", local.sleepPc, (v) => { local.sleepPc = v; saveLocalPrefs(); renderPanel(); }));
      body.appendChild(cSlp);

    // ==================== TAB 5: DJ / PLAY / PRACTICE ====================
    } else if (activeTab === "dj") {
      const cM = document.createElement("div"); cM.className = "ts-card";
      const mt = state.meters;
      cM.innerHTML = `<div class="ts-label">Live Audiophile & Musical Meters</div>
        <div class="ts-grid4">
          <div class="ts-pill" style="cursor:default">BPM<small id="ts-m-bpm">${mt.bpm > 0 ? Math.round(mt.bpm) + " BPM" : "..."}</small></div>
          <div class="ts-pill" style="cursor:default">Chord/Key<small id="ts-m-chord">${escHtml(studioPro.detectLiveChord(mt.chroma))}</small></div>
          <div class="ts-pill" style="cursor:default">LUFS<small id="ts-m-lufs">${mt.lufs > -65 ? Number(mt.lufs).toFixed(1) : "-∞"}</small></div>
          <div class="ts-pill" style="cursor:default">Int LUFS<small id="ts-m-lufs-int">${mt.lufsIntegrated > -65 ? Number(mt.lufsIntegrated).toFixed(1) : "-∞"}</small></div>
          <div class="ts-pill" style="cursor:default">True Peak<small id="ts-m-peak">${mt.truePeakDb > -80 ? Number(mt.truePeakDb).toFixed(1) + " dBTP" : "-∞"}</small></div>
          <div class="ts-pill" style="cursor:default">Dynamic DR<small id="ts-m-dr">${mt.dynamicRangeDb > 0.1 ? "DR " + Number(mt.dynamicRangeDb).toFixed(1) : "--"}</small></div>
          <div class="ts-pill" style="cursor:default">Phase<small id="ts-m-phase">${mt.phaseCorr >= 0 ? "+" : ""}${Number(mt.phaseCorr || 0).toFixed(2)}</small></div>
          <div class="ts-pill" style="cursor:default">Limiter<small id="ts-m-clip" style="color:${mt.clipping ? "#f87171" : "#86efac"}">${mt.clipping ? "CLIP!" : "CLEAN"}</small></div>
        </div>`;
      body.appendChild(cM);

      const cDj = document.createElement("div"); cDj.className = "ts-card";
      cDj.append(
        makeOptRow("Harmonic AutoMix (220 Hz Bass-Swap)", "Smooth bass-cut outro into next track bass drop", local.autoMixEnabled, (v) => { local.autoMixEnabled = v; saveLocalPrefs(); djTools.resetAutoMixDsp(); syncButton(); renderPanel(); }),
        makeSlider("AutoMix Window", local.autoMixSec || 6, 3, 12, 1, (v) => `${Math.round(v)} s`, (v) => { local.autoMixSec = v; saveLocalPrefs(); })
      );
      const amRow = document.createElement("div"); amRow.className = "ts-row";
      amRow.innerHTML = `<div class="ts-hint">Status: <b id="ts-am-status" style="color:#93c5fd">${escHtml(djTools.getAutoMixStatus())}</b></div>`;
      const bTestAm = document.createElement("button"); bTestAm.className = "ts-btn ts-btn-pri"; bTestAm.textContent = "Test AutoMix"; bTestAm.onclick = () => djTools.testAutoMixNow();
      amRow.appendChild(bTestAm); cDj.appendChild(amRow);
      cDj.append(
        makeOptRow("Harmonic Queue Sort (Camelot + BPM)", "Auto-orders queue harmonically with fresh non-repeating progressions", local.harmonicQueueSortEnabled, (v) => { librarySocial.setHarmonicQueueSortEnabled(v); renderPanel(); }),
        makeOptRow("True Shuffle (Fisher-Yates)", "Unbiased random queue shuffle per playlist (mutually exclusive with Harmonic Sort)", local.trueShuffleEnabled, (v) => { djTools.setTrueShuffleEnabled(v); renderPanel(); })
      );
      const qActs = document.createElement("div"); qActs.className = "ts-wrap";
      const bHarm = document.createElement("button"); bHarm.className = "ts-btn" + (local.harmonicQueueSortEnabled ? " ts-btn-pri" : ""); bHarm.textContent = "Re-Sort Harmonic"; bHarm.disabled = !local.harmonicQueueSortEnabled; bHarm.style.opacity = local.harmonicQueueSortEnabled ? "1" : "0.45"; bHarm.onclick = () => librarySocial.sortQueueHarmonically();
      const bShuf = document.createElement("button"); bShuf.className = "ts-btn" + (local.trueShuffleEnabled ? " ts-btn-pri" : ""); bShuf.textContent = "Reshuffle Now"; bShuf.disabled = !local.trueShuffleEnabled; bShuf.style.opacity = local.trueShuffleEnabled ? "1" : "0.45"; bShuf.onclick = () => djTools.trueShuffleQueue();
      const bClrQ = document.createElement("button"); bClrQ.className = "ts-btn"; bClrQ.textContent = "Clear Queue"; bClrQ.onclick = () => clearTaurusQueue("Manual queue cleared — restored normal playlist order", true);
      const bRad = document.createElement("button"); bRad.className = "ts-btn"; bRad.textContent = "Smart Radio"; bRad.onclick = () => djTools.startSmartRadio();
      qActs.append(bHarm, bShuf, bClrQ, bRad); cDj.appendChild(qActs);
      cDj.append(
        makeOptRow("Leading + Trailing Silence Trimmer", "Auto-skips silent intros & dead air tails", c.trimSilenceEnabled, (v) => { pushConfig({ trimSilenceEnabled: v }); visualizer.sync(); }),
        makeOptRow("Stop After Current Track", "", local.stopAfterTrack, (v) => { local.stopAfterTrack = v; saveLocalPrefs(); renderPanel(); }),
        makeOptRow("Smooth Play/Pause Fade", "", c.smoothFadeEnabled, (v) => pushConfig({ smoothFadeEnabled: v })),
        makeOptRow("Mouse Wheel Fine Control", "", local.wheelFineControl, (v) => { local.wheelFineControl = v; saveLocalPrefs(); renderPanel(); })
      );
      body.appendChild(cDj);

      const cLp = document.createElement("div"); cLp.className = "ts-card";
      const curTr = getCurrentTrack();
      const cues = (curTr?.uri && local.hotCues?.[curTr.uri]) || [null, null, null, null];
      const fmtS = (ms) => ms == null ? "--:--" : `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
      cLp.innerHTML = `<div class="ts-label">CDJ Hot-Cues (Alt+1..4) & Practice Loop / Micro-Sampler</div>`;
      const cueG = document.createElement("div"); cueG.className = "ts-grid4";
      [0, 1, 2, 3].forEach((idx) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (cues[idx] != null ? " sel" : "");
        b.innerHTML = `CUE ${idx + 1}<small>${fmtS(cues[idx])}</small>`; b.title = "Click: Set/Jump · Right-click: Clear";
        b.onclick = () => djTools.triggerHotCue(idx);
        b.oncontextmenu = (e) => { e.preventDefault(); djTools.clearHotCue(idx); };
        cueG.appendChild(b);
      });
      cLp.appendChild(cueG);

      const lp = djTools.getLoop();
      const lpBtns = document.createElement("div"); lpBtns.className = "ts-wrap";
      const bA = document.createElement("button"); bA.className = "ts-btn"; bA.textContent = `Set A (${fmtS(lp.a)})`; bA.onclick = djTools.setA;
      const bB = document.createElement("button"); bB.className = "ts-btn"; bB.textContent = `Set B (${fmtS(lp.b)})`; bB.onclick = djTools.setB;
      const bRamp = document.createElement("button"); bRamp.className = "ts-btn" + (lp.rampEnabled ? " ts-btn-pri" : ""); bRamp.textContent = lp.rampEnabled ? "Speed-Ramp ON (+5%)" : "Speed-Ramp";
      bRamp.onclick = () => djTools.setRamp(!lp.rampEnabled, 0.05);
      const bCl = document.createElement("button"); bCl.className = "ts-btn ts-btn-danger"; bCl.textContent = "Clear"; bCl.onclick = djTools.clearLoop;
      lpBtns.append(bA, bB, bRamp, bCl); cLp.appendChild(lpBtns);

      const smpRow = document.createElement("div"); smpRow.className = "ts-wrap";
      [4, 8, 16].forEach((bars) => {
        const b = document.createElement("button"); b.className = "ts-btn"; b.textContent = `Chop ${bars}-Bar WAV`;
        b.onclick = async () => {
          const bpm = state.meters.bpm > 55 ? state.meters.bpm : (c.metronomeBpm || 120);
          const res = await safeFetchJson(`${API}/api/sample/capture`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bars, bpm, name: curTr?.title || "Loop" }) });
          Spicetify.showNotification?.(res.ok && res.data?.ok ? `Captured 24-bit zero-crossing loop: ${res.data.file}` : "Need audio playing to capture loop", !(res.ok && res.data?.ok));
        };
        smpRow.appendChild(b);
      });
      cLp.appendChild(smpRow);

      cLp.append(
        makeOptRow("Sample-Accurate Metronome", `Click track in C++ (${Math.round(c.metronomeBpm || 120)} BPM)`, c.metronomeEnabled, (v) => pushConfig({ metronomeEnabled: v })),
        makeSlider("Metronome BPM", Math.round(c.metronomeBpm || 120), 40, 240, 1, (v) => `${Math.round(v)} BPM`, (v) => pushConfig({ metronomeBpm: v }, false))
      );
      const metBtns = document.createElement("div"); metBtns.className = "ts-wrap";
      const bTap = document.createElement("button"); bTap.className = "ts-btn ts-btn-pri"; bTap.textContent = "Tap Tempo"; bTap.onclick = studioPro.tapTempo;
      const bSub = document.createElement("button"); bSub.className = "ts-btn"; bSub.textContent = c.metronomeSubdiv === 2 ? "Subdiv: Eighth (8th)" : "Subdiv: Quarter (4th)";
      bSub.onclick = () => pushConfig({ metronomeSubdiv: c.metronomeSubdiv === 2 ? 1 : 2 });
      metBtns.append(bTap, bSub); cLp.appendChild(metBtns); body.appendChild(cLp);

      const cBlk = document.createElement("div"); cBlk.className = "ts-card";
      cBlk.innerHTML = `<div class="ts-label">Smart Queue Rules, Fatigue Cooldown & Blocklist</div>`;
      const rr = local.radioRules;
      const rGrid = document.createElement("div"); rGrid.className = "ts-grid3";
      [["Skip Live", "skipLive"], ["Skip Remix", "skipRemix"], ["Skip Sped/Slow", "skipSpedSlow"], ["Skip Clean", "skipClean"], ["Skip Acoustic", "skipAcoustic"], ["Skip Instrum.", "skipInstrumental"]].forEach(([lbl, k]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (rr[k] ? " sel" : ""); b.textContent = lbl;
        b.onclick = () => { rr[k] = !rr[k]; saveLocalPrefs(); renderPanel(); }; rGrid.appendChild(b);
      });
      cBlk.append(rGrid,
        makeOptRow("Song Fatigue Auto-Skip", `Skips songs played >=${local.fatigueCooldown.maxPlays}x in last ${local.fatigueCooldown.windowDays} days`, local.fatigueCooldown.enabled, (v) => { local.fatigueCooldown.enabled = v; saveLocalPrefs(); renderPanel(); })
      );
      const blkBtns = document.createElement("div"); blkBtns.className = "ts-wrap";
      const bBA = document.createElement("button"); bBA.className = "ts-btn"; bBA.textContent = "+ Block Artist";
      bBA.onclick = () => studioPro.openInputModal({ title: "Block Artist (Auto-Skip)", initialValue: curTr?.artist?.split(",")[0] || "", okLabel: "Block", onConfirm: (name) => { if (name.trim() && !local.blockedArtists.includes(name.trim())) { local.blockedArtists.push(name.trim()); saveLocalPrefs(); renderPanel(); } } });
      const bBK = document.createElement("button"); bBK.className = "ts-btn"; bBK.textContent = "+ Block Keyword";
      bBK.onclick = () => studioPro.openInputModal({ title: "Block Title Keyword", placeholder: "e.g. remix, live", okLabel: "Block", onConfirm: (kw) => { if (kw.trim() && !local.blockedKeywords.includes(kw.trim())) { local.blockedKeywords.push(kw.trim()); saveLocalPrefs(); renderPanel(); } } });
      blkBtns.append(bBA, bBK); cBlk.appendChild(blkBtns);
      const chips = document.createElement("div"); chips.className = "ts-wrap";
      local.blockedArtists.forEach((a, i) => { const ch = document.createElement("button"); ch.className = "ts-btn ts-btn-danger"; ch.textContent = `Artist: ${a} ✕`; ch.onclick = () => { local.blockedArtists.splice(i, 1); saveLocalPrefs(); renderPanel(); }; chips.appendChild(ch); });
      local.blockedKeywords.forEach((k, i) => { const ch = document.createElement("button"); ch.className = "ts-btn ts-btn-danger"; ch.textContent = `KW: ${k} ✕`; ch.onclick = () => { local.blockedKeywords.splice(i, 1); saveLocalPrefs(); renderPanel(); }; chips.appendChild(ch); });
      if (chips.childElementCount) cBlk.appendChild(chips);
      body.appendChild(cBlk);

    // ==================== TAB 6: LYRICS / VISUALS / UI ====================
    } else if (activeTab === "lyrics") {
      const cMot = document.createElement("div"); cMot.className = "ts-card";
      cMot.append(
        makeOptRow("Spotify Performance Mode (Low RAM / GPU)", "Disables glass blur, video wallpapers & WebGL for max speed", local.perfMode, (v) => { local.perfMode = v; saveLocalPrefs(); applyUiTweaks(); coverEngine.syncVisuals(); visualizer.sync(); renderPanel(); }),
        makeOptRow("Animated Artwork (Apple Music + Canvas)", "", local.animatedArtwork, (v) => { local.animatedArtwork = v; saveLocalPrefs(); coverEngine.syncVisuals(); renderPanel(); }),
        makeOptRow("Animated Wallpaper Backdrop", "", local.animatedWallpaper, (v) => { local.animatedWallpaper = v; saveLocalPrefs(); applyUiTweaks(); coverEngine.syncVisuals(); renderPanel(); }),
        makeOptRow("WebGL Audio-Reactive Liquid Mesh Shader", "GPU procedural fluid mesh driven by real sub-bass energy", local.webglMesh, (v) => { local.webglMesh = v; saveLocalPrefs(); applyUiTweaks(); coverEngine.syncVisuals(); visualizer.sync(); renderPanel(); })
      );
      const mStat = document.createElement("div"); mStat.className = "ts-hint"; mStat.id = "ts-motion-status"; mStat.style.color = "#bae6fd"; mStat.textContent = coverEngine.getMotionStatusText();
      cMot.appendChild(mStat);
      const motBtns = document.createElement("div"); motBtns.className = "ts-wrap";
      const bPip = document.createElement("button"); bPip.className = "ts-btn ts-btn-pri"; bPip.textContent = floatingPipBar.isOpen() ? "Close Floating Bar" : "Floating PiP Bar";
      bPip.onclick = () => floatingPipBar.isOpen() ? (floatingPipBar.close(), renderPanel()) : floatingPipBar.open();
      const bFs = document.createElement("button"); bFs.className = "ts-btn"; bFs.textContent = "Fullscreen (Shift+F)"; bFs.onclick = () => { setOpen(false); fullscreenView.setOpen(true); };
      const bCf = document.createElement("button"); bCf.className = "ts-btn"; bCf.textContent = "3D Cover Flow"; bCf.onclick = () => { setOpen(false); librarySocial.coverFlow.open(); };
      const bTh = document.createElement("button"); bTh.className = "ts-btn"; bTh.textContent = "2nd-Monitor Theater"; bTh.onclick = () => librarySocial.openTheaterPopout();
      const bL1 = document.createElement("button"); bL1.className = "ts-btn"; bL1.textContent = "Custom Cover/Video";
      bL1.onclick = () => {
        const cur = getCurrentTrack(); if (!cur?.uri) return;
        const fi = document.createElement("input"); fi.type = "file"; fi.accept = "image/*,video/webm,video/mp4";
        fi.onchange = async () => {
          const f = fi.files?.[0]; if (!f) return;
          if (f.size > 25 * 1024 * 1024) { Spicetify.showNotification?.("Cover/video file too large (>25 MB)", true); return; }
          const b64 = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result || "")); r.readAsDataURL(f); });
          const res = await safeFetchJson(`${SLSK_API}/artwork/custom`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trackKey: cur.uri, dataBase64: b64, mime: f.type || "image/jpeg" }) });
          if (res.ok && res.data?.ok) { state.customArt = res.data.items || {}; coverEngine.loadMotionForTrack(cur); Spicetify.showNotification?.("Custom local cover/video applied!"); }
          else Spicetify.showNotification?.(res.data?.error || "Upload failed (helper offline?)", true);
        };
        fi.click();
      };
      motBtns.append(bPip, bFs, bCf, bTh, bL1);
      const bRetryArt = document.createElement("button"); bRetryArt.className = "ts-btn"; bRetryArt.textContent = "Retry Animated Artwork";
      bRetryArt.onclick = () => coverEngine.retryMotionLookup();
      motBtns.appendChild(bRetryArt);
      cMot.appendChild(motBtns); body.appendChild(cMot);

      const cLy = document.createElement("div"); cLy.className = "ts-card";
      cLy.append(
        makeOptRow("Word-by-Word Synced Lyrics (ELRC / LRCLIB)", "", local.lyricsEnabled, (v) => { local.lyricsEnabled = v; saveLocalPrefs(); if (v) lyricsEngine.loadForTrack(getCurrentTrack(), true); lyricsEngine.renderOverlay(); renderPanel(); }),
        makeOptRow("Romanize Lyrics (JP/KR/RU/GR)", "", local.lyricsRomanize, (v) => { local.lyricsRomanize = v; if (v) local.lyricsEnabled = true; saveLocalPrefs(); lyricsEngine.loadForTrack(getCurrentTrack(), true); renderPanel(); }),
        makeOptRow("Live Lyrics Translation", "", local.lyricsTranslate, (v) => { local.lyricsTranslate = v; if (v) local.lyricsEnabled = true; saveLocalPrefs(); lyricsEngine.loadForTrack(getCurrentTrack(), true); renderPanel(); }),
        makeOptRow("Language Learning Mode (Click Words)", `Click any lyric word to define & save (${(local.glossary || []).length} saved)`, local.langStudyMode, (v) => { local.langStudyMode = v; saveLocalPrefs(); lyricsEngine.renderOverlay(); fullscreenView.updateLyric(); renderPanel(); })
      );
      const offRow = document.createElement("div"); offRow.className = "ts-wrap";
      [[-250, "-250ms"], [-50, "-50ms"], [50, "+50ms"], [250, "+250ms"]].forEach(([d, lbl]) => {
        const b = document.createElement("button"); b.className = "ts-btn"; b.textContent = lbl; b.onclick = () => lyricsEngine.adjustOffsetMs(d); offRow.appendChild(b);
      });
      const bTapSync = document.createElement("button"); bTapSync.className = "ts-btn"; bTapSync.textContent = "Tap-to-Sync"; bTapSync.onclick = () => studioPro.openTapToSyncEditor();
      const bCard1 = document.createElement("button"); bCard1.className = "ts-btn ts-btn-pri"; bCard1.textContent = "Lyric Card 1:1"; bCard1.onclick = () => studioPro.generateLyricCard("1:1");
      const bCard9 = document.createElement("button"); bCard9.className = "ts-btn"; bCard9.textContent = "Lyric Card 9:16"; bCard9.onclick = () => studioPro.generateLyricCard("9:16");
      const bGlos = document.createElement("button"); bGlos.className = "ts-btn"; bGlos.textContent = "Export Glossary"; bGlos.onclick = lyricsEngine.exportGlossaryCsv;
      const bDos = document.createElement("button"); bDos.className = "ts-btn"; bDos.textContent = "Track Dossier";
      bDos.onclick = async () => { dossierPreview = { loading: true }; renderPanel(); dossierPreview = await fetchTrackDossierData(getCurrentTrack()); renderPanel(); };
      offRow.append(bTapSync, bCard1, bCard9, bGlos, bDos);
      const lyPrev = document.createElement("div"); lyPrev.className = "ts-preview"; lyPrev.id = "ts-lyrics-preview"; lyPrev.innerHTML = lyricsEngine.renderPreviewHtml();
      cLy.append(lyPrev, offRow);
      if (dossierPreview) {
        const dp = document.createElement("div"); dp.className = "ts-preview";
        if (dossierPreview.loading) dp.textContent = "Loading MusicBrainz credits & Wikipedia dossier...";
        else {
          const crs = (dossierPreview.credits || []).slice(0, 6).map((x) => `${escHtml(x.role)}: ${escHtml(x.name)}`).join(" · ");
          dp.innerHTML = `<div style="font-size:11.5px;color:#bae6fd">${escHtml(dossierPreview.releaseDate || "")} ${dossierPreview.isrc ? "· ISRC " + escHtml(dossierPreview.isrc) : ""}</div>` +
            (crs ? `<div class="ts-hint" style="margin-top:3px"><b>Credits:</b> ${crs}</div>` : "") +
            (dossierPreview.summary ? `<div class="ts-hint" style="margin-top:3px">${escHtml(dossierPreview.summary)}</div>` : "");
        }
        cLy.appendChild(dp);
      }
      body.appendChild(cLy);

      const cViz = document.createElement("div"); cViz.className = "ts-card";
      cViz.appendChild(makeOptRow("Live 60 FPS Visualizer", "FFT, Oscilloscope, VU, Stereo Vectorscope & Waterfall Spectrogram", local.visualizer, (v) => { local.visualizer = v; saveLocalPrefs(); visualizer.sync(); renderPanel(); }));
      const vm = document.createElement("div"); vm.className = "ts-grid3";
      [["bars", "FFT Bars"], ["mirror", "Mirrored"], ["scope", "Oscilloscope"], ["vu", "VU Meter"], ["vector", "Vectorscope"], ["waterfall", "Waterfall"]].forEach(([id, lbl]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (local.vizMode === id ? " sel" : ""); b.textContent = lbl;
        b.onclick = () => { local.vizMode = id; local.visualizer = true; saveLocalPrefs(); visualizer.sync(); renderPanel(); }; vm.appendChild(b);
      });
      cViz.appendChild(vm); body.appendChild(cViz);

      const cTh = document.createElement("div"); cTh.className = "ts-card";
      cTh.innerHTML = `<div class="ts-label">Themes, Layouts, Theme Studio & Bloat Cleaner</div>`;
      const themesOn = local.uiThemesEnabled !== false;
      cTh.appendChild(
        makeOptRow("Enable UI Themes (TaurusGlass & Presets)", "Disable to restore stock Spotify look with zero restart", themesOn, (v) => { local.uiThemesEnabled = v; saveLocalPrefs(); applyUiTweaks(); coverEngine.syncVisuals(); visualizer.sync(); renderPanel(); })
      );
      if (themesOn) {
        const tg = document.createElement("div"); tg.className = "ts-grid3";
        [["taurusGlass", "TaurusGlass"], ["amoled", "AMOLED #000"], ["appleDark", "Apple Dark"], ["appleLight", "Apple Light"], ["spotifyClean", "Spotify Clean"]].forEach(([id, lbl]) => {
          const b = document.createElement("button"); b.className = "ts-pill" + (local.themePreset === id ? " sel" : ""); b.textContent = lbl;
          b.onclick = () => { local.themePreset = id; saveLocalPrefs(); applyUiTweaks(); coverEngine.syncVisuals(); renderPanel(); }; tg.appendChild(b);
        });
        const lg = document.createElement("div"); lg.className = "ts-grid5";
        [["default", "Default"], ["appleMusic", "Apple"], ["tidal", "Tidal"], ["compact", "Compact"], ["winamp", "Winamp"]].forEach(([id, lbl]) => {
          const b = document.createElement("button"); b.className = "ts-pill" + (local.layoutPreset === id ? " sel" : ""); b.style.textAlign = "center"; b.textContent = lbl;
          b.onclick = () => { local.layoutPreset = id; saveLocalPrefs(); applyUiTweaks(); renderPanel(); }; lg.appendChild(b);
        });
        cTh.append(tg, lg,
          makeOptRow("Theme Studio (Custom Blur / Opacity / Accent)", "", local.themeStudio.enabled, (v) => { local.themeStudio.enabled = v; saveLocalPrefs(); applyUiTweaks(); renderPanel(); })
        );
        if (local.themeStudio.enabled) {
          cTh.append(
            makeSlider("Glass Blur", local.themeStudio.blurPx, 0, 48, 2, (v) => `${v} px`, (v) => { local.themeStudio.blurPx = v; saveLocalPrefs(); scheduleUiTweaks(); }),
            makeSlider("Surface Opacity", Math.round(local.themeStudio.opacity * 100), 30, 96, 2, (v) => `${v}%`, (v) => { local.themeStudio.opacity = v / 100; saveLocalPrefs(); scheduleUiTweaks(); }),
            makeSlider("Corner Radius", local.themeStudio.radiusPx, 0, 26, 2, (v) => `${v} px`, (v) => { local.themeStudio.radiusPx = v; saveLocalPrefs(); scheduleUiTweaks(); })
          );
          const tsRow = document.createElement("div"); tsRow.className = "ts-row";
          const cPick = document.createElement("input"); cPick.type = "color"; cPick.value = local.themeStudio.accentHex || "#1ed760";
          cPick.oninput = () => { local.themeStudio.accentHex = cPick.value; saveLocalPrefs(); scheduleUiTweaks(); };
          const bExpCss = document.createElement("button"); bExpCss.className = "ts-btn"; bExpCss.textContent = "Export Theme .css";
          bExpCss.onclick = () => {
            const blob = new Blob([buildThemeStudioCss()], { type: "text/css" });
            const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "taurus-custom-theme.css"; a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 4000);
          };
          tsRow.append(cPick, bExpCss); cTh.appendChild(tsRow);
        }
      } else {
        const thOffHint = document.createElement("div");
        thOffHint.className = "ts-hint";
        thOffHint.textContent = "UI Themes disabled — using native Spotify dark appearance.";
        cTh.appendChild(thOffHint);
      }
      const bl = local.bloat;
      const blG = document.createElement("div"); blG.className = "ts-grid4";
      [["Merch", "merch"], ["Concerts", "concerts"], ["Videos", "videos"], ["Home Chips", "homeChips"], ["Podcasts", "podcasts"], ["Audiobooks", "audiobooks"], ["SmartShuf", "smartShuffle"], ["RightBar", "nowPlayingRight"]].forEach(([lbl, k]) => {
        const b = document.createElement("button"); b.className = "ts-pill" + (bl[k] ? " sel" : ""); b.textContent = `Hide ${lbl}`;
        b.onclick = () => { bl[k] = !bl[k]; saveLocalPrefs(); applyUiTweaks(); renderPanel(); }; blG.appendChild(b);
      });
      cTh.append(blG,
        makeOptRow("Zen Mode (Hide Sidebars)", "", local.zenMode, (v) => { local.zenMode = v; saveLocalPrefs(); applyUiTweaks(); renderPanel(); }),
        makeOptRow("Title Cleaner", "", local.titleCleaner, (v) => { local.titleCleaner = v; saveLocalPrefs(); applyDomTitleCleaner(); renderPanel(); })
      );
      body.appendChild(cTh);

    // ==================== TAB 7: STATS / LIBRARY ====================
    } else if (activeTab === "stats") {
      const sum = playStats.computeSummary();
      const cWr = document.createElement("div"); cWr.className = "ts-card";
      cWr.innerHTML = `<div class="ts-label">Live Local Wrapped & Activity Heatmap</div>
        <div class="ts-grid3">
          <div class="ts-pill" style="cursor:default">Plays<small>${sum.totalPlays}</small></div>
          <div class="ts-pill" style="cursor:default">Minutes<small>${sum.totalMins} min</small></div>
          <div class="ts-pill" style="cursor:default">Peak Hour<small>${String(sum.peakHour).padStart(2, "0")}:00</small></div>
        </div>
        <div style="margin-top:4px">${librarySocial.renderHeatmapSvg(sum.byDay)}</div>`;
      if (sum.topArtists.length) {
        const ta = document.createElement("div"); ta.className = "ts-hint";
        ta.innerHTML = `<b>Top Artists:</b> ` + sum.topArtists.slice(0, 5).map(([n, cnt]) => `${escHtml(n)} (${cnt})`).join(" · ");
        cWr.appendChild(ta);
      }
      body.appendChild(cWr);

      const cRate = document.createElement("div"); cRate.className = "ts-card";
      const curTr = getCurrentTrack();
      const curRec = (curTr?.uri && local.ratings?.[curTr.uri]) || { stars: 0, note: "" };
      cRate.innerHTML = `<div class="ts-label">Star Rating, Notes & Mood Tags</div><div class="ts-hint">${escHtml(curTr?.title ? `${curTr.artist} — ${curTr.title}` : "Play a track to rate or tag")}</div>`;
      const stRow = document.createElement("div"); stRow.className = "ts-wrap";
      [1, 2, 3, 4, 5].forEach((n) => {
        const b = document.createElement("button"); b.className = "ts-btn" + (curRec.stars >= n ? " ts-btn-pri" : ""); b.textContent = "★";
        b.onclick = () => { if (curTr?.uri) librarySocial.setTrackRating(curTr.uri, n); }; stRow.appendChild(b);
      });
      const bNote = document.createElement("button"); bNote.className = "ts-btn"; bNote.textContent = curRec.note ? "Edit Note" : "+ Note";
      bNote.onclick = () => { if (curTr?.uri) librarySocial.editTrackNote(curTr.uri); };
      const bAddTag = document.createElement("button"); bAddTag.className = "ts-btn"; bAddTag.textContent = "+ Mood Tag";
      bAddTag.onclick = () => {
        if (!curTr?.uri) return;
        studioPro.openInputModal({
          title: "Add Mood Tag", placeholder: "gym, focus, late-night", okLabel: "Add Tag",
          onConfirm: (raw) => {
            const tag = raw.trim().toLowerCase().replace(/^#/, ""); if (!tag) return;
            const rec = local.trackTags[curTr.uri] || { title: curTr.rawTitle, artist: curTr.artist, tags: [] };
            if (!rec.tags.includes(tag)) rec.tags.push(tag);
            local.trackTags[curTr.uri] = rec; saveLocalPrefs(); renderPanel();
          },
        });
      };
      stRow.append(bNote, bAddTag); cRate.appendChild(stRow);
      if (curRec.note) { const nt = document.createElement("div"); nt.className = "ts-preview"; nt.style.fontSize = "11.5px"; nt.textContent = curRec.note; cRate.appendChild(nt); }
      body.appendChild(cRate);

      const cPl = document.createElement("div"); cPl.className = "ts-card";
      cPl.innerHTML = `<div class="ts-label">Playlist & Discovery Power Tools</div>`;
      const pb = document.createElement("div"); pb.className = "ts-wrap";
      const mkB = (lbl, cls, fn) => { const b = document.createElement("button"); b.className = "ts-btn " + cls; b.textContent = lbl; b.onclick = fn; return b; };
      pb.append(
        mkB("Smart Playlist (4★+)", "ts-btn-pri", () => librarySocial.runSmartPlaylistRules({ minRating: 4, name: "Taurus 4★+ Favorites" })),
        mkB("Local FLAC Mix", "", () => librarySocial.runSmartPlaylistRules({ onlyLossless: true, name: "Taurus True Lossless" })),
        mkB("Fix Ghost Tracks", "", () => librarySocial.fixGhostTracks()),
        mkB("Set Ops (Merge/Diff)", "", () => librarySocial.openPlaylistSetOpsModal()),
        mkB("Universal Importer", "ts-btn-pri", () => librarySocial.openUniversalImporterModal()),
        mkB("Clean Releases Radar", "", async () => { Spicetify.showNotification?.("Scanning followed artists..."); await librarySocial.fetchCleanNewReleases(false); renderPanel(); }),
        mkB("Remove Duplicates", "ts-btn-danger", () => playlistTools.removeDuplicates()),
        mkB("JSON", "", () => playlistTools.exportPlaylist("json")),
        mkB("CSV", "", () => playlistTools.exportPlaylist("csv")),
        mkB("M3U", "", () => playlistTools.exportPlaylist("m3u"))
      );
      cPl.appendChild(pb);
      const rels = librarySocial.getCachedReleases();
      if (rels.length) {
        for (const r of rels.slice(0, 6)) {
          const row = document.createElement("div"); row.className = "ts-ll-item";
          row.innerHTML = `<div style="min-width:0"><div class="ts-ll-name">${escHtml(r.name)}</div><div class="ts-ll-meta">${escHtml(r.artist)} · ${escHtml(r.type)} · ${escHtml(r.date)}</div></div>`;
          const bPlay = document.createElement("button"); bPlay.className = "ts-btn"; bPlay.textContent = "▶";
          bPlay.onclick = () => Spicetify.Player?.playUri?.(r.uri); row.appendChild(bPlay); cPl.appendChild(row);
        }
      }
      body.appendChild(cPl);

      const cHi = document.createElement("div"); cHi.className = "ts-card";
      const hIn = document.createElement("input"); hIn.className = "ts-sel-input"; hIn.placeholder = "Search local play history (up to 10,000 plays)...";
      hIn.value = historyQuery;
      const hList = document.createElement("div"); hList.style.cssText = "display:flex;flex-direction:column;gap:5px;";
      const drawHistory = () => {
        hList.innerHTML = "";
        const qLow = historyQuery.trim().toLowerCase();
        const log = playStats.loadLog();
        let shown = 0;
        for (let i = log.length - 1; i >= 0 && shown < 12; i--) {
          const h = log[i];
          if (qLow && !`${h.artist} ${h.title}`.toLowerCase().includes(qLow)) continue;
          const row = document.createElement("div"); row.className = "ts-ll-item";
          const dt = new Date(h.ts).toLocaleString([], { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
          row.innerHTML = `<div style="min-width:0"><div class="ts-ll-name">${escHtml(h.artist)} — ${escHtml(h.title)}</div><div class="ts-ll-meta">${dt}${h.lossless ? " · LOSSLESS" : ""}</div></div>`;
          hList.appendChild(row);
          shown++;
        }
      };
      hIn.oninput = () => { historyQuery = hIn.value; drawHistory(); };
      drawHistory();
      cHi.append(hIn, hList);
      body.appendChild(cHi);

    // ==================== TAB 8: SYSTEM / SOCIAL / DIAGNOSTICS ====================
    } else if (activeTab === "system") {
      const cAud = document.createElement("div"); cAud.className = "ts-card";
      cAud.innerHTML = `<div class="ts-label">Audio Output & Bit-Perfect Exclusive</div>`;
      if (state.audioDevices.length) {
        const oSel = document.createElement("select"); oSel.className = "ts-sel-input";
        for (const dev of state.audioDevices) {
          const o = document.createElement("option"); o.value = dev.id; o.textContent = (dev.isDefault ? "★ " : "") + dev.name;
          if (dev.isDefault) o.selected = true; oSel.appendChild(o);
        }
        oSel.onchange = () => librarySocial.switchAudioDevice(oSel.value);
        cAud.appendChild(oSel);
      }
      cAud.append(
        makeOptRow("Bit-Perfect WASAPI Exclusive Mode", t.exclusiveActive ? "ACTIVE: Hardware exclusive stream locked" : "Bypasses Windows mixer on next device/track switch", c.exclusiveMode, (v) => pushConfig({ exclusiveMode: v })),
        makeOptRow("Auto-Switch DSP per Output Device", `Current: ${sys.audioDeviceName || "Detecting..."}`, local.autoDeviceProfiles, (v) => { local.autoDeviceProfiles = v; saveLocalPrefs(); syncBackgroundPolling(); renderPanel(); })
      );
      if (sys.audioDeviceName) {
        const dSel = document.createElement("select"); dSel.className = "ts-sel-input";
        dSel.innerHTML = `<option value="">-- Assign DSP profile to "${escHtml(sys.audioDeviceName.slice(0, 32))}" --</option>` +
          Object.keys(getAllSnapshots()).map((nm) => `<option value="${escHtml(nm)}" ${local.deviceProfiles[sys.audioDeviceName] === nm ? "selected" : ""}>${escHtml(nm)}</option>`).join("");
        dSel.onchange = () => { if (dSel.value) local.deviceProfiles[sys.audioDeviceName] = dSel.value; else delete local.deviceProfiles[sys.audioDeviceName]; saveLocalPrefs(); };
        cAud.appendChild(dSel);
      }
      body.appendChild(cAud);

      const cSys = document.createElement("div"); cSys.className = "ts-card";
      cSys.append(
        makeOptRow("Gaming & Low-RAM Mode", sys.gamingFullscreenActive ? "Fullscreen game detected -> visuals paused!" : "Auto-pauses animated video & visualizer during fullscreen games", c.gamingModeEnabled, (v) => { pushConfig({ gamingModeEnabled: v }); setTimeout(() => { coverEngine.syncVisuals(); visualizer.sync(); }, 100); }),
        makeOptRow("Dynamic Desktop Wallpaper Sync", "Blurs current album cover onto Windows wallpaper (restores on disable)", c.wallpaperSyncEnabled, (v) => pushConfig({ wallpaperSyncEnabled: v })),
        makeOptRow("Win11 Reactive Album Window Border", "", c.windowAccentBorder, (v) => pushConfig({ windowAccentBorder: v })),
        makeOptRow("Windows Taskbar Playback Progress Bar", "Shows live track progress directly on Spotify taskbar icon", c.taskbarProgressEnabled, (v) => pushConfig({ taskbarProgressEnabled: v })),
        makeOptRow("Smart Auto-Ducking (Discord / Apps)", sys.duckingActive ? "Active right now" : "Ducks Spotify during voice chat", c.duckEnabled, (v) => pushConfig({ duckEnabled: v })),
        makeOptRow("Expanded Global Hotkeys (Ctrl+Alt+...)", "R Reverb · K Karaoke · L Lossless · S Spatial · M Master · B Ambient · H HUD · W Wall · P Pause · N Next", c.hotkeysEnabled, (v) => pushConfig({ hotkeysEnabled: v })),
        makeOptRow("Native Glass Mini-HUD (w/ Live FFT)", "", c.miniHudEnabled, (v) => pushConfig({ miniHudEnabled: v })),
        makeOptRow("Track Change OSD Toast", "", c.osdToastEnabled, (v) => pushConfig({ osdToastEnabled: v }))
      );
      const bdSel = document.createElement("select"); bdSel.className = "ts-sel-input";
      [[0, "Win11 Window Material: Default"], [1, "Win11 Mica"], [2, "Win11 Acrylic"], [3, "Win11 Tabbed Mica"]].forEach(([v, l]) => {
        const o = document.createElement("option"); o.value = String(v); o.textContent = l; if ((c.windowBackdropMode || 0) === v) o.selected = true; bdSel.appendChild(o);
      });
      bdSel.onchange = () => pushConfig({ windowBackdropMode: Number(bdSel.value) });
      cSys.appendChild(bdSel); body.appendChild(cSys);

      const cSoc = document.createElement("div"); cSoc.className = "ts-card";
      const sc = state.slsk.scrobble || {};
      cSoc.appendChild(
        makeOptRow("Multi-Platform Scrobbling", `Last.fm: ${sc.lastfmConfigured ? "ON" : "Off"} · ListenBrainz: ${sc.lbConfigured ? "ON" : "Off"} · Queued: ${sc.queuedCount || 0}`, Boolean(sc.enabled), async (v) => {
          await safeFetchJson(`${SLSK_API}/scrobble/config`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: v }) });
          losslessMgr.fetchSlsk().then(renderPanel);
        })
      );
      const bScrCfg = document.createElement("button"); bScrCfg.className = "ts-btn"; bScrCfg.textContent = "Configure ListenBrainz / Last.fm Tokens";
      bScrCfg.onclick = () => studioPro.openInputModal({
        title: "Configure Scrobbler (Encrypted Locally)",
        hint: "Enter ListenBrainz User Token (or JSON: {\"lbToken\":\"...\",\"lastfmUser\":\"...\",\"lastfmApiKey\":\"...\",\"lastfmApiSecret\":\"...\",\"lastfmPassword\":\"...\"})",
        placeholder: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx", okLabel: "Save Scrobbler",
        onConfirm: async (val) => {
          const trimmed = val.trim();
          if (!trimmed) return;
          let payload = { enabled: true, lbEnabled: true, lbToken: trimmed };
          if (trimmed.startsWith("{")) {
            try { payload = { enabled: true, ...JSON.parse(trimmed) }; }
            catch { Spicetify.showNotification?.("Invalid JSON format for Scrobbler config", true); return; }
          }
          const res = await safeFetchJson(`${SLSK_API}/scrobble/config`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
          const ok = Boolean(res.ok && res.data?.ok);
          Spicetify.showNotification?.(ok ? "Scrobbler credentials saved!" : (res.data?.error || "Auth failed (helper offline?)"), !ok);
          losslessMgr.fetchSlsk().then(renderPanel);
        },
      });
      cSoc.appendChild(bScrCfg); body.appendChild(cSoc);

      const cNet = document.createElement("div"); cNet.className = "ts-card";
      const tun = state.slsk.tunnel || {};
      const jamRow = makeOptRow("Web Jam Listen Together + Live Room Chat", "", c.webJamEnabled, (v) => {
        pushConfig({ webJamEnabled: v });
        if (v) { lyricsEngine.loadForTrack(getCurrentTrack(), true); setTimeout(() => webJamBridge.pushTrackState(true), 250); }
      });
      const jamSub = document.createElement("div"); jamSub.className = "ts-hint"; jamSub.id = "ts-jam-clients";
      jamSub.style.color = "#86efac";
      jamSub.textContent = `Room: ${state.webJam.onlineGuests || 0} online · ${state.webJam.streamClients || 0} listening`;
      cNet.append(
        jamRow, jamSub,
        makeOptRow("Live Party Audio Stream (LAN / Tunnel PCM)", "Streams real-time stereo audio to guests via WebAudio", c.lanStreamEnabled, (v) => pushConfig({ lanStreamEnabled: v }))
      );
      const tRow = document.createElement("div"); tRow.className = "ts-wrap";
      const bTun = document.createElement("button"); bTun.className = "ts-btn ts-btn-pri";
      bTun.textContent = tun.running ? "Stop Cloudflare Tunnel" : "Share Outside LAN (Cloudflare Tunnel)";
      bTun.onclick = async () => {
        bTun.disabled = true;
        try {
          if (!tun.running) {
            pushConfig({ webJamEnabled: true, lanStreamEnabled: true }, false);
            lyricsEngine.loadForTrack(getCurrentTrack(), true);
            webJamBridge.sync();
            await new Promise((res) => setTimeout(res, 400));
          }
          const ep = tun.running ? "/jam/tunnel/stop" : "/jam/tunnel/start";
          Spicetify.showNotification?.(tun.running ? "Stopping Cloudflare Tunnel..." : "Starting Cloudflare Tunnel (auto-downloads cloudflared on first use)...");
          const res = await safeFetchJson(`${SLSK_API}${ep}`, { method: "POST" });
          const r = res.data || {};
          Spicetify.showNotification?.(r.url ? `Public room live: ${r.url}` : (r.error || (res.ok ? "Tunnel stopped" : "Helper daemon offline")), !r.ok);
          await fetchState(false);
          await losslessMgr.fetchSlsk();
          renderPanel();
        } finally {
          bTun.disabled = false;
        }
      };
      tRow.appendChild(bTun); cNet.appendChild(tRow);
      if (tun.url) {
        const tu = document.createElement("div"); tu.className = "ts-url"; tu.textContent = `Public Tunnel: ${tun.url}  (click to copy)`;
        tu.onclick = () => { navigator.clipboard?.writeText?.(tun.url); Spicetify.showNotification?.("Copied public room URL!"); };
        cNet.appendChild(tu);
      } else if ((c.webJamEnabled || c.lanStreamEnabled) && state.webJam.urls.length) {
        const u = state.webJam.urls[0];
        const ub = document.createElement("div"); ub.className = "ts-url"; ub.textContent = `LAN: ${u}  (click to copy)`;
        ub.onclick = () => { navigator.clipboard?.writeText?.(u); Spicetify.showNotification?.("Copied LAN URL"); };
        cNet.appendChild(ub);
      }
      if (c.webJamEnabled) {
        const chatBox = document.createElement("div"); chatBox.className = "ts-preview"; chatBox.id = "ts-jam-chat-box";
        chatBox.innerHTML = jamChatMessages.length
          ? jamChatMessages.slice(-6).map((m) => `<div style="font-size:10.5px"><b style="color:#86efac">${escHtml(m.user || "Guest")}:</b> ${escHtml(m.text || "")}</div>`).join("")
          : `<div class="ts-hint">Room Chat active — share the LAN or Cloudflare Tunnel URL so friends can chat & control queue.</div>`;
        const chatRow = document.createElement("div"); chatRow.className = "ts-row";
        const chatInp = document.createElement("input"); chatInp.className = "ts-sel-input"; chatInp.placeholder = "Reply in Jam Room chat..."; chatInp.value = jamChatDraft;
        chatInp.oninput = () => { jamChatDraft = chatInp.value; };
        const sendChat = async () => {
          const txt = jamChatDraft.trim(); if (!txt) return;
          jamChatDraft = "";
          await safeFetchJson(`${API}/api/jam/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ user: "Host", text: txt }) });
          await refreshJamChat(); renderPanel();
        };
        chatInp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); sendChat(); } });
        const bSend = document.createElement("button"); bSend.className = "ts-btn ts-btn-pri"; bSend.textContent = "Send"; bSend.onclick = sendChat;
        const bRefC = document.createElement("button"); bRefC.className = "ts-btn"; bRefC.textContent = "Sync"; bRefC.onclick = () => refreshJamChat().then(() => renderPanel());
        chatRow.append(chatInp, bSend, bRefC);
        cNet.append(chatBox, chatRow);
      }
      const obsBox = document.createElement("div"); obsBox.className = "ts-url"; obsBox.textContent = `OBS Browser Source: ${API}/obs  (click to copy)`;
      obsBox.onclick = () => { navigator.clipboard?.writeText?.(`${API}/obs`); Spicetify.showNotification?.("OBS URL copied"); };
      cNet.appendChild(obsBox);
      body.appendChild(cNet);

      const cMnt = document.createElement("div"); cMnt.className = "ts-card";
      cMnt.append(
        makeOptRow("Auto RAM Trimmer & EcoQoS on Minimize", sys.lastTrimFreedMb > 0 ? `Last freed: -${Number(sys.lastTrimFreedMb).toFixed(0)} MB` : "Trims Spotify renderer/GPU RAM & enables Win11 EcoQoS when minimized", c.ramTrimmerEnabled, (v) => pushConfig({ ramTrimmerEnabled: v })),
        makeOptRow("Spotify Performance Mode (Low RAM / GPU)", "Disables glass blur & live background video/WebGL", local.perfMode, (v) => { local.perfMode = v; saveLocalPrefs(); applyUiTweaks(); coverEngine.syncVisuals(); visualizer.sync(); renderPanel(); }),
        makeOptRow("Clean Links (?si=) + Telemetry Blocker", "", local.cleanLinks, (v) => { local.cleanLinks = v; local.telemetryBlock = v; saveLocalPrefs(); renderPanel(); }),
        makeOptRow("SponsorBlock (Podcasts)", `${local.sponsorSkips || 0} skipped`, local.sponsorBlock, (v) => { local.sponsorBlock = v; saveLocalPrefs(); renderPanel(); })
      );
      const mActs = document.createElement("div"); mActs.className = "ts-wrap";
      const addM = (lbl, cls, fn) => { const b = document.createElement("button"); b.className = "ts-btn " + cls; b.textContent = lbl; b.onclick = fn; mActs.appendChild(b); };
      addM("Audio Pipeline Inspector", "ts-btn-pri", async () => {
        const res = await safeFetchJson(`${API}/api/pipeline`);
        if (res.ok && res.data) { state.pipeline = res.data; renderPanel(); }
        else Spicetify.showNotification?.("Native engine offline", true);
      });
      addM("Check Updates", "", async () => {
        const res = await safeFetchJson(`${SLSK_API}/system/check-update`);
        const r = res.data || {};
        updateAvailable = Boolean(res.ok && r.ok && r.updateAvailable);
        updateStatus = res.ok && r.ok
          ? (r.updateAvailable ? `Update v${r.latestVersion} available!` : `Up to date (v${r.currentVersion})`)
          : (r.error || "Update check failed (helper offline)");
        renderPanel();
      });
      if (updateAvailable) {
        addM("Install Update Now", "ts-btn-pri", async () => {
          Spicetify.showNotification?.("Starting Taurus Suite 1-click updater...");
          const res = await safeFetchJson(`${SLSK_API}/system/apply-update`, { method: "POST" });
          Spicetify.showNotification?.(res.ok && res.data?.ok ? "Updater launched!" : (res.data?.error || "Update failed"), !(res.ok && res.data?.ok));
        });
      }
      addM("1-Click Repair", "", async () => {
        const res = await safeFetchJson(`${SLSK_API}/system/repair`, { method: "POST" });
        await safeFetchJson(`${API}/api/safemode`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: false }) });
        Spicetify.showNotification?.(res.ok && res.data ? `Repair: ${(res.data.actions || []).join(" · ")}` : "Repair finished (safe mode cleared)");
        fetchState(true);
      });
      addM("Full Account Backup", "", () => librarySocial.exportFullAccountSnapshot());
      addM("Trim RAM", "", async () => {
        const res = await safeFetchJson(`${API}/api/system/trim-ram`, { method: "POST" });
        if (res.ok && res.data) { Spicetify.showNotification?.(`RAM trimmed: -${Number(res.data.freedMb || 0).toFixed(0)} MB`); fetchState(true); }
        else Spicetify.showNotification?.("Native engine offline", true);
      });
      addM("Clean Cache", "", async () => {
        const res = await safeFetchJson(`${API}/api/system/clean-cache`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ maxMb: 512 }) });
        if (res.ok && res.data) { Spicetify.showNotification?.(`Cache freed: ${Number(res.data.freedMb || 0).toFixed(0)} MB`); fetchState(true); }
        else Spicetify.showNotification?.("Native engine offline", true);
      });
      addM("Export Config", "", exportAllConfigJson);
      addM("Import Config", "", importAllConfigJson);
      cMnt.appendChild(mActs);
      if (updateStatus) { const us = document.createElement("div"); us.className = "ts-hint"; us.style.color = "#86efac"; us.textContent = updateStatus; cMnt.appendChild(us); }
      if (state.pipeline && Array.isArray(state.pipeline.stages)) {
        const pBox = document.createElement("div"); pBox.className = "ts-preview";
        pBox.innerHTML = `<div style="font-size:11px;font-weight:750;margin-bottom:4px">Live Signal Chain (${state.pipeline.sampleRate} Hz · ${state.pipeline.processUs} µs · DR ${Number(state.pipeline.dynamicRangeDb || 0).toFixed(1)} dB)</div>` +
          state.pipeline.stages.map((st) => `<div style="font-size:10.5px;display:flex;justify-content:space-between;color:${st.active ? "#86efac" : "rgba(255,255,255,0.42)"}"><span>${st.active ? "●" : "○"} ${escHtml(st.name)}</span><span>${escHtml(st.detail)}</span></div>`).join("");
        cMnt.appendChild(pBox);
      }
      body.appendChild(cMnt);
    }

    panelEl.appendChild(body);
    const foot = document.createElement("div"); foot.className = "ts-foot";
    foot.innerHTML = `<span>Taurus Suite v${TAURUS_VER} · Ctrl+K Palette · Ctrl+Shift+C Cover Flow</span><span id="ts-live-blks">${t.callbackCount ? t.callbackCount + " blks" : (state.connected ? "idle" : "standalone")}</span>`;
    panelEl.appendChild(foot);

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
    syncBackgroundPolling();
    if (isOpen) {
      renderPanel(false);
      fetchState(false);
      if (activeTab === "lossless" || activeTab === "system") {
        Promise.all([losslessMgr.refreshFiles(), losslessMgr.fetchSlsk(), librarySocial.refreshAudioDevices(), refreshJamChat()]).then(() => safeRenderPanel());
      }
      if (activeTab === "lyrics") lyricsEngine.loadForTrack(getCurrentTrack());
    }
  }

  // =========================================================================
  // MOUNT & GLOBAL SPOTIFY EVENT HOOKS (Power-Aware & Shortcut-Complete)
  // =========================================================================
  function mount() {
    if (!window.Spicetify || !Spicetify.Playbar || !Spicetify.Playbar.Button || !Spicetify.Player || !Spicetify.Player.addEventListener || !Spicetify.Platform) {
      setTimeout(mount, 300);
      return;
    }
    injectStyles();
    applyUiTweaks();
    installCleanLinks();
    installTelemetryBlocker();
    installWheelFineControl();
    try { visualizer.sync(); } catch {}
    try { webglBackdrop.sync(); } catch {}
    try { djTools.ensureAutoMixLoop(); } catch {}
    try { losslessMgr.ensureWatcher(); } catch {}
    try { syncBackgroundPolling(); } catch {}

    const clearDrag = () => { dragging = false; };
    window.addEventListener("pointerup", clearDrag);
    window.addEventListener("pointercancel", clearDrag);
    window.addEventListener("blur", clearDrag);

    document.addEventListener("visibilitychange", () => {
      coverEngine.syncPlaybackMediaState();
      visualizer.sync();
      webglBackdrop.sync();
      syncBackgroundPolling();
    });

    document.addEventListener("keydown", (e) => {
      const ae = document.activeElement;
      const inEditable = Boolean(ae && (/^(INPUT|TEXTAREA|SELECT)$/i.test(ae.tagName) || ae.isContentEditable));
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault(); studioPro.commandPalette.open(); return;
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === "c" && !inEditable) {
        e.preventDefault(); librarySocial.coverFlow.open(); return;
      }
      if (e.key === "Escape") {
        lyricsEngine.closeWordPopup();
        if (studioPro.isModalOpen()) studioPro.closeModal();
        else if (studioPro.commandPalette.isOpen()) studioPro.commandPalette.close();
        else if (librarySocial.coverFlow.isOpen()) librarySocial.coverFlow.close();
        else if (fullscreenView.isOpen()) fullscreenView.setOpen(false);
        else if (isOpen) setOpen(false);
        return;
      }
      if (inEditable) return;
      if (e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && !e.repeat && e.key.toLowerCase() === "f") {
        fullscreenView.setOpen(!fullscreenView.isOpen());
      } else if (e.altKey && !e.ctrlKey && !e.metaKey && /^Digit[1-4]$/.test(e.code)) {
        e.preventDefault(); djTools.triggerHotCue(Number(e.code.slice(5)) - 1, e.shiftKey);
      }
    });

    playbarBtn = new Spicetify.Playbar.Button(`Taurus Audio Suite v${TAURUS_VER}`, ICON_SVG, () => setOpen(!isOpen), false, false);
    if (playbarBtn.element) {
      playbarBtn.element.addEventListener("click", (e) => e.stopPropagation());
      playbarBtn.element.addEventListener("pointerdown", (e) => e.stopPropagation());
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
      const ctxUri = Spicetify.Player.data?.context?.uri || "";
      djTools.onContextChange(ctxUri);
      librarySocial.onContextChange(ctxUri);
      playStats.onSongChange();
      studioPro.applyPerTrackDspIfMatched(tr);
      coverEngine.loadMotionForTrack(tr);
      if (local.lyricsEnabled || local.lyricsRomanize || local.lyricsTranslate || state.config.webJamEnabled || fullscreenView.isOpen() || floatingPipBar.isOpen() || librarySocial.isTheaterOpen() || (isOpen && activeTab === "lyrics")) {
        lyricsEngine.loadForTrack(tr);
      }
      if (tr?.cover) coverEngine.extractColorAndPushRgb(tr.cover);
      applyDomTitleCleaner();
      fullscreenView.refresh();
      floatingPipBar.refresh();
      webJamBridge.pushTrackState(true);
    };

    const handlePlayPause = () => {
      coverEngine.syncPlaybackMediaState();
      visualizer.sync();
      webglBackdrop.sync();
      djTools.ensureAutoMixLoop();
      losslessMgr.onPlayPause();
      playStats.onPlayPause();
      fullscreenView.refresh();
      floatingPipBar.refresh();
      webJamBridge.pushTrackState(true);
    };

    if (Spicetify.Player?.addEventListener) {
      Spicetify.Player.addEventListener("songchange", handleTrackChange);
      Spicetify.Player.addEventListener("onplaypause", handlePlayPause);
      Spicetify.Player.addEventListener("onprogress", (ev) => {
        const pos = typeof ev?.data === "number" ? ev.data : playerGetProgress();
        sponsorBlock.onProgress(pos);
        losslessMgr.onProgress(pos);
        djTools.onProgress(pos);
        playStats.onProgress();
        if (local.lyricsEnabled || local.lyricsRomanize || local.lyricsTranslate || state.config.webJamEnabled || fullscreenView.isOpen() || floatingPipBar.isOpen() || librarySocial.isTheaterOpen() || (isOpen && activeTab === "lyrics")) {
          lyricsEngine.onProgress(pos);
        }
      });
    }

    fetchState(false).then(() => {
      ambientEngine.sync();
      losslessMgr.refreshFiles();
      librarySocial.refreshAudioDevices();
      coverEngine.refreshCustomArtIndex();
      losslessMgr.fetchSlsk().then(() => coverEngine.syncRgbConfig());
      handleTrackChange();
    });
    setTimeout(() => fetchState(false), 2200);
  }

  mount();
