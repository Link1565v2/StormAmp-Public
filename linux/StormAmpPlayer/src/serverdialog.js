"use strict";
// StormAmp's addresses, as the Windows app's ServerDialog: asked the first time, and from Settings › This App ›
// StormAmp Server (or the "can't be reached" page). The web one, and (if there is one) the same server's address at
// home. Each: http:// or https:// from a drop-down, the rest typed, the port in its own box. A wrong one keeps what was
// typed and says why underneath. Saved Servers: the ones used before, to pick from or forget.
const path = require("path");
const { BrowserWindow, ipcMain, dialog } = require("electron");
const { clean, publicHttp } = require("./address");

let open = null;

/** Resolves {web, home}, or null (Cancel, or the window closed). */
function askServer(owner, now, homeNow, set) {
  if (open) { open.focus(); return Promise.resolve(null); }
  return new Promise((resolve) => {
    const w = new BrowserWindow({
      // (room for Saved Servers only when there are some)
      width: 500, height: (set.Servers || []).some((x) => x && String(x.Web).toLowerCase() !== String(set.Server).toLowerCase()) ? 400 : 330, useContentSize: true, resizable: false, minimizable: false, maximizable: false,
      title: "StormAmp Server", parent: owner && !owner.isDestroyed() ? owner : undefined, modal: !!(owner && !owner.isDestroyed()),
      backgroundColor: "#121214", autoHideMenuBar: true, show: false, icon: path.join(__dirname, "icon.png"),
      webPreferences: { preload: path.join(__dirname, "server-preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    open = w;
    let done = false;
    const finish = (v) => { if (done) return; done = true; cleanup(); resolve(v); if (!w.isDestroyed()) w.close(); };
    const mine = (e) => e.sender === w.webContents;
    const others = () => (set.Servers || []).filter((s) => s && String(s.Web).toLowerCase() !== String(set.Server).toLowerCase());

    const onInit = (e) => { if (mine(e)) e.returnValue = { now, homeNow, saved: others() }; };
    const onForget = (e, web) => { if (!mine(e)) return; set.forget(String(web)); try { set.save(); } catch { } e.returnValue = others(); };
    const onCancel = (e) => { if (mine(e)) finish(null); };
    const onSubmit = async (e, webText, homeText) => {
      if (!mine(e)) return { err: "" };
      const web = clean(webText);
      if (web.err) return { err: "StormAmp's address: " + web.err };
      if (!web.v) return { err: "StormAmp's address is needed (the Home Address is extra)" };
      const home = clean(homeText);
      if (home.err) return { err: "Home Address: " + home.err };
      for (const a of [...new Set([web.v, home.v])].filter(Boolean)) {
        if (!publicHttp(a)) continue;
        const r = await dialog.showMessageBox(w, {
          type: "warning", title: "StormAmp Server", message: "This address isn't encrypted",
          detail: `${a} is on the internet but starts http://, not https://, so your sign-in and your music would travel `
            + "unencrypted: anyone on the way (public Wi-Fi, say) could read them.\n\nUse the https:// address if your server has one.",
          buttons: ["Go Back", "Use Anyway"], defaultId: 0, cancelId: 0,
        });
        if (r.response !== 1) return { err: `Not encrypted: ${a} (an https:// address is safer)` };
      }
      finish({ web: web.v, home: home.v === web.v ? "" : home.v });
      return { ok: true };
    };
    ipcMain.on("server:init", onInit);
    ipcMain.on("server:forget", onForget);
    ipcMain.on("server:cancel", onCancel);
    ipcMain.handle("server:submit", onSubmit);
    function cleanup() {
      ipcMain.removeListener("server:init", onInit);
      ipcMain.removeListener("server:forget", onForget);
      ipcMain.removeListener("server:cancel", onCancel);
      ipcMain.removeHandler("server:submit");
      open = null;
    }
    w.on("closed", () => finish(null));
    w.webContents.on("will-navigate", (e) => e.preventDefault());
    w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    // (sized to what's in it: the desktop's own font wraps the words onto more lines than the guess above allowed for,
    // which gave the window a scrollbar - Mint and Manjaro, 30 Dec 2026)
    w.once("ready-to-show", async () => {
      try {
        const h = await w.webContents.executeJavaScript("Math.ceil(document.documentElement.scrollHeight)");
        if (!w.isDestroyed() && Number.isFinite(h)) w.setContentSize(500, Math.min(Math.max(h, 240), 720));
      } catch { }
      if (!w.isDestroyed()) w.show();
    });
    w.loadFile(path.join(__dirname, "server.html"));
  });
}

module.exports = { askServer, clean, publicHttp };
