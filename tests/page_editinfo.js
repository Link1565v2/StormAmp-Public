// Edit Info (static/editinfo.js), with the real code cut out of the file and run against stand-ins: a fake server
// (api), a fake dialog that reads the form's boxes back out of the HTML it was drawn with, and a fake file reader.
// Run by tests/check_pages.py.
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(ROOT, "static", "editinfo.js"), "utf8");
const cut = (s, a, b, what) => {
  const i = s.indexOf(a), j = s.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return s.slice(i, j);
};
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };

// (its inner helpers handed out as well, for checking: readPicture, collect, shown, dirty)
const RET = "\n  return {\n    can,";
const code = cut(src, "const EditInfo = (() => {", RET, "editinfo.js's EditInfo") +
  "\n  return { readPicture, collect, shown, dirty," + cut(src, RET, "\n})();\nwindow.EditInfo", "editinfo.js's return").slice(RET.length - 5) + "\n})();";
const unesc = (s) => String(s).replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&amp;/g, "&");

// a box on the page, read from the HTML it was drawn with
function boxesIn(html) {
  const out = {};
  for (const m of html.matchAll(/<input data-f="([^"]+)"[^>]*?value="([^"]*)"/g)) out[unesc(m[1])] = { value: unesc(m[2]) };
  for (const m of html.matchAll(/<textarea data-f="([^"]+)"[^>]*>([\s\S]*?)<\/textarea>/g)) out[unesc(m[1])] = { value: unesc(m[2]) };
  for (const m of html.matchAll(/<select data-f="([^"]+)">([\s\S]*?)<\/select>/g)) {
    const sel = m[2].match(/<option value="([^"]*)" selected>/);
    out[unesc(m[1])] = { value: sel ? sel[1] : "" };
  }
  return out;
}
function ticks(html, attr) {
  return [...html.matchAll(new RegExp(`<input type="checkbox" ${attr}="([^"]*)"([^>]*)>`, "g"))]
    .map((m) => ({ dataset: { [attr === "data-i" ? "i" : "p"]: m[1] }, checked: /\bchecked\b/.test(m[2]) }));
}

function load({ owner = true, offline = false, server = {} } = {}) {
  const env = { calls: [], toasts: [], dialogs: [], script: [], browsed: 0 };
  env.S = { status: { user: { owner } }, offline, br: { cache: { clear() {} } } };
  env.api = async (p, body) => {
    env.calls.push([p, body === undefined ? undefined : JSON.parse(JSON.stringify(body))]);
    const r = server[p];
    if (r instanceof Error) throw r;
    return typeof r === "function" ? r(body) : JSON.parse(JSON.stringify(r ?? {}));
  };
  let current = null;
  env.$ = (q) => (q === "#dlg" ? { close: () => { if (current) current.closed = true; } } : null);
  env.dialog = async (title, html, opt) => {
    const d = { title, html, opt, closed: false, boxes: boxesIn(html), ticks: ticks(html, "data-i"), parts: {} };
    env.dialogs.push(d);
    current = d;
    const btn = (sel) => (d.parts[sel] = d.parts[sel] || { onclick: null, dataset: {} });
    const has = (attr) => html.includes(attr);
    // the Look Up results box: its buttons read from whatever HTML it was last given (d.found[name][i])
    const results = { innerHTML: "", querySelectorAll(q) {
      const a = q.match(/^\[data-([a-z]+)\]$/);
      if (!a) return [];
      return [...this.innerHTML.matchAll(new RegExp(`data-${a[1]}="([^"]*)"(?: data-key="([^"]*)")?`, "g"))].map((m) => {
        const bt = { dataset: { [a[1]]: m[1], key: m[2] && unesc(m[2]) }, replaceWith() {} };
        ((d.found = d.found || {})[a[1]] = d.found[a[1]] || []).push(bt);
        return bt;
      });
    } };
    d.parts["[data-results]"] = results;
    const qs = [...html.matchAll(/data-q="([^"]+)" type="text" value="([^"]*)"/g)].map((m) => ({ dataset: { q: m[1] }, value: unesc(m[2]) }));
    const ps = [...html.matchAll(/<input type="checkbox" data-p="([^"]+)"([^>]*)>/g)].map((m) => ({ dataset: { p: m[1] }, checked: /\bchecked\b/.test(m[2]), disabled: /\bdisabled\b/.test(m[2]) }));
    d.qs = qs; d.ps = ps;
    const b = {
      querySelector(q) {
        const f = q.match(/^\[data-f="(.+)"\]$/);
        if (f) return d.boxes[f[1]] || null;
        if (q === "[data-results]") return results;
        const a = q.match(/^\[(data-[a-z]+)\]$/);
        if (a) return has(a[1]) ? btn(q) : null;
        return null;
      },
      querySelectorAll(q) {
        if (q === "[data-i]:checked") return d.ticks.filter((t) => t.checked);
        if (q === "[data-q]") return qs;
        if (q === "[data-p]:checked") return ps.filter((p) => p.checked);
        if (q === "[data-unlock]") return [...html.matchAll(/data-unlock="([^"]*)"/g)].map((m) => ({ dataset: { unlock: unesc(m[1]) }, replaceWith() {} }));
        return [];
      },
    };
    d.body = b;
    opt.onOpen?.(b);
    const step = env.script.shift();
    if (step) await step(d, b);
    if (d.closed || !step || d.cancel) return null;
    // like the real dialog: OK runs the check with the window open; a reason back keeps it open
    if (opt.check) { d.err = await opt.check(b); if (d.err) return null; }
    return b;
  };
  env.toast = (m) => env.toasts.push(m);
  env.esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  env.plural = (n, w) => `${n} ${n === 1 ? w : w + "s"}`;
  env.document = { addEventListener() {}, createElement: () => ({}) };
  env.isTidal = (t) => !!t?.tidal;
  env.renderBrowse = async () => { env.browsed++; };
  env.setTimeout = () => 0;
  env.FileReader = class { readAsDataURL(f) { this.result = "data:" + f.type + ";base64,QUJD"; setImmediate(() => this.onload()); } };
  const names = ["S", "api", "$", "dialog", "toast", "esc", "plural", "document", "isTidal", "renderBrowse", "setTimeout", "FileReader"];
  env.E = new Function(...names, code + "\nreturn EditInfo;")(...names.map((n) => env[n]));
  return env;
}
const err = (m) => new Error(m);

