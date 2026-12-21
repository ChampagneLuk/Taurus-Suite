// Unit tests for Taurus Suite v4.1 bundled JavaScript algorithms & security/regression checks.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const bundlePath = path.join(ROOT, "dist", "taurus-suite.js");
const src = fs.readFileSync(bundlePath, "utf8");

// 1. Regression check: ZERO window.prompt() calls (root cause of AutoEQ copy-paste bug in CEF)
assert.equal(src.includes("window.prompt("), false, "Bundle must not contain window.prompt() calls");

// 2. Regression check: panel CSS re-enables user-select:text on inputs/textareas
assert.ok(src.includes("user-select:text !important"), "Bundle must enable user-select:text on editable fields");

// 3. Regression check: Apple Light input rule excludes Taurus panel & modal
assert.ok(src.includes("input:not(#${PANEL_ID} input):not(.ts-modal input)"), "Apple Light must not restyle Taurus panel inputs");

// 4. Regression check: global dragging safety reset on pointerup/blur
assert.ok(src.includes('window.addEventListener("pointerup", clearDrag)'), "Global dragging reset missing");

// 5. Regression check: no wildcard unsafe window.open without noopener
for (const m of src.matchAll(/window\.open\([^)]*\)/g)) {
  const call = m[0];
  if (call.includes("https://")) {
    assert.ok(call.includes("noopener"), `External window.open missing noopener: ${call}`);
  }
}

// 6. Execute key pure functions directly from the source modules inside an isolated VM sandbox
const coreSrc = fs.readFileSync(path.join(ROOT, "spicetify", "src", "01_core.js"), "utf8");
const pbSrc = fs.readFileSync(path.join(ROOT, "spicetify", "src", "02_playback_lib.js"), "utf8");
const lySrc = fs.readFileSync(path.join(ROOT, "spicetify", "src", "03_lyrics_visuals.js"), "utf8");
const proSrc = fs.readFileSync(path.join(ROOT, "spicetify", "src", "05_studio_pro.js"), "utf8");

const sandbox = {
  window: { addEventListener: () => {} },
  document: {
    activeElement: null,
    head: { appendChild: () => {} },
    body: { appendChild: () => {}, prepend: () => {}, contains: () => false },
    createElement: () => ({ style: {}, addEventListener: () => {}, canPlayType: () => "", querySelector: () => null, querySelectorAll: () => [] }),
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
  },
  navigator: {},
  localStorage: { getItem: () => null, setItem: () => {} },
  fetch: async () => ({ ok: false }),
  performance: { now: () => 0 },
  setTimeout, clearTimeout, setInterval, clearInterval,
  URL, URLSearchParams, Map, Set, Float32Array, Math, Date, Number, String, Array, Object, JSON, RegExp, Error, Promise,
  Spicetify: { showNotification: () => {} },
  console,
};

const harness = `
${coreSrc}
${pbSrc}
${lySrc}
${proSrc}
globalThis.__exports = {
  escHtml, cleanSpotifyUrl, stripUnsafeKeys,
  findLocalMatch: losslessMgr.findLocalMatch,
  normalizeTrackUri: webJamBridge.normalizeTrackUri,
  parseLrc: lyricsEngine.parseLrc,
  offlineRomanize: (s) => lyricsEngine.parseLrc("[00:01.00] " + s)[0]?.rom || "",
  parseAutoEqOrRew: studioPro.parseAutoEqOrRew,
  parseAutoEqIndexMarkdown: studioPro.parseAutoEqIndexMarkdown,
  detectLiveChord: studioPro.detectLiveChord,
  binomP: studioPro.abx.binomP,
  setLosslessFiles: (arr) => { state.losslessFiles = arr; },
};
`;

const ctx = vm.createContext(sandbox);
vm.runInContext(harness, ctx);
const ex = ctx.__exports;

// 6a. escHtml escapes single quotes & HTML metacharacters
assert.equal(ex.escHtml(`<a href="'x'">&`), "&lt;a href=&quot;&#39;x&#39;&quot;&gt;&amp;");

// 6b. cleanSpotifyUrl strips ?si= and preserves path, and leaves non-URLs intact
assert.equal(
  ex.cleanSpotifyUrl("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=abc123&utm_source=copy"),
  "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT"
);
assert.equal(ex.cleanSpotifyUrl("spotify:track:4cOdK2wGLETKBW3PvgPWqT"), "spotify:track:4cOdK2wGLETKBW3PvgPWqT");

