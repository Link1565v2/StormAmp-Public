"use strict";
// The StormAmp Server window's calls (serverdialog.js): its own, for its own page only.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("serverDlg", {
  init: () => ipcRenderer.sendSync("server:init"),
  forget: (web) => ipcRenderer.sendSync("server:forget", String(web)),
  submit: (web, home) => ipcRenderer.invoke("server:submit", String(web), String(home)),
  cancel: () => ipcRenderer.send("server:cancel"),
});
