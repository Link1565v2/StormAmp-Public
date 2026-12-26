"use strict";
// Thunderstorm's own pictures (26 Dec 2026, the user's), added to the visualiser's (vizscene.js VIZ_STORM_PICS and
// VIZ_STORM_PIC) once known, in three groups of the picture list and the visualiser menu (vizpick.js
// VIZ_PICK_OWN_GROUPS):
// - Custom ("c-<id>"): the owner's, uploaded to the server (stormpics.py), there for everyone signed in. The server
//   names each copy with its version, so a browser keeps it for good (sw.js holds them in "ppe-stormpics"; the ones
//   not on the list any more are let go here).
// - On This Device ("d-<n>"): a person's own, added here and kept here only (IndexedDB), never sent anywhere.
// - From My PC ("f-<hash>"): the pictures in a folder the Windows app links, synced straight from the PC to the
//   person's other devices on the home network over WebRTC (the server only passes on the few messages that start a
//   link, stormpics.py Rtc; the pictures never go through it). Points edited on a device go back to the PC the same
//   way, and are saved there beside each picture as "<picture>.storm.json".
// Each has the built-in pictures' strike places (sites: [from x, from y, to x, to y] in percent of the picture), or
// none ("plain": bolts anywhere, top to bottom). StormPics.guess makes a first guess from the picture's skyline.
// Written for the TVs' older browsers (Chrome 63): no ?. or ??, no catch without its (e).
const StormPics = (() => {
  const SRV_GROUP = "custom", DEV_GROUP = "device", PC_GROUP = "pc";
  const BIG = [1920, 1440], SMALL = [960, 720];
  const IOS = typeof navigator !== "undefined" && (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
  // (an iPhone's Safari keeps little: a big local copy once had it reloading the page over and over, 3 Dec)
  const DEV_MAX = IOS ? 10 : 20, DEV_BYTES = (IOS ? 15 : 40) * 1024 * 1024;
  const CACHE = "ppe-stormpics";
  const KEEP = [5, 95];
  const listeners = [];
  const state = { server: [], device: [], pc: [], serverV: "", loaded: false, sync: { at: 0, host: "", status: "", busy: false } };
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const tell = () => { for (const f of listeners.slice()) { try { f(); } catch (e) { /* (a closed window's) */ } } };

  // ---- into the visualiser
  // (added to VIZ_STORM_PICS once, never taken out, so vizscene's places stay put; gone ones are marked)
  function put(key, name, group, p) {
    if (typeof VIZ_STORM_PICS === "undefined" || typeof VIZ_STORM_PIC === "undefined") return;
    const sites = !p.plain && Array.isArray(p.sites) ? p.sites : [];
    const fxs = sites.map((s) => s[2]).sort((a, b) => a - b);
    const entry = { file: p.file, small: p.small || null, sites: sites, keep: p.keep || KEEP,
      fx: p.fx != null ? p.fx : fxs.length ? fxs[Math.floor(fxs.length / 2)] : null, own: group, gone: false };
    if (VIZ_STORM_PIC[key]) Object.assign(VIZ_STORM_PIC[key], entry);
    else VIZ_STORM_PIC[key] = entry;
    const row = VIZ_STORM_PICS.find((r) => r[0] === key);
    if (row) row[1] = name; else VIZ_STORM_PICS.push([key, name]);
    if (typeof VIZ_STORM_GROUP !== "undefined") VIZ_STORM_GROUP[key] = group;
  }
  function gone(key) { if (typeof VIZ_STORM_PIC !== "undefined" && VIZ_STORM_PIC[key]) VIZ_STORM_PIC[key].gone = true; }
  function own(prefix, list, group) {
    const keep = {};
    for (const p of list) { keep[p.key] = 1; put(p.key, p.name, group, p); }
    if (typeof VIZ_STORM_PICS !== "undefined") for (const r of VIZ_STORM_PICS) if (r[0].indexOf(prefix) === 0 && !keep[r[0]]) gone(r[0]);
  }

  // ---- the owner's Custom pictures, from the server
  async function loadServer() {
    let d;
    try {
      const r = await fetch("/api/stormpics", { credentials: "same-origin", cache: "no-store" });
      if (!r.ok) return;
      d = await r.json();
    } catch (e) { return; }                            // (offline: the ones known stay as they were)
    state.server = (d.pics || []).map((p) => Object.assign({}, p, { key: "c-" + p.id }));
    state.serverV = d.v || "";
    state.serverMax = d.max; state.serverMaxBytes = d.maxBytes;
    own("c-", state.server, SRV_GROUP);
    prune();
    tell();
  }
  // the browser's kept copies of pictures no longer on the list (replaced or deleted) let go
  async function prune() {
    try {
      if (typeof caches === "undefined") return;
      const c = await caches.open(CACHE), want = {};
      for (const p of state.server) { want[p.file] = 1; want[p.small] = 1; }
      for (const req of await c.keys()) if (!want[new URL(req.url).pathname]) await c.delete(req);
    } catch (e) { /* (no caches here: nothing kept) */ }
  }

  // ---- kept on this device (IndexedDB): On This Device's, and From My PC's synced copies
  let dbp = null;
  function db() {
    if (!dbp) dbp = new Promise((res, rej) => {
      if (typeof indexedDB === "undefined") return rej(new Error("This browser can't keep pictures"));
      const q = indexedDB.open("stormamp-pics", 1);
      q.onupgradeneeded = () => { q.result.createObjectStore("pics", { keyPath: "key" }); };
      q.onsuccess = () => res(q.result);
      q.onerror = () => { dbp = null; rej(q.error || new Error("This browser can't keep pictures")); };
    });
    return dbp;
  }
  function tx(mode, fn) {
    return db().then((d) => new Promise((res, rej) => {
      const t = d.transaction("pics", mode), st = t.objectStore("pics");
      let out;
      Promise.resolve(fn(st)).then((v) => { out = v; });
      t.oncomplete = () => res(out);
      t.onerror = t.onabort = () => rej(t.error || new Error("Couldn't keep it on this device"));
    }));
  }
  const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const all = () => tx("readonly", (st) => req(st.getAll()));
  const save = (rec) => tx("readwrite", (st) => req(st.put(rec)));
  const del = (key) => tx("readwrite", (st) => req(st.delete(key)));
  const urls = {};                                     // key -> [big url, small url]
  function urlsFor(rec) {
    const u = urls[rec.key];
    if (u && u.v === rec.v) return u;
    if (u) { URL.revokeObjectURL(u[0]); URL.revokeObjectURL(u[1]); }
    const n = [URL.createObjectURL(rec.big), URL.createObjectURL(rec.small || rec.big)];
    n.v = rec.v;
    urls[rec.key] = n;
    return n;
  }
  async function loadDevice() {
    let recs = [];
    try { recs = await all(); } catch (e) { recs = []; }
    recs.sort((a, b) => (a.order || 0) - (b.order || 0));
    const view = (r) => { const u = urlsFor(r); return { key: r.key, name: r.name, v: r.v, w: r.w, h: r.h, sites: r.sites || [], plain: r.plain !== false,
      keep: r.keep || null, fx: r.fx != null ? r.fx : null, file: u[0], small: u[1], bytes: r.bytes || 0, pcName: r.pcName || "", pcV: r.pcV || "", host: r.host || "" }; };
    state.device = recs.filter((r) => r.src === "device").map(view);
    state.pc = recs.filter((r) => r.src === "pc").map(view);
    for (const k of Object.keys(urls)) if (!recs.some((r) => r.key === k)) { URL.revokeObjectURL(urls[k][0]); URL.revokeObjectURL(urls[k][1]); delete urls[k]; }
    own("d-", state.device, DEV_GROUP);
    own("f-", state.pc, PC_GROUP);
    tell();
  }

  // ---- a picture made ready: the two copies, as the server makes them (BIG and SMALL, WebP; JPEG where the browser
  // can't make WebP, an iPhone's). Drawing it anew leaves its EXIF and GPS behind.
  function canWebp() {
    try { const c = document.createElement("canvas"); c.width = c.height = 2; return c.toDataURL("image/webp").indexOf("data:image/webp") === 0; } catch (e) { return false; }
  }
  function loadImage(src) {
    return new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => rej(new Error("That file couldn't be read as a picture"));
      im.src = src;
    });
  }
  function fit(w, h, box) { const k = Math.min(1, box[0] / w, box[1] / h); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]; }
  function toBlob(c, type, q) { return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't make the picture"))), type, q)); }
  async function prepare(blob) {
    if (!/^image\/(jpeg|png|webp|gif)$/.test(blob.type || "")) throw new Error("Only JPEG, PNG, WebP or GIF pictures");
    const src = URL.createObjectURL(blob);
    try {
      const im = await loadImage(src);
      const w = im.naturalWidth, h = im.naturalHeight;
      if (w < 200 || h < 200) throw new Error("That picture is too small: at least 200 pixels a side");
      const type = canWebp() ? "image/webp" : "image/jpeg", out = [];
      for (const [box, q] of [[BIG, 0.82], [SMALL, 0.78]]) {
        const s = fit(w, h, box), c = document.createElement("canvas");
        c.width = s[0]; c.height = s[1];
        const g = c.getContext("2d");
        g.imageSmoothingQuality = "high";
        g.drawImage(im, 0, 0, s[0], s[1]);
        out.push({ blob: await toBlob(c, type, q), canvas: c });
      }
      return { big: out[0].blob, small: out[1].blob, w: out[0].canvas.width, h: out[0].canvas.height };
    } finally { URL.revokeObjectURL(src); }
  }
  const vOf = (b) => b.size.toString(36) + "-" + Date.now().toString(36);

  async function addDevice(file, name) {
    const have = state.device.length, bytes = state.device.reduce((a, p) => a + (p.bytes || 0), 0);
    if (have >= DEV_MAX) throw new Error("This device holds " + DEV_MAX + " pictures at most: delete one first");
    const r = await prepare(file);
    const size = r.big.size + r.small.size;
    if (bytes + size > DEV_BYTES) throw new Error("There's no more room for pictures on this device (" + Math.round(DEV_BYTES / 1048576) + " MB): delete one first");
    const key = "d-" + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
    // (a person's own start as plain bolts, top to bottom, the user's ask; strike points only if set in the editor)
    await save({ key: key, src: "device", name: cleanName(name), order: Date.now(), w: r.w, h: r.h, big: r.big, small: r.small,
      bytes: size, v: vOf(r.big), sites: [], plain: true });
    await loadDevice();
    return { key: key };
  }
  function cleanName(n) { n = String(n || "").replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim(); return (n || "Picture").slice(0, 60); }
  async function editDevice(key, ch) {
    const rec = (await all()).find((r) => r.key === key);
    if (!rec) throw new Error("That picture isn't on this device any more");
    for (const k of ["name", "sites", "plain", "keep", "fx"]) if (has(ch, k)) rec[k] = k === "name" ? cleanName(ch.name) : ch[k];
    if (rec.src === "pc" && (has(ch, "sites") || has(ch, "plain"))) {
      rec.pending = true;                              // (to go back to the PC the next time it's linked)
      queueSync(3000);
    }
    await save(rec);
    await loadDevice();
  }
  async function orderDevice(keys) {
    const recs = await all();
    for (const r of recs) { const i = keys.indexOf(r.key); if (i >= 0) { r.order = i; await save(r); } }
    await loadDevice();
  }
  async function dropDevice(key) { await del(key); await loadDevice(); }

  // ---- a first guess at the strike places, from the picture's skyline (26 Dec 2026): in each column, the first strong
  // edge below the sky that the ground under it stays different from the sky; the tallest points of that line, spread
  // across, are where bolts land, each from the sky above it. `sure` (0..1): how clear the skyline was. Good on
  // mountains, a city's skyline or a clear horizon; poor where people or characters stand in front, or with no sky.
  function grey(c) {
    const W = 160, H = Math.max(40, Math.round(160 * c.height / c.width));
    const t = document.createElement("canvas"); t.width = W; t.height = H;
    const g = t.getContext("2d"); g.drawImage(c, 0, 0, W, H);
    const d = g.getImageData(0, 0, W, H).data, out = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) out[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    return { g: out, w: W, h: H };
  }
  function skyline(img) {
    const w = img.w, h = img.h, g = img.g, G = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gy = (g[i + w - 1] + 2 * g[i + w] + g[i + w + 1]) - (g[i - w - 1] + 2 * g[i - w] + g[i - w + 1]);
      const gx = (g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1]) - (g[i - w - 1] + 2 * g[i - 1] + g[i + w - 1]);
      G[i] = Math.sqrt(gx * gx + gy * gy);
    }
    const sorted = Array.prototype.slice.call(G).sort((a, b) => a - b);
    const thr = Math.max(24, sorted[Math.floor(sorted.length * 0.85)]);
    const top = Math.max(2, Math.round(h * 0.04)), run = Math.max(3, Math.round(h * 0.05));
    const sky = new Array(w).fill(-1);
    for (let x = 1; x < w - 1; x++) {
      let ref = 0, n = 0;
      for (let y = 1; y < top + 2; y++) { ref += g[y * w + x]; n++; }
      ref /= n;
      for (let y = top; y < h - run - 1; y++) {
        const e = (G[y * w + x] + G[y * w + x - 1] + G[y * w + x + 1]) / 3;
        if (e < thr) { ref = ref * 0.9 + g[y * w + x] * 0.1; continue; }
        let off = 0;
        for (let k = 1; k <= run; k++) off += Math.abs(g[(y + k) * w + x] - ref);
        if (off / run > 18) { sky[x] = y; break; }
      }
    }
    sky[0] = sky[1]; sky[w - 1] = sky[w - 2];
    const found = sky.filter((v) => v >= 0).length / w;
    // (a little smoothing: the middle of each nine)
    const sm = sky.map((v, x) => { const a = []; for (let k = -4; k <= 4; k++) { const u = sky[x + k]; if (u != null && u >= 0) a.push(u); } a.sort((p, q) => p - q); return a.length >= 3 ? a[Math.floor(a.length / 2)] : -1; });
    let rough = 0, pairs = 0;
    for (let x = 1; x < w; x++) if (sm[x] >= 0 && sm[x - 1] >= 0) { rough += Math.min(1, Math.abs(sm[x] - sm[x - 1]) / (h * 0.15)); pairs++; }
    const smooth = pairs ? 1 - rough / pairs : 0;
    return { y: sm.map((v) => (v >= 0 ? v / h * 100 : -1)), w: w, h: h, sure: Math.max(0, Math.min(1, found * (0.4 + 0.6 * smooth))) };
  }
  function pick(line, most) {
    const w = line.y.length, gap = Math.max(4, Math.round(w * 0.07)), win = Math.max(3, Math.round(w * 0.05));
    const peaks = [];
    for (let x = 2; x < w - 2; x++) {
      const y = line.y[x];
      if (y < 6 || y > 90) continue;
      let top = true;
      for (let k = -win; k <= win && top; k++) { const u = line.y[x + k]; if (u != null && u >= 0 && u < y) top = false; }
      if (top) peaks.push([x, y]);
    }
    peaks.sort((a, b) => a[1] - b[1]);
    const out = [];
    for (const p of peaks) if (out.length < most && out.every((q) => Math.abs(q[0] - p[0]) >= gap)) out.push(p);
    // (few peaks, a flat skyline: places along it, evenly)
    for (let i = 1; out.length < Math.min(most, 6) && i < 12; i++) {
      const x = Math.round(w * (i / 12)), y = line.y[x];
      if (y >= 6 && y <= 90 && out.every((q) => Math.abs(q[0] - x) >= gap)) out.push([x, y]);
    }
    return out.map((p, i) => {
      const tx = p[0] / (w - 1) * 100, ty = Math.min(98, p[1] + 0.5);
      const fy = Math.max(1, Math.min(ty - 8, ty * 0.35)), fx = Math.max(1, Math.min(99, tx + (i % 2 ? 3 : -3) * (1 + (i % 3))));
      return [r1(fx), r1(fy), r1(tx), r1(ty)];
    });
  }
  const r1 = (v) => Math.round(v * 10) / 10;
  // c: a canvas or image of the picture
  function guess(c, most) {
    try {
      const line = skyline(grey(c));
      return { sites: line.sure > 0.15 ? pick(line, most || 10) : [], sure: Math.round(line.sure * 100) / 100, line: line.y };
    } catch (e) { return { sites: [], sure: 0, line: [] }; }
  }
  // the AI's places, each landing moved onto the skyline where it's near (it picks well but lands loosely)
  function snap(sites, line) {
    if (!line || !line.length) return sites;
    return sites.map((s) => {
      const x = Math.round(s[2] / 100 * (line.length - 1)), y = line[Math.max(0, Math.min(line.length - 1, x))];
      if (y == null || y < 0 || Math.abs(y - s[3]) > 12) return s;
      const ty = r1(Math.min(98, y + 0.5));
      return [s[0], Math.min(s[1], ty - 5), s[2], ty];
    });
  }

  // ---- From My PC: the Windows app's linked folder, and the WebRTC link between the person's devices
  const PC = typeof window !== "undefined" && window.StormAmpPC && typeof window.StormAmpPC.stormFolder === "function" ? window.StormAmpPC : null;
  const RTC = typeof RTCPeerConnection !== "undefined";
  const LS = (() => { try { return window.localStorage; } catch (e) { return null; } })();
  const lsGet = (k, d) => { try { const v = LS && LS.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { if (LS) LS.setItem(k, v); } catch (e) { /* (full, or private) */ } };
  function myId() {
    let id = lsGet("ppe.stormPeer", "");
    if (!/^[A-Za-z0-9_-]{6,40}$/.test(id)) { id = "p" + Math.random().toString(36).slice(2, 12) + Date.now().toString(36); lsSet("ppe.stormPeer", id); }
    return id;
  }
  const syncOn = () => lsGet("ppe.stormSync", "1") !== "0";
  function setSync(on) { lsSet("ppe.stormSync", on ? "1" : "0"); if (on) queueSync(500); tell(); }
  const post = (path, body) => fetch(path, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-PPE": "1" }, body: JSON.stringify(body) })
    .then((r) => r.json().then((d) => { if (!r.ok) throw new Error(d.error || "HTTP " + r.status); return d; }));
  const getJ = (path) => fetch(path, { credentials: "same-origin", cache: "no-store" }).then((r) => r.json().then((d) => { if (!r.ok) throw new Error(d.error || "HTTP " + r.status); return d; }));
  const CHUNK = 16 * 1024;
  // (home network only: no STUN or TURN, so a link forms only between devices that can reach each other directly)
  const RTC_CFG = { iceServers: [] };

  // the messages to the other end of a link, through the server (stormpics.py Rtc), and theirs back
  function mailbox(me) {
    let after = -1, stop = false;
    return {
      send: (to, msg) => post("/api/stormpics/rtc/send", { from: me, to: to, msg: msg }),
      async next(wait) {
        if (after < 0) { const d0 = await getJ("/api/stormpics/rtc/inbox?id=" + me + "&after=999999999"); after = d0.last; }
        const d = await getJ("/api/stormpics/rtc/inbox?id=" + me + "&after=" + after + "&wait=" + (wait || 0));
        for (const m of d.msgs) after = Math.max(after, m.n);
        return d.msgs;
      },
      close: () => { stop = true; },
      get stopped() { return stop; },
    };
  }
  function wire(pc, box, to) {
    pc.onicecandidate = (e) => { if (e.candidate) box.send(to, { t: "ice", c: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate }).catch(() => {}); };
  }
  // a data channel's messages: JSON ones, and a file in pieces after a {t:"file"} one
  function channel(dc, onMsg) {
    dc.binaryType = "arraybuffer";
    let file = null;
    dc.onmessage = (e) => {
      if (typeof e.data !== "string") {
        if (file) { file.parts.push(e.data); file.got += e.data.byteLength; if (file.got >= file.size) { const f = file; file = null; onMsg({ t: "file", id: f.id, part: f.part, blob: new Blob(f.parts, { type: f.type }) }); } }
        return;
      }
      let m; try { m = JSON.parse(e.data); } catch (er) { return; }
      if (m.t === "file") { file = { id: m.id, part: m.part, size: m.size, type: m.type, parts: [], got: 0 }; if (!m.size) { file = null; onMsg({ t: "file", id: m.id, part: m.part, blob: new Blob([], { type: m.type }) }); } return; }
      onMsg(m);
    };
  }
  async function sendFile(dc, id, part, blob) {
    dc.send(JSON.stringify({ t: "file", id: id, part: part, size: blob.size, type: blob.type }));
    const buf = await new Response(blob).arrayBuffer();
    dc.bufferedAmountLowThreshold = 256 * 1024;
    for (let o = 0; o < buf.byteLength; o += CHUNK) {
      if (dc.bufferedAmount > 1024 * 1024) await new Promise((res) => { dc.onbufferedamountlow = () => { dc.onbufferedamountlow = null; res(); }; });
      if (dc.readyState !== "open") throw new Error("The link closed");
      dc.send(buf.slice(o, o + CHUNK));
    }
  }

  // -- the Windows app: its folder's pictures made ready, kept here, and offered to the person's other devices
  const host = { on: false, id: "", ver: "", folder: "", files: [], timer: 0, box: null, links: {}, err: "" };
  function hashName(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
  async function pcRead() {
    let d;
    try { d = JSON.parse(PC.stormFolder() || "{}"); } catch (e) { d = {}; }
    host.folder = d.folder || "";
    host.err = d.error || "";
    return d;
  }
  async function pcScan() {
    if (!PC) return;
    const d = await pcRead(), files = d.files || [], recs = (await all()).filter((r) => r.src === "pc" && r.host === "self");
    const seen = {};
    for (const f of files) {
      const key = "f-" + hashName(f.name), pv = f.size + "-" + f.mtime, pts = f.points || null;
      seen[key] = 1;
      let rec = recs.find((r) => r.key === key);
      if (!rec || rec.fileV !== pv) {
        try {
          const blob = await fetch("/__pc/storm/" + encodeURIComponent(f.name)).then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.blob(); });
          const typed = blob.type ? blob : new Blob([blob], { type: /\.png$/i.test(f.name) ? "image/png" : /\.webp$/i.test(f.name) ? "image/webp" : /\.gif$/i.test(f.name) ? "image/gif" : "image/jpeg" });
          const r = await prepare(typed);
          const same = rec && Math.abs(rec.w / rec.h - r.w / r.h) < 0.02;
          rec = Object.assign(rec || {}, { key: key, src: "pc", host: "self", pcName: f.name, name: cleanName(f.name), order: files.indexOf(f), w: r.w, h: r.h,
            big: r.big, small: r.small, bytes: r.big.size + r.small.size, v: vOf(r.big), fileV: pv });
          if (!same && !pts) { rec.sites = []; rec.plain = true; }   // (plain bolts until points are set, as a device's own)
        } catch (e) { continue; }                       // (one that can't be read: left out)
      }
      if (pts) {                                        // (the points saved beside the picture win)
        rec.sites = Array.isArray(pts.sites) ? pts.sites.slice(0, 24) : [];
        rec.plain = pts.plain == null ? !rec.sites.length : !!pts.plain;
        if (pts.name) rec.name = cleanName(pts.name);
        if (pts.keep) rec.keep = pts.keep;
      }
      rec.pcV = rec.v + "." + hashName(JSON.stringify([rec.sites, rec.plain, rec.name]));
      rec.order = files.indexOf(f);
      await save(rec);
    }
    for (const r of recs) if (!seen[r.key]) await del(r.key);
    await loadDevice();
    host.ver = hashName(state.pc.map((p) => p.key + p.pcV).join("|"));
  }
  async function pcSavePoints(key, sites, plain, name) {
    const p = state.pc.find((x) => x.key === key);
    if (!p || !PC) throw new Error("That picture isn't in the linked folder any more");
    const ok = PC.stormSavePoints(p.pcName, JSON.stringify({ name: name || p.name, sites: sites, plain: plain }));
    if (!ok) throw new Error("Couldn't save the points beside the picture on this PC");
    await pcScan();
  }
  function hostAnnounce() {
    if (!host.on) return;
    post("/api/stormpics/rtc/host", { id: host.id, name: lsGet("ppe.stormHostName", "") || (PC.stormHostName ? PC.stormHostName() : "PC"), count: state.pc.length, ver: host.ver }).catch(() => {});
  }
  async function hostListen() {
    while (host.on) {
      let msgs = [];
      try { msgs = await host.box.next(20); } catch (e) { await new Promise((r) => setTimeout(r, 5000)); continue; }
      for (const m of msgs) {
        const from = m.from, msg = m.msg || {};
        try {
          if (msg.t === "offer") hostLink(from, msg);
          else if (msg.t === "ice" && host.links[from]) await host.links[from].addIceCandidate(msg.c);
        } catch (e) { /* (a link that didn't take) */ }
      }
    }
  }
  async function hostLink(from, msg) {
    if (host.links[from]) { try { host.links[from].close(); } catch (e) { /* */ } }
    const pc = new RTCPeerConnection(RTC_CFG);
    host.links[from] = pc;
    wire(pc, host.box, from);
    pc.ondatachannel = (e) => serve(e.channel);
    pc.onconnectionstatechange = () => { if (/failed|closed|disconnected/.test(pc.connectionState)) { if (host.links[from] === pc) delete host.links[from]; } };
    setTimeout(() => { if (host.links[from] === pc && pc.connectionState !== "connected") { try { pc.close(); } catch (e) { /* */ } delete host.links[from]; } }, 60000);
    await pc.setRemoteDescription(msg.sdp);
    const ans = await pc.createAnswer();
    await pc.setLocalDescription(ans);
    await host.box.send(from, { t: "answer", sdp: pc.localDescription.toJSON ? pc.localDescription.toJSON() : pc.localDescription });
  }
  function serve(dc) {
    channel(dc, async (m) => {
      try {
        if (m.t === "list") {
          dc.send(JSON.stringify({ t: "list", ver: host.ver, pics: state.pc.map((p) => ({ id: p.key, name: p.name, v: p.v, pcV: p.pcV, w: p.w, h: p.h, sites: p.sites, plain: p.plain, keep: p.keep })) }));
        } else if (m.t === "get") {
          const rec = (await all()).find((r) => r.key === m.id && r.src === "pc");
          if (!rec) { dc.send(JSON.stringify({ t: "missing", id: m.id })); return; }
          await sendFile(dc, m.id, "big", rec.big);
          await sendFile(dc, m.id, "small", rec.small);
        } else if (m.t === "points") {
          const p = state.pc.find((x) => x.key === m.id);
          if (!p) { dc.send(JSON.stringify({ t: "points", id: m.id, ok: false, why: "gone" })); return; }
          if (m.base !== p.pcV) { dc.send(JSON.stringify({ t: "points", id: m.id, ok: false, why: "changed" })); return; }
          await pcSavePoints(m.id, Array.isArray(m.sites) ? m.sites.slice(0, 24) : [], m.plain !== false);
          dc.send(JSON.stringify({ t: "points", id: m.id, ok: true }));
        }
      } catch (e) { try { dc.send(JSON.stringify({ t: "error", id: m.id, why: String(e && e.message || e) })); } catch (er) { /* */ } }
    });
  }
  async function hostStart() {
    if (!PC || !RTC || host.on) return;
    await pcScan();
    if (!host.folder) return;
    host.on = true;
    host.id = myId();
    host.box = mailbox(host.id);
    hostAnnounce();
    host.timer = setInterval(() => { pcScan().then(hostAnnounce).catch(() => {}); }, 30000);
    hostListen();
  }
  function hostStop() {
    if (!host.on) return;
    host.on = false;
    clearInterval(host.timer);
    post("/api/stormpics/rtc/bye", { id: host.id }).catch(() => {});
    for (const k of Object.keys(host.links)) { try { host.links[k].close(); } catch (e) { /* */ } }
    host.links = {};
  }
  async function pcLink() {
    if (!PC) return;
    const got = await new Promise((res) => { const id = Math.floor(Math.random() * 1e9); pcWaits[id] = res; PC.stormPickFolder(id); });
    if (got) { hostStop(); await hostStart(); }
    await pcScan();
    tell();
    return got;
  }
  async function pcUnlink() {
    if (!PC) return;
    PC.stormUnlink();
    hostStop();
    for (const r of (await all()).filter((x) => x.src === "pc" && x.host === "self")) await del(r.key);
    await pcRead();
    await loadDevice();
  }
  const pcWaits = {};
  if (typeof window !== "undefined") window.ppeStormDone = (id, d) => { const f = pcWaits[id]; delete pcWaits[id]; if (typeof d === "string") { try { d = JSON.parse(d); } catch (e) { d = null; } } if (f) f(d && d.folder ? d : null); };

  // -- the person's other devices: link to the PC when it's offering something new, take what changed, give back
  // points edited here, then let the link go
  let syncTimer = 0;
  function queueSync(ms) { clearTimeout(syncTimer); syncTimer = setTimeout(() => { syncNow().catch(() => {}); }, ms); }
  async function syncNow(force) {
    if (PC || !RTC || state.sync.busy || (!syncOn() && !force)) return;
    let hosts;
    try { hosts = (await getJ("/api/stormpics/rtc/hosts")).hosts || []; } catch (e) { return; }
    const recs = await all(), pending = recs.some((r) => r.src === "pc" && r.pending);
    const h = hosts[0];
    if (!h) { state.sync.status = state.pc.length ? "PC not seen" : ""; tell(); return; }
    if (!force && !pending && lsGet("ppe.stormSyncVer." + h.id, "") === h.ver) { state.sync.status = "Up to date"; state.sync.host = h.name; tell(); return; }
    state.sync.busy = true; state.sync.host = h.name; state.sync.status = "Linking…"; tell();
    try { await linkTo(h); lsSet("ppe.stormSyncVer." + h.id, h.ver); state.sync.at = Date.now(); state.sync.status = "Up to date"; }
    catch (e) { state.sync.status = String(e && e.message || e); }
    finally { state.sync.busy = false; await loadDevice(); }
  }
  async function linkTo(h) {
    const me = myId(), box = mailbox(me), pc = new RTCPeerConnection(RTC_CFG);
    let done = false;
    try {
      wire(pc, box, h.id);
      const dc = pc.createDataChannel("pics", { ordered: true });
      const opened = new Promise((res, rej) => { dc.onopen = res; setTimeout(() => rej(new Error("Couldn't link to " + h.name + " (on the same home network?)")), 25000); });
      await box.next(0);                                 // (from now on: only what comes after)
      await pc.setLocalDescription(await pc.createOffer());
      await box.send(h.id, { t: "offer", sdp: pc.localDescription.toJSON ? pc.localDescription.toJSON() : pc.localDescription });
      (async () => {
        while (!done) {
          let msgs = [];
          try { msgs = await box.next(8); } catch (e) { await new Promise((r) => setTimeout(r, 1500)); continue; }
          for (const m of msgs) {
            if (m.from !== h.id) continue;
            try {
              if (m.msg.t === "answer") await pc.setRemoteDescription(m.msg.sdp);
              else if (m.msg.t === "ice") await pc.addIceCandidate(m.msg.c);
            } catch (e) { /* */ }
          }
          if (dc.readyState === "open") break;
        }
      })();
      await opened;
      state.sync.status = "Syncing…"; tell();
      await exchange(dc, h);
    } finally {
      done = true;
      try { pc.close(); } catch (e) { /* */ }
    }
  }
  function exchange(dc, h) {
    return new Promise((resolve, reject) => {
      const waiting = {}, files = {};
      const timer = setTimeout(() => reject(new Error("The PC stopped answering")), 120000);
      const end = (e) => { clearTimeout(timer); if (e) reject(e); else resolve(); };
      channel(dc, async (m) => {
        try {
          if (m.t === "points") { const w = waiting["p" + m.id]; delete waiting["p" + m.id]; if (w) w(m); }
          else if (m.t === "list") { await take(dc, h, m); end(); }
          else if (m.t === "file") { (files[m.id] = files[m.id] || {})[m.part] = m.blob; const w = waiting["f" + m.id]; if (w && files[m.id].big && files[m.id].small) { delete waiting["f" + m.id]; w(files[m.id]); } }
          else if (m.t === "missing") { const w = waiting["f" + m.id]; delete waiting["f" + m.id]; if (w) w(null); }
        } catch (e) { end(e); }
      });
      // edits made here first (the PC's wins where it changed too), then the list
      (async () => {
        const recs = (await all()).filter((r) => r.src === "pc" && r.pending);
        for (const r of recs) {
          const ans = await new Promise((res) => { waiting["p" + r.key] = res; dc.send(JSON.stringify({ t: "points", id: r.key, base: r.pcV, sites: r.sites, plain: r.plain })); });
          r.pending = false;
          if (!ans.ok && ans.why === "changed") state.sync.replaced = (state.sync.replaced || 0) + 1;
          await save(r);
        }
        dc.send(JSON.stringify({ t: "list" }));
      })().catch(end);
      dc.__wait = (id) => new Promise((res) => { waiting["f" + id] = res; dc.send(JSON.stringify({ t: "get", id: id })); });
    });
  }
  async function take(dc, h, list) {
    const recs = (await all()).filter((r) => r.src === "pc"), keep = {};
    for (const p of list.pics || []) {
      keep[p.id] = 1;
      let rec = recs.find((r) => r.key === p.id);
      if (!rec || rec.v !== p.v) {
        const got = await dc.__wait(p.id);
        if (!got) continue;
        rec = Object.assign(rec || {}, { key: p.id, src: "pc", host: h.id, big: got.big, small: got.small, bytes: got.big.size + got.small.size, v: p.v, w: p.w, h: p.h });
      }
      Object.assign(rec, { name: p.name, sites: p.sites || [], plain: p.plain !== false, keep: p.keep || null, pcV: p.pcV, order: (list.pics || []).indexOf(p), pending: false });
      await save(rec);
    }
    for (const r of recs) if (!keep[r.key]) await del(r.key);
    return true;
  }

  // ---- start: by itself as the page opens, or (data-later on the script, viz.html) when the page says it's signed in
  const LATER = typeof document !== "undefined" && document.currentScript && document.currentScript.hasAttribute("data-later");
  let started = false;
  function start() {
    if (started) return;
    started = true;
    loadServer();
    loadDevice().then(() => {
      if (PC) hostStart().catch(() => {});
      else if (RTC) { queueSync(4000); setInterval(() => queueSync(0), 10 * 60 * 1000); }
    });
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { loadServer(); if (!PC && RTC) queueSync(1500); } });
  }
  if (typeof document !== "undefined" && typeof fetch === "function" && !LATER) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else setTimeout(start, 0);
  }

  return {
    state: state, onChange: (f) => { listeners.push(f); return () => { const i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); }; },
    loadServer: loadServer, loadDevice: loadDevice, prepare: prepare, guess: guess, snap: snap, skyline: skyline, pick: pick,
    addDevice: addDevice, editDevice: editDevice, orderDevice: orderDevice, dropDevice: dropDevice, cleanName: cleanName,
    devMax: DEV_MAX, devBytes: DEV_BYTES, isPc: !!PC, rtc: RTC, host: host, pcLink: pcLink, pcUnlink: pcUnlink, pcScan: pcScan, pcSavePoints: pcSavePoints,
    syncOn: syncOn, setSync: setSync, syncNow: syncNow, loadImage: loadImage, start: start,
  };
})();
if (typeof window !== "undefined") window.StormPics = StormPics;
