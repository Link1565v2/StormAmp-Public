"use strict";
// The visualisers' settings (Settings › Look › Visualisers, or right-click / long-press a
// visualiser): which one, how often they change, beat sensitivity, and each style's own: Bars'
// colours and lighting effects; Spikes', Mist's and Fire's colours;
// Flow's and Waves' colours, palette, motion and shape (each "any", changing, or held to one),
// speed, trails, brightness and the rest. Kept on this device (a screen's own matter); read
// live by viz.js, vizflow.js and vizmesh.js each frame, so a change shows at once.
// vizset.js, vizclassic.js, vizflow.js and vizmesh.js also run on the TVs (tv.html: the older one
// is Chrome 63), so: no ?. or ??, no catch without its (e), no numeric separators.
// Theme Shapes' choices (VizCfg.c.themeShapes): the settings' list and the menu's Theme page
const VIZ_TSHAPES_USE = [["only", "The Theme's Shapes Only"], ["mixed", "Mixed With The Usual Shapes"], ["off", "The Usual Shapes"]];
const VIZ_DEFAULTS = {
  startStyle: "last", // Default Visualiser: the one to start on after a full restart of the app, or "last" (the last one used)
  every: 0,          // seconds between changes: 0 automatic (15-30 s), -1 never (held as it is)
  beat: 1,           // beat sensitivity (0.4 .. 2.5)
  // (2026-12-11, the user's list after G-Force and WhiteCap) gain: Sound Sensitivity, how strongly they all react (0.4 ..
  // 2.5); showNames: Show Names As They Change (Flow's and Waves' parts, a moment each); words: your own words over the
  // visualiser (40 letters at most: the server's limit on a value), wordsOn: shown
  gain: 1, showNames: false, words: "", wordsOn: false,
  fullInfo: "always", // full screen's song info (the corner): "always" on screen, "start" for a while as each song starts, "hide" (vizInfoUntil)
  fullInfoFor: 5,    // how long "start" and a tap show it for, seconds (1 .. 30)
  // Bars: colour (a palette, VIZ_PALETTES), spread ("across" the bars or "height": up them),
  // effect (VIZ_EFFECTS: lighting effects, as on an RGB keyboard), speed (the effect's), blocks
  // (lit in blocks, like keys), glow
  // (colour: a palette, or "theme:<one>" (By The Theme, the usual since 2026-12-01): the theme's colours while one's on,
  // else that one. A palette picked always shows, whatever theme is on (the user's). VIZ_COLOUR_USUAL, colV)
  bars: { colour: "theme:accent", spread: "across", effect: "static", speed: 1, blocks: false, glow: false, peaks: true, reflect: true },
  spikes: { colour: "theme:rainbow", trails: 0.4 },
  mist: { colour: "theme:ocean" },
  fire: { colour: "theme:fire" },
  flow: { colours: "alternate", palette: -1, motion: -1, shape: -1, speed: 1, trails: 0.5, bright: 1, sat: 1, hueSpeed: 1,
    title: true, art: true, hideWithInfo: false, wait: 3, fade: 1.8, hold: 2.7, sparks: true, second: true, themeMotion: 1,
    // (2026-12-10, after G-Force: mood (FEELS in vizflow.js: "any", "calm", "intense", "kaleido", "fractal", "space"),
    // particles, mixes (Two Motions At Once), colourBends, coverDrift (Cover Drifts Through))
    mood: "any", particles: true, mixes: true, colourBends: true, coverDrift: true,
    // (2026-12-20, the user's: "flow has too many real world objects. It's supposed to be abstract - motion based", and then
    // "don't remove any old ones without approval": so everything still comes up unless told otherwise, and "add
    // option to make the real world object less frequent. This however would not apply to theme specific shapes".
    // things, figures: Real-World Objects, Patterns And Solids (how often: VIZ_FLOW_OFTEN; which is which: vizFlowKind)
    // themeObjects: Theme Shapes In Flow ("usual": as Theme Shapes says,
    // "some": one now and then, "colours": none))
    // (things rare to begin with: the user's, later that day. "even" is as often as the rest; a saved "usual" is that
    // day's first default, never a choice worth keeping, so merge() makes it rare)
    things: "rare", figures: "even", themeObjects: "usual",
    // (the effects the title and cover come in and go with, one picked at random each time: VIZ_SONG_FX)
    fxMelt: true, fxAsh: true, fxGlitch: true, fxBurn: true, fxStatic: true, fxShatter: true, fxFold: true, fxSwell: true, fxUnfurl: true, fxSquares: true, fxBeam: true, fxFlare: true,
    // (later on 2026-12-10: the split shapes (Two Motions At Once), light layers, own pictures drifting, line and title
    // size, how long particles stay, how often two motions; looks: Saved Lists' motion, colours and mood, by name)
    lights: true, lightMaps: false, offCentre: true,
    // (later on 2026-12-10, the user's: a background that isn't always black, and the beat's flash tamed; "pictures",
    // Pictures Drift Through, taken out in the audit of 11 Dec with nothing reading it: one kept in old settings is ignored)
    background: "any", flash: "gentle", lineSize: 1, titleSize: 1, partLife: 1, mixEvery: 1, looks: {}, pool: [], saved: {},
    // (2026-12-11, the user's, after G-Force's control panel: each part held to one, -1 Any (changing, as ever): the second
    // shape (by its place in VIZ_NAMES.shapes), particles, light layer, Two Motions At Once's part of the screen, colour bend
    // (1-4). None of each is its switch above off. Picked in Settings, the menu's Settings or the Control Panel, vizpanel.js)
    shape2: -1, part: -1, light: -1, split: -1, bend: -1,
    // (each part's own change time, seconds, 0: as Change Every; lookTurns: Saved Looks In Turn, minutes each, 0 off; 2026-12-11)
    shapeEvery: 0, motionEvery: 0, colourEvery: 0, partEvery: 0, lookTurns: 0 },
  // (pool, in Flow, Waves, Thunderstorm, Vaporwave and Psalms (2026-12-02, the user's): the shapes, pictures or scenes ticked
  // in the visualiser menu to take turns with, by their Shape, Picture or Scene setting's values (vizPool); [] none ticked,
  // or one, held by that setting. saved: lists of them kept by name, picked again from the menu)
  // the basic scenes (2026-11-26): Pipes (vizpipes.js); Thunderstorm, Starfield, Oscilloscope, Lava Lamp (vizscene.js)
  pipes: { colour: "theme:any", speed: 1, count: 3 },
  // (pic: its picture, "theme" the usual (By The Theme: the theme's own pictures while one with some is on, else the night
  // mountains; 2026-12-01), or "turns": each in turn, 3 minutes each; VIZ_STORM_PICS in vizscene.js. picV 2: "night" since
  // then was picked, not the old usual)
  storm: { pic: "theme", picV: 2, fit: "whole", frame: {}, themePics: true, snow: true, xmasPics: true, colour: "theme:storm", rain: 1, lightning: true, often: 0.5, flash: 1, pool: [], saved: {}, turnFor: 180, shuffle: true },   // (turnFor: seconds each picture shows while they take turns, 2026-12-03)
  stars: { colour: "theme:ice", speed: 1 },
  scope: { colour: "theme:phosphor", shape: "line", trails: 0.6, grid: true },
  lava: { colour: "theme:lava", speed: 1, blobs: 7 },
  // Maze (vizmaze.js, 2026-12-05): its walls ("turns": a new look with each maze; VIZ_MAZE_WALLS), colours ("both", the usual: while a theme's on, a maze in its
  // colours then one in the look's own, turn about; "theme:own" By The Theme; "own": each look's own), the walk's speed, how many cells across, the light's swell on beats, the floating
  // things, the arrows that turn it upside down, a map in the corner
  maze: { walls: "turns", colour: "both", speed: 1, size: 12, pulse: 1, objects: true, flips: true, map: false },
  // Aquarium (vizaqua.js, 2026-12-26): how many fish (VIZ_AQUA_COUNTS), how fast they swim, how much it follows the music, the bubbles, the light coming down and its ripples on
  // the gravel (off to start with: the old reef-tank screensavers had none)
  aqua: { scene: "reef", fish: "few", speed: 1, music: 1, bubbles: true, rays: false, themes: false },   // (themes: Themes On The Aquarium, off to start with, the user's: vizThemed)
  // Bouncing Logo (vizbounce.js, 2026-12-26): which logo (VIZ_BOUNCE_LOGOS: the DVD Video logo to start with, the user's), its size, how fast, how much the music
  // quickens it, the corner celebration
  bounce: { logo: "dvd", size: 1, speed: 1, music: 1, party: true },
  // Neon Slice (vizslice.js, 2026-12-26): the stage (VIZ_SLICE_STAGES, or "turns": a new one every few minutes and with the next-shape button), the blades' colours
  // (VIZ_SLICE_COLOURS; "theme:" a theme's while one is on), how many cubes, how fast they come, how much the lights follow the music
  slice: { stage: "turns", colours: "theme:ember", busy: "some", speed: 1, music: 1 },
  // Star Gazer (vizgazer.js, 2026-12-19): which sky (south or north), which way it looks (east, west or pole), what stands along the bottom (hills, mountains or none), the
  // night (deep: always dark; whole: Dusk To Dawn), the camera (still, or pan: Slow Pan), how fast it turns (and pans), the twinkle, the Milky Way's brightness, how often a
  // shooting star (0 none), how much it follows the music
  gazer: { sky: "south", look: "east", land: "hills", night: "deep", camera: "still", speed: 1, twinkle: 0.5, way: 1, shooting: 0.5, music: 1 },
  // Vaporwave (vizvapor.js): a scene ("turns": each in turn, 3 minutes each), how fast, the neon's flare on beats
  // (look<Scene>: a theme's look held for that scene only, picked in the visualiser menu; "" by the theme, as ever;
  // vizVaporLooks in vizvapor.js)
  vapor: { scene: "turns", speed: 1, flicker: 1, stars: true, scanlines: false, windows: "still", car: "ute", themeCar: true, lookGrid: "", lookDrive: "", lookCity: "", lookSea: "", pool: [], saved: {}, turnFor: 180, shuffle: true },   // (turnFor: Scene Duration, seconds, 2026-12-03)
  // Psalms (vizpsalm.js): a scene ("turns": each in turn, 3 minutes each), how fast things move, the light's swell on
  // beats, a verse (KJV) as each scene comes in
  psalm: { scene: "turns", speed: 1, glow: 1, verses: true, pool: [], saved: {}, turnFor: 180, shuffle: true },   // (turnFor: Scene Duration, seconds, 2026-12-03)
  // (Waves' palette "theme": By The Theme, the usual since 2026-12-01 (the theme's colours, else Hues); one picked always
  // shows. Flow's palette -1 (Any): the theme's colours while one's on, else changing; one picked always shows)
  waves: { mood: -1, hue: -1, palette: "theme", shape: -1, camera: 1, trails: 0.5, bg: 0.3, bright: 1, sat: 1, hueSpeed: 1, pool: [], saved: {},
    scene: -1, sceneAmt: 0.45, style: "any", lines: "auto", thick: "loud", fly: true, speed: 1, lightBg: false, title: true, art: true, looks: {},
    shapeEvery: 0, colourEvery: 0, sceneEvery: 0, lookTurns: 0,   // (as Flow's, 2026-12-11)
    // (things: Real-World Objects, how often a biplane, a lighthouse, a cactus and the like come up by themselves
    // (VIZ_FLOW_OFTEN; which: VIZ_MESH_THINGS), 2026-12-21, after WhiteCap: an hour and a half of it showed about one
    // in ninety; Waves had near half its shapes things. Rarely to begin with, as Flow's; a theme's own, and any picked
    // or ticked, still show)
    things: "rare" },
  // the themes (viztheme.js): a holiday's "season" (on in its dates, and Christmas and Halloween
  // while their songs play), "always" or "off"; a band's "band" (while a song of theirs plays), the
  // fun ones' too (while their music plays), "always" or "off".
  // the holidays' seasons: the days before and after each one's day (the day: viztheme.js `on`)
  seasons: { christmasBefore: 24, christmasAfter: 0, newyearBefore: 6, newyearAfter: 7, australiaBefore: 7, australiaAfter: 7,
    easterBefore: 7, easterAfter: 7, july4Before: 7, july4After: 7, halloweenBefore: 7, halloweenAfter: 7, dotdBefore: 7, dotdAfter: 8,
    valentineBefore: 2, valentineAfter: 0, stpatricksBefore: 1, stpatricksAfter: 0, anzacBefore: 0, anzacAfter: 0 },
  christian: false,               // Christian Visualisers And Themes (2026-12-01, the user's): off, none of them anywhere (vizHolyOn)
  themeMix: "mix",                // When Both Apply, a holiday and a song's (or Always) theme: "mix", "turns", "song" or "holiday"
  themeSongs: true,               // Match Themes To Songs
  themeHolidays: true,            // Holiday Themes
  themeLabel: true,               // Show Theme Name, briefly on the visualiser
  themeUse: { colours: true, shapes: true, effects: true },   // what a theme changes
  // Theme Shapes, for Flow and Waves both (2026-12-11, the user's: one setting for all, in the theme settings and the
  // menu's Theme page; it was Flow's and Waves' own xmasShapes): "only" the theme's, "mixed" with the usual, "off"
  themeShapes: "only",
  themesV: 2,                     // (the themes' settings' version: 2, the fun ones on with their music)
  colV: 2,                        // (2: a colour of the old usual since then was picked, not By The Theme; 2026-12-01)
  themes: { christmas: "season", newyear: "season", australia: "season", easter: "season", july4: "season", halloween: "season",
    dotd: "season", dbz: "band", christian: "band", rangers: "band", zelda: "band", mario: "band", topgun: "band", pokemon: "band", sonic: "band", doom: "band", starwars: "band", sims: "band", hp: "band", fvj: "band", codegeass: "band", gundam: "band", yugioh: "band", fourthwing: "band", gta: "band", halo: "band", kiss: "band", linkinpark: "band", bfmv: "band", deftones: "band", tdg: "band", disturbed: "band", ssp: "band",
    metallica: "band", pinkfloyd: "band", acdc: "band", foofighters: "band", everlong64: "band", shootingstars: "band", cnc: "band", marvel: "band", valentine: "season", stpatricks: "season", anzac: "season" },
};
// A theme's effects (and its name in the label) over this visualiser? Never Star Gazer; Aquarium only with its Themes switch on
// (2026-12-26, the user's: "disable themes on the aquarium by default")
function vizThemed(style) { return style !== "gazer" && (style !== "aqua" || !!(VizCfg.c.aqua && VizCfg.c.aqua.themes === true)); }
// When Both Apply: a holiday, and a song's own theme or one set to Always
const VIZ_THEME_MIX = [["mix", "Mix Them"], ["turns", "Take Turns (3 Minutes Each)"], ["song", "Song's Theme Wins"], ["holiday", "Holiday Wins"]];
const VIZ_THEME_MIX_NOTE = "When a holiday is on as well as the song's own theme or one set to Always. Take Turns starts on the song's. ANZAC Day always shows alone.";
// Settings › Visualisers: the one whose settings are showing (Mist and Fire share a page)
// (A to Z, as VIZ_STYLES, 2026-12-02)
const VIZ_EDIT = [["aqua", "Aquarium"], ["bars", "Bars"], ["bounce", "Bouncing Logo"], ["flow", "Flow"], ["lava", "Lava Lamp"], ["maze", "Maze"], ["mist", "Mist And Fire"], ["slice", "Neon Slice"], ["scope", "Oscilloscope"], ["pipes", "Pipes"],
  ["psalm", "Psalms"], ["spikes", "Spikes"], ["gazer", "Star Gazer"], ["stars", "Starfield"], ["storm", "Thunderstorm"], ["vapor", "Vaporwave"], ["waves", "Waves"]];
// The visualisers, in the order a tap goes through them (where there's no WebGL, Flow, Waves, Pipes and Star Gazer are passed over)
// (A to Z by name since 2026-12-02, the user's: the menu, Settings, the taps, arrows and the TV's remote all go round in
// this order; a new one goes in at its place by name)
const VIZ_STYLES = [["aqua", "Aquarium"], ["bars", "Bars"], ["bounce", "Bouncing Logo"], ["fire", "Fire"], ["flow", "Flow"], ["lava", "Lava Lamp"], ["maze", "Maze"], ["mist", "Mist"], ["slice", "Neon Slice"], ["scope", "Oscilloscope"],
  ["pipes", "Pipes"], ["psalm", "Psalms"], ["spikes", "Spikes"], ["gazer", "Star Gazer"], ["stars", "Starfield"], ["storm", "Thunderstorm"], ["vapor", "Vaporwave"], ["waves", "Waves"]];
// (the WebGL ones: where there's no WebGL, Bars instead)
const VIZ_GL = ["flow", "waves", "pipes", "gazer"];
// Bouncing Logo's logos (its settings, and the visualiser menu: vizpick.js)
const VIZ_BOUNCE_LOGOS = [["dvd", "DVD Video"], ["dvdaudio", "DVD Audio"], ["bluray", "Blu-ray Disc"], ["cd", "Compact Disc"], ["win95name", "Windows 95 With Name"], ["win98", "Windows 98"], ["win98name", "Windows 98 With Name"], ["xp", "Windows XP"], ["xpname", "Windows XP With Name"], ["enron", "Enron"], ["apple", "Apple"], ["storm", "StormAmp"], ["turns", "Take Turns"]];
// Oscilloscope's shapes (its settings, and the visualiser menu: vizpick.js)
const VIZ_SCOPE_SHAPES = [["line", "Line"], ["circle", "Circle"], ["xy", "Lissajous (X–Y)"]];
// Maze's walls and sizes (its settings, and the visualiser menu: vizpick.js)
const VIZ_MAZE_WALLS = [["brick", "Brick"], ["hedge", "Hedge"], ["stone", "Stone"], ["tile", "Tile"], ["wood", "Wood"]];
const VIZ_MAZE_SIZES = [[8, "Small"], [12, "Medium"], [16, "Large"]];
// Settings › Visualisers › Visualisers To Show (2026-11-26): each one on (true) or turned off (false), made from
// VIZ_STYLES, so a new one has a switch and starts on. One turned off isn't in the dropdown, and taps pass it over.
VIZ_DEFAULTS.shown = {};
for (var vzI = 0; vzI < VIZ_STYLES.length; vzI++) VIZ_DEFAULTS.shown[VIZ_STYLES[vzI][0]] = true;
// Christian Visualisers And Themes (2026-12-01, the user's; the person's, as all these settings): while it's off (the
// usual), everything Christian (not Christmas) is nowhere to be seen, as if it weren't there: Psalms, the Christian
// theme (never on, by song or ticked), its Holy Light colours, Vaporwave's Christian look and Flow's Christian shapes.
function vizHolyOn() { return !!(typeof VizCfg !== "undefined" && VizCfg.c && VizCfg.c.christian === true); }
var VIZ_HOLY_SHAPE_NAMES = ["Cross", "Dove of peace", "Ichthys (fish)", "Crown of thorns", "Praying hands", "Chi-Rho"];
// a visualiser ("style"), theme, palette, Vaporwave look or Flow shape (its place in VIZ_NAMES.shapes) hidden now
function vizHolyHid(kind, v) {
  if (vizHolyOn()) return false;
  if (kind === "style") return v === "psalm";
  if (kind === "theme" || kind === "palette") return v === "christian" || v === "theme:christian";
  if (kind === "look") return typeof v === "string" && v.split(":")[0] === "christian";
  if (kind === "pic") return v === "cross";                     // (Thunderstorm's The Cross)
  if (kind === "shape") return typeof VIZ_NAMES !== "undefined" && +v >= 0 && VIZ_HOLY_SHAPE_NAMES.indexOf(VIZ_NAMES.shapes[+v]) >= 0;
  if (kind === "mesh") return VIZ_THEME_SHAPES.waves.christian.indexOf(+v >= VIZ_MESH_HELD ? +v - VIZ_MESH_HELD : +v) >= 0;   // (Waves': its place, or its Shape setting)
  return false;
}
// one is on (all of them, should every one be off: never left with none; one hidden is never on)
function vizOn(s) {
  if (vizHolyHid("style", s)) return false;
  var m = VizCfg.c.shown;
  if (m[s] !== false) return true;
  for (var i = 0; i < VIZ_STYLES.length; i++) if (m[VIZ_STYLES[i][0]] !== false && !vizHolyHid("style", VIZ_STYLES[i][0])) return false;
  return true;
}
// the next one that's on and ok(s) (works here) after cur, round in VIZ_STYLES' order (cur last; null: none).
// No cur: the first.
function vizNextOn(cur, ok) {
  var n = VIZ_STYLES.length, i = -1;
  for (var j = 0; j < n; j++) if (VIZ_STYLES[j][0] === cur) i = j;
  for (var k = 1; k <= n; k++) { var s = VIZ_STYLES[(i + k + n) % n][0]; if (vizOn(s) && (!ok || ok(s))) return s; }
  return null;
}
// Bars' lighting effects
const VIZ_EFFECTS = [["static", "Static"], ["wave", "Wave (colours moving across)"], ["cycle", "Spectrum cycling (all together)"],
  ["breathing", "Breathing"], ["reactive", "Reactive (lit as they jump)"], ["ripple", "Ripple (on the beat)"], ["starlight", "Starlight"],
  ["loudness", "By loudness"]];
