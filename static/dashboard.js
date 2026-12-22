"use strict";
// The owner's dashboard (dashboard.html; app.py dashboard_data, dashboard.py): what's playing
// now, everywhere (Activity's list, every few seconds), the PC StormAmp's on, the services,
// the library in numbers, everyone's plays over a period (Plex's history), and the people
// with their players. Only reads. Only the owner of the Plex server can open it.
(() => {
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (n) => (n == null ? "–" : Number(n).toLocaleString());
  const bytes = (b) => { if (b == null) return "–"; const u = ["B", "KB", "MB", "GB", "TB"]; let i = 0; while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; } return `${b.toFixed(b < 10 && i ? 1 : 0)} ${u[i]}`; };
  const clock = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const ago = (t) => {
    if (!t) return "never";
    const s = Date.now() / 1000 - t;
    if (s < 60) return "just now";
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    if (s < 86400 * 30) return `${Math.round(s / 86400)} d ago`;
    return new Date(t * 1000).toLocaleDateString();
  };
  const span = (s) => { const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`; };
  // (a cover, at the size the server makes nearest above; none: a plain tile)
  // (audit 18 Dec: a cover that doesn't load becomes the plain tile by mount()'s "error" listener, which knows it by
  // data-art. It was an inline onerror=, which the page's Content-Security-Policy (script-src 'self') never runs.)
  const art = (key, size = 240) => (key ? `<img data-art loading="lazy" alt="" src="/api/thumb?a=${encodeURIComponent(key)}&s=${[60, 120, 240, 480].find((s) => s >= size) || 480}">` : `<span class="noart"></span>`);
  function noArt(ev) {
    const img = ev.target;
    if (!(img instanceof HTMLImageElement) || img.dataset.art === undefined || !img.parentNode) return;
    // (in the app, app.js's own "error" listener asks for the copy kept with a download first: hidden till it comes,
    // and the plain tile only if that fails too)
    if (typeof Offline !== "undefined" && !img.dataset.artOnce && /\/api\/thumb\?a=\d+/.test(img.getAttribute("src") || "")) { img.dataset.artOnce = "1"; img.style.visibility = "hidden"; return; }
    const blank = document.createElement("span");
    blank.className = "noart";
    img.replaceWith(blank);
  }
  async function get(path) {
    const r = await fetch(path, { cache: "no-store", credentials: "same-origin" });
    if (!r.ok) { const e = new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`); e.status = r.status; throw e; }
    return r.json();
  }

  // Draws the dashboard into root (its .dh header and #dMain) and keeps it up to date until the
  // returned stop() (the app's panel, activity.js openDash, closing): no timer or listener is left.
  function mount(root, opts) {
  const inApp = !!(opts && opts.inApp);
  const $ = (s) => root.querySelector(s);
  let stopped = false;
  let days = 30;
  try { days = +localStorage.getItem("ppe.dashDays") || 30; } catch {}
  let D = null, A = null, S = null;       // the dashboard, Activity, the services
  const main = $("#dMain");

  function gate(e) {
    main.dataset.state = "gate";
    main.innerHTML = `<div class="gate card"><h2>Dashboard</h2><p>${e.status === 401 ? "Sign in to StormAmp first." : e.status === 403 ? "Only the owner of the Plex server can see the dashboard."
      : `Couldn't load it: ${esc(e.message)}`}</p>${inApp ? "" : `<p><a href="/">Open StormAmp</a></p>`}</div>`;
  }

  // ---- the page's parts
  function nowPlaying() {
    if (!A) return `<section class="card"><h2>Now playing</h2><p class="muted">Loading…</p></section>`;
    const list = A.playing || [];
    const items = list.map((x) => {
      const pct = x.duration ? Math.min(100, (100 * x.offset) / x.duration) : 0;
      const img = x.image ? `<img alt="" src="${esc(x.image)}">` : art(x.albumKey, 240);
      const tags = [x.state === "paused" ? "Paused" : "",
        x.decision ? (x.decision === "transcode" ? `<span class="tag tc">Converting${x.toCodec ? " to " + esc(x.toCodec.toUpperCase()) : ""}</span>` : `<span class="tag">${x.decision === "direct play" ? "Direct play" : "Direct stream"}</span>`) : "",
        x.codec ? `<span class="tag">${esc(x.codec.toUpperCase())}${x.kbps ? " · " + num(x.kbps) + " kbps" : ""}</span>` : "",
        x.bandwidth ? `<span class="tag">${num(x.bandwidth)} kbps out</span>` : "",
        x.local == null ? "" : `<span class="tag">${x.local ? "Home network" : "Away"}</span>`,
        x.kind === "book" ? `<span class="tag">Audiobook</span>` : x.kind === "tidal" ? `<span class="tag">Tidal</span>` : ""]
        .map((t) => (t && !t.startsWith("<") ? `<span class="tag">${t}</span>` : t)).join("");
      return `<div class="ses">${img}<div class="t"><b title="${esc(x.title)}">${esc(x.title)}</b><span class="a muted">${esc([x.artist, x.album].filter(Boolean).join(" — "))}</span>
        <span class="who">${esc(x.user || "Someone")} · ${esc([x.player, x.product].filter(Boolean).join(" · "))}</span><div class="tags">${tags}</div>
        <div class="bar"><i style="width:${pct.toFixed(1)}%"></i></div><div class="tm"><span>${clock(x.offset)}</span><span>${x.duration ? clock(x.duration) : ""}</span></div></div></div>`;
    }).join("");
    return `<section class="card"><h2>Now playing <span class="n">${list.length || ""}</span></h2>
      ${A.playingError ? `<p class="err">Plex isn't answering: ${esc(A.playingError)}</p>` : ""}
      ${items ? `<div class="np-list">${items}</div>` : `<p class="muted">Nothing's playing.</p>`}</section>`;
  }

  function meter(label, used, total, extra = "") {
    if (used == null || !total) return "";
    const f = used / total, cls = f > 0.95 ? "full" : f > 0.85 ? "hi" : "";
    return `<div class="meter"><div class="ml"><span>${label}</span><span>${extra || `${bytes(used)} of ${bytes(total)}`}</span></div>
      <div class="track" role="img" aria-label="${esc(label)}: ${Math.round(f * 100)}% used"><i class="${cls}" style="width:${(f * 100).toFixed(1)}%"></i></div></div>`;
  }
  function server() {
    const s = D.server, m = s.machine || {}, mem = m.memory, px = s.plex;
    return `<section class="card"><h2>Server</h2>
      <div class="stats">
        <div class="stat"><div class="v">${span(D.at - s.started)}</div><div class="l">StormAmp up</div></div>
        <div class="stat"><div class="v">${m.cpu == null ? "–" : Math.round(m.cpu) + "%"}</div><div class="l">Processor</div></div>
        <div class="stat"><div class="v">${mem && mem.stormamp ? bytes(mem.stormamp) : "–"}</div><div class="l">StormAmp's memory</div></div>
      </div>
      ${m.cpu == null ? "" : meter("Processor", m.cpu, 100, `${Math.round(m.cpu)}%`)}
      ${mem ? meter("Memory", mem.used, mem.total) : ""}
      ${(m.drives || []).map((d) => meter(`${esc(d.drive)} <span class="muted">${esc(d.what.join(", "))}</span>`, d.total - d.free, d.total, `${bytes(d.free)} free of ${bytes(d.total)}`)).join("")}
      <p class="muted" style="margin:12px 0 0">${px ? `Plex: ${esc(px.name)} · ${esc(px.version)}${px.platform ? " · " + esc(px.platform) : ""}` : s.plexError ? `<span class="err">Plex: ${esc(s.plexError)}</span>` : ""}
        <br>Library read ${s.libraryLoading ? "now (reading…)" : ago(s.libraryReadAt)}${s.libraryError ? ` · <span class="err">${esc(s.libraryError)}</span>` : ""}</p></section>`;
  }
  function services() {
    return `<section class="card"><h2>Services</h2>${S ? `<div class="svc">${S.map((x) => `<span class="st ${x.state}">${esc(x.name)}</span><span class="d" title="${esc(x.detail)}">${esc(x.detail)}</span>`).join("")}</div>`
      : `<p class="muted">Checking…</p>`}</section>`;
  }
  function library() {
    const l = D.library;
    if (!l) return `<section class="card"><h2>Library</h2><p class="muted">Not read yet.</p></section>`;
    return `<section class="card"><h2>Library</h2><div class="stats">
      <div class="stat"><div class="v">${num(l.tracks)}</div><div class="l">Songs</div></div>
      <div class="stat"><div class="v">${num(l.albums)}</div><div class="l">Albums</div></div>
      <div class="stat"><div class="v">${num(l.artists)}</div><div class="l">Artists</div></div>
      <div class="stat"><div class="v">${num(Math.round(l.hours / 24))} d</div><div class="l">${num(l.hours)} hours of music</div></div>
      <div class="stat"><div class="v">${num(l.added7)}</div><div class="l">Songs added this week</div></div>
      <div class="stat"><div class="v">${num(l.added30)}</div><div class="l">In 30 days</div></div>
      <div class="stat"><div class="v">${l.tracks ? Math.round((100 * l.neverPlayed) / l.tracks) : 0}%</div><div class="l">Never played (yours)</div></div>
    </div></section>`;
  }

  const PERIODS = [[1, "Today"], [7, "7 days"], [30, "30 days"], [90, "90 days"], [365, "A year"]];
  function plays() {
    const p = D.plays;
    const head = `<h2>Plays ${p ? `<span class="n">${num(p.total)}</span>` : ""}<span class="dseg" role="group" aria-label="Period">${PERIODS.map(([d, l]) => `<button type="button" data-days="${d}" class="${d === days ? "on" : ""}">${l}</button>`).join("")}</span></h2>`;
    if (!p) return `<section class="card">${head}<p class="${D.playsError ? "err" : "muted"}">${D.playsError ? `Couldn't read Plex's history: ${esc(D.playsError)}` : "Loading…"}</p></section>`;
    const list = (title, rows, fn) => `<div><h3>${title}</h3>${rows.length ? `<ol class="dtop">${rows.map(fn).join("")}</ol>` : `<p class="muted">None.</p>`}</div>`;
    return `<section class="card">${head}
      ${days > 1 ? `<div class="chart" id="chart"></div>` : ""}
      <div class="lists">
        ${list("Top artists", p.artists, (x, i) => `<li class="na"><span class="r">${i + 1}</span><span class="x"><div>${esc(x.name)}</div></span><span class="c">${num(x.plays)}</span></li>`)}
        ${list("Top songs", p.songs, (x, i) => `<li><span class="r">${i + 1}</span>${art(x.albumKey, 60)}<span class="x"><div>${esc(x.title)}</div><div class="s">${esc(x.artist)}</div></span><span class="c">${num(x.plays)}</span></li>`)}
        ${list("Top albums", p.albums, (x, i) => `<li><span class="r">${i + 1}</span>${art(x.key, 60)}<span class="x"><div>${esc(x.title)}</div><div class="s">${esc(x.artist)}</div></span><span class="c">${num(x.plays)}</span></li>`)}
      </div></section>
      <div class="row2">
        <section class="card"><h2>Latest plays</h2><div class="scroll"><table class="dt"><thead><tr><th>When</th><th>Song</th><th>Who</th><th>On</th></tr></thead><tbody>
          ${p.latest.map((x) => `<tr><td class="muted" title="${new Date(x.at * 1000).toLocaleString()}">${ago(x.at)}</td><td>${esc(x.title)} <span class="muted">· ${esc(x.artist)}</span></td><td>${esc(x.user)}</td><td class="muted">${esc(x.device)}</td></tr>`).join("") || `<tr><td colspan="4" class="muted">None.</td></tr>`}
        </tbody></table></div></section>
        <section class="card"><h2>Who's listening</h2><table class="dt"><thead><tr><th>Who</th><th class="num">Plays</th><th class="num">Time</th></tr></thead><tbody>
          ${p.people.map((x) => `<tr><td>${esc(x.name)}${x.stormamp ? "" : ` <span class="muted">(Plex only)</span>`}<div class="muted" style="font-size:12px">${esc(x.top.join(", "))}</div></td><td class="num">${num(x.plays)}</td><td class="num">${x.minutes >= 60 ? `${Math.floor(x.minutes / 60)} h ${x.minutes % 60} min` : `${x.minutes} min`}</td></tr>`).join("") || `<tr><td colspan="3" class="muted">No one.</td></tr>`}
        </tbody></table></section>
      </div>`;
  }
  function recent() {
    const l = D.library;
    if (!l) return "";
    return `<section class="card"><h2>Recently added</h2><div class="albums">${l.recentAlbums.map((a) => `<div title="${esc(a.title)} — ${esc(a.artist)}">${art(a.key, 240)}<b>${esc(a.title)}</b><span>${esc(a.artist)} · ${ago(a.added)}</span></div>`).join("")}</div></section>`;
  }
  function people() {
    return `<section class="card"><h2>People <span class="n">${D.people.length}</span></h2><div class="scroll"><table class="dt"><thead><tr><th>Who</th><th>Players</th><th class="num">Plays${D.plays ? ` (${PERIODS.find(([d]) => d === days)?.[1].toLowerCase() || ""})` : ""}</th><th>Last played</th><th>Signed in</th></tr></thead><tbody>
      ${D.people.map((x) => `<tr><td>${esc(x.name)}${x.owner ? ` <span class="muted">(owner)</span>` : ""}${x.grants.length ? `<div class="muted" style="font-size:12px">May: ${esc(x.grants.join(", "))}</div>` : ""}</td>
        <td>${x.devices.length ? x.devices.map((d) => `<span class="dev ${d.live ? "live" : ""}" title="${d.live ? "Open now" : "Last heard " + ago(d.at)}">${esc(d.name)}${d.playing && d.track ? ` <span class="muted">▶ ${esc(d.track)}</span>` : ""}</span>`).join("") : `<span class="muted">None open</span>`}</td>
        <td class="num">${num(x.plays)}</td><td class="muted">${x.last ? ago(x.last) : "–"}</td><td class="muted">${x.owner ? "–" : x.since ? new Date(x.since * 1000).toLocaleDateString() : "–"}</td></tr>`).join("")}
    </tbody></table></div></section>`;
  }

  // ---- the plays per day: one bar a day, each person's share in its tooltip
  function chart() {
    const box = $("#chart");
    if (!box || !D.plays) return;
    // (more than about four months: a bar a week, its first day's date)
    const names = D.plays.names, weekly = D.plays.perDay.length > 120;
    const pd = D.plays.perDay, n0 = pd.length;
    const rows = !weekly ? pd : pd.reduce((w, r, i) => {            // (weeks ending today: a short one first, if any)
      if (i === 0 || (n0 - i) % 7 === 0) w.push({ day: r.day, by: {}, week: true });
      const b = w[w.length - 1].by;
      for (const [k, v] of Object.entries(r.by)) b[k] = (b[k] || 0) + v;
      return w;
    }, []);
    const W = box.clientWidth || 800, H = 190, L = 34, B = 22, T = 8;
    const tot = rows.map((r) => Object.values(r.by).reduce((a, b) => a + b, 0));
    const max = Math.max(1, ...tot);
    const step = Math.pow(10, Math.floor(Math.log10(max))), nice = Math.ceil(max / step) * step;
    const ticks = [0, nice / 2, nice].filter((v, i, a) => a.indexOf(v) === i && Number.isInteger(v));
    const n = rows.length, slot = (W - L) / n, bw = Math.max(1, Math.min(24, slot - 2));
    const y = (v) => T + (H - T - B) * (1 - v / nice);
    const every = Math.ceil(n / Math.max(2, Math.floor((W - L) / 70)));
    const label = (d) => new Date(d + "T12:00").toLocaleDateString(undefined, { day: "numeric", month: "short" });
    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Plays per ${weekly ? "week" : "day"}">`;
    for (const t of ticks) svg += `<line class="gl" x1="${L}" x2="${W}" y1="${y(t)}" y2="${y(t)}"/><text class="ax" x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${num(t)}</text>`;
    rows.forEach((r, i) => {
      const x = L + i * slot + (slot - bw) / 2, h = (H - T - B) - (y(tot[i]) - T), rr = Math.min(4, bw / 2, h);
      const top = y(tot[i]), bot = H - B;
      svg += `<rect class="hit" data-i="${i}" x="${L + i * slot}" y="${T}" width="${slot}" height="${H - T - B}"/>`;
      if (tot[i]) svg += `<path class="b" data-i="${i}" d="M${x},${bot} V${top + rr} Q${x},${top} ${x + rr},${top} H${x + bw - rr} Q${x + bw},${top} ${x + bw},${top + rr} V${bot} Z"/>`;
      if (i % every === 0) svg += `<text class="ax" x="${x + bw / 2}" y="${H - 6}" text-anchor="middle">${label(r.day)}</text>`;
    });
    svg += `</svg><div class="tip" hidden></div>`;
    // (a table of the same, for screen readers)
    svg += `<table class="sr"><caption>Plays per ${weekly ? "week" : "day"}</caption><tbody>${rows.map((r, i) => `<tr><th>${r.day}</th><td>${tot[i]}</td></tr>`).join("")}</tbody></table>`;
    box.innerHTML = svg;
    const tip = box.querySelector(".tip");
    box.querySelector("svg").addEventListener("mousemove", (ev) => {
      const h = ev.target.closest("[data-i]");
      box.querySelectorAll(".b.hov").forEach((b) => b.classList.remove("hov"));
      if (!h) { tip.hidden = true; return; }
      const i = +h.dataset.i, r = rows[i];
      box.querySelector(`.b[data-i="${i}"]`)?.classList.add("hov");
      const who = Object.entries(r.by).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${esc(names[k] || "Someone")}: ${num(v)}`).join("<br>");
      const when = new Date(r.day + "T12:00").toLocaleDateString(undefined, r.week ? { day: "numeric", month: "short", year: "numeric" } : { weekday: "short", day: "numeric", month: "short" });
      tip.innerHTML = `<b>${r.week ? "Week of " : ""}${when} · ${num(tot[i])} play${tot[i] === 1 ? "" : "s"}</b>${who}`;
      tip.hidden = false;
      const bx = box.getBoundingClientRect(), px = ev.clientX - bx.left;
      tip.style.left = `${Math.min(Math.max(0, px + 12), bx.width - tip.offsetWidth)}px`;
      tip.style.top = `${Math.max(0, ev.clientY - bx.top - tip.offsetHeight - 10)}px`;
    });
    box.querySelector("svg").addEventListener("mouseleave", () => { tip.hidden = true; box.querySelectorAll(".b.hov").forEach((b) => b.classList.remove("hov")); });
  }

  function render() {
    if (!D) return;
    const keep = window.scrollY;
    main.innerHTML = `<div id="npBox">${nowPlaying()}</div>
      <div class="row3">${server()}<div id="svcBox">${services()}</div>${library()}</div>
      ${plays()}${recent()}${people()}`;
    chart();
    window.scrollTo(0, keep);
    $("#dSub").textContent = D.server.plex ? D.server.plex.name : "StormAmp";
    $("#dAt").textContent = `Updated ${new Date(D.at * 1000).toLocaleTimeString()}`;
  }
  main.addEventListener("error", noArt, true);      // ("error" doesn't bubble: caught on its way down)
  main.addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-days]");
    if (!b) return;
    days = +b.dataset.days;
    try { localStorage.setItem("ppe.dashDays", String(days)); } catch {}
    b.parentElement.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    b.closest("h2").insertAdjacentHTML("beforeend", `<span class="muted" style="font-size:12px;text-transform:none;letter-spacing:0">Reading…</span>`);
    loadDash();
  });

  let dashT = 0, actT = 0;
  async function loadDash() {
    clearTimeout(dashT);
    if (stopped) return;
    const want = days;                             // (another period picked meanwhile: its own answer draws)
    try { const d = await get(`/api/dashboard?days=${want}`); if (stopped || want !== days) return; D = d; render(); }
    catch (e) { if (stopped) return; if (!D || e.status === 401 || e.status === 403) return gate(e); }
    dashT = setTimeout(loadDash, 60000);
  }
  async function loadAct() {
    clearTimeout(actT);
    if (stopped) return;
    try {
      const a = await get("/api/activity");
      if (stopped) return;
      A = a;
      const b = $("#npBox");
      if (b) b.innerHTML = nowPlaying();
      else if (!D && main.dataset.state !== "gate") main.innerHTML = `<div id="npBox">${nowPlaying()}</div><p class="muted">Reading Plex's history…</p>`;   // (first: while the rest comes)
    } catch {}
    actT = setTimeout(loadAct, document.hidden ? 30000 : 5000);
  }
  let svcT = 0;
  async function loadSvc() {
    clearTimeout(svcT);
    if (stopped) return;
    try { const x = await get("/api/dashboard/services"); if (stopped) return; S = x; const b = $("#svcBox"); if (b) b.innerHTML = services(); } catch {}
    if (!stopped) svcT = setTimeout(loadSvc, 60000);
  }
  const seen = () => { if (!document.hidden) loadAct(); };
  document.addEventListener("visibilitychange", seen);
  let rz = 0;
  const resized = () => { clearTimeout(rz); rz = setTimeout(chart, 150); };
  addEventListener("resize", resized);
  // (Now playing first; the services' checks once it's known to be the owner)
  get("/api/dashboard/services").then((x) => { if (stopped) return; S = x; const b = $("#svcBox"); if (b) b.innerHTML = services(); svcT = setTimeout(loadSvc, 60000); }, (e) => { if (!stopped && (e.status === 401 || e.status === 403)) gate(e); });
  loadAct();
  loadDash();
  return function stop() {
    stopped = true;
    clearTimeout(dashT); clearTimeout(actT); clearTimeout(svcT); clearTimeout(rz);
    document.removeEventListener("visibilitychange", seen);
    removeEventListener("resize", resized);
  };
  }
  window.StormDash = { mount };
  if (document.body.classList.contains("dash")) mount(document);   // (dashboard.html, its own page)
})();
