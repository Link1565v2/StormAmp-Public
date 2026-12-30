"use strict";
// A StormAmp that has been moved to another computer (transfer.py): the transfer file being made, then where it is, and
// Use This One Again. Everything else on this server is off.
const $ = (s) => document.querySelector(s);
const size = (n) => n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`;
let drawn = "", sure = 0, waking = false;
function put(tag, text, more = {}) {
  const e = Object.assign(document.createElement(tag), { textContent: text, ...more });
  $("#body").append(e);
  return e;
}
function draw(s) {
  const k = JSON.stringify([s, sure > Date.now()]);
  if (k === drawn) return;
  drawn = k;
  $("#body").replaceChildren();
  if (s.stage === "making") {
    $("#title").textContent = "Making the transfer file";
    put("p", `${size(s.done)} of ${size(s.total)}. Keep this computer on.`);
    put("progress", "", { max: s.total || 1, value: s.done }).style.width = "100%";
    return;
  }
  $("#title").textContent = "StormAmp is asleep here";
  put("p", "It has moved to another computer, so nothing is playing or syncing from this one. Open StormAmp at its new address.");
  if (!s.owner) return;
  if (s.there) {
    put("p", `The transfer file (${size(s.bytes)}) is ${s.file}`);
    put("p", "").append(Object.assign(document.createElement("a"), { href: "/api/asleep/file", textContent: "Download It", className: "btn-link", download: "" }));
    put("p", "On the new computer: install StormAmp, open it, choose Bring StormAmp From Another Computer, and type the passphrase. Delete this file once you've moved.", { className: "muted small" });
  } else put("p", "The transfer file isn't here any more.", { className: "muted small" });
  if (s.locked?.length) put("p", `These saved sign-ins couldn't be read, so they'll need signing in again: ${s.locked.join(", ")}`, { className: "small" });
  put("p", "Changed your mind, or it didn't work? Turn StormAmp off on the new computer first: two would sync the same playlists twice. Some services may ask you to sign in again here.", { className: "muted small" });
  put("button", sure > Date.now() ? "Tap Again to Use This One" : "Use This One Again…", { type: "button", onclick: wake });
}
async function wake() {
  if (sure <= Date.now()) { sure = Date.now() + 6000; return look(); }
  try {
    const r = await fetch("/api/asleep", { method: "POST", headers: { "X-PPE": "1", "Content-Type": "application/json" }, body: '{"action":"wake"}' });
    if (!r.ok) throw new Error((await r.json()).error);
    waking = true;
    $("#title").textContent = "Waking StormAmp up";
    $("#body").replaceChildren();
    put("p", "This page opens it when it's ready…");
  } catch (e) { $("#err").textContent = e.message; $("#err").hidden = false; }
}
async function look() {
  try {
    const r = await fetch("/api/asleep", { cache: "no-store" });
    // (an ordinary StormAmp again: it was woken, or the file couldn't be made, which Move StormAmp then says)
    if (r.status === 401 || r.status === 404) { location.href = "/"; return; }
    if (r.ok && !waking) draw(await r.json());
  } catch {}            // (restarting)
}
look();
setInterval(look, 1500);
