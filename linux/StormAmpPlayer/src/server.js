"use strict";
// The StormAmp Server window (server.html), as the Windows app's ServerDialog: an http:// or https:// typed or pasted
// into an address box moves into its drop-down, and a ":port" after the name into the port box once the box is left.
(() => {
  const $ = (id) => document.getElementById(id);
  const SCHEME_AT = /^\s*(https?):\/\//i;
  const PORT_AT = /^([^/?#]*[^:/?#]):(\d{1,5})(?=$|[/?#])/;

  function portOut(box, port) {
    const t = box.value.trim(), m = PORT_AT.exec(t);
    if (!m) return;
    port.value = m[2];
    box.value = m[1] + t.slice(m[0].length);
  }
  function takeScheme(pick, box) {
    const m = SCHEME_AT.exec(box.value);
    if (!m) return;
    pick.value = m[1].toLowerCase() + "://";
    const at = Math.max(0, (box.selectionStart || 0) - m[0].length);
    box.value = box.value.slice(m[0].length);
    box.setSelectionRange(Math.min(at, box.value.length), Math.min(at, box.value.length));
  }
  /** A whole address put in the three: scheme, name and port (empty if it has none). */
  function put(pick, box, port, value) {
    box.value = value || "";
    port.value = "";
    takeScheme(pick, box);
    portOut(box, port);
  }
  function wire(pick, box, port, value, dflt) {
    pick.value = dflt;
    box.addEventListener("input", () => takeScheme(pick, box));
    box.addEventListener("blur", () => portOut(box, port));
    port.addEventListener("input", () => { const v = port.value.replace(/\D/g, ""); if (v !== port.value) port.value = v; });
    put(pick, box, port, value);
  }
  /** The whole address, read without changing the boxes (Enter presses Connect with a box not left yet). */
  function whole(pick, box, port) {
    let rest = box.value.trim().replace(SCHEME_AT, "");
    if (!rest) return "";
    const p = port.value.trim();
    if (p) {
      const m = PORT_AT.exec(rest);
      if (m) rest = m[1] + rest.slice(m[0].length);
      const cut = rest.search(/[/?#]/);
      rest = cut < 0 ? rest + ":" + p : rest.slice(0, cut) + ":" + p + rest.slice(cut);
    }
    return pick.value + rest;
  }

  const init = window.serverDlg.init();
  const W = [$("webS"), $("web"), $("webP")], H = [$("homeS"), $("home"), $("homeP")];
  wire(...W, init.now, "https://");
  wire(...H, init.homeNow, "http://");

  let saved = init.saved || [];
  function fill() {
    const s = $("saved");
    s.textContent = "";
    for (const t of ["Choose…", ...saved.map((x) => x.Web)]) { const o = document.createElement("option"); o.textContent = t; s.appendChild(o); }
    s.selectedIndex = 0;
    $("forget").disabled = true;
    $("savedBox").hidden = saved.length === 0;
  }
  fill();
  $("saved").addEventListener("change", () => {
    const s = saved[$("saved").selectedIndex - 1];
    $("forget").disabled = !s;
    if (s) { put(...W, s.Web); put(...H, s.Home); $("err").textContent = ""; }
  });
  $("forget").addEventListener("click", () => {
    const s = saved[$("saved").selectedIndex - 1];
    if (s) saved = window.serverDlg.forget(s.Web);
    put(...W, init.now); put(...H, init.homeNow);
    fill();
  });

  let busy = false;
  async function connect() {
    if (busy) return;
    busy = true; $("ok").disabled = true;
    try {
      const r = await window.serverDlg.submit(whole(...W), whole(...H));
      if (r && r.err != null) $("err").textContent = r.err;   // (what was typed stays, to put right)
    } finally { busy = false; $("ok").disabled = false; }
  }
  $("ok").addEventListener("click", connect);
  $("cancel").addEventListener("click", () => window.serverDlg.cancel());
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.tagName !== "SELECT" && e.target.tagName !== "BUTTON") { e.preventDefault(); connect(); }
    else if (e.key === "Escape") window.serverDlg.cancel();
  });
  (init.now ? $("ok") : $("web")).focus();
})();