// 6c. normalizeTrackUri enforces strict 22-char base62 ID
assert.equal(ex.normalizeTrackUri("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=1"), "spotify:track:4cOdK2wGLETKBW3PvgPWqT");
assert.equal(ex.normalizeTrackUri("spotify:track:bad"), null);

// 6d. AutoEQ GraphicEQ parser (with BOM, Unicode minus \u2212, and 0 Hz NaN-guard!)
const gRes = ex.parseAutoEqOrRew("\uFEFFGraphicEQ: 0 -5.0; 25 \u22123.5; 1000 2.0; 16000 \u22121.5");
assert.equal(gRes.mode, "graphic");
assert.equal(gRes.eqGains.length, 15);
assert.ok(gRes.eqGains.every((v) => Number.isFinite(v)), "GraphicEQ produced NaN!");
assert.equal(gRes.eqGains[0], -3.5);
assert.equal(gRes.eqGains[8], 2.0);
assert.equal(gRes.eqGains[14], -1.5);

// 6e. AutoEQ ParametricEQ.txt + REW parser (Unicode minus, LS/PK/HS/LSC slope tokens, >10 filter top-|gain| selection)
const pRes = ex.parseAutoEqOrRew(`
Preamp: -4.2 dB
Filter 1: ON LSC 12dB Fc 105 Hz Gain 3.5 dB Q 0.71
Filter 2: ON PK Fc 210 Hz Gain \u22122.4 dB Q 1.40
Filter 3: ON HSC Fc 10000 Hz Gain 1.8 dB Q 0.71
Filter 4: OFF PK Fc 500 Hz Gain 5.0 dB Q 2.0
`);
assert.equal(pRes.mode, "peq");
assert.equal(pRes.peqPreampDb, -4.2);
assert.equal(pRes.peqBands[0].type, 1);
assert.equal(pRes.peqBands[1].gainDb, -2.4);
assert.equal(pRes.peqBands[2].type, 2);
assert.equal(pRes.peqBands[3].enabled, false);

const manyRew = Array.from({ length: 12 }, (_, i) =>
  `Filter ${i + 1}: ON PK Fc ${50 + i * 200} Hz Gain ${(i === 11 ? 9.5 : 0.2 * (i + 1)).toFixed(1)} dB Q 1.4`
).join("\n");
const manyRes = ex.parseAutoEqOrRew(manyRew);
assert.equal(manyRes.peqBands.length, 10);
assert.ok(manyRes.peqBands.some((b) => Math.abs(b.gainDb - 9.5) < 0.01), "Top |gain| filter beyond index 10 must be preserved");

// 6f. Unicode findLocalMatch (Japanese & Cyrillic titles must NOT collapse to empty strings!)
ex.setLosslessFiles([
  { name: "YOASOBI - アイドル.flac", durationSec: 213 },
  { name: "Кино - Группа крови.flac", durationSec: 285 },
]);
assert.equal(ex.findLocalMatch({ rawTitle: "アイドル", artist: "YOASOBI", durationSec: 213 }), "YOASOBI - アイドル.flac");
assert.equal(ex.findLocalMatch({ rawTitle: "Группа крови", artist: "Кино", durationSec: 285 }), "Кино - Группа крови.flac");

// 6g. ELRC word-by-word & multi-timestamp LRC parser
const lrc = ex.parseLrc("[00:12.50] <00:12.50>Hello <00:13.20>world");
assert.equal(lrc.length, 1);
assert.equal(lrc[0].words.length, 2);
assert.equal(lrc[0].words[1].text, "world");
assert.equal(Math.round(lrc[0].words[1].ms), 13200);
const multiLrc = ex.parseLrc("[01:20.00][00:10.50] Repeated chorus");
assert.equal(multiLrc.length, 2);
assert.equal(Math.round(multiLrc[0].ms), 10500);
assert.equal(Math.round(multiLrc[1].ms), 80000);
assert.equal(multiLrc[0].text, "Repeated chorus");

// 6h. J3 Live Chord detector (A minor triad = A(9), C(0), E(4))
const chromaAm = [0.95, 0, 0, 0, 0.9, 0, 0, 0, 0, 1.0, 0, 0];
assert.ok(ex.detectLiveChord(chromaAm).startsWith("Am"), `Expected Am, got ${ex.detectLiveChord(chromaAm)}`);

// 6i. C6 Exact Binomial ABX p-value (10/10 hits -> 1/1024 = 0.0009765625)
assert.ok(Math.abs(ex.binomP(10, 10) - 1 / 1024) < 1e-6);
assert.equal(ex.binomP(0, 10), 1.0);

