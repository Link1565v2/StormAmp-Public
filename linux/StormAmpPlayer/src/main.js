"use strict";
// StormAmp Player for Linux: StormAmp's web app (the server's own pages, as a browser has them) in Electron's
// Chromium, the Linux side of the Windows app (windows/StormAmpPlayer, WebView2). The same engine, so the page works
// the same; Chromium turns the page's Media Session into MPRIS by itself, so media keys and the desktop's media
// controls reach it as Windows' do. The app's part: the tray (the window's ✕ hides it there and the music carries on),
// notifications, full screen, start when signed in, the home address, self-update, and window.StormAmpPC (bridge.js).
const fs = require("fs");
const path = require("path");
const {
  app, BrowserWindow, Tray, Menu, Notification, ipcMain, session, net, shell, dialog, powerSaveBlocker, nativeImage,
  powerMonitor,
} = require("electron");
const { Settings, dataDir, trace } = require("./settings");
const { Home } = require("./home");
const { ServerApi } = require("./serverapi");
const { Notifier } = require("./notifier");
const { Updater } = require("./updater");
const { makeBridge } = require("./bridge");
const { fileResponse, plain } = require("./files");
const { askServer } = require("./serverdialog");
const { Downloads, fitFor } = require("./downloads");
const { PcMusic } = require("./pcmusic");
const { Discord } = require("./discord");
const { AlbumArt } = require("./albumart");
const { StormPics } = require("./stormpics");
const { helperPath } = require("./helper");
const { Ytm } = require("./ytm");
const { Rip } = require("./rip");
const { TvSign } = require("./tvsign");
const autostart = require("./autostart");

const TEST = !!process.env.STORMAMP_PLAYER_DATA;   // (a test copy: leaves the real settings, autostart and browser alone)
const args = process.argv.slice(1);
const ICON = path.join(__dirname, "icon.png");
const TRAY_ICON = path.join(__dirname, "tray.png");

// ------------------------------------------------------------------ before anything: where, and how Chromium runs
app.setName("StormAmp");
app.setPath("userData", dataDir());
// (the music, the downloads' progress and the visualiser carry on while it's in the tray or behind another window;
// media keys and the desktop's media controls reach the page's Media Session)
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
app.commandLine.appendSwitch("disable-background-timer-throttling");
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
app.commandLine.appendSwitch("enable-features", "HardwareMediaKeyHandling,MediaSessionService");
if (/^\d+$/.test(process.env.STORMAMP_PLAYER_DEBUG_PORT || "")) app.commandLine.appendSwitch("remote-debugging-port", process.env.STORMAMP_PLAYER_DEBUG_PORT);

// ------------------------------------------------------------------ anything not caught: written down, said once
let toldCrash = false;
function crashed(e, where) {
  const log = path.join(dataDir(), "crash.log");
  try { fs.appendFileSync(log, `${new Date().toISOString()} ${where}: ${e && e.stack || e}\n\n`); } catch { }
  if (toldCrash) return;
  toldCrash = true;
  try {
    dialog.showErrorBox("StormAmp", "StormAmp ran into a problem it didn't expect. It's carrying on, but if something isn't working, "
      + `quit it (the tray icon's menu, Quit) and open it again.\n\nWhat went wrong is written in ${log}`);
  } catch { }
}
process.on("uncaughtException", (e) => crashed(e, "main"));
process.on("unhandledRejection", (e) => { try { fs.appendFileSync(path.join(dataDir(), "crash.log"), `${new Date().toISOString()} promise: ${e && e.stack || e}\n\n`); } catch { } });

