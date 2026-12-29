"use strict";
// Library › Made for You (2026-11-10, the user): each person's mixes for the day (Daily Mixes,
// On Repeat, Discover, Rediscover) and their year in review, from their plays (foryou.py, GET
// /api/foryou...). StormAmp pages only: nothing is written to Plex unless they add a mix to a
// playlist themselves. Views in the library's stack: "foryou", "fymix" (key: the mix's id),
// "fyyear" (key: the year). In December, once, "Your Year Is Ready".

const FY = { tries: 0 };
const fyMonths = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fyNum = (n) => Number(n || 0).toLocaleString();
const fyCover = (thumb, cls) => (thumb ? `<img class="art ${cls}" loading="lazy" decoding="async" alt="" src="${thumbUrl(thumb, 240)}">` : `<span class="art ${cls} fy-blank">✦</span>`);

// on the library's front page, under Following
function fyRow() {
  if (S.pickFor || S.offline || !playerBrowse()) return "";
  return `<div class="br-row fy-row" data-fy-open><span class="art round fy-star">✦</span><div class="meta"><div>Made for You</div>` +
    `<div class="muted small">Daily Mixes, On Repeat, Discover and your year in music</div></div><span class="chev">›</span></div>`;
}

// the pages (renderBrowse in app.js hands these views here)
async function fyRender(cur) {
  let d;
  const want = S.br.seq;                           // (a page asked for since: its own FY.d, not this one's)
  try {
    d = cur.view === "foryou" ? await api("/api/foryou")
      : cur.view === "fymix" ? await api(`/api/foryou/mix?id=${encodeURIComponent(cur.key)}`)
      : await api(`/api/foryou/year?y=${encodeURIComponent(cur.key)}`);
  } catch (e) {
    if (e.status !== 503) throw e;
    // (the first time: the server's still reading the play history from Plex) looked at again shortly
    const seq = S.br.seq;
    setTimeout(() => { if (S.br.seq === seq && S.br.stack[S.br.stack.length - 1] === cur) renderBrowse(); }, 4000);
    return `<p class="muted">Reading your plays from Plex… The first time takes a minute or so.</p>`;
  }
  if (S.br.seq === want) FY.d = d;
  return cur.view === "foryou" ? fyPage(d) : cur.view === "fymix" ? fyMixPage(d) : fyYearPage(d);
}

function fyPage(d) {
  const y = new Date().getFullYear();
  let h = `<div class="br-head"><span class="art round big fy-star">✦</span><div class="meta"><strong>Made for You</strong>` +
    `<div class="muted small">${d.basis === "you" ? "From what you play: new mixes every day, Discover every Monday."
      : "From what everyone here plays, until you've played a few more songs yourself."}</div></div></div>`;
  h += `<h4 class="br-sec">Your Mixes</h4>`;
  h += d.mixes.length ? `<div class="fy-grid">` + d.mixes.map((m) => `<a href="#" class="fy-card" data-fy-mix="${esc(m.id)}" data-label="${esc(m.title)}">` +
    `<span class="fy-cover">${fyCover(m.thumb, "fy-card-art")}<span class="fy-tag">${esc(m.title)}</span></span><b>${esc(m.title)}</b><span class="muted small">${esc(m.subtitle)}</span></a>`).join("") + `</div>`
    : `<p class="muted small">No mixes yet: play some music and they'll be here.</p>`;
  if (d.years.length) {
    h += `<h4 class="br-sec">Your Year in Music</h4>`;
    h += d.years.map((yr) => `<div class="br-row" data-fy-year="${yr}"><span class="art fy-yr">${yr}</span><div class="meta">` +
      `<div>${yr === y ? `Your ${yr} So Far` : `Your ${yr}`}</div><div class="muted small">${yr === y ? "Your top artists and songs, up to today" : "Your top artists and songs that year"}</div></div>` +
      `<span class="chev">›</span></div>`).join("");
  }
  return h;
}

