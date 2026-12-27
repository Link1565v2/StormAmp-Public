"use strict";
// The server's home address, as the Windows app's Home.cs: e.g. http://192.168.1.10:8765, used instead of the web
// address for the page's requests (main.js homeProxy) and the app's own while it answers, and only once it has proved
// it is this server (app.py /api/home/secret + /api/home/proof). Checked when the app starts, when the PC wakes, and
// 15 s after it was last checked whenever the address is wanted.
const crypto = require("crypto");
const { EventEmitter } = require("events");

class Home extends EventEmitter {
  /** set: Settings; cookie(): Promise of the page's cookie header (as last read). */
  constructor(set, cookie) {
    super();
    this.set = set; this.cookie = cookie;
    this._at = false; this._checkedAt = 0; this._checking = null; this._secretAskedAt = 0;
    this.check();
  }

  get address() { return String(this.set.HomeServer || "").trim().replace(/\/+$/, ""); }
  /** The home address answered (as this server) when last asked. */
  get atHome() { return this._at && this.address.length > 0; }
  /** The address to use now: the home one while it answers, else the web one. */
  get base() {
    if (this.address.length > 0 && Date.now() - this._checkedAt > 15000) this.check();
    return this.atHome ? this.address : String(this.set.Server || "").replace(/\/+$/, "");
  }

  check() { this.checkNow(); }

  /** One check at a time: a second caller while one's going gets that one's promise. */
  checkNow() {
    const h = this.address;
    if (!h) { this._setAt(false); return Promise.resolve(); }
    if (this._checking) return this._checking;
    this._checking = (async () => {
      let up = false;
      try { up = await this._isOurs(h); } catch { }
      finally { this._checkedAt = Date.now(); this._checking = null; }
      this._setAt(up && h === this.address);
    })();
    return this._checking;
  }

  /** A request to the home address couldn't connect: asked again whether it's there. */
  failed() { this.check(); }

  async _secret(web, fresh) {
    const s = this.set;
    if (!fresh && s.HomeSecretFor === web && s.HomeSid && s.HomeSecret) return { sid: s.HomeSid, secret: s.HomeSecret };
    const cookie = await this.cookie();
    if (!cookie) return null;                                     // (not signed in yet)
    if (Date.now() - this._secretAskedAt < 30000) return null;
    this._secretAskedAt = Date.now();
    const r = await fetch(web + "/api/home/secret", { headers: { Cookie: cookie }, redirect: "manual", signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const d = await r.json();
    const sid = String(d.sid || ""), secret = String(d.secret || "");
    if (!/^[0-9a-fA-F]{16}$/.test(sid) || !secret) return null;
    s.HomeSid = sid; s.HomeSecret = secret; s.HomeSecretFor = web;
    try { s.save(); } catch { }
    return { sid, secret };
  }

  /** Whether h answers, and as this server. A wrong answer or a 404 (the kept secret's sign-in has ended) has the
   *  secret asked for once more before it's taken as not ours. */
  async _isOurs(h) {
    const web = String(this.set.Server || "").replace(/\/+$/, "");
    for (const fresh of [false, true]) {
      const sec = await this._secret(web, fresh);
      if (!sec) return false;
      const n = crypto.randomBytes(16).toString("hex");
      const r = await fetch(`${h}/api/home/proof?sid=${sec.sid}&n=${n}`, { redirect: "manual", signal: AbortSignal.timeout(8000) });
      if (r.status === 404 && !fresh) continue;
      if (!r.ok) return false;
      const got = Buffer.from(String((await r.json()).proof || ""), "ascii");
      const want = Buffer.from(crypto.createHmac("sha256", Buffer.from(sec.secret, "ascii")).update(n, "ascii").digest("hex"), "ascii");
      if (got.length === want.length && crypto.timingSafeEqual(got, want)) return true;
    }
    return false;
  }

  _setAt(at) {
    if (this._at === at) return;
    this._at = at;
    this.emit("changed");
  }
}

module.exports = { Home };
