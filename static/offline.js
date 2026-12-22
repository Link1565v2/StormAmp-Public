"use strict";
// Downloads for offline playback, kept in this browser (IndexedDB): each track's audio,
// loudness info and lyrics, album artwork, and the downloaded playlists and albums.
// Plays counted while offline are kept here too and sent to Plex once it's reachable.
// Separately, the "ahead" store holds the next few tracks of the play queue, fetched while
// online so they keep playing through a dead zone (like Plexamp); see ahead().
// In the Android app the audio files are kept by the app instead (its player plays them,
// in the car too): the rest (lists, artwork, lyrics) is kept here as usual.
// Also kept: the playlists, and each one's tracks as last opened with a connection, so with
// no connection every playlist is still listed, each with the tracks that are downloaded.
// Books (books.js) download here too: an audiobook as a list of kind "book" (its audio files
// as its tracks, and the book itself as /api/books/item had it, to play it with no
// connection), and its ebook (EPUB or PDF) in the "ebooks" store. Where someone's up to in a
// book while there's no connection is kept in "places" and sent once there is (with when it
// was, so Audiobookshelf keeps it only if nothing newer came from another device).
const Offline = (() => {
  // (the Android app's, or the Windows app's (StormAmpPC, 2026-11-13): the same calls; the Windows one's files
  // play from /__pc/dl/<rk>, which the app answers from the download folder)
  const App = window.PlaylistsApp?.saveTrack ? window.PlaylistsApp : window.StormAmpPC?.saveTrack ? window.StormAmpPC : null;
  const have = new Set();       // ratingKeys downloaded
  // The songs THIS address asked the app to fetch (review 5 Dec 2026). The app's folder is one for every address
  // the server has had; the records here go by address. A file with no record is only deleted if it's one of these:
  // another address's downloads were deleted without a word, after the first download at a new address.
  const MINE_KEY = "ppe.dlMine", MINE_MAX = 30000;
  const mine = new Set();
  try { for (const k of JSON.parse(localStorage.getItem(MINE_KEY) || "[]")) mine.add(String(k)); } catch {}
  function mineAdd(rks) {
    const n = mine.size;
    for (const rk of rks) mine.add(String(rk));
    if (mine.size === n) return;
    try { localStorage.setItem(MINE_KEY, JSON.stringify([...mine].slice(-MINE_MAX))); } catch {}
  }
  let lists = [];               // {id, title, kind: "playlist"|"album", ref, tracks, savedAt}
  const jobs = new Map();       // list id -> {done, total, failed, ctrl}
  const artUrls = new Map();    // albumKey -> object URL
  let dbp = null, chain = Promise.resolve();
  const listeners = [];
  const changed = () => { clearTimeout(soonT); soonT = 0; lastChanged = Date.now(); listeners.forEach((f) => f()); };
  // progress (a track done, part of one come): at most twice a second, as each redraws the
  // playlists, the download buttons and Activity
  let soonT = 0, lastChanged = 0;
  const changedSoon = () => { if (!soonT) soonT = setTimeout(changed, Math.max(0, 500 - (Date.now() - lastChanged))); };

  // <storage-lost>
  // This browser's storage given out (2026-11-24, the iPhone, "Sometimes": "An internal error was encountered
  // in the Indexed Database server" 30 s into a song, then "The database connection is closing" for every call
  // until the page was reloaded, and the song's copy went silent with its clock still running). The connection's
  // let go so the next call opens it afresh, and whoever asked (player.js, the copies playing then) is told,
  // at most once in 10 s
  const lostFns = [];
  let dbNow = null, lostLast = 0;
  const brokeDb = (e) => e?.name === "UnknownError" || (e?.name === "InvalidStateError" && /clos/i.test(e?.message || ""));
  function storageLost(why) {
    const had = !!dbp;
    dbp = null;
    if (dbNow) { try { dbNow.close(); } catch {} dbNow = null; }
    if (!had) return;                       // (already let go: told once)
    if (typeof dlog === "function") dlog(`storage given out (${why}): opened again next time`);
    if (Date.now() - lostLast < 10000) return;
    lostLast = Date.now();
    for (const f of lostFns) { try { f(why); } catch {} }
  }
  function db() {
    if (!dbp) dbp = new Promise((res, rej) => {
      const r = indexedDB.open("ppe-offline", 6);
      r.onupgradeneeded = (ev) => {
        const d = r.result;
        if (ev.oldVersion < 1) {
          d.createObjectStore("tracks", { keyPath: "rk" });
          d.createObjectStore("lists", { keyPath: "id" });
          d.createObjectStore("art", { keyPath: "key" });
          d.createObjectStore("plays", { autoIncrement: true });
        }
        if (ev.oldVersion < 2) d.createObjectStore("ahead", { keyPath: "rk" });
        if (ev.oldVersion < 3) d.createObjectStore("kept", { keyPath: "key" });
        if (ev.oldVersion < 4) { d.createObjectStore("ebooks", { keyPath: "id" }); d.createObjectStore("places", { keyPath: "key" }); }
        if (ev.oldVersion < 5) d.createObjectStore("queue", { keyPath: "id" });
        if (ev.oldVersion < 6) d.createObjectStore("raw", { keyPath: "key" });   // an iPhone's copies, as raw data (keepRaw)
      };
      r.onsuccess = () => {
        // a newer version of the page (another tab) needs to upgrade it: let go
        r.result.onversionchange = () => { r.result.close(); dbp = null; dbNow = null; };
        // (closed by the browser, not by the page: its storage given out)
        const d = r.result;
        d.onclose = () => { if (dbNow === d) storageLost("closed by the browser"); };
        dbNow = d;
        res(r.result);
      };
      r.onerror = () => rej(r.error);
      // an older page in another tab holds it open: don't wait for ever (the page would
      // stop at Connecting); downloads are unavailable until it's closed, then work again
      r.onblocked = () => setTimeout(() => rej(new Error("An older StormAmp page in another tab is using the downloads: close it")), 3000);
      setTimeout(() => rej(new Error("The browser's storage for downloads didn't open")), 10000);  // nor for anything else
    });
    dbp.catch(() => { dbp = null; });  // try again next time
    return dbp;
  }
  const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => { if (brokeDb(r.error)) storageLost(r.error.name); rej(r.error); }; });
  // (a connection that's closing: opened afresh and tried once more)
  const os = async (name, mode = "readonly") => {
    const d = await db();
    try { return d.transaction(name, mode).objectStore(name); }
    catch (e) { if (!brokeDb(e)) throw e; storageLost(e.name); return (await db()).transaction(name, mode).objectStore(name); }
  };
  const get = async (name, key) => req((await os(name)).get(key));
  const put = async (name, val) => req((await os(name, "readwrite")).put(val));
  const del = async (name, key) => req((await os(name, "readwrite")).delete(key));
  const all = async (name) => req((await os(name)).getAll());
  const keys = async (name) => req((await os(name)).getAllKeys());
  // </storage-lost>

  // An iPhone's or iPad's browser can't seek in FLAC (player.js APPLE): copies kept ahead as FLAC
  // (from before it got Apple Lossless) are let go, to be fetched again; a downloaded FLAC is
  // passed over while online, for the stream (Apple Lossless), and played as it is offline
  const appleDev = !App && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
  const isFlac = (r) => /flac/i.test(r?.type || "");
  // Who can download (2026-11-20): the apps, and an iPhone or iPad with StormAmp on its Home Screen (there's no
  // iPhone app, so that is the app there). Any other web browser can't: playlists, albums, songs and books
  // aren't offered there and nothing new is fetched. What such a browser already has stays, plays and can be
  // removed (never added to or brought up to date). The songs kept ahead of the queue are as before, everywhere.
  const installed = () => { try { return navigator.standalone === true || matchMedia("(display-mode: standalone)").matches; } catch { return false; } };
  // (either app, even one too old to keep the files itself: as it was)
  const can = !!App || !!window.PlaylistsApp || !!window.StormAmpPC || (appleDev && installed());

  // (2026-11-11, an iPhone: Safari keeps a stored Blob as a file of its own beside the database, and lost
  // some: the record still there, reading its sound failing (NotFoundError). So there a copy's sound is
  // kept as raw data (an ArrayBuffer, which Safari keeps in the database itself), in the "raw" store
  // ("tracks:rk" / "ahead:rk"), out of the track's record so that reading or updating its details doesn't
  // read 30 MB too. A record marked raw has no blob; older ones keep theirs until they're read (moved over then).)
  const rawKey = (store, rk) => `${store}:${rk}`;
  // <raw-pieces>
  // (2026-12-03, the iPhone reloading itself: a 228 MB song was held whole in the page twice over - the download,
  // then its ArrayBuffer - and written as one value, which Safari's storage copied again and gave out on. Now the
  // sound is written as it comes, in RAW_PIECE pieces ("tracks:rk#0000", "#0001", ...; the record says how many),
  // so neither the page nor the storage ever holds more than a piece of it while it's kept. Copies from before,
  // one whole value at "tracks:rk", still play.)
  const RAW_PIECE = 8 * 1048576;
  const pieceKey = (store, rk, i) => `${rawKey(store, rk)}#${String(i).padStart(4, "0")}`;
  const pieceRange = (store, rk, from = 0) => IDBKeyRange.bound(pieceKey(store, rk, from), `${rawKey(store, rk)}#\uffff`);
  const delRaw = async (store, rk) => {
    await del("raw", rawKey(store, rk)).catch(() => {});
    await del("raw", pieceRange(store, rk)).catch(() => {});
  };
  const delT = async (store, rk) => { await del(store, rk); if (appleDev) await delRaw(store, rk); };
  // Write a sound in pieces as its chunks come (`chunks`: an async iterable of Uint8Arrays); its piece count. A
  // failure part way lets go of the pieces written.
  async function keepRawFrom(store, rk, chunks) {
    let n = 0, buf = new Uint8Array(RAW_PIECE), at = 0;
    const flush = async () => { await put("raw", { key: pieceKey(store, rk, n++), buf: at === RAW_PIECE ? buf.buffer : buf.slice(0, at).buffer }); buf = new Uint8Array(RAW_PIECE); at = 0; };
    try {
      for await (const c of chunks) {
        for (let o = 0; o < c.length;) {
          const k = Math.min(RAW_PIECE - at, c.length - o);
          buf.set(c.subarray(o, o + k), at); at += k; o += k;
          if (at === RAW_PIECE) await flush();
        }
      }
      if (at || !n) await flush();
    } catch (e) {
      del("raw", pieceRange(store, rk)).catch(() => {});
      throw e;
    }
    return n;
  }
  // once the record says `n` pieces: an older copy's extra pieces, or the whole value it was kept as, let go
  const tidyRaw = (store, rk, n) => {
    del("raw", pieceRange(store, rk, n)).catch(() => {});
    del("raw", rawKey(store, rk)).catch(() => {});
  };
  // a Blob's chunks, a piece at a time (moving an older copy over)
  async function* blobChunks(blob) {
    for (let a = 0; a < blob.size; a += RAW_PIECE) yield new Uint8Array(await blob.slice(a, a + RAW_PIECE).arrayBuffer());
  }
  // a response body's chunks as they come
  async function* bodyChunks(r) {
    const reader = r.body.getReader();
    let ended = false;
    try { for (;;) { const { done, value } = await reader.read(); if (done) { ended = true; return; } yield value; } }
    // (given up part-way - storing a piece failed: the download is cancelled too, not left open. Audit 4 Dec)
    finally { if (!ended) reader.cancel().catch(() => {}); try { reader.releaseLock(); } catch {} }
  }
  const keepRaw = (store, rk, blob) => keepRawFrom(store, rk, blobChunks(blob));
  // a stored track's sound as a Blob (in memory, from the raw data, on an iPhone), or null
  async function sound(store, r) {
    if (!r) return null;
    if (!r.raw) return r.blob || null;
    if (r.pieces) {
      const parts = [];
      for (let i = 0; i < r.pieces; i++) {
        const x = await get("raw", pieceKey(store, r.rk, i));
        if (!x?.buf) throw new DOMException(`piece ${i + 1} of its raw data is missing`, "NotFoundError");
        parts.push(new Blob([x.buf]));                 // (each piece let go as a Blob of its own)
      }
      return new Blob(parts, { type: r.type || "" });
    }
    const x = await get("raw", rawKey(store, r.rk));
    if (!x?.buf) throw new DOMException("its raw data is missing", "NotFoundError");
    return new Blob([x.buf], { type: r.type || "" });
  }
  // </raw-pieces>
  async function init() {
    try {
      for (const k of await keys("tracks")) have.add(k);
      if (appleDev) {
        for (const r of await all("ahead")) { if (isFlac(r)) await delT("ahead", r.rk).catch(() => {}); else aheadHave.add(r.rk); }
      } else for (const k of await keys("ahead")) aheadHave.add(k);
      // (raw data whose record is gone, say a page closed between the two writes: deleted)
      if (appleDev) for (const k of await keys("raw").catch(() => [])) {
        const [store, rk] = [String(k).split(":")[0], String(k).slice(String(k).indexOf(":") + 1).replace(/#\d+$/, "")];   // (a piece: "#0003")
        if (!(store === "tracks" ? have : aheadHave).has(rk)) await del("raw", k).catch(() => {});
      }
      for (const r of await all("kept")) keptRks.set(r.key, r.tracks.map((t) => t.ratingKey));
      lists = (await all("lists")).sort((a, b) => a.title.localeCompare(b.title));
      if (App) {
        // the app's files and the records here must agree: a record whose file is gone is
        // dropped (fetched again by Update download), a file with no record is deleted
        // (the Windows app, in a folder of the person's own from before it kept a list: only the songs there are
        // records of here become its downloads, never another file there, follow-up audit 2026-11-20)
        // (only songs whose download finished - a record here that says its quality - not every song of a saved
        // playlist, nor a record made up for a file found there (1.0.17 did, with no quality): either could name
        // a file of the person's own, third follow-up audit 2026-11-21)
        // (Windows app 1.0.18 only, which asks to be told: the app since keeps its own index and needs nothing
        // from here - the download folder is StormAmp's own, 2026-11-21)
        if (App.claimDownloads) {
          const records = await all("tracks").catch(() => all("tracks"));
          App.claimDownloads(JSON.stringify(records.filter((r) => r && r.inApp && r.quality).map((r) => r.rk)));
        }
        // (nothing at all recorded here: this address has never kept a download - the server's address was changed
        // in the app (the records go by address, the folder doesn't), or the page's storage was lost. The files
        // there aren't strays then, and every download was deleted without a word: audit 4 Dec. They're left
        // alone; going back to the address they were kept under shows them again)
        // (review 5 Dec 2026: that only held until the first download at the new address. Now by `mine`, above)
        mineAdd(have);
        const files = new Set(JSON.parse(App.savedTracks()));
        for (const rk of [...have]) if (!files.has(rk)) { have.delete(rk); await delT("tracks", rk); }
        // a file with no record: the app fetched it while these screens were closed (it carries on
        // in the background): kept if a downloaded playlist or album has it, else deleted
        const listed = new Set(lists.flatMap((l) => l.tracks.map((t) => t.ratingKey)));
        const sizes = App.savedSizes ? JSON.parse(App.savedSizes()) : {};
        const adopted = [];
        for (const rk of files) {
          if (have.has(rk)) continue;
          if (!listed.has(rk)) { if (mine.has(String(rk))) App.deleteTrack(rk); continue; }
          await put("tracks", { rk, inApp: true, size: sizes[rk] || 0, quality: null, info: null, lyrics: null, savedAt: Date.now() });
          have.add(rk);
          adopted.push(rk);
        }
        if (adopted.length) fillIn(adopted);
        tellApp();
      }
    } catch (e) { console.warn("Downloads unavailable:", e); }
    forServer();
    changed();
  }
  // ---- kept: the playlists and their tracks as last seen with a connection (each person's own)
  const keptRks = new Map();    // "uid:playlist id" -> ratingKeys
  const uid = () => { try { return localStorage.getItem("ppe.uid") || "owner"; } catch { return "owner"; } };
  // ---- downloads from another Plex server (2026-11-20)
  // A song is known by Plex's number for it, and another Plex server uses the same numbers for other songs. So
  // once the app is on a different Plex server, a song downloaded from the one before could play in place of a
  // different song with the same number. This device's downloads are marked with the server they're from
  // ("ppe.dlServer"; app.js setUser keeps the one in use in "ppe.server"), and while that isn't the one in use
  // they're set aside: not listed, not played, not counted - and not deleted, so going back to that server has
  // them again. Until they're removed (Settings > Old Downloads) nothing new of Plex's is downloaded: it would be
  // kept under the same numbers. Books are Audiobookshelf's and music on the phone is the phone's: both stay.
  const hidHave = new Set();    // ratingKeys set aside
  let hidLists = [];            // their playlists and albums
  const plexKey = (rk) => /^\d+$/.test(String(rk));
  const plexList = (l) => l.kind !== "book" && l.kind !== "phone";
  const srvNow = () => { try { return localStorage.getItem("ppe.server") || ""; } catch { return ""; } };
  const aside = () => hidLists.length > 0 || hidHave.size > 0;
  function forServer(now) {
    now = now || srvNow();
    if (!now) return;
    for (const rk of hidHave) have.add(rk);
    hidHave.clear();
    if (hidLists.length) { lists = lists.concat(hidLists).sort((a, b) => a.title.localeCompare(b.title)); hidLists = []; }
    let from = "";
    try { from = localStorage.getItem("ppe.dlServer") || ""; } catch {}
    // (none marked yet, or nothing of Plex's here: they're this server's)
    if (!from || !([...have].some(plexKey) || lists.some(plexList))) {
      try { localStorage.setItem("ppe.dlServer", now); } catch {}
      from = now;
    }
    if (from !== now) {
      for (const rk of [...have]) if (plexKey(rk)) { have.delete(rk); hidHave.add(rk); }
      hidLists = lists.filter(plexList);
      lists = lists.filter((l) => !plexList(l));
      // (asked once for this server, a moment after the app's up: app.js askOldDownloads)
      if (aside() && typeof askOldDownloads === "function") setTimeout(askOldDownloads, 2500);
    }
    tellApp();
    changed();
  }
  // A downloaded book as whoever's listening sees it (2026-11-20). Downloads are the device's, for everyone on it,
  // but the copy of the book kept with one says where one person was up to (whoever last opened it with a
  // connection: "by"). With no connection someone else got that: their Resume started from the other person's
  // place, and it showed as finished if the other had finished it. For anyone else it's a book not started; where
  // they got to themselves with no connection (the "places" store, each person's own) still counts, whenever it was.
  const theirs = (l) => !l || !l.by || l.by === uid() ? l
    : { ...l, bookAt: 0, book: { ...l.book, at: 0, progress: 0, finished: false, ebookProgress: 0, ebookAt: "" } };

  // the downloaded playlists and albums, for the car (not books: the car would start them at
  // the top of a file, not where they're up to)
  // (not a Phone Playlist's: the car has those as the phone's own, and its name stays out of the rest)
  function tellApp() {
    // (the phone app's own player plays a downloaded file by its number: told which are set aside, forServer)
    try { if (App?.setAside) App.setAside(JSON.stringify([...hidHave])); } catch {}
    if (App) App.setDownloadLists(JSON.stringify(lists.filter((l) => l.kind !== "book" && l.kind !== "phone").map((l) => ({ id: l.id, title: l.title, kind: l.kind, tracks: l.tracks }))));
  }

  // (those kept above: their loudness info and lyrics, when there's a connection)
  async function fillIn(rks) {
    for (const rk of rks) {
      const info = await api(`/api/track/${rk}`).catch(() => null);
      if (!info) continue;
      const lyrics = info.lyrics ? await api(lyricsUrl(rk, info)).catch(() => null) : null;
      try { const r = await get("tracks", rk); if (r) await put("tracks", { ...r, info, lyrics }); } catch {}
    }
  }

  // The app fetches one track's audio into its own storage; resolves with its size.
  // Errors are named as the browser's would be (AbortError, QuotaExceededError).
  // `queued`: it was handed over already, with the rest of the playlist (App.saveTracks).
  async function appSave(rk, quality, signal, queued = false) {
    mineAdd([rk]);
    if (!queued) App.saveTrack(rk, appQuality(quality));
    for (;;) {
      await new Promise((r) => setTimeout(r, 300));
      if (signal?.aborted) App.cancelSave(rk);
      const s = App.saveStatus(rk);
      if (s === "running") continue;
      if (s.startsWith("done:")) return Number(s.slice(5));
      const [, name, ...msg] = s.split(":");
      const e = new Error(s ? msg.join(":") : "the app lost track of it");
      e.name = s ? name : "Error";
      throw e;
    }
  }

  // A track the app has saved: its details, lyrics and record here.
  async function keepAppTrack(t, quality, size, store = "tracks") {
    const info = await api(`/api/track/${t.ratingKey}`).catch(() => null);
    const lyrics = info?.lyrics ? await api(lyricsUrl(t.ratingKey, info)).catch(() => null) : null;
    await put(store, { rk: t.ratingKey, inApp: true, size, quality, info, lyrics, savedAt: Date.now() });
    have.add(t.ratingKey);
  }

  // A pause between looks at the app's downloads, cut short when the page is shown again:
  // while it's hidden (screen off, app in the background) the browser holds timers back.
  const wakers = new Set();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) for (const w of [...wakers]) w(); });
  const appTick = () => new Promise((res) => {
    const done = () => { clearTimeout(id); wakers.delete(done); res(); };
    const id = setTimeout(done, 300);
    wakers.add(done);
  });

  // A whole list's tracks handed to the app at once (App.saveTracks), so it carries on with the
  // screen off or the app in the background (it retries a dropped one itself). Each look asks
  // after every one still to come, so the count here keeps up with the app's notification,
  // and a page that was held back catches up at once. Returns whether storage ran out.
  async function appBatch(todo, quality, job) {
    mineAdd(todo.map((t) => t.ratingKey));
    App.saveTracks(JSON.stringify(todo.map((t) => t.ratingKey)), appQuality(quality));
    const left = new Map(todo.map((t) => [t.ratingKey, t]));
    let full = false, stopping = false;
    const stopRest = () => {
      stopping = true;
      if (App.cancelSaves) App.cancelSaves(JSON.stringify([...left.keys()]));
      else for (const rk of left.keys()) App.cancelSave(rk);
    };
    // (the app's answers for all still to come: in one call where it can; an older app, one each)
    const answers = () => {
      if (App.saveStatuses) { try { return Object.entries(JSON.parse(App.saveStatuses(JSON.stringify([...left.keys()])))); } catch { return []; } }
      const out = [];
      for (const rk of left.keys()) { const st = App.saveStatus(rk); if (st !== "running") out.push([rk, st]); }
      return out;
    };
    while (left.size) {
      await appTick();
      if (job.ctrl.signal.aborted && !stopping) stopRest();
      const saved = [];
      let moved = false;
      for (const [rk, st] of answers()) {
        const t = left.get(rk); if (!t) continue;
        left.delete(rk);
        moved = true;
        if (st.startsWith("done:")) { job.done++; saved.push([t, Number(st.slice(5))]); continue; }
        const name = st ? st.split(":")[1] : "Error";     // ("": the app lost track of it)
        if (name === "QuotaExceededError") { full = true; if (!stopping) stopRest(); }
        else if (name !== "AbortError") job.failed++;
        else if (!stopping) { job.ctrl.abort(); stopRest(); }   // (stopped in the app: its notification's Stop)
      }
      if (moved) changedSoon();
      for (const [t, size] of saved) await keepAppTrack(t, quality, size);
    }
    return full;
  }

  // Single songs (a song's ⋮ › Download Song) are kept together as one download, "Downloaded
  // Songs" (kind "songs"): asked for while it's downloading, they're fetched straight after
  const SONGS = "songs", SONGS_MORE = "songs+";   // (SONGS_MORE: those waiting, kept in "queue")
  let songsMore = [], songsQuality = null;
  const songsEntry = (add) => {
    const tracks = (lists.find((l) => l.id === SONGS)?.tracks || []).slice();
    for (const t of add) if (!tracks.some((x) => x.ratingKey === t.ratingKey)) tracks.push(t);
    return { id: SONGS, kind: "songs", ref: SONGS, title: "Downloaded Songs", tracks };
  };

  // the record played from, and the store it's in
  async function trackAt(rk) {
    if (have.has(rk)) {
      const r = await get("tracks", rk).catch(() => null);
      if (!(appleDev && isFlac(r) && navigator.onLine && !S.offline)) return { store: "tracks", r };
    }
    aheadForServer();
    if (!aheadHave.has(rk)) return { store: null, r: null };
    const r = await get("ahead", rk).catch(() => null);
    // (each copy says which server it's from: one of another server's is never played, whenever this page was
    // opened, follow-up audit 2026-11-20)
    // (nor one from before they said: whose it is can't be known, second follow-up audit)
    if (r && (r.srv === undefined || r.srv !== srvNow())) { aheadHave.delete(rk); delT("ahead", rk).catch(() => {}); return { store: null, r: null }; }
    return { store: "ahead", r };
  }
  // The queue's fetched-ahead copies are the Plex server's they came from: another server's song with the same
  // number never plays from one (audit 2026-11-20). Let go when the server changes.
  let aheadSrv = null;
  function aheadForServer() {
    const now = srvNow();
    if (aheadSrv === null) {
      let kept = "";
      try { kept = localStorage.getItem("ppe.aheadServer") || ""; } catch {}
      aheadSrv = kept || now;
      // (said from the first time, so a page opened afresh after a switch knows the copies are the old one's)
      if (!kept && now) { try { localStorage.setItem("ppe.aheadServer", now); } catch {} }
    }
    if (!now || now === aheadSrv) return;
    aheadSrv = now;
    try { localStorage.setItem("ppe.aheadServer", now); } catch {}
    if (aheadRun) aheadRun.ctrl.abort();
    for (const rk of [...aheadHave]) { aheadHave.delete(rk); delT("ahead", rk).catch(() => {}); }
  }
  async function track(rk) { return (await trackAt(rk)).r; }

  // Fetch everything one track needs offline. Throws on failure (the caller counts it).
  // A response's body, telling `onPart` how much of it has come (0..1) when its size is known
  async function readBody(r, onPart) {
    const len = +r.headers.get("content-length") || 0;
    if (!onPart || !len || !r.body) return r.blob();
    const reader = r.body.getReader(), parts = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got += value.length;
      onPart(Math.min(1, got / len));
    }
    return new Blob(parts, { type: r.headers.get("content-type") || "" });
  }

  // ---- the server out of reach (restarting, the PC off, no connection): a download waits for
  // it rather than counting the song as failed, and carries on when it's back
  const serverUp = async (signal) => {
    try {
      const r = await Promise.race([fetch("/api/status", { cache: "no-store", signal }),
        new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 8000))]);
      return r.status < 500;
    } catch { return false; }
  };
  const SERVER_WAIT_MS = 30 * 60_000, TRIES = 6;
  const sleep = (ms, signal) => new Promise((res) => {
    const id = setTimeout(res, ms);
    signal?.addEventListener("abort", () => { clearTimeout(id); res(); }, { once: true });
  });
  // a failure worth trying again: no answer at all, or a passing one from the server
  const passing = (e) => e.name === "TypeError" || /^HTTP (5\d\d|408|429)$/.test(e.message || "");
  // One track (a browser's download), tried again when it fails for a passing reason: while the
  // server can't be reached that doesn't count as a try (up to SERVER_WAIT_MS), else up to TRIES.
  async function fetchTrackRetrying(t, quality, signal, onPart, job) {
    let tries = 0, waitedSince = 0;
    for (;;) {
      try { return await fetchTrack(t, quality, signal, "tracks", onPart); }
      catch (e) {
        if (signal?.aborted || e.name === "AbortError" || e.name === "QuotaExceededError" || !passing(e)) throw e;
        if (!(await serverUp(signal))) {
          if (!waitedSince) waitedSince = Date.now();
          job.away = true; changed();
          while (!signal?.aborted && !(await serverUp(signal)) && Date.now() - waitedSince <= SERVER_WAIT_MS) await sleep(5000, signal);
          job.away = false; changed();
          if (signal?.aborted) throw e;
          if (Date.now() - waitedSince > SERVER_WAIT_MS) throw e;
          continue;
        }
        waitedSince = 0;
        if (++tries >= TRIES) throw e;
        await sleep(Math.min(30_000, 2000 * 2 ** (tries - 1)), signal);
      }
    }
  }

  async function fetchTrack(t, quality, signal, store = "tracks", onPart = null, queued = false) {
    if (App && store === "tracks") {
      await keepAppTrack(t, quality, await appSave(t.ratingKey, quality, signal, queued), store);
      return;
    }
    const srv = srvNow();                            // (the server it's asked of: kept with the copy)
    const r = await fetch(`/api/stream/${t.ratingKey}${quality !== "original" ? `?${mp3Query(quality)}&whole=1` : origQuery() ? `?${origQuery()}` : ""}`, { signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    // <ahead-cap>
    // (2026-12-03, the iPhone reloading itself: "Sultans of Swing", 228 MB of Apple Lossless, kept ahead - held in the
    // page two or three times over while it was written, Safari's storage gave out, and it was tried again every
    // minute or so until Safari closed the page. On an iPhone or iPad a copy kept ahead is only kept up to
    // AHEAD_MAX_APPLE; a bigger song streams when it's reached, as it plays now. Downloads are never held back.)
    const size = +r.headers.get("content-length") || 0;
    if (appleDev && store === "ahead" && size > AHEAD_MAX_APPLE) {
      try { r.body?.cancel().catch(() => {}); } catch {}
      throw new DOMException(`${Math.round(size / 1e6)} MB is too big to keep ahead here: it streams`, "TooBigError");
    }
    // </ahead-cap>
    // (a connection that ends part way, say an iPhone's while it's locked, can end the body with
    // no error: a copy short of the size the server gave is not kept, but fetched again; not for
    // a compressed answer, whose size is the compressed one)
    const len = !r.headers.get("content-encoding") && +r.headers.get("content-length") || 0;
    const type = r.headers.get("content-type") || "";
    if (appleDev && r.body) {
      // (an iPhone: written in pieces as it comes, <raw-pieces>; raw data first: a record is only there once its sound is)
      let got = 0;
      const counted = (async function* () { for await (const c of bodyChunks(r)) { got += c.length; if (onPart && len) onPart(Math.min(1, got / len)); yield c; } })();
      const pieces = await keepRawFrom(store, t.ratingKey, counted);
      try {
        if (!got) throw new Error("empty file");
        if (len && got !== len) throw new TypeError(`only ${got} of ${len} bytes came`);
        const info = await api(`/api/track/${t.ratingKey}`).catch(() => null);
        const lyrics = info?.lyrics ? await api(lyricsUrl(t.ratingKey, info)).catch(() => null) : null;
        signal?.throwIfAborted();
        await put(store, { rk: t.ratingKey, raw: true, pieces, type, size: got, quality, info, lyrics, savedAt: Date.now(), srv });
      } catch (e) { del("raw", pieceRange(store, t.ratingKey)).catch(() => {}); throw e; }
      tidyRaw(store, t.ratingKey, pieces);
    } else {
      const blob = await readBody(r, onPart);
      if (!blob.size) throw new Error("empty file");
      if (len && blob.size !== len) throw new TypeError(`only ${blob.size} of ${len} bytes came`);
      const info = await api(`/api/track/${t.ratingKey}`).catch(() => null);
      const lyrics = info?.lyrics ? await api(lyricsUrl(t.ratingKey, info)).catch(() => null) : null;
      signal?.throwIfAborted();
      await put(store, { rk: t.ratingKey, blob, type: blob.type, size: blob.size, quality, info, lyrics, savedAt: Date.now(), srv });
    }
    if (store === "ahead" && srvNow() !== srv) {     // (the server changed while it was being fetched or written)
      delT("ahead", t.ratingKey).catch(() => {});
      return;
    }
    (store === "tracks" ? have : aheadHave).add(t.ratingKey);
  }

  // ---- ahead: the play queue's next tracks, kept on the device
  const aheadHave = new Set();  // ratingKeys in the "ahead" store
  let want = [], wantQuality = "original", aheadRun = null, aheadFull = false, aheadCur = null;
  const aheadFailed = new Set();  // couldn't be fetched: they stream when reached (retried after the next track change)
  // never tried again while this page is open: too big to keep ahead on an iPhone, or the storage gave out keeping it
  // (<ahead-cap>; before, the same song was fetched and the storage broken again every 30 s)
  const aheadNever = new Set();
  // (120 MB at first; 400 MB once copies were written in pieces, <raw-pieces>: playing one still reads it all into memory)
  const AHEAD_MAX_APPLE = 400e6;
  const waiters = new Map();    // rk -> [resolve] for whenAhead
  const settle = (rk) => { for (const f of waiters.get(rk) || []) f(); waiters.delete(rk); };
  // Keep exactly these tracks (the current one first, then what's next), fetching the
  // missing upcoming ones one at a time and deleting the rest. The current one is only
  // kept, not fetched (it's already playing). Downloaded tracks aren't stored twice.
  // behind: tracks just played, whose copies are kept (never fetched), for going back to them
  function ahead(tracks, quality, online, behind = []) {
    aheadForServer();
    if (tracks[0]?.ratingKey !== aheadCur) { aheadCur = tracks[0]?.ratingKey; aheadFailed.clear(); }
    want = online ? tracks.slice(1).filter((t) => t?.ratingKey && !have.has(t.ratingKey) && t.ratingKey !== aheadCur) : [];
    if (quality !== wantQuality) aheadFull = false;
    wantQuality = quality;
    const keep = new Set([...tracks, ...behind].map((t) => t?.ratingKey));  // offline: keep what's there, fetch nothing
    if (aheadRun && !want.some((t) => t.ratingKey === aheadRun.rk)) aheadRun.ctrl.abort();
    for (const rk of [...aheadHave]) if (!keep.has(rk)) { aheadHave.delete(rk); delT("ahead", rk).catch(() => {}); }
    for (const rk of [...waiters.keys()]) if (!want.some((t) => t.ratingKey === rk)) settle(rk);
    if (!aheadRun) aheadNext();
  }
  let retryTimer = null;
  function retryFailed() { clearTimeout(retryTimer); retryTimer = null; aheadFailed.clear(); if (!aheadRun) aheadNext(); }
  addEventListener("online", retryFailed);           // the phone has a connection again
  async function aheadNext() {
    const t = aheadFull ? null : want.find((x) => !aheadHave.has(x.ratingKey) && !aheadFailed.has(x.ratingKey) && !aheadNever.has(x.ratingKey));
    if (!t) {
      // no connection, or the server was away: try the failed ones again in a while
      if (!retryTimer && want.some((x) => aheadFailed.has(x.ratingKey))) retryTimer = setTimeout(retryFailed, 30000);
      return;
    }
    aheadRun = { rk: t.ratingKey, ctrl: new AbortController() };
    try { await fetchTrack(t, wantQuality, aheadRun.ctrl.signal, "ahead"); }
    catch (e) {
      if (brokeDb(e)) storageLost(e.name);   // (a transaction given out, not a request: told the same)
      if (e.name === "TooBigError" || (appleDev && e.name === "UnknownError")) aheadNever.add(t.ratingKey);
      if (e.name === "QuotaExceededError") { aheadFull = true; toast("Storage is full: can't keep more tracks ahead", 6000); }
      else if (e.name !== "AbortError") aheadFailed.add(t.ratingKey);   // skip it; it streams when it's reached
      if (e.name !== "AbortError" && typeof dlog === "function") dlog(`ahead fetch failed: "${t.local ? "a song on this device" : t.title}": ${e.name}: ${e.message}`);
    }
    settle(t.ratingKey);
    aheadRun = null;
    if (!want.some((x) => x.ratingKey === t.ratingKey)) { aheadHave.delete(t.ratingKey); delT("ahead", t.ratingKey).catch(() => {}); }
    aheadNext();
  }
  // a book's ebook, into the "ebooks" store
  async function fetchEbook(id, signal, onPart) {
    const r = await fetch(`/api/books/ebook/${encodeURIComponent(id)}`, { signal });
    if (!r.ok) throw new Error(r.status === 404 ? "Audiobookshelf has no ebook file for it" : `HTTP ${r.status}`);
    const blob = await readBody(r, onPart);
    if (!blob.size) throw new Error("empty file");
    // (a connection that ends part way, say an iPhone's while it's locked, can end the body with
    // no error: a copy short of the size the server gave is not kept, but fetched again; not for
    // a compressed answer, whose size is the compressed one)
    const len = !r.headers.get("content-encoding") && +r.headers.get("content-length") || 0;
    if (len && blob.size !== len) throw new TypeError(`only ${blob.size} of ${len} bytes came`);
    signal?.throwIfAborted();
    await put("ebooks", { id, blob, type: blob.type, size: blob.size, savedAt: Date.now() });
  }
  const ebookKind = (b) => ["epub", "pdf"].includes(b?.ebookFile?.format) ? b.ebookFile.format : null;

  async function fetchArt(albumKey) {
    if (!albumKey || (await get("art", albumKey).catch(() => null))) return;
    // (20 s at most: one that never answered left its download "finishing" for ever. The cover's fetched another time)
    const r = await fetch(`/api/thumb?a=${albumKey}&s=480`, AbortSignal.timeout ? { signal: AbortSignal.timeout(20000) } : {});
    if (r.ok) await put("art", { key: albumKey, blob: await r.blob() });
  }

  // A downloaded playlist's poster (2026-11-13), as art "pl-<id>": fetched again only when Plex's has changed
  // (its thumb's version); none (no poster in Plex), none kept
  async function fetchPoster(rec) {
    const key = "pl-" + rec.ref, v = String(rec.thumb || "").split("/").pop();
    if (!rec.thumb || !/^\d+$/.test(String(rec.ref))) return;
    const had = await get("art", key).catch(() => null);
    if (had && had.v === v) return;
    const r = await fetch(`/api/thumb?p=${rec.ref}&v=${encodeURIComponent(v)}&s=480`, AbortSignal.timeout ? { signal: AbortSignal.timeout(20000) } : {});
    if (!r.ok) return;
    await put("art", { key, blob: await r.blob(), v });
    if (artUrls.has(key)) { URL.revokeObjectURL(artUrls.get(key)); artUrls.delete(key); }
  }

  // Delete tracks, ebooks and artwork that no downloaded list uses any more.
  async function prune() {
    const used = new Set(), usedArt = new Set(), usedEb = new Set();
    const every = lists.concat(hidLists);              // (those set aside too: forServer)
    for (const l of every) for (const t of l.tracks) { used.add(t.ratingKey); if (t.albumKey) usedArt.add(t.albumKey); }
    for (const l of every) if (l.kind === "book") { usedArt.add("abs-" + l.ref); usedEb.add(l.ref); }
    for (const l of every) if (l.kind === "playlist" && l.ref) usedArt.add("pl-" + l.ref);   // (its poster)
    for (const k of await keys("ebooks").catch(() => [])) if (!usedEb.has(k)) await del("ebooks", k);
    for (const rk of [...have]) if (!used.has(rk)) { await delT("tracks", rk); have.delete(rk); App?.deleteTrack(rk); }
    for (const k of await keys("art")) if (!usedArt.has(k)) {
      await del("art", k);
      if (artUrls.has(k)) { URL.revokeObjectURL(artUrls.get(k)); artUrls.delete(k); }
    }
  }

  const self = {
    init,
    // whether this device can download (see `can`); and an iPhone or iPad that could, were StormAmp on its Home Screen
    can,
    needsInstall: appleDev && !can,
    onChange: (f) => listeners.push(f),
    // told when this browser's storage gave out (storageLost)
    onLost: (f) => lostFns.push(f),
    has: (rk) => have.has(rk),
    // whether what plays is the copy downloaded (track(): not on an iPhone online, for a FLAC)
    fromDownload: async (rk) => { if (!have.has(rk)) return false; const r = await get("tracks", rk).catch(() => null); return !!r && !(appleDev && isFlac(r) && navigator.onLine && !S.offline); },
    ahead,
    // on the device, either downloaded or kept ahead
    stored: (rk) => have.has(rk) || aheadHave.has(rk),
    // resolves once this track is kept ahead, or isn't going to be (failed, not wanted)
    whenAhead(rk) {
      if (aheadHave.has(rk) || aheadFailed.has(rk) || !want.some((t) => t.ratingKey === rk)) return Promise.resolve();
      return new Promise((res) => waiters.set(rk, [...(waiters.get(rk) || []), res]));
    },
    count: () => have.size,
    lists: () => lists,
    list: (id) => lists.find((l) => l.id === id),
    job: (id) => jobs.get(id),
    jobs: () => [...jobs].map(([id, j]) => ({ id, title: j.title, done: j.done, total: j.total, failed: j.failed, waiting: j.waiting, stopping: j.ctrl.signal.aborted, away: self.away(j), part: j.part })),
    // waiting for the server (or a connection) to come back
    away: (j) => !!j && !j.waiting && (!!j.away || !!(App && App.downloadsAway && App.downloadsAway())),
    // how far a download has got, 0..1 (tracks done, and how much of the one coming in), or null
    progress(id) {
      const j = jobs.get(id);
      return !j || j.waiting || !j.total ? (j ? 0 : null) : Math.min(1, (j.done + j.failed + j.part) / j.total);
    },
    // (2026-11-11, an iPhone: Safari playing a copy straight from where it's kept went wrong: after a page load
    // it couldn't read it at all ("not supported", 5 times that morning), or read it so that the page was held up
    // ~170 ms at a time (the visualiser stuttering) until a pause and play, and it stopped reading big ones part
    // way. So there it's read into memory first and played from that; if that read fails, as before)
    // (an iPhone's copies kept as raw data since (keepRaw) are read from that, into memory too; an older
    // one read into memory is moved over to raw data then, so Safari has no file of its own to lose)
    async url(rk) {
      const { store, r } = await trackAt(rk);
      if (r?.inApp && App?.fileUrl) return App.fileUrl(rk);   // (the Windows app's file)
      if (!r || !(r.blob || r.raw)) return null;
      if (appleDev) {
        const t0 = performance.now();
        try {
          const b = r.raw ? await sound(store, r) : new Blob([await r.blob.arrayBuffer()], { type: r.blob.type });
          if (typeof dlog === "function") dlog(`copy read into memory${r.raw ? " (raw data)" : ""}: ${(b.size / 1048576).toFixed(1)} MB in ${(performance.now() - t0).toFixed(0)} ms`);
          if (!r.raw) {
            const { blob: _, ...rest } = r;
            keepRaw(store, rk, b).then((pieces) => put(store, { ...rest, raw: true, pieces }).then(() => tidyRaw(store, rk, pieces)))
              .then(() => { if (typeof dlog === "function") dlog("copy moved over to raw data"); })
              .catch((e) => { if (typeof dlog === "function") dlog(`copy couldn't be moved to raw data (${e?.name || e})`); });
          }
          return URL.createObjectURL(b);
        } catch (e) {
          if (typeof dlog === "function") dlog(`copy couldn't be read into memory (${e?.name || e}): played as it's kept`);
          // (its file gone (NotFoundError, Safari): a track kept ahead let go, so it's fetched afresh when it's wanted
          // again, not tried and failed every time; a download is left for the Downloads page to show)
          if (e?.name === "NotFoundError") {
            const kept = aheadHave.has(rk);
            if (kept) { aheadHave.delete(rk); delT("ahead", rk).catch(() => {}); }
            if (typeof dlog === "function") dlog(`its file is gone: ${kept ? "kept-ahead copy let go, " : ""}streamed instead`);
            return null;                         // (streamed, from where it's to start, rather than failing first)
          }
          if (r.raw) return null;
        }
      }
      return URL.createObjectURL(r.blob);
    },
    // the copy itself (the phone's visualiser reads it: Safari can't always fetch a stored blob's URL)
    async blob(rk) { const { store, r } = await trackAt(rk); try { return await sound(store, r); } catch { return null; } },
    async info(rk) { return (await track(rk))?.info || undefined; },
    // bring a download's copy of the rating and play count up to date (it's what shows offline)
    async noteInfo(rk, info) {
      const store = have.has(rk) ? "tracks" : aheadHave.has(rk) ? "ahead" : null;
      if (!store || !info) return;
      try { const r = await get(store, rk); if (r) await put(store, { ...r, info: { ...(r.info || {}), ...info } }); } catch {}
    },
    // new lyrics for a kept track ("Find New Lyrics"): what it shows from now on, offline too
    async setLyrics(rk, lyrics) {
      for (const store of ["tracks", "ahead"]) {
        try {
          const r = await get(store, rk);
          if (r) await put(store, { ...r, lyrics, info: r.info && { ...r.info, lyrics: lyrics ? (lyrics.timed ? "timed" : "plain") : null } });
        } catch {}
      }
    },
    async quality(rk) { return (await track(rk))?.quality; },   // a kept copy's: "original" or its MP3 bitrate ("mp3": 320) (none: not kept)
    // stored lyrics (null = the track has none), or undefined when the track isn't downloaded
    async lyrics(rk) { const r = await track(rk); return r ? r.lyrics ?? null : undefined; },
    async artUrl(albumKey) {
      if (artUrls.has(albumKey)) return artUrls.get(albumKey);
      const r = await get("art", albumKey).catch(() => null);
      if (!r) return "";
      const u = URL.createObjectURL(r.blob);
      artUrls.set(albumKey, u);
      return u;
    },

    // Download (or bring up to date) a playlist or album: saves the track list, fetches
    // the tracks not already stored, then drops tracks no download uses any more.
    // Jobs run one at a time. quiet: one the app started by itself (a downloaded playlist that's
    // changed in Plex), so no "is downloaded" toast at the end; only trouble is said (2026-11-16).
    download(entry, quality, { quiet = false } = {}) {
      if (!can || jobs.has(entry.id)) return;          // (a web browser: none, see `can`)
      if (aside() && plexList(entry)) {
        if (!quiet) toast("This device's downloads are from the Plex server used before. Remove them first: Settings › Old Downloads", 9000);
        return;
      }
      if (entry.kind === "book") quality = "original";   // (a book's files as they are)
      const job = { done: 0, total: 0, failed: 0, part: 0, ctrl: new AbortController(), waiting: true, title: entry.title || "" };
      // (how much of the track coming in has come: shown at most 4 times a second)
      let shown = 0;
      const onPart = (f) => { job.part = f; if (Date.now() - shown > 500) { shown = Date.now(); changedSoon(); } };
      jobs.set(entry.id, job);
      changed();
      // (kept until it's done or stopped, so a page reloaded meanwhile carries on with it: resume)
      put("queue", { id: entry.id, entry, quality, quiet, at: Date.now() }).catch(() => {});
      navigator.storage?.persist?.().catch(() => {});  // ask the browser not to clear it under storage pressure
      chain = chain.then(async () => {
        if (job.ctrl.signal.aborted) return void del("queue", entry.id).catch(() => {});   // (stopped while it waited its turn: cancel)
        job.waiting = false;
        const rec = { ...entry, tracks: entry.tracks.map(stripItem), savedAt: Date.now() };
        if (rec.kind === "playlist" && rec.ref && (rec.thumb === undefined || rec.summary === undefined)) {
          // (its poster and description: as the copy kept when it was last opened, if not given)
          const k = await get("kept", `${uid()}:${rec.ref}`).catch(() => null);
          if (rec.thumb === undefined) rec.thumb = k?.thumb || null;
          if (rec.summary === undefined) rec.summary = k?.summary || "";
        }
        if (rec.kind === "book" && rec.book) rec.by = uid();     // (whose progress its copy of the book holds: theirs)
        await put("lists", rec);
        lists = lists.filter((l) => l.id !== rec.id).concat(rec).sort((a, b) => a.title.localeCompare(b.title));
        tellApp();
        const todo = rec.tracks.filter((t, i) => !have.has(t.ratingKey) && rec.tracks.findIndex((x) => x.ratingKey === t.ratingKey) === i);
        // a book's ebook (EPUB or PDF), first: it's small. Not counted in the app, whose
        // notification counts only the audio files (a missing one's in the toast at the end)
        const ebTodo = rec.kind === "book" && ebookKind(rec.book) && !(await get("ebooks", rec.ref).catch(() => null));
        const ebCounts = ebTodo && !App?.saveTracks;
        job.total = todo.length + (ebCounts ? 1 : 0);
        changed();
        let ebFull = false;
        if (ebTodo && !job.ctrl.signal.aborted) {
          try { await fetchEbook(rec.ref, job.ctrl.signal, ebCounts ? onPart : null); if (ebCounts) job.done++; }
          catch (e) { if (e.name === "QuotaExceededError") ebFull = true; else if (e.name !== "AbortError" && ebCounts) job.failed++; }
          job.part = 0;
          changed();
        }
        // the app: all of them at once (appBatch); a browser: one at a time
        const batch = !!(App?.saveTracks && todo.length);
        let full = ebFull;
        if (batch && !full && !job.ctrl.signal.aborted) full = await appBatch(todo, quality, job);
        for (const t of batch ? [] : todo) {
          if (job.ctrl.signal.aborted) break;
          job.part = 0;
          try { await fetchTrackRetrying(t, quality, job.ctrl.signal, onPart, job); job.done++; }
          catch (e) {
            if (e.name === "AbortError") break;
            if (e.name === "QuotaExceededError") { full = true; break; }
            job.failed++;
          }
          job.part = 0;
          changedSoon();
        }
        for (const k of new Set(rec.tracks.map((t) => t.albumKey))) await fetchArt(k).catch(() => {});
        if (rec.kind === "book") await fetchArt("abs-" + rec.ref).catch(() => {});
        if (rec.kind === "playlist") await fetchPoster(rec).catch(() => {});
        await prune();
        jobs.delete(rec.id);
        await del("queue", rec.id).catch(() => {});
        changed();
        const unit = rec.kind === "book" ? "file" : "track";
        const missing = rec.tracks.filter((t) => !have.has(t.ratingKey)).length
          + (rec.kind === "book" && ebookKind(rec.book) && !(await get("ebooks", rec.ref).catch(() => null)) ? 1 : 0);
        if (full) toast(`Storage is full: “${rec.title}” is missing ${plural(missing, unit)}`, 8000);
        else if (job.ctrl.signal.aborted) toast(`Download of “${rec.title}” stopped (${plural(job.done, unit)} saved)`);
        else if (quiet) { /* (kept up to date by itself: nothing to say) */ }
        else if (rec.kind === "songs") toast(missing ? `${plural(missing, "song")} couldn't be downloaded` : `Downloaded ✓ (in Downloaded Songs)`, 5000);
        else toast(missing ? `“${rec.title}” downloaded, but ${plural(missing, unit)} couldn't be` : `“${rec.title}” is downloaded ✓`, 6000);
        if (rec.id === SONGS && songsMore.length && !job.ctrl.signal.aborted) self.download(songsEntry(songsMore.splice(0)), songsQuality);
        if (rec.id === SONGS) del("queue", SONGS_MORE).catch(() => {});
      }).catch((e) => { jobs.delete(entry.id); del("queue", entry.id).catch(() => {}); changed(); toast("Download failed: " + e.message, 6000); });
    },
    // Stop a download: one still waiting its turn is dropped there and then (nothing of it was
    // saved); one under way stops after what it's fetching (what's saved stays), and says
    // "Stopping…" until it has
    cancel(id) {
      const j = jobs.get(id); if (!j || j.ctrl.signal.aborted) return;
      j.ctrl.abort();
      if (id === SONGS) { songsMore = []; del("queue", SONGS_MORE).catch(() => {}); }
      if (j.waiting) { jobs.delete(id); del("queue", id).catch(() => {}); toast(`“${j.title}” won't be downloaded`); }
      changed();
    },

    // with a connection: the playlists, and a playlist just opened (title and tracks)
    keepLists(playlists) {
      try { localStorage.setItem("ppe.kept." + uid(), JSON.stringify(playlists.map((p) => ({ id: p.id, title: p.title, smart: !!p.smart, count: p.count })))); } catch {}
    },
    async keep(pid, title, smart, tracks, more = {}) {
      const key = `${uid()}:${pid}`;
      try {
        await put("kept", { key, title, smart: !!smart, tracks, thumb: more.thumb, summary: more.summary, savedAt: Date.now() });
        keptRks.set(key, tracks.map((t) => t.ratingKey));
      } catch {}
    },
    // with no connection: those playlists; a playlist's kept copy (or null); how many of
    // its tracks are downloaded (null when its tracks weren't kept)
    keptLists() { try { return JSON.parse(localStorage.getItem("ppe.kept." + uid())) || []; } catch { return []; } },
    async kept(pid) { return (await get("kept", `${uid()}:${pid}`).catch(() => null)) || null; },
    keptCount(pid) {
      const rks = keptRks.get(`${uid()}:${pid}`);
      return rks ? new Set(rks.filter((rk) => have.has(rk))).size : null;
    },
    // Carry on with downloads the page was in the middle of (or had waiting) when it was
    // reloaded or lost the server: each fetches just what it's missing. (In the app, songs
    // already handed over carry on there regardless, and aren't fetched twice.)
    async resume() {
      let q;
      try { q = (await all("queue")).sort((a, b) => a.at - b.at); } catch { return; }
      // (a web browser, where downloads have stopped: what was under way isn't carried on with, nor kept waiting)
      if (!can) { for (const r of q) await del("queue", r.id).catch(() => {}); return; }
      let n = 0;
      for (const r of q) {
        if (r.id === SONGS_MORE || !r.entry || jobs.has(r.id)) continue;
        self.download(r.entry, r.quality, { quiet: !!r.quiet });
        if (!r.quiet) n++;                             // (one the app started by itself carries on unsaid)
      }
      const more = q.find((r) => r.id === SONGS_MORE);
      if (more?.more?.length) { self.downloadSongs(more.more, more.quality); n += jobs.has(SONGS) ? 0 : 1; }
      if (n) toast(`Carrying on with ${plural(n, "download")}`, 4000);
    },

    // ---- single songs (see SONGS)
    downloadSongs(tracks, quality) {
      if (!can) return;
      if (jobs.has(SONGS)) {
        songsMore.push(...tracks); songsQuality = quality; changed();
        put("queue", { id: SONGS_MORE, more: songsMore.slice(), quality, at: Date.now() }).catch(() => {});
        return;
      }
      self.download(songsEntry(tracks), quality);
    },
    // whether a song is in Downloaded Songs, or asked for there
    isSong: (rk) => !!lists.find((l) => l.id === SONGS)?.tracks.some((t) => t.ratingKey === rk) || songsMore.some((t) => t.ratingKey === rk),
    async removeSong(rk) {
      songsMore = songsMore.filter((t) => t.ratingKey !== rk);
      const l = lists.find((x) => x.id === SONGS); if (!l) return;
      if (jobs.has(SONGS)) return toast("Downloaded Songs is downloading: try again when it's done");
      const tracks = l.tracks.filter((t) => t.ratingKey !== rk);
      if (!tracks.length) return self.remove(SONGS);
      const rec = { ...l, tracks };
      await put("lists", rec);
      lists = lists.map((x) => (x.id === SONGS ? rec : x));
      tellApp();
      await prune();
      changed();
    },

    async remove(id) {
      lists = lists.filter((l) => l.id !== id);
      await del("lists", id);
      tellApp();
      await prune();
      changed();
    },

    async usage() {
      const gb = (n) => n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.round(n / 1e6)} MB`;
      const size = async (store) => { let b = 0; try { for (const r of await all(store)) b += r.size || 0; } catch {} return b; };
      let free = "";
      try {
        if (App) free = ` · ${gb(App.freeSpace())} free on ${window.StormAmpPC ? "the download folder's drive" : "the phone"}`;
        else { const e = await navigator.storage.estimate(); free = ` · ${gb(Math.max(0, e.quota - e.usage))} more allowed`; }
      } catch {}
      const eb = await size("ebooks");
      const dl = have.size || eb ? `Downloads: ${plural(have.size, "track")}, ${gb((await size("tracks")) + eb)}` : "Nothing is downloaded yet";
      const ah = aheadHave.size ? `. Kept ahead: ${plural(aheadHave.size, "track")}, ${gb(await size("ahead"))}` : "";
      return `${dl}${ah}${free}.`;
    },

    // ---- books (books.js, reader.js)
    forServer,
    // what's set aside as another Plex server's: {tracks, lists}, or null
    other: () => aside() ? { tracks: hidHave.size, lists: hidLists.length } : null,
    // ...removed for good (their files too), and downloads are this server's from now
    async removeOther() {
      const ids = hidLists.map((l) => l.id), rks = [...hidHave];
      hidLists = [];
      hidHave.clear();
      for (const id of ids) await del("lists", id).catch(() => {});
      for (const rk of rks) { await delT("tracks", rk).catch(() => {}); try { App?.deleteTrack(rk); } catch {} }
      try { localStorage.setItem("ppe.dlServer", srvNow()); } catch {}
      tellApp();
      await prune();
      changed();
    },
    // Everything downloaded on this device, gone (2026-11-20; Settings > Remove All Downloads, asked twice there):
    // every playlist, album, song and book, their files, covers and ebooks, those set aside as another Plex
    // server's too, and anything still waiting to download. Not the music on the phone itself (that isn't a
    // download), nor the next few songs kept ahead of the queue. What's downloading is stopped first.
    async removeAll() {
      for (const id of [...jobs.keys()]) self.cancel(id);
      for (let i = 0; i < 100 && jobs.size; i++) await new Promise((r) => setTimeout(r, 100));
      if (jobs.size) throw new Error("A download is still stopping: try again in a moment");
      songsMore = [];
      for (const k of await keys("queue").catch(() => [])) await del("queue", k).catch(() => {});
      const gone = lists.concat(hidLists).filter((l) => l.kind !== "phone");
      lists = lists.filter((l) => l.kind === "phone");
      hidLists = [];
      for (const rk of hidHave) have.add(rk);          // (so prune takes those too)
      hidHave.clear();
      for (const l of gone) await del("lists", l.id).catch(() => {});
      try { localStorage.setItem("ppe.dlServer", srvNow()); } catch {}
      tellApp();
      await prune();                                   // (every song, ebook and cover no list has now: all of them)
      changed();
    },
    // how much there is to remove: {tracks, lists, books} (those set aside too)
    all: () => ({ tracks: have.size + hidHave.size, lists: lists.concat(hidLists).filter((l) => l.kind !== "book" && l.kind !== "phone").length,
                  books: lists.filter((l) => l.kind === "book").length }),
    books: () => lists.filter((l) => l.kind === "book").map(theirs),
    book: (id) => theirs(lists.find((l) => l.id === "bk-" + id) || null),
    // a downloaded book's stored copy brought up to date (where it's up to, its chapters...),
    // from a fresh /api/books/item: its files stay
    async refreshBook(b) {
      const l = lists.find((x) => x.id === "bk-" + b.id); if (!l || jobs.has(l.id)) return;
      l.book = b; l.title = b.title; l.bookAt = Date.now(); l.by = uid();
      try { await put("lists", l); } catch {}
    },
    // whether all of a book is on the device (its audio files, and its EPUB or PDF)
    async bookWhole(id) {
      const l = lists.find((x) => x.id === "bk-" + id); if (!l) return false;
      if (l.tracks.some((t) => !have.has(t.ratingKey))) return false;
      return !ebookKind(l.book) || !!(await get("ebooks", id).catch(() => null));
    },
    // a downloaded ebook: {id, blob, type, size} or null
    async ebook(id) { return (await get("ebooks", id).catch(() => null)) || null; },

    // where they're up to, kept while there's no connection (each person's own), sent by
    // flushPlaces once there is: an audiobook's ("a", from a player's report) or an ebook's ("e")
    async queueBookPlace(rk, time, duration) {
      const m = /^abs-\d+-(.+)$/.exec(String(rk)); if (!m) return;
      try { await put("places", { key: `a:${uid()}:${m[1]}`, uid: uid(), book: m[1], rk: String(rk), time, duration, when: Date.now() }); } catch {}
    },
    async queueEbookPlace(id, at, progress) {
      try { await put("places", { key: `e:${uid()}:${id}`, uid: uid(), book: id, at, progress, when: Date.now() }); } catch {}
    },
    // the latest kept place in a book, in seconds into it (from its files' starts), and when;
    // or null. In the Android app its player keeps its own too (App.bookPlaces).
    async bookPlace(b) {
      let best = null;
      const consider = (rk, time, when) => {
        const t = b.tracks?.find((x) => x.ratingKey === rk);
        if (t && (!best || when > best.when)) best = { pos: t.start + time / 1000, when };
      };
      const r = await get("places", `a:${uid()}:${b.id}`).catch(() => null);
      if (r) consider(r.rk, r.time, r.when);
      try { for (const [rk, p] of Object.entries(App?.bookPlaces ? JSON.parse(App.bookPlaces()) : {})) consider(rk, p.time, p.when); } catch {}
      return best;
    },
    async ebookPlace(id) { return (await get("places", `e:${uid()}:${id}`).catch(() => null)) || null; },
    // (resolves to how many went)
    async flushPlaces() {
      let ps, sent = 0;
      try { ps = (await all("places")).filter((p) => p.uid === uid()); } catch { return 0; }
      for (const p of ps) {
        try {
          if (p.key.startsWith("a:")) {
            await api("/api/timeline", { ratingKey: p.rk, state: "stopped", time: Math.round(p.time), duration: p.duration, when: p.when,
              device: typeof deviceId === "string" ? deviceId : "", name: typeof deviceName === "function" ? deviceName() : "StormAmp",
              platform: typeof platformName === "function" ? platformName() : "Web" });
          } else await api(`/api/books/ebookplace/${encodeURIComponent(p.book)}`, { at: p.at, progress: p.progress, when: p.when });
        } catch (e) {
          if (!e.status || e.status >= 500 || e.status === 401 || e.status === 403) return sent;   // (no connection, or the server's away: later)
        }
        sent++;
        // (taken, or turned away as no place at all: not sent again, unless a newer one's come since)
        try { const now = await get("places", p.key); if (now && now.when === p.when) await del("places", p.key); } catch {}
      }
      return sent;
    },

    // plays counted without a connection, sent when Plex is back
    // each play belongs to whoever was signed in, and is only sent while they are
    // (opened with no connection, nobody's signed in yet: whoever was last signed in on this device, as setUser
    // kept it - 2026-11-20: it said the owner, so someone else's plays were never sent, or went as the owner's)
    playId(rk) { return `${rk}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`; },
    async queuePlay(rk, id) {
      let last = null;
      try { last = localStorage.getItem("ppe.uid"); } catch {}
      try { await put("plays", { rk, at: Date.now(), uid: S.user?.id || last || "owner", srv: srvNow(), id: id || self.playId(rk) }); } catch {}
    },
    flushPlays() {                                  // (one at a time: two sent each play twice, audit 2026-11-20)
      return flushing ||= flushOnce().finally(() => { flushing = null; });
    },
  };
  let flushing = null;
  async function flushOnce() {
    {
      let ks, vs;
      try { [ks, vs] = await Promise.all([keys("plays"), all("plays")]); } catch { return; }
      for (let i = 0; i < ks.length; i++) {
        if ((vs[i].uid || "owner") !== (S.user?.id || "owner")) continue;
        // (counted on another Plex server: its number is another song's here, so it's let go)
        if (vs[i].srv && srvNow() && vs[i].srv !== srvNow()) { try { await del("plays", ks[i]); } catch {} continue; }
        // (sent with an id of its own - the same each time it's tried - and taken off only once the server has
        // answered: a page closed part way loses nothing, and an answer lost on the way doesn't count it twice,
        // since the server knows the id, second follow-up audit 2026-11-20)
        try { await api("/api/scrobble", { ratingKey: vs[i].rk, id: vs[i].id || `${vs[i].rk}-${vs[i].at}-${ks[i]}` }); }
        catch (e) {
          // (still offline, the server busy or away, signed out, or this page now someone else's: kept for next
          // time. Only an answer that it can't ever be counted - no such song - lets it go)
          if (!e.status || e.status >= 500 || [401, 403, 408, 409, 429].includes(e.status)) return;
        }
        try { await del("plays", ks[i]); } catch { return; }
      }
    }
  }

  return self;
})();
