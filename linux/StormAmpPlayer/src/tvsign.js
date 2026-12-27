"use strict";
// The Samsung TV app signed with the person's own certificates and installed on their own TVs from here: the Windows
// app's tvsign (MainForm's TvApps), done by the same code (tvsign/), in the helper's "tvsign" job (helper.js;
// linux/helper/TvSign.cs). The certificates' passwords are kept by it, in ~/.local/share/stormamp (a file only this
// user can read), never by this app, and never sent anywhere.
//
// The page sees the Windows calls (bridge.js tv*): tvState answers at once with the last state the helper sent, every
// change goes to the page as ppeTv, and each tvCall is answered by ppeTvDone(id, the new state or {error}).
// Started with the app (not at the first call): automatic updates and updates asked for with an API key (the relay)
// work while the app is open, whether or not the page is.
const { HelperJob } = require("./helper");

const IDLE = JSON.stringify({ phase: "idle", detail: "", error: "", progress: 0, results: [], by: "", at: 0, busy: false,
  tizen: "", tizenFrom: "", chosen: "", canFetch: false, fetchMB: 0, licence: "", docker: false, where: "app", app: "", appOk: false,
  addresses: [], auto: false, profiles: [], tvs: [], found: [], relay: { connected: false, note: "" } });
const ACTIONS = new Set(["update", "check", "find", "tizen", "tizenremove", "tizenpath", "certs", "profile", "forgetprofile",
  "addtv", "edittv", "removetv", "auto"]);

class TvSign extends HelperJob {
  /** As HelperJob's, and o.tell(fn, id, json): an answer to the page (main.js A.tell). */
  constructor(o) {
    super("tvsign", o);
    this.said = ["The Samsung TV app installer", "is"];
    this.json = this.json || IDLE;
    this.calls = new Map();
    this.callId = 0;
  }

  line(m) {
    if (m.state && typeof m.state === "object") this._state(JSON.stringify(m.state));
    if (Number.isInteger(m.done)) {
      const w = this.calls.get(m.done);
      if (w) { this.calls.delete(m.done); w(JSON.stringify(m.result && typeof m.result === "object" ? m.result : { error: "No answer" })); }
    }
  }

  stopped() {
    for (const [, w] of this.calls) w(JSON.stringify({ error: "The Samsung TV app installer stopped unexpectedly; try again in a moment" }));
    this.calls.clear();
    let was = {};
    try { was = JSON.parse(this.json); } catch { }
    if (was.busy) this._state(JSON.stringify({ ...was, busy: false, phase: "error", error: "The Samsung TV app installer stopped unexpectedly" }));
  }

  _state(json) {
    this.json = json;
    this.emit("changed", json);
  }

  // ---- what the page asks for (bridge.js; Bridge.cs on Windows)
  /** How things stand, as last known; the page looking is also a moment to ask the server again (the helper decides). */
  state() { if (this.child) this.send({ op: "look" }); return this.json || IDLE; }

  /** One of the page's actions: answered by o.tell("ppeTvDone", id, json), never thrown. */
  call(id, action, json) {
    const answer = (r) => this.o.tell("ppeTvDone", id, r);
    action = String(action || "");
    if (!ACTIONS.has(action)) { answer(JSON.stringify({ error: "That isn't something this app does" })); return; }
    let args = {};
    try { args = JSON.parse(json || "{}"); } catch { args = {}; }
    if (!args || typeof args !== "object" || Array.isArray(args)) args = {};
    const n = ++this.callId;
    this.calls.set(n, answer);
    try { this.op("call", { call: n, action, args }); }
    catch (e) { this.calls.delete(n); answer(JSON.stringify({ error: String(e && e.message || e) })); }
  }

  /** Sent as {call, action, args} (not {op: ...}): HelperJob's op() puts "op" on everything it sends. */
  op(what, more) {
    if (what !== "call") return super.op(what, more);
    const [name, is] = this.said;
    if (!this.there) throw new Error(`${name} isn't in this copy of StormAmp`);
    if (!this.child) throw new Error(`${name} ${is} starting again; try in a moment`);
    this.q = this.q.then(() => this._push()).catch(() => {}).then(() => { this.send(more); });
  }
}

module.exports = { TvSign, IDLE };
