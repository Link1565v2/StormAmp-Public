// StormAmp's TV app (index.html): connect to the StormAmp server and open its TV page.
"use strict";
// (no server built in: the first time, its address is typed. At Home and Away are the last
// http and https addresses it connected to, e.g. http://192.168.1.10:8765 and
// https://music.example.com)
function get(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } }
var msg = document.getElementById("msg"), form = document.getElementById("form"), addr = document.getElementById("addr"),
  splash = document.getElementById("splash");
function stored() { return get("server"); }
function exitApp() { try { tizen.application.getCurrentApplication().exit(); } catch (e) { /* (not on a TV) */ } }
try {
  tizen.tvinputdevice.registerKeyBatch(["MediaPlayPause", "MediaPlay", "MediaPause", "MediaStop", "MediaFastForward",
    "MediaRewind", "MediaTrackNext", "MediaTrackPrevious"]);
} catch (e) { /* (not on a TV) */ }

// Back from StormAmp's Home comes back here: then it's time to close
try {
  if (sessionStorage.getItem("opened")) { sessionStorage.removeItem("opened"); exitApp(); }
} catch (e) { /* */ }

function connect(url) {
  url = String(url || "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^\s\/]+$/.test(url)) { return ask("That isn't a server address (like http://192.168.1.10:8765)."); }
  msg.className = "msg"; msg.textContent = ""; form.hidden = true; splash.className = "splash";
  // (quiet for the first moment: usually it's connected before there's anything to say)
  var say = setTimeout(function () { msg.textContent = "Connecting to " + url + "…"; }, 1500);
  var done = false;
  var timer = setTimeout(function () { if (!done) { done = true; clearTimeout(say); ask("No answer from " + url + "."); } }, 10000);
  // (any answer will do: the app's page can't read another site's, but it gets one if the server's up)
  fetch(url + "/api/session", { mode: "no-cors", cache: "no-store" }).then(function () {
    if (done) return;
    done = true; clearTimeout(timer); clearTimeout(say);
    try { localStorage.setItem("server", url); localStorage.setItem(/^https:/.test(url) ? "away" : "home", url); sessionStorage.setItem("opened", "1"); } catch (e) { /* */ }
    location.href = url + "/tv.html";
  }, function () {
    if (done) return;
    done = true; clearTimeout(timer); clearTimeout(say);
    ask("Couldn't reach " + url + ".");
  });
}
function ask(why) {
  var any = false;
  [].forEach.call(document.querySelectorAll(".pick"), function (b) {
    var u = get(b.getAttribute("data-kind"));
    b.setAttribute("data-url", u); b.hidden = !u; if (u) any = true;
  });
  msg.className = "msg err"; msg.textContent = why + (any ? " Check the address, or choose At Home or Away." : "");
  splash.className = "splash asking";
  addr.value = stored();
  form.hidden = false;
  document.getElementById("go").focus();
}
document.getElementById("go").onclick = function () { connect(addr.value); };
[].forEach.call(document.querySelectorAll(".pick"), function (b) { b.onclick = function () { connect(b.getAttribute("data-url")); }; });
// the remote's arrows move between the address and the buttons
document.addEventListener("keydown", function (ev) {
  if (ev.keyCode === 10009) { ev.preventDefault(); return exitApp(); }
  if (form.hidden) return;
  var order = [addr, document.getElementById("go")].concat([].slice.call(document.querySelectorAll(".pick")).filter(function (b) { return !b.hidden; }));
  var i = order.indexOf(document.activeElement);
  if (ev.keyCode === 40 && i === 0) { ev.preventDefault(); order[1].focus(); }
  else if (ev.keyCode === 38 && i > 0) { ev.preventDefault(); addr.focus(); }
  else if (ev.keyCode === 39 && i > 0 && i < order.length - 1) { ev.preventDefault(); order[i + 1].focus(); }
  else if (ev.keyCode === 37 && i > 1) { ev.preventDefault(); order[i - 1].focus(); }
});
if (stored()) connect(stored()); else ask("Type your StormAmp server's address.");