// a song as the server describes it
const songFields = [
  { key: "title", label: "Title", type: "text" },
  { key: "artist", label: "Artist", type: "text" },
  { key: "year", label: "Year", type: "number" },
  { key: "userRating", label: "Rating", type: "stars" },
  { key: "summary", label: "Review", type: "textarea", group: "More" },
  { key: "genres", label: "Genre", type: "tags", group: "Tags" },
  { key: "added", label: "Added", type: "readonly" },
  { key: "thumb", label: "Picture", type: "art", group: "Pictures" },
];
const song = (x = {}) => ({ kind: "song", ratingKey: "101", itemTitle: "Song", fields: songFields, locked: { title: true }, hints: {},
  values: { title: "Song", artist: "Her", year: 2003, userRating: 7, summary: "", genres: ["Folk, World, & Country", "Pop"], added: "2020-01-01" },
  album: { ratingKey: "100", title: "LP", artist: "Her" }, ...x });

(async () => {
  console.log("Who can use it");
  {
    const E = load().E;
    ok(Array.isArray(E.menuItem({ ratingKey: "101" })) && Array.isArray(E.albumItem("100")), "the owner: a song's and an album's menus have it");
    ok(!E.menuItem({ ratingKey: "101", tidal: true }) && !E.menuItem({ ratingKey: "abs-3" }) && !E.menuItem({}) && !E.albumItem("x1"),
      "not for a Tidal song, an audiobook, or anything that isn't a Plex item");
    ok(!load({ owner: false }).E.menuItem({ ratingKey: "101" }) && !load({ offline: true }).E.albumItem("100") && load({ owner: false }).E.button() === "",
      "not for anyone but the owner, and not offline");
  }

  console.log("How values are shown");
  {
    const { shown } = load().E;
    ok(shown({ type: "stars" }, 7) === "★★★½ (3.5)" && shown({ type: "stars" }, 0) === "No stars" && shown({ type: "stars" }, null) === "",
      "ratings in half stars: 7 is three and a half; 0 is no stars; none is empty");
    ok(shown({ type: "tags" }, ["Rock", "Pop"]) === "Rock, Pop" && shown({ type: "tags" }, null) === "", "tags shown as one line, comma between");
    ok(shown({ type: "number" }, 0) === "0" && shown({ type: "text" }, null) === "" && shown({ type: "text" }, "") === "",
      "a 0 is shown as 0, while nothing and empty are both empty");
  }

  console.log("Saving the form");
  {
    const E = load({ server: { "/api/edit/item/101": song(), "/api/edit/item/101-save": {} } });
    E.script.push((d) => { d.boxes.year.value = "2004"; });
    await E.E.open("101");
    const save = E.calls.find((c) => c[1] && "values" in c[1]);
    ok(save && JSON.stringify(save[1].values) === '{"year":2004}', "only the changed field is sent, as a number");
    ok(save && Array.isArray(save[1].unlock) && !save[1].unlock.length && JSON.stringify(save[1].arts) === "{}", "...with no locks to undo and no pictures");
    ok(!("genres" in save[1].values), "tags left alone aren't split up (a tag with a comma in it stays one tag)");
  }
  {
    const E = load({ server: { "/api/edit/item/101": song() } });
    E.script.push((d) => { d.boxes.genres.value = "Rock;  Indie ,Pop, "; d.boxes.userRating.value = ""; d.boxes.title.value = "Song"; });
    await E.E.open("101");
    const v = E.calls.find((c) => c[1] && c[1].values)[1].values;
    ok(JSON.stringify(v.genres) === '["Rock","Indie","Pop"]', "tags typed afresh: split at commas or semicolons, spaces and empty ones dropped");
    ok(v.userRating === null && !("title" in v), "a rating cleared is sent as none; a title typed back the same isn't sent");
  }
  {
    const E = load({ server: { "/api/edit/item/101": song() } });
    E.script.push(() => {});
    await E.E.open("101");
    ok(E.dialogs[0].html.includes('data-unlock="title"') && !E.dialogs[0].html.includes('data-unlock="artist"'), "a padlock only on the fields Plex has locked");
  }
  {
    // the round trip: a field that's empty in Plex stays unsent when nothing's typed in it
    const E = load({ server: { "/api/edit/item/101": song({ values: { title: "Song", artist: null, year: null, userRating: null, summary: null, genres: [] } }) } });
    E.script.push(() => {});
    await E.E.open("101");
    const v = E.calls.find((c) => c[1] && c[1].values)[1].values;
    ok(Object.keys(v).length === 0, "nothing changed: no field is sent (an empty one isn't sent as blank)");
  }
  {
    let n = 0;
    const E = load({ server: { "/api/edit/item/101": (b) => { if (b && ++n === 1) throw err("Plex isn't answering"); return b ? { changed: ["year"] } : song(); } } });
    E.script.push((d) => { d.boxes.year.value = "1999"; });
    E.script.push(() => {});
    await E.E.open("101");
    ok(E.toasts[0] === "Couldn't save: Plex isn't answering", "a save that fails: it says why");
    ok(E.dialogs.length === 2 && E.dialogs[1].boxes.year.value === "1999", "...and the form comes back with what was typed still in it");
    ok(E.calls.filter((c) => c[1] && c[1].values).every((c) => c[1].values.year === 1999), "...and Save again sends it again");
  }
  {
    const E = load({ server: { "/api/edit/item/101": err("That item isn't in Plex") } });
    await E.E.open("101");
    ok(E.dialogs.length === 0 && E.toasts[0] === "Couldn't open Edit Info: That item isn't in Plex", "an item the server can't find: no form, and it says why");
    const N = load({ owner: false, server: { "/api/edit/item/101": song() } });
    await N.E.open("101");
    ok(N.calls.length === 0, "not the owner: the server isn't even asked");
  }

  {
    const E = load({ server: { "/api/edit/item/101": song(), "/api/edit/item/100": { ...song(), kind: "album", ratingKey: "100" } } });
    E.script.push((d) => { d.boxes.year.value = "1980"; d.parts["[data-editalbum]"].onclick(); d.closed = true; });
    await E.E.open("101");
    ok(E.dialogs.length === 1 && /Save or Cancel this song's changes first/.test(E.toasts[0]), "Edit This Album with the song's changes unsaved: refused, and it says why");
    const F = load({ server: { "/api/edit/item/101": song(), "/api/edit/item/100": { ...song(), kind: "album", ratingKey: "100" } } });
    F.script.push((d) => { d.parts["[data-editalbum]"].onclick(); }, (d) => { d.closed = true; });
    await F.E.open("101");
    ok(F.dialogs.length === 2 && F.dialogs[1].title === "Edit Album", "...with nothing changed: the album's own editor opens");
  }

  console.log("After a save");
  {
    const E = load({ server: { "/api/edit/item/101": (b) => (b ? { changed: [] } : song()) } });
    E.script.push(() => {});
    await E.E.open("101");
    ok(E.toasts.at(-1) === "Nothing to change: Plex has all of that already", "Plex had it all already: says so");
    const F = load({ server: { "/api/edit/item/101": (b) => (b ? { changed: ["a", "b", "c"], notApplied: [{ label: "Year", to: 2004, got: 2003 }] } : song()) } });
    F.script.push((d) => { d.boxes.year.value = "2004"; }, () => {});
    await F.E.open("101");
    ok(F.toasts.at(-1).startsWith("Saved to Plex: 2 changes; 1 Plex kept as it was"), "some changes Plex wouldn't take: counted apart from those it did");
    ok(F.dialogs.at(-1).title === "Plex Kept What It Had" && /asked for “2004”, still “2003”/.test(F.dialogs.at(-1).html), "...and each is listed, asked for and got");
    const L = load({ server: { "/api/edit/item/101": (b) => (b ? { changed: ["year"], notLocked: [{ label: "Year" }] } : song()) } });
    L.script.push((d) => { d.boxes.year.value = "2004"; });
    await L.E.open("101");
    ok(/Saved to Plex: 1 change ✓ · Plex won't keep a lock on Year, so its next refresh may change it again/.test(L.toasts.at(-1)),
      "a field Plex won't keep locked: said with the save");
  }

  console.log("Pictures");
  {
    const { readPicture } = load().E;
    let r = await readPicture({ type: "image/gif", size: 10, name: "a.gif" }).catch((e) => e);
    ok(r instanceof Error && /JPEG, PNG or WebP/.test(r.message), "a GIF is refused: only JPEG, PNG or WebP");
    r = await readPicture({ type: "image/png", size: 8 * 1024 * 1024 + 1, name: "big.png" }).catch((e) => e);
    ok(r instanceof Error && /bigger than 8 MB/.test(r.message), "a picture over 8 MB is refused");
    r = await readPicture({ type: "image/jpeg", size: 8 * 1024 * 1024, name: "ok.jpg" });
    ok(r.data === "QUJD" && r.type === "image/jpeg" && r.preview.startsWith("data:image/jpeg"), "a JPEG of 8 MB is taken: just its data is sent, with its type");
  }

  console.log("Look Up");
  const prov = { providers: [{ id: "mb", name: "MusicBrainz", kinds: ["song", "album", "artist"], on: true, ready: true, desc: "" },
    { id: "lf", name: "Last.fm", kinds: ["song"], on: true, ready: false, desc: "" },
    { id: "dc", name: "Discogs", kinds: ["song", "album"], on: false, ready: true, desc: "" },
    { id: "ad", name: "AudioDB", kinds: ["artist"], on: true, ready: true, desc: "" }] };
  {
    const match = { provider: "mb", id: "m1", providerName: "MusicBrainz", title: "Song",
      fields: { year: 1998, title: "Song (Live)", added: "1990-01-01", genres: ["Rock"] }, image: "http://x/c.jpg" };
    const E = load({ server: { "/api/edit/item/101": song(), "/api/edit/providers": prov,
      "/api/edit/lookup/101": { matches: [match], errors: [{ name: "Discogs", error: "too slow" }] } } });
    E.script.push((d) => { d.boxes.title.value = "Song (Live)"; d.parts["[data-look]"].onclick(); });   // Look Up… from the form
    let shownAfter = "";
    E.script.push(async (d) => {
      d.qs.find((x) => x.dataset.q === "artist").value = "  Her  ";
      await d.parts["[data-search]"].onclick();
      shownAfter = d.parts["[data-results]"].innerHTML;
      d.found.useall[0].onclick();                                    // Use All Of This
      d.found.useart[0].onclick();                                    // Use This Picture
      d.closed = true;                                                // Back To Editor
    });
    E.script.push(() => {});                                          // the form again: Save
    await E.E.open("101");
    const look = E.dialogs[1];
    ok(look.ps.map((p) => p.dataset.p).join() === "mb,lf,dc", "only the providers for songs are offered");
    ok(look.ps.find((p) => p.dataset.p === "lf").disabled && !look.ps.find((p) => p.dataset.p === "dc").checked,
      "one not set up can't be ticked; one turned off in Settings starts unticked");
    ok(look.qs.find((x) => x.dataset.q === "title").value === "Song (Live)", "the search starts from what's typed in the form, not what Plex had");
    const q = E.calls.find((c) => c[0] === "/api/edit/lookup/101");
    // (Last.fm, ticked but not set up, goes too: a disabled box keeps its tick; the server asks only the ready ones)
    ok(q && q[1].providers.includes("mb") && !q[1].providers.includes("dc") && q[1].query.artist === "Her", "Search: asks the ticked providers, not the unticked, with the words trimmed");
    ok(/Discogs: too slow/.test(shownAfter) && /data-useall="0"/.test(shownAfter), "a provider that failed is said, beside the others' matches");
    const save = E.calls.find((c) => c[1] && c[1].values)[1];
    ok(save.values.year === 1998 && JSON.stringify(save.values.genres) === '["Rock"]', "Use All Of This: the match's values go into the form and are saved");
    ok(!("added" in save.values) && save.values.title === "Song (Live)", "...but not a field that can't be edited (when it was added)");
    ok(save.arts.thumb && save.arts.thumb.url === "http://x/c.jpg" && !("data" in save.arts.thumb), "Use This Picture: the picture's address is sent, not a file");
  }
  {
    const E = load({ server: { "/api/edit/item/101": song(), "/api/edit/providers": prov } });
    E.script.push((d) => { d.parts["[data-look]"].onclick(); });
    E.script.push(async (d) => { d.ps.forEach((p) => (p.checked = false)); await d.parts["[data-search]"].onclick(); d.closed = true; });
    await E.E.open("101");
    ok(!E.calls.some((c) => c[0] === "/api/edit/lookup/101") && E.toasts.includes("Tick at least one provider"), "no provider ticked: nobody's asked, and it says so");
  }
  // what a Look Up asks for, by kind (album: its title is the album; artist: its title is the artist)
  for (const [kind, vals, want] of [["album", { title: "LP", albumArtist: "Her" }, { album: "LP", artist: "Her" }], ["artist", { title: "Her" }, { artist: "Her" }]]) {
    const st = { kind, ratingKey: "100", fields: [{ key: "title", label: "Title", type: "text" }], locked: {}, values: vals };
    const E = load({ server: { "/api/edit/item/100": st, "/api/edit/providers": prov, "/api/edit/lookup/100": { matches: [] } } });
    E.script.push((d) => { d.parts["[data-look]"].onclick(); }, (d) => { d.closed = true; });
    await E.E.open("100");
    const qs = Object.fromEntries(E.dialogs[1].qs.map((x) => [x.dataset.q, x.value]));
    ok(JSON.stringify(qs) === JSON.stringify(want), `${kind}: the look-up boxes are filled from the ${kind}'s own name${kind === "album" ? " and its artist" : ""}`);
  }

  console.log("Fix the whole album");
  const albumSt = { kind: "album", ratingKey: "100", fields: [{ key: "title", label: "Title", type: "text" }], locked: {}, values: { title: "LP" } };
  const albumMatch = { provider: "mb", id: "m1", providerName: "MusicBrainz", title: "LP", fields: { year: 2001 }, image: "http://x/c.jpg" };
  const items = [{ ratingKey: 100, label: "LP", what: "album", changes: [{ label: "Year", from: null, to: 2001 }] },
    { ratingKey: 201, label: "Track 1", what: "song", changes: [{ label: "Title", from: "t1", to: "T1" }] },
    { ratingKey: 202, label: "Track 2", what: "song", changes: [{ label: "Title", from: "t2", to: "T2" }] }];
  const toBulk = (E) => {
    E.script.push((d) => { d.parts["[data-bulkstart]"].onclick(); });       // Fix The Whole Album… (searches straight away)
    E.script.push(async (d) => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); d.found.bulk[0].onclick(); });   // "Fix The Whole Album With This…"
  };
  {
    const E = load({ server: { "/api/edit/item/100": albumSt, "/api/edit/providers": prov, "/api/edit/lookup/100": { matches: [albumMatch] },
      "/api/edit/bulk/100": (b) => (b.apply ? { saved: [{ changed: ["year"] }], failed: [{ ratingKey: "202", error: "Plex said no" }] } : { providerName: "MusicBrainz", items }) } });
    toBulk(E);
    E.script.push((d) => { d.ticks[1].checked = false; });        // the whole-album list: untick Track 1, Apply
    E.script.push(() => {});                                      // what wasn't made
    await E.E.open("100");
    const pv = E.calls.find((c) => c[0] === "/api/edit/bulk/100" && !c[1].apply);
    ok(pv && pv[1].matchId === "m1" && pv[1].art === "http://x/c.jpg" && pv[1].tracks === true, "the chosen match is worked out for the album and its songs, picture too");
    const ap = E.calls.find((c) => c[0] === "/api/edit/bulk/100" && c[1].apply);
    ok(ap && ap[1].apply.map((x) => x.ratingKey).join() === "100,202", "Apply: only the ticked changes are sent");
    const last = E.dialogs.at(-1);
    ok(last.title === "Some Changes Weren't Made" && /<dt>Track 2<\/dt><dd>Plex said no<\/dd>/.test(last.html),
      "one that failed is named (found by its key) with Plex's reason, not hidden under a success");
    ok(E.toasts.includes("Saved to Plex: 1 change; 1 change couldn't be made"), "...and the toast counts what was made and what wasn't");
  }
  {
    const E = load({ server: { "/api/edit/item/100": albumSt, "/api/edit/providers": prov, "/api/edit/lookup/100": { matches: [albumMatch] },
      "/api/edit/bulk/100": (b) => (b.apply ? {} : { providerName: "MusicBrainz", items }) } });
    toBulk(E);
    E.script.push((d) => { d.ticks.forEach((t) => (t.checked = false)); });   // untick everything, Apply
    E.script.push((d) => { d.closed = true; });                               // back on the form: Cancel
    await E.E.open("100");
    ok(!E.calls.some((c) => c[1]?.apply) && E.toasts.includes("Nothing was ticked") && E.dialogs.at(-1).title === "Edit Album",
      "nothing ticked: nothing applied, it says so, and it's back on the album's form");
  }
  {
    const E = load({ server: { "/api/edit/item/100": albumSt, "/api/edit/providers": prov, "/api/edit/lookup/100": { matches: [albumMatch] },
      "/api/edit/bulk/100": { providerName: "MusicBrainz", items: [] } } });
    toBulk(E);
    E.script.push(() => {}, (d) => { d.closed = true; });
    await E.E.open("100");
    ok(E.dialogs.some((d) => /MusicBrainz agrees with Plex: there's nothing to change/.test(d.html)) && !E.calls.some((c) => c[1]?.apply),
      "the match agrees with Plex already: says so, nothing applied");
  }

  console.log("Settings › Information Providers");
  {
    const prov = { providers: [{ id: "mb", name: "MusicBrainz", desc: "", ready: true, on: true },
      { id: "lf", name: "Last.fm", desc: "", key: "api key", ready: true, hasKey: true, on: false },
      { id: "dc", name: "Discogs", desc: "", key: "token", ready: false, on: false }] };
    const E = load({ server: { "/api/edit/providers": (b) => prov } });
    const cards = {
      mb: { use: { checked: true }, key: null }, lf: { use: { checked: true }, key: { value: "  newkey  " } }, dc: { use: { checked: false }, key: { value: "   " } },
    };
    E.script.push((d) => {
      d.body.querySelectorAll = (q) => (q === "[data-pid]" ? Object.entries(cards).map(([pid, c]) => ({ dataset: { pid },
        querySelector: (s) => (s === ".ei-key" ? c.key : s === ".ei-use" ? c.use : null) })) : []);
    });
    await E.E.providersDialog();
    const sent = E.calls.find((c) => c[1]);
    ok(sent && JSON.stringify(sent[1].keys) === '{"lf":"newkey"}', "a key pasted is sent trimmed; an empty or blank box sends nothing (a saved key isn't wiped)");
    ok(sent && sent[1].on.join() === "mb,lf", "the ticked providers are the ones used in Look Up");
    ok(!/value="/.test(E.dialogs[0].html.match(/<input class="ei-key"[^>]*>/)[0]), "a saved key is never put back on the page");
  }

  console.log(fails ? `\n${fails} failed` : "\nall good");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL " + e.stack); process.exit(1); });
