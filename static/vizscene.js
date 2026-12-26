"use strict";
// The basic scene visualisers (2026-11-26), drawn on the 2D canvas like Bars (vizclassic.js hands them their frames,
// so they work everywhere Bars does: no WebGL needed, the TVs too):
// - Thunderstorm: the user's picture of a cloudy night over mountains (storm-night.webp, 2026-11-26; four more of
//   theirs to pick from or take turns since 2026-11-30, VIZ_STORM_PICS), rain that gets
//   heavier as the music gets louder, and forked lightning on the bass hits, each bolt coming down out of one of the
//   picture's clouds onto its mountains (VIZ_STORM_SITES) and lighting the clouds round it. Until the picture's
//   loaded (or if it can't be), a drawn night sky instead: stars between rolling clouds. The flashes are soft and capped for photosensitivity
//   (vizStormStrike, vizStormFlash): never more than one every 1.5 s, eased in and out (never a hard on/off), at most
//   a quarter of the way to white, and over the clouds round the bolt rather than the whole screen. With Reduce Motion
//   on, no flash at all and slower rain.
// - Starfield: flying through streaking stars at one steady, fairly fast speed (the user's, 2026-11-26: speeding up
//   and slowing with the music stuttered), each star coloured and glowing gently with its own part of the spectrum.
// - Oscilloscope: a glowing scope trace with phosphor trails, made from the music's levels (the same 64 bands every
//   visualiser gets, so it looks the same on the phone app, the TVs and the browser: it isn't the raw waveform), as a
//   line, a circle or a Lissajous figure.
// - Lava Lamp: slow blobs that rise, merge and split, swelling with the bass.
// Each one's settings are in VizCfg.c.storm / .stars / .scope / .lava (vizset.js). Written for the TVs' older
// browsers (Chrome 63): no ?. or ??, no catch without its (e).

// ---- Thunderstorm's lightning (cut out and run by tests/check_vizscene.py)
// A strike: only on a beat of at least `min` (0..1), and never within GAP ms of the last one. st: {last}.
const VIZ_STORM_GAP = 1500, VIZ_STORM_CAP = 0.25;
function vizStormStrike(st, now, beat, min) {
  if (!(beat >= min) || now - st.last < VIZ_STORM_GAP) return false;
  st.last = now;
  return true;
}
// Where the bolts strike, in percent of the picture (storm-night.webp, 1448x1086): [from x, y] in its storm clouds' dark
// undersides, [to x, y] on the mountains' skyline. Kept off the tall trees on the left (they're in front).
const VIZ_STORM_SITES = [
  [20, 28, 25, 41], [30, 25, 33, 44], [40, 30, 44, 42], [50, 27, 52, 45], [18, 30, 20, 43], [57, 30, 58, 47],
  [62, 24, 64, 49], [70, 28, 70, 46], [77, 22, 80, 40], [83, 26, 82, 45], [88, 24, 88, 40.8], [93, 28, 91, 39],
  [36, 24, 37, 43], [96, 30, 96, 41.4]];
// (2026-12-01: every picture's landings checked against it, none left in the sky above the skyline and no two bolts
// crossing)
// Thunderstorm's pictures (2026-11-30, the user's: the night mountains first, the usual; the others theirs to pick in
// its settings or the visualiser menu, or all taking turns, 3 minutes each). Each the same 1448x1086 size, with its
// own strike places as above: from the clouds onto the skyline, the castles and Clock Town's tower, never the trees in
// front.
const VIZ_STORM_PICS = [["night", "Night Mountains"], ["hyrule", "OoT Hyrule"], ["bliss", "XP Bliss"], ["ruins", "BotW Hyrule"], ["termina", "Termina"], ["terminav", "Termina (Variant)"],
  ["yuri", "C&C Yuri"], ["allied", "C&C Allies"], ["soviet", "C&C Soviet"], ["tiberium", "Tiberium Field"], ["dominator", "Psychic Dominator"],
  ["weather", "Weather Control Device"], ["nuke", "Nuclear Missile Silo"],
  ["juggernaut", "Twin Juggernauts"], ["apocalypse", "Apocalypse Tanks"], ["nod", "Hand of Nod"], ["mammoth", "Mammoth Mk. II"], ["invasion", "Paratrooper Invasion"], ["kirov", "Kirov Airships"], ["singapore", "Singapore"], ["fourthwing", "Fourth Wing Dragons"], ["kowloon", "Kowloon Walled City"], ["bangkok", "Bangkok"],
  ["nyc", "New York City"], ["paris", "Eiffel Tower"], ["fvj1", "Freddy vs Jason 1"], ["fvj2", "Freddy vs Jason 2"], ["fvj3", "Freddy vs Jason 3"],
  ["fvj4", "Freddy vs Jason 4"], ["br1", "Blade Runner 1"], ["br2", "Blade Runner 2"], ["br3", "Blade Runner 3"], ["damocles", "Damocles Fortress"],
  ["guren", "Guren vs Lancelot"], ["gawain", "Gawain"], ["zero", "Zero on the Gawain"],
  ["char", "Char and the Red Zaku"], ["amuro", "Amuro and the Gundam"], ["ms08", "08th MS Team"], ["akira", "Akira Bike Slide"],
  ["yugi", "Yugi and Slifer"], ["obelisk", "Kaiba and Obelisk"], ["ra", "Marik and Ra"], ["redeyes", "Joey and Red-Eyes"], ["blueeyes", "Kaiba and the Blue-Eyes"],
  ["magician", "Yugi and the Dark Magician"], ["trio", "Yugi and the Magician Trio"], ["lawliet", "L Beneath the Storm"], ["ryukroof", "Light and Ryuk"], ["ryukpixel", "Ryuk at Sunset"], ["luna", "Luna by the Harbour"], ["lunagarden", "Luna on the Garden Path"], ["doom", "Doom Fortress"], ["kiss", "KISS Stage"], ["lp", "Linkin Park Stage"], ["xmas", "North Pole"], ["xstreet", "Christmas Street"], ["xmarket", "Christmas Market"],
  ["xcity", "Christmas Plaza"], ["xrink", "Christmas Rink"], ["whoville", "Whoville"], ["crumpit", "Mount Crumpit"], ["vegeta", "Vegeta"],
  ["capsule", "Capsule Corp"], ["cell", "Cell Games Arena"], ["namek", "Namek"], ["kai", "Kai Grasslands"], ["trunks", "Future Trunks"], ["deftones", "Deftones Stage"],
  ["tdg", "Three Days Grace Stage"], ["halo", "Halo Ring"], ["mario", "Mushroom Kingdom"], ["sonic", "Green Hill Zone"], ["sims", "Sims Suburb"],
  ["rangers", "Command Center"], ["uluru", "Uluru"], ["halloween", "Haunted House"], ["aoe", "Medieval Village"], ["hogwarts", "Hogwarts"], ["ganon", "Ganon's Castle"], ["grave", "Kakariko Graveyard"],
  ["hylia", "Lake Hylia"], ["delfino", "Isle Delfino"], ["valhalla", "Valhalla"], ["gulch", "Blood Gulch"], ["brisbane", "Brisbane"], ["goldcoast", "Gold Coast"], ["perth", "Perth"], ["adelaide", "Adelaide"], ["sydney", "Sydney"], ["melbourne", "Melbourne"], ["ute", "Purple Ute"], ["oceanview", "Ocean View Hotel"], ["grove", "Grove Street"], ["stark", "Stark Tower"], ["mansion", "Stark Mansion"],
  ["plaza", "Seaside Plaza"], ["cross", "The Cross"]];   // (The Cross: only with Christian Visualisers And Themes, vizHolyHid("pic"))
const VIZ_STORM_TURN = 180;                         // (the usual; Picture Duration, storm.turnFor, says, 2026-12-03: vizStormTurn)
function vizStormTurn(C) { return vizTurnFor(C, VIZ_STORM_TURN); }
// the themes with their own pictures here: shown while that theme is on (stormPic)
const VIZ_STORM_THEME = { cnc: ["yuri", "allied", "soviet", "tiberium", "dominator", "weather", "nuke", "juggernaut", "apocalypse", "nod", "mammoth", "invasion", "kirov"], zelda: ["hyrule", "ruins", "termina", "terminav", "ganon", "grave", "hylia"], doom: ["doom"], kiss: ["kiss"], linkinpark: ["lp"], christmas: ["xmas", "xstreet", "xmarket", "xcity", "xrink", "whoville", "crumpit"],
  dbz: ["vegeta", "capsule", "cell", "namek", "kai", "trunks"], deftones: ["deftones"], tdg: ["tdg"], halo: ["halo", "valhalla", "gulch"], mario: ["mario", "delfino"], sonic: ["sonic"],
  sims: ["sims"], rangers: ["rangers"], australia: ["uluru", "brisbane", "goldcoast", "perth", "adelaide", "sydney", "melbourne"], halloween: ["halloween", "fvj1", "fvj2", "fvj3", "fvj4"], christian: ["cross"], gta: ["oceanview", "grove"], hp: ["hogwarts"], fvj: ["fvj1", "fvj2", "fvj3", "fvj4"], codegeass: ["damocles", "guren", "gawain", "zero"], gundam: ["char", "amuro", "ms08"], yugioh: ["yugi", "obelisk", "ra", "redeyes", "blueeyes", "magician", "trio"], fourthwing: ["fourthwing"], marvel: ["stark", "mansion"] };
// pictures with no theme that sit in a group of the menu all the same, by the group (vizpick.js VIZ_PICK_GROUPS; 2026-12-05,
// the user's: Akira under Anime, with no theme of its own)
const VIZ_STORM_GROUP = { akira: "anime", lawliet: "anime", ryukroof: "anime", ryukpixel: "anime",   // (Death Note's three, no theme, 2026-12-05, the user's)
  br1: "films", br2: "films", br3: "films",   // (Blade Runner under Movies, 2026-12-05, the user's)
  singapore: "places", kowloon: "places", nyc: "places", paris: "places" };   // (the real cities under Real World Locations, 2026-12-05, the user's)
