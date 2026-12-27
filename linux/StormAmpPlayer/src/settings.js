"use strict";
// The app's own settings (not StormAmp's: those are the person's, on the server), as the Windows app's Settings.cs:
// the same names, in settings.json in the app's data folder, written whole to a new file and then put in place.
const fs = require("fs");
const path = require("path");
const os = require("os");

const MAX_SERVERS = 8;

/** The app's data folder: STORMAMP_PLAYER_DATA (a test copy that leaves the real one alone), else
 *  $XDG_CONFIG_HOME/StormAmp Player (~/.config/StormAmp Player). */
function dataDir() {
  const t = process.env.STORMAMP_PLAYER_DATA;
  const d = t && t.length ? t
    : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "StormAmp Player");
  fs.mkdirSync(d, { recursive: true });
  return d;
}

/** ~/Music (XDG's music folder when it's set up), for the default download and rip folders. */
function musicDir() {
  try {
    const f = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "user-dirs.dirs");
    const m = /^XDG_MUSIC_DIR="(.*)"$/m.exec(fs.readFileSync(f, "utf8"));
    if (m) {
      const p = m[1].replace(/^\$HOME/, os.homedir());
      if (p && p !== os.homedir()) return p;
    }
  } catch { /* (no user-dirs: ~/Music) */ }
  return path.join(os.homedir(), "Music");
}

const DEFAULTS = () => ({
  Server: "",            // the StormAmp server's address, e.g. https://music.example.com (no slash at the end)
  HomeServer: "",        // the same server at home, e.g. http://192.168.1.10:8765 ("" none): home.js
  Servers: [],           // [{Web, Home}] used before, the last used first (Saved Servers)
  HomeSid: "", HomeSecret: "", HomeSecretFor: "",
  DownloadFolder: "",    // "" : the default (~/Music/StormAmp Downloads)
  CloseToTray: true,
  ToldTray: false,
  MusicFolders: [],
  LocalSearch: true,
  Discord: false,
  DiscordAppId: "",
  RipFolder: "",
  StormFolder: "",
  RipOffsets: {},
  Bounds: null,          // [x, y, width, height]
  Maximized: false,
});

class Settings {
  constructor(values) { Object.assign(this, DEFAULTS(), values || {}); if (!Array.isArray(this.Servers)) this.Servers = []; }

  static get file() { return path.join(dataDir(), "settings.json"); }

  static load() {
    for (const f of [Settings.file, Settings.file + ".bak"]) {
      try { if (fs.existsSync(f)) return new Settings(JSON.parse(fs.readFileSync(f, "utf8"))); }
      catch { /* (the copy before, then the defaults) */ }
    }
    return new Settings();
  }

  save() {
    const f = Settings.file, tmp = f + ".tmp";
    const o = {};
    for (const k of Object.keys(DEFAULTS())) o[k] = this[k];
    fs.writeFileSync(tmp, JSON.stringify(o, null, 2));
    if (fs.existsSync(f)) fs.copyFileSync(f, f + ".bak");
    fs.renameSync(tmp, f);
  }

  /** This server from now on, the one before it remembered. */
  use(web, home) {
    this._remember(this.Server, this.HomeServer);
    this._remember(web, home);
    this.Server = web; this.HomeServer = home || "";
  }
  _remember(web, home) {
    if (!web || !web.trim()) return;
    this.forget(web);
    this.Servers.unshift({ Web: web, Home: home || "" });
    if (this.Servers.length > MAX_SERVERS) this.Servers.length = MAX_SERVERS;
  }
  forget(web) {
    const w = String(web || "").toLowerCase();
    this.Servers = (this.Servers || []).filter((s) => s && String(s.Web || "").toLowerCase() !== w);
  }

  static get defaultDownloads() { return path.join(musicDir(), "StormAmp Downloads"); }
  get downloads() { return this.DownloadFolder && this.DownloadFolder.trim() ? this.DownloadFolder : Settings.defaultDownloads; }
  static get defaultRips() { return path.join(musicDir(), "StormAmp Rips"); }
  get rips() { return this.RipFolder && this.RipFolder.trim() ? this.RipFolder : Settings.defaultRips; }
}

/** (a test copy, STORMAMP_PLAYER_DATA: what happened, in trace.log there) */
function trace(what) {
  if (!process.env.STORMAMP_PLAYER_DATA) return;
  try { fs.appendFileSync(path.join(dataDir(), "trace.log"), `${new Date().toISOString().slice(11, 23)} ${what}\n`); } catch { }
}

module.exports = { Settings, dataDir, musicDir, trace, MAX_SERVERS };
