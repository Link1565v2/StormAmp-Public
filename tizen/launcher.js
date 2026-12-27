// StormAmp's TV app (index.html): connect to the StormAmp server and open its TV page.
"use strict";
// (no server built in: the first time, it looks for StormAmp on the home network (find) and is set
// up from a phone (setUp, 27 Nov 2026), and only if that finds nothing is its address typed. The
// addresses it has connected to, or was set up with, are kept to choose from: Saved Servers, 23 Dec 2026)
function get(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } }
var msg = document.getElementById("msg"), form = document.getElementById("form"), addr = document.getElementById("addr"),
  splash = document.getElementById("splash");
function stored() { return get("server"); }
function exitApp() { try { tizen.application.getCurrentApplication().exit(); } catch (e) { /* (not on a TV) */ } }
try {
  tizen.tvinputdevice.registerKeyBatch(["MediaPlayPause", "MediaPlay", "MediaPause", "MediaStop", "MediaFastForward",
    "MediaRewind", "MediaTrackNext", "MediaTrackPrevious"]);
} catch (e) { /* (not on a TV) */ }

// ---- the servers used before, the last used first (Saved Servers, 23 Dec 2026: At Home and Away were the last http
// and https ones, which is no help with two servers). Only addresses: each server's page keeps its own sign-ins.
var MAX_SAVED = 6, forgetting = false;
function isAddress(u) { return typeof u === "string" && /^https?:\/\/[^\s\/]+$/.test(u); }
function saved() {
  var l = null;
  try { l = JSON.parse(get("servers") || "null"); } catch (e) { /* */ }
  if (!l || !l.filter) l = [get("server"), get("home"), get("away")];      // (from before there was a list)
  return l.filter(function (u, i) { return isAddress(u) && l.indexOf(u) === i; }).slice(0, MAX_SAVED);
}
function keep(l) { try { localStorage.setItem("servers", JSON.stringify(l.slice(0, MAX_SAVED))); } catch (e) { /* */ } }
function remember(url) { keep([url].concat(saved().filter(function (u) { return u !== url; }))); }

// ---- Change Server, on StormAmp's own page (static/tv.js): it can't hand this page anything (another site's), so
// what it comes back to says which was meant. Two steps are left behind: this page as #app, and before it, as #change.
// Back from StormAmp's Home comes back one, to #app: then it's time to close. Change Server comes back two.
// (An Android TV opens this page at ?change=<the server in use>#change instead: MainActivity.kt)
var changing = /^#change/.test(location.hash || "");
try {
  if (sessionStorage.getItem("opened")) { sessionStorage.removeItem("opened"); if (!changing) exitApp(); }
} catch (e) { /* */ }
try {
  var inUse = /[?&]change=([^&]+)/.exec(location.search || "");
  if (changing && inUse && isAddress(decodeURIComponent(inUse[1]))) { remember(decodeURIComponent(inUse[1])); localStorage.setItem("server", decodeURIComponent(inUse[1])); }
} catch (e) { /* */ }
// StormAmp's page at `url`, told that this app can change server (once the two steps are there to come back to)
function openTv(url, hash) {
  try {
    sessionStorage.setItem("opened", "1");
    history.replaceState(null, "", "#change"); history.pushState(null, "", "#app");
    hash = (hash ? hash + "&" : "#") + "tvapp=2";
    if (lid) hash += "&tvlid=" + lid;                      // (for the splash's colour next time)
  } catch (e) { /* (then its page has no Change Server) */ }
  location.href = url + "/tv.html" + (hash || "");
}