// ------------------------------------------------------------------ one at a time
// (opening it again shows the one that's running. --after-update: the new version, started by the old one's updater:
// it waits up to 30 s for that one to close)
async function oneAtATime() {
  for (let i = 0; i < (args.includes("--after-update") ? 60 : 1); i++) {
    if (app.requestSingleInstanceLock()) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

// ------------------------------------------------------------------ the app's state
const A = {
  app, set: null, win: null, tray: null, home: null, api: null, notify: null, updates: null, bridge: null,
  origin: "", ready: false, quitting: false, title: "StormAmp",
  appFull: false, pageFull: false, awakeAsked: false, awakeId: -1,
  offlineShown: false, signIn: null, signInUntil: 0, signInTimer: null, signInAsking: false,
  cookie: null,
};

A.later = (fn) => setImmediate(() => { try { const r = fn(); if (r && r.catch) r.catch((e) => crashed(e, "later")); } catch (e) { crashed(e, "later"); } });
A.js = (code) => { if (A.ready && A.win && !A.win.isDestroyed()) A.win.webContents.executeJavaScript(code, true).catch(() => {}); };
/** An answer to the page: fn(id, json) (ppeLocalDone, ppeStormDone). */
A.tell = (fn, id, json) => A.js(`window.${fn} && ${fn}(${Number(id)}, ${json})`);
A.trayShown = () => !!A.tray;

/** The page's sign-in cookie for the server, as a Cookie header (fresh: read again; else the last read). */
A.readCookie = async () => {
  if (!A.origin) return null;
  try {
    const l = await session.defaultSession.cookies.get({ url: A.origin + "/" });
    A.cookie = l.length ? l.map((c) => `${c.name}=${c.value}`).join("; ") : null;
  } catch { }
  return A.cookie;
};
A.cookieFor = async (fresh) => (fresh || A.cookie == null ? A.readCookie() : A.cookie);

// ------------------------------------------------------------------ notifications (the desktop's own)
/** One notification; action: what clicking it does ("releases": Library › Following; "update": the page asks;
 *  null: the window shown). */
A.toast = async (title, text, warn, action) => {
  if (TEST) try { fs.appendFileSync(path.join(dataDir(), "toasts.log"), `${new Date().toTimeString().slice(0, 8)}\t${action || ""}\t${title}\t${text}\n`); } catch { }
  if (!Notification.isSupported() || !(await notifierThere())) return;
  const n = new Notification({ title: String(title).slice(0, 120), body: String(text || "").slice(0, 400), icon: ICON, urgency: warn ? "critical" : "normal" });
  n.on("click", () => {
    showFromTray();
    if (action === "releases") A.js("window.ppeReleases && ppeReleases()");
    else if (action === "update") { A.updates.asked = true; A.updates.check(true); }
  });
  n.show();
};

/** Is the desktop's notification service there? Asked first, away from the window's thread: Electron's own call waits on
 *  it there, 25 s a try, when the service is listed but never starts (seen 27 Dec 2026 on an XFCE desktop run as another
 *  user: the window froze half-hidden). Asked by gdbus, else busctl; with neither, taken as there. Yes is kept; no is
 *  asked again after a minute (a desktop starting up). */
let notifierOk = null, notifierAskedAt = 0;
function notifierThere() {
  if (notifierOk === true || (notifierOk === false && Date.now() - notifierAskedAt < 60e3)) return Promise.resolve(notifierOk);
  notifierAskedAt = Date.now();
  const { execFile } = require("child_process");
  const run = (cmd, a) => new Promise((res) => execFile(cmd, a, { timeout: 4000 }, (err) => res(err ? (err.code === "ENOENT" ? null : false) : true)));
  return (async () => {
    // (GetServerInformation starts a service that's only listed, and answers only once it runs)
    let ok = await run("gdbus", ["call", "--session", "--timeout", "3", "--dest", "org.freedesktop.Notifications",
      "--object-path", "/org/freedesktop/Notifications", "--method", "org.freedesktop.Notifications.GetServerInformation"]);
    if (ok === null) ok = await run("busctl", ["--user", "--timeout=3", "call", "org.freedesktop.Notifications",
      "/org/freedesktop/Notifications", "org.freedesktop.Notifications", "GetServerInformation"]);
    notifierOk = ok !== false;
    if (!notifierOk) trace("notifications: the desktop's notification service didn't answer");
    return notifierOk;
  })();
}

// ------------------------------------------------------------------ the window
function placeWindow() {
  const { screen } = require("electron");
  const b = A.set.Bounds;
  const r = Array.isArray(b) && b.length === 4 ? { x: b[0], y: b[1], width: b[2], height: b[3] } : null;
  const onScreen = r && r.width >= 420 && r.height >= 480 && screen.getAllDisplays().some((d) => {
    const w = d.workArea;
    return r.x < w.x + w.width && r.x + r.width > w.x && r.y < w.y + w.height && r.y + r.height > w.y;
  });
  if (onScreen) return r;
  const wa = screen.getPrimaryDisplay().workArea;
  return { x: wa.x + Math.floor(wa.width / 8), y: wa.y + Math.floor(wa.height / 10),
    width: Math.min(1400, Math.floor(wa.width * 3 / 4)), height: Math.min(950, Math.floor(wa.height * 4 / 5)) };
}

let keepTimer = null;
function keepPlace() {
  const w = A.win;
  if (!w || w.isDestroyed() || w.isMinimized() || !w.isVisible() || w.isFullScreen()) return;   // (full screen's size is never kept)
  A.set.Maximized = w.isMaximized();
  if (!w.isMaximized()) { const b = w.getBounds(); A.set.Bounds = [b.x, b.y, b.width, b.height]; }
  clearTimeout(keepTimer);
  keepTimer = setTimeout(() => { try { A.set.save(); } catch { } }, 800);
}

function createWindow(hidden) {
  const r = placeWindow();
  const w = new BrowserWindow({
    ...r, minWidth: 420, minHeight: 480, show: false, backgroundColor: "#121214", title: "StormAmp", icon: ICON,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false,
      backgroundThrottling: false, spellcheck: false, devTools: !app.isPackaged || TEST,
    },
  });
  A.win = w;
  if (A.set.Maximized) w.maximize();
  if (!hidden) w.once("ready-to-show", () => w.show());
  if (process.env.STORMAMP_PLAYER_MUTED) w.webContents.setAudioMuted(true);   // (a test copy)
  const wc = w.webContents;

  w.on("page-title-updated", (e, t) => { e.preventDefault(); A.title = t && t.trim() ? t : "StormAmp"; w.setTitle(A.title); trayText(); });
  for (const ev of ["resize", "move", "maximize", "unmaximize"]) w.on(ev, keepPlace);
  for (const ev of ["show", "hide", "minimize", "restore"]) w.on(ev, refreshAwake);
  w.on("focus", () => {
    if (A.signIn === "plexsetup" && A.ready) { A.signIn = null; wc.loadURL(A.origin + "/?plexsetup=1"); }
    else if (A.signIn === "plexlogin") signInTick();   // (back from the browser: asked now)
  });
  w.on("close", (e) => {
    keepPlace();
    if (!A.quitting && A.set.CloseToTray) {
      e.preventDefault();
      setFull(false);   // (brought back from the tray, it's the window it was)
      w.hide();
      if (!A.set.ToldTray) {
        A.set.ToldTray = true;
        A.toast("StormAmp is still playing", "It's in the tray: its icon's menu brings it back, or Quit. Opening StormAmp from your "
          + "apps menu brings it back too. (Settings › This App › Close to Tray)", false, null);
      }
      try { A.set.save(); } catch { }
      return;
    }
    if (!A.quitting) { e.preventDefault(); quit(); }
  });

  // ---- full screen: F11, the page's Full Screen button (setFullScreen), a full-screen visualiser or video
  w.on("leave-full-screen", () => { if (A.appFull && !A.pageFull) { A.appFull = false; A.js("window.ppeFull && ppeFull(false)"); } });
  wc.on("enter-html-full-screen", () => { A.pageFull = true; });
  wc.on("leave-html-full-screen", () => {
    A.pageFull = false;
    if (A.appFull) setTimeout(() => { if (A.appFull && !w.isFullScreen()) w.setFullScreen(true); }, 50);   // (the app stays full)
  });
  let f11At = 0;
  wc.on("before-input-event", (e, input) => {
    if (input.key !== "F11") return;
    e.preventDefault();
    if (input.type === "keyDown" && !input.isAutoRepeat && Date.now() - f11At > 300) { f11At = Date.now(); setFull(!A.appFull); }
  });

  // ---- where links go: the server's own pages here; Plex's sign-in and any other site in the browser
  wc.setWindowOpenHandler(({ url }) => {
    let u; try { u = new URL(url); } catch { return { action: "deny" }; }
    if (u.origin === A.origin)   // (StormAmp's own, the dashboard say: a window of its own, signed in the same)
      return { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: ICON, backgroundColor: "#121214",
        webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false } } };
    if (u.protocol === "http:" || u.protocol === "https:") openOutside(url);   // (only web addresses: never file: and the like)
    return { action: "deny" };
  });
  const onNav = (e, url) => {
    let u; try { u = new URL(url); } catch { return; }
    if (u.protocol === "file:" && url.startsWith("file://" + __dirname)) return;     // (the app's own offline page)
    if ((u.protocol !== "http:" && u.protocol !== "https:") || u.origin === A.origin) return;
    e.preventDefault();
    if (u.host === "app.plex.tv" && u.pathname.startsWith("/auth")) plexSignIn(url);
    else openOutside(url);
  };
  wc.on("will-navigate", onNav);
  wc.on("will-redirect", (e, url, _inPlace, isMain) => { if (isMain) onNav(e, url); });
  wc.on("did-start-navigation", (_e, url, inPlace, isMain) => {
    if (isMain && !inPlace && url.startsWith(A.origin)) { A.awakeAsked = false; refreshAwake(); }   // (the new page says afresh)
  });
  // (the server out of reach and nothing kept of the page yet: say so, with Try Again and Change Server)
  wc.on("did-fail-load", (_e, code, desc, url, isMain) => {
    if (!isMain || code === -3 || !String(url).startsWith(A.origin)) return;
    A.offlineShown = true;
    let why = code === -2 ? "" : desc;
    if (code === -9 && A.lastFail && Date.now() - A.lastFail.at < 10e3) why = A.lastFail.msg;   // (the relay's real reason)
    w.loadFile(path.join(__dirname, "offline.html"), { query: { server: A.set.Server, why } });
    A.home.check();   // (at home after all? Then it opens from there: home "changed")
  });
  return w;
}

