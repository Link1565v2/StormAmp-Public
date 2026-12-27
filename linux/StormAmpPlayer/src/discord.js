"use strict";
// "Listening to StormAmp" on the person's Discord profile, the Windows app's Discord.cs: the song, who it's by, the
// album's cover and a progress bar, while they play on this PC. Off until they turn it on (Settings › This App › Show
// On Discord) and paste a Discord Application ID of their own. It talks to the Discord app on this same PC over its
// local socket ($XDG_RUNTIME_DIR/discord-ipc-0..9, or the snap's or Flatpak's copy of it), so it only ever works beside
// the Discord desktop app, and only ever posts to the Discord signed in there. Nothing goes to Discord but what's
// shown: title, artist, album, and a public cover address (albumart.js: never this StormAmp server's).
const net = require("net");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");

const MIN_GAP = 4000;          // Discord's limit is 5 updates per 20 seconds: one every 4 s at most, only on a change
const SEEK_MS = 10000;
const ART_GRACE = 3000;
const OP_HANDSHAKE = 0, OP_FRAME = 1, OP_CLOSE = 2, OP_PING = 3, OP_PONG = 4;

/** Where Discord's sockets can be: the usual folder, and the snap's and Flatpak's (Discord, Vesktop, Canary, PTB). */
function socketDirs() {
  if (process.env.STORMAMP_DISCORD_DIR) return [process.env.STORMAMP_DISCORD_DIR];
  const run = process.env.XDG_RUNTIME_DIR || (typeof process.getuid === "function" ? `/run/user/${process.getuid()}` : os.tmpdir());
  const tmp = process.env.TMPDIR || process.env.TMP || process.env.TEMP || "/tmp";
  return [...new Set([run, path.join(run, "snap.discord"), path.join(run, "app", "com.discordapp.Discord"),
    path.join(run, "app", "com.discordapp.DiscordCanary"), path.join(run, "app", "dev.vencord.Vesktop"), path.join(run, ".flatpak", "dev.vencord.Vesktop", "xdg-run"), tmp])];
}

function fit(s, max) {
  s = String(s || "").trim();
  if ([...s].length > max) s = [...s].slice(0, max - 1).join("").trimEnd() + "…";
  return [...s].length === 1 ? s + " " : s;
}
function framed(op, obj) {
  const json = Buffer.from(JSON.stringify(obj == null ? {} : obj), "utf8");
  const b = Buffer.alloc(8 + json.length);
  b.writeUInt32LE(op, 0); b.writeUInt32LE(json.length, 4); json.copy(b, 8);
  return b;
}

class Discord {
  constructor(set, art) {
    this.set = set; this.art = art;
    this.want = null; this.wantAt = 0;
    this.sent = ""; this.sentStart = 0;
    this.sock = null; this.buf = Buffer.alloc(0); this.waiters = [];
    this.artKey = ""; this.artUrl = null; this.artWait = ""; this.artWaitFrom = 0;
    this.pausedFrom = 0; this.last = 0; this.nextTry = 0; this.backoff = 5;
    this.state = "off"; this.problem = null;
    this.pauseGrace = 2500;
    this.busy = false;
    this.timer = setInterval(() => this._tick(), 2000);
    if (this.timer.unref) this.timer.unref();
  }
  get appId() { return String(this.set.DiscordAppId || "").trim(); }

  statusJson() {
    return JSON.stringify({ on: !!this.set.Discord, hasApp: this.appId.length > 0, appId: this.appId,
      state: this.set.Discord ? this.state : "off", problem: this.problem });
  }
  setOn(on, appId) {
    this.set.Discord = !!on;
    if (appId != null) this.set.DiscordAppId = String(appId).trim();
    this.set.save();
    this.sent = ""; this.sentStart = 0; this.nextTry = 0; this.backoff = 5;
    this.problem = null;
    if (this.sock && appId != null) this._drop();   // (another Application ID: connected afresh)
    this._tick();
  }
  /** What's playing, from the page (null takes the status off). */
  now(s) { this.want = s; this.wantAt = Date.now(); this._tick(); }

