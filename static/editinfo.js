"use strict";
// Edit Info: the server's owner changing a song's, album's or artist's details without going
// to Plex, and looking those details up from providers besides Plex's own agents.
//
// Only the owner sees any of this (can()), and the server refuses it to everyone else as well
// (app.py API_ROUTES marks every /api/edit route owner-only, and an API key can't reach them).
// The server side is metaedit.py (what Plex is told, and the locks) and infoproviders.py
// (MusicBrainz, Wikipedia, Tidal, TheAudioDB, Last.fm, Discogs).
//
// Three screens, each coming back to the one before it:
//   the form      every field, what Plex has now, and a padlock on the ones Plex won't
//                 overwrite any more (every field that's edited here is locked)
//   Look Up       the providers' matches beside what Plex has, field by field: Use takes one
//   Fix the Whole every change a chosen match would make to an album (its songs too) or an
//                 artist, each with a tick box, and nothing written until Apply
const EditInfo = (() => {
  const KIND = { song: "Song", album: "Album", artist: "Artist" };
  const TITLE = { song: "Edit Song Info", album: "Edit Album", artist: "Edit Artist" };
  const GROUPS = ["General", "Album", "Tags", "Pictures", "More"];
  // an example in each empty tag box, of the kind of thing that goes in it (comma between them)
  const TAG_EG = { genres: "Rock, Indie", styles: "Shoegaze, Dream Pop", moods: "Mellow, Upbeat", collections: "Road Trip" };
  // half stars, as Plex keeps a rating (0-10): 7 is three and a half
  const starWords = (n) => n == null ? "No rating" : n === 0 ? "No stars" : `${"★".repeat(Math.floor(n / 2))}${n % 2 ? "½" : ""} (${n / 2})`;
  let P = null;          // the providers, as the server last said (cached for this page)
  let nav = null;        // where an in-dialog button is going when it closes the dialog

  const can = () => !!S.status?.user?.owner && !S.offline;
  const imgUrl = (u) => `/api/edit/image?u=${encodeURIComponent(u)}`;
  const shown = (f, v) => (f.type === "tags" ? (v || []).join(", ") : f.type === "stars" ? (v == null ? "" : starWords(v))
    : v == null || v === "" ? "" : String(v));

  async function providers(again) {
    if (!P || again) P = await api("/api/edit/providers");
    return P;
  }

  // ---------------------------------------------------------------- the form
  async function open(ratingKey) {
    if (!can()) return;
    let st;
    try { st = await api(`/api/edit/item/${encodeURIComponent(ratingKey)}`); }
    catch (e) { return toast("Couldn't open Edit Info: " + e.message, 7000); }
    return form(st, { ...st.values }, {}, new Set());
  }

  function head(st, arts) {
    const first = (st.fields.find((f) => f.type === "art") || {}).key;
    const pic = arts?.[first]?.preview || (st.thumb ? `/api/thumb?a=${encodeURIComponent(st.ratingKey)}&s=240` : "");
    return `<div class="info-head ei-head">${pic ? `<img class="art${st.kind === "artist" ? " round" : ""}" alt="" src="${esc(pic)}">` : `<span class="art"></span>`}` +
      `<div class="meta"><strong>${esc(st.itemTitle || "")}</strong>${st.itemArtist ? `<div>${esc(st.itemArtist)}</div>` : ""}` +
      `<div class="muted small">${esc(KIND[st.kind])}${st.kind === "album" && st.tracks ? ` · ${plural(st.tracks.length, "song")}` : ""}</div></div></div>`;
  }

  function row(f, st, vals, unlock) {
    const hint = st.hints?.[f.key] || "";          // what an empty box is going by (a song's year: the album's)
    const v = vals[f.key], locked = !!st.locked[f.key] && !unlock.has(f.key);
    const lock = f.lockable === false || f.type === "readonly" ? ""
      : locked ? `<button type="button" class="link-btn ei-lock" data-unlock="${esc(f.key)}" title="Plex won't change this field. Click to let Plex fill it in again.">🔒 Locked · Unlock</button>`
      : unlock.has(f.key) ? `<span class="muted small ei-lock">Unlocking when you save</span>` : "";
    const note = f.note ? `<small class="muted">${esc(f.note)}</small>` : "";
    let control;
    if (f.type === "readonly") control = `<div class="ei-ro">${esc(shown(f, v)) || "<span class='muted'>—</span>"}</div>`;
    else if (f.type === "textarea") control = `<textarea data-f="${esc(f.key)}" rows="6" spellcheck="true">${esc(v || "")}</textarea>`;
    else if (f.type === "number") control = `<input data-f="${esc(f.key)}" type="number" inputmode="numeric" value="${esc(v ?? "")}" placeholder="${esc(hint)}">`;
    else if (f.type === "decimal") control = `<input data-f="${esc(f.key)}" type="number" inputmode="decimal" min="0" max="10" step="0.1" value="${esc(v ?? "")}" placeholder="0 to 10">`;
    else if (f.type === "stars") control = `<select data-f="${esc(f.key)}"><option value="">${esc(starWords(null))}</option>` +
      Array.from({ length: 11 }, (_, n) => `<option value="${n}"${v === n ? " selected" : ""}>${esc(starWords(n))}</option>`).join("") + `</select>`;
    else if (f.type === "added") control = `<input data-f="${esc(f.key)}" type="date" value="${esc(v || "")}" max="${new Date().toISOString().slice(0, 10)}">`;
    // a date box where the browser has one, and yyyy-mm-dd typed where it hasn't (the server
    // takes only a whole date: a year on its own would land the album on the 1st of January)
    else if (f.type === "date") control = `<input data-f="${esc(f.key)}" type="date" value="${esc(v || "")}" placeholder="2003-03-24">`;
    else if (f.type === "tags") control = `<input data-f="${esc(f.key)}" type="text" value="${esc((v || []).join(", "))}" placeholder="${esc(TAG_EG[f.key] || "")}" autocomplete="off">`;
    else if (f.type === "art") control = `<div class="ei-art" data-art="${esc(f.key)}"><button type="button" class="ghost" data-pick>Choose Picture…</button>` +
      `<input type="file" accept="image/jpeg,image/png,image/webp" hidden data-file>` +
      `<span class="ei-artnote muted small" data-artnote></span></div>`;
    else control = `<input data-f="${esc(f.key)}" type="text" value="${esc(v || "")}" autocomplete="off" spellcheck="true">`;
    return `<div class="ei-row${f.type === "art" ? " ei-row-art" : ""}"><label class="ei-lab"><b>${esc(f.label)}</b>${note}${lock}</label>${control}</div>`;
  }

  function collect(b, st, vals) {
    for (const f of st.fields) {
      if (f.type === "readonly" || f.type === "art") continue;
      const el = b.querySelector(`[data-f="${f.key}"]`);
      if (!el) continue;
      // (tags shown as one line: left as they were unless the line was changed - a tag with a comma in it,
      // "Folk, World, & Country", would otherwise be split into three on any save)
      vals[f.key] = f.type === "tags" ? (el.value === (vals[f.key] || []).join(", ") ? vals[f.key] || []
          : el.value.split(/\s*[,;]\s*/).filter(Boolean))
        : f.type === "number" || f.type === "decimal" || f.type === "stars" ? (el.value.trim() === "" ? null : +el.value)
        : el.value;
    }
    return vals;
  }

  // the form's rows, in Plex's own groups (General, Tags, Pictures), with the rarely wanted ones
  // folded away under More; a song's album is a block of its own (albumBlock)
  function rows(st, vals, unlock) {
    let h = "";
    for (const g of GROUPS) {
      if (g === "Album" && st.kind === "song") { h += albumBlock(st, vals); continue; }
      const fs = st.fields.filter((f) => (f.group || "General") === g);
      if (!fs.length) continue;
      const inner = `<div class="ei-rows">${fs.map((f) => row(f, st, vals, unlock)).join("")}</div>`;
      h += g === "More" ? `<details class="ei-more"><summary>More</summary>${inner}</details>`
        : `${g === "General" ? "" : `<h4 class="set-h ei-g">${esc(g)}</h4>`}${inner}`;
    }
    return h;
  }

  // In Plex a song's album and album artist aren't words on the song: they're the album it sits
  // in, and that album's artist. So they're shown here, with the album's own editor one tap away
  // (its details may be the wrong ones too).
  function albumBlock(st, vals) {
    const al = st.album || {};
    return `<h4 class="set-h ei-g">Album</h4><div class="ei-rows ei-album">` +
      `<div class="ei-row"><label class="ei-lab"><b>Album</b></label><div class="ei-ro">${esc(al.title || vals.album || "") || "<span class='muted'>—</span>"}</div></div>` +
      `<div class="ei-row"><label class="ei-lab"><b>Album Artist</b></label><div class="ei-ro">${esc(al.artist || vals.albumArtist || "") || "<span class='muted'>—</span>"}</div></div>` +
      `<div class="ei-row"><label class="ei-lab"></label><div><small class="muted">In Plex a song belongs to its album: these are the album's own details, shared by every song on it.</small>` +
      (al.ratingKey ? `<div class="ei-albtns"><button type="button" class="ghost" data-editalbum>Edit This Album…</button></div>` : "") +
      `</div></div></div>`;
  }

  // has the form been changed since it opened (a picture chosen, a lock to come off, a value)?
  function dirty(b, st, vals, arts, unlock) {
    if (Object.keys(arts).length || unlock.size) return true;
    const now = collect(b, st, { ...vals });
    return st.fields.some((f) => f.type !== "readonly" && f.type !== "art" && shown(f, now[f.key]) !== shown(f, st.values[f.key]));
  }

  async function form(st, vals, art, unlock) {
    nav = null;
    const bulkable = st.kind !== "song";
    const body = await dialog(TITLE[st.kind], `<div class="ei">${head(st, art)}` +
      `<p class="muted small">Saved straight to Plex. Every field you change is locked, so Plex's next refresh leaves it alone; a padlock says which, and Unlock hands it back to Plex.</p>` +
      rows(st, vals, unlock) +
      `<div class="ei-foot"><button type="button" class="ghost" data-look>Look Up…</button>` +
      (bulkable ? `<button type="button" class="ghost" data-bulkstart title="Take a provider's match for the whole ${st.kind} at once">Fix The Whole ${esc(KIND[st.kind])}…</button>` : "") +
      `</div></div>`, {
      ok: "Save", cancel: "Cancel",
      onOpen: (b) => {
        for (const box of b.querySelectorAll("[data-art]")) {
          const key = box.dataset.art, pic = art[key];
          const note = box.querySelector("[data-artnote]"), file = box.querySelector("[data-file]");
          note.textContent = pic ? (pic.url ? "Taking the picture from the look-up" : `Taking ${pic.name || "the chosen file"}`) : "Plex's own, unless you choose one";
          box.querySelector("[data-pick]").onclick = () => file.click();
          file.onchange = async () => {
            const f = file.files?.[0];
            if (!f) return;
            try { art[key] = await readPicture(f); } catch (e) { return toast(e.message, 7000); }
            note.textContent = `Taking ${art[key].name}`;
            const img = b.querySelector(".ei-head img");
            if (img && key === (st.fields.find((x) => x.type === "art") || {}).key) img.src = art[key].preview;
          };
        }
        b.querySelectorAll("[data-unlock]").forEach((btn) => btn.onclick = () => {
          unlock.add(btn.dataset.unlock);
          btn.replaceWith(Object.assign(document.createElement("span"),
            { className: "muted small ei-lock", textContent: "Unlocking when you save" }));
        });
        const go = (to, extra) => { collect(b, st, vals); nav = { to, ...extra }; $("#dlg").close(); };
        b.querySelector("[data-look]").onclick = () => go("lookup");
        const bs = b.querySelector("[data-bulkstart]");
        if (bs) bs.onclick = () => go("lookup", { bulk: true });
        const ea = b.querySelector("[data-editalbum]");
        if (ea) ea.onclick = () => {
          // (one editor at a time, and nothing typed here is dropped without a word)
          if (dirty(b, st, vals, art, unlock)) return toast("Save or Cancel this song's changes first, then Edit This Album", 6000);
          nav = { to: "album" };
          $("#dlg").close();
        };
      },
    });
    if (!body) {
      if (nav?.to === "lookup") return lookUp(st, vals, art, unlock, !!nav.bulk);
      if (nav?.to === "bulk") return bulk(st, vals, art, unlock, nav.match);
      if (nav?.to === "album") return open(st.album.ratingKey);
      return;
    }
    collect(body, st, vals);
    const values = {};
    // (only what was changed here: a field changed meanwhile in Plex isn't put back and locked, audit 2026-11-20)
    for (const f of st.fields)
      if (f.type !== "readonly" && f.type !== "art" && shown(f, vals[f.key]) !== shown(f, st.values[f.key])) values[f.key] = vals[f.key];
    const arts = {};
    for (const [k, pic] of Object.entries(art)) arts[k] = pic.url ? { url: pic.url } : { data: pic.data, type: pic.type };
    let res;
    try { res = await api(`/api/edit/item/${encodeURIComponent(st.ratingKey)}`, { values, arts, unlock: [...unlock] }); }
    catch (e) { toast("Couldn't save: " + e.message, 10000); return form(st, vals, art, unlock); }
    await afterSave([res]);
  }

  function readPicture(f) {
    return new Promise((resolve, reject) => {
      if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return reject(new Error("Pictures have to be a JPEG, PNG or WebP"));
      if (f.size > 8 * 1024 * 1024) return reject(new Error("That picture is bigger than 8 MB"));
      const r = new FileReader();
      r.onerror = () => reject(new Error("That picture couldn't be read"));
      r.onload = () => {
        const s = String(r.result || ""), i = s.indexOf(",");
        resolve({ type: f.type, name: f.name, data: s.slice(i + 1), preview: s });
      };
      r.readAsDataURL(f);
    });
  }

  // what a save (or a whole-album apply) changed, anything Plex wouldn't take, and any field
  // Plex won't keep a lock on (an album's year is one: Plex takes the value and drops the lock)
  const lockWords = (u) => `Plex won't keep a lock on ${[...new Set(u.map((x) => x.label))].join(" or ")}, ` +
    `so its next refresh may change ${u.length === 1 ? "it" : "them"} again.`;
  async function afterSave(results, failed = []) {
    const changed = results.reduce((n, r) => n + (r.changed || []).length, 0);
    const refused = results.flatMap((r) => (r.notApplied || []).map((x) => ({ ...x, item: r.itemTitle })));
    const unlocked = results.flatMap((r) => r.notLocked || []);
    S.br?.cache?.clear?.();
    try { if (typeof renderBrowse === "function") await renderBrowse(); } catch {}
    // (a whole-album apply where some couldn't be made: said, with each one and why, never hidden under
    // "Nothing to change" or a success toast, audit 2026-11-20)
    if (failed.length) {
      // (what Plex took is what it changed less what it kept as it was; both kinds of "didn't" are listed,
      // follow-up audit 2026-11-20)
      const took = Math.max(0, changed - refused.length), not = failed.length + refused.length;
      toast(took ? `Saved to Plex: ${plural(took, "change")}; ${plural(not, "change")} couldn't be made` :
        `${plural(not, "change")} couldn't be made`, 9000);
      await dialog("Some Changes Weren't Made", `<div class="ei"><p>${took ? "The rest went to Plex, but these didn't:" : "Plex didn't take these:"}</p>` +
        `<dl class="info-dl">${failed.map((x) => `<dt>${esc(x.label || x.what || "A change")}</dt><dd>${esc(x.error || "")}</dd>`).join("")}` +
        `${refused.map((x) => `<dt>${esc(x.label)}${x.item ? ` <span class="muted small">${esc(x.item)}</span>` : ""}</dt><dd>Plex kept what it had</dd>`).join("")}</dl></div>`,
        { ok: "OK", cancel: "" });
      return;
    }
    if (!changed) return toast("Nothing to change: Plex has all of that already", 5000);
    // one toast, not two: there's only one of them, so a second would wipe the first
    toast(`Saved to Plex: ${plural(changed - refused.length, "change")}` +
      `${refused.length ? `; ${refused.length} Plex kept as ${refused.length === 1 ? "it was" : "they were"}` : ""} ✓` +
      (unlocked.length && !refused.length ? ` · ${lockWords(unlocked)}` : ""), unlocked.length ? 9000 : 6000);
    if (refused.length) await dialog("Plex Kept What It Had", `<div class="ei"><p>Plex took the rest, but it wouldn't change ${refused.length === 1 ? "this" : "these"}:</p>` +
      `<dl class="info-dl">${refused.map((x) => `<dt>${esc(x.label)}${x.item ? ` <span class="muted small">${esc(x.item)}</span>` : ""}</dt>` +
        `<dd>asked for “${esc(shown({ type: typeof x.to === "object" ? "tags" : "" }, x.to))}”, still “${esc(shown({ type: typeof x.got === "object" ? "tags" : "" }, x.got)) || "empty"}”</dd>`).join("")}</dl>` +
      (unlocked.length ? `<p class="notice small">${esc(lockWords(unlocked))}</p>` : "") + `</div>`,
      { ok: "", cancel: "Close" });
  }

  // ---------------------------------------------------------------- Look Up
  async function lookUp(st, vals, art, unlock, straightToBulk) {
    let prov;
    try { prov = await providers(); } catch (e) { toast(e.message, 7000); return form(st, vals, art, unlock); }
    const mine = prov.providers.filter((p) => p.kinds.includes(st.kind));
    const chosen = new Set(mine.filter((p) => p.on).map((p) => p.id));
    const q = st.kind === "song" ? { title: vals.title, artist: vals.artist, album: vals.album }
      : st.kind === "album" ? { album: vals.title, artist: vals.albumArtist, title: vals.title }
      : { artist: vals.title, title: vals.title };
    let found = null;
    const box = (k, label) => `<label class="ei-q"><span>${esc(label)}</span><input data-q="${k}" type="text" value="${esc(q[k] || "")}" autocomplete="off"></label>`;
    const render = () => {
      if (!found) return `<p class="muted">Choose who to ask, then Search.</p>`;
      let h = "";
      if (found.errors?.length) h += found.errors.map((e) => `<p class="notice small">${esc(e.name)}: ${esc(e.error)}</p>`).join("");
      if (!found.matches.length) return h + `<p class="muted">Nothing came back. Try fewer words, or a different provider.</p>`;
      return h + found.matches.map((mt, i) => card(mt, i, st, vals)).join("");
    };
    nav = null;
    const body = await dialog(`Look Up ${KIND[st.kind]} Info`, `<div class="ei ei-look">` +
      `<div class="ei-qs">${st.kind === "song" ? box("title", "Song") + box("artist", "Artist") + box("album", "Album")
        : st.kind === "album" ? box("album", "Album") + box("artist", "Artist") : box("artist", "Artist")}</div>` +
      `<div class="ei-provs">${mine.map((p) => `<label class="ei-prov${p.ready ? "" : " off"}" title="${esc(p.desc)}">` +
        `<input type="checkbox" data-p="${esc(p.id)}" ${chosen.has(p.id) ? "checked" : ""} ${p.ready ? "" : "disabled"}>` +
        `<span>${esc(p.name)}${p.ready ? "" : " <i>(not set up)</i>"}</span></label>`).join("")}` +
      `<button type="button" class="primary" data-search>Search</button></div>` +
      `<div class="ei-results" data-results>${render()}</div></div>`, {
      ok: "", cancel: "Back To Editor",
      onOpen: (b) => {
        const results = b.querySelector("[data-results]");
        const search = async () => {
          for (const el of b.querySelectorAll("[data-q]")) q[el.dataset.q] = el.value.trim();
          const want = [...b.querySelectorAll("[data-p]:checked")].map((el) => el.dataset.p);
          if (!want.length) return toast("Tick at least one provider", 4000);
          results.innerHTML = `<p class="muted">Asking ${want.length === 1 ? "it" : "them"}… (MusicBrainz takes its turn a second at a time)</p>`;
          try { found = await api(`/api/edit/lookup/${encodeURIComponent(st.ratingKey)}`, { providers: want, query: q }); }
          catch (e) { results.innerHTML = `<p class="notice">${esc(e.message)}</p>`; return; }
          results.innerHTML = render();
          wireCards(b, results, st, vals);
        };
        b.querySelector("[data-search]").onclick = search;
        b.querySelectorAll("[data-q]").forEach((el) => el.onkeydown = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); search(); } });
        wireCards(b, results, st, vals);
        if (straightToBulk) search();
      },
    });
    // whatever was taken is in `vals` / `art` already; a match sent on to the bulk screen is in nav
    if (nav?.to === "bulk") return bulk(st, vals, art, unlock, nav.match);
    return form(st, vals, art, unlock);

    function card(mt, i, st2, v) {
      const fields = Object.entries(mt.fields).filter(([k]) => st2.fields.some((f) => f.key === k && f.type !== "readonly" && f.type !== "art"));
      const line = ([k, val]) => {
        const f = st2.fields.find((x) => x.key === k);
        const now = shown(f, v[k]), to = shown(f, val);
        return `<div class="ei-cmp${now === to ? " same" : ""}"><span class="ei-cf">${esc(f.label)}</span>` +
          `<span class="ei-cnow" title="What Plex has now">${esc(now) || "<i class='muted'>empty</i>"}</span><span class="ei-carr">→</span>` +
          `<span class="ei-cnew">${esc(to) || "<i class='muted'>empty</i>"}</span>` +
          (now === to ? `<span class="muted small">same</span>` : `<button type="button" class="link-btn" data-use="${i}" data-key="${esc(k)}">Use</button>`) + `</div>`;
      };
      const artField = st2.fields.find((f) => f.type === "art");
      return `<div class="set-card ei-card"><div class="ei-ctop">` +
        (mt.image ? `<img class="ei-cimg" alt="" loading="lazy" src="${esc(imgUrl(mt.image))}">` : "") +
        `<div class="ei-cmeta"><b>${esc(mt.title)}</b>${mt.artist ? ` <span class="muted">${esc(mt.artist)}</span>` : ""}` +
        `${mt.year ? ` <span class="muted small">${esc(mt.year)}</span>` : ""}` +
        `<div class="muted small">${esc(mt.providerName)}${mt.note ? " · " + esc(mt.note) : ""}` +
        `${mt.url ? ` · <a href="${esc(mt.url)}" target="_blank" rel="noopener noreferrer">Open ↗</a>` : ""}</div></div></div>` +
        `<div class="ei-cmps">${fields.map(line).join("") || `<p class="muted small">Nothing this ${st2.kind} has a field for.</p>`}</div>` +
        `<div class="ei-cbtns">${fields.length ? `<button type="button" class="ghost" data-useall="${i}">Use All Of This</button>` : ""}` +
        (mt.image && artField ? `<button type="button" class="ghost" data-useart="${i}">Use This ${esc(artField.label)}</button>` : "") +
        (st2.kind !== "song" ? `<button type="button" class="ghost" data-bulk="${i}">Fix The Whole ${esc(KIND[st2.kind])} With This…</button>` : "") +
        `</div></div>`;
    }

    function wireCards(b, results, st2, v) {
      const mark = (btn, word) => btn.replaceWith(Object.assign(document.createElement("span"),
        { className: "ei-took small", textContent: word || "Taken ✓" }));
      results.querySelectorAll("[data-use]").forEach((btn) => btn.onclick = () => {
        v[btn.dataset.key] = found.matches[+btn.dataset.use].fields[btn.dataset.key];
        mark(btn);
      });
      results.querySelectorAll("[data-useall]").forEach((btn) => btn.onclick = () => {
        const mt = found.matches[+btn.dataset.useall];
        for (const [k, val] of Object.entries(mt.fields)) {
          const f = st2.fields.find((x) => x.key === k);
          if (f && f.type !== "readonly" && f.type !== "art") v[k] = val;
        }
        results.innerHTML = render();
        wireCards(b, results, st2, v);
        toast(`Taken from ${mt.providerName}. Back To Editor to check it, then Save.`, 5000);
      });
      results.querySelectorAll("[data-useart]").forEach((btn) => btn.onclick = () => {
        const mt = found.matches[+btn.dataset.useart];
        const af = st2.fields.find((f) => f.type === "art");
        if (af) art[af.key] = { url: mt.image, preview: imgUrl(mt.image) };
        mark(btn, "Picture taken ✓");
      });
      results.querySelectorAll("[data-bulk]").forEach((btn) => btn.onclick = () => {
        nav = { to: "bulk", match: found.matches[+btn.dataset.bulk] };
        $("#dlg").close();
      });
    }
  }

  // ---------------------------------------------------------------- Fix the whole album/artist
  async function bulk(st, vals, art, unlock, match) {
    if (!match) return form(st, vals, art, unlock);
    let pv;
    try {
      pv = await api(`/api/edit/bulk/${encodeURIComponent(st.ratingKey)}`,
        { provider: match.provider, matchId: match.id, fields: match.fields, art: match.image || null, tracks: true });
    } catch (e) { toast("Couldn't work out the changes: " + e.message, 8000); return form(st, vals, art, unlock); }
    nav = null;
    if (!pv.items.length) {
      await dialog(`Fix The Whole ${KIND[st.kind]}`, `<div class="ei"><p>${esc(pv.providerName)} agrees with Plex: there's nothing to change.</p>` +
        (pv.notes || []).map((n) => `<p class="muted small">${esc(n)}</p>`).join("") + `</div>`, { ok: "", cancel: "Back To Editor" });
      return form(st, vals, art, unlock);
    }
    const line = (c) => `<div class="ei-cmp"><span class="ei-cf">${esc(c.label)}</span>` +
      `<span class="ei-cnow">${esc(shown({ type: Array.isArray(c.from) ? "tags" : "" }, c.from)) || "<i class='muted'>empty</i>"}</span>` +
      `<span class="ei-carr">→</span><span class="ei-cnew">${esc(shown({ type: Array.isArray(c.to) ? "tags" : "" }, c.to))}</span></div>`;
    const body = await dialog(`Fix The Whole ${KIND[st.kind]}`, `<div class="ei ei-bulk">` +
      `<p class="muted small">From ${esc(pv.providerName)}${match.title ? ` · ${esc(match.title)}` : ""}. Untick anything you don't want. Nothing is written until you press Apply.</p>` +
      (pv.notes || []).map((n) => `<p class="notice small">${esc(n)}</p>`).join("") +
      `<div class="ei-blist">${pv.items.map((it, i) => `<label class="ei-brow"><input type="checkbox" data-i="${i}" checked>` +
        `<span class="ei-bwhat"><b>${esc(it.label)}</b> <span class="muted small">${esc(it.what)}</span>` +
        `${it.changes.map(line).join("")}</span></label>`).join("")}</div>` +
      `<p class="muted small">${plural(pv.items.length, "change")} in all. Each field changed is locked against Plex's next refresh.</p></div>`,
      { ok: "Apply Changes", cancel: "Cancel" });
    if (!body) return form(st, vals, art, unlock);
    const take = [...body.querySelectorAll("[data-i]:checked")].map((el) => pv.items[+el.dataset.i]);
    if (!take.length) { toast("Nothing was ticked", 4000); return form(st, vals, art, unlock); }
    let res;
    try { res = await api(`/api/edit/bulk/${encodeURIComponent(st.ratingKey)}`, { apply: take }); }
    catch (e) { toast("Couldn't apply: " + e.message, 8000); return form(st, vals, art, unlock); }
    const named = (res.failed || []).map((x) => ({ ...x, label: take.find((it) => String(it.ratingKey) === String(x.ratingKey))?.label }));
    await afterSave(res.saved || [], named);
  }

  // ---------------------------------------------------------------- Settings › Information Providers
  async function providersDialog() {
    let d;
    try { d = await providers(true); } catch (e) { return toast(e.message, 7000); }
    const card = (p) => `<div class="set-card ei-pcard" data-pid="${esc(p.id)}">
      <div class="ei-phead"><b>${esc(p.name)}</b>
        <span class="small ${p.ready ? "good" : "muted"}">${p.ready ? "Ready" : p.key === "owner" ? "Sign in with Tidal first" : "Needs a key"}</span></div>
      <small class="muted">${esc(p.desc)}</small>
      ${p.key && p.key !== "owner" ? `<div class="svc-line"><input class="ei-key" type="password" autocomplete="off" spellcheck="false"
          placeholder="${esc(p.hasKey ? "Saved (paste a new one to change it)" : p.keyHint || p.key)}" aria-label="${esc(p.name)}: ${esc(p.key)}">
        ${p.hasKey ? `<button type="button" class="danger-ghost ei-forget">Forget</button>` : ""}</div>
        ${p.keyUrl ? `<small class="muted">Get one at <a href="${esc(p.keyUrl)}" target="_blank" rel="noopener noreferrer">${esc(p.keyUrl)} ↗</a> and paste it here.</small>` : ""}` : ""}
      <label class="ei-pon"><input type="checkbox" class="ei-use" ${p.on ? "checked" : ""} ${p.ready ? "" : "disabled"}><span>Use it in Look Up</span></label>
    </div>`;
    const body = await dialog("Information Providers", `<div class="ei ei-provs-page">
      <p class="muted small">Where Edit Info's Look Up gets its details, besides Plex's own agents. MusicBrainz, the Cover Art Archive and Wikipedia need no key; Tidal uses your own sign-in. The others want a key you make yourself and paste in here — it's kept encrypted on this PC and only ever sent to the provider it belongs to.</p>
      ${d.providers.map(card).join("")}
      <p class="muted small">Every request says it's StormAmp and waits its turn, so a look-up takes a moment rather than troubling a free service.</p></div>`,
      { ok: "Save",
        check: async (b) => {                      // (saved with the window open: a key it won't take stays to put right, 23 Dec 2026)
          const keys = {}, on = [];
          for (const el of b.querySelectorAll("[data-pid]")) {
            const pid = el.dataset.pid, k = el.querySelector(".ei-key");
            if (k && k.value.trim()) keys[pid] = k.value.trim();
            if (el.querySelector(".ei-use")?.checked) on.push(pid);
          }
          try { P = await api("/api/edit/providers", { keys, on }); } catch (e) { return "Couldn't save: " + e.message; }
        } });
    if (!body) return;
    toast("Information providers saved ✓", 4000);
  }

  // "Forget" is its own little save, so a key can go without touching the rest
  document.addEventListener("click", async (ev) => {
    const b = ev.target.closest(".ei-forget");
    if (!b) return;
    const pid = b.closest("[data-pid]")?.dataset.pid;
    if (!pid) return;
    try { P = await api("/api/edit/providers", { keys: { [pid]: "" } }); } catch (e) { return toast(e.message, 7000); }
    toast("That key is forgotten", 4000);
    $("#dlg").close();
    setTimeout(() => keepBack(providersDialog));
  });

  return {
    can,
    open,
    providersDialog,
    // a song's ⋮ menu (player.js) and the album and artist pages (app.js)
    menuItem: (t) => can() && !isTidal(t) && /^\d+$/.test(String(t?.ratingKey || "")) && ["Edit Song Info…", () => open(t.ratingKey)],
    // an album's ⋮ menu (app.js albumMenu)
    albumItem: (key) => can() && /^\d+$/.test(String(key || "")) && ["Edit Album…", () => open(key)],
    button: (title, label) => (can() ? `<button class="link-btn" data-editinfo title="${esc(title || "Change these details in Plex")}">${esc(label || "Edit Info")}</button>` : ""),
  };
})();
window.EditInfo = EditInfo;
