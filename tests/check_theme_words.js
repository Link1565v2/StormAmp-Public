"use strict";
// check_theme_words.py's node half: loads the REAL static/viztheme.js and, one theme switched on at a time, asks it
// about made-up track data through the same song() and id() the player uses. No Plex.
// Prints JSON: {"ok": bool, "problems": [...], "yes": n, "no": n}.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

// theme id: [artist, title, album]
const YES = [
  ["gta", "Michael Jackson", "Billie Jean", "Grand Theft Auto: Vice City - Flash FM"],
  ["fourthwing", "Made Up Band", "Basgiath War College", "Fourth Wing (Inspired Soundtrack)"],
  ["fourthwing", "Made Up Band", "Tairn", "Onyx Storm"],
  ["codegeass", "Made Up Band", "Colors", "Code Geass: Lelouch of the Rebellion (Original Soundtrack)"],
  ["codegeass", "Hitomi Kuroishi", "Masquerade", "Made Up Album"],
  ["gundam", "Made Up Band", "Tobe! Gundam", "Mobile Suit Gundam"],
  ["gundam", "Made Up Band", "Char's Counterattack", "Made Up Album"],
  ["gundam", "Made Up Band", "Main Theme", "Mobile Suit Gundam: The 08th MS Team"],
  ["yugioh", "Made Up Band", "Opening Theme", "Yu-Gi-Oh! Duel Monsters (Original Soundtrack)"],
  ["yugioh", "Made Up Band", "It's Time to Duel", "Made Up Album"],
  ["fvj", "Made Up Band", "Welcome to My Nightmare", "Freddy vs. Jason (Original Motion Picture Soundtrack)"],
  ["fvj", "Harry Manfredini", "Camp Crystal Lake", "Made Up Album"],
  ["hp", "John Williams", "Hedwig's Theme", "Harry Potter and the Philosopher's Stone (Original Motion Picture Soundtrack)"],
  ["hp", "Alexandre Desplat", "Lily's Theme", "Harry Potter and the Deathly Hallows, Pt. 2"],
  ["hp", "Made Up Band", "Hogwarts Hymn", "Game Covers"],
  ["gta", "Dr. Dre", "Nuthin' but a G Thang", "GTA San Andreas Radio Los Santos"],
  ["gta", "Tangerine Dream", "Love on a Real Train", "Grand Theft Auto V: The Soundtrack"],
  ["christmas", "Made Up Band", "Rudolph the Red-Nosed Reindeer", "Carols"],
  ["christmas", "Made Up Band", "Run Rudolph Run", "Singles"],
  ["christmas", "Made Up Band", "Run Run Rudolph", "Wrapped"],
  ["dbz", "Made Up Guitarist", "Cha-La-Head-Cha-La", "Covers"],
  ["dbz", "Made Up Guitarist", "Cha-LaHead-Cha-La Guitar Cover", "Covers"],
  ["dbz", "Made Up Band", "Vegeta's Theme", "Anime Metal"],
  ["dbz", "Made Up Band", "Super Saiyan", "Anime Metal"],
  ["dbz", "Made Up Band", "Majin Buu", "Anime Metal"],
  ["rangers", "Made Up Band", "Mighty Morphin Theme", "Kids TV"],
  ["rangers", "Made Up Band", "It's Morphin Time", "Kids TV"],
  ["zelda", "Made Up Band", "Zelda's Lullaby", "Game Covers"],
  ["zelda", "Made Up Band", "Title Theme", "Zeldawave OOT"],
  ["zelda", "Made Up Band", "Majora's Mask", "Game Covers"],
  ["zelda", "Made Up Band", "Lost Woods (Saria's Song)", "Game Covers"],
  ["zelda", "Made Up Band", "Lost Woods Theme", "Game Covers"],
  ["zelda", "Made Up Band", "Lost Woods", "The Legend of Zelda: Ocarina of Time"],
  ["zelda", "Made Up Band", "Great Fairy's Fountain", "Game Covers"],
  ["mario", "Made Up Band", "Luigi's Mansion", "Game Covers"],
  ["mario", "Made Up Band", "Bowser's Castle", "Game Covers"],
  ["mario", "Made Up Band", "Bowser", "Super Mario Galaxy OST"],
  ["mario", "Made Up Band", "Mario & Luigi Battle", "Game Covers"],
  ["pokemon", "Made Up Band", "Gotta Catch 'Em All", "Kids TV"],
  ["doom", "Made Up Band", "Rip & Tear", "Game Covers"],
  ["marvel", "Made Up Metal", "Iron Man", "Superhero Metal"],
  ["marvel", "Made Up Metal", "The Avengers", "Superhero Metal"],
  ["marvel", "Made Up Metal", "Thor: Love & Thunder", "Superhero Metal"],
  ["marvel", "Made Up Metal", "Marvel's Iron Man Meets Metal", "Comics Meet Metal"],
  ["marvel", "Made Up Metal", "The Avengers Meets Metal", "Volume 16"],
  ["marvel", "Made Up Covers", "Save The City (From Hawkeye)", "Marvel Superheroes Compilation, Vol. 5"],
  // Christian (2026-11-28): worship artists, or titles with its words
  ["christian", "Sinach", "Way Maker", "Way Maker"],
  ["christian", "Hillsong Worship", "What a Beautiful Name", "Let There Be Light"],
  ["christian", "Hillsong UNITED", "Oceans (Where Feet May Fail)", "Zion"],
  ["christian", "for KING & COUNTRY", "God Only Knows", "Burn the Ships"],
  ["christian", "Kanye West", "Jesus Walks", "The College Dropout"],
  ["christian", "Leonard Cohen", "Hallelujah", "Various Positions"],
  ["christian", "Made Up Choir", "Amazing Grace", "Hymns"],
];
const NO = [
  ["gta", "Made Up Band", "Vice", "City Lights"],
  ["gta", "Made Up Band", "Grand Theft", "Autumn"],
  ["christmas", "Maya Rudolph", "Summer Song", "Sunshine"],
  ["dbz", "Made Up Band", "Vegetables", "Garden"],
  ["dbz", "Made Up Band", "Vegetarian", "Garden"],
  ["dbz", "Made Up Band", "Chala", "Machala"],
  ["dbz", "Made Up Band", "Majin", "Words"],
  ["mario", "Luigi Boccherini", "Minuet", "String Quintets"],
  ["mario", "Made Up Band", "Bowser", "Old Rock"],
  ["zelda", "Made Up Band", "Lost Woods", "Camping"],
  ["zelda", "Made Up Band", "The Great Fairy Tale", "Stories"],
  ["zelda", "Made Up Band", "Majorana", "Physics"],
  ["rangers", "Made Up Band", "Morphin", "Slow Songs"],
  ["pokemon", "Made Up Band", "Gotta Catch a Train", "Travels"],
  ["doom", "Made Up Band", "Strip and Tear", "Noise"],
  ["marvel", "Made Up Shock Rocker", "The Black Widow", "Welcome Nightmare"],
  ["marvel", "Made Up Band", "Duke and Hawkeye Arrive", "Korea (Original Motion Picture Soundtrack)"],
  ["christian", "Depeche Mode", "Personal Jesus", "Violator"],
  ["christian", "Green Day", "Jesus of Suburbia", "American Idiot"],
  ["christian", "Justin Bieber", "Holy", "Justice"],
  ["christian", "Rise Against", "Savior", "Appeal to Reason"],
  ["christian", "Soundgarden", "Jesus Christ Pose", "Badmotorfinger"],
  ["christian", "The Beach Boys", "God Only Knows", "Pet Sounds"],
];

