"use strict";
// Vaporwave (2026-11-26): the user's vaporwave and synthwave wallpapers as a visualiser, pixel art with smooth neon
// over it ("mixed": the scene drawn crisp at a few hundred pixels across and scaled up sharp, the sun, neon lines and
// glows drawn smooth at full size). Four scenes (the user's picks), taking turns or one picked in its settings, the
// next-shape button going on to the next:
// - Grid Mountains: a striped sun setting behind jagged mountains with a neon ridge, a neon grid floor rushing at you.
// - Sunset Drive: down a neon road at night, palms going past, a car's tail lights ahead, the sun behind a skyline.
// - Neon City: a skyline going by over water, its windows lit (fixed to each building, or rising and falling with
//   the music like Bars: Windows in its settings), all of it mirrored in the water.
// - Pastel Sea: at dusk, pink pixel clouds over a calm sea, a low sun glinting on it, palms at the sides, the first stars.
// The music (the user's picks): louder, and it all rushes past faster (the grid, the road, the palms, the city, the
// clouds);
// the neon flares a little on the beats (vizVaporLift: eased, the neon lines only, never the whole screen). Stars and
// the odd shooting star in all of them, and scanlines if wanted (Scanlines in its settings, off to start). With
// Reduce Motion: half speed, no flare, no shooting stars. Nothing in it is random once laid out (a seeded layout):
// a change of size redraws the same scene, never new clouds or windows. 2D canvas only, so it runs
// wherever Bars does, the TVs included; written for their Chrome 63 (no ?. or ??, no catch without its (e)).
// vizscene.js hands it its frames (VizScene's "vapor").

const VIZ_VAPOR_SCENES = [["grid", "Grid Mountains"], ["drive", "Sunset Drive"], ["city", "Neon City"], ["sea", "Pastel Sea"]];
const VIZ_VAPOR_TURN = 180;
// Each scene's looks for the visualiser menu (2026-12-01): [value of VizCfg.c.vapor.look<Scene>, name]. The usual (""):
// by the theme, as ever; Plain: no theme's look; then each theme's, its random picks as their own rows. (Christmas:
// the scene's Christmas version on the usual look, whatever the date or the Christmas Versions switch; 2026-12-02)
function vizVaporLooks(scene) {
  const out = [["", "By The Theme"], ["plain", "Plain"], ["doom", "Doom"], ["mario", "Mario"], ["rangers", "Power Rangers"]];
  if (scene === "drive") out.push(["dbz:green", "Dragon Ball Z (Green Shenron)"], ["dbz:red", "Dragon Ball Z (Red Shenron)"]);
  else out.push(["dbz", "Dragon Ball Z"]);
  out.push(["christian", "Christian"], ["christmas", "Christmas"], ["halo", "Halo"], scene === "city" ? ["zelda", "Clock Town (Zelda)"] : ["zelda", "Zelda"]);
  if (scene === "city") out.push(["cnc:soviet", "C&C Soviet"], ["cnc:allied", "C&C Allies"], ["cnc:yuri", "C&C Yuri"]);
  else if (scene === "sea") out.push(["cnc:carrier", "C&C Carrier"], ["cnc:dread", "C&C Dreadnought"]);
  else out.push(["cnc", "Command & Conquer"]);
  return out;
}                          // (seconds each scene shows, taking turns)
// How much the neon flares `age` ms after a beat (0..1): up over 80 ms, easing away over about a second; never a jump.
function vizVaporLift(age) {
  if (!(age >= 0) || age > 1500) return 0;
  if (age < 80) { const u = age / 80; return u * u * (3 - 2 * u); }
  return Math.exp(-(age - 80) / 260);
}

