// Settings › Self-Hosted Services (static/player.js servicesDialog), with the real code cut out of the file and run
// against a fake dialog and a fake server: no browser, no network. Run by tests/check_pages.py.
//
// What's checked (the review of 27 Nov): the server warns about a service whose address is plain http:// to
// somewhere outside the home network (/api/services, each service's `warning`: the audit's L12), and the page never
// showed it. Now it's under that service's address, on that service only; gone when the server stops saying it; and
// after a save, asked for again when the save's answer doesn't say.
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const cut = (s, a, b, what) => {
  const i = s.indexOf(a), j = s.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return s.slice(i, j);
};
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };

const WARN = "plain http:// to an address outside the home network: its key is sent unencrypted. Use https:// there";

// a service's card, as the dialog's code finds its parts
function cardEl(id) {
  const parts = {};
  const part = (sel) => (parts[sel] ||= { sel, value: "", textContent: "", hidden: sel === ".svc-warn" || sel === ".svc-msg" || sel === ".svc-forget", className: "", placeholder: "",
    dataset: {}, disabled: false, classList: { toggle() {}, contains: (c) => sel === "." + c }, addEventListener() {}, closest: () => el });
  const el = { dataset: { svc: id }, parts, querySelector: (sel) => part(sel) };
  return el;
}

function open(src, answers) {
  const body = cut(src, "const SELF_HOSTED = [", "// ---------------------------------------------------------------- Show On Discord", "player.js's servicesDialog")
    + "\nreturn { servicesDialog, SELF_HOSTED };";
  const env = { calls: [], html: "", click: null, cards: {} };
  // (the address boxes' own helpers are app.js's: the real ones, over these stand-in boxes)
  const appSrc = fs.readFileSync(path.join(ROOT, "static", "app.js"), "utf8");
  const box = new Function("esc", "document", cut(appSrc, "const URL_SCHEME = ", "// ---------------------------------------------------------------- state", "app.js's address boxes")
    + "\nreturn { urlPortBox, urlBoxValue, urlBoxSet };")((s) => String(s ?? ""), { addEventListener() {} });
  const glob = {
    ...box,
    esc: (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
    api: async (p, b) => { env.calls.push([p, b]); const a = answers(p, b, env.calls.length); if (a instanceof Error) throw a; return a; },
    S: { server: {}, can: {} }, setTimeout: () => 0,
    dialog: async (title, html, opts) => {
      env.html = html;
      const ids = [...html.matchAll(/data-svc="([^"]+)"/g)].map((m) => m[1]);
      for (const id of ids) env.cards[id] = cardEl(id);
      const all = Object.values(env.cards);
      opts.onOpen({
        querySelectorAll: (sel) => (sel === ".svc" ? all : all.map((c) => c.querySelector(sel))),
        addEventListener: (what, f) => { if (what === "click") env.click = f; },
      });
      return true;
    },
  };
  const names = Object.keys(glob);
  env.X = new Function(...names, body)(...names.map((n) => glob[n]));
  return env;
}
const tick = () => new Promise((r) => setImmediate(r));
const list = (over) => ({
  tidarr: { url: "http://192.168.1.20:8484", hasKey: true, ok: true, warning: null },
  audiobookshelf: { url: "http://books.example.com:13378", hasKey: false, ok: true, warning: null },
  transcriber: { url: "http://transcribe.example.com:9300", hasKey: true, ok: true, warning: WARN },
  libation: { url: "", hasKey: false, ok: false }, ...over,
});

(async () => {
  const src = fs.readFileSync(path.join(ROOT, "static", "player.js"), "utf8");
  console.log("Self-Hosted Services: the server's warning about plain http://");
  {
    const e = open(src, () => list());
    await e.X.servicesDialog(); await tick();
    ok(/class="svc-warn[^"]*\bbad\b[^"]*" hidden/.test(e.html), "each service has a place for a warning, in the page's warning colour, hidden until there is one");
    const w = e.cards.transcriber.parts[".svc-warn"];
    ok(w.hidden === false && w.textContent.includes(WARN) && /^Warning: /.test(w.textContent), "the one the server warns about shows it under its address");
    ok(["tidarr", "audiobookshelf", "libation"].every((id) => e.cards[id].parts[".svc-warn"].hidden === true && e.cards[id].parts[".svc-warn"].textContent === ""),
      "...and the others show none (at home, no key to send, or not set up)");
    ok(e.cards.transcriber.parts[".svc-st"].textContent === "Connected", "...beside what it showed before (Connected)");

    // saved with another address: the save's answer doesn't say, so the list is asked again
    const save = (id, url) => {
      const c = e.cards[id]; c.parts[".svc-url"].value = url;
      return e.click({ target: { closest: () => ({ ...c.parts[".svc-save"], classList: { contains: () => false }, closest: () => c, dataset: {} }) } });
    };
    const e2 = open(src, (p, b, n) => (b ? { url: b.url, hasKey: true, ok: true } : n === 1 ? list() : list({ transcriber: { url: "http://192.168.1.9:9300", hasKey: true, ok: true, warning: null } })));
    await e2.X.servicesDialog(); await tick();
    Object.assign(e, e2);
    ok(e.cards.transcriber.parts[".svc-warn"].hidden === false, "(warned about to start with)");
    await save("transcriber", "192.168.1.9:9300"); await tick();
    ok(e.calls.length === 3 && !e.calls[2][1], "after a save whose answer doesn't say: the list is asked for again");
    ok(e.cards.transcriber.parts[".svc-warn"].hidden === true && e.cards.transcriber.parts[".svc-warn"].textContent === "", "...and the warning goes once the address is one at home");
    // and when the save's answer does say (should the server come to), that's taken, with no second ask
    const e3 = open(src, (p, b) => (b ? { url: b.url, hasKey: true, ok: true, warning: WARN } : list()));
    await e3.X.servicesDialog(); await tick();
    Object.assign(e, e3);
    await save("tidarr", "music.example.com:8484"); await tick();
    ok(e.calls.length === 2 && e.cards.tidarr.parts[".svc-warn"].hidden === false && e.cards.tidarr.parts[".svc-warn"].textContent.includes("outside the home network"),
      "a save whose answer has the warning: shown at once, nothing asked again");
  }
  const before = path.join(ROOT, "rollback", "player.js.before-review-fixes-2026-11-27");
  if (fs.existsSync(before)) {
    const e = open(fs.readFileSync(before, "utf8"), () => list());
    await e.X.servicesDialog(); await tick();
    ok(!e.html.includes("outside the home network") && !Object.values(e.cards).some((c) => Object.values(c.parts).some((p) => String(p.textContent).includes("outside the home network"))),
      "(the code before showed it nowhere)");
  }
  console.log(fails ? `\n${fails} failed` : "\nall good");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL " + e.stack); process.exit(1); });
