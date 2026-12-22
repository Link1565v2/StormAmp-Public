// Turning a synced playlist round, on the service's page (static/tidalback.js, 2026-11-25): run by
// check_direction_page.py.
//
// The real code is cut out of tidalback.js (tdWays, tdOriginPick, tdTurn) and driven with stand-ins: no browser, no
// network, no server. What it checks:
//  - each row's menu: a playlist copied either way offers the other way too, Both Ways offers both; a smart playlist
//    shows To Plex greyed with why, never offered; one shared with them only To the service; one not synced only from its own side;
//  - turning round reads the preview first and shows it: what comes off (named), what goes on, the hold-back when
//    it would hold, the merge ticked; Cancel changes nothing and puts the menu back; Change sends the choices made
//    (the merge, the origin) and the server's Plex id.
"use strict";
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "static", "tidalback.js"), "utf8");
const cut = (a, b, what) => {
  const i = src.indexOf(a), j = src.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return src.slice(i, j);
};
const waysSrc = cut("const tdWays = (r, writtenBy = \"\") =>", "// (a Plex playlist copied to the service, deleted in Plex", "tdWays");
const turnSrc = cut("// the side a playlist counts as coming from", "// (as bkFoundHtml", "tdOriginPick/tdTurn");

let fails = 0, passes = 0;
const ok = (cond, what) => { if (cond) passes++; else { fails++; console.log("FAIL  " + what); } };
{
  let err = null;
  try { new (require("vm").Script)(src, { filename: "tidalback.js" }); } catch (e) { err = e; }
  ok(!err, `tidalback.js loads${err ? ": " + err.message : ""}`);
}

// (a copy deleted in Plex has its own To Plex - bring its copy back, Service.plex_gone - so it's dealt with first)
{
  const m = cut("async function tdModeChange(t)", "// (as bkFoundHtml", "tdModeChange");
  const gone = m.indexOf("if (t.dataset.gone)"), turn = m.indexOf("return tdTurn(");
  ok(gone > 0 && turn > gone, "a copy deleted in Plex still goes to its own question, not Turn It Round");
}

// ---- stand-ins
global.sv = () => ({ name: "Tidal", key: "tidal" });
global.esc = (s) => String(s);
global.plural = (n, w) => `${n} ${n === 1 ? w : w + "s"}`;
global.bkCanGet = () => true;
global.tdApi = (p) => "/api/tidal" + (p || "");
global.S = { td: { st: { machineId: "M1" } } };
let toasts = [], calls = [], refreshed = 0, previews = {};
global.toast = (m) => toasts.push(m);
global.tdRefresh = async () => { refreshed++; };
global.bwExtAgain = () => {};
global.api = async (url, body) => {
  calls.push({ url, body });
  if (url.endsWith("/direction/preview")) return previews[body.mode];
  return { ok: true };
};
let asked = [], answer = null;
global.dialog = async (title, html, o) => {
  asked.push({ title, html, ok: o?.ok });
  if (!answer) return null;
  const els = { "#tdMerge": { checked: answer.merge }, "#tdOrigin": { value: answer.origin } };
  return { querySelector: (q) => els[q] || null };
};

// eslint-disable-next-line no-eval
eval(waysSrc + "\n" + turnSrc + "\nglobal.tdWays = tdWays; global.tdTurn = tdTurn;");

// ---- the menus
const vals = (r) => tdWays(r).map(([v, , no]) => v + (no ? "!" : ""));
ok(JSON.stringify(vals({ side: "p", mode: "copy" })) === '["off","copy","back","both"]', "copied to Tidal: To Plex offered too " + vals({ side: "p", mode: "copy" }));
ok(JSON.stringify(vals({ side: "s", mode: "back" })) === '["off","copy","back","both"]', "brought back: To Tidal offered too");
ok(JSON.stringify(vals({ side: "p", mode: "both" })) === '["off","copy","back","both"]', "Both Ways: both directions offered");
ok(JSON.stringify(vals({ side: "p", mode: "copy", smart: true })) === '["off","copy","back!"]', "a smart one: To Plex greyed, no Both Ways");
ok(tdWays({ side: "p", mode: "copy", smart: true })[2][2] === "not for a smart playlist", "...saying why");
ok(JSON.stringify(vals({ side: "p", mode: "copy", shared: { from: "X" } })) === '["off","copy"]', "one shared with them: only To Tidal");
ok(JSON.stringify(vals({ side: "p", mode: "off", shared: { from: "X" } })) === '["off","copy"]', "...not synced yet: the same");
ok(JSON.stringify(vals({ side: "p", mode: "both", paused: { shared: true } })) === '["off","copy","both!"]', "Both Ways with someone else's, paused: only off or To Tidal to choose");
ok(JSON.stringify(vals({ side: "s", mode: "back", paused: { shared: true } })) === '["off","copy","back!"]', "To Plex into someone else's, paused: the same");
ok(JSON.stringify(vals({ side: "p", mode: "both", paused: { shared: false } })) === '["off","both!"]', "...not shared with them any more: only off");
ok(JSON.stringify(vals({ side: "p", mode: "off" })) === '["off","copy","both"]', "a Plex one not synced: only To Tidal or Both Ways");
ok(JSON.stringify(vals({ side: "s", mode: "off" })) === '["off","back","both"]', "a Tidal one not synced: only To Plex or Both Ways");

