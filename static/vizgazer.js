"use strict";
// Star Gazer (2026-12-19, the user's: "slow pan of starry sky, like a timelapse filmed overnight. Include small shooting
// stars"): the night sky turning round the celestial pole over a dark skyline, and now and then a small
// shooting star. The camera stands still, as on a tripod (the user, the same day: "static landscape, moving sky. Like a real
// timelapse"); Camera: Slow Pan is the choice for it to drift too.
// - The sky is a real dome, not a picture: every star has its place on it, and it turns round the pole as the Earth does,
//   so there's no loop to see. The brightest (VIZ_GAZER_STARS) are where they really are, near enough (the Southern Cross,
//   the Pointers, Scorpius, Orion, the Plough...), the thousands of faint ones made up, thicker along the Milky Way and in
//   clusters. The Southern Sky is seen from Brisbane's latitude, the Northern Sky from 45 north. Looking: East (the usual:
//   the stars rise and climb across, as most timelapses are filmed), West (they come down and set), or Pole (they wheel round it).
// - WebGL (where there's none, Bars instead, as Pipes): all the stars are one draw from one buffer that never changes
//   (about 450 KB), turned and twinkled by the graphics chip; the Milky Way is painted once into a small picture and laid
//   round the dome. So no big canvases (the iPhone's memory), and the same few draws a frame however many stars.
// - The music, gently: each star's twinkle and the Milky Way's glow follow their part of the sound, smoothed over a second
//   or so; a strong beat can bring a shooting star, never more than one every VIZ_GAZER_GAP s. No flashes.
// - With Reduce Motion on: slower, no pan, no twinkle, and no shooting stars on the beat.
// - A theme's effects (snow, flyers...) aren't drawn over it (the user's, 2026-12-19): just the sky.
// Runs on the TVs too (Chrome 63): no ?. or ??, no catch without its (e).
// VizGazer(canvas, opts) -> { draw(levels: 64 bands 0..1, beat: 0..1), lost(), free(), quality(Q), stats() } or null.

// the bright stars: right ascension (hours), declination (degrees), magnitude, colour (B-V: below 0 blue, over 1 orange)
const VIZ_GAZER_STARS = [
  // the Southern Cross and the Pointers, Centaurus, Musca, Triangulum Australe
  [12.443, -63.1, 0.77, -0.24], [12.795, -59.69, 1.25, -0.23], [12.519, -57.11, 1.63, 1.59], [12.252, -58.75, 2.79, -0.2], [12.356, -60.4, 3.59, 1.42],
  [14.66, -60.83, -0.27, 0.71], [14.064, -60.37, 0.61, -0.23], [14.111, -36.37, 2.06, 1], [12.692, -48.96, 2.2, 0], [13.665, -53.47, 2.3, -0.22],
  [14.592, -42.16, 2.3, -0.19], [13.926, -47.29, 2.55, -0.22], [12.139, -50.72, 2.6, -0.12], [13.343, -36.71, 2.75, 0.04],
  [12.62, -69.14, 2.7, -0.2], [12.771, -68.11, 3.05, -0.18], [16.811, -69.03, 1.92, 1.44], [15.919, -63.43, 2.85, 0.29], [15.315, -68.68, 2.9, 0],
  // Carina, Vela, Puppis
  [6.399, -52.7, -0.74, 0.15], [9.22, -69.72, 1.67, 0.07], [8.375, -59.51, 1.86, 1.2], [9.285, -59.28, 2.2, 0.19], [10.716, -64.39, 2.76, -0.22], [9.785, -65.07, 3, 0.27],
  [8.158, -47.34, 1.78, -0.22], [8.745, -54.71, 1.96, 0.04], [9.133, -43.43, 2.2, 1.66], [9.369, -55.01, 2.5, -0.18], [10.78, -49.42, 2.7, 0.9],
  [8.06, -40, 2.25, -0.27], [7.286, -37.1, 2.7, 1.62], [8.126, -24.3, 2.8, 0.43], [6.832, -50.61, 2.9, 1.2],
  // Scorpius, Sagittarius, Ara, Lupus
  [16.49, -26.43, 1.06, 1.83], [16.005, -22.62, 2.32, -0.12], [16.091, -19.81, 2.6, -0.07], [15.981, -26.11, 2.9, -0.19], [16.353, -25.59, 2.9, 0.13], [16.598, -28.22, 2.8, -0.25],
  [16.836, -34.29, 2.29, 1.15], [16.864, -38.05, 3, -0.2], [16.91, -42.36, 3.6, 1.37], [17.203, -43.24, 3.3, 0.41], [17.622, -43, 1.87, 0.4], [17.793, -40.13, 3, 0.5],
  [17.708, -39.03, 2.4, -0.22], [17.56, -37.1, 1.62, -0.22], [17.512, -37.3, 2.7, -0.22],
  [18.403, -34.38, 1.85, -0.03], [18.921, -26.3, 2.05, -0.2], [18.35, -29.83, 2.7, 1.38], [18.466, -25.42, 2.8, 1.04], [19.044, -29.88, 2.6, 0.08], [18.761, -26.99, 3.2, -0.1], [19.116, -27.67, 3.3, 1.2], [18.097, -30.42, 3, 1],
  [17.422, -55.53, 2.85, 1.46], [17.531, -49.88, 2.95, -0.17], [14.699, -47.39, 2.3, -0.2], [14.976, -43.13, 2.7, -0.22], [15.586, -41.17, 2.8, -0.2],
  // the rest of the far south
  [1.629, -57.24, 0.46, -0.16], [22.961, -29.62, 1.16, 0.09], [20.427, -56.74, 1.94, -0.2], [22.137, -46.96, 1.74, -0.13], [22.711, -46.88, 2.1, 1.6], [21.899, -37.36, 3, -0.12],
  [22.308, -60.26, 2.86, 1.39], [0.429, -77.25, 2.8, 0.62], [1.98, -61.57, 2.86, 0.28], [3.787, -74.24, 3.24, 1.62], [0.438, -42.31, 2.4, 1.09], [22.768, -81.38, 4.1, 0.2], [21.691, -77.39, 3.76, 1],
  // Orion, the Dogs, the Hare, the Dove and their neighbours
  [6.752, -16.72, -1.46, 0], [5.242, -8.2, 0.13, -0.03], [5.919, 7.41, 0.5, 1.85], [5.419, 6.35, 1.64, -0.22], [5.604, -1.2, 1.69, -0.18], [5.679, -1.94, 1.77, -0.2], [5.533, -0.3, 2.23, -0.2], [5.796, -9.67, 2.09, -0.17],
  [7.655, 5.22, 0.34, 0.42], [6.977, -28.97, 1.5, -0.21], [7.14, -26.39, 1.84, 0.68], [6.378, -17.96, 1.98, -0.23], [7.402, -29.3, 2.45, -0.08], [5.661, -34.07, 2.65, -0.12], [5.545, -17.82, 2.58, 0.21],
  [4.599, 16.51, 0.85, 1.54], [13.42, -11.16, 0.98, -0.23], [0.726, -17.99, 2.04, 1.02], [9.46, -8.66, 1.98, 1.44], [12.263, -17.54, 2.6, -0.11], [12.573, -23.4, 2.65, 0.89], [12.498, -16.52, 2.95, -0.05], [12.169, -22.62, 3, 1.33],
  // the Pleiades
  [3.791, 24.11, 2.87, -0.09], [3.819, 24.05, 3.6, -0.08], [3.747, 24.11, 3.7, -0.11], [3.763, 24.37, 3.87, -0.07], [3.772, 23.95, 4.2, -0.06], [3.753, 24.47, 4.3, -0.11],
  // the north: the Plough, the Little Bear, Cassiopeia, Cygnus, and the bright ones round them
  [2.53, 89.26, 1.98, 0.6], [11.062, 61.75, 1.79, 1.07], [11.031, 56.38, 2.37, -0.02], [11.897, 53.69, 2.44, 0], [12.257, 57.03, 3.31, 0.08], [12.9, 55.96, 1.77, -0.02], [13.399, 54.93, 2.23, 0.06], [13.792, 49.31, 1.86, -0.1],
  [14.845, 74.16, 2.08, 1.47], [15.345, 71.83, 3.05, 0.06], [0.675, 56.54, 2.23, 1.17], [0.153, 59.15, 2.27, 0.34], [0.945, 60.72, 2.4, -0.15], [1.43, 60.24, 2.68, 0.13], [1.907, 63.67, 3.37, -0.15],
  [20.69, 45.28, 1.25, 0.09], [20.37, 40.26, 2.2, 0.67], [20.77, 33.97, 2.5, 1.03], [19.75, 45.13, 2.87, -0.03], [19.512, 27.96, 3.1, 1.1], [18.616, 38.78, 0.03, 0], [19.846, 8.87, 0.77, 0.22],
  [17.943, 51.49, 2.23, 1.5], [21.31, 62.59, 2.5, 0.2], [23.656, 77.63, 3.2, 1.03], [3.405, 49.86, 1.8, 0.48], [3.136, 40.96, 2.1, -0.05], [5.278, 46, 0.08, 0.8], [5.992, 44.95, 1.9, 0.08], [5.438, 28.61, 1.65, -0.13],
  [0.14, 29.09, 2.06, -0.11], [1.162, 35.62, 2.05, 1.58], [2.065, 42.33, 2.1, 1.4], [2.12, 23.46, 2, 1.15], [7.755, 28.03, 1.14, 1], [7.577, 31.89, 1.58, 0.03], [6.629, 16.4, 1.9, 0],
  [10.14, 11.97, 1.35, -0.11], [10.333, 19.84, 2, 1.1], [11.818, 14.57, 2.14, 0.09], [14.261, 19.18, -0.05, 1.23], [15.578, 26.71, 2.2, 0], [17.582, 12.56, 2.08, 0.15], [21.736, 9.88, 2.4, 1.5], [23.079, 15.21, 2.5, -0.04], [23.063, 28.08, 2.4, 1.67], [0.221, 15.18, 2.83, -0.2]];
