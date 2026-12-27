// The Android app is window.StormAmpApp here. A copy of the app from before 26 Dec 2026 calls itself PlaylistsApp.
if (!window.StormAmpApp && window.PlaylistsApp) window.StormAmpApp = window.PlaylistsApp;

// The person's accent colour (app.js Accent keeps its style as ppe.accentCss), up before the loading
// screen shows, so the logo's bolt and "Amp" are already in their colour rather than changing from orange.
(function () {
  try {
    var css = localStorage.getItem("ppe.accent") && localStorage.getItem("ppe.accentCss");
    if (!css) return;
    var el = document.createElement("style");
    el.id = "accentStyle";
    el.textContent = css;
    document.head.appendChild(el);
  } catch (e) { /* (none kept: StormAmp's own orange till app.js) */ }
})();

// Before anything shows (index.html <head>). In the Android app the page sits between the
// status bar and the navigation bar, which are often different heights; Android's own launch
// screen centres the app's icon on the whole screen, so the loading screen's logo (#boot) is
// moved by half the difference to sit in the same place, rather than jumping up or down.
// The iPhone's home-screen app only: the page runs behind the status bar and home bar, in StormAmp's own colour
// (style.css html.ios-app keeps everything clear of them). Android, Windows and browser tabs aren't touched.
(function () {
  if (navigator.standalone !== true) return;
  document.documentElement.classList.add("ios-app");
  var vp = document.querySelector('meta[name="viewport"]');
  if (vp) vp.setAttribute("content", vp.getAttribute("content") + ", viewport-fit=cover");
})();
(function () {
  var app = window.StormAmpApp;
  if (!app || !app.bars) return;   // (a browser, or an older app)
  function place() {
    try {
      var b = JSON.parse(app.bars());
      document.documentElement.style.setProperty("--boot-shift", ((b.bottom || 0) - (b.top || 0)) / 2 + "px");
    } catch (e) { /* (left where it is) */ }
  }
  place();
  // (again if the page's size changes while it's showing: the bars came or went)
  window.addEventListener("resize", function again() {
    if (!document.getElementById("boot") && document.body) return window.removeEventListener("resize", again);
    place();
  });
})();

// Search boxes: a tap on the round "x" (drawn by style.css at the right-hand end while there's text)
// empties the box just as clearing it by hand would: an "input" event, so the results go back, and the
// box keeps the focus. One listener for the whole page, so boxes made later (dialogs, Books, Tidal) work too.
(function () {
  var ZONE = 28;   // px from the right-hand edge (style.css's padding-right)
  function onX(e) {
    var t = e.target;
    if (!t || t.tagName !== "INPUT" || t.type !== "search" || !t.value) return null;
    var r = t.getBoundingClientRect();
    return e.clientX >= r.right - ZONE && e.clientX <= r.right ? t : null;
  }
  document.addEventListener("click", function (e) {
    var t = onX(e);
    if (!t) return;
    e.preventDefault();
    t.value = "";
    t.classList.remove("sa-clr-hover");
    t.dispatchEvent(new Event("input", { bubbles: true }));
    t.dispatchEvent(new Event("search", { bubbles: true }));
    t.focus();
  }, true);
  document.addEventListener("mousemove", function (e) {
    var t = e.target;
    if (t && t.tagName === "INPUT" && t.type === "search") t.classList.toggle("sa-clr-hover", !!onX(e));
  }, { passive: true });
})();

// The Android app sends the screens' requests to the home address while it answers (HomeRoute.kt,
// 2026-11-15), the page staying open at the web address. Android doesn't show the app what a request
// sends (a POST's body), so it's handed over here first and named in an X-PPE-Body header. Only while
// the app says home is answering, and only bodies up to 8 MB (a bigger one goes to the web address as
// usual). A beacon (sent as the page closes) becomes a fetch that outlives the page, the same way.
(function () {
  var app = window.StormAmpApp;
  if (!app || !app.stashBody || !app.homeRoute || !window.fetch) return;   // (a browser, the Windows app, or an older app)
  var fetch0 = window.fetch.bind(window), LIMIT = 8 << 20;
  function b64(buf) {
    var u = new Uint8Array(buf), s = "", i;
    for (i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  }
  window.fetch = function (input, init) {
    var req;
    try {
      req = new Request(input, init);
      if (req.method === "GET" || req.method === "HEAD" || new URL(req.url).origin !== location.origin || !app.homeRoute()) req = null;
    } catch (e) { req = null; }
    if (!req) return fetch0(input, init);
    return req.clone().arrayBuffer().then(function (buf) {
      if (buf.byteLength > LIMIT) return fetch0(input, init);
      var h = new Headers(req.headers);
      h.set("X-PPE-Body", buf.byteLength ? app.stashBody(b64(buf)) : "none");
      return fetch0(req.url, { method: req.method, headers: h, credentials: req.credentials, cache: req.cache,
        redirect: req.redirect, signal: (init && init.signal) || req.signal, keepalive: req.keepalive });
    }, function () { return fetch0(input, init); });
  };
  if (navigator.sendBeacon) {
    var beacon0 = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function (url, data) {
      try {
        if (new URL(url, location.href).origin === location.origin && app.homeRoute()) {
          window.fetch(url, { method: "POST", body: data, keepalive: true, credentials: "same-origin" }).catch(function () {});
          return true;
        }
      } catch (e) { /* (as usual) */ }
      return beacon0(url, data);
    };
  }
})();