  async _tick() {
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    try {
      do {
        this.again = false;
        if (!this.set.Discord || !this.appId) {
          if (this.sock) await this._clearAndDrop();
          this.state = "off";
          continue;
        }
        if (!this.sock) {
          if (Date.now() < this.nextTry) continue;
          if (!(await this._connect())) continue;
        }
        await this._sendIfChanged();
      } while (this.again);
    } catch {
      this._drop(); this.state = "waiting"; this.problem = null;
    } finally { this.busy = false; }
  }

  _candidates() {
    const out = [];
    for (const d of socketDirs()) for (let i = 0; i < 10; i++) { const p = path.join(d, "discord-ipc-" + i); try { if (fs.statSync(p).isSocket()) out.push(p); } catch { } }
    return out;
  }

  async _connect() {
    for (const p of this._candidates()) {
      let s;
      try {
        s = await new Promise((res, rej) => {
          const c = net.createConnection(p);
          const t = setTimeout(() => { c.destroy(); rej(new Error("timeout")); }, 1500);
          c.once("connect", () => { clearTimeout(t); res(c); });
          c.once("error", (e) => { clearTimeout(t); rej(e); });
        });
      } catch { continue; }
      this._attach(s);
      try {
        this._write(OP_HANDSHAKE, { v: 1, client_id: this.appId });
        const reply = await this._read(5000);
        if (!reply || reply.evt !== "READY") {
          // (a wrong Application ID ends up here: said so rather than looking broken, and not knocked on again soon)
          this.problem = (reply && reply.data && reply.data.message) || "Discord would not take that Application ID. Check it in the Discord Developer Portal.";
          this.state = "error";
          this._drop();
          this.nextTry = Date.now() + 5 * 60e3;
          return false;
        }
        this.state = "on"; this.problem = null; this.backoff = 5;
        this.sent = ""; this.sentStart = 0;
        this.reading = true;   // (from now on everything Discord says is read and passed over: _onData)
        return true;
      } catch { this._drop(); }
    }
    this.state = "waiting"; this.problem = null;
    this.nextTry = Date.now() + this.backoff * 1000;
    this.backoff = Math.min(this.backoff * 2, 60);
    return false;
  }

  _attach(s) {
    this.sock = s; this.buf = Buffer.alloc(0); this.reading = false;
    s.on("data", (d) => this._onData(s, d));
    // (only this connection's own going counts: one let go a moment ago closing now leaves the new one alone)
    const gone = () => { if (this.sock !== s) return; this.sock = null; this.state = this.set.Discord ? "waiting" : "off"; this.sent = ""; this._wake(null); };
    s.on("close", gone); s.on("error", gone);
  }
  _onData(s, d) {
    if (this.sock !== s) return;
    this.buf = Buffer.concat([this.buf, d]);
    while (this.buf.length >= 8) {
      const op = this.buf.readUInt32LE(0), len = this.buf.readUInt32LE(4);
      if (len > (1 << 20)) { s.destroy(); return; }
      if (this.buf.length < 8 + len) return;
      let node = null; try { node = len ? JSON.parse(this.buf.toString("utf8", 8, 8 + len)) : null; } catch { }
      this.buf = this.buf.subarray(8 + len);
      if (op === OP_PING) { try { this._write(OP_PONG, node); } catch { } continue; }
      if (op === OP_CLOSE) {
        this._wake({ evt: "CLOSE", data: { message: node && node.message } });
        s.destroy(); return;
      }
      if (!this.reading) { this._wake(node); continue; }
      if (node && node.evt === "ERROR") this.problem = (node.data && node.data.message) || "Discord would not show that";
    }
  }
  _wake(node) { const w = this.waiters.shift(); if (w) w(node); }
  _read(ms) {
    return new Promise((res, rej) => {
      const t = setTimeout(() => { this.waiters = this.waiters.filter((x) => x !== done); rej(new Error("Discord didn't answer")); }, ms);
      const done = (n) => { clearTimeout(t); res(n); };
      this.waiters.push(done);
    });
  }
  _write(op, obj) { if (!this.sock) throw new Error("Not connected to Discord"); this.sock.write(framed(op, obj)); }

