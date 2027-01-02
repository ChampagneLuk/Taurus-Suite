// Unit & QuickJS-sandbox compatibility tests for mystify/taurus-audio.js (ZERO document/window/DOM access!)
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const extPath = path.join(ROOT, "mystify", "taurus-audio.js");
const src = fs.readFileSync(extPath, "utf8");

// 1. Must NOT touch browser DOM or localhost fetch (forbidden in Mystify QuickJS sandbox)
assert.equal(/\bdocument\./.test(src), false, "Mystify extension must not access browser document");
assert.equal(/\bwindow\./.test(src), false, "Mystify extension must not access browser window");
assert.equal(/\bfetch\s*\(/.test(src), false, "Mystify extension must not call fetch() directly to localhost");
assert.ok(src.includes("// @name Taurus Audio Engine"), "Missing @name header");
assert.ok(src.includes("// @permission library"), "Missing @permission header");

// 2. Execute inside a strict Mystify-like QuickJS mock (NO document, NO window, NO fetch!)
const store = new Map();
const settingsVals = {};
let definedFields = [];
const changeCbs = [];
const actionCbs = [];
const playerEvs = {};
const buttons = [];
const shortcuts = {};
const notifications = [];
let lastBadge = null;
let lastModal = null;
let queuedUris = [];

const MystifyMock = {
  LocalStorage: {
    get: (k) => (store.has(k) ? store.get(k) : null),
    set: (k, v) => { store.set(k, String(v)); },
    remove: (k) => { store.delete(k); },
    clear: () => { store.clear(); },
  },
  settings: {
    define(fields) {
      definedFields = fields;
      for (const f of fields) {
        if (f.type !== "section" && f.type !== "button" && f.type !== "info") {
          settingsVals[f.id] = f.default;
        }
      }
      return { ...settingsVals };
    },
    get: (id) => settingsVals[id],
    getAll: () => ({ ...settingsVals }),
    set(id, val) {
      settingsVals[id] = val;
      for (const fn of changeCbs) fn(id, val, { ...settingsVals });
    },
    setInfo: () => {},
    onChange: (fn) => { changeCbs.push(fn); },
    onAction: (fn) => { actionCbs.push(fn); },
  },
  Player: {
    data: {
      item: {
        uri: "spotify:track:4cOdK2wGLETKBW3PvgPWqT",
        name: "BRAZZIER",
        artists: [{ name: "Future" }],
        album: { name: "MIXTAPE PLUTO", images: [{ url: "https://i.scdn.co/image/test" }] },
        duration: 188500,
      },
      context: { uri: "spotify:playlist:123" },
      nextItems: [
        { uri: "spotify:track:1111111111111111111111", name: "Next Song One", artists: [{ name: "Artist One" }], duration: 201000 },
        { uri: "spotify:track:2222222222222222222222", name: "Next Song Two", artists: [{ name: "Artist Two" }], duration: 195000 },
        { uri: "spotify:track:3333333333333333333333", name: "Next Song Three", artists: [{ name: "Artist Three" }], duration: 210000 },
      ],
    },
    isPlaying: () => true,
    getProgress: () => 25000,
    getDuration: () => 188500,
    getVolume: () => 0.8,
    setVolume: () => {},
    seek: (ms) => { MystifyMock.__lastSeek = ms; },
    next: () => { MystifyMock.__nextCount = (MystifyMock.__nextCount || 0) + 1; },
    pause: () => { MystifyMock.__paused = true; },
    formatTime: (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`,
    addEventListener: (ev, fn) => { (playerEvs[ev] ||= []).push(fn); },
  },
  player: {
    setStatusBadge: (text, color) => { lastBadge = { text, color }; },
  },
  Playbar: {
    Button: function (label, icon, onClick, disabled, active) {
      const b = { label, icon, onClick, disabled, active };
      buttons.push(b);
      return b;
    },
  },
  Keyboard: {
    registerShortcut: (combo, fn) => { shortcuts[combo] = fn; },
  },
  ui: {
    showModal: (opts) => { lastModal = opts; },
  },
  showNotification: (msg, isErr) => { notifications.push({ msg, isErr: !!isErr }); },
  addToQueue: async (items) => { queuedUris = items.map((x) => x.uri); },
  catalog: {
    getTempos: async (uris) => uris.map((u, i) => ({ uri: u, tempo: 120 + i * 2, key: (i * 2) % 12, mode: 1 })),
  },
};

const sandbox = {
  Mystify: MystifyMock,
  Spicetify: MystifyMock,
  console, Math, Date, JSON, Object, Array, String, Number, Boolean, RegExp, Map, Set, Promise, Error,
  setTimeout, clearTimeout, setInterval, clearInterval,
};
vm.runInNewContext(src, sandbox);

// 3. Initial sync wrote taurus_dsp_patch + taurus_track + native status badge + player menu buttons
assert.ok(definedFields.length >= 40, "Expected comprehensive DSP settings schema");
assert.equal(buttons.length, 3, "Expected 3 Playbar menu buttons");
assert.ok(shortcuts["ctrl+shift+t"] && shortcuts["ctrl+shift+d"] && shortcuts["alt+1"], "Expected global shortcuts");
const initPatch = JSON.parse(store.get("taurus_dsp_patch"));
assert.equal(initPatch.masterEnabled, true);
assert.equal(initPatch.losslessSpeed, 1.0);
assert.equal(initPatch.autoLossless, true);
const initTrack = JSON.parse(store.get("taurus_track"));
assert.equal(initTrack.title, "BRAZZIER");
assert.equal(initTrack.artist, "Future");
assert.ok(lastBadge?.text?.includes("TAURUS"));

// 4. Applying Nightcore preset then turning pitchEnabled OFF must reset losslessSpeed to 1.0!
MystifyMock.settings.set("quickPreset", "nightcore");
let p = JSON.parse(store.get("taurus_dsp_patch"));
assert.equal(p.pitchEnabled, true);
assert.equal(p.losslessSpeed, 1.22);

MystifyMock.settings.set("pitchEnabled", false);
p = JSON.parse(store.get("taurus_dsp_patch"));
assert.equal(p.pitchEnabled, false);
assert.equal(p.losslessSpeed, 1.0, "Turning off pitchEnabled must reset losslessSpeed to 1.0");

// 5. Clicking action buttons emits monotonic taurus_cmd entries
for (const fn of actionCbs) fn("btnOpenConsole");
const cmd1 = JSON.parse(store.get("taurus_cmd"));
assert.equal(cmd1.type, "open_console");
assert.equal(cmd1.seq, 1);

for (const fn of actionCbs) fn("btnDownloadFlac");
const cmd2 = JSON.parse(store.get("taurus_cmd"));
assert.equal(cmd2.type, "slsk_download");
assert.equal(cmd2.seq, 2);
assert.equal(cmd2.artist, "Future");
assert.equal(cmd2.title, "BRAZZIER");

// 6. Quick Presets modal works via native Mystify.ui.showModal
buttons[2].onClick();
assert.ok(lastModal && lastModal.buttons.length >= 5);

// 7. Hot-Cue Alt+1 saves and seeks cleanly
shortcuts["alt+1"]();
shortcuts["alt+1"]();
assert.equal(MystifyMock.__lastSeek, 25000);

// 8. Harmonic Queue Sort runs cleanly via Mystify.catalog.getTempos
MystifyMock.settings.set("harmonicQueueSortEnabled", true);
await new Promise((r) => setTimeout(r, 30));
assert.equal(queuedUris.length, 3, "Harmonic Queue Sort must queue sorted tracks");

// 9. Soulseek credentials login clears password from Mystify settings immediately
MystifyMock.settings.set("slskUser", "test_user");
MystifyMock.settings.set("slskPass", "secret_pw_123");
for (const fn of actionCbs) fn("btnSlskLogin");
const loginCmd = JSON.parse(store.get("taurus_cmd"));
assert.equal(loginCmd.type, "slsk_login");
assert.equal(loginCmd.username, "test_user");
assert.equal(loginCmd.password, "secret_pw_123");
assert.equal(MystifyMock.settings.get("slskPass"), "", "Plaintext Soulseek password must be cleared after saving");

// 10. Auto-download toggle & Predictive Cache (next 2 queue tracks) emit slsk_prefetch cleanly
MystifyMock.settings.set("autoDownloadFlac", true);
p = JSON.parse(store.get("taurus_dsp_patch"));
assert.equal(p.autoDownloadFlac, true);

MystifyMock.settings.set("predictiveQueueCache", true);
const preCmd = JSON.parse(store.get("taurus_cmd"));
assert.equal(preCmd.type, "slsk_prefetch");
assert.equal(preCmd.tracks.length, 2, "Predictive cache must pre-download exactly the next 2 queue tracks");
assert.equal(preCmd.tracks[0].title, "Next Song One");
assert.equal(preCmd.tracks[1].title, "Next Song Two");

console.log("ALL TAURUS MYSTIFY EXTENSION SANDBOX TESTS PASSED");
