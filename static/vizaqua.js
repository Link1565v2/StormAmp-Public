"use strict";
// Aquarium (2026-12-26, the user's ask: an aquarium visualiser after the old PC reef-tank screensaver, then "make it
// closer. Not pixel art, 3d"): a reef tank seen straight on through the glass, as those screensavers had it: a still,
// photo-real tank (static/aqua-reef.webp: rock heaped left and right with corals, clams and an anemone, open water in the
// middle, pale gravel along the front) and 3D-rendered fish swimming across it (static/aqua-fish.webp: ten kinds, side
// on, facing right). Both pictures are StormAmp's own, made for it with an image generator (2026-12-26; the first
// pictures are kept in C:\StormAmp Media\Aquarium): nobody's screenshots, models or textures.
// The fish are solid 3D bodies (the user, with the old screensaver's video: "Real 3D Fish"), each made from its
// picture on the sheet (body: thick in the middle, thin at the fins, the picture on both sides). They swim where they like in the
// tank, near the glass and far back, turning gently, so they're seen from the side, three-quarter on and head on, swaying a
// little from side to side; the far ones are hazier and pass behind the reef (static/aqua-reef-mask.png). Three to start
// with, as that screensaver had, and a clownfish pair at the anemone. Without WebGL: the same
// bodies in the same poses, worked out here instead (softDraw).
// A dense column of bubbles rises from the rock (plume). The next-shape buttons: a new set of fish.
// Sunken City (Settings: Scene; the user's: "I want variants", with a picture of a drowned city for the feel of it): an art deco
// city on the sea floor through a window, the life far off: schools of little fish turning as one, an octopus, and a whale,
// a shark and others crossing in the murk (the same 3D bodies), between the far city and the near buildings. Its buildings,
// signs and animals are its own, nobody's game or film.
// A theme's effects are left off it unless its Themes switch is on (vizset.js vizThemed).
// The music, gently (as the other scenes): the fish swim a little quicker when it's louder (the loudness smoothed over a
// second or two, so the pace never stutters); on a beat one or two of them dart ahead for a moment; the bubbles come
// faster with the music and a few more on a beat. Light Rays (off to start with: the screensavers had none): soft light
// coming down and its ripples on the gravel, following the levels and swelling a little on the beats (vizAquaGlow: eased
// in and out, at most VIZ_AQUA_GLOW brighter, never more than one in VIZ_AQUA_BEAT_GAP ms, none with Reduce Motion).
// Never a flash.
// Easy going on phones and TVs: a frame is the tank's picture, the bubbles (little pictures), and the fish by WebGL, or without
// it by softDraw, which keeps to a few ms a frame (SOFT_MS). Lite (vizqual.js's lower levels): plainer bodies, a smaller
// picture of them, fewer bubbles, two beams, no ripples. Runs wherever Bars does, the TVs included; written for their
// Chrome 63 (no ?. or ??, no catch without its (e)). vizscene.js hands it its
// frames. Settings: VizCfg.c.aqua (vizset.js).

const VIZ_AQUA_GLOW = 0.15;                          // (the most a beat brightens the light coming down)
const VIZ_AQUA_BEAT_GAP = 600;                       // (ms between two swells, at least)
// How much the light swells `age` ms after a beat (0..1): up over 200 ms, easing away over a second or so.
function vizAquaGlow(age) {
  if (!(age >= 0) || age > 3000) return 0;
  if (age < 200) { const u = age / 200; return u * u * (3 - 2 * u); }
  return Math.exp(-(age - 200) / 500);
}
// The tank's picture (1920 by 1080): where the gravel starts, the anemone, the bubbles' stone, and which part to keep on
// an upright screen (0 left .. 1 right: the tall heap on the left)
const VIZ_AQUA_TANK = { src: "aqua-reef.webp", w: 1920, h: 1080, gravel: 960, anem: [1330, 745], bub: [800, 880], upright: 0.22 };
// The fish on the sheet (aqua-fish.webp, 2000 by 1500): box [x, y, w, h], the tail's base [x, y], length (of the tank's
// height, near the glass), speed (tank heights a second), where they keep (0 top .. 1 the gravel)
const VIZ_AQUA_FISH = [
  { id: "trigger", box: [50, 125, 400, 249], base: [124, 258], L: 0.192, v: 0.06, lo: 0.15, hi: 0.8 },
  { id: "powder", box: [557, 126, 386, 248], base: [628, 252], L: 0.18, v: 0.075, lo: 0.1, hi: 0.75 },
  { id: "idol", box: [1045, 81, 409, 338], base: [1206, 262], L: 0.204, v: 0.055, lo: 0.1, hi: 0.7 },
  { id: "hawk", box: [1554, 142, 393, 216], base: [1640, 266], L: 0.132, v: 0.05, lo: 0.4, hi: 0.85 },
  { id: "ytang", box: [61, 614, 378, 278], base: [140, 758], L: 0.168, v: 0.065, lo: 0.15, hi: 0.8 },
  { id: "regal", box: [558, 639, 386, 234], base: [630, 753], L: 0.18, v: 0.075, lo: 0.1, hi: 0.75 },
  { id: "clown", box: [1056, 627, 387, 247], base: [1137, 760], L: 0.108, v: 0.05, lo: 0.3, hi: 0.8 },
  { id: "emperor", box: [1553, 612, 395, 276], base: [1622, 745], L: 0.216, v: 0.045, lo: 0.15, hi: 0.7 },
  // (2026-12-26, the user's: "add the lionfish and butterflyfish too"; the lionfish drifts, its fins spread. beat: how fast it
  // swims its body, to the others')
  { id: "lion", box: [228, 1015, 544, 470], base: [340, 1285], L: 0.25, v: 0.034, lo: 0.1, hi: 0.75, beat: 0.6 },
  { id: "butterfly", box: [1193, 1015, 615, 470], base: [1318, 1270], L: 0.185, v: 0.062, lo: 0.15, hi: 0.8 }
];
const VIZ_AQUA_SHEET = "aqua-fish.webp";
// The scenes (2026-12-26, the user's: "I want variants"): the reef, and a sunken city: an art deco one on the sea floor, seen
// through a window, with far-off sea life going by. Its pictures are StormAmp's own too, made for it as the reef's were:
// the far city, the near buildings on their own (aqua-city-near.webp: life passes between the two), and the big animals.
// Then two more reefs, for two pictures the user sent ("Add these backgrounds too"): a deep blue one with a rock arch, and a
// bright turquoise one; drawn anew for StormAmp in the same spirit (the pictures sent were other makers' products).
const VIZ_AQUA_SCENES = [["reef", "Coral Reef"], ["blue", "Deep Blue Reef"], ["turq", "Turquoise Reef"], ["city", "Sunken City"]];
const VIZ_AQUA_CITY = { src: "aqua-city-far.webp", near: "aqua-city-near.webp", w: 1920, h: 1080, gravel: 1000, anem: [-900, 0], bub: [480, 1080], upright: 0.5 };
const VIZ_AQUA_LIFE = "aqua-life.webp";
// The other reefs, as VIZ_AQUA_TANK: near: where the reef is in the picture; haze: the water's colour over the far fish;
// first: the fish each has to begin with
const VIZ_AQUA_BLUE = { src: "aqua-blue.webp", near: "aqua-blue-mask.png", w: 1920, h: 1080, gravel: 1000, anem: [1480, 905], bub: [1110, 690], upright: 0.12, haze: [28, 98, 176], first: ["ytang", "regal", "emperor"] };
const VIZ_AQUA_TURQ = { src: "aqua-turq.webp", near: "aqua-turq-mask.png", w: 1920, h: 1080, gravel: 1000, anem: [1145, 905], bub: [985, 690], upright: 0.42, haze: [52, 170, 196], first: ["lion", "butterfly", "emperor"] };
// (as VIZ_AQUA_FISH, on aqua-life.webp; wide: how thick its body is, to the fish's)
const VIZ_AQUA_BIG = [
  { id: "whale", box: [25, 175, 541, 233], base: [101, 238], L: 0.95, v: 0.075, wide: 1, beat: 0.28 },
  { id: "shark", box: [620, 148, 538, 237], base: [697, 272], L: 0.5, v: 0.13, wide: 0.8, beat: 0.6 },
  { id: "grouper", box: [1215, 155, 535, 220], base: [1313, 262], L: 0.34, v: 0.07, wide: 0.9, beat: 0.5 },
  { id: "barracuda", box: [26, 672, 537, 138], base: [108, 740], L: 0.4, v: 0.14, wide: 0.5, beat: 0.8 },
  { id: "turtle", box: [629, 623, 514, 261], base: [560, 760], L: 0.26, v: 0.06, wide: 1.7, beat: 0.35 }
];
const VIZ_AQUA_TURN = 180;                           // (seconds a scene shows while they take turns)
// where the reef is in the tank's picture (see-through where it's open water): the far fish go behind it
const VIZ_AQUA_REEF = "aqua-reef-mask.png";
// how many fish (the clownfish pair at the anemone as well)
const VIZ_AQUA_COUNTS = [["few", "Few"], ["some", "Some"], ["lots", "Lots"]];