const VizVapor = (() => {
  const TAU = Math.PI * 2, R = Math.random;
  const still = () => { try { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; } };
  const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const css = (c, a) => (a == null || a >= 1 ? "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")" : "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + Math.max(0, a).toFixed(3) + ")");
  const mix = (c, d, f) => [0, 1, 2].map((i) => Math.round(c[i] + (d[i] - c[i]) * f));
  const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  // the layout's random numbers, seeded (mulberry32): laid out again, the same
  let seed = 1;
  const Q = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  // each scene's colours and where its horizon is (a fraction of the height)
  const LOOK = {
    grid: { hz: 0.58, sky: ["#0b0420", "#2a0b4a", "#6a1470", "#c22a7a", "#ff6a8a"], ground: ["#12031f", "#05010b"], sun: ["#ffe66b", "#ff9a3c", "#ff2d7a"],
      neon: ["#ff3fd0", "#36f3ff"], mount: ["#1d0838", "#2e0d52"], night: true },
    drive: { hz: 0.56, sky: ["#08041c", "#251052", "#62207a", "#d2427a", "#ff9a5c"], ground: ["#140827", "#07020f"], sun: ["#fff07a", "#ffa23d", "#ff3d6e"],
      neon: ["#ff3fd0", "#3ad7ff"], city: "#170a2e", road: "#1a1430", night: true },
    city: { hz: 0.62, sky: ["#050318", "#120a3c", "#2c1060", "#5c1f78", "#a33a86"], ground: ["#0a0a26", "#04030f"], sun: ["#ffd8f4", "#ff7ac8", "#b03cff"],
      neon: ["#ff4fd8", "#3cf0ff"], layers: ["#3a1d64", "#241046", "#120826"], window: ["#ffd98a", "#7af3ff", "#ff9ae6"], night: true },
    sea: { hz: 0.6, sky: ["#0e1240", "#2a2468", "#673a8c", "#c4588a", "#ff9e78"], ground: ["#3a3a86", "#141640"], sun: ["#ffe7a0", "#ffa070", "#ff5c86"],
      neon: ["#ffffff", "#ffe0f0"], cloud: ["#ffc0a8", "#d27aa6", "#6e4088"], palm: "#120a24", night: true },
  };
  const KEYS = ["grid", "drive", "city", "sea"];
  // A look held for one scene (2026-12-01, the user's: picked in the visualiser menu, VizCfg.c.vapor.lookGrid ... lookSea,
  // VIZ_VAPOR_LOOKS): that theme's look in that scene only, whatever the theme is ("plain": none), the theme itself left
  // as it is; "" (the usual): the theme's, as before. Its part after ":" holds a random pick (C&C's side or ship,
  // Shenron's colour).
  const LOOK_KEY = { grid: "lookGrid", drive: "lookDrive", city: "lookCity", sea: "lookSea" };
  function heldLook() { const k = LOOK_KEY[KEYS[S.scene]], v = S.vlook != null ? S.vlook : k && VizCfg.c.vapor[k];   // (vlook: the ticked one's own look, "city|zelda")
  return typeof v === "string" && !(typeof vizHolyHid === "function" && vizHolyHid("look", v)) ? v : ""; }   // (the Christian look, hidden: by the theme)
  function heldPart() { const v = heldLook(), i = v.indexOf(":"); return i >= 0 ? v.slice(i + 1) : ""; }
  function looksAs(ids, part) {
    const h = heldLook();
    if (h) return ids.indexOf(h.split(":")[0]) >= 0;
    try { return typeof VizTheme !== "undefined" && VizTheme.id && ids.indexOf(VizTheme.id()) >= 0 && VizTheme.uses(part); } catch (e) { return false; }
  }
  // the Doom theme's hellscape (2026-11-27, the user's: "more of a hellscape - red/orange hues"): the same four scenes in
  // fire and smoke, no stars; Pastel Sea a sea of lava under smoke. On while Doom's theme is on with its Colours
  const STD_CAR = { body: "#2a0f45", top: "#3b1660", glass: "#0d1436", glint: "#5fd7ff" };
  const DOOM_CAR = { body: "#2a0806", top: "#45100a", glass: "#170404", glint: "#ff9a3c" };
  const LOOK_DOOM = {
    grid: { hz: 0.58, sky: ["#0a0000", "#2a0303", "#5c0a05", "#a3200a", "#ff5a1a"], ground: ["#1a0302", "#070000"], sun: ["#ffd27a", "#ff6a1a", "#c4100a"],
      neon: ["#ff3a1a", "#ffb020"], mount: ["#2a0503", "#430904"], night: false },
    drive: { hz: 0.56, sky: ["#080000", "#2a0402", "#640d06", "#b8280c", "#ff7a2a"], ground: ["#1c0402", "#080000"], sun: ["#ffe08a", "#ff7a2a", "#d0140a"],
      neon: ["#ff3a1a", "#ff9a2a"], city: "#1e0402", road: "#200806", palm: "#160302", car: DOOM_CAR, night: false },
    city: { hz: 0.62, sky: ["#050000", "#1a0202", "#3e0704", "#73120a", "#b8300f"], ground: ["#1a0402", "#060000"], sun: ["#ffcf9a", "#ff6a3a", "#a0100a"],
      neon: ["#ff3a1a", "#ffb020"], layers: ["#4a0c06", "#2c0603", "#160201"], window: ["#ffb347", "#ff5a1a", "#ffd27a"], night: false },
    sea: { hz: 0.6, sky: ["#120202", "#3a0705", "#7a1408", "#c4380f", "#ff8a2a"], ground: ["#c4300a", "#3a0602"], sun: ["#fff0a0", "#ffa040", "#ff3a1a"],
      neon: ["#ffd0a0", "#ff9a60"], cloud: ["#6a2c22", "#3e1610", "#1e0806"], palm: "#140302", wave: "rgba(255,200,90,0.55)", night: false },
  };
  let look = LOOK;
  // the Doom theme's demons (2026-11-27, the user's own three pictures, in full colour: their pick), one sheet,
  // doom-demons.png, made at the pixel size they show at on a screen 180 pixel rows high: [x, y, w, h] on it.
  // A Cyberdemon standing on the horizon by the sun (Grid Mountains; behind the skyline in Sunset Drive), Cacodemons
  // floating across every sky (behind the mountains and buildings). While Doom's theme is on with its Shapes (Theme
  // Settings). (The Mancubus, on the sheet still, was along Neon City's waterfront: taken off, the user's, 2026-11-27)
  const DEMON = { cyber: [0, 0, 51, 64], manc: [52, 0, 107, 80], caco: [160, 0, 25, 26] };
  const DPIC = { img: null, ok: false };
  function demonPic() {
    if (!DPIC.img && typeof Image !== "undefined") {
      DPIC.img = new Image();
      DPIC.img.onload = function () { DPIC.ok = true; };
      DPIC.img.onerror = function () { setTimeout(function () { DPIC.img = null; }, 30000); };   // (not loaded, offline say: tried again in a while)
      DPIC.img.src = "doom-demons.png";
    }
    return DPIC.ok ? DPIC.img : null;
  }
  function demonsWanted() {
    return looksAs(["doom"], "shapes");
  }
  // one demon onto c, its feet's middle at (cx, by) in pixel rows/columns, k its size; sx, sy: screen pixels to a
  // pixel row/column (1 on a pixel layer); whole pixels, never smoothed
  function demon(c, key, cx, by, k, sx, sy) {
    const img = S.demonImg, d = DEMON[key];
    if (!img) return;
    const dw = Math.max(1, Math.round(d[2] * k)), dh = Math.max(1, Math.round(d[3] * k)), x0 = Math.round(cx - dw / 2), y0 = Math.round(by - dh);
    const gp = gcell(img, d[0], d[1], d[2], d[3], by);
    c.imageSmoothingEnabled = false;
    c.drawImage(gp[0], gp[1], gp[2], d[2], d[3], x0 * sx, y0 * sy, dw * sx, dh * sy);
    hats(c, "doom", d, x0 * sx, y0 * sy, dw * sx, dh * sy, false, by);
    S.nDemons++;
  }
  const demonUnit = () => Math.min(PH, PW * 0.8) / 180;
  // ---- the sprites graded into the grid scenes' light (Grid Mountains and Sunset Drive; the user's, 2026-11-30: they
  // looked pasted on): a tint towards the dusk, a haze of the horizon's colour the further off they stand, a rim of the
  // sunset along their top edges and of the pink grid along their bottom edges, a little of the grid's glow from below.
  // Done once per picture (or sheet cell), scene and distance onto its own canvas (compositing, no pixel work), the
  // picture itself as it is: its shape and cut-out never change. [tint, haze, glow from below, rims]
  const GRADES = { subtle: [0.18, 0.2, 0.12, 0.3], medium: [0.3, 0.32, 0.2, 0.5], strong: [0.45, 0.45, 0.3, 0.7] };
  let GRADE = "subtle";   // (the user's pick of three, 2026-11-30)
  const GCELLS = {}; let gId = 0;
  // how far off something standing with its feet on pixel row `by` is: 0 at the bottom of the screen, 1 at the
  // horizon or beyond (in thirds, so a walker has a few graded pictures, not one a row)
  const gradeFar = (by) => Math.round(Math.max(0, Math.min(1, (PH - by) / Math.max(1, PH - S.gradeHz))) * 3) / 3;
  // c: a canvas holding the picture (its own see-through parts are the cut-out); graded in place
  function gradeOnto(c, far) {
    const L = S.gradeL, G = GRADES[GRADE], w = c.width, h = c.height, x = c.getContext("2d"), mixc = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
    const keep = document.createElement("canvas"); keep.width = w; keep.height = h; keep.getContext("2d").drawImage(c, 0, 0);
    const tint = mixc([255, 255, 255], mixc(hex(L.sky[3]), hex(L.ground[0]), 0.5), G[0]), haze = mixc(hex(L.sky[3]), hex(L.sky[4]), 0.4), sun = mixc(hex(L.sun[1]), hex(L.sky[4]), 0.5), grid = hex(L.neon[0]);
    x.save();
    x.globalCompositeOperation = "multiply"; x.fillStyle = `rgb(${tint})`; x.fillRect(0, 0, w, h);
    x.globalCompositeOperation = "destination-in"; x.drawImage(keep, 0, 0);
    x.globalCompositeOperation = "source-atop";
    if (far > 0) { x.fillStyle = `rgba(${haze},${(G[1] * far).toFixed(3)})`; x.fillRect(0, 0, w, h); }
    const up = x.createLinearGradient(0, h, 0, h * 0.45);   // (the grid's glow from below)
    up.addColorStop(0, `rgba(${grid},${(G[2] * (1 - 0.5 * far)).toFixed(3)})`); up.addColorStop(1, `rgba(${grid},0)`);
    x.fillStyle = up; x.fillRect(0, 0, w, h);
    // the rims: the picture's edge pixels facing up (the sunset) and down (the grid), as an outline cut from the
    // picture itself shifted a little, laid over its own edge
    const t = Math.max(1, Math.round(Math.min(w, h) / 48)), r = document.createElement("canvas"); r.width = w; r.height = h;
    const rx = r.getContext("2d");
    for (const [dy, col, a] of [[t, sun, G[3]], [-t, grid, G[3] * 0.8 * (1 - 0.5 * far)]]) {
      rx.globalCompositeOperation = "copy"; rx.drawImage(keep, 0, 0);
      rx.globalCompositeOperation = "source-in"; rx.fillStyle = `rgb(${col})`; rx.fillRect(0, 0, w, h);
      rx.globalCompositeOperation = "destination-out"; rx.drawImage(keep, 0, dy);
      x.globalAlpha = a; x.drawImage(r, 0, 0); x.globalAlpha = 1;
    }
    x.restore();
    S.nGraded++;
    return c;
  }
  // a picture (or a cell of a sheet) graded for where it stands: [image, sx, sy] to draw from (as it was when grading's off)
  function gcell(img, sx, sy, sw, sh, by) {
    if (!S.gradeL || typeof document === "undefined" || !img) return [img, sx, sy];
    if (!img._gid) img._gid = ++gId;
    const far = gradeFar(by), key = S.gradeKey + "|" + img._gid + "," + sx + "," + sy + "," + sw + "," + sh + "," + far;
    let c = GCELLS[key];
    if (!c) {
      c = document.createElement("canvas"); c.width = Math.max(1, Math.round(sw)); c.height = Math.max(1, Math.round(sh));
      c.getContext("2d").drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
      GCELLS[key] = c = gradeOnto(c, far);
    }
    return [c, 0, 0];
  }
  // any sprite off a sheet onto c (as demon(), flip: mirrored)
  function sprite(img, d, c, cx, by, k, sx, sy, flip) {
    const dw = Math.max(1, Math.round(d[2] * k)), dh = Math.max(1, Math.round(d[3] * k)), x0 = Math.round(cx - dw / 2), y0 = Math.round(by - dh);
    const gp = gcell(img, d[0], d[1], d[2], d[3], by);
    c.imageSmoothingEnabled = false;
    if (flip) { c.save(); c.translate((x0 + dw) * sx, 0); c.scale(-1, 1); c.drawImage(gp[0], gp[1], gp[2], d[2], d[3], 0, y0 * sy, dw * sx, dh * sy); c.restore(); }
    else c.drawImage(gp[0], gp[1], gp[2], d[2], d[3], x0 * sx, y0 * sy, dw * sx, dh * sy);
    hats(c, img === S.rangImg ? "rangers" : img === S.ozImg ? "oozaru" : img === S.marioImg ? "mario" : "", d, x0 * sx, y0 * sy, dw * sx, dh * sy, flip, by);
    if (img === S.rangImg) S.nRang++; else if (img === S.ozImg) S.nOoz++; else S.nMario++;
  }

  // ---- Christmas (2026-12-02, the user's): each scene's Christmas version, over whatever look is on (Doom's, Mario's
  // ...): snow on Grid Mountains' peaks (the neon tree in front of its sun taken off, the user's); a sleigh and reindeer crossing Sunset
  // Drive's and Pastel Sea's sun now and then, fairy lights round the palms (and baubles on Pastel Sea's); snow and
  // fairy lights along Neon City's rooftops (Clock Town's and the C&C bases' too: found from the pictures' own top
  // edges, the pictures themselves untouched); a Santa hat on every character (HATS).
  // On while the Christmas theme's on (leading, or a holiday's with a song's theme) with its Shapes, unless Christmas
  // Versions is off (Thunderstorm's switch, one for both: the user's); or Christmas picked as a scene's look in the
  // visualiser menu. Plain held: none. Coming or going, a dip to dark and back, as a look changes
  function christmasOn(part) {
    try {
      if (typeof VizTheme === "undefined" || !VizTheme.id || !VizTheme.uses(part)) return false;
      const x = VizTheme.also ? VizTheme.also() : null;
      return VizTheme.id() === "christmas" || !!(x && (x.id || x) === "christmas");
    } catch (e) { return false; }
  }
  function xmasWanted() {
    const h = heldLook();
    if (h === "christmas") return true;
    if (h === "plain") return false;
    const st = VizCfg.c.storm;
    return !(st && st.xmasPics === false) && christmasOn("shapes");
  }
  const LIGHTS = [[255, 59, 59], [59, 255, 110], [255, 210, 59], [74, 168, 255]];   // (the fairy lights' colours, in turn)
  // where each character's hat sits, by its picture and cell ("x,y" of the cell on the sheet): [across, down (the brim's
  // bottom), the brim's width, (-1: its tip drooping left), (tilt, degrees)], in the picture's own pixels, each placed by
  // hand on the sprite and checked against it (scratch sheets, 2026-12-02); mirrored with the sprite. Goten's brim 13 and
  // Trunks' 15 on every step and the fingers touching (the user's: Goten's grew); Shenron's on his head, between the horns
  const HATS = {
    doom: { "0,0": [[24, 6, 11]], "160,0": [[13, 5, 8]] },
    rangers: { "0,0": [[25, 6, 9]], "51,0": [[50, 8, 10]], "126,0": [[51, 17, 9]], "204,0": [[45, 20, 9]], "279,0": [[31, 6, 9]], "336,0": [[37, 24, 9]], "440,0": [[50, 7, 10]],
      "516,0": [[40, 33, 9]], "588,0": [[38, 26, 9]], "658,0": [[36, 18, 9]], "722,0": [[51, 7, 10]], "866,0": [[24, 6, 9]], "914,0": [[25, 6, 9]], "969,0": [[24, 6, 9]],
      "1017,0": [[24, 40, 9]], "1080,0": [[26, 20, 9]] },
    oozaru: { "0,0": [[180, 76, 96, 1, 10]], "276,0": [[140, 52, 80, 1, -20]], "560,0": [[158, 84, 80, 1, -10]] },   // (on the 4x sheet: on his brow, tilted with his head)
    fusion: { "0,0": [[27, 8, 13]], "57,0": [[24, 10, 15]], "101,0": [[30, 10, 13]], "162,0": [[22, 8, 15]], "215,0": [[31, 10, 13]], "276,0": [[25, 8, 15]],
      "333,0": [[48, 8, 13]], "411,0": [[24, 8, 15]], "479,0": [[30, 8, 13]], "538,0": [[22, 22, 15]], "585,0": [[26, 10, 13]], "665,0": [[43, 10, 15]],
      "729,0": [[26, 9, 13]], "793,0": [[33, 10, 15]], "848,0": [[32, 10, 13]], "909,0": [[23, 8, 15]], "964,0": [[45, 18, 13], [125, 18, 15]] },
    gotenks: { "0,0": [[16, 11, 13]], "35,0": [[17, 11, 13]], "72,0": [[17, 10, 13]], "109,0": [[17, 10, 13]], "146,0": [[19, 10, 13]], "193,0": [[19, 11, 13]],
      "235,0": [[20, 10, 13]], "275,0": [[21, 10, 13]], "329,0": [[23, 9, 13]], "381,0": [[31, 11, 13]], "443,0": [[18, 10, 13]], "489,0": [[19, 9, 13]],
      "536,0": [[17, 10, 13]], "587,0": [[16, 9, 13]], "648,0": [[17, 9, 13]], "711,0": [[22, 8, 14, -1, -30]], "770,0": [[16, 9, 13]], "834,0": [[16, 10, 13]] },
    nimbus: { "0,0": [[84, 12, 18]], "114,0": [[96, 14, 18]], "240,0": [[102, 13, 18]], "372,0": [[85, 13, 18]], "489,0": [[99, 12, 18]], "618,0": [[92, 10, 18]],
      "741,0": [[107, 10, 18]], "879,0": [[106, 11, 18]] },
    mario: { "33,0": [[9, 1, 4]], "50,0": [[7, 5, 8, -1]], "83,0": [[12, 3, 6]], "100,0": [[8, 2, 7]], "117,0": [[4, 3, 6]], "134,0": [[8, 2, 5]], "169,0": [[15, 3, 9]] },
    horse: { "0,0": [[46, 23, 42]], "94,0": [[46, 23, 42]], "188,0": [[46, 23, 42]], "282,0": [[46, 23, 42]] },
    shenron: { "0,0": [[113, 43, 36]] }, shenronRed: { "0,0": [[117, 43, 36]] },
    boat: { "0,0": [[345, 445, 60]] }
  };
  // a Santa hat w pixels across the brim, pixel art, its tip drooping right: made once a size and kept (ox, oy: the
  // brim's bottom middle on it)
  const HAT_PICS = {};
  function hatPic(w) {
    w = Math.max(4, Math.round(w));
    if (HAT_PICS[w]) return HAT_PICS[w];
    const ch = Math.max(3, Math.round(w * 0.72)), bh = Math.max(1, Math.round(w * 0.22));
    const r = Math.max(1, Math.round(w * 0.11)), tip = Math.round(w * 1.06), drop = Math.round(ch * 0.56);
    const c = pixCanvas(tip + r + 1, ch + bh), x = c.getContext("2d");
    for (let y = 0; y < ch; y++) {
      const u = y / (ch - 1), left = Math.round(w * (0.65 - 0.59 * u)), right = Math.round(w * (0.74 + 0.17 * u));
      x.fillStyle = "#ce2439"; x.fillRect(left, y, right - left + 1, 1);
      const shade = Math.round((right - left) * 0.29);
      x.fillStyle = "#92203a"; x.fillRect(right - shade, y, shade + 1, 1);
      if (w >= 9 && u > 0.2 && u < 0.8) {
        x.fillStyle = "#f65957"; x.fillRect(left + 1, y, Math.max(1, Math.round(w * 0.07)), 1);
      }
    }
    // the folded tip hangs past the brim
    for (let y = 0; y <= drop; y++) {
      const u = y / drop, left = Math.round(w * 0.7 + (tip - w * 0.7) * u);
      x.fillStyle = y < drop / 2 ? "#e33a43" : "#ac2035";
      x.fillRect(left, y, 1 + Math.round(w * 0.15 * (1 - u)), 1);
    }
    for (let i = 0; i < w; i++) {
      const tuft = Math.floor(i / Math.max(2, Math.round(w / 7))) % 2;
      const top = ch - (bh > 1 ? tuft : 0);
      x.fillStyle = "#fff4ec"; x.fillRect(i, top, 1, ch + bh - top);
      if (bh > 1) { x.fillStyle = "#c8bed2"; x.fillRect(i, ch + bh - 1 - (bh > 4 ? tuft : 0), 1, 1 + (bh > 4 ? tuft : 0)); }
    }
    for (let y = -r; y <= r; y++) {
      const half = Math.round(Math.sqrt(r * r - y * y));
      x.fillStyle = y > r / 3 ? "#d4cada" : "#fff8ee"; x.fillRect(tip - half, drop + y, half * 2 + 1, 1);
    }
    c.ox = w / 2; c.oy = ch + bh;
    return (HAT_PICS[w] = c);
  }
  // the hats on a character just drawn onto c from cell d of its picture (file: its key in HATS), into the box dx, dy,
  // dw, dh (c's units), mirrored or not; by: its feet's row, to grade them with it in the grid scenes (null: not graded)
  function hats(c, file, d, dx, dy, dw, dh, flip, by) {
    const list = S.xmas && file && HATS[file] && HATS[file][d[0] + "," + d[1]];
    if (!list) return;
    const kx = dw / d[2], ky = dh / d[3];
    for (const h of list) {
      const q = d.hs || 1, pic = hatPic(h[2] * q), lean = (h[3] || 1) * (flip ? -1 : 1), rot = (h[4] || 0) * (flip ? -1 : 1) * Math.PI / 180;
      const gp = by != null ? gcell(pic, 0, 0, pic.width, pic.height, by) : [pic, 0, 0];
      c.save();
      c.translate(dx + (flip ? d[2] - h[0] * q : h[0] * q) * kx, dy + h[1] * q * ky);   // (q: a smaller sheet than the hats' own, as ozDraw's)
      if (rot) c.rotate(rot);
      c.scale(lean < 0 ? -kx : kx, ky);
      c.imageSmoothingEnabled = false;
      c.drawImage(gp[0], gp[1], gp[2], pic.width, pic.height, -pic.ox, -pic.oy, pic.width, pic.height);
      c.restore();
      S.nHats++;
    }
  }
  // the sleigh and its four reindeer, from behind the sun's side (pixel art, facing right; the lead's nose red): two
  // pictures, their legs one way and the other; drawn smooth-scaled to the scene's pixels
  const SLEIGH = [];
  function sleighPic(i) {
    if (SLEIGH[i]) return SLEIGH[i];
    const c = pixCanvas(46, 13), x = c.getContext("2d"), p = (a, b, w, h) => x.fillRect(a, b, w || 1, h || 1);
    x.fillStyle = "#14081f";
    p(1, 2, 3, 7); p(1, 5, 10, 4); p(4, 2, 5, 3); p(5, 1, 3, 1);     // (the sleigh, its sack)
    p(0, 10, 12, 1); p(12, 9); p(13, 8); p(3, 9); p(9, 9);             // (its runners)
    p(11, 6, 3, 1);                                                   // (the harness)
    for (let r = 0; r < 4; r++) {
      const o = 14 + r * 8, up = (r + i) % 2;
      p(o, 6, 6, 1); p(o + 1, 5, 4, 3); p(o + 5, 4, 1, 2); p(o + 6, 3, 2, 2); p(o + 8, 4); p(o + 4, 6, 4, 1);
      p(o + 6, 1); p(o + 7, 0); p(o + 5, 2); p(o + 4, 1);                // (antlers)
      if (up) { p(o, 8, 1, 2); p(o + 5, 8, 1, 2); p(o + 1, 10); p(o + 6, 10); } else { p(o + 1, 8, 1, 3); p(o + 4, 8, 1, 3); }
    }
    x.fillStyle = "#ff3030"; p(14 + 3 * 8 + 9, 4);                        // (the lead's red nose)
    return (SLEIGH[i] = c);
  }
  const SLEIGH_EVERY = 26, SLEIGH_FLY = 8;
  // where it is t seconds in: { x, y (fractions across and down), east } or null between its flights; each flight
  // the other way, over the sun at sx, sy (fractions)
  function sleighAt(t, sx, sy) {
    const r = ((t % (2 * SLEIGH_EVERY)) + 2 * SLEIGH_EVERY) % (2 * SLEIGH_EVERY), east = r < SLEIGH_EVERY, u = (r % SLEIGH_EVERY - 4) / SLEIGH_FLY;
    if (u < 0 || u >= 1) return null;
    const x = east ? -0.2 + 1.4 * u : 1.2 - 1.4 * u;
    return { x: x, y: sy - 0.05 + 0.08 * Math.pow((x - sx) / 0.7, 2), east: east };
  }
  function sleigh(g, f, sx, sy, W, H) {
    if (f.calm) return;                                   // (with Reduce Motion: none)
    const p = sleighAt(f.t, sx, sy);
    if (!p) return;
    const k = Math.max(1, Math.round(PW / 260)) * W / PW, pic = sleighPic(Math.floor(f.t * 6) % 2);
    g.save(); g.imageSmoothingEnabled = false;
    g.translate(p.x * W, p.y * H); g.scale(p.east ? k : -k, k * H / PH / (W / PW));
    g.drawImage(pic, -pic.width / 2, -pic.height / 2);
    g.restore();
    S.xmasSeen.push("sleigh");
  }

  // (Neon City: no Bowser there, the user's, 2026-11-27; a ? Block for its moon instead)
  // the Power Rangers theme's pieces (2026-11-28, from the Genesis game's sprite sheets the user found, ripped by Tom
  // Guycott): the Megazord standing behind the mountains (Grid Mountains) and the skyline (Sunset Drive), the Dragonzord
  // rising out of Pastel Sea (bigger, the user's, 2026-11-28; Goldar flying through the palms taken off, the user's).
  // One sheet, rangers-sprites.png: [x, y, w, h] on it. While the theme is on
  // with its Shapes
  // ([x, y, w, h, where the body stands across the frame: so poses of different widths keep their feet in one place])
  const RANG = { mega: [0, 0, 50, 76, 22], dragon: [51, 0, 74, 75, 45], goldarA: [126, 0, 77, 93, 49], goldarB: [204, 0, 74, 91, 45],
    goldarStand: [279, 0, 56, 81, 27], goldarSwing: [336, 0, 103, 87, 43], dragonHit: [440, 0, 75, 74, 35],
    goldarReady: [516, 0, 71, 97, 37], goldarOver: [588, 0, 69, 88, 38], goldarHurt: [658, 0, 63, 92, 34],
    dragonPunch: [722, 0, 88, 74, 47],
    mega2: [866, 0, 47, 77, 23], mega3: [914, 0, 54, 78, 24], mega4: [969, 0, 47, 78, 24], megaRaise: [1017, 0, 62, 108, 28], megaBolt: [1080, 0, 59, 89, 27] };   // (the sheet's last pose, the Dragonzord hurt, hangs its tail too low: not used)
  const RPIC = { img: null, ok: false };
  function rangPic() {
    if (!RPIC.img && typeof Image !== "undefined") {
      RPIC.img = new Image();
      RPIC.img.onload = function () { RPIC.ok = true; };
      RPIC.img.onerror = function () { setTimeout(function () { RPIC.img = null; }, 30000); };   // (not loaded, offline say: tried again in a while)
      RPIC.img.src = "rangers-sprites.png";
    }
    return RPIC.ok ? RPIC.img : null;
  }
  function rangWanted() {
    return looksAs(["rangers"], "shapes");
  }
  function rang(c, key, cx, by, k, sx, sy, flip) { if (S.rangImg) sprite(S.rangImg, RANG[key], c, cx, by, k, sx || 1, sy || 1, flip); }
  // the Megazord on the horizon, left of the sun (drawn before the mountains or skyline: behind them)
  // (standing behind the mountains or buildings right where he is, his feet a little below their tops there, so most of
  // him always shows, on a wide screen or a tall phone: the user's, 2026-11-28. front: the picture standing in front)
  // Animated from the sheet (the user's, 2026-11-28): he stands breathing, walks a few steps right, raises the Power
  // Sword (fire at its tip, then crackling with lightning), walks back; a round is MEGA_ROUND seconds. Still with Reduce Motion
  const MEGA_X = 0.22, MEGA_WALK = 0.1, MEGA_ROUND = 14, MEGA_STEPS = ["mega", "mega2", "mega3", "mega4"];
  function megaAt(t) {                                 // his pose, where across (a fraction), and which way he faces
    const ease = (a) => a * a * (3 - 2 * a), walk = (a) => MEGA_STEPS[Math.floor(a / 0.18) % 4];
    if (t < 3) return { key: "mega", x: MEGA_X, flip: false, bob: true };
    if (t < 6) return { key: walk(t - 3), x: MEGA_X + MEGA_WALK * ease((t - 3) / 3), flip: false };
    if (t < 7.5) return { key: "mega", x: MEGA_X + MEGA_WALK, flip: false, bob: true };
    if (t < 8) return { key: "megaRaise", x: MEGA_X + MEGA_WALK, flip: false };
    if (t < 9) return { key: Math.floor((t - 8) / 0.08) % 3 ? "megaBolt" : "megaRaise", x: MEGA_X + MEGA_WALK, flip: false };
    if (t < 9.5) return { key: "megaRaise", x: MEGA_X + MEGA_WALK, flip: false };
    if (t < 11) return { key: "mega", x: MEGA_X + MEGA_WALK, flip: false, bob: true };
    return { key: walk(t - 11), x: MEGA_X + MEGA_WALK * (1 - ease((t - 11) / 3)), flip: true };
  }
  function megazord(c, hz, f, front) {
    if (!S.rangImg) return;
    const m = f.calm ? { key: "mega", x: MEGA_X, flip: false } : megaAt(f.t % MEGA_ROUND), k = demonUnit(), d = RANG.mega;
    const x = Math.round(PW * m.x), top = skylineAt(front, Math.round(x - d[2] * k / 2), Math.round(x + d[2] * k / 2), hz);
    const by = Math.min(hz + 2, Math.round(top + d[3] * k * 0.22)) - (m.bob && Math.sin(f.t * 1.6) > 0.6 ? 1 : 0);
    rangAt(c, m.key, x, by, k, 1, 1, m.flip, 0);
    S.megaPose = m.key;
  }
  // how high the picture in front stands across x0..x1 (its tops' average row; the horizon where it's clear), worked out
  // once a picture (pictures here are remade at a new size); S.line where it can't be read
  function skylineAt(pic, x0, x1, hz) {
    if (!pic) return S.line;
    const key = x0 + "," + x1;                         // (kept for each place he's stood: he walks)
    if (pic.megaTop && key in pic.megaTop) return pic.megaTop[key];
    let top = S.line;
    try {
      const w = Math.max(1, Math.min(PW, x1) - Math.max(0, x0)), px = pic.getContext("2d").getImageData(Math.max(0, x0), 0, w, hz).data;
      let sum = 0;
      for (let x = 0; x < w; x++) { let y = 0; while (y < hz && px[(y * w + x) * 4 + 3] < 128) y++; sum += y; }
      top = sum / w;
    } catch (e) { /* (no pixels to read: the usual height) */ }
    if (!pic.megaTop) pic.megaTop = {};
    pic.megaTop[key] = top;
    return top;
  }
  // the Dragon Ball Z theme's Great Ape (2026-11-28, from the Oozaru sprite sheet the user found, reunified by
  // LSW-Sprite): Vegeta's (the user's: just him; the Super Saiyan and Baby Vegeta taken off): behind the
  // mountains (Grid Mountains) and the buildings (Neon City; in Sunset Drive Shenron instead, the user's); not at sea (the user's). Upscaled twice with Scale2x (the pixel-art doubling that rounds the stair-steps), then 4x more with xBR (tools/dev/upscale_oozaru.py, 2026-12-02, the user's: smoother on big screens; the 2x one in rollback), so drawn at 0.8 / OOZ_UP: about the
  // Megazord's size. He stands breathing and rages (arms up, pounding, shaking); his other frames began a Galick Gun with
  // no beam: not used (the user's). One sheet, oozaru-sprites.png: [x, y, w, h, where the body stands across the frame].
  // While the theme is on with its Shapes
  const OOZ_UP = 4;   // (the sheet's pixels to the 2x one's)
  const OOZ = { veg: [0, 0, 272, 368, 124], vegRoar: [276, 0, 280, 368, 128], vegPound: [560, 0, 280, 392, 128] };
  const OOZ_ROUND = 8, OOZ_RAGE = ["vegRoar", "vegPound"];
  const OPIC = { img: null, ok: false };
  function ozPic() {
    if (!OPIC.img && typeof Image !== "undefined") {
      OPIC.img = new Image();
      OPIC.img.onload = function () { OPIC.ok = true; };
      OPIC.img.onerror = function () { setTimeout(function () { OPIC.img = null; }, 30000); };   // (not loaded, offline say: tried again in a while)
      OPIC.img.src = "oozaru-sprites.png";
    }
    return OPIC.ok ? OPIC.img : null;
  }
  function ozWanted() {
    return looksAs(["dbz"], "shapes");
  }
  // a round (OOZ_ROUND seconds): stands breathing, rages, stands; still with Reduce Motion
  function ozAt(t) {
    if (t >= 5 && t < 7) return { key: OOZ_RAGE[Math.floor((t - 5) / 0.25) % 2], shake: true };
    return { key: "veg", bob: true };
  }
  function ozPose(f) { return f.calm ? { key: "veg" } : ozAt(f.t % OOZ_ROUND); }
  // him on c, feet at by, his body at x (poses of different widths keep their feet in one place)
  function ozDraw(c, m, f, x, by, k, sx, sy) {
    // (a device still holding the 2x sheet (211 across, before 2026-12-02) with this code: its cells a quarter the size and
    // drawn four times bigger, so he's the same size either way; never a 4x cell cut off a 2x picture)
    let d = OOZ[m.key];
    if (S.ozImg && (S.ozImg.naturalWidth || S.ozImg.width) && (S.ozImg.naturalWidth || S.ozImg.width) < 400) { d = d.map(function (v) { return v / OOZ_UP; }); d.hs = 1 / OOZ_UP; k *= OOZ_UP; }
    const off = (d[2] / 2 - d[4]) * k;
    const dx = m.shake ? (Math.floor(f.t * 20) % 2 ? 1 : -1) : 0, dy = m.bob && Math.sin(f.t * 1.6) > 0.6 ? 1 : 0;
    if (S.ozImg) sprite(S.ozImg, d, c, x + off + dx, by - dy, k, sx, sy, false);
    S.ozPose = m.key;
  }
  // behind the picture in front (front) where he is, as the Megazord, his legs down past the horizon, cut off there, so
  // he stands far off over it, never hovering on low hills
  function oozaru(c, hz, f, front, across) {
    if (!S.ozImg) return;
    const k = demonUnit() * 0.8 / OOZ_UP, d = OOZ.veg, x = Math.round(PW * across);
    const top = skylineAt(front, Math.round(x - d[2] * k / 2), Math.round(x + d[2] * k / 2), hz);
    const by = Math.min(Math.round(top + d[3] * k * 0.3), Math.round(hz + d[3] * k * 0.12));
    c.save(); c.beginPath(); c.rect(0, 0, PW, hz); c.clip();
    ozDraw(c, ozPose(f), f, x, by, k, 1, 1);
    c.restore();
  }
  // Grid Mountains: Goten and Trunks do the fusion dance on the floor, every step of it, then a flash and they're
  // Gotenks (Super Saiyan), who throws his punches and kicks over and over till the scene changes (the user's two
  // sheets, 2026-11-28, frames cut as they are). fusion-dance.png: Goten's and Trunks' eight steps in turn, then the
  // two of them touching fingers; gotenks.png: standing (0-5), punches (6-11), kicks (12-17). [x, y, w, h, the body's
  // x on it, the feet's y on it]. Each time the scene comes round, from the start; with Reduce Motion, Gotenks standing
  const FUSE = [[0, 0, 55, 121, 25, 120],
    [57, 0, 42, 120, 19, 119],
    [101, 0, 59, 120, 31, 119],
    [162, 0, 51, 118, 18, 117],
    [215, 0, 59, 115, 30, 114],
    [276, 0, 55, 112, 22, 111],
    [333, 0, 76, 115, 48, 114],
    [411, 0, 66, 111, 21, 110],
    [479, 0, 57, 115, 31, 114],
    [538, 0, 45, 111, 22, 110],
    [585, 0, 78, 115, 27, 114],
    [665, 0, 62, 112, 39, 111],
    [729, 0, 62, 115, 28, 114],
    [793, 0, 53, 111, 31, 110],
    [848, 0, 59, 119, 36, 118],
    [909, 0, 53, 119, 15, 118],
    [964, 0, 189, 106, 96, 105]];
  const GOTENKS = [[0, 0, 33, 66, 19, 65],
    [35, 0, 35, 66, 19, 65],
    [72, 0, 35, 65, 19, 64],
    [109, 0, 35, 64, 19, 63],
    [146, 0, 45, 63, 21, 62],
    [193, 0, 40, 69, 20, 68],
    [235, 0, 38, 61, 19, 60],
    [275, 0, 52, 61, 22, 60],
    [329, 0, 50, 55, 26, 54],
    [381, 0, 60, 63, 28, 62],
    [443, 0, 44, 64, 20, 63],
    [489, 0, 45, 63, 21, 62],
    [536, 0, 49, 56, 26, 55],
    [587, 0, 59, 57, 30, 56],
    [648, 0, 61, 60, 32, 59],
    [711, 0, 57, 40, 23, 39],
    [770, 0, 62, 50, 28, 49],
    [834, 0, 57, 50, 25, 49]];
  const FUSE_WAIT = 2.5, FUSE_STEP = 0.55, FUSE_HOLD = 1, FUSE_GAP = 56, FUSE_FLASH = FUSE_WAIT + 8 * FUSE_STEP + FUSE_HOLD;
  const GK_FIGHT = [[6, 0.4], [7, 0.25], [8, 0.3], [9, 0.35], [10, 0.2], [11, 0.25], [12, 0.25], [13, 0.25], [14, 0.4], [15, 0.35], [16, 0.35], [17, 0.4], [6, 0.5]];
  const GK_FIGHT_T = GK_FIGHT.reduce((a, q) => a + q[1], 0);
  // what's showing u seconds into the scene: { kids: step 0-7, or 8 the fingers touching } or { gk: frame }
  function fuseAt(u, calm) {
    if (calm) return { gk: 0 };
    if (u < FUSE_FLASH + WISH_GONE / 1000) {
      if (u < FUSE_WAIT) return { kids: 0 };
      const i = Math.floor((u - FUSE_WAIT) / FUSE_STEP);
      return { kids: Math.min(8, i) };
    }
    let v = u - FUSE_FLASH - WISH_GONE / 1000;
    v %= GK_FIGHT_T;                                 // (the whole round of moves over and over, the user's, 2026-11-28)
    for (const q of GK_FIGHT) { if (v < q[1]) return { gk: q[0], fight: true }; v -= q[1]; }
    return { gk: 6, fight: true };
  }
  function fuseDraw(g, img, d, x, base, k, sx, sy) {
    const w = d[2] * k, h = d[3] * k, gp = gcell(img, d[0], d[1], d[2], d[3], base);
    g.drawImage(gp[0], gp[1], gp[2], d[2], d[3], (x - d[4] * k) * sx, (base - d[5] * k) * sy, w * sx, h * sy);
    hats(g, GOTENKS.indexOf(d) >= 0 ? "gotenks" : "fusion", d, (x - d[4] * k) * sx, (base - d[5] * k) * sy, w * sx, h * sy, false, base);
  }
  function fusion(g, hz, f, sx, sy) {
    if (!S.ozImg) return;
    const kids = loadPic("fusion-dance.png"), gk = loadPic("gotenks.png");
    if (!kids || !gk) return;
    const m = fuseAt((S.now - S.gridAt) / 1000, f.calm), base = hz + (PH - hz) * 0.42, X = PW * 0.66, k = (PH - hz) * 0.46 / 118;
    S.fusePose = m.gk !== undefined ? "gotenks" + (m.fight ? "-fight" : "") : "kids" + m.kids;
    g.save(); g.imageSmoothingEnabled = true;
    g.fillStyle = "rgba(0,0,0,0.35)";                // (a shadow on the floor under them)
    g.beginPath(); g.ellipse(X * sx, base * sy, (m.kids !== undefined ? FUSE_GAP + 30 : 30) * k * sx, 4 * k * sy, 0, 0, Math.PI * 2); g.fill();
    if (m.kids === 8) fuseDraw(g, kids, FUSE[16], X, base, k, sx, sy);
    else if (m.kids !== undefined) { fuseDraw(g, kids, FUSE[m.kids * 2], X - FUSE_GAP * k, base, k, sx, sy); fuseDraw(g, kids, FUSE[m.kids * 2 + 1], X + FUSE_GAP * k, base, k, sx, sy); }
    else { const kg = k * 1.1 * 118 / 62; fuseDraw(g, gk, GOTENKS[m.gk], X, base, kg, sx, sy); }
    g.restore();
    S.nFuse++;
  }
  // Sunset Drive: the green Shenron in Vegeta's place (the user's picture, 2026-11-28, the green one cut off its white,
  // nothing else changed), central, up in front of the sun and behind the skyline, his tail down past the horizon;
  // floating up and down a little (still with Reduce Motion). shenron.png, drawn at full resolution. Each time Sunset
  // Drive comes round, by chance, him or the red one off the same picture, the Black Star Dragon Balls his (the
  // user's, 2026-11-28; even odds)
  const SHENS = { green: { src: "shenron.png", balls: "dragon-balls.png", w: 218, h: 316, glow: ["255,220,120", "255,150,40", "255,230,140", "255,170,60"] },
    red: { src: "shenron-red.png", balls: "dragon-balls-black.png", w: 220, h: 316, glow: ["255,120,100", "200,30,40", "255,140,120", "220,40,50"] } };   // (the Black Star ones glow red)
  const SPICS = {};
  function loadPic(src) {
    let p = SPICS[src];
    if (!p) { p = SPICS[src] = { img: null, ok: false }; if (typeof Image !== "undefined") { p.img = new Image(); p.img.onload = function () { p.ok = true; }; p.img.onerror = function () { setTimeout(function () { if (SPICS[src] === p) delete SPICS[src]; }, 30000); }; p.img.src = src; } }
    return p.ok ? p.img : null;
  }
  const shenNow = () => SHENS[S.shenRed ? "red" : "green"];
  function shenPic() { return loadPic(shenNow().src); }
  // before Sunset Drive changes scene (taking turns, or the scene changed): the screen flashes, Shenron is gone and the
  // seven Dragon Balls (dragon-balls.png, off the user's picture: one to seven stars) gather where he was, glowing, then
  // scatter across the sky as streaks of light (the user's, 2026-11-28); then the usual dip. Not with Reduce Motion
  // and coming in: as the dip lifts on Sunset Drive, the same flash, and there he is (the user's, 2026-11-28)
  const WISH = 3200, WISH_GONE = 150, BALL = [17, 16], IN_AT = 450;
  function ballsPic() { return loadPic(shenNow().balls); }
  function wishy(calm) { return !calm && (ozWanted() || holyWanted()) && KEYS[S.scene] === "drive"; }   // (Christian's: the beam of light)
  // where ball i is (pixel units), u seconds into the wish, around (cx, cy); null once gone off the screen
  function ballAt(i, u, cx, cy) {
    const go = 1 + i * 0.04, spin = (t) => i * Math.PI * 2 / 7 + t * 1.2;
    const e = Math.min(1, Math.max(0, (u - WISH_GONE / 1000) / 0.5)), r = 16 * e * (2 - e);
    if (u < go) { const b = spin(u); return { x: cx + Math.cos(b) * r, y: cy + Math.sin(b) * r * 0.8, v: 0 }; }
    // (then off they fly, each the way it was round the ring, all a little upwards: over the sky, not into the road)
    const b0 = spin(go), x0 = cx + Math.cos(b0) * r, y0 = cy + Math.sin(b0) * r * 0.8;
    const b = Math.atan2(-(Math.abs(Math.sin(b0)) * 0.7 + 0.35), Math.cos(b0)), p = (u - go) / 1.6, d = p * p * PW * 0.9;
    const x = x0 + Math.cos(b) * d, y = y0 + Math.sin(b) * d;
    return x < -20 || x > PW + 20 || y < -20 ? null : { x: x, y: y, v: p, b: b };
  }
  function dragonBalls(g, u, cx, cy, k, sx, sy) {
    const img = ballsPic();
    if (!img || u < WISH_GONE / 1000) return;
    const bw = BALL[0] * k, bh = BALL[1] * k;
    for (let i = 0; i < 7; i++) {
      const q = ballAt(i, u, cx, cy);
      if (!q) continue;
      const X = q.x * sx, Y = q.y * sy, glow = bw * (1.6 + 0.3 * Math.sin(u * 9 + i)) * sx;
      if (q.v > 0) {                                   // (its streak of light behind it)
        const tl = Math.min(1, q.v * 1.5) * PW * 0.25, tx = X - Math.cos(q.b) * tl * sx, ty = Y - Math.sin(q.b) * tl * sy;
        const lg = g.createLinearGradient(X, Y, tx, ty);
        const gl = shenNow().glow;
        lg.addColorStop(0, "rgba(" + gl[0] + ",0.85)"); lg.addColorStop(1, "rgba(" + gl[1] + ",0)");
        g.strokeStyle = lg; g.lineWidth = bh * 0.7 * sy; g.lineCap = "round";
        g.beginPath(); g.moveTo(X, Y); g.lineTo(tx, ty); g.stroke();
      }
      const rg = g.createRadialGradient(X, Y, 0, X, Y, glow);
      rg.addColorStop(0, "rgba(" + shenNow().glow[2] + ",0.7)"); rg.addColorStop(1, "rgba(" + shenNow().glow[3] + ",0)");
      g.fillStyle = rg; g.fillRect(X - glow, Y - glow, glow * 2, glow * 2);
      g.imageSmoothingEnabled = false;
      g.drawImage(img, i * BALL[0], 0, BALL[0], BALL[1], X - bw * sx / 2, Y - bh * sy / 2, bw * sx, bh * sy);
      g.imageSmoothingEnabled = true;
      S.nBalls++;
    }
  }
  // ---- Christian's (a request the user passed on, 2026-11-28), only with the theme and its Shapes. Grid Mountains: a
  // cross on the peak, the sun behind it, its rays fanning out; Sunset Drive: a dove over now and then, and before a
  // scene change a beam of light coming down onto the road (a flash as it ends, then the dip); Neon City: a neon cross
  // on the tallest buildings; Pastel Sea: Jesus walking on the water towards the sun, his reflection under him; any
  // scene at night: the stars making a cross now and then. With Reduce Motion: the cross, the neon and him standing
  // still; no dove, beam, flash or star cross
  function holyWanted() {
    return looksAs(["christian"], "shapes");
  }
  const HOLY_DOVE = [17, 7], HOLY_WALK = [30, 24], HOLY_STARS = [33, 6];   // (each: [every, for] seconds)
  // the sun's rays, fanning out round (cx, cy) and turning slowly
  function holyRays(g, cx, cy, r, f) {
    const n = 14, turn = f.calm ? 0 : f.t * 0.04, a = 0.1 + 0.07 * S.lift, far = (f.W + f.H) * 0.8;
    const gr = g.createRadialGradient(cx, cy, r * 0.5, cx, cy, far);
    gr.addColorStop(0, "rgba(255,228,160," + a.toFixed(3) + ")"); gr.addColorStop(0.45, "rgba(255,210,140," + (a * 0.4).toFixed(3) + ")"); gr.addColorStop(1, "rgba(255,200,130,0)");
    g.save(); g.globalCompositeOperation = "lighter"; g.fillStyle = gr; g.beginPath();
    for (let i = 0; i < n; i++) { const b = turn + i * TAU / n, w = TAU / n * 0.3; g.moveTo(cx, cy); g.arc(cx, cy, far, b - w, b + w); g.closePath(); }
    g.fill(); g.restore();
    S.holy.push("rays");
  }
  // where on the near ridge the cross stands: its highest point near the middle (pixel units)
  function holyPeak(hz) {
    let bx = PW >> 1, by = PH;
    for (let x = Math.round(PW * 0.44); x <= Math.round(PW * 0.56); x++) {
      const y = hz - Math.max(S.ridge[x % PW] * PH * 0.7, S.ridge2[(x + 37) % PW] * PH * 0.8);
      if (y < by) { by = y; bx = x; }
    }
    return [bx, Math.round(by) + 2];
  }
  // the cross on the peak, dark against the sun, a gold edge where the light catches it (pixel units, its foot at base)
  function holyCross(c, cx, base, h) {
    const w = Math.round(h * 0.6), t = Math.max(3, Math.round(h * 0.12)), arm = base - Math.round(h * 0.73), x0 = Math.round(cx - t / 2), ax = Math.round(cx - w / 2);
    c.fillStyle = "#ffd36a";
    c.fillRect(x0 - 1, base - h - 1, t + 2, h + 1); c.fillRect(ax - 1, arm - 1, w + 2, t + 2);
    c.fillStyle = "#16081f";
    c.fillRect(x0, base - h, t, h); c.fillRect(ax, arm, w, t);
    S.holy.push("cross");
  }
  // the dove with the olive leaf, facing right; d: its size; w: its wings (-1 down .. 1 up)
  function holyDoveAt(x, d, w) {
    const wing = (ox, s, col) => {
      x.fillStyle = col; x.beginPath(); x.moveTo(ox, -d * 0.03);
      x.quadraticCurveTo(ox - d * 0.02, -d * 0.04 - d * 0.28 * w * s, ox - d * 0.12, -d * 0.05 - d * 0.44 * w * s);
      x.quadraticCurveTo(ox - d * 0.22, -d * 0.03 - d * 0.22 * w * s, ox - d * 0.16, d * 0.02);
      x.closePath(); x.fill();
    };
    wing(d * 0.04, 0.85, "#cfcac0");
    x.fillStyle = "#e9e6de"; x.beginPath(); x.moveTo(-d * 0.16, 0); x.lineTo(-d * 0.34, -d * 0.05); x.lineTo(-d * 0.35, d * 0.06); x.closePath(); x.fill();
    x.fillStyle = "#f7f5ef"; x.beginPath(); x.ellipse(0, 0, d * 0.2, d * 0.075, -0.08, 0, TAU); x.fill();
    x.beginPath(); x.arc(d * 0.19, -d * 0.05, d * 0.06, 0, TAU); x.fill();
    x.fillStyle = "#d9a04f"; x.beginPath(); x.moveTo(d * 0.24, -d * 0.06); x.lineTo(d * 0.29, -d * 0.04); x.lineTo(d * 0.24, -d * 0.025); x.closePath(); x.fill();
    x.strokeStyle = "#4b6b2a"; x.lineWidth = d * 0.014; x.beginPath(); x.moveTo(d * 0.27, -d * 0.04); x.quadraticCurveTo(d * 0.34, -d * 0.02, d * 0.4, d * 0.05); x.stroke();
    x.fillStyle = "#7a9a40";
    for (const l of [[0.31, -0.02, 0.5], [0.35, 0.02, -0.4], [0.39, 0.05, 0.9]]) { x.beginPath(); x.ellipse(d * l[0], d * l[1], d * 0.035, d * 0.013, l[2], 0, TAU); x.fill(); }
    wing(0, 1, "#fbfaf6");
  }
  // Sunset Drive's dove: across the sky, left to right, now and then; t: seconds; null when not over
  function holyDove(t, hz) {
    const ph = t % HOLY_DOVE[0];
    if (ph > HOLY_DOVE[1]) return null;
    const u = ph / HOLY_DOVE[1];
    return { x: -PW * 0.1 + u * PW * 1.2, y: hz * (0.32 - 0.1 * Math.sin(Math.PI * u)), flap: Math.sin(t * 8) };
  }
  // the beam of light coming down onto the road before Sunset Drive's scene change (the wish's time); u: 0 .. 1
  function holyBeam(g, W, H, u) {
    const e = Math.min(1, u / 0.35), down = H * 0.93 * e * (2 - e), a = Math.min(1, u / 0.12) * (u > 1 ? Math.max(0, 1 - (u - 1) * 6) : 1) * (0.7 + 0.3 * Math.min(1, u * 1.2));
    if (a <= 0.001) return;
    const cx = W / 2, w0 = W * 0.02, w1 = W * (0.02 + 0.08 * e);
    g.save(); g.globalCompositeOperation = "lighter";
    const gr = g.createLinearGradient(0, 0, 0, down);
    gr.addColorStop(0, "rgba(255,250,230," + (0.18 * a).toFixed(3) + ")"); gr.addColorStop(1, "rgba(255,238,180," + (0.6 * a).toFixed(3) + ")");
    g.fillStyle = gr; g.beginPath(); g.moveTo(cx - w0, 0); g.lineTo(cx + w0, 0); g.lineTo(cx + w1, down); g.lineTo(cx - w1, down); g.closePath(); g.fill();
    g.fillStyle = "rgba(255,255,245," + (0.5 * a).toFixed(3) + ")";
    g.beginPath(); g.moveTo(cx - w0 * 0.3, 0); g.lineTo(cx + w0 * 0.3, 0); g.lineTo(cx + w1 * 0.3, down); g.lineTo(cx - w1 * 0.3, down); g.closePath(); g.fill();
    if (e >= 1) {                                    // (where it lands: a pool of light on the road)
      const r = W * 0.16, pg = g.createRadialGradient(cx, down, 0, cx, down, r);
      pg.addColorStop(0, "rgba(255,244,200," + (0.6 * a).toFixed(3) + ")"); pg.addColorStop(1, "rgba(255,230,170,0)");
      g.fillStyle = pg; g.save(); g.translate(cx, down); g.scale(1, 0.28); g.translate(-cx, -down); g.fillRect(cx - r, down - r, r * 2, r * 2); g.restore();
    }
    g.restore();
    S.holy.push("beam");
  }
  // the near row's tallest buildings, each the tallest within 0.4 of a screen either way (they go along with it)
  function holyTall(lay) {
    if (lay.holy) return lay.holy;
    const out = [], L = lay.L;
    for (const b of lay.b) {
      const c = b.x + b.w / 2;
      if (lay.b.every((o) => o === b || o.h < b.h || Math.min(Math.abs(o.x + o.w / 2 - c), L - Math.abs(o.x + o.w / 2 - c)) > PW * 0.4)) out.push(b);
    }
    return (lay.holy = out);
  }
  // a neon cross standing on a roof (full size; cx, roof: where), and faintly upside down in the water
  function holyNeon(g, cx, roof, h, sy, f, Y) {
    const a = 1 + 0.25 * S.lift, lw = Math.max(1.5, 2.2 * f.dpr * Math.max(1, f.W / 900)), col = [255, 214, 110];
    const path = (y0, dir) => () => { g.moveTo(cx, y0); g.lineTo(cx, y0 - dir * h); g.moveTo(cx - h * 0.3, y0 - dir * h * 0.7); g.lineTo(cx + h * 0.3, y0 - dir * h * 0.7); };
    neon(g, col, a, lw, path(roof - sy, 1));
    neon(g, col, a * 0.25, lw, path(Y + (Y - roof) + sy, -1));
    S.holy.push("neon");
  }
  // Pastel Sea: where he is on the way out to the sun; t: seconds; null between walks. z: how far (1 near)
  function holyWalk(t, calm) {
    const ph = calm ? HOLY_WALK[1] * 0.3 : t % HOLY_WALK[0];
    if (ph > HOLY_WALK[1]) return null;
    const p = ph / HOLY_WALK[1], z = 1 + 7 * p;
    return { p: p, z: z, step: calm ? 0 : t * 4.2, a: calm ? 1 : Math.max(0, Math.min(1, p / 0.05, (1 - p) / 0.12)) };
  }
  // him from behind (y up from his feet, h tall): a white robe, a red mantle over one shoulder, hair to his shoulders
  function holyMan(g, h, step) {
    const s = Math.sin(step) * 0.025 * h, P = (pts, col) => { g.fillStyle = col; g.beginPath(); pts.forEach((q, i) => (i ? g.lineTo(q[0] * h, q[1] * h) : g.moveTo(q[0] * h, q[1] * h))); g.closePath(); g.fill(); };
    const halo = g.createRadialGradient(0, -0.86 * h, 0, 0, -0.86 * h, 0.32 * h);
    halo.addColorStop(0, "rgba(255,236,170,0.75)"); halo.addColorStop(1, "rgba(255,236,170,0)");
    g.fillStyle = halo; g.fillRect(-0.32 * h, -1.18 * h, 0.64 * h, 0.64 * h);
    P([[-0.15, -0.76], [-0.27, -0.43], [-0.21, -0.41], [-0.1, -0.68]], "#ded5c6");   // (his arms a little out, open)
    P([[0.15, -0.76], [0.27, -0.43], [0.21, -0.41], [0.1, -0.68]], "#ded5c6");
    g.fillStyle = "#c99a74"; g.beginPath(); g.arc(-0.245 * h, -0.4 * h, 0.03 * h, 0, TAU); g.arc(0.245 * h, -0.4 * h, 0.03 * h, 0, TAU); g.fill();
    g.fillStyle = "#efe8dc"; g.beginPath(); g.moveTo(-0.15 * h, -0.79 * h); g.lineTo(0.15 * h, -0.79 * h); g.lineTo(0.22 * h + s, 0); g.lineTo(-0.22 * h + s, 0); g.closePath(); g.fill();
    P([[0.06, -0.79], [0.15, -0.79], [0.22, 0], [0.1, 0]], "rgba(150,120,150,0.28)");
    P([[-0.16, -0.8], [-0.02, -0.8], [0.19, -0.3], [0.15, -0.14], [-0.04, -0.24], [-0.17, -0.5]], "#9c2f3a");   // (the mantle)
    P([[-0.08, -0.88], [-0.095, -0.74], [0, -0.72], [0.095, -0.74], [0.08, -0.88]], "#4a2e1a");                 // (his hair)
    g.fillStyle = "#4a2e1a"; g.beginPath(); g.arc(0, -0.88 * h, 0.08 * h, 0, TAU); g.fill();
  }
  function holySea(g, hz, f, sx, sy) {
    const w = holyWalk(f.t, f.calm);
    if (!w) return;
    const s = 1 / w.z, x = PW * (0.62 - 0.12 * s), y = hz + (PH - 5 - hz) * s, h = (PH - hz) * 0.72 * s;
    if (h < 2 || w.a <= 0) return;
    g.save(); g.globalAlpha = w.a * 0.32; g.translate(x * sx, y * sy); g.scale(1, -0.55); holyMan(g, h * sy, w.step); g.restore();   // (his reflection)
    g.save(); g.globalAlpha = w.a * 0.6; g.strokeStyle = "rgba(255,240,230,0.8)"; g.lineWidth = Math.max(1, sy * 0.5 * s);
    for (let i = 0; i < 2; i++) { const r = (0.26 + 0.14 * i + (f.calm ? 0 : (f.t * 0.6) % 0.14)) * h * sy; g.beginPath(); g.ellipse(x * sx, y * sy, r, r * 0.22, 0, 0, TAU); g.stroke(); }
    g.restore();
    g.save(); g.globalAlpha = w.a; g.translate(x * sx, y * sy); holyMan(g, h * sy, w.step); g.restore();
    S.holy.push("jesus");
  }
  // the night's stars making a cross a while, somewhere up in the sky
  function holyStars(g, f, hz, sx, sy) {
    const ph = f.t % HOLY_STARS[0], n = Math.floor(f.t / HOLY_STARS[0]);
    if (ph > HOLY_STARS[1]) return;
    const a = Math.sin(Math.PI * ph / HOLY_STARS[1]), cx = PW * (0.18 + 0.64 * hash(n, 5)), top = hz * (0.08 + 0.1 * hash(n, 9)), d = hz * 0.085;
    const at = [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [-2, 1.4], [-1, 1.4], [1, 1.4], [2, 1.4]];
    for (let i = 0; i < at.length; i++) {
      const X = (cx + at[i][0] * d * 0.62) * sx, Y = (top + at[i][1] * d) * sy, k = sx * (1.1 + 0.35 * Math.sin(f.t * 3 + i)), gl = k * 3;
      const rg = g.createRadialGradient(X, Y, 0, X, Y, gl);
      rg.addColorStop(0, "rgba(255,226,150," + (0.45 * a).toFixed(3) + ")"); rg.addColorStop(1, "rgba(255,226,150,0)");
      g.fillStyle = rg; g.fillRect(X - gl, Y - gl, gl * 2, gl * 2);
      g.fillStyle = "rgba(255,250,232," + a.toFixed(3) + ")";
      g.fillRect(X - k, Y - k * 0.3, k * 2, k * 0.6); g.fillRect(X - k * 0.3, Y - k, k * 0.6, k * 2);
    }
    S.holy.push("stars");
  }
  function shenron(g, hz, f, sx, sy) {
    if (!S.ozImg) return;
    const img = shenPic();
    if (!img) return;
    const SHEN = shenNow(), k = Math.min(hz * 1.1 / SHEN.h, PW * 0.45 / SHEN.w), w = SHEN.w * k, h = SHEN.h * k;
    const top = hz * 0.06 + (f.calm ? 0 : Math.sin(f.t * 0.7) * 1.5);
    if (!f.calm && S.now - S.inAt < IN_AT + WISH_GONE) return;   // (not yet: he flashes in as the scene comes up)
    if (S.wishAt >= 0 && S.now - S.wishAt >= WISH_GONE) { dragonBalls(g, (S.now - S.wishAt) / 1000, PW / 2, top + h * 0.38, k, sx, sy); return; }
    g.save(); g.beginPath(); g.rect(0, 0, PW * sx, hz * sy); g.clip();
    g.imageSmoothingEnabled = true;
    g.drawImage(gcell(img, 0, 0, img.width, img.height, hz)[0], (PW / 2 - w / 2) * sx, top * sy, w * sx, h * sy);
    hats(g, SHEN === SHENS.red ? "shenronRed" : "shenron", [0, 0, img.width, img.height], (PW / 2 - w / 2) * sx, top * sy, w * sx, h * sy, false, hz);
    g.restore();
    S.nShen++;
  }
  // Neon City: behind the buildings (the lower part of him behind the usual rooftops, as the city fight)
  function ozCity(c, f, sx, sy) {
    if (!S.ozImg) return;
    const hz = Math.round(PH * look.city.hz), d = OOZ.veg;
    // (as big as the Dragonzord and Goldar in their fight, his legs down behind the rooftops: the user's, 2026-11-28)
    let k = demonUnit() * 1.15 / OOZ_UP, by = 0;
    for (let i = 0; i < 2; i++) { by = Math.min(hz - 2, Math.round(S.line + d[3] * 0.38 * k)); k = Math.min(k, (by - 4) / OOZ.vegPound[3]); }   // (the tallest pose kept on screen)
    ozDraw(c, ozPose(f), f, Math.round(PW * 0.3), by, k, sx, sy);
  }
  // Pastel Sea: two Saiyan pods flying across the sky over the horizon (2026-11-28), one way, then a while later the
  // other, from the user's eye-pod sprite sheet (GBA style): its eight "accelerate, east" frames as they are, played
  // back and forth so the trail flickers; mirrored to fly west. On the pixel canvas at about their own size, behind the palms
  // ([x, y, w, h, the pod's middle across, down] on saiyan-pod.png)
  const POD = [[0, 0, 40, 31, 28, 16], [41, 0, 44, 31, 32, 16], [86, 0, 45, 31, 32, 16], [132, 0, 44, 31, 33, 16], [177, 0, 45, 31, 33, 16],
    [223, 0, 47, 31, 35, 16], [271, 0, 47, 31, 35, 16], [319, 0, 46, 31, 35, 17]], POD_ROUND = 16, POD_FLY = 6;
  const PPIC = { img: null, ok: false };
  function podPic() {
    if (!PPIC.img && typeof Image !== "undefined") {
      PPIC.img = new Image();
      PPIC.img.onload = function () { PPIC.ok = true; };
      PPIC.img.onerror = function () { setTimeout(function () { PPIC.img = null; }, 30000); };   // (not loaded, offline say: tried again in a while)
      PPIC.img.src = "saiyan-pod.png";
    }
    return PPIC.ok ? PPIC.img : null;
  }
  // where the pair are at t (seconds) on a PW x PH screen with its horizon at hz: null between passes; else the lead
  // pod's place and heading (angle, radians, of its flight); passes alternate left to right, right to left
  function podsAt(t, hz) {
    const r = ((t % (2 * POD_ROUND)) + 2 * POD_ROUND) % (2 * POD_ROUND), back = r >= POD_ROUND, u = (r % POD_ROUND) / POD_FLY;
    if (u >= 1) return null;
    const x0 = back ? PW * 1.15 : -PW * 0.15, x1 = back ? -PW * 0.15 : PW * 1.15, y0 = hz * 0.2, y1 = hz * 0.3;   // (high in the sky: the user's)
    return { x: x0 + (x1 - x0) * u, y: y0 + (y1 - y0) * u, angle: Math.atan2(y1 - y0, x1 - x0) };
  }
  function saiyanPods(c, hz, f) {
    if (!S.ozImg || f.calm) return;                   // (with Reduce Motion: none)
    const img = podPic(), p = podsAt(f.t, hz);
    if (!img || !p) return;
    const k = demonUnit() * 0.8, west = Math.cos(p.angle) < 0, dir = west ? -1 : 1;
    c.imageSmoothingEnabled = false;
    for (let i = 0; i < 2; i++) {                    // (the second a little behind and below the first)
      const u = Math.floor(f.t * 10) + i * 3, n = POD.length, fr = POD[(u % (2 * n - 2)) < n ? u % (2 * n - 2) : 2 * n - 2 - u % (2 * n - 2)];
      const x = p.x - dir * i * 22 * k, y = p.y + i * 16 * k, w = Math.round(fr[2] * k), h = Math.round(fr[3] * k);
      const left = Math.round(x - (west ? fr[2] - fr[4] : fr[4]) * k), top = Math.round(y - fr[5] * k);
      if (west) { c.save(); c.translate(left + w, 0); c.scale(-1, 1); c.drawImage(img, fr[0], fr[1], fr[2], fr[3], 0, top, w, h); c.restore(); }
      else c.drawImage(img, fr[0], fr[1], fr[2], fr[3], left, top, w, h);
      S.nPod++;
    }
  }
  // Pastel Sea: Goku on the Flying Nimbus across the sky (the user's sprite sheet, 2026-11-28), its eight "move east"
  // frames as they are (lifted off the sheet's blue), looping; mirrored going west. Never on screen with the pods (the
  // user's): he flies in the gaps between their passes, the other way to the pass before. Drawn on the screen itself,
  // smooth, behind the palms. ([x, y, w, h, his middle across] on nimbus.png; his feet at its bottom)
  const NIMBUS = [[0, 0, 111, 90, 79], [114, 0, 123, 90, 90], [240, 0, 129, 90, 95], [372, 0, 114, 90, 80], [489, 0, 126, 90, 91],
    [618, 0, 120, 90, 85], [741, 0, 135, 90, 100], [879, 0, 138, 90, 105]], NIMBUS_FROM = 8, NIMBUS_FLY = 6;
  const NPIC = { img: null, ok: false };
  function nimbusPic() {
    if (!NPIC.img && typeof Image !== "undefined") {
      NPIC.img = new Image();
      NPIC.img.onload = function () { NPIC.ok = true; };
      NPIC.img.onerror = function () { setTimeout(function () { NPIC.img = null; }, 30000); };   // (not loaded, offline say: tried again in a while)
      NPIC.img.src = "nimbus.png";
    }
    return NPIC.ok ? NPIC.img : null;
  }
  // where he is at t (seconds): null when he's not flying; else his place and which way (east: true)
  function nimbusAt(t, hz) {
    const r = ((t % (2 * POD_ROUND)) + 2 * POD_ROUND) % (2 * POD_ROUND), east = r >= POD_ROUND, u = (r % POD_ROUND - NIMBUS_FROM) / NIMBUS_FLY;
    if (u < 0 || u >= 1) return null;
    const x0 = east ? -PW * 0.2 : PW * 1.2, x1 = east ? PW * 1.2 : -PW * 0.2;
    return { x: x0 + (x1 - x0) * u, y: hz * 0.74 + Math.sin(u * Math.PI * 2) * hz * 0.02, east: east };
  }
  function nimbus(g, hz, f, sx, sy) {
    if (!S.ozImg || f.calm) return;                   // (with Reduce Motion: none)
    const img = nimbusPic(), p = nimbusAt(f.t, hz);
    if (!img || !p) return;
    const fr = NIMBUS[Math.floor(f.t * 10) % NIMBUS.length], k = demonUnit() * 26 / 90;   // (about 26 pixels high, as on a 180-high screen)
    g.imageSmoothingEnabled = true;
    g.save();
    g.translate(p.x * sx, p.y * sy);
    g.scale((p.east ? 1 : -1) * k * sx, k * sy);
    g.drawImage(img, fr[0], fr[1], fr[2], fr[3], -fr[4], -fr[3], fr[2], fr[3]);
    hats(g, "nimbus", fr, -fr[4], -fr[3], fr[2], fr[3], false, null);
    g.restore();
    S.nNim++;
  }
  // Pastel Sea: Kame House's island out on the water, left of the sun (the user's picture, cut out by Codex, 2026-11-28,
  // drawn as it is, coloured a little to the dusk): in front of the sea's glints, behind the palms, sitting in the water: a faint reflection under it
  // and the surf breaking round its beach. kame-house.png is the picture cropped to the island
  const KAME = { w: 1246, h: 884, cx: 623, base: 874, beachY: 800, beachA: 628, beachB: 84, x: 0.28, wide: 80 };   // (pixels on it; x: across the screen; wide: pixels across on a 180-high screen)
  const KPIC = { img: null, ok: false };
  function kamePic() {
    if (!KPIC.img && typeof Image !== "undefined") {
      KPIC.img = new Image();
      KPIC.img.onload = function () { KPIC.ok = true; };
      KPIC.img.onerror = function () { setTimeout(function () { KPIC.img = null; }, 30000); };   // (not loaded, offline say: tried again in a while)
      KPIC.img.src = "kame-house.png";
    }
    return KPIC.ok ? KPIC.img : null;
  }
  // the island coloured to the dusk (the user's pick of three, "Light", 2026-11-28): multiplied by a tint a third of
  // the way from white to the look's sky and sea, then the sun's side lit warm. Done once per look onto its own
  // canvas; the picture itself stays as it is
  const KGRADE = [0.35, 0.25];   // (how far to the dusk tint; how warm the sun's side)
  function kameGraded(img, L) {
    const gr = KGRADE;
    if (typeof document === "undefined") return img;
    const key = L.sky[3] + L.ground[0];
    if (KPIC.key === key) return KPIC.graded;
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const x = c.getContext("2d"), mixc = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
    const sky = hex(L.sky[3]), sea = hex(L.ground[0]), dusk = mixc(sky, sea, 0.5), tint = mixc([255, 255, 255], dusk, gr[0]);
    x.drawImage(img, 0, 0);
    x.globalCompositeOperation = "multiply"; x.fillStyle = `rgb(${tint})`; x.fillRect(0, 0, c.width, c.height);
    x.globalCompositeOperation = "destination-in"; x.drawImage(img, 0, 0);
    const sun = hex(L.sun[1]), lg = x.createLinearGradient(c.width, 0, c.width * 0.25, 0);   // (the sun's to the right)
    lg.addColorStop(0, `rgba(${sun},${gr[1]})`); lg.addColorStop(1, `rgba(${sun},0)`);
    x.globalCompositeOperation = "source-atop"; x.fillStyle = lg; x.fillRect(0, 0, c.width, c.height);
    KPIC.key = key; KPIC.graded = c;
    return c;
  }
  // ---- Halo's (the user's, 2026-11-28; Pastel Sea first, then every scene): the ring rising out of the horizon into the sky (the user's
  // picture, halo-ring.png, only cropped), and no sun (the theme's glow is off to the left). Drawn onto the sky's
  // pixel layer, behind the clouds, so the water reflects it; coloured to the dusk once per look and size (a tint a
  // third of the way to the dusk, a haze of the horizon's colour low down, the sun's side warm), the picture unchanged
  const RING = { w: 994, h: 1390, foot: 1332, x: 0.5 }, HRING = {};   // (HRING: each scene's graded ring)
  function haloWanted() {
    return looksAs(["halo"], "shapes");
  }
  function ringGraded(L, w, h) {
    const img = loadPic("halo-ring.png");
    if (!img || typeof document === "undefined") return null;
    const key = L.sky[3] + L.ground[0] + w + "x" + h;
    if (HRING[key]) return HRING[key];
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const x = c.getContext("2d"), mixc = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
    // (how far to the dusk: a third for Pastel Sea, more the darker the scene's sky at the horizon, up to two thirds for Neon City)
    const lum = (c) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255, far = Math.max(0.35, Math.min(0.65, 0.35 + (lum(hex(look.sea.sky[3])) - lum(hex(L.sky[3]))) * 1.2));
    const dusk = mixc(hex(L.sky[3]), hex(L.ground[0]), 0.5), tint = mixc([255, 255, 255], dusk, far), haze = hex(L.sky[4]), sun = hex(L.sun[1]), high = hex(L.sky[1]);
    x.imageSmoothingEnabled = true; x.drawImage(img, 0, 0, w, h);
    x.globalCompositeOperation = "multiply"; x.fillStyle = `rgb(${tint})`; x.fillRect(0, 0, w, h);
    x.globalCompositeOperation = "destination-in"; x.drawImage(img, 0, 0, w, h);
    x.globalCompositeOperation = "source-atop";
    const hg = x.createLinearGradient(0, 0, 0, h);   // (the horizon's haze low down)
    hg.addColorStop(0, `rgba(${haze},0)`); hg.addColorStop(0.6, `rgba(${haze},0.08)`); hg.addColorStop(1, `rgba(${haze},0.4)`);
    x.fillStyle = hg; x.fillRect(0, 0, w, h);
    const tg = x.createLinearGradient(0, 0, 0, h * 0.6);   // (fading into the sky's own colour high up)
    tg.addColorStop(0, `rgba(${high},0.45)`); tg.addColorStop(1, `rgba(${high},0)`);
    x.fillStyle = tg; x.fillRect(0, 0, w, h * 0.6);
    const lg = x.createLinearGradient(0, 0, w * 0.75, 0);   // (the sun's to the left)
    lg.addColorStop(0, `rgba(${sun},0.22)`); lg.addColorStop(1, `rgba(${sun},0)`);
    x.fillStyle = lg; x.fillRect(0, 0, w, h);
    HRING[key] = c;
    return c;
  }
  // onto the sky's layer (pixel units), its top off the top of the screen. Its widest row (RING.foot, the flare's
  // tips) on the horizon and the curved hem under it cut off, so it goes on down below the sea (the user's, 2026-11-28:
  // no gaps of sky under the tips)
  function haloRing(c, hz, L) {
    const h = Math.round(hz * 1.12), w = Math.round(h * RING.w / RING.h), img = ringGraded(L, w, h);
    if (!img) return;
    c.save(); c.beginPath(); c.rect(0, 0, PW, hz); c.clip();
    c.drawImage(img, Math.round(PW * RING.x - w / 2), hz - Math.round(h * RING.foot / RING.h));
    c.restore();
    S.nRing++;
  }
  // ---- Zelda's (the user's, 2026-11-28; the pictures in StormAmp Media, cut as they are): the Triforce for the sun in
  // Grid Mountains and Sunset Drive; Neon City: Clock Town and its falling moon; Sunset Drive:
  // Link on his horse from behind for the car (zelda-horse.png: the sheet's four Walk Up frames) and the castle for the
  // skyline (zelda-castle.png); Pastel Sea: Link sailing his boat (zelda-boat.png), bobbing, with a reflection. The
  // castle and the boat coloured to the dusk like Kame House ("Light"); Link as he is. Still with Reduce Motion
  const ZHORSE = { w: 94, h: 198, n: 4 }, ZCASTLE = { w: 1305, h: 1012 }, ZBOAT = { w: 734, h: 724 }, ZGRADED = {};
  function zeldaWanted() {
    return looksAs(["zelda"], "shapes");
  }
  // a picture at a size, coloured to the scene's dusk (a third of the way, like Kame House), made once per scene and size
  function zGraded(src, L, w, h) {
    const img = loadPic(src);
    if (!img || typeof document === "undefined") return null;
    const key = src + L.sky[3] + L.ground[0] + w + "x" + h + S.gradeKey;
    if (ZGRADED[key]) return ZGRADED[key];
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const x = c.getContext("2d"), mixc = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
    if (S.gradeL) { x.imageSmoothingEnabled = true; x.drawImage(img, 0, 0, w, h); return (ZGRADED[key] = gradeOnto(c, 1)); }   // (Grid Mountains, Sunset Drive: graded as on the horizon)
    const tint = mixc([255, 255, 255], mixc(hex(L.sky[3]), hex(L.ground[0]), 0.5), 0.35);
    x.imageSmoothingEnabled = true; x.drawImage(img, 0, 0, w, h);
    x.globalCompositeOperation = "multiply"; x.fillStyle = `rgb(${tint})`; x.fillRect(0, 0, w, h);
    x.globalCompositeOperation = "destination-in"; x.drawImage(img, 0, 0, w, h);
    return (ZGRADED[key] = c);
  }
  // the Triforce where the sun was (full size): three plain gold triangles, no outline (the user's), a strong gold glow
  // round it; r: as the sun's radius (its top r above cy, its foot r/2 below)
  function triforce(g, cx, cy, r, cols, glow) {
    const c = cols.map(hex), s = r * Math.sqrt(3), top = cy - r, foot = cy + r / 2, mid = (top + foot) / 2;
    const halo = g.createRadialGradient(cx, cy, r * 0.3, cx, cy, r * 2);
    halo.addColorStop(0, css([255, 214, 90], 0.6 * glow)); halo.addColorStop(0.5, css([255, 190, 70], 0.22 * glow)); halo.addColorStop(1, css(c[2], 0));
    g.fillStyle = halo; g.fillRect(cx - r * 2.1, cy - r * 2.1, r * 4.2, r * 4.2);
    const tri = (ax, ay, bx, by, qx, qy) => { g.moveTo(ax, ay); g.lineTo(bx, by); g.lineTo(qx, qy); g.closePath(); };
    const path = () => {
      g.beginPath();
      tri(cx, top, cx - s / 4, mid, cx + s / 4, mid);
      tri(cx - s / 4, mid, cx - s / 2, foot, cx, foot);
      tri(cx + s / 4, mid, cx, foot, cx + s / 2, foot);
    };
    path(); g.fillStyle = "#ffcf33"; g.fill();
    S.nTri++; S.triSeen = Date.now();   // (the Zelda effects' Triforce moment left out while this one's showing: triShown)
  }
  // Link on his horse going up the road, from behind, where the car was (pixel layer); its shadow on the road
  function zeldaHorse(c, f, x, w, by) {
    const img = loadPic("zelda-horse.png");
    if (!img) return false;
    const h = Math.round(PH * 0.27), ww = Math.round(h * ZHORSE.w / ZHORSE.h), fr = f.calm ? 0 : Math.floor(f.t * 7) % ZHORSE.n;
    c.save(); c.imageSmoothingEnabled = true;
    const gp = gcell(img, fr * ZHORSE.w, 0, ZHORSE.w, ZHORSE.h, by);
    c.drawImage(gp[0], gp[1], gp[2], ZHORSE.w, ZHORSE.h, Math.round(x + w / 2 - ww / 2), by - h, ww, h);
    hats(c, "horse", [fr * ZHORSE.w, 0, ZHORSE.w, ZHORSE.h], Math.round(x + w / 2 - ww / 2), by - h, ww, h, false, by);
    c.restore();
    S.car = [(by - h) / PH, by / PH]; S.zFrame = fr; S.nLink++;
    return true;
  }
  // the castle on the horizon for Sunset Drive's skyline (pixel layer)
  function zeldaCastle(c, hz, L) {
    const h = Math.round(hz * 0.5), w = Math.round(h * ZCASTLE.w / ZCASTLE.h), img = zGraded("zelda-castle.png", L, w, h);
    if (!img) return;
    c.drawImage(img, Math.round(PW / 2 - w / 2), hz + 2 - h);
    S.nCastle++;
  }
  // Link on his boat out on Pastel Sea, rocking on the swell, his reflection under him (full size)
  function zeldaBoat(g, hz, f, sx, sy, L) {
    const wp = Math.round(PW * 0.24), hp = Math.round(wp * ZBOAT.h / ZBOAT.w), img = zGraded("zelda-boat.png", L, Math.round(wp * sx), Math.round(hp * sy));
    if (!img) return;
    const X = PW * 0.5 * sx, B = (hz + (PH - hz) * 0.42 + (f.calm ? 0 : Math.sin(f.t * 1.3) * 0.8)) * sy, rock = f.calm ? 0 : Math.sin(f.t * 0.9) * 0.035;
    const w = img.width, h = img.height, Hz = hz * sy;
    g.save(); g.beginPath(); g.rect(0, Hz, PW * sx, PH * sy - Hz); g.clip();   // (its reflection, only in the water)
    g.globalAlpha = 0.22; g.translate(X, B); g.scale(1, -0.5); g.rotate(-rock); g.drawImage(img, -w / 2, -h * 0.97);
    hats(g, "boat", [0, 0, ZBOAT.w, ZBOAT.h], -w / 2, -h * 0.97, w, h, false, null);
    g.restore();
    g.save(); g.translate(X, B); g.rotate(rock); g.drawImage(img, -w / 2, -h * 0.97); hats(g, "boat", [0, 0, ZBOAT.w, ZBOAT.h], -w / 2, -h * 0.97, w, h, false, null); g.restore();
    S.nBoat++;
  }
  // ---- Command & Conquer's (2026-11-28, the user's go-ahead; the sprites rendered by StormAmp from the user's model
  // downloads, credits in vizshapes.js: the Obelisk StooPidIcus's CC BY-NC, the Kirov SIpriv's, the Mammoth Mike
  // Colonnese's). Grid Mountains: the Obelisk of Light on the peak, charging and firing its red beam onto the floor now
  // and then, Tiberium glowing on the grid, now and then the ion cannon striking. Sunset Drive: the Mammoth tank from
  // behind for the car, the Kirov drifting over. Neon City: the hammer and sickle for the sun off to the left, Tesla coils
  // on the tallest buildings, arcing on the beat. Pastel Sea: an Allied aircraft carrier, a jet off it now and then. Reduce Motion:
  // no beams, strikes or arcs, the Kirov still
  const OB_TIP = [0.63, 0.05], CNC_OB = [80, 140], CNC_TANK = [112, 66], CNC_KIROV = [128, 72];
  function cncWanted() {
    return looksAs(["cnc"], "shapes");
  }
  const TIB = [[120, 255, 90], [40, 200, 60], [190, 255, 150]], TIB_BLUE = [[120, 200, 255], [40, 120, 235], [190, 230, 255]];
  // a Tiberium crystal cluster (full size): a few tall shards (green, or blue with TIB_BLUE), their foot at (x, y), h tall,
  // glowing with lv
  function tibCluster(g, x, y, h, lv, seed, TIB_ = TIB) {
    const TIB = TIB_, n = 3 + (seed % 3);
    g.save(); g.globalCompositeOperation = "lighter";
    const gl = g.createRadialGradient(x, y - h * 0.3, 0, x, y - h * 0.3, h * 1.3);
    gl.addColorStop(0, css(TIB[0], 0.35 + 0.4 * lv)); gl.addColorStop(1, css(TIB[1], 0));
    g.fillStyle = gl; g.fillRect(x - h * 1.3, y - h * 1.6, h * 2.6, h * 2.6);
    g.restore();
    for (let i = 0; i < n; i++) {
      const u = hash(seed, i), dx = (i - (n - 1) / 2) * h * 0.28 + (u - 0.5) * h * 0.1, hh = h * (0.55 + 0.45 * hash(seed, i + 7)), wd = h * 0.13, lean = (u - 0.5) * 0.5;
      g.fillStyle = css(mix(TIB[1], TIB[2], 0.2 + 0.5 * lv));
      g.beginPath(); g.moveTo(x + dx - wd, y); g.lineTo(x + dx + lean * hh - wd * 0.2, y - hh); g.lineTo(x + dx + lean * hh + wd * 0.3, y - hh * 0.92); g.lineTo(x + dx + wd, y); g.closePath(); g.fill();
      g.fillStyle = css(TIB[2], 0.55 + 0.4 * lv); g.fillRect(x + dx + lean * hh * 0.5 - wd * 0.15, y - hh * 0.8, Math.max(1, wd * 0.3), hh * 0.5);   // (its lit edge)
    }
  }
  // the clusters made once (6 shapes, green and blue, glow and all, 96 px tall, foot at 1.3 h across and 1.6 h down) and
  // drawn scaled: the whole floor's worth would be too many to draw shard by shard every frame
  const TIB_SPR = [];
  function tibSprite(blue, v) {
    const k = (blue ? 6 : 0) + v;
    if (TIB_SPR[k]) return TIB_SPR[k];
    const h = 96, c = document.createElement("canvas"); c.width = c.height = Math.ceil(h * 2.6);
    tibCluster(c.getContext("2d"), h * 1.3, h * 1.6, h, 0.5, v * 37 + 3, blue ? TIB_BLUE : TIB);
    return (TIB_SPR[k] = c);
  }
  // the Obelisk of Light on Grid Mountains' peak (pixel layer), coloured to the dusk; its tip kept for the beam
  function cncObelisk(c, hz, L) {
    const pk = holyPeak(hz), h = Math.round(Math.min(hz * 0.46, PW * 0.42)), w = Math.round(h * CNC_OB[0] / CNC_OB[1]), img = zGraded("cnc-obelisk.png", L, w, h);
    if (!img) return;
    const x = Math.round(pk[0] - w * 0.42), y = pk[1] - h + Math.round(h * 0.22);   // (sunk into the peak, behind the near ridge: it had floated, the user's)
    c.drawImage(img, x, y);
    S.obTip = [x + w * OB_TIP[0], y + h * OB_TIP[1]];
    S.cncSeen.push("obelisk");
  }
  // its tip glowing red, charging up and firing onto the floor every 9 s (full size, over the floor); calm: just the glow
  function cncBeam(g, f, W, H, Y) {
    if (!S.obTip) return;
    const tx = S.obTip[0] * W / PW, ty = S.obTip[1] * H / PH, per = 9, k = Math.floor(f.t / per), p = f.calm ? 0 : f.t - k * per;
    const charge = p > 7 && p < 8.6 ? (p - 7) / 1.6 : 0, fire = p >= 8.6 && p < 9 ? 1 - (p - 8.6) / 0.4 : 0, r = Math.min(W, H) * (0.02 + 0.03 * charge + 0.04 * fire);
    g.save(); g.globalCompositeOperation = "lighter";
    const gl = g.createRadialGradient(tx, ty, 0, tx, ty, r * 2.2);
    gl.addColorStop(0, css([255, 200, 190], 0.6 + 0.4 * Math.max(charge, fire))); gl.addColorStop(0.3, css([255, 40, 40], 0.5 + 0.4 * charge)); gl.addColorStop(1, css([255, 0, 0], 0));
    g.fillStyle = gl; g.fillRect(tx - r * 2.2, ty - r * 2.2, r * 4.4, r * 4.4);
    if (fire > 0) {
      const ex = W * (0.18 + 0.64 * hash(k, 3)), ey = Y + (H - Y) * (0.25 + 0.4 * hash(k, 5)), lw = Math.max(2, Math.min(W, H) * 0.012) * (0.5 + fire);
      for (const [col, wd] of [[[255, 30, 30], lw * 2.4], [[255, 120, 100], lw], [[255, 240, 230], lw * 0.35]]) { g.strokeStyle = css(col, 0.5 + 0.5 * fire); g.lineWidth = wd; g.beginPath(); g.moveTo(tx, ty); g.lineTo(ex, ey); g.stroke(); }
      const hr = Math.min(W, H) * 0.08 * (1.2 - fire * 0.4), hg = g.createRadialGradient(ex, ey, 0, ex, ey, hr);
      hg.addColorStop(0, css([255, 220, 180], 0.9 * fire)); hg.addColorStop(0.4, css([255, 60, 30], 0.6 * fire)); hg.addColorStop(1, css([255, 0, 0], 0));
      g.fillStyle = hg; g.fillRect(ex - hr, ey - hr, hr * 2, hr * 2);
      S.cncSeen.push("beam");
    }
    g.restore();
  }
  // Tiberium all over the grid floor (the user's, 2026-11-29: fill the whole grid, green and blue, less blue), coming at
  // you with it (full size): far rows first so the near ones stand in front; spaced wider further off so the far rows
  // stay a field rather than a crowd; a quarter or so blue; lite: thinner
  function cncTiberium(g, f, W, H, Y) {
    const ph = S.off % 1, base = Math.floor(S.off), big = Math.min(H, W * 0.6) * 0.15, thin = f.lite ? 1.6 : 1;
    let blue = 0;
    for (let j = 51; j >= 0; j--) {                 // (half-steps: the near rows twice as thick; past 8 out, whole steps only)
      const row = 2 * base + j, z = 1 + j / 2 - ph; if (z <= 0.35 || (j & 1 && z > 8)) continue;
      const q = 0.9 / z, y = Y + (H - Y) * q; if (y > H + 20) continue;
      const sp = (0.7 + 0.2 * z) * thin, n = Math.ceil((3.2 / q + 1) / sp);
      for (let i = -n; i <= n; i++) {
        if (hash(row * 3 + 1, i + 500) < 0.15) continue;
        const x = W / 2 + (i + (hash(row, i + 900) - 0.5) * 0.8) * sp * W * 0.16 * q, h = big * q * (0.7 + 0.5 * hash(row, i + 1300));
        if (x < -h * 1.3 || x > W + h * 1.3) continue;
        const isBlue = hash(row, i + 1700) < 0.28, band = Math.max(0, Math.min(47, Math.floor(48 * x / W)));
        g.globalAlpha = 0.6 + 0.4 * (f.lv ? Math.min(1, f.lv[band] * 1.3) : 0.4);
        g.drawImage(tibSprite(isBlue, Math.floor(hash(row, i + 2100) * 6)), x - h * 1.3, y - h * 1.6, h * 2.6, h * 2.6);
        if (isBlue) blue++;
      }
    }
    g.globalAlpha = 1;
    S.cncSeen.push("tib"); if (blue) S.cncSeen.push("bluetib");
  }
  // the ion cannon: every 40 s a beam from the sky onto the floor, a flash and a ring going out (full size)
  function cncIon(g, f, W, H, Y) {
    if (f.calm) return;
    const per = 40, k = Math.floor((f.t + 25) / per), p = f.t + 25 - k * per;
    if (p > 1.8) return;
    const x = W * (0.25 + 0.5 * hash(k, 9)), y = Y + (H - Y) * (0.2 + 0.3 * hash(k, 11)), on = p < 0.5 ? p / 0.5 : 1, out = p > 1.1 ? Math.max(0, 1 - (p - 1.1) / 0.7) : 1, a = on * out;
    g.save(); g.globalCompositeOperation = "lighter";
    const lw = Math.min(W, H) * (p < 0.5 ? 0.004 : 0.03) * out;
    for (const [col, wd] of [[[90, 160, 255], lw * 2.2], [[190, 225, 255], lw], [[255, 255, 255], lw * 0.4]]) { g.strokeStyle = css(col, 0.8 * a); g.lineWidth = Math.max(1, wd); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, y); g.stroke(); }
    if (p > 0.5) {
      const q = (p - 0.5) / 1.3, rr = Math.min(W, H) * (0.05 + 0.35 * q);
      g.strokeStyle = css([150, 200, 255], 0.8 * (1 - q)); g.lineWidth = Math.max(1, Math.min(W, H) * 0.01 * (1 - q));
      g.beginPath(); g.ellipse(x, y, rr, rr * 0.28, 0, 0, TAU); g.stroke();
      const fl = g.createRadialGradient(x, y, 0, x, y, Math.min(W, H) * 0.2);
      fl.addColorStop(0, css([230, 240, 255], 0.9 * out)); fl.addColorStop(1, css([120, 170, 255], 0));
      g.fillStyle = fl; g.fillRect(x - Math.min(W, H) * 0.2, y - Math.min(W, H) * 0.2, Math.min(W, H) * 0.4, Math.min(W, H) * 0.4);
    }
    g.restore();
    S.cncSeen.push("ion");
  }
  // the Mammoth tank from behind where the car was (pixel layer), seen from low like the car (the user's: from higher it
  // sat goofy), its shadow on the road, rocking a pixel now and then
  function cncTank(c, f, x, w, by) {
    const img = loadPic("cnc-mammoth.png");
    if (!img) return false;
    const ww = Math.round(w * 0.95), hh = Math.round(ww * CNC_TANK[1] / CNC_TANK[0]), b = f.calm ? 0 : (Math.floor(f.t * 2.5) % 3 === 0 ? 1 : 0);
    c.fillStyle = "rgba(6,2,12,0.55)"; c.fillRect(Math.round(x + w / 2 - ww * 0.48), by - 2, Math.round(ww * 0.96), 3);   // (its shadow)
    c.save(); c.imageSmoothingEnabled = true; c.drawImage(gcell(img, 0, 0, img.width, img.height, by)[0], Math.round(x + w / 2 - ww / 2), by - hh - b, ww, hh); c.restore();
    S.car = [(by - hh) / PH, by / PH];
    S.cncSeen.push("tank");
    return true;
  }
  // the Kirov drifting slowly over Sunset Drive from right to left, bobbing (full size, behind the skyline)
  function cncKirov(g, hz, f, sx, sy, L) {
    const wp = Math.round(PW * 0.3), hp = Math.round(wp * CNC_KIROV[1] / CNC_KIROV[0]), img = zGraded("cnc-kirov.png", L, Math.round(wp * sx), Math.round(hp * sy));
    if (!img) return;
    const per = 75, p = f.calm ? 0.35 : (f.t % per) / per, X = (PW * 1.25 - PW * 1.5 * p) * sx, Yk = (hz * 0.3 + (f.calm ? 0 : Math.sin(f.t * 0.6) * 1.2)) * sy;
    g.drawImage(img, X - img.width / 2, Yk - img.height / 2);
    S.cncSeen.push("kirov");
  }
  // the hammer and sickle for Neon City's sun (the user's picture, cnc-hammer.png, as it is), a red glow behind it (full size)
  function cncHammer(g, cx, cy, r) {
    const img = loadPic("cnc-hammer.png");
    const gl = g.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 2.2);
    gl.addColorStop(0, "rgba(255,70,40,0.5)"); gl.addColorStop(1, "rgba(255,40,30,0)");
    g.fillStyle = gl; g.fillRect(cx - r * 2.2, cy - r * 2.2, r * 4.4, r * 4.4);
    if (!img) return;
    g.save(); g.imageSmoothingEnabled = true; g.drawImage(img, cx - r, cy - r * img.height / img.width, r * 2, r * 2 * img.height / img.width); g.restore();
    S.cncSeen.push("hammer");
  }
  // the Allies' eagle (the user's transparent logo, as it is) for the sun, with a gold glow
  function cncEagle(g, cx, cy, r) {
    const img = loadPic("cnc-allied-logo.png");
    const gl = g.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 2.2);
    gl.addColorStop(0, "rgba(255,200,60,0.45)"); gl.addColorStop(1, "rgba(255,170,40,0)");
    g.fillStyle = gl; g.fillRect(cx - r * 2.2, cy - r * 2.2, r * 4.4, r * 4.4);
    if (!img) return;
    const w = r * 2.3, h = w * img.height / img.width;
    g.save(); g.imageSmoothingEnabled = true; g.drawImage(img, cx - w / 2, cy - h / 2, w, h); g.restore();
    S.cncSeen.push("eagle");
  }
  // Yuri's emblem (the user's three-piece logo, made the hammer and sickle's yellow, the user's) for the sun, a purple glow
  function cncYuri(g, cx, cy, r) {
    const img = loadPic("cnc-yuri-logo.png");
    const gl = g.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 2.2);
    gl.addColorStop(0, "rgba(190,90,255,0.45)"); gl.addColorStop(1, "rgba(150,60,230,0)");
    g.fillStyle = gl; g.fillRect(cx - r * 2.2, cy - r * 2.2, r * 4.4, r * 4.4);
    if (!img) return;
    const w = r * 2.1, h = w * img.height / img.width;
    g.save(); g.imageSmoothingEnabled = true; g.drawImage(img, cx - w / 2, cy - h / 2, w, h); g.restore();
    S.cncSeen.push("yurilogo");
  }
  // a Prism Tower's beam: straight, white at its heart, pale blue round it
  function prismBeam(g, x0, y0, x1, y1, f) {
    const lw = Math.max(1.5, 2.4 * f.dpr * Math.max(1, f.W / 900));
    neon(g, [170, 215, 255], 1.1 + 0.4 * S.lift, lw, () => { g.moveTo(x0, y0); g.lineTo(x1, y1); });
    S.cncSeen.push("prismbeam");
  }
  function zap(g, x0, y0, x1, y1, seed, f, col) {   // (col: Yuri's psychic arcs, purple)
    const n = 8, lw = Math.max(1.5, 2.6 * f.dpr * Math.max(1, f.W / 900)), dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
    neon(g, col || [200, 225, 255], 1.1 + 0.4 * S.lift, lw, () => {
      g.moveTo(x0, y0);
      for (let i = 1; i < n; i++) { const u = i / n, o = (hash(seed, i) - 0.5) * len * 0.22; g.lineTo(x0 + dx * u - dy / len * o, y0 + dy * u + dx / len * o); }
      g.lineTo(x1, y1);
    });
    S.cncSeen.push("arc");
  }
  // an Allied aircraft carrier out on Pastel Sea (the user's, 2026-11-28, for the Tiberium island): the side view, bow to
  // the left, from the user's newer sheet ("Allied Aircraft Carrier Sprite Sheet"; cnc-carrier.png, cut out as it is),
  // coloured to the dusk like Kame House
  // or, taking turns with it at random each time Pastel Sea comes up, the Soviet dreadnought from the user's other sheet
  // (cnc-dreadnought.png, its side view, bow to the left), a missile going up off it now and then
  const CNC_CARRIER = [431, 169], CARRIER_DECK = [0.06, 0.6], CNC_DREAD = [436, 170], DREAD_SILO = [0.56, 0.4];
  function cncCarrier(g, hz, f, sx, sy, L) {
    const hp = heldPart();
    if (hp === "carrier" || hp === "dread") { S.dread = hp === "dread"; S.shipFor = S.inAt || 0; }   // (held from the menu)
    else if (S.shipFor !== (S.inAt || 0)) { S.shipFor = S.inAt || 0; S.dread = R() < 0.5; }   // (which ship: a fresh pick each visit)
    const D = S.dread ? CNC_DREAD : CNC_CARRIER, Lc = Math.round(PW * 0.42), Hc = Math.round(Lc * D[1] / D[0]), img = zGraded(S.dread ? "cnc-dreadnought.png" : "cnc-carrier.png", L, Math.round(Lc * sx), Math.round(Hc * sy));
    if (!img) return;
    const X = PW * 0.6, B = hz + (PH - hz) * 0.22 + (f.calm ? 0 : Math.sin(f.t * 0.7) * 0.4), x0 = X - Lc / 2, y0 = B - Hc * 0.92;
    g.save(); g.beginPath(); g.rect(0, hz * sy, PW * sx, (PH - hz) * sy); g.clip();   // (its reflection, only in the water)
    g.globalAlpha = 0.22; g.translate(x0 * sx, B * sy); g.scale(1, -0.6); g.drawImage(img, 0, -img.height * 0.92);
    g.restore();
    g.drawImage(img, x0 * sx, y0 * sy);
    if (S.dread) { dreadMissile(g, f, x0 + Lc * DREAD_SILO[0], y0 + Hc * DREAD_SILO[1], sx, sy); S.cncSeen.push("dreadnought"); return; }
    const deck = Hc * CARRIER_DECK[1];
    // a jet off the bow now and then, climbing away to the left, its afterburner glowing (not with Reduce Motion)
    if (!f.calm) {
      const per = 16, p = f.t % per;
      if (p < 3.5) {
        const q = p / 3.5, jx = (x0 + Lc * (0.2 - 0.14 * Math.min(1, q * 4)) - q * PW * 0.4) * sx, jy = (y0 + deck - 2 - q * q * PH * 0.3) * sy, js = Math.max(3, PW * 0.022) * sx;
        g.save(); g.translate(jx, jy); g.rotate(-0.25 * q);
        g.fillStyle = "#2a2e36"; g.beginPath(); g.moveTo(-js * 1.6, 0); g.lineTo(js, -js * 0.35); g.lineTo(js, js * 0.35); g.closePath(); g.fill();
        g.fillStyle = "#2a2e36"; g.beginPath(); g.moveTo(-js * 0.2, 0); g.lineTo(js * 0.6, -js * 0.9); g.lineTo(js * 0.8, 0); g.closePath(); g.fill();
        const gl = g.createRadialGradient(js * 1.1, 0, 0, js * 1.1, 0, js * 1.2); gl.addColorStop(0, "rgba(255,200,120,0.9)"); gl.addColorStop(1, "rgba(255,120,40,0)");
        g.fillStyle = gl; g.fillRect(-js * 0.2, -js * 1.2, js * 2.6, js * 2.4);
        g.restore();
        S.cncSeen.push("jet");
      }
    }
    S.cncSeen.push("carrier");
  }
  // the dreadnought's missile: up off its deck, arcing over to the left with a smoke trail, every 14 s (not with Reduce Motion)
  function dreadMissile(g, f, mx, my, sx, sy) {
    if (f.calm) return;
    const p = f.t % 14; if (p > 4) return;
    const q = p / 4, at = (u) => [(mx - u * PW * 0.5) * sx, (my - Math.sin(u * Math.PI * 0.9) * PH * 0.45) * sy];
    g.save(); g.lineCap = "round";
    for (let k = 12; k >= 1; k--) {                  // (the trail: puffs behind it, fading)
      const u = Math.max(0, q - k * 0.02), pt = at(u);
      g.fillStyle = "rgba(220,215,225," + (0.35 * (1 - k / 13)).toFixed(3) + ")";
      g.beginPath(); g.arc(pt[0], pt[1], (1.5 + k * 0.25) * sx, 0, TAU); g.fill();
    }
    const a = at(q), b = at(Math.max(0, q - 0.01)), ang = Math.atan2(a[1] - b[1], a[0] - b[0]), ml = PW * 0.03 * sx;
    g.translate(a[0], a[1]); g.rotate(ang);
    const gl = g.createRadialGradient(-ml * 0.6, 0, 0, -ml * 0.6, 0, ml * 0.7); gl.addColorStop(0, "rgba(255,210,120,0.95)"); gl.addColorStop(1, "rgba(255,110,30,0)");
    g.fillStyle = gl; g.fillRect(-ml * 1.3, -ml * 0.7, ml * 1.4, ml * 1.4);
    g.fillStyle = "#d9d4cc"; g.fillRect(-ml * 0.5, -ml * 0.12, ml, ml * 0.24);
    g.fillStyle = "#c0262c"; g.beginPath(); g.moveTo(ml * 0.5, -ml * 0.12); g.lineTo(ml * 0.75, 0); g.lineTo(ml * 0.5, ml * 0.12); g.closePath(); g.fill();
    g.restore();
    S.cncSeen.push("missile");
  }
  function kameHouse(g, hz, f, sx, sy) {
    if (!S.ozImg) return;
    const pic = kamePic();
    if (!pic) return;
    const img = kameGraded(pic, look.sea);
    const k = demonUnit() * KAME.wide / KAME.w, X = PW * KAME.x * sx, B = (hz + (PH - hz) * 0.22) * sy, Hz = hz * sy;
    const kx = k * sx, ky = k * sy;
    g.save();
    g.imageSmoothingEnabled = false;
    // its reflection: upside down, squashed, faint, only in the water
    g.save(); g.beginPath(); g.rect(0, Hz, PW * sx, PH * sy - Hz); g.clip();
    g.globalAlpha = 0.22;
    g.translate(X, B); g.scale(kx, -ky * 0.5); g.drawImage(img, -KAME.cx, -KAME.base);
    g.restore();
    // the surf round the beach, moving a little
    const ex = X, ey = B - (KAME.base - KAME.beachY) * ky, swell = f.calm ? 0 : Math.sin(f.t * 1.2) * 0.04;
    g.strokeStyle = "rgba(255,255,255,0.35)"; g.lineWidth = Math.max(1, 1.2 * sy);
    g.beginPath(); g.ellipse(ex, ey, KAME.beachA * kx * (1.04 + swell), KAME.beachB * ky * (1.3 + swell * 2), 0, 0, Math.PI); g.stroke();
    g.strokeStyle = "rgba(255,255,255,0.18)";
    g.beginPath(); g.ellipse(ex, ey, KAME.beachA * kx * (1.09 - swell), KAME.beachB * ky * (1.6 - swell * 2), 0, 0, Math.PI); g.stroke();
    // the island
    g.translate(X, B); g.scale(kx, ky); g.drawImage(img, -KAME.cx, -KAME.base);
    g.restore();
    g.imageSmoothingEnabled = true;
    S.nKame++;
  }
  // the Dragonzord out at sea, its legs under the water, rising and sinking a pixel with the swell
  // (towards the middle, between the left palms' fronds and the sun, clear of them all: the user's, 2026-11-28)
  const DRAGON_X = 0.45;
  function dragonzord(c, hz, f) {
    if (!S.rangImg) return;
    const k = demonUnit() * 1.3, water = hz + Math.round((PH - hz) * 0.12), by = water + Math.round(RANG.dragon[3] * k * 0.3) + (f.calm ? 0 : Math.round(Math.sin(f.t * 0.9)));
    c.save(); c.beginPath(); c.rect(0, 0, PW, water); c.clip();
    rang(c, "dragon", DRAGON_X * PW, by, k);
    c.restore();
    c.fillStyle = "rgba(255,255,255,0.55)";             // (the water breaking round him)
    const w = Math.round(RANG.dragon[2] * k * 0.55), x0 = Math.round(DRAGON_X * PW - w / 2);
    for (let i = 0; i < w; i += 3) c.fillRect(x0 + i, water - ((i / 3) % 2), 2, 1);
  }
  // Neon City: Goldar and the Dragonzord fighting behind the buildings (the user's, 2026-11-28; made more of a fight
  // the same day): in turns, each winds up, lunges and strikes; the one hit flashes, recoils and is knocked back, sparks
  // where it lands; both breathe between. Goldar on the left, the Dragonzord turned to face him. Still with Reduce Motion
  // a pose drawn with its body (not the frame's middle) at x; flash: lit up as it's hit
  function rangAt(c, key, x, by, k, sx, sy, flip, flash) {
    const d = RANG[key], off = (d[2] / 2 - d[4]) * k;
    rang(c, key, flip ? x - off : x + off, by, k, sx, sy, flip);
    if (flash > 0) { c.save(); c.globalCompositeOperation = "lighter"; c.globalAlpha = Math.min(1, flash); rang(c, key, flip ? x - off : x + off, by, k, sx, sy, flip); c.restore(); }
  }
  // the fight's moves: [from, to (seconds into the round), Goldar's pose, Goldar's step, the Dragonzord's pose, its step]
  // (steps in sprite pixels, + towards the other); a round is FIGHT_ROUND seconds
  const FIGHT_ROUND = 4.4;
  const FIGHT = [
    [0, 0.6, "goldarStand", 0, "dragon", 0],
    [0.6, 0.85, "goldarReady", -3, "dragon", 0],         // Goldar winds up
    [0.85, 1.05, "goldarOver", 6, "dragon", 0],          // brings the sword over
    [1.05, 1.3, "goldarSwing", 12, "dragon", -7],         // and cuts: the Dragonzord's hit, knocked back
    [1.3, 1.6, "goldarStand", 5, "dragon", -4],
    [1.6, 2.2, "goldarStand", 0, "dragon", 0],
    [2.2, 2.45, "goldarStand", 0, "dragon", -3],         // the Dragonzord winds up
    [2.45, 2.75, "goldarHurt", -7, "dragonPunch", 10],   // punches: Goldar's hit, knocked back
    [2.75, 3.05, "goldarHurt", -5, "dragonHit", 8],      // and swings its tail in
    [3.05, 3.5, "goldarStand", -2, "dragon", 3],
    [3.5, FIGHT_ROUND, "goldarStand", 0, "dragon", 0]];
  const FIGHT_HITS = [[1.05, "dragon"], [2.45, "goldar"], [2.75, "goldar"]];   // when a blow lands, and on whom
  function fightAt(t) {                                // the pose and (eased) step of each at t seconds into the round
    let m = FIGHT[0];
    for (const q of FIGHT) if (t >= q[0] && t < q[1]) m = q;
    const prev = FIGHT[(FIGHT.indexOf(m) + FIGHT.length - 1) % FIGHT.length], a = Math.min(1, (t - m[0]) / 0.12), e = a * a * (3 - 2 * a);
    return { g: m[2], gs: prev[3] + (m[3] - prev[3]) * e, d: m[4], ds: prev[5] + (m[5] - prev[5]) * e };
  }
  function cityFight(c, f, sx, sy) {
    if (!S.rangImg) return;
    // (bigger, their legs down behind the buildings so they stand in the city, not float over it: the user's, 2026-11-28)
    const hz = Math.round(PH * look.city.hz);
    // (about the lower 40% of them behind the usual rooftops, the feet never under the horizon, the heads never off the top)
    let k = demonUnit() * 1.3, by = 0;
    for (let i = 0; i < 2; i++) { by = Math.min(hz - 2, Math.round(S.line + 34 * k)); k = Math.min(k, (by - 4) / 97); }
    const gap = 30 * k, mid = PW * 0.66;
    const t = f.calm ? 0 : f.t % FIGHT_ROUND, m = fightAt(t);
    let gFlash = 0, dFlash = 0, spark = null;
    for (const h of FIGHT_HITS) {
      const since = t - h[0];
      if (since >= 0 && since < 0.3) {
        const fl = Math.floor(since / 0.05) % 2 ? 0 : 0.85 * (1 - since / 0.3);   // (a flicker, fading)
        if (h[1] === "dragon") dFlash = Math.max(dFlash, fl); else gFlash = Math.max(gFlash, fl);
        if (since < 0.16) spark = { x: mid + (h[1] === "dragon" ? 8 * k : -8 * k), y: by - 46 * k, a: since / 0.16 };
      }
    }
    rangAt(c, m.g, mid - gap + m.gs * k, by, k, sx, sy, false, gFlash);
    rangAt(c, m.d, mid + gap - m.ds * k, by, k, sx, sy, true, dFlash);
    if (spark) {                                       // (sparks flying out from the blow, whole pixels)
      const r = 2 + spark.a * 9 * k;
      c.fillStyle = spark.a < 0.5 ? "#fffbe0" : "#ffd23c";
      for (let i = 0; i < 8; i++) {
        const an = i * Math.PI / 4 + 0.3, px = Math.round(spark.x + Math.cos(an) * r), py = Math.round(spark.y + Math.sin(an) * r * 0.8);
        c.fillRect(px * sx, py * sy, Math.max(1, Math.round(k)) * sx, Math.max(1, Math.round(k)) * sy);
      }
      c.fillRect(Math.round(spark.x - k) * sx, Math.round(spark.y - k) * sy, Math.round(2 * k) * sx, Math.round(2 * k) * sy);
      S.fightSpark = true;
    }
    S.fightPose = m.g + "/" + m.d;
  }


  // the Mario theme's pieces (2026-11-27, the user's own six pictures: pipe, piranha plant, Bowser, Koopas, Goomba, fire
  // flower), one sheet, mario-sprites.png, at the pictures' own pixel size: [x, y, w, h] on it. While Mario's theme (or
  // Everlong's, Mario's mixed) is on with its Shapes: Bowser on the horizon (Grid Mountains; behind the skyline in Sunset
  // Drive and Neon City); Goombas and Koopas walking across the grid floor; pipes (some with piranha plants coming up
  // and going down) and fire flowers along the road instead of the palms; Mario's clouds over Pastel Sea
  const MARIO = { pipe: [0, 0, 32, 32], piranha: [33, 0, 16, 22], bowser: [50, 0, 32, 33], koopaGoR: [83, 0, 16, 23], koopaF: [100, 0, 16, 23],
    koopaGoL: [117, 0, 16, 23], goomba: [134, 0, 16, 16], flower: [151, 0, 16, 16],
    kart: [169, 0, 28, 30],
    // (Pastel Sea's clouds with Mario's: the user's picture, 2026-11-27, outline closed and halved)
    cloud0: [0, 34, 42, 15], cloud1: [43, 34, 24, 12], cloud2: [68, 34, 17, 13], cloud3: [86, 34, 16, 12],
    qblock: [103, 34, 16, 16] };   // (qblock: Neon City's moon with Mario's; kart: Mario's car in Sunset Drive; the user's own pictures)
  const MPIC = { img: null, ok: false };
  function marioPic() {
    if (!MPIC.img && typeof Image !== "undefined") {
      MPIC.img = new Image();
      MPIC.img.onload = function () { MPIC.ok = true; };
      MPIC.img.onerror = function () { setTimeout(function () { MPIC.img = null; }, 30000); };   // (not loaded, offline say: tried again in a while)
      MPIC.img.src = "mario-sprites.png";
    }
    return MPIC.ok ? MPIC.img : null;
  }
  function marioWanted() {
    return looksAs(["mario", "everlong64"], "shapes");
  }
  function mario(c, key, cx, by, k, sx, sy, flip) { if (S.marioImg) sprite(S.marioImg, MARIO[key], c, cx, by, k, sx || 1, sy || 1, flip); }
  // how far up a piranha plant is (0 down in its pipe, 1 right up): a few seconds each way, each pipe its own time;
  // with Reduce Motion, up and still
  function piranhaUp(t, calm) {
    if (calm) return 1;
    const u = ((t / 5) % 1 + 1) % 1, e = (a) => a * a * (3 - 2 * a);
    return u < 0.3 ? 0 : u < 0.4 ? e((u - 0.3) / 0.1) : u < 0.8 ? 1 : u < 0.9 ? 1 - e((u - 0.8) / 0.1) : 0;
  }
  // a Mario cloud's box on the screen (pixel rows), as drawn in Pastel Sea
  function marioCloudBox(c) {
    const d = MARIO["cloud" + (c.id % 4)], k = marioCloudK(c, d);
    return { x: Math.round(c.x * PW), y: Math.round(c.y * PH), w: d[2] * k, h: d[3] * k };
  }
  // how big (whole pixels): a little smaller than the usual cloud, never more than twice the picture (the user's, 2026-11-27)
  function marioCloudK(c, d) { return Math.max(1, Math.min(2, Math.round(c.img.width * 0.7 / d[2]))); }
  // (Mario's: fewer clouds on the screen at once, four, the user's, 2026-11-27)
  const MARIO_CLOUDS = 4;
  function marioCloudHits(c, others) {
    const a = marioCloudBox(c), m = 3;
    return others.some((o) => { const b = marioCloudBox(o); return a.x < b.x + b.w + m && b.x < a.x + a.w + m && a.y < b.y + b.h + m && b.y < a.y + a.h + m; });
  }
  // somewhere clear of the others, from x (a fraction across) rightwards: a few heights tried at each step
  function marioCloudPlace(c, others, x) {
    for (let step = 0; step < 60; step++) {
      c.x = x + step * 0.04;
      for (let t = 0; t < 6; t++) { c.y = 0.05 + 0.4 * R(); if (!marioCloudHits(c, others)) return; }
    }
  }
  // a pipe standing at (cx, base) k big, its piranha (if any) behind it, coming up out of the top
  function pipeAt(c, cx, base, k, pir, t, calm, sx, sy) {
    if (pir) { const up = piranhaUp(t, calm); if (up > 0.02) mario(c, "piranha", cx, base - 32 * k + (1 - up) * (S.xmas ? 28 : 22) * k + 1, k, sx, sy); }   // (at Christmas further down: its hat in the pipe too)
    mario(c, "pipe", cx, base, k, sx, sy);
  }
  // Bowser: on the horizon right of the sun, breathing a pixel
  function bowser(c, hz, f, k, sx, sy) {
    if (!S.marioImg) return;
    mario(c, "bowser", PW * 0.7, hz + 1 - (f.calm ? 0 : (Math.sin(f.t * 1.3) > 0.55 ? 1 : 0)), k, sx, sy);
  }

  // the Cyberdemon: on the horizon to the right of the sun, breathing (a pixel up and down, slowly)
  function cyberdemon(hz, f) {
    if (!S.demonImg) return;
    const k = demonUnit(), heave = f.calm ? 0 : (Math.sin(f.t * 1.3) > 0.55 ? 1 : 0);
    demon(mg, "cyber", PW * 0.71, hz + 1 - heave, k, 1, 1);
  }
  // the Cacodemons: floating slowly across the sky, bobbing, the smaller ones further off and slower
  function cacodemons(g, W, H, f) {
    if (!S.demonImg) return;
    const hz = S.top0, k = demonUnit();
    for (let i = 0; i < S.cacos.length; i++) {
      const q = S.cacos[i];
      q.x += q.dir * q.v * f.dt * (f.calm ? 0.5 : 1);
      if (q.x > 1.15) q.x = -0.15; else if (q.x < -0.15) q.x = 1.15;
      const y = (q.y + 0.015 * Math.sin(f.t * 0.7 + q.ph)) * hz;
      demon(g, "caco", q.x * PW, y, k * q.s, W / PW, H / PH);
    }
  }
  // Doom's theme on, with its Colours (Theme Settings)
  function wantLook() {
    return looksAs(["doom"], "colours") ? LOOK_DOOM : LOOK;
  }

  // the pixel canvases: back (sky, stars, clouds), mid (mountains, city, ground, water), near (palms, the car)
  let PW = 0, PH = 0, W0 = 0, H0 = 0, lite0 = null, back = null, bg = null, mid = null, mg = null, near = null, ng = null, lines = null;
  const S = { started: false, demonImg: null, nDemons: 0, marioImg: null, nMario: 0, rangImg: null, nRang: 0, xmas: false, xmasTo: null, twk: 0, nHats: 0, xmasSeen: [], sleighCar: false,
  walkers: [{ kind: "goomba", x: 0.18, dir: 1, v: 0.035 }, { kind: "koopa", x: 0.55, dir: -1, v: 0.028 }, { kind: "goomba", x: 0.86, dir: -1, v: 0.03 }], top0: 100, cacos: [
    { x: 0.2, y: 0.38, s: 1, v: 0.016, dir: 1, ph: 0 }, { x: 0.62, y: 0.62, s: 0.72, v: 0.011, dir: -1, ph: 2.1 }, { x: 0.9, y: 0.26, s: 0.6, v: 0.009, dir: 1, ph: 4.2 }],
  lookTo: null, lookAt: -1e9, look: "usual", scene: 0, vlook: null, askLook: null, dipLook: null, override: -1, overrideFor: "", visit: null, visitFor: "", visitFrom: null, turnT: 0, dipAt: -1e9, dipTo: -1, askTo: -1, wishAt: -1, inAt: -1e9, gridAt: 0, nFuse: 0, fusePose: "", now: 0, nBalls: 0, flash: 0, off: 0, loud: 0, beatAt: -1e9, lift: 0, shoot: null, shootAt: 0,
    stars: [], ridge: [], ridge2: [], palms: [], city: [], clouds: [], lit: [0, {}], strip: null, sg: null, refl: [], rfl: [], rKey: [], rSrc: [], spr: {}, nSpr: 0, water: null, wg: null, wKey: "", starc: null, stg: null, stKey: "", coff: 0, cv: 0.6, dts: 1 / 60, car: [0, 0], sky: {}, last: null };
  const pixCanvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };

  // a dithered sky, done once a size (ordered 4x4 dither between a handful of bands, the pixel-art way)
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  function skyFor(key, town, soviet) {
    const cacheKey = town ? "clockTown" : soviet === "allied" ? "alliedDusk" : soviet === "yuri" ? "yuriDusk" : soviet ? "sovietDusk" : key;
    if (S.sky[cacheKey]) return S.sky[cacheKey];
    const L = look[key], c = pixCanvas(PW, PH), x = c.getContext("2d"), hz = Math.round(PH * L.hz);
    const stops = (town ? ["#211b56", "#493088", "#c03596", "#ff5489", "#ffa075"] : soviet === "allied" ? ["#101a40", "#22397a", "#4f63a6", "#a87fae", "#f0b392"] : soviet === "yuri" ? ["#150a2e", "#36185e", "#622c88", "#a24f96", "#e9b26a"] : soviet ? ["#1a163e", "#43347a", "#82518c", "#ce6598", "#f3a296"] : L.sky).map(hex), K = 9;
    const band = (j) => { const p = j / (K - 1) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(p)); return mix(stops[i], stops[i + 1], p - i); };
    const bands = []; for (let j = 0; j < K; j++) bands.push(band(j));
    const img = x.createImageData(PW, PH), d = img.data;
    for (let y = 0; y < hz; y++) {
      const p = Math.pow(y / Math.max(1, hz - 1), 1.35) * (K - 1), i = Math.min(K - 2, Math.floor(p)), fr = p - i;
      for (let xx = 0; xx < PW; xx++) {
        const c0 = fr * 16 > BAYER[(y & 3) * 4 + (xx & 3)] + 0.5 ? bands[i + 1] : bands[i], o = (y * PW + xx) * 4;
        d[o] = c0[0]; d[o + 1] = c0[1]; d[o + 2] = c0[2]; d[o + 3] = 255;
      }
    }
    x.putImageData(img, 0, 0);
    S.sky[cacheKey] = c;
    return c;
  }
  // jagged mountains: heights (a fraction of the height) along the width, sharp peaks
  function ridge(n, amp) {
    const a = [Q() * TAU, Q() * TAU, Q() * TAU], h = [];
    for (let i = 0; i < n; i++) {
      const x = i / n * TAU;
      h.push(amp * (0.5 * Math.pow(1 - Math.abs(Math.sin(x * 1.5 + a[0])), 1.6) + 0.32 * Math.pow(1 - Math.abs(Math.sin(x * 3.5 + a[1])), 2) + 0.18 * (1 - Math.abs(Math.sin(x * 8 + a[2])))));
    }
    return h;
  }
  // a row of buildings two screens long: x, width, height (a fraction of the height), what's on top
  function skyline(lo, hi, wmin, wmax) {
    const L = PW * 2, b = [];
    let x = 0;
    while (x < L) {
      const w = Math.round(wmin + Q() * (wmax - wmin));
      b.push({ x: x, w: w, h: lo + Q() * (hi - lo), top: Q() < 0.25 ? 1 : Q() < 0.2 ? 2 : 0, seed: Q() * 1000 });
      x += w + (Q() < 0.35 ? 1 : 0);
    }
    return { L: L, b: b };
  }
  // a pixel cloud (flat colours, a lit top and a shaded bottom), drawn once
  function cloudSprite(w, cols) {
    const h = Math.max(4, Math.round(w * 0.38)), c = pixCanvas(w, h), x = c.getContext("2d");
    const blobs = [];
    for (let i = 0; i < 6; i++) blobs.push([w * (0.15 + 0.7 * Q()), h * (0.45 + 0.25 * Q()), h * (0.28 + 0.25 * Q())]);
    blobs.push([w * 0.5, h * 0.62, h * 0.38]);
    for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
      let inside = false, top = 1;
      for (const b of blobs) { const dx = (xx - b[0]) / (b[2] * 1.6), dy = (y - b[1]) / b[2]; if (dx * dx + dy * dy < 1) { inside = true; top = Math.min(top, (y - (b[1] - b[2])) / (2 * b[2])); } }
      if (!inside || y > h * 0.85) continue;
      x.fillStyle = top < 0.3 ? cols[0] : y > h * 0.66 ? cols[2] : cols[1];
      x.fillRect(xx, y, 1, 1);
    }
    return c;
  }
  function size(W, H, lite) {
    W0 = W; H0 = H; lite0 = !!lite;
    PW = H > W ? (lite ? 160 : 200) : (lite ? 240 : 320);
    PH = Math.max(60, Math.round(PW * H / W));
    back = pixCanvas(PW, PH); bg = back.getContext("2d");
    mid = pixCanvas(PW, PH); mg = mid.getContext("2d");
    near = pixCanvas(PW, PH); ng = near.getContext("2d");
    // (made once and kept, to go easy on phones and TVs: the city's buildings, its reflections and the water, the
    // stars, the palms; drawing them afresh every frame took hundreds of little draws a frame)
    S.strip = pixCanvas(PW + 2, PH); S.sg = S.strip.getContext("2d");
    S.refl = [0, 1, 2].map(() => pixCanvas(PW + 2, PH)); S.rfl = S.refl.map((c) => c.getContext("2d")); S.rKey = ["", "", ""]; S.rSrc = [];
    S.water = pixCanvas(PW, PH); S.wg = S.water.getContext("2d"); S.wKey = "";
    S.starc = pixCanvas(PW, PH); S.stg = S.starc.getContext("2d"); S.stKey = "";
    S.spr = {}; S.nSpr = 0;
    S.sky = {}; S.mount = null; S.townRows = null; S.plantRows = null;
    // (the pictures graded or made at a size, let go with it: they were kept for good, a set for every size the
    // window had been, and dragging the Windows app's edge made screen-sized ones every frame, audit 2026-11-29)
    for (const kept of [HRING, ZGRADED, SPRITES, GCELLS]) for (const k in kept) delete kept[k];
    // the same scene every time (seeded): a new size (a phone turned, full screen) never brings new clouds or stars
    seed = 20261126;
    S.stars = [];
    for (let i = 0; i < (lite ? 70 : 110); i++) S.stars.push({ x: Q(), y: Q() * Q() * 0.55, b: 0.3 + Q() * 0.7, ph: Q() * TAU, sp: 0.6 + Q() * 2, big: Q() < 0.08 });
    S.ridge = ridge(PW, 0.22); S.ridge2 = ridge(PW, 0.13);
    S.city = [skyline(0.1, 0.24, 6, 12), skyline(0.14, 0.34, 5, 10), skyline(0.18, 0.44, 7, 15)];
    // the clouds keep where they'd drifted to (fractions across and down); only their pictures are made again
    if (!S.clouds.length) {
      for (let i = 0; i < 7; i++) S.clouds.push({ id: i, wf: 0.12 + 0.18 * Q(), x: Q() * 1.6, y: 0.05 + 0.4 * Q(), v: 0.4 + Q() * 0.8 });
      S.clouds.sort((a, b) => a.v - b.v);
    }
    for (const c of S.clouds) { seed = 777 + c.id; c.img = cloudSprite(Math.max(4, Math.round(PW * c.wf)), look.sea.cloud); }
    S.mcApart = false;                               // (new sizes: Mario's clouds spaced out again)
    if (!S.palms.length) for (let i = 0; i < 10; i++) S.palms.push({ id: i, z: 1.3 + i * 2.6 + Q(), side: i % 2 ? 1 : -1 });
  }

  // ---- the smooth parts, at full size
  // the striped sun: yellow to pink, the gaps in its lower half drifting down (still with Reduce Motion)
  function sun(g, cx, cy, r, cols, drift, glow) {
    if (S.zelda && KEYS[S.scene] !== "sea") {       // (Zelda's: the Triforce for the sun, bigger and lifted clear of the land; Pastel Sea keeps its sun, the user's)
      const k = KEYS[S.scene], R2 = r * (k === "sea" ? 1.3 : k === "drive" ? 1 : 1.2), lift = r * (k === "drive" ? 0.6 : k === "sea" ? 0.9 : k === "grid" ? 0.18 : 0.4);   // (grid: its foot on the horizon, behind the mountains; sea: up a bit more, the user's)
      triforce(g, cx, cy - lift, R2, cols, glow); return;
    }
    const c = cols.map(hex);
    const screen = g, light = (x, X, Y, r, a) => {
      const halo = x.createRadialGradient(X, Y, r * 0.6, X, Y, r * 2.1);
      halo.addColorStop(0, css(c[2], a)); halo.addColorStop(1, css(c[2], 0));
      x.fillStyle = halo; x.fillRect(X - r * 2.2, Y - r * 2.2, r * 4.4, r * 4.4);
    };
    const own = S.cheap && r > 2; let ox = 0, oy = 0;
    if (own) {
      // (a weak device, 2026-12-19: its glow from a small picture kept of it, and the disc drawn on a little canvas of its
      // own, then put on the screen. Drawn straight onto the screen, the cut-out disc has the browser smooth the edges of
      // everything in the frame, which cost as much again as the whole scene)
      if (!S.halo) { S.halo = document.createElement("canvas"); S.halo.width = S.halo.height = 220; S.disc = document.createElement("canvas"); }
      const hx = S.halo.getContext("2d");
      if (S.haloKey !== cols[2]) { S.haloKey = cols[2]; hx.clearRect(0, 0, 220, 220); light(hx, 110, 110, 50, 1); }
      const was = g.globalAlpha; g.globalAlpha = was * 0.32 * glow; g.drawImage(S.halo, cx - r * 2.2, cy - r * 2.2, r * 4.4, r * 4.4); g.globalAlpha = was;
      const d = Math.ceil(r * 2) + 4; ox = Math.floor(cx - r) - 1; oy = Math.floor(cy - r) - 1;
      if (S.disc.width !== d) S.disc.width = S.disc.height = d;
      g = S.disc.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, d, d); g.setTransform(1, 0, 0, 1, -ox, -oy);
    } else light(g, cx, cy, r, 0.32 * glow);
    const gr = g.createLinearGradient(0, cy - r, 0, cy + r);
    gr.addColorStop(0, css(c[0])); gr.addColorStop(0.5, css(c[1])); gr.addColorStop(1, css(c[2]));
    g.save();
    g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.clip();
    g.fillStyle = gr;
    g.fillRect(cx - r, cy - r, r * 2, r * 0.9);
    // from just above the middle down: bands with gaps that grow towards the bottom
    const n = 7, top = cy - r * 0.1, span = r * 1.1;
    for (let k = -1; k < n; k++) {
      const a = (k + (drift % 1)) / n, b = (k + 1 + (drift % 1)) / n;
      const gap = 0.28 + 0.6 * Math.max(0, a);
      const y0 = top + span * Math.max(0, a), y1 = top + span * Math.min(1, b - (b - a) * gap);
      if (y1 > y0) g.fillRect(cx - r, y0, r * 2, y1 - y0);
    }
    g.restore();
    if (own) screen.drawImage(S.disc, ox, oy);
  }
  // how far down the floor (0 the horizon, 1 about the bottom) a line across stands z steps out (z: 1 the nearest
  // whole step): the lines across the grid floors and Sunset Drive's road dashes. perspective: closer together towards
  // the horizon; gentle: less so; even: the same gap all the way (the user didn't like the narrowing, 2026-11-30)
  const FLOORS = { perspective: (z) => 0.9 / z, trim: (z) => 0.9 / z, gentle: (z) => 0.9 * Math.pow(Math.max(0, (11 - z) / 10), 1.7), even: (z) => (8 - z) / 7 * 0.9 };
  let FLOOR = "perspective";   // (the user's, 2026-12-01: after trying even spacing, the original narrowing back, its sides filled instead)
  const floorQ = (z) => FLOORS[FLOOR](z);
  // trim: as perspective, but none of the lines across that crowd together near the horizon into a band: they fade in
  // further out than that, [from z, to z, brightness]
  const floorFade = () => FLOOR === "trim" ? [[0, 4.5, 1], [4.5, 5.5, 0.55], [5.5, 6.5, 0.2]] : [[0, 1e9, 1]];
  // where to draw a level (or upright) line w wide so it covers whole pixels: its middle on a pixel's middle for an odd
  // width, on the line between two for an even one
  function pxLine(v, w) { const n = Math.max(1, Math.round(w)); return Math.round(v - n / 2) + n / 2; }
  // a neon line: a wide soft stroke and a thin bright one
  function neon(g, col, a, w, path) {
    g.beginPath(); path();
    g.strokeStyle = css(col, a * 0.28); g.lineWidth = w * 4; g.stroke();
    g.strokeStyle = css(mix(col, [255, 255, 255], 0.35), a); g.lineWidth = w; g.stroke();
  }

  // ---- the scenes: each draws its pixel layers (back is the sky already), then its smooth parts over them
  // (twinkling, but drawn afresh 15 times a second and kept in between, not every frame)
  function stars(t, calm, a) {
    const key = calm ? "calm" : String(Math.floor(t * 15)), c = S.stg;
    if (S.stKey !== key) {
      S.stKey = key; t = Math.floor(t * 15) / 15;
      c.clearRect(0, 0, PW, PH);
      for (const s of S.stars) {
        const tw = calm ? 0.8 : 0.55 + 0.45 * Math.sin(t * s.sp + s.ph), x = Math.round(s.x * PW), y = Math.round(s.y * PH);
        c.globalAlpha = Math.max(0, Math.min(1, s.b * tw * a));
        c.fillStyle = "#ffffff"; c.fillRect(x, y, 1, 1);
        if (s.big) { c.globalAlpha *= 0.5; c.fillRect(x - 1, y, 3, 1); c.fillRect(x, y - 1, 1, 3); }
      }
      c.globalAlpha = 1;
    }
    bg.drawImage(S.starc, 0, 0);
  }

  function grid(g, f, k, v) {
    const L = look.grid, W = f.W, H = f.H, hz = Math.round(PH * L.hz), Y = H * hz / PH;
    const ring = haloWanted();                       // (Halo's: the ring behind the mountains, no sun)
    if (ring) haloRing(bg, hz, L);
    S.sunShown = !ring;
    // mountains: two ranges, the near one with a neon ridge (they stand still: drawn once a size, kept)
    bowser(mg, hz, f, demonUnit() * 2, 1, 1);        // (Mario's: Bowser behind the mountains, the user's, 2026-11-27)
    megazord(mg, hz, f, mountains(L, hz));
    oozaru(mg, hz, f, mountains(L, hz), 0.24);      // (Dragon Ball Z's: Vegeta's Great Ape behind the mountains)
    if (S.cnc) cncObelisk(mg, hz, L);                // (Command & Conquer's: the Obelisk of Light on the peak, its foot behind the ridge)
    mg.drawImage(mountains(L, hz), 0, 0);
    const holy = holyWanted();
    if (holy) { const pk = holyPeak(hz); holyCross(mg, pk[0], pk[1], Math.round(hz * 0.4)); }   // (Christian's: the cross on the peak)
    front(mountains(L, hz), 0, 0, PW, PH, 0, 0, 1, 1, hz - Math.max(maxOf(S.ridge) * PH * 0.7, maxOf(S.ridge2) * PH * 0.8));
    let sum = 0; for (let i = 0; i < PW; i++) sum += Math.max(S.ridge[i] * PH * 0.7, S.ridge2[(i + 37) % PW] * PH * 0.8);
    S.line = hz - sum / PW;
    cyberdemon(hz, f);
    // the ground
    const gr = mg.createLinearGradient(0, hz, 0, PH);
    gr.addColorStop(0, L.ground[0]); gr.addColorStop(1, L.ground[1]);
    mg.fillStyle = gr; mg.fillRect(0, hz, PW, PH - hz);
    S.drawPix(g, W, H, () => {
      if (holy) holyRays(g, W / 2, Y - Math.min(W, H) * 0.24 * 0.42, Math.min(W, H) * 0.24, f);   // (Christian's: the sun's rays behind the cross)
      if (!ring) sun(g, W / 2, Y - Math.min(W, H) * 0.24 * 0.42, Math.min(W, H) * 0.24, L.sun, S.off * 0.04 * (f.calm ? 0 : 1), 1);
    }, f);
    if (S.xmas) S.xmasSeen.push("peaks");
    const n0 = hex(L.neon[0]), n1 = hex(L.neon[1]), a = 0.75 + 0.35 * S.lift, lw = Math.max(1, Math.round(1.4 * f.dpr * Math.max(1, W / 900)));
    // the ridge line along the mountains' top edge, both ranges, step for step on the pixel columns as they're filled
    // (the user's, 2026-11-30: it had been a smooth line through the near range's unrounded heights, so it floated
    // off the pixel steps and ran through the far range's peaks where they stood taller)
    const tops = S.mountTops, sx = W / PW, sy = H / PH;
    g.save(); g.lineJoin = "round"; g.lineCap = "round";
    neon(g, n1, a * 0.8, lw, () => { for (let i = 0; i < PW; i++) { const y = tops[i] * sy; if (i) g.lineTo(i * sx, y); else g.moveTo(0, y); g.lineTo((i + 1) * sx, y); } });
    g.restore();
    // the grid floor: lines across coming at you, lines along to the middle of the horizon
    // (the Morphin Grid with Power Rangers' theme on with its Colours: each line a Ranger's colour, the across ones
    // keeping theirs as they come at you; the user's, 2026-11-28)
    const rangers = morphinWanted(), cols = rangers ? MORPHIN.length : 1;
    for (let ci = 0; ci < cols; ci++) for (const [zLo, zHi, af] of floorFade()) neon(g, rangers ? hex(MORPHIN[ci]) : n0, a * af, lw, () => {
      const depth = 26, ph = S.off % 1, base = Math.floor(S.off);
      // (whole pixels, the lines across and the middle one: between two pixels, a line's drawn as two faint rows, so on
      // the TV, its picture stretched to the screen, some lines came out thick and bright and some thin, the user's, 2026-11-30)
      for (let j = 0; j < depth; j++) { if (rangers && ((j + base) % cols + cols) % cols !== ci) continue; const z = 1 + j - ph; if (z <= 0.05 || z < zLo || z >= zHi || floorQ(z) <= 0.004) continue; const y = pxLine(Y + (H - Y) * floorQ(z), lw); if (y > H + 2) continue; g.moveTo(0, y); g.lineTo(W, y); }
      if (zLo > 0) return;                         // (the lines along: once)
      const mx = pxLine(W / 2, lw);
      // (and on past the screen's bottom corners, as many as reach the screen before the farthest line across: the
      // user's, 2026-12-01: with only the ones reaching the bottom, the floor's sides by the horizon were black wedges
      // crossed by flat lines that didn't match the squares in the middle; the outer ones start at that farthest line,
      // not all at the one point)
      const qFar = floorQ(depth), yFar = Y + (H - Y) * qFar, m = Math.ceil(0.5 / (0.16 * qFar));
      for (let i = -m; i <= m; i++) {
        if (rangers && ((i + 15) % cols + cols) % cols !== ci) continue;
        if (!i) { g.moveTo(mx, Y); g.lineTo(mx, H); continue; }
        const y0 = Math.abs(i) <= 14 ? Y : yFar;
        g.moveTo(W / 2 + i * W * 0.16 * (y0 - Y) / (H - Y), y0); g.lineTo(W / 2 + i * W * 0.16, H);
      }
    });
    S.morphin = rangers;
    g.fillStyle = css(n0, 0.5 * a); g.fillRect(0, Math.round(Y - lw / 2), W, lw);
    if (S.marioImg) {                                // (Goombas and Koopas walking across the floor, turning at the edges)
      const k = demonUnit(), row = hz + (PH - hz) * 0.32;
      for (let i = 0; i < S.walkers.length; i++) {
        const q = S.walkers[i];
        q.x += q.dir * q.v * f.dt * (f.calm ? 0.5 : 1);
        if (q.x > 1.05) { q.x = 1.05; q.dir = -1; } else if (q.x < -0.05) { q.x = -0.05; q.dir = 1; }
        const step = f.calm ? 0 : Math.floor(f.t * 4 + i) % 2;
        if (q.kind === "goomba") mario(g, "goomba", q.x * PW, row + i * 3, k, W / PW, H / PH, step === 1);
        else mario(g, q.dir > 0 ? "koopaGoR" : "koopaGoL", q.x * PW, row + i * 3 - step, k, W / PW, H / PH);
      }
      g.imageSmoothingEnabled = true;
    }
    fusion(g, hz, f, W / PW, H / PH);                // (Dragon Ball Z's: Goten and Trunks fusing into Gotenks on the floor)
    if (S.cnc) { cncTiberium(g, f, W, H, Y); cncBeam(g, f, W, H, Y); cncIon(g, f, W, H, Y); }   // (Command & Conquer's)
  }

  // (2026-11-27, audit L29: drawn afresh every frame, they'd been 640 little draws a frame)
  function mountains(L, hz) {
    if (S.mount && S.mountHz === hz) return S.xmas ? snowCaps(L, hz) : S.mount;
    const c = pixCanvas(PW, PH), x = c.getContext("2d"), m0 = L.mount.map(hex), tops = [];
    for (let i = 0; i < PW; i++) {
      const h2 = Math.round(S.ridge2[(i + 37) % PW] * PH * 0.8), h1 = Math.round(S.ridge[i] * PH * 0.7);
      x.fillStyle = css(m0[1]); x.fillRect(i, hz - h2, 1, h2);
      x.fillStyle = css(m0[0]); x.fillRect(i, hz - h1, 1, h1);
      tops.push(hz - Math.max(h1, h2));
    }
    S.mount = c; S.mountHz = hz; S.mountTops = tops;   // (each column's top row, as filled: the neon traces these)
    return S.xmas ? snowCaps(L, hz) : c;
  }
  // (Christmas's: the mountains with snow on their peaks, the higher a column the deeper its snow, a ragged edge;
  // tinted to the dusk, the far range's dimmer; made once from them and kept)
  function snowCaps(L, hz) {
    if (S.mountSnow && S.mountSnowOf === S.mount) return S.mountSnow;
    const c = pixCanvas(PW, PH), x = c.getContext("2d"), dusk = hex(L.sky[3]);
    x.drawImage(S.mount, 0, 0);
    const m1 = maxOf(S.ridge) * PH * 0.7, m2 = maxOf(S.ridge2) * PH * 0.8;
    const near = [css(mix([240, 242, 255], dusk, 0.18)), css(mix([190, 188, 225], dusk, 0.3))], far = css(mix([200, 196, 232], dusk, 0.4));
    for (let i = 0; i < PW; i++) {
      const h2 = Math.round(S.ridge2[(i + 37) % PW] * PH * 0.8), h1 = Math.round(S.ridge[i] * PH * 0.7);
      if (h2 > h1 && h2 > m2 * 0.5) {                  // (the far range, where it stands above the near)
        const d = Math.min(h2 - h1, Math.round((h2 - m2 * 0.5) * 0.55 + hash(i, 5) * 1.5));
        if (d > 0) { x.fillStyle = far; x.fillRect(i, hz - h2, 1, d); }
      }
      if (h1 > m1 * 0.45) {
        const d = Math.round((h1 - m1 * 0.45) * 0.6 + hash(i, 9) * 1.8);
        if (d > 0) { x.fillStyle = near[0]; x.fillRect(i, hz - h1, 1, d); x.fillStyle = near[1]; x.fillRect(i, hz - h1 + d, 1, 1); }
      }
    }
    S.mountSnow = c; S.mountSnowOf = S.mount;
    return c;
  }

  function drive(g, f, k, v) {
    const L = look.drive, W = f.W, H = f.H, hz = Math.round(PH * L.hz), Y = H * hz / PH;
    const ring = haloWanted();                       // (Halo's: the ring behind the skyline, no sun)
    if (ring) haloRing(bg, hz, L);
    S.sunShown = !ring;
    // a skyline along the horizon
    // (it stands still: drawn once and kept)
    const far = S.city[0];
    if (!far.drive || far.driveHz !== hz) {
      far.drive = pixCanvas(PW, PH); far.driveHz = hz; far.driveSnow = null;
      const c = far.drive.getContext("2d"); c.fillStyle = L.city;
      for (const b of far.b) { const x = b.x % PW; c.fillRect(x, hz - Math.round(b.h * PH * 0.45), b.w, Math.round(b.h * PH * 0.45)); }
    }
    const snowy = S.xmas && !S.zelda;
    if (snowy && !far.driveSnow) {
      const snow = far.driveSnow = pixCanvas(PW, PH), c = snow.getContext("2d");
      c.drawImage(far.drive, 0, 0);
      // trace the visible roofline, including where two buildings overlap
      const roofs = new Int32Array(PW).fill(hz);
      for (const b of far.b) {
        const x = b.x % PW, top = hz - Math.round(b.h * PH * 0.45);
        for (let i = Math.max(0, Math.ceil(x)); i < Math.min(PW, x + b.w); i++) roofs[i] = Math.min(roofs[i], top);
      }
      for (let x = 0; x < PW;) {
        const start = x, top = roofs[x++];
        while (x < PW && roofs[x] === top) x++;
        if (x - start < 2 || top >= hz) continue;
        c.fillStyle = "#c8c6ec"; c.fillRect(start, top, x - start, 1);
        if (top + 1 < hz) { c.fillStyle = "#827fa6"; c.fillRect(start, top + 1, x - start, 1); }
      }
    }
    const skyline = snowy ? far.driveSnow : far.drive;
    cyberdemon(hz, f);                               // (behind the skyline: the user's, 2026-11-27)
    bowser(mg, hz, f, demonUnit() * 2, 1, 1);
    megazord(mg, hz, f, skyline);
    if (S.zelda) zeldaCastle(mg, hz, L); else mg.drawImage(skyline, 0, 0);   // (Zelda's: the castle for the skyline)
    if (snowy) S.xmasSeen.push("roofs");
    front(skyline, 0, 0, PW, PH, 0, 0, 1, 1, hz - Math.round(maxOf(far.b.map(function (b) { return b.h; })) * PH * 0.45));
    S.line = hz - rowHeight(far.b) * PH * 0.45;
    front(near, 0, 0, PW, PH, 0, 0, 1, 1);
    // the ground and the road
    const gr = mg.createLinearGradient(0, hz, 0, PH);
    gr.addColorStop(0, L.ground[0]); gr.addColorStop(1, L.ground[1]);
    mg.fillStyle = gr; mg.fillRect(0, hz, PW, PH - hz);
    mg.fillStyle = L.road;
    mg.beginPath(); mg.moveTo(PW / 2 - 1, hz); mg.lineTo(PW / 2 + 1, hz); mg.lineTo(PW * 0.86, PH); mg.lineTo(PW * 0.14, PH); mg.closePath(); mg.fill();
    // palms going past both sides (nearest drawn last)
    ng.clearRect(0, 0, PW, PH);
    for (const p of S.palms) { p.z -= v * f.dt * 2; if (p.z < 0.7) p.z += 26; }
    S.palms.sort((a, b) => b.z - a.z);
    for (const p of S.palms) {
      const s = 1.2 / p.z, base = hz + (PH - hz) * s, x = PW / 2 + p.side * PW * (0.42 + 0.1) * s * 1.25;
      if (s < 0.04) continue;
      // (from the one picture at full size, the smaller ones scaled down from it; the nearest, bigger than that,
      // from a few pictures 30% apart in size, each scaled down a little to fit)
      const ref = palmUnit() * 1.15, sw = f.calm ? 0 : Math.sin(f.t * 0.8 + p.z) * 0.08, hh = ref * s;
      const kind = S.marioImg ? ROADSIDE[p.id % ROADSIDE.length] : "palm";
      if (kind !== "palm") {                         // (Mario's: a pipe (a piranha in some), or a fire flower, where a palm was)
        const k = ref * 0.3 * s / 32;
        if (kind === "flower") mario(ng, "flower", x, base, k * 1.2);
        else pipeAt(ng, x, base, k, kind === "piranha", f.t + p.id * 1.7, f.calm, 1, 1);
        continue;
      }
      const q = s > 1 ? ref * Math.pow(1.3, Math.ceil(Math.log(s) / Math.log(1.3))) : ref;
      const draw = S.xmas ? treeAt : palmAt;
      draw(ng, x, base, q, p.side * 0.25, L.palm || "#12061f", sw, s > 1 ? hh / Math.round(q) : s);
      if (S.xmas && !S.xmasSeen.includes("trees")) S.xmasSeen.push("trees");
    }
    car(ng, f);
    S.drawPix(g, W, H, () => {
      if (!ring) sun(g, W / 2, Y - Math.min(W, H) * 0.26 * 0.5, Math.min(W, H) * 0.26, L.sun, S.off * 0.04 * (f.calm ? 0 : 1), 1);
      if (S.xmas) sleigh(g, f, 0.5, (Y - Math.min(W, H) * 0.26 * 0.5) / H, W, H);   // (Christmas's: the sleigh over the sun, behind the skyline)
      shenron(g, hz, f, W / PW, H / PH);             // (Dragon Ball Z's: Shenron in front of the sun, behind the skyline)
      if (S.cnc) cncKirov(g, hz, f, W / PW, H / PH, L);   // (Command & Conquer's: the Kirov drifting over, behind the skyline)
      const dv = holyWanted() && !f.calm && S.wishAt < 0 ? holyDove(f.t, hz) : null;   // (Christian's: a dove over, not in the beam's time)
      if (dv) { g.save(); g.translate(dv.x * W / PW, dv.y * H / PH); holyDoveAt(g, PW * 0.1 * W / PW, dv.flap); g.restore(); S.holy.push("dove"); }
    }, f);
    const n0 = hex(L.neon[0]), n1 = hex(L.neon[1]), a = 0.75 + 0.35 * S.lift, lw = Math.max(1, Math.round(1.5 * f.dpr * Math.max(1, W / 900)));
    // the road's edges, its dashes rushing at you, faint grid either side
    // (the Morphin Grid's colours here too with Power Rangers' theme and its Colours, a little brighter: the user's, 2026-11-28)
    const rangers = morphinWanted(), cols = rangers ? MORPHIN.length : 1;
    for (let ci = 0; ci < cols; ci++) for (const [zLo, zHi, af] of floorFade()) neon(g, rangers ? hex(MORPHIN[ci]) : n1, a * af * (rangers ? 0.85 : 0.45), lw * (rangers ? 0.9 : 0.7), () => {
      const ph = S.off % 1, base = Math.floor(S.off);
      for (let j = 0; j < 18; j++) { if (rangers && ((j + base) % cols + cols) % cols !== ci) continue; const z = 1 + j - ph; if (z <= 0.05 || z < zLo || z >= zHi || floorQ(z) <= 0.004) continue; const y = pxLine(Y + (H - Y) * floorQ(z), lw * 0.7); if (y > H) continue; const half = (y - Y) / (H - Y) * W * 0.36; g.moveTo(0, y); g.lineTo(W / 2 - half, y); g.moveTo(W / 2 + half, y); g.lineTo(W, y); }
    });
    if (rangers) S.morphin = true;
    neon(g, n0, a, lw, () => { g.moveTo(W / 2, Y); g.lineTo(W * 0.14, H); g.moveTo(W / 2, Y); g.lineTo(W * 0.86, H); });
    neon(g, [255, 240, 200], a * 0.9, lw, () => {
      const ph = (S.off * 2) % 1;
      for (let j = 0; j < 24; j++) {
        const z0 = 1 + j - ph, z1 = z0 + 0.45;
        if (z0 <= 0.2) continue;
        if (floorQ(z1) <= 0.004) continue;
        const y0 = Y + (H - Y) * floorQ(z0), y1 = Y + (H - Y) * floorQ(z1);
        if (y1 > H) continue;
        g.moveTo(W / 2, Math.min(H, y0)); g.lineTo(W / 2, y1);
      }
    });
    S.drawNear(g, W, H);
    if (S.carKind === "ute") utePlate(g, W, H);
    // the car's tail lights glowing
    const cb = carBox(f), U = S.uteCar;   // (the ute: round its own lamps, out at its corners, a little smaller)
    const cw = (U ? U.w * 0.8 : cb.w) * W / PW, cx = (U ? U.cx : cb.x + cb.w / 2) * W / PW, cy = (U ? U.y : cb.y + cb.h * 0.54) * H / PH, off = U ? U.dx * W / PW : cw * 0.36;
    if (S.carKind === "ute" || S.carKind === "classic" || S.carKind === "kart") for (const sx of [-1, 1]) {   // (none on Link's horse, the tank or the sleigh)
      const gl = g.createRadialGradient(cx + sx * off, cy, 0, cx + sx * off, cy, cw * 0.32);
      gl.addColorStop(0, css([255, 60, 110], 0.55 * a)); gl.addColorStop(1, css([255, 40, 90], 0));
      g.fillStyle = gl; g.fillRect(cx + sx * off - cw * 0.35, cy - cw * 0.35, cw * 0.7, cw * 0.7);
    }
  }
  // how big a palm is: the screen's height, but never more than 0.8 of its width (the user's: on a phone held
  // upright, sized by the height, they filled the screen)
  const palmUnit = () => Math.min(PH, PW * 0.8);
  // a palm tree in pixels: a curving trunk, drooping fronds
  // orn (Christmas's): 1 fairy lights wound round the trunk and on the fronds' tips, 2 baubles hanging from them too;
  // ph: which way round the lights' colours are (they take turns, twinkling)
  function palm(c, x, base, hgt, lean, col, sway, orn, ph) {
    if (hgt < 3) return;
    const tw = Math.max(1, Math.round(hgt / 16)), n = Math.round(hgt), lit = orn && hgt >= 14, trunk = [];
    c.fillStyle = col;
    let tx = x, ty = base;
    for (let i = 0; i < n; i++) { const u = i / n; tx = x + lean * hgt * u * u; ty = base - i; c.fillRect(Math.round(tx - tw / 2), Math.round(ty), tw, 1); trunk.push([tx, ty]); }
    const fl = hgt * 0.42, tips = [], buds = [];
    for (let k = 0; k < 7; k++) {
      const a = -Math.PI / 2 + (k - 3) * 0.52 + sway;
      for (let j = 0; j < fl; j++) {
        const u = j / fl, fx = tx + Math.cos(a) * j, fy = ty + Math.sin(a) * j + u * u * fl * 0.75;
        c.fillRect(Math.round(fx), Math.round(fy), Math.max(1, Math.round(tw * 1.5 * (1 - u))), 1);
        if (lit && orn === 2 && j > fl * 0.24 && j % Math.max(3, Math.round(fl / 4)) === k % 3) buds.push([fx, fy]);
        if (j >= fl - 1) tips.push([fx, fy]);
      }
    }
    if (!lit) return;
    const dot = (i, px, py, s) => { c.fillStyle = css(LIGHTS[(i + ph) % LIGHTS.length]); c.fillRect(Math.round(px), Math.round(py), s, s); };
    const step = Math.max(2, Math.round(hgt / 9)), s = hgt >= 70 ? 2 : 1;
    if (orn === 2) {
      const bulb = (i, px, py) => {
        const x = Math.round(px), y = Math.round(py);
        if (hgt >= 42) {
          c.fillStyle = css(mix(LIGHTS[(i + ph) % LIGHTS.length], [255, 240, 208], 0.52));
          c.fillRect(x, y - 1, 1, 1);
        }
        dot(i, x, y, s);
      };
      // only the front half of each turn shows across the bark
      for (let i = step, q = 0; i < n - step / 2; i += step, q++) {
        const width = Math.max(2, tw), rise = Math.max(1, Math.round(step / 3));
        for (let j = 0; j <= width; j++) {
          const t = trunk[i + Math.round(j * rise / width)], px = Math.round(t[0] - width / 2) + j;
          c.fillStyle = "#48334e"; c.fillRect(px, t[1], 1, 1);
        }
        const j = Math.round(width * (q % 2 ? 0.72 : 0.22)), t = trunk[i + Math.round(j * rise / width)];
        bulb(q, Math.round(t[0] - width / 2) + j, t[1] + 1);
      }
      buds.forEach((p, i) => bulb(i, p[0], p[1] + 1));
    } else for (let i = Math.round(n * 0.12), q = 0; i < n * 0.9; i += step, q++) { const t = trunk[i]; dot(q, t[0] + (q % 2 ? tw / 2 : -tw / 2 - s + 1), t[1], s); }
    tips.forEach((t, i) => {
      if (orn === 2 && i % 2 === 0) {                  // (a bauble hanging from every other tip, on a thread)
        const b = Math.max(1, Math.round(hgt / 30));
        c.fillStyle = col; c.fillRect(Math.round(t[0]), Math.round(t[1]) + 1, 1, b);
        const bx = Math.round(t[0] - b / 2), by = Math.round(t[1]) + 1 + b;
        c.fillStyle = "#c8ab81"; c.fillRect(Math.round(t[0]), by - 1, 1, 1);
        c.fillStyle = ["#e0283a", "#ffd23b", "#3b8cff", "#d93bd0"][i / 2 % 4]; c.fillRect(bx, by, b + 1, b + 1);
        if (b > 1) c.fillRect(bx + 1, by + b + 1, b - 1, 1);
        c.fillStyle = "#fff0cc"; c.fillRect(bx + (b > 1 ? 1 : 0), by, 1, 1);
      } else dot(i, t[0], t[1], s);
    });
  }
  // a palm as a picture: made once for its size, lean and step of sway (steps of 0.015: a pixel or so at the tips),
  // and kept (drawn pixel by pixel every frame, they were hundreds of little draws each)
  const SWAY_STEP = 0.015;
  function palmSprite(hgt, lean, col, sway, orn) {
    hgt = Math.max(3, Math.round(hgt));
    const ph = orn ? S.twk : 0, st = Math.round(sway / SWAY_STEP), key = hgt + "|" + lean + "|" + col + "|" + st + (orn ? "|x" + orn + ph : "");
    let sp = S.spr[key];
    if (!sp) {
      if (S.nSpr > 160) { S.spr = {}; S.nSpr = 0; }   // (a bound on them: never more than this many kept)
      const tw = Math.max(1, Math.round(hgt / 16)), fl = hgt * 0.42, pad = Math.ceil(fl + tw * 2) + 2;
      const lx = Math.min(0, lean * hgt), rx = Math.max(0, lean * hgt), ox = Math.ceil(pad - lx), oy = hgt + Math.ceil(fl) + 2;
      const c = pixCanvas(Math.ceil(rx - lx) + pad * 2 + 1, oy + 2);
      palm(c.getContext("2d"), ox, oy, hgt, lean, col, st * SWAY_STEP, orn || 0, ph);
      sp = S.spr[key] = { c: c, ox: ox, oy: oy }; S.nSpr++;
    }
    return sp;
  }
  // a palm put on a pixel layer from its picture (scale: drawn that much smaller, for the far ones)
  function palmAt(c, x, base, hgt, lean, col, sway, scale, orn) {
    drawPlant(c, x, base, palmSprite(hgt, lean, col, sway, orn), scale);
  }
  function treeSprite(hgt, lean, col, sway) {
    const h = Math.max(3, Math.round(hgt)), st = Math.round(sway / SWAY_STEP), ph = S.twk;
    const key = ["fir", h, lean, col, st, ph].join("|");
    if (S.spr[key]) return S.spr[key];
    if (S.nSpr > 160) { S.spr = {}; S.nSpr = 0; }
    const ox = Math.ceil(h * 0.55) + 2, oy = h + 1, c = pixCanvas(2 * ox + 1, oy + 1), g = c.getContext("2d");
    const bark = hex(col), needles = mix(bark, [17, 66, 53], 0.35), edge = css(mix(needles, [100, 134, 136], 0.24));
    const green = css(needles), center = y => ox + Math.round(h * (lean * 0.16 + st * SWAY_STEP) * (1 - y / h) ** 2);
    const trunk = Math.max(1, Math.round(h * 0.09));
    g.fillStyle = col; g.fillRect(ox - (trunk >> 1), Math.floor(h * 0.8), trunk, oy - Math.floor(h * 0.8) + 1);
    // draw the low boughs first so each tier overlaps the one below
    for (let tier = 2; tier >= 0; tier--) {
      const top = Math.round(h * (0.07 + tier * 0.19)), depth = Math.max(1, Math.round(h * (0.32 + tier * 0.05)));
      const span = h * (0.14 + tier * 0.075);
      for (let j = 0; j <= depth; j++) {
        const y = top + j + 1, half = Math.round(span * j / depth), left = center(y) - half;
        g.fillStyle = green; g.fillRect(left, y, 2 * half + 1, 1);
        g.fillStyle = edge; g.fillRect(left, y, Math.max(1, Math.round(half * 0.18)), 1);   // (no snow on the tips: the user's, 2026-12-02)
      }
      if (h >= 14) for (let i = 0; i < tier + 3; i++) {
        const u = i / (tier + 2), y = top + Math.round(depth * (0.72 + 0.16 * Math.sin(u * Math.PI))) + 1;
        const size = h >= 70 ? 2 : 1;
        g.fillStyle = css(LIGHTS[(i + tier + ph) % LIGHTS.length]);
        g.fillRect(center(y) + Math.round((u - 0.5) * span * 1.32), y, size, size);
      }
    }
    const r = Math.max(1, Math.round(h * 0.035)), x = center(r + 1);
    for (let j = -r; j <= r; j++) {
      const half = j === 0 ? r : Math.floor((r - Math.abs(j)) * 0.5);
      g.fillStyle = j <= 0 ? "#fff1a4" : "#ffbd46"; g.fillRect(x - half, r + 1 + j, 2 * half + 1, 1);
    }
    S.nSpr++;
    return (S.spr[key] = { c: c, ox: ox, oy: oy });
  }
  function treeAt(c, x, base, hgt, lean, col, sway, scale) {
    drawPlant(c, x, base, treeSprite(hgt, lean, col, sway), scale);
  }
  function drawPlant(c, x, base, sp, scale) {
    const k = scale || 1;
    if (k === 1) c.drawImage(sp.c, Math.round(x) - sp.ox, Math.round(base) - sp.oy);
    else c.drawImage(sp.c, Math.round(x - sp.ox * k), Math.round(base - sp.oy * k), Math.max(1, Math.round(sp.c.width * k)), Math.max(1, Math.round(sp.c.height * k)));
  }
  // where the car is: a way up the road, its bottom at most 76% of the way down (the user's: lower, the song info
  // over the bottom of the screen hid it)
  const CAR_BOTTOM = 0.76;
  function carBox(f) {
    const w = Math.round(PW * 0.2), h = Math.round(w * 0.36);
    return { w: w, h: h, x: Math.round(PW / 2 - w / 2 + Math.sin(f.t * 0.7) * PW * 0.004 * (f.calm ? 0 : 1)), y: Math.round(PH * CAR_BOTTOM) - h - 1 };
  }
  // Christmas's car (2026-12-02, the user's: their picture of Santa's sleigh, redrawn from behind by Codex, the Grinch
  // driving it in Santa's hat and coat, the user's; tools/dev/make_sleigh.py): the sleigh, two reindeer ahead galloping (xmas-sleigh.png, two frames side by
  // side, the runners' bottom middle at each one's bottom middle); as wide as the car, whole pixels where it's near
  // enough (crisp), smoothed otherwise; still with Reduce Motion. False while its picture isn't in yet (the car meanwhile)
  function sleighCar(c, f, x, w, by) {
    const img = loadPic("xmas-sleigh.png");
    if (!img) return false;
    const fw = img.width / 2, fh = img.height, fr = f.calm ? 0 : Math.floor(f.t * 6) % 2;
    let k = w * 1.15 / fw;
    const whole = Math.abs(k - Math.round(k)) < 0.2 && k >= 0.8;
    if (whole) k = Math.round(k);
    const dw = Math.round(fw * k), dh = Math.round(fh * k), bob = !f.calm && Math.floor(f.t * 3) % 2 ? 1 : 0;
    const gp = gcell(img, fr * fw, 0, fw, fh, by);
    c.save(); c.imageSmoothingEnabled = !whole;
    c.drawImage(gp[0], gp[1], gp[2], fw, fh, Math.round(x + w / 2 - dw / 2), by - dh - bob, dw, dh);
    c.restore();
    S.car = [(by - dh) / PH, by / PH]; S.sleighCar = true; if (S.xmas) S.xmasSeen.push("sleigh-car");
    return true;
  }
  // the usual car (2026-12-12, the user's: their pixel-art purple ute, plate 000-PLX; the back of it cut off their
  // sheet exactly as it is, ute-rear.png), on every theme without a car of its own (Doom's too: its car was only the
  // old one in red). Shrunk once per size by halves (crisp enough, and smooth on the TV too, whose own big shrink is
  // rough), then lit for the night it's in (uteLit); 0.85 of the car's width, its wheels on the car's bottom. False
  // while its picture isn't in yet (the old car meanwhile)
  const UTE = { w: 0.85, light: { y: 0.58, dx: 0.43 }, lamps: [[0.03, 0.5, 0.12, 0.18], [0.85, 0.5, 0.12, 0.18]],
    plate: [92, 162, 90, 27] }, UTE_SM = {}, UTE_LIT = {}, UTE_HI = {};   // (plate: its number plate in ute-rear.png's pixels, x, y, w, h)
  // Vaporwave's Car setting (vapor.car, the user's, 2026-12-12): the ute ("ute", the usual), the old drawn car
  // ("classic"), or a theme's: Link's horse ("horse"), the Mammoth tank ("tank"), Mario's kart ("kart"), Santa's
  // sleigh ("sleigh"). Theme Cars First (vapor.themeCar, on as usual): a theme with a car of its own (Zelda's, C&C's,
  // Mario's, Christmas's) still drives that; off, always the one picked
  const CARS = ["ute", "classic", "horse", "tank", "kart", "sleigh"];
  function carPicked() {
    const v = typeof VizCfg !== "undefined" && VizCfg.c && VizCfg.c.vapor || {};
    return { car: CARS.indexOf(v.car) >= 0 ? v.car : "ute", first: v.themeCar !== false };
  }
  // the ute lit for its scene (the user's, 2026-12-12: "colour match the ute to the scene properly"): it drives towards
  // the sunset, so the back we see is in its own shadow (the user's: no sunset light on the back): darkened and tinted
  // towards the dusk's colours, deeper low down; only a faint glow of the neon road from below and its tail lights
  // left bright (they're lit). Once per size and look (compositing only, the picture itself untouched)
  function uteLit(sm, L, once) {
    const key = sm.width + "x" + sm.height + L.sky[2] + L.neon[0];
    if (!once && UTE_LIT[key]) return UTE_LIT[key];
    const w = sm.width, h = sm.height, c = pixCanvas(w, h), x = c.getContext("2d");
    const shade = mix([255, 255, 255], mix(hex(L.sky[2]), hex(L.ground[0]), 0.6), 0.68), neonC = hex(L.neon[0]), dusk = hex(L.sky[3]);
    x.drawImage(sm, 0, 0);
    x.globalCompositeOperation = "multiply"; x.fillStyle = css(shade); x.fillRect(0, 0, w, h);
    const low = x.createLinearGradient(0, 0, 0, h); low.addColorStop(0, "rgb(255,255,255)"); low.addColorStop(0.55, "rgb(225,220,232)"); low.addColorStop(1, "rgb(150,140,170)");
    x.fillStyle = low; x.fillRect(0, 0, w, h);   // (deeper in shade low down, under the tray)
    x.globalCompositeOperation = "destination-in"; x.drawImage(sm, 0, 0);
    x.globalCompositeOperation = "source-atop";
    x.fillStyle = css(dusk, 0.06); x.fillRect(0, 0, w, h);   // (a breath of the dusk over it all)
    const up = x.createLinearGradient(0, h, 0, h * 0.6); up.addColorStop(0, css(neonC, 0.16)); up.addColorStop(1, css(neonC, 0));
    x.fillStyle = up; x.fillRect(0, 0, w, h);   // (the neon road's faint glow from below)
    x.globalCompositeOperation = "source-over";
    for (const q of UTE.lamps) {                     // (the tail lights as they are: lit, not shaded)
      const lx = Math.floor(q[0] * w), ly = Math.floor(q[1] * h), lw = Math.ceil(q[2] * w), lh = Math.ceil(q[3] * h);
      x.globalAlpha = 0.9; x.drawImage(sm, lx, ly, lw, lh, lx, ly, lw, lh); x.globalAlpha = 1;
    }
    if (once) return c;
    S.nGraded++;
    return (UTE_LIT[key] = c);
  }
  function uteSmall(img, dw, dh) {
    const key = dw + "x" + dh;
    if (UTE_SM[key]) return UTE_SM[key];
    let src = img, sw = img.width, sh = img.height;
    while (sw / 2 >= dw * 1.5) {
      const h = pixCanvas(Math.round(sw / 2), Math.round(sh / 2)), hx = h.getContext("2d");
      hx.imageSmoothingEnabled = true; hx.drawImage(src, 0, 0, sw, sh, 0, 0, h.width, h.height);
      src = h; sw = h.width; sh = h.height;
    }
    const c = pixCanvas(dw, dh), x = c.getContext("2d");
    x.imageSmoothingEnabled = true; if ("imageSmoothingQuality" in x) x.imageSmoothingQuality = "high";
    x.drawImage(src, 0, 0, sw, sh, 0, 0, dw, dh);
    return (UTE_SM[key] = c);
  }
  function uteCar(c, f, x, w, by) {
    const img = loadPic("ute-rear.png");
    if (!img) return false;
    const dw = Math.max(8, Math.round(w * UTE.w)), dh = Math.max(8, Math.round(dw * img.height / img.width)), sm = uteSmall(img, dw, dh);
    const dx = Math.round(x + w / 2 - dw / 2);
    c.drawImage(uteLit(sm, look.drive), dx, by - dh);
    S.car = [(by - dh) / PH, by / PH]; S.uteCar = { cx: dx + dw / 2, y: by - dh + dh * UTE.light.y, dx: dw * UTE.light.dx, w: dw, bx: dx, by: by - dh, bh: dh };
    return true;
  }
  // the ute's number plate drawn again over it at the screen's own sharpness (the user's, 2026-12-14: "make the license
  // plate less blury"; on the pixel layer it's only a few pixels wide): the whole ute scaled to its size on screen and
  // lit as on the layer (uteLit), only the plate's box of it drawn; nothing stands in front of the car. Kept for one size
  function utePlate(g, W, H) {
    const U = S.uteCar, img = U && loadPic("ute-rear.png");
    if (!img) return;
    const sx = W / PW, sy = H / PH, bw = Math.round(U.w * sx), bh = Math.round(U.bh * sy), q = UTE.plate;
    if (sx < 1.5 || bw < 40) return;                 // (no sharper than the layer already is)
    const key = bw + "x" + bh + look.drive.sky[2] + look.drive.neon[0];
    if (UTE_HI.key !== key) {
      const big = pixCanvas(bw, bh), bx = big.getContext("2d");
      bx.imageSmoothingEnabled = true; if ("imageSmoothingQuality" in bx) bx.imageSmoothingQuality = "high";
      let src = img, w0 = img.width, h0 = img.height;
      while (w0 / 2 >= bw * 1.5) { const hc = pixCanvas(Math.round(w0 / 2), Math.round(h0 / 2)), hx = hc.getContext("2d"); hx.imageSmoothingEnabled = true; hx.drawImage(src, 0, 0, w0, h0, 0, 0, hc.width, hc.height); src = hc; w0 = hc.width; h0 = hc.height; }
      bx.drawImage(src, 0, 0, w0, h0, 0, 0, bw, bh);
      UTE_HI.key = key; UTE_HI.c = uteLit(big, look.drive, true);
    }
    const kx = bw / img.width, ky = bh / img.height, px = Math.round(q[0] * kx), py = Math.round(q[1] * ky), pw = Math.round(q[2] * kx), ph = Math.round(q[3] * ky);
    g.save(); g.imageSmoothingEnabled = true;
    g.drawImage(UTE_HI.c, px, py, pw, ph, Math.round(U.bx * sx) + px, Math.round(U.by * sy) + py, pw, ph);
    g.restore();
    S.utePlate = (S.utePlate || 0) + 1;
  }
  // Mario's kart picked as the car without Mario's theme on (its sheet not otherwise in use): drawn as mario() would
  function kartCar(c, d, cx, by, k) {
    const img = marioPic(), dw = d[2] * k, dh = d[3] * k, x0 = Math.round(cx - dw / 2), y0 = by - dh;
    c.imageSmoothingEnabled = false;
    const gp = gcell(img, d[0], d[1], d[2], d[3], by);
    c.drawImage(gp[0], gp[1], gp[2], d[2], d[3], x0, y0, dw, dh);
    hats(c, "mario", d, x0, y0, dw, dh, false, by);
  }
  // the car ahead, from behind, in pixels: a theme's own (Zelda's: Link on his horse; C&C's: the Mammoth tank;
  // Christmas's: the Grinch in Santa's sleigh; Mario's: Mario in his kart), else the one picked (carPicked); one whose
  // picture isn't in yet: the ute, then the old car
  function car(c, f) {
    const cb = carBox(f), w = cb.w, h = cb.h, x = cb.x, y = cb.y, K = look.drive.car || STD_CAR, by = y + h + 1, P = carPicked();
    const own = S.zelda ? "horse" : S.cnc ? "tank" : S.xmas && !S.marioImg ? "sleigh" : S.marioImg ? "kart" : "";
    const kind = own && P.first ? own : P.car;
    S.sleighCar = false; S.uteCar = false; S.carKind = kind;
    if (kind === "horse" && zeldaHorse(c, f, x, w, by)) return;
    if (kind === "tank" && cncTank(c, f, x, w, by)) return;
    if (kind === "sleigh" && sleighCar(c, f, x, w, by)) return;
    if (kind === "kart" && (S.marioImg || marioPic())) {
      const d = MARIO.kart, k = Math.max(1, Math.round(w / 56));
      S.car = [(by - d[3] * k) / PH, by / PH];
      if (S.marioImg) mario(c, "kart", x + w / 2, by, k, 1, 1); else kartCar(c, d, x + w / 2, by, k);
      return;
    }
    if (kind !== "classic" && uteCar(c, f, x, w, by)) { S.carKind = "ute"; return; }
    S.carKind = "classic";
    S.car = [y / PH, (y + h + 1) / PH];
    c.fillStyle = "#06020c"; c.fillRect(x + 2, y + h - 2, Math.round(w * 0.18), 3); c.fillRect(x + w - 2 - Math.round(w * 0.18), y + h - 2, Math.round(w * 0.18), 3);
    c.fillStyle = K.body; c.fillRect(x, y + Math.round(h * 0.35), w, Math.round(h * 0.6));
    c.fillStyle = K.top; c.fillRect(x + Math.round(w * 0.16), y, Math.round(w * 0.68), Math.round(h * 0.38));
    c.fillStyle = K.glass; c.fillRect(x + Math.round(w * 0.2), y + 1, Math.round(w * 0.6), Math.round(h * 0.3));
    c.fillStyle = K.glint; c.fillRect(x + Math.round(w * 0.22), y + 1, Math.round(w * 0.2), 1);
    c.fillStyle = "#ff3d6e"; c.fillRect(x + 1, y + Math.round(h * 0.48), w - 2, Math.max(1, Math.round(h * 0.12)));
    c.fillStyle = "#ffd0de"; c.fillRect(x + 2, y + Math.round(h * 0.48), Math.round(w * 0.14), 1); c.fillRect(x + w - 2 - Math.round(w * 0.14), y + Math.round(h * 0.48), Math.round(w * 0.14), 1);
  }

  // a building of the city, on a pixel layer at x (its windows separately)
  function building(c, b, x, hz, col) {
    const h = Math.round(b.h * PH), top = hz - h;
    c.fillStyle = css(col);
    c.fillRect(x, top, b.w, h);
    if (b.top === 1) c.fillRect(x + (b.w >> 1), top - Math.round(h * 0.18), 1, Math.round(h * 0.18));
    if (b.top === 2) c.fillRect(x + 1, top - 2, Math.max(1, b.w - 2), 2);
  }
  const floors = (b, hz) => { const top = hz - Math.round(b.h * PH); return Math.max(0, Math.ceil((hz - 1 - (top + 2)) / 3)); };
  // a near building's windows: each picked by its place on its building (up < 0), or (Like Bars) the bottom `up`
  // floors lit, the top one of them brighter (bright: all of them); gives back which were lit, for the tests (c null:
  // only that, nothing drawn)
  function windows(c, b, x, hz, wins, up, bright) {
    const top = hz - Math.round(b.h * PH), rows = floors(b, hz);
    let bits = "";
    for (let ri = 0; ri < rows; ri++) {
      const wy = top + 2 + ri * 3, fromFloor = rows - 1 - ri;
      for (let ci = 0, wx = x + 1; wx < x + b.w - 1; ci++, wx += 2) {
        const r = hash(b.seed + ci * 13.7, ri * 7.31);
        if (up >= 0 ? fromFloor >= up : r >= 0.32) { bits += "0"; continue; }
        bits += "1";
        if (!c) continue;
        const col = wins[Math.floor(r * 30) % 3];
        c.fillStyle = css(bright || (up >= 0 && fromFloor === up - 1) ? mix(col, [255, 255, 255], 0.55) : col); c.fillRect(wx, wy, 1, 1);
      }
    }
    return bits;
  }
  // a row of the city drawn once, all the way round and a screen more (so any part of it is one piece), the near
  // row with its windows (not with Like Bars: those change, so they go on each frame)
  function cityRow(li, hz, cols, wins, bars) {
    const lay = S.city[li], kind = li === 2 && !bars ? "lit" : "plain", wide = lay.L + PW + 2;
    if (lay.img && lay.kind === kind && lay.hz === hz) return lay;
    const c = pixCanvas(wide, PH), x2 = c.getContext("2d");
    let tall = 0;
    for (const b of lay.b) {
      tall = Math.max(tall, Math.round(b.h * PH * 1.2) + 3);
      for (let x = b.x; x < wide; x += lay.L) {
        building(x2, b, x, hz, cols[li]);
        if (kind === "lit") b.bits = windows(x2, b, x, hz, wins, -1);
      }
    }
    lay.img = c; lay.kind = kind; lay.hz = hz; lay.tall = Math.min(hz, tall);
    return lay;
  }
  // Silhouettes traced in the 1672 x 941 concept painting. Clip once while
  // building each strip so the sky and the painted water never travel with it.
  const townTower = [[797,698],[864,564],[886,494],[932,398],[952,291],[921,252],[922,229],[969,194],[1039,158],[1041,87],[1050,43],[1082,17],[1128,11],[1179,17],[1211,38],[1231,74],[1242,163],[1300,191],[1358,230],[1356,250],[1328,266],[1340,379],[1373,468],[1378,533],[1407,548],[1416,603],[1434,699]];
  const townShop = [[214,696],[224,511],[211,493],[266,460],[318,440],[330,403],[352,371],[390,356],[430,366],[456,397],[467,439],[510,472],[529,494],[506,504],[506,700]];
  const townStall = [[0,698],[0,590],[62,577],[263,576],[288,602],[274,616],[269,699]];
  const WALL = [520, 384, 280, 310];                 // (the town wall and gate behind, clear of the houses and the tower: x, y, w, h)

  function townCut(c, img, points, x, base, scale, left, bottom) {
    c.save();
    c.translate(x, base);
    c.scale(scale, scale);
    c.translate(-left, -bottom);
    c.beginPath();
    points.forEach(([px, py], i) => i ? c.lineTo(px, py) : c.moveTo(px, py));
    c.closePath(); c.clip();
    c.drawImage(img, 0, 0);
    c.restore();
  }

  // (Christmas's: a swag of evergreen across a building, painted into the strip so it travels with it, and kept
  // inside the building's outline (cut: as townCut's), never hanging in the sky. Its bulbs' places go in lights,
  // lit in the usual fairy-light colours, twinkling, by snowStrip, as the roofs' are)
  function townGarland(c, cut, x, y, span, drop, scale, bows, lights) {
    const [points, ox, base, k, left0, bottom] = cut;
    const width = Math.max(1, Math.round(span * scale));
    const depth = Math.max(1, Math.round(drop * scale));
    const pins = Math.max(1, Math.round(width / (bows * 4)));
    c.save();
    c.translate(ox, base); c.scale(k, k); c.translate(-left0, -bottom);
    c.beginPath(); points.forEach(([px, py], i) => i ? c.lineTo(px, py) : c.moveTo(px, py)); c.closePath(); c.clip();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = "#315457";
    for (let i = 0; i <= width; i++) {
      const phase = (i * bows / width) % 1;
      const top = Math.round(y + depth * 4 * phase * (1 - phase));
      const left = Math.round(x) + i;
      c.fillRect(left, top, 1, 2);
      if (i % pins === 0) lights.push([left, top + 1]);
    }
    c.restore();
  }

  function clockTownRows(img, hz) {
    if (S.townRows && S.townFestive === S.xmas) return S.townRows;
    S.townFestive = S.xmas;
    const period = PW * 2, wide = period + PW + 2;
    // Keep artwork proportional on a portrait display as well as on a TV.
    const scale = Math.min(hz / 760, PW / 1140);
    const count = Math.max(4, Math.round(period / (400 * scale)));   // (shops and stalls close together, the scene less bare)
    S.townRows = [0, 1, 2].map(li => {
      const canvas = pixCanvas(wide, PH), c = canvas.getContext("2d"), lamps = [], lights = [];
      c.imageSmoothingEnabled = false;
      const tall = Math.min(hz, Math.ceil([WALL[3] * 0.8, 692, 355][li] * scale) + 4);
      for (let start = 0; start < wide; start += period) {
        if (li === 0) {                              // (the painting's town wall and its gate, tiled, a little darker: further off)
          const th = Math.round(WALL[3] * scale * 0.8), n = Math.max(1, Math.round(period / (WALL[2] * scale * 0.8)));   // (a whole number of tiles a period: no seam)
          for (let q = 0; q < n; q++) { const x0 = Math.round(q * period / n), x1 = Math.round((q + 1) * period / n); c.drawImage(img, WALL[0], WALL[1], WALL[2], WALL[3], start + x0, hz - th, x1 - x0, th); }
          c.globalCompositeOperation = "source-atop"; c.fillStyle = "rgba(40,22,72,0.38)"; c.fillRect(start, 0, period, PH); c.globalCompositeOperation = "source-over";
        } else if (li === 1) {
          townCut(c, img, townTower, start + PW * 0.48, hz, scale, 797, 700);
          if (S.xmas) {
            const left = start + PW * 0.48, cut = [townTower, left, hz, scale, 797, 700];
            townGarland(c, cut, left + 248 * scale, hz - 579 * scale, 188, 18, scale, 2, lights);
            townGarland(c, cut, left + 72 * scale, hz - 151 * scale, 538, 30, scale, 3, lights);
          }
        } else {
          for (let i = 0; i < count; i++) {
            const x = Math.round((i + 0.08) * period / count);
            const shop = i % 2 === 0, k = scale * (0.82 + 0.05 * (i % 3));
            townCut(c, img, shop ? townShop : townStall, start + x, hz - 2, k, shop ? 211 : 0, 700);
            if (S.xmas) {
              const eave = hz - 2 - (shop ? 202 : 88) * k, cut = [shop ? townShop : townStall, start + x, hz - 2, k, shop ? 211 : 0, 700];
              townGarland(c, cut, start + x + 10 * k, eave, shop ? 295 : 254, 32, k, shop ? 2 : 1, lights);
            }
            if (!start) lamps.push({ x: x + Math.round((shop ? 102 : 152) * k), y: hz - 2 - Math.round((shop ? 186 : 69) * k), w: Math.max(2, Math.round(18 * k)), lvl: 0 });
          }
          c.fillStyle = "#462644"; c.fillRect(start, hz - 2, period, 2);
          c.fillStyle = "#cf797e"; c.fillRect(start, hz - 3, period, 1);
        }
      }
      return { img: canvas, L: period, tall, lamps, lights };
    });
    return S.townRows;
  }

  // Put the Soviet structures on one scrolling quay so their foundations stay
  // connected as the distant service buildings and pipework slide behind them.
  // the atlas cells' visible left/right (of 192); the quay's buildings in order: [cell, size, setback]. Cells: 0 Tesla
  // reactor, 1 cooling towers, 2 industrial plant, 3 nuke silo, 4 nuke silo open (rocket), 5 statue, 6 Tesla coil, 7 domed factory, 8 sentry gun, 9 refinery,
  // 10 Iron Curtain, 11 cloning vats, 12 naval shipyard (in the water: "sea" leaves its width of the quay bare, the yard out front),
  // 13 radar, 14 battle lab, 15 Iron Curtain switched on (the user's, 2026-11-30)
  // (since 2026-11-29 the user's redraws in StormAmp Media/soviet/redraw, pixelated, each fitted to its cell)
  const CELL_X = [[3, 188], [3, 188], [3, 188], [25, 166], [13, 178], [37, 154], [48, 143], [3, 188], [3, 188], [3, 188], [3, 188], [22, 169], [6, 185], [23, 168], [10, 181], [3, 188]];   // (13: radar, 14: battle lab, 15: Iron Curtain on)
  const QUAY = [[4, 0.88, 0.04], [6, 0.66, 0.30], [1, 0.74, 0.12], [11, 0.78, 0.26], [2, 0.84, 0.32], [8, 0.27, 0.03], [3, 0.74, 0.30],
    [14, 0.86, 0.10], [7, 0.80, 0.06], [12, 0.80, "sea"], [10, 0.86, 0.20], [6, 0.66, 0.28], [0, 0.74, 0.10], [9, 0.78, 0.30], [13, 0.7, 0.14], [15, 0.86, 0.22], [5, 0.62, 0.34]];
  // the Allies' base (the user's, 2026-11-28: a second Neon City for C&C, picked at random each visit; their pictures
  // in StormAmp Media/allies/codex/redraws, pixelated at one shared scale, so all one size here): 0 Prism Tower, 1 war
  // factory, 2 Chronosphere, 3 Weather Control Device, 4 airforce command, 5 barracks, 6 construction yard, 7 ore purifier,
  // 8 refinery, 9 pillbox (gapill), 10 power plant, 11 naval shipyard (in the water), 12 gap generator, 13 robot control, 14 Weather Control Device switched on, 15 battle lab, 16 Chronosphere switched on (2, 3, 4, 11, 12, 13 redrawn again 2026-12-01, 14-16 added; 12, 13:
  // fitted to their cells, not the shared scale)
  const ALLY_X = [[52, 139], [2, 189], [2, 189], [15, 176], [8, 183], [7, 184], [2, 189], [8, 183], [4, 187], [21, 170], [15, 176], [18, 173], [40, 151], [3, 188], [15, 176], [43, 148], [1, 190]];
  const ALLY_QUAY = [[6, 0.9, 0.06], [0, 0.9, 0.30], [10, 0.9, 0.12], [1, 0.9, 0.26], [9, 0.4, 0.03], [3, 0.9, 0.30], [13, 0.85, 0.20], [5, 0.9, 0.08], [16, 0.9, 0.26],
    [11, 1.1, "sea"], [2, 0.9, 0.22], [15, 0.85, 0.10], [0, 0.9, 0.28], [8, 0.9, 0.10], [12, 0.6, 0.06], [14, 0.9, 0.22], [4, 0.9, 0.30], [7, 0.9, 0.14]];
  // Yuri's base (the user's, 2026-11-29: a third side, picked at random with the other two; the user's redraws in StormAmp
  // Media/yuri/redraw, pixelated, each fitted to its cell): 0 Psychic Tower, 1 psychic radar, 2 grinder, 3 sub pen (in
  // the water), 4 war factory, 5 Psychic Dominator, 6 slave miner, 7 barracks, 8 bio reactor, 9 cloning vats, 10
  // construction yard, 11 genetic mutator, 12 Gatling cannon (small, like the sentry gun: the user's, 2026-11-30), 13 battle lab (2026-12-01)
  const YURI_X = [[59, 132], [41, 150], [3, 188], [5, 186], [3, 188], [11, 180], [3, 188], [3, 188], [36, 155], [16, 175], [3, 188], [3, 188], [3, 188], [45, 146]];
  const YURI_QUAY = [[10, 0.95, 0.06], [0, 0.66, 0.30], [8, 0.6, 0.12], [4, 0.9, 0.26], [1, 0.7, 0.04], [5, 0.9, 0.30], [12, 0.3, 0.03], [7, 0.8, 0.08],
    [3, 1.0, "sea"], [2, 0.85, 0.22], [0, 0.66, 0.28], [9, 0.65, 0.10], [13, 0.85, 0.20], [11, 0.8, 0.04], [6, 0.8, 0.30]];
  function cncSide() { return S.yuri ? "yuri" : S.allied ? "allied" : "soviet"; }
  // a building made once at its size on the quay (the user's, 2026-11-29: some looked too blurry, squeezed from their
  // 192 cell in one go): shrunk in halves so it's averaged, then its edge made solid with a dark pixel outline and it's
  // lightly sharpened, crisp at the scene's own pixels
  const SPRITES = {};
  const CNC_PICS = ["cnc-obelisk.png", "cnc-mammoth.png", "cnc-kirov.png", "cnc-hammer.png", "cnc-carrier.png", "cnc-dreadnought.png", "cnc-soviet-plants.png", "cnc-allied-plants.png", "cnc-allied-logo.png", "cnc-yuri-plants.png", "cnc-yuri-logo.png"];
  function plantSprite(atlas, pic, cell, bottom, w) {
    const key = pic + ":" + cell + ":" + bottom + ":" + w;
    if (SPRITES[key]) return SPRITES[key];
    let src = atlas, sx = (cell % 2) * 192, sy = Math.floor(cell / 2) * 192, sw = 192, sh = bottom;
    while (sw > w * 2) {
      const hw = Math.ceil(sw / 2), hh = Math.ceil(sh / 2), c = pixCanvas(hw, hh), x = c.getContext("2d");
      x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high"; x.drawImage(src, sx, sy, sw, sh, 0, 0, hw, hh);
      src = c; sx = 0; sy = 0; sw = hw; sh = hh;
    }
    const out = pixCanvas(w, w), o = out.getContext("2d");
    o.imageSmoothingEnabled = true; o.imageSmoothingQuality = "high"; o.drawImage(src, sx, sy, sw, sh, 0, 0, w, w);
    try {
      const im = o.getImageData(0, 0, w, w), d = im.data, on = new Uint8Array(w * w), v = new Float32Array(d);
      for (let i = 0; i < w * w; i++) on[i] = d[i * 4 + 3] >= 110 ? 1 : 0;
      for (let i = 0; i < w * w; i++) {
        const x = i % w, y = (i / w) | 0;
        if (on[i]) {                                 // (sharpen against its solid neighbours)
          let n = 0; const s = [0, 0, 0];
          for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < w - 1 ? i + w : -1]) if (j >= 0 && on[j]) { n++; for (let k = 0; k < 3; k++) s[k] += v[j * 4 + k]; }
          for (let k = 0; k < 3; k++) d[i * 4 + k] = Math.max(0, Math.min(255, v[i * 4 + k] + (n ? 0.4 * (v[i * 4 + k] - s[k] / n) : 0)));
          d[i * 4 + 3] = 255;
        } else {                                     // (the outline: a clear pixel touching the building)
          const edge = (x > 0 && on[i - 1]) || (x < w - 1 && on[i + 1]) || (y > 0 && on[i - w]) || (y < w - 1 && on[i + w]);
          d[i * 4] = 24; d[i * 4 + 1] = 18; d[i * 4 + 2] = 34; d[i * 4 + 3] = edge ? 255 : 0;
        }
      }
      o.putImageData(im, 0, 0);
    } catch (e) { /* (no pixels to read: as drawn) */ }
    return (SPRITES[key] = out);
  }
  const FACTION = {
    soviet: { pic: "cnc-soviet-plants.png", x: CELL_X, quay: QUAY, coil: 6, top: 0.08, bottom: [] },
    allied: { pic: "cnc-allied-plants.png", x: ALLY_X, quay: ALLY_QUAY, coil: 0, top: 0.06, bottom: [] },
    yuri: { pic: "cnc-yuri-plants.png", x: YURI_X, quay: YURI_QUAY, coil: 0, top: 0.1, bottom: [], out: 0.46 }   // (out: the sub pen further from the land, the user's)
  };
  function sovietPlantRows(atlas, hz) {
    const F = FACTION[cncSide()], CELL_X = F.x, QUAY = F.quay;
    if (S.plantRows && S.plantsOf === F) return S.plantRows;
    S.plantsOf = F; S.yard = null;
    // One line of buildings along the quay, none drawn over another (the user's, 2026-11-28): each one's visible
    // width (CELL_X: its picture's left/right in the cell) side by side with a small gap; setback only staggers depth
    const unit = Math.min(hz * 0.64, PW * 0.28), gap = Math.max(2, Math.round(unit * 0.05));
    const across = (cell, size) => { const w = Math.round(unit * size), e = CELL_X[cell]; return { w, left: Math.floor(w * e[0] / 192), span: Math.ceil(w * (e[1] - e[0]) / 192) + 1 }; };
    const period = QUAY.reduce((n, q) => n + across(q[0], q[1]).span + gap, 0), wide = period + PW + 2;
    S.plantRows = [0, 1, 2].map(layer => {
      const img = pixCanvas(wide, PH), c = img.getContext("2d"), lamps = [], coils = [];
      let tall = Math.max(10, Math.round(unit * 0.32));
      const deck = Math.max(4, Math.round(unit * 0.10));
      const rear = hz - deck - Math.ceil(unit * 0.70), curb = hz - Math.max(3, Math.round(deck * 0.48));
      function plant(cell, at, size, setback) {
        const w = Math.round(unit * size), x = at;
        // Reserve the lower half of the sprite for its ground footprint,
        // including a pixel of shadow. Keep it between the two painted edges.
        const base = Math.min(curb - 2, Math.max(rear + 2 + Math.ceil(w / 2), hz - deck - Math.round(unit * setback)));
        const y = base - w;
        tall = Math.max(tall, hz - y);
        // Trim transparent gutters; each foundation rests on the same pavement.
        const sx = (cell % 2) * 192, sy = Math.floor(cell / 2) * 192;
        const bottom = F.bottom[cell] || 192, ss = F === FACTION.soviet, spr = plantSprite(atlas, F.pic, cell, bottom, w);
        for (let dx = x - period; dx < wide; dx += period) {
          if (dx + w <= 0) continue;
          // The four corners follow the projected slab; the shadow hugs its
          // lower edges and extends a few pixels away from the sunset.
          c.fillStyle = "#49384f";
          c.beginPath();
          c.moveTo(dx + w * (ss && cell === 6 ? 0.33 : ss && cell === 5 ? 0.24 : 0.06), y + w * 0.78);
          c.lineTo(dx + w * 0.49, y + w * (ss && cell === 6 ? 0.88 : 0.60));
          c.lineTo(dx + w * (ss && cell === 6 ? 0.72 : ss && cell === 5 ? 0.81 : 0.99), y + w * 0.82);
          c.lineTo(dx + w * 0.57, y + w + 1);
          c.closePath(); c.fill();
          c.drawImage(spr, dx, y);
        }
        if (cell === F.coil) coils.push({ x: x + w * 0.50, y: y + w * F.top });   // (Tesla coils' or Prism Towers' tops)
      }
      if (layer === 2) {
        tall = Math.max(tall, hz - rear);
        c.fillStyle = "#807086"; c.fillRect(0, rear, wide, hz - rear);
        c.fillStyle = "#a08b9a"; c.fillRect(0, rear, wide, 1);
        // Stagger the concrete joints and repeat them on the strip's period.
        const span = period / 20, course = Math.max(3, Math.round(unit * 0.085));
        c.strokeStyle = "#68586e"; c.lineWidth = 1; c.beginPath();
        for (let y = rear + 1, row = 0; y < curb; y += course, row++) {
          c.moveTo(0, y + 0.5); c.lineTo(wide, y + 0.5);
          const depth = Math.min(course, curb - y);
          for (let i = -1; i <= Math.ceil(wide / span); i++) {
            const x = Math.round((i + (row % 2) / 2) * span);
            c.moveTo(x, y); c.lineTo(x - depth * 1.6, y + depth);
          }
        }
        c.stroke();
        // Angled access roads separate the yards. Back-row foundations are
        // painted first so the near buildings occlude them as on an RTS map.
        for (let start = -period; start < wide; start += period) {
          for (const at of [0.17, 0.47, 0.83]) {
            const x = start + Math.round(at * period);
            c.fillStyle = "#514759"; c.beginPath();
            c.moveTo(x, rear); c.lineTo(x + 7, rear);
            c.lineTo(x + 7 - (curb - rear), curb); c.lineTo(x - (curb - rear), curb);
            c.closePath(); c.fill();
          }
        }
        c.fillStyle = "#483b54"; c.fillRect(0, rear, wide, 1);
        c.fillStyle = "#c397a7"; c.fillRect(0, rear + 1, wide, 1);
        let at = 0;
        for (const [cell, size, setback] of QUAY) {
          const k = across(cell, size);
          if (setback === "sea") S.yard = { cell, x: at - k.left, w: k.w };   // (the shipyard: drawn in the water, city())
          else plant(cell, at - k.left, size, setback);
          at += k.span + gap;
        }
        c.fillStyle = "#292641"; c.fillRect(0, curb, wide, hz - curb);
        c.fillStyle = "#c78098"; c.fillRect(0, curb - 1, wide, 1);
        for (let i = 0; i < 8; i++) {
          const x = Math.round((i + 0.5) * period / 8);
          lamps.push({ x, y: hz - 3, w: 2, lvl: 0 });
          for (let dx = x; dx < wide; dx += period) {
            c.fillStyle = "#efa89d"; c.fillRect(dx, hz - 3, 2, 1);
          }
        }
      } else {
        for (let start = 0; start < wide; start += period) {
          if (layer === 0) {
            for (const position of [0.03, 0.48, 0.77]) {
              const x = start + Math.round(period * position);
              c.fillStyle = "#67516e"; c.fillRect(x, hz - tall, Math.round(unit * 0.37), tall);
              c.fillStyle = "#493e62"; c.fillRect(x + 2, hz - tall + 3, Math.round(unit * 0.37), tall - 3);
            }
          } else {
            const y = hz - Math.round(unit * 0.23);
            c.fillStyle = "#635271"; c.fillRect(start, y, period, 3);
            c.fillStyle = "#ad7087"; c.fillRect(start, y, period, 1);
            for (let i = 0; i < 6; i++) c.fillRect(start + Math.round(period * i / 6), y + 3, 1, hz - y - 3);
          }
        }
      }
      return { img, L: period, tall, coils, lamps };
    });
    return S.plantRows;
  }

  // (Christmas's, Neon City: a row of buildings with snow on its rooftops and fairy lights along them, two pictures
  // made from the row's own (any row: the usual buildings, Clock Town's, the C&C bases'), the lights' colours one way
  // round and the other, taking turns; snow wherever the picture's top edge runs level for two pixels or more, so the
  // roofs and ledges, never the walls.
  // li: the row (0 the far one: dimmer snow, no lights)
  function snowStrip(lay, li) {
    if (lay.snow && lay.snowOf === lay.img) return lay.snow[S.twk];
    const src = lay.img, w = src.width, h = src.height, cv = [pixCanvas(w, h), pixCanvas(w, h)];
    const snow = [[236, 238, 255], [200, 198, 236], [150, 140, 196]][li], every = li === 2 ? 3 : 4;
    let px = null;
    try { px = src.getContext("2d").getImageData(0, 0, w, h).data; } catch (e) { px = null; }
    for (let k = 0; k < 2; k++) {
      const x = cv[k].getContext("2d");
      x.drawImage(src, 0, 0);
      if (!px) continue;
      const on = (X, Y) => X >= 0 && X < w && Y >= 0 && Y < h && px[(Y * w + X) * 4 + 3] >= 128;
      const edge = (X, Y) => on(X, Y) && !on(X, Y - 1);
      for (let X = 0; X < w; X++) for (let Y = 1; Y < h; Y++) {
        if (!edge(X, Y)) continue;
        if (!(edge(X - 1, Y) || edge(X + 1, Y))) continue;   // (level for two pixels or more: never an aerial's tip)
        x.fillStyle = css(snow); x.fillRect(X, Y - 1, 1, 1);
        x.fillStyle = css(mix(snow, [120, 110, 170], 0.25)); x.fillRect(X, Y, 1, 1);
        if (li && X % every === 0 && on(X, Y + 1) && on(X, Y + 2)) { const col = LIGHTS[(X / every + k) % LIGHTS.length]; x.fillStyle = css(col); x.fillRect(X, Y + 1, 1, 1); }
      }
      (lay.lights || []).forEach(([X, Y], n) => { if (on(X, Y)) { x.fillStyle = css(LIGHTS[(n + k) % LIGHTS.length]); x.fillRect(X, Y, 1, 1); } });   // (Clock Town's garlands' bulbs)
    }
    lay.snow = cv; lay.snowOf = src;
    return cv[S.twk];
  }

  function waterfrontLights(lay, ix, f) {
    let lit = 0;
    for (const lamp of lay.lamps) {
      let x = lamp.x - ix;
      if (x < 0) x += lay.L;
      if (x >= PW + 2) {
        if (x + lamp.w <= lay.L) continue;
        x -= lay.L;
      }
      const band = Math.max(0, Math.min(47, Math.floor(48 * x / PW)));
      const target = f.lv ? Math.min(1, f.lv[band] * 1.4) : 0;
      lamp.lvl += (target - lamp.lvl) * Math.min(1, f.dt * (target > lamp.lvl ? 14 : 3));
      S.sg.fillStyle = "#533449"; S.sg.fillRect(x, lamp.y, lamp.w, lamp.w);
      const n = Math.round(lamp.w * lamp.lvl);
      S.sg.fillStyle = "#ffd16c"; S.sg.fillRect(x, lamp.y + lamp.w - n, lamp.w, n);
      if (x + lamp.w > lay.L) {
        S.sg.fillStyle = "#533449"; S.sg.fillRect(x - lay.L, lamp.y, lamp.w, lamp.w);
        S.sg.fillStyle = "#ffd16c"; S.sg.fillRect(x - lay.L, lamp.y + lamp.w - n, lamp.w, n);
      }
      lit += n;
    }
    return lit;
  }

  // the water's ripple: each row's nudge sideways (slow: quick, it shimmered), moved on ten times a second
  // soft: for the detailed pictures (C&C's base, Clock Town), which flickered with each row jumping on its own (the
  // user's, 2026-11-28): a slow sway in broad bands, at most a pixel or so
  function ripple(hz, f, soft) {
    const tick = Math.floor(f.t * 10), t = tick / 10, rows = [];
    for (let y = hz; y < PH; y++) rows.push(soft
      ? Math.round(Math.sin(y * 0.22 + t * (f.calm ? 0.15 : 0.45)) * (0.25 + (y - hz) / (PH - hz) * 0.9))
      : Math.round(Math.sin(y * 0.9 + t * (f.calm ? 0.3 : 0.8)) * (0.6 + (y - hz) / (PH - hz) * 1.2)));
    return { tick: tick, rows: rows };
  }

  function city(g, f, k, v) {
    const L = look.city, W = f.W, H = f.H, hz = Math.round(PH * L.hz), Y = H * hz / PH;
    const ring = haloWanted();                       // (Halo's: the ring behind the buildings, in the water too, no sun)
    if (ring) haloRing(bg, hz, L);
    S.sunShown = !ring;
    const cols = L.layers.map(hex), wins = L.window.map(hex), bars = VizCfg.c.vapor.windows === "bars", par = [0.25, 0.5, 1];
    // three rows of buildings scrolling sideways, the far ones slower; the near row's windows belong to each building
    // and go along with it (the user's, 2026-11-26: they'd crawled and popped about, being picked by where on the
    // screen they were). Windows: Like Bars: each near building lit from the bottom up by the part of the music
    // where it is on the screen (low notes on the left), quick up and slow down like the bars.
    // Smooth: each row slid on by its part-pixel at full size (a whole scaled-up pixel at a time, the scroll
    // stepped). Easy going (the user's: too demanding): each row drawn once (cityRow), its reflection made again
    // only when it has moved a pixel or the ripple has moved on
    const painting = S.zelda && loadPic("zelda-clock-town.png");
    const town = painting && clockTownRows(painting, hz);
    const atlas = S.cnc && loadPic(FACTION[cncSide()].pic);
    const plants = atlas && sovietPlantRows(atlas, hz);
    const themedRows = town || plants;
    if (plants) S.cncSeen.push("plants", cncSide());
    if (town) {
      const diameter = Math.max(8, Math.round(Math.min(PW * 0.12, PH * 0.2)));
      const x = Math.round(PW * 0.10), y = Math.round(hz * 0.23);
      bg.save(); bg.beginPath(); bg.arc(x, y, diameter / 2, 0, TAU); bg.clip();
      bg.drawImage(painting, 76, 68, 179, 177, x - diameter / 2, y - diameter / 2, diameter, diameter);
      bg.restore();
    }
    const rp = ripple(hz, f, !!themedRows);
    let lit = 0;
    const pat = {}, part = [], src = [], sx = [];
    for (let li = 0; li < 3; li++) {
      const lay = themedRows ? themedRows[li] : cityRow(li, hz, cols, wins, bars), sh = (S.coff * 6 * par[li]) % lay.L, ix = Math.floor(sh);
      part.push(sh - ix); src.push(S.xmas ? snowStrip(lay, li) : lay.img); sx.push(ix);   // (Christmas's: snow and lights on the roofs)
      if (li !== 2) continue;
      S.holyRow = [lay, ix]; S.row2 = src[2];
      if (bars) { S.sg.clearRect(0, 0, PW + 2, PH); S.sg.drawImage(src[2], ix, 0, PW + 2, PH, 0, 0, PW + 2, PH); src[2] = S.strip; sx[2] = 0; }
      if (themedRows) {
        if (bars) lit += waterfrontLights(lay, ix, f);
        continue;
      }
      for (const b of lay.b) {
        let x = b.x - ix; if (x + b.w < 0) x += lay.L; if (x >= PW + 2) continue;
        let shown = b.bits;
        if (bars) {
          const band = Math.max(0, Math.min(47, Math.floor((x + b.w / 2) / PW * 48)));
          const want = f.lv ? Math.min(1, (f.lv[band] || 0) * 1.15) : 0;
          b.lvl = (b.lvl || 0) + (want - (b.lvl || 0)) * Math.min(1, f.dt * (want > (b.lvl || 0) ? 14 : 2.5));
          const rows = floors(b, hz), up = Math.round(b.lvl * rows), wy = hz - Math.round(b.h * PH) + 2;
          // (two pictures a building, made once: every window lit, and every one lit bright; the floors lit now are
          // copied from the first, the top one of them from the second. 2026-11-27, audit L29: a picture had been kept
          // for each building at each level, hundreds of them)
          if (!b.lit || b.litHz !== hz) {
            const n = pixCanvas(b.w, hz), w = pixCanvas(b.w, hz);
            windows(n.getContext("2d"), b, 0, hz, wins, rows + 1); windows(w.getContext("2d"), b, 0, hz, wins, rows + 1, true);
            b.lit = { n: n, w: w, bits: {} }; b.litHz = hz;
          }
          if (up > 1) { const y0 = wy + (rows - up + 1) * 3, h = (up - 2) * 3 + 1; S.sg.drawImage(b.lit.n, 0, y0, b.w, h, x, y0, b.w, h); }
          if (up > 0) { const y = wy + (rows - up) * 3; S.sg.drawImage(b.lit.w, 0, y, b.w, 1, x, y, b.w, 1); }
          shown = b.lit.bits[up] || (b.lit.bits[up] = windows(null, b, 0, hz, wins, up));
        }
        for (let i = 0; i < shown.length; i++) if (shown.charCodeAt(i) === 49) lit++;
        if (x >= 1 && x + b.w < PW - 1) pat[b.seed.toFixed(3)] = shown;   // (wholly on the screen: its windows, for the tests)
      }
    }
    S.lit = [lit, pat];
    S.line = hz - (town ? town[0].tall : plants ? plants[2].tall * 0.55 : rowHeight(S.city[2].b) * PH);
    const rows = themedRows || S.city;
    // the water: the sky mirrored (mirror), then each row of buildings mirrored in its own strip and slid on with it,
    // then the tint over them all
    mirror(mg, hz, f, 0, null);
    for (let li = 0; li < 3; li++) {
      // (made again when the row has moved a pixel, its picture changed (the other side's base) or, for the bars'
      // strip (always at 0, its lights live), every ripple tick: the user's, 2026-11-29, the reflections had stuck)
      const key = (town ? "town|" : plants ? "plants|" : "") + (li === 2 && bars ? "bars" + S.holyRow[1] + "|" + rp.tick : sx[li]) + "|" + (themedRows ? "" : rp.tick) + "|" + hz;
      if (S.rKey[li] === key && S.rSrc[li] === (li === 2 && bars ? S.row2 : src[li])) continue;
      S.rKey[li] = key; S.rSrc[li] = li === 2 && bars ? S.row2 : src[li];
      const rc = S.rfl[li], deep = Math.min(PH, hz + rows[li].tall);
      rc.clearRect(0, 0, PW + 2, PH);
      for (let y = hz; y < deep; y++) rc.drawImage(src[li], sx[li], hz - (y - hz) - 1, PW + 2, 1, themedRows ? 0 : rp.rows[y - hz], y, PW + 2, 1);
    }
    S.drawPix(g, W, H, () => {
      if (S.zelda) return;
      if (S.cnc) {                                   // (Command & Conquer's: the hammer and sickle for the sun, off to the left behind the buildings)
        const by = Math.round(S.line) + 4, r = Math.max(8, Math.min(20, (by - 6) / 2.2));
        const cy = S.plantRows ? Math.max(PH * 0.16, Math.min(by - r * 0.8, hz - S.plantRows[2].tall - r * 0.7)) : by - r * 0.8;   // (over the base, clear of its tallest, never up at the top: the user's)
        (S.yuri ? cncYuri : S.allied ? cncEagle : cncHammer)(g, PW * 0.27 * W / PW, cy * H / PH, r * 0.56 * H / PH);
      } else if (S.marioImg) {                       // (Mario's: a ? Block for the moon, the user's picture, 2026-11-27: off to
        const by = Math.round(S.line) + 4, k = Math.max(1, Math.min(3, Math.floor((by - 8) / 16)));   // the left, behind the
        mario(g, "qblock", PW * 0.27, by, k, W / PW, H / PH);                                           // buildings, its foot hidden)
        g.imageSmoothingEnabled = true;
      } else if (!ring) sun(g, W * 0.5, Y - H * 0.16, Math.min(W, H) * 0.2, L.sun, S.off * 0.03 * (f.calm ? 0 : 1), 0.8);
      cityFight(g, f, W / PW, H / PH);               // (Power Rangers': Goldar and the Dragonzord, behind the buildings)
      ozCity(g, f, W / PW, H / PH);                  // (Dragon Ball Z's: Vegeta's Great Ape, behind the buildings)
      g.imageSmoothingEnabled = true;
    }, f);
    g.imageSmoothingEnabled = false;
    // the detailed bases' reflections (C&C's, Clock Town) sway smoothly at full size, a screen pixel at a time, every
    // frame (the user's, 2026-11-29: still some flicker, each row jumping a whole scaled-up pixel ten times a second)
    const sway = (y) => f.calm ? 0 : Math.round(Math.sin(y * 0.22 + f.t * 0.45) * (0.15 + (y - hz) / (PH - hz) * 0.6) * W / PW);
    for (let li = 0; li < 3; li++) {
      const dx = -part[li] * W / PW, dw = (PW + 2) * W / PW, top = hz - rows[li].tall, deep = Math.min(PH, hz + rows[li].tall);
      g.drawImage(src[li], sx[li], top, PW + 2, hz - top, dx, top * H / PH, dw, Y - top * H / PH);
      front(src[li], sx[li], top, PW + 2, hz - top, dx / W, top / PH, dw / W, (Y - top * H / PH) / H, top);
      if (themedRows) for (let y = hz; y < deep; y += 2) { const n = Math.min(2, deep - y); g.drawImage(S.refl[li], 0, y, PW + 2, n, dx + sway(y), y * H / PH, dw, n * H / PH); }
      else g.drawImage(S.refl[li], 0, hz, PW + 2, deep - hz, dx, Y, dw, (deep - hz) * H / PH);
    }
    g.imageSmoothingEnabled = true;
    const gr = g.createLinearGradient(0, Y, 0, H), c0 = hex(L.ground[0]), c1 = hex(L.ground[1]);
    gr.addColorStop(0, css(c0, 0.55)); gr.addColorStop(1, css(c1, 0.85));
    g.fillStyle = gr; g.fillRect(0, Y, W, H - Y);
    // (no glint of the sun on this water, the user's: the buildings are in front of the sun)
    if (plants && S.yard) {                          // (C&C's naval shipyard out on the water in front of its bare stretch of quay, the user's)
      // drawn from the same crisp picture as the quay's buildings; its reflection (the user's, 2026-11-29: had looked
      // wrong, squashed and smeared) full height, upside down from its own waterline, faded, swaying with the rest
      const yd = S.yard, F = FACTION[cncSide()], lay = plants[2], sw = W / PW, shh = H / PH, foot = hz + Math.round((PH - hz) * (F.out || 0.34));
      const spr = plantSprite(atlas, F.pic, yd.cell, 192, yd.w), deep = Math.min(yd.w, PH - foot);
      g.imageSmoothingEnabled = false;
      for (let x = ((yd.x - S.holyRow[1] - part[2]) % lay.L + lay.L) % lay.L - lay.L; x < PW + 2; x += lay.L) {
        if (x + yd.w < 0) continue;
        g.globalAlpha = 0.3;
        for (let r = 0; r < deep; r++) g.drawImage(spr, 0, yd.w - 1 - r, yd.w, 1, x * sw + sway(foot + r), (foot + r) * shh, yd.w * sw, shh);
        g.globalAlpha = 1;
        g.drawImage(spr, x * sw, (foot - yd.w) * shh, yd.w * sw, yd.w * shh);
        S.cncSeen.push("yard");
      }
      g.imageSmoothingEnabled = true;
    }
    if (plants) {
      const lay = plants[2], offset = S.holyRow[1] + part[2];
      const tops = lay.coils.map(coil => [
        ((coil.x - offset + lay.L) % lay.L) * W / PW, coil.y * H / PH
      ]);
      S.cncSeen.push(S.yuri ? "psychic" : S.allied ? "prism" : "tesla");
      if (!f.calm && S.lift > 0.25) {
        const k = Math.floor(f.t * 12);
        tops.sort((a, b) => a[0] - b[0]);
        for (let i = 0; i < tops.length; i++) {
          const a = tops[i], b = tops[i + 1];
          if (S.allied) { if (b && b[0] - a[0] < W * 0.6) prismBeam(g, a[0], a[1], b[0], b[1], f); else prismBeam(g, a[0], a[1], a[0] + W * 0.06, a[1] - H * 0.16, f); continue; }   // (the Allies': beams between the Prism Towers)
          const col = S.yuri ? [205, 120, 255] : null;   // (Yuri's Psychic Towers: purple arcs)
          if (b && b[0] - a[0] < W * 0.45) zap(g, a[0], a[1], b[0], b[1], k + i * 13, f, col);
          else zap(g, a[0], a[1], a[0] + (hash(k, i) - 0.5) * W * 0.12, a[1] - H * 0.12, k + i * 7, f, col);
        }
      }
    }
    if (holyWanted()) {                              // (Christian's: a neon cross on the tallest buildings, going along with them)
      const lay = S.holyRow[0], ix = S.holyRow[1];
      for (const b of holyTall(lay)) {
        let x = b.x - ix; if (x + b.w < 0) x += lay.L; if (x >= PW + 2 || x + b.w < 0) continue;
        holyNeon(g, (x + b.w / 2 - part[2]) * W / PW, (hz - Math.round(b.h * PH)) * H / PH, PH * 0.12 * H / PH, H / PH, f, Y);
      }
    }
    if (S.xmas) S.xmasSeen.push("roofs");
  }
  // the water below the horizon: the sky above it mirrored, each row nudged sideways a little (ripple), made again
  // ten times a second (not every frame), then tinted
  function mirror(c, hz, f, tint, cols) {
    const rp = ripple(hz, f), key = rp.tick + "|" + hz + "|" + S.scene;
    if (S.wKey !== key) {
      S.wKey = key;
      S.wg.clearRect(0, 0, PW, PH);
      for (let y = hz; y < PH; y++) {
        const src = hz - (y - hz) - 1; if (src < 0) break;
        S.wg.drawImage(back, 0, src, PW, 1, rp.rows[y - hz], y, PW, 1);
      }
    }
    c.drawImage(S.water, 0, 0);
    if (!cols) return;
    const gr = c.createLinearGradient(0, hz, 0, PH), c0 = hex(cols[0]), c1 = hex(cols[1]);
    gr.addColorStop(0, css(c0, tint)); gr.addColorStop(1, css(c1, Math.min(1, tint + 0.3)));
    c.fillStyle = gr; c.fillRect(0, hz, PW, PH - hz);
  }
  function glint(g, cx, Y, r, col, f, a) {
    const H = f.H;
    for (let i = 0; i < 9; i++) {
      const yy = Y + (i + 0.5) * (H - Y) / 11, w = r * (1.4 - i * 0.11) * (0.85 + 0.15 * Math.sin(f.t * (f.calm ? 0.3 : 0.7) + i * 1.7));
      g.fillStyle = css(col, a * (0.55 - i * 0.05)); g.fillRect(cx - w / 2, yy, w, Math.max(1, (H - Y) / 60));   // (steady: never with the beat)
    }
  }

  function sea(g, f, k, v) {
    const L = look.sea, W = f.W, H = f.H, hz = Math.round(PH * L.hz), Y = H * hz / PH;
    // clouds drifting across, over the first stars (x and y: fractions of the width and height)
    const ring = haloWanted(), sunX = 0.62;   // (Halo's: the ring in the middle and no sun, the user's, 2026-11-28)
    if (ring) haloRing(bg, hz, L);
    S.sunX = ring ? 0 : sunX; S.sunShown = !ring;
    if (!S.marioImg) S.mcApart = false;
    else if (!S.mcApart) {                           // (Mario's clouds never overlap, the user's, 2026-11-27: spaced out once,
      S.mcApart = true; S.mcFront = 0;                              // then all drift at one speed, and one going round comes back clear)
      const ms = S.clouds.filter((o) => o.id < MARIO_CLOUDS);
      for (let i = 0; i < ms.length; i++) if (marioCloudHits(ms[i], ms.slice(0, i))) marioCloudPlace(ms[i], ms.slice(0, i), ms[i].x);
    }
    S.mcHit = false;
    const mcs = S.marioImg ? S.clouds.filter((o) => o.id < MARIO_CLOUDS) : null, mcDraw = [], cDraw = [];
    for (const c of S.clouds) {
      if (mcs && c.id >= MARIO_CLOUDS) continue;
      // (Mario's: his clouds instead, the user's picture, whole pixels, a little smaller than the usual cloud)
      const mc = S.marioImg ? MARIO["cloud" + (c.id % 4)] : null, mk = mc ? marioCloudK(c, mc) : 1;
      const cw = mc ? mc[2] * mk : c.img.width, chh = mc ? mc[3] * mk : c.img.height;
      c.x -= v * (mc ? 0.8 : c.v) * f.dt * 0.011;
      if (c.x * PW + cw < 0) {
        if (mc) marioCloudPlace(c, mcs.filter((o) => o !== c), 1 + R() * 0.3);
        else { c.x += 1 + cw / PW + R() * 0.5; c.y = 0.05 + 0.4 * R(); }
      }
      if (mc && marioCloudHits(c, mcs.filter((o) => o !== c))) S.mcHit = true;
      const cy = Math.round(c.y * PH);
      if (cy + chh < hz) {
        if (mc) { mario(bg, "cloud" + (c.id % 4), Math.round(c.x * PW) + cw / 2, cy + chh, mk); mcDraw.push([c.id % 4, Math.round(c.x * PW) + cw / 2, cy + chh, mk]); }
        else { bg.drawImage(c.img, Math.round(c.x * PW), cy); cDraw.push([c.img, Math.round(c.x * PW), cy]); }
      }
    }
    mirror(mg, hz, f, 0.35, L.ground);
    // little wave lines
    mg.fillStyle = L.wave || "rgba(255,214,200,0.45)";
    for (let i = 0; i < 26; i++) {
      const yy = hz + 2 + Math.floor(hash(i, 3) * (PH - hz - 3)), len = 2 + Math.floor(hash(i, 7) * 5 * (1 + (yy - hz) / (PH - hz)));
      const xx = ((hash(i, 11) * PW * 1.5 - S.off * 3 * (0.5 + (yy - hz) / (PH - hz))) % (PW * 1.5) + PW * 1.5) % (PW * 1.5) - PW * 0.25;
      mg.fillRect(Math.round(xx), yy, len, 1);
    }
    dragonzord(mg, hz, f);                           // (Power Rangers': the Dragonzord rising out of the sea)
    saiyanPods(mg, hz, f);                           // (Dragon Ball Z's: two Saiyan pods flying over, behind the palms; no Vegeta on the beach, the user's)
    ng.clearRect(0, 0, PW, PH);
    const sway = f.calm ? 0 : Math.sin(f.t * 0.6) * 0.06;
    const u = palmUnit();
    S.nSeaPalm = 0;
    if (!ozWanted()) {                               // (Dragon Ball Z's: no palms, so Kame House is the focus, the user's, 2026-11-28)
      const orn = S.xmas ? 2 : 0;                     // (Christmas's: fairy lights and baubles on them)
      palmAt(ng, Math.round(PW * 0.06), PH + 2, u * 0.78, 0.35, L.palm, sway, 1, orn);
      palmAt(ng, Math.round(PW * 0.13), PH + 2, u * 0.55, 0.2, L.palm, -sway, 1, orn);
      palmAt(ng, Math.round(PW * 0.95), PH + 2, u * 0.66, -0.3, L.palm, sway * 0.8, 1, orn);
      S.nSeaPalm = 3;
    }
    front(near, 0, 0, PW, PH, 0, 0, 1, 1);
    S.drawPix(g, W, H, () => {
      if (!ring) sun(g, W * sunX, Y - H * 0.03, Math.min(W, H) * 0.17, L.sun, S.off * 0.02 * (f.calm ? 0 : 1), 0.7);
      if (S.xmas) sleigh(g, f, sunX, (Y - H * 0.03) / H, W, H);   // (Christmas's: the sleigh over the low sun)
      // (Mario's clouds again in front of the sun, the user's, 2026-11-27; the ones on the back layer give the sea's reflection)
      for (const q of mcDraw) mario(g, "cloud" + q[0], q[1], q[2], q[3], W / PW, H / PH);
      // (the usual clouds too, in front of the sun, the user's, 2026-11-28; the back layer's give the sea's reflection)
      g.imageSmoothingEnabled = false;
      for (const q of cDraw) g.drawImage(q[0], q[1] * W / PW, q[2] * H / PH, q[0].width * W / PW, q[0].height * H / PH);
      g.imageSmoothingEnabled = true;
      nimbus(g, hz, f, W / PW, H / PH);              // (Dragon Ball Z's: Goku on the Flying Nimbus, between the pods' passes, behind the palms)
    }, f);
    S.mcFront = mcDraw.length; S.cFront = cDraw.length;
    if (!ring) glint(g, W * sunX, Y, Math.min(W, H) * 0.17, hex(L.sun[0]), f, 0.85);
    kameHouse(g, hz, f, W / PW, H / PH);             // (Dragon Ball Z's: Kame House out on the water, behind the palms)
    if (holyWanted()) holySea(g, hz, f, W / PW, H / PH);   // (Christian's: Jesus walking on the water, behind the palms)
    if (S.zelda) zeldaBoat(g, hz, f, W / PW, H / PH, L);   // (Zelda's: Link on his boat, behind the palms)
    if (S.cnc) cncCarrier(g, hz, f, W / PW, H / PH, L);   // (Command & Conquer's: an Allied aircraft carrier, behind the palms)
    S.drawNear(g, W, H);
  }

  // drawing the pixel layers onto the screen, sharp: the sky, then whatever goes between (the sun), then the rest
  S.drawPix = (g, W, H, between, f) => {
    g.imageSmoothingEnabled = false;
    g.drawImage(back, 0, 0, W, H);
    if (between) between();
    if (S.demonImg && f) cacodemons(g, W, H, f);   // (in front of the sun, behind what stands on the ground)
    g.imageSmoothingEnabled = false;
    g.drawImage(mid, 0, 0, W, H);
    g.imageSmoothingEnabled = true;
  };
  S.drawNear = (g, W, H) => { g.imageSmoothingEnabled = false; g.drawImage(near, 0, 0, W, H); g.imageSmoothingEnabled = true; };

  // what stands in front of the sky this frame (mountains, buildings, palms, the car), for a theme's sky things to go
  // behind (2026-11-27, the user's: planes and the like lined up with the skyline): each picture as it was drawn, its
  // place a fraction of the screen; top: the highest of it (pixel rows), for where they fly
  function front(img, sx, sy, sw, sh, dx, dy, dw, dh, top) {
    S.front.push([img, sx, sy, sw, sh, dx, dy, dw, dh]);
    if (top != null) S.top = Math.min(S.top, top);
  }
  // a row of buildings' usual height (a fraction of the screen's height): the average, by width
  function rowHeight(bs) { let a = 0, w = 0; for (let i = 0; i < bs.length; i++) { a += bs[i].h * bs[i].w; w += bs[i].w; } return w ? a / w : 0; }
  function maxOf(a) { let m = 0; for (let i = 0; i < a.length; i++) if (a[i] > m) m = a[i]; return m; }
  // for viztheme.js: the horizon, the skyline's top and its usual height (line: where the planes fly, in and out behind
  // the taller buildings and peaks; the user's, 2026-11-27), fractions of the height down, and what stands in front of the
  // sky drawn solid onto c (w x h, the same box as the scene), the ground below the horizon too
  function scenery() {
    if (!S.last || !S.front) return null;
    const list = S.front, hz = S.hz;
    return { hz: hz, top: Math.min(hz, S.top), line: Math.max(Math.min(hz, S.top), Math.min(hz, S.lineF)), scene: KEYS[S.scene], front: function (c, w, h) {
      c.imageSmoothingEnabled = false;
      for (let i = 0; i < list.length; i++) { const q = list[i]; c.drawImage(q[0], q[1], q[2], q[3], q[4], q[5] * w, q[6] * h, q[7] * w, q[8] * h); }
      c.imageSmoothingEnabled = true;
      c.fillStyle = "#000"; c.fillRect(0, Math.floor(hz * h), w, h - Math.floor(hz * h));
    } };
  }

  // (Mario's: what stands along the road instead of the palms, by each palm's id (they take turns side to side): pipes
  // with piranha plants and fire flowers, no palms, the user's, 2026-11-27)
  const ROADSIDE = ["piranha", "piranha", "flower", "flower"];
  // the Rangers' colours for the Morphin Grid: red, blue, yellow, pink, black (black as a dark steel, so it shows on
  // the dark floor)
  const MORPHIN = ["#ff2b2b", "#2f7dff", "#ffd52b", "#ff5fb8", "#7c8496"];
  function morphinWanted() {
    return looksAs(["rangers"], "colours");
  }
  const SCENES = [grid, drive, city, sea];
  // (the scenes ticked in the visualiser menu, two or more (2026-12-02, the user's): taking turns with just them; vizPool.
  // Each a scene ("city": the look held for it, as before) or a scene with one of its looks ("city|zelda"), so two looks
  // of one scene take turns as two scenes do (vizVaporEntry))
  const ENT = (i, lk) => (lk ? KEYS[i] + "|" + lk : KEYS[i]);
  const PARSE = (e) => { const s = String(e), j = s.indexOf("|"); return j < 0 ? [KEYS.indexOf(s), null] : [KEYS.indexOf(s.slice(0, j)), s.slice(j + 1)]; };
  const hidLook = (lk) => !!(lk && typeof vizHolyHid === "function" && vizHolyHid("look", lk));
  function ticked(C) {
    return C.scene === "turns" ? vizPool(C, (e) => { const [i, lk] = PARSE(e); return i >= 0 && !hidLook(lk); }) : null;
  }
  const tickSt = {};                                   // (vizPoolNew's: the ticked list last seen)
  const bag = {};                                      // (Shuffle's, vizTurnNext)
  // the next in turn after e (a scene, or a scene and look): the ticked ones', or all the scenes
  function after(C, e, by) {
    const r = ticked(C);
    if (!r) { const i = Math.max(0, PARSE(e)[0]); return KEYS[(i + by + KEYS.length) % KEYS.length]; }
    const j = r.indexOf(e);
    return j < 0 ? r[by > 0 ? 0 : r.length - 1] : r[(j + by + r.length) % r.length];
  }
  // which scene: the one picked in the settings (or the next-shape button's), else taking turns
  function wanted(C) {
    if (S.override >= 0 && S.overrideFor === C.scene) return S.override;
    S.override = -1;
    const i = KEYS.indexOf(C.scene);
    return i >= 0 ? i : S.scene;
  }

  function draw(g, f) {
    const W = f.W, H = f.H, C = VizCfg.c.vapor, calm = still(), now = f.t * 1000;
    S.cheap = !!(f.cheap || f.lite);                 // (the same picture drawn a quicker way: VizQual)
    f = { W: W, H: H, dpr: f.dpr || 1, t: f.t, dt: Math.min(0.1, f.dt || 1 / 60), beat: f.beat || 0, energy: f.energy || 0, lv: f.lv, lite: f.lite, calm: calm };
    // the look (Doom's hellscape or the usual): at once to start, else changed in the dark of a dip, as a new scene
    const lk = wantLook();
    if (!back || !S.started) { if (look !== lk) { look = lk; back = null; } }
    else if (lk !== look && S.lookTo !== lk) { S.lookTo = lk; S.lookAt = now; }
    else if (lk === look && S.lookTo) S.lookTo = null;
    if (S.lookTo && now - S.lookAt >= 600) { look = S.lookTo; S.lookTo = null; back = null; }
    // (Christmas's version: at once to start, else coming or going in the dark of a dip, as a look)
    const xm = xmasWanted();
    if (!back || !S.started) { S.xmas = xm; S.xmasTo = null; }
    else if (xm !== S.xmas && S.xmasTo !== xm) { S.xmasTo = xm; S.lookAt = now; }
    else if (xm === S.xmas && S.xmasTo != null) S.xmasTo = null;
    if (S.xmasTo != null && now - S.lookAt >= 600) { S.xmas = S.xmasTo; S.xmasTo = null; }
    S.twk = calm ? 0 : Math.floor(f.t * 2) % 2; S.nHats = 0; S.xmasSeen = [];
    if (W !== W0 || H !== H0 || !!f.lite !== lite0 || !back) size(W, H, f.lite);
    // louder, faster; the neon's flare on a beat
    S.loud += (Math.min(1, f.energy * 1.8) - S.loud) * Math.min(1, f.dt * 3);
    const v = C.speed * (calm ? 0.5 : 1) * (0.25 + 1.75 * S.loud);
    S.off += f.dt * v;
    S.dts += (f.dt - S.dts) * 0.1;
    S.cv += (v - S.cv) * Math.min(1, f.dt * 0.6);
    S.coff += S.dts * S.cv;
    if (f.beat > 0.5 && now - S.beatAt > 250) S.beatAt = now;
    S.lift = calm ? 0 : vizVaporLift(now - S.beatAt) * C.flicker;
    // the scene: a dip to dark and back when it changes
    let want = wanted(C);
    if (!S.started) {                                    // (taking turns: from a scene at random, not always the first, 2026-12-11)
      if (C.scene === "turns" && S.override < 0) { const r = ticked(C); if (r && r.length) { const p = PARSE(r[Math.floor(R() * r.length)]); if (p[0] >= 0) { want = p[0]; S.vlook = p[1]; } } else if (!r) want = Math.floor(R() * KEYS.length); }
      S.started = true; S.scene = want; S.shenRed = R() < 0.5; S.gridAt = now;
    }
    // (asked for: by the next-shape button, a turn ending or the setting; in Sunset Drive with Dragon Ball Z the wish
    // first (Shenron gone, the Dragon Balls scattering), begun WISH before a turn ends, the dip held till it's done)
    const wish = wishy(calm);
    let ask = S.askTo, askLook = ask >= 0 ? S.askLook : null;
    const mine = ticked(C), tickedNow = S.started ? vizPoolNew(tickSt, mine) : null;   // (one just ticked: it, now; one not ticked up: on)
    if (!mine && S.vlook != null && S.visit == null) S.vlook = null;      // (none ticked now: the looks held for the scenes again)
    const here = ENT(S.scene, S.vlook);
    // (one tapped in the menu, ticked or not, 2026-12-03: a scene, or a scene with a look, shown now, the ticks as they
    // were, a turn while they take turns; VizVisit)
    const vk = VizVisit.take("vapor"), sig = vizVisitSig(C, "scene");
    if (vk !== undefined && PARSE(vk)[0] >= 0) {
      S.visit = String(vk); S.visitFor = sig; S.override = -1; S.turnT = 0;
      S.visitFrom = S.askTo >= 0 ? ENT(S.askTo, S.askLook) : S.dipTo >= 0 ? ENT(S.dipTo, S.dipLook) : here;
      if (S.visit !== here) [ask, askLook] = PARSE(S.visit); else { ask = -1; S.askTo = -1; S.dipTo = -1; }
    } else if (S.visit != null && S.visitFor !== sig) S.visit = null;
    if (S.visit != null) {
      if (ask < 0 && (mine || C.scene === "turns") && S.dipTo < 0) {
        S.turnT += f.dt;
        if (S.turnT > vizTurnFor(C, VIZ_VAPOR_TURN)) { S.turnT = 0; [ask, askLook] = PARSE(vizShuffleOn(C) ? vizTurnNext(bag, mine || KEYS, mine ? S.visitFrom : S.visit) : mine ? mine[(mine.indexOf(S.visitFrom) + 1) % mine.length] : after(C, S.visit, 1)); S.visit = null; }
      }
    }
    else if (ask < 0 && mine && S.dipTo < 0 && (tickedNow != null ? tickedNow !== here : mine.indexOf(here) < 0)) { S.turnT = 0; [ask, askLook] = PARSE(tickedNow != null ? tickedNow : mine[0]); }
    else if (ask < 0 && C.scene === "turns" && S.override < 0) {
      S.turnT += f.dt;
      if (wish && S.wishAt < 0 && S.dipTo < 0 && S.turnT > vizTurnFor(C, VIZ_VAPOR_TURN) - WISH / 1000) S.wishAt = now;
      if (S.turnT > vizTurnFor(C, VIZ_VAPOR_TURN)) { S.turnT = 0; [ask, askLook] = PARSE(vizShuffleOn(C) ? vizTurnNext(bag, mine || KEYS, here) : after(C, here, 1)); }   // (Shuffle on: a random order)
    } else if (ask < 0 && want !== S.scene && S.dipTo !== want) { ask = want; askLook = null; }
    if (ask >= 0) {
      if (wish && S.dipTo < 0 && (S.wishAt < 0 || now - S.wishAt < WISH)) { if (S.wishAt < 0) S.wishAt = now; S.askTo = ask; S.askLook = askLook; }
      else { S.askTo = -1; S.dipTo = ask; S.dipLook = askLook; S.dipAt = now; }
    }
    if (S.wishAt >= 0 && S.askTo < 0 && S.dipTo < 0 && now - S.wishAt > WISH + 2000) S.wishAt = -1;   // (nothing came of it: he's back)
    const dipAge = now - S.dipAt, DIP = 1200;
    if (S.dipTo >= 0 && dipAge >= DIP / 2) { S.scene = S.dipTo; S.vlook = S.dipLook; S.dipTo = -1; S.wishAt = -1; S.shenRed = R() < 0.5; S.inAt = now; S.gridAt = now; }
    const lookAge = now - S.lookAt;
    const dark = Math.max(dipAge < DIP ? Math.sin(Math.PI * Math.min(1, dipAge / DIP)) : 0, lookAge < DIP ? Math.sin(Math.PI * Math.min(1, lookAge / DIP)) : 0);
    const key = KEYS[S.scene], L = look[key];
    if (key === "drive") { const sh = heldPart(); if (sh === "green" || sh === "red") S.shenRed = sh === "red"; }   // (Shenron's colour held from the menu)
    // the pixel layers afresh: the sky (and its stars at night), then the scene's
    S.zelda = zeldaWanted();
    S.cnc = cncWanted();
    const hp = heldPart();
    if (S.cnc && key === "city" && (hp === "soviet" || hp === "allied" || hp === "yuri")) { S.yuri = hp === "yuri"; S.allied = hp === "allied"; S.sideFor = S.inAt || 0; }   // (held from the menu)
    else if (S.cnc && key === "city" && S.sideFor !== (S.inAt || 0)) { S.sideFor = S.inAt || 0; const r = R(); S.yuri = r < 1 / 3; S.allied = !S.yuri && r < 2 / 3; }   // (Soviets, Allies or Yuri: a fresh pick each visit, the user's)
    bg.clearRect(0, 0, PW, PH); bg.drawImage(skyFor(key, S.zelda && key === "city", S.cnc && key === "city" && (S.yuri ? "yuri" : S.allied ? "allied" : true)), 0, 0);
    if (L.night && C.stars) stars(f.t, calm, 1);
    // a shooting star now and then (stars on, never with Reduce Motion), on the sky's layer with the stars so everything
    // in the scene is in front of it (the user's, 2026-11-28: it had crossed the land and the sprites)
    if (L.night && C.stars && !calm) {
      if (!S.shoot && f.t > S.shootAt) { S.shoot = { t0: f.t, x: 0.15 + R() * 0.7, y: 0.05 + R() * 0.25, dir: R() < 0.5 ? -1 : 1, life: 0.7 + R() * 0.4 }; S.shootAt = f.t + 6 + R() * 12; }
      if (S.shoot) {
        const s = S.shoot, u = (f.t - s.t0) / s.life;
        if (u >= 1 || u < 0) S.shoot = null;
        else {
          const x = (s.x + s.dir * u * 0.22) * PW, y = (s.y + u * 0.1) * PH, tl = 0.08 * PW, a = Math.sin(Math.PI * u);
          const gr = bg.createLinearGradient(x, y, x - s.dir * tl, y - tl * 0.45);
          gr.addColorStop(0, css([255, 255, 255], a)); gr.addColorStop(1, css([255, 160, 230], 0));
          bg.strokeStyle = gr; bg.lineWidth = 1; bg.beginPath(); bg.moveTo(x, y); bg.lineTo(x - s.dir * tl, y - tl * 0.45); bg.stroke();
        }
      }
    } else S.shoot = null;
    mg.clearRect(0, 0, PW, PH); ng.clearRect(0, 0, PW, PH);
    S.front = []; S.top = Math.round(PH * L.hz); S.top0 = S.top; S.line = S.top; S.nDemons = 0;
    S.demonImg = demonsWanted() ? demonPic() : null; S.morphin = false;
    S.marioImg = !S.demonImg && marioWanted() ? marioPic() : null; S.nMario = 0;
    S.nTri = 0; S.nLink = 0; S.nCastle = 0; S.nBoat = 0; S.zFrame = -1;
    S.cncSeen = []; S.obTip = null; if (S.cnc) S.cncAt = Date.now();
    if (S.cnc) for (let i = 0; i < CNC_PICS.length; i++) loadPic(CNC_PICS[i]);
    if (S.zelda) for (const z of ["zelda-horse.png", "zelda-castle.png", "zelda-boat.png", "zelda-clock-town.png"]) loadPic(z);
    S.rangImg = rangWanted() ? rangPic() : null; S.nRang = 0; S.fightPose = ""; S.megaPose = "";
    S.ozImg = ozWanted() ? ozPic() : null; if (S.ozImg !== null || ozWanted()) { podPic(); nimbusPic(); kamePic(); for (const q of Object.values(SHENS)) { loadPic(q.src); loadPic(q.balls); } loadPic("fusion-dance.png"); loadPic("gotenks.png"); } if (S.xmas) loadPic("xmas-sleigh.png"); S.nOoz = 0; S.ozPose = ""; S.nPod = 0; S.nNim = 0; S.nKame = 0; S.nRing = 0; if (haloWanted()) loadPic("halo-ring.png"); S.nShen = 0; S.nBalls = 0; S.nFuse = 0; S.fusePose = ""; S.now = now;
    S.holy = [];
    S.gradeL = (key === "grid" || key === "drive") && GRADES[GRADE] ? L : null;   // (the sprites graded into the light: the grid scenes only)
    S.gradeHz = Math.round(PH * L.hz); S.gradeKey = S.gradeL ? key + L.sky[3] + GRADE : ""; S.nGraded = 0;
    SCENES[S.scene](g, f, key, v);
    if (holyWanted() && !calm) {                     // (Christian's: the stars' cross; the beam before Sunset Drive's change)
      if (L.night && C.stars) holyStars(g, f, Math.round(PH * L.hz), W / PW, H / PH);
      if (key === "drive" && S.wishAt >= 0) holyBeam(g, W, H, (now - S.wishAt) / WISH);
    }
    S.hz = Math.round(PH * L.hz) / PH; S.top /= PH; S.lineF = S.line / PH;
    S.look = look === LOOK_DOOM ? "doom" : "usual";   // (the horizon on its pixel row, as the scenes draw it)
    // scanlines: a faint dark line under each row of pixels
    if (C.scanlines) {
      // (drawn once a size onto a narrow strip, then that stretched across, 2026-12-19: one picture a frame rather
      // than a couple of hundred see-through bars, which was half of what the scene cost on a weak device)
      if (!S.lines || S.linesKey !== H + "|" + PH) {
        const rh = H / PH, c = S.lines || (S.lines = document.createElement("canvas")), x = c.getContext("2d");
        c.width = 4; c.height = Math.max(1, Math.round(H)); S.linesKey = H + "|" + PH;
        x.fillStyle = "rgba(0,0,0,0.22)";
        for (let y = 0; y < PH; y++) x.fillRect(0, (y + 1) * rh - Math.max(1, rh * 0.3), 4, Math.max(1, rh * 0.3));
      }
      g.imageSmoothingEnabled = false; g.drawImage(S.lines, 0, 0, W, H); g.imageSmoothingEnabled = true;
    }
    // (the wish's flash: the whole screen, a moment, as Shenron goes)
    const flAt = (a) => a >= 0 && a < 350 ? Math.sin(Math.PI * a / 350) * 0.9 : 0;
    const fl = calm ? 0 : Math.max(S.wishAt >= 0 ? flAt(now - S.wishAt - (holyWanted() ? WISH - 450 : 0)) : 0,   // (Christian's: as the beam ends)
      wishy(calm) && ozWanted() && S.dipTo < 0 ? flAt(now - S.inAt - IN_AT) : 0,
      !calm && ozWanted() && KEYS[S.scene] === "grid" ? flAt(now - S.gridAt - FUSE_FLASH * 1000) : 0);   // (and Gotenks')
    S.flash = fl;
    if (fl > 0.001) { g.fillStyle = "rgba(255,250,225," + fl.toFixed(3) + ")"; g.fillRect(0, 0, W, H); }
    if (dark > 0.001) { g.fillStyle = "rgba(0,0,0," + dark.toFixed(3) + ")"; g.fillRect(0, 0, W, H); }
    // (what this frame drew, for the tests: worked out when asked for, not on every frame)
    const xmasNow = { on: !!S.xmas, hats: S.nHats, seen: S.xmasSeen.join(" ") };
    S.last = () => ({ scene: key, look: S.look, xmas: xmasNow, demons: S.nDemons, mario: S.nMario, mcHit: !!S.mcHit, rangers: S.nRang, mega: S.megaPose || "", oozaru: S.nOoz, ozPose: S.ozPose || "", pods: S.nPod, nimbus: S.nNim, kame: S.nKame, shenron: S.nShen, shenKind: S.shenRed ? "red" : "green", balls: S.nBalls, fuse: S.nFuse, fusePose: S.fusePose, flash: +S.flash.toFixed(3), wish: S.wishAt >= 0, seaPalms: S.nSeaPalm || 0, ring: S.nRing, sunX: S.sunX || 0, zelda: [S.nTri, S.nLink, S.nCastle, S.nBoat].join(), zFrame: S.zFrame, cnc: S.cncSeen.join(" "), clockTown: !!(S.zelda && key === "city" && S.townRows), sun: S.sunShown !== false, holy: S.holy.join(" "), fight: S.fightPose || "", morphin: !!S.morphin, mcFront: S.mcFront || 0, off: S.off, lift: S.lift, shoot: !!S.shoot, scanlines: !!C.scanlines, pw: PW, ph: PH, dark: dark, lit: S.lit[0], pat: S.lit[1], car: S.car, rows: S.city.filter((l) => l.img).length, sprites: S.nSpr, coff: S.coff, cv: S.cv,
      cFront: S.cFront || 0, clouds: S.clouds.map((c) => +c.x.toFixed(4)).join(), stars: S.stars.length ? +(S.stars[0].x + S.stars[1].y).toFixed(6) : 0 });
  }
  // the next-shape button: on to the next scene (or back), until the Scene setting changes
  function step(by) {
    S.visit = null;                                  // (one tapped in the menu: the arrows on from it)
    const C = VizCfg.c.vapor, from = S.askTo >= 0 ? ENT(S.askTo, S.askLook) : S.dipTo >= 0 ? ENT(S.dipTo, S.dipLook) : ENT(S.scene, S.vlook);
    const [to, lk] = PARSE(after(C, from, by));
    if (C.scene !== "turns") { S.override = to; S.overrideFor = C.scene; }
    S.turnT = 0;
    S.askTo = to; S.askLook = lk;                    // (the dip begins on the next frame, after the wish if there is one)
  }
  return { _floor: (n) => { FLOOR = n; }, _grade: (n) => { GRADE = n; for (const k in GCELLS) delete GCELLS[k]; for (const k in ZGRADED) delete ZGRADED[k]; }, _holyWalk: holyWalk, _holyDove: holyDove, _megaAt: megaAt, _ozAt: ozAt, _fuseAt: fuseAt, _shenRed: (v) => { S.shenRed = !!v; }, _podsAt: podsAt, _nimbusAt: nimbusAt, _fightAt: fightAt, draw: draw, _ship: (d) => { S.dread = !!d; S.shipFor = S.inAt || 0; }, _side: (a) => { S.allied = a === 1 || a === true; S.yuri = a === 2; S.sideFor = S.inAt || 0; }, cncShown: () => Date.now() - (S.cncAt || 0) < 600, triShown: () => Date.now() - (S.triSeen || 0) < 600, next: () => step(1), prev: () => step(-1), stepped: () => (S.override >= 0 && S.overrideFor === VizCfg.c.vapor.scene ? KEYS[S.override] : null), showing: () => { const i = S.askTo >= 0 ? S.askTo : S.dipTo >= 0 ? S.dipTo : S.scene, v = S.askTo >= 0 ? S.askLook : S.dipTo >= 0 ? S.dipLook : S.vlook, lk = v != null ? v : VizCfg.c.vapor[LOOK_KEY[KEYS[i]]] || ""; return ENT(i, lk); }, unstep: () => { S.override = -1; }, stats: () => S.last && S.last(), scenery: scenery, _piranhaUp: piranhaUp };
})();
