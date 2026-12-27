"use strict";
// Duplicate songs (Settings › Library › Duplicate songs, the owner's): songs in the Plex
// library more than once, found by the server (dupes.py) from the library as read. Read-only:
// it lists them to look at, play and compare; any tidying is done in Plex.
const DUP = { d: null, kind: "same-album", q: "", shown: 0 };
const DUP_PAGE = 150;                               // groups drawn at a time (thousands in a big library)
// (a song is under each that's true of its copies: dupes.py kinds)
const DUP_KINDS = [["same-album", "Same Album", "On one album more than once: almost always a real duplicate"],
  ["same-folder", "Same Folder", "Two files in one folder: a copy (\"Song (1).flac\"), or the same song in two formats side by side"],
  ["formats", "Formats", "In different formats (FLAC, M4A, MP3...), in the same place or not"],
  ["albums", "Other Albums", "On different albums or singles: often a single and its album, or a compilation. Some will be meant"],
  ["same-file", "Same File", "The same file in Plex twice: a rescan of the library usually sorts it"]];
const DUP_TAG = { "same-album": "same album", "same-folder": "same folder", formats: "formats", albums: "other albums", "same-file": "same file" };

async function dupesDialog() {
  let d;
  toast("Looking for duplicate songs…");
  try { d = await api("/api/library/duplicates"); } catch (e) { return toast(e.message, 8000); }
  DUP.d = d; DUP.q = ""; DUP.shown = DUP_PAGE;
  if (!d.counts[DUP.kind]) DUP.kind = DUP_KINDS.find(([k]) => d.counts[k])?.[0] || "same-album";
  await dialog("Duplicate Songs", `<div class="dup-page">
    <p class="small muted">${dupN(d.groups.length, "song")} in the library more than once (${dupN(d.extra, "extra copy", "extra copies")}),
      of ${d.tracks.toLocaleString()} tracks as last read from Plex. The same artist, title and version, and lengths within 3 seconds.
      A song is under each tab that fits it (a FLAC and an M4A of it in one album's folder: Same Album, Same Folder and Formats).
      Nothing here changes the library: tidy up in Plex.</p>
    <div class="dup-tools"><div class="seg" id="dupKinds" role="group" aria-label="Show"></div>
      <input id="dupFind" type="search" placeholder="Artist, title or album" autocomplete="off" spellcheck="false"></div>
    <p class="small muted" id="dupWhat"></p>
    <div id="dupList" class="dup-list"></div></div>`, {
    ok: "", cancel: "Close",
    onOpen: (b) => {
      dupRender(b);
      b.querySelector("#dupKinds").onclick = (ev) => {
        const k = ev.target.closest("button[data-k]"); if (!k) return;
        DUP.kind = k.dataset.k; DUP.shown = DUP_PAGE; dupRender(b);
      };
      let t;
      b.querySelector("#dupFind").oninput = (ev) => {
        clearTimeout(t);
        t = setTimeout(() => { DUP.q = ev.target.value.trim(); DUP.shown = DUP_PAGE; dupRender(b); }, 200);
      };
      b.querySelector("#dupList").onclick = (ev) => dupClick(ev);
    },
  });
}

const dupN = (n, one, many = one + "s") => `${n.toLocaleString()} ${n === 1 ? one : many}`;
function dupMatches(g) {
  const m = TF.matcher(DUP.q);   // (the Library search's spelling rules: textfold.js)
  if (!m) return true;
  return g.tracks.some((t) => m(t.artist, t.title, t.album));
}

function dupRender(b) {
  const d = DUP.d, kinds = b.querySelector("#dupKinds"), was = kinds.scrollLeft;
  kinds.innerHTML = DUP_KINDS.filter(([k]) => d.counts[k] || k !== "same-file").map(([k, label, tip]) =>
    `<button type="button" data-k="${k}" class="${k === DUP.kind ? "on" : ""}" title="${esc(tip)}">${label} <span class="dup-n">${(d.counts[k] || 0).toLocaleString()}</span></button>`).join("");
  // (on a phone they scroll sideways: kept where they were, with the chosen one in sight)
  kinds.scrollLeft = was;
  const on = kinds.querySelector(".on");
  if (on) {
    const r = on.getBoundingClientRect(), box = kinds.getBoundingClientRect();
    if (r.left < box.left || r.right > box.right) kinds.scrollLeft += r.left - box.left - (box.width - r.width) / 2;
  }
  b.querySelector("#dupWhat").textContent = DUP_KINDS.find(([k]) => k === DUP.kind)[2] + ".";
  const groups = d.groups.filter((g) => (g.kinds || [g.kind]).includes(DUP.kind) && dupMatches(g));
  const list = b.querySelector("#dupList");
  if (!groups.length) { list.innerHTML = `<p class="muted">${DUP.q ? "None match." : "None: nothing to tidy here."}</p>`; return; }
  list.innerHTML = groups.slice(0, DUP.shown).map((g) => dupGroup(g, d.groups.indexOf(g))).join("")
    + (groups.length > DUP.shown ? `<p class="dup-more"><button type="button" data-more>Show ${Math.min(DUP_PAGE, groups.length - DUP.shown)} More</button>
       <span class="muted small">${(groups.length - DUP.shown).toLocaleString()} not shown yet</span></p>` : "");
}

