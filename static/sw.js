"use strict";
// Keeps a copy of the app itself so it opens without a connection (downloads are in
// IndexedDB, see offline.js). Always tries the network first, so updates show up at once.
// API calls are never cached here.
const CACHE = "ppe-shell-1378";
const SHELL = ["/", "/style.css", "/boot.js", "/shuffle.js", "/queuefill.js", "/textfold.js", "/pagehead.js", "/app.js", "/player.js", "/editinfo.js", "/movepage.js", "/eq.js", "/native.js", "/local.js", "/playfrom.js", "/cast.js", "/remote.js", "/party.js", "/tidal.js", "/toptracks.js", "/tidalback.js", "/plsync.js", "/tidalpay.js", "/netfolder.js", "/foryou.js", "/recent.js", "/books.js", "/reader.js", "/vendor/jszip.min.js", "/vendor/epub.min.js", "/offline.js", "/activity.js", "/dupes.js", "/deleted.js", "/genres.js", "/vizpick.js", "/vizpanel.js", "/viz.js", "/fullctl.js", "/mv.js", "/mvdl.js", "/ytvideo.js", "/ytmfind.js", "/artistfind.js", "/multisel.js", "/recognise.js", "/vizqual.js", "/vizset.js", "/viztheme.js", "/vizshapes.js", "/vizflow.js", "/vizmesh.js", "/vizvapor.js", "/vizpsalm.js", "/vizmaze.js", "/vizaqua.js", "/vizbounce.js", "/vizslice.js", "/vizgazer.js", "/bounce-dvd.png", "/bounce-dvdaudio.png", "/bounce-bluray.png", "/bounce-cd.png", "/bounce-windows.png", "/bounce-windows98.png", "/bounce-windows95.png", "/bounce-windowsxp.png", "/bounce-windowsxp-flag.png", "/bounce-enron.png", "/bounce-apple.png", "/aqua-reef.webp", "/aqua-fish.webp", "/aqua-reef-mask.png", "/aqua-city-far.webp", "/aqua-city-near.webp", "/aqua-life.webp", "/aqua-blue.webp", "/aqua-blue-mask.png", "/aqua-turq.webp", "/aqua-turq-mask.png", "/vizscene.js", "/stormpics.js", "/stormpicsui.js", "/storm-night.webp", "/storm-hyrule.webp", "/storm-bliss.webp", "/storm-ruins.webp", "/storm-termina.webp", "/storm-yuri.webp", "/storm-allied.webp", "/storm-soviet.webp", "/storm-doom.webp", "/storm-kiss.webp", "/storm-lp.webp", "/storm-xmas.webp", "/storm-vegeta.webp", "/storm-capsule.webp", "/storm-cell.webp", "/storm-namek.webp", "/storm-kai.webp", "/storm-deftones.webp", "/storm-tdg.webp", "/storm-halo.webp", "/storm-mario.webp", "/storm-sonic.webp", "/storm-sims.webp", "/storm-rangers.webp", "/storm-uluru.webp", "/storm-halloween.webp", "/storm-aoe.webp", "/storm-bliss-xmas.webp", "/storm-hyrule-xmas.webp", "/storm-yuri-xmas.webp", "/storm-allied-xmas.webp", "/storm-soviet-xmas.webp", "/storm-doom-xmas.webp", "/storm-kiss-xmas.webp", "/storm-lp-xmas.webp", "/storm-capsule-xmas.webp", "/storm-cell-xmas.webp", "/storm-deftones-xmas.webp", "/storm-mario-xmas.webp", "/storm-uluru-xmas.webp", "/storm-halloween-xmas.webp", "/storm-aoe-xmas.webp", "/storm-hogwarts.webp", "/storm-hogwarts-xmas.webp", "/storm-ganon.webp", "/storm-ganon-xmas.webp", "/storm-grave.webp", "/storm-grave-xmas.webp", "/storm-plaza.webp", "/storm-plaza-xmas.webp", "/storm-delfino.webp", "/storm-delfino-xmas.webp", "/storm-brisbane.webp", "/storm-brisbane-xmas.webp", "/storm-perth.webp", "/storm-perth-xmas.webp", "/storm-adelaide.webp", "/storm-adelaide-xmas.webp", "/storm-sydney.webp", "/storm-sydney-xmas.webp", "/storm-melbourne.webp", "/storm-melbourne-xmas.webp", "/storm-ute.webp", "/storm-ute-xmas.webp", "/storm-goldcoast.webp", "/storm-goldcoast-xmas.webp", "/storm-goldcoast-sea.webp", "/storm-goldcoast-xmas-sea.webp", "/storm-kiss-fx.webp", "/storm-kiss-xmas-fx.webp", "/storm-trunks.webp", "/storm-trunks-xmas.webp", "/storm-oceanview.webp", "/storm-oceanview-xmas.webp", "/storm-stark.webp", "/storm-stark-xmas.webp", "/storm-mansion.webp", "/storm-mansion-xmas.webp", "/storm-tiberium.webp", "/storm-tiberium-xmas.webp", "/storm-dominator.webp", "/storm-dominator-xmas.webp", "/storm-weather.webp", "/storm-weather-xmas.webp", "/storm-nuke.webp", "/storm-nuke-xmas.webp", "/storm-grove.webp", "/storm-grove-xmas.webp", "/storm-terminav.webp", "/storm-terminav-xmas.webp", "/storm-whoville.webp", "/storm-crumpit.webp", "/storm-singapore.webp", "/storm-singapore-xmas.webp", "/storm-fourthwing.webp", "/storm-fourthwing-xmas.webp", "/storm-kowloon.webp", "/storm-kowloon-xmas.webp", "/storm-bangkok.webp", "/storm-bangkok-xmas.webp", "/storm-nyc.webp", "/storm-nyc-xmas.webp", "/storm-paris.webp", "/storm-paris-xmas.webp", "/storm-fvj1.webp", "/storm-fvj1-xmas.webp", "/storm-fvj2.webp", "/storm-fvj2-xmas.webp", "/storm-fvj3.webp", "/storm-fvj3-xmas.webp", "/storm-fvj4.webp", "/storm-fvj4-xmas.webp", "/storm-br1.webp", "/storm-br1-xmas.webp", "/storm-br2.webp", "/storm-br2-xmas.webp", "/storm-br3.webp", "/storm-br3-xmas.webp", "/storm-damocles.webp", "/storm-damocles-xmas.webp", "/storm-guren.webp", "/storm-guren-xmas.webp", "/storm-gawain.webp", "/storm-gawain-xmas.webp", "/storm-zero.webp", "/storm-zero-xmas.webp", "/storm-char.webp", "/storm-char-xmas.webp", "/storm-amuro.webp", "/storm-amuro-xmas.webp", "/storm-akira.webp", "/storm-akira-xmas.webp", "/storm-ms08.webp", "/storm-ms08-xmas.webp", "/storm-yugi.webp", "/storm-yugi-xmas.webp", "/storm-obelisk.webp", "/storm-obelisk-xmas.webp", "/storm-ra.webp", "/storm-ra-xmas.webp", "/storm-redeyes.webp", "/storm-redeyes-xmas.webp", "/storm-blueeyes.webp", "/storm-blueeyes-xmas.webp", "/storm-magician.webp", "/storm-magician-xmas.webp", "/storm-trio.webp", "/storm-trio-xmas.webp", "/storm-lawliet.webp", "/storm-lawliet-xmas.webp", "/storm-ryukroof.webp", "/storm-ryukroof-xmas.webp", "/storm-ryukpixel.webp", "/storm-ryukpixel-xmas.webp", "/storm-luna.webp", "/storm-luna-xmas.webp", "/storm-lunagarden.webp", "/storm-lunagarden-xmas.webp", "/storm-juggernaut.webp", "/storm-juggernaut-xmas.webp", "/storm-apocalypse.webp", "/storm-apocalypse-xmas.webp", "/storm-nod.webp", "/storm-nod-xmas.webp", "/storm-mammoth.webp", "/storm-mammoth-xmas.webp", "/storm-invasion.webp", "/storm-invasion-xmas.webp", "/storm-kirov.webp", "/storm-kirov-xmas.webp", "/storm-xstreet.webp", "/storm-xmarket.webp", "/storm-xcity.webp", "/storm-xrink.webp", "/storm-hylia.webp", "/storm-hylia-xmas.webp", "/storm-valhalla.webp", "/storm-valhalla-xmas.webp", "/storm-gulch.webp", "/storm-gulch-xmas.webp", "/storm-cross.webp", "/storm-cross-xmas.webp", "/storm-night-xmas.webp", "/storm-ruins-xmas.webp", "/storm-sonic-xmas.webp", "/storm-sims-xmas.webp", "/storm-rangers-xmas.webp", "/storm-namek-xmas.webp", "/storm-halo-xmas.webp", "/storm-kai-xmas.webp", "/storm-termina-xmas.webp", "/storm-vegeta-xmas.webp", "/storm-tdg-xmas.webp", "/doom-demons.png", "/doom-hud.png", "/doom-pickups.png", "/zelda-pickups.png", "/mario-sprites.png", "/rangers-sprites.png", "/oozaru-sprites.png", "/saiyan-pod.png", "/nimbus.png", "/kame-house.png", "/halo-ring.png", "/zelda-horse.png", "/zelda-castle.png", "/zelda-boat.png", "/zelda-clock-town.png", "/cnc-obelisk.png", "/cnc-mammoth.png", "/cnc-kirov.png", "/cnc-hammer.png", "/cnc-soviet-plants.png", "/cnc-allied-plants.png", "/cnc-allied-logo.png", "/cnc-yuri-plants.png", "/cnc-yuri-logo.png", "/cnc-carrier.png", "/cnc-dreadnought.png", "/shenron.png", "/dragon-balls.png", "/shenron-red.png", "/dragon-balls-black.png", "/fusion-dance.png", "/gotenks.png", "/xmas-sleigh.png", "/ute-rear.png", "/vizpipes.js", "/vizclassic.js", "/manifest.webmanifest",
  "/icons/icon-32.png", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/brand-mark.png", "/icons/brand-bolt.png"];

// A new version of the app: every file in SHELL into the new cache, or none of it (as addAll was). A file the last
// version's cache holds is asked for with that copy's ETag, and "not changed" (304) carries the copy over with
// nothing downloaded: before 2026-11-30 each new version fetched all of it again (about 10 MB, 7 of it the
// visualiser themes' pictures, which hardly ever change), on every device, and a day of small edits was a hundred
// versions (audit 2026-11-29). Never from a copy the browser itself is holding (no-store).
async function fillShell() {
  const fresh = await caches.open(CACHE);
  const olds = [];
  for (const k of await caches.keys()) if (k !== CACHE && k.indexOf("ppe-shell-") === 0) olds.push(await caches.open(k));
  await Promise.all(SHELL.map(async (u) => {
    let had = null;
    for (const c of olds) { had = await c.match(u); if (had) break; }
    const etag = had && had.ok && had.headers.get("ETag");
    const res = await fetch(u, { cache: "no-store", credentials: "same-origin", headers: etag ? { "If-None-Match": etag } : {} });
    if (res.status === 304 && etag) return fresh.put(u, had);
    if (!res.ok) throw new Error(u + ": " + res.status);
    return fresh.put(u, res);
  }));
}
self.addEventListener("install", (ev) => {
  ev.waitUntil(fillShell().then(() => self.skipWaiting()));
});
self.addEventListener("activate", (ev) => {
  ev.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== PICS).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Thunderstorm's Custom pictures (stormpics.py, 26 Dec 2026): each named with its version, so one kept here is used for
// good, with nothing asked; a replaced or deleted one is a new name, and stormpics.js lets the old ones go
const PICS = "ppe-stormpics";
self.addEventListener("fetch", (ev) => {
  const url = new URL(ev.request.url);
  if (ev.request.method !== "GET" || url.origin !== location.origin || !/^\/stormpics\/[0-9a-f]{10}-[0-9a-f]{10}(-s)?\.webp$/.test(url.pathname)) return;
  ev.respondWith((async () => {
    const c = await caches.open(PICS), had = await c.match(url.pathname);
    if (had) return had;
    const res = await fetch(ev.request.url, { credentials: "same-origin" });
    if (res.ok) c.put(url.pathname, res.clone());
    return res;
  })());
});
// the proxy in front answering for a server that's off or out of reach (502-504; Cloudflare's 520-530)
const away = (s) => (s >= 502 && s <= 504) || (s >= 520 && s <= 530);
self.addEventListener("fetch", (ev) => {
  const url = new URL(ev.request.url);
  if (ev.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/") || url.pathname.startsWith("/stormpics/") || url.pathname.startsWith("/__pc/") || url.pathname.startsWith("/tidal/") || url.pathname.startsWith("/spotify/") || url.pathname.startsWith("/link/") || url.pathname.startsWith("/party/")) return;
  const key = url.pathname === "/index.html" ? "/" : url.pathname;
  ev.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      // The app's files (not the page itself): asked for past the browser's own copies (2026-11-11: Cloudflare had
      // browsers keep them 4 hours, so an edit didn't show), with the ETag of the copy kept here: "not changed"
      // (304) and that copy's used, nothing downloaded again.
      // A file the page names with its version (app.js?v=679, audit 2026-11-27 M21): every launch asked for each of
      // about 35 again, each able to wait 5 s on a poor connection. The version changes with the file, so the copy
      // kept here for that very version is used without asking; another version asks as below, and is kept by it.
      const vkey = ev.request.mode !== "navigate" && [...url.searchParams.keys()].join() === "v" ? url.pathname + url.search : null;
      const same = vkey && await cache.match(vkey);
      if (same) return same;
      const had = ev.request.mode === "navigate" ? null : await cache.match(key);
      const etag = had && had.headers.get("ETag");
      const ask = ev.request.mode === "navigate" ? fetch(ev.request)
        : fetch(ev.request.url, { cache: "no-store", credentials: "same-origin", headers: etag ? { "If-None-Match": etag } : {} });
      // a dead connection can hang rather than fail, so give up after a few seconds
      const res = await Promise.race([ask,
        new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 5000))]);
      if (res.status === 304 && had) { if (vkey) cache.put(vkey, had.clone()); return had; }
      if (res.ok) { cache.put(key, res.clone()); if (vkey) cache.put(vkey, res.clone()); }
      // (the proxy's error page for a server that's off, e.g. Cloudflare's 502 or 523: the app's
      // copy instead, which then opens with the downloads)
      if (away(res.status)) return (await cache.match(key)) || res;
      return res;
    } catch (e) {
      return (await cache.match(key)) || Response.error();
    }
  })());
});