// ---- the splash in the accent colour of whoever last listened on this TV (27 Dec 2026). StormAmp's page can't hand
// this one anything (another site's), so this app makes an id of its own (lid), hands it to the page (#tvlid=), which
// tells the server who's listening under it, and asks the server for that person's colour by it (/api/tvlook, app.py
// and tvlook.py), keeping it for the next start. paint: as static/tvaccent.js's tvAccent (the same colours), on
// launcher.css's variables. StormAmp's own amber, or none: the splash as it is.
var lid = get("lid");
if (!/^[0-9a-f]{32}$/.test(lid)) {
  try {
    var rnd = new Uint8Array(16);
    crypto.getRandomValues(rnd);
    lid = Array.prototype.map.call(rnd, function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
    localStorage.setItem("lid", lid);
  } catch (e) { lid = ""; }
}
function paint(hex) {
  var root = document.documentElement.style, ps = ["--accent", "--accent-ink", "--logo", "--glow", "--glow0", "--splash1", "--splash2"];
  var mine = typeof hex === "string" && /^#[0-9a-f]{6}$/i.test(hex) && hex.toLowerCase() !== "#e5a00d";
  if (!mine) {
    ps.forEach(function (p) { root.removeProperty(p); });
    return;
  }
  var c = [1, 3, 5].map(function (i) { return parseInt(hex.slice(i, i + 2), 16); }), bg = [18, 18, 17];
  function lum(v) {
    var l = v.map(function (x) { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); });
    return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
  }
  function contrast(a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  function hx(v) { return "#" + v.map(function (x) { return ("0" + Math.round(x).toString(16)).slice(-2); }).join(""); }
  for (var i = 0; i < 25 && contrast(c, bg) < 3; i++) c = c.map(function (x) { return x + (255 - x) * 0.08; });
  var hi = Math.max.apply(null, c), grey = hi - Math.min.apply(null, c) < 0.25 * Math.max(hi, 1);
  root.setProperty("--accent", hx(c));
  root.setProperty("--accent-ink", contrast(c, [255, 255, 255]) >= 3 ? "#ffffff" : "#141414");
  if (grey && contrast(c, [240, 239, 234]) < 1.6) root.removeProperty("--logo");
  else root.setProperty("--logo", hx(c));
  // the splash: its glow, and the warm middle of its background, tinted with the colour as it is (not lightened)
  var o = [1, 3, 5].map(function (i) { return parseInt(hex.slice(i, i + 2), 16); }), rgb = o.join(", ");
  function tint(f) { return hx(o.map(function (x, k) { return bg[k] + (x - bg[k]) * f; })); }
  root.setProperty("--glow", "rgba(" + rgb + ", .16)");
  root.setProperty("--glow0", "rgba(" + rgb + ", 0)");
  root.setProperty("--splash1", tint(0.12));
  root.setProperty("--splash2", tint(0.04));
}
try { paint(get("accent")); } catch (e) { /* (the colour never stops it starting) */ }
function askColour(url) {
  if (!lid || typeof fetch !== "function") return;
  fetch(url + "/api/tvlook?id=" + lid, { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
    if (!j) return;                                         // (an older StormAmp, without it: as it was)
    var c = typeof j.accent === "string" && /^#[0-9a-f]{6}$/i.test(j.accent) ? j.accent : "";
    try { c ? localStorage.setItem("accent", c) : localStorage.removeItem("accent"); } catch (e) { /* */ }
    try { paint(c); } catch (e) { /* */ }
  }, function () { /* (no answer: next time) */ });
}

// Which look (or connect, or Type the Address Instead) is the latest: a look's answers that come after
// something newer has started are left alone (they showed its message, emptied the address being typed
// and moved the remote off it)
var turn = 0;
function connect(url) {
  turn++;
  stopSetUp();
  url = String(url || "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^\s\/]+$/.test(url)) { return ask("That isn't a server address (like 192.168.1.10:8765)."); }
  msg.className = "msg"; msg.textContent = ""; form.hidden = true; splash.className = "splash";
  // (quiet for the first moment: usually it's connected before there's anything to say)
  var say = setTimeout(function () { msg.textContent = "Connecting to " + url + "…"; }, 1500);
  askColour(url);
  var done = false;
  var timer = setTimeout(function () { if (!done) { done = true; clearTimeout(say); ask("No answer from " + url + "."); } }, 10000);
  // (any answer will do: the app's page can't read another site's, but it gets one if the server's up)
  fetch(url + "/api/session", { mode: "no-cors", cache: "no-store" }).then(function () {
    if (done) return;
    done = true; clearTimeout(timer); clearTimeout(say);
    remember(url);
    try { localStorage.setItem("server", url); } catch (e) { /* */ }
    openTv(url);
  }, function () {
    if (done) return;
    done = true; clearTimeout(timer); clearTimeout(say);
    ask("Couldn't reach " + url + ".");
  });
}
// ---- looking for StormAmp on the home network: every address on the TV's own network (its
// /24) asked for the server's /api/find (app.py), a couple of dozen at a time. Each that answers
// gives a home address, and its web address (the server's public name, if it has one). None of
// them is trusted for that (audit 2026-11-27, M15: the first to answer was): setUp has the one
// that's really yours prove it, at the address it was found at.
var PORT = 8765;
function ownIp() {
  var m = /[?&]ip=([\d.]+)/.exec(location.search);              // (for trying it out in a browser)
  if (m) return m[1];
  try { return webapis.network.getIp() || null; } catch (e) { return null; }
}
function find(found, done) {
  var ip = ownIp();
  if (!ip || !/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return done(0);
  var net = ip.replace(/\.\d+$/, ""), next = 1, busy = 0, over = false, count = 0;
  function finish() { if (!over) { over = true; done(count); } }
  function one(i) {
    var x = new XMLHttpRequest(), base = "http://" + net + "." + i + ":" + PORT;
    busy++;
    x.open("GET", base + "/api/find");
    x.timeout = 1500;
    x.onload = function () {
      var j = null;
      if (!moved(x, base + "/api/find")) try { j = JSON.parse(x.responseText); } catch (e) { /* */ }
      if (j && j.app === "StormAmp" && !over) {
        var web = String(j.web || "").replace(/\/+$/, "");
        count++; found({ home: base, web: /^https:\/\/[^\s\/]+$/.test(web) ? web : "" });
      }
      more();
    };
    x.onerror = x.ontimeout = more;
    try { x.send(); } catch (e) { more(); }
  }
  function more() {
    busy--;
    if (over) return;
    if (next <= 254) one(next++);
    else if (busy === 0) finish();
  }
  for (var k = 0; k < 24 && next <= 254; k++) one(next++);
}
// (looking: a look is still going. Whatever stops being asked meanwhile, the look goes on to its end: the
// real StormAmp may be the next to answer, and something that answered first mustn't be able to cut it short)
var looking = false, noCode = false;
function look() {
  var mine = ++turn;
  stopSetUp();
  form.hidden = true; splash.className = "splash";
  msg.className = "msg"; msg.textContent = "Looking for StormAmp on your network…";
  var any = false;
  looking = true; noCode = false; gaveUp = "";
  find(function (f) { if (mine !== turn) return; any = true; setUp(f); }, function () {
    if (mine !== turn) return;
    looking = false;
    if (!any) ask("StormAmp wasn't found on this network (it looks for port " + PORT + "). Type its address.");
    else if (noCode) ask("This TV can't make a code to set up from a phone. Type StormAmp's address.");
    else if (!setup || !setup.servers.length) { turn++; stopSetUp(); ask(gaveUp || CANT); }
  });
}

// ---- set up from a phone (audit 2026-11-27, M15: app.py TV_CODE_CHARS says how). The TV shows a
// code (ABC-DEF-GHJ) and a QR code; it tells each StormAmp it found that a TV's waiting; a phone
// signed in to StormAmp has a box pop up for the code, or it's typed in at Settings › Devices ›
// Set Up a TV, or the QR code opens the Android app at it. The server that was given it proves it
// (done), the TV shows it has it too and gets a one-time ticket (ticket), and its page there signs
// in with that (tv.js).
// Since 30 Nov 2026 (audit 2026-11-30, finding 10: something on the network that answered the search
// first could pass everything on to the real StormAmp, keep the ticket, and be kept as this TV's
// server): no part of the code is sent to anything. It's made into a key (TvSetup.key), and each
// server found is told a name made from the key AND that server's own address (handle), so what one
// is told is no use at another. Everything signed after that names the address this TV is talking
// to (where), and the real StormAmp only ever signs its own: a proof passed on from somewhere else
// doesn't fit. A StormAmp with two addresses on this network is found twice and asked at both, each
// under its own name: the code typed on the phone fits both, whichever is asked next proves it, and
// that address is the one this TV keeps as its server. The ticket comes sealed with the key. There is no older way to fall back to: a
// StormAmp from before this can't set a TV up from a phone (outdated), and says so.
var setup = null, setupPanel = document.getElementById("setup");
var CANT = "This TV couldn't be set up from a phone just now. Type StormAmp's address.";
var OLD = "The StormAmp on this network is an older version, which can't set this TV up from a phone. Update StormAmp on its computer, or type its address.";
var gaveUp = "";                    // (why the last server stopped being asked, for when none is left)
function where(s) { return s.home.replace(/^https?:\/\//, ""); }      // (192.168.1.10:8765, as the server sees itself)
function setUp(f) {
  if (!setup) {
    var code = window.TvSetup && TvSetup.newCode();
    if (!code) { noCode = true; return; }   // (no safe random numbers on this TV: the address is typed, as before)
    var me = setup = { code: code, key: "", servers: [], timer: null, at: Date.now() };
    showSetUp();
    setup.timer = setInterval(pollSetUp, 2000);
    // (the key takes a moment, a little at a time: the code's on the screen meanwhile, and the servers
    // found are told once it's ready)
    TvSetup.key(code.id + code.secret, function (k) {
      if (setup !== me) return;
      me.key = k;
      me.servers.slice().forEach(announce);
    });
  }
  for (var i = 0; i < setup.servers.length; i++) if (setup.servers[i].home === f.home) return;
  var s = { home: f.home, web: f.web, said: 0, busy: false, ok: false, h: "" };
  setup.servers.push(s);
  if (setup.key) announce(s);
}
function stopSetUp() {
  if (setup) clearInterval(setup.timer);
  setup = null;
  if (setupPanel) setupPanel.hidden = true;
}
function again() {                  // (a new code, for the same servers)
  var servers = setup ? setup.servers : [];
  stopSetUp();
  servers.forEach(setUp);
}
function showSetUp() {
  form.hidden = true; splash.className = "splash asking";
  msg.className = "msg"; msg.textContent = "";
  document.getElementById("setupCode").textContent = setup.code.shown;
  var qr = document.getElementById("setupQr");
  qr.hidden = !TvSetup.draw(qr, "stormamp://link/tvsetup/" + setup.code.id + setup.code.secret);
  setupPanel.hidden = false;
  // (a new code: its two minutes start now, with the usual small print back)
  var p = document.getElementById("setupHint");
  if (p && usual === null) usual = p.textContent;
  if (p && usual !== null) p.textContent = usual;
  shownAt = Date.now();
  document.getElementById("typeAddr").focus();
}
// A code's been up for two minutes and nothing has set this TV up. Usually nobody has typed it yet; but
// where StormAmp is reached at an address that isn't its own (in Docker, or behind a forwarded port: see
// app.py _tv_own) a typed code is never taken, and neither end can tell. So the small print changes to say
// what to do then.
var shownAt = 0, usual = null;      // (when this code went up; the small print as the page has it)
function hint() {
  var p = document.getElementById("setupHint");
  if (p && shownAt && Date.now() - shownAt > 120000)
    p.textContent = "Typed the code, and the phone says no TV is showing it? Choose Type the Address Instead, and type StormAmp's address.";
}
// An answer that came from somewhere other than the address asked: whatever was asked said "ask over
// there instead" (a redirect), and the TV's browser went without a word. A StormAmp never does that, so
// it counts as no answer at all (30 Nov 2026: something that answered the search could send the TV's
// asks on to the real StormAmp that way, to push the TV out of its place there. The server leaves such
// an ask alone too: getJson says, in a header that goes with the ask wherever it's sent, which address
// it was meant for.) responseURL is there on these TVs (Chrome 63); where it isn't, there's no telling.
// (the address and the path are compared, not what follows the "?": browsers differ in how they write
// that back, and a different server or a different question is what matters)
function moved(x, url) {
  var front = function (u) { return String(u).split("#")[0].split("?")[0].toLowerCase(); };
  return typeof x.responseURL === "string" && x.responseURL !== "" && front(x.responseURL) !== front(url);
}
function getJson(url, done) {       // (a GET: its status and JSON, or 0 and null)
  var x = new XMLHttpRequest(), to = /^https?:\/\/([^\/]+)/.exec(url);
  x.open("GET", url);
  // (the address this is meant for, as 192.168.1.10_8765: app.py _tv_meant. Accept is a header a page may
  // set freely, and none of these characters has the browser ask the server's leave first)
  try { x.setRequestHeader("Accept", "application/json;tv-to=" + (to ? to[1] : "").replace(":", "_")); } catch (e) { /* */ }
  x.timeout = 4000;
  x.onload = function () {
    if (moved(x, url)) return done(0, null);
    var j = null; try { j = JSON.parse(x.responseText); } catch (e) { /* */ } done(x.status, j);
  };
  x.onerror = x.ontimeout = function () { done(0, null); };
  try { x.send(); } catch (e) { done(0, null); }
}
function handle(s) { return TvSetup.hmac(setup.key, "wait|" + where(s)).slice(0, 32); }
function announce(s) {
  var me = setup;
  if (!me || !me.key) return;
  s.said = Date.now();
  s.h = s.h || handle(s);
  getJson(s.home + "/api/tvsetup/wait?v=2&h=" + s.h + "&name=" + encodeURIComponent(tvName()), function (st, j) {
    if (setup !== me) return;
    if (st === 200 && j && j.ok === true && j.v === 2) { s.ok = true; return; }
    if (st === 409 && j && j.taken) return taken(s);           // (its name's in use there: a new code)
    if (st === 0 || st === 429 || st >= 500) return;           // (no answer, or busy: asked again in half a minute)
    // (anything else isn't a StormAmp that knows this way of setting up: one from before 30 Nov 2026
    // says "Not found". It isn't asked the old way instead)
    outdated(s);
  });
}
// (a new code at most three times a minute: something that says "taken" whatever the code had the TV
// making codes and asking again without a pause. After that it's left out, until Look Again)
var takenAt = [];
function taken(s) {
  var now = Date.now();
  takenAt = takenAt.filter(function (t) { return now - t < 60000; });
  if (takenAt.length < 3) { takenAt.push(now); return again(); }
  drop(s, CANT);
}
function outdated(s) { drop(s, OLD); }
// No longer asked, until Look Again. With none left, the address is typed: but not before the look has
// ended (look says so then), or the first thing to answer could have the search stopped before the
// real StormAmp was found.
function drop(s, why) {
  setup.servers = setup.servers.filter(function (x) { return x !== s; });
  gaveUp = why === OLD || !gaveUp ? why : gaveUp;
  if (!setup.servers.length && !looking) { turn++; stopSetUp(); ask(gaveUp); }
}
function tvName() {
  try { var t = webapis.tvName && webapis.tvName(); if (t) return t; } catch (e) { /* (the Android TV app's own: MainActivity.kt) */ }
  try { var m = webapis.productinfo.getRealModel(); if (m) return "Samsung TV " + m; } catch (e) { /* */ }
  return "Samsung TV";
}
function pollSetUp() {
  if (!setup) return;
  hint();
  if (Date.now() - setup.at > 14 * 60 * 1000) return again();   // (a fresh code before the server forgets it)
  var me = setup;
  if (!me.key) return;              // (the code's key isn't ready yet: nothing's been told to anything)
  me.servers.slice().forEach(function (s) {
    if (s.busy) return;
    if (Date.now() - s.said > 30000) announce(s);
    if (!s.ok) return;              // (it hasn't said it knows this TV's waiting)
    var n = TvSetup.nonce();
    if (!n) return;
    // (what's signed names the address this TV is asking, and its name there: see setUp)
    var at = where(s) + "|" + s.h;
    s.busy = true;
    getJson(s.home + "/api/tvsetup/done?v=2&h=" + s.h + "&n=" + n, function (st, j) {
      s.busy = false;
      // (sn: the server's own number for this typing-in of the code. Both ends sign it from here on,
      // so nothing overheard in one set-up is any use in another)
      if (setup !== me || !j || !j.proof || !/^[0-9a-f]{32}$/.test(String(j.sn))) return;
      // (not signed with this TV's code, for this address: not a StormAmp that was given the code, or
      // one's proof passed on by something else. It gets nothing more)
      if (!TvSetup.same(j.proof, TvSetup.hmac(me.key, "server|" + at + "|" + n + "|" + j.sn))) return;
      var n2 = TvSetup.nonce();
      if (!n2) return;
      var nn = n2 + "|" + j.sn;
      s.busy = true;
      getJson(s.home + "/api/tvsetup/ticket?v=2&h=" + s.h + "&n=" + n2 + "&auth=" + TvSetup.hmac(me.key, "tv|" + at + "|" + nn), function (st2, t) {
        s.busy = false;
        if (setup !== me || !t || typeof t.sealed !== "string") return;
        // (the ticket comes sealed: signed as this address's answer to this ask, and opened with the code's key)
        if (!TvSetup.same(t.tag, TvSetup.hmac(me.key, "sealed|" + at + "|" + nn + "|" + t.sealed))) return;
        var ticket = TvSetup.open(t.sealed, TvSetup.hmac(me.key, "seal|" + at + "|" + nn));
        if (!ticket || !/^[A-Za-z0-9_-]{20,64}$/.test(ticket)) return;
        stopSetUp();
        splash.className = "splash";
        msg.textContent = "Set up. Opening StormAmp…";
        if (s.web) remember(s.web);
        remember(s.home);
        try { localStorage.setItem("server", s.home); } catch (e) { /* */ }
        openTv(s.home, "#tvsetup=" + ticket);
      });
    });
  });
}

// The address: http:// or https:// on the button before the box (OK swaps them), then the rest typed. One typed or
// pasted whole has its http:// or https:// moved onto the button (23 Dec 2026, the user's ask). The port has its own
// box, which can be left empty; one typed after the name goes there when the address is next put in the boxes
var portBox = document.getElementById("addrPort"), PORT_AT = /^([^\/?#]*[^:\/?#]):(\d{1,5})$/;
var sch = document.getElementById("addrSch"), SCH = /^\s*(https?):\/\//i;
var typedLast = null;                   // (what was in the box when Connect or Find on Network was pressed: given back if it fails)
function setAddr(v) {
  var m = SCH.exec(v || "");
  if (m) sch.textContent = m[1].toLowerCase() + "://";
  var r = String(v || "").replace(SCH, ""), p = PORT_AT.exec(r);
  addr.value = p ? p[1] : r;
  portBox.value = p ? p[2] : "";
}
function typedAddr() {
  var r = addr.value.trim().replace(SCH, "").replace(/\/+$/, "");
  var p = PORT_AT.exec(r), n = String(portBox.value || "").replace(/\D/g, "");
  return r ? sch.textContent + (n ? (p ? p[1] : r) + ":" + n : r) : "";
}
sch.onclick = function () { sch.textContent = sch.textContent === "https://" ? "http://" : "https://"; };
addr.oninput = function () {
  var m = SCH.exec(addr.value);
  if (m) { sch.textContent = m[1].toLowerCase() + "://"; addr.value = addr.value.replace(SCH, ""); }
};
// (`calm`: nothing's wrong, it's Change Server. The box: as it was typed, if something typed didn't work; never the
// saved address over it)
function ask(why, calm) {
  forgetting = false;
  showSaved();
  msg.className = calm ? "msg" : "msg err";
  msg.textContent = why + (!calm && saved().length ? " Check the address, or choose a saved server." : "");
  splash.className = "splash asking";
  setAddr(typedLast != null ? typedLast : stored());
  form.hidden = false;
  document.getElementById("go").focus();
}
// The saved servers as buttons: OK opens one; after Forget One…, OK takes it off the list
var savedBox = document.getElementById("saved");
function showSaved() {
  var l = saved(), now = stored();
  function esc(s) { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"); }
  if (!l.length) forgetting = false;
  savedBox.hidden = !l.length;
  savedBox.innerHTML = l.map(function (u) {
    return '<button class="pick' + (forgetting ? " forget" : "") + '" data-url="' + esc(u) + '">' + (forgetting ? "\u2715 " : changing && u === now ? "\u2713 " : "") + esc(u.replace(/^https?:\/\//, "")) + "</button>";
  }).join("") + '<button class="quiet" id="forget">' + (forgetting ? "Done" : "Forget One\u2026") + "</button>";
}
function picks() { return [].slice.call(document.querySelectorAll("#saved button")); }
savedBox.onclick = function (ev) {
  var b = ev.target, u = b.getAttribute("data-url"), i = picks().indexOf(b);
  if (u && !forgetting) { typedLast = u; return connect(u); }
  if (u) keep(saved().filter(function (x) { return x !== u; })); else if (b.id === "forget") forgetting = !forgetting; else return;
  showSaved();
  var p = picks();
  if (p.length) p[u ? Math.min(i, p.length - 1) : forgetting ? 0 : p.length - 1].focus(); else addr.focus();
};
document.getElementById("go").onclick = function () { typedLast = typedAddr(); connect(typedLast); };
document.getElementById("find").onclick = function () { typedLast = typedAddr(); look(); };
document.getElementById("typeAddr").onclick = function () { turn++; stopSetUp(); ask("Type StormAmp's address."); };
document.getElementById("lookAgain").onclick = look;
// Back while changing server: to the one in use, as it was
function backToServer() {
  if (!changing || !stored()) return false;
  connect(stored());
  return true;
}
window.ppeBack = backToServer;                  // (the Android TV app's Back asks this)
// the remote's arrows move between the address and the buttons
document.addEventListener("keydown", function (ev) {
  if (ev.keyCode === 10009) { ev.preventDefault(); if (!form.hidden && backToServer()) return; return exitApp(); }
  if (form.hidden) {
    // (setting up from a phone: the arrows between its two buttons)
    if (setup && (ev.keyCode === 37 || ev.keyCode === 39)) {
      var b = [document.getElementById("typeAddr"), document.getElementById("lookAgain")], at = b.indexOf(document.activeElement);
      ev.preventDefault(); b[at === 0 ? 1 : 0].focus();
    }
    return;
  }
  // (three rows: the saved servers, the address, its buttons)
  var rows = [picks(), [sch, addr, portBox], [document.getElementById("go"), document.getElementById("find")]].filter(function (r) { return r.length; });
  var y = -1, x = -1;
  rows.forEach(function (r, n) { var at = r.indexOf(document.activeElement); if (at >= 0) { y = n; x = at; } });
  var to = null, k = ev.keyCode;
  if (y < 0) { if (k >= 37 && k <= 40) to = rows[0][0]; }
  else if (k === 38 || k === 40) to = (rows[k === 38 ? y - 1 : y + 1] || [])[0];
  else if (k === 37 || k === 39) {
    // (in a box the arrows move through the text: left at its start or right at its end goes to the one beside it)
    var box = document.activeElement === addr || document.activeElement === portBox ? document.activeElement : null;
    if (!box || (k === 37 ? !box.selectionEnd : box.selectionStart === box.value.length)) to = rows[y][k === 37 ? x - 1 : x + 1];
  }
  if (to) { ev.preventDefault(); to.focus(); }
});
if (changing) {
  ask("Choose a StormAmp server, or type its address. Back returns to the one in use.", true);
  var others = picks().filter(function (b) { return b.getAttribute("data-url") && b.getAttribute("data-url") !== stored(); });
  if (others.length) others[0].focus();
} else if (stored()) connect(stored()); else look();
