"use strict";
// window.StormAmpPC for the StormAmp server's own pages (not another site's), as the Windows app's MainForm.Inject:
// the same names, answered at once (the page reads most of them straight away, as WebView2's sync host object
// answers), and a promise for each of the slow ones. main.js checks the sender again for every call.
const { contextBridge, ipcRenderer } = require("electron");

if (location.protocol === "file:" && /\/offline\.html$/.test(location.pathname)) {
  // (the app's own "can't be reached" page: Try Again, Change Server, Esc)
  contextBridge.exposeInMainWorld("stormampOffline", { send: (m) => ipcRenderer.send("offline", String(m)) });
} else if (window.top === window) {
  let info = null;
  try { info = ipcRenderer.sendSync("pc:hello"); } catch { info = null; }
  if (info && info.origin && location.origin === info.origin) {
    const o = {};
    for (const m of info.sync) {
      o[m] = (...a) => {
        const r = ipcRenderer.sendSync("pc:call", m, a);
        if (r && r.err != null) throw new Error(r.err);
        return r ? r.v : undefined;
      };
    }
    for (const m of info.later) o[m] = (...a) => ipcRenderer.invoke("pc:later", m, a);
    o.fileUrl = (rk) => "/__pc/dl/" + encodeURIComponent(rk);
    contextBridge.exposeInMainWorld("StormAmpPC", o);
  }
}