// 6j. Prototype-pollution sanitizer
const dirty = JSON.parse('{"__proto__":{"polluted":true},"ok":1}');
const clean = ex.stripUnsafeKeys(dirty);
assert.equal(Object.prototype.hasOwnProperty.call(clean, "__proto__"), false);
assert.equal(clean.ok, 1);

// 6k. AutoEQ live INDEX.md balanced-paren parser + path traversal guard (incl. trailing "(GRAS)" in source)
const idxEntries = ex.parseAutoEqIndexMarkdown(
  "- [Sennheiser HD 650](./oratory1990/over-ear/Sennheiser%20HD%20650) by oratory1990 on GRAS\n" +
  "- [1MORE Aero (ANC Off)](./HypetheSonics/GRAS%20RA0045%20in-ear/1MORE%20Aero%20(ANC%20Off)) by HypetheSonics (GRAS)\n" +
  "- [Evil](../secret/file) by bad\n" +
  "- [HyperX Cloud II](./rtings/over-ear/HyperX%20Cloud%20II) by rtings"
);
assert.equal(idxEntries.length, 3);
assert.equal(idxEntries[0].name, "Sennheiser HD 650");
assert.equal(idxEntries[1].relPath, "HypetheSonics/GRAS%20RA0045%20in-ear/1MORE%20Aero%20(ANC%20Off)");
assert.equal(idxEntries[1].source, "HypetheSonics (GRAS)");
assert.equal(idxEntries[2].relPath, "rtings/over-ear/HyperX%20Cloud%20II");

// 6l. Regression check: no internal catalog code prefixes in visible UI strings
for (const forbidden of ["E5 Card", "G3 Theme Studio", "F5 Discord", "C6 Blind ABX", "O3 Audio Pipeline", "H2 Share Outside"]) {
  assert.equal(src.includes(forbidden), false, `Catalog prefix leaked into UI: ${forbidden}`);
}

