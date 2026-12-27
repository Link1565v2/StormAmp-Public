"use strict";
// The app's own questions to StormAmp (notifications, new releases, updates), signed in as the page is (its cookie),
// as the Windows app's ServerApi.cs. Throws an Error with .status (when there was one) when it can't get an answer.
const fs = require("fs");

const UA = "StormAmp-Linux/1.0";

class HttpError extends Error {
  constructor(msg, status) { super(msg); this.status = status; }
}

class ServerApi {
  /** baseUrl(): the address to use now (home.js base); cookie(fresh): Promise of the page's cookie header. */
  constructor(baseUrl, cookie) { this.baseUrl = baseUrl; this.cookie = cookie; }
  get base() { return this.baseUrl(); }

  async get(path, { timeout = 20000 } = {}) {
    for (let k = 0; ; k++) {
      const headers = { "User-Agent": UA };
      const c = await this.cookie(k > 0); if (c) headers.Cookie = c;
      const r = await fetch(this.base + path, { headers, redirect: "manual", signal: AbortSignal.timeout(timeout) });
      if (r.status === 401 && k === 0) continue;   // (the cookie read afresh: once)
      if (!r.ok) throw new HttpError(`HTTP ${r.status}`, r.status);
      return await r.json();
    }
  }

  /** A file to `to`, carrying on from what's there (Range); progress(bytes so far). */
  async download(path, to, progress = () => {}, signal) {
    let had = fs.existsSync(to) ? fs.statSync(to).size : 0;
    let r;
    for (;;) {
      const headers = { "User-Agent": UA };
      const c = await this.cookie(false); if (c) headers.Cookie = c;
      if (had > 0) headers.Range = `bytes=${had}-`;
      r = await fetch(this.base + path, { headers, redirect: "manual", signal });
      // (what's there is the whole file already, or more: asked for again from the start, once - as Windows, audit 4 Dec)
      if (r.status !== 416 || had === 0) break;
      try { await r.body?.cancel(); } catch { }
      had = 0;
    }
    if (!r.ok) throw new HttpError(`HTTP ${r.status}`, r.status);
    const cr = /^bytes (\d+)-/.exec(r.headers.get("content-range") || "");
    const resumed = had > 0 && r.status === 206 && cr && Number(cr[1]) === had;
    const out = fs.createWriteStream(to, { flags: resumed ? "a" : "w" });
    let n = resumed ? had : 0;
    try {
      for await (const chunk of r.body) {
        if (!out.write(chunk)) await new Promise((res) => out.once("drain", res));
        n += chunk.length; progress(n);
      }
    } finally {
      await new Promise((res) => out.end(res));
    }
  }
}

module.exports = { ServerApi, HttpError, UA };