function showFromTray() {
  const w = A.win;
  if (!w || w.isDestroyed()) return;
  w.show();
  if (w.isMinimized()) w.restore();
  w.focus();
}

function openOutside(target) {
  if (process.env.STORMAMP_PLAYER_NO_BROWSER) {   // (a test copy: what it would have opened, written down instead)
    try { fs.appendFileSync(path.join(dataDir(), "opened.log"), target + "\n"); } catch { }
    return;
  }
  shell.openExternal(target).catch(() => {});
}
A.openOutside = openOutside;

// ------------------------------------------------------------------ full screen, and the screen kept on
function setFull(on) {
  const w = A.win;
  if (!w || w.isDestroyed()) return;
  const was = A.appFull;
  A.appFull = on;
  if (on) { if (!w.isVisible()) showFromTray(); w.setFullScreen(true); }
  else {
    if (A.pageFull) A.js("document.fullscreenElement && document.exitFullscreen().catch(() => {})");
    w.setFullScreen(false);
  }
  if (was !== on) A.js(`window.ppeFull && ppeFull(${on ? "true" : "false"})`);
}
A.setFull = setFull;
A.full = () => A.appFull;

/** There's something to watch (player.js screenAwake): the screen kept on while the window can be seen. */
function refreshAwake() {
  const w = A.win;
  const want = A.awakeAsked && w && !w.isDestroyed() && w.isVisible() && !w.isMinimized();
  if (want && A.awakeId < 0) A.awakeId = powerSaveBlocker.start("prevent-display-sleep");
  else if (!want && A.awakeId >= 0) { powerSaveBlocker.stop(A.awakeId); A.awakeId = -1; }
}
A.awake = (on) => { A.awakeAsked = on; refreshAwake(); };

