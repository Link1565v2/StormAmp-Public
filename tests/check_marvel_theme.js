"use strict";
// check_marvel_theme.py's node half: loads the REAL static/viztheme.js with only the Marvel theme switched on, and
// asks it about made-up track data through the same song() and id() the player uses. No Plex.
// Prints JSON: {"ok": bool, "problems": [...], "yes": n, "no": n}.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

// [artist, album artist, title, album]
const YES = [
  ["Alan Silvestri", "Alan Silvestri", "Portals", "Avengers: Endgame (Original Motion Picture Soundtrack)"],
  ["Alan Silvestri", "Alan Silvestri", "Main on End", "Avengers: Endgame (Original Motion Picture Soundtrack)"],
  ["Alan Silvestri", "", "Endgame", "Some Unnamed Collection"],
  ["Alan Silvestri", "Alan Silvestri", "The Avengers", "The Avengers (Original Motion Picture Soundtrack)"],
  ["Alan Silvestri", "Alan Silvestri", "Arrival", "Avengers: Infinity War (Original Motion Picture Soundtrack)"],
  ["Ludwig Göransson", "Ludwig Göransson", "Wakanda", "Black Panther (Original Score)"],
  ["Kendrick Lamar", "Various Artists", "All the Stars", "Black Panther: The Album"],
  ["Mark Mothersbaugh", "Mark Mothersbaugh", "Ragnarok Suite", "Thor: Ragnarok (Original Motion Picture Soundtrack)"],
  ["Patrick Doyle", "Patrick Doyle", "Thor", "Thor"],
  ["Natalie Holt", "Natalie Holt", "TVA", "Loki: Vol. 1 (Episodes 1-3)"],
  ["Ramin Djawadi", "Ramin Djawadi", "Eternals", "Eternals (Original Score)"],
  ["Ramin Djawadi", "Ramin Djawadi", "Driving With the Top Down", "Iron Man (Original Motion Picture Soundtrack)"],
  ["AC/DC", "AC/DC", "Shoot to Thrill", "Iron Man 2"],
  ["Blue Swede", "Various Artists", "Hooked on a Feeling", "Guardians of the Galaxy: Awesome Mix Vol. 1"],
  ["Michael Giacchino", "Michael Giacchino", "Theme", "Spider-Man: No Way Home"],
  ["Friedrich Habetler", "Friedrich Habetler", "Avengers Endgame Theme", "Covers"],
  ["Friedrich Habetler", "Friedrich Habetler", "Portals", "Covers"],
  ["Made Up Pianist", "", "Iron Man Theme", "Piano Covers"],
  ["Made Up Choir", "", "Fight as One", "Heroes"],
];
const NO = [
  ["Rise Against", "Rise Against", "Endgame", "Endgame"],
  ["Rise Against", "Rise Against", "Satellite", "Endgame"],
  ["Made Up Band", "", "Endgame", "A Film Score Of Something Else (Original Soundtrack)"],
  ["Made Up Tribute", "", "Endgame (Rise Against Cover)", "Punk Goes Quiet"],
  ["Black Sabbath", "Black Sabbath", "Iron Man", "Paranoid"],
  ["Made Up Tribute", "", "Iron Man (Black Sabbath Theme Cover)", "Doom Tribute"],
  ["Made Up Band", "", "Thor", "Norse Songs"],
  ["Made Up Band", "", "Loki", "Tricksters"],
  ["Made Up Band", "", "Black Widow", "Spiders"],
  ["Made Up Band", "", "Hulk", "Big Green Songs"],
  ["Made Up Band", "", "Wolverine Blues", "Old Jazz"],
  ["Made Up Band", "", "Infinity War", "Space Metal"],
  ["Made Up Band", "", "Marvel", "Wonders"],
  ["Thanos Papadakis", "", "Greek Evening", "Songs"],
  ["Made Up Band", "", "Portals", "Doors"],
];

const sandbox = { console, Math, JSON, Date, Array, Object, Map, Set, String, Number, Boolean, RegExp, Error, Symbol, isFinite, parseFloat, parseInt,
  performance: { now: () => 0 }, window: {}, document: { createElement: () => ({}) } };
vm.createContext(sandbox);
const file = path.join(__dirname, "..", "static", "viztheme.js");
vm.runInContext(fs.readFileSync(file, "utf8") +
  "\n;globalThis.VIZ_THEMES = VIZ_THEMES; globalThis.VizTheme = VizTheme;" +
  '\nglobalThis.VizCfg = { c: { themes: { marvel: "band" } } };', sandbox, { filename: "viztheme.js" });

const problems = [];
const isMarvel = (t) => { sandbox.VizTheme.song(t[0], t[1], t[2], t[3]); sandbox.VizTheme.refresh(); return sandbox.VizTheme.id() === "marvel"; };
const show = (t) => `${t[0]} - ${t[2]} [${t[3]}]`;
for (const t of YES) if (!isMarvel(t)) problems.push("should be Marvel: " + show(t));
for (const t of NO) if (isMarvel(t)) problems.push("should NOT be Marvel: " + show(t));
console.log(JSON.stringify({ ok: !problems.length, problems, yes: YES.length, no: NO.length }));
