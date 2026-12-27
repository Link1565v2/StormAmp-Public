"use strict";
// The "can't be reached" page (offline.html): Try Again, Change Server, Esc leaves full screen; tries again by itself
// after 30 s. The server's address and why come in the page's query, put in as text.
(() => {
  const q = new URLSearchParams(location.search);
  document.getElementById("server").textContent = q.get("server") || "";
  document.getElementById("why").textContent = q.get("why") || "";
  const send = (m) => window.stormampOffline && window.stormampOffline.send(m);
  document.getElementById("retry").onclick = () => send("retry");
  document.getElementById("change").onclick = () => send("server");
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") send("unfull"); });
  setTimeout(() => send("retry"), 30000);
})();
