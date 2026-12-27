"use strict";
// Thunderstorm's own pictures, the windows (26 Dec 2026, the user's; the pictures themselves: stormpics.js):
// - Your Pictures (Settings › Visualisers › Thunderstorm): the owner's Custom ones on the server (add, rename,
//   reorder, replace, delete), the ones On This Device, and From My PC (the Windows app links a folder; the person's
//   other devices sync it straight from that PC on the home network).
// - Strike Points: the picture with each bolt drawn, from where it starts in the clouds (blue) to where it lands
//   (yellow). Drag either end; tap the picture to add one; Guess Again, Ask AI (a Custom one, with the AI helper set
//   up), Delete Point, Clear All; or Plain Bolts (none: bolts anywhere, top to bottom).
// - AI Helper (Settings › Server and Services › AI Helper, the owner's): the AI that can suggest strike points (aihelp.py).
const StormPicsUI = (() => {
  const SP = window.StormPics;
  const owner = () => document.body.classList.contains("is-owner");
  const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
  const back = { back: () => open(), label: "Your Pictures" };
  const reopen = (fn) => { if ($("#dlg").open) $("#dlg").close(); setTimeout(async () => { dlgFrom = { back: back.back, until: Date.now() + 20000, label: back.label }; try { await fn(); } finally { dlgFrom = null; } }); };
  const note = (p) => (p.plain || !p.sites?.length ? "Plain Bolts" : `Strike Points (${p.sites.length})`);
  const mb = (n) => `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB`;

  async function upload(file, path) {
    const r = await fetch(path, { method: "POST", headers: { "Content-Type": file.type || "application/octet-stream", "X-PPE": "1" }, body: file });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
    return d;
  }
  // a new Custom one: its strike places guessed straight away (kept if the skyline was clear; else plain bolts)
  async function guessAndSave(p) {
    try {
      const im = await SP.loadImage(p.small);
      const g = SP.guess(im);
      if (g.sure >= 0.55 && g.sites.length >= 3) { await api("/api/stormpics/edit", { id: p.id, sites: g.sites, plain: false }); return true; }
    } catch (e) { /* (left as plain bolts) */ }
    return false;
  }

  // ---- Your Pictures
  async function open() {
    const isOwner = owner();
    const pcHere = SP.isPc, otherDevice = !SP.isPc && SP.rtc;
    const html = `<div class="sp-page">
      ${isOwner ? `<h4 class="set-h">Custom</h4>
      <p class="muted small">Kept on the server and shown to everyone who uses StormAmp, under Custom in Thunderstorm's pictures. Uploads are converted to WebP and made smaller; their details (such as where a photo was taken) are left out.</p>
      <p class="sp-acts"><button type="button" id="spAddSrv">Add Pictures…</button> <span id="spSrvSays" class="muted small" role="status"></span></p>
      <input type="file" id="spFileSrv" accept="image/jpeg,image/png,image/webp,image/gif" multiple hidden>
      <input type="file" id="spFileRep" accept="image/jpeg,image/png,image/webp,image/gif" hidden>
      <div id="spListSrv" class="sp-list"></div>` : `<p class="muted small">Custom pictures the server's owner adds show under Custom in Thunderstorm's pictures.</p>`}
      <h4 class="set-h">On This Device</h4>
      <p class="muted small">Kept on this device only, never uploaded. Up to ${SP.devMax} pictures (${mb(SP.devBytes)}).</p>
      <p class="sp-acts"><button type="button" id="spAddDev">Add Pictures…</button> <span id="spDevSays" class="muted small" role="status"></span></p>
      <input type="file" id="spFileDev" accept="image/jpeg,image/png,image/webp,image/gif" multiple hidden>
      <div id="spListDev" class="sp-list"></div>
      <h4 class="set-h">From My PC</h4>
      ${pcHere ? `<p class="muted small">A folder of pictures on this PC. Your other devices on the same home network sync them straight from here (they never go through the server) while this app is open. Strike points are saved beside each picture as a .storm.json file.</p>
        <p class="sp-acts"><button type="button" id="spPcLink">Link A Folder…</button> <button type="button" id="spPcScan">Check Now</button> <button type="button" id="spPcUnlink" class="danger-ghost">Unlink</button></p>
        <p id="spPcSays" class="muted small" role="status"></p>`
      : otherDevice ? `<p class="muted small">Pictures from a folder linked in the StormAmp app on your computer, synced straight from that computer while this device is on the same home network (never through the server).</p>
        <label class="sp-sw"><input type="checkbox" id="spSync"${SP.syncOn() ? " checked" : ""}> Sync Pictures From My PC</label>
        <p class="sp-acts"><button type="button" id="spSyncNow">Sync Now</button> <span id="spSyncSays" class="muted small" role="status"></span></p>`
      : `<p class="muted small">This browser can't link to your PC.</p>`}
      <div id="spListPc" class="sp-list"></div>
    </div>`;
    let off = null;
    await dialog("Your Pictures", html, {
      ok: "", cancel: "Close",
      onOpen: (b) => {
        const draw = () => {
          if (!b.isConnected) { off?.(); return; }
          if (isOwner) list(b.querySelector("#spListSrv"), SP.state.server, "srv");
          list(b.querySelector("#spListDev"), SP.state.device, "dev");
          list(b.querySelector("#spListPc"), SP.state.pc, "pc");
          const ds = b.querySelector("#spDevSays");
          if (ds && !ds.dataset.busy) ds.textContent = SP.state.device.length ? `${plural(SP.state.device.length, "picture")}, ${mb(SP.state.device.reduce((a, p) => a + (p.bytes || 0), 0))}` : "";
          const ps = b.querySelector("#spPcSays");
          if (ps) ps.textContent = SP.host.err ? SP.host.err : SP.host.folder ? `${SP.host.folder}: ${plural(SP.state.pc.length, "picture")}${SP.host.on ? ", offered to your other devices" : ""}` : "No folder linked.";
          const un = b.querySelector("#spPcUnlink"); if (un) un.hidden = !SP.host.folder;
          const sc = b.querySelector("#spPcScan"); if (sc) sc.hidden = !SP.host.folder;
          const lk = b.querySelector("#spPcLink"); if (lk) lk.textContent = SP.host.folder ? "Change Folder…" : "Link A Folder…";
          const ss = b.querySelector("#spSyncSays");
          if (ss) {
            const st = SP.state.sync;
            ss.textContent = [st.host && `${st.host}:`, st.status, st.replaced ? `${plural(st.replaced, "edit")} replaced by the PC's (changed there too)` : ""].filter(Boolean).join(" ");
          }
        };
        off = SP.onChange(draw);
        draw();
        SP.loadServer();
        if (isOwner) {
          const f = b.querySelector("#spFileSrv"), says = b.querySelector("#spSrvSays");
          b.querySelector("#spAddSrv").onclick = () => f.click();
          f.onchange = async () => {
            const files = [...f.files]; f.value = "";
            let n = 0, guessed = 0; const errs = [];
            for (const file of files) {
              says.textContent = `Converting ${file.name}…`;
              try {
                const p = await upload(file, `/api/stormpics/upload?name=${encodeURIComponent(SP.cleanName(file.name))}`);
                n++;
                if (await guessAndSave(p)) guessed++;
              } catch (e) { errs.push(`${file.name}: ${e.message}`); }
            }
            await SP.loadServer();
            says.textContent = [n ? `${plural(n, "picture")} added${guessed ? `, ${guessed} with strike points guessed (check them: Edit Strike Points)` : ""}${n - guessed ? `, ${n - guessed} with plain bolts` : ""}.` : "", ...errs].filter(Boolean).join(" ");
          };
          const rep = b.querySelector("#spFileRep");
          rep.onchange = async () => {
            const file = rep.files[0], id = rep.dataset.id; rep.value = "";
            if (!file) return;
            says.textContent = `Converting ${file.name}…`;
            try {
              const p = await upload(file, `/api/stormpics/replace?id=${encodeURIComponent(id)}`);
              if (!p.kept) await guessAndSave(p);
              says.textContent = p.kept ? "Picture replaced; its strike points kept." : "Picture replaced. It's a different shape, so its strike points were guessed again: check them.";
            } catch (e) { says.textContent = e.message; }
            SP.loadServer();
          };
        }
        const fd = b.querySelector("#spFileDev"), ds = b.querySelector("#spDevSays");
        b.querySelector("#spAddDev").onclick = () => fd.click();
        fd.onchange = async () => {
          const files = [...fd.files]; fd.value = "";
          ds.dataset.busy = "1";
          const errs = []; let n = 0;
          for (const file of files) {
            ds.textContent = `Adding ${file.name}…`;
            try { await SP.addDevice(file, file.name); n++; } catch (e) { errs.push(`${file.name}: ${e.message}`); }
          }
          delete ds.dataset.busy;
          ds.textContent = [n ? `${plural(n, "picture")} added, with plain bolts (Edit Strike Points to choose where they land).` : "", ...errs].filter(Boolean).join(" ");
        };
        const lk = b.querySelector("#spPcLink");
        if (lk) {
          lk.onclick = async () => { const ps = b.querySelector("#spPcSays"); ps.textContent = "Choose the folder…"; await SP.pcLink(); draw(); };
          b.querySelector("#spPcScan").onclick = async () => { const ps = b.querySelector("#spPcSays"); ps.textContent = "Looking…"; await SP.pcScan(); draw(); };
          b.querySelector("#spPcUnlink").onclick = async () => { await SP.pcUnlink(); draw(); };
        }
        const sy = b.querySelector("#spSync");
        if (sy) {
          sy.onchange = () => SP.setSync(sy.checked);
          b.querySelector("#spSyncNow").onclick = () => { SP.state.sync.replaced = 0; SP.syncNow(true); };
        }
      },
    });
    off?.();
  }

  // the rows: each kept as it is when drawn again (a name being typed is never lost); new ones added, gone ones taken off
  function list(box, items, kind) {
    if (!box) return;
    const keys = items.map((p) => p.key);
    for (const r of [...box.children]) if (!keys.includes(r.dataset.key)) r.remove();
    items.forEach((p, i) => {
      let r = box.querySelector(`[data-key="${CSS.escape(p.key)}"]`);
      if (!r) { r = row(p, kind); }
      const im = r.querySelector("img");
      if (im.getAttribute("src") !== p.small) im.src = p.small;
      r.querySelector(".sp-note").textContent = note(p) + (kind === "pc" && p.pcName ? ` · ${p.pcName}` : "");
      const nm = r.querySelector(".sp-name");
      if (nm && document.activeElement !== nm && !nm.dataset.err) nm.value = p.name;
      if (nm?.tagName === "B") nm.textContent = p.name;
      const up = r.querySelector('[data-do="up"]'), dn = r.querySelector('[data-do="down"]');
      if (up) up.disabled = i === 0;
      if (dn) dn.disabled = i === items.length - 1;
      r._p = p;
      if (box.children[i] !== r) box.insertBefore(r, box.children[i] || null);
    });
    if (!items.length) box.innerHTML = "";
  }
  function row(p, kind) {
    const r = document.createElement("div");
    r.className = "sp-row"; r.dataset.key = p.key;
    const canName = kind !== "pc" || SP.isPc, canMove = kind !== "pc";
    r.innerHTML = `<img class="sp-thumb" alt="" loading="lazy">
      <div class="sp-mid">${canName ? `<input class="sp-name" maxlength="60" aria-label="Picture name" autocomplete="off">` : `<b class="sp-name"></b>`}
        <span class="sp-err notice bad small" role="alert" hidden></span><div class="muted small sp-note"></div></div>
      <div class="sp-btns">${canMove ? `<button type="button" data-do="up" aria-label="Move Up" title="Move Up">↑</button><button type="button" data-do="down" aria-label="Move Down" title="Move Down">↓</button>` : ""}
        <button type="button" data-do="edit">Edit Strike Points</button>
        ${kind === "srv" ? `<button type="button" data-do="replace">Replace…</button>` : ""}
        ${kind !== "pc" ? `<button type="button" data-do="del" class="danger-ghost">Delete</button>` : ""}</div>`;
    const nm = r.querySelector("input.sp-name"), err = r.querySelector(".sp-err");
    const say = (m) => { err.textContent = m || ""; err.hidden = !m; if (m) nm.dataset.err = "1"; else delete nm.dataset.err; };
    if (nm) {
      const commit = async () => {
        const v = nm.value.trim(), p0 = r._p;
        if (v === p0.name) return say("");
        if (!v) return say("The picture needs a name");                 // (the box keeps what's there)
        try {
          if (kind === "srv") await api("/api/stormpics/edit", { id: p0.id, name: v });
          else if (kind === "dev") await SP.editDevice(p0.key, { name: v });
          else await SP.pcSavePoints(p0.key, p0.sites, p0.plain, v);
          say("");
          if (kind === "srv") SP.loadServer();
        } catch (e) { say(e.message); }
      };
      nm.addEventListener("change", commit);
      nm.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } });
    }
    r.querySelector(".sp-btns").onclick = async (e) => {
      const b = e.target.closest("button[data-do]"); if (!b) return;
      const p0 = r._p, box = r.parentElement, keys = [...box.children].map((x) => x.dataset.key), i = keys.indexOf(p0.key);
      try {
        if (b.dataset.do === "up" || b.dataset.do === "down") {
          const j = i + (b.dataset.do === "up" ? -1 : 1);
          if (j < 0 || j >= keys.length) return;
          [keys[i], keys[j]] = [keys[j], keys[i]];
          if (kind === "srv") { await api("/api/stormpics/order", { ids: keys.map((k) => k.slice(2)) }); await SP.loadServer(); }
          else await SP.orderDevice(keys);
        } else if (b.dataset.do === "edit") reopen(() => editor(p0, kind));
        else if (b.dataset.do === "replace") { const f = $("#spFileRep"); f.dataset.id = p0.id; f.click(); }
        else if (b.dataset.do === "del") reopen(async () => {
          const ok = await dialog("Delete Picture?", `<p>Delete “${esc(p0.name)}”${kind === "srv" ? " from the server, for everyone" : " from this device"}? It can't be undone${kind === "srv" ? "" : " (add it again from its file)"}.</p>`, { ok: "Delete" });
          if (ok) {
            try { if (kind === "srv") { await api("/api/stormpics/delete", { id: p0.id }); await SP.loadServer(); } else await SP.dropDevice(p0.key); }
            catch (er) { toast(er.message, 8000); }
          }
          setTimeout(open);
        });
      } catch (er) { toast(er.message, 8000); }
    };
    return r;
  }

  // ---- Strike Points
  async function editor(p, kind) {
    let img;
    try { img = await SP.loadImage(p.file); } catch (e) { toast(e.message, 8000); return setTimeout(open); }
    let ai = null;
    if (kind === "srv" && owner()) { try { const s = await api("/api/aihelper"); ai = s.ready && s.strikes ? s : null; } catch (e) { ai = null; } }
    let sites = (p.sites || []).map((s) => s.slice()), plain = !!p.plain || !sites.length, sel = -1, line = null;
    const html = `<div class="sp-ed">
      <p class="muted small">Blue: where a bolt starts in the clouds. Yellow: where it lands. Drag either end to move it; tap the picture to add one. Bolts land on the tallest things against the sky (peaks, towers, roofs), never on people in front.</p>
      <div class="sp-mode" role="radiogroup" aria-label="Lightning">
        <label><input type="radio" name="spMode" value="sites"${plain ? "" : " checked"}> Strike Points</label>
        <label><input type="radio" name="spMode" value="plain"${plain ? " checked" : ""}> Plain Bolts (anywhere, top to bottom)</label>
      </div>
      <div class="sp-cvbox"><canvas id="spCv" tabindex="0" aria-label="The picture with its strike points"></canvas></div>
      <p class="sp-acts"><button type="button" id="spGuess">Guess Again</button>${ai ? ` <button type="button" id="spAi">Ask AI</button>` : ""}
        <button type="button" id="spDelPt" disabled>Delete Point</button> <button type="button" id="spClear" class="danger-ghost">Clear All</button></p>
      <p id="spEdSays" class="muted small" role="status"></p>
      ${kind === "pc" && !SP.isPc ? `<p class="muted small">Saved here, then sent to your PC the next time this device links to it.</p>` : ""}
    </div>`;
    const body = await dialog(`Strike Points: ${p.name}`, html, {
      ok: "Save",
      onOpen: (b) => {
        const cv = b.querySelector("#spCv"), g = cv.getContext("2d"), says = b.querySelector("#spEdSays");
        const box = b.querySelector(".sp-cvbox");
        let W = 0, H = 0, drag = null;
        const size = () => {
          if (!b.isConnected) { window.removeEventListener("resize", size); return; }
          const w = Math.min(900, box.clientWidth || 600), h = Math.round(w * img.naturalHeight / img.naturalWidth);
          const maxH = Math.max(220, window.innerHeight * 0.55), k = h > maxH ? maxH / h : 1;
          W = Math.round(w * k); H = Math.round(h * k);
          const d = window.devicePixelRatio || 1;
          cv.width = W * d; cv.height = H * d; cv.style.width = W + "px"; cv.style.height = H + "px";
          g.setTransform(d, 0, 0, d, 0, 0);
          paint();
        };
        const P = (x, y) => [x / 100 * W, y / 100 * H];
        function paint() {
          g.clearRect(0, 0, W, H);
          g.drawImage(img, 0, 0, W, H);
          if (plain) { g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(0, 0, W, H); }
          sites.forEach((s, i) => {
            const [x0, y0] = P(s[0], s[1]), [x1, y1] = P(s[2], s[3]), on = i === sel;
            g.globalAlpha = plain ? 0.35 : 1;
            g.strokeStyle = on ? "#fff" : "rgba(220,230,255,0.85)"; g.lineWidth = on ? 3 : 2;
            g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
            for (const [x, y, c] of [[x0, y0, "#6cb4ff"], [x1, y1, "#ffd84a"]]) {
              g.beginPath(); g.arc(x, y, on ? 9 : 7, 0, Math.PI * 2); g.fillStyle = c; g.fill();
              g.lineWidth = 2; g.strokeStyle = "#000"; g.stroke();
            }
            g.globalAlpha = 1;
          });
          b.querySelector("#spDelPt").disabled = sel < 0;
        }
        const setPlain = (v) => { plain = v; b.querySelector(`input[name="spMode"][value="${v ? "plain" : "sites"}"]`).checked = true; paint(); };
        b.querySelectorAll('input[name="spMode"]').forEach((r) => (r.onchange = () => { if (r.checked) { plain = r.value === "plain"; paint(); } }));
        const at = (e) => { const rc = cv.getBoundingClientRect(); return [(e.clientX - rc.left) / rc.width * 100, (e.clientY - rc.top) / rc.height * 100]; };
        const hit = (x, y) => {
          let best = null, bd = 18;
          sites.forEach((s, i) => { for (const end of [0, 1]) { const [px, py] = P(s[end * 2], s[end * 2 + 1]), d = Math.hypot(px - x / 100 * W, py - y / 100 * H); if (d < bd) { bd = d; best = { i, end }; } } });
          return best;
        };
        const clamp = (v) => Math.round(Math.max(0, Math.min(100, v)) * 10) / 10;
        cv.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          const [x, y] = at(e), h = hit(x, y);
          if (h) { drag = h; sel = h.i; }
          else {
            if (sites.length >= 24) { says.textContent = "24 strike points at most."; return; }
            sites.push([clamp(x + 2), clamp(Math.max(1, Math.min(y - 8, y * 0.35))), clamp(x), clamp(y)]);
            sel = sites.length - 1; drag = { i: sel, end: 1 };
            if (plain) setPlain(false);
          }
          cv.setPointerCapture(e.pointerId);
          paint();
        });
        cv.addEventListener("pointermove", (e) => { if (!drag) return; const [x, y] = at(e); sites[drag.i][drag.end * 2] = clamp(x); sites[drag.i][drag.end * 2 + 1] = clamp(y); paint(); });
        const up = () => { drag = null; };
        cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
        cv.addEventListener("keydown", (e) => { if ((e.key === "Delete" || e.key === "Backspace") && sel >= 0) { e.preventDefault(); sites.splice(sel, 1); sel = -1; paint(); } });
        b.querySelector("#spDelPt").onclick = () => { if (sel >= 0) { sites.splice(sel, 1); sel = -1; paint(); } };
        b.querySelector("#spClear").onclick = () => { sites = []; sel = -1; paint(); };
        const doGuess = () => {
          const r = SP.guess(img);
          line = r.line;
          if (!r.sites.length) { says.textContent = "No clear skyline found: place the points yourself, or use Plain Bolts."; return; }
          sites = r.sites; sel = -1; setPlain(false);
          says.textContent = r.sure >= 0.55 ? `${plural(sites.length, "point")} guessed from the skyline. Check them and move any that are off.` : `${plural(sites.length, "point")} guessed, but the skyline wasn't clear: check each one.`;
        };
        b.querySelector("#spGuess").onclick = doGuess;
        const aiB = b.querySelector("#spAi");
        if (aiB) aiB.onclick = async () => {
          aiB.disabled = true; says.textContent = "Asking the AI (this can take a little while)…";
          try {
            const d = await api("/api/stormpics/ai", { id: p.id });
            if (!line) line = SP.guess(img).line;
            if (!d.sites.length) says.textContent = "The AI found nowhere a bolt could strike.";
            else { sites = SP.snap(d.sites, line); sel = -1; setPlain(false); says.textContent = `${plural(sites.length, "point")} from the AI. Check them and move any that are off.`; }
          } catch (e) { says.textContent = e.message; }
          aiB.disabled = false;
        };
        size();
        window.addEventListener("resize", size);
      },
      check: async () => {
        const clean = plain ? [] : sites;
        if (!plain && !clean.length) return "Add at least one strike point, or choose Plain Bolts";
        try {
          if (kind === "srv") { await api("/api/stormpics/edit", { id: p.id, sites: clean, plain }); await SP.loadServer(); }
          else if (kind === "pc" && SP.isPc) await SP.pcSavePoints(p.key, clean, plain);
          else await SP.editDevice(p.key, { sites: clean, plain });
        } catch (e) { return e.message; }
        return "";
      },
    });
    if (body) toast("Strike points saved");
    setTimeout(open);
  }

  // ---- AI Helper (the owner's): one form, in a window (Settings › Server) and as a page (Services › AI Helper, tidal.js)
  // html(save): the form, with the page's own Save button beside the others; wire(b): its buttons; save(b): "" or what's wrong
  async function aiForm() {
    let s = await api("/api/aihelper");
    const prov = (id) => s.providers.find((x) => x.id === id);
    const html = (save = "") => `<div class="sp-ai">
      <p class="muted small">An AI the server can ask for help with jobs that need a look at a picture. For now: suggesting where lightning strikes in Thunderstorm's Custom pictures (Ask AI in Edit Strike Points). Only you, the server's owner, can use it.</p>
      <p class="muted small">With OpenAI, Anthropic or Google, the picture is sent to that company and the cost (usually from under a cent to a few cents a picture) goes on your account with them. Ollama runs on a PC of your own, so pictures stay on your network.</p>
      <label class="set-lbl">Provider <select id="aiProv"><option value="">Not Set Up</option>${s.providers.map((x) => `<option value="${esc(x.id)}"${x.id === s.provider ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>
      <div id="aiKeyRow"><label class="set-lbl">API Key <input id="aiKey" type="password" autocomplete="off" spellcheck="false"></label>
        <p class="muted small" id="aiKeySays"></p></div>
      <div id="aiOllRow"><label class="set-lbl">Ollama's Address ${urlBox("aiHost", s.host ? `${s.scheme}://${s.host}${s.port ? `:${s.port}` : ""}` : "", { label: "Ollama's address", port: String(s.ollamaPort) })}</label>
        <p class="muted small">The PC running Ollama, as the server reaches it (its name or address). Ollama's usual port is ${s.ollamaPort}; leave the port empty for that.</p></div>
      <div id="aiModelRow">
      <label class="set-lbl">Model <select id="aiPick"></select></label>
      <input id="aiModel" class="ai-typed" aria-label="Model's name" placeholder="The model's name" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="100" hidden>
      <p class="muted small" id="aiModelSays"></p>
      <div id="aiWatch" class="ai-watch" hidden></div>
      <label class="set-lbl">When the Model Is Retired <select id="aiAuto"><option value="">Tell Me</option><option value="1"${s.auto ? " selected" : ""}>Switch For Me</option></select></label>
      <p class="muted small">StormAmp asks the service once a day whether your model is still there. Switch For Me moves to the newest of the same kind, once it has read a test picture. Its price can differ.</p>
      </div>
      <label class="sp-sw"><input type="checkbox" id="aiStrikes"${s.strikes ? " checked" : ""}> Suggest Thunderstorm Strike Points</label>
      <p class="sp-acts">${save}<button type="button" id="aiTest">Test Connection</button> <button type="button" id="aiForget" class="danger-ghost">Forget</button></p>
      <p id="aiSays" class="small" role="status"></p>
    </div>`;
    const TYPED = "*";                              // (Type a Name…)
    const modelOf = (b) => { const v = b.querySelector("#aiPick").value; return v === TYPED ? b.querySelector("#aiModel").value.trim() : v; };
    const read = (b) => {
      const pv = b.querySelector("#aiProv").value, out = { provider: pv, model: modelOf(b), auto: b.querySelector("#aiAuto").value === "1", key: b.querySelector("#aiKey").value.trim(), strikes: b.querySelector("#aiStrikes").checked };
      if (pv === "ollama") {
        const v = urlBoxValue(b.querySelector("#aiHost"));
        if (v) { try { const u = new URL(v); Object.assign(out, { scheme: u.protocol.replace(":", ""), host: u.hostname.replace(/^\[|\]$/g, ""), port: u.port }); } catch (e) { out.host = "?"; } }
      }
      return out;
    };
    const save = async (b) => {
      try { s = await api("/api/aihelper", read(b)); } catch (e) { return e.message; }
      return "";
    };
    return {
      html, save,
      wire: (b) => {
        const pv = b.querySelector("#aiProv"), model = b.querySelector("#aiModel"), sel = b.querySelector("#aiPick"), watch = b.querySelector("#aiWatch"), says = b.querySelector("#aiSays");
        let last = s.provider, list = null, asked = 0;      // (list: the service's models, once it has answered)
        const day = (d) => new Date(d + "T12:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
        // the drop-down: the usual one, what the service has, the one picked (even if it isn't there), or a name typed
        const picks = (want) => {
          const p = prov(pv.value), usual = p?.model || "", has = list || [], name = (m) => `${m.name}${m.name !== m.id ? ` (${m.id})` : ""}${m.retires ? `, retires ${day(m.retires)}` : ""}`;
          if (want === usual) want = "";
          const opt = (v, t) => `<option value="${esc(v)}">${esc(t)}</option>`;
          sel.innerHTML = opt("", `${usual} (the usual)`) + (want && want !== TYPED && !has.some((m) => m.id === want) ? opt(want, list ? `${want} (not on the list)` : want) : "")
            + has.filter((m) => m.id !== usual).map((m) => opt(m.id, name(m))).join("") + opt(TYPED, "Type a Name…");
          sel.value = want || ""; model.hidden = sel.value !== TYPED;
        };
        const listed = async () => {
          const n = ++asked, p = prov(pv.value), key = b.querySelector("#aiKey").value.trim(), note = b.querySelector("#aiModelSays"), f = read(b);
          if (!p || (p.key ? !key && !(s.hasKey && pv.value === s.provider) : !f.host || f.host === "?")) return;
          note.textContent = `Asking ${p.name} for its models…`;
          let got = null, bad = "";
          try { got = (await api("/api/aihelper/models", f)).models; } catch (e) { bad = e.message; }
          if (n !== asked || !b.isConnected) return;        // (another service picked meanwhile)
          list = got; picks(sel.value);
          note.textContent = bad ? `Couldn't list the models: ${bad}` : `${plural(got.length, "model")}, the newest first.${pv.value === "openai" ? " OpenAI doesn't say which can look at pictures: Test Connection finds out." : ""}`;
        };
        const watched = () => {
          const w = pv.value === s.provider ? s.watch : null;
          watch.hidden = !s.ready || pv.value !== s.provider;
          if (watch.hidden) return;
          watch.className = `ai-watch small notice ${w?.state === "gone" || w?.state === "soon" ? "bad" : "good"}`;
          const line = !w ? "Not checked yet." : (w.text ? `${w.text}. ` : w.state === "ok" ? "Your model is still offered. " : "") + (w.state === "ok" && w.to ? `A newer one of the same kind is out: ${w.to}. ` : "")
            + (w.error ? `The last check didn't work: ${w.error}. ` : "") + (w.at ? `Checked ${new Date(w.at * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}.` : "");
          watch.innerHTML = `<span>${esc(line)}</span><span class="ai-btns">${w?.to ? `<button type="button" data-aito="${esc(w.to)}">Switch To ${esc(w.to)}</button>` : ""}<button type="button" class="ghost" data-aicheck="1">Check Now</button></span>`;
        };
        const said = (bad, t) => { says.className = `small notice ${bad ? "bad" : "good"}`; says.textContent = t; };
        watch.onclick = async (ev) => {
          const to = ev.target.closest("[data-aito]")?.dataset.aito, x = ev.target.closest("button");
          if (!x) return;
          x.disabled = true; says.className = "small"; says.textContent = to ? `Trying ${to}…` : "Checking…";
          try {
            s = to ? await api("/api/aihelper/switch", { model: to }) : await api("/api/aihelper/check", {});
            if (to) { picks(s.model); said(false, `Switched to ${to}. It read the test picture.`); } else says.textContent = "";
          } catch (e) { said(true, e.message); }
          watched();
          if (typeof actPoll === "function") actPoll();
        };
        sel.onchange = () => { model.hidden = sel.value !== TYPED; if (!model.hidden) model.focus(); };
        b.querySelector("#aiKey").onchange = listed;
        b.querySelector("#aiOllRow").addEventListener("change", listed);
        // the first look for a model just saved: in the background, so saving never waits for it
        const look = () => { if (s.ready && !s.watch) api("/api/aihelper/check", {}).then((r) => { if (b.isConnected && r.provider === s.provider && r.model === s.model) { s = r; watched(); } }).catch(() => {}); };
        const show = () => {
          const p = prov(pv.value);
          b.querySelector("#aiKeyRow").hidden = !p || !p.key;
          b.querySelector("#aiOllRow").hidden = pv.value !== "ollama";
          b.querySelector("#aiKeySays").textContent = s.hasKey && pv.value === s.provider ? "A key is saved. Leave this empty to keep it." : "";
          b.querySelector("#aiModelRow").hidden = !p;
          if (pv.value !== last) { last = pv.value; list = null; asked++; b.querySelector("#aiKey").value = ""; picks(pv.value === s.provider ? s.model : ""); b.querySelector("#aiModelSays").textContent = ""; listed(); }
          watched();
        };
        pv.onchange = show; picks(s.model); show(); listed(); look();
        b.querySelector("#aiTest").onclick = async () => {
          says.className = "small"; says.textContent = "Saving and asking…";
          try { s = await api("/api/aihelper", read(b)); b.querySelector("#aiKey").value = ""; show(); await api("/api/aihelper/test", {}); look(); says.className = "small notice good"; says.textContent = "It answered and read the test picture: the AI helper is ready."; }
          catch (e) { says.className = "small notice bad"; says.textContent = e.message; }
        };
        b.querySelector("#aiForget").onclick = async () => {
          try { s = await api("/api/aihelper/forget", {}); pv.value = ""; b.querySelector("#aiKey").value = ""; show(); says.className = "small"; says.textContent = "Forgotten: the key and settings are gone from the server."; }
          catch (e) { says.className = "small notice bad"; says.textContent = e.message; }
        };
        const sv = b.querySelector("#aiSave");      // (the page's; a window has its own)
        if (sv) sv.onclick = async () => {
          sv.disabled = true;
          const bad = await save(b);
          sv.disabled = false;
          if (!bad) { b.querySelector("#aiKey").value = ""; show(); look(); }
          says.className = `small notice ${bad ? "bad" : "good"}`; says.textContent = bad || "Saved.";
        };
      },
    };
  }
  async function aiDialog() {
    let f;
    try { f = await aiForm(); } catch (e) { return toast(e.message, 8000); }
    await dialog("AI Helper", f.html(), { ok: "Save", onOpen: f.wire, check: f.save });
  }

  return { open, editor, aiForm, aiDialog };
})();
window.StormPicsUI = StormPicsUI;