// (2026-12-08) another service writes the Plex playlist (To Plex from it, or Both Ways with it): only Not Synced and
// To Tidal offered - copies out can go anywhere, but only one service writes a Plex playlist
const v2 = (r, w) => JSON.stringify(tdWays(r, w).map(([v, , no]) => v + (no ? "!" : "")));
ok(v2({ side: "p", mode: "off" }, "YouTube Music") === '["off","copy"]', "brought in from YouTube Music: only To Tidal offered");
ok(v2({ side: "p", mode: "copy" }, "YouTube Music") === '["off","copy"]', "...and once copied to Tidal, the same");
ok(v2({ side: "p", mode: "off" }, "") === '["off","copy","both"]', "only copied to YouTube Music: all offered as usual");

// ---- turning round
const L = (n, name) => ({ count: n, songs: Array.from({ length: Math.min(n, 3) }, (_, i) => ({ title: `${name} ${i + 1}`, artist: "Band" })) });
previews.copy = { to: "back", on: L(1, "On"), off: L(9, "Off"), merge: { toSource: L(7, "Up"), off: L(2, "Gone") }, stuck: L(1, "Stuck"), unknown: 0, limit: 7, origin: "service" };
previews.back = { to: "copy", on: L(0, ""), off: L(1, "Fifty"), merge: { toSource: L(0, ""), off: L(1, "Fifty") }, stuck: L(1, "Fifty"), unknown: 2, limit: 3, origin: "plex" };
const sel = (mode) => ({ value: mode === "copy" ? "back" : "copy", disabled: false, dataset: { id: mode === "copy" ? "123" : "T9", mode } });