// the show or film a picture with no theme is under in its group, a page of its own named for it (2026-12-05, the user's:
// Death Note's three under Death Note, Akira under Akira, not loose among the shows)
const VIZ_STORM_SHOW = { akira: "Akira", lawliet: "Death Note", ryukroof: "Death Note", ryukpixel: "Death Note", br1: "Blade Runner", br2: "Blade Runner", br3: "Blade Runner" };
const VIZ_STORM_PIC = {
  night: { file: "storm-night.webp", keep: [30, 66], fx: 45, sites: VIZ_STORM_SITES },
  hyrule: { file: "storm-hyrule.webp", keep: [30, 85], fx: 62, sites: [[35, 25, 36, 44], [45, 22, 47, 43], [52, 28, 55, 44], [60, 20, 62, 43], [68, 24, 70, 42],
    [72, 18, 77, 39], [80, 14, 86.5, 26.6], [93, 18, 94, 34], [40, 30, 42, 44], [56, 15, 58, 44]] },
  bliss: { file: "storm-bliss.webp", sites: [[10, 40, 12, 62], [20, 35, 22, 61], [30, 42, 32, 62], [40, 38, 42, 64], [50, 45, 51, 66],
    [58, 35, 60, 68], [66, 44, 68, 69], [74, 40, 75, 70], [82, 38, 84, 71], [90, 45, 91, 71]] },
  ruins: { file: "storm-ruins.webp", keep: [15, 90], fx: 40, sites: [[18, 30, 17, 45], [30, 26, 33, 35], [40, 28, 43, 46], [50, 30, 52, 48], [58, 25, 61, 48],
    [66, 30, 68, 50], [74, 24, 76, 47], [82, 20, 85.5, 40.3], [88, 26, 89, 40], [94, 28, 96, 42]] },
  termina: { file: "storm-termina.webp", keep: [30, 80], fx: 55, sites: [[22, 27, 16, 33], [27, 28, 21, 38], [34, 30, 31, 43], [42, 28, 42.5, 46], [50, 25, 57, 37],
    [66, 25, 66, 45.6], [72, 20, 73, 44.9], [80, 24, 84, 40], [88, 18, 92, 34], [96, 22, 97, 40]] },
  // (2026-12-03, the user's: the moon-faced clock one, before Termina, now its Variant; the same land, the same places)
  terminav: { file: "storm-terminav.webp", keep: [30, 80], fx: 55, sites: [[22, 27, 16, 33], [27, 28, 21, 38], [34, 30, 31, 43], [42, 28, 42.5, 46], [50, 25, 57, 37],
    [66, 25, 66, 45.6], [72, 20, 73, 44.9], [80, 24, 84, 40], [88, 18, 92, 34], [96, 22, 97, 40]] },
  // the three Command & Conquer bases (Red Alert 2: Yuri, the Allies, the Soviets), the bolts onto their mountains, Yuri's
  // Psychic Tower and grinder's spires, the Tesla coil, the statue, the radar dome, the Chronosphere and the Prism Towers.
  // (2026-12-01: each landing checked against the picture, on a peak or a tip, never in the sky above; every bolt from
  // the clouds, never from inside the scene)
  yuri: { file: "storm-yuri.webp", keep: [10, 90], fx: 60, sites: [[13, 4, 14.5, 15.8], [22, 6, 20.6, 25.4], [30, 6, 29.2, 25.6], [33, 8, 31.7, 20.9],
    [48, 8, 48.5, 25.2], [58, 1, 58.5, 10.2], [72, 8, 73, 26.8], [78, 4, 79.6, 13.4], [82, 1, 82.2, 8.6], [90, 8, 90.3, 21.6],
    [95, 6, 96.3, 22.2]] },
  allied: { file: "storm-allied.webp", keep: [8, 92], fx: 58, sites: [[7, 10, 7, 24], [20, 8, 20.4, 22], [34, 12, 34.5, 27.5], [25, 10, 24.3, 26.6], [55, 6, 55, 20],
    [68, 12, 70, 28], [74, 10, 74, 26], [80, 8, 79.5, 24.5], [90, 12, 91.2, 26.8], [43, 10, 52, 51.5]] },
  soviet: { file: "storm-soviet.webp", keep: [8, 95], fx: 35, sites: [[20, 0, 20, 6], [35, 8, 34.5, 21], [42, 6, 42, 21], [50, 10, 51, 24], [58, 8, 57, 24],
    [62, 6, 63.5, 24.7], [73, 10, 74, 26], [85, 4, 85, 22.7], [94, 4, 94, 19], [45, 15, 46, 29.9], [86, 10, 84, 50]] },
  // the dark fortress (the user's picture, 2026-12-01, as it is; the Doom theme's): onto the far peaks, the fortress's
  // spire tips and the ruined arch's top, each checked against the picture
  doom: { file: "storm-doom.webp", keep: [5, 95], fx: 70, sites: [[18, 22, 19, 34], [37, 22, 36, 35.7], [45, 16, 44.2, 29.7], [52, 8, 51.2, 20.5], [63, 2, 63.9, 13.3],
    [66, 1, 65.2, 10], [71, 6, 70.9, 18.3], [78, 2, 79.4, 11.3], [86, 14, 86, 27.3], [96, 1, 97.5, 9.3], [8, 6, 8, 18.7]] },
  // KISS on stage before the fortress (the user's picture, 2026-12-01, as it is, the KISS theme's): onto the arch,
  // a far peak, the spire tips, the stage's truss towers and the tip of Ace's guitar (the user's), each checked
  // against the picture
  // (2026-12-02: the user's animated KISS GIF, 864x648, its fireworks and the stage's fire moving: anim, those pieces only)
  kiss: { file: "storm-kiss.webp", anim: { file: "storm-kiss-fx.webp", w: 675, h: 274, n: 54, cols: 9, fps: 12.5,
    parts: [[638, 275, 121, 179, 0, 0], [142, 0, 413, 176, 121, 0], [582, 2, 141, 123, 534, 0], [421, 273, 41, 95, 0, 179], [469, 273, 40, 95, 41, 179], [761, 58, 66, 78, 81, 179], [319, 380, 75, 73, 147, 179], [442, 384, 41, 73, 222, 179], [539, 384, 41, 73, 263, 179], [628, 384, 41, 73, 304, 179], [264, 380, 39, 72, 345, 179], [445, 642, 16, 6, 384, 179]] },
    keep: [25, 95], fx: 58, sites: [[8, 6, 8, 18.8], [16, 10, 18, 24.7], [34, 6, 33, 19.3], [38.5, 23, 37.8, 29], [43.5, 18, 44.8, 25.2],
    [60, 4, 58.3, 16], [65, 0, 65.2, 7], [68.5, 1, 69.8, 12], [86, 9, 87, 21], [95, 0, 94.8, 6.3],
    [82, 7, 73.9, 58.3]] },
  // Linkin Park on stage (the user's new picture, 2026-12-02, the Linkin Park theme's): onto the truss towers' tops, the
  // floodlights and the rig, never the band; every start low enough to show on a 16:9 screen (its top 4% cut off there),
  // and three in the middle third, for a phone held upright. Each checked against the picture
  lp: { file: "storm-lp.webp", keep: [5, 95], sites: [[16, 5, 16.2, 13.8], [84, 5, 83.8, 13.8], [35, 5, 34.8, 11.8], [64.5, 5, 64.5, 11.8], [5, 5, 5.2, 17.5],
    [95, 5, 95.2, 17.5], [50, 5, 50, 13.6], [23, 6, 23, 21.5], [77, 6, 76.8, 21.5]] },
  // Santa's North Pole (the user's picture, 2026-12-01, saved as WebP, the Christmas theme's; under its snowstorm no
  // lightning, these for when it's picked otherwise): onto the weathervane, the chimney, the workshop's roof peak, two
  // far peaks and the trees' tips, each checked against the picture
  xmas: { file: "storm-xmas.webp", keep: [5, 95], fx: 66, sites: [[80, 7, 79, 19.5], [90, 20, 89.2, 32], [15, 17, 16, 30.3], [44, 20, 43, 33.3], [48, 26, 49.2, 39.7],
    [56, 26, 54.5, 39], [35, 28, 35, 41.3], [12, 30, 13.2, 42], [66, 18, 67, 31]] },
  // Vegeta under the storm clouds (the user's picture, 2026-12-01, saved as WebP, the Dragon Ball Z theme's): flashes
  // only, no bolts (bolts: false; the user's), each strike lighting the clouds round one of these places in the sky
  vegeta: { file: "storm-vegeta.webp", keep: [45, 98], fx: 64, bolts: false, sites: [[8, 8, 8, 20], [20, 5, 20, 18], [32, 10, 32, 24], [45, 6, 45, 18], [60, 3, 60, 12],
    [75, 4, 75, 13], [90, 4, 90, 14], [12, 40, 12, 52], [28, 45, 28, 58], [18, 65, 18, 78], [30, 70, 30, 84]] },
  // the user's pictures of 2026-12-01 (evening), saved as WebP, each the theme's below (VIZ_STORM_THEME; the Medieval
  // Village (Age of Empires) has none): onto the domes and towers, spires, tree tops, truss tops, castle towers and roof
  // peaks, every start low enough to show on a 16:9 screen and a few in the middle third for a phone held upright; each
  // checked against the picture
  capsule: { file: "storm-capsule.webp", keep: [15, 88], sites: [[38, 8, 38.2, 34], [62, 6, 61.8, 34], [50, 12, 50, 40], [20, 10, 20.5, 37], [10, 12, 10.5, 38.5],
    [76, 8, 76.5, 39], [83, 12, 82.5, 39.5], [92, 10, 92, 41]] },
  // the four spires' tips, the mesa tops and the mountains behind
  cell: { file: "storm-cell.webp", keep: [8, 95], sites: [[13, 4, 13.4, 14.5], [87, 4, 86.3, 14.5], [28, 6, 28, 26.5], [72, 6, 71.9, 26.5], [45, 8, 45.5, 39.5],
    [62, 6, 61, 40], [24, 5, 25, 31], [8, 6, 8.5, 34], [95, 8, 96, 42], [38, 8, 37, 41]] },
  namek: { file: "storm-namek.webp", keep: [20, 92], fx: 74, sites: [[5, 10, 5, 36], [10.5, 25, 10.5, 56], [70.5, 25, 70.5, 55], [84, 20, 83.9, 56.5], [63, 25, 63, 58],
    [90, 10, 90, 37], [95, 25, 95.5, 48], [36, 22, 36, 47], [50, 20, 50, 47]] },
  kai: { file: "storm-kai.webp", keep: [25, 85], sites: [[91, 10, 91.5, 40], [7, 12, 7.3, 43], [80, 16, 80, 49], [60, 14, 60.5, 44], [35, 16, 35, 47],
    [45, 18, 45, 48], [25, 16, 25, 46], [69, 22, 69, 49]] },
  // (the user's new Deftones stage, 2026-12-02: the truss towers' and arch's tops, the factory's chimney and roofs, never the band)
  deftones: { file: "storm-deftones.webp", keep: [5, 95], sites: [[12.5, 5, 12.5, 13.6], [86.5, 5, 86.5, 15.8], [50, 5, 50, 16.6], [30, 5, 30, 17.4], [70, 5, 70, 17.4],
    [4, 12, 4, 23.5], [95, 5, 94.9, 10], [92, 14, 92.3, 26.6], [40, 6, 40, 17]] },
  // (the user's new Three Days Grace stage, 2026-12-02: the truss towers' tops, the rig's boxes and its middle, the side ledges)
  tdg: { file: "storm-tdg.webp", keep: [3, 97], sites: [[7.5, 5, 7.5, 11.2], [92.5, 5, 92.4, 10.8], [26, 5, 26, 14], [40.6, 5, 40.6, 14], [58.9, 5, 58.9, 14], [73.8, 5, 73.8, 14],
    [50, 6, 50, 15.5], [3, 8, 3, 17.6], [97, 8, 97, 17.6]] },
  halo: { file: "storm-halo.webp", keep: [25, 75], sites: [[5, 8, 5, 31], [94, 10, 94.5, 34], [76, 20, 76, 56], [15, 22, 15.5, 57], [50, 30, 50, 60],
    [62, 25, 62, 61], [39, 26, 39, 61]] },
  mario: { file: "storm-mario.webp", keep: [40, 98], fx: 72, sites: [[82, 4, 82, 11], [66, 4, 66.5, 14.5], [59, 12, 59, 33.5], [87, 8, 86.6, 22], [93, 6, 93, 21],
    [6, 40, 6, 61.5], [93, 38, 91.5, 50], [15, 14, 14.8, 33.5], [44, 18, 45.6, 40], [50, 20, 50, 48]] },
  sonic: { file: "storm-sonic.webp", keep: [30, 98], fx: 70, sites: [[14, 10, 14, 31], [78, 6, 78, 32], [58, 18, 58, 44], [63, 20, 63, 46], [91, 24, 91.5, 50],
    [32, 18, 32, 43], [23, 20, 23, 45], [46, 30, 46, 50]] },
  sims: { file: "storm-sims.webp", keep: [20, 95], fx: 52, sites: [[68, 8, 68, 35], [44, 10, 44, 37], [56, 12, 56, 40], [19, 10, 19, 39], [91, 6, 91.5, 25],
    [13, 6, 13, 24], [82, 8, 82, 27], [34, 6, 34, 23], [62, 6, 62, 22]] },
  rangers: { file: "storm-rangers.webp", keep: [33, 88], fx: 55, sites: [[64, 6, 64.5, 34], [41, 8, 41, 37], [52, 10, 52, 40], [84, 8, 84.8, 38], [91, 20, 91, 54],
    [10, 16, 10, 45], [26, 20, 26, 52]] },
  uluru: { file: "storm-uluru.webp", keep: [5, 88], fx: 52, sites: [[56, 10, 56, 39.5], [45, 12, 45, 41], [66, 12, 66, 42], [38, 20, 37, 46], [76, 20, 77, 46],
    [90, 22, 90, 48], [22, 6, 22, 24], [62, 8, 62, 40]] },
  halloween: { file: "storm-halloween.webp", keep: [10, 98], fx: 76, sites: [[94, 5, 94.5, 12], [83, 5, 83, 9], [72, 6, 72.5, 20], [91, 6, 91, 17], [30, 22, 30, 48],
    [40, 24, 40, 47], [17, 26, 17, 53], [62, 12, 62, 32], [46, 30, 46, 60]] },
  aoe: { file: "storm-aoe.webp", keep: [5, 98], fx: 52, sites: [[76, 6, 76, 17], [88, 5, 89, 10], [95, 5, 95, 16], [13, 12, 13, 37], [45.5, 12, 45.4, 35.5],
    [41, 6, 41, 21], [58, 6, 57, 24], [85, 6, 85, 16]] },
  // (the spires' tips; the two on the right start below the oak branches, which are in front of the sky)
  hogwarts: { file: "storm-hogwarts.webp", keep: [8, 91], sites: [[52, 6, 52.3, 26], [69, 4, 69.2, 17.5], [24, 8, 24.1, 31], [14, 10, 14.5, 36.4], [82, 20, 83.1, 35],
    [89, 22, 87.7, 33.9], [47, 10, 47, 34.5], [64, 6, 64.1, 25.3], [31, 2, 32.5, 8]] },
  // (Ganondorf's castle, the Zelda theme's too: its spires' tips)
  ganon: { file: "storm-ganon.webp", keep: [5, 95], sites: [[50, 1, 50.5, 6.5], [23, 6, 23.5, 24.1], [78, 6, 77.2, 24.1], [44, 4, 43.9, 19.8], [57, 4, 56.8, 19.2],
    [34, 6, 34.3, 22.8], [66, 6, 65.8, 22.8], [15, 12, 14.8, 35.5], [86, 12, 86.3, 35.9], [92, 16, 91.5, 40.2], [8, 16, 8.3, 41.4]] },
  // (Kakariko's graveyard, the Zelda theme's too: the sky's only between the tree and the cliff, so onto the far
  // treeline, the cliff's edge, the royal tombstone and the arch's top)
  grave: { file: "storm-grave.webp", keep: [15, 92], fx: 55, sites: [[40, 4, 40.5, 18], [48, 2, 49.7, 30.5], [55, 3, 52.5, 23.5], [60, 4, 62, 20.5],
    [68, 3, 69.8, 14], [45, 4, 45, 22], [73, 6, 74.1, 23.5]] },
  // (2026-12-01, the user's, each with its Christmas version: the lab's tower, the dead tree and the far hills; the
  // Shine Gate, lighthouse and hilltops, kept off the balloons; Valhalla's mountains, never the Forerunner beam; the
  // towers, Brisbane's kept left of the tree in front; the Q1's spire, the towers and the sea; Ocean Drive's towers)
  hylia: { file: "storm-hylia.webp", keep: [5, 95], sites: [[21, 2, 20.9, 10.6], [82, 8, 82.5, 29.5], [34, 10, 34.5, 30.5], [45, 12, 45, 33], [55, 10, 54.6, 47],
    [66, 12, 65.6, 37.5], [96, 14, 96.5, 39], [4, 6, 4.1, 18]] },
  delfino: { file: "storm-delfino.webp", keep: [5, 95], fx: 55, sites: [[88, 6, 88.5, 19], [61, 3, 61.1, 14.5], [45, 4, 45.2, 24], [14, 8, 13.8, 22.5],
    [46, 3, 46.5, 13.5], [85, 3, 85, 13], [80, 10, 80.6, 27.6]] },
  valhalla: { file: "storm-valhalla.webp", keep: [10, 90], fx: 45, sites: [[16, 6, 15.9, 25.8], [52, 6, 52.5, 24], [45, 8, 45, 30.5], [75, 4, 74.6, 20.7],
    [96, 4, 96.7, 19], [63, 8, 64, 23], [3, 8, 2.5, 23]] },
  // (Blood Gulch: both bases' antennas, the canyon's rims and the mesa in the middle)
  gulch: { file: "storm-gulch.webp", keep: [10, 90], fx: 45, sites: [[76, 4, 76.3, 25], [69, 6, 69, 20], [55, 6, 55.2, 22], [45, 5, 44.9, 20.5], [34, 4, 34.5, 16],
    [58, 10, 58.7, 42], [32, 12, 32.3, 54], [86, 4, 85.6, 21], [96, 2, 96.5, 12.5]] },
  brisbane: { file: "storm-brisbane.webp", keep: [0, 98], fx: 45, sites: [[11, 2, 11.1, 8.3], [38, 6, 38, 28.7], [32, 8, 32.1, 32.7], [22, 10, 22.1, 34.3],
    [3, 8, 3.1, 31.3], [46, 10, 47, 39.4], [52, 12, 52.8, 42.2], [67, 28, 67.7, 41.9]] },
  // (2026-12-22, the user's: Perth over the Swan River, Adelaide over the Torrens, Sydney Harbour and Melbourne over
  // the Yarra, 1672x941 like Stark Tower, each with a Christmas version (a summer one, as Brisbane's: lights, bows and
  // small trees, no snow; the same places); bolts onto the towers' tops and spires, the Harbour Bridge's arch flags and
  // pylons, St Paul's spires and the dome's)
  perth: { file: "storm-perth.webp", keep: [5, 95], fx: 50, sites: [[9, 3, 9.3, 18.7], [17, 8, 18, 30], [24, 6, 21.5, 29.2], [31, 10, 29.5, 34.2], [40, 10, 41.5, 32.6],
    [47, 2, 50.3, 15.2], [55, 2, 55, 14.2], [66, 2, 64.4, 14.2], [79, 10, 80, 30.7], [88, 6, 87, 22.6], [95, 10, 93, 32.6]] },
  adelaide: { file: "storm-adelaide.webp", keep: [10, 95], fx: 55, sites: [[16, 16, 14.8, 38.8], [20, 18, 18.5, 40.6], [33, 18, 32.5, 37.9], [37, 20, 38, 39.6],
    [49, 16, 48.5, 35.3], [56, 12, 57, 28.9], [64, 12, 63, 28.9], [70, 22, 70, 41.1], [80, 18, 81.5, 41.3], [90, 14, 89, 41.3]] },
  sydney: { file: "storm-sydney.webp", keep: [5, 98], fx: 50, sites: [[24, 8, 26.3, 28.4], [30, 6, 29.9, 27.6], [36, 12, 37.5, 34.1], [45, 12, 44, 32.4], [48, 14, 47.3, 33.7],
    [55, 10, 53.4, 32.7], [57, 16, 56.3, 37.7], [63, 20, 64.5, 41.9], [77, 6, 77.5, 29.6], [82, 8, 79.8, 29.6], [95, 22, 97.5, 44.9]] },
  melbourne: { file: "storm-melbourne.webp", keep: [5, 98], fx: 50, sites: [[12, 18, 10.2, 41.6], [27, 10, 27.6, 33.6], [34, 22, 32.7, 45.1], [40, 22, 41.5, 42.1],
    [51, 3, 51.2, 19.1], [56, 20, 55.5, 39.6], [59, 16, 60, 34.6], [66, 1, 65.6, 12.6], [76, 10, 75.5, 31.6], [81, 12, 80, 33.1], [92, 8, 92.5, 28.9], [98, 22, 97.5, 42.1]] },
  // (2026-12-22, the user's purple ute by a river at night, 1672x941, its Christmas version a summer one too: bolts
  // onto the far shore's hills and towers and the right-hand gum's crown, never the ute; the left gum's canopy hides
  // the sky over the left half, so the flyers cross the right)
  ute: { file: "storm-ute.webp", keep: [10, 80], fx: 50, sites: [[66, 12, 68.5, 41.4], [78, 10, 77.8, 40.3], [58, 18, 61.5, 40.2], [72, 6, 72, 39.7],
    [85, 8, 84, 39.6], [63, 10, 64.5, 40.3], [93, 3, 94.4, 19.4]] },
  // (the Gold Coast: the user's GIF, 2026-12-02, 960x720, its sea moving: anim)
  goldcoast: { file: "storm-goldcoast.webp", anim: { file: "storm-goldcoast-sea.webp", x: 336, y: 320, w: 624, h: 400, n: 24, cols: 6, fps: 12.5 },
    keep: [0, 95], fx: 40, sites: [[31, 0, 32.3, 4.5], [4, 4, 4.1, 12.9], [13, 8, 13.5, 24.7], [22, 10, 22, 27.4],
    [36, 8, 36.1, 27.4], [48, 10, 48.1, 32], [54, 8, 53.9, 28.5], [62, 12, 61.7, 34.5], [67, 14, 66.9, 37.8], [83, 14, 82.9, 43.5], [93, 16, 93, 43.5]] },
  oceanview: { file: "storm-oceanview.webp", keep: [0, 92], fx: 40, sites: [[40, 2, 40, 12], [60, 4, 60, 21], [53, 6, 52.8, 24.7], [67, 18, 66.6, 46.5],
    [90, 20, 89.8, 44.5], [85, 22, 85.3, 47], [71, 24, 71.3, 47.7]] },
  // (Future Trunks over the ruined city: its towers, the dome and the far mesas, never him)
  trunks: { file: "storm-trunks.webp", keep: [0, 80], fx: 55, sites: [[40, 6, 39.7, 43.3], [4, 8, 4.1, 47.9], [48, 8, 47.7, 47.9], [41, 10, 40.7, 56.6],
    [6, 10, 5.9, 61.7], [18, 8, 17.6, 66.8], [26, 6, 26.2, 62.6], [53, 8, 53.5, 36.5], [86, 8, 86.3, 36.4], [97, 6, 96.7, 30.4], [14, 4, 14.5, 36]] },
  // (the clock tower, the lighthouse and the hills behind)
  // (2026-12-03, the user's, 16:9 like they came: Stark Tower (Marvel's), its top, the platform, the Empire State and
  // Chrysler spires and the towers round it; four Christmas scenes (Christmas's with the North Pole): a street of
  // lit-up houses (roof peaks, chimneys, trees, the lamp post), an old town's market (the tree's star, the clock
  // tower's spires, gables, the castle on the hill), a city plaza in the rain (the star, the towers, the lamps) and a
  // station square with an ice rink (the star, the station's domes and clock, spires, chimneys, lamps))
  stark: { file: "storm-stark.webp", keep: [10, 96], fx: 55, sites: [[51, 4, 51.3, 14], [16, 3, 16.1, 11], [93, 6, 93.1, 19], [70, 8, 69.6, 35],
    [85, 8, 84.6, 34], [9, 8, 9.2, 37], [32, 7, 31.7, 34.5], [46, 8, 46.9, 37.5], [77, 9, 76.3, 43.5]] },
  xstreet: { file: "storm-xstreet.webp", keep: [5, 92], fx: 45, sites: [[7, 5, 6.7, 20.5], [20, 5, 20.2, 20.5], [37, 4, 36.5, 17.5], [53, 6, 53.3, 29.5],
    [64, 6, 63.8, 31.5], [73, 7, 73.2, 32.5], [85, 8, 84.6, 37.5], [96, 7, 95.7, 35.5], [78, 5, 79, 27.5]] },
  xmarket: { file: "storm-xmarket.webp", keep: [8, 92], fx: 53, sites: [[53, 0, 52.8, 6.5], [75, 0, 75.4, 6.5], [84, 0, 83.3, 6], [18, 1, 17.9, 8],
    [33, 4, 32.5, 18.5], [25, 5, 24.6, 21.5], [98, 6, 98.7, 25], [64, 7, 63.8, 30.5], [10, 0, 10.8, 6], [88, 8, 87.5, 27.4]] },
  xcity: { file: "storm-xcity.webp", keep: [8, 92], fx: 64, sites: [[64, 0, 64, 6], [48, 1, 47.9, 11.8], [55, 8, 55, 30], [78, 6, 78.3, 20.5],
    [36, 8, 35.8, 34.5], [4, 0, 4.2, 9.5], [12, 10, 12.1, 43.5], [83, 15, 83.3, 59], [38, 15, 37.9, 57]] },
  xrink: { file: "storm-xrink.webp", keep: [5, 95], fx: 59, sites: [[59, 0, 59.3, 6], [35, 2, 35.4, 12.5], [17, 2, 17.1, 11], [50, 3, 49.8, 17],
    [74, 4, 74.2, 24.4], [96, 4, 95.8, 21.5], [4, 0, 4.2, 6.5], [89, 20, 89.2, 70], [26, 12, 26, 51]] },
  // (2026-12-03, the user's: Stark Mansion (Marvel's, 16:9) on its cliff, the roof's antenna, the helipad, the palms;
  // Red Alert 2's superweapons and a Tiberium field (C&C's): the Psychic Dominator's prongs and spheres, the Weather
  // Control Device's sphere and arcs, the Nuclear Missile Silo's roof and chimney, the field's dead trees and ruins;
  // Grove Street (GTA's), its palm tops, the pole and the gate; Whoville and Mount Crumpit (Christmas's), the
  // mountain's curl, the chimneys, the trees, the Whos' tree star)
  mansion: { file: "storm-mansion.webp", keep: [5, 88], fx: 55, sites: [[35, 3, 34.8, 12.8], [76, 8, 76, 30.5], [12, 1, 11.5, 8.9], [18, 2, 18.5, 11],
    [44, 4, 44, 18.6], [53, 5, 52.8, 22.2], [57, 5, 57.2, 24.9], [84, 8, 83.5, 32.9], [96, 10, 96, 42.6], [26, 3, 26, 16]] },
  tiberium: { file: "storm-tiberium.webp", keep: [5, 95], fx: 50, sites: [[93, 4, 93, 17.3], [6, 3, 6, 14.7], [18, 6, 18, 29.3], [36, 8, 36, 38.7],
    [49, 10, 49, 46], [58, 10, 58, 49.3], [64, 12, 64, 52], [86, 10, 86.5, 46], [71, 12, 71, 52.7], [90, 15, 90, 58.7]] },
  dominator: { file: "storm-dominator.webp", keep: [10, 90], fx: 50, sites: [[46, 2, 46.5, 10], [54, 2, 53, 9.3], [57, 3, 56.5, 14], [36, 8, 37, 42.7],
    [58, 8, 57.5, 42], [68, 10, 67, 48.7], [4, 15, 3.5, 66.7], [95, 15, 95, 66], [20, 20, 21, 76.7]] },
  weather: { file: "storm-weather.webp", keep: [5, 95], fx: 50, sites: [[50, 2, 49.5, 12.3], [27, 8, 27, 41.3], [69, 8, 69, 44.7], [39, 10, 39.5, 50],
    [2, 12, 2, 58.7], [90, 18, 89.7, 73.3], [61, 6, 60, 33], [37, 6, 38, 33]] },
  nuke: { file: "storm-nuke.webp", keep: [5, 95], fx: 50, sites: [[48, 1, 48, 8], [54, 2, 53.2, 12], [70, 5, 69, 28.7], [75, 15, 73.8, 62], [6, 15, 6, 60.7],
    [90, 15, 90, 64], [21, 20, 21.3, 75.3], [36, 4, 36.5, 22.7], [64, 4, 64, 23.3], [25, 15, 25, 64]] },
  grove: { file: "storm-grove.webp", keep: [5, 95], fx: 50, sites: [[11, 2, 11, 12], [36, 2, 36, 11.3], [45, 2, 44.5, 14], [60, 2, 59.8, 11.3], [81, 2, 81, 11.3],
    [94, 4, 93.5, 20], [8, 8, 8.5, 37.3], [65, 6, 65, 30], [19, 5, 19, 25.3], [85, 15, 85, 62.7]] },
  whoville: { file: "storm-whoville.webp", keep: [5, 95], fx: 55, sites: [[72, 0, 72, 6.7], [56, 2, 56, 10.7], [97, 3, 97, 18.7], [93, 4, 93.5, 23.3],
    [11, 8, 11.5, 38.7], [34, 10, 34.5, 46], [55, 8, 55, 41.3], [72, 8, 71.5, 39.3], [88, 6, 88.5, 32.7], [4, 8, 4, 40]] },
  crumpit: { file: "storm-crumpit.webp", keep: [5, 92], fx: 40, sites: [[13, 2, 13, 12], [24, 6, 24, 32], [41, 10, 41, 44.7], [35, 10, 35, 48.7],
    [97, 10, 97.5, 49.3], [78, 18, 77.8, 72], [60, 15, 60, 62.7], [88, 15, 88, 67], [6, 18, 6.5, 68.7], [36, 20, 36, 74]] },
  // (2026-12-03, the user's, Command & Conquer's: Tiberian Sun's twin Juggernauts (the gun tips, the turrets) and a
  // Mammoth Mk. II (the cab, the searchlight, the pods); Red Alert 2's Apocalypse Tanks (the barrels, the spires), the
  // intro's paratrooper invasion (the chutes, the planes, the ship's mast) and Kirovs over the Statue of Liberty (the
  // torch, the crown's spikes, the airships); the Hand of Nod (the fist's globe, the red spikes, the peaks))
  juggernaut: { file: "storm-juggernaut.webp", keep: [5, 88], fx: 45, sites: [[70, 1, 70.4, 5], [75, 4, 75.4, 10.5], [81, 6, 80.3, 14.5], [92, 20, 92, 37.8], [97, 25, 97.2, 42.8], [28, 5, 27.5, 21], [36, 5, 35.8, 20.5], [12, 8, 12.5, 25.5], [69, 25, 69, 47], [4, 30, 3.3, 57.5]] },
  apocalypse: { file: "storm-apocalypse.webp", keep: [5, 88], fx: 55, sites: [[57, 4, 57.5, 19], [72, 6, 72.5, 22], [81.5, 0, 81.5, 4], [7.5, 15, 7.5, 36], [62, 8, 62, 22.5], [36.7, 15, 36.7, 32.5], [14, 30, 14, 52], [96.7, 40, 96.7, 59.5], [27.5, 25, 27.5, 44.5], [91.7, 12, 91.7, 30.5]] },
  nod: { file: "storm-nod.webp", keep: [8, 92], fx: 45, sites: [[42.5, 2, 42.5, 12], [36.4, 20, 36.4, 38], [56, 22, 56, 41.5], [32.5, 22, 32.5, 41], [71.3, 10, 71.3, 29], [98.3, 12, 98.3, 31], [19, 15, 19, 35], [83.3, 50, 83.3, 77], [29, 25, 29, 45.5]] },
  mammoth: { file: "storm-mammoth.webp", keep: [12, 92], fx: 50, sites: [[39, 2, 39, 14.4], [30, 4, 30, 17.8], [65, 25, 65, 45.5], [79, 22, 79, 41.7], [51.7, 10, 51.7, 25.5], [58.3, 15, 58.3, 33], [70, 45, 70, 68], [36.7, 40, 36.7, 61.7], [87.5, 5, 87.5, 22], [19, 8, 19, 26.7]] },
  invasion: { file: "storm-invasion.webp", keep: [5, 95], fx: 45, sites: [[38.3, 0, 38.3, 9], [27.5, 2, 27.5, 13], [63.3, 12, 63.3, 29], [79, 10, 79, 26], [91.7, 18, 91.7, 36.7], [5.4, 0, 5.4, 11], [18.3, 8, 18.3, 25], [6.3, 40, 6.3, 61], [73.8, 25, 73.8, 43.5], [66.7, 2, 66.7, 16.7], [78.3, 45, 78.3, 67]] },
  kirov: { file: "storm-kirov.webp", keep: [3, 95], fx: 50, sites: [[14.2, 0, 14.2, 4.4], [18, 4, 18, 19.4], [27, 4, 27, 20], [33, 12, 33, 31], [60, 0, 60, 10.5], [88.3, 0, 88.3, 9.4], [39, 2, 39, 15.5], [70.8, 28, 70.8, 46.7], [95.8, 8, 95.8, 25.5], [24, 18, 24, 35.5], [20, 0, 20, 10.5]] },
  // (2026-12-03, the user's: Marina Bay, Singapore, at night (Marina Bay Sands' roof, the towers, the clock tower);
  // Fourth Wing's dragons on their crags (the Fourth Wing theme's): the wing tips, the horns, the peaks)
  singapore: { file: "storm-singapore.webp", keep: [25, 92], fx: 55, sites: [[12.5, 20, 12.5, 39.4], [29.6, 22, 29.6, 40.6], [95, 8, 95, 27.8], [84, 12, 84, 30.9], [81, 15, 81, 34.4], [73.3, 15, 73.3, 36.7], [87, 20, 87, 38.3], [61, 20, 61, 40.5], [56, 20, 56, 41.3], [89, 38, 89, 60]] },
  fourthwing: { file: "storm-fourthwing.webp", keep: [5, 95], fx: 50, sites: [[30, 2, 30, 13.3], [36.7, 4, 36.7, 15.6], [78, 6, 77.5, 19.4], [70.8, 6, 70.8, 21], [10.8, 0, 10.8, 6], [45, 5, 45, 18.3], [95.8, 3, 95.8, 15.6], [11.7, 8, 11.7, 24.4], [94.2, 35, 94.2, 57.8], [50.8, 22, 50.8, 40], [66.7, 18, 66.7, 35]] },
  // (2026-12-03, the user's: Kowloon Walled City's street (its rooftops, the hanging signs), Bangkok from above (the
  // towers' tops, the helipad), New York (the Statue of Liberty's torch, the Empire State's mast, the skyline), the
  // Eiffel Tower (its tip, its platforms, the lamps, the carousel); Freddy vs Jason (the Freddy vs Jason theme's, and
  // Halloween's too, the user's): the claw's blades, the mask; Freddy's head, Jason's mask, the hand)
  kowloon: { file: "storm-kowloon.webp", keep: [5, 95], fx: 60, sites: [[86, 2, 86, 16], [90, 4, 90.5, 26], [93, 5, 93, 30], [97, 8, 97, 36], [82, 1, 82, 10], [80, 0, 79.5, 6], [95, 10, 95.5, 40], [74, 0, 74.3, 35], [62, 0, 57, 19.5]] },
  bangkok: { file: "storm-bangkok.webp", keep: [5, 95], fx: 55, sites: [[34, 3, 34, 22.8], [26.5, 5, 26.5, 25.6], [72.5, 4, 72.5, 28.3], [95, 2, 95, 25.6], [64, 5, 64.2, 25.3], [8, 4, 8.2, 26.4], [85, 8, 85, 33.3], [75.4, 10, 75.4, 79], [31, 8, 30.8, 47.8]] },
  nyc: { file: "storm-nyc.webp", keep: [10, 95], fx: 40, sites: [[36, 3, 36.4, 19.1], [57, 4, 57.1, 21.7], [87.5, 5, 87.5, 23.3], [93, 6, 93.3, 26.9], [14, 6, 14.2, 36.7], [77.5, 8, 77.5, 32.2], [66, 8, 66.3, 33.7], [45, 8, 45, 35.3], [24, 8, 23.75, 35.8], [9, 20, 9.3, 56.1]] },
  paris: { file: "storm-paris.webp", keep: [20, 80], fx: 50, sites: [[50, 0, 50, 4.5], [2.9, 40, 2.9, 75.3], [12, 40, 12.1, 76.4], [97, 40, 96.8, 75.3], [87.5, 35, 87.5, 73.3], [40, 15, 45.8, 47.2], [60, 15, 54.2, 47.2], [36, 25, 42, 60], [64, 25, 57.9, 60], [21, 35, 20.8, 71]] },
  fvj1: { file: "storm-fvj1.webp", keep: [15, 80], fx: 55, sites: [[70, 0, 70.4, 6.7], [41, 0, 41.4, 6.9], [24, 2, 24.2, 18.9], [16, 6, 17.5, 33.9], [62, 4, 61.7, 22.2], [55, 3, 55, 19.5], [80, 10, 75.4, 36.7], [5, 15, 5, 39], [93, 20, 92.5, 47.2]] },
  fvj2: { file: "storm-fvj2.webp", keep: [5, 95], fx: 50, sites: [[16, 5, 16.7, 33.3], [4, 12, 4.2, 40], [28, 10, 27.5, 35], [40, 20, 39.5, 54], [60, 0, 58.5, 6], [97, 2, 95.8, 11], [98, 22, 94.5, 40], [52, 6, 53.75, 24.4], [48, 15, 55, 36], [52, 40, 57, 64]] },
  // (2026-12-03, the user's: two more Freddy vs Jason (the fence posts, the hat, the mask, the machete; the claw and the
  // blade crossing); Blade Runner's city (the spires, the spinner's lights, the antennas), its pyramid's roof lights, the
  // orange desert city (the towers, the bridge lamps, the car); Code Geass's Damocles (its tip, rings, horns, crystals)
  // and the Guren and the Lancelot (the wings' tips, the lance, the claws))
  fvj3: { file: "storm-fvj3.webp", keep: [5, 95], fx: 50, sites: [[28, 3, 28.3, 24.7], [16, 8, 16.7, 29], [69, 0, 69.2, 6], [92, 8, 92.1, 30], [52, 5, 52.25, 26.7], [9, 8, 9.2, 29], [44, 20, 42.9, 42], [84, 8, 83.3, 27], [65, 0, 65.8, 11]] },
  fvj4: { file: "storm-fvj4.webp", keep: [5, 95], fx: 50, sites: [[21, 0, 20.8, 5], [40, 10, 38.3, 36], [92, 0, 92.5, 7.8], [72, 2, 74.2, 15.6], [50, 15, 48.75, 47.8], [42, 20, 36, 53.9], [46, 22, 45.7, 53], [62, 25, 62.1, 60], [66, 25, 68.3, 48.9], [3, 8, 3.3, 35.6]] },
  br1: { file: "storm-br1.webp", keep: [5, 95], fx: 50, sites: [[19, 2, 18.75, 15], [13, 5, 13.3, 23.9], [3, 8, 2.9, 27.8], [26, 8, 25.8, 33.3], [16, 10, 16.1, 28.3], [55, 10, 54.6, 38.3], [58, 12, 57.5, 38.5], [55, 40, 55.4, 72.8], [44, 40, 43.75, 76.1], [69, 0, 69, 10]] },
  br2: { file: "storm-br2.webp", keep: [5, 95], fx: 45, sites: [[40, 5, 39.6, 35], [49, 8, 48.75, 36.1], [29, 10, 29.2, 38.7], [12, 10, 11.7, 45], [6, 12, 5.8, 46.4], [17, 12, 17.1, 45.6], [83, 8, 83.3, 43.7], [78, 12, 78.5, 45.6], [60, 10, 60, 38.3], [72, 20, 72.5, 52.2]] },
  br3: { file: "storm-br3.webp", keep: [5, 95], fx: 50, sites: [[42, 0, 41.7, 8.3], [32, 2, 32.3, 13.3], [54, 3, 53.75, 16.1], [84, 0, 84.2, 10.6], [95, 4, 95, 18], [97, 10, 97.3, 33], [80, 12, 80.4, 34.4], [50, 15, 49.6, 38.3], [25, 18, 25.4, 48.6], [65, 4, 65, 19.4]] },
  damocles: { file: "storm-damocles.webp", keep: [20, 80], fx: 50, sites: [[50, 0, 50, 5], [33, 2, 32.9, 10.6], [67, 2, 67.1, 10.6], [28, 10, 28.3, 32.2], [71, 10, 71.25, 32.2], [22, 15, 22.5, 37.2], [76, 15, 75.8, 37.2], [40, 15, 39.8, 34.4], [60, 15, 60.2, 34.4], [35, 30, 34.8, 49.4], [65, 30, 65, 49.4]] },
  guren: { file: "storm-guren.webp", keep: [5, 90], fx: 50, sites: [[7, 3, 7.1, 18.3], [15, 3, 15.4, 18.9], [31, 0, 31.7, 7.2], [78, 0, 77.5, 10], [72, 15, 71.25, 33.3], [80, 30, 76.25, 57.2], [43, 15, 43.3, 35], [5, 55, 5.8, 86.7], [46, 62, 41.7, 77.8], [58, 8, 55, 26]] },
  // (2026-12-04, the user's: Code Geass's Gawain (the horns, the Slash Harkens' green tips, the hands) and Zero standing
  // on it (his helmet, his collar, the horns), with Damocles and Guren vs Lancelot the Code Geass theme's; Gundam's deck
  // under the open sky (the user's new versions, 2026-12-04, the hangar's roof gone), Char and his Zaku (the helmet's crest,
  // the Zaku's spikes, the shield, the lamps) and Amuro and the RX-78-2 (the V-fin, the beam sabers' hilts, the lamps), the
  // Gundam theme's, each with a Christmas version)
  gawain: { file: "storm-gawain.webp", keep: [5, 95], fx: 50, sites: [[41, 0, 41.25, 8.3], [51, 2, 50.8, 13.9], [55, 4, 54.2, 16.1], [60, 6, 59.2, 20], [78, 0, 77.9, 11.7], [2, 30, 1.25, 51.7], [2, 0, 1.5, 6.7], [70, 60, 67.1, 91.7], [90, 35, 89.2, 58.3], [82, 35, 78.75, 58.9]] },
  zero: { file: "storm-zero.webp", keep: [5, 95], fx: 50, sites: [[55, 0, 55, 5], [48, 0, 49.2, 9.4], [62, 0, 61.25, 10], [18, 5, 17.9, 22.2], [32, 4, 31.7, 20], [3, 0, 2.5, 10.6], [87, 0, 87.5, 8.9], [36, 8, 33.3, 25], [1, 15, 2.1, 27.8]] },
  char: { file: "storm-char.webp", keep: [10, 95], fx: 55, sites: [[32, 0, 32.1, 5], [38, 0, 37.9, 4.7], [72, 0, 72, 6.5], [96, 0, 95.8, 9.4], [50, 0, 50.4, 15.6], [66, 0, 66, 17], [22, 10, 27.5, 21.7], [3, 30, 3.3, 64.4], [10, 40, 12, 62], [99.5, 32, 95, 52.4]] },
  amuro: { file: "storm-amuro.webp", keep: [5, 95], fx: 45, sites: [[28, 0, 28, 5.2], [42, 0, 42.1, 9.1], [21, 0, 20.8, 8], [44, 2, 44.2, 14.4], [36, 0, 35.8, 6.7], [75, 8, 75.4, 21.7], [58, 30, 58.3, 60.9], [3, 10, 2.9, 39.4], [10, 15, 9.6, 42.2], [90, 25, 87.5, 58.3], [83, 10, 78.6, 35.4]] },
  // (2026-12-05, the user's: Gundam's 08th MS Team in the jungle (the backpack, the V-fin, the cannon, the shield), the
  // Gundam theme's; Akira's bike slide, Neo-Tokyo's towers on the skyline; Yu-Gi-Oh!'s duels on the rooftop arena, the
  // Yu-Gi-Oh! theme's: Slifer, Obelisk, Ra, Red-Eyes, the three Blue-Eyes over the towers' antennas, and the Dark
  // Magician's staff, the temple's pillars and braziers; each with a Christmas version, the same places)
  akira: { file: "storm-akira.webp", keep: [10, 90], fx: 50, sites: [[21, 2, 21.3, 18.3], [51, 0, 51.3, 20], [75, 2, 74.6, 17.8], [10, 4, 10, 20], [30, 5, 30.4, 21.7], [60, 4, 60.4, 21.7], [80, 5, 80.4, 22.8], [97, 4, 96.7, 21.1]] },
  ms08: { file: "storm-ms08.webp", keep: [30, 100], fx: 70, sites: [[92, 0, 92, 16.1], [84, 2, 83.75, 17.8], [75, 4, 74.6, 23.3], [42, 8, 41.7, 25], [37, 20, 35.8, 42.8], [55, 5, 55, 33.3], [97, 3, 97.5, 22]] },
  yugi: { file: "storm-yugi.webp", keep: [5, 95], fx: 50, sites: [[33, 5, 33.3, 20.7], [60, 0, 60, 5.2], [80, 0, 80, 5.9], [50, 0, 50, 8.9], [3, 25, 2.9, 48.7], [99.5, 40, 98, 61.3], [70, 0, 70, 4.5], [42, 0, 42, 11.5]] },
  obelisk: { file: "storm-obelisk.webp", keep: [5, 95], fx: 50, sites: [[4, 15, 5.6, 52.7], [99, 20, 97.6, 61], [10, 5, 15.8, 37], [52.5, 0, 52.5, 5], [73, 0, 73.3, 4.4], [80, 0, 80, 6.7], [88, 5, 87.5, 25.6], [7, 25, 7.5, 45]] },
  ra: { file: "storm-ra.webp", keep: [5, 95], fx: 50, sites: [[4, 15, 5.6, 52.7], [99.5, 40, 97.6, 61], [30, 0, 30, 6.1], [85, 0, 85, 6.7], [55, 0, 55, 4.4], [4, 5, 5, 34.4], [96, 3, 95, 25.6], [13, 3, 15, 20]] },
  redeyes: { file: "storm-redeyes.webp", keep: [5, 95], fx: 50, sites: [[4, 15, 5.6, 52.7], [99.5, 40, 97.6, 61], [27, 0, 27.5, 6.7], [80, 0, 80, 10], [91, 3, 90, 24.4], [8, 2, 10, 22.2], [50, 0, 50, 6.7]] },
  blueeyes: { file: "storm-blueeyes.webp", keep: [5, 95], fx: 50, sites: [[4, 15, 5.6, 52.7], [99.5, 45, 97.6, 61], [1, 5, 2.5, 36.7], [57.5, 0, 57.5, 4.4], [27.5, 0, 27.5, 4.4], [75, 0, 75, 8.3], [92, 3, 90, 22.2], [8, 2, 10, 18.9]] },
  magician: { file: "storm-magician.webp", keep: [10, 90], fx: 45, sites: [[74, 2, 73.3, 16.7], [5, 15, 4.6, 50.6], [95, 10, 95.4, 50.6], [10, 30, 11.7, 68.3], [88, 40, 88.3, 67.8], [65, 0, 64.2, 8.3], [13, 10, 14.2, 37.2], [34, 0, 34.2, 6.7]] },
  // (2026-12-05, the user's: Death Note's three, under Anime with no theme: L on the rooftop over the city's towers, Light
  // and Ryuk there (Ryuk's spikes, Light's hair), Ryuk reading on the tower at sunset (his spikes, the cap, the railing,
  // the platform's wings, the refinery); each with a Christmas version, the same places)
  lawliet: { file: "storm-lawliet.webp", keep: [5, 95], fx: 50, sites: [[6, 20, 5.8, 38.5], [26, 22, 26.2, 41], [92.5, 25, 92.5, 41], [80, 25, 80, 41.7], [50, 0, 50, 7], [37, 5, 37.5, 14.5], [61, 3, 60, 13.5], [15, 25, 15, 46], [85, 25, 85, 45]] },
  ryukroof: { file: "storm-ryukroof.webp", keep: [5, 95], fx: 50, sites: [[6, 20, 5.8, 38.5], [15, 25, 15, 46], [80, 25, 80, 41.7], [92.5, 25, 92.5, 41], [85, 25, 85, 45], [32, 0, 32, 6], [49, 2, 49, 14], [72, 0, 71.7, 11]] },
  ryukpixel: { file: "storm-ryukpixel.webp", keep: [5, 95], fx: 50, sites: [[50, 0, 50, 4.5], [47.5, 0, 47.5, 6], [58, 0, 58.5, 8.5], [65, 15, 64.2, 34.4], [72.5, 35, 72.1, 55.5], [77, 45, 77.1, 65.5], [37, 45, 37.1, 65.3], [82.5, 60, 82.5, 80], [6.7, 70, 6.7, 88], [42.5, 5, 42.5, 16.7]] },
  // (2026-12-05, the user's: Luna the dog, over a harbour town at night, among the standard pictures; bolts onto her
  // head's fur and nose, the bell tower, a roof, the lantern and the harbour's lamps and mast; and Luna on the lantern-lit garden path, bolts onto her head, the lanterns,
  // the hedge, the vines and the hills; each with a Christmas version, the same places, its own skyline for the hat)
  luna: { file: "storm-luna.webp", keep: [5, 95], fx: 50, sites: [[11.3, 40, 11.3, 51.3], [70, 0, 70, 5.6], [85, 0, 85, 9.4], [60.5, 3, 60.5, 15.5], [57.5, 10, 57.5, 23.3], [19, 45, 19.2, 60], [7, 40, 10.8, 73], [26.5, 45, 26.5, 70], [35, 50, 35, 70], [40.2, 50, 40.2, 72]] },
  lunagarden: { file: "storm-lunagarden.webp", keep: [5, 95], fx: 50, sites: [[22, 0, 12.5, 27.8], [50, 0, 50, 24.7], [45, 5, 45, 26.7], [55, 3, 55, 25.5], [75.4, 25, 75.4, 50.5], [86.2, 22, 86.2, 54.4], [80, 15, 80, 30.5], [90, 15, 90, 31.7], [30, 10, 30, 26.7], [20, 3, 17.5, 13.5]] },
  trio: { file: "storm-trio.webp", keep: [5, 95], fx: 50, sites: [[45, 0, 47.9, 8], [83, 5, 77.5, 21.5], [90, 2, 88.7, 13.9], [84, 15, 83.3, 23.9], [16, 0, 18.75, 8.9], [32, 5, 31.7, 18.9], [3, 3, 2.5, 16], [97, 3, 96.7, 16.5], [8, 22, 6.7, 34.5], [93, 22, 93.3, 34.5]] },
  plaza: { file: "storm-plaza.webp", keep: [5, 95], fx: 55, sites: [[55, 4, 55, 16.6], [92, 6, 92.7, 22.5], [20, 1, 20.7, 8.5], [45, 3, 45, 14],
    [69, 5, 69, 19.5], [79, 6, 79.4, 18.5], [34, 1, 34.5, 10]] },
  // (Calvary: onto the hills and Jerusalem's towers, never the crosses)
  cross: { file: "storm-cross.webp", keep: [30, 88], fx: 60, sites: [[8, 20, 11, 55.7], [17, 22, 15.9, 57], [30, 25, 33, 63.5], [36, 28, 36.5, 64],
    [73, 30, 74, 64], [88, 28, 89.8, 64.5], [92, 24, 93.2, 60.3]] }
};
// Their Christmas versions (the user's, 2026-12-01): shown instead while the Christmas theme's on (leading, or a
// holiday's with a song's theme) with its Shapes, unless Christmas Versions is off: a picture picked, or a theme's own
// (a KISS song at Christmas: the festive KISS stage). The same places as the usual one (each checked against it), unless
// its own here.
const VIZ_STORM_XMAS = {
  // (the night mountains' a hamlet under a different skyline: its own places, kept off the tree in front)
  night: { file: "storm-night-xmas.webp", sites: [[27, 24, 27.8, 40], [20, 26, 21, 43], [40, 26, 44.4, 42.2], [50, 28, 52, 45], [61, 30, 65.5, 51],
    [70, 28, 71, 47.4], [78, 20, 80, 40], [90, 24, 90, 40]] },
  bliss: { file: "storm-bliss-xmas.webp", sites: [[17.5, 20, 17.6, 51], [30, 26, 30, 62], [50, 30, 50, 66], [70, 32, 70, 69], [90, 34, 90, 69],
    [8, 30, 8, 63], [40, 28, 40, 64], [60, 30, 60, 67]] },
  hyrule: { file: "storm-hyrule-xmas.webp", sites: [[19, 8, 19, 32], [84, 6, 84.5, 26], [92, 6, 92, 26], [82.5, 30, 82.5, 55],
    [54.5, 36, 54.5, 62], [61, 38, 61, 62], [45, 30, 45, 43], [30, 22, 30, 44], [70, 24, 70, 40]] },
  yuri: { file: "storm-yuri-xmas.webp" }, allied: { file: "storm-allied-xmas.webp" }, soviet: { file: "storm-soviet-xmas.webp" },
  doom: { file: "storm-doom-xmas.webp" }, kiss: { file: "storm-kiss-xmas.webp", anim: { file: "storm-kiss-xmas-fx.webp", w: 675, h: 274, n: 54, cols: 9, fps: 12.5,
    parts: [[638, 275, 121, 179, 0, 0], [142, 0, 413, 176, 121, 0], [582, 2, 141, 123, 534, 0], [421, 273, 41, 95, 0, 179], [469, 273, 40, 95, 41, 179], [761, 58, 66, 78, 81, 179], [319, 380, 75, 73, 147, 179], [442, 384, 41, 73, 222, 179], [539, 384, 41, 73, 263, 179], [628, 384, 41, 73, 304, 179], [264, 380, 39, 72, 345, 179], [445, 642, 16, 6, 384, 179]] } }, lp: { file: "storm-lp-xmas.webp" },
  capsule: { file: "storm-capsule-xmas.webp", keep: [5, 85], fx: 46 }, cell: { file: "storm-cell-xmas.webp" }, deftones: { file: "storm-deftones-xmas.webp" },
  mario: { file: "storm-mario-xmas.webp" }, uluru: { file: "storm-uluru-xmas.webp", keep: [0, 90], fx: 60 }, halloween: { file: "storm-halloween-xmas.webp" },
  aoe: { file: "storm-aoe-xmas.webp" }, hogwarts: { file: "storm-hogwarts-xmas.webp" }, ganon: { file: "storm-ganon-xmas.webp" }, grave: { file: "storm-grave-xmas.webp" },
  plaza: { file: "storm-plaza-xmas.webp" }, stark: { file: "storm-stark-xmas.webp" }, mansion: { file: "storm-mansion-xmas.webp" }, singapore: { file: "storm-singapore-xmas.webp" }, fourthwing: { file: "storm-fourthwing-xmas.webp" },
  kowloon: { file: "storm-kowloon-xmas.webp" }, bangkok: { file: "storm-bangkok-xmas.webp" }, nyc: { file: "storm-nyc-xmas.webp" }, paris: { file: "storm-paris-xmas.webp" }, fvj1: { file: "storm-fvj1-xmas.webp" }, fvj2: { file: "storm-fvj2-xmas.webp" },
  fvj3: { file: "storm-fvj3-xmas.webp" }, fvj4: { file: "storm-fvj4-xmas.webp" }, br1: { file: "storm-br1-xmas.webp" }, br2: { file: "storm-br2-xmas.webp" }, br3: { file: "storm-br3-xmas.webp" }, damocles: { file: "storm-damocles-xmas.webp" }, guren: { file: "storm-guren-xmas.webp" }, gawain: { file: "storm-gawain-xmas.webp" }, zero: { file: "storm-zero-xmas.webp" }, char: { file: "storm-char-xmas.webp" }, akira: { file: "storm-akira-xmas.webp" }, ms08: { file: "storm-ms08-xmas.webp" }, yugi: { file: "storm-yugi-xmas.webp" }, obelisk: { file: "storm-obelisk-xmas.webp" }, ra: { file: "storm-ra-xmas.webp" }, redeyes: { file: "storm-redeyes-xmas.webp" }, blueeyes: { file: "storm-blueeyes-xmas.webp" }, magician: { file: "storm-magician-xmas.webp" }, trio: { file: "storm-trio-xmas.webp" }, luna: { file: "storm-luna-xmas.webp" }, lunagarden: { file: "storm-lunagarden-xmas.webp" }, lawliet: { file: "storm-lawliet-xmas.webp" }, ryukroof: { file: "storm-ryukroof-xmas.webp" }, ryukpixel: { file: "storm-ryukpixel-xmas.webp" }, amuro: { file: "storm-amuro-xmas.webp" },
  juggernaut: { file: "storm-juggernaut-xmas.webp" }, apocalypse: { file: "storm-apocalypse-xmas.webp" }, nod: { file: "storm-nod-xmas.webp" }, mammoth: { file: "storm-mammoth-xmas.webp" }, invasion: { file: "storm-invasion-xmas.webp" }, kirov: { file: "storm-kirov-xmas.webp" }, tiberium: { file: "storm-tiberium-xmas.webp" },
  dominator: { file: "storm-dominator-xmas.webp" }, weather: { file: "storm-weather-xmas.webp" }, nuke: { file: "storm-nuke-xmas.webp" }, grove: { file: "storm-grove-xmas.webp" },
  terminav: { file: "storm-terminav-xmas.webp", sites: [[27, 28, 21, 38], [34, 30, 31, 43], [42, 28, 42.5, 46], [50, 25, 57, 37], [66, 25, 66, 45.6],
    [72, 20, 73, 44.9], [80, 24, 84, 40], [88, 18, 92, 34], [96, 22, 97, 40]] }, delfino: { file: "storm-delfino-xmas.webp" }, brisbane: { file: "storm-brisbane-xmas.webp" }, perth: { file: "storm-perth-xmas.webp" }, adelaide: { file: "storm-adelaide-xmas.webp" }, sydney: { file: "storm-sydney-xmas.webp" }, melbourne: { file: "storm-melbourne-xmas.webp" }, ute: { file: "storm-ute-xmas.webp" }, goldcoast: { file: "storm-goldcoast-xmas.webp", anim: { file: "storm-goldcoast-xmas-sea.webp", x: 336, y: 320, w: 624, h: 400, n: 24, cols: 6, fps: 12.5 } }, trunks: { file: "storm-trunks-xmas.webp" }, oceanview: { file: "storm-oceanview-xmas.webp" }, hylia: { file: "storm-hylia-xmas.webp" }, valhalla: { file: "storm-valhalla-xmas.webp" }, gulch: { file: "storm-gulch-xmas.webp" }, cross: { file: "storm-cross-xmas.webp" }, ruins: { file: "storm-ruins-xmas.webp" }, sonic: { file: "storm-sonic-xmas.webp" },
  sims: { file: "storm-sims-xmas.webp", keep: [5, 80], fx: 42 }, rangers: { file: "storm-rangers-xmas.webp" }, namek: { file: "storm-namek-xmas.webp" },
  halo: { file: "storm-halo-xmas.webp" }, kai: { file: "storm-kai-xmas.webp" }, vegeta: { file: "storm-vegeta-xmas.webp", keep: [50, 95], fx: 65 },
  tdg: { file: "storm-tdg-xmas.webp" },
  // (Termina's: the usual places but the first, its tree in front of that one there)
  termina: { file: "storm-termina-xmas.webp", sites: [[27, 28, 21, 38], [34, 30, 31, 43], [42, 28, 42.5, 46], [50, 25, 57, 37], [66, 25, 66, 45.6],
    [72, 20, 73, 44.9], [80, 24, 84, 40], [88, 18, 92, 34], [96, 22, 97, 40]] } };
