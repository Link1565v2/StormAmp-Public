// The top of every page and the ⋮ menus (static/pagehead.js, player.js rowMenu, 30 Dec 2026), the real code run against
// stand-ins. Run by tests/check_pages.py.
"use strict";
const fs = require("fs");
const path = require("path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", "static", f), "utf8").replace(/\r\n/g, "\n");
const cut = (s, a, b) => {
  const i = s.indexOf(a), j = s.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(`not in the shape this harness cuts (${a})`);
  return s.slice(i, j);
};
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };

function head(kept, broken = false) {
  const store = { "ppe.keepTop": kept }, btn = { attrs: {}, setAttribute(k, v) { this.attrs[k] = String(v); } }, cls = new Set();
  const g = { esc: (s) => String(s).replace(/</g, "&lt;"),
    localStorage: { getItem: (k) => { if (broken) throw new Error("no storage"); return store[k] ?? null; }, setItem: (k, v) => { if (broken) throw new Error("no storage"); store[k] = v; } },
    document: { body: { classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) } }, querySelectorAll: (q) => (q === ".ph-tog" ? [btn] : []) } };
  const code = cut(read("pagehead.js"), "const PH_KEY", "for (const x of document.querySelectorAll(\".ph-tog-here\"))");
  return { ...new Function(...Object.keys(g), code + "\nreturn { arHead, phBtn, phSet, phShow };")(...Object.values(g)), store, btn, cls };
}
let h = head();
let t = h.arHead("<img>", "A<b", "<p>sub</p>", "<button>X</button>", "<div>play</div>");
ok(/^<div class="ph">/.test(t) && t.indexOf("A&lt;b") < t.indexOf("play") && t.indexOf("play") < t.indexOf("ar-acts") && t.indexOf("ar-acts") < t.indexOf("ph-bar"), "name, Play row, buttons, then the search bar");
ok(/ph-find[\s\S]*ph-tog/.test(t.slice(t.indexOf("ph-bar"))), "the Keep Top button is on the search box's right");
ok(!/ar-nopic/.test(t) && /ar-nopic/.test(h.arHead("", "A", "", "")), "no picture: laid out without its column");
t = h.arHead("", "A", "", "", "", { find: `<input id="mine">` });
ok(/id="mine"/.test(t) && !/ph-find/.test(t), "a page's own search box in place of Find on this page");
t = h.arHead("", "A", "", "", "", { find: false });
ok(!/ph-bar|ph-tog/.test(t), "nothing to look through: no bar and no button");
ok(/aria-pressed="false"/.test(h.phBtn()), "it starts off");
h.phSet(true);
ok(h.store["ppe.keepTop"] === "1" && h.cls.has("ph-keep") && h.btn.attrs["aria-pressed"] === "true", "on: kept on the device, and shown on the page and its button");
ok(/aria-pressed="true"/.test(head("1").phBtn()), "still on the next time");
h.phSet(false);
ok(h.store["ppe.keepTop"] === "0" && !h.cls.has("ph-keep"), "and off again");
h = head(null, true); h.phSet(true);
ok(h.cls.has("ph-keep"), "no storage at all (a private window): works, no error");

let shown = null;
const rowMenu = new Function("popMenu", "qNextItem", "qEndLabel", cut(read("player.js"), "const MENU_ROWS", "function popMenu(") + "\nreturn rowMenu;")(
  (b, items) => { shown = items; }, (f) => ["Play next", f], () => "Add to end of queue");
const f = () => {}, names = () => shown.map((x) => x[0]).join(" | ");
rowMenu(null, { remove: ["Delete", f], out: ["Open", f], find: [["One", f], ["Two", f]], artist: ["Go to Pamela.", f], album: f, next: f, end: f, get: false, share: undefined, lib: null });
ok(names() === "Play next | Add to end of queue | Go to Album | Go to Pamela. | One | Two | Open | Delete", "the menu's own order whatever order they're given in, and nothing for what a row can't do: " + names());
ok(shown.every((x) => typeof x[1] === "function"), "every line does something");
// every name a place gives is one the menu knows (else it would be missing with no error)
const known = new Set([...cut(read("player.js"), "const MENU_ROWS", "];\n").matchAll(/\["(\w+)"/g)].map((m) => m[1]));
for (const file of ["app.js", "player.js", "tidal.js", "ytmfind.js"]) {
  const src = read(file), bad = [];
  for (const m of src.matchAll(/^( *)rowMenu\(\w+, \{\n([\s\S]*?)\n\1\}\);/gm))
    for (const k of m[2].matchAll(new RegExp(`(?:^${m[1]}  |[,)] )(\\w+): `, "gm"))) if (!known.has(k[1])) bad.push(k[1]);
  ok(/rowMenu\(\w+, \{/.test(src) && !bad.filter((k) => !/^(view|key|label|name|tidal|ytm|lib|focus|kind|id)$/.test(k)).length, `${file}: every line has its place (${bad.join() || "all known"})`);
}
// a phone's square icons (style.css "icons on a phone"): every button with a picture is in the list that takes its words
// away, and every one in that list has a picture (without one it would be a plain filled square)
{ const css = read("style.css").replace(/\r\n/g, "\n"), part = css.slice(css.indexOf("---- icons on a phone"));
  const lists = [...part.matchAll(/:only-child\)\) :is\((?:#pvShufSet, )?(.*)\)(?: \{| > \* \{|::before \{)$|:only-child\)\) :is\((.*)\) > \* \{/gm)].map((m) => m[1] || m[2]);
  const pics = [...part.matchAll(/^  \.ar-btns :is\((.*)\) \{ --ic: /gm)].map((m) => m[1]).filter((x) => !/\.on\b|\.is-on/.test(x)).join(", ");
  ok(lists.length === 3 && lists.every((l) => l === pics), "a phone's icons: the ones without words are the ones with a picture"); }
if (fails) { console.log(`\nFAILED ${fails}`); process.exit(1); }
console.log("\nall ok");