// ------------------------------------------------------------------ the tray
function makeTray() {
  try {
    const t = new Tray(nativeImage.createFromPath(TRAY_ICON));
    t.setToolTip("StormAmp");
    t.setContextMenu(Menu.buildFromTemplate([
      { label: "Show StormAmp", click: showFromTray },
      { type: "separator" },
      { label: "Play / Pause", click: () => command("toggle") },
      { label: "Next", click: () => command("next") },
      { label: "Previous", click: () => command("prev") },
      { type: "separator" },
      { label: "Quit", click: () => quit() },
    ]));
    // (where the desktop passes a click on: shown, or hidden if it's showing)
    t.on("click", () => { const w = A.win; if (w && w.isVisible() && !w.isMinimized()) { setFull(false); w.hide(); } else showFromTray(); });
    A.tray = t;
  } catch (e) { trace("tray: " + e.message); A.tray = null; }
}
function trayText() {
  let t = A.title;
  if (A.downloads && A.downloads.pending > 0) t = `${t} · downloading ${A.downloads.pending}`;
  if (A.notify && A.notify.going) t = `${t} · ${A.notify.going}`;
  if (A.tray) A.tray.setToolTip(t.length > 127 ? t.slice(0, 126) + "…" : t);
}
/** Play / Pause, Next, Previous: as the page's own buttons (player.js ppePcCmd). */
function command(c) { A.js(`window.ppePcCmd && ppePcCmd(${JSON.stringify(c)})`); }

// ------------------------------------------------------------------ quitting and updating
/** Asked first when a CD is being ripped (it stops; the tracks done stay), and when downloads are still to come (they
 *  stop, and carry on next time from the Downloads page). */
function goAnyway(what, detail, ripping) {
  if (A.rip && A.rip.running && dialog.showMessageBoxSync(A.win && A.win.isVisible() ? A.win : null, {
    type: "question", buttons: [what, "Cancel"], defaultId: 1, cancelId: 1, title: "StormAmp", noLink: true,
    message: "A CD is being ripped", detail: ripping,
  }) !== 0) return false;
  const n = A.downloads ? A.downloads.pending : 0;
  if (n <= 0) return true;
  return dialog.showMessageBoxSync(A.win && A.win.isVisible() ? A.win : null, {
    type: "question", buttons: [what, "Cancel"], defaultId: 1, cancelId: 1, title: "StormAmp", noLink: true,
    message: `${n} download${n === 1 ? "" : "s"} still to come`, detail,
  }) === 0;
}
async function quit() {
  if (!goAnyway("Quit Anyway", "They stop if StormAmp's closed, and carry on next time it's opened, from the Downloads page.",
    "It stops if StormAmp's closed. The tracks already done stay.")) return;
  A.quitting = true;
  if (A.discord) A.discord.close();
  if (A.ytm) A.ytm.close();     // (syncing through this app stops with it)
  if (A.rip) A.rip.close();     // (a rip under way cancelled, what's half made cleared away, the tracks done kept)
  if (A.tvsign) A.tvsign.close();   // (automatic TV updates and the relay stop with it)
  if (A.updates && A.updates.quietInstall) { try { await A.updates.install(false); } catch { } }   // (the new version from next time)
  try { keepPlace(); A.set.save(); } catch { }
  app.quit();
}
A.quit = quit;
/** Settings' Install Now: StormAmp restarts as the new version. */
A.installUpdate = async () => {
  if (!goAnyway("Update Now", "They carry on after the update, from the Downloads page.", "It stops for the update. The tracks already done stay.")) return;
  if (!(await A.updates.install(true))) return;
  if (A.discord) A.discord.close();
  if (A.ytm) A.ytm.close();
  if (A.rip) A.rip.close();
  if (A.tvsign) A.tvsign.close();
  A.quitting = true;
  app.quit();
};