// a mix: as an album's page (the same rows, so playing from a row, ⋮ and double-click work as there)
function fyMixPage(d) {
  const m = d.mix, ts = d.tracks;
  return `<div class="br-head al-head">${fyCover(m.thumb, "big")}<div class="meta"><div class="title-row"><strong>${esc(m.title)}</strong></div>` +
    `<div class="muted small">${esc(m.subtitle)} · ${plural(ts.length, "song")} · ${fmtLong(ts.reduce((a, t) => a + (t.duration || 0), 0))}</div>` +
    `<div class="pv-links small"><button class="link-btn" data-fy-addpl>${ICON.plAdd}${addPlLabel()}</button></div></div>` +
    `<div class="row pv-actions"><button class="primary" data-fy-play>▶ Play</button><button data-fy-shuffle>Shuffle</button>` +
    `<button class="ghost" data-fy-queue title="Play next, or add to the end of the queue"><span class="hide-m">Add to Queue…</span><span class="show-m">Queue…</span></button></div></div>` +
    fyTrackList(ts) +
    `<div class="foot muted al-foot"><span class="hide-m">Double-click a song to play from there · ⋮ for play next, queue and more</span><span class="show-m">Tap a song to play from there</span></div>`;
}
function fyTrackList(ts, plays) {
  // (Only Songs With Videos, app.js: each keeps its place's number)
  const only = mvBr();
  if (only && !ts.some(mvHas)) return mvNone;
  return `<ul class="results al-list">` + ts.map((t, i) => only && !mvHas(t) ? "" : `<li class="al-trk" data-play-row="${esc(t.ratingKey)}"><span class="br-n"><span class="pos">${i + 1}</span>${playBtn(t.ratingKey)}</span>` +
    `<div class="meta"><div>${mvTag(t)}${esc(t.title)}</div><div class="muted small">${esc(t.artist)}${t.album ? " · " + esc(t.album) : ""}</div></div>` +
    `<span class="muted small">${plays ? plural(t.yearPlays, "play") : fmtDur(t.duration)}</span>${moreBtn(t.ratingKey)}</li>`).join("") + `</ul>`;
}

// ---- the year in review
function fyYearPage(d) {
  const all = d.years || [], when = d.soFar ? `${d.year} So Far` : `${d.year}`;
  const picker = all.length > 1 ? `<div class="fy-years">${all.map((y) => `<button class="${y === d.year ? "primary" : "ghost"}" data-fy-year="${y}">${y}</button>`).join("")}</div>` : "";
  if (!d.plays) return picker + `<div class="br-head"><span class="art big fy-yr">${d.year}</span><div class="meta"><strong>Your ${esc(when)}</strong>` +
    `<div class="muted small">No plays of yours that year.</div></div></div>`;
  const hours = d.minutes / 60;
  const top = d.topArtists[0];
  let h = picker + `<div class="br-head al-head">${top?.thumb ? fyCover(top.thumb, "round big") : `<span class="art big fy-yr">${d.year}</span>`}` +
    `<div class="meta"><strong>Your ${esc(when)}</strong><div class="muted small">${fyNum(d.plays)} plays · ${fyNum(d.songs)} songs · ${fyNum(d.artists)} artists</div></div>` +
    `<div class="row pv-actions"><button class="primary" data-fy-playtop>▶ Play Top Songs</button>` +
    `<button class="ghost" data-fy-addtop>${addPlLabel()}</button></div></div>`;
  h += `<div class="row fy-share"><button class="ghost" data-fy-card>Share as a Picture</button><button class="ghost" data-fy-video>Share as a Video</button></div>`;
  // the numbers
  h += `<div class="fy-stats">` + [
    [fyNum(d.minutes), "minutes listened", hours >= 48 ? `about ${fyNum(Math.round(hours / 24))} days` : `about ${fyNum(Math.round(hours))} hours`],
    [fyNum(d.songs), "different songs", ""],
    [fyNum(d.artists), "artists", d.newArtists ? `${fyNum(d.newArtists)} new to you` : ""],
    d.busiest && [fyNum(d.busiest.plays), "plays on your busiest day", new Date(d.busiest.date + "T12:00").toLocaleDateString(undefined, { day: "numeric", month: "long" })],
  ].filter(Boolean).map(([n, what, more]) => `<div class="fy-stat"><b>${n}</b><span>${what}</span>${more ? `<small class="muted">${esc(more)}</small>` : ""}</div>`).join("") + `</div>`;
  // by month: one bar each (the months still to come this year: an empty track)
  const max = Math.max(1, ...d.months), now = new Date(), peak = d.months.indexOf(Math.max(...d.months));
  h += `<h4 class="br-sec">Month by Month</h4><div class="fy-months" role="img" aria-label="Plays each month: ${d.months.map((n, i) => `${fyMonths[i]} ${n}`).join(", ")}">` +
    d.months.map((n, i) => {
      const later = d.soFar && i > now.getMonth();
      return `<div class="fy-mo${later ? " later" : ""}" title="${fyMonths[i]}: ${later ? "still to come" : plural(n, "play")}">` +
        `<span class="fy-val">${i === peak && n ? fyNum(n) : ""}</span><span class="fy-track"><span class="fy-bar" style="height:${later ? 0 : Math.max(n ? 3 : 0, (n / max) * 100)}%"></span></span>` +
        `<span class="fy-lab">${fyMonths[i][0]}</span></div>`;
    }).join("") + `</div>`;
  // top artists
  h += `<h4 class="br-sec">Top Artists</h4><div class="fy-artists">` + d.topArtists.map((a, i) => {
    const go = a.key && !String(a.key).startsWith("~") ? ` data-artist="${esc(a.key)}" data-label="${esc(a.title)}"` : "";
    return `<a href="#" class="fy-artist"${go}>${fyCover(a.thumb, "round")}<b>${i + 1}. ${esc(a.title)}</b>` +
      `<span class="muted small">${fyNum(a.plays)} plays · ${fyNum(Math.round(a.minutes / 60))} hours</span></a>`;
  }).join("") + `</div>`;
  if (d.topAlbum) {
    h += `<h4 class="br-sec">Top Album</h4><div class="br-row" data-album="${esc(d.topAlbum.key)}" data-label="${esc(d.topAlbum.title)}">${art(d.topAlbum.thumb)}` +
      `<div class="meta"><div>${esc(d.topAlbum.title)}</div><div class="muted small">${esc(d.topAlbum.artist)} · ${fyNum(d.topAlbum.plays)} plays</div></div><span class="chev">›</span></div>`;
  }
  if (d.first) {
    h += `<h4 class="br-sec">Your First Song of ${d.year}</h4><ul class="results al-list"><li class="al-trk" data-fy-first data-play-row="${esc(d.first.ratingKey)}">` +
      `<span class="br-n"><span class="pos">1</span>${playBtn(d.first.ratingKey)}</span><div class="meta"><div>${esc(d.first.title)}</div>` +
      `<div class="muted small">${esc(d.first.artist)} · ${new Date(d.first.at * 1000).toLocaleString(undefined, { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })}</div></div>${moreBtn(d.first.ratingKey)}</li></ul>`;
  }
  h += `<h4 class="br-sec">Top Songs <span class="muted small">${d.topSongs.length}</span></h4>` + fyTrackList(d.topSongs, true);
  return h;
}