// 7. Full bundled UI render & cross-module export smoke test across all 8 tabs (connected + standalone)
{
  const noop = () => {};
  function fakeEl(tag) {
    return {
      tagName: (tag || "DIV").toUpperCase(),
      style: {},
      classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
      appendChild: noop, append: noop, prepend: noop, remove: noop,
      setAttribute: noop, addEventListener: noop, removeEventListener: noop,
      querySelector: () => null, querySelectorAll: () => [],
      getBoundingClientRect: () => ({ width: 200, height: 60, left: 0, top: 0 }),
      getContext: () => null, canPlayType: () => "",
      dataset: {}, innerHTML: "", textContent: "", value: "", children: [],
      scrollTop: 0, isConnected: true, focus: noop, select: noop,
    };
  }
  const probeIdx = src.lastIndexOf("mount();");
  assert.ok(probeIdx > 0, "Bundle missing mount() entrypoint");
  const instrumented = src.slice(0, probeIdx) + `
    globalThis.__smoke = {
      exports: { losslessMgr, djTools, playStats, ambientEngine, sponsorBlock, coverEngine, lyricsEngine, visualizer, fullscreenView, floatingPipBar, webglBackdrop, webJamBridge, studioPro, librarySocial },
      local,
      state,
      applyUiTweaks,
      renderAllTabs(connected) {
        state.connected = connected;
        state.telemetry = connected ? { sampleRate: 48000, channels: 2, bitsPerSample: 32, callbackCount: 12, lastProcessUs: 90, hookInstalled: true, exclusiveActive: false } : {};
        state.system = { audioDeviceName: "Test DAC", audioDeviceId: "dev1", safeModeActive: false, duckingActive: false, lastTrimFreedMb: 0, cacheSizeMb: 0 };
        state.presets = [{ index: 0, name: "Ambient", mix: 12, decay: 0.4 }];
        state.irFiles = ["Studio.wav"];
        state.audioDevices = [{ id: "dev1", name: "Test DAC", isDefault: true }];
        state.lossless = { active: false, state: "idle" };
        state.losslessFiles = [{ name: "Track.flac", bitDepth: 16, sampleRate: 44100, sizeBytes: 24000000, deletable: true }];
        state.extraLosslessDirs = [];
        state.slsk = { available: connected, configured: false, queue: {}, job: {}, scrobble: {}, tunnel: {} };
        state.webJam = { running: connected, streamClients: 0, onlineGuests: 0, urls: ["http://127.0.0.1:49732"] };
        buildPanel();
        for (const t of ["reverb", "spatial", "lossless", "ambient", "dj", "lyrics", "stats", "system"]) {
          activeTab = t;
          renderPanel(false);
        }
      },
    };
  ` + src.slice(probeIdx);

  const uiStyleSink = fakeEl("style");
  const htmlClasses = new Set();
  const fakeHtml = fakeEl("html");
  fakeHtml.classList = {
    add: (c) => htmlClasses.add(c),
    remove: (c) => htmlClasses.delete(c),
    toggle: (c, force) => { if (force === undefined) { if (htmlClasses.has(c)) htmlClasses.delete(c); else htmlClasses.add(c); } else if (force) htmlClasses.add(c); else htmlClasses.delete(c); },
    contains: (c) => htmlClasses.has(c),
  };
  const uiSandbox = {
    console, Math, Date, JSON, Object, Array, String, Number, Boolean, RegExp, Map, Set, Promise, Error,
    Float32Array, URL, URLSearchParams, encodeURIComponent, decodeURIComponent, parseInt, parseFloat, isFinite, isNaN,
    setTimeout: () => 1, clearTimeout: noop, setInterval: () => 1, clearInterval: noop,
    requestAnimationFrame: () => 1, cancelAnimationFrame: noop,
    addEventListener: noop, removeEventListener: noop, dispatchEvent: noop,
    MutationObserver: class { observe() {} disconnect() {} },
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    AbortController,
    getComputedStyle: () => ({ getPropertyValue: () => "#1ed760" }),
    Image: class { set src(_) {} },
    AudioContext: null, webkitAudioContext: null,
    performance: { now: () => 0 },
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve("") }),
    localStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    navigator: { clipboard: { writeText: () => Promise.resolve(), readText: () => Promise.resolve("") }, mediaDevices: {} },
    document: {
      head: fakeEl("head"), body: fakeEl("body"), documentElement: fakeHtml,
      createElement: (t) => fakeEl(t),
      getElementById: (id) => (id === "taurus-ui-tweaks-style" ? uiStyleSink : null),
      querySelector: () => null, querySelectorAll: () => [],
      addEventListener: noop, removeEventListener: noop, activeElement: null,
    },
    Spicetify: {
      Playbar: { Button: function() { this.element = fakeEl("button"); } },
      Player: {
        data: { item: { uri: "spotify:track:4cOdK2wGLETKBW3PvgPWqT", name: "Song", artists: [{ name: "Artist" }], album: { name: "Album", images: [{ url: "https://i.scdn.co/image/test" }] }, duration: { milliseconds: 200000 } } },
        addEventListener: noop, getProgress: () => 12000, getDuration: () => 200000, isPlaying: () => true,
      },
      showNotification: noop, Platform: {}, CosmosAsync: { get: () => Promise.resolve({}), post: () => Promise.resolve({}) }, Queue: {},
    },
  };
  uiSandbox.window = uiSandbox;
  uiSandbox.globalThis = uiSandbox;
  vm.runInNewContext(instrumented, uiSandbox);

  for (const [modName, obj] of Object.entries(uiSandbox.__smoke.exports)) {
    const re = new RegExp(`\\b${modName}\\.([a-zA-Z0-9_]+)`, "g");
    for (const m of src.matchAll(re)) {
      assert.ok(m[1] in obj, `Missing runtime export: ${modName}.${m[1]}`);
    }
  }
  uiSandbox.__smoke.renderAllTabs(false);
  uiSandbox.__smoke.renderAllTabs(true);

  // 8. Harmonic Queue Sort non-repeating progression & deduplication checks
  const { librarySocial: ls, djTools: dj } = uiSandbox.__smoke.exports;
  const samplePool = [
    { uri: "spotify:track:1", af: { bpm: 120, num: 8, mode: "A", energy: 0.6 } },
    { uri: "spotify:track:2", af: { bpm: 122, num: 9, mode: "A", energy: 0.65 } },
    { uri: "spotify:track:3", af: { bpm: 124, num: 9, mode: "B", energy: 0.7 } },
    { uri: "spotify:track:4", af: { bpm: 118, num: 7, mode: "A", energy: 0.55 } },
    { uri: "spotify:track:5", af: { bpm: 126, num: 10, mode: "A", energy: 0.75 } },
    { uri: "spotify:track:6", af: { bpm: 121, num: 8, mode: "B", energy: 0.62 } },
    { uri: "spotify:track:2", af: { bpm: 122, num: 9, mode: "A", energy: 0.65 } }, // duplicate
  ];
  let seed = 42;
  const seededRng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const run1 = ls.buildHarmonicOrder(samplePool, { anchorAf: { bpm: 120, num: 8, mode: "A", energy: 0.6 }, rng: seededRng });
  assert.equal(run1.length, 6, "buildHarmonicOrder must deduplicate tracks");
  const sig1 = run1.map((x) => x.uri).join("|");
  const edges1 = new Set();
  for (let i = 0; i < run1.length - 1; i++) edges1.add(`${run1[i].uri}>${run1[i + 1].uri}`);
  const run2 = ls.buildHarmonicOrder(samplePool, {
    anchorAf: { bpm: 120, num: 8, mode: "A", energy: 0.6 },
    lastOrderSig: sig1,
    lastFirstUri: run1[0].uri,
    lastTransitions: edges1,
    rng: seededRng,
  });
  assert.equal(run2.length, 6);
  assert.notEqual(run2.map((x) => x.uri).join("|"), sig1, "Consecutive Harmonic Queue Sort runs must not repeat identical order");

  // 9. UI Themes master toggle + Harmonic/True Shuffle defaults & mutual exclusion
  assert.equal(uiSandbox.__smoke.local.uiThemesEnabled, true);
  assert.equal(uiSandbox.__smoke.local.harmonicQueueSortEnabled, false);
  assert.equal(uiSandbox.__smoke.local.trueShuffleEnabled, false);
  uiSandbox.__smoke.local.themePreset = "appleLight";
  uiSandbox.__smoke.local.uiThemesEnabled = false;
  uiSandbox.__smoke.applyUiTweaks();
  assert.equal(htmlClasses.has("taurus-themes-off"), true, "Disabling UI Themes must set html.taurus-themes-off");
  assert.ok(uiStyleSink.textContent.includes("--spice-main: #121212"), "Disabling UI Themes must restore stock Spotify palette");
  assert.equal(uiStyleSink.textContent.includes("#f5f5f7"), false, "Disabling UI Themes must omit Apple Light theme CSS");
  uiSandbox.__smoke.renderAllTabs(true);

  uiSandbox.__smoke.local.uiThemesEnabled = true;
  uiSandbox.__smoke.applyUiTweaks();
  assert.equal(htmlClasses.has("taurus-themes-off"), false, "Re-enabling UI Themes must remove html.taurus-themes-off");
  assert.ok(uiStyleSink.textContent.includes("#f5f5f7"), "Re-enabling UI Themes must restore selected preset CSS");

  await ls.setHarmonicQueueSortEnabled(true);
  assert.equal(uiSandbox.__smoke.local.harmonicQueueSortEnabled, true);
  assert.equal(uiSandbox.__smoke.local.trueShuffleEnabled, false);
  await dj.setTrueShuffleEnabled(true);
  assert.equal(uiSandbox.__smoke.local.trueShuffleEnabled, true);
  assert.equal(uiSandbox.__smoke.local.harmonicQueueSortEnabled, false);
  await dj.setTrueShuffleEnabled(false);
  assert.equal(uiSandbox.__smoke.local.trueShuffleEnabled, false);

  // 10. Regression check: Spicetify.Player throwing before origin._state boots must never crash mount() or helpers
  const throwingSandbox = {
    ...uiSandbox,
    Spicetify: {
      ...uiSandbox.Spicetify,
      Playbar: { Button: function(label) { throwingSandbox.__mountedBtn = label; this.element = fakeEl("button"); } },
      Player: {
        data: {},
        addEventListener: noop,
        isPlaying: () => { throw new TypeError("Cannot read properties of undefined (reading '_state')"); },
        getProgress: () => { throw new TypeError("Cannot read properties of undefined (reading '_state')"); },
        getDuration: () => { throw new TypeError("Cannot read properties of undefined (reading '_state')"); },
        getVolume: () => { throw new TypeError("Cannot read properties of undefined (reading '_volume')"); },
      },
    },
  };
  throwingSandbox.window = throwingSandbox;
  throwingSandbox.globalThis = throwingSandbox;
  vm.runInNewContext(src, throwingSandbox);
  assert.ok(String(throwingSandbox.__mountedBtn || "").includes("Taurus Audio Suite"), "Playbar button must still mount when Player.origin._state is not ready yet");
}

console.log("ALL TAURUS SUITE v4.1 FRONTEND JS UNIT & REGRESSION TESTS PASSED");
