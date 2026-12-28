"use strict";
// What the page can ask of the app (window.StormAmpPC, preload.js): the Windows app's Bridge.cs, the same names and
// answers. `sync` answers at once; `later` ones are promises. A call missing here is missing in the page too, and the
// page leaves out what needs it (it checks for each call before offering its feature).
const os = require("os");
const autostart = require("./autostart");
const { Settings } = require("./settings");
const { songFrom } = require("./discord");

function makeBridge(a) {
  const set = a.set, D = a.downloads, M = a.music;
  const sync = {
    version: () => a.app.getVersion(),
    kbps: () => true,
    /** "linux": for the page's wording (Start When I Sign In, the Linux app). The Windows app has no such call. */
    platform: () => "linux",

    // ---- downloads, kept as files in the download folder (downloads.js; offline.js)
    saveTrack: (rk, quality) => D.save(String(rk), String(quality)),
    saveTracks: (json, quality) => D.saveAll(String(json), String(quality)),
    saveStatus: (rk) => D.status(String(rk)),
    saveStatuses: (json) => D.statuses(String(json)),
    cancelSave: (rk) => D.cancel(String(rk)),
    cancelSaves: (json) => D.cancelMany(String(json)),
    downloadsAway: () => D.waitingForServer,
    deleteTrack: (rk) => { D.delete(String(rk)); },
    savedTracks: () => D.saved(),
    savedSizes: () => D.savedSizes(),
    freeSpace: () => D.free(),
    setDownloadLists: () => { /* (Android Auto's: nothing here uses them) */ },
    openDownloadFolder: () => { a.later(() => a.openFolder(D.where)); },

    // ---- Music on this PC (pcmusic.js; local.js): answered by ppeLocalDone
    localMusic: () => true,
    localGranted: () => M.granted,
    localCall: (id, fn, arg) => { M.call(String(fn), String(arg)).then((json) => a.tell("ppeLocalDone", id, json)); },
    /** A music folder chosen (the desktop's folder picker): {ok, name} or {cancelled} or {error}. */
    localPickFolder: (id) => { a.later(async () => a.tell("ppeLocalDone", id, await a.pickMusicFolder())); },
    /** On a PC "allowing" is choosing a folder: {granted}. */
    localAsk: (id) => { a.later(async () => { if (!M.granted) await a.pickMusicFolder(); a.tell("ppeLocalDone", id, JSON.stringify({ granted: M.granted })); }); },
    localAppSettings: () => {},
    localArt: (id, size) => M.artUrl(String(id), Number(size) || 120),

    // ---- the app's own settings (Settings › This App)
    pcSettings: () => JSON.stringify({
      server: set.Server, homeServer: a.home.address, atHome: a.home.atHome, downloadFolder: set.downloads,
      defaultFolder: Settings.defaultDownloads, closeToTray: set.CloseToTray, musicFolders: M.foldersJson(), version: a.app.getVersion(),
      tray: a.trayShown(),
    }),
    setCloseToTray: (on) => { set.CloseToTray = !!on; set.save(); },
    localSearch: () => !!set.LocalSearch,
    setLocalSearch: (on) => { set.LocalSearch = !!on; set.save(); },

    // ---- Show On Discord (discord.js): only ever passed on while it's turned on
    discord: () => true,
    discordOn: () => !!set.Discord,
    discordStatus: () => a.discord.statusJson(),
    setDiscord: (on, appId) => a.discord.setOn(!!on, appId == null ? null : String(appId)),
    discordNowPlaying: (json) => {
      if (!set.Discord) return;
      const s = songFrom(json, set.Server);
      if (s !== undefined) a.discord.now(s);
    },

    // ---- YouTube Music uploads from this computer (ytm.js: ytmclient as a helper program; answers by ppeYtm)
    /** True only when the helper's in this copy: the page offers uploads from here only if so. */
    ytmUploads: () => a.ytm.available,
    ytmStatus: () => a.ytm.status(),
    ytmSignIn: () => { a.ytm.signIn(); },
    ytmSignOut: () => { a.ytm.signOut(); },
    ytmUpload: () => { a.ytm.upload(); },
    ytmMoveToServer: () => { a.ytm.moveToServer(); },
    ytmSignInForServer: () => { a.ytm.signInForServer(); },
    ytmUploadSongs: (json) => { a.ytm.uploadSongs(json == null ? "[]" : String(json)); },
    ytmCancel: () => { a.ytm.cancel(); },

    // ---- the Samsung TV app, signed and installed from here (tvsign.js: tvsign/ in the helper; Bridge.cs's tv* on Windows)
    /** This app can sign and install the Samsung TV app with the person's own certificates. */
    tvSign: () => true,
    /** How things stand (samsungtv.py's info(), "where": "app"), as last known: at once, never a secret. */
    tvState: () => a.tvsign.state(),
    /** One of the page's actions: answered by ppeTvDone(id, the new state or {error}); how a long one goes by ppeTv. */
    tvCall: (id, action, json) => { a.tvsign.call(Number(id), String(action || ""), json == null ? "{}" : String(json)); },

    // ---- Rip CD (rip.js: the Windows app's ripper in the helper): only an app that can read a CD says true. Whether this
    // person may rip at all, and to where, is the server's (S.can.rip, ripLibrary, ripFolder; ripcd.py checks again)
    rip: () => a.rip.available,
    ripStart: (json) => a.rip.start(json),
    ripStatus: () => a.rip.status(),
    ripSetOffset: (model, offset) => { a.rip.setOffset(String(model || ""), Number(offset)); },
    ripCancel: () => { a.rip.cancel(); },
    ripSkip: (track) => { a.rip.skip(Number(track)); },
    ripAgain: () => a.rip.again(),
    ripReports: () => a.rip.reports(),
    ripReport: (id) => a.rip.report(String(id || "")),
    ripEject: (drive) => { a.rip.eject(String(drive || "")); },
    /** {folder, isDefault}: where Rip To Folder puts things. */
    ripFolder: () => JSON.stringify({ folder: set.rips, isDefault: !(set.RipFolder && set.RipFolder.trim()) }),
    /** The last rip's folder (or the rip folder): never a folder the page names. */
    ripOpenFolder: () => {
      let f = "";
      try { f = JSON.parse(a.rip.status()).folder || ""; } catch { }
      a.later(() => a.openFolder(f && require("fs").existsSync(f) ? f : set.rips));
    },

    // ---- Thunderstorm's From My PC pictures (stormpics.js): the folder chosen answered by ppeStormDone
    stormFolder: () => a.storm.list(),
    stormPickFolder: (id) => { a.later(async () => a.tell("ppeStormDone", id, await a.pickStormFolder())); },
    stormUnlink: () => a.storm.unlink(),
    stormSavePoints: (name, json) => a.storm.savePoints(String(name), String(json)),
    stormHostName: () => os.hostname(),

    // (the page's names: "Start with Windows" is Start When I Sign In here)
    startWithWindows: () => { try { return autostart.isOn(); } catch { return false; } },
    setStartWithWindows: (on) => { try { autostart.set(!!on); return true; } catch { return false; } },

    // ---- full screen and the screen kept on
    fullScreen: () => a.full(),
    setFullScreen: (on) => { a.later(() => a.setFull(!!on)); },
    screenAwake: (on) => { a.later(() => a.awake(!!on)); },

    // ---- notifications (Settings › Notifications)
    notifyPrefs: () => a.notify.prefsJson(),
    setNotify: (kind, on) => a.notify.set(String(kind), !!on),

    // ---- updating (answers by ppeUpdate)
    appUpdate: () => a.updates.info(),
    checkUpdate: () => a.updates.check(true),
    updateAskDone: () => { a.updates.asked = false; },
    downloadUpdate: () => a.updates.download(),
    installUpdate: () => { a.later(() => a.installUpdate()); },

    changeServer: () => { a.later(() => a.askServer()); },
    quit: () => { a.later(() => a.quit()); },
  };
  const later = {
    /** Download Folder › Change: {ok, path, moved} or {cancelled} or {error}. */
    chooseDownloadFolder: () => a.chooseDownloadFolder(),
    /** The CD drives and the disc in each (an array, or {error}). */
    ripScan: () => a.rip.scan(),
    /** A few seconds of a track, to be named by its sound: {audio} or {error}. */
    ripClip: (drive, track, percent, disc) => a.rip.clip(drive, Number(track), Number(percent), disc),
    /** Another folder for Rip To Folder: {ok, folder} or {cancelled} or {error}. */
    ripPickFolder: () => a.pickRipFolder(),
  };
  // (the page offers Rip CD wherever StormAmpPC.rip exists, whatever it says: so without the helper, no rip calls at all)
  if (!a.rip.available) {
    for (const k of Object.keys(sync)) if (k === "rip" || k.startsWith("rip")) delete sync[k];
    delete later.ripScan; delete later.ripClip; delete later.ripPickFolder;
  }
  // (likewise the Samsung TV app installer: tvSign missing is the page's "not here")
  if (!(a.tvsign && a.tvsign.available)) { delete sync.tvSign; delete sync.tvState; delete sync.tvCall; }
  return { sync, later };
}

module.exports = { makeBridge };
