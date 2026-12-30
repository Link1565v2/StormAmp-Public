"use strict";
// Settings › Move StormAmp (30 Dec 2026, the owner's; moving.py and transfer.py on the server): the data folder to another
// folder on the same computer, or everything to another computer in one file locked with a passphrase. And the first
// page's Bring StormAmp From Another Computer, on a StormAmp nobody has set up.
const mvSize = (n) => !n ? "none" : n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`;
// the server restarting: waits for one that started since, then goes to its page
async function mvWaitBack(was, say, url = "/api/status") {
  const t0 = Date.now();
  for (;;) {
    await new Promise((r) => setTimeout(r, 2000));
    try {
      const r = await fetch(url, { cache: "no-store" }), s = await r.json();
      if (s.asleep) { location.href = "/asleep.html"; return; }
      // (someone not signed in on it is still an answer: it's back)
      if (r.status === 401 || r.status === 409 || (s.started && s.started !== was)) { location.href = "/"; return; }
    } catch {}            // (not back yet)
    const m = Math.floor((Date.now() - t0) / 60000);
    say(m < 1 ? "" : ` It's taken ${m} minute${m > 1 ? "s" : ""} so far. A big library's data can take a while on a slow drive.`);
  }
}
async function moveStormAmp() {
  let st;
  try { st = await api("/api/move"); } catch (e) { return toast(e.message, 8000); }
  let timer = 0, page = "", drawn = "", gone = false, look = null, sizes = null, check = null, removed = null, sure = "";
  const kept = { to: "", folder: "", copies: false, p1: "", p2: "" };     // (what's typed: never lost to a redraw or an error)
  const row = (title, desc, control = "") =>
    `<div class="set-row"><span class="set-text"><b>${title}</b>${desc ? `<small>${desc}</small>` : ""}</span>${control}</div>`;
  const btn = (act, label, cls = "", off = false) => `<button type="button" data-act="${act}" class="${cls}" ${off ? "disabled" : ""}>${label}</button>`;
  const open = { folders: "Folders", backups: "Playlist Backups", ytdl: "YouTube Music Downloads", services: "Self-Hosted Services",
    tidal: "Tidal", ytm: "YouTube Music", spotify: "Spotify" };          // (app.js SET_GO)
  const busy = () => st.busy.length ? `<p class="notice bad">StormAmp is busy ${esc(st.busy.join(", "))}. You can go on, but the restart cuts that short.</p>` : "";
  const err = (e) => `<p class="bad" id="mvErr" ${e ? "" : "hidden"}>${esc(e || "")}</p>`;
  const html = () => {
    if (st.copying) {
      const c = st.copying;
      return `<p>Copying StormAmp's data to <b>${esc(c.to)}</b>: ${mvSize(c.done)} of ${mvSize(c.total)}.</p>
        <progress max="${c.total || 1}" value="${c.done}" style="width:100%"></progress>
        <p class="muted">You can carry on using StormAmp. When it's copied, the server restarts, copies anything that changed since, and checks it.
        Then it uses the new folder. You can close this page.</p><p>${btn("stop", "Stop")}</p>`;
    }
    if (page === "data") return `<p>StormAmp's data is in <b>${esc(st.folder)}</b>. That's its settings, people, sign-ins, backups and playback copies. Your music isn't in there and doesn't move.</p>
      <label class="move-box">New folder<input id="mvTo" type="text" style="width:100%" placeholder="${st.windows ? "D:\\StormAmp Data" : "/srv/stormamp"}" value="${esc(kept.to)}" spellcheck="false"></label>
      <p class="muted small">Type a new name and StormAmp makes the folder. It can't be inside StormAmp's program folder.</p>
      ${look ? `<div class="notice"><p>${plural(look.files, "file")}, ${mvSize(look.bytes)}, to <b>${esc(look.to)}</b> (${mvSize(look.free)} free there).</p>
        <p>StormAmp keeps working while it copies, then restarts to finish. If it doesn't start from the new folder, it goes back to this one by itself. This folder is left as it is until you remove it.</p></div>${busy()}` : ""}
      ${err()}<p>${look ? btn("start", "Move The Data", "primary") : btn("look", "Check This Folder", "primary")} ${btn("home", "Back")}</p>`;
    if (page === "pc") return `<ol>
        <li>Make a transfer file here. StormAmp goes to sleep on this computer, so the two never sync the same playlists.</li>
        <li>Install StormAmp on the new computer and copy the file there.</li>
        <li>On its first page, choose <b>Bring StormAmp From Another Computer</b> and type the passphrase.</li></ol>
      ${sizes ? `<div class="set-card">${row("Always goes", `Settings, people, sign-ins, playlist links, history and backups: about ${mvSize(sizes.always)}.`)}
        <label class="set-row"><span class="set-text"><b>Playback Copies</b><small>Songs changed so players can skip in them, and year videos: ${mvSize(sizes.copies)}. StormAmp makes them again when they're needed.</small></span><input type="checkbox" id="mvCopies" ${kept.copies ? "checked" : ""}></label>
        ${row("Stays behind", `Logs, downloaded tools, the version kept for Roll Back and sign-in windows' browser profiles: ${mvSize(sizes.left)}.`)}</div>` : `<p class="muted">Adding up what there is…</p>`}
      <label class="move-box">Folder for the file<input id="mvFolder" type="text" style="width:100%" placeholder="Leave empty to download it after" value="${esc(kept.folder)}" spellcheck="false"></label>
      <p><label class="move-box">Passphrase<input id="mvP1" type="password" autocomplete="new-password" style="width:100%" value="${esc(kept.p1)}"></label></p>
      <p><label class="move-box">Passphrase again<input id="mvP2" type="password" autocomplete="new-password" style="width:100%" value="${esc(kept.p2)}"></label></p>
      <p class="muted small">At least ${st.minPass} characters. The file holds everyone's sign-ins, and only this opens it. If you forget it, make a new file.</p>
      ${busy()}${err()}<p>${btn("transfer", sure === "transfer" ? "Tap Again: StormAmp Stops Here" : "Make Transfer File…", "primary", !sizes)} ${btn("home", "Back")}</p>`;
    let top = "";
    const a = st.arrived;
    if (a) {
      const bad = check ? [...check.folders, ...check.signins].filter((x) => !x.ok).length : 0;
      const line = (x, what) => row(`${x.ok ? "✓" : "✗"} ${esc(x.name)}`, esc(x.ok ? x.path || "Works" : what === "f" ? `${x.path} isn't on this computer` : x.error || "Doesn't work"),
        x.ok || !open[x.at] ? "" : `<button type="button" data-open="${open[x.at]}">${what === "f" ? "Choose Folder…" : "Sign In…"}</button>`);
      top += `<div class="notice"><p><b>StormAmp has moved here from ${esc(a.from || "another computer")}.</b> ${check ? bad ? `${plural(bad, "thing")} to put right:` : "Every folder and sign-in works." : "Trying its folders and sign-ins…"}</p></div>
        ${check ? `<div class="set-card">${check.folders.map((x) => line(x, "f")).join("")}${check.signins.map((x) => line(x, "s")).join("")}</div>` : ""}
        <p class="muted small">Also check: apps and browsers need this computer's address (or give it the old one's). A public web address needs its proxy pointed here. Pay Back on Tidal and Android TVs need signing in or allowing again.
        ${a.plexHere ? "StormAmp still uses the Plex on the old computer. If you move Plex as well, choose it again under Settings › Plex Server." : ""}
        ${a.locked?.length ? `<br>${plural(a.locked.length, "saved sign-in")} couldn't be read on the old computer either: ${esc(a.locked.join(", "))}.` : ""}</p>
        <p>${btn("check", "Check Again")} ${btn("seen", "Done")}</p>`;
    }
    if (st.failed) top += `<div class="notice bad"><p>The last move didn't happen: ${esc(st.failed.message)}.</p><p>${btn("seen", "OK")}</p></div>`;
    if (st.stage === "failed") top += `<p class="bad">The last move didn't finish: ${esc(st.message)}</p>`;
    if (removed) top += `<p class="notice">${removed.leftCount ? `Removed what was StormAmp's from ${esc(removed.folder)}. ${plural(removed.leftCount, "other file")} left there: ${esc([...removed.left, ...removed.failed].slice(0, 6).join(", "))}` : `${esc(removed.folder)} is gone.`}</p>`;
    const old = (act, what, path) => row(`Old ${what}`, `${esc(path)} isn't used any more. Removing it can't be undone.`, btn(act, sure === act ? "Tap Again to Remove" : "Remove…", "danger"));
    return `${top}<div class="set-card">
      ${row("Data folder", esc(st.fixed || st.folder), st.fixed ? "" : btn("data", "Move…"))}
      ${st.old ? row("Move back", `StormAmp's data was in ${esc(st.old)}. Moving back takes everything that's changed since with it.`, btn("back", "Move Back…")) + old("removeOld", "data folder", st.old) : ""}
      ${st.windows ? row("Program folder", `${esc(st.program)}<br>To move it, run StormAmp's installer on that computer and choose another folder. Your data stays where it is.`) : ""}
      ${st.oldProgram ? old("removeProgram", "program folder", st.oldProgram) : ""}
      ${row("New computer", "Settings, people, sign-ins, playlist links and backups, in one locked file.", btn("pc", "Move There…"))}</div>`;
  };
  const draw = (b, force) => {
    const k = html();
    if (!force && k === drawn) return;
    drawn = k;
    b.querySelector("#moveBody").innerHTML = k;
  };
  const read = (b) => {
    const v = (id) => b.querySelector(id);
    if (v("#mvTo")) kept.to = v("#mvTo").value;
    if (v("#mvFolder")) { kept.folder = v("#mvFolder").value; kept.p1 = v("#mvP1").value; kept.p2 = v("#mvP2").value; }
    if (v("#mvCopies")) kept.copies = v("#mvCopies").checked;
  };
  const fail = (b, m) => { const e = b.querySelector("#mvErr"); if (e) { e.textContent = m; e.hidden = false; e.scrollIntoView({ block: "nearest" }); } else toast(m, 9000); };
  const away = (b, text) => {
    gone = true;
    clearInterval(timer);
    b.querySelector("#moveBody").innerHTML = `<p>${text}<span id="mvLong"></span></p>`;
    mvWaitBack(st.started, (m) => { const e = b.querySelector("#mvLong"); if (e) e.textContent = m; });
  };
  await dialog("Move StormAmp", `<div class="td-page sd-page" id="moveBody"></div>`, { ok: "", cancel: "Close", onOpen: (b) => {
    const runCheck = async () => { check = null; draw(b); try { check = await api("/api/move/check"); } catch (e) { check = { folders: [], signins: [{ name: "StormAmp", ok: false, error: e.message }] }; } if (!page && !gone) draw(b); };
    draw(b);
    if (st.arrived) runCheck();
    timer = setInterval(async () => {
      if (gone || page) return;                     // (nothing's redrawn under someone typing)
      const was = st.copying;
      try { st = await api("/api/move"); } catch { if (was && !gone) away(b, "The data is copied. StormAmp is restarting to finish the move…"); return; }
      draw(b);
    }, 1500);
    b.oninput = (ev) => { read(b); if (ev.target.id === "mvTo" && look) { look = null; const at = ev.target.selectionStart; draw(b, true); const i = b.querySelector("#mvTo"); i.focus(); i.setSelectionRange(at, at); } };
    b.onclick = async (ev) => {
      const o = ev.target.closest("[data-open]");
      if (o) return setGoOpen(o.dataset.open, moveStormAmp, "Move StormAmp");
      const x = ev.target.closest("[data-act]");
      if (!x || gone) return;
      read(b);
      const act = x.dataset.act, post = (body) => api("/api/move", body);
      const twice = ["removeOld", "removeProgram", "transfer"].includes(act);
      if (act === "transfer") {
        if (kept.p1.trim().length < st.minPass) return fail(b, `Use a longer passphrase: at least ${st.minPass} characters`);
        if (kept.p1 !== kept.p2) return fail(b, "The two passphrases aren't the same");
      }
      if (twice && sure !== act) { sure = act; draw(b, true); setTimeout(() => { if (sure === act && !gone) { sure = ""; read(b); draw(b, true); } }, 6000); return; }
      sure = "";
      if (act === "home" || act === "data" || act === "pc") {
        page = act === "home" ? "" : act; look = null; removed = null;
        draw(b, true);
        if (act === "pc" && !sizes) { try { sizes = await api("/api/move/sizes"); } catch (e) { return fail(b, e.message); } read(b); if (page === "pc") draw(b, true); }
        return;
      }
      x.disabled = true;
      try {
        if (act === "back") { kept.to = st.old; page = "data"; look = await post({ action: "look", to: kept.to }); draw(b, true); return; }
        if (act === "look") { look = await post({ action: "look", to: kept.to }); draw(b, true); return; }
        if (act === "check") return void await runCheck();
        if (act === "transfer") {
          await post({ action: "transfer", folder: kept.folder, copies: kept.copies, passphrase: kept.p1 });
          return away(b, "StormAmp is going to sleep and making the file. This page changes when it's there…");
        }
        st = await post({ action: act, to: look?.to });
        if (st.removed) removed = st.removed;
        if (act === "start") page = "";
        draw(b, true);
      } catch (e) { x.disabled = false; if (act === "back") draw(b, true); fail(b, e.message); }
    };
  } });
  clearInterval(timer);
}

// The first page of a StormAmp nobody has set up: a transfer file from another computer, and its passphrase
async function bringStormAmp() {
  let st;
  try { st = await api("/api/setup/restore"); } catch (e) { return showLogin(e.message); }
  let gone = false, timer = 0;
  await dialog("Bring StormAmp From Another Computer", `<div class="td-page">
    <p>On the old computer, open Settings › <b>Move StormAmp</b> and make a transfer file. Then choose it here.</p>
    <div id="brFiles"></div>
    ${st.here ? `<p><button type="button" id="brPick">Choose File…</button> <input type="file" id="brFile" accept=".stormamp" hidden></p>
      <p class="muted small">Or copy a big one straight into ${esc(st.folder)}.</p>`
    : `<p class="muted small">From this device, copy the file into StormAmp's data folder on its computer first. Or open this page on that computer to choose the file.</p>`}
    <p><label class="move-box">Passphrase<input id="brPass" type="password" autocomplete="off" style="width:100%"></label></p>
    <p id="brSay" class="small" hidden></p>
    <p><button type="button" class="primary" id="brGo">Bring It Here</button> <button type="button" id="brLook">Look Again</button></p></div>`, { ok: "", cancel: "Close", onOpen: (b) => {
    const q = (s) => b.querySelector(s);
    const say = (m, bad) => { q("#brSay").textContent = m; q("#brSay").hidden = !m; q("#brSay").classList.toggle("bad", !!bad); };
    const files = (pick) => {
      const was = pick || q("input[name=br]:checked")?.value;
      q("#brFiles").innerHTML = st.files.length ? st.files.map((f, i) => `<label style="display:block"><input type="radio" name="br" value="${esc(f)}" ${f === was || (!was && !i) ? "checked" : ""}> ${esc(f)}</label>`).join("")
        : `<p class="muted">No transfer file here yet.</p>`;
    };
    const lock = (on) => { for (const x of b.querySelectorAll("button, input")) x.disabled = on; };
    files();
    q("#brLook").onclick = async () => { try { st = await api("/api/setup/restore"); files(); say(st.files.length ? "" : "Still no transfer file there."); } catch (e) { say(e.message, true); } };
    if (q("#brPick")) {
      q("#brPick").onclick = () => q("#brFile").click();
      q("#brFile").onchange = () => {
        const f = q("#brFile").files[0];
        if (!f) return;
        const x = new XMLHttpRequest();
        x.open("POST", "/api/setup/restore/upload");
        x.setRequestHeader("X-PPE", "1");
        x.upload.onprogress = (e) => say(`Copying it in: ${mvSize(e.loaded)} of ${mvSize(e.total)}`);
        x.onerror = () => { lock(false); say("The file didn't get there: try again", true); };
        x.onload = async () => {
          lock(false);
          let r = {};
          try { r = JSON.parse(x.responseText); } catch {}
          if (x.status !== 200) return say(r.error || `HTTP ${x.status}`, true);
          try { st = await api("/api/setup/restore"); } catch (e) { return say(e.message, true); }
          files(r.file); say("");
          q("#brPass").focus();
        };
        lock(true);
        x.send(f);
      };
    }
    q("#brGo").onclick = async () => {
      const f = q("input[name=br]:checked")?.value;
      if (!f) return say("Choose the transfer file first", true);
      if (!q("#brPass").value) return say("Type the passphrase the file was made with", true);
      lock(true);
      say("Opening it…");
      try { st = await api("/api/setup/restore", { file: f, passphrase: q("#brPass").value }); } catch (e) { lock(false); return say(e.message, true); }
      const was = st.started;
      const wait = () => { if (gone) return; gone = true; clearInterval(timer); say("It's all here. StormAmp is restarting with it…"); mvWaitBack(was, () => {}, "/api/setup/restore"); };
      timer = setInterval(async () => {
        if (gone) return;
        try { st = await api("/api/setup/restore"); } catch { return wait(); }
        if (st.error) { clearInterval(timer); lock(false); return say(st.error, true); }
        if (st.started !== was || st.job?.restarting) return wait();
        if (st.job) say(`Opening it: ${mvSize(st.job.done)} of ${mvSize(st.job.total)}`);
      }, 1000);
    };
  } });
  clearInterval(timer);
}