// Thunderstorm's sky for a theme's flyers (2026-12-04, the user's: Top Gun's jets and the like across the sky, as on
// Vaporwave, not over the whole picture): for each picture [top, bottom, skyline, tips], in percent of its height
// down: top..bottom, the span they cross in; skyline, the top of what stands in front of the sky at every 5% across
// (0 to 100: 21 of them); tips, [across, down] more of it between those (a thin spire's tip). They go behind
// everything below the skyline, as behind Vaporwave's buildings, so they cross where the sky is. Each traced against
// its picture and its Christmas version ("<key>-xmas": that version's own, where a hat or the like stands higher).
const VIZ_STORM_SKY = {
  night: [8, 30, [30,30,44,44,42,42,42,42,41,41,43,42,41,40,36,36,40,38,38,40,40]],
  hyrule: [12, 24, [0,10,38,42,42,42,44,44,44,44,44,42,40,36,34,30,26,25,28,34,34], [[18,38]]],
  bliss: [10, 45, [61,61,60,60,60,61,61,62,63,64,65,66,67,68,68,68,68,68,68,68,68]],
  ruins: [8, 30, [43,42,42,43,50,48,44,38,45,47,48,48,48,48,47,44,40,39,40,41,42], [[33,35]]],
  termina: [12, 30, [0,10,20,24,26,32,44,50,50,48,46,41,44,50,50,47,42,39,37,40,40]],
  terminav: [12, 30, [0,10,20,24,26,32,44,50,50,48,46,41,44,50,50,47,42,39,37,40,40]],
  yuri: [4, 12, [16,18,18,20,22,20,18,20,22,22,22,20,10,20,20,16,12,16,18,16,14], [[58,8],[78,10]]],
  allied: [4, 15, [22,22,24,24,22,21,24,26,26,26,24,20,22,26,25,24,22,20,18,16,14]],
  soviet: [4, 15, [12,14,18,14,5,14,22,24,22,22,24,22,24,22,20,20,20,20,20,22,22]],
  tiberium: [6, 26, [14,18,30,30,32,34,34,40,36,46,50,50,50,50,50,50,48,20,0,0,0]],
  dominator: [8, 40, [80,80,80,80,76,70,60,30,16,8,12,9,28,55,66,72,76,78,78,78,78]],
  weather: [8, 40, [80,80,62,50,46,48,55,55,20,13,12,14,22,52,47,47,50,70,76,78,80]],
  nuke: [8, 50, [62,60,62,66,70,72,60,20,8,6,8,20,25,25,50,62,62,62,62,64,64]],
  juggernaut: [5, 28, [66,35,28,25,24,22,20,20,22,20,15,12,10,7,6,40,38,36,34,32,60]],
  apocalypse: [6, 26, [46,36,48,50,48,45,42,32,26,18,24,22,22,28,30,30,6,22,30,34,34]],
  nod: [6, 24, [0,6,10,12,16,36,36,28,12,14,34,32,30,30,28,28,30,28,30,32,30]],
  mammoth: [6, 40, [100,100,100,100,100,22,16,18,24,30,38,42,44,44,46,40,42,48,80,100,100]],
  invasion: [6, 70, [62,66,68,72,76,82,88,100,100,100,100,100,100,100,100,100,100,100,100,100,100]],
  kirov: [8, 70, [5,0,0,20,20,22,32,55,75,90,100,100,100,100,100,100,100,100,100,100,100]],
  singapore: [6, 26, [52,52,52,38,38,38,48,50,50,50,50,42,38,36,36,32,34,36,28,30,36]],
  fourthwing: [4, 14, [24,20,8,6,12,18,18,16,18,18,20,22,20,18,20,18,16,14,16,18,20]],
  kowloon: [2, 14, [0,0,0,0,0,0,0,0,0,0,0,2,2,2,3,3,8,15,22,30,35]],
  bangkok: [5, 22, [30,30,30,30,30,26,28,24,30,30,30,30,26,24,26,26,30,28,28,28,30]],
  nyc: [6, 18, [40,40,40,40,40,40,40,30,34,40,38,38,36,38,36,36,30,28,28,30,34], [[34,22],[57.5,21]]],
  paris: [8, 55, [66,66,66,67,67,67,67,67,62,42,4,42,62,67,67,67,67,67,67,67,66], [[47.5,22],[52.5,22]]],
  fvj1: [5, 40, [40,45,50,32,30,28,20,12,8,20,18,16,14,14,12,0,30,50,50,48,48]],
  fvj2: [4, 28, [40,36,34,34,35,38,42,50,60,65,62,0,0,0,0,0,0,0,0,10,20]],
  fvj3: [8, 22, [30,28,28,26,24,24,24,28,30,30,30,30,28,20,4,4,4,16,24,28,30]],
  fvj4: [6, 40, [20,8,6,5,8,14,24,28,60,52,52,60,50,40,16,10,8,8,6,8,10]],
  br1: [8, 34, [36,34,34,34,32,30,32,36,42,40,40,40,40,40,40,0,0,0,0,0,0]],
  br2: [8, 30, [48,47,47,47,44,38,37,37,37,37,37,37,38,42,52,52,48,48,55,72,80]],
  br3: [4, 14, [30,26,22,24,28,24,16,20,24,20,18,24,28,22,26,14,26,24,26,28,30]],
  damocles: [6, 30, [100,100,100,100,100,40,15,6,4,2,2,2,4,6,15,40,100,100,100,100,100]],
  guren: [6, 40, [100,100,22,20,20,22,20,8,2,0,0,0,0,0,6,18,40,60,100,100,100]],
  gawain: [4, 40, [10,8,10,12,12,10,5,5,5,5,10,8,18,20,16,12,50,56,70,100,100]],
  zero: [4, 20, [0,0,5,25,30,22,18,20,22,20,3,3,5,20,30,40,30,5,0,0,0]],
  char: [4, 30, [58,60,62,38,32,22,14,8,15,27,16,15,15,17,14,16,19,17,15,11,20], [[32,5],[38,4.7],[72,6.5],[96,9.4]]],
  amuro: [5, 40, [43,43,44,17,17,21,7,6,10,14,25,65,64,63,35,22,26,58,57,55,54], [[11.5,33],[13,17],[21,8],[28,5.2],[42,9.1],[44.2,14.4],[52.5,26],[54.3,40],[54.3,62]]],
  akira: [3, 20, [23,24,20,24,18,26,22,24,22,25,20,23,22,24,23,18,23,25,23,22,22], [[75.4,16.7]]],
  ms08: [3, 22, [0,0,0,0,0,0,0,0,14,28,32,32,31,29,24,23,20,27,16,17,22], [[83.75,17.8]]],
  yugi: [2, 14, [3,2,1,0,0,0,5,22,21,17,12,9,6,4,6,8,6,1,0,0,0]],
  obelisk: [2, 30, [62,62,48,37,24,17,9,3,3,3,2,2,3,4,4,1,7,14,22,30,60], [[5.6,52.7],[97.6,61]]],
  ra: [2, 30, [62,36,28,20,14,10,6,3,8,4,3,3,4,6,7,4,2,7,14,26,60], [[5.6,52.7],[97.6,61]]],
  redeyes: [2, 30, [62,33,22,17,12,9,6,2,6,2,7,2,3,2,4,7,10,17,24,37,62], [[5.6,52.7],[97.6,61]]],
  blueeyes: [2, 30, [62,29,19,13,9,7,4,2,10,7,4,2,5,2,4,8,12,17,22,29,40], [[5.6,52.7],[97.6,61]]],
  magician: [2, 40, [50,50,60,37,32,4,3,11,13,16,15,13,8,17,16,36,42,55,59,50,50], [[14.2,37.2],[24.2,2.2],[64.2,8.3],[73.3,16.7]]],
  lawliet: [3, 30, [42,38,44,46,43,41,44,20,10.5,7.8,7,9,13,18,45,43,42,45,45,45,45], [[34,44],[34.6,22],[66.3,37],[67,42]]],
  ryukroof: [3, 30, [42,38,45,46,43,15,6,3,4,7,6,4,4,7,11,15,42,45,45,45,45], [[24.5,42],[25,16],[36.7,1],[43,1.1],[53.3,1.7],[58.3,2.8],[63.3,2],[77.5,27],[78.5,40]]],
  ryukpixel: [3, 70, [96,88,96,94,91,97,97,96,65.5,17,6,9,11,55,55,66,82,80,94,94,96], [[37,65.5],[41,65],[41.2,17],[47,16],[48,6],[52,3.5],[57,8],[61,11],[62.5,30],[64.5,34.4],[64.8,55],[72,55],[72.3,65.5],[77,65.5],[77.3,82],[84.5,80],[85.5,87]]],
  luna: [3, 45, [49,49,49,54,55.5,56,58,59.5,61.7,63,64,31,15.6,8.3,5.5,5.5,7.8,9.4,11,13,15], [[52.6,64],[53,50],[54,33],[56.7,24],[57.5,23]]],
  lunagarden: [3, 30, [0,0,0,6,23,25.5,27,29.5,32,26.7,24.7,25.5,30,35,33,31.7,30.5,30,31.7,33,35.5], [[15,0],[16,8],[17.5,13],[19,20]]],
  "luna-xmas": [3, 45, [49,49,49,54,55.5,56,58,59.5,61.7,63,64,31,15.6,8.3,5.5,5.5,4.8,2.9,3.4,11,15], [[52.6,64],[53,50],[54,33],[56.7,24],[57.5,23]]],
  "lunagarden-xmas": [3, 30, [0,0,0,6,23,25.5,27,29.5,30,21,23,25.5,30,35,33,31.7,30.5,30,31.7,33,35.5], [[15,0],[16,8],[17.5,13],[19,20]]],
  trio: [3, 30, [15.5,16,34.5,26.7,11,19,20,33,26.7,24,5.5,0.5,2.2,12,25,14.5,14,13.3,34.4,16.7,15.5], [[7.1,16],[7.4,34.5],[18.75,8.9],[47.9,8],[88.8,14],[89.3,34.4],[92.3,34.4],[92.5,17]]],   // (Yugi and the three magicians, 2026-12-05, the user's: bolts onto the hats' tips, the hood, the staff and the pillars)
  doom: [3, 14, [24,22,22,24,30,28,26,22,22,22,20,18,18,14,12,5,6,14,12,10,12]],
  kiss: [3, 16, [24,22,22,26,28,24,22,22,22,20,20,18,16,16,16,14,12,10,8,8,10]],
  lp: [3, 10, [50,16,16,16,14,14,13,14,14,14,14,14,14,13,14,14,15,16,16,20,50]],
  xmas: [6, 24, [20,18,26,32,32,32,34,34,34,33,36,32,32,30,28,24,14,26,30,34,38]],
  xstreet: [4, 18, [0,2,4,6,8,12,22,24,26,28,26,26,30,28,30,32,34,30,16,10,10]],
  xmarket: [3, 10, [0,0,2,5,10,12,14,14,14,14,10,4,14,20,22,10,0,10,18,18,20], [[53,2]]],
  xcity: [3, 12, [0,0,0,0,0,0,0,5,12,12,14,28,22,5,22,22,5,0,0,0,0]],
  xrink: [3, 14, [0,18,18,16,18,18,16,18,20,18,20,22,4,20,28,24,22,22,22,22,22]],
  whoville: [4, 22, [40,40,38,36,32,30,26,22,20,16,12,8,6,5,6,30,32,26,20,18,20]],
  crumpit: [6, 40, [50,40,16,10,20,30,40,50,50,44,46,52,56,58,60,60,60,60,58,48,50]],
  vegeta: [6, 70, [100,100,100,100,100,100,100,100,90,80,32,24,18,15,14,14,15,16,20,24,26]],
  capsule: [6, 30, [44,44,42,42,40,40,40,35,34,38,38,38,33,35,40,42,42,42,42,42,42]],
  cell: [6, 28, [40,36,34,34,34,34,34,40,44,44,44,44,44,44,44,44,44,42,42,40,40], [[13.5,14],[28,25],[71.5,25],[86.5,14]]],
  namek: [6, 32, [36,34,44,48,48,48,48,48,48,48,48,48,46,44,42,42,40,36,36,36,36]],
  kai: [6, 36, [46,42,42,44,46,46,45,44,46,44,44,42,42,44,44,42,44,40,40,42,46]],
  trunks: [6, 30, [40,40,40,40,40,40,40,40,40,40,40,38,22,20,22,34,36,34,32,30,30]],
  deftones: [3, 12, [24,22,16,16,16,15,15,15,15,15,15,15,15,15,15,15,16,16,10,5,10]],
  tdg: [2, 7, [20,10,10,12,12,12,12,12,12,12,12,12,12,12,12,12,12,12,12,10,20]],
  halo: [8, 28, [34,30,40,55,55,55,52,54,55,54,56,55,56,54,52,46,40,40,32,35,40]],
  mario: [6, 40, [58,50,52,52,48,48,50,50,50,50,50,40,22,16,22,10,18,22,20,22,40]],
  sonic: [6, 30, [0,0,0,5,15,30,38,44,44,46,44,44,42,40,34,32,32,32,36,40,40]],
  sims: [5, 16, [20,22,22,26,24,26,26,26,24,20,22,20,20,20,24,22,24,22,22,24,24]],
  rangers: [6, 28, [55,58,56,54,52,50,50,52,38,38,38,38,32,33,38,40,38,38,52,52,52]],
  uluru: [6, 34, [0,0,0,2,2,2,4,6,6,8,42,40,38,38,40,42,44,48,48,48,48]],
  halloween: [6, 30, [0,0,5,8,8,8,10,14,24,40,46,44,22,20,16,5,2,12,10,28,40]],
  aoe: [4, 18, [26,26,28,24,24,22,22,24,26,26,26,26,26,26,20,12,14,10,12,10,12]],
  hogwarts: [6, 22, [30,28,38,34,30,30,20,2,20,30,30,30,28,12,12,20,30,20,10,2,2]],
  ganon: [5, 22, [40,40,40,38,34,30,30,26,20,14,3,14,20,20,20,26,22,30,30,36,38]],
  grave: [2, 10, [0,10,16,16,14,14,14,14,14,14,14,12,8,4,0,0,0,0,0,0,0]],
  hylia: [5, 22, [26,24,26,12,10,14,34,36,36,36,38,36,34,34,32,30,26,28,32,32,32]],
  delfino: [2, 8, [22,20,18,16,14,12,10,10,8,8,8,6,6,6,6,5,5,6,6,5,5]],
  valhalla: [5, 16, [22,20,20,22,30,34,36,36,36,34,32,28,22,20,20,18,18,18,20,20,20]],
  gulch: [2, 12, [2,2,2,4,6,10,14,16,18,18,18,18,16,16,16,16,14,12,10,12,14]],
  brisbane: [8, 26, [36,34,34,36,32,36,30,32,38,30,2,2,0,0,0,0,0,0,0,0,0], [[11.5,10]]],
  goldcoast: [6, 30, [14,14,24,26,28,20,8,28,30,34,32,34,36,38,40,42,42,42,42,42,42], [[32,3]]],
  perth: [3, 24, [38,38,24,40,29,34,34,40,32.5,35,16,14,31,21,34.5,42,30.5,22.5,32.5,33,44], [[9.3,18.5],[50.3,15],[64.4,14]]],
  adelaide: [3, 30, [27,25,31,39,41,44,38,39.5,39.5,44,36,29,30,29,41,42.5,41.5,46,41.5,49,49], [[14.8,38.5]]],
  sydney: [3, 30, [37,38.5,38,38.5,38,31,28,35,37,32.5,35.5,33,39,42,37.5,33.5,33,35.5,40,44,45], [[26.3,28.3],[77.5,29.5],[79.8,29.5]]],
  melbourne: [3, 28, [50,50,45,49,55,50,50,50,42,42,28.5,39.5,34.5,25,30,31.5,33,46,29,35,42], [[10.2,41.5],[27.6,33.5],[32.7,45],[51.2,19],[65.6,12.5]]],
  ute: [5, 32, [0,0,0,0,0,0,0,0,0,0,0,38,39,39.5,41,40,40.5,39,22,18.5,21]],
  oceanview: [4, 30, [6,5,8,6,6,8,12,14,12,12,14,20,22,42,44,46,44,46,30,28,30]],
  stark: [4, 18, [24,24,24,12,24,24,24,24,24,24,22,12,22,24,24,24,24,24,20,24,24]],
  mansion: [4, 22, [10,10,12,14,14,12,16,16,22,20,24,28,30,30,30,30,36,38,38,38,38]],
  plaza: [4, 14, [24,22,22,20,20,20,18,18,18,18,20,22,20,20,22,22,24,26,28,28,28]],
  cross: [6, 40, [58,56,56,54,58,58,60,60,48,46,25,24,19,24,25,52,44,60,58,60,60]],
  grove: [3, 10, [22,20,14,14,30,20,20,14,18,18,20,14,18,20,20,22,10,10,14,16,22]],
  "mammoth-xmas": [6, 40, [100,100,100,100,100,22,6,3,3,6,10,16,20,22,34,40,42,48,80,100,100]],
  "fvj1-xmas": [5, 40, [40,45,50,32,30,28,20,12,8,20,18,16,12,12,12,0,20,30,50,48,48]],
  "fvj2-xmas": [4, 18, [24,20,18,18,20,22,30,45,60,65,62,0,0,0,0,0,0,0,0,10,20]],
  "fvj3-xmas": [8, 22, [30,28,28,26,24,24,24,28,30,30,30,30,28,6,2,4,4,16,24,28,30]] };