/** Before a YouTube Music sign-in leaves this computer for the server (Kept by StormAmp): MainForm.AskHandOver. */
async function askHandOver(to) {
  const w = A.win && !A.win.isDestroyed() ? A.win : null;
  if (w) { if (!w.isVisible()) w.show(); if (w.isMinimized()) w.restore(); w.focus(); }
  const opts = {
    type: "question", buttons: ["Yes", "No"], defaultId: 1, cancelId: 1, title: "StormAmp", noLink: true,
    message: `Give your YouTube Music sign-in to StormAmp at ${to}?`,
    detail: "StormAmp's server keeps it from now on and uses it for your uploads. It's as good as your Google account for "
      + "YouTube, so only say Yes if you asked for Kept by StormAmp just now.",
  };
  try { return (await (w ? dialog.showMessageBox(w, opts) : dialog.showMessageBox(opts))).response === 0; } catch { return false; }
}

// ------------------------------------------------------------------ the server's address
A.askServer = async () => {
  const s = await askServer(A.win, A.set.Server, A.set.HomeServer, A.set);
  if (!s) return;
  const webSame = s.web === A.set.Server;
  A.set.use(s.web, s.home); A.set.save();
  A.home.check();
  if (webSame) { A.win.webContents.loadURL(A.origin + "/"); return; }
  await open();
};

async function askServerFirst() {
  let guess = "";
  try { if ((await fetch("http://localhost:8765/api/find", { signal: AbortSignal.timeout(2000) })).ok) guess = "http://localhost:8765"; } catch { }
  const s = await askServer(null, guess, "", A.set);
  if (!s) return false;
  A.set.use(s.web, s.home); A.set.save();
  return true;
}

// ------------------------------------------------------------------ every request of the page's
// /__pc/: this PC's files, never sent anywhere. The rest of the server's: from the home address while it answers
// (homeProxy), else as the page asked. Anything else: as it was.
function byHome(p) {
  return !(p.startsWith("/tidal/") || p.startsWith("/spotify/") || p.startsWith("/link/") || p.startsWith("/api/ytm/session"));
}

async function handle(req) {
  let u; try { u = new URL(req.url); } catch { u = null; }
  if (u && A.origin && u.origin === A.origin) {
    let p = u.pathname; try { p = decodeURIComponent(p); } catch { }
    if (p.startsWith("/__pc/")) return pcFile(p, req.headers.get("range"));
    if (!A.home.atHome) void A.home.base;   // (away: asked again whether home answers, every 15 s at most)
    if (A.home.atHome && byHome(p) && A.home.address.toLowerCase() !== A.origin.toLowerCase()) {
      const r = await homeProxy(req, u.pathname + u.search);
      if (r) { A.offlineShown = false; return r; }
    }
  }
  try { return await net.fetch(req, { bypassCustomProtocolHandlers: true }); }
  catch (e) {
    // (Chromium says only ERR_UNEXPECTED for a request this answers by throwing: the real reason, kept for the
    // "can't be reached" page)
    if (u && u.origin === A.origin) A.lastFail = { msg: String(e && e.message || e).replace(/^net::/, ""), at: Date.now() };
    throw e;
  }
}

/** A file of this PC's for the page: a download (/__pc/dl/<rk>), a song in a music folder (/__pc/l/<id>), a
 *  Thunderstorm picture (/__pc/storm/<name>). Only ones those know of: never a path the page names. */
function pcFile(p, range) {
  let file = null;
  try {
    const m = /^\/__pc\/(dl|l|storm)\/([^/]+)$/.exec(p);
    const name = m ? decodeURIComponent(m[2]) : "";
    if (m && m[1] === "dl") file = A.downloads.file(name);
    else if (m && m[1] === "l" && /^\d{1,16}$/.test(name)) file = A.music.fileFor(Number(name));
    else if (m && m[1] === "storm") file = A.storm.fileFor(name);
  } catch { file = null; }
  return file ? fileResponse(file, range) : plain(404);
}