// ---- the year as a picture to share (2026-12-03, the user: "a shareable picture like Spotify"). Drawn here
// on the device from the page's own numbers: nothing is sent anywhere until the person shares it themselves.
// Two shapes: Story (1080×1920, for stories and status) and Square (1080×1080, for posts and chats).
const FY_FONT = `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
const fyLoad = (src) => new Promise((res) => {
  if (!src) return res(null);
  const i = new Image();
  i.onload = () => res(i); i.onerror = () => res(null);
  i.src = src;                                     // (same origin: the canvas stays shareable)
});
const fyImg = (thumb) => fyLoad(thumb && thumbUrl(thumb, 480));
const FY_LOGO = "icons/splash-logo.png";           // (StormAmp's logo: the white cloud, the orange bolt and STORMAMP)

async function fyDrawCard(d, shape) {
  const W = 1080, H = shape === "square" ? 1080 : 1920, sq = shape === "square";
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  const font = (px, w = 800) => { g.font = `${w} ${px}px ${FY_FONT}`; };
  const fit = (s, max) => {                       // (cut with … to fit the width)
    s = String(s || "");
    if (g.measureText(s).width <= max) return s;
    while (s.length > 1 && g.measureText(s + "…").width > max) s = s.slice(0, -1);
    return s.trimEnd() + "…";
  };
  // the background: deep night to storm violet to ember, with two soft glows
  const bg = g.createLinearGradient(0, 0, W * 0.6, H);
  bg.addColorStop(0, "#120a24"); bg.addColorStop(0.55, "#3a1050"); bg.addColorStop(1, "#b8402e");
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const glow = (x, y, r, col) => {
    const rg = g.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, col); rg.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = rg; g.fillRect(0, 0, W, H);
  };
  glow(W * 0.85, H * 0.12, W * 0.7, "rgba(255,120,200,0.30)");
  glow(W * 0.1, H * 0.9, W * 0.8, "rgba(255,170,60,0.28)");
  const M = 80;                                    // (the margin)
  g.textBaseline = "alphabetic"; g.fillStyle = "#fff";
  // the heading
  // StormAmp's logo (story: at the top right; square: centred along the bottom, the user 2026-12-03)
  const logo = await fyLoad(FY_LOGO);
  if (logo) {
    const lh = sq ? 140 : 190, lw = (logo.width / logo.height) * lh;
    g.drawImage(logo, sq ? (W - lw) / 2 : W - M - lw + 10, sq ? H - lh - 26 : 56, lw, lh);
  }
  font(sq ? 92 : 120, 900);
  g.fillText(`My ${d.year}`, M, sq ? 200 : 260);
  font(sq ? 44 : 56, 700); g.globalAlpha = 0.85;
  g.fillText(d.soFar ? "in music, so far" : "in music", M, sq ? 258 : 336); g.globalAlpha = 1;
  // the top artist's picture (story: big, in the middle; square: at the top right)
  const top = d.topArtists[0], pic = await fyImg(top?.thumb);
  const circle = (img, cx, cy, r, label) => {
    g.save(); g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.closePath();
    g.fillStyle = "rgba(255,255,255,0.12)"; g.fill(); g.clip();
    if (img) {
      const s = Math.max((r * 2) / img.width, (r * 2) / img.height);
      g.drawImage(img, cx - (img.width * s) / 2, cy - (img.height * s) / 2, img.width * s, img.height * s);
    } else {
      font(r, 900); g.fillStyle = "rgba(255,255,255,0.8)"; g.textAlign = "center";
      g.fillText((label || "?").trim()[0]?.toUpperCase() || "?", cx, cy + r * 0.35); g.textAlign = "left";
    }
    g.restore();
    g.beginPath(); g.arc(cx, cy, r + 6, 0, Math.PI * 2); g.lineWidth = 8; g.strokeStyle = "rgba(255,255,255,0.9)"; g.stroke();
  };
  let y;
  if (top) {
    if (sq) circle(pic, W - M - 110, 175, 110, top.title);
    else {
      circle(pic, W / 2, 590, 210, top.title);
      g.textAlign = "center"; font(36, 700); g.globalAlpha = 0.8; g.fillText("MY TOP ARTIST", W / 2, 875); g.globalAlpha = 1;
      font(64, 900); g.fillText(fit(top.title, W - 2 * M), W / 2, 950); g.textAlign = "left";
    }
  }
  // the numbers: minutes big, then plays · songs · artists
  y = sq ? 400 : 1095;
  font(sq ? 110 : 130, 900); g.fillText(fyNum(d.minutes), M, y);
  const mw = g.measureText(fyNum(d.minutes)).width;
  font(40, 700); g.globalAlpha = 0.85; g.fillText("minutes listened", M + mw + 24, y - 6); g.globalAlpha = 1;
  font(36, 600); g.globalAlpha = 0.85;
  g.fillText(`${fyNum(d.plays)} plays  ·  ${fyNum(d.songs)} songs  ·  ${fyNum(d.artists)} artists`, M, y + 62); g.globalAlpha = 1;
  // the two lists side by side
  y += sq ? 160 : 175;
  const colW = (W - 2 * M - 60) / 2, rowH = sq ? 64 : 86;
  const list = (x, title, items) => {
    font(34, 800); g.globalAlpha = 0.75; g.fillText(title, x, y); g.globalAlpha = 1;
    items.slice(0, 5).forEach(([a, b], i) => {
      const ry = y + 66 + i * rowH;
      font(sq ? 38 : 44, 900); g.fillText(`${i + 1}`, x, ry);
      font(sq ? 34 : 38, 800); g.fillText(fit(a, colW - 56), x + 50, ry);
      if (b && !sq) { font(28, 500); g.globalAlpha = 0.75; g.fillText(fit(b, colW - 56), x + 50, ry + 36); g.globalAlpha = 1; }
    });
  };
  list(M, "TOP ARTISTS", d.topArtists.map((a) => [a.title, `${fyNum(a.plays)} plays`]));
  list(M + colW + 60, "TOP SONGS", d.topSongs.map((t) => [t.title, t.artist]));
  // month by month: a row of small bars (story only), then the footer
  if (!sq && d.months?.some(Boolean)) {
    const by = 1830, bh = 90, gap = 14, bw = (W - 2 * M - gap * 11) / 12, max = Math.max(1, ...d.months), now = new Date();
    d.months.forEach((n, i) => {
      const later = d.soFar && i > now.getMonth(), hh = later ? 0 : Math.max(n ? 6 : 0, (n / max) * bh);
      g.fillStyle = "rgba(255,255,255,0.16)"; g.fillRect(M + i * (bw + gap), by - bh, bw, bh);
      g.fillStyle = "rgba(255,255,255,0.9)"; g.fillRect(M + i * (bw + gap), by - hh, bw, hh);
    });
    g.fillStyle = "#fff"; font(24, 700); g.globalAlpha = 0.7; g.textAlign = "center";
    fyMonths.forEach((m, i) => g.fillText(m[0], M + i * (bw + gap) + bw / 2, by + 34));
    g.textAlign = "left"; g.globalAlpha = 1;
  }
  return c;
}

async function fyShareCard(d) {
  if (!d?.plays) return;
  const name = `StormAmp ${d.year}${d.soFar ? " So Far" : ""}`, file = `stormamp-${d.year}.png`;
  const A = window.StormAmpApp, inApp = !!A, appShares = !!A?.sharePicture;
  const blobOf = (c) => new Promise((res) => c.toBlob(res, "image/png"));
  // both shapes drawn once, when this opens (the user 2026-12-03: not again at each switch)
  const made = {};
  let canvas = null, blob = null, url = "";
  const shareable = (b) => { try { return !!navigator.canShare?.({ files: [new File([b], file, { type: "image/png" })] }); } catch { return false; } };
  // (each button type="button": the dialog is a form, where any other button closes it)
  await dialog(`Share Your ${d.year}`, `<div class="row fy-shape"><button type="button" class="primary" data-shape="story">Story</button>` +
    `<button type="button" class="ghost" data-shape="square">Square</button></div>` +
    `<div class="fy-card-wrap"><img id="fyCardImg" alt="Your ${d.year} in music, as a picture"><p id="fyCardMsg" class="muted small">Drawing it…</p></div>` +
    `<div class="row fy-card-btns"><button type="button" id="fyCardShare" class="primary" hidden>Share…</button><button type="button" id="fyCardSave" class="ghost" hidden>Save Picture</button></div>` +
    (inApp && !appShares ? `<p class="muted small">Update the StormAmp app to share or save it from here.</p>` : ""),
  { ok: "", cancel: "Close", onOpen: (b) => {
    const img = b.querySelector("#fyCardImg"), msg = b.querySelector("#fyCardMsg");
    const share = b.querySelector("#fyCardShare"), save = b.querySelector("#fyCardSave");
    const make = (shape) => (made[shape] ||= fyDrawCard(d, shape).then(async (c) => {
      const bl = await blobOf(c);
      return { canvas: c, blob: bl, url: URL.createObjectURL(bl) };
    }));
    let want = "";
    const draw = async (shape) => {
      want = shape;
      b.querySelectorAll("[data-shape]").forEach((x) => { x.className = x.dataset.shape === shape ? "primary" : "ghost"; });
      let m;
      try { m = await make(shape); } catch { if (want === shape) { msg.hidden = false; msg.textContent = "Couldn't draw it."; } return; }
      if (want !== shape) return;                   // (switched again meanwhile)
      ({ canvas, blob, url } = m);
      img.src = url; msg.hidden = true;
      share.hidden = !(appShares || shareable(blob));
      save.hidden = inApp ? !appShares : false; save.textContent = "Save Picture";
    };
    b.querySelectorAll("[data-shape]").forEach((x) => { x.onclick = () => draw(x.dataset.shape); });
    const b64 = () => canvas.toDataURL("image/png").split(",")[1];
    share.onclick = () => {
      // (the picture alone: no title, text or link with it, the user 2026-12-03)
      if (appShares) return A.sharePicture(b64(), file, name);
      navigator.share({ files: [new File([blob], file, { type: "image/png" })] }).catch(() => {});
    };
    save.onclick = () => {
      if (appShares) { save.textContent = A.savePicture(b64(), file) ? "Saved to Pictures ✓" : "Couldn't Save: Use Share…"; return; }
      const a = document.createElement("a");
      a.href = url; a.download = file; document.body.append(a); a.click(); a.remove();
    };
    share.hidden = save.hidden = true;
    draw("story").then(() => make("square")).catch(() => {});
  } });
  for (const p of Object.values(made)) p.then((m) => URL.revokeObjectURL(m.url)).catch(() => {});
}

// ---- the year as a video (2026-12-07, the user: "a Spotify Wrapped equivalent, with video", made on the server).
// The server draws it with ffmpeg (yearvideo.py), about a minute and a half, story-shaped, with a piece of their top
// song: an MP4, which every phone and app takes. Asked for here, then looked at every 2 s until it's made.
async function fyShareVideo(d) {
  if (!d?.plays) return;
  const name = `StormAmp ${d.year}${d.soFar ? " So Far" : ""}`, file = `stormamp-${d.year}.mp4`;
  const A = window.StormAmpApp, inApp = !!A, appShares = !!A?.shareVideo;
  let open = true, url = "", blob = null, vidEl = null;
  const shareable = (b) => { try { return !!navigator.canShare?.({ files: [new File([b], file, { type: "video/mp4" })] }); } catch { return false; } };
  await dialog(`Your ${d.year} as a Video`, `<div class="fy-card-wrap"><video id="fyVid" controls playsinline preload="metadata" hidden></video>` +
    `<p id="fyVidMsg" class="muted small">Asking the server for it…</p><p id="fyVidInfo" class="muted small" hidden></p></div>` +
    `<div class="row fy-card-btns"><button type="button" id="fyVidShare" class="primary" hidden>Share…</button><button type="button" id="fyVidSave" class="ghost" hidden>Save Video</button>` +
    `<button type="button" id="fyVidAgain" class="ghost" hidden>Make a New One</button></div>` +
    (inApp && !appShares ? `<p class="muted small">Update the StormAmp app to share or save it from here.</p>` : ""),
  { ok: "", cancel: "Close", onOpen: (b) => {
    const vid = vidEl = b.querySelector("#fyVid"), msg = b.querySelector("#fyVidMsg");
    const share = b.querySelector("#fyVidShare"), save = b.querySelector("#fyVidSave");
    const info = b.querySelector("#fyVidInfo"), again = b.querySelector("#fyVidAgain");
    // (the one made is kept and shown until they ask for a new one: Make a New One, said to when it's out of date)
    const show = async (r) => {
      const u = r.url;
      url = u;
      vid.src = u; vid.hidden = false; msg.hidden = true; again.hidden = false;
      const when = r.madeAt ? new Date(r.madeAt * 1000).toLocaleString(undefined, { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }) : "";
      info.textContent = (r.error ? `${r.error}. ` : "") + (when ? `Made ${when}.` : "") +
        (r.stale ? ` Your numbers have changed since: Make a New One brings it up to date.` : "");
      info.hidden = !info.textContent;
      if (appShares) { share.hidden = save.hidden = false; return; }
      save.hidden = inApp;                                // (a WebView has no downloads of its own)
      if (inApp || !navigator.canShare) return;
      try { blob = await (await fetch(u)).blob(); } catch { return; }
      share.hidden = !open || !shareable(blob);
    };
    let asked = 0;
    const look = async (first, anew) => {
      if (!open || !vid.isConnected) return;               // (closed, or another box opened in its place)
      if (first && ++asked > 3) { msg.textContent = "The server didn't start making it: try again later."; return; }
      let r;
      try { r = first ? await api("/api/foryou/video", anew ? { y: d.year, again: true } : { y: d.year }) : await api(`/api/foryou/video?y=${d.year}`); }
      catch (e) { msg.textContent = e.message || "Couldn't reach the server."; return; }
      if (r.state === "ready") { fyWatch(d.year, false); return show(r); }
      if (r.state === "failed") { fyWatch(d.year, false); msg.textContent = r.error || "Couldn't make the video."; return; }
      if (r.state === "none") return look(true);           // (forgotten meanwhile: a server restart)
      fyWatch(d.year, true);
      vid.hidden = info.hidden = again.hidden = share.hidden = save.hidden = true; msg.hidden = false;
      msg.textContent = `Making your video on the server (a minute or two)… ${r.step || ""}