const VizAqua = (() => {
  const PI = Math.PI, TAU = PI * 2;
  const still = () => { try { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; } };
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const band = (lv, a, b) => { if (!lv) return 0; let s = 0, c = 0; for (let i = a; i < b && i < lv.length; i++) { s += lv[i] || 0; c++; } return c ? s / c : 0; };
  const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
  const COUNT = { few: 3, some: 5, lots: 9 };
  const S = { z: 1, lite: false, seed: 0, A: 1, H: 0, W: 0, sprH: 0, t: 0, es: 0, lvl: 0, beatAt: -99, swell: 0, left: 0, glow: 0, dip: 1, dipDir: -1, shown: 0, sets: 0, fishSet: null, stats: {} };
  const PS = { reef: {}, blue: {}, turq: {}, city: {} };   // (each scene's pictures, asked for when it first shows)
  const TANKS = { reef: VIZ_AQUA_TANK, blue: VIZ_AQUA_BLUE, turq: VIZ_AQUA_TURQ, city: VIZ_AQUA_CITY };
  let P = PS.reef, T0 = VIZ_AQUA_TANK, at0 = "reef", city = false;    // (the scene showing)
  let V = null;          // where the tank's picture goes on this screen: { s, dx, dy, gravel, anem:[x,y], bub:[x,y], home } (tank heights)
  let F = [];            // the fish
  let BUB = [];          // the bubbles
  let BS = [];           // bubble pictures
  let FX = null;         // the beam and the ripples' strip (Light Rays)

  function ask() {
    if (P.asked || typeof Image === "undefined") return;
    P.asked = true;
    const get = (src, done) => { const m = new Image(), at = P; m.onload = () => { done(at); }; m.src = src; return m; };
    P.tank = get(T0.src, (at) => { at.tankOk = true; });
    P.reef = get(T0.near || VIZ_AQUA_REEF, (at) => { at.reefOk = true; });
    P.sheet = get(city ? VIZ_AQUA_LIFE : VIZ_AQUA_SHEET, (at) => { at.sheetOk = true; if (at === P) S.sprH = 0; });
  }
  // where the tank goes: as big as it needs to be to fill the width (and on an upright screen at least 62% of the height),
  // its foot on the screen's foot; above it, its top rows drawn on up (water). The parts it matters to know, in tank heights.
  function view(W, H) {
    const T = T0, up = H > W;
    const s = Math.max(W / T.w, (up && !city ? 0.62 : 1) * H / T.h);
    const dx = (W - T.w * s) * (up ? T.upright : 0.5), dy = H - T.h * s;
    V = { s: s, dx: dx, dy: dy, gravel: (dy + T.gravel * s) / H, anem: [(dx + T.anem[0] * s) / H, (dy + T.anem[1] * s) / H], bub: [(dx + T.bub[0] * s) / H, (dy + T.bub[1] * s) / H] };
    const A = W / H;
    if (V.bub[0] < 0.08 * A || V.bub[0] > 0.92 * A) V.bub[0] = A * 0.45;   // (its stone off the screen: a stream in the open water)
    V.home = V.anem[0] > 0.05 * A && V.anem[0] < 0.95 * A;                // (the anemone on the screen: the pair stays there)
  }
  // the tank picture's top colour (the water at the surface), once
  function topColour() {
    if (P.top) return P.top;
    P.top = [64, 170, 232];
    try { const c = canvas(1, 1), x = c.getContext("2d"); x.drawImage(P.tank, 0, 0, T0.w, 60, 0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data; if (d[3]) P.top = [d[0], d[1], d[2]]; } catch (e) { /* */ }
    return P.top;
  }
  // ---- the bubbles' pictures, for this size
  function sprites(H) {
    BS = [];
    for (let i = 0; i < 4; i++) {
      const r = Math.max(1.5, H * (0.0022 + i * 0.0016)), cv = canvas(r * 2 + 2, r * 2 + 2), c = cv.getContext("2d"), m = r + 1;
      const g = c.createRadialGradient(m - r * 0.3, m - r * 0.35, r * 0.05, m, m, r);
      g.addColorStop(0, "rgba(255,255,255,0.85)"); g.addColorStop(0.25, "rgba(220,250,255,0.25)"); g.addColorStop(0.8, "rgba(200,240,255,0.12)"); g.addColorStop(1, "rgba(235,255,255,0.7)");
      c.fillStyle = g; c.beginPath(); c.arc(m, m, r, 0, TAU); c.fill();
      BS.push({ cv: cv, r: r });
    }
    S.sprH = H;
  }
  // the light coming down: a soft beam; the ripples' light on the gravel: a strip going round at its ends
  function effects() {
    const b = canvas(32, 128), bc = b.getContext("2d"), bi = bc.createImageData(32, 128);
    for (let y = 0; y < 128; y++) for (let x = 0; x < 32; x++) {
      const d = (x - 15.5) / 12, a = Math.exp(-d * d * 2) * Math.pow(1 - y / 128, 1.4), o = (y * 32 + x) * 4;
      bi.data[o] = 230; bi.data[o + 1] = 255; bi.data[o + 2] = 240; bi.data[o + 3] = Math.round(a * 255);
    }
    bc.putImageData(bi, 0, 0);
    const w = 256, h = 64, cv = canvas(w, h), c = cv.getContext("2d"), im = c.createImageData(w, h), r = rng(5), k = [];
    for (let i = 0; i < 5; i++) k.push([(1 + Math.floor(r() * 4)) * TAU / w, (r() - 0.5) * 0.4, r() * TAU, (1 + Math.floor(r() * 3)) * TAU / w]);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = 0; i < k.length; i++) s += Math.sin(x * k[i][0] + y * k[i][1] + k[i][2] + Math.sin(x * k[i][3] + y * 0.11 + i) * 1.6);
      const a = Math.pow(Math.max(0, 1 - Math.abs(s) / 1.1), 3), o = (y * w + x) * 4;
      im.data[o] = 220; im.data[o + 1] = 255; im.data[o + 2] = 235; im.data[o + 3] = Math.round(a * 200);
    }
    c.putImageData(im, 0, 0);
    const rays = [], rr = rng(11);
    for (let i = 0; i < 5; i++) rays.push({ x: 0.1 + 0.8 * ([1, 3, 0, 4, 2][i] + rr() * 0.7) / 5, w: 0.08 + rr() * 0.1, ph: rr() * TAU, sp: 0.04 + rr() * 0.05, a: 0.6 + rr() * 0.4 });
    FX = { beam: b, caus: cv, rays: rays };
  }
  // ---- the fish: where each is and where it's going (positions in tank heights: x 0..A, y 0..1)
  const kindOf = (id) => { for (let i = 0; i < VIZ_AQUA_FISH.length; i++) if (VIZ_AQUA_FISH[i].id === id) return VIZ_AQUA_FISH[i]; return VIZ_AQUA_FISH[0]; };
  // ==== the fish in 3D (2026-12-26, the user: "Real 3D Fish", as the old screensaver's were) ====
  // Each kind's picture made into a solid body (body): its outline from the picture, and at every point as thick as the
  // point is far in from the outline (so the body is full in the middle and the fins stay thin), the picture on both
  // sides. Each swims where it likes in the tank, near the glass or far back, turning gently towards where it's going, so
  // it's seen from the side, three-quarter on and head on, its body swaying side to side a little (most at the tail).
  // Drawn by WebGL (glDraw) on a canvas of its own, then onto the picture; with no WebGL by softDraw, the same bodies in the
  // same poses worked out here (the user's: "make the 2d version for non webgl as close to the 3d as possible").
  const G3 = { tried: false, gl: null, cv: null, pr: null, loc: null, tex: null, mesh: {}, w: 0, h: 0 };
  const D0 = 2.2, NEAR = 1.35, FAR = 3.6;                // (how far the glass's picture plane is, and the nearest and furthest fish, in tank heights)
  // the water between us and a fish: its colour, where it starts to show and where it's at its most, how much that is, and how
  // much light there is on them (the city: deep and dim, so they're shapes in the murk)
  const HAZE = () => (city ? { c: [30, 108, 100], a: 1.2, b: 7.8, most: 0.8, lit: 0.22 } : { c: T0.haze || [64, 158, 184], a: D0 * 0.85, b: FAR + 0.4, most: 0.55, lit: 1 });
  const VS = "attribute vec3 aP;attribute vec3 aN;attribute vec2 aT;uniform mat4 uM;uniform vec4 uW;uniform vec2 uK;uniform vec4 uC;varying vec2 vT;varying vec3 vN;varying float vD;" +
    // uW: phase, waves along the body, sway, the tail's extra; uK: where the tail starts, bend (turning); uC: aspect, 1/tan, size, -
    "void main(){float u=0.5-aP.x;float a=uW.z*(0.12+u*u)+uW.w*smoothstep(uK.x-0.08,uK.x+0.08,u);float th=uW.x-u*uW.y;" +
    "float off=a*sin(th)+uK.y*(u-0.35)*(u-0.35);float sl=a*cos(th)*uW.y-2.0*uK.y*(u-0.35);" +
    "vec3 p=vec3(aP.x,aP.y,aP.z+off);vec3 n=normalize(vec3(aN.x-sl*aN.z,aN.y,aN.z));" +
    "vec4 w=uM*vec4(p,1.0);vN=mat3(uM[0].xyz,uM[1].xyz,uM[2].xyz)*n;vT=aT;vD=-w.z;" +
    "gl_Position=vec4(w.x*uC.y/uC.x,w.y*uC.y,((vD-0.4)/4.0-1.0)*vD,vD);}";
  const FS = "precision mediump float;uniform sampler2D uS;uniform vec3 uH;uniform vec4 uF;varying vec2 vT;varying vec3 vN;varying float vD;" +
    "void main(){vec4 c=texture2D(uS,vT);float al=smoothstep(0.35,0.8,c.a);if(al<0.02)discard;vec3 col=c.rgb/max(c.a,0.01);vec3 n=normalize(vN);" +
    "float l=0.72+0.34*max(0.0,dot(n,normalize(vec3(0.15,0.8,0.55))))+0.10*max(0.0,n.z);col*=l;" +
    "float h=clamp((vD-uF.x)/(uF.y-uF.x),0.0,1.0);col=mix(col*uF.w,uH,h*uF.z);gl_FragColor=vec4(min(col,1.0)*al,al);}";
  function glStart() {
    G3.tried = true;
    try {
      const cv = canvas(16, 16), o = { alpha: true, antialias: true, depth: true, premultipliedAlpha: true, preserveDrawingBuffer: false };
      const gl = cv.getContext("webgl", o) || cv.getContext("experimental-webgl", o);
      if (!gl) return;
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader"); return s; };
      const pr = gl.createProgram();
      gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error("link");
      const loc = {};
      ["uM", "uW", "uK", "uC", "uS", "uH", "uF"].forEach((n) => { loc[n] = gl.getUniformLocation(pr, n); });
      ["aP", "aN", "aT"].forEach((n) => { loc[n] = gl.getAttribLocation(pr, n); });
      // (a lost context, a phone put to sleep say: softDraw from then on, the same fish going on where they were)
      cv.addEventListener("webglcontextlost", (e) => { e.preventDefault(); G3.gl = null; G3.mesh = {}; G3.tex = null; }, false);
      G3.gl = gl; G3.cv = cv; G3.pr = pr; G3.loc = loc;
    } catch (e) { G3.gl = null; if (typeof console !== "undefined") console.warn("Aquarium: no 3D fish (" + (e && e.message) + ")"); }
  }
  // the fish sheet as a texture with smaller copies (mipmaps, so the far fish stay smooth): a power of two each way
  function glTexture() {
    const gl = G3.gl, c = canvas(2048, P.sheet.height > 1000 && !S.lite ? 2048 : 1024), x = c.getContext("2d");
    x.drawImage(P.sheet, 0, 0, c.width, c.height);
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    G3.tex = t;
  }
  // a kind's body: a grid over its picture, each point pushed out both ways by how far in it is from the outline
  function body(sp, nx) {
    const b = sp.box, ny = Math.max(12, Math.round(nx * b[3] / b[2])), asp = b[3] / b[2];
    const c = canvas(nx, ny), x = c.getContext("2d");
    x.drawImage(P.sheet, b[0], b[1], b[2], b[3], 0, 0, nx, ny);
    const im = x.getImageData(0, 0, nx, ny).data, a = new Float32Array(nx * ny), d = new Float32Array(nx * ny);
    for (let i = 0; i < nx * ny; i++) { a[i] = im[i * 4 + 3] / 255; d[i] = a[i] > 0.5 ? 1e3 : 0; }
    // (distance in from the outline: two passes over the grid)
    const get = (i, j) => (i < 0 || j < 0 || i >= nx || j >= ny ? 0 : d[j * nx + i]);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (d[j * nx + i]) d[j * nx + i] = Math.min(d[j * nx + i], get(i - 1, j) + 1, get(i, j - 1) + 1, get(i - 1, j - 1) + 1.414, get(i + 1, j - 1) + 1.414);
    for (let j = ny - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) if (d[j * nx + i]) d[j * nx + i] = Math.min(d[j * nx + i], get(i + 1, j) + 1, get(i, j + 1) + 1, get(i + 1, j + 1) + 1.414, get(i - 1, j + 1) + 1.414);
    let dm = 1; for (let i = 0; i < d.length; i++) dm = Math.max(dm, d[i]);
    // (smoothed, so the body is round, not faceted)
    const h = new Float32Array(nx * ny);
    for (let i = 0; i < d.length; i++) h[i] = 0.105 * (sp.wide || 1) * Math.pow(clamp(d[i] / dm, 0, 1), 0.65);
    for (let p = 0; p < 3; p++) {
      const s = h.slice();
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        let t = 0, n = 0;
        for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const q = i + u, r = j + v; if (q >= 0 && r >= 0 && q < nx && r < ny) { t += s[r * nx + q]; n++; } }
        h[j * nx + i] = d[j * nx + i] ? t / n : 0;
      }
    }
    const P3 = [], N3 = [], T2 = [], I = [];
    const H = (i, j) => (i < 0 || j < 0 || i >= nx || j >= ny ? 0 : h[j * nx + i]);
    for (let side = 0; side < 2; side++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const s = side ? -1 : 1, z = H(i, j);
      P3.push((i + 0.5) / nx - 0.5, (0.5 - (j + 0.5) / ny) * asp, z * s);
      const dx = (H(i + 1, j) - H(i - 1, j)) * nx / 2, dy = -(H(i, j + 1) - H(i, j - 1)) * nx / 2, l = Math.sqrt(dx * dx + dy * dy + 1);
      N3.push(-dx / l, -dy / l, s / l);
      T2.push((b[0] + (i + 0.5) / nx * b[2]) / P.sheet.width, (b[1] + (j + 0.5) / ny * b[3]) / P.sheet.height);
    }
    // (any of the fish there or just beside it: a thin streamer slips between a coarse grid's points)
    const at = (i, j) => (i < 0 || j < 0 || i >= nx || j >= ny ? 0 : a[j * nx + i]), on = (i, j) => at(i, j) + at(i - 1, j) + at(i + 1, j) + at(i, j - 1) + at(i, j + 1) > 0.02;
    for (let side = 0; side < 2; side++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      if (!(on(i, j) || on(i + 1, j) || on(i, j + 1) || on(i + 1, j + 1))) continue;
      const k = side * nx * ny + j * nx + i;
      I.push(k, k + nx, k + 1, k + 1, k + nx, k + nx + 1);
    }
    return { p: new Float32Array(P3), n: new Float32Array(N3), t: new Float32Array(T2), i: new Uint16Array(I), half: I.length / 2, uT: (b[0] + b[2] - sp.base[0]) / b[2] };
  }
  function glMesh(sp) {
    const gl = G3.gl, m = body(sp, S.lite ? 64 : 112);
    const buf = (t, v) => { const o = gl.createBuffer(); gl.bindBuffer(t, o); gl.bufferData(t, v, gl.STATIC_DRAW); return o; };
    return { p: buf(gl.ARRAY_BUFFER, m.p), n: buf(gl.ARRAY_BUFFER, m.n), t: buf(gl.ARRAY_BUFFER, m.t), i: buf(gl.ELEMENT_ARRAY_BUFFER, m.i), c: m.i.length, uT: m.uT };
  }
  // the reef on its own, cut from the tank's picture by its mask, once; and a small map of where it is
  function reefCut(lite) {
    G3.cut = null; G3.map = null; G3.reefTried = true;
    if (city) return;                                    // (its near buildings are a picture of their own: cityNear)
    try {
      const w = lite ? 960 : 1920, h = w * 9 / 16, c = canvas(w, h), x = c.getContext("2d");
      x.drawImage(P.tank, 0, 0, w, h); x.globalCompositeOperation = "destination-in"; x.drawImage(P.reef, 0, 0, w, h);
      const s = canvas(96, 54), y = s.getContext("2d");
      y.drawImage(P.reef, 0, 0, 96, 54);
      G3.map = y.getImageData(0, 0, 96, 54).data; G3.cut = c;
    } catch (e) { G3.cut = null; }
  }
  // any reef where this fish is on the screen? (it only changes from in front of the reef to behind it in open water, so
  // it never pops through)
  function overReef(f) {
    const d = -f.pos[2], x = f.pos[0] * D0 / d + S.A / 2, y = 0.5 - f.pos[1] * D0 / d, r = len3(f) * D0 / d * 0.6;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (reefAt(x + i * r, y + j * r)) return true;
    return false;
  }
  // (further than this: behind the reef. Only the ones right at the glass pass in front of it: the user's, "make it so the
  // fish can go behind the coral", when under half did)
  const BACK = D0 * 0.78;
  const HIDE = 3.5;                                      // (seconds out of sight behind it before a fish makes for open water)
  const reefAt = (x, y) => {                             // (reef at this place on the screen, in tank heights?)
    if (!G3.map) return false;
    const px = Math.floor((x * S.H - V.dx) / V.s / T0.w * 96), py = Math.floor((y * S.H - V.dy) / V.s / T0.h * 54);
    return px >= 0 && py >= 0 && px < 96 && py < 54 && G3.map[(py * 96 + px) * 4 + 3] > 90;
  };
  // ---- where they swim: a place on the screen (x 0..A, y 0..1, tank heights) at a distance, as a point in the tank
  const spot = (px, py, d) => [(px - S.A / 2) * d / D0, (0.5 - py) * d / D0, -d];
  const len3 = (f) => f.sp.L * 0.92 * S.z * f.big;
  // (somewhere it wouldn't be seen, on the screen: behind the reef, or off a side)
  const away = (f, p) => { const d = -p[2], x = p[0] * D0 / d + S.A / 2; return x < 0 || x > S.A || (d > BACK && reefAt(x, 0.5 - p[1] * D0 / d)); };
  function aim(f, rnd) {
    if (city) return aimCity(f, rnd);
    if (f.home && V.home) {
      const a = rnd() * TAU, r = 0.03 + rnd() * 0.05;
      f.go = spot(V.anem[0] + f.home * 0.06 + Math.cos(a) * r, V.anem[1] - 0.075 + f.home * 0.025 + Math.sin(a) * r * 0.4, D0 * (0.985 + rnd() * 0.03));
      return;
    }
    // (across the tank, near or far, and now and then out past a side and back)
    // (mostly across our view: a path nearly straight at us or away is drawn again, so it's a turn, not a long stare)
    // (only one of them at a time heads out of sight, so the tank's never left empty)
    let gone = false;
    for (let i = 0; i < F.length; i++) if (F[i] !== f && !F[i].home && F[i].go && (away(F[i], F[i].go) || away(F[i], F[i].pos))) gone = true;
    // (a far one often makes for somewhere among the coral, to pass behind it; one that's been hidden a while, for open water)
    if (f.hid > HIDE) {
      // (hidden a while: the nearest open water, a little further on so it's well clear)
      const d = -f.pos[2], x0 = f.pos[0] * D0 / d + S.A / 2, y0 = 0.5 - f.pos[1] * D0 / d;
      let best = 1e9;
      for (let i = 0; i < 24; i++) for (let j = 1; j < 12; j++) {
        const x = S.A * (i + 0.5) / 24, y = j / 16, q = Math.abs(x - x0) + Math.abs(y - y0) * 1.5;
        if (q < best && !reefAt(x, y) && !reefAt(x - 0.06, y) && !reefAt(x + 0.06, y)) { best = q; f.go = spot(x, y, d); }
      }
      if (best < 1e9) return;
    }
    for (let n = 0; n < 16; n++) {
      const d = NEAR + (FAR - NEAR) * Math.pow(rnd(), 1.3), out = rnd() < 0.18, low = d > BACK && rnd() < 0.4, side = rnd() < 0.5;
      const px = out ? (side ? -0.2 : S.A + 0.2) : S.A * (0.06 + 0.88 * rnd());
      const py = 0.08 + (V.gravel - 0.24) * (low ? 0.45 + 0.35 * rnd() : f.sp.lo + rnd() * (f.sp.hi - f.sp.lo));
      f.go = spot(px, py, d);
      if ((gone && away(f, f.go)) || (d <= BACK && reefAt(px, py))) continue;   // (a near one: not hanging about in front of the coral)
      if (Math.abs(f.go[2] - f.pos[2]) < 0.9 * Math.abs(f.go[0] - f.pos[0])) break;
    }
  }
  function stock(n) {
    if (city) return stockCity(n);
    const rnd = rng(S.seed * 31 + 7), all = ["trigger", "powder", "idol", "ytang", "regal", "emperor", "hawk", "butterfly", "lion", "clown"], one = T0.first || all.slice(0, 3), kinds = one.concat(all.filter((x) => one.indexOf(x) < 0));
    F = [];
    // (the old screensaver's three first, then the others)
    const extra = kinds.slice(3), k0 = Math.floor(rnd() * extra.length);
    const list = kinds.slice(0, 3).concat(extra.slice(k0), extra.slice(0, k0));
    for (let i = 0; i < n + 2; i++) {
      const homeF = i >= n, f = { sp: kindOf(homeF ? "clown" : list[i % list.length]), ph: rnd() * TAU, home: homeF ? (i % 2 ? 1 : -1) : 0, big: 0.9 + rnd() * 0.2 };
      const d = homeF ? D0 : NEAR + 0.2 + (FAR - NEAR - 0.2) * Math.pow(rnd(), 1.3);
      f.pos = homeF ? spot(V.anem[0] + (i % 2 ? 0.06 : -0.06), V.anem[1] - 0.08, d) : spot(S.A * (0.15 + 0.7 * rnd()), 0.12 + (V.gravel - 0.35) * rnd(), d);
      f.yaw = rnd() < 0.5 ? 0.3 - rnd() * 0.6 : PI + 0.3 - rnd() * 0.6; f.pitch = 0; f.rate = 0; f.dart = 0; f.v = f.sp.v * (0.75 + rnd() * 0.35) * (homeF ? 0.45 : 1);
      f.sway = 0.05; f.back = !homeF && d > BACK; aim(f, rnd); f.t = 5 + rnd() * 10;
      F.push(f);
    }
  }
  const wrap = (a) => { while (a > PI) a -= TAU; while (a < -PI) a += TAU; return a; };
  function swim(f, dt, pace, rnd, calm) {
    f.dart = Math.max(0, f.dart - dt * 0.7);
    const dx = f.go[0] - f.pos[0], dy = f.go[1] - f.pos[1], dz = f.go[2] - f.pos[2], dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    f.t -= dt;
    const hid = !city && f.back && reefAt(f.pos[0] * D0 / -f.pos[2] + S.A / 2, 0.5 - f.pos[1] * D0 / -f.pos[2]);
    f.hid = hid ? (f.hid || 0) + dt : 0;
    if (hid && f.hid > HIDE && !f.outing) { f.outing = true; f.t = -1; } else if (!hid) f.outing = false;
    if (dist < (f.home ? 0.03 : city ? 0.4 : 0.15) || f.t < 0) { aim(f, rnd); f.t = f.home ? 2 + rnd() * 3 : 14 + rnd() * 12; }
    // turning towards it: a gentle turn, eased in, quicker for a hurry
    // (never holding a course nearly straight at us or away: at most 60 degrees off across, so head on is only ever a turn)
    let want = Math.atan2(-dz, dx);
    if (Math.abs(Math.cos(want)) < 0.5) want = (Math.sin(want) < 0 ? -1 : 1) * (Math.cos(f.yaw) < 0 ? PI * 2 / 3 : PI / 3);
    const max = (city ? 0.16 : f.home ? 1.4 : 0.55) * (0.7 + 0.3 * pace) * (1 + f.dart);
    const turn = clamp(wrap(want - f.yaw) * 1.4, -max, max);
    f.rate += (turn - f.rate) * Math.min(1, dt * 2.2);
    f.yaw = wrap(f.yaw + f.rate * dt);
    const wp = clamp(Math.atan2(dy, Math.sqrt(dx * dx + dz * dz)), -0.35, 0.35);
    f.pitch += (wp - f.pitch) * Math.min(1, dt * 0.8);
    const sp = f.v * pace * (1 + (calm ? 0 : 1.1 * f.dart)) * (f.outing ? 1.35 : 1);
    const c = Math.cos(f.pitch);
    f.pos[0] += Math.cos(f.yaw) * c * sp * dt; f.pos[1] += Math.sin(f.pitch) * sp * dt; f.pos[2] += -Math.sin(f.yaw) * c * sp * dt;
    if (!city) f.pos[2] = clamp(f.pos[2], -FAR - 0.2, -NEAR + 0.1);
    // (never through the gravel)
    const d = -f.pos[2], low = (0.5 - (V.gravel - 0.05)) * d / D0;
    if (f.pos[1] < low) { f.pos[1] += (low - f.pos[1]) * Math.min(1, dt * 3); f.pitch = Math.max(f.pitch, 0.05); }
    f.ph += dt * (3.2 + 3.2 * sp / Math.max(0.01, f.v)) * (f.sp.beat || 1);
    f.sway += ((0.035 + 0.02 * Math.min(2, sp / Math.max(0.01, f.v)) + 0.03 * f.dart) - f.sway) * Math.min(1, dt * 2);
  }
  // how a fish lies now: its own axes (forward, up, side; turned to its heading, its climb and a lean into a turn), its size
  // and place, as WebGL's matrix; the swimming wave (phase, waves along the body, sway, the tail's extra); the bend of a turn
  function pose(f) {
    const s = len3(f), cy = Math.cos(f.yaw), sy = Math.sin(f.yaw), cp = Math.cos(f.pitch), sp = Math.sin(f.pitch), rl = clamp(-f.rate * 0.35, -0.3, 0.3), cr = Math.cos(rl), sr = Math.sin(rl);
    const ux0 = -cy * sp, uy0 = cp, uz0 = sy * sp, zx = sy, zz = cy;
    return { m: [cy * cp * s, sp * s, -sy * cp * s, 0, (ux0 * cr + zx * sr) * s, uy0 * cr * s, (uz0 * cr + zz * sr) * s, 0, (zx * cr - ux0 * sr) * s, -uy0 * sr * s, (zz * cr - uz0 * sr) * s, 0, f.pos[0], f.pos[1], f.pos[2], 1],
      w: [f.ph, 3.6, f.sway, 0.05 + 0.03 * f.dart], bend: clamp(-f.rate * 0.35, -0.22, 0.22) };
  }
  // (the furthest first: their soft edges blend over what's behind)
  const byDepth = (pick) => (pick ? F.filter(pick) : F.slice()).sort((a, b) => a.pos[2] - b.pos[2]);
  function glDraw(W, H, lite, pick) {
    const gl = G3.gl, L = G3.loc, q = Math.min(1, 1920 / W) * (lite ? 0.7 : 1), w = Math.max(16, Math.round(W * q)), h = Math.max(16, Math.round(H * q));
    if (G3.cv.width !== w || G3.cv.height !== h) { G3.cv.width = w; G3.cv.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(G3.pr);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, G3.tex); gl.uniform1i(L.uS, 0);
    const z = HAZE(); gl.uniform3f(L.uH, z.c[0] / 255, z.c[1] / 255, z.c[2] / 255); gl.uniform4f(L.uF, z.a, z.b, z.most, z.lit);
    gl.uniform4f(L.uC, W / H, D0 / 0.5, 1, 0);
    let n = 0;
    const far = byDepth(pick);
    for (let i = 0; i < far.length; i++) {
      const f = far[i], id = f.sp.id, q = pose(f);
      if (!G3.mesh[id]) G3.mesh[id] = glMesh(f.sp);
      const m = G3.mesh[id];
      gl.uniformMatrix4fv(L.uM, false, new Float32Array(q.m));
      gl.uniform4f(L.uW, q.w[0], q.w[1], q.w[2], q.w[3]);
      gl.uniform2f(L.uK, m.uT, q.bend);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.p); gl.enableVertexAttribArray(L.aP); gl.vertexAttribPointer(L.aP, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.n); gl.enableVertexAttribArray(L.aN); gl.vertexAttribPointer(L.aN, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.t); gl.enableVertexAttribArray(L.aT); gl.vertexAttribPointer(L.aT, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.i);
      // (each side of it only where it faces us: the far side showed as a dotted line round the near one's soft edge)
      gl.cullFace(gl.BACK); gl.drawElements(gl.TRIANGLES, m.c / 2, gl.UNSIGNED_SHORT, 0);
      gl.cullFace(gl.FRONT); gl.drawElements(gl.TRIANGLES, m.c / 2, gl.UNSIGNED_SHORT, m.c);
      n++;
    }
    return n;
  }

  // ---- the same fish with no WebGL: each worked out point by point, as the two little programs above (VS, FS) have it, into a
  // small picture of its own, nearest surface wins; those pictures drawn onto the big one. The body's grid is coarser and
  // the picture at most CAP across (a fish right at the glass is drawn a little up). Every fish moves every frame; when
  // working one out is slow here (SOFT_MS a frame is the most it may take), they take turns at being drawn afresh.
  const SOFT_MS = 6, SW = { kind: {}, cost: 0, next: 0, bad: false, vx: null, vy: null, vz: null, vl: null };
  function softKind(sp) {
    const b = sp.box, m = body(sp, S.lite ? 40 : 56), tex = [];
    // (the picture at three sizes, for the near and the far; its colours times its alpha, so its edge blends clean)
    for (let w = 256; w >= 64; w /= 2) {
      const h = Math.round(w * b[3] / b[2]), c = canvas(w, h), x = c.getContext("2d");
      x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high";
      x.drawImage(P.sheet, b[0], b[1], b[2], b[3], 0, 0, w, h);
      const d = x.getImageData(0, 0, w, h).data, q = new Uint8Array(w * h * 4);
      for (let i = 0; i < q.length; i += 4) { const a = d[i + 3] / 255; q[i] = d[i] * a; q[i + 1] = d[i + 1] * a; q[i + 2] = d[i + 2] * a; q[i + 3] = d[i + 3]; }
      tex.push({ w: w, h: h, d: q });
    }
    for (let i = 0; i < m.t.length; i += 2) { m.t[i] = (m.t[i] * P.sheet.width - b[0]) / b[2]; m.t[i + 1] = (m.t[i + 1] * P.sheet.height - b[1]) / b[3]; }
    m.tex = tex;
    return m;
  }
  function softFish(f, H) {
    const id = f.sp.id, K = SW.kind[id] || (SW.kind[id] = softKind(f.sp)), q = pose(f), M = q.m, dist = -f.pos[2], nv = K.p.length / 3;
    const cap = (S.lite ? 120 : 256) * (SW.cost > 5 ? 0.6 : 1), full = len3(f) * D0 / dist * H, z = Math.min(1, cap / full), px = D0 * H * z;   // (px: the small picture's pixels in a tank height, one away)
    if (!SW.vx || SW.vx.length < nv) { SW.vx = new Float32Array(nv); SW.vy = new Float32Array(nv); SW.vz = new Float32Array(nv); SW.vl = new Float32Array(nv); }
    const vx = SW.vx, vy = SW.vy, vz = SW.vz, vl = SW.vl, inv = 1 / len3(f), LX = 0.153, LY = 0.814, LZ = 0.560;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    const cx = f.pos[0] / dist, cy = f.pos[1] / dist;
    for (let i = 0, j = 0; i < nv; i++, j += 3) {
      const u = 0.5 - K.p[j], e = clamp((u - K.uT + 0.08) / 0.16, 0, 1), a = q.w[2] * (0.12 + u * u) + q.w[3] * e * e * (3 - 2 * e), th = q.w[0] - u * q.w[1];
      const X = K.p[j], Y = K.p[j + 1], Z = K.p[j + 2] + a * Math.sin(th) + q.bend * (u - 0.35) * (u - 0.35), sl = a * Math.cos(th) * q.w[1] - 2 * q.bend * (u - 0.35);
      const d = -(M[2] * X + M[6] * Y + M[10] * Z + M[14]);
      const sx = ((M[0] * X + M[4] * Y + M[8] * Z + M[12]) / d - cx) * px, sy = -((M[1] * X + M[5] * Y + M[9] * Z + M[13]) / d - cy) * px;
      vx[i] = sx; vy[i] = sy; vz[i] = d;
      if (sx < x0) x0 = sx; if (sx > x1) x1 = sx; if (sy < y0) y0 = sy; if (sy > y1) y1 = sy;
      // (the light on it)
      const nx = K.n[j] - sl * K.n[j + 2], ny = K.n[j + 1], nz = K.n[j + 2], l = inv / Math.sqrt(nx * nx + ny * ny + nz * nz);
      const wx = (M[0] * nx + M[4] * ny + M[8] * nz) * l, wy = (M[1] * nx + M[5] * ny + M[9] * nz) * l, wz = (M[2] * nx + M[6] * ny + M[10] * nz) * l;
      vl[i] = 0.72 + 0.34 * Math.max(0, wx * LX + wy * LY + wz * LZ) + 0.10 * Math.max(0, wz);
    }
    const ox = Math.floor(x0) - 2, oy = Math.floor(y0) - 2, w = Math.ceil(x1) + 2 - ox, h = Math.ceil(y1) + 2 - oy;
    // (its own small canvas, made bigger only when it must be)
    let o = f.soft;
    if (!o || o.cv.width < w || o.cv.height < h) { const c = canvas(Math.max(w * 1.25, o ? o.cv.width : 0), Math.max(h * 1.25, o ? o.cv.height : 0)); o = f.soft = { cv: c, x: c.getContext("2d"), n: o ? o.n : 0 }; }
    if (!SW.im || SW.im.width < w || SW.im.height < h) { SW.im = o.x.createImageData(Math.max(w, SW.im ? SW.im.width : 0) + 32, Math.max(h, SW.im ? SW.im.height : 0) + 32); SW.zb = new Float32Array(SW.im.width * SW.im.height); }
    const im = SW.im.data, st = SW.im.width, zb = SW.zb;
    for (let y = 0; y < h; y++) { im.fill(0, y * st * 4, (y * st + w) * 4); zb.fill(1e9, y * st, y * st + w); }
    let tx = K.tex[0], drawn = 0;
    for (let i = 1; i < K.tex.length; i++) if (K.tex[i].w >= full * z * 0.95) tx = K.tex[i];
    const tw = tx.w, tt = tx.h, td = tx.d, Z = HAZE(), hz = clamp((dist - Z.a) / (Z.b - Z.a), 0, 1) * Z.most, hr = Z.c[0] * hz, hg = Z.c[1] * hz, hb = Z.c[2] * hz, hk = (1 - hz) * Z.lit;
    const I = K.i, T = K.t;
    for (let i = 0; i < I.length; i += 3) {
      const a = I[i], b = I[i + 1], c = I[i + 2], ax = vx[a] - ox, ay = vy[a] - oy, bx = vx[b] - ox, by = vy[b] - oy, qx = vx[c] - ox, qy = vy[c] - oy;
      let ar = (bx - ax) * (qy - ay) - (by - ay) * (qx - ax);
      if (i < K.half ? ar >= -1e-6 : ar <= 1e-6) continue;      // (its far side: the near one hides it)
      ar = 1 / ar;
      const xa = Math.max(0, Math.ceil(Math.min(ax, bx, qx) - 0.5)), xb = Math.min(w - 1, Math.floor(Math.max(ax, bx, qx) - 0.5)), ya = Math.max(0, Math.ceil(Math.min(ay, by, qy) - 0.5)), yb = Math.min(h - 1, Math.floor(Math.max(ay, by, qy) - 0.5));
      for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
        const X = x + 0.5, Y = y + 0.5, k1 = ((X - ax) * (qy - ay) - (Y - ay) * (qx - ax)) * ar, k2 = ((bx - ax) * (Y - ay) - (by - ay) * (X - ax)) * ar, k0 = 1 - k1 - k2;
        if (k0 < -1e-4 || k1 < -1e-4 || k2 < -1e-4) continue;
        const at = y * st + x, d = k0 * vz[a] + k1 * vz[b] + k2 * vz[c];
        if (d >= zb[at]) continue;
        // (the picture there, between its four nearest points)
        const U = clamp((k0 * T[a * 2] + k1 * T[b * 2] + k2 * T[c * 2]) * tw - 0.5, 0, tw - 1.001), R = clamp((k0 * T[a * 2 + 1] + k1 * T[b * 2 + 1] + k2 * T[c * 2 + 1]) * tt - 0.5, 0, tt - 1.001);
        const ui = U | 0, ri = R | 0, fu = U - ui, fr = R - ri, p = (ri * tw + ui) * 4, n = p + tw * 4, w0 = (1 - fu) * (1 - fr), w1 = fu * (1 - fr), w2 = (1 - fu) * fr, w3 = fu * fr;
        const ta = td[p + 3] * w0 + td[p + 7] * w1 + td[n + 3] * w2 + td[n + 7] * w3;
        let al = (ta / 255 - 0.35) / 0.45;
        if (al <= 0.08) continue;
        al = al >= 1 ? 1 : al * al * (3 - 2 * al);
        const l = (k0 * vl[a] + k1 * vl[b] + k2 * vl[c]) * 255 / ta * hk, e = at * 4;
        const cr = Math.min(255 * hk, (td[p] * w0 + td[p + 4] * w1 + td[n] * w2 + td[n + 4] * w3) * l) + hr, cg = Math.min(255 * hk, (td[p + 1] * w0 + td[p + 5] * w1 + td[n + 1] * w2 + td[n + 5] * w3) * l) + hg, cb = Math.min(255 * hk, (td[p + 2] * w0 + td[p + 6] * w1 + td[n + 2] * w2 + td[n + 6] * w3) * l) + hb;
        if (al > 0.98 || !im[e + 3]) { im[e] = cr; im[e + 1] = cg; im[e + 2] = cb; im[e + 3] = al * 255; }
        else { const u = im[e + 3] / 255 * (1 - al), t = al + u; im[e] = (cr * al + im[e] * u) / t; im[e + 1] = (cg * al + im[e + 1] * u) / t; im[e + 2] = (cb * al + im[e + 2] * u) / t; im[e + 3] = t * 255; }
        if (al > 0.5) { zb[at] = d; drawn++; }
      }
    }
    // (the outline softened, as WebGL's smoothing does: a point with nothing beside it lets some of the water through)
    for (let y = 1; y < h - 1; y++) for (let x = 1, e = (y * st + 1) * 4 + 3; x < w - 1; x++, e += 4) if (im[e]) {
      const n = (im[e - 4] ? 0 : 1) + (im[e + 4] ? 0 : 1) + (im[e - st * 4] ? 0 : 1) + (im[e + st * 4] ? 0 : 1);
      if (n > 2) im[e] = 0; else if (n && im[e] > 250) im[e] = 250 - 60 * n;      // (a speck on its own: gone)
    }
    o.x.clearRect(0, 0, o.cv.width, o.cv.height);
    o.x.putImageData(SW.im, 0, 0, 0, 0, w, h);
    o.ox = ox; o.oy = oy; o.w = w; o.h = h; o.at = px / dist; o.n = (o.n || 0) + 1; o.drawn = drawn;
  }
  // which fish are drawn afresh this frame: all, or as many as there's time for, turn about
  function softWork(H) {
    const n = F.length, many = SW.cost > 0 ? clamp(Math.floor(SOFT_MS / SW.cost), 1, n) : n, t0 = performance.now();
    let did = 0;
    for (let i = 0; i < n; i++) { const f = F[i]; if (!f.soft) { softFish(f, H); did++; } }
    for (let i = 0; i < many && did < many; i++) { softFish(F[(SW.next + i) % n], H); did++; }
    SW.next = (SW.next + many) % Math.max(1, n);
    if (did) { const c = (performance.now() - t0) / did; SW.cost += (c - SW.cost) * 0.1; }
  }
  function softDraw(g, W, H, pick) {
    const far = byDepth(pick);
    for (let i = 0; i < far.length; i++) {
      const f = far[i], o = f.soft, d = -f.pos[2], k = D0 * H / d / o.at;
      g.drawImage(o.cv, 0, 0, o.w, o.h, W / 2 + f.pos[0] / d * D0 * H + o.ox * k, H / 2 - f.pos[1] / d * D0 * H + o.oy * k, o.w * k, o.h * k);
    }
    return far.length;
  }

  // ==== the Sunken City ====
  // Which scene (Settings: Scene; Take Turns: the next every VIZ_AQUA_TURN seconds, and on the next-shape button), changed in the
  // dark of a dip, and its pictures put in place of the last one's.
  function scene(C, dt) {
    const pick = C.scene || "reef", list = VIZ_AQUA_SCENES.map((x) => x[0]), now = at0;
    S.sceneT = (S.sceneT || 0) + (dt > 0 ? Math.min(dt, 0.1) : 1 / 60);
    let want = pick;
    if (pick === "turns") {
      want = S.turnTo || now;
      if (S.go && S.first) want = list[(list.indexOf(now) + 1) % list.length];
      else if (S.sceneT > VIZ_AQUA_TURN && S.dipDir <= 0) { S.dipDir = 1; S.sceneT = 0; }
    } else if (list.indexOf(pick) < 0) want = "reef";
    S.go = false;
    if (want === now) { S.first = true; return; }
    if (S.first && S.dip < 0.99) { if (S.dipDir <= 0) S.dipDir = 1; return; }     // (dark first; the first time there's nothing to hide)
    S.first = true; S.sceneT = 0; S.turnTo = want; S.dip = 1; S.dipDir = -1;
    at0 = want; city = want === "city"; P = PS[want]; T0 = TANKS[want];
    if (G3.gl && G3.tex) G3.gl.deleteTexture(G3.tex);
    G3.tex = null; G3.mesh = {}; G3.cut = null; G3.map = null; G3.reefTried = false; SW.kind = {};
    V = null; F = []; BUB = []; SCH = []; OCT = null; S.fishSet = null; S.sprH = 0;
  }
  let SCH = [], OCT = null, MOTE = null, WIN = null;
  // the big animals: each crosses far off, from one side to the other, out of sight a while, then back at another depth
  const CITYN = 5.2, CITYF = 7.8;
  function aimCity(f, rnd) {
    f.side = -(f.side || 1);
    const d = CITYN + (CITYF - CITYN) * rnd(), out = (0.12 + rnd() * 0.4) * clamp(S.A, 0.4, 1) + f.sp.L * D0 / d * 0.6;
    f.go = spot(f.side > 0 ? S.A + out : -out, 0.16 + rnd() * 0.42, d);
    f.t = 200;
  }
  function stockCity(n) {
    const rnd = rng(S.seed * 31 + 7), k0 = Math.floor(rnd() * VIZ_AQUA_BIG.length), many = Math.min(6, Math.round(n * 0.7) + 1);
    F = [];
    for (let i = 0; i < Math.min(many, VIZ_AQUA_BIG.length); i++) {
      const sp = VIZ_AQUA_BIG[(k0 + i) % VIZ_AQUA_BIG.length], f = { sp: sp, ph: rnd() * TAU, home: 0, big: 0.9 + rnd() * 0.2, side: rnd() < 0.5 ? 1 : -1 };
      const d = CITYN + (CITYF - CITYN) * rnd();
      f.pos = spot(S.A * (0.2 + 0.6 * rnd()), 0.2 + 0.35 * rnd(), d);
      if (i > 1) f.pos[0] = (f.side > 0 ? 1 : -1) * (S.A * 0.5 + 0.6 + rnd()) * d / D0;     // (two there to begin with, the others on their way)
      f.pitch = 0; f.rate = 0; f.dart = 0; f.v = sp.v * 1.5 * (0.85 + rnd() * 0.3); f.sway = 0.04; f.back = true;
      aimCity(f, rnd); f.yaw = f.side > 0 ? 0 : PI;
      F.push(f);
    }
    // the schools: a handful of dozens of little fish, one or two behind the near buildings and one before them
    SCH = [];
    const ns = n > 6 ? 5 : n > 3 ? 4 : 3;
    for (let i = 0; i < ns; i++) {
      const q = { near: i === 1, size: i === 1 ? 0.019 : 0.0075 + rnd() * 0.006, fish: [], x: S.A * (0.25 + 0.5 * rnd()), y: 0.2 + 0.4 * rnd(), yaw: rnd() * TAU, rate: 0, turn: 0, ph: rnd() * TAU, v: i === 1 ? 0.055 : 0.028, tight: 1 };
      for (let k = 0, m = Math.round((q.near ? 22 : 26) + rnd() * 22); k < m; k++) {
        const a = rnd() * TAU, e = Math.pow(rnd(), 0.6);
        q.fish.push({ x: Math.cos(a) * e * 7.5, y: Math.sin(a) * e * 3.1, z: (rnd() - 0.5) * 5, p: rnd() * TAU, s: 0.75 + rnd() * 0.5, w: 0.6 + rnd() * 0.8 });
      }
      SCH.push(q);
    }
    OCT = { x: S.A * (0.3 + 0.3 * rnd()), y: 0.62, dir: rnd() < 0.5 ? 1 : -1, t: rnd() * 4, v: 0, size: 0.078, ph: rnd() * TAU, wait: 0 };
  }
  // a school: its middle wanders, turning as one, each fish keeping its place loosely, all seen from the side they're turned to
  function school(g, q, H, dt, pace, calm) {
    const nar = clamp(S.A / 1.5, 0.4, 1);               // (a narrow screen: shorter trips, so they stay in view)
    q.turn -= dt;
    if ((q.x < S.A * 0.1 && Math.cos(q.want) < 0) || (q.x > S.A * 0.9 && Math.cos(q.want) > 0)) q.turn = 0;
    if (q.turn <= 0) {
      q.turn = (4 + Math.random() * 7) * nar;
      q.want = q.x < S.A * 0.22 ? 0 : q.x > S.A * 0.78 ? PI : Math.random() < 0.65 ? (Math.cos(q.yaw) > 0 ? 0 : PI) : Math.random() < 0.5 ? 0 : PI;
      q.want += (Math.random() - 0.5) * 0.7; q.ty = 0.16 + Math.random() * (q.near ? 0.4 : 0.5);
    }
    const r = clamp(wrap(q.want - q.yaw), -0.7, 0.7);
    q.rate += (r - q.rate) * Math.min(1, dt * 1.2); q.yaw = wrap(q.yaw + q.rate * dt);
    // (a beat: they draw together and slip on a little quicker, then ease apart)
    const pull = calm ? 0 : S.glow;
    q.tight += ((1 - 0.22 * pull + 0.1 * Math.sin(S.t * 0.4 + q.ph)) - q.tight) * Math.min(1, dt * 2.5);
    const sp = q.v * (0.4 + 0.6 * nar) * pace * (1 + 0.5 * pull), c = Math.cos(q.yaw), z = Math.sin(q.yaw);
    q.x += c * sp * dt; q.y += clamp(q.ty - q.y, -0.02, 0.02) * dt * 0.8;
    q.ph += dt;
    const L = q.size * H, X = q.x * H, Y = q.y * H;
    g.beginPath();
    for (let i = 0; i < q.fish.length; i++) {
      const f = q.fish[i], px = f.x * q.tight + 0.35 * Math.sin(q.ph * f.w + f.p), py = f.y * q.tight + 0.3 * Math.sin(q.ph * f.w * 0.8 + f.p * 2), pz = f.z * q.tight;
      const x = X + (px * c + pz * z) * L * 0.9, y = Y + py * L * 0.9, yaw = q.yaw + 0.22 * Math.sin(q.ph * 0.7 * f.w + f.p);
      const k = Math.cos(yaw), l = L * f.s * (Math.abs(k) < 0.22 ? (k < 0 ? -0.22 : 0.22) : k), h = L * f.s * 0.17, tail = 0.82 + 0.18 * Math.sin(q.ph * 9 * f.w + f.p);
      g.moveTo(x + l * 0.5, y);
      g.quadraticCurveTo(x + l * 0.12, y - h * 1.5, x - l * 0.3, y - h * 0.25);
      g.lineTo(x - l * 0.5 * tail, y - h * 1.05); g.lineTo(x - l * 0.42 * tail, y); g.lineTo(x - l * 0.5 * tail, y + h * 1.05);
      g.lineTo(x - l * 0.3, y + h * 0.25);
      g.quadraticCurveTo(x + l * 0.12, y + h * 1.4, x + l * 0.5, y);
    }
    g.fillStyle = q.near ? "rgba(3,16,20,0.92)" : "rgba(9,42,48,0.8)";
    g.fill();
  }
  // the octopus: body first, its arms trailing, in slow pushes: they open, then draw together and it glides
  function octopus(g, H, dt, pace, calm, lite) {
    const o = OCT;
    if (o.wait > 0) { o.wait -= dt; return; }
    o.t += dt * (0.32 + 0.12 * pace);
    const u = o.t % 1, open = u < 0.62 ? Math.sin(u / 0.62 * PI / 2) : Math.cos((u - 0.62) / 0.38 * PI / 2), push = u > 0.6 ? 1 : 0;   // (0 drawn together .. 1 open)
    o.v += ((push ? 0.085 : 0.018) - o.v) * Math.min(1, dt * (push ? 4 : 1.1));
    o.x += o.dir * o.v * pace * dt; o.ph += dt;
    if (o.x > S.A + 0.35 || o.x < -0.35) { o.wait = calm ? 20 : 8 + Math.random() * 20; o.dir = o.x > 0.5 ? -1 : 1; o.y = 0.3 + Math.random() * 0.4; o.x = o.dir > 0 ? -0.33 : S.A + 0.33; return; }
    const s = o.size * H, N = lite ? 8 : 14;
    g.save();
    g.translate(o.x * H, (o.y + 0.012 * Math.sin(o.ph * 0.5)) * H); g.scale(o.dir, 1); g.rotate(-0.16 + 0.05 * Math.sin(o.ph * 0.4));
    g.fillStyle = "rgba(6,30,33,0.93)";
    g.beginPath();
    // (each arm: a tapering curve from the head back, spread by how open it is, a slow wave running down it)
    for (let a = 0; a < 8; a++) {
      const f = a / 7 * 2 - 1, len = s * (1.75 + 0.35 * Math.cos(a * 2.4)), P1 = [], P2 = [];
      let x = -s * 0.12, y = f * s * 0.13, an = PI + f * -(0.25 + 0.95 * open);
      for (let i = 0; i <= N; i++) {
        const t = i / N, w = s * 0.062 * Math.pow(1 - t, 0.8) + s * 0.004;
        P1.push([x - Math.sin(an) * w, y + Math.cos(an) * w]); P2.push([x + Math.sin(an) * w, y - Math.cos(an) * w]);
        an += (f * 0.95 * open * 1.3 * (1 - t * 0.4) + (1.1 + 0.5 * Math.sin(a * 2.1)) * Math.sin(o.ph * 1.5 - t * 4.6 + a * 1.9) * (0.25 + t)) / N * 1.6;
        x += Math.cos(an) * len / N; y += Math.sin(an) * len / N;
      }
      g.moveTo(P1[0][0], P1[0][1]);
      for (let i = 1; i <= N; i++) g.lineTo(P1[i][0], P1[i][1]);
      for (let i = N; i >= 0; i--) g.lineTo(P2[i][0], P2[i][1]);
      g.closePath();
    }
    g.fill("nonzero");
    // (its head and the long soft body before it)
    const b = 1 - 0.1 * (1 - open);
    g.beginPath(); g.moveTo(-s * 0.2, -s * 0.15);
    g.bezierCurveTo(s * 0.0, -s * 0.24, s * 0.1, -s * 0.2, s * 0.2, -s * 0.23 * b);
    g.bezierCurveTo(s * 0.5, -s * 0.33 * b, s * 0.86, -s * 0.2, s * 0.84, s * 0.02);
    g.bezierCurveTo(s * 0.8, s * 0.24, s * 0.42, s * 0.25 * b, s * 0.18, s * 0.17 * b);
    g.bezierCurveTo(s * 0.05, s * 0.2, -s * 0.1, s * 0.2, -s * 0.2, s * 0.15); g.closePath(); g.fill();
    g.fillStyle = "rgba(120,190,180,0.35)"; g.beginPath(); g.arc(s * 0.04, -s * 0.085, s * 0.026, 0, TAU); g.fill();
    g.restore();
  }
  // the water between the far city and the near: the light from below swelling a little with the music, the far schools,
  // and the specks that drift down in the deep
  function cityWater(g, W, H, dt, light, music, lite) {
    if (!S.glowC) { S.glowC = canvas(64, 64); const c = S.glowC.getContext("2d"), q = c.createRadialGradient(32, 32, 0, 32, 32, 32); q.addColorStop(0, "rgba(110,235,215,1)"); q.addColorStop(0.5, "rgba(70,190,180,0.35)"); q.addColorStop(1, "rgba(40,140,140,0)"); c.fillStyle = q; c.fillRect(0, 0, 64, 64); }
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = clamp(0.05 + 0.13 * (light - 0.55) / 0.45, 0.03, 0.22);
    const gw = Math.max(W, H) * 0.8; g.drawImage(S.glowC, W * 0.5 - gw / 2, H * 0.72 - gw * 0.4, gw, gw * 0.8);
    g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
    for (let i = 0; i < SCH.length; i++) if (!SCH[i].near) school(g, SCH[i], H, dt, S.paceNow || 1, still());
  }
  function cityNear(g, W, H, dt, pace, calm, lite, C) {
    S.paceNow = pace;
    if (OCT) octopus(g, H, dt, pace, calm, lite);        // (between the two, behind the near buildings)
    // (the near buildings: along the foot, no bigger than they need to be on an upright screen)
    if (P.reefOk) { const s = Math.max(W / T0.w, (H > W ? 0.5 : 1) * H / T0.h), w = T0.w * s, h = T0.h * s; g.drawImage(P.reef, (W - w) / 2, H - h, w, h); }
    for (let i = 0; i < SCH.length; i++) if (SCH[i].near) school(g, SCH[i], H, dt, pace, calm);
    if (!MOTE) { MOTE = []; const r = rng(4); for (let i = 0; i < 90; i++) MOTE.push([r(), r(), 0.4 + r(), r() * TAU]); }
    if (C.bubbles !== false) for (let i = 0, n = lite ? 35 : 90; i < n; i++) {
      const m = MOTE[i], y = (m[1] + S.t * 0.006 * m[2]) % 1, x = ((m[0] + 0.012 * Math.sin(S.t * 0.23 * m[2] + m[3]) + S.t * 0.0016) % 1 + 1) % 1, r = H * 0.0011 * m[2];
      g.globalAlpha = 0.16 + 0.2 * (0.5 + 0.5 * Math.sin(S.t * 0.5 + m[3]));
      g.fillStyle = "#bfeee4"; g.fillRect(x * W - r, y * H - r, r * 2, r * 2);
    }
    g.globalAlpha = 1;
    // the window we're looking through: its dark frame, cut-cornered, a bead of light along its edge; made again for a new size
    if (!WIN || WIN.w !== W || WIN.h !== H) {
      const cv = canvas(W, H), c = cv.getContext("2d"), m = Math.min(W, H), e = m * 0.045, k = m * 0.15, side = W > H ? W * 0.045 : e;
      const edge = (o) => { c.moveTo(side + k + o * 0, e - o); c.lineTo(W - side - k, e - o); c.quadraticCurveTo(W - side - k * 0.3, e - o, W - side + o, e + k); c.lineTo(W - side + o, H - e - k); c.quadraticCurveTo(W - side - k * 0.3, H - e + o, W - side - k, H - e + o); c.lineTo(side + k, H - e + o); c.quadraticCurveTo(side + k * 0.3, H - e + o, side - o, H - e - k); c.lineTo(side - o, e + k); c.quadraticCurveTo(side + k * 0.3, e - o, side + k, e - o); c.closePath(); };
      c.beginPath(); c.rect(0, 0, W, H); edge(0); c.fillStyle = "#020708"; c.fill("evenodd");
      c.beginPath(); edge(0); c.lineWidth = Math.max(2, m * 0.012); c.strokeStyle = "#0a1a1c"; c.stroke();
      c.beginPath(); edge(m * 0.003); c.lineWidth = Math.max(1, m * 0.002); c.strokeStyle = "rgba(120,200,190,0.28)"; c.stroke();
      WIN = { cv: cv, w: W, h: H };
    }
    g.drawImage(WIN.cv, 0, 0);
  }

  function newSet() { S.seed = ((Math.random() * 1e9) >>> 0) || 1; S.sets++; S.fishSet = null; }
  function draw(g, f) {
    const W = f.W, H = f.H, C = VizCfg.c.aqua || {}, calm = still(), dt = Math.min(0.1, f.dt > 0 ? f.dt : 1 / 60), energy = clamp(+f.energy || 0, 0, 1);
    if (!(W > 0 && H > 0)) return;
    scene(C, f.dt);
    ask();
    const now = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
    if (now - S.shown > 1500 && S.shown) { S.dip = 1; if (S.dipDir <= 0) S.dipDir = -1; }
    S.shown = now;
    if (!S.seed) newSet();
    const lite = !!f.lite;
    S.lite = lite;
    // (a new shape of screen: the tank placed again; the bubbles' pictures made again only for a much bigger picture, or a
    // new shape, never for vizqual.js coming down a size or lite coming and going, so its steps cost no pause)
    const A0 = W / H, reshape = !V || Math.abs(A0 - S.A) / A0 > 0.01;
    if (reshape) { S.A = A0; S.z = clamp(A0 / 1.2, 0.6, 1); }
    if (reshape || W !== S.W || H !== S.H) { view(W, H); S.W = W; S.H = H; }
    if (P.sheetOk && !G3.tried) glStart();
    if (P.sheetOk && G3.gl && !G3.tex) try { glTexture(); } catch (e) { G3.gl = null; }
    if (P.sheetOk && (reshape || !S.sprH || H > S.sprH * 1.3)) sprites(H);
    if (!FX) effects();
    const want = (C.fish || "some") + ":" + S.seed;
    if (S.fishSet !== want) { S.fishSet = want; stock(COUNT[C.fish] || 3); BUB = []; }
    else if (reshape) for (let i = 0; i < F.length; i++) aim(F[i], Math.random);
    const k = H, m = H / Math.max(1, S.sprH);   // (k: screen pixels in a tank height; m: the bubbles' pictures to this size)
    S.t += dt;
    // the music: loudness smoothed (the pace, the bubbles), the levels smoothed (the light), a beat's swell and darts
    S.es += (energy - S.es) * Math.min(1, dt / 1.5);
    S.lvl += (band(f.lv, 0, 40) - S.lvl) * Math.min(1, dt);
    const music = calm ? 0 : clamp(C.music == null ? 1 : +C.music, 0, 1);
    if (f.beat && !calm && (S.t - S.beatAt) * 1000 >= VIZ_AQUA_BEAT_GAP) {
      S.left = S.swell; S.beatAt = S.t;
      for (let i = 0, n = 1 + (Math.random() < 0.4 ? 1 : 0); i < n; i++) { const fi = F[Math.floor(Math.random() * F.length)]; if (fi && !fi.home && !(fi.wait > 0)) fi.dart = Math.max(fi.dart, music); }
      if (C.bubbles !== false) for (let i = 0; i < Math.round(5 * music); i++) bubble(true);
    }
    const age = (S.t - S.beatAt) * 1000;
    S.swell = calm ? 0 : Math.max(vizAquaGlow(age), S.left * Math.exp(-age / 500));
    S.glow = S.swell * music;
    const pace = clamp(+C.speed || 1, 0.25, 3) * (calm ? 0.5 : 1) * (0.8 + 0.55 * S.es * (0.4 + 0.6 * music));
    // the dip to dark between sets of fish
    if (S.dipDir > 0) { S.dip = Math.min(1, S.dip + dt / 0.8); if (S.dip >= 1) { S.go = true; newSet(); S.dipDir = -1; } }
    else if (S.dip > 0) S.dip = Math.max(0, S.dip - dt / 0.9);
    const rnd = Math.random;
    for (let i = 0; i < F.length; i++) { const fi = F[i]; swim(fi, dt, pace, rnd, calm); }
    // the bubbles: a stream from the stone, quicker with the music
    if (C.bubbles !== false) {
      S.bubT = (S.bubT || 0) + dt * (calm ? 3 : 4 + 12 * S.es * (0.3 + 0.7 * music));
      while (S.bubT >= 1) { S.bubT -= 1; bubble(false); }
    } else BUB.length = 0;
    for (let i = BUB.length - 1; i >= 0; i--) {
      const b = BUB[i];
      b.y -= b.v * dt; b.ph += dt * b.w; b.x += Math.sin(b.ph) * 0.02 * dt;
      if (b.y < 0.012) BUB.splice(i, 1);
    }
    // ---- the picture
    g.setTransform(1, 0, 0, 1, 0, 0);
    const smooth = g.imageSmoothingEnabled; g.imageSmoothingEnabled = true;
    const T = T0;
    if (P.tankOk) {
      const s = V.s, sx = Math.max(0, -V.dx / s), sw = Math.min(T.w - sx, W / s), sy = Math.max(0, -V.dy / s), ty = Math.max(0, V.dy);
      g.drawImage(P.tank, sx, sy, sw, T.h - sy, Math.max(0, V.dx), ty, sw * s, H - ty);
      if (ty > 0) {
        // (an upright screen: the water carried on up in the picture's own top colour, a little lighter towards the
        // surface, fading down over the picture's top so there's no edge)
        const c = topColour(), fade = Math.min(H * 0.12, (H - ty) * 0.3);
        const gr = g.createLinearGradient(0, 0, 0, ty + fade);
        gr.addColorStop(0, "rgb(" + Math.min(255, c[0] + 30) + "," + Math.min(255, c[1] + 25) + "," + Math.min(255, c[2] + 12) + ")");
        gr.addColorStop(ty / (ty + fade), "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")");
        gr.addColorStop(1, "rgba(" + c[0] + "," + c[1] + "," + c[2] + ",0)");
        g.fillStyle = gr; g.fillRect(0, 0, W, ty + fade);
      }
    } else {
      const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, "#3aa6e8"); gr.addColorStop(1, "#3cb8b0");
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
    }
    const light = (0.55 + 0.45 * clamp(S.lvl * 2.2, 0, 1) * (0.3 + 0.7 * music)) * (1 + VIZ_AQUA_GLOW * S.glow);
    const rays = C.rays === true;
    if (rays) {
      g.globalCompositeOperation = "lighter";
      for (let i = 0, nr = lite ? 2 : FX.rays.length; i < nr; i++) {
        const r = FX.rays[i], x = (r.x * S.A + 0.05 * Math.sin(S.t * r.sp + r.ph)) * k;
        g.globalAlpha = clamp(0.06 * r.a * light * (0.8 + 0.2 * Math.sin(S.t * r.sp * 3 + r.ph)), 0, 0.2);
        g.setTransform(1, 0, -0.18, 1, x, 0);
        g.drawImage(FX.beam, -r.w * k / 2, 0, r.w * k, H * V.gravel);
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      if (!lite) {
        const y0 = H * (V.gravel - 0.005), hh = H - y0, tw = H * 0.9;
        for (let l = 0; l < 2; l++) {
          g.globalAlpha = clamp((l ? 0.16 : 0.22) * light, 0, 0.35);
          const off = ((S.t * (l ? -0.021 : 0.017) * (0.7 + 0.6 * S.es)) * tw) % tw;
          for (let x = off - tw; x < W; x += tw) g.drawImage(FX.caus, x, y0 + l * hh * 0.1, tw, hh);
        }
      }
      g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
    }
    if (city) cityWater(g, W, H, dt, light, music, lite);
    else if (C.bubbles !== false) plume(g, H, dt, music, calm);
    if (!city) for (let i = 0; i < BUB.length; i++) { const b = BUB[i], s = BS[b.s]; if (!s) continue; const w = s.cv.width * m; g.drawImage(s.cv, b.x * k - w / 2, b.y * k - w / 2, w, w); }
    // the fish: the far ones, the reef over them, then the near ones
    let nFish = 0;
    const d3 = !!G3.gl;
    if (P.sheetOk && (d3 || !SW.bad)) try {
      const some = (pick) => { if (!d3) return softDraw(g, W, H, pick); const n = glDraw(W, H, lite, pick); g.drawImage(G3.cv, 0, 0, W, H); return n; };
      if (!d3) softWork(H);
      if (!G3.reefTried && P.tankOk && P.reefOk) reefCut(lite);
      let back = false;
      for (let i = 0; i < F.length; i++) { const fi = F[i]; if (G3.map && !fi.home) { const far = -fi.pos[2] > BACK; if (far !== fi.back && !overReef(fi)) fi.back = far; if (fi.back && overReef(fi)) back = true; } }
      if (back && G3.cut) {
        nFish = some((x) => x.back);
        const s = V.s, sx = Math.max(0, -V.dx / s), sw = Math.min(T.w - sx, W / s), sy = Math.max(0, -V.dy / s), ty = Math.max(0, V.dy), q = G3.cut.width / T.w;
        g.drawImage(G3.cut, sx * q, sy * q, sw * q, (T.h - sy) * q, Math.max(0, V.dx), ty, sw * s, H - ty);
        nFish += some((x) => !x.back);
      } else nFish = some(null);
    } catch (e) {
      if (d3) G3.gl = null; else SW.bad = true;
      if (typeof console !== "undefined") console.warn("Aquarium: the fish stopped (" + (e && e.message) + ")");
    }
    if (city) cityNear(g, W, H, dt, pace, calm, lite, C);
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (S.dip > 0) { g.fillStyle = "rgba(0,0,0," + S.dip.toFixed(3) + ")"; g.fillRect(0, 0, W, H); }
    g.imageSmoothingEnabled = smooth;
    const st = S.stats;
    st.fish = nFish; st.scene = at0; st.schools = SCH.length; st.octo = OCT ? 1 : 0; st.d3 = d3; st.soft = !d3 && !SW.bad; st.softMs = SW.cost; st.bubbles = BUB.length; st.sprH = S.sprH; st.rays = rays ? (lite ? 2 : FX.rays.length) : 0; st.caustics = rays && !lite;
    st.dip = S.dip; st.glow = S.glow; st.light = light; st.pace = pace; st.sets = S.sets; st.seed = S.seed; st.lite = lite; st.tank = P.tankOk; st.sheet = P.sheetOk;
    st.view = V ? [+V.s.toFixed(4), Math.round(V.dx), Math.round(V.dy)] : null; st.home = !!(V && V.home);
  }
  // the bubbles' column: a dense, wide stream, as those tanks have. A tall strip of little bubbles made once, drawn in
  // three layers sliding up at their own speeds (quicker with the music): a few drawImages, however many bubbles.
  function plume(g, H, dt, music, calm) {
    if (!S.plume || H > S.plumeH * 1.3) {
      S.plumeH = H; S.plume = [];
      const r = rng(77), w = Math.ceil(H * 0.1), h = Math.ceil(H * 0.5);
      for (let l = 0; l < 3; l++) {
        const cv = canvas(w, h), c = cv.getContext("2d");
        for (let i = 0, n = [190, 120, 26][l]; i < n; i++) {
          const x = w * (0.5 + (r() + r() + r() - 1.5) * 0.3), y = r() * h, q = H * [0.0011, 0.0018, 0.0034][l] * (0.7 + r() * 0.7);
          for (let o = -1; o <= 1; o++) {   // (round the ends, so it repeats without a join)
            const yy = y + o * h;
            c.fillStyle = "rgba(205,240,255,0.30)"; c.beginPath(); c.arc(x, yy, q, 0, TAU); c.fill();
            c.fillStyle = "rgba(255,255,255,0.75)"; c.beginPath(); c.arc(x - q * 0.3, yy - q * 0.35, Math.max(0.5, q * 0.42), 0, TAU); c.fill();
          }
        }
        S.plume.push({ cv: cv, y: r() });
      }
    }
    const x = V.bub[0] * H, foot = V.bub[1] * H, th = H * 0.5, sp = (calm ? 0.5 : 0.8 + 0.7 * S.es * (0.3 + 0.7 * music));
    for (let l = 0; l < 3; l++) {
      const p = S.plume[l], pw = H * 0.1, k = p.cv.height / th;
      p.y = (p.y + dt * sp * [0.26, 0.34, 0.45][l] * 2 * 0.6) % 1;
      const sway = Math.sin(S.t * 0.5 + l * 2) * H * 0.002;
      g.globalAlpha = 0.85;
      for (let y = foot - p.y * th - th * 0; y > -th; y -= th) {
        const y1 = Math.min(foot, y + th), hh = y1 - y;
        if (hh > 1) g.drawImage(p.cv, 0, 0, p.cv.width, hh * k, x - pw / 2 + sway, y, pw, hh);
      }
    }
    g.globalAlpha = 1;
  }
  function bubble(puff) {
    if (!V || BUB.length > (S.lite ? 60 : 140)) return;
    const s = Math.floor(Math.random() * Math.random() * 4);
    BUB.push({ x: V.bub[0] + (Math.random() - 0.5) * 0.008, y: V.bub[1] - (puff ? Math.random() * 0.02 : 0), v: 0.1 + 0.04 * s + Math.random() * 0.03, s: s, ph: Math.random() * TAU, w: 3 + Math.random() * 3 });
  }
  // the next-shape buttons and the TV remote's up and down: a new set of fish (through a dip to dark)
  function step() { if (S.dipDir <= 0) S.dipDir = 1; }
  return { draw: draw, next: step, prev: step, stats: () => S.stats, _fish: () => F, _schools: () => SCH, _seed: (n) => { S.seed = n >>> 0; S.fishSet = null; } };
})();