// Colour palettes (Bars, Waves, Spikes, Mist, Fire): colours from one end to the other.
// "accent" is the accent colour, dark to light; "rainbow" goes round the hues.
const VIZ_PALETTES = [
  ["accent", "Accent colour"], ["rainbow", "Rainbow"],
  ["sunset", "Sunset", ["#2d0b59", "#b5179e", "#f72585", "#ff8c42", "#ffd166"]],
  ["ocean", "Ocean", ["#03045e", "#0077b6", "#00b4d8", "#90e0ef", "#caf0f8"]],
  ["fire", "Fire", ["#3a0000", "#9d0208", "#e85d04", "#faa307", "#fff3b0"]],
  ["lava", "Lava", ["#2a0000", "#7a0000", "#d00000", "#ff5400", "#ffbd00"]],
  ["ice", "Ice", ["#0b2545", "#1d4e89", "#5fa8d3", "#cae9ff", "#ffffff"]],
  ["neon", "Neon", ["#ff00a0", "#7b2ff7", "#00e5ff", "#39ff14"]],
  ["synthwave", "Synthwave", ["#2b1055", "#7d2ae8", "#ff2fb9", "#ff8fd8", "#00f0ff"]],
  ["forest", "Forest", ["#0b3d20", "#1b7f3a", "#57cc99", "#c7f9cc"]],
  ["toxic", "Toxic", ["#3c096c", "#7400b8", "#38b000", "#80ff72", "#e9ff70"]],
  ["candy", "Candy", ["#ff99c8", "#fcf6bd", "#d0f4de", "#a9def9", "#e4c1f9"]],
  ["gold", "Gold", ["#3d2600", "#9c6f19", "#e5a00d", "#ffe08a", "#fff8e1"]],
  ["redblue", "Red and blue", ["#ff1b1b", "#8a1bff", "#1b4bff"]],
  ["christmas", "Christmas", ["#d00000", "#ffd166", "#1b9e3e", "#f8f9fa", "#c1121f", "#0b6e2a", "#e5b80b"]],
  ["newyear", "New Year", ["#0b1d51", "#3b4cca", "#c0c0c0", "#ffd700", "#fff8dc"]],
  ["australia", "Green and gold", ["#00843d", "#2a9d4b", "#ffcd00", "#ffe066"]],
  ["easter", "Easter pastels", ["#f8bbd0", "#e1bee7", "#b3e5fc", "#c8e6c9", "#fff59d"]],
  ["july4", "Red, white and blue", ["#3c3b6e", "#5468c4", "#ffffff", "#e8485a", "#b22234"]],
  ["halloween", "Halloween", ["#3c096c", "#7b2cbf", "#ff6d00", "#ff9e00", "#b5e61d"]],
  ["dotd", "Day of the Dead", ["#6a0dad", "#e6007e", "#ff8c00", "#ffc300", "#00b3b3"]],
  ["dbz", "Ki (Dragon Ball Z)", ["#1a3cff", "#00b4ff", "#ffffff", "#ffd400", "#ff7a00"]],
  ["christian", "Holy Light (Christian)", ["#fffaf0", "#ffe08a", "#f2b544", "#5b7fe0", "#24356e"]],
  ["rangers", "Five colours (Power Rangers)", ["#e10600", "#1f5bff", "#ffd400", "#ff5fa8", "#00b050"]],
  ["zelda", "Forest, blue and gold (Zelda)", ["#0b3d2e", "#1f7a3d", "#2a5bd7", "#d4af37", "#fff1b8"]],
  ["mario", "Red, blue and gold (Mario)", ["#0047bb", "#e60012", "#43b047", "#ffd700", "#ffffff"]],
  ["topgun", "Navy, red and white (Top Gun)", ["#0b1f74", "#c8102e", "#ffffff", "#2a55d0", "#ff8c2a"]],
  ["pokemon", "Red, white and yellow (Pokémon)", ["#ee1515", "#ffffff", "#ffcb05", "#3d7dca", "#222224"]],
  ["sonic", "Blue and gold (Sonic)", ["#0a3cd8", "#2f7bff", "#ffd700", "#ffffff", "#e8102e"]],
  ["doom", "Hellfire (Doom)", ["#3a0500", "#b31200", "#ff4a00", "#ffa31a", "#7a1f0a"]],
  ["starwars", "Space, gold and blue (Star Wars)", ["#ffe81f", "#0a0a14", "#4fa3ff", "#ffffff", "#ff2a2a"]],
  ["metallica", "Steel and lightning (Metallica)", ["#9aa7b4", "#1a1f26", "#e8eef4", "#3a5a8c", "#c41e1e"]],
  ["pinkfloyd", "A prism's rainbow (Pink Floyd)", ["#ff2a2a", "#ff9a1a", "#ffe91a", "#2ad14a", "#2a7bff", "#8a3cff"]],
  ["acdc", "Red, gold and black (AC/DC)", ["#c8102e", "#ffd400", "#1a1a1a", "#ffffff", "#ff6a00"]],
  ["everlong64", "Bob-omb molecule (Everlong, SM64)", ["#27314a", "#7d7f86", "#c9bcae", "#e2263b", "#f7f7f7"]],
  ["foofighters", "Blue, red and white (Foo Fighters)", ["#1d3f9e", "#e3101b", "#f2f2f2", "#5b7fd6", "#9aa3b5"]],
  ["shootingstars", "Gold, pink and violet (Shooting Stars)", ["#ffd23f", "#ff6fb5", "#8a6cff", "#4fc3ff", "#fff4d6"]],
  ["cnc", "Gold, red, Tiberium green, Allied blue and Yuri purple (Command & Conquer)", ["#e8b030", "#d41e1e", "#3cd23c", "#2f7bff", "#9a3ce0", "#f0e6c8", "#8a8a8a"]],   // (blue and purple 2026-11-11: the Allies and Yuri)
  ["marvel", "Red and white (Marvel)", ["#1a0507", "#7d0b10", "#ec1d24", "#f4f4f4", "#9a9a9a"]],   // (2026-11-12: Marvel, then four heroes' colours)
  ["mv-ironman", "Red and gold (Iron Man)", ["#2a0606", "#9e1414", "#d72a20", "#f2b632", "#7fe3ff"]],
  ["mv-cap", "Red, white and blue (Captain America)", ["#0d1b3e", "#2445a8", "#c8202f", "#f4f4f4", "#b8c0cc"]],
  ["mv-thor", "Storm blue and silver (Thor)", ["#0b1020", "#28407a", "#6f8fd8", "#cfd8e8", "#b01e24"]],
  ["mv-gauntlet", "Gold and the Infinity Stones (the Gauntlet)", ["#3a1e5c", "#d4a017", "#2f6fff", "#e01b1b", "#28c840", "#ff8a00", "#8a3ce0"]],
  ["valentine", "Reds and pinks (Valentine's Day)", ["#e8174a", "#ff7aa8", "#ffd1e0", "#b0003a", "#ffffff"]],
  ["stpatricks", "Greens and gold (St Patrick's Day)", ["#169b62", "#3ad06a", "#ffd34d", "#ffffff", "#0b5e33"]],
  ["anzac", "Poppy red and dawn (ANZAC Day)", ["#c8102e", "#1a1a1a", "#ff8c2a", "#ffd9a0", "#6b0f1a"]],
  ["kiss", "Black, silver and fire (KISS)", ["#4a0000", "#d10000", "#ff7a00", "#b8bcc4", "#ffffff"]],
  ["linkinpark", "Ash and red (Linkin Park)", ["#2a2a2a", "#6d6d6d", "#b71c1c", "#e53935", "#eeeeee"]],
  ["lp-ht", "Hybrid Theory (Linkin Park)", ["#1c1c1c", "#5e5a55", "#8e1b1b", "#c9c4bc", "#efece5"]],
  ["lp-reanimation", "Reanimation (Linkin Park)", ["#262d22", "#5f7a2c", "#9cbf3b", "#e0a030", "#f2e6b8"]],
  ["lp-meteora", "Meteora (Linkin Park)", ["#1a1612", "#4a3f33", "#8c7a62", "#c9b89a", "#efe6d2"]],
  ["lp-fromzero", "From Zero (Linkin Park)", ["#14262a", "#3d5a60", "#c2306f", "#e78ab9", "#f4e8f0"]],
  ["deftones", "White Pony (Deftones)", ["#1a1a1a", "#5a5a5a", "#959595", "#d3d3d3", "#fbfbfb"]],
  ["df-adrenaline", "Adrenaline (Deftones)", ["#3a2a2e", "#8a6a70", "#c9aeb1", "#deccd0", "#fbf5f6"]],
  ["df-fur", "Around the Fur (Deftones)", ["#040508", "#302d31", "#554a50", "#ba7664", "#e7bb98"]],
  ["df-self", "Deftones (Deftones)", ["#030203", "#27181a", "#822723", "#727f8a", "#d8d9da"]],
  ["df-snw", "Saturday Night Wrist (Deftones)", ["#0e1715", "#182826", "#545236", "#797856", "#a4aa88"]],
  ["df-diamond", "Diamond Eyes (Deftones)", ["#060908", "#333d33", "#616e64", "#8b9c96", "#d3dcdb"]],
  ["df-koi", "Koi No Yokan (Deftones)", ["#110f0a", "#3c3b24", "#632c14", "#b6492b", "#e8875a"]],
  ["df-gore", "Gore (Deftones)", ["#3d2842", "#6d506e", "#b25b76", "#a4a4b4", "#d8a39f"]],
  ["df-ohms", "Ohms (Deftones)", ["#000000", "#232323", "#393939", "#6a6a6a", "#b0b0b0"]],
  ["tdg", "Three Days Grace", ["#0b0b0b", "#2f2f2f", "#707070", "#bdbdbd", "#f4f4f4"]],
  ["tdg-onex", "One-X (Three Days Grace)", ["#0a0a0a", "#3a3a3a", "#9e1b1b", "#d2302a", "#f2f2f2"]],
  ["df-private", "Private Music (Deftones)", ["#0f3d1e", "#23a54c", "#54c46a", "#dbd7d0", "#eeece8"]],
  ["disturbed", "Believe (Disturbed)", ["#1a0505", "#5e0d0d", "#a81c1c", "#9a9a9a", "#e6e6e6"]],
  ["ds-indestructible", "Indestructible (Disturbed)", ["#0d0806", "#4a1c08", "#c2410c", "#f59e0b", "#fde68a"]],
  ["ds-asylum", "Asylum (Disturbed)", ["#0e0e10", "#3a3a3e", "#77777c", "#c8c2b6", "#ff8c1a"]],
  ["halo", "Ring world (Halo)", ["#071426", "#1e5a7a", "#5ec8e5", "#d7e3ea", "#9ccc65"]],
  ["sims", "Plumbob green (The Sims)", ["#04210d", "#0d5e24", "#2fbf3c", "#8ef06a", "#eaffdf"]],
  ["fourthwing", "Riders' black (Fourth Wing)", ["#0a0a12", "#2b1d3a", "#7a2bd1", "#c9a24a", "#ece6f5"]],   // (2026-12-03: black, Violet's lightning, Andarna's gold)
  ["codegeass", "Zero's violet (Code Geass)", ["#0b0718", "#3d1263", "#b3122e", "#d9a520", "#f2e9ff"]],   // (2026-12-04: night, Zero's violet, the Geass's red, the Gawain's gold)
  ["yugioh", "Millennium gold (Yu-Gi-Oh!)", ["#0a0820", "#3a1a6e", "#d4a017", "#ffe27a", "#f0e8ff"]],   // (2026-12-05: night, the Shadow Realm's violet, the Puzzle's gold)
  ["gundam", "RX-78 colours (Gundam)", ["#0d1030", "#1f4fbf", "#d42a2a", "#f2c230", "#eef0f5"]],   // (2026-12-04: the hangar's night, the Gundam's blue, red, yellow and white)
  ["fvj", "Elm Street red (Freddy vs Jason)", ["#0b0d18", "#7a1414", "#2f5a2a", "#e0661a", "#d9d2b8"]],   // (2026-12-03: night, the sweater's red and green, the boiler's fire, the mask)
  ["hp", "Great Hall gold (Harry Potter)", ["#120d1c", "#5c1a1b", "#b8862f", "#ffd86b", "#f3ead2"]],   // (2026-12-03)
  ["gta", "Vice City neon (Grand Theft Auto)", ["#1a0b2e", "#7b2cbf", "#ff3fa4", "#22e4d4", "#ffd23f"]],
  ["ssp", "Tenterhooks tour (Silversun Pickups)", ["#1b0f3a", "#2440ff", "#18d64c", "#ff2b8c", "#f6f3ee"]],
  ["ssp-giraffe", "Giraffe (Silversun Pickups)", ["#262523", "#46423b", "#8c6d24", "#cfa53c", "#f2d98a"]],
  ["bfmv", "Blood and gunmetal (Bullet For My Valentine)", ["#2b0000", "#8b0000", "#d50000", "#6e7681", "#efe6d0"]],
  ["storm", "Storm (Thunderstorm)", ["#06080f", "#1b2232", "#46546e", "#9fb2d6", "#eef3ff"]],
  ["phosphor", "Phosphor green (Oscilloscope)", ["#001a08", "#00702a", "#19e65a", "#b6ffcf"]],
  ["meter", "Level meter (green, amber, red)", ["#00c853", "#00c853", "#aeea00", "#ffd600", "#ff1744"]],
  ["white", "White", ["#8a9099", "#ffffff"]],
  ...[["red", "Red", 0], ["orange", "Orange", 25], ["yellow", "Yellow", 50], ["green", "Green", 125], ["cyan", "Cyan", 185],
    ["blue", "Blue", 220], ["purple", "Purple", 275], ["pink", "Pink", 320]].map(([id, n, h]) => [id, n, [`hsl(${h}, 95%, 32%)`, `hsl(${h}, 95%, 62%)`]]),
];
// each visualiser's usual colour, under By The Theme (its Colour "theme:<this>": the theme's while one's on, else this)
const VIZ_COLOUR_USUAL = { bars: "accent", spikes: "rainbow", mist: "ocean", fire: "fire", storm: "storm", stars: "ice", scope: "phosphor", lava: "lava", pipes: "any", maze: "own" };   // (maze "own": each look's own colours, vizmaze.js)
// Colours from a palette, as [r, g, b] (0..255)
const VizPal = (() => {
  const cache = new Map();
  let accent = [229, 160, 13];
  const parse = (css) => {
    const d = document.createElement("canvas").getContext("2d");
    d.fillStyle = css; const v = d.fillStyle;                  // (the browser's: "#rrggbb")
    const n = parseInt(v.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  };
  function stops(id) {
    if (id === "accent") return [accent.map((x) => Math.round(x * 0.45)), accent, accent.map((x) => Math.round(x + (255 - x) * 0.55))];
    if (!cache.has(id)) {
      const p = VIZ_PALETTES.find((x) => x[0] === id);
      cache.set(id, p && p[2] ? p[2].map(parse) : null);
    }
    return cache.get(id);
  }
  function hsl(h, s, l) {
    const k = (n) => (n + h * 12) % 12, a = s * Math.min(l, 1 - l);
    return [0, 8, 4].map((n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))));
  }
  // the colour at p (0..1) along the palette; `loop`: p goes round (the end running back into
  // the start), else it's held to 0..1
  // (id "theme:<one>": By The Theme, a theme's colours while one's on, else that one; any other: that one, whatever
  // theme is on, as it was picked)
  function at(id, p, loop) {
    if (typeof id === "string" && id.slice(0, 6) === "theme:") {
      if (typeof VizTheme !== "undefined" && VizTheme.palNow) {      // (a theme on: its colours; blended over 4s when they change)
        const V = VizTheme, u = V.palPrev ? Math.min(1, (Date.now() - V.palAt) / 4000) : 1;
        if (u < 1) { const a = colAt(V.palPrev, p, loop), b = colAt(V.palNow, p, loop); return [0, 1, 2].map((c) => Math.round(a[c] + (b[c] - a[c]) * u)); }
        return colAt(VizTheme.palNow, p, loop);
      }
      id = id.slice(6);
    }
    return colAt(vizHolyHid("palette", id) ? "accent" : id, p, loop);   // (Holy Light, hidden: the accent colour's)
  }
  function colAt(id, p, loop) {
    if (id === "rainbow") return hsl(((p % 1) + 1) % 1, 0.95, 0.55);
    const st = stops(id) || stops("accent");
    if (loop) {
      p = ((p % 1) + 1) % 1;
      const n = st.length, f = p * n, i = Math.floor(f) % n, j = (i + 1) % n, u = f - Math.floor(f);
      return [0, 1, 2].map((c) => Math.round(st[i][c] + (st[j][c] - st[i][c]) * u));
    }
    p = Math.max(0, Math.min(1, p));
    const f = p * (st.length - 1), i = Math.min(st.length - 2, Math.floor(f)), u = f - i;
    return [0, 1, 2].map((c) => Math.round(st[i][c] + (st[i + 1][c] - st[i][c]) * u));
  }
  return { at, setAccent: (rgb) => { accent = rgb; } };
})();
// (names, in the order of the lists in vizflow.js and vizmesh.js)
const VIZ_NAMES = {
  palettes: ["Dusk", "Deep water", "Aurora", "Embers", "Nebula", "Amber", "Neon", "Ice", "Acid", "Rainbow", "Candy", "Psychedelic",
    "Blood moon", "Voltage", "Inferno", "Charcoal", "Rose gold", "Mint", "Sepia", "Acid with gaps", "Fire with gaps", "Neon with gaps",
    "Paper (light)", "Daylight (light)", "Blossom (light)", "Meadow (light)",
    "Toxic", "Ultraviolet", "Teal and gold", "Copper bands", "Ocean bands", "Magma"],
  // (Flow's particles, light layers, Two Motions At Once's parts of the screen and colour bends, in vizflow.js's order
  // (PARTS, LIGHTS, mixMask, bent); null: not listed (the crosshairs particle: Command & Conquer's only, 2026-12-11))
  parts: ["Meteors", "Fireflies", "Raindrops", "Pulsing rings", "Spinning solid", "Comet", "Fern", "Sierpinski triangle", "Orbits", "Birds",
    "Explosion", "Converge", "Splatter", "Pop circles", "Snakes", "Spinners", "Typhoon", "Sea surface", "Planets align", "Moon and sun",
    "Sprinkles", "Dot grid", null, "Spectrogram", "DNA string", "Spinning plane"],
  lights: ["Beams", "Lightning", "Starfield", "Sphere dots"],
  splits: ["Cross", "Slices", "Rings", "Two circles", "Wavy band", "Inside a circle", "Checks", "Diamonds", "Donut", "Strip", "Cone", "Swapping slowly", "Rings swapping"],
  bends: [null, "Deeper", "Glowing", "Running round", "There and back"],
  motions: ["Tunnel", "Falling in", "Whirlpool", "Ripples", "Rising smoke", "Spin", "Eddy", "Kaleidoscope", "Kaleidoscope, turning", "Lens", "Liquid", "Butterfly",
    "Mirror", "Pinwheel", "Breathing", "Rain", "Wind", "Galaxy",
    // (the new kinds, 2026-12-10: vizflow.js FAMS, in order, after MOTIONS)
    "Tiles", "Mosaic rings", "Fractal", "Stepped rings", "Sand", "Floor", "Sphere", "Waterfall", "Fountain", "Splitting", "Kaleidoscope, many slices", "Crossed swirls", "Parting", "Rays", "Currents", "Eddies", "Pull", "Spiral stream", "Shear",
    "Drift", "Turning rings", "Orbit pull", "Four-way mirror", "Top and bottom mirror"],
  shapes: ["Ring", "Flower", "Mirrored scope", "Knot", "Three rings", "Spiral", "Starburst", "Scope", "Hexagons", "Lightning orbs",
    "Christmas tree", "Star", "Snowflake", "Bauble", "Candy cane", "Pumpkin", "Bat", "Ghost", "Easter egg", "Bunny", "Southern Cross",
    "Boomerang", "Flag", "Firework", "Clock", "Skull", "Marigold", "Ki aura", "Energy beam", "Lightning bolt", "Five diamonds",
    "Golden triangles", "Sword", "Shield", "Six medallions", "Keys",
    "Present", "Stack of presents", "A heart growing three sizes", "Santa hat", "Crooked tree",
    "Star eye (KISS)", "Demon (KISS)", "Spaceman (KISS)", "Cat (KISS)",
    "Broken hexagon", "Winged mech", "Meteors", "Candle", "Smoking gun", "Heart in the sights", "Shot heart", "Spray paint", "Honeycomb", "KISS logo",
    "White pony", "Corn snake", "Believe symbol", "Owl", "Skull", "The Guy",
    "Plane", "Op-art tunnel", "Winged giraffe", "Plumbob", "Build mode grid", "Shenron" /* (66: was the dragon ball, taken out 2026-11-09) */,
    "Spirit bomb", "Space pod", "Time machine", "Majin M", "Ring world", "Ring rising",
    "Rose", "Lissajous", "Atom", "DNA helix", "Heartbeat", "Square tunnel", "Infinity", "Bloom", "Majora's Mask", "Zelda logo", "Keaton mask", "Mario M", "Bowser", "Super star", "Fire flower", "Coin", "? block", "Luigi L", "Super mushroom", "Peach's Castle", "Top Gun logo", "F-14 Tomcat", "Tomcat formation",
    "Poké Ball", "Thunderbolt", "Gold ring", "Chaos emerald", "Spiked orb", "Hellfire", "Death Star", "TIE fighter", "Lightsabers", "Throwing star",
    "Prism", "Heartbeat", "Big bell", "Hearts", "Heart and arrow", "Shamrock", "Pot of gold", "Poppy", "Dawn", "Brick wall", "Metallica logo", "AC/DC logo", "Power Rangers logo", "Ranger helmet", "Foo Fighters logo", "Molecule", "Shooting star", "Star shower", "Command & Conquer logo", "Nod scorpion", "GDI eagle", "Hammer and sickle", "Obelisk of Light", "Allied eagle", "Soviet star", "Kirov airship", "Apocalypse tank", "Prism tank", "Mammoth tank", "Prism tower", "Tesla coil", "Face (Deftones keyring)", "Xero logo", "Hybrid Theory symbol", "Linkin Park logo", "Minutes to Midnight logo", "Linkin Park stencil logo", "Screaming face", "Flagpole and castle", "Ohms eyes", "Marvel logo", "Avengers logo", "Horned mask", "Iron Man (silhouette)", "Mjolnir", "Arc reactor", "Scarlet Witch's crown", "S.H.I.E.L.D. logo", "Deftones wordmark", "Three Days Grace logo (2003)", "Three Days Grace logo (2006)", "One-X paper chain", "Bob-omb molecule", "Bullet For My Valentine logo", "Shield saw", "Dreadmace", "Saturn", "Jupiter", "Black Hole", "Galaxy", "Hybrid Theory Winged Soldier", "Dragon Ball Z Logo", "The Fox (KISS)", "Ace Frehley Les Paul (KISS)", "Gene Simmons Axe Bass (KISS)", "Cracked Mirror PS10 (KISS)", "Three Days Grace logo (2018)", "Three Days Grace logo (2024)", "Outsider arrows", "Transit of Venus", "Green Dragonzord Power Coin", "Pink Pterodactyl Power Coin", "Red Tyrannosaurus Power Coin", "White Tigerzord Power Coin", "Yellow Sabertooth Power Coin", "Black Mastodon Power Coin", "Blue Triceratops Power Coin",
    "Tyrannosaurus Zord", "Mastodon Zord", "Triceratops Zord", "Sabertooth Tiger Zord", "Pterodactyl Zord", "Dragonzord", "Megazord", "White Tigerzord", "Cross", "Dove of peace", "Ichthys (fish)", "Crown of thorns", "Praying hands", "Chi-Rho",
    "Stocking", "Wreath", "Holly", "Mistletoe", "Gingerbread man", "Sleigh", "Reindeer", "Bell",
    "Gears", "Spirograph", "Spectrum walls", "Record", "Aurora curtains", "Radar", "Tornado", "Dodecahedron", "Metatron's cube",
    "Spectrum bars", "Round spectrum", "Corridor", "Disco ball", "Voice print", "Turning bars", "Hourglass", "Cylinder", "Eye", "Windmill", "Ellipses", "Interlace",
    "Cube", "Octahedron", "Icosahedron", "Wire donut", "Vesica piscis", "Tri-lobe", "Jellyfish", "Ripple pool", "Butterfly", "Harmonograph", "Sunflower", "Morphing flower", "String art", "Arcs", "Turning X's", "Sierpinski triangle", "Peacock", "Crown", "Star polygons", "Wind tunnel", "Moiré rings",
    "Bearings", "Round spectrogram", "Snake", "Circle dance", "Clashing sticks", "Corona", "Crosshairs", "Crosshatch", "Frost tree", "Dot grid", "Flower of life", "Jacob's ladder", "Lattice", "Pyramid", "Two tetrahedra", "Sun and moon", "Morphing polygon", "Orbiting rods", "String of pearls", "Planets", "Paint splats", "Popping circles", "Punch card", "Rays of light", "Cherry blossom", "Sea surface", "Sliding squares", "Stepped waves", "Spring ball", "Square wheel", "Stairway", "Triskele", "Brick road", "Pillars",
    "Cuboctahedron", "Möbius strip", "Hyperboloid", "Saddle", "Geodesic dome", "Sliding ladder", "Golden rectangles", "Euler spiral",
    "Hilbert curve", "Dragon curve", "Pythagoras tree", "Cantor bars", "Circle packing", "H-tree", "VU meters", "Skyline", "Truchet tiles",
    "Bulging grid", "Chevrons", "Pendulum wave", "Newton's cradle", "Metronome", "Compass", "Ferris wheel", "Lighthouse", "Loudspeaker",
    "Tuning fork", "Piano keys", "Cassette", "Turbine", "Zip", "Suspension bridge", "Spider web", "Mandala", "Nautilus", "Epicycles",
    "Double pendulum", "Bouncing balls", "Magnetic field", "Chladni plate", "Contour map", "Barcode", "Circuit board", "Balloons", "Prime spiral",
    "Spirolateral", "Reuleaux rollers", "Pistons", "Abacus", "Venetian blind", "Pie chart", "Dominoes", "Zen garden", "Wind chimes",
    "Hanging mobile", "Bunting", "Roller coaster", "Dandelion", "Curling vine", "Dividing cell", "Dots on lines", "Camera iris", "Bamboo",
    "Bubble chamber", "Sheet music", "Strange attractor", "Bifurcation", "Game of life", "Bouncing shapes", "Maypole", "Anemometer", "Phasor",
    "Springs", "Skipping rope", "Koch curve", "Star tiles", "Greek key", "Flip board", "Galton board", "Network", "Lily pads", "Scissors",
    "Conveyor belt", "Block tower", "Kite", "Pulleys", "Pump jack", "Ink blot", "Balance scales", "Cat's cradle", "Sprinkler", "Water jets",
    "Music box", "Conic sections", "Bézier curve", "Scallops", "Leaf", "Focal point", "Rubber bands", "Needle field", "Sailboat", "Windsock",
    "Spinning plates", "Light bulb", "Satellite",
    "Horizon line", "Falling line", "Turning line", "Halo", "Twin halos", "Crossed lines", "Ribbon", "Braid", "Coil", "Rosette", "Loops", "Curved arms", "Broken rings", "Veil", "Fan of lines", "Edge lines", "Spiked ring", "Wandering line", "Weave", "Loose knot", "Twisted ribbon", "Facing lines",
    "Ring of rings", "Spiral of rings", "Rows of rings", "Square wave", "Zigzags", "Shaking frame", "Star outline", "Gyroscope", "Drifting arcs", "Twin columns",
    "Wings", "Helix", "Petal burst", "Beaded rings", "Nested diamonds", "Lattice", "Jagged line", "Wipers", "Hourglass lines", "Ripple line",
    "Bead rows", "Bead spiral", "Four-way arcs", "Mirrored loops",
    "Funnel coil", "Four circles", "Bow ties", "Trefoil weave", "Capsule wave", "Crescents", "Split ring",
    "Hex ring", "Ring stack", "Teardrop", "Diamond in a ring", "Slashes", "Streamers", "Pinched frame", "Horizon rays", "Bubble trail",
    "Zigzag cross", "Ring of five", "Wave chain", "Hooks", "Triangle fan", "Twin boxes", "Target spots",
    "Three spirals", "Gear", "Blade ring", "Double spiral", "Field lines", "Ringed planet", "Breaking wave", "Swept line", "Cusped star", "Spinning pyramid", "Stacked lines", "Quatrefoil",
    "Lightning rays", "Pinwheel", "Square chain", "Hatched wave", "Star polygon", "Spine", "Zigzag fans", "Tendrils", "Zigzag brackets", "Spoked wheel",
    "Inner commas", "Pleated fold", "Yin yang", "Scope grid", "Slot star", "Celtic seal", "Gothic arches", "Threaded hoop", "Hooked cross", "Barbell wave", "Star of dials", "Book pages", "Trefoil sectors", "Cube cluster", "Lens cross", "Meridian globe", "Tumbling squares", "Tangent circles", "Rounding triangles", "Tri scope", "Overlapping squares", "Viewfinder corners", "Truncated cube", "Wave packet", "Bitten ring", "Trumpet bells", "Trapezoid chain", "Ornate frame", "Coil ring", "Hatched cross", "Key petals", "Notched rings", "Wave cross", "Triangle wheel", "Feather propeller", "Open arcs"],
  moods: ["Rainbow across", "Rainbow front to back", "By height", "Prism", "Stripes", "Mixed", "One colour", "Ember Trail", "White Peaks", "Bands", "Old Monitor", "Pastels", "Two Colours", "Ink On Paper"],
  // Waves' scenes behind (vizmesh.js pScene, by number) and Styles (STYLES), 2026-12-10
  waveScenes: ["Floor Grid", "Spectrum Bars", "Ring Of Bars", "Curtains", "Stained Glass", "Rings", "Tiles", "Plasma", "Warp Speed", "Rain", "Aurora", "Sectors", "Bubbles", "Embers", null /* (14: the picture, gone) */,
    "Gears", "Starfield", "City At Night", "Reeds", "Threads", "Tie-Dye", "Hypno Spiral", "Eclipse", "Scanlines", "Spots", "Energy Lines", "Falling Petals",
    "Armillary Rings", "Floating Boxes", "Wire Mountains", "Neutrons", "Paisley", "Window Panes", "Spark Shower", "Spider Legs", "Hanging Strands", "Synapses", "Twisting Bands", "Heat Haze", "Clouds", "Seaweed"],
  waveStyles: [["fire", "Fire"], ["club", "Club"], ["lava", "Lava Lamp"], ["track", "Race Track"], ["sea", "Under The Sea"]],
  // every Waves shape, in vizmesh.js's SHAPES order: said when the back or next button changes it (2026-11-11)
  waveShapes: ["Landscape", "Tunnel", "Globe", "Ribbon", "Vortex", "Christmas tree", "Star", "Snowflake", "Bauble", "Candy cane", "Bell", "Chimney", "A heart growing three sizes", "Star eye (KISS)", "Demon (KISS)", "Spaceman (KISS)", "Cat (KISS)", "Hexagon tunnel", "Broken hexagon", "Winged mech", "Smoking gun", "Heart in the sights", "Shot heart", "Spray paint", "KISS logo", "White pony", "Corn snake", "Believe symbol", "Owl", "Skull", "The Guy", "Plane", "Op-art tunnel", "Winged giraffe", "Plumbob", "Five plumbobs", "Majora's Mask", "Spirit Bomb", "Capsule Corp Spaceship", "Majin M", "Halo ring", "Zelda logo", "Shenron", "Triforce", "Master Sword", "Sentinel", "Spinning plumbob", "Jack-o'-lantern", "Easter egg", "Present", "Beating heart", "KISS logo (solid)", "Broken hexagon bars", "Believe symbol (solid)", "Plane (solid)", "Hylian Shield", "Three gems", "Keaton mask", "Mario M", "Bowser emblem", "Super star", "Coin", "? block", "Fire flower", "Luigi L", "Super mushroom", "Piranha plant", "Peach's Castle", "F-14 Tomcat", "Top Gun wings", "Poké Ball", "Lightning bolt", "Gold ring", "Chaos emerald", "Spike orb", "Death Star", "TIE fighter", "Shuriken", "Prism", "Heart", "Shamrock", "Poppy", "Missile", "Brick wall", "Metallica logo", "AC/DC logo", "Silversun Pickups logo", "Carnavas tower", "Power Rangers logo", "Tyrannosaurus Zord", "Mastodon Zord", "Triceratops Zord", "Sabertooth Tiger Zord", "Pterodactyl Zord", "Dragonzord", "Megazord", "Bob-omb", "Goomba", "Cacodemon", "Yoshi egg", "BFG", "DOOM logo", "Foo Fighters logo", "Molecule", "Cut star", "Shooting star", "Command & Conquer logo", "Nod logo", "GDI logo", "Soviet logo", "Obelisk of Light", "Kirov airship", "Mammoth tank", "Apocalypse tank", "Prism tank", "Prism tower", "Tesla coil", "Allied eagle", "Soviet star", "White pony", "Xero logo", "Hybrid Theory symbol", "Linkin Park logo", "Minutes to Midnight logo", "Linkin Park stencil logo", "Flagpole and castle", "Ohms eyes", "Marvel logo", "Avengers logo", "Horned mask", "Iron Man", "Thor's helmet", "Infinity Gauntlet", "Mjolnir", "Arc reactor", "Scarlet Witch's crown", "S.H.I.E.L.D. logo", "Deftones wordmark", "Three Days Grace logo (2003)", "Three Days Grace logo (2006)", "One-X paper chain", "Bob-omb molecule", "Bob-omb", "Bullet For My Valentine logo", "Loki's helmet", "Shield saw", "Dreadmace", "Cyberdemon", "Mancubus", "Icon of Sin", "Donut", "Coil", "Waterfall", "Möbius Strip", "Saddle", "Ocean", "Saturn", "Jupiter", "Black Hole", "Galaxy", "Dragon Ball Z Logo", "The Fox (KISS)", "Ace Frehley Les Paul (KISS)", "Gene Simmons Axe Bass (KISS)", "Cracked Mirror PS10 (KISS)", "Three Days Grace logo (2018)", "Three Days Grace logo (2024)", "Outsider arrows", "Transit of Venus", "Green Dragonzord Power Coin", "Pink Pterodactyl Power Coin", "Red Tyrannosaurus Power Coin", "White Tigerzord Power Coin", "Yellow Sabertooth Power Coin", "White Tigerzord", "Black Mastodon Power Coin", "Blue Triceratops Power Coin", "Cross", "Dove of peace", "Ichthys (fish)", "Crown of thorns", "The Lamb", "Open Bible", "Empty tomb",
    "Stocking", "Wreath", "Holly", "Mistletoe", "Gingerbread man", "Sleigh", "Reindeer", "Santa hat",
    "Race Track", "Canyon", "Ripples", "Dome", "Smoke Rings", "Double Helix", "Wormhole", "Lotus", "Trefoil Knot", "Square Tunnel", "Radar", "Spikes",
    "Cube", "Comet", "Jellyfish", "Crater", "Fission", "Tri-Lobe", "Seashell", "Flame", "Spotlight", "Pendulum", "Crown", "Bottle",
    "The Wall", "Three Blades", "Octagon Shield", "Eye", "Pyramid", "Spiral Staircase", "Raindrop", "Hourglass", "Goblet", "Spinning Top",
    "Lips", "Biplane", "Bobsleigh", "Wind Sock", "Avalanche", "Centrifuge", "Fountain", "Rainbow Arch", "Klein Bottle", "Dodecahedron", "Cogwheel", "Twisted Tower", "Cactus", "Gyroscope",
    "Gramophone Horn", "Thunderhead", "Leaf", "Barrel Wave", "Terraced Hill", "Asteroid", "Pulsar", "Flying Saucer", "Bellows", "Billowing Sail", "Speaker", "Scroll", "Wind Chimes", "Earthworm",
    "Yo-Yo", "Pagoda", "Manta Ray", "Crescent Moon", "Hot Air Balloon", "Folding Fan", "Pine Cone", "Iceberg", "Satellite", "Lighthouse", "Boomerang", "Tetrapod", "Box Kite", "Peak Ring", "Floating Sheet", "Curved Curtain", "Ring Trail", "Nested Domes", "Ribbon Fold", "Triplets", "Triple Helix", "Twisters", "Chevron", "Horizon", "Sound Drum", "Billow", "Drumhead", "Spiral Ribbon", "Crossed Sheets", "Arcade", "Annulus", "Ridge", "Echo Planes", "Wavy Field", "Flared Field", "Swing Field", "Hand Drawn", "Block Steps", "Mirror Field", "Veil", "Ramp", "Time Cone", "Ring Burst", "Whirlpool", "Quarter Pools", "Ring Modes", "Hex Tunnel", "Amphitheatre", "Sound Column", "Half Pipe", "Crest", "Rotating Arcs", "Twin Circles", "Four Into One", "Twisted Sheet", "Figure Eight", "Molten River", "Trefoil Rings", "Echo Valley", "Five Petals", "Zigzag Field", "Crossed Rings", "Corridor Walls", "Sine Lattice", "Leaning Rings", "Spire", "Edge Disc", "Wavy Hoop", "Pleats", "Steps Back", "Peak Field", "Saddle Ring", "Banded Globe", "Corkscrew", "Infinity Loop", "Lens", "Blade Fan", "Tri Tunnel", "Octagon Burst", "Bar Field", "Orbit Rings", "Star Rings", "Ring Funnel", "Ribbed Dome", "Floor And Ceiling", "Diamond Field", "Spiral Arms", "Arched Field", "Tilting Field", "Cross Field", "Meridians", "Cascade", "Ring Ladder", "Pebble Drop", "Twin Hills", "Wedge", "Fan Field", "Corner Walls", "Tent", "Dish", "Ellipse Spin", "Turning Squares", "Pentagon Tunnel", "Rose Rings", "Sawtooth Rings", "Wavy Cone", "Twin Spiral", "Ring Ridge", "Open Rings", "Square Tower", "Tri Column", "Accordion", "Fanned Planes", "Twin Discs", "Leaning Stack", "Interference", "Swirl", "Rope Ring", "Log Spiral", "Egg Crate", "Ripple Wall", "Spiral Ripples", "Ring Tiers", "Spiky Crown", "Spiked Band", "Three Cups", "Open Box", "Puff", "Bead String", "Leaning Tube", "Scalloped Bowl", "Spike Star", "Pinched Column", "Double Cone", "Ripple Tube", "Starfish", "Nested Squares", "Canopy", "Pinwheel", "Tile Field", "Orbiting Discs", "Lissajous", "Pringle", "Sheet Fall", "Half Cylinder", "Bowl Stack", "Fluted Column", "Wave Bowl", "Petal Cup", "Spun Column", "Ring Chain", "Bent Field", "Sound Ring Wall", "Quarter Dome", "W Wall", "Twin Bulb", "Pointed Oval", "Crossed Ovals", "Stacked Arcs", "Sawtooth Field", "Cardioid Rings", "Bell Ridge", "Twisted Band", "Spindle", "Plus Column", "Heptagon Tunnel", "Ripple Cone", "Terrace Rings", "Square Spiral", "Folded Sheet", "Tilted Rings", "Spiral Ramp", "Arc Fan", "Star Tunnel", "Ridge Disc", "Twisting Ribbon", "Twin Walls", "Bulging Column", "Cone Field", "Wavy Column", "Arch Row", "Diamond Tunnel", "Crescent", "Torn Globe", "Dimpled Globe", "Twisted Blade", "Square Frames", "Nested Triangles", "Spike Ball", "Ruff", "Space Curve", "Frilled Wall", "Crossed Bars", "Ray Burst", "Fringed Ring", "Side Cone", "Astroid", "Torn Tube", "Pointed Bulb", "Mirror Bars", "Bent Ribbon", "Twin Globes", "Flared Tube", "Rising Veil", "Hex Rings", "Cushion", "Pillar Ring", "Soft Cube", "Bow Tie", "Floating Tiles", "Drape", "Lobed Ring", "Twin Fans"],
  // Flow's usual shapes (the ones not a theme's own: vizflow.js pool's "basic"), by their numbers above: the visualiser
  // menu lists these under Flow (vizpick.js). check_vizpick.py checks it against Flow's own (its pool's usual shapes), so a new usual shape that's
  // left out of here fails there.
  flowUsual: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 73, 74, 75, 76, 77, 78, 79, 80, 162, 163, 164, 165, 205, 206, 207, 208, 209, 211, 212, 213, 214, 215, 216, 217, 218, 219, 220, 221, 222, 224, 225, 226, 227, 228, 229, 230, 231, 232, 233, 234, 235, 236, 237, 238, 239, 240, 241, 242, 243, 244, 245, 246, 247, 248, 249, 250, 251, 252, 254, 255, 256, 257, 258, 259, 260, 261, 262, 263, 264, 265, 266, 267, 268, 269, 270, 271, 272, 273, 274, 275, 276, 277, 278, 279, 280,
    281, 282, 283, 284, 285, 286, 287, 288, 289, 290, 291, 292, 293, 294, 295, 296, 297, 298, 299, 300, 301, 302, 303, 304, 305, 306, 307, 308, 309, 310, 311, 312, 313, 314, 315, 316, 317, 318, 319, 320, 321, 322, 323, 324, 325, 326, 327, 328, 329, 330, 331, 332, 333, 334, 335, 336, 337, 338, 339, 340, 341, 342, 343, 344, 345, 346, 347, 348, 349, 350, 351, 352, 353, 354, 355, 356, 357, 358, 359, 360, 361, 362, 363, 364, 365, 366, 367, 368, 369, 370, 371, 372, 373, 374, 375, 376, 377, 378, 379, 380, 381, 382, 383, 384, 385,
    386, 387, 388, 389, 390, 391, 392, 393, 394, 395, 396, 397, 398, 399, 400, 401, 402, 403, 404, 405, 406, 407,
    408, 409, 410, 411, 412, 413, 414, 415, 416, 417, 418, 419, 420, 421, 422, 423, 424, 425, 426, 427, 428, 429, 430, 431, 432, 433, 434, 435, 436, 437, 438, 439, 440, 441, 442, 443, 444, 445, 446, 447, 448, 449, 450, 451, 452, 453, 454, 455, 456, 457, 458, 459, 460, 461, 462, 463, 464, 465, 466, 467, 468, 469, 470, 471, 472, 473, 474, 475, 476, 477, 478, 479, 480, 481, 482, 483, 484, 485, 486, 487, 488, 489, 490, 491, 492, 493, 494, 495, 496, 497, 498, 499, 500, 501, 502, 503, 504, 505, 506, 507, 508, 509, 510, 511, 512],
  meshes: ["Landscape", "Tunnel", "Globe", "Ribbon", "Vortex", "Donut", "Coil", "Waterfall", "Möbius Strip", "Saddle", "Ocean", "Saturn", "Jupiter", "Black Hole", "Galaxy",
    "Race Track", "Canyon", "Ripples", "Dome", "Smoke Rings", "Double Helix", "Wormhole", "Lotus", "Trefoil Knot", "Square Tunnel", "Radar", "Spikes",
    "Cube", "Comet", "Jellyfish", "Crater", "Fission", "Tri-Lobe", "Seashell", "Flame", "Spotlight", "Pendulum", "Crown", "Bottle",
    "The Wall", "Three Blades", "Octagon Shield", "Eye", "Pyramid", "Spiral Staircase", "Raindrop", "Hourglass", "Goblet", "Spinning Top",
    "Lips", "Biplane", "Bobsleigh", "Wind Sock", "Avalanche", "Centrifuge", "Fountain", "Rainbow Arch", "Klein Bottle", "Dodecahedron", "Cogwheel", "Twisted Tower", "Cactus", "Gyroscope",
    "Gramophone Horn", "Thunderhead", "Leaf", "Barrel Wave", "Terraced Hill", "Asteroid", "Pulsar", "Flying Saucer", "Bellows", "Billowing Sail", "Speaker", "Scroll", "Wind Chimes", "Earthworm",
    "Yo-Yo", "Pagoda", "Manta Ray", "Crescent Moon", "Hot Air Balloon", "Folding Fan", "Pine Cone", "Iceberg", "Satellite", "Lighthouse", "Boomerang", "Tetrapod", "Box Kite", "Peak Ring", "Floating Sheet", "Curved Curtain", "Ring Trail", "Nested Domes", "Ribbon Fold", "Triplets", "Triple Helix", "Twisters", "Chevron", "Horizon", "Sound Drum", "Billow", "Drumhead", "Spiral Ribbon", "Crossed Sheets", "Arcade", "Annulus", "Ridge", "Echo Planes", "Wavy Field", "Flared Field", "Swing Field", "Hand Drawn", "Block Steps", "Mirror Field", "Veil", "Ramp", "Time Cone", "Ring Burst", "Whirlpool", "Quarter Pools", "Ring Modes", "Hex Tunnel", "Amphitheatre", "Sound Column", "Half Pipe", "Crest", "Rotating Arcs", "Twin Circles", "Four Into One", "Twisted Sheet", "Figure Eight", "Molten River", "Trefoil Rings", "Echo Valley", "Five Petals", "Zigzag Field", "Crossed Rings", "Corridor Walls", "Sine Lattice", "Leaning Rings", "Spire", "Edge Disc", "Wavy Hoop", "Pleats", "Steps Back", "Peak Field", "Saddle Ring", "Banded Globe", "Corkscrew", "Infinity Loop", "Lens", "Blade Fan", "Tri Tunnel", "Octagon Burst", "Bar Field", "Orbit Rings", "Star Rings", "Ring Funnel", "Ribbed Dome", "Floor And Ceiling", "Diamond Field", "Spiral Arms", "Arched Field", "Tilting Field", "Cross Field", "Meridians", "Cascade", "Ring Ladder", "Pebble Drop", "Twin Hills", "Wedge", "Fan Field", "Corner Walls", "Tent", "Dish", "Ellipse Spin", "Turning Squares", "Pentagon Tunnel", "Rose Rings", "Sawtooth Rings", "Wavy Cone", "Twin Spiral", "Ring Ridge", "Open Rings", "Square Tower", "Tri Column", "Accordion", "Fanned Planes", "Twin Discs", "Leaning Stack", "Interference", "Swirl", "Rope Ring", "Log Spiral", "Egg Crate", "Ripple Wall", "Spiral Ripples", "Ring Tiers", "Spiky Crown", "Spiked Band", "Three Cups", "Open Box", "Puff", "Bead String", "Leaning Tube", "Scalloped Bowl", "Spike Star", "Pinched Column", "Double Cone", "Ripple Tube", "Starfish", "Nested Squares", "Canopy", "Pinwheel", "Tile Field", "Orbiting Discs", "Lissajous", "Pringle", "Sheet Fall", "Half Cylinder", "Bowl Stack", "Fluted Column", "Wave Bowl", "Petal Cup", "Spun Column", "Ring Chain", "Bent Field", "Sound Ring Wall", "Quarter Dome", "W Wall", "Twin Bulb", "Pointed Oval", "Crossed Ovals", "Stacked Arcs", "Sawtooth Field", "Cardioid Rings", "Bell Ridge", "Twisted Band", "Spindle", "Plus Column", "Heptagon Tunnel", "Ripple Cone", "Terrace Rings", "Square Spiral", "Folded Sheet", "Tilted Rings", "Spiral Ramp", "Arc Fan", "Star Tunnel", "Ridge Disc", "Twisting Ribbon", "Twin Walls", "Bulging Column", "Cone Field", "Wavy Column", "Arch Row", "Diamond Tunnel", "Crescent", "Torn Globe", "Dimpled Globe", "Twisted Blade", "Square Frames", "Nested Triangles", "Spike Ball", "Ruff", "Space Curve", "Frilled Wall", "Crossed Bars", "Ray Burst", "Fringed Ring", "Side Cone", "Astroid", "Torn Tube", "Pointed Bulb", "Mirror Bars", "Bent Ribbon", "Twin Globes", "Flared Tube", "Rising Veil", "Hex Rings", "Cushion", "Pillar Ring", "Soft Cube", "Bow Tie", "Floating Tiles", "Drape", "Lobed Ring", "Twin Fans"],
  hues: [["Red", 0], ["Orange", 0.07], ["Yellow", 0.15], ["Green", 0.33], ["Cyan", 0.5], ["Blue", 0.62], ["Purple", 0.75], ["Pink", 0.88]],
};
// Each theme's own shapes in Flow and Waves (2026-12-01: the visualiser menu lists them under each visualiser, by theme,
// to pick one; vizpick.js): Flow's by their place in VIZ_NAMES.shapes, Waves' by their place in its own list (vizmesh.js
// SHAPES; named in VIZ_NAMES.waveShapes). The same as vizflow.js THEME_SHAPES and vizmesh.js THEME_MESH, which they're made
// from; tests/check_vizpick.js holds them to it.
const VIZ_THEME_SHAPES = {
  flow: {
    christmas: [10, 11, 12, 13, 14, 36, 37, 38, 39, 40, 197, 198, 199, 200, 201, 202, 203, 204], halloween: [15, 16, 17], easter: [18, 19, 1], australia: [20, 21, 11],
    july4: [11, 22, 23], newyear: [24, 23, 11], dotd: [25, 26], christian: [191, 192, 193, 194, 195, 196],
    dbz: [27, 28, 9, 66, 67, 68, 70, 167],
    rangers: [29, 30, 9, 118, 119, 176, 177, 178, 179, 180, 181, 182, 183, 184, 185, 186, 187, 188, 189, 190],
    zelda: [31, 32, 33, 34, 35, 81, 82, 83, 223], mario: [84, 85, 86, 87, 88, 89, 90, 91, 92, 144], topgun: [93, 94, 95],
    pokemon: [96, 97], sonic: [98, 99], doom: [160, 161, 100, 101], starwars: [102, 103, 104], metallica: [105, 97, 116],
    pinkfloyd: [106, 107, 115], acdc: [97, 108, 117], foofighters: [120, 121, 75], shootingstars: [122, 123, 11],
    cnc: [124, 125, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 210, 253], valentine: [109, 110, 107], stpatricks: [111, 112],
    anzac: [113, 114], kiss: [41, 42, 43, 44, 168, 54, 169, 170, 171],
    linkinpark: [45, 46, 48, 52, 53, 138, 139, 140, 141, 142, 143, 166], bfmv: [159, 49, 50, 51],
    deftones: [55, 56, 58, 59, 137, 145, 154], tdg: [155, 156, 157, 172, 173, 174, 175],
    everlong64: [120, 158, 75, 84, 85, 86, 87, 88, 89, 90, 91, 92, 144], marvel: [146, 147, 148, 149, 150, 151, 152, 153],
    disturbed: [57, 60], ssp: [61, 62, 63], sims: [64, 65], halo: [71, 72, 0] },
  waves: {
    christmas: [5, 6, 7, 8, 9, 10, 11, 12, 49, 184, 185, 186, 187, 188, 189, 190, 191], kiss: [13, 14, 15, 16, 161, 24, 51, 162, 163, 164],
    linkinpark: [17, 18, 19, 23, 52, 120, 121, 122, 123, 124], deftones: [119, 26, 28, 126, 137],
    tdg: [138, 139, 140, 165, 166, 167, 168], everlong64: [102, 141, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 96, 97, 99, 125],
    marvel: [127, 128, 129, 133, 135, 136], disturbed: [27, 30, 53], bfmv: [143, 20, 21, 22, 50], ssp: [31, 32, 33, 54, 86, 87],
    sims: [46, 35], dbz: [37, 38, 39, 42, 160], halo: [40], zelda: [43, 44, 55, 56, 36, 41, 57],
    mario: [58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 96, 97, 99, 125], topgun: [68, 69, 82], pokemon: [70, 71], sonic: [72, 73],
    doom: [145, 146, 0, 98, 101, 147, 148, 149], starwars: [75, 76], metallica: [77, 71, 84], pinkfloyd: [78, 83],
    acdc: [71, 10, 85], foofighters: [102, 103], shootingstars: [104, 105],
    cnc: [106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118], rangers: [88, 71, 169, 170, 171, 172, 173, 175, 176],
    valentine: [79], stpatricks: [80], anzac: [81], halloween: [47, 1, 4], easter: [48, 2, 0],
    christian: [177, 178, 179, 180, 181, 182, 183] },
};
// Waves' usual shapes, by their place in its list (vizmesh.js USUAL), in VIZ_NAMES.meshes' order
const VIZ_MESH_USUAL = [0, 1, 2, 3, 4, 150, 151, 152, 153, 154, 155, 156, 157, 158, 159, 192, 193, 194, 195, 196, 197, 198, 199, 200, 201, 202, 203, 204, 205, 206, 207, 208, 209, 210, 211, 212, 213, 214, 215, 216, 217, 218, 219, 220, 221, 222, 223, 224, 225, 226, 227, 228, 229, 230, 231, 232, 233, 234, 235, 236, 237, 238, 239, 240, 241, 242, 243, 244, 245, 246, 247, 248, 249, 250, 251, 252, 253, 254, 255, 256, 257, 258, 259, 260, 261, 262, 263, 264, 265, 266, 267, 268, 269, 270, 271, 272, 273, 274, 275, 276, 277, 278, 279, 280, 281, 282, 283, 284, 285, 286, 287, 288, 289, 290, 291, 292, 293, 294, 295, 296, 297, 298, 299, 300, 301, 302, 303, 304, 305, 306, 307, 308, 309, 310, 311, 312, 313, 314, 315, 316, 317, 318, 319, 320, 321, 322, 323, 324, 325, 326, 327, 328, 329, 330, 331, 332, 333, 334, 335, 336, 337, 338, 339, 340, 341, 342, 343, 344, 345, 346, 347, 348, 349, 350, 351, 352, 353, 354, 355, 356, 357, 358, 359, 360, 361, 362, 363, 364, 365, 366, 367, 368, 369, 370, 371, 372, 373, 374, 375, 376, 377, 378, 379, 380, 381, 382, 383, 384, 385, 386, 387, 388, 389, 390, 391, 392, 393, 394, 395, 396, 397, 398, 399, 400, 401, 402, 403, 404, 405, 406, 407, 408, 409, 410, 411, 412, 413, 414, 415, 416, 417, 418, 419, 420, 421, 422, 423, 424, 425, 426, 427, 428, 429, 430, 431, 432, 433, 434, 435, 436, 437, 438, 439, 440, 441, 442, 443, 444, 445, 446, 447, 448, 449, 450, 451, 452, 453, 454, 455, 456, 457, 458, 459, 460, 461, 462, 463, 464, 465, 466];
// Waves held to one of its theme shapes: its Shape setting is VIZ_MESH_HELD + its place (the usual ones: 0 to 89, far under it)
const VIZ_MESH_HELD = 1000;
// Full screen's song info (the corner: its cover, title, artist and album). mode (VizCfg.c.fullInfo): "always" on
// screen (Always Show); "start" for a while (secs: VizCfg.c.fullInfoFor) as each song starts and as full screen
// opens (Show At Start Of New Song); "hide" not (Always Hide). A tap always shows it for that while (in Always Show
// it's there anyway); in viz.js the next tap puts it away with everything else, whatever the setting (toggleAll). until: when the while ends (ms, as now); after ev ("enter" going full screen, "song" a new
// song, "tap"), the new until. Shown: vizInfoShown. (viz.js; tvviz.js, where the remote's OK is the tap)
function vizInfoUntil(until, ev, mode, now, secs) {
  if (mode !== "start" && mode !== "hide") return 0;
  const ms = Math.max(1, Math.min(30, +secs || 5)) * 1000;
  if (ev === "tap" || (mode === "start" && (ev === "enter" || ev === "song"))) return now + ms;
  return ev === "enter" ? 0 : until;
}
function vizInfoShown(until, mode, now) { return (mode !== "start" && mode !== "hide") || now < until; }
// Flow's song title and cover, one frame on: s = { stage: 0 done, 1 waiting, 2 coming in, 3 held, 4 going;
// waited, held (seconds), melt (1 apart .. 0 whole) }. Each stage runs from where it is, so a setting changed
// part way carries on smoothly, and one that's finished stays finished. wait 0..30 s, fade 0..6 s each way, and
// hold 0.5..30 s in between: they follow one another, so a fade can't outlast the time on screen.
function vizSongStep(s, dt, fade, hold, wait) {
  wait = Math.max(0, Math.min(30, +wait || 0));
  fade = Math.max(0, Math.min(6, +fade || 0));
  hold = Math.max(0.5, Math.min(30, +hold || 0));
  let left = dt;
  while (left > 0 && s.stage) {
    if (s.stage === 1) {
      const u = Math.min(left, Math.max(0, wait - s.waited)); s.waited += u; left -= u;
      if (s.waited >= wait - 1e-9) s.stage = 2;
    } else if (s.stage === 2) {
      if (fade > 0) { const u = Math.min(left, s.melt * fade); s.melt -= u / fade; left -= u; } else s.melt = 0;
      if (s.melt <= 1e-9) { s.melt = 0; s.held = 0; s.stage = 3; }
    } else if (s.stage === 3) {
      const u = Math.min(left, Math.max(0, hold - s.held)); s.held += u; left -= u;
      if (s.held >= hold - 1e-9) s.stage = 4;
    } else {
      if (fade > 0) { const u = Math.min(left, (1 - s.melt) * fade); s.melt += u / fade; left -= u; } else s.melt = 1;
      if (s.melt >= 1 - 1e-9) { s.melt = 1; s.stage = 0; }
    }
  }
  return s;
}
// Flow's title and cover come in, and go the same way, with an effect picked at random each song from those switched on
// (Settings › Visualisers › Flow): [setting, number in vizflow.js's shader, name]. None on: Melt. Reduced motion
// (the phone's or computer's setting): a plain fade (6), nothing moving.
const VIZ_SONG_FX = [["fxMelt", 0, "Melt"], ["fxAsh", 1, "Ash"], ["fxGlitch", 2, "Digital Glitch"], ["fxBurn", 3, "Burn"], ["fxStatic", 4, "TV Static"],
  ["fxShatter", 7, "Shatter"], ["fxFold", 8, "Fold"], ["fxSwell", 9, "Swell"], ["fxUnfurl", 10, "Unfurl"],   // (7-10: 2026-12-10)
  ["fxSquares", 11, "Square Shatter"], ["fxBeam", 12, "Beam"], ["fxFlare", 13, "Flare"]];
