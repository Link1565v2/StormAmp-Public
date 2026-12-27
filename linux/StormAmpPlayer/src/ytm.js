"use strict";
// YouTube Music uploads from this computer: the Windows app's YtmUploads.cs, done by the same code (ytmclient), in the
// helper's "ytm" job (helper.js; linux/helper/Ytm.cs). The sign-in is kept by it, in ~/.local/share/stormamp (a file
// only this user can read), never by this app.
//
// The page sees the Windows calls (bridge.js ytm*): the status is the last one the helper sent, so ytmStatus answers
// at once, and every change goes to the page as ppeYtm, as on Windows.
const { HelperJob } = require("./helper");

const IDLE = JSON.stringify({ signedIn: false, account: "", kept: "", browser: null, running: false, note: "", move: null, error: null, run: null,
  relay: { connected: false, served: 0, refused: 0, note: "" } });

class Ytm extends HelperJob {
  /** As HelperJob's, and o.confirm(to) → Promise<boolean>: the app's own question before a sign-in leaves this computer. */
  constructor(o) {
    super("ytm", o);
    this.said = ["YouTube Music uploads", "are"];
    this.json = this.json || IDLE;
  }

  get running() { try { return !!JSON.parse(this.json).running; } catch { return false; } }

  line(m) {
    if (m.status && typeof m.status === "object") this._status(JSON.stringify(m.status));
    if (Number.isInteger(m.confirm)) {
      const id = m.confirm, to = String(m.to || "");
      Promise.resolve().then(() => this.o.confirm(to)).catch(() => false)
        .then((yes) => this.send({ answer: id, yes: !!yes }));
    }
  }

  stopped() {
    const was = (() => { try { return JSON.parse(this.json); } catch { return {}; } })();
    this._status(JSON.stringify({ ...JSON.parse(IDLE), signedIn: !!was.signedIn, account: was.account || "", kept: was.kept || "",
      note: "YouTube Music uploads stopped unexpectedly; starting them again…" }));
  }

  _status(json) {
    this.json = json;
    this.emit("changed", json);
  }

  // ---- what the page asks for (bridge.js; YtmUploads.cs on Windows)
  /** How things stand; the page looking is also a moment to ask StormAmp again (the helper decides how often). */
  status() { if (this.child) this.send({ op: "look" }); return this.json || IDLE; }
  signIn() { this.op("signIn"); }
  signOut() { this.op("signOut"); }
  upload() { this.op("upload"); }
  moveToServer() { this.op("moveToServer"); }
  signInForServer() { this.op("signInForServer"); }
  cancel() { this.op("cancel"); }
  /** Only these songs (ratingKeys) of those waiting: a song's Upload My File. Refused while uploads are going. */
  uploadSongs(json) {
    if (this.running) throw new Error("Uploads are going already: it's sent with them if it's waiting.");
    let rks;
    try { rks = JSON.parse(json || "[]"); } catch { rks = []; }
    const only = (Array.isArray(rks) ? rks : []).map(String).filter((r) => /^\d{1,19}$/.test(r));
    if (!only.length) throw new Error("No song to upload");   // (never "all of them")
    this.op("uploadSongs", { songs: only });
  }
}

module.exports = { Ytm, IDLE };