// ------------------------------------------------------------------ folders chosen (the desktop's folder picker)
async function pickFolder(title, start, create) {
  const r = await dialog.showOpenDialog(A.win, { title, defaultPath: start, properties: ["openDirectory", ...(create ? ["createDirectory"] : [])] });
  return r.canceled || !r.filePaths || !r.filePaths[0] ? null : r.filePaths[0];
}
const under = (p, root) => { const a = path.resolve(p), b = path.resolve(root); return a === b || a.startsWith(b.endsWith("/") ? b : b + "/"); };
A.openFolder = (dir) => {
  try { fs.mkdirSync(dir, { recursive: true }); } catch { }
  shell.openPath(dir).then((err) => { if (err) trace("open folder: " + err); });
};
A.pickMusicFolder = async () => {
  const last = (A.set.MusicFolders || []).slice(-1)[0];
  const p = await pickFolder("Choose a folder your music is in (only the folders you choose are read)", last || app.getPath("music"), false);
  if (!p) return JSON.stringify({ cancelled: true });
  if (path.resolve(p) === "/" || path.resolve(p) === path.resolve(app.getPath("home")))
    return JSON.stringify({ error: "Choose the folder your music is in, not your whole home folder or drive" });
  A.music.addFolder(p);
  A.music.forget();
  return JSON.stringify({ ok: true, name: p });
};
A.pickStormFolder = async () => {
  const p = await pickFolder("Choose a folder of pictures for Thunderstorm", A.set.StormFolder || app.getPath("pictures"), true);
  if (!p) return JSON.stringify({ cancelled: true });
  A.storm.link(p);
  return JSON.stringify({ ok: true, folder: p });
};
/** Rip To Folder's folder chosen: {ok, folder} or {cancelled} or {error} (MainForm.PickRipFolder). */
A.pickRipFolder = async () => {
  const p = await pickFolder("Choose the folder ripped CDs go in", fs.existsSync(A.set.rips) ? A.set.rips : app.getPath("music"), true);
  if (!p) return { cancelled: true };
  if (under(p, A.downloads.where)) return { error: "That's StormAmp's download folder: choose another for rips" };
  A.set.RipFolder = path.resolve(p) === path.resolve(Settings.defaultRips) ? "" : p;
  try { A.set.save(); } catch (e) { return { error: e.message }; }
  return { ok: true, folder: A.set.rips };
};
A.chooseDownloadFolder = async () => {
  const where = A.downloads.where;
  const to = await pickFolder("Choose an empty folder for StormAmp's downloaded songs", where, true);
  if (!to || path.resolve(to) === path.resolve(where)) return JSON.stringify({ cancelled: true });
  if (A.music.granted && (A.set.MusicFolders || []).some((m) => under(to, m)))
    return JSON.stringify({ error: "That's in one of your music folders: choose a folder of its own for downloads" });
  // (the download folder is StormAmp's own: it replaces and deletes what's in it by name, so only an empty folder, or
  // one that was a download folder before)
  if (!fitFor(to)) return JSON.stringify({ error: "Choose an empty folder: StormAmp keeps only its own downloads there, and that one has other things in it" });
  try {
    const moved = await A.downloads.moveTo(to, () => {
      const previous = A.set.DownloadFolder;
      A.set.DownloadFolder = path.resolve(to) === path.resolve(Settings.defaultDownloads) ? "" : to;
      try { A.set.save(); } catch (e) { A.set.DownloadFolder = previous; throw e; }
    });
    return JSON.stringify({ ok: true, path: to, moved });
  } catch (e) { return JSON.stringify({ error: e.message }); }
};

/** A cover made small for the page (pcmusic.js): a JPEG at most `size` across, or null. */
function shrink(pic, size) {
  try {
    const img = nativeImage.createFromBuffer(Buffer.from(pic));
    if (img.isEmpty()) return null;
    const { width, height } = img.getSize();
    const k = Math.min(1, size / Math.max(width, height));
    const small = k < 1 ? img.resize({ width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)), quality: "best" }) : img;
    return small.toJPEG(85);
  } catch { return null; }
}

const NOT_PASSED = new Set(["host", "cookie", "connection", "content-length", "transfer-encoding", "accept-encoding", "expect"]);

/** The page's request asked of the home address instead: the same method, headers and body, signed in the same (the
 *  page's cookies), any cookie the answer sets kept as the page's. A request without a body that can't connect
 *  (twice) is left to go to the web address after all (null); one with a body may have got there, so it fails. */
async function homeProxy(req, pathAndQuery) {
  const method = req.method;
  const body = method === "GET" || method === "HEAD" ? null : Buffer.from(await req.arrayBuffer());
  const cookie = await A.readCookie();
  const ask = () => {
    const headers = { "X-StormAmp-Origin": A.origin, "Accept-Encoding": "identity" };
    for (const [k, v] of req.headers) if (!NOT_PASSED.has(k.toLowerCase())) headers[k] = v;
    if (cookie) headers.Cookie = cookie;
    return fetch(A.home.address + pathAndQuery, { method, headers, body, redirect: "manual" });
  };
  let r;
  try { r = await ask(); }
  catch (e1) {
    if (body != null) { trace("home: failed " + e1.message); A.home.failed(); return plain(502); }
    trace("home: failed once " + e1.message);
    try { r = await ask(); } catch (e) { trace("home: failed " + e.message); A.home.failed(); return null; }
  }
  trace(`home: ${r.status} ${method} ${pathAndQuery}`);
  const headers = new Headers();
  for (const [k, v] of r.headers) {
    const kl = k.toLowerCase();
    if (kl === "set-cookie" || kl === "transfer-encoding" || kl === "content-encoding") continue;
    headers.append(k, v);
  }
  for (const c of r.headers.getSetCookie ? r.headers.getSetCookie() : []) await keepCookie(c);
  const nobody = [101, 204, 205, 304].includes(r.status) || method === "HEAD";
  return new Response(nobody ? null : r.body, { status: r.status, statusText: r.statusText, headers });
}