// one of them (its number), not the one before (was) if there's another to pick; rnd 0..1 (Math.random)
function vizSongFx(F, was, rnd, still) {
  if (still) return 6;
  var on = [];
  for (var i = 0; i < VIZ_SONG_FX.length; i++) if (F[VIZ_SONG_FX[i][0]] !== false) on.push(VIZ_SONG_FX[i][1]);
  if (!on.length) return 0;
  if (on.length > 1 && on.indexOf(was) >= 0) on.splice(on.indexOf(was), 1);
  return on[Math.min(on.length - 1, Math.floor(rnd * on.length))];
}
// Flow's title and cover, once each play of a song (2026-11-25): not again when the app comes back from the
// background, the page is reloaded, or the visualiser's switched away and back to Flow. rec (kept on the device,
// ppe.flowSeen): the play last drawn {key, play, page, pos, at, shown}; cur, now: {key (the song), play (the player's
// number for each play, or null: the Android app's player has none), page (this page load's), pos (seconds into the
// song), now (ms)}. The same play: the same song, drawn within 6 h, and on this page the same play number; else (a
// reload, or no numbers) not gone back to its start (a replay, or Repeat One). Returns rec carried on, or a new one
// (shown false) for a new play. Shown: set once its title or cover has come in on screen (viz.js, tvviz.js).
function vizPlayNext(rec, cur) {
  var same = !!rec && !!cur.key && rec.key === cur.key && cur.now - rec.at < 6 * 3600e3 && cur.now >= rec.at - 60e3 &&
    (rec.page === cur.page && rec.play != null && cur.play != null ? rec.play === cur.play : !(cur.pos < 5 && rec.pos > cur.pos + 5));
  if (!same) return { key: cur.key, play: cur.play, page: cur.page, pos: cur.pos, at: cur.now, shown: false };
  rec.play = cur.play; rec.page = cur.page; rec.pos = cur.pos; rec.at = cur.now;
  return rec;
}
// How real each of Flow's usual shapes looks (2026-12-20, the user's: "flow has too many real world objects"; Settings > Flow
// > Real-World Objects, Patterns And Solids): 0 abstract (lines and curves drawn from the music), 1 a figure (solids, patterns, diagrams), 2 a thing
// out of the real world. By their numbers in VIZ_NAMES.shapes; one in neither list is a figure, so a new shape counts as
// one till it's put in a list. The particles the same (VIZ_NAMES.parts): the fern, birds, splatter, sea
// surface, planets and the moon and sun are things; the solids, Sierpinski's triangle, the typhoon, the crosshairs and the
// DNA string figures; the rest streaks, dots and rings. All of them can still be picked, ticked or held
const VIZ_FLOW_ABSTRACT = [0, 1, 2, 3, 4, 5, 6, 7, 73, 74, 79, 206, 209, 215, 218, 224, 225, 231, 233, 235, 237, 238, 239, 246, 248, 250, 252, 254, 270, 274, 346,
  386, 387, 388, 389, 390, 391, 392, 393, 394, 395, 396, 397, 398, 399, 400, 401, 402, 403, 404, 405, 406, 407,
  408, 409, 410, 411, 412, 413, 414, 415, 416, 417, 418, 419, 420, 421, 422, 423, 424, 425, 426, 427, 428, 429, 430, 431, 432, 433, 434, 435, 436, 437, 438, 439, 440, 441, 442, 443, 444, 445, 446, 447, 448, 449, 450, 451, 452, 453, 454, 455, 456, 457, 458, 459, 460, 461, 462, 463, 464, 465, 466, 467, 468, 469, 470, 471, 472, 473, 474, 475, 476, 477, 478, 479, 480, 481, 482, 483, 484, 485, 486, 487, 488, 489, 490, 491, 492, 493, 494, 495, 496, 497, 498, 499, 500, 501, 502, 503, 504, 505, 506, 507, 508, 509, 510, 511, 512];
