"use strict";
// (film: under Movies in the menus, the rest of those not a band, holiday or faith under Games; menu: the group
// said outright, 2026-12-03, the user's)
// Themes for the visualisers: holidays (Christmas, New Year, Australia Day, Easter, July 4th,
// Halloween, Day of the Dead) and five just for fun (Halo: its ring world, StormAmp's own drawing; The Sims: its green and a plumbob, StormAmp's own drawing; Dragon Ball Z and Power Rangers: their
// colours and energy, no characters or logos; Zelda: its colours, and simple shapes of the
// things in it, StormAmp's own drawings, not the games' art). Each has a switch in Settings › Visualisers
// (vizset.js VizCfg.c.themes: a holiday's "season", on in its dates; "always"; or "off").
// While one is on, all six visualisers take its colours (VizPal, Flow's colour maps, Waves'
// sky), Flow (and Waves at Christmas) its shapes, and its effects float over them all on a
// layer of their own (fx): snow, bats, eggs, fireworks, confetti, petals and bunting, rising
// energy, lightning, golden triangles. More than one on at once (Christmas's last day is New Year's first,
// Halloween and the Day of the Dead overlap): they take turns, 3 minutes each.
// A song's theme in a holiday's season (2026-11-10): both, the song's leading, the holiday's effects over its own,
// their shapes together, their colours a minute each (also()), or as When Both Apply says (VizCfg.c.themeMix:
// mixed, taking turns from the song's start, the song's or the holiday's winning). A theme set to Always counts as the
// song's side. ANZAC Day never shares: on, it's on alone. themeSongs, themeHolidays and themeUse turn parts of this off.
// Its dates are the device's own. Used by viz.js (web and phone) and tvviz.js (the TVs).
// Bands (KISS, Linkin Park, Bullet For My Valentine, Deftones, Disturbed, Silversun Pickups): on while a song of theirs is playing (the
// player says whose: song()), or always, or off. One playing beats the rest. The fun ones the same, while their music
// plays (songs: found in the song's title, album or artists: the soundtracks, theme songs, covers), and Christmas
// and Halloween while theirs do, as well as in season. A band's song beats those. Their shapes are
// StormAmp's own simple drawings (face-paint motifs, a mech, a smoking gun), no logos. Top Gun (2026-11-10): only for
// Danger Zone (its title), Kenny Loggins's and its covers. Ten more (2026-11-10): Pokémon, Sonic, Doom and Star Wars (their
// music), Metallica, Pink Floyd and AC/DC (bands), Valentine's Day, St Patrick's Day and ANZAC Day (holidays).
const VIZ_THEMES = (() => {
  const DAY = 864e5;
  const day0 = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  // Easter Sunday (the Gregorian calendar's; Western churches')
  const easter = (y) => {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(y, mo - 1, da);
  };
  // a holiday's day in year y (on: [month, day], or "easter")
  const dayOf = (on, y) => (on === "easter" ? easter(y) : new Date(y, on[0] - 1, on[1]));
  // its days before and after the day (Settings › Visualisers: VizCfg.c.seasons "<id>Before" and
  // "<id>After"; the defaults in vizset.js VIZ_DEFAULTS.seasons), 0 to 120 each
  const days = (v) => (typeof v === "number" && isFinite(v) ? Math.max(0, Math.min(120, Math.round(v))) : 7);
  const span = (th) => {
    const S = (typeof VizCfg !== "undefined" && VizCfg.c.seasons) || VIZ_DEFAULTS.seasons;
    return [days(S[th.id + "Before"]), days(S[th.id + "After"])];
  };
  // in season on date d: from `before` days before its day to `after` days after (this year's, last's or next's)
  const inSeason = (th, d) => {
    const t = day0(d).getTime(), s = span(th);
    return [-1, 0, 1].some((y) => {
      const k = Math.round((t - dayOf(th.on, d.getFullYear() + y).getTime()) / DAY);
      return k >= -s[0] && k <= s[1];
    });
  };
  // the settings' words for its dates: "1 to 25 December", "26 December to 8 January", "7 days either side of Easter Sunday"
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const whenOf = (th) => {
    const s = span(th);
    if (th.on === "easter") return !s[0] && !s[1] ? "Easter Sunday" : s[0] === s[1] ? `${s[0]} day${s[0] === 1 ? "" : "s"} either side of Easter Sunday`
      : `${s[0]} day${s[0] === 1 ? "" : "s"} before Easter Sunday to ${s[1]} after`;
    const d0 = dayOf(th.on, 2026).getTime(), a = new Date(d0 - s[0] * DAY), b = new Date(d0 + s[1] * DAY);   // (2026: any year not a leap one)
    const dm = (x) => `${x.getDate()} ${MONTHS[x.getMonth()]}`;
    return a.getTime() === b.getTime() ? dm(a) : a.getMonth() === b.getMonth() ? `${a.getDate()} to ${dm(b)}` : `${dm(a)} to ${dm(b)}`;
  };
  // id (also its palette's, vizset.js VIZ_PALETTES), name, on (a holiday's day: its season round it;
  // season() and when() are added below), sky (Waves' background hue), fx (its effects)
  const list = [
    { id: "christmas", name: "Christmas", on: [12, 25], sky: 0.63, fx: "snow",
      songs: /christmas|\bxmas\b|jingle bell|santa claus|santa baby|santa tell me|\brudolph the red\b|\brun (run )?rudolph\b|silent night|sleigh ride|let it snow|mistletoe|feliz navidad|deck the hall|o holy night|little drummer boy|frosty the snowman|winter wonderland|holly jolly|we wish you a merry|the first noel|hark the herald|o come all ye faithful|away in a manger/ },
    { id: "newyear", name: "New Year", on: [1, 1], sky: 0.66, fx: "newyear" },
    { id: "australia", name: "Australia Day", on: [1, 26], sky: 0.62, fx: "australia" },
    { id: "valentine", name: "Valentine's Day", on: [2, 14], sky: 0.95, fx: "valentine" },          // (2026-11-10)
    { id: "stpatricks", name: "St Patrick's Day", on: [3, 17], sky: 0.37, fx: "stpatricks" },
    { id: "easter", name: "Easter", on: "easter", sky: 0.8, fx: "eggs" },
    { id: "anzac", name: "ANZAC Day", on: [4, 25], sky: 0.06, fx: "anzac",                        // (2026-11-10: calm, whatever the music;
      songs: /\bi was only (19|nineteen)\b|a walk in the light green/ },                              // and Redgum's I Was Only 19, and covers of it)
    { id: "july4", name: "July 4th", on: [7, 4], sky: 0.64, fx: "july4" },
    { id: "halloween", name: "Halloween", on: [10, 31], sky: 0.78, fx: "bats",
      songs: /halloween|monster mash|spooky scary skeletons/ },
    { id: "dotd", name: "Day of the Dead", on: [11, 1], sky: 0.83, fx: "dotd" },
    { id: "codegeass", name: "Code Geass", menu: "anime", film: true, sky: 0.7, fx: "geass",   // (2026-12-04, the user's: under Anime; its
      songs: /\bcode geass\b|\blelouch\b|\bzero requiem\b|\bbritannian\b|\bknightmare frames?\b|\bkotaro nakagawa\b|\bhitomi kuroishi\b/,   // four pictures)
      note: "When playing: music named for the show (Code Geass, Lelouch, Zero Requiem...), or by its composers (Kotaro Nakagawa, Hitomi Kuroishi)." },
    { id: "gundam", name: "Gundam", menu: "anime", film: true, sky: 0.7, fx: "gundam",   // (2026-12-04, the user's: under Anime; its two pictures)
      songs: /\bgundam\b|\bzeon\b|\bamuro\b|\bchar aznable\b|\bchars counterattack\b|\bzaku\b|\bmobile suits?\b|\b08th ms team\b/,
      note: "When playing: music named for the shows (Gundam, Mobile Suit, Zeon, Amuro, Char Aznable, Zaku...)." },
    { id: "yugioh", name: "Yu-Gi-Oh!", menu: "anime", film: true, sky: 0.7, fx: "duel",   // (2026-12-05, the user's: six pictures, under Anime)
      songs: /\byu-?gi-?oh\b|\bduel monsters\b|\bseto kaiba\b|\bmillennium puzzle\b|\bblue-eyes white dragon\b|\bdark magician\b|\bexodia\b|\bheart of the cards\b|\bits time to duel\b/,
      note: "When playing: music named for the show (Yu-Gi-Oh!, Duel Monsters, Blue-Eyes White Dragon, Dark Magician, Exodia...)." },
    { id: "dbz", name: "Dragon Ball Z", menu: "anime", film: true, sky: 0.6, fx: "ki",   // (under Anime, 2026-12-04, the user's)
      songs: /dragon ?ball|\bdbz\b|\b(super ?)?saiyans?\b|\bcha[ -]?la[ -]?head[ -]?cha[ -]?la\b|kamehameha|\bgokus?\b|\bgohans?\b|\bvegetas?\b|\bfriezas?\b|\bfreezas?\b|\bbrolys?\b|\bperfect cell\b|\bmajin (buu|boo|vegeta)\b|ultra instinct|bruce faulconer/,
      // (an artist whose songs are its music, all but these; unlike a band's, they don't beat others)
      by: ["friedrich habetler"], notSongs: /avengers|\bportals\b|you say run/ },
    { id: "rangers", name: "Power Rangers", film: true, sky: 0.68, fx: "bolts",
      songs: /power rangers?|\bmighty morphin\b|\bmorphin time\b|megazord|zordon|go go power|ron wasserman/ },
    { id: "zelda", name: "Zelda", sky: 0.4, fx: "hyrule",
      songs: /\bzelda(s|wave)?\b|hyrule|hylian|ocarina of time|\bmajoras? mask\b|triforce|twilight princess|breath of the wild|tears of the kingdom|skyward sword|wind waker|links awakening|gerudo|kakariko|\bsarias song\b|\blost woods\b[^|]*\b(theme|ost|soundtrack|remix|ocarina)\b|\b(theme|ost|soundtrack|ocarina)\b[^|]*\blost woods\b|ganondorf|song of storms|\bgreat fairys? fountain\b/ },
    { id: "everlong64", name: "Everlong (SM64)", sky: 0.62, fx: "mario", mixFx: "foofighters",   // (2026-11-12: Mario's and the Foo Fighters' mixed)
      songs: /^(?=.*\beverlong\b)(?=.*\b(sm64|super mario 64|mario 64)\b)/, pals: ["everlong64", "foofighters", "mario"],
      note: "When playing: Everlong with the Super Mario 64 soundfont." },
    { id: "mario", name: "Mario", sky: 0.6, fx: "mario",
      songs: /\bsuper mario|\bmario (kart|party|galaxy|odyssey|sunshine|world|bros|64|rpg|paper)\b|\bpaper mario\b|\bmario (and |n )?luigi\b|\bsuper luigi\b|\bluigis mansion\b|\bking bowser\b|\bvs bowser\b|\bbowsers? (castle|fury|inside story|jr|battle|theme|road|galaxy|keep)\b|princess peach|mushroom kingdom|koji kondo|yoshi'?s (island|story|woolly)/ },
    { id: "topgun", name: "Top Gun", film: true, sky: 0.62, fx: "topgun",          // (2026-11-10: Danger Zone, Kenny Loggins's and its covers; the Top Gun albums)
      songs: /\bdanger zone\b|\btop gun\b/, note: "When playing: Danger Zone (Kenny Loggins's, and covers of it), or anything from a Top Gun album." },
    // (2026-11-10, more: the games' and films' music, by the title, album or artist; Doom's careful not to take "doom" alone)
    { id: "pokemon", name: "Pokémon", sky: 0.58, fx: "pokemon",
      songs: /\bpokemon\b|junichi masuda|go ichinose|\bgotta catch (em|them) all\b|jason paige/ },
    { id: "sonic", name: "Sonic", sky: 0.6, fx: "sonic",
      songs: /\bsonic (the hedgehog|adventure|heroes|unleashed|colou?rs|generations|mania|forces|frontiers|cd|riders|and knuckles|x shadow|superstars|origins|team racing|lost world|rush|movie|[123]\b|06\b|r\b)|\bcrush 40\b|tee lopes|jun senoue|green hill zone|chemical plant zone/ },
    { id: "doom", name: "Doom", sky: 0.0, fx: "doom",
      songs: /\bdoom (eternal|ii|2|3|64|2016|the dark ages|original|soundtrack|ost)\b|mick gordon|bobby prince|\be1m1\b|at dooms gate|\brip (and )?tear\b|the only thing they fear is you|bfg division/ },
    { id: "starwars", name: "Star Wars", film: true, sky: 0.66, fx: "starwars",
      songs: /\bstar wars\b|imperial march|cantina band|duel of the fates|binary sunset|the mandalorian|\brogue one\b|the force awakens|the last jedi|return of the jedi|the empire strikes back|the phantom menace|revenge of the sith|attack of the clones/ },
    { id: "gta", name: "Grand Theft Auto", sky: 0.88, fx: "gta",          // (2026-12-01, the user's: the games' soundtracks and radio stations, by album or title)
      songs: /\bgrand theft auto\b|\bgta\b|\bvice city\b|\bsan andreas\b|\bliberty city\b|\blos santos\b|tommy vercetti|\bflash fm\b|\bwave 103\b|\bv-rock\b|\bfever 105\b|\bk-dst\b|\bradio los santos\b|\bnon stop pop fm\b|\bwest coast classics\b/ },
    { id: "hp", name: "Harry Potter", film: true, sky: 0.7, fx: "hp",              // (2026-12-03, the user's: Hogwarts its picture; the films' and games' music, by title or album)
      songs: /\bharry potter\b|\bhogwarts\b|hedwigs theme|\bquidditch\b|fantastic beasts|deathly hallows|half-blood prince|order of the phoenix|goblet of fire|prisoner of azkaban|chamber of secrets|philosophers stone|sorcerers stone|\bdumbledore\b|\bvoldemort\b|\bdiagon alley\b/ },
    { id: "fvj", name: "Freddy vs Jason", film: true, sky: 0.72, fx: "fvj",   // (2026-12-03, the user's: its own theme, under Movies; its two
      songs: /\bfreddy vs jason\b|\bfreddy krueger\b|\bjason voorhees\b|\bnightmare on elm street\b|\bfriday the 13th\b|\bcamp crystal lake\b/,   // pictures show with Halloween too)
      note: "When playing: music named for the films (Freddy vs Jason, A Nightmare on Elm Street, Friday the 13th, Freddy Krueger, Jason Voorhees, Camp Crystal Lake)." },
    { id: "fourthwing", name: "Fourth Wing", menu: "books", sky: 0.75, fx: "fourthwing",   // (2026-12-03, the user's: its own theme, under Books; its dragons
      songs: /\bfourth wing\b|\biron flame\b|\bonyx storm\b|\bbasgiath\b|\brebecca yarros\b|\btairn\b|\bandarna\b/,   // picture; music named for the books)
      books: /\bempyrean\b/,                                      // (the books themselves, in Books: their series too, 2026-12-03)
      note: "When playing: music named for the books (Fourth Wing, Iron Flame, Onyx Storm, Basgiath, Rebecca Yarros...), or the books themselves (The Empyrean series)." },
    { id: "sims", name: "The Sims", sky: 0.36, fx: "plumbob",
      songs: /\bthe sims\b|simlish|plumbob|jerry martin/ },
    { id: "halo", name: "Halo", sky: 0.55, fx: "halo",                 // (the games' soundtracks, and covers of the theme on video game albums)
      songs: /\bhalo (wars|reach|infinite|combat evolved|odst|anniversary|[1-9]\b)|martin odonnell|michael salvatori|neil davidge|gordy haab|mjolnir mix|^ halo \| [^|]*video games/,
      books: /(?:^ |\| )halo\b/ },                                // (a book: Halo's novels, their title or series starting with it, 2026-12-03)
    // bands: band (the artists that count, as names.js-ish lower case, "the" dropped), who (said in Settings)
    { id: "christian", name: "Christian", faith: true, sky: 0.13, fx: "holy",   // (faith: under Religion in the menus, 2026-12-02)       // (2026-11-28, asked for: Christian and worship music, by artist or title)
      // (its artists by name, wherever they are in the song's words; titles by words only Christian songs use, or their
      // best-known names; Jesus but not the rock songs that only name him)
      songs: (() => {
        const artists = "hillsong|elevation worship|bethel music|jesus culture|chris tomlin|lauren daigle|mercyme|casting crowns|for king (?:and )?country|"
          + "phil wickham|maverick city|planetshakers|matt redman|kari jobe|cody carnes|brandon lake|david crowder|crowder|tauren wells|zach williams|newsboys|"
          + "third day|jeremy camp|toby ?mac|lecrae|kirk franklin|cece winans|sidewalk prophets|big daddy weave|matthew west|anne wilson|we the kingdom|"
          + "kristian stanfill|chris renzema|rend collective|passion music|darlene zschech|michael w smith|amy grant|steven curtis chapman|natalie grant|"
          + "danny gokey|jordan feliz|vertical worship|gateway worship|upperroom|housefires|leeland";
        const titles = "jesus(?! of suburbia| he knows me| built my hotrod| christ pose)|(?<!jesus )christ|hallelujah|amazing grace|psalms?|hosanna|(?:my|our|lord and) savio(?:u)?r|holy (?:spirit|ghost)|"
          + "lamb of god|agnus dei|ave maria|kyrie|gloria in excelsis|[ei]mmanuel|messiah|worship|gospel|praise (?:him|the lord|god)|how great (?:is our god|thou art)|"
          + "great is thy faithfulness|blessed assurance|it is well with my soul|way ?maker|goodness of god|10 ?000 reasons|bless the lord|what a beautiful name|"
          + "old rugged cross|at the cross|nearer my god|rock of ages|holy holy holy|king of kings|in christ alone|reckless love|who you say i am|build my life|"
          + "graves into gardens|calvary|golgotha";
        return new RegExp(`(?<!personal )\\b(?:${artists}|${titles})\\b`);
      })(),
      note: "When playing: Christian and worship music (its artists, or titles with words like Jesus, Hallelujah or Amazing Grace)." },
    { id: "kiss", name: "KISS", sky: 0.0, fx: "kiss", who: "KISS (and its members' own)",
      band: ["kiss", "gene simmons", "paul stanley", "ace frehley", "peter criss"] },
    { id: "linkinpark", name: "Linkin Park", sky: 0.0, fx: "lp", who: "Linkin Park", band: ["linkin park"],
      pals: ["lp-ht", "lp-reanimation", "lp-meteora", "lp-fromzero"] },     // (the albums' colours, a minute each)
    { id: "bfmv", name: "Bullet For My Valentine", sky: 0.98, fx: "bfmv", who: "Bullet For My Valentine",
      band: ["bullet for my valentine"] },
    { id: "deftones", name: "Deftones", sky: 0.0, fx: "deftones", who: "Deftones", band: ["deftones"],
      pals: ["df-adrenaline", "df-fur", "deftones", "df-self", "df-snw", "df-diamond", "df-koi", "df-gore", "df-ohms", "df-private"] },   // (every album's colours)
    { id: "tdg", name: "Three Days Grace", sky: 0.0, fx: "tdg", who: "Three Days Grace", band: ["three days grace"],
      pals: ["tdg-onex", "tdg"] },
    { id: "disturbed", name: "Disturbed", sky: 0.0, fx: "disturbed", who: "Disturbed", band: ["disturbed"],
      pals: ["disturbed", "ds-indestructible", "ds-asylum"] },
    { id: "ssp", name: "Silversun Pickups", sky: 0.9, fx: "ssp", who: "Silversun Pickups", band: ["silversun pickups"],
      pals: ["ssp", "ssp-giraffe"] },                                   // (their 2026 tour tees' colours: Tenterhooks', the Giraffe's)
    { id: "metallica", name: "Metallica", sky: 0.6, fx: "metallica", who: "Metallica", band: ["metallica"] },           // (2026-11-10)
    { id: "pinkfloyd", name: "Pink Floyd", sky: 0.76, fx: "pinkfloyd", who: "Pink Floyd (and its members' own)",
      band: ["pink floyd", "david gilmour", "roger waters", "syd barrett", "nick mason", "richard wright"] },
    { id: "acdc", name: "AC/DC", sky: 0.02, fx: "acdc", who: "AC/DC", band: ["acdc"] },                // (its name kept whole: song())
    { id: "foofighters", name: "Foo Fighters", sky: 0.62, fx: "foofighters", who: "Foo Fighters", band: ["foo fighters"] },   // (2026-11-11)
    { id: "shootingstars", name: "Shooting Stars", menu: "bands", sky: 0.72, fx: "shootingstars",   // (2026-11-11: Bag Raiders' Shooting Stars, its remixes too)
      songs: /^(?=.*\bshooting stars?\b)(?=.*\bbag raiders\b)/, note: "When playing: Shooting Stars by Bag Raiders (its remixes too)." },
    { id: "cnc", name: "Command & Conquer", sky: 0.3, fx: "cnc",       // (2026-11-11: the games' music: by title, album or artist, Frank Klepacki's)
      songs: /\bcommand (and )?conquer\b|\bklepacki\b|\btiberi(an|um)\b|\bhell march\b|\bred alert (2|3|retaliation|counterstrike|aftermath|uprising|remastered)\b|\bc ?c (renegade|generals|tiberian|red alert)\b|\bcnc (renegade|generals|tiberian|red alert)\b/,
      note: "When playing: Command & Conquer's music (its albums, Frank Klepacki's, Hell March)." },
    { id: "marvel", name: "Marvel", film: true, sky: 0.0, fx: "marvel",            // (2026-11-12: Fight as One, the MCU's soundtracks, covers: by title, album or artist)
      // (2026-11-24, Rise Against's Endgame: a word that's also an ordinary title no longer counts alone. Names only Marvel
      // uses count anywhere; the everyday ones need a soundtrack word in the same title or album, or a Marvel film composer;
      // "endgame" itself needs Avengers beside it or one of those composers. Fields in `words` are split by " | ".)
      songs: (() => {
        const sure = "marvels? (?:studios|superheroes?|comics|iron man|(?:the )?avengers)|earths mightiest heroes|avengers (?:assemble|endgame|infinity war|age of ultron)|first avenger|fight as one|captain america|guardians of the galaxy|awesome mix|wakanda|doctor strange|spider[ -]?man|ant[ -]?man|shang[ -]?chi|the incredible hulk|wandavision|moon knight|deadpool|x[ -]?men|fantastic four|age of ultron|ultron|thor (?:ragnarok|the dark world|love (?:and )?thunder)|black panther the album";
        const everyday = "marvels?|avengers|thor|black panther|black widow|hulk|loki|hawkeye|eternals|wolverine|thunderbolts|infinity war|winter soldier|thanos";
        const scoreWords = "soundtracks?|ost|score|themes?|main title|motion picture|original series|music from|inspired by|film|movie|meets metal";
        const composers = "superhero metal|comics meet metal|alan silvestri|brian tyler|christophe beck|craig armstrong|danny elfman|harry gregson[ -]williams|henry jackman|joel p west|john debney|john ottman|john powell|junkie xl|laura karpman|lorne balfe|ludwig goransson|marco beltrami|mark mothersbaugh|michael giacchino|natalie holt|patrick doyle|pinar toprak|ramin djawadi|son lux|theodore shapiro|tom holkenborg|tyler bates";
        const near = (names) => `\\b(?:${names})\\b[^|]*\\b(?:${scoreWords})\\b|\\b(?:${scoreWords})\\b[^|]*\\b(?:${names})\\b`;
        const byComposer = (names) => `(?=.*\\b(?:${names})\\b)(?=.*\\b(?:${composers})\\b)`;
        return new RegExp(`\\b(?:${sure})\\b|${near(everyday)}|^${byComposer(everyday + "|endgame")}` +
          `|^(?!.*\\bblack sabbath\\b)(?:.*\\biron man [23]\\b|.*(?:${near("iron man")})|${byComposer("iron man")})` +   // (not Black Sabbath's)
          "|\\bportals\\b(?=.*\\bfriedrich habetler\\b)");                 // (Habetler's Portals: Endgame's; his others are Dragon Ball's)
      })(),
      pals: ["marvel", "mv-ironman", "mv-cap", "mv-thor", "mv-gauntlet"],
      note: "When playing: Marvel's music (Fight as One, the MCU's soundtracks, Awesome Mixes, covers with a hero's name)." },
  ];
  for (const th of list) {
    th.season = th.on ? (d) => inSeason(th, d) : null;
    th.when = th.on ? () => whenOf(th) : null;
  }
  return list;
})();

const VizTheme = (() => {
  const TAU = Math.PI * 2;
  let extras = [];                                              // (themes ticked together in the visualiser menu: all but the first)
  let theme = null, extra = null, checked = 0, artists = [], words = "", heard = "", book = false;   // (extra: a holiday's with a song's; book: a book playing)
  let songAt = 0, how = { mode: null, held: [], count: 0 };   // (songAt: Take Turns starts on the song's theme; how: for status())
  const cfg = () => (typeof VizCfg !== "undefined" && VizCfg.c) || {};
  // Themes Change: does a theme change this part ("colours", "shapes", "effects")? On unless turned off
  const uses = (part) => { const u = cfg().themeUse; return !u || u[part] !== false; };
  const api = { palNow: null, palPrev: null, palAt: 0 };                    // (VizPal: the colours to use, while a theme is on)
  // the song playing's artists: each name of a collaboration ("A & B", "A feat. B", "A x B"),
  // lower case, no accents or punctuation, "the" dropped; and its title, album and artists as
  // plain lower-case words (full-width letters too, as some uploads have), for the songs' themes
  // A book (Books, 2026-12-03, the user's): the same lists, its author as the artist, the book's title as the album,
  // and its series too (`series`: "" for one in none; null or left out: a song), with a theme's `books` words as well as
  // its songs' (a series named for none of them: Fourth Wing's The Empyrean). track(): from a queue track, either
  function song(artist, albumArtist, title, album, series) {
    const k = [artist, albumArtist, title, album, series == null ? "\u0000" : series].map((s) => s || "").join("|");
    if (k === heard) return;
    heard = k; checked = 0; songAt = Date.now(); book = series != null;
    words = " " + [title, album, series, artist, albumArtist].filter(Boolean).map((s) => String(s).normalize("NFKC").toLowerCase().normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "").replace(/['\u2019]/g, "").replace(/[^a-z0-9-]+/g, " ")).join(" | ") + " ";
    artists = [];
    for (const s of [artist, albumArtist]) {
      if (!s) continue;
      String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\bac\s*[/\u26a1-]\s*dc\b/g, "acdc")   // (AC/DC: not split at its slash)
        .split(/\s*(?:[,&;/+]|\bfeat\.?|\bft\.?|\bfeaturing\b|\bwith\b|\bx\b|\bvs\.?)\s*/)
        .forEach((p) => { p = p.replace(/[^a-z0-9]+/g, " ").trim().replace(/^the /, ""); if (p) artists.push(p); });
    }
  }
  const track = (t) => song(t && t.artist, t && t.albumArtist, t && t.title, t && t.album, t && t.book ? t.series || "" : null);
  const hears = (th) => (th.band && artists.some((a) => th.band.indexOf(a) >= 0)) || (th.songs && th.songs.test(words)) ||
    (book && th.books && th.books.test(words)) ||
    (th.by && artists.some((a) => th.by.indexOf(a) >= 0) && !(th.notSongs && th.notSongs.test(words)));
  // the theme on now (or null): a band's whose song is playing; else by the switches and the
  // date, taking turns if several. A song's with a holiday in season: the holiday's too, as extra
  // (several holidays: taking turns). ANZAC Day, on (in season or its songs), on alone
  function now() {
    const ms = Date.now();
    if (ms - checked < 2000 && ms >= checked) return theme;
    checked = ms;
    const C = cfg(), T = C.themes || {}, d = new Date(ms), slot = Math.floor(ms / 180000);
    if (ms < songAt) songAt = ms;                                // (the clock went back)
    const allowed = (th) => (C.themeHolidays !== false || !th.on) && !(typeof vizHolyHid === "function" && vizHolyHid("theme", th.id));  // (Holiday Themes off: none of them, by date or by song; the Christian one hidden)
    const pins = pinned();
    extras = [];
    // (ticked in the visualiser menu: the first ticked leads (Vaporwave's look, Flow's and Waves' own shapes), the rest
    // mixed in: all their effects, all their colours a minute each, their shapes in Flow and Waves one at a time, 3 minutes each)
    if (pins.length) { theme = pins[0]; extras = pins.slice(1); extra = extras.length ? extras[slot % extras.length] : null; how = { mode: "pinned", held: [], count: pins.length }; return palsFor(ms); }
    // (No Theme in the menu, or the last one there unticked: none at all on this device, whatever the songs and dates)
    if (noneHeld()) { theme = null; extra = null; how = { mode: "none", held: [], count: 0 }; return palsFor(ms); }
    const band = C.themeSongs === false ? [] : VIZ_THEMES.filter((th) => allowed(th) && (th.band || th.songs || th.by || th.books) && (T[th.id] === "band" || T[th.id] === "always" || (th.season && T[th.id] === "season")) && hears(th))
      .sort((a, b) => (b.band ? 1 : 0) - (a.band ? 1 : 0));     // (a band's beats a soundtrack's or a carol's)
    const on = VIZ_THEMES.filter((th) => allowed(th) && (T[th.id] === "always" || (T[th.id] === "season" && th.season && th.season(d))));
    const anzac = band.concat(on).find((th) => th.id === "anzac");
    const steady = on.filter((th) => !th.on);                    // (a band's, game's or film's set to Always)
    const lead = anzac || band[0] || (steady.length ? steady[slot % steady.length] : null);
    const days = lead && !anzac ? on.filter((th) => th.on && th !== lead) : [];
    theme = lead || (on.length ? on[slot % on.length] : null);
    extra = days.length ? days[slot % days.length] : null;
    how = { mode: anzac ? "anzac" : null, held: [], count: lead ? (band.length ? 1 : steady.length) : on.length };
    if (extra) {                                                 // (When Both Apply; anything else: mixed)
      const mix = C.themeMix, both = [theme].concat(days);
      how.mode = ["song", "holiday", "turns"].includes(mix) ? mix : "mix";
      if (mix === "song") { how.held = days; extra = null; }
      else if (mix === "holiday") { how.held = [theme]; theme = extra; extra = null; }
      else if (mix === "turns") {                                // (counted from the song's start: its own theme first)
        theme = both[Math.floor((ms - songAt) / 180000) % both.length]; extra = null;
        how.held = both.filter((th) => th !== theme);
      }
    }
    return palsFor(ms);
  }
  // the colours to use now (theme and extra set): its palettes, a minute each (with a holiday's too)
  function palsFor(ms) {
    const pals = theme && uses("colours") ? (theme.pals || [theme.id]).concat(extras.length ? extras.map((x) => x.id) : extra ? [extra.id] : []) : null;   // (with a holiday's: a minute each)
    const pid = pals ? pals[Math.floor(ms / 60000) % pals.length] : null;
    if (pid !== api.palNow) { api.palPrev = api.palNow && pid ? api.palNow : null; api.palAt = ms; api.palNow = pid; }
    return theme;
  }
  // Themes ticked in the visualiser menu (vizpick.js, 2026-11-30; several, mixed, since 2026-12-01): held on this
  // device until Reset To Auto, in place of the songs' and the holidays', in the order ticked. Kept on the device
  // (ppe.vizThemePin, ids with commas), so the TVs and other devices go on by the songs and dates. Not one turned Off,
  // or a holiday while Holiday Themes is off (none left: Auto). ["none"] (2026-12-01): no theme at all, held the same way.
  let pinIds = [];
  const noneHeld = () => pinIds.length === 1 && pinIds[0] === "none";
  try { pinIds = (localStorage.getItem("ppe.vizThemePin") || "").split(",").filter(Boolean); } catch (e) {}
  function pinned() {
    const C = cfg(), out = [];
    pinIds.forEach((id) => { const th = VIZ_THEMES.find((x) => x.id === id); if (th && (C.themes || {})[th.id] !== "off" && (C.themeHolidays !== false || !th.on) && !(typeof vizHolyHid === "function" && vizHolyHid("theme", th.id)) && out.indexOf(th) < 0) out.push(th); });
    return out;
  }
  // (ids: the list, one id, "none" for no theme, or null for Auto)
  function pin(ids) {
    pinIds = (Array.isArray(ids) ? ids : ids ? [ids] : []).filter((id, i, a) => id && a.indexOf(id) === i); checked = 0;
    try { if (pinIds.length) localStorage.setItem("ppe.vizThemePin", pinIds.join(",")); else localStorage.removeItem("ppe.vizThemePin"); } catch (e) {}
  }
  // one ticked or unticked (a tick goes on the end: the first ticked still leads)
  // (on Auto: from the ones Auto has on now, as the menu shows them ticked, so ticking another adds it to them)
  // (the last one unticked, Auto's included: No Theme, held until Reset To Auto; "none": that straight away)
  function toggle(id) {
    if (id === "none") return pin("none");
    const from = pinned().length ? pinIds : noneHeld() ? [] : onNow(), i = from.indexOf(id);
    const to = i >= 0 ? from.filter((x) => x !== id) : from.concat([id]);
    pin(to.length ? to : "none");
  }
  // a group's all ticked (on) or all unticked (the Theme menu's sub-category boxes, 2026-12-04, the user's), as toggle()
  // each: on Auto from the ones Auto has on, none left: No Theme
  function toggleMany(ids, on) {
    ids = (Array.isArray(ids) ? ids : []).filter((x) => typeof x === "string" && x && x !== "none");
    if (!ids.length) return;
    const from = pinned().length ? pinIds : noneHeld() ? [] : onNow();
    const to = on ? from.concat(ids.filter((x) => from.indexOf(x) < 0)) : from.filter((x) => ids.indexOf(x) < 0);
    pin(to.length ? to : "none");
  }
  // the themes the songs and dates have on now (shown and mixed, not ones waiting their turn); [] when ticked ones are held
  function onNow() {
    if (!now() || how.mode === "pinned") return [];
    return [theme].concat(extra ? [extra] : []).map((x) => x.id);
  }
  const allNames = () => theme.name + (extras.length ? extras.map((x) => " + " + x.name).join("") : extra ? " + " + extra.name : "");

  // Showing Now (Settings): what's on, and in plain words why
  function status() {
    const th = now(), C = cfg(), T = C.themes || {}, names = (l) => l.map((x) => x.name).join(", ");
    const why = (x) => {
      if (C.themeSongs !== false && hears(x)) return x.band || x.by ? `${x.name}: this ${book ? "book's author" : "song's artist"}` : `${x.name}: matches this ${book ? "book" : "song"}`;
      if (T[x.id] === "always") return `${x.name}: set to Always`;
      return x.when ? `${x.name}: in season, ${x.when()}` : x.name;
    };
    if (!th && how.mode === "none") return { name: null, lines: ["No Theme: turned off in the visualiser menu, on this device. Reset To Auto there goes back to the songs and holidays."] };
    if (!th) {
      const songs = C.themeSongs !== false, days = C.themeHolidays !== false;
      return { name: null, lines: [!songs && !days ? "Song matching and holidays are both off."
        : !songs ? "Song matching is off and no holiday is in season."
        : !days ? (heard.replace(/\|/g, "") ? "This song has no theme, and holidays are off." : "No song is playing, and holidays are off.")
        : heard.replace(/\|/g, "") ? "This song has no theme and no holiday is in season." : "No song is playing and no holiday is in season."] };
    }
    const lines = [how.mode === "pinned" ? `${allNames()}: ${extras.length ? "ticked" : "picked"} in the visualiser menu, on this device. Reset To Auto there goes back to the songs and holidays.` : why(th)];
    if (extras.length) lines.push(`Mixed: ${theme.name} leads (Vaporwave, and Flow's and Waves' own shapes); all their effects, ${uses("colours") ? "colours a minute each" : "no colours (Colours is off)"}, the others' shapes in Flow and Waves 3 minutes each.`);
    else if (extra) lines.push(why(extra));
    const parts = ["shapes", "effects"].filter(uses);
    if (how.mode === "anzac") lines.push("ANZAC Day always shows alone.");
    else if (how.mode === "mix") lines.push(`Mixed: ${[parts.length ? `${parts.join(" and ")} from both` : "", uses("colours") ? "colours swap each minute" : ""].filter(Boolean).join(", ") || "nothing, as Colours, Shapes and Effects are off"}.`);
    else if (how.mode === "turns") lines.push(`Taking Turns, 3 minutes each. Also in the rotation: ${names(how.held)}.`);
    else if (how.mode === "song") lines.push(`Song's Theme Wins: ${names(how.held)} held back.`);
    else if (how.mode === "holiday") lines.push(`Holiday Wins: ${names(how.held)} held back.`);
    else if (how.count > 1 && how.mode !== "pinned") lines.push(`${how.count} themes are on, taking turns every 3 minutes.`);
    const off = [["colours", "Colours"], ["shapes", "Shapes"], ["effects", "Effects"]].filter(([k]) => !uses(k)).map(([, l]) => l);
    if (off.length) lines.push(`Not changing: ${off.join(", ")}.`);
    return { name: allNames(), lines };
  }

  // ---- the effects layer: a 2D canvas over the visualiser, cleared and drawn each frame
  let fxFor = null, parts = [], sparks = [], lastBurst = -9, clock = 0, wind = 0, bolts = [], rings = [], burstN = 0, nextTri = null;
  let cncZap = null;                                   // (Command & Conquer's laser: where it runs)
  let gunAt = null;                                    // (a C&C tower on screen: where its tip is, 0-1 across and down; gun() from Waves and Flow)
  const rnd = (a, b) => a + Math.random() * (b - a);
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const FW = {                                       // fireworks' colours, by theme
    newyear: ["#ffd700", "#f5f5f5", "#ff4fa3", "#39d0ff", "#ffb347"].map(hex),
    july4: ["#ff2a3d", "#ffffff", "#3d6bff"].map(hex),
    australia: ["#00a651", "#ffcd00", "#ffffff"].map(hex),
  };
  // the effect's things, made afresh when the theme (or how many: lite) changes
  function setUp(fx, lite) {
    const k = lite ? 0.6 : 1, n = (x) => Math.round(x * k);
    parts = []; sparks = []; bolts = []; rings = [];
    const add = (count, make) => { for (let i = 0; i < count; i++) parts.push(make(i)); };
    if (fx === "snow") add(n(90), () => ({ x: Math.random(), y: Math.random(), r: rnd(0.5, 1.5), vy: rnd(0.04, 0.1), ph: rnd(0, TAU), rot: rnd(0, TAU) }));
    if (fx === "bats") {
      add(n(7), () => ({ kind: "bat", x: Math.random(), y: rnd(0.08, 0.6), vx: rnd(0.03, 0.07) * (Math.random() < 0.5 ? -1 : 1), s: rnd(3, 6), ph: rnd(0, TAU), fl: rnd(7, 11) }));
      add(n(26), () => ({ kind: "ember", x: Math.random(), y: Math.random(), vy: rnd(0.02, 0.06), r: rnd(0.2, 0.5), ph: rnd(0, TAU) }));
    }
    if (fx === "holy") add(n(40), () => ({ x: Math.random(), y: Math.random(), vy: rnd(0.01, 0.03), r: rnd(0.15, 0.45), ph: rnd(0, TAU) }));   // (motes of light)
    if (fx === "eggs") {
      const P = ["#f8bbd0", "#e1bee7", "#b3e5fc", "#c8e6c9", "#fff59d", "#ffccbc"].map(hex);
      add(n(12), (i) => ({ x: Math.random(), y: Math.random() * 1.2 - 0.1, vy: rnd(0.02, 0.045), s: rnd(2.5, 4.5), rot: rnd(-0.5, 0.5), ph: rnd(0, TAU),
        c1: P[i % P.length], c2: P[(i + 2 + Math.floor(Math.random() * 3)) % P.length], band: Math.floor(Math.random() * 3) }));
    }
    if (fx === "newyear") add(n(60), () => confetti());
    if (fx === "july4") add(n(22), () => ({ x: Math.random(), y: rnd(0.02, 0.35), r: rnd(0.4, 0.9), ph: rnd(0, TAU), sp: rnd(1, 3) }));
    if (fx === "dotd") add(n(40), () => petal());
    if (fx === "ki") add(n(50), () => ki());
    if (fx === "hyrule") { add(n(26), () => ({ kind: "shard", ...shard() })); add(n(8), () => ({ kind: "fairy", ...fairy() })); }
    if (fx === "mario") add(n(14), () => ({ kind: "coin", ...coinPart(), y: Math.random() }));
    if (fx === "topgun") { add(n(18), () => ({ kind: "star", x: Math.random(), y: rnd(0.02, 0.4), r: rnd(0.4, 0.9), ph: rnd(0, TAU), sp: rnd(1, 3) })); add(1, () => ({ kind: "jets", wait: 2 })); }
    if (fx === "pokemon") add(n(22), () => ({ x: Math.random(), y: Math.random(), vy: rnd(0.02, 0.06), s: rnd(0.8, 1.6), ph: rnd(0, TAU), sp: rnd(0.4, 1.2) }));
    if (fx === "sonic") { add(n(10), () => ({ kind: "ring", ...ringPart() })); add(n(16), () => ({ kind: "line", x: Math.random(), y: Math.random(), l: rnd(6, 16), v: rnd(0.4, 0.9) })); }
    if (fx === "doom" || fx === "acdc") add(n(fx === "doom" ? 40 : 24), () => ({ x: Math.random(), y: Math.random(), vy: rnd(0.05, 0.12), r: rnd(0.2, 0.6), ph: rnd(0, TAU) }));
    if (fx === "foofighters") add(n(14), () => ({ x: Math.random(), y: Math.random(), vy: rnd(0.012, 0.03), r: rnd(0.8, 2.2), ph: rnd(0, TAU), b: Math.floor(rnd(0, 64)) }));
    if (fx === "shootingstars") { add(n(60), () => ({ kind: "star", x: Math.random(), y: Math.random(), r: rnd(0.12, 0.4), ph: rnd(0, TAU), sp: rnd(0.6, 2.5) }));
      add(lite ? 3 : 5, () => ({ kind: "meteor", on: false, wait: rnd(0.5, 4) })); }
    if (fx === "cnc") {                              // (Tiberium crystals along the bottom, sparks drifting up from them)
      add(n(26), (i) => ({ kind: "crystal", x: Math.random(), h: rnd(0.04, 0.16), w: rnd(0.012, 0.03), tilt: rnd(-0.5, 0.5), ph: rnd(0, TAU), b: Math.floor(rnd(0, 64)),
        tone: [0, 0, 0, 1][i % 4] }));   // (green, some blue: the two canon Tiberiums)
      add(n(30), (i) => ({ kind: "spark", x: Math.random(), y: rnd(0.6, 1), vy: rnd(0.03, 0.08), r: rnd(0.15, 0.45), ph: rnd(0, TAU),
        col: [[120, 255, 110], [120, 255, 110], [120, 255, 110], [110, 190, 255]][i % 4] })); }   // (green, some blue, like the crystals)
    if (fx === "marvel") add(n(36), (i) => ({ x: Math.random(), y: Math.random(), vy: rnd(0.02, 0.07), r: rnd(0.15, 0.5), ph: rnd(0, TAU),
      col: [[255, 70, 50], [255, 190, 60], [255, 70, 50], [140, 220, 255]][i % 4] }));   // (embers: red, gold, some arc blue)
    if (fx === "starwars") add(n(110), () => ({ x: rnd(-1, 1), y: rnd(-1, 1), z: rnd(0.1, 1) }));
    if (fx === "metallica") add(n(30), () => ({ x: Math.random(), y: Math.random(), vy: rnd(0.01, 0.03), r: rnd(0.15, 0.4), rot: rnd(0, TAU), vr: rnd(-1, 1), ph: rnd(0, TAU) }));
    if (fx === "pinkfloyd") { add(n(40), () => ({ kind: "star", x: Math.random(), y: rnd(0, 0.7), r: rnd(0.15, 0.45), ph: rnd(0, TAU), sp: rnd(0.5, 2) })); add(1, () => ({ kind: "pig", wait: 5 })); }
    if (fx === "valentine") add(n(20), () => heartPart());
    if (fx === "stpatricks") { add(n(16), () => ({ kind: "clover", ...leaf() })); add(n(14), () => ({ kind: "glint", x: Math.random(), y: Math.random(), r: rnd(0.4, 0.9), ph: rnd(0, TAU), sp: rnd(1, 3) })); }
    if (fx === "anzac") { add(n(11), () => ({ kind: "poppy", ...leaf(), s: rnd(2, 3.4), vy: rnd(0.012, 0.025), vr: rnd(-0.3, 0.3) })); add(n(20), () => ({ kind: "star", x: Math.random(), y: rnd(0, 0.35), r: rnd(0.15, 0.35), ph: rnd(0, TAU) })); }
    if (fx === "bolts") add(n(18), () => ({ x: Math.random(), y: Math.random(), vy: rnd(0.03, 0.08), s: rnd(0.6, 1.4), c: Math.floor(rnd(0, 5)), ph: rnd(0, TAU) }));
    if (fx === "kiss") add(n(16), () => ({ x: Math.random(), y: rnd(0.03, 0.55), r: rnd(0.6, 1.3), ph: rnd(0, TAU), sp: rnd(1, 3), spin: rnd(-0.6, 0.6) }));
    if (fx === "lp") add(n(45), () => ash());
    if (fx === "bfmv") add(n(16), () => puff(Math.random()));
    if (fx === "tdg") { add(n(20), () => ({ x: Math.random(), y: Math.random(), s: rnd(4, 9), vy: rnd(0.012, 0.03), a: rnd(0, TAU), va: rnd(-1.2, 1.2), ph: rnd(0, TAU) })); }
    if (fx === "deftones") add(n(22), () => ({ x: Math.random(), y: Math.random(), r: rnd(2, 6), vy: rnd(0.005, 0.02), ph: rnd(0, TAU), p: Math.random() }));
    if (fx === "halo") add(n(70), () => ({ x: Math.random(), y: Math.random(), r: rnd(0.15, 0.5), ph: rnd(0, TAU), sp: rnd(0.5, 2) }));
    if (fx === "plumbob") add(n(26), () => sparkle(Math.random()));
    if (fx === "fourthwing") add(lite ? 2 : 3, (i) => ({ x: rnd(-0.2, 1.2), y: rnd(0.08, 0.32), vx: (i % 2 ? -1 : 1) * rnd(0.03, 0.055), s: rnd(0.6, 1.1), ph: rnd(0, TAU), c: i % 3 }));
    if (fx === "geass") add(n(22), () => ({ x: Math.random(), y: Math.random(), vy: rnd(0.015, 0.04), r: rnd(0.25, 0.6), ph: rnd(0, TAU), c: Math.random() < 0.6 ? 0 : 1 }));   // (motes)
    if (fx === "duel") add(n(24), () => ({ x: Math.random(), y: Math.random(), vy: rnd(0.01, 0.03), r: rnd(0.2, 0.55), ph: rnd(0, TAU), c: Math.random() < 0.65 ? 0 : 1 }));   // (gold and violet motes)
    if (fx === "gundam") add(n(24), () => ({ x: Math.random(), y: Math.random(), r: rnd(0.15, 0.4), ph: rnd(0, TAU), sp: rnd(0.6, 1.8) }));   // (Minovsky motes)
    if (fx === "fvj") add(n(30), () => ({ x: Math.random(), y: Math.random(), vy: rnd(0.03, 0.08), r: rnd(0.2, 0.55), ph: rnd(0, TAU) }));   // (embers)
    if (fx === "hp") add(n(16), () => ({ x: rnd(0.04, 0.96), y: rnd(0.06, 0.5), ph: rnd(0, TAU), s: rnd(0.6, 1.2) }));
    if (fx === "gta") { add(n(26), () => ({ x: Math.random(), y: rnd(0.45, 1), r: rnd(0.25, 0.7), ph: rnd(0, TAU), sp: rnd(0.8, 2.4), c: Math.random() < 0.5 ? 0 : 1 })); gtaWanted = 0; gtaCool = 0; }
    if (fx === "ssp") { add(n(30), () => fleck(Math.random())); add(lite ? 1 : 2, (i) => ({ kind: "plane", wait: 3 + i * 12 })); }
    if (fx === "disturbed") add(n(34), () => ({ x: Math.random(), y: Math.random(), vy: rnd(0.04, 0.1), r: rnd(0.2, 0.55), ph: rnd(0, TAU) }));
  }
  const ash = () => ({ x: Math.random(), y: rnd(-0.1, 1), vy: rnd(0.015, 0.045), s: rnd(0.2, 0.55), rot: rnd(0, TAU), vr: rnd(-1.5, 1.5), ph: rnd(0, TAU), g: Math.round(rnd(90, 190)) });
  const puff = (y) => ({ x: Math.random(), y: 1 + y * 0.4, vy: rnd(0.02, 0.05), r: rnd(3, 7), ph: rnd(0, TAU) });
  const fleck = (y) => ({ kind: "fleck", x: Math.random(), y, vy: rnd(0.008, 0.025), r: rnd(0.15, 0.4), ph: rnd(0, TAU), sp: rnd(1.5, 4) });
  const SSP = ["#ff2b8c", "#2440ff", "#18d64c"].map(hex), SSP_GOLD = hex("#d8ad45");
  // a little plane seen from above, nose up (-y), a unit wide each side
  const PLANE_TOP = ((h) => h.concat(h.slice(0, -1).reverse().map(([x, y]) => [-x, y])))(
    [[0, -1], [0.12, -0.88], [0.13, -0.42], [0.92, -0.36], [1, -0.27], [0.92, -0.18], [0.13, -0.12], [0.08, 0.55], [0.34, 0.6], [0.36, 0.72], [0.06, 0.76], [0, 0.85]]);
  // The Sims: its green; a sparkle rising; the plumbob as a gem (a six-sided diamond, its facets lit from the
  // upper left, turning: spin), round (x, y), R its middle's radius
  const SIMS = hex("#2fbf3c");
  const sparkle = (y) => ({ x: Math.random(), y: 1.02 + y * 0.3, vy: rnd(0.03, 0.08), r: rnd(0.3, 0.8), ph: rnd(0, TAU) });
  function gem(g, x, y, R, spin, glow) {
    const n = 6, top = R * 1.55, bot = R * 2.05, tilt = 0.18, f = [];
    for (let i = 0; i < n; i++) {
      const a = spin + (i * TAU) / n, b = spin + ((i + 1) * TAU) / n, m = (a + b) / 2;
      if (Math.sin(m) < -0.15) continue;                                // (the back ones)
      const A = [x + R * Math.cos(a), y + R * tilt * Math.sin(a)], B = [x + R * Math.cos(b), y + R * tilt * Math.sin(b)];
      f.push({ z: Math.sin(m), light: 0.55 + 0.45 * Math.cos(m - 2.4), A, B });
    }
    f.sort((p, q) => p.z - q.z);
    for (const { light, A, B } of f) for (const [tip, k] of [[[x, y - top], 1.15], [[x, y + bot], 0.75]]) {
      const s = Math.min(1.35, light * k + 0.25 * glow);
      g.fillStyle = `rgb(${Math.round(Math.min(255, 40 * s + 60 * Math.max(0, s - 1)))},${Math.round(Math.min(255, 190 * s))},${Math.round(Math.min(255, 55 * s + 60 * Math.max(0, s - 1)))})`;
      g.beginPath(); g.moveTo(tip[0], tip[1]); g.lineTo(A[0], A[1]); g.lineTo(B[0], B[1]); g.closePath(); g.fill();
    }
  }
  // Fourth Wing: the dragons' shades (black, red, blue), and Violet's lightning
  const FW_SHADE = [hex("#0b0a12"), hex("#3a1216"), hex("#14223a")];
  // Harry Potter: the Great Hall's candles' cream and flame, and gold sparks
  // Freddy vs Jason: the boiler room's embers, and the claw's cuts (blood-red, steel-edged)
  // Code Geass: the Geass's red and Zero's violet; Gundam: the beam's pink, the motes' pale blue
  const GEASS_C = [hex("#ff1f3a"), hex("#a64dff")], GUN_BEAM = hex("#ff4fd8"), GUN_MOTE = hex("#9fe8ff");
  // The Geass sigil, the red bird, in units (about -1 to 1 across): a teardrop body, point up, and two wings sweeping
  // out and up from its middle to high, pointed tips
  function geassSigil(g, a) {
    g.beginPath();
    g.moveTo(0, -0.55); g.quadraticCurveTo(0.22, 0.05, 0, 0.45); g.quadraticCurveTo(-0.22, 0.05, 0, -0.55); g.closePath();
    for (const s of [-1, 1]) { g.moveTo(0.08 * s, 0.05); g.quadraticCurveTo(0.55 * s, 0.2, 1.05 * s, -0.55); g.quadraticCurveTo(0.6 * s, -0.05, 0.1 * s, -0.12); g.closePath(); }
    g.shadowColor = rgba(GEASS_C[0], a); g.shadowBlur = 30;
    g.fillStyle = rgba(GEASS_C[0], 0.9 * a); g.fill();
    g.lineWidth = 0.04; g.strokeStyle = rgba([255, 200, 210], 0.9 * a); g.stroke();
    g.shadowBlur = 0;
  }
  // Yu-Gi-Oh!: the Millennium Puzzle's gold and the Shadow Realm's violet; a Duel Monsters card, in units (-0.7 to 0.7
  // across, -1 to 1 down), its back (brown, the dark swirl's oval) while side >= 0, its face (gold frame, a violet
  // picture, the text box) once it's turned
  const DUEL_C = [hex("#ffd23a"), hex("#b04dff")], DUEL_BACK = hex("#6b3a17"), DUEL_FRAME = hex("#e8b83a");
  function duelCard(g, a, side) {
    g.shadowColor = rgba(DUEL_C[0], a); g.shadowBlur = 24;
    g.fillStyle = rgba(side >= 0 ? DUEL_BACK : DUEL_FRAME, 0.92 * a); g.fillRect(-0.7, -1, 1.4, 2); g.shadowBlur = 0;
    g.lineWidth = 0.08; g.strokeStyle = rgba([255, 236, 170], 0.95 * a); g.strokeRect(-0.7, -1, 1.4, 2);
    if (side >= 0) {
      g.fillStyle = rgba([24, 12, 6], 0.9 * a); g.beginPath(); g.ellipse(0, 0, 0.42, 0.62, 0, 0, TAU); g.fill();
      g.lineWidth = 0.05; g.strokeStyle = rgba(DUEL_C[0], 0.9 * a); g.stroke();
    } else {
      g.fillStyle = rgba(DUEL_C[1], 0.9 * a); g.fillRect(-0.52, -0.7, 1.04, 0.9);
      g.fillStyle = rgba([245, 230, 200], 0.85 * a); g.fillRect(-0.52, 0.32, 1.04, 0.52);
    }
  }
  const FVJ_EMBER = hex("#ff7a1a"), FVJ_BLOOD = hex("#9e0d0d"), FVJ_STEEL = hex("#e8eef5");
  const HP_WAX = hex("#f3ead2"), HP_FLAME = hex("#ffc04a"), HP_GOLD = hex("#ffd86b");
  // Grand Theft Auto: Vice City's neon pink and teal, the wanted level's gold stars
  const GTA_PINK = hex("#ff3fa4"), GTA_TEAL = hex("#22e4d4"), GTA_GOLD = hex("#ffd23f");
  let gtaWanted = 0, gtaCool = 0, gtaHit = -9;
  // Halo: its stars, and the ring's pulse
  const HALO_STAR = [215, 235, 255];
  const FLAME = [[255, 240, 160], [255, 190, 40], [255, 110, 10], [210, 30, 0]];
  const confetti = () => ({ x: Math.random(), y: rnd(-0.2, 1), vy: rnd(0.05, 0.12), w: rnd(0.6, 1.2), h: rnd(0.3, 0.6), rot: rnd(0, TAU), vr: rnd(-3, 3),
    flip: rnd(0, TAU), vf: rnd(3, 7), c: ["#ffd700", "#e8e8e8", "#ff4fa3", "#39d0ff", "#c0c0c0", "#ffb347"].map(hex)[Math.floor(Math.random() * 6)] });
  const petal = () => ({ x: Math.random(), y: rnd(-0.2, 1), vy: rnd(0.03, 0.07), s: rnd(0.7, 1.4), rot: rnd(0, TAU), vr: rnd(-2, 2), ph: rnd(0, TAU),
    c: ["#ff8c00", "#ffb000", "#ff6a00", "#ffc300"].map(hex)[Math.floor(Math.random() * 4)] });
  const ki = () => ({ x: rnd(0.05, 0.95), y: rnd(0, 1.1), vy: rnd(0.15, 0.4), l: rnd(1.5, 4), c: Math.random() < 0.7 ? [255, 214, 64] : Math.random() < 0.5 ? [255, 255, 255] : [90, 180, 255] });
  const RANGERS = ["#e10600", "#1f5bff", "#ffd400", "#ff5fa8", "#00b050"].map(hex);
  // the six medallions' colours: forest, fire, water, shadow, spirit, light
  const SAGES = ["#2bb24c", "#e8401c", "#2f7bff", "#8a3ccf", "#ff9a1f", "#ffe14d"].map(hex);
  const GOLD = hex("#ffd34d");
  const COIN_GOLD = hex("#ffc61a"), STAR_GOLD = hex("#ffe23d");
  // Top Gun's F-14 from above, nose up (+y), a unit long each way: traced from the user's 3D print kit (2026-11-10)
  const F14_FX = [[0,0.95],[-0.08,0.36],[-0.17,0.35],[-0.33,-0.07],[-0.89,-0.31],[-0.94,-0.46],[-0.25,-0.38],[-0.24,-0.54],[-0.43,-0.78],[-0.43,-0.95],[-0.21,-0.82],[-0.16,-0.92],[-0.08,-0.8],[0,-0.8],[0.08,-0.8],[0.16,-0.92],[0.21,-0.82],[0.43,-0.95],[0.43,-0.78],[0.24,-0.54],[0.25,-0.38],[0.94,-0.47],[0.89,-0.31],[0.33,-0.07],[0.17,0.35],[0.08,0.36]];
  // ---- ten more (2026-11-10): Pokémon, Sonic, Doom, Star Wars, Metallica, Pink Floyd, AC/DC, Valentine's Day,
  // St Patrick's Day, ANZAC Day. Their things: StormAmp's own simple drawings (a heart, a clover, a poppy, a gold
  // ring, a pig balloon, lightning), no logos
  let lastShot = -9;
  // Vaporwave's scenery (2026-11-27, the user's: planes and the like lined up with its skylines): while it shows, its
  // horizon, the top of its skyline and what stands in front of the sky (scenery() in vizvapor.js); the sky things
  // (planes, jets, bats, stars, fireworks, a glow low in the sky) are drawn on sky (a canvas of their own), what's in
  // front cut out of it, then put behind the rest of the effects. Without it, as before.
  // Thunderstorm too (2026-12-04, the user's: Top Gun's jets across the sky, not over the whole picture): its scenery
  // (VizScene.stormScenery(), the picture's own skyline) is flyOnly: only the flyers (planes, jets, bats, dragons: fly
  // set) go behind it and keep to its band; glows, stars and fireworks there stay as they were
  let scen = null, sky = null, skyG = null, skyUsed = false;
  function skyFor(g, fly) {
    if (!scen || (scen.flyOnly && !fly)) return g;
    skyUsed = true;
    skyG.setTransform(1, 0, 0, 1, 0, 0); skyG.globalCompositeOperation = "source-over"; skyG.globalAlpha = 1;
    return skyG;
  }
  // a little plane side-on, nose to +x (forward), up -y; and the F-14 side-on (StormAmp's own drawings), each a unit
  // long each way: for Vaporwave, where they fly across past the buildings
  const PLANE_SIDE = [[1, 0], [0.93, -0.06], [0.78, -0.09], [-0.68, -0.09], [-0.88, -0.44], [-0.99, -0.44], [-0.95, -0.06], [-1, 0], [-0.9, 0.05], [-0.6, 0.09], [0.78, 0.09], [0.95, 0.05]];
  const PLANE_SIDE_WING = [[0.22, 0.04], [-0.2, 0.22], [-0.34, 0.22], [-0.08, 0.04]];
  const F14_SIDE = [[1, 0.02], [0.82, -0.04], [0.62, -0.1], [0.5, -0.19], [0.34, -0.2], [0.22, -0.11], [-0.5, -0.1], [-0.76, -0.5], [-0.92, -0.5], [-0.88, -0.1], [-0.98, -0.07], [-0.98, 0.08], [-0.62, 0.12], [0.3, 0.12], [0.66, 0.07]];
  const F14_SIDE_WING = [[0.12, 0.03], [-0.46, 0.17], [-0.62, 0.17], [-0.34, 0.03]];
  const F14_CANOPY = [[0.6, -0.1], [0.49, -0.18], [0.36, -0.185], [0.28, -0.11]];
  // a shape side-on at (x, y), s its half length, dir +1 heading right, -1 left
  function sidePath(g, P, x, y, s, dir) {
    g.beginPath(); P.forEach(([px, py], k) => (k ? g.lineTo(x + dir * px * s, y + py * s) : g.moveTo(x + dir * px * s, y + py * s))); g.closePath();
  }
  // (the extra's effects: their things kept in a set of their own, swapped in to draw them)
  const state = () => ({ fxFor, parts, sparks, lastBurst, clock, wind, bolts, rings, burstN, nextTri, lastShot });
  const use = (s) => { ({ fxFor, parts, sparks, lastBurst, clock, wind, bolts, rings, burstN, nextTri, lastShot } = s); };
  let extraFx = [];                                  // (one set for each theme mixed in)
  const ringPart = () => ({ x: Math.random(), y: rnd(0, 1.1), vy: rnd(0.03, 0.06), r: rnd(1.6, 2.6), spin: rnd(0, TAU), sp: rnd(2.5, 4) });
  const HEARTS = ["#ff2d55", "#ff7aa8", "#e8174a", "#ffc2d6"].map(hex);
  const heartPart = () => ({ x: Math.random(), y: rnd(0, 1.1), vy: rnd(0.03, 0.07), s: rnd(1.2, 2.6), ph: rnd(0, TAU), rot: rnd(-0.3, 0.3), c: HEARTS[Math.floor(Math.random() * 4)] });
  const leaf = () => ({ x: Math.random(), y: rnd(-0.1, 1), vy: rnd(0.02, 0.05), s: rnd(1.4, 2.6), rot: rnd(0, TAU), vr: rnd(-1, 1), ph: rnd(0, TAU) });
  // a heart, its point down (+y), about a unit each way; added to the path being made
  const heartSub = (g) => {
    g.moveTo(0, 0.95);
    g.bezierCurveTo(-0.55, 0.5, -1.05, 0.1, -0.95, -0.35); g.bezierCurveTo(-0.85, -0.85, -0.2, -0.95, 0, -0.45);
    g.bezierCurveTo(0.2, -0.95, 0.85, -0.85, 0.95, -0.35); g.bezierCurveTo(1.05, 0.1, 0.55, 0.5, 0, 0.95);
    g.closePath();
  };
  // a shamrock: three heart leaves, their points in the middle; its stem
  const cloverSub = (g) => {
    for (let k = 0; k < 3; k++) { g.save(); g.rotate((k * TAU) / 3); g.translate(0, -0.52); g.scale(0.55, 0.55); heartSub(g); g.restore(); }
    g.moveTo(0.06, 0.1); g.quadraticCurveTo(0.15, 0.7, 0.35, 1.1); g.lineTo(0.27, 1.13); g.quadraticCurveTo(0.07, 0.72, -0.05, 0.12); g.closePath();
  };
  // a path of one of those round (x, y), s its size, turned rot
  const pathAt = (g, sub, x, y, s, rot) => { g.save(); g.translate(x, y); g.rotate(rot || 0); g.scale(s, s); g.beginPath(); sub(g); g.restore(); };
  // a poppy from above: four red petals, its dark middle
  function poppy(g, x, y, s, rot, a) {
    g.save(); g.translate(x, y); g.rotate(rot);
    g.fillStyle = rgba([205, 18, 40], a); g.beginPath();
    for (let k = 0; k < 4; k++) { const b = (k * TAU) / 4, px = Math.cos(b) * s * 0.45, py = Math.sin(b) * s * 0.45; g.moveTo(px + s * 0.55, py); g.arc(px, py, s * 0.55, 0, TAU); }
    g.fill();
    g.fillStyle = rgba([150, 8, 25], a * 0.8); g.beginPath();
    for (let k = 0; k < 4; k++) { const b = (k * TAU) / 4 + Math.PI / 4; g.moveTo(0, 0); g.lineTo(Math.cos(b) * s * 0.75, Math.sin(b) * s * 0.75); }
    g.lineWidth = s * 0.05; g.strokeStyle = g.fillStyle; g.stroke();
    g.fillStyle = rgba([22, 14, 16], a); g.beginPath(); g.arc(0, 0, s * 0.27, 0, TAU); g.fill();
    g.restore();
  }
  // Sonic's gold ring, turning (spin), r its radius
  function goldRing(g, x, y, r, spin, a) {
    const w = Math.max(0.12, Math.abs(Math.cos(spin))) * r;
    g.strokeStyle = rgba([255, 190, 0], a); g.lineWidth = r * 0.32; g.beginPath(); g.ellipse(x, y, w, r, 0, 0, TAU); g.stroke();
    g.strokeStyle = rgba([255, 250, 205], a * 0.85); g.lineWidth = r * 0.1; g.beginPath(); g.ellipse(x, y, w * 0.98, r * 0.98, 0, Math.PI * 1.05, Math.PI * 1.6); g.stroke();
  }
  // a pink pig balloon, side on, facing dir (1: right), s its half length
  function pig(g, x, y, s, dir, a) {
    g.save(); g.translate(x, y); g.scale(dir * s, s);
    g.fillStyle = rgba([255, 165, 195], a); g.strokeStyle = rgba([140, 55, 85], a); g.lineWidth = 0.05; g.lineJoin = "round";
    for (const lx of [-0.55, -0.25, 0.3, 0.6]) { g.beginPath(); g.rect(lx - 0.08, 0.4, 0.16, 0.4); g.fill(); g.stroke(); }   // (its legs)
    g.beginPath(); g.ellipse(0, 0, 1, 0.6, 0, 0, TAU); g.fill(); g.stroke();
    g.beginPath(); g.ellipse(1.0, -0.05, 0.13, 0.2, 0, 0, TAU); g.fill(); g.stroke();                                        // (its snout)
    g.beginPath(); g.moveTo(0.5, -0.47); g.lineTo(0.7, -0.88); g.lineTo(0.8, -0.4); g.closePath(); g.fill(); g.stroke();    // (an ear)
    g.beginPath(); g.moveTo(-0.99, -0.05); g.bezierCurveTo(-1.25, -0.3, -1.3, 0.15, -1.12, 0.05); g.stroke();               // (its tail)
    g.fillStyle = rgba([40, 20, 30], a); g.beginPath(); g.arc(0.68, -0.17, 0.05, 0, TAU); g.fill();
    g.restore();
  }
  // lightning: a jagged line from one point to another; a bolt down from the top, forked, in colour c
  const zapPts = (x0, y0, x1, y1, n, j) => { const p = [[x0, y0]]; for (let i = 1; i < n; i++) { const f = i / n; p.push([x0 + (x1 - x0) * f + rnd(-j, j), y0 + (y1 - y0) * f + rnd(-j, j) * 0.3]); } p.push([x1, y1]); return p; };
  function zap(W, H, u, c) {
    const x0 = rnd(0.15, 0.85) * W, pts = zapPts(x0, -u, x0 + rnd(-15, 15) * u, H * rnd(0.55, 0.9), 12, 4 * u), forks = [];
    for (let k = 0; k < 2; k++) { const s = pts[3 + Math.floor(Math.random() * 6)]; forks.push(zapPts(s[0], s[1], s[0] + rnd(-14, 14) * u, s[1] + rnd(8, 20) * u, 5, 2.5 * u)); }
    bolts.push({ pts, forks, age: 0, c, w: u * 0.4 });
  }
  function drawZaps(g, dt) {
    g.lineJoin = "round"; g.lineCap = "round";
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i]; b.age += dt / 0.45;
      if (b.age >= 1) { bolts.splice(i, 1); continue; }
      for (const pts of [b.pts].concat(b.forks || [])) for (const [w, c, a] of [[b.w * 4, b.c, 0.4], [b.w, [255, 255, 255], 0.95]]) {
        g.strokeStyle = rgba(c, a * (1 - b.age) * (pts === b.pts ? 1 : 0.6)); g.lineWidth = pts === b.pts ? w : w * 0.6;
        g.beginPath(); pts.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
      }
    }
  }
  const coinPart = () => ({ x: Math.random(), y: rnd(0, 1.1), vy: rnd(0.02, 0.05), r: rnd(1, 1.8), sp: rnd(2, 4), ph: rnd(0, TAU) });
  const shard = () => ({ x: Math.random(), y: rnd(0, 1.1), vy: rnd(0.02, 0.05), s: rnd(1, 2.2), rot: rnd(0, TAU), vr: rnd(-1, 1), ph: rnd(0, TAU) });
  const fairy = () => ({ x: Math.random(), y: rnd(0.15, 0.85), ph: rnd(0, TAU), sp: rnd(0.3, 0.7), c: Math.random() < 0.5 ? [200, 235, 255] : [255, 190, 230] });
  // a triangle, point up, round (x, y)
  const triPath = (g, x, y, s, rot) => { g.beginPath(); for (let i = 0; i < 3; i++) { const a = rot - Math.PI / 2 + (i * TAU) / 3; i ? g.lineTo(x + s * Math.cos(a), y + s * Math.sin(a)) : g.moveTo(x + s * Math.cos(a), y + s * Math.sin(a)); } g.closePath(); };

  // a firework: sparks from a burst somewhere high, falling and fading
  function burst(W, H, cols, lite) {
    const bx = rnd(0.15, 0.85) * W, by = rnd(0.12, 0.5) * H, c = cols[burstN++ % cols.length], sp = Math.min(W, H) * rnd(0.25, 0.4);
    for (let i = 0, m = lite ? 32 : 54; i < m; i++) {
      const a = (i / m) * TAU + rnd(0, 0.15), v = sp * rnd(0.55, 1);
      sparks.push({ x: bx, y: by, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: rnd(1, 1.6), c });
    }
  }
  function drawSparks(g, H, dt) {
    if (!sparks.length) return;
    g.globalCompositeOperation = "lighter";
    g.lineCap = "round"; g.lineWidth = Math.max(1, H / 360);
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      p.age += dt / p.life;
      if (p.age >= 1) { sparks.splice(i, 1); continue; }
      p.vx *= Math.pow(0.35, dt); p.vy = p.vy * Math.pow(0.45, dt) + H * 0.25 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      g.strokeStyle = rgba(p.c, (1 - p.age) * 1.1);
      g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 0.05, p.y - p.vy * 0.05); g.stroke();
    }
    g.globalCompositeOperation = "source-over";
  }
  // a star of n points
  function starPath(g, x, y, r, n, inner, spin) {
    g.beginPath();
    for (let i = 0; i <= n * 2; i++) { const a = spin - Math.PI / 2 + (i * Math.PI) / n, q = i % 2 ? r * inner : r; i ? g.lineTo(x + q * Math.cos(a), y + q * Math.sin(a)) : g.moveTo(x + q * Math.cos(a), y + q * Math.sin(a)); }
    g.closePath();
  }
  // a bat (u: its size), wings flapping (f: -1..1)
  function bat(g, x, y, u, f, dir) {
    g.save(); g.translate(x, y); g.scale(dir * u, u);
    g.beginPath();
    for (const s of [-1, 1]) {
      g.moveTo(0, -0.15);
      g.quadraticCurveTo(s * 0.5, -0.55 - f * 0.4, s * 1.1, -0.2 - f * 0.6);
      g.quadraticCurveTo(s * 0.9, 0.1, s * 0.7, 0.05);
      g.quadraticCurveTo(s * 0.55, 0.3, s * 0.38, 0.1);
      g.quadraticCurveTo(s * 0.2, 0.32, 0, 0.18);
    }
    g.moveTo(0.16, 0); g.ellipse(0, 0, 0.16, 0.24, 0, 0, TAU);
    g.moveTo(-0.12, -0.2); g.lineTo(-0.08, -0.36); g.lineTo(-0.03, -0.22); g.moveTo(0.12, -0.2); g.lineTo(0.08, -0.36); g.lineTo(0.03, -0.22);   // (ears)
    g.restore();
  }

  // Vaporwave showing Command & Conquer's own scenes (the Obelisk, the tank...): the theme's Tiberium and laser left off
  let showing = null;                                  // (the visualiser the effects are over: "storm", "vapor"...; showing())
  function cncHere() {
    try { return typeof VizVapor !== "undefined" && !!VizVapor.cncShown && VizVapor.cncShown(); } catch (e) { return false; }
  }
  // the Triforce already in the picture (Vaporwave's, for the sun with Zelda's): the user's, 2026-11-28, no Triforce
  // moment over it then
  function triHere() {
    try { return typeof VizVapor !== "undefined" && !!VizVapor.triShown && VizVapor.triShown(); } catch (e) { return false; }
  }

  // one frame of the theme's effects (th: the theme now) on g, W x H; lite: fewer of them (the TVs)
  // (own: Flow or Waves showing the theme's own shapes; Pink Floyd's little prism left out then, beside its big one)
  function fx(g, W, H, dt, beat, energy, lite, own) {
    g.clearRect(0, 0, W, H);
    if (!theme) return;
    skyUsed = false;
    if (scen) {
      if (!sky) { sky = document.createElement("canvas"); skyG = sky.getContext("2d"); }
      if (sky.width !== W || sky.height !== H) { sky.width = W; sky.height = H; }
      skyG.setTransform(1, 0, 0, 1, 0, 0); skyG.clearRect(0, 0, W, H);
    }
    try {
      layer(theme, g, W, H, dt, beat, energy, lite, own);
      // (on top: the themes ticked with it, else a holiday's, or the theme's own second effect)
      const exs = extras.length ? extras : extra ? [extra] : theme.mixFx ? [{ fx: theme.mixFx }] : [];
      if (!exs.length) { extraFx = []; return; }
      extraFx.length = exs.length;
      const mine = state();
      try {
        for (let i = 0; i < exs.length; i++) {
          use(extraFx[i] || { fxFor: null, parts: [], sparks: [], lastBurst: -9, clock: 0, wind: 0, bolts: [], rings: [], burstN: 0, nextTri: null, lastShot: -9 });
          try { layer(exs[i], g, W, H, dt, beat, energy, true, own); } finally { extraFx[i] = state(); }
        }
      } finally { use(mine); }
    } finally {
      if (scen && skyUsed) {                         // (what stands in front cut out of the sky things; them behind the rest)
        skyG.setTransform(1, 0, 0, 1, 0, 0); skyG.globalAlpha = 1; skyG.globalCompositeOperation = "destination-out";
        scen.front(skyG, W, H);
        skyG.globalCompositeOperation = "source-over";
        g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = "destination-over"; g.drawImage(sky, 0, 0); g.restore();
      }
    }
  }
  function layer(th, g, W, H, dt, beat, energy, lite, own) {
    const key = th.fx + (lite ? "-lite" : "");
    if (key !== fxFor) { fxFor = key; setUp(th.fx, lite); }
    clock += dt;
    const t = clock, u = Math.min(W, H) / 100;       // (u: a hundredth of the shorter side)
    const strong = beat > 0.35;
    const g0 = g, GY = scen && !scen.flyOnly ? scen.hz * H : H;      // (GY: the ground's line: Vaporwave's horizon, else the bottom)
    // (Vaporwave: somewhere lo..hi about its skyline's usual height, in the sky: planes and bats fly along it, in and
    // out behind the taller buildings and peaks, the user's 2026-11-27; never above the top tenth or below the horizon)
    // (Thunderstorm's: anywhere in its band, the picture's open sky)
    const alongSky = (lo, hi) => { if (scen.band) return rnd(scen.band[0], scen.band[1]); const L = scen.line; return rnd(Math.max(0.08, Math.min(L + lo, scen.hz - 0.05)), Math.max(0.1, Math.min(L + hi, scen.hz - 0.03))); };
    g.save();
    switch (th.fx) {
      case "snow": {                                 // snow, falling, blown about on a beat
        wind = wind * Math.pow(0.3, dt) + beat * 0.25 * (Math.random() < 0.5 ? -1 : 1);
        g.lineCap = "round"; g.lineWidth = Math.max(1, u * 0.22);
        for (const p of parts) {
          p.y += p.vy * dt * (1 + energy); p.x += (Math.sin(t * 0.7 + p.ph) * 0.012 + wind * 0.15) * dt; p.rot += dt * 0.5;
          if (p.y > 1.03) { p.y = -0.03; p.x = Math.random(); }
          if (p.x < -0.03) p.x += 1.06; else if (p.x > 1.03) p.x -= 1.06;
          const x = p.x * W, y = p.y * H, r = p.r * u;
          g.strokeStyle = `rgba(235,242,255,${(0.55 + 0.35 * Math.sin(t * 1.5 + p.ph)).toFixed(2)})`;
          g.beginPath();
          for (let a = 0; a < 3; a++) { const an = p.rot + (a * Math.PI) / 3; g.moveTo(x - Math.cos(an) * r, y - Math.sin(an) * r); g.lineTo(x + Math.cos(an) * r, y + Math.sin(an) * r); }
          g.stroke();
        }
        break;
      }
      case "bats": {                                 // bats flitting across, embers rising
        for (const p of parts) {
          if (p.kind === "ember") {
            p.y -= p.vy * dt * (1 + energy * 2); if (p.y < -0.02) { p.y = 1.02; p.x = Math.random(); }
            g.fillStyle = `rgba(255,${Math.round(110 + 60 * Math.sin(t * 3 + p.ph))},20,${(0.35 + 0.35 * Math.sin(t * 2 + p.ph) ** 2).toFixed(2)})`;
            g.beginPath(); g.arc(p.x * W + Math.sin(t + p.ph) * u, p.y * H, p.r * u, 0, TAU); g.fill();
          }
        }
        g = skyFor(g, true);                         // (in the sky: behind Vaporwave's buildings, above its horizon)
        g.fillStyle = "rgba(18,6,24,0.92)"; g.strokeStyle = "rgba(255,140,30,0.6)"; g.lineWidth = Math.max(1, u * 0.18);
        const batY = () => (scen ? alongSky(-0.2, 0.02) : rnd(0.08, 0.6));
        for (const p of parts) {
          if (p.kind !== "bat") continue;
          p.x += p.vx * dt * (1 + beat); p.ph += dt * p.fl * (1 + energy);
          if (p.x > 1.08) { p.x = -0.08; p.y = batY(); } else if (p.x < -0.08) { p.x = 1.08; p.y = batY(); }
          bat(g, p.x * W, (p.y + 0.03 * Math.sin(p.ph * 0.25)) * H, p.s * u, Math.sin(p.ph), Math.sign(p.vx));
          g.fill(); g.stroke();
        }
        break;
      }
      case "holy": {                                 // light rays down from above, slowly swaying, brighter with the music; gold motes rising
        const sk = skyFor(g), ox = W * 0.5, oy = -H * 0.2, reach = Math.hypot(W, H) * 1.3;
        sk.globalCompositeOperation = "lighter";
        for (let i = 0; i < 9; i++) {
          const a = Math.PI / 2 + (i - 4) * 0.16 + 0.05 * Math.sin(t * 0.15 + i * 1.7), w = 0.035 + 0.02 * Math.sin(t * 0.3 + i), al = (0.05 + 0.05 * energy + (strong ? 0.03 : 0)) * (0.6 + 0.4 * Math.sin(t * 0.4 + i * 2.3) ** 2);
          const gr = sk.createLinearGradient(ox, oy, ox + Math.cos(a) * reach * 0.6, oy + Math.sin(a) * reach * 0.6);
          gr.addColorStop(0, `rgba(255,236,170,${al.toFixed(3)})`); gr.addColorStop(1, "rgba(255,220,140,0)");
          sk.fillStyle = gr; sk.beginPath(); sk.moveTo(ox, oy);
          sk.lineTo(ox + Math.cos(a - w) * reach, oy + Math.sin(a - w) * reach); sk.lineTo(ox + Math.cos(a + w) * reach, oy + Math.sin(a + w) * reach); sk.closePath(); sk.fill();
        }
        sk.globalCompositeOperation = "source-over";
        for (const p of parts) {
          p.y -= p.vy * dt * (1 + energy); if (p.y < -0.02) { p.y = 1.02; p.x = Math.random(); }
          g.fillStyle = `rgba(255,226,150,${(0.25 + 0.45 * Math.sin(t * 1.3 + p.ph) ** 2).toFixed(2)})`;
          g.beginPath(); g.arc((p.x + 0.01 * Math.sin(t * 0.5 + p.ph)) * W, p.y * H, p.r * u, 0, TAU); g.fill();
        }
        break;
      }
      case "eggs": {                                 // eggs drifting down, swaying
        g.lineWidth = Math.max(1, u * 0.3);
        for (const p of parts) {
          p.y += p.vy * dt; if (p.y > 1.12) { p.y = -0.1; p.x = Math.random(); }
          const x = p.x * W + Math.sin(t * 0.6 + p.ph) * u * 2, y = p.y * H, s = p.s * u;
          g.save(); g.translate(x, y); g.rotate(p.rot + 0.25 * Math.sin(t * 0.8 + p.ph));
          g.beginPath(); g.ellipse(0, 0, s * 0.72, s, 0, 0, TAU);
          g.fillStyle = rgba(p.c1, 0.9); g.fill();
          g.clip();
          g.strokeStyle = rgba(p.c2, 0.95); g.fillStyle = rgba(p.c2, 0.95);
          g.beginPath();
          if (p.band === 0) for (let i = 0; i <= 8; i++) { const xx = -s + (i / 8) * 2 * s, yy = (i % 2 ? -1 : 1) * s * 0.14; i ? g.lineTo(xx, yy) : g.moveTo(xx, yy); }
          else if (p.band === 1) { g.moveTo(-s, -s * 0.2); g.lineTo(s, -s * 0.2); g.moveTo(-s, s * 0.2); g.lineTo(s, s * 0.2); }
          else for (let i = -1; i <= 1; i++) { g.moveTo(i * s * 0.3 + s * 0.12, 0); g.arc(i * s * 0.3, 0, s * 0.12, 0, TAU); }
          if (p.band === 2) g.fill(); else g.stroke();
          g.restore();
        }
        break;
      }
      case "australia": {                            // the Southern Cross, twinkling; fireworks on a strong beat
        g = skyFor(g);
        const CROSS = [[0.5, 0, 1], [0.04, 0.42, 0.9], [0.9, 0.36, 0.8], [0.54, 1, 1], [0.7, 0.6, 0.5]];
        const box = Math.min(W, H) * 0.2, ox = W - box * 1.25, oy = H * 0.07;
        g.fillStyle = "rgba(255,255,255,0.9)";
        CROSS.forEach(([x, y, s], i) => { starPath(g, ox + x * box, oy + y * box, u * 1.6 * s * (0.85 + 0.15 * Math.sin(t * 2.3 + i * 1.7)), 7, 0.45, 0); g.fill(); });
        if (strong && t - lastBurst > 1) { lastBurst = t; burst(W, H, FW.australia, lite); }
        drawSparks(g, H, dt);
        break;
      }
      case "july4": {                                // stars twinkling up high; fireworks on a strong beat
        g = skyFor(g);
        for (const p of parts) { g.fillStyle = `rgba(255,255,255,${(0.35 + 0.45 * Math.sin(t * p.sp + p.ph) ** 2).toFixed(2)})`; starPath(g, p.x * W, p.y * H, p.r * u, 5, 0.45, 0); g.fill(); }
        if (strong && t - lastBurst > 1) { lastBurst = t; burst(W, H, FW.july4, lite); }
        drawSparks(g, H, dt);
        break;
      }
      case "newyear": {                              // confetti tumbling down; fireworks on a strong beat
        for (const p of parts) {
          p.y += p.vy * dt; p.rot += p.vr * dt; p.flip += p.vf * dt;
          if (p.y > 1.05) Object.assign(p, confetti(), { y: -0.05 });
          g.save(); g.translate(p.x * W + Math.sin(t + p.flip) * u, p.y * H); g.rotate(p.rot); g.scale(1, Math.cos(p.flip));
          g.fillStyle = rgba(p.c, 0.9); g.fillRect(-p.w * u, -p.h * u, p.w * u * 2, p.h * u * 2);
          g.restore();
        }
        if (strong && t - lastBurst > 1) { lastBurst = t; burst(W, H, FW.newyear, lite); }
        drawSparks(skyFor(g), H, dt);                // (the fireworks in the sky: behind Vaporwave's buildings)
        break;
      }
      case "dotd": {                                 // papel picado bunting along the top, marigold petals falling
        const C = ["#e6007e", "#ff8c00", "#00b3b3", "#7b2cbf", "#ffc300", "#2bb24c"].map(hex);
        const fw = u * 7, n = Math.ceil(W / fw), sway = Math.sin(t * 0.8) * u * 0.6;
        for (let i = 0; i < n; i++) {
          const x0 = i * fw, sag = Math.sin((i + 0.5) / n * Math.PI) * u * 3, y0 = u * 1.5 + sag + sway * Math.sin(i), fh = u * 6;
          g.fillStyle = rgba(C[i % C.length], 0.85);
          g.beginPath(); g.moveTo(x0 + fw * 0.06, y0); g.lineTo(x0 + fw * 0.94, y0); g.lineTo(x0 + fw * 0.94, y0 + fh);
          for (let z = 0; z <= 6; z++) g.lineTo(x0 + fw * (0.94 - z * 0.88 / 6), y0 + fh - (z % 2 ? u * 0.8 : 0));
          g.closePath(); g.fill();
          g.globalCompositeOperation = "destination-out";       // (its cut-out pattern: holes through it)
          g.beginPath();
          for (const [hx, hy, hr] of [[0.5, 0.45, 0.14], [0.27, 0.3, 0.07], [0.73, 0.3, 0.07], [0.27, 0.65, 0.07], [0.73, 0.65, 0.07]]) { g.moveTo(x0 + fw * hx + fw * hr, y0 + fh * hy); g.arc(x0 + fw * hx, y0 + fh * hy, fw * hr, 0, TAU); }
          g.fill();
          g.globalCompositeOperation = "source-over";
        }
        g.strokeStyle = "rgba(255,255,255,0.35)"; g.lineWidth = Math.max(1, u * 0.15);
        g.beginPath(); for (let i = 0; i <= n; i++) { const y = u * 1.5 + Math.sin(i / n * Math.PI) * u * 3; i ? g.lineTo(i * fw, y) : g.moveTo(0, y); } g.stroke();
        for (const p of parts) {
          p.y += p.vy * dt; p.rot += p.vr * dt; if (p.y > 1.05) Object.assign(p, petal(), { y: -0.03 });
          g.save(); g.translate(p.x * W + Math.sin(t * 0.9 + p.ph) * u * 1.5, p.y * H); g.rotate(p.rot);
          g.fillStyle = rgba(p.c, 0.85); g.beginPath(); g.ellipse(0, 0, p.s * u * 0.9, p.s * u * 0.45, 0, 0, TAU); g.fill();
          g.restore();
        }
        break;
      }
      case "ki": {                                   // energy rising, faster with the music; a ring of power bursting out on a strong beat
        g.globalCompositeOperation = "lighter"; g.lineCap = "round"; g.lineWidth = Math.max(1, u * 0.3);
        for (const p of parts) {
          p.y -= p.vy * dt * (0.6 + energy * 2.2); if (p.y < -0.05) Object.assign(p, ki(), { y: 1.05 });
          const x = p.x * W + Math.sin(t * 6 + p.y * 20) * u * 0.4, y = p.y * H;
          g.strokeStyle = rgba(p.c, 0.65); g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + p.l * u * (0.6 + energy)); g.stroke();
        }
        if (strong && t - lastBurst > 0.6) { lastBurst = t; rings.push({ age: 0, c: Math.random() < 0.75 ? [255, 210, 60] : [80, 170, 255] }); }
        for (let i = rings.length - 1; i >= 0; i--) {
          const r = rings[i]; r.age += dt / 0.7;
          if (r.age >= 1) { rings.splice(i, 1); continue; }
          g.strokeStyle = rgba(r.c, 0.55 * (1 - r.age)); g.lineWidth = u * (2.2 * (1 - r.age) + 0.3);
          g.beginPath(); g.arc(W / 2, H / 2, Math.min(W, H) * (0.12 + 0.45 * r.age), 0, TAU); g.stroke();
        }
        break;
      }
      case "bolts": {                                // the five colours' sparks drifting up; a lightning bolt on a strong beat, the next colour each time
        g.globalCompositeOperation = "lighter";
        for (const p of parts) {
          p.y -= p.vy * dt; if (p.y < -0.03) { p.y = 1.03; p.x = Math.random(); }
          const x = p.x * W, y = p.y * H, s = p.s * u * (0.8 + 0.3 * Math.sin(t * 3 + p.ph));
          g.fillStyle = rgba(RANGERS[p.c], 0.6);
          g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s * 0.6, y); g.lineTo(x, y + s); g.lineTo(x - s * 0.6, y); g.closePath(); g.fill();
        }
        if (strong && t - lastBurst > 0.45) {
          lastBurst = t;
          const pts = [[rnd(0.2, 0.8) * W, -u]];
          for (let i = 1; i <= 9; i++) pts.push([pts[i - 1][0] + rnd(-6, 6) * u, (i / 9) * H * rnd(0.75, 0.95)]);
          bolts.push({ pts, age: 0, c: RANGERS[burstN++ % 5] });
        }
        for (let i = bolts.length - 1; i >= 0; i--) {
          const b = bolts[i]; b.age += dt / 0.45;
          if (b.age >= 1) { bolts.splice(i, 1); continue; }
          for (const [w, c, a] of [[u * 1.6, b.c, 0.45], [u * 0.45, [255, 255, 255], 0.9]]) {
            g.strokeStyle = rgba(c, a * (1 - b.age)); g.lineWidth = w; g.lineJoin = "round";
            g.beginPath(); b.pts.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
          }
        }
        break;
      }
      case "kiss": {                                 // silver stars twinkling; stage flames shooting up on a strong beat
        for (const p of parts) {
          g.fillStyle = `rgba(225,230,240,${(0.3 + 0.5 * Math.sin(t * p.sp + p.ph) ** 2).toFixed(2)})`;
          starPath(g, p.x * W, p.y * H, p.r * u * (1 + 0.4 * energy), 5, 0.42, p.spin * t); g.fill();
        }
        if (strong && t - lastBurst > 0.5) {
          lastBurst = t;
          const m = 2 + Math.floor(Math.random() * 3), lane = rnd(0, 1 / m);
          for (let i = 0; i < m; i++) rings.push({ x: (lane + i / m) % 1 * 0.9 + 0.05, age: 0, h: rnd(0.3, 0.55) * (0.8 + beat * 0.4), seed: Math.random() * 99 });
        }
        g.globalCompositeOperation = "lighter";
        for (let i = rings.length - 1; i >= 0; i--) {
          const j = rings[i]; j.age += dt / 0.9;
          if (j.age >= 1) { rings.splice(i, 1); continue; }
          const tall = H * j.h * Math.sin(Math.min(1, j.age * 1.6) * Math.PI / 2) * (1 - Math.max(0, j.age - 0.6) * 1.5), x0 = j.x * W;
          for (let k = 0; k < 16; k++) {                 // (a column of flame: hot at the base, red at the top, flickering)
            const q = k / 15, yy = H - q * tall, wob = Math.sin(t * 25 + k * 1.7 + j.seed) * u * (0.6 + q * 1.2);
            const c = FLAME[Math.min(3, Math.floor(q * 4))], r = u * (3.2 - q * 2) * (1.1 - j.age * 0.5);
            g.fillStyle = rgba(c, (0.32 - q * 0.18) * (1 - j.age));
            g.beginPath(); g.arc(x0 + wob, yy, Math.max(0.5, r), 0, TAU); g.fill();
          }
        }
        break;
      }
      case "lp": {                                   // ash drifting down; glitching bars across on a strong beat
        for (const p of parts) {
          p.y += p.vy * dt * (1 + energy); p.rot += p.vr * dt;
          if (p.y > 1.04) Object.assign(p, ash(), { y: -0.04 });
          g.save(); g.translate(p.x * W + Math.sin(t * 0.5 + p.ph) * u * 1.5, p.y * H); g.rotate(p.rot);
          g.fillStyle = `rgba(${p.g},${p.g},${p.g},0.55)`; g.fillRect(-p.s * u, -p.s * u * 0.6, p.s * u * 2, p.s * u * 1.2);
          g.restore();
        }
        if (strong && t - lastBurst > 0.35) {
          lastBurst = t;
          const bars = [];
          for (let i = 0, m = 2 + Math.floor(Math.random() * 4); i < m; i++)
            bars.push({ y: Math.random(), h: rnd(0.005, 0.04), x: rnd(-0.2, 0.6), w: rnd(0.2, 0.8), c: Math.random() < 0.6 ? [229, 57, 53] : Math.random() < 0.5 ? [240, 240, 240] : [0, 200, 210] });
          rings.push({ age: 0, bars });
        }
        for (let i = rings.length - 1; i >= 0; i--) {
          const r = rings[i]; r.age += dt / 0.3;
          if (r.age >= 1) { rings.splice(i, 1); continue; }
          for (const b of r.bars) {
            const jump = (Math.random() - 0.5) * u * 4;  // (jittering while they last)
            g.fillStyle = rgba(b.c, 0.45 * (1 - r.age));
            g.fillRect(b.x * W + jump, b.y * H, b.w * W, Math.max(1, b.h * H));
          }
          g.fillStyle = `rgba(255,255,255,${(0.05 * (1 - r.age)).toFixed(3)})`;   // (scan lines)
          for (let y = (t * 40) % 4; y < H; y += 4) g.fillRect(0, y, W, 1);
        }
        break;
      }
      case "bfmv": {                                 // smoke rising; a red pulse in from the edges on a strong beat
        for (const p of parts) {
          p.y -= p.vy * dt * (1 + energy); if (p.y < -0.15) Object.assign(p, puff(0));
          const x = (p.x + 0.03 * Math.sin(t * 0.4 + p.ph)) * W, y = p.y * H, r = p.r * u * (1 + (1 - p.y) * 1.5);
          const gr = g.createRadialGradient(x, y, 0, x, y, r), a = 0.13 * Math.max(0, Math.min(1, p.y * 1.2));
          gr.addColorStop(0, `rgba(170,170,175,${a.toFixed(3)})`); gr.addColorStop(1, "rgba(170,170,175,0)");
          g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
        }
        if (strong && t - lastBurst > 0.5) { lastBurst = t; bolts.push({ age: 0 }); }
        for (let i = bolts.length - 1; i >= 0; i--) {
          const b = bolts[i]; b.age += dt / 0.6;
          if (b.age >= 1) { bolts.splice(i, 1); continue; }
          const gr = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
          gr.addColorStop(0, "rgba(170,15,25,0)"); gr.addColorStop(1, `rgba(170,15,25,${(0.35 * (1 - b.age)).toFixed(3)})`);
          g.fillStyle = gr; g.fillRect(0, 0, W, H);
        }
        break;
      }
      case "tdg": {                                  // Three Days Grace: paper scraps drifting down, turning (its red ticks on the beat taken out, 2026-11-12)
        for (const p of parts) {
          p.y += p.vy * dt * (1 + energy); p.a += p.va * dt; if (p.y > 1.08) { p.y = -0.08; p.x = Math.random(); }
          const x = (p.x + 0.03 * Math.sin(t * 0.4 + p.ph)) * W, y = p.y * H, s = p.s * u, fl = Math.abs(Math.cos(p.a));
          g.save(); g.translate(x, y); g.rotate(p.a * 0.5); g.fillStyle = `rgba(240,240,236,${(0.18 + 0.12 * fl).toFixed(3)})`;
          g.fillRect(-s / 2, -s * 0.35 * (0.3 + fl), s, s * 0.7 * (0.3 + fl)); g.restore();
        }
        break;
      }
      case "deftones": {                             // soft lights drifting in the album's colours, glowing up on a strong beat
        if (strong && t - lastBurst > 0.4) lastBurst = t;
        const glow = Math.max(0, 1 - (t - lastBurst) / 0.7);
        g.globalCompositeOperation = "lighter";
        for (const p of parts) {
          p.y -= p.vy * dt * (1 + energy); if (p.y < -0.1) { p.y = 1.1; p.x = Math.random(); }
          const c = typeof VizPal !== "undefined" ? VizPal.at("theme:x", p.p + t * 0.01, true) : [200, 200, 200];
          const x = (p.x + 0.02 * Math.sin(t * 0.3 + p.ph)) * W, y = p.y * H, r = p.r * u * (1 + 0.4 * energy + 0.3 * glow);
          const gr = g.createRadialGradient(x, y, 0, x, y, r), a = 0.1 + 0.08 * Math.sin(t * 0.8 + p.ph) ** 2 + 0.15 * glow;
          gr.addColorStop(0, rgba(c, a)); gr.addColorStop(0.6, rgba(c, a * 0.5)); gr.addColorStop(1, rgba(c, 0));
          g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
        }
        break;
      }
      case "disturbed": {                            // embers rising; fire glowing up from below on a strong beat
        if (strong && t - lastBurst > 0.4) lastBurst = t;
        const glow = Math.max(0, 1 - (t - lastBurst) / 0.6);
        if (glow > 0) {
          const gs = skyFor(g), GS = scen ? Math.min(H * 0.45, GY * 0.7) : H * 0.45;   // (Vaporwave: up from its horizon, behind the skyline)
          const gr = gs.createLinearGradient(0, GY, 0, GY - GS);
          gr.addColorStop(0, `rgba(255,90,10,${(0.4 * glow).toFixed(3)})`); gr.addColorStop(1, "rgba(255,40,0,0)");
          gs.fillStyle = gr; gs.fillRect(0, GY - GS, W, GS);
        }
        g.globalCompositeOperation = "lighter";
        for (const p of parts) {
          p.y -= p.vy * dt * (1 + energy * 1.5); if (p.y < -0.05) { p.y = 1.05; p.x = Math.random(); }
          const x = (p.x + 0.015 * Math.sin(t * 2 + p.ph)) * W, y = p.y * H, f = 0.5 + 0.5 * Math.sin(t * 6 + p.ph);
          g.fillStyle = `rgba(255,${Math.round(110 + 90 * f)},40,${(0.35 + 0.4 * f * Math.min(1, p.y * 1.5)).toFixed(3)})`;
          g.beginPath(); g.arc(x, y, p.r * u * (1 + 0.5 * glow), 0, TAU); g.fill();
        }
        break;
      }
      case "halo": {                                 // calm, slow: a sun's soft glow off to one side, drifting a little and
        g = skyFor(g);
        g.globalCompositeOperation = "lighter";      // swelling gently with the music; the faint lit edge of a planet low
        const sx = W * (0.24 + 0.03 * Math.sin(t * 0.021)), sy = H * (0.3 + 0.02 * Math.sin(t * 0.017)), sr = Math.max(W, H) * (0.32 + 0.03 * energy);
        const sun = g.createRadialGradient(sx, sy, 0, sx, sy, sr);        // down; stars, barely twinkling
        sun.addColorStop(0, "rgba(255,244,214,0.55)"); sun.addColorStop(0.08, "rgba(255,226,170,0.28)"); sun.addColorStop(0.35, "rgba(140,190,255,0.07)"); sun.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = sun; g.fillRect(0, 0, W, H);
        const px = W * 0.62, py = H * 2.15, pr = H * 1.45;
        const limb = g.createRadialGradient(px, py, pr * 0.97, px, py, pr * 1.04);
        limb.addColorStop(0, "rgba(0,0,0,0)"); limb.addColorStop(0.45, "rgba(120,190,255,0.22)"); limb.addColorStop(0.55, "rgba(200,230,255,0.3)"); limb.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = limb; g.beginPath(); g.arc(px, py, pr * 1.04, 0, TAU); g.fill();
        for (const p of parts) {
          const tw = 0.6 + 0.4 * Math.sin(t * p.sp * 0.4 + p.ph) ** 2;
          g.fillStyle = rgba(HALO_STAR, 0.25 + 0.35 * tw);
          g.beginPath(); g.arc(p.x * W, p.y * H, p.r * u * 0.8, 0, TAU); g.fill();
        }
        break;
      }
      case "mario": {                                // coins spinning as they float up; on a strong beat one pops up from below with a
        g.globalCompositeOperation = "lighter";      // sparkle; now and then a star bounding across
        for (const p of parts) {
          if (p.kind === "coin") {
            p.y -= p.vy * dt * (1 + energy * 1.5);
            if (p.y < -0.05) Object.assign(p, coinPart(), { y: 1.05 });
            const x = p.x * W + Math.sin(t * 0.6 + p.ph) * u, y = p.y * H, r = p.r * u, w = Math.abs(Math.cos(t * p.sp + p.ph)) * r + u * 0.08;
            g.fillStyle = rgba(COIN_GOLD, 0.55); g.beginPath(); g.ellipse(x, y, w, r * 1.15, 0, 0, TAU); g.fill();
            g.fillStyle = rgba([255, 250, 200], 0.5); g.fillRect(x - w * 0.18, y - r * 0.55, w * 0.36, r * 1.1);
          }
        }
        if (strong && t - lastBurst > 0.6) { lastBurst = t; rings.push({ age: 0, x: rnd(0.15, 0.85) }); }
        for (let i = rings.length - 1; i >= 0; i--) {   // (a coin popping up, then its sparkle)
          const r = rings[i]; r.age += dt / 0.9;
          if (r.age >= 1) { rings.splice(i, 1); continue; }
          const x = r.x * W, y = H * (0.95 - 0.5 * Math.sin(Math.min(1, r.age * 1.6) * Math.PI / 2)), s = u * 2.4;
          if (r.age < 0.6) { const w = Math.abs(Math.cos(r.age * 30)) * s + u * 0.1; g.fillStyle = rgba(COIN_GOLD, 0.8); g.beginPath(); g.ellipse(x, y, w, s * 1.2, 0, 0, TAU); g.fill(); }
          else for (let k = 0; k < 4; k++) { const a = (k * TAU) / 4 + r.age * 3, d = u * 3 * (r.age - 0.6) / 0.4 * 2;
            g.fillStyle = rgba([255, 255, 230], (1 - r.age) * 2); starPath(g, x + d * Math.cos(a), y + d * Math.sin(a), u * 1.1, 4, 0.35, 0); g.fill(); }
        }
        if (nextTri == null || nextTri - t > 120) nextTri = t + rnd(15, 30);   // (the star: now and then, bounding across)
        if (t >= nextTri && !bolts.length) { bolts.push({ age: 0, dir: Math.random() < 0.5 ? 1 : -1 }); nextTri = t + rnd(30, 60); }
        for (let i = bolts.length - 1; i >= 0; i--) {
          const b = bolts[i]; b.age += dt / 5;
          if (b.age >= 1) { bolts.splice(i, 1); continue; }
          const f = b.dir > 0 ? b.age : 1 - b.age, x = (-0.05 + 1.1 * f) * W, y = H * (0.8 - 0.3 * Math.abs(Math.sin(b.age * Math.PI * 4))), s = u * 3.2;
          g.fillStyle = rgba(STAR_GOLD, 0.85); starPath(g, x, y, s, 5, 0.45, b.age * 8 * b.dir); g.fill();
          g.fillStyle = "rgba(40,30,10,0.8)"; g.fillRect(x - s * 0.22, y - s * 0.25, s * 0.1, s * 0.32); g.fillRect(x + s * 0.12, y - s * 0.25, s * 0.1, s * 0.32);
        }
        break;
      }
      case "gta": {                                  // a Vice City night: pink and teal neon glowing up from the bottom, glints twinkling
        if (strong && t - gtaHit > 0.6) { gtaHit = t; gtaWanted = Math.min(5, gtaWanted + 1); gtaCool = 0; }   // over it; on a strong beat
        gtaCool += dt; if (gtaCool > 4 && gtaWanted > 0) { gtaWanted--; gtaCool = 0; }                      // the wanted level goes up a star
        g.globalCompositeOperation = "lighter";      // (five at most, top right), the lit ones flashing; one lost each 4 s without one
        const GH = Math.min(H * 0.45, GY * 0.8), glow = g.createLinearGradient(0, GY, 0, GY - GH);
        glow.addColorStop(0, rgba(GTA_PINK, 0.2 + 0.15 * energy)); glow.addColorStop(0.45, rgba(GTA_TEAL, 0.06)); glow.addColorStop(1, rgba(GTA_TEAL, 0));
        g.fillStyle = glow; g.fillRect(0, GY - GH, W, GH);
        for (const p of parts) {
          const tw = Math.sin(t * p.sp + p.ph) ** 2;
          g.fillStyle = rgba(p.c ? GTA_TEAL : GTA_PINK, 0.1 + 0.45 * tw + 0.15 * energy);
          g.beginPath(); g.arc((p.x + 0.008 * Math.sin(t * 0.4 + p.ph)) * W, p.y * GY, p.r * u * (0.6 + 0.6 * tw), 0, TAU); g.fill();
        }
        g.globalCompositeOperation = "source-over";
        const s = u * 2.2, gap = s * 2.4, sy = u * 4 + s;
        for (let i = 0; i < 5; i++) {
          const sx = W - u * 4 - s - (4 - i) * gap, lit = 4 - i < gtaWanted, fl = lit && Math.sin(t * 10) > 0.2;   // (they fill from the right, as in the games)
          starPath(g, sx, sy, s, 5, 0.45, 0);
          g.fillStyle = lit ? (fl ? "rgba(255,255,255,0.95)" : rgba(GTA_GOLD, 0.92)) : "rgba(0,0,0,0.3)"; g.fill();
          g.lineWidth = Math.max(1, u * 0.3); g.strokeStyle = lit ? "rgba(60,40,0,0.85)" : "rgba(255,255,255,0.4)"; g.stroke();
        }
        break;
      }
      case "hp": {                                   // Harry Potter (2026-12-03): the Great Hall's candles floating over it, bobbing, their
        if (strong && t - lastBurst > 0.5) { lastBurst = t; rings.push({ age: 0, x: rnd(0.2, 0.8), y: rnd(0.12, 0.4), spin: rnd(0, TAU) }); }   // flames
        for (const p of parts) {                     // flickering; on a strong beat gold sparks flying out, as from a wand
          const cx = p.x * W, cy = (p.y + 0.012 * Math.sin(t * 0.9 + p.ph)) * H, h = u * 2.4 * p.s, w = u * 0.55 * p.s;
          g.fillStyle = rgba(HP_WAX, 0.75); g.fillRect(cx - w / 2, cy, w, h);
          const fl = 0.75 + 0.25 * Math.sin(t * 13 + p.ph * 3) * Math.sin(t * 7.3 + p.ph), R = u * 2.2 * p.s;
          g.globalCompositeOperation = "lighter";
          const gl = g.createRadialGradient(cx, cy - w, 0, cx, cy - w, R);
          gl.addColorStop(0, rgba(HP_FLAME, 0.35 * fl + 0.1 * energy)); gl.addColorStop(1, rgba(HP_FLAME, 0));
          g.fillStyle = gl; g.fillRect(cx - R, cy - w - R, R * 2, R * 2);
          g.fillStyle = rgba(HP_FLAME, 0.9); g.beginPath(); g.ellipse(cx, cy - w * 0.9, w * 0.32, w * 0.75 * fl, 0, 0, TAU); g.fill();
          g.globalCompositeOperation = "source-over";
        }
        g.globalCompositeOperation = "lighter";
        for (let i = rings.length - 1; i >= 0; i--) {
          const r = rings[i]; r.age += dt / 0.9;
          if (r.age >= 1) { rings.splice(i, 1); continue; }
          for (let k = 0; k < 10; k++) {
            const a = r.spin + (k * TAU) / 10, d = u * (2 + 16 * r.age), x = r.x * W + d * Math.cos(a), y = r.y * H + d * Math.sin(a) + u * 6 * r.age * r.age;
            g.fillStyle = rgba(HP_GOLD, 0.85 * (1 - r.age)); starPath(g, x, y, u * 0.7 * (1 - r.age * 0.5), 4, 0.35, a); g.fill();
          }
        }
        g.globalCompositeOperation = "source-over";
        break;
      }
      case "geass": {                                // Code Geass (2026-12-04): red and violet motes drifting up; on a strong beat the
        g.globalCompositeOperation = "lighter";      // Geass sigil, the red bird, flaring in the sky, growing and fading
        for (const p of parts) {
          p.y -= p.vy * dt * (1 + energy); if (p.y < -0.05) { p.y = 1.05; p.x = Math.random(); }
          const fl = 0.5 + 0.5 * Math.sin(t * 3 + p.ph);
          g.fillStyle = rgba(GEASS_C[p.c], 0.55 * fl + 0.15); g.beginPath(); g.arc(p.x * W, p.y * H, u * p.r, 0, TAU); g.fill();
        }
        if (strong && t - lastBurst > 2) { lastBurst = t; rings.push({ age: 0, x: rnd(0.3, 0.7), y: rnd(0.18, 0.4) }); }
        for (let i = rings.length - 1; i >= 0; i--) {
          const r = rings[i]; r.age += dt / 1.6;
          if (r.age >= 1) { rings.splice(i, 1); continue; }
          const a = r.age < 0.15 ? r.age / 0.15 : 1 - (r.age - 0.15) / 0.85, S = u * (15 + 6 * r.age);
          g.save(); g.translate(r.x * W, r.y * H); g.scale(S, S); geassSigil(g, a); g.restore();
        }
        g.globalCompositeOperation = "source-over";
        break;
      }
      case "gundam": {                               // Gundam (2026-12-04): Minovsky motes twinkling; on a strong beat a beam rifle's
        g.globalCompositeOperation = "lighter";      // shot streaking across from one side to the other, pink round a white core
        for (const p of parts) {
          const tw = 0.5 + 0.5 * Math.sin(t * p.sp * 3 + p.ph);
          g.fillStyle = rgba(GUN_MOTE, 0.5 * tw); g.beginPath(); g.arc(p.x * W, p.y * H, u * p.r, 0, TAU); g.fill();
        }
        if (strong && t - lastBurst > 0.9) {
          lastBurst = t; const fromL = Math.random() < 0.5, y0 = rnd(0.1, 0.5) * H;
          rings.push({ age: 0, x0: fromL ? -0.05 * W : 1.05 * W, y0, x1: fromL ? 1.1 * W : -0.1 * W, y1: y0 + rnd(-0.15, 0.15) * H });
        }
        g.lineCap = "round";
        for (let i = rings.length - 1; i >= 0; i--) {
          const r = rings[i]; r.age += dt / 0.55;
          if (r.age >= 1) { rings.splice(i, 1); continue; }
          const head = Math.min(1, r.age * 1.6), tail = Math.max(0, r.age * 1.6 - 0.45), a = 1 - Math.max(0, r.age - 0.6) / 0.4;
          const hx = r.x0 + (r.x1 - r.x0) * head, hy = r.y0 + (r.y1 - r.y0) * head, tx = r.x0 + (r.x1 - r.x0) * tail, ty = r.y0 + (r.y1 - r.y0) * tail;
          for (const [c, al, wd] of [[GUN_BEAM, 0.25, 3.2], [GUN_BEAM, 0.6, 1.4], [[255, 240, 250], 0.95, 0.5]]) {
            g.strokeStyle = rgba(c, al * a); g.lineWidth = u * wd; g.beginPath(); g.moveTo(tx, ty); g.lineTo(hx, hy); g.stroke();
          }
          if (head < 1) {
            const gr = g.createRadialGradient(hx, hy, 0, hx, hy, u * 3.5);
            gr.addColorStop(0, rgba([255, 240, 250], 0.9 * a)); gr.addColorStop(0.4, rgba(GUN_BEAM, 0.5 * a)); gr.addColorStop(1, rgba(GUN_BEAM, 0));
            g.fillStyle = gr; g.beginPath(); g.arc(hx, hy, u * 3.5, 0, TAU); g.fill();
          }
        }
        g.lineCap = "butt"; g.globalCompositeOperation = "source-over";
        break;
      }
      case "duel": {                                 // Yu-Gi-Oh! (2026-12-05): gold and violet motes drifting up; on a strong beat a
        g.globalCompositeOperation = "lighter";      // Duel Monsters card rising into the sky, turning over from its back to its face
        for (const p of parts) {                     // and fading
          p.y -= p.vy * dt * (1 + energy); if (p.y < -0.05) { p.y = 1.05; p.x = Math.random(); }
          const fl = 0.5 + 0.5 * Math.sin(t * 2.5 + p.ph);
          g.fillStyle = rgba(DUEL_C[p.c], 0.5 * fl + 0.15); g.beginPath(); g.arc(p.x * W, p.y * H, u * p.r, 0, TAU); g.fill();
        }
        g.globalCompositeOperation = "source-over";
        if (strong && t - lastBurst > 1.8) { lastBurst = t; rings.push({ age: 0, x: rnd(0.2, 0.8), y: rnd(0.3, 0.5), tilt: rnd(-0.25, 0.25) }); }
        for (let i = rings.length - 1; i >= 0; i--) {
          const r = rings[i]; r.age += dt / 1.6;
          if (r.age >= 1) { rings.splice(i, 1); continue; }
          const a = r.age < 0.12 ? r.age / 0.12 : 1 - Math.max(0, r.age - 0.6) / 0.4, side = Math.cos(r.age * Math.PI * 1.5), S = u * 7;
          g.save(); g.translate(r.x * W, (r.y - 0.12 * r.age) * H); g.rotate(r.tilt); g.scale(S * Math.max(0.06, Math.abs(side)), S); duelCard(g, a, side); g.restore();
        }
        break;
      }
      case "fvj": {                                  // Freddy vs Jason (2026-12-03): the boiler room's embers rising, flickering, faster with
        g.globalCompositeOperation = "lighter";      // the music; on a strong beat Freddy's claw slashing across: four cuts, red under a steel
        for (const p of parts) {                     // edge, drawn in a blink and fading
          p.y -= p.vy * dt * (1 + energy * 1.5); p.x += 0.01 * Math.sin(t * 1.3 + p.ph) * dt;
          if (p.y < -0.05) { p.y = 1.05; p.x = Math.random(); }
          const fl = 0.55 + 0.45 * Math.sin(t * 9 + p.ph * 3);
          g.fillStyle = rgba(FVJ_EMBER, 0.75 * fl); g.beginPath(); g.arc(p.x * W, p.y * H, u * p.r * 2.2, 0, TAU); g.fill();
        }
        g.globalCompositeOperation = "source-over";
        if (strong && t - lastBurst > 1.2) {
          lastBurst = t;
          rings.push({ age: 0, x: rnd(0.2, 0.8) * W, y: rnd(0.2, 0.7) * H, a: rnd(0.35, 0.9) * (Math.random() < 0.5 ? 1 : -1), L: rnd(0.3, 0.45) * Math.min(W, H) });
        }
        g.lineCap = "round";
        for (let i = rings.length - 1; i >= 0; i--) {
          const r = rings[i]; r.age += dt / 0.9;
          if (r.age >= 1) { rings.splice(i, 1); continue; }
          const grow = Math.min(1, r.age / 0.12), fade = 1 - Math.max(0, (r.age - 0.12) / 0.88), ca = Math.cos(r.a), sa = Math.sin(r.a);
          for (let k = 0; k < 4; k++) {               // (four blades side by side, the outer ones shorter; each cut bowing a little)
            const off = (k - 1.5) * u * 2.4, h = (r.L / 2) * (1 - Math.abs(k - 1.5) * 0.12);
            const x0 = r.x - sa * off - ca * h, y0 = r.y + ca * off - sa * h, x1 = x0 + ca * 2 * h * grow, y1 = y0 + sa * 2 * h * grow;
            const mx = (x0 + x1) / 2 - sa * u * 1.5, my = (y0 + y1) / 2 + ca * u * 1.5;
            for (const [c, al, wd] of [[FVJ_BLOOD, 0.9, 1.8], [FVJ_STEEL, 0.95, 0.5]]) {
              g.strokeStyle = rgba(c, al * fade); g.lineWidth = u * wd; g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(mx, my, x1, y1); g.stroke();
            }
          }
        }
        g.lineCap = "butt";
        break;
      }
      case "fourthwing": {                           // Fourth Wing (2026-12-03): dragons gliding across the stormy sky, wings beating,
        g = skyFor(g, true);                         // (Vaporwave, Thunderstorm: in the sky, behind what stands in front of it)
        for (const p of parts) {                     // faster with the music; on a hard beat Violet's lightning, violet-white, forking
          p.x += p.vx * dt * (1 + energy * 0.8);
          if (scen && p.sb !== scen) { p.sb = scen; p.y = alongSky(-0.2, 0); }   // (a new sky: into its band)
          if (p.x < -0.3 || p.x > 1.3) { p.vx = -p.vx; p.y = scen ? alongSky(-0.2, 0) : rnd(0.08, 0.32); p.s = rnd(0.6, 1.1); }
          const cx = p.x * W, cy = (p.y + 0.015 * Math.sin(t * 0.7 + p.ph)) * H, S = u * 4.2 * p.s, fl = 0.25 + 0.75 * Math.sin(t * 3.2 + p.ph);
          g.save(); g.translate(cx, cy); g.scale(Math.sign(p.vx) || 1, 1);
          // (side-on: a bat-like wing, its edge scalloped between the fingers; the neck up to a horned head; a long tail, a spade at its end)
          const wing = (a, dx) => { const h = fl; g.save(); g.translate(0.4 * S, -0.1 * S); g.scale(1.4, 1.6); g.translate(-0.4 * S, 0.1 * S); g.fillStyle = rgba(FW_SHADE[p.c], a); g.beginPath(); g.moveTo((0.45 + dx) * S, -0.1 * S);
            g.lineTo((0.15 + dx) * S, -0.95 * h * S); g.lineTo((0.6 + dx) * S, -1.75 * h * S);
            g.quadraticCurveTo((0.25 + dx) * S, -1.2 * h * S, (0.05 + dx) * S, -1.45 * h * S); g.quadraticCurveTo((-0.15 + dx) * S, -0.9 * h * S, (-0.45 + dx) * S, -1.1 * h * S);
            g.quadraticCurveTo((-0.5 + dx) * S, -0.5 * h * S, (-0.8 + dx) * S, -0.45 * h * S); g.quadraticCurveTo((-0.6 + dx) * S, -0.15 * S, (-0.6 + dx) * S, 0); g.closePath(); g.fill(); g.restore(); };
          wing(0.55, 0.3);                           // (the far wing, fainter, then the body, then the near wing)
          g.fillStyle = rgba(FW_SHADE[p.c], 0.85); g.beginPath(); g.moveTo(-0.7 * S, -0.12 * S);
          g.quadraticCurveTo(0.3 * S, -0.3 * S, 0.9 * S, -0.2 * S); g.quadraticCurveTo(1.3 * S, -0.3 * S, 1.65 * S, -0.55 * S);   // back, neck
          g.lineTo(1.55 * S, -0.82 * S); g.lineTo(1.8 * S, -0.62 * S);                                                                // horn
          g.lineTo(2.2 * S, -0.55 * S); g.lineTo(2.3 * S, -0.45 * S); g.lineTo(1.85 * S, -0.4 * S);                                   // snout, jaw
          g.quadraticCurveTo(1.4 * S, -0.1 * S, 1.0 * S, 0.12 * S); g.quadraticCurveTo(0.2 * S, 0.3 * S, -0.7 * S, 0.12 * S);      // throat, belly
          g.quadraticCurveTo(-1.8 * S, 0.1 * S, -2.8 * S, 0.55 * S);                              // tail
          g.lineTo(-3.2 * S, 0.5 * S); g.lineTo(-2.95 * S, 0.75 * S); g.lineTo(-2.8 * S, 0.55 * S);
          g.quadraticCurveTo(-1.8 * S, -0.02 * S, -0.7 * S, -0.12 * S); g.fill();
          wing(0.85, 0);
          g.restore();
        }
        g = g0;                                      // (Violet's lightning over everything, as before)
        if (strong && t - lastBurst > 2.2) {
          lastBurst = t; const x0 = rnd(0.15, 0.85) * W, x1 = x0 + rnd(-0.2, 0.2) * W, y1 = rnd(0.5, 0.85) * H, Q = [[x0, 0]];
          for (let k = 1; k <= 12; k++) { const f = k / 12; Q.push([x0 + (x1 - x0) * f + (k < 12 ? rnd(-1, 1) * u * 4 : 0), y1 * f]); }
          const forks = [3, 5, 8].map((i) => { const q = [Q[i]]; let [x, y] = Q[i]; const sd = Math.random() < 0.5 ? -1 : 1;
            for (let k = 0; k < 4; k++) { x += sd * rnd(0.5, 1.5) * u * 3; y += rnd(0.5, 1.5) * u * 3; q.push([x, y]); } return q; });
          bolts = [{ Q, forks, x1, y1 }];
        }
        const bf = (t - lastBurst) / 0.45;
        if (bolts.length && bolts[0].Q && bf >= 0 && bf < 1) {
          g.globalCompositeOperation = "lighter";
          const b = bolts[0], a = 1 - bf, L = [[u * 2.6, [140, 80, 255], 0.25], [u, [195, 155, 255], 0.6], [u * 0.4, [248, 240, 255], 0.95]];
          for (const pts of [b.Q, ...b.forks]) for (const [wd, c, al] of L) {
            g.strokeStyle = rgba(c, al * a); g.lineWidth = wd * (pts === b.Q ? 1 : 0.6); g.beginPath(); pts.forEach(([x, y], j) => (j ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); }
          const gr = g.createRadialGradient(b.x1, b.y1, 0, b.x1, b.y1, u * 9);
          gr.addColorStop(0, rgba([248, 240, 255], 0.8 * a)); gr.addColorStop(0.4, rgba([195, 155, 255], 0.35 * a)); gr.addColorStop(1, rgba([140, 80, 255], 0));
          g.fillStyle = gr; g.beginPath(); g.arc(b.x1, b.y1, u * 9, 0, TAU); g.fill();
          if (bf < 0.15) { g.fillStyle = rgba([215, 200, 255], 0.12 * (1 - bf / 0.15)); g.fillRect(0, 0, W, H); }   // (the sky lighting up)
          g.globalCompositeOperation = "source-over";
        }
        break;
      }
      case "plumbob": {                              // the plumbob floating over it all, turning; green sparkles rising; on a
        if (strong && t - lastBurst > 0.45) { lastBurst = t; rings.push({ age: 0, spin: rnd(0, TAU) }); }   // strong beat little diamonds flying out
        const glow = Math.max(0, 1 - (t - lastBurst) / 0.6), px = W / 2, py = H * 0.15 + Math.sin(t * 1.4) * u * 1.2, R = u * 3.1 * (1 + 0.12 * glow);
        g.globalCompositeOperation = "lighter";
        for (const p of parts) {
          p.y -= p.vy * dt * (1 + energy); if (p.y < -0.05) Object.assign(p, sparkle(0));
          const tw = Math.sin(t * 3 + p.ph) ** 2, r = p.r * u * (0.6 + 0.8 * tw);
          g.fillStyle = rgba(tw > 0.85 ? [220, 255, 210] : SIMS, 0.15 + 0.5 * tw);
          starPath(g, (p.x + 0.01 * Math.sin(t * 0.8 + p.ph)) * W, p.y * H, r, 4, 0.3, 0); g.fill();
        }
        for (let i = rings.length - 1; i >= 0; i--) {
          const r = rings[i]; r.age += dt / 0.9;
          if (r.age >= 1) { rings.splice(i, 1); continue; }
          for (let k = 0; k < 8; k++) {
            const a = r.spin + (k * TAU) / 8, d = u * (4 + 22 * r.age), x = px + d * Math.cos(a), y = py + d * Math.sin(a) * 0.8, s = u * 1.1 * (1 - r.age * 0.5);
            g.fillStyle = rgba(SIMS, 0.7 * (1 - r.age));
            g.beginPath(); g.moveTo(x, y - s * 1.4); g.lineTo(x + s * 0.7, y); g.lineTo(x, y + s * 1.7); g.lineTo(x - s * 0.7, y); g.closePath(); g.fill();
          }
        }
        const halo = g.createRadialGradient(px, py, 0, px, py, R * 4);
        halo.addColorStop(0, rgba(SIMS, 0.25 + 0.3 * glow)); halo.addColorStop(1, rgba(SIMS, 0));
        g.fillStyle = halo; g.beginPath(); g.arc(px, py, R * 4, 0, TAU); g.fill();
        g.globalCompositeOperation = "source-over";
        gem(g, px, py, R, t * 1.3, glow);
        break;
      }
      case "ssp": {                                  // gold glitter drifting down (the Giraffe tee's print), a plane crossing now and then (the
        g.globalCompositeOperation = "lighter";      // Tenterhooks tee's); on a strong beat op-art rings in its pink, blue and green rushing out
        for (const p of parts) {
          if (p.kind !== "fleck") continue;
          p.y += p.vy * dt * (1 + energy); if (p.y > 1.03) Object.assign(p, fleck(-0.03));
          const tw = 0.5 + 0.5 * Math.sin(t * p.sp + p.ph);
          g.fillStyle = rgba(SSP_GOLD, 0.12 + 0.5 * tw * tw + 0.2 * energy);
          g.beginPath(); g.arc((p.x + 0.01 * Math.sin(t * 0.5 + p.ph)) * W, p.y * H, p.r * u * (0.7 + 0.6 * tw), 0, TAU); g.fill();
        }
        g.globalCompositeOperation = "source-over";
        if (strong && t - lastBurst > 0.5) { lastBurst = t; rings.push({ age: 0, k: burstN++ }); }
        const far = Math.hypot(W, H) * 0.5;
        g.lineJoin = "round";
        for (let i = rings.length - 1; i >= 0; i--) {
          const r = rings[i]; r.age += dt / 1.3;
          if (r.age >= 1) { rings.splice(i, 1); continue; }
          for (let j = 0; j < 3; j++) {
            const R = far * (0.05 + 0.95 * r.age) * (1 - j * 0.13);
            g.strokeStyle = rgba(SSP[(r.k + j) % 3], 0.3 * (1 - r.age)); g.lineWidth = u * (1.4 - r.age * 0.8);
            g.beginPath();
            for (let s = 0; s <= 72; s++) {
              const a = (s / 72) * TAU, q = R * Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) ** -0.7 * (1 + 0.06 * Math.sin(a * 4 + r.age * 5 + j));
              s ? g.lineTo(W / 2 + q * Math.cos(a), H / 2 + q * Math.sin(a)) : g.moveTo(W / 2 + q * Math.cos(a), H / 2 + q * Math.sin(a));
            }
            g.stroke();
          }
        }
        g = skyFor(g, true);                         // (Vaporwave: in the sky, behind its buildings)
        for (const p of parts) {
          if (p.kind !== "plane") continue;
          if (p.wait > 0) {                          // (waiting to cross again: from the bottom, heading up and a little across;
            p.wait -= dt;                            // in Vaporwave from one side, side-on, across its sky down to the skyline)
            if (p.wait <= 0) {
              if (scen) { const from = Math.random() < 0.5 ? -1 : 1; Object.assign(p, { side: true, x: from < 0 ? -0.1 : 1.1, y: alongSky(-0.07, 0.01), vx: -from * rnd(0.05, 0.08), vy: 0, s: rnd(2.6, 3.6), ph: rnd(0, TAU) }); }
              else Object.assign(p, { side: false, x: rnd(0.15, 0.85), y: 1.08, vx: rnd(-0.04, 0.04), vy: -rnd(0.06, 0.1), s: rnd(2.2, 3.4), ph: rnd(0, TAU) });
            }
            continue;
          }
          if (p.side) {                              // (side-on, a gentle rise and fall, its contrail straight out behind)
            if (!scen) { p.wait = rnd(2, 6); continue; }
            p.x += p.vx * dt;
            if (p.x < -0.15 || p.x > 1.15) { p.wait = rnd(10, 25); continue; }
            const dir = Math.sign(p.vx), x = p.x * W, y = (p.y + 0.004 * Math.sin(t * 0.5 + p.ph)) * H, s = p.s * u * 1.3;
            const tail = g.createLinearGradient(x - dir * s, y, x - dir * (s + W * 0.25), y);
            tail.addColorStop(0, "rgba(240,240,236,0.16)"); tail.addColorStop(1, "rgba(240,240,236,0)");
            g.strokeStyle = tail; g.lineWidth = Math.max(1, u * 0.3);
            g.beginPath(); g.moveTo(x - dir * s * 0.95, y); g.lineTo(x - dir * (s + W * 0.25), y); g.stroke();
            g.fillStyle = "rgba(245,243,238,0.6)"; sidePath(g, PLANE_SIDE, x, y, s, dir); g.fill();
            g.fillStyle = "rgba(205,203,198,0.6)"; sidePath(g, PLANE_SIDE_WING, x, y, s, dir); g.fill();
            continue;
          }
          p.x += p.vx * dt; p.y += p.vy * dt;
          if (p.y < -0.1) { p.wait = rnd(10, 25); continue; }
          const a = Math.atan2(p.vy * H, p.vx * W) + Math.PI / 2, x = p.x * W, y = p.y * H, s = p.s * u, bank = Math.cos(0.3 * Math.sin(t * 0.6 + p.ph));
          g.strokeStyle = "rgba(240,240,236,0.12)"; g.lineWidth = Math.max(1, u * 0.25);   // (its contrails)
          for (const d of [-1, 1]) {
            const ox = Math.cos(a) * d * s * bank, oy = Math.sin(a) * d * s * bank;
            g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox - p.vx * W * 2.5, y + oy - p.vy * H * 2.5); g.stroke();
          }
          g.save(); g.translate(x, y); g.rotate(a); g.scale(s * bank, s);
          g.fillStyle = "rgba(245,243,238,0.6)"; g.beginPath();
          PLANE_TOP.forEach(([px, py], k) => (k ? g.lineTo(px, py) : g.moveTo(px, py)));
          g.closePath(); g.fill(); g.restore();
        }
        break;
      }
      case "hyrule": {                               // golden triangles rising and turning, fairies' glows wandering; on a strong
        g.globalCompositeOperation = "lighter";      // beat the six medallions' colours bursting out, and now and then three triangles coming together
        for (const p of parts) {
          if (p.kind === "shard") {
            p.y -= p.vy * dt * (1 + energy * 1.5); p.rot += p.vr * dt;
            if (p.y < -0.04) Object.assign(p, shard(), { y: 1.04 });
            g.fillStyle = rgba(GOLD, 0.3 + 0.4 * Math.sin(t * 2 + p.ph) ** 2);
            triPath(g, p.x * W + Math.sin(t * 0.7 + p.ph) * u, p.y * H, p.s * u, p.rot); g.fill();
          } else {
            const x = (p.x + 0.08 * Math.sin(t * p.sp + p.ph)) * W, y = (p.y + 0.06 * Math.sin(t * p.sp * 1.7 + p.ph * 2)) * H, r = u * (2.5 + 1.5 * energy);
            const gr = g.createRadialGradient(x, y, 0, x, y, r);
            gr.addColorStop(0, rgba(p.c, 0.7)); gr.addColorStop(0.25, rgba(p.c, 0.3)); gr.addColorStop(1, rgba(p.c, 0));
            g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
          }
        }
        // (the three triangles are a rare moment, not a beat's: once in a while, 45 to 90 s apart, the
        // first a little way into the music; the clock starting again with the visualiser starts it again too)
        if (nextTri == null || nextTri - t > 120) nextTri = t + rnd(20, 40);
        if (strong && t - lastBurst > 0.8) {
          lastBurst = t;
          const tri = t >= nextTri && !rings.some((r) => r.kind === "tri") && !triHere();
          if (tri) nextTri = t + rnd(45, 90);
          rings.push({ age: 0, kind: tri ? "tri" : "sages", spin: rnd(0, TAU), sz: rnd(0.11, 0.15) });
        }
        for (let i = rings.length - 1; i >= 0; i--) {
          const r = rings[i]; r.age += dt / (r.kind === "tri" ? 1.4 : 0.9);
          if (r.age >= 1) { rings.splice(i, 1); continue; }
          if (r.kind === "tri" && triHere()) { rings.splice(i, 1); continue; }
          if (r.kind === "sages") {
            const R = Math.min(W, H) * (0.08 + 0.4 * r.age);
            SAGES.forEach((c, k) => {
              const a = r.spin + (k * TAU) / 6, x = W / 2 + R * Math.cos(a), y = H / 2 + R * Math.sin(a), rr = u * 5.5 * (1 - r.age * 0.4);
              const gr = g.createRadialGradient(x, y, 0, x, y, rr);
              gr.addColorStop(0, rgba(c, 0.95 * (1 - r.age))); gr.addColorStop(0.35, rgba(c, 0.5 * (1 - r.age))); gr.addColorStop(1, rgba(c, 0));
              g.fillStyle = gr; g.beginPath(); g.arc(x, y, rr, 0, TAU); g.fill();
            });
          } else {                                   // (from apart to together, then fading)
            const s = Math.min(W, H) * r.sz, h = s * 0.866, come = Math.min(1, r.age * 2.5), apart = (1 - come) * s * 1.5;
            g.fillStyle = rgba(GOLD, 0.6 * (r.age < 0.4 ? 1 : (1 - r.age) / 0.6));
            for (const [dx, dy, ox, oy] of [[0, -h / 2, 0, -1], [-s / 2, h / 2, -0.87, 0.5], [s / 2, h / 2, 0.87, 0.5]]) {
              const x = W / 2 + dx + ox * apart, y = H / 2 + dy + oy * apart;
              g.beginPath(); g.moveTo(x, y - h / 2); g.lineTo(x + s / 2, y + h / 2); g.lineTo(x - s / 2, y + h / 2); g.closePath(); g.fill();
            }
          }
        }
        break;
      }
      case "topgun": {                               // Danger Zone: little white stars twinkling up high; now and then two F-14s crossing,
        g = skyFor(g, true);
        for (const p of parts) {                     // seen from above (their afterburners lit by the music), their contrails fading
          if (p.kind !== "star") continue;           // behind them; on a strong beat while they're across, they pop flares
          g.fillStyle = rgba([255, 255, 255], 0.2 + 0.45 * Math.sin(t * p.sp + p.ph) ** 2);
          starPath(g, p.x * W, p.y * H, p.r * u, 5, 0.45, 0); g.fill();
        }
        for (const p of parts) {
          if (p.kind !== "jets") continue;
          if (p.wait > 0) {                          // (waiting to cross again: from one side, low, climbing across)
            p.wait -= dt;
            if (p.wait > 0) continue;
            const from = Math.random() < 0.5 ? -1 : 1;
            if (scen) Object.assign(p, { side: true, x: from < 0 ? -0.15 : 1.15, y: alongSky(-0.06, 0.02), vx: -from * rnd(0.16, 0.22), vy: 0, trail: [], acc: 0, s: rnd(3.2, 4.2) });
            else Object.assign(p, { side: false, x: from < 0 ? -0.12 : 1.12, y: rnd(0.6, 0.95), vx: -from * rnd(0.13, 0.19), vy: -rnd(0.06, 0.13), trails: [[], [], [], []], acc: 0, s: rnd(2.6, 3.6) });
          }
          if (p.side) {                              // (Vaporwave: the two side-on, flying across its sky past the buildings, the
            if (!scen) { p.wait = rnd(2, 6); continue; }   // wingman a little behind and above; contrails straight out behind them)
            p.x += p.vx * dt; p.y += p.vy * dt; p.acc += dt;
            const dir = Math.sign(p.vx), s = p.s * u, two = [[p.x * W, p.y * H], [p.x * W - dir * s * 3.2, p.y * H - s * 1.1]];
            if (p.acc > 0.04) { p.acc = 0; p.trail.push([p.x, p.y]); if (p.trail.length > 70) p.trail.shift(); }
            g.lineCap = "round";
            for (let j = 0; j < 2; j++) for (let k = 1; k < p.trail.length; k++) {
              const ox = two[j][0] - p.x * W - dir * s * 0.98, oy = two[j][1] - p.y * H;
              g.strokeStyle = rgba([235, 240, 248], 0.3 * (k / p.trail.length)); g.lineWidth = Math.max(1, u * (0.15 + 0.45 * (1 - k / p.trail.length)));
              g.beginPath(); g.moveTo(p.trail[k - 1][0] * W + ox, p.trail[k - 1][1] * H + oy); g.lineTo(k === p.trail.length - 1 ? two[j][0] - dir * s * 0.98 : p.trail[k][0] * W + ox, k === p.trail.length - 1 ? two[j][1] : p.trail[k][1] * H + oy); g.stroke();
            }
            for (let j = 0; j < 2; j++) {
              const [x, y] = two[j], a = [x - dir * s * 0.98, y], b = [x - dir * s * (0.98 + (0.35 + 0.9 * energy) * (0.85 + 0.15 * Math.sin(t * 37 + j))), y];
              g.globalCompositeOperation = "lighter";               // (their afterburners)
              const gr = g.createLinearGradient(a[0], a[1], b[0], b[1]); gr.addColorStop(0, "rgba(255,240,200,0.9)"); gr.addColorStop(0.4, "rgba(255,140,40,0.6)"); gr.addColorStop(1, "rgba(255,60,20,0)");
              g.strokeStyle = gr; g.lineWidth = s * 0.14; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
              g.globalCompositeOperation = "source-over";
              g.fillStyle = "rgba(205,214,228,0.85)"; g.strokeStyle = "rgba(60,70,90,0.9)"; g.lineWidth = Math.max(1, u * 0.12);
              sidePath(g, F14_SIDE, x, y, s, dir); g.fill(); g.stroke();
              g.fillStyle = "rgba(150,160,180,0.9)"; sidePath(g, F14_SIDE_WING, x, y, s, dir); g.fill(); g.stroke();
              g.fillStyle = "rgba(90,130,170,0.85)"; sidePath(g, F14_CANOPY, x, y, s, dir); g.fill();
            }
            if (strong && t - lastBurst > 0.9 && p.x > 0.05 && p.x < 0.95) {   // (flares, falling away below them)
              lastBurst = t;
              for (let j = 0; j < 2; j++) { const q = [two[j][0] - dir * s * 0.5, two[j][1] + s * 0.1];
                for (let k = 0; k < (lite ? 5 : 8); k++) { const v = u * rnd(6, 14);
                  sparks.push({ x: q[0], y: q[1], vx: (-dir * rnd(0.3, 0.8)) * v, vy: rnd(0.1, 0.6) * v * (k % 2 ? 1 : 0.4), age: 0, life: rnd(1.1, 1.8), c: k % 3 ? [255, 170, 60] : [255, 245, 220] }); } }
            }
            if (p.x < -0.25 || p.x > 1.25) p.wait = rnd(8, 16);
            continue;
          }
          p.x += p.vx * dt; p.y += p.vy * dt; p.acc += dt;
          const L = Math.hypot(p.vx * W, p.vy * H), d = [(p.vx * W) / L, (p.vy * H) / L], nrm = [-d[1], d[0]], s = p.s * u;
          const jets = [[p.x * W, p.y * H], [p.x * W - d[0] * s * 2.4 + nrm[0] * s * 2, p.y * H - d[1] * s * 2.4 + nrm[1] * s * 2]];
          const at = (j, px, py) => [jets[j][0] + d[0] * py * s + nrm[0] * px * s, jets[j][1] + d[1] * py * s + nrm[1] * px * s];
          const keep = p.acc > 0.04; if (keep) p.acc = 0;
          for (let j = 0; j < 2; j++) for (const sx of [-1, 1]) {   // (their contrails, off their engines)
            const tr = p.trails[j * 2 + (sx > 0 ? 1 : 0)], q = at(j, sx * 0.17, -0.95);
            if (keep) { tr.push([q[0] / W, q[1] / H]); if (tr.length > 80) tr.shift(); }
            g.lineCap = "round";
            for (let k = 1; k < tr.length; k++) {
              g.strokeStyle = rgba([235, 240, 248], 0.32 * (k / tr.length)); g.lineWidth = Math.max(1, u * (0.15 + 0.5 * (1 - k / tr.length)));
              g.beginPath(); g.moveTo(tr[k - 1][0] * W, tr[k - 1][1] * H); g.lineTo(k === tr.length - 1 ? q[0] : tr[k][0] * W, k === tr.length - 1 ? q[1] : tr[k][1] * H); g.stroke();
            }
          }
          for (let j = 0; j < 2; j++) {
            g.globalCompositeOperation = "lighter";                 // (their afterburners)
            for (const sx of [-1, 1]) {
              const a = at(j, sx * 0.17, -0.95), b = at(j, sx * 0.17, -0.95 - (0.35 + 0.9 * energy) * (0.85 + 0.15 * Math.sin(t * 37 + sx + j)));
              const gr = g.createLinearGradient(a[0], a[1], b[0], b[1]); gr.addColorStop(0, "rgba(255,240,200,0.9)"); gr.addColorStop(0.4, "rgba(255,140,40,0.6)"); gr.addColorStop(1, "rgba(255,60,20,0)");
              g.strokeStyle = gr; g.lineWidth = s * 0.16; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
            }
            g.globalCompositeOperation = "source-over";
            g.fillStyle = "rgba(205,214,228,0.85)"; g.strokeStyle = "rgba(60,70,90,0.9)"; g.lineWidth = Math.max(1, u * 0.12);
            g.beginPath(); F14_FX.forEach(([px, py], k) => { const q = at(j, px, py); k ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); g.closePath(); g.fill(); g.stroke();
          }
          if (strong && t - lastBurst > 0.9 && p.x > 0.05 && p.x < 0.95) {   // (flares, off both of them)
            lastBurst = t;
            for (let j = 0; j < 2; j++) { const q = at(j, 0, -0.7);
              for (let k = 0; k < (lite ? 5 : 8); k++) { const side = k % 2 ? 1 : -1, v = u * rnd(6, 14);
                sparks.push({ x: q[0], y: q[1], vx: (-d[0] * 0.6 + side * nrm[0] * rnd(0.4, 1)) * v, vy: (-d[1] * 0.6 + side * nrm[1] * rnd(0.4, 1)) * v, age: 0, life: rnd(1.1, 1.8), c: k % 3 ? [255, 170, 60] : [255, 245, 220] }); } }
          }
          if (p.x < -0.2 || p.x > 1.2 || p.y < -0.2) p.wait = rnd(8, 16);
        }
        drawSparks(g, H, dt);
        break;
      }
      case "pokemon": {                              // little yellow sparks crackling as they drift up; a thunderbolt on a strong beat
        g.globalCompositeOperation = "lighter"; g.lineJoin = "round"; g.lineCap = "round";
        for (const p of parts) {
          p.y -= p.vy * dt * (1 + energy); if (p.y < -0.03) { p.y = 1.03; p.x = Math.random(); }
          const x = (p.x + 0.01 * Math.sin(t * p.sp + p.ph)) * W, y = p.y * H, s = p.s * u, on = Math.sin(t * 9 + p.ph * 3) > -0.3;
          if (!on) continue;
          g.strokeStyle = rgba([255, 222, 60], 0.55 + 0.3 * energy); g.lineWidth = Math.max(1, u * 0.22);
          g.beginPath(); g.moveTo(x - s, y - s); g.lineTo(x + rnd(-0.2, 0.3) * s, y - rnd(0, 0.3) * s); g.lineTo(x - rnd(-0.3, 0.2) * s, y + rnd(0, 0.3) * s); g.lineTo(x + s, y + s); g.stroke();
        }
        if (strong && t - lastBurst > 0.5) { lastBurst = t; zap(W, H, u, [255, 214, 30]); }
        drawZaps(g, dt);
        break;
      }
      case "sonic": {                                // gold rings turning as they float up; speed lines streaking by (faster with the music);
        g.globalCompositeOperation = "lighter";      // on a strong beat a spray of rings flying out, blinking, falling away
        g.lineCap = "round";
        for (const p of parts) {
          if (p.kind !== "line") continue;
          p.x -= p.v * dt * (1 + 2.5 * energy); if (p.x < -0.2) { p.x = 1.2; p.y = Math.random(); }
          g.strokeStyle = rgba([235, 245, 255], 0.12 + 0.25 * energy); g.lineWidth = Math.max(1, u * 0.18);
          g.beginPath(); g.moveTo(p.x * W, p.y * H); g.lineTo(p.x * W + p.l * u * (1 + energy), p.y * H); g.stroke();
        }
        g.globalCompositeOperation = "source-over";
        for (const p of parts) {
          if (p.kind !== "ring") continue;
          p.y -= p.vy * dt; p.spin += p.sp * dt; if (p.y < -0.05) { Object.assign(p, ringPart()); p.y = 1.05; }
          goldRing(g, p.x * W, p.y * H, p.r * u, p.spin, 0.85);
        }
        if (strong && t - lastBurst > 1.2) {
          lastBurst = t;
          const bx = rnd(0.3, 0.7) * W, by = H * 0.7;
          for (let k = 0, m = lite ? 6 : 10; k < m; k++) { const a = -Math.PI * (0.1 + (0.8 * k) / (m - 1)), v = u * rnd(30, 45); rings.push({ x: bx, y: by, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, spin: rnd(0, TAU) }); }
        }
        for (let i = rings.length - 1; i >= 0; i--) {
          const r = rings[i]; r.age += dt / 1.6;
          if (r.age >= 1) { rings.splice(i, 1); continue; }
          r.vy += u * 60 * dt; r.x += r.vx * dt; r.y += r.vy * dt; r.spin += dt * 8;
          if (r.age < 0.6 || Math.floor(r.age * 30) % 2) goldRing(g, r.x, r.y, u * 2, r.spin, 0.9 * (1 - r.age * 0.5));
        }
        break;
      }
      case "doom": {                                 // embers rising off a fire glowing from below (with the music); on a strong beat the
        const glow = 0.18 + 0.3 * energy;            // edges flash red
        const gs = skyFor(g), GS = scen ? Math.min(H * 0.5, GY * 0.7) : H * 0.5;   // (Vaporwave: glowing up from its horizon, behind the skyline)
        let gr = gs.createLinearGradient(0, GY, 0, GY - GS);
        gr.addColorStop(0, rgba([255, 70, 0], glow)); gr.addColorStop(1, "rgba(255,30,0,0)");
        gs.fillStyle = gr; gs.fillRect(0, GY - GS, W, GS);
        if (strong && t - lastBurst > 0.5) lastBurst = t;
        const hit = Math.max(0, 1 - (t - lastBurst) / 0.4);
        if (hit > 0) {
          gr = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.hypot(W, H) * 0.55);
          gr.addColorStop(0, "rgba(200,0,0,0)"); gr.addColorStop(1, rgba([200, 0, 0], 0.45 * hit));
          g.fillStyle = gr; g.fillRect(0, 0, W, H);
        }
        g.globalCompositeOperation = "lighter";
        for (const p of parts) {
          p.y -= p.vy * dt * (1 + energy * 1.5); if (p.y < -0.05) { p.y = 1.05; p.x = Math.random(); }
          const x = (p.x + 0.02 * Math.sin(t * 2.3 + p.ph)) * W, y = p.y * H, f = 0.5 + 0.5 * Math.sin(t * 7 + p.ph);
          g.fillStyle = `rgba(255,${Math.round(80 + 100 * f)},20,${(0.3 + 0.45 * f * Math.min(1, p.y * 1.4)).toFixed(3)})`;
          g.beginPath(); g.arc(x, y, p.r * u, 0, TAU); g.fill();
        }
        break;
      }
      case "starwars": {                             // stars coming at you, slowly (a little faster with the music); now and then on a strong
        if (strong && t - lastBurst > 6) lastBurst = t;   // beat, the jump to lightspeed (the stars streaking out); laser bolts across on the beats
        const jump = Math.max(0, 1 - (t - lastBurst) / 1.4), sp = 0.04 + 0.06 * energy + 1.8 * jump * jump;
        const cx = W / 2, cy = H / 2, F = Math.min(W, H) * 0.5;
        g.globalCompositeOperation = "lighter"; g.lineCap = "round";
        for (const p of parts) {
          p.z -= sp * dt;
          const x = cx + (p.x / p.z) * F, y = cy + (p.y / p.z) * F;
          if (p.z < 0.04 || x < -W * 0.1 || x > W * 1.1 || y < -H * 0.1 || y > H * 1.1) { p.x = rnd(-1, 1); p.y = rnd(-1, 1); p.z = 1; continue; }
          const zt = p.z + 0.004 + 0.3 * jump, xt = cx + (p.x / zt) * F, yt = cy + (p.y / zt) * F, a = Math.min(1, (1 - p.z) * 1.4);
          g.strokeStyle = rgba(jump > 0.2 ? [200, 225, 255] : [255, 255, 255], 0.25 + 0.6 * a); g.lineWidth = Math.max(1, u * 0.2 * (1.4 - p.z));
          g.beginPath(); g.moveTo(xt, yt); g.lineTo(x, y); g.stroke();
        }
        if (beat > 0.25 && t - lastShot > 0.35 && jump === 0) {
          lastShot = t;
          const from = Math.random() < 0.5 ? -1 : 1, y0 = rnd(0.15, 0.85) * H, v = W * rnd(1.1, 1.6);
          rings.push({ x: from < 0 ? -W * 0.05 : W * 1.05, y: y0, vx: -from * v, vy: rnd(-0.15, 0.15) * v, c: Math.random() < 0.5 ? [255, 40, 40] : [60, 255, 90] });
        }
        for (let i = rings.length - 1; i >= 0; i--) {
          const r = rings[i]; r.x += r.vx * dt; r.y += r.vy * dt;
          if (r.x < -W * 0.2 || r.x > W * 1.2) { rings.splice(i, 1); continue; }
          const L = Math.hypot(r.vx, r.vy), dx = (r.vx / L) * u * 7, dy = (r.vy / L) * u * 7;
          for (const [w, c, a] of [[u * 1.4, r.c, 0.45], [u * 0.4, [255, 255, 255], 0.9]]) {
            g.strokeStyle = rgba(c, a); g.lineWidth = w; g.beginPath(); g.moveTo(r.x - dx, r.y - dy); g.lineTo(r.x, r.y); g.stroke();
          }
        }
        break;
      }
      case "metallica": {                            // grey ash drifting down; blue-white lightning on a strong beat, the sky flashing with it
        g.fillStyle = "rgba(170,180,195,0.45)";
        for (const p of parts) {
          p.y += p.vy * dt * (1 + energy); p.rot += p.vr * dt; if (p.y > 1.03) { p.y = -0.03; p.x = Math.random(); }
          const x = (p.x + 0.02 * Math.sin(t * 0.6 + p.ph)) * W, y = p.y * H, s = p.r * u;
          g.save(); g.translate(x, y); g.rotate(p.rot); g.fillRect(-s, -s * 0.6, s * 2, s * 1.2); g.restore();
        }
        if (strong && t - lastBurst > 0.6) { lastBurst = t; zap(W, H, u, [120, 170, 255]); }
        const fl = Math.max(0, 1 - (t - lastBurst) / 0.25);
        if (fl > 0) { g.fillStyle = rgba([150, 180, 255], 0.12 * fl); g.fillRect(0, 0, W, H); }
        g.globalCompositeOperation = "lighter";
        drawZaps(g, dt);
        break;
      }
      case "pinkfloyd": {                            // stars; a beam of white light into a prism low on the left, its rainbow fanning out to the
        g.globalCompositeOperation = "lighter";      // right (brighter with the music, flaring on a strong beat); now and then a pig balloon drifting over
        for (const p of parts) {
          if (p.kind !== "star") continue;
          g.fillStyle = rgba([255, 255, 255], 0.15 + 0.4 * Math.sin(t * p.sp + p.ph) ** 2);
          g.beginPath(); g.arc(p.x * W, p.y * H, p.r * u, 0, TAU); g.fill();
        }
        if (strong && t - lastBurst > 0.5) lastBurst = t;
        const fl = Math.max(0, 1 - (t - lastBurst) / 0.6), a = 0.16 + 0.3 * energy + 0.3 * fl;
        const px = W * 0.3, py = H * 0.86, s = u * 6, hit = [px - s * 0.3, py], out = [px + s * 0.3, py + s * 0.1];
        if (!own) {                                  // (the little prism: not with Flow's or Waves' own big one)
        g.lineCap = "round";
        g.strokeStyle = rgba([255, 255, 255], a); g.lineWidth = Math.max(1, u * 0.35);
        g.beginPath(); g.moveTo(0, H * 0.93); g.lineTo(hit[0], hit[1]); g.lineTo(out[0], out[1]); g.stroke();
        const RAIN = [[255, 40, 40], [255, 150, 30], [255, 235, 40], [50, 210, 80], [50, 120, 255], [140, 60, 255]];
        RAIN.forEach((c, k) => { g.strokeStyle = rgba(c, a * 1.2); g.lineWidth = Math.max(1, u * 0.6);
          g.beginPath(); g.moveTo(out[0], out[1] + k * u * 0.1); g.lineTo(W, H * (0.8 + k * 0.03)); g.stroke(); });
        g.globalCompositeOperation = "source-over";
        g.strokeStyle = rgba([235, 240, 255], 0.5 + 0.3 * fl); g.lineWidth = Math.max(1, u * 0.3);
        g.beginPath(); g.moveTo(px, py - s * 0.8); g.lineTo(px + s * 0.7, py + s * 0.45); g.lineTo(px - s * 0.7, py + s * 0.45); g.closePath(); g.stroke();
        }
        g.globalCompositeOperation = "source-over";
        for (const p of parts) {
          if (p.kind !== "pig") continue;
          if (p.wait > 0) {
            p.wait -= dt; if (p.wait > 0) continue;
            const from = Math.random() < 0.5 ? -1 : 1;
            Object.assign(p, { x: from < 0 ? -0.15 : 1.15, y: rnd(0.15, 0.4), vx: -from * rnd(0.03, 0.05), ph: rnd(0, TAU) });
          }
          p.x += p.vx * dt;
          pig(g, p.x * W, (p.y + 0.02 * Math.sin(t * 0.8 + p.ph)) * H, u * 5, p.vx > 0 ? 1 : -1, 0.85);
          if (p.x < -0.2 || p.x > 1.2) p.wait = rnd(20, 40);
        }
        break;
      }
      case "acdc": {                                 // sparks flying up; on a strong beat lightning, and a cannon's flash from a bottom corner
        if (strong && t - lastBurst > 0.55) { lastBurst = t; zap(W, H, u, [255, 196, 30]); burstN++; }
        const fl = Math.max(0, 1 - (t - lastBurst) / 0.5);
        if (fl > 0) {
          const bx = burstN % 2 ? W * 0.05 : W * 0.95, gr = g.createRadialGradient(bx, H, 0, bx, H, Math.min(W, H) * 0.6);
          gr.addColorStop(0, rgba([255, 240, 200], 0.6 * fl)); gr.addColorStop(0.3, rgba([255, 120, 20], 0.35 * fl)); gr.addColorStop(1, "rgba(255,60,0,0)");
          g.fillStyle = gr; g.fillRect(0, 0, W, H);
        }
        g.globalCompositeOperation = "lighter";
        for (const p of parts) {
          p.y -= p.vy * dt * (1 + energy * 2); if (p.y < -0.05) { p.y = 1.05; p.x = Math.random(); }
          const x = (p.x + 0.015 * Math.sin(t * 3 + p.ph)) * W, y = p.y * H, f = 0.5 + 0.5 * Math.sin(t * 8 + p.ph);
          g.fillStyle = `rgba(255,${Math.round(150 + 80 * f)},40,${(0.35 + 0.4 * f).toFixed(3)})`;
          g.beginPath(); g.arc(x, y, p.r * u, 0, TAU); g.fill();
        }
        drawZaps(g, dt);
        break;
      }
      case "cnc": {                                  // Command & Conquer (2026-11-11): Tiberium, green crystals glowing up from the bottom (each
        if (cncHere() || showing === "storm") break;   // (none over Vaporwave showing its own Command & Conquer scenes: the user's, 2026-11-28; nor over Thunderstorm, 2026-11-30)
        g.globalCompositeOperation = "lighter";      // with its own part of the music), sparks drifting up off them; on a hard beat the Obelisk's
        for (const p of parts) {                     // red laser zaps across, from up on one side down to the other
          if (p.kind === "crystal") {
            const lv = 0.5 + 0.5 * Math.sin(t * 1.3 + p.ph) * 0.4 + energy * 0.6, h = p.h * H * (0.85 + 0.3 * lv), w = p.w * W, x = p.x * W, y = H;
            const tx = x + Math.sin(p.tilt) * h, ty = y - Math.cos(p.tilt) * h;
            const gr = g.createLinearGradient(x, y, tx, ty);
            const tc = [[[40, 200, 60], [170, 255, 140]], [[40, 100, 235], [150, 200, 255]], [[125, 40, 205], [215, 150, 255]]][p.tone || 0];
            gr.addColorStop(0, rgba(tc[0], 0.55)); gr.addColorStop(1, rgba(tc[1], 0.25 + 0.4 * lv));
            g.fillStyle = gr; g.beginPath(); g.moveTo(x - w, y); g.lineTo(x - w * 0.6 + (tx - x) * 0.6, y - h * 0.6); g.lineTo(tx, ty);
            g.lineTo(x + w * 0.6 + (tx - x) * 0.6, y - h * 0.6); g.lineTo(x + w, y); g.closePath(); g.fill();
          } else {
            p.y -= p.vy * dt * (1 + energy * 1.5); if (p.y < 0.45) { p.y = 1.02; p.x = Math.random(); }
            const a = Math.min(1, (p.y - 0.45) / 0.25) * (0.3 + 0.4 * Math.sin(t * 3 + p.ph) ** 2);
            g.fillStyle = rgba(p.col || [120, 255, 110], a); g.beginPath(); g.arc((p.x + 0.01 * Math.sin(t + p.ph)) * W, p.y * H, p.r * u, 0, TAU); g.fill();
          }
        }
        // (2026-11-11: with a tower on, its own weapon from its tip instead: the Obelisk's laser, the Prism tower's beam,
        // the Tesla coil's lightning, down to the ground off to one side; Flow's towers fire their own, so nothing here)
        const gn = gunAt && performance.now() / 1000 - gunAt.at < 0.4 ? gunAt : null;
        if (gn && gn.own) { g.globalCompositeOperation = "source-over"; break; }
        if (strong && t - lastBurst > (gn ? 4.5 : 2.2)) {   // (a tower: less often, 2026-11-11)
          lastBurst = t; cncZap = gn ? { gun: gn.kind, side: gn.x < 0.5 ? 1 : -1 } : { y0: rnd(0.1, 0.35), y1: rnd(0.5, 0.85), left: Math.random() < 0.5 }; }
        const zf = (t - lastBurst) / 0.45;
        if (cncZap && cncZap.gun && zf < 1 && gn) {
          const x0 = gn.x * W, y0 = gn.y * H, x1 = x0 + cncZap.side * 0.32 * W, y1 = 0.9 * H, a = 1 - zf, L = Math.min(1, zf * 6);
          const ex = x0 + (x1 - x0) * L, ey = y0 + (y1 - y0) * L;
          const looks = { obelisk: [[255, 40, 30], [255, 90, 60], [255, 230, 220]], prism: [[60, 140, 255], [140, 210, 255], [240, 250, 255]], tesla: [[90, 120, 255], [150, 190, 255], [235, 240, 255]] }[cncZap.gun];
          const path = (jag, n) => { const p = [[x0, y0]]; for (let k = 1; k <= n; k++) { const f = k / n; p.push([x0 + (ex - x0) * f + (k < n ? rnd(-1, 1) * jag : 0), y0 + (ey - y0) * f + (k < n ? rnd(-1, 1) * jag * 0.5 : 0)]); } return p; };
          const P = cncZap.gun === "tesla" ? path(u * 3.5, 12) : cncZap.gun === "obelisk" ? path(u * 0.6, 8) : path(0, 1);
          const strokes = (pts, s) => { for (const [i, [wd, al]] of [[u * 2.4, 0.25], [u, 0.6], [u * 0.4, 0.95]].entries()) {
            g.strokeStyle = rgba(looks[i], al * a); g.lineWidth = wd * s; g.beginPath(); pts.forEach(([x, y], j) => (j ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); } };
          strokes(P, 1);
          if (cncZap.gun === "tesla") for (let b = 0; b < 2; b++) {             // (forks off the bolt)
            const from = P[3 + b * 4], q = [from]; let [x, y] = from;
            for (let k = 0; k < 4; k++) { x += cncZap.side * rnd(0.2, 1.4) * u * 2.5; y += rnd(0.4, 1.4) * u * 2.5; q.push([x, y]); }
            strokes(q, 0.6);
          }
          if (L >= 1) {                                                            // (where it hits: a flash)
            const gr = g.createRadialGradient(x1, y1, 0, x1, y1, u * 7);
            gr.addColorStop(0, rgba(looks[2], 0.9 * a)); gr.addColorStop(0.4, rgba(looks[1], 0.4 * a)); gr.addColorStop(1, rgba(looks[0], 0));
            g.fillStyle = gr; g.beginPath(); g.arc(x1, y1, u * 7, 0, TAU); g.fill();
          }
        }
        if (cncZap && !cncZap.gun && zf < 1) {
          const x0 = cncZap.left ? 0 : W, x1 = cncZap.left ? W : 0, y0 = cncZap.y0 * H, y1 = cncZap.y1 * H, a = 1 - zf;
          for (const [wd, c, al] of [[u * 2.2, [255, 40, 30], 0.25], [u * 0.9, [255, 90, 60], 0.6], [u * 0.35, [255, 230, 220], 0.9]]) {
            g.strokeStyle = rgba(c, al * a); g.lineWidth = wd; g.beginPath(); g.moveTo(x0, y0);
            for (let k = 1; k <= 8; k++) { const f = k / 8; g.lineTo(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f + (k < 8 ? rnd(-1, 1) * u * 0.8 : 0)); }
            g.stroke();
          }
        }
        g.globalCompositeOperation = "source-over";
        break;
      }
      case "marvel": {                               // Marvel (2026-11-12): red and gold embers rising, arc-blue ones too, faster with the
        g.globalCompositeOperation = "lighter";      // music; on a hard beat Thor's lightning cracks down from the top, forking, a flash where it lands
        for (const p of parts) {
          p.y -= p.vy * dt * (1 + energy * 1.5); if (p.y < -0.02) { p.y = 1.02; p.x = Math.random(); }
          const a = Math.min(1, p.y * 3) * (0.25 + 0.45 * Math.sin(t * 3 + p.ph) ** 2);
          g.fillStyle = rgba(p.col, a); g.beginPath(); g.arc((p.x + 0.012 * Math.sin(t * 0.8 + p.ph)) * W, p.y * H, p.r * u, 0, TAU); g.fill();
        }
        if (strong && t - lastBurst > 2.6) {
          lastBurst = t; const x0 = rnd(0.2, 0.8) * W, x1 = x0 + rnd(-0.2, 0.2) * W, y1 = rnd(0.55, 0.85) * H, P = [[x0, 0]];
          for (let k = 1; k <= 12; k++) { const f = k / 12; P.push([x0 + (x1 - x0) * f + (k < 12 ? rnd(-1, 1) * u * 4 : 0), y1 * f]); }
          const forks = [3, 6, 8].map((i) => { const q = [P[i]]; let [x, y] = P[i]; const sd = Math.random() < 0.5 ? -1 : 1;
            for (let k = 0; k < 4; k++) { x += sd * rnd(0.5, 1.5) * u * 3; y += rnd(0.5, 1.5) * u * 3; q.push([x, y]); } return q; });
          bolts = [{ P, forks, x1, y1 }];
        }
        const bf = (t - lastBurst) / 0.4;
        if (bolts.length && bolts[0].P && bf < 1) {
          const b = bolts[0], a = 1 - bf, L = [[u * 2.6, [90, 120, 255], 0.25], [u, [150, 190, 255], 0.6], [u * 0.4, [240, 245, 255], 0.95]];
          for (const pts of [b.P, ...b.forks]) for (const [wd, c, al] of L) {
            g.strokeStyle = rgba(c, al * a); g.lineWidth = wd * (pts === b.P ? 1 : 0.6); g.beginPath(); pts.forEach(([x, y], j) => (j ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); }
          const gr = g.createRadialGradient(b.x1, b.y1, 0, b.x1, b.y1, u * 9);
          gr.addColorStop(0, rgba([240, 245, 255], 0.8 * a)); gr.addColorStop(0.4, rgba([150, 190, 255], 0.35 * a)); gr.addColorStop(1, rgba([90, 120, 255], 0));
          g.fillStyle = gr; g.beginPath(); g.arc(b.x1, b.y1, u * 9, 0, TAU); g.fill();
          if (bf < 0.15) { g.fillStyle = rgba([200, 215, 255], 0.12 * (1 - bf / 0.15)); g.fillRect(0, 0, W, H); }   // (the sky lighting up)
        }
        g.globalCompositeOperation = "source-over";
        break;
      }
      case "shootingstars": {                        // Bag Raiders' Shooting Stars (2026-11-11): a night sky's stars twinkling; shooting stars
        g = skyFor(g);
        g.globalCompositeOperation = "lighter";      // streaking down across it now and then, more with the music, one at once on a strong beat
        for (const p of parts) {
          if (p.kind !== "star") continue;
          g.fillStyle = rgba([255, 248, 225], 0.12 + 0.45 * Math.sin(t * p.sp + p.ph) ** 2 * (0.7 + 0.6 * energy));
          g.beginPath(); g.arc(p.x * W, p.y * H, p.r * u, 0, TAU); g.fill();
        }
        const go = (p) => { const a = rnd(0.45, 0.75), v = rnd(0.6, 1.0) * Math.hypot(W, H);
          Object.assign(p, { on: true, x: rnd(0.15, 1.1) * W, y: rnd(-0.1, 0.35) * H, vx: -Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: rnd(1.0, 1.6), len: rnd(0.12, 0.25) * Math.hypot(W, H),
            c: [[255, 214, 90], [255, 140, 200], [170, 150, 255], [120, 210, 255], [255, 245, 220]][Math.floor(rnd(0, 5))] }); };
        if (strong && t - lastBurst > 0.7) { lastBurst = t; const p = parts.find((q) => q.kind === "meteor" && !q.on); if (p) go(p); }
        g.lineCap = "round";
        for (const p of parts) {
          if (p.kind !== "meteor") continue;
          if (!p.on) { p.wait -= dt * (1 + 2 * energy); if (p.wait <= 0) go(p); continue; }
          p.age += dt; p.x += p.vx * dt; p.y += p.vy * dt;
          const f = p.age / p.life;
          if (f >= 1) { p.on = false; p.wait = rnd(1.5, 6); continue; }
          const a = Math.sin(Math.PI * Math.min(1, f * 1.4)), l = Math.hypot(p.vx, p.vy), tx = p.x - (p.vx / l) * p.len * a, ty = p.y - (p.vy / l) * p.len * a;
          const gr = g.createLinearGradient(p.x, p.y, tx, ty);
          gr.addColorStop(0, rgba(p.c, 0.9 * a)); gr.addColorStop(1, rgba(p.c, 0));
          g.strokeStyle = gr; g.lineWidth = Math.max(1, u * 0.45);
          g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(tx, ty); g.stroke();
          g.fillStyle = rgba([255, 255, 255], 0.9 * a); g.beginPath(); g.arc(p.x, p.y, u * 0.5, 0, TAU); g.fill();
        }
        g.globalCompositeOperation = "source-over";
        break;
      }
      case "foofighters": {                          // white balls, as the cover's molecule's, drifting slowly up, thin white rods
        if (strong && t - lastBurst > 0.5) lastBurst = t;   // between the ones close together; each swelling with its own part of the music
        const fl = Math.max(0, 1 - (t - lastBurst) / 0.4), P = [];
        for (const p of parts) {
          p.y -= p.vy * dt * (1 + energy); if (p.y < -0.05) { p.y = 1.05; p.x = Math.random(); }
          P.push([(p.x + 0.015 * Math.sin(t * 0.4 + p.ph)) * W, p.y * H, p.r * u * (1 + 0.3 * energy + 0.15 * fl)]);
        }
        g.lineWidth = Math.max(1, u * 0.18);
        for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
          const d = Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]), near = 1 - d / (u * 22);
          if (near <= 0) continue;
          g.strokeStyle = rgba([235, 240, 250], 0.35 * near); g.beginPath(); g.moveTo(P[i][0], P[i][1]); g.lineTo(P[j][0], P[j][1]); g.stroke();
        }
        for (const [x, y, r] of P) {
          const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
          gr.addColorStop(0, "rgba(255,255,255,0.8)"); gr.addColorStop(0.7, "rgba(200,205,215,0.6)"); gr.addColorStop(1, "rgba(90,100,120,0.5)");
          g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
        }
        break;
      }
      case "valentine": {                            // hearts floating up, swaying; on a strong beat a little burst of them
        for (const p of parts) {
          p.y -= p.vy * dt * (1 + energy * 0.8); if (p.y < -0.05) { Object.assign(p, heartPart()); p.y = 1.05; }
          const beatS = 1 + 0.12 * beat;
          g.fillStyle = rgba(p.c, 0.55);
          pathAt(g, heartSub, (p.x + 0.025 * Math.sin(t * 0.9 + p.ph)) * W, p.y * H, p.s * u * beatS, p.rot + 0.2 * Math.sin(t * 1.3 + p.ph)); g.fill();
        }
        if (strong && t - lastBurst > 0.8) {
          lastBurst = t;
          const bx = rnd(0.2, 0.8) * W, by = rnd(0.25, 0.6) * H;
          for (let k = 0, m = lite ? 6 : 10; k < m; k++) { const a = (k / m) * TAU + rnd(0, 0.3), v = u * rnd(12, 22); rings.push({ x: bx, y: by, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, c: HEARTS[k % 4] }); }
        }
        for (let i = rings.length - 1; i >= 0; i--) {
          const r = rings[i]; r.age += dt / 1.2;
          if (r.age >= 1) { rings.splice(i, 1); continue; }
          r.vx *= Math.pow(0.3, dt); r.vy = r.vy * Math.pow(0.3, dt) - u * 3 * dt; r.x += r.vx * dt; r.y += r.vy * dt;
          g.fillStyle = rgba(r.c, 0.8 * (1 - r.age)); pathAt(g, heartSub, r.x, r.y, u * 1.1, 0); g.fill();
        }
        break;
      }
      case "stpatricks": {                           // shamrocks drifting down, turning; gold glinting; on a strong beat a burst of gold
        for (const p of parts) {
          if (p.kind === "glint") {
            const k = Math.sin(t * p.sp + p.ph) ** 8;
            if (k < 0.05) continue;
            g.fillStyle = rgba([255, 215, 80], 0.8 * k); starPath(g, p.x * W, p.y * H, p.r * u * 2, 4, 0.25, 0); g.fill();
            continue;
          }
          p.y += p.vy * dt * (1 + energy); p.rot += p.vr * dt; if (p.y > 1.05) { p.y = -0.05; p.x = Math.random(); }
          g.fillStyle = "rgba(40,190,90,0.6)";
          pathAt(g, cloverSub, (p.x + 0.03 * Math.sin(t * 0.7 + p.ph)) * W, p.y * H, p.s * u, p.rot); g.fill();
        }
        if (strong && t - lastBurst > 0.9) { lastBurst = t; burst(W, H, [hex("#ffd34d"), hex("#ffe98a"), hex("#3ad06a")], lite); }
        drawSparks(g, H, dt);
        break;
      }
      case "anzac": {                                // calm, still, whatever the music: the dawn's glow low down, a few last stars fading over it,
        const gs = skyFor(g), GS = scen ? Math.min(H * 0.55, GY * 0.75) : H * 0.55;   // poppies drifting slowly down
        const gr = gs.createLinearGradient(0, GY, 0, GY - GS);   // (Vaporwave: the dawn behind its skyline, up from the horizon)
        gr.addColorStop(0, "rgba(255,150,60,0.28)"); gr.addColorStop(0.5, "rgba(255,110,60,0.1)"); gr.addColorStop(1, "rgba(255,90,60,0)");
        gs.fillStyle = gr; gs.fillRect(0, GY - GS, W, GS);
        for (const p of parts) {
          if (p.kind === "star") {
            gs.fillStyle = rgba([255, 255, 255], 0.12 + 0.18 * Math.sin(t * 0.5 + p.ph) ** 2);
            gs.beginPath(); gs.arc(p.x * W, p.y * H, p.r * u, 0, TAU); gs.fill();
            continue;
          }
          p.y += p.vy * dt; p.rot += p.vr * dt; if (p.y > 1.05) { p.y = -0.05; p.x = Math.random(); }
          poppy(g, (p.x + 0.02 * Math.sin(t * 0.4 + p.ph)) * W, p.y * H, p.s * u, p.rot, 0.75);
        }
        break;
      }
    }
    g0.restore();
  }

  return Object.assign(api, {
    now,
    song,
    track,                                           // (the track playing, a song or a book's: what song() needs from it)
    status,
    uses,
    // (the name to show briefly on the visualiser, or null: none on, nothing it changes, or Show Theme Name off)
    label: () => (now() && cfg().themeLabel !== false && (uses("colours") || uses("shapes") || uses("effects")) ? allNames() : null),
    fx,
    scenery: (s) => { scen = s || null; },          // (Vaporwave's, while it shows; else null)
    showing: (s) => { showing = s || null; },       // (the visualiser under the effects: viz.js, tvviz.js)
    gun: (o) => { gunAt = { ...o, at: performance.now() / 1000 }; },   // (a tower shape: its tip, its kind; own: it fires itself)
    refresh: () => { checked = 0; },                // (the switches changed: look again now)
    id: () => (now() ? theme.id : null),
    also: () => (now(), extra),                      // (a holiday's with a song's theme, or null)
    // (every theme in the mix now, the leading one first: ticked ones all, not only the one whose turn it is; on Auto
    // the song's and a holiday's when mixed. [] for none. For a visualiser's extras that should show whenever a
    // theme is in the mix, not only leading it: the Maze's Doom bar and demons, 2026-12-12)
    ids: () => (now() ? [theme].concat(extras.length ? extras : extra ? [extra] : []).map((x) => x.id) : []),
    name: () => (now() ? allNames() : null),
    pin,                                             // (the visualiser menu: the themes' ids to hold here (or one), null for Auto)
    toggle,                                          // (one ticked or unticked)
    toggleMany,                                      // (a group's, all ticked or unticked)
    onNow,                                           // (on Auto: the ids of the ones on now; [] when ticked ones are held)
    pinned: () => pinned().map((th) => th.id),       // (the ones held here, in the order ticked; [] for Auto or No Theme)
    none: () => noneHeld(),                          // (No Theme held here)
  });
})();
