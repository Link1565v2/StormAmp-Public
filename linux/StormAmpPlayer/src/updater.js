"use strict";
// The app updating itself from the StormAmp server, as the Windows app's Updater.cs (app.py /api/app/linux, the
// packages linux/publish.sh put in the server's linuxapp folder): asked 2 minutes after it starts and every 6 hours
// (or Settings' Check for Updates); a newer version is offered (the page asks, and a notification says so), downloaded
// when the person says (checked against the server's size and SHA-256, and only if signed with StormAmp's key), then
// installed the way this copy was installed:
//   AppImage: the new file put in place of this one (Linux lets a running file be replaced), at Install Now or Quit;
//   .deb / Arch package: installed by apt or pacman through pkexec (the desktop asks for the password), Install Now only.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn, execFile } = require("child_process");
const { EventEmitter } = require("events");
const { dataDir } = require("./settings");

const EVERY = 6 * 3600e3;

/** The public half of the key linux/publish.py signs each package's description with (ECDSA P-256, SPKI, base64): the
 *  Linux app's own (private/release-signing/linux-app-key.pem, made 27 Dec 2026), not the Windows app's. The signed text
 *  starts "StormAmpPlayerLinux|" and names the package, so no other signature can pass for one of these. */
const PUBLIC_KEY = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEM+GvL8GHUDfGSronIy97/12W4F8+oZdScPdDLmOpP3NFCSynsVU7slOM1cVMQLYA+p5fIS9fBAbw9HeP0IsLow==";

/** kind: the package's name on the server, "appimage-x64" and so on. */
function signed(kind, version, size, sha256, signature, publicKey = PUBLIC_KEY) {
  try {
    const key = crypto.createPublicKey({ key: Buffer.from(publicKey, "base64"), format: "der", type: "spki" });
    const data = Buffer.from(`StormAmpPlayerLinux|${kind}|${version}|${size}|${String(sha256).toLowerCase()}`, "ascii");
    return crypto.verify("sha256", data, { key, dsaEncoding: "der" }, Buffer.from(String(signature || ""), "base64"));
  } catch { return false; }
}

/** 1.0.10 > 1.0.9; anything unreadable is 0. */
function cmp(a, b) {
  const p = (s) => (/^\d+(\.\d+){0,3}$/.test(s || "") ? s.split(".").map(Number) : [0]);
  const x = p(a), y = p(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; }
  return 0;
}

/** How this copy was installed: "appimage", "deb", "pacman", or "" (run from the source, or unpacked by hand: it doesn't
 *  update). A package is told by the system's own record of it (electron-builder leaves no mark of its own in one). */
function installKind(app, root = "/", execPath = process.execPath) {
  if (process.env.APPIMAGE && fs.existsSync(process.env.APPIMAGE)) return "appimage";
  if (!app.isPackaged) return "";
  let exe = execPath;
  try { exe = fs.realpathSync(exe); } catch { }
  const mine = (list) => { try { return fs.readFileSync(list, "utf8").split("\n").some((l) => l.trim() === exe || "/" + l.trim().replace(/^\/+/, "") === exe); } catch { return false; } };
  if (mine(path.join(root, "var/lib/dpkg/info/stormamp-player.list"))) return "deb";
  try {
    const local = path.join(root, "var/lib/pacman/local");
    for (const d of fs.readdirSync(local))
      if (/^stormamp-player-\d/.test(d) && mine(path.join(local, d, "files"))) return "pacman";
  } catch { }
  return "";
}

const EXT = { appimage: ".AppImage", deb: ".deb", pacman: ".pkg.tar.xz" };

class Updater extends EventEmitter {
  constructor(app, api, notifyOn, toast) {
    super();
    this.app = app; this.api = api; this.notifyOn = notifyOn; this.toast = toast;
    this.kind = installKind(app);
    /** The package this copy updates from: its kind and Node's name for its arch ("appimage-x64"), as app.py names them
     *  and as each one's signature says (so an arm64 package can't be passed off for an x64 one). */
    this.pkg = this.kind ? `${this.kind}-${process.arch}` : "";
    this.dir = path.join(dataDir(), "update");
    this.publicKey = PUBLIC_KEY;   // (a check's own key in the checks)
    this.busy = false; this.state = "idle"; this.name = ""; this.error = ""; this.size = 0;
    this.last = 0; this.toldOf = ""; this.asked = false;
  }

  get installed() { return this.app.getVersion(); }
  _readyFile(v) { return path.join(this.dir, `StormAmpPlayer-${v}${EXT[this.kind] || ""}`); }

  /** The version downloaded and checked, waiting to be installed, or null. */
  ready() {
    if (!this.kind) return null;
    try {
      for (const f of fs.readdirSync(this.dir)) {
        const m = /^StormAmpPlayer-(\d+(?:\.\d+){1,3})(\.AppImage|\.deb|\.pkg\.tar\.xz)$/.exec(f);
        if (m && m[2] === EXT[this.kind] && cmp(m[1], this.installed) > 0) return m[1];
      }
    } catch { }
    return null;
  }

  /** {installed, state, name, error, asked, size, pc, how} (as Windows' Info, with how it installs). */
  info() {
    const ready = this.ready();
    const st = ready && this.state !== "installing" && this.state !== "downloading" ? "ready" : this.state;
    return JSON.stringify({ installed: this.installed, state: st, name: st === "ready" ? ready : this.name, error: this.error,
      asked: this.asked, size: this.size, pc: true, how: this.kind || "none" });
  }
  _tell(state, name = "", error = "") {
    this.state = state; this.name = name; this.error = error;
    this.emit("status", this.info());
  }