You can close this: you'll be told when it's ready.`;
      setTimeout(() => look(false), 2000);
    };
    share.onclick = () => {
      if (appShares) return A.shareVideo(url, file, name);
      if (blob) navigator.share({ files: [new File([blob], file, { type: "video/mp4" })] }).catch(() => {});
    };
    save.onclick = () => {
      if (appShares) { A.saveVideo(url, file); save.textContent = "Saving to Movies…"; return; }
      const a = document.createElement("a");
      a.href = url; a.download = file; document.body.append(a); a.click(); a.remove();
    };
    again.onclick = () => {
      vid.pause(); vid.removeAttribute("src"); vid.load(); blob = null;
      vid.hidden = info.hidden = again.hidden = share.hidden = save.hidden = true;
      msg.hidden = false; msg.textContent = "Asking the server for a new one…";
      look(true, true);
    };
    look(true);
  } });
  open = false;
  // (closed any way - Close, Esc, Back: the video stops with it. Left in the closed box, it played on with nothing to
  // stop it: audit 2026-12-11. Another box opened over it is app.js dialog's: it pauses what the old body plays)
  if (vidEl) { try { vidEl.pause(); vidEl.removeAttribute("src"); vidEl.load(); } catch { /* (gone already) */ } }
  fyWatchLoop();                                    // (still being made: watched from here, and told when it's ready)
}

// Videos being made that this device asked for, watched after their box is closed (and after a reload: kept in
// localStorage), so the person is told when one's ready. Phones and the Windows app are told by the server too
// (its "yearvideo" jobs: push.py), even with StormAmp closed.
const FY_WATCH = "stormamp.yvWatch";
const fyWatched = () => { try { return JSON.parse(localStorage.getItem(FY_WATCH) || "[]").filter(Number.isInteger); } catch { return []; } };
function fyWatch(y, on) {
  const ys = fyWatched().filter((x) => x !== y);
  try { localStorage.setItem(FY_WATCH, JSON.stringify(on ? [...ys, y] : ys)); } catch { /* (private browsing: not kept) */ }
}
let fyWatching = false;
// (a box open at a look: looked at again 5 s later, not given up - it stopped for good: audit 2026-12-11)
async function fyWatchLoop() {
  if (fyWatching || !fyWatched().length) return;
  fyWatching = true;
  try {
    while (fyWatched().length) {
      await new Promise((res) => setTimeout(res, 5000));
      if (document.hidden || $("#dlg")?.open) continue;       // (told when they're back, or by the box itself; then again)
      for (const y of fyWatched()) {
        let r;
        try { r = await api(`/api/foryou/video?y=${y}`); } catch (e) { if (e.status === 404 || e.status === 400) fyWatch(y, false); continue; }
        if (r.state === "waiting" || r.state === "making") continue;
        fyWatch(y, false);
        if (r.state === "ready") {
          toast(`Your ${y} video is ready`, 20000, ["Show", async () => {
            try { await fyShareVideo(await api(`/api/foryou/year?y=${y}`)); } catch (e) { toast(e.message, 6000); }
          }]);
        } else toast(r.state === "failed" ? (r.error || `Couldn't make your ${y} video`) : `Your ${y} video stopped being made: try again`, 10000);
      }
    }
  } finally { fyWatching = false; }
}
setTimeout(fyWatchLoop, 3000);                     // (one asked for before a reload)

