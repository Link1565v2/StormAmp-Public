// Settings › Folders › Network Folder (the owner's, 24 Dec 2026; netfolder.py): Plex's music on another computer or a NAS,
// found and signed in to here, with no command line. Opened from Folders, and from any message that says StormAmp can't
// see the folder (app.js SET_GO). What's typed stays typed, whatever goes wrong; the password's never sent back here.
const NF = { host: "", user: "", pass: "" };           // (as typed, kept while StormAmp's open; the password only until it's used)
async function netFolderDialog() {
  let st;
  try { st = await api("/api/netfolder"); } catch (e) { return toast(e.message, 8000); }
  if (!NF.host && st.logins[0]) { NF.host = st.logins[0].host; NF.user = st.logins[0].user; }
  let plex = null;                    // which of Plex's folders is being looked for (its own path)
  let at = null;                      // signed in: { host, shares, found, parts, folders, hits }
  let again = false, busy = "";       // again: Choose Another Folder was pressed
  const slash = st.linux ? "/" : "\\";
  const shown = (host, parts) => slash + slash + [host, ...parts].join(slash);
  const need = () => st.targets.filter((t) => !t.seen && !t.net);
  const does = st.linux ? "making Dolby Atmos songs stereo. Moving music videos, downloads into your library, CD rips and deleting songs don't work in a network folder on a Linux server yet"
    : "making Dolby Atmos songs stereo, moving music videos, downloads into your library, CD rips and deleting songs";

  const card = (t, i) => {
    const name = `<b>${esc(t.name || "Music")}</b> <span class="muted small">${esc(t.plex)} in Plex</span>`;
    if (!t.net) return `<div class="nf-card"><div>${t.seen ? `<span class="f-ok">✓</span>` : `<span class="f-no">✗</span>`} ${name}</div>
      <p class="muted small">${t.seen ? `StormAmp can see it (${esc(t.path)}), so there's nothing to do.` : "StormAmp can't see it yet."}</p>
      ${t.seen ? `<p><button type="button" class="ghost" data-nf="again" data-i="${i}">Use a Network Folder Instead</button></p>` : ""}</div>`;
    return `<div class="nf-card"><div>${t.seen ? `<span class="f-ok">✓</span>` : `<span class="f-no">✗</span>`} ${name}</div>
      <p class="small">${t.seen ? "Connected to" : "Can't get to"} <b>${esc(t.path)}</b></p>
      ${t.net.trouble ? `<p class="notice bad small">${esc(t.net.trouble)}. To sign in again, press Choose Another Folder.</p>` : ""}
      <label class="td-check"><input type="checkbox" data-nf-write="${i}" ${t.net.write ? "checked" : ""} ${busy ? "disabled" : ""}>
        <span><b>Let StormAmp Change Files</b> <span class="muted small">Needed for ${does}. Off, StormAmp only looks. Turning it on makes a tiny file there and deletes it, to check it's allowed.</span></span></label><div id="nfSaidW${i}"></div>
      <p class="tdr-btns"><button type="button" class="ghost" data-nf="again" data-i="${i}">Choose Another Folder</button>
        <button type="button" class="danger-ghost" data-nf="forget" data-i="${i}">Disconnect</button></p></div>`;
  };
  const signIn = () => `<h4>1. Sign In to the Computer the Music Is On</h4>
    <div class="nf-row"><label for="nfHost">Computer</label><input id="nfHost" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="nas or 192.168.1.20" value="${esc(NF.host)}">
      <button type="button" class="ghost" data-nf="find">Find On Network</button></div>
    <div id="nfFound"></div>
    <div class="nf-row"><label for="nfUser">Username</label><input id="nfUser" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(NF.user)}"></div>
    <div class="nf-row"><label for="nfPass">Password</label><input id="nfPass" type="password" autocomplete="new-password" placeholder="${st.logins.some((l) => l.host.toLowerCase() === NF.host.toLowerCase() && l.user === NF.user) ? "Saved: leave empty to keep it" : ""}" value="${esc(NF.pass)}"></div>
    <p class="muted small">The account you'd use to open that computer's shared folders. For a Windows PC you sign in to with a Microsoft account, that's its email address and password, not the PIN.${st.linux ? "" : " Leave both empty to use the sign-in Windows already has for it."} StormAmp keeps the password encrypted.${
      location.protocol === "http:" && !["localhost", "127.0.0.1"].includes(location.hostname) ? " This page is on a plain http:// address, so the password crosses your home network unencrypted on its way to StormAmp. Open StormAmp's https:// address first if you have one." : ""}</p>
    <p><button type="button" class="primary" data-nf="connect">Connect</button></p>
    <div id="nfSaid"></div>`;
  const folderPart = () => {
    if (!at) return "";
    const t = st.targets.find((x) => x.plex === plex), f = at.found.find((x) => x.plex === plex);
    const which = st.targets.length > 1 ? `<div class="nf-row"><label for="nfWhich">Looking for</label><select id="nfWhich">${st.targets.map((x) =>
      `<option value="${esc(x.plex)}" ${x.plex === plex ? "selected" : ""}>${esc(x.name || "Music")} (${esc(x.plex)})</option>`).join("")}</select></div>` : "";
    let h = `<h4>2. Choose the Folder</h4>${which}`;
    if (f && !at.parts) return h + `<div class="nf-card"><p>Found your music: <b>${esc(shown(at.host, f.parts))}</b></p>
      <p class="muted small">${f.hits === f.of ? `All ${f.of} of the songs looked for are there.` : `${f.hits} of the ${f.of} songs looked for are there.`}</p>
      <p class="tdr-btns"><button type="button" class="primary" data-nf="useFound">Use This Folder</button> <button type="button" class="ghost" data-nf="browse">Browse Instead</button></p></div><div id="nfSaid2"></div>`;
    const p = at.parts || [];
    if (!f && !p.length) h += `<p class="small">${t?.kind === "video" ? "Open the folder your music videos are in." : "StormAmp looked, but didn't find Plex's songs by itself. Open the folder your artists' folders are in."}</p>`;
    h += `<div class="nf-path"><button type="button" class="link-btn" data-nf-to="0">${esc(at.host)}</button>${p.map((x, i) => ` › <button type="button" class="link-btn" data-nf-to="${i + 1}">${esc(x)}</button>`).join("")}</div>`;
    const list = p.length ? at.folders : at.shares;
    h += list == null ? `<p class="tdr-now busy small">Opening…</p>`
      : list.length ? `<ul class="nf-list">${list.map((x) => `<li><button type="button" data-nf-open="${esc(x)}">${esc(x)}</button></li>`).join("")}</ul>`
      : `<p class="muted small">${p.length ? "No folders in here." : "It doesn't say which folders it shares. Type one's name:"}</p>`;
    if (!p.length && !at.shares.length) h += `<div class="nf-row"><label for="nfShare">Shared folder</label><input id="nfShare" autocomplete="off" value="${esc(at.typed || "")}"><button type="button" class="ghost" data-nf="openShare">Open</button></div>`;
    if (p.length) h += `<p><button type="button" class="primary" data-nf="useThis" ${at.folders == null ? "disabled" : ""}>Use This Folder</button></p>`;
    return h + `<div id="nfSaid2"></div>`;
  };
  const html = () => `<div class="nf">
    <p class="small">For when Plex's music is on another computer or a NAS and StormAmp can't see it. Playing doesn't need this, only the features that change files do.</p>
    ${st.targets.length ? st.targets.map(card).join("") : `<p class="notice bad small">Plex didn't give its music folders: is it running?</p>`}
    ${st.targets.length && (again || need().length) ? signIn() + folderPart() : ""}</div>`;

  return dialog("Network Folder", `<div id="nfBox">${html()}</div>`, { ok: "", cancel: "Close", onOpen: (b) => {
    const box = b.querySelector("#nfBox"), q = (s) => box.querySelector(s);
    const live = () => box.isConnected && $("#dlg").open;
    // (drawn again with what's typed and where it was scrolled to)
    const draw = () => { const y = b.scrollTop; box.innerHTML = html(); b.scrollTop = y; };
    const say = (msg, bad = true, el = "#nfSaid") => { const s = q(el); if (s) { s.innerHTML = msg ? `<p class="${bad ? "notice bad small" : "tdr-now busy small"}" role="${bad ? "alert" : "status"}">${esc(msg)}</p>` : ""; if (msg) s.scrollIntoView({ block: "nearest" }); } };
    const go = (body) => api("/api/netfolder", body);
    // one thing at a time: its button's off, and what went wrong is said where it was pressed
    const run = async (doing, el, fn) => {
      if (busy) return;
      busy = doing;
      for (const x of box.querySelectorAll("button, input[type=checkbox]")) x.disabled = true;
      say(doing, false, el);
      let err = "";
      try { await fn(); } catch (e) { err = e.message; }
      busy = "";
      if (!live()) return;
      draw();
      if (err) say(err, true, q(el) ? el : "#nfSaid");
    };
    const changed = () => document.dispatchEvent(new Event("ppe-folders"));
    const open = (parts) => run("Opening…", "#nfSaid2", async () => {
      const r = parts.length ? await go({ do: "folders", host: at.host, parts }) : null;
      at.parts = parts; at.folders = r?.folders || [];
    });
    const use = (parts) => run("Checking it…", "#nfSaid2", async () => {
      st = await go({ do: "link", host: at.host, parts, plex });
      again = false; at = null; NF.pass = "";
      plex = need()[0]?.plex || null;
      changed();
      toast("Connected ✓ Turn on Let StormAmp Change Files if you want it to", 8000);
    });
    const connect = () => run("Signing in, and looking for your music…", "#nfSaid", async () => {
      if (!NF.host.trim()) throw new Error("Type the computer's name or address, or press Find On Network");
      at = null;
      const r = await go({ do: "connect", host: NF.host, user: NF.user, password: NF.pass });
      at = { ...r, parts: null, folders: null };
      if (!plex || !st.targets.some((t) => t.plex === plex)) plex = (need()[0] || st.targets[0]).plex;
    });
    box.addEventListener("input", (ev) => {
      const k = { nfHost: "host", nfUser: "user", nfPass: "pass" }[ev.target.id];
      if (k) NF[k] = ev.target.value;
      if (ev.target.id === "nfShare") at.typed = ev.target.value;
    });
    // (Enter in a box is its button, never the window's Close)
    box.addEventListener("keydown", (ev) => {
      if (ev.key !== "Enter" || ev.target.tagName !== "INPUT") return;
      ev.preventDefault();
      if (ev.target.id === "nfShare") q("[data-nf=openShare]").click();
      else if (ev.target.type !== "checkbox") connect();
    });
    box.addEventListener("change", (ev) => {
      if (ev.target.id === "nfWhich") { plex = ev.target.value; at.parts = null; return draw(); }
      if (ev.target.dataset.nfWrite == null) return;
      const i = +ev.target.dataset.nfWrite, on = ev.target.checked;
      run(on ? "Checking it's allowed…" : "Turning it off…", `#nfSaidW${i}`, async () => { st = await go({ do: "write", plex: st.targets[i].plex, on }); changed(); });
    });
    box.addEventListener("click", async (ev) => {
      const x = ev.target.closest("button");
      if (!x || busy) return;
      if (x.dataset.nfOpen != null) return open([...(at.parts || []), x.dataset.nfOpen]);
      if (x.dataset.nfTo != null) return open((at.parts || []).slice(0, +x.dataset.nfTo));
      if (x.dataset.nfHost) { NF.host = q("#nfHost").value = x.dataset.nfHost; q("#nfFound").innerHTML = ""; return q(NF.user ? "#nfPass" : "#nfUser").focus(); }
      const t = st.targets[+x.dataset.i];
      switch (x.dataset.nf) {
        case "connect": return connect();
        case "useFound": return use(at.found.find((f) => f.plex === plex).parts);
        case "useThis": return use(at.parts);
        case "browse": return open([]);
        case "openShare": return at.typed?.trim() ? open([at.typed.trim()]) : q("#nfShare").focus();
        case "again":
          again = true; plex = t.plex; at = null;
          if (t.net) { const l = st.logins.find((y) => y.host.toLowerCase() === t.net.host); if (l) { NF.host = l.host; NF.user = l.user; } }
          draw();
          return q("#nfHost").scrollIntoView({ block: "center" });
        case "forget":
          if (!x.dataset.sure) {
            x.dataset.sure = "1"; x.textContent = "Click Again to Disconnect";
            setTimeout(() => { if (x.isConnected) { delete x.dataset.sure; x.textContent = "Disconnect"; } }, 5000);
            return;
          }
          return run("Disconnecting…", "#nfSaid", async () => { st = await go({ do: "forget", plex: t.plex }); at = null; changed(); });
        case "find": {
          const f = q("#nfFound");
          x.disabled = true;
          f.innerHTML = `<p class="tdr-now busy small">Looking for computers that share folders…</p>`;
          try {
            const r = await go({ do: "find" });
            if (!f.isConnected) return;
            f.innerHTML = r.found.length ? `<ul class="tdr-pick">${r.found.map((c) => `<li><span><b>${esc(c.name || c.host)}</b><span class="muted small">${esc([c.name && c.host, c.plex && "Plex is on this one"].filter(Boolean).join(" · "))}</span></span>
              <button type="button" class="ghost" data-nf-host="${esc(c.host)}">Use This</button></li>`).join("")}</ul>`
              : `<p class="small bad">No computer sharing folders answered on ${esc(r.looked.join(", ") || "this server's network")}. Type its name or address instead.</p>`;
          } catch (e) { if (f.isConnected) f.innerHTML = `<p class="small bad">${esc(e.message)}</p>`; }
          x.disabled = false;
        }
      }
    });
  } });
}