// never two shooting stars nearer together than this (seconds), however strong the beats
const VIZ_GAZER_GAP = 4;
// How long to the next shooting star by itself, in seconds (often: the setting, 0 none .. 1). At the usual 0.5, about one
// every 13 s.
function vizGazerWait(often, rnd) { return often > 0 ? VIZ_GAZER_GAP + (4 + 34 * Math.pow(1 - often, 1.6)) * (0.25 + 1.1 * rnd()) : Infinity; }
// Dusk To Dawn's light low in the sky, u (0..1) through its night: [in the west, in the east], each 0 (none)..1. It comes
// and goes smoothly: the last light fades in the west, hours of dark, the first light grows in the east, and that goes over
// into the next dusk without ever being day.
function vizGazerGlow(u) {
  const bump = (c, w) => { let d = Math.abs(u - c); d = Math.min(d, 1 - d) / w; return d >= 1 ? 0 : Math.pow(0.5 + 0.5 * Math.cos(Math.PI * d), 1.4); };
  return [bump(0.08, 0.2), bump(0.84, 0.2)];
}
// where the sky had got to, kept while the page is open (Star Gazer made again carries on from there)
const VIZ_GAZER_KEEP = { turn: -1, pan: 0, night: 0.1, drift: -1 };

function VizGazer(canvas, opts) {
  const opt = { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "high-performance" };
  const gl = canvas.getContext("webgl", opt) || canvas.getContext("experimental-webgl", opt);
  if (!gl) return null;
  const made = new Map();
  const make = (kind, type) => { const o = gl["create" + kind](type); made.set(o, kind); return o; };
  const free = () => { made.forEach((k, o) => { try { gl["delete" + k](o); } catch (e) { /* */ } }); made.clear(); canvas.width = 1; canvas.height = 1; };
  const still = () => { try { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; } };
  const TAU = Math.PI * 2, DEG = Math.PI / 180;
  // (the same sky every time: its made-up stars, hills and tree from a seed)
  let seed = 20261219;
  const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(TAU * rnd());

  // ---- the programs
  const HEAD = "#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n";
  const program = (vs, fs, names) => {
    const p = make("Program"), sh = (t, src) => { const s = make("Shader", t); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); };
    sh(gl.VERTEX_SHADER, vs); sh(gl.FRAGMENT_SHADER, HEAD + fs);
    names.forEach((n, i) => gl.bindAttribLocation(p, i, n));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("Star Gazer: " + (gl.getProgramInfoLog(p) || "a shader wasn't taken"));
    const u = {};
    return { p: p, u: (n) => (n in u ? u[n] : (u[n] = gl.getUniformLocation(p, n))) };
  };
  // (cam: a way in the world (east, north, up) to along the screen, up it and into it, scaled to the lens; sky: a way on the
  // dome to the world's; air: x 1 with a skyline (the air dims what's low), y and z the twilight's dimming)
  // the stars: where on the dome; how bright (0..1) and a number of its own; its colour. Dimmer and redder low down, twinkling most there
  const STAR_VS = "attribute vec3 aP; attribute vec2 aB; attribute vec3 aC;\n" +
    "uniform mat3 cam; uniform mat3 sky; uniform vec4 look; uniform vec4 air; uniform float band[16]; varying vec3 c; varying vec3 q;\n" +
    "void main() {\n" +
    "  vec3 w = sky * aP; vec3 v = cam * w;\n" +
    "  float low = air.x * (1.0 - smoothstep(0.0, 0.42, w.z));\n" +
    "  float k = floor(18.0 + 60.0 * fract(aB.y * 7.31));\n" +                                        // (a whole number of twinkles in look.x's round, so it never jumps)
    "  float tw = sin(look.x * k + aB.y * 40.0) * 0.6 + sin(look.x * (k + 23.0) + aB.y * 91.0) * 0.4;\n" +
    "  float b = aB.x * (1.0 + look.y * (0.16 + 0.3 * low) * tw) * (1.0 + band[int(aB.y * 15.99)] * look.z);\n" +
    "  b *= (1.0 - 0.8 * low * low) * max(0.0, 1.0 - air.y * (1.0 - smoothstep(0.1, 1.0, w.z)) - air.z);\n" +
    "  float s = look.w * (0.86 + 0.95 * aB.x * aB.x);\n" +
    "  float halo = smoothstep(0.42, 1.0, aB.x);\n" +
    "  gl_PointSize = s * (6.0 + 13.0 * halo);\n" +
    "  q = vec3(gl_PointSize, 1.0 / (2.0 * s * s), halo * 0.2);\n" +
    "  c = mix(aC, vec3(1.0, 0.72, 0.5), 0.45 * low * low) * b;\n" +
    "  if (aB.x < 0.0) { gl_PointSize = -aB.x * air.w; q = vec3(gl_PointSize, 12.0 / (gl_PointSize * gl_PointSize), 0.0); c = aC * (1.0 - 0.8 * low) * max(0.0, 1.0 - air.y - air.z * 2.0); }\n" +
    "  gl_Position = vec4(v.xy, 0.0, v.z);\n}";
  const STAR_FS = "varying vec3 c; varying vec3 q;\n" +
    "void main() {\n" +
    "  vec2 d = gl_PointCoord - 0.5; float r2 = dot(d, d), r = r2 * q.x * q.x * q.y;\n" +
    "  float core = exp(-r), edge = max(0.0, 1.0 - 4.0 * r2);\n" +
    "  vec3 o = mix(c, vec3(max(c.r, max(c.g, c.b))), core * 0.3) * core * 1.85 + c * (q.z * edge * edge / (1.0 + r * 0.35));\n" +
    "  gl_FragColor = vec4(o, 1.0);\n}";
  // the air: blue black overhead, a little lighter and greener low down (airglow), a town's faint warmth far off to one side, and
  // Dusk To Dawn's colours. Grained by half a step, so the dark doesn't show in bands
  const AIR_VS = "attribute vec2 aP; uniform mat3 back; varying vec3 d; void main() { d = back * vec3(aP, 1.0); gl_Position = vec4(aP, 0.0, 1.0); }";
  const AIR_FS = "varying vec3 d; uniform sampler2D grain; uniform vec2 glow; uniform vec2 side; uniform float ground;\n" +
    "void main() {\n" +
    "  vec3 w = normalize(d); float h = mix(0.55, max(w.z, 0.0), ground), l = 1.0 - h, l2 = l * l, l4 = l2 * l2, l12 = l4 * l4 * l4;\n" +
    "  vec3 c = vec3(0.024, 0.035, 0.070) + vec3(0.014, 0.032, 0.056) * l2 + vec3(0.040, 0.062, 0.062) * l4 * l2 + vec3(0.056, 0.048, 0.030) * l12;\n" +
    "  float t = max(0.0, dot(w.xy, side)); c += vec3(0.110, 0.062, 0.024) * l12 * l4 * t * t * t * ground;\n" +
    "  vec2 we = clamp(0.5 + 0.62 * vec2(-w.x, w.x), 0.0, 1.0); we *= we; float g = dot(we, glow);\n" +
    "  c += 1.35 * g * (vec3(0.03, 0.07, 0.16) * l2 + vec3(0.07, 0.13, 0.17) * l4 * l2 + vec3(0.30, 0.17, 0.08) * l12 * l4 + vec3(0.36, 0.13, 0.03) * l12 * l12 * l4);\n" +
    "  c += (texture2D(grain, gl_FragCoord.xy / 256.0).r - 0.5) / 200.0;\n" +
    "  gl_FragColor = vec4(c, 1.0);\n}";
  // the Milky Way, laid round the dome: its painted picture, dimmed low down
  const WAY_VS = "attribute vec3 aP; attribute vec2 aU; uniform mat3 cam; uniform mat3 sky; uniform vec3 air; varying vec2 u; varying float f;\n" +
    "void main() { vec3 w = sky * aP; vec3 v = cam * w; float low = air.x * (1.0 - smoothstep(-0.02, 0.5, w.z));\n" +
    "  f = (1.0 - 0.85 * low) * max(0.0, 1.0 - air.y * 1.2 * (1.0 - smoothstep(0.1, 1.0, w.z)) - air.z * 1.5); u = aU; gl_Position = vec4(v.xy, 0.0, v.z); }";
  const WAY_FS = "varying vec2 u; varying float f; uniform sampler2D way; uniform sampler2D grain; uniform float bright;\n" +
    "void main() { vec3 c = texture2D(way, u).rgb * max(f, 0.0) * bright; c += (texture2D(grain, gl_FragCoord.yx / 256.0 + 0.37).r - 0.5) / 160.0 * min(1.0, c.g * 40.0); gl_FragColor = vec4(c, 1.0); }";
  // painting it, once (across: along it, the middle of the galaxy halfway; up: across it, its line halfway): the glow of its stars,
  // warmer and wider at the middle, in clouds, with the dark dust lanes along it. Noise from a small picture (no big sums: a phone's
  // 16-bit numbers)
  const PAINT_VS = "attribute vec2 aP; varying vec2 p; void main() { p = aP * 0.5 + 0.5; gl_Position = vec4(aP, 0.0, 1.0); }";
  const PAINT_FS = "varying vec2 p; uniform sampler2D grain;\n" +
    "float n(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return texture2D(grain, (i + f + 0.5) / 256.0).g; }\n" +
    "float fbm(vec2 x) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * n(x); x = x * 2.03 + vec2(17.3, 9.1); a *= 0.52; } return s; }\n" +
    "vec3 way(float l, float b) {\n" +                                                                 // (degrees)
    "  vec2 x = vec2(l, b) * 0.11 + 40.0;\n" +
    "  vec2 w = vec2(fbm(x * 0.8), fbm(x * 0.8 + 61.0)) - 0.5; vec2 dots = texture2D(grain, vec2(l * 1.4222, b * 2.0) / 64.0).ba;\n" +
    "  float lump = fbm(x * 1.3 + w * 0.9 + 9.0), fine = fbm(x * 6.0 + w * 1.5 + 31.0);\n" +
    "  float near = exp(-l * l / 2600.0), arm = exp(-(l + 72.0) * (l + 72.0) / 900.0) * 0.45 + exp(-(l - 78.0) * (l - 78.0) / 700.0) * 0.3;\n" +
    "  float wide = 4.2 + 3.6 * near + 3.0 * (lump - 0.4), bb = b + 3.4 * w.y;\n" +
    "  float band = exp(-abs(bb) / wide * 1.15) * (0.30 + 0.62 * near + arm);\n" +
    "  float hub = exp(-(l * l / 190.0 + b * b / 62.0)) * 0.46;\n" +
    "  float glow = (band + hub) * (0.66 + 0.80 * smoothstep(0.22, 0.72, lump)) * (0.66 + 0.68 * fine) * (0.87 + 0.27 * dots.x);\n" +
    // (the dust: ragged lanes just off its line, thickest towards the middle, one forking away from it (the Great Rift))
    "  float lane = bb - 0.6 - 1.4 * sin(l * 0.045 + 0.5) - (fbm(x * 2.2 + 73.0) - 0.5) * 9.0;\n" +
    "  float rag = fbm(x * 3.1 + w * 4.0 + 120.0);\n" +
    "  float dust = exp(-lane * lane / (5.0 + 5.0 * near)) * smoothstep(0.22, 0.54, rag + 0.20 * near) * (0.55 + 0.45 * near);\n" +
    "  float lane2 = b - 5.0 + l * 0.05 - (fbm(x * 1.7 + 190.0) - 0.5) * 8.0; dust = max(dust, exp(-lane2 * lane2 / 3.0) * smoothstep(0.42, 0.7, rag) * 0.75 * exp(-(l - 14.0) * (l - 14.0) / 900.0));\n" +
    "  dust = max(dust, 0.8 * exp(-((l + 57.0) * (l + 57.0) / 7.0 + (b + 0.6) * (b + 0.6) / 5.0)));\n" +   // (the Coalsack, by the Cross)
    "  dust = clamp(dust, 0.0, 1.0); glow *= 1.0 - 0.86 * dust;\n" +
    "  vec3 c = mix(vec3(0.72, 0.83, 1.0), vec3(1.0, 0.84, 0.64), clamp(near * 0.75 + hub * 0.6 - 0.1, 0.0, 1.0)); c = mix(c, vec3(1.0, 0.62, 0.42), dust * 0.35);\n" +
    "  vec3 o = c * (glow + pow(dots.y, 14.0) * 0.5 * min(0.6, band + hub) * (1.0 - 0.7 * dust));\n" +
    "  float rose = exp(-((l + 72.4) * (l + 72.4) + (b + 0.6) * (b + 0.6)) / 1.3) * 0.5 + exp(-((l - 6.0) * (l - 6.0) + (b + 1.2) * (b + 1.2)) / 0.5) * 0.35 + exp(-((l - 85.0) * (l - 85.0) / 3.0 + (b + 0.5) * (b + 0.5) / 1.5)) * 0.14;\n" +
    "  o += vec3(0.75, 0.22, 0.34) * rose * (1.6 * fine * fine);\n" +                                          // (the Carina, Lagoon and North America nebulas)
    "  return o * (1.0 - smoothstep(19.0, 31.0, abs(b)));\n}\n" +
    "void main() { float l = (p.x - 0.5) * 360.0, b = (p.y - 0.5) * 64.0; vec3 c = way(l, b);\n" +
    "  float e = smoothstep(150.0, 180.0, l); if (e > 0.0) c = mix(c, way(l - 360.0, b), e);\n" +        // (its two ends meet)
    "  float k = max(c.r, max(c.g, c.b)) + 0.0001; gl_FragColor = vec4(c / k * (1.0 - exp(-1.1 * k)) * 0.84, 1.0); }";
  // the skyline (a: 0 at its very edge, 1 a pixel in: smooth without antialiasing the whole screen), and the gum tree
  const LAND_VS = "attribute vec4 aP; uniform mat3 cam; uniform float px; varying float a; varying float y;\n" +
    "void main() { vec3 v = cam * aP.xyz; a = aP.w; y = aP.z; gl_Position = vec4(v.x, v.y + (1.0 - a) * px * max(v.z, 0.0), 0.0, v.z); }";
  const LAND_FS = "varying float a; varying float y; uniform vec3 col; uniform vec3 haze; uniform vec2 rise;\n" +
    "void main() { gl_FragColor = vec4(mix(haze, col, clamp((y - rise.x) * rise.y, 0.0, 1.0)), clamp(a, 0.0, 1.0)); }";
  const TREE_VS = "attribute vec3 aP; attribute vec2 aU; uniform mat3 cam; varying vec2 u; void main() { vec3 v = cam * aP; u = aU; gl_Position = vec4(v.xy, 0.0, v.z); }";
  const TREE_FS = "varying vec2 u; uniform sampler2D tree; uniform vec3 col; void main() { gl_FragColor = vec4(col, texture2D(tree, u).a); }";
  // a shooting star: along it (0 its tail, 1 its head) and across it (-1..1)
  const SHOT_VS = "attribute vec2 aP; attribute vec2 aU; varying vec2 u; void main() { u = aU; gl_Position = vec4(aP, 0.0, 1.0); }";
  const SHOT_FS = "varying vec2 u; uniform float b; uniform vec2 shape;\n" +
    "void main() { float x = clamp(u.x, 0.0, 1.0), past = max(0.0, u.x - 1.0) * shape.x, y = u.y * shape.y, w = mix(0.45, 1.0, x), e = (1.0 - u.x) * shape.x;\n" +
    "  float a = (exp(-(y * y / (w * w) + past * past) * 1.6) * x * x * x + exp(-(e * e * 0.3 + y * y * 0.55)) * 0.55) * b;\n" +
    "  gl_FragColor = vec4(mix(vec3(0.50, 0.88, 0.80), vec3(1.0, 0.97, 0.92), x * x * x * x) * a, 1.0); }";

  let P;
  try {
    P = { star: program(STAR_VS, STAR_FS, ["aP", "aB", "aC"]), air: program(AIR_VS, AIR_FS, ["aP"]), way: program(WAY_VS, WAY_FS, ["aP", "aU"]), paint: program(PAINT_VS, PAINT_FS, ["aP"]),
      land: program(LAND_VS, LAND_FS, ["aP"]), tree: program(TREE_VS, TREE_FS, ["aP", "aU"]), shot: program(SHOT_VS, SHOT_FS, ["aP", "aU"]) };
  } catch (e) { free(); throw e; }
  const buffer = (data, how) => { const b = make("Buffer"); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, how || gl.STATIC_DRAW); return b; };
  const drop = (kind, o) => { if (o) { gl["delete" + kind](o); made.delete(o); } };
  let on = 0;                                          // (how many of the vertex slots are on)
  // use program pr with buffer b, its slots' sizes (floats each)
  function use(pr, b, sizes) {
    gl.useProgram(pr.p); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    const all = sizes.reduce((a, n) => a + n, 0) * 4;
    let at = 0;
    for (let i = 0; i < sizes.length; i++) { if (i >= on) gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, sizes[i], gl.FLOAT, false, all, at); at += sizes[i] * 4; }
    for (let i = sizes.length; i < on; i++) gl.disableVertexAttribArray(i);
    on = sizes.length;
  }
  const texture = (wrapX, wrapY, min) => {
    const t = make("Texture"); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapX); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapY);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return t;
  };

  // ---- the dome
  const dirOf = (a, d) => [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
  // the galaxy's own axes: towards its middle, along its line, its pole; and a way on the dome from its longitude and latitude (degrees)
  const GZ = dirOf(192.859 * DEG, 27.128 * DEG), GX = dirOf(266.405 * DEG, -28.936 * DEG);
  const GY = [GZ[1] * GX[2] - GZ[2] * GX[1], GZ[2] * GX[0] - GZ[0] * GX[2], GZ[0] * GX[1] - GZ[1] * GX[0]];
  const galaxy = (l, b) => { const d = dirOf(l * DEG, b * DEG); return [0, 1, 2].map((i) => GX[i] * d[0] + GY[i] * d[1] + GZ[i] * d[2]); };
  // a star's colour from its B-V: blue-white, white, yellow, orange; only a little, as a camera sees them
  const tint = (bv) => { const t = Math.max(-0.3, Math.min(1.9, bv)); return t < 0.3 ? [0.56 + 0.68 * (t + 0.3), 0.75 + 0.39 * (t + 0.3), 1] : [1, 0.984 - 0.26 * (t - 0.3), 1 - 0.5 * (t - 0.3)]; };
  const glow = (m) => Math.min(1, 1.02 * Math.pow(10, -0.122 * (m - 0.5)));            // (bright ones held in, as on film)
  const MANY = 14000, FEW = 6400;
  const data = [];
  const add = (d, m, bv) => { const c = tint(bv); data.push(d[0], d[1], d[2], glow(m), rnd(), c[0], c[1], c[2]); };
  // (a soft patch of light, not a star: its size, in degrees across, below 0 in place of how bright it is)
  const patch = (d, deg, b) => data.push(d[0], d[1], d[2], -deg, 0.5, 0.86 * b, 0.93 * b, b);
  // (the real ones first, the made-up ones in no order: a weak device draws the first FEW)
  for (const s of VIZ_GAZER_STARS) add(dirOf(s[0] * 15 * DEG, s[1] * DEG), s[2], s[3]);
  {
    // (the Magellanic Clouds' glow: [right ascension, declination, how wide, how bright])
    for (const c of [[80.9, -69.76, 9, 0.055], [79, -69.3, 4.6, 0.06], [83.5, -69.9, 4, 0.05], [84.5, -69, 1.4, 0.07], [75, -68.6, 4, 0.035], [13.2, -72.8, 5, 0.055], [12.2, -73.2, 2.8, 0.06], [17, -72.4, 2.2, 0.035]]) patch(dirOf(c[0] * DEG, c[1] * DEG), c[2], c[3]);
    const colour = () => { const r = rnd(); return r < 0.42 ? -0.2 + 0.4 * rnd() : r < 0.72 ? 0.2 + 0.6 * rnd() : 0.8 + 0.9 * rnd(); };
    const faint = (from, to) => { const a = Math.pow(10, 0.5 * from), b = Math.pow(10, 0.5 * to); return Math.log(a + rnd() * (b - a)) / Math.LN10 / 0.5; };   // (many more faint than bright)
    const near = (d, deg) => { const g = [0, 1, 2].map((i) => d[i] + gauss() * deg * DEG), n = Math.hypot(g[0], g[1], g[2]); return g.map((v) => v / n); };
    const any = () => { const z = rnd() * 2 - 1, a = rnd() * TAU, r = Math.sqrt(1 - z * z); return [r * Math.cos(a), r * Math.sin(a), z]; };
    // the clusters, mostly along the Milky Way, and looser groups all over (so no part is evenly scattered); the Magellanic Clouds
    const tight = [], loose = [];
    for (let i = 0; i < 70; i++) tight.push([galaxy(rnd() * 360, gauss() * 5), 0.3 + rnd() * 1.1]);
    for (let i = 0; i < 130; i++) loose.push([any(), 1.5 + rnd() * 4]);
    const LMC = dirOf(80.9 * DEG, -69.76 * DEG), SMC = dirOf(13.2 * DEG, -72.8 * DEG);
    while (data.length < MANY * 8) {
      const r = rnd();
      if (r < 0.40) add(any(), faint(3.4, 7.4), colour());
      else if (r < 0.74) { const l = rnd() < 0.45 ? gauss() * 45 : rnd() * 360; add(galaxy(l, gauss() * (6 + 5 * rnd())), faint(4, 7.8), colour()); }
      else if (r < 0.80) { const k = tight[Math.floor(rnd() * 70)]; add(near(k[0], k[1]), faint(4.6, 7.4), colour() * 0.7); }
      else if (r < 0.967) { const k = loose[Math.floor(rnd() * 130)]; add(near(k[0], k[1]), faint(3.8, 7.6), colour()); }
      else if (r < 0.971) add(near(LMC, 1.6), 7.6 + rnd(), 0.2); else if (r < 0.973) add(near(SMC, 0.9), 7.8 + rnd(), 0.3);
      else add(any(), faint(5, 7.8), colour());
    }
  }
  const starB = buffer(new Float32Array(data)), STARS = data.length / 8;
  data.length = 0;

  // ---- the Milky Way: its picture, painted once, and the strip of the dome it goes on
  const grain = texture(gl.REPEAT, gl.REPEAT, gl.LINEAR);
  {
    const d = new Uint8Array(256 * 256 * 4);
    for (let i = 0; i < d.length; i++) d[i] = Math.floor(rnd() * 256);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, d);
  }
  const quad = buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
  const WW = opts && opts.fine ? 2048 : 1024, WH = WW / 4;   // (4 MB, or 1)
  const way = texture(gl.REPEAT, gl.CLAMP_TO_EDGE, gl.LINEAR);
  {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, WW, WH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fb = make("Framebuffer");
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, way, 0);
    gl.viewport(0, 0, WW, WH); gl.disable(gl.BLEND); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, grain);
    use(P.paint, quad, [2]); gl.uniform1i(P.paint.u("grain"), 0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  const wayI = make("Buffer");
  let wayB, wayN;
  {
    const NX = 96, NY = 14, v = [], ix = [];
    for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) { const u = i / NX, w = j / NY, d = galaxy((u - 0.5) * 360, (w - 0.5) * 64); v.push(d[0], d[1], d[2], u, w); }
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const a = j * (NX + 1) + i; ix.push(a, a + 1, a + NX + 1, a + NX + 1, a + 1, a + NX + 2); }
    wayB = buffer(new Float32Array(v)); wayN = ix.length;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wayI); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ix), gl.STATIC_DRAW);
  }

  // ---- the skyline: how high (degrees) at each step across, from 100 degrees one side of the middle to 100 the other
  const COLS = 2400, SPAN = 100;
  let land = null;                                     // ({ kind, south, near and far: the heights, b, n, tree })
  function makeLand(kind, mid, tall) {
    if (land && land.kind === kind && land.mid === mid && land.tall === tall) return;
    const keep = seed; seed = kind === "mountains" ? 77 : 4242;
    const tab = Array.from({ length: 512 }, () => rnd()), n1 = (x) => { const i = Math.floor(x), f = x - i, s = f * f * (3 - 2 * f), a = tab[i & 511], b = tab[(i + 1) & 511]; return a + (b - a) * s; };
    const sum = (x, o) => { let s = 0, a = 0.5; for (let k = 0; k < o; k++) { s += a * n1(x); x = x * 2.07 + 31.7; a *= 0.5; } return s; };
    const sharp = (x, o) => { let s = 0, a = 0.5; for (let k = 0; k < o; k++) { s += a * (1 - Math.abs(2 * n1(x) - 1)); x = x * 2.11 + 17.3; a *= 0.48; } return s; };
    const far = new Float32Array(COLS + 1), near = new Float32Array(COLS + 1), pines = kind === "mountains";
    for (let i = 0; i <= COLS; i++) {
      const a = (i / COLS * 2 - 1) * SPAN;
      far[i] = pines ? 1.2 + 11 * Math.pow(sharp(a * 0.035 + 3, 6), 1.7) : 0.2 + 5.6 * sum(a * 0.034 + 7, 7);
      near[i] = pines ? -1.5 + 3.4 * sum(a * 0.06 + 90, 4) : -2.2 + 4.2 * sum(a * 0.028 + 50, 3);
    }
    // the trees along the near hills: crowns of odd sizes, in stands with gaps between, ragged on top
    const base = near.slice(), step = SPAN * 2 / COLS;
    for (let x = -SPAN; x < SPAN; x += 0.06 + rnd() * 0.3) {
      const stand = sum(x * 0.11 + 200, 3);
      if (stand < 0.36) continue;                      // (in stands, smaller towards their ends)
      const tall = (pines ? 1.5 : 1.15) * (0.3 + rnd() * rnd() + 0.3 * rnd()) * Math.min(1, 0.25 + (stand - 0.36) * 6), wide = tall * (pines ? 0.2 : 0.36 + 0.3 * rnd()), rag = rnd() * 99;
      for (let i = Math.max(0, Math.floor((x - wide + SPAN) / step)); i <= Math.min(COLS, Math.ceil((x + wide + SPAN) / step)); i++) {
        const u = Math.abs((i * step - SPAN - x) / wide);
        if (u > 1) continue;
        const top = pines ? Math.pow(1 - u, 1.15) * (0.9 + 0.2 * n1(i * 0.9 + rag)) : Math.pow(1 - u * u, 0.6) * (0.74 + 0.42 * n1(i * 0.5 + rag) * (0.6 + 0.4 * n1(i * 0.17 + rag)));
        near[i] = Math.max(near[i], base[i] + tall * top);
      }
    }
    // (each strip three high: its edge, a pixel in, and far down)
    const v = new Float32Array(COLS * 2 * 12 * 4);
    let o = 0;
    const at = (k, h) => { const az = (mid + (k / COLS * 2 - 1) * SPAN) * DEG, e = h * DEG; return [Math.sin(az) * Math.cos(e), Math.cos(az) * Math.cos(e), Math.sin(e)]; };
    const put = (d, a) => { v[o++] = d[0]; v[o++] = d[1]; v[o++] = d[2]; v[o++] = a; };
    for (const hs of [far, near]) for (let i = 0; i < COLS; i++) {
      const a = at(i, hs[i]), b = at(i + 1, hs[i + 1]), c = at(i, -60), d = at(i + 1, -60);
      put(a, 0); put(b, 0); put(a, 1); put(a, 1); put(b, 0); put(b, 1);
      put(a, 1); put(b, 1); put(c, 1); put(c, 1); put(b, 1); put(d, 1);
    }
    if (land) { drop("Buffer", land.b); drop("Buffer", land.tree); }
    land = { kind: kind, mid: mid, tall: tall, near: near, far: far, b: buffer(v), n: COLS * 12, tree: null };
    if (!pines) {                                      // (the gum tree, standing on the near hill off to one side; nearer the middle on a tall screen, so all of it shows)
      const az = tall ? -13 : -33, h = base[Math.round((az + SPAN) / (SPAN * 2) * COLS)] - 0.6, high = 27, half = high * 0.5;
      const foot = (a, e) => { const r = (mid + a) * DEG; return [Math.sin(r), Math.cos(r), Math.tan(h * DEG) + Math.tan(e * DEG)]; };
      const A = foot(az - half, 0), B = foot(az + half, 0), C = foot(az - half, high), D = foot(az + half, high);
      land.tree = buffer(new Float32Array([A[0], A[1], A[2], 0, 1, B[0], B[1], B[2], 1, 1, C[0], C[1], C[2], 0, 0, D[0], D[1], D[2], 1, 0]));
      treeTex();
    }
    seed = keep;
  }
  // the gum tree's outline, drawn once (512 across, 1 MB): a leaning trunk, long bare limbs, and flat clumps of leaves at their ends
  let treeT = null;
  function treeTex() {
    if (treeT) return;
    const S = 512, c = document.createElement("canvas");
    c.width = S; c.height = S;
    const x = c.getContext("2d");
    x.strokeStyle = x.fillStyle = "#000"; x.lineCap = "round"; x.lineJoin = "round";
    const clump = (cx, cy, r) => {
      for (let i = 0; i < 46; i++) {
        const a = rnd() * TAU, d = Math.sqrt(rnd()) * r;
        x.beginPath(); x.ellipse(cx + Math.cos(a) * d * 1.35, cy + Math.sin(a) * d * 0.62, 1.5 + rnd() * r * 0.11, 1 + rnd() * r * 0.06, rnd() * 3, 0, TAU); x.fill();
      }
      for (let i = 0; i < 22; i++) {                   // (leaves hanging loose round the edge)
        const a = rnd() * TAU, px = cx + Math.cos(a) * r * 1.4, py = cy + Math.sin(a) * r * 0.66;
        x.lineWidth = 0.9; x.beginPath(); x.moveTo(px, py); x.lineTo(px + (rnd() - 0.5) * 5, py + 3 + rnd() * 6); x.stroke();
      }
    };
    const limb = (px, py, a, len, w, deep) => {
      const bend = (rnd() - 0.5) * 0.5, n = 7;
      for (let i = 0; i < n; i++) {
        const nx = px + Math.cos(a) * len / n, ny = py - Math.sin(a) * len / n;
        x.lineWidth = Math.max(0.8, w * (1 - 0.42 * i / n)); x.beginPath(); x.moveTo(px, py); x.lineTo(nx, ny); x.stroke();
        px = nx; py = ny; a += bend / n + (rnd() - 0.5) * 0.16;
        if (deep > 0 && deep < 4 && i > 2 && rnd() < 0.34) limb(px, py, a + (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.5), len * 0.5, w * 0.4, deep - 1);
      }
      if (deep <= 0) { clump(px, py - 2, 13 + rnd() * 15); return; }
      const k = deep > 2 ? 3 : 2;
      for (let i = 0; i < k; i++) {
        const out = a + (i - (k - 1) / 2) * (0.62 + rnd() * 0.3) + (rnd() - 0.5) * 0.25;
        limb(px, py, Math.max(0.12, Math.min(Math.PI - 0.12, out)), len * (0.62 + rnd() * 0.2), w * 0.58, deep - 1);
      }
    };
    limb(S * 0.40, S + 4, 1.42, S * 0.215, 13, 4);
    treeT = texture(gl.CLAMP_TO_EDGE, gl.CLAMP_TO_EDGE, gl.LINEAR_MIPMAP_LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D);
    c.width = c.height = 1;
  }

  // ---- the shooting stars: one at a time, small; where (in the canvas's pixels, up from the bottom left), which way, how far, how long
  const shotB = buffer(new Float32Array(16), gl.DYNAMIC_DRAW), shotD = new Float32Array(16);
  let shot = null, next = 5 + Math.random() * 6, sinceShot = 0, shots = 0;
  function shoot(W, H, bright) {
    const r = Math.random, a = r() < 0.82 ? -0.15 - r() * 2.85 : r() * 3;   // (mostly downwards)
    const len = (0.04 + 0.06 * r() * r() + 0.025 * r()) * (W < H ? 1.35 : 1) * Math.max(W, H), x = W * (0.1 + 0.8 * r()), y = H * (0.38 + 0.56 * r());
    shot = { x: x - Math.cos(a) * len / 2, y: y - Math.sin(a) * len / 2, dx: Math.cos(a), dy: Math.sin(a), len: len, t: 0, dur: 0.32 + 0.5 * r(), b: bright || 0.3 + 0.6 * r() * r() + 0.1 * r(), W: W, H: H };
    sinceShot = 0; shots++;
  }
  // its place and light now: [tail, head (0..1 along it), light], or null: done
  function shotNow(s) {
    const u = s.t / s.dur;
    if (u >= 1.7) return null;
    const up = Math.min(1, u / 0.25), out = u > 0.75 ? (1.7 - u) / 0.95 : 1;
    return [Math.max(0, Math.min(1, (u - 0.5) / 1.2)) * 0.9, Math.min(1, u), s.b * up * up * (3 - 2 * up) * Math.pow(out, 1.7)];
  }

  // ---- a frame
  const K = VIZ_GAZER_KEEP, bands = new Float32Array(16), cam = new Float32Array(9), sky = new Float32Array(9), back = new Float32Array(9);
  // (it starts as the Milky Way comes up in the east, a little earlier or later each time)
  if (K.turn < 0) { K.turn = 130 + Math.random() * 70; K.pan = Math.random() * 5000; }
  let first = true, last = 0, twinkle = 0, loud = 0, Q = null, drawn = 0, wayNow = 0, shotLit = 0;
  function draw(lv, beat) {
    const now = performance.now(), dt = last ? Math.min(0.1, Math.max(0.001, (now - last) / 1000)) : 1 / 60, C = VizCfg.c.gazer, calm = still();
    last = now;
    const W = canvas.width, H = canvas.height, L = Math.max(W, H), south = C.sky !== "north", ground = C.land !== "none";
    const go = dt * C.speed * (calm ? 0.35 : 1);
    K.turn = (K.turn + go * 0.55) % 360;               // (a night's turn in about four and a half minutes, at the usual speed)
    // the camera: still (the usual), or Slow Pan; changed over gently, not cut
    const want = C.camera === "pan" ? 1 : 0;
    K.drift = K.drift < 0 || first ? want : K.drift + (want - K.drift) * (1 - Math.exp(-dt * 0.8));
    if (Math.abs(want - K.drift) < 0.0005) K.drift = want;
    first = false;
    if (!calm && K.drift > 0) K.pan += go;
    K.night = (K.night + go / 420) % 1;
    twinkle = (twinkle + dt / 100) % 1;
    // the music, smoothed: each star's band, and how loud it is
    let e = 0;
    for (let i = 0; i < 16; i++) {
      const v = (lv[i * 4] + lv[i * 4 + 1] + lv[i * 4 + 2] + lv[i * 4 + 3]) / 4, w = v * v;
      e += v / 16; bands[i] += (w - bands[i]) * (1 - Math.exp(-dt * (w > bands[i] ? 3.2 : 1.6)));
    }
    loud += (e - loud) * (1 - Math.exp(-dt * 0.9));

    // the camera: a wide lens (90 degrees along the longer side), the skyline a little above the bottom. Standing still, it
    // looks a touch to the tree's side of the pole. On Slow Pan it drifts from side to side of it, in waves that never line up, so it
    // doesn't come round to the same place
    const fx = L / W, fy = L / H, tv = H / L, // (east and west: turned a little towards where the Milky Way's middle comes up and goes down, south of both)
      mid = C.look === "west" ? 252 : C.look === "pole" ? (south ? 180 : 0) : 108;
    const rest = !ground ? 0 : H > W ? -5 : -6;
    const az = (mid + rest * (1 - K.drift) + K.drift * (26 * Math.sin(K.pan * TAU / 340) + 9 * Math.sin(K.pan * TAU / 523 + 1.3))) * DEG;
    const pitch = (ground ? Math.atan(tv * 0.79) : Math.atan(tv) + 0.2) + K.drift * 0.028 * Math.sin(K.pan * TAU / 431);
    const sA = Math.sin(az), cA = Math.cos(az), sp = Math.sin(pitch), cp = Math.cos(pitch);
    const R = [cA, -sA, 0], U = [-sA * sp, -cA * sp, cp], F = [sA * cp, cA * cp, sp];
    for (let i = 0; i < 3; i++) { cam[i * 3] = R[i] * fx; cam[i * 3 + 1] = U[i] * fy; cam[i * 3 + 2] = F[i]; back[i] = R[i] / fx; back[3 + i] = U[i] / fy; back[6 + i] = F[i]; }
    // the dome: from right ascension and declination to east, north and up, at this latitude and time
    const la = (south ? -27.5 : 45) * DEG, sl = Math.sin(la), cl = Math.cos(la), st = Math.sin(K.turn * DEG), ct = Math.cos(K.turn * DEG);
    sky[0] = -st; sky[1] = -sl * ct; sky[2] = cl * ct; sky[3] = ct; sky[4] = -sl * st; sky[5] = cl * st; sky[6] = 0; sky[7] = cl; sky[8] = sl;

    const gw = C.night === "whole" ? vizGazerGlow(K.night) : [0, 0], lit = Math.max(gw[0], gw[1]), air = ground ? 1 : 0;
    gl.viewport(0, 0, W, H);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, way); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, grain);
    gl.disable(gl.BLEND);
    use(P.air, quad, [2]);
    gl.uniformMatrix3fv(P.air.u("back"), false, back); gl.uniform1i(P.air.u("grain"), 0); gl.uniform2f(P.air.u("glow"), gw[0], gw[1]);
    gl.uniform2f(P.air.u("side"), 0.86, south ? -0.5 : 0.5); gl.uniform1f(P.air.u("ground"), air);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    // the Milky Way, its glow following the loudness slowly (about 0.8 quiet to 1.25)
    const wb = wayNow = C.way * (0.78 + 0.75 * Math.min(0.65, loud) * C.music);
    if (wb > 0.01) {
      use(P.way, wayB, [3, 2]);
      gl.uniformMatrix3fv(P.way.u("cam"), false, cam); gl.uniformMatrix3fv(P.way.u("sky"), false, sky); gl.uniform3f(P.way.u("air"), air, 0.75 * lit, 0.25 * lit);
      gl.uniform1i(P.way.u("way"), 1); gl.uniform1i(P.way.u("grain"), 0); gl.uniform1f(P.way.u("bright"), wb * 0.92);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wayI); gl.drawElements(gl.TRIANGLES, wayN, gl.UNSIGNED_SHORT, 0);
    }
    // the stars
    const scale = Q && Q.scale ? Q.scale : 1;
    drawn = Q && Q.cheap ? FEW : STARS;
    use(P.star, starB, [3, 2, 3]);
    gl.uniformMatrix3fv(P.star.u("cam"), false, cam); gl.uniformMatrix3fv(P.star.u("sky"), false, sky);
    gl.uniform4f(P.star.u("look"), twinkle * TAU, calm ? 0 : C.twinkle, 0.85 * C.music, Math.max(0.58, 0.76 * L / 1920, 0.38 * scale));
    gl.uniform4f(P.star.u("air"), air, 0.75 * lit, 0.2 * lit, L * 0.00873); gl.uniform1fv(P.star.u("band[0]"), bands);
    gl.drawArrays(gl.POINTS, 0, drawn);
    // a shooting star: by itself now and then, or on a strong beat
    sinceShot += dt; next -= dt;
    shotLit = 0;
    if (C.shooting <= 0) shot = null;
    else if (!shot && sinceShot >= VIZ_GAZER_GAP && (next <= 0 || (!calm && beat > 0.45 && sinceShot > VIZ_GAZER_GAP * 1.5 && Math.random() < C.shooting * 0.12 * C.music))) { shoot(W, H, 0); next = vizGazerWait(C.shooting, Math.random); }
    if (shot) {
      shot.t += dt;
      const s = shotNow(shot);
      if (!s) shot = null;
      else if ((shotLit = s[2]) > 0.003) {
        const z = shot, wide = Math.max(1.1, 1.15 * L / 1920, 0.6 * scale) * 4 * z.W / W, a = s[0] * z.len, b = Math.max(a + 1, s[1] * z.len), over = 1 + wide / (b - a), hx = a + (b - a) * over;
        for (let i = 0; i < 4; i++) {
          const t = i > 1 ? hx : a, c = i & 1 ? wide : -wide;
          shotD[i * 4] = (z.x + z.dx * t - z.dy * c) / z.W * 2 - 1; shotD[i * 4 + 1] = (z.y + z.dy * t + z.dx * c) / z.H * 2 - 1;
          shotD[i * 4 + 2] = i > 1 ? over : 0; shotD[i * 4 + 3] = i & 1 ? 1 : -1;
        }
        use(P.shot, shotB, [2, 2]);
        gl.bufferData(gl.ARRAY_BUFFER, shotD, gl.DYNAMIC_DRAW);
        gl.uniform1f(P.shot.u("b"), s[2]); gl.uniform2f(P.shot.u("shape"), (b - a) / wide * 3.4, 3.4);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
    // the skyline in front
    if (ground) {
      makeLand(C.land === "mountains" ? "mountains" : "hills", mid, H > W);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      use(P.land, land.b, [4]);
      const g = lit * 0.05, U1 = P.land.u;
      gl.uniformMatrix3fv(U1("cam"), false, cam); gl.uniform1f(U1("px"), 2.6 / H);
      gl.uniform3f(U1("col"), 0.034 + g, 0.046 + g, 0.066 + g); gl.uniform3f(U1("haze"), 0.062 + g * 1.6, 0.080 + g * 1.4, 0.096 + g * 1.3); gl.uniform2f(U1("rise"), -0.01, 11);
      gl.drawArrays(gl.TRIANGLES, 0, land.n);
      gl.uniform3f(U1("col"), 0.007, 0.009, 0.013); gl.uniform3f(U1("haze"), 0.004, 0.005, 0.007); gl.uniform2f(U1("rise"), -0.25, 5);
      gl.drawArrays(gl.TRIANGLES, land.n, land.n);
      if (land.tree) {
        gl.bindTexture(gl.TEXTURE_2D, treeT);
        use(P.tree, land.tree, [3, 2]);
        gl.uniformMatrix3fv(P.tree.u("cam"), false, cam); gl.uniform1i(P.tree.u("tree"), 0); gl.uniform3f(P.tree.u("col"), 0.007, 0.009, 0.013);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
  }
  return { draw: draw, lost: () => gl.isContextLost(), free: free, held: () => made.size, quality: (q) => { Q = q; },
    stats: () => ({ stars: drawn, all: STARS, shots: shots, shooting: !!shot, shotLit: shotLit, shotLen: shot ? shot.len / Math.max(shot.W, shot.H) : 0, way: wayNow, bands: bands, land: land && land.kind, turn: K.turn, pan: K.pan, error: gl.getError() }),
    // (for tests and pictures: a shooting star now, and where the sky's got to)
    _shoot: (b) => shoot(canvas.width, canvas.height, b || 0.8), _at: (turn, pan, night) => { K.turn = turn; if (pan != null) K.pan = pan; if (night != null) K.night = night; } };
}
