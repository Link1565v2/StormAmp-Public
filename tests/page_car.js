// Settings' Android Auto section (static/player.js carSettings / carDialog): only in the Android phone app, where
// the app says Android Auto is there; its window has the steps and a button that opens Android Auto's settings.
// The real code, cut from the file, against a stand-in window and dialog.
"use strict";
const fs = require("fs"), path = require("path");
const src = fs.readFileSync(path.join(__dirname, "..", "static", "player.js"), "utf8");
const i = src.indexOf("function carSettings("), j = src.indexOf("const diagName", i);
if (i < 0 || j < 0) throw new Error("player.js's carSettings isn't in the shape this harness cuts");
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };
const row = (title, desc, control, tag = "div", keys = "") => `<${tag} data-k="${keys}"><b>${title}</b><small>${desc}</small>${control}</${tag}>`;
function make(window) {
  const shown = [];
  const dialog = (title, html, opts) => { shown.push({ title, html, opts }); return Promise.resolve(null); };
  const f = new Function("window", "dialog", src.slice(i, j) + "\nreturn { carSettings, carDialog };")(window, dialog);
  return { ...f, shown };
}

ok(make({}).carSettings(row) === "", "a browser (no app): no Android Auto section");
ok(make({ PlaylistsApp: {} }).carSettings(row) === "", "an app from before this: no section");
ok(make({ PlaylistsApp: { androidAuto: () => false } }).carSettings(row) === "", "a TV, or a phone without Android Auto: no section");

let opened = 0;
const w = make({ PlaylistsApp: { androidAuto: () => true, openAndroidAuto: () => { opened++; } } });
const html = w.carSettings(row);
ok(html.includes(">Android Auto</h4>") && html.includes('id="dCar"') && html.includes(">Show Me How…<"), "the phone app with Android Auto: the section, with its Show Me How… button");
ok(/data-k="[^"]*unknown sources[^"]*"/.test(html) && /data-k="[^"]*car[^"]*"/.test(html), "Search Settings finds it by car and by unknown sources");
w.carDialog();
const d = w.shown[0];
ok(d && d.title === "StormAmp in the Car" && d.opts.ok === "" && d.opts.cancel === "Close", "its window: only a Close button");
ok((d.html.match(/<li>/g) || []).length === 6, "six numbered steps");
for (const word of ["Version", "Developer settings", "Unknown sources", "Customise launcher", "StormAmp"])
  ok(d.html.includes(`<b>${word}</b>`), `the steps name ${word}`);
// (2 Dec 2026, 1b49db8: "ever disappears from the car," - no "again" there, on purpose)
ok(/If StormAmp ever disappears from the car,<\/b> come back here and go through these steps again/.test(d.html), "it says to go through the steps again if the car drops StormAmp later");
ok(/Google's doing, not StormAmp's/.test(d.html), "it says the runaround is Google's rule, not the app's fault");
ok(d.html.includes(">Open Android Auto Settings<"), "the shortcut button, in Title Case");
const btn = {};
d.opts.onOpen({ querySelector: (q) => (q === "#dCarOpen" ? btn : null) });
btn.onclick();
ok(opened === 1, "the button opens Android Auto's settings through the app");
// (an app that lost the function: the button does nothing, and doesn't throw)
const w2 = make({ PlaylistsApp: { androidAuto: () => true } });
w2.carDialog(); const b2 = {};
w2.shown[0].opts.onOpen({ querySelector: () => b2 });
let threw = false; try { b2.onclick(); } catch { threw = true; }
ok(!threw, "no open function: the button is harmless");

console.log(fails ? `\nFAIL  ${fails} wrong` : "\nPASS  StormAmp in the Car shows only where it's some use, and its button opens Android Auto's settings");
process.exit(fails ? 1 : 0);
