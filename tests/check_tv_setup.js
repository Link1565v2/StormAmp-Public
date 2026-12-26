// tests/check_tv_setup.py's harness (node). Its jobs ("watch", for check_tv_relay.py, is described where it is):
//   node check_tv_setup.js units <cases.json>        tizen/setup.js's SHA-256, HMAC, codes and QR codes, as JSON out
//   node check_tv_setup.js launcher <base> <base>...  tizen/launcher.js itself, in a stand-in for the TV's page (no
//       DOM, no Samsung APIs), set up against each server given in turn: it prints {"code": ...} once it shows a
//       code, then {"href": ...} where it goes once set up (or {"timeout": true}).
//   node check_tv_setup.js late                       tizen/launcher.js with a stand-in network that answers only
//       when told to (no real one): a look's answers that come late, and something that always says a code's
//       taken. Its findings as JSON out.
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const http = require("http");
const TIZEN = path.join(__dirname, "..", "tizen");
const [, , job, ...args] = process.argv;

if (job === "units") {
  global.window = { crypto: require("crypto").webcrypto };
  const T = require(path.join(TIZEN, "setup.js"));
  const c = JSON.parse(fs.readFileSync(args[0], "utf8"));
  const hex = (b) => Buffer.from(b).toString("hex");
  const out = {
    sha256: c.sha256.map((h) => hex(T.sha256([...Buffer.from(h, "hex")]))),
    hmac: c.hmac.map(([k, m]) => T.hmac(k, m)),
    pbkdf2: c.pbkdf2.map(([k, salt, n]) => T.pbkdf2(k, salt, n)),
    keyOf: T.pbkdf2(c.keyOf, T.SALT, T.ROUNDS), rounds: T.ROUNDS, salt: T.SALT,
    open: c.open.map(([sealed, pad]) => T.open(sealed, pad)),
    same: [T.same("ab", "ab"), T.same("ab", "ac"), T.same("ab", "abc"), T.same(null, "a")],
    codes: Array.from({ length: 200 }, () => T.newCode()),
    nonces: Array.from({ length: 50 }, () => T.nonce()),
    format: [0, 1, 2, 3, 4, 5, 6, 7].map((m) => T.formatBits(m).toString(2).padStart(15, "0")),
    rs: T.rsRemainder(c.rsData, T.rsDivisor(c.rsEc)),
    qr: c.qr.map((t) => { const q = T.build(t); return q && { version: q.version, mask: q.mask, rows: q.modules.map((r) => r.map((d) => (d ? "1" : "0")).join("")) }; }),
  };
  process.stdout.write(JSON.stringify(out));
} else if (job === "launcher") {
  const el = () => ({ hidden: false, textContent: "", className: "", value: "", width: 264, height: 264, onclick: null,
    focus() {}, setAttribute() {}, getAttribute() { return ""; },
    getContext() { return { fillRect() {}, set fillStyle(v) {} }; } });
  const els = {};
  const store = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } }; };
  class XHR {
    open(method, url) { this.url = url; this.headers = {}; }
    setRequestHeader(k, v) { this.headers[k] = v; }
    send() {
      const done = (fn) => { if (!this.over) { this.over = true; fn && fn(); } };
      const r = http.get(this.url, { headers: this.headers }, (res) => {
        let b = "";
        res.on("data", (d) => { b += d; });
        res.on("end", () => { this.status = res.statusCode; this.responseText = b; done(this.onload); });
      });
      r.on("error", () => done(this.onerror));
      r.setTimeout(this.timeout || 4000, () => { r.destroy(); done(this.ontimeout); });
    }
  }
  let finished = false;
  const say = (o) => { process.stdout.write(JSON.stringify(o) + "\n"); };
  const sandbox = {
    document: { getElementById: (id) => (els[id] = els[id] || el()), querySelectorAll: () => [], addEventListener() {}, activeElement: null },
    localStorage: store(), sessionStorage: store(), XMLHttpRequest: XHR, crypto: require("crypto").webcrypto,
    setTimeout, clearTimeout, setInterval, clearInterval, Uint8Array, JSON, Math, Date, encodeURIComponent, console,
  };
  sandbox.window = sandbox;
  sandbox.location = {
    search: "",
    set href(u) { if (!finished) { finished = true; say({ href: u }); setTimeout(() => process.exit(0), 50); } },
    get href() { return "file:///index.html"; },
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(TIZEN, "setup.js"), "utf8"), sandbox, { filename: "setup.js" });
  vm.runInContext(fs.readFileSync(path.join(TIZEN, "launcher.js"), "utf8"), sandbox, { filename: "launcher.js" });
  // (it looked, found nothing: there's no network here. Now as if each server given had answered /api/find)
  args.forEach((base) => vm.runInContext(`setUp(${JSON.stringify({ home: base, web: "" })})`, sandbox));
  const code = vm.runInContext("setup && setup.code", sandbox);
  say({ code, panel: !els.setup.hidden, shown: els.setupCode.textContent, qr: !els.setupQr.hidden });
  setTimeout(() => { if (!finished) { say({ timeout: true }); process.exit(1); } }, 90000);
} else if (job === "watch") {
  // (30 Nov 2026, tests/check_tv_relay.py) launcher.js as "launcher" above, but from an address of the TV's own
  // (args[0], e.g. 127.0.0.5: this server tells a TV from anything else by its address), with what it sends to the
  // last server given held back args[1] ms (the others, found first, hear it first). A line out for every code it
  // shows (and again when the servers it's asking change), every time it gives up and asks for the address, and where it goes in the end with what it saved.
  const [local, slow, ...bases] = args;
  const el = () => ({ hidden: false, textContent: "", className: "", value: "", width: 264, height: 264, onclick: null,
    focus() {}, setAttribute() {}, getAttribute() { return ""; },
    getContext() { return { fillRect() {}, set fillStyle(v) {} }; } });
  const els = {};
  const kept = {};
  const store = () => ({ getItem: (k) => (k in kept ? kept[k] : null), setItem: (k, v) => { kept[k] = String(v); }, removeItem: (k) => { delete kept[k]; } });
  const last = bases[bases.length - 1];
  class XHR {
    open(method, url) { this.url = url; this.headers = {}; }
    setRequestHeader(k, v) { this.headers[k] = v; }
    send() {
      const done = (fn) => { if (!this.over) { this.over = true; fn && fn(); } };
      // (an answer that says "ask over there instead" is followed without a word, as a browser does: the same
      // headers again, and responseURL says where the answer came from in the end)
      const go = (url, hops) => {
        const u = new URL(url || this.url);
        const r = http.get({ host: u.hostname, port: u.port, path: u.pathname + u.search, localAddress: local, headers: this.headers }, (res) => {
          let b = "";
          res.on("data", (d) => { b += d; });
          res.on("end", () => {
            if ([301, 302, 303, 307, 308].indexOf(res.statusCode) >= 0 && res.headers.location && (hops || 0) < 5) return go(new URL(res.headers.location, u).href, (hops || 0) + 1);
            this.status = res.statusCode; this.responseText = b; this.responseURL = u.href; done(this.onload);
          });
        });
        r.on("error", () => done(this.onerror));
        r.setTimeout(this.timeout || 4000, () => { r.destroy(); done(this.ontimeout); });
      };
      if (this.url.indexOf(last + "/") === 0 && +slow) setTimeout(() => go(), +slow); else go();
    }
  }
  let finished = false;
  const say = (o) => { process.stdout.write(JSON.stringify(o) + "\n"); };
  const sandbox = {
    document: { getElementById: (id) => (els[id] = els[id] || el()), querySelectorAll: () => [], addEventListener() {}, activeElement: null },
    localStorage: store(), sessionStorage: store(), XMLHttpRequest: XHR, crypto: require("crypto").webcrypto,
    setTimeout, clearTimeout, setInterval, clearInterval, Uint8Array, JSON, Math, Date, encodeURIComponent, console,
  };
  sandbox.window = sandbox;
  sandbox.location = {
    search: "",
    set href(u) { if (!finished) { finished = true; say({ href: u, server: kept.server || "", home: JSON.parse(kept.servers || "[]")[0] || "" }); setTimeout   // (the first of its Saved Servers)
     (() => process.exit(0), 50); } },
    get href() { return "file:///index.html"; },
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(TIZEN, "setup.js"), "utf8"), sandbox, { filename: "setup.js" });
  vm.runInContext(fs.readFileSync(path.join(TIZEN, "launcher.js"), "utf8"), sandbox, { filename: "launcher.js" });
  // (as if each server given had answered /api/find, in that order, a moment apart)
  bases.forEach((base, i) => setTimeout(() => vm.runInContext(`setUp(${JSON.stringify({ home: base, web: "" })})`, sandbox), 300 * i));
  let shown = "", asked = "";
  setInterval(() => {
    const code = vm.runInContext("setup && setup.code", sandbox);
    const now = code ? code.id + code.secret : "";
    const servers = now ? vm.runInContext("setup.servers.map(function (s) { return s.home; })", sandbox) : [];
    if (now && now + servers !== shown) { shown = now + servers; say({ code: now, servers }); }
    const form = els.form && !els.form.hidden && !code ? els.msg.textContent : "";
    if (form && form !== asked && shown) { asked = form; say({ ask: form }); }
  }, 40);
  setTimeout(() => { if (!finished) { say({ timeout: true, servers: vm.runInContext("setup ? setup.servers.map(function (s) { return s.home; }) : []", sandbox) }); process.exit(0); } }, 45000);
} else if (job === "late") {
  // A TV page of its own for each case: launcher.js looking (the TV's address given), every request held in
  // `asked` until the case answers it
  const page = () => {
    const els = {}, asked = [], soon = [], skew = { ms: 0 };
    const settle = () => { for (let n = 0; n < 100000 && soon.length; n++) soon.shift()(); };
    const el = () => ({ hidden: false, textContent: "", className: "", value: "", width: 264, height: 264, onclick: null, focused: 0,
      focus() { this.focused++; }, setAttribute() {}, getAttribute() { return ""; },
      getContext() { return { fillRect() {}, set fillStyle(v) {} }; } });
    const store = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } }; };
    class XHR {
      open(method, url) { this.url = url; this.headers = {}; }
      setRequestHeader(k, v) { this.headers[k] = v; }
      send() { asked.push(this); }
      answer(status, json, from) { this.status = status; this.responseText = JSON.stringify(json); if (from) this.responseURL = from; this.onload(); }
      none() { this.ontimeout(); }
    }
    const sandbox = {
      document: { getElementById: (id) => (els[id] = els[id] || el()), querySelectorAll: () => [], addEventListener() {}, activeElement: null },
      localStorage: store(), sessionStorage: store(), XMLHttpRequest: XHR, crypto: require("crypto").webcrypto,
      fetch: () => new Promise(() => {}),
      // (no clocks: only what's asked for "at once" is kept, for settle to run: the code's key is made that way)
      setTimeout(fn, ms) { if (!ms) soon.push(fn); return 0; }, clearTimeout() {}, setInterval() { return 0; }, clearInterval() {},
      // (launcher.js only ever asks Date for now(): the case moves it on with skew.ms)
      Uint8Array, JSON, Math, Date: { now: () => Date.now() + skew.ms }, encodeURIComponent, console,
    };
    sandbox.window = sandbox;
    sandbox.location = { search: "?ip=10.9.8.7", href: "file:///index.html" };
    vm.createContext(sandbox);
    vm.runInContext(fs.readFileSync(path.join(TIZEN, "setup.js"), "utf8"), sandbox, { filename: "setup.js" });
    vm.runInContext(fs.readFileSync(path.join(TIZEN, "launcher.js"), "utf8"), sandbox, { filename: "launcher.js" });
    const run = (js) => vm.runInContext(js, sandbox);
    // the look's own requests still held: answered as nothing there, and the ones that sets off, to its end
    const endLook = () => {
      for (let n = 0; n < 2000; n++) {
        const x = asked.find((a) => !a.over && /\/api\/find$/.test(a.url));
        if (!x) return;
        x.over = true; x.none();
      }
    };
    const findAt = (i) => asked.find((a) => !a.over && a.url === `http://10.9.8.${i}:8765/api/find`);
    const stormamp = (i) => { const x = findAt(i); x.over = true; x.answer(200, { app: "StormAmp", web: "" }); settle(); };
    // every /api/tvsetup/wait held, answered by say(url) (its [status, json]); how many there were (no more than `most`)
    const waits = (say, most) => {
      let n = 0;
      for (;;) {
        settle();
        const x = asked.find((a) => !a.over && a.url.indexOf("/api/tvsetup/wait") > 0);
        if (!x || n >= most) return n;
        n++; x.over = true; const [st, j] = say(x.url); x.answer(st, j);
      }
    };
    return { els, asked, run, endLook, stormamp, waits, settle, skew };
  };
  const out = {};
  // 1. Type the Address Instead, an address typed, then the look ends (and a StormAmp answers late)
  let p = page();
  out.looking = p.els.msg.textContent;
  p.stormamp(3);
  out.panel = !p.els.setup.hidden && !!p.run("setup && setup.code");
  p.els.typeAddr.onclick();
  p.els.addr.value = "http://10.9.8.50:8765";
  const before = { msg: p.els.msg.textContent, go: p.els.go.focused, type: p.els.typeAddr.focused };
  p.stormamp(5);
  p.endLook();
  out.typed = { msgBefore: before.msg, msg: p.els.msg.textContent, addr: p.els.addr.value, form: !p.els.form.hidden, panel: !p.els.setup.hidden,
    setup: !!p.run("setup"), moved: p.els.go.focused - before.go + p.els.typeAddr.focused - before.type };
  // 2. the same with nothing found at all (the other message)
  p = page();
  p.els.typeAddr.onclick();
  p.els.addr.value = "http://10.9.8.50:8765";
  p.endLook();
  out.typedNone = { msg: p.els.msg.textContent, addr: p.els.addr.value };
  // 3. connecting when the look ends
  p = page();
  p.run('connect("http://10.9.8.50:8765")');
  p.endLook();
  out.connecting = { form: !p.els.form.hidden, msg: p.els.msg.textContent, err: p.els.msg.className };
  // 4. a look of its own still says what it found (nothing: the address is asked for)
  p = page();
  p.endLook();
  out.none = { form: !p.els.form.hidden, msg: p.els.msg.textContent };
  // 5. Look Again while the first look's still going: only the newer one's answers count
  p = page();
  p.els.lookAgain.onclick();
  const old = p.asked.slice(0, 24);
  old.forEach((x) => { x.over = true; x.answer(200, { app: "StormAmp", web: "" }); });
  p.settle();
  out.again = { setup: !!p.run("setup") };
  p.stormamp(9);
  out.again.newer = p.run("setup && setup.servers.map(function (s) { return s.home; })");
  // 6. something that says "taken" whatever the code, on its own
  p = page();
  p.stormamp(3);
  out.taken = { waits: p.waits(() => [409, { taken: true }], 60) };
  // (30 Nov 2026: with nothing left to ask, the address isn't asked for until the look has ended)
  out.taken.early = !p.els.form.hidden;
  p.endLook();
  out.taken.form = !p.els.form.hidden; out.taken.setup = !!p.run("setup"); out.taken.msg = p.els.msg.textContent;
  // 7. ...and beside a real StormAmp: that one's still being set up with
  p = page();
  p.stormamp(3); p.stormamp(4);
  out.takenBeside = { waits: p.waits((u) => (u.indexOf("//10.9.8.3:") > 0 ? [409, { taken: true }] : [200, { ok: true, v: 2 }]), 60) };
  out.takenBeside.servers = p.run("setup && setup.servers.map(function (s) { return s.home; })");
  out.takenBeside.panel = !p.els.setup.hidden;
  // 8. a real one whose code another TV has, once: a new code, and it stays
  p = page();
  p.stormamp(3);
  const first = p.run("setup.code.id + setup.code.secret");
  let nth = 0;
  out.takenOnce = { waits: p.waits(() => (nth++ ? [200, { ok: true, v: 2 }] : [409, { taken: true }]), 60) };
  out.takenOnce.newCode = p.run("setup.code.id + setup.code.secret") !== first;
  out.takenOnce.servers = p.run("setup.servers.length");
  // 9. (30 Nov 2026) a StormAmp from before this way of setting up: it says "Not found" to the new ask. Said so,
  // once the look has ended; never asked the old way
  p = page();
  p.stormamp(3);
  out.oldServer = { waits: p.waits(() => [404, { error: "Not found" }], 60), early: !p.els.form.hidden };
  p.endLook();
  out.oldServer.msg = p.els.msg.textContent; out.oldServer.form = !p.els.form.hidden; out.oldServer.setup = !!p.run("setup");
  out.oldServer.oldWay = p.asked.filter((a) => /tvsetup/.test(a.url) && (/[?&]id=/.test(a.url) || !/[?&]v=2(&|$)/.test(a.url))).length;
  // 10. something that answers the search first and then turns the TV away, with the real StormAmp found later in
  // the same look: the look isn't cut short, and the real one is set up with
  p = page();
  p.stormamp(3);
  const firstCode = p.run("setup.code.id + setup.code.secret");
  p.waits(() => [404, { error: "Not found" }], 60);
  out.fakeFirst = { early: !p.els.form.hidden, panel: !p.els.setup.hidden };
  p.stormamp(20);
  out.fakeFirst.waits = p.waits(() => [200, { ok: true, v: 2 }], 60);
  p.endLook();
  out.fakeFirst.servers = p.run("setup && setup.servers.map(function (s) { return s.home; })");
  out.fakeFirst.form = !p.els.form.hidden; out.fakeFirst.sameCode = p.run("setup && setup.code.id + setup.code.secret") === firstCode;
  // 11. what each server found is told: a name of its own (made with the address it was found at), and no part of
  // the code
  p = page();
  p.stormamp(3); p.stormamp(4);
  const told = p.asked.filter((a) => a.url.indexOf("/api/tvsetup/wait") > 0).map((a) => a.url);
  const c11 = p.run("setup.code");
  out.names = { urls: told.length, differ: new Set(told.map((u) => /[?&]h=([0-9a-f]{32})(&|$)/.exec(u)[1])).size,
    code: told.some((u) => u.toUpperCase().indexOf(c11.id) > 0 && /[?&]id=/.test(u)) || told.some((u) => u.toUpperCase().indexOf(c11.secret) > 0) };
  // 12. (30 Nov 2026, the review) an answer that came from somewhere other than the address asked (the TV's
  // browser was sent on by a redirect): no answer at all, whatever it says. The same answer straight from the
  // address asked counts; so does one whose address is the same and only what follows the "?" is written differently
  p = page();
  let f = p.asked.find((a) => a.url === "http://10.9.8.3:8765/api/find");
  f.over = true; f.answer(200, { app: "StormAmp", web: "" }, "http://10.9.8.77:8765/api/tvsetup/wait?v=2&h=" + "f".repeat(32));
  p.settle();
  out.moved = { findCounted: !!p.run("setup") };
  p.stormamp(4); p.stormamp(5); p.stormamp(6);
  const w12 = (i) => p.asked.find((a) => !a.over && a.url.indexOf("//10.9.8." + i + ":8765/api/tvsetup/wait") > 0);
  let x12 = w12(4); x12.over = true; x12.answer(200, { ok: true, v: 2 }, "http://10.9.8.5:8765/api/tvsetup/wait?v=2&h=" + "f".repeat(32));
  x12 = w12(5); x12.over = true; x12.answer(200, { ok: true, v: 2 }, x12.url);
  x12 = w12(6); x12.over = true; x12.answer(200, { ok: true, v: 2 }, x12.url.split("?")[0].toUpperCase().replace("HTTP", "http") + "?v=2&written=differently");
  out.moved.ok = p.run("setup.servers.map(function (s) { return [s.home, s.ok]; })");
  out.moved.accept = p.asked.filter((a) => a.url.indexOf("/api/tvsetup/") > 0).map((a) => [a.url.split("/api/")[0], a.headers.Accept]);
  // 13. the small print: after a code's been up two minutes it says what to do if the phone won't take it; a new
  // code has the usual words back, for its own two minutes
  p = page();
  p.run('document.getElementById("setupHint").textContent = "No box?"');
  p.stormamp(3);
  const small = () => p.els.setupHint.textContent;
  out.hint = { first: small() };
  p.skew.ms += 119000; p.run("pollSetUp()"); out.hint.before = small();
  p.skew.ms += 2000; p.run("pollSetUp()"); out.hint.after = small();
  p.run("again()"); p.settle(); out.hint.newCode = small();
  p.skew.ms += 60000; p.run("pollSetUp()"); out.hint.newCodeSoon = small();
  p.skew.ms += 61000; p.run("pollSetUp()"); out.hint.newCodeLater = small();
  process.stdout.write(JSON.stringify(out));
  process.exit(0);
} else {
  console.error("units, launcher or late?");
  process.exit(2);
}