const VIZ_FLOW_THINGS = [162, 163, 164, 165, 205, 208, 211, 217, 220, 222, 232, 234, 242, 243, 247, 249, 262, 266, 267, 269, 271, 272, 276, 277, 279, 280, 295, 296, 301, 302, 303, 304, 305, 306, 307, 308, 309, 310, 311, 312, 313, 315, 319, 322, 323, 324, 328, 329, 330, 331, 332, 333, 334, 335, 336, 337, 338, 339, 340, 342, 343, 345, 350, 351, 353, 354, 358, 359, 361, 362, 363, 364, 365, 366, 367, 369, 370, 371, 372, 373, 377, 379, 381, 382, 383, 384, 385];
// Waves' usual shapes that are things out of the real world (2026-12-21; Settings > Waves > Real-World Objects), by their
// place in VIZ_MESH_USUAL (VIZ_NAMES.meshes' order): the planets, jellyfish, spotlight, pendulum, crown,
// bottle, eye, goblet, spinning top, lips, biplane, bobsleigh, wind sock, centrifuge, fountain, cogwheel, cactus,
// gyroscope, gramophone horn, leaf, flying saucer, bellows, sail, speaker, scroll, wind chimes, earthworm, yo-yo, pagoda,
// manta ray, hot air balloon, folding fan, pine cone, satellite, lighthouse, boomerang, tetrapod and box kite. The rest
// (landscapes, tunnels, the race track, radar, rings, knots, spirals, domes, solids, the comet, the galaxy...) are drawn
// from the music (the race track and radar lead two of its Styles, as WhiteCap's own road and club looks)
const VIZ_MESH_THINGS = [11, 12, 29, 35, 36, 37, 38, 42, 47, 48, 49, 50, 51, 52, 54, 55, 59, 61, 62, 63, 65, 70, 71, 72, 73, 74, 75, 76, 77,
  78, 79, 81, 82, 83, 85, 86, 87, 88, 89];