/** A cookie the home address set (a sign-in, say), kept as the page's own address's. */
async function keepCookie(setCookie) {
  try {
    const parts = setCookie.split(";").map((x) => x.trim());
    const eq = parts[0].indexOf("=");
    if (eq <= 0) return;
    const name = parts[0].slice(0, eq), value = parts[0].slice(eq + 1);
    let cpath = "/", maxAge = null, httpOnly = false, sameSite = "lax";
    for (const a of parts.slice(1)) {
      const [k0, ...rest] = a.split("="); const k = k0.trim().toLowerCase(), v = rest.join("=").trim();
      if (k === "path" && v) cpath = v;
      else if (k === "max-age" && /^-?\d+$/.test(v)) maxAge = Number(v);
      else if (k === "httponly") httpOnly = true;
      else if (k === "samesite") sameSite = { strict: "strict", none: "no_restriction" }[v.toLowerCase()] || "lax";
    }
    const url = A.origin + "/";
    if (maxAge != null && maxAge <= 0) await session.defaultSession.cookies.remove(url, name);
    else await session.defaultSession.cookies.set({ url, name, value, path: cpath, httpOnly, sameSite,
      secure: A.origin.startsWith("https:"), ...(maxAge != null ? { expirationDate: Date.now() / 1000 + maxAge } : {}) });
    trace("home: cookie kept " + name);
    A.readCookie();
  } catch (e) { trace("home: cookie " + e.message); }
}

// ------------------------------------------------------------------ signing in with Plex
// As the Windows app: Plex's page in the browser (Google and Apple sign-in don't work inside an app's web view), told
// to come back to the server's pc-return.html; the app asks the server every few seconds whether it's done.
function plexSignIn(url) {
  A.signIn = url.includes("plexsetup") ? "plexsetup" : "plexlogin";
  A.signInUntil = Date.now() + 15 * 60e3;
  const back = encodeURIComponent(A.origin + "/pc-return.html");
  const [head, frag] = url.split("#?", 2);
  const f = frag != null ? frag.split("&").map((p) => (p.startsWith("forwardUrl=") ? "forwardUrl=" + back : p)).join("&") : null;
  openOutside(f != null ? head + "#?" + f : url);
  clearInterval(A.signInTimer);
  if (A.signIn === "plexlogin") A.signInTimer = setInterval(signInTick, 3000);
}

async function signInTick() {
  if (A.signIn !== "plexlogin" || !A.ready || A.signInAsking) return;
  if (Date.now() > A.signInUntil) { A.signIn = null; clearInterval(A.signInTimer); return; }
  A.signInAsking = true;
  try {
    // (asked by the page, so the session cookie lands in it)
    const js = "fetch('/api/plex/finish', {method: 'POST', headers: {'Content-Type': 'application/json', 'X-PPE': '1'}, body: '{}'})"
      + ".then(async (r) => ({s: r.status, e: (await r.json().catch(() => ({}))).error || ''}), () => ({s: 0}))";
    const o = await A.win.webContents.executeJavaScript(js, true);
    const st = (o && o.s) | 0;
    if (st === 0 || st === 401 || A.signIn !== "plexlogin") return;   // (not signed in on Plex's page yet; or no answer)
    A.signIn = null; clearInterval(A.signInTimer);
    showFromTray();
    if (st === 200) A.win.webContents.loadURL(A.origin + "/");
    else A.js(`window.showLogin && showLogin(${JSON.stringify(o.e || "Couldn't sign in")}); document.querySelector('#plexBtn') && (document.querySelector('#plexBtn').disabled = false)`);
  } catch { }
  finally { A.signInAsking = false; }
}

// ------------------------------------------------------------------ the bridge's calls (preload.js)
function fromPage(e) {
  return A.win && !A.win.isDestroyed() && e.sender === A.win.webContents && e.senderFrame === e.sender.mainFrame
    && e.senderFrame.origin === A.origin;
}
ipcMain.on("pc:hello", (e) => {
  e.returnValue = fromPage(e) ? { origin: A.origin, sync: Object.keys(A.bridge.sync), later: Object.keys(A.bridge.later) } : null;
});
ipcMain.on("pc:call", (e, m, a) => {
  if (!fromPage(e) || !Object.prototype.hasOwnProperty.call(A.bridge.sync, m)) { e.returnValue = { err: "Not allowed" }; return; }
  try { e.returnValue = { v: A.bridge.sync[m](...(Array.isArray(a) ? a : [])) }; }
  catch (x) { e.returnValue = { err: String(x && x.message || x) }; }
});
ipcMain.handle("pc:later", async (e, m, a) => {
  if (!fromPage(e) || !Object.prototype.hasOwnProperty.call(A.bridge.later, m)) throw new Error("Not allowed");
  return A.bridge.later[m](...(Array.isArray(a) ? a : []));
});
ipcMain.on("offline", (e, m) => {
  const url = e.sender.getURL();
  if (!A.win || e.sender !== A.win.webContents || !url.startsWith("file://") || !url.includes("/offline.html")) return;
  if (m === "retry") A.win.webContents.loadURL(A.origin + "/");
  else if (m === "server") A.askServer();
  else if (m === "unfull") setFull(false);
});

// ------------------------------------------------------------------ the page
async function open() {
  A.origin = new URL(A.set.Server).origin;
  A.cookie = null;
  // (whether home answers, known before the page opens: at home it opens from there, even with the web address down)
  await Promise.race([A.home.checkNow(), new Promise((r) => setTimeout(r, 1200))]);
  A.offlineShown = false;
  await A.win.webContents.loadURL(A.origin + "/").catch(() => {});
  A.readCookie();
}