// Where the picture sits on a W x H screen: filling it (cropped, never stretched), down from near the top, so a wide
// screen keeps the clouds, and across so `fx` (percent across the picture: what it's of, its castle or band; the
// middle if not given) is in the middle where it can be. With `keep` (the span across, in percent, of what it's of),
// shrunk where the screen's too narrow for that span, down to the whole picture at most, in the middle (a blurred copy
// round it, drawn by the scene): the square art box and a phone held upright show the whole scene, not a slice
// (2026-12-01, the user's). And on a screen wider than the picture, with `keep`, the whole picture top to bottom,
// the blurred copy at its sides (2026-12-04, the user's: Whole Scene and Fill Screen were the same picture on every
// wide screen, so the switch did nothing there) - unless filling would cut off under a tenth of its height (a
// screen nearly its shape: no slivers at the sides). In screen pixels.
function vizStormView(W, H, iw, ih, fx, keep) {
  let k = Math.max(W / iw, H / ih);
  if (keep) k = (H / ih) / (W / iw) < 0.9 ? H / ih : Math.max(Math.min(W / iw, H / ih), Math.min(k, W / (iw * Math.max(1, keep[1] - keep[0]) / 100)));
  const w = iw * k, h = ih * k, at = (fx == null ? (keep ? (keep[0] + keep[1]) / 2 : 50) : fx) / 100;
  return { x: w >= W ? Math.max(W - w, Math.min(0, W / 2 - at * w)) : (W - w) / 2, y: h >= H ? (H - h) * 0.15 : (H - h) / 2, w: w, h: h };
}
// Thunderstorm's sky for viztheme.js, as Vaporwave's scenery() is (fractions of the screen's height down), the
// picture at view on a W x H screen: band, the span the flyers cross in (VIZ_STORM_SKY); hz (and line), its lowest;
// front(c, w, h): what stands in front of the sky drawn solid onto c (w x h, the screen's box), everything below the
// skyline (carried on flat past the picture's sides, down to the bottom). flyOnly: only the flyers go by it, the rest
// of a theme's effects as before. null: no picture, or no sky for it.
function vizStormSky(view, W, H, key, xmas) {
  const s = xmas && VIZ_STORM_SKY[key + "-xmas"] || VIZ_STORM_SKY[key];
  if (!view || !s) return null;
  const sx = (p) => (view.x + p / 100 * view.w) / W, sy = (p) => (view.y + p / 100 * view.h) / H;
  const pts = s[2].map((y, i) => [i * 5, y]).concat(s[3] || []).sort((a, b) => a[0] - b[0]).map((p) => [sx(p[0]), sy(p[1])]);
  const top = Math.max(0.03, sy(s[0])), hz = Math.max(top + 0.02, Math.min(0.97, sy(s[1])));
  const left = Math.min(0, pts[0][0]), right = Math.max(1, pts[pts.length - 1][0]);
  return { scene: "storm", flyOnly: true, band: [top, hz], top: top, hz: hz, line: hz, front: function (c, w, h) {
    c.fillStyle = "#000"; c.beginPath(); c.moveTo(left * w, h); c.lineTo(left * w, pts[0][1] * h);
    for (let i = 0; i < pts.length; i++) c.lineTo(pts[i][0] * w, pts[i][1] * h);
    c.lineTo(right * w, pts[pts.length - 1][1] * h); c.lineTo(right * w, h); c.closePath(); c.fill();
  } };
}
// a picture that moves (the Gold Coast's sea, from the user's GIF): its moving part's frames in one sheet (cols
// across), each laid over that part of the picture in turn, fps a second; the picture alone till the sheet's
// loaded. 2 px in from each frame's edges, so the frame beside it never bleeds in. seq, if there: the frame for each
// tick in turn (a GIF holding some frames longer than others, each stored once). parts, if there: the moving pieces
// apart ([x, y, w, h] in the picture, [cx, cy] where in each frame of the sheet), only those stored (KISS's fireworks and fire)
function vizStormAnim(g, A, sheet, view, iw, ih, now) {
  const k = Math.floor(now / (1000 / A.fps)), i = A.seq ? A.seq[k % A.seq.length] : k % A.n, sx = (i % A.cols) * A.w, sy = Math.floor(i / A.cols) * A.h, kx = view.w / iw, ky = view.h / ih;
  for (const [x, y, w, h, cx, cy] of A.parts || [[A.x, A.y, A.w, A.h, 0, 0]])
    g.drawImage(sheet, sx + cx + 2, sy + cy + 2, w - 4, h - 4, view.x + (x + 2) * kx, view.y + (y + 2) * ky, (w - 4) * kx, (h - 4) * ky);
  return i;
}
// The person's own framing for a picture (Thunderstorm's Adjust Picture, 2026-12-01, the user's): kept for each picture
// (its Christmas version apart) and each kind of screen, so moving it on a phone held upright leaves the TV's alone.
// The kind: "tall" (upright), "square" (the cover, a tablet) or "wide".
function vizStormShape(W, H) { const a = W / H; return a < 0.75 ? "tall" : a > 1.6 ? "wide" : "square"; }
// [dx, dy, z] on top of the fitted view: zoomed z times about the screen's middle, then moved dx of the screen's
// width across and dy of its height down (a gap left: the blurred copy shows there). Out of range: as fitted.
function vizStormFrame(view, W, H, f) {
  if (!Array.isArray(f) || f.length < 3 || ![f[0], f[1], f[2]].every((n) => typeof n === "number" && isFinite(n))) return view;
  const z = Math.max(0.4, Math.min(3, f[2])), dx = Math.max(-0.6, Math.min(0.6, f[0])), dy = Math.max(-0.6, Math.min(0.6, f[1]));
  return { x: W / 2 - (W / 2 - view.x) * z + dx * W, y: H / 2 - (H / 2 - view.y) * z + dy * H, w: view.w * z, h: view.h * z };
}
// Which place to strike: one whose cloud and landing both show on the screen, not the one just used; -1: none show.
// (sites: the picture's; the night mountains' if not given)
function vizStormSite(view, W, H, last, rnd, sites) {
  const ok = [], at = sites || VIZ_STORM_SITES;
  for (let i = 0; i < at.length; i++) {
    const s = at[i];
    let fine = i !== last;
    for (let k = 0; k < 4; k += 2) {
      const x = view.x + s[k] / 100 * view.w, y = view.y + s[k + 1] / 100 * view.h;
      if (x < W * 0.04 || x > W * 0.96 || y < 0 || y > H) fine = false;
    }
    if (fine) ok.push(i);
  }
  return ok.length ? ok[Math.floor(rnd() * ok.length) % ok.length] : -1;
}
// How lit the flash is, `age` ms after a strike (0..1): up over 140 ms, then easing away over about a second; never a
// jump from dark to full. Times the cap and the person's Flash Brightness for how far to white it goes.
function vizStormFlash(age) {
  if (!(age >= 0) || age > 1600) return 0;
  if (age < 140) { const u = age / 140; return u * u * (3 - 2 * u); }
  return Math.exp(-(age - 140) / 320);
}