  async _sendIfChanged() {
    let s = this.want; const at = this.wantAt;
    if (s && !s.playing) {
      if (!this.pausedFrom) this.pausedFrom = Date.now();
      if (Date.now() - this.pausedFrom < this.pauseGrace) return;
      s = null;   // paused: off the profile (Discord can't show a stopped clock)
    } else this.pausedFrom = 0;
    const activity = s ? await this._build(s, at) : null;
    const start = activity && activity.timestamps ? activity.timestamps.start : 0;
    const shape = activity ? { ...activity } : null;
    if (shape) delete shape.timestamps;
    const payload = shape ? JSON.stringify(shape) : "";
    if (payload === this.sent && Math.abs(start - this.sentStart) < SEEK_MS) return;
    if (Date.now() - this.last < MIN_GAP) return;   // (too soon: the 2 s tick comes back to it)
    this._write(OP_FRAME, { cmd: "SET_ACTIVITY", nonce: crypto.randomUUID(), args: { pid: process.pid, activity } });
    this.last = Date.now();
    this.sent = payload; this.sentStart = start;
  }

  async _build(s, at) {
    const o = { type: 2, details: fit(s.title, 128) };   // 2: "Listening to"
    if (String(s.artist || "").trim()) o.state = fit(s.artist, 128);
    let art = s.art, hold = false;
    if (!art) {
      // (for a song of your own library the page brings the server's public cover address a moment later: the name
      // lookup holds back a few seconds first, so it isn't done for every song)
      const key = `${s.artist}\0${s.album}\0${s.title}`;
      if (key !== this.artKey) {
        if (this.artWait !== key) { this.artWait = key; this.artWaitFrom = Date.now(); }
        if (Date.now() - this.artWaitFrom < ART_GRACE) hold = true;
        else { this.artUrl = await this.art.find(s.artist, s.album, s.title); this.artKey = key; }
      }
      if (!hold) art = this.artUrl;
    }
    const assets = {};
    if (art) assets.large_image = art;
    if (String(s.album || "").trim().length > 1) assets.large_text = fit(s.album, 128);
    if (Object.keys(assets).length) o.assets = assets;
    if (s.playing && s.durMs > 1000) {
      const pos = Math.min(s.durMs, Math.max(0, s.posMs));
      o.timestamps = { start: at - pos, end: at - pos + s.durMs };
    }
    return o;
  }

  async _clearAndDrop() {
    if (this.sock) { try { this._write(OP_FRAME, { cmd: "SET_ACTIVITY", nonce: crypto.randomUUID(), args: { pid: process.pid, activity: null } }); } catch { } }
    this._drop();
  }
  _drop() { const s = this.sock; this.sock = null; if (s) { try { s.end(); s.destroy(); } catch { } } this.sent = ""; this.sentStart = 0; }

  /** Quitting: the status taken off rather than left there (written, then let go; never waits). */
  close() {
    clearInterval(this.timer);
    const s = this.sock;
    if (s) { try { s.end(framed(OP_FRAME, { cmd: "SET_ACTIVITY", nonce: crypto.randomUUID(), args: { pid: process.pid, activity: null } })); } catch { } }
    this.sock = null;
  }
}

/** A cover address from the page: a public https one, or the server's own "/nowart/..." (only when the server's
 *  address is https: Discord fetches it itself). Anything else of the server's is dropped. */
function artFrom(u, server) {
  if (typeof u !== "string" || !u.trim() || u.length > 512) return null;
  if (u.startsWith("/nowart/")) {
    const home = String(server || "").replace(/\/+$/, "");
    if (!/^https:\/\//i.test(home)) return null;
    u = home + u;
  }
  try { return new URL(u).protocol === "https:" ? u : null; } catch { return null; }
}

/** The page's now-playing JSON as a song, or null (nothing playing); undefined for nonsense (changes nothing). */
function songFrom(json, server) {
  let o;
  try { o = JSON.parse(json == null ? "null" : json); } catch { return undefined; }
  if (!o || typeof o !== "object" || typeof o.title !== "string" || !o.title.trim()) return null;
  return { title: o.title, artist: typeof o.artist === "string" ? o.artist : "", album: typeof o.album === "string" ? o.album : "",
    durMs: Number(o.durMs) || 0, posMs: Number(o.posMs) || 0, playing: o.playing === true, art: artFrom(o.art, server) };
}

module.exports = { Discord, artFrom, songFrom, socketDirs, fit };