const dupFolder = (f) => (f || "").replace(/[\\/][^\\/]*$/, "").toLowerCase();
function dupGroup(g, gi) {
  const twice = new Set(g.tracks.map((t) => t.albumKey).filter((k, i, a) => k && a.indexOf(k) !== i));   // (no album: not "twice")
  // (copies sharing a folder; formats when they differ)
  const files = [...new Set(g.tracks.map((t) => (t.file || "").toLowerCase()).filter(Boolean))];
  const folders = files.map(dupFolder), shared = new Set(folders.filter((f, i) => folders.indexOf(f) !== i));
  const mixed = new Set(g.tracks.map((t) => t.format).filter(Boolean)).size > 1;
  const rows = g.tracks.map((t, i) => {
    const pos = [t.disc > 1 ? `disc ${t.disc}` : "", t.track ? `track ${t.track}` : ""].filter(Boolean).join(", ");
    return `<li class="dup-t${twice.has(t.albumKey) ? " dup-twice" : ""}">
      <button type="button" class="play" data-dplay="${gi}:${i}" title="Play" aria-label="Play"><svg class="glyph" viewBox="0 0 24 24"><path d="M7 4.5v15l12.5-7.5z"/></svg></button>
      <div class="dup-main">
        <div><button type="button" class="link-btn" data-dalbum="${gi}:${i}" title="Show the album in the library">${esc(t.album || "(no album)")}</button>
          <span class="muted small">${[t.year, pos].filter(Boolean).join(" · ")}</span>${twice.has(t.albumKey) ? ` <span class="dup-tag" title="This album has the song more than once">twice on this album</span>` : ""}${t.file && shared.has(dupFolder(t.file)) ? ` <span class="dup-tag" title="Another copy is in the same folder">same folder</span>` : ""}</div>
        <div class="muted small">${esc(t.title)}${t.artist !== g.artist ? ` · ${esc(t.artist)}` : ""}</div>
        ${t.file && DUP.d.reveal ? `<button type="button" class="link-btn small dup-file dup-reveal" data-reveal="${esc(t.file)}" title="Show in File Explorer">${esc(t.file)}</button>`
          : `<div class="muted small dup-file" title="${esc(t.file || "")}">${esc(t.file || "")}</div>${t.file && DUP.d.copyPath ? `<button type="button" class="link-btn small" data-copypath="${esc(t.file)}">Copy Path</button>` : ""}`}
      </div>
      <div class="dup-facts small"><span>${fmtDur(t.duration) || ""}</span><span class="dup-fmt${mixed ? " dup-fmt-mixed" : ""}">${esc(t.format || "")}</span>
        <span class="muted">${plural(t.plays || 0, "play")}</span></div></li>`;
  }).join("");
  const tags = (g.kinds || [g.kind]).filter((k) => k !== DUP.kind).map((k) => `<span class="dup-tag dup-kind">${DUP_TAG[k]}</span>`).join(" ");
  return `<section class="dup-g"><h4>${esc(g.artist)} <span class="muted">·</span> ${esc(g.title)}${tags ? ` <span class="dup-also small muted">also: ${tags}</span>` : ""}</h4><ul>${rows}</ul></section>`;
}

async function dupClick(ev) {
  const rv = ev.target.closest("[data-reveal]");
  if (rv) {
    // (on the StormAmp PC: Explorer opens there, with the file chosen)
    try { await api("/api/library/reveal", { file: rv.dataset.reveal }); toast("Shown in File Explorer"); }
    catch (e) { toast(e.message, 8000); }
    return;
  }
  const cp = ev.target.closest("[data-copypath]");
  if (cp) {
    // (a Linux server: no Explorer to open. A plain http page has no clipboard, so the path is selected instead)
    try { await navigator.clipboard.writeText(cp.dataset.copypath); toast("Path copied"); }
    catch {
      getSelection().selectAllChildren(cp.previousElementSibling);
      let ok = false;
      try { ok = document.execCommand("copy"); } catch { }
      toast(ok ? "Path copied" : isTouch() ? "The path is selected: copy it from there" : "The path is selected: press Ctrl+C");
    }
    return;
  }
  if (ev.target.closest("[data-more]")) { DUP.shown += DUP_PAGE; return dupRender($("#dlgBody")); }
  const pl = ev.target.closest("[data-dplay]"), al = ev.target.closest("[data-dalbum]");
  const at = (el, k) => { const [gi, i] = el.dataset[k].split(":").map(Number); return [DUP.d.groups[gi], i]; };
  if (pl) {
    const [g, i] = at(pl, "dplay");
    return playQueue(g.tracks.map((t) => ({ ...t })), i, `Duplicates: ${g.title}`);
  }
  if (al) {
    const [g, i] = at(al, "dalbum"), t = g.tracks[i];
    $("#dlg").close();
    closeNowPlaying?.();
    if (S.app !== "play") await setApp("play", true);
    showInLibrary({ view: "album", key: t.albumKey, label: t.album, focus: t.ratingKey });
  }
}