const VizScene = (() => {
  const TAU = Math.PI * 2;
  const css = (c, a) => (a == null || a >= 1 ? "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")" : "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + Math.max(0, a).toFixed(3) + ")");
  const mix = (c, d, f) => [0, 1, 2].map((i) => Math.round(c[i] + (d[i] - c[i]) * f));
  const still = () => { try { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; } };
  let shown = "", kick = 0;
  const band = (lv, a, b) => { let s = 0; for (let i = a; i < b; i++) s += lv[i]; return s / (b - a); };
  function fade(g, W, H, keep) {
    if (keep <= 0.01) { g.clearRect(0, 0, W, H); return; }
    g.save(); g.globalCompositeOperation = "destination-out";
    g.fillStyle = "rgba(0,0,0," + (1 - keep).toFixed(3) + ")"; g.fillRect(0, 0, W, H); g.restore();
  }

  // ---- Thunderstorm
  const ST = { W: 0, H: 0, puffs: [], drops: [], stars: null, sprite: null, bolts: [], strike: { last: -1e9 }, flashAt: -1e9, flashX: 0.5, flashY: 0.15, wind: 0, site: -1, lastStrike: null };
  // the pictures, each loaded the first time it's wanted (null until it's there)
  const PICS = {};
  // a tiny copy of a picture, which drawn big is a soft blur (for round one shrunk to fit)
  const BLURS = new Map();
  function blurred(pic) {
    let c = BLURS.get(pic);
    if (!c) { c = document.createElement("canvas"); c.width = 40; c.height = 30; const x = c.getContext("2d"); if (x) x.drawImage(pic, 0, 0, 40, 30); BLURS.set(pic, c); }
    return c;
  }
  function loaded(file) {
    let p = file && PICS[file];
    if (!p && file && typeof Image !== "undefined") {
      p = PICS[file] = { img: new Image(), ok: false };
      p.img.onload = () => { p.ok = true; };
      // (audit 4 Dec: one that didn't load (offline, say) is tried again in a while, as Vaporwave's: it was asked for
      // once and never again while it stayed the picture held, the drawn sky in its place for good)
      p.img.onerror = () => { setTimeout(() => { if (PICS[file] === p && !p.ok) delete PICS[file]; }, 30000); };
      p.img.src = file;
    }
    return p && p.ok ? p.img : null;
  }
  // Pictures let go (2026-12-03, the iPhone reloading itself): taking turns kept every picture it had shown, decoded,
  // for as long as the page was open (105 of them, up to ~750 MB, KISS's moving sheet 40 MB alone). Now only the one
  // showing (and its moving part) is kept once a new one's in, and none once Thunderstorm's left; one shown again
  // loads again (the drawn sky until it's there).
  function freePics(keep) {
    for (const f of Object.keys(PICS)) if (!keep.has(f)) {
      const p = PICS[f];
      p.img.onload = null; p.img.onerror = null;
      try { p.img.removeAttribute("src"); } catch (e) {}
      BLURS.delete(p.img);
      delete PICS[f];
    }
  }
  // (a picture of the person's own, stormpics.js, has a smaller copy too: the one used the lighter way, a TV's or a
  // weak device's, 26 Dec 2026)
  const picFile = (P) => (ST.lite && P.small) || P.file;
  function picFiles(key, xm) {
    const P = VIZ_STORM_PIC[key] ? (xm && VIZ_STORM_XMAS[key] || VIZ_STORM_PIC[key]) : null;
    return new Set(P ? [picFile(P), P.anim && P.anim.file].filter(Boolean) : []);
  }
  function picture(key, xm) {                           // (xm: its Christmas version, if it has one)
    const P = VIZ_STORM_PIC[key] ? (xm && VIZ_STORM_XMAS[key] || VIZ_STORM_PIC[key]) : null;
    if (P && P.anim) loaded(P.anim.file);               // (its moving part, loading alongside)
    return P ? loaded(picFile(P)) : null;
  }
  // Which picture: the one picked (or the next-shape button's), else taking turns; a change dips to dark and back, like
  // Psalms' scenes, the new one switched in at the dark once it's loaded (or after 3 s, the drawn sky till it comes).
  // While the Command & Conquer, Zelda, Doom, KISS, Linkin Park, Christmas or Dragon Ball Z theme is on (with its Shapes; 2026-12-01, the user's), its own pictures instead,
  // taking turns, under By The Theme (the usual) and Take Turns, unless Theme Pictures is off (VIZ_STORM_THEME); the next-shape
  // button goes round them. A picture picked always shows, whatever theme is on (the user's, 2026-12-01).
  const PK = VIZ_STORM_PICS.map((p) => p[0]);
  // (the person's own pictures, stormpics.js, 26 Dec 2026: added to VIZ_STORM_PICS once they're known, never taken out
  // of it, so the places here stay put; one deleted is marked gone, and hidden)
  const syncPK = () => { while (PK.length < VIZ_STORM_PICS.length) PK.push(VIZ_STORM_PICS[PK.length][0]); };
  // (one of theirs picked that isn't on this device, or not yet known, or gone: as By The Theme)
  const lost = (k) => typeof k === "string" && /^[cdf]-/.test(k) && (!VIZ_STORM_PIC[k] || VIZ_STORM_PIC[k].gone);
  // (a picture hidden now: The Cross without Christian Visualisers And Themes, vizHolyHid; one of theirs gone)
  const hid = (i) => i >= 0 && ((VIZ_STORM_PIC[PK[i]] && VIZ_STORM_PIC[PK[i]].gone) || (typeof vizHolyHid === "function" && vizHolyHid("pic", PK[i])));
  const onFrom = (i, by) => { let j = i; for (let n = 0; n < PK.length; n++) { j = (j + by + PK.length) % PK.length; if (!hid(j)) return j; } return 0; };
  const SP = { at: -1, turnT: 0, to: -1, dipAt: -1e9, override: -1, overrideFor: "", xm: false, visit: -1, visitFor: "", visitFrom: -1, bag: {} };   // (bag: Shuffle's, vizTurnNext)   // (visit: one tapped in the menu, VizVisit)   // (xm: the Christmas version showing)
  // (the pictures ticked in the visualiser menu, two or more, as places in PK (2026-12-02, the user's): taking turns with
  // just them, whatever theme's on; vizPool)
  function tickedPics(C) {
    const l = C.pic === "turns" || C.pic === "theme" || lost(C.pic) ? vizPool(C, (k) => PK.indexOf(k) >= 0 && !hid(PK.indexOf(k))) : null;
    return l ? l.map((k) => PK.indexOf(k)) : null;
  }
  const tickSt = {};                                   // (vizPoolNew's: the ticked list last seen)
  function themePics(C) {                              // (the theme's pictures, as places in PK; null: none, or a picture picked)
    if (C.themePics === false || (C.pic !== "theme" && C.pic !== "turns" && !lost(C.pic))) return null;
    try {
      const id = typeof VizTheme !== "undefined" && VizTheme.id ? VizTheme.id() : null, set = id && VIZ_STORM_THEME[id];
      return set && VizTheme.uses("shapes") ? set.map((k) => PK.indexOf(k)).filter((i) => i >= 0 && !hid(i)) : null;
    } catch (e) { return null; }
  }
  // Christmas on (leading, or a holiday's with a song's theme) with its `part` (VizTheme.uses)
  function christmasOn(part) {
    try {
      if (typeof VizTheme === "undefined" || !VizTheme.id || !VizTheme.uses(part)) return false;
      const x = VizTheme.also ? VizTheme.also() : null;
      return VizTheme.id() === "christmas" || !!(x && (x.id || x) === "christmas");
    } catch (e) { return false; }
  }
  // with its Effects, and Snow At Christmas on: a snowstorm
  function stormSnowy(C) { return C.snow !== false && christmasOn("effects"); }
  // with its Shapes, and Christmas Versions on: a picture's Christmas version, where it has one (VIZ_STORM_XMAS)
  function stormXmas(C) { return C.xmasPics !== false && christmasOn("shapes"); }
  // (taking turns with none ticked: the first picture at random, not always the first, 2026-12-11)
  function firstPic() { const ok = PK.map((_, j) => j).filter((j) => !hid(j)); return ok.length ? ok[Math.floor(Math.random() * ok.length)] : 0; }
  function stormPic(C, now, dt) {
    const mine = tickedPics(C), ts = mine || themePics(C), ring = ts && ts.length ? ts : null, xm = stormXmas(C);
    const tickedNow = vizPoolNew(tickSt, mine);       // (one just ticked: it, now)
    if (tickedNow != null && tickedNow !== SP.at) { SP.to = tickedNow; SP.dipAt = now; SP.turnT = 0; }
    // (one tapped in the menu, ticked or not, 2026-12-03: shown now, the ticks as they were; VizVisit)
    const vk = VizVisit.take("storm"), sig = vizVisitSig(C, "pic");
    if (vk !== undefined && PK.indexOf(vk) >= 0) {
      SP.visit = PK.indexOf(vk); SP.visitFor = sig; SP.visitFrom = SP.to >= 0 ? SP.to : SP.at; SP.override = -1; SP.turnT = 0;
      if (SP.visit !== SP.at) { SP.to = SP.visit; SP.dipAt = now; picture(PK[SP.visit], xm); } else SP.to = -1;
    } else if (SP.visit >= 0 && SP.visitFor !== sig) SP.visit = -1;
    let want;
    if (SP.visit >= 0) want = SP.visit;
    else if (ring) { SP.override = -1; want = ring.indexOf(SP.to) >= 0 ? SP.to : ring.indexOf(SP.at) >= 0 ? SP.at : ring[Math.floor(Math.random() * ring.length)]; }
    else if (SP.override >= 0 && SP.overrideFor === C.pic && !hid(SP.override)) want = SP.override;
    else { SP.override = -1; const i = PK.indexOf(C.pic); want = i >= 0 && !hid(i) ? i : C.pic === "theme" || i >= 0 || lost(C.pic) ? 0 : SP.at >= 0 && !hid(SP.at) ? SP.at : firstPic(); }   // (one hidden, picked: the night mountains)   // (By The Theme, none on: the night mountains)
    if (SP.at < 0) { SP.at = want; SP.xm = xm; }
    // Christmas coming or going: a picture with a Christmas version dips to dark and back to the other; one without
    // just follows
    if (SP.to < 0 && SP.xm !== xm) { if (VIZ_STORM_XMAS[PK[SP.at]]) { SP.to = SP.at; SP.dipAt = now; } else SP.xm = xm; }
    const turning = SP.visit >= 0 ? !!ring || C.pic === "turns" : ring ? ring.indexOf(SP.at) >= 0 : C.pic === "turns" && SP.override < 0;
    if (turning) {
      // (after one tapped: the one after the one it came in over, in theirs)
      // (Shuffle on, the usual: a random order, vizTurnNext)
      const next = vizShuffleOn(C) ? vizTurnNext(SP.bag, ring || PK.map((_, i) => i).filter((i) => !hid(i)), SP.visit >= 0 ? (ring ? SP.visitFrom : SP.visit) : SP.at)
        : SP.visit >= 0 ? (ring ? ring[(ring.indexOf(SP.visitFrom) + 1) % ring.length] : onFrom(SP.visit, 1)) : ring ? ring[(ring.indexOf(SP.at) + 1) % ring.length] : onFrom(SP.at, 1);
      const TURN = vizStormTurn(C);
      SP.turnT += dt; if (hid(SP.at) && SP.to < 0) SP.turnT = TURN + 1;   // (one hidden showing: on at once)
      if (SP.turnT > TURN - 10) picture(PK[next], xm);   // (the next one loading ahead)
      if (SP.turnT > TURN && SP.to < 0 && next !== SP.at) { SP.turnT = 0; SP.to = next; SP.dipAt = now; SP.visit = -1; }
    } else if (want !== SP.at && SP.to !== want) { SP.to = want; SP.dipAt = now; if (ring) SP.turnT = 0; }
    const age = now - SP.dipAt, DIP = 1600;
    if (SP.to >= 0) picture(PK[SP.to], xm);
    if (SP.to >= 0 && age >= DIP / 2 && (picture(PK[SP.to], xm) || age > 3000)) { SP.at = SP.to; SP.xm = xm; SP.to = -1; SP.dipAt = now - DIP / 2; ST.site = -1; freePics(picFiles(PK[SP.at], SP.xm)); }
    const a = now - SP.dipAt;
    return SP.to >= 0 && a >= DIP / 2 ? 1 : a < DIP ? Math.sin(Math.PI * Math.min(1, a / DIP)) : 0;
  }
  // the next-shape button: on to the next picture (or back), until the Picture setting changes (a theme's: round its own)
  function stormStep(by) {
    SP.visit = -1;                                    // (one tapped in the menu: the arrows on from it)
    syncPK();
    const C = VizCfg.c.storm, ring = tickedPics(C) || themePics(C), from = SP.to >= 0 ? SP.to : Math.max(0, SP.at);
    let to;
    if (ring && ring.length) { const i = ring.indexOf(from); to = ring[i < 0 ? 0 : (i + by + ring.length) % ring.length]; }
    else { to = onFrom(from, by); if (C.pic !== "turns") { SP.override = to; SP.overrideFor = C.pic; } }
    SP.turnT = 0; SP.to = to; SP.dipAt = performance.now();
    picture(PK[to], stormXmas(C));
  }
  function puffSprite(col) {                           // (one soft cloud puff in the palette's cloud colour, drawn once a colour)
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const rgba = (a) => "rgba(" + col[0] + "," + col[1] + "," + col[2] + "," + a + ")";
    const x = c.getContext("2d");
    for (let i = 0; i < 7; i++) {
      const px = 64 + Math.cos(i * 2.4) * 26 * (i ? 1 : 0), py = 70 + Math.sin(i * 2.4) * 12 * (i ? 1 : 0), r = i ? 30 : 44;
      const gr = x.createRadialGradient(px, py, 0, px, py, r);
      gr.addColorStop(0, rgba(0.55)); gr.addColorStop(0.6, rgba(0.3)); gr.addColorStop(1, rgba(0));
      x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
    }
    return c;
  }
  // (made once, not again for each size it's drawn at (2026-12-19): the drops and clouds are in parts of the screen, and
  // jumped to new places each time the picture was drawn finer or coarser)
  // (and all of them whether the lighter way or not: lite draws fewer, the first ones, so they don't jump then either)
  const stormMany = (lite) => (lite ? 380 : 900);
  function stormSize() {
    ST.puffs = [];
    const n = 18;
    for (let i = 0; i < n; i++) ST.puffs.push({ x: Math.random() * 1.4, y: -0.05 + Math.random() * 0.95, s: 0.3 + Math.random() * 0.5, v: 0.006 + Math.random() * 0.012, a: 0.3 + Math.random() * 0.4, d: Math.random() });
    ST.puffs.sort((a, b) => a.s - b.s);
    ST.drops = [];
    const most = stormMany(false);
    for (let i = 0; i < most; i++) ST.drops.push({ x: Math.random(), y: Math.random(), l: 0.6 + Math.random() * 0.8, v: 0.8 + Math.random() * 0.6 });
    // the stars behind the clouds, twinkling
    ST.stars = [];
    const ns = 180;
    for (let i = 0; i < ns; i++) ST.stars.push({ x: Math.random(), y: Math.random(), r: 0.5 + Math.random() * Math.random() * 1.4, ph: Math.random() * TAU, sp: 0.6 + Math.random() * 1.8 });
  }
  // a forked bolt from (x0, y0) down to (x1, y1): lines of points (the main one first), in 0..1 of the screen; the
  // branches stop short of y1
  function bolt(x0, y0, x1, y1, aspect) {
    const lines = [];
    const grow = (pts, depth) => {
      // halve each piece and push the middle sideways, a few times over
      for (let d = 0; d < 6; d++) {
        const out = [pts[0]];
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1], b = pts[i], len = Math.hypot((b[0] - a[0]) * aspect, b[1] - a[1]);
          out.push([(a[0] + b[0]) / 2 + (Math.random() - 0.5) * len * 0.5 / aspect, (a[1] + b[1]) / 2 + (Math.random() - 0.5) * len * 0.12], b);
        }
        pts = out;
      }
      lines.push({ pts, w: depth ? 0.45 / depth : 1 });
      if (depth < 2) for (let i = 6; i < pts.length - 10; i += 5) if (Math.random() < (depth ? 0.12 : 0.3)) {
        const p = pts[i], dir = Math.random() < 0.5 ? -1 : 1, l = (y1 - p[1]) * (0.3 + Math.random() * 0.4);
        grow([p, [p[0] + dir * l * (0.3 + Math.random() * 0.5) / aspect, p[1] + l]], depth + 1);
      }
    };
    grow([[x0, y0], [x1, y1]], 0);
    return lines;
  }
  function stormKeep(g, W, H, key) {
    try {
      if (!ST.back) ST.back = document.createElement("canvas");
      const b = ST.back;
      if (b.width !== W || b.height !== H) { b.width = W; b.height = H; }
      b.getContext("2d").drawImage(g.canvas, 0, 0);
      ST.backKey = key;
    } catch (e) { ST.back = null; ST.backKey = ""; }
  }
  const stormForget = () => { if (ST.back) { ST.back.width = ST.back.height = 1; ST.back = null; } ST.backKey = ST.backSeen = ""; };
  function storm(g, f) {
    const W = f.W, H = f.H, dpr = f.dpr, lv = f.lv, dt = f.dt, t = f.t, C = VizCfg.c.storm, P = C.colour, calm = still();
    ST.W = W; ST.H = H; ST.lite = !!f.lite;
    syncPK();
    if (!ST.stars) stormSize();
    const nd = stormMany(f.lite);
    const now = f.t * 1000;
    // the picture, filling the screen; until it's loaded, a night sky, nearly black, and its stars (behind the clouds,
    // twinkling slowly)
    const dark = stormPic(C, now, dt), key = PK[Math.max(0, SP.at)], xv = SP.xm && VIZ_STORM_XMAS[key];
    const sites = xv && xv.sites || VIZ_STORM_PIC[key].sites;
    const pic = picture(key, SP.xm);
    let view = pic ? vizStormView(W, H, pic.naturalWidth || pic.width, pic.naturalHeight || pic.height, xv && xv.fx != null ? xv.fx : VIZ_STORM_PIC[key].fx,
      C.fit === "fill" ? null : xv && xv.keep || VIZ_STORM_PIC[key].keep) : null;
    ST.frameKey = (xv ? key + "-xmas" : key) + "|" + vizStormShape(W, H);
    if (view && C.frame && typeof C.frame === "object") view = vizStormFrame(view, W, H, C.frame[ST.frameKey]);
    const sk = view ? [key, !!xv, W, H, view.x, view.y, view.w, view.h].join() : "";   // (the sky for a theme's flyers: viztheme.js)
    if (sk !== ST.skyKey) { ST.skyKey = sk; ST.sky = view ? vizStormSky(view, W, H, key, !!xv) : null; }
    if (view) {
      // (2026-12-19: the picture as it's shown kept at that size and laid down whole each frame. Scaling the photo finely
      // sixty times a second was most of what this cost, the more the sharper it's drawn. Made once it's been still for a
      // frame: moving it about in Adjust Picture draws it straight)
      const bk = sk + "|" + pic.src, whole = ST.backKey === bk && ST.back ? ST.back : null;
      if (whole) g.drawImage(whole, 0, 0);
      else {
      // not covering the screen (shrunk to show the whole scene, or moved): round it, a blurred, darker copy filling the
      // screen (from a tiny copy, made once)
      if (view.x > 0.5 || view.y > 0.5 || view.x + view.w < W - 0.5 || view.y + view.h < H - 0.5) {
        const sm = blurred(pic), kc = Math.max(W / sm.width, H / sm.height);
        g.imageSmoothingQuality = "low"; g.drawImage(sm, (W - sm.width * kc) / 2, (H - sm.height * kc) / 2, sm.width * kc, sm.height * kc);
        g.fillStyle = "rgba(0,0,0,0.45)"; g.fillRect(0, 0, W, H);
      }
      g.imageSmoothingQuality = "high"; g.drawImage(pic, view.x, view.y, view.w, view.h);
      if (ST.backSeen === bk) stormKeep(g, W, H, bk);
      ST.backSeen = bk;
      }
      const A = (xv || VIZ_STORM_PIC[key]).anim, sheet = A && loaded(A.file);
      ST.animFrame = sheet ? vizStormAnim(g, A, sheet, view, pic.naturalWidth || pic.width, pic.naturalHeight || pic.height, now) : -1;
    }
    else {
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, css(mix(VizPal.at(P, 0, false), [0, 0, 0], 0.75)));
    sky.addColorStop(1, css(mix(VizPal.at(P, 0.15, false), [0, 0, 0], 0.7)));
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    const starCol = mix(VizPal.at(P, 0.95, false), [255, 255, 255], 0.5);
    for (const st of ST.stars) {
      const tw = calm ? 0.75 : 0.55 + 0.45 * Math.sin(t * st.sp + st.ph), r = 1.4 * st.r * dpr * Math.max(1, W / 700);
      g.fillStyle = css(starCol, 0.4 + 0.6 * tw * (st.r / 1.9));
      g.fillRect(st.x * W - r / 2, st.y * H - r / 2, r, r);
    }
    }
    // lightning on the bass hits (never with Reduce Motion: no sudden flashes then): out of one of the picture's clouds
    // onto its mountains, or without the picture, from the clouds down past the bottom
    // (none in Christmas's snowstorm: the user's, 2026-12-01)
    if (C.lightning && !stormSnowy(C) && vizStormStrike(ST.strike, now, f.beat, 0.25 + 0.5 * (1 - C.often))) {
      ST.flashAt = calm ? -1e9 : now;
      const k = view ? vizStormSite(view, W, H, ST.site, Math.random, sites) : -1;
      let x0, y0, x1, y1;
      if (k >= 0) {
        const s = sites[k];
        x0 = (view.x + s[0] / 100 * view.w) / W; y0 = (view.y + s[1] / 100 * view.h) / H;
        x1 = (view.x + s[2] / 100 * view.w) / W; y1 = (view.y + s[3] / 100 * view.h) / H;
      } else {
        x0 = 0.12 + Math.random() * 0.76; y0 = 0.08 + Math.random() * 0.12;
        x1 = x0 + (Math.random() - 0.5) * 0.15; y1 = 0.85 + Math.random() * 0.25;
      }
      ST.site = k; ST.flashX = x0; ST.flashY = y0;
      const lines = bolt(x0, y0, x1, y1, W / H);
      if (VIZ_STORM_PIC[key].bolts !== false) ST.bolts.push({ at: now, lines: lines });   // (a picture with flashes only: none drawn)
      ST.lastStrike = { site: k, pic: key, xmas: !!xv, view: view, from: [x0 * W, y0 * H], to: [x1 * W, y1 * H], ends: lines.map((ln) => ln.pts[ln.pts.length - 1][1] * H) };
    }
    const fl = vizStormFlash(now - ST.flashAt) * VIZ_STORM_CAP * C.flash;
    const lit = VizPal.at(P, 0.9, false);
    // the clouds, all over the sky with gaps for the stars, rolling past (a little faster in the louder bits), lit round
    // the bolt when it strikes
    ST.wind += dt * (calm ? 0.4 : 1) * (0.6 + 1.2 * f.energy);
    if (view) {
      // the picture's own clouds round the bolt lit up: the picture added over itself, softly, in three rings
      if (fl > 0.002) {
        const cx = ST.flashX * W, cy = ST.flashY * H, R = Math.max(W, H) * 0.3;
        g.globalCompositeOperation = "lighter";
        for (let r = 1; r > 0.3; r -= 0.3) {
          g.save(); g.beginPath(); g.ellipse(cx, cy, R * r * 1.5, R * r * 0.7, 0, 0, TAU); g.clip();
          g.globalAlpha = Math.min(1, fl * 0.9); g.drawImage(pic, view.x, view.y, view.w, view.h);
          g.restore();
        }
        g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
      }
    } else {
    const cloud = mix(VizPal.at(P, 0.45, false), [0, 0, 0], 0.1), ck = cloud.join();
    if (!ST.sprite || ST.spriteFor !== ck) { ST.sprite = puffSprite(cloud); ST.spriteFor = ck; }
    const sp = ST.sprite;
    for (const p of ST.puffs) {
      const size = p.s * Math.max(W, H) * 0.55, x = ((p.x + ST.wind * p.v) % 1.4 - 0.2) * W, y = p.y * H;
      const near = Math.max(0, 1 - Math.hypot(x / W - ST.flashX, (y / H - 0.25) * 0.8) * 1.6);
      g.globalAlpha = p.a * (0.5 + 0.4 * p.d);
      g.drawImage(sp, x - size / 2, y - size / 2, size, size * 0.6);
      if (fl > 0.002 && near > 0) { g.globalCompositeOperation = "lighter"; g.globalAlpha = Math.min(1, fl * near * 3); g.drawImage(sp, x - size / 2, y - size / 2, size, size * 0.6); g.globalCompositeOperation = "source-over"; }
    }
    g.globalAlpha = 1;
    }
    // the bolts, fading
    for (let i = ST.bolts.length - 1; i >= 0; i--) {
      const b = ST.bolts[i], age = (now - b.at) / 1000, life = calm ? 1.2 : 0.55;
      if (age > life) { ST.bolts.splice(i, 1); continue; }
      const a = calm ? Math.sin(Math.PI * age / life) * 0.6 : Math.max(0, 1 - age / life);
      g.lineCap = "round"; g.lineJoin = "round";
      for (const ln of b.lines) {
        g.beginPath();
        for (let k = 0; k < ln.pts.length; k++) { const p = ln.pts[k]; if (k) g.lineTo(p[0] * W, p[1] * H); else g.moveTo(p[0] * W, p[1] * H); }
        g.strokeStyle = css(lit, a * 0.25); g.lineWidth = 9 * dpr * ln.w * Math.max(1, W / 700); g.stroke();
        g.strokeStyle = css(mix(lit, [255, 255, 255], 0.6), a); g.lineWidth = 2.2 * dpr * ln.w * Math.max(1, W / 700); g.stroke();
      }
    }
    // the flash over the sky: soft, round the bolt, capped (see the top)
    if (fl > 0.002) {
      const gr = g.createRadialGradient(ST.flashX * W, ST.flashY * H, 0, ST.flashX * W, ST.flashY * H + H * 0.05, Math.max(W, H) * 0.8);
      gr.addColorStop(0, css(lit, fl)); gr.addColorStop(1, css(lit, fl * 0.25));
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
    }
    // the rain: more drops, faster and longer, as it gets louder. While Christmas is on (its Effects; 2026-12-01, the
    // user's), a snowstorm instead: round flakes, slower, blown sideways in gusts, more and windier as it gets louder,
    // a white haze low down, and no lightning (Snow At Christmas off: rain as ever)
    const loud = Math.min(1, f.energy * 1.6 + band(lv, 0, 12) * 0.4);
    const many = Math.min(nd, Math.round(nd * C.rain * 0.5 * (0.15 + 0.85 * loud)));
    if (stormSnowy(C)) {
      // (each flake's depth from its l, 0.6-1.4: the near ones bigger, faster and blown harder; drawn far to near)
      const fall = (calm ? 0.4 : 1) * (0.16 + 0.14 * loud), gust = (calm ? 0.4 : 1) * (0.55 + 0.35 * Math.sin(t * 0.21) + 0.45 * loud);
      // (no flakes popping in and out, 2026-12-03, the user's, on a PC: how many follows the loudness slowly, over a couple
      // of seconds, not each frame, and the last ones in fade in and out (FADE of them, in steps) rather than appear whole)
      const want = Math.min(nd, nd * C.rain * (0.45 + 0.55 * loud));
      ST.flakes = ST.flakes == null ? want : ST.flakes + (want - ST.flakes) * Math.min(1, dt * 0.6);
      const FADE = Math.max(8, nd * 0.12), STEPS = 4;
      const flakes = Math.min(nd, Math.ceil(ST.flakes)), full = Math.max(0, Math.floor(ST.flakes - FADE)), big = dpr * Math.max(1, W / 900);
      // (a flake's share: 1 up to full, then less, by its place in the fading ones; step 0 the whole ones)
      const step = (i) => (i < full ? 0 : 1 + Math.min(STEPS - 1, Math.floor(((i - full) / Math.max(1, flakes - full)) * STEPS)));
      const share = (s) => (s === 0 ? 1 : 1 - (s - 0.5) / STEPS);
      const col = mix(VizPal.at(P, 0.9, false), [255, 255, 255], 0.75), bright = Math.min(1, fl * 4);
      // fine snow far off: tiny, drifting slowly on their own places (once the near flakes' own, shifted by the clock times
      // the gusts: each change of gust jumped every one, and a near one going back to the top moved its twin mid-air)
      ST.farX = (ST.farX || 0) + dt * 0.01 * gust;
      for (let s = 0; s <= STEPS; s++) {
        g.beginPath();
        for (let i = 0; i < flakes; i++) {
          if (step(i) !== s) continue;
          const d = ST.drops[i];
          if (d.fy == null) { d.fx = Math.random() * 1.1; d.fy = Math.random(); }
          d.fy += dt * 0.012 * (0.6 + 0.4 * d.v); if (d.fy > 1.01) d.fy -= 1.02;
          const x = (((d.fx + ST.farX) % 1.1 + 1.1) % 1.1 - 0.05) * W, y = d.fy * H, r = 0.7 * big;
          g.rect(x - r, y - r, 2 * r, 2 * r);
        }
        g.fillStyle = css(col, (0.35 + 0.1 * bright) * share(s)); g.fill();
      }
      // the flakes, far ones as dots and near ones as streaks along the wind
      const dx = gust * H / W, ang = Math.atan2(1, dx * W / H), cs = Math.cos(ang), sn = Math.sin(ang);
      g.lineCap = "round";
      for (let layer = 0; layer < 2; layer++) for (let s = 0; s <= STEPS; s++) {
        g.beginPath();
        for (let i = 0; i < flakes; i++) {
          const d = ST.drops[i], near = (d.l - 0.6) / 0.8;
          if ((near > 0.55) !== (layer === 1) || step(i) !== s) continue;
          const sp = 0.5 + near;
          d.y += dt * d.v * fall * sp; d.x += dt * (d.v * fall * sp * gust + 0.04 * Math.sin(t * 1.3 + d.l * 9)) * H / W;
          if (d.y > 1) { d.y -= 1.05; d.x = Math.random() * 1.1 - 0.1; }
          if (d.x > 1.05) d.x -= 1.15;
          const x = d.x * W, y = d.y * H, r = (0.8 + 3.2 * near * near) * big;
          if (layer) { const L = r * (1 + 1.5 * loud); g.moveTo(x - cs * L, y - sn * L); g.lineTo(x, y); }
          else { g.moveTo(x + r, y); g.arc(x, y, r, 0, TAU); }
        }
        if (layer) { g.strokeStyle = css(col, (0.8 + 0.15 * bright) * share(s)); g.lineWidth = 2.6 * big; g.stroke(); }
        else { g.fillStyle = css(col, (0.6 + 0.15 * bright) * share(s)); g.fill(); }
      }
      const haze = g.createLinearGradient(0, H * 0.4, 0, H);
      haze.addColorStop(0, "rgba(230,238,255,0)"); haze.addColorStop(1, "rgba(230,238,255," + (0.16 + 0.12 * loud).toFixed(3) + ")");
      g.fillStyle = haze; g.fillRect(0, H * 0.4, W, H * 0.6);
      ST.snow = true;
    } else {
    ST.snow = false;
    const fall = (calm ? 0.35 : 1) * (0.9 + 0.8 * loud), slant = 0.12 + 0.1 * Math.sin(t * 0.13);
    g.beginPath();
    for (let i = 0; i < many; i++) {
      const d = ST.drops[i];
      d.y += dt * d.v * fall; d.x += dt * d.v * fall * slant * H / W;
      if (d.y > 1) { d.y -= 1.05; d.x = Math.random() * 1.1 - 0.1; }
      if (d.x > 1.05) d.x -= 1.15;
      const x = d.x * W, y = d.y * H, l = d.l * H * (0.025 + 0.03 * loud);
      g.moveTo(x, y); g.lineTo(x - slant * l, y - l);
    }
    g.strokeStyle = css(mix(VizPal.at(P, 0.75, false), [255, 255, 255], 0.3), 0.28 + 0.25 * fl * 4);
    g.lineWidth = Math.max(1, 1.1 * dpr); g.stroke();
    }
    // (a picture changing: the dip to dark)
    if (dark > 0.001) { g.fillStyle = "rgba(0,0,0," + dark.toFixed(3) + ")"; g.fillRect(0, 0, W, H); }
    ST.pic = { key: key, xmas: !!xv, shown: !!view, dark: dark };
  }

  // ---- Starfield
  const SF = { stars: null, z: 0 };
  function starfield(g, f) {
    const W = f.W, H = f.H, dpr = f.dpr, lv = f.lv, dt = f.dt, C = VizCfg.c.stars, calm = still();
    const most = f.lite ? 240 : 520;
    if (!SF.stars) {                                 // (all of them made, lite or not: lite flies the first ones, so none jump when it changes)
      SF.stars = [];
      for (let i = 0; i < 520; i++) SF.stars.push({ x: Math.random() * 2 - 1, y: Math.random() * 2 - 1, z: Math.random(), b: Math.floor(Math.random() * 64), pz: 0, a: 0 });
    }
    fade(g, W, H, 0.35);
    const speed = C.speed * (calm ? 0.25 : 1) * 0.6;      // (steady: never with the music)
    const cx = W / 2, cy = H / 2, k = Math.max(W, H) * 0.5;
    g.lineCap = "round";
    for (let si = 0; si < most; si++) {
      const s = SF.stars[si];
      s.pz = s.z;
      s.z -= dt * speed;
      if (s.z <= 0.02) { s.x = Math.random() * 2 - 1; s.y = Math.random() * 2 - 1; s.z = s.pz = 1; continue; }
      const x = cx + s.x / s.z * k, y = cy + s.y / s.z * k;
      if (x < -20 || x > W + 20 || y < -20 || y > H + 20) { s.z = 0; continue; }
      // (its glow follows its band smoothly, never jumping frame to frame)
      s.a += (lv[s.b] - s.a) * Math.min(1, dt * 4);
      const tz = Math.min(1, s.z + Math.max(dt * speed * 4, 0.004)), px = cx + s.x / tz * k, py = cy + s.y / tz * k, a = s.a;   // (the streak: where it was a few frames ago)
      const near = 1 - s.z;
      g.strokeStyle = css(mix(VizPal.at(C.colour, s.b / 63 * 0.8 + a * 0.2, false), [255, 255, 255], 0.3 * near), Math.min(1, 0.45 + near * 0.6 + a * 0.4));
      g.lineWidth = (0.9 + near * 2.6) * dpr;
      g.beginPath(); g.moveTo(px, py); g.lineTo(x + (x === px ? 0.5 : 0), y); g.stroke();
    }
  }

  // ---- Oscilloscope: a trace made of the bands (16 groups of 4, each a sine a little higher than the last)
  const SC = { ph: new Float32Array(16) };
  function trace(lv, n, out, alt, closed) {
    let tot = 0;
    const A = [];
    for (let j = 0; j < 16; j++) { const a = Math.pow(band(lv, j * 4, j * 4 + 4), 1.4); A.push(a); tot += a; }
    const norm = 1 / Math.max(0.6, tot * 0.55);
    for (let i = 0; i < n; i++) {
      const x = i / (n - 1);
      let y = 0;
      // (closed: whole turns, so a circle meets itself; alt, the Lissajous's other axis: one turn more, a quarter on)
      for (let j = 0; j < 16; j++) y += A[j] * Math.sin(TAU * (closed ? j + 1 + (alt ? 1 : 0) : (j + 1) * 1.25) * x + SC.ph[j] + (alt ? Math.PI / 2 : 0));
      y *= norm;
      out[i] = y / (1 + Math.abs(y) * 0.35);           // (a soft limit, never cut flat)
    }
  }
  const tA = new Float32Array(960), tB = new Float32Array(960);
  function scope(g, f) {
    const W = f.W, H = f.H, dpr = f.dpr, C = VizCfg.c.scope, calm = still();
    fade(g, W, H, Math.pow(0.5 + 0.47 * C.trails, f.dt * 60));
    for (let j = 0; j < 16; j++) SC.ph[j] = (SC.ph[j] + f.dt * (calm ? 0.3 : 1) * (0.6 + j * 0.35)) % TAU;
    const n = f.lite ? 160 : W > 2000 ? 960 : W > 1200 ? 640 : 320;   // (2026-12-19: finer where it's drawn larger, the curve with no corners)
    const closed = C.shape !== "line";
    trace(f.lv, n, tA, false, closed);
    if (C.shape === "xy") trace(f.lv, n, tB, true, true);
    const col = VizPal.at(C.colour, 0.55 + 0.35 * f.energy, false);
    if (C.grid) {                                    // (the graticule: drawn faint each frame, so it holds steady under the trails)
      g.strokeStyle = css(VizPal.at(C.colour, 0.2, false), 0.05); g.lineWidth = dpr;
      g.beginPath();
      for (let i = 1; i < 10; i++) { g.moveTo(i * W / 10, 0); g.lineTo(i * W / 10, H); }
      for (let i = 1; i < 8; i++) { g.moveTo(0, i * H / 8); g.lineTo(W, i * H / 8); }
      g.stroke();
    }
    const R = Math.min(W, H) * 0.3, cx = W / 2, cy = H / 2;
    g.beginPath();
    for (let i = 0; i < n; i++) {
      let x, y;
      if (C.shape === "circle") { const a = i / (n - 1) * TAU, r = R * (1 + 0.4 * tA[i]); x = cx + Math.cos(a) * r; y = cy + Math.sin(a) * r; }
      else if (C.shape === "xy") { x = cx + tA[i] * R * 1.4; y = cy + tB[i] * R * 1.4; }
      else { x = i / (n - 1) * W; y = cy + tA[i] * H * 0.32; }
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    if (C.shape === "circle") g.closePath();
    g.lineJoin = "round";
    g.strokeStyle = css(col, 0.18); g.lineWidth = 7 * dpr; g.stroke();
    g.strokeStyle = css(mix(col, [255, 255, 255], 0.45), 0.95); g.lineWidth = 1.8 * dpr; g.stroke();
  }

  // ---- Lava Lamp: metaballs worked out on a small grid, drawn up smooth
  const LV = { blobs: [], cv: null, gx: null, img: null, gw: 0, gh: 0 };
  function lava(g, f) {
    const W = f.W, H = f.H, dt = f.dt, C = VizCfg.c.lava, calm = still();
    // (2026-12-19: a finer grid on better devices, the blobs' edges crisp; gs: the sizes below are for one 128 across)
    const gw = f.rich > 1 ? 320 : f.rich ? 224 : f.lite ? 96 : 160, gs = (gw / 128) * (gw / 128), gh = Math.max(24, Math.min(Math.round(gw * 1.9), Math.round(gw * H / W)));
    if (!LV.cv || LV.gw !== gw || LV.gh !== gh) {
      LV.cv = document.createElement("canvas"); LV.cv.width = gw; LV.cv.height = gh;
      LV.gx = LV.cv.getContext("2d"); LV.img = LV.gx.createImageData(gw, gh); LV.gw = gw; LV.gh = gh;
    }
    const want = Math.round(C.blobs);
    while (LV.blobs.length < want) LV.blobs.push({ x: 0.15 + Math.random() * 0.7, ph: Math.random() * TAU, v: 0.05 + Math.random() * 0.07, r: 0.07 + Math.random() * 0.07, b: Math.floor(Math.random() * 16) });
    LV.blobs.length = want;
    // (slow, as a real lamp: a blob's rise and fall takes a minute or two; louder only a little quicker. Slowed, the user's, 2026-11-26)
    const bass = band(f.lv, 0, 8), go = dt * C.speed * (calm ? 0.5 : 1) * (0.3 + 0.35 * f.energy);
    const B = LV.blobs.map((b, i) => {
      b.ph += go * b.v * 2;
      const sw = 1 + 0.35 * bass + 0.25 * band(f.lv, b.b * 4, b.b * 4 + 4);
      return { x: (b.x + 0.06 * Math.sin(b.ph * 0.7 + i)) * gw, y: (0.5 + 0.44 * Math.sin(b.ph)) * gh, rr: Math.pow(b.r * sw * gw, 2) };
    });
    // the colours: a little table along the palette
    const lut = [];
    for (let i = 0; i < 32; i++) lut.push(VizPal.at(C.colour, 0.35 + i / 31 * 0.65, false));
    const bg0 = mix(VizPal.at(C.colour, 0, false), [0, 0, 0], 0.85), bg1 = mix(VizPal.at(C.colour, 0.15, false), [0, 0, 0], 0.65);
    const d = LV.img.data;
    for (let y = 0; y < gh; y++) {
      const by = y / gh, bgc = [bg0[0] + (bg1[0] - bg0[0]) * by, bg0[1] + (bg1[1] - bg0[1]) * by, bg0[2] + (bg1[2] - bg0[2]) * by];
      for (let x = 0; x < gw; x++) {
        let s = 0;
        for (let k = 0; k < B.length; k++) { const dx = x - B[k].x, dy = y - B[k].y; s += B[k].rr / (dx * dx + dy * dy + gs); }
        const o = (y * gw + x) * 4;
        const edge = Math.max(0, Math.min(1, (s - 0.92) / 0.14));
        const c = lut[Math.min(31, Math.floor(Math.max(0, s - 1) * 8))];
        const glow = Math.min(0.22, s * 0.16);            // (a glow round them, as the lamp lights the wax)
        for (let ch = 0; ch < 3; ch++) d[o + ch] = bgc[ch] + (c[ch] - bgc[ch]) * Math.max(edge, glow * (1 - edge));
        d[o + 3] = 255;
      }
    }
    LV.gx.putImageData(LV.img, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(LV.cv, 0, 0, W, H);
  }

  function draw(style, g, cv, f) {
    if (style !== shown) { if (shown === "storm") { freePics(new Set()); stormForget(); } shown = style; g.clearRect(0, 0, f.W, f.H); }
    kick = Math.max(f.beat || 0, kick * Math.pow(0.04, f.dt));
    if (style === "storm") storm(g, f);
    else if (style === "stars") starfield(g, f);
    else if (style === "scope") scope(g, f);
    else if (style === "vapor") { if (typeof VizVapor !== "undefined") VizVapor.draw(g, f); }   // (Vaporwave: vizvapor.js)
    else if (style === "psalm") { if (typeof VizPsalm !== "undefined") VizPsalm.draw(g, f); }   // (Psalms: vizpsalm.js)
    else if (style === "maze") { if (typeof VizMaze !== "undefined") VizMaze.draw(g, f); }   // (Maze: vizmaze.js)
    else if (style === "aqua") { if (typeof VizAqua !== "undefined") VizAqua.draw(g, f); }   // (Aquarium: vizaqua.js)
    else if (style === "bounce") { if (typeof VizBounce !== "undefined") VizBounce.draw(g, f); }   // (Bouncing Logo: vizbounce.js)
    else if (style === "slice") { if (typeof VizSlice !== "undefined") VizSlice.draw(g, f); }   // (Neon Slice: vizslice.js)
    else lava(g, f);
  }
  // Not drawn now (audit 4 Dec): one of the others is up that this file doesn't draw (Bars, Flow, Waves, Pipes: draw
  // above isn't asked, so it never saw Thunderstorm left), or the visualiser's been off or Now Playing closed a while
  // (viz.js, tvviz.js). Thunderstorm's pictures are let go, as when another of these is drawn; back, its picture loads
  // again (the drawn sky until it's there). Only ever asked while Thunderstorm isn't the one being drawn.
  function away() { if (shown === "storm") { freePics(new Set()); stormForget(); shown = ""; } }
  return { draw, away, styles: ["storm", "stars", "scope", "lava", "vapor", "psalm", "maze", "aqua", "bounce", "slice"], stormLast: () => ST.lastStrike, stormScenery: () => ST.sky || null, stormPic: () => ST.pic, stormFrameKey: () => ST.frameKey || "", stormSnow: () => !!ST.snow, stormBolts: () => ST.bolts.length,
    storm: { next: () => stormStep(1), prev: () => stormStep(-1),
      // (the picture the arrows went on to, while it stands in for the one picked; null: none - the menu's tick)
      stepped: () => (SP.override >= 0 && SP.overrideFor === VizCfg.c.storm.pic ? PK[SP.override] : null),
      showing: () => PK[SP.to >= 0 ? SP.to : Math.max(0, SP.at)],
      unstep: () => { SP.override = -1; } } };   // (picked again in the menu: that one, not the arrows')
})();