  /** Now and then (the timer), or now (force: Check for Updates); fetch: download one found. */
  check(force = false, fetch = false) {
    if (this.busy) { this.emit("status", this.info()); return; }
    if (!this.api.base) return;
    if (!this.kind) { if (force) this._tell("error", "", "This copy runs from StormAmp's source, so it doesn't update itself"); return; }
    if (!force && Date.now() - this.last < EVERY) return;
    this.busy = true;
    this._tell("checking");
    this._check(fetch).finally(() => { this.busy = false; });
  }

  async _check(fetch) {
    try {
      this.last = Date.now();
      const r = await this.api.get("/api/app/linux");
      const v = typeof r?.version === "string" ? r.version : "0";
      const p = (r?.packages || {})[this.pkg] || {};
      const size = Number(p.size) || 0, sha = String(p.sha256 || "");
      this.size = size;
      fs.mkdirSync(this.dir, { recursive: true });
      for (const f of fs.readdirSync(this.dir))   // (old ones, or installed)
        if (!f.startsWith(`StormAmpPlayer-${v}.`)) try { fs.rmSync(path.join(this.dir, f), { force: true }); } catch { }
      if (cmp(v, this.installed) <= 0 || !size) { this._tell("current"); return; }
      if (!signed(this.pkg, v, size, sha, p.signature, this.publicKey)) {
        this._tell("error", "", `StormAmp offers version ${v}, but it isn't signed with StormAmp's key, so it wasn't taken`);
        return;
      }
      if (this.ready() === v) { this._tell("ready"); return; }
      if (!fetch) {
        this._tell("available", v);
        if (this.toldOf !== v && this.notifyOn("update")) {
          this.toldOf = v;
          this.toast(`A newer StormAmp Player is available (${v})`, `Click to update (about ${mb(size)}).`, false, "update");
        }
        return;
      }
      this._tell("downloading", v);
      const part = path.join(this.dir, `StormAmpPlayer-${v}.part`);
      let had = fs.existsSync(part) ? fs.statSync(part).size : 0;
      if (had > size) { fs.rmSync(part); had = 0; }
      if (had !== size) await this.api.download(`/api/app/linux/${this.pkg}?v=${encodeURIComponent(v)}`, part);
      const sum = await sha256(part);
      if (fs.statSync(part).size !== size || sum !== sha.toLowerCase()) {
        fs.rmSync(part, { force: true });
        throw new Error("the download didn't match the server's copy");
      }
      fs.renameSync(part, this._readyFile(v));
      this._tell("ready");
    } catch (e) {
      this._tell("error", "", e.status === 401 ? "Sign in first" : e.status ? "StormAmp said " + e.message
        : e.name === "TimeoutError" || e.name === "TypeError" ? "no connection to StormAmp" : e.message);
    }
  }

  download() { this.check(true, true); }

  /** Can the waiting update go in at Quit, without asking anything? (an AppImage only: a package asks for a password) */
  get quietInstall() { return this.kind === "appimage" && !!this.ready(); }

  /** The waiting update put in place: resolves true if it was (then restart: the new version started). */
  async install(restart) {
    const v = this.ready();
    if (!v) return false;
    const file = this._readyFile(v);
    try {
      this._tell("installing", v);
      if (this.kind === "appimage") {
        const me = process.env.APPIMAGE, tmp = me + ".new";
        fs.copyFileSync(file, tmp);
        fs.chmodSync(tmp, 0o755);
        fs.renameSync(tmp, me);
        try { fs.rmSync(file); } catch { }
        if (restart) spawn(me, ["--after-update"], { detached: true, stdio: "ignore" }).unref();
        return true;
      }
      const cmd = this.kind === "deb" ? ["/usr/bin/apt-get", "install", "-y", file] : ["/usr/bin/pacman", "-U", "--noconfirm", file];
      await new Promise((res, rej) => execFile("pkexec", cmd, { timeout: 10 * 60e3 }, (err, _out, errOut) => {
        if (!err) return res();
        // (126/127: the password window was closed, or nothing could ask for it)
        rej(new Error(err.code === 126 ? "The update wasn't installed: the password wasn't given"
          : err.code === 127 ? "Nothing on this desktop could ask for your password. Install it in a terminal: " + cmd.join(" ")
          : (String(errOut || "").trim().split("\n").pop() || err.message)));
      }));
      try { fs.rmSync(file); } catch { }
      if (restart) spawn("/usr/bin/stormamp-player", ["--after-update"], { detached: true, stdio: "ignore" }).unref();
      return true;
    } catch (e) {
      this._tell("error", "", e.code === "EACCES" || e.code === "EPERM"
        ? `Linux won't let StormAmp change ${path.dirname(process.env.APPIMAGE || "")}: put the AppImage in a folder of your own` : e.message);
      return false;
    }
  }
}

function mb(n) { return n <= 0 ? "a few MB" : `${Math.max(1, Math.round(n / 1048576))} MB`; }

function sha256(file) {
  return new Promise((res, rej) => {
    const h = crypto.createHash("sha256");
    fs.createReadStream(file).on("data", (d) => h.update(d)).on("error", rej).on("end", () => res(h.digest("hex")));
  });
}

module.exports = { Updater, signed, cmp, installKind, PUBLIC_KEY };