const sandbox = { console, Math, JSON, Date, Array, Object, Map, Set, String, Number, Boolean, RegExp, Error, Symbol, isFinite, parseFloat, parseInt,
  performance: { now: () => 0 }, window: {}, document: { createElement: () => ({}) } };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "static", "viztheme.js"), "utf8") +
  "\n;globalThis.VIZ_THEMES = VIZ_THEMES; globalThis.VizTheme = VizTheme; globalThis.VizCfg = { c: { themes: {} } };", sandbox, { filename: "viztheme.js" });

const problems = [];
const known = new Set(sandbox.VIZ_THEMES.map((t) => t.id));
const hit = (t) => {
  if (!known.has(t[0])) { problems.push("no such theme: " + t[0]); return null; }
  sandbox.VizCfg.c.themes = { [t[0]]: "band" };
  sandbox.VizTheme.song(t[1], "", t[2], t[3]);
  sandbox.VizTheme.refresh();
  return sandbox.VizTheme.id() === t[0];
};
const show = (t) => `${t[0]}: ${t[1]} - ${t[2]} [${t[3]}]`;
for (const t of YES) if (hit(t) === false) problems.push("should match: " + show(t));
for (const t of NO) if (hit(t) === true) problems.push("should NOT match: " + show(t));

// Books (2026-12-03): a book's track through track(), as the visualisers give it: its author, the book's title (its
// album), its series. A theme's `books` words count for a book only, never for a song of the same name
const bk = (author, title, series) => ({ ratingKey: "abs-1-x", book: "x", artist: author, title: "Part 2 of 9", album: title, ...(series ? { series } : {}) });
const BOOK_YES = [
  ["fourthwing", bk("Rebecca Yarros", "Fourth Wing", "The Empyrean")],
  ["fourthwing", bk("Made Up Author", "A Made Up Title", "The Empyrean")],      // (by its series alone)
  ["hp", bk("Made Up Author", "Harry Potter and the Chamber of Secrets", "")],
  ["hp", bk("Made Up Author", "A Made Up Wizard Book", "Harry Potter")],      // (by its series alone)
  ["halo", bk("Made Up Author", "Halo: The Fall of Reach", "Halo")],
  ["halo", bk("Made Up Author", "A Made Up Title", "Halo")],
  ["starwars", bk("Made Up Author", "Thrawn", "Star Wars")],
];
const BOOK_NO = [
  ["fourthwing", { ratingKey: "1", artist: "Made Up Band", title: "Empyrean", album: "Empyrean" }],   // (a song: books words don't count)
  ["halo", bk("Made Up Author", "Halogen Lights", "")],
  ["halo", bk("Made Up Author", "A Made Up Title", "Shining Halo")],
  ["hp", bk("Made Up Author", "A Made Up Title", "")],
];
const bookHit = (id, t) => {
  if (!known.has(id)) { problems.push("no such theme: " + id); return null; }
  sandbox.VizCfg.c.themes = { [id]: "band" };
  sandbox.VizTheme.track(t);
  sandbox.VizTheme.refresh();
  return sandbox.VizTheme.id() === id;
};
const showB = (id, t) => `${id}: ${t.artist} - ${t.album}${t.series ? " [series " + t.series + "]" : ""}${t.book ? "" : " (a song)"}`;
for (const [id, t] of BOOK_YES) if (bookHit(id, t) === false) problems.push("book should match: " + showB(id, t));
for (const [id, t] of BOOK_NO) if (bookHit(id, t) === true) problems.push("should NOT match: " + showB(id, t));
// (Showing Now says a book's, not a song's)
bookHit("fourthwing", BOOK_YES[1][1]);
const why = (sandbox.VizTheme.status().lines || []).join(" ");
if (!/matches this book/.test(why)) problems.push("Showing Now for a book should say 'matches this book': " + why);
console.log(JSON.stringify({ ok: !problems.length, problems, yes: YES.length + BOOK_YES.length, no: NO.length + BOOK_NO.length }));
