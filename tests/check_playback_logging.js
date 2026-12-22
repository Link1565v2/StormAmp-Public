// Settings › Playback › Playback Logging on iPhones, touchscreen browsers and the Windows app (2026-11-24).
//
// The real logging code is cut out of static/player.js and run with a fake browser. Run by
// tests/check_playback_logging.py.
"use strict";
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "static", "player.js"), "utf8");
const A = "const diagOn =";
const B = "// What the page is holding";
const code = src.slice(src.indexOf(A), src.indexOf(B));
if (!code.includes("function dlog(") || !code.includes("function setDiagWanted(")) throw new Error("the logging code isn't in player.js any more");

let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log(`  FAIL ${what}`); } else console.log(`  ok   ${what}`); };

function page({ touch = true, android = false, pc = false, saved = null, storageBroken = false } = {}) {
  const store = new Map(saved ? [["ppe.playLogging", saved]] : []);
  const posts = [];
  const localStorage = {
    getItem: (k) => { if (storageBroken) throw new Error("blocked"); return store.has(k) ? store.get(k) : null; },
    setItem: (k, v) => { if (storageBroken) throw new Error("blocked"); store.set(k, v); },
    removeItem: (k) => { if (storageBroken) throw new Error("blocked"); store.delete(k); },
  };
  const fetch = (url, o) => { posts.push({ url, lines: JSON.parse(o.body).lines }); return Promise.resolve({}); };
  const env = { isTouch: () => touch, window: { PlaylistsApp: android ? { playLogging: () => false } : undefined, StormAmpPC: pc ? {} : undefined },
    localStorage, fetch, navigator: {}, D: null,
    postHeaders: () => ({ "Content-Type": "application/json", "X-PPE": "1" }) };   // (app.js's)
  const names = Object.keys(env);
  const made = new Function(...names, `let DD;\n${code.replace(/dk === D/g, "dk === DD")}\n` +
    "return { diagSettings, dlog, diagSend, setDiagWanted, diagDeck, diagClean, can: diagOn, wanted: () => diagWanted, waiting: () => diagLines.length, setD: (d) => { DD = d; } };")(
    ...names.map((n) => env[n]));
  return Object.assign(made, { posts, store });
}
const deck = (t, srcUrl, error = null) => ({ t, el: { currentTime: 12.3, readyState: 4, networkState: 2, paused: false, error,
  buffered: { length: 0 }, getAttribute: () => srcUrl } });

console.log("which devices have it");
ok(page({ touch: true }).can, "an iPhone or touchscreen browser");
ok(page({ touch: false, pc: true }).can, "the Windows app");
ok(!page({ touch: true, android: true }).can, "not the Android app's page: it has its own");
ok(!page({ touch: false }).can, "not a desktop browser");

console.log("one Logging section in Settings");
{
  const row = (title, desc, control) => `[${title}: ${desc} ${control}]`;
  const sw = (id, on) => `<${id} ${on}>`;
  for (const [what, opts, id] of [["an iPhone", { touch: true }, "dPlayLogWeb"], ["the Windows app", { touch: false, pc: true }, "dPlayLogWeb"],
    ["the Android app", { touch: true, android: true }, "dPlayLog"]]) {
    const h = page(opts).diagSettings(row, sw);
    ok(h.includes('<h4 class="set-h">Logging</h4>') && h.includes(`<${id} false>`), `${what}: the section, with its switch, off`);
    ok(h.includes("Mark Glitch") === (id === "dPlayLog"), `${what}: Mark Glitch mentioned only on Android`);
  }
  ok(page({ touch: false }).diagSettings(row, sw) === "", "a desktop browser, with no log, has no section");
  ok(page({ touch: true, android: true, saved: null }).can === false, "Android's page log stays off: the app keeps its own");
  ok(src.split('row("Playback Logging"').length === 2 && src.split("${diagSettings(row, sw)}").length === 2, "the switch is in one place only");
}

console.log("off unless turned on");
{
  const p = page();
  ok(!p.wanted(), "off on a new device");
  p.dlog("should not be kept"); p.diagSend();
  ok(p.waiting() === 0 && p.posts.length === 0, "off: nothing kept or sent");
  ok(!page({ storageBroken: true }).wanted(), "off when the browser's storage is blocked");
}

console.log("turned on and off");
{
  const p = page();
  p.setDiagWanted(true);
  ok(p.store.get("ppe.playLogging") === "1" && page({ saved: "1" }).wanted(), "on is remembered on this device");
  p.dlog("first"); p.diagSend();
  ok(p.posts.length === 1 && p.posts[0].url === "/api/diag" && p.posts[0].lines[0].endsWith("first"), "on: the line is sent");
  p.dlog("waiting when it's turned off");
  p.setDiagWanted(false);
  ok(p.waiting() === 0 && !p.store.has("ppe.playLogging"), "off: forgotten, and what was waiting is dropped");
  p.setDiagWanted(true); p.diagSend();
  ok(p.posts.length === 1, "and it isn't sent after turning on again");
}

console.log("nothing personal in a line");
{
  const p = page(); p.setDiagWanted(true);
  const local = deck({ local: true, title: "My Private Song" }, "https://stormamp.local/C:/Music/My Private Song.flac?token=abc",
    { code: 4, message: "failed: C:\\Music\\My Private Song.flac" });
  p.setD(local);
  const line = p.diagDeck(local);
  ok(line.includes("a song on this device"), "a song on the device is called just that");
  for (const bad of ["Private", "Music", "token", "abc", "stormamp.local"]) ok(!line.includes(bad), `no "${bad}"`);
  ok(line.includes(" stream") && line.includes("err=4"), "how it plays and the error's code are still said");
  const lib = deck({ title: "Crashed" }, "/api/stream?rk=411080");
  p.setD(lib);
  const named = p.diagDeck(lib);
  ok(named.includes("Crashed") && !named.includes("411080"), "a library song is named, without its address");
  for (const [text, bad] of [
    ["play() refused: https://x.example/api/a?token=abc | y", "token"],
    ["failed blob:https://x.example/1234 | y", "1234"],
    ["bad C:\\Users\\Someone\\My Song.flac | y", "Someone"],
    ["bad \\\\nas\\music\\My Song.flac | y", "nas"],
    ["bad /storage/emulated/0/Music/My Song.flac | y", "emulated"],
    ["bad /var/mobile/Media/My Song.m4a | y", "Media"],
  ]) {
    const c = p.diagClean(text);
    ok(!c.includes(bad) && !c.includes("My Song") && c.endsWith("| y"), `cleaned: ${c}`);
  }
}

if (fails) { console.log(`\n${fails} failed`); process.exit(1); }
console.log("\nall good");