// the songs on the page shown now, for its buttons and rows
function fyList() {
  const cur = S.br.stack[S.br.stack.length - 1], d = FY.d;
  if (!d) return [];
  if (cur.view === "fymix") return d.tracks || [];
  if (cur.view === "fyyear") return [...(d.topSongs || []), ...(d.first ? [d.first] : [])];
  return [];
}
const fyName = () => { const d = FY.d; return d?.mix ? d.mix.title : d?.year ? `Your ${d.year} Top Songs` : "Made for You"; };

// clicks on these pages (before app.js's own for the library, which knows nothing of them)
$("#brBody").addEventListener("click", (ev) => {
  const cur = S.br.stack[S.br.stack.length - 1];
  const t = ev.target;
  if (t.closest("[data-fy-open]")) { ev.preventDefault(); ev.stopPropagation(); return brGo({ view: "foryou", label: "Made for You" }); }
  const mx = t.closest("[data-fy-mix]");
  if (mx) { ev.preventDefault(); ev.stopPropagation(); return brGo({ view: "fymix", key: mx.dataset.fyMix, label: mx.dataset.label }); }
  const yr = t.closest("[data-fy-year]");
  if (yr) {
    ev.preventDefault(); ev.stopPropagation();
    const level = { view: "fyyear", key: +yr.dataset.fyYear, label: `${yr.dataset.fyYear}` };
    if (cur.view === "fyyear") { S.br.stack[S.br.stack.length - 1] = level; return renderBrowse(0); }   // (another year: in its place)
    return brGo(level);
  }
  if (cur.view !== "fymix" && cur.view !== "fyyear") return;
  if (t.closest("[data-fy-card]")) { ev.preventDefault(); ev.stopPropagation(); return fyShareCard(FY.d); }
  if (t.closest("[data-fy-video]")) { ev.preventDefault(); ev.stopPropagation(); return fyShareVideo(FY.d); }
  const list = fyList();
  const top = mvCut((cur.view === "fyyear" ? FY.d.topSongs : list) || []);   // (Only Songs With Videos: what's shown)
  const stop = () => { ev.preventDefault(); ev.stopPropagation(); };
  if (t.closest("[data-fy-play], [data-fy-shuffle], [data-fy-playtop]")) {
    stop();
    const sh = !!t.closest("[data-fy-shuffle]");
    if (!top.length) return toast("None of these songs has a music video");
    setShuffle(sh);
    playQueue(top, sh ? Math.floor(Math.random() * top.length) : 0, fyName());
    return void (mvBr() && mvOnlyPlayed());
  }
  const q = t.closest("[data-fy-queue]");
  if (!top.length && (q || t.closest("[data-fy-addpl], [data-fy-addtop]"))) { stop(); return toast("None of these songs has a music video"); }
  if (q) { stop(); return queueMenu(q, top, []); }
  if (t.closest("[data-fy-addpl], [data-fy-addtop]")) { stop(); return addToPlaylist(top); }
  // a song's row: play from it (in its list), or its ⋮
  const pb = t.closest(".play") || (isTouch() && !t.closest("button, a") && t.closest(".al-trk")?.querySelector(".play"));
  if (pb) {
    stop();
    if (pb.closest("[data-fy-first]")) return playQueue([FY.d.first], 0, fyName(), { song: true });
    const i = top.findIndex((x) => String(x.ratingKey) === pb.dataset.play);
    playQueue(top, Math.max(0, i), fyName(), { song: true });
    return void (mvBr() && mvOnlyPlayed());
  }
  const mb = t.closest(".more");
  if (mb) { stop(); return trackMenu(mb, list.find((x) => String(x.ratingKey) === mb.dataset.more)); }
}, true);

