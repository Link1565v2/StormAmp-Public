"use strict";
// The app's .NET half: stormamp-helper (linux/helper), code the Windows app already has, run unchanged. One process a
// job ("ytm", "rip"), started here and talked to over its stdin/stdout, one JSON object a line (each job's lines are
// written out in linux/helper/<Job>.cs). This is the part both jobs share: finding it, starting it again if it stops,
// and sending it the server's address and the page's cookie whenever they change.
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { EventEmitter } = require("events");

/** Where the helper is: STORMAMP_HELPER, else beside the packaged app (resources/helper), else helper/<arch> in a checkout. */
function helperPath(resources, packaged) {
  if (process.env.STORMAMP_HELPER) return process.env.STORMAMP_HELPER;
  return packaged ? path.join(resources, "helper", "stormamp-helper") : path.join(__dirname, "..", "helper", process.arch, "stormamp-helper");
}

class HelperJob extends EventEmitter {
  /**
   * @param {string} job "ytm" or "rip"
   * @param {object} o
   * @param {string} o.exe the helper
   * @param {string[]} [o.args] anything before the job's name (the checks run a stand-in under node)
   * @param {string} o.dataDir this app's data folder
   * @param {() => string} o.base the server's address now (the home one while it answers)
   * @param {() => Promise<string|null>} o.cookie the page's sign-in cookie
   * @param {() => string} [o.web] the server's web address
   * @param {boolean} [o.lazy] started at the first call rather than now
   */
  constructor(job, o) {
    super();
    this.job = job;
    this.o = o;
    this.child = null;
    this.closing = false;
    this.fails = 0;
    this.sent = "";
    this.q = Promise.resolve();
    this.there = (() => { try { fs.accessSync(o.exe, fs.constants.X_OK); return true; } catch { return false; } })();
    if (!this.there) return;
    if (!o.lazy) this._start();
    this.pushTimer = setInterval(() => this._push(), 5000);
    this.pushTimer.unref?.();
  }

  /** Whether this copy of the app has the helper at all: the page is offered the feature only if so. */
  get available() { return this.there; }

  _start() {
    if (this.closing || this.child) return;
    let c;
    try {
      c = spawn(this.o.exe, [...(this.o.args || []), this.job, "--data", this.o.dataDir], { stdio: ["pipe", "pipe", "pipe"] });
    } catch (e) { this._died(e.message); return; }
    this.child = c;
    this.sent = "";
    let buf = "";
    c.stdout.setEncoding("utf8");
    c.stdout.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        let m;
        try { m = JSON.parse(line); } catch { continue; }
        if (m && typeof m === "object") { this.fails = 0; this.line(m); }
      }
    });
    c.stderr.setEncoding("utf8");
    c.stderr.on("data", (d) => this.emit("log", String(d).trim()));
    c.stdin.on("error", () => {});
    c.on("error", (e) => this._died(e.message, c));
    c.on("exit", (code) => this._died("exit " + code, c));
    this._push();
  }

  _died(why, c) {
    if (c && this.child !== c) return;
    this.child = null;
    if (this.closing) return;
    this.emit("log", "helper stopped: " + why);
    this.stopped();
    const wait = Math.min(60e3, 2000 * 2 ** Math.min(this.fails++, 5));
    setTimeout(() => this._start(), wait).unref?.();
  }

  /** A line from the helper (each job's own). */
  line(_m) { }
  /** The helper stopped unexpectedly (it's started again in a moment). */
  stopped() { }

  send(o) {
    const c = this.child;
    if (!c || !c.stdin.writable) return false;
    try { c.stdin.write(JSON.stringify(o) + "\n"); return true; } catch { return false; }
  }

  /** The server's address and the sign-in cookie, sent again whenever they change. */
  async _push() {
    if (!this.child) return;
    let cookie = null;
    try { cookie = await this.o.cookie(); } catch { }
    const set = { base: String(this.o.base() || ""), web: String((this.o.web && this.o.web()) || ""), cookie: cookie || null };
    const s = JSON.stringify(set);
    if (s === this.sent) return;
    if (this.send({ set })) this.sent = s;
  }

  /** Refused at once (the page's call throws) if there's no helper; else sent after the latest address and cookie,
   *  in the order asked. */
  op(what, more) {
    const [name, is] = this.said || ["This", "is"];
    if (!this.there) throw new Error(`${name} ${is === "are" ? "aren't" : "isn't"} in this copy of StormAmp`);
    if (!this.child && this.o.lazy && this.fails === 0) this._start();
    if (!this.child) throw new Error(`${name} ${is} starting again; try in a moment`);
    this.q = this.q.then(() => this._push()).catch(() => {}).then(() => { this.send({ op: what, ...more }); });
  }

  /** The app is closing: the helper ends when its stdin closes (given a moment to tidy up, then stopped). */
  close() {
    this.closing = true;
    clearInterval(this.pushTimer);
    const c = this.child;
    this.child = null;
    if (!c) return;
    try { c.stdin.end(); } catch { }
    setTimeout(() => { try { c.kill(); } catch { } }, 4000).unref?.();
  }
}

module.exports = { HelperJob, helperPath };