const VIZ_FLOW_OFTEN = [["even", "As Often As The Rest"], ["less", "Less Often"], ["rare", "Rarely"], ["none", "Never"]];
const VIZ_FLOW_THEMED = [["usual", "As Theme Shapes Says"], ["some", "Now And Then"], ["colours", "Colours Only"]];
function vizFlowKind(i) { return VIZ_FLOW_ABSTRACT.indexOf(i) >= 0 ? 0 : VIZ_FLOW_THINGS.indexOf(i) >= 0 ? 2 : 1; }
function vizFlowPartKind(i) { return [6, 9, 12, 17, 18, 19].indexOf(i) >= 0 ? 2 : [4, 7, 16, 22, 24, 25].indexOf(i) >= 0 ? 1 : 0; }
// The visualisers with a list ticked in the visualiser menu to take turns with (2026-12-02, the user's), and how many
// lists each can have saved
const VIZ_POOLED = ["flow", "waves", "storm", "vapor", "psalm"];
const VIZ_SAVED_MAX = 20;
// Picture Duration's and Scene Duration's choices, in seconds (3 minutes the usual)
const VIZ_TURN_FOR = [[30, "30 Seconds"], [60, "1 Minute"], [120, "2 Minutes"], [180, "3 Minutes"], [300, "5 Minutes"], [600, "10 Minutes"], [900, "15 Minutes"], [1800, "30 Minutes"]];
// A visualiser's ticked list, those of them that can show (ok), when two or more are ticked: null otherwise (none
// ticked, or one, held by its own setting as ever)
// (audit 4 Dec: two or more ticked and only one of them can show now - The Cross and one other, with Christian
// Visualisers And Themes off - is that one alone. It was null, which every visualiser reads as "all of them take turns")
function vizPool(C, ok) {
  const all = C && Array.isArray(C.pool) ? C.pool.filter((x, i, a) => a.indexOf(x) === i) : [];
  const l = ok ? all.filter((x) => ok(x)) : all;
  return all.length >= 2 && l.length >= 1 ? l : null;
}
// One just ticked, to go to at once: what the list's gained since the last time asked (st: kept between frames; the
// first time, nothing); null if nothing
function vizPoolNew(st, list) {
  const k = list ? list.join(",") : "", first = st.k === undefined, was = st.l || [];
  if (k === st.k) return null;
  st.k = k; st.l = list ? list.slice() : [];
  if (first || !list) return null;
  const add = list.filter((x) => was.indexOf(x) < 0);
  return add.length ? add[add.length - 1] : null;
}
// One shown now from the visualiser menu without ticking it (2026-12-03, the user's: a name tapped shows it, its box
// ticks): asked here (v: the visualiser, key: its setting's value, as the menu's ticks), taken once by that visualiser
// when it next draws (made then, if it wasn't up). It stays a turn while they take turns, then on with them; held (one
// picked), till something else is. vizVisitSig: what it's shown over, the setting and ticked list (a change ends it)
const VizVisit = (() => {
  const asked = {};
  return { ask: (v, key) => { asked[v] = key; }, take: (v) => { if (!(v in asked)) return undefined; const k = asked[v]; delete asked[v]; return k; } };
})();
// Seconds each picture or scene shows while they take turns: C.turnFor (Thunderstorm's Picture Duration, Vaporwave's
// and Psalms' Scene Duration, 2026-12-03, the user's), else usual
function vizTurnFor(C, usual) { const s = C && +C.turnFor; return s >= 10 && s <= 3600 ? s : usual; }
// Taking turns shuffled (C.shuffle, Shuffle, on unless turned off; Thunderstorm, Vaporwave, Psalms; 2026-12-03, the
// user's): rather than the list over and over, each once in a random order, a new order each round, never the same one
// twice running. vizTurnNext: the next after cur, from list (st: kept between frames; asked every frame, the same answer
// till cur changes; one picked but stepped past keeps its place for its turn)
const VIZ_SHUFFLED = ["storm", "vapor", "psalm"];
function vizShuffleOn(C) { return !C || C.shuffle !== false; }
function vizTurnNext(st, list, cur) {
  const n = list ? list.length : 0;
  if (!n) return cur;
  if (n === 1) return list[0];
  const key = list.join(","), has = (x) => list.indexOf(x) >= 0, same = st.key === key;
  if (same && st.from === cur && st.next !== undefined && st.next !== cur && has(st.next)) return st.next;
  let bag = same && Array.isArray(st.bag) ? st.bag : [];
  if (same && st.next !== undefined && st.next !== cur) bag = [st.next].concat(bag);   // (picked, not shown: still its turn)
  bag = bag.filter((x, i, a) => has(x) && x !== cur && a.indexOf(x) === i);
  if (!bag.length) {
    bag = list.filter((x) => x !== cur);
    for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
  }
  st.key = key; st.from = cur; st.next = bag.shift(); st.bag = bag;
  return st.next;
}
function vizVisitSig(C, k) { return C ? String(C[k]) + "|" + (Array.isArray(C.pool) ? C.pool.join(",") : "") : ""; }
const VizCfg = (() => {
  const copy = (o) => JSON.parse(JSON.stringify(o));
  const c = copy(VIZ_DEFAULTS);
  // (the visualisers whose Saved Lists keep a look too, by name: Flow's and Waves', 2026-12-10)
  const LOOKED = VIZ_POOLED.filter((v) => VIZ_DEFAULTS[v].looks && typeof VIZ_DEFAULTS[v].looks === "object");
  // settings s over these: only what's known, and of the right kind
  const merge = (s) => {
    if (!s || typeof s !== "object") return;
    for (const k of Object.keys(c)) {
      if (typeof c[k] === "object") {
        if (s[k] && typeof s[k] === "object") for (const f of Object.keys(c[k])) if (typeof s[k][f] === typeof c[k][f]) c[k][f] = s[k][f];
      } else if (typeof s[k] === typeof c[k]) c[k] = s[k];
    }
    if (["always", "start", "hide"].indexOf(c.fullInfo) < 0) c.fullInfo = "always";
    c.words = String(c.words).slice(0, 40); if (!(c.gain >= 0.4 && c.gain <= 2.5)) c.gain = 1;   // (ada94ac kept its default "song", on screen till tapped, on every device: that's Always Show)
    if (!(c.fullInfoFor >= 1 && c.fullInfoFor <= 30)) c.fullInfoFor = 5;
    if (s.bars && s.bars.colour === "rainbow" && !s.bars.effect) c.bars.effect = "wave";   // (rainbow bars used to turn)
    // (the fun themes were "always" or "off": off now means while their music plays, once)
    if (c.flow.things === "usual") c.flow.things = "rare";
    if (c.flow.figures === "usual") c.flow.figures = "even";
    if (!(s.colV >= 2)) {                // (the old usual colours: By The Theme now, so a theme's colours still show)
      for (const v of Object.keys(VIZ_COLOUR_USUAL)) if (s[v] && s[v].colour === VIZ_COLOUR_USUAL[v]) c[v].colour = "theme:" + VIZ_COLOUR_USUAL[v];
      if (s.waves && s.waves.palette === "hues") c.waves.palette = "theme";
    }
    if (s.storm && s.storm.pic === "night" && !(s.storm.picV >= 2)) c.storm.pic = "theme";   // (the old usual: By The Theme now, so a theme's pictures show)
    if (s.themes && !(s.themesV >= 2)) for (const id of ["dbz", "rangers", "zelda"]) if (s.themes[id] === "off") c.themes[id] = "band";
    // (Theme Shapes, one setting since 2026-12-11: from Flow's own, else Waves', else the Theme Shapes switch's Off)
    if (typeof s.themeShapes !== "string") { const o = [s.flow, s.waves].map((x) => x && x.xmasShapes).find((x) => x === "mixed" || x === "off"); if (o) c.themeShapes = o; }
    if (c.themeUse.shapes === false) { c.themeShapes = "off"; c.themeUse.shapes = true; }
    if (["only", "mixed", "off"].indexOf(c.themeShapes) < 0) c.themeShapes = "only";
    if (!s.themes && ((s.waves && s.waves.christmas === true) || (s.flow && s.flow.christmas === true))) c.themes.christmas = "always";   // (Christmas used to be Flow's and Waves' own switches)
    tidy();
  };
  const tidy = () => {
    for (const v of VIZ_POOLED) {          // (the ticked lists, and those saved: lists of values, and names to them)
      const o = c[v], ok = (l) => Array.isArray(l) ? l.filter((x) => typeof x === "number" || typeof x === "string").slice(0, 1000) : [];   // (500: Flow had 386 shapes, 2026-12-12; 1000 when it went past 500, 2026-12-22: auth.py MAX_VIZ_LIST)
      o.pool = ok(o.pool);
      const sv = o.saved && typeof o.saved === "object" && !Array.isArray(o.saved) ? o.saved : {};
      o.saved = {};
      for (const n of Object.keys(sv).slice(0, VIZ_SAVED_MAX)) if (Array.isArray(sv[n]) && n.length <= 40) o.saved[n] = ok(sv[n]);
      // (Flow's and Waves' Saved Lists' looks, by the same names (audit 11 Dec): only those whose list is still kept,
      // each a short list of plain values as it was saved (a bad one dropped whole, not shifted), so a look whose list was
      // deleted on another device doesn't stay for good)
      if (!LOOKED.includes(v)) continue;
      const lk = o.looks && typeof o.looks === "object" && !Array.isArray(o.looks) ? o.looks : {};
      o.looks = {};
      for (const n of Object.keys(lk)) if (n in o.saved && Array.isArray(lk[n]) && lk[n].length <= 20 && lk[n].every((x) => typeof x === "number" || typeof x === "string")) o.looks[n] = lk[n];
    }
  };
  let had = false;                     // (settings were kept on this device)
  try { const s = localStorage.getItem("ppe.vizSet"); if (s) { had = true; merge(JSON.parse(s)); } } catch (e) {}
  const keep = () => { try { localStorage.setItem("ppe.vizSet", JSON.stringify(c)); } catch (e) {} };
  // (audit 4 Dec) The lists saved in the visualiser menu (flow.saved and the rest, by name) and Thunderstorm's framings
  // (storm.frame, by picture and screen shape) are things the person made, on whichever device, so they go by key, not
  // as one value: a device that had been open all day sent its whole older copy with any change and wiped a list
  // saved on the phone since. base: each of them as StormAmp last had it, as far as this device knows. What differs
  // from base was changed here and isn't sent yet (mine); everything else follows StormAmp's copy, which is read
  // again just before each save (fromServer). So a list saved or deleted elsewhere arrives, and one saved or deleted
  // here is kept. The other settings are single values still: the last device to change one wins.
  // (audit 11 Dec: Flow's and Waves' looks too, kept by the same names as their Saved Lists: they were sent whole, so a
  // device open since before wiped a look saved on the phone and left its name without it)
  const MAPS = VIZ_POOLED.map((v) => [v, "saved"]).concat([["storm", "frame"]], LOOKED.map((v) => [v, "looks"]));
  const isMap = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  const mapAt = (o, m) => (isMap(o) && isMap(o[m[0]]) && isMap(o[m[0]][m[1]]) ? o[m[0]][m[1]] : {});
  const snap = (o) => MAPS.map((m) => copy(mapAt(o, m)));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const mine = () => {
    const out = [];
    MAPS.forEach((m, i) => {
      const now = mapAt(c, m), was = base[i];
      for (const k of Object.keys(now)) if (!(k in was) || !same(was[k], now[k])) out.push([i, k, copy(now[k])]);
      for (const k of Object.keys(was)) if (!(k in now)) out.push([i, k]);
    });
    return out;
  };
  const put = (changes) => {
    for (const x of changes) {
      const m = MAPS[x[0]];
      if (!isMap(c[m[0]][m[1]])) c[m[0]][m[1]] = {};
      if (x.length > 2) c[m[0]][m[1]][x[1]] = x[2]; else delete c[m[0]][m[1]][x[1]];
    }
    if (changes.length) tidy();
  };
  // StormAmp's copy of them (s: its "viz") taken, with what was changed here and not sent yet put back over it; true
  // if that changed anything here. (One it doesn't have at all - a copy from before there were framings - is left.)
  const fromServer = (s) => {
    if (!isMap(s)) return false;
    const changes = mine(), before = JSON.stringify(snap(c));
    for (const m of MAPS) if (isMap(s[m[0]]) && isMap(s[m[0]][m[1]])) c[m[0]][m[1]] = copy(s[m[0]][m[1]]);
    tidy();
    base = snap(c);
    put(changes);
    return JSON.stringify(snap(c)) !== before;
  };
  let base = snap(c), dirty = false;   // (dirty: something changed here that StormAmp hasn't taken yet)
  // They're the person's, on the server (/api/prefs "viz": every device they use, the TVs
  // too), and kept on the device as well (for before that's come, and offline). A change goes
  // to the server a moment after the last one (a slider sends many).
  let push = 0;
  const subs = [];                     // (told of every change: viz.js, tvviz.js; Visualisers To Show)
  const told = () => { for (const f of subs) { try { f(); } catch (e) {} } };
  // (audit 4 Dec: any save StormAmp turns down is said, not only "storage is full": a refused one was silent, and the
  // next settings read then put StormAmp's older copy back. Not more than once in 20 s: a slider sends many. No answer
  // at all (offline) isn't a refusal: app.js keeps it for later; and signed out says so itself)
  let saidAt = 0;
  const refused = (e) => {
    const m = (e && e.message) || "", full = /storage is full/.test(m);
    if (typeof toast !== "function" || !(full || (e && e.status && e.status !== 401)) || Date.now() - saidAt < 20000) return;
    saidAt = Date.now();
    toast(full ? "Visualiser choice not kept: " + m : "Visualiser settings not saved to StormAmp: " + m, 6000);
  };
  const save = () => {
    dirty = true;
    keep();
    told();
    clearTimeout(push);
    push = setTimeout(() => {
      push = 0;
      if (typeof savePref !== "function" && typeof api !== "function") return;
      const send = () => (typeof savePref === "function" ? savePref({ viz: c }) : api("/api/prefs", { viz: c }));   // (offline: kept, sent once it's back: app.js)
      // (StormAmp's copy read again first, for what other devices saved since: fromServer. Offline, or no answer: sent as it is)
      const away = typeof S !== "undefined" && !!S && S.offline === true;
      const fresh = typeof api !== "function" || away ? Promise.resolve(null) : Promise.resolve().then(() => api("/api/prefs")).catch(() => null);
      fresh.then((p) => {
        if (p && fromServer(p.viz)) { keep(); told(); }
        const sent = snap(c);
        return Promise.resolve().then(send).then((r) => {
          if (r === null) return;                  // (kept for later, not there yet)
          base = sent;
          if (!push) dirty = false;
        });
      }).catch(refused);
    }, 800);
  };
  // the person's settings from the server (their prefs' "viz"); none there yet: this device's sent up
  // (a list or framing changed here and not sent yet stays over them: mine)
  const take = (s) => {
    if (s && typeof s === "object") { const changes = dirty ? mine() : []; merge(s); base = snap(c); put(changes); keep(); told(); } else if (had) save();
  };
  const reset = () => {                // (who sees the Christian ones, and the lists saved in the menu: not a look, kept)
    const d = copy(VIZ_DEFAULTS), holy = c.christian, kept = {}, looks = {};
    for (const v of VIZ_POOLED) kept[v] = c[v].saved;
    for (const v of LOOKED) looks[v] = c[v].looks;   // (and Flow's and Waves' Saved Lists' looks with them: audit 11 Dec)
    for (const k of Object.keys(d)) c[k] = d[k];
    c.christian = holy;
    for (const v of VIZ_POOLED) c[v].saved = kept[v];
    for (const v of LOOKED) c[v].looks = looks[v];
    save();
  };
  // seconds till the next change (lo..hi: the automatic range)
  const every = (lo, hi) => (c.every < 0 ? Infinity : c.every > 0 ? c.every : lo + Math.random() * (hi - lo));
  return { c, save, reset, every, take, onChange: (f) => { subs.push(f); } };
})();

