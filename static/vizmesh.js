"use strict";
// The visualiser's "Waves" style (viz.js): a glowing wireframe mesh made of the music. Each
// row of the mesh is the spectrum a moment ago (bass in the middle, highs at the sides), so the
// music flows back across it; the mesh morphs from one shape to the next (a landscape, a
// tunnel, a globe, a twisted ribbon, a vortex, a donut, a coil, a waterfall, a Möbius strip, a
// saddle, an ocean) while the camera turns round it. Lines add up
// into a glow and the last frames fade slowly behind (trails). The colours run all the time
// (faster with the music, spun on a beat), spread across the mesh in rainbows by side, by
// depth and by height, in moods that change; the dim background is in the colours opposite.
// Shape, motion and colour mood change every 15-30 s; a beat in the bass swells the mesh a little (never turns the camera).
// Its settings (vizset.js: VizCfg.c.waves) are read each frame: colours, base colour and shape
// (any, or held to one), camera speed, trails, background, brightness, saturation, colour speed.
// A theme (viztheme.js): its colours over a sky of its own. Christmas: red, green and gold over
// a night-blue sky, fairy lights chasing along the mesh (red, green, gold, blue, white), and
// Christmas shapes for the mesh (a tree, a star, a snowflake, a bauble, a candy cane, a bell):
// only those, mixed with the usual ones, or the usual ones only. Snow and fireworks are
// viztheme.js's, over it.
// VizMesh(canvas, {fine}) -> { draw(levels: 64 bands 0..1, beat: 0..1), lost(), next() } or null (no WebGL).
function VizMesh(canvas, opts) {
  const { OWL_WING, OWL_SHAFTS, OWL_FACE, SKULL, SK_EYE, SK_NOSE, SK_TEETH, believeIn, MET_STAR, MET_LOGO, ACDC_LOGO, SSP_LOGO, DBZ_LOGO, PR_LOGO, FF_LOGO, FF_MOLECULE, CNC_LOGO, NOD_LOGO, GDI_LOGO, SOV_LOGO, OBELISK_RINGS, RA2_KITS, RA2_ALLIES, RA2_SOVIET, LP_XERO, LP_GLYPH, LP_WORD, LP_MTM, LP_BRACKET, OHMS_EYES, MV_LOGO, AV_LOGO, MV_MASK, MV_KITS, MV_WRAPS, WANDA_CROWN, SHIELD_LOGO, DF_SKULL, DF_WORD, TDG_2003, TDG_LOGO, TDG_ONEX, TDG_2018, TDG_2024, BFMV_LOGO, BFMV_LOGO_W, TDG_2003_W, TDG_LOGO_W, TDG_2018_W, LOKI_HELM, SAW_BLADE, MACE_GRIDS, SSP_GIRAFFE_LINES } = VizShapes;   // (vizshapes.js)
  const gl = canvas.getContext("webgl", { alpha: false, antialias: true, depth: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  if (gl.isContextLost() === true) return null;   // (its WebGL lost just now: nothing made on it; viz.js makes a fresh one once it's given back)
  // (what it makes on the GPU, so free() can let it all go while it isn't showing: viz.js builds only the one shown, 2026-11-27)
  // (audit 4 Dec: flatOf(list, f) is list.flatMap(f), which the 2019 TVs' Chrome 63 hasn't got; this file is read there: tv.html)
  const flatOf = (a, f) => { const out = []; a.forEach((v, i) => { const r = f(v, i, a); if (Array.isArray(r)) { for (let k = 0; k < r.length; k++) out.push(r[k]); } else out.push(r); }); return out; };
  const made = new Map();
  const make = (kind, a) => { const o = gl["create" + kind](a); if (o) made.set(o, kind); return o; };
  // (free(): its programs, buffers and pictures deleted and its canvas shrunk to nothing (the drawing buffer went with it);
  // it's not drawn again after it: viz.js makes a fresh one when it's wanted again)
  const free = () => { gone = true; made.forEach((k, o) => { try { gl["delete" + k](o); } catch (e) {} }); made.clear(); canvas.width = 1; canvas.height = 1; };

  const COLS = 49, ROWS = 36;         // (odd COLS: a middle column, the bass)
  const hist = new Float32Array(COLS * ROWS);   // row 0 newest
  // (what's drawn: the rows slid part way to the next step, row 0 towards the music now (liveRow), so each point
  // changes a little every frame. 2026-12-14, the user's "Waves is still flickering": a new row came in every other
  // frame and every point jumped to the one before's music, a beat lighting the front edge half as bright again at once)
  const histV = new Float32Array(COLS * ROWS), liveRow = new Float32Array(COLS);
  const MIN_BR = 0.16;                 // (the dimmest a showing point's lines get: never black)
  // (the round shapes, closed all the way round (the globe, the tunnel, the bauble...): the music smoothed across
  // them and back in time, so they swell evenly, with no ridge or lumps (added 2026-11-09). round[i]: shape i is one)
  const smooth = new Float32Array(COLS * ROWS), sTmp = new Float32Array(COLS * ROWS), round = [];
  let frameN = 0;

  function prog(vs, fs) {
    const sh = (type, src) => { const s = make("Shader", type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const p = make("Program");
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    return p;
  }
  // the lines: positions and colours worked out here each frame
  // (2026-12-10, after WhiteCap: w the music at the point, for Thicker When Loud (a second copy of the lines, nudged a
  // pixel, as bright as the music there) and the dots' size; dot: drawn as round dots, not lines)
  const pLine = prog(`attribute vec2 p; attribute vec3 c; attribute float w; uniform vec2 off; uniform float wk, ps; varying vec3 vc;
      void main() { vc = c * mix(1.0, 0.5 * w, wk); gl_Position = vec4(p + off, 0.0, 1.0); gl_PointSize = ps * (0.6 + 1.8 * w); }`,
    `precision mediump float; uniform float dots; varying vec3 vc;
     void main() { float a = 1.0; if (dots > 0.5) a = 1.8 * (1.0 - smoothstep(0.25, 0.5, length(gl_PointCoord - vec2(0.5)))); gl_FragColor = vec4(vc * a, 1.0); }`);
  // the same lines as thin ribbons (2026-12-19), where the picture's drawn finer than the lines were made for: a WebGL
  // line is one pixel whatever the size, so on a sharp screen they'd go thin and faint. As wide for the screen as they
  // were at 1080 across, their edges smooth. Each corner: where it is, the line's other end, which side (1 or -1; 2 or -2
  // at the far end, where the sides swap), its colour, the music there
  const RIBBON_VS = `attribute vec2 p, o; attribute float s; attribute vec3 c; attribute float w; uniform vec2 off, px; uniform float wk; uniform mediump float wide; varying vec3 vc; varying float vs;
      void main() { vc = c * mix(1.0, 0.5 * w, wk); vec2 d = (o - p) / px; float l = length(d); d = l > 0.001 ? d / l : vec2(1.0, 0.0);
        float hw = wide * 0.5 + 0.5, side = sign(s); vs = (abs(s) > 1.5 ? -side : side) * hw; gl_Position = vec4(p + off + vec2(-d.y, d.x) * side * hw * px, 0.0, 1.0); }`;
  const RIBBON_FS = `precision mediump float; uniform float wide; varying vec3 vc; varying float vs;
     void main() { gl_FragColor = vec4(vc * clamp(wide * 0.5 + 0.5 - abs(vs), 0.0, 1.0), 1.0); }`;
  let pRib = null, rb = null, ribBuf = null, ribIdx = null, ribV = null, ribMost = 0;   // (made the first time they're wanted)
  // ---- moving scenes behind the waves (2026-12-10, after WhiteCap's backgrounds; StormAmp's own): one of fifteen, by
  // number (kA going, kB coming, kM how far), drawn over the background each frame, adding up as the trails do, so it
  // shows as strong as amt whatever the Trails. lv: the music, 32 bands (bass first)
  // (audit 11 Dec, Flow's title shader's rules (check_flowonce.py): highp where the phone has it, a hash with no sin() or
  // big numbers (mediump is 16-bit on many phones and TVs: the old sin() hash gave blocks or NaN there), and t kept under
  // 600 s (sceneClock) so the motion doesn't step in jerks after some minutes. The wrap itself is seamless: over its last
  // 3 s the scene is cross-faded into itself at t - 600 (tp), which is what it shows just after the wrap: tw, 0 to 1)
  // (2026-12-19: one small program for each scene, made when it's first picked (sceneProg), not one holding all forty:
  // that one worked out every scene at every point on a PC, and filled a phone's or TV's graphics memory with code)
  const SCENE_VS = `attribute vec2 p; varying vec2 uv; void main() { uv = p; gl_Position = vec4(p, 0.0, 1.0); }`;
  const SCENES_FS = `#ifdef GL_FRAGMENT_PRECISION_HIGH
     precision highp float;
     #else
     precision mediump float;
     #endif
     uniform sampler2D lv; uniform float tu, amt, asp, e; uniform vec3 cA, cB; varying vec2 uv;
     float t;   // (the scenes' clock: tu)
     float lev(float x) { return texture2D(lv, vec2(clamp(x, 0.0, 1.0) * 0.96 + 0.02, 0.5)).r; }
     float hsh(vec2 p) { vec3 r = fract(vec3(mod(p, 289.0).xyx) * 0.1031); r += dot(r, r.yzx + 33.33); return fract((r.x + r.y) * r.z); }
     float grid(float x, float w) { return smoothstep(0.5 - w, 0.5, abs(fract(x) - 0.5)); }
     vec3 scene(float k, vec2 q) {
       float r = length(q), a = atan(q.y, q.x);
       if (k < 0.5) {                                                    // floor: a grid running away under a horizon
         float y = 0.08 - q.y; if (y <= 0.0) return vec3(0.0);
         float z = 0.5 / y, x = q.x * z, w = clamp(0.025 * z, 0.025, 0.3);
         float g = max(grid(x * 2.5, w), grid(z * 2.0 + t * (0.6 + e), w));
         return mix(cA, cB, clamp(z * 0.15, 0.0, 1.0)) * g * clamp(2.0 / z, 0.0, 1.0) * (1.0 + 1.5 * lev(clamp(abs(x) * 0.1, 0.0, 1.0)));
       } else if (k < 1.5) {                                             // spectrum bars along the bottom, bass in the middle
         float x = q.x / asp * 0.5 + 0.5, n = 40.0, i = floor(x * n), f = fract(x * n), y = uv.y * 0.5 + 0.5;
         float hg = lev(abs(i / (n - 1.0) * 2.0 - 1.0)) * 1.3, side = step(0.12, f) * step(f, 0.88);
         float on = side * step(y, hg) * step(0.35, fract(y * 40.0)), refl = side * step(1.0 - y, hg * 0.5) * 0.25;
         return mix(cA, cB, y / max(hg, 0.05)) * (on + refl);
       } else if (k < 2.5) {                                             // a ring of bars, turning
         float n = 48.0, s = fract((a + t * 0.15) / 6.2832 + 0.5), i = floor(s * n), f = fract(s * n);
         float r0 = 0.32, r1 = r0 + 0.08 + lev(abs(i / (n - 1.0) * 2.0 - 1.0)) * 0.5;
         return mix(cA, cB, (r - r0) / 0.6) * step(0.2, f) * step(f, 0.8) * step(r0, r) * step(r, r1);
       } else if (k < 3.5) {                                             // curtains, swaying
         float x = q.x + 0.06 * sin(q.y * 2.5 + t * 0.7) * (0.5 + e), n = 14.0, i = floor(x * n), f = fract(x * n), hh = hsh(vec2(i, 3.0));
         float b = smoothstep(0.0, 0.25, f) * (1.0 - smoothstep(0.75, 1.0, f)) * (0.35 + 0.65 * hh);
         vec3 c = hh > 0.66 ? cA : hh > 0.33 ? cB : vec3(0.35);
         return c * b * (0.6 + 0.6 * lev(hh)) * (0.75 + 0.25 * sin(q.y * 1.5 + t * 0.3));
       } else if (k < 4.5) {                                             // stained glass: drifting panes, dark lead between
         vec2 g = q * 3.0, ip = floor(g), fp = fract(g), best = vec2(0.0); float d1 = 9.0, d2 = 9.0;
         for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
           vec2 o = vec2(float(i), float(j)), id = ip + o, pt = o + 0.5 + 0.4 * sin(t * 0.25 + 6.2832 * vec2(hsh(id), hsh(id + 7.0))) - fp;
           float d = dot(pt, pt);
           if (d < d1) { d2 = d1; d1 = d; best = id; } else if (d < d2) d2 = d;
         }
         float hh = hsh(best);
         return mix(cA, cB, hh) * smoothstep(0.0, 0.08, sqrt(d2) - sqrt(d1)) * (0.25 + 0.75 * hh) * (0.6 + 0.8 * lev(hh));
       } else if (k < 5.5) {                                             // rings going out
         float x = r * 3.5 - t * 0.35, f = fract(x), i = floor(x);
         return mix(cA, cB, mod(i, 2.0)) * smoothstep(0.35, 0.5, 0.5 - abs(f - 0.5)) * (0.3 + lev(fract(i * 0.13))) * smoothstep(0.0, 0.3, r);
       } else if (k < 6.5) {                                             // tiles lighting up
         vec2 g = q * 4.0 + vec2(0.0, t * 0.1), id = floor(g), f = fract(g); float hh = hsh(id + floor(t * 1.5) * 0.37);
         float inside = step(0.06, f.x) * step(f.x, 0.94) * step(0.06, f.y) * step(f.y, 0.94);
         return mix(cA, cB, hsh(id)) * inside * hh * hh * (0.3 + 1.2 * lev(hsh(id * 1.3)));
       } else if (k < 7.5) {                                             // plasma
         float v = sin(q.x * 3.0 + t * 0.6) + sin(q.y * 4.0 - t * 0.5) + sin((q.x + q.y) * 2.5 + t * 0.4) + sin(r * 5.0 - t * 0.8), s = 0.5 + 0.5 * sin(v * 1.6);
         return mix(cA, cB, s) * (0.45 + 0.55 * s) * (0.7 + e);
       } else if (k < 8.5) {                                             // warp speed: stars streaking out
         float n = 70.0, s = (a / 6.2832 + 0.5) * n, i = floor(s), f = fract(s), hh = hsh(vec2(i, 1.0));
         float z = fract(hh * 7.0 + t * (0.25 + 0.5 * hh) * (1.0 + 2.0 * e)), rr = z * z * 1.8, len = 0.05 + 0.25 * z * (0.3 + e);
         return mix(cB, cA, z) * (1.0 - smoothstep(0.1, 0.5, abs(f - 0.5))) * step(rr, r) * step(r, rr + len) * z * 2.6;
       } else if (k < 9.5) {                                             // rain
         float x = q.x * 30.0, i = floor(x), f = fract(x), hh = hsh(vec2(i, 9.0)), y = fract(q.y * 0.5 + t * (0.5 + hh) + hh * 5.0);
         return mix(cA, cB, hh) * (1.0 - smoothstep(0.03, 0.12, abs(f - 0.5))) * smoothstep(0.75, 1.0, 1.0 - y) * step(0.3, hh) * (0.9 + 1.2 * lev(hh));
       } else if (k < 10.5) {                                            // aurora
         float yy = q.y - 0.35 - 0.18 * sin(q.x * 1.3 + t * 0.2) - 0.08 * sin(q.x * 3.1 - t * 0.35);
         float band = exp(-yy * yy * 18.0) * (0.55 + 0.45 * sin(q.x * 9.0 + t * 0.9 + sin(q.x * 3.0)));
         return mix(cA, cB, clamp(yy * 2.0 + 0.5, 0.0, 1.0)) * band * (0.6 + 0.4 * sin(q.x * 40.0 + sin(t * 0.5 + q.x * 4.0) * 3.0)) * (1.1 + 1.2 * e);
       } else if (k < 11.5) {                                            // sectors, turning, each lit by its band
         float n = 12.0, i = floor((a / 6.2832 + 0.5) * n + t * 0.25), alt = mod(i, 2.0);
         return mix(cA, cB, alt) * (0.15 + 0.6 * lev(fract(i / n * 2.0))) * smoothstep(0.05, 0.4, r) * (0.4 + 0.6 * alt);
       } else if (k < 12.5) {                                            // bubbles rising
         vec2 g = vec2(q.x * 3.0, q.y * 3.0 - t * 0.5), id = floor(g), f = fract(g); float hh = hsh(id);
         float d = length(f - vec2(0.5 + 0.15 * sin(t + hh * 6.0), 0.5)), rad = 0.1 + 0.2 * hh;
         return mix(cA, cB, hh) * (1.0 - smoothstep(0.0, 0.04, abs(d - rad))) * step(0.35, hh) * (0.6 + lev(hh));
       } else if (k < 13.5) {                                            // embers rising
         vec2 g = vec2(q.x * 6.0 + 0.3 * sin(q.y * 3.0 + t), q.y * 6.0 - t * 1.2), id = floor(g), f = fract(g); float hh = hsh(id);
         float d = length(f - vec2(0.3 + 0.4 * hh, 0.3 + 0.4 * fract(hh * 7.0)));
         return mix(cA, vec3(1.0, 0.85, 0.5), 0.4) * (1.0 - smoothstep(0.04, 0.11, d)) * 1.8 * step(0.55, hh) * (0.5 + 0.5 * sin(t * 6.0 + hh * 30.0)) * (1.2 - 0.4 * q.y) * (0.6 + e);
       }
       else if (k < 14.5) {                                            // (14: was a picture; not used since 2026-12-10, its number kept)
         return vec3(0.0);
       }
       // (15-26, later on 2026-12-10, after WhiteCap's backgrounds; StormAmp's own)
       else if (k < 15.5) {                                            // gears turning, each lit by its band
         vec2 g = q * 1.6, id = floor(g + 0.5), f = g - id; float hh = hsh(id), dir = mod(id.x + id.y, 2.0) * 2.0 - 1.0;
         float rr = length(f), aa = atan(f.y, f.x) + dir * t * (0.3 + 0.3 * hh), teeth = 0.36 + 0.05 * step(0.0, sin(aa * 12.0));
         float ring = (1.0 - smoothstep(teeth - 0.015, teeth, rr)) * smoothstep(0.12, 0.14, rr) * (0.35 + 0.65 * step(0.2, abs(sin(aa * 3.0))));
         return mix(cA, cB, hh) * ring * (0.35 + 0.9 * lev(hh));
       } else if (k < 16.5) {                                          // a starfield, drifting, twinkling with the music
         vec3 c = vec3(0.0);
         for (int j = 0; j < 3; j++) { float L = float(j); vec2 g = q * (6.0 + L * 5.0) + vec2(t * (0.03 + L * 0.03), 0.0), id = floor(g), f = fract(g); float hh = hsh(id + L * 17.0);
           c += mix(cA, vec3(1.0), 0.6) * (1.0 - smoothstep(0.0, 0.06 + 0.04 * lev(hh), length(f - vec2(hh, fract(hh * 9.0))))) * step(0.72, hh) * (0.6 + 0.6 * sin(t * 2.0 + hh * 40.0)); }
         return c;
       } else if (k < 17.5) {                                          // a city at night, its towers as tall as the music, windows lit
         float n = 26.0, x = q.x / asp * 0.5 + 0.5, i = floor(x * n), hh = hsh(vec2(i, 4.0)), y = uv.y * 0.5 + 0.5;
         float top = 0.18 + 0.35 * hh + 0.25 * lev(hh), inB = step(y, top);
         vec2 w = vec2(fract(x * n * 4.0), fract(y * 40.0)); float lit = step(0.5, hsh(vec2(floor(x * n * 4.0), floor(y * 40.0)) + floor(t * 0.3)));
         return inB * (mix(cA, cB, hh) * 0.12 + vec3(1.0, 0.85, 0.5) * lit * step(0.3, w.x) * step(w.x, 0.7) * step(0.3, w.y) * step(w.y, 0.75) * (0.5 + e));
       } else if (k < 18.5) {                                          // reeds, swaying
         float x = q.x * 9.0 + 0.4 * sin(t * 0.7 + q.y * 2.0) * (uv.y * 0.5 + 0.5) * (0.6 + e), i = floor(x), f = fract(x), hh = hsh(vec2(i, 2.0));
         float tall = -0.2 + 0.9 * hh + 0.3 * lev(hh);
         return mix(cA, cB, uv.y * 0.5 + 0.5) * (1.0 - smoothstep(0.02, 0.08, abs(f - 0.5))) * step(uv.y, tall) * (0.5 + 0.5 * hh);
       } else if (k < 19.5) {                                          // threads across, waving
         vec3 c = vec3(0.0);
         for (int j = 0; j < 8; j++) { float L = float(j) / 7.0, y = -0.8 + 1.6 * L + 0.15 * sin(q.x * (2.0 + L * 3.0) + t * (0.5 + L)) * (0.4 + lev(L));
           c += mix(cA, cB, L) * (1.0 - smoothstep(0.0, 0.012, abs(q.y - y))); }
         return c;
       } else if (k < 20.5) {                                          // tie-dye, swirling
         float s = sin(a * 3.0 + r * 8.0 - t * 0.6 + sin(r * 3.0 + t * 0.3) * 2.0);
         return mix(cA, cB, 0.5 + 0.5 * s) * (0.35 + 0.35 * abs(s) + 0.4 * lev(fract(r * 0.7)));
       } else if (k < 21.5) {                                          // a hypnotic spiral, turning
         float s = fract((a / 6.2832) * 4.0 + log(r + 0.01) * 1.6 - t * 0.3);
         return mix(cA, cB, step(0.5, s)) * smoothstep(0.45, 0.5, 0.5 - abs(s - 0.5) + 0.25) * (0.4 + 0.6 * lev(fract(r))) * smoothstep(0.0, 0.2, r);
       } else if (k < 22.5) {                                          // an eclipse: a dark disc, its corona flaring with the music
         float rim = 0.3, cor = lev(abs(atan(q.x, -q.y)) / 3.1416) * 0.35 + 0.05;   // (mirrored, bass at the bottom: 2026-12-21, the old way round met itself in a hard line on the left)
         return mix(cB, cA, clamp((r - rim) / cor, 0.0, 1.0)) * step(rim, r) * (1.0 - smoothstep(rim, rim + cor, r)) * 1.4 + vec3(1.0) * (1.0 - smoothstep(0.0, 0.01, abs(r - rim))) * 0.6;
       } else if (k < 23.5) {                                          // scanlines, rolling, each as bright as its band
         float y = uv.y * 0.5 + 0.5 + t * 0.05, i = floor(y * 60.0), f = fract(y * 60.0);
         return mix(cA, cB, fract(i * 0.07)) * step(0.5, f) * (0.1 + 0.8 * lev(fract(i * 0.031)));
       } else if (k < 24.5) {                                          // soft spots on a grid, pulsing
         vec2 g = q * 5.0, id = floor(g), f = fract(g) - 0.5; float hh = hsh(id), L = lev(hh);
         return mix(cA, cB, hh) * (1.0 - smoothstep(0.05, 0.12 + 0.3 * L, length(f))) * (0.3 + L);
       } else if (k < 25.5) {                                          // energy lines: zigzags crackling across
         vec3 c = vec3(0.0);
         for (int j = 0; j < 5; j++) { float L = float(j) / 4.0, x = q.x * (8.0 + L * 6.0), z = (hsh(vec2(floor(x), floor(t * 8.0) + L)) - 0.5) * 0.12 * (0.3 + lev(L) * 2.0);
           float y = -0.6 + 1.2 * L + mix(z, (hsh(vec2(floor(x) + 1.0, floor(t * 8.0) + L)) - 0.5) * 0.12 * (0.3 + lev(L) * 2.0), fract(x));
           c += mix(cA, vec3(1.0), 0.4) * (1.0 - smoothstep(0.0, 0.01, abs(q.y - y))) * (0.5 + lev(L)); }
         return c;
       } else if (k < 26.5) {                                          // petals falling, turning
         vec2 g = vec2(q.x * 4.0 + 0.4 * sin(q.y * 2.0 + t * 0.5), q.y * 4.0 + t * 0.6), id = floor(g), f = fract(g) - 0.5; float hh = hsh(id), ra = hh * 6.28 + t * (0.5 + hh);
         vec2 p2 = vec2(f.x * cos(ra) - f.y * sin(ra), f.x * sin(ra) + f.y * cos(ra));
         return mix(cA, cB, hh) * (1.0 - smoothstep(0.9, 1.0, length(p2 / vec2(0.18, 0.08)))) * step(0.45, hh) * (0.6 + lev(hh));
       }
       // (27-40, later still on 2026-12-10: the rest of WhiteCap's background ideas, none doubling one above)
       else if (k < 27.5) {                                            // an armillary sphere: rings tilted round each other, turning
         vec3 c = vec3(0.0);
         for (int j = 0; j < 5; j++) { float L = float(j), tl = t * (0.15 + 0.05 * L) + L * 1.3, ca = cos(tl), sa = sin(tl);
           vec2 p2 = vec2(q.x, q.y / max(0.15, abs(ca) * (0.4 + 0.15 * L)));
           c += mix(cA, cB, L / 4.0) * (1.0 - smoothstep(0.0, 0.02, abs(length(p2) - (0.55 + 0.06 * L)))) * (0.4 + lev(L / 4.0)); }
         return c;
       } else if (k < 28.5) {                                          // boxes floating up, turning slowly, outlines only
         vec2 g = vec2(q.x * 2.5, q.y * 2.5 - t * 0.25), id = floor(g), f = fract(g) - 0.5; float hh = hsh(id), ra = t * (0.3 + hh) + hh * 6.0;
         vec2 p2 = vec2(f.x * cos(ra) - f.y * sin(ra), f.x * sin(ra) + f.y * cos(ra)); float s = 0.12 + 0.18 * hh, b = max(abs(p2.x), abs(p2.y));
         return mix(cA, cB, hh) * (1.0 - smoothstep(0.0, 0.02, abs(b - s))) * step(0.4, hh) * (0.5 + lev(hh));
       } else if (k < 29.5) {                                          // wire mountains on the horizon, their peaks the music
         float y = uv.y * 0.5 + 0.5, x = q.x / asp * 0.5 + 0.5, m = 0.25 + 0.12 * sin(x * 9.0 + 1.0) + 0.08 * sin(x * 23.0) + 0.15 * lev(abs(x * 2.0 - 1.0));
         float gl = (1.0 - smoothstep(0.0, 0.006, abs(y - m))) + step(y, m) * (grid(x * 30.0, 0.04) + grid(y * 30.0 - t * 0.2, 0.04)) * 0.3;
         return mix(cA, cB, y / max(m, 0.05)) * gl;
       } else if (k < 30.5) {                                          // neutrons: dots orbiting a glowing middle
         vec3 c = mix(cA, cB, 0.5) * exp(-r * r * 30.0) * (0.6 + e);
         for (int j = 0; j < 9; j++) { float L = float(j), aa = t * (0.4 + 0.1 * L) + L * 2.1, rr = 0.2 + 0.07 * L;
           vec2 pp = vec2(cos(aa), sin(aa) * (0.35 + 0.07 * L)) * rr; c += mix(cA, vec3(1.0), 0.5) * (1.0 - smoothstep(0.0, 0.02 + 0.02 * lev(L / 8.0), length(q - pp))); }
         return c;
       } else if (k < 31.5) {                                          // paisley: teardrops curling, scattered
         vec2 g = q * 2.2 + vec2(t * 0.04, 0.0), id = floor(g), f = fract(g) - 0.5; float hh = hsh(id), ra = hh * 6.28;
         vec2 p2 = vec2(f.x * cos(ra) - f.y * sin(ra), f.x * sin(ra) + f.y * cos(ra)); float rr = length(p2 + vec2(0.0, 0.08)), aa = atan(p2.y, p2.x);
         float tear = 0.18 * (1.0 + 0.5 * sin(aa) * step(0.0, p2.y)), edge = 1.0 - smoothstep(0.0, 0.02, abs(rr - tear)), inner = 1.0 - smoothstep(0.0, 0.015, abs(rr - tear * 0.55));
         return mix(cA, cB, hh) * (edge + inner * 0.6) * (0.5 + lev(hh));
       } else if (k < 32.5) {                                          // window panes, lit one by one with the music
         vec2 g = q * vec2(3.0, 2.5), id = floor(g), f = fract(g); float hh = hsh(id + floor(t * 0.25 + hsh(id) * 4.0) * 0.11), lit = step(0.55, hh) * (0.6 + 0.6 * lev(hsh(id)));   // (one pane at a time, not all at once or with each beat)
         float frame = 1.0 - step(0.05, f.x) * step(f.x, 0.95) * step(0.05, f.y) * step(f.y, 0.95), bar = (1.0 - smoothstep(0.0, 0.02, abs(f.x - 0.5))) + (1.0 - smoothstep(0.0, 0.02, abs(f.y - 0.5)));
         return mix(cA, cB, hsh(id)) * lit * 0.5 * (1.0 - frame) * (1.0 - min(1.0, bar)) + vec3(0.25) * frame;
       } else if (k < 33.5) {                                          // sparks showering down from the top, bouncing
         vec2 g = vec2(q.x * 14.0, 0.0); float i = floor(g.x), hh = hsh(vec2(i, 5.0)), f = fract(t * (0.4 + 0.4 * hh) + hh), y = 1.0 - 2.0 * f * f, x = (i + 0.5) / 14.0 + 0.04 * sin(f * 9.0 + hh * 6.0);
         return mix(vec3(1.0, 0.8, 0.4), cA, 0.4) * (1.0 - smoothstep(0.0, 0.012, length(vec2(q.x - x, q.y - y)))) * step(0.35, hh) * (1.5 + 2.0 * lev(hh));
       } else if (k < 34.5) {                                          // spider legs: long curved lines out from the middle, flexing
         float n = 10.0, s = (a / 6.2832 + 0.5) * n, i = floor(s), hh = hsh(vec2(i, 8.0)), bend = 0.6 * sin(t * 0.5 + hh * 6.0) * (0.4 + lev(hh));
         float want = (i + 0.5) / n * 6.2832 - 3.1416 + bend * r, d = abs(mod(a - want + 3.1416, 6.2832) - 3.1416) * r;
         return mix(cA, cB, r) * (1.0 - smoothstep(0.0, 0.012, d)) * smoothstep(0.05, 0.15, r) * (1.0 - smoothstep(0.9, 1.3, r));
       } else if (k < 35.5) {                                          // strands hanging down, swaying, as long as the music
         float n = 30.0, x = q.x * n / asp + 0.0, i = floor(x), f = fract(x), hh = hsh(vec2(i, 6.0)), len = 0.4 + 0.8 * lev(hh) + 0.3 * hh, y = 1.0 - (uv.y * 0.5 + 0.5);
         float sw = 0.25 * sin(t * 0.8 + hh * 6.0) * y;
         return mix(cA, cB, y) * (1.0 - smoothstep(0.0, 0.1, abs(fract(x + sw) - 0.5))) * step(y, len) * (0.4 + 0.6 * hh);
       } else if (k < 36.5) {                                          // synapses: nodes joined by flickering lines
         vec2 g = q * 2.0, id = floor(g), f = fract(g); vec3 c = vec3(0.0);
         vec2 p0 = 0.5 + 0.35 * vec2(sin(t * 0.3 + hsh(id) * 6.0), cos(t * 0.27 + hsh(id + 3.0) * 6.0));
         c += mix(cA, cB, hsh(id)) * (1.0 - smoothstep(0.0, 0.05, length(f - p0))) * 1.5;
         for (int j = 0; j < 2; j++) { vec2 o = j == 0 ? vec2(1.0, 0.0) : vec2(0.0, 1.0), id2 = id + o, p1 = o + 0.5 + 0.35 * vec2(sin(t * 0.3 + hsh(id2) * 6.0), cos(t * 0.27 + hsh(id2 + 3.0) * 6.0));
           vec2 pa = f - p0, ba = p1 - p0; float hcl = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0), dd = length(pa - ba * hcl), fl = 0.5 + 0.5 * sin(t * 0.8 + hsh(id + o) * 6.28);   // (a slow pulse: it flickered four times a second)
           c += mix(cA, cB, 0.5) * (1.0 - smoothstep(0.0, 0.012, dd)) * (0.3 + fl * lev(hsh(id)) * 1.5); }
         return c;
       } else if (k < 37.5) {                                          // twisting bands, wound round the middle
         float s = sin(a * 2.0 + r * 6.0 * sin(t * 0.3) - t * 0.4);
         return mix(cA, cB, 0.5 + 0.5 * s) * smoothstep(0.6, 0.95, abs(s)) * (0.4 + 0.6 * lev(fract(r))) * smoothstep(0.05, 0.3, r);
       } else if (k < 38.5) {                                          // wavering bands across, like heat haze
         float y = q.y + 0.05 * sin(q.x * 3.0 + t) + 0.03 * sin(q.x * 7.0 - t * 1.3), i = floor(y * 8.0), f = fract(y * 8.0);
         return mix(cA, cB, fract(i * 0.37)) * smoothstep(0.2, 0.5, 0.5 - abs(f - 0.5)) * (0.15 + 0.7 * lev(fract(i * 0.13)));
       } else if (k < 39.5) {                                          // clouds drifting by
         float v = 0.0, amp = 0.5; vec2 p2 = q * 1.5 + vec2(t * 0.05, 0.0);
         for (int j = 0; j < 4; j++) { vec2 id = floor(p2), f = fract(p2), w = f * f * (3.0 - 2.0 * f);
           v += amp * mix(mix(hsh(id), hsh(id + vec2(1.0, 0.0)), w.x), mix(hsh(id + vec2(0.0, 1.0)), hsh(id + vec2(1.0, 1.0)), w.x), w.y); p2 *= 2.0; amp *= 0.5; }
         return mix(cA, cB, v) * smoothstep(0.45, 0.85, v) * (0.5 + 0.6 * e);
       } else if (k < 40.5) {                                          // seaweed swaying up from the bottom, light rippling over it
         float x = q.x * 6.0 + 0.3 * sin(t * 0.6 + q.y * 3.0) * (uv.y * 0.5 + 0.5 + 0.2), i = floor(x), f = fract(x), hh = hsh(vec2(i, 11.0)), tall = -0.3 + 0.8 * hh + 0.3 * lev(hh);
         float weed = (1.0 - smoothstep(0.05, 0.18, abs(f - 0.5))) * step(uv.y, tall), caus = pow(0.5 + 0.5 * sin(q.x * 9.0 + sin(q.y * 7.0 + t) * 2.0) * sin(q.y * 8.0 - t * 0.7), 6.0);
         return mix(cA, cB, hh) * weed * 0.8 + mix(cB, vec3(1.0), 0.5) * caus * 0.25;
       }
       return vec3(0.0);
     }
     void main() { t = tu; gl_FragColor = vec4(scene(SCENE, vec2(uv.x * asp, uv.y)) * amt, 1.0); }`;
  // a scene's own program: the rest of the scenes cut out of the code above, by its "k < n.5" steps
  function sceneSrc(n) {
    const from = SCENES_FS.indexOf("       if (k < 0.5) {"), to = SCENES_FS.indexOf("       return vec3(0.0);\n     }\n     void main()");
    const all = "\n" + SCENES_FS.slice(from, to), at = all.indexOf("if (k < " + n + ".5) {"), end = at < 0 ? -1 : all.indexOf("\n       }", at);
    const src = from < 0 || to < 0 || at < 0 || end < 0 ? SCENES_FS : SCENES_FS.slice(0, from) + "       {" + all.slice(all.indexOf("\n", at), end) + "\n       }\n" + SCENES_FS.slice(to);
    return src.replace("scene(SCENE,", "scene(" + n + ".0,");
  }
  const scenes = {};
  function sceneProg(n) {
    if (!scenes[n]) {
      const p = prog(SCENE_VS, sceneSrc(n)), u = scenes[n] = { prog: p, p: -1 };
      u.look = () => { if (u.lv !== undefined) return u; u.p = gl.getAttribLocation(p, "p"); for (const k of ["lv", "tu", "amt", "asp", "e", "cA", "cB"]) u[k] = gl.getUniformLocation(p, k); return u; };
    }
    return scenes[n];
  }
  // ---- the song's title and cover, as Flow's (2026-12-10, after WhiteCap's title animations): once each play, coming in
  // and going with one of six effects (0 fade, 1 rise, 2 zoom, 3 wipe, 4 pixels, 5 glitch); melt 1 gone .. 0 whole
  const pSong = prog(`attribute vec2 p; uniform vec4 box; uniform mediump float melt, fx; varying vec2 tc;
      void main() { tc = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); vec2 q = p;
        if (fx > 0.5 && fx < 1.5) q.y -= melt * 1.2; else if (fx > 1.5 && fx < 2.5) q *= 1.0 + melt * 2.0;
        gl_Position = vec4(box.xy + q * box.zw, 0.0, 1.0); }`,
    `#ifdef GL_FRAGMENT_PRECISION_HIGH
     precision highp float;
     #else
     precision mediump float;
     #endif
     uniform sampler2D tx; uniform mediump float melt, fx;   // (as the vertex shader has them: a uniform in both must match)
     uniform float tm; varying vec2 tc;
     float hsh(vec2 p) { vec3 r = fract(vec3(mod(p, 289.0).xyx) * 0.1031); r += dot(r, r.yzx + 33.33); return fract((r.x + r.y) * r.z); }
     void main() {
       vec2 c = tc; float a = 1.0 - melt, edge = 0.0;
       if (fx > 2.5 && fx < 3.5) { float d = c.x - (1.0 - melt); a = 1.0 - smoothstep(-0.04, 0.04, d); edge = (1.0 - smoothstep(0.0, 0.05, abs(d))) * step(0.001, melt) * step(melt, 0.999); }
       else if (fx > 3.5 && fx < 4.5) { float n = mix(160.0, 5.0, melt); c = (floor(c * n) + 0.5) / n; a = 1.0 - melt * melt; }
       else if (fx > 4.5 && fx < 5.5) { c.x += (hsh(vec2(floor(c.y * 18.0), floor(tm * 15.0))) - 0.5) * melt * 0.4; a = 1.0 - melt * 0.7; }
       vec4 col = texture2D(tx, c);
       if (fx > 4.5 && fx < 5.5) { col.r = texture2D(tx, c + vec2(melt * 0.06, 0.0)).r; col.b = texture2D(tx, c - vec2(melt * 0.06, 0.0)).b; }
       gl_FragColor = vec4(col.rgb + edge * col.a, col.a * a);
     }`);
  // the background, laid over the last frame partly see-through: the old lines fade into it
  const pBg = prog(`attribute vec2 p; varying vec2 uv; void main() { uv = p; gl_Position = vec4(p, 0.0, 1.0); }`,
    `precision mediump float; uniform vec3 c1, c2; uniform float fade, t; varying vec2 uv;
     void main() {
       float r = length(uv * vec2(1.0, 1.0)) + 0.08 * sin(atan(uv.y, uv.x) * 3.0 + t * 0.4);
       gl_FragColor = vec4(mix(c1, c2, clamp(r * 0.75, 0.0, 1.0)), fade);
     }`);
  const lp = { p: gl.getAttribLocation(pLine, "p"), c: gl.getAttribLocation(pLine, "c"), w: gl.getAttribLocation(pLine, "w") };
  for (const k of ["off", "wk", "ps", "dots"]) lp[k] = gl.getUniformLocation(pLine, k);
  const tp = { p: gl.getAttribLocation(pSong, "p") };
  for (const k of ["box", "melt", "fx", "tm", "tx"]) tp[k] = gl.getUniformLocation(pSong, k);
  const texture = (w, h) => {
    const x = make("Texture");
    gl.bindTexture(gl.TEXTURE_2D, x);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return x;
  };
  const lvTex = texture(32, 1), lvBytes = new Uint8Array(32 * 4), titleTex = texture(512, 256), artTex = texture(1, 1);
  const bp = { p: gl.getAttribLocation(pBg, "p"), c1: gl.getUniformLocation(pBg, "c1"), c2: gl.getUniformLocation(pBg, "c2"),
    fade: gl.getUniformLocation(pBg, "fade"), t: gl.getUniformLocation(pBg, "t") };

  const quad = make("Buffer");
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const vbuf = make("Buffer");
  const verts = new Float32Array(COLS * ROWS * 6);   // x, y, r, g, b, the music there
  // the grid's lines: along each row, and down each column
  const idx = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS - 1; c++) idx.push(r * COLS + c, r * COLS + c + 1);
  const nAcross = idx.length;                        // (the lines across, first: Across Only draws just them; Along Only the rest)
  for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS - 1; r++) idx.push(r * COLS + c, (r + 1) * COLS + c);
  const ibuf = make("Buffer");
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibuf);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
  const nIdx = idx.length;
  // (Fewer Lines: every other row and column)
  const idxF = [];
  for (let r = 0; r < ROWS; r += 2) for (let c = 0; c < COLS - 1; c++) idxF.push(r * COLS + c, r * COLS + c + 1);
  for (let c = 0; c < COLS; c += 2) for (let r = 0; r < ROWS - 1; r++) idxF.push(r * COLS + c, (r + 1) * COLS + c);
  const ibufF = make("Buffer");
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibufF);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idxF), gl.STATIC_DRAW);
  const nIdxF = idxF.length;

  // the shapes: (u across 0..1, v back 0..1, h the music 0..1) -> [x, y, z]
  const TAU = Math.PI * 2;
  const SHAPES = [
    (u, v, h) => [(u - 0.5) * 2.4, -0.35 + h * 0.9, (v - 0.5) * 2.6],                              // landscape
    (u, v, h) => { const a = u * TAU, r = 0.75 - h * 0.45; return [r * Math.cos(a), r * Math.sin(a), (v - 0.5) * 3.2]; },   // tunnel
    (u, v, h) => { const a = u * TAU, b = 0.04 + v * (Math.PI - 0.08), r = 0.7 + h * 0.4 * Math.sin(b);   // globe (closed top and bottom, 2026-11-09: the swell easing off to the poles, so they meet in a point)
      return [r * Math.sin(b) * Math.cos(a), r * Math.cos(b), r * Math.sin(b) * Math.sin(a)]; },
    (u, v, h) => { const x = (u - 0.5) * 2.4, y = h * 0.75 * Math.cos((u - 0.5) * 3), z = (v - 0.5) * 2.6, a = (v - 0.5) * 2.4;  // ribbon
      return [x, y * Math.cos(a) - z * Math.sin(a) * 0.2, y * Math.sin(a) + z * Math.cos(a)]; },
    (u, v, h) => { const a = u * TAU + v * 2.2, r = 0.15 + v * 1.05 + h * 0.15;                          // vortex
      return [r * Math.cos(a), -0.6 + (1 - v) * 0.5 + h * 0.7, r * Math.sin(a)]; },
    // Christmas (v, the music going back in time, runs down the tree, out from the middle of the
    // star and the snowflake, down the bauble and the bell, and along the candy cane)
    (u, v, h) => { const a = u * TAU, s = v * 4, f = s - Math.floor(s);                                   // tree: four tiers
      const r = (0.08 + 0.92 * v) * (0.45 + 0.55 * f) * 0.75 + h * 0.15;
      return [r * Math.cos(a), 1.2 - v * 2.4, r * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU - Math.PI / 2, k = (u * 5) % 1;                                    // star
      const r = (0.38 + 0.62 * Math.abs(1 - 2 * k)) * (1.05 - 0.3 * Math.abs(2 * v - 1)) + h * 0.15;
      return [r * Math.cos(a), -r * Math.sin(a), (v - 0.5) * 0.7]; },
    (u, v, h) => { const a = u * TAU;                                                                     // snowflake: six arms, with branches
      const r = v * (0.28 + 0.92 * Math.abs(Math.cos(3 * a)) ** 6) + 0.22 * Math.sin(Math.PI * v) * Math.abs(Math.cos(9 * a)) ** 4;
      return [r * 1.1 * Math.cos(a), r * 1.1 * Math.sin(a), h * 0.45 - 0.15]; },
    (u, v, h) => { const a = u * TAU;                                                                     // bauble, with its cap
      if (v < 0.1) return [0.17 * Math.cos(a), 0.78 + (0.1 - v) * 1.6, 0.17 * Math.sin(a)];
      const b = 0.16 + ((v - 0.1) / 0.9) * 0.84 * Math.PI, r = 0.72 + h * 0.3 + 0.04 * Math.cos(a * 8);
      return [r * Math.sin(b) * Math.cos(a), -0.05 + r * Math.cos(b), r * Math.sin(b) * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, rt = 0.13 + h * 0.14;                                              // candy cane: a tube with a hook
      let cx, cy, nx, ny;
      if (v < 0.6) { cx = -0.17; cy = -1 + (v / 0.6) * 1.5; nx = 1; ny = 0; }
      else { const th = ((v - 0.6) / 0.4) * Math.PI; cx = 0.18 - 0.35 * Math.cos(th); cy = 0.5 + 0.35 * Math.sin(th); nx = Math.cos(th); ny = -Math.sin(th); }
      return [cx + nx * Math.cos(a) * rt, cy + ny * Math.cos(a) * rt, Math.sin(a) * rt]; },
    (u, v, h) => { const a = u * TAU;                                                                     // bell
      const r = 0.16 + 0.5 * v ** 2.2 + (v > 0.85 ? (v - 0.85) * 1.6 : 0) + h * 0.22;
      return [r * Math.cos(a), 0.85 - v * 1.6, r * Math.sin(a)]; },
  ];
  // ---- a theme's picture raised on a panel, the music flowing down it: mask(x, y) 0..1 at x
  // -1..1 across, y 0.75..-0.75 down (worked out once for the mesh's points). Its 4th value:
  // how much brighter it's drawn there
  function relief(mask) {
    let m = null;
    return (u, v, h) => {
      if (!m) {
        m = new Float32Array(COLS * ROWS);
        for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) m[r * COLS + c] = mask((c / (COLS - 1)) * 2 - 1, (0.5 - r / (ROWS - 1)) * 1.5);
      }
      const q = m[Math.round(v * (ROWS - 1)) * COLS + Math.round(u * (COLS - 1))];
      return [(u - 0.5) * 2.5, (0.5 - v) * 1.9, 0.1 - 0.34 * q - h * 0.3, q];
    };
  }
  const inEll = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
  const onEll = (x, y, cx, cy, rx, ry, w) => Math.abs(Math.hypot((x - cx) / rx, (y - cy) / ry) - 1) * Math.min(rx, ry) <= w;
  const inPoly = (x, y, P) => {
    let inside = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const xi = P[i][0], yi = P[i][1], xj = P[j][0], yj = P[j][1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  const nearSeg = (x, y, ax, ay, bx, by, w) => {
    const dx = bx - ax, dy = by - ay, q = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(x - ax - q * dx, y - ay - q * dy) <= w;
  };
  const inHeart = (x, y, cx, cy, s) => { const X = (x - cx) / s, Y = (y - cy) / s + 0.1; return (X * X + Y * Y - 1) ** 3 - X * X * Y ** 3 <= 0; };
  // (the Majin M, traced from the user's picture 2026-11-09: two blades from the peaks to a point, a notch
  // between them, a hooked leg each side)
  const MAJIN_M = [[-0.46, 0.011], [-0.452, -0.061], [-0.426, -0.12], [-0.378, -0.141], [-0.332, -0.122], [-0.316, -0.061], [-0.316, 0.024], [-0.324, 0.13], [-0.346, 0.237], [-0.38, 0.335], [-0.293, 0.237], [-0.199, 0.117], [-0.106, -0.016], [0.0, -0.168], [0.106, -0.016], [0.199, 0.117], [0.293, 0.237], [0.38, 0.335], [0.346, 0.237], [0.324, 0.13], [0.316, 0.024], [0.316, -0.061], [0.332, -0.122], [0.378, -0.141], [0.426, -0.12], [0.452, -0.061], [0.46, 0.011], [0.5, -0.061], [0.489, -0.136], [0.447, -0.173], [0.372, -0.186], [0.298, -0.17], [0.253, -0.122], [0.242, -0.029], [0.242, 0.104], [0.239, 0.13], [0.16, -0.029], [0.08, -0.189], [0.0, -0.335], [-0.08, -0.189], [-0.16, -0.029], [-0.239, 0.13], [-0.242, 0.104], [-0.242, -0.029], [-0.253, -0.122], [-0.298, -0.17], [-0.372, -0.186], [-0.447, -0.173], [-0.489, -0.136], [-0.5, -0.061]].map(([x, y]) => [x * 1.25, y * 1.25 + 0.02]);
  // ---- solid things in the round. T: the time (seconds), for the ones that move of themselves
  let T = 0;
  // <dragon> ---- Shenron (StormAmp's own drawing, after the user's picture 2026-11-09): its body looping
  // in a figure of eight, the head in the middle turned to look out, its jaw opening and closing; four legs with
  // their claws spread, two long whiskers waving, antlers swept back, a spiky mane, spines along its back and a
  // paler belly, the tail tapering to a fin. One grid holds it all: columns 0-32 are the body's rings (rows 0-7 the
  // head, 8-35 the body), 35-41 the legs (six rows each) and 44-48 the whiskers and antlers. The columns and rows
  // between are hidden and sit on their neighbours, so no line joins one part to another. Worked out once a frame.
  const SHENRON = (() => {
    const N = COLS * ROWS, base = new Float32Array(N * 3), rad = new Float32Array(N * 3), qs = new Float32Array(N),
      vis = new Float32Array(N), hk = new Float32Array(N);
    let built = -1;
    const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
    const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
    const lerp = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    const set = (r, c, p, d, q, v, k) => {
      const i = r * COLS + c;
      base[i * 3] = p[0]; base[i * 3 + 1] = p[1]; base[i * 3 + 2] = p[2];
      rad[i * 3] = d[0]; rad[i * 3 + 1] = d[1]; rad[i * 3 + 2] = d[2]; qs[i] = q; vis[i] = v; hk[i] = k;
    };
    const hide = (r, c, fr, fc) => {      // (on that neighbour, swelling with the music as it does: no line between)
      const j = fr * COLS + fc;
      set(r, c, [base[j * 3], base[j * 3 + 1], base[j * 3 + 2]], [rad[j * 3], rad[j * 3 + 1], rad[j * 3 + 2]], 0, 0, hk[j]);
    };
    // the body's line: from behind the head up round the right, over the top, down the left, across behind the
    // head, round the bottom and up again, the tail ending low on the left; swaying
    const path = (s, T) => {
      const th = 0.12 + s * (TAU - 0.5);
      return [0.62 * Math.sin(2 * th) + 0.04 * Math.sin(T * 0.7 + th * 2), 0.98 * Math.sin(th) - 0.05,
        0.34 * Math.cos(th) + 0.08 * Math.sin(3 * th + T * 0.5)];
    };
    // the neck: from the back of the head (B, the head looking along d, its top hu) curving smoothly into the body's
    // line by s = SN, its rings turning from the head's way up to the body's (no twist, no jump)
    const SN = 0.15;
    let B = [0, 0, 0], d = [0, 0, 1], hu = [0, 1, 0];
    const herm = (u, p0, m0, p1, m1) => { const u2 = u * u, u3 = u2 * u;
      return [0, 1, 2].map((i) => (2 * u3 - 3 * u2 + 1) * p0[i] + (u3 - 2 * u2 + u) * m0[i] + (-2 * u3 + 3 * u2) * p1[i] + (u3 - u2) * m1[i]); };
    const spine = (s, T) => {
      if (s >= SN) return path(s, T);
      const p1 = path(SN, T), q = path(SN + 0.003, T), t1 = norm([q[0] - p1[0], q[1] - p1[1], q[2] - p1[2]]);
      const len = 1.3 * Math.hypot(p1[0] - B[0], p1[1] - B[1], p1[2] - B[2]);
      return herm(Math.max(0, s) / SN, B, mul(d, -len), p1, mul(t1, len));
    };
    // its rings' way up, carried along the body from the head's without rolling (no twists anywhere): worked out
    // at FS steps once a frame (carry), then read between them (frame)
    const FS = 240, fP = [], fT = [], fU = [];
    const carry = (T) => {
      for (let k = 0; k <= FS; k++) {
        const s = k / FS, p = spine(s, T), a = spine(s - 0.002, T), b = spine(s + 0.002, T), t = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
        const prev = k ? fU[k - 1] : hu;
        fP[k] = p; fT[k] = t; fU[k] = norm(add(prev, t, -dot(prev, t)));
      }
    };
    const frame = (s) => {            // (where the body is, its way along, its back's and side's ways, and across in the picture)
      const x = Math.min(1, Math.max(0, s)) * FS, k = Math.min(FS - 1, Math.floor(x)), f = x - k;
      const p = lerp(fP[k], fP[k + 1], f), t = norm(lerp(fT[k], fT[k + 1], f));
      let up = lerp(fU[k], fU[k + 1], f); up = norm(add(up, t, -dot(up, t)));
      return { p, t, n: norm(cross(t, [0, 0, 1])), up, side: cross(t, up) };
    };
    function build(T) {
      // ---- the head (rows 0-7: the snout's tip to the back of the head), turned out and a little down
      B = add(path(0, T), [0, 0.18, 0.22]); d = norm([-0.66 + 0.07 * Math.sin(T * 0.6), -0.13, 0.75]);
      const L = 0.62, hs = norm(cross(d, [0, 1, 0])), open = 0.5 + 0.5 * Math.sin(T * 1.3);
      hu = cross(hs, d);
      carry(T);
      const along = (k) => add(B, d, L * (1 - k));
      for (let r = 0; r < 8; r++) {
        const k = r / 7, cen = along(k);
        const w = [0.066, 0.135, 0.128, 0.154, 0.2, 0.224, 0.205, 0.164][r];
        const hh = [0.048, 0.079, 0.078, 0.092, 0.139, 0.163, 0.155, 0.15][r];
        for (let c = 0; c <= 32; c++) {
          const an = (c / 32) * TAU, ca = Math.cos(an), sa = Math.sin(an), sd = Math.abs(sa);
          let h2 = hh, q = 0.2, off = [0, 0, 0];
          if (k > 0.8 && ca > -0.4) { h2 += (c % 2 ? 0.02 : 0.16) * (k - 0.8) / 0.2; q = 0.7; }                     // (the mane begins)
          if (k > 0.45 && k < 0.75 && ca > 0.3 && sd > 0.35) h2 += 0.07 * Math.sin(((k - 0.45) / 0.3) * Math.PI);   // brows
          if (Math.abs(k - 0.6) < 0.09 && ca > 0.05 && ca < 0.6 && sd > 0.6) q = 1;                              // eyes
          if (k < 0.12 && ca > 0.55) { h2 += 0.015; q = 0.7; }                                                     // nostrils
          if (ca < -0.15 && k < 0.72) {                                                                             // the jaw, opening
            const dr = ((0.72 - k) / 0.72) * (0.085 + 0.105 * open);
            off = add(mul(hu, -dr), d, -dr * 0.3);
            if (ca > -0.55) { h2 += r % 2 ? 0.036 : 0; q = r % 2 ? 1 : 0.56; }                                      // (its teeth)
          } else if (ca > -0.15 && ca < 0.1 && k < 0.6) q = 0.9;
          set(r, c, add(add(add(cen, hu, ca * h2), hs, -sa * w), off), [0, 0, 0], q, 1, 0);
        }
      }
      // ---- the body (rows 8-35), the mane round its neck
      for (let r = 8; r < ROWS; r++) {
        const s = (r - 8) / (ROWS - 9), f = frame(s);
        for (let c = 0; c <= 32; c++) {
          const an = (c / 32) * TAU, ca = Math.cos(an), sa = Math.sin(an);
          let rr = 0.13 * (1 - 0.8 * s ** 1.4) + 0.02, q = 0.15, light = 0.72;
          if (s < 0.12 && ca > -0.4) { rr += (c % 2 ? 0.03 : 0.17) * (1 - s / 0.12); q = 0.7; }                       // the mane
          else if (ca > 0.85) { rr += 0.05 * Math.max(0, Math.sin(s * 70)) * (1 - 0.6 * s); q = 0.65; }           // spines
          else if (ca < -0.6) { q = r % 2 ? 0.67 : 0.37; light = r % 2 ? 0.95 : 0.71; }                            // the belly plates
          if (s > 0.93 && Math.abs(sa) > 0.7) rr += (0.12 * (s - 0.93)) / 0.07;                                    // the tail's fin
          set(r, c, f.p, add(mul(f.up, ca * rr), f.side, sa * rr), q, light, 0.22);
        }
      }
      // ---- the legs (columns 35-41: rows 0-5, 8-13, 16-21, 24-29), each with three claws spread
      [[0.19, 1], [0.27, -1], [0.6, 1], [0.7, -1]].forEach(([s, sg], i) => {
        const f = frame(s), wave = 0.06 * Math.sin(T * 1.2 + i * 1.7);
        const out = norm(add(add(mul(f.n, sg), [0, 0, 1], 0.35), f.t, wave));
        const R = f.p, E = add(add(R, out, 0.2), f.t, 0.06), fore = norm(add(out, f.t, 0.8)), W = add(E, fore, 0.15), H = add(W, fore, 0.07);
        const pts = [R, lerp(R, E, 0.5), E, lerp(E, W, 0.5), W, H], radii = [0.08, 0.062, 0.047, 0.04, 0.034];
        const upper = norm([E[0] - R[0], E[1] - R[1], E[2] - R[2]]);
        for (let j = 0; j < 6; j++) {
          const a = j < 2 ? upper : fore;
          let p1 = cross(a, [0, 0, 1]); if (Math.hypot(p1[0], p1[1], p1[2]) < 0.1) p1 = cross(a, [1, 0, 0]);
          p1 = norm(p1); const p2 = cross(a, p1);
          for (let m = 0; m <= 6; m++) {
            const an = (m / 6) * TAU, rr = j < 5 ? radii[j] : m % 2 ? 0.022 : 0.08;
            const at = j === 5 && m % 2 === 0 ? add(pts[j], a, 0.04) : pts[j];
            set(i * 8 + j, 35 + m, at, add(mul(p1, Math.cos(an) * rr), p2, Math.sin(an) * rr), j === 5 ? 1 : 0.5, 1, 0);
          }
        }
      });
      // ---- the whiskers (columns 44-48, rows 0-9 and 12-21) and antlers (rows 24-28 and 31-35)
      [1, -1].forEach((sg, i) => {
        const S0 = add(add(along(0.12), hs, 0.1 * sg), hu, 0.03);
        for (let j = 0; j < 10; j++) {
          // (an arc from the snout up over and out, curling down at its end; swaying)
          const f = j / 9, spread = 0.59 * f, curl = Math.sin(Math.PI * f) * 0.24 - 0.17 * f;
          const p = add(add(add(S0, hs, sg * spread), hu, curl + 0.05 * f * Math.sin(T * 1.5 + f * 4 + i)), d, -0.08 * f);
          for (let m = 0; m < 5; m++) set(i * 12 + j, 44 + m, add(p, hu, (m - 2) * 0.009 * (1 - 0.8 * f)), [0, 0, 0], 0.78, 0.72, 0);
        }
        const A0 = add(add(along(0.78), hu, 0.16), hs, 0.09 * sg);
        for (let j = 0; j < 5; j++) {
          const f = j / 4, p = add(add(add(A0, hu, 0.39 * f), d, -0.42 * f), hs, sg * 0.19 * f);
          for (let m = 0; m < 5; m++) {
            const fork = m >= 3 && f > 0.4 ? (f - 0.4) / 0.6 : 0;           // (a tine branching up from the beam)
            set(24 + i * 7 + j, 44 + m, add(add(add(p, hs, sg * (m - 2) * 0.02), hu, 0.2 * fork), d, 0.14 * fork), [0, 0, 0], 1, 1, 0);
          }
        }
      });
      // ---- what's hidden: rows between the parts, sitting on their neighbours; the unused rows; the columns between
      for (let c = 35; c <= 41; c++) {
        for (const g of [6, 14, 22]) { hide(g, c, g - 1, c); hide(g + 1, c, g + 2, c); }
        for (let r = 30; r < ROWS; r++) hide(r, c, 29, c);
      }
      for (let c = 44; c <= 48; c++) { hide(10, c, 9, c); hide(11, c, 12, c); hide(22, c, 21, c); hide(23, c, 24, c); hide(29, c, 28, c); hide(30, c, 31, c); }
      for (let r = 0; r < ROWS; r++) { hide(r, 33, r, 32); hide(r, 34, r, 35); hide(r, 42, r, 41); hide(r, 43, r, 44); }
    }
    const shape = (u, v, h) => {
      if (built !== T) { built = T; build(T); }
      const i = Math.round(v * (ROWS - 1)) * COLS + Math.round(u * (COLS - 1)), k = 1 + hk[i] * h;
      return [base[i * 3] + rad[i * 3] * k, base[i * 3 + 1] + rad[i * 3 + 1] * k, -base[i * 3 + 2] - rad[i * 3 + 2] * k, qs[i], vis[i]];
    };
    shape.cam = (t) => ({ yaw: 0.18 * Math.sin(t * 0.24), pitch: -0.06 + 0.04 * Math.sin(t * 0.3),
      roll: 0.035 * Math.sin(t * 0.21), dist: 3.05, tx: 0, ty: 0, tz: 0 });
    return shape;
  })();
  // </dragon>
  // <bomb> ---- the spirit bomb (StormAmp's own drawing, after the user's picture 2026-11-09): a great orb,
  // solid (its far side hidden, its rim glowing), turning slowly, and little orbs of energy drifting in from all
  // round, drawn slowly into it and taken in. Calm, like the halo ring: its own camera, slow and always moving,
  // the music only stirring it a little. One grid: the orb is columns 0-32, rows 0-23; the little orbs are 4x3
  // patches, each a little round ball (7 rows round it, the 7th the 1st again; 5 columns pole to pole), seven
  // below the orb (rows 27-33) and six down the right (columns 35-46, rows 0-24); two hidden rows or columns
  // between each. The points between are hidden, each sitting on a shown neighbour so no line
  // joins two parts. Worked out once a frame.
  const SPIRIT_BOMB = (() => {
    const N = COLS * ROWS, base = new Float32Array(N * 3), rad = new Float32Array(N * 3), qs = new Float32Array(N),
      vis = new Uint8Array(N), fade = new Float32Array(N), hk = new Float32Array(N);
    let built = -1;
    const set = (r, c, p, d, q, k, f) => {
      const i = r * COLS + c;
      base[i * 3] = p[0]; base[i * 3 + 1] = p[1]; base[i * 3 + 2] = p[2];
      rad[i * 3] = d[0]; rad[i * 3 + 1] = d[1]; rad[i * 3 + 2] = d[2]; qs[i] = q; vis[i] = 1; hk[i] = k; fade[i] = f;
    };
    const CY = 0.1, R = 0.5;                             // (the orb's middle, and its size)
    const patches = [];                                  // [first row, first column] of each little orb
    for (const c of [0, 7, 14, 21, 28, 35, 42]) patches.push([27, c]);
    for (const r of [0, 9, 18]) for (const c of [35, 42]) patches.push([r, c]);
    // its camera: slowly round it (a turn in 4 minutes), a little below, looking up at the orb and the rising energy,
    // drifting nearer and back
    const cam = (t) => ({ yaw: (t * TAU) / 240 + 0.1 * Math.sin(t * 0.05), pitch: 0.2 + 0.08 * Math.sin((t * TAU) / 70),
      roll: 0.04 * Math.sin(t * 0.041), dist: 3.0 + 0.3 * Math.sin((t * TAU) / 90), tx: 0, ty: CY, tz: 0 });
    const ss = (a, b, x) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
    function build(T) {
      vis.fill(0);
      const C = cam(T), cp = Math.cos(C.pitch), sp = Math.sin(C.pitch), cy = Math.cos(C.yaw), sy = Math.sin(C.yaw);
      const eye = [C.tx - C.dist * cp * sy, C.ty - C.dist * sp, C.tz - C.dist * cp * cy];   // (where it's seen from)
      // ---- the orb (rows 0-23: pole to pole): the side facing the eye shown, fading at the rim (brightest there),
      // the far side hidden; perfectly round, whatever the music
      for (let r = 0; r < 24; r++) {
        const b = (r / 23) * Math.PI;
        for (let c = 0; c <= 32; c++) {
          const a = (c / 32) * TAU + T * 0.05, sx = Math.sin(b) * Math.cos(a), sy2 = Math.cos(b), sz = Math.sin(b) * Math.sin(a);
          const rr = R;                                  // (perfectly round: no ripple, not swelling with the music)
          const px = sx * R, py = CY + sy2 * R, pz = sz * R, ex = eye[0] - px, ey = eye[1] - py, ez = eye[2] - pz;
          const fc = (sx * ex + sy2 * ey + sz * ez) / (Math.hypot(ex, ey, ez) || 1);    // (1: facing the eye; 0: the rim)
          set(r, c, [0, CY, 0], [sx * rr, sy2 * rr, sz * rr], 0.5 + 0.7 * (1 - Math.max(0, fc)), 0, ss(-0.12, 0.15, fc));
        }
      }
      // ---- the little orbs: each drifting in from somewhere all round to the orb, slowly (half a minute or so
      // each), easing in as it nears, shrinking as it's taken in, then starting again (each at its own time); hidden
      // while the orb is in front of it
      patches.forEach(([r0, c0], i) => {
        const f = (T * (0.06 + 0.012 * Math.sin(i * 2.3)) + i * 0.618) % 1;
        // (from all round: each its own direction, spread evenly over a sphere, coming straight in, drawn faster as
        // it nears, from well out to just inside the orb's surface; a comet's tail behind it, pointing back the way
        // it came, so it's plain where it's heading)
        const ny = 1 - (2 * (i + 0.5)) / patches.length, dr = Math.sqrt(1 - ny * ny), da = i * 2.39996;
        const out = [dr * Math.cos(da), ny, dr * Math.sin(da)];                 // (from the orb's middle out to it)
        const g = f * f, far = 1.35 + 0.35 * Math.abs(Math.sin(i * 3.7)), d = far + (R * 0.95 - far) * g;
        const p = [d * out[0], CY + d * out[1], d * out[2]];
        const s = 0.05 * (1 - 0.75 * Math.max(0, (f - 0.8) / 0.2)) * Math.min(1, f / 0.06);   // (grows in at the start, shrinks as it's taken in)
        // (two directions square to its path, for the ball round it)
        const e1 = Math.abs(out[1]) < 0.9 ? [out[2], 0, -out[0]] : [0, -out[2], out[1]], l1 = Math.hypot(e1[0], e1[1], e1[2]);
        e1[0] /= l1; e1[1] /= l1; e1[2] /= l1;
        const e2 = [out[1] * e1[2] - out[2] * e1[1], out[2] * e1[0] - out[0] * e1[2], out[0] * e1[1] - out[1] * e1[0]];
        const tail = 1 + 2.6 * Math.min(1, g * 3 + 0.3);                 // (the tail longer as it speeds up)
        // (behind the orb? the line from the eye to it passing through the orb first)
        const dx = p[0] - eye[0], dy = p[1] - eye[1], dz = p[2] - eye[2], L = Math.hypot(dx, dy, dz);
        const ox = eye[0], oy = eye[1] - CY, oz = eye[2], tc = -(ox * dx + oy * dy + oz * dz) / L;
        const miss = Math.sqrt(Math.max(0, ox * ox + oy * oy + oz * oz - tc * tc));
        const hid = tc > 0 && tc < L - 0.02 ? ss(R * 0.85, R * 1.02, miss) : 1;
        for (let j = 0; j < 5; j++) for (let m = 0; m < 7; m++) {           // (j: its front, facing the orb, to the tail's tip; m: round)
          const th = (j / 4) * Math.PI, an = (m / 6) * TAU + T * 0.3 + i, w = Math.sin(th) * s * (j === 3 ? 0.75 : 1);
          const ax = -Math.cos(th) * s * (j > 2 ? tail : 1), ca = Math.cos(an) * w, sa = Math.sin(an) * w;   // (ax: along the way out)
          set(r0 + m, c0 + j, p, [out[0] * ax + e1[0] * ca + e2[0] * sa, out[1] * ax + e1[1] * ca + e2[1] * sa, out[2] * ax + e1[2] * ca + e2[2] * sa],
            j > 2 ? 0.5 : 1, 0.3, hid * (j === 4 ? 0.15 : j === 3 ? 0.6 : 1));
        }
      });
      // ---- what's hidden sits on a shown neighbour (in its row, then its column), so the lines to it have no length
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        const i = r * COLS + c;
        if (vis[i]) continue;
        for (const [dr, dc] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
          const rr = r + dr, cc = c + dc, j = rr * COLS + cc;
          if (rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS || vis[j] !== 1) continue;
          for (let x = 0; x < 3; x++) { base[i * 3 + x] = base[j * 3 + x]; rad[i * 3 + x] = rad[j * 3 + x]; }
          hk[i] = hk[j]; vis[i] = 2;                          // (2: hidden, placed; its swelling with the music, the same)
          break;
        }
      }
    }
    const shape = (u, v, h) => {
      if (built !== T) { built = T; build(T); }
      const i = Math.round(v * (ROWS - 1)) * COLS + Math.round(u * (COLS - 1)), k = 1 + hk[i] * h;
      return [base[i * 3] + rad[i * 3] * k, base[i * 3 + 1] + rad[i * 3 + 1] * k, base[i * 3 + 2] + rad[i * 3 + 2] * k, qs[i], vis[i] === 1 ? fade[i] : 0];
    };
    shape.cam = cam;
    return shape;
  })();
  // </bomb>
  // a flat picture (mask(x, y) > 0 inside) as a solid's front, in the round: sampled column by column (each column from
  // the picture's top to its bottom there, all 36 rows: twice the slab's detail), rounded off at its edges (bevel),
  // depth thick, its lower values sunk in (lift); where a column crosses a gap (between horns, through an eye), its
  // points sit on the nearest of the picture, unseen; a point far from its neighbour across, unseen too. Its own
  // camera, in front of it, swaying. Once
  function plate(mask, depth, bevel, lift) {
    let P = null;
    function build() {
      const N = 240, M = 200, ins = new Uint8Array(N * M), val = new Float32Array(N * M);
      const gx = (i) => -1 + ((i + 0.5) / N) * 2, gy = (j) => 0.85 - ((j + 0.5) / M) * 1.7;
      let i0 = N, i1 = 0;
      for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) { const q = mask(gx(i), gy(j)); if (q > 0) { ins[j * N + i] = 1; val[j * N + i] = q; i0 = Math.min(i0, i); i1 = Math.max(i1, i); } }
      const ex = [], ey = [];
      for (let j = 1; j < M - 1; j++) for (let i = 1; i < N - 1; i++)
        if (ins[j * N + i] && (!ins[j * N + i - 1] || !ins[j * N + i + 1] || !ins[(j - 1) * N + i] || !ins[(j + 1) * N + i])) { ex.push(gx(i)); ey.push(gy(j)); }
      P = new Float32Array(COLS * ROWS * 5);
      const gapC = new Uint8Array(COLS);
      for (let c = 0; c < COLS; c++) {
        const i = Math.round(i0 + 1 + (c / (COLS - 1)) * (i1 - i0 - 2));
        let top = -1, bot = -1;
        for (let j = 0; j < M; j++) if (ins[j * N + i]) { if (top < 0) top = j; bot = j; }
        for (let r = 0; r < ROWS; r++) {
          let j = Math.round(top + ((bot - top) * r) / (ROWS - 1)), shown = 1;
          if (!ins[j * N + i]) { shown = 0; gapC[c] = 1; for (let k = 1; k < M; k++) { if (j - k >= 0 && ins[(j - k) * N + i]) { j -= k; break; } if (j + k < M && ins[(j + k) * N + i]) { j += k; break; } } }
          const x = gx(i), y = gy(j), v = val[j * N + i];
          let best = 1e9; for (let e = 0; e < ex.length; e++) best = Math.min(best, (ex[e] - x) ** 2 + (ey[e] - y) ** 2);
          const f = Math.min(1, Math.sqrt(best) / bevel), z = -depth * Math.sqrt(f * (2 - f)) * (lift ? 1 - lift * (1 - v) : 1);
          const o = (r * COLS + c) * 5; P[o] = x; P[o + 1] = y; P[o + 2] = z; P[o + 3] = v * (0.45 + 0.55 * f); P[o + 4] = shown;
        }
      }
      for (let r = 0; r < ROWS; r++) for (let c = 0; c + 1 < COLS; c++) {
        const a = (r * COLS + c) * 5, b = a + 5;
        if (Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1]) > 0.12) { if (gapC[c] || !gapC[c + 1]) P[a + 4] = 0; if (gapC[c + 1] || !gapC[c]) P[b + 4] = 0; }
      }
    }
    const shape = (u, v, h) => {
      if (!P) build();
      const o = (Math.round(v * (ROWS - 1)) * COLS + Math.round(u * (COLS - 1))) * 5;
      return [P[o] * 1.1, P[o + 1] * 1.1, P[o + 2] * (1 + 0.8 * h), P[o + 3], P[o + 4]];
    };
    shape.cam = (t) => ({ yaw: 0.55 * Math.sin((t * TAU) / 40), pitch: 0.06 + 0.1 * Math.sin((t * TAU) / 56),
      roll: 0.03 * Math.sin(t * 0.07), dist: 3.0 + 0.2 * Math.sin((t * TAU) / 80), tx: 0, ty: 0, tz: 0 });
    return shape;
  }
  // a flat picture (mask(x, y) > 0 inside, as relief's) made a solid slab: its front on the grid's front half, its back
  // on the back half, the edges between bevelled round (depth thick; the music thickening it). The grid's fitted round
  // the picture; its points outside it drawn in to the nearest edge and faint (so the webs between parts hardly show)
  function slab(mask, depth, bevel, still, lift) {    // (still: not thickening with the music; lift: its lower values sunk in, by so much (eyes, a mouth))
    let P = null;
    function build() {
      const N = 150, M = 112, ins = new Uint8Array(N * M), val = new Float32Array(N * M);
      const gx = (i) => -1 + ((i + 0.5) / N) * 2, gy = (j) => -0.75 + ((j + 0.5) / M) * 1.5;
      let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
      for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) {
        const q = mask(gx(i), gy(j));
        if (q > 0) { ins[j * N + i] = 1; val[j * N + i] = q; x0 = Math.min(x0, gx(i)); x1 = Math.max(x1, gx(i)); y0 = Math.min(y0, gy(j)); y1 = Math.max(y1, gy(j)); }
      }
      const ex = [], ey = [];
      for (let j = 0; j < M; j++) for (let i = 0; i < N; i++)
        if (ins[j * N + i] && (i === 0 || j === 0 || i === N - 1 || j === M - 1 || !ins[j * N + i - 1] || !ins[j * N + i + 1] || !ins[(j - 1) * N + i] || !ins[(j + 1) * N + i])) { ex.push(gx(i)); ey.push(gy(j)); }
      const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, S = Math.min(2.1 / (x1 - x0 + 0.1), 1.55 / (y1 - y0 + 0.1)), pad = 0.02, half = ROWS / 2;
      P = new Float32Array(COLS * ROWS * 5);
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        const k = r < half ? r : ROWS - 1 - r, side = r < half ? 1 : -1;
        let x = x0 - pad + (c / (COLS - 1)) * (x1 - x0 + 2 * pad), y = y1 + pad - (k / (half - 1)) * (y1 - y0 + 2 * pad);
        const i = Math.max(0, Math.min(N - 1, Math.floor(((x + 1) / 2) * N))), j = Math.max(0, Math.min(M - 1, Math.floor(((y + 0.75) / 1.5) * M)));
        let best = 1e9, bi = 0;
        for (let e = 0; e < ex.length; e++) { const d = (ex[e] - x) ** 2 + (ey[e] - y) ** 2; if (d < best) { best = d; bi = e; } }
        let z = 0, q = 0.55, vis = 1;
        if (ins[j * N + i]) { const f = Math.min(1, Math.sqrt(best) / bevel); z = depth * Math.sqrt(f * (2 - f)) * (lift ? 1 - lift * (1 - val[j * N + i]) : 1); q = val[j * N + i] * (0.45 + 0.55 * f); }
        else { x = ex[bi]; y = ey[bi]; vis = 0.2; }
        const o = (r * COLS + c) * 5;
        P[o] = (x - mx) * S; P[o + 1] = (y - my) * S; P[o + 2] = z * side * S; P[o + 3] = q; P[o + 4] = vis;
      }
    }
    return (u, v, h) => {
      if (!P) build();
      const o = (Math.round(v * (ROWS - 1)) * COLS + Math.round(u * (COLS - 1))) * 5;
      return [P[o], P[o + 1], P[o + 2] * (still ? 1 : 1 + 0.9 * h), P[o + 3], P[o + 4]];
    };
  }
  // Majora's Mask (Zelda; StormAmp's own drawing, measured off the user's picture 2026-11-09): a heart-shaped face,
  // two horns straight up from its top lobes and four down each side, angled more steeply towards the chin, each
  // standing just clear of the face; two big round staring eyes in their sockets; the markings: a band of shapes
  // across the top, the lines down the nose, a point over the chin, rows of dots. All as the picture's pixels
  // (1200 x 1039), the right half, mirrored for the left. majoraFace(): the face's outline; majoraHorns(spike):
  // each horn, a closed triangle (spike: how long, 1 as drawn); majoraLines(): the sockets and markings
  const MJ = ([x, y]) => [(x - 600) * 0.00108, -(y - 560) * 0.00108];
  const MJ_FACE_R = [[600, 292], [650, 262], [720, 240], [800, 232], [870, 245], [930, 285], [970, 345], [990, 420], [992, 500],
    [978, 580], [950, 660], [905, 740], [840, 810], [760, 862], [680, 902], [600, 936]];
  const MJ_HORN_R = [[[812, 242], [828, 8]], [[962, 585], [1192, 635]], [[902, 695], [1112, 785]], [[832, 785], [1000, 915]], [[738, 855], [835, 1028]]];   // (each: where it leaves the face, its tip)
  const mjBoth = (pts) => [pts, pts.map(([x, y]) => [1200 - x, y])];
  const majoraFace = () => MJ_FACE_R.concat(MJ_FACE_R.slice(0, -1).reverse().map(([x, y]) => [1200 - x, y]).slice(0, -1)).concat([MJ_FACE_R[0]]).map(MJ);
  const majoraHorns = (spike) => {
    const out = [];
    for (const s of [1, -1]) for (const [b, tp] of MJ_HORN_R) {
      const B = MJ([600 + s * (b[0] - 600), b[1]]), T = MJ([600 + s * (tp[0] - 600), tp[1]]);
      const dx = T[0] - B[0], dy = T[1] - B[1], l = Math.hypot(dx, dy), d = [dx / l, dy / l], n = [-d[1], d[0]], gap = 0.022, wb = 0.045;
      const c = [B[0] + d[0] * gap, B[1] + d[1] * gap], L = (l - gap) * spike;
      const b0 = [c[0] + n[0] * wb, c[1] + n[1] * wb], b1 = [c[0] - n[0] * wb, c[1] - n[1] * wb];
      out.push([b0, [c[0] + d[0] * L, c[1] + d[1] * L], b1, b0]);
    }
    return out;
  };
  const MJ_SOCKET_R = [[655, 378], [790, 362], [915, 372], [935, 450], [925, 560], [895, 625], [800, 652], [700, 655], [655, 640], [645, 560], [648, 450], [655, 378]];
  const MJ_RED_R = [[600, 400], [640, 360], [935, 352], [955, 430], [945, 600], [905, 690], [830, 735], [760, 770], [700, 820], [655, 880], [600, 905]];
  const MJ_EYE = MJ([790, 530]);                                                                             // (the right eye's middle; the left's mirrored)
  const MAJ_FACE = majoraFace(), MAJ_HORNS = majoraHorns(1), MAJ_SOCKETS = mjBoth(MJ_SOCKET_R).map((p) => p.map(MJ));
  // <mask> ---- Majora's Mask in the round (2026-11-09; the user: always solid, 3D, in Waves): the face a thick heart,
  // its edge rounded, its front in rings in towards the middle, the eyes bulging out of their sunk sockets; each horn a
  // round cone standing just clear of it. One grid: the face is rows 0-15 (the front's rings 0-10 from the middle out,
  // its rounded edge 11, the back's rings 12-15 back in), round in columns 0-48; the horns are 9 columns each (7 round
  // and two between), five to a band, the upper five rows 18-24 and the lower five rows 27-33, base to tip; the rows and
  // columns between parts hidden, two deep, each sitting on its own side's shown neighbour so no line joins two parts. Once.
  const MAJORA_3D = (() => {
    const N = COLS * ROWS, base = new Float32Array(N * 3), rad = new Float32Array(N * 3), qs = new Float32Array(N),
      vis = new Uint8Array(N), hk = new Float32Array(N), nrm = new Float32Array(N * 3), seen = new Float32Array(N).fill(1), fd = new Float32Array(N).fill(1);
    const set = (r, c, p, d, q, k, n) => {
      const i = r * COLS + c;
      base[i * 3] = p[0]; base[i * 3 + 1] = p[1]; base[i * 3 + 2] = p[2];
      rad[i * 3] = d[0]; rad[i * 3 + 1] = d[1]; rad[i * 3 + 2] = d[2]; qs[i] = q; vis[i] = 1; hk[i] = k;
      if (n) { nrm[i * 3] = n[0]; nrm[i * 3 + 1] = n[1]; nrm[i * 3 + 2] = n[2]; } else nrm[i * 3 + 2] = -1;
    };
    let built = -1;
    const SC = 1.15, YC = 0.05, D = 0.085;                                   // (its size, its middle's height, half its thickness)
    const at = ([x, y]) => [x * SC, (y - YC) * SC];
    // the face's outline, 48 points evenly round it (column 48 back on column 0)
    const F = majoraFace(), len = [0];
    for (let i = 1; i < F.length; i++) len.push(len[i - 1] + Math.hypot(F[i][0] - F[i - 1][0], F[i][1] - F[i - 1][1]));
    const ring = [];
    for (let c = 0; c < 48; c++) {
      const L = (c / 48) * len[len.length - 1];
      let k = 1; while (len[k] < L) k++;
      const f = (L - len[k - 1]) / (len[k] - len[k - 1] || 1);
      ring.push([F[k - 1][0] + (F[k][0] - F[k - 1][0]) * f, F[k - 1][1] + (F[k][1] - F[k - 1][1]) * f]);
    }
    ring.push(ring[0]);
    const C0 = [0, -0.04];                                                   // (where the rings close in to)
    const out2 = (c) => { const a = ring[(c + 47) % 48], b = ring[(c + 1) % 48], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [dy / l, -dx / l]; };
    // ---- the face
    for (let r = 0; r < 16; r++) for (let c = 0; c <= 48; c++) {
      const R0 = ring[c], n2 = out2(c % 48);
      let s, z, q = 0.22, n, f = r <= 10 ? 0.5 : 0.35;
      if (r <= 10) { s = 0.06 + 0.94 * (r / 11); const e = Math.max(0, (s - 0.72) / 0.28); z = -D * Math.sqrt(Math.max(0, 1 - e * e)); n = [n2[0] * e, n2[1] * e, -1]; }
      else if (r === 11) { s = 1; z = 0; q = 0.8; n = [n2[0], n2[1], 0]; }
      else { s = [1, 0.66, 0.33, 0.05][r - 12]; z = D * 0.8; q = 0.3; n = [0, 0, 1]; }
      const x = C0[0] + (R0[0] - C0[0]) * s, y = C0[1] + (R0[1] - C0[1]) * s;
      if (r <= 10) {                                                         // (the front: the eyes, the sockets, the markings)
        let eye = 0;
        for (const sx of [1, -1]) {
          const d = Math.hypot(x - sx * MJ_EYE[0], y - MJ_EYE[1]);
          if (d < 0.13) { eye = Math.max(eye, 1 - d / 0.13); q = d < 0.035 ? 0.05 : d < 0.08 ? 1 : 0.7; f = d < 0.035 ? 0.08 : 1; }
        }
        if (eye > 0) z -= 0.1 * Math.sqrt(eye);                             // (the eyes bulging out)
        else if (MAJ_SOCKETS.some((p) => inPoly(x, y, p))) { z += 0.025; q = 0.06; f = 0.15; }   // (the sockets, sunk and dark)
        if (r === 10) { q = Math.max(q, 0.6); f = 0.8; }
      } else if (r === 11) f = 0.8;
      const p = at([x, y]);
      set(r, c, [0, 0, 0], [p[0], p[1], z * SC], q, 0.025, n); fd[r * COLS + c] = f;
    }
    // ---- the horns: round cones from just off the face out to their tips, longer with the music
    MAJ_HORNS.forEach((h, k) => {
      const r0 = k < 5 ? 18 : 27, c0 = (k % 5) * 9;
      const b = at([(h[0][0] + h[2][0]) / 2, (h[0][1] + h[2][1]) / 2]), tp = at(h[1]);
      const ax = [tp[0] - b[0], tp[1] - b[1]], al = Math.hypot(ax[0], ax[1]), u = [ax[0] / al, ax[1] / al], nn = [-u[1], u[0]], wb = 0.05;
      for (let m = 0; m < 7; m++) {
        const f = m / 6, rr = wb * (1 - f) ** 0.9 * (m === 0 ? 0.6 : 1);
        for (let j = 0; j < 7; j++) {
          const an = (j / 6) * TAU, cx = Math.cos(an) * rr, cz = Math.sin(an) * rr;
          set(r0 + m, c0 + j, [b[0], b[1], 0], [ax[0] * f + nn[0] * cx, ax[1] * f + nn[1] * cx, cz], m === 6 ? 1 : 0.45 + 0.4 * f, 0.35, [0, 0, -1]);
        }
      }
    });
    // ---- what's hidden sits on a shown neighbour, so the lines to it have no length
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const i = r * COLS + c;
      if (vis[i]) continue;
      for (const [dr, dc] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const rr = r + dr, cc = c + dc, j = rr * COLS + cc;
        if (rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS || vis[j] !== 1) continue;
        for (let x = 0; x < 3; x++) { base[i * 3 + x] = base[j * 3 + x]; rad[i * 3 + x] = rad[j * 3 + x]; }
        hk[i] = hk[j]; vis[i] = 2;
        break;
      }
    }
    // its camera: in front of it, swaying slowly side to side and a little up and down (never round to its back);
    // the face solid (its far side hidden)
    const cam = (t) => ({ yaw: 0.5 * Math.sin((t * TAU) / 40), pitch: 0.06 + 0.1 * Math.sin((t * TAU) / 55),
      roll: 0.04 * Math.sin(t * 0.07), dist: 2.9 + 0.2 * Math.sin((t * TAU) / 80), tx: 0, ty: 0, tz: 0 });
    const ss = (a0, a1, x) => { const k = Math.max(0, Math.min(1, (x - a0) / (a1 - a0))); return k * k * (3 - 2 * k); };
    function facing(T) {
      const C = cam(T), cp = Math.cos(C.pitch), sp = Math.sin(C.pitch), cy = Math.cos(C.yaw), sy = Math.sin(C.yaw);
      const eye = [C.tx - C.dist * cp * sy, C.ty - C.dist * sp, C.tz - C.dist * cp * cy];
      for (let r = 0; r < 16; r++) for (let c = 0; c <= 48; c++) {
        const i = r * COLS + c, px = rad[i * 3], py = rad[i * 3 + 1], pz = rad[i * 3 + 2];
        const ex = eye[0] - px, ey = eye[1] - py, ez = eye[2] - pz, l = Math.hypot(ex, ey, ez) || 1, nl = Math.hypot(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]) || 1;
        seen[i] = ss(-0.12, 0.15, (nrm[i * 3] * ex + nrm[i * 3 + 1] * ey + nrm[i * 3 + 2] * ez) / (l * nl));
      }
    }
    const shape = (u, v, h) => {
      if (built !== T) { built = T; facing(T); }
      const i = Math.round(v * (ROWS - 1)) * COLS + Math.round(u * (COLS - 1)), k = 1 + hk[i] * h;
      return [base[i * 3] + rad[i * 3] * k, base[i * 3 + 1] + rad[i * 3 + 1] * k, base[i * 3 + 2] + rad[i * 3 + 2] * k, qs[i], vis[i] === 1 ? seen[i] * fd[i] : 0];
    };
    shape.cam = cam;
    return shape;
  })();
  // </mask>
  // <shield> ---- the Hylian shield (Zelda; StormAmp's own drawing after the user's picture, 2026-11-09), solid, in the
  // round: a tall shield, the top rising to a point in the middle, straight sides curving in to a point below, curved
  // back; its rim raised, the three golden triangles raised in the middle, the two silver hooks round them, the bird
  // crest below, rivets and small triangles. Its outline and markings in the picture's pixels (1200 x 1460), shared
  // with Flow (HS_*). One grid: the front is rows 0-27 (top to bottom) by columns 0-48 (left to right), the back rows
  // 30-35; rows 28-29 hidden, each sitting on its own side, so no line joins front and back. Once.
  const HS = ([x, y]) => [(x - 600) * 0.00105, -(y - 720) * 0.00105];
  const hsTop = (x) => { const a = Math.abs(x - 600) / 600; return 12 + 323 * a + 35 * a * (1 - a); };      // (the top edge, px)
  const hsBot = (x) => { const a = Math.abs(x - 600) / 600; return a >= 1 ? 860 : 1440 - 580 * (0.25 * a + 0.75 * a ** 2.2); };   // (the lower edge, px)
  const HS_OUT = (() => { const p = []; for (let i = 0; i <= 24; i++) { const x = (i / 24) * 1200; p.push([x, hsTop(x)]); }
    for (let i = 24; i >= 0; i--) { const x = (i / 24) * 1200; p.push([x, hsBot(x)]); } p.push(p[0]); return p; })();
  const HS_TRI = [[[600, 385], [540, 505], [660, 505]], [[540, 505], [480, 625], [600, 625]], [[660, 505], [600, 625], [720, 625]]];
  const HS_HOOK = [[465, 352], [405, 352], [335, 470], [420, 472], [462, 560], [440, 632], [265, 632], [222, 575], [250, 392], [205, 392]];   // (the left hook; the right one mirrored)
  const HS_CREST = [                                                                                         // (the bird: its wings' feathers, its body, its legs; left half, mirrored)
    [[500, 760], [430, 712], [160, 680]], [[505, 790], [170, 770]], [[510, 815], [185, 860]], [[515, 840], [235, 955]],
    [[600, 705], [552, 768], [600, 800]], [[600, 845], [548, 930], [600, 1180]], [[560, 985], [515, 1060], [470, 1060]]];
  const HS_DOTS = [[85, 370], [1115, 370], [590, 1300]], HS_PIPS = [[[520, 80], [560, 80], [540, 120]], [[600, 50], [625, 95], [575, 95]], [[640, 80], [680, 80], [660, 120]]];
  const hsMir = (p) => p.map(([x, y]) => [1200 - x, y]);
  const segD = (x, y, p) => { let b = 1e9; for (let i = 1; i < p.length; i++) { const [ax, ay] = p[i - 1], [bx, by] = p[i], dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    b = Math.min(b, Math.hypot(x - ax - dx * t, y - ay - dy * t)); } return b; };
  // what's at a point of the shield (px): [how raised (0-1), how bright]
  const hsAt = (x, y) => {
    const edge = Math.min(x, 1200 - x, y - hsTop(x), (hsBot(x) - y) * 0.7);
    if (edge < 70) return [1, 0.95, edge];                                                                     // (the rim)
    if (HS_TRI.some((t) => inPoly(x, y, t.concat([t[0]])))) return [1, 1, edge];                              // (the golden triangles)
    if (segD(x, y, HS_HOOK) < 24 || segD(x, y, hsMir(HS_HOOK)) < 24) return [0.85, 0.85, edge];               // (the hooks)
    if (HS_DOTS.some(([a, b]) => Math.hypot(x - a, y - b) < 32) || HS_PIPS.some((t) => inPoly(x, y, t.concat([t[0]])))) return [0.7, 0.9, edge];
    if (HS_CREST.some((p) => segD(x, y, p) < 20 || segD(x, y, hsMir(p)) < 20)) return [0.3, 0.7, edge];        // (the crest, painted on)
    return [0, 0.15, edge];
  };
  const HYLIAN_SHIELD = (() => {
    const N = COLS * ROWS, base = new Float32Array(N * 3), qs = new Float32Array(N), vis = new Uint8Array(N), fd = new Float32Array(N),
      nz = new Float32Array(N), seen = new Float32Array(N).fill(1);
    let built = -1;
    const D = 0.05, LIFT = 0.06, BEND = 0.32;
    const put = (r, c, x, y, z, q, f, n) => { const i = r * COLS + c; base[i * 3] = x; base[i * 3 + 1] = y; base[i * 3 + 2] = z; qs[i] = q; fd[i] = f; nz[i] = n; vis[i] = 1; };
    for (let c = 0; c < COLS; c++) {
      const px = 4 + (c / (COLS - 1)) * 1192, t0 = hsTop(px), t1 = hsBot(px);
      for (let r = 0; r < 28; r++) {                                                                            // the front
        const py = t0 + (t1 - t0) * (r / 27), [lift, q, edge] = hsAt(px, py), e = Math.min(1, Math.max(0, edge) / 90);
        const [X, Y] = HS([px, py]);
        put(r, c, X, Y, -D * Math.sqrt(e * (2 - e)) - LIFT * lift + BEND * X * X, q, q, -1);
      }
      for (let r = 30; r < 36; r++) {                                                                           // the back
        const py = t0 + (t1 - t0) * ((r - 30) / 5), edge = Math.min(px, 1200 - px, py - t0, (t1 - py) * 0.7), e = Math.min(1, Math.max(0, edge) / 90);
        const [X, Y] = HS([px, py]);
        put(r, c, X, Y, D * Math.sqrt(e * (2 - e)) + BEND * X * X, 0.2, 0.35, 1);
      }
    }
    for (const r of [28, 29]) for (let c = 0; c < COLS; c++) {                                                  // (hidden: each on its own side)
      const i = r * COLS + c, j = (r === 28 ? 27 : 30) * COLS + c;
      for (let x = 0; x < 3; x++) base[i * 3 + x] = base[j * 3 + x];
      vis[i] = 2;
    }
    // its camera: in front of it, swaying slowly side to side and a little up and down (now and then round to show its
    // back), its far side hidden
    const cam = (t) => ({ yaw: 0.55 * Math.sin((t * TAU) / 44), pitch: 0.05 + 0.1 * Math.sin((t * TAU) / 60),
      roll: 0.04 * Math.sin(t * 0.06), dist: 3.0 + 0.2 * Math.sin((t * TAU) / 85), tx: 0, ty: 0, tz: 0 });
    const ss = (a0, a1, x) => { const k = Math.max(0, Math.min(1, (x - a0) / (a1 - a0))); return k * k * (3 - 2 * k); };
    function facing(T) {
      const C = cam(T), cp = Math.cos(C.pitch), cy = Math.cos(C.yaw);
      const ez = -C.dist * cp * cy;                                                                             // (the eye's side: in front when below 0)
      for (let i = 0; i < N; i++) seen[i] = ss(-0.15, 0.15, (nz[i] * (ez - base[i * 3 + 2])) / C.dist);
    }
    const shape = (u, v, h) => {
      if (built !== T) { built = T; facing(T); }
      const i = Math.round(v * (ROWS - 1)) * COLS + Math.round(u * (COLS - 1)), k = 1 + 0.03 * h;
      return [base[i * 3] * k, base[i * 3 + 1] * k, base[i * 3 + 2] * k, qs[i], vis[i] === 1 ? seen[i] * fd[i] : 0];
    };
    shape.cam = cam;
    return shape;
  })();
  // </shield>
  // <keaton> ---- the Keaton mask (Zelda), solid, in the round: its front taken from the user's model of it (an STL,
  // 2026-11-09; sampled once, on this grid: KEATON_P, five numbers a point: x, y, z, colour, how bright): columns across,
  // rows from each column's top down to its bottom; the eyes' ridges, the nose and the ears' dark tips bright
  const KEATON_P = [-0.489,0.774,0.204,1,1,-0.469,0.782,0.203,1,1,-0.449,0.751,0.197,1,1,-0.426,0.709,0.19,1,1,-0.406,0.674,0.185,0.3,0.4,-0.387,0.643,0.182,0.3,0.4,-0.367,0.608,0.178,0.3,0.4,-0.347,0.577,0.175,0.3,0.4,-0.324,0.539,0.172,0.3,0.4,-0.304,0.508,0.169,0.3,0.4,-0.285,0.477,0.165,0.3,0.4,-0.265,0.45,0.163,0.3,0.4,-0.245,0.427,0.163,0.3,0.4,-0.226,0.404,0.161,0.3,0.4,-0.202,0.392,0.164,0.3,0.4,-0.182,0.396,0.175,0.3,0.4,-0.163,0.392,0.169,0.3,0.4,-0.143,0.392,0.162,0.3,0.4,-0.124,0.396,0.16,0.3,0.4,-0.1,0.404,0.163,0.3,0.4,-0.08,0.407,0.163,0.3,0.4,-0.061,0.411,0.165,0.3,0.4,-0.041,0.415,0.169,0.3,0.4,-0.022,0.415,0.169,0.3,0.4,0.002,0.415,0.169,0.3,0.4,0.022,0.415,0.169,0.3,0.4,0.041,0.415,0.169,0.3,0.4,0.061,0.411,0.165,0.3,0.4,0.08,0.407,0.163,0.3,0.4,0.1,0.404,0.163,0.3,0.4,0.124,0.396,0.16,0.3,0.4,0.143,0.392,0.162,0.3,0.4,0.163,0.392,0.169,0.3,0.4,0.182,0.396,0.175,0.3,0.4,0.202,0.392,0.165,0.3,0.4,0.226,0.404,0.161,0.3,0.4,0.245,0.427,0.163,0.3,0.4,0.265,0.45,0.163,0.3,0.4,0.285,0.477,0.165,0.3,0.4,0.304,0.508,0.169,0.3,0.4,0.328,0.543,0.171,0.3,0.4,0.347,0.577,0.175,0.3,0.4,0.367,0.608,0.178,0.3,0.4,0.387,0.643,0.182,0.3,0.4,0.406,0.674,0.185,0.3,0.4,0.426,0.709,0.19,1,1,0.449,0.751,0.197,1,1,0.469,0.782,0.203,1,1,0.489,0.774,0.204,1,1,-0.489,0.738,0.199,1,1,-0.469,0.744,0.195,1,1,-0.449,0.713,0.188,1,1,-0.426,0.671,0.18,0.3,0.4,-0.406,0.637,0.175,0.3,0.4,-0.387,0.606,0.171,0.3,0.4,-0.367,0.572,0.167,0.3,0.4,-0.347,0.541,0.164,0.3,0.4,-0.324,0.503,0.159,0.3,0.4,-0.304,0.473,0.155,0.3,0.4,-0.285,0.442,0.151,0.3,0.4,-0.265,0.416,0.148,0.3,0.4,-0.245,0.393,0.146,0.3,0.4,-0.226,0.37,0.141,0.3,0.4,-0.202,0.358,0.139,0.3,0.4,-0.182,0.362,0.142,0.3,0.4,-0.163,0.358,0.134,0.3,0.4,-0.143,0.358,0.129,0.3,0.4,-0.124,0.361,0.127,0.3,0.4,-0.1,0.368,0.129,0.3,0.4,-0.08,0.372,0.129,0.3,0.4,-0.061,0.375,0.131,0.3,0.4,-0.041,0.379,0.133,0.3,0.4,-0.022,0.378,0.13,0.3,0.4,0.002,0.378,0.13,0.3,0.4,0.022,0.378,0.13,0.3,0.4,0.041,0.379,0.133,0.3,0.4,0.061,0.375,0.131,0.3,0.4,0.08,0.372,0.129,0.3,0.4,0.1,0.368,0.129,0.3,0.4,0.124,0.361,0.127,0.3,0.4,0.143,0.358,0.129,0.3,0.4,0.163,0.358,0.135,0.3,0.4,0.182,0.362,0.142,0.3,0.4,0.202,0.358,0.139,0.3,0.4,0.226,0.37,0.141,0.3,0.4,0.245,0.393,0.146,0.3,0.4,0.265,0.416,0.148,0.3,0.4,0.285,0.442,0.151,0.3,0.4,0.304,0.473,0.155,0.3,0.4,0.328,0.507,0.159,0.3,0.4,0.347,0.541,0.164,0.3,0.4,0.367,0.572,0.167,0.3,0.4,0.387,0.606,0.171,0.3,0.4,0.406,0.637,0.175,0.3,0.4,0.426,0.671,0.18,0.3,0.4,0.449,0.713,0.188,1,1,0.469,0.744,0.195,1,1,0.489,0.738,0.199,1,1,-0.489,0.701,0.195,1,1,-0.469,0.706,0.189,1,1,-0.449,0.676,0.181,0.3,0.4,-0.426,0.634,0.174,0.3,0.4,-0.406,0.6,0.168,0.3,0.4,-0.387,0.569,0.164,0.3,0.4,-0.367,0.535,0.158,0.3,0.4,-0.347,0.505,0.154,0.3,0.4,-0.324,0.468,0.15,0.3,0.4,-0.304,0.438,0.145,0.3,0.4,-0.285,0.408,0.14,0.3,0.4,-0.265,0.382,0.136,0.3,0.4,-0.245,0.359,0.134,0.3,0.4,-0.226,0.337,0.127,0.3,0.4,-0.202,0.325,0.121,0.3,0.4,-0.182,0.328,0.117,0.3,0.4,-0.163,0.324,0.109,0.3,0.4,-0.143,0.323,0.104,0.3,0.4,-0.124,0.326,0.102,0.3,0.4,-0.1,0.333,0.104,0.3,0.4,-0.08,0.336,0.101,0.3,0.4,-0.061,0.339,0.103,0.3,0.4,-0.041,0.342,0.104,0.3,0.4,-0.022,0.342,0.104,0.3,0.4,0.002,0.341,0.104,0.3,0.4,0.022,0.342,0.104,0.3,0.4,0.041,0.342,0.104,0.3,0.4,0.061,0.339,0.103,0.3,0.4,0.08,0.336,0.101,0.3,0.4,0.1,0.333,0.104,0.3,0.4,0.124,0.326,0.102,0.3,0.4,0.143,0.323,0.104,0.3,0.4,0.163,0.324,0.109,0.3,0.4,0.182,0.328,0.117,0.3,0.4,0.202,0.325,0.121,0.3,0.4,0.226,0.337,0.127,0.3,0.4,0.245,0.359,0.134,0.3,0.4,0.265,0.382,0.136,0.3,0.4,0.285,0.408,0.14,0.3,0.4,0.304,0.438,0.145,0.3,0.4,0.328,0.472,0.15,0.3,0.4,0.347,0.505,0.154,0.3,0.4,0.367,0.535,0.158,0.3,0.4,0.387,0.569,0.163,0.3,0.4,0.406,0.6,0.168,0.3,0.4,0.426,0.634,0.174,0.3,0.4,0.449,0.676,0.181,0.3,0.4,0.469,0.706,0.189,1,1,0.489,0.701,0.195,1,1,-0.489,0.664,0.193,0.3,0.4,-0.469,0.669,0.185,0.3,0.4,-0.449,0.638,0.177,0.3,0.4,-0.426,0.596,0.169,0.3,0.4,-0.406,0.562,0.163,0.3,0.4,-0.387,0.532,0.157,0.3,0.4,-0.367,0.499,0.152,0.3,0.4,-0.347,0.469,0.148,0.3,0.4,-0.324,0.432,0.141,0.3,0.4,-0.304,0.403,0.137,0.3,0.4,-0.285,0.373,0.132,0.3,0.4,-0.265,0.348,0.128,0.3,0.4,-0.245,0.325,0.122,0.3,0.4,-0.226,0.303,0.113,0.3,0.4,-0.202,0.291,0.102,0.3,0.4,-0.182,0.294,0.098,0.3,0.4,-0.163,0.29,0.09,0.3,0.4,-0.143,0.289,0.083,0.3,0.4,-0.124,0.291,0.082,0.3,0.4,-0.1,0.297,0.081,0.3,0.4,-0.08,0.3,0.081,0.3,0.4,-0.061,0.303,0.082,0.3,0.4,-0.041,0.306,0.083,0.3,0.4,-0.022,0.305,0.081,0.3,0.4,0.002,0.304,0.081,0.3,0.4,0.022,0.305,0.081,0.3,0.4,0.041,0.306,0.083,0.3,0.4,0.061,0.303,0.082,0.3,0.4,0.08,0.3,0.081,0.3,0.4,0.1,0.297,0.081,0.3,0.4,0.124,0.291,0.082,0.3,0.4,0.143,0.289,0.083,0.3,0.4,0.163,0.29,0.09,0.3,0.4,0.182,0.294,0.098,0.3,0.4,0.202,0.291,0.102,0.3,0.4,0.226,0.303,0.113,0.3,0.4,0.245,0.325,0.122,0.3,0.4,0.265,0.348,0.128,0.3,0.4,0.285,0.373,0.132,0.3,0.4,0.304,0.403,0.137,0.3,0.4,0.328,0.436,0.142,0.3,0.4,0.347,0.469,0.148,0.3,0.4,0.367,0.499,0.152,0.3,0.4,0.387,0.532,0.157,0.3,0.4,0.406,0.562,0.163,0.3,0.4,0.426,0.596,0.169,0.3,0.4,0.449,0.638,0.177,0.3,0.4,0.469,0.669,0.185,0.3,0.4,0.489,0.664,0.193,0.3,0.4,-0.489,0.632,0.193,0.3,0,-0.469,0.631,0.183,0.3,0.4,-0.449,0.6,0.174,0.3,0.4,-0.426,0.559,0.165,0.3,0.4,-0.406,0.525,0.159,0.3,0.4,-0.387,0.495,0.153,0.3,0.4,-0.367,0.462,0.148,0.3,0.4,-0.347,0.433,0.143,0.3,0.4,-0.324,0.397,0.136,0.3,0.4,-0.304,0.368,0.131,0.3,0.4,-0.285,0.339,0.124,0.3,0.4,-0.265,0.314,0.119,0.3,0.4,-0.245,0.292,0.111,0.3,0.4,-0.226,0.27,0.098,0.3,0.4,-0.202,0.258,0.084,0.3,0.4,-0.182,0.26,0.079,0.3,0.4,-0.163,0.256,0.072,0.3,0.4,-0.143,0.254,0.066,0.3,0.4,-0.124,0.256,0.064,0.3,0.4,-0.1,0.262,0.063,0.3,0.4,-0.08,0.264,0.063,0.3,0.4,-0.061,0.267,0.064,0.3,0.4,-0.041,0.269,0.063,0.3,0.4,-0.022,0.268,0.063,0.3,0.4,0.002,0.267,0.063,0.3,0.4,0.022,0.268,0.063,0.3,0.4,0.041,0.269,0.063,0.3,0.4,0.061,0.267,0.064,0.3,0.4,0.08,0.264,0.063,0.3,0.4,0.1,0.262,0.063,0.3,0.4,0.124,0.256,0.065,0.3,0.4,0.143,0.254,0.066,0.3,0.4,0.163,0.256,0.072,0.3,0.4,0.182,0.26,0.079,0.3,0.4,0.202,0.258,0.084,0.3,0.4,0.226,0.27,0.098,0.3,0.4,0.245,0.292,0.111,0.3,0.4,0.265,0.314,0.119,0.3,0.4,0.285,0.339,0.125,0.3,0.4,0.304,0.368,0.131,0.3,0.4,0.328,0.401,0.137,0.3,0.4,0.347,0.433,0.143,0.3,0.4,0.367,0.462,0.148,0.3,0.4,0.387,0.495,0.153,0.3,0.4,0.406,0.525,0.159,0.3,0.4,0.426,0.559,0.165,0.3,0.4,0.449,0.6,0.174,0.3,0.4,0.469,0.631,0.183,0.3,0.4,0.489,0.632,0.193,0.3,0,-0.489,0.63,0.193,0.3,0,-0.469,0.593,0.182,0.3,0.4,-0.449,0.562,0.173,0.3,0.4,-0.426,0.521,0.164,0.3,0.4,-0.406,0.488,0.157,0.3,0.4,-0.387,0.458,0.151,0.3,0.4,-0.367,0.426,0.145,0.3,0.4,-0.347,0.397,0.138,0.3,0.4,-0.324,0.361,0.131,0.3,0.4,-0.304,0.333,0.125,0.3,0.4,-0.285,0.304,0.118,0.3,0.4,-0.265,0.279,0.111,0.3,0.4,-0.245,0.258,0.1,0.3,0.4,-0.226,0.236,0.084,0.3,0.4,-0.202,0.224,0.07,0.3,0.4,-0.182,0.226,0.064,0.3,0.4,-0.163,0.222,0.057,0.3,0.4,-0.143,0.22,0.051,0.3,0.4,-0.124,0.222,0.049,0.3,0.4,-0.1,0.226,0.048,0.3,0.4,-0.08,0.229,0.048,0.3,0.4,-0.061,0.23,0.047,0.3,0.4,-0.041,0.233,0.047,0.3,0.4,-0.022,0.231,0.045,0.3,0.4,0.002,0.23,0.045,0.3,0.4,0.022,0.231,0.045,0.3,0.4,0.041,0.233,0.047,0.3,0.4,0.061,0.23,0.047,0.3,0.4,0.08,0.229,0.048,0.3,0.4,0.1,0.226,0.048,0.3,0.4,0.124,0.222,0.049,0.3,0.4,0.143,0.22,0.051,0.3,0.4,0.163,0.222,0.057,0.3,0.4,0.182,0.226,0.064,0.3,0.4,0.202,0.224,0.07,0.3,0.4,0.226,0.236,0.084,0.3,0.4,0.245,0.258,0.1,0.3,0.4,0.265,0.279,0.111,0.3,0.4,0.285,0.304,0.118,0.3,0.4,0.304,0.333,0.125,0.3,0.4,0.328,0.365,0.132,0.3,0.4,0.347,0.397,0.138,0.3,0.4,0.367,0.426,0.145,0.3,0.4,0.387,0.458,0.151,0.3,0.4,0.406,0.488,0.157,0.3,0.4,0.426,0.521,0.164,0.3,0.4,0.449,0.562,0.173,0.3,0.4,0.469,0.593,0.182,0.3,0.4,0.489,0.63,0.193,0.3,0,-0.489,0.632,0.193,0.3,0,-0.469,0.555,0.183,0.3,0.4,-0.449,0.524,0.174,0.3,0.4,-0.426,0.484,0.164,0.3,0.4,-0.406,0.451,0.156,0.3,0.4,-0.387,0.421,0.149,0.3,0.4,-0.367,0.389,0.143,0.3,0.4,-0.347,0.361,0.136,0.3,0.4,-0.324,0.326,0.128,0.3,0.4,-0.304,0.298,0.121,0.3,0.4,-0.285,0.27,0.113,0.3,0.4,-0.265,0.245,0.102,0.3,0.4,-0.245,0.224,0.087,0.3,0.4,-0.226,0.203,0.069,0.3,0.4,-0.202,0.191,0.057,0.3,0.4,-0.182,0.193,0.051,0.3,0.4,-0.163,0.187,0.044,0.3,0.4,-0.143,0.185,0.04,0.3,0.4,-0.124,0.187,0.036,0.3,0.4,-0.1,0.191,0.034,0.3,0.4,-0.08,0.193,0.033,0.3,0.4,-0.061,0.194,0.033,0.3,0.4,-0.041,0.196,0.032,0.3,0.4,-0.022,0.195,0.031,0.3,0.4,0.002,0.193,0.031,0.3,0.4,0.022,0.195,0.031,0.3,0.4,0.041,0.196,0.032,0.3,0.4,0.061,0.194,0.033,0.3,0.4,0.08,0.193,0.033,0.3,0.4,0.1,0.191,0.034,0.3,0.4,0.124,0.187,0.036,0.3,0.4,0.143,0.185,0.04,0.3,0.4,0.163,0.187,0.044,0.3,0.4,0.182,0.193,0.051,0.3,0.4,0.202,0.191,0.057,0.3,0.4,0.226,0.203,0.069,0.3,0.4,0.245,0.224,0.087,0.3,0.4,0.265,0.245,0.102,0.3,0.4,0.285,0.27,0.113,0.3,0.4,0.304,0.298,0.121,0.3,0.4,0.328,0.329,0.129,0.3,0.4,0.347,0.361,0.136,0.3,0.4,0.367,0.389,0.143,0.3,0.4,0.387,0.421,0.149,0.3,0.4,0.406,0.451,0.156,0.3,0.4,0.426,0.484,0.164,0.3,0.4,0.449,0.524,0.174,0.3,0.4,0.469,0.555,0.183,0.3,0.4,0.489,0.632,0.193,0.3,0,-0.489,0.63,0.193,0.3,0,-0.469,0.525,0.186,0.3,0,-0.449,0.486,0.176,0.3,0.4,-0.426,0.446,0.165,0.3,0.4,-0.406,0.414,0.157,0.3,0.4,-0.387,0.384,0.149,0.3,0.4,-0.367,0.353,0.142,0.3,0.4,-0.347,0.325,0.134,0.3,0.4,-0.324,0.29,0.125,0.3,0.4,-0.304,0.263,0.117,0.3,0.4,-0.285,0.235,0.106,0.3,0.4,-0.265,0.211,0.09,0.3,0.4,-0.245,0.19,0.073,0.3,0.4,-0.226,0.17,0.057,0.3,0.4,-0.202,0.157,0.045,0.3,0.4,-0.182,0.159,0.04,0.3,0.4,-0.163,0.153,0.033,0.3,0.4,-0.143,0.151,0.028,0.3,0.4,-0.124,0.152,0.024,0.3,0.4,-0.1,0.156,0.022,0.3,0.4,-0.08,0.157,0.02,0.3,0.4,-0.061,0.158,0.019,0.3,0.4,-0.041,0.16,0.019,0.3,0.4,-0.022,0.158,0.017,0.3,0.4,0.002,0.156,0.017,0.3,0.4,0.022,0.158,0.017,0.3,0.4,0.041,0.16,0.019,0.3,0.4,0.061,0.158,0.019,0.3,0.4,0.08,0.157,0.02,0.3,0.4,0.1,0.156,0.022,0.3,0.4,0.124,0.152,0.024,0.3,0.4,0.143,0.151,0.028,0.3,0.4,0.163,0.153,0.033,0.3,0.4,0.182,0.159,0.04,0.3,0.4,0.202,0.157,0.045,0.3,0.4,0.226,0.17,0.057,0.3,0.4,0.245,0.19,0.073,0.3,0.4,0.265,0.211,0.09,0.3,0.4,0.285,0.235,0.106,0.3,0.4,0.304,0.263,0.117,0.3,0.4,0.328,0.294,0.127,0.3,0.4,0.347,0.325,0.134,0.3,0.4,0.367,0.353,0.142,0.3,0.4,0.387,0.384,0.149,0.3,0.4,0.406,0.414,0.157,0.3,0.4,0.426,0.446,0.165,0.3,0.4,0.449,0.486,0.176,0.3,0.4,0.469,0.525,0.186,0.3,0,0.489,0.63,0.193,0.3,0,-0.489,0.632,0.193,0.3,0,-0.469,0.522,0.186,0.3,0,-0.449,0.448,0.18,0.3,0.4,-0.426,0.409,0.169,0.3,0.4,-0.406,0.376,0.16,0.3,0.4,-0.387,0.347,0.151,0.3,0.4,-0.367,0.316,0.143,0.3,0.4,-0.347,0.289,0.134,0.3,0.4,-0.324,0.255,0.123,0.3,0.4,-0.304,0.228,0.113,0.3,0.4,-0.285,0.201,0.096,0.3,0.4,-0.265,0.177,0.077,0.3,0.4,-0.245,0.157,0.062,0.3,0.4,-0.226,0.136,0.048,0.3,0.4,-0.202,0.124,0.037,0.3,0.4,-0.182,0.125,0.03,0.3,0.4,-0.163,0.119,0.023,0.3,0.4,-0.143,0.117,0.018,0.3,0.4,-0.124,0.117,0.014,0.3,0.4,-0.1,0.12,0.011,0.3,0.4,-0.08,0.121,0.009,0.3,0.4,-0.061,0.122,0.007,0.3,0.4,-0.041,0.123,0.006,0.3,0.4,-0.022,0.121,0.006,0.3,0.4,0.002,0.119,0.004,0.3,0.4,0.022,0.121,0.006,0.3,0.4,0.041,0.123,0.006,0.3,0.4,0.061,0.122,0.007,0.3,0.4,0.08,0.121,0.009,0.3,0.4,0.1,0.12,0.011,0.3,0.4,0.124,0.117,0.014,0.3,0.4,0.143,0.117,0.018,0.3,0.4,0.163,0.119,0.023,0.3,0.4,0.182,0.125,0.03,0.3,0.4,0.202,0.124,0.037,0.3,0.4,0.226,0.136,0.048,0.3,0.4,0.245,0.157,0.062,0.3,0.4,0.265,0.177,0.077,0.3,0.4,0.285,0.201,0.096,0.3,0.4,0.304,0.228,0.113,0.3,0.4,0.328,0.258,0.125,0.3,0.4,0.347,0.289,0.134,0.3,0.4,0.367,0.316,0.143,0.3,0.4,0.387,0.347,0.151,0.3,0.4,0.406,0.376,0.16,0.3,0.4,0.426,0.409,0.169,0.3,0.4,0.449,0.448,0.18,0.3,0.4,0.469,0.522,0.186,0.3,0,0.489,0.632,0.193,0.3,0,-0.489,0.63,0.193,0.3,0,-0.469,0.523,0.186,0.3,0,-0.449,0.445,0.181,0.3,0,-0.426,0.371,0.174,0.3,0.4,-0.406,0.339,0.164,0.3,0.4,-0.387,0.31,0.154,0.3,0.4,-0.367,0.28,0.144,0.3,0.4,-0.347,0.253,0.134,0.3,0.4,-0.324,0.219,0.121,0.3,0.4,-0.304,0.193,0.105,0.3,0.4,-0.285,0.166,0.085,0.3,0.4,-0.265,0.143,0.068,0.3,0.4,-0.245,0.123,0.053,0.3,0.4,-0.226,0.103,0.04,0.3,0.4,-0.202,0.09,0.028,0.3,0.4,-0.182,0.091,0.021,0.3,0.4,-0.163,0.085,0.015,0.3,0.4,-0.143,0.082,0.009,0.3,0.4,-0.124,0.082,0.004,0.3,0.4,-0.1,0.085,0,0.3,0.4,-0.08,0.086,-0.001,0.3,0.4,-0.061,0.086,-0.003,0.3,0.4,-0.041,0.086,-0.004,0.3,0.4,-0.022,0.084,-0.006,0.3,0.4,0.002,0.082,-0.006,0.3,0.4,0.022,0.084,-0.006,0.3,0.4,0.041,0.086,-0.004,0.3,0.4,0.061,0.086,-0.003,0.3,0.4,0.08,0.086,-0.001,0.3,0.4,0.1,0.085,0,0.3,0.4,0.124,0.082,0.004,0.3,0.4,0.143,0.082,0.009,0.3,0.4,0.163,0.085,0.015,0.3,0.4,0.182,0.091,0.021,0.3,0.4,0.202,0.09,0.028,0.3,0.4,0.226,0.103,0.04,0.3,0.4,0.245,0.123,0.053,0.3,0.4,0.265,0.143,0.068,0.3,0.4,0.285,0.166,0.085,0.3,0.4,0.304,0.193,0.105,0.3,0.4,0.328,0.223,0.124,0.3,0.4,0.347,0.253,0.134,0.3,0.4,0.367,0.28,0.144,0.3,0.4,0.387,0.31,0.154,0.3,0.4,0.406,0.339,0.164,0.3,0.4,0.426,0.371,0.174,0.3,0.4,0.449,0.445,0.181,0.3,0,0.469,0.523,0.186,0.3,0,0.489,0.63,0.193,0.3,0,-0.489,0.632,0.193,0.3,0,-0.469,0.523,0.186,0.3,0,-0.449,0.446,0.181,0.3,0,-0.426,0.361,0.176,0.3,0,-0.406,0.302,0.17,0.3,0.4,-0.387,0.273,0.158,0.3,0.4,-0.367,0.243,0.147,0.3,0.4,-0.347,0.217,0.135,0.3,0.4,-0.324,0.183,0.115,0.3,0.4,-0.304,0.158,0.093,0.3,0.4,-0.285,0.132,0.075,0.3,0.4,-0.265,0.109,0.059,0.3,0.4,-0.245,0.089,0.045,0.3,0.4,-0.226,0.069,0.032,0.3,0.4,-0.202,0.057,0.021,0.3,0.4,-0.182,0.057,0.014,0.3,0.4,-0.163,0.051,0.007,0.3,0.4,-0.143,0.048,0,0.3,0.4,-0.124,0.047,-0.004,0.3,0.4,-0.1,0.049,-0.009,0.3,0.4,-0.08,0.05,-0.012,0.3,0.4,-0.061,0.049,-0.014,0.3,0.4,-0.041,0.05,-0.015,0.3,0.4,-0.022,0.048,-0.016,0.3,0.4,0.002,0.046,-0.017,0.3,0.4,0.022,0.048,-0.016,0.3,0.4,0.041,0.05,-0.015,0.3,0.4,0.061,0.049,-0.014,0.3,0.4,0.08,0.05,-0.011,0.3,0.4,0.1,0.049,-0.009,0.3,0.4,0.124,0.047,-0.004,0.3,0.4,0.143,0.048,0,0.3,0.4,0.163,0.051,0.007,0.3,0.4,0.182,0.057,0.014,0.3,0.4,0.202,0.057,0.021,0.3,0.4,0.226,0.069,0.032,0.3,0.4,0.245,0.089,0.045,0.3,0.4,0.265,0.109,0.059,0.3,0.4,0.285,0.132,0.075,0.3,0.4,0.304,0.158,0.093,0.3,0.4,0.328,0.187,0.119,0.3,0.4,0.347,0.217,0.135,0.3,0.4,0.367,0.243,0.147,0.3,0.4,0.387,0.273,0.158,0.3,0.4,0.406,0.302,0.17,0.3,0.4,0.426,0.361,0.176,0.3,0,0.449,0.446,0.181,0.3,0,0.469,0.523,0.186,0.3,0,0.489,0.632,0.193,0.3,0,-0.489,0.63,0.193,0.3,0,-0.469,0.524,0.186,0.3,0,-0.449,0.447,0.181,0.3,0,-0.426,0.362,0.176,0.3,0,-0.406,0.292,0.172,0.3,0,-0.387,0.236,0.164,0.3,0.4,-0.367,0.207,0.15,0.3,0.4,-0.347,0.18,0.132,0.3,0.4,-0.324,0.148,0.105,0.3,0.4,-0.304,0.123,0.084,0.3,0.4,-0.285,0.097,0.067,0.3,0.4,-0.265,0.075,0.052,0.3,0.4,-0.245,0.055,0.039,0.3,0.4,-0.226,0.036,0.027,0.3,0.4,-0.202,0.023,0.014,0.3,0.4,-0.182,0.023,0.008,0.3,0.4,-0.163,0.017,0,0.3,0.4,-0.143,0.013,-0.007,0.3,0.4,-0.124,0.012,-0.012,0.3,0.4,-0.1,0.014,-0.017,0.3,0.4,-0.08,0.014,-0.02,0.3,0.4,-0.061,0.013,-0.022,0.3,0.4,-0.041,0.013,-0.024,0.3,0.4,-0.022,0.011,-0.026,0.3,0.4,0.002,0.009,-0.026,0.3,0.4,0.022,0.011,-0.026,0.3,0.4,0.041,0.013,-0.024,0.3,0.4,0.061,0.013,-0.022,0.3,0.4,0.08,0.014,-0.02,0.3,0.4,0.1,0.014,-0.017,0.3,0.4,0.124,0.012,-0.012,0.3,0.4,0.143,0.013,-0.007,0.3,0.4,0.163,0.017,0,0.3,0.4,0.182,0.023,0.008,0.3,0.4,0.202,0.023,0.014,0.3,0.4,0.226,0.036,0.027,0.3,0.4,0.245,0.055,0.039,0.3,0.4,0.265,0.075,0.052,0.3,0.4,0.285,0.097,0.067,0.3,0.4,0.304,0.123,0.084,0.3,0.4,0.328,0.152,0.109,0.3,0.4,0.347,0.18,0.132,0.3,0.4,0.367,0.207,0.15,0.3,0.4,0.387,0.236,0.163,0.3,0.4,0.406,0.292,0.172,0.3,0,0.426,0.362,0.176,0.3,0,0.449,0.447,0.181,0.3,0,0.469,0.524,0.186,0.3,0,0.489,0.63,0.193,0.3,0,-0.489,0.632,0.193,0.3,0,-0.469,0.525,0.186,0.3,0,-0.449,0.448,0.181,0.3,0,-0.426,0.363,0.176,0.3,0,-0.406,0.293,0.172,0.3,0,-0.387,0.199,0.17,0.3,0.4,-0.367,0.17,0.149,0.3,0.4,-0.347,0.144,0.123,0.3,0.4,-0.324,0.112,0.096,0.3,0.4,-0.304,0.088,0.076,0.3,0.4,-0.285,0.063,0.06,0.3,0.4,-0.265,0.041,0.046,0.3,0.4,-0.245,0.022,0.033,0.3,0.4,-0.226,0.002,0.021,0.3,0.4,-0.202,-0.011,0.009,0.3,0.4,-0.182,-0.011,0.002,0.3,0.4,-0.163,-0.017,-0.007,0.3,0.4,-0.143,-0.021,-0.014,0.3,0.4,-0.124,-0.023,-0.019,0.3,0.4,-0.1,-0.021,-0.025,0.3,0.4,-0.08,-0.022,-0.028,0.3,0.4,-0.061,-0.023,-0.031,0.3,0.4,-0.041,-0.023,-0.033,0.3,0.4,-0.022,-0.026,-0.035,0.3,0.4,0.002,-0.028,-0.036,0.3,0.4,0.022,-0.026,-0.035,0.3,0.4,0.041,-0.023,-0.033,0.3,0.4,0.061,-0.023,-0.031,0.3,0.4,0.08,-0.022,-0.028,0.3,0.4,0.1,-0.021,-0.025,0.3,0.4,0.124,-0.023,-0.019,0.3,0.4,0.143,-0.021,-0.014,0.3,0.4,0.163,-0.017,-0.007,0.3,0.4,0.182,-0.011,0.002,0.3,0.4,0.202,-0.011,0.009,0.3,0.4,0.226,0.002,0.021,0.3,0.4,0.245,0.022,0.033,0.3,0.4,0.265,0.041,0.046,0.3,0.4,0.285,0.063,0.06,0.3,0.4,0.304,0.088,0.076,0.3,0.4,0.328,0.116,0.099,0.3,0.4,0.347,0.144,0.123,0.3,0.4,0.367,0.17,0.149,0.3,0.4,0.387,0.199,0.17,0.3,0.4,0.406,0.293,0.172,0.3,0,0.426,0.363,0.176,0.3,0,0.449,0.448,0.181,0.3,0,0.469,0.525,0.186,0.3,0,0.489,0.632,0.193,0.3,0,-0.489,0.63,0.193,0.3,0,-0.469,0.522,0.186,0.3,0,-0.449,0.445,0.181,0.3,0,-0.426,0.36,0.176,0.3,0,-0.406,0.291,0.172,0.3,0,-0.387,0.17,0.172,0.3,0,-0.367,0.133,0.139,0.3,0.4,-0.347,0.108,0.113,0.3,0.4,-0.324,0.077,0.087,0.3,0.4,-0.304,0.053,0.07,0.3,0.4,-0.285,0.028,0.055,0.3,0.4,-0.265,0.007,0.041,0.3,0.4,-0.245,-0.012,0.028,0.3,0.4,-0.226,-0.031,0.016,0.3,0.4,-0.202,-0.044,0.004,0.3,0.4,-0.182,-0.045,-0.004,0.3,0.4,-0.163,-0.051,-0.013,0.3,0.4,-0.143,-0.056,-0.021,0.3,0.4,-0.124,-0.057,-0.027,0.3,0.4,-0.1,-0.057,-0.033,0.3,0.4,-0.08,-0.057,-0.037,0.3,0.4,-0.061,-0.059,-0.041,0.3,0.4,-0.041,-0.06,-0.044,0.3,0.4,-0.022,-0.063,-0.046,0.3,0.4,0.002,-0.065,-0.047,0.3,0.4,0.022,-0.063,-0.046,0.3,0.4,0.041,-0.06,-0.044,0.3,0.4,0.061,-0.059,-0.041,0.3,0.4,0.08,-0.057,-0.037,0.3,0.4,0.1,-0.057,-0.033,0.3,0.4,0.124,-0.057,-0.027,0.3,0.4,0.143,-0.056,-0.021,0.3,0.4,0.163,-0.051,-0.013,0.3,0.4,0.182,-0.045,-0.004,0.3,0.4,0.202,-0.044,0.004,0.3,0.4,0.226,-0.031,0.016,0.3,0.4,0.245,-0.012,0.028,0.3,0.4,0.265,0.007,0.041,0.3,0.4,0.285,0.028,0.055,0.3,0.4,0.304,0.053,0.07,0.3,0.4,0.328,0.081,0.091,0.3,0.4,0.347,0.108,0.113,0.3,0.4,0.367,0.133,0.139,0.3,0.4,0.387,0.17,0.172,0.3,0,0.406,0.291,0.172,0.3,0,0.426,0.36,0.176,0.3,0,0.449,0.445,0.181,0.3,0,0.469,0.522,0.186,0.3,0,0.489,0.63,0.193,0.3,0,-0.489,0.632,0.193,0.3,0,-0.469,0.523,0.186,0.3,0,-0.449,0.445,0.181,0.3,0,-0.426,0.361,0.176,0.3,0,-0.406,0.022,0.159,0.3,0,-0.387,0.126,0.16,0.3,0.4,-0.367,0.097,0.129,0.3,0.4,-0.347,0.072,0.105,0.3,0.4,-0.324,0.041,0.082,0.3,0.4,-0.304,0.018,0.065,0.3,0.4,-0.285,-0.007,0.051,0.3,0.4,-0.265,-0.027,0.037,0.3,0.4,-0.245,-0.046,0.025,0.3,0.4,-0.226,-0.064,0.013,0.3,0.4,-0.202,-0.078,-0.001,0.3,0.4,-0.182,-0.078,-0.01,0.3,0.4,-0.163,-0.085,-0.02,0.3,0.4,-0.143,-0.09,-0.028,0.3,0.4,-0.124,-0.092,-0.035,0.3,0.4,-0.1,-0.092,-0.042,0.3,0.4,-0.08,-0.093,-0.047,0.3,0.4,-0.061,-0.095,-0.051,0.3,0.4,-0.041,-0.096,-0.054,0.3,0.4,-0.022,-0.099,-0.056,0.3,0.4,0.002,-0.102,-0.058,0.3,0.4,0.022,-0.099,-0.056,0.3,0.4,0.041,-0.096,-0.054,0.3,0.4,0.061,-0.095,-0.051,0.3,0.4,0.08,-0.093,-0.047,0.3,0.4,0.1,-0.092,-0.042,0.3,0.4,0.124,-0.092,-0.035,0.3,0.4,0.143,-0.09,-0.028,0.3,0.4,0.163,-0.085,-0.02,0.3,0.4,0.182,-0.078,-0.01,0.3,0.4,0.202,-0.078,-0.001,0.3,0.4,0.226,-0.064,0.013,0.3,0.4,0.245,-0.046,0.025,0.3,0.4,0.265,-0.027,0.037,0.3,0.4,0.285,-0.007,0.051,0.3,0.4,0.304,0.018,0.065,0.3,0.4,0.328,0.045,0.085,0.3,0.4,0.347,0.072,0.105,0.3,0.4,0.367,0.097,0.129,0.3,0.4,0.387,0.126,0.16,0.3,0.4,0.406,0.022,0.159,0.3,0,0.426,0.361,0.176,0.3,0,0.449,0.445,0.181,0.3,0,0.469,0.523,0.186,0.3,0,0.489,0.632,0.193,0.3,0,-0.489,0.63,0.193,0.3,0,-0.469,0.523,0.186,0.3,0,-0.449,0.446,0.181,0.3,0,-0.426,0.362,0.176,0.3,0,-0.406,0.02,0.159,0.3,0,-0.387,0.089,0.149,0.3,0.4,-0.367,0.06,0.121,0.3,0.4,-0.347,0.036,0.1,0.3,0.4,-0.324,0.006,0.078,0.3,0.4,-0.304,-0.017,0.062,0.3,0.4,-0.285,-0.041,0.047,0.3,0.4,-0.265,-0.062,0.034,0.3,0.4,-0.245,-0.08,0.021,0.3,0.4,-0.226,-0.098,0.008,0.3,0.4,-0.202,-0.111,-0.006,0.3,0.4,-0.182,-0.112,-0.016,0.3,0.4,-0.163,-0.119,-0.026,0.3,0.4,-0.143,-0.124,-0.036,0.3,0.4,-0.124,-0.127,-0.043,0.3,0.4,-0.1,-0.128,-0.051,0.3,0.4,-0.08,-0.129,-0.057,0.3,0.4,-0.061,-0.132,-0.062,0.3,0.4,-0.041,-0.133,-0.064,0.3,0.4,-0.022,-0.136,-0.067,0.3,0.4,0.002,-0.139,-0.069,0.3,0.4,0.022,-0.136,-0.067,0.3,0.4,0.041,-0.133,-0.064,0.3,0.4,0.061,-0.132,-0.062,0.3,0.4,0.08,-0.129,-0.057,0.3,0.4,0.1,-0.128,-0.051,0.3,0.4,0.124,-0.127,-0.043,0.3,0.4,0.143,-0.124,-0.036,0.3,0.4,0.163,-0.119,-0.026,0.3,0.4,0.182,-0.112,-0.016,0.3,0.4,0.202,-0.111,-0.006,0.3,0.4,0.226,-0.098,0.008,0.3,0.4,0.245,-0.08,0.021,0.3,0.4,0.265,-0.062,0.034,0.3,0.4,0.285,-0.041,0.047,0.3,0.4,0.304,-0.017,0.062,0.3,0.4,0.328,0.01,0.081,0.3,0.4,0.347,0.036,0.1,0.3,0.4,0.367,0.06,0.121,0.3,0.4,0.387,0.089,0.149,0.3,0.4,0.406,0.02,0.159,0.3,0,0.426,0.362,0.176,0.3,0,0.449,0.446,0.181,0.3,0,0.469,0.523,0.186,0.3,0,0.489,0.63,0.193,0.3,0,-0.489,-0.217,0.153,0.3,0,-0.469,0.524,0.186,0.3,0,-0.449,0.447,0.181,0.3,0,-0.426,-0.092,0.159,0.3,0,-0.406,0.021,0.159,0.3,0,-0.387,0.052,0.141,0.3,0.4,-0.367,0.024,0.116,0.3,0.4,-0.347,0,0.095,0.3,0.4,-0.324,-0.03,0.074,0.3,0.4,-0.304,-0.052,0.059,0.3,0.4,-0.285,-0.076,0.044,0.3,0.4,-0.265,-0.096,0.03,0.3,0.4,-0.245,-0.113,0.017,0.3,0.4,-0.226,-0.131,0.003,0.3,0.4,-0.202,-0.145,-0.012,0.3,0.4,-0.182,-0.146,-0.022,0.3,0.4,-0.163,-0.154,-0.033,0.3,0.4,-0.143,-0.159,-0.043,0.3,0.4,-0.124,-0.162,-0.051,0.3,0.4,-0.1,-0.163,-0.06,0.3,0.4,-0.08,-0.165,-0.065,0.3,0.4,-0.061,-0.168,-0.07,0.3,0.4,-0.041,-0.169,-0.073,0.3,0.4,-0.022,-0.173,-0.076,0.3,0.4,0.002,-0.176,-0.078,0.3,0.4,0.022,-0.173,-0.076,0.3,0.4,0.041,-0.169,-0.073,0.3,0.4,0.061,-0.168,-0.07,0.3,0.4,0.08,-0.165,-0.065,0.3,0.4,0.1,-0.163,-0.06,0.3,0.4,0.124,-0.162,-0.051,0.3,0.4,0.143,-0.159,-0.043,0.3,0.4,0.163,-0.154,-0.033,0.3,0.4,0.182,-0.146,-0.022,0.3,0.4,0.202,-0.145,-0.012,0.3,0.4,0.226,-0.131,0.003,0.3,0.4,0.245,-0.113,0.017,0.3,0.4,0.265,-0.096,0.03,0.3,0.4,0.285,-0.076,0.044,0.3,0.4,0.304,-0.052,0.058,0.3,0.4,0.328,-0.026,0.077,0.3,0.4,0.347,0,0.095,0.3,0.4,0.367,0.024,0.115,0.3,0.4,0.387,0.052,0.141,0.3,0.4,0.406,0.021,0.159,0.3,0,0.426,-0.092,0.159,0.3,0,0.449,0.447,0.181,0.3,0,0.469,0.524,0.186,0.3,0,0.489,-0.217,0.153,0.3,0,-0.489,-0.219,0.153,0.3,0,-0.469,-0.19,0.154,0.3,0,-0.449,-0.159,0.155,0.3,0,-0.426,-0.091,0.159,0.3,0,-0.406,0.022,0.159,0.3,0,-0.387,0.015,0.134,0.3,0.4,-0.367,-0.013,0.11,0.3,0.4,-0.347,-0.036,0.091,0.3,0.4,-0.324,-0.065,0.071,0.3,0.4,-0.304,-0.087,0.055,0.3,0.4,-0.285,-0.11,0.04,0.3,0.4,-0.265,-0.13,0.027,0.3,0.4,-0.245,-0.147,0.001,0.3,0.4,-0.226,-0.165,-0.022,0.3,0.4,-0.202,-0.178,-0.04,0.3,0.4,-0.182,-0.18,-0.044,0.3,0.4,-0.163,-0.188,-0.047,0.3,0.4,-0.143,-0.193,-0.05,0.3,0.4,-0.124,-0.197,-0.058,0.3,0.4,-0.1,-0.199,-0.067,0.3,0.4,-0.08,-0.2,-0.073,0.3,0.4,-0.061,-0.204,-0.078,0.3,0.4,-0.041,-0.206,-0.082,0.3,0.4,-0.022,-0.209,-0.085,0.3,0.4,0.002,-0.213,-0.087,0.3,0.4,0.022,-0.209,-0.085,0.3,0.4,0.041,-0.206,-0.082,0.3,0.4,0.061,-0.204,-0.078,0.3,0.4,0.08,-0.2,-0.073,0.3,0.4,0.1,-0.199,-0.067,0.3,0.4,0.124,-0.197,-0.058,0.3,0.4,0.143,-0.193,-0.05,0.3,0.4,0.163,-0.188,-0.047,0.3,0.4,0.182,-0.18,-0.044,0.3,0.4,0.202,-0.178,-0.04,0.3,0.4,0.226,-0.165,-0.022,0.3,0.4,0.245,-0.147,0.001,0.3,0.4,0.265,-0.13,0.026,0.3,0.4,0.285,-0.11,0.04,0.3,0.4,0.304,-0.087,0.055,0.3,0.4,0.328,-0.061,0.074,0.3,0.4,0.347,-0.036,0.091,0.3,0.4,0.367,-0.013,0.11,0.3,0.4,0.387,0.015,0.134,0.3,0.4,0.406,0.022,0.159,0.3,0,0.426,-0.091,0.159,0.3,0,0.449,-0.159,0.155,0.3,0,0.469,-0.19,0.154,0.3,0,0.489,-0.219,0.153,0.3,0,-0.489,-0.217,0.153,0.3,0,-0.469,-0.193,0.154,0.3,0,-0.449,-0.162,0.155,0.3,0,-0.426,-0.09,0.159,0.3,0,-0.406,0.005,0.156,0.3,0.4,-0.387,-0.022,0.128,0.3,0.4,-0.367,-0.049,0.106,0.3,0.4,-0.347,-0.072,0.087,0.3,0.4,-0.324,-0.101,0.066,0.3,0.4,-0.304,-0.122,0.051,0.3,0.4,-0.285,-0.145,0.025,0.3,0.4,-0.265,-0.164,-0.002,0.3,0.4,-0.245,-0.181,-0.013,0.3,0.4,-0.226,-0.198,-0.008,0.3,0.4,-0.202,-0.212,-0.024,0.3,0.4,-0.182,-0.214,-0.035,0.3,0.4,-0.163,-0.222,-0.066,0.3,0.4,-0.143,-0.228,-0.074,0.3,0.4,-0.124,-0.232,-0.066,0.3,0.4,-0.1,-0.234,-0.074,0.3,0.4,-0.08,-0.236,-0.081,0.3,0.4,-0.061,-0.24,-0.087,0.3,0.4,-0.041,-0.242,-0.091,0.3,0.4,-0.022,-0.246,-0.094,0.3,0.4,0.002,-0.25,-0.096,0.3,0.4,0.022,-0.246,-0.094,0.3,0.4,0.041,-0.242,-0.091,0.3,0.4,0.061,-0.24,-0.087,0.3,0.4,0.08,-0.236,-0.081,0.3,0.4,0.1,-0.234,-0.074,0.3,0.4,0.124,-0.232,-0.066,0.3,0.4,0.143,-0.228,-0.074,0.3,0.4,0.163,-0.222,-0.066,0.3,0.4,0.182,-0.214,-0.035,0.3,0.4,0.202,-0.212,-0.024,0.3,0.4,0.226,-0.198,-0.008,0.3,0.4,0.245,-0.181,-0.013,0.3,0.4,0.265,-0.164,-0.002,0.3,0.4,0.285,-0.145,0.025,0.3,0.4,0.304,-0.122,0.051,0.3,0.4,0.328,-0.097,0.069,0.3,0.4,0.347,-0.072,0.087,0.3,0.4,0.367,-0.049,0.106,0.3,0.4,0.387,-0.022,0.128,0.3,0.4,0.406,0.005,0.156,0.3,0.4,0.426,-0.09,0.159,0.3,0,0.449,-0.162,0.155,0.3,0,0.469,-0.193,0.154,0.3,0,0.489,-0.217,0.153,0.3,0,-0.489,-0.219,0.153,0.3,0,-0.469,-0.192,0.154,0.3,0,-0.449,-0.161,0.155,0.3,0,-0.426,-0.089,0.159,0.3,0,-0.406,-0.033,0.148,0.3,0.4,-0.387,-0.059,0.122,0.3,0.4,-0.367,-0.086,0.1,0.3,0.4,-0.347,-0.108,0.081,0.3,0.4,-0.324,-0.136,0.061,0.3,0.4,-0.304,-0.157,0.026,0.3,0.4,-0.285,-0.179,0.012,0.3,0.4,-0.265,-0.198,0.015,0.3,0.4,-0.245,-0.215,0,0.3,0.4,-0.226,-0.232,-0.014,0.3,0.4,-0.202,-0.245,-0.03,0.3,0.4,-0.182,-0.248,-0.041,0.3,0.4,-0.163,-0.256,-0.053,0.3,0.4,-0.143,-0.262,-0.063,0.3,0.4,-0.124,-0.267,-0.08,0.3,0.4,-0.1,-0.269,-0.084,0.3,0.4,-0.08,-0.272,-0.093,0.3,0.4,-0.061,-0.276,-0.101,0.3,0.4,-0.041,-0.279,-0.109,0.3,0.4,-0.022,-0.283,-0.114,0.3,0.4,0.002,-0.287,-0.118,0.3,0.4,0.022,-0.283,-0.114,0.3,0.4,0.041,-0.279,-0.109,0.3,0.4,0.061,-0.276,-0.101,0.3,0.4,0.08,-0.272,-0.093,0.3,0.4,0.1,-0.269,-0.084,0.3,0.4,0.124,-0.267,-0.08,0.3,0.4,0.143,-0.262,-0.063,0.3,0.4,0.163,-0.256,-0.053,0.3,0.4,0.182,-0.248,-0.041,0.3,0.4,0.202,-0.245,-0.03,0.3,0.4,0.226,-0.232,-0.014,0.3,0.4,0.245,-0.215,0,0.3,0.4,0.265,-0.198,0.015,0.3,0.4,0.285,-0.179,0.012,0.3,0.4,0.304,-0.157,0.026,0.3,0.4,0.328,-0.132,0.064,0.3,0.4,0.347,-0.108,0.082,0.3,0.4,0.367,-0.086,0.1,0.3,0.4,0.387,-0.059,0.122,0.3,0.4,0.406,-0.033,0.148,0.3,0.4,0.426,-0.089,0.159,0.3,0,0.449,-0.161,0.155,0.3,0,0.469,-0.192,0.154,0.3,0,0.489,-0.219,0.153,0.3,0,-0.489,-0.217,0.153,0.3,0,-0.469,-0.191,0.154,0.3,0,-0.449,-0.16,0.155,0.3,0,-0.426,-0.092,0.159,0.3,0,-0.406,-0.07,0.14,0.3,0.4,-0.387,-0.096,0.116,0.3,0.4,-0.367,-0.122,0.094,0.3,0.4,-0.347,-0.144,0.075,0.3,0.4,-0.324,-0.172,0.033,0.3,0.4,-0.304,-0.192,0.039,0.3,0.4,-0.285,-0.214,0.022,0.3,0.4,-0.265,-0.232,0.007,0.3,0.4,-0.245,-0.249,-0.008,0.3,0.4,-0.226,-0.265,-0.022,0.3,0.4,-0.202,-0.279,-0.037,0.3,0.4,-0.182,-0.282,-0.047,0.3,0.4,-0.163,-0.29,-0.061,0.3,0.4,-0.143,-0.297,-0.074,0.3,0.4,-0.124,-0.302,-0.09,0.3,0.4,-0.1,-0.305,-0.103,0.3,0.4,-0.08,-0.308,-0.116,0.3,0.4,-0.061,-0.313,-0.127,0.3,0.4,-0.041,-0.315,-0.137,0.3,0.4,-0.022,-0.32,-0.145,0.3,0.4,0.002,-0.324,-0.151,0.3,0.4,0.022,-0.32,-0.145,0.3,0.4,0.041,-0.315,-0.137,0.3,0.4,0.061,-0.313,-0.127,0.3,0.4,0.08,-0.308,-0.116,0.3,0.4,0.1,-0.305,-0.103,0.3,0.4,0.124,-0.302,-0.09,0.3,0.4,0.143,-0.297,-0.074,0.3,0.4,0.163,-0.29,-0.061,0.3,0.4,0.182,-0.282,-0.047,0.3,0.4,0.202,-0.279,-0.037,0.3,0.4,0.226,-0.265,-0.022,0.3,0.4,0.245,-0.249,-0.008,0.3,0.4,0.265,-0.232,0.007,0.3,0.4,0.285,-0.214,0.022,0.3,0.4,0.304,-0.192,0.039,0.3,0.4,0.328,-0.168,0.038,0.3,0.4,0.347,-0.144,0.075,0.3,0.4,0.367,-0.122,0.094,0.3,0.4,0.387,-0.096,0.116,0.3,0.4,0.406,-0.07,0.14,0.3,0.4,0.426,-0.092,0.159,0.3,0,0.449,-0.16,0.155,0.3,0,0.469,-0.191,0.154,0.3,0,0.489,-0.217,0.153,0.3,0,-0.489,-0.219,0.153,0.3,0,-0.469,-0.19,0.154,0.3,0,-0.449,-0.16,0.155,0.3,0,-0.426,-0.091,0.159,0.3,0,-0.406,-0.107,0.132,0.3,0.4,-0.387,-0.133,0.107,0.3,0.4,-0.367,-0.159,0.085,0.3,0.4,-0.347,-0.18,0.067,0.3,0.4,-0.324,-0.207,0.046,0.3,0.4,-0.304,-0.227,0.03,0.3,0.4,-0.285,-0.248,0.013,0.3,0.4,-0.265,-0.266,-0.001,0.3,0.4,-0.245,-0.282,-0.016,0.3,0.4,-0.226,-0.299,-0.029,0.3,0.4,-0.202,-0.312,-0.045,0.3,0.4,-0.182,-0.316,-0.059,0.3,0.4,-0.163,-0.324,-0.076,0.3,0.4,-0.143,-0.331,-0.095,0.3,0.4,-0.124,-0.336,-0.116,0.3,0.4,-0.1,-0.34,-0.136,0.3,0.4,-0.08,-0.343,-0.148,0.3,0.4,-0.061,-0.349,-0.167,0.3,0.4,-0.041,-0.352,-0.179,0.3,0.4,-0.022,-0.356,-0.188,0.3,0.4,0.002,-0.361,-0.194,0.3,0.4,0.022,-0.356,-0.188,0.3,0.4,0.041,-0.352,-0.179,0.3,0.4,0.061,-0.349,-0.167,0.3,0.4,0.08,-0.343,-0.148,0.3,0.4,0.1,-0.34,-0.136,0.3,0.4,0.124,-0.336,-0.116,0.3,0.4,0.143,-0.331,-0.095,0.3,0.4,0.163,-0.324,-0.076,0.3,0.4,0.182,-0.316,-0.059,0.3,0.4,0.202,-0.312,-0.045,0.3,0.4,0.226,-0.299,-0.029,0.3,0.4,0.245,-0.282,-0.016,0.3,0.4,0.265,-0.266,-0.001,0.3,0.4,0.285,-0.248,0.013,0.3,0.4,0.304,-0.227,0.03,0.3,0.4,0.328,-0.204,0.049,0.3,0.4,0.347,-0.18,0.067,0.3,0.4,0.367,-0.159,0.085,0.3,0.4,0.387,-0.133,0.107,0.3,0.4,0.406,-0.107,0.132,0.3,0.4,0.426,-0.091,0.159,0.3,0,0.449,-0.16,0.155,0.3,0,0.469,-0.19,0.154,0.3,0,0.489,-0.219,0.153,0.3,0,-0.489,-0.217,0.153,0.3,0,-0.469,-0.19,0.154,0.3,0,-0.449,-0.159,0.155,0.3,0,-0.426,-0.117,0.149,0.3,0.4,-0.406,-0.144,0.12,0.3,0.4,-0.387,-0.17,0.096,0.3,0.4,-0.367,-0.195,0.075,0.3,0.4,-0.347,-0.216,0.056,0.3,0.4,-0.324,-0.243,0.036,0.3,0.4,-0.304,-0.262,0.02,0.3,0.4,-0.285,-0.283,0.004,0.3,0.4,-0.265,-0.3,-0.01,0.3,0.4,-0.245,-0.316,-0.023,0.3,0.4,-0.226,-0.332,-0.038,0.3,0.4,-0.202,-0.346,-0.06,0.3,0.4,-0.182,-0.349,-0.078,0.3,0.4,-0.163,-0.358,-0.1,0.3,0.4,-0.143,-0.365,-0.124,0.3,0.4,-0.124,-0.371,-0.148,0.3,0.4,-0.1,-0.376,-0.171,0.3,0.4,-0.08,-0.379,-0.189,0.3,0.4,-0.061,-0.385,-0.204,0.3,0.4,-0.041,-0.388,-0.216,0.3,0.4,-0.022,-0.393,-0.226,0.3,0.4,0.002,-0.398,-0.236,0.3,0.4,0.022,-0.393,-0.226,0.3,0.4,0.041,-0.388,-0.216,0.3,0.4,0.061,-0.385,-0.204,0.3,0.4,0.08,-0.379,-0.189,0.3,0.4,0.1,-0.376,-0.171,0.3,0.4,0.124,-0.371,-0.148,0.3,0.4,0.143,-0.365,-0.124,0.3,0.4,0.163,-0.358,-0.1,0.3,0.4,0.182,-0.349,-0.078,0.3,0.4,0.202,-0.346,-0.06,0.3,0.4,0.226,-0.332,-0.038,0.3,0.4,0.245,-0.316,-0.023,0.3,0.4,0.265,-0.3,-0.01,0.3,0.4,0.285,-0.283,0.004,0.3,0.4,0.304,-0.262,0.02,0.3,0.4,0.328,-0.239,0.04,0.3,0.4,0.347,-0.216,0.056,0.3,0.4,0.367,-0.195,0.075,0.3,0.4,0.387,-0.17,0.096,0.3,0.4,0.406,-0.144,0.12,0.3,0.4,0.426,-0.117,0.149,0.3,0.4,0.449,-0.159,0.155,0.3,0,0.469,-0.19,0.154,0.3,0,0.489,-0.217,0.153,0.3,0,-0.489,-0.219,0.153,0.3,0,-0.469,-0.193,0.154,0.3,0,-0.449,-0.162,0.155,0.3,0,-0.426,-0.154,0.135,0.3,0.4,-0.406,-0.181,0.107,0.3,0.4,-0.387,-0.207,0.083,0.3,0.4,-0.367,-0.232,0.062,0.3,0.4,-0.347,-0.253,0.045,0.3,0.4,-0.324,-0.278,0.025,0.3,0.4,-0.304,-0.297,0.01,0.3,0.4,-0.285,-0.317,-0.005,0.3,0.4,-0.265,-0.334,-0.018,0.3,0.4,-0.245,-0.35,-0.032,0.3,0.4,-0.226,-0.365,-0.052,0.3,0.4,-0.202,-0.38,-0.08,0.3,0.4,-0.182,-0.383,-0.102,0.3,0.4,-0.163,-0.392,-0.127,0.3,0.4,-0.143,-0.4,-0.154,0.3,0.4,-0.124,-0.406,-0.179,0.3,0.4,-0.1,-0.411,-0.202,0.3,0.4,-0.08,-0.415,-0.22,0.3,0.4,-0.061,-0.421,-0.24,0.3,0.4,-0.041,-0.425,-0.255,0.3,0.4,-0.022,-0.43,-0.268,1,1,0.002,-0.435,-0.276,1,1,0.022,-0.43,-0.268,1,1,0.041,-0.425,-0.255,0.3,0.4,0.061,-0.421,-0.24,0.3,0.4,0.08,-0.415,-0.22,0.3,0.4,0.1,-0.411,-0.202,0.3,0.4,0.124,-0.406,-0.179,0.3,0.4,0.143,-0.4,-0.154,0.3,0.4,0.163,-0.392,-0.127,0.3,0.4,0.182,-0.383,-0.102,0.3,0.4,0.202,-0.38,-0.08,0.3,0.4,0.226,-0.365,-0.052,0.3,0.4,0.245,-0.35,-0.032,0.3,0.4,0.265,-0.334,-0.018,0.3,0.4,0.285,-0.317,-0.005,0.3,0.4,0.304,-0.297,0.01,0.3,0.4,0.328,-0.275,0.028,0.3,0.4,0.347,-0.253,0.045,0.3,0.4,0.367,-0.232,0.062,0.3,0.4,0.387,-0.207,0.083,0.3,0.4,0.406,-0.181,0.107,0.3,0.4,0.426,-0.154,0.135,0.3,0.4,0.449,-0.162,0.155,0.3,0,0.469,-0.193,0.154,0.3,0,0.489,-0.219,0.153,0.3,0,-0.489,-0.217,0.153,0.3,0,-0.469,-0.192,0.154,0.3,0,-0.449,-0.161,0.155,0.3,0,-0.426,-0.192,0.117,0.3,0.4,-0.406,-0.219,0.091,0.3,0.4,-0.387,-0.244,0.068,0.3,0.4,-0.367,-0.268,0.05,0.3,0.4,-0.347,-0.289,0.034,0.3,0.4,-0.324,-0.314,0.014,0.3,0.4,-0.304,-0.332,0.001,0.3,0.4,-0.285,-0.352,-0.013,0.3,0.4,-0.265,-0.368,-0.027,0.3,0.4,-0.245,-0.384,-0.045,0.3,0.4,-0.226,-0.399,-0.069,0.3,0.4,-0.202,-0.413,-0.099,0.3,0.4,-0.182,-0.417,-0.126,0.3,0.4,-0.163,-0.426,-0.152,0.3,0.4,-0.143,-0.434,-0.179,0.3,0.4,-0.124,-0.441,-0.203,0.3,0.4,-0.1,-0.447,-0.226,0.3,0.4,-0.08,-0.451,-0.245,0.3,0.4,-0.061,-0.457,-0.267,1,1,-0.041,-0.461,-0.285,1,1,-0.022,-0.467,-0.301,1,1,0.002,-0.472,-0.312,1,1,0.022,-0.467,-0.3,1,1,0.041,-0.461,-0.285,1,1,0.061,-0.457,-0.267,1,1,0.08,-0.451,-0.245,0.3,0.4,0.1,-0.447,-0.226,0.3,0.4,0.124,-0.441,-0.203,0.3,0.4,0.143,-0.434,-0.179,0.3,0.4,0.163,-0.426,-0.152,0.3,0.4,0.182,-0.417,-0.126,0.3,0.4,0.202,-0.413,-0.099,0.3,0.4,0.226,-0.399,-0.069,0.3,0.4,0.245,-0.384,-0.045,0.3,0.4,0.265,-0.368,-0.027,0.3,0.4,0.285,-0.352,-0.013,0.3,0.4,0.304,-0.332,0.001,0.3,0.4,0.328,-0.31,0.017,0.3,0.4,0.347,-0.289,0.034,0.3,0.4,0.367,-0.268,0.05,0.3,0.4,0.387,-0.244,0.068,0.3,0.4,0.406,-0.219,0.091,0.3,0.4,0.426,-0.192,0.117,0.3,0.4,0.449,-0.161,0.155,0.3,0,0.469,-0.192,0.154,0.3,0,0.489,-0.217,0.153,0.3,0,-0.489,-0.219,0.153,0.3,0,-0.469,-0.191,0.154,0.3,0,-0.449,-0.195,0.134,0.3,0.4,-0.426,-0.229,0.098,0.3,0.4,-0.406,-0.256,0.075,0.3,0.4,-0.387,-0.281,0.056,0.3,0.4,-0.367,-0.305,0.039,0.3,0.4,-0.347,-0.325,0.023,0.3,0.4,-0.324,-0.35,0.006,0.3,0.4,-0.304,-0.367,-0.007,0.3,0.4,-0.285,-0.386,-0.021,0.3,0.4,-0.265,-0.402,-0.037,0.3,0.4,-0.245,-0.417,-0.06,0.3,0.4,-0.226,-0.432,-0.084,0.3,0.4,-0.202,-0.447,-0.118,0.3,0.4,-0.182,-0.451,-0.143,0.3,0.4,-0.163,-0.46,-0.171,0.3,0.4,-0.143,-0.469,-0.195,0.3,0.4,-0.124,-0.476,-0.217,0.3,0.4,-0.1,-0.482,-0.241,0.3,0.4,-0.08,-0.486,-0.26,1,1,-0.061,-0.494,-0.28,1,1,-0.041,-0.498,-0.297,1,1,-0.022,-0.503,-0.309,1,1,0.002,-0.509,-0.314,1,1,0.022,-0.503,-0.309,1,1,0.041,-0.498,-0.296,1,1,0.061,-0.494,-0.279,1,1,0.08,-0.486,-0.26,1,1,0.1,-0.482,-0.241,0.3,0.4,0.124,-0.476,-0.217,0.3,0.4,0.143,-0.469,-0.195,0.3,0.4,0.163,-0.46,-0.171,0.3,0.4,0.182,-0.451,-0.143,0.3,0.4,0.202,-0.447,-0.118,0.3,0.4,0.226,-0.432,-0.084,0.3,0.4,0.245,-0.417,-0.06,0.3,0.4,0.265,-0.402,-0.038,0.3,0.4,0.285,-0.386,-0.021,0.3,0.4,0.304,-0.367,-0.007,0.3,0.4,0.328,-0.346,0.008,0.3,0.4,0.347,-0.325,0.023,0.3,0.4,0.367,-0.305,0.039,0.3,0.4,0.387,-0.281,0.056,0.3,0.4,0.406,-0.256,0.075,0.3,0.4,0.426,-0.229,0.098,0.3,0.4,0.449,-0.195,0.134,0.3,0.4,0.469,-0.191,0.154,0.3,0,0.489,-0.219,0.153,0.3,0,-0.489,-0.217,0.153,0.3,0,-0.469,-0.202,0.146,0.3,0.4,-0.449,-0.233,0.112,0.3,0.4,-0.426,-0.267,0.081,0.3,0.4,-0.406,-0.293,0.062,0.3,0.4,-0.387,-0.318,0.044,0.3,0.4,-0.367,-0.341,0.028,0.3,0.4,-0.347,-0.361,0.014,0.3,0.4,-0.324,-0.385,-0.002,0.3,0.4,-0.304,-0.402,-0.013,0.3,0.4,-0.285,-0.421,-0.029,0.3,0.4,-0.265,-0.437,-0.049,0.3,0.4,-0.245,-0.451,-0.072,0.3,0.4,-0.226,-0.466,-0.098,0.3,0.4,-0.202,-0.48,-0.13,0.3,0.4,-0.182,-0.485,-0.155,0.3,0.4,-0.163,-0.495,-0.18,0.3,0.4,-0.143,-0.503,-0.202,0.3,0.4,-0.124,-0.511,-0.222,0.3,0.4,-0.1,-0.517,-0.244,0.3,0.4,-0.08,-0.522,-0.26,1,1,-0.061,-0.53,-0.274,1,1,-0.041,-0.534,-0.286,1,1,-0.022,-0.54,-0.293,1,1,0.002,-0.546,-0.292,1,1,0.022,-0.54,-0.293,1,1,0.041,-0.534,-0.286,1,1,0.061,-0.53,-0.274,1,1,0.08,-0.522,-0.26,1,1,0.1,-0.517,-0.244,0.3,0.4,0.124,-0.511,-0.222,0.3,0.4,0.143,-0.503,-0.202,0.3,0.4,0.163,-0.495,-0.18,0.3,0.4,0.182,-0.485,-0.155,0.3,0.4,0.202,-0.48,-0.13,0.3,0.4,0.226,-0.466,-0.098,0.3,0.4,0.245,-0.451,-0.072,0.3,0.4,0.265,-0.437,-0.049,0.3,0.4,0.285,-0.421,-0.029,0.3,0.4,0.304,-0.402,-0.013,0.3,0.4,0.328,-0.381,0.001,0.3,0.4,0.347,-0.361,0.014,0.3,0.4,0.367,-0.341,0.028,0.3,0.4,0.387,-0.318,0.044,0.3,0.4,0.406,-0.293,0.062,0.3,0.4,0.426,-0.267,0.081,0.3,0.4,0.449,-0.233,0.112,0.3,0.4,0.469,-0.202,0.146,0.3,0.4,0.489,-0.217,0.153,0.3,0,-0.489,-0.219,0.153,0.3,0,-0.469,-0.24,0.122,0.3,0.4,-0.449,-0.271,0.094,0.3,0.4,-0.426,-0.304,0.069,0.3,0.4,-0.406,-0.33,0.051,0.3,0.4,-0.387,-0.355,0.035,0.3,0.4,-0.367,-0.378,0.02,0.3,0.4,-0.347,-0.397,0.008,0.3,0.4,-0.324,-0.421,-0.007,0.3,0.4,-0.304,-0.437,-0.019,0.3,0.4,-0.285,-0.456,-0.036,0.3,0.4,-0.265,-0.471,-0.057,0.3,0.4,-0.245,-0.485,-0.081,0.3,0.4,-0.226,-0.499,-0.106,0.3,0.4,-0.202,-0.514,-0.135,0.3,0.4,-0.182,-0.519,-0.159,0.3,0.4,-0.163,-0.529,-0.181,0.3,0.4,-0.143,-0.538,-0.2,0.3,0.4,-0.124,-0.546,-0.217,0.3,0.4,-0.1,-0.553,-0.235,0.3,0.4,-0.08,-0.558,-0.249,0.3,0.4,-0.061,-0.566,-0.258,0.3,0.4,-0.041,-0.571,-0.266,1,1,-0.022,-0.577,-0.268,1,1,0.002,-0.583,-0.267,1,1,0.022,-0.577,-0.268,1,1,0.041,-0.571,-0.266,1,1,0.061,-0.566,-0.258,0.3,0.4,0.08,-0.558,-0.249,0.3,0.4,0.1,-0.553,-0.235,0.3,0.4,0.124,-0.546,-0.217,0.3,0.4,0.143,-0.538,-0.2,0.3,0.4,0.163,-0.529,-0.181,0.3,0.4,0.182,-0.519,-0.159,0.3,0.4,0.202,-0.514,-0.135,0.3,0.4,0.226,-0.499,-0.106,0.3,0.4,0.245,-0.485,-0.081,0.3,0.4,0.265,-0.471,-0.057,0.3,0.4,0.285,-0.456,-0.036,0.3,0.4,0.304,-0.437,-0.02,0.3,0.4,0.328,-0.417,-0.004,0.3,0.4,0.347,-0.397,0.008,0.3,0.4,0.367,-0.378,0.02,0.3,0.4,0.387,-0.355,0.035,0.3,0.4,0.406,-0.33,0.051,0.3,0.4,0.426,-0.304,0.069,0.3,0.4,0.449,-0.271,0.094,0.3,0.4,0.469,-0.24,0.122,0.3,0.4,0.489,-0.219,0.153,0.3,0,-0.489,-0.251,0.131,0.3,0.4,-0.469,-0.278,0.106,0.3,0.4,-0.449,-0.309,0.082,0.3,0.4,-0.426,-0.342,0.058,0.3,0.4,-0.406,-0.367,0.042,0.3,0.4,-0.387,-0.392,0.028,0.3,0.4,-0.367,-0.414,0.015,0.3,0.4,-0.347,-0.433,0.003,0.3,0.4,-0.324,-0.456,-0.01,0.3,0.4,-0.304,-0.472,-0.024,0.3,0.4,-0.285,-0.49,-0.042,0.3,0.4,-0.265,-0.505,-0.064,0.3,0.4,-0.245,-0.519,-0.086,0.3,0.4,-0.226,-0.533,-0.109,0.3,0.4,-0.202,-0.547,-0.134,0.3,0.4,-0.182,-0.553,-0.155,0.3,0.4,-0.163,-0.563,-0.174,0.3,0.4,-0.143,-0.572,-0.19,0.3,0.4,-0.124,-0.58,-0.205,0.3,0.4,-0.1,-0.588,-0.219,0.3,0.4,-0.08,-0.594,-0.231,0.3,0.4,-0.061,-0.602,-0.237,0.3,0.4,-0.041,-0.608,-0.239,0.3,0.4,-0.022,-0.614,-0.242,0.3,0.4,0.002,-0.62,-0.238,0.3,0.4,0.022,-0.614,-0.242,0.3,0.4,0.041,-0.608,-0.24,0.3,0.4,0.061,-0.602,-0.237,0.3,0.4,0.08,-0.594,-0.231,0.3,0.4,0.1,-0.588,-0.219,0.3,0.4,0.124,-0.58,-0.205,0.3,0.4,0.143,-0.572,-0.19,0.3,0.4,0.163,-0.563,-0.174,0.3,0.4,0.182,-0.553,-0.155,0.3,0.4,0.202,-0.547,-0.134,0.3,0.4,0.226,-0.533,-0.109,0.3,0.4,0.245,-0.519,-0.086,0.3,0.4,0.265,-0.505,-0.064,0.3,0.4,0.285,-0.49,-0.043,0.3,0.4,0.304,-0.472,-0.024,0.3,0.4,0.328,-0.452,-0.008,0.3,0.4,0.347,-0.433,0.003,0.3,0.4,0.367,-0.414,0.015,0.3,0.4,0.387,-0.392,0.028,0.3,0.4,0.406,-0.367,0.042,0.3,0.4,0.426,-0.342,0.058,0.3,0.4,0.449,-0.309,0.082,0.3,0.4,0.469,-0.278,0.106,0.3,0.4,0.489,-0.251,0.131,0.3,0.4,-0.489,-0.288,0.115,0.3,0.4,-0.469,-0.316,0.092,0.3,0.4,-0.449,-0.346,0.072,0.3,0.4,-0.426,-0.379,0.051,0.3,0.4,-0.406,-0.404,0.037,0.3,0.4,-0.387,-0.429,0.024,0.3,0.4,-0.367,-0.451,0.012,0.3,0.4,-0.347,-0.469,0.001,0.3,0.4,-0.324,-0.492,-0.012,0.3,0.4,-0.304,-0.507,-0.027,0.3,0.4,-0.285,-0.525,-0.045,0.3,0.4,-0.265,-0.539,-0.065,0.3,0.4,-0.245,-0.552,-0.085,0.3,0.4,-0.226,-0.566,-0.105,0.3,0.4,-0.202,-0.581,-0.127,0.3,0.4,-0.182,-0.587,-0.146,0.3,0.4,-0.163,-0.597,-0.161,0.3,0.4,-0.143,-0.606,-0.173,0.3,0.4,-0.124,-0.615,-0.185,0.3,0.4,-0.1,-0.624,-0.197,0.3,0.4,-0.08,-0.629,-0.207,0.3,0.4,-0.061,-0.638,-0.208,0.3,0.4,-0.041,-0.644,-0.212,0.3,0.4,-0.022,-0.65,-0.21,0.3,0.4,0.002,-0.657,-0.205,0.3,0.4,0.022,-0.65,-0.21,0.3,0.4,0.041,-0.644,-0.212,0.3,0.4,0.061,-0.638,-0.208,0.3,0.4,0.08,-0.629,-0.207,0.3,0.4,0.1,-0.624,-0.198,0.3,0.4,0.124,-0.615,-0.185,0.3,0.4,0.143,-0.606,-0.173,0.3,0.4,0.163,-0.597,-0.161,0.3,0.4,0.182,-0.587,-0.146,0.3,0.4,0.202,-0.581,-0.127,0.3,0.4,0.226,-0.566,-0.105,0.3,0.4,0.245,-0.552,-0.085,0.3,0.4,0.265,-0.539,-0.065,0.3,0.4,0.285,-0.525,-0.045,0.3,0.4,0.304,-0.507,-0.027,0.3,0.4,0.328,-0.488,-0.01,0.3,0.4,0.347,-0.469,0.001,0.3,0.4,0.367,-0.451,0.012,0.3,0.4,0.387,-0.429,0.024,0.3,0.4,0.406,-0.404,0.037,0.3,0.4,0.426,-0.379,0.051,0.3,0.4,0.449,-0.346,0.072,0.3,0.4,0.469,-0.316,0.092,0.3,0.4,0.489,-0.288,0.115,0.3,0.4,-0.489,-0.325,0.103,0.3,0.4,-0.469,-0.353,0.083,0.3,0.4,-0.449,-0.384,0.066,0.3,0.4,-0.426,-0.417,0.048,0.3,0.4,-0.406,-0.442,0.035,0.3,0.4,-0.387,-0.466,0.023,0.3,0.4,-0.367,-0.487,0.012,0.3,0.4,-0.347,-0.505,0.002,0.3,0.4,-0.324,-0.527,-0.012,0.3,0.4,-0.304,-0.542,-0.027,0.3,0.4,-0.285,-0.559,-0.044,0.3,0.4,-0.265,-0.573,-0.062,0.3,0.4,-0.245,-0.586,-0.08,0.3,0.4,-0.226,-0.599,-0.096,0.3,0.4,-0.202,-0.614,-0.113,0.3,0.4,-0.182,-0.62,-0.13,0.3,0.4,-0.163,-0.631,-0.141,0.3,0.4,-0.143,-0.641,-0.153,0.3,0.4,-0.124,-0.65,-0.159,0.3,0.4,-0.1,-0.659,-0.169,0.3,0.4,-0.08,-0.665,-0.174,0.3,0.4,-0.061,-0.675,-0.177,0.3,0.4,-0.041,-0.681,-0.176,0.3,0.4,-0.022,-0.687,-0.177,0.3,0.4,0.002,-0.694,-0.172,0.3,0.4,0.022,-0.687,-0.177,0.3,0.4,0.041,-0.681,-0.176,0.3,0.4,0.061,-0.675,-0.177,0.3,0.4,0.08,-0.665,-0.174,0.3,0.4,0.1,-0.659,-0.17,0.3,0.4,0.124,-0.65,-0.16,0.3,0.4,0.143,-0.641,-0.153,0.3,0.4,0.163,-0.631,-0.141,0.3,0.4,0.182,-0.62,-0.13,0.3,0.4,0.202,-0.614,-0.113,0.3,0.4,0.226,-0.599,-0.096,0.3,0.4,0.245,-0.586,-0.08,0.3,0.4,0.265,-0.573,-0.062,0.3,0.4,0.285,-0.559,-0.044,0.3,0.4,0.304,-0.542,-0.027,0.3,0.4,0.328,-0.523,-0.01,0.3,0.4,0.347,-0.505,0.002,0.3,0.4,0.367,-0.487,0.012,0.3,0.4,0.387,-0.466,0.023,0.3,0.4,0.406,-0.442,0.035,0.3,0.4,0.426,-0.417,0.048,0.3,0.4,0.449,-0.384,0.066,0.3,0.4,0.469,-0.353,0.083,0.3,0.4,0.489,-0.325,0.103,0.3,0.4,-0.489,-0.361,0.097,0.3,0.4,-0.469,-0.391,0.079,0.3,0.4,-0.449,-0.422,0.064,0.3,0.4,-0.426,-0.454,0.047,0.3,0.4,-0.406,-0.479,0.035,0.3,0.4,-0.387,-0.503,0.024,0.3,0.4,-0.367,-0.524,0.014,0.3,0.4,-0.347,-0.541,0.005,0.3,0.4,-0.324,-0.563,-0.01,0.3,0.4,-0.304,-0.577,-0.024,0.3,0.4,-0.285,-0.594,-0.039,0.3,0.4,-0.265,-0.607,-0.054,0.3,0.4,-0.245,-0.62,-0.069,0.3,0.4,-0.226,-0.633,-0.083,0.3,0.4,-0.202,-0.648,-0.096,0.3,0.4,-0.182,-0.654,-0.109,0.3,0.4,-0.163,-0.665,-0.116,0.3,0.4,-0.143,-0.675,-0.125,0.3,0.4,-0.124,-0.685,-0.129,0.3,0.4,-0.1,-0.694,-0.137,0.3,0.4,-0.08,-0.701,-0.14,0.3,0.4,-0.061,-0.711,-0.136,0.3,0.4,-0.041,-0.717,-0.139,0.3,0.4,-0.022,-0.724,-0.136,0.3,0.4,0.002,-0.731,-0.131,0.3,0.4,0.022,-0.724,-0.136,0.3,0.4,0.041,-0.717,-0.139,0.3,0.4,0.061,-0.711,-0.136,0.3,0.4,0.08,-0.701,-0.14,0.3,0.4,0.1,-0.694,-0.137,0.3,0.4,0.124,-0.685,-0.129,0.3,0.4,0.143,-0.675,-0.125,0.3,0.4,0.163,-0.665,-0.116,0.3,0.4,0.182,-0.654,-0.109,0.3,0.4,0.202,-0.648,-0.096,0.3,0.4,0.226,-0.633,-0.083,0.3,0.4,0.245,-0.62,-0.069,0.3,0.4,0.265,-0.607,-0.054,0.3,0.4,0.285,-0.594,-0.039,0.3,0.4,0.304,-0.577,-0.024,0.3,0.4,0.328,-0.559,-0.007,0.3,0.4,0.347,-0.541,0.004,0.3,0.4,0.367,-0.524,0.014,0.3,0.4,0.387,-0.503,0.024,0.3,0.4,0.406,-0.479,0.035,0.3,0.4,0.426,-0.454,0.047,0.3,0.4,0.449,-0.422,0.064,0.3,0.4,0.469,-0.391,0.079,0.3,0.4,0.489,-0.361,0.097,0.3,0.4,-0.489,-0.398,0.095,0.3,0.4,-0.469,-0.429,0.079,0.3,0.4,-0.449,-0.46,0.066,0.3,0.4,-0.426,-0.492,0.051,0.3,0.4,-0.406,-0.516,0.039,0.3,0.4,-0.387,-0.54,0.029,0.3,0.4,-0.367,-0.561,0.02,0.3,0.4,-0.347,-0.577,0.01,0.3,0.4,-0.324,-0.598,-0.003,0.3,0.4,-0.304,-0.611,-0.016,0.3,0.4,-0.285,-0.628,-0.029,0.3,0.4,-0.265,-0.641,-0.04,0.3,0.4,-0.245,-0.654,-0.052,0.3,0.4,-0.226,-0.666,-0.063,0.3,0.4,-0.202,-0.681,-0.072,0.3,0.4,-0.182,-0.688,-0.081,0.3,0.4,-0.163,-0.699,-0.085,0.3,0.4,-0.143,-0.71,-0.091,0.3,0.4,-0.124,-0.72,-0.092,0.3,0.4,-0.1,-0.73,-0.097,0.3,0.4,-0.08,-0.737,-0.099,0.3,0.4,-0.061,-0.747,-0.093,0.3,0.4,-0.041,-0.754,-0.092,0.3,0.4,-0.022,-0.761,-0.094,0.3,0.4,0.002,-0.768,-0.088,0.3,0.4,0.022,-0.761,-0.094,0.3,0.4,0.041,-0.754,-0.092,0.3,0.4,0.061,-0.747,-0.093,0.3,0.4,0.08,-0.737,-0.099,0.3,0.4,0.1,-0.73,-0.097,0.3,0.4,0.124,-0.72,-0.092,0.3,0.4,0.143,-0.71,-0.091,0.3,0.4,0.163,-0.699,-0.085,0.3,0.4,0.182,-0.688,-0.081,0.3,0.4,0.202,-0.681,-0.072,0.3,0.4,0.226,-0.666,-0.063,0.3,0.4,0.245,-0.654,-0.052,0.3,0.4,0.265,-0.641,-0.04,0.3,0.4,0.285,-0.628,-0.029,0.3,0.4,0.304,-0.611,-0.016,0.3,0.4,0.328,-0.594,-0.001,0.3,0.4,0.347,-0.577,0.01,0.3,0.4,0.367,-0.561,0.02,0.3,0.4,0.387,-0.54,0.029,0.3,0.4,0.406,-0.516,0.039,0.3,0.4,0.426,-0.492,0.051,0.3,0.4,0.449,-0.46,0.066,0.3,0.4,0.469,-0.429,0.079,0.3,0.4,0.489,-0.398,0.095,0.3,0.4,-0.489,-0.435,0.098,0.3,0.4,-0.469,-0.467,0.083,0.3,0.4,-0.449,-0.498,0.071,0.3,0.4,-0.426,-0.529,0.058,0.3,0.4,-0.406,-0.553,0.048,0.3,0.4,-0.387,-0.577,0.038,0.3,0.4,-0.367,-0.597,0.029,0.3,0.4,-0.347,-0.613,0.019,0.3,0.4,-0.324,-0.634,0.009,0.3,0.4,-0.304,-0.646,-0.003,0.3,0.4,-0.285,-0.663,-0.012,0.3,0.4,-0.265,-0.675,-0.023,0.3,0.4,-0.245,-0.688,-0.028,0.3,0.4,-0.226,-0.7,-0.035,0.3,0.4,-0.202,-0.715,-0.038,0.3,0.4,-0.182,-0.722,-0.049,0.3,0.4,-0.163,-0.733,-0.049,0.3,0.4,-0.143,-0.744,-0.048,0.3,0.4,-0.124,-0.755,-0.045,0.3,0.4,-0.1,-0.765,-0.043,0.3,0.4,-0.08,-0.772,-0.049,0.3,0.4,-0.061,-0.783,-0.042,0.3,0.4,-0.041,-0.79,-0.041,0.3,0.4,-0.022,-0.797,-0.039,0.3,0.4,0.002,-0.805,-0.032,0.3,0.4,0.022,-0.797,-0.039,0.3,0.4,0.041,-0.79,-0.041,0.3,0.4,0.061,-0.783,-0.042,0.3,0.4,0.08,-0.772,-0.049,0.3,0.4,0.1,-0.765,-0.043,0.3,0.4,0.124,-0.755,-0.045,0.3,0.4,0.143,-0.744,-0.048,0.3,0.4,0.163,-0.733,-0.05,0.3,0.4,0.182,-0.722,-0.049,0.3,0.4,0.202,-0.715,-0.038,0.3,0.4,0.226,-0.7,-0.035,0.3,0.4,0.245,-0.688,-0.028,0.3,0.4,0.265,-0.675,-0.023,0.3,0.4,0.285,-0.663,-0.012,0.3,0.4,0.304,-0.646,-0.003,0.3,0.4,0.328,-0.63,0.011,0.3,0.4,0.347,-0.613,0.019,0.3,0.4,0.367,-0.597,0.029,0.3,0.4,0.387,-0.577,0.038,0.3,0.4,0.406,-0.553,0.048,0.3,0.4,0.426,-0.529,0.058,0.3,0.4,0.449,-0.498,0.071,0.3,0.4,0.469,-0.467,0.083,0.3,0.4,0.489,-0.435,0.098,0.3,0.4,-0.489,-0.471,0.106,0.3,0.4,-0.469,-0.505,0.094,0.3,0.4,-0.449,-0.536,0.083,0.3,0.4,-0.426,-0.567,0.071,0.3,0.4,-0.406,-0.59,0.061,0.3,0.4,-0.387,-0.614,0.053,0.3,0.4,-0.367,-0.634,0.046,0.3,0.4,-0.347,-0.649,0.037,0.3,0.4,-0.324,-0.669,0.029,0.3,0.4,-0.304,-0.681,0.019,0.3,0.4,-0.285,-0.697,0.014,0.3,0.4,-0.265,-0.709,0.008,0.3,0.4,-0.245,-0.721,0.003,0.3,0.4,-0.226,-0.733,0.001,0.3,0.4,-0.202,-0.749,0.004,0.3,0.4,-0.182,-0.756,0,0.3,0.4,-0.163,-0.767,0.003,0.3,0.4,-0.143,-0.779,0.008,0.3,0.4,-0.124,-0.79,0.015,0.3,0.4,-0.1,-0.801,0.019,0.3,0.4,-0.08,-0.808,0.019,0.3,0.4,-0.061,-0.819,0.027,0.3,0.4,-0.041,-0.827,0.027,0.3,0.4,-0.022,-0.834,0.021,0.3,0.4,0.002,-0.842,0.029,0.3,0.4,0.022,-0.834,0.021,0.3,0.4,0.041,-0.827,0.027,0.3,0.4,0.061,-0.819,0.027,0.3,0.4,0.08,-0.808,0.019,0.3,0.4,0.1,-0.801,0.018,0.3,0.4,0.124,-0.79,0.015,0.3,0.4,0.143,-0.779,0.008,0.3,0.4,0.163,-0.767,0.003,0.3,0.4,0.182,-0.756,0,0.3,0.4,0.202,-0.749,0.004,0.3,0.4,0.226,-0.733,0.001,0.3,0.4,0.245,-0.721,0.003,0.3,0.4,0.265,-0.709,0.008,0.3,0.4,0.285,-0.697,0.014,0.3,0.4,0.304,-0.681,0.019,0.3,0.4,0.328,-0.665,0.029,0.3,0.4,0.347,-0.649,0.037,0.3,0.4,0.367,-0.634,0.046,0.3,0.4,0.387,-0.614,0.053,0.3,0.4,0.406,-0.59,0.061,0.3,0.4,0.426,-0.567,0.071,0.3,0.4,0.449,-0.536,0.083,0.3,0.4,0.469,-0.505,0.093,0.3,0.4,0.489,-0.471,0.106,0.3,0.4,-0.489,-0.508,0.12,0.3,0.4,-0.469,-0.543,0.111,0.3,0.4,-0.449,-0.574,0.104,0.3,0.4,-0.426,-0.604,0.094,0.3,0.4,-0.406,-0.628,0.087,0.3,0.4,-0.387,-0.651,0.082,0.3,0.4,-0.367,-0.67,0.077,0.3,0.4,-0.347,-0.686,0.07,0.3,0.4,-0.324,-0.705,0.067,0.3,0.4,-0.304,-0.716,0.06,0.3,0.4,-0.285,-0.732,0.063,0.3,0.4,-0.265,-0.743,0.061,0.3,0.4,-0.245,-0.755,0.061,0.3,0.4,-0.226,-0.767,0.064,0.3,0.4,-0.202,-0.782,0.074,0.3,0.4,-0.182,-0.79,0.07,0.3,0.4,-0.163,-0.801,0.078,0.3,0.4,-0.143,-0.813,0.086,0.3,0.4,-0.124,-0.825,0.095,0.3,0.4,-0.1,-0.836,0.1,0.3,0.4,-0.08,-0.844,0.099,0.3,0.4,-0.061,-0.855,0.109,0.3,0.4,-0.041,-0.863,0.108,0.3,0.4,-0.022,-0.871,0.109,0.3,0.4,0.002,-0.879,0.12,0.3,0.4,0.022,-0.871,0.109,0.3,0.4,0.041,-0.863,0.108,0.3,0.4,0.061,-0.855,0.109,0.3,0.4,0.08,-0.844,0.099,0.3,0.4,0.1,-0.836,0.1,0.3,0.4,0.124,-0.825,0.095,0.3,0.4,0.143,-0.813,0.086,0.3,0.4,0.163,-0.801,0.078,0.3,0.4,0.182,-0.79,0.07,0.3,0.4,0.202,-0.782,0.074,0.3,0.4,0.226,-0.767,0.064,0.3,0.4,0.245,-0.755,0.061,0.3,0.4,0.265,-0.743,0.061,0.3,0.4,0.285,-0.732,0.063,0.3,0.4,0.304,-0.716,0.06,0.3,0.4,0.328,-0.701,0.066,0.3,0.4,0.347,-0.686,0.07,0.3,0.4,0.367,-0.67,0.077,0.3,0.4,0.387,-0.651,0.082,0.3,0.4,0.406,-0.628,0.087,0.3,0.4,0.426,-0.604,0.094,0.3,0.4,0.449,-0.574,0.104,0.3,0.4,0.469,-0.543,0.111,0.3,0.4,0.489,-0.508,0.12,0.3,0.4];
  const KEATON = (() => {
    let built = -1;
    const N = COLS * ROWS, seen = new Float32Array(N).fill(1);
    // its camera: in front of it, swinging slowly from one side of its face to the other, a little above
    const cam = (t) => ({ yaw: 0.7 * Math.sin((t * TAU) / 42), pitch: 0.2 + 0.1 * Math.sin((t * TAU) / 58),
      roll: 0.04 * Math.sin(t * 0.07), dist: 3.0 + 0.2 * Math.sin((t * TAU) / 80), tx: 0, ty: 0, tz: 0 });
    const shape = (u, v, h) => {
      const i = (Math.round(v * (ROWS - 1)) * COLS + Math.round(u * (COLS - 1))) * 5, k = 1 + 0.04 * h;
      return [KEATON_P[i] * k, KEATON_P[i + 1] * k, KEATON_P[i + 2] * k, KEATON_P[i + 3], KEATON_P[i + 4]];
    };
    shape.cam = cam;
    return shape;
  })();
  // </keaton>
  // Mario's (StormAmp's own drawings after the user's pictures, 2026-11-09), shared by Flow and Waves: the M emblem;
  // Bowser's emblem (its outline, and the eyes and mouth cut through it); the super star (its points, rounded); the
  // ? on a block (the mark and its dot, a face's -1..1)
  const MARIO_M = [[0, 375], [183, 0], [327, 163], [472, 0], [655, 375], [540, 467], [442, 185], [327, 322], [212, 185], [115, 467]]
    .map(([x, y]) => [(x - 327.5) * 0.00244, -(y - 233.5) * 0.00244]);
  const BW = ([x, y]) => [(x - 1000) * 0.00145, -(y - 560) * 0.00145];
  const bwBoth = (R) => R.concat(R.slice(1, -1).reverse().map(([x, y]) => [2000 - x, y])).map(BW);
  const BOWSER = bwBoth([[1000, 18], [1040, 45], [1070, 88], [1090, 50], [1110, 32], [1160, 70], [1200, 130], [1245, 230], [1265, 238], [1300, 210],
    [1318, 150], [1320, 95], [1365, 125], [1400, 180], [1412, 240], [1395, 300], [1345, 340], [1342, 405], [1395, 420], [1440, 460], [1465, 540],
    [1470, 600], [1445, 690], [1400, 760], [1340, 800], [1300, 880], [1260, 925], [1255, 970], [1262, 1020], [1235, 1070], [1150, 1105], [1060, 1100], [1000, 1082]]);
  const BOWSER_EYE = [[1192, 278], [1215, 330], [1218, 380], [1195, 425], [1070, 425], [1062, 400], [1080, 370], [1120, 350], [1160, 315]];
  const BOWSER_EYES = [BOWSER_EYE.map(BW), BOWSER_EYE.map(([x, y]) => BW([2000 - x, y]))];
  const BOWSER_MOUTH = bwBoth([[1000, 598], [1060, 625], [1098, 632], [1108, 740], [1122, 742], [1150, 705], [1180, 620], [1222, 590], [1285, 528],
    [1322, 590], [1330, 640], [1310, 700], [1265, 765], [1230, 830], [1180, 930], [1140, 860], [1110, 835], [1097, 880], [1095, 940], [1000, 935]]);
  const inBowser = (x, y) => inPoly(x, y, BOWSER) && !BOWSER_EYES.some((p) => inPoly(x, y, p)) && !inPoly(x, y, BOWSER_MOUTH);
  const STAR5 = (R, r) => { const p = []; for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? r : R; p.push([q * Math.cos(a), q * Math.sin(a) - 0.06]); } return p; };
  const Q_MARK = [[-0.55, 0.35], [-0.55, 0.6], [-0.35, 0.8], [0.35, 0.8], [0.55, 0.6], [0.55, 0.15], [0.3, -0.08], [0.15, -0.08], [0.15, -0.3], [-0.15, -0.3],
    [-0.15, 0.05], [0.05, 0.2], [0.2, 0.3], [0.2, 0.45], [0.12, 0.53], [-0.12, 0.53], [-0.2, 0.45], [-0.2, 0.35]];
  const Q_DOT = [[-0.15, -0.45], [0.15, -0.45], [0.15, -0.72], [-0.15, -0.72]];
  const MARIO_STAR = STAR5(0.8, 0.38);
  // <mario> ---- Mario's shapes, solid, in the round (the user: Waves always 3D). The M and Bowser's emblem: solid
  // (slab); the super star: a puffy slab, its eyes; the coin, the ? block and the fire flower: their own below
  // the coin: a disc on its edge, turning: its faces rings in to the middle, the raised ring and the raised bar on
  // both, the rim round it. Rows: the front face 0-13 (middle out), the rim 14-21, the back 22-35 (edge in)
  const COIN = (u, v, h) => {
    const R = Math.round(v * (ROWS - 1)), a = u * TAU, ca = Math.cos(a), sa = Math.sin(a), Tk = 0.1, RO = 0.62;
    let rr, z, q = 0.4, side = -1;
    if (R <= 13) rr = RO * (R / 13);
    else if (R <= 21) { const k = (R - 14) / 7, an = -Math.PI / 2 + k * Math.PI; rr = RO + 0.035 * Math.cos(an); z = Tk * Math.sin(an); q = 0.85; }
    else { rr = RO * ((35 - R) / 13); side = 1; }
    let x = rr * ca, y = rr * sa * 1.12;
    if (R <= 13 || R >= 22) {
      z = side * Tk;
      const ring = Math.abs(rr - RO * 0.8) < 0.04, bar = Math.abs(x) < 0.075 && Math.abs(y) < 0.36 * (1 + 0.15 * h);
      if (ring) { z += side * 0.035; q = 0.95; }
      if (bar) { z += side * 0.075; q = 1; }
    }
    const sp = T * 0.9, cs = Math.cos(sp), sn = Math.sin(sp), bob = 0.05 * Math.sin(T * 1.3);
    return [x * cs - z * sn, y + bob, x * sn + z * cs, q];
  };
  // the ? block: a cube, its edges bright, a raised ? on each of its four sides and a rivet in each corner of them;
  // bumping up with the bass. Columns round its four sides (12 each), rows: the top 0-5 (middle out), the sides 6-29,
  // the bottom 30-35 (edge in)
  const Q_BLOCK = (() => {
    const cam = (t) => ({ yaw: 0.5 * Math.sin((t * TAU) / 40), pitch: 0.3 + 0.08 * Math.sin((t * TAU) / 55),
      roll: 0.03 * Math.sin(t * 0.07), dist: 3.2 + 0.2 * Math.sin((t * TAU) / 80), tx: 0, ty: 0, tz: 0 });
    const ss = (a0, a1, x) => { const k = Math.max(0, Math.min(1, (x - a0) / (a1 - a0))); return k * k * (3 - 2 * k); };
    const shape = (u, v, h) => {
      const R = Math.round(v * (ROWS - 1)), S = 0.58, f4 = u * 4, face = Math.min(3, Math.floor(f4)), fr = f4 - face, w = fr * 2 - 1;
      const sq = [[w, -1], [1, w], [-w, 1], [-1, -w]][face];            // (round the square: x, z; front at z -1)
      let s = 1, y, q = 0.35, out = 0, n = [[0, -1], [1, 0], [0, 1], [-1, 0]][face], ny = 0;
      if (R <= 5) { s = R / 5; y = 1; ny = 1; n = [0, 0]; if (R === 5) q = 0.9; }
      else if (R <= 29) { y = 1 - (2 * (R - 6)) / 23;
        const fx = face === 0 ? w : face === 2 ? -w : face === 1 ? -w : w;   // (across the face, as seen from outside)
        if (Math.abs(w) > 0.94 || R === 6 || R === 29) q = 0.9;          // (its edges)
        if (inPoly(fx, y, Q_MARK) || inPoly(fx, y, Q_DOT)) { out = 0.13; q = 1; }
        for (const cx of [-0.8, 0.8]) for (const cy of [-0.8, 0.8]) if (Math.hypot(fx - cx, y - cy) < 0.09) { q = 1; out = -0.04; } }
      else { s = (35 - R) / 6; y = -1; ny = -1; n = [0, 0]; if (R === 30) q = 0.9; }
      const bump = 0.12 * h * h, spin = T * 0.35, cs = Math.cos(spin), sn = Math.sin(spin);
      const x = sq[0] * s * S * (1 + out), z = sq[1] * s * S * (1 + out);
      // (its sides turned away: hidden; the edges between always shown)
      const C = cam(T), cp = Math.cos(C.pitch), sp = Math.sin(C.pitch), cy = Math.cos(C.yaw), sy = Math.sin(C.yaw), eye = [-cp * sy, -sp, -cp * cy];
      const nx = n[0] * cs - n[1] * sn, nz = n[0] * sn + n[1] * cs, seen = q >= 0.9 && out === 0 ? 1 : ss(-0.1, 0.2, nx * eye[0] + ny * eye[1] + nz * eye[2]);
      return [x * cs - z * sn, y * S + bump, x * sn + z * cs, q, seen];
    };
    shape.cam = cam;
    return shape;
  })();
  // the fire flower: its head a thick round disc, facing out, the red ring round the edge and the yellow ring inside
  // it standing out of the face, the white middle, two eyes; its stem; two leaves curving up and out. One grid: the
  // head rows 0-17, the stem rows 20-27, the leaves rows 30-35 (columns 0-22, 26-48); the rows and columns between
  // hidden, each on its own side's shown neighbour. Once
  const FIRE_FLOWER = (() => {
    const N = COLS * ROWS, P = new Float32Array(N * 3), qs = new Float32Array(N), vis = new Uint8Array(N), fd = new Float32Array(N).fill(1), hk = new Float32Array(N), nr = new Float32Array(N * 3);
    const set = (r, c, p, q, f, k) => { const i = r * COLS + c; P[i * 3] = p[0]; P[i * 3 + 1] = p[1]; P[i * 3 + 2] = p[2]; qs[i] = q; fd[i] = f; hk[i] = k || 0; vis[i] = 1; };
    const HY = 0.3;
    // the head: its face in rings out from the middle (rows 0-11: the white middle, its edge, the yellow ring, its
    // edge, the red ring out to the rim), its back domed (rows 12-17, the rim back in)
    const RHO = [0.06, 0.2, 0.33, 0.42, 0.47, 0.6, 0.71, 0.76, 0.86, 0.94, 0.985, 1], BACK = [0.92, 0.75, 0.55, 0.36, 0.18, 0.04];
    for (let r = 0; r < 18; r++) for (let c = 0; c < COLS; c++) {
      const a = (c / 48) * TAU, front = r < 12, p = front ? RHO[r] : BACK[r - 12], x = Math.cos(a) * 0.72 * p, y = Math.sin(a) * 0.56 * p;
      let z, q, f;
      if (front) {
        if (p <= 0.42) { z = -0.1; q = 0.25; f = 0.15; }                                                   // (the white middle)
        else if (p <= 0.74) { z = -0.1 - 0.07 * Math.sin((Math.PI * (p - 0.42)) / 0.32); q = 0.85; f = 1; }   // (the yellow ring, standing out)
        else { z = -0.12 * Math.cos(((p - 0.74) / 0.26) * Math.PI / 2) - 0.06 * Math.sin((Math.PI * (p - 0.74)) / 0.26); q = 0.55; f = 0.5; }   // (the red ring, out over the rim)
        if (r === 3 || r === 7) f = 1;
        for (const ex of [-0.17, 0.17]) if (Math.abs(x - ex) < 0.045 && Math.abs(y) < 0.13) { q = 1; f = 1; z -= 0.02; }   // (the eyes)
      } else { z = 0.14 * Math.sqrt(1 - p * p); q = 0.4; f = 0.35; }
      const n = front ? [x * 0.4, y * 0.4, -1] : [x, y, 1];
      set(r, c, [x, y + HY, z], q, f, 0.06); nr.set(n, (r * COLS + c) * 3);
    }
    for (let r = 20; r < 28; r++) for (let c = 0; c < COLS; c++) {               // the stem
      const a = (c / 48) * TAU, y = HY - 0.52 - ((r - 20) / 7) * 0.4;
      set(r, c, [0.075 * Math.cos(a), y, 0.075 * Math.sin(a)], 0.6, 0.6);
    }
    for (const [sx, c0] of [[-1, 0], [1, 26]]) for (let j = 0; j < 23; j++) {   // the leaves: along, and across from edge to edge
      const f = j / 22, ctrl = [sx * 0.42, -0.98], b0 = [sx * 0.07, -0.86], b1 = [sx * 0.95, -0.45];
      const px = (1 - f) ** 2 * b0[0] + 2 * (1 - f) * f * ctrl[0] + f * f * b1[0], py = (1 - f) ** 2 * b0[1] + 2 * (1 - f) * f * ctrl[1] + f * f * b1[1];
      const tx = 2 * (1 - f) * (ctrl[0] - b0[0]) + 2 * f * (b1[0] - ctrl[0]), ty = 2 * (1 - f) * (ctrl[1] - b0[1]) + 2 * f * (b1[1] - ctrl[1]), tl = Math.hypot(tx, ty);
      const n = [-ty / tl, tx / tl], w = 0.19 * Math.sin(Math.PI * f) ** 0.8;
      for (let r = 30; r < 36; r++) {
        const k = ((r - 30) / 5) * 2 - 1;
        set(r, c0 + j, [px + n[0] * w * k, py + n[1] * w * k, -0.05 * (1 - k * k) * Math.sin(Math.PI * f)], Math.abs(k) < 0.25 ? 0.9 : 0.6, Math.abs(k) < 0.25 ? 1 : 0.6, 0.1);
      }
    }
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {             // (what's hidden: on a shown neighbour)
      const i = r * COLS + c;
      if (vis[i]) continue;
      for (const [dr, dc] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const rr = r + dr, cc = c + dc, j = rr * COLS + cc;
        if (rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS || vis[j] !== 1) continue;
        for (let x = 0; x < 3; x++) P[i * 3 + x] = P[j * 3 + x];
        vis[i] = 2; break;
      }
    }
    const cam = (t) => ({ yaw: 0.6 * Math.sin((t * TAU) / 44), pitch: 0.08 + 0.1 * Math.sin((t * TAU) / 60),
      roll: 0.04 * Math.sin(t * 0.06), dist: 3.1 + 0.2 * Math.sin((t * TAU) / 85), tx: 0, ty: -0.05, tz: 0 });
    const ss = (a0, a1, x) => { const k = Math.max(0, Math.min(1, (x - a0) / (a1 - a0))); return k * k * (3 - 2 * k); };
    let built = -1, eye = [0, 0, -1];
    const shape = (u, v, h) => {
      if (built !== T) { built = T; const C = cam(T), cp = Math.cos(C.pitch); eye = [-cp * Math.sin(C.yaw), -Math.sin(C.pitch), -cp * Math.cos(C.yaw)]; }
      const i = Math.round(v * (ROWS - 1)) * COLS + Math.round(u * (COLS - 1)), k = 1 + hk[i] * h;
      const seen = i < 18 * COLS ? ss(-0.1, 0.2, nr[i * 3] * eye[0] + nr[i * 3 + 1] * eye[1] + nr[i * 3 + 2] * eye[2]) : 1;   // (the head's far side hidden)
      return [P[i * 3] * k, P[i * 3 + 1] * k, P[i * 3 + 2] * k, qs[i], vis[i] === 1 ? fd[i] * seen : 0];
    };
    shape.cam = cam;
    return shape;
  })();
  // </mario>
  // <mario2> ---- more of Mario's (2026-11-10, after the user's pictures; Peach's Castle from the user's 3D print
  // model): Luigi's L, the super mushroom, the piranha plant in its pipe, Peach's Castle; solid, in
  // the round. built(): a model put on the grid once: fill(set, P, norm) gives each shown point (row, column, [x, y, z], colour,
  // brightness, its outward direction or none: always seen); the rest hidden, each on a shown neighbour. Its own
  // camera; its far side hidden; move(t, level) turning it (a) and lifting it (dy); live(r, c, level) redoing a point
  // each frame (null: as built). level: the music, smoothed, over the whole of it
  function built(fill, cam, move, live) {
    const N = COLS * ROWS, P = new Float32Array(N * 3), qs = new Float32Array(N), vis = new Uint8Array(N), fd = new Float32Array(N), nr = new Float32Array(N * 3);
    const set = (r, c, p, q, f, n) => { const i = r * COLS + c; P[i * 3] = p[0]; P[i * 3 + 1] = p[1]; P[i * 3 + 2] = p[2]; qs[i] = q; fd[i] = f; vis[i] = 1;
      if (n) norm(r, c, n); };
    const norm = (r, c, n) => { const i = (r * COLS + c) * 3, l = Math.hypot(n[0], n[1], n[2]) || 1; nr[i] = n[0] / l; nr[i + 1] = n[1] / l; nr[i + 2] = n[2] / l; };
    fill(set, P, norm);
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {             // (what's hidden: on a shown neighbour)
      const i = r * COLS + c;
      if (vis[i]) continue;
      for (const [dr, dc] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const rr = r + dr, cc = c + dc, j = rr * COLS + cc;
        if (rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS || vis[j] !== 1) continue;
        for (let x = 0; x < 3; x++) P[i * 3 + x] = P[j * 3 + x];
        vis[i] = 2; break;
      }
    }
    const ss = (a0, a1, x) => { const k = Math.max(0, Math.min(1, (x - a0) / (a1 - a0))); return k * k * (3 - 2 * k); };
    let at = -1, eye = [0, 0, -1], cs = 1, sn = 0, dy = 0, sum = 0, cnt = 0, lvl = 0;
    const shape = (u, v, h) => {
      if (at !== T) {
        at = T; lvl = cnt ? lvl * 0.6 + 0.4 * (sum / cnt) : 0; sum = 0; cnt = 0;
        const C = cam(T), cp = Math.cos(C.pitch); eye = [-cp * Math.sin(C.yaw), -Math.sin(C.pitch), -cp * Math.cos(C.yaw)];
        const m = move ? move(T, lvl) : null, a = m ? m.a || 0 : 0; cs = Math.cos(a); sn = Math.sin(a); dy = m ? m.dy || 0 : 0;
      }
      sum += h; cnt++;
      const r = Math.round(v * (ROWS - 1)), c = Math.round(u * (COLS - 1)), i = r * COLS + c, o = live ? live(r, c, lvl) : null;
      let px, py, pz, q, f, n0, n1, n2;
      if (o) { [px, py, pz] = o[0]; q = o[1]; f = o[2]; [n0, n1, n2] = o[3] || [0, 0, 0]; }
      else { px = P[i * 3]; py = P[i * 3 + 1]; pz = P[i * 3 + 2]; q = qs[i]; f = vis[i] === 1 ? fd[i] : 0; n0 = nr[i * 3]; n1 = nr[i * 3 + 1]; n2 = nr[i * 3 + 2]; }
      const seen = n0 || n1 || n2 ? ss(-0.1, 0.2, (n0 * cs - n2 * sn) * eye[0] + n1 * eye[1] + (n0 * sn + n2 * cs) * eye[2]) : 1;
      return [px * cs - pz * sn, py + dy, px * sn + pz * cs, q, f * seen];
    };
    shape.cam = cam;
    return shape;
  }
  const camSway = (yaw, pitch, dist, ty) => (t) => ({ yaw: yaw * Math.sin((t * TAU) / 44), pitch: pitch + 0.08 * Math.sin((t * TAU) / 60),
    roll: 0.03 * Math.sin(t * 0.06), dist: dist + 0.2 * Math.sin((t * TAU) / 85), tx: 0, ty, tz: 0 });
  // Goku's Namek ship. The closed hull, ports, hatch and landing gear occupy separate mesh bands.
  const CAPSULE_SHIP = (() => {
    const radius = 0.77, height = 0.83, center = 0.12;
    const latitudes = [1.57, 1.38, 1.19, 1, 0.87, 0.81, 0.73, 0.54, 0.33, 0.12,
      -0.07, -0.13, -0.29, -0.45, -0.54, -0.74, -0.98, -1.22, -1.57];
    const hull = (a, b, lift = 0) => {
      const n = [Math.sin(a) * Math.cos(b), Math.sin(b), -Math.cos(a) * Math.cos(b)];
      return [[n[0] * (radius + lift), center + n[1] * (height + lift), n[2] * (radius + lift)], n];
    };
    return built((set) => {
      latitudes.forEach((b, r) => {
        for (let c = 0; c < COLS; c++) {
          const a = (c / 48 - 0.5) * TAU;
          const frame = [4, 6, 10, 14].includes(r);
          const belt = r >= 11 && r <= 13;
          const hatch = b < 0.21 && b > -0.65 && Math.abs(a) < 0.24;
          const [p, n] = hull(a, b, frame ? 0.012 : 0);
          set(r, c, p, frame ? 0.88 : 0.28, hatch ? 0.13 : frame ? 0.88 : belt ? 0.21 : 0.48, n);
        }
      });
      // The port rims sit against the hull, with the glass set back inside them.
      for (let i = 0; i < 6; i++) {
        const a = (i + 0.5) * TAU / 6 - Math.PI;
        for (let r = 0; r < 3; r++) for (let c = 0; c < 6; c++) {
          const ang = c * TAU / 5, scale = [1, 0.71, 0.24][r];
          const [p, n] = hull(a + 0.145 * scale * Math.cos(ang),
            -0.33 + 0.135 * scale * Math.sin(ang), [0.016, 0.031, 0.021][r]);
          set(21 + r, 8 * i + c, p, r === 1 ? 1 : 0.62, r === 2 ? 0.38 : 1, n);
        }
      }
      // Three nested profiles wrap the arched hatch around the curved front.
      const arch = Array.from({ length: 11 }, (_, i) => {
        const a = i * Math.PI / 10;
        return [-0.245 * Math.cos(a), -0.09 + 0.35 * Math.sin(a)];
      });
      arch.push([0.245, -0.25], [0.245, -0.43], [0.245, -0.59], [0.123, -0.59],
        [0, -0.59], [-0.123, -0.59], [-0.245, -0.59], [-0.245, -0.43], [-0.245, -0.25], arch[0]);
      for (let r = 0; r < 3; r++) arch.forEach(([a, b], c) => {
        const scale = 1 - 0.09 * r;
        const [p, n] = hull(a * scale, -0.16 + (b + 0.16) * scale, 0.023 + 0.008 * r);
        set(26 + r, c, p, r === 1 ? 0.97 : 0.62, r === 1 ? 1 : 0.64, n);
      });
      // Recessed concentric rings under the hull mark the engine bell.
      for (let r = 0; r < 3; r++) for (let c = 0; c <= 16; c++) {
        const a = c * TAU / 16, radiusAt = [0.19, 0.23, 0.15][r];
        set(26 + r, 23 + c, [radiusAt * Math.cos(a), -0.67 - 0.045 * r,
          radiusAt * Math.sin(a)], r === 1 ? 0.9 : 0.56, 0.83);
      }
      // Four broad fairings taper to short struts and flared landing pads.
      const gear = [[0.57, -0.48, 0.15, 0.22], [0.69, -0.58, 0.13, 0.18],
        [0.72, -0.65, 0.075, 0.083], [0.76, -0.87, 0.062, 0.07], [0.77, -0.92, 0.14, 0.115]];
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + i * Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a);
        gear.forEach(([offset, y, across, along], r) => {
          for (let c = 0; c <= 8; c++) {
            const b = c * TAU / 8, out = offset + along * Math.cos(b), side = across * Math.sin(b);
            set(31 + r, i * 11 + c, [out * ca - side * sa, y, out * sa + side * ca],
              r === 0 || r === 4 ? 0.89 : 0.54, 0.89, [ca * Math.cos(b) - sa * Math.sin(b), 0.26, sa * Math.cos(b) + ca * Math.sin(b)]);
          }
        });
      }
    }, camSway(0.64, -0.11, 2.85, 0),
    (t, level) => ({ a: 0.16 + 0.14 * Math.sin(t * 0.37), dy: 0.025 * Math.sin(t * 1.5) + 0.073 * level }));
  })();
  // the super mushroom: its cap, round, its spots (one big on the top at the front, one each side, one at the back),
  // under the cap, its stem, its two eyes on the front of it; bouncing with the music. Rows: the cap 0-19, under it
  // 20-23, the stem 24-35
  const MUSHROOM = built((set) => {
    const spots = [[0, 0.55, -0.83, 0.6], [0.98, 0.18, -0.08, 0.48], [-0.98, 0.18, -0.08, 0.48], [0, 0.62, 0.78, 0.5]].map(([x, y, z, rad]) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l, Math.cos(rad), Math.cos(rad - 0.09)]; });
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const a = (c / 48) * TAU, ca = Math.cos(a), sa = Math.sin(a);
      if (r <= 19) {
        const b = 0.05 + (r / 19) * 1.9, d = [Math.sin(b) * ca, Math.cos(b), Math.sin(b) * sa];
        let q = 0.3, f = 0.12, k = 1;
        for (const s of spots) { const dt = d[0] * s[0] + d[1] * s[1] + d[2] * s[2]; if (dt > s[3]) { q = 1; f = dt < s[4] ? 1 : 0.7; k = 1.03; } }
        set(r, c, [0.95 * k * d[0], 0.15 + 0.75 * k * d[1], 0.95 * k * d[2]], q, f, d);
      } else if (r <= 23) {
        const k = (r - 20) / 3, rr = 0.86 - 0.34 * k;
        set(r, c, [rr * ca, -0.13 + 0.03 * k, rr * sa], 0.3, 0.2, [0, -1, 0]);
      } else {
        const k = (r - 24) / 11, y = -0.1 - 0.85 * k;
        let rr = 0.5 * (1 + 0.12 * Math.sin(Math.PI * Math.min(1, k / 0.85))) * (k > 0.75 ? Math.sqrt(1 - 0.92 * ((k - 0.75) / 0.25) ** 2) : 1), q = 0.75, f = 0.16;
        const x = rr * ca;
        if (sa < 0 && y < -0.3 && y > -0.64 && (Math.abs(x - 0.15) < 0.05 || Math.abs(x + 0.15) < 0.05)) { q = 1; f = 1; rr *= 0.97; }   // (its eyes)
        set(r, c, [rr * ca, y, rr * sa], q, f, [ca, k > 0.75 ? -0.6 : 0, sa]);
      }
    }
  }, camSway(0.55, -0.2, 3.1, 0), (t, l) => ({ a: 0, dy: 0.1 * l * l + 0.03 * Math.sin(t * 1.4) }));
  // the piranha plant in its pipe: its head a ball, its mouth a V open across the top (the white lips round it, the
  // teeth along them, the inside dark), white spots; chomping with the music, bobbing; its stem; two leaves, out
  // over the pipe's rim; the pipe, its rim, the dark inside. Rows: the head 0-11 and the stem 12-18 (each frame), the
  // leaves 21-25 (columns 0-22, 26-48), the pipe 28-35; the rows and columns between hidden
  const PIRANHA = (() => {
    const RX = 0.34, RY = 0.3, RZ = 0.3, ST = 0.055;
    const spots = [[0, -0.6, -0.8], [0.6, -0.35, -0.72], [-0.6, -0.35, -0.72], [0.88, 0.05, -0.47], [-0.88, 0.05, -0.47], [0.9, -0.1, 0.42], [-0.9, -0.1, 0.42], [0, -0.6, 0.8]]
      .map(([x, y, z]) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; });
    let hy = 0.62, chomp = 0, at = -1;
    const live = (r, c, l) => {
      if (r > 17) return null;
      if (at !== T) { at = T; hy = 0.62 + 0.03 * Math.sin(T * 1.7) + 0.06 * l; chomp = 0.25 + 0.75 * Math.min(1, l * 1.6) * (0.5 + 0.5 * Math.sin(T * 5)); }
      const a = (c / 48) * TAU, ca = Math.cos(a), sa = Math.sin(a);
      if (r >= 12) {                                                              // (the stem, from under the head down into the pipe)
        const k = (r - 12) / 6, y = (hy - RY * 0.985) * (1 - k) + 0.04 * k;
        return [[ST * ca, y, ST * sa], 0.65, 0.6, [ca, 0, sa]];
      }
      const b = 0.08 + (r / 11) * (Math.PI - 0.25), d = [Math.sin(b) * ca, Math.cos(b), Math.sin(b) * sa];
      const ym = -0.3 + 0.95 * Math.abs(d[0]) - 0.3 * chomp, e = d[1] - ym;
      if (e > 0.1) return [[d[0] * RX * 0.92, hy + ym * RY - 0.03, d[2] * RZ * 0.92], 0.1, 0.25];                  // (inside its mouth)
      if (e > -0.1) {                                                                                               // (its lips; its teeth)
        const tooth = e > 0.02 && c % 3 === 0;
        return [[d[0] * RX * (tooth ? 0.97 : 1.1), hy + d[1] * RY * 1.1 + (tooth ? 0.07 : 0), d[2] * RZ * (tooth ? 0.97 : 1.1)], 1, 1];
      }
      let q = 0.5, f = 0.3;
      for (const s of spots) if (d[0] * s[0] + d[1] * s[1] + d[2] * s[2] > 0.95) { q = 1; f = 1; }
      return [[d[0] * RX, hy + d[1] * RY, d[2] * RZ], q, f, d];
    };
    return built((set) => {
      for (let c = 0; c < COLS; c++) { const a = (c / 48) * TAU; set(18, c, [ST * Math.cos(a), 0.04, ST * Math.sin(a)], 0.65, 0.6, [Math.cos(a), 0, Math.sin(a)]); }
      for (const [sx, c0] of [[-1, 0], [1, 26]]) for (let j = 0; j < 23; j++) {   // the leaves: out along, and across from edge to edge
        const f = j / 22, x = sx * (0.06 + 0.74 * f), y = 0.2 - 0.08 * Math.sin(Math.PI * f) + 0.1 * f * f;
        const w = 0.15 * Math.sin(Math.PI * f) ** 0.6 * (1 + 0.15 * Math.abs(Math.sin(f * Math.PI * 5)));
        for (let r = 21; r < 26; r++) {
          const k = ((r - 21) / 4) * 2 - 1;
          set(r, c0 + j, [x, y + w * k * 0.45, -w * k * 0.89], r === 23 ? 0.9 : 0.6, r === 23 ? 0.95 : 0.55);
        }
      }
      const PIPE = [[0.31, 0.0, 0.15, 0.3], [0.33, 0.09, 0.95, 1], [0.44, 0.09, 0.95, 1], [0.45, -0.08, 0.55, 0.55], [0.45, -0.25, 0.9, 0.95], [0.36, -0.26, 0.7, 0.7], [0.36, -0.62, 0.5, 0.5], [0.36, -1.0, 0.8, 0.9]];
      PIPE.forEach(([rr, y, q, f], k) => { for (let c = 0; c < COLS; c++) { const a = (c / 48) * TAU;
        set(28 + k, c, [rr * Math.cos(a), y, rr * Math.sin(a)], q, f, k < 3 ? null : [Math.cos(a), 0, Math.sin(a)]); } });
    }, camSway(0.55, -0.15, 3.3, -0.02), null, live);
  })();
  // Luigi's L (the user's picture, 2026-11-10: its upright leaning a little, its foot rising to the right), a solid
  // block, bevelled: each row an outline of it, inset (the front: four, in to its middle; the bevel round; the side;
  // the back, never seen), each column across from its edge in; its corners on columns of their own. Jumping with
  // the music. (Was a plate(): its foot's rows crammed, torn where it met the upright)
  const LUIGI_L = [[123, 67], [221, 67], [213, 364], [404, 354], [407, 450], [136, 450]].map(([x, y]) => [(x - 265) * 0.0042, -(y - 258.5) * 0.0042]);
  const LUIGI_SOLID = built((set) => {
    const V = LUIGI_L, n = V.length, segs = [3, 11, 7, 3, 10, 14];             // (each edge's columns: 48 round)
    let area = 0; for (let i = 0; i < n; i++) { const a = V[i], b = V[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
    const sg = area > 0 ? 1 : -1, nin = V.map((a, i) => { const b = V[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); return [(-dy / l) * sg, (dx / l) * sg]; });
    const inset = (d) => V.map((p, i) => { const a = nin[(i + n - 1) % n], b = nin[i], k = d / (1 + a[0] * b[0] + a[1] * b[1]); return [p[0] + (a[0] + b[0]) * k, p[1] + (a[1] + b[1]) * k]; });
    const at = (Q, c) => { let e = 0, k = c; while (k > segs[e]) { k -= segs[e]; e++; } if (e >= n) { e = n - 1; k = segs[e]; }
      const a = Q[e], b = Q[(e + 1) % n], f = k / segs[e]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
    const outN = (c) => { let e = 0, k = c; while (k > segs[e]) { k -= segs[e]; e++; } if (e >= n) e = n - 1;
      const m = k === 0 ? [(nin[e][0] + nin[(e + n - 1) % n][0]) / 2, (nin[e][1] + nin[(e + n - 1) % n][1]) / 2] : nin[e]; return [-m[0], -m[1]]; };
    const t = 0.12, b = 0.045, dm = 0.15, P = [];                              // (half its thickness, its bevel, how far in)
    for (let i = 0; i < 19; i++) P.push([dm - ((dm - b) * i) / 18, t, 0, 0, 1, 0.3]);                     // (the back, never seen)
    for (let i = 1; i <= 3; i++) { const a = (Math.PI / 2) * (1 - i / 4); P.push([b - b * Math.cos(a), t - b + b * Math.sin(a), Math.cos(a), 0, Math.sin(a), 0.5]); }
    for (let i = 0; i <= 4; i++) P.push([0, (t - b) - ((2 * (t - b)) * i) / 4, 1, 0, 0, 0.4]);          // (the side)
    for (let i = 1; i <= 4; i++) { const a = (Math.PI / 2) * (i / 5); P.push([b - b * Math.cos(a), -(t - b) - b * Math.sin(a), Math.cos(a), 0, -Math.sin(a), 0.6]); }
    for (let i = 0; i < 5; i++) P.push([b + ((dm - b) * i) / 4, -t, 0, 0, -1, i === 0 ? 1 : i === 4 ? 0.8 : 0.5]);   // (its front: the edge bright, in to its middle)
    for (let r = 0; r < 36; r++) {
      const [d, z, ko, , kz, f] = P[r], Q = inset(d);
      for (let c = 0; c < 49; c++) { const p = at(Q, c), o = outN(c); set(r, c, [p[0], p[1], z], kz < 0 ? 1 : 0.6, f, [o[0] * ko, o[1] * ko, kz]); }
    }
  }, camSway(0.5, -0.06, 3.0, 0), (t, l) => ({ a: 0, dy: 0.1 * l * l }));
  // Peach's Castle (after the model the user pointed to, 2026-11-10: Sketchfab, "Peach's Castle - Super Mario", by
  // Luis13; its proportions measured off its picture, from the front), made of clean parts: the tower in the middle,
  // turned (its flagpole, its pointed roof, its drum); the castle under it in tiers, round it (the upper block, its
  // roof; a ledge; the middle, its walls; the red roof skirting it; its walls, down), the gatehouse out from its front
  // (the door, dark; her window over it); the two big towers at the front corners (their flagpoles, pointed roofs,
  // battlements round under them, their walls, wider at the foot). In the picture's own measure (its pixels). Swaying,
  // lifting a little with the music. Columns: the tower 0-16, the castle 19-31 (its rows round it), the corner
  // towers 34-48 (the left rows 0-16, the right 19-35)
  const PEACH_CASTLE = built((set) => {
    const K = 0.0044, X = (x) => x * K, Y = (py) => -(py - 280) * K;
    const res = (pts, m) => {                                                  // (a profile put on m rows: its corners kept)
      const L = []; for (let i = 0; i + 1 < pts.length; i++) L.push(Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]));
      const k = L.map(() => 1); let left = m - 1 - L.length;
      while (left-- > 0) { let bi = 0, bv = -1; for (let i = 0; i < L.length; i++) { const v = L[i] / k[i]; if (v > bv) { bv = v; bi = i; } } k[bi]++; }
      const out = [];
      for (let i = 0; i < L.length; i++) for (let j = 0; j < k[i]; j++) { const f = j / k[i]; out.push([pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f, j === 0]); }
      out.push([...pts[pts.length - 1], true]); return out;
    };
    const rev = (r0, c0, c1, prof, cx, cz) => {                               // (a turned part: rows down its profile, columns round)
      for (let i = 0; i < prof.length; i++) {
        const [R, py, sharp] = prof[i], a = prof[Math.max(0, i - 1)], b = prof[Math.min(prof.length - 1, i + 1)];
        const dR = b[0] - a[0], dY = -(b[1] - a[1]), nr = -dY, ny = dR, roof = i > 0 && b[0] > a[0] + 2 && py < prof[prof.length - 1][1] - 60;
        for (let c = c0; c <= c1; c++) { const ph = (TAU * (c - c0)) / (c1 - c0), s = Math.sin(ph), co = Math.cos(ph);
          set(r0 + i, c, [X(cx + R * s), Y(py), X(cz - R * co)], roof ? 1 : 0.5, sharp ? 0.95 : R < 1 ? 0.8 : 0.4, R < 1 ? null : [nr * s, ny, -nr * co]); }
      }
    };
    // the tower in the middle
    rev(0, 0, 16, res([[0, 86], [0, 118], [14, 134], [27, 151], [37, 166], [43, 178], [33, 180], [33, 240]], 36), 0, 10);
    // the castle under it: rows round it (its left side, its front, its right), columns down its tiers
    const W = 140, D = 100, tiers = [[0.25, 235], [0.6, 272], [0.6, 302], [0.9, 306], [0.9, 340], [1.04, 376], [1, 379], [1, 394], [1, 409], [1, 423], [1, 437], [1, 452], [1.02, 455]];
    const round = [];
    for (let i = 0; i <= 7; i++) round.push([-W, D - (2 * D * i) / 7, -1, 0]);
    for (let i = 1; i <= 20; i++) round.push([-W + (2 * W * i) / 21, -D, 0, -1]);
    for (let i = 0; i <= 7; i++) round.push([W, -D + (2 * D * i) / 7, 1, 0]);
    round[7][3] = -1; round[28][2] = 1;                                        // (the front corners, between)
    const gate = (x, py) => Math.abs(x) < 16 && py > 412 ? 2 : Math.abs(x) < 12 && py > 345 && py < 385 ? 3 : Math.abs(x) < 46 && py > 318 + Math.abs(x) * 0.55 ? 1 : 0;
    const st = (r, c) => { const [x, z] = round[r]; return z === -D && c >= 6 && c < 12 ? gate(x, tiers[c][1]) : 0; };
    for (let r = 0; r < 36; r++) for (let c = 0; c <= 12; c++) {
      const [x, z, nx, nz] = round[r], [s, py] = tiers[c], g = st(r, c), a = tiers[Math.max(0, c - 1)], b = tiers[Math.min(12, c + 1)];
      const dS = (b[0] - a[0]) * W, dY = -(b[1] - a[1]), up = dS / (Math.hypot(dS, dY) || 1), out = -dY / (Math.hypot(dS, dY) || 1);
      const roof = c <= 1 || c === 5, edge = [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]].some(([i, j]) => i >= 0 && i < 36 && j >= 0 && j <= 12 && st(i, j) !== g);
      const f = g === 2 ? 0.12 : g === 3 ? 1 : edge || c === 1 || c === 3 || c === 5 || c === 12 ? 0.95 : 0.35;
      set(r, 19 + c, [X(x * s), Y(py), X(z * s - (g ? 16 : 0) + (g === 2 ? 6 : 0))], roof ? 1 : g === 3 ? 0.2 : 0.55, f, [nx * out, up, nz * out]);
    }
    // the big towers at its front corners
    const corner = res([[0, 190], [0, 224], [18, 244], [33, 266], [45, 287], [54, 305], [56, 307], [56, 323], [46, 323], [46, 398], [52, 402], [54, 452]], 17);
    rev(0, 34, 48, corner, -171, -92);
    rev(19, 34, 48, corner, 171, -92);
  }, camSway(0.5, -0.14, 3.2, 0), (t, l) => ({ a: 0, dy: 0.05 * l }));
  // </mario2>
  // <mario3> ---- the Bob-omb (2026-11-10, after the user's picture), solid, in the round: its body a ball, dark, its
  // two tall white eyes on the front; its cap on top, its fuse out of it, curling back, the tip glowing with the music;
  // its two feet under it, walking (faster with the music), short legs up into it; the wind-up key out of its back,
  // two rings, turning. Built facing -z (the key +z); turned to show its side, as in the picture. Rows: the fuse 0-3,
  // the cap 4-6, the body 7-18, the legs and feet 21-25 (columns 0-22, 26-48), the key's shaft 28-29, its rings 32-35
  // (columns 0-22, 26-48); the two rows (and three columns) between each hidden, moving with what they hide on
  const BOB_OMB = (() => {
    const R = 0.6, CAP = 0.26, b0 = Math.asin(CAP / R), yc = R * Math.cos(b0) - 0.03, ytop = yc + 0.17;
    const FOOT = [0.15, 0.1, 0.23], FY = -0.76, FX = 0.21;
    const fuse = (s) => [-0.1 * s * s, ytop + 0.3 * s, 0.07 * s];                // (s: 0 at the cap, 1 the tip)
    const feet = [];                                                              // (each leg's and foot's points, as built: walked each frame)
    let at = -1, swing = [0, 0], lift = [0, 0], walk = 0, spin = 0, glow = 0;
    const live = (r, c, l) => {
      if (at !== T) {
        at = T; walk += 0.05 + 0.12 * l; spin = T * 0.6;
        for (const k of [0, 1]) { const p = walk + k * Math.PI; swing[k] = 0.17 * Math.sin(p); lift[k] = 0.05 * Math.max(0, Math.cos(p)); }
        glow = Math.min(1, 0.5 + 0.7 * l + 0.2 * Math.sin(T * 9));
      }
      if (r === 26 || r === 31) { const o = live(r === 26 ? 25 : 32, c, l); return o && [o[0], o[1], 0, o[3]]; }   // (hidden: on the row they copy)
      if (r === 0) { const p = fuse(1), a = (c / 48) * TAU; return [[p[0] + 0.03 * Math.cos(a), p[1] + 0.01, p[2] + 0.03 * Math.sin(a)], 0.25, glow]; }
      if (r >= 21 && r <= 25) {
        const k = c < 24 ? 0 : 1, o = feet[(r - 21) * COLS + (c === 23 || c === 24 ? 22 : c === 25 ? 26 : c)];
        if (!o) return null;
        const w = r === 21 ? 0 : 1, gap = c >= 23 && c <= 25;                                             // (the legs' tops stay in the body)
        return [[o[0][0], o[0][1] + lift[k] * w, o[0][2] + swing[k] * w], o[1], gap ? 0 : o[2], o[3]];
      }
      if (r >= 32) {                                                            // (the key's rings turning round its shaft)
        const o = feet[(r - 21) * COLS + (c === 23 || c === 24 ? 22 : c === 25 ? 26 : c)];
        if (!o) return null;
        const [x, y, z] = o[0], cs = Math.cos(spin), sn = Math.sin(spin), n = o[3];
        return [[x * cs - y * sn, x * sn + y * cs, z], o[1], c >= 23 && c <= 25 ? 0 : o[2], [n[0] * cs - n[1] * sn, n[0] * sn + n[1] * cs, n[2]]];
      }
      return null;
    };
    const shape = built((set) => {
      const keep = (r, c, p, q, f, n) => { set(r, c, p, q, f, n); if (r >= 21) feet[(r - 21) * COLS + c] = [p, q, f, n]; };
      for (let c = 0; c < COLS; c++) {
        const a = (c / 48) * TAU, ca = Math.cos(a), sa = Math.sin(a);
        // the fuse: a white tube, ribbed, out of the cap's middle
        for (let r = 0; r <= 3; r++) {
          const s = 1 - r / 3, p = fuse(s), rr = r === 0 ? 0.03 : 0.045 * (r % 2 ? 1.12 : 1);
          set(r, c, [p[0] + rr * ca, p[1], p[2] + rr * sa], r === 0 ? 0.25 : 1, r === 0 ? 1 : 0.55, [ca, 0.2, sa]);
        }
        // the cap: its top round the fuse, its rim, its side down into the body
        set(4, c, [0.07 * ca, ytop, 0.07 * sa], 0.05, 0.6, [0, 1, 0]);
        set(5, c, [CAP * ca, ytop, CAP * sa], 0.05, 0.95, [ca, 1, sa]);
        set(6, c, [CAP * ca, yc, CAP * sa], 0.05, 0.75, [ca, 0, sa]);
        // the body, its eyes on the front (-z): tall ovals, a little apart, above the middle
        for (let r = 7; r <= 18; r++) {
          const b = b0 + ((r - 7) / 11) * (Math.PI - 0.03 - b0), d = [Math.sin(b) * ca, Math.cos(b), Math.sin(b) * sa];
          const ph = Math.atan2(d[0], -d[2]), el = Math.asin(d[1]);
          const eye = [-0.27, 0.27].some((e) => ((ph - e) / 0.17) ** 2 + ((el - 0.2) / 0.32) ** 2 < 1) && d[2] < 0;
          const k = eye ? 1.04 : 1;
          set(r, c, [R * k * d[0], R * k * d[1], R * k * d[2]], eye ? 1 : 0.02, eye ? 1 : r === 7 ? 0.3 : 0.13, d);
        }
      }
      // the legs and feet: each foot round (columns 0-22 the right one, 26-48 the left), its leg up into the body
      for (const [k, c0] of [[0, 0], [1, 26]]) {
        const cx = k ? -FX : FX;
        for (let j = 0; j < 23; j++) {
          const a = (j / 22) * TAU, ca = Math.cos(a), sa = Math.sin(a);
          keep(21, c0 + j, [cx + 0.07 * ca, -0.42, 0.07 * sa], 0.75, 0.5, [ca, 0, sa]);           // (the leg, up in the body)
          const lats = [1.25, 0.6, -0.4, -1.3];                                                   // (the foot: from its top round the leg down to its sole)
          lats.forEach((lt, i) => {
            const rr = i === 0 ? 0.07 : Math.cos(lt), yy = Math.sin(lt);
            const p = i === 0 ? [cx + 0.07 * ca, FY + FOOT[1] * 0.95, 0.07 * sa]
              : [cx + FOOT[0] * rr * ca, FY + FOOT[1] * yy, -0.05 + FOOT[2] * rr * sa];
            keep(22 + i, c0 + j, p, 0.75, i === 1 ? 0.95 : 0.65, i === 0 ? [ca, 0.5, sa] : [rr * ca, yy, rr * sa]);
          });
        }
      }
      // the key: its shaft out of the back (+z), its two rings (flat, in the shaft's upright plane), columns round each
      for (let c = 0; c < COLS; c++) {
        const a = (c / 48) * TAU, ca = Math.cos(a), sa = Math.sin(a);
        keep(28, c, [0.07 * ca, 0.07 * sa, 0.5], 0.75, 0.6, [ca, sa, 0]);
        keep(29, c, [0.07 * ca, 0.07 * sa, 0.9], 0.75, 0.6, [ca, sa, 0]);
      }
      for (const [k, c0] of [[0, 0], [1, 26]]) {
        const yy = k ? -0.23 : 0.23;
        for (let j = 0; j < 23; j++) {
          const a = (j / 22) * TAU, ca = Math.cos(a), sa = Math.sin(a);
          [[0.08, 0.04, 1], [0.2, 0.04, 1], [0.2, -0.04, -1], [0.08, -0.04, -1]].forEach(([rr, x, nx], i) =>
            keep(32 + i, c0 + j, [x, yy + rr * ca, 0.92 + rr * sa], 0.75, i === 1 || i === 2 ? 0.95 : 0.7, [nx, 0, 0]));
        }
      }
    }, camSway(0.45, -0.12, 3.3, -0.05), (t, l) => ({ a: 0.6 + 0.3 * Math.sin((t * TAU) / 30), dy: 0.08 * l * l + 0.03 * Math.abs(Math.sin(t * 1.6)) }), live);
    return shape;
  })();
  // the Goomba (after the model the user pointed to, 2026-11-11: Sketchfab, "Goomba", by thartley), solid, in the
  // round: its head a dome, widest low down, curving in underneath; on its front its two big eyes (their pupils in
  // towards each other), its eyebrows over them, thick, angry (low in the middle), its mouth's dark line, a fang up
  // from each corner of it; its short stem under; its two big feet, walking (faster with the music). Facing -z.
  // Rows: the head 0-12 and the stem 13-16 (one surface, round), the feet 19-23 (columns 0-22, 26-48), the fangs
  // 26-28 (the same), the eyebrows 31-35 (round each, the same); the two rows (and three columns) between hidden,
  // moving with what they hide on
  const GOOMBA = (() => {
    const PROF = [[0.8, 0.0], [0.76, 0.27], [0.66, 0.47], [0.54, 0.6], [0.45, 0.66], [0.37, 0.7], [0.29, 0.725], [0.21, 0.743], [0.13, 0.755],
      [0.04, 0.76], [-0.08, 0.735], [-0.18, 0.62], [-0.24, 0.4],   // (its face's rows close together, for its eyes)
      [-0.3, 0.27], [-0.44, 0.3], [-0.56, 0.28], [-0.62, 0.16]];
    const rAt = (y) => { for (let i = 0; i < 12; i++) { const [y0, r0] = PROF[i], [y1, r1] = PROF[i + 1]; if (y <= y0 && y >= y1) return r0 + ((r1 - r0) * (y0 - y)) / (y0 - y1); } return 0.76; };
    const onHead = (ph, y, out) => { const r = rAt(y) + out; return [r * Math.sin(ph), y, -r * Math.cos(ph)]; };
    const FOOT = [0.17, 0.11, 0.26], FY = -0.72, FX = 0.21;
    const parts = [];                                                             // (the feet's points, as built: walked each frame)
    let at = -1, swing = [0, 0], lift = [0, 0], walk = 0;
    const live = (r, c, l) => {
      if (r === 24 || r === 18) { const o = live(r === 24 ? 23 : 19, c, l); return o && [o[0], o[1], 0, o[3]]; }  // (hidden: on the row it copies)
      if (r < 19 || r > 23) return null;
      if (at !== T) {
        at = T; walk += 0.05 + 0.12 * l;
        for (const k of [0, 1]) { const p = walk + k * Math.PI; swing[k] = 0.15 * Math.sin(p); lift[k] = 0.06 * Math.max(0, Math.cos(p)); }
      }
      const k = c < 24 ? 0 : 1, o = parts[(r - 19) * COLS + (c === 23 || c === 24 ? 22 : c === 25 ? 26 : c)];
      if (!o) return null;
      return [[o[0][0], o[0][1] + lift[k], o[0][2] + swing[k]], o[1], c >= 23 && c <= 25 ? 0 : o[2], o[3]];
    };
    return built((set) => {
      // the head and stem, round; on the front, its face
      for (let r = 0; r <= 16; r++) {
        const [y, rr] = PROF[r], [ya, ra] = PROF[Math.max(0, r - 1)], [yb, rb] = PROF[Math.min(16, r + 1)];
        const ny = rb - ra, nr = ya - yb;                                         // (its outward direction in the profile)
        for (let c = 0; c < COLS; c++) {
          const a = (c / 48) * TAU, ca = Math.cos(a), sa = Math.sin(a), ph = Math.atan2(ca, -sa), front = Math.abs(ph) < 1.2;
          let q = r >= 13 ? 0.75 : 0.3, f = r >= 13 ? 0.45 : 0.2, k = 1;
          if (front && r < 13) {
            for (const e of [-0.21, 0.21]) {
              const d2 = ((ph - e) / 0.2) ** 2 + ((y - 0.28) / 0.22) ** 2;
              if (d2 < 1) {          // (an eye; its pupil in towards the middle)
                const pupil = Math.abs(ph - (e - Math.sign(e) * 0.07)) < 0.08 && y < 0.34;
                q = pupil ? 0 : 1; f = pupil ? 0.15 : 1; k = 1 + 0.08 * Math.sqrt(1 - d2);
              }
            }
            if (y < 0.06 && y > -0.08 && Math.abs(ph) < 0.42) { q = 0; f = 0.1; }  // (its mouth)
          }
          set(r, c, [rr * k * ca, y, rr * k * sa], q, f, [nr * ca, ny, nr * sa]);
        }
      }
      const tube = (r0, rows, c0, n, path, rad, q, f) => {                       // (a tube along a path on the head: n columns along, rows round)
        for (let j = 0; j < n; j++) {
          const [p, out, up] = path(j / (n - 1));
          for (let i = 0; i < rows; i++) {
            const th = (i / (rows - 1)) * TAU, co = Math.cos(th), si = Math.sin(th), rr = rad(j / (n - 1));
            set(r0 + i, c0 + j, [p[0] + rr * (co * out[0] + si * up[0]), p[1] + rr * (co * out[1] + si * up[1]), p[2] + rr * (co * out[2] + si * up[2])], q, f,
              [co * out[0] + si * up[0], co * out[1] + si * up[1], co * out[2] + si * up[2]]);
          }
        }
      };
      // the feet: round, big, under the stem
      for (const [s, c0] of [[1, 0], [-1, 26]]) {
        const cx = s * FX;
        for (let j = 0; j < 23; j++) {
          const a = (j / 22) * TAU, ca = Math.cos(a), sa = Math.sin(a);
          [1.35, 0.75, 0, -0.75, -1.4].forEach((lt, i) => {
            const rr = Math.cos(lt), yy = Math.sin(lt), p = [cx + FOOT[0] * rr * ca, FY + FOOT[1] * yy, -0.08 + FOOT[2] * rr * sa], n = [rr * ca, yy, rr * sa];
            set(19 + i, c0 + j, p, 0.3, i === 2 ? 0.9 : 0.55, n); parts[i * COLS + c0 + j] = [p, 0.3, i === 2 ? 0.9 : 0.55, n];
          });
        }
      }
      // the fangs: a cone up from each corner of its mouth
      for (const [s, c0] of [[1, 0], [-1, 26]]) {
        const ph = s * 0.36, base = onHead(ph, 0.0, -0.01), out = [Math.sin(ph), 0, -Math.cos(ph)];
        for (let j = 0; j < 23; j++) {
          const a = (j / 22) * TAU, ca = Math.cos(a), sa = Math.sin(a);
          [[0.17, 0.0, 0.035], [0.08, 0.045, 0.02], [0.0, 0.055, 0.0]].forEach(([h, rr, o2], i) => {
            const cx = base[0] + out[0] * (0.04 + o2), cz = base[2] + out[2] * (0.04 + o2);
            set(26 + i, c0 + j, [cx + rr * ca, base[1] + h, cz + rr * sa], 1, 0.95, [ca, 0.3, sa]);
          });
        }
      }
      // the eyebrows: thick, from low by the middle up and out over each eye, the end turning down
      for (const [s, c0] of [[1, 0], [-1, 26]]) {
        tube(31, 5, c0, 23, (u) => {
          const ph = s * (0.03 + 0.43 * u), y = 0.47 + 0.24 * u - 0.2 * u ** 4, p = onHead(ph, y, 0.035);
          return [p, [Math.sin(ph), 0, -Math.cos(ph)], [0, 1, 0]];
        }, (u) => 0.06 * Math.min(1, 0.4 + 2.5 * u, 0.4 + 2.5 * (1 - u)), 0, 0.9);
      }
    }, camSway(0.5, -0.12, 3.2, 0.02), (t, l) => ({ a: 0.35 * Math.sin((t * TAU) / 26), dy: 0.07 * l * l + 0.025 * Math.abs(Math.sin(t * 1.6)) }), live);
  })();
  // StormAmp's floating demon, with a folded brow and a recessed, music-reactive jaw.
  const CACODEMON = (() => {
    const point = (ph, el, depth = 1) => {
      const n = [Math.sin(ph) * Math.cos(el), Math.sin(el), -Math.cos(ph) * Math.cos(el)];
      return [[0.83 * n[0] * depth, 0.73 * n[1], 0.77 * n[2] * depth], n];
    };
    const brow = (ph) => Math.exp(-5 * ph * ph);
    const opening = (ph) => Math.max(0, Math.cos(Math.min(Math.PI / 2, Math.abs(ph) * 1.17))) ** 0.65;
    const upperLip = (width) => -0.11 + width * 0.14;
    const lowerLip = (width, jaw) => upperLip(width) - 0.31 - (0.18 + jaw) * width;
    const fold = (ph, el) => {
      const ridge = Math.sin(7 * ph + 1.8 * Math.sin(4 * el)) ** 2;
      return 1 + (0.025 + 0.105 * Math.min(1, Math.abs(ph))) * ridge * Math.cos(el) ** 2;
    };
    const face = (r, c, jaw) => {
      const ph = (c / 48 - 0.5) * TAU, w = opening(ph);
      const top = upperLip(w), bottom = lowerLip(w, jaw);
      let el, depth, material;
      if (r < 8) {
        const u = r / 7;
        el = 1.57 + (top - 1.57) * u;
        const ridge = Math.exp(-55 * (el - (0.51 + 0.23 * Math.abs(ph))) ** 2);
        depth = fold(ph, el) + 0.2 * brow(ph) * ridge;
        material = 0;
      } else if (r <= 12) {
        const u = (r - 7) / 6;
        el = top + (bottom - top) * u;
        depth = 1 - w * 0.5 * Math.sin(u * Math.PI);
        material = w > 0.08 ? (r === 8 || r === 12 ? 2 : 1) : 0;
      } else {
        const u = (r - 13) / 6;
        el = bottom + (-1.57 - bottom) * u;
        depth = fold(ph, el) + w * 0.09 * (1 - u);
        material = 0;
      }
      const [p, n] = point(ph, el, depth);
      return [p, material === 2 ? 0.72 : 0.38, material === 1 ? 0.025 : material === 2 ? 0.86 : 0.42, n];
    };
    const teeth = (r, c, jaw) => {
      const lower = c >= 24, col = c % 24, tooth = Math.floor(col / 4), side = col % 4;
      if (side >= 2 || r < 22 || r > 24 || c === 48) return null;
      const center = (tooth - 2.5) * 0.31, u = (r - 22) / 2;
      const ph = center + (side * 2 - 1) * 0.093 * (1 - 0.98 * u) + 0.025 * u * Math.sin(tooth * 3);
      const w = opening(ph), top = upperLip(w), bottom = lowerLip(w, jaw);
      const length = 0.79 + 0.18 * Math.cos(tooth * 2.7);
      const el = lower ? bottom + 0.21 * length * u * w : top - 0.34 * length * u * w;
      const [p, n] = point(ph, el, 1.035 - 0.075 * u);
      return [p, 1, 1, n];
    };
    return built((set) => {
      for (let r = 0; r < 20; r++) for (let c = 0; c < COLS; c++) set(r, c, ...face(r, c, 0));
      for (let r = 22; r <= 24; r++) for (let c = 0; c < 48; c++) {
        const tooth = teeth(r, c, 0);
        if (tooth) set(r, c, ...tooth);
      }
      for (const [offset, sign, ph, el, length, radius] of [
        [0, -1, 0.85, 0.63, 0.46, 0.145], [10, 1, 0.85, 0.63, 0.46, 0.145],
        [20, -1, 1.48, 0.24, 0.32, 0.12], [30, 1, 1.48, 0.24, 0.32, 0.12],
        [40, 1, Math.PI, 0.66, 0.29, 0.13],
      ]) {
        const [base] = point(sign * ph, el, 0.96);
        // Two empty rows on each side keep Waves' lines inside the horn band.
        for (let r = 0; r < 3; r++) for (let c = 0; c < 8; c++) {
          const u = r / 2, a = c / 7 * TAU, radiusAt = radius * (1 - u) ** 0.85;
          const n = [Math.cos(a) * 0.85, -sign * Math.cos(a) * 0.52, Math.sin(a)];
          const center = [base[0] + sign * length * u * (0.71 - 0.21 * u),
            base[1] + length * u * (0.49 + 0.43 * u), base[2] + length * 0.35 * u * u];
          set(27 + r, offset + c, center.map((x, i) => x + n[i] * radiusAt), 0.78, 0.88, n);
        }
      }
      // Four rings give the socket, iris, pupil and a raised catchlight their own geometry.
      for (let r = 0; r < 4; r++) for (let c = 0; c < COLS; c++) {
        const a = c / 48 * TAU, scale = [1, 0.75, 0.29, 0][r];
        const x = 0.246 * Math.cos(a) * scale, y = 0.249 + 0.107 * Math.sin(a) * scale + 0.082 * (x / 0.246) ** 2;
        set(32 + r, c, [x, y, -0.815 - 0.045 * (1 - scale)], [0.52, 1, 0.4, 0.72][r], [0.6, 1, 0.12, 0.9][r], [x, 0, -1]);
      }
    }, camSway(0.32, -0.035, 2.8, 0.07),
    (t, level) => ({ a: 0.25 * Math.sin(t * 0.32), dy: 0.047 * Math.sin(t * 1.6) + 0.055 * level }),
    (r, c, level) => {
      const jaw = 0.07 * Math.sin(T * 2.1) + 0.32 * level;
      if (r < 20) return face(r, c, jaw);
      if (r < 21 || r > 25) return null;
      const tooth = teeth(r, c, jaw);
      if (tooth) return tooth;
      // Move the invisible endpoints with the teeth to keep the jaw from drawing streaks.
      for (const [dr, dc] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const col = c + dc;
        const neighbour = col >= 0 && col < COLS ? teeth(r + dr, col, jaw) : null;
        if (neighbour) return [neighbour[0], 0, 0];
      }
      return null;
    });
  })();
  // Yoshi's egg (after the model the user pointed to, 2026-11-11: Sketchfab, "Yoshi Egg", by graphics hunter), solid,
  // in the round: an egg, narrower at the top, white, its green spots standing a little out of it; turning, hopping
  // with the music. Rows: the egg from the top 0-35
  const YOSHI_EGG = (() => {
    const spots = [[0.3, 0.55, -0.78, 0.36], [-0.75, 0.2, -0.62, 0.33], [0.85, -0.25, -0.45, 0.32], [-0.2, -0.45, -0.87, 0.3],
      [0.55, 0.45, 0.7, 0.34], [-0.7, -0.2, 0.68, 0.34], [0.1, -0.7, 0.7, 0.28], [-0.15, 0.95, 0.25, 0.22], [0.95, 0.3, 0.1, 0.3], [-0.98, 0.35, 0.05, 0.25]]
      .map(([x, y, z, rad]) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l, Math.cos(rad), Math.cos(rad - 0.08)]; });
    return built((set) => {
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        const b = 0.02 + (r / 35) * (Math.PI - 0.04), a = (c / 48) * TAU, d = [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)];
        const w = 0.56 * (1 - 0.13 * d[1]);                                       // (narrower at the top)
        let q = 1, f = 0.09, k = 1;
        for (const s of spots) { const dt = d[0] * s[0] + d[1] * s[1] + d[2] * s[2]; if (dt > s[3]) { q = 0.5; f = dt < s[4] ? 1 : 0.8; k = dt < s[4] ? 1.02 : 1.03; } }
        set(r, c, [w * k * d[0], 0.74 * k * d[1] + 0.02, w * k * d[2]], q, f, d);
      }
    }, camSway(0.5, -0.12, 3.0, 0), (t, l) => ({ a: t * 0.35, dy: 0.12 * l * l + 0.04 * Math.abs(Math.sin(t * 1.3)) }));
  })();
  // the BFG (after the model the user pointed to, 2026-11-11: Sketchfab, "DOOM eternal bfg", by DJ_Nugget; redone the same
  // day closer to it), solid: its body a long block narrowing to the back, its front the tall rounded nose plate
  // reaching down below it (its slots across it); the housing along its top; the big block under its back half, the
  // grip in front of that; a round green port each side, glowing with the music. Along z, its nose at -z; turned to
  // show its side. Each part a run of rounded-box sections along it (columns round each), its ends closed in. Rows:
  // the body 0-10, the block under and the grip 13-16 (columns 0-22, 26-48), the ports 19-23 (the same), the housing
  // 26-30, the nose's slots 33-35; the two rows (and three columns) between hidden
  const BFG = (() => {
    const glow = new Uint8Array(COLS * ROWS), keep = [];
    const live = (r, c, l) => { const i = r * COLS + c; if (!glow[i]) return null; const o = keep[i]; return [o[0], o[1], o[2] ? 0.4 + 0.6 * l : 0, o[3]]; };   // (hidden ones staying hidden)
    // a point round a rounded box section: w, h its half width and height, rr its corners, u 0..1 round it
    const box = (w, h, rr, u) => {
      const sx = w - rr, sy = h - rr, L = 4 * (sx + sy) + TAU * rr;
      let d = ((u % 1) + 1) % 1 * L;
      const segs = [[sy * 2, (t) => [w, -sy + t, 1, 0]], [rr * Math.PI / 2, (t) => { const a = t / rr; return [sx + rr * Math.cos(a), sy + rr * Math.sin(a), Math.cos(a), Math.sin(a)]; }],
        [sx * 2, (t) => [sx - t, h, 0, 1]], [rr * Math.PI / 2, (t) => { const a = Math.PI / 2 + t / rr; return [-sx + rr * Math.cos(a), sy + rr * Math.sin(a), Math.cos(a), Math.sin(a)]; }],
        [sy * 2, (t) => [-w, sy - t, -1, 0]], [rr * Math.PI / 2, (t) => { const a = Math.PI + t / rr; return [-sx + rr * Math.cos(a), -sy + rr * Math.sin(a), Math.cos(a), Math.sin(a)]; }],
        [sx * 2, (t) => [-sx + t, -h, 0, -1]], [rr * Math.PI / 2, (t) => { const a = 1.5 * Math.PI + t / rr; return [sx + rr * Math.cos(a), -sy + rr * Math.sin(a), Math.cos(a), Math.sin(a)]; }]];
      for (let i = 0; i < 8; i++) { const [len, f] = segs[i]; if (d <= len || i === 7) return f(Math.min(d, len)); d -= len; }
      return [w, 0, 1, 0];
    };
    return built((set) => {
      const put = (r, c, p, q, f, n, g) => { set(r, c, p, q, f, n); if (g) { glow[r * COLS + c] = 1; keep[r * COLS + c] = [p, q, f, n]; } };
      // a part: its sections [z, w, h, rr, cx, cy, q, f] along it, columns c0.. (n of them) round each
      const part = (r0, c0, n, S) => S.forEach(([z, w, h, rr, cx, cy, q, f, g], i) => {
        for (let j = 0; j < n; j++) { const [x, y, nx, ny] = box(w, h, Math.min(rr, w, h), j / (n - 1));
          const end = i === 0 ? -1 : i === S.length - 1 ? 1 : 0;
          put(r0 + i, c0 + j, [cx + x, cy + y, z], q, f, end ? [0, 0, end] : [nx, ny, 0], g); }
      });
      // the body: the nose plate (tall, rounded, reaching down below the body) at the front, the long block behind it,
      // narrowing to the back
      part(0, 0, COLS, [
        [-1.0, 0.1, 0.22, 0.08, 0, -0.06, 0.4, 0.5], [-0.98, 0.16, 0.31, 0.1, 0, -0.06, 0.9, 1], [-0.84, 0.16, 0.31, 0.1, 0, -0.06, 0.9, 0.9],
        [-0.82, 0.24, 0.16, 0.05, 0, 0.1, 0.5, 0.6], [-0.5, 0.26, 0.17, 0.05, 0, 0.1, 0.4, 0.35], [-0.15, 0.27, 0.18, 0.05, 0, 0.1, 0.4, 0.35],
        [0.2, 0.27, 0.18, 0.05, 0, 0.1, 0.4, 0.35], [0.5, 0.25, 0.16, 0.05, 0, 0.1, 0.4, 0.35], [0.75, 0.22, 0.14, 0.05, 0, 0.11, 0.5, 0.55],
        [0.9, 0.18, 0.11, 0.05, 0, 0.12, 0.5, 0.7], [0.92, 0.1, 0.06, 0.03, 0, 0.12, 0.4, 0.4]]);
      // the big block under its back half, sloping up to the back; the grip, down in front of it
      part(13, 0, 23, [[0.12, 0.13, 0.09, 0.03, 0, -0.19, 0.4, 0.4], [0.14, 0.2, 0.15, 0.04, 0, -0.2, 0.5, 0.75], [0.84, 0.2, 0.13, 0.04, 0, -0.13, 0.5, 0.75], [0.86, 0.13, 0.08, 0.03, 0, -0.13, 0.4, 0.4]]);
      part(13, 26, 23, [[-0.14, 0.04, 0.15, 0.03, 0, -0.3, 0.4, 0.4], [-0.12, 0.065, 0.2, 0.04, 0, -0.3, 0.5, 0.75], [0.04, 0.065, 0.2, 0.04, 0, -0.3, 0.5, 0.75], [0.06, 0.04, 0.15, 0.03, 0, -0.3, 0.4, 0.4]]);
      // the ports: a green ring each side, glowing
      for (const [s, c0] of [[1, 0], [-1, 26]]) for (let j = 0; j < 23; j++) {
        const a = (j / 22) * TAU;
        for (let i = 0; i < 5; i++) {
          const th = (i / 4) * TAU, R = 0.08 + 0.022 * Math.cos(th), z = 0.3 + R * Math.cos(a), y = 0.1 + R * Math.sin(a), x = s * (0.28 + 0.022 * Math.sin(th));
          put(19 + i, c0 + j, [x, y, z], 0.55, 0.85, [s * Math.sin(th), Math.cos(th) * Math.sin(a), Math.cos(th) * Math.cos(a)], true);
        }
      }
      // the housing along its top
      part(26, 0, COLS, [[-0.56, 0.1, 0.03, 0.02, 0, 0.32, 0.4, 0.4], [-0.54, 0.15, 0.06, 0.03, 0, 0.33, 0.6, 0.85], [0.0, 0.16, 0.065, 0.03, 0, 0.335, 0.6, 0.6],
        [0.6, 0.15, 0.06, 0.03, 0, 0.33, 0.6, 0.85], [0.62, 0.1, 0.03, 0.02, 0, 0.32, 0.4, 0.4]]);
      // the muzzle's slots: three bars across its face, standing a little out of it
      for (let i = 0; i < 3; i++) for (let c = 0; c < COLS; c++) {
        const k = c % 16, slot = Math.min(2, Math.floor(c / 16) + (k === 15 ? 1 : 0)), y = 0.1 - slot * 0.16, x = k === 15 ? -0.11 : -0.11 + (Math.min(k, 13) / 13) * 0.22;   // (14 and 15: hidden, on the ends either side)
        put(33 + i, c, [x, y + (i - 1) * 0.025, -1.0 - (k > 13 ? 0 : 0.012)], 0.55, k > 13 ? 0 : 0.95, [0, 0, -1], true);
      }
    }, camSway(0.5, -0.15, 3.2, 0), (t, l) => ({ a: 1.15 + 0.45 * Math.sin((t * TAU) / 36), dy: 0.05 * l * l + 0.03 * Math.sin(t * 0.8) }), live);
  })();
  // </mario3>
  // <topgun> ---- Top Gun (2026-11-10, for Danger Zone): the F-14 Tomcat, the Top Gun wings
  const F14_X = [30.1,34.2,38.3,42.3,46.4,50.5,54.6,58.7,62.7,66.8,70.9,75,79,83.1,87.2,91.3,95.4,99.4,103.5,107.6,111.7,115.8,119.8,123.9,128,132.1,136.2,140.2,144.3,148.4,152.5,156.6,160.6,164.7,168.8,172.9,176.9,181,185.1,189.2,193.3,197.3,201.4,205.5,209.6,213.7,217.7,221.8,225.9];
  const F14_YZ = [[1276,118,0,1276,118,0,1277,118,0,1277,119,0,1278,119,0,1278,119,0,1279,120,0,1280,120,0,1281,120,0,1281,119,0,1282,119,0,1283,119,0,1283,119,0,1284,118,0,1284,118,0,1285,117,0,1285,116,0,1286,116,0,1286,110,0,1285,110,0,1285,109,0,1284,109,0,1284,108,0,1283,108,0,1283,107,0,1282,107,0,1281,107,0,1281,107,0,1280,107,0,1279,107,0,1278,107,0,1278,107,0,1277,108,0,1277,108,0,1276,108,0,1276,109,0],[1261,127,0,1262,129,0,1264,132,0,1266,134,0,1268,136,0,1271,138,0,1274,139,0,1277,140,0,1280,140,0,1283,140,0,1286,139,0,1289,138,0,1292,136,0,1294,134,0,1296,132,0,1298,130,0,1299,127,0,1301,124,0,1301,109,0,1299,106,0,1298,104,0,1296,101,0,1294,99,0,1292,97,0,1289,95,0,1286,94,0,1283,93,0,1280,93,0,1277,93,0,1274,94,0,1271,95,0,1268,97,0,1266,99,0,1264,101,0,1262,104,0,1261,107,0],[1246,127,0,1247,133,0,1249,138,0,1252,143,0,1255,147,0,1259,151,0,1264,154,0,1269,156,0,1274,158,0,1280,158,0,1285,158,0,1291,157,0,1296,154,0,1300,151,0,1305,148,0,1308,143,0,1311,138,0,1313,133,0,1313,108,0,1311,102,0,1308,98,0,1305,93,0,1300,89,0,1296,86,0,1291,84,0,1285,83,0,1280,82,0,1274,83,0,1269,84,0,1264,87,0,1259,90,0,1255,94,0,1252,98,0,1249,103,0,1247,108,0,1246,114,0],[1236,134,0,1237,141,0,1240,148,0,1244,154,0,1248,160,0,1254,165,0,1260,169,0,1266,171,0,1273,173,0,1280,174,0,1288,173,0,1295,171,0,1301,168,0,1307,164,0,1312,159,0,1317,153,0,1320,147,0,1323,140,0,1323,110,0,1320,103,0,1317,97,0,1312,91,0,1307,86,0,1301,82,0,1295,79,0,1288,77,0,1280,77,0,1273,77,0,1266,79,0,1260,82,0,1254,86,0,1248,91,0,1244,96,0,1240,102,0,1237,109,0,1236,116,0],[1228,143,0,1231,152,0,1234,160,0,1240,167,0,1246,174,0,1253,179,0,1261,183,0,1269,185,0,1278,187,0,1287,186,0,1296,184,0,1304,181,0,1312,176,0,1318,170,0,1324,163,0,1328,155,0,1331,146,0,1333,138,0,1333,122,0,1331,113,0,1328,105,0,1324,97,0,1318,90,0,1311,84,0,1304,79,0,1296,76,0,1287,74,0,1278,73,0,1269,74,0,1261,77,0,1253,81,0,1246,86,0,1240,92,0,1235,100,0,1231,108,0,1228,116,0],[1221,150,0,1224,160,0,1228,169,0,1234,177,0,1241,184,0,1249,190,0,1258,194,0,1268,197,0,1278,198,0,1288,198,0,1297,196,0,1307,192,0,1315,187,0,1323,180,0,1329,173,0,1334,164,0,1338,155,0,1341,145,0,1341,122,0,1338,113,0,1334,103,0,1329,95,0,1322,87,0,1315,81,0,1306,76,0,1297,72,0,1287,70,0,1277,70,0,1268,71,0,1258,74,0,1249,78,0,1241,84,0,1234,91,0,1228,99,0,1224,108,0,1221,118,0],[1213,152,0,1216,163,0,1221,173,0,1228,183,0,1236,191,0,1245,198,0,1255,203,0,1266,206,0,1277,208,0,1289,207,0,1300,205,0,1311,201,0,1320,194,0,1329,187,0,1336,178,0,1342,168,0,1346,157,0,1348,146,0,1348,129,0,1346,118,0,1342,107,0,1336,97,0,1329,88,0,1320,80,0,1311,74,0,1300,70,0,1289,68,0,1277,67,0,1266,69,0,1255,72,0,1245,77,0,1236,84,0,1228,92,0,1221,101,0,1216,112,0,1213,123,0],[1208,152,0,1211,165,0,1216,176,0,1223,186,0,1232,195,0,1242,203,0,1254,208,0,1266,212,0,1278,213,0,1291,213,0,1303,210,0,1314,205,0,1325,198,0,1334,189,0,1341,179,0,1347,168,0,1351,156,0,1353,144,0,1353,135,0,1351,123,0,1347,111,0,1342,100,0,1334,90,0,1325,81,0,1314,74,0,1303,69,0,1291,67,0,1278,66,0,1266,67,0,1254,71,0,1242,76,0,1232,84,0,1223,93,0,1216,103,0,1211,115,0,1208,127,0],[1206,155,0,1209,169,0,1216,181,0,1224,192,0,1234,201,0,1246,208,0,1253,219,0,1264,228,0,1276,233,0,1290,232,0,1302,225,0,1310,214,0,1320,205,0,1331,197,0,1340,187,0,1348,175,0,1353,163,0,1356,149,0,1356,132,0,1353,120,0,1348,108,0,1342,97,0,1334,88,0,1324,80,0,1313,73,0,1302,69,0,1289,66,0,1277,66,0,1264,67,0,1252,71,0,1241,76,0,1231,84,0,1222,92,0,1215,103,0,1209,114,0,1206,126,0],[1203,154,0,1208,170,0,1216,185,0,1228,197,0,1230,214,0,1236,230,0,1246,244,0,1260,253,0,1276,258,0,1293,256,0,1308,248,0,1320,236,0,1328,221,0,1331,204,0,1339,190,0,1349,176,0,1355,161,0,1358,144,0,1358,139,0,1356,126,0,1352,113,0,1346,102,0,1338,91,0,1328,82,0,1317,75,0,1304,70,0,1292,67,0,1278,67,0,1265,68,0,1252,71,0,1240,77,0,1229,85,0,1220,94,0,1212,105,0,1206,117,0,1203,129,0],[1201,147,0,1204,165,0,1213,182,0,1221,199,0,1222,218,0,1225,236,0,1234,253,0,1248,266,0,1265,274,0,1284,276,0,1302,271,0,1318,261,0,1330,246,0,1337,229,0,1339,210,0,1341,191,0,1351,175,0,1358,157,0,1358,127,0,1354,115,0,1348,103,0,1340,93,0,1330,84,0,1319,77,0,1307,72,0,1294,69,0,1281,68,0,1268,69,0,1255,71,0,1243,76,0,1232,83,0,1222,91,0,1214,101,0,1207,113,0,1203,125,0,1201,138,0],[1201,160,0,1208,178,0,1216,196,0,1217,217,0,1219,237,0,1225,256,0,1237,272,0,1253,284,0,1273,290,0,1293,289,0,1311,281,0,1327,268,0,1337,251,0,1341,231,0,1342,211,0,1343,191,0,1354,174,0,1361,155,0,1361,133,0,1357,121,0,1352,109,0,1345,98,0,1336,89,0,1325,82,0,1314,76,0,1302,72,0,1289,69,0,1276,69,0,1263,71,0,1251,74,0,1239,79,0,1228,86,0,1219,95,0,1211,105,0,1205,116,0,1201,128,0],[1198,158,0,1205,178,0,1216,197,0,1217,219,0,1218,240,0,1224,261,0,1236,279,0,1252,293,0,1273,300,0,1294,298,0,1314,289,0,1329,273,0,1339,254,0,1343,233,0,1344,211,0,1347,190,0,1358,171,0,1363,150,0,1363,141,0,1361,127,0,1356,115,0,1349,103,0,1339,93,0,1329,85,0,1317,78,0,1304,74,0,1291,71,0,1277,70,0,1264,72,0,1250,75,0,1238,81,0,1227,88,0,1216,97,0,1208,108,0,1202,120,0,1198,133,0],[1198,166,0,1206,185,0,1218,202,0,1219,223,0,1220,243,0,1226,263,0,1237,281,0,1252,295,0,1272,302,0,1292,301,0,1311,292,0,1325,278,0,1335,259,0,1340,239,0,1342,219,0,1344,198,0,1356,182,0,1363,162,0,1363,134,0,1359,121,0,1353,110,0,1345,99,0,1336,91,0,1325,83,0,1314,78,0,1301,74,0,1289,72,0,1276,71,0,1263,73,0,1250,76,0,1238,81,0,1227,88,0,1217,96,0,1209,106,0,1203,117,0,1198,129,0],[1196,163,0,1202,183,0,1214,200,0,1222,218,0,1224,239,0,1229,260,0,1240,278,0,1255,292,0,1274,300,0,1295,297,0,1313,286,0,1326,270,0,1334,250,0,1337,229,0,1338,208,0,1352,193,0,1361,174,0,1366,153,0,1366,150,0,1364,136,0,1360,122,0,1353,109,0,1344,98,0,1333,89,0,1321,81,0,1307,76,0,1293,73,0,1279,72,0,1265,73,0,1251,77,0,1237,82,0,1225,90,0,1215,100,0,1206,111,0,1199,124,0,1196,138,0],[1106,190,0,1133,191,0,1160,193,0,1188,195,0,1212,202,0,1227,224,0,1233,251,0,1246,275,0,1267,291,0,1294,290,0,1316,273,0,1328,249,0,1332,222,0,1349,201,0,1373,195,0,1401,193,0,1428,191,0,1456,189,0,1456,186,0,1427,184,0,1398,183,0,1369,181,0,1366,152,0,1360,124,0,1345,100,0,1322,82,0,1295,73,0,1266,73,0,1238,82,0,1215,99,0,1200,124,0,1195,152,0,1192,181,0,1163,183,0,1134,184,0,1106,186,0],[1091,190,0,1116,198,0,1144,199,0,1171,201,0,1199,202,0,1221,216,0,1235,238,0,1246,263,0,1267,281,0,1294,280,0,1315,262,0,1325,236,0,1340,215,0,1363,202,0,1390,201,0,1418,199,0,1446,198,0,1471,189,0,1471,183,0,1454,159,0,1427,166,0,1398,156,0,1378,168,0,1364,145,0,1354,113,0,1331,88,0,1300,73,0,1266,72,0,1234,84,0,1209,108,0,1196,139,0,1187,168,0,1163,154,0,1136,166,0,1108,159,0,1091,182,0],[1076,188,0,1101,198,0,1129,199,0,1158,201,0,1186,202,0,1212,208,0,1231,228,0,1247,249,0,1267,269,0,1294,268,0,1313,248,0,1330,227,0,1349,206,0,1376,202,0,1404,201,0,1432,199,0,1460,197,0,1486,187,0,1486,181,0,1466,149,0,1447,162,0,1409,163,0,1390,136,0,1374,163,0,1360,129,0,1338,94,0,1302,73,0,1260,73,0,1224,93,0,1201,127,0,1189,162,0,1170,136,0,1152,163,0,1113,164,0,1095,148,0,1076,180,0],[1058,184,0,1084,196,0,1112,197,0,1141,199,0,1170,200,0,1199,202,0,1220,219,0,1243,237,0,1265,254,0,1293,256,0,1315,238,0,1338,221,0,1358,202,0,1387,200,0,1416,199,0,1445,197,0,1474,196,0,1501,186,0,1501,178,0,1472,145,0,1450,134,0,1426,163,0,1401,133,0,1384,139,0,1362,151,0,1345,104,0,1304,74,0,1254,75,0,1214,105,0,1198,153,0,1174,138,0,1157,133,0,1133,164,0,1109,132,0,1089,149,0,1058,180,0],[1043,183,0,1070,195,0,1100,195,0,1130,197,0,1161,198,0,1191,200,0,1216,211,0,1236,233,0,1264,245,0,1294,246,0,1322,234,0,1343,213,0,1367,200,0,1397,198,0,1427,197,0,1457,195,0,1488,195,0,1516,185,0,1516,176,0,1475,146,0,1454,106,0,1441,163,0,1404,136,0,1384,105,0,1376,160,0,1350,116,0,1307,75,0,1248,78,0,1208,120,0,1178,160,0,1176,100,0,1156,141,0,1115,163,0,1105,105,0,1084,147,0,1043,178,0],[1028,181,0,1057,194,0,1089,194,0,1122,194,0,1154,196,0,1186,198,0,1216,205,0,1236,230,0,1265,244,0,1297,243,0,1326,228,0,1346,203,0,1376,198,0,1408,196,0,1441,194,0,1473,194,0,1506,193,0,1533,179,0,1533,178,0,1494,150,0,1478,103,0,1452,107,0,1443,162,0,1407,139,0,1406,84,0,1362,92,0,1310,78,0,1256,75,0,1204,91,0,1158,82,0,1154,136,0,1121,162,0,1109,111,0,1083,100,0,1065,146,0,1028,176,0],[1013,179,0,1043,193,0,1077,193,0,1111,193,0,1145,194,0,1179,196,0,1213,198,0,1235,223,0,1264,240,0,1298,239,0,1327,222,0,1349,198,0,1383,196,0,1417,194,0,1451,192,0,1485,193,0,1519,193,0,1548,177,0,1548,176,0,1502,148,0,1481,97,0,1453,86,0,1444,149,0,1408,140,0,1406,77,0,1374,88,0,1312,80,0,1251,79,0,1189,87,0,1153,73,0,1151,136,0,1117,152,0,1107,90,0,1079,94,0,1059,146,0,1013,173,0],[998,179,0,1030,192,0,1065,193,0,1101,191,0,1136,193,0,1172,195,0,1207,196,0,1234,215,0,1264,233,0,1299,233,0,1327,213,0,1355,196,0,1390,194,0,1426,193,0,1461,191,0,1496,193,0,1532,192,0,1563,178,0,1563,171,0,1517,161,0,1500,123,0,1484,86,0,1465,44,0,1418,40,0,1379,64,0,1349,85,0,1303,78,0,1256,79,0,1209,85,0,1181,64,0,1142,40,0,1095,44,0,1076,86,0,1061,123,0,1044,161,0,998,170,0],[983,178,0,1016,192,0,1053,192,0,1090,190,0,1127,192,0,1163,194,0,1200,196,0,1233,204,0,1263,226,0,1299,225,0,1328,203,0,1362,195,0,1399,193,0,1435,191,0,1472,190,0,1509,192,0,1546,192,0,1578,176,0,1578,169,0,1530,160,0,1513,125,0,1489,92,0,1472,46,0,1426,34,0,1381,54,0,1356,86,0,1307,81,0,1258,80,0,1209,85,0,1181,57,0,1138,34,0,1091,42,0,1071,88,0,1049,122,0,1032,159,0,983,167,0],[968,177,0,1002,192,0,1040,191,0,1078,190,0,1117,191,0,1155,193,0,1193,195,0,1231,197,0,1262,217,0,1300,216,0,1331,197,0,1369,195,0,1407,193,0,1445,191,0,1484,190,0,1522,191,0,1560,191,0,1593,175,0,1593,167,0,1543,158,0,1519,129,0,1493,94,0,1476,46,0,1430,28,0,1383,48,0,1359,86,0,1307,81,0,1256,81,0,1204,86,0,1179,49,0,1132,29,0,1085,44,0,1067,92,0,1040,126,0,1019,158,0,968,165,0],[951,173,0,984,191,0,1024,190,0,1065,189,0,1105,190,0,1145,192,0,1185,194,0,1225,196,0,1262,208,0,1301,206,0,1339,196,0,1379,194,0,1419,192,0,1460,189,0,1500,189,0,1540,190,0,1580,191,0,1611,169,0,1611,169,0,1561,157,0,1525,136,0,1497,102,0,1484,50,0,1440,24,0,1389,38,0,1365,84,0,1310,81,0,1256,81,0,1202,84,0,1176,42,0,1126,23,0,1080,45,0,1063,96,0,1034,131,0,1002,157,0,951,166,0],[913,165,0,948,186,0,992,190,0,1037,189,0,1081,189,0,1126,190,0,1171,193,0,1216,195,0,1260,198,0,1303,196,0,1348,195,0,1392,193,0,1437,190,0,1482,189,0,1527,189,0,1571,190,0,1615,185,0,1648,163,0,1648,141,0,1591,141,0,1534,141,0,1502,108,0,1490,54,0,1448,20,0,1393,31,0,1364,77,0,1310,80,0,1253,80,0,1197,78,0,1169,31,0,1114,20,0,1071,53,0,1058,108,0,1027,141,0,970,141,0,913,141,0],[821,165,0,875,172,0,931,172,0,972,190,0,1028,189,0,1084,189,0,1140,191,0,1195,194,0,1251,195,0,1307,195,0,1363,194,0,1419,191,0,1474,189,0,1530,189,0,1586,190,0,1627,172,0,1683,172,0,1738,166,0,1738,141,0,1670,141,0,1602,141,0,1534,141,0,1502,96,0,1480,34,0,1418,17,0,1366,57,0,1314,77,0,1246,77,0,1193,56,0,1141,17,0,1079,34,0,1056,97,0,1025,141,0,957,141,0,889,141,0,821,141,0],[723,166,0,789,172,0,857,172,0,924,172,0,977,189,0,1044,188,0,1112,189,0,1180,193,0,1247,195,0,1315,195,0,1382,193,0,1450,189,0,1517,188,0,1585,188,0,1637,172,0,1705,172,0,1772,172,0,1838,164,0,1838,141,0,1758,141,0,1678,141,0,1598,141,0,1534,124,0,1502,66,0,1448,13,0,1376,37,0,1320,75,0,1240,75,0,1185,38,0,1113,12,0,1058,64,0,1027,124,0,963,141,0,883,141,0,803,141,0,723,141,0],[631,165,0,724,172,0,820,172,0,915,172,0,997,188,0,1037,131,0,1082,146,0,1138,190,0,1233,194,0,1329,194,0,1424,190,0,1479,145,0,1524,132,0,1565,188,0,1647,172,0,1742,172,0,1837,172,0,1931,164,0,1931,141,0,1833,141,0,1735,141,0,1637,141,0,1552,155,0,1528,106,0,1487,31,0,1397,17,0,1330,72,0,1232,72,0,1165,18,0,1074,30,0,1032,106,0,1007,158,0,924,141,0,826,141,0,728,141,0,631,141,0],[538,165,0,642,172,0,748,172,0,854,172,0,960,172,0,1046,179,0,1071,128,0,1122,188,0,1228,192,0,1334,192,0,1440,188,0,1490,127,0,1515,180,0,1602,172,0,1708,172,0,1814,172,0,1920,172,0,2023,163,0,2023,141,0,1914,141,0,1805,141,0,1695,141,0,1586,141,0,1537,140,0,1502,51,0,1412,9,0,1334,70,0,1225,70,0,1148,8,0,1058,51,0,1024,140,0,975,141,0,866,141,0,756,141,0,647,141,0,538,141,0],[441,166,0,540,172,0,640,172,0,740,172,0,841,172,0,941,172,0,1030,186,0,1130,188,0,1231,190,0,1331,190,0,1431,188,0,1532,186,0,1620,172,0,1721,172,0,1821,172,0,1921,172,0,2022,172,0,2121,165,0,2121,141,0,2007,141,0,1893,141,0,1779,141,0,1665,141,0,1551,141,0,1507,60,0,1420,4,0,1338,68,0,1224,68,0,1141,5,0,1053,59,0,1010,141,0,896,141,0,782,141,0,668,141,0,554,141,0,441,141,0],[351,165,0,459,172,0,569,172,0,680,172,0,791,172,0,902,172,0,1012,172,0,1112,185,0,1223,188,0,1334,188,0,1444,186,0,1544,172,0,1655,172,0,1766,172,0,1877,172,0,1987,172,0,2098,172,0,2208,168,0,2208,141,0,2084,141,0,1959,141,0,1835,141,0,1711,141,0,1586,141,0,1511,82,0,1434,2,0,1341,66,0,1217,66,0,1123,2,0,1049,86,0,972,141,0,848,141,0,724,141,0,599,141,0,475,141,0,351,141,0],[338,166,0,449,172,0,563,172,0,677,172,0,790,172,0,904,172,0,1018,172,0,1122,184,0,1236,185,0,1349,185,0,1463,183,0,1567,172,0,1681,172,0,1795,172,0,1908,172,0,2022,172,0,2135,172,0,2223,141,0,2223,141,0,2097,141,0,1971,141,0,1845,141,0,1719,141,0,1593,141,0,1512,87,0,1438,1,0,1343,64,0,1217,64,0,1121,1,0,1049,88,0,968,141,0,842,141,0,716,141,0,590,141,0,464,141,0,338,141,0],[326,168,0,442,172,0,559,172,0,676,172,0,794,172,0,911,168,0,1024,137,1,1105,182,0,1222,183,0,1339,183,0,1456,181,0,1538,138,1,1651,169,0,1768,172,0,1885,172,0,2003,172,0,2120,172,0,2236,167,0,2236,141,0,2111,141,0,1986,141,0,1861,141,0,1736,141,0,1613,134,1,1512,83,0,1437,0,0,1342,63,0,1217,63,0,1122,0,0,1049,84,0,948,135,1,825,141,0,700,141,0,575,141,0,450,141,0,326,141,0],[311,165,0,427,172,0,547,172,0,666,161,1,786,153,1,905,145,1,1025,137,1,1109,183,0,1228,180,0,1348,180,0,1466,177,0,1552,137,1,1671,138,1,1791,140,1,1911,141,1,2009,172,0,2129,172,0,2248,168,0,2248,141,0,2122,141,0,1996,141,0,1871,136,1,1745,127,1,1619,118,1,1512,87,0,1439,0,0,1342,63,0,1217,63,0,1120,0,0,1049,88,0,939,116,1,813,126,1,688,136,1,562,141,0,436,141,0,311,141,0],[301,168,0,419,160,1,537,156,1,656,151,1,775,147,1,893,142,1,1012,137,1,1105,181,0,1222,178,0,1341,178,0,1458,180,0,1550,138,1,1668,142,1,1787,146,1,1906,150,1,2025,155,1,2143,159,1,2261,166,0,2261,141,0,2133,136,1,2006,130,1,1879,125,1,1752,119,1,1625,114,1,1512,90,0,1440,1,0,1342,63,0,1215,63,0,1118,1,0,1049,92,0,936,116,1,809,121,1,682,126,1,555,131,1,428,136,1,301,141,0],[1031,137,0,1046,157,0,1077,160,0,1103,178,0,1135,182,0,1167,175,0,1199,175,0,1232,175,0,1264,175,0,1297,175,0,1329,175,0,1362,175,0,1394,175,0,1426,182,0,1457,178,0,1484,159,0,1515,157,0,1531,137,0,1531,113,0,1511,84,0,1503,44,0,1476,14,0,1437,2,0,1397,10,0,1368,39,0,1342,63,0,1301,63,0,1260,63,0,1219,63,0,1193,40,0,1165,11,0,1125,1,0,1086,13,0,1058,42,0,1049,82,0,1031,111,0],[1023,132,0,1042,156,0,1075,157,0,1102,175,0,1133,180,0,1165,172,0,1198,172,0,1231,172,0,1265,172,0,1298,172,0,1331,172,0,1365,172,0,1398,172,0,1430,180,0,1460,174,0,1487,157,0,1521,155,0,1538,129,0,1538,121,0,1510,97,0,1506,54,0,1482,20,0,1443,3,0,1402,9,0,1370,37,0,1345,65,0,1303,65,0,1260,65,0,1217,65,0,1191,39,0,1160,10,0,1119,3,0,1080,19,0,1055,52,0,1049,95,0,1023,121,0],[991,127,0,1030,141,0,1067,157,0,1099,180,0,1112,217,0,1130,184,0,1166,169,0,1211,169,0,1256,169,0,1301,169,0,1345,169,0,1390,169,0,1428,182,0,1445,217,0,1460,182,0,1490,157,0,1527,143,0,1568,131,0,1568,119,0,1526,112,0,1509,76,0,1493,33,0,1456,7,0,1410,7,0,1374,34,0,1348,66,0,1302,66,0,1255,66,0,1209,66,0,1185,32,0,1147,6,0,1102,8,0,1065,35,0,1052,78,0,1034,113,0,991,120,0],[961,129,0,1016,140,0,1065,157,0,1099,188,0,1102,245,0,1129,222,0,1139,172,0,1195,166,0,1253,166,0,1310,166,0,1368,166,0,1424,172,0,1430,226,0,1458,241,0,1460,184,0,1498,157,0,1547,140,0,1601,127,0,1601,119,0,1551,117,0,1508,104,0,1503,55,0,1473,17,0,1425,6,0,1381,27,0,1357,67,0,1307,67,0,1257,67,0,1207,67,0,1181,30,0,1138,6,0,1090,15,0,1058,51,0,1051,101,0,1010,117,0,961,118,0],[926,122,0,991,139,0,1054,157,0,1099,187,0,1100,259,0,1128,270,0,1130,199,0,1169,159,0,1241,159,0,1312,159,0,1384,159,0,1429,193,0,1430,265,0,1458,263,0,1460,192,0,1501,157,0,1564,139,0,1633,127,0,1633,117,0,1579,116,0,1526,118,0,1506,75,0,1484,28,0,1436,7,0,1386,25,0,1359,69,0,1305,69,0,1251,69,0,1198,69,0,1172,23,0,1122,7,0,1074,29,0,1055,78,0,1032,118,0,978,116,0,926,119,0],[896,126,0,977,138,0,1052,157,0,1099,196,0,1100,280,0,1127,304,0,1129,220,0,1156,155,0,1239,150,0,1323,150,0,1406,156,0,1429,223,0,1434,307,0,1459,276,0,1460,192,0,1510,156,0,1585,138,0,1666,123,0,1666,117,0,1609,115,0,1551,117,0,1505,99,0,1494,44,0,1449,11,0,1395,21,0,1364,67,0,1309,71,0,1252,71,0,1197,68,0,1166,21,0,1111,11,0,1066,43,0,1056,99,0,1010,117,0,953,115,0,896,116,0],[863,121,0,955,137,0,1052,139,0,1099,198,0,1100,295,0,1123,344,0,1129,248,0,1136,156,0,1229,140,0,1326,140,0,1420,155,0,1430,244,0,1437,341,0,1459,298,0,1460,201,0,1504,139,0,1601,137,0,1696,125,0,1696,114,0,1634,115,0,1572,117,0,1510,119,0,1501,64,0,1463,18,0,1403,18,0,1367,65,0,1310,73,0,1248,73,0,1194,65,0,1156,18,0,1097,18,0,1060,65,0,1048,119,0,986,117,0,924,115,0,863,116,0],[833,125,0,943,135,0,1053,136,0,1099,207,0,1100,318,0,1120,380,0,1128,269,0,1130,159,0,1225,124,0,1335,124,0,1428,160,0,1430,271,0,1440,381,0,1459,316,0,1460,205,0,1508,136,0,1619,135,0,1728,124,0,1728,113,0,1661,114,0,1594,116,0,1527,119,0,1499,80,0,1469,24,0,1405,19,0,1367,71,0,1315,87,0,1248,87,0,1193,73,0,1157,20,0,1093,22,0,1060,77,0,1034,119,0,967,116,0,900,114,0,833,113,0],[833,131,0,961,133,0,1067,99,0,1099,208,0,1100,336,0,1117,407,0,1128,279,0,1130,151,0,1226,91,1,1354,82,1,1428,161,0,1432,289,0,1444,416,0,1459,325,0,1460,197,0,1495,100,0,1600,133,0,1728,131,0,1728,112,0,1664,114,0,1599,116,0,1535,119,0,1496,94,0,1474,35,0,1413,23,0,1374,71,0,1318,76,1,1253,71,1,1189,67,1,1146,23,0,1086,35,0,1064,94,0,1026,120,0,962,116,0,897,114,0,833,112,0],[833,129,0,960,129,0,1078,90,0,1099,210,0,1100,337,0,1117,408,0,1128,281,0,1130,154,0,1210,86,1,1337,90,1,1428,147,0,1431,275,0,1442,401,0,1459,343,0,1460,216,0,1480,96,0,1601,129,0,1728,129,0,1728,112,0,1669,114,0,1610,116,0,1554,115,1,1505,82,1,1464,42,0,1408,38,0,1366,70,1,1307,71,1,1248,73,1,1189,75,1,1152,38,0,1097,41,0,1059,83,1,1008,113,1,951,116,0,892,114,0,833,112,0],[833,126,0,915,124,0,960,184,1,1001,255,1,1042,326,1,1083,396,1,1118,399,0,1152,347,1,1234,350,1,1315,353,1,1397,356,1,1442,398,0,1476,396,1,1518,326,1,1559,255,1,1601,185,1,1646,124,0,1728,126,0,1728,112,0,1662,115,0,1613,150,1,1572,202,1,1531,253,1,1490,305,1,1444,345,0,1379,345,1,1313,345,1,1247,345,1,1182,345,1,1116,345,0,1070,306,1,1029,254,1,989,202,1,948,151,1,899,115,0,833,112,0],[833,123,0,885,119,1,938,119,1,991,119,1,1043,119,1,1096,119,1,1149,119,1,1201,119,1,1254,120,1,1307,120,1,1359,120,1,1412,120,1,1465,120,1,1518,120,1,1570,120,1,1623,120,1,1676,120,1,1728,123,0,1728,113,0,1675,115,1,1623,115,1,1570,115,1,1517,115,1,1465,115,1,1412,115,1,1359,115,1,1307,115,1,1254,115,1,1201,115,1,1149,115,1,1096,115,1,1043,115,1,991,115,1,938,115,1,885,115,1,833,113,0]];
  // the F-14 Tomcat (from the user's 3D print kit, 2026-11-10: its body, its two wings put on their pivots under the
  // glove, spread 20°, as it flies): 49 columns nose to tail; 18 rows over its top, lines along it from wingtip to
  // wingtip (close over its body and its twin tails, wide over the wings), 18 back under it. Its outline and its steep
  // parts (the tails, the canopy, the nacelles) bright; off its edge, hidden; its far side hidden. Turning round
  // slowly, seen from above, lifting with the music. (F14_YZ: for each column, each row's y, z in tenths, 1: off it)
  const F14 = built((set) => {
    const S = 0.0118, xc = 128, yc = 128, zc = 18, P = [];
    for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) {
      const d = F14_YZ[c], y = d[r * 3] / 10, z = d[r * 3 + 1] / 10;
      P.push([(y - yc) * S, (z - zc) * S, (F14_X[c] - xc) * S, d[r * 3 + 2]]);
    }
    const at = (r, c) => P[Math.max(0, Math.min(COLS - 1, c)) * ROWS + Math.max(0, Math.min(ROWS - 1, r))];
    for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) {
      const p = at(r, c), a = at(r, c + 1), b = at(r, c - 1), u = at(r + 1, c), w = at(r - 1, c);
      const tu = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], tv = [u[0] - w[0], u[1] - w[1], u[2] - w[2]];
      const n = [tu[1] * tv[2] - tu[2] * tv[1], tu[2] * tv[0] - tu[0] * tv[2], tu[0] * tv[1] - tu[1] * tv[0]];
      const steep = Math.abs(u[1] - w[1]) > 1.3 * Math.abs(u[0] - w[0]) + 0.004;
      if (p[3]) continue;                                                     // (off its edge here: hidden)
      const edge = r === 0 || r === 17 || r === 18 || r === 35 || u[3] || w[3] || a[3] || b[3];
      set(r, c, [p[0], p[1], p[2]], r < 18 ? 1 : 0.45, edge ? 1 : steep ? 0.8 : 0.32, n);
    }
  }, camSway(0.4, -0.42, 3.4, 0), (t, l) => ({ a: t * 0.22, dy: 0.05 * l }));
  // the Top Gun wings (after the user's picture of its logo, 2026-11-10): the bar across the top (either side of the
  // letters), three stripes on each wing, the bar under them, the star, and TOP GUN (added 2026-11-10, the user's
  // ask); each on rows of its own (two hidden between), the bars raised along their middles, down to their edges
  // (bright); the star in rings from its peak out to its points, its ridges bright; the letters solid, in front of
  // the rest, each outline (and its holes) a row at its front and the next at its back, side by side on the
  // star's rows. Lifting with the music. In the picture's measure (its pixels)
  const TG_BARS = [   // [first row, rows, first column, last column, colour, its corners: top left, top right, bottom right, bottom left]
    [0, 3, 0, 22, 0.12, [[47, 47], [212, 47], [212, 66], [59, 66]]], [0, 3, 26, 48, 0.12, [[589, 47], [752, 47], [740, 66], [589, 66]]],   // (the top bar)
    [5, 3, 0, 22, 0.5, [[67, 75], [212, 75], [212, 93], [82, 93]]], [5, 3, 26, 48, 0.5, [[589, 76], [734, 76], [723, 93], [589, 93]]],
    [10, 3, 0, 22, 0.5, [[84, 105], [212, 105], [212, 120], [97, 120]]], [10, 3, 26, 48, 0.5, [[589, 105], [717, 105], [707, 120], [589, 120]]],
    [15, 3, 0, 22, 0.5, [[101, 132], [212, 132], [212, 147], [112, 147]]], [15, 3, 26, 48, 0.5, [[589, 132], [700, 132], [691, 147], [589, 147]]],
    [20, 3, 0, 48, 0.12, [[118, 159], [681, 159], [669, 177], [128, 177]]],                 // (the bar under them)
  ];
  // the letters, block capitals in a box (0-1 across, 0-1 down; S, H: their strokes' widths, up and across), each
  // [its left and right in the picture, its outline, its hole]; and where each outline goes: [its letter, the hole?,
  // the front's row (its back's the next), its first column]
  const TG_S = 0.36, TG_H = 0.18;
  const TG_LETTERS = (() => {
    const S = TG_S, H = TG_H, R = 1 - S, chamf = [[0.15, 0], [0.85, 0], [1, 0.1], [1, 0.9], [0.85, 1], [0.15, 1], [0, 0.9], [0, 0.1]];
    return {
      T: [214, 266, [[0, 0], [1, 0], [1, H], [0.5 + S / 2, H], [0.5 + S / 2, 1], [0.5 - S / 2, 1], [0.5 - S / 2, H], [0, H]]],
      O: [272, 327, chamf, [[S, H], [R, H], [R, 1 - H], [S, 1 - H]]],
      P: [333, 383, [[0, 0], [0.85, 0], [1, 0.1], [1, 0.5], [0.85, 0.6], [S, 0.6], [S, 1], [0, 1]], [[S, H], [R, H], [R, 0.6 - H], [S, 0.6 - H]]],
      G: [408, 462, [[0, 0], [1, 0], [1, 0.3], [R, 0.3], [R, H], [S, H], [S, 1 - H], [R, 1 - H], [R, 0.62], [0.5, 0.62], [0.5, 0.46], [1, 0.46], [1, 1], [0, 1]]],
      U: [468, 523, [[0, 0], [S, 0], [S, 1 - H], [R, 1 - H], [R, 0], [1, 0], [1, 0.9], [0.85, 1], [0.15, 1], [0, 0.9]]],
      N: [529, 586, [[0, 0], [S, 0], [R, 0.58], [R, 0], [1, 0], [1, 1], [R, 1], [S, 0.42], [S, 1], [0, 1]]],
    };
  })();
  const TG_PLACE = [["T", 0, 25, 0], ["O", 1, 25, 11], ["O", 0, 25, 32], ["P", 1, 25, 43], ["P", 0, 29, 0], ["G", 0, 29, 32], ["U", 0, 33, 0], ["N", 0, 33, 32]];
  const TG_BADGE = built((set) => {
    const K = 1 / 330, D = 0.06, P = (x, y, z) => [(x - 400) * K, -(y - 152) * K, z];
    for (const [r0, nr, c0, c1, q, [a, b, cc, d]] of TG_BARS) {
      const across = nr === 4 ? [[0, 0], [0.3, 1], [0.7, 1], [1, 0]] : [[0, 0], [0.5, 1], [1, 0]];
      for (let i = 0; i < nr; i++) for (let c = c0; c <= c1; c++) {
        const u = (c - c0) / (c1 - c0), [s, h] = across[i], end = c === c0 || c === c1 ? 0 : 1;
        const tx = a[0] + (b[0] - a[0]) * u, ty = a[1] + (b[1] - a[1]) * u, bx = d[0] + (cc[0] - d[0]) * u, by = d[1] + (cc[1] - d[1]) * u;
        set(r0 + i, c, P(tx + (bx - tx) * s, ty + (by - ty) * s, -D * h * end), q, h && end ? 0.4 : 1, [0, 0, -1]);
      }
    }
    const star = Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5, R = i % 2 ? 19 : 47; return [386 + R * Math.cos(a), 206 + R * Math.sin(a)]; });
    for (let k = 0; k <= 8; k++) for (let j = 0; j <= 10; j++) {                           // (the star: rows 25-33, columns 19-29: its corners)
      const [ex, ey] = star[j % 10], s = k / 8;
      set(25 + k, 19 + j, P(386 + (ex - 386) * s, 206 + (ey - 206) * s, -D * 1.8 * (1 - s)), 1, k === 8 || (j % 2 === 0 && k > 0) ? 1 : 0.35, [0, 0, -1]);
    }
    for (const [ch, hole, r, c0] of TG_PLACE) {                                             // (the letters: top 40, bottom 150)
      const [x0, x1, out, hl] = TG_LETTERS[ch], V = hole ? hl : out;
      V.concat([V[0]]).forEach(([u, v], j) => {
        for (const back of [0, 1]) set(r + back, c0 + j, P(x0 + (x1 - x0) * u, 40 + 110 * v, back ? -D * 1.2 : -D * 2.3), 0.85, back ? 0.5 : 1, [0, 0, -1]);
      });
    }
  }, camSway(0.5, -0.05, 2.5, 0), (t, l) => ({ a: 0, dy: 0.04 * l }));
  // a missile (2026-11-10, the user's ask: "add missiles as a separate object"): an air-to-air missile, its own simple
  // model, solid: its body round (rows 0-21: its tail's middle, back along it to its nose's point; columns round
  // it), a warhead band; four tail fins (rows 26-27: their two faces) and four canards near its nose (rows 31-32),
  // each fin a plate on columns of its own (two hidden between). Turning slowly, lifting with the music
  const MISSILE = (() => {
    const RB = 0.085, TAIL = -1.12, NOSE0 = 0.66, TIP = 1.14;
    const body = (r) => {                       // [along, its radius, bright]
      if (r === 0) return [TAIL, 0, 0.5];
      if (r <= 15) { const x = TAIL + ((r - 1) / 14) * (NOSE0 - TAIL); return [x, RB, r === 1 || r === 11 || r === 12 ? 1 : 0.3]; }
      const f = (r - 15) / 6, x = NOSE0 + f * (TIP - NOSE0);
      return [x, RB * Math.sqrt(Math.max(0, 1 - f * f)) * (1 - 0.08 * f), r === 15 ? 0.8 : 0.45];
    };
    const fin = (V) => around(V, 9);
    const TAILF = fin([[TAIL + 0.02, RB], [-0.8, RB], [-0.98, 0.29], [TAIL + 0.02, 0.29]]);
    const CANARD = fin([[0.38, RB], [0.6, RB], [0.42, 0.24]]);
    return shell((r, c) => {
      if (r <= 21) {
        const [x, rad, q] = body(r), a = (c / 48) * TAU;
        return [[x, rad * Math.cos(a), rad * Math.sin(a)], q, 1, 0];
      }
      const set = r === 26 || r === 27 ? TAILF : r === 31 || r === 32 ? CANARD : null;
      if (!set || c > 45 || c % 12 > 9) return null;
      const k = Math.floor(c / 12), j = c % 12, p = (k * Math.PI) / 2 + Math.PI / 4, th = (r === 26 || r === 31 ? 1 : -1) * 0.007;
      const [x, o] = set[j], cp = Math.cos(p), sp = Math.sin(p);
      return [[x, o * cp - th * sp, o * sp + th * cp], set.corners.includes(j) ? 1 : 0.6, 1, 1 + k, false];
    }, camSway(0.35, -0.3, 3.2, 0), (t, l) => ({ a: t * 0.25, dy: 0.05 * l }));
  })();
  // </topgun>
  // <themes3> ---- ten more themes' (2026-11-10): Pokémon's Poké Ball; a thunderbolt (Pokémon's, AC/DC's, Metallica's);
  // Sonic's gold ring and a chaos emerald; Doom's spiked orb; Star Wars' Death Star and a TIE fighter; a
  // throwing star (Metallica); Pink Floyd's prism, the light through it; a heart (Valentine's Day), a shamrock
  // (St Patrick's Day), a poppy (ANZAC Day). Solid, in the round.
  // shell(F): a model on the grid from its surfaces: F(r, c) gives each shown point [[x, y, z], bright, seen, part,
  // out] (or null: hidden); out: its outward direction (false: none, always seen; left out: found from its
  // neighbours along its row and its column, round where a row's ends meet, and turned outward by what most of
  // its part's points say). pulse(t, level): its size each frame (none: as built)
  function shell(F, cam, move, pulse) {
    const G = [], OUT = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) G.push(F(r, c));
    const at = (r, c) => (r < 0 || r >= ROWS ? null : G[r * COLS + c]);
    const part = (o) => (o && o[3]) || 0;
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const mid = {}, say = {};
    for (const o of G) if (o) { const m = mid[part(o)] || (mid[part(o)] = [0, 0, 0, 0]); for (let x = 0; x < 3; x++) m[x] += o[0][x]; m[3]++; }
    for (const k in mid) { for (let x = 0; x < 3; x++) mid[k][x] /= mid[k][3]; say[k] = 0; }
    const round = (r) => { const a = at(r, 0), b = at(r, COLS - 1); return !!(a && b && Math.hypot(...sub(a[0], b[0])) < 1e-6); };
    const step = (r, c, dc) => {
      const o = at(r, c), rd = dc && round(r);
      let a = dc ? (c + 1 < COLS ? at(r, c + 1) : rd ? at(r, 1) : null) : at(r + 1, c);
      let b = dc ? (c > 0 ? at(r, c - 1) : rd ? at(r, COLS - 2) : null) : at(r - 1, c);
      if (!a || part(a) !== part(o)) a = o;
      if (!b || part(b) !== part(o)) b = o;
      return sub(a[0], b[0]);
    };
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const o = G[r * COLS + c];
      if (!o) { OUT.push(null); continue; }
      if (o[4] !== undefined) { OUT.push([o[4] || null, false]); continue; }
      const du = step(r, c, true), dv = step(r, c, false), w = sub(o[0], mid[part(o)]);
      let n = [du[1] * dv[2] - du[2] * dv[1], du[2] * dv[0] - du[0] * dv[2], du[0] * dv[1] - du[1] * dv[0]], free = true;
      if (Math.hypot(...n) < 1e-9) { n = w; free = false; }                      // (where a row meets in one point: straight out)
      const l = Math.hypot(...n) || 1; n = n.map((x) => x / l);
      if (free) say[part(o)] += Math.sign(n[0] * w[0] + n[1] * w[1] + n[2] * w[2]);
      OUT.push([n, free]);
    }
    for (let i = 0; i < G.length; i++) if (OUT[i] && OUT[i][1] && say[part(G[i])] < 0) OUT[i][0] = OUT[i][0].map((x) => -x);
    let k = 1, kt = -1;
    const live = pulse ? (r, c, l) => {
      const i = r * COLS + c, o = G[i];
      if (!o) return null;
      if (kt !== T) { kt = T; k = pulse(T, l); }
      return [[o[0][0] * k, o[0][1] * k, o[0][2] * k], o[1], o[2], OUT[i][0]];
    } : null;
    return built((set) => {
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) { const i = r * COLS + c, o = G[i]; if (o) set(r, c, o[0], o[1], o[2], OUT[i][0]); }
    }, cam, move, live);
  }
  // an outline's m + 1 points round it (the last the first again), its corners on points, the rest spread along
  // its edges by their lengths; .corners: which points its corners are
  function around(V, m = 48) {
    const n = V.length, L = V.map((a, i) => Math.hypot(V[(i + 1) % n][0] - a[0], V[(i + 1) % n][1] - a[1])), tot = L.reduce((a, b) => a + b, 0);
    const k = L.map((l) => Math.max(1, Math.round((l / tot) * m)));
    const big = () => k.reduce((b, x, i) => (L[i] / x > L[b] / k[b] ? i : b), 0), small = () => k.reduce((b, x, i) => (x > 1 && L[i] / x < L[b] / k[b] ? i : b), k.findIndex((x) => x > 1));
    while (k.reduce((a, b) => a + b, 0) < m) k[big()]++;
    while (k.reduce((a, b) => a + b, 0) > m) k[small()]--;
    const pts = [], corners = [];
    V.forEach((a, i) => { const b = V[(i + 1) % n]; corners.push(pts.length); for (let j = 0; j < k[i]; j++) pts.push([a[0] + ((b[0] - a[0]) * j) / k[i], a[1] + ((b[1] - a[1]) * j) / k[i]]); });
    pts.push(pts[0]); pts.corners = corners.concat([m]);
    return pts;
  }
  // a block of an outline (E: its points round it, about its middle at [0, 0], which it must see all of): rows
  // n of them, its back (from its middle out), the bevel, its side, the front's bevel, its front (from its edge in to
  // its middle); T half its thickness, B its bevel (a part of the way in); M: where each point's rings go in to
  // (left out: [0, 0])
  function slabRow(E, n, T, B, M) {
    const h = (n - 4) / 2, bz = T * 0.4, prof = [];
    for (let i = 0; i < h; i++) prof.push([(i / (h - 1)) * (1 - B), T, 0.25, [0, 0, 1]]);
    prof.push([1 - B * 0.3, T - bz * 0.3, 0.5], [1, T - bz, 0.6], [1, -(T - bz), 0.7], [1 - B * 0.3, -(T - bz * 0.3), 1]);
    for (let i = h - 1; i >= 0; i--) prof.push([(i / (h - 1)) * (1 - B), -T, i === h - 1 ? 0.9 : 0.4, [0, 0, -1]]);
    return (k, c, part = 0) => { const [s, z, q, o] = prof[k], e = E[c], m = M ? M[c] : [0, 0];
      return [[m[0] + (e[0] - m[0]) * s, m[1] + (e[1] - m[1]) * s, z], E.corners && E.corners.includes(c) && s > 0.9 ? 1 : q, 1, part, o]; };
  }
  // a pillow of an outline (the same): n rows, the back's from its middle out, then the front's from its edge in;
  // T its thickness in the middle
  function puffRow(E, n, T) {
    const h = n / 2;
    return (k, c, part = 0) => {
      const back = k < h, j = back ? k : n - 1 - k, ph = (j / (h - 1)) * (Math.PI / 2), s = Math.sin(ph), z = T * Math.sqrt(Math.cos(ph)), e = E[c];
      return [[e[0] * s, e[1] * s, back ? z : -z], back ? 0.25 : 0.35 + 0.65 * s ** 8, 1, part];
    };
  }
  const POKE_BALL = (() => {                       // its red top, white bottom, the black band round it, the button at the front.
    const B = [];                                 // Its grid's pole at the front (rows: rings round the button, out from it; the button a flat
    for (let i = 0; i < 4; i++) B.push((0.3 * i) / 3);                          // disc, then its ring, in), columns round from its right;
    B.push(0.34, 0.42);                                                          // the band on columns of its own, either side
    for (let i = 0; i < 30; i++) B.push(0.47 + (i / 29) * (Math.PI - 0.5));
    const A = [];
    for (let i = 0; i < 20; i++) A.push(0.1 + (i / 19) * (Math.PI - 0.2));
    A.push(Math.PI - 0.06, Math.PI, Math.PI + 0.06);
    for (let i = 0; i < 22; i++) A.push(Math.PI + 0.1 + (i / 21) * (Math.PI - 0.2));
    A.push(TAU - 0.06, TAU, TAU + 0.06, TAU + 0.1);
    return shell((r, c) => {
      const b = B[r], a = A[c], d = [Math.sin(b) * Math.cos(a), Math.sin(b) * Math.sin(a), -Math.cos(b)];
      let R = 0.8, q = d[1] > 0 ? 0.55 : 0.2, f = d[1] > 0 ? 1 : 0.8, n = d;
      if ((c >= 20 && c <= 22) || (c >= 45 && c <= 47)) { R = 0.76; q = 0; f = 0.35; }
      if (r <= 3) { R = 0.86 / Math.cos(b); q = 1; f = 1; n = [0, 0, -1]; } else if (r <= 5) { R = 0.75; q = 0; f = 0.35; }
      return [[d[0] * R, d[1] * R, d[2] * R], q, f, 0, n];
    }, camSway(0.35, -0.1, 3.0, 0), (t, l) => ({ a: 0.25 * Math.sin(t * 0.9) * (0.4 + l), dy: 0.06 * l }));
  })();
  const BOLT_V = [[-0.12, 0.95], [0.42, 0.95], [0.1, 0.2], [0.42, 0.2], [-0.3, -0.95], [-0.04, -0.1], [-0.36, -0.1]];
  const BOLT_SOLID = (() => {                     // (its faces' rings in to its middle line, top to tip, so it's one solid bolt: in to one
    const at = ([x, y]) => [x * 0.95 - 0.02, y * 0.95];                           // point, its top was three triangles: 2026-11-10)
    const E = around(BOLT_V.map(at)), SP = [[0.15, 0.95], [0, 0.05], [-0.3, -0.95]].map(at);
    const near = ([x, y]) => {                    // (the nearest point on the middle line)
      let best = null, bd = 1e9;
      for (let i = 0; i + 1 < SP.length; i++) {
        const a = SP[i], b = SP[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], f = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
        const p = [a[0] + dx * f, a[1] + dy * f], d = Math.hypot(x - p[0], y - p[1]);
        if (d < bd) { bd = d; best = p; }
      }
      return best;
    };
    const S = slabRow(E, 36, 0.11, 0.12, E.map(near));
    return shell((r, c) => S(r, c), camSway(0.55, -0.08, 3.0, 0), (t, l) => ({ a: 0.45 * Math.sin(t * 0.5), dy: 0.08 * l * l }));
  })();
  const GOLD_RING = shell((r, c) => {             // (each row round the ring, at an angle round its tube)
    const b = (r / 35) * TAU, a = (c / 48) * TAU, R = 0.7, rr = 0.15, cb = Math.cos(b), sb = Math.sin(b);
    return [[(R + rr * cb) * Math.cos(a), (R + rr * cb) * Math.sin(a), rr * sb], cb > 0.5 ? 1 : 0.4, 1, 0, [cb * Math.cos(a), cb * Math.sin(a), sb]];
  }, camSway(0.3, -0.05, 2.8, 0), (t, l) => ({ a: t * 1.5, dy: 0.05 * Math.sin(t * 2) + 0.06 * l }));
  const CHAOS_EMERALD = (() => {                  // a cut gem, eight-sided: its table, crown, girdle, and down its pavilion to the point
    const prof = [];
    for (let i = 0; i < 7; i++) prof.push([(0.5 * i) / 6, 0.42, i === 6 ? 1 : 0.4]);
    for (let i = 1; i <= 5; i++) prof.push([0.5 + (0.38 * i) / 5, 0.42 - (0.24 * i) / 5, i === 5 ? 1 : 0.5]);
    prof.push([0.88, 0.14, 1], [0.88, 0.08, 1]);
    for (let i = 1; i <= 22; i++) prof.push([0.88 * (1 - i / 22), 0.08 - (0.88 * i) / 22, i === 22 ? 1 : 0.45]);
    return shell((r, c) => {
      const [R, y, q] = prof[r], a = (c / 48) * TAU, w = Math.PI / 4, m = ((a % w) + w) % w, k = Math.cos(Math.PI / 8) / Math.cos(m - Math.PI / 8);
      return [[R * k * Math.cos(a), y, R * k * Math.sin(a)], c % 6 === 0 ? 1 : q, 1, 0];
    }, camSway(0.3, -0.3, 3.0, 0), (t, l) => ({ a: t * 0.4, dy: 0.05 * Math.sin(t * 1.1) + 0.06 * l }));
  })();
  const SPIKE_ORB = (() => {                      // Doom: a ball, twelve spikes out of it, glowing to their tips; swelling with the music
    const dir = (r, c) => { const b = (r / 35) * Math.PI, a = (c / 48) * TAU; return [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)]; };
    const S = [dir(0, 0), dir(35, 0)];              // (its spikes' tips on the grid's points, so each comes to a point: the poles, two rings of six)
    for (let k = 0; k < 6; k++) S.push(dir(12, k * 8), dir(23, k * 8 + 4));
    return shell((r, c) => {
      const d = dir(r, c);
      let h = 0;
      for (const s of S) h = Math.max(h, 1 - Math.acos(Math.min(1, d[0] * s[0] + d[1] * s[1] + d[2] * s[2])) / 0.42);
      const R = 0.5 * (1 + 0.95 * h);
      return [[d[0] * R, d[1] * R, d[2] * R], 0.2 + 0.8 * h, 1, 0];
    }, camSway(0.5, -0.1, 3.1, 0), (t, l) => ({ a: t * 0.3, dy: 0.03 * Math.sin(t * 1.3) }), (t, l) => 1 + 0.12 * l);
  })();
  const DEATH_STAR = (() => {                     // its trench round the middle, its dish up on the left of its front, lights dotted over it
    const B = [];
    for (let i = 0; i < 16; i++) B.push(0.03 + (i / 15) * (Math.PI / 2 - 0.13));
    B.push(Math.PI / 2 - 0.06, Math.PI / 2 - 0.025, Math.PI / 2 + 0.025, Math.PI / 2 + 0.06);
    for (let i = 0; i < 16; i++) B.push(Math.PI / 2 + 0.1 + (i / 15) * (Math.PI / 2 - 0.13));
    const D = ((v) => { const l = Math.hypot(...v); return v.map((x) => x / l); })([-0.35, 0.42, -0.84]), DR = 0.38;
    return shell((r, c) => {
      const b = B[r], a = (c / 48) * TAU, d = [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)];
      const th = Math.acos(Math.min(1, d[0] * D[0] + d[1] * D[1] + d[2] * D[2])), hash = Math.abs(Math.sin(r * 12.9898 + c * 78.233) * 43758.5453) % 1;
      let R = 0.8, q = hash < 0.12 ? 0.8 : 0.25, f = 0.85;
      if (r === 17 || r === 18) { R = 0.77; q = 0.05; f = 0.4; }
      if (th < DR) { R = 0.8 * (1 - 0.2 * (1 - (th / DR) ** 2)); q = th > DR * 0.8 || th < 0.07 ? 1 : 0.2; f = 1; }
      return [[d[0] * R, d[1] * R, d[2] * R], q, f, 0];
    }, camSway(0.45, -0.1, 3.0, 0), (t, l) => ({ a: 0.5 * Math.sin(t * 0.15), dy: 0.04 * l }));   // (its dish kept round the front)
  })();
  const TIE_FIGHTER = (() => {                    // its ball of a cockpit (rows 0-13: its window at the front), the struts out each side
    const hex = [[0, 0.85], [0.62, 0.42], [0.62, -0.42], [0, -0.85], [-0.62, -0.42], [-0.62, 0.42]];   // (16-19), the two wings (22-35:
    const E = around(hex, 22), P = puffRow(E, 14, 0.03);                                        // the left columns 0-22, the right 26-48)
    return shell((r, c) => {
      if (r <= 13) {
        const b = 0.05 + (r / 13) * (Math.PI - 0.1), a = (c / 48) * TAU, d = [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)], front = -d[2];
        let q = 0.4, f = 1, R = 0.27;
        if (front > 0.88) { R = 0.262; q = c % 6 === 0 ? 1 : 0.05; f = 0.6; } else if (front > 0.8) q = 1;
        return [[d[0] * R, d[1] * R, d[2] * R], q, f, 0, d];
      }
      if (r >= 16 && r <= 19) {
        const a = (c / 48) * TAU, x = -0.72 + (1.44 * (r - 16)) / 3;
        return [[x, 0.06 * Math.cos(a), 0.06 * Math.sin(a)], 0.5, 0.9, 1, [0, Math.cos(a), Math.sin(a)]];
      }
      if (r < 22 || (c > 22 && c < 26)) return null;
      const side = c <= 22 ? -1 : 1, j = side < 0 ? c : c - 26, o = P(r - 22, j, side < 0 ? 2 : 3), [Z, Y, X] = o[0];
      return [[side * 0.74 + side * X, Y, Z], E.corners.includes(j) ? 1 : o[1], 1, o[3]];
    }, camSway(0.5, -0.1, 3.2, 0), (t, l) => ({ a: 0.6 * Math.sin(t * 0.35), dy: 0.04 * Math.sin(t * 0.9) + 0.04 * l }));
  })();
  // Metallica's throwing star (2026-11-10, after the user's picture; vizshapes.js: its 16 pieces), each piece a slab:
  // rows 7 a piece (2 hidden between): its back's middle, a ring, its edge, the front's edge, two rings in, its
  // middle; four pieces side by side (10 columns each, 2 hidden between)
  const SHURIKEN = (() => {
    const T = 0.045, PCS = MET_STAR.map((V) => {
      const m = [0, 1].map((x) => V.reduce((a, p) => a + p[x], 0) / V.length);
      return { m, E: around(V.map(([x, y]) => [x - m[0], y - m[1]]), 9) };
    });
    const PROF = [[0, T, 0.2, [0, 0, 1]], [0.55, T, 0.2, [0, 0, 1]], [1, T, 0.5], [1, -T, 1], [0.7, -T, 0.4, [0, 0, -1]], [0.4, -T, 0.3, [0, 0, -1]], [0, -T, 0.3, [0, 0, -1]]];
    return shell((r, c) => {
      const k = r % 9, i = Math.floor(c / 12), j = c % 12, n = Math.floor(r / 9) * 4 + i;
      if (k > 6 || j > 9 || i > 3 || n >= PCS.length) return null;
      const { m, E } = PCS[n], [s, z, q, o] = PROF[k], e = E[j];
      return [[m[0] + e[0] * s, m[1] + e[1] * s, z], E.corners.includes(j) && s > 0.9 ? 1 : q, 1, 1 + n, o];
    }, camSway(0.45, -0.08, 3.0, 0), (t, l) => ({ a: 0.6 * Math.sin(t * 0.35), dy: 0.06 * l }));
  })();
  // Pink Floyd's wall (2026-11-10, the user's ask; made a solid block the same day: "make the brick wall 3d"): its
  // front (rows 2-32, columns 3-45): six courses of five rows, three and a half bricks across, each course half a
  // brick along from the one under it, the bricks standing out of the mortar, the mortar bright (the rows and columns
  // next to it close by, flush with it: no lines from it into the bricks), the bricks' faces dim. Round it, a ring
  // flush with its edge (rows 1 and 33, columns 2 and 46), dim, and outside that its back (rows 0 and 34, columns 1
  // and 47): its top, ends and bottom are the lines between the two (the courses' lines brighter round the ends);
  // the outermost rows and columns on the back too, not drawn. (A ring between, so that no line from the bright
  // mortar runs back: lines are coloured from both their ends.)
  const BRICK_WALL = built((set) => {
    const FX = [0, 0.002, 0.3, 0.5, 0.7, 0.998], FY = [0, 0.003, 0.37, 0.63, 0.997], D = 0.11, T = 0.36, UW = 0.2875, CH = 0.2057;
    const W = 7 * UW, H = 6 * CH;
    const X = (c) => -W / 2 + (Math.floor((c - 3) / 6) + FX[(c - 3) % 6]) * UW, Y = (r) => H / 2 - (Math.floor((r - 2) / 5) + FY[(r - 2) % 5]) * CH;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const rc = Math.min(32, Math.max(2, r)), cc = Math.min(45, Math.max(3, c)), k = Math.floor((rc - 2) / 5), i = (rc - 2) % 5;
      if (r === rc && c === cc) {                                                  // the front
        const joint = i === 0 || c === 3 || c === 45 || (c - 3 + (k % 2 ? 6 : 0)) % 12 === 0;
        const edge = joint || i === 1 || i === 4 || (c - 3) % 6 === 1 || (c - 3) % 6 === 5;
        set(r, c, [X(c), Y(r), edge ? 0 : -D], joint ? 0.9 : 0.05, joint ? 1 : 0.04, [0, 0, -1]);
        continue;
      }
      const back = r === 0 || r >= 34 || c <= 1 || c >= 47, gone = r === 35 || c === 0 || c === 48;
      const n = [c < 3 ? -1 : c > 45 ? 1 : 0, r < 2 ? 1 : r > 32 ? -1 : 0, 0];
      const line = (r === rc && i === 0) || (c === cc && (c === 3 || c === 45 || (c - 3) % 12 === 0 || (c - 3) % 12 === 6));   // (the courses round the ends, the joints over the top)
      set(r, c, [X(cc), Y(rc), back ? T : 0], 0.3, gone ? 0 : line ? 0.7 : 0.22, n);
    }
  }, camSway(0.45, -0.12, 3.1, 0), (t, l) => ({ a: 0.35 * Math.sin(t * 0.25), dy: 0.04 * l }));
  // A band's logo (vizshapes.js: Metallica's, AC/DC's, 2026-11-10, after the user's pictures), solid: each letter's
  // outline (and its holes) a row at its front and the next at its back, its sides between; side by side along the
  // rows (two columns hidden between), the next pair of rows (two hidden between) when a row's full. Swaying,
  // lifting with the music. (dy: up or down, to its middle)
  // (back: where its back is from its front, [x, y, z]: straight back as a rule; Silversun Pickups' deeper, down to
  // the right, as their poster's letters are)
  // (an outline too long for a row (the FF's, 2026-11-11): in pieces, a row each, each starting where the last ended)
  // (cam, move: its own camera and turn, in place of the usual: the KISS faces')
  const logoSolid = (L, dy = 0, back = [0, 0, 0.07], cam, move) => built((set) => {
    let r = 0, c = 0;
    const pieces = flatOf(L, (V) => { const P = V.concat([V[0]]); if (P.length <= COLS) return [P];
      const out = []; for (let i = 0; i < P.length - 1; i += COLS - 2) out.push(P.slice(i, i + COLS - 1)); return out; });
    for (const P of pieces) {
      if (c + P.length > COLS) { r += 4; c = 0; }
      P.forEach(([x, y, z = 0], j) => { for (const b of [0, 1]) set(r + b, c + j, b ? [x + back[0], y + dy + back[1], z - 0.04 + back[2]] : [x, y + dy, z - 0.04], b ? 0.35 : 0.9, b ? 0.45 : 1); });
      c += P.length + 2;
    }
    if (r + 2 > ROWS) throw new Error("logoSolid: too many outlines for the grid");
  }, cam || camSway(0.3, -0.06, 2.6, 0), move || ((t, l) => ({ a: 0.25 * Math.sin(t * 0.3), dy: 0.05 * l })));
  // KISS's faces and logo, solid (2026-11-25, the user: "The KISS faces in the KISS theme should never be distorted"; they
  // had been flat reliefs, the music running down them and bending them). Each makeup contour has a front and back row
  // with sides between. The face moves as one rigid piece: the music only lifts it and
  // turns it a little, as a whole; its camera keeps it facing you, swaying gently. rigid: never morphed into another
  // shape (draw(): the one going shrinks and fades, then this grows in, whole)
  const kissSolid = (L, scale = 1.25) => { const f = logoSolid(L.map((V) => V.map(([x, y]) => [x * scale, y * scale])), 0, [0, 0, 0.1], camSway(0.18, -0.05, 2.6, 0),
    (t, l) => ({ a: 0.12 * Math.sin(t * 0.3) + 0.08 * l * Math.sin(t * 1.9), dy: 0.06 * l - 0.02 })); f.rigid = true; return f; };
  // Shell contours wrap around the sides. Hardware, frets and strings each
  // occupy a separate stroke on the front, with dark cells between strokes.
  function instrumentMesh({ shells, fittings, engraving }) {
    const model = built(set => {
      let row = 0, col = 0;
      function strokes(paths, depth, thickness, brightness) {
        for (const path of paths) {
          for (let i = 0; i < path.length - 1;) {
            const count = Math.min(COLS, path.length - i);
            if (col + count > COLS) { row += thickness ? 4 : 3; col = 0; }
            if (row + (thickness ? 1 : 0) >= ROWS) throw new Error("Instrument exceeds mesh grid");
            for (let j = 0; j < count; j++) {
              const [x, y] = path[i+j];
              set(row, col+j, [x*1.85, y*1.85, depth], brightness, 1);
              if (thickness) set(row+1, col+j, [x*1.85, y*1.85, depth+thickness], 0.35, 0.65);
            }
            col += count + 2;
            i += count - 1;
          }
        }
      }
      strokes(shells, 0, 0.09, 0.95);
      row += 4; col = 0;
      strokes(fittings, -0.025, 0, 0.85);
      strokes(engraving, -0.035, 0, 0.50);
    }, camSway(0.24, -0.05, 2.8, 0),
    (t, level) => ({ a: 0.16 * Math.sin(t * 0.38), dy: 0.045 * level }));
    model.rigid = true;
    return model;
  }
  const METAL_LOGO = logoSolid(MET_LOGO, 0.05), ACDC_LOGO_3D = logoSolid(ACDC_LOGO), SSP_LOGO_3D = logoSolid(SSP_LOGO, 0, [0.03, -0.045, 0.2]);
  const DBZ_LOGO_3D = logoSolid(DBZ_LOGO, 0, [0.02, -0.03, 0.16]);
  const MAJIN_M_3D = logoSolid([MAJIN_M], 0, [0, 0, 0.12]);
  const PR_LOGO_3D = logoSolid(PR_LOGO, 0, [0.02, -0.03, 0.16]);   // (Power Rangers: its sides down to the right, as the picture's)
  const FF_LOGO_3D = logoSolid(FF_LOGO, 0, [0, 0, 0.14]);   // (the Foo Fighters' FF in its ring, 2026-11-11: deep)
  // the DOOM logo (after the model the user pointed to, 2026-11-11: Sketchfab, "DOOM", by Brandon Liebenberg; redrawn
  // the same day closer to it), solid: its four letters, chunky, touching, their holes narrow slits, as if seen from
  // below (each letter taller the further out it is, the outer ones reaching furthest down, the top nearly straight),
  // deep. StormAmp's own drawing of the letters, each an outline (the D's and O's holes their own), made solid as the
  // band logos are (logoSolid)
  const DOOM_LOGO = (() => {
    const T = 0.25, B = -0.25, W = 0.46;                                         // (the letters' top and bottom, and width, before the look from below)
    const D = (x) => [[[x, T], [x + 0.32, T], [x + W, T - 0.12], [x + W, B + 0.12], [x + 0.32, B], [x, B]],
      [[x + 0.19, T - 0.13], [x + 0.25, T - 0.13], [x + 0.29, T - 0.17], [x + 0.29, B + 0.17], [x + 0.25, B + 0.13], [x + 0.19, B + 0.13]]];
    const O = (x) => [[[x + 0.1, T], [x + W - 0.1, T], [x + W, T - 0.1], [x + W, B + 0.1], [x + W - 0.1, B], [x + 0.1, B], [x, B + 0.1], [x, T - 0.1]],
      [[x + 0.19, T - 0.13], [x + W - 0.19, T - 0.13], [x + W - 0.19, B + 0.13], [x + 0.19, B + 0.13]]];
    const M = (x) => [[[x, T], [x + 0.16, T], [x + W / 2, T - 0.14], [x + W - 0.16, T], [x + W, T], [x + W + 0.04, B], [x + W - 0.13, B],
      [x + W - 0.14, T - 0.22], [x + W / 2, T - 0.4], [x + 0.14, T - 0.22], [x + 0.13, B], [x, B]]];
    const letters = [...D(-0.96), ...O(-0.48), ...O(0.0), ...M(0.48)];
    // (the look from below: each letter taller the further out, more so down than up)
    const look = ([x, y]) => { const g = 1 + 0.55 * Math.abs(x) ** 1.6; return [x * (1 + 0.06 * Math.abs(x)), (y > 0 ? y * (1 + 0.25 * (g - 1)) : y * g) - 0.04 * Math.abs(x)]; };
    return logoSolid(letters.map((P) => P.map(look)), 0.08, [0, -0.04, 0.24]);
  })();
  // ---- the zords (2026-11-10, the user's ask, after the zord pack's pictures): StormAmp's own simple models.
  // zp(path, q, f, sides): a tube along path (its points [x, y, z, a, b]: where, and how far out across it, a one way
  // and b the other), 4 sides a box (its corners a and b out), more round; zb(x, y, z, sx, sy, sz): a box (sx long,
  // sy high, sz deep). zkit(parts): them packed into the grid, two hidden rows and columns between, the whole fitted
  // to size across, its middle in the middle. In a model: x to its front (the animals' heads right), y up, z deep;
  // a figure stands facing us (its front -z)
  const zp = (path, q = 0.1, f = 0.85, sides = 4) => ({ path, q, f, sides });   // (a point's 6th, if any: the axis to turn round, for zlathe)
  // (a moving part (2026-11-12): fly(T, level) -> [dx, dy, dz], its offset in the model's own units, each frame; the hidden
  // cells round it go with it, unseen, so no stray lines)
  const zfly = (part, fly) => ({ ...part, fly });
  const zb = (x, y, z, sx, sy, sz, q, f) => zp([[x - sx / 2, y, z, sz / 2, sy / 2], [x + sx / 2, y, z, sz / 2, sy / 2]], q, f);
  const zup = (x, y0, y1, z, sx, sz, q, f, dx = 0) => zp([[x, y0, z, sx / 2, sz / 2], [x + dx, y1, z, sx / 2, sz / 2]], q, f);   // (upright)
  const zkit = (parts, cam, move, size = 2.3) => {
    const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const un = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    const grids = parts.map(({ path, q, f, sides, fly, cs: X, grid }) => grid ? { q, f, fly, g: grid.map((row) => row.map((o) => ({ p: o.slice(0, 3), n: o.slice(3, 6), f: o[6] }))) } : ({ q, f, fly, g: path.map((p, i) => {   // (grid: a part's rows ready made, [x, y, z, nx, ny, nz, shown])   // (X: its own section, [across, up] a side, if any)
      const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)];
      const t = p[5] || un([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);   // (a turned part's points carry their axis)
      const side = un(cr(t, Math.abs(t[1]) > 0.8 ? [0, 0, 1] : [0, 1, 0])), u = cr(side, t);
      return Array.from({ length: sides + 1 }, (_, k) => {
        const an = ((k % sides) / sides) * TAU + (sides === 4 ? Math.PI / 4 : 0);
        const cs = X ? X[k % sides][0] : sides === 4 ? Math.sign(Math.round(Math.cos(an) * 1e6)) : Math.cos(an), sn = X ? X[k % sides][1] : sides === 4 ? Math.sign(Math.round(Math.sin(an) * 1e6)) : Math.sin(an);
        const fn = p[6] || [1, 0];                       // (a turned part's face: how much out, how much along its axis)
        return { p: [0, 1, 2].map((j) => p[j] + side[j] * cs * p[3] + u[j] * sn * p[4]), n: [0, 1, 2].map((j) => (side[j] * cs + u[j] * sn) * fn[0] + t[j] * fn[1]) };
      });
    }) }));
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const G of grids) for (const row of G.g) for (const o of row) for (let j = 0; j < 3; j++) { lo[j] = Math.min(lo[j], o.p[j]); hi[j] = Math.max(hi[j], o.p[j]); }
    const s = size / Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), mid = lo.map((x, j) => (x + hi[j]) / 2);
    const moving = [];                                   // (the moving parts: where on the grid, and each cell's own point)
    const shape = built((set) => {
      let r = 0, c = 0, bh = 0;
      for (const { q, f, g, fly } of grids.slice().sort((A, B) => B.g.length - A.g.length)) {
        const h = g.length, w = g[0].length;
        if (c + w > COLS) { r += bh + 2; c = 0; bh = 0; }
        if (r + h > ROWS) throw new Error("zkit: too many parts for the grid");
        g.forEach((row, i) => row.forEach((o, j) => set(r + i, c + j, o.p.map((x, k) => (x - mid[k]) * s), q, o.f === 0 ? 0 : f, o.n)));
        if (fly) moving.push({ r, c, h, w, q, f, g, fly, d: [0, 0, 0] });
        c += w + 2; bh = Math.max(bh, h);
      }
    }, cam, move, grids.some((G) => G.fly) && ((r, c, l) => {
      if (zat !== T) { zat = T; for (const M of moving) M.d = M.fly(T, l).map((x) => x * s); }
      for (const M of moving) {
        if (r < M.r - 1 || r > M.r + M.h || c < M.c - 1 || c > M.c + M.w) continue;
        const i = Math.max(0, Math.min(M.h - 1, r - M.r)), j = Math.max(0, Math.min(M.w - 1, c - M.c)), o = M.g[i][j], inn = i === r - M.r && j === c - M.c;
        return [o.p.map((x, k) => (x - mid[k]) * s + M.d[k]), M.q, inn ? M.f : 0, inn ? o.n : null];
      }
      return null;
    }) || null);
    let zat = -1;
    return shape;
  };
  const zSway = (t, l) => ({ a: 0.7 * Math.sin(t * 0.18), dy: 0.05 * l });
  const zLegs = (x, y0, y1, z, w, d, q, f) => [-1, 1].map((sd) => zup(x, y0, y1, z * sd, w, d, q, f));
  const zs = (b, t, r, q = 0.85, f = 1) => zp([[b[0], b[1], b[2], r, r], [t[0], t[1], t[2], 0.003, 0.003]], q, f, 3);   // (a spike, a claw, a tooth)
  const zw = (x, y, z, r, w, q = 0.5, f = 0.85) => zp([[x, y, z - w / 2, r, r], [x, y, z + w / 2, r, r]], q, f, 8);       // (a wheel, across)
  const zrow = (n, fn) => Array.from({ length: n }, (_, i) => fn(i, n > 1 ? i / (n - 1) : 0));
  const zordProfile = (yaw, pitch, dist = 2.85) => (t) => ({
    yaw: yaw + 0.22 * Math.sin(t * 0.31), pitch, roll: 0, dist, tx: 0, ty: 0, tz: 0,
  });
  const zordTurn = (t, level) => ({ a: 0.13 * Math.sin(t * 0.57), dy: 0.055 * level });
  // Doom's silhouettes interpreted in Waves' own mesh, with the front facing -z.
  const doomTurn = (t, level) => ({ a: 0.24 * Math.sin(t * 0.8), dy: 0.044 * Math.sin(t * 2) + 0.1 * level });
  const CYBERDEMON = zkit([
    // Broad torso and narrow waist, with a circular implant over the ribs.
    zp([[0, -0.38, 0.06, 0.29, 0.21], [0, -0.05, 0.035, 0.35, 0.24],
      [0, 0.35, 0, 0.48, 0.34], [0, 0.57, 0.01, 0.53, 0.3], [0, 0.66, 0.04, 0.3, 0.2]], 0.32, 0.78, 12),
    zp([[0, 0.32, -0.29, 0.16, 0.16], [0, 0.32, -0.38, 0.12, 0.12]], 1, 1, 9),
    zp([[0, 0.32, -0.385, 0.076, 0.076], [0, 0.32, -0.42, 0.052, 0.052]], 0.95, 1, 7),
    zp([[0, 0.55, -0.13, 0.16, 0.17], [0, 0.78, -0.15, 0.24, 0.21], [0, 0.97, -0.09, 0.19, 0.17]], 0.43, 0.85, 8),
    zb(0, 0.62, -0.33, 0.27, 0.07, 0.05, 0.94, 1),
    ...flatOf([-1, 1], (side) => [
      zp([[0.15 * side, 0.84, -0.07, 0.11, 0.1], [0.3 * side, 0.98, -0.04, 0.094, 0.083],
        [0.42 * side, 1.17, -0.02, 0.059, 0.054], [0.38 * side, 1.35, -0.08, 0.005, 0.005]], 0.86, 1, 7),
      zb(0.11 * side, 0.8, -0.36, 0.12, 0.035, 0.05, 1, 1),
      zp([[0.44 * side, 0.49, -0.18, 0.034, 0.038], [0.3 * side, 0.45, -0.31, 0.033, 0.035],
        [0.19 * side, 0.37, -0.36, 0.027, 0.027]], 0.74, 0.94, 5),
      zp([[0.23 * side, -0.31, 0, 0.17, 0.2], [0.34 * side, -0.63, -0.045, 0.16, 0.16],
        [0.36 * side, -1.02, 0.05, 0.11, 0.14]], side < 0 ? 0.32 : 0.78, 0.92, 7),
      zb(0.36 * side, -1.08, -0.04, 0.33, 0.14, 0.42, 0.78, 0.9),
      zp([[0.43 * side, 0.5, 0, 0.18, 0.17], [0.62 * side, 0.28, 0.035, 0.145, 0.14],
        [0.67 * side, 0.1, -0.12, 0.12, 0.12]], 0.37, 0.85, 8),
    ]),
    zp([[-0.68, 0.11, 0.08, 0.17, 0.18], [-0.7, 0.1, -0.17, 0.19, 0.17],
      [-0.7, 0.1, -0.64, 0.13, 0.13], [-0.7, 0.1, -0.73, 0.17, 0.15],
      [-0.7, 0.1, -0.78, 0.092, 0.087]], 0.97, 1, 10),
    zp([[0.66, 0.12, -0.08, 0.12, 0.13], [0.67, -0.09, -0.17, 0.11, 0.1],
      [0.63, -0.17, -0.28, 0.085, 0.078]], 0.46, 0.9, 7),
    zp([[0.34, -0.57, -0.18, 0.068, 0.064], [0.36, -0.99, -0.11, 0.057, 0.054]], 0.92, 0.98, 6),
    zb(-0.7, 0.28, -0.31, 0.19, 0.073, 0.43, 0.83, 0.97),
    ...zrow(3, (i) => zs([0.59 + 0.055 * i, -0.16, -0.26], [0.58 + 0.065 * i, -0.27, -0.32], 0.026)),
  ], camSway(0.23, -0.13, 3.05, 0), doomTurn);

  const MANCUBUS = zkit([
    zp([[0, -0.57, 0.04, 0.23, 0.24], [0, -0.4, -0.015, 0.4, 0.39],
      [0, -0.13, -0.015, 0.58, 0.45], [0, 0.16, 0, 0.59, 0.42],
      [0, 0.43, 0.045, 0.48, 0.34], [0, 0.58, 0.055, 0.29, 0.22]], 0.32, 0.72, 14),
    zp([[0, 0.42, -0.24, 0.18, 0.14], [0, 0.59, -0.28, 0.23, 0.15],
      [0, 0.76, -0.23, 0.18, 0.14]], 0.55, 0.88, 9),
    zb(0, 0.47, -0.42, 0.23, 0.065, 0.065, 0.82, 1),
    zp([[0, -0.42, -0.343, 0.16, 0.034], [0, -0.24, -0.457, 0.25, 0.032],
      [0, -0.08, -0.482, 0.29, 0.029]], 0.64, 0.92, 6),
    ...flatOf([-1, 1], (side) => [
      zb(0.115 * side, 0.61, -0.43, 0.105, 0.034, 0.045, 1, 1),
      zs([0.17 * side, 0.41, -0.38], [0.2 * side, 0.54, -0.47], 0.056),
      zp([[0.51 * side, 0.36, 0.06, 0.2, 0.16], [0.72 * side, 0.22, -0.04, 0.18, 0.17],
        [0.78 * side, 0.06, -0.25, 0.17, 0.17]], 0.51, 0.85, 8),
      zp([[0.49 * side, 0.47, 0.015, 0.1, 0.12], [0.71 * side, 0.44, -0.02, 0.19, 0.14],
        [0.83 * side, 0.28, -0.06, 0.14, 0.09]], 0.75, 0.92, 6),
      zp([[0.79 * side, 0.05, -0.15, 0.16, 0.17], [0.81 * side, 0.02, -0.32, 0.205, 0.19],
        [0.85 * side, 0.01, -0.65, 0.18, 0.165], [0.87 * side, 0.01, -0.72, 0.197, 0.177],
        [0.87 * side, 0.01, -0.77, 0.113, 0.105]], 0.96, 1, 10),
      zb(0.83 * side, 0.199, -0.48, 0.18, 0.055, 0.32, 0.83, 0.94),
      zp([[0.27 * side, -0.4, 0.06, 0.19, 0.2], [0.36 * side, -0.68, 0.02, 0.15, 0.15],
        [0.37 * side, -0.82, -0.12, 0.18, 0.17]], 0.48, 0.83, 8),
      zp([[0.22 * side, 0.24, -0.31, 0.04, 0.04], [0.38 * side, -0.02, -0.4, 0.04, 0.04],
        [0.62 * side, -0.13, -0.37, 0.035, 0.035], [0.75 * side, 0.04, -0.23, 0.031, 0.031]], 0.8, 0.9, 6),
    ]),
  ], camSway(0.19, -0.18, 2.95, 0), doomTurn);

  const ICON_OF_SIN = zkit([
    // A suspended goat skull with an illuminated opening between the brow ridges.
    zp([[0, -0.85, -0.05, 0.16, 0.15], [0, -0.69, -0.1, 0.27, 0.24],
      [0, -0.48, -0.07, 0.37, 0.27], [0, -0.19, 0.0, 0.43, 0.34],
      [0, 0.1, 0.04, 0.56, 0.36], [0, 0.37, 0.04, 0.56, 0.32],
      [0, 0.58, 0.08, 0.38, 0.26]], 0.56, 0.79, 12),
    zp([[0, -0.16, -0.24, 0.12, 0.14], [0, -0.38, -0.4, 0.13, 0.095],
      [0, -0.53, -0.44, 0.24, 0.09]], 0.72, 0.87, 7),
    zp([[0, -0.56, -0.38, 0.21, 0.048], [0, -0.711, -0.36, 0.17, 0.072],
      [0, -0.79, -0.27, 0.109, 0.047]], 0.76, 0.93, 7),
    zp([[0, 0.48, -0.225, 0.21, 0.21], [0, 0.48, -0.28, 0.18, 0.18],
      [0, 0.48, -0.30, 0.108, 0.108]], 0.73, 0.9, 9),
    zfly(zp([[0, 0.48, -0.23, 0.04, 0.04], [0, 0.48, -0.34, 0.09, 0.09],
      [0, 0.48, -0.42, 0.015, 0.015]], 1, 1, 8), (t, level) => [0, 0, -0.14 * level]),
    ...flatOf([-1, 1], (side) => [
      zp([[0.39 * side, 0.37, 0.03, 0.16, 0.16], [0.65 * side, 0.52, 0.07, 0.148, 0.13],
        [0.84 * side, 0.75, 0.055, 0.119, 0.1], [0.89 * side, 1.0, 0.02, 0.075, 0.07],
        [0.76 * side, 1.18, -0.09, 0.005, 0.005]], 0.93, 1, 9),
      zp([[0.09 * side, 0.05, -0.31, 0.045, 0.068], [0.29 * side, 0.19, -0.34, 0.095, 0.07],
        [0.46 * side, 0.25, -0.26, 0.044, 0.04]], 0.94, 1, 7),
      zp([[0.48 * side, 0.035, -0.24, 0.061, 0.062], [0.37 * side, -0.175, -0.37, 0.059, 0.049],
        [0.22 * side, -0.32, -0.441, 0.037, 0.028]], 0.83, 0.94, 6),
      zs([0.32 * side, 0.52, -0.216], [0.44 * side, 0.76, -0.144], 0.067, 0.79, 0.94),
      zs([0.32 * side, -0.28, -0.32], [0.22 * side, -0.6, -0.48], 0.082, 0.9, 1),
      zs([0.43 * side, 0.01, -0.23], [0.58 * side, -0.42, -0.13], 0.076, 0.79, 0.9),
      ...zrow(3, (i) => zs([(0.065 + i * 0.05) * side, -0.49, -0.49],
        [(0.07 + i * 0.05) * side, -0.61 + i * 0.015, -0.47], 0.023)),
    ]),
  ], camSway(0.23, -0.08, 3, 0), (t, level) => ({ a: 0.13 * Math.sin(t * 0.57), dy: 0.065 * level }));

  // Mario: the end of a level (2026-11-12; StormAmp's own model, after its Flow drawing, not the game's art): the ground;
  // a brick keep with battlements and a door, a tower on it with battlements, two windows and a pennant; the flagpole
  // (its block, the pole, the ball on top) and its flag, sliding slowly down the pole (11 s), resting at the bottom
  // (2 s), going back up (3 s); a cloud drifting to and fro over it
  const FLAG_CASTLE = (() => {
    const down = (t) => { const c = t % 16, k = c < 11 ? c / 11 : c < 13 ? 1 : 1 - (c - 13) / 3; return k * k * (3 - 2 * k); };
    const merl = (x0, x1, y, z, n, q, f) => zrow(n, (i, k) => zb(x0 + (x1 - x0) * k, y, z, 0.09, 0.09, 0.09, q, f));
    return zkit([
      zb(0, -0.98, 0, 2.7, 0.1, 0.8, 0.1, 0.7),                                                // the ground
      zb(0.5, -0.65, 0, 0.9, 0.56, 0.6, 0.12, 0.6),                                           // the keep
      ...flatOf([-1, 1], (sd) => merl(0.1, 0.9, -0.32, 0.25 * sd, 5, 0.3, 0.8)),              // its battlements, front and back
      zb(0.5, -0.8, -0.305, 0.18, 0.26, 0.02, 0.9, 1),                                        // its door
      zb(0.5, -0.12, 0, 0.44, 0.5, 0.4, 0.12, 0.6),                                           // the tower
      ...flatOf([-1, 1], (sd) => merl(0.32, 0.68, 0.18, 0.16 * sd, 3, 0.3, 0.8)),             // its battlements
      ...[0.4, 0.6].map((x) => zb(x, -0.05, -0.205, 0.08, 0.13, 0.02, 1, 1)),                 // its windows
      zup(0.5, 0.22, 0.42, 0, 0.015, 0.015, 0.5, 0.9),                                        // its pennant's pole
      zp([[0.5, 0.39, 0, 0.008, 0.035], [0.6, 0.38, 0, 0.008, 0.003]], 0.9, 1),              // its pennant
      zb(-0.9, -0.86, 0, 0.16, 0.14, 0.16, 0.2, 0.8),                                         // the flagpole's block
      zup(-0.9, -0.79, 0.76, 0, 0.03, 0.03, 0.4, 0.9),                                        // the pole
      zp([[-0.9, 0.76, 0, 0.003, 0.003], [-0.9, 0.79, 0, 0.045, 0.045], [-0.9, 0.83, 0, 0.06, 0.06], [-0.9, 0.87, 0, 0.045, 0.045], [-0.9, 0.9, 0, 0.003, 0.003]], 0.6, 1, 8),   // the ball
      zfly(zp([[-0.91, 0.62, 0, 0.012, 0.11], [-1.06, 0.6, 0, 0.012, 0.065], [-1.22, 0.58, 0, 0.012, 0.004]], 0.95, 1),   // the flag, sliding down
        (t, l) => [0, -down(t) * 1.25, 0.02 * Math.sin(t * 4) * (1 + l)]),
      zfly(zp([[-0.32, 0.86, 0, 0.02, 0.02], [-0.2, 0.9, 0, 0.09, 0.08], [-0.05, 0.93, 0, 0.12, 0.11], [0.1, 0.91, 0, 0.1, 0.09], [0.22, 0.87, 0, 0.02, 0.02]], 0.7, 0.9, 8),   // the cloud
        (t) => [0.35 * Math.sin(t * 0.05), 0, 0]),
    ], camSway(0.45, -0.1, 3.2, 0), zSway);
  })();
  // Closed swept shells with rounded sections. Each station gives a centre, half-width
  // and half-height. Rings share vertices with the longitudinal seams and end caps.
  function rangerSolid(sculpt, yaw) {
    const vertices = [], normals = [], ink = [], edges = [];
    const cross = (a,b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
    const unit = v => { const length = Math.hypot(...v) || 1; return v.map(n => n/length); };
    function shell(stations, light=0.7, sides=10, round=0.76) {
      const first = vertices.length;
      const span = [0,1,2].map(j => Math.max(...stations.map(p=>p[j]))-Math.min(...stations.map(p=>p[j])));
      // A lateral reference keeps curved tails, knees and tusks from twisting.
      const ref = span[2] > Math.max(span[0],span[1]) ? [1,0,0] : [0,0,1];
      stations.forEach((p,i) => {
        const prev = stations[Math.max(0,i-1)], next = stations[Math.min(i+1,stations.length-1)];
        const t = unit(next.slice(0,3).map((v,j)=>v-prev[j]));
        const v = unit(cross(ref,t)), u = cross(t,v);
        for (let k=0;k<sides;k++) {
          const angle=TAU*k/sides, c=Math.cos(angle), s=Math.sin(angle);
          const rounded = n => Math.sign(n)*Math.pow(Math.abs(n),round);
          const n=vertices.length;
          vertices.push(t.map((_,j)=>p[j]+p[3]*rounded(c)*u[j]+p[4]*rounded(s)*v[j]));
          normals.push(unit(t.map((_,j)=>c*u[j]+s*v[j])));
          ink.push(light);
          edges.push(n,first+i*sides+(k+1)%sides);
          if (i && k%2===0) edges.push(n-sides,n);
        }
      });
      for (const i of [0,stations.length-1]) {
        const p=stations[i], other=stations[i ? i-1 : 1], center=vertices.length;
        vertices.push(p.slice(0,3)); normals.push(unit(p.slice(0,3).map((v,j)=>v-other[j]))); ink.push(light);
        for(let k=0;k<sides;k+=3) edges.push(center,first+i*sides+k);
      }
    }
    sculpt(shell);
    if(vertices.length>COLS*ROWS) throw new Error("Zord exceeds Waves vertex budget");
    const bounds=[0,1,2].map(j=>[Math.min(...vertices.map(p=>p[j])),Math.max(...vertices.map(p=>p[j]))]);
    const scale=2.45/Math.max(...bounds.map(([a,b])=>b-a));
    const model=built(set=>vertices.forEach((p,i)=>set(Math.floor(i/COLS),i%COLS,
      p.map((v,j)=>(v-(bounds[j][0]+bounds[j][1])/2)*scale),ink[i],0.96,normals[i])),
      t=>({yaw:yaw+t*0.24,pitch:-0.13-0.07*Math.sin(t*0.27),roll:0,dist:3.05,tx:0,ty:0,tz:0}),zordTurn);
    model.rigid=true;
    model.lineBuffer=make("Buffer");
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,model.lineBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(edges),gl.STATIC_DRAW);
    model.lineCount=edges.length; model.lineIdx=edges;
    return model;
  }
  // Stations in the sagittal plane, with paired left/right castings at different depths.
  const stations = (z, profile) => profile.map(([x,y,w,h=w])=>[x,y,z,w,h]);
  function catZord(shell, white) {
    const cast=(z,p,light,sides)=>shell(stations(z,p),light,sides);
    cast(0,[[-.86,.18,.23,.21],[-.65,.22,.37,.32],[-.28,.24,.33,.27],[.22,.26,.31,.26],[.56,.29,.39,.34],[.73,.3,.28,.23]]);
    cast(0,[[.5,.35,.19,.17],[.73,.49,.29,.25],[.91,.5,.28,.21],[1.14,.41,.19,.13],[1.23,.38,.15,.08]],.88);
    cast(0,[[.72,.26,.18,.07],[.95,.2,.17,.07],[1.16,.23,.12,.05]],.57);
    cast(0,[[-.8,.25,.105],[-1.02,.29,.084],[-1.26,.34,.071],[-1.52,white?.47:.35,.055],[-1.69,white?.64:.37,.014]],.72);
    for(const s of [-1,1]){
      cast(s*.21,[[.74,.63,.08],[.69,.8,.018]],.87,7);
      cast(s*.235,[[.88,.56,.034],[1.06,.49,.022]],1,6);
      cast(s*.13,[[1.12,.36,.048],[1.14,.21,.036],[1.09,white?.14:-.06,.004]],1,8);
      for(const x of [-.59,.48]){
        const knee=x+(x<0?-.21:.065);
        cast(s*.31,[[x,.32,.16,.22],[x,.16,.19,.22],[knee,-.08,.11,.13],[knee,-.16,.09,.1]],.58);
        cast(s*.32,[[knee,-.12,.095],[knee+.06,-.29,.1],[x+.035,-.51,.075]],.84);
        cast(s*.32,[[x-.06,-.53,.08,.08],[x+.08,-.54,.14,.095],[x+.23,-.57,.12,.056]],.79);
      }
      for(const x of [-.48,-.16,.17])
        shell([[x,.48,.17*s,.035,.03],[x+.07,.42,.32*s,.04,.025],[x+.005,.23,.35*s,.012,.012]],.99,6);
      if(white) cast(s*.33,[[.32,.34,.11,.15],[.36,.55,.13,.15],[.27,.78,.1,.12],[.24,.85,.08,.085]],.9);
    }
  }
  function uprightZord(shell,dragon) {
    const cast=(z,p,l,n)=>shell(stations(z,p),l,n);
    cast(0,[[-.16,-.19,.32,.29],[-.09,.09,.35,.29],[.015,.36,.39,.32],[.07,.57,.3,.24],[.11,.69,.18,.16]]);
    cast(0,[[.06,.62,.16],[.09,.85,.17],[.17,.98,.19,.15],[.36,.97,.18,.14],[dragon?.51:.73,.91,.13,.08]],.86);
    cast(0,[[.19,.84,.13,.07],[.39,.77,.14,.055],[dragon?.49:.64,.77,.095,.04]],.8);
    cast(0,[[-.22,-.1,.23],[-.43,-.29,.22],[-.64,-.49,.18],[-.94,-.65,.14],[-1.18,-.66,.1],[-1.38,-.53,.065],[-1.49,-.37,.028]],.66);
    for(const s of [-1,1]){
      cast(.27*s,[[-.10,-.13,.19,.23],[.03,-.32,.2,.23],[.19,-.49,.15,.16],[.12,-.67,.13],[.04,-.84,.13]],.66);
      cast(.27*s,[[-.05,-.86,.12,.1],[.13,-.89,.17,.12],[.4,-.91,.16,.075]],.84);
      for(const dz of [-.085,.085])cast(.27*s+dz,[[.32,-.9,.045],[.5,-.94,.012]],1,6);
      cast(.33*s,[[.02,.48,.14,.16],[.1,.33,.12],[.24,.22,.085],[.37,.32,.09]],.65);
      cast(.15*s,[[.21,1.01,.035],[.35,.99,.028]],1,6);
      for(const x of [.33,.43,.53])cast(.10*s,[[x,.86,.022],[x+.01,.79,.004]],1,5);
      if(dragon)cast(.39*s,[[-.16,.34,.12,.15],[-.11,.52,.16,.24],[-.14,.67,.12,.2],[-.21,.86,.012,.025]],.94);
    }
    if(dragon){
      cast(0,[[.19,.29,.24,.24],[.27,.29,.24,.24],[.33,.29,.18,.18],[.36,.29,.075,.075]],.98,16);
      cast(0,[[-1.36,-.52,.13],[-1.42,-.41,.105],[-1.47,-.32,.083],[-1.52,-.21,.052],[-1.56,-.10,.004]],.98,12);
      cast(0,[[.14,1.04,.075],[-.01,1.16,.06],[-.15,1.23,.008]],.97);
    }else for(const y of [.01,.24,.48])cast(0,[[-.29,y,.055],[-.39,y+.1,.008]],.86,6);
  }
  const rangerModels=[
    rangerSolid(shell=>uprightZord(shell,false),-.65),
    rangerSolid(shell=>{
      const cast=(z,p,l,n)=>shell(stations(z,p),l,n);
      cast(0,[[-1,.15,.31,.29],[-.84,.21,.46,.38],[-.31,.24,.48,.41],[.29,.24,.45,.38],[.49,.2,.35,.29]]);
      cast(0,[[.33,.29,.3,.34],[.56,.36,.37,.38],[.76,.28,.31,.29],[.87,.12,.18,.17]],.85);
      cast(0,[[.77,.17,.14],[.85,-.02,.13],[.88,-.23,.11],[.97,-.37,.10],[1.15,-.42,.085],[1.32,-.36,.075]],.82);
      for(const s of [-1,1]){
        cast(.26*s,[[.76,.02,.065],[.93,-.16,.065],[1.12,-.18,.052],[1.24,-.05,.044],[1.29,.13,.024],[1.26,.28,.006]],1,10);
        cast(.36*s,[[.3,.39,.078,.23],[.46,.33,.105,.3],[.64,.25,.076,.27]],.9);
        for(const x of [-.7,.18]){
          cast(.28*s,[[x,.01,.18,.18],[x,-.26,.15,.15],[x+.03,-.47,.13,.14]],.6);
          cast(.28*s,[[x-.14,-.49,.11,.085],[x+.02,-.51,.18,.12],[x+.22,-.52,.15,.08]],.85);
        }
        cast(.46*s,[[-.84,.24,.028,.2],[-.58,.27,.04,.23],[-.04,.26,.04,.22],[.18,.22,.025,.15]],.91);
      }
    },-.55),
    rangerSolid(shell=>{
      const cast=(z,p,l,n)=>shell(stations(z,p),l,n);
      cast(0,[[-.84,.04,.31,.19],[-.6,.11,.53,.27],[-.1,.16,.58,.29],[.36,.15,.50,.28],[.59,.08,.4,.21]]);
      cast(0,[[.46,.19,.32,.21],[.58,.17,.5,.42],[.68,.12,.45,.37],[.85,.04,.34,.25],[1.10,-.06,.19,.16],[1.24,-.17,.065,.08]],.85);
      cast(0,[[1.03,.04,.071],[1.17,.22,.012]],.98);
      cast(0,[[-.73,.08,.17,.11],[-1.01,.12,.09],[-1.3,.18,.064],[-1.51,.22,.08]],.69);
      for(const s of [-1,1]){
        cast(.27*s,[[.74,.2,.082],[.98,.3,.067],[1.19,.34,.048],[1.42,.31,.009]],1);
        for(const x of [-.49,.18]){
          cast(.47*s,[[x-.25,-.2,.078,.10],[x-.16,-.21,.13,.16],[x+.16,-.21,.13,.16],[x+.24,-.2,.08,.095]],.65);
          for(const offset of [-.125,.1])shell([[x+offset,-.22,.59*s,.08,.08],[x+offset,-.22,.62*s,.08,.08]],.9,10);
        }
      }
    },-.6),
    rangerSolid(shell=>catZord(shell,false),-.52),
    rangerSolid(shell=>{
      const cast=(z,p,l,n)=>shell(stations(z,p),l,n);
      cast(0,[[-.56,0,.075,.08],[-.27,.05,.26,.15],[.08,.06,.35,.16],[.39,.1,.23,.14],[.51,.19,.14,.12]],.8);
      cast(0,[[.32,.14,.12,.12],[.49,.26,.15,.13],[.72,.21,.12,.09],[1.16,.07,.01,.015]],.95);
      cast(0,[[.51,.31,.075,.07],[.24,.48,.06,.07],[.04,.59,.007,.01]],.88);
      for(const s of [-1,1]){
        shell([[.11,.12,.17*s,.23,.078],[.18,.19,.49*s,.34,.065],[.24,.27,.72*s,.32,.055],[-.04,.20,1.04*s,.26,.045],[-.41,.01,1.48*s,.13,.033],[-.68,-.14,1.73*s,.012,.009]],.88,10);
        shell([[.52,.24,.69*s,.045,.045],[.36,.24,.93*s,.029,.029],[-.12,.08,1.39*s,.012,.012]],1,6);
        cast(.16*s,[[-.14,-.06,.062],[-.32,-.18,.055],[-.5,-.14,.02]],.75);
      }
    },-1.06),
    rangerSolid(shell=>uprightZord(shell,true),-.70),
    rangerSolid(shell=>{
      const cast=(z,p,l,n)=>shell(stations(z,p),l,n);
      cast(0,[[0,-.21,.23,.19],[0,.04,.26,.22],[0,.27,.36,.26],[0,.49,.43,.28],[0,.61,.34,.24]],.73);
      cast(0,[[0,.61,.14],[0,.76,.21,.18],[0,.91,.18,.16],[0,.99,.11,.105]],.9);
      for(const s of [-1,1]){
        cast(.25*s,[[0,-.18,.14],[.02,-.4,.16],[.05,-.6,.19,.2],[.03,-.85,.19,.21]],.67);
        cast(.25*s,[[-.13,-.89,.15,.095],[.08,-.89,.22,.13],[.36,-.91,.18,.09]],.84);
        cast(.48*s,[[0,.55,.16,.18],[.02,.43,.20,.19],[.07,.26,.115],[.1,.12,.15],[.15,-.06,.13]],.82);
        shell([[.02,.86,.13*s,.052,.05],[.02,.98,.27*s,.041,.04],[.01,1.13,.24*s,.006,.008]],.98,8);
        shell([[.26,.50,.33*s,.046,.04],[.30,.39,.19*s,.032,.03],[.31,.30,0,.018,.02]],.97,7);
      }
      cast(.5,[[.16,-.13,.035],[.2,.05,.04],[.24,.17,.075,.04],[.40,.62,.062,.027],[.55,1.09,.004,.005]],.98);
      shell([[.22,.12,.34,.055,.04],[.22,.12,.67,.05,.035]],.9);
      cast(0,[[-.23,.3,.21,.18],[-.37,.34,.19,.17]],.63);
    },-1.3),
    rangerSolid(shell=>catZord(shell,true),-.6),
  ];
  const ZORDS = rangerModels.slice(0,7);
  // The Colour and the Shape's molecule (2026-11-11, the user's picture of the Foo Fighters' album cover; vizshapes.js):
  // its seven balls, solid, round, and the thin rods between them, from one ball's surface to the other's; turning
  // slowly round and round, lifting with the music
  const FF_MOLECULE_3D = (() => {
    const { balls, rods } = FF_MOLECULE;
    const ball = ([x, y, z, r]) => zp(Array.from({ length: 9 }, (_, i) => { const a = (i / 8) * Math.PI, w = r * Math.sin(a) + 0.003; return [x, y + r * Math.cos(a), z, w, w]; }), 0.3, 0.9, 12);
    const rod = ([i, j]) => {
      const A = balls[i], B = balls[j], d = [0, 1, 2].map((k) => B[k] - A[k]), l = Math.hypot(...d), u = d.map((x) => x / l);
      return zp([[0, 1, 2].map((k) => A[k] + u[k] * A[3] * 0.92).concat([0.014, 0.014]), [0, 1, 2].map((k) => B[k] - u[k] * B[3] * 0.92).concat([0.014, 0.014])], 0.6, 0.75, 4);
    };
    return zkit([...balls.map(ball), ...rods.map(rod)], camSway(0.35, -0.06, 3.2, 0), (t, l) => ({ a: 0.3 * t, dy: 0.05 * l * l }), 2.1);
  })();
  // Shooting Stars (2026-11-11, the user's ask: Bag Raiders' Shooting Stars; StormAmp's own): a star, solid and cut,
  // each point a ridge up to a peak in its middle, front and back (rows 0-17 its back from its middle out, 18-35
  // its front from its edge in), swaying round, swelling with the music
  const SS_STAR = (() => {
    const E = around(STAR5(0.92, 0.4).map(([x, y]) => [x, y + 0.06]));
    return shell((r, c) => {
      const back = r < 18, s = back ? r / 17 : (35 - r) / 17, e = E[c], ridge = E.corners.includes(c) && c % 2 === 0;
      const z = (0.035 + 0.3 * (1 - s)) * (back ? 1 : -1);
      return [[e[0] * s, e[1] * s, z], ridge ? 1 : back ? 0.3 : 0.55, 1, 0];
    }, camSway(0.3, -0.06, 2.7, 0), (t, l) => ({ a: 0.45 * Math.sin(t * 0.35), dy: 0.05 * l * l }), (t, l) => 1 + 0.1 * l);
  })();
  // a shooting star: a smaller cut star up at the right (rows 0-19: its back, its front), and its trail behind it,
  // down to the left, a long tube narrowing to nothing, bright at the star and fading (rows 22-35, along it); the
  // two rows between hidden. Lifting with the music
  const SS_SHOOTING = (() => {
    const E = around(STAR5(0.4, 0.17).map(([x, y]) => [x, y + 0.03])), H = [0.42, 0.36], tilt = -0.25;
    const rot = ([x, y]) => [x * Math.cos(tilt) - y * Math.sin(tilt) + H[0], x * Math.sin(tilt) + y * Math.cos(tilt) + H[1]];
    const P = (k) => [H[0] - 1.45 * k, H[1] - 0.95 * k + 0.22 * Math.sin(Math.PI * k)];   // (its path back from the star, a gentle curve)
    return shell((r, c) => {
      if (r === 20 || r === 21) return null;
      if (r < 20) {
        const back = r < 10, s = back ? r / 9 : (19 - r) / 9, [x, y] = rot([E[c][0] * s, E[c][1] * s]), ridge = E.corners.includes(c) && c % 2 === 0;
        return [[x, y, (0.03 + 0.15 * (1 - s)) * (back ? 1 : -1)], ridge ? 1 : 0.6, 1, 0];
      }
      const k = (r - 22) / 13, p = P(k * 0.98 + 0.02), p2 = P(Math.min(1, k * 0.98 + 0.05)), dx = p2[0] - p[0], dy = p2[1] - p[1], l = Math.hypot(dx, dy) || 1;
      const nx = -dy / l, ny = dx / l, a = (c / 48) * TAU, rad = 0.17 * (1 - k) ** 1.3 + (k < 1 ? 0.004 : 0);
      return [[p[0] + rad * Math.cos(a) * nx, p[1] + rad * Math.cos(a) * ny, rad * Math.sin(a)], 0.25 + 0.7 * (1 - k) ** 1.5, 1 - 0.6 * k, 1];
    }, camSway(0.35, -0.05, 2.7, 0), (t, l) => ({ a: 0.25 * Math.sin(t * 0.3), dy: 0.04 * Math.sin(t * 0.9) + 0.05 * l * l }));
  })();
  // Command & Conquer (2026-11-11, the user's ask and pictures; vizshapes.js): the wordmark, Nod's scorpion in its frame,
  // GDI's eagle in its ring, the Soviets' hammer and sickle (Red Alert): solid, as the band logos are
  const cncRing = (R) => Array.from({ length: 48 }, (_, i) => [R * Math.cos((i / 48) * TAU), R * Math.sin((i / 48) * TAU)]);
  const CNC_LOGO_3D = logoSolid(CNC_LOGO.map((P) => P.map(([x, y]) => [x * 1.05, y * 1.05])), 0, [0.02, -0.03, 0.16]);
  const NOD_3D = logoSolid([NOD_LOGO.frame, NOD_LOGO.frame.map(([x, y]) => [x * 0.88, y * 0.88 - 0.01]), ...NOD_LOGO.segs], 0.02, [0, 0, 0.12]);
  const GDI_3D = logoSolid([cncRing(GDI_LOGO.ring[0]), cncRing(GDI_LOGO.ring[1]), GDI_LOGO.eagle], 0, [0, 0, 0.12]);
  const SOV_3D = logoSolid([SOV_LOGO], 0, [0, 0, 0.14]);
  const ALLIES_3D = logoSolid(RA2_ALLIES, 0, [0, 0, 0.12]), SOVIET2_3D = logoSolid(RA2_SOVIET, 0, [0, 0, 0.12]);   // (RA2's sides)
  // Nod's Obelisk of Light (2026-11-11, the user's model: "Nod Obelisk Of Light (I)" by StooPidIcus on Thingiverse,
  // thing 3781636, CC BY-NC; cut into rings by StormAmp: vizshapes.js OBELISK_RINGS): each ring [its height, its middle x, z, then
  // how far out its surface is at 48 angles round], in tenths of a millimetre, top to bottom. Built as a shell: its tip
  // (row 0), the rings (1-33), its base (34, 35); seen side on, so its curve (forward, back, forward again to the tip)
  // shows; the tip, the light, bright; the faces' corners (where a ring's furthest out) brighter; turning slowly
  const OBELISK = (() => {
    const s = 1.85 / 434, R = OBELISK_RINGS, last = R[R.length - 1];
    return shell((r, c) => {
      const j = c % 48, th = (j / 48) * TAU;
      let ring, k = 1, y;
      if (r === 0) { ring = R[0]; k = 0; y = 438; }
      else if (r <= 33) { ring = R[r - 1]; y = ring[0]; }
      else { ring = last; k = r === 34 ? 0.5 : 0; y = 0; }
      const rad = ring[3 + j] * k, x = ring[1] + rad * Math.cos(th), z = ring[2] + rad * Math.sin(th);
      const corner = r >= 1 && r <= 33 && ring[3 + j] >= ring[3 + ((j + 47) % 48)] && ring[3 + j] >= ring[3 + ((j + 1) % 48)];
      const q = y > 380 ? 1 : r >= 34 ? 0.3 : corner ? 0.75 : 0.4;
      return [[(z - 95) * s, (y - 217) * s, (x - 90) * s], q, y > 380 ? 1 : 0.8, 0];
    }, camSway(0.3, -0.08, 2.9, 0), (t, l) => ({ a: 0.6 * Math.sin(t * 0.22), dy: 0.04 * l * l }));
  })();
  // Red Alert 2 from the user's Sketchfab downloads (2026-11-11; credits in vizshapes.js, RA2_KITS): the Kirov airship,
  // the Apocalypse and Prism tanks, the Prism tower, the Tesla coil. raKit(): the stored tubes set in the grid where
  // they were placed (each ring's points round it, the rings down it; or turned, across), each point facing out from
  // its ring's middle; the whole 2.3 across like zkit's
  const raKit = (T, cam, move, size = 2.3) => built((set) => {
    for (const t of T) {
      const [r0, c0, tr, n, R, q, f] = t, k = size / 2 / 500, P = (j, i) => { const o = 7 + (j * n + (i % n)) * 3; return [t[o] * k, t[o + 1] * k, t[o + 2] * k]; };
      for (let j = 0; j < R; j++) {
        const m = [0, 1, 2].map((a) => { let s = 0; for (let i = 0; i < n; i++) s += P(j, i)[a]; return s / n; });
        for (let i = 0; i <= n; i++) { const p = P(j, i);
          set(tr ? r0 + i : r0 + j, tr ? c0 + j : c0 + i, p, q / 100, f / 100, [p[0] - m[0], p[1] - m[1], p[2] - m[2]]); }
      }
    }
  }, cam, move);
  const KIROV = raKit(RA2_KITS.kirov, camSway(0.35, -0.04, 3.0, 0), (t, l) => ({ a: 0.6 * Math.sin(t * 0.15) - 0.3, dy: 0.02 * Math.sin(t * 0.5) + 0.04 * l }));   // (floating)
  const APOCALYPSE = raKit(RA2_KITS.apocalypse, camSway(0.4, -0.14, 3.0, 0), zSway);
  const PRISM_TANK = raKit(RA2_KITS.prismtank, camSway(0.4, -0.14, 3.0, 0), zSway);
  const PRISM_TOWER = raKit(RA2_KITS.prismtower, camSway(0.3, -0.08, 2.9, 0), (t, l) => ({ a: 0.6 * Math.sin(t * 0.22), dy: 0.04 * l * l }));
  const TESLA = raKit(RA2_KITS.tesla, camSway(0.3, -0.08, 2.9, 0), (t, l) => ({ a: 0.6 * Math.sin(t * 0.22), dy: 0.04 * l * l }));
  // (the towers' tips: the cell of each one's highest point, for the theme's effects to fire from; gun in render())
  const kitTop = (T) => { let best = null;
    for (const t of T) { const [r0, c0, tr, n, R] = t; for (let j = 0; j < R; j++) for (let i = 0; i < n; i++) { const y = t[7 + (j * n + i) * 3 + 1];
      if (!best || y > best.y) best = { y, r: tr ? r0 + i : r0 + j, c: tr ? c0 + j : c0 + i }; } }
    return best; };
  PRISM_TOWER.gun = { ...kitTop(RA2_KITS.prismtower), kind: "prism" }; TESLA.gun = { ...kitTop(RA2_KITS.tesla), kind: "tesla" }; OBELISK.gun = { r: 0, c: 0, kind: "obelisk" };
  const MAMMOTH = raKit(RA2_KITS.mammoth, camSway(0.4, -0.14, 3.0, 0), zSway);   // (Red Alert 1's Mammoth, from the user's download; replacing StormAmp's own model)
  // Silversun Pickups' Carnavas tower (2026-11-10, the user's ask, after the album's cover; StormAmp's own model):
  // glassy tubes with round tops, standing in rings, each ring higher and narrower than the one under it, up to
  // one tall one at the top; turning slowly, lifting with the music. Each tube a patch of the grid: 7 columns round
  // it (the last on the first) and 5 rows up it (its foot, where its top starts to round, two rings round its
  // dome, its tip), two hidden between; five tubes a band of rows, five bands
  const CARNAVAS = (() => {
    const TIERS = [[9, 0.44, -1.02, -0.42, 0.115], [7, 0.33, -0.78, -0.06, 0.105], [5, 0.22, -0.48, 0.3, 0.095], [3, 0.11, -0.16, 0.62, 0.085], [1, 0, 0.12, 0.9, 0.08]];
    const tubes = [];
    let seed = 7; const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    TIERS.forEach(([n, R, y0, y1, rho], t) => {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + t * 0.45, top = y1 + (rand() - 0.5) * 0.14 - (n > 1 ? 0.06 * Math.abs(Math.cos(a)) : 0);
        tubes.push({ x: R * Math.cos(a), z: R * Math.sin(a), y0: y0 + (rand() - 0.5) * 0.06, y1: top, rho: rho * (0.9 + rand() * 0.2), t });
      }
    });
    return built((set) => {
      tubes.forEach((b, k) => {
        const r0 = Math.floor(k / 5) * 7, c0 = (k % 5) * 9;
        const prof = [[b.y0, 1], [b.y1, 1], [b.y1 + b.rho * 0.5, 0.87], [b.y1 + b.rho * 0.87, 0.5], [b.y1 + b.rho, 0]];   // (its top a dome)
        prof.forEach(([y, k2], r) => {
          for (let c = 0; c <= 6; c++) {
            const a = (c / 6) * TAU, ca = Math.cos(a), sa = Math.sin(a), rr = b.rho * k2;
            const glow = r >= 2 ? 1 : r === 1 ? 0.7 : 0.3;            // (brighter up to its round top)
            set(r0 + r, c0 + c, [b.x + rr * ca, y, b.z + rr * sa], 0.35 + 0.65 * glow * (b.t / 4 * 0.4 + 0.6), 0.35 + 0.65 * glow, r === 4 ? [0, 1, 0] : [ca, r === 2 ? 0.5 : r === 3 ? 0.87 : 0, sa]);
          }
        });
      });
    }, camSway(0.35, -0.12, 3.1, 0), (t, l) => ({ a: 0.12 * t, dy: 0.05 * l }));
  })();
  const PRISM = (() => {                          // the prism (rows 0-25) and the light (28-35): a beam of white into it, out the other
    const V = [[0, 0.667], [0.58, -0.333], [-0.58, -0.333]], S = slabRow(around(V), 26, 0.28, 0.06);   // side as a fan of colours
    const IN = [-0.319, 0.117], OUT = [0.348, 0.067], FROM = [-1.5, -0.25];
    return shell((r, c) => {
      if (r <= 25) return S(r, c);
      if (r < 28) return null;
      const k = r - 28, lerp = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], ex = [OUT[0], OUT[1] - 0.012 * k];
      if (c <= 15) { const p = lerp(FROM, IN, c / 15); return [[p[0], p[1], 0], 1, 1, 1, false]; }
      if (c <= 21) { const p = lerp(IN, ex, (c - 15) / 6); return [[p[0], p[1], 0], 0.5, 0.8, 1, false]; }
      const p = lerp(ex, [1.6, -0.05 - 0.09 * k], (c - 21) / 27);
      return [[p[0], p[1], 0], 1, 1, 1, false];
    }, camSway(0.35, -0.05, 3.4, 0), (t, l) => ({ a: 0.2 * Math.sin(t * 0.2), dy: 0.03 * l }));
  })();
  const HEART_E = Array.from({ length: 49 }, (_, i) => { const a = (i / 48) * TAU;
    return [(0.8 * 16 * Math.sin(a) ** 3) / 17, 0.8 * ((13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 17 + 0.3)]; });
  const HEART_3D = (() => { const P = puffRow(HEART_E, 36, 0.3);         // beating, more with the music
    return shell((r, c) => P(r, c), camSway(0.45, -0.08, 3.0, 0), (t, l) => ({ a: 0.5 * Math.sin(t * 0.4), dy: 0 }),
      (t, l) => 1 + 0.07 * l + 0.05 * Math.max(0, Math.sin(t * 6)) ** 12); })();
  // Bullet For My Valentine's heart (2026-11-26, the user: the old one "looks more like a peach"; it was the heart
  // curve wrapped round a ball, round-bottomed, with a little heart at its pole, swelling cell by cell): a drawn
  // heart, two round lobes meeting in a sharp dip at the top, straight sides down to a sharp point, puffed into a
  // pillow (thin at its edge, so the outline stays crisp), beating as a whole. Lobes of radius R, their middles D
  // either side and LY up; the point PY down. Corners on points: the dip column 0 (and 48), the point column 24.
  const BFMV_HEART = (() => {
    const R = 0.42, D = 0.34, LY = 0.24, PY = -0.86;
    const cy = LY + Math.sqrt(R * R - D * D);                       // (the dip, where the lobes meet)
    const P = [0, PY], dx = D - P[0], dy = LY - P[1], L = Math.hypot(dx, dy);
    const ta = Math.atan2(dy, dx) - Math.asin(R / L);               // (the side's line from the point, touching the lobe)
    const tl = Math.sqrt(L * L - R * R), T = [P[0] + tl * Math.cos(ta), P[1] + tl * Math.sin(ta)];
    const a0 = Math.atan2(cy - LY, -D), a1 = Math.atan2(T[1] - LY, T[0] - D);     // (round the lobe, clockwise, dip to side)
    const sweep = ((a0 - a1) % TAU + TAU) % TAU, arcLen = R * sweep;
    const right = [];                                                 // (the right half, dip to point: 25 points by length)
    for (let i = 0; i <= 24; i++) {
      const s = (i / 24) * (arcLen + tl);
      if (s <= arcLen) { const a = a0 - s / R; right.push([D + R * Math.cos(a), LY + R * Math.sin(a)]); }
      else { const f = (s - arcLen) / tl; right.push([T[0] + (P[0] - T[0]) * f, T[1] + (P[1] - T[1]) * f]); }
    }
    right[0] = [0, cy]; right[24] = [P[0], P[1]];
    const E = right.concat(right.slice(0, 24).reverse().map(([x, y]) => [-x, y]));   // (then up the left side, back to the dip)
    const my = E.slice(0, 48).reduce((m, p) => m + p[1] / 48, 0), S = 1.0;           // (its middle at [0, 0]: the rings go in to it)
    const Ec = E.map(([x, y]) => [x * S, (y - my) * S]), Pf = puffRow(Ec, 36, 0.3);
    return shell((r, c) => Pf(r, c), camSway(0.4, -0.06, 3.0, 0), (t, l) => ({ a: 0.35 * Math.sin(t * 0.4), dy: 0 }),
      (t, l) => 1 + 0.07 * l + 0.05 * Math.max(0, Math.sin(t * 6)) ** 12);
  })();
  const SHAMROCK = (() => {                       // three heart-shaped leaves (rows 0-29), its stem (32-35)
    const w = TAU / 3, E = Array.from({ length: 49 }, (_, i) => {
      const th = (i / 48) * TAU, m = ((((th - Math.PI / 2) % w) + w) % w), d = Math.min(m, w - m);
      const R = (0.2 + 0.72 * Math.cos(1.5 * d) ** 0.55) * (1 - 0.2 * Math.exp(-((d / 0.1) ** 2)));
      return [R * Math.cos(th), R * Math.sin(th) + 0.08];
    }), P = puffRow(E, 30, 0.16);
    return shell((r, c) => {
      if (r < 30) return P(r, c);
      if (r < 32) return null;
      const f = (r - 32) / 3, a = (c / 48) * TAU, cx = 0.02 + 0.22 * f * f, cy = -0.1 - 0.85 * f;
      return [[cx + 0.045 * Math.cos(a), cy, 0.045 * Math.sin(a)], 0.5, 0.9, 1, [Math.cos(a), 0, Math.sin(a)]];
    }, camSway(0.45, -0.08, 3.0, 0), (t, l) => ({ a: 0.5 * Math.sin(t * 0.35), dy: 0.04 * l }), (t, l) => 1 + 0.05 * l);
  })();
  const POPPY = (() => {                          // four round petals (one outline round them all), cupped toward you; its dark middle, raised,
    const R = (th) => { let m = 0; for (let k = 0; k < 4; k++) {               // the ring of its stamens round it
      const dl = th - (Math.PI / 4 + (k * Math.PI) / 2), d = 0.33, p = 0.47; m = Math.max(m, d * Math.cos(dl) + Math.sqrt(p * p - (d * Math.sin(dl)) ** 2)); }
      return m * (1 + 0.025 * Math.sin(th * 11)); };
    return shell((r, c) => {
      const th = (c / 48) * TAU, back = r < 18, j = back ? r : 35 - r, ph = (j / 17) * (Math.PI / 2), s = Math.sin(ph), e = R(th);
      let z = 0.07 * Math.sqrt(Math.cos(ph)), q = back ? 0.2 : 0.45 + 0.4 * s ** 6, f = 1;
      if (!back && s < 0.3) { z += 0.06 * (1 - s / 0.3); q = s > 0.24 ? 1 : 0.05; f = s > 0.24 ? 1 : 0.4; }
      return [[e * s * Math.cos(th), e * s * Math.sin(th), (back ? z : -z) - 0.22 * s * s], q, f, 0];
    }, camSway(0.4, -0.15, 3.0, 0), (t, l) => ({ a: 0.3 * Math.sin(t * 0.2), dy: 0.02 * Math.sin(t * 0.5) }));
  })();
  // </themes3>
  // the Master Sword (Zelda; StormAmp's own drawing after the user's picture, 2026-11-09), solid, point down: the long
  // blade (diamond across, its ridge bright, the golden triangles' mark below the guard), the crossguard's wings swept
  // down and out with the gem in the middle, the collar, the grip wrapped, the pommel to a point. Rows, tip to pommel:
  // the blade 0-17, the guard 18-22, the collar 23-24, the grip 25-32, the pommel 33-35; round in the columns
  const MASTER_SWORD = (u, v, h) => {
    const R = Math.round(v * (ROWS - 1)), a = u * TAU, ca = Math.cos(a), sa = Math.sin(a), n = Math.abs(ca) + Math.abs(sa), bob = 0.04 * Math.sin(T * 0.9);
    let x, y, z, q = 0.3;
    if (R <= 17) { const k = R / 17, w = 0.078 * Math.min(1, k / 0.1) * (1 + 0.06 * k ** 4) * (1 + 0.2 * h); y = -0.99 + k * 1.46; x = (w * ca) / n; z = (0.024 * sa) / n;
      if (Math.abs(ca) < 0.3) q = 0.8; if (R === 15 || R === 16) q = 1; }
    else if (R <= 22) { const w = [0.1, 0.19, 0.24, 0.2, 0.09][R - 18]; y = 0.47 + (R - 18) * 0.035; x = (w * ca) / n; z = (0.045 * sa) / n;
      y -= 0.14 * (Math.abs(x) / 0.24) ** 1.5; q = Math.abs(x) < 0.035 ? 1 : 0.65; }
    else if (R <= 24) { const r = 0.062; y = 0.63 + (R - 23) * 0.03; x = r * ca; z = r * sa; q = 0.8; }
    else if (R <= 32) { const r = 0.04 + (R % 2) * 0.008 * (0.5 + 0.5 * Math.cos(a * 2 + R)); y = 0.68 + (R - 25) * 0.035; x = r * ca; z = r * sa; q = R % 2 ? 0.55 : 0.25; }
    else { const r = [0.068, 0.045, 0][R - 33]; y = 0.97 + (R - 33) * 0.045; x = r * ca; z = r * sa; q = 0.8; }
    return [x * 1.15, (y + bob) * 0.98, z * 1.15, q];
  };
  // the Zelda logo's letters (traced from the user's picture 2026-11-09: its outline, and the holes in it; a point's
  // inside where it's inside an odd number of them)
  const Z_LOGO = [[[-0.331, 0.45], [-0.317, 0.45], [-0.317, 0.422], [-0.359, 0.359], [-0.352, 0.331], [-0.049, 0.331], [-0.042, 0.345], [-0.028, 0.331], [0.162, 0.331], [0.176, 0.345], [0.176, 0.324], [0.12, 0.267], [0.127, -0.211], [0.141, -0.225], [0.169, -0.218], [0.211, -0.049], [0.246, 0.0], [0.246, -0.239], [0.26, -0.232], [0.26, -0.246], [0.281, -0.246], [0.289, -0.225], [0.296, 0.26], [0.289, 0.281], [0.246, 0.303], [0.239, 0.331], [0.422, 0.331], [0.457, 0.31], [0.479, 0.317], [0.5, 0.281], [0.521, 0.281], [0.584, 0.155], [0.598, -0.007], [0.612, -0.021], [0.676, 0.246], [0.661, 0.296], [0.626, 0.331], [0.781, 0.338], [0.894, -0.218], [0.95, -0.289], [0.739, -0.296], [0.725, -0.274], [0.774, -0.239], [0.774, -0.19], [0.753, -0.091], [0.739, -0.106], [0.739, -0.084], [0.725, -0.084], [0.661, -0.106], [0.64, -0.239], [0.676, -0.289], [0.5, -0.296], [0.521, -0.253], [0.57, -0.218], [0.556, -0.169], [0.549, -0.204], [0.5, -0.253], [0.408, -0.289], [-0.317, -0.289], [-0.345, -0.317], [-0.359, -0.408], [-0.387, -0.45], [-0.929, -0.443], [-0.507, 0.352], [-0.521, 0.373], [-0.774, 0.373], [-0.908, 0.232], [-0.95, 0.211], [-0.88, 0.436]],
    [[-0.366, 0.324], [-0.739, -0.338], [-0.739, -0.359], [-0.725, -0.359], [-0.739, -0.373], [-0.45, -0.373], [-0.31, -0.232], [-0.31, 0.26]],
    [[-0.028, 0.303], [-0.042, 0.296], [-0.049, 0.091], [-0.07, 0.106], [-0.12, 0.267], [-0.134, 0.26], [-0.148, 0.281], [-0.204, 0.267], [-0.197, 0.063], [-0.155, 0.063], [-0.141, 0.099], [-0.113, 0.127], [-0.099, 0.12], [-0.106, -0.077], [-0.127, -0.07], [-0.162, -0.007], [-0.204, -0.014], [-0.211, -0.197], [-0.19, -0.225], [-0.12, -0.218], [-0.077, -0.049], [-0.049, 0.0], [-0.035, 0.0], [-0.049, -0.014], [-0.042, -0.239], [-0.007, -0.246], [0.007, -0.225], [0.007, 0.274], [-0.007, 0.267], [0.0, 0.289]],
    [[0.415, 0.267], [0.415, 0.253], [0.394, 0.26], [0.394, -0.197], [0.422, -0.211], [0.443, -0.197], [0.486, -0.099], [0.493, 0.056], [0.457, 0.225]],
    [[0.718, 0.07], [0.683, 0.007], [0.711, -0.014], [0.69, -0.021], [0.739, -0.021], [0.725, 0.056], [0.711, 0.042]]];
  const inZelda = (x, y) => Z_LOGO.reduce((n, p) => n + (inPoly(x, y, p) ? 1 : 0), 0) % 2 === 1;
  // a direction on the sphere (b down from the top, a round), and its x, y, z
  const dirOf = (a, b) => [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)];
  const TRIANGLES = [[0, 0.6, -0.31, 0.063, 0.31, 0.063], [-0.31, 0.063, -0.62, -0.474, 0, -0.474], [0.31, 0.063, 0, -0.474, 0.62, -0.474]].map((p) => {
    const cx = (p[0] + p[2] + p[4]) / 3, cy = (p[1] + p[3] + p[5]) / 3, s = 0.94;   // (a little apart)
    return [[p[0], p[1]], [p[2], p[3]], [p[4], p[5]]].map(([x, y]) => [cx + (x - cx) * s, cy + (y - cy) * s]);
  });
  const KITE = [[-0.5, 0.62], [-0.25, 0.68], [0, 0.7], [0.25, 0.68], [0.5, 0.62], [0.5, 0.2], [0.42, -0.15], [0.25, -0.45], [0, -0.72], [-0.25, -0.45], [-0.42, -0.15], [-0.5, 0.2]];
  const bent = (f, k) => (u, v, h) => { const p = f(u, v, h); p[2] -= k * p[0] * p[0]; return p; };   // (a solid curved back, as a shield)
  const PUMPKIN_FACE = [[[-0.36, 0.1], [-0.12, 0.1], [-0.24, 0.34]], [[0.36, 0.1], [0.12, 0.1], [0.24, 0.34]], [[-0.07, -0.03], [0.07, -0.03], [0, 0.09]],
    [[-0.46, -0.12], [-0.3, -0.21], [-0.2, -0.12], [-0.1, -0.21], [0, -0.12], [0.1, -0.21], [0.2, -0.12], [0.3, -0.21], [0.46, -0.12], [0.32, -0.42], [0, -0.5], [-0.32, -0.42]]];
  const inAny = (x, y, L) => L.some((p) => inPoly(x, y, p));
  const nearPath = (x, y, P, w) => { for (let i = 1; i < P.length; i++) if (nearSeg(x, y, P[i - 1][0], P[i - 1][1], P[i][0], P[i][1], w)) return true; return false; };
  // Moving pictures drawn as connected lines (BFMV's gun and hearts, Three Days Grace's album pictures). Every
  // line has a back copy rimDepth behind it, joined to the front every few points, so each one is a solid wall,
  // not a flat drawing (2026-11-25, the user: Waves shapes are solid 3D, never flat).
  // (size, dy: how big the drawing is put, and how far up; the gun and its smoke smaller, to fit)
  function contourMesh(drawPaths, rimDepth = 0.11, size = 1.9, dy = 0) {
    let paths = drawPaths(0, 0, 0);
    const pathOf = [], pointOf = [], depth = [], indices = [], front = [];
    function add(path, back) {
      const first = pathOf.length, n = paths[path].length;
      if (!back) front[path] = first;
      paths[path].forEach((_, i) => {
        pathOf.push(path); pointOf.push(i); depth.push(back ? rimDepth : 0);
        if (i) indices.push(first+i-1, first+i);
        if (back && (i%4 === 0 || i === n-1)) indices.push(front[path]+i, first+i);
      });
    }
    paths.forEach((_, i) => add(i, false));
    if (rimDepth) paths.forEach((_, i) => add(i, true));
    if (pathOf.length > COLS*ROWS) throw new Error("Contour mesh exceeds grid capacity");
    const buffer = make("Buffer");
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
    let at = -1, sum = 0, count = 0, level = 0;
    const model = (u, v, h) => {
      if (at !== T) {
        level += 0.35 * ((count ? sum/count : 0) - level);
        paths = drawPaths(T, level, level);
        at = T; sum = 0; count = 0;
      }
      sum += h; count++;
      const i = Math.round(v*(ROWS-1))*COLS + Math.round(u*(COLS-1));
      if (i >= pathOf.length) return [0, 0, 0, 0, 0];
      const P = paths[pathOf[i]], j = pointOf[i], [x,y,z = 0] = P[j];
      // (a point on top of both its neighbours: part of a stroke not drawn yet, all its points in one place, as BFMV's
      // smoke curls before they unfurl; dark, or its join to the back shows as a dot (2026-11-26, the user: "hide the
      // little points that it hits"))
      const same = (q) => !q || Math.abs(q[0] - x) + Math.abs(q[1] - y) < 1e-6, shown = same(P[j - 1]) && same(P[j + 1]) ? 0 : 1;
      return [x*size, y*size + dy, z + depth[i], depth[i] ? 0.36 : 0.9, shown];
    };
    model.cam = camSway(0.22, -0.04, 2.65, 0);
    model.rigid = true;
    model.lineBuffer = buffer;
    model.lineCount = indices.length; model.lineIdx = indices;
    return model;
  }
  // Bullet For My Valentine's hearts (the one in the sights, the one shot through), solid and rounded (2026-11-25, the
  // user: "make the hearts more solid and rounded 3d"): the heart's outline (drawPaths' first path) puffed into a pillow
  // as the Beating heart is (puffRow, shell: rows 0 to 23, its back and front), beating as the drawing does; the rest
  // of the drawing (the sight, the hole and cracks, the shine) on lines just in front of the pillow's front, following it
  // round, on the rows after.
  function heartSolid(drawPaths) {
    const SC = 1.9, N = 24, TH = 0.34, LIFT = 0.045;
    const rest = drawPaths(0, 0, 0), O = rest[0], outline = O.slice(0, -1).map(([x, y]) => [x * SC, y * SC]);
    const mid = outline.reduce((m, p) => [m[0] + p[0] / outline.length, m[1] + p[1] / outline.length], [0, 0]);
    // (the closed outline's points, any number, resampled to one a column, the last the first again: not around(),
    // which wants fewer corners than columns)
    const E = Array.from({ length: COLS }, (_, c) => {
      const q = (c / (COLS - 1)) * (O.length - 1), j = Math.min(O.length - 2, Math.floor(q)), f = q - j;
      return [(O[j][0] + (O[j + 1][0] - O[j][0]) * f) * SC - mid[0], (O[j][1] + (O[j + 1][1] - O[j][1]) * f) * SC - mid[1]];
    }), puff = puffRow(E, N, TH);
    // how far out from the middle a point is, as a share of the way to the edge along its ray (0 middle, 1 edge)
    function out(x, y) {
      const dx = x - mid[0], dy = y - mid[1], r = Math.hypot(dx, dy);
      if (r < 1e-9) return 0;
      let R = Infinity;
      for (let i = 0; i < E.length - 1; i++) {
        const [ax, ay] = E[i], [bx, by] = E[i + 1], ex = bx - ax, ey = by - ay, den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-12) continue;
        const k = (ax * ey - ay * ex) / den, w = (ax * dy - ay * dx) / den;
        if (k > 0 && w >= 0 && w <= 1) R = Math.min(R, k * r);
      }
      return Math.min(1, r / R);
    }
    let k = 1;
    const body = shell((r, c) => { if (r >= N) return null; const o = puff(r, c); o[0] = [o[0][0] + mid[0], o[0][1] + mid[1], o[0][2]]; return o; },
      camSway(0.3, -0.05, 2.65, 0), null, () => k);
    const pathOf = [], pointOf = [], indices = [];
    for (let r = 0; r < N; r++) for (let c = 0; c < COLS; c++) {
      const i = r * COLS + c;
      if (c < COLS - 1) indices.push(i, i + 1);                         // (its rings round; only every sixth line across,
      if (r < N - 1 && c % 6 === 0) indices.push(i, i + COLS);          // so they don't look like cracks, and the sight and cracks stand out)
    }
    for (let p = 1; p < rest.length; p++) rest[p].forEach((_, i) => {
      const cell = N * COLS + pathOf.length;
      if (i) indices.push(cell - 1, cell);
      pathOf.push(p); pointOf.push(i);
    });
    if (N * COLS + pathOf.length > COLS * ROWS) throw new Error("Heart drawing exceeds mesh capacity");
    const buffer = make("Buffer");
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
    const ref = rest[0].reduce((b, p, i) => (Math.abs(p[0]) > Math.abs(rest[0][b][0]) ? i : b), 0);   // (a point far out, to read the beat by)
    let at = -1, sum = 0, count = 0, level = 0, paths = rest;
    const model = (u, v, h) => {
      if (at !== T) {
        level += 0.35 * ((count ? sum / count : 0) - level);
        paths = drawPaths(T, level, level);
        k = paths[0][ref][0] / rest[0][ref][0];                  // (how big the drawing beats now: the pillow beats with it)
        at = T; sum = 0; count = 0;
      }
      sum += h; count++;
      const r = Math.round(v * (ROWS - 1)), c = Math.round(u * (COLS - 1));
      if (r < N) return body(u, v, h);
      const i = (r - N) * COLS + c;
      if (i >= pathOf.length) return [0, 0, 0, 0, 0];
      const [x, y] = paths[pathOf[i]][pointOf[i]], s = out(x * SC / k, y * SC / k);
      return [x * SC, y * SC, -k * (TH * (1 - s * s) ** 0.25 + LIFT), 1, 1];
    };
    model.cam = body.cam;
    model.rigid = true;
    model.lineBuffer = buffer;
    model.lineCount = indices.length; model.lineIdx = indices;
    return model;
  }
  // Reanimation's winged mech, with plated limbs and the diagonal standard in front.
  const REANIMATION_MECH = zkit([
    zp([[0, -0.19, 0.025, 0.23, 0.14], [0, 0.08, 0, 0.29, 0.17],
      [0, 0.29, 0, 0.354, 0.18], [0, 0.43, 0.04, 0.265, 0.13]], 0.55, 0.87),
    zp([[0, 0.15, -0.198, 0.117, 0.101], [0, 0.15, -0.24, 0.086, 0.08]], 0.89, 1, 8),
    zp([[0, 0.35, -0.03, 0.108, 0.109], [0, 0.48, -0.041, 0.129, 0.112],
      [0, 0.59, 0.025, 0.105, 0.086]], 0.72, 0.9, 6),
    zb(0, 0.48, -0.161, 0.15, 0.044, 0.04, 1, 1),
    ...flatOf([-1, 1], (side) => [
      zp([[0.017 * side, 0.53, -0.151, 0.022, 0.024], [0.126 * side, 0.571, -0.12, 0.021, 0.02],
        [0.184 * side, 0.697, -0.067, 0.007, 0.012]], 0.95, 0.98),
      zp([[0.25 * side, 0.31, 0.036, 0.13, 0.14], [0.42 * side, 0.42, 0.008, 0.175, 0.17],
        [0.51 * side, 0.36, 0.03, 0.15, 0.11]], 0.68, 0.9),
      zp([[0.4 * side, 0.29, 0.04, 0.095, 0.09], [0.5 * side, 0.06, -0.025, 0.084, 0.079],
        [0.49 * side, -0.1, -0.21, 0.103, 0.087]], 0.54, 0.9),
      zp([[0.13 * side, -0.17, 0.01, 0.11, 0.12], [0.21 * side, -0.44, -0.025, 0.14, 0.112],
        [0.24 * side, -0.58, 0.02, 0.105, 0.124]], 0.59, 0.89),
      zp([[0.225 * side, -0.55, 0.015, 0.145, 0.122], [0.27 * side, -0.79, 0.045, 0.182, 0.125],
        [0.31 * side, -1.03, 0.055, 0.211, 0.154]], 0.69, 0.94),
      zp([[0.31 * side, -1.02, 0.13, 0.173, 0.09], [0.32 * side, -1.055, -0.145, 0.204, 0.078],
        [0.32 * side, -1.085, -0.27, 0.166, 0.042]], 0.81, 0.93),
      zp([[0.23 * side, 0.28, 0.18, 0.065, 0.025], [0.46 * side, 0.61, 0.245, 0.091, 0.025],
        [0.69 * side, 1.03, 0.37, 0.053, 0.018], [0.74 * side, 1.14, 0.385, 0.003, 0.004]], 0.57, 0.75),
      zp([[0.29 * side, 0.2, 0.22, 0.049, 0.023], [0.58 * side, -0.04, 0.34, 0.096, 0.025],
        [0.85 * side, -0.34, 0.49, 0.06, 0.02], [0.98 * side, -0.44, 0.54, 0.003, 0.003]], 0.54, 0.75),
    ]),
    zp([[-0.48, 0.09, -0.073, 0.103, 0.112], [-0.55, -0.17, -0.11, 0.106, 0.1],
      [-0.59, -0.4, -0.17, 0.083, 0.091], [-0.59, -0.48, -0.195, 0.062, 0.06]], 0.87, 0.97, 8),
    zp([[0.5, 0.06, -0.25, 0.106, 0.101], [0.51, -0.075, -0.31, 0.086, 0.08]], 0.79, 0.94),
    zp([[-0.25, -1.1, -0.46, 0.015, 0.016], [0.49, -0.03, -0.39, 0.02, 0.02],
      [0.94, 0.89, -0.32, 0.017, 0.017]], 0.86, 0.97, 5),
    zp([[0.94, 0.78, -0.32, 0.025, 0.018], [1.05, 0.875, -0.29, 0.154, 0.022],
      [1.14, 0.83, -0.33, 0.136, 0.018], [1.19, 0.687, -0.4, 0.075, 0.014],
      [1.29, 0.63, -0.35, 0.004, 0.004]], 0.82, 0.89, 6),
  ], (t) => ({ ...camSway(0.26, -0.13, 3.12, 0)(t), yaw: 0.24 + 0.21 * Math.sin(t * 0.37) }),
  (t, level) => ({ a: 0.12 * Math.sin(t * 0.23), dy: 0.065 * level }));
  // spray paint: a can, and the Linkin Park stencil logo it's sprayed
  const SPRAY_CAN = [[-0.08, -0.22], [0.08, -0.22], [0.08, 0.18], [0.04, 0.235], [0.025, 0.235], [0.025, 0.29], [-0.025, 0.29], [-0.025, 0.235], [-0.04, 0.235], [-0.08, 0.18]]
    .map(([x, y]) => { const c = Math.cos(0.95), s = Math.sin(0.95); x *= 1.25; y = (y + 0.22) * 1.25; return [x * c - y * s + 0.8, x * s + y * c - 0.62]; });
  const SPRAY_LOGO = [[[-0.604, 0.348], [-0.359, 0.348], [-0.359, -0.34], [-0.604, -0.34]],
    [[-0.347, -0.202], [-0.092, -0.202], [-0.092, -0.34], [-0.347, -0.34]],
    [[-0.024, 0.348], [-0.155, 0.348], [-0.218, 0.338], [-0.257, 0.307], [-0.276, 0.261], [-0.28, 0.042], [-0.266, -0.015], [-0.228, -0.048], [-0.17, -0.065], [-0.024, -0.065], [-0.024, 0.073], [-0.057, 0.073], [-0.057, 0.223], [-0.024, 0.223]],
    [[-0.005, 0.348], [0.237, 0.348], [0.237, -0.34], [-0.005, -0.34]],
    [[-0.854, 0.543], [-0.66, 0.543], [-0.66, 0.48], [-0.785, 0.48], [-0.785, 0.052], [-0.854, 0.052]],
    [[-0.551, 0.543], [0.2, 0.543], [0.2, 0.48], [-0.551, 0.48]],
    [[0.304, 0.543], [0.496, 0.543], [0.496, 0.052], [0.429, 0.052], [0.429, 0.48], [0.304, 0.48]],
    [[0.429, -0.056], [0.496, -0.056], [0.496, -0.543], [0.304, -0.543], [0.304, -0.484], [0.429, -0.484]],
    [[-0.551, -0.484], [0.2, -0.484], [0.2, -0.543], [-0.551, -0.543]],
    [[-0.854, -0.056], [-0.785, -0.056], [-0.785, -0.484], [-0.66, -0.484], [-0.66, -0.543], [-0.854, -0.543]]];
  // Deftones: the pony; the snake (its body, its head)
  const PONY = [[-0.469, 0.701], [-0.430, 0.610], [-0.365, 0.560], [-0.315, 0.533], [-0.291, 0.531], [-0.320, 0.515], [-0.261, 0.486], [-0.262, 0.469], [-0.285, 0.467], [-0.301, 0.450], [-0.302, 0.418], [-0.261, 0.362], [-0.205, 0.310], [-0.138, 0.310], [-0.058, 0.371], [0.002, 0.398], [0.046, 0.411], [0.120, 0.411], [0.173, 0.395], [0.274, 0.331], [0.350, 0.246], [0.379, 0.202], [0.467, 0.133], [0.549, 0.125], [0.598, 0.133], [0.627, 0.158], [0.634, 0.154], [0.627, 0.130], [0.590, 0.102], [0.600, 0.091], [0.642, 0.090], [0.602, 0.050], [0.634, 0.022], [0.630, 0.016], [0.584, -0.011], [0.544, -0.021], [0.536, -0.034], [0.550, -0.046], [0.533, -0.059], [0.474, -0.078], [0.390, -0.078], [0.331, -0.051], [0.307, -0.021], [0.301, 0.062], [0.290, 0.069], [0.274, 0.059], [0.280, 0.010], [0.267, -0.011], [0.218, -0.045], [0.218, -0.178], [0.205, -0.200], [0.202, -0.285], [0.222, -0.354], [0.166, -0.429], [0.139, -0.496], [0.139, -0.602], [0.125, -0.618], [0.136, -0.662], [0.133, -0.693], [0.118, -0.714], [0.085, -0.726], [0.035, -0.715], [0.035, -0.698], [0.053, -0.686], [0.046, -0.659], [0.062, -0.627], [0.062, -0.606], [0.046, -0.594], [0.050, -0.544], [0.046, -0.307], [-0.098, -0.171], [-0.160, -0.160], [-0.170, -0.170], [-0.181, -0.187], [-0.198, -0.270], [-0.275, -0.402], [-0.264, -0.430], [-0.261, -0.486], [-0.230, -0.533], [-0.206, -0.533], [-0.166, -0.507], [-0.136, -0.507], [-0.107, -0.541], [-0.122, -0.571], [-0.147, -0.576], [-0.162, -0.566], [-0.182, -0.584], [-0.200, -0.584], [-0.210, -0.594], [-0.182, -0.600], [-0.173, -0.589], [-0.160, -0.600], [-0.149, -0.659], [-0.155, -0.702], [-0.176, -0.720], [-0.205, -0.715], [-0.221, -0.669], [-0.258, -0.618], [-0.251, -0.578], [-0.285, -0.562], [-0.315, -0.496], [-0.365, -0.445], [-0.378, -0.400], [-0.379, -0.309], [-0.430, -0.206], [-0.434, -0.109], [-0.470, -0.040], [-0.474, 0.034], [-0.430, 0.101], [-0.430, 0.120], [-0.459, 0.246], [-0.485, 0.309], [-0.485, 0.339], [-0.498, 0.347], [-0.571, 0.250], [-0.589, 0.240], [-0.629, 0.242], [-0.662, 0.301], [-0.658, 0.338], [-0.610, 0.430], [-0.621, 0.520], [-0.595, 0.555], [-0.584, 0.594], [-0.606, 0.634], [-0.606, 0.675], [-0.589, 0.678], [-0.547, 0.634], [-0.531, 0.630], [-0.501, 0.642], [-0.486, 0.662], [-0.485, 0.693], [-0.470, 0.698]];
  // Linkin Park's logos, solid (2026-11-12): Xero's, Hybrid Theory's symbol, the wordmark, Minutes to Midnight's, and the
  // bracket stencil (spray paint's)
  const LP_XERO_3D = logoSolid(LP_XERO, 0, [0, 0, 0.12]), LP_GLYPH_3D = logoSolid(LP_GLYPH, 0, [0, 0, 0.14]), LP_WORD_3D = logoSolid(LP_WORD, 0, [0, 0, 0.1]);
  const LP_MTM_3D = logoSolid(LP_MTM, 0, [0, 0, 0.14]), LP_BRACKET_3D = logoSolid(LP_BRACKET.map((P) => P.map(([x, y]) => [x * 1.2, y * 1.2])), 0, [0, 0, 0.06]);   // (the bracket logo: the user's picture, 2026-11-12; bigger, shallower: its letters are thin)
  const PONY_3D = logoSolid([PONY], 0, [0, 0, 0.12]);
  // ---- Marvel (2026-11-12; vizshapes.js says whose): the Marvel logo, the Avengers' A and the horned mask, solid; Mjolnir and
  // the arc reactor and Iron Man as tubes (raKit); Thor's helmet and the Infinity Gauntlet wrapped as the Obelisk is
  const MARVEL_3D = logoSolid(MV_LOGO, 0, [0, 0, 0.12]), AVENGERS_3D = logoSolid(AV_LOGO, 0, [0, 0, 0.06]), MV_MASK_3D = logoSolid(MV_MASK, 0, [0, 0, 0.12]);
  // wrapSolid(R): rings [y, x, z, r x48] (±500), top to bottom; row 0 its top (the first ring drawn in to its middle), rows
  // 1-33 the rings, 34 the last ring half way in, 35 its middle; where a ring reaches furthest (its corners) brighter;
  // o.size: across (2.2), o.rot: turned round (its front to the camera)
  const wrapSolid = (R, cam, move, o = {}) => {
    const s = (o.size || 2.2) / 1000, last = R[R.length - 1], top = R[0][0] + (R[0][0] - R[1][0]) * 0.4, cr = Math.cos(o.rot || 0), sr = Math.sin(o.rot || 0);
    return shell((r, c) => {
      const j = c % 48, th = (j / 48) * TAU;
      let ring, k = 1, y;
      if (r === 0) { ring = R[0]; k = 0; y = top; }
      else if (r <= 33) { ring = R[r - 1]; y = ring[0]; }
      else { ring = last; k = r === 34 ? 0.5 : 0; y = last[0]; }
      const rad = ring[3 + j] * k, x = ring[1] + rad * Math.cos(th), z = ring[2] + rad * Math.sin(th);
      const corner = r >= 1 && r <= 33 && ring[3 + j] >= ring[3 + ((j + 47) % 48)] && ring[3 + j] >= ring[3 + ((j + 1) % 48)];
      return [[(x * cr - z * sr) * s, y * s, (x * sr + z * cr) * s], r >= 34 ? 0.3 : corner ? 0.75 : 0.45, 0.85, 0];
    }, cam, move);
  };
  // Marvel, rebuilt (2026-11-12, the models from the user's files didn't come out well in the grid): StormAmp's own
  // Mjolnir, arc reactor, Iron Man and Infinity Gauntlet, from tubes and turned parts. zlathe(c, ax, prof, q, f,
  // sides): a part turned round the axis ax through c, prof its [r, d] (how far out, how far along); it may step in
  // and out and back and forth (its points carry the axis, so zkit doesn't take it from the path)
  // (each point's face from the profile either side of it: its flat faces facing along the axis, not out, so they
  // aren't taken for ones facing away; the profile goes from the back, out, forward, then in)
  const zlathe = (c, ax, prof, q = 0.6, f = 0.9, sides = 16) => zp(prof.map(([r, d], i) => {
    const A = prof[Math.max(0, i - 1)], B = prof[Math.min(prof.length - 1, i + 1)], dr = B[0] - A[0], dd = B[1] - A[1], l = Math.hypot(dr, dd) || 1;
    return [c[0] + ax[0] * d, c[1] + ax[1] * d, c[2] + ax[2] * d, r, r, ax, [dd / l, -dr / l]]; }), q, f, sides);
  // Mjolnir (rebuilt 2026-11-12, after the user's picture: "just the rectangular prism with the tapered edges"): the head
  // a block long across, its long edges chamfered (an eight-sided section, flat faces: zkit's cs), its ends bevelled in;
  // the handle down from it wrapped in leather, a collar at each end; the strap's loop below
  const MJOLNIR = (() => {
    const C = 0.72, head = zp([[-0.46, 0, 0, 0.23, 0.23], [-0.41, 0, 0, 0.29, 0.29], [0.41, 0, 0, 0.29, 0.29],
      [0.46, 0, 0, 0.23, 0.23]], 0.75, 0.9, 8);   // (its ends left open: closing them drew crosses)
    head.cs = [[1, -C], [1, C], [C, 1], [-C, 1], [-1, C], [-1, -C], [-C, -1], [C, -1]];
    const wrap = zrow(18, (i) => [0, -0.39 - i * 0.058, 0, i % 2 ? 0.066 : 0.058, i % 2 ? 0.066 : 0.058]);
    const handle = zp([[0, -0.29, 0, 0.085, 0.085], [0, -0.37, 0, 0.085, 0.085], [0, -0.38, 0, 0.06, 0.06], ...wrap, [0, -1.4, 0, 0.06, 0.06],
      [0, -1.41, 0, 0.085, 0.085], [0, -1.5, 0, 0.085, 0.085], [0, -1.51, 0, 0.004, 0.004]], 0.55, 0.85, 8);
    const strap = zlathe([0, -1.64, 0], [0, 0, -1], zrow(9, (i, q) => [0.12 + 0.02 * Math.cos(q * Math.PI * 2), 0.02 * Math.sin(q * Math.PI * 2)]), 0.45, 0.85, 12);
    return zkit([head, handle, strap], camSway(0.35, -0.06, 3.0, 0), (t, l) => ({ a: 0.5 * Math.sin(t * 0.2), dy: 0.03 * Math.sin(t * 0.6) + 0.04 * l }), 1.95);
  })();
  // the arc reactor, facing us (simpler, 2026-11-12, later: the user said it looked terrible): the outer ring, the inner
  // ring, the lens domed in the middle; ten coils between the rings, plain blocks
  const ARC_REACTOR = (() => {
    const Z = [0, 0, -1];   // (toward us)
    const rim = zlathe([0, 0, 0], Z, [[0.8, -0.07], [0.97, -0.07], [0.97, 0.07], [0.8, 0.07], [0.8, -0.07]], 0.75, 0.9, 24);
    const inner = zlathe([0, 0, 0], Z, [[0.3, -0.05], [0.4, -0.05], [0.4, 0.08], [0.3, 0.08], [0.3, -0.05]], 0.75, 0.9, 20);
    const lens = zlathe([0, 0, 0], Z, [[0.004, -0.03], [0.28, -0.03], [0.25, 0.05], [0.15, 0.1], [0.004, 0.11]], 0.95, 1, 16);
    const coils = zrow(10, (k) => { const a = (k / 10) * Math.PI * 2 + Math.PI / 10, ca = Math.cos(a), sa = Math.sin(a);
      return zp([[0.43 * ca, 0.43 * sa, 0, 0.06, 0.06], [0.78 * ca, 0.78 * sa, 0, 0.06, 0.06]], 0.6, 0.9, 4); });
    return zkit([rim, inner, lens, ...coils], camSway(0.3, -0.05, 2.8, 0), (t, l) => ({ a: 0.5 * Math.sin(t * 0.18), dy: 0.04 * l }), 2.0);
  })();
  // Iron Man standing, armoured and broad, his right arm out to the side, its hand up firing (the repulsor in its palm),
  // his left down in a fist: the helmet (its faceplate, eyes and mouth), the chest (the arc reactor in it), big
  // shoulders, the forearms' gauntlets, the belt, the knee plates, the boots, legs apart
  const IRONMAN_3D = (() => {
    const tube = (P, q = 0.6, f = 0.9, sides = 6) => zp(P, q, f, sides);
    const helmet = tube([[0, 0.6, 0, 0.06, 0.065], [0, 0.63, -0.005, 0.09, 0.1], [0, 0.68, -0.005, 0.105, 0.115], [0, 0.75, 0, 0.11, 0.125], [0, 0.82, 0, 0.105, 0.12],
      [0, 0.87, 0.005, 0.085, 0.1], [0, 0.9, 0.005, 0.055, 0.065], [0, 0.915, 0.005, 0.004, 0.004]], 0.7, 0.9, 8);
    const face = zp([[0, 0.635, -0.1, 0.006, 0.05], [0, 0.69, -0.12, 0.006, 0.075], [0, 0.78, -0.125, 0.006, 0.08], [0, 0.84, -0.115, 0.006, 0.07]], 0.7, 0.95, 4);
    const torso = tube([[0, -0.02, 0, 0.17, 0.11], [0, 0.06, 0, 0.165, 0.11], [0, 0.16, 0, 0.155, 0.105], [0, 0.26, 0, 0.2, 0.125], [0, 0.36, 0, 0.245, 0.145],
      [0, 0.46, 0, 0.26, 0.14], [0, 0.53, 0, 0.235, 0.115], [0, 0.57, 0, 0.12, 0.075], [0, 0.61, 0, 0.06, 0.055]], 0.7, 0.9, 8);
    const chest = zlathe([0, 0.42, -0.14], [0, 0, -1], [[0.065, -0.005], [0.065, 0.015], [0.048, 0.02], [0.004, 0.026]], 0.85, 1, 8);
    const shoulder = (s) => tube([[0.2 * s, 0.53, 0, 0.06, 0.06], [0.25 * s, 0.53, 0, 0.11, 0.11], [0.33 * s, 0.53, 0, 0.115, 0.115], [0.39 * s, 0.52, 0, 0.08, 0.08], [0.405 * s, 0.52, 0, 0.004, 0.004]]);
    const armOut = tube([[0.36, 0.52, 0, 0.075, 0.075], [0.47, 0.53, 0, 0.078, 0.078], [0.57, 0.54, 0, 0.068, 0.068], [0.62, 0.54, 0, 0.075, 0.075], [0.7, 0.55, 0, 0.085, 0.085],
      [0.8, 0.56, 0, 0.095, 0.095], [0.84, 0.56, 0, 0.09, 0.09], [0.86, 0.57, 0, 0.06, 0.06]]);
    const handUp = zp([[0.89, 0.52, 0, 0.026, 0.06], [0.89, 0.6, 0, 0.03, 0.065], [0.885, 0.69, 0, 0.026, 0.06], [0.88, 0.74, 0, 0.014, 0.035]], 0.6, 0.9, 4);
    const repulsor = zlathe([0.92, 0.6, 0], [1, 0, 0], [[0.04, -0.005], [0.04, 0.008], [0.026, 0.013], [0.004, 0.016]], 0.85, 1, 8);
    const armDown = tube([[-0.36, 0.52, 0, 0.075, 0.075], [-0.4, 0.4, 0, 0.078, 0.078], [-0.42, 0.28, 0, 0.068, 0.068], [-0.425, 0.24, 0, 0.075, 0.075], [-0.43, 0.14, 0, 0.085, 0.085],
      [-0.435, 0.04, 0, 0.095, 0.095], [-0.435, 0.0, 0, 0.09, 0.09], [-0.435, -0.02, 0, 0.06, 0.06]]);
    const fist = zb(-0.435, -0.085, 0, 0.11, 0.11, 0.11, 0.6, 0.9);
    const leg = (s) => tube([[0.115 * s, -0.04, 0, 0.1, 0.1], [0.125 * s, -0.17, 0, 0.1, 0.1], [0.135 * s, -0.31, 0, 0.088, 0.088], [0.14 * s, -0.44, 0, 0.075, 0.078],
      [0.145 * s, -0.48, -0.01, 0.08, 0.085], [0.15 * s, -0.52, 0, 0.075, 0.078], [0.155 * s, -0.62, 0, 0.085, 0.088], [0.165 * s, -0.74, 0, 0.082, 0.085], [0.17 * s, -0.86, 0, 0.088, 0.09], [0.175 * s, -0.92, 0, 0.098, 0.098]]);
    const foot = (s) => zp([[0.175 * s, -0.955, 0.07, 0.07, 0.045], [0.175 * s, -0.955, -0.08, 0.07, 0.045], [0.175 * s, -0.96, -0.16, 0.055, 0.032]], 0.6, 0.9, 4);
    const knee = (s) => zb(0.145 * s, -0.48, -0.09, 0.09, 0.09, 0.02, 0.7, 0.95);
    const eye = (s) => zb(0.045 * s, 0.79, -0.131, 0.05, 0.013, 0.01, 0.9, 1);
    return zkit([helmet, torso, chest, face, shoulder(1), shoulder(-1), armOut, handUp, repulsor, armDown, fist, leg(1), leg(-1), foot(1), foot(-1), knee(1), knee(-1),
      zb(0, -0.035, 0, 0.36, 0.06, 0.24, 0.65, 0.9), eye(1), eye(-1), zb(0, 0.68, -0.122, 0.07, 0.006, 0.01, 0.6, 1)], camSway(0.35, -0.1, 3.0, 0), zSway);
  })();
  // the Infinity Gauntlet: a left hand open, fingers up, its back to us: the cuff (flared, a rim at each end), the back
  // of the hand, four fingers (their knuckles), the thumb out to the right; the six stones, one on each finger's first
  // knuckle, one on the thumb, the big one on the back of the hand
  const GAUNTLET_3D = (() => {
    const cuff = zp([[0, -1.0, 0, 0.24, 0.2], [0, -0.975, 0, 0.255, 0.215], [0, -0.94, 0, 0.235, 0.195], [0, -0.75, 0, 0.205, 0.17], [0, -0.55, 0, 0.185, 0.155],
      [0, -0.46, 0, 0.19, 0.16], [0, -0.43, 0, 0.2, 0.165], [0, -0.4, 0, 0.18, 0.14]], 0.6, 0.9, 10);
    const hand = zp([[0, -0.4, 0, 0.175, 0.12], [0, -0.28, 0, 0.2, 0.105], [0, -0.12, 0, 0.215, 0.095], [0, 0.03, 0, 0.215, 0.085], [0, 0.11, 0.005, 0.2, 0.075], [0, 0.15, 0.01, 0.14, 0.05]], 0.6, 0.9, 10);
    const finger = (x, L, lean) => zp(zrow(11, (i, q) => { const k = [0.05, 0.047, 0.055, 0.047, 0.043, 0.047, 0.04, 0.041, 0.036, 0.026, 0.004][i];
      return [x + lean * q, 0.1 + L * q, 0.02 * q * q, k, k * 0.95]; }), 0.6, 0.9, 6);
    const thumb = zp([[0.17, -0.22, 0, 0.065, 0.06], [0.25, -0.15, -0.01, 0.06, 0.055], [0.32, -0.07, -0.02, 0.055, 0.05], [0.36, 0.0, -0.025, 0.05, 0.047],
      [0.385, 0.07, -0.03, 0.045, 0.043], [0.4, 0.13, -0.03, 0.04, 0.038], [0.41, 0.17, -0.03, 0.028, 0.026], [0.415, 0.19, -0.03, 0.004, 0.004]], 0.6, 0.9, 6);
    const stone = (x, y, z, r) => zlathe([x, y, z], [0, 0, -1], [[r * 1.25, -0.005], [r * 1.25, 0.008], [r, 0.012], [r, 0.022], [r * 0.6, 0.034], [0.004, 0.038]], 0.85, 1, 8);
    return zkit([cuff, hand, finger(-0.16, 0.36, -0.04), finger(-0.055, 0.44, -0.012), finger(0.055, 0.42, 0.012), finger(0.16, 0.33, 0.04), thumb,
      stone(0, -0.12, -0.09, 0.07), stone(-0.16, 0.2, -0.045, 0.028), stone(-0.06, 0.22, -0.045, 0.028), stone(0.06, 0.22, -0.045, 0.028), stone(0.165, 0.19, -0.045, 0.028),
      stone(0.32, -0.06, -0.065, 0.028)], camSway(0.3, -0.08, 3.0, 0), zSway);
  })();
  const CROWN_3D = logoSolid(WANDA_CROWN.map((P) => P.map(([x, y, z]) => [x * 1.1, y * 1.1, z * 1.1])), 0, [0, 0, 0.08]);   // (Wanda's crown: its outline round the band's curve)
  const DF_WORD_3D = logoSolid(DF_WORD.map((P) => P.map(([x, y]) => [x * 1.05, y * 1.05])), 0, [0, 0, 0.08]);   // (Deftones' wordmark)
  // Three Days Grace (2026-11-12): the logos (vizshapes TDG_2003_W, TDG_LOGO_W: simplified to fit the grid; 2003's letters and claw marks standing a little in front of its badge); One-X's
  // paper chain, the marks on the chests standing a little in front. (2026-11-25) The 2018 and 2024 wordmarks solid the same way, at the logo's size
  const TDG_2003_3D = logoSolid(TDG_2003_W.map((P) => (Math.max(...P.map((p) => p[0])) - Math.min(...P.map((p) => p[0])) > 1.5 ? P : P.map(([x, y]) => [x, y, -0.05]))), 0, [0, 0, 0.1]), TDG_LOGO_3D = logoSolid(TDG_LOGO_W, 0, [0, 0, 0.08]);
  const TDG_2018_3D = logoSolid(TDG_2018_W.map((P) => P.map(([x, y]) => [x * 0.9, y * 0.9])), 0, [0, 0, 0.08]);
  const TDG_2024_3D = logoSolid(TDG_2024.map((P) => P.map(([x, y]) => [x * 0.9, y * 0.9])), 0, [0, 0, 0.08]);
  const TDG_ONEX_3D = logoSolid(TDG_ONEX.chain.map((P) => P.map(([x, y]) => [x, y * 1.15])).concat(TDG_ONEX.marks.map((P) => P.map(([x, y]) => [x, y * 1.15, -0.05]))), 0, [0, 0, 0.06]);
  // Everlong with Super Mario 64's sounds (2026-11-12, the user's picture: The Colour and the Shape's molecule with
  // bob-ombs for its balls; StormAmp's own models): the molecule's seven balls each a bob-omb (its body, the cap on top,
  // two eyes, its feet as one block), the rods between them as the album's; and one bob-omb on its own, close up (its
  // fuse, eyes, two feet, the wind-up key in its back)
  const BOBOMB_MOLECULE_3D = (() => {
    const { balls, rods } = FF_MOLECULE, parts = [];
    for (const [x, y, z, r] of balls) {
      parts.push(zp(Array.from({ length: 6 }, (_, i) => { const a = (i / 5) * Math.PI, w = r * Math.sin(a) + 0.003; return [x, y + r * Math.cos(a), z, w, w]; }), 0.3, 0.9, 8));
      parts.push(zp([[x - 0.03 * r, y + 0.86 * r, z, 0.3 * r, 0.3 * r], [x - 0.06 * r, y + 1.16 * r, z, 0.3 * r, 0.3 * r]], 0.5, 0.9, 4));      // (the cap)
      for (const s of [-1, 1]) parts.push(zp([[x + s * 0.3 * r, y + 0.12 * r, z - 0.86 * r, 0.1 * r, 0.24 * r], [x + s * 0.3 * r, y + 0.12 * r, z - 0.98 * r, 0.1 * r, 0.24 * r]], 0.95, 1, 4));   // (an eye)
      parts.push(zb(x, y - 0.9 * r, z - 0.3 * r, 1.05 * r, 0.3 * r, 0.6 * r, 0.45, 0.85));                                            // (the feet)
    }
    for (const [i, j] of rods) {
      const A = balls[i], B = balls[j], d = [0, 1, 2].map((k) => B[k] - A[k]), l = Math.hypot(...d), u = d.map((x) => x / l);
      parts.push(zp([[0, 1, 2].map((k) => A[k] + u[k] * A[3] * 0.92).concat([0.014, 0.014]), [0, 1, 2].map((k) => B[k] - u[k] * B[3] * 0.92).concat([0.014, 0.014])], 0.6, 0.75, 4));
    }
    return zkit(parts, camSway(0.35, -0.06, 3.2, 0), (t, l) => ({ a: 0.3 * t, dy: 0.05 * l * l }), 2.1);
  })();
  const BOBOMB_3D = (() => {
    const R = 0.6, Z = [0, 0, -1];
    const body = zp(Array.from({ length: 11 }, (_, i) => { const a = (i / 10) * Math.PI, w = R * Math.sin(a) + 0.004; return [0, R * Math.cos(a), 0, w, w]; }), 0.35, 0.9, 14);
    const cap = zlathe([0, R * 0.9, 0], [0, 1, 0], [[0.004, 0], [0.17, 0], [0.17, 0.16], [0.13, 0.19], [0.004, 0.19]], 0.6, 0.9, 10);
    const fuse = zp([[0, R * 0.9 + 0.19, 0, 0.025, 0.025], [0.03, R * 0.9 + 0.26, 0, 0.02, 0.02], [0.08, R * 0.9 + 0.31, 0, 0.015, 0.015], [0.13, R * 0.9 + 0.32, 0, 0.004, 0.004]], 0.7, 0.95, 4);
    const eye = (s) => zlathe([s * 0.17, 0.08, -0.57], Z, [[0.004, -0.02], [0.06, -0.02], [0.06, 0.015], [0.004, 0.02]], 0.95, 1, 8);
    const foot = (s) => zp([[s * 0.26, -0.6, 0.12, 0.004, 0.004], [s * 0.26, -0.6, 0.08, 0.1, 0.07], [s * 0.26, -0.6, -0.08, 0.13, 0.09], [s * 0.27, -0.6, -0.22, 0.11, 0.08], [s * 0.27, -0.6, -0.28, 0.004, 0.004]], 0.55, 0.9, 8);
    const shaft = zp([[0, 0, R * 0.95, 0.03, 0.03], [0, 0, R + 0.18, 0.03, 0.03]], 0.6, 0.9, 6);
    const wing = (s) => zlathe([0, s * 0.13, R + 0.18], [1, 0, 0], zrow(9, (i, q) => [0.1 + 0.025 * Math.cos(q * Math.PI * 2), 0.025 * Math.sin(q * Math.PI * 2)]), 0.6, 0.9, 10);   // (the key's two loops)
    return zkit([body, cap, fuse, eye(1), eye(-1), foot(1), foot(-1), shaft, wing(1), wing(-1)], camSway(0.4, -0.08, 3.0, 0), zSway);
  })();
  const BFMV_LOGO_3D = logoSolid(BFMV_LOGO_W.map((P) => P.map(([x, y]) => [x * 1.2, y * 1.2])), 0, [0, 0, 0.07]);   // (Bullet For My Valentine's logo, 2026-11-12)
  // Loki's helmet (2026-11-12, the user's model; vizshapes LOKI_HELM): its shell as sampled off the model, the horns
  // sweeping back from low on its sides and hooking up and forward. Turning to and fro so the horns show
  const LOKI_3D = zkit([{ grid: LOKI_HELM.shell, q: 0.45, f: 0.85 }, ...LOKI_HELM.horns.map((g) => ({ grid: g, q: 0.7, f: 0.9 }))],
    camSway(0.3, -0.1, 3.0, 0), (t, l) => ({ a: -0.6 + 0.9 * Math.sin(t * 0.16), dy: 0.04 * l }), 2.1);
  // Doom: The Dark Ages' Shield Saw (2026-11-12, the user's model): the shield turned from the model's profile (its flat
  // back, the rim, the dome out front; open in the middle of each side, so no spokes meet there), the saw blade's 18
  // hooked teeth round it (vizshapes SAW_BLADE); facing us, swaying
  const SHIELD_SAW = (() => {
    const K = 34, dome = zlathe([0, 0, 0], [0, 0, -1], [[10, -0.6], [28, -0.6], [33.6, -0.2], [33.6, 3.6], [31.5, 4.7], [28.5, 6.6], [24, 8.2], [18, 9.2], [10, 10.1], [3, 10.5]]
      .map(([r, d]) => [r / K, d / K]), 0.5, 0.85, 24);
    return zkit([dome, ...SAW_BLADE.map((g) => ({ grid: g, q: 0.8, f: 0.95 }))], camSway(0.3, -0.08, 3.0, 0), (t, l) => ({ a: 0.6 * Math.sin(t * 0.2), dy: 0.04 * l }), 2.2);
  })();
  // Doom: The Dark Ages' Dreadmace (2026-11-12, the user's model; vizshapes MACE_GRIDS): its two silhouettes crossing,
  // upright, turning to and fro so both show
  const DREADMACE = zkit(MACE_GRIDS.map((g) => ({ grid: g, q: 0.75, f: 0.9 })), camSway(0.3, -0.06, 3.0, 0), (t, l) => ({ a: 0.5 * Math.sin(t * 0.22), dy: 0.04 * l }), 2.1);
  const SHIELD_3D = logoSolid(SHIELD_LOGO, 0, [0, 0, 0.12]);   // (S.H.I.E.L.D.'s eagle in its ring)
  // Thor's helmet (2026-11-12, StormAmp's own, rebuilt like the others): the dome turned, a brow band across its front,
  // the nose guard down from it, cheek guards, a crest over the top, and a wing on each side, seven flat feathers each,
  // sweeping up and back (the front ones steeper and longer, overlapping)
  const THOR_HELM = (() => {
    const dome = zlathe([0, 0, 0], [0, 1, 0], [[0.39, -0.36], [0.445, -0.36], [0.455, -0.2], [0.455, 0], [0.425, 0.15], [0.35, 0.28], [0.22, 0.37], [0.004, 0.41]], 0.65, 0.9, 20);
    const brow = zp(zrow(11, (i, q) => { const a = (-0.42 + q * 0.84) * Math.PI / 2; return [0.47 * Math.sin(a), -0.08 + 0.03 * Math.cos(a * 2), -0.47 * Math.cos(a), 0.025, 0.045]; }), 0.75, 0.95, 4);
    const nose = zp([[0, -0.04, -0.475, 0.04, 0.02], [0, -0.18, -0.48, 0.035, 0.02], [0, -0.32, -0.47, 0.025, 0.018], [0, -0.42, -0.455, 0.004, 0.01]], 0.75, 0.95, 4);
    const cheek = (s) => zp([[0.4 * s, -0.3, -0.18, 0.02, 0.13], [0.38 * s, -0.45, -0.2, 0.02, 0.12], [0.34 * s, -0.58, -0.22, 0.02, 0.08], [0.31 * s, -0.64, -0.24, 0.015, 0.03], [0.3 * s, -0.66, -0.245, 0.004, 0.004]], 0.6, 0.9, 4);
    const crest = zp(zrow(9, (i, q) => { const a = (-0.85 + q * 1.7); return [0, 0.03 + 0.43 * Math.cos(a), 0.43 * Math.sin(a), 0.03, 0.03]; }), 0.7, 0.95, 4);
    // (flat and broad, the wing's plane up and back; leaning at least 40 degrees back so the tube's frame doesn't flip)
    const feather = (s, k) => { const q0 = k / 6, base = [0.44 * s, 0.1 - 0.1 * q0, -0.06 + 0.3 * q0], th0 = (40 + k * 9) * Math.PI / 180, L = 0.82 - k * 0.06;
      let p = base.slice(); const P = [];
      for (let i = 0; i < 7; i++) { const q = i / 6, th = th0 + q * 0.3, w = 0.075 * Math.sin(Math.PI * (0.15 + 0.85 * q)) ** 0.7 + 0.004;
        P.push([p[0], p[1], p[2], 0.012, i === 6 ? 0.004 : w]); const st = L / 6; p = [p[0] + s * st * 0.15, p[1] + st * Math.cos(th), p[2] + st * Math.sin(th)]; }
      return zp(P, 0.6, 0.9, 4); };
    return zkit([dome, brow, nose, cheek(1), cheek(-1), crest, ...zrow(7, (k) => feather(1, k)), ...zrow(7, (k) => feather(-1, k))], camSway(0.35, -0.1, 3.0, 0), zSway);
  })();
  const EYES_3D = logoSolid(OHMS_EYES.map((P) => P.map(([x, y]) => [x * 1.1, y * 1.1])), 0, [0, 0, 0.1]);   // (Ohms' eyes, 2026-11-12)
  const SNAKE = [[0.550, -0.434], [0.510, -0.426], [0.455, -0.415], [0.390, -0.402], [0.320, -0.387], [0.250, -0.370], [0.180, -0.352], [0.105, -0.331], [0.029, -0.309], [-0.049, -0.286], [-0.125, -0.263], [-0.201, -0.241], [-0.277, -0.217], [-0.352, -0.194], [-0.427, -0.170], [-0.500, -0.146], [-0.572, -0.122], [-0.643, -0.098], [-0.712, -0.073], [-0.780, -0.049], [-0.844, -0.024], [-0.907, -0.002], [-0.970, 0.020], [-1.029, 0.042], [-1.082, 0.067], [-1.125, 0.098], [-1.159, 0.136], [-1.187, 0.179], [-1.206, 0.226], [-1.217, 0.273], [-1.219, 0.317], [-1.210, 0.359], [-1.190, 0.401], [-1.163, 0.442], [-1.130, 0.480], [-1.094, 0.512], [-1.052, 0.540], [-1.004, 0.565], [-0.952, 0.586], [-0.898, 0.601], [-0.844, 0.609], [-0.789, 0.611], [-0.731, 0.606], [-0.672, 0.596], [-0.615, 0.581], [-0.562, 0.561], [-0.514, 0.535], [-0.467, 0.503], [-0.423, 0.468], [-0.382, 0.429], [-0.344, 0.390], [-0.309, 0.350], [-0.276, 0.307], [-0.247, 0.262], [-0.221, 0.217], [-0.200, 0.171], [-0.183, 0.123], [-0.169, 0.074], [-0.159, 0.024], [-0.155, -0.025], [-0.156, -0.073], [-0.165, -0.121], [-0.179, -0.168], [-0.199, -0.215], [-0.223, -0.260], [-0.250, -0.302], [-0.283, -0.341], [-0.322, -0.376], [-0.363, -0.410], [-0.403, -0.443], [-0.438, -0.478], [-0.468, -0.513], [-0.497, -0.549], [-0.523, -0.585], [-0.541, -0.621], [-0.550, -0.658], [-0.550, -0.699], [-0.544, -0.742], [-0.529, -0.785], [-0.505, -0.823], [-0.469, -0.853], [-0.416, -0.875], [-0.347, -0.892], [-0.271, -0.902], [-0.194, -0.906], [-0.125, -0.902], [-0.062, -0.889], [0.002, -0.867], [0.061, -0.839], [0.114, -0.806], [0.156, -0.770], [0.188, -0.730], [0.211, -0.684], [0.226, -0.635], [0.235, -0.585], [0.237, -0.536], [0.232, -0.488], [0.218, -0.439], [0.198, -0.390], [0.177, -0.341], [0.156, -0.292], [0.137, -0.245], [0.115, -0.199], [0.093, -0.152], [0.071, -0.106], [0.050, -0.058], [0.030, -0.010], [0.011, 0.038], [-0.008, 0.087], [-0.028, 0.136], [-0.050, 0.185], [-0.074, 0.235], [-0.100, 0.285], [-0.127, 0.334], [-0.152, 0.383], [-0.175, 0.429], [-0.198, 0.473], [-0.222, 0.517], [-0.243, 0.558], [-0.258, 0.597], [-0.263, 0.634], [-0.257, 0.668], [-0.244, 0.702], [-0.223, 0.732], [-0.194, 0.759], [-0.156, 0.780], [-0.107, 0.797], [-0.046, 0.812], [0.021, 0.821], [0.090, 0.824], [0.156, 0.819], [0.221, 0.805], [0.288, 0.782], [0.354, 0.753], [0.415, 0.719], [0.469, 0.682], [0.514, 0.640], [0.553, 0.592], [0.586, 0.541], [0.614, 0.489], [0.637, 0.439], [0.655, 0.391], [0.667, 0.343], [0.673, 0.295], [0.676, 0.249], [0.675, 0.205], [0.670, 0.162], [0.660, 0.122], [0.647, 0.082], [0.631, 0.045], [0.613, 0.010], [0.590, -0.023], [0.562, -0.053], [0.532, -0.082], [0.506, -0.109], [0.487, -0.136], [0.476, -0.164], [0.469, -0.191], [0.466, -0.217], [0.468, -0.241], [0.475, -0.263], [0.487, -0.283], [0.506, -0.301], [0.528, -0.317], [0.552, -0.330], [0.575, -0.341], [0.600, -0.349], [0.629, -0.354], [0.658, -0.357], [0.683, -0.359], [0.700, -0.361]];
  // ---- Deftones: Diamond Eyes' owl (drawn after the cover) and the self-titled album's skull (traced from it)
  const DIAMOND_EYES_OWL = (() => {
    const wing = (side) => {
      const grid = Array.from({ length: 21 }, (_, row) => {
        const x = 0.151 + row * (0.843 - 0.151) / 20;
        const edges = flatOf(OWL_WING, ([ax, ay], i) => {
          const [bx, by] = OWL_WING[(i + 1) % OWL_WING.length];
          return (ax <= x && x < bx) || (bx <= x && x < ax) ? [ay + (by - ay) * (x - ax) / (bx - ax)] : [];
        });
        const lo = Math.min(...edges), hi = Math.max(...edges), mid = (lo + hi) / 2;
        return Array.from({ length: 13 }, (_, c) => {
          const a = c * TAU / 12, ca = Math.cos(a), sa = Math.sin(a);
          return [side * x, mid + (hi - lo) * ca / 2, 0.09 + 0.16 * x + 0.055 * sa,
            0, ca * 0.28, sa];
        });
      });
      return { grid, q: 0.6, f: 0.83 };
    };
    const face = OWL_FACE.concat(OWL_FACE.slice(1, -1).reverse().map(([x, y]) => [-x, y]));
    const faceGrid = [1, 0.91, 0.78].map((scale, r) => face.concat([face[0]]).map(([x, y]) =>
      [x * scale, 0.26 + (y - 0.26) * scale, -0.132 - 0.024 * r, 0, 0, -1]));
    return zkit([
      wing(-1), wing(1),
      { grid: faceGrid, q: 0.9, f: 1 },
      zp([[0, -0.41, 0.09, 0.028, 0.047], [0, -0.27, 0.065, 0.096, 0.072],
        [0, -0.06, 0.04, 0.156, 0.116], [0, 0.14, 0.035, 0.162, 0.095],
        [0, 0.32, 0.015, 0.147, 0.098], [0, 0.423, 0.023, 0.099, 0.074]], 0.63, 0.82, 12),
      zp([[0, 0.24, -0.173, 0.025, 0.026], [0, 0.195, -0.235, 0.018, 0.015],
        [0, 0.169, -0.205, 0.003, 0.004]], 0.94, 0.92, 6),
      ...flatOf([-1, 1], (side) => [
        zp([[0.058 * side, 0.286, -0.181, 0.026, 0.031], [0.058 * side, 0.286, -0.191, 0.015, 0.018]], 0.89, 1, 8),
        ...OWL_SHAFTS.filter((_, i) => i % 2 === 0).map(([a, b]) =>
          zp([[a[0] * side, a[1], 0.082, 0.012, 0.012], [b[0] * side, b[1], 0.102, 0.006, 0.006]], 0.76, 0.6, 3)),
      ]),
    ], camSway(0.28, -0.13, 3.18, 0), (t, level) => ({ a: 0.09 * Math.sin(t * 0.38), dy: 0.07 * level }));
  })();
  // The Private Music cover's coil, with the crossings kept at different depths.
  const SNAKE_3D = (() => {
    const lerp = (a, b, t) => a + (b - a) * t;
    const smooth = (t) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };
    const unit = (v) => { const length = Math.hypot(...v) || 1; return v.map((x) => x / length); };
    const path = SNAKE.map(([x, y], i) => {
      if (!i || i === SNAKE.length - 1) return [x, y];
      return [0.5 * x + 0.25 * (SNAKE[i - 1][0] + SNAKE[i + 1][0]),
        0.5 * y + 0.25 * (SNAKE[i - 1][1] + SNAKE[i + 1][1])];
    });
    const distances = [0];
    for (let i = 1; i < path.length; i++) {
      distances.push(distances[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
    }
    const last = path.length - 1, length = distances[last];
    const end = path[last], heading = unit([end[0] - path[last - 4][0], end[1] - path[last - 4][1]]);
    const rings = [];
    let segment = 1;
    for (let i = 0; i <= 132; i++) {
      const u = i / 132, d = u * length;
      while (segment < last && distances[segment] < d) segment++;
      const t = (d - distances[segment - 1]) / (distances[segment] - distances[segment - 1]);
      const [x, y] = path[segment - 1].map((v, j) => lerp(v, path[segment][j], t));
      const width = 0.008 + 0.115 * smooth(u / 0.28) - 0.052 * smooth((u - 0.87) / 0.13);
      rings.push({ p: [x, y, 0.38 - 0.66 * u], width, depth: 0.75 * width });
    }
    // The neck narrows before a wide jaw and a low, rounded snout.
    for (const [d, width, depth] of [[0.036, 0.086, 0.058], [0.079, 0.117, 0.074],
      [0.127, 0.126, 0.078], [0.174, 0.112, 0.071], [0.217, 0.089, 0.056],
      [0.256, 0.074, 0.043], [0.28, 0.016, 0.021], [0.29, 0.002, 0.003]]) {
      rings.push({ p: [end[0] + d * heading[0], end[1] + d * heading[1] + 0.035 * smooth(d / 0.29),
        -0.28 - 0.07 * smooth(d / 0.29)], width, depth });
    }
    for (let i = 0; i < rings.length; i++) {
      const a = rings[Math.max(0, i - 1)].p, b = rings[Math.min(rings.length - 1, i + 1)].p;
      const tangent = unit(b.map((x, j) => x - a[j])), side = unit([-tangent[1], tangent[0], 0]);
      const front = [tangent[2] * side[1], -tangent[2] * side[0], tangent[1] * side[0] - tangent[0] * side[1]];
      Object.assign(rings[i], { side, front });
    }
    const surface = ({ p, width, depth, side, front }, angle, lift = 0) => {
      const a = Math.cos(angle), b = Math.sin(angle);
      const n = side.map((x, j) => x * a + front[j] * b);
      return [p.map((x, j) => x + side[j] * a * (width + lift) + front[j] * b * (depth + lift)), n];
    };
    return built((set) => {
      // Each strip shares its end ring and frame with the next one.
      for (let strip = 0; strip < 4; strip++) for (let r = 0; r < 36; r++) {
        const i = strip * 35 + r;
        for (let c = 0; c <= 8; c++) {
          const angle = c * TAU / 8, [p, n] = surface(rings[i], angle);
          const jawLine = i >= 134 && i < 140 && (c === 0 || c === 4 || c === 8);
          set(r, strip * 11 + c, p, jawLine ? 0.96 : 0.39, jawLine ? 0.74 : 0.6, n);
        }
      }
      // Eyes follow the contour of the raised head.
      for (let i = 0; i < 2; i++) {
        for (let r = 0; r <= 8; r++) for (let c = 0; c < 3; c++) {
          const a = r * TAU / 8, scale = [1, 0.59, 0.08][c];
          const ring = rings[136], angle = (i ? 2.32 : 0.82) + Math.sin(a) * 0.22 * scale;
          const [p, n] = surface(ring, angle, 0.012);
          set(i * 11 + r, 44 + c, p.map((v, k) => v + (k < 2 ? heading[k] * 0.033 * Math.cos(a) * scale : 0)),
            c === 1 ? 0.98 : 0.58, c === 1 ? 1 : 0.66, n);
        }
      }
      const tip = rings[rings.length - 1].p;
      for (let r = 0; r <= 9; r++) {
        const u = r / 9, spread = 0.032 * smooth((u - 0.56) / 0.44);
        for (const [c, sign] of [[44, -1], [48, 1]]) {
          set(23 + r, c, [tip[0] + heading[0] * 0.13 * u - heading[1] * sign * spread,
            tip[1] + heading[1] * 0.13 * u + heading[0] * sign * spread,
            tip[2] - 0.025 * Math.sin(Math.PI * u)], 0.86, 0.66);
        }
      }
    }, camSway(0.2, -0.075, 3.1, -0.025),
    (t, level) => ({ a: 0.13 * Math.sin(t * 0.28), dy: 0.025 * Math.sin(t * 0.85) + 0.035 * level }));
  })();
  // the self-titled album's skull (2026-11-12, was a relief): traced from the cover (vizshapes.js DF_SKULL), solid, deep
  const SKULL_3D = logoSolid(DF_SKULL.map((P) => P.filter((_, i) => i % 2 === 0).map(([x, y]) => [x * 1.05, y * 1.05])), 0, [0, 0, 0.16]);   // (every other point: the full trace is too many for the grid)
  const SK = [SKULL, SK_EYE, SK_EYE.map(([x, y]) => [-x, y]), SK_NOSE].map((p) => p.map(([x, y]) => [x * 1.25, y * 1.25]));
  // the Guy (as on Ten Thousand Fists, just his eyes and grin): an eye (a slanted slit); the grin's half
  // width, its corners' and middle's heights
  const GUY_SLIT = [[0.215, 0.15], [0.15, 0.13], [0.09, 0.1], [0.04, 0.065], [0.075, 0.06], [0.13, 0.075], [0.185, 0.105]];
  const GUY_GRIN = { w: 0.19, top: -0.13, topEnd: -0.07, bot: -0.27, botEnd: -0.1 };
  // Silversun Pickups: the plane seen from above; the giraffe with wings (the tour tees; StormAmp's own drawings, as in vizflow.js)
  const SSP_PLANE = [[0, 0.6], [0.04, 0.585], [0.065, 0.54], [0.07, 0.3], [0.075, 0.25], [0.5, 0.215], [0.57, 0.205], [0.615, 0.18],
    [0.625, 0.145], [0.605, 0.11], [0.55, 0.09], [0.075, 0.07], [0.06, -0.1], [0.04, -0.36], [0.17, -0.37], [0.215, -0.39], [0.22, -0.43],
    [0.19, -0.455], [0.035, -0.46], [0, -0.5]];
  const SSP_PLANE_ALL = SSP_PLANE.concat(SSP_PLANE.map(([x, y]) => [-x, y]).reverse().slice(1)).map(([x, y]) => [x * 1.15, y * 1.15 - 0.03]);
  const SSP_GIRAFFE = [[-0.22, -0.44], [-0.19, -0.25], [-0.16, -0.06], [-0.13, 0.05], [-0.09, 0.2], [-0.07, 0.35], [-0.1, 0.375],
    [-0.16, 0.385], [-0.195, 0.415], [-0.18, 0.455], [-0.11, 0.485], [-0.075, 0.5], [-0.08, 0.57], [-0.055, 0.575], [-0.045, 0.51],
    [-0.02, 0.51], [-0.005, 0.56], [0.02, 0.555], [0.01, 0.5], [0.06, 0.5], [0.035, 0.46], [0.01, 0.43], [0.02, 0.3], [0.05, 0.15],
    [0.1, 0.06], [0.18, 0.03], [0.24, 0.0], [0.25, -0.1], [0.255, -0.25], [0.275, -0.44], [0.21, -0.44], [0.19, -0.25], [0.155, -0.14],
    [0.0, -0.155], [-0.08, -0.14], [-0.11, -0.25], [-0.15, -0.44], [-0.22, -0.44]].map(([x, y]) => [x * 1.1, y * 1.1 - 0.05]);
  const SSP_SPOTS = [[-0.1, 0.28, 0.022], [-0.065, 0.19, 0.028], [-0.105, 0.1, 0.024], [-0.02, 0.1, 0.03], [-0.05, -0.04, 0.034],
    [0.05, -0.06, 0.036], [0.15, -0.05, 0.03], [0.11, 0.0, 0.024], [-0.115, -0.02, 0.022], [0.02, 0.33, 0.02], [0.2, -0.09, 0.022]]
    .map(([x, y, r]) => [x * 1.1, y * 1.1 - 0.05, r * 1.4]);
  const SSP_WINGS = [].concat(...[1, -1].map((d) => [[0.13, 0.56], [0.075, 0.5], [0.02, 0.43], [-0.035, 0.35], [-0.085, 0.27]].map(([y, len]) => {
    const x0 = d > 0 ? 0.25 : -0.2;
    return [[x0, y], [x0 + d * len * 0.6, y + 0.012], [x0 + d * len * 0.92, y + 0.03], [x0 + d * len, y + 0.045]].map(([x, yy]) => [x * 1.1, yy * 1.1 - 0.05]);
  })));  // (no flatMap: the 2019 TVs' Chrome 63)
  // the giraffe with wings, solid (2026-11-26, the user: like the White Pony; it had been a flat relief): traced from the
  // user's picture of the Giraffe tee's art (vizshapes SSP_GIRAFFE_LINES: its outlines, no spots or lettering), made solid
  // as the pony is (logoSolid). It moves as a whole only
  const SSP_GIRAFFE_3D = logoSolid(SSP_GIRAFFE_LINES.map((P) => P.map(([x, y]) => [x * 1.25, y * 1.25])), 0, [0, 0, 0.06]);   // (x1.25: as big on screen as the pony; half its depth: thin strokes)
  // the KISS logo's letters
  const K_LOGO = [[[-0.954, 0.366], [-0.767, 0.366], [-0.767, 0.188], [-0.733, 0.196], [-0.694, 0.222], [-0.655, 0.269], [-0.632, 0.316], [-0.610, 0.362], [-0.425, 0.362], [-0.429, 0.324], [-0.453, 0.261], [-0.492, 0.184], [-0.530, 0.129], [-0.569, 0.090], [-0.523, 0.047], [-0.468, -0.019], [-0.422, -0.096], [-0.383, -0.190], [-0.359, -0.283], [-0.352, -0.364], [-0.557, -0.364], [-0.562, -0.299], [-0.577, -0.221], [-0.608, -0.143], [-0.655, -0.073], [-0.709, -0.026], [-0.764, -0.003], [-0.767, -0.364], [-0.954, -0.364]], [[-0.303, 0.366], [-0.090, 0.366], [-0.090, -0.369], [-0.303, -0.369]], [[0.138, 0.366], [0.334, 0.366], [0.229, 0.146], [0.457, 0.146], [0.244, -0.364], [-0.006, -0.364], [0.224, 0.064], [-0.045, 0.064]], [[0.608, 0.366], [0.810, 0.366], [0.725, 0.146], [0.955, 0.146], [0.803, -0.364], [0.569, -0.364], [0.742, 0.064], [0.471, 0.064]]];
  // Halo: the ring, large and thin: round it (u: 49 points, the music's bands along it), across it (v) the land on
  // its inside (rising a little with the music), low walls along its edges and its underside. It has its own camera
  // (cam): close in on its edge, the band curving away up into the sky; pulling right back until the whole ring hangs
  // there, thin, at an angle; then in again, never quite still (by the visualiser's own clock: a shape re-picked doesn't restart it)
  const HALO_RING = (u, v, h) => {
    const a = u * TAU, s = v * 2 - 1, k = Math.abs(s), sg = s < 0 ? -1 : 1, R = 1.05, W2 = 0.07;
    let d, z, q;
    if (k < 0.6) { z = (s / 0.6) * W2; d = 0.004 + h * 0.03; q = 0.25; }
    else if (k < 0.7) { z = sg * W2; d = 0.004 + (0.016 * (k - 0.6)) / 0.1; q = 0.45; }
    else if (k < 0.78) { z = sg * (W2 + (0.006 * (k - 0.7)) / 0.08); d = 0.02; q = 0.85; }
    else if (k < 0.86) { z = sg * (W2 + 0.006); d = 0.02 - (0.03 * (k - 0.78)) / 0.08; q = 0.45; }
    else { z = sg * (W2 + 0.006) * (1 - (k - 0.86) / 0.14); d = -0.01; q = 0.3; }
    const r = R - d, b = a + T * 0.03;                 // (the ring turning slowly round, about a turn in 3.5 minutes)
    return [r * Math.cos(b), r * Math.sin(b), z, q];
  };
  HALO_RING.cam = (t) => {
    // (slow and calm, always moving: 90 s round, from near the ring's edge, the band arcing away, out to the whole ring
    // and back in, with no stops; the camera swaying gently on top)
    const s = 0.5 - 0.5 * Math.cos((t * TAU) / 90), L = (a, b) => a + (b - a) * s;
    const dist = 1.5 * Math.pow(3.4 / 1.5, s), w = (dist - 1.5) / (3.4 - 1.5);
    return { yaw: L(0.55, 1.05) + 0.14 * Math.sin(t * 0.07), pitch: L(0.9, 0.32) + 0.06 * Math.sin(t * 0.053), roll: L(-0.55, 0.1) + 0.04 * Math.sin(t * 0.041), dist,
      tx: 0.75 * (1 - w), ty: -0.15 * (1 - w), tz: 0 };
  };
  SHAPES.push(
    // Christmas: a brick chimney (2026-11-11, the user's ask, in place of a plain present: the other has its bow), a heart
    // (grown three sizes). The chimney from its top down: the dark inside, its rim, the wider crown round the top, then
    // the stack, its bricks (bright, standing out) between mortar lines (dim, set in), each course's joints half a brick along from the last;
    // swelling a little with the music
    (u, v, h) => {
      const a = u * TAU, sq = 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))), at = (r, y, q) => [r * sq * Math.cos(a), y, r * sq * Math.sin(a), q];
      const f = (v0, v1) => (v - v0) / (v1 - v0);
      if (v < 0.06) return at(0.4 * f(0, 0.06), 0.42, 0);                                   // (the floor inside, dark)
      if (v < 0.14) return at(0.4, 0.42 + 0.43 * f(0.06, 0.14), 0.1);                     // (the inside wall up to the rim)
      if (v < 0.2) return at(0.4 + 0.24 * f(0.14, 0.2) + h * 0.05, 0.85, 0.95);           // (the crown's top)
      if (v < 0.28) return at(0.64 + h * 0.05, 0.85 - 0.15 * f(0.2, 0.28), 0.9);          // (its side)
      if (v < 0.33) return at(0.64 - 0.12 * f(0.28, 0.33) + h * 0.05, 0.7, 0.5);          // (its underside, in to the stack)
      const k = f(0.33, 1), y = 0.7 - 1.55 * k, rows = k * 8, course = Math.floor(rows);
      const flat = rows - course < 0.12 || rows - course > 0.88;                          // (a mortar line between courses)
      const joint = Math.round(u * 48 + (course % 2) * 2) % 4 === 0;                       // (between bricks, staggered)
      return at((flat || joint ? 0.5 : 0.54) + h * 0.08, y, flat || joint ? 0.15 : 0.7); },   // (the mortar set in a little)
    relief((x, y) => inHeart(x, y, 0, 0.05, 0.42) ? (inHeart(x, y, 0, 0.05, 0.28) ? 1 : 0.6)
      : (Math.abs(Math.abs(x) - 0.62) < 0.03 && Math.abs(y) < 0.62) || (Math.abs(Math.abs(y) - 0.6) < 0.03 && Math.abs(x) < 0.64) ? 0.4 : 0),
    // KISS: the Starchild, the Demon, the Spaceman, the Catman
    // (solid since 2026-11-25: kissSolid)
    kissSolid(VizShapes.KISS_FACES.starchild, 1.94),
    kissSolid(VizShapes.KISS_FACES.demon, 1.94),
    Object.assign(kissSolid(VizShapes.KISS_FACES.spaceman, 1.94), { frontFanCount: VizShapes.KISS_FACES.spaceman[0].length }),
    kissSolid(VizShapes.KISS_FACES.catman, 1.94),
    // Linkin Park: a hexagon tunnel; a broken hexagon; the Reanimation pictures' winged mech
    (u, v, h) => { const a = u * TAU, k = ((a % (Math.PI / 3)) + Math.PI / 3) % (Math.PI / 3), r = ((0.75 - h * 0.45) * Math.cos(Math.PI / 6)) / Math.cos(k - Math.PI / 6);
      return [r * Math.cos(a), r * Math.sin(a), (v - 0.5) * 3.2]; },
    relief((x, y) => { const a = Math.atan2(y, x), seg = Math.PI / 3, k = (((a + Math.PI / 6) % seg) + seg) % seg, d = Math.hypot(x, y) * Math.cos(k - Math.PI / 6);
      const gap = Math.abs(k - seg / 2) > seg * 0.42;                                                  // (broken at the corners)
      return !gap && Math.abs(d - 0.55) < 0.05 ? 1 : !gap && Math.abs(d - 0.3) < 0.04 ? 0.7 : 0; }),
    REANIMATION_MECH,
    contourMesh(VizShapes.BFMV.smoke, 0.11, 1.25, -0.06),        // (Bullet For My Valentine: the gun and its smoke, the whole height of the view)
    heartSolid(VizShapes.BFMV.sights),
    heartSolid(VizShapes.BFMV.shot),
    // Linkin Park: spray paint (a can, and the tag it's sprayed)
    relief((x, y) => inPoly(x, y, SPRAY_CAN) ? 1 : SPRAY_LOGO.some((p) => inPoly(x, y, p)) ? 0.85 : 0),
    // KISS: the logo (its letters' outlines, solid, since 2026-11-25: it had been a relief the music bent)
    kissSolid(K_LOGO.map((V) => V.map(([x, y]) => [x * 0.95, y * 0.95]))),
    // Deftones: the pony; the corn snake (solid, above)
    relief((x, y) => inPoly(x, y, PONY) ? 1 : 0),
    SNAKE_3D,                                                           // (26: the corn snake, solid since 2026-11-12)
    // Disturbed: the Believe symbol
    relief((x, y) => believeIn(x / 0.85, y / 0.85 + 0.145) ? 1 : 0),
    // Deftones: the owl; the skull (solid, above)
    DIAMOND_EYES_OWL,
    SKULL_3D,                                                           // (29: the self-titled album's skull; out of the Deftones list 2026-11-12 at the user's wish (Flow keeps its skull))
    // Disturbed: the Guy (just his eyes and grin, raised)
    relief((x, y) => {
      x /= 2.2; y = y / 2.2 - 0.06;
      const G = GUY_GRIN, u = Math.abs(x), top = G.top + (G.topEnd - G.top) * (u / G.w) ** 2, bot = G.bot + (G.botEnd - G.bot) * (u / G.w) ** 2;
      if (u < G.w && y < top && y > bot) return Math.abs(y - (top + bot) / 2) < 0.012 ? 0.2 : 0.95;      // (the grin, its bite line)
      if (inPoly(u, y, GUY_SLIT) || (u > 0.03 && u < 0.23 && Math.abs(y - (0.06 + (u - 0.04) * 0.48)) < 0.03)) return 1;   // (the eyes)
      return 0; }),
    // Silversun Pickups: the plane (its canopy, its propeller); the op-art tunnel (warped checks); the giraffe with wings,
    // solid (SSP_GIRAFFE_3D, above: since 2026-11-26; it was a relief, its spots set in)
    relief((x, y) => inEll(x, y, 0, 0.35, 0.045, 0.11) ? 0.6 : inPoly(x, y, SSP_PLANE_ALL) ? 1 : nearSeg(x, y, -0.24, 0.68, 0.24, 0.68, 0.02) ? 0.5 : 0),
    relief((x, y) => { const r = Math.hypot(x, y), a = Math.atan2(y, x); if (r < 0.06 || r > 1.3) return 0;
      const ri = Math.floor(Math.sqrt(r * (1 + 0.08 * Math.sin(a * 4))) * 7), si = Math.floor(((a + 0.3 * Math.sin(r * 6)) / TAU + 1) * 12);
      return (ri + si) % 2 ? 0.9 : 0.2; }),
    SSP_GIRAFFE_3D,
    // The Sims: the plumbob (its facets catching the light); five little ones
    relief((x, y) => { const w = 0.36, d = Math.abs(x) / w + (y > 0 ? y / 0.62 : -y / 0.72);
      return d > 1 ? 0 : Math.abs(y) < 0.025 ? 1 : 0.5 + 0.45 * (1 - d) + (x * y > 0 ? 0.1 : 0); }),
    relief((x, y) => { for (const [cx, cy, s] of [[0, 0.05, 1], [-0.62, 0.3, 0.7], [0.62, 0.3, 0.7], [-0.45, -0.42, 0.6], [0.45, -0.42, 0.6]]) {
        const d = Math.abs(x - cx) / (0.15 * s) + (y > cy ? (y - cy) / (0.24 * s) : (cy - y) / (0.3 * s));
        if (d <= 1) return 0.55 + 0.45 * (1 - d); }
      return 0; }),
    MAJORA_3D,                                                          // (36: Majora's Mask, in the round (above), since 2026-11-09)
    // Dragon Ball Z: the spirit bomb (SPIRIT_BOMB, above); the Capsule Corp ship; and the Majin M, solid
    SPIRIT_BOMB,
    CAPSULE_SHIP,                                                      // (38: Goku's ship to Namek)
    MAJIN_M_3D,                                                        // (39: Majin M)
    HALO_RING,                                                          // Halo: the ring, large and thin, with its own camera
    // ---- solid things, in the round (StormAmp's own drawings): Shenron loops through a figure of eight
    slab((x, y) => inZelda(x, y) ? 1 : 0, 0.12, 0.05),                  // (41: the Zelda logo, solid, since 2026-11-09)
    SHENRON,                                                            // (42: Shenron)
    // Zelda: three golden triangles, solid; the Master Sword (MASTER_SWORD, above: since 2026-11-09)
    slab((x, y) => TRIANGLES.some((p) => inPoly(x, y, p)) ? 1 : 0, 0.14, 0.08, true),
    MASTER_SWORD,
    // Halo: a sentinel drone (StormAmp's own), hovering and looking about: its eye glowing, the seam round it lit, armour
    // plates, fins out to the sides
    (u, v, h) => { const a0 = u * TAU, b = 0.05 + v * 0.9 * Math.PI, look = 0.6 * Math.sin(T * 0.3), [bx, by, bz] = dirOf(a0, b), [wx, wy, wz] = dirOf(a0 + look, b);
      let r = 0.56, q = 0.12;
      const eye = Math.acos(Math.max(-1, Math.min(1, bz)));
      if (eye < 0.46) { r -= 0.08 * Math.sqrt(1 - eye / 0.46); q = 1; }
      else if (eye < 0.58) { r += 0.05; q = 0.55; }
      else if (Math.abs(by) < 0.08) { r -= 0.04; q = 0.75; }
      else if (Math.abs(by) > 0.3 && Math.abs(by) < 0.82) { r += 0.05; q = 0.25; }
      if (Math.abs(bx) > 0.94 && Math.abs(by) < 0.16) r += (0.45 * (Math.abs(bx) - 0.94)) / 0.06 * (1 - Math.abs(by) / 0.16);
      r += h * 0.06;
      return [r * wx, r * wy + 0.06 * Math.sin(T * 1.4), r * wz, q]; },
    // The Sims: the plumbob, solid: six facets above and below, turning and bobbing, its edges bright
    (u, v, h) => { const a = u * TAU + T * 0.8, seg = TAU / 6, f = ((a % seg) + seg) % seg - seg / 2, hx = Math.cos(seg / 2) / Math.cos(f);
      const w = (v < 0.42 ? v / 0.42 : (1 - v) / 0.58) * 0.42 * (1 + 0.2 * h), y = 0.95 - v * 1.95 + 0.06 * Math.sin(T * 1.3);
      return [w * hx * Math.cos(a), y, w * hx * Math.sin(a), Math.abs(f) > seg * 0.4 || Math.abs(v - 0.42) < 0.03 ? 0.95 : 0.3]; },
    // Halloween: a jack-o'-lantern (its ribs, its stem, its face carved and lit from inside)
    (u, v, h) => { const a = u * TAU;
      if (v < 0.1) { const k = v / 0.1, r = 0.085 - 0.025 * k; return [r * Math.cos(a) + 0.09 * (1 - k) ** 2, 0.92 - 0.26 * k, r * Math.sin(a), 0.4]; }
      const b = 0.1 + ((v - 0.1) / 0.9) * 0.86 * Math.PI, [dx, dy, dz] = dirOf(a, b);
      let r = 0.8 * (0.9 + 0.1 * Math.abs(Math.cos(4 * a)) ** 0.5) * (1 + 0.08 * h), q = 0.15;
      if (dz > 0.25 && PUMPKIN_FACE.some((p) => inPoly(dx, dy, p))) { r *= 0.88; q = 1; }
      return [r * dx * 1.12, r * dy * 0.82 + 0.03, r * dz * 1.12, q]; },
    // Easter: an egg, painted (a zigzag band, a wavy one)
    (u, v, h) => { const a = u * TAU, b = 0.03 + v * 0.94 * Math.PI, r = 0.64 * Math.sin(b) * (1 - 0.13 * Math.cos(b)) * (1 + 0.08 * h), y = 1.0 * Math.cos(b);
      const zig = y - 0.09 * Math.abs(((a * 8) / TAU) % 1 * 2 - 1);
      return [r * Math.cos(a), y, r * Math.sin(a), Math.abs(zig - 0.15) < 0.06 || Math.abs(y + 0.32 + 0.06 * Math.sin(a * 6)) < 0.055 ? 1 : 0.15]; },
    // Christmas: a present (a box, its ribbon round it, a bow on top)
    (u, v, h) => { const a = u * TAU, s = 0.6 * (1 + 0.06 * h);
      if (v < 0.14) { const k = v / 0.14; return [0.4 * Math.sin(a), s + 0.02 + 0.15 * Math.sin(2 * a) - 0.12 + 0.12, (k - 0.5) * 0.16, 1]; }
      const [dx, dy, dz] = dirOf(a, 0.02 + ((v - 0.14) / 0.86) * 0.96 * Math.PI), m = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
      const px = (dx / m) * s, py = (dy / m) * s, pz = (dz / m) * s;
      return [px, py - 0.12, pz, Math.abs(px) < 0.09 || Math.abs(pz) < 0.09 ? 1 : 0.2]; },
    // Bullet For My Valentine: a heart, solid and beating with the bass (BFMV_HEART, 2026-11-26)
    BFMV_HEART,
    // KISS: the logo, solid
    // (still, 2026-11-25: its depth no longer swelling with the music cell by cell, which bent it; rigid: kept whole changing shape)
    Object.assign(slab((x, y) => K_LOGO.some((p) => inPoly(x, y, p)) ? 1 : 0, 0.12, 0.05, true), { rigid: true }),
    // Linkin Park: the broken hexagons as bars (square across), broken at the corners
    (u, v, h) => { const R0 = Math.round(v * (ROWS - 1)), outer = R0 <= 17, kk = outer ? Math.min(R0, 16) / 16 : (Math.max(R0, 19) - 19) / 16;
      const a = u * TAU, seg = Math.PI / 3, f = ((a + seg / 2) % seg + seg) % seg - seg / 2, c = kk * TAU, cc = Math.cos(c), sc = Math.sin(c), m = Math.max(Math.abs(cc), Math.abs(sc));
      const w = (outer ? 0.075 : 0.06) * (1 + 0.5 * h), rr = ((outer ? 0.68 : 0.38) + (w * cc) / m) / Math.cos(f);
      const vis = R0 === 17 || R0 === 18 || Math.abs(f) > seg * 0.38 ? 0 : 1;
      return [rr * Math.cos(a), rr * Math.sin(a), (w * 1.3 * sc) / m, outer ? 0.5 : 0.85, vis]; },
    // Disturbed: the Believe symbol, solid; Silversun Pickups: the plane, solid
    slab((x, y) => believeIn(x / 0.85, y / 0.85 + 0.145) ? 1 : 0, 0.12, 0.06),
    slab((x, y) => inEll(x, y, 0, 0.35, 0.045, 0.11) ? 0.6 : inPoly(x, y, SSP_PLANE_ALL) ? 1 : 0, 0.1, 0.05),
    // Zelda: the Hylian shield, solid (HYLIAN_SHIELD, above: since 2026-11-09; it was a knight's shield)
    HYLIAN_SHIELD,
    // Zelda, more (StormAmp's own): three long six-sided gems (pointed at both ends), turning
    (u, v, h) => { const R = Math.round(v * (ROWS - 1)), g = Math.floor(R / 12), k = (R % 12) / 11, a = u * TAU, sp = T * 0.6 * (g % 2 ? -1 : 1) + g;
      const seg = TAU / 6, f = ((a % seg) + seg) % seg - seg / 2, fac = Math.cos(seg / 2) / Math.cos(f);
      const w = Math.min(1, k / 0.28, (1 - k) / 0.28) * 0.27 * (1 + 0.2 * h), px = w * fac * Math.cos(a), pz = w * fac * Math.sin(a) * 0.5, y = (0.5 - k) * 1.05;
      const cx = (g - 1) * 0.72, cy = (g === 1 ? 0.12 : -0.08) + 0.04 * Math.sin(T * 1.2 + g * 2);
      const edge = Math.abs(f) > seg * 0.4 || Math.abs(k - 0.28) < 0.05 || Math.abs(k - 0.72) < 0.05;
      return [cx + px * Math.cos(sp) - pz * Math.sin(sp), cy + y, px * Math.sin(sp) + pz * Math.cos(sp), edge ? 0.95 : 0.35, k === 0 || k === 1 ? 0 : 1]; },
    KEATON,                                                             // (57: the Keaton mask, above, since 2026-11-09)
    // Mario (2026-11-09; above): the M, Bowser's emblem, the super star, solid; the coin, the ? block, the fire flower
    slab((x, y) => inPoly(x, y, MARIO_M) ? 1 : 0, 0.13, 0.05),
    plate((x, y) => inBowser(x, y) ? 1 : 0, 0.13, 0.06),
    slab((x, y) => !inPoly(x, y, MARIO_STAR) ? 0 : [-0.1, 0.1].some((ex) => inEll(x, y, ex, 0, 0.045, 0.13)) ? 0.3 : 1, 0.2, 0.16, false, 0.6),
    COIN,
    Q_BLOCK,
    FIRE_FLOWER,
    // more of Mario's (2026-11-10; above): Luigi's L, the super mushroom, the piranha plant in its pipe, Peach's Castle
    LUIGI_SOLID,
    MUSHROOM,
    PIRANHA,
    PEACH_CASTLE,
    // Top Gun (2026-11-10; above): the F-14 Tomcat, the wings
    F14,
    TG_BADGE,
    // ten more themes' (2026-11-10; above): 70-81
    POKE_BALL, BOLT_SOLID, GOLD_RING, CHAOS_EMERALD, SPIKE_ORB, DEATH_STAR, TIE_FIGHTER, SHURIKEN, PRISM, HEART_3D, SHAMROCK, POPPY,
    // Top Gun's missile (2026-11-10; above): 82
    MISSILE,
    // Pink Floyd's wall (2026-11-10; above): 83
    BRICK_WALL,
    // Metallica's logo (2026-11-10; above): 84
    METAL_LOGO,
    // AC/DC's logo (2026-11-10; above): 85
    ACDC_LOGO_3D,
    SSP_LOGO_3D,
    CARNAVAS,
    PR_LOGO_3D,
    ...ZORDS,                                            // (89-95: the T-Rex, Mastodon, Triceratops, Tiger, Pterodactyl, Dragonzord, Megazord)
    // the Bob-omb (2026-11-10; above): 96
    BOB_OMB,
    GOOMBA,                                             // (97)
    CACODEMON,                                             // (98)
    YOSHI_EGG,                                             // (99)
    BFG,                                             // (100)
    DOOM_LOGO,                                             // (101)
    FF_LOGO_3D,                                            // (102: the Foo Fighters' FF, 2026-11-11)
    FF_MOLECULE_3D,                                        // (103: The Colour and the Shape's molecule, 2026-11-11)
    SS_STAR,                                               // (104: Shooting Stars' cut star, 2026-11-11)
    SS_SHOOTING,                                           // (105: a shooting star, its trail)
    CNC_LOGO_3D, NOD_3D, GDI_3D, SOV_3D,                   // (106-109: Command & Conquer's logo, Nod's, GDI's, the Soviets', 2026-11-11)
    OBELISK,                                               // (110: Nod's Obelisk of Light)
    KIROV, MAMMOTH,                                        // (111, 112: the Kirov airship and the Mammoth tank)
    APOCALYPSE, PRISM_TANK, PRISM_TOWER, TESLA,            // (113-116: the Apocalypse and Prism tanks, the Prism tower, the Tesla coil)
    ALLIES_3D, SOVIET2_3D,                                 // (117, 118: Red Alert 2's Allies' and Soviets' logos)
    PONY_3D,                                               // (119: Deftones' white pony, solid, 2026-11-12)
    LP_XERO_3D, LP_GLYPH_3D, LP_WORD_3D, LP_MTM_3D, LP_BRACKET_3D,   // (120-124: Linkin Park's logos, 2026-11-12)
    FLAG_CASTLE,                                           // (125: Mario: the flagpole and castle, 2026-11-12)
    EYES_3D,                                               // (126: Deftones: Ohms' eyes, 2026-11-12)
    MARVEL_3D, AVENGERS_3D, MV_MASK_3D,                    // (127-129: Marvel: the logo, the Avengers' A, the horned mask, 2026-11-12)
    IRONMAN_3D, THOR_HELM, GAUNTLET_3D,                    // (130-132: Iron Man, Thor's helmet, the Infinity Gauntlet)
    MJOLNIR, ARC_REACTOR,                                  // (133, 134: Mjolnir, the arc reactor)
    CROWN_3D,                                              // (135: Wanda's crown, 2026-11-12)
    SHIELD_3D,                                             // (136: S.H.I.E.L.D.'s logo, 2026-11-12)
    DF_WORD_3D,                                            // (137: Deftones' wordmark, 2026-11-12)
    TDG_2003_3D, TDG_LOGO_3D, TDG_ONEX_3D,                 // (138-140: Three Days Grace: 2003's logo, the logo, One-X's paper chain)
    BOBOMB_MOLECULE_3D, BOBOMB_3D,                         // (141, 142: Everlong (SM64): the bob-omb molecule, a bob-omb)
    BFMV_LOGO_3D,                                          // (143: Bullet For My Valentine's logo)
    LOKI_3D,                                               // (144: Loki's helmet)
    SHIELD_SAW,                                            // (145: Doom: The Dark Ages' Shield Saw)
    DREADMACE,                                             // (146: Doom: The Dark Ages' Dreadmace)
  );
  // ---- space (2026-11-16, the user's ask): Saturn with its rings, Jupiter banded, a black hole
  // and a galaxy. Usual shapes, so each is a plain function of (u across the mesh, v back through
  // time, h the music there): u goes right round every one of them (its two edges meeting, so the
  // music is smoothed round it), and v runs from the ball out across its rings, or from the middle
  // of the disc out to its rim. Where one has parts (a ball and its rings), two rows between them
  // are hidden and sit on the parts' own rows, so no line is drawn from one part to the other.
  // What makes their markings read is the 5th value, how much of the mesh is drawn there: a dark
  // belt or a gap in the rings is the mesh turned nearly off, a bright zone or storm the mesh full
  // on and the 4th value (extra brightness) up. (The music alone lights the mesh well past any
  // shading the 4th value could give.)
  const tiltX = ([x, y, z], a) => { const c = Math.cos(a), s = Math.sin(a); return [x, y * c - z * s, y * s + z * c]; };
  // a hexagon's radius at the angle a (circumradius 1): the north pole's storm
  const hexR = (a) => { const k = ((a % (Math.PI / 3)) + Math.PI / 3) % (Math.PI / 3); return Math.cos(Math.PI / 6) / Math.cos(k - Math.PI / 6); };
  // Saturn, leaning 24° the way it does: rows 0-20 the ball, 23-35 the rings. The ball is
  // flattened at the poles, has ten cloud belts and zones (the pale zones bright, the belts dark,
  // their edges drawn out into ripples by the winds), wears the hexagon storm over its north pole
  // and swells with the music. The rings, from the inside out: the faint C ring, the bright B ring,
  // the dark Cassini division, the A ring, the thin Encke gap and the bright F ring outside them,
  // all turning slowly; they widen a little and brighten with the bass, and the ball throws its
  // shadow across the half of them behind it.
  const SAT_TILT = 0.42;
  const SATURN = (() => {
    const ball = (r, a, h) => {
      const b = 0.04 + (r / 20) * (Math.PI - 0.08), lat = Math.cos(b), R = 0.45 + h * 0.14;
      const band = 0.5 + 0.5 * Math.sin(lat * 10 + 0.3 * Math.sin(a * 3 + T * 0.25));   // 1 a zone, 0 a belt
      const pole = lat > 0.9 ? (lat - 0.9) / 0.1 : 0;                        // the hexagon, fading in over the pole
      const s = Math.sin(b) * R * (1 + (hexR(a) - 1) * pole);
      return [...tiltX([s * Math.cos(a), lat * R * 0.9, s * Math.sin(a)], SAT_TILT),
        0.1 + 0.35 * band + 0.5 * pole, 0.1 + 0.9 * band ** 2 + 0.6 * pole];
    };
    const ring = (r, a, h) => {
      const k = (r - 23) / 12, rr = (0.55 + k * 0.55) * (1 + h * 0.07);
      // [how much of the mesh is drawn, extra brightness]: C, B, the Cassini division, A, the Encke gap, F
      const [f, q] = k < 0.12 ? [0.3, 0] : k < 0.46 ? [1, 0.5] : k < 0.56 ? [0.04, 0] : k < 0.86 ? [0.62, 0.2] : k < 0.92 ? [0.05, 0] : [1, 0.7];
      const x = rr * Math.cos(a), z = rr * Math.sin(a);
      const shade = z > 0 && Math.abs(x) < 0.45 ? 0.22 : 1;                  // in the ball's shadow
      return [...tiltX([x, 0, z], SAT_TILT), q * (0.5 + h), f * shade];
    };
    return (u, v, h) => {
      const r = Math.round(v * (ROWS - 1)), a = u * TAU + T * 0.06;
      if (r <= 20) return ball(r, a, h);
      if (r === 21) return [...ball(20, a, h).slice(0, 3), 0, 0];            // hidden, on the ball's edge
      if (r === 22) return [...ring(23, a, h).slice(0, 3), 0, 0];            // hidden, on the rings' inner edge
      return ring(r, a, h);
    };
  })();
  // Jupiter: the whole mesh one ball, flattened as it is and turning (a minute or so round). A
  // dozen belts and zones by latitude, their edges curled into waves and churning as it turns (the
  // belts nearly dark, the zones bright), mottled hoods over the poles, a string of white ovals
  // down in the south, and the Great Red Spot, a bright oval below the equator that comes round
  // with it. It swells with the music.
  const JUPITER = (u, v, h) => {
    const b = 0.03 + v * (Math.PI - 0.06), a = u * TAU, lo = a + T * 0.11;   // (lo: the longitude, turning)
    const lat = Math.cos(b), sb = Math.sin(b);
    // the belts' and zones' edges, drawn out into waves by the winds either side of them
    const wob = 0.05 * Math.sin(lo * 5 - T * 0.5) + 0.03 * Math.sin(lo * 8 + T * 0.35) + 0.018 * Math.sin(lo * 13 - T * 0.8);
    const band = 0.5 + 0.5 * Math.sin((lat + wob) * 9.5);                    // 1 a zone, 0 a belt
    let f = 0.1 + 0.9 * band ** 2, q = 0.45 * band, R = 0.78 + h * 0.16;
    if (Math.abs(lat) > 0.82) { f = 0.15 + 0.4 * Math.sin(lo * 7 + lat * 30) ** 2; q = 0.1; }   // the mottled polar hoods
    const oval = (clo, clat, rx, ry) => {
      const d = (((lo - clo) % TAU) + TAU + Math.PI) % TAU - Math.PI;
      return Math.hypot(d / rx, (lat - clat) / ry);
    };
    const g = oval(2.1, -0.36, 0.62, 0.17);
    if (g < 1) { f = 1; q = 0.4 + 0.8 * (1 - g); R *= 1 + 0.035 * (1 - g); }   // the Great Red Spot, standing above the clouds
    for (let i = 0; i < 3; i++) if (oval(4.5 + i * 0.7, -0.56, 0.13, 0.05) < 1) { f = 1; q = Math.max(q, 0.5); }   // white ovals
    return [R * sb * Math.cos(a), lat * R * 0.935, R * sb * Math.sin(a), q, f];
  };
  // A black hole, from nearly the level of its disc (it has its own camera, swaying slowly round):
  // rows 0-11 the event horizon, a ball with the mesh all but off, so it reads as a hole; 14-19 the
  // photon ring standing round it, a thin bright halo kept facing us; 22-35 the accretion disc,
  // from its hot inner edge out, whirling (the inside faster), streaked with hot and cool gas and
  // far brighter on the side coming towards us than on the one going away. Its light is bent round
  // the hole, so the half of the disc behind it lifts up over the top and the half in front dips
  // below: the disc wraps the hole. It widens and brightens with the bass.
  const BLACK_HOLE = (() => {
    const camYaw = (t) => 0.6 + 0.5 * Math.sin(t * 0.035);
    const horizon = (r, a) => {
      const b = 0.05 + (r / 11) * (Math.PI - 0.1), R = 0.3;
      return [R * Math.sin(b) * Math.cos(a), R * Math.cos(b), R * Math.sin(b) * Math.sin(a), 0, 0.02];
    };
    const photon = (r, a, h) => {                                             // a thin ring standing round the hole, facing us
      const k = (r - 14) / 5, R = 0.4 + 0.012 * Math.sin(k * TAU), w = 0.012 * Math.cos(k * TAU);
      const Y = camYaw(T), c = Math.cos(a) * R, s = Math.sin(a) * R;          // (its plane square to the camera)
      return [c * Math.cos(Y) + w * Math.sin(Y), s, -c * Math.sin(Y) + w * Math.cos(Y), 0.9 + h * 0.6, 1];
    };
    const disc = (r, a, h) => {
      const k = (r - 22) / 13, rr = 0.48 + k * 0.74 + h * 0.08;
      const sp = a - 1.6 / Math.max(0.4, rr) - T * (0.4 / Math.max(0.4, rr));  // the gas whirling, the inside faster
      const hot = 0.35 + 0.4 * Math.sin(sp * 3) ** 2 + 0.25 * Math.sin(sp * 7 + rr * 4) ** 2;
      const Y = camYaw(T), toward = Math.cos(a + Y);                           // (the side coming towards us, far brighter)
      const dop = 0.12 + 0.88 * Math.max(0, toward) ** 1.3;
      const x = rr * Math.cos(a), z = rr * Math.sin(a);
      const near = Math.max(0, 1 - (rr - 0.48) / 0.55) ** 1.6;                 // its light bent round the hole
      const lift = Math.sin(a + Y);                                            // (the far half lifted over the hole, the near half dipping a little under it)
      const y = near * (lift > 0 ? 0.55 * lift ** 1.2 : -0.16 * (-lift) ** 1.3) + (k - 0.5) * 0.02;
      return [x, y, z, hot * dop * (0.4 + h), (0.25 + 0.75 * dop) * (1 - k * 0.3)];
    };
    const F = (u, v, h) => {
      const r = Math.round(v * (ROWS - 1)), a = u * TAU;
      if (r <= 11) return horizon(r, a);
      if (r === 12) return [...horizon(11, a).slice(0, 3), 0, 0];
      if (r === 13) return [...photon(14, a, h).slice(0, 3), 0, 0];
      if (r <= 19) return photon(r, a, h);
      if (r === 20) return [...photon(19, a, h).slice(0, 3), 0, 0];
      if (r === 21) return [...disc(22, a, h).slice(0, 3), 0, 0];
      return disc(r, a, h);
    };
    // its own camera: down near the plane of the disc, where the bent light shows, drifting slowly round
    F.cam = (t) => ({ yaw: camYaw(t), pitch: 0.1 + 0.06 * Math.sin(t * 0.027), roll: 0.04 * Math.sin(t * 0.019),
      dist: 2.9 + 0.2 * Math.sin(t * 0.023), tx: 0, ty: 0, tz: 0 });
    return F;
  })();
  // A galaxy, leaning: v from its middle out to the rim, u right round it. A bright bar across the
  // glowing bulge, two grand arms winding out of the bar's ends with a shorter spur between each
  // pair, a dark dust lane along the inside of every arm, knots of new stars strung along them, and
  // the thin outer disc warped up at one side. It turns, the middle faster than the rim; between
  // the arms the mesh is nearly off, so the arms stand out of the dark. They lift out of the plane
  // and brighten with the music.
  const GALAXY = (u, v, h) => {
    const rr = 0.02 + v * 1.38, a = u * TAU;
    const w = a - 0.85 * Math.log(rr / 0.02) - T * 0.07 / Math.max(0.3, rr);   // where it is along the arms
    const arm = Math.cos(w) ** 6, spur = 0.35 * Math.cos(w * 2 + 1.3) ** 10, dust = Math.cos(w - 0.5) ** 12;
    const far = Math.max(0.12, 1 - rr / 1.6);                                   // thinning out to the rim
    const knot = arm * (Math.sin(rr * 26 + w * 3) > 0.78 ? 0.5 : 0);
    const bulge = Math.max(0, 1 - rr / 0.34);
    const x0 = rr * Math.cos(a), z0 = rr * Math.sin(a);
    const bar = Math.max(0, 1 - Math.hypot(x0 / 0.4, z0 / 0.12));              // the bar across the middle
    const lit = Math.min(1, (arm + spur + knot) * far * 2.4 + bulge ** 1.2 + bar);
    const f = Math.max(0.07, lit * (1 - 0.85 * dust * (1 - bulge)));
    const y = 0.13 * Math.cos((Math.min(1, rr / 0.46) * Math.PI) / 2) ** 2 + 0.09 * (rr / 1.4) ** 2 * Math.sin(a - 0.6)
      + (0.04 * arm + h * 0.28) * far;
    return [...tiltX([x0, y - 0.05, z0], 0.26), 0.3 * lit + 0.5 * knot + 0.4 * bulge, f];
  };
  const DOOM_DEMONS = [SHAPES.length, SHAPES.length + 1, SHAPES.length + 2];
  SHAPES.push(CYBERDEMON, MANCUBUS, ICON_OF_SIN);

  // more of the usual shapes (after the themes', so theirs keep their numbers)
  const MORE = SHAPES.length;
  SHAPES.push(
    (u, v, h) => { const a = v * TAU, b = u * TAU, r = 0.26 + h * 0.3, R = 0.78;                    // donut: the music round the tube
      return [(R + r * Math.cos(b)) * Math.cos(a), r * Math.sin(b), (R + r * Math.cos(b)) * Math.sin(a)]; },
    (u, v, h) => { const a = v * TAU * 3.5, b = u * TAU, r = 0.11 + h * 0.2, R = 0.62;              // coil: a tube wound up a spring
      const cx = R * Math.cos(a), cz = R * Math.sin(a), y = 1.05 - v * 2.1;
      return [cx + r * Math.cos(b) * Math.cos(a), y + r * Math.sin(b), cz + r * Math.cos(b) * Math.sin(a)]; },
    (u, v, h) => { const x = (u - 0.5) * 2.4, y = 0.95 - v * 1.9;                                   // waterfall: the music pouring down a wall
      return [x, y, -0.2 + h * 0.75 + 0.08 * Math.sin(v * 9 + x * 2 - T * 1.5)]; },
    (u, v, h) => { const a = v * TAU, w = (u - 0.5) * (0.9 + h * 0.5), R = 0.8;                       // Möbius strip: one side, a half-twist
      const c = Math.cos(a / 2), s = Math.sin(a / 2);
      return [(R + w * c) * Math.cos(a), w * s + h * 0.25 * c, (R + w * c) * Math.sin(a)]; },
    (u, v, h) => { const x = (u - 0.5) * 2.2, z = (v - 0.5) * 2.2;                                    // saddle: up at two sides, down at the others
      return [x, (x * x - z * z) * 0.45 - 0.1 + h * 0.65, z]; },
    (u, v, h) => { const x = (u - 0.5) * 2.6, z = (v - 0.5) * 2.8;                                    // ocean: the landscape on a rolling swell
      return [x, -0.4 + h * 0.7 + 0.16 * Math.sin(z * 4.5 - T * 1.8 + x * 1.2) + 0.07 * Math.sin(x * 6 + T * 1.1), z]; },
    SATURN, JUPITER, BLACK_HOLE, GALAXY,                                                            // (space, 2026-11-16)
  );
  // the usual shapes, in Settings' order (Settings › Visualisers › Waves › Shape: VIZ_NAMES.meshes)
  const USUAL = [0, 1, 2, 3, 4].concat(SHAPES.slice(MORE).map((_, i) => MORE + i));
  const DBZ_LOGO_ID = SHAPES.length;
  SHAPES.push(DBZ_LOGO_3D);
  const KISS_FOX_ID = SHAPES.length;
  SHAPES.push(kissSolid(VizShapes.KISS_FACES.fox, 1.94));
  const instrumentIds = VizShapes.KISS_INSTRUMENTS.map(drawing => SHAPES.push(instrumentMesh(drawing)) - 1);
  const tdg2018Id = SHAPES.push(TDG_2018_3D) - 1;
  const tdg2024Id = SHAPES.push(TDG_2024_3D) - 1;
  const tdgMotifIds = VizShapes.TDG_MOTIFS.map((drawPaths) => SHAPES.push(contourMesh(drawPaths)) - 1);   // (Outsider's arrows, Transit of Venus)
  const XMAS = [5, 6, 7, 8, 9, 10, 11, 12], ALL = USUAL;
  // each theme's own (the rest: the usual ones, with only their colours)
  const powerCoinModels = VizShapes.POWER_COINS.map(draw => {
    const edge = Array.from({ length: 65 }, (_, i) =>
      [Math.cos(i*Math.PI/32), Math.sin(i*Math.PI/32)]);
    const face = draw.face;
    const coin = contourMesh((time, energy) => {
      const phase = time*0.32, angle = phase - 0.34*Math.sin(2*phase);
      const c = Math.cos(angle), s = Math.sin(angle), side = c >= 0 ? 1 : -1;
      const scale = 0.6*(0.72 + 0.055*energy);   // (0.6 of the old size, 2026-11-26: they filled the screen; x, y, depth alike)
      const project = (path, sign, depth) => path.map(([x,y]) =>
        [scale*sign*(x*c + depth*s), scale*y, 1.75*scale*sign*(x*s - depth*c)]);
      const near = project(edge, side, 0.065);
      // Only the exposed half of the distant rim can be seen past the die face.
      const rim = edge.slice(0,33).map(([x,y]) => {
        const sign = s*side >= 0 ? -1 : 1;
        return [sign*y,x];
      });
      const far = project(rim, side, -0.065), lip = project(rim, side, 0.065);
      const paths = [near, far, ...face.map((path, i) => project(path, side, i ? 0.094 : 0.069))];
      for (let i = 0; i <= 32; i += 8) paths.push([far[i], lip[i]]);
      return paths;
    }, 0, 1.75);
    coin.rangerColour = draw.rangerColour;
    coin.cam = () => ({ yaw: 0, pitch: 0, dist: 2.65, roll: 0, tx: 0, ty: 0, tz: 0 });
    return coin;
  });
  // Keep the White Tigerzord and the first five coins at their saved selection indices.
  const powerCoinIds = powerCoinModels.slice(0, 5).map(coin => SHAPES.push(coin) - 1);
  const whiteTigerId = SHAPES.push(rangerModels[7]) - 1;
  for (const coin of powerCoinModels.slice(5)) powerCoinIds.push(SHAPES.push(coin) - 1);
  // the Christian theme's (2026-11-28; vizshapes HOLY, StormAmp's own drawings): the cross (deep, solid), the dove of peace,
  // the ichthys, the crown of thorns, the Lamb, the open Bible, the empty tomb; each solid, swaying, lifting with the music
  const holyIds = [["crossW", 0.18], ["doveW", 0.1], ["fishW", 0.1], ["thornsW", 0.12], ["lambW", 0.12], ["bibleW", 0.08], ["tombW", 0.12]]
    .map(([k, d]) => SHAPES.push(logoSolid(VizShapes.HOLY[k], 0, [0, 0, d])) - 1);
  // Christmas, more (2026-12-02, the user's ask; vizshapes XMAS_MORE, StormAmp's own drawings): a stocking, holly, mistletoe,
  // a gingerbread man, a sleigh, a reindeer's head and a Santa hat, each solid: a slab (its face brighter where the drawing
  // is: the cuff, the icing, the berries; the eyes set in) or, for the thin ones, its outlines as walls (below), and a wreath in the round: a ring of leafy clumps,
  // berries dotted round its front, a ribbon wound round its bottom
  const xmasSlab = (k) => {
    const X = VizShapes.XMAS_MORE[k], icing = k === "gingerbread" || k === "sleigh";
    const S = slab((x0, y0) => {                       // (slab draws x -1..1, y -0.75..0.75: the drawing (to about 1 each way) fitted in)
      const x = x0 * 1.35, y = y0 * 1.35;
      let v = 0;
      for (const [p, q] of X.fill) if (inPoly(x, y, p)) v = q;
      if (!v) return 0;
      if (X.spots.some(([sx, sy, r]) => (x - sx) ** 2 + (y - sy) ** 2 <= r * r)) return 1;
      if (X.eyes && X.eyes.some(([sx, sy, r]) => (x - sx) ** 2 + (y - sy) ** 2 <= r * r)) return 0.2;
      if (icing && X.lines.some((P) => nearPath(x, y, P, 0.022))) return 1;
      return X.patch ? Math.max(v, X.patch(x, y)) : v;
    }, 0.16, 0.12, false, 0.5);
    // (facing you, swaying: from the usual camera's slant they blurred; the grid's points outside the drawing, slab's faint
    // webs between its parts (the arms and legs, the leaves, the antlers), not drawn at all)
    return Object.assign((u, v, h) => { const p = S(u, v, h); if (p[4] < 0.5) p[4] = 0; return p; }, { cam: camSway(0.35, -0.04, 2.7, 0) });
  };
  // (holly, mistletoe and the reindeer: their thin parts (spikes, stems, antlers) blur in a slab, so each is solid as the
  // Christian theme's are: every outline (the leaves, the stem, the head, each antler; the berries, the eyes, the nose
  // round) a wall, logoSolid. D: points to a unit of outline, as many as the grid holds (scratchpad x/pack.js checked it);
  // an outline drawn with fewer (holly's spiky leaves) kept as drawn, its points exact)
  const xmasOutline = (k, D, deep) => {
    const X = VizShapes.XMAS_MORE[k], per = (P) => P.reduce((s, p, i) => s + Math.hypot(p[0] - P[(i + 1) % P.length][0], p[1] - P[(i + 1) % P.length][1]), 0);
    const even = (P, n) => {                           // (n points evenly round the closed outline P)
      const L = per(P), out = [];
      let i = 0, acc = 0;
      for (let j = 0; j < n; j++) {
        const want = (j * L) / n;
        for (;;) {
          const a = P[i % P.length], b = P[(i + 1) % P.length], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (acc + d >= want || i > 5 * P.length) { const f = d ? (want - acc) / d : 0; out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]); break; }
          acc += d; i++;
        }
      }
      return out;
    };
    const L = X.fill.map(([p]) => { const n = Math.max(10, Math.min(96, Math.round(per(p) * D))); return p.length <= n ? p : even(p, n); });
    for (const [cx, cy, r] of X.spots.concat(X.eyes || [])) { const n = Math.max(8, Math.round(2 * Math.PI * r * D * 1.5));
      L.push(Array.from({ length: n }, (_, i) => [cx + r * Math.cos((i / n) * TAU), cy + r * Math.sin((i / n) * TAU)])); }
    return logoSolid(L.map((V) => V.map(([x, y]) => [x * 1.15, y * 1.15])), -0.05, [0, 0, deep]);
  };
  const XMAS_WREATH = (u, v, h) => {
    const a = u * TAU, b = v * TAU, lump = Math.abs(Math.sin(a * 14 + Math.sin(b * 2) * 0.8)) ** 1.5;
    const r = 0.17 * (1 + 0.45 * lump) + h * 0.08, R = 0.62, front = Math.sin(b) < -0.5;
    const ribbon = Math.abs(((a + Math.PI / 2 + TAU) % TAU) - Math.PI) > Math.PI - 0.16;      // (round its bottom)
    const berry = front && [0, 1, 2, 3, 4].some((k) => Math.abs(Math.atan2(Math.sin(a - Math.PI / 2 - 0.2 - (k * TAU) / 5), Math.cos(a - Math.PI / 2 - 0.2 - (k * TAU) / 5))) < 0.07);
    const rr = ribbon ? 0.2 + h * 0.08 : r;
    return [(R + rr * Math.cos(b)) * Math.cos(a), (R + rr * Math.cos(b)) * Math.sin(a), rr * Math.sin(b), ribbon || berry ? 1 : 0.15 + 0.3 * lump];
  };
  XMAS_WREATH.cam = camSway(0.45, -0.1, 2.9, 0);
  const xmasMoreIds = [xmasSlab("stocking"), XMAS_WREATH, xmasOutline("holly", 24, 0.12), xmasOutline("mistletoe", 20, 0.1), xmasSlab("gingerbread"), xmasSlab("sleigh"),
    xmasOutline("reindeer", 24, 0.12), xmasSlab("santaHat")].map((f) => SHAPES.push(f) - 1);
  // ---- more usual shapes (2026-12-10, after WhiteCap's wave shapes; StormAmp's own): at the end, so every other's
  // number (kept in settings and Saved Lists) stays as it was. Four with a camera that flies: riding round the race
  // track, low down the canyon, rolling down the wormhole and the square tunnel
  const TRACK = (a) => [1.15 * Math.cos(a), 0.14 * Math.sin(2 * a), 0.8 * Math.sin(a)];
  const RACE = (u, v, h) => {                                      // race track: a banked loop, the music along it
    const a = v * TAU * 0.92, p = TRACK(a), dx = -1.15 * Math.sin(a), dz = 0.8 * Math.cos(a), l = Math.hypot(dx, dz), w = (u - 0.5) * 0.55;
    return [p[0] - (dz / l) * w, p[1] + h * 0.3 + Math.abs(u - 0.5) * 0.12, p[2] + (dx / l) * w];
  };
  // (riding it: looking at a point a little way on round the bend, from just outside it, so the track ahead stays in view)
  RACE.cam = (t) => { const a = (t * 0.15) % TAU, p = TRACK(a), q = TRACK(a + 0.7), o = TRACK(a + Math.PI);
    const ox = p[0] - o[0], oz = p[2] - o[2], ol = Math.hypot(ox, oz) || 1;
    const ex = p[0] + (ox / ol) * 0.25, ez = p[2] + (oz / ol) * 0.25;
    return { yaw: Math.atan2(q[0] - ex, q[2] - ez), pitch: -0.06, roll: 0.06 * Math.sin(t * 0.3), dist: 0.05, tx: ex, ty: p[1] + 0.25, tz: ez }; };   // (the track just below the middle)
  const CANYON = (u, v, h) => {                                    // canyon: walls each side, winding away
    const s = Math.abs(2 * u - 1);
    return [(u - 0.5) * 2.4 + 0.35 * Math.sin(v * 5), -0.55 + 1.3 * s ** 2.5 + h * 0.45, (v - 0.5) * 3.4];
  };
  CANYON.cam = (t) => ({ yaw: 0.15 * Math.sin(t * 0.1), pitch: 0.12 + 0.05 * Math.sin(t * 0.13), roll: 0.08 * Math.sin(t * 0.2), dist: 0.1, tx: 0, ty: -0.15, tz: -1.95 });
  const WORMHOLE = (u, v, h) => {                                  // wormhole: twisting, widening towards you
    const a = u * TAU + v * 2.5 + T * 0.3, r = 0.18 + 1.3 * v ** 1.6 + h * 0.18;
    return [r * Math.cos(a), r * Math.sin(a), 1.6 - v * 3];
  };
  WORMHOLE.cam = (t) => ({ yaw: 0.05 * Math.sin(t * 0.17), pitch: 0.04 * Math.sin(t * 0.11), roll: 0.2 * Math.sin(t * 0.09),   // (a sway: it rolled round for ever, the whole screen turning, 2026-12-11)
    dist: 0, tx: 0, ty: 0, tz: -1.7 });
  const SQUARE = (u, v, h) => {                                    // square tunnel
    const s = (u * 4) % 4, side = Math.floor(s), f = s - side, R = 0.72 - h * 0.3, g = -1 + 2 * f;
    const xy = side === 0 ? [g, 1] : side === 1 ? [1, -g] : side === 2 ? [-g, -1] : [-1, g];
    return [xy[0] * R, xy[1] * R, (v - 0.5) * 3.4];
  };
  SQUARE.cam = (t) => ({ yaw: 0.06 * Math.sin(t * 0.13), pitch: 0.05 * Math.sin(t * 0.09), roll: 0.15 * Math.sin(t * 0.07),   // (a sway, as the wormhole's)
    dist: 0, tx: 0, ty: 0, tz: -2 });
  const knot = (s) => [0.3 * (Math.sin(s) + 2 * Math.sin(2 * s)), 0.3 * (Math.cos(s) - 2 * Math.cos(2 * s)), -0.3 * Math.sin(3 * s)];
  const moreIds = [
    RACE, CANYON,
    (u, v, h) => { const a = u * TAU, R = 0.05 + v * 1.35;          // ripples: rings going out
      return [R * Math.cos(a), -0.35 + h * 0.45 * (1 - v * 0.3), R * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, b = (0.03 + v * 0.97) * Math.PI / 2, r = 0.85 + h * 0.35 + 0.04 * Math.cos(a * 8);   // dome, ribbed
      return [r * Math.sin(b) * Math.cos(a), -0.45 + r * Math.cos(b), r * Math.sin(b) * Math.sin(a)]; },
    Object.assign((u, v, h) => { const a = u * TAU, R = 0.12 + v * 1.1 + h * 0.18 * Math.cos(5 * a + v * 6);   // smoke rings, rising and spreading
      return [R * Math.cos(a), -0.6 + v * 1.25 + h * 0.25 * Math.sin(3 * a + v * 4), R * Math.sin(a)]; }, { lines: "across" }),   // (its rings only, as a rule)
    (u, v, h) => { const a = v * TAU * 1.6 + T * 0.4, w = (u - 0.5) * 2 * (0.5 + h * 0.3);     // double helix: a turning ladder
      return [w * Math.cos(a), 1.1 - v * 2.2, w * Math.sin(a)]; },
    WORMHOLE,
    (u, v, h) => { const a = u * TAU, pe = Math.abs(Math.cos(3 * a)) ** 0.6, r = v * 1.15 * (0.45 + 0.55 * pe);   // lotus, opening
      return [r * Math.cos(a), -0.35 + v * v * 0.75 * pe + h * 0.35, r * Math.sin(a)]; },
    (u, v, h) => { const s = v * TAU, b = u * TAU, K = knot(s), K2 = knot(s + 0.01);   // trefoil knot: a tube, tied
      const Tg = [K2[0] - K[0], K2[1] - K[1], K2[2] - K[2]], B0 = [Tg[1], -Tg[0], 0], lb = Math.hypot(B0[0], B0[1]) || 1, B = [B0[0] / lb, B0[1] / lb, 0];
      const N0 = [B[1] * Tg[2] - B[2] * Tg[1], B[2] * Tg[0] - B[0] * Tg[2], B[0] * Tg[1] - B[1] * Tg[0]], ln = Math.hypot(N0[0], N0[1], N0[2]) || 1;
      const r = 0.1 + h * 0.16, cb = Math.cos(b) * r / ln, sb = Math.sin(b) * r;
      return [K[0] + N0[0] * cb + B[0] * sb, K[1] + N0[1] * cb + B[1] * sb, K[2] + N0[2] * cb]; },
    SQUARE,
    (u, v, h) => { const g = T * 0.7 - v * TAU * 0.85, d = (u - 0.5) * 2.3;   // radar: a sweep turning, the music left behind it
      return [d * Math.cos(g), -0.25 + h * 0.55, d * Math.sin(g)]; },
    (u, v, h) => { const a = u * TAU, b = 0.04 + v * (Math.PI - 0.08), k = Math.abs(Math.sin(a * 4) * Math.sin(b * 5)) ** 4;   // spikes: a ball, spiking with the music
      const r = 0.55 + h * 0.25 + h * 0.9 * k;
      return [r * Math.sin(b) * Math.cos(a), r * Math.cos(b), r * Math.sin(b) * Math.sin(a)]; },
  ].map((f) => SHAPES.push(f) - 1);
  for (const k of moreIds) USUAL.push(k);
  const [RACE_ID, CANYON_ID, RIPPLE_ID, DOME_ID, SMOKE_ID, HELIX_ID, WORM_ID, LOTUS_ID, KNOT_ID, SQUARE_ID, RADAR_ID, SPIKE_ID] = moreIds;
  // ---- more still (later on 2026-12-10, the user's: "dig deeper into the shapes and scenes of WhiteCap and G-Force, add as
  // many as you can"; after WhiteCap's wave shapes, StormAmp's own): 204 on, usual ones, at the end as before
  const knot52 = (s) => { const r = 0.42 + 0.16 * Math.cos(5 * s); return [r * Math.cos(2 * s), r * Math.sin(2 * s), -0.2 * Math.sin(5 * s)]; };
  const tube = (K, s, b, r) => {                                   // a tube of radius r round the curve K at s
    const P = K(s), Q = K(s + 0.01), Tg = [Q[0] - P[0], Q[1] - P[1], Q[2] - P[2]], B0 = [Tg[1], -Tg[0], 0], lb = Math.hypot(B0[0], B0[1]) || 1, B = [B0[0] / lb, B0[1] / lb, 0];
    const N0 = [B[1] * Tg[2] - B[2] * Tg[1], B[2] * Tg[0] - B[0] * Tg[2], B[0] * Tg[1] - B[1] * Tg[0]], ln = Math.hypot(N0[0], N0[1], N0[2]) || 1, cb = Math.cos(b) * r / ln, sb = Math.sin(b) * r;
    return [P[0] + N0[0] * cb + B[0] * sb, P[1] + N0[1] * cb + B[1] * sb, P[2] + N0[2] * cb];
  };
  const more2Ids = [
    (u, v, h) => { const a = u * TAU, b = 0.04 + v * (Math.PI - 0.08), x = Math.sin(b) * Math.cos(a), y = Math.cos(b), z = Math.sin(b) * Math.sin(a);   // cube: a rounded box, its faces swelling with the music
      const m = Math.pow(Math.abs(x) ** 6 + Math.abs(y) ** 6 + Math.abs(z) ** 6, 1 / 6), r = (0.62 + h * 0.22) / m;
      return [x * r, y * r, z * r]; },
    (u, v, h) => { const a = u * TAU, b = 0.04 + v * (Math.PI - 0.08), r = 0.32 + h * 0.15;      // comet: a head, its tail streaming back and waving
      if (v < 0.35) { const bb = v / 0.35 * Math.PI; return [r * Math.sin(bb) * Math.cos(a) + 0.5, r * Math.cos(bb) * 0.9 + 0.3, r * Math.sin(bb) * Math.sin(a)]; }
      const f = (v - 0.35) / 0.65, rr = r * (1 - f) * (1 + h * 0.6), wv = 0.15 * f * Math.sin(f * 5 - T * 1.5);
      return [0.5 - f * 1.9 + rr * 0 , 0.3 - f * 0.55 + rr * Math.cos(a) * 0.9 + wv, rr * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU;                                // jellyfish: a bell on top, tentacles hanging and waving under it
      if (v < 0.4) { const b = (v / 0.4) * Math.PI / 2 * 0.95, r = 0.9 * (1 + 0.15 * Math.sin(T * 2)) + h * 0.2; return [r * Math.sin(b) * Math.cos(a), 0.35 + 0.7 * Math.cos(b), r * Math.sin(b) * Math.sin(a)]; }
      const f = (v - 0.4) / 0.6, rr = 0.86 * (1 - 0.3 * f), sway = 0.18 * f * Math.sin(f * 6 - T * 1.6 + a * 3);
      return [rr * Math.cos(a) + sway, 0.35 - f * 1.5 + h * 0.25 * f, rr * Math.sin(a) + sway * 0.6]; },
    (u, v, h) => { const a = u * TAU, R = v * 1.35, rim = Math.exp(-((R - 0.75) ** 2) * 18), pit = -0.25 * Math.max(0, 1 - R / 0.7) ** 2;   // crater: a rim round a hollow, under the moon
      return [R * Math.cos(a), -0.4 + 0.35 * rim + pit + h * 0.3 * (0.4 + rim), R * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, b = 0.04 + v * (Math.PI - 0.08), sp = 0.15 + 0.35 * (0.5 + 0.5 * Math.sin(T * 0.6)), side = Math.cos(a) >= 0 ? 1 : -1;   // fission: a ball pulling apart into two
      const r = 0.42 + h * 0.18, x = r * Math.sin(b) * Math.cos(a), neck = Math.exp(-(x * x) * 30);
      return [x + side * sp * (1 - neck * 0.6), r * Math.cos(b) * (1 - 0.35 * neck * sp), r * Math.sin(b) * Math.sin(a) * (1 - 0.35 * neck * sp)]; },
    (u, v, h) => { const a = u * TAU, b = 0.04 + v * (Math.PI - 0.08), r = 0.5 * (1 + 0.35 * Math.cos(3 * a) * Math.sin(b)) + h * 0.25;   // tri-lobe: a ball with three lobes
      return [r * Math.sin(b) * Math.cos(a), r * Math.cos(b), r * Math.sin(b) * Math.sin(a)]; },
    (u, v, h) => { const s = v * 3.2 * Math.PI, g = Math.exp(0.11 * s) * 0.2, b = u * TAU, r = g * (0.55 + h * 0.25);   // seashell: a spiral shell, widening
      return [(g + r * Math.cos(b)) * Math.cos(s) - 0.15, -0.45 + s * 0.09 + r * Math.sin(b), (g + r * Math.cos(b)) * Math.sin(s)]; },
    (u, v, h) => { const a = u * TAU, f = v, tg = Math.abs(Math.sin(a * 3.5 + 0.6 * Math.sin(T * 2 + f * 5))), tongues = tg ** 3, r = 0.6 * (1 - f) ** 0.7 * (0.55 + 0.45 * tongues) + h * 0.12 * (1 - f);   // flame: a fire, tongues flickering up
      return [r * Math.cos(a) + 0.06 * f * Math.sin(T * 3 + a), -0.8 + f * (0.9 + 0.9 * tongues + 0.5 * h), r * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, sw = 0.5 * Math.sin(T * 0.5), r = v * (0.55 + h * 0.25);       // spotlight: a beam swinging from above
      const x = r * Math.cos(a), z = r * Math.sin(a), y = 1.1 - v * 2.0, c = Math.cos(sw * (1 - y) * 0.5), s = Math.sin(sw * (1 - y) * 0.5);
      return [x * c - (y - 1.1) * s, 1.1 + (y - 1.1) * c + x * s, z]; },
    (u, v, h) => { const sw = 0.55 * Math.sin(T * 1.1), x = (u - 0.5) * 2.2, y = 1.2 - v * 2.0, ang = sw * v;   // pendulum: a sheet swinging from a bar
      return [x, 1.2 - v * 2.0 * Math.cos(ang), v * 2.0 * Math.sin(ang) + h * 0.3 * Math.sin(u * Math.PI)]; },
    (u, v, h) => { const a = u * TAU, k = (u * 9) % 1, tip = Math.abs(1 - 2 * k), y = -0.5 + v * (0.5 + 0.55 * (1 - tip) + h * 0.3);   // crown: points rising with the music
      return [0.62 * Math.cos(a), y, 0.62 * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, y = -0.9 + v * 1.9, body = v < 0.6 ? 0.45 : v < 0.75 ? 0.45 - (v - 0.6) / 0.15 * 0.3 : 0.15 + 0.02 * Math.sin(v * 40);   // bottle: a ship's bottle, the music in it
      const r = body * (1 + (v < 0.6 ? h * 0.25 : 0));
      return [r * Math.cos(a), y, r * Math.sin(a)]; },
    (u, v, h) => [(u - 0.5) * 2.6, -0.7 + v * 1.5 * (0.35 + 0.65 * h) * (0.6 + 0.4 * Math.abs(Math.sin(u * 23))), -0.2 + 0.05 * Math.sin(v * 9)],   // the wall: a wall of sound, rising with it
    (u, v, h) => { const a = u * TAU + T * 0.3, k = Math.max(0, Math.cos(3 * a)) ** 0.4, r = 0.12 + v * (0.15 + 0.75 * k);   // three blades: a propeller, turning
      return [r * Math.cos(a), r * Math.sin(a), -0.15 + h * 0.35 * v + 0.08 * Math.sin(v * 6)]; },
    (u, v, h) => { const s = (u * 8) % 8, side = Math.floor(s), f = s - side, a0 = side * TAU / 8, a1 = a0 + TAU / 8, R = 0.1 + v * 1.1;   // octagon shield: octagons rippling out
      const x = (1 - f) * Math.cos(a0) + f * Math.cos(a1), y = (1 - f) * Math.sin(a0) + f * Math.sin(a1);
      return [R * x, R * y, -0.2 + h * 0.4 * Math.sin(v * 12 - T * 3)]; },
    (u, v, h) => { const a = u * TAU, b = 0.04 + v * (Math.PI - 0.08), lx = 0.35 * Math.sin(T * 0.5), d = Math.acos(Math.max(-1, Math.min(1, Math.sin(b) * Math.sin(a + lx))));   // eye: a ball looking about, its iris the music
      const iris = d < 0.5 ? -0.08 * (1 - d / 0.5) + h * 0.12 * (1 - d / 0.5) : 0, r = 0.62 + iris;
      return [r * Math.sin(b) * Math.cos(a), r * Math.cos(b), r * Math.sin(b) * Math.sin(a)]; },
    (u, v, h) => { const s = (u * 4) % 4, side = Math.floor(s), f = s - side, g = -1 + 2 * f, xy = side === 0 ? [g, 1] : side === 1 ? [1, -g] : side === 2 ? [-g, -1] : [-1, g], w = (1 - v) * (0.85 + h * 0.15);   // pyramid
      return [xy[0] * w, -0.6 + v * 1.25, xy[1] * w]; },
    (u, v, h) => { const a = v * TAU * 2.5 + T * 0.3, w = 0.15 + u * 0.75;                           // spiral staircase: a helicoid, the steps the music
      return [w * Math.cos(a), -0.9 + v * 1.8 + h * 0.15 * u, w * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, b = v * Math.PI, r = 0.55 * Math.sin(b) * (1 - 0.65 * Math.cos(b) * 0 ) * Math.pow(Math.sin(b / 2), 1.2) + h * 0.15 * Math.sin(b);   // raindrop
      return [r * Math.cos(a), 0.85 - 1.6 * v, r * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU + T * 0.2, y = (v - 0.5) * 1.7, r = 0.06 + 0.55 * Math.abs(y / 0.85) ** 1.3 + h * 0.15;   // hourglass
      return [r * Math.cos(a), y, r * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, y = -0.9 + v * 1.8, r = v < 0.08 ? 0.4 : v < 0.55 ? 0.05 + 0.02 * Math.sin(v * 30) : 0.05 + 0.5 * Math.sin((v - 0.55) / 0.45 * Math.PI / 2) ** 0.7 + h * 0.15;   // goblet
      return [r * Math.cos(a), y, r * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU + T * 2.5, wob = 0.08 * Math.sin(T * 0.7), y = -0.8 + v * 1.4, r = v < 0.55 ? 0.75 * (v / 0.55) ** 0.8 : v < 0.75 ? 0.75 * (1 - (v - 0.55) / 0.2 * 0.85) : 0.1 + h * 0.08;   // spinning top
      return [r * Math.cos(a) + wob * (y + 0.8), y, r * Math.sin(a) + h * 0.06 * Math.sin(a * 6)]; },
  ].map((f) => SHAPES.push(f) - 1);
  for (const k of more2Ids) USUAL.push(k);
  // ---- and more (2026-12-12, the user's: "as many usual shapes as WhiteCap", its 90): 226 on, usual ones, at the end as
  // before, so no other's number moves. StormAmp's own drawings; a few named after WhiteCap's wave shapes (Lips, Biplane,
  // Bobsleigh, Avalanche, Centrifuge), none drawn as theirs. Four with a camera of their own, as the race track's: down the
  // bobsleigh run, inside the barrel wave, and swaying low at the avalanche and the iceberg (each's yaw on its points, never
  // the camera turned to it). A shape in parts has each in its own band of rows (rowPart): a band's first and last rows are
  // hidden copies of its next ones, so two hidden rows lie between parts and no stray lines run across (the wings' struts,
  // the balloon's ropes and the kite's sticks are those rows shown at a few columns only)
  const rowPart = (v, rows) => {                                   // -> [which part, 0..1 along it, shown]
    const k = Math.max(0, Math.min(ROWS - 1, Math.round(v * (ROWS - 1))));
    let s = 0;
    for (let i = 0; i < rows.length; i++) {
      const n = rows[i];
      if (k < s + n || i === rows.length - 1) { const j = Math.min(n - 1, k - s); return [i, Math.max(0, Math.min(1, (j - 1) / Math.max(1, n - 3))), j <= 0 || j >= n - 1 ? 0 : 1]; }
      s += n;
    }
    return [0, 0, 1];
  };
  const turnY = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c + p[2] * s, p[1], p[2] * c - p[0] * s]; };
  const turnZ = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]]; };
  const sqDir = (a) => { const c = Math.cos(a), s = Math.sin(a), m = Math.max(Math.abs(c), Math.abs(s)); return [c / m, s / m]; };   // (round a square, by its angle)
  const unit = (p) => { const l = Math.hypot(p[0], p[1], p[2]) || 1; return [p[0] / l, p[1] / l, p[2] / l]; };
  const PHI = (1 + Math.sqrt(5)) / 2;
  const DODEC = [[0, 1, PHI], [0, 1, -PHI], [0, -1, PHI], [0, -1, -PHI], [1, PHI, 0], [1, -PHI, 0], [-1, PHI, 0], [-1, -PHI, 0], [PHI, 0, 1], [-PHI, 0, 1], [PHI, 0, -1], [-PHI, 0, -1]].map(unit);
  const ROCK_PITS = [[0.6, 0.5, 0.62], [-0.7, 0.2, 0.68], [0.1, -0.9, 0.42], [-0.2, 0.6, -0.77], [0.5, -0.3, -0.81]].map(unit);
  // (the iceberg's faces: each a way out and how far its face lies that way)
  const BERG = [[0, 1, 0, 0.95], [0.75, 0.5, 0.1, 0.5], [-0.6, 0.6, 0.4, 0.48], [0.2, 0.4, -0.85, 0.55], [-0.5, 0.2, -0.7, 0.6], [0.9, -0.1, 0.4, 0.75],
    [-0.95, 0, -0.2, 0.8], [0.1, -0.3, 0.95, 0.8], [0.3, -1, 0.2, 0.7], [-0.4, -1, -0.3, 0.75], [0.6, -0.4, -0.7, 0.85], [-0.6, -0.5, 0.6, 0.85]].map((n) => unit(n).concat([n[3]]));
  const TETRA = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]].map(unit).map((d) => {   // (each leg's way, and two ways across it)
    const e1 = unit([-d[2], 0, d[0]]), e2 = [d[1] * e1[2] - d[2] * e1[1], d[2] * e1[0] - d[0] * e1[2], d[0] * e1[1] - d[1] * e1[0]];
    return [d, e1, e2];
  });
  const kleinAt = (s, cv, sv) => {                                 // (the Klein bottle's usual figure in 3D: s along it, cv and sv round its tube)
    const c = Math.cos(s), si = Math.sin(s), c2 = c * c, c4 = c2 * c2, c6 = c4 * c2;
    return [-2 / 15 * c * (3 * cv - 30 * si + 90 * c4 * si - 60 * c6 * si + 5 * c * cv * si),
      -1 / 15 * si * (3 * cv - 3 * c2 * cv - 48 * c4 * cv + 48 * c6 * cv - 60 * si + 5 * c * cv * si - 5 * c2 * c * cv * si - 80 * c4 * c * cv * si + 80 * c6 * c * cv * si),
      2 / 15 * (3 + 5 * c * si) * sv];
  };
  const wormAt = (s) => [(s - 0.5) * 2.3, -0.45 + 0.12 * Math.max(0, Math.sin(s * 9 - T * 2.2)) ** 2, 0.28 * Math.sin(s * 7.5 - T * 1.6)];
  const BOBSLEIGH = (u, v, h) => {                                 // bobsleigh: an ice run winding away, banking round its bends
    const z = (v - 0.5) * 3.4, ph = v * 4.2 - T * 0.9, cx = 0.5 * Math.sin(ph) * v, cy = -0.35 - 0.15 * v + 0.12 * Math.sin(ph * 0.7) * v, bank = -0.7 * Math.cos(ph) * v;
    const p = (u - 0.5) * 3.6, R = 0.4 + h * 0.14 * Math.abs(Math.sin(p)), lx = R * Math.sin(p), ly = -R * Math.cos(p), cb = Math.cos(bank), sb = Math.sin(bank);
    return [cx + lx * cb - ly * sb, cy + lx * sb + ly * cb, z];
  };
  // (riding it: low in the run, looking a little down it; a sway, never a turn)
  BOBSLEIGH.cam = (t) => ({ yaw: 0.06 * Math.sin(t * 0.13), pitch: -0.1 + 0.03 * Math.sin(t * 0.11), roll: 0.08 * Math.sin(t * 0.17), dist: 0.1, tx: 0, ty: -0.2, tz: -1.9 });
  const AVALANCHE = (u, v, h) => {                                 // avalanche: a mountainside, a wall of snow rolling down it again and again
    const x = (u - 0.5) * 2.6, front = 1.4 - ((T * 0.09) % 1) * 1.8, d = v - front;
    const slope = -0.75 + 1.55 * v ** 1.4 + 0.12 * Math.sin(x * 2.3 + 1) * v + 0.06 * Math.sin(x * 7 + v * 5);
    const snow = 0.22 * Math.exp(-d * d * 60) * (0.75 + 0.25 * Math.sin(x * 9 + T)) + (d > 0 ? 0.06 * Math.exp(-d * 6) : 0);
    return [x, slope + snow + h * 0.3, (v - 0.5) * 2.6 - snow * 0.3];
  };
  AVALANCHE.cam = camSway(0.3, 0.12, 3.0, 0.05);
  const BARREL = (u, v, h) => {                                    // barrel wave: inside a wave curling over, its lip thrown out over you
    const z = (v - 0.5) * 3.2, cy = -0.05 + 0.05 * Math.sin(v * 5 - T * 1.2), cx = -0.1 + 0.05 * Math.sin(T * 0.3);
    if (u < 0.3) { const f = u / 0.3; return [-1.25 + f * (cx + 1.25), -0.55 + h * 0.12 + 0.03 * Math.sin(f * 9 - T * 2), z]; }
    const f = (u - 0.3) / 0.7, th = -Math.PI / 2 + f * 1.6 * Math.PI, rho = 0.5 * (1 - 0.35 * f) * (1 + h * 0.18);
    return [cx + rho * Math.cos(th), cy + 0.05 + rho * Math.sin(th), z];
  };
  // (in the tube, looking along it; a sway, as the wormhole's)
  BARREL.cam = (t) => ({ yaw: 0.05 * Math.sin(t * 0.12), pitch: -0.03 + 0.03 * Math.sin(t * 0.1), roll: 0.1 * Math.sin(t * 0.15), dist: 0.1, tx: -0.12, ty: -0.15, tz: -1.85 });
  const ICEBERG = (u, v, h) => {                                   // iceberg: a jagged berg bobbing, most of it under the water line, dimmer there
    const a = u * TAU, b = 0.04 + v * (Math.PI - 0.08), x = Math.sin(b) * Math.cos(a), y = Math.cos(b), z = Math.sin(b) * Math.sin(a);
    let r = 9;
    for (const n of BERG) { const d = n[0] * x + n[1] * y + n[2] * z; if (d > 0.05) r = Math.min(r, n[3] / d); }
    r = Math.min(r, 1.3) * (1 + h * 0.15);
    const py = y * r * 1.15 - 0.1 + 0.04 * Math.sin(T * 0.7);
    return [x * r, py, z * r, 0, py < -0.15 ? 0.35 : 1];
  };
  ICEBERG.cam = camSway(0.4, 0.05, 2.9, 0.05);
  const more3Ids = [
    (u, v, h) => { const a = u * TAU, b = v * TAU, ca = Math.cos(a), sa = Math.sin(a), open = 1 + 0.12 * Math.sin(T * 0.7);   // lips: two full lips round a mouth (abstract), parting a little, swelling with the music
      const bow = sa > 0 ? 1 - 0.3 * Math.exp(-ca * ca * 40) : 1.1, x = 0.9 * ca, y = 0.3 * sa * bow * open;
      const r = (0.04 + 0.16 * Math.abs(sa) ** 0.7) * (1 + h * 0.5), nx = ca * 0.35, nl = Math.hypot(nx, sa) || 1;
      return [x + r * Math.cos(b) * nx / nl, y + r * Math.cos(b) * sa / nl, -r * Math.sin(b) * 1.3]; },
    (u, v, h) => { const [w, f, vis] = rowPart(v, [18, 18]), up = w === 0, b = (up ? -Math.PI / 2 : Math.PI / 2) + f * TAU, q = 2 * u - 1;   // biplane: two wings, one over the other, rocking, struts between
      const span = 1 - 0.25 * Math.abs(q) ** 3, ch = 0.36 * span * (up ? 1 : 0.9), th = 0.045 * span * (1 + h * 1.2), cb = Math.cos(b);
      const x = q * 1.15, y = (up ? 0.32 : -0.22) + 0.08 * Math.abs(q) + h * 0.12 * q * q + th * Math.sin(b) * (1 - 0.5 * cb), z = 0.5 * ch * cb;
      const strut = (up ? f >= 1 : f <= 0) && (Math.abs(u * 48 - 12) < 0.5 || Math.abs(u * 48 - 36) < 0.5) ? 1 : 0;
      return [...turnZ([x, y, z], 0.1 * Math.sin(T * 0.6)), 0, vis || strut]; },
    BOBSLEIGH,
    (u, v, h) => { const a = u * TAU, wind = 0.65 + 0.35 * Math.sin(T * 0.4), x = -0.95 + v * 1.9 * (0.75 + 0.25 * wind);   // wind sock: a sock on its ring, filling and flapping in the wind
      const r = (0.36 - 0.22 * v) * (1 + h * 0.35) * (1 - 0.25 * (1 - wind) * v) * (1 + 0.04 * Math.sin(v * 14 - T * 5));
      const yc = 0.35 - v * v * 0.7 * (1.15 - wind), zc = 0.1 * v * Math.sin(v * 7 - T * 3.2);
      return [x, yc + r * Math.sin(a), zc + r * Math.cos(a)]; },
    AVALANCHE,
    (u, v, h) => { const a = u * TAU, R = 0.08 + v * 1.0, flute = 0.05 * Math.cos((a - T * 0.8) * 8) * v;   // centrifuge: a deep bowl spinning, the music thrown up its fluted walls
      const y = -0.75 + 1.25 * R * R + h * 0.35 * R + 0.03 * Math.sin(v * 18 - T * 3);
      return [(R + flute) * Math.cos(a), y, (R + flute) * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, ca = Math.cos(a), sa = Math.sin(a);   // fountain: a jet up the middle, falling all round in a bell of water into its basin
      if (v < 0.3) { const f = v / 0.3, r = 0.05 + 0.025 * Math.sin(f * 30 - T * 8) ** 2 + h * 0.06; return [r * ca, -0.5 + f * 1.25, r * sa]; }
      if (v < 0.8) { const f = (v - 0.3) / 0.5, R = 0.06 + f * (0.82 + h * 0.15); return [R * ca, 0.75 - 1.2 * f * f + h * 0.12 * (1 - f), R * sa]; }
      const f = (v - 0.8) / 0.2, R = 0.95 + 0.12 * Math.cos(f * Math.PI), y = -0.45 + 0.12 * Math.sin(f * Math.PI) + h * 0.05;   // (its basin's rim)
      return [R * ca, y, R * sa]; },
    (u, v, h) => { const a = 0.08 + v * (Math.PI - 0.16), b = u * TAU, cb = Math.cos(b), sb = Math.sin(b);   // rainbow arch: a broad band arching over, its feet on the ground
      const dr = 0.24 * Math.sign(cb) * Math.abs(cb) ** 0.35 * (1 + h * 0.45), dz = 0.07 * Math.sign(sb) * Math.abs(sb) ** 0.35, R = 0.85 + dr;
      return [-R * Math.cos(a), -0.6 + R * Math.sin(a) * 1.05, dz + 0.05 * Math.sin(a * 3 - T * 0.8)]; },
    (u, v, h) => { const s = v * Math.PI, b = u * TAU, P = kleinAt(s, Math.cos(b), Math.sin(b)), C = kleinAt(s, 0, 0), k = 1 + h * 0.5;   // Klein bottle: a bottle whose neck goes in through its side, inside out
      return [(C[0] + (P[0] - C[0]) * k - 0.15) * 0.45, (C[1] + (P[1] - C[1]) * k - 2.1) * 0.45, (C[2] + (P[2] - C[2]) * k) * 0.45]; },
    (u, v, h) => { const a = u * TAU, b = 0.04 + v * (Math.PI - 0.08), x = Math.sin(b) * Math.cos(a), y = Math.cos(b), z = Math.sin(b) * Math.sin(a), tw = T * 0.12;   // dodecahedron: twelve faces, each swelling with the music, turning slowly
      const xr = x * Math.cos(tw) - z * Math.sin(tw), zr = x * Math.sin(tw) + z * Math.cos(tw);
      let m = 0;
      for (const n of DODEC) m = Math.max(m, n[0] * xr + n[1] * y + n[2] * zr);
      const r = (0.58 + h * 0.2) / m;
      return [x * r, y * r, z * r]; },
    (u, v, h) => { const a = u * TAU, tooth = Math.max(-1, Math.min(1, 2.2 * Math.cos(12 * (a - T * 0.35)))) * 0.5 + 0.5, Rt = 0.6 + (0.13 + h * 0.12) * tooth, d = 0.11;   // cogwheel: a thick toothed wheel, turning
      let rad, z;
      if (v < 0.4) { rad = 0.16 + (v / 0.4) * (Rt - 0.16); z = -d - h * 0.06 * Math.sin((v / 0.4) * Math.PI); }
      else if (v < 0.6) { rad = Rt; z = -d + ((v - 0.4) / 0.2) * 2 * d; }
      else { rad = Rt - ((v - 0.6) / 0.4) * (Rt - 0.16); z = d; }
      return [rad * Math.cos(a), rad * Math.sin(a), z]; },
    (u, v, h) => { const s = (u * 4) % 4, side = Math.floor(s), g = -1 + 2 * (s - side), xy = side === 0 ? [g, 1] : side === 1 ? [1, -g] : side === 2 ? [-g, -1] : [-1, g];   // twisted tower: a square tower turning as it rises
      const y = -0.95 + v * 1.9, tw = (y + 0.95) * 1.1 + 0.25 * Math.sin(T * 0.3), w = (0.36 - 0.1 * v) * (1 + h * 0.25), c = Math.cos(tw), sn = Math.sin(tw);
      return [w * (xy[0] * c - xy[1] * sn), y, w * (xy[0] * sn + xy[1] * c)]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [16, 10, 10]), a = u * TAU, rib = 0.95 + 0.09 * Math.abs(Math.cos(a * 5)), sway = 0.03 * Math.sin(T * 0.5);   // cactus: a ribbed saguaro, two arms up
      if (k === 0) { const y = -0.95 + f * 1.75, cap = y > 0.6 ? Math.sqrt(Math.max(0, 1 - ((y - 0.6) / 0.2) ** 2)) : 1, r = 0.21 * rib * cap * (1 + h * 0.25);
        return [r * Math.cos(a) + sway * (y + 0.95), y, r * Math.sin(a), 0, vis]; }
      const sg = k === 1 ? -1 : 1, y0 = k === 1 ? -0.2 : 0.05, top = k === 1 ? 0.45 : 0.4;   // (an arm: out, bending up, rounded at its end)
      let px, py, tx, ty;
      if (f < 0.4) { const th = (f / 0.4) * Math.PI / 2; px = sg * (0.1 + 0.22 * Math.sin(th)); py = y0 + 0.22 * (1 - Math.cos(th)); tx = sg * Math.cos(th); ty = Math.sin(th); }
      else { px = sg * 0.32; py = y0 + 0.22 + ((f - 0.4) / 0.6) * top; tx = 0; ty = 1; }
      const end = f > 0.85 ? Math.sqrt(Math.max(0, 1 - ((f - 0.85) / 0.15) ** 2)) : 1, r = 0.12 * rib * end * (1 + h * 0.3);
      return [px - r * Math.cos(a) * ty + sway * (py + 0.95), py + r * Math.cos(a) * tx, r * Math.sin(a), 0, vis]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [12, 12, 12]), a = u * TAU, b = f * TAU, R = 0.88 - k * 0.15, r = 0.045 + h * 0.06, q = R + r * Math.cos(b);   // gyroscope: three rings, each turning inside the next on its own axis
      const p = [q * Math.cos(a), r * Math.sin(b), q * Math.sin(a)], sw = 0.4 * Math.sin(T * 0.2);
      const o = k === 0 ? tiltX(p, Math.PI / 2) : k === 1 ? turnZ(tiltX(p, Math.PI / 2), T * 0.35 + 1.1) : tiltX(p, T * 0.5 + 2.2);
      return [...turnY(o, sw), 0, vis]; },
    (u, v, h) => { const a = u * TAU, th = v * Math.PI / 2, r = (0.05 + 0.62 * v ** 4.5) * (1 + h * 0.3) * (1 + 0.03 * Math.cos(a * 8));   // gramophone horn: a pipe curving up and over into a wide bell, turned to you
      const py = -0.6 + 0.85 * Math.sin(th), pz = 0.55 - 0.85 * (1 - Math.cos(th)), sw = 0.12 * Math.sin(T * 0.35);
      return turnY([r * Math.cos(a), py + r * Math.sin(a) * Math.sin(th), pz + r * Math.sin(a) * Math.cos(th)], sw); },
    (u, v, h) => { const a = u * TAU; let R, y;   // thunderhead: a storm cloud towering up into its flat anvil, billowing with the music
      if (v < 0.1) { R = (v / 0.1) * 0.5; y = -0.85; }
      else if (v < 0.62) { const f = (v - 0.1) / 0.52; R = 0.5 + 0.08 * Math.sin(f * Math.PI); y = -0.85 + f * 1.25; }
      else if (v < 0.8) { const f = (v - 0.62) / 0.18; R = 0.52 + 0.55 * f ** 0.7; y = 0.4 + 0.18 * f; }
      else { const f = (v - 0.8) / 0.2; R = 1.07 * (1 - f) ** 0.6; y = 0.58 + 0.14 * Math.sin(f * Math.PI / 2); }
      const lump = 1 + 0.1 * Math.sin(5 * a + y * 6 + T * 0.25) * Math.sin(3 * a - y * 9 - T * 0.18) + h * 0.22;
      return [R * lump * Math.cos(a) + 0.12 * Math.max(0, y - 0.3), y + h * 0.05, R * lump * Math.sin(a)]; },
    (u, v, h) => { const b = u * TAU, w = (v < 0.08 ? 0.03 : 0.58 * Math.sin(Math.PI * (v - 0.08) / 0.92) ** 0.75) * (1 + h * 0.25);   // leaf: a curled leaf on its stem, fluttering
      const X = w * Math.cos(b), Z = (0.025 + 0.02 * (1 - v)) * Math.sin(b) + 0.35 * X * X, y = -0.95 + v * 1.9;
      const curl = 0.4 * (y + 0.95) ** 2 * (0.55 + 0.15 * Math.sin(T * 0.6)), fl = 0.12 * Math.sin(T * 1.1 + v * 2.5) * v, c = Math.cos(fl), s = Math.sin(fl);
      return [X * c - (Z + curl) * s, y - curl * 0.25, X * s + (Z + curl) * c]; },
    BARREL,
    (u, v, h) => { const x = (u - 0.5) * 2.4, z = (v - 0.5) * 2.4, H = Math.exp(-(x * x * 1.6 + z * z * 2.2)) + 0.25 * Math.exp(-((x - 0.7) ** 2 + (z + 0.5) ** 2) * 4);   // terraced hill: a hill stepped into terraces, the music over them
      const q = H * 7, st = Math.floor(q) + Math.min(1, Math.max(0, (q - Math.floor(q) - 0.8) / 0.2));
      return [x, -0.55 + st * 0.13 + h * 0.18, z]; },
    (u, v, h) => { const a = u * TAU, b = 0.04 + v * (Math.PI - 0.08), x = Math.sin(b) * Math.cos(a), y = Math.cos(b), z = Math.sin(b) * Math.sin(a);   // asteroid: a lumpy, pitted rock, tumbling slowly
      const tw = T * 0.1, xr = x * Math.cos(tw) - y * Math.sin(tw), yr = x * Math.sin(tw) + y * Math.cos(tw);
      let r = 0.62 * (1 + 0.16 * Math.sin(3 * xr + 1) * Math.cos(2 * yr - 0.5) + 0.1 * Math.sin(4 * z + 2 * xr) + 0.06 * Math.sin(7 * yr + 5 * z));
      for (const c of ROCK_PITS) { const d = Math.acos(Math.max(-1, Math.min(1, c[0] * xr + c[1] * yr + c[2] * z))); r += 0.045 * Math.exp(-(((d - 0.32) / 0.07) ** 2)) - 0.09 * Math.exp(-((d / 0.24) ** 2)); }
      r += h * 0.14;
      return [x * r * 1.15, y * r * 0.9, z * r]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [18, 9, 9]), a = u * TAU; let p, g;   // pulsar: a small bright star, its two beams sweeping round
      if (k === 0) { const b = 0.04 + f * (Math.PI - 0.08), r = 0.3 + h * 0.12; p = [r * Math.sin(b) * Math.cos(a), r * Math.cos(b), r * Math.sin(b) * Math.sin(a)]; g = 0.3; }
      else { const L = 0.28 + f * 1.0, r = 0.03 + f * (0.2 + h * 0.15); p = [r * Math.cos(a), (k === 1 ? 1 : -1) * L, r * Math.sin(a)]; g = 0.6 * (1 - f); }
      return [...turnY(turnZ(p, 0.55), T * 0.5), g, vis]; },
    (u, v, h) => { const a = u * TAU; let R, y, g = 0;   // flying saucer: a domed disc hovering and tilting, its rim lights running round
      if (v < 0.42) { const f = v / 0.42; R = f; y = -0.05 - 0.16 * (1 - f * f); }
      else if (v < 0.55) { const f = (v - 0.42) / 0.13; R = 1 + 0.05 * Math.sin(f * Math.PI) + h * 0.1; y = -0.05 + f * 0.1; g = 0.7 * Math.max(0, Math.cos(a * 10 - T * 2)) ** 6; }
      else if (v < 0.75) { const f = (v - 0.55) / 0.2; R = 1 - 0.62 * f; y = 0.05 + 0.15 * Math.sin(f * Math.PI / 2); }
      else { const f = (v - 0.75) / 0.25, ph = f * Math.PI / 2; R = 0.38 * Math.cos(ph) * (1 + h * 0.2); y = 0.2 + 0.3 * Math.sin(ph); }
      return [...tiltX([R * Math.cos(a), y + 0.06 * Math.sin(T * 1.1), R * Math.sin(a)], 0.12 * Math.sin(T * 0.45)), g]; },
    (u, v, h) => { const s = (u * 4) % 4, side = Math.floor(s), g = -1 + 2 * (s - side), xy = side === 0 ? [g, 1] : side === 1 ? [1, -g] : side === 2 ? [-g, -1] : [-1, g];   // bellows: a pleated square bellows, breathing in and out
      const pleat = Math.abs(2 * ((v * 9) % 1) - 1), w = (0.34 + 0.1 * pleat) * (1 + h * 0.3) * (v < 0.01 || v > 0.99 ? 0.15 : 1), y = (-0.85 + v * 1.7) * (0.85 + 0.15 * Math.sin(T * 1.1));
      return [xy[0] * w, y, xy[1] * w]; },
    (u, v, h) => { const y = -0.8 + v * 1.75, x = -0.55 + u * ((1 - v) * 1.15 + 0.04), gust = 0.75 + 0.25 * Math.sin(T * 0.5), bel = Math.sin(Math.PI * u);   // billowing sail: a sail on its mast, filling with the wind
      return [x, y, 0.38 * bel * (1 - v * 0.4) * gust + h * 0.22 * bel + 0.025 * Math.sin(T * 4 + v * 9) * u * u]; },
    (u, v, h) => { const a = u * TAU; let R, z;   // speaker: a loudspeaker's cone, pumping with the music
      if (v < 0.18) { const ph = (v / 0.18) * Math.PI / 2; R = 0.2 * Math.sin(ph); z = 0.22 - 0.1 * Math.cos(ph) - h * 0.2; }   // (its dust cap)
      else if (v < 0.72) { const f = (v - 0.18) / 0.54; R = 0.2 + f * 0.52; z = 0.22 * (1 - f) ** 1.2 - h * 0.2 * (1 - f * 0.7); }
      else if (v < 0.88) { const f = (v - 0.72) / 0.16; R = 0.72 + f * 0.14; z = -0.07 * Math.sin(f * Math.PI) - h * 0.05; }   // (its rubber surround)
      else { const f = (v - 0.88) / 0.12; R = 0.86 + f * 0.12; z = f * 0.06; }
      return [R * Math.cos(a), R * Math.sin(a), z]; },
    (u, v, h) => { const x = (v - 0.5) * 2.2, cz = 0.45 + 0.2 * Math.sin(T * 0.25), R0 = 0.33;   // scroll: a sheet half unrolled from its roll, the music along it
      if (u < 0.55) { const ph = (0.55 - u) / 0.55, th = ph * 5 * Math.PI, rho = R0 - 0.19 * ph; return [x, -0.55 + R0 - rho * Math.cos(th) + h * 0.05 * (1 - ph), cz + rho * Math.sin(th)]; }
      const f = (u - 0.55) / 0.45;
      return [x, -0.55 + h * 0.18 + 0.03 * Math.sin(f * 7 - T * 1.3), cz - f * 1.45]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [6, 6, 6, 6, 6, 6]), a = u * TAU, ang = (k * TAU) / 6, d = f * (0.55 + 0.13 * k), r = 0.065 + h * 0.05;   // wind chimes: six tubes hanging in a ring, each its own length, swinging
      const sw = 0.14 * Math.sin(T * 1.2 + k * 1.9), off = Math.sin(sw) * d;
      return [0.45 * Math.cos(ang) + r * Math.cos(a) + off * Math.cos(ang + 1.2), 0.75 - Math.cos(sw) * d, 0.45 * Math.sin(ang) + r * Math.sin(a) + off * Math.sin(ang + 1.2), 0, vis]; },
    (u, v, h) => { const s = 0.02 + v * 0.96, r = 0.13 * Math.sin(Math.PI * s) ** 0.35 * (1 + 0.1 * Math.cos(s * TAU * 10)) * (1 + h * 0.4);   // earthworm: ringed, wriggling along
      return tube(wormAt, s, u * TAU, r); },
    (u, v, h) => { const a = u * TAU + T * 0.6, m = v < 0.5 ? v * 2 : (1 - v) * 2, sg = v < 0.5 ? -1 : 1; let R, x;   // yo-yo: two discs on their axle, spinning, climbing and dropping
      if (m < 0.3) { const f = m / 0.3; R = f * 0.6; x = 0.34 + 0.04 * (1 - f * f); }
      else if (m < 0.6) { const f = (m - 0.3) / 0.3; R = 0.6 + 0.06 * Math.sin(f * Math.PI) + h * 0.12; x = 0.34 - f * 0.24; }
      else if (m < 0.9) { const f = (m - 0.6) / 0.3; R = 0.6 - f * 0.54; x = 0.1 - f * 0.06; }
      else { R = 0.06; x = 0.04 * (1 - (m - 0.9) / 0.1); }
      return [sg * x, 0.3 * Math.sin(T * 0.8) + R * Math.cos(a), R * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, corner = Math.abs(Math.cos(2 * a)) ** 8;   // pagoda: five tiers of upturned roofs, the music lifting their eaves
      if (v < 0.08) { const f = v / 0.08; return [0.03 * f * Math.cos(a), 0.98 - f * 0.18, 0.03 * f * Math.sin(a)]; }   // (its spire)
      const s = ((v - 0.08) / 0.92) * 5, k = Math.min(4, Math.floor(s)), f = s - k, rw = 0.16 + 0.07 * k, re = rw + 0.2 + 0.03 * k, ytop = 0.8 - k * 0.36, r0 = k === 0 ? 0.03 : rw - 0.04;
      let R, y;
      if (f < 0.55) { const g = f / 0.55; R = (r0 + (re - r0) * g) * (1 + 0.1 * corner * g); y = ytop - 0.14 * g ** 0.6 + (0.05 + 0.04 * corner + h * 0.08) * Math.max(0, (g - 0.75) / 0.25) ** 2; }
      else if (f < 0.65) { const g = (f - 0.55) / 0.1, re2 = re * (1 + 0.1 * corner); R = re2 - g * (re2 - rw); y = ytop - 0.14 - 0.02 * g; }
      else { const g = (f - 0.65) / 0.35; R = rw * (1 + h * 0.12); y = ytop - 0.16 - g * 0.2; }
      return [R * Math.cos(a), y, R * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, top = v < 0.5, rho = top ? v * 2 : (1 - v) * 2, ca = Math.cos(a), sa = Math.sin(a);   // manta ray: wide wings rippling as it glides
      const out = 0.42 + 0.68 * Math.abs(ca) ** 1.6 - 0.06 * (sa > 0 ? Math.exp(-ca * ca * 30) : 0), x = rho * out * ca, z = rho * out * sa * 0.95 - 0.15 * rho * ca * ca;
      const th = 0.13 * (1 - rho * rho) ** 0.7 * (1 + h * 0.6), flap = 0.32 * Math.sin(T * 1.1 - Math.abs(x) * 1.8) * Math.abs(x) ** 1.5 + h * 0.15 * rho;
      return [x, (top ? th : -th * 0.6) + flap, z]; },
    (u, v, h) => { const s = 0.02 + v * 0.96, th = Math.PI + (s - 0.5) * 4.6, b = u * TAU, r = 0.3 * Math.sin(Math.PI * s) ** 0.8 * (1 + h * 0.35);   // crescent moon: a horned moon, rocking
      const nx = Math.cos(th), ny = Math.sin(th), k = 0.58 + r * Math.cos(b);
      const p = turnZ([k * nx, k * ny, r * Math.sin(b) * 0.9], 0.12 * Math.sin(T * 0.4));
      return [p[0] + 0.15, p[1], p[2]]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [27, 9]), a = u * TAU, rope = Math.round(u * 48) % 6 === 0 ? 1 : 0, bob = 0.05 * Math.sin(T * 0.6);   // hot air balloon: its gored envelope swelling with the music, the basket hanging under on its ropes
      if (k === 0) { const b = f * (Math.PI - 0.15); let R, y;
        if (b < Math.PI / 2) { R = 0.62 * Math.sin(b); y = 0.35 + 0.62 * Math.cos(b); } else { const g = (b - Math.PI / 2) / (Math.PI / 2 - 0.15); R = 0.62 - 0.46 * g ** 1.3; y = 0.35 - 0.72 * g; }
        R *= (1 - 0.05 * (1 - Math.abs(Math.sin(a * 6)))) * (1 + h * 0.15);
        return [R * Math.cos(a), y + bob, R * Math.sin(a), 0, vis || (f >= 1 ? rope : 0)]; }
      const sq = sqDir(a), w = 0.13 * (1 + h * 0.2);
      return [sq[0] * w, -0.55 - f * 0.18 + bob, sq[1] * w, 0, vis || (f <= 0 ? rope : 0)]; },
    (u, v, h) => { const al = (u - 0.5) * Math.PI * (0.78 + 0.17 * Math.sin(T * 0.35)), r = 0.1 + v, fold = Math.abs(2 * ((u * 12) % 1) - 1) - 0.5;   // folding fan: a pleated fan opening and closing, the music over its folds
      return [r * Math.sin(al), -0.6 + r * Math.cos(al), fold * 0.14 * (0.3 + v) + h * 0.2 * v]; },
    (u, v, h) => { const a = u * TAU, b = 0.05 + v * (Math.PI - 0.1), p1 = (8 * a + 11 * b) / TAU, p2 = (13 * a - 11 * b) / TAU, sc = Math.min(p1 - Math.floor(p1), p2 - Math.floor(p2));   // pine cone: scales spiralling both ways round it, opening with the music
      const R = 0.5 * Math.sin(b) ** 0.85 * (1 - 0.25 * Math.cos(b)) * (1 + (0.22 + h * 0.3) * sc);
      return turnZ([R * Math.cos(a), 0.85 * Math.cos(b), R * Math.sin(a)], 0.08 * Math.sin(T * 0.5)); },
    ICEBERG,
    (u, v, h) => { const [k, f, vis] = rowPart(v, [14, 11, 11]); let p;   // satellite: a body with two long solar panels, turning slowly, the panels rippling with the music
      if (k === 0) { const a = u * TAU, R = f < 0.15 ? (0.24 * f) / 0.15 : f > 0.85 ? (0.24 * (1 - f)) / 0.15 : 0.24 * (1 + h * 0.15), y = f < 0.15 ? 0.32 : f > 0.85 ? -0.32 : 0.32 - ((f - 0.15) / 0.7) * 0.64;
        p = [R * Math.cos(a), y, R * Math.sin(a)]; }
      else { const b = f * TAU, tl = 0.3 * Math.sin(T * 0.25), py = 0.03 * Math.sin(b) + h * 0.07 * Math.sin(u * Math.PI), pz = 0.22 * Math.max(-1, Math.min(1, 1.4 * Math.cos(b)));
        p = [(k === 1 ? -1 : 1) * (0.3 + u * 0.85), py * Math.cos(tl) - pz * Math.sin(tl), py * Math.sin(tl) + pz * Math.cos(tl)]; }
      return [...turnY(p, T * 0.12), 0, vis]; },
    (u, v, h) => { const a = u * TAU, beam = Math.max(0, Math.cos(a - T * 0.9)) ** 10; let R, y, g = 0;   // lighthouse: a tapering tower, its gallery and lantern, the light turning
      if (v < 0.08) { const ph = (v / 0.08) * Math.PI / 2; R = 0.17 * Math.sin(ph); y = 0.86 + 0.12 * Math.cos(ph); }
      else if (v < 0.2) { R = 0.15; y = 0.86 - ((v - 0.08) / 0.12) * 0.16; g = 0.2 + 0.9 * beam; }
      else if (v < 0.23) { R = 0.15 + ((v - 0.2) / 0.03) * 0.12; y = 0.7; }
      else if (v < 0.26) { const f = (v - 0.23) / 0.03; R = 0.27 - f * 0.07; y = 0.7 - f * 0.06; }
      else if (v < 0.95) { const f = (v - 0.26) / 0.69; R = (0.2 + f * 0.13) * (1 + h * 0.12); y = 0.64 - f * 1.45; }
      else { const f = (v - 0.95) / 0.05; R = 0.33 + f * 0.09; y = -0.81 - f * 0.05; }
      return [R * Math.cos(a), y, R * Math.sin(a), g]; },
    (u, v, h) => { const s = 0.02 + v * 0.96, q = 2 * s - 1, b = u * TAU, sq = Math.sqrt(q * q + 0.015), px = 0.32 - 0.85 * sq, pz = 0.78 * q;   // boomerang: a bent wing, turning over as it flies
      const tx = (-1.7 * q) / sq, tz = 1.56, tl = Math.hypot(tx, tz), end = Math.sqrt(Math.max(0, 1 - q ** 8)), w = 0.15 * end * (1 + h * 0.4), th = 0.045 * end;
      const p = [px + (w * Math.cos(b) * tz) / tl, th * Math.sin(b) + 0.02 * Math.cos(b), pz - (w * Math.cos(b) * tx) / tl];
      return tiltX(turnY(p, T * 0.35), 0.45); },   // (slowly: it turned the picture faster than the spinning top)
    (u, v, h) => { const [k, f, vis] = rowPart(v, [9, 9, 9, 9]), L = TETRA[k], d = L[0], e1 = L[1], e2 = L[2], a = u * TAU, ca = Math.cos(a), sa = Math.sin(a);   // tetrapod: four stubby legs out from its middle, tumbling slowly
      const l = f * 0.78, r = 0.21 * (1 - 0.45 * f) * (f > 0.82 ? Math.sqrt(Math.max(0, 1 - ((f - 0.82) / 0.18) ** 2)) : 1) * (1 + h * 0.3);
      const p = [d[0] * l + r * (ca * e1[0] + sa * e2[0]), d[1] * l + r * (ca * e1[1] + sa * e2[1]), d[2] * l + r * (ca * e1[2] + sa * e2[2])];
      return [...turnY(tiltX(p, 0.3 * Math.sin(T * 0.2)), T * 0.15), 0, vis]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [18, 18]), sq = sqDir(u * TAU + Math.PI / 4), w = 0.28 * (1 + h * 0.25), y = k === 0 ? 0.62 - f * 0.5 : -0.12 - f * 0.5;   // box kite: two open boxes on their sticks, bobbing on the wind
      const stick = (k === 0 ? f >= 1 : f <= 0) && Math.abs(u * 4 - Math.round(u * 4)) < 0.01 ? 1 : 0;
      const p = turnZ([sq[0] * w, y, sq[1] * w], -0.5 + 0.1 * Math.sin(T * 0.5));
      return [p[0], p[1] + 0.08 * Math.sin(T * 0.7), p[2], 0, vis || stick]; },
  ].map((f) => SHAPES.push(f) - 1);
  for (const k of more3Ids) USUAL.push(k);
  // twenty more of the usual (2026-12-21, the user's: "the whole point was to add the variety of shapes that whitecap has"):
  // after watching WhiteCap for an hour and a half, the kinds of sound shapes it shows that Waves didn't have; all our own,
  // each drawn from the music's history (v: the newest row 0 .. the oldest 1; h: the music there). Some small and off to a
  // side, some in two or three copies a moment apart (their own bands of rows, rowPart), as WhiteCap's often are
  const more4Ids = [
    (u, v, h) => { const a = u * TAU, R = 0.82 + 0.06 * h;                                          // peak ring: the music standing up round a ring, falling away beneath it
      return [R * Math.cos(a), 0.45 - v * 0.95 + h * 0.55 * (1 - 0.5 * v), R * Math.sin(a)]; },
    (u, v, h) => { const p = [(u - 0.5) * 1.35, h * 0.42, (v - 0.5) * 1.35];                          // floating sheet: a small landscape hovering, tilted, off to one side
      const q = turnZ(tiltX(p, 0.55), 0.22 + 0.05 * Math.sin(T * 0.23));
      return [q[0] + 0.42, q[1] + 0.12 + 0.05 * Math.sin(T * 0.31), q[2]]; },
    (u, v, h) => { const f = (u - 0.5) * 2.3, R = 1.25 - h * 0.35;                                    // curved curtain: a wall of the music, curving round in front of you
      return [R * Math.sin(f), 0.8 - v * 1.6, 0.35 - R * Math.cos(f) + 0.9]; },
    (u, v, h) => { const a = u * TAU, cx = -1.05 + v * 2.1, cy = 0.28 * Math.sin(v * 4.2 + T * 0.3), cz = 0.35 * Math.cos(v * 3.1 + T * 0.2);   // ring trail: rings of the music strung along a lazy curve, the newest first
      const r = 0.1 + 0.34 * h * (1 - 0.4 * v);
      return [cx, cy + r * Math.cos(a), cz + r * Math.sin(a)]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [12, 12, 12]), a = u * TAU, R = (0.45 + k * 0.3) * (1 + h * 0.18), b = f * Math.PI * 0.5;   // nested domes: three shells one inside another, each a moment behind
      return [R * Math.cos(b) * Math.cos(a), -0.45 + R * Math.sin(b), R * Math.cos(b) * Math.sin(a), 0, vis]; },
    (u, v, h) => { const w = (u - 0.5) * 0.55, s = v * 5 + T * 0.15, c = Math.cos(v * 6.5 + T * 0.2), sn = Math.sin(v * 6.5 + T * 0.2);   // ribbon fold: one wide ribbon of the music folding through space
      const px = 0.95 * Math.sin(s), py = 0.5 * Math.cos(v * 3.3 + T * 0.1), pz = (v - 0.5) * 1.9, up = h * 0.3 * (1 - Math.abs(2 * u - 1));
      return [px + w * c, py + w * sn + up, pz]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [12, 12, 12]);                                       // triplets: three small landscapes side by side, each a moment behind the last
      return [(u - 0.5) * 0.72 + (k - 1) * 0.92, -0.12 + (k - 1) * 0.14 + h * 0.42, (f - 0.5) * 0.85, 0, vis]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [12, 12, 12]), y = 1 - f * 2, ph = f * TAU * 1.2 + k * TAU / 3 + T * 0.3;   // triple helix: three ribbons twisting round each other
      const r = 0.42 + (u - 0.5) * 0.3 * (1 + h * 0.9);
      return [r * Math.cos(ph), y, r * Math.sin(ph), 0, vis]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [12, 12, 12]), a = u * TAU, w = f * 8 + T * 0.9 + k * 2;   // twisters: three funnels rising, swaying, wide at the top
      const r = 0.06 + 0.26 * (1 - f) ** 2 + h * 0.12, cx = (k - 1) * 0.82 + 0.14 * Math.sin(w), cz = 0.14 * Math.cos(w);
      return [cx + r * Math.cos(a), 0.8 - f * 1.6, cz + r * Math.sin(a), 0, vis]; },
    (u, v, h) => { const x = (u - 0.5) * 2.2;                                                          // chevron: the landscape folded into a V
      return [x, -0.35 + Math.abs(x) * 0.65 + h * 0.38, (v - 0.5) * 1.3]; },
    (u, v, h) => { const ph = (u - 0.5) * 1.7, th = v * 0.95, R = 2.2 + h * 0.18;                       // horizon: the curve of a huge world's edge, the music on its skin
      return [R * Math.sin(ph), -2.45 + R * Math.cos(ph) * Math.cos(th), -R * Math.cos(ph) * Math.sin(th) + 0.5]; },
    (u, v, h) => { const a = u * TAU, r = 0.42 + h * 0.26;                                             // sound drum: an open drum of the music lying tilted, rolling slowly
      return turnY(turnZ([-0.95 + v * 1.9, r * Math.cos(a + T * 0.2), r * Math.sin(a + T * 0.2)], 0.45), 0.35); },
    (u, v, h) => { const x = u * 1.9 - 0.95, wave = 0.18 * Math.sin(u * 5 - T * 1.6 + v * 1.5) * (0.3 + u);   // billow: a sheet rippling like cloth in a breeze
      return [x, 0.62 - v * 1.25, wave + h * 0.3 * (0.4 + u)]; },
    (u, v, h) => { const a = u * TAU, R = 0.08 + v * 1.0, m = Math.sin(3 * a + T * 0.4) * Math.sin(R * Math.PI);   // drumhead: a round skin, ringing in a pattern, struck by the music in the middle
      return tiltX([R * Math.cos(a), 0.16 * m + h * 0.34 * (1 - 0.6 * v), R * Math.sin(a)], 0.25); },
    (u, v, h) => { const th = v * TAU * 2.4 + T * 0.1, r = 0.12 + v * 0.92 + (u - 0.5) * 0.15;        // spiral ribbon: a flat ribbon wound out from the middle, the music lifting it
      return [r * Math.cos(th), -0.15 + h * 0.36 + 0.1 * v, r * Math.sin(th)]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [18, 18]);                                           // crossed sheets: two landscapes cutting through each other in an X
      const p = turnZ([(u - 0.5) * 2, h * 0.34, (f - 0.5) * 1.6], k ? 0.5 : -0.5);
      return [p[0], p[1], p[2], 0, vis]; },
    (u, v, h) => { const a = u * Math.PI, R = 0.88 + h * 0.28;                                         // arcade: arch after arch of the music, going back
      return [R * Math.cos(a), R * Math.sin(a) - 0.45, -0.85 + v * 1.7]; },
    (u, v, h) => { const a = u * TAU, R = 0.5 + v * 0.55;                                              // annulus: a broad flat ring, tilted, turning, its inner edge the newest
      return turnY(tiltX([R * Math.cos(a), h * 0.28, R * Math.sin(a)], 0.85), T * 0.12); },
    (u, v, h) => turnY([(v - 0.5) * 2.6, -0.2 + h * 0.62, (u - 0.5) * 0.5], 0.62),                      // ridge: a long thin range of the music running across, corner to corner
    (u, v, h) => { const [k, f, vis] = rowPart(v, [12, 12, 12]);                                       // echo planes: three sheets one above another, each a moment behind
      return [(u - 0.5) * 2, 0.55 - k * 0.55 + h * 0.26, (f - 0.5) * 1.4, 0, vis]; },
  ].map((f) => SHAPES.push(f) - 1);
  for (const k of more4Ids) USUAL.push(k);
  // thirty more (2026-12-21, the user's: "whitecap has a lot more than 20 shapes"): WhiteCap's 91 are mostly the music's
  // history laid out in different ways (fields that flare, swing, fold, step or ripple; rings that burst, spiral, petal
  // or stack; tunnels, pipes and arcs; copies converging), so these are more of those ways, all our own
  const jit = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s) - 0.5; };   // (fixed per point: a pencil's wobble, never flickering)
  // (the flat ones tipped towards you, so a low camera sees their faces, not their edges: by their place in the list)
  const lean = (f, ang) => (u, v, h) => { const p = f(u, v, h), q = tiltX(p, ang); return p.length > 3 ? [q[0], q[1], q[2], p[3], p[4]] : q; };
  const LEAN5 = { 0: 0.4, 1: 0.35, 2: 0.35, 3: 0.4, 4: 0.4, 5: 0.4, 6: 0.35, 10: 0.5, 11: 0.5, 12: 0.25, 14: 0.45, 22: 0.55, 23: 0.4, 24: 0.55, 25: 0.35, 27: 0.4 };
  const more5Ids = [
    (u, v, h) => [(u - 0.5) * 2.4, -0.35 + h * 0.5 + 0.12 * Math.sin(u * 5 - T * 1.2 + v * 3) + 0.07 * Math.cos(u * 8.3 - T * 0.9 - v * 2.3), (v - 0.5) * 2.2],   // wavy field: the landscape riding two crossing swells
    (u, v, h) => [(u - 0.5) * (0.7 + 2.1 * v * v), -0.3 + h * 0.45 * (1 + v), -1 + v * 2],          // flared field: the music spreading wider as it goes back
    (u, v, h) => [(u - 0.5) * 2.4, -0.3 + h * 0.45 + 0.25 * Math.sin(v * TAU + T * 0.4), -1.1 + 2.2 * (Math.exp(v) - 1) / (Math.E - 1)],   // swing field: rushing away faster, swinging up and down
    (u, v, h) => { const c = Math.round(u * 48), r = Math.round(v * 35);                               // hand drawn: the landscape as if sketched, every line a little wobbly
      return [(u - 0.5) * 2.3 + 0.025 * jit(c, r), -0.3 + h * 0.5 + 0.025 * jit(r, c), (v - 0.5) * 2.1 + 0.025 * jit(c + 7, r)]; },
    (u, v, h) => [(u - 0.5) * 2.3, -0.35 + Math.round(h * 6) / 6 * 0.55, (v - 0.5) * 2.1],            // block steps: the music in terraces, level by level
    (u, v, h) => { const [k, f, vis] = rowPart(v, [18, 18]);                                           // mirror field: the landscape and its reflection running away from a middle line
      return [(u - 0.5) * 2.3, -0.3 + h * 0.45, (k ? 1 : -1) * (0.04 + f * 1.0), 0, vis]; },
    (u, v, h) => [(u - 0.5) * 2.4, -0.25 + 0.32 * Math.sin(Math.PI * u) * Math.cos(12.6 * (u - 0.5)) + h * 0.45, (v - 0.5) * 2],   // veil: a rippled veil drawn up in folds, the music on it
    (u, v, h) => [(u - 0.5) * 2.2, -0.75 + v * 1.15 + h * 0.4, -0.9 + v * 1.8],                       // ramp: the music climbing a slope away from you
    (u, v, h) => { const a = u * TAU, R = 0.15 + v * 0.9 + h * 0.2;                                    // time cone: rings of the music widening and rising as they age
      return [R * Math.cos(a), -0.6 + v * 1.05, R * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, R = 0.1 + v * 0.95 + h * 0.2;                                    // ring burst: flat rings bursting out, the music pushing their edges
      return tiltX([R * Math.cos(a), 0, R * Math.sin(a)], 0.55); },
    (u, v, h) => { const a = u * TAU + v * 4 + T * 0.25, R = 0.15 + v * 0.95;                          // whirlpool: the music swirling down into the middle
      return [R * Math.cos(a), -0.35 * (1 - v) ** 2 + h * 0.25, R * Math.sin(a)]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [9, 9, 9, 9]), a = (k + u) * Math.PI / 2, R = 0.15 + f * 0.9;   // quarter pools: a round pool in four quarters, each a moment behind the last
      return [R * Math.cos(a), -0.2 + h * 0.32, R * Math.sin(a), 0, vis]; },
    (u, v, h) => { const a = u * TAU, R = 0.08 + v * 1.0;                                              // ring modes: a round skin ringing in circles out from the middle
      return tiltX([R * Math.cos(a), 0.18 * Math.cos(R * Math.PI * 3 - T * 0.6) * (1 - R * 0.5) + h * 0.3 * (1 - 0.5 * v), R * Math.sin(a)], 0.3); },
    (u, v, h) => { const a = u * TAU + v * 0.5, s = a - Math.floor(a / (Math.PI / 3)) * (Math.PI / 3), R = (0.8 + h * 0.22) * Math.cos(Math.PI / 6) / Math.cos(s - Math.PI / 6);   // hex tunnel: six-sided rings of the music going back, slowly twisting
      return [R * Math.cos(a), R * Math.sin(a), -1 + v * 2]; },
    (u, v, h) => { const a = u * Math.PI, R = 0.25 + v * 0.9;                                          // amphitheatre: half rings stepping out and up around a stage
      return [R * Math.cos(a), -0.45 + v * 0.35 + h * 0.4 * (1 - 0.5 * v), 0.35 - R * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, R = 0.22 + h * 0.5;                                              // sound column: rings stacked up a column, each as wide as the music
      return [R * Math.cos(a), 0.9 - v * 1.8, R * Math.sin(a)]; },
    (u, v, h) => { const a = Math.PI + u * Math.PI, R = 0.85 - h * 0.25;                               // half pipe: a channel of the music running away, its walls pushed in
      return [R * Math.cos(a), R * Math.sin(a) + 0.3, -1 + v * 2]; },
    (u, v, h) => { const a = Math.PI / 2 + (u - 0.5) * Math.PI * 0.9, R = 0.75 + h * 0.45 * (1 - 0.6 * v);   // crest: an arc with the music spiking out of it, echoes behind
      return [R * Math.cos(a), R * Math.sin(a) - 0.55, (v - 0.5) * 0.9]; },
    (u, v, h) => { const a = u * Math.PI + v * Math.PI * 1.5 + T * 0.2, R = 0.75 + h * 0.3;           // rotating arcs: half rings, each turned on from the last, going down
      return [R * Math.cos(a), 0.5 - v * 1.0, R * Math.sin(a)]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [18, 18]), a = u * TAU, R = 0.6 + h * 0.22;          // twin circles: two rings overlapping, one a moment behind the other
      return [(k ? 0.33 : -0.33) + R * Math.cos(a), R * Math.sin(a), (f - 0.5) * 0.8, 0, vis]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [9, 9, 9, 9]), sx = k & 1 ? 1 : -1, sy = k & 2 ? 1 : -1, g = 1 - f;   // four into one: four small sheets coming in from the corners to meet
      return [sx * 0.75 * g + (u - 0.5) * 0.6, sy * 0.45 * g + h * 0.25, -0.8 + f * 1.6, 0, vis]; },
    (u, v, h) => turnZ([(u - 0.5) * 2, h * 0.35, (v - 0.5) * 2.2], v * Math.PI * 0.8 + 0.3 * Math.sin(T * 0.1)),   // twisted sheet: the landscape twisting round as it goes back
    (u, v, h) => { const a = u * TAU, s = 0.3 + v * 0.8, d = 1 + Math.sin(a) ** 2;                     // figure eight: figure-of-eight rings of the music, growing as they age
      return [1.4 * s * Math.cos(a) / d, h * 0.3 * (1 - 0.5 * v) - 0.1, 1.4 * s * Math.sin(a) * Math.cos(a) / d]; },
    (u, v, h) => [(u - 0.5) * 2.6 + 0.25 * Math.sin(v * 3 + T * 0.3), -0.4 + 0.08 * Math.sin(T * 1.2 + v * 8) + h * 0.3 + 0.05 * Math.sin(u * 20 + v * 6), -1.2 + v * 2.4],   // molten river: a broad flow winding towards you
    (u, v, h) => { const a = u * TAU, R = (0.25 + v * 0.75) * (1 + 0.3 * Math.cos(3 * a + v * 2));    // trefoil rings: three-lobed rings, turning a little as they spread
      return [R * Math.cos(a), h * 0.3 - 0.1, R * Math.sin(a)]; },
    (u, v, h) => [(u - 0.5) * 2.4, 0.4 * (2 * Math.abs(u - 0.5)) ** 2 - 0.1 - h * 0.35, (v - 0.5) * 2],   // echo valley: a valley, the music digging down into it
    (u, v, h) => { const a = u * TAU, R = (0.2 + v * 0.85) * (1 + 0.28 * Math.cos(5 * a));            // five petals: a five-petalled bowl opening out
      return [R * Math.cos(a), -0.4 + v * 0.6 + h * 0.25, R * Math.sin(a)]; },
    (u, v, h) => { const w = (u * 4) % 2;                                                              // zigzag field: the landscape folded up and down like a paper fan
      return [(u - 0.5) * 2.4, -0.4 + 0.28 * Math.abs(w - 1) + h * 0.4, (v - 0.5) * 2]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [18, 18]), a = u * TAU, R = 0.68 + f * 0.25 + h * 0.15;   // crossed rings: two broad rings through each other, turning
      const p = k ? [0, R * Math.sin(a), R * Math.cos(a)] : [R * Math.cos(a), R * Math.sin(a), 0];
      return [...turnY(p, T * 0.15), 0, vis]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [18, 18]);                                           // corridor walls: two walls of the music either side, going back
      return [(k ? 1 : -1) * (0.9 - h * 0.3), (u - 0.5) * 1.4, -1 + f * 2, 0, vis]; },
  ].map((f, i) => SHAPES.push(LEAN5[i] ? lean(f, LEAN5[i]) : f) - 1);
  for (const k of more5Ids) USUAL.push(k);
  // thirty more again (2026-12-21, the user's: "keep adding"): more ways to lay the music's history out, after WhiteCap's
  // variety (lattices, pleats, steps, saddles, hoops, stars, lenses, fans, prisms, orbits, meridians, ladders), all our own
  const tri = (x) => 1 - 4 * Math.abs(x - Math.floor(x + 0.5));                                       // (a triangle wave, -1 .. 1)
  const LEAN6 = { 0: 0.35, 4: 0.45, 5: 0.35, 7: 0.3, 15: 0.5, 16: 0.3, 18: 0.5, 22: 0.35, 23: 0.5, 25: 0.3, 26: 0.3 };
  const more6Ids = [
    (u, v, h) => { const x = (u - 0.5) * 2.3, z = (v - 0.5) * 2.1;                                     // sine lattice: two sets of waves crossing under the music
      return [x, -0.3 + 0.14 * Math.sin(x * 4 + T * 0.8) * Math.sin(z * 4 - T * 0.6) + h * 0.38, z]; },
    (u, v, h) => { const a = u * TAU, R = 0.55 + h * 0.25;                                             // leaning rings: rings fanned round like a gyroscope's, each tipped on from the last
      return turnY(tiltX([R * Math.cos(a), 0, R * Math.sin(a)], v * 1.4 - 0.7), T * 0.1); },
    (u, v, h) => { const a = u * TAU + v * 3 + T * 0.2, R = (0.08 + 0.55 * v + h * 0.15) * (1 + 0.2 * Math.cos(4 * a));   // spire: a fluted spire twisting up to its point
      return [R * Math.cos(a), 0.9 - v * 1.7, R * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, R = 0.15 + v * 0.85 + h * 0.12;                                  // edge disc: a disc of the music standing on its edge, rocking to and fro (never quite side-on)
      return turnY([R * Math.cos(a), R * Math.sin(a), h * 0.15], 0.6 * Math.sin(T * 0.25)); },
    (u, v, h) => { const a = v * TAU + T * 0.1, R = 0.85 + (u - 0.5) * 0.35;                          // wavy hoop: a flat ribbon hoop rippling up and down, the music lifting it
      return [R * Math.cos(a), 0.15 * Math.sin(4 * a + T * 0.3) + h * 0.22, R * Math.sin(a)]; },
    (u, v, h) => [(u - 0.5) * 2.3, -0.3 + 0.15 * ((v * 8) % 1) + h * 0.38, (v - 0.5) * 2.1],          // pleats: the landscape pleated in sharp folds going back
    (u, v, h) => [(u - 0.5) * 2.2, -0.5 + Math.floor(v * 6) / 6 * 0.8 + h * 0.35, -1 + v * 2],          // steps back: the music climbing a staircase away from you
    (u, v, h) => [(u - 0.5) * 2.2, -0.4 + 0.55 * (1 - Math.max(Math.abs(2 * u - 1), Math.abs(2 * v - 1))) + h * 0.3, (v - 0.5) * 2.2],   // peak field: the landscape over a four-sided peak
    (u, v, h) => { const a = u * TAU, R = 0.85 - v * 0.4;                                              // saddle ring: rings bent like a saddle's edge, shrinking as they age
      return [R * Math.cos(a), 0.28 * Math.cos(2 * a) + h * 0.3 - v * 0.2, R * Math.sin(a)]; },
    (u, v, h) => { const b = 0.1 + v * (Math.PI - 0.2), a = u * TAU + T * (0.1 + 0.3 * Math.sin(v * 6)), R = 0.75 + h * 0.15;   // banded globe: a globe in bands, each turning at its own speed
      return [R * Math.sin(b) * Math.cos(a), R * Math.cos(b), R * Math.sin(b) * Math.sin(a)]; },
    (u, v, h) => { const g = v * TAU * 1.2 + T * 0.3, w = (u - 0.5) * 1.0 * (1 + h * 0.4);             // corkscrew: one wide ribbon twisting down, the music widening it
      return [w * Math.cos(g), 0.9 - v * 1.8, w * Math.sin(g)]; },
    (u, v, h) => { const t = v * TAU, d = 1 + Math.sin(t) ** 2, r = 0.08 + h * 0.12, b = u * TAU;      // infinity loop: a tube of the music round a figure of eight
      return [0.95 * Math.cos(t) / d + r * Math.cos(b) * Math.cos(t), 0.15 * Math.sin(2 * t) + r * Math.sin(b), 0.95 * Math.sin(t) * Math.cos(t) / d + r * Math.cos(b) * Math.sin(t)]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [18, 18]), a = u * TAU, r = 0.85 * f;                 // lens: two shallow domes back to back, tipped, turning
      const p = [r * Math.cos(a), (k ? 1 : -1) * 0.3 * (1 - f * f) * (1 + h * 0.6), r * Math.sin(a)];
      return [...turnY(tiltX(p, 0.5), T * 0.2), 0, vis]; },
    (u, v, h) => { const ph = (v - 0.5) * Math.PI * 0.9, r = 0.1 + u * 1.0;                            // blade fan: blades of the music fanning out from a point below
      return [r * Math.sin(ph), -0.6 + r * Math.cos(ph), h * 0.25]; },
    (u, v, h) => { const a = u * TAU + v * 0.4, s = a - Math.floor(a / (TAU / 3)) * (TAU / 3) - Math.PI / 3, R = (0.85 + h * 0.2) * Math.cos(Math.PI / 3) / Math.cos(s);   // tri tunnel: three-sided rings going back, twisting
      return [R * Math.cos(a), R * Math.sin(a), -1 + v * 2]; },
    (u, v, h) => { const a = u * TAU, s = a - Math.floor(a / (Math.PI / 4)) * (Math.PI / 4) - Math.PI / 8, R = (0.15 + v * 0.9) * Math.cos(Math.PI / 8) / Math.cos(s);   // octagon burst: eight-sided rings bursting out
      return [R * Math.cos(a), h * 0.3 * (1 - 0.5 * v), R * Math.sin(a)]; },
    (u, v, h) => { const c = u * 16, fr = c - Math.floor(c);                                           // bar field: the landscape as rows of standing bars
      return [((Math.floor(c) + 0.5) / 16) * 2.2 - 1.1 + (fr - 0.5) * 0.08, -0.3 + (fr > 0.25 && fr < 0.75 ? h * 0.6 : 0), (v - 0.5) * 2]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [12, 12, 12]), a = u * TAU, R = 0.7 + f * 0.15 + h * 0.15;   // orbit rings: three rings round a middle, each tipped its own way
      return [...turnY(turnZ(tiltX([R * Math.cos(a), 0, R * Math.sin(a)], 1.2), k * Math.PI / 3), T * 0.2), 0, vis]; },
    (u, v, h) => { const a = u * TAU, R = (0.2 + v * 0.85) * (1 + 0.3 * tri(5 * a / TAU));            // star rings: five-pointed rings spreading out, the music lifting them
      return [R * Math.cos(a), h * 0.3 * (1 - 0.5 * v), R * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, R = 0.9 - v * 0.45 + h * 0.25;                                   // ring funnel: standing rings of the music getting smaller as they go back
      return [R * Math.cos(a), R * Math.sin(a), -0.6 + v * 1.2]; },
    (u, v, h) => { const a = u * TAU, b = (1 - v) * Math.PI / 2, R = 0.85 * (1 + 0.08 * Math.cos(12 * a)) * (1 + h * 0.15);   // ribbed dome: a dome with ribs, the music swelling it
      return [R * Math.sin(b) * Math.cos(a), -0.4 + R * Math.cos(b), R * Math.sin(b) * Math.sin(a)]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [18, 18]);                                           // floor and ceiling: the music on the floor and hanging from the ceiling
      return [(u - 0.5) * 2.2, k ? 0.55 - h * 0.3 : -0.55 + h * 0.3, (f - 0.5) * 2, 0, vis]; },
    (u, v, h) => [(u - v) * 1.6, -0.3 + h * 0.4, (u + v - 1) * 1.6],                                  // diamond field: the landscape turned corner-on
    (u, v, h) => { const R = 0.1 + u * 1.0, a = u * TAU * 0.8 + v * TAU + T * 0.15;                   // spiral arms: arms of the music curling out, turning round as they age
      return [R * Math.cos(a), h * 0.3, R * Math.sin(a)]; },
    (u, v, h) => [(u - 0.5) * 2.2, -0.5 + 0.55 * Math.sin(Math.PI * v) + h * 0.35, -1 + v * 2],      // arched field: the landscape arching over a hill
    (u, v, h) => turnZ([(u - 0.5) * 2.2, -0.2 + h * 0.4, (v - 0.5) * 2], 0.35 * Math.sin(T * 0.25)),   // tilting field: the landscape rocking slowly side to side
    (u, v, h) => { const [k, f, vis] = rowPart(v, [18, 18]);                                           // cross field: two landscapes crossing at right angles, one a moment behind
      return [...turnY([(u - 0.5) * 2, -0.2 + h * 0.35, (f - 0.5) * 2], k * Math.PI / 2), 0, vis]; },
    (u, v, h) => { const a = u * TAU, R = 0.75 + h * 0.25;                                             // meridians: upright rings round a globe, each turned on from the last
      return turnY([R * Math.cos(a), R * Math.sin(a), 0], v * Math.PI + T * 0.1); },
    (u, v, h) => [0.6 * tri(v * 2), 0.9 - v * 1.8, (u - 0.5) * 0.7 + h * 0.2],                         // cascade: a ribbon of the music tumbling down in zigzags
    (u, v, h) => { const [k, f, vis] = rowPart(v, [6, 6, 6, 6, 6, 6]), a = u * TAU, R = 0.4 + f * 0.2 + h * 0.2;   // ring ladder: six rings one above another, each a moment behind
      return [R * Math.cos(a), 0.75 - k * 0.3, R * Math.sin(a), 0, vis]; },
  ].map((f, i) => SHAPES.push(LEAN6[i] ? lean(f, LEAN6[i]) : f) - 1);
  for (const k of more6Ids) USUAL.push(k);
  // and thirty more (2026-12-21, the user's: "another 30"): ripples, hills, wedges, fans, corners, dishes, turning
  // polygons, roses, cones, spirals, towers, fanned and paired planes, interference, swirls, a rope, an egg crate, tiers
  const LEAN7 = { 0: 0.35, 1: 0.3, 2: 0.3, 3: 0.45, 6: 0.35, 7: 1.0, 8: 1.0, 10: 0.8, 11: 0.5, 13: 0.8, 14: 0.35, 15: 0.8, 22: 0.35, 23: 0.35, 24: 0.45, 25: 0.8, 26: 0.35, 28: 0.4, 29: 0.3 };
  const more7Ids = [
    (u, v, h) => { const x = (u - 0.5) * 2.2, z = (v - 0.5) * 2.2, d = Math.hypot(x, z);              // pebble drop: rings spreading over the landscape as from a stone dropped in
      return [x, -0.3 + 0.1 * Math.sin(d * 10 - T * 2) * (1 - d * 0.4) + h * 0.35, z]; },
    (u, v, h) => { const x = (u - 0.5) * 2.2, z = (v - 0.5) * 2.2;                                     // twin hills: the landscape over two rounded hills
      return [x, -0.4 + 0.5 * Math.exp(-((x + 0.5) ** 2 + z * z) * 4) + 0.45 * Math.exp(-((x - 0.55) ** 2 + (z + 0.2) ** 2) * 4) + h * 0.3, z]; },
    (u, v, h) => [(u - 0.5) * 2.2 * (1 - v * 0.85), -0.3 + h * 0.45, -1 + v * 2],                     // wedge: the landscape narrowing to a point as it goes back
    (u, v, h) => { const a = Math.PI / 2 + (u - 0.5) * TAU / 3, R = 0.25 + v * 1.25;                   // fan field: the music spread in a fan, opening away from you
      return [R * Math.cos(a), -0.35 + h * 0.4, 0.85 - R * Math.sin(a)]; },
    (u, v, h) => { const s = (u - 0.5) * 2, y = 0.8 - v * 1.6;                                        // corner walls: two walls of the music meeting in a corner
      return turnY(s < 0 ? [s * 0.9, y, -h * 0.3] : [-h * 0.3, y, s * 0.9], -Math.PI / 4); },
    (u, v, h) => { const a = u * TAU, R = 0.15 + v * 0.95;                                             // tent: rings spreading down and out from a peak
      return [R * Math.cos(a), 0.55 - v * 0.9 + h * 0.25, R * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, R = v * 1.0;                                                     // dish: a round dish of the music, tipped towards you
      return [R * Math.cos(a), -0.5 + 0.55 * R * R + h * 0.25 * (1 - R * 0.5), R * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, s = 0.3 + v * 0.75;                                              // ellipse spin: ovals of the music, each turned on from the last, like a spirograph
      return turnY([s * 1.3 * Math.cos(a), h * 0.25, s * 0.6 * Math.sin(a)], v * Math.PI + T * 0.15); },
    (u, v, h) => { const q = sqDir(u * TAU), s = 0.2 + v * 0.85;                                       // turning squares: squares spreading out, each turned a little more
      return turnY([q[0] * s, h * 0.25 * (1 - 0.5 * v), q[1] * s], v * 1.2 + T * 0.1); },
    (u, v, h) => { const a = u * TAU + v * 0.6, g = TAU / 5, s = a - Math.floor(a / g) * g - g / 2, R = (0.8 + h * 0.2) * Math.cos(g / 2) / Math.cos(s);   // pentagon tunnel: five-sided rings going back, twisting
      return [R * Math.cos(a), R * Math.sin(a), -1 + v * 2]; },
    (u, v, h) => { const a = u * TAU, R = (0.25 + v * 0.75) * (0.4 + 0.6 * Math.abs(Math.cos(2 * a)));   // rose rings: four-petalled rings opening out
      return [R * Math.cos(a), h * 0.3, R * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, R = (0.2 + v * 0.85) * (1 + 0.12 * ((u * 12) % 1));              // sawtooth rings: rings with saw-toothed edges, sinking as they spread
      return [R * Math.cos(a), h * 0.3 - v * 0.15, R * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, R = 0.15 + v * 0.7 + 0.08 * Math.sin(6 * a + T * 0.5) + h * 0.2;   // wavy cone: a cone opening downwards, its rings rippling round
      return [R * Math.cos(a), 0.8 - v * 1.6, R * Math.sin(a)]; },
    (u, v, h) => { const k = u < 0.5 ? 0 : 1, f = k ? (u - 0.5) * 2 : u * 2, a = f * TAU * 1.2 + k * Math.PI + v * 1.2 + T * 0.12, R = 0.1 + f * 0.9;   // twin spiral: two arms winding out from the middle, older ones turned on
      return [R * Math.cos(a), h * 0.3 - v * 0.15, R * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, R = 0.1 + v * 1.0;                                               // ring ridge: a round ridge, the music running over it
      return [R * Math.cos(a), -0.3 + 0.45 * Math.exp(-(((R - 0.6) / 0.18) ** 2)) + h * 0.25, R * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU * 0.75 + v * 2, R = 0.3 + v * 0.7;                                // open rings: rings with a gap, each turned on from the last
      return [R * Math.cos(a), h * 0.3, R * Math.sin(a)]; },
    (u, v, h) => { const q = sqDir(u * TAU + v * 1.5 + T * 0.1), s = 0.45 * (1 - v * 0.3) + h * 0.15;   // square tower: a square tower twisting up, the music swelling it
      return [q[0] * s, 0.9 - v * 1.8, q[1] * s]; },
    (u, v, h) => { const a = u * TAU + v * 0.8, g = TAU / 3, s = a - Math.floor(a / g) * g - g / 2, R = (0.5 + h * 0.25) * Math.cos(g / 2) / Math.cos(s);   // tri column: a three-sided column, twisting
      return [R * Math.cos(a), 0.9 - v * 1.8, R * Math.sin(a)]; },
    (u, v, h) => [(u - 0.5) * 2.2, 0.8 - v * 1.6, 0.3 * tri(v * 4) + h * 0.3],                        // accordion: a wall of the music folded back and forth
    (u, v, h) => { const [k, f, vis] = rowPart(v, [9, 9, 9, 9]);                                       // fanned planes: four sheets fanned open like pages, each a moment behind
      return [...tiltX([(u - 0.5) * 2, h * 0.3, (f - 0.5) * 1.4], (k - 1.5) * 0.45), 0, vis]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [18, 18]), a = u * TAU, R = 0.15 + f * 0.75;         // twin discs: two tipped discs side by side, turning opposite ways
      const p = turnY(tiltX([R * Math.cos(a), h * 0.2, R * Math.sin(a)], 0.9), k ? T * 0.2 : -T * 0.2);
      return [p[0] + (k ? 0.5 : -0.5), p[1], p[2], 0, vis]; },
    (u, v, h) => { const a = u * TAU, R = 0.45 + h * 0.25;                                             // leaning stack: rings stacked up, the stack leaning over
      return [0.5 * v * v - 0.2 + R * Math.cos(a), 0.9 - v * 1.8, R * Math.sin(a)]; },
    (u, v, h) => { const x = (u - 0.5) * 2.2, z = (v - 0.5) * 2.2;                                     // interference: two sets of ripples crossing over the landscape
      return [x, -0.3 + 0.08 * (Math.sin(Math.hypot(x + 0.5, z) * 12 - T * 2) + Math.sin(Math.hypot(x - 0.5, z) * 12 - T * 2)) + h * 0.35, z]; },
    (u, v, h) => { const x = (u - 0.5) * 2.2, z = (v - 0.5) * 2.2, r = Math.hypot(x, z), g = 1.2 * (1 - r / 1.6) + T * 0.1, c = Math.cos(g), s = Math.sin(g);   // swirl: the landscape swirled round its middle
      return [x * c - z * s, -0.3 + h * 0.4, x * s + z * c]; },
    (u, v, h) => { const a = v * TAU, b = u * TAU + a * 3 + T * 0.4, r = 0.085 + h * 0.08, R = 0.8;    // rope ring: a twisted rope of the music in a ring
      return [(R + r * Math.cos(b)) * Math.cos(a), r * Math.sin(b), (R + r * Math.cos(b)) * Math.sin(a)]; },
    (u, v, h) => { const th = u * TAU * 2.2 + v * 1.2 + T * 0.1, r = 0.08 * Math.exp(u * TAU * 2.2 * 0.18);   // log spiral: a spiral winding out wider and wider, like a shell's, older ones turned on
      return [r * Math.cos(th), h * 0.3 - v * 0.15, r * Math.sin(th)]; },
    (u, v, h) => { const x = (u - 0.5) * 2.2, z = (v - 0.5) * 2.2;                                     // egg crate: the landscape over rows of bumps and hollows
      return [x, -0.3 + 0.12 * Math.cos(x * 6) * Math.cos(z * 6) + h * 0.35, z]; },
    (u, v, h) => { const x = (u - 0.5) * 2.2, y = 0.8 - v * 1.6;                                      // ripple wall: a wall of the music with rings rippling out over it
      return [x, y, 0.08 * Math.sin(Math.hypot(x, y) * 10 - T * 2) + h * 0.3]; },
    (u, v, h) => { const a = u * TAU, R = 0.1 + v * 1.0;                                               // spiral ripples: four spiral ripples turning over a round pool
      return [R * Math.cos(a), 0.15 * Math.cos(4 * a + R * 4 - T) + h * 0.3, R * Math.sin(a)]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [12, 12, 12]), a = u * TAU, R = 0.35 + f * 0.45;     // ring tiers: three broad rings one above another, each a moment behind
      return [R * Math.cos(a), 0.5 - k * 0.5 + h * 0.2, R * Math.sin(a), 0, vis]; },
  ].map((f, i) => SHAPES.push(LEAN7[i] ? lean(f, LEAN7[i]) : f) - 1);
  for (const k of more7Ids) USUAL.push(k);
  // thirty more still (2026-12-21, the user's: "add more"): crowns, cups, boxes, puffs, beads, tubes, bowls, stars, cones,
  // squares, canopies, pinwheels, tiles, orbits, scope curves, saddles, falls, columns and chains, all our own
  const LEAN8 = { 0: 0.6, 4: 0.4, 8: 0.9, 12: 1.1, 13: 1.2, 14: 0.4, 15: 0.9, 16: 0.35, 17: 0.9, 19: 0.4, 22: 0.3, 25: 0.5, 28: 0.5 };
  const more8Ids = [
    (u, v, h) => { const a = u * TAU, R = 0.35 + v * 0.55;                                             // spiky crown: rings flaring up and out, the music standing up as spikes
      return [R * Math.cos(a), -0.45 + v * 0.5 + h * 0.95 * (1 - v * 0.4), R * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, R = 0.75;                                                        // spiked band: one round band, the music standing up from its rim, the older below
      return turnY([R * Math.cos(a), 0.3 - v * 0.6 + h * 0.4 * (1 - v), R * Math.sin(a)], T * 0.1); },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [12, 12, 12]), a = u * TAU, R = 0.22 + h * 0.1, c = (k - 1) * 0.75;   // three cups: three little cups of the music in a row, each a moment behind
      return [c + R * Math.cos(a) * (0.6 + f * 0.4), 0.35 - f * 0.6, R * Math.sin(a) * (0.6 + f * 0.4), 0, vis]; },
    (u, v, h) => { const q = sqDir(u * TAU + Math.PI / 4), s = 0.6 + h * 0.15;                         // open box: a square box with no lid or floor, turning
      return turnY([q[0] * s, 0.55 - v * 1.1, q[1] * s], T * 0.15); },
    (u, v, h) => { const b = 0.15 + v * (Math.PI - 0.3), a = u * TAU, R = 0.65 + h * 0.3 + 0.06 * Math.sin(5 * a + 3 * b + T);   // puff: a squashed, puffy cloud the music swells
      return [1.3 * R * Math.sin(b) * Math.cos(a), 0.6 * R * Math.cos(b), R * Math.sin(b) * Math.sin(a)]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [6, 6, 6, 6, 6, 6]), a = u * TAU, R = (0.12 + 0.2 * Math.sin(Math.PI * (k + 0.5) / 6)) * (1 + h * 0.6), x = -1 + (k + 0.5) / 3;   // bead string: rings strung along a line, big in the middle, each a moment behind
      return [...turnZ([x, R * Math.cos(a), R * Math.sin(a) + f * 0.05], 0.35), 0, vis]; },
    (u, v, h) => { const a = u * TAU, R = 0.35 + h * 0.15;                                             // leaning tube: a round tube leaning over, rings of the music going along it
      return turnZ(tiltX([R * Math.cos(a), 0.95 - v * 1.9, R * Math.sin(a)], 0.4), 0.6); },
    (u, v, h) => { const a = u * TAU, b = v * Math.PI / 2, R = 0.95 * (1 + 0.1 * Math.cos(10 * a) * v) * (1 + h * 0.12);   // scalloped bowl: a deep bowl, its rim scalloped
      return [R * Math.sin(b) * Math.cos(a), -0.2 - 0.75 * Math.cos(b) + 0.55, R * Math.sin(b) * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, R = (0.15 + v * 0.9) * (0.35 + 0.65 * Math.abs(Math.cos(3 * a)) ** 3) + h * 0.15;   // spike star: six thin spikes reaching out, the music lengthening them
      return [R * Math.cos(a), h * 0.2, R * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, y = 0.9 - v * 1.8, R = 0.2 + 0.45 * Math.abs(y) + h * 0.15;     // pinched column: a column pinched in at its middle
      return [R * Math.cos(a), y, R * Math.sin(a)]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [18, 18]), a = u * TAU, R = 0.05 + f * 0.75 + h * 0.15;   // double cone: two cones point to point, one a moment behind
      return [...turnY([R * Math.cos(a), k ? f * 0.8 : -f * 0.8, R * Math.sin(a)], T * 0.1), 0, vis]; },
    (u, v, h) => { const a = u * TAU, R = 0.45 + 0.08 * Math.sin(v * 14 - T * 2) + h * 0.15;          // ripple tube: a tube going back, ripples running along it
      return [R * Math.cos(a), R * Math.sin(a), -1 + v * 2]; },
    (u, v, h) => { const a = u * TAU, R = (0.2 + v * 0.8) * (0.72 + 0.28 * Math.cos(5 * a)) + 0.05;   // starfish: five soft arms reaching out
      return [R * Math.cos(a), h * 0.3 * (1 - v * 0.5), R * Math.sin(a)]; },
    (u, v, h) => { const q = sqDir(u * TAU), s = 0.15 + v * 0.9;                                       // nested squares: squares spreading out, the music lifting them
      return [q[0] * s, h * 0.3 * (1 - v * 0.5), q[1] * s]; },
    (u, v, h) => { const a = u * TAU, R = 0.2 + v * 0.95;                                              // canopy: a soft canopy drooping between six poles
      return [R * Math.cos(a), 0.4 - 0.35 * R * R * (0.7 + 0.3 * Math.cos(6 * a)) + h * 0.25, R * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, R = 0.15 + v * 0.9, w = ((u * 6) % 1);                          // pinwheel: six vanes curling round, the music lifting their edges
      return turnY([R * Math.cos(a + R * 0.8), w * 0.25 * R + h * 0.25, R * Math.sin(a + R * 0.8)], T * 0.25); },
    (u, v, h) => { const c = Math.floor(u * 7), r = Math.floor(v * 6), fu = u * 7 - c, fv = v * 6 - r, g = fu > 0.1 && fu < 0.9 && fv > 0.1 && fv < 0.9;   // tile field: the landscape broken into tiles, each lifted on its own
      return [(u - 0.5) * 2.3, -0.3 + (g ? h * 0.45 + 0.05 * Math.sin(c * 1.7 + r * 2.3 + T) : -0.05), (v - 0.5) * 2.1]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [9, 9, 9, 9]), a = u * TAU, R = 0.1 + f * 0.3, o = k * TAU / 4 + T * 0.25;   // orbiting discs: four discs going round a middle
      return [0.65 * Math.cos(o) + R * Math.cos(a), h * 0.25 + 0.15 * Math.sin(o * 2), 0.65 * Math.sin(o) + R * Math.sin(a), 0, vis]; },
    (u, v, h) => { const t = u * TAU, s = 0.25 + v * 0.75;                                             // lissajous: scope curves, three across to two up, spreading as they age
      return [s * 0.95 * Math.sin(3 * t + T * 0.2), s * 0.65 * Math.sin(2 * t), h * 0.3 - v * 0.2]; },
    (u, v, h) => { const x = (u - 0.5) * 2, z = (v - 0.5) * 2;                                         // pringle: the landscape bent into a saddle, up at two sides, down at the others
      return turnY([x, -0.2 + 0.4 * (x * x - z * z) + h * 0.35, z], T * 0.1); },
    (u, v, h) => { const x = (u - 0.5) * 2.2, y = 0.9 - v * 1.8;                                      // sheet fall: a sheet of the music falling over a ledge and down
      return y > 0.4 ? [x, 0.4 + h * 0.3, -0.5 - (y - 0.4) * 2] : [x, y + h * 0.15, -0.5 + 0.35 * (1 - Math.cos((0.4 - y) * 1.2))]; },
    (u, v, h) => { const a = Math.PI * u, R = 0.75 + h * 0.25;                                         // half cylinder: a half pipe of the music arched over you, going back
      return [-R * Math.cos(a), -0.4 + R * Math.sin(a), -1 + v * 2]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [12, 12, 12]), a = u * TAU, b = f * Math.PI / 2, R = 0.55 - k * 0.1;   // bowl stack: three bowls stacked inside one another
      return [R * Math.sin(b) * Math.cos(a) * (1 + h * 0.3), 0.45 - k * 0.35 - R * Math.cos(b) * 0.6, R * Math.sin(b) * Math.sin(a) * (1 + h * 0.3), 0, vis]; },
    (u, v, h) => { const a = u * TAU, R = (0.4 + h * 0.15) * (1 + 0.1 * Math.abs(Math.sin(8 * a)));     // fluted column: a column with deep flutes, turning
      return turnY([R * Math.cos(a), 0.9 - v * 1.8, R * Math.sin(a)], T * 0.12); },
    (u, v, h) => { const a = u * TAU, R = 0.15 + v * 0.85;                                             // wave bowl: a bowl of rings, waves running round it
      return [R * Math.cos(a), -0.5 + 0.5 * R * R + 0.08 * Math.sin(6 * a - T) * R + h * 0.25, R * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, R = (0.1 + v * 0.6) * (1 + 0.25 * Math.cos(6 * a));             // petal cup: a cup with six petals opening up
      return [R * Math.cos(a), -0.5 + v * 0.8 + h * 0.3, R * Math.sin(a)]; },
    (u, v, h) => { const q = sqDir(u * TAU + v * 2.5 + T * 0.15), s = 0.35 + 0.15 * Math.sin(v * Math.PI) + h * 0.12;   // spun column: a square column twisting round and bulging
      return [q[0] * s, 0.9 - v * 1.8, q[1] * s]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [9, 9, 9, 9]), a = u * TAU, R = 0.28 + h * 0.15, c = -0.75 + k * 0.5;   // ring chain: four rings linked like a chain, each turned to the last
      const p = k % 2 ? [c + R * Math.cos(a), 0, R * Math.sin(a)] : [c + R * Math.cos(a), R * Math.sin(a), 0];
      return [p[0], p[1] + f * 0.02, p[2], 0, vis]; },
    (u, v, h) => { const x = (u - 0.5) * 2.2, z = (v - 0.5) * 2.2;                                     // bent field: the landscape bent up at both sides like an open book
      return [x, -0.5 + 0.75 * Math.abs(x) + h * 0.35, z]; },
    (u, v, h) => { const a = u * TAU, R = 0.95;                                                        // sound ring wall: a low wall round you, the music's history stacked up it
      return [R * Math.cos(a), -0.5 + v * 0.7 + h * 0.3, R * Math.sin(a)]; },
  ].map((f, i) => SHAPES.push(LEAN8[i] ? lean(f, LEAN8[i]) : f) - 1);
  for (const k of more8Ids) USUAL.push(k);
  // thirty more again (2026-12-21, the user's: "Another 30"), after a second hour of WhiteCap: quarter domes, W walls,
  // two-lobed bulbs, pointed ovals, crossed ovals, stacked arcs, ramps, fans, tunnels, columns, rings and fields, all our own
  const LEAN9 = { 2: 0.3, 3: 1.0, 6: 0.35, 7: 0.9, 9: 0.6, 15: 0.9, 21: 0.9, 25: 0.4, 29: 1.0 };
  const frac = (x) => x - Math.floor(x);
  const more9Ids = [
    (u, v, h) => { const a = Math.PI * u, b = 0.05 + v * 1.45, R = 0.95 + h * 0.2;                    // quarter dome: half a dome behind you like a band shell, the newest round its foot
      return [-R * Math.cos(b) * Math.cos(a), -0.55 + R * Math.sin(b) * 0.85, -0.2 - R * Math.cos(b) * Math.sin(a)]; },
    (u, v, h) => { const x = (u - 0.5) * 2.2;                                                          // W wall: a wall folded into a W, the music pushing it forward, the older below
      return turnY([x, 0.6 - v * 1.2, 0.35 * tri(u * 2) + h * 0.3], Math.sin(T * 0.1) * 0.3); },
    (u, v, h) => { const x = -0.95 + v * 1.9, a = u * TAU, r = (0.42 * Math.sqrt(Math.abs(Math.sin(Math.PI * v * 2))) + 0.04) * (1 + h * 0.4);   // twin bulb: two round lobes joined at a waist
      return turnY([x, r * Math.cos(a), r * Math.sin(a)], T * 0.1); },
    (u, v, h) => { const x = (u - 0.5) * 2, w = 0.62 * Math.sin(Math.PI * u), s = (v - 0.5) * 2;         // pointed oval: a long pointed oval sheet, arched along its middle and curling up at the tips
      return turnY([x, 0.2 * x * x + 0.15 * (1 - s * s) * Math.sin(Math.PI * u) + h * 0.2, s * w], Math.sin(T * 0.1) * 0.4); },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [18, 18]), a = u * TAU, s = (0.6 + f * 0.4) * (1 + h * 0.2);   // crossed ovals: two bands of ovals crossing through each other, turning
      const p = k ? [0, 0.5 * s * Math.sin(a), 0.95 * s * Math.cos(a)] : [0.95 * s * Math.cos(a), 0.5 * s * Math.sin(a), 0];
      return [...turnY(tiltX(p, 0.45), T * 0.15 + 0.5), 0, vis]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [9, 9, 9, 9]), a = Math.PI * u, R = 0.85 - k * 0.12;   // stacked arcs: four arches one above another, each a moment behind
      return [R * Math.cos(a), -0.75 + k * 0.38 + 0.32 * Math.sin(a) + h * 0.15, -0.15 + f * 0.3, 0, vis]; },
    (u, v, h) => { const x = (u - 0.5) * 2.2, z = (v - 0.5) * 2.1;                                     // sawtooth field: the landscape in sloping teeth, creeping back
      return [x, -0.4 + 0.35 * frac(v * 5 - T * 0.15) + h * 0.45, z]; },
    (u, v, h) => { const a = u * TAU, s = 0.2 + v * 0.8, r = 0.6 * (1 - Math.cos(a));                  // cardioid rings: rings dimpled in at one side, spreading out
      return [s * (r * Math.cos(a) + 0.6), h * 0.3 * (1 - v * 0.5), s * r * Math.sin(a)]; },
    (u, v, h) => { const x = (u - 0.5) * 2.2;                                                          // bell ridge: one smooth bell-shaped ridge going back, the music raising it
      return [x, -0.4 + (0.35 + h * 0.6) * Math.exp(-x * x * 3.5), (v - 0.5) * 2]; },
    (u, v, h) => { const a = u * TAU, w = (v - 0.5) * 0.5, p = a * 2 + T * 0.2, R = 0.7 + w * Math.cos(p);   // twisted band: a round band twisting twice as it goes round
      return [R * Math.cos(a), w * Math.sin(p) + h * 0.2, R * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, y = 0.95 - v * 1.9, R = (0.5 * (1 - (y / 0.95) ** 2) + h * 0.15) * (1 + 0.08 * Math.cos(5 * a + y * 3));   // spindle: fat in the middle, a point at each end
      return turnY([R * Math.cos(a), y, R * Math.sin(a)], T * 0.12); },
    (u, v, h) => { const a = u * TAU, c = Math.abs(Math.cos(a)) || 1e-6, n = Math.abs(Math.sin(a)) || 1e-6, w = 0.35;   // plus column: a column shaped like a plus sign, turning
      const r = Math.max(Math.min(1 / c, w / n), Math.min(w / c, 1 / n)) * (0.55 + h * 0.12);
      return turnY([r * Math.cos(a), 0.9 - v * 1.8, r * Math.sin(a)], T * 0.12); },
    (u, v, h) => { const a = u * TAU - v * 0.7, g = TAU / 7, s = a - Math.floor(a / g) * g - g / 2, R = (0.8 + h * 0.2) * Math.cos(g / 2) / Math.cos(s);   // heptagon tunnel: seven-sided rings going back, twisting the other way
      return [R * Math.cos(a), R * Math.sin(a), -1 + v * 2]; },
    (u, v, h) => { const a = u * TAU, R = 0.1 + v * 0.8;                                               // ripple cone: a cone, ripples running down it
      return [R * Math.cos(a), 0.7 - v * 1.2 + 0.07 * Math.sin(v * 16 - T * 2) + h * 0.2 * (1 - v), R * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, d = 0.05 + v * 1.05, t = (1.15 - d) * 4, st = Math.floor(t) + Math.min(1, frac(t) * 3);   // terrace rings: a low hill in smooth terraces
      return [d * Math.cos(a), -0.5 + 0.13 * st + h * 0.25, d * Math.sin(a)]; },
    (u, v, h) => { const q = sqDir(u * TAU * 3), s = 0.12 + u * 0.88;                                  // square spiral: a ribbon wound round in squares, the older below
      return turnY([q[0] * s, h * 0.3 - v * 0.25, q[1] * s], T * 0.15); },
    (u, v, h) => { const x = (u - 0.5) * 2.2, z = (v - 0.5) * 2.1;                                     // folded sheet: the landscape folded along a slant
      return [x, -0.45 + 0.4 * Math.abs(x - z) * 0.75 + h * 0.35, z]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [6, 6, 6, 6, 6, 6]), a = u * TAU, R = 0.72 + f * 0.05 + h * 0.15;   // tilted rings: six rings each tipped its own way round one middle
      return [...turnY(tiltX([R * Math.cos(a), R * Math.sin(a), 0], 0.5), k * Math.PI / 6 + T * 0.15), 0, vis]; },
    (u, v, h) => { const a = u * TAU * 2, R = 0.25 + v * 0.6;                                         // spiral ramp: a ramp winding up twice round, the older on its outside
      return turnY([R * Math.cos(a), -0.7 + u * 1.4 + h * 0.2, R * Math.sin(a)], T * 0.15); },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [6, 6, 6, 6, 6, 6]), a = Math.PI * u, R = 0.8 + h * 0.2;   // arc fan: six arches fanned round one middle, each a moment behind
      return [...turnY([R * Math.cos(a), -0.4 + R * Math.sin(a), f * 0.05], k * Math.PI / 6 + T * 0.1), 0, vis]; },
    (u, v, h) => { const a = u * TAU + v * 0.5 + T * 0.1, R = (0.6 + 0.25 * tri(u * 5)) * (1 + h * 0.3);   // star tunnel: five-pointed rings going back, twisting
      return [R * Math.cos(a), R * Math.sin(a), -1 + v * 2]; },
    (u, v, h) => { const a = u * TAU, R = 0.1 + v * 0.95;                                              // ridge disc: a flat disc of rings, eight ridges running out across it
      return [R * Math.cos(a), h * 0.35 * (1 - v * 0.6) + 0.05 * Math.cos(8 * a) * v, R * Math.sin(a)]; },
    (u, v, h) => { const x = (u - 0.5) * 2.2, w = (v - 0.5) * 0.8, p = u * Math.PI + T * 0.3;            // twisting ribbon: a ribbon waving across, turning over as it goes
      return [x, 0.2 * Math.sin(u * TAU + T * 0.5) + w * Math.sin(p) + h * 0.25, w * Math.cos(p)]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [18, 18]), z = (u - 0.5) * 2.2, x = k ? 0.6 - h * 0.3 : -0.6 + h * 0.3;   // twin walls: two walls facing, the music pushing them together
      return [...turnY([x, 0.6 - f * 1.2, z], 0.35), 0, vis]; },
    (u, v, h) => { const a = u * TAU, y = 0.9 - v * 1.8, R = (0.58 - 0.2 * y * y + h * 0.15) * (1 + 0.04 * Math.abs(Math.cos(6 * a)));   // bulging column: a column swelling out at its middle
      return turnY([R * Math.cos(a), y, R * Math.sin(a)], T * 0.1); },
    (u, v, h) => { const d = Math.hypot(frac(u * 6) - 0.5, frac(v * 5) - 0.5) * 2;                     // cone field: the landscape raised into rows of cones
      return [(u - 0.5) * 2.2, -0.4 + Math.max(0, 1 - d) * (0.3 + h * 0.5), (v - 0.5) * 2.1]; },
    (u, v, h) => { const a = u * TAU, y = 0.9 - v * 1.8, R = 0.4 + 0.1 * Math.sin(y * 8 + T * 1.5) + h * 0.15;   // wavy column: a column with waves running up it, swaying
      return [R * Math.cos(a) + 0.1 * Math.sin(y * 3 + T), y, R * Math.sin(a)]; },
    (u, v, h) => [(u - 0.5) * 2.2, 0.45 - v * 1.1 + 0.35 * Math.abs(Math.sin(u * Math.PI * 4)) + h * 0.2, -v * 0.3],   // arch row: a row of four arches, the older stacked below
    (u, v, h) => { const q = sqDir(u * TAU + Math.PI / 4 + v * 0.8 + T * 0.1), s = 0.7 + h * 0.25;   // diamond tunnel: diamond-shaped rings going back, twisting
      return [q[0] * s, q[1] * s, -1 + v * 2]; },
    (u, v, h) => { const a = u * TAU, r = 0.8 + (v - 0.5) * 0.5 * Math.sin(Math.PI * u);              // crescent: a flat ring thick at one side, thinning to two points
      return turnY([r * Math.cos(a), h * 0.3, r * Math.sin(a)], T * 0.1); },
  ].map((f, i) => SHAPES.push(LEAN9[i] ? lean(f, LEAN9[i]) : f) - 1);
  for (const k of more9Ids) USUAL.push(k);
  // thirty more (2026-12-21, the user's: "do another watch and add more"), after a third hour of WhiteCap: torn and
  // dimpled globes, spikes, frills, ruffs, rays, mirrored bars, frames, blades, drapes and veils, all our own
  const LEAN10 = { 1: 0.8, 4: 1.1, 6: 0.9, 9: 0.9, 10: 1.0, 11: 0.8, 13: 1.0, 21: 1.0, 23: 0.35, 25: 0.6, 28: 1.0, 29: 0.7 };
  const more10Ids = [
    (u, v, h) => { const a = u * TAU, b = 0.04 + v * (Math.PI - 0.08), R = 0.85;                       // torn globe: a globe the music tears open round its middle
      return [...turnY([R * Math.sin(b) * Math.cos(a), R * Math.cos(b), R * Math.sin(b) * Math.sin(a)], T * 0.1), 0, Math.abs(Math.cos(b)) > 0.12 + h * 0.55 ? 1 : 0]; },
    (u, v, h) => { const a = u * TAU, t = (v - 0.5) * Math.PI * 1.3, r = 0.6 * (1 + h * 0.2), R = 0.3 + r * Math.cos(t);   // dimpled globe: a round globe dimpled in at its top and bottom
      return turnY([R * Math.cos(a), r * Math.sin(t) * 0.9, R * Math.sin(a)], T * 0.12); },
    (u, v, h) => { const w = 0.5 * Math.sin(Math.PI * u) ** 0.7 * (1 + h * 0.4), s = (v - 0.5) * 2, tw = u * Math.PI * 0.8 + T * 0.2;   // twisted blade: a tall pointed blade twisting as it rises
      return [s * w * Math.cos(tw) + 0.2 * Math.sin(u * Math.PI), 0.95 - u * 1.9, s * w * Math.sin(tw)]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [6, 6, 6, 6, 6, 6]), q = sqDir(u * TAU + k * 0.25 + T * 0.1), s = 0.75 + f * 0.06 + h * 0.15;   // square frames: square frames going back, each turned a little more
      return [q[0] * s, q[1] * s, -0.9 + k * 0.36, 0, vis]; },
    (u, v, h) => { const g = TAU / 3, a = u * TAU + Math.PI / 2, sa = a - Math.floor(a / g) * g - g / 2, s = 0.15 + v * 0.9, r = s * Math.cos(g / 2) / Math.cos(sa);   // nested triangles: triangles spreading out, the music lifting them
      return turnY([r * Math.cos(a), h * 0.3 * (1 - v * 0.5), r * Math.sin(a)], T * 0.15); },
    (u, v, h) => { const a = u * TAU, b = 0.05 + v * (Math.PI - 0.1), sp = Math.max(0, Math.cos(8 * a) * Math.sin(8 * b)) ** 6, R = 0.45 + sp * (0.25 + h * 0.6);   // spike ball: a ball the music pushes spikes out of
      return turnY([R * Math.sin(b) * Math.cos(a), R * Math.cos(b), R * Math.sin(b) * Math.sin(a)], T * 0.15); },
    (u, v, h) => { const a = u * TAU, R = 0.2 + v * 0.8;                                               // ruff: a pleated collar of rings spreading out
      return [R * Math.cos(a), 0.25 * v * tri(u * 10) + h * 0.25 * (1 - v * 0.5), R * Math.sin(a)]; },
    (u, v, h) => { const t = u * TAU, r = (0.55 + 0.25 * Math.cos(3 * t)) * (1 + h * 0.2), w = (v - 0.5) * 0.3;   // space curve: a looping three-lobed knot of a band, turning
      return turnY(tiltX([r * Math.cos(2 * t), 0.25 * Math.sin(3 * t) + w, r * Math.sin(2 * t)], 0.4), T * 0.15); },
    (u, v, h) => { const a = u * TAU, R = 0.75 * (1 + 0.12 * Math.sin(9 * a + v * 2)) + h * 0.2;       // frilled wall: a round wall with deep frills, the older below
      return [R * Math.cos(a), 0.6 - v * 1.2, R * Math.sin(a)]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [18, 18]), x = (u - 0.5) * 2.2, w = (f - 0.5) * 0.35;   // crossed bars: two long bars crossing, the music lifting along them
      return [...turnY([x, h * 0.3, w], (k ? 0.6 : -0.6) + T * 0.1), 0, vis]; },
    (u, v, h) => { const a = u * TAU, R = (0.05 + v * 0.95) * (Math.floor(u * 48) % 2 ? 0.3 : 0.4 + h * 1.1);                        // ray burst: rays bursting out, each as long as its part of the music
      return [R * Math.cos(a), 0, R * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, R = 0.55 + v * (Math.floor(u * 48) % 2 ? 0.1 : 0.15 + h * 0.5);  // fringed ring: a ring with a fringe of spikes, long and short by turns
      return [R * Math.cos(a), v * 0.15, R * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, r = (0.05 + (1 - v) * 0.5 * (1 + h * 0.5)) * (1 + 0.1 * Math.sin(6 * a + T));   // side cone: a cone lying on its side, waves going round it
      return turnY([-0.95 + v * 1.9, r * Math.cos(a), r * Math.sin(a)], 0.4); },
    (u, v, h) => { const a = u * TAU, s = 0.2 + v * 0.95, c = Math.cos(a), n = Math.sin(a);           // astroid: four-pointed stars, their sides curved in, spreading out
      return turnY([s * c ** 3, h * 0.3 * (1 - v * 0.5), s * n ** 3], T * 0.12); },
    (u, v, h) => { const a = u * TAU, y = -0.7 + (1 - v) * 1.3, R = 0.6 + h * 0.1;                    // torn tube: a round tube, its top torn by the music
      return [R * Math.cos(a), y, R * Math.sin(a), 0, (1 - v) < 0.2 + h * 0.5 ? 1 : 0]; },
    (u, v, h) => { const a = u * TAU, r = 0.6 * Math.sin(Math.PI * v ** 1.6) * (1 + h * 0.3) * (1 + 0.05 * Math.cos(6 * a));   // pointed bulb: a bulb rising to a point
      return turnY([r * Math.cos(a), 0.9 - v * 1.8, r * Math.sin(a)], T * 0.1); },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [18, 18]), amp = 0.05 + h * 0.6 * (1 - f * 0.6);    // mirror bars: the music standing up and hanging down, mirrored
      return [(u - 0.5) * 2.2, k ? amp : -amp, f * 0.5 - 0.2, 0, vis]; },
    (u, v, h) => { const s = u, w = (v - 0.5) * 0.7; let x, y;                                         // bent ribbon: a ribbon running along, then bending up
      if (s < 0.4) { x = -0.9 + s / 0.4 * 0.7; y = -0.5; } else if (s < 0.6) { const t = (s - 0.4) / 0.2 * Math.PI / 2; x = -0.2 + 0.3 * Math.sin(t); y = -0.2 - 0.3 * Math.cos(t); } else { x = 0.1; y = -0.2 + (s - 0.6) / 0.4 * 1.0; }
      return turnY([x, y + h * 0.15, w], Math.sin(T * 0.1) * 0.5); },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [18, 18]), a = u * TAU, b = 0.05 + f * (Math.PI - 0.1), R = 0.45 * (1 + h * 0.2);   // twin globes: two globes passing through each other, going round
      return [...turnY([(k ? 0.25 : -0.25) + R * Math.sin(b) * Math.cos(a), R * Math.cos(b), R * Math.sin(b) * Math.sin(a)], T * 0.2), 0, vis]; },
    (u, v, h) => { const a = u * TAU, r = 0.1 + 0.6 * Math.exp(-v * 4) + h * 0.15;                    // flared tube: a thin tube flaring out at its top
      return tiltX([r * Math.cos(a), 0.9 - v * 1.8, r * Math.sin(a)], 0.25); },
    (u, v, h) => [...turnY([(u - 0.5) * 1.2, 0.9 - v * 1.8, 0.2 * Math.sin(u * TAU * 1.5 + v * 4 - T * 1.2) + h * 0.25], 0.3)],   // rising veil: a hanging veil, waves rising up it
    (u, v, h) => { const g = TAU / 6, a = u * TAU + v * 0.5, sa = a - Math.floor(a / g) * g - g / 2, s = 0.15 + v * 0.9, r = s * Math.cos(g / 2) / Math.cos(sa);   // hex rings: six-sided rings spreading out and twisting
      return [r * Math.cos(a), h * 0.3 * (1 - v * 0.5), r * Math.sin(a)]; },
    (u, v, h) => { const x = (u - 0.5) * 2, z = (v - 0.5) * 2;                                         // cushion: a square sheet puffed up in the middle
      return turnY([x * (1 - 0.15 * Math.abs(z)), -0.2 + 0.4 * Math.cos(x * Math.PI / 2) * Math.cos(z * Math.PI / 2) + h * 0.3, z * (1 - 0.15 * Math.abs(x))], T * 0.1); },
    (u, v, h) => { const a = u * TAU, fu = frac(u * 8), R = 0.75 + 0.06 * Math.cos((fu - 0.5) * Math.PI);   // pillar ring: eight pillars round you, as tall as their part of the music
      return [R * Math.cos(a), -0.6 + (1 - v) * 1.2, R * Math.sin(a), 0, fu > 0.2 && fu < 0.8 && (1 - v) < 0.4 + h * 0.6 ? 1 : 0]; },
    (u, v, h) => { const a = u * TAU, b = 0.05 + v * (Math.PI - 0.1), d = [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)], m = Math.max(...d.map(Math.abs)), t = 0.5 + 0.5 * Math.sin(T * 0.3), s = 0.6 * (1 + h * 0.25);   // soft cube: a ball slowly squaring into a cube and back
      return turnY(tiltX(d.map((c) => (c * (1 - t) + (c / m) * t) * s), 0.4), T * 0.15); },
    (u, v, h) => { const x = (u - 0.5) * 2.2, z = (v - 0.5) * 2 * (0.1 + 0.9 * Math.abs(x) / 1.1) * 1.2;   // bow tie: two fans meeting at a point
      return turnY([x, h * 0.35, z], T * 0.1); },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [6, 6, 6, 6, 6, 6]), o = k * TAU / 6 + T * 0.1;     // floating tiles: six square tiles floating round at different heights
      return [0.6 * Math.cos(o) + (u - 0.5) * 0.6, -0.4 + k * 0.15 + h * 0.3, 0.6 * Math.sin(o) + (f - 0.5) * 0.6, 0, vis]; },
    (u, v, h) => { const a = u * TAU, d = 0.05 + v * 1.05;                                             // drape: a sheet draped over a hidden ball, folds round its hem
      return [d * Math.cos(a), -0.55 + 0.9 * Math.exp(-d * d * 2.5) + 0.06 * Math.sin(8 * a) * d + h * 0.25, d * Math.sin(a)]; },
    (u, v, h) => { const a = u * TAU, s = 0.2 + v * 0.8, r = s * (1 + 0.3 * Math.cos(4 * a + T * 0.2));   // lobed ring: four-lobed rings spreading out, slowly turning
      return [r * Math.cos(a), h * 0.3 * (1 - v * 0.5), r * Math.sin(a)]; },
    (u, v, h) => { const [k, f, vis] = rowPart(v, [18, 18]), a = (u - 0.5) * Math.PI * 0.8, R = 0.1 + f * 1.0;   // twin fans: two fans opening out either side
      return [(k ? 1 : -1) * R * Math.cos(a), h * 0.3 * (1 - f * 0.5), R * Math.sin(a), 0, vis]; },
  ].map((f, i) => SHAPES.push(LEAN10[i] ? lean(f, LEAN10[i]) : f) - 1);
  for (const k of more10Ids) USUAL.push(k);
  const THEME_MESH = { christmas: XMAS.concat([49], xmasMoreIds), kiss: [13, 14, 15, 16, KISS_FOX_ID, 24, 51, ...instrumentIds], linkinpark: [17, 18, 19, 23, 52, 120, 121, 122, 123, 124], deftones: [119, 26, 28, 126, 137], tdg: [138, 139, 140, tdg2018Id, tdg2024Id, ...tdgMotifIds], everlong64: [102, 141, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 96, 97, 99, 125], marvel: [127, 128, 129, 133, 135, 136],
    disturbed: [27, 30, 53], bfmv: [143, 20, 21, 22, 50], ssp: [31, 32, 33, 54, 86, 87], sims: [46, 35], dbz: [37, 38, 39, 42, DBZ_LOGO_ID], halo: [40],
    zelda: [43, 44, 55, 56, 36, 41, 57], mario: [58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 96, 97, 99, 125] /* (the Koopa shell taken out 2026-11-10; the Bob-omb added) */, topgun: [68, 69, 82], pokemon: [70, 71], sonic: [72, 73], doom: [145, 146, 0, 98, 101, ...DOOM_DEMONS], starwars: [75, 76], metallica: [77, 71, 84], pinkfloyd: [78, 83],
    acdc: [71, 10, 85], foofighters: [102, 103], shootingstars: [104, 105], cnc: [106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118], rangers: [88, 71, ...powerCoinIds] /* (the zords, 89-95 and the White Tigerzord, taken out 2026-11-28: the user's) */, valentine: [79], stpatricks: [80], anzac: [81], halloween: [47, 1, 4], easter: [48, 2, 0], christian: holyIds };
  const rnd = (a, b) => a + Math.random() * (b - a);
  let shapeA = 0, shapeB = 0, morph0 = -1e9;
  // the shapes dealt like a shuffled deck (2026-11-09): every one of them comes up once before any comes round
  // again, in a new random order each time round (and not the one showing twice running). A new list (a theme on
  // or off, a setting changed): a new deck
  let deck = [], deckKey = "";
  // (Real-World Objects, 2026-12-21, as Flow's: the usual ones' things left out of that many of the decks; never a theme's
  // own, or those ticked: those are asked for. THINGS by shape number; VIZ_MESH_THINGS by place in USUAL)
  const OFTEN = { even: 1, less: 0.3, rare: 0.07, none: 0 };
  const THINGS = new Set((typeof VIZ_MESH_THINGS !== "undefined" ? VIZ_MESH_THINGS : []).map((i) => USUAL[i]));
  const thingOdds = () => { const w = OFTEN[VizCfg.c.waves.things]; return w === undefined ? 1 : w; };
  const deal = (list, not, rare) => {
    const odds = list === USUAL ? thingOdds() : 1;
    const key = list.join(",") + (list === USUAL ? "|" + odds : "");
    if (key !== deckKey || !deck.length) {
      deckKey = key;
      deck = list.filter((k) => !(rare && k in rare) || Math.random() < rare[k]);
      if (odds < 1) { const some = deck.filter((k) => !THINGS.has(k) || Math.random() < odds); if (some.length) deck = some; }
      if (!deck.length) deck = list.slice();
      for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const x = deck[i]; deck[i] = deck[j]; deck[j] = x; }
      if (deck.length > 1 && deck[deck.length - 1] === not) { const x = deck[0]; deck[0] = deck[deck.length - 1]; deck[deck.length - 1] = x; }
    }
    const k = deck.pop();
    return k === not && deck.length ? deck.pop() : k;
  };
  let yaw = Math.random() * TAU, pitch = 0.45, roll = 0, kick = 0, kickTo = 0, spin = 0, pPh = Math.random() * TAU, rPh = Math.random() * TAU;   // (the camera from somewhere new each time, 2026-12-11)
  // (the music as the scenes behind and the background see it: eased, up over 0.2 s and down over 0.4 s, so they swell
  // with it rather than blinking on every beat, 2026-12-11, the user's "flicker on the beat")
  let eSoft = 0; const lvSoft = new Float32Array(32);
  // (the music as the mesh's new row takes it: up over 60 ms, down over 250 ms, 2026-12-11, the user's "Waves still
  // flickers": straight from each frame, a beat lit the whole front edge and, with Thicker When Loud, the lines over it
  // three times as bright for a frame)
  const lvMesh = new Float32Array(64);
  // the camera's motion: settling over a few seconds into the next one picked (never a jump)
  let motion = { yaw: 0.18, pitchAmp: 0.35, pitchSpeed: 0.13, rollAmp: 0.15, dist: 3.1 }, mTo = { ...motion };
  let hueA = Math.random(), hueB = hueA, hueT0 = -1e9, hueDur = 6, hueRun = 0, hueVel = 0;
  // colour moods: [rainbow across, rainbow back, by height, saturation]
  // (the last, one colour, only when chosen)
  // (2026-12-10, after WhiteCap's colour schemes, StormAmp's own: a 5th value, how it's worked out (0 as above; 1 Ember
  // Trail: white where the music comes in, yellow, then red down the trail; 2 White Peaks: the loudest white; 3 Bands;
  // 4 Old Monitor: green; 5 Pastels; 6 Two Colours; 7 Ink On Paper: dark lines on a light background))
  const MOODS = [[1, 0.1, 0.25, 1, 0], [0.1, 1.6, 0.25, 1, 0], [0.3, 0.4, 1.3, 1, 0], [2, 1, 0.5, 1, 0], [1.5, 2, 0.6, 1, 0], [0.5, 0.6, 1.2, 1, 0], [0.03, 0.04, 0.1, 0.9, 0],
    [0, 0, 0, 1, 1], [0.6, 0.3, 0.2, 1, 2], [0.15, 0.4, 0.1, 1, 3], [0, 0, 0, 1, 4], [0.8, 0.5, 0.3, 1, 5], [0, 0, 0, 1, 6], [0.5, 0.4, 0.4, 1, 7]];
  // (Any (changing) picks from these: not One Colour, and Ink On Paper only with Light Backgrounds on)
  const ANY_MOODS = [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12], INK = 13;
  let mood = [...MOODS[0]], moodTo = MOODS[0], kindA = 0, kindB = 0, kindT0 = -1e9, kindLen = 1.5, moodNow = 0;
  // ---- Styles (after WhiteCap's themes, StormAmp's own): each a set of colours, scenes, base colours and shapes it
  // leans to, while those settings are Any (changing). Any: one for a minute or two, then another (or none for a while)
  const STYLES = {
    fire: { moods: [7, 8, 2], scenes: [13, 7, 8, 22, 33], hues: [0, 0.06], shapes: [DOME_ID, SMOKE_ID, LOTUS_ID, SPIKE_ID] },
    club: { moods: [8, 9, 3], scenes: [1, 2, 0, 11, 17, 23, 24, 32, 36], hues: null, shapes: [RADAR_ID, SQUARE_ID, 0, SPIKE_ID], fast: 1 },
    lava: { moods: [11, 12, 2], scenes: [7, 12, 20, 31, 37], hues: [0.8, 1.06], shapes: [DOME_ID, LOTUS_ID, MORE, KNOT_ID] },
    track: { moods: [9, 0, 8], scenes: [0, 8], hues: null, shapes: [RACE_ID, CANYON_ID, WORM_ID, SQUARE_ID] },
    sea: { moods: [2, 11, 1], scenes: [12, 5, 10, 18, 40], hues: [0.45, 0.62], shapes: [RIPPLE_ID, MORE + 5, LOTUS_ID, SMOKE_ID] },
  };
  const STYLE_KEYS = ["fire", "club", "lava", "track", "sea"];
  let styleNow = "", nextStyle = 0;
  // (each part's own change time, seconds, 0: as Change Every; 2026-12-11)
  const every = (k, lo, hi) => (+VizCfg.c.waves[k] > 0 ? +VizCfg.c.waves[k] : VizCfg.every(lo, hi));
  // (2026-12-21, after watching WhiteCap for an hour and a half: each part (shape, colours, scene) holds about 30 s, give or
  // take a tenth, by itself, counted from when its last change finished, and changes over 6 s. Waves' shapes had changed
  // every 15-30 s counted from the start of a 3.5 s morph, and its scenes faded in over 2 s: busier than WhiteCap's calm.
  // Change Every and each part's own setting still decide when they're set)
  const hold = (k) => every(k, 27, 33), GLIDE = 6;
  // the scene behind: kind going and coming, since when; picked from these (14, once a picture, never: its number kept)
  const SCENES = 41, PIC_SCENE = 14;
  let sceneA = 0, sceneB = 0, scene0 = -1e9, nextScene = 0, sceneLen = 2.1;
  // Lines (Any (changing)): drawn as a grid, fewer, across or along only, dots, or dots and lines; picked with each shape
  const LINE_KINDS = ["grid", "fewer", "across", "along", "dots", "both"], LINE_ODDS = [0.45, 0.1, 0.12, 0.12, 0.1, 0.11];
  let linesNow = "grid", rowAcc = 0;
  // (audit 11 Dec: the Pictures scene's loader went, unreachable since Thunderstorm's pictures left Waves on 2026-12-10)
  let gone = false;
  // ---- the song's title and cover (as Flow's; its timing: Flow's settings). gate(f): viz.js's, once each play
  const song = { stage: 0, waited: 0, held: 0, melt: 1, fxIn: 0, fxOut: 0 };
  let gate = null, cornerInfo = false, artOk = false, artImg = null;
  const TS = opts && opts.fine ? (opts.fine > 1 ? 4 : 2) : 1;   // (the title drawn at twice or four times the points: Flow's)
  const tc = document.createElement("canvas"); tc.width = 512 * TS; tc.height = 256 * TS;
  const tg = tc.getContext("2d");
  if (TS > 1) tg.scale(TS, TS);
  const still = () => { try { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; } };
  function art(img) {
    artOk = false; artImg = img;
    const take = () => {
      if (gone || artImg !== img || !img.naturalWidth) return;
      try {
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, artTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        artOk = true;
      } catch (e) { artOk = false; }                                   // (a picture it may not read)
    };
    if (img && img.complete) take(); else if (img) img.addEventListener("load", take, { once: true });
  }
  function title(name, artist) {
    tg.clearRect(0, 0, 512, 256);
    tg.fillStyle = "#fff"; tg.textAlign = "center"; tg.textBaseline = "middle";
    tg.shadowColor = "rgba(0, 0, 0, .85)"; tg.shadowBlur = 14 * TS;       // (a dark glow: readable over anything)
    const fit = (s, px, weight, max) => {
      for (; px > 22; px -= 2) { tg.font = `${weight} ${px}px system-ui, sans-serif`; if (tg.measureText(s).width <= max) return s; }
      while (s.length > 1 && tg.measureText(s + "…").width > max) s = s.slice(0, -1);
      return s + "…";
    };
    const a = fit(name || "", 64, 700, 470);
    for (let i = 0; i < 2; i++) tg.fillText(a, 256, artist ? 104 : 128);
    if (artist) { const b = fit(artist, 36, 500, 450); for (let i = 0; i < 2; i++) tg.fillText(b, 256, 172); }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, titleTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tc);
    song.stage = 1; song.waited = 0; song.melt = 1;
  }
  let t0 = performance.now(), last = t0, nextShape = 0, nextMotion = 0, nextColour = 0;
  // (the shapes shown before, for the back button (2026-11-11); shapeBack: one asked back; onShape: told each change)
  const shapeHist = []; let shapeBack = -1, onShape = null;

  // ---- Christmas: fairy lights (some of the mesh's points)
  const LIGHT_COLOURS = [[1, 0.12, 0.1], [0.15, 1, 0.3], [1, 0.75, 0.15], [0.25, 0.45, 1], [1, 1, 0.9]];
  const lightAt = new Int16Array(COLS * ROWS).fill(-1), lights = [];
  for (let i = 0; i < 110; i++) {
    let j; do j = Math.floor(Math.random() * COLS * ROWS); while (lightAt[j] >= 0);
    lightAt[j] = lights.length;
    lights.push({ k: i % LIGHT_COLOURS.length, ph: Math.random() * TAU, sp: 2 + Math.random() * 3 });
  }

  // (into out, when given: the frame's own arrays, made once (2026-11-27, audit L29: a frame made about 7,000 little
  // arrays, the shapes' points, their mix and each point's colour, for the phone to clear up after))
  function hsv(h, s, v, out) {
    h = ((h % 1) + 1) % 1;
    const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), w = v * (1 - (1 - f) * s), o = out || [0, 0, 0];
    switch (i % 6) {
      case 0: o[0] = v; o[1] = w; o[2] = p; break;
      case 1: o[0] = q; o[1] = v; o[2] = p; break;
      case 2: o[0] = p; o[1] = v; o[2] = w; break;
      case 3: o[0] = p; o[1] = q; o[2] = v; break;
      case 4: o[0] = w; o[1] = p; o[2] = v; break;
      default: o[0] = v; o[1] = p; o[2] = q;
    }
    return o;
  }
  const mixed = [0, 0, 0, 0, 0], colOut = [0, 0, 0], colOld = [0, 0, 0], bg1 = [0, 0, 0], bg2 = [0, 0, 0], scA = [0, 0, 0], scB = [0, 0, 0];
  const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  // the scenes' clock for the shader (audit 11 Dec): [tu, tw, tp]. tu = t wrapped every SCENE_WRAP s (small, for phones'
  // mediump); over the wrap's last SCENE_FADE s the shader fades (tw 0 to 1) into the scene at tu - tp, the very time it
  // shows once tu has wrapped to 0, so nothing jumps (a fixed period can't do it: some scenes move at random speeds)
  const SCENE_WRAP = 600, SCENE_FADE = 3;
  function sceneClock(t) {
    const u = ((t % SCENE_WRAP) + SCENE_WRAP) % SCENE_WRAP, x = (u - (SCENE_WRAP - SCENE_FADE)) / SCENE_FADE;
    return [u, x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x), SCENE_WRAP];
  }
  const tickSt = {};                                             // (vizPoolNew's: the ticked list last seen)
  let visit = -1, visitFor = "", visitAsk;                       // (one tapped in the menu, VizVisit: its shape, over what; one asked mid-morph)

  function draw(levels, beat) {
    const now = performance.now(), t = (now - t0) / 1000, dt = Math.min(0.1, (now - last) / 1000);
    last = now; T = t;
    const C = VizCfg.c.waves;
    const th = typeof VizTheme !== "undefined" ? VizTheme.now() : null, ex = th && VizTheme.also ? VizTheme.also() : null;
    const themeCol = !!th && VizTheme.uses("colours") && C.palette === "theme";   // (Theme Colours off, or a palette picked: the visualiser's own)
    const xmas = themeCol && (th.id === "christmas" || (!!ex && ex.id === "christmas"));
    // (a holiday's with a song's theme: both's shapes)
    const own = th && THEME_MESH[th.id] && THEME_MESH[th.id].concat((ex && THEME_MESH[ex.id] || []).filter((k) => !THEME_MESH[th.id].includes(k)));
    // the shapes to choose from: a theme's (by its setting) its own, or those and the usual
    // ones; else the usual ones (or the one held to)
    // (one of the usual ones held to: through a theme too, as in Flow; or, 2026-12-01, a theme's own, picked in the
    // visualiser menu: VIZ_MESH_HELD + its place, never a Christian one while they're hidden)
    const themeHeld = C.shape >= VIZ_MESH_HELD && C.shape - VIZ_MESH_HELD < SHAPES.length ? C.shape - VIZ_MESH_HELD : -1;
    const held = C.shape >= 0 && C.shape < USUAL.length ? USUAL[C.shape]
      : themeHeld >= 0 && !(typeof vizHolyHid === "function" && vizHolyHid("mesh", themeHeld)) ? themeHeld : -1;
    // (or, 2026-12-02, those ticked in the visualiser menu, two or more: just them, whatever theme's on; by the Shape
    // setting's values, a usual one's place in USUAL or VIZ_MESH_HELD + a theme one's; vizPool)
    const asShape = (x) => (typeof x !== "number" ? -1 : x >= 0 && x < USUAL.length ? USUAL[x] : x >= VIZ_MESH_HELD && x - VIZ_MESH_HELD < SHAPES.length ? x - VIZ_MESH_HELD : -1);
    const mine = held < 0 ? vizPool(C, (x) => asShape(x) >= 0 && !(typeof vizHolyHid === "function" && vizHolyHid("mesh", asShape(x)))) : null;
    const pool = mine ? mine.map(asShape) : own && held < 0 && VizCfg.c.themeShapes !== "off" && VizTheme.uses("shapes") ? (VizCfg.c.themeShapes === "mixed" ? ALL.concat(own) : own) : null;
    const tickedNow = vizPoolNew(tickSt, pool && mine ? pool : null);   // (one just ticked: it, next)
    if (tickedNow != null && tickedNow !== shapeB) { shapeBack = tickedNow; nextShape = 0; }
    // (one tapped in the menu, ticked or not, 2026-12-03: it, once a change under way is done, the ticks as they were; a
    // shape's turn while they change, held while one's held, till that changes; VizVisit)
    const vk = VizVisit.take("waves"), sig = vizVisitSig(C, "shape");
    if (vk !== undefined) visitAsk = vk;
    if (visit >= 0 && visitFor !== sig) visit = -1;
    if (visitAsk !== undefined && morphAt(t) >= 1) {
      const s = asShape(Number(visitAsk)); visitAsk = undefined;
      if (s >= 0) {
        visit = s; visitFor = sig; shapeBack = -1; nextShape = t + hold("shapeEvery");
        if (shapeB !== s) { shapeA = shapeB; shapeB = s; morph0 = t; morphLen = 1.2; if (onShape) onShape(shapeB); }
      }
    }
    const pick = (from) => deal(from, shapeB);
    if (t >= nextShape && morphAt(t) < 1) nextShape = t + 1;   // (one change at a time: never a jump mid-morph)
    if (morphAt(t) >= 1) {
      if (pool && !pool.includes(shapeB) && shapeB !== visit) {
        const back = shapeBack >= 0 && pool.includes(shapeBack) ? shapeBack : -1; shapeBack = -1;   // (one just ticked: it)
        shapeA = shapeB; shapeB = back >= 0 ? back : pick(pool); morph0 = t; morphLen = back >= 0 ? 1.2 : GLIDE; nextShape = t + morphLen + hold("shapeEvery");
      }
      else if (!pool && !USUAL.includes(shapeB) && shapeB !== held && shapeB !== visit) { shapeA = shapeB; shapeB = held >= 0 ? held : pick(USUAL); morph0 = t; morphLen = GLIDE; nextShape = t + GLIDE + hold("shapeEvery"); }
      else if (!pool && held >= 0 && shapeB !== held && visit < 0) { shapeA = shapeB; shapeB = held; morph0 = t; morphLen = 1.2; }
    }
    if (t >= nextShape) {
      if (pool || held < 0) {
        visit = -1;
        const back = shapeBack >= 0 && (pool || USUAL).includes(shapeBack) ? shapeBack : -1; shapeBack = -1;
        if (back < 0) { shapeHist.push(shapeB); if (shapeHist.length > 40) shapeHist.shift(); }
        // (a Style on and the shapes changing: half the time one it leans to)
        const lean = !pool && back < 0 && styleNow ? STYLES[styleNow].shapes.filter((s) => s !== shapeB) : null;
        shapeA = shapeB; shapeB = back >= 0 ? back : lean && lean.length && Math.random() < 0.5 ? lean[Math.floor(Math.random() * lean.length)] : pick(pool || USUAL); morph0 = t; morphLen = back >= 0 ? 1.2 : GLIDE;
        if (onShape) onShape(shapeB);
        linesNow = linePick();
      }
      nextShape = t + (pool || held < 0 ? morphLen : 0) + hold("shapeEvery");
    }
    // the Style: held, off, or (Any) one for a minute or two, then another, now and then none
    if (C.style && C.style !== "any") styleNow = STYLES[C.style] ? C.style : "";
    else if (t >= nextStyle) { const r = Math.random(); styleNow = r < 0.3 ? "" : STYLE_KEYS[Math.floor(Math.random() * STYLE_KEYS.length)]; nextStyle = t + VizCfg.every(60, 120); nextColour = nextScene = 0; }
    const sty = styleNow ? STYLES[styleNow] : null;
    if (t >= nextMotion) {
      // (Flying Cameras: now and then a swoop, nearer, rolling further, turning faster)
      const fly = C.fly !== false && Math.random() < 0.3;
      // (slow, 2026-12-11, the user's "I don't like full screen spinning on waves", again: the shapes are what move. Flying
      // turned up to 0.45 a second (with the music, a whole turn in 9 s) and rolled the screen up to 50 degrees each way)
      mTo = fly ? { yaw: rnd(0.06, 0.14) * (Math.random() < 0.5 ? -1 : 1), pitchAmp: rnd(0.05, 0.2), pitchSpeed: rnd(0.06, 0.14), rollAmp: rnd(0.05, 0.15), dist: rnd(1.7, 2.2) }
        : { yaw: rnd(0.04, 0.12) * (Math.random() < 0.5 ? -1 : 1), pitchAmp: rnd(0.15, 0.4), pitchSpeed: rnd(0.05, 0.12), rollAmp: rnd(0, 0.1), dist: rnd(2.7, 3.5) };
      nextMotion = t + VizCfg.every(15, 30);
    }
    if (t >= nextColour) {
      hueA = hueNow(t); hueT0 = t; hueDur = GLIDE; nextColour = t + GLIDE + hold("colourEvery");
      hueB = sty && sty.hues ? rnd(sty.hues[0], sty.hues[1]) : Math.random();
      const from = sty ? sty.moods : C.lightBg === true ? ANY_MOODS.concat([INK]) : ANY_MOODS;   // (Light Backgrounds: Ink On Paper in too; audit 11 Dec: it was filtered from a list it wasn't in)
      let k, n = 0; do k = from[Math.floor(Math.random() * from.length)]; while (MOODS[k] === moodTo && ++n < 20); moodTo = MOODS[k]; moodNow = k;
    }
    if (C.mood >= 0 && MOODS[C.mood]) { moodTo = MOODS[C.mood]; moodNow = C.mood; }
    if (C.hue >= 0 && hueB !== C.hue) { hueA = hueNow(t); hueB = C.hue; hueT0 = t; hueDur = 1.5; }   // (a chosen one: soon)
    if (frameN === 0) { mood = [...moodTo]; hueA = hueB; kindA = kindB = moodTo[4]; }   // (the first frame: as chosen at once, not blending in)
    if (moodTo[4] !== kindB) { kindA = kindB; kindB = moodTo[4]; kindT0 = t; kindLen = C.mood >= 0 ? 1.5 : GLIDE; }      // (a new way of working them out: blended in over 6 s with the colours, 1.5 s when picked)
    const kindW = ease((t - kindT0) / kindLen);
    // the scene behind: held, off, or changing (a Style's, when one's on); a picture only with Pictures on and one ready
    const scOn = C.scene !== -2 && C.sceneAmt > 0;
    // (Thunderstorm's pictures not in Waves, 2026-12-10, the user's: "don't use the thunderstorm pictures on the flow or
    // waves"; the picture scene left unused, its number kept so the others keep theirs)
    const scWant = C.scene >= 0 && C.scene < SCENES && C.scene !== PIC_SCENE ? C.scene : -1;
    if (scWant >= 0 && scWant !== sceneB && t - scene0 > sceneLen + 0.4) { sceneA = sceneB; sceneB = scWant; scene0 = frameN ? t : -1e9; sceneLen = 2.1; }
    else if (scWant < 0 && t >= nextScene && t - scene0 > sceneLen + 0.4) {
      const from = sty ? sty.scenes.slice() : Array.from({ length: SCENES }, (_, i) => i).filter((i) => i !== PIC_SCENE);
      const ok = from.filter((k) => k !== sceneB), k = ok.length ? ok[Math.floor(Math.random() * ok.length)] : sceneB;
      sceneA = sceneB; sceneB = k; scene0 = frameN ? t : -1e9; sceneLen = GLIDE; nextScene = t + GLIDE + hold("sceneEvery");
    }
    if (sceneB === PIC_SCENE) { sceneA = sceneB = 0; }

    // this moment's row: the bands folded round the middle (bass there, highs to the sides); Music Speed: how often
    // (every other frame as it was made)
    for (let i = 0; i < 64 && i < levels.length; i++) { const d = levels[i] - lvMesh[i]; lvMesh[i] += d * Math.min(1, dt / (d > 0 ? 0.06 : 0.25)); }
    rowAcc += 0.5 * Math.max(0.25, Math.min(3, +C.speed || 1));
    frameN++;
    let rowsIn = 0;
    while (rowAcc >= 1 && rowsIn < 3) { rowAcc -= 1; rowsIn++; }
    if (rowAcc > 1) rowAcc = 1;
    {
      const mid = (COLS - 1) / 2;
      for (let c = 0; c < COLS; c++) {
        const f = Math.abs(c - mid) / mid;                     // 0 in the middle .. 1 at the sides
        const b = Math.min(levels.length - 1, Math.floor(f ** 1.4 * (levels.length - 1)));
        liveRow[c] = Math.min(1, lvMesh[Math.min(63, b)] ** 1.3 * 1.15);
      }
    }
    for (let q = 0; q < rowsIn; q++) { hist.copyWithin(COLS, 0, COLS * (ROWS - 1)); hist.set(liveRow); }
    {
      const ph = Math.max(0, Math.min(1, rowAcc));             // (how far on to the next row)
      for (let i = 0; i < COLS * ROWS; i++) histV[i] = hist[i] + ((i < COLS ? liveRow[i] : hist[i - COLS]) - hist[i]) * ph;
    }
    let energy = 0;
    for (let i = 0; i < 24; i++) energy += levels[i];
    energy /= 24;
    eSoft += (energy - eSoft) * (1 - Math.pow(0.5, dt / 0.3));
    const settle = 1 - Math.pow(0.5, dt / 1.2);              // (half way there every 1.2 s)
    for (const k in mTo) motion[k] += (mTo[k] - motion[k]) * settle;
    // a beat: the mesh swells a little, quickly but not in one frame
    // (since 2026-12-11, the user's "Waves still flickers": no spin on a beat any more (each beat twisted the whole screen),
    // and the swell eased in over 0.15 s and a third the size; the turning steady, a little faster with the music, eased)
    if (beat) kickTo = Math.min(1, kickTo + beat * 0.5);
    kickTo *= Math.pow(0.02, dt);
    kick += (kickTo - kick) * Math.min(1, dt / 0.15);
    yaw += motion.yaw * (0.8 + 0.4 * eSoft) * dt * C.camera;
    // (the tilt and roll by phases moved on each frame: a change of speed carries on from where they are)
    pPh += motion.pitchSpeed * dt * C.camera; rPh += 0.07 * dt * C.camera;
    pitch = 0.35 + motion.pitchAmp * Math.sin(pPh);
    roll = motion.rollAmp * Math.sin(rPh);

    const m = morphAt(t), sA = SHAPES[shapeA], sB = SHAPES[shapeB];
    // (a shape with its own camera: that, as it comes in; the usual, as it goes)
    // (since 2026-12-11, the user's: "the shapes should morph, not camera spin": a shape with its own camera is turned to
    // face the camera, its own camera's yaw as seen from where the camera is (offA, offB), and its own framing (tx, ty,
    // tz) its own; the camera itself never swings round to it. So a change is the points moving from one shape to the
    // next. Its tilt, roll and distance still eased to its own over the change (a tilt or a zoom, not a turn))
    const camB = sB.cam ? sB.cam(t) : null, camA = sA.cam ? sA.cam(t) : null, cam = camB || camA, ck = camB ? (camA ? 1 : m) : camA ? 1 - m : 0;
    // (both with their own: eased from the one to the other over the change; 2026-12-14, it swapped at the half way, the
    // whole picture jumping in one frame, Bobsleigh to Barrel Wave an eighth of the screen)
    const mix = (k, v) => { if (!cam || k === "yaw") return v; const to = camB && camA ? camA[k] + (camB[k] - camA[k]) * m : cam[k]; return v + (to - v) * ck; };
    const offA = camA ? camA.yaw - yaw : 0, offB = camB ? camB.yaw - yaw : 0;
    const fa = { c: Math.cos(offA), s: Math.sin(offA), tx: camA ? camA.tx : 0, ty: camA ? camA.ty : 0, tz: camA ? camA.tz : 0 };
    const fb = { c: Math.cos(offB), s: Math.sin(offB), tx: camB ? camB.tx : 0, ty: camB ? camB.ty : 0, tz: camB ? camB.tz : 0 };   // (yaw the short way round: it adds up as the camera turns, hundreds of radians after a while, and going from that to a shape's own camera spun everything round many times as the shape changed, 2026-12-11, the user's)
    const yawV = yaw, pitchV = mix("pitch", pitch), rollV = mix("roll", roll);
    const cy = Math.cos(yawV), sy = Math.sin(yawV), cp = Math.cos(pitchV), sp = Math.sin(pitchV), cr = Math.cos(rollV), sr = Math.sin(rollV);
    const W = canvas.width, H = canvas.height, aspect = W / H;
    const scale = 1 + kick * 0.04 * (1 - ck), dist = mix("dist", motion.dist - kick * 0.08), f = 1.9;
    const moodEase = 1 - Math.pow(0.5, dt / 1.5);
    for (let i = 0; i < 4; i++) mood[i] += (moodTo[i] - mood[i]) * moodEase;
    hueVel = hueVel * Math.pow(0.15, dt) + (beat || 0) * 0.15 * C.hueSpeed;   // (0.4 to 2026-12-11: each beat swung a whole scene's colours round, flickering)
    if (C.hueSpeed > 0) hueRun = (hueRun + ((0.04 + 0.3 * energy) * C.hueSpeed + hueVel) * dt) % 1;
    else hueRun += ((hueRun > 0.5 ? 1 : 0) - hueRun) * moodEase;      // (at 0: back to the base colour)
    const hue = hueNow(t) + hueRun;
    const pal = typeof VizPal === "undefined" ? null : themeCol ? "theme:" + th.id : C.palette && C.palette !== "hues" && C.palette !== "theme" ? C.palette : null;   // (a palette's own colours)
    const chase = Math.floor(t * 1.6);                    // (the fairy lights' colours move along a step)
    const palCol = (p, sat, out) => {
      const c = VizPal.at(pal, p, true), l = (c[0] + c[1] + c[2]) / 765;
      for (let i = 0; i < 3; i++) out[i] = Math.max(0, Math.min(1, l + (c[i] / 255 - l) * sat));
      return out;
    };
    const cl = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
    // a point's colour by the colours' kind (MOODS' 5th value): the hue or palette at pos, u across, v back in time, h the music
    // (base: the hue or palette at p, its saturation by s; into out. Made once a frame, not for every point: audit L29)
    const base0 = (p, s, h, out) => (pal ? palCol(p, C.sat * s, out) : hsv(p, Math.min(1, mood[3] * (0.95 - h * 0.3) * C.sat * s), 1, out));
    const colKind = (kind, pos, u, v, h, row, out) => {
      if (kind === 1) { out[0] = cl(1.15 - v * 0.9); out[1] = cl(1 - v * 3.5 + h * 0.4); out[2] = cl(0.85 - v * 12 + h * 0.3); return out; }   // Ember Trail
      if (kind === 2) { base0(pos, 1, h, out); const w = ease((h - 0.55) / 0.4); for (let i = 0; i < 3; i++) out[i] += (1 - out[i]) * w; return out; }   // White Peaks
      if (kind === 3) { const b = Math.floor(v * 7), o = base0(hue + b * 0.13 + mood[0] * Math.abs(2 * u - 1) * 0.3, 1, h, out), d = b % 2 ? 1 : 0.35;   // Bands
        o[0] *= d; o[1] *= d; o[2] *= d; return o; }
      if (kind === 4) { const d = row % 2 ? 1 : 0.7; out[0] = (0.2 + h * 0.5) * d; out[1] = d; out[2] = (0.25 + h * 0.3) * d; return out; }   // Old Monitor
      if (kind === 5) return base0(pos, 0.38, h, out);                                                       // Pastels
      if (kind === 6) { const w = ease((h - 0.25) / 0.2), a = base0(hue, 1, h, out), a0 = a[0], a1 = a[1], a2 = a[2], b = base0(hue + 0.5, 1, h, out);   // Two Colours
        out[0] = a0 + (b[0] - a0) * w; out[1] = a1 + (b[1] - a1) * w; out[2] = a2 + (b[2] - a2) * w; return out; }
      const o = base0(pos, 1, h, out);
      if (kind === 7) for (let i = 0; i < 3; i++) o[i] = 1 - 0.6 * o[i];                           // Ink On Paper: taken away from the paper
      return o;
    };
    const ink = (kindW > 0.5 ? kindB : kindA) === 7;
    // (whether each of the two shapes on is a round one, its two edges meeting: found the first time it's on)
    for (const n of [shapeA, shapeB]) if (round[n] === undefined) {
      const sf = SHAPES[n];
      round[n] = [[0.3, 0.2], [0.7, 0.6]].every(([v, h]) => { const p = sf(0, v, h), q = sf(1, v, h);
        return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 1e-3; });
    }
    const rA = round[shapeA], rB = round[shapeB];
    if (rA || rB) {                                        // the music, smoothed: round (48 columns, the 49th the 1st again), then back in time
      const NC = COLS - 1, RC = 6, RR = 3;
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < NC; c++) {
        let sum = 0;
        for (let d = -RC; d <= RC; d++) sum += histV[r * COLS + ((c + d + NC) % NC)] * (RC + 1 - Math.abs(d));
        sTmp[r * COLS + c] = sum / ((RC + 1) * (RC + 1));
      }
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < NC; c++) {
        let sum = 0, wt = 0;
        for (let d = -RR; d <= RR; d++) { const rr = r + d; if (rr < 0 || rr >= ROWS) continue; const w = RR + 1 - Math.abs(d); sum += sTmp[rr * COLS + c] * w; wt += w; }
        smooth[r * COLS + c] = sum / wt;
      }
      for (let r = 0; r < ROWS; r++) smooth[r * COLS + NC] = smooth[r * COLS];
    }
    const swap = !!(sA.rigid || sB.rigid);
    const rangerColour = (m < 0.5 ? sA : sB).rangerColour;
    const coinPulse = 0.45 + 0.55 * Math.min(1, energy + kick);
    // (both shapes still asked for every point, even one not showing: some keep their own state from call to call, and
    // skipping them changed how they looked later. Only the arrays are made once)
    let k = 0;
    for (let r = 0; r < ROWS; r++) {
      const v = r / (ROWS - 1);
      for (let c = 0; c < COLS; c++) {
        const u = c / (COLS - 1), h0 = histV[r * COLS + c], hs = smooth[r * COLS + c], hA = rA ? hs : h0, hB = rB ? hs : h0, h = hA + (hB - hA) * m;
        const p = mixPoint(facing(sA(u, v, hA), fa, ptA), facing(sB(u, v, hB), fb, ptB), m, swap, mixed), gl4 = p[3], vis = p[4];
        let x = p[0] * scale, y = p[1] * scale, z = p[2] * scale;
        let x1 = x * cy - z * sy, z1 = x * sy + z * cy;                     // turn
        let y1 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;                   // tilt
        const x2 = x1 * cr - y1 * sr, y2 = x1 * sr + y1 * cr;               // roll
        const zr = z2 + dist, zz = Math.max(0.12, zr), near = cam || dist < 2.5 ? Math.max(0, Math.min(1, (zr - 0.5) / 0.35)) : 1;   // (too near: not drawn)
        verts[k++] = (x2 * f / zz) / Math.max(1, aspect);
        verts[k++] = (y2 * f / zz) * Math.min(1, aspect);
        // brighter where the music's loud, fading back in time and with distance
        const fog = Math.max(0, Math.min(1, 1.6 - zz * 0.32 * (1 - 0.5 * ck))) * near;
        const br = (0.3 + h * 1.4 + gl4 * 0.9) * (1 - v * 0.75 * (1 - gl4 * 0.6)) * fog * C.bright * vis;
        const pos = hue + mood[0] * Math.abs(2 * u - 1) + mood[1] * v + mood[2] * h;
        let col = rangerColour;
        if (!col) {
          col = colKind(kindB, pos, u, v, h, r, colOut);
          if (kindW < 1) { const a = colKind(kindA, pos, u, v, h, r, colOld); for (let i = 0; i < 3; i++) col[i] = a[i] + (col[i] - a[i]) * kindW; }
        }
        const li = xmas && vis > 0.05 ? lightAt[r * COLS + c] : -1;     // (never on a solid's hidden points: lit, the lines to them showed, 2026-12-02)
        if (rangerColour) {
          const glow = coinPulse * Math.min(1, br);
          verts[k++] = col[0] * glow; verts[k++] = col[1] * glow; verts[k++] = col[2] * glow;
        } else if (li >= 0) {                                     // a fairy light: twinkling, whatever the music
          const L = lights[li], lc = LIGHT_COLOURS[(L.k + chase) % LIGHT_COLOURS.length];
          const lb = (0.5 + 2.2 * (0.5 + 0.5 * Math.sin(t * L.sp + L.ph))) * Math.max(0.15, fog) * C.bright;
          verts[k++] = lc[0] * lb; verts[k++] = lc[1] * lb; verts[k++] = lc[2] * lb;
        } else { verts[k++] = col[0] * br; verts[k++] = col[1] * br; verts[k++] = col[2] * br; }
        // (never black, 2026-12-14, the user's: every point showing at least MIN_BR at its brightest colour, its own colour
        // kept (a dark one lifted, none at all grey); a solid's hidden points and those too near still not drawn)
        const mn = vis > 0 && near > 0 ? MIN_BR * Math.min(1, vis / 0.1) * near : 0;   // (a shape dimmed, Iceberg under the water: the floor too; only a solid's edge fading out goes to nothing)
        if (mn > 0) { const q = k - 3, mx = Math.max(verts[q], verts[q + 1], verts[q + 2]);
          if (mx < mn) { if (mx > 1e-4) { const sc = mn / mx; verts[q] *= sc; verts[q + 1] *= sc; verts[q + 2] *= sc; } else verts[q] = verts[q + 1] = verts[q + 2] = mn; } }
        verts[k++] = vis > 0 ? Math.min(1, h * 1.2) * Math.min(1, vis) : 0;
      }
    }

    // (a C&C tower fully on: where its tip is on the screen, for the theme's effects to fire its weapon from)
    const onS = m >= 0.5 ? sB : sA;
    if (onS.gun && (m > 0.95 || m < 0.05) && typeof VizTheme !== "undefined" && VizTheme.gun) {
      const gi = (onS.gun.r * COLS + onS.gun.c) * 6; VizTheme.gun({ x: (verts[gi] + 1) / 2, y: (1 - verts[gi + 1]) / 2, kind: onS.gun.kind });
    }
    gl.viewport(0, 0, W, H);
    gl.enable(gl.BLEND);
    // the background over the last frame: the trails
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(pBg);
    const kNow = kindW > 0.5 ? kindB : kindA;
    // (the colours' opposite; in a theme its own sky; Ember Trail's red, Old Monitor's green)
    const bh = themeCol ? th.sky : kNow === 1 ? 0.02 : kNow === 4 ? 0.33 : hue + 0.5;
    const bgv = C.bg / 0.3;                                // (0.3: as it was made)
    hsv(bh, 0.7, Math.min(0.7, (0.13 + eSoft * 0.08) * bgv), bg1);
    hsv(bh + 0.08, 0.8, Math.min(0.4, 0.02 * bgv), bg2);
    const inkW = (kindB === 7 ? kindW : 0) + (kindA === 7 ? 1 - kindW : 0);   // (Ink On Paper: the paper, coming or going)
    if (inkW > 0) {
      hsv(bh, 0.1, 0.93, scA); hsv(bh + 0.05, 0.18, 0.8, scB);
      for (let i = 0; i < 3; i++) { bg1[i] += (scA[i] - bg1[i]) * inkW; bg2[i] += (scB[i] - bg2[i]) * inkW; }
    }
    gl.uniform3fv(bp.c1, bg1); gl.uniform3fv(bp.c2, bg2);
    // trails: so much fading a second (at 60 frames a second, 0.3 a frame at the middle setting)
    const fade = 1 - Math.pow(1 - (0.5 - 0.4 * C.trails), Math.min(6, dt * 60));
    gl.uniform1f(bp.fade, fade);
    gl.uniform1f(bp.t, t);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(bp.p);
    gl.vertexAttribPointer(bp.p, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disableVertexAttribArray(bp.p);
    // the scene behind, added in as much as the background fades each frame (so it settles at its strength); on the
    // paper, taken away instead
    if (scOn) {
      const kUp = 1 - Math.pow(0.5, dt / 0.2), kDn = 1 - Math.pow(0.5, dt / 0.4);
      for (let i = 0; i < 32; i++) { const raw = Math.max(levels[2 * i] || 0, levels[2 * i + 1] || 0); lvSoft[i] += (raw - lvSoft[i]) * (raw > lvSoft[i] ? kUp : kDn); const v = Math.min(255, Math.round(255 * lvSoft[i])); lvBytes[4 * i] = lvBytes[4 * i + 1] = lvBytes[4 * i + 2] = v; lvBytes[4 * i + 3] = 255; }
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, lvTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 32, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, lvBytes);
      gl.activeTexture(gl.TEXTURE0);
      const sc = sceneClock(t), kM = ease((t - scene0 - 0.4) / sceneLen);   // (0.4 s: the new one's program made ready meanwhile)
      const sb = Math.min(1, Math.max(0, +C.sceneAmt)) * fade * Math.min(1.5, C.bright) * (inkW > 0.5 ? 0.6 : 1);
      if (kNow === 1) { hsv(0.07, 0.9, 0.6, scA); hsv(0, 0.9, 0.45, scB); }
      else if (kNow === 4) { hsv(0.33, 0.8, 0.5, scA); hsv(0.36, 0.6, 0.3, scB); }
      else if (pal) { palCol(hue, C.sat, scA); palCol(hue + 0.4, C.sat, scB); for (let i = 0; i < 3; i++) { scA[i] *= 0.55; scB[i] *= 0.45; } }
      else { hsv(hue, 0.7 * Math.min(1, C.sat), 0.55, scA); hsv(hue + 0.35, 0.7 * Math.min(1, C.sat), 0.45, scB); }
      gl.blendFunc(gl.ONE, gl.ONE);
      if (inkW > 0.5) gl.blendEquation(gl.FUNC_REVERSE_SUBTRACT);
      if (kM < 0.999) sceneProg(sceneB);
      // (each scene that shows, as much of it as shows: the one going and the one coming, and each at the clock's two times
      // while it's about to wrap; nearly always just one)
      for (const [k, part] of [[sceneB, kM], [sceneA, 1 - kM]]) for (const [tu, w] of [[sc[0], 1 - sc[1]], [sc[0] - sc[2], sc[1]]]) {
        const a = part * w;
        if (a < 0.002) continue;
        const U = sceneProg(k).look();
        gl.useProgram(U.prog);
        gl.uniform1i(U.lv, 1); gl.uniform1f(U.tu, tu); gl.uniform1f(U.asp, aspect); gl.uniform1f(U.e, Math.min(1, eSoft * 1.5));
        gl.uniform1f(U.amt, sb * a); gl.uniform3fv(U.cA, scA); gl.uniform3fv(U.cB, scB);
        gl.enableVertexAttribArray(U.p);
        gl.vertexAttribPointer(U.p, 2, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.disableVertexAttribArray(U.p);
      }
    }
    // the mesh, its lines adding up into a glow (on the paper: ink, taken away)
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.blendEquation(ink ? gl.FUNC_REVERSE_SUBTRACT : gl.FUNC_ADD);
    gl.useProgram(pLine);
    // (each frame's lines as bright as that frame faded the last: the glow is the lines adding up through the trails,
    // so a slow frame (faded nearly twice as much) dimmed the whole picture for a frame and a fast one lit it; uneven
    // frames flickered it all like a faulty light. 2026-12-14, the user's. Even across 30, 60 and 144 frames a second too)
    const glow = Math.min(4, fade / (0.5 - 0.4 * C.trails));
    if (Math.abs(glow - 1) > 1e-6) for (let i = 0; i < COLS * ROWS * 6; i += 6) { verts[i + 2] *= glow; verts[i + 3] *= glow; verts[i + 4] *= glow; }
    gl.bindBuffer(gl.ARRAY_BUFFER, vbuf);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(lp.p); gl.enableVertexAttribArray(lp.c); gl.enableVertexAttribArray(lp.w);
    gl.vertexAttribPointer(lp.p, 2, gl.FLOAT, false, 24, 0);
    gl.vertexAttribPointer(lp.c, 3, gl.FLOAT, false, 24, 8);
    gl.vertexAttribPointer(lp.w, 1, gl.FLOAT, false, 24, 20);
    gl.uniform2f(lp.off, 0, 0); gl.uniform1f(lp.wk, 0); gl.uniform1f(lp.dots, 0); gl.uniform1f(lp.ps, Math.max(2.5, Math.min(W, H) / 180));
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, onS.lineBuffer || ibuf);
    // The Spaceman's first contour is the lip surface, packed at the start of the front row.
    if (onS.frontFanCount) gl.drawArrays(gl.TRIANGLE_FAN, 0, onS.frontFanCount);
    // Lines (the usual shapes only; a theme's keep their own): the grid, fewer, across or along, dots, or dots and lines
    const styled = !onS.lineBuffer && !swap && USUAL.indexOf(shapeB) >= 0 && (m >= 1 || USUAL.indexOf(shapeA) >= 0);
    const lk = !styled ? "grid" : C.lines && C.lines !== "auto" && LINE_KINDS.indexOf(C.lines) >= 0 ? C.lines : onS.lines || linesNow;
    const ribbon = W > 1300 && ribbonReady();
    const lines = () => {
      if (onS.lineBuffer) gl.drawElements(gl.LINES, onS.lineCount || nIdx, gl.UNSIGNED_SHORT, 0);
      else if (lk === "fewer") { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibufF); gl.drawElements(gl.LINES, nIdxF, gl.UNSIGNED_SHORT, 0); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibuf); }
      else if (lk === "across") gl.drawElements(gl.LINES, nAcross, gl.UNSIGNED_SHORT, 0);
      else if (lk === "along") gl.drawElements(gl.LINES, nIdx - nAcross, gl.UNSIGNED_SHORT, nAcross * 2);
      else if (lk !== "dots") gl.drawElements(gl.LINES, onS.lineCount || nIdx, gl.UNSIGNED_SHORT, 0);
    };
    // (as wide for the screen as they were at 1080 pixels across, and no thinner)
    const wide = Math.max(1, W / 1250), step = ribbon ? wide : 1;
    if (ribbon && lk !== "dots") {
      const I = onS.lineBuffer ? onS.lineIdx : lk === "fewer" ? idxF : idx, i0 = lk === "along" ? nAcross : 0, i1 = lk === "across" ? nAcross : I.length;
      const n = Math.min(ribMost, (i1 - i0) >> 1);
      for (let i = 0, q = 0; i < n; i++) {
        const a = I[i0 + 2 * i] * 6, b = I[i0 + 2 * i + 1] * 6;
        for (let e = 0; e < 4; e++) {                          // (its four corners; at the far end the line runs the other way, so the sides swap)
          const u = e < 2 ? a : b, o = e < 2 ? b : a;
          ribV[q++] = verts[u]; ribV[q++] = verts[u + 1]; ribV[q++] = verts[o]; ribV[q++] = verts[o + 1]; ribV[q++] = e === 0 ? 1 : e === 1 ? -1 : e === 2 ? 2 : -2;
          ribV[q++] = verts[u + 2]; ribV[q++] = verts[u + 3]; ribV[q++] = verts[u + 4]; ribV[q++] = verts[u + 5];
        }
      }
      gl.useProgram(pRib);
      gl.bindBuffer(gl.ARRAY_BUFFER, ribBuf); gl.bufferData(gl.ARRAY_BUFFER, ribV.subarray(0, n * 36), gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ribIdx);
      const at = [[rb.p, 2, 0], [rb.o, 2, 8], [rb.s, 1, 16], [rb.c, 3, 20], [rb.w, 1, 32]];
      for (const [l, k, o] of at) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, k, gl.FLOAT, false, 36, o); }
      gl.uniform2f(rb.px, 2 / W, 2 / H); gl.uniform1f(rb.wide, wide);
      const go = (x, y, wk) => { gl.uniform2f(rb.off, x, y); gl.uniform1f(rb.wk, wk); gl.drawElements(gl.TRIANGLES, n * 6, gl.UNSIGNED_SHORT, 0); };
      go(0, 0, 0);
      const wk = C.thick === "thick" ? 0 : 1;
      if (C.thick !== "thin") { go(2 * step / W, 0, wk); go(0, 2 * step / H, wk); }
      for (const [l] of at) gl.disableVertexAttribArray(l);
      gl.useProgram(pLine);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbuf);
      gl.enableVertexAttribArray(lp.p); gl.enableVertexAttribArray(lp.c); gl.enableVertexAttribArray(lp.w);
      gl.vertexAttribPointer(lp.p, 2, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(lp.c, 3, gl.FLOAT, false, 24, 8); gl.vertexAttribPointer(lp.w, 1, gl.FLOAT, false, 24, 20);
    } else lines();
    // Line Thickness: Thicker When Loud (as it was made: Thin) draws them again a pixel over each way, as bright as the music there
    const thick = C.thick === "thin" || C.thick === "thick" ? C.thick : "loud";
    if (!ribbon && thick !== "thin" && lk !== "dots") {
      gl.uniform1f(lp.wk, thick === "loud" ? 1 : 0);
      gl.uniform2f(lp.off, 2 / W, 0); lines();
      gl.uniform2f(lp.off, 0, 2 / H); lines();
      gl.uniform2f(lp.off, 0, 0); gl.uniform1f(lp.wk, 0);
    }
    if (lk === "dots" || lk === "both") { gl.uniform1f(lp.dots, 1); gl.drawArrays(gl.POINTS, 0, COLS * ROWS); gl.uniform1f(lp.dots, 0); }
    gl.disableVertexAttribArray(lp.p); gl.disableVertexAttribArray(lp.c); gl.disableVertexAttribArray(lp.w);
    gl.blendEquation(gl.FUNC_ADD);
    // the song's title and cover: once each play (gate), in and out with an effect
    const Fl = VizCfg.c.flow || {}, was = song.stage;
    if (typeof vizSongStep === "function") vizSongStep(song, dt, Fl.fade, Fl.hold, Fl.wait); else song.stage = 0;
    const inCorner = Fl.hideWithInfo && cornerInfo;
    const showTitle = C.title !== false && !inCorner, showArt = C.art !== false && artOk && !inCorner;
    if (was === 1 && song.stage !== 1) {
      if (gate && !gate(showTitle || showArt)) { song.stage = 0; song.melt = 1; }
      else { let f = still() ? 6 : Math.floor(Math.random() * 6); if (f === song.fxIn && f !== 6) f = (f + 1 + Math.floor(Math.random() * 5)) % 6; song.fxIn = f; }
    }
    if (song.stage === 4 && was !== 4) song.fxOut = song.fxIn;   // (they go the way they came)
    if (song.melt < 1 && (showTitle || showArt)) {
      const fx = song.stage === 4 ? song.fxOut : song.fxIn, sc = 1 / Math.max(1, aspect);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(pSong);
      gl.uniform1f(tp.melt, song.melt); gl.uniform1f(tp.fx, fx === 6 ? 0 : fx); gl.uniform1f(tp.tm, t % 600); gl.uniform1i(tp.tx, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.enableVertexAttribArray(tp.p);
      gl.vertexAttribPointer(tp.p, 2, gl.FLOAT, false, 0, 0);
      gl.activeTexture(gl.TEXTURE0);
      if (showArt) { gl.bindTexture(gl.TEXTURE_2D, artTex); gl.uniform4f(tp.box, 0, showTitle ? 0.22 : 0, 0.3 * sc, 0.3 * sc * aspect); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
      if (showTitle) { gl.bindTexture(gl.TEXTURE_2D, titleTex); gl.uniform4f(tp.box, 0, -0.56, 0.72 * sc, 0.36 * sc * aspect); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
      gl.disableVertexAttribArray(tp.p);
    }
  }
  // the canvas given another size, what's on it kept (its trails are its own last frame: a new size blanks it)
  let keepTex = null, pKeep = null, keepU = null, keepP = -1;
  function resize(w, h) {
    if (canvas.width === w && canvas.height === h) return;
    const ow = canvas.width, oh = canvas.height, keep = frameN > 0 && ow > 1 && oh > 1;
    if (keep) {
      if (!pKeep) {
        pKeep = prog(SCENE_VS, `precision mediump float; uniform sampler2D img; varying vec2 uv; void main() { gl_FragColor = vec4(texture2D(img, uv * 0.5 + 0.5).rgb, 1.0); }`);
        keepU = gl.getUniformLocation(pKeep, "img"); keepP = gl.getAttribLocation(pKeep, "p");
      }
      gl.activeTexture(gl.TEXTURE0);
      keepTex = texture(1, 1);
      gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGB, 0, 0, ow, oh, 0);
    }
    canvas.width = w; canvas.height = h;
    if (!keep) return;
    gl.viewport(0, 0, w, h); gl.disable(gl.BLEND);
    gl.useProgram(pKeep); gl.uniform1i(keepU, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(keepP); gl.vertexAttribPointer(keepP, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disableVertexAttribArray(keepP);
    gl.deleteTexture(keepTex); made.delete(keepTex); keepTex = null;
  }
  function ribbonReady() {
    if (pRib) return true;
    if (pRib === false) return false;
    pRib = prog(RIBBON_VS, RIBBON_FS);
    if (gl.getProgramParameter(pRib, gl.LINK_STATUS) === false) { pRib = false; return false; }
    rb = {}; for (const k of ["p", "o", "s", "c", "w"]) rb[k] = gl.getAttribLocation(pRib, k);
    for (const k of ["off", "px", "wk", "wide"]) rb[k] = gl.getUniformLocation(pRib, k);
    ribMost = 16383; ribV = new Float32Array(ribMost * 36);   // (as many as 16-bit numbers reach; the fullest shape has about 3,500)
    const I = new Uint16Array(ribMost * 6);
    for (let i = 0; i < ribMost; i++) { const b = i * 4; I.set([b, b + 1, b + 2, b, b + 2, b + 3], i * 6); }
    ribBuf = make("Buffer"); ribIdx = make("Buffer");
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ribIdx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, I, gl.STATIC_DRAW);
    return true;
  }
  function linePick() { let r = Math.random(); for (let i = 0; i < LINE_KINDS.length; i++) { r -= LINE_ODDS[i]; if (r < 0) return LINE_KINDS[i]; } return "grid"; }
  // (one picked by hand: in 1.2 s, 2026-12-11, after G-Force's; the usual 3.5 s)
  let morphLen = 3.5;
  function morphAt(t) { return ease((t - morph0) / morphLen); }
  // one point of the two shapes mid-change (m: 0 the one going, 1 the one coming): [x, y, z, brightness, shown]. As a rule
  // each point slides from the one to the other (a morph); with a KISS face or logo (rigid) either side, no point is ever
  // between the two: the one going shrinks a little and fades out, whole, then the one coming grows in, whole (2026-11-25)
  // (out: an array to put it in, else a new one)
  // a shape's point framed by its own camera (fo: facing's turn and framing, from draw), into out; one with no own camera
  // as it is
  const ptA = [0, 0, 0, 0, 1], ptB = [0, 0, 0, 0, 1];
  function facing(q, fo, out) {
    if (fo.c === 1 && fo.s === 0 && !fo.tx && !fo.ty && !fo.tz) return q;
    const x = q[0] - fo.tx, y = q[1] - fo.ty, z = q[2] - fo.tz;
    out[0] = x * fo.c - z * fo.s; out[1] = y; out[2] = x * fo.s + z * fo.c; out[3] = q[3] || 0; out[4] = q.length > 4 ? q[4] : 1;
    return out;
  }
  function mixPoint(a, b, m, swap, out) {
    const o = out || [0, 0, 0, 0, 0];
    if (swap) {
      const going = m < 0.5, q = going ? a : b, k = going ? 1 - 2 * m : 2 * m - 1, s = 0.7 + 0.3 * k;
      o[0] = q[0] * s; o[1] = q[1] * s; o[2] = q[2] * s; o[3] = q[3] || 0; o[4] = (q.length > 4 ? q[4] : 1) * k;
      return o;
    }
    const va = a.length > 4 ? a[4] : 1;                                                    // (a solid's hidden parts: not)
    o[0] = a[0] + (b[0] - a[0]) * m; o[1] = a[1] + (b[1] - a[1]) * m; o[2] = a[2] + (b[2] - a[2]) * m;
    o[3] = (a[3] || 0) + ((b[3] || 0) - (a[3] || 0)) * m; o[4] = va + ((b.length > 4 ? b[4] : 1) - va) * m;   // (a theme's picture: brighter)
    return o;
  }
  function hueNow(t) {
    let d = hueB - hueA; d -= Math.round(d);                // (the short way round)
    return hueA + d * ease((t - hueT0) / hueDur);
  }

  // title(name, artist), art(img), gate(f), cornerInfo(on), songAway(), songNow(): the song's title and cover, as Flow's.
  // look(): what's showing now, for Saved Lists (vizWavesLook's order): the colours, base colour, palette, scene, lines, style
  return { draw, lost: () => gl.isContextLost(), resize, title, art, gate: (f) => { gate = f; }, cornerInfo: (on) => { cornerInfo = !!on; },
    songAway: () => { if (song.stage >= 2) { song.stage = 0; song.melt = 1; } }, songNow: () => ({ stage: song.stage, melt: song.melt, fxIn: song.fxIn, fxOut: song.fxOut }),
    look: () => { const C = VizCfg.c.waves;
      return [C.mood >= 0 ? +C.mood : moodNow, +C.hue, String(C.palette || "theme"), C.scene === -1 || C.scene === undefined ? sceneB : +C.scene,
        C.lines && C.lines !== "auto" ? String(C.lines) : linesNow, C.style && C.style !== "any" ? String(C.style) : styleNow || "off"]; },
    sceneNow: () => ({ a: sceneA, b: sceneB, style: styleNow, lines: linesNow, mood: moodNow }),
    // (what's showing, by its Control Panel's rows (vizWavesPanelRows), 2026-12-11; the palette and base colour as set)
    now: () => { const C = VizCfg.c.waves;
      return { shape: USUAL.indexOf(shapeB) >= 0 ? USUAL.indexOf(shapeB) : VIZ_MESH_HELD + shapeB, mood: moodNow, palette: C.palette && C.palette !== "theme" ? String(C.palette) : -1, hue: -1,
        style: styleNow || "off", scene: C.scene === -2 || !(C.sceneAmt > 0) ? -2 : sceneB, lines: linesNow }; },
    free, held: () => made.size, next: (only) => { shapeBack = -1; nextShape = 0; if (!only) nextMotion = nextColour = nextScene = 0; },
    prev: () => { if (shapeBack < 0 && shapeHist.length) { shapeBack = shapeHist.pop(); nextShape = 0; } },   // (back to the one before)
    showing: () => (USUAL.indexOf(shapeB) >= 0 ? USUAL.indexOf(shapeB) : VIZ_MESH_HELD + shapeB),   // (the one up, as its Shape setting's value: the menu's)
    shape: () => shapeB, watchShape: (f) => { onShape = f; } };   // (next(true): just the shape)
}