async function start() {
  A.set = Settings.load();
  // (GNOME shows no tray icons unless an extension adds them: there the ✕ closes, until Close to Tray is turned on)
  if (!fs.existsSync(Settings.file) && /gnome/i.test(process.env.XDG_CURRENT_DESKTOP || "")) A.set.CloseToTray = false;
  Menu.setApplicationMenu(null);
  if (!A.set.Server && !(await askServerFirst())) { A.quitting = true; app.quit(); return; }

  const ses = session.defaultSession;
  ses.setUserAgent(ses.getUserAgent() + " StormAmpPC/" + app.getVersion());
  ses.protocol.handle("https", handle);
  ses.protocol.handle("http", handle);
  // (the page's camera, microphone, location and the like: never; full screen and notifications from the server's page)
  ses.setPermissionRequestHandler((wc, perm, cb, details) => {
    let o = ""; try { o = new URL(details.requestingUrl).origin; } catch { }
    cb(o === A.origin && ["fullscreen", "notifications", "clipboard-sanitized-write", "media"].includes(perm) && (perm !== "media" || (details.mediaTypes || []).every((t) => t === "audio")));
  });

  A.home = new Home(A.set, () => A.cookieFor(false));
  // home answers now (home again, the web address down, say): the "can't be reached" page: StormAmp again, from there;
  // StormAmp's page, offline with just the downloads: told it has a connection (app.js "online")
  A.home.on("changed", () => {
    if (!A.home.atHome || !A.ready) return;
    if (A.offlineShown) { A.offlineShown = false; A.win.webContents.loadURL(A.origin + "/"); return; }
    A.js("typeof start === 'function' && document.body.classList.contains('offline') && dispatchEvent(new Event('online'))");
  });
  powerMonitor.on("resume", () => A.home.check());
  A.api = new ServerApi(() => A.home.base, (fresh) => A.cookieFor(fresh));
  A.notify = new Notifier(A.api, A.toast);
  A.notify.on("going", trayText);
  A.updates = new Updater(app, A.api, (k) => A.notify.on_(k), A.toast);
  A.updates.on("status", (json) => A.js(`window.ppeUpdate && ppeUpdate(${json})`));
  A.downloads = new Downloads(() => A.home.base, (fresh) => A.cookieFor(fresh), () => A.set.downloads);
  A.downloads.on("changed", trayText);
  A.music = new PcMusic(A.set, shrink);
  A.discord = new Discord(A.set, new AlbumArt());
  A.storm = new StormPics(A.set);
  // YouTube Music uploads from here: ytmclient as a helper program (ytm.js); a sign-in handed to the server only to
  // the web address, and only once this app has asked (askHandOver)
  A.ytm = new Ytm({ exe: helperPath(process.resourcesPath, app.isPackaged), dataDir: dataDir(), base: () => A.home.base,
    cookie: () => A.cookieFor(false), web: () => A.set.Server, confirm: askHandOver });
  A.ytm.on("changed", (json) => A.js(`window.ppeYtm && ppeYtm(${json})`));
  A.ytm.on("log", (t) => trace("ytm: " + t));
  // Rip CD: the drive read by the helper, the disc's details and other formats from the server (at home from there too)
  A.rip = new Rip({ exe: A.ytm.o.exe, dataDir: dataDir(), base: () => A.home.base, cookie: () => A.cookieFor(false), set: A.set });
  A.rip.on("changed", (json) => A.js(`window.ppeRip && ppeRip(${json})`));
  A.rip.on("refused", (why) => A.js(`typeof toast === "function" && toast(${JSON.stringify(String(why))}, 5000)`));
  A.rip.on("log", (t) => trace("rip: " + t));
  // the Samsung TV app: signed by the helper with the person's own certificates (kept there), installed on their TVs,
  // and an update asked for with an API key passed on to here by the server
  A.tvsign = new TvSign({ exe: A.ytm.o.exe, dataDir: dataDir(), base: () => A.home.base, cookie: () => A.cookieFor(false), tell: A.tell });
  A.tvsign.on("changed", (json) => A.js(`window.ppeTv && ppeTv(${json})`));
  A.tvsign.on("log", (t) => trace("tvsign: " + t));
  A.bridge = makeBridge(A);

  createWindow(args.includes("--hidden"));
  makeTray();
  A.ready = true;
  await open();
  A.notify.start();
  setTimeout(function upd() { A.updates.check(); setTimeout(upd, 30 * 60e3); }, 2 * 60e3);
  autostart.keepPath();
}

(async () => {
  if (!(await oneAtATime())) { app.quit(); return; }
  app.on("second-instance", () => showFromTray());
  app.on("window-all-closed", () => { if (A.quitting) app.quit(); });
  app.on("before-quit", () => { A.quitting = true; });
  await app.whenReady();
  await start();
})().catch((e) => { crashed(e, "start"); app.quit(); });