// ("html": just the page's HTML, for the visualiser menu's Settings rows (vizPickSettings, 2026-12-10, the user's: the
// drop-downs here in the menu too, one list for both); else the window itself, opened)
function vizSettings(only) {
  const c = VizCfg.c;
  let themeNow = () => {};
  const row = (title, desc, control, tag = "div") =>
    `<${tag} class="set-row"><span class="set-text"><b>${title}</b>${desc ? `<small>${desc}</small>` : ""}</span>${control}</${tag}>`;
  const sw = (key) => `<input type="checkbox" class="switch" data-k="${key}">`;
  const sel = (key, opts) => `<select data-k="${key}">${opts.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select>`;
  const COLOUR_SAYS = "By The Theme: the theme's colours while one's on. One picked always shows, whatever theme is on.";
  // (the colours A to Z past the first rows, as in the visualiser menu: 2026-12-02, the user's)
  const abc = (opts, keep) => opts.slice(0, keep).concat(opts.slice(keep).sort((a, b) => String(a[1]).localeCompare(String(b[1]), undefined, { numeric: true, sensitivity: "base" })));
  const pal = (key) => sel(key, abc([["theme:" + VIZ_COLOUR_USUAL[key.split(".")[0]], "By The Theme"]].concat(VIZ_PALETTES.map(([v, l]) => [v, l])), 1));
  // (Waves' theme shapes after its usual ones, "KISS: Demon", each once: VIZ_MESH_HELD + its place, 2026-12-01)
  const meshThemed = () => {
    const seen = {}, out = [];
    for (const th of typeof VIZ_THEMES !== "undefined" ? VIZ_THEMES : []) for (const i of VIZ_THEME_SHAPES.waves[th.id] || [])
      if (VIZ_MESH_USUAL.indexOf(i) < 0 && !seen[i]) { seen[i] = 1; out.push([VIZ_MESH_HELD + i, `${th.name}: ${VIZ_NAMES.waveShapes[i] || "Shape " + i}`]); }
    return out;
  };
  const any = (label, names) => [[-1, label], ...names.map((n, i) => [i, n]).filter(([, n]) => n != null)];   // (null: a slot kept, not listed)
  const slider = (key, min, max, step) => `<span class="set-xf"><input type="range" class="slider" data-k="${key}" min="${min}" max="${max}" step="${step}"><span class="vz-v"></span></span>`;
  const panel = (id, rows) => `<div class="vz-panel" data-sec="${id}" hidden><div class="set-card">${rows}</div></div>`;
  const sub = (title) => `<div class="vz-sub">${title}</div>`;
  const html = `<div class="settings">
    <div id="vzTvs" hidden><h4 class="set-h">On a TV</h4>
    <div class="set-card"></div></div>
    <h4 class="set-h">General</h4>
    <div class="set-card">
      ${row("Default Visualiser", "The one to start on after a full restart of the app.", `<select data-k="startStyle" id="vzStart"></select>`)}
      ${typeof VizQual !== "undefined" ? row("Picture Quality", "On this device only. Auto: as sharp as it manages smoothly, measured as it goes, and Battery Saver while the battery's low. Battery Saver: 30 pictures a second, simpler and softer. Balanced: smooth, a little softer, easier on heat and battery. Sharpest: as sharp as the screen, though it may be less smooth.",
        `<select id="vzQual" aria-label="Picture Quality">${VizQual.MODES.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select>`) : ""}
      ${row("Change Every", "How often Flow and Waves move on to a new look.",
        sel("every", [[0, "Automatically (15–30 s)"], [10, "10 seconds"], [20, "20 seconds"], [30, "30 seconds"], [60, "1 minute"], [120, "2 minutes"], [-1, "Never"]]))}
      ${row("Song Info In Full Screen", "The song's cover, title, artist and album in the corner. A tap always shows them for a moment (on a TV, OK); a tap while the buttons show puts everything away, this too.",
        sel("fullInfo", [["always", "Always Show"], ["start", "Show At Start Of New Song"], ["hide", "Always Hide"]]))}
      <div id="vzInfoFor">${row("How Long It Shows", "After a new song starts, or a tap.", slider("fullInfoFor", 1, 30, 0.5))}</div>
      ${row("Beat Sensitivity", "How strong a bass beat has to be to kick the picture.", slider("beat", 0.4, 2.5, 0.1))}
      ${row("Sound Sensitivity", "How strongly the visualisers react to the music. Up for quiet songs, down if everything's at full tilt.", slider("gain", 0.4, 2.5, 0.1))}
      ${row("Show Names As They Change", "Flow's and Waves' shape, motion, colours and the rest, named for a moment when each changes.", sw("showNames"), "label")}
      ${row("Words Over The Visualiser", "Your own words across the picture, for a party say. 40 letters at most.", `<input type="text" maxlength="40" data-k="words" aria-label="Words over the visualiser" placeholder="Happy Birthday!">`)}
      ${row("Show The Words", "", sw("wordsOn"), "label")}
      ${row("Next Look", "Change everything now.", `<button type="button" id="vzNext">Next</button>`)}
    </div>
    <h4 class="set-h">Visualisers To Show</h4>
    <div class="set-card">
      <div class="vz-status"><span id="vzShownNote" aria-live="polite"></span></div>
      ${row("Christian Visualisers And Themes", "Psalms, the Christian theme and its colours, and the Christian looks and shapes. Off: they don't show anywhere.", sw("christian"), "label")}
      ${VIZ_STYLES.map(([v, l]) => row(esc(l), "", sw(`shown.${v}`), "label")).join("")}
    </div>
    <h4 class="set-h">Themes</h4>
    <div class="set-card">
      <div class="vz-status" id="vzStatus" aria-live="polite"></div>
      ${row("Theme Settings", "Holidays, games, films and bands: what's on, and how they mix.",
        `<button type="button" id="vzThemes">Open…</button>`)}
    </div>
    <h4 class="set-h">Visualiser Settings</h4>
    <div class="set-card">
      ${row("Edit Settings For", "", `<select id="vzEdit">${VIZ_EDIT.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select>`)}
    </div>
    ${panel("bars", `
      ${row("Colour", COLOUR_SAYS, pal("bars.colour"))}
      ${row("Colours Run", "", sel("bars.spread", [["across", "Across the bars"], ["height", "Up the bars (low to high)"]]))}
      ${row("Effect", "Lighting effects, as on an RGB keyboard.", sel("bars.effect", VIZ_EFFECTS))}
      ${row("Effect Speed", "", slider("bars.speed", 0.25, 3, 0.05))}
      ${row("Lit In Blocks", "Each bar a column of lit keys.", sw("bars.blocks"), "label")}
      ${row("Glow", "", sw("bars.glow"), "label")}
      ${row("Falling Peaks", "", sw("bars.peaks"), "label")}
      ${row("Reflection", "", sw("bars.reflect"), "label")}`)}
    ${panel("spikes", `
      ${row("Colour", COLOUR_SAYS, pal("spikes.colour"))}
      ${row("Trails", "", slider("spikes.trails", 0, 1, 0.05))}`)}
    ${panel("mist", `
      ${row("Mist Colour", COLOUR_SAYS, pal("mist.colour"))}
      ${row("Fire Colour", COLOUR_SAYS, pal("fire.colour"))}`)}
    ${panel("storm", `
      ${row("Picture", "What the storm is over. By The Theme: the theme's own pictures while it has some, else the night mountains. Take Turns: a new one every Picture Duration (the theme's own while it has some). One picked always shows, whatever theme is on. The next-shape button goes on to the next picture.", sel("storm.pic", abc([["theme", "By The Theme"], ["turns", "Take Turns"]].concat(VIZ_STORM_PICS.filter(([k]) => !(typeof VIZ_STORM_PIC !== "undefined" && VIZ_STORM_PIC[k] && VIZ_STORM_PIC[k].gone))), 2)))}
      ${typeof StormPicsUI !== "undefined" ? row("Your Pictures", "Add pictures of your own: On This Device (kept here only), From My PC (a folder the StormAmp app on your computer links, synced to your other devices on the home network), and, for the server's owner, Custom ones on the server for everyone. Each can have its own strike points.", `<button type="button" id="vzPics">Open…</button>`) : ""}
      ${row("Picture Duration", "How long each picture shows while they take turns (Take Turns, ticked ones, or a theme's own), before the next one comes in.", sel("storm.turnFor", VIZ_TURN_FOR))}
      ${row("Shuffle", "While they take turns (Take Turns, ticked ones, or a theme's own), a random order: each comes once before any comes again, never the same one twice running. Off: the same order every time.", sw("storm.shuffle"), "label")}
      ${row("Picture Fit", "Whole Scene: on a narrow screen (a phone held upright, the square cover), the picture shrinks where it has to so what it's of shows, with a blurred copy round it; on a screen wider than the picture (a PC monitor, a TV), the whole picture shows top to bottom, the blurred copy at its sides. Fill Screen: it always fills the screen, cropping what doesn't fit.", sel("storm.fit", [["whole", "Whole Scene"], ["fill", "Fill Screen"]]))}
      ${row("Picture Adjustments", "Pictures you've moved or zoomed with Adjust Picture (the picture button by the visualiser's name while Thunderstorm shows), each kept for upright, square and wide screens. Reset All puts every one back as it fits.", `<button type="button" id="vzFrameReset">Reset All</button>`)}
      ${row("Theme Pictures", "With the Command & Conquer, Zelda, Doom, KISS, Linkin Park, Deftones, Three Days Grace, Christmas, Halloween, Australia Day, Dragon Ball Z, Halo, Mario, Sonic, The Sims or Power Rangers theme on, its own pictures under By The Theme and Take Turns (taking turns if there are more than one). A picture picked always shows.", sw("storm.themePics"), "label")}
      ${row("Colour", COLOUR_SAYS, pal("storm.colour"))}
      ${row("Rain", "How much rain. It gets heavier as the music gets louder.", slider("storm.rain", 0, 2, 0.05))}
      ${row("Snow At Christmas", "While the Christmas theme is on, a snowstorm instead of rain.", sw("storm.snow"), "label")}
      ${row("Christmas Versions", "While the Christmas theme is on, a picture's Christmas version where it has one (snow, lights and Santa hats), the one picked or the theme's own. The same switch is on Vaporwave's page: its scenes' Christmas versions.", sw("storm.xmasPics"), "label")}
      ${row("Lightning", "Forked lightning on the bass hits.", sw("storm.lightning"), "label")}
      ${row("How Often", "How strong a beat it takes. Never more than one strike every 1.5 seconds.", slider("storm.often", 0, 1, 0.05))}
      ${row("Flash Brightness", "How much a strike lights the clouds. Always soft and capped. With Reduce Motion on in the device's settings, no flash.", slider("storm.flash", 0, 1, 0.05))}`)}
    ${panel("stars", `
      ${row("Colour", COLOUR_SAYS, pal("stars.colour"))}
      ${row("Speed", "Always this speed: it doesn't speed up or slow down with the music.", slider("stars.speed", 0.25, 3, 0.05))}`)}
    ${panel("gazer", `
      ${row("Sky", "Southern Sky: as from Brisbane, with the Southern Cross. Northern Sky: as from Europe or North America, with the Plough.", sel("gazer.sky", [["north", "Northern Sky"], ["south", "Southern Sky"]]))}
      ${row("Looking", "East: the stars and the Milky Way rise and climb across the sky. West: they come down and set. Toward The Pole: they all wheel round one point, which never moves.", sel("gazer.look", [["east", "East, Stars Rising"], ["pole", "Toward The Pole"], ["west", "West, Stars Setting"]]))}
      ${row("Landscape", "What stands along the bottom of the picture. None: sky all the way down.", sel("gazer.land", [["hills", "Hills And Gum Tree"], ["mountains", "Mountains"], ["none", "None"]]))}
      ${row("Night", "Deep Night: dark all the way through. Dusk To Dawn: the last light fades in the west and the first light grows in the east, slowly, over and over.", sel("gazer.night", [["deep", "Deep Night"], ["whole", "Dusk To Dawn"]]))}
      ${row("Camera", "Still: the landscape stays put and only the sky moves, like a camera on a tripod. Slow Pan: the view drifts from side to side as well.", sel("gazer.camera", [["pan", "Slow Pan"], ["still", "Still"]]))}
      ${row("Speed", "How fast the sky turns (and the view drifts, on Slow Pan). It doesn't change with the music.", slider("gazer.speed", 0.25, 3, 0.05))}
      ${row("Shooting Stars", "How often a small one crosses. Now and then one comes on a strong beat, never within 4 seconds of the last. All the way down: none.", slider("gazer.shooting", 0, 1, 0.05))}
      ${row("Twinkle", "", slider("gazer.twinkle", 0, 1, 0.05))}
      ${row("Milky Way", "How bright it is.", slider("gazer.way", 0, 1.5, 0.05))}
      ${row("Follow The Music", "How much the stars and the Milky Way brighten with the music. Always slow and soft, never a flash.", slider("gazer.music", 0, 1, 0.05))}`)}
    ${panel("scope", `
      ${row("Colour", COLOUR_SAYS, pal("scope.colour"))}
      ${row("Shape", "", sel("scope.shape", abc(VIZ_SCOPE_SHAPES, 0)))}
      ${row("Trails", "How long the glow takes to fade.", slider("scope.trails", 0, 1, 0.05))}
      ${row("Grid", "", sw("scope.grid"), "label")}`)}
    ${panel("lava", `
      ${row("Colour", COLOUR_SAYS, pal("lava.colour"))}
      ${row("Speed", "", slider("lava.speed", 0.25, 3, 0.05))}
      ${row("Blobs", "", slider("lava.blobs", 3, 12, 1))}`)}
    ${panel("vapor", `
      ${row("Scene Duration", "How long each scene shows while they take turns (Take Turns, or ticked ones), before the next one comes in.", sel("vapor.turnFor", VIZ_TURN_FOR))}
      ${row("Shuffle", "While they take turns (Take Turns, ticked ones), a random order: each comes once before any comes again, never the same one twice running. Off: the same order every time.", sw("vapor.shuffle"), "label")}
      ${row("Scene", "Take Turns: a new one every Scene Duration. The next-shape button goes on to the next scene.", sel("vapor.scene", abc([["turns", "Take Turns"], ["grid", "Grid Mountains"], ["drive", "Sunset Drive"], ["city", "Neon City"], ["sea", "Pastel Sea"]], 1)))}
      ${row("Speed", "How fast it all rushes past. Faster as the music gets louder.", slider("vapor.speed", 0.25, 3, 0.05))}
      ${row("Neon Flicker", "How much the neon flares on the beats. Always soft. With Reduce Motion on in the device's settings, none.", slider("vapor.flicker", 0, 1, 0.05))}
      ${row("Windows", "Neon City's windows: lit and still, or rising and falling with the music as an audio spectrum.", sel("vapor.windows", [["still", "Static"], ["bars", "Audio Spectrum"]]))}
      ${row("Car", "Sunset Drive's car up the road: the purple ute (the usual), the old plain car, or one of the themes' own.", sel("vapor.car", [["ute", "Purple Ute"], ["classic", "Classic"], ["horse", "Link's Horse (Zelda)"], ["tank", "Mammoth Tank (C&C)"], ["kart", "Mario's Kart"], ["sleigh", "Santa's Sleigh (Christmas)"]]))}
      ${row("Theme Cars First", "On: a theme with a car of its own (Zelda's horse, C&C's tank, Mario's kart, Christmas's sleigh) drives that instead of your pick. Off: always the car picked above.", sw("vapor.themeCar"), "label")}
      ${row("Stars", "Stars and the odd shooting star.", sw("vapor.stars"), "label")}
      ${row("Christmas Versions", "While the Christmas theme is on, over whatever look is on: snow on the peaks and rooftops, fairy lights, a sleigh crossing the sun and Santa hats on everyone. The same switch is on Thunderstorm's page. Christmas picked as a scene's look in the visualiser menu always shows them.", sw("storm.xmasPics"), "label")}
      ${row("Scanlines", "Faint lines across, like an old screen.", sw("vapor.scanlines"), "label")}`)}
    ${panel("psalm", `
      ${row("Scene Duration", "How long each scene shows while they take turns (Take Turns, or ticked ones), before the next one comes in.", sel("psalm.turnFor", VIZ_TURN_FOR))}
      ${row("Shuffle", "While they take turns (Take Turns, ticked ones), a random order: each comes once before any comes again, never the same one twice running. Off: the same order every time.", sw("psalm.shuffle"), "label")}
      ${row("Scene", "Take Turns: a new one every Scene Duration. The next-shape button goes on to the next scene.", sel("psalm.scene", abc([["turns", "Take Turns"], ["shepherd", "The Good Shepherd"], ["rose", "Rose Window"], ["star", "The Star"], ["song", "A New Song"], ["bow", "The Covenant"], ["tomb", "He Is Risen"]], 1)))}
      ${row("Speed", "How fast the dove, the wise men, the dust and the birds go. A little quicker as the music gets louder.", slider("psalm.speed", 0.25, 3, 0.05))}
      ${row("Glow On The Beat", "How much the light swells on the beats. Always soft, never a flash. With Reduce Motion on in the device's settings, none.", slider("psalm.glow", 0, 1, 0.05))}
      ${row("Verses", "A short verse from the King James Version as each scene comes in.", sw("psalm.verses"), "label")}`)}
    ${panel("maze", `
      ${row("Walls", "Take Turns: a new look with each new maze. The next-shape button makes a new maze.", sel("maze.walls", [["turns", "Take Turns"]].concat(VIZ_MAZE_WALLS)))}
      ${row("Colours", "Both: while a theme's on, one maze in the theme's colours, the next in the look's own. By The Theme: the theme's colours while one's on, else each look's own. Own Colours: always its own. One picked always shows.", sel("maze.colour", abc([["both", "Both (Take Turns)"], ["theme:own", "By The Theme"], ["own", "Own Colours"], ...VIZ_PALETTES.map(([v, l]) => [v, l])], 3)))}
      ${row("Speed", "How fast it walks. A little quicker as the music gets louder.", slider("maze.speed", 0.25, 3, 0.05))}
      ${row("Maze Size", "Bigger takes longer to find the way out. A change makes a new maze.", sel("maze.size", VIZ_MAZE_SIZES))}
      ${row("Light On The Beat", "How much the light swells on the beats. Always soft, never a flash. With Reduce Motion on in the device's settings, none.", slider("maze.pulse", 0, 1, 0.05))}
      ${row("Floating Objects", "Gems, stars, orbs, rings and notes in the corridors, each swelling with its own part of the music.", sw("maze.objects"), "label")}
      ${row("Upside-Down Flips", "Walking into the pair of arrows turns the maze over, floor and ceiling swapped, until the next pair. With Reduce Motion on, never.", sw("maze.flips"), "label")}
      ${row("Overhead Map", "A small map in the corner: the walls, where it's been, the way out and the walker.", sw("maze.map"), "label")}`)}
    ${panel("aqua", `
      ${row("Scene", "Coral Reef, Deep Blue Reef and Turquoise Reef: three reef tanks. Sunken City: an art deco city on the sea floor, seen through a window, with schools of fish and big sea life going by far off. Take Turns: the next one every three minutes, and on the next-shape button.", sel("aqua.scene", [["turns", "Take Turns"]].concat(typeof VIZ_AQUA_SCENES !== "undefined" ? VIZ_AQUA_SCENES : [["reef", "Coral Reef"], ["blue", "Deep Blue Reef"], ["turq", "Turquoise Reef"], ["city", "Sunken City"]])))}
      ${row("Fish", "How many fish swim across the tank, as well as the clownfish pair at home in the anemone. The next-shape button brings a new set of fish.", sel("aqua.fish", typeof VIZ_AQUA_COUNTS !== "undefined" ? VIZ_AQUA_COUNTS : [["few", "Few"], ["some", "Some"], ["lots", "Lots"]]))}
      ${row("Speed", "How fast they swim. A little quicker as the music gets louder.", slider("aqua.speed", 0.25, 3, 0.05))}
      ${row("Follow The Music", "How much the fish, the bubbles and the light follow the music: a fish or two darting ahead on the beats, more bubbles when it's louder, and with Light Rays on, the light brightening with the levels. Always slow and soft, never a flash. With Reduce Motion on in the device's settings, none.", slider("aqua.music", 0, 1, 0.05))}
      ${row("Bubbles", "A stream of bubbles rising from the rock.", sw("aqua.bubbles"), "label")}
      ${row("Light Rays", "Soft light coming down from the surface, and its ripples on the gravel. Off to start with, as in the old reef-tank screensavers.", sw("aqua.rays"), "label")}
      ${row("Themes", "A holiday's or song's theme over the tank: its falling snow, flyers and the like. Off to start with: just the tank.", sw("aqua.themes"), "label")}`)}
    ${panel("slice", `
      ${row("Stage", "Light Tunnel: glowing frames coming by. Pillar Hall: pillars of light down both sides. Open Arena: a great ring far off and lasers sweeping. Take Turns: a new one every four minutes, and with the next-shape button.", sel("slice.stage", [["turns", "Take Turns"]].concat(typeof VIZ_SLICE_STAGES !== "undefined" ? VIZ_SLICE_STAGES : [])))}
      ${row("Colours", "The two blades and their cubes, one warm and one cool. By The Theme: a theme's colours while one is on, else the pair picked.", sel("slice.colours", (typeof VIZ_SLICE_COLOURS !== "undefined" ? VIZ_SLICE_COLOURS : [["ember", "Ember And Ice"]]).map((p) => ["theme:" + p[0], "By The Theme (Else " + p[1] + ")"]).slice(0, 1).concat((typeof VIZ_SLICE_COLOURS !== "undefined" ? VIZ_SLICE_COLOURS : []).map((p) => [p[0], p[1]]))))}
      ${row("Cubes", "How many cubes come in on the beats. Louder music brings a few more, and now and then one for each blade together.", sel("slice.busy", typeof VIZ_SLICE_BUSY !== "undefined" ? VIZ_SLICE_BUSY : [["some", "Normal"]]))}
      ${row("Speed", "How fast the cubes fly in. They still arrive on the beat.", slider("slice.speed", 0.4, 2.5, 0.05))}
      ${row("Follow The Music", "How much the lights follow the music: a soft swell on the beats and brighter when it's louder. Always eased, never a flash. With Reduce Motion on in the device's settings, none, and the cubes come slower.", slider("slice.music", 0, 1, 0.05))}`)}
    ${panel("bounce", `
      ${row("Logo", "What bounces: the DVD Video logo, as the old DVD players' screensaver, the DVD Audio, Blu-ray Disc or Compact Disc logo, the Windows 95, 98 or XP logos (the flag on its own or With Name), Enron's, Apple's, or StormAmp's own. Take Turns: the next one at the first wall it hits after a minute. The next-shape button goes on to the next one.", sel("bounce.logo", VIZ_BOUNCE_LOGOS))}
      ${row("Size", "How big the logo is.", slider("bounce.size", 0.5, 2, 0.05))}
      ${row("Speed", "How fast it drifts. A little quicker as the music gets louder.", slider("bounce.speed", 0.25, 3, 0.05))}
      ${row("Follow The Music", "How much louder music quickens it, eased over a couple of seconds so the pace never jumps. Nothing on the beats: no flashes. With Reduce Motion on in the device's settings, none, and half the speed.", slider("bounce.music", 0, 1, 0.05))}
      ${row("Corner Celebration", "When it goes right into a corner: its colour glides round the colours and soft rings and sparks spread from the corner. With Reduce Motion on, just the colour.", sw("bounce.party"), "label")}`)}
    ${panel("pipes", `
      ${row("Colours", "By The Theme: the theme's colours while one's on, else new ones for each screen. Any: new colours for each screen. One picked always shows.", sel("pipes.colour", abc([["theme:any", "By The Theme"], ["any", "Any (Changing)"], ...VIZ_PALETTES.map(([v, l]) => [v, l])], 2)))}
      ${row("Speed", "How fast they grow. Louder music grows them faster.", slider("pipes.speed", 0.25, 3, 0.05))}
      ${row("Pipes At Once", "More branch off on strong beats.", slider("pipes.count", 1, 6, 1))}`)}
    ${panel("flow", `
      ${sub("Look")}
      ${row("Colour Mode", "Alternating: a palette's own colours for a while, then rainbow.",
        sel("flow.colours", [["alternate", "Alternating"], ["palette", "Palette colours"], ["rainbow", "Rainbow"]]))}
      ${row("Palette", "By The Theme: the theme's colours while one's on, else a new palette now and then. One picked always shows, whatever theme is on.", sel("flow.palette", abc(any("By The Theme", VIZ_NAMES.palettes), 1)))}
      ${row("Motion", "How the picture flows.", sel("flow.motion", any("Any (changing)", VIZ_NAMES.motions)))}
      ${row("Real-World Objects", "How often a kite, a piano, a planet and the like come up by themselves. A theme's own shapes aren't affected, and any you pick or tick still show.", sel("flow.things", VIZ_FLOW_OFTEN))}
      ${row("Patterns And Solids", "The same for cubes, hexagons, fractals and diagrams. With both on Never, Flow is all lines and curves drawn from the music and carried off by the motion.", sel("flow.figures", VIZ_FLOW_OFTEN))}
      ${row("Theme Shapes In Flow", "While a theme's on (Christmas, a band...). As Theme Shapes Says: its own shapes, as set in Theme Settings. Now And Then: one after every few of the usual ones. Colours Only: Flow's usual shapes, in the theme's colours.", sel("flow.themeObjects", VIZ_FLOW_THEMED))}
      ${row("Shape", "", sel("flow.shape", abc(any("Any (changing)", VIZ_NAMES.shapes), 1)))}
      ${row("Theme Shape Motion", "Faces wander, logos drift, objects pulse and burst. Never bent out of shape.",
        sel("flow.themeMotion", [[0, "Off"], [0.5, "Gentle"], [1, "Lively"], [1.6, "Wild"]]))}
      ${row("Mood", "Which motions, particles and colours come up, and how fast. Any: all of them. A motion or palette picked above always shows.",
        sel("flow.mood", [["any", "Any"], ["calm", "Calm"], ["intense", "Intense"], ["kaleido", "Kaleidoscope"], ["fractal", "Fractal"], ["space", "Space"], ["infernal", "Infernal"], ["voltage", "Voltage"], ["club", "In The Club"]]))}
      ${sub("Timing")}
      ${row("Shape Changes Every", "", sel("flow.shapeEvery", [[0, "As Change Every"], [5, "5 seconds"], [10, "10 seconds"], [20, "20 seconds"], [30, "30 seconds"], [60, "1 minute"], [120, "2 minutes"], [300, "5 minutes"]]))}
      ${row("Motion Changes Every", "", sel("flow.motionEvery", [[0, "As Change Every"], [5, "5 seconds"], [10, "10 seconds"], [20, "20 seconds"], [30, "30 seconds"], [60, "1 minute"], [120, "2 minutes"], [300, "5 minutes"]]))}
      ${row("Colours Change Every", "", sel("flow.colourEvery", [[0, "As Change Every"], [5, "5 seconds"], [10, "10 seconds"], [20, "20 seconds"], [30, "30 seconds"], [60, "1 minute"], [120, "2 minutes"], [300, "5 minutes"]]))}
      ${row("Particles Come Every", "As Change Every: now and then, as the Mood has them.", sel("flow.partEvery", [[0, "Now And Then"], [5, "5 seconds"], [10, "10 seconds"], [20, "20 seconds"], [30, "30 seconds"], [60, "1 minute"], [120, "2 minutes"], [300, "5 minutes"]]))}
      ${row("Saved Looks In Turn", "Shows each look kept in Saved Lists (the visualiser menu) in turn, for this long each.", sel("flow.lookTurns", [[0, "Off"], [1, "1 minute each"], [2, "2 minutes each"], [5, "5 minutes each"], [10, "10 minutes each"]]))}
      ${sub("Picture")}
      ${row("Speed", "", slider("flow.speed", 0.25, 2.5, 0.05))}
      ${row("Trails", "How long the picture takes to fade.", slider("flow.trails", 0, 1, 0.05))}
      ${row("Brightness", "", slider("flow.bright", 0.3, 2, 0.05))}
      ${row("Saturation", "", slider("flow.sat", 0, 2, 0.05))}
      ${row("Colour Speed", "At 0, a palette shows its own colours.", slider("flow.hueSpeed", 0, 3, 0.05))}
      ${row("Flash On The Beat", "How much the picture brightens and jolts on a beat. Never more than three times a second.",
        sel("flow.flash", [["off", "Off"], ["gentle", "Gentle"], ["strong", "Strong"]]))}
      ${row("Sparks On The Beat", "", sw("flow.sparks"), "label")}
      ${row("A Second Shape", "Now and then, two shapes at once.", sw("flow.second"), "label")}
      ${row("Which Second Shape", "Any: one that goes with the shape up, now and then. One picked is always there with the others (with A Second Shape on).", sel("flow.shape2", abc(any("Any (changing)", VIZ_NAMES.flowUsual.map((i) => VIZ_NAMES.shapes[i])).map(([v, n]) => [v < 0 ? v : VIZ_NAMES.flowUsual[v], n]), 1)))}
      ${row("Particles", "Now and then, small things that come and go by themselves: meteors, fireflies, raindrops, spinning solids, a comet, a fern, birds... Real-World Objects and Patterns And Solids go for these too.", sw("flow.particles"), "label")}
      ${row("Which Particles", "Any: different ones now and then, as the Mood has them. One picked always shows (with Particles on).", sel("flow.part", abc(any("Any (changing)", VIZ_NAMES.parts), 1)))}
      ${row("Off-Centre Scenes", "Now and then, the motion and its shape are about a point off the middle: to one side, above or below, a corner, or wandering slowly. A theme's own shapes stay in the middle.", sw("flow.offCentre"), "label")}
      ${row("Two Motions At Once", "Now and then, a second motion in part of the picture: inside a circle, a band, slices, rings, boxes, diamonds, a donut, a strip or a cone, or slowly swapping between the two.", sw("flow.mixes"), "label")}
      ${row("How Often Two Motions", "How long between the times a second motion comes in.", sel("flow.mixEvery", [[2, "Rarely"], [1, "Now And Then"], [0.5, "Often"]]))}
      ${row("Which Two Motions", "Any: a different part of the screen each time. One picked is always there, a new second motion in it now and then (with Two Motions At Once on).", sel("flow.split", abc(any("Any (changing)", VIZ_NAMES.splits), 1)))}
      ${row("Light Layers", "Now and then, light over the picture: beams sweeping in, lightning, a starfield or dots over a turning sphere.", sw("flow.lights"), "label")}
      ${row("Which Light Layer", "Any: different ones now and then. One picked always shows (with Light Layers on).", sel("flow.light", abc(any("Any (changing)", VIZ_NAMES.lights), 1)))}
      ${row("Particles Stay", "How long particles and light layers stay each time.", sel("flow.partLife", [[0.6, "Shorter"], [1, "Usual"], [1.6, "Longer"]]))}
      ${row("Light Backgrounds", "Now and then, a light colour map, the lines dark on it. Off: only when picked as the Palette.", sw("flow.lightMaps"), "label")}
      ${row("Background", "Under the picture where it's dark. Any: a new one with each change of colours, black some of the time. Glow: the palette's own colour, brighter in the middle. Deep Colour: dark shades of the palette's opposite colours. Sky: the palette's dim colours, lighter towards the top.",
        sel("flow.background", [["any", "Any (changing)"], ["black", "Black"], ["glow", "Glow"], ["deep", "Deep Colour"], ["sky", "Sky"]]))}
      ${row("Line Thickness", "How thick the shapes' lines are drawn.", sel("flow.lineSize", [[0.6, "Thin"], [1, "Usual"], [1.5, "Thick"], [2.2, "Very Thick"]]))}
      ${row("Colour Bends", "Now and then, the colours spread a different way through the picture: deeper, glowing, running round, or there and back.", sw("flow.colourBends"), "label")}
      ${row("Which Colour Bend", "Any: a different one now and then, or none. One picked always shows (with Colour Bends on).", sel("flow.bend", abc(any("Any (changing)", VIZ_NAMES.bends), 1)))}
      ${sub("Song Title And Cover")}
      ${row("Song Titles", "A new song's title and artist, coming into the picture.", sw("flow.title"), "label")}
      ${row("Album Cover", "A new song's cover, coming in with the title.", sw("flow.art"), "label")}
      ${row("Cover Drifts Through", "Now and then, once the title has gone, the cover drifts faintly across and the flow carries it off. Never with Reduce Motion on.", sw("flow.coverDrift"), "label")}
      ${row("Title Size", "How big the song's title and cover come in.", sel("flow.titleSize", [[0.8, "Smaller"], [1, "Usual"], [1.25, "Bigger"]]))}
      <div id="vzSongTiming">
      ${row("Hide When Song Info Shows", "In full screen, leaves them out while the song's details show in the corner.", sw("flow.hideWithInfo"), "label")}
      ${row("Time To Appear", "How long after a song starts they begin to come in.", slider("flow.wait", 0, 30, 0.1))}
      ${row("Fade In/Out Duration", "How long they take to pull together and apart. At 0 they just appear and go.", slider("flow.fade", 0, 6, 0.1))}
      ${row("Time On Screen Duration", "How long they stay whole between the fades, before the picture carries them off. (The song's details in the full-screen corner stay until tapped away.)", slider("flow.hold", 0.5, 30, 0.1))}
      ${sub("Effects")}
      ${row("How They Come In And Go", "One of the effects switched on below, picked at random for each song, the same way out as in; they show once each time a song plays. With none on, Melt. With Reduce Motion on in the phone's or computer's settings, a plain fade.", "")}
      ${row("Melt", "Pulled together out of the picture, and torn apart into it.", sw("flow.fxMelt"), "label")}
      ${row("Ash", "Crumbles into specks of ash that drift away, like a snap of the fingers; gathers out of them.", sw("flow.fxAsh"), "label")}
      ${row("Digital Glitch", "Blocks of pixels pop away, rows jolt sideways and the colours split.", sw("flow.fxGlitch"), "label")}
      ${row("Burn", "Burns away from a glowing, ragged edge.", sw("flow.fxBurn"), "label")}
      ${row("TV Static", "Loses its hold and breaks up into static, like a TV losing the station; tunes in out of it.", sw("flow.fxStatic"), "label")}
      ${row("Shatter", "Breaks into pieces that fly apart, turning and glinting; flies back together.", sw("flow.fxShatter"), "label")}
      ${row("Fold", "Folds up like a paper fan, strip by strip; unfolds.", sw("flow.fxFold"), "label")}
      ${row("Swell", "Grows and brightens as it fades away; shrinks into place.", sw("flow.fxSwell"), "label")}
      ${row("Unfurl", "Rolls up from the left like a scroll; unrolls.", sw("flow.fxUnfurl"), "label")}
      ${row("Square Shatter", "Breaks into squares that shrink and fly straight out; fly back in.", sw("flow.fxSquares"), "label")}
      ${row("Beam", "Squeezes into a bright line of light across its middle; opens out of one.", sw("flow.fxBeam"), "label")}
      ${row("Flare", "A streak of light sweeps across it as it fades; sweeps it in.", sw("flow.fxFlare"), "label")}
      </div>`)}
    ${panel("waves", `
      ${sub("Look")}
      ${row("Shape", "", sel("waves.shape", abc(any("Any (changing)", VIZ_NAMES.meshes), 1).concat(abc(meshThemed(), 0))))}
      ${row("Colour Scheme", "How the colours spread over the mesh.", sel("waves.mood", any("Any (changing)", VIZ_NAMES.moods)))}
      ${row("Palette", "By The Theme: the theme's colours while one's on, else Hues. Hues go round the rainbow from the base colour. One picked always shows, whatever theme is on.",
        sel("waves.palette", abc([["theme", "By The Theme"], ["hues", "Hues"], ...VIZ_PALETTES.filter((p) => p[0] !== "rainbow").map(([v, l]) => [v, l])], 2)))}
      ${row("Base Colour", "Where the colours start.", sel("waves.hue", [[-1, "Any (changing)"], ...VIZ_NAMES.hues.map(([n, h]) => [h, n])]))}
      ${row("Style", "Each leans to its own colours, scenes and shapes while those are Any (changing). Any: one for a minute or two, then another, now and then none.",
        sel("waves.style", [["any", "Any (changing)"], ["off", "Off"], ...VIZ_NAMES.waveStyles]))}
      ${row("Light Backgrounds", "Now and then, Ink On Paper: dark lines on a light background (when Colours is Any).", sw("waves.lightBg"), "label")}
      ${row("Real-World Objects", "How often a biplane, a lighthouse, a cactus and the like come up by themselves, against the waves, rings and surfaces drawn from the music. A theme's own shapes aren't affected, and any you pick or tick still show.", sel("waves.things", VIZ_FLOW_OFTEN))}
      ${sub("Timing")}
      ${row("Shape Changes Every", "", sel("waves.shapeEvery", [[0, "As Change Every"], [5, "5 seconds"], [10, "10 seconds"], [20, "20 seconds"], [30, "30 seconds"], [60, "1 minute"], [120, "2 minutes"], [300, "5 minutes"]]))}
      ${row("Colours Change Every", "", sel("waves.colourEvery", [[0, "As Change Every"], [5, "5 seconds"], [10, "10 seconds"], [20, "20 seconds"], [30, "30 seconds"], [60, "1 minute"], [120, "2 minutes"], [300, "5 minutes"]]))}
      ${row("Scene Changes Every", "", sel("waves.sceneEvery", [[0, "As Change Every"], [5, "5 seconds"], [10, "10 seconds"], [20, "20 seconds"], [30, "30 seconds"], [60, "1 minute"], [120, "2 minutes"], [300, "5 minutes"]]))}
      ${row("Saved Looks In Turn", "Shows each look kept in Saved Lists (the visualiser menu) in turn, for this long each.", sel("waves.lookTurns", [[0, "Off"], [1, "1 minute each"], [2, "2 minutes each"], [5, "5 minutes each"], [10, "10 minutes each"]]))}
      ${sub("Scene Behind")}
      ${row("Scene", "Something moving behind the waves, changing now and then, or one held.",
        sel("waves.scene", [[-1, "Any (changing)"], [-2, "Off"], ...VIZ_NAMES.waveScenes.map((n, i) => [i, n]).filter((x) => x[1])]))}
      ${row("Scene Strength", "", slider("waves.sceneAmt", 0, 1, 0.05))}
      ${sub("Lines")}
      ${row("Lines", "How the usual shapes are drawn: a theme's keep their own.",
        sel("waves.lines", [["auto", "Any (changing)"], ["grid", "Grid"], ["fewer", "Fewer Lines"], ["across", "Across Only"], ["along", "Along Only"], ["dots", "Dots"], ["both", "Dots And Lines"]]))}
      ${row("Line Thickness", "", sel("waves.thick", [["thin", "Thin"], ["loud", "Thicker When Loud"], ["thick", "Thick"]]))}
      ${row("Music Speed", "How fast the music travels back through the mesh.", slider("waves.speed", 0.25, 3, 0.05))}
      ${sub("Song")}
      ${row("Song Title", "The song's name and artist come in, once each play, with an effect (timed as Flow's).", sw("waves.title"), "label")}
      ${row("Song Cover", "", sw("waves.art"), "label")}
      ${sub("Picture")}
      ${row("Flying Cameras", "Now and then the camera swoops in closer, rolling and turning faster.", sw("waves.fly"), "label")}
      ${row("Camera Speed", "", slider("waves.camera", 0, 3, 0.05))}
      ${row("Trails", "", slider("waves.trails", 0, 1, 0.05))}
      ${row("Background", "", slider("waves.bg", 0, 1, 0.05))}
      ${row("Brightness", "", slider("waves.bright", 0.3, 2, 0.05))}
      ${row("Saturation", "", slider("waves.sat", 0, 1.2, 0.05))}
      ${row("Colour Speed", "", slider("waves.hueSpeed", 0, 3, 0.05))}`)}
    <p class="dlg-end"><button type="button" id="vzReset" class="danger-ghost">Back to the Defaults</button></p></div>`;
  if (only === "html") return html;
  return (async () => {
  const path = (k) => { const [a, b] = k.split("."); return b ? [c[a], b] : [c, a]; };
  const fmt = (k, v) => (k === "pipes.count" || k === "lava.blobs" ? String(Math.round(v)) : k === "fullInfoFor" || k === "flow.wait" || k === "flow.fade" || k === "flow.hold" ? `${(+v).toFixed(1)} s` : k === "beat" || k === "gain" || /speed|camera/i.test(k) ? `${(+v).toFixed(2).replace(/\.?0+$/, "")}×` : `${Math.round(v * 100)}%`);
  const SHOWN_NOTE = "One turned off isn't in the visualiser list, and tapping the visualiser passes it over. Where Flow, Waves, Pipes or Star Gazer can't run, Bars shows instead.";
  const LAST_NOTE = "At least one has to stay on, so there's always a visualiser to show. Turn another one on first.";
  const startOpts = (b) => {                                   // (Default Visualiser: the ones on; one turned off: Last Used)
    const el = b.querySelector("#vzStart");
    el.innerHTML = [["last", "Last Used"], ...VIZ_STYLES.filter(([v]) => vizOn(v))].map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("");
  };
  // (Christian Visualisers And Themes off: Psalms' rows, and the Christian colours and shapes in the lists, taken out;
  // each list's options kept, put back when it's on)
  const holyShow = (b) => {
    for (const el of b.querySelectorAll("select")) {
      if (el.id === "vzStart") continue;                       // (startOpts': the ones on)
      const k = el.id === "vzEdit" ? "style" : el.dataset.k === "flow.shape" ? "shape" : el.dataset.k === "waves.shape" ? "mesh" : el.dataset.k === "storm.pic" ? "pic" : "palette";
      if (!el._all) el._all = [...el.options].map((o) => [o.value, o.textContent]);
      const want = el._all.filter(([v]) => !vizHolyHid(k, v));
      if (want.length !== el.options.length) { const was = el.value; el.innerHTML = want.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join(""); el.value = was; }
    }
    const ps = b.querySelector('[data-k="shown.psalm"]');
    if (ps) ps.closest(".set-row").hidden = vizHolyHid("style", "psalm");
  };
  const fill_ = (b) => {
    startOpts(b);
    holyShow(b);
    if (c.startStyle !== "last" && !vizOn(c.startStyle)) c.startStyle = "last";
    for (const el of b.querySelectorAll("[data-k]")) {
      const [o, f] = path(el.dataset.k);
      if (el.type === "checkbox") el.checked = !!o[f];
      else el.value = String(o[f]);
      if (el.type === "range") { el.nextElementSibling.textContent = fmt(el.dataset.k, o[f]); if (typeof fill === "function") fill(el); }
    }
  };
  await dialog("Visualisers", html, {
    ok: "", cancel: "Done",
    onOpen: (b) => {
      fill_(b);
      const note = b.querySelector("#vzShownNote");
      note.textContent = SHOWN_NOTE;
      const ql = b.querySelector("#vzQual");                         // (Picture Quality: this device's, not in VizCfg, which goes to them all)
      if (ql) { ql.value = VizQual.mode(); ql.onchange = (ev) => { ev.stopPropagation(); VizQual.set(ql.value); }; }
      const edit = b.querySelector("#vzEdit");
      const editFor = (s) => {                                     // (only the chosen one's settings show)
        const id = s === "fire" ? "mist" : s;
        edit.value = id;
        for (const p of b.querySelectorAll(".vz-panel")) p.hidden = p.dataset.sec !== id;
      };
      edit.onchange = (ev) => { ev.stopPropagation(); editFor(edit.value); };
      const songRows = () => { b.querySelector("#vzSongTiming").hidden = !c.flow.title && !c.flow.art; };   // (nothing to time with both off)
      songRows();
      const infoRows = () => { b.querySelector("#vzInfoFor").hidden = c.fullInfo === "always"; };   // (Always Show: nothing to time)
      infoRows();
      themeNow = vizThemeStatus(b.querySelector("#vzStatus"));
      b.oninput = b.onchange = (ev) => {
        const el = ev.target.closest("[data-k]"); if (!el) return;
        const [o, f] = path(el.dataset.k);
        if (el.dataset.k.startsWith("shown.")) {                     // (Visualisers To Show: never the last one off)
          if (ev.type !== "change") return;
          if (!el.checked && !VIZ_STYLES.some(([v]) => v !== f && c.shown[v] !== false)) {   // (the note's at the top: said on the switch's row too)
            el.checked = true; note.textContent = LAST_NOTE;
            const t = el.closest(".set-row").querySelector(".set-text");
            if (!t.querySelector(".vz-last")) t.insertAdjacentHTML("beforeend", `<small class="vz-last">${esc(LAST_NOTE)}</small>`);
            return;
          }
          for (const x of b.querySelectorAll(".vz-last")) x.remove();
          c.shown[f] = el.checked; note.textContent = SHOWN_NOTE;
          if (c.startStyle !== "last" && !vizOn(c.startStyle)) c.startStyle = "last";
          VizCfg.save();                                             // (viz.js moves off one turned off, and fills its list again)
          const was = c.startStyle; startOpts(b); b.querySelector("#vzStart").value = was;
          return;
        }
        if (el.type === "number") {                                  // (a season's days: whole, 0 to 120; typed, once there's a number)
          if (el.value === "" || isNaN(+el.value)) { if (ev.type === "change") el.value = String(o[f]); return; }
          o[f] = Math.max(0, Math.min(120, Math.round(+el.value)));
          if (ev.type === "change") el.value = String(o[f]);
        } else o[f] = el.type === "checkbox" ? el.checked : typeof o[f] === "number" ? +el.value : el.value;
        if (/^(?:flow\.shape|waves\.shape|storm\.pic|vapor\.scene|psalm\.scene)$/.test(el.dataset.k)) o.pool = [];   // (picked here: the menu's ticked list let go)
        if (el.type === "checkbox") for (const x of b.querySelectorAll(`[data-k="${el.dataset.k}"]`)) x.checked = el.checked;   // (Christmas Versions: one switch on both Thunderstorm's and Vaporwave's pages)
        if (el.type === "range") { el.nextElementSibling.textContent = fmt(el.dataset.k, o[f]); if (typeof fill === "function") fill(el); }
        VizCfg.save();
        if (el.dataset.k === "every" && typeof Viz !== "undefined") Viz.next();   // (the new timing from now)
        if (el.dataset.k === "flow.title" || el.dataset.k === "flow.art") songRows();
        if (el.dataset.k.startsWith("fullInfo")) { infoRows(); if (typeof Viz !== "undefined") Viz.songInfo(); }
        if (el.dataset.k.startsWith("themes.")) themeNow();
        if (el.dataset.k.startsWith("seasons.")) {                   // (its dates' words, and what's on now)
          for (const w of b.querySelectorAll("[data-when]")) { const th = VIZ_THEMES.find((x) => x.id === w.dataset.when); if (th) w.textContent = th.when(); }
          themeNow();
        }
        if (el.dataset.k === "christian") {                           // (the lists again; Psalms' settings showing and now hidden: Bars')
          if (c.startStyle !== "last" && !vizOn(c.startStyle)) c.startStyle = "last";
          fill_(b); if (!edit.value) editFor("bars"); themeNow();
        }
      };
      const showing = () => (typeof Viz !== "undefined" ? Viz.style() : "bars");
      editFor(showing());          // (starts on the one showing)
      b.querySelector("#vzNext").onclick = () => { if (typeof Viz !== "undefined") Viz.next(); };
      const vp = b.querySelector("#vzPics");
      if (vp) vp.onclick = () => { $("#dlg").close(); setTimeout(async () => {   // (its own page, "‹ Visualisers" to come back)
        dlgFrom = { back: vizSettings, until: Date.now() + 20000, label: "Visualisers" };
        try { await StormPicsUI.open(); } finally { dlgFrom = null; }
      }); };
      b.querySelector("#vzFrameReset").onclick = () => { VizCfg.c.storm.frame = {}; VizCfg.save(); if (typeof toast === "function") toast("Every picture back as it fits"); };
      b.querySelector("#vzReset").onclick = () => { VizCfg.reset(); if (ql) { VizQual.set("auto"); ql.value = "auto"; } note.textContent = SHOWN_NOTE; fill_(b); songRows(); infoRows(); themeNow(); };
      b.querySelector("#vzThemes").onclick = () => { $("#dlg").close(); setTimeout(async () => {   // (its own page, "‹ Visualisers" to come back)
        dlgFrom = { back: vizSettings, until: Date.now() + 20000, label: "Visualisers" };
        try { await vizThemes(); } finally { dlgFrom = null; }
      }); };
      vizTvs(b.querySelector("#vzTvs"), showing);
    },
  });
  })();
}

// Showing Now: the theme on and why, kept up to date while its window is open. Gives back a function to update it at once
function vizThemeStatus(box) {
  let was = "", timer = 0;
  const draw = () => {
    if (!box.isConnected) { clearInterval(timer); return; }
    const p = typeof curTrack === "function" ? curTrack() : null;
    VizTheme.track(p);
    VizTheme.refresh();
    const s = VizTheme.status();
    const html = `<small>Showing Now</small><b>${esc(s.name || "No Theme")}</b>${s.lines.map((l) => `<span>${esc(l)}</span>`).join("")}`;
    if (html !== was) { was = html; box.innerHTML = html; }
  };
  timer = setInterval(draw, 1000);
  draw();
  return draw;
}

// Settings › Themes (2026-11-10: a page of its own, from Settings or Settings › Visualisers): what's on now, and
// each theme's switch, in groups: the holidays (and how many days round each), games and films, bands
async function vizThemes() {
  const c = VizCfg.c;
  const row = (title, desc, control, tag = "div") => `<${tag} class="set-row"><span class="set-text"><b>${title}</b>${desc ? `<small>${desc}</small>` : ""}</span>${control}</${tag}>`;
  const sel = (key, opts) => `<select data-k="${key}">${opts.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select>`;
  const sw = (title, desc, key) => row(title, desc, `<input type="checkbox" class="switch" data-k="${key}">`, "label");
  const one = (th) => row(esc(th.name), th.note ? esc(th.note) : th.band ? `When playing: songs by ${esc(th.who)}. That beats any other theme on. When Both Apply decides how a holiday joins in.`
      : th.when ? `In season: <span data-when="${th.id}">${esc(th.when())}</span>.${th.songs ? ` And while a${/^[aeiou]/i.test(th.name) ? "n" : ""} ${esc(th.name)} song plays.` : ""}`
      : th.songs ? `When playing: its music (by the song's title, album or artist: soundtracks, theme songs, covers).` : "",
    sel(`themes.${th.id}`, th.band ? [["band", "When they're playing"], ["always", "Always"], ["off", "Off"]]
      : th.season ? [["season", th.songs ? "In season, and its songs" : "In season"], ["always", "Always"], ["off", "Off"]]
      : th.songs ? [["band", "When its music plays"], ["always", "Always"], ["off", "Off"]] : [["off", "Off"], ["always", "On"]]))
    + (th.on ? row(`${esc(th.name)}: days`, `How many days before and after ${th.on === "easter" ? "Easter Sunday" : "the day"} it's in season.`,
      `<span class="vz-days"><input type="number" min="0" max="120" step="1" inputmode="numeric" data-k="seasons.${th.id}Before" aria-label="${esc(th.name)}: days before"><span>before</span>`
      + `<input type="number" min="0" max="120" step="1" inputmode="numeric" data-k="seasons.${th.id}After" aria-label="${esc(th.name)}: days after"><span>after</span></span>`) : "");
  const group = (th) => (th.menu || (th.band ? "bands" : th.faith ? "faith" : th.on ? "days" : th.film ? "films" : "fun"));   // (faith: Religion, 2026-12-02; film: Movies, menu: a group said, 2026-12-03)
  const card = (title, g) => { const l = VIZ_THEMES.filter((th) => group(th) === g && !vizHolyHid("theme", th.id)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })); return l.length ? `<h4 class="set-h">${title}</h4><div class="set-card">${l.map(one).join("")}</div>` : ""; };   // (none: no heading, Religion with the Christian switch off)
  const html = `<div class="settings">
    <div class="set-card"><div class="vz-status" id="vzStatus" aria-live="polite"></div></div>
    <h4 class="set-h">How Themes Work</h4>
    <div class="set-card">
      ${sw("Match Themes To Songs", "Use a band's, game's or film's theme while its music plays, and in Books for its books (by title, series or author).", "themeSongs")}
      ${sw("Holiday Themes", "Use holidays in their seasons. Off turns every holiday off, ANZAC Day too.", "themeHolidays")}
      ${row("When Both Apply", VIZ_THEME_MIX_NOTE, sel("themeMix", VIZ_THEME_MIX))}
      ${sw("Theme Colours", "Use the theme's colours where a visualiser's Colour or Palette is By The Theme (the usual). One picked always shows.", "themeUse.colours")}
      ${row("Theme Shapes", "In Flow and Waves: the theme's own shapes, or mixed with the usual ones. A shape you've pinned stays.", sel("themeShapes", VIZ_TSHAPES_USE))}
      ${sw("Theme Effects", "Snow, bats, fireworks and the like over the picture.", "themeUse.effects")}
      ${sw("Show Theme Name", "Show its name for a moment on the visualiser when it changes.", "themeLabel")}
    </div>
    ${card("Anime", "anime")}
    ${card("Bands", "bands")}
    ${card("Books", "books")}
    ${card("Games", "fun")}
    ${card("Holidays", "days")}
    ${card("Movies", "films")}
    ${card("Religion", "faith")}
    <p class="dlg-end"><button type="button" id="vzThemesReset" class="danger-ghost">Themes Back to the Defaults</button></p></div>`;
  const path = (k) => { const [a, b] = k.split("."); return b ? [c[a], b] : [c, a]; };
  const fill_ = (b) => { for (const el of b.querySelectorAll("[data-k]")) { const [o, f] = path(el.dataset.k); if (el.type === "checkbox") el.checked = !!o[f]; else el.value = String(o[f]); } };
  await dialog("Themes", html, {
    ok: "", cancel: "Done",
    onOpen: (b) => {
      fill_(b);
      const shown = vizThemeStatus(b.querySelector("#vzStatus"));
      const now = () => {
        shown();
        for (const w of b.querySelectorAll("[data-when]")) { const th = VIZ_THEMES.find((x) => x.id === w.dataset.when); if (th) w.textContent = th.when(); }
      };
      now();
      b.oninput = b.onchange = (ev) => {
        const el = ev.target.closest("[data-k]"); if (!el) return;
        const [o, f] = path(el.dataset.k);
        if (el.type === "number") {                                  // (a season's days: whole, 0 to 120; typed, once there's a number)
          if (el.value === "" || isNaN(+el.value)) { if (ev.type === "change") el.value = String(o[f]); return; }
          o[f] = Math.max(0, Math.min(120, Math.round(+el.value)));
          if (ev.type === "change") el.value = String(o[f]);
        } else o[f] = el.type === "checkbox" ? el.checked : el.value;
        VizCfg.save();
        now();
      };
      b.querySelector("#vzThemesReset").onclick = () => {
        c.themes = JSON.parse(JSON.stringify(VIZ_DEFAULTS.themes)); c.seasons = JSON.parse(JSON.stringify(VIZ_DEFAULTS.seasons)); c.themeMix = VIZ_DEFAULTS.themeMix;
        c.themeSongs = VIZ_DEFAULTS.themeSongs; c.themeHolidays = VIZ_DEFAULTS.themeHolidays; c.themeLabel = VIZ_DEFAULTS.themeLabel; c.themeShapes = VIZ_DEFAULTS.themeShapes; c.themeUse = JSON.parse(JSON.stringify(VIZ_DEFAULTS.themeUse));
        VizCfg.save(); fill_(b); now();
      };
    },
  });
}