// December: once a year per person, "Your Year Is Ready". The server says whether (app.py fy_year_notice, 29 Dec
// 2026): December by its own date, never again for that person once shown on any device or sign-in.
setTimeout(async () => {
  if (S.offline || S.app !== "play") return;
  try { localStorage.removeItem("ppe.fyYearTold"); } catch {}      // (kept on each device until 29 Dec 2026)
  let d;
  try { d = await api("/api/foryou/yeartold", {}); } catch { return; }
  if (!d.show) return;
  const y = d.year;
  const ok = await dialog("Your Year Is Ready", `<p>Your ${y} in music: ${fyNum(d.plays)} plays, ${fyNum(d.minutes)} minutes` +
    `${d.topArtist ? `, and ${esc(d.topArtist)} most of all` : ""}. Your top songs and artists, month by month, are in Library › Made for You.</p>`,
    { ok: "Take a Look", cancel: "Later" });
  if (!ok) return;
  showInLibrary({ view: "fyyear", key: y, label: `${y}` });
}, 8000);


// Settings › People › Year Videos For Everyone (the owner's; 2026-12-07): the 1 December run (app.py yv_auto_*),
// on or off, how this year's went, and Make Everyone's Now.
async function fyAutoDialog() {
  let st;
  try { st = await api("/api/foryou/auto"); } catch (e) { return toast(e.message, 8000); }
  const when = (t) => new Date(t * 1000).toLocaleString(undefined, { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
  const said = (s) => !s.year ? "None made yet."
    : s.running ? `Making ${s.year}'s: ${fyNum(s.made)} of ${fyNum(s.people)} done${s.failed ? `, ${fyNum(s.failed)} couldn't be made` : ""}…`
    : `${s.year}: ${fyNum(s.made)} made of ${fyNum(s.people)}${s.failed ? `, ${fyNum(s.failed)} couldn't be made` : ""}` +
      (s.endedAt ? `, finished ${when(s.endedAt)}` : "") + (s.tellAt ? `. Told on ${when(s.tellAt)}.` : ". Each told as it was ready.");
  let timer = 0;
  await dialog("Year Videos For Everyone", `<div class="fy-auto">
    <p class="small muted">On 1 December, StormAmp makes everyone's year so far as a video, one at a time from midnight: each person
      with at least ${fyNum(st.min)} plays this year, whether or not they use StormAmp yet (theirs waits for them in Made for You).
      At ${st.tellHour} am they're told it's ready, on phones and the Windows and Linux apps with Year videos switched on. If the server's off
      on the 1st, it does it when it's back, up to the 3rd.</p>
    <label class="set-row"><span class="set-text"><b>Make Them On 1 December</b></span><input type="checkbox" class="switch" id="yvaOn" ${st.on ? "checked" : ""}></label>
    <p class="small" id="yvaSaid" aria-live="polite">${esc(said(st))}</p>
    <div class="row"><button type="button" id="yvaNow">Make Everyone's Now</button></div></div>`, {
    ok: "", cancel: "Close",
    onOpen: (b) => {
      const out = b.querySelector("#yvaSaid"), now = b.querySelector("#yvaNow");
      const show = (s) => { st = s; out.textContent = said(s); now.disabled = s.running; };
      const poll = async () => {
        clearTimeout(timer);
        if (!b.isConnected) return;
        try { show(await api("/api/foryou/auto")); } catch {}
        if (st.running) timer = setTimeout(poll, 3000);
      };
      show(st);
      if (st.running) timer = setTimeout(poll, 3000);
      b.querySelector("#yvaOn").onchange = async (ev) => {
        try { show(await api("/api/foryou/auto", { on: ev.target.checked })); toast(ev.target.checked ? "Year videos will be made on 1 December" : "Year videos won't be made on 1 December"); }
        catch (e) { ev.target.checked = !ev.target.checked; toast(e.message, 8000); }
      };
      let sure = false;
      now.onclick = async () => {
        if (!sure) {
          sure = true; now.textContent = "Yes, Make Them Now";
          out.textContent = `Make everyone's ${new Date().getFullYear()} video now? About a minute each, one at a time; each person is told as theirs is ready.`;
          return;
        }
        sure = false; now.textContent = "Make Everyone's Now";
        try { show(await api("/api/foryou/auto", { now: true })); poll(); } catch (e) { show(st); toast(e.message, 8000); }
      };
    },
  });
  clearTimeout(timer);
}