(async () => {
  let t = sel("copy");
  answer = null;
  await tdTurn(t, "copy", "back", "Road Trip");
  const d = asked.at(-1);
  ok(calls[0]?.url === "/api/tidal/direction/preview" && calls[0].body.mode === "copy" && calls[0].body.id === "123", "the preview read first");
  ok(d?.title === "Turn It Round?" && d.ok === "Change", "asked first");
  ok(/copied from Tidal to Plex from now on/.test(d.html), "...saying which way it goes now");
  ok(/id="tdMerge" checked/.test(d.html), "...the merge ticked");
  ok(/Gone 1/.test(d.html) && /Off 1/.test(d.html), "...naming the songs that come off, with and without the merge");
  ok(/at least your hold-back \(7 songs\)/.test(d.html), "...and the hold-back, when it would hold");
  ok(/Go onto Tidal first/.test(d.html) && /7 songs/.test(d.html), "...the songs the merge puts on the new master");
  ok(/aren't surely in your library/.test(d.html), "...the songs that stay on Tidal only");
  ok(/<select id="tdOrigin"><option value="service" selected>Tidal \(the master from now on\)/.test(d.html), "...the origin to choose, the new master first");
  ok(calls.length === 1 && t.value === "copy" && !t.disabled, "Cancel: nothing sent, the menu put back");

  calls = []; t = sel("copy"); answer = { merge: false, origin: "plex" };
  await tdTurn(t, "copy", "back", "Road Trip");
  const sent = calls.find((c) => c.url === "/api/tidal/direction");
  ok(sent && sent.body.merge === false && sent.body.origin === "plex" && sent.body.mode === "copy" && sent.body.id === "123" && sent.body.machineId === "M1",
    "Change: the choices sent " + JSON.stringify(sent?.body));
  ok(refreshed === 1, "...and the page read again");

  calls = []; t = sel("back"); answer = { merge: true, origin: "plex" };
  await tdTurn(t, "back", "copy", "Gym");
  const d2 = asked.at(-1);
  ok(/copied from Plex to Tidal from now on/.test(d2.html), "the other way round: said");
  ok(!/aren't surely in your library/.test(d2.html), "...songs not in the library are listed as coming off Tidal, not as staying");
  ok(/2 songs in Plex haven't been looked up on Tidal yet/.test(d2.html), "...and the ones not looked up yet");
  ok(!/hold-back/.test(d2.html), "...no hold-back said when it wouldn't hold");
  ok(calls.find((c) => c.url === "/api/tidal/direction")?.body.merge === true, "...sent with the merge");

  // ---- Download Missing (2026-11-30): who sees it, which ids, and a big lot asked again with its count first
  {
    const getSrc = cut("// songs not in the library: downloaded (app.py sync_download)", "// YouTube Music (and Spotify) songs not in the library", "bkGetMissing");
    const box = { key: "ytm", can: { ytmDownload: true, tidalDownload: false }, off: false, calls: [], toasts: [] };
    const ctx = require("vm").createContext({
      sv: () => ({ key: box.key, name: box.key === "ytm" ? "YouTube Music" : "Tidal" }), noServer: () => box.off,
      S: { get can() { return box.can; }, tdr: {} }, plural: global.plural, tdApi: (p) => `/api/${box.key}${p}`,
      toast: (m) => box.toasts.push(m),
      api: async (url, body) => { box.calls.push({ url, body }); return { asked: body.songs.length, skipped: 0, queued: body.songs.length, already: 0, repeats: [], states: {}, waits: true }; },
    });
    const g = require("vm").runInContext(getSrc + "\n;({ bkCanGet, bkGetOk, bkGetMissing, BK_BIG })", ctx);
    ok(g.bkCanGet(), "YouTube Music: offered to those allowed YouTube Music downloads");
    box.can = { ytmDownload: false, tidalDownload: true };
    ok(!g.bkCanGet(), "...not to those allowed only Tidarr (nobody new may download)");
    box.key = "tidal";
    ok(g.bkCanGet(), "Tidal: offered to those allowed Tidarr");
    box.can = { ytmDownload: true, tidalDownload: false };
    ok(!g.bkCanGet(), "...not to those allowed only YouTube Music downloads");
    box.key = "spotify"; box.can = { ytmDownload: true, tidalDownload: true };
    ok(!g.bkCanGet(), "Spotify: never (nothing to download it with)");
    box.key = "ytm"; box.off = true;
    ok(!g.bkCanGet(), "no server (offline): not offered");
    box.off = false;
    ok(g.bkGetOk("dQw4w9WgXcQ") && !g.bkGetOk("12345"), "YouTube Music: only its video ids");
    box.key = "tidal";
    ok(g.bkGetOk("12345") && !g.bkGetOk("dQw4w9WgXcQ"), "Tidal: only its song ids");
    box.key = "ytm";
    const el = { dataset: {}, textContent: "Download Missing (3)", disabled: true };
    ok(await g.bkGetMissing(el, "from", "PL1", ["a", "b", "c"]) === true && box.calls.length === 1, "a few: sent at once");
    ok(box.calls[0].url === "/api/ytm/from/download" && JSON.stringify(box.calls[0].body) === JSON.stringify({ id: "PL1", songs: ["a", "b", "c"] }),
      "...to the sync's own route, with the playlist and the songs: " + JSON.stringify(box.calls[0]));
    ok(/yt-dlp/.test(box.toasts.at(-1)) && /in their places/.test(box.toasts.at(-1)), "...and said: " + box.toasts.at(-1));
    const many = Array.from({ length: g.BK_BIG + 15 }, (_, i) => "s" + i), big = { dataset: {}, textContent: "Download Missing (40)", disabled: true };
    box.calls = [];
    ok(await g.bkGetMissing(big, "both", "L1", many) === false && box.calls.length === 0, "a big lot: nothing sent at the first press");
    ok(big.textContent === `Yes, Download All ${many.length}` && !big.disabled && /40 songs/.test(box.toasts.at(-1)), "...asked again, with the count: " + big.textContent);
    ok(await g.bkGetMissing(big, "both", "L1", many) === true && box.calls[0]?.url === "/api/ytm/both/download" && box.calls[0].body.songs.length === 40,
      "...sent at the second press, to Both Ways' route");
    box.calls = [];
    ok(await g.bkGetMissing(big, "both", "L1", [...many, "one more"]) === false && box.calls.length === 0, "a different count since: asked again");
  }

  console.log(fails ? `${fails} failed, ${passes} passed` : `all ${passes} passed`);
  process.exit(fails ? 1 : 0);
})();