// Settings › Visualisers › On a TV: this person's StormAmp TVs that are on (the remote
// control's players): send them these settings and visualiser, show it there, or close it
// (tvviz.js). Only where there are any.
async function vizTvs(box, style) {
  let tvs = [];
  try { tvs = ((await api("/api/remote/devices?v=-1")).devices || []).filter((d) => d.kind === "tv"); } catch (e) { return; }
  if (!tvs.length || !document.body.contains(box)) return;
  const card = box.querySelector(".set-card");
  card.innerHTML = tvs.map((d) => `<div class="set-row"><span class="set-text"><b>${esc(d.name)}</b><small>It takes your settings when it starts, or you switch to you on it; send them now:</small></span>
    <span class="vz-tv"><button type="button" data-tv="${esc(d.id)}" data-do="send">Send</button><button type="button" data-tv="${esc(d.id)}" data-do="show">Send and Show</button><button type="button" data-tv="${esc(d.id)}" data-do="close">Close It</button></span></div>${d.state && d.state.viz && d.state.viz.quality && typeof VizQual !== "undefined" ? `<div class="set-row"><span class="set-text"><b>Picture Quality</b><small>For ${esc(d.name)}. Auto: as sharp as it manages smoothly.</small></span><select data-tvq="${esc(d.id)}" aria-label="Picture Quality for ${esc(d.name)}">${VizQual.MODES.map(([v, l]) => `<option value="${v}"${v === d.state.viz.quality ? " selected" : ""}>${l}</option>`).join("")}</select></div>` : ""}`).join("");
  box.hidden = false;
  card.onchange = async (ev) => {
    const el = ev.target.closest("[data-tvq]"); if (!el) return;
    ev.stopPropagation();
    const d = tvs.find((x) => x.id === el.dataset.tvq);
    try { await api("/api/remote/command", { to: d.id, cmd: "viz", arg: { quality: el.value } }); toast(`Picture Quality on ${d.name}: ${el.options[el.selectedIndex].textContent}`); }
    catch (e) { toast(e.status === 404 ? `${d.name} has gone (closed, or asleep).` : `Couldn't reach ${d.name}: ${e.message}`); }
  };
  card.onclick = async (ev) => {
    const b = ev.target.closest("[data-tv]"); if (!b) return;
    const d = tvs.find((x) => x.id === b.dataset.tv), how = b.dataset.do;
    const arg = how === "close" ? { open: false } : { set: VizCfg.c, style: style(), open: how === "show" ? true : undefined };
    try {
      await api("/api/remote/command", { to: d.id, cmd: "viz", arg });
      toast(how === "close" ? `Closing the visualiser on ${d.name}` : how === "show" ? `Showing it on ${d.name}` : `Sent to ${d.name}`);
    } catch (e) {
      toast(e.status === 404 ? `${d.name} has gone (closed, or asleep).` : e.status === 400 ? "StormAmp needs restarting first (to know this)." : `Couldn't reach ${d.name}: ${e.message}`);
    }
  };
}
