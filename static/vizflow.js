"use strict";
// The visualiser's "Flow" style (viz.js): glowing shapes drawn from the music, whose trails
// the picture keeps carrying along: each frame is the last one zoomed, turned and swirled a
// little and faded, then today's shapes on top (a feedback loop, in WebGL). It's all one
// brightness, coloured at the end through a colour map, so the colours can drift from one
// map to the next. The shape, the motion and the colours change every 15-30 s; a beat in the
// bass kicks the motion, flashes the colours and throws out a burst of sparks.
// - Motions ("flow fields") blend into each other: tunnels, whirlpools, ripples, smoke, and a
//   kaleidoscope (folded into mirrored slices), a lens, liquid and a butterfly twist; a mirror,
//   a pinwheel, breathing (in and out with the bass), rain, wind and a galaxy.
// - Shapes crossfade, and now and then a second one is drawn with the first. Lightning orbs:
//   two glowing orbs circling each other, forked lightning arcing between them (more bolts the
//   louder it is; each bolt held a twelfth of a second, whatever the frame rate).
// - A theme (viztheme.js: Christmas, Halloween, the Day of the Dead...): its own colours (a colour
//   map of its palette, not turning round the colour wheel, so they stay its colours) and its
//   own shapes (a tree, a pumpkin, a skull, a clock, an aura...): only those, or mixed with the
//   rest (Theme shapes). Its snow, bats and fireworks are viztheme.js's, over the picture.
// - A new song's title and artist, and its cover, show crisp for a while (Time To Appear, Fade In/Out and Time On Screen Duration); then they melt
//   into the picture and the flow carries them off (each can be turned off). Once each play of a song (gate: viz.js, tvviz.js keep
//   which). They come in and go with an effect picked at random for each song (the same way out as in) (vizSongFx, vizset.js; Settings > Visualisers > Flow >
//   Effects): Melt (the flow's tear), Ash (specks that drift off), Digital Glitch, Burn or TV Static; a plain fade with
//   Reduce Motion on. Whole, between the fades, they're the picture as it is: no effect touches them.
// - Its settings (vizset.js: VizCfg.c.flow) are read each frame: colours, palette, motion and
//   shape (any, or held to one), speed, trails, brightness... The motion is per second, not per
//   frame: the same on a 60 Hz screen and a 120 Hz one.
// - Colour: the colour maps, run round as bands streaming through the brightness, turned round
//   the colour wheel (faster with the music, spun on a beat) and by where in the picture,
//   saturated. It takes turns: a while in one colour map's own colours (only slowly drifting),
//   then a while of rainbow, blending from one to the other.
// VizFlow(canvas, {fine}) -> { draw(levels: 64 bands 0..1, beat: 0..1), title(name, artist), lost(), next() }
// or null (no WebGL here).
function VizFlow(canvas, opts) {
  const { OWL_WING, OWL_SHAFTS, OWL_FACE, OWL_BODY, SKULL, SK_EYE, SK_NOSE, SK_TEETH, DF_SKULL, believeIn, MET_STAR, MET_LOGO, ACDC_LOGO, DBZ_LOGO, PR_LOGO, PR_HELMET, FF_LOGO, FF_MOLECULE, CNC_LOGO, NOD_LOGO, GDI_LOGO, SOV_LOGO, OBELISK_RINGS, RA2_KITS, RA2_ALLIES, RA2_SOVIET, LP_WINGED_SOLDIER, LP_XERO, LP_GLYPH, LP_WORD, LP_MTM, LP_BRACKET, OHMS_EYES, MV_LOGO, AV_LOGO, MV_MASK, MV_IRONMAN, MV_KITS, WANDA_CROWN, SHIELD_LOGO, DF_WORD, TDG_2003, TDG_LOGO, TDG_ONEX, TDG_2018, TDG_2024, BFMV_LOGO, ARC_LOGO, SAW_FLOW, MACE_FLOW, SSP_GIRAFFE_LINES } = VizShapes;   // (vizshapes.js)
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, premultipliedAlpha: false, preserveDrawingBuffer: true });   // (kept: on frames it isn't drawn, the TVs showed an old or empty one, flickering)
  if (!gl) return null;
  if (gl.isContextLost() === true) return null;   // (its WebGL lost just now: nothing made on it; viz.js makes a fresh one once it's given back)
  // (what it makes on the GPU, so free() can let it all go while it isn't showing: viz.js builds only the one shown, 2026-11-27)
  const made = new Map();
  let gone = false;
  const make = (kind, a) => { const o = gl["create" + kind](a); if (o) made.set(o, kind); return o; };
  const unmake = (o) => { const k = o && made.get(o); if (k) { gl["delete" + k](o); made.delete(o); } };
  // (free(): its programs, buffers and pictures deleted and its canvas shrunk to nothing (the drawing buffer went with it);
  // it's not drawn again after it: viz.js makes a fresh one when it's wanted again)
  const free = () => { gone = true; made.forEach((k, o) => { try { gl["delete" + k](o); } catch (e) {} }); made.clear(); canvas.width = 1; canvas.height = 1; };

  const VS = `attribute vec2 p; varying vec2 uv; void main() { uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;
  // last frame, moved: zoom (< 1 pulls inward, so trails stream out), turn, swirl (more
  // turn near the middle), ripple, drift; faded (with a floor, so 8-bit values reach black)
  const FLOW_FIELD = `uniform float zoom, rot, swirl, ripple, aspect, t, kal, bulge, wave, twin, mir, arms;
    uniform vec2 drift;
    vec2 flowSource(vec2 uv, float steps, float fold) {
      vec2 c = uv - 0.5; c.x *= aspect;
      float r = length(c), ang = atan(c.y, c.x);
      // kaleidoscope: folded into one of 6 mirrored slices (kal: how far)
      float seg = 6.2831853 / 6.0, fa = mod(ang, seg);
      fa = min(fa, seg - fa);
      c = mix(c, r * vec2(cos(fa), sin(fa)), kal * fold);
      // mirror: the left half a reflection of the right (mir: how far)
      c.x = mix(c.x, abs(c.x), mir * fold);
      // turn; swirl (more near the middle); butterfly (two lobes turning opposite ways)
      float a = rot + swirl * (0.7 - r) + twin * sin(2.0 * ang) * (0.6 - r)
        + arms * sin(5.0 * ang + r * 9.0 - t * 1.5);                       // (pinwheel: five arms turning)
      a *= steps;
      c = mat2(cos(a), sin(a), -sin(a), cos(a)) * c;
      // zoom; ripples; lens (the middle pulled in, the edges pushed out, or back)
      c *= 1.0 + steps * (zoom - 1.0 + ripple * sin(r * 26.0 - t * 2.5) + bulge * (r - 0.3));
      // liquid: the picture wobbling
      c += steps * wave * vec2(sin(c.y * 14.0 + t * 1.3), cos(c.x * 14.0 + t * 1.1));
      c.x /= aspect;
      return c + 0.5 + steps * drift;
    }`;
  // More kinds of motion (2026-12-10, the user's ask after G-Force; StormAmp's own maths): in the warp only, never the
  // title's tear. Each comes up with its own numbers each time (P), blended over the usual motion by famW; and now and
  // then a second one in part of the screen (mixMask: a plus, slices, rings, two circles, a band, a disc) by mixW.
  // Kinds (FAMS below names them): 0 a plain zoom and turn (only as the second), 1 tiles, 2 mosaic rings, 3 fractal,
  // 4 stepped rings, 5 sand, 6 floor, 7 sphere, 8 waterfall / fountain, 9 splitting, 10 kaleidoscope, many slices,
  // 11 crossed swirls. sf: the frame's steps (as the usual motion's). All held off (famW, mixW 0) while a KISS face or
  // other rigid shape is due, up or its trails are fading, and the reflecting ones while a theme's own shape is: draw().
  const FAMILY = `uniform float famK, famW, fam2K, mixK, mixW, sf; uniform vec4 famP, fam2P, mixP;
    float h21(vec2 p) { vec3 r = fract(vec3(mod(p, 289.0).xyx) * 0.1031); r += dot(r, r.yzx + 33.33); return fract((r.x + r.y) * r.z); }
    vec2 polar(float r, float a) { return r * vec2(cos(a), sin(a)); }
    vec2 famSource(vec2 uv, float k, vec4 P, float s) {
      vec2 c = uv - 0.5; c.x *= aspect;
      float r = length(c), th = atan(c.y, c.x);
      vec2 o = c;
      if (k < 0.5) { float a = s * (P.y + P.z * (0.7 - r)); o = mat2(cos(a), sin(a), -sin(a), cos(a)) * c * (1.0 + s * (P.x - 1.0)); }
      else if (k < 1.5) { float g = sign(sin(th * P.x)) * sign(sin(r * P.x * 2.0)); o = polar(r * (1.0 + s * P.y * g), th + s * P.z); }
      else if (k < 2.5) { o = polar(r + s * P.y * cos(th * P.x), th + s * (P.y * 0.8 * sin(P.z / max(r, 0.04)) + P.w)); }
      else if (k < 3.5) {
        // (a fractal's eyes and spirals as a steady stream, 2026-12-20: each point drawn a little way towards where z * z + c,
        // done twice, sends it. It was sent all the way there every frame, which folded the whole picture into itself sixty
        // times a second: a scribbled blob, lit up or dimmed all at once by whatever crossed its middle, the user's "ugly
        // pulsing effect")
        vec2 z = c * P.w, w = vec2(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y) + P.xy;
        w = vec2(w.x * w.x - w.y * w.y, 2.0 * w.x * w.y) + P.xy - z;
        o = c + s * P.z * w / (1.0 + length(w));
      }
      else if (k < 4.5) { float q = (floor(r * P.x) + 0.5) / P.x; o = polar(mix(r, q * 0.997, min(1.0, 0.5 * s)), th - s * P.y); }
      else if (k < 5.5) { float h = h21(gl_FragCoord.xy + vec2(P.w, P.w * 1.7)); o = polar(r * (1.0 - s * P.x * h), th + s * (P.y * (h - 0.5) + P.z)); }
      else if (k < 6.5) {
        if (c.y < P.x - 0.01) { float g = 1.0 / (1.0 + s * P.z); o = vec2(c.x * g + s * P.w * 0.003, P.x - (P.x - c.y) * g); }
        else o = vec2(c.x * (1.0 - 0.003 * s), c.y - 0.002 * s);
      }
      else if (k < 7.5) { o = polar(r * (1.0 + s * 0.007 * (r - P.x)), th + s * P.y * sin(P.z * r)); }
      else if (k < 8.5) { o = vec2(c.x + s * 0.002 * sin(P.z * c.y + t), c.y + P.w * s * 0.006 * (P.x + sin(P.y * c.y))); }
      else if (k < 9.5) { float a = th * P.x - P.y; o = c - s * (0.006 + 0.004 * (1.0 - min(r, 1.0))) * vec2(cos(a), sin(a)); }
      else if (k < 10.5) { float seg = 6.2831853 / P.x, fa = mod(th + P.z * t, seg); o = polar(r * (1.0 + s * (P.y - 1.0)), min(fa, seg - fa)); }
      else if (k < 11.5) { o = polar(r * (1.0 - s * P.z * sin(th * P.x) * cos(r * P.y)), th + s * P.w * cos(th * P.x) * sin(r * P.y)); }
      // (22 four-way mirror: each quarter a reflection of the next, the mirrors slowly turning; 23 top and bottom: the lower
      // half a reflection of the upper, spreading sideways. G-Force's mirrored looks, 2026-12-21. Reflecting: FAMS' refl)
      else if (k < 22.5) { float a = P.z * t, ca = cos(a), sa = sin(a); vec2 e = abs(vec2(ca * c.x + sa * c.y, ca * c.y - sa * c.x)); o = vec2(ca * e.x - sa * e.y, sa * e.x + ca * e.y) * (1.0 + s * (P.y - 1.0)); }
      else { o = vec2(c.x * (1.0 - s * P.x) + s * P.w * sin(c.y * 6.0 + t * 0.4), abs(c.y) * (1.0 + s * (P.y - 1.0))); }
      o.x /= aspect;
      return o + 0.5;
    }
    float mixMask(vec2 uv) {
      vec2 c = uv - 0.5; c.x *= aspect;
      float r = length(c), th = atan(c.y, c.x), k = mixK; vec4 P = mixP;
      if (k < 0.5) return clamp((max(0.0, P.x - abs(c.x)) + max(0.0, P.x - abs(c.y))) * P.y, 0.0, 1.0);
      if (k < 1.5) return smoothstep(-0.15, 0.15, sin(P.x * th + P.z * t));
      if (k < 2.5) return smoothstep(-0.2, 0.2, sin(r * P.x - t * P.z));
      if (k < 3.5) {
        float a = 1.0 - smoothstep(P.x - 0.04, P.x + 0.04, length(c - vec2(P.y, 0.0)));
        float b = 1.0 - smoothstep(P.x - 0.04, P.x + 0.04, length(c + vec2(P.y, 0.0)));
        return a + b - 2.0 * a * b;
      }
      if (k < 4.5) return 1.0 - smoothstep(P.y, P.y + 0.05, abs(c.y - 0.15 * sin(P.x * c.x + t * P.z)));
      if (k < 5.5) return 1.0 - smoothstep(P.x - 0.05, P.x + 0.05, r);
      // (later on 2026-12-10: boxes, diamonds, a donut, a strip across or down, a cone, on-off all over, on-off in rings)
      if (k < 6.5) { vec2 g = step(0.5, fract(c * P.x + vec2(0.13, 0.37) * t * P.z)); return abs(g.x - g.y); }
      if (k < 7.5) { vec2 g = abs(fract(c * P.x + 0.5) - 0.5); return 1.0 - smoothstep(0.2, 0.26, g.x + g.y); }
      if (k < 8.5) return smoothstep(P.x - 0.04, P.x, r) * (1.0 - smoothstep(P.y - 0.04, P.y, r));
      if (k < 9.5) return 1.0 - smoothstep(P.x, P.x + 0.04, abs(P.z > 0.0 ? c.y : c.x));
      if (k < 10.5) return 1.0 - smoothstep(-0.03, 0.03, abs(c.x) - (c.y + 0.55) * P.x);
      // (on-off: eased from one to the other and back, slowly, not flicked: the flicking strobed, 2026-12-10, the user's)
      if (k < 11.5) return smoothstep(0.2, 0.8, 0.5 + 0.5 * sin(6.2832 * t * P.x));
      return smoothstep(0.3, 0.7, abs(fract(r * P.y - t * P.x * 0.5) * 2.0 - 1.0));
    }`;
  // (highp where there is one, 2026-12-19: a phone's or TV's mediump places a point no finer than about 1 in 2000 across
  // the far half of the screen, coarser than the picture's own pixels once it's drawn sharply, so the trails went rough)
  // Streams (2026-12-20, the user's: "supposed to be abstract - motion based", after G-Force, whose fields make the picture):
  // smooth kinds of motion, 12-18 in FAMS below, StormAmp's own maths. Apart from FAMILY because they're smooth all over, so
  // the weak devices' mesh (MESH_VS) can carry them too. 12 parting (both ways from a slowly turning line, licking like
  // flames), 13 rays (out from the middle, some ways faster), 14 currents (ink in water), 15 eddies (three whirls wandering
  // about), 16 pull (drawn out one way, in the other), 17 spiral stream, 18 shear (bands sliding past each other)
  const STREAM = `
    vec2 streamSource(vec2 uv, float k, vec4 P, float s) {
      vec2 c = uv - 0.5; c.x *= aspect;
      vec2 o = c;
      if (k < 12.5) {
        float a = P.x + P.w * t; vec2 n = vec2(cos(a), sin(a)), m = vec2(-n.y, n.x); float d = dot(c, n);
        o = c - s * n * (P.y * d + 0.0022 * d / (0.03 + abs(d))) + s * m * P.z * sin(d * 11.0 + dot(c, m) * 6.0 + t * 0.6);
      } else if (k < 13.5) {
        float r = length(c), g = 0.5 + 0.5 * sin(atan(c.y, c.x + 0.00001) * P.x + P.w * t + 1.5 * sin(r * 3.0)), a = s * P.z;
        o = mat2(cos(a), sin(a), -sin(a), cos(a)) * c * (1.0 - s * (0.005 + P.y * g * g));
      } else if (k < 14.5) {
        vec2 v = vec2(sin(P.y * c.y + t * 0.31) + 0.6 * sin(P.z * (c.x + c.y) - t * 0.23), sin(P.y * c.x - t * 0.27) + 0.6 * sin(P.z * (c.x - c.y) + t * 0.19));
        o = c * (1.0 - s * P.w) - s * P.x * v;
      } else if (k < 15.5) {
        for (int i = 0; i < 3; i++) {
          float f = float(i), w = i == 1 ? -1.0 : 1.0;
          vec2 q = vec2(0.5 * sin(t * (0.09 + 0.04 * f) + P.y + f * 2.1), 0.3 * cos(t * (0.11 + 0.03 * f) + P.z + f * 1.7)), d = c - q;
          o += s * P.x * w * vec2(-d.y, d.x) / (0.06 + 5.0 * dot(d, d));
        }
        o *= 1.0 - s * P.w;
      } else if (k < 16.5) {
        float a = P.x + P.w * t; vec2 n = vec2(cos(a), sin(a)), m = vec2(-n.y, n.x); float x = dot(c, n), y = dot(c, m);
        o = n * x * (1.0 - s * P.y) + m * (y * (1.0 + s * P.y * 0.55) + s * P.z * sin(x * 8.0 + t * 0.5));
      } else if (k < 17.5) {
        float r = length(c), g = 0.5 + 0.5 * sin(P.x * atan(c.y, c.x + 0.00001) + P.z * log(r + 0.06) - t * 0.7), a = s * P.w;
        o = mat2(cos(a), sin(a), -sin(a), cos(a)) * c * (1.0 - s * (0.004 + P.y * g));
      } else if (k < 18.5) o = c * (1.0 - s * 0.003) + s * vec2(P.x * sin(P.y * c.y + t * 0.3), P.z * sin(P.w * c.x - t * 0.22));
      // (19 drift: the whole picture sliding one way, which way slowly turning, with a wave across it; 20 turning rings: rings
      // round the middle turning each its own way and speed; 21 orbit pull: drawn in towards a point going round the screen,
      // swirling as it goes. 2026-12-21, after watching G-Force)
      else if (k < 19.5) { float a = P.x + P.w * t; vec2 n = vec2(cos(a), sin(a)), m = vec2(-n.y, n.x); o = c - s * n * P.y + s * m * P.z * sin(dot(c, n) * 7.0 + t * 0.5); }
      else if (k < 20.5) { float r = length(c), a = s * P.y * sin(r * P.x - t * P.z); o = mat2(cos(a), sin(a), -sin(a), cos(a)) * c * (1.0 - s * P.w); }
      else { vec2 q = vec2(0.42 * cos(t * P.z + P.x), 0.26 * sin(t * P.z * 1.3 + P.x)), d = c - q; o = c + s * P.w * d / (0.25 + length(d)) + s * P.y * vec2(-d.y, d.x) / (0.12 + 4.0 * dot(d, d)); }
      o.x /= aspect;
      return o + 0.5;
    }`;
  const FINE = `#ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif
    `;
  const WARP = `${FINE}uniform sampler2D prev; uniform float decay; varying vec2 uv;
    uniform vec2 foc; uniform float symW, symA; uniform vec3 sy[6];
    uniform float soft, ebb, head;
    ${FLOW_FIELD}
    ${FAMILY}
    ${STREAM}
    vec2 anySource(vec2 u, float k, vec4 P) { return k > 11.5 && k < 21.5 ? streamSource(u, k, P, sf) : famSource(u, k, P, sf); }
    void main() {
      // (foc: where the motion's middle is, off the screen's middle (later on 2026-12-10, the user's: not every scene
      // centred); everything moved round it, so the tunnel, swirl or kaleidoscope is about that point)
      vec2 u0 = uv - foc;
      vec2 q = flowSource(u0, 1.0, 1.0) + foc;
      if (famW > 0.0) q = mix(q, anySource(u0, famK, famP) + foc, famW);
      if (mixW > 0.0) q = mix(q, anySource(u0, fam2K, fam2P) + foc, mixMask(u0) * mixW);
      float in_ = smoothstep(0.0, 0.04, q.x) * smoothstep(1.0, 0.96, q.x) * smoothstep(0.0, 0.04, q.y) * smoothstep(1.0, 0.96, q.y);   // (soft edges)
      float v = texture2D(prev, q).r * (1.0 - 4.0 * soft)
        + (texture2D(prev, q + vec2(0.0015, 0.0)).r + texture2D(prev, q - vec2(0.0015, 0.0)).r
         + texture2D(prev, q + vec2(0.0, 0.0015)).r + texture2D(prev, q - vec2(0.0, 0.0015)).r) * soft;
      // (a kaleidoscope's other slices, six of them each frame, all in turn (sy: turned by, and which way round; symA: where
      // the mirrors start), 2026-12-20. Every slice showed just the one to the right of the middle, so the whole screen lit
      // up when a shape went through that and went dark when it had gone: three rings swung it over 200% a second)
      if (symW > 0.0) {
        vec2 d = q - 0.5 - foc; d.x *= aspect;
        float ca = cos(symA), sa = sin(symA), s = 0.0;
        d = vec2(ca * d.x - sa * d.y, sa * d.x + ca * d.y);
        for (int i = 0; i < 6; i++) {
          vec2 e = vec2(d.x, d.y * sy[i].z);
          e = vec2(sy[i].x * e.x - sy[i].y * e.y, sy[i].y * e.x + sy[i].x * e.y);
          e = vec2(ca * e.x + sa * e.y, ca * e.y - sa * e.x); e.x /= aspect;
          s += texture2D(prev, e + 0.5 + foc).r;
        }
        v = mix(v, s / 6.0, symW);
      }
      // soft: how much each point blurs into the next; ebb: taken off each frame, so it reaches black; head: what's
      // brightest sinks quickly into the colours under it, so a line stays clear of its own trail
      gl_FragColor = vec4(vec3(max(0.0, v * decay - ebb - head * max(0.0, v - 0.38)) * in_), 1.0);
    }`;
  // The same, for the slower devices (quality, 2026-12-19): where the motion goes worked out at the corners of a 64 x 36
  // mesh, not for every point, and smooth between them, so each point only has the picture to read. Used while it can't
  // be told apart: never with the kaleidoscope, the mirror or the newer kinds of motion, whose folds fall between corners.
  // (The streams go through it too, 2026-12-20: famK 12 and up.)
  const MESH_VS = `attribute vec2 p; uniform vec2 foc; varying vec2 uv; uniform float famK, famW, sf; uniform vec4 famP;
    ${FLOW_FIELD}
    ${STREAM}
    void main() {
      vec2 u0 = p * 0.5 + 0.5 - foc; uv = flowSource(u0, 1.0, 1.0);
      if (famW > 0.0) uv = mix(uv, streamSource(u0, famK, famP, sf), famW);
      uv += foc; gl_Position = vec4(p, 0.0, 1.0);
    }`;
  const MESH_WARP = `${FINE}uniform sampler2D img; uniform float decay, soft, ebb, head; varying vec2 uv;
    void main() {
      vec2 e = smoothstep(vec2(0.0), vec2(0.04), uv) * smoothstep(vec2(1.0), vec2(0.96), uv);   // (soft edges)
      float v = texture2D(img, uv).r * (1.0 - 4.0 * soft)
        + (texture2D(img, uv + vec2(0.0015, 0.0)).r + texture2D(img, uv - vec2(0.0015, 0.0)).r
         + texture2D(img, uv + vec2(0.0, 0.0015)).r + texture2D(img, uv - vec2(0.0, 0.0015)).r) * soft;
      gl_FragColor = vec4(vec3(max(0.0, v * decay - ebb - head * max(0.0, v - 0.38)) * e.x * e.y), 1.0);
    }`;
  const SHAPE_VS = `attribute vec2 p; attribute float a; varying float va; void main() { va = a; gl_Position = vec4(p, 0.0, 1.0); }`;
  const SHAPE = `precision mediump float; uniform float bright; varying float va;
    void main() {
      gl_FragColor = vec4(vec3(va * bright), 1.0);
    }`;
  // The abstract shapes' lines (2026-12-20): thin, bright along the middle and fading to both edges (va.y: -1..1 across),
  // so they're clean at any size, with no stair-steps (the canvas has no smoothing of its own)
  const WIRE_VS = `attribute vec2 p; attribute vec2 a; varying vec2 va; void main() { va = a; gl_Position = vec4(p, 0.0, 1.0); }`;
  const WIRE = `precision mediump float; uniform float bright; varying vec2 va;
    void main() { float d = 1.0 - abs(va.y); gl_FragColor = vec4(vec3(va.x * bright * d * d * (3.0 - 2.0 * d)), 1.0); }`;
  // brightness through two colour maps, mid-change between them
  // then: cycled (the map run round as bands streaming through the brightness), turned round the
  // colour wheel (hue, plus spread: by angle and distance from the middle), saturated
  const SHOW = `${FINE}uniform sampler2D img, mapA, mapB; uniform float mix_, gain, hue, spread, cyc, cycAmt, sat, aspect, t, bendK, bendAmt, bgK, bgAmt;
    varying vec2 uv;
    vec3 mapAt(float v) { return mix(texture2D(mapA, vec2(v, 0.5)).rgb, texture2D(mapB, vec2(v, 0.5)).rgb, mix_); }
    vec3 turn(vec3 c, float a) { vec3 k = vec3(0.57735); float ca = cos(a); return c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca); }
    // the colour map bent now and then (2026-12-10, Colour Bends): 1 deeper (the dark end more), 2 glowing (the bright
    // end more), 3 running round (bands climbing through it), 4 there and back (the brightest turning dark again).
    // The black stays black in all of them.
    // there: up from 0 to 1 and back down, once each 1 of x (2026-12-20). Both it and the cycling below ran off the bright
    // end of the map straight on to its dark end: a hard, ragged line round everything, and every lit part flashing
    float there(float x) { return 1.0 - abs(2.0 * fract(x) - 1.0); }
    float bent(float v) {
      if (bendK < 1.5) return pow(v, 1.7);
      if (bendK < 2.5) return pow(v, 0.6) * smoothstep(0.0, 0.08, v);
      if (bendK < 3.5) return smoothstep(0.0, 0.2, v) * (0.12 + 0.88 * there(0.5 * v - 0.035 * t));
      return 1.0 - abs(1.0 - 2.0 * v);
    }
    void main() {
      #ifdef TABLE
      float raw = (uv.x * 256.0 - 0.5) / 255.0;
      #else
      float raw = texture2D(img, uv).r;
      #endif
      float v = pow(clamp(raw * gain, 0.0, 1.0), 0.85), still = pow(clamp(raw, 0.0, 1.0), 0.85);
      if (bendAmt > 0.0) { v = mix(v, bent(v), bendAmt); still = mix(still, bent(still), bendAmt); }
      vec3 col = mapAt(v);
      // (the bands by the brightness without the beat's flash (still), or every one of them jumped on each beat)
      vec3 cy = mapAt(0.3 + 0.7 * there(still * 1.5 - cyc)) * smoothstep(0.02, 0.22, v);
      col = mix(col, cy, cycAmt);
      vec2 c = uv - 0.5; c.x *= aspect;
      // (a background under the picture, not black (2026-12-10, the user's: "flow does not need to always be a black
      // background"; after G-Force's colour maps that start on a colour): 1 the palette's own glow, brighter in the middle;
      // 2 deep colour, two dark shades of the palette's opposite colours across it, turning slowly; 3 sky, the palette's
      // dim colours from the bottom up. Only where the picture's dark, so the shapes stay as they are; never fed back)
      if (bgAmt > 0.0) {
        vec3 bg;
        if (bgK < 1.5) bg = mapAt(0.42) * (0.34 - 0.2 * length(c));
        else if (bgK < 2.5) { float g = 0.5 + 0.5 * sin(dot(c, vec2(cos(0.05 * t), sin(0.05 * t))) * 2.4);
          bg = mix(turn(mapAt(0.5), 3.1416), turn(mapAt(0.35), 2.0), g) * 0.3; }
        else bg = mix(mapAt(0.3) * 0.3, mapAt(0.55) * 0.42, smoothstep(-0.5, 0.6, c.y));
        col += max(bg, 0.0) * bgAmt * (1.0 - smoothstep(0.0, 0.4, v));
      }
      float ang = atan(c.y, c.x);
      #ifdef TABLE
      col = turn(col, uv.y * 6.2831853);
      #else
      col = turn(col, hue + spread * (1.3 * sin(3.0 * ang + t * 0.4) + 6.0 * length(c)));
      #endif
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      gl_FragColor = vec4(clamp(mix(vec3(l), col, sat), 0.0, 1.0), 1.0);
    }`;

  // The same colours by a table (2026-12-19): with no background under it, a point's colour hangs on two things only, how
  // bright it is there and how far round the wheel it's turned. So the sums above are done once a frame for each pair
  // (TABLE: 256 brightnesses across, 64 turns up), and the screen looks them up: the same picture, for a fraction of the
  // work. The turn's worked out at the mesh's corners (meshReady), smooth between
  const LOOK_VS = `attribute vec2 p; uniform float hue, spread, aspect, t; varying vec2 uv; varying float tn;
    void main() {
      uv = p * 0.5 + 0.5; vec2 c = uv - 0.5; c.x *= aspect; float l = length(c), ang = l > 0.0001 ? atan(c.y, c.x) : 0.0;
      tn = (hue + spread * (1.3 * sin(3.0 * ang + t * 0.4) + 6.0 * l)) / 6.2831853; gl_Position = vec4(p, 0.0, 1.0);
    }`;
  const LOOK = `${FINE}uniform sampler2D img, table; varying vec2 uv; varying float tn;
    void main() { gl_FragColor = vec4(texture2D(table, vec2((texture2D(img, uv).r * 255.0 + 0.5) / 256.0, tn)).rgb, 1.0); }`;
  function program(vs, fs) {
    const p = make("Program");
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = make("Shader", type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
    return { p, u, pos: gl.getAttribLocation(p, "p"), a: gl.getAttribLocation(p, "a") };
  }
  // Backtrace a screen mesh through the trail field. Neighbouring patches let go
  // at different rates so even a steady wind shears the image into ribbons.
  const STAMP_VS = `attribute vec2 p; uniform vec4 box; uniform mediump float melt, fx; uniform float grow; varying vec2 uv;
    ${FLOW_FIELD}
    void main() {
      vec2 pos = box.xy + p * box.zw * grow;
      vec2 source = p * grow;
      if (melt > 0.0 && fx < 0.5) {
        pos = p;
        vec2 q = pos * 0.5 + 0.5;
        vec2 field = pos * vec2(aspect, 1.0);
        float grain = sin(field.x * 21.0 + field.y * 12.0 + 2.0 * sin(field.y * 9.0))
                    * cos(field.y * 17.0 - field.x * 6.0);
        float steps = melt * melt * (8.0 + 7.0 * grain);
        for (int i = 0; i < 4; ++i) q = flowSource(q, steps, melt * melt);
        source = (q * 2.0 - 1.0 - box.xy) / box.zw;
      }
      uv = source * vec2(0.5, -0.5) + 0.5;
      gl_Position = vec4(pos, 0.0, 1.0);
    }`;
  // fx (vizset.js VIZ_SONG_FX): 0 Melt (the tear above, and its ink in the trails), 2 Digital Glitch, 3 Burn,
  // 4 TV Static, 6 a plain fade (Reduce Motion); Ash (1) is ASH's. Each runs on melt (0 whole .. 1 gone) and is
  // the picture untouched at 0. tm: seconds (kept under 600: songQuads); cells: the glitch's blocks across and down.
  // (highp where the phone has it, and a hash with no sin() or big numbers: on phones mediump is 16-bit, where the
  // old sin hash overflowed to NaN, so the static, the glitch's blocks and the burn's edge never showed: just a fade)
  const STAMP = `#ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif
    uniform sampler2D txt;
    uniform mediump float melt, fx;   // (as STAMP_VS has them: a uniform in both must match)
    uniform float over, lastMelt, tm; uniform vec2 cells; varying vec2 uv;
    float h21(vec2 p) { vec3 r = fract(vec3(mod(p, 289.0).xyx) * 0.1031); r += dot(r, r.yzx + 33.33); return fract((r.x + r.y) * r.z); }
    float vnoise(vec2 p) {
      vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
    }
    bool outside(vec2 q) { return min(q.x, q.y) < 0.0 || max(q.x, q.y) > 1.0; }
    void main() {
      float m = melt;
      if (fx > 0.5) {
        vec2 q = uv;
        vec4 c;
        if (m <= 0.0) {
          if (outside(q)) discard;
          c = texture2D(txt, q);
        } else if (fx < 2.5) {                       // Digital Glitch: rows jolt, blocks pop away, colours split
          float tick = floor(tm * 14.0), row = floor(q.y * cells.y * 0.5);
          q.x += step(0.55, h21(vec2(row, tick))) * (h21(vec2(tick, row) + 3.1) - 0.5) * 0.3 * sin(3.14159 * m);
          vec2 b = floor(q * cells);
          float gone = h21(b + 7.0) - (m * 1.1 - 0.05);
          if (outside(q) || gone < 0.0) discard;
          float split = 0.035 * m;
          c = texture2D(txt, q);
          c.r = texture2D(txt, vec2(q.x + split, q.y)).r; c.b = texture2D(txt, vec2(q.x - split, q.y)).b;
          c.rgb = mix(c.rgb, floor(c.rgb * 5.0 + 0.5) / 5.0, step(0.05, m));
          float edge = 1.0 - smoothstep(0.0, 0.1, gone);
          vec3 tint = h21(b + tick) > 0.5 ? vec3(0.2, 1.0, 0.9) : vec3(1.0, 0.15, 0.8);
          c.rgb = mix(c.rgb, tint, edge * 0.75);
        } else if (fx < 3.5) {                       // Burn: up from the bottom, along a ragged glowing edge
          float th = 0.6 * (vnoise(q * 7.0) * 0.7 + vnoise(q * 19.0) * 0.3) + 0.4 * (1.0 - q.y);
          float e = th - (m * 1.4 - 0.2);
          if (outside(q) || e < 0.0) discard;
          c = texture2D(txt, q);
          float g = 1.0 - smoothstep(0.0, 0.06, e);
          c.rgb *= 1.0 - 0.75 * (1.0 - smoothstep(0.04, 0.16, e));
          c.rgb = mix(c.rgb, mix(vec3(1.0, 0.95, 0.65), vec3(1.0, 0.35, 0.04), smoothstep(0.0, 0.04, e)), g);
          c.a = min(1.0, c.a * (1.0 + 2.0 * g));
        } else if (fx < 4.5) {                       // TV Static: loses its hold, breaks up into snow, the snow dies away
          if (outside(q)) discard;
          float tune = smoothstep(0.0, 0.55, m), tick = floor(tm * 30.0);
          vec2 s = q;
          s.x += (h21(vec2(floor(q.y * 70.0), tick)) - 0.5) * 0.1 * tune * tune;   // (rows slipping sideways)
          vec4 pic = texture2D(txt, clamp(s, 0.0, 1.0));
          float snow = h21(floor(gl_FragCoord.xy / 2.0) + vec2(tick * 7.0, tick * 13.0));
          snow *= 0.7 + 0.3 * sin((q.y + tm * 0.6) * 14.0);                     // (a rolling bar)
          // (only in the picture's own shape, the letters and the cover, and only the bright specks: the dark ones are
          // see-through, so it's static over the visualiser, never a dark box)
          c.rgb = mix(pic.rgb, vec3(0.85 + 0.15 * snow), tune) * (0.88 + 0.12 * sin(q.y * 320.0));
          c.a = pic.a * mix(1.0, min(1.0, snow * snow * 1.6), tune) * (1.0 - smoothstep(0.6, 1.0, m));
        } else {                                     // a plain fade
          if (outside(q)) discard;
          c = texture2D(txt, q);
          c.a *= 1.0 - m;
        }
        if (over < 0.5) discard;
        gl_FragColor = c;
        return;
      }
      if (min(uv.x, uv.y) < 0.0 || max(uv.x, uv.y) > 1.0) discard;
      vec4 c = texture2D(txt, uv);
      float start = 0.52 + 0.18 * sin(uv.x * 17.0 + uv.y * 12.0 + sin(uv.y * 23.0));
      float released = smoothstep(start, start + 0.30, melt);
      if (over > 0.5) {
        gl_FragColor = vec4(c.rgb, c.a * (1.0 - released));
      } else {
        float ink = abs(released - smoothstep(start, start + 0.30, lastMelt));
        float brightness = dot(c.rgb, vec3(0.30, 0.59, 0.11));
        gl_FragColor = vec4(vec3(brightness * c.a * ink), 1.0);
      }
    }`;
  // Ash: the picture as a grid of specks (points, each showing its own bit of it), let go in a sweep from the left
  // with a little at random, greying and shrinking as they drift up and away (melt 0 whole .. 1 gone; coming in,
  // the same backwards: gathered out of the dust). box as STAMP_VS's; pt: a speck's size in pixels (a cell, just
  // over); span: that, as a part of the picture across and down.
  const ASH_VS = `attribute vec2 p; uniform vec4 box; uniform float melt, aspect, pt, tm; varying vec2 cell; varying float k, shrink;
    float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    void main() {
      cell = p;
      float r = h21(p * 91.7), r2 = h21(p * 57.3 + 3.0);
      float th = clamp(0.72 * (0.7 * p.x + 0.3 * (1.0 - p.y)) + 0.28 * r, 0.0, 1.0);
      k = clamp((melt * 1.35 - th) / 0.35, 0.0, 1.0);
      vec2 pos = box.xy + vec2(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0) * box.zw;
      vec2 off = vec2(0.3 + 0.55 * r, 0.2 + 0.5 * r2) * k * k + 0.05 * k * vec2(sin(tm * 2.1 + r * 40.0), cos(tm * 1.7 + r2 * 40.0));
      gl_Position = vec4(pos + off * vec2(1.0 / aspect, 1.0), 0.0, 1.0);
      shrink = 1.0 - 0.7 * k;
      gl_PointSize = max(1.0, pt * shrink);
    }`;
  const ASH = `precision mediump float; uniform sampler2D txt; uniform vec2 span; varying vec2 cell; varying float k, shrink;
    void main() {
      vec2 q = cell + (gl_PointCoord - 0.5) * span * shrink;
      if (min(q.x, q.y) < 0.0 || max(q.x, q.y) > 1.0) discard;
      vec4 c = texture2D(txt, q);
      float g = dot(c.rgb, vec3(0.30, 0.59, 0.11));
      c.rgb = mix(c.rgb, vec3(0.34, 0.30, 0.27) * (0.55 + 0.9 * g), smoothstep(0.0, 0.35, k));
      c.a *= 1.0 - smoothstep(0.4, 1.0, k);
      gl_FragColor = c;
    }`;
  // (and Square Shatter (11), Beam (12) and Flare (13), later the same day)
  // Shatter (7), Fold (8), Swell (9) and Unfurl (10) (2026-12-10, after G-Force's title animations; StormAmp's own): the
  // picture cut into a grid of triangles (shardMesh: each corner's p, and a, its triangle's middle), each moved whole.
  // melt 0 whole .. 1 gone, as the others; coming in it runs backwards. Shatter: the pieces fly out and fall, turning,
  // glinting; Fold: folded up like a paper fan, strip by strip from the bottom; Swell: grows, brightens and fades out;
  // Unfurl: rolled up from the left like a scroll. box as STAMP_VS's.
  const SHARD_VS = `attribute vec2 p; attribute vec2 a; uniform vec4 box; uniform float melt, fx; varying vec2 uv; varying float fade, shade;
    float h1(vec2 q) { return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      float m = melt; vec2 q = p; fade = 1.0; shade = 1.0;
      vec2 cell = (floor((a * 0.5 + 0.5) * vec2(14.0, 10.0)) + 0.5) / vec2(14.0, 10.0) * 2.0 - 1.0;
      if (fx < 7.5) {
        float h = h1(a), k = clamp((m * 1.6 - 0.35 * h - 0.25 * length(cell)) / 0.7, 0.0, 1.0), ang = (h - 0.5) * 7.0 * k;
        vec2 d = p - a;
        q = a + mat2(cos(ang), sin(ang), -sin(ang), cos(ang)) * d * (1.0 - 0.3 * k);
        q += normalize(a + vec2(0.001, 0.0013)) * k * k * (0.6 + 0.8 * h) + vec2(0.0, -0.5 * k * k);
        fade = 1.0 - k * k; shade = 1.0 + 2.4 * k * (1.0 - k);
      } else if (fx < 8.5) {
        float row = cell.y * 0.5 + 0.5, k = clamp(m * 1.5 - (1.0 - row) * 0.5, 0.0, 1.0), ang = k * 1.5708;
        q.y = cell.y + (p.y - cell.y) * cos(ang);
        q.y = mix(q.y, 1.0, k * k * 0.85);
        shade = 0.55 + 0.45 * cos(ang) + (mod(floor((cell.y + 1.0) * 5.0), 2.0) < 0.5 ? 0.15 : -0.1) * k;
        fade = 1.0 - smoothstep(0.7, 1.0, k);
      } else if (fx < 9.5) {
        q = p * (1.0 + 1.2 * m * m) * (1.0 + 0.03 * m * sin(p.y * 9.0 + m * 12.0));
        fade = pow(1.0 - m, 1.5); shade = 1.0 + 1.5 * m;
      } else if (fx < 10.5) {
        float col = cell.x * 0.5 + 0.5, k = clamp(m * 1.5 - col * 0.5, 0.0, 1.0), ang = k * 1.5708;
        q.x = cell.x + (p.x - cell.x) * cos(ang);
        q.x = mix(q.x, -1.0, k * k * 0.85);
        shade = 0.5 + 0.5 * cos(ang);
        fade = 1.0 - smoothstep(0.7, 1.0, k);
      } else if (fx < 11.5) {                              // Square Shatter: each square whole, shrinking and flying straight out
        float h = h1(cell), k = clamp((m * 1.5 - 0.4 * h) / 0.75, 0.0, 1.0);
        q = cell + (p - cell) * (1.0 - 0.85 * k) + normalize(cell + vec2(0.001, 0.0013)) * k * (0.5 + 1.2 * h);
        fade = 1.0 - k; shade = 1.0 + 1.6 * k * (1.0 - k);
      } else if (fx < 12.5) {                              // Beam: squeezed to a line of light across its middle, stretched out
        float k = smoothstep(0.0, 1.0, m);
        q = vec2(p.x * (1.0 + 0.9 * k * k), p.y * (1.0 - k));
        shade = 1.0 + 4.0 * k; fade = 1.0 - smoothstep(0.75, 1.0, m);
      } else {                                             // Flare: a streak of light sweeps across as it fades
        float sx = -1.4 + 2.8 * clamp(m * 1.25, 0.0, 1.0), d = p.x - sx + 0.3 * p.y;
        shade = 1.0 + 3.5 * exp(-d * d * 14.0) * (1.0 - m * 0.5);
        fade = 1.0 - smoothstep(0.35, 1.0, m);
      }
      uv = p * vec2(0.5, -0.5) + 0.5;
      gl_Position = vec4(box.xy + q * box.zw, 0.0, 1.0);
    }`;
  const SHARD = `precision mediump float; uniform sampler2D txt; varying vec2 uv; varying float fade, shade;
    void main() {
      if (min(uv.x, uv.y) < 0.0 || max(uv.x, uv.y) > 1.0 || fade <= 0.0) discard;
      vec4 c = texture2D(txt, uv);
      gl_FragColor = vec4(min(c.rgb * shade, vec3(1.0)), c.a * fade);
    }`;
  // the cover drifting through (2026-12-10, Cover Drifts Through): stamped faintly into the trails (its brightness,
  // pen), so the flow carries it off as it goes; box as STAMP_VS's, turned by ang
  const DRIFT_VS = `attribute vec2 p; uniform vec4 box; uniform float ang, aspect; varying vec2 uv;
    void main() { vec2 q = mat2(cos(ang), sin(ang), -sin(ang), cos(ang)) * (p * box.zw); q.x /= aspect; uv = p * vec2(0.5, -0.5) + 0.5; gl_Position = vec4(box.xy + q, 0.0, 1.0); }`;
  const DRIFT = `precision mediump float; uniform sampler2D txt; uniform float pen; varying vec2 uv;
    void main() { vec4 c = texture2D(txt, uv); gl_FragColor = vec4(vec3(dot(c.rgb, vec3(0.30, 0.59, 0.11)) * c.a * pen), 1.0); }`;
  // (how full the picture is: the trails read at 16 x 9 points, 2026-12-11, the user's screenshots of a screen washed out
  // near white, its colours turning all at once; see fillCheck)
  const PROBE = `precision mediump float; uniform sampler2D img; varying vec2 uv; void main() { gl_FragColor = vec4(texture2D(img, uv).rrr, 1.0); }`;
  let warpMesh = null, meshB = null, meshN = 0, lite = false, tabler = null, looker = null, tabTex = null, tabFb = null;   // (the mesh's and the table's: made the first time they're wanted)
  let warp, shape, wire, show, stamp, ash, shard, drift, probe;
  try { probe = program(VS, PROBE); warp = program(VS, WARP); shape = program(SHAPE_VS, SHAPE); wire = program(WIRE_VS, WIRE); show = program(VS, SHOW); stamp = program(STAMP_VS, STAMP); ash = program(ASH_VS, ASH); shard = program(SHARD_VS, SHARD); drift = program(DRIFT_VS, DRIFT); }
  catch (e) { console.warn("Flow visualiser:", e); free(); return null; }

  const quad = make("Buffer");
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const strip = make("Buffer");

  // One strip, with degenerate triangles between rows. The fragment shader only
  // interpolates coordinates and samples the art, even during a full-screen pull.
  const pullMesh = make("Buffer"), pullVertices = [];
  for (let row = 0; row < 48; row++) {
    const y = row / 24 - 1, nextY = (row + 1) / 24 - 1;
    if (row) pullVertices.push(1, y, -1, y);
    for (let col = 0; col <= 96; col++) {
      const x = col / 48 - 1;
      pullVertices.push(x, y, x, nextY);
    }
  }
  const pullCount = pullVertices.length / 2;
  gl.bindBuffer(gl.ARRAY_BUFFER, pullMesh);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pullVertices), gl.STATIC_DRAW);
  // Shatter's, Fold's, Swell's and Unfurl's triangles (SHARD_VS): 14 x 10 squares, each two triangles, every corner
  // [x, y, the triangle's middle x, y]
  const shardMesh = make("Buffer"), shardVertices = [];
  for (let row = 0; row < 10; row++) for (let col = 0; col < 14; col++) {
    const x0 = col / 7 - 1, x1 = (col + 1) / 7 - 1, y0 = row / 5 - 1, y1 = (row + 1) / 5 - 1;
    for (const tr3 of [[[x0, y0], [x1, y0], [x1, y1]], [[x0, y0], [x1, y1], [x0, y1]]]) {
      const mx = (tr3[0][0] + tr3[1][0] + tr3[2][0]) / 3, my = (tr3[0][1] + tr3[1][1] + tr3[2][1]) / 3;
      for (const [x, y] of tr3) shardVertices.push(x, y, mx, my);
    }
  }
  const shardCount = shardVertices.length / 4;
  gl.bindBuffer(gl.ARRAY_BUFFER, shardMesh);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(shardVertices), gl.STATIC_DRAW);
  // Ash's specks: the cover's 96 x 96, the title's 128 x 64 (its picture's twice as wide as it's tall)
  const specks = (nx, ny) => {
    const v = new Float32Array(nx * ny * 2); let i = 0;
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { v[i++] = (x + 0.5) / nx; v[i++] = (y + 0.5) / ny; }
    const b = make("Buffer"); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    return { b, nx, ny, n: nx * ny };
  };
  const artSpecks = specks(96, 96), titleSpecks = specks(128, 64);

  function texture(w, h, data) {
    const t = make("Texture");
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data || null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  let W = 0, H = 0, bufs = [];
  // Too full (2026-12-11, the user's: "one of those ugly full screen effects": a shape drawing a lot each frame into a
  // motion that keeps nearly all of it, the whole screen near white, the colours sweeping it at once). Every 8th frame
  // the trails are read at 16 x 9 points (a tiny copy, read back); where more than a quarter is bright, or the whole is
  // brighter than a third on average (the usual scenes: a quarter to a third), the shapes are drawn dimmer (a kaleidoscope
  // copies each all over the screen, every frame) and the trails fade
  // faster (gov, eased up over half a second and back over three) till it's down again. fillNow: the last reading
  const PW = 16, PH = 9, probePx = new Uint8Array(PW * PH * 4);
  let probeTex = null, probeFb = null, probeN = 0, gov = 0, govTo = 0, fillNow = { full: 0, mean: 0 };
  function fillCheck(tex) {
    if (!probeFb) {
      probeTex = texture(PW, PH); probeFb = make("Framebuffer");
      gl.bindFramebuffer(gl.FRAMEBUFFER, probeFb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, probeTex, 0);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, probeFb);
    gl.viewport(0, 0, PW, PH);
    gl.disable(gl.BLEND);
    gl.useProgram(probe.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(probe.u.img, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(probe.pos);
    gl.vertexAttribPointer(probe.pos, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.readPixels(0, 0, PW, PH, gl.RGBA, gl.UNSIGNED_BYTE, probePx);
    let full = 0, sum = 0, lit = 0;   // (lit: how much of it has any of the trails at all: the abstract shapes keep some dark, 2026-12-20)
    for (let i = 0; i < PW * PH; i++) { const v = probePx[i * 4]; sum += v; if (v > 140) full++; if (v > 26) lit++; }
    fillNow = { full: full / (PW * PH), mean: sum / (PW * PH * 255) };
    govTo = Math.max(0, Math.min(1, Math.max((fillNow.full - 0.25) / 0.25, (fillNow.mean - 0.34 + 0.12 * airyNow) / 0.16, airyNow * (lit / (PW * PH) - 0.66) / 0.2)));   // (a lot bright, or all of it lit)
  }
  // (another size: the trails there are carried over, 2026-12-19, so the picture's drawn finer or coarser with no start
  // from black)
  function size(w, h) {
    if (w === W && h === H) return;
    const old = bufs, was = old.length ? old[cur] : null;
    W = w; H = h;
    bufs = [0, 1].map(() => {
      const tex = texture(W, H), fb = make("Framebuffer");
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      return { tex, fb };
    });
    if (was) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, bufs[cur].fb);
      gl.viewport(0, 0, W, H); gl.disable(gl.BLEND);
      gl.useProgram(probe.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, was.tex); gl.uniform1i(probe.u.img, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(probe.pos);
      gl.vertexAttribPointer(probe.pos, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    for (const b of old) { unmake(b.tex); unmake(b.fb); }
  }
  // how finely (viz.js, tvviz.js: VizQual): lite or cheap, the quicker way of moving the trails and colouring them (MESH_VS, TABLE)
  function quality(q) { lite = !!(q && (q.lite || q.cheap)); }
  function meshReady() {
    if (warpMesh) return true;
    if (warpMesh === false) return false;
    try {
      warpMesh = program(MESH_VS, MESH_WARP); tabler = program(VS, "#define TABLE\n" + SHOW); looker = program(LOOK_VS, LOOK);
      tabTex = texture(256, 64); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      tabFb = make("Framebuffer"); gl.bindFramebuffer(gl.FRAMEBUFFER, tabFb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tabTex, 0);
    } catch (e) { warpMesh = false; return false; }
    const NX = 64, NY = 36, v = [];
    for (let y = 0; y < NY; y++) {
      const a = y / NY * 2 - 1, b = (y + 1) / NY * 2 - 1;
      if (y) v.push(1, a, -1, a);
      for (let x = 0; x <= NX; x++) v.push(x / NX * 2 - 1, a, x / NX * 2 - 1, b);
    }
    meshB = make("Buffer"); meshN = v.length / 2;
    gl.bindBuffer(gl.ARRAY_BUFFER, meshB); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    return true;
  }

  // ---- colour maps: brightness 0..1 -> colour, from stops [at, "#rrggbb"]
  const MAPS = [
    [[0, "#000000"], [0.25, "#3a0a5e"], [0.5, "#c2185b"], [0.75, "#ff9800"], [1, "#fff6d5"]],   // dusk
    [[0, "#000000"], [0.3, "#02295a"], [0.6, "#0aa3c2"], [0.85, "#9ff5e6"], [1, "#ffffff"]],    // deep water
    [[0, "#000000"], [0.3, "#0b3d1e"], [0.55, "#21b36b"], [0.8, "#b8f25c"], [1, "#fffde0"]],    // aurora
    [[0, "#000000"], [0.3, "#5a0000"], [0.55, "#e53900"], [0.8, "#ffc400"], [1, "#ffffff"]],    // embers
    [[0, "#000000"], [0.25, "#1a1446"], [0.5, "#5b3fd6"], [0.75, "#4fd2ff"], [1, "#ffffff"]],   // nebula
    [[0, "#000000"], [0.3, "#3d2600"], [0.6, "#e5a00d"], [0.85, "#ffe08a"], [1, "#ffffff"]],    // StormAmp amber
    [[0, "#000000"], [0.2, "#00205b"], [0.4, "#8a00c2"], [0.6, "#ff2d75"], [0.8, "#ffd23f"], [1, "#ffffff"]],   // neon
    [[0, "#000000"], [0.3, "#0d2b45"], [0.55, "#5fa8d3"], [0.8, "#dff3ff"], [1, "#ffffff"]],    // ice
    [[0, "#000000"], [0.25, "#12002b"], [0.45, "#6a00ff"], [0.65, "#00e5a0"], [0.85, "#e8ff3a"], [1, "#ffffff"]],   // acid
    [[0, "#000000"], [0.15, "#4b0082"], [0.3, "#0040ff"], [0.45, "#00d0ff"], [0.6, "#00ff6a"], [0.75, "#fff200"], [0.88, "#ff6a00"], [1, "#ff0040"]],   // rainbow
    [[0, "#000000"], [0.2, "#ff006e"], [0.4, "#8338ec"], [0.6, "#3a86ff"], [0.8, "#ffbe0b"], [1, "#ffffff"]],   // candy
    [[0, "#000000"], [0.15, "#ff0080"], [0.3, "#00ffd5"], [0.45, "#ff8000"], [0.6, "#7a00ff"], [0.75, "#a6ff00"], [0.9, "#ff00ff"], [1, "#ffffff"]],   // psychedelic
    // (12-25, later on 2026-12-10, after G-Force's many: StormAmp's own. 22-25 light backgrounds, the lines dark: only
    // when picked, or with Light Backgrounds on; 19-21 with dark gaps between their colours)
    [[0, "#000000"], [0.3, "#2b0000"], [0.55, "#8b0000"], [0.8, "#ff3b1f"], [1, "#ffd0b0"]],    // blood moon
    [[0, "#000000"], [0.25, "#001a33"], [0.5, "#0066ff"], [0.7, "#00e5ff"], [0.85, "#e0ffff"], [1, "#ffffff"]],   // voltage
    [[0, "#000000"], [0.2, "#200000"], [0.4, "#a00000"], [0.6, "#ff4000"], [0.78, "#ff9a00"], [0.92, "#ffe066"], [1, "#ffffff"]],   // inferno
    [[0, "#000000"], [0.35, "#262626"], [0.65, "#8c8c8c"], [1, "#ffffff"]],                       // charcoal
    [[0, "#000000"], [0.3, "#3b1a1a"], [0.6, "#c47a6a"], [0.85, "#f2c9b8"], [1, "#fff4ee"]],    // rose gold
    [[0, "#000000"], [0.3, "#003322"], [0.6, "#2ec4a0"], [0.85, "#c8ffe8"], [1, "#ffffff"]],    // mint
    [[0, "#000000"], [0.3, "#2a1a0a"], [0.6, "#9c7446"], [0.85, "#e8d2a8"], [1, "#fff8e8"]],    // sepia
    [[0, "#000000"], [0.18, "#00ff66"], [0.3, "#000000"], [0.48, "#ff00cc"], [0.6, "#000000"], [0.8, "#ffee00"], [0.9, "#101010"], [1, "#ffffff"]],   // gap acid
    [[0, "#000000"], [0.2, "#ff3d00"], [0.32, "#000000"], [0.52, "#ffb300"], [0.64, "#000000"], [0.85, "#fff176"], [1, "#ffffff"]],   // gap fire
    [[0, "#000000"], [0.2, "#00e5ff"], [0.32, "#000000"], [0.52, "#ff2fb9"], [0.64, "#000000"], [0.85, "#c0c0ff"], [1, "#ffffff"]],   // gap neon
    [[0, "#f4efe4"], [0.3, "#c9b99a"], [0.6, "#5a4630"], [0.85, "#1e1408"], [1, "#000000"]],    // paper
    [[0, "#e8f4ff"], [0.3, "#9cc7f0"], [0.6, "#2a5d9f"], [0.85, "#0b1d3a"], [1, "#000010"]],    // daylight
    [[0, "#fff0f6"], [0.3, "#ffb3d1"], [0.6, "#c2185b"], [0.85, "#4a0026"], [1, "#000000"]],    // blossom
    [[0, "#f0fff4"], [0.3, "#a8e6b8"], [0.6, "#1f7a3e"], [0.85, "#0a2a14"], [1, "#000000"]],    // meadow
    // (26-31, 2026-12-21, after watching G-Force: StormAmp's own. The banded ones go through their colours several times,
    // so a fading trail leaves rings of colour behind it)
    [[0, "#000000"], [0.3, "#0a2a00"], [0.55, "#3fbf00"], [0.78, "#c6ff1a"], [1, "#ffffe0"]],    // toxic
    [[0, "#000000"], [0.25, "#14003d"], [0.5, "#4b1fd1"], [0.72, "#b05cff"], [0.9, "#f0d0ff"], [1, "#ffffff"]],   // ultraviolet
    [[0, "#000000"], [0.3, "#00303a"], [0.55, "#1a9fb0"], [0.75, "#f2c230"], [1, "#fff6d0"]],    // teal and gold
    [[0, "#000000"], [0.12, "#3a1600"], [0.22, "#c25a00"], [0.3, "#3a1600"], [0.42, "#e07a10"], [0.5, "#4a2000"], [0.64, "#ffa030"], [0.72, "#5a2a00"], [0.86, "#ffd080"], [1, "#ffffff"]],   // copper bands
    [[0, "#000000"], [0.12, "#001a3a"], [0.22, "#0060c0"], [0.3, "#001a3a"], [0.42, "#00a0e0"], [0.5, "#002a4a"], [0.64, "#40e0ff"], [0.72, "#003a5a"], [0.86, "#b0f4ff"], [1, "#ffffff"]],   // ocean bands
    [[0, "#000000"], [0.25, "#2a0030"], [0.5, "#a0105a"], [0.72, "#ff5a1f"], [0.9, "#ffd27a"], [1, "#ffffff"]],   // magma
  ];
  const LIGHT_MAPS = [22, 23, 24, 25];
  // colour moods, with the colour maps: [spread round the picture, cycling, saturation]
  // (the rainbow ones; the colour map's own colours: COLOURS, no spread, no cycling)
  const MOODS = [[0.6, 0, 1.45], [0, 1, 1.4], [1.1, 0.75, 1.6], [0.35, 0.45, 1.7], [0.8, 0.3, 1.5]];
  const COLOURS = [0, 0, 1.3];
  const RAINBOW_MAPS = [9, 11];                                  // (rainbow, psychedelic: only for rainbow turns)
  function mapTex(stops) {
    const px = new Uint8Array(256 * 4);
    const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    for (let i = 0; i < 256; i++) {
      const x = i / 255;
      let k = 0;
      while (k < stops.length - 2 && x > stops[k + 1][0]) k++;
      const [a, ca] = stops[k], [b, cb] = stops[k + 1];
      const f = Math.min(1, Math.max(0, (x - a) / (b - a)));
      const A = rgb(ca), B = rgb(cb);
      for (let c = 0; c < 3; c++) px[i * 4 + c] = Math.round(A[c] + (B[c] - A[c]) * f);
      px[i * 4 + 3] = 255;
    }
    return texture(256, 1, px);
  }
  const maps = MAPS.map(mapTex);
  // Christmas: its own colour map (not among the usual), and its mood: no spread round the
  // picture (red and green stay red and green), the map run through as bands
  const XMAS_MAP = mapTex([[0, "#000000"], [0.18, "#06331a"], [0.36, "#1b9e3e"], [0.52, "#c1121f"], [0.68, "#e01e2b"], [0.84, "#ffd166"], [1, "#fffaf0"]]);
  const XMAS_MOOD = [0, 0.6, 1.35];
  // the other themes': black, then their palette's colours (made the first time)
  const themeMaps = {};
  const themeMap = (id) => {
    if (id === "christmas") return XMAS_MAP;
    if (!themeMaps[id]) {
      const p = VIZ_PALETTES.find((x) => x[0] === id), cols = p && p[2] ? p[2] : ["#ffffff"];
      // (dark at the bottom, the first colour dimmed, then the rest: the faint trails stay dark, as Christmas's)
      const dim = (h, f) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(h.slice(i, i + 2), 16) * f).toString(16).padStart(2, "0")).join("");
      themeMaps[id] = mapTex([[0, "#000000"], [0.22, dim(cols[0], 0.3)], ...cols.map((c, i) => [0.45 + (0.55 * i) / Math.max(1, cols.length - 1), c])]);
    }
    return themeMaps[id];
  };

  // ---- motions (blended into each other) and shapes (crossfaded)
  const M = (o) => ({ zoom: 1, rot: 0, swirl: 0, ripple: 0, kal: 0, bulge: 0, wave: 0, twin: 0, mir: 0, arms: 0, breathe: 0, ...o, drift: o.drift || [0, 0] });
  const MKEYS = ["zoom", "rot", "swirl", "ripple", "kal", "bulge", "wave", "twin", "mir", "arms", "breathe"];
  const MOTIONS = [
    M({ zoom: 0.965, rot: 0.006 }),                          // tunnel: streams outward
    M({ zoom: 1.03, rot: -0.01 }),                           // falling inward
    M({ zoom: 0.985, swirl: 0.06 }),                         // whirlpool
    M({ zoom: 0.99, rot: 0.004, ripple: 0.012 }),            // ripples
    M({ zoom: 0.995, rot: 0.003, swirl: 0.02, drift: [0, -0.005] }),   // rising smoke
    M({ zoom: 0.992, rot: 0.035 }),                          // spin
    M({ zoom: 1.0, rot: -0.02, swirl: -0.05, ripple: 0.006 }),   // eddy
    M({ zoom: 0.975, rot: 0.012, kal: 1 }),                  // kaleidoscope
    M({ zoom: 0.995, rot: -0.006, kal: 1, swirl: 0.03 }),    // kaleidoscope, turning
    M({ zoom: 0.99, bulge: 0.09, rot: 0.005 }),              // lens
    M({ zoom: 0.993, wave: 0.0045, rot: -0.004 }),           // liquid
    M({ zoom: 0.988, twin: 0.07 }),                          // butterfly
    M({ zoom: 0.98, rot: 0.008, mir: 1 }),                   // mirror
    M({ zoom: 0.985, arms: 0.03 }),                          // pinwheel
    M({ zoom: 0.99, rot: 0.004, breathe: 0.035 }),           // breathing (in and out with the bass)
    M({ zoom: 0.998, wave: 0.0015, drift: [0, 0.007] }),     // rain (falling)
    M({ zoom: 0.997, ripple: 0.004, drift: [0.007, 0.001] }),   // wind (blowing sideways)
    M({ zoom: 0.978, rot: -0.008, swirl: 0.11 }),            // galaxy
  ];
  const TAU = Math.PI * 2;
  const band = (lv, x) => lv[Math.min(63, Math.max(0, Math.floor(x * 63.99)))];
  // each: (levels, time, energy, bass) -> [polylines]; points in -1..1 (x already squeezed for the aspect)
  const instruments = VizShapes.KISS_INSTRUMENTS.map(({ shells, fittings, engraving }) => {
    const paths = [...shells, ...fittings, ...engraving];
    const drawInstrument = (lv, t, e, bass) => rigidly(paths, kissPose(lv, t, bass));
    drawInstrument.strokeWidth = (i, hw) => {
      const weight = i < shells.length ? 0.65 : i < shells.length + fittings.length ? 0.36 : 0.18;
      return Math.max(0.85 / canvas.height, weight * hw);
    };
    return drawInstrument;
  });
  const tdgMotifs = VizShapes.TDG_MOTIFS.map(paths => {
    const drawMotif = (lv, t, e, bass) => {
      const fit = Math.min(1, 1.3*aspectNow);
      const drawing = paths(t, e, bass);
      return fit === 1 ? drawing : drawing.map(path => path.map(([x,y]) => [x*fit,y*fit]));
    };
    drawMotif.strokeWidth = (_, hw) => Math.min(0.008, 0.72*hw);
    return drawMotif;
  });
  // (2026-11-26, the user: "make the mmpr power coins smaller so they don't take up the whole screen. Do not redraw
  // just rescale": 0.6 of their old size, and on a screen held upright no wider than about half its width; every
  // point, depth too, times the one factor)
  const COIN_SIZE = 0.6;
  // (no picture over them, 2026-11-28, the user's: "transparent not opaque", as Waves draws them: the traced rim and
  // emblem as lines, the flow showing through)
  const powerCoins = VizShapes.POWER_COINS.map((draw, index) => {
    const coin = (lv, t, energy, bass) => {
      const fit = COIN_SIZE * Math.min(1, 1.25*aspectNow);
      return draw(t, energy, bass).map(path => path.map(p => p.map(q => q*fit)));
    };
    coin.tile = index;
    coin.rangerColour = draw.rangerColour;
    coin.strokeWidth = (_, hw) => Math.min(0.006, hw * 0.65);
    return coin;
  });
  // Reference contours from the Bandai GX-72/GX-78 gallery and Legacy White Tigerzord.
  const rangerDrawings = [
    // Tyrannosaurus
    [
      [-94,208,-103,198,-103,138,-100,108,-100,74,-112,63,-129,62,-136,60,-140,49,-140,38,-134,32,-133,25,-128,20,-121,16,-114,16,-94,-1,-79,-16,-79,-29,-94,-43,-136,-66,-144,-74,-156,-76,-163,-83,-167,-92,-167,-99,-170,-102,-170,-106,-166,-115,-155,-126,-155,-180,-175,-200,-176,-216,-156,-215,-148,-212,-143,-212,-141,-214,-62,-210,-62,-202,-69,-181,-68,-176,-45,-176,-44,-177,-15,-180,-14,-214,-9,-219,60,-219,67,-205,70,-196,75,-190,82,-191,117,-204,139,-200,145,-195,153,-194,162,-185,166,-177,175,-167,175,-160,133,-159,80,-106,80,-91,85,-83,90,-53,85,-29,70,-12,70,15,68,20,62,27,62,85,45,141,10,176,9,202,5,205,-2,207,-11,215,-29,215,-37,219,-51,220,-68,218,-69,215,-74,215,-94,208],
      [27,51,42,43,54,29,53,20,48,17,48,14,45,11,42,15,40,15,20,35,21,45,18,51,19,57,17,57,16,54,14,54,14,61,11,75,15,79,22,55,27,53,27,59,35,62,32,74,40,76,43,81,44,86,46,88,49,88,54,86,57,79],
      [-9,-109,-11,-105,-13,-94,-13,-80,-7,-70,0,-52,5,-46,2,-34,3,-26,6,-22,0,-21,-3,-7,7,-7,13,-6,9,6,-1,5,-2,-7],
      [-16,43,-18,43,-13,40,-6,14,-6,10,-37,6,-41,21,-47,22,-50,25,-53,35,-59,42,-69,57,-68,61],
      [27,147,17,141,13,142,15,144,12,149,11,167,2,174,2,177,0,177,-4,171,-16,173,-18,177,-25,177,-22,166,-18,166,-5,162,-2,164,2,173],
      [18,-169,15,-168,16,-165,13,-163,9,-150,10,-150,9,-149,9,-146,4,-137,5,-137,4,-135,4,-132,1,-129,1,-127,19,-128,41,-123,43,-125,44,-135,42,-137,44,-138,45,-154,40,-159],
      [-63,25,-63,23,-65,23,-75,28,-76,42,-80,45,-82,51,-81,61,-85,64,-95,102,-95,107,-86,115,-89,113],
      [-48,-29,-45,-29,-44,-27,-40,-25,-36,-25,-38,-11,-54,-13,-57,-10,-58,-10,-57,-20,-52,-25,-79,-33,-90,-43],
      [26,146,43,141,23,132,21,128,32,80,18,74],
      [-42,198,-42,196,-39,195,-39,192,-49,190,-83,192,-100,187,-99,190,-93,192,-93,195,-94,197,-102,195,-101,191,-99,191,-97,194],
      [-7,42,-11,42,-8,31,-4,28,2,28,2,29,0,29,-1,36,-5,42,-4,49,-9,56,-9,67,-8,69,-6,56,-4,54,-4,52,1,43,0,43,-4,47,-3,47],
      [23,-165,22,-164,18,-165,18,-173,20,-174,45,-173,42,-186,40,-187,1,-188,0,-191],
      [-105,-123,-103,-125,-108,-121,-139,-127,-152,-124,-153,-125,-153,-128,-149,-129,-149,-131,-134,-148,-134,-150,-130,-154,-125,-166],
      [-77,-185,-91,-207,-119,-209,-118,-206,-117,-206,-83,-183,-77,-183],
      [5,-25,26,-23,28,-21,31,-22,33,-20,38,-21,40,-20,61,-20,67,-26,69,-34,65,-38,67,-45,67,-55],
      [-39,154,-39,127,-44,128,-67,123,-67,120,-65,119,-39,123],
      [-140,-130,-148,-130,-145,-132,-135,-133,-114,-129,-108,-130,-102,-155,-105,-159,-114,-164],
      [-123,-83,-133,-83,-138,-88,-140,-93,-141,-103,-139,-108,-134,-114,-126,-114,-121,-112,-117,-107,-114,-102,-114,-96,-117,-89,-121,-84,-118,-87],
      [44,61,45,61,45,56,47,43,50,40,51,37,57,31,59,31,58,45,56,57,58,64,58,76,60,78,59,76],
      [-45,-74,-40,-96,-39,-98,-42,-101,-44,-100,-49,-74,-52,-68,-53,-62,-51,-57,-53,-52],
      [67,8,68,9,62,3,47,-6,42,-11,42,-14,45,-16,49,-14,66,-12,72,-18,75,-25,84,-29],
      [74,-25,72,-34,71,-35,71,-39,78,-47,83,-70,76,-75,75,-74,72,-68,69,-51],
      [89,-133,103,-154,100,-165,93,-158,93,-156,81,-142,85,-129,87,-129,90,-133],
      [-108,-114,-106,-117,-103,-116,-100,-119,-94,-120,-92,-122,-96,-124,-95,-126,-89,-124,-87,-135,-89,-135,-88,-138,-94,-142,-93,-150,-95,-158,-94,-167],
      [170,-164,163,-166,155,-165,150,-167,138,-164,117,-156,112,-150,110,-150,103,-144,103,-142,99,-140,101,-141],
      [-139,-131,-108,-126,-105,-129,-100,-150,-100,-157,-112,-166],
      [-54,210,-77,205,-82,206,-81,209,-65,213,-57,213,-47,210,-45,213,-38,213],
      [-5,160,-6,157,-13,156,-7,142,-9,140,-12,141,-23,137,-27,155,-13,155],
      [0,-124,26,-124,42,-120,45,-123,46,-139,45,-149],
      [44,-67,45,-70,51,-96,49,-107,57,-114,70,-97],
      [-73,-43,-77,-43,-80,-41,-105,-53,-105,-55,-108,-55,-106,-56,-102,-56,-99,-54,-78,-44,-78,-43],
      [3,67,3,63,1,62,0,74,2,75,3,80,2,86,-1,88,-2,71,-4,72,-4,84],
      [65,-71,72,-72,73,-88,72,-91,72,-97,80,-116,80,-119,75,-127],
      [46,-121,45,-122,48,-119,49,-130,48,-135,49,-135,51,-147,49,-151,50,-168,47,-169,42,-168],
      [-40,-101,-38,-104,-39,-110,-51,-108,-81,-122,-85,-117,-90,-115],
      [-81,-38,-58,-34,-53,-39,-47,-30,-70,-32],
      [-10,128,-23,108,-20,104,-4,110,-2,106,1,92],
      [-45,-100,-81,-116,-98,-110,-101,-111,-102,-115],
      [22,-189,24,-191,19,-197,-4,-197,-5,-202,9,-203,11,-200,16,-200],
      [-10,131,-37,124,-44,107,-44,100,-45,104],
      [-101,-174,-103,-169,-90,-170,-88,-172,-88,-178,-86,-180,-75,-182,-76,-188,-75,-188,-65,-198],
      [12,79,13,79,13,78,11,79,10,83,4,89,0,91,-4,91,-6,86,-16,88,-18,82,-18,68],
      [22,17,23,16,27,19,13,34,13,40,9,40,8,36,11,36,13,31,24,19],
      [-36,165,-36,162,-42,160,-49,154,-66,149,-67,147,-66,139,-67,125],
      [-27,-43,-32,-43,-32,-41,-5,-38,-5,-40,-26,-42],
      [-66,106,-70,100,-72,100,-74,98,-66,72,-48,74],
      [-67,215,-54,216,-47,214,-45,216,-37,216,-31,212,-27,213,-24,211,-13,209],
      [85,-119,84,-127,79,-139,79,-144,99,-171,99,-168],
      [22,-59,23,-56,25,-56,20,-65,27,-66,36,-75,38,-79,39,-92,41,-92,44,-94,40,-95],
      [107,-154,103,-173,123,-186,116,-195,118,-192,121,-193],
      [85,-117,83,-118,83,-121,79,-127,76,-140,74,-141,70,-137,56,-142,52,-134],
      [-55,-43,-63,-43,-97,-61,-104,-67,-103,-65],
      [49,-176,48,-174,54,-182,58,-182,60,-184,58,-196,60,-209,57,-211,58,-213,59,-213,59,-218],
      [13,-208,15,-215,23,-215,26,-213,26,-206,32,-203,34,-214,25,-215],
      [0,134,1,135,-1,132,-2,127,8,91,7,88,10,84],
      [121,-170,124,-173,123,-179,121,-181,106,-171,108,-160,110,-160,123,-171],
      [-124,-162,-123,-166,-121,-168,-118,-168,-115,-171,-115,-173,-101,-176,-103,-180,-105,-180,-113,-188,-115,-188,-122,-196],
      [-116,50,-112,50,-109,47,-107,33,-108,30,-107,28,-107,24,-108,22,-107,20,-102,19,-99,20,-103,22,-103,29],
      [-22,104,-23,102,-37,100,-39,98,-39,94,-34,78,-32,76,-27,76,-20,79],
      [-108,58,-112,61,-107,56,-103,55,-94,34,-76,29],
      [-48,114,-52,103,-49,97,-44,78,-58,76],
      [3,49,4,42,9,42,8,54,4,56,9,58,12,53,12,46,13,44,12,43,10,46],
      [80,-109,85,-114,87,-123,94,-132,94,-134,97,-137,99,-142,104,-150,112,-157],
      [4,40,3,36,8,28,27,8,44,11],
      [20,-88,18,-88,19,-95,18,-97,6,-95,6,-83,4,-82,6,-80,9,-69],
      [145,-189,145,-187,142,-185,127,-185,124,-189,121,-195,122,-196,121,-198,106,-198],
      [-106,-66,-107,-65,-115,-71,-108,-90,-107,-104,-109,-103,-108,-101],
      [40,112,43,103,37,99,35,104,32,117,38,120,40,113],
      [19,-100,23,-113,27,-116,30,-114,39,-114,38,-112,31,-112,31,-107,28,-106],
      [-108,-113,-109,-113,-108,-119,-103,-120,-101,-124,-101,-131,-99,-133,-100,-138,-99,-141,-99,-143,-97,-144,-98,-150],
      [-4,177,-7,174,-13,175,-17,179,-18,184,-18,194,-13,198,-9,198,-5,194,-8,197],
      [4,-79,4,-82,0,-82,0,-93,-3,-98,-7,-97,-7,-79],
      [78,-106,74,-92,76,-92,78,-87,76,-76,79,-74,81,-79,81,-84],
      [27,-190,37,-189,40,-191,40,-194,43,-197,44,-200,43,-213,40,-214,39,-213,38,-208],
      [-8,-75,-9,-101,-5,-114,-2,-118,0,-118],
      [-56,102,-53,104,-50,112,-51,115,-70,112,-74,101],
      [-58,48,-58,49,-54,41,-50,37,-20,43],
      [-120,-100,-117,-99,-119,-92,-126,-86,-131,-87,-137,-92,-139,-97,-137,-106,-135,-106],
      [-153,-195,-153,-193,-148,-193,-144,-197,-144,-195,-140,-195,-139,-200,-144,-200,-159,-196],
      [-9,159,-22,160,-27,164,-28,181,-31,180,-30,174],
      [-82,174,-81,177,-77,179,-76,178,-76,172,-72,166,-68,166,-69,159,-72,159,-75,162,-76,166,-76,168],
      [-130,-78,-135,-78,-146,-86,-146,-88,-149,-91,-148,-93,-150,-104,-157,-103],
      [-85,3,-85,4,-69,-6,-69,-7,-78,-8,-85,-5,-92,0],
      [-85,110,-87,99,-85,94,-86,91,-79,70],
      [-104,-209,-91,-209,-63,-206],
      [-84,91,-78,92,-76,92,-70,74,-70,70,-68,68,-67,61,-65,61,-66,61],
      [-61,206,-81,204,-94,200,-102,197],
      [-79,178,-80,180,-84,179,-87,181,-90,184,-87,184,-89,188,-82,189,-81,186,-80,186,-78,188,-76,186,-75,186],
      [-8,202,-19,205,-24,204,-30,206,-34,200,-32,199,-24,204,-27,201],
      [61,-41,63,-39,45,-65,43,-66,37,-60,40,-63],
      [12,143,2,140,-7,134,-9,135,-17,132,-22,132,-23,134,-23,137],
      [49,8,49,10,37,1,13,-6],
      [61,-173,60,-174,72,-175,74,-177,64,-177,65,-179,75,-179],
      [-95,16,-97,17,-87,8,-85,8,-77,2,-72,0,-70,-2,-68,-2,-67,0,-69,0,-70,-2],
      [-166,-204,-166,-202,-162,-202,-165,-209,-162,-210,-157,-203,-155,-204,-157,-209,-159,-212,-162,-211],
      [-122,-163,-116,-164,-114,-165,-114,-168,-112,-169,-108,-168,-97,-159,-96,-151],
      [47,-22,47,-24,13,-28],
      [-58,61,-58,63,-51,52,-51,50,-53,50,-56,53,-63,65,-59,63],
      [-54,-40,-45,-71,-48,-72,-49,-70],
      [66,-183,64,-181,67,-185,77,-185,79,-186,93,-186,95,-184],
      [-164,-100,-164,-101,-157,-101,-156,-90,-153,-90,-154,-103],
      [-86,-138,-85,-149,-86,-150,-85,-168,-89,-170],
      [-55,-52,-54,-53,-64,-56,-77,-65,-81,-65,-86,-70,-85,-68],
      [-116,-172,-117,-173,-127,-170,-144,-182,-144,-185,-141,-185],
      [-19,47,-18,44,-31,67,-33,76],
      [29,63,32,63,31,74,24,72,22,70,25,59],
      [23,-82,24,-84,28,-87,30,-97,33,-106,39,-106,40,-109],
      [-66,104,-67,100,-59,79,-59,75,-65,74],
      [-43,186,-44,185,-40,187,-41,181,-36,180,-36,177,-36,168,-40,164],
      [-131,52,-130,39,-126,38,-124,53,-125,56],
      [5,-205,5,-204,1,-204,-2,-208,-3,-214,-8,-215,-9,-209,-7,-207,-2,-207],
      [14,141,10,139,9,135,3,135,4,133,22,131],
      [-113,-180,-112,-179,-121,-186,-143,-183,-143,-182],
      [58,-74,58,-72,57,-72,57,-75,59,-76,61,-85,60,-94,62,-94,62,-91],
      [-110,56,-120,55,-124,59,-126,57,-129,41],
      [49,68,50,73,49,73,48,67,54,59,54,57,49,56,45,60],
      [-121,-198,-122,-209,-124,-197,-123,-189],
      [-72,203,-60,204,-59,193,-61,195,-61,203],
      [-65,2,-64,1,-63,2,-63,7,-64,8,-63,11,-64,13,-67,10,-67,5,-63,-1,-58,-1],
      [19,-168,22,-169,38,-168,43,-164,47,-156],
      [-90,-183,-119,-202],
      [-36,211,-32,209,-33,204,-40,205,-44,209,-42,211,-35,213,-35,214],
      [-56,169,-54,171,-57,168,-60,173,-63,171,-65,173,-67,170,-67,166,-63,160,-58,164],
      [-108,-79,-100,-110],
      [42,-47,36,-59,36,-63,38,-65,40,-77],
      [-81,61,-71,60,-72,62,-76,63,-78,68,-76,70,-71,70],
      [-7,-1,-9,-10,-7,-10,-5,-7,-4,4,-7,3,-7,0],
      [46,-43,48,-38,54,-33,52,-29,48,-30,49,-34,45,-38,45,-41,47,-40],
      [0,-208,1,-215,10,-215,11,-208,15,-204,17,-204],
      [43,-16,20,-21,13,-21],
      [-40,100,-40,99,-42,104,-41,105,-40,104,-26,108,-21,115],
      [5,199,4,195,5,193,6,180,4,173,6,171],
      [85,-32,84,-31,82,-34,82,-44,86,-60],
      [64,-160,65,-159,63,-160,63,-163,83,-184,82,-182],
      [-58,107,-58,101,-54,92,-55,88,-52,79],
      [-41,180,-46,174,-49,174,-50,171,-46,168,-39,179,-40,177],
      [-2,134,-4,132,-6,133,-7,132,-9,132,-8,123,-4,111],
      [-116,-73,-120,-72,-120,-70,-123,-69,-125,-72,-129,-74,-128,-77,-126,-77,-121,-83],
      [-132,-195,-137,-198,-137,-204,-135,-206,-135,-210,-124,-210],
      [-97,-81,-86,-74,-85,-75,-83,-84,-81,-86,-81,-88,-82,-88,-82,-86],
      [126,-184,127,-169,140,-172],
      [64,19,66,20,50,11,53,0],
      [-81,153,-74,153,-74,157,-72,158,-67,155,-66,158,-63,157,-59,159],
      [39,129,36,129,36,131,40,131,45,112,44,111],
      [-13,86,-9,82,-11,75,-8,72,-6,74,-6,85],
      [-62,-68,-61,-66,-70,-70,-70,-73,-67,-74,-67,-79,-69,-77,-69,-74],
      [27,127,27,128,25,128,27,116,31,113,30,108,31,108,31,110],
      [13,-119,20,-120,37,-117],
      [-113,17,-111,17,-110,19,-104,19,-103,17,-99,18,-96,22,-97,25,-99,22,-99,25],
      [-16,-32,-18,-32,-18,-29,-22,-29,-22,-32,-21,-34,-7,-33],
      [74,-168,81,-176,72,-166,74,-165,81,-173],
      [-113,-104,-111,-110,-112,-116,-121,-117,-121,-116,-117,-112],
      [-145,-184,-157,-190,-161,-195,-170,-199],
      [-15,-96,-18,-97,-19,-103,-22,-106,-28,-109,-30,-107,-36,-106],
      [144,-170,142,-182,129,-182],
      [-64,-43,-66,-42,-89,-53,-88,-52],
      [21,38,22,38,40,20,45,17],
      [-20,68,-22,65,-20,56,-18,52,-10,45],
      [-8,188,-9,184,-6,182,-4,182,-4,189,-7,191,-9,191,-9,186],
      [-66,189,-56,187,-48,187,-41,189],
      [-133,-122,-129,-119,-126,-119,-124,-121,-115,-119,-110,-120],
      [-134,56,-134,40,-132,42,-132,49],
      [112,-194,103,-189,102,-190,112,-195,114,-195],
      [-126,-143,-128,-141,-121,-149,-115,-161],
      [33,-88,33,-92,31,-93,30,-81,32,-76],
      [18,-173,8,-174,2,-186],
      [58,-68,58,-70,56,-70,56,-61,54,-61,55,-67],
      [-36,195,-36,197,-35,198,-32,182,-36,182],
      [-17,206,0,201,3,200,1,199,2,197],
      [13,-59,9,-67,0,-68,-2,-63],
      [148,-177,152,-177,157,-178,157,-182,155,-180,148,-182,148,-181],
      [28,-204,30,-203,29,-202,21,-203,18,-201,20,-206,25,-207],
      [19,-83,18,-83,19,-71,10,-71],
      [20,-96,25,-112,27,-114,31,-113],
      [22,-73,21,-82,22,-96],
      [-64,44,-63,29,-61,25,-62,24],
      [37,-190,34,-197,25,-196,22,-200,21,-199],
      [-79,177,-80,170,-82,168,-82,169,-85,170,-85,173,-85,177,-83,177],
      [56,-186,46,-208],
      [-150,-105,-148,-111,-140,-119,-133,-119],
      [72,-137,72,-138,76,-144,69,-153,64,-155],
      [-126,-97,-128,-95,-126,-97,-126,-100,-123,-101,-121,-106,-118,-103,-118,-101],
      [-49,75,-41,74,-41,72,-35,67,-33,68,-34,71],
      [85,-157,83,-155,81,-155,82,-158,85,-159,85,-161,91,-167,90,-164],
      [-38,2,-45,1,-45,-1,-34,0],
      [-66,-54,-67,-56,-74,-56,-79,-61,-82,-61,-85,-65,-85,-64],
      [64,-106,72,-123,71,-126],
      [-34,-69,-24,-79,-14,-76],
      [58,-168,65,-167,63,-164,51,-164],
      [30,-127,34,-142,37,-146,36,-146],
      [64,-44,63,-50,67,-65],
      [-42,202,-44,201,-47,204,-55,204,-54,196],
      [44,79,46,65,51,58],
      [-128,-66,-126,-67,-117,-61,-107,-56],
      [-68,101,-63,85,-68,86],
      [-109,-176,-110,-177,-118,-174,-117,-177,-110,-177],
      [2,171,4,161,10,150],
      [36,-34,27,-46,20,-47],
      [-77,-100,-76,-106,-78,-106,-80,-97,-78,-97,-78,-98],
      [52,83,50,84,54,81,52,75,54,74,54,77,58,78],
      [-95,10,-99,13,-95,9,-94,9,-83,0],
      [-11,-15,-9,-15,-7,-16,-9,-18,-17,-18,-14,-15,-12,-15],
      [-11,83,-13,83,-13,66],
      [-162,-114,-152,-114,-151,-112,-153,-110,-153,-106],
      [-164,-114,-157,-121,-146,-122],
      [-133,34,-133,38,-131,38,-125,32,-118,29],
      [46,-32,47,-31,45,-36,40,-40,32,-43,33,-43],
      [63,-110,70,-128],
      [33,-198,36,-205,36,-213,39,-213],
      [-49,164,-68,150],
      [-54,-2,-53,-2,-50,-6,-52,-11,-54,-9,-54,-4],
      [62,-151,63,-155,60,-153,54,-144,52,-145],
      [-54,206,-45,206,-40,202,-36,201],
      [0,164,3,159,-5,155,-7,152,-8,153],
      [39,-109,40,-113,42,-113,42,-110,45,-112,45,-119],
      [46,106,49,93,54,88],
      [38,97,40,91,37,88,34,80],
      [-10,4,-28,2],
      [45,35,44,29,48,18],
      [-35,-2,-33,-4,-32,0,-29,-2,-22,-1],
      [59,-184,58,-184,56,-200],
      [62,-15,46,-17],
      [-32,176,-31,165,-25,159],
      [27,-32,17,-34,13,-37,12,-40,13,-41],
      [55,-214,45,-216,43,-218,38,-218],
    ],
    // Mastodon
    [
      [-220,-67,-218,-90,-205,-99,-179,-100,-150,-96,-147,-93,-135,-93,-115,-86,-86,-86,-85,-114,-87,-117,-87,-124,-83,-129,-50,-131,-44,-127,-22,-125,-13,-121,8,-119,15,-128,15,-133,20,-137,48,-137,52,-135,103,-136,107,-132,111,-132,122,-127,194,-126,193,-53,199,-47,200,-40,211,-29,218,-28,219,56,207,80,206,85,203,90,175,90,165,100,117,136,80,135,75,130,52,128,10,128,-9,134,-21,134,-40,138,-71,135,-88,121,-93,92,-93,66,-102,27,-104,-6,-110,-17,-110,-29,-117,-32,-123,-39,-128,-39,-144,-48,-149,-48,-185,-14,-185,-9,-173,10,-169,23,-158,44,-158,50,-162,50,-189,19,-199,1,-197,-11,-185,-31,-185,-45,-195,-55,-210,-56,-220,-67],
      [119,58,119,27,121,25,143,23,143,49,145,49,145,24,147,22,154,22,155,59,148,65,133,75,132,43,130,43,130,78,123,83,116,82,106,76,106,28,108,26,117,26,117,58],
      [165,99,168,95,171,73,169,71,145,93,143,93,137,99,122,109,106,104,92,95,93,46,90,44,90,96,83,96,80,99,78,110,49,108,46,112,14,110],
      [215,25,215,11,201,11,177,14,156,13,145,15,143,13,145,11,161,10,215,7,215,9,214,10,167,12,166,10],
      [38,105,48,80,46,79,24,74,0,67,-1,89,3,104,25,107,41,107,52,80,48,80],
      [16,108,5,108,-1,105,-3,88,-5,80,-5,65,-2,62,31,73,57,78,45,110,17,108],
      [160,-48,157,-46,156,-41,153,-41,127,-53,127,-59,129,-62,127,-66,128,-92,116,-105,116,-107,115,-107,113,-95,111,-93,113,-90,112,-86,114,-76,114,-49,113,-46,106,-46,106,-43,105,-44,100,-40,95,-40],
      [116,-25,116,-17,100,-16,100,-30,94,-37,94,-39,90,-40,86,-40,85,-36,73,-35,61,-30,29,-30,31,-42,60,-42,62,-44,66,-43,65,-34],
      [5,36,27,31,63,28,63,45,58,74,49,74,23,68,2,60,0,59,0,55],
      [3,42,5,37,4,34,5,31,61,24,62,21,50,0,45,-6,45,-8,37,-15,35,-15,17,9,6,30],
      [-29,108,-28,105,-29,106,-26,109,-25,106,-25,103,-22,99,-24,96,-51,88,-57,88,-57,119,-17,119,-41,120],
      [75,97,68,99,65,97,65,64,66,46,69,46,75,50,75,88,77,100,71,106,52,104,51,106],
      [55,21,56,21,56,20,51,9,39,-5,39,-7,35,-10,33,-7,43,3,43,5,50,14,53,21,18,28,11,28,11,25,35,-10],
      [75,-3,74,1,75,23,103,19,130,17,133,12,125,11,76,17],
      [-88,60,-89,70,-87,79,-85,78,-81,80,-74,80,-75,77,-82,77,-85,74,-87,52,-85,50,-76,50,-75,52,-74,73,-72,80,-70,80,-72,56],
      [-79,43,-89,43,-90,41,-78,41,-73,50,-72,54,-68,56,-73,33,-75,7,-69,-35],
      [103,47,104,80,112,86,121,90,141,77,158,61,158,27],
      [-31,-80,-41,-80,-41,-89,-11,-99,6,-100,5,-84,7,-79,7,-64,1,-63,1,-72],
      [50,70,35,68,5,59,2,55,5,41,6,39,53,31,55,32],
      [93,100,92,99,105,107,121,112,118,131,116,133,104,130,87,121,89,120,90,98],
      [-76,-4,-75,-6,-77,-6,-73,-39,-67,-55,-65,-57,-42,-55,-37,-50,-35,-50,-33,-52,-34,-58],
      [65,-45,64,-46,59,-56,50,-56,51,-60,57,-60,61,-58,63,-69,61,-70,44,-70,44,-76,61,-77,61,-71],
      [125,19,152,16,158,17,170,70],
      [-32,-65,-42,-65,-45,-60,-60,-62,-62,-64,-62,-80,-64,-86,-63,-93,-65,-93,-80,-109,-85,-116],
      [142,-9,118,-10,118,5,105,8,95,8,94,-7,86,-6,85,-4],
      [156,29,156,60,123,86,113,83,105,77],
      [-140,-79,-123,-72,-115,-72,-96,-67,-95,-63,-103,-47,-96,-35,-95,-30,-93,-31],
      [54,52,55,35,57,31,59,33,55,70,52,70,51,66,54,53],
      [185,49,186,52,190,50,190,48,188,46,185,48,183,47,183,37,188,36,190,34,189,19,205,19,205,32],
      [-5,56,-5,54,-9,50,-9,46,-12,43,-10,40,-14,37,-15,22,5,10,29,-11],
      [-19,75,-27,66,-34,63,-37,63,-39,61,-49,59,-49,64,-52,64,-59,51,-69,38,-66,37,-60,47,-61,46],
      [18,-132,40,-134,40,-127,47,-126,52,-120,52,-117,45,-114,35,-126,26,-125,25,-131],
      [171,89,178,76,177,16],
      [-52,-89,-44,-89,-43,-80,-40,-78,-41,-75,-49,-75,-53,-71,-59,-71,-59,-66,-45,-66,-44,-68,-44,-70,-45,-72,-51,-72],
      [-78,30,-81,29,-80,23,-85,16,-87,10,-87,-40],
      [52,-7,45,-14,47,-21,55,-28,65,-29,74,-21,74,-6,76,-4,82,-4,84,-6,79,-6],
      [76,-68,75,-87,73,-81,57,-80,56,-83,43,-83,43,-80,52,-80,52,-82],
      [-134,-66,-126,-65,-112,-60,-107,-60,-105,-56,-110,-53,-111,-56,-116,-58,-124,-58,-135,-62,-145,-61],
      [23,115,20,113,23,116,46,118,65,122,87,124],
      [-24,24,-31,23,-31,29,-26,42,-25,42,-25,44,-18,50,-15,48,-15,43,-17,43,-16,38,-19,28,-19,20],
      [-61,119,-60,116,-63,90,-65,85,-61,65,-65,70,-65,76,-67,77],
      [-182,-33,-183,-31,-175,-41,-175,-43,-164,-54,-164,-56,-161,-57,-161,-60,-177,-57,-195,-57],
      [-63,121,-53,130,-63,120,-66,120,-66,119,-63,118,-65,106,-67,82],
      [-90,-7,-92,2,-93,-17,-88,-40,-88,-49,-90,-50,-92,-50],
      [101,-111,109,-111,114,-117,115,-123,131,-125,133,-118,140,-119,146,-105],
      [165,-25,165,-29,163,-31,139,-31,139,-36,156,-36,162,-38,162,-32],
      [-61,-41,-56,-41,-55,-33,-45,-12,-45,-10,-40,-4,-31,-7,-35,-10,-38,-18],
      [120,-29,120,-22,122,-20,168,-22,167,-14],
      [-7,-54,-10,-53,-13,-48,-19,-47,-21,-49,-21,-60,-19,-66,-16,-69,-11,-67,-11,-64,-15,-58,-15,-50,-13,-49],
      [105,26,105,24,151,20,156,20,157,25],
      [189,53,191,54,205,51,206,20,212,20,212,18,210,18],
      [191,-80,190,-99,188,-100,178,-100,165,-97,161,-94,154,-93,156,-95],
      [75,20,114,15,130,14,130,16],
      [158,-67,159,-80,163,-83,165,-83,165,-65,167,-63,166,-48,165,-47],
      [-185,-66,-183,-66,-179,-91,-151,-91],
      [111,-65,109,-65,111,-67,107,-67,105,-69,105,-72,102,-74,102,-77,94,-77,96,-70,92,-64,91,-54,86,-51,87,-50],
      [160,-12,185,-12,190,0,196,2,202,-1,205,-7],
      [182,47,179,46,179,36,185,34,185,20,187,19,186,16,203,16],
      [-202,-77,-201,-75,-198,-76,-197,-87,-212,-86,-214,-84,-215,-77,-208,-74,-208,-72,-212,-72,-213,-74],
      [75,49,81,40,82,34,76,29,72,33,68,41,68,23],
      [-27,-100,-30,-102,-35,-103,-48,-110,-50,-109,-45,-101,-43,-96,-35,-95,-26,-98],
      [43,60,47,58,47,40,39,40,39,54,43,58,40,54],
      [-26,-49,-25,-51,-24,-48,-26,-46,-28,-47,-29,-63,-27,-65,-25,-65,-25,-82],
      [-171,35,-180,24,-178,23,-189,1,-190,-3,-187,-10,-188,-12],
      [62,-85,42,-85,40,-87,39,-93,44,-98,52,-98,53,-100,54,-98,56,-98],
      [-87,117,-85,116,-87,92,-75,92,-73,94,-74,102],
      [143,-124,159,-124,192,-120],
      [-25,-23,-20,-27,-18,-31,-24,-31,-32,-42,-31,-63],
      [-30,-4,-30,-1,-25,6,-20,18,-13,15,-8,10,-8,5,-10,3,-14,5,-12,4],
      [66,-118,79,-119,103,-125,113,-124],
      [69,-100,69,-99,77,-102,79,-101,82,-104,97,-109,110,-109,113,-107,112,-108],
      [130,-80,156,-80,156,-81,153,-83,139,-82],
      [44,-86,42,-94,63,-95,65,-92,65,-85,72,-86],
      [65,-95,74,-97,98,-106,110,-106],
      [-67,7,-66,5,-64,8,-63,13,-59,17,-55,26,-68,35,-71,33,-71,26],
      [-44,136,-47,135,-51,131,-53,131,-54,133,-71,131,-85,119,-86,119],
      [145,10,165,8,167,6,167,-8,160,-8],
      [-145,-90,-144,-87,-145,-85,-145,-77,-146,-70,-145,-70,-141,-73,-141,-77,-143,-79,-142,-81,-135,-90,-135,-89],
      [14,122,16,121,20,118,20,116,-16,119],
      [95,3,115,0,114,-6,100,-6,95,-4],
      [-55,-31,-57,-37,-65,-40,-65,-44,-62,-47,-63,-49,-55,-50,-44,-50,-43,-49],
      [49,-19,53,-23,56,-23,62,-18,63,-10,59,-6,55,-6,52,-10,52,-16,49,-16],
      [77,-17,95,-18,95,-10,93,-9,81,-8,81,-10,79,-10,79,-8],
      [-156,-70,-155,-70,-155,-75,-160,-75,-160,-71,-158,-70,-160,-69,-160,-67,-182,-66],
      [-166,38,-175,26,-175,22,-184,8,-185,1,-185,-4,-186,-5],
      [94,-33,97,-30,95,-29,96,-10,98,-9,116,-10],
      [162,-40,164,-46,162,-48,161,-64,163,-80],
      [-67,-120,-66,-125,-60,-126,-29,-124],
      [70,-117,79,-117,103,-123,113,-122],
      [-176,-27,-165,-40,-165,-41,-147,-58,-137,-56],
      [-9,-72,-5,-71,-4,-76,-15,-76,-14,-88,-12,-90,-3,-91],
      [-7,-20,-6,-20,-2,-19,7,-30,8,-34,5,-35,2,-32,-14,-30],
      [-6,80,-48,70],
      [191,40,191,35,204,35,204,44,193,45,191,43,191,40],
      [71,-101,62,-108,58,-116,35,-111],
      [86,-52,85,-52,86,-68,85,-69,82,-62,82,-46],
      [98,-37,104,-36,107,-40,109,-40,115,-31,137,-31],
      [41,-59,48,-59,48,-56,38,-55,38,-58,45,-63,46,-67,54,-61],
      [-84,31,-83,36,-94,35,-97,19,-100,14,-100,10],
      [166,-30,184,-30,185,-34,183,-36,180,-36,179,-39,187,-47,190,-47],
      [-139,-71,-101,-63],
      [-81,-61,-85,-65,-93,-65,-94,-70,-101,-77,-104,-81,-113,-84],
      [140,-69,141,-70,145,-70,147,-72,147,-77,131,-77,131,-70],
      [155,-84,155,-90,168,-93,175,-97,187,-99],
      [-216,-90,-204,-91,-195,-90,-194,-92,-189,-93,-180,-99],
      [-52,21,-54,24,-50,20,-48,20,-48,18,-53,11,-55,4,-57,0,-57,-3,-54,-5,-54,-7],
      [5,-100,5,-102,6,-104,9,-114,-3,-115,-3,-117,7,-117],
      [-59,-91,-56,-91,-54,-94,-65,-106,-71,-107,-73,-110,-75,-111,-76,-110,-74,-108],
      [-32,-13,-38,-36,-43,-44,-41,-47,-39,-45],
      [-25,50,-34,41,-38,33,-38,30,-42,24,-42,15],
      [-45,-3,-41,13,-43,13,-49,-4],
      [78,-64,82,-67,80,-69,80,-89,88,-92],
      [82,94,81,64,78,62,79,63],
      [30,-15,31,-16,0,0,2,-1],
      [97,-76,98,-68,93,-61,92,-54,95,-54,95,-52,92,-52,89,-49],
      [168,-50,168,-65,175,-72,179,-73,183,-72,184,-69],
      [-85,-27,-82,-32,-83,-38,-76,-59],
      [72,-133,105,-131],
      [108,-42,108,-44,118,-44,119,-37,115,-37,110,-41,105,-41],
      [129,-39,120,-43,122,-44,120,-46,120,-49,123,-51,125,-51,130,-45,132,-48,129,-50],
      [-28,-14,-29,-13,-25,-20,-31,-31,-38,-42],
      [-85,24,-83,30,-85,31,-93,16,-90,14,-89,10],
      [-13,-1,-11,0,-13,-2,-17,-4,-10,-9,-5,-4,-8,-1,-8,2,-5,4,-5,6],
      [-25,19,-28,20,-32,20,-34,11,-36,9,-35,6,-38,3,-40,-2],
      [-74,40,-79,18,-83,10,-82,10],
      [90,-46,94,-50,99,-45,102,-50,104,-50,104,-47,101,-44,95,-43,95,-44,96,-45],
      [70,-36,70,-40,73,-43,87,-44,88,-45,85,-50,85,-45],
      [134,12,143,-4,143,-10,135,-10],
      [112,-20,114,-20,113,-25,102,-24,102,-20,104,-19,111,-20],
      [118,-122,118,-118,124,-108,128,-105,121,-105,119,-103,117,-105,118,-106],
      [-152,-93,-179,-93,-179,-97],
      [-48,66,-46,69,-26,73,-22,72,-22,74],
      [-37,-8,-36,-10,-50,-36],
      [-71,-9,-71,-12,-69,-11,-62,-19,-60,-19,-55,-10,-55,-9,-60,-5],
      [130,-67,150,-68,152,-66,160,-66],
      [-25,-38,-26,-39,-25,-40,-5,-40,-4,-39,-5,-35],
      [160,-112,165,-113,171,-111,180,-114,190,-112],
      [29,48,29,46,26,45,31,61,34,64,39,66],
      [-6,-18,-19,-23,-15,-32,-9,-33,-7,-35],
      [-63,-37,-61,-31,-65,-30,-67,-32,-69,-41,-68,-50],
      [-4,-3,-5,-2,-4,0,-2,0,-2,-8,-8,-15,-13,-18,-10,-16],
      [-45,-5,-49,-6,-53,-10,-56,-20,-55,-26,-56,-28,-58,-27],
      [195,-8,194,-9,195,-7,198,-6,202,-10,203,-21,200,-27,201,-26],
      [127,-107,134,-107,128,-118,121,-117,123,-113],
      [-6,-119,-7,-116,-16,-117,-18,-114,-5,-115],
      [-12,59,-26,59,-38,53],
      [131,-82,135,-82,135,-88,137,-90,153,-90],
      [-66,118,-69,103,-69,94,-71,92,-73,93],
      [-17,117,10,115],
      [-11,-48,-5,-48,-4,-50,3,-48,4,-61],
      [-21,20,-25,13,-32,-1,-38,-2],
      [106,-67,106,-53,105,-61,103,-67],
      [-35,-13,-35,-18,-45,-40,-45,-39],
      [135,-37,131,-36,132,-39,151,-38],
      [-68,70,-65,63,-62,61,-67,46],
      [77,130,104,133],
      [215,6,215,-11,206,-10],
      [-4,-101,-14,-100,-27,-95,-30,-96],
      [164,-41,176,-41,175,-40,164,-40],
      [-26,-26,-30,-35,-42,-52],
      [68,-59,69,-48,71,-46,75,-47,78,-45,84,-45],
      [73,20,66,21,57,2],
      [-187,-60,-193,-61,-199,-69,-196,-70,-186,-67],
      [-79,104,-80,111,-82,111,-80,100,-77,99,-77,100],
      [-170,-39,-151,-60,-155,-56],
      [-75,23,-78,3,-75,0,-76,-2],
      [-137,-50,-139,-50,-138,-52,-122,-51,-123,-49],
      [-144,-60,-152,-61,-149,-68,-159,-67],
      [-75,104,-75,110,-73,112,-71,112,-71,98],
      [-14,114,-15,110,-12,100,-6,95,-11,100],
      [160,-10,185,-10],
      [-69,-120,-59,-119,-52,-110,-47,-113],
      [94,46,94,43,101,30,102,25,105,23],
      [71,-65,68,-69,65,-70,65,-79,71,-80],
      [177,-13,178,-25,175,-27,167,-26],
      [41,-61,41,-85],
      [205,-12,215,-13,215,-26],
      [9,-47,27,-47,29,-45,29,-47],
      [-47,112,-51,111,-49,114,-34,110],
      [5,127,13,124,28,126],
      [-91,83,-68,84],
      [46,-53,40,-52,41,-46,44,-47,43,-51,45,-52],
      [152,-64,135,-63,130,-65],
      [39,-97,40,-99,27,-110,28,-112,34,-112],
      [4,99,5,95,3,89,1,77],
      [-40,52,-44,50,-43,50,-56,34,-55,32],
      [107,-48,107,-50,104,-53,103,-63,99,-67,100,-65],
      [-93,54,-93,49,-95,42,-95,40,-97,35,-97,38],
      [-62,-89,-54,-88,-54,-80,-52,-82,-52,-87],
      [-85,-38,-80,-60],
      [-33,59,-38,57,-54,45],
      [188,-51,189,-59,187,-59,186,-63,188,-69],
      [158,-11,158,-6,156,-4,153,-6,153,-9,145,-7],
      [61,-67,59,-60,56,-61,56,-67,50,-67],
      [-9,122,-1,123,1,121,11,121],
      [78,-69,79,-89],
      [-6,64,-15,60,-27,60],
      [102,-26,102,-30,110,-32,114,-30,114,-26],
      [-20,45,-23,38,-26,34,-25,30,-28,27,-27,29],
      [160,-97,155,-99,149,-104,148,-108,144,-111],
      [30,120,34,121,35,126,38,124,46,126],
      [-38,-112,-42,-112,-46,-115,-51,-112,-57,-119],
      [206,-14,205,-26,214,-26],
      [78,-48,77,-47,76,-66],
      [134,62,134,42],
      [2,-49,3,-51,0,-51,-1,-60,-5,-65],
      [-28,-10,-30,-8,-24,-16,-24,-21,-21,-25],
      [-40,-66,-40,-73,-34,-75,-35,-79,-33,-79],
      [102,38,101,46,97,46,100,38],
      [-121,-46,-120,-49,-104,-49],
      [-51,110,-50,90],
      [-63,-108,-71,-119,-75,-118,-76,-120,-76,-122],
      [-47,14,-45,12,-53,-3],
      [-62,-44,-48,-44,-45,-50],
      [3,-82,3,-89,1,-90,1,-93,4,-93,4,-98],
      [120,-4,139,-5],
      [-41,-110,-23,-110],
      [45,11,37,11,36,0],
      [91,42,99,28],
      [160,-50,160,-60,155,-64,157,-64,157,-62],
      [-19,-43,-1,-42],
      [135,-96,134,-95,137,-98,145,-97,148,-100,147,-99],
      [185,-13,185,-25,179,-25],
      [-190,-12,-177,-30],
      [-214,-70,-202,-70,-199,-72,-202,-73],
      [-25,-51,-22,-63,-23,-64,-28,-62],
      [-135,-45,-126,-42,-119,-42,-120,-43],
      [52,50,52,35,50,34,51,35],
      [65,-49,63,-60,65,-65],
      [-81,-63,-63,-64],
      [-77,108,-75,102,-75,95,-80,94],
      [-28,-108,-25,-104,-29,-108,-29,-110,-37,-110],
      [105,-73,110,-90],
      [-33,54,-15,57],
      [-173,-29,-156,-46],
      [105,65,105,48],
      [-29,-64,-29,-81],
      [-12,-80,-12,-88,-3,-90],
      [158,-50,155,-50,154,-47,143,-49],
      [-18,132,-2,129,-3,128],
      [-24,-39,-6,-38],
      [-85,-123,-71,-125,-68,-124],
      [-60,120,-43,120],
      [135,-12,144,-12,145,-5],
      [164,32,164,16],
      [-100,-58,-104,-54,-103,-59,-97,-64,-98,-66],
      [72,-2,62,0,56,0],
      [84,-3,84,2,88,2,90,-1,93,-1],
      [-155,-47,-143,-53,-141,-56,-143,-54],
      [-84,111,-83,117,-78,117,-78,110],
      [188,-83,185,-67],
      [-122,-52,-128,-54,-120,-55],
      [-95,-33,-93,-36,-95,-44,-97,-45,-100,-43],
      [-175,-38,-161,-54],
      [70,-68,75,-69,75,-80],
      [185,-34,199,-35,199,-38],
      [-49,-7,-46,-11,-52,-23],
      [138,-93,132,-93,122,-102],
      [-24,66,-17,73,-9,73],
      [147,-110,148,-112,152,-110,155,-111,148,-114],
      [6,-62,7,-53,5,-51,5,-56],
      [-47,57,-54,51,-55,48,-58,50,-57,50],
      [26,-111,16,-126],
    ],
    // Triceratops
    [
      [-220,18,-220,13,-217,12,-202,15,-178,15,-168,13,-157,3,-157,-8,-162,-13,-162,-18,-154,-32,-149,-59,-142,-72,-97,-72,-88,-80,-42,-82,-11,-80,-7,-81,1,-88,13,-88,20,-91,80,-88,88,-86,92,-83,100,-83,109,-81,129,-84,171,-80,174,-73,175,-63,184,-54,182,-28,199,-10,218,6,219,12,217,18,208,18,203,14,192,14,189,18,180,18,171,27,170,42,154,57,129,60,68,59,60,62,42,74,27,79,10,79,6,75,-31,75,-32,77,-40,77,-51,85,-61,85,-69,92,-88,92,-94,90,-102,82,-107,82,-118,68,-118,55,-136,37,-147,34,-174,35,-193,32,-211,24,-220,18],
      [-23,45,-22,47,-25,47,-22,37,-26,31,-24,15,-18,9,-17,9,-18,-10,-22,-26,-32,-26,-27,-18,-23,-5,-23,3,-25,5,-34,7,-36,12,-38,29,-30,37,-32,47,-35,49,-41,48,-45,48,-52,59,-50,63,-47,67,-47,69,-55,78,-62,72,-69,72,-71,71,-79,46,-88,28],
      [86,-48,74,-49,73,-47,87,-46,87,-38,36,-38,33,-41,33,-47,40,-52,43,-52,43,-41,45,-42,45,-53,57,-53,58,-42,82,-41,83,-42,63,-43,64,-47,69,-53,91,-52,93,-52,98,-43,98,-37,94,-37,92,-38,92,-41,87,-48,89,-47],
      [2,-8,6,-8,13,0,13,2,21,9,22,9,22,11,30,11,36,17,123,13,128,16,128,13,121,6,122,4,142,3,148,0,147,-28,134,-28,141,-12],
      [154,-51,175,-50,175,-30,142,-31,142,-33,169,-32,172,-32,173,-41,172,-45,165,-45,164,-48,162,-49,158,-48,158,-42,160,-40,170,-40,170,-38,156,-38,154,-41,153,-49,148,-49,148,-42,145,-48,142,-49,142,-34],
      [32,-49,46,-58,98,-56,102,-34,32,-35,33,-36],
      [112,-44,115,-45,116,-56,112,-57,111,-55,103,-55,102,-62,42,-64,26,-52,17,-52,13,-50,14,-36],
      [-82,-15,-65,-5,-48,2,-48,0,-55,-3,-80,-27,-90,-30,-98,-31,-113,-40],
      [-118,18,-114,18,-107,11,-105,11,-103,9,-103,7,-112,-9,-124,-22,-124,-24,-132,-35,-138,-49,-141,-68],
      [-164,13,-140,5,-140,3,-132,0,-134,-8,-138,-16,-138,-20,-126,-20,-126,-22,-134,-32,-137,-41],
      [37,8,24,-4,24,-6,16,-15,16,-17,28,-17,28,-14,54,10,76,9],
      [-85,-48,-84,-50,-80,-50,-76,-54,-74,-54,-71,-48,-52,-42,-48,-45,-49,-57,-48,-62,-43,-64,-38,-64,-34,-60,-32,-54,-22,-54],
      [93,18,96,19,97,44,91,50,84,52,83,50,87,48,86,20,88,18,92,18],
      [24,62,17,59,6,49,-2,35,-8,17,-8,-8],
      [11,-76,11,-82,18,-82,20,-80,22,-74,22,-62,20,-53,19,-56,12,-61,8,-81,9,-82],
      [125,14,123,11,118,11,108,5,109,2,106,-2,108,-10,105,-13,109,-23,108,-29,109,-31,114,-31,115,-32,112,-33,112,-32,108,-32],
      [172,-28,173,5,175,7,174,-28],
      [116,-57,138,-58,182,-54],
      [-153,18,-153,20,-147,21,-144,18,-138,19,-122,12,-119,16,-120,18,-127,21,-146,21],
      [-112,-71,-118,-71,-117,-66,-113,-62,-98,-57,-94,-57,-90,-54,-88,-56,-88,-66,-91,-68,-92,-74,-85,-74],
      [-38,38,-38,42,-37,42,-36,38,-42,32,-42,32,-46,27,-49,26,-52,23,-57,24,-60,21,-60,18,-58,18,-58,12,-60,12,-62,8,-61,7,-54,11],
      [-4,-58,-5,-50,-8,-48,-8,-32,-6,-30,14,-32,13,-35,12,-34,2,-36],
      [-95,72,-91,82,-78,82,-78,74,-75,70,-80,53,-82,53,-83,56,-82,64],
      [-66,31,-57,41,-57,42,-50,51,-52,53,-57,46,-68,33,-68,32,-72,27,-78,27,-79,25,-79,22,-81,23],
      [-79,10,-82,21,-80,20,-78,14,-78,8,-80,2,-86,-2,-97,-1,-101,5,-100,8,-102,8],
      [145,-19,144,-8,142,-3,141,-3,133,-15,128,-28,112,-28],
      [140,-62,138,-62,133,-68,133,-72,137,-79,139,-79,142,-76,143,-66,142,-62,138,-64,141,-69,141,-75],
      [6,23,6,21,-2,22,2,35,6,35,6,24,8,21,12,19,7,18],
      [96,-28,96,-15,87,-14,89,-21,89,-28,92,-30,98,-29,98,-20],
      [-97,60,-95,66,-92,68,-95,62,-96,56,-99,52,-101,52,-102,58,-100,70,-96,73,-98,74,-97,76],
      [61,-74,62,-71,59,-68,56,-68,52,-72,51,-81,53,-87,58,-85,60,-86,62,-83,58,-72,56,-71],
      [-104,17,-97,12,-92,12,-92,9,-86,4,-82,6,-82,12,-83,12,-84,14,-90,19,-99,23],
      [35,9,38,12,56,12,78,11,81,9,78,8],
      [148,51,144,55,143,54,152,44,153,38,153,29,142,27,138,21,139,22],
      [33,8,10,-18,-6,-26,-10,-29,-10,-31],
      [43,-88,48,-82,48,-76,48,-72,44,-68,42,-68,41,-70,45,-73,42,-77,42,-82,46,-78,45,-76],
      [66,-15,68,-20,69,-29,77,-29,78,-20,75,-14,66,-14],
      [-66,70,-67,65,-69,62,-68,56,-71,52,-71,48,-77,40,-78,33,-84,25],
      [104,49,100,48,121,48,123,47,106,47],
      [68,-85,67,-83,70,-86,72,-86,77,-80,77,-70,72,-67,70,-68,66,-73,65,-77,67,-82],
      [-107,68,-106,64,-109,55,-111,42,-114,38,-107,37,-106,39],
      [57,14,95,13,99,11],
      [37,-64,34,-68,32,-78,30,-78,29,-77,33,-64,32,-62,23,-53],
      [-158,-17,-145,-30,-143,-35,-138,-42,-139,-45,-150,-44,-150,-42],
      [57,-8,15,-30],
      [84,-8,97,-8,101,-18,104,-22,105,-22,99,-9],
      [-9,-49,-33,-48,-34,-32],
      [-191,18,-168,18,-150,24],
      [41,66,44,65,48,62,82,50],
      [11,66,12,67,6,64,-7,52,-14,37,-21,36],
      [11,78,4,70,-8,65,-19,71,-28,73],
      [-84,-24,-88,-28,-94,-28,-94,-26,-91,-22,-82,-17,-78,-17,-78,-19,-83,-24],
      [-138,11,-149,14,-149,17,-137,13,-138,12,-136,7,-142,9],
      [60,8,56,7,35,-14,48,0],
      [-44,35,-44,33,-48,30,-51,32,-52,30,-58,29,-60,26,-63,25,-74,14,-75,12],
      [93,50,97,52,121,50,124,53,123,58],
      [-95,39,-91,50,-88,52,-96,32,-98,34],
      [118,28,118,21,119,19,128,19,128,21,119,21,119,28],
      [-104,53,-103,46,-105,40,-103,38,-100,41,-98,48,-100,48,-101,43,-103,41],
      [98,45,132,39],
      [-101,24,-98,26,-98,28,-99,28,-102,32,-92,29,-84,22,-88,26],
      [-122,10,-120,12,-128,-5,-137,-18,-134,-15],
      [165,17,165,15,162,14,162,17,152,16,152,12,146,11,138,5],
      [-88,60,-87,65,-84,68,-87,56,-92,55,-92,57,-89,57,-88,58],
      [11,-9,-8,-9,-10,-23],
      [-115,28,-112,29,-129,30,-139,28,-139,27],
      [-101,10,-102,11,-99,9,-98,10,-96,6,-92,6,-92,5,-91,3,-86,2,-92,0,-98,3],
      [8,-64,6,-61,3,-62,-1,-80,4,-81,6,-78],
      [122,3,121,-6,117,-10,112,-26,109,-26],
      [128,-71,128,-73,125,-77,126,-78,128,-78,131,-70,129,-61,134,-60],
      [146,55,149,53,149,52,156,43,156,29,154,29],
      [57,-6,55,-4,61,-9,61,-12,66,-22,66,-30],
      [149,20,162,20,162,18,148,18],
      [-130,26,-116,26,-117,28,-128,28],
      [152,-63,155,-65,156,-71,158,-73,158,-65,161,-58],
      [-217,14,-208,18,-189,19],
      [168,-77,158,-78,152,-78,142,-80,141,-78,142,-78],
      [7,72,6,71,8,70,24,71,25,72,22,78],
      [-102,-14,-108,-20,-118,-26,-128,-34,-127,-32],
      [184,0,185,1,186,-1,182,-2,183,-14,187,-15,192,-11],
      [-52,-42,-46,-41,-33,-28,-42,-36],
      [62,-6,89,-5],
      [103,-81,100,-81,98,-79,97,-70,110,-71],
      [158,38,158,29,164,26,163,21,165,19,170,19],
      [-70,-57,-73,-66,-72,-74,-70,-77,-66,-77,-64,-78],
      [131,14,129,16,148,20,148,26],
      [-35,64,-39,64,-39,62,-18,62],
      [120,-58,119,-60,118,-59,116,-65,117,-77,120,-81,118,-79],
      [6,70,6,68,12,68,22,68,27,64,23,68],
      [128,47,135,44,137,41,125,45,125,47,128,47],
      [-28,29,-32,27,-30,11,-24,9],
      [157,-65,158,-62,155,-60,151,-62,148,-68,151,-77],
      [-115,45,-115,38,-117,38,-116,54],
      [-38,3,-40,3,-42,6,-52,5,-62,0],
      [88,-76,89,-83,92,-78,92,-67],
      [1,-65,-3,-60,-5,-61,-9,-74,-9,-79],
      [146,3,153,6,171,7],
      [82,-85,73,-86,72,-85,75,-82,72,-78,72,-75,70,-75],
      [146,18,134,15,132,12,132,9,138,12],
      [5,17,4,-7],
      [24,-28,24,-50],
      [-87,38,-85,43,-86,49,-83,47,-85,38],
      [164,-58,162,-62,162,-68,163,-72,166,-75,169,-74],
      [81,-67,82,-65,80,-67,80,-69,78,-71,78,-79,82,-83],
      [12,-10,3,-11,1,-13,-5,-15,-8,-18],
      [-160,-14,-157,-13,-143,-19,-140,-18],
      [55,-7,35,-17],
      [-137,24,-120,22,-117,23],
      [-140,23,-146,24,-147,27,-133,26],
      [7,17,6,-5],
      [-74,83,-73,73,-72,73,-72,83],
      [-111,76,-106,81,-100,78,-93,88],
      [-62,6,-63,2,-61,2,-51,8,-48,7],
      [207,15,198,6,192,5,188,2,191,4],
      [-121,48,-122,38,-132,37],
      [62,-48,65,-52,65,-53,60,-53,60,-48,64,-50],
      [33,53,32,52,32,56,28,56,28,58,33,58,33,54],
      [-42,15,-43,23,-45,25,-44,15],
      [-36,60,-36,55,-24,56],
      [-187,27,-186,28,-179,28,-179,30,-177,28,-178,27,-183,27],
      [172,8,169,9,153,8],
      [25,60,25,62,27,62,27,59,21,58,16,55,17,56],
      [35,69,47,67,52,64,54,65],
      [195,-12,197,-10,189,-18,184,-18,184,-22],
      [188,16,191,12,186,2,188,2,188,-1,189,0],
      [-11,62,-9,63,-18,54,-21,47],
      [-94,-23,-113,-38],
      [24,-55,24,-74],
      [79,7,81,7,87,0,87,-2,92,-6,90,-2],
      [38,9,52,9,48,4],
      [-35,68,-17,64],
      [-137,-71,-134,-68,-128,-70,-119,-66],
      [23,-77,27,-80,32,-79,34,-88],
      [-105,24,-105,22,-96,20,-92,17,-92,16],
      [100,12,118,12],
      [98,54,89,55,81,53],
      [-51,-3,-44,-1,-44,1,-42,2,-42,5,-45,3,-44,2],
      [28,62,45,62],
      [97,-64,98,-67,112,-68],
      [-191,27,-189,27,-189,28,-194,25,-200,23,-202,24],
      [-4,-49,12,-50],
      [-146,-47,-146,-57,-142,-61,-142,-63],
      [126,54,130,56,138,56,142,53],
      [37,15,53,15],
      [46,2,29,-14],
      [12,-37,-4,-38],
      [142,-12,143,-28],
      [-100,34,-94,50],
      [-129,13,-124,9,-127,7,-129,7,-130,8,-133,8],
      [-90,-71,-78,-71,-77,-70,-79,-68],
      [-88,-8,-92,-10,-97,-15,-99,-15,-101,-18,-99,-16],
      [124,-63,125,-65,127,-64,122,-59,120,-62,119,-67],
      [90,53,98,53,100,56,105,58],
      [-90,-69,-81,-69,-79,-63],
      [115,-31,117,-30,115,-43],
      [164,19,165,18,171,18,172,21,170,25],
      [122,-80,122,-82,133,-80,136,-81],
      [-191,23,-192,22,-191,24,-178,25],
      [-113,-28,-111,-28,-98,-22],
      [85,-66,84,-67,88,-68,88,-72,86,-78],
      [34,-74,37,-78,37,-83,39,-85,40,-82],
      [-97,25,-88,21,-82,15],
      [12,34,9,35,8,33,8,23],
      [177,12,178,3,182,0,182,-1,180,1],
      [79,27,79,42],
      [-2,-46,5,-47,12,-45],
      [-110,70,-108,74,-112,71,-114,65],
      [81,42,81,28],
      [-108,33,-108,29,-110,27,-108,27,-107,23,-108,25],
      [137,-30,138,-42,140,-42],
      [74,56,88,56],
      [210,2,205,0,199,-8],
      [6,-66,2,-79],
      [175,16,172,18,176,16,177,13,182,16],
      [72,-78,74,-78,74,-75,72,-73,73,-72,70,-68,68,-70],
      [-112,-8,-111,-7,-108,-8,-103,-3,-104,-1,-107,-1],
      [-103,-71,-99,-60,-97,-61],
      [-156,25,-142,30],
      [4,-57,5,-56,2,-52,0,-55,2,-58,1,-61],
      [-99,-11,-95,-9,-94,-6,-89,-4,-90,-5],
      [-94,-58,-98,-71],
      [154,-75,155,-73,152,-67,152,-70],
      [167,-62,166,-66,172,-70,172,-71,171,-69],
      [155,54,168,42],
      [139,-44,138,-44,137,-55],
      [-57,82,-56,83,-58,81,-66,81],
      [-192,20,-192,21,-189,22,-181,21],
      [-39,75,-37,71,-38,66],
      [-122,-35,-121,-33,-127,-38,-130,-36],
      [118,-76,118,-68,121,-68,120,-69],
      [-177,26,-165,25],
      [-101,-59,-105,-69],
      [-48,-44,-36,-44],
      [-66,-13,-78,-25],
      [27,-38,27,-49],
      [-185,23,-173,22],
      [162,-22,162,-28,160,-28,160,-22],
      [89,-68,89,-80],
      [-117,34,-112,34,-109,32,-110,28],
      [-98,69,-99,58],
      [-43,11,-44,10,-42,8,-43,8,-42,12,-43,13,-43,12],
      [94,31,94,20],
      [-26,61,-18,59,-17,61],
      [-115,62,-114,51],
      [-51,-45,-51,-55],
      [204,10,207,8,209,11,208,12,206,12],
      [-150,29,-155,28,-159,31],
      [42,-72,43,-72,41,-75,40,-81],
      [-94,16,-102,20],
      [196,0,195,1,197,0,197,-3,192,-6],
      [-91,13,-90,12,-89,13,-87,11,-87,8],
      [-83,89,-84,84,-82,84,-81,87],
      [-106,71,-107,72,-106,70,-104,70,-98,73],
      [-63,2,-67,0,-69,7],
      [-62,-71,-65,-74,-68,-74,-70,-72,-69,-72],
      [-78,71,-79,62],
      [-105,32,-100,26,-102,27],
      [-114,-15,-109,-9,-112,-12],
      [-4,-69,-6,-78],
      [-144,-47,-144,-56],
      [58,-76,58,-79,59,-79,59,-82,61,-83],
      [-65,14,-68,9,-71,8],
      [138,-70,137,-69,139,-71,138,-75,139,-76],
      [82,-68,83,-67,81,-71,82,-75],
      [208,4,211,6,213,4,216,7],
      [-2,-42,-6,-42,-4,-47],
      [142,-52,151,-52],
      [120,33,119,35,121,35,121,33,124,33],
      [141,54,138,51,138,45],
      [88,46,88,48,94,45],
      [191,-2,186,-6,183,-5],
      [81,-77,82,-81,86,-83],
      [204,8,199,3,198,4,200,2],
      [98,-8,102,-8,104,-10],
      [-80,-48,-80,-46,-82,-44,-83,-46,-82,-48,-82,-48],
      [7,-58,9,-55,5,-59],
      [23,20,23,12],
      [193,-3,188,-8,188,-10],
      [-3,20,5,18],
      [-132,-38,-132,-47],
      [-154,-22,-146,-30],
      [-20,48,-15,46,-12,46],
      [-170,19,-171,21,-178,20],
      [-107,1,-98,0],
      [-49,-78,-52,-78,-52,-77,-50,-77,-51,-78],
      [-78,28,-74,33,-78,30],
      [-37,2,-38,2,-39,0,-43,0,-42,1],
      [100,55,100,53,106,53],
      [62,-72,62,-80],
      [-108,-62,-111,-69],
      [-92,64,-92,65,-92,58],
      [-73,52,-75,44],
      [-162,22,-162,24,-156,27],
      [-113,20,-112,22,-111,20,-108,20,-108,22],
      [39,-70,38,-74,36,-72],
      [-138,33,-138,31,-140,32,-141,30],
      [-158,29,-163,26,-162,28],
      [-112,68,-112,62],
      [-22,-28,-23,-35],
      [44,-82,40,-87,38,-87,38,-85],
      [-91,15,-88,16,-88,13],
      [3,62,-4,55],
      [6,-12,7,-19],
      [-146,19,-152,17],
      [5,-42,12,-41],
      [179,12,182,12,184,8],
      [-100,17,-94,14,-94,12],
      [-55,77,-48,69],
      [-176,24,-168,24],
    ],
    // Sabertooth Tiger
    [
      [-167,163,-170,141,-179,131,-187,120,-190,105,-219,75,-220,62,-218,60,-217,39,-207,14,-197,1,-191,1,-184,9,-154,9,-117,-26,-117,-87,-155,-125,-159,-134,-159,-143,-104,-135,-90,-111,-74,-48,-69,-48,-62,-66,-30,-98,-30,-120,-56,-143,-60,-155,-56,-163,10,-157,18,-149,21,-139,22,-118,41,-99,71,-101,101,-86,107,-86,114,-109,119,-111,178,-105,182,-100,183,-59,194,-40,193,-17,196,-10,196,-2,192,6,187,7,175,18,176,42,174,45,174,63,185,73,217,72,219,80,208,90,192,95,175,104,160,119,158,142,156,145,141,147,111,145,22,145,11,157,5,160,-93,159,-98,164,-105,164,-112,161,-156,160,-167,163],
      [125,98,123,97,124,89,136,89,136,93,138,93,138,88,136,86,124,86,124,82,152,82,152,92,154,88,162,88,163,92,160,100,154,105,144,105,134,101,96,102,83,105,73,114,65,118,50,122,37,122,38,119,53,119,65,115],
      [-5,-38,-2,-28,-7,-24,-17,-22,-25,-17,-32,-10,-32,-9,-11,-10,12,21,21,20,15,-24,13,-22,19,15,14,17,9,14,1,2,-10,-11,-15,-12,-31,-10],
      [-19,97,-26,106,-26,124,-20,134,-18,134,-19,127,-19,112,25,107,38,103,50,88,57,68,59,45,58,22,57,18,47,20,47,34,44,47],
      [-138,67,-125,71,-125,78,-129,90,-131,92,-129,95,-126,95,-124,93,-117,74,-85,79,-83,81,-83,87,-87,104,-84,106,-81,106,-81,104,-78,101,-70,98,-70,105,-61,131,-57,134,-56,131,-59,124,-64,105],
      [88,-56,91,-55,90,-61,92,-63,96,-63,99,-58,105,-56,99,-63,102,-77,105,-80,112,-74,114,-69,114,-63,110,-58,110,-51,115,-48,115,-44,109,-40,107,-35,107,-27,110,-20,115,-15,115,-13,111,-10,109,-5,111,7,115,12,107,14,106,23,104,25,105,38,100,39,96,34,98,38],
      [-124,-1,-126,-1,-126,-3,-120,-9,-111,-13,-100,-16,-102,-34,-98,-38,-99,-48,-101,-48,-103,-54,-103,-75,-106,-84,-106,-92,-109,-97,-110,-105,-122,-103,-153,-126],
      [89,68,128,68,128,54,132,42,140,33,150,32,158,41,164,59,163,75,149,75,149,73,143,67,129,68],
      [46,65,46,62,44,62,41,72,34,86,20,96,9,98,-15,97,-19,93,-22,93,-25,89,-28,89,-31,85,-35,84,-36,78,-38,78,-40,76,-40,71,-43,70,-44,65,-48,58,-50,47,-53,42,-52,36,-55,30,-54,31],
      [39,136,38,138,40,134,56,131,66,127,85,115,102,108,115,105,125,106,123,114,134,119,149,119,148,144],
      [45,35,45,27,43,25,41,14,53,15,57,13,57,11,62,6,71,6,74,11,81,11,88,5,96,3,97,11,95,19,95,33,91,33,89,37,89,67],
      [136,-2,135,-10,138,-16,140,-29,145,-31,147,-39,152,-48,153,-56,153,-66,150,-73,144,-73,123,-92,119,-104,128,-104,130,-98,128,-92,130,-92,140,-84,137,-84,135,-86],
      [-48,32,-50,34,-44,27,-42,14,-38,10,-38,5,-53,6,-72,10,-74,12,-81,12,-89,17,-108,36,-110,40,-111,58,-113,57,-114,53,-125,53],
      [14,-26,16,-26,18,-29,20,-29,20,-25,18,-24,25,25,17,24,13,26,-13,-8,-13,-6,-19,-2,-35,-1],
      [164,91,167,85,167,81,164,78,88,80,65,56,62,57,63,65,61,74],
      [-105,37,-100,34,-72,34,-75,37,-104,39,-108,43,-107,41,-105,43,-80,40,-71,40,-63,43,-61,41,-61,39,-64,37,-66,40],
      [-201,27,-202,22,-200,16,-192,3,-191,6,-198,23,-197,29,-200,42,-200,52,-203,55,-210,56,-213,52,-213,46,-203,16,-204,17],
      [-15,-8,-33,-7,-37,-4,-38,0,-34,4,-28,2,-15,2,-15,4,-9,10,-11,12,-13,25,-15,27,-14,31,-16,33,-16,43,-14,48,-22,56,-20,59,-19,59,-13,53,-13,58],
      [38,118,38,110,41,108,56,92,72,92,72,89,57,89,59,83,92,82,94,84,95,100,92,101],
      [-142,-1,-148,6,-154,18,-162,43,-161,57,-167,60,-167,72,-162,78,-155,77,-148,69,-148,62,-150,60,-153,60,-153,54],
      [38,23,38,18,36,16,36,-2,38,-19,40,-22,44,-31,44,-41,40,-50,37,-54,29,-54,24,-49,22,-42,24,-30,22,-29],
      [71,4,72,5,69,-3,72,-9,74,-21,79,-26,85,-40,87,-50,83,-63,77,-64,57,-83,54,-93,57,-93],
      [-11,-121,-24,-119,-28,-123,-30,-123,-39,-133,-20,-137,-20,-139,-28,-143,-35,-149,-38,-148,-39,-153,-42,-153,-44,-159,-48,-161,-47,-154,-43,-147,-40,-148,-42,-152],
      [7,121,27,121,28,114,27,112,-18,114,-17,122,6,121],
      [-6,-26,-8,-32,-7,-48,-5,-48,-2,-52,-7,-67,-7,-95,-9,-101,-8,-107,-11,-112,-10,-121,-5,-124],
      [-67,66,-68,56,-107,58,-109,62,-108,64,-106,64,-100,60,-68,60],
      [3,27,1,33,1,45,4,55,8,61,13,64,19,65,21,64,29,56,36,18],
      [15,-124,14,-123,17,-124,19,-122,21,-112,30,-95,37,-69,37,-64,34,-64,35,-56,25,-57,22,-55],
      [-104,-95,-102,-93,-102,-96,-105,-97,-103,-100,-100,-100,-98,-98,-93,-70,-90,-67,-87,-82,-92,-93,-96,-96,-98,-102,-97,-105],
      [118,38,119,36,120,37,118,39,112,39,112,29,115,16,126,5,137,-1,157,-2,157,0,150,0],
      [34,73,35,72,28,81,23,84,12,85,5,82,4,83,3,81,6,80,12,83,23,81,34,70,38,59,39,51],
      [174,16,174,10,176,8,184,7,180,4,177,-3,178,-16,182,-20,184,-20,184,-23,178,-26,175,-32,176,-47,183,-51],
      [-27,143,-27,141,-38,130,-40,111,-38,107,-27,103,-26,100,-28,98,-38,99,-46,97,-51,93,-51,89,-52,90],
      [-32,157,-72,156,-78,154,-91,146,-93,156,-100,163],
      [-30,143,-27,146,-35,140,-35,138,-45,125,-48,119,-53,93,-53,75],
      [-65,-11,-58,-13,-55,-17,-53,-25,-55,-36,-57,-40,-62,-44,-68,-44,-75,-35,-75,-23,-73,-19,-67,-13,-65,-13],
      [92,143,93,135,98,131,101,131,106,136,111,137,112,141,136,141,137,120],
      [-158,159,-148,149,-156,146,-172,130,-177,123,-175,122,-166,133,-163,133,-167,125,-171,122,-173,123,-171,125],
      [-129,5,-114,2,-114,4,-112,5,-112,2,-110,0,-108,1,-108,4,-112,8,-125,9,-126,10,-123,14,-123,16,-125,16,-132,8,-132,4,-129,1,-124,1],
      [89,0,90,-17,92,-22,90,-26,90,-34,93,-40,96,-56,96,-42,94,-44],
      [-171,76,-173,75,-174,77,-170,78,-159,85,-158,83,-135,92,-134,95,-156,86],
      [167,53,164,41,153,21,147,18,130,20,126,26,124,24,123,28],
      [109,99,120,99,120,82,96,83,96,98,99,100],
      [-36,-131,-21,-133,-18,-135,-5,-125,2,-123,4,-124,3,-130,7,-146,9,-148,15,-149],
      [70,-79,63,-86,62,-91,64,-95,73,-95,77,-92,88,-91,86,-77,88,-78,90,-90],
      [12,47,18,53,21,54,28,48,29,38,27,36,25,38,25,45,22,48,19,48,16,45,17,34,21,32,21,30,19,30],
      [20,86,19,91,17,94,16,86,15,91,11,95,2,95,1,91,-4,91,-4,87,-22,89],
      [-86,86,-93,110,-96,110,-102,105,-106,106,-90,121,-87,126,-89,124],
      [13,-35,13,-40,5,-39,3,-42,5,-45,12,-47,14,-52,13,-61,20,-61,21,-55,19,-54,18,-50,14,-51],
      [-149,59,-146,48,-144,25,-137,2,-138,-2],
      [-149,138,-148,137,-159,123,-158,119,-162,113,-162,108,-165,107,-179,94,-174,89,-166,95],
      [-99,14,-100,15,-98,14,-98,10,-99,9,-101,11,-103,10,-101,8,-101,3,-96,2,-96,-2,-92,-2,-91,-6,-87,-5,-85,-6,-85,-8,-72,-8],
      [77,137,65,130,59,134,57,134,54,139,55,141,83,141,85,143],
      [-158,50,-158,48,-153,47,-151,29,-144,9,-140,3,-140,-2],
      [-125,-3,-106,-4,-105,0,-98,-7,-88,-11,-80,-12,-82,-16,-81,-19],
      [-84,73,-79,72,-77,69,-73,70,-73,74,-80,80,-77,85,-69,85,-67,105],
      [67,114,74,110,77,106,77,104,60,104,60,101,72,100,79,101,79,103],
      [-122,62,-111,63,-111,60,-123,60,-126,53,-143,34,-143,32],
      [-208,79,-200,81,-194,78,-193,70,-195,67,-199,63,-201,63,-210,71,-210,75,-200,76,-199,78],
      [3,-74,6,-84,2,-105,-2,-106,-2,-109,-4,-111,-4,-103,-6,-102],
      [59,72,60,80,84,80,65,61],
      [4,43,9,43,10,31,-15,-1,-14,-4],
      [-89,-43,-89,-39,-83,-40,-84,-48,-88,-49,-90,-55,-86,-79],
      [11,65,7,64,0,56,-3,47,-2,28,-4,28,-4,26,-9,21,-11,21],
      [7,157,16,149,18,143,26,143,52,137],
      [80,-23,82,-23,80,-15,81,-11,79,-10,79,-5,81,-3,84,-24,86,-28,88,-26],
      [-141,109,-159,105,-158,101,-156,99,-142,101,-137,106,-137,109,-139,108],
      [4,-103,4,-105,6,-105,11,-93,11,-80,8,-75,9,-72,12,-77,13,-83],
      [75,-86,83,-78,82,-75,79,-76,77,-74,69,-77,60,-86,58,-94,62,-94,61,-92],
      [122,70,85,71,75,62],
      [192,-15,191,-18,188,-18,183,-11,183,-5,185,0,189,1,189,-1,191,-2,191,-11,188,-15,185,-14],
      [154,-92,156,-102,149,-102,141,-104,138,-106,134,-106,134,-98,141,-89],
      [-94,-31,-92,-28,-90,-28,-93,-33,-93,-37,-85,-37,-85,-33,-78,-29,-77,-21,-74,-16],
      [178,6,167,2,163,-2,159,-2,159,-16,157,-20,158,-28],
      [-26,157,-35,154,-38,150,-40,152,-52,139,-55,141,-54,154],
      [172,-90,172,-99,162,-102,158,-102,154,-86,153,-90],
      [-123,67,-121,65,-124,67,-123,68,-88,69,-85,67],
      [-82,136,-88,136,-90,138,-88,140,-55,140,-56,141],
      [-6,-44,0,-44,2,-47,0,-49,-1,-59,0,-61,-2,-82],
      [-107,144,-103,157,-99,158,-96,154,-92,130],
      [-58,141,-58,151,-70,151,-82,146,-88,142,-85,144],
      [97,129,96,124,96,123,113,124,115,122,114,113,106,114],
      [120,-23,121,-31,115,-39,113,-34,113,-28,115,-23,118,-23,119,-29],
      [151,-26,152,-31,156,-32,157,-44,160,-56,162,-58,162,-64],
      [-1,-32,0,-29,2,-32,6,-32,8,-34,11,-34,14,-31,10,-32,8,-25,-1,-21,-5,-23],
      [12,-94,7,-110,5,-112,5,-121,3,-121,2,-118,4,-107],
      [-19,-138,-17,-139,-14,-155,-27,-156,-37,-160],
      [-158,47,-154,27,-152,18,-145,7],
      [164,-21,171,-48,179,-58,182,-57],
      [-181,120,-182,119,-180,117,-167,117,-167,111,-185,111],
      [-183,47,-188,37,-193,31,-194,25,-182,10],
      [-136,-117,-124,-119,-124,-121,-137,-130,-140,-130,-144,-139],
      [123,67,123,56,126,46,133,35,136,36,133,40],
      [102,41,118,42,127,34,127,32,132,28,134,29,134,33],
      [127,2,127,-4,125,-8,121,-11,119,-11,115,-8,115,-1,115,3,118,6,121,6,121,3],
      [-1,142,-12,142,-21,139,-23,143,-17,143,-18,142,-22,142],
      [-188,108,-188,105,-201,89,-201,87,-204,86,-217,74],
      [181,-37,182,-45,186,-46,190,-40,189,-31,187,-29,184,-29,181,-36],
      [-104,128,-105,124,-137,103],
      [179,-78,180,-75,177,-71,178,-69,175,-69,172,-75,170,-74,170,-69,173,-65,167,-67,167,-68],
      [80,36,79,37,81,39,78,39,81,34,80,33,77,34,77,32,68,29,60,23,62,24],
      [-63,18,-62,16,-72,16,-78,18,-78,20,-64,19],
      [37,124,37,132,34,132,33,107],
      [168,103,172,92,171,67],
      [37,109,37,107,41,105,53,91,58,75],
      [38,27,38,25,41,24,39,29,41,54],
      [152,-73,167,-73,170,-86,173,-89,174,-88],
      [18,132,-12,130,-18,128],
      [-151,-138,-150,-135,-149,-140,-153,-140,-153,-136,-150,-128,-147,-128,-149,-132,-148,-137],
      [173,84,188,84,198,82,200,84,200,87,196,86],
      [-44,31,-43,30,-45,31,-45,47,-37,47,-37,41,-38,40],
      [-51,-149,-49,-146,-46,-147,-50,-160,-54,-159,-55,-154,-53,-150],
      [-115,135,-139,121,-136,120,-131,123],
      [-98,-14,-99,-15,-97,-13,-88,-16,-86,-23,-95,-24,-97,-19],
      [-57,24,-63,27,-65,30,-64,32,-57,24,-57,22,-53,20,-49,15,-51,17],
      [20,133,30,132,30,108],
      [62,47,77,60,77,41],
      [-57,132,-66,109,-65,100],
      [-159,59,-158,51,-154,51,-154,72],
      [-210,54,-208,54,-206,52,-206,50,-209,49,-209,46,-203,30,-203,27],
      [91,67,92,35],
      [4,-58,5,-50,1,-52,1,-59,5,-61,1,-61,1,-65],
      [17,-41,15,-40,16,-31,19,-32,19,-50],
      [-96,-44,-96,-48,-94,-39,-91,-39,-91,-48,-90,-45],
      [0,140,-2,140,-4,138,22,140],
      [3,-45,3,-48,7,-49,6,-61,9,-63,7,-72],
      [159,97,153,103,145,103,130,99],
      [-171,108,-197,80],
      [85,70,79,65,80,40],
      [-66,98,-66,67],
      [-130,140,-128,142,-141,128,-152,127,-153,129,-152,128],
      [-104,163,-124,138,-119,143],
      [115,-19,115,-20,119,-18,124,-23,124,-33,117,-40],
      [94,76,111,75,113,77,123,77],
      [-88,128,-88,132,-86,134,-62,133],
      [-130,42,-132,35,-128,29,-112,29],
      [-200,53,-187,54,-182,48,-179,49,-179,52,-181,53,-180,52],
      [92,-26,94,-25,96,-27,101,-40,104,-41,111,-49],
      [52,116,48,115,48,106,54,100,58,99,54,98],
      [-43,36,-26,36,-24,39,-26,42,-25,47],
      [124,119,128,119,130,122,130,129,132,133,130,135,133,138,135,137],
      [164,85,165,83,163,81,153,82,153,86,164,86],
      [-107,-99,-100,-105,-100,-106,-116,-117],
      [94,-28,94,-31,99,-47,100,-42,98,-41],
      [95,2,94,-8,97,-12,98,-21,96,-24,97,-23],
      [19,-89,24,-63],
      [144,-86,141,-86,145,-84,147,-87,137,-97,135,-103],
      [-86,130,-84,126,-85,122,-83,120,-83,111,-86,109,-83,109],
      [-170,71,-172,72,-172,56,-180,56],
      [-63,13,-47,12,-45,10,-45,9,-51,9],
      [-99,-105,-94,-105,-98,-110,-98,-114,-91,-105],
      [-42,32,-39,30,-24,30,-24,26,-26,25,-25,26],
      [-16,60,-13,59,-10,65,-15,68,-20,65,-20,62,-19,63],
      [-78,-30,-77,-34,-78,-36,-78,-47,-80,-48,-81,-42],
      [-115,23,-128,22,-128,20,-117,21],
      [1,-67,1,-80,-1,-86,0,-86,1,-84],
      [-182,89,-189,83,-185,80,-181,84,-181,86,-178,86,-183,81],
      [-110,160,-113,159,-121,150,-134,150],
      [150,-24,149,-15,147,-15,149,-29],
      [169,68,168,67,171,63,169,53,172,46],
      [172,41,168,30,163,26,161,18],
      [-97,13,-91,10,-74,10],
      [39,-27,38,-25,30,-26,28,-29,30,-30,33,-27,38,-26],
      [77,131,75,130,78,126,79,127,93,124],
      [-153,48,-150,45,-146,24],
      [-28,86,-14,86,-10,84,-8,86,-10,85],
      [194,76,189,77,187,75,184,77,176,73,172,74],
      [-12,-152,-11,-155,6,-152,8,-148],
      [-187,26,-189,23,-188,21,-182,29,-172,24],
      [-131,44,-115,44,-113,48],
      [-122,11,-107,10,-107,12,-113,12],
      [164,-43,162,-44,162,-48,167,-64],
      [-5,-119,-3,-119,-2,-122,1,-121,1,-107],
      [-79,-15,-77,-11,-73,-10,-63,-10,-58,-11],
      [138,115,137,116,140,114,149,116,156,116,157,114,156,115],
      [128,130,121,124,119,116,121,116,122,120],
      [-192,73,-183,73,-182,76,-189,77,-191,76,-191,74],
      [-32,5,-20,6,-20,8,-30,8],
      [-71,32,-69,28,-54,14,-55,15],
      [-165,12,-167,10,-165,13,-160,13,-155,18,-157,17,-159,19,-159,22],
      [-77,-1,-68,1,-64,0,-58,5,-62,1],
      [24,-95,20,-93,16,-94,16,-99,23,-101],
      [-29,84,-16,83,-14,81,-11,81,-10,83,-11,82],
      [109,103,131,103],
      [160,-26,164,-37,169,-45],
      [175,91,186,91,196,88],
      [82,137,90,137,90,135,82,135,81,131],
      [-129,38,-113,38,-114,43],
      [-6,83,-3,79,-3,75,-7,72,-7,69,-9,67,-12,67,-10,66],
      [-98,71,-119,72],
      [-71,-2,-70,-1,-71,-3,-80,-4,-89,-1],
      [158,-55,160,-66,157,-70,153,-71],
      [-69,-21,-69,-33,-66,-36,-61,-35],
      [126,113,132,105,136,106,141,111,139,108],
      [36,-39,36,-34,33,-33,33,-31,36,-31,38,-33,38,-39],
      [-190,95,-191,97,-179,108,-185,104],
      [-160,99,-158,98,-173,87,-175,88],
      [44,59,47,41],
      [127,134,107,133],
      [31,93,35,91,35,97,30,97,30,93,32,91],
      [-67,-26,-66,-30,-63,-32,-61,-30,-61,-26,-64,-25,-65,-27],
      [134,16,137,16,146,6,142,10],
      [-169,16,-168,15,-172,22,-175,20,-175,18,-172,14,-172,11],
      [80,119,78,123,94,123],
      [93,56,93,37],
      [-134,67,-134,59,-144,50],
      [-101,131,-102,138,-107,143,-114,140],
      [167,29,163,16,163,11,165,10],
    ],
    // Pterodactyl
    [
      [-220,90,-206,84,-134,74,-116,57,-116,39,-123,30,-122,16,-117,13,-106,3,-96,-12,-95,-17,-95,-44,-109,-58,-109,-63,-117,-71,-117,-94,-101,-90,-90,-79,-84,-79,-69,-69,-59,-60,-54,-58,-24,-58,-10,-63,5,-64,14,-66,27,-66,32,-63,60,-20,66,-18,76,-25,105,-26,140,-48,175,-83,204,-98,219,-97,219,-87,201,-69,153,-3,135,8,123,20,123,39,120,39,107,51,99,54,81,54,75,60,59,60,50,68,24,69,17,75,12,77,-1,76,-17,61,-42,59,-51,69,-56,72,-64,72,-86,93,-102,96,-105,99,-125,99,-220,90],
      [-84,21,-87,30,-89,31,-84,34,-84,42,-77,48,-75,48,-73,45,-72,39,-72,36,-64,16,-61,15,-55,9,-50,9,-45,6,-28,25,-25,25,-26,20,-36,8,-36,6,-45,-4,-50,-12,-56,-18,-58,-21,-61,-33,-70,-42,-76,-45,-80,-49,-79,-51,-75,-50,-66,-43,-64,-43,-63,-45,-49,-26,-36,-9,-30,6,-31,8,-30,10],
      [51,66,51,58,56,56,56,53,53,52,46,45,45,45,37,39,29,36,27,30,17,27,17,16,9,6,9,1,18,-2,24,3,31,24,33,24,37,28,37,31,48,40,51,48,56,50,63,55,70,59],
      [-95,26,-96,24,-95,22,-93,22,-93,28,-90,28,-87,22,-87,21,-88,20,-89,24,-90,25,-92,24,-94,8,-93,5,-94,2,-93,0,-83,-9,-84,-17,-74,-22,-72,-24,-83,-36,-87,-43,-87,-45,-104,-70,-115,-90],
      [25,-17,24,-18,21,-17,18,-18,12,-24,9,-29,13,-30,18,-22,19,-22,25,-16,31,-13,35,-9,33,-6,23,-3,15,-9,10,-11,5,-16,3,-16,-1,-22,-1,-24,-5,-28,-11,-31,-12,-33,-6,-35,4,-27,9,-29],
      [88,12,100,5,105,5,174,-38,172,-39,147,-23],
      [56,-3,61,7,61,10,48,15,51,19,54,21,53,28,58,30,111,29,113,27,122,36],
      [-98,55,-97,53,-93,52,-82,57,-78,61,-78,63,-76,63,-75,61,-69,66,-67,65,-69,63,-74,60,-77,57,-90,51,-88,49,-87,50,-86,48,-92,46,-112,24,-118,27],
      [4,75,-4,72,-7,69,-7,67,18,44,3,33,-5,35,-18,28,-20,26,-22,18,-27,15,-29,11],
      [-209,88,-186,86,-129,77,-122,77,-120,78],
      [104,-9,105,-10,106,-9,191,-61],
      [31,41,25,39,22,37,14,36,7,33,-2,10,-17,-2,-23,-5,-30,-15,-33,-14,-33,-15],
      [141,-48,214,-96],
      [67,11,69,18,70,18,75,22,81,21,87,18,92,23,99,27,134,7],
      [-30,20,-60,-15,-60,-16,-65,-20,-65,-21,-70,-27,-74,-33,-81,-40,-84,-48,-84,-47],
      [-53,-46,-52,-45,-63,-54,-65,-54,-68,-59,-78,-64,-94,-78,-96,-78,-105,-87,-115,-93],
      [81,-3,144,-44],
      [-99,88,-105,85,-145,92,-162,93],
      [-49,52,-48,46,-44,40,-12,36,5,36],
      [30,-19,31,-18,21,-31,18,-31,17,-33,15,-33,-3,-48,-22,-40],
      [15,-51,14,-52,24,-53,26,-51,27,-48,19,-43,19,-39,33,-45,36,-45,44,-39,48,-35],
      [-123,72,-117,70,-102,61,-99,55,-99,53,-102,51,-114,39,-104,51],
      [112,12,150,-9,150,-12,160,-18,161,-16,159,-14],
      [-27,11,-22,15,-19,15,-9,9,-24,-1,-30,-7,-33,-12,-36,-11,-39,-13],
      [-69,58,-69,54,-68,54,-66,55,-66,60,-69,60,-71,57,-85,50,-83,48,-74,51,-72,54,-69,53],
      [74,59,74,51,77,49,74,45,75,44,61,33,59,34,66,40,73,45],
      [52,3,48,0,48,-3,54,-6,66,3,66,9,65,12,58,19,55,20],
      [53,32,36,21,36,7,43,9,48,14,46,12],
      [-45,-39,-48,-41,-47,-42,-45,-43,-42,-42,-42,-39,-45,-38,-51,-43,-50,-45,-24,-57],
      [-136,94,-126,95,-94,90,-92,92],
      [70,-14,67,-18,74,-11,80,-8,105,-24],
      [-131,74,-123,73,-120,76,-98,87,-96,89,-89,91],
      [-8,-19,-15,-24,-16,-24,-15,-21,-9,-18,-5,-14,-2,-14,-9,-25,-12,-27,-14,-25],
      [-80,-51,-82,-51,-87,-56,-87,-57,-113,-90],
      [138,-30,177,-55,180,-54],
      [78,48,81,47,118,39],
      [-164,88,-123,82],
      [-34,4,-32,7,-35,4,-42,-9,-57,-27,-55,-25],
      [-155,91,-116,86],
      [55,-9,57,-8,51,-12,51,-13,34,-35,33,-43],
      [-74,48,-71,48,-69,42,-57,28,-56,24,-63,18,-63,19,-62,20],
      [78,37,110,33,113,30,114,31],
      [100,19,98,18,94,21,96,22,108,15,112,10,119,6,120,7],
      [-42,-42,-36,-45,-29,-48,-27,-50,-30,-51,-40,-46,-45,-45],
      [-43,37,-10,34],
      [-81,-49,-87,-51,-106,-78],
      [-51,66,-49,63,-49,54,-56,50,-59,50,-66,53,-63,55],
      [34,-15,32,-17,39,-11,42,-11,47,-14,45,-15,39,-12,33,-18,33,-18],
      [-3,-50,-3,-57,-27,-47,-27,-48],
      [43,62,29,54,24,43,25,41,29,41],
      [-114,85,-108,84,-114,81,-132,81],
      [-41,-39,-32,-34,-32,-36,-35,-39,-35,-41,-32,-43,-28,-44,-28,-39,-26,-37,-27,-38],
      [-130,93,-99,90],
      [74,9,76,9,104,-8],
      [61,-3,60,-6,57,-7,57,-21,56,-21,56,-14],
      [-87,92,-83,85,-75,77,-72,70,-70,69,-66,70,-66,69],
      [9,-32,9,-33,3,-38,-3,-37,-3,-36,3,-30,9,-31],
      [-93,87,-87,75,-86,75,-86,77,-92,88],
      [-43,15,-42,22,-45,24,-51,23,-60,15,-58,18],
      [-84,9,-86,9,-87,4,-86,3,-81,6,-82,12,-86,20],
      [-74,-21,-74,-16,-70,-13,-75,-9,-79,-9,-79,-12,-75,-15],
      [-2,-49,0,-56,8,-58,11,-57,11,-52,12,-51],
      [-120,21,-115,18,-110,17,-97,22,-96,24,-97,23],
      [54,32,79,30],
      [19,-38,18,-34,0,-48,1,-47],
      [-22,-35,-26,-36,-30,-33,-27,-31,-22,-31,-20,-33,-18,-32,-21,-34],
      [201,-71,218,-93],
      [72,58,58,48,53,46,51,43],
      [25,67,37,62,39,62,47,66],
      [26,-25,29,-22,34,-22,39,-26,41,-21,39,-21,38,-24],
      [-33,-19,-18,-31,-13,-28,-15,-30],
      [-115,14,-108,10,-100,-3],
      [25,-11,27,-9,24,-12,21,-12,24,-7,27,-6,29,-6,27,-9,29,-8],
      [-106,43,-104,45,-97,45,-100,39,-107,33],
      [-96,-11,-94,-14,-93,-14,-77,-27],
      [19,66,31,62,34,59,36,60,35,60],
      [-48,-18,-47,-17,-49,-21,-59,-32,-55,-29],
      [-57,48,-57,29],
      [-70,-21,-69,-20,-71,-22,-72,-21,-72,-17,-62,-12],
      [-17,12,-16,9,-18,9,-21,6,-24,6,-23,9,-18,12,-19,10],
      [16,-3,11,-6,0,-14,2,-12],
      [63,-8,69,-2,71,-3,69,-1,67,-1,60,-8],
      [-51,68,-58,64,-69,67],
      [-18,27,-18,27,-15,25,-15,23,-9,21,-3,18],
      [-133,82,-150,84],
      [15,-18,11,-18,6,-22,4,-25,0,-24],
      [-63,34,-60,32,-63,30,-66,27,-69,33],
      [-120,97,-103,95],
      [30,-24,31,-26,36,-27,36,-29,30,-27,28,-24],
      [6,75,21,69,21,69],
      [54,-10,54,-15,51,-20,52,-22,50,-25,51,-24],
      [121,-20,137,-30,136,-29],
      [-181,91,-165,89],
      [-112,39,-108,43,-109,41,-108,40,-102,44,-100,44],
      [76,6,92,-3],
      [179,-56,194,-65],
      [-60,-5,-54,-1,-55,0,-53,2,-53,4,-51,6],
      [-190,90,-176,89],
      [3,57,17,44],
      [-64,50,-64,44,-61,36],
      [-45,36,-45,37,-49,31,-51,27,-52,27],
      [-53,-3,-64,-15],
      [87,15,100,7],
      [87,-15,87,-16,81,-21,79,-21,76,-23,78,-21],
      [106,-11,120,-19],
      [-60,-6,-63,-9,-69,-6,-72,-8],
      [126,-36,117,-28,119,-30],
      [-72,15,-76,12,-81,12],
      [-33,2,-36,-1,-39,-10],
      [-87,18,-85,12,-84,10,-84,7,-85,6],
      [-45,19,-46,19,-46,17,-45,17,-44,11],
      [-32,-30,-38,-31,-43,-36],
      [-58,63,-57,59,-55,60,-55,64,-57,63],
      [42,-9,42,-7,40,-6,37,-10,40,-7],
      [12,-54,13,-55,23,-55],
      [147,-49,145,-48,146,-48,155,-54],
      [-42,-26,-40,-25,-41,-22,-43,-23,-43,-26],
      [49,39,47,34,48,33,53,34],
      [128,-36,129,-38,131,-37,131,-39,133,-39,133,-40],
      [70,0,77,-5,77,-6,78,-6],
      [0,-49,9,-52],
      [-24,-45,-26,-45,-26,-42,-24,-42,-24,-44],
      [24,-33,33,-36],
      [-111,31,-108,32,-112,34,-113,33,-111,32],
      [-69,23,-71,19,-69,16,-70,15],
      [124,3,130,0,132,0,130,0],
      [-174,88,-165,87],
      [-36,16,-45,7],
      [-108,28,-111,24,-111,19],
      [72,3,71,3,79,-2],
      [-103,82,-100,76,-100,79],
      [34,-46,33,-50,39,-50],
      [-72,12,-80,9],
      [68,3,69,3,72,6,75,6,75,8],
      [27,6,27,1,25,1,25,3],
      [-62,-33,-70,-42],
      [45,-18,46,-16,42,-21,43,-19],
      [162,-59,171,-64],
      [-76,47,-73,39],
      [-6,67,2,59],
      [108,-24,114,-28,115,-27],
      [57,4,58,6,52,0],
      [-46,16,-48,9],
      [48,-12,49,-10,44,-8],
      [-101,39,-104,36,-105,37,-107,34],
      [-2,71,0,70,5,73],
      [84,14,80,12,78,12,77,14],
      [-65,64,-63,57],
      [-159,86,-152,85],
      [-41,-40,-37,-41,-34,-43,-33,-42],
      [20,-47,16,-49,18,-48],
      [-83,44,-85,44,-85,47,-84,47],
      [-71,-9,-69,-11,-66,-10],
      [-30,-20,-25,-20,-26,-18],
      [102,-20,103,-19,107,-23],
      [-92,3,-91,1,-87,3,-89,3],
      [104,3,111,-1],
      [123,-6,121,-7,126,-10],
      [-35,21,-42,23],
    ],
    // Dragonzord
    [
      [-76,217,-87,205,-88,202,-93,197,-94,166,-134,126,-138,126,-146,106,-144,103,-144,81,-155,71,-168,71,-173,77,-191,84,-197,84,-202,79,-211,79,-214,77,-215,61,-213,60,-213,52,-210,49,-208,40,-150,37,-138,26,-134,20,-129,19,-130,15,-128,13,-128,0,-139,-11,-140,-17,-158,-57,-159,-65,-158,-71,-158,-84,-172,-98,-175,-114,-175,-165,-195,-188,-202,-209,-202,-219,-173,-219,-170,-213,-161,-213,-160,-219,-151,-219,-148,-213,-134,-215,-132,-212,-119,-212,-118,-219,-41,-219,-41,-203,-38,-197,-64,-184,-78,-179,-84,-174,-92,-171,-95,-168,-95,-165,-83,-146,-81,-141,-67,-123,-61,-123,-17,-168,-17,-219,81,-219,80,-205,81,-204,89,-204,118,-198,125,-191,138,-191,158,-175,172,-157,213,-116,214,-111,210,-111,185,-125,177,-127,168,-134,157,-139,152,-139,112,-161,84,-160,54,-130,50,-121,48,-103,43,-91,43,-67,40,-59,37,-56,35,-3,38,0,38,46,55,65,56,69,59,72,60,79,64,83,64,106,63,116,60,118,60,143,29,174,25,174,17,167,-1,166,-30,196,-40,202,-46,203,-62,219,-66,220,-69,217,-76,217],
      [-1,138,-3,137,-7,132,-6,129,-3,126,-3,123,-20,107,-20,88,-21,78,-25,66,-32,54,-44,43,-49,44,-58,40,-62,42,-65,39,-69,44,-64,46,-64,49,-67,50,-69,54,-71,54],
      [-112,-10,-111,-11,-114,-10,-122,-12,-121,-17,-123,-19,-121,-20,-128,-39,-137,-39,-141,-42,-145,-64,-149,-64,-144,-44,-135,-21,-134,-20,-129,-20,-126,-19,-124,-15],
      [0,148,0,162,10,161,13,158,28,160,30,158,34,132,39,84],
      [-117,-204,-117,-207,-82,-206,-81,-205,-84,-182,-101,-177,-104,-178,-104,-191,-117,-195,-117,-203],
      [53,-131,60,-150,56,-155,71,-169,74,-168,83,-173,91,-170,111,-168,118,-172,120,-172,123,-175,124,-180,127,-180,133,-175,133,-173,131,-171],
      [11,135,20,127,24,121,27,107,27,99,25,91,22,87,15,86,13,87,11,90,9,91,7,89,10,77,13,72,13,67,16,64,33,66,32,64],
      [-97,-6,-104,-7,-105,-8,-98,-30,-92,-30,-91,-29,-87,-19,-88,-12,-91,-5,-94,-5,-96,-7,-94,-8,-92,-20,-92,-26,-94,-26,-99,-12,-99,-7,-97,-7],
      [-84,-178,-106,-172,-125,-169,-138,-176,-149,-184,-152,-213,-154,-212,-153,-201],
      [37,-183,37,-185,40,-184,40,-175,44,-172,49,-175,57,-176,60,-179,62,-182,65,-215,63,-217,60,-217,59,-204,57,-202,57,-186],
      [-75,-33,-73,-34,-73,-35,-67,-40,-55,-39,-37,-45,-35,-52,-36,-54,-44,-54,-48,-51,-52,-47,-75,-40,-86,-30,-81,-36],
      [-10,-140,-7,-141,-7,-143,-2,-144,-4,-138,-10,-138,-14,-134,-16,-127,-14,-123,3,-120,29,-113,26,-105,23,-89],
      [173,-143,174,-145,171,-145,168,-148,165,-148,166,-153,162,-151,158,-156,155,-157,158,-161,140,-178,138,-178,135,-172,131,-168,139,-162,139,-161,136,-158,137,-156,141,-160,144,-161,144,-158,147,-158,147,-157,150,-155,148,-152,148,-150,144,-147,147,-150],
      [3,-124,11,-122,14,-127,17,-137,20,-139,25,-137,30,-136,30,-119,32,-118,37,-118,38,-120,50,-153],
      [-7,12,-8,15,-17,13,-21,6,-34,2,-34,-2,-33,-3,-34,-5,-30,-44,-33,-43,-34,-30],
      [-5,3,0,3,2,-20,-20,-25,-14,-48,-15,-49,-17,-48,-19,-44,-19,-40,-20,-37,-18,-35],
      [-165,-125,-168,-123,-168,-121,-173,-121,-171,-130,-158,-132,-156,-134,-153,-145,-149,-147,-148,-149,-148,-155,-157,-158,-164,-162,-163,-167,-161,-168,-151,-168],
      [20,101,24,103,22,108,17,109,15,102,12,101,15,106,14,110,5,112,3,111,2,104,3,102,3,100,0,99,0,93,0,91,3,89,5,75,4,70],
      [-15,30,-16,25,-20,20,-32,16,-41,8,-41,7,-48,-2,-48,-4,-54,-13,-57,-24,-74,-24,-76,-26,-78,-21,-78,-17],
      [-138,27,-140,30,-140,33,-137,34,-120,34,-115,36,-114,30,-118,17,-111,6,-108,-4,-109,-9,-105,-14,-107,-17,-111,-17],
      [-158,-123,-154,-123,-152,-121,-151,-107,-149,-104,-148,-106,-132,-107,-134,-130,-151,-130,-151,-123],
      [-21,-23,-24,-3,-9,0,-7,2,-6,7,-7,10,-5,11,-2,11,8,15,10,14,10,10,8,8,-5,5,-7,3],
      [-140,118,-106,118,-110,115,-117,104,-120,104,-124,101,-124,98,-132,101,-134,104,-137,104,-142,108,-142,111],
      [-144,-87,-144,-94,-148,-95,-148,-86,-144,-74,-136,-74,-139,-83,-141,-94,-143,-94,-143,-78],
      [-118,-212,-77,-211,-73,-210,-67,-205,-57,-205,-54,-209,-47,-209,-42,-202],
      [-6,-148,-3,-155,0,-158,0,-161,-3,-166,-7,-167,-13,-178,-13,-181,-10,-182,-12,-215,-15,-215],
      [17,-32,18,-35,15,-36,17,-40,17,-48,-24,-59,-28,-59,-30,-49],
      [-97,-125,-97,-128,-99,-124,-99,-99,-93,-97,-84,-110,-84,-114,-81,-114,-81,-111,-77,-107,-80,-106,-81,-104,-85,-108],
      [24,-175,25,-176,24,-173,19,-175,19,-178,13,-186,12,-217,24,-217,27,-215,26,-209],
      [36,129,40,101,43,92,45,71,42,66,42,62,38,58],
      [-77,125,-72,124,-66,118,-65,115,-59,118,-56,117,-56,111,-62,107,-63,92,-65,85,-70,78,-70,75,-68,74,-69,71,-67,72],
      [-41,-55,-46,-65,-44,-74,-37,-87,-32,-99,-28,-103,-27,-107,-24,-113,-20,-114,-17,-117,-15,-122,-14,-121],
      [7,-101,8,-97,12,-100,12,-108,10,-113,3,-118,-4,-115,-8,-111,-10,-108,-10,-101,-8,-101,-7,-104,-5,-104,-2,-108,-3,-110,-6,-109,-8,-104],
      [-138,116,-130,116,-127,114,-123,114,-119,116,-114,116,-114,111,-118,107,-120,107,-120,110,-117,111,-117,114,-120,114,-123,111,-124,104,-127,105,-130,104,-136,105,-137,107],
      [-121,67,-122,78,-121,85,-125,89,-128,90,-134,94,-136,94,-134,69,-144,68],
      [-16,139,-13,138,-3,148,-3,159,-4,160,-24,151,-24,152,-18,155,-23,168],
      [-134,-144,-138,-144,-139,-134,-125,-134,-124,-135,-124,-144,-122,-157,-123,-164,-124,-156],
      [-20,51,-19,54,-16,54,-12,54,-10,51,-5,52,-4,44,10,35,13,33,13,28,9,28,6,31,5,35,2,37],
      [-73,-102,-71,-104,-72,-107,-69,-109,-68,-107,-73,-101,-85,-98,-87,-95,-85,-91,-87,-88,-88,-88,-91,-98,-85,-107,-83,-104],
      [93,-178,97,-178,100,-181,101,-185,99,-186,99,-191,101,-194,104,-194,118,-189,121,-189,123,-188,116,-173,115,-175],
      [-161,-175,-165,-175,-168,-178,-178,-181,-183,-184,-191,-200,-194,-212,-200,-212],
      [-110,-134,-110,-146,-105,-147,-105,-148,-110,-148,-111,-168,-101,-168,-97,-166],
      [-191,46,-190,68,-186,68,-185,67,-186,50,-185,48,-186,44,-191,44],
      [-115,-12,-113,-13,-112,-17,-124,-42,-128,-54,-128,-56,-125,-57,-126,-60,-128,-61,-127,-60],
      [-173,-199,-176,-205,-178,-212,-187,-212,-184,-202,-177,-190,-178,-187,-175,-185,-177,-187],
      [-41,131,-40,131,-41,129,-47,129,-47,133,-44,138,-38,136,-35,133,-35,128,-32,128,-32,131,-27,132,-17,138],
      [8,78,10,58,22,60,27,51,33,46,36,46,39,50],
      [16,-84,-24,-94,-24,-93,-21,-91,-13,-90],
      [28,172,37,162,42,153,41,150,44,144,52,123],
      [27,24,27,17,24,8,22,8,22,13,24,14,25,21,25,28,17,34,13,34],
      [-63,166,-64,156,-67,148,-73,141,-75,134,-75,127,-82,128,-84,130],
      [63,-175,60,-171,58,-171,61,-175,64,-184,67,-215],
      [39,-185,38,-216,40,-218,55,-218],
      [-91,36,-89,36,-84,24,-91,11,-108,7,-111,9],
      [-118,91,-118,80,-115,73,-111,68,-111,86,-107,89,-108,87],
      [14,-150,19,-150,18,-156,15,-156,13,-158,12,-162,13,-164,27,-163,37,-168,38,-167],
      [48,111,50,101,60,102,59,115,48,114,49,111],
      [-99,-132,-100,-155,-101,-134],
      [11,137,11,138,0,147,-22,130,-21,129,-23,128,-20,121],
      [34,-180,35,-185,37,-186,37,-217,30,-218],
      [20,-84,20,-87,24,-87,27,-89,33,-115,27,-117,27,-114],
      [-110,43,-107,46,-81,51,-77,44,-72,39,-71,39],
      [92,-180,94,-184,91,-186,90,-197,87,-198,77,-198,78,-201,88,-200],
      [16,-45,-27,-57],
      [24,5,25,3,27,-17,25,-20,26,-37],
      [-93,16,-91,16,-93,13,-110,10,-111,11,-110,16,-107,19,-104,25,-101,24],
      [-59,139,-57,157,-57,170,-60,170,-61,162],
      [-157,-68,-131,-71,-132,-68,-131,-63,-128,-58],
      [-33,195,-28,191,-30,183,-26,174,-24,173,-24,171,-20,171,-17,174,-16,174,-17,170,-21,168],
      [-123,-137,-120,-165,-128,-165,-132,-163,-132,-161],
      [212,-115,186,-141,185,-140,171,-155],
      [55,84,52,86,50,97,51,98,60,100,60,86,56,84],
      [-75,178,-72,170,-65,172,-60,172,-58,174,-57,178,-55,179,-55,181,-64,182,-64,181,-64,181],
      [-94,119,-91,115,-84,112,-83,107,-87,105,-87,103,-85,104,-78,104,-77,107,-81,108,-81,104],
      [13,-77,13,-81,15,-83,16,-81,12,-70,11,-63,4,-57,-1,-58,-1,-60],
      [9,8,13,-30,15,-31,16,-30],
      [-167,49,-168,54,-167,60,-168,64,-165,66,-162,64,-164,60,-163,47,-166,47],
      [4,-124,8,-133,10,-141,13,-143,13,-145,17,-149,20,-149,21,-148,19,-141,20,-141],
      [-10,-198,-10,-216,10,-216],
      [27,12,27,5,28,3,27,-2,34,-27],
      [65,-183,68,-185,71,-202,71,-216,67,-216],
      [13,-9,15,-28,20,-33,24,-42,26,-40,26,-39],
      [31,-180,33,-181,34,-187,35,-216],
      [-57,109,-58,108,-56,107,-57,104,-56,104,-55,103,-57,101,-58,92,-61,85,-60,81,-64,75,-64,73],
      [-60,106,-60,95,-63,87,-67,77,-67,75,-62,83],
      [-20,-97,19,-87],
      [-4,-104,-3,-102,-3,-97,0,-94,3,-97,2,-99,0,-97,-1,-98,0,-101,1,-109,4,-107,5,-104],
      [-117,-218,-81,-217,-81,-219],
      [-110,-100,-125,-101,-131,-102,-145,-102,-146,-104],
      [-94,30,-95,32,-107,29,-110,30,-100,34,-91,34],
      [-2,124,0,121,2,121,7,126,15,122,17,120,17,118,15,114,17,113,20,114,20,117],
      [-91,-76,-93,-81,-93,-86,-95,-88,-94,-90,-87,-84,-85,-78,-77,-69],
      [-81,201,-82,200,-81,196,-81,199,-74,199,-64,196,-57,196,-54,193],
      [-110,-66,-114,-68,-120,-74,-111,-82,-111,-84,-104,-90,-104,-91,-98,-97,-100,-96],
      [-67,-50,-71,-50,-76,-47,-87,-45,-88,-53,-94,-58,-90,-55],
      [24,-117,7,-121,5,-122,3,-121,-13,-125],
      [-26,151,-31,148,-37,148,-53,141,-56,142,-57,146,-55,146],
      [-78,50,-77,62,-81,61,-84,59,-94,57,-97,57,-99,60],
      [-7,-65,-6,-77,-8,-76,-10,-61,-8,-60,-3,-59,-4,-60],
      [-168,-180,-168,-178,-170,-181,-173,-181,-175,-183,-178,-183,-181,-185,-187,-195,-191,-205],
      [-6,43,-10,45,-10,47,-16,47,-24,41,-33,42,-36,40,-39,40],
      [37,-158,35,-158,34,-157,20,-157,19,-158,22,-160,35,-159],
      [-47,13,-49,7,-48,4,-61,-9,-65,-17,-69,-21],
      [-37,-44,-41,-17,-49,-21],
      [-68,208,-69,207,-67,205,-54,201,-51,198,-50,195,-46,187,-48,183],
      [24,-84,28,-86,34,-112,34,-115],
      [-27,77,-24,93,-23,91,-24,79,-27,75,-28,77],
      [-111,-127,-110,-101,-108,-99,-101,-99],
      [-19,-84,-11,-89,14,-83],
      [-104,-21,-103,-28,-107,-40,-106,-40,-105,-36,-101,-29,-101,-27,-102,-27],
      [-156,-183,-159,-212,-155,-212],
      [40,95,43,71,40,67,34,67],
      [-38,-79,-35,-81,-32,-85,-20,-84,-20,-82,-28,-71,-27,-71],
      [-68,20,-68,17,-70,16,-73,19,-82,24,-81,26,-71,30,-68,29],
      [-129,-154,-129,-155,-136,-162,-145,-165,-144,-166,-142,-166,-140,-170,-137,-171,-137,-173,-139,-175],
      [-48,29,-57,25,-57,23,-55,24,-54,22,-48,21,-47,17,-51,12,-48,14],
      [-91,101,-92,95,-95,92,-99,91,-102,94,-102,99,-99,104,-94,104,-91,102],
      [34,-37,30,-45,30,-48,36,-57,41,-69],
      [-135,107,-132,107,-131,108,-138,109,-138,112,-130,111,-130,113,-137,114],
      [-10,148,-11,149,-10,147,-13,144,-20,142,-24,138,-24,137,-16,141,-13,141,-13,143],
      [-65,161,-78,157,-81,158,-80,159,-64,163],
      [-50,-212,-53,-212,-59,-217,-69,-217,-72,-212,-81,-212],
      [0,-17,-21,-24,-22,-27,-20,-34],
      [-170,54,-171,54,-171,57,-173,58,-176,59,-178,57,-177,49,-175,47,-171,47,-169,48,-165,48],
      [-106,121,-138,120],
      [29,-166,34,-168,38,-172,47,-169,52,-169,60,-175],
      [36,-156,41,-157,44,-159,44,-162,47,-162,50,-158,48,-151,47,-151,43,-155,43,-158],
      [-17,136,-15,138,-34,123,-35,123,-40,118,-44,117,-44,118],
      [-103,118,-111,110,-113,104,-115,102,-118,102,-122,98,-122,95,-119,96,-118,97],
      [-93,33,-93,31,-91,31,-91,30,-96,23,-94,17,-109,14],
      [-32,0,-33,-1,-32,0,-22,3,-20,5,-19,3,-20,0,-32,-3],
      [-161,-119,-165,-123,-160,-118,-158,-113,-156,-116,-158,-123,-161,-126,-163,-126],
      [-138,-12,-135,-10,-128,-10,-128,-9,-124,-5,-119,-5,-118,-7,-121,-10,-122,-7,-121,-6],
      [-106,64,-106,67,-109,67,-112,64,-113,58,-111,57,-107,57,-104,60,-104,64],
      [-88,-150,-87,-134,-78,-134,-76,-132,-80,-134],
      [73,-179,75,-192,76,-209],
      [-45,42,-59,37,-62,37,-63,35,-69,37,-72,37,-73,39],
      [-119,62,-114,47,-111,44,-112,34,-111,34],
      [-156,-181,-160,-183,-166,-189,-175,-208],
      [-91,187,-87,187,-82,180,-77,179,-77,181,-73,179,-72,181,-69,179,-71,179],
      [15,63,13,64,15,62,21,61,32,63,34,65,40,64],
      [-93,127,-92,123,-89,124,-87,124,-84,126,-85,131,-87,134,-91,133,-91,127],
      [-38,161,-35,158,-36,151,-40,148,-44,148,-43,154,-39,158,-37,158],
      [-133,68,-122,67,-119,64,-126,64,-125,66,-122,65,-122,64],
      [0,56,-1,54,-3,54,-5,56,-3,59,-7,60,-11,63,-13,61,-13,60,-9,57,-7,57,-6,59],
      [-12,153,-16,150,-24,147,-30,140,-34,138,-41,138],
      [-47,180,-47,161,-45,161,-45,165,-43,165,-40,167],
      [-10,153,-13,149,-21,146,-24,142,-15,145,-12,148,-13,146],
      [-54,111,-48,111,-52,108,-52,105,-48,103,-36,103],
      [28,-25,28,-44,23,-44,21,-42,22,-40],
      [-104,140,-105,138,-105,133,-103,129,-104,128,-116,126,-119,124,-120,125],
      [-60,83,-57,92,-57,101,-52,101,-52,103,-50,103,-50,101,-49,101],
      [-37,36,-31,34,-20,38,-13,38,-9,40],
      [-7,-87,-8,-84,-7,-77,-5,-80,-5,-83,-3,-84,9,-81],
      [-8,-182,-7,-181,-10,-180,-10,-178,-8,-175,0,-168,-1,-168,2,-168,2,-166,8,-168],
      [-83,156,-81,163,-83,161,-84,158,-84,154,-91,142],
      [-30,-60,-31,-61,-30,-60,-27,-63,-24,-69,-11,-86],
      [-178,-188,-184,-197,-189,-212,-193,-212],
      [-100,-98,-101,-126],
      [25,102,24,96,23,96,20,99,18,98,20,97,19,92,10,92],
      [-81,-181,-77,-209],
      [92,-197,101,-198,101,-195,97,-192,97,-188,94,-179],
      [-56,-27,-56,-33,-50,-38,-48,-37,-48,-35,-44,-34,-41,-29],
      [20,-82,37,-81,41,-90],
      [-102,77,-102,74,-101,74,-101,78,-102,78,-102,82,-104,84,-107,74],
      [-73,63,-75,63,-79,66,-87,61,-97,60,-97,59],
      [-75,67,-72,71,-74,74,-76,73,-77,69,-81,66,-84,67,-87,67,-87,69],
      [-83,103,-84,104,-85,97,-84,94,-86,91,-84,90,-85,87,-84,84,-85,83,-88,87],
      [37,-122,47,-149],
      [-27,180,-18,179,-13,175,-16,168,-20,165],
      [20,-49,32,-67,34,-74],
      [-23,104,-23,99,-43,102],
      [-97,125,-96,125,-97,123,-104,119,-101,130,-100,129,-101,127],
      [-84,173,-84,169,-81,166,-78,168,-71,167,-68,169,-67,168,-63,168],
      [39,79,39,76,35,76,34,84,35,86,37,84,39,80],
      [-17,15,-28,12,-36,5,-30,11],
      [-35,-3,-34,-28],
      [-95,138,-96,140,-97,140,-101,136,-101,131,-104,133,-103,138,-100,141,-97,141],
      [-117,10,-115,3,-117,3,-118,7,-118,13,-119,15,-124,13],
      [-57,136,-60,135,-60,134,-57,131,-55,131,-47,124,-54,131],
      [-134,123,-136,124,-133,122,-124,127,-121,127,-123,124,-127,123],
      [206,-118,185,-136,188,-134],
      [37,1,34,11,28,22,30,24],
      [-108,33,-111,32,-117,18,-113,11],
      [-206,75,-197,71,-198,67,-194,67,-191,71],
      [-80,146,-84,144,-87,145,-75,150,-70,151],
      [20,-88,21,-89,23,-101,27,-111],
      [-71,8,-67,5,-64,8,-62,8,-62,10,-67,11,-72,13,-73,13],
      [12,157,13,138,10,135,9,136],
      [-88,137,-75,140,-78,138,-84,138],
      [-126,-135,-124,-135,-126,-137,-128,-153,-126,-153,-125,-155],
      [-22,-96,-20,-97,-18,-115,-17,-113],
      [-116,30,-118,30,-122,27,-122,21,-124,13,-127,13,-128,15],
      [-132,-124,-131,-131,-133,-132,-148,-133],
      [-31,59,-34,60,-47,45,-42,49],
      [-11,-139,-8,-145,-1,-148,0,-156],
    ],
    // Megazord
    [
      [-169,220,-170,203,-165,182,-137,96,-121,33,-117,9,-116,-18,-107,-18,-102,-12,-97,-13,-61,-46,-61,-56,-65,-60,-68,-73,-66,-77,-66,-99,-69,-118,-73,-127,-81,-141,-89,-167,-93,-170,-93,-186,-110,-205,-111,-209,-111,-218,-20,-216,-20,-203,-18,-200,-17,-190,-16,-165,-11,-158,-11,-140,-9,-137,-9,-134,-7,-132,-5,-118,11,-101,15,-101,28,-114,29,-120,35,-128,36,-136,39,-140,41,-154,54,-198,59,-209,59,-216,61,-218,117,-219,117,-214,125,-206,128,-198,129,-190,126,-186,126,-178,121,-165,113,-155,98,-106,97,-97,92,-75,89,-71,88,-67,84,-66,70,-52,69,-31,81,-19,97,-18,123,-45,141,-40,143,-36,143,-33,151,-24,159,-24,163,-21,169,0,169,6,156,22,152,34,142,46,131,46,116,60,114,68,115,87,114,91,86,89,83,87,75,86,72,84,54,84,44,94,44,100,42,102,40,102,34,107,29,107,19,118,15,117,5,107,2,107,-3,101,-11,102,-14,100,-14,94,-23,85,-41,85,-47,87,-74,61,-77,61,-83,76,-97,76,-108,87,-124,124,-153,204,-162,217,-165,220,-169,220],
      [-168,205,-167,217,-158,197,-132,117,-120,87,-117,82,-111,67,-112,65,-115,67,-120,81],
      [-50,-72,-47,-71,-47,-67,-51,-65,-55,-66,-55,-73,-56,-74,-59,-74,-60,-80,-46,-84,-48,-92,-47,-94,-45,-94,-47,-100,-49,-123,-48,-141,-50,-149,-49,-152,-47,-151,-48,-146,-46,-135,-42,-133,-44,-127],
      [114,-19,122,-28,122,-33,125,-34,126,-33,126,-29,124,-19,120,-9,115,1,116,5,117,6,109,15,99,15,98,12,101,9,108,-10,114,-9,115,-13,114,-18,116,-17,115,-16],
      [0,76,2,73,-2,77,-20,76,-29,72,-30,67,-29,52,-17,55,-8,56,2,48,14,47,15,49,11,55,8,63,5,65,5,67],
      [-48,-88,-57,-86,-60,-87,-65,-122,-79,-149,-84,-165,-85,-174],
      [14,40,12,39,11,19,13,18,15,19,15,39,17,40,22,39,22,19,20,18,18,18,18,39],
      [79,-209,80,-210,78,-211,77,-209,73,-205,68,-196,68,-194,71,-192,71,-182,68,-180,69,-174,73,-174,77,-169,74,-165,78,-161,81,-163,86,-162,89,-167,86,-176,87,-189],
      [97,29,97,45,106,49,119,52,123,46,121,46,119,49,110,48,112,44,115,32,121,33,125,35,122,45],
      [62,-102,64,-115,59,-118,65,-138,56,-141,50,-141,49,-144,52,-149,56,-149,68,-146,69,-152,68,-156,71,-161],
      [122,-177,123,-176,120,-184,117,-185,118,-186,114,-192,114,-198,115,-202,114,-203,108,-203,108,-200,110,-194,109,-190,111,-188,106,-175,105,-162,110,-162,112,-161,116,-164,117,-168],
      [-12,-94,-14,-98,-29,-94,-33,-120,-45,-159,-49,-159,-50,-156],
      [-8,-46,-14,-69,-16,-79,-6,-82,-4,-78,0,-78,2,-80,3,-90,2,-95,2,-97,1,-99,2,-100,0,-102,0,-106,-5,-115],
      [-14,-106,-13,-110,-20,-127,-24,-140,-26,-158,-31,-182,-37,-190,-40,-187],
      [-109,85,-101,67,-98,64,-94,55,-90,49,-90,45,-81,32,-83,27,-89,28,-89,27,-83,21,-82,22,-80,20,-74,19,-74,18,-78,15],
      [-28,-118,-40,-161,-42,-164,-47,-165,-47,-172,-53,-176,-53,-179,-50,-185,-47,-183,-48,-173],
      [-54,-113,-66,-151,-66,-146,-57,-121,-55,-111,-53,-111,-53,-112],
      [113,79,103,79,78,77,72,71,71,71,66,65,66,63,72,50,74,48,77,47,78,49,77,51,75,50,77,49],
      [-19,-116,-18,-115,-23,-118,-26,-121,-33,-149,-36,-158,-38,-161,-36,-161,-41,-182,-41,-185],
      [75,-79,75,-81,82,-79,86,-80,88,-86,86,-93,93,-100,100,-130,103,-138,105,-139],
      [-41,25,-35,23,-37,17,-44,17,-44,9,-47,6,-50,5,-50,3,-53,2,-53,0,-58,-3,-58,-7,-63,-15,-71,-14,-70,-12,-65,-9],
      [76,-83,79,-95,78,-100,80,-117,83,-116,84,-118,87,-134,90,-137,90,-143,93,-148,93,-153],
      [127,45,123,44,127,35,126,31,129,27,128,21,129,15,121,12,119,15,117,27,119,24,120,18,122,16,126,17],
      [-32,-18,-31,-23,-32,-25,-32,-29,-36,-33,-38,-33,-37,-27,-26,1,-23,3,-22,20,-23,22],
      [43,-41,51,-74,50,-76,41,-76,40,-69,37,-65,33,-51],
      [-18,35,-5,24,5,20,5,18,-20,9,-20,13,-12,13,-11,15,-11,18],
      [85,-159,81,-160,78,-158,75,-161,72,-161,71,-166,73,-170,71,-172,68,-172,66,-176,66,-180,69,-185,69,-190,65,-194,71,-206,72,-208,75,-208],
      [50,33,51,34,50,32,45,30,35,22,29,21,27,19,32,16,53,8,53,13,50,12,46,12],
      [47,-94,38,-95,38,-102,42,-117,41,-130,46,-147,45,-149,44,-149,45,-148],
      [142,27,134,21,132,12,135,7,137,-3,145,-2,151,-10,152,-15,150,-16,149,-14,147,-14,146,-12,147,-12],
      [69,-138,70,-140,67,-139,66,-132,64,-128,63,-122,65,-121,68,-123,71,-140,75,-146,74,-148,72,-149,71,-143,68,-142,68,-140],
      [-36,-196,-38,-197,-38,-199,-36,-197,-30,-197,-30,-200,-33,-202,-32,-210,-34,-213,-36,-213,-37,-205,-38,-206,-38,-212,-43,-213,-44,-207,-43,-206],
      [-20,-3,-22,-4,-20,-4,-20,-6,-23,-7,-26,-11,-28,-16,-28,-25,-29,-29,-2,-37],
      [56,26,56,19,54,18,55,2,57,1,61,-3,68,-30],
      [-50,-113,-50,-118,-59,-152,-63,-155,-67,-154,-68,-152,-70,-152,-72,-159],
      [-29,-65,-32,-65,-31,-64,-26,-39,-24,-37,-20,-39,-23,-56,-25,-58,-28,-58,-27,-57],
      [53,75,49,71,41,58,31,73,6,73],
      [-53,33,-52,34,-53,31,-62,31,-62,37,-59,39,-59,45,-54,46,-56,51,-53,58,-51,58,-54,49],
      [103,55,105,55,101,64,103,63,106,56,111,58,107,70,102,71,86,72],
      [44,92,44,83,54,82,54,75,62,72,62,52],
      [-13,92,-13,83,-11,82,-9,83,-8,100,-5,100,-5,83,-7,85,-7,90],
      [79,21,80,23,81,21,78,18,78,21,87,30,92,30,94,26,95,17,93,16,90,18,91,30],
      [-89,-173,-90,-176,-90,-197,-89,-202,-90,-203,-93,-201,-99,-207,-99,-212,-101,-213,-104,-204],
      [-41,-164,-44,-186,-44,-200,-46,-200,-47,-199,-47,-188,-49,-186,-48,-188],
      [-97,24,-96,6,-99,1,-96,-1,-96,-3,-99,-1,-102,-3,-102,-11,-89,-12],
      [60,-36,57,-36,56,-38,52,-38,50,-39,54,-55,56,-58,59,-56,56,-39],
      [-37,-106,-37,-103,-35,-99,-33,-100,-35,-106,-34,-107,-39,-130,-41,-130,-41,-140],
      [54,2,53,-6,58,-10,56,-12,61,-25,61,-31,66,-36,68,-46],
      [59,-28,33,-36,34,-41,32,-43,34,-49,32,-52,26,-51],
      [0,-32,-1,-42,-4,-51,-5,-59,-7,-66,-9,-68,-11,-75,-14,-79,-14,-77],
      [-3,-42,-12,-42,-17,-67,-19,-69,-17,-79,-19,-79],
      [-114,91,-105,73,-106,67,-109,71,-111,70,-107,55],
      [-61,56,-56,68,-50,67,-44,62,-44,59,-49,46,-50,44,-53,45],
      [53,-161,59,-182,59,-191,62,-206],
      [-18,-112,-19,-114,-17,-115,-9,-93,-26,-89,-27,-86],
      [50,-38,40,-39,38,-42,47,-74],
      [-55,77,-47,76,-44,75,-33,64,-38,49,-41,46,-47,44],
      [78,2,77,11,79,14,94,12,94,5,93,4,91,5,90,12],
      [53,7,41,6,40,4,29,0,29,6,27,7,27,17],
      [65,-102,64,-103,68,-115,67,-118,70,-123,75,-141,73,-141,71,-140],
      [-63,16,-61,15,-58,11,-55,15,-55,17,-60,21,-74,21,-71,18,-62,16],
      [80,-7,87,-14,89,-14,90,-12,93,0,80,-6,87,-13],
      [99,-165,99,-164,101,-167,104,-169,103,-162,101,-161,99,-158,93,-158,90,-162,90,-166,92,-167,94,-164,97,-165],
      [159,15,158,15,162,6,162,1,161,-1,162,-5,156,-21,154,-21,153,-18],
      [5,24,5,29,6,30,6,40,8,43,10,43,8,39,8,23],
      [-1,-48,-1,-52,4,-52,5,-53,5,-56,8,-58,8,-61,10,-61,23,-61,23,-59,26,-55,26,-52],
      [-32,-30,-32,-32,-35,-35,-39,-62,-39,-68,-38,-69,-38,-68],
      [9,94,16,94,16,92,11,88,11,85,13,84,16,84,17,88,18,90,18,95,14,98,14,101],
      [-59,38,-56,36,-44,36,-44,27,-46,24,-45,20,-47,19,-47,21,-49,21,-52,19],
      [123,-14,124,-12,128,-16,131,-30,129,-33,129,-37,132,-39,141,-38],
      [77,-94,74,-82,74,-77,72,-73,69,-72,68,-73,55,-76],
      [-6,58,4,73,6,70,17,49],
      [38,57,39,56,31,69,26,63,18,47,16,48,17,47],
      [-34,-99,-31,-97,-27,-79,-24,-76,-23,-78,-26,-82,-24,-85,-26,-88],
      [4,-41,4,-42,5,-38,5,-20,3,-20,2,-24,4,-33],
      [100,9,99,7,99,-12,103,-21,110,-29],
      [158,11,159,8,159,2,155,-12,153,-14,154,-15,153,-18,144,-18],
      [2,-28,2,-38,1,-43,4,-43,6,-46,16,-47,18,-46,17,-41],
      [-104,36,-105,31,-102,28,-103,22,-100,20,-99,23,-99,28,-104,40],
      [47,-154,46,-150,47,-149,49,-150,49,-157,53,-173,53,-181],
      [91,0,89,1,85,0,84,1,89,3,95,1,93,-8,90,-17],
      [52,69,44,57,38,54,32,48,20,47],
      [-126,99,-122,81,-121,70,-118,63],
      [113,20,114,22,117,13,121,8,126,-4,126,-6,123,-9,123,-11],
      [18,116,20,103,22,100,27,99,28,97,32,98,33,102,31,104,32,106],
      [-56,-175,-56,-174,-59,-176,-58,-192,-59,-201,-60,-201,-60,-198,-62,-198],
      [36,-98,35,-99,38,-106,37,-111,39,-119,38,-124,38,-128,40,-129],
      [102,-9,105,-9,107,-11,108,-14,119,-31,117,-33,113,-33,111,-30],
      [88,-139,86,-137,86,-139,87,-141,90,-152,90,-150,88,-152,84,-142],
      [62,-36,64,-53,62,-57,62,-64,65,-65,65,-64],
      [-117,58,-117,55,-115,49,-112,46,-113,37,-109,32,-109,27],
      [-88,-168,-88,-178,-86,-190,-83,-185,-83,-180],
      [-13,-39,-15,-42,-18,-55,-23,-60,-24,-66,-26,-64,-26,-62],
      [117,-170,111,-179,111,-184,114,-185,117,-182,117,-179,120,-176,120,-174,121,-174,122,-172],
      [-89,-207,-85,-208,-85,-212,-83,-214,-76,-215,-74,-213,-74,-209,-77,-206,-77,-205,-81,-206],
      [25,4,23,6,10,5,10,3,22,2,23,4],
      [-132,137,-120,105],
      [8,-3,25,-3,27,-6,38,-6],
      [-114,33,-112,21,-109,16,-111,3],
      [82,68,76,62,83,47,86,46,93,49],
      [7,92,8,93,8,91,14,93,14,91,8,90,2,91,-1,93,-2,100],
      [-62,-170,-62,-167,-60,-167,-60,-175,-62,-176,-62,-192],
      [-79,61,-77,59,-78,56,-73,54,-69,62,-68,62,-71,53,-69,52],
      [-40,-78,-43,-79,-45,-93,-35,-94,-35,-91],
      [-19,73,-8,58,2,72],
      [27,22,27,39,30,39,31,40,35,41,38,43,37,42],
      [-43,-124,-44,-120,-42,-114,-42,-103,-41,-102,-41,-100,-38,-97,-35,-97],
      [54,-176,54,-185,59,-206],
      [86,-2,83,-1,76,-3,74,14,75,15,77,15],
      [-147,156,-147,152,-144,147,-142,134,-139,127],
      [-115,58,-114,61,-115,62,-117,62,-119,58,-119,54,-117,51,-117,46,-116,39],
      [-53,69,-48,70,-41,62,-45,50,-44,47,-42,48],
      [45,55,53,55,54,52,57,49,59,49,62,46,65,46,65,39],
      [-72,-161,-74,-172,-73,-175,-71,-172,-71,-161,-70,-162],
      [83,-111,85,-111,90,-129,93,-130,99,-128],
      [101,-1,102,-12,111,-23,109,-24,105,-19],
      [114,-214,115,-212,123,-204,126,-197,126,-194,121,-194,120,-199],
      [-4,3,-2,1,3,0,3,6,-8,5,-3,2],
      [-28,-200,-27,-210,-25,-212,-26,-201,-28,-195],
      [110,42,108,42,108,40,105,39,96,24,95,29],
      [-116,47,-114,45,-114,36,-111,31,-110,21,-108,21],
      [48,-112,52,-130,56,-140],
      [-19,-7,3,-13,4,-18],
      [-46,-109,-44,-126,-46,-134,-48,-134],
      [-11,-120,-16,-130,-17,-147],
      [-77,7,-78,8,-77,9,-65,7,-62,8,-59,10,-58,7,-56,6,-54,6],
      [139,-33,141,-24,140,-17,145,-23,150,-24],
      [-26,-65,-26,-64,-26,-74,-20,-75,-20,-79,-22,-85],
      [-105,55,-104,55,-104,53,-105,52,-100,44,-99,38,-96,35,-98,30],
      [98,-170,98,-175,101,-182,102,-182,99,-170,97,-170],
      [-7,-109,-9,-114,-8,-118,-14,-129,-14,-137],
      [96,-172,93,-178,94,-186,93,-188,91,-188,92,-191,96,-188,96,-189],
      [99,18,102,19,108,17,111,18,111,21,99,22],
      [118,-202,119,-200,112,-214,107,-205],
      [28,-88,28,-89,26,-90,28,-85,27,-82,29,-80,41,-77],
      [83,-130,82,-126,82,-139,84,-139,83,-131],
      [93,-202,97,-203,99,-203,94,-198,92,-199,80,-193],
      [56,-78,59,-84,62,-99,64,-100,66,-100],
      [-23,-178,-23,-179,-22,-178,-20,-182,-20,-188,-23,-191,-25,-190,-26,-182],
      [83,31,80,30,77,27,75,16,83,16],
      [-65,-67,-63,-67,-62,-76,-65,-91],
      [35,-87,35,-90,37,-91,47,-89,51,-90,58,-88],
      [60,-73,69,-70,66,-53],
      [85,60,86,59,90,49,95,49,104,53],
      [77,55,74,61,74,64,82,71,90,70],
      [100,-150,102,-154,101,-155,88,-155,86,-157,83,-157,83,-159],
      [132,9,135,-4,137,-5,138,-9,141,-9,139,-11,139,-13],
      [65,37,68,32,67,30,69,20,74,15,71,18],
      [141,40,135,36,134,41,141,44,146,39],
      [-17,-97,-18,-107,-20,-112,-29,-118,-28,-117],
      [102,29,117,28,126,30],
      [114,-3,119,-10,123,-22,123,-27],
      [68,52,70,46,70,36,72,36,71,42],
      [52,-7,36,-12,32,-12,29,-15],
      [58,-150,65,-173],
      [65,-161,64,-155,62,-155,66,-171],
      [-53,-13,-56,-15,-56,-12,-53,-9,-53,-13,-58,-18,-59,-15],
      [-62,-194,-62,-197,-63,-198,-65,-197,-65,-202,-61,-206,-62,-210,-65,-209],
      [29,72,18,52,19,49],
      [150,30,144,26,142,23,146,17,153,17],
      [59,-12,64,-27,63,-32,65,-33],
      [31,-32,29,-21,27,-21,29,-32],
      [-126,74,-126,70,-123,52],
      [-12,28,-9,24,-9,22,-13,20,-14,15,-20,15,-20,16],
      [71,-194,78,-194,90,-202,91,-202,91,-200],
      [8,21,10,13,24,11],
      [98,-209,96,-214,83,-213,80,-212,80,-210],
      [3,46,3,36,1,24],
      [101,-136,93,-140,97,-153],
      [-162,212,-153,195,-151,190],
      [-17,-3,5,-3],
      [-51,-191,-53,-194,-53,-199,-50,-199,-50,-191,-50,-190,-53,-192],
      [-35,50,-35,40,-37,40,-36,36,-38,35,-41,36],
      [108,-157,109,-158,104,-140],
      [56,82,57,80,62,79,65,75,66,77,74,83],
      [94,40,96,41,94,39,91,40,90,46,93,45,93,42,95,43],
      [145,0,147,8,154,0,156,-4],
      [-15,-139,-16,-160],
      [3,70,4,49],
      [32,73,35,77,49,76,52,75],
      [-80,-197,-77,-200,-73,-196,-74,-194,-80,-194,-80,-197,-78,-199],
      [-92,-188,-92,-196,-96,-198,-102,-198,-104,-200],
      [166,0,163,-9,162,-10,163,-14,161,-19],
      [28,9,48,8],
      [-56,-133,-62,-153],
      [-83,-179,-81,-170,-78,-170,-77,-172,-79,-172,-78,-176],
      [-5,-31,-6,-31,-6,-22,-5,-22,-5,-30],
      [-103,61,-100,55,-100,50,-96,48,-94,52,-93,49],
      [141,24,145,11,144,3],
      [-22,37,-27,38,-29,39,-30,35,-24,29,-26,30],
      [59,54,56,67,58,65,58,61],
      [76,-143,77,-142,77,-148,80,-149,83,-148,83,-140],
      [-135,140,-130,125,-130,120],
      [99,-167,96,-167,89,-174,90,-176,89,-176,90,-179],
      [-114,3,-113,-16],
      [-52,-8,-50,-9,-44,-3,-44,0,-42,1,-44,8],
      [-20,-148,-19,-160,-20,-161,-21,-167],
      [-4,84,5,84,-3,89,-3,93],
      [-84,-3,-82,0,-85,-4,-83,-9,-85,-9,-86,-12,-86,-14],
      [-66,25,-64,27,-73,27,-73,26,-67,25],
      [93,-193,93,-192,98,-195,99,-198,105,-202,105,-206],
      [153,25,153,21,156,15,146,15],
      [139,-23,138,-12,132,-12,133,-13],
      [-66,-199,-67,-203,-73,-205,-81,-203],
      [-74,52,-70,51,-67,52,-57,48,-56,50],
      [-114,58,-110,48,-105,42,-105,41,-106,42],
      [108,46,107,47,111,42,114,30],
      [81,36,79,34,80,33,87,37,87,39,82,36],
      [19,-41,26,-41,25,-46,19,-46],
      [52,15,49,15,47,16,54,20,53,27],
      [99,70,91,70,96,58],
      [96,73,108,73,111,67,110,66],
      [-56,-167,-56,-173,-56,-171,-59,-170,-59,-167,-57,-167,-57,-170],
      [-7,-118,-9,-124,-11,-137],
      [-105,37,-108,40,-108,43,-110,43,-110,39,-111,38,-108,38,-111,38],
      [-88,-204,-90,-208,-90,-211,-94,-212,-94,-208,-91,-207],
      [98,-215,103,-215,108,-217,114,-216,113,-214],
      [-14,9,4,9],
      [-68,-164,-65,-164,-67,-172,-65,-172,-65,-170,-65,-166],
      [6,17,7,9,5,-1],
      [-77,-182,-77,-185,-70,-185,-70,-187,-74,-192],
      [127,24,126,28,125,28,127,16],
    ],
    // White Tigerzord
    [
      [218,118,210,118,209,119,209,118,206,118,202,123,195,119,195,117,192,115,191,108,185,101,181,93,172,86,169,86,163,93,130,91,129,95,136,110,127,130,130,142,129,155,125,159,125,162,122,162,122,164,112,168,115,182,117,183,115,185,112,195,101,205,75,200,71,200,68,202,65,201,55,192,54,189,30,184,25,184,23,189,22,137,13,138,5,141,1,139,-10,141,-18,144,-30,146,-47,148,-57,145,-63,148,-79,145,-83,139,-87,139,-95,154,-101,160,-125,157,-150,153,-160,149,-165,143,-166,132,-168,131,-166,112,-169,110,-178,108,-182,104,-183,92,-174,82,-174,79,-183,75,-178,72,-176,63,-173,63,-170,65,-167,65,-165,63,-163,53,-152,40,-150,30,-148,30,-148,27,-155,14,-165,17,-162,4,-154,-1,-146,-3,-144,-7,-138,-12,-136,-18,-132,-20,-124,-31,-124,-34,-128,-34,-129,-43,-105,-44,-103,-46,-103,-49,-106,-53,-136,-52,-138,-60,-115,-62,-111,-64,-111,-68,-115,-77,-131,-77,-145,-75,-144,-80,-171,-112,-173,-117,-178,-120,-199,-129,-202,-134,-205,-135,-215,-144,-220,-151,-220,-154,-219,-156,-218,-155,-205,-156,-204,-157,-193,-157,-188,-160,-131,-159,-79,-155,-77,-154,-81,-130,-88,-124,-88,-119,-82,-102,-76,-102,-75,-101,-53,-46,-53,-40,-48,-39,-15,-39,-2,-58,-2,-61,-7,-65,-11,-72,-13,-81,-10,-95,-35,-143,-59,-160,-62,-167,-72,-177,-80,-195,-78,-197,-63,-197,-63,-200,-59,-200,-44,-199,-41,-202,-21,-201,-20,-204,-16,-205,11,-204,31,-202,50,-197,79,-192,82,-188,90,-186,97,-187,92,-155,89,-148,93,-111,117,-63,127,-64,134,-76,143,-85,141,-91,142,-102,145,-109,150,-112,150,-115,129,-132,129,-143,138,-143,138,-145,148,-144,150,-145,158,-145,162,-147,187,-144,203,-141,201,-126,185,-115,188,-107,188,-95,183,-89,177,-84,175,-76,174,-60,183,-53,178,51,186,56,190,56,190,58,199,67,201,67,201,70,207,79,210,80,209,85,214,91,214,97,216,98,216,103,219,110,218,118],
      [94,30,94,27,86,14,86,6,25,-1,21,-1,21,3,27,13,30,13,31,9,34,9,34,15,32,15,31,18,33,19,33,22,35,24,42,22,82,30,83,25,81,20,82,18,83,18,86,22,90,30,94,30],
      [87,3,87,-25,84,-25,81,-15,75,-8,73,-9,67,-20,24,-21,22,-25,18,-24,18,-6,21,-2,82,4,87,3],
      [52,-46,52,-49,46,-61,23,-63,-1,-62,-1,-59,6,-48,52,-46],
      [-37,37,-36,30,-39,13,-42,11,-64,8,-64,13,-58,20,-51,34,-37,37],
      [61,-29,60,-34,58,-37,14,-38,14,-35,18,-30,40,-29,41,-31,41,-29,61,-29],
      [-129,154,-131,146,-160,138,-164,139,-163,145,-157,150,-134,155,-129,154],
      [-152,103,-153,82,-160,79,-170,79,-171,83,-162,91,-161,101,-152,103],
      [-22,133,-21,131,-22,120,-36,117,-39,127,-35,131,-22,133],
      [-138,132,-139,127,-150,124,-156,121,-162,122,-161,127,-154,130,-151,133,-141,135,-138,132],
      [102,164,108,164,106,145,103,145,100,150,99,162,102,164],
      [-41,65,-38,68,-27,67,-29,59,-37,57,-42,58,-41,65],
      [-65,129,-65,126,-82,116,-86,117,-86,122,-84,124,-68,130,-65,129],
      [56,86,56,83,53,81,34,79,28,79,29,84,50,85,52,87,56,86],
      [92,202,93,198,91,191,82,191,79,196,79,200,92,202],
      [-22,98,-25,89,-36,89,-36,96,-34,98,-27,99,-22,98],
      [-32,-183,-31,-187,-36,-199,-41,-200,-41,-196,-38,-187,-35,-183,-32,-183],
      [-53,-182,-52,-187,-56,-197,-60,-198,-60,-190,-57,-183,-53,-182],
      [-11,-188,-10,-195,-13,-202,-18,-202,-19,-199,-15,-190,-11,-188],
      [148,85,155,86,160,79,160,75,155,75,148,82,148,85],
      [-135,106,-136,103,-150,102,-148,106,-135,106],
      [-70,-185,-70,-189,-72,-195,-77,-196,-77,-192,-75,-187,-73,-185,-70,-185],
      [85,190,91,190,91,181,88,181,85,185,85,190],
      [-140,141,-141,137,-145,136,-151,136,-150,140,-145,141,-140,141],
      [85,-30,89,-30,88,-39,85,-39,83,-34,83,-32,85,-30],
      [26,183,25,72,55,75,58,77,79,123,79,126,69,153,66,157,65,161,58,174,58,176,52,188,53,186],
      [101,113,104,117,107,117,131,106,130,101,113,67,115,65,115,59,112,58,112,56,138,52,140,50,140,44,117,46,115,46,112,42,139,39,141,37,141,30,117,32,115,31],
      [-82,-36,-66,-37,-54,-36,-51,-34,-43,-33,-10,-33,7,4,6,7,-17,8,-47,8,-67,6,-69,8,-66,11,-68,9],
      [128,105,128,104,127,106,122,105,119,108,102,114,97,106,82,72,79,70,77,63,74,60,37,56,27,56,22,63,22,80,20,82,18,92,20,105],
      [-36,47,-35,37,-13,38,20,33,21,18,12,18,11,8,4,-8,4,-15,8,-15,9,-18,1,-18,2,-20,11,-19,11,-4,8,0],
      [85,-40,86,-46,91,-48,95,-51,94,-61,98,-64,98,-21,99,-20,114,-54,103,-75,104,-82,102,-89],
      [-89,110,-84,111,-56,127,-53,127,-51,123,-55,110,-57,110,-60,107,-60,105,-58,104,-51,110,-47,126,-42,130,-38,138,-39,140,-55,139,-64,143],
      [-79,29,-81,27,-85,27,-86,25,-83,17,-79,9,-79,7,-73,6,-58,-29,-55,-34,-53,-33,-70,5],
      [59,-193,58,-194,59,-167,58,-164,57,-163,55,-163,55,-162,70,-130,84,-94,87,-96,87,-98,84,-102,85,-101],
      [57,134,29,129,29,148,41,151,63,154,67,144,70,136,58,134],
      [100,123,82,124,59,74,56,71,25,68,27,60],
      [45,-141,48,-138,59,-116,60,-112,62,-110,73,-89,73,-86,71,-88,64,-103,61,-106,46,-139],
      [-39,-159,-29,-160,-27,-166,-26,-167,-23,-160,-22,-160,4,-139,13,-138,20,-140,2,-154,1,-154,-6,-161,-8,-162,-13,-160,-20,-160],
      [8,-84,3,-92,-5,-107,-8,-117,-7,-119,6,-119,34,-123,40,-111,39,-110,46,-100,46,-96],
      [175,7,162,-6,162,-8,174,-35,179,-37,176,5,175,6,163,-6],
      [-9,-24,-51,-24,-53,-22,-53,-15,-38,-15,-39,-20,-37,-22,-23,-22,-22,-20,-13,-22,-9,-22],
      [93,33,91,32,95,34,101,35,106,30,115,10,119,4,131,-24,131,-30,125,-44,122,-48,117,-49],
      [1,-88,-23,-135,-25,-135,-22,-127,-1,-88],
      [-4,-65,-4,-67,4,-82,9,-83,15,-78,18,-77,34,-77,53,-82,57,-86,59,-86,59,-82,56,-79,56,-75,51,-66],
      [200,109,200,100,192,66,186,63,186,65,190,68,193,74,198,103],
      [93,147,101,124,101,121,94,108,93,102,82,79,81,76,72,61],
      [-21,99,-4,99,6,96,11,96,11,108,13,112,13,115,-1,119,-21,119],
      [104,29,103,31,97,20,93,14,92,11,88,6,88,4,93,1,93,-48],
      [-83,22,-82,21,-81,27,-58,50,-50,51,-50,46,-63,25,-67,25,-77,30,-75,32],
      [15,93,15,84,16,82,16,75,18,70,18,67,15,70,10,85,-8,90,-23,89],
      [-61,-32,-96,-32,-98,-29,-98,-27,-62,-25],
      [115,15,115,18,117,16,116,14,119,11,119,10,131,6,154,-8,157,-5,160,-5,174,10,178,17,177,15],
      [84,160,67,160,68,161,86,161,84,168,81,173,80,177,72,191,71,196,68,200],
      [53,172,55,171,55,173,50,183,29,180,29,165,53,170],
      [-105,-41,-93,-41,-91,-42,-89,-52,-90,-54,-87,-57,-85,-64,-77,-65,-84,-37,-85,-37],
      [27,-147,23,-151,28,-146,34,-145,37,-147,38,-145,29,-143,22,-146,17,-151,15,-151,5,-160,4,-160,1,-164,-1,-165,-5,-174,-8,-176,-6,-174],
      [103,25,93,10,93,7,121,-46,120,-45],
      [-134,108,-118,108,-115,116,-108,118,-105,110,-105,105,-107,105,-113,105,-134,103],
      [-62,60,-60,53,-48,53,-47,94,-39,96],
      [128,93,127,90,131,89,134,86,136,86,145,77,148,75,148,73,145,72,143,74,141,74,127,87,125,86,141,72,143,73],
      [37,153,61,158,61,160,58,161,30,155,30,152,36,153],
      [150,61,148,56,148,43,150,33,155,23,160,18,164,17,164,11,157,-2],
      [103,70,104,68,102,68,98,73,96,86,96,93,99,98,101,98,101,97,98,92,98,82,101,73,103,70],
      [-112,40,-112,46,-109,48,-107,48,-107,47,-96,37,-93,35,-93,33,-103,22,-104,15,-108,12,-112,10,-122,3,-122,4],
      [-86,-36,-92,-36,-96,-38,-103,-37,-103,-36,-96,-34,-57,-34],
      [21,-29,25,-23,68,-21,74,-24,77,-20,79,-15],
      [-163,15,-161,10,-158,7,-155,9,-144,10,-143,7,-139,8,-134,13,-134,15,-115,32,-115,39],
      [20,-39,58,-39,65,-42,69,-37,70,-32,65,-28,62,-27],
      [-86,42,-84,44,-87,42,-87,39,-85,37,-85,35,-79,30,-70,40,-70,41,-61,50,-63,52,-66,51,-70,47,-72,42,-77,37,-78,33],
      [-109,103,-124,101,-134,98,-136,93,-136,77,-144,77,-152,80],
      [-79,-38,-75,-58,-68,-63,-67,-62,-60,-43,-58,-43,-63,-56],
      [28,162,30,162,30,159,54,163,58,165,56,167,30,162],
      [-131,76,-103,68,-98,61,-97,45,-88,37,-89,37],
      [-32,-142,-28,-140,-22,-140,-18,-141,-13,-138,-1,-138,-1,-139,-7,-145,-8,-145,-13,-150,-27,-159],
      [95,-1,118,-57,117,-60],
      [-113,39,-111,38,-111,33,-138,6,-160,5],
      [1,-3,-4,-4,-20,-1,-20,6,-11,6,5,5,4,4,1,4],
      [-5,-202,-1,-187,3,-180,8,-174,8,-195,7,-202],
      [1,-124,2,-124,2,-126,13,-127,22,-127,23,-125,36,-125,37,-127,37,-130,33,-129,32,-128,29,-129,25,-127],
      [110,77,110,74,108,68,110,69,112,77,109,88,106,91,104,91,103,87,103,82,106,75,105,71],
      [70,-39,68,-43,74,-56,75,-61,79,-62,79,-52,72,-34],
      [22,136,22,118,21,82],
      [-28,-172,-31,-174,-22,-164,-15,-163,-12,-166,-11,-168,-11,-180,-9,-176,-8,-162],
      [-145,-2,-127,-1,-113,-35,-111,-36],
      [119,58,135,58,145,55,146,41,150,27,150,28],
      [-77,108,-77,108,-77,109,-79,109,-79,108,-75,104,-73,99,-72,65,-74,61],
      [-183,-129,-157,-117,-158,-119,-181,-129],
      [-190,-133,-198,-137,-209,-149,-212,-154,-209,-155,-204,-145,-198,-138,-196,-139,-190,-135],
      [114,165,110,155,110,143,112,137,112,134,117,127,121,126,125,131,123,129,122,129],
      [39,-147,46,-163,51,-167,52,-167,54,-169,53,-195],
      [-44,-6,-38,-6,-36,-4,-22,-4,-20,-4,-20,-12,-5,-13,-3,-13],
      [-11,67,-13,60,-12,58,20,53,20,54,18,54,15,58],
      [-129,97,-130,91,-131,91,-130,98,-124,98,-98,101],
      [118,158,121,162,117,158,115,153,115,142,113,141,114,135,120,130,123,131,127,137],
      [-35,-182,-34,-179,-32,-176,-32,-164,-34,-162,-39,-162,-42,-165,-44,-165,-49,-171,-56,-181,-55,-180],
      [-133,0,-129,0,-126,2,-123,1,-115,-20,-112,-27,-109,-34,-110,-36],
      [173,49,174,41,172,35,169,34,167,41,167,54,170,57,172,56,175,51],
      [-27,69,-10,70,1,67,16,65,18,63],
      [153,-9,141,-15,134,-22,137,-27,143,-41,146,-45,147,-49],
      [88,82,88,68,89,63,91,35],
      [-77,105,-75,101,-75,96,-75,75,-77,72,-77,63,-75,62,-77,61],
      [-83,105,-84,106,-80,100,-79,84,-80,66,-84,63],
      [170,56,169,58,165,54,164,42,167,35,171,31,174,32,176,44],
      [-132,-93,-130,-87,-131,-86,-133,-86,-135,-90,-141,-108,-140,-108,-136,-99,-136,-95],
      [-85,12,-84,13,-86,15,-82,9,-75,-4,-77,-5,-93,-6,-95,-5,-96,-1],
      [189,91,186,76,186,70,183,61,181,60,181,62,183,64,185,72],
      [26,-96,22,-110,25,-109,28,-97,32,-89,38,-82],
      [-64,89,-64,110,-63,114,-60,100,-61,98],
      [91,155,89,154,88,157,74,157,70,155,88,155],
      [-152,112,-171,108,-169,97,-175,91,-177,88,-176,90],
      [67,-183,69,-182,67,-183,65,-183,62,-178,63,-169,67,-165,69,-165,71,-167,72,-178,70,-182],
      [-53,93,-57,93,-58,54],
      [-15,37,-19,14,-21,13,-38,12],
      [8,-98,5,-105,6,-108,8,-104,11,-96,18,-84,20,-81,22,-82,23,-82],
      [-151,77,-150,77,-146,76,-147,72,-149,69,-152,70,-153,75,-158,75,-151,66,-149,68,-150,67,-152,67],
      [84,-80,83,-76,75,-75,75,-73,80,-73,83,-72,86,-67,87,-67,86,-80],
      [153,91,158,89,163,79,166,77,167,67,166,67,164,68,162,68,155,73,157,72],
      [-58,101,-58,95,-59,93,-59,74,-60,60],
      [-215,-148,-214,-148,-218,-152,-217,-153,-216,-153,-211,-145,-202,-138,-202,-136,-214,-147],
      [40,-84,41,-83,39,-85,38,-91,31,-109,27,-112,23,-112,20,-110,20,-108],
      [-42,-14,-18,-13,-4,-15,-4,-16],
      [13,128,15,127,15,120,16,115,15,99,13,91],
      [-140,-122,-138,-122,-134,-136,-131,-138,-128,-138,-129,-157],
      [-119,0,-121,1,-119,-1,-105,-36,-105,-35],
      [89,-79,89,-79,89,-75,93,-66,95,-65,91,-73,91,-80,90,-82,91,-83,89,-83,88,-81],
      [70,153,72,150,91,150,92,148,95,148,100,138],
      [-105,115,-105,119,-101,120,-98,118,-95,102,-98,103,-104,103,-104,105],
      [-61,77,-60,88,-62,89,-63,79,-64,75,-64,63],
      [38,-148,18,-164,18,-168,32,-179,31,-179],
      [-161,-127,-160,-126,-167,-129,-169,-129,-149,-119,-141,-120],
      [-50,43,-64,18,-75,8,-75,9],
      [51,-77,43,-75,19,-74,14,-76],
      [-88,137,-112,133,-123,128],
      [3,-106,4,-110,8,-110,13,-106,20,-86,22,-83],
      [48,-168,47,-168,33,-179,27,-200],
      [155,19,147,27,145,31,142,42,143,54],
      [165,63,162,60,160,53,160,39,162,37,161,36,163,34,161,30],
      [-141,108,-147,108,-145,113,-133,115,-122,115],
      [-65,98,-65,79,-67,63],
      [32,85,32,92,45,114,46,119],
      [42,119,42,115,29,93,28,85],
      [179,-120,183,-117,179,-121,177,-121,178,-128,183,-128,195,-125],
      [148,-48,150,-58,153,-60,162,-63,164,-65,167,-65,172,-60,170,-63],
      [-161,113,-150,114,-142,119,-127,127],
      [-131,-84,-132,-84,-131,-83,-127,-83,-115,-86,-115,-88,-120,-93,-120,-95,-122,-95,-124,-99],
      [89,84,90,76,94,67,99,62,104,61,110,58],
      [-50,-25,-44,-25,-42,-26,-41,-31,-21,-31],
      [-53,-37,-44,-37,-41,-34,-24,-34,-25,-36],
      [173,1,175,-32],
      [-22,134,-4,134,-2,133,-4,120],
      [95,-11,95,-44],
      [156,30,154,30,153,37,153,41,155,42,156,31,160,27,159,29],
      [55,-46,53,-46,63,-52,66,-63,62,-62,62,-56],
      [37,-63,47,-63,51,-65,55,-63,58,-56,61,-51,60,-50],
      [104,124,105,122,115,117,130,112,134,108],
      [89,-101,90,-111,86,-132],
      [-75,-67,-76,-66,-73,-69,-72,-73,-72,-79,-75,-85,-75,-96],
      [182,-143,181,-133,172,-132,170,-134,170,-144],
      [-54,143,-51,143,-50,141,-56,141,-63,145,-70,143,-75,143],
      [127,84,125,86,124,84,136,72,136,59],
      [-37,-5,-56,-6,-56,-10,-55,-11,-56,-13,-54,-15,-54,-13],
      [-41,102,-48,103,-58,101,-58,103,-53,106,-48,112],
      [135,30,135,27,137,25,150,20,162,13],
      [-182,-133,-179,-133,-179,-138,-180,-141,-179,-141,-175,-133,-180,-131,-183,-131],
      [-4,-116,-6,-117,-4,-115,1,-115,2,-117,15,-117,21,-119],
      [103,-36,111,-54,105,-64],
      [-194,-132,-195,-133,-195,-131,-190,-129,-185,-131,-185,-134,-188,-136,-189,-131,-193,-132],
      [-151,42,-146,48,-144,47,-144,45,-147,42,-146,28],
      [-108,91,-111,91,-111,90,-96,90,-96,94,-101,96],
      [-119,57,-122,58,-129,58,-136,56,-141,51,-143,47],
      [-9,-117,-10,-119,-8,-120,0,-122,-1,-124,-11,-124,-11,-119],
      [80,109,82,109,82,110,91,111,79,112,79,109],
      [37,54,39,54,40,53,41,42,42,39,42,28],
      [160,-70,162,-72,163,-77,167,-82,169,-88,171,-90,172,-90,172,-87,175,-85],
      [176,27,169,18,169,13,162,0],
      [-16,-173,-15,-172,-27,-190,-30,-199],
      [-72,130,-67,132,-53,134,-50,133,-45,129],
      [-169,-134,-165,-134,-164,-138,-171,-158],
      [4,-169,6,-169,-1,-179,-6,-186,-8,-193],
      [75,98,74,98,73,100,85,100,84,98,76,99],
      [-180,-134,-188,-138,-198,-148,-202,-156],
      [67,112,67,111,63,109,64,101,71,113],
      [-63,3,-61,3,-61,1,-58,-4,-45,-2,-46,2],
      [-138,51,-138,50,-141,46,-142,38,-138,36,-135,37,-133,39,-128,39],
      [89,104,88,106,76,105,77,103,79,105,87,105],
      [52,101,52,115,53,117,65,118],
      [-20,6,-44,6,-41,4],
      [-19,-35,-11,-35,-9,-37,8,-37],
    ],
  ].map(strokes => {
    const paths = strokes.map(stroke => Array.from({ length: stroke.length/2 }, (_, i) =>
      [stroke[2*i]/250, stroke[2*i+1]/250]));
    const draw = (_, t, energy) => {
      const fit = Math.min(1, aspectNow) * (0.9 + 0.065*energy);
      return paths.map(path => path.map(([x,y]) => [x*fit,y*fit]));
    };
    draw.strokeWidth = (i, hw) => Math.min(hw, i === 0 ? 0.005 : 0.0028);
    return draw;
  });
  // (Christmas's, more (2026-12-02; below): added at the end of SHAPES, named so in vizset.js VIZ_NAMES.shapes)
  const XMAS_FLOW = [xmasStocking, xmasWreath, xmasHolly, xmasMistletoe, gingerbreadMan, xmasSleigh, reindeerHead, xmasBell];
  // (the usual shapes added 2026-12-12, 281-385, so Flow has as many as G-Force; those that sit in the middle, the rest busy)
  const GF_MORE = [
    gfCubocta, gfMobius, gfHyperboloid, gfSaddle, gfDome, gfLadder, gfGolden, gfEuler, gfHilbert, gfDragon, gfPythagoras, gfCantor, gfPacking,
    gfHTree, gfVU, gfSkyline, gfTruchet, gfBulge, gfChevrons, gfPendWave, gfCradle, gfMetronome, gfCompass, gfFerris, gfLighthouse, gfSpeaker,
    gfFork, gfPiano, gfCassette, gfTurbine, gfZipper, gfBridge, gfWeb, gfMandala, gfNautilus, gfEpicycles, gfDoublePend, gfBalls, gfMagnet,
    gfChladni, gfContourMap, gfBarcode, gfCircuit, gfBalloons, gfPrimes, gfSpirolateral, gfReuleaux, gfPistons, gfAbacus, gfBlind, gfPie, gfDominoes,
    gfZen, gfChimes, gfMobile, gfBunting, gfCoaster, gfDandelion, gfVine, gfCell, gfTusi, gfShutter, gfBamboo, gfBubbleChamber, gfSheet, gfAttractor,
    gfBifurcation, gfLife, gfMystify, gfMaypole, gfAnemometer, gfPhasor, gfSprings, gfRope, gfKoch, gfStarTiles, gfGreekKey, gfFlipBoard, gfGalton,
    gfNetwork, gfLilyPads, gfScissors, gfConveyor, gfBlocks, gfKite, gfPulleys, gfPumpJack, gfInkBlot, gfScales, gfStringFigure, gfSprinkler,
    gfWaterJets, gfMusicBox, gfConics, gfBezier, gfScallops, gfLeaf, gfFocal, gfRubberBands, gfNeedles, gfSailboat, gfWindsock, gfPlates, gfBulb,
    gfSatellite
  ];
  const GF_MORE_MID = [
    gfCubocta, gfMobius, gfHyperboloid, gfSaddle, gfDome, gfGolden, gfEuler, gfCradle, gfMetronome, gfCompass, gfFerris, gfFork, gfCassette,
    gfTurbine, gfWeb, gfNautilus, gfEpicycles, gfDoublePend, gfMagnet, gfSpirolateral, gfPie, gfChimes, gfMobile, gfDandelion, gfCell, gfTusi,
    gfShutter, gfMaypole, gfAnemometer, gfScissors, gfBlocks, gfPumpJack, gfInkBlot, gfScales, gfStringFigure, gfSprinkler, gfMusicBox, gfConics,
    gfBezier, gfLeaf, gfRubberBands, gfSailboat, gfBulb, gfSatellite
  ];
  // ---- the abstract shapes (2026-12-20, the user: "flow has too many real world objects. It's supposed to be abstract -
  // motion based. Dig into the real g-force"). In G-Force a shape is nearly always just the sound itself, a line or a few,
  // bent round some simple path; the motion carries it off and that's the picture. So: 22 paths, each a few lines of 161
  // points shaken by the music (wv), with its own numbers each time it comes up (P, made anew once it's been away a while),
  // so a shape's seldom the same twice. All the same number of points, so one can melt into another (melted, below).
  // The sound: there's only how loud each of 64 bands is on every device, not the sound wave itself, so the line's made from
  // them: 22 waves, low notes long ripples and high ones fine, each as tall as its band, sliding along at its own pace
  const WN = 512, WAVES = 22, SINE = Float32Array.from({ length: 1024 }, (_, i) => Math.sin((i / 1024) * Math.PI * 2));
  const wave = new Float32Array(WN), wavePh = new Float32Array(WAVES), waveLv = new Float32Array(WAVES);
  const waveK = Array.from({ length: WAVES }, (_, i) => Math.round(1 + i * 1.05 + i * i * 0.055));   // (whole ripples round it, so a ring joins up)
  let waveAt = -1;
  function waveNow(lv, t, dt) {
    if (waveAt === t) return;
    waveAt = t;
    const up = 1 - Math.exp(-dt / 0.05), down = 1 - Math.exp(-dt / 0.16);   // (eased, so a kick lifts the line, not jolts it)
    wave.fill(0);
    for (let j = 0; j < WAVES; j++) {
      const L = lv[Math.min(63, Math.floor((j / WAVES) * 58))]; waveLv[j] += (L - waveLv[j]) * (L > waveLv[j] ? up : down);
      wavePh[j] = (wavePh[j] + dt * (j % 2 ? -1 : 1) * (0.11 + 0.05 * ((j * 7) % 5))) % 1;
      const a = Math.pow(waveLv[j], 1.35) * (j < 4 ? 0.5 : 0.36) / Math.pow(1 + j * 0.3, 0.55);
      if (a < 0.002) continue;
      const step = (waveK[j] * 1024) / WN, ph = (wavePh[j] + 1) * 1024 + j * 173;
      for (let i = 0; i < WN; i++) wave[i] += a * SINE[(ph + i * step) & 1023];
    }
  }
  const wv = (u, s = 0) => { let f = (u + s * 0.237) % 1; if (f < 0) f += 1; f *= WN; const i = Math.floor(f), g = f - i; return wave[i & 511] * (1 - g) + wave[(i + 1) & 511] * g; };
  const fr1 = (a, b) => a + Math.random() * (b - a), in1 = (a, b) => Math.floor(fr1(a, b + 1)), pm1 = () => (Math.random() < 0.5 ? -1 : 1);
  // lines: how many (or from P); gen: its numbers, the first 0..1; at(u 0..1 along, s which line, P, t, bass, R, n) -> [x, y]
  const form = (lines, gen, at) => {
    let P = null, seen = -1e9, born = 0;
    return (lv, t, e, bass) => {
      if (!P || t - seen > 12 || t < seen) { P = gen(); born = t; }
      seen = t;
      const n = typeof lines === "function" ? lines(P) : lines, R = Math.min(1, aspectNow), N = lite ? 120 : 240, out = [];   // (half the points on a weak device)
      for (let s = 0; s < n; s++) { const L = []; for (let i = 0; i <= N; i++) L.push(at(i / N, s, P, t - born + P[0] * 50, bass, R, n)); out.push(L); }
      return out;
    };
  };
  const spun = (x, y, a) => { const c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; };
  const T2 = Math.PI * 2, SPAN = 1.04;
  const LONG = () => Math.max(1, aspectNow), UPR = () => (aspectNow < 1 ? Math.PI / 2 : 0);   // (a line lengthways: across a wide screen, down an upright one)
  // (2026-12-22, for the shapes from 477 on) a point along a path of corners, each side the same share of u, with how far
  // along that side (f); and a point in space turned about the upright, tipped, and seen in a little perspective
  const path1 = (V, u) => { const g = u * (V.length - 1), i = Math.min(V.length - 2, Math.floor(g)), f = g - i, A = V[i], B = V[i + 1];
    return [A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f, A.length > 2 ? A[2] + (B[2] - A[2]) * f : 0, f]; };
  const see3 = (x, y, z, ay, ax) => { const cy = Math.cos(ay), sy = Math.sin(ay); [x, z] = [x * cy - z * sy, x * sy + z * cy];
    const cx = Math.cos(ax), sx = Math.sin(ax); [y, z] = [y * cx - z * sx, y * sx + z * cx]; const p = 1 / (1 + 0.2 * z); return [x * p, y * p]; };
  const FORMS = [
    // 386 horizon line: one to three across the whole screen
    form((P) => P[1], () => [Math.random(), in1(1, 3), fr1(0.05, 0.16)], (u, s, P, t, b, R, n) =>
      [(u * 2 - 1) * aspectNow * SPAN, 0.62 * wv(u, s) + (s - (n - 1) / 2) * P[2] + 0.08 * Math.sin(u * 4 + t * 0.4 + s)]),
    // falling line: from top to bottom
    form((P) => P[1], () => [Math.random(), in1(1, 3), fr1(0.1, 0.4)], (u, s, P, t, b, R, n) =>
      [0.62 * wv(u, s) + (s - (n - 1) / 2) * P[2] * aspectNow + 0.1 * Math.sin(u * 3 + t * 0.3 + s * 2), (1 - u * 2) * SPAN]),
    // turning line: through the middle, going round
    form(1, () => [Math.random(), pm1() * fr1(0.1, 0.35), fr1(0, 0.5)], (u, s, P, t) => {
      const x = (u * 2 - 1) * 1.15, k = 1 - Math.abs(u * 2 - 1) ** 4;
      return spun(x, 0.6 * wv(u) * k + P[2] * 0.3 * Math.sin(x * 2.5), t * P[1] + P[0] * 6); }),
    // halo: the sound round a ring
    form(1, () => [Math.random(), fr1(0.3, 0.5), pm1() * fr1(0.05, 0.25)], (u, s, P, t, b, R) => {
      const r = R * (P[1] + 0.07 * b + 0.42 * wv(u)), a = u * T2 + t * P[2]; return [r * Math.cos(a), r * Math.sin(a)]; }),
    // 390 twin halos: two, or three, circling each other
    form((P) => P[3], () => [Math.random(), fr1(0.14, 0.24), pm1() * fr1(0.15, 0.4), in1(2, 3), fr1(0.22, 0.4)], (u, s, P, t, b, R, n) => {
      const r = R * (P[1] + 0.05 * b + 0.3 * wv(u, s)), a = u * T2, c = t * P[2] + (s / n) * T2;
      return [r * Math.cos(a) + P[4] * Math.min(1.3, aspectNow) * Math.cos(c), r * Math.sin(a) + P[4] * Math.sin(c)]; }),
    // crossed lines: two or three through the middle, turning against one another
    form((P) => P[1], () => [Math.random(), in1(2, 3), fr1(0.06, 0.2)], (u, s, P, t, b, R, n) => {
      const x = (u * 2 - 1) * 1.1, k = 1 - Math.abs(u * 2 - 1) ** 4;
      return spun(x, 0.46 * wv(u, s) * k, (s / n) * Math.PI + t * P[2] * (s % 2 ? -1 : 1) + P[0] * 6); }),
    // ribbon: five lines side by side along a slow curve, crossing over
    form(5, () => [Math.random(), fr1(1.2, 2.6), fr1(0.06, 0.13), fr1(1.5, 4)], (u, s, P, t) => {
      const x = u * 2 - 1, w = Math.sin(x * P[3] + t * 0.5) * (s - 2) * P[2];
      return [x * aspectNow * SPAN, 0.4 * Math.sin(x * P[1] + t * 0.33) + w + 0.3 * wv(u, s * 0.12)]; }),
    // braid: three weaving in and out
    form(3, () => [Math.random(), fr1(3, 6), fr1(0.14, 0.26), pm1()], (u, s, P, t) => {
      const x = u * 2 - 1, y = P[2] * Math.sin(x * P[1] + t * 0.8 + s * 2.094) + 0.26 * wv(u, s);
      return P[3] > 0 ? [x * aspectNow * SPAN, y] : [y, x * SPAN]; }),
    // coil: a spiral out from the middle
    form((P) => P[3], () => [Math.random(), fr1(1.2, 3.2), pm1() * fr1(0.2, 0.5), in1(1, 2)], (u, s, P, t, b, R, n) => {
      const r = R * (0.03 + 0.85 * u) * (1 + 0.5 * wv(u, s)), a = u * T2 * P[1] * Math.sign(P[2]) + t * P[2] + (s / n) * T2;
      return [r * Math.cos(a), r * Math.sin(a)]; }),
    // 395 rosette: a ring of slow lobes
    form(1, () => [Math.random(), in1(2, 7), fr1(0.12, 0.24), pm1() * fr1(0.08, 0.25)], (u, s, P, t, b, R) => {
      const r = R * (0.4 + P[2] * (0.8 + 0.5 * b) * Math.cos(u * T2 * P[1] + t * 0.3) + 0.26 * wv(u)), a = u * T2 + t * P[3];
      return [r * Math.cos(a), r * Math.sin(a)]; }),
    // loops: a curve crossing itself, changing as it goes
    form(1, () => { const a = in1(1, 3); return [Math.random(), a, a + in1(1, 2), fr1(0.15, 0.4)]; }, (u, s, P, t) => {
      const a = u * T2, k = 0.16 * wv(u);
      return [(0.72 + k) * Math.min(1.35, aspectNow) * Math.sin(P[1] * a + t * P[3]), (0.66 + k) * Math.sin(P[2] * a + t * P[3] * 0.6)]; }),
    // curved arms: from the middle, bending as they turn
    form((P) => P[1], () => [Math.random(), in1(3, 6), pm1() * fr1(0.4, 1.8), pm1() * fr1(0.12, 0.35)], (u, s, P, t, b, R, n) => {
      const r = 0.04 + 1.05 * u, a = (s / n) * T2 + t * P[3] + P[2] * u * (0.8 + 0.2 * Math.sin(t * 0.3)), w = 0.34 * wv(u, s * 0.5) * Math.min(1, u * 3);
      return [r * Math.cos(a) - Math.sin(a) * w, r * Math.sin(a) + Math.cos(a) * w]; }),
    // broken rings: arcs at different distances, each its own way
    form((P) => P[1], () => [Math.random(), in1(3, 5), fr1(0.1, 0.4), fr1(0.4, 0.8)], (u, s, P, t, b, R, n) => {
      const r = R * (0.18 + 0.66 * (s / n) + 0.05 * b + 0.2 * wv(u, s) * Math.sin(u * Math.PI)), a = u * T2 * P[3] + t * P[2] * (s % 2 ? -1 : 1) * (1.3 - s * 0.15) + s * 2.4;
      return [r * Math.cos(a), r * Math.sin(a)]; }),
    // veil: six lines hanging together, rippling
    form(6, () => [Math.random(), fr1(0.03, 0.07), fr1(1.5, 3.5)], (u, s, P, t) => {
      const x = u * 2 - 1, k = s - 2.5;
      return [x * aspectNow * SPAN + 0.05 * k, 0.34 * Math.sin(x * P[2] + t * 0.45 + k * 0.22) + k * P[1] + 0.3 * wv(u, s * 0.06)]; }),
    // 400 fan of lines: spread from a point that moves about the edge
    form(5, () => [Math.random(), fr1(0.08, 0.2), fr1(0.14, 0.3)], (u, s, P, t) => {
      const c = t * P[1] + P[0] * 6, x0 = 0.95 * aspectNow * Math.cos(c), y0 = 0.95 * Math.sin(c);
      const a = Math.atan2(-y0, -x0) + (s - 2) * P[2] * (1 + 0.3 * Math.sin(t * 0.4)), r = u * 2.6, w = 0.36 * wv(u, s * 0.4) * Math.min(1, u * 3);
      return [x0 + r * Math.cos(a) - w * Math.sin(a), y0 + r * Math.sin(a) + w * Math.cos(a)]; }),
    // edge lines: along the top and bottom, or both sides, the middle left to the motion
    form(2, () => [Math.random(), pm1(), fr1(0.62, 0.86)], (u, s, P, t, b) => {
      const q = s ? 1 : -1, d = q * (P[2] - 0.1 * b) - q * 0.4 * Math.abs(wv(u, s)), x = (u * 2 - 1) * SPAN;
      return P[1] > 0 ? [x * aspectNow, d] : [d * aspectNow, x]; }),
    // spiked ring: the sound standing out of it
    form(1, () => [Math.random(), fr1(0.2, 0.4), pm1() * fr1(0.1, 0.3)], (u, s, P, t, b, R) => {
      const w = Math.abs(wv(u)), r = R * (P[1] + 0.06 * b + 1.1 * w * Math.sqrt(w + 0.04)), a = u * T2 + t * P[2];
      return [r * Math.cos(a), r * Math.sin(a)]; }),
    // wandering line: a long curve following itself about
    form((P) => P[4], () => [Math.random(), fr1(0.23, 0.5), fr1(0.3, 0.62), fr1(3, 7), in1(1, 2)], (u, s, P, t) => {
      const q = t * 0.9 - u * P[3] + s * 9, a = (z) => [0.9 * aspectNow * Math.sin(P[1] * z + P[0] * 6), 0.78 * Math.sin(P[2] * z + 1 + P[0] * 9)];
      const p = a(q), p2 = a(q + 0.05), dx = p2[0] - p[0], dy = p2[1] - p[1], l = Math.hypot(dx, dy) || 1, w = 0.3 * wv(u, s) * Math.sin(u * Math.PI);
      return [p[0] - (dy / l) * w, p[1] + (dx / l) * w]; }),
    // weave: a wheel's rim rolling inside a ring
    form(1, () => [Math.random(), in1(3, 7), fr1(0.3, 0.75), pm1() * fr1(0.06, 0.2)], (u, s, P, t, b, R) => {
      const a = u * T2, d = P[2] * (0.8 + 0.5 * Math.sin(t * 0.2)), k = (R * (0.76 + 0.05 * b)) / (1 + d) * (1 + 0.5 * wv(u));
      return spun(k * (Math.cos(a) + d * Math.cos(P[1] * a)), k * (Math.sin(a) - d * Math.sin(P[1] * a)), t * P[3]); }),
    // 405 loose knot: one line through space, turning
    form(1, () => [Math.random(), in1(2, 4), fr1(0.15, 0.35)], (u, s, P, t, b, R) => {
      const a = u * T2, p = P[1], q = p === 2 ? 3 : p === 3 ? 2 : 3, r = 0.44 + 0.2 * Math.cos(q * a) + 0.2 * wv(u);
      const [x1, z1] = spun(r * Math.cos(p * a), 0.24 * Math.sin(q * a), t * P[2]), [y1, z2] = spun(r * Math.sin(p * a), z1, t * P[2] * 0.7), f = (R * 3.24) / (2.4 + z2);
      return [x1 * f, y1 * f]; }),
    // twisted ribbon: four lines round a tube seen from the side
    form(4, () => [Math.random(), fr1(2.5, 6), fr1(0.16, 0.32), fr1(-0.6, 0.6)], (u, s, P, t) => {
      const x = u * 2 - 1, a = x * P[1] + t * 0.7 + s * 0.42, g = P[2] * (0.6 + 0.4 * Math.sin(x * 2 + t * 0.4));
      return spun(x * Math.max(1, aspectNow) * 1.15, g * Math.sin(a) + 0.28 * wv(u, s * 0.05), P[3] * 0.6); }),
    // facing lines: two, a mirror of each other, opening and closing
    form(2, () => [Math.random(), fr1(0.12, 0.34), pm1() * fr1(0.03, 0.12)], (u, s, P, t, b) => {
      const x = (u * 2 - 1) * Math.max(1, aspectNow) * 1.1, q = s ? 1 : -1;
      return spun(x, q * (P[1] * (1 + 0.5 * Math.sin(t * 0.35)) + 0.08 * b + 0.42 * wv(u)), t * P[2] + UPR()); }),   // (+UPR 2026-12-22: lengthways on an upright screen)
    // (408-427, 2026-12-21: more, after watching G-Force itself for half an hour, the user's "add as much variety as
    // possible": copies of one small shape each leaving its own trail, square and zigzag waves, frames, stars, rings turning
    // in space, arcs, columns, wings and the rest. Still just the sound bent round a path; StormAmp's own maths)
    // 408 ring of rings: small halos of the sound round a circle, all turning
    form((P) => P[1], () => [Math.random(), in1(5, 8), fr1(0.42, 0.58), pm1() * fr1(0.08, 0.22), fr1(0.1, 0.16)], (u, s, P, t, b, R, n) => {
      const c = (s / n) * T2 + t * P[3], w = aspectNow > 1 ? 1.2 : 1, r = R * P[4] * (1 + 0.08 * b + 0.9 * wv(u, s)), a = u * T2 - t * P[3] * 2;
      return [P[2] * R * w * Math.cos(c) + r * Math.cos(a), P[2] * R * Math.sin(c) + r * Math.sin(a)]; }),
    // spiral of rings: halos growing along a spiral out from the middle
    form(7, () => [Math.random(), fr1(0.9, 1.6), pm1() * fr1(0.1, 0.28)], (u, s, P, t, b, R, n) => {
      const f = (s + 0.6) / n, d = R * (0.1 + 0.72 * f), c = f * T2 * P[1] + t * P[2], r = R * (0.03 + 0.11 * f) * (1 + 0.06 * b + 0.8 * wv(u, s)), a = u * T2;
      return [d * Math.cos(c) + r * Math.cos(a), d * Math.sin(c) + r * Math.sin(a)]; }),
    // 410 rows of rings: spiked halos side by side in two rows, turning each its own way
    form((P) => P[1] * 2, () => [Math.random(), in1(2, 4), pm1() * fr1(0.15, 0.4), fr1(0.32, 0.46)], (u, s, P, t, b) => {
      const cols = P[1], col = s % cols, row = Math.floor(s / cols), up = aspectNow < 1, W = up ? 0.78 : aspectNow * 0.78, sz = Math.min(0.2, (W / cols) * 0.5, aspectNow * 0.3);
      const w = Math.abs(wv(u, s)), r = sz * (0.7 + 0.05 * b + 1.8 * w * Math.sqrt(w + 0.04)), a = u * T2 + t * P[2] * (s % 2 ? -1 : 1);
      const along = ((col + 0.5) / cols * 2 - 1) * W, across = (row ? -1 : 1) * (up ? aspectNow * 0.5 : P[3]);
      return [(up ? across : along) + r * Math.cos(a), (up ? along : across) + r * Math.sin(a)]; }),
    // square wave: the sound riding steps that slide along
    form((P) => P[1], () => [Math.random(), in1(1, 2), pm1() * fr1(0.2, 0.6), fr1(2, 5)], (u, s, P, t, b, R, n) => {
      const q = Math.tanh(9 * Math.sin(u * T2 * P[3] + t * P[2] + s * 1.7));
      return [(u * 2 - 1) * aspectNow * SPAN, (0.13 + 0.16 * b) * q + 0.24 * wv(u, s) + (s - (n - 1) / 2) * 0.5]; }),
    // zigzags: one sharp-cornered wave, or two mirrored into diamonds, a little tilted
    form((P) => P[1], () => [Math.random(), in1(1, 2), pm1() * fr1(0.15, 0.5), fr1(2.5, 6), fr1(-0.35, 0.35)], (u, s, P, t, b) => {
      const z = u * P[3] + t * P[2] * 0.3, tri = 2 * Math.abs(2 * (z - Math.floor(z + 0.5))) - 1, y = (0.16 + 0.12 * b) * tri + 0.26 * wv(u, s);
      return spun((u * 2 - 1) * LONG() * 1.15, s ? -y : y, P[4] + UPR()); }),
    // 413 shaking frame: the sound standing out round the edge of a box, or two, slowly turning
    form((P) => P[1], () => [Math.random(), in1(1, 2), pm1() * fr1(0.03, 0.12), fr1(0.8, 1.25)], (u, s, P, t, b, R) => {
      const k = s ? 0.55 : 1, H = 0.56 * k * (aspectNow < 1 ? 0.8 : 1), W = Math.min(aspectNow * 0.8 * k, H * P[3] * 1.3);
      const side = Math.min(3, Math.floor(u * 4)), f = u * 4 - side, C = [[-W, -H], [W, -H], [W, H], [-W, H], [-W, -H]], N = [[0, -1], [1, 0], [0, 1], [-1, 0]];
      const d = 0.06 * b + 0.34 * Math.abs(wv(u, s)), x = C[side][0] + (C[side + 1][0] - C[side][0]) * f, y = C[side][1] + (C[side + 1][1] - C[side][1]) * f;
      return spun(x + N[side][0] * d, y + N[side][1] * d, t * P[2] * (s ? -1.4 : 1)); }),
    // star outline: a five-, seven- or nine-pointed star drawn in one line, the sound on its edges
    form(1, () => [Math.random(), [5, 7, 9][in1(0, 2)], pm1() * fr1(0.06, 0.2)], (u, s, P, t, b, R) => {
      const n = P[1], g = u * n, i = Math.min(n - 1, Math.floor(g)), f = g - i, A = (j) => (j * 2 * 2 * Math.PI) / n - Math.PI / 2, r = R * (0.68 + 0.05 * b);
      const x = r * (Math.cos(A(i)) * (1 - f) + Math.cos(A(i + 1)) * f), y = r * (Math.sin(A(i)) * (1 - f) + Math.sin(A(i + 1)) * f), l = Math.hypot(x, y) || 1, w = 0.3 * wv(u);
      return spun(x + (x / l) * w, y + (y / l) * w, t * P[2]); }),
    // 415 gyroscope: two or three rings tipped in space, turning about each other
    form((P) => P[1], () => [Math.random(), in1(2, 3), fr1(0.2, 0.5) * pm1(), fr1(0.1, 0.35) * pm1(), fr1(0.5, 0.62)], (u, s, P, t, b, R, n) => {
      const a = u * T2, r = P[4] * (1 + 0.04 * b + 0.32 * wv(u, s)), x = r * Math.cos(a), y0 = r * Math.sin(a);
      const ta = (s / n) * Math.PI + t * P[2], [y, z] = spun(y0, 0, ta), tb = (s / n) * T2 * 0.5 + t * P[3], [x2, z2] = spun(x, z, tb), f = (R * 2.6) / (2.4 + z2);
      return [x2 * f, y * f]; }),
    // drifting arcs: pieces of big circles wandering about, each turning its own way
    form((P) => P[1], () => [Math.random(), in1(3, 5)], (u, s, P, t, b, R) => {
      const h = (k) => { const v = Math.sin(P[0] * 977 + s * 13.7 + k * 7.13) * 43758.5; return v - Math.floor(v); };
      const cx = 0.5 * aspectNow * Math.sin(t * (0.05 + 0.05 * h(1)) + h(2) * T2), cy = 0.4 * Math.sin(t * (0.04 + 0.05 * h(3)) + h(4) * T2);
      const rad = R * (0.35 + 0.45 * h(5)) * (1 + 0.15 * wv(u, s)), a = h(6) * T2 + t * (0.1 + 0.2 * h(7)) * (h(8) < 0.5 ? -1 : 1) + u * T2 * (0.3 + 0.35 * h(9));
      return [cx + rad * Math.cos(a), cy + rad * Math.sin(a)]; }),
    // twin columns: two upright lines, a mirror of each other, swaying
    form(2, () => [Math.random(), fr1(0.25, 0.6)], (u, s, P, t, b) => {
      const q = s ? 1 : -1, y = (u * 2 - 1) * SPAN;
      return [q * (P[1] * aspectNow + 0.05 * b + 0.3 * wv(u) + 0.06 * Math.sin(u * 3 + t * 0.4)), y]; }),
    // 418 wings: jagged lines out both ways from the middle, a mirror of each other, beating slowly
    form((P) => P[1], () => [Math.random(), in1(2, 4), fr1(0.15, 0.35)], (u, s, P, t, b, R, n) => {
      const x = (u * 2 - 1) * LONG() * 1.05, m = Math.abs(u * 2 - 1), v = wv(m * 0.5, s), j = Math.sign(v) * Math.pow(Math.abs(v), 0.6);
      const a = (s - (n - 1) / 2) * P[2] * (1 + 0.35 * Math.sin(t * 0.6)), up = Math.abs(x) * Math.tan(a);
      return spun(x, up + 0.42 * j * Math.min(1, m * 4), UPR()); }),
    // helix: two strands round each other in space, the whole turning
    form(2, () => [Math.random(), fr1(4, 8), pm1() * fr1(0.6, 1.4), fr1(-0.7, 0.7), pm1() * fr1(0.03, 0.1)], (u, s, P, t, b, R) => {
      const z = (u * 2 - 1) * 1.25, r = 0.26 * (1 + 0.05 * b + 0.55 * wv(u, s)), a = z * P[1] + t * P[2] + s * Math.PI;
      const [x, d] = spun(z, r * Math.sin(a), P[3] + 0.25 * Math.sin(t * 0.2)), f = 2.6 / (2.6 + d), [X, Y] = spun(x * f * LONG() * 0.9, r * Math.cos(a) * f, t * P[4] + UPR());
      return [X, Y]; }),
    // 420 petal burst: many petals through the middle, each as long as its part of the music
    form(1, () => [Math.random(), 2 * in1(4, 8), pm1() * fr1(0.05, 0.18)], (u, s, P, t, b, R) => {
      const a = u * T2, r = R * (0.05 + (0.55 + 0.08 * b + 0.75 * wv(u)) * Math.abs(Math.cos(P[1] * a * 0.5)));
      return spun(r * Math.cos(a), r * Math.sin(a), t * P[2]); }),
    // beaded rings: rings of small loops, tipped in space and turning
    form((P) => P[1], () => [Math.random(), in1(1, 3), fr1(0.2, 0.5) * pm1(), fr1(0.1, 0.3) * pm1()], (u, s, P, t, b, R, n) => {
      const a = u * T2, e = 0.03 * (1 + 0.05 * b + 1.6 * Math.abs(wv(u, s))), r = 0.56 - s * 0.12;
      const x = r * Math.cos(a) + e * Math.cos(a * 20), y0 = r * Math.sin(a) + e * Math.sin(a * 20);
      const [y, z] = spun(y0, 0, 1 + (s / n) * 1.2 + t * P[2]), [x2, z2] = spun(x, z, t * P[3] + s), f = (R * 2.6) / (2.4 + z2);
      return [x2 * f, y * f]; }),
    // nested diamonds: three squares on their points, turning against each other
    form(3, () => [Math.random(), fr1(0.06, 0.2)], (u, s, P, t, b, R) => {
      const g = u * 4, i = Math.min(3, Math.floor(g)), f = g - i, A = (j) => (j * Math.PI) / 2, r = R * (0.28 + 0.24 * s) * (1 + 0.04 * b);
      const x = r * (Math.cos(A(i)) * (1 - f) + Math.cos(A(i + 1)) * f), y = r * (Math.sin(A(i)) * (1 - f) + Math.sin(A(i + 1)) * f), l = Math.hypot(x, y) || 1, w = 0.2 * wv(u, s);
      return spun(x + (x / l) * w, y + (y / l) * w, t * P[1] * (s % 2 ? -1 : 1)); }),
    // 423 lattice: three lines across and three down, each shaken by its own part of the music
    form(6, () => [Math.random(), fr1(0.3, 0.46), pm1() * fr1(0.01, 0.05)], (u, s, P, t) => {
      const along = (u * 2 - 1) * 1.3, k = (s % 3) - 1, w = 0.2 * wv(u, s) + 0.04 * Math.sin(u * 5 + t * 0.5 + s);
      return s < 3 ? spun(along * Math.max(1, aspectNow), k * P[1] + w, t * P[2]) : spun(k * P[1] * Math.max(0.7, aspectNow) + w, along, t * P[2]); }),
    // jagged line: sharp spikes and a fine crackle, slowly tilting across
    form((P) => P[1], () => [Math.random(), in1(1, 2), fr1(-0.6, 0.6), pm1() * fr1(0.03, 0.1)], (u, s, P, t, b, R, n) => {
      const v = wv(u, s), y = 0.5 * Math.sign(v) * Math.sqrt(Math.abs(v)) * Math.min(1, 0.4 + Math.abs(v) * 3) + 0.08 * wv((u * 5) % 1, s + 3) + (s - (n - 1) / 2) * 0.4;
      return spun((u * 2 - 1) * LONG() * 1.15, y, P[2] + t * P[3] + UPR()); }),
    // 425 wipers: lines swinging from the bottom edge, or the top, side to side
    form(3, () => [Math.random(), fr1(0.4, 0.9), fr1(0.25, 0.6), pm1()], (u, s, P, t) => {
      const y0 = -1.05 * P[3], a = Math.PI / 2 * P[3] + P[1] * Math.sin(t * P[2] + s * 0.4), r = u * 2.05, w = 0.3 * wv(u, s) * Math.min(1, u * 3);
      return [r * Math.cos(a) - w * Math.sin(a), y0 + r * Math.sin(a) + w * Math.cos(a)]; }),
    // hourglass: four lines from the top edge to the bottom, crossing in the middle
    form(4, () => [Math.random(), fr1(0.18, 0.34)], (u, s, P, t) => {
      const x0 = (s - 1.5) * P[1] * Math.max(0.6, aspectNow) * (1 + 0.3 * Math.sin(t * 0.4 + s)), x = x0 * (1 - 2 * u), y = (1 - 2 * u) * SPAN;
      return [x + 0.26 * wv(u, s) * Math.sin(u * Math.PI), y]; }),
    // 427 ripple line: the sound running out both ways from the middle, a mirror of itself
    form((P) => P[1], () => [Math.random(), in1(1, 3), fr1(0.16, 0.3), pm1()], (u, s, P, t, b, R, n) => {
      const m = Math.abs(u * 2 - 1), y = 0.6 * wv(m * 0.5, s) * (0.4 + 0.6 * m) + (s - (n - 1) / 2) * P[2], x = (u * 2 - 1) * SPAN;
      return P[3] > 0 ? [x * aspectNow, y] : [y * aspectNow, x]; }),
    // (428-431, 2026-12-21: G-Force's bead rows and mirrored shapes, the user's "add the mirrored looks and bead rows too")
    // 428 bead rows: rows of small loops across the screen, a mirror of each other above and below
    form((P) => P[1] * 2, () => [Math.random(), in1(1, 2), fr1(0.25, 0.55), fr1(0.15, 0.4) * pm1()], (u, s, P, t, b, R, n) => {
      const row = Math.floor(s / 2), q = s % 2 ? -1 : 1, x = (u * 2 - 1) * aspectNow * SPAN, a = u * T2 * Math.round(14 * aspectNow + 4) + t * P[3] * 6;
      const e = 0.04 * (1 + 0.05 * b + 1.8 * Math.abs(wv(u, row))), y = (P[2] / (row + 1)) + 0.18 * wv(u, row + 2) + 0.05 * Math.sin(u * 4 + t * 0.4);
      return [x + e * Math.cos(a), q * y + e * Math.sin(a)]; }),
    // bead spiral: a string of small loops winding out from the middle
    form(1, () => [Math.random(), fr1(2, 3.5), pm1() * fr1(0.1, 0.3)], (u, s, P, t, b, R) => {
      const r = R * (0.06 + 0.78 * u), a = u * T2 * P[1] + t * P[2], e = 0.022 * (1 + 0.05 * b + 1.6 * Math.abs(wv(u))) * (0.5 + u), w = u * T2 * 40;
      return [r * Math.cos(a) + e * Math.cos(w), r * Math.sin(a) + e * Math.sin(w)]; }),
    // 430 four-way arcs: one jagged arc of the sound, mirrored into all four corners
    form(4, () => [Math.random(), fr1(0.35, 0.7), fr1(0.5, 1.1), fr1(0.1, 0.35)], (u, s, P, t, b, R) => {
      const a = P[3] + u * P[2] + 0.2 * Math.sin(t * 0.3), v = wv(u), r = R * (P[1] + 0.05 * b) + 0.3 * Math.sign(v) * Math.pow(Math.abs(v), 0.7);
      return [(s % 2 ? -1 : 1) * r * Math.cos(a) * (aspectNow > 1 ? 1.25 : 1), (s < 2 ? 1 : -1) * r * Math.sin(a)]; }),
    // mirrored loops: one looping curve, reflected into all four quarters
    form(4, () => [Math.random(), in1(2, 4), fr1(0.2, 0.45)], (u, s, P, t, b, R) => {
      const a = u * Math.PI, k = 1 + 0.25 * wv(u), x = 0.5 * R * k * (1 + Math.cos(P[1] * a + t * P[2])) * (aspectNow > 1 ? 1.3 : 1), y = 0.45 * k * Math.sin(a) * (0.6 + 0.4 * Math.sin((P[1] + 1) * a - t * P[2] * 0.7));
      return [(s % 2 ? -1 : 1) * (0.02 + x), (s < 2 ? 1 : -1) * Math.abs(y)]; }),
    // (432-438, 2026-12-21: more from a second hour of watching G-Force, the user's "keep watching g-force and add more")
    // 432 funnel coil: a coil narrowing to a point, seen from a slant, turning
    form(1, () => [Math.random(), fr1(7, 11), pm1() * fr1(0.4, 0.9), pm1()], (u, s, P, t, b, R) => {
      const r = R * (0.06 + 0.6 * u) * (1 + 0.04 * b + 0.45 * wv(u)), a = u * T2 * P[1] + t * P[2];
      return spun(r * Math.cos(a) * (aspectNow > 1 ? 1.2 : 1), P[3] * ((u * 2 - 1) * 0.72 + r * Math.sin(a) * 0.28), 0); }),
    // four circles: overlapping in the middle like a four-leaf knot, turning, each swelling with its part of the music
    form(4, () => [Math.random(), pm1() * fr1(0.08, 0.25), fr1(0.18, 0.26)], (u, s, P, t, b, R) => {
      const c = s * Math.PI / 2 + t * P[1], d = R * P[2], r = R * (0.22 + 0.03 * b) + 0.14 * wv(u, s), a = u * T2;
      return [d * Math.cos(c) + r * Math.cos(a), d * Math.sin(c) + r * Math.sin(a)]; }),
    // 434 bow ties: two crossed four-sided loops, one each side, a mirror of each other, their edges shaking
    form(2, () => [Math.random(), fr1(0.22, 0.36), fr1(0.18, 0.32), fr1(0.2, 0.5)], (u, s, P, t, b, R) => {
      const C = [[-1, -1], [1, 1], [1, -1], [-1, 1]], g = u * 4, i = Math.min(3, Math.floor(g)), f = g - i, A = C[i], B = C[(i + 1) % 4];
      const big = aspectNow > 1 ? 1.5 : 1, w = big * P[1] * (1 + 0.15 * Math.sin(t * P[3])), h = big * P[2] * (1 + 0.04 * b), x = w * (A[0] + (B[0] - A[0]) * f), y = h * (A[1] + (B[1] - A[1]) * f), k = 0.09 * wv(u, s) * Math.sin(f * Math.PI);
      const q = s ? 1 : -1, cx = aspectNow > 1 ? q * 0.36 * aspectNow : 0, cy = aspectNow > 1 ? 0 : q * 0.48;
      return [cx + q * x, cy + y + k]; }),
    // trefoil weave: a three-lobed knot and a smaller one turning the other way inside it
    form(2, () => [Math.random(), pm1() * fr1(0.08, 0.2)], (u, s, P, t, b, R) => {
      const a = u * T2, k = s ? 0.45 : 1, m = R * 0.19 * k * (1 + 0.04 * b + 0.35 * wv(u, s)), x = Math.sin(a) + 2 * Math.sin(2 * a), y = Math.cos(a) - 2 * Math.cos(2 * a);
      return spun(m * x, m * y, t * P[1] * (s ? -1.6 : 1)); }),
    // 436 capsule wave: a long rounded outline with the sound running inside it
    form(2, () => [Math.random(), fr1(0.6, 0.85), fr1(0.14, 0.22), fr1(-0.25, 0.25)], (u, s, P, t, b, R) => {
      const L = P[1] * LONG(), h = P[2] * (1 + 0.04 * b);
      let x, y;
      if (s) { x = (u * 2 - 1) * (L + h * 0.6); y = h * 0.8 * wv(u, 1); }
      else { const per = 4 * L + 2 * Math.PI * h, d = u * per;
        if (d < 2 * L) { x = -L + d; y = h; } else if (d < 2 * L + Math.PI * h) { const a = Math.PI / 2 - (d - 2 * L) / h; x = L + h * Math.cos(a); y = h * Math.sin(a); }
        else if (d < 4 * L + Math.PI * h) { x = L - (d - 2 * L - Math.PI * h); y = -h; } else { const a = -Math.PI / 2 - (d - 4 * L - Math.PI * h) / h; x = -L + h * Math.cos(a); y = h * Math.sin(a); } }
      return spun(x, y, P[3] + 0.1 * Math.sin(t * 0.2) + UPR()); }),
    // crescents: three thin moons round the middle, turning, thicker where the music is
    form(3, () => [Math.random(), pm1() * fr1(0.1, 0.3), fr1(0.18, 0.26)], (u, s, P, t, b, R) => {
      const dir = s * T2 / 3 + t * P[1], c = R * 0.38, r = R * P[2], th = 0.32 + 0.4 * Math.abs(wv(0.5, s)), g = u < 0.5 ? u * 2 : 2 - u * 2, a = dir + (g * 2 - 1) * 2.2;
      const cx = c * Math.cos(dir), cy = c * Math.sin(dir), rr = u < 0.5 ? r : r * (1 - th * Math.sin(g * Math.PI)), o = u < 0.5 ? 0 : r * th * 0.6;
      return [cx + o * Math.cos(dir) + rr * Math.cos(a), cy + o * Math.sin(dir) + rr * Math.sin(a)]; }),
    // 438 split ring: a ring cut across, its halves sliding apart along the cut and back, the cut a line of the sound
    form(3, () => [Math.random(), fr1(0, Math.PI), pm1() * fr1(0.04, 0.12), fr1(0.3, 0.6)], (u, s, P, t, b, R) => {
      const c = P[1] + t * P[2], ca = Math.cos(c), sa = Math.sin(c), d = 0.03 + 0.09 * (0.5 + 0.5 * Math.sin(t * P[3]));
      if (s === 2) { const l = (u * 2 - 1) * 1.15 * LONG(), w = 0.16 * wv(u, 2); return [l * ca - w * sa, l * sa + w * ca]; }
      const r = R * (0.42 + 0.03 * b) + 0.06 * wv(u, s), a = c + (s ? Math.PI : 0) + u * Math.PI, q = s ? -d : d;
      return [r * Math.cos(a) + q * ca, r * Math.sin(a) + q * sa]; }),
    // (439-447, 2026-12-21: from the second hour of G-Force, the user's "keep watching g-force and add more" again)
    // 439 hex ring: a hexagon with six round it, turning, each one swelling with its part of the music
    form(7, () => [Math.random(), pm1() * fr1(0.06, 0.18), pm1() * fr1(0.1, 0.3)], (u, s, P, t, b, R) => {
      const c = (s - 1) * Math.PI / 3 + t * P[1], D = s ? R * 0.42 * (aspectNow > 1 ? 1.15 : 1) : 0, g = u * 6, i = Math.min(5, Math.floor(g)), f = g - i, h = R * (0.125 + 0.012 * b) * (1 + 0.35 * wv(0.5, s));
      const A = (j) => j * Math.PI / 3 + t * P[2], x = h * (Math.cos(A(i)) * (1 - f) + Math.cos(A(i + 1)) * f), y = h * (Math.sin(A(i)) * (1 - f) + Math.sin(A(i + 1)) * f);
      return [D * Math.cos(c) + x, D * Math.sin(c) + y]; }),
    // ring stack: flat rings stacked into a barrel, tipped a little and turning
    form(7, () => [Math.random(), fr1(0.18, 0.3), pm1() * fr1(0.2, 0.5), fr1(-0.25, 0.25)], (u, s, P, t, b, R) => {
      const y = (s / 6 * 2 - 1) * 0.55, r = R * 0.5 * Math.sqrt(1 - (y / 0.78) ** 2) * (1 + 0.04 * b + 0.3 * wv(u, s)), a = u * T2 + t * P[2];
      return spun(r * Math.cos(a) * (aspectNow > 1 ? 1.25 : 1), y + r * P[1] * Math.sin(a), P[3] + 0.1 * Math.sin(t * 0.2)); }),
    // 441 teardrop: a drop, and a smaller one inside it, swaying, their outlines shaking with the music
    form(2, () => [Math.random(), fr1(0.3, 0.7)], (u, s, P, t, b, R) => {
      const a = u * T2, k = (s ? 0.55 : 1) * R * 0.62 * (1 + 0.04 * b), w = 1 + 0.18 * wv(u, s), x = Math.sin(a) * Math.sin(a / 2) * 0.8 * w, y = Math.cos(a) * w;
      return spun(k * x, k * (y - 0.15), 0.25 * Math.sin(t * P[1])); }),
    // diamond in a ring: a square on its point, turning inside a ring of the sound
    form(2, () => [Math.random(), pm1() * fr1(0.1, 0.3)], (u, s, P, t, b, R) => {
      if (!s) { const r = R * (0.5 + 0.03 * b) + 0.1 * wv(u), a = u * T2; return [r * Math.cos(a), r * Math.sin(a)]; }
      const g = u * 4, i = Math.min(3, Math.floor(g)), f = g - i, A = (j) => j * Math.PI / 2 + t * P[1], h = R * 0.47 * (1 + 0.05 * wv(0.5, 1));
      return [h * (Math.cos(A(i)) * (1 - f) + Math.cos(A(i + 1)) * f), h * (Math.sin(A(i)) * (1 - f) + Math.sin(A(i + 1)) * f)]; }),
    // 443 slashes: four parallel cuts across a round space, slowly turning, each a line of the sound
    form(4, () => [Math.random(), fr1(0, Math.PI), pm1() * fr1(0.03, 0.1)], (u, s, P, t, b, R) => {
      const c = P[1] + t * P[2], r = R * 0.62, d = (s - 1.5) * r * 0.42, l = Math.sqrt(Math.max(0, r * r - d * d)) * (u * 2 - 1) * (1 + 0.04 * b), w = 0.1 * wv(u, s) * Math.sin(u * Math.PI);
      return [l * Math.cos(c) - (d + w) * Math.sin(c), l * Math.sin(c) + (d + w) * Math.cos(c)]; }),
    // streamers: long wavy lines across, curling into small loops where the music is
    form(3, () => [Math.random(), fr1(2, 4), fr1(0.2, 0.5) * pm1(), fr1(0.25, 0.4)], (u, s, P, t, b, R) => {
      const x = (u * 2 - 1) * 1.1 * LONG(), y = (s - 1) * P[3] + 0.14 * Math.sin(u * T2 * P[1] + t * P[2] + s * 2), e = 0.06 * Math.abs(wv(u, s)) * (1 + 0.05 * b), w = u * T2 * 18 + t * 2;
      return spun(x + e * Math.cos(w), y + e * Math.sin(w), UPR()); }),
    // 445 pinched frame: a long frame whose sides are pulled in by the music, a mirror of itself
    form(1, () => [Math.random(), fr1(0.55, 0.75), fr1(0.38, 0.5)], (u, s, P, t, b, R) => {
      const C = [[-1, -1], [1, -1], [1, 1], [-1, 1]], g = u * 4, i = Math.min(3, Math.floor(g)), f = g - i, A = C[i], B = C[(i + 1) % 4], W = P[1] * LONG(), H = P[2] * (1 + 0.03 * b);
      const k = (0.12 + 0.35 * Math.abs(wv(Math.abs(f * 2 - 1) * 0.5, i % 2))) * Math.sin(f * Math.PI), x = A[0] + (B[0] - A[0]) * f, y = A[1] + (B[1] - A[1]) * f;
      return spun(W * x * (1 - (i % 2 ? k : 0)), H * y * (1 - (i % 2 ? 0 : k)), UPR()); }),
    // horizon rays: a horizon line of the sound, and rays fanning up from below it, each as long as its part of the music
    form(8, () => [Math.random(), fr1(-0.35, -0.1), fr1(0.2, 0.5)], (u, s, P, t, b, R) => {
      if (!s) return [(u * 2 - 1) * 1.1 * LONG(), P[1] + 0.12 * wv(u, 0)];
      const a = Math.PI * (0.15 + 0.7 * (s - 1) / 6) + 0.08 * Math.sin(t * P[2] + s), L = (0.6 + 0.32 * Math.abs(wv(0.5, s)) + 0.05 * b) * u * 1.4;
      return [L * Math.cos(a) * LONG(), P[1] - 0.05 + L * Math.sin(a)]; }),
    // 447 bubble trail: a string of circles, each smaller than the last, swinging round
    form(5, () => [Math.random(), pm1() * fr1(0.1, 0.25), fr1(0.3, 0.6)], (u, s, P, t, b, R) => {
      const q = 0.62, r0 = R * 0.3, r = (k) => r0 * q ** k, sum = (k) => { let x = 0; for (let j = 0; j < k; j++) x += r(j) + r(j + 1); return x; }, mid = sum(4) / 2;
      const c = t * P[1], bend = 0.35 * Math.sin(t * P[2]), along = sum(s) - mid, cx = along * Math.cos(c + bend * along), cy = along * Math.sin(c + bend * along);
      const rr = r(s) * (1 + 0.04 * b + 0.22 * wv(u, s)), a = u * T2;
      return [cx + rr * Math.cos(a), cy + rr * Math.sin(a)]; }),
    // (448-454, 2026-12-21: from a third hour of G-Force, the user's "keep watching g-force and add more")
    // 448 zigzag cross: two long zigzags crossing, slowly turning, their teeth growing with the music
    form(2, () => [Math.random(), fr1(0.45, 0.8), pm1() * fr1(0.03, 0.08), in1(24, 40)], (u, s, P, t, b, R) => {
      const l = (u * 2 - 1) * 1.15 * LONG(), z = (2 / Math.PI) * Math.asin(Math.sin(u * T2 * P[3])), w = 0.05 * (1 + 0.05 * b + 2.2 * Math.abs(wv(u, s))) * z;
      const a = (s ? 1 : -1) * P[1] + t * P[2], ca = Math.cos(a), sa = Math.sin(a);
      return [l * ca - w * sa, l * sa + w * ca]; }),
    // ring of five: a ring, a five-pointed star inside it, and a small circle at each point, swelling with the music
    form(7, () => [Math.random(), pm1() * fr1(0.06, 0.16)], (u, s, P, t, b, R) => {
      const c = t * P[1], r = R * (0.55 + 0.02 * b);
      if (s === 0) { const a = u * T2, q = r + 0.06 * wv(u, 0); return [q * Math.cos(a), q * Math.sin(a)]; }
      const pt = (j) => { const a = c + Math.PI / 2 + j * T2 / 5; return [0.62 * r * Math.cos(a), 0.62 * r * Math.sin(a)]; };
      if (s === 1) { const g = u * 5, i = Math.min(4, Math.floor(g)), f = g - i, A = pt(i * 2), B = pt(i * 2 + 2); return [A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f]; }
      const [x, y] = pt(s - 2), k = R * 0.1 * (1 + 0.5 * Math.abs(wv(0.5, s))), a = u * T2;
      return [x + k * Math.cos(a), y + k * Math.sin(a)]; }),
    // 450 wave chain: two waves across, in opposite step, making a chain of eyes that breathe with the music
    form(2, () => [Math.random(), in1(3, 6), pm1() * fr1(0.2, 0.5), fr1(-0.2, 0.2)], (u, s, P, t, b, R) => {
      const x = (u * 2 - 1) * 1.1 * LONG(), h = 0.22 + 0.04 * b + 0.18 * Math.abs(wv(u, 0)), y = (s ? -1 : 1) * h * Math.sin(u * Math.PI * P[1] * Math.max(1, aspectNow) + t * P[2]);
      return spun(x, y, P[3] + UPR()); }),
    // hooks: two arcs facing each other, each curling in at its end, turning round the middle
    form(2, () => [Math.random(), pm1() * fr1(0.12, 0.3)], (u, s, P, t, b, R) => {
      const a = u * 4.6, curl = Math.max(0, (a - 3.2) / 1.4), r = R * (0.42 + 0.02 * b) * (1 - 0.6 * curl * curl) + 0.05 * wv(u, s), c = t * P[1] + (s ? Math.PI : 0);
      return [0.12 * Math.cos(c) + r * Math.cos(a + c), 0.12 * Math.sin(c) + r * Math.sin(a + c)]; }),
    // 452 triangle fan: four thin triangles meeting at the middle, their outer edges the sound
    form(1, () => [Math.random(), pm1() * fr1(0.05, 0.15), fr1(0.25, 0.45)], (u, s, P, t, b, R) => {
      const g = u * 4, i = Math.min(3, Math.floor(g)), f = g - i, c = i * Math.PI / 2 + t * P[1], L = R * 0.85 * (1 + 0.04 * b), h = P[2];
      const A = [L * Math.cos(c - h), L * Math.sin(c - h)], B = [L * Math.cos(c + h), L * Math.sin(c + h)];
      if (f < 1 / 3) { const k = f * 3; return [A[0] * k, A[1] * k]; }
      if (f < 2 / 3) { const k = f * 3 - 1, w = 0.12 * wv(k, i % 2) * Math.sin(k * Math.PI), nx = Math.cos(c), ny = Math.sin(c); return [A[0] + (B[0] - A[0]) * k + w * nx, A[1] + (B[1] - A[1]) * k + w * ny]; }
      const k = 3 - f * 3; return [B[0] * k, B[1] * k]; }),
    // twin boxes: two boxes, one each side, drawn as a front and a back joined, tipping, their edges shaking
    form(4, () => [Math.random(), fr1(0.2, 0.3), fr1(0.25, 0.5)], (u, s, P, t, b, R) => {
      const side = s < 2 ? -1 : 1, back = s % 2, C = [[-1, -1], [1, -1], [1, 1], [-1, 1]], g = u * 4, i = Math.min(3, Math.floor(g)), f = g - i, A = C[i], B = C[(i + 1) % 4];
      const w = P[1] * (aspectNow > 1 ? 1.3 : 0.9), h = P[1] * 0.6, k = 0.05 * wv(u, s) * Math.sin(f * Math.PI), tip = 0.3 * Math.sin(t * P[2]) * side;
      let x = w * (A[0] + (B[0] - A[0]) * f), y = h * (A[1] + (B[1] - A[1]) * f) + k;
      if (back) { x += 0.12 * side; y += 0.1; }
      const [X, Y] = spun(x, y, tip + 0.35 * side), cx = aspectNow > 1 ? side * 0.4 * aspectNow : 0, cy = aspectNow > 1 ? 0 : side * 0.45;
      return [cx + X, cy + Y]; }),
    // 454 target spots: five little spirals drifting about, each as big as its part of the music
    form(5, () => [Math.random(), fr1(0.05, 0.12), fr1(0.04, 0.1)], (u, s, P, t, b, R) => {
      const cx = 0.7 * aspectNow * Math.sin(t * P[1] * (1 + s * 0.3) + s * 1.7), cy = 0.55 * Math.sin(t * P[2] * (1 + s * 0.2) + s * 2.3 + 1);
      const k = Math.max(0.6, R) * (0.11 + 0.12 * Math.abs(wv(0.5, s)) + 0.01 * b), a = u * T2 * 3, r = k * (0.15 + 0.85 * u);
      return [cx + r * Math.cos(a + t), cy + r * Math.sin(a + t)]; }),
    // (455-466, 2026-12-21: from a fourth hour of G-Force, the user's "keep watching g-force and add more")
    // 455 three spirals: three spirals joined at the middle, turning, their coils breathing with the music
    form(3, () => [Math.random(), pm1() * fr1(0.1, 0.25), fr1(1.4, 2.1)], (u, s, P, t, b, R) => {
      const a = s * T2 / 3 + t * P[1], d = R * (0.4 + 0.015 * b), cx = d * Math.cos(a), cy = d * Math.sin(a);
      const g = a + Math.PI - u * T2 * P[2], r = d * (1 - 0.88 * u) * (1 + 0.12 * wv(u, s));
      return [cx + r * Math.cos(g), cy + r * Math.sin(g)]; }),
    // gear: a toothed wheel turning one way and a small hub the other, the teeth as tall as the music
    form(2, () => [Math.random(), in1(9, 16), pm1() * fr1(0.1, 0.3)], (u, s, P, t, b, R) => {
      const a = u * T2, c = t * P[2] * (s ? -1.6 : 1);
      if (s === 1) { const q = R * (0.22 + 0.06 * Math.abs(wv(u, 1))); return [q * Math.cos(a + c), q * Math.sin(a + c)]; }
      const sq = Math.max(-1, Math.min(1, 3 * Math.sin(P[1] * a))), r = R * (0.6 + 0.015 * b) * (1 + (0.09 + 0.12 * Math.abs(wv(u, 0))) * sq);
      return [r * Math.cos(a + c), r * Math.sin(a + c)]; }),
    // 457 blade ring: a ring of curved blades reaching in from the edge, each as long as its part of the music
    form(1, () => [Math.random(), in1(12, 18), pm1() * fr1(0.1, 0.25), pm1() * fr1(0.5, 0.9)], (u, s, P, t, b, R) => {
      const g = u * P[1], i = Math.min(P[1] - 1, Math.floor(g)), f = g - i, k = f < 0.5 ? f * 2 : 2 - f * 2;
      const L = 0.3 + 0.35 * Math.abs(wv(i / P[1], 0)), r = R * (0.8 + 0.01 * b) * (1 - L * k), a = i * T2 / P[1] + t * P[2] + P[3] * k * L;
      return [r * Math.cos(a), r * Math.sin(a)]; }),
    // double spiral: two spirals wound into each other, turning, their arms swelling with the music
    form(2, () => [Math.random(), fr1(2.2, 3.4), pm1() * fr1(0.15, 0.4)], (u, s, P, t, b, R) => {
      const r = R * 0.9 * u * (1 + 0.01 * b + 0.12 * wv(u, s)), a = u * T2 * P[1] + s * Math.PI + t * P[2];
      return [r * Math.cos(a), r * Math.sin(a)]; }),
    // 459 field lines: loops out from a middle point and back, like a magnet's, swelling with the music
    form(6, () => [Math.random(), pm1() * fr1(0.03, 0.08)], (u, s, P, t, b, R) => {
      const side = s < 3 ? 1 : -1, L = (0.35 + 0.3 * (s % 3)) * (1 + 0.02 * b + 0.1 * Math.abs(wv(0.5, s))), ph = u * Math.PI, r = L * Math.sin(ph) ** 2;
      const x = side * r * Math.sin(ph) * Math.max(R, 0.9 * LONG()), y = r * Math.cos(ph) * (aspectNow < 1 ? 0.85 : 1.2) + 0.03 * wv(u, s);
      return spun(x, y, 0.25 * Math.sin(t * P[1] * 3) + UPR()); }),
    // ringed planet: a circle with three tilted rings round it, rocking, the rings swelling with the music
    form(4, () => [Math.random(), fr1(-0.5, 0.5), fr1(0.1, 0.25)], (u, s, P, t, b, R) => {
      const pr = Math.max(0.6, R) * 0.3 * (1 + 0.015 * b), a = u * T2;
      if (!s) { const q = pr * (1 + 0.05 * wv(u, 0)); return [q * Math.cos(a), q * Math.sin(a)]; }
      const q = pr * (1.3 + 0.25 * s) * (1 + 0.06 * Math.abs(wv(u, s))) * Math.max(1, 0.8 * LONG()), fl = 0.2 + 0.12 * Math.sin(t * P[2]);
      return spun(q * Math.cos(a), q * fl * Math.sin(a), P[1] + 0.15 * Math.sin(t * P[2] * 0.7)); }),
    // 461 breaking wave: a line coming in from each side and curling over at its end, the curl as big as the music
    form(2, () => [Math.random(), fr1(0.1, 0.2), fr1(1.1, 1.6)], (u, s, P, t, b, R) => {
      const x0 = 0.25 * LONG() * Math.sin(t * P[1]), y0 = -0.05, rc = R * (0.26 + 0.01 * b + 0.12 * Math.abs(wv(0.8, s)));
      let x, y;
      if (u < 0.6) { const p = u / 0.6; x = -1.15 * LONG() + (x0 + 1.15 * LONG()) * p; y = y0 - 0.3 * (1 - p) ** 2 + 0.1 * wv(u, s) * Math.sin(Math.PI * p); }
      else { const v = (u - 0.6) / 0.4, g = -Math.PI / 2 + v * T2 * P[2], r = rc * (1 - 0.65 * v); x = x0 + r * Math.cos(g); y = y0 + rc + r * Math.sin(g); }
      return s ? [-x, -y] : [x, y]; }),
    // swept line: a flat line across whose ends sweep away, one up and one down, the middle shaking with the music
    form(2, () => [Math.random(), fr1(0.15, 0.3), pm1()], (u, s, P, t, b, R) => {
      const L = LONG(), x = (u * 2 - 1) * 1.1 * L, x1 = L * (0.45 + 0.15 * Math.sin(t * P[1])), q = Math.max(0, Math.min(1, (Math.abs(x) - x1) / (1.1 * L - x1))), sm = q * q * (3 - 2 * q);
      const y = (0.06 + 0.01 * b) * wv(u, s) * (1 - sm) + Math.sign(x) * P[2] * 0.95 * sm + s * 0.06;
      return spun(x, y, UPR()); }),
    // 463 cusped star: a star with curved points just touching a ring round it, both turning, swelling with the music
    form(2, () => [Math.random(), in1(3, 5), pm1() * fr1(0.08, 0.2)], (u, s, P, t, b, R) => {
      const Rc = R * (0.62 + 0.015 * b), a = u * T2, c = t * P[2];
      if (s) { const q = Rc * (1 + 0.04 * wv(u, 1)); return [q * Math.cos(a + c), q * Math.sin(a + c)]; }
      const k = P[1], r = Rc / k, m = (Rc - r) / r, w = 1 + 0.1 * wv(u, 0);
      const x = ((Rc - r) * Math.cos(a) + r * Math.cos(m * a)) * w, y = ((Rc - r) * Math.sin(a) - r * Math.sin(m * a)) * w;
      return spun(x, y, -c * 0.5); }),
    // spinning pyramid: a wire pyramid turning round, tipped towards you, its edges shaking with the music
    form(3, () => [Math.random(), pm1() * fr1(0.2, 0.45), fr1(0.25, 0.5)], (u, s, P, t, b, R) => {
      const S = R * 0.6 * (1 + 0.015 * b), V = [[0, 1.1, 0], [-1, -0.6, -1], [1, -0.6, -1], [1, -0.6, 1], [-1, -0.6, 1]];
      const path = s === 0 ? [1, 2, 3, 4, 1] : s === 1 ? [1, 0, 2] : [3, 0, 4];
      const g = u * (path.length - 1), i = Math.min(path.length - 2, Math.floor(g)), f = g - i, A = V[path[i]], B = V[path[i + 1]];
      let x = A[0] + (B[0] - A[0]) * f, y = A[1] + (B[1] - A[1]) * f, z = A[2] + (B[2] - A[2]) * f;
      const ay = t * P[1], cy = Math.cos(ay), sy = Math.sin(ay); [x, z] = [x * cy - z * sy, x * sy + z * cy];
      const cx = Math.cos(P[2]), sx = Math.sin(P[2]); [y, z] = [y * cx - z * sx, y * sx + z * cx];
      const p = 1 / (1 + 0.2 * z), k = 0.06 * wv(u, s) * Math.sin(f * Math.PI);
      return [S * x * p, S * (y + k) * p]; }),
    // 465 stacked lines: three lines across with the music hanging from them in teeth, drifting a little
    form(3, () => [Math.random(), fr1(0.1, 0.25)], (u, s, P, t, b, R) => {
      const x = (u * 2 - 1) * 1.1 * LONG(), y0 = (s - 1) * 0.5 * Math.min(1, R * 1.6), d = (0.06 + 0.01 * b + 0.22 * Math.abs(wv(u, s))) * (0.55 + 0.45 * Math.abs(Math.sin(u * Math.PI * 36)));
      return spun(x, y0 - d + 0.03 * Math.sin(t * P[1] + s * 2), UPR()); }),
    // quatrefoil: a four-leaf outline and a small one inside turning the other way, the leaves swelling with the music
    form(2, () => [Math.random(), pm1() * fr1(0.06, 0.18)], (u, s, P, t, b, R) => {
      const d = R * (s ? 0.2 : 0.42) * (1 + 0.015 * b), rr = 0.75 * d, be = 2.016, g = u * 4, i = Math.min(3, Math.floor(g)), f = g - i;
      const al = i * Math.PI / 2 + t * P[1] * (s ? -1.5 : 1) + (s ? Math.PI / 4 : 0), a = al - be + 2 * be * f, q = rr * (1 + 0.18 * wv(u, s) * Math.sin(f * Math.PI));
      return [d * Math.cos(al) + q * Math.cos(a), d * Math.sin(al) + q * Math.sin(a)]; }),
    // (467-476, 2026-12-22: from a fifth hour of G-Force, the user's "keep watching g-force and add more")
    // 467 lightning rays: eight jagged rays from the middle, each as long as its part of the music, turning
    form(8, () => [Math.random(), pm1() * fr1(0.04, 0.12), in1(4, 7)], (u, s, P, t, b, R) => {
      const a = s * T2 / 8 + t * P[1], Lr = Math.max(R, 0.8 * LONG()) * (0.55 + 0.3 * Math.abs(wv(s / 8, 0)) + 0.005 * b), r = u * Lr;
      const z = (2 / Math.PI) * Math.asin(Math.sin(u * T2 * P[2])), w = r * 0.09 * z;
      return [r * Math.cos(a) - w * Math.sin(a), r * Math.sin(a) + w * Math.cos(a)]; }),
    // pinwheel: four arms from the middle, each ending in a flap as long as the music, turning
    form(4, () => [Math.random(), pm1() * fr1(0.15, 0.4), pm1()], (u, s, P, t, b, R) => {
      const a = s * Math.PI / 2 + t * P[1], L = R * 0.65, f = R * (0.25 + 0.3 * Math.abs(wv(0.3, s)) + 0.01 * b), d = u * (L + f);
      let x, y;
      if (d < L) { x = d; y = 0.03 * wv(u, s) * Math.sin(Math.PI * d / L); } else { const e = d - L; x = L - 0.3 * e; y = P[2] * e; }
      return spun(x, y, a); }),
    // 469 square chain: a row of diamonds overlapping, sliding a little, each as big as its part of the music
    form(5, () => [Math.random(), fr1(-0.6, 0.6), fr1(0.15, 0.3)], (u, s, P, t, b, R) => {
      const C = [[1, 0], [0, 1], [-1, 0], [0, -1]], g = u * 4, i = Math.min(3, Math.floor(g)), f = g - i, A = C[i], B = C[(i + 1) % 4];
      const k = R * (0.17 + 0.13 * Math.abs(wv(0.5, s)) + 0.005 * b), along = (s - 2) * 0.3 * LONG() + 0.08 * Math.sin(t * P[2] + s);
      const x = along + k * (A[0] + (B[0] - A[0]) * f), y = k * (A[1] + (B[1] - A[1]) * f) + 0.03 * wv(u, s) * Math.sin(f * Math.PI);
      return spun(x, y, P[1] + UPR()); }),
    // hatched wave: a line darting between the middle and a slow wave, above and below, the wave as tall as the music
    form(2, () => [Math.random(), fr1(1.2, 2.2), pm1() * fr1(0.3, 0.7)], (u, s, P, t, b, R) => {
      const x = (u * 2 - 1) * 1.1 * LONG(), env = Math.min(1, R * 1.5) * (0.3 + 0.01 * b + 0.25 * Math.abs(wv(u, 0))) * Math.sin(u * Math.PI * P[1] * LONG() + t * P[2]);
      const z = Math.abs((2 / Math.PI) * Math.asin(Math.sin(u * Math.PI * 60)));
      return spun(x, (s ? -1 : 1) * env * z, UPR()); }),
    // 471 star polygon: a seven-, eight- or nine-pointed star (or two stars woven) in a ring, turning, its edges shaking
    form(3, () => [Math.random(), [[5, 2, 1], [6, 2, 2], [7, 2, 1], [7, 3, 1], [8, 3, 1], [8, 2, 2], [9, 2, 1], [9, 4, 1]][in1(0, 7)], pm1() * fr1(0.06, 0.16)], (u, s, P, t, b, R) => {
      const [n, k, g] = P[1], r = R * (0.62 + 0.015 * b), c0 = t * P[2] + Math.PI / 2;
      if (s >= g) { const a = u * T2, q = r * (s === 2 && g < 2 ? 0.42 : 1.04) * (1 + 0.03 * wv(u, s)); return [q * Math.cos(a + c0), q * Math.sin(a + c0)]; }
      const m = n / g, e = u * m, j = Math.min(m - 1, Math.floor(e)), f = e - j, pa = c0 + (s + j * k) * T2 / n, pb = c0 + (s + (j + 1) * k) * T2 / n;
      const ax = r * Math.cos(pa), ay = r * Math.sin(pa), bx = r * Math.cos(pb), by = r * Math.sin(pb), w = 0.05 * wv(u, s) * Math.sin(f * Math.PI), nx = ay - by, ny = bx - ax, nl = Math.hypot(nx, ny) || 1;
      return [ax + (bx - ax) * f + w * nx / nl, ay + (by - ay) * f + w * ny / nl]; }),
    // spine: a line down the middle with feathered zigzags either side, as wide as the music
    form(3, () => [Math.random(), in1(8, 14), fr1(0.08, 0.16)], (u, s, P, t, b, R) => {
      const y = (u * 2 - 1) * 1.1, sway = 0.04 * Math.sin(t * 0.3 + y * 2);
      if (!s) return [sway + 0.02 * wv(u, 0), y];
      const side = s === 1 ? -1 : 1, z = Math.abs((2 / Math.PI) * Math.asin(Math.sin(u * Math.PI * P[1] * 2))), w = R * (0.14 + 0.35 * Math.abs(wv(u, s)) + 0.01 * b) * z;
      return [sway + side * w, y + P[2] * z]; }),
    // 473 zigzag fans: zigzags coming in from each side, narrowing to the middle, as tall as the music
    form(2, () => [Math.random(), in1(10, 16), fr1(0.12, 0.25)], (u, s, P, t, b, R) => {
      const L = 1.1 * LONG(), x = -L + (L - 0.12) * u, z = (2 / Math.PI) * Math.asin(Math.sin(u * T2 * P[1]));
      const h = (0.3 + 0.01 * b + 0.35 * Math.abs(wv(u, s))) * (1 - u) * (1 + 0.15 * Math.sin(t * P[2] + s * 2));
      return spun(s ? -x : x, h * z, UPR()); }),
    // tendrils: six arms reaching out from the middle, each curling up at its tip, the curls as big as the music
    form(6, () => [Math.random(), pm1() * fr1(0.05, 0.15), pm1()], (u, s, P, t, b, R) => {
      const a = s * T2 / 6 + t * P[1], L = R * (0.55 + 0.01 * b), rc = R * (0.09 + 0.08 * Math.abs(wv(0.6, s))), dir = P[2];
      let al, sd;
      if (u < 0.65) { const p = u / 0.65; al = L * p; sd = dir * 0.12 * L * p * p + 0.03 * wv(u, s) * Math.sin(Math.PI * p); }
      else { const v = (u - 0.65) / 0.35, g = -Math.PI / 2 + v * T2 * 1.2, r = rc * (1 - 0.6 * v); al = L + r * Math.cos(g); sd = dir * (0.12 * L + rc + r * Math.sin(g)); }
      return spun(al, sd, a); }),
    // 475 zigzag brackets: two zigzag arcs facing each other, turning slowly, their teeth as long as the music
    form(2, () => [Math.random(), in1(9, 14), pm1() * fr1(0.05, 0.15)], (u, s, P, t, b, R) => {
      const a = (s ? Math.PI : 0) + (u - 0.5) * 1.7 + t * P[2], z = (2 / Math.PI) * Math.asin(Math.sin(u * T2 * P[1])), w = R * (0.04 + 0.08 * Math.abs(wv(u, s)) + 0.005 * b);
      const r = R * 0.5 + w * z; return [r * Math.cos(a) * Math.max(1, 0.8 * LONG()), r * Math.sin(a)]; }),
    // spoked wheel: a ring with four spokes that bow with the music as it turns
    form(5, () => [Math.random(), pm1() * fr1(0.1, 0.3)], (u, s, P, t, b, R) => {
      const r = R * (0.55 + 0.015 * b), c = t * P[1];
      if (!s) { const a = u * T2, q = r * (1 + 0.04 * wv(u, 0)); return [q * Math.cos(a + c), q * Math.sin(a + c)]; }
      const a = c + (s - 1) * Math.PI / 2 + 1.2 * wv(0.25 * s, s) * Math.sin(Math.PI * u), q = r * u;
      return [q * Math.cos(a), q * Math.sin(a)]; }),
    // (477-512, 2026-12-22: from going back over all five hours of G-Force a picture every 2 seconds, not 20, the user's
    // "go through all of them every 2 seconds"; again only the ideas, StormAmp's own maths)
    // 477 inner commas: a ring with three commas hanging inside it and a small oval in the middle, turning, swelling with the music
    form(5, () => [Math.random(), pm1() * fr1(0.08, 0.2)], (u, s, P, t, b, R) => {
      const r = R * 0.7, c = t * P[1];
      if (!s) { const a = u * T2, q = r * (1 + 0.03 * wv(u, 0)); return [q * Math.cos(a + c), q * Math.sin(a + c)]; }
      if (s === 4) { const a = u * T2; return spun(R * 0.12 * Math.cos(a), R * 0.08 * Math.sin(a), -c); }
      const th = u * T2, lx = Math.cos(th), ly = Math.sin(th) * Math.pow(Math.abs(Math.sin(th / 2)), 1.5);
      const w = R * (0.14 + 0.07 * Math.abs(wv(0.3, s)) + 0.004 * b), a = c + (s - 1) * T2 / 3 + 0.65 * lx, q = r * 0.62 + w * ly + R * 0.03;
      return [q * Math.cos(a), q * Math.sin(a)]; }),
    // pleated fold: a zigzag sheet in space, front and back joined, turning, its pleats as deep as the music
    form(3, () => [Math.random(), pm1() * fr1(0.15, 0.35), fr1(0.25, 0.55)], (u, s, P, t, b, R) => {
      const H = 0.45 + 0.25 * Math.abs(wv(0.4, 0)) + 0.008 * b, F = (i, z) => [-1 + i / 2, i % 2 ? -H : H, z];
      const V = s === 0 ? [0, 1, 2, 3, 4].map((i) => F(i, -0.35)) : s === 1 ? [0, 1, 2, 3, 4].map((i) => F(i, 0.35))
        : [F(0, -0.35), F(0, 0.35), F(1, 0.35), F(1, -0.35), F(2, -0.35), F(2, 0.35), F(3, 0.35), F(3, -0.35), F(4, -0.35), F(4, 0.35)];
      const [x, y, z, f] = path1(V, u), k = 0.05 * wv(u, s) * Math.sin(f * Math.PI), S = R * 0.75;
      const [X, Y] = see3(x, y + k, z, t * P[1], P[2] + 0.15 * Math.sin(t * 0.2)); return [S * X, S * Y]; }),
    // 479 yin yang: a ring cut by an S of two half circles, an eye in each half, turning and tipping, the eyes swelling with the music
    form(4, () => [Math.random(), pm1() * fr1(0.1, 0.25), fr1(0.15, 0.35)], (u, s, P, t, b, R) => {
      const r = R * 0.6 * (1 + 0.01 * b), c = t * P[1], sq = Math.cos(0.5 * Math.sin(t * P[2]));
      let x, y;
      if (!s) { const a = u * T2, q = r * (1 + 0.03 * wv(u, 0)); x = q * Math.cos(a); y = q * Math.sin(a); }
      else if (s === 1) { const h = r / 2, a = u < 0.5 ? Math.PI / 2 - u * T2 : Math.PI / 2 + (u - 0.5) * T2, k = 1 + 0.06 * wv(u, 1) * Math.sin(u * T2 * 2); x = h * Math.cos(a) * k; y = (u < 0.5 ? h : -h) + h * Math.sin(a) * k; }
      else { const a = u * T2, e = r * (0.1 + 0.08 * Math.abs(wv(0.5, s))); x = e * Math.cos(a); y = (s === 2 ? 1 : -1) * r / 2 + e * Math.sin(a); }
      return spun(x * sq, y, c); }),
    // scope grid: the sound cut into short pieces in a grid, two across and four down, drifting apart and back
    form(8, () => [Math.random(), fr1(0.2, 0.45), fr1(0.05, 0.12)], (u, s, P, t, b, R) => {
      const col = s % 2, row = Math.floor(s / 2), sp = 1 + 0.12 * Math.sin(t * P[1]), L = LONG();
      const cx = (col ? 1 : -1) * 0.46 * L * sp, cy = (row - 1.5) * 0.4 * R * sp, w = 0.8 * L;
      const y = cy + R * (0.1 + 0.004 * b) * wv(u + s * P[2], s) * 2.2 * Math.sqrt(Math.sin(Math.PI * u));
      return spun(cx + (u - 0.5) * w, y, UPR()); }),
    // 481 slot star: long hollow spokes out from a small ring, each as long as its part of the music, turning
    form(2, () => [Math.random(), pm1() * fr1(0.06, 0.16), [8, 10, 12][in1(0, 2)]], (u, s, P, t, b, R) => {
      const c = t * P[1], n = P[2], r0 = R * 0.12;
      if (s) { const a = u * T2, q = r0 * 0.7 * (1 + 0.05 * wv(u, 1)); return [q * Math.cos(a), q * Math.sin(a)]; }
      const V = [], w = R * 0.028;
      for (let k = 0; k <= n; k++) {
        const L = R * (0.42 + 0.35 * Math.abs(wv((k % n) / n, 0)) + 0.008 * b), a = c + k * T2 / n;
        const p = (x, y) => { const [X, Y] = spun(x, y, a); V.push([X, Y]); };
        if (k === n) { p(r0, -w); break; }
        p(r0, -w); p(L, -w); p(L, w); p(r0, w);
      }
      const [x, y] = path1(V, u); return [x, y]; }),
    // celtic seal: a ring, a soft five-pointed star in it and a little knot at each point, turning, the knots swelling with the music
    form(7, () => [Math.random(), pm1() * fr1(0.06, 0.15)], (u, s, P, t, b, R) => {
      const c = t * P[1], ro = R * 0.72;
      if (!s) { const a = u * T2, q = ro * (1 + 0.025 * wv(u, 0)); return [q * Math.cos(a + c), q * Math.sin(a + c)]; }
      if (s === 1) { const a = u * T2, g = (1 + Math.cos(5 * a)) / 2, q = R * (0.27 + (0.34 + 0.004 * b) * g * g) * (1 + 0.03 * wv(u, 1)); return [q * Math.cos(a + c), q * Math.sin(a + c)]; }
      const a0 = c + (s - 2) * T2 / 5, ph = u * Math.PI, k = R * (0.07 + 0.06 * Math.abs(wv((s - 2) / 5, 2)) + 0.003 * b), q = k * Math.cos(3 * ph);
      const lx = q * Math.cos(ph + a0), ly = q * Math.sin(ph + a0);
      return [ro * Math.cos(a0) + lx, ro * Math.sin(a0) + ly]; }),
    // 483 gothic arches: pointed arches standing round a turning ring, their points as high as the music
    form(5, () => [Math.random(), pm1() * fr1(0.15, 0.35), fr1(0.25, 0.45)], (u, s, P, t, b, R) => {
      const S = R * 0.62;
      let x, y, z;
      if (!s) { const a = u * T2; x = Math.cos(a); y = -0.55; z = Math.sin(a); }
      else {
        const v = 2 * u - 1, a = (s - 1) * Math.PI / 2 + v * Math.PI / 4, H = 0.9 + 0.45 * Math.abs(wv((s - 1) / 4, 0)) + 0.01 * b;
        x = Math.cos(a); z = Math.sin(a); y = -0.55 + H * Math.sqrt(1 - Math.abs(v)) + 0.04 * wv(u, s) * Math.sin(Math.PI * u);
      }
      const [X, Y] = see3(x, y, z, t * P[1], P[2]); return [S * X, S * Y]; }),
    // threaded hoop: a hoop in space with four small rings threaded on it, tumbling, the small rings as big as the music
    form(5, () => [Math.random(), pm1() * fr1(0.15, 0.3), pm1() * fr1(0.08, 0.2), pm1() * fr1(0.1, 0.3)], (u, s, P, t, b, R) => {
      const S = R * 0.6, a = u * T2;
      let x, y, z;
      if (!s) { x = Math.cos(a) * (1 + 0.03 * wv(u, 0)); y = Math.sin(a) * (1 + 0.03 * wv(u, 0)); z = 0; }
      else {
        const ph = (s - 1) * Math.PI / 2 + t * P[3], rs = 0.24 + 0.14 * Math.abs(wv((s - 1) / 4, 1)) + 0.005 * b;
        const ox = Math.cos(ph), oy = Math.sin(ph), m = 1 + rs * Math.cos(a); x = ox * m; y = oy * m; z = rs * Math.sin(a);
      }
      const [X, Y] = see3(x, y, z, t * P[1], 0.5 + t * P[2]); return [S * X, S * Y]; }),
    // 485 hooked cross: four strokes passing round a square in the middle, each sweeping into a curve, turning, longer with the music
    form(4, () => [Math.random(), pm1() * fr1(0.1, 0.25)], (u, s, P, t, b, R) => {
      const A = R * (0.4 + 0.12 * Math.abs(wv(0.2, s)) + 0.006 * b), h = R * 0.14, c = t * P[1] + s * Math.PI / 2;
      let x, y;
      if (u < 0.55) { const v = u / 0.55; x = -A + 2 * A * v; y = -h + 0.03 * wv(u, s) * Math.sin(Math.PI * v); }
      else { const v = (u - 0.55) / 0.45, rho = Math.hypot(A, h), a0 = Math.atan2(-h, A), a = a0 + v * 1.35; x = rho * Math.cos(a); y = rho * Math.sin(a); }
      return spun(x, y, c); }),
    // barbell wave: a line turning round the middle, flat in the middle and full of the sound at both ends
    form((P) => P[2], () => [Math.random(), pm1() * fr1(0.05, 0.12), in1(1, 2)], (u, s, P, t, b, R) => {
      const L = 1.05 * LONG(), v = 2 * u - 1, e = v * v;
      return spun(v * L, (0.6 + 0.006 * b) * e * wv(u, s), t * P[1] + s * Math.PI / 2); }),
    // 487 star of dials: small dials on the points of a five-pointed star, their hands turning, swelling with the music
    form(5, () => [Math.random(), pm1() * fr1(0.04, 0.12), fr1(0.6, 1.6)], (u, s, P, t, b, R) => {
      const c = t * P[1] + Math.PI / 2, a1 = c + s * T2 / 5, a2 = a1 + Math.PI / 5, r1 = R * 0.6, r2 = r1 * 0.42;
      const dial = (cx, cy, rd, hand, v) => {
        if (v < 0.75) { const a = hand + (v / 0.75) * T2, q = rd * (1 + 0.05 * wv(v, s)); return [cx + q * Math.cos(a), cy + q * Math.sin(a)]; }
        const k = v < 0.875 ? 1 - (v - 0.75) * 8 : (v - 0.875) * 8; return [cx + rd * k * Math.cos(hand), cy + rd * k * Math.sin(hand)];
      };
      const ra = R * (0.09 + 0.05 * Math.abs(wv(s / 5, 0)) + 0.003 * b), rb = ra * 0.65;
      const A = [r1 * Math.cos(a1), r1 * Math.sin(a1)], B = [r2 * Math.cos(a2), r2 * Math.sin(a2)];
      if (u < 0.45) return dial(A[0], A[1], ra, t * P[2] * (1 + s * 0.3), u / 0.45);
      if (u < 0.55) { const f = (u - 0.45) / 0.1; return [A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f]; }
      return dial(B[0], B[1], rb, -t * P[2] * (1.2 + s * 0.2), (u - 0.55) / 0.45); }),
    // book pages: pages fanned round one shared edge, turning in space, opening wider with the music
    form(5, () => [Math.random(), pm1() * fr1(0.15, 0.35), fr1(0.2, 0.45)], (u, s, P, t, b, R) => {
      const S = R * 0.6, spread = 0.42 + 0.2 * Math.abs(wv(0.3, 0)) + 0.006 * b, th = (s - 2) * spread, W = 0.95, H = 0.8;
      const ex = W * Math.cos(th), ez = W * Math.sin(th);
      const [x, y, z, f] = path1([[0, -H, 0], [0, H, 0], [ex, H, ez], [ex, -H, ez], [0, -H, 0]], u), k = 0.04 * wv(u, s) * Math.sin(f * Math.PI);
      const [X, Y] = see3(x, y + k, z, t * P[1], P[2] + 0.12 * Math.sin(t * 0.25)); return [S * X, S * Y]; }),
    // 489 trefoil sectors: three pieces of a ring floating round a small circle inside a big one, turning, opening with the music
    form(5, () => [Math.random(), pm1() * fr1(0.08, 0.2)], (u, s, P, t, b, R) => {
      const c = t * P[1];
      if (s < 2) { const a = u * T2, q = R * (s ? 0.12 : 0.74) * (1 + (s ? 0.05 : 0.04) * wv(u, s)); return [q * Math.cos(a + c), q * Math.sin(a + c)]; }
      const m = Math.abs(wv((s - 2) / 3, 1)), hw = 0.5 + 0.25 * m, ri = R * (0.22 + 0.05 * m), ro = R * (0.56 + 0.06 * m + 0.004 * b), mid = c + (s - 2) * T2 / 3;
      const V = []; for (let i = 0; i <= 16; i++) { const a = mid - hw + 2 * hw * i / 16; V.push([ri * Math.cos(a), ri * Math.sin(a)]); }
      for (let i = 16; i >= 0; i--) { const a = mid - hw + 2 * hw * i / 16; V.push([ro * Math.cos(a), ro * Math.sin(a)]); }
      V.push(V[0]); const [x, y] = path1(V, u); return [x, y]; }),
    // cube cluster: seven wire cubes in a cross in space, tumbling, pushed apart by the music
    form(7, () => [Math.random(), pm1() * fr1(0.12, 0.3), pm1() * fr1(0.08, 0.2)], (u, s, P, t, b, R) => {
      const O = [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]][s], D = 2.15 + 0.4 * Math.abs(wv(0.3, 0)) + 0.012 * b;
      const order = [0, 1, 3, 2, 0, 4, 5, 1, 5, 7, 3, 7, 6, 2, 6, 4], V = order.map((i) => [(i & 1 ? 1 : -1) + O[0] * D, (i & 2 ? 1 : -1) + O[1] * D, (i & 4 ? 1 : -1) + O[2] * D]);
      const [x, y, z, f] = path1(V, u), k = 0.1 * wv(u, s) * Math.sin(f * Math.PI), S = R * 0.19;
      const [X, Y] = see3(x * 0.3, (y + k) * 0.3, z * 0.3, t * P[1], 0.4 + t * P[2]); return [S * X / 0.3, S * Y / 0.3]; }),
    // 491 lens cross: two pointed ovals crossing, one fattening as the other thins, a circle in the middle
    form(3, () => [Math.random(), fr1(0.3, 0.7), pm1() * fr1(0.04, 0.12)], (u, s, P, t, b, R) => {
      if (s === 2) { const a = u * T2, q = R * 0.18 * (1 + 0.08 * wv(u, 2)); return [q * Math.cos(a), q * Math.sin(a)]; }
      const sw = Math.sin(t * P[1]), w = R * (0.06 + 0.2 * (0.5 + (s ? -0.5 : 0.5) * sw) + 0.1 * Math.abs(wv(0.5, s)) + 0.004 * b), L = R * 0.68;
      const top = u < 0.5, v = top ? u * 2 : 2 - u * 2, x = L * (2 * v - 1), y = (top ? 1 : -1) * w * (1 - (2 * v - 1) ** 2) * (1 + 0.06 * wv(u, s));
      return spun(x, y, t * P[2] + s * Math.PI / 2); }),
    // meridian globe: great circles all through the same two poles, spinning round them, the axis rocking, bulging with the music
    form(6, () => [Math.random(), pm1() * fr1(0.15, 0.4), fr1(0.3, 0.6)], (u, s, P, t, b, R) => {
      const S = R * 0.62, ps = u * T2, ph = s * Math.PI / 6 + t * P[1], q = 1 + (0.06 + 0.004 * b) * Math.abs(wv(u, s)) * Math.cos(ps) ** 2;
      const [X, Y] = see3(q * Math.cos(ps) * Math.cos(ph), Math.sin(ps), q * Math.cos(ps) * Math.sin(ph), 0, P[2] + 0.2 * Math.sin(t * 0.2));
      return [S * X, S * Y]; }),
    // 493 tumbling squares: a row of small squares each turning on its own, one after another, as big as the music
    form(3, () => [Math.random(), fr1(0.8, 1.6), fr1(0.35, 0.7)], (u, s, P, t, b, R) => {
      const V = [], sp = 0.21 * LONG();
      for (let q = 0; q < 3; q++) {
        const j = s * 3 + q, h = R * (0.1 + 0.05 * Math.abs(wv(j / 9, 0)) + 0.003 * b), c = h * Math.cos(t * P[1] - j * P[2]), x0 = (j - 4) * sp;
        V.push([x0 - c, -h], [x0 + c, -h], [x0 + c, h], [x0 - c, h], [x0 - c, -h]);
      }
      const [x, y] = path1(V, u); return spun(x, y, UPR()); }),
    // tangent circles: circles inside circles, each touching the one round it and rolling round inside it, two side by side
    form(8, () => [Math.random(), pm1() * fr1(0.2, 0.5)], (u, s, P, t, b, R) => {
      const side = s < 4 ? -1 : 1, d = s % 4, r0 = R * 0.42, k = 0.6 + 0.12 * Math.abs(wv(0.4, side > 0 ? 1 : 0));
      let cx = side * r0, cy = 0, r = r0;
      for (let i = 1; i <= d; i++) { const ri = r * k, a = t * P[1] * i * side + i * 1.7; cx += (r - ri) * Math.cos(a); cy += (r - ri) * Math.sin(a); r = ri; }
      const a = u * T2, q = r * (1 + 0.04 * wv(u, s)); return spun(cx + q * Math.cos(a), cy + q * Math.sin(a), UPR()); }),
    // 495 rounding triangles: rings from a sharp triangle in the middle to a near circle outside, turning, rippling out with the music
    form(7, () => [Math.random(), pm1() * fr1(0.05, 0.15), fr1(1.5, 3)], (u, s, P, t, b, R) => {
      const a = u * T2, m = 1 - s / 6.5, e = ((a % (T2 / 3)) + T2 / 3) % (T2 / 3) - Math.PI / 3, tri = 0.5 / Math.cos(e);
      const rk = R * (0.12 + 0.085 * s) * (1 + (0.06 + 0.003 * b) * Math.abs(wv(s / 7, 0)) * (0.6 + 0.4 * Math.sin(t * P[2] - s)));
      const q = rk * (m * tri * 1.25 + (1 - m)) * (1 + 0.02 * wv(u, s)), c = t * P[1] + Math.PI / 2;
      return [q * Math.cos(a + c), q * Math.sin(a + c)]; }),
    // tri scope: three lines of the sound out from the middle, feathering out at their tips, turning
    form((P) => P[2], () => [Math.random(), pm1() * fr1(0.05, 0.15), in1(3, 4)], (u, s, P, t, b, R) => {
      const L = R * 0.78, env = 0.03 + (0.32 + 0.006 * b) * u * u * u;
      return spun(R * 0.04 + u * L, env * wv(u, s) * 2, t * P[1] + s * T2 / P[2]); }),
    // 497 overlapping squares: four squares pushed out from the middle in a cross, sliding together and apart, turning
    form(4, () => [Math.random(), pm1() * fr1(0.05, 0.15), fr1(0.3, 0.7)], (u, s, P, t, b, R) => {
      const h = R * 0.28, d = h * (0.55 + 0.3 * Math.sin(t * P[2]) + 0.25 * Math.abs(wv(0.5, 0)) + 0.004 * b), O = [[1, 0], [0, 1], [-1, 0], [0, -1]][s];
      const [x, y, , f] = path1([[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]], u), k = 0.04 * wv(u, s) * Math.sin(f * Math.PI);
      return spun(O[0] * d + h * x, O[1] * d + h * y + k, t * P[1]); }),
    // viewfinder corners: corner marks round the screen and smaller sets nearer the middle, closing in on the beat
    form(8, () => [Math.random(), fr1(0.2, 0.4)], (u, s, P, t, b, R) => {
      const set = s >> 2, sx = s & 1 ? 1 : -1, sy = s & 2 ? 1 : -1, m = set ? 0.42 + 0.1 * Math.sin(t * P[1]) : 0.9;
      const X = aspectNow * m * (1 - 0.004 * b), Y = m * (1 - 0.004 * b), a = 0.2 * (set ? 0.7 : 1);
      const [x, y, , f] = path1([[X - a, Y], [X, Y], [X, Y - a]], u), k = 0.02 * wv(u, s) * Math.sin(f * Math.PI);
      return spun(sx * (x + k), sy * (y + k), set ? 0.08 * Math.sin(t * 0.3) : 0); }),
    // 499 truncated cube: a cube with its corners cut off, wire, tumbling, its edges shaking with the music
    form(6, () => [Math.random(), pm1() * fr1(0.15, 0.35), pm1() * fr1(0.08, 0.2)], (u, s, P, t, b, R) => {
      const xi = Math.SQRT2 - 1, Q = [[xi, 1], [1, xi], [1, -xi], [xi, -1], [-xi, -1], [-1, -xi], [-1, xi], [-xi, 1], [xi, 1]], ax = s >> 1, sg = s & 1 ? 1 : -1;
      const V = Q.map(([p, q]) => { const v = [0, 0, 0]; v[ax] = sg; v[(ax + 1) % 3] = p; v[(ax + 2) % 3] = q; return v; });
      const [x, y, z, f] = path1(V, u), k = 0.06 * wv(u, s) * Math.sin(f * Math.PI), S = R * 0.42 * (1 + 0.01 * b);
      const [X, Y] = see3(x * 0.6, (y + k) * 0.6, z * 0.6, t * P[1], 0.45 + t * P[2]); return [S * X / 0.6, S * Y / 0.6]; }),
    // wave packet: a burst of the sound in a flat line, drifting along it, as tall as the music
    form(2, () => [Math.random(), fr1(0.15, 0.35), fr1(14, 24), fr1(1, 2.5)], (u, s, P, t, b, R) => {
      const L = 1.1 * LONG(), x = (2 * u - 1) * L, x0 = 0.45 * L * Math.sin(t * P[1]), g = Math.exp(-(((x - x0) / 0.35) ** 2));
      const A = R * (0.18 + 0.5 * Math.abs(wv(0.5, s)) + 0.006 * b), y = g * (A * Math.sin(P[2] * x - t * P[3] + s * Math.PI * 0.5) + 0.3 * wv(u, s)) + 0.01 * wv(u, s);
      return spun(x, s ? -y : y, UPR()); }),
    // 501 bitten ring: a ring with five bites taken out of it, twin curls where they meet and a knobbed star in the middle, turning
    form(8, () => [Math.random(), pm1() * fr1(0.05, 0.14)], (u, s, P, t, b, R) => {
      const c = t * P[1], ro = R * 0.72;
      if (s < 3) {
        const a = u * T2;
        let q;
        if (!s) q = ro * (1 + 0.02 * wv(u, 0));
        else if (s === 1) q = ro * (1 - (0.32 + 0.12 * Math.abs(wv(0.3, 1)) + 0.004 * b) * Math.abs(Math.sin(2.5 * a)));
        else q = R * (0.15 + 0.07 * Math.max(0, Math.cos(5 * a)) ** 6) * (1 + 0.04 * wv(u, 2));
        return [q * Math.cos(a + c), q * Math.sin(a + c)];
      }
      const a0 = c + (s - 3) * T2 / 5, tau = u * T2, d = 1 + Math.sin(tau) ** 2, sz = R * (0.08 + 0.05 * Math.abs(wv((s - 3) / 5, 3)));
      const lx = sz * Math.cos(tau) / d, ly = sz * Math.sin(tau) * Math.cos(tau) / d, rr = ro * 0.93;
      return [rr * Math.cos(a0) - lx * Math.sin(a0) + ly * Math.cos(a0) * 0.6, rr * Math.sin(a0) + lx * Math.cos(a0) + ly * Math.sin(a0) * 0.6]; }),
    // trumpet bells: two horns flaring towards each other from the sides, a smaller pair inside, the bells opening with the music
    form(4, () => [Math.random(), fr1(0.3, 0.6)], (u, s, P, t, b, R) => {
      const side = s % 2 ? 1 : -1, sc = s < 2 ? 1 : 0.55, X = 1.1 * LONG(), m = R * (0.12 + 0.04 * Math.sin(t * P[1]));
      const F = R * sc * (0.3 + 0.25 * Math.abs(wv(0.4, s)) + 0.008 * b), w0 = R * 0.02 * sc, e = 0.14 * sc, top = F + w0;
      const flare = (q) => w0 + F * e / (q + e);
      let x, y;
      if (u < 0.42) { const q = (X - m) * (1 - u / 0.42); x = m + q; y = flare(q) + 0.02 * wv(u, s) * Math.sin(Math.PI * u / 0.42); }
      else if (u < 0.58) { const v = (u - 0.42) / 0.16, a = Math.PI / 2 - v * Math.PI; x = m - 0.25 * top * Math.cos(a); y = top * Math.sin(a); }
      else { const q = (X - m) * ((u - 0.58) / 0.42); x = m + q; y = -flare(q) - 0.02 * wv(u, s) * Math.sin(Math.PI * (u - 0.58) / 0.42); }
      return spun(side * x, y, UPR()); }),
    // 503 trapezoid chain: two stepped waves, one upside down, touching at the middle and making a row of long hexagons, sliding along
    form(2, () => [Math.random(), pm1() * fr1(0.05, 0.12), fr1(0.42, 0.6)], (u, s, P, t, b, R) => {
      const L = 1.1 * LONG(), x = (2 * u - 1) * L, H = R * (0.18 + 0.12 * Math.abs(wv(0.5, 0)) + 0.006 * b);
      const ph = ((((x + t * P[1]) / P[2]) % 1) + 1) % 1, g = ph < 0.12 ? 0 : ph < 0.27 ? (ph - 0.12) / 0.15 : ph < 0.85 ? 1 : (1 - ph) / 0.15;
      const y = 0.012 + H * g + 0.03 * wv(u, s) * g; return spun(x, s ? -y : y, UPR()); }),
    // ornate frame: a lobed frame and a smaller one inside it, small four-leaf marks up both sides, breathing with the music
    form(4, () => [Math.random(), fr1(0.2, 0.4)], (u, s, P, t, b, R) => {
      const A = 0.72 * aspectNow, B = 0.66, br = 1 + 0.015 * Math.sin(t * P[1]);
      if (s < 2) {
        const a = u * T2, ca = Math.cos(a), sa = Math.sin(a), sc = s ? 0.72 : 1, bump = 1 + (0.05 + 0.03 * Math.abs(wv(0.3, s)) + 0.003 * b) * (0.5 * Math.cos(4 * a) + 0.5 * Math.cos(8 * a));
        return [A * sc * br * bump * Math.sign(ca) * Math.abs(ca) ** (1 / 3), B * sc * br * bump * Math.sign(sa) * Math.abs(sa) ** (1 / 3)];
      }
      const j = Math.min(3, Math.floor(u * 4)), ph = (u * 4 - j) * T2, rs = Math.min(R, 0.8) * 0.07 * (1 + 0.4 * Math.abs(wv(j / 4, s))), q = rs * Math.cos(2 * ph);
      return [(s === 2 ? -1 : 1) * A * 0.86 * br + q * Math.cos(ph), (j - 1.5) * B * 0.42 + q * Math.sin(ph)]; }),
    // 505 coil ring: eight short springs out from the middle, turning, their coils winding, stretching with the music
    form(8, () => [Math.random(), pm1() * fr1(0.05, 0.12), fr1(1, 3)], (u, s, P, t, b, R) => {
      const a = t * P[1] + s * T2 / 8, r1 = R * 0.16, r2 = R * (0.55 + 0.12 * Math.abs(wv(s / 8, 0)) + 0.005 * b);
      const ph = u * T2 * 6 + t * P[2], al = r1 + (r2 - r1) * u + R * 0.035 * Math.cos(ph), sd = R * 0.045 * Math.sin(ph);
      return spun(al, sd, a); }),
    // hatched cross: two hatched waves crossing, a small oval where they meet, as tall as the music
    form(3, () => [Math.random(), fr1(1.2, 2), pm1() * fr1(0.3, 0.6), pm1() * fr1(0.02, 0.06)], (u, s, P, t, b, R) => {
      if (s === 2) { const a = u * T2; return spun(R * 0.1 * Math.cos(a), R * 0.06 * Math.sin(a), t * P[3]); }
      const L = s ? 1.05 : 1.05 * LONG(), x = (2 * u - 1) * L, env = Math.min(1, R * 1.5) * (0.22 + 0.2 * Math.abs(wv(u, s)) + 0.008 * b) * Math.sin(u * Math.PI * P[1] * 2 + t * P[2]);
      const z = Math.abs((2 / Math.PI) * Math.asin(Math.sin(u * Math.PI * 50))); return spun(x, env * z, t * P[3] + s * Math.PI / 2); }),
    // 507 key petals: six petals each ending in a small square curl, two long ovals crossing behind, turning
    form(8, () => [Math.random(), pm1() * fr1(0.05, 0.12)], (u, s, P, t, b, R) => {
      const c = t * P[1];
      if (s >= 6) { const a = u * T2; return spun(R * 0.62 * Math.cos(a), R * 0.2 * Math.sin(a), c * -0.7 + (s - 6) * Math.PI / 2 + Math.PI / 4); }
      const L = R * (0.45 + 0.13 * Math.abs(wv(s / 6, 0)) + 0.005 * b), w = R * 0.08, q = R * 0.07, V = [];
      for (let i = 0; i <= 10; i++) { const v = i / 10; V.push([L * v, w * Math.sin(Math.PI * v)]); }
      const K = [[L + q, 0], [L + q, q], [L, q], [L, q * 0.35], [L + q * 0.65, q * 0.35], [L + q * 0.65, q * 0.7]];
      V.push(...K, ...K.slice(0, -1).reverse(), [L, 0]);
      for (let i = 10; i >= 0; i--) { const v = i / 10; V.push([L * v, -w * Math.sin(Math.PI * v)]); }
      const [x, y] = path1(V, u); return spun(x, y, c + s * T2 / 6); }),
    // notched rings: rings stepping in and out in square tabs, turning against each other, the tabs as deep as the music
    form(3, () => [Math.random(), pm1() * fr1(0.06, 0.15), in1(6, 8)], (u, s, P, t, b, R) => {
      const a = u * T2, n = P[2], g = (((a * n) / T2) % 1), j = Math.floor((a * n) / T2), sq = Math.min(1, Math.max(0, (0.3 - Math.abs(g - 0.5)) / 0.03));
      const h = R * (0.03 + 0.07 * Math.abs(wv(j / n, s)) + 0.002 * b), q = R * (0.28 + 0.16 * s) + h * sq + R * 0.01 * wv(u, s), c = t * P[1] * (s % 2 ? -1 : 1);
      return [q * Math.cos(a + c), q * Math.sin(a + c)]; }),
    // 509 wave cross: two smooth waves in opposite step across, two more down, crossing in the middle, as tall as the music
    form(4, () => [Math.random(), fr1(5, 9), fr1(0.4, 0.9), pm1() * fr1(0.02, 0.06)], (u, s, P, t, b, R) => {
      const down = s >> 1, L = down ? 1.05 : 1.05 * LONG(), x = (2 * u - 1) * L, A = R * (0.12 + 0.2 * Math.abs(wv(0.5, down)) + 0.005 * b);
      const y = (s & 1 ? -1 : 1) * A * Math.sin(P[1] * x + t * P[2]) + 0.02 * wv(u, s); return spun(x, y, down * Math.PI / 2 + t * P[3]); }),
    // triangle wheel: a ring, a triangle turning the other way inside it and six spokes, the spokes shaking with the music
    form(3, () => [Math.random(), pm1() * fr1(0.1, 0.25)], (u, s, P, t, b, R) => {
      const r = R * (0.62 + 0.012 * b), c = t * P[1];
      if (!s) { const a = u * T2, q = r * (1 + 0.03 * wv(u, 0)); return [q * Math.cos(a + c), q * Math.sin(a + c)]; }
      const T = [0, 1, 2].map((i) => [r * Math.cos(-c * 1.5 + i * T2 / 3 + Math.PI / 2), r * Math.sin(-c * 1.5 + i * T2 / 3 + Math.PI / 2)]);
      if (s === 1) { const [x, y, , f] = path1([T[0], T[1], T[2], T[0]], u), k = 0.05 * wv(u, 1) * Math.sin(f * Math.PI); return [x + k, y + k]; }
      const M = [0, 1, 2].map((i) => [(T[i][0] + T[(i + 1) % 3][0]) / 2, (T[i][1] + T[(i + 1) % 3][1]) / 2]), Z = [0, 0];
      const [x, y, , f] = path1([Z, T[0], Z, M[0], Z, T[1], Z, M[1], Z, T[2], Z, M[2], Z], u), k = 0.06 * wv(u, 2) * Math.sin(f * Math.PI);
      return [x + k, y - k]; }),
    // 511 feather propeller: two curved blades, each a spine with hooked barbs along one side, spinning, the barbs as long as the music
    form(4, () => [Math.random(), pm1() * fr1(0.15, 0.4), in1(9, 14)], (u, s, P, t, b, R) => {
      const blade = s & 1, a0 = t * P[1] + blade * Math.PI, L = R * 0.7, v = u, ang = a0 + 0.7 * v * Math.sign(P[1]), r = L * v;
      let off = 0;
      if (s < 2) { const g = (v * P[2]) % 1; off = R * (0.05 + 0.1 * Math.abs(wv(v, s)) + 0.004 * b) * g * Math.sin(Math.PI * v); }
      return [r * Math.cos(ang) - off * Math.sin(ang), r * Math.sin(ang) + off * Math.cos(ang)]; }),
    // open arcs: three arcs open towards the middle and crossing each other round a small ring, turning, as wide as the music
    form(4, () => [Math.random(), pm1() * fr1(0.1, 0.3)], (u, s, P, t, b, R) => {
      const c = t * P[1];
      if (s === 3) { const a = u * T2, q = R * 0.08 * (1 + 0.06 * wv(u, 3)); return [q * Math.cos(a), q * Math.sin(a)]; }
      const al = c + s * T2 / 3, d = R * 0.24, rho = R * (0.3 + 0.06 * Math.abs(wv(s / 3, 0)) + 0.004 * b) * (1 + 0.03 * wv(u, s)), a = al + (2 * u - 1) * (2 * Math.PI / 3);
      return [d * Math.cos(al) + rho * Math.cos(a), d * Math.sin(al) + rho * Math.sin(a)]; }),
  ];
  const SHAPES = [
    (lv, t, e) => [ring(128, (q) => 0.28 + 0.38 * band(lv, Math.abs(q - 0.5) * 2) ** 1.2, t * 0.3)],          // ring
    (lv, t, e, bass) => [ring(160, (q) => 0.3 + (0.12 + 0.3 * bass) * Math.cos(q * TAU * 5 + t) + 0.1 * band(lv, q), -t * 0.2)],   // flower
    (lv, t) => [-1, 1].map((s) => line(96, (x) => [x * 0.92, s * (0.04 + 0.55 * band(lv, Math.abs(x)) ** 1.3) * (Math.floor((x + 1) * 24) % 2 ? 1 : 0.6)])),   // mirror scope
    (lv, t, e) => [line(220, (x) => { const s = (x + 1) * Math.PI; const a = 0.25 + 0.5 * e; return [a * Math.sin(3 * s + t * 0.7), a * Math.sin(4 * s + t * 0.4)]; }, true)],   // knot
    (lv, t, e, bass) => [0, 1, 2].map((k) => { const c = t * 0.6 + k * TAU / 3, cx = 0.35 * Math.cos(c), cy = 0.35 * Math.sin(c);
      return ring(64, (q) => 0.08 + 0.3 * band(lv, (k * 0.33 + q * 0.33) % 1), t, cx, cy); }),            // three orbiting rings
    (lv, t, e) => [line(200, (x) => { const s = (x + 1) / 2; const r = 0.05 + 0.75 * s; const a = s * TAU * 3 + t; const w = 1 + 0.4 * band(lv, s);
      return [r * w * Math.cos(a), r * w * Math.sin(a)]; })],                                               // spiral
    (lv, t) => Array.from({ length: 32 }, (_, k) => { const a = k / 32 * TAU + t * 0.25, b = band(lv, Math.abs(k / 16 - 1)), r0 = 0.08;   // starburst
      return [[r0 * Math.cos(a), r0 * Math.sin(a)], [(r0 + 0.7 * b ** 1.2) * Math.cos(a), (r0 + 0.7 * b ** 1.2) * Math.sin(a)]]; }),
    (lv, t) => [line(240, (x) => { let y = 0; for (let k = 1; k <= 8; k++) y += band(lv, k / 9) * Math.sin(x * k * Math.PI * 1.5 + t * k * 0.4) / k;   // scope
      return [x * 0.9, y * 0.55]; })],
    (lv, t, e, bass) => [0.18, 0.34, 0.52].map((r, k) => ring(6, () => r * (1 + 0.5 * band(lv, k * 0.3 + 0.05)) + 0.08 * bass, t * (k % 2 ? -0.4 : 0.3) + k)),   // nested hexagons
    orbs,                                                                                               // lightning orbs
  ];
  const BASIC = SHAPES.length;                                   // (the usual shapes; then the themes', then more usual ones (MORE))
  SHAPES.push(tree, (lv, t, e, bass) => [star(0, 0, 0.34 + 0.22 * bass, t * 0.25, 5, 0.38 + 0.2 * band(lv, 0.3)),   // star
    star(0, 0, 0.16 + 0.12 * band(lv, 0.6), -t * 0.4, 5, 0.45)], snowflake, bauble, cane,
    pumpkin, batShape, ghost, egg, bunny, southernCross, boomerang, flag, firework, clockShape, skull, marigold, aura, beam, boltShape, diamonds,
    triangles, sword, shield, medallions, keys,
    present, presents, growingHeart, santaHat, crookedTree,
    kissStar, kissDemon, kissSpace, kissCat,
    brokenHex, wingedMech, meteors, candle, smokingGun, heartSights, shotHeart, sprayPaint, hexGrid, kissLogo,
    whitePony, cornSnake, believe, owl, dfSkull, theGuy,
    sspPlane, sspTunnel, sspGiraffe, plumbob, buildGrid, shenron,  // (66: Shenron)
    spiritBomb, saiyanPod, timeMachine, majinM, haloRing, ringRise);
  // more of the usual shapes (after the themes', so their numbers stay)
  const MORE = SHAPES.length;
  SHAPES.push(
    (lv, t, e, bass) => { const K = [2, 3, 4, 5, 6], i = Math.floor(t / 9), k = K[i % 5], k0 = K[(i + 4) % 5], g = Math.min(1, (t - i * 9) / 1.5), m = g * g * (3 - 2 * g);   // rose: 2k petals, each as long as its band (going from the last count over 1.5 s, 2026-12-21: it jumped)
      const r = (q, n) => (0.14 + 0.5 * band(lv, (q * n * 2) % 1) ** 1.1 + 0.12 * bass) * Math.abs(Math.cos(n * q * Math.PI)) ** 0.7 + 0.03;
      return [ring(360, (q) => (m < 1 ? r(q, k0) * (1 - m) : 0) + r(q, k) * m, t * 0.15)]; },
    (lv, t, e, bass) => { const s = 0.42 + 0.25 * e + 0.08 * bass, st = (p) => { const i = Math.floor(t / p), g = Math.min(1, (t - i * p) / 1.5); return [i, g * g * (3 - 2 * g)]; };   // lissajous (going from its last loops to the next over 1.5 s, 2026-12-21: they jumped)
      const [ia, ma] = st(11), [ib, mb] = st(7), Af = (i) => 3 + (((i % 3) + 3) % 3), bf = (i) => 1 + (((i % 2) + 2) % 2), A0 = Af(ia - 1), A1 = Af(ia), b0 = bf(ib - 1), b1 = bf(ib);
      return [line(400, (x) => { const u = (x + 1) * Math.PI, X = (A) => Math.sin(A * u + t * 0.5), Y = (A, b) => Math.sin((A + b) * u);
        return [s * 1.3 * (X(A0) * (1 - ma) + X(A1) * ma), s * ((Y(A0, b0) * (1 - mb) + Y(A0, b1) * mb) * (1 - ma) + (Y(A1, b0) * (1 - mb) + Y(A1, b1) * mb) * ma)]; }, true)]; },
    (lv, t, e, bass) => { const out = [ring(32, () => 0.06 + 0.06 * bass, 0)];                                                   // atom
      for (let k = 0; k < 3; k++) { const tilt = k * TAU / 6 + t * 0.1, rx = 0.62 + 0.15 * band(lv, k * 0.3 + 0.1), ry = 0.2;
        out.push(about(ell(0, 0, rx, ry, 72), 0, 0, tilt));
        const p = t * (1.6 + k * 0.4) + k * 2; out.push(ring(16, () => 0.025 + 0.02 * band(lv, 0.5), 0, Math.cos(tilt) * rx * Math.cos(p) - Math.sin(tilt) * ry * Math.sin(p), Math.sin(tilt) * rx * Math.cos(p) + Math.cos(tilt) * ry * Math.sin(p))); }
      return out; },
    (lv, t, e, bass) => { const W = Math.min(1.5, aspectNow * 0.85), amp = 0.22 + 0.1 * bass, out = [];                         // DNA helix
      for (const ph of [0, Math.PI]) out.push(line(160, (x) => [x * W, amp * Math.sin(x * 7 + t * 1.4 + ph) * (1 + 0.6 * band(lv, Math.abs(x)))]));
      for (let i = 0; i <= 24; i++) { const x = -1 + i / 12, y = amp * Math.sin(x * 7 + t * 1.4) * (1 + 0.6 * band(lv, Math.abs(x)));
        out.push([[x * W, y], [x * W, -y]]); }
      return out; },
    (lv, t, e, bass) => { const W = Math.min(1.6, aspectNow * 0.9), at = (t * 0.45) % 1;                                       // heartbeat
      return [line(300, (x) => { const q = (x + 1) / 2, d = q - at, b = Math.abs(d) < 0.08 ? d / 0.08 : 0;
        const spike = b ? (0.15 + 0.5 * bass + 0.25 * e) * (b > -0.25 && b < 0.1 ? Math.sin((b + 0.25) / 0.35 * Math.PI * 3) : 0.2 * Math.sin(b * Math.PI)) : 0;
        return [x * W, spike + 0.03 * band(lv, q) * Math.sin(q * 90 + t * 3)]; })]; },
    (lv, t, e, bass) => Array.from({ length: 6 }, (_, k) => {                                                                        // square tunnel
      const z = ((k + t * 0.35) % 6) / 6, r = 0.05 + 0.85 * z ** 1.6 * (1 + 0.3 * band(lv, k / 6) + 0.1 * bass);
      return ring(4, () => r, Math.PI / 4 + t * 0.2 + z * 1.2); }),
    (lv, t, e, bass) => [line(300, (x) => { const u = (x + 1) * Math.PI, s = 0.75 + 0.15 * bass, w = 1 + 0.35 * band(lv, Math.abs(Math.sin(u)));   // infinity
      const d = 1 + Math.sin(u) ** 2; return [s * 1.2 * w * Math.cos(u + t * 0.3) / d, s * w * Math.sin(u + t * 0.3) * Math.cos(u + t * 0.3) / d]; }, true)],
    (lv, t, e, bass) => { const r = 0.2 + 0.05 * bass, out = [ring(72, (q) => r * (1 + 0.25 * band(lv, q)), t * 0.2)];         // bloom (flower of life)
      for (let k = 0; k < 6; k++) { const a = k * TAU / 6 + t * 0.12, d = r * (1 + 0.3 * band(lv, k / 6));
        out.push(ring(72, (q) => r * (1 + 0.25 * band(lv, (q + k / 6) % 1)), -t * 0.2, d * Math.cos(a), d * Math.sin(a))); }
      out.push(ring(96, () => r * 2.05 + 0.04 * e, 0));
      return out; },
    majorasMask,                                                 // (81: a Zelda theme shape, though after the usual ones: SOLO)
    zeldaLogo,                                                   // (82: the same)
    keaton,                                                      // (83: the same)
    marioM, bowserMark, superStar, fireFlower, coin, qBlock,     // (84-89: Mario's, the same)
    luigiL, superMushroom, peachCastle,   // (90-92: more of Mario's, 2026-11-10, the same; the Koopa shell and the piranha plant taken out)
    topGunLogo, f14Tomcat, tomcatFormation,   // (93-95: Top Gun's, 2026-11-10, the same)
    pokeBall, thunderBolt, sonicRing, chaosEmerald, spikeOrb, hellFire, deathStar, tieFighter, lightsabers, ninjaStar,   // (96-114: ten more themes', 2026-11-10)
    prismRainbow, heartbeat, hellsBell, hearts, cupidArrow, shamrock, goldPot, poppyFlower, dawnSun,
    brickWall,                                                   // (115: Pink Floyd's, 2026-11-10)
    metLogo,                                                     // (116: Metallica's logo, 2026-11-10)
    acdcLogo,                                                    // (117: AC/DC's logo, 2026-11-10)
    prLogo, prHelmet,                                            // (118, 119: the Power Rangers logo and the Red Ranger's helmet, 2026-11-10)
    ffLogo, ffMolecule,                                          // (120, 121: the Foo Fighters' FF and The Colour and the Shape's molecule, 2026-11-11)
    shootingStar, starShower,                                    // (122, 123: Shooting Stars', 2026-11-11)
    cncLogo, nodLogo, gdiLogo, sovLogo, obeliskFlow,             // (124-128: Command & Conquer's, 2026-11-11)
    alliesLogo, sov2Logo, kirovFlow, apocFlow, prismTankFlow, mammothFlow, prismTowerFlow, teslaFlow,   // (129-136: Red Alert 2's, 2026-11-11)
    keyFace,                                                     // (137: Deftones: the face from the user's keyring, 2026-11-12)
    lpXero, lpGlyph, lpWord, lpMtm, lpBracket,                   // (138-142: Linkin Park's logos, 2026-11-12)
    lpScream,                                                    // (143: Linkin Park: the screaming face, 2026-11-12)
    flagCastle,                                                  // (144: Mario: the flagpole and castle, 2026-11-12)
    ohmsEyes,                                                    // (145: Deftones: Ohms' eyes, 2026-11-12)
    marvelLogo, avengersLogo, mvMask, ironManFlow,               // (146-149: Marvel: the logo, the Avengers' A, the horned mask, Iron Man reaching out, 2026-11-12)
    mjolnirFlow, arcFlow, wandaCrown, shieldLogo, dfWord,        // (154: Deftones' wordmark) (153: S.H.I.E.L.D.'s logo) (150-152: Mjolnir, the arc reactor, Wanda's crown (2026-11-12); the statues are Waves only: as lines they blur)
    tdg2003, tdgLogo, tdgOneX,                                   // (155-157: Three Days Grace: 2003's logo, the logo, One-X's paper chain)
    bobombMolecule,                                              // (158: Everlong (SM64)'s bob-omb molecule)
    bfmvLogo,                                                    // (159: Bullet For My Valentine's logo)
    shieldSaw,                                                   // (160: Doom: The Dark Ages' Shield Saw)
    dreadMace,                                                   // (161: Doom: The Dark Ages' Dreadmace)
    flowSaturn, flowJupiter, flowBlackHole, flowGalaxy,          // (162-165: space, 2026-11-16: usual shapes, though after the themes', so theirs keep their numbers)
    lpWingedSoldier,                                              // (166: Linkin Park: Hybrid Theory winged soldier)
    dbzLogo,                                                     // (167: Dragon Ball Z wordmark)
    kissFox, ...instruments, tdg2018, tdg2024, ...tdgMotifs, ...powerCoins, ...rangerDrawings,
    holyCross, holyDove, holyFish, holyThorns, holyHands, chiRho,  // (the Christian theme's, 2026-11-28)
    ...XMAS_FLOW,                                                // (Christmas, more: 2026-12-02)
    gfGears, gfSpiro, gfWalls, gfVinyl, gfAurora, gfRadar, gfTornado, gfDodeca, gfMetatron,   // (205-213: usual ones, 2026-12-10)
    gfBars, gfRound, gfCorridor, gfDisco, gfVoice, gfTurnBars, gfHourglass, gfCylinder, gfEye, gfWindmill, gfEllipses, gfInterlace,   // (214-225: usual ones, later the same day)
    gfCube, gfOcta, gfIcosa, gfTorus, gfVesica, gfTriLobe, gfJelly, gfBessel, gfButterfly, gfHarmonograph, gfSunflower, gfSuperformula, gfStringArt, gfArcs, gfCrosses, gfSierpinski, gfPeacock, gfCrown, gfStarPoly, gfWindTunnel, gfMoire,   // (226-246: usual ones, later still; 242 Flames swapped for the Peacock: Doom's Hellfire's too like it)
    gfBearings, gfSpecRadial, gfSnake, gfCircleDance, gfSticks, gfCorona, gfCrosshairs, gfCrosshatch, gfDendrite, gfDotGrid, gfFlowerOfLife, gfJacob, gfLattice, gfPyramid, gfTetra, gfMoonSun, gfMorphagon, gfOrbitRods, gfPearls, gfPlanets, gfPollock, gfPopCircles, gfPunchCard, gfRays, gfSakura, gfSeaSurface, gfShiftSquares, gfStepSine, gfSpringBall, gfSquareWheel, gfStairway, gfTriskele, gfRoad, gfPillars,   // (247-280: the rest, "add them all", 2026-12-10)
    ...GF_MORE,                                                  // (281-385: as many as G-Force, 2026-12-12)
    ...FORMS,                                                    // (386-512: the abstract ones, lines drawn from the music, 2026-12-20; 408-512 2026-12-21/22)
  );
  // (vizset.js VIZ_NAMES.shapes names them, in this order)
  // each theme's shapes (some of the usual ones too: Flower at Easter, Lightning orbs for the energy ones)
  const THEME_SHAPES = { christmas: [10, 11, 12, 13, 14, 36, 37, 38, 39, 40, ...XMAS_FLOW.map((f) => SHAPES.indexOf(f))], halloween: [15, 16, 17], easter: [18, 19, 1], australia: [20, 21, 11],
    july4: [11, 22, 23], newyear: [24, 23, 11], dotd: [25, 26], christian: [holyCross, holyDove, holyFish, holyThorns, holyHands, chiRho].map((f) => SHAPES.indexOf(f)), dbz: [27, 28, 9, 66, 67, 68, 70, SHAPES.indexOf(dbzLogo)] /* (69, the time machine: out 2026-11-09) */, rangers: [29, 30, 9, 118, 119, ...[...powerCoins, ...rangerDrawings].map(f => SHAPES.indexOf(f))],
    zelda: [31, 32, 33, 34, 35, 81, 82, 83, SHAPES.indexOf(gfWindmill)], mario: [84, 85, 86, 87, 88, 89, 90, 91, 92, 144], topgun: [93, 94, 95], pokemon: [96, 97], sonic: [98, 99], doom: [160, 161, 100, 101], starwars: [102, 103, 104],
    metallica: [105, 97, 116], pinkfloyd: [106, 107, 115], acdc: [97, 108, 117], foofighters: [120, 121, 75], shootingstars: [122, 123, 11], cnc: [124, 125, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, SHAPES.indexOf(gfRadar), SHAPES.indexOf(gfCrosshairs)], valentine: [109, 110, 107], stpatricks: [111, 112], anzac: [113, 114], kiss: [41, 42, 43, 44, SHAPES.indexOf(kissFox), 54, ...instruments.map(f => SHAPES.indexOf(f))], linkinpark: [45, 46, 48, 52, 53, 138, 139, 140, 141, 142, 143, SHAPES.indexOf(lpWingedSoldier)], bfmv: [159, 49, 50, 51],
    deftones: [55, 56, 58, 59, 137, 145, 154], tdg: [155, 156, 157, SHAPES.indexOf(tdg2018), SHAPES.indexOf(tdg2024), ...tdgMotifs.map(f => SHAPES.indexOf(f))], everlong64: [120, 158, 75, 84, 85, 86, 87, 88, 89, 90, 91, 92, 144], marvel: [146, 147, 148, 149, 150, 151, 152, 153], disturbed: [57, 60], ssp: [61, 62, 63], sims: [64, 65], halo: [71, 72, 0] };
  // (shapes shown on their own, one at a time: every theme's own pictures, the KISS faces, the gun...;
  // the usual shapes can share the screen)
  const SPACE = [flowSaturn, flowJupiter, flowBlackHole, flowGalaxy].map((f) => SHAPES.indexOf(f));   // (usual ones, added at the end)
  const GF_SHAPES = [gfGears, gfSpiro, gfWalls, gfVinyl, gfAurora, gfTornado, gfDodeca, gfMetatron, gfBars, gfRound, gfCorridor, gfDisco, gfVoice, gfTurnBars, gfHourglass, gfCylinder, gfEye, gfEllipses, gfInterlace, gfCube, gfOcta, gfIcosa, gfTorus, gfVesica, gfTriLobe, gfJelly, gfBessel, gfButterfly, gfHarmonograph, gfSunflower, gfSuperformula, gfStringArt, gfArcs, gfCrosses, gfSierpinski, gfPeacock, gfCrown, gfStarPoly, gfWindTunnel, gfMoire, gfBearings, gfSpecRadial, gfSnake, gfCircleDance, gfSticks, gfCorona, gfCrosshatch, gfDendrite, gfDotGrid, gfFlowerOfLife, gfJacob, gfLattice, gfPyramid, gfTetra, gfMoonSun, gfMorphagon, gfOrbitRods, gfPearls, gfPlanets, gfPollock, gfPopCircles, gfPunchCard, gfRays, gfSakura, gfSeaSurface, gfShiftSquares, gfStepSine, gfSpringBall, gfSquareWheel, gfStairway, gfTriskele, gfRoad, gfPillars, ...GF_MORE].map((f) => SHAPES.indexOf(f));   // (usual ones too, 2026-12-10; GF_MORE 2026-12-12)
  const SOLO = SHAPES.map((_, i) => i).filter((i) => i >= 81 && !SPACE.includes(i) && !GF_SHAPES.includes(i) && !FORMS.includes(SHAPES[i]));                 // (every theme shape added after the usual ones, from Majora's Mask on: the Power Rangers logo and helmet were left out of a hand-kept list, 2026-11-11)
  const solo = (k) => (k >= BASIC && k < MORE) || SOLO.includes(k);
  // Which of the usual shapes go together (2026-11-25, the user: "more thoughtful on which objects appear together. Some
  // clash and just look messy"; they chose curated pairs). A second shape only ever joins one in the middle with a line
  // across the screen (or the lightning orbs circling a plain ring, flower or hexagons), never two busy ones; the ones that
  // fill the screen (spiral, starburst, Lissajous, DNA, square tunnel, infinity) and the space pictures are never paired.
  // Never three at once: a second one goes before the shape changes, and the next comes in once the change is done. A
  // change from one busy shape to another fades the first out before the next comes in, as the theme shapes do.
  // How real a usual shape looks (vizset.js vizFlowKind): 0 abstract (lines and curves from the music), 1 a figure (solids,
  // patterns, diagrams), 2 a thing (a kite, a piano...). airy: the abstract ones, drawn fine, with long trails, melting
  // into one another. Settings > Flow > Real-World Objects and Patterns And Solids (F.things, F.figures; VIZ_FLOW_OFTEN):
  // how often each comes up against the abstract ones: as often, less often, rarely, never. Not a theme's own shapes
  // (themeOwn), nor any ticked or held: those are asked for
  const AIRY = SHAPES.map((_, i) => !solo(i) && vizFlowKind(i) === 0);
  const airy = (k) => k >= 0 && AIRY[k];
  const OFTEN = { even: 1, less: 0.3, rare: 0.07, none: 0 };
  const often = (F, kind) => { const w = kind === 2 ? OFTEN[F.things] : kind === 1 ? OFTEN[F.figures] : 1; return w === undefined ? 1 : w; };
  let themeOwn = [];
  const oddsOf = (F, k) => (solo(k) || themeOwn.includes(k) ? 1 : often(F, vizFlowKind(k)));
  const LINES = [2, 7, 77];                                   // mirrored scope, scope, heartbeat
  const CENTRES = [0, 1, 3, 4, 8, 73, 75, 80, SHAPES.indexOf(gfVinyl), SHAPES.indexOf(gfDodeca), ...[gfCube, gfOcta, gfIcosa, gfTriLobe, gfStarPoly, gfLattice, gfPyramid, gfTetra, gfBearings, gfCorona, gfFlowerOfLife, gfMorphagon, gfSpringBall, gfTriskele, gfMoonSun, gfPlanets, ...GF_MORE_MID].map((f) => SHAPES.indexOf(f)), ...[389, 395, 402, 414, 439, 476, 479, 481, 482, 484, 487, 492, 501, 505, 508, 510].map((n) => SHAPES.indexOf(FORMS[n - 386]))];   // (Sun and Moon, Planets: 2026-12-11, in for the Crosshairs, now C&C's)   // ring, flower, knot, three rings, hexagons, rose, atom, bloom, record, dodecahedron
  // (the last [...]: 2026-12-23, centred ones of the abstract shapes - halo, rosette, spiked ring, star outline, hex ring, spoked wheel, yin yang, slot star, celtic seal, threaded hoop, star of
  // dials, meridian globe, bitten ring, coil ring, notched rings, triangle wheel - so a second shape still comes now and then
  // as the abstract list grows: with 513 shapes and none of 386-512 here, pairs had halved, check_flow_pairs)
  const BUSY = [2, 6, 9, 74, 75, 76, 80, ...SPACE,           // mirrored scope, starburst, orbs, Lissajous, atom, DNA, bloom
    ...[gfGears, gfSpiro, gfWalls, gfAurora, gfTornado, gfMetatron, gfBars, gfRound, gfCorridor, gfDisco, gfVoice, gfTurnBars, gfHourglass, gfCylinder, gfEye, gfEllipses, gfInterlace, gfTorus, gfVesica, gfJelly, gfBessel, gfButterfly, gfHarmonograph, gfSunflower, gfSuperformula, gfStringArt, gfArcs, gfCrosses, gfSierpinski, gfPeacock, gfCrown, gfWindTunnel, gfMoire, gfSpecRadial, gfSnake, gfCircleDance, gfSticks, gfCrosshatch, gfDendrite, gfDotGrid, gfJacob, gfOrbitRods, gfPearls, gfPollock, gfPopCircles, gfPunchCard, gfRays, gfSakura, gfSeaSurface, gfShiftSquares, gfStepSine, gfSquareWheel, gfStairway, gfRoad, gfPillars, ...GF_MORE.filter((f) => !GF_MORE_MID.includes(f))].map((f) => SHAPES.indexOf(f))];   // (2026-12-10's: never paired, and one fades out before another comes in)
  const goesWith = (a, b) => {
    if (a < 0 || b < 0 || a === b || solo(a) || solo(b)) return false;
    const pair = (x, y) => (CENTRES.includes(x) && LINES.includes(y)) || (x === 9 && [0, 1, 8].includes(y));
    return (pair(a, b) || pair(b, a)) && !(BUSY.includes(a) && BUSY.includes(b));
  };
  const apart = (a, b) => solo(a) || solo(b) || SPACE.includes(a) || SPACE.includes(b) || (BUSY.includes(a) && BUSY.includes(b));
  // the shapes to choose from: the usual; while a theme's on (by Theme shapes) its own, or both
  // (a holiday's with a song's theme: both's)
  // (or, 2026-12-02, those ticked in the visualiser menu, two or more: just them, whatever theme's on; vizPool)
  let themeTurn = false, sinceTheme = 0;                         // (Theme Shapes In Flow, Now And Then: the theme's turn, and how many of the usual since its last)
  const ticked = (F) => vizPool(F, (i) => typeof i === "number" && i >= 0 && i < SHAPES.length && !(typeof vizHolyHid === "function" && vizHolyHid("shape", i)));
  const pool = (F, tid, xid) => {
    const mine = ticked(F);
    themeOwn = [];
    if (mine) return mine;
    const basic = SHAPES.map((_, i) => i).filter((i) => !solo(i) && often(F, vizFlowKind(i)) > 0);
    const own = tid && THEME_SHAPES[tid] && THEME_SHAPES[tid].concat((xid && THEME_SHAPES[xid] || []).filter((k) => !THEME_SHAPES[tid].includes(k)));
    const ts = VizCfg.c.themeShapes;   // (Theme Shapes: one for Flow and Waves, 2026-12-11)
    if (!own || ts === "off" || !VizTheme.uses("shapes") || F.themeObjects === "colours") return basic;
    if (F.themeObjects === "some") return themeTurn ? own : basic;
    themeOwn = own;
    return ts === "mixed" ? basic.concat(own.filter((k) => !basic.includes(k))) : own;
  };
  // (some come up only now and then: how likely, against 1 for the rest)
  const RARE = { 48: 0.12 };                                     // the candle
  // the shapes dealt like a shuffled deck (2026-11-09): every one of them comes up once before any comes round
  // again, in a new random order each time round (and not the one showing twice running). A new list (a theme on
  // or off, a setting changed): a new deck
  let deck = [], deckKey = "";
  const tickSt = {};                                             // (vizPoolNew's: the ticked list last seen)
  let visit = -1, visitFor = "";                                 // (one tapped in the menu, VizVisit: its shape, and over what)
  const deal = (list, not, rare, odds) => {                      // (odds: how often each comes up, 2026-12-20: left out of that many of the decks)
    const key = list.join(",") + (odds ? VizCfg.c.flow.things + VizCfg.c.flow.figures : "");
    if (key !== deckKey || !deck.length) {
      deckKey = key;
      deck = list.filter((k) => !(rare && k in rare) || Math.random() < rare[k]);
      if (odds) { const some = deck.filter((k) => { const w = odds(k); return w >= 1 || Math.random() < w; }); if (some.length) deck = some; }
      if (!deck.length) deck = list.slice();
      for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const x = deck[i]; deck[i] = deck[j]; deck[j] = x; }
      if (deck.length > 1 && deck[deck.length - 1] === not) { const x = deck[0]; deck[0] = deck[deck.length - 1]; deck[deck.length - 1] = x; }
    }
    const k = deck.pop();
    return k === not && deck.length ? deck.pop() : k;
  };
  const pickOf = (list, ...not) => {
    const ok = list.filter((k) => !not.includes(k));
    if (!ok.length) return list[0];
    const w = ok.map((k) => (k in RARE ? RARE[k] : 1) * Math.max(0.001, oddsOf(VizCfg.c.flow, k))), sum = w.reduce((a, b) => a + b, 0);
    let r = Math.random() * sum;
    for (let i = 0; i < ok.length; i++) if ((r -= w[i]) < 0) return ok[i];
    return ok[ok.length - 1];
  };

  // a seeded random: the same bolts for a moment, however often it's drawn
  const seeded = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  // a bolt from a to b: the line between, broken up (each half's middle pushed aside, by
  // rough of its length, depth times over: 2^depth pieces); into out, and returned
  function bolt(a, b, rough, rnd, depth, out) {
    let pts = [a, b];
    for (let d = 0; d < depth; d++) {
      const next = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        const p = pts[i - 1], q = pts[i], off = (rnd() - 0.5) * rough;
        next.push([(p[0] + q[0]) / 2 - (q[1] - p[1]) * off, (p[1] + q[1]) / 2 + (q[0] - p[0]) * off], q);
      }
      pts = next;
    }
    out.push(pts);
    return pts;
  }
  // two orbs going round each other (pulsing with the bass, their rings rippling with the
  // music), lightning between them (1-4 bolts, by how loud), forking now and then, and little
  // arcs crawling over each
  function orbs(lv, t, e, bass) {
    const out = [], a = t * 0.22, d = 0.42 + 0.08 * Math.sin(t * 0.37);
    const A = [d * Math.min(2.2, aspectNow * 1.3) * Math.cos(a), d * Math.sin(a)], B = [-A[0], -A[1]];   // (an ellipse: as wide as the screen allows)
    const rr = 0.08 + 0.06 * bass;
    [A, B].forEach((c, k) => {
      for (let j = 0; j < 3; j++)
        out.push(ring(40, (q) => rr * (0.5 + 0.25 * j) * (1 + 0.5 * band(lv, (q + k * 0.5) % 1)), t * (j % 2 ? -1.3 : 1.1), c[0], c[1]));
    });
    const rnd = seeded(Math.floor(t * 12) * 7919 + 1);
    const ang = Math.atan2(B[1] - A[1], B[0] - A[0]), ux = Math.cos(ang) * rr, uy = Math.sin(ang) * rr;
    const from = [A[0] + ux, A[1] + uy], to = [B[0] - ux, B[1] - uy];
    const n = 1 + Math.round(3 * Math.min(1, e * 1.5 + bass * 0.5));
    for (let i = 0; i < n; i++) {
      const pts = bolt(from, to, 0.42, rnd, 5, out);
      if (rnd() < 0.6) {                                          // a fork, off to one side
        const s = pts[4 + Math.floor(rnd() * 24)], fa = ang + (rnd() < 0.5 ? 1 : -1) * (0.4 + rnd() * 0.8) + (rnd() < 0.5 ? 0 : Math.PI), L = 0.08 + 0.22 * rnd();
        bolt(s, [s[0] + L * Math.cos(fa), s[1] + L * Math.sin(fa)], 0.6, rnd, 3, out);
      }
    }
    for (const c of [A, B]) {
      const g = rnd() * TAU, L = rr * (1.5 + rnd());
      bolt([c[0] + rr * 0.6 * Math.cos(g), c[1] + rr * 0.6 * Math.sin(g)], [c[0] + L * Math.cos(g + 0.7), c[1] + L * Math.sin(g + 0.7)], 1.1, rnd, 3, out);
    }
    return out;
  }

  // ---- Christmas's shapes
  // a star of n points round (cx, cy), radius r (inner: the inner points' share of it)
  function star(cx, cy, r, spin, n, inner) {
    const p = [];
    for (let i = 0; i <= n * 2; i++) { const a = spin + Math.PI / 2 + i * Math.PI / n, q = i % 2 ? r * inner : r; p.push([cx + q * Math.cos(a), cy + q * Math.sin(a)]); }
    return p;
  }
  const turned = (pts, a) => { const c = Math.cos(a), s = Math.sin(a); return pts.map(([x, y]) => [x * c - y * s, x * s + y * c]); };
  // a tree: three tiers (each swelling with its part of the music), a trunk, a star on top
  // (pulsing with the bass), and two garlands swinging across it
  function tree(lv, t, e, bass) {
    const tiers = [[0.62, 0.26, 0.22], [0.4, 0.0, 0.34], [0.14, -0.3, 0.46]].map(([top, y, w], k) => [top, y, w * (1 + 0.3 * band(lv, 0.1 + k * 0.25))]);
    const left = [[0, 0.62]];
    tiers.forEach(([, y, w], k) => { left.push([-w, y]); if (k < 2) left.push([-tiers[k + 1][2] * 0.45, y]); });
    left.push([-0.07, -0.3], [-0.07, -0.46]);
    const outline = left.concat(left.slice().reverse().map(([x, y]) => [-x, y]));
    const garlands = [[0.18, 0.2], [-0.12, 0.32]].map(([y, w], k) =>
      line(40, (x) => [x * w * (1 + 0.2 * band(lv, 0.5 + k * 0.2)), y + 0.06 * Math.cos(x * 1.6) - 0.06 + 0.02 * Math.sin(t * 2 + x * 5)]));
    return [outline, ...garlands, star(0, 0.68, 0.06 + 0.07 * bass, t * 0.5, 5, 0.45)];
  }
  // a snowflake: six arms (each as long as its part of the music), two pairs of branches on each
  function snowflake(lv, t, e, bass) {
    const out = [];
    for (let k = 0; k < 6; k++) {
      const a = t * 0.15 + k * TAU / 6, L = 0.22 + 0.4 * band(lv, k / 6 * 0.8 + 0.05) + 0.1 * bass;
      const at = (r, da = 0) => [r * Math.cos(a + da), r * Math.sin(a + da)];
      out.push([[0, 0], at(L)]);
      for (const f of [0.4, 0.68]) {
        const p = at(L * f), b = L * (0.28 - f * 0.15);
        for (const s of [-1, 1]) out.push([p, [p[0] + b * Math.cos(a + s * 0.8), p[1] + b * Math.sin(a + s * 0.8)]]);
      }
    }
    out.push(ring(6, () => 0.06 + 0.04 * bass, t * 0.15));
    return out;
  }
  // a bauble: its round (rippling with the music), cap and loop, a zigzag band round its middle
  function bauble(lv, t, e, bass) {
    const R = 0.3 * (1 + 0.15 * bass), sway = 0.12 * Math.sin(t * 0.9);
    const out = [ring(120, (q) => R * (1 + 0.08 * band(lv, Math.abs(q - 0.5) * 2)), t * 0.2, 0, -0.05),
      [[-0.06, R - 0.03], [-0.06, R + 0.04], [0.06, R + 0.04], [0.06, R - 0.03]],          // (the cap)
      ring(24, () => 0.035, 0, 0, R + 0.08)];                                             // (the loop)
    out.push(line(48, (x) => { const z = Math.floor((x + 1) * 12) % 2 ? 1 : -1;
      return [x * R * 0.92, -0.05 + z * (0.025 + 0.05 * band(lv, Math.abs(x)))]; }));
    out.push(ring(24, () => R * 0.55, 0, 0, -0.05).slice(3, 8));                          // (a shine)
    return out.map((p) => turned(p, sway));
  }
  // a candy cane: a tube (two edges) with its hook, its stripes, swaying
  function cane(lv, t, e, bass) {
    const s = 0.9 + 0.25 * bass, hw = 0.045, mid = [];
    for (let i = 0; i <= 30; i++) mid.push([0.1, -0.5 + i * 0.75 / 30]);                  // (the shaft)
    for (let i = 1; i <= 24; i++) { const a = i / 24 * Math.PI; mid.push([-0.06 + 0.16 * Math.cos(a), 0.25 + 0.16 * Math.sin(a)]); }   // (the hook)
    const side = (k) => mid.map((p, i) => { const q = mid[Math.min(mid.length - 1, i + 1)], o = mid[Math.max(0, i - 1)];
      const dx = q[0] - o[0], dy = q[1] - o[1], l = Math.hypot(dx, dy) || 1; return [p[0] - dy / l * hw * k, p[1] + dx / l * hw * k]; });
    const L = side(1), Rt = side(-1), out = [L, Rt];
    const shift = Math.floor(t * 6) % 6;                                                    // (the stripes running up it)
    for (let i = shift; i + 3 < mid.length; i += 6) if (band(lv, i / mid.length) > 0.15) out.push([Rt[i], L[i + 3]]);
    return out.map((p) => turned(p.map(([x, y]) => [x * s, y * s]), 0.15 * Math.sin(t * 0.7)));
  }

  // ---- the other themes' shapes (viztheme.js)
  const ell = (cx, cy, rx, ry, n = 48) => { const p = []; for (let i = 0; i <= n; i++) { const a = (i / n) * TAU; p.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); } return p; };
  const scaled = (pts, s, dy = 0) => pts.map(([x, y]) => [x * s, (y + dy) * s]);
  const about = (pts, cx, cy, a) => { const c = Math.cos(a), s = Math.sin(a); return pts.map(([x, y]) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]); };
  // a jack-o'-lantern: its ribs (swelling with the music), stem, eyes, nose, and a grin opening with the bass
  function pumpkin(lv, t, e, bass) {
    const s = 1 + 0.12 * bass, out = [];
    [0.44, 0.31, 0.15].forEach((w, k) => out.push(ell(0, -0.04, w * (1 + 0.1 * band(lv, 0.1 + k * 0.2)), 0.34)));
    out.push([[-0.02, 0.29], [0, 0.4], [0.07, 0.45]]);
    for (const d of [-1, 1]) out.push([[d * 0.24, 0.04], [d * 0.08, 0.04], [d * 0.16, 0.16], [d * 0.24, 0.04]]);
    out.push([[-0.04, -0.06], [0.04, -0.06], [0, 0.01], [-0.04, -0.06]]);
    const open = 0.03 + 0.08 * bass;
    out.push(line(12, (x) => [x * 0.26, -0.17 + (Math.round((x + 1) * 6) % 2 ? open : 0) - 0.04 * (1 - x * x)]));
    return out.map((p) => scaled(p, s));
  }
  // a bat, its wings flapping (faster with the music)
  function batShape(lv, t, e, bass) {
    const f = Math.sin(t * 6 * (1 + e)), s = 0.62 * (1 + 0.2 * bass), tip = 1 + 0.2 * band(lv, 0.4);
    const half = [[0, 0.12], [0.3, 0.22], [0.65, 0.28], [tip, 0.2], [0.85, -0.05], [0.7, 0.02], [0.55, -0.12], [0.4, -0.02], [0.25, -0.16], [0, -0.13]]
      .map(([x, y]) => [x, y + f * 0.3 * x]);
    const outline = half.concat(half.slice().reverse().map(([x, y]) => [-x, y]));
    return [outline, ell(0, 0, 0.09, 0.17, 24), [[-0.07, 0.13], [-0.05, 0.26], [-0.01, 0.15]], [[0.07, 0.13], [0.05, 0.26], [0.01, 0.15]]].map((p) => scaled(p, s));
  }
  // a ghost bobbing, its hem rippling, its mouth an "o" with the bass
  function ghost(lv, t, e, bass) {
    const s = 1.1 + 0.12 * bass, bob = 0.04 * Math.sin(t * 1.5), w = 0.26, pts = [];
    for (let i = 0; i <= 24; i++) { const a = (Math.PI * i) / 24; pts.push([w * Math.cos(a), 0.15 + w * Math.sin(a)]); }
    for (let i = 0; i <= 30; i++) { const x = -w + (2 * w * i) / 30; pts.push([x, -0.3 - 0.05 * Math.sin(x * 30 + t * 4) - 0.05 * band(lv, i / 30)]); }
    pts.push(pts[0]);
    const out = [pts, ...[-1, 1].map((d) => ell(d * 0.09, 0.14, 0.04, 0.06 + 0.02 * band(lv, 0.5), 20)), ell(0, 0, 0.03 + 0.03 * bass, 0.04 + 0.05 * bass, 20)];
    return out.map((p) => scaled(p, s, bob));
  }
  // an Easter egg: narrower at the top, a zigzag (jumping with the music) between two stripes, swaying
  function egg(lv, t, e, bass) {
    const s = 1.1 + 0.12 * bass, rx = 0.26, ry = 0.36;
    const wAt = (y) => rx * Math.sqrt(Math.max(0, 1 - (y / ry) ** 2)) * (1 - (0.12 * y) / ry);
    const out = [Array.from({ length: 65 }, (_, i) => { const a = (i / 64) * TAU; return [rx * Math.cos(a) * (1 - 0.12 * Math.sin(a)), ry * Math.sin(a)]; })];
    out.push(line(16, (x) => [x * wAt(0) * 0.95, Math.round((x + 1) * 8) % 2 ? 0.04 + 0.07 * band(lv, (x + 1) / 2) : -0.04]));
    for (const y of [0.15, -0.15]) out.push([[-wAt(y), y], [wAt(y), y]]);
    return out.map((p) => turned(scaled(p, s), 0.15 * Math.sin(t * 0.8)));
  }
  // a bunny's face: ears twitching with the music, whiskers too
  function bunny(lv, t, e, bass) {
    const s = 1.05 + 0.1 * bass, out = [ell(0, -0.12, 0.22, 0.2)];
    for (const d of [-1, 1]) out.push(about(ell(d * 0.09, 0.25, 0.055, 0.19, 32), d * 0.09, 0.07, -d * (0.12 + 0.3 * band(lv, d < 0 ? 0.15 : 0.45))));
    for (const d of [-1, 1]) out.push(ell(d * 0.08, -0.06, 0.025, 0.03, 12));
    out.push([[-0.03, -0.13], [0.03, -0.13], [0, -0.17], [-0.03, -0.13]]);
    for (const d of [-1, 1]) for (let k = 0; k < 3; k++) out.push([[d * 0.05, -0.16], [d * (0.2 + 0.12 * band(lv, 0.3 + k * 0.2)), -0.11 - k * 0.05]]);
    return out.map((p) => scaled(p, s));
  }
  // the Southern Cross: five seven-pointed stars, each pulsing with its part of the music
  function southernCross(lv, t, e, bass) {
    return [[0, 0.42, 1], [-0.33, 0.06, 0.9], [0.3, 0.1, 0.8], [0.03, -0.42, 1], [0.15, -0.1, 0.5]]
      .map(([x, y, k], i) => star(x, y, 0.08 * k * (0.7 + 0.6 * band(lv, i / 5 + 0.05) + 0.2 * bass), t * 0.2, 7, 0.45));
  }
  // a boomerang, spinning as it flies round
  function boomerang(lv, t, e, bass) {
    const mid = [];
    for (let i = 0; i <= 30; i++) { const q = (i / 30) * 2 - 1; mid.push([q * 0.42, 0.16 - 0.36 * q * q]); }
    const side = (k) => mid.map((p, i) => { const q = mid[Math.min(30, i + 1)], o = mid[Math.max(0, i - 1)], dx = q[0] - o[0], dy = q[1] - o[1], l = Math.hypot(dx, dy) || 1;
      const hw = 0.055 * (0.55 + 0.45 * Math.sin((Math.PI * i) / 30)); return [p[0] - (dy / l) * hw * k, p[1] + (dx / l) * hw * k]; });
    const outline = side(1).concat(side(-1).reverse()); outline.push(outline[0]);
    const s = 1 + 0.2 * bass, a = t * (1.5 + e * 2), cx = 0.25 * Math.cos(t * 0.7), cy = 0.1 * Math.sin(t * 0.7);
    return [turned(scaled(outline, s, -0.02), a).map(([x, y]) => [x + cx, y + cy])];
  }
  // a flag waving (harder with the bass): stripes, the starry corner, its pole
  function flag(lv, t, e, bass) {
    const out = [], x0 = -0.5, x1 = 0.55, top = 0.32, h = 0.6, amp = 0.03 + 0.06 * bass;
    const wv = (x, y) => [x, y + amp * ((x - x0) / (x1 - x0)) * Math.sin(x * 7 - t * 4)];
    const cx = x0 + 0.42, cb = top - h * 0.54;
    for (let k = 0; k <= 7; k++) { const y = top - (k * h) / 7, from = y > cb + 0.001 ? cx : x0; out.push(line(24, (x) => wv(from + ((x + 1) / 2) * (x1 - from), y))); }
    out.push([wv(x0, top), wv(cx, top), wv(cx, cb), wv(x0, cb)]);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) { const [x, y] = wv(x0 + 0.06 + c * 0.1, top - 0.06 - r * 0.1); out.push(star(x, y, 0.022 * (1 + 0.6 * band(lv, (r * 4 + c) / 12)), 0, 5, 0.45)); }
    out.push([[x0, top + 0.04], [x0, -0.55]]);
    return out;
  }
  // fireworks: three bursts going off in turn, each opening out and falling
  function firework(lv, t, e, bass) {
    const out = [];
    for (let b = 0; b < 3; b++) {
      const T = t * 0.6 + b / 3, ph = T % 1, r1 = seeded(Math.floor(T) * 31 + b * 977 + 7);
      const cx = (r1() - 0.5) * 1.3, cy = 0.05 + r1() * 0.35, R = (0.15 + 0.2 * r1()) * Math.sqrt(ph) * (1 + 0.3 * bass), drop = ph * ph * 0.12;
      for (let k = 0; k < 18; k++) { const a = (k / 18) * TAU; out.push([[cx + R * 0.55 * Math.cos(a), cy + R * 0.55 * Math.sin(a) - drop * 0.5], [cx + R * Math.cos(a), cy + R * Math.sin(a) - drop]]); }
    }
    return out;
  }
  // a clock racing round to midnight, its marks jumping with the music
  function clockShape(lv, t, e, bass) {
    const R = 0.36 * (1 + 0.08 * bass), out = [ring(96, () => R, 0)];
    for (let k = 0; k < 12; k++) {
      const a = Math.PI / 2 - (k / 12) * TAU, l = (k % 3 ? 0.05 : 0.09) * (1 + 1.5 * band(lv, k / 12));
      out.push([[R * 0.92 * Math.cos(a), R * 0.92 * Math.sin(a)], [(R * 0.92 - l) * Math.cos(a), (R * 0.92 - l) * Math.sin(a)]]);
    }
    const m = Math.PI / 2 - t * 0.5, hr = Math.PI / 2 - (t * 0.5) / 12;
    out.push([[0, 0], [R * 0.78 * Math.cos(m), R * 0.78 * Math.sin(m)]], [[0, 0], [R * 0.5 * Math.cos(hr), R * 0.5 * Math.sin(hr)]]);
    return out;
  }
  // a sugar skull: flowers round its eyes (opening with the music), a flower on its brow, its teeth parting with the bass
  function skull(lv, t, e, bass) {
    const s = 1.1 + 0.1 * bass, head = [];
    for (let i = 0; i <= 40; i++) { const a = -0.25 + ((Math.PI + 0.5) * i) / 40; head.push([0.3 * Math.cos(a), 0.06 + 0.3 * Math.sin(a)]); }
    head.push([-0.2, -0.12], [-0.16, -0.3], [0.16, -0.3], [0.2, -0.12], head[0]);
    const out = [head];
    for (const d of [-1, 1]) {
      out.push(ring(64, (q) => 0.085 + 0.025 * Math.cos(q * TAU * 8) * (0.5 + band(lv, d < 0 ? 0.2 : 0.5)), d * t * 0.3, d * 0.12, 0.02));
      out.push(ring(16, () => 0.035, 0, d * 0.12, 0.02));
    }
    out.push([[-0.035, -0.1], [0.035, -0.1], [0, -0.04], [-0.035, -0.1]]);
    const gap = 0.02 + 0.05 * bass;
    out.push([[-0.15, -0.2], [0.15, -0.2]]);
    for (let k = -3; k <= 3; k++) out.push([[k * 0.04, -0.17], [k * 0.04, -0.2 - gap]]);
    out.push(star(0, 0.25, 0.045 + 0.03 * band(lv, 0.7), t * 0.5, 5, 0.5));
    return out.map((p) => scaled(p, s));
  }
  // a marigold: three rings of petals, each swelling with its part of the music
  function marigold(lv, t, e, bass) {
    return [[12, 0.42, 0], [16, 0.3, 0.5], [20, 0.18, 1]]
      .map(([n, R, k]) => ring(n * 8, (q) => R * (0.82 + 0.18 * Math.abs(Math.cos(q * Math.PI * n))) * (1 + 0.25 * band(lv, 0.15 + k * 0.3) + 0.1 * bass), t * (k === 0.5 ? -0.15 : 0.1)))
      .concat([ring(24, () => 0.06 + 0.03 * bass, 0)]);
  }
  // a ki aura, Super Saiyan style (after the user's picture 2026-11-09): a tall flame round where the fighter would
  // stand, rounded below and rising to a point, three layers of it, tongues of energy streaming up both sides and
  // licking off the top; streaks of energy rising through it, sparks rising off it; it flares with the music
  function aura(lv, t, e, bass) {
    const out = [], cx = 0, cy = -0.12, flare = 0.6 + 0.8 * bass + 0.3 * e;
    for (const [s, n, sp, k] of [[0.62, 7, 2.6, 0], [0.82, 9, 3.4, 0.3], [1, 11, 4.2, 0.6]]) {
      const pts = [];
      for (let i = 0; i <= 200; i++) {
        const a = (i / 200) * TAU - Math.PI, up = Math.cos(a), dx = Math.sin(a);   // (a: from straight down, round; up: 1 at the top)
        const ry = up > 0 ? 0.62 * s * (1 + 0.25 * flare * Math.max(0, up) ** 8) : 0.28 * s, rx = 0.3 * s * (1 - 0.35 * Math.max(0, up) ** 2);   // (tall, to a point at the top)
        const tg = Math.abs(Math.sin(n * Math.abs(a) * 0.5 + t * sp + k * 7)) ** 6;   // (the tongues, running up from below on both sides)
        const amp = (0.04 + 0.12 * band(lv, (Math.abs(a) / Math.PI + k) % 1)) * flare * (0.25 + 0.75 * (up + 1) / 2) * s;
        pts.push([cx + dx * (rx + tg * amp * 0.3), cy + up * ry + tg * amp * (0.6 + 1.2 * Math.max(0, up))]);
      }
      out.push(pts);
    }
    // the flames' tips at the top, licking off and rising away
    for (let j = 0; j < 5; j++) {
      const f = (t * (0.7 + 0.15 * j) + j * 0.37) % 1, x = (j - 2) * 0.07 + 0.02 * Math.sin(t * 3 + j), y = cy + 0.55 + f * (0.35 + 0.2 * flare);
      const l = (0.1 + 0.08 * bass) * (1 - f);
      out.push([[x - 0.02 * (1 - f), y], [x + 0.01 * Math.sin(t * 6 + j), y + l], [x + 0.02 * (1 - f), y]]);
    }
    // streaks of energy rising through it
    for (let j = 0; j < 14; j++) {
      const f = (t * (0.5 + 0.13 * (j % 4)) + j * 0.618) % 1, x = Math.sin(j * 2.4) * 0.22 * (1 - 0.5 * f), y = cy - 0.25 + f * 0.85, l = 0.05 + 0.1 * band(lv, j / 14);
      out.push([[x, y], [x, y + l]]);
    }
    // sparks rising off it
    for (let j = 0; j < 10; j++) {
      const f = (t * (0.3 + 0.05 * j) + j * 0.41) % 1, x = Math.sin(j * 1.7 + f * 2) * (0.38 + 0.1 * Math.sin(j)), y = cy - 0.2 + f * 1.1;
      if (f < 0.9) out.push(ell(x, y, 0.008, 0.008, 6));
    }
    return out;
  }
  // an energy beam: a ball of it, and the beam from it, wider with the music, slowly swinging
  function beam(lv, t, e, bass) {
    const bx = -0.6, R = 0.1 + 0.08 * bass, w = 0.04 + 0.07 * bass + 0.05 * e;
    const out = [ring(48, (q) => R * (1 + 0.25 * band(lv, q)), t * 3, bx, 0), ring(32, () => R * 0.5, -t * 4, bx, 0)];
    const X = (x) => bx + R + ((x + 1) / 2) * 1.7;
    for (const s of [-1, 1]) out.push(line(60, (x) => [X(x), s * w * (1 + 0.25 * Math.sin(X(x) * 25 - t * 12))]));
    out.push(line(60, (x) => [X(x), 0.3 * w * Math.sin(X(x) * 40 - t * 16)]));
    return out.map((p) => turned(p, 0.25 * Math.sin(t * 0.3)));
  }
  // a lightning bolt in a ring
  function boltShape(lv, t, e, bass) {
    const s = 1 + 0.25 * bass;
    return [scaled([[0.1, 0.5], [-0.16, 0.02], [0, 0.02], [-0.12, -0.5], [0.2, 0.08], [0.03, 0.08], [0.18, 0.5], [0.1, 0.5]], s),
      ring(96, (q) => 0.6 + 0.06 * band(lv, q), t * 0.3)];
  }
  // five diamonds in a V, each bobbing and sized by its part of the music
  function diamonds(lv, t, e, bass) {
    return [0, 1, 2, 3, 4].map((k) => {
      const x = (k - 2) * 0.32, y = 0.12 - 0.1 * Math.abs(k - 2) + 0.04 * Math.sin(t * 2 + k), r = 0.08 + 0.12 * band(lv, k / 5 + 0.05) + 0.04 * bass;
      return [[x, y + r * 1.3], [x + r * 0.8, y], [x, y - r * 1.3], [x - r * 0.8, y], [x, y + r * 1.3]];
    });
  }
  // ---- the Zelda theme's: simple shapes of its things (StormAmp's own drawings, not the games' art)
  // a triangle, point up: base centred on (cx, yb), side s
  const tri = (cx, yb, s) => { const h = s * 0.866; return [[cx - s / 2, yb], [cx + s / 2, yb], [cx, yb + h], [cx - s / 2, yb]]; };
  // three golden triangles: each pushed out from the middle and swelling with its part of the
  // music, coming back together between beats
  function triangles(lv, t, e, bass) {               // (three golden triangles, held still: no swelling with the music)
    const s = 0.4, h = s * 0.866, out = [];
    [[0, 0, 0, 1], [-s / 2, -h, -0.87, -0.5], [s / 2, -h, 0.87, -0.5]].forEach(([cx, yb, dx, dy]) => {
      const ox = dx * 0.02, oy = dy * 0.02, c = [cx, yb + h / 3];
      for (const f of [1, 0.55]) out.push(tri(cx, yb, s).map(([x, y]) => [c[0] + (x - c[0]) * f + ox, c[1] + (y - c[1]) * f + oy]));
    });
    return out.map((p) => p.map(([x, y]) => [x, y + h * 0.35]));
  }
  // the Master Sword, point down (StormAmp's own drawing after the user's picture, 2026-11-09): the long blade and its
  // ridge, the golden triangles' mark, the crossguard's wings swept down and out with the gem, the collar, the grip
  // wrapped, the pommel to a point; a gleam running down the blade, and rays from its point as long as the music
  function sword(lv, t, e, bass) {
    const s = 0.58 * (1 + 0.1 * bass), out = [];
    out.push([[-0.078, 0.47], [-0.078, -0.84], [0, -0.99], [0.078, -0.84], [0.078, 0.47]], [[0, 0.44], [0, -0.92]]);
    out.push([[0, 0.4], [-0.035, 0.34], [0.035, 0.34], [0, 0.4]], [[-0.035, 0.34], [-0.06, 0.28], [-0.01, 0.28], [-0.035, 0.34]], [[0.035, 0.34], [0.01, 0.28], [0.06, 0.28], [0.035, 0.34]]);
    for (const k of [1, -1]) out.push([[k * 0.07, 0.63], [k * 0.2, 0.56], [k * 0.29, 0.4], [k * 0.19, 0.46], [k * 0.08, 0.47]]);   // (the guard's wings)
    out.push([[-0.08, 0.47], [0.08, 0.47]], [[0, 0.58], [0.032, 0.53], [0, 0.48], [-0.032, 0.53], [0, 0.58]]);           // (and the gem)
    out.push([[-0.065, 0.63], [0.065, 0.63], [0.065, 0.67], [-0.065, 0.67], [-0.065, 0.63]]);                            // (the collar)
    out.push([[-0.045, 0.67], [-0.045, 0.95]], [[0.045, 0.67], [0.045, 0.95]]);                                            // (the grip, wrapped)
    for (let k = 0; k < 4; k++) { const y = 0.67 + k * 0.07; out.push([[-0.045, y], [0.045, y + 0.07]], [[0.045, y], [-0.045, y + 0.07]]); }
    out.push([[-0.075, 0.95], [0.075, 0.95], [0.045, 0.99], [0, 1.07], [-0.045, 0.99], [-0.075, 0.95]]);                 // (the pommel)
    const gy = 0.4 - ((t * 0.5) % 1) * 1.2;
    out.push([[-0.1, gy + 0.03], [0.1, gy - 0.03]]);
    for (let k = 0; k < 7; k++) {
      const a = -Math.PI / 2 + (k - 3) * 0.32, L = 0.06 + 0.3 * band(lv, k / 7 + 0.03) ** 1.3;
      out.push([[0.08 * Math.cos(a), -0.99 + 0.08 * Math.sin(a)], [(0.08 + L) * Math.cos(a), -0.99 + (0.08 + L) * Math.sin(a)]]);
    }
    return out.map((p) => turned(p.map(([x, y]) => [x * s, (y - 0.03) * s]), 0.12 * Math.sin(t * 0.6)));
  }
  // the Hylian shield (StormAmp's own drawing after the user's picture, 2026-11-09): its outline and rim, the three
  // golden triangles (pulsing with the bass), the two silver hooks round them, the bird crest below, the rivets and
  // small triangles; swelling with the bass, swaying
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
  function shield(lv, t, e, bass) {
    const s = 0.72 * (1 + 0.08 * bass), m = 1 + 0.12 * bass + 0.08 * band(lv, 0.4), out = [HS_OUT.map(HS)];
    out.push(HS_OUT.map(([x, y]) => HS([600 + (x - 600) * 0.86, 760 + (y - 760) * 0.88])));                           // (the rim's inner edge)
    for (const tr of HS_TRI) out.push(tr.concat([tr[0]]).map(([x, y]) => HS([600 + (x - 600) * m, 505 + (y - 505) * m])));
    for (const p of [HS_HOOK, hsMir(HS_HOOK)]) out.push(p.map(HS));
    for (const p of HS_CREST) out.push(p.map(HS), hsMir(p).map(HS));
    for (const [x, y] of HS_DOTS) out.push(ell(...HS([x, y]), 0.025, 0.025, 12));
    for (const p of HS_PIPS) out.push(p.concat([p[0]]).map(HS));
    return out.map((p) => turned(p.map(([x, y]) => [x * s, y * s]), 0.08 * Math.sin(t * 0.5)));
  }
  // six medallions in a ring, turning: each as big as its part of the music, its own mark in it
  function medallions(lv, t, e, bass) {
    const out = [ring(36, () => 0.08 + 0.04 * bass, 0)];
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU + t * 0.2, cx = 0.48 * Math.cos(a), cy = 0.48 * Math.sin(a), r = 0.1 + 0.08 * band(lv, k / 6 + 0.05) + 0.03 * bass;
      out.push(ring(40, () => r, 0, cx, cy), star(cx, cy, r * 0.7, -t * 0.6 + k, k + 3, 0.45));
    }
    return out;
  }
  // two keys crossed: an ornate bow, the shaft and its teeth, swinging a little
  function keys(lv, t, e, bass) {
    const key = (k) => {
      const b = band(lv, 0.15 + k * 0.4);
      return [ring(60, (q) => 0.13 * (1 + 0.18 * Math.cos(q * TAU * 3)) * (1 + 0.25 * b), 0, 0, 0.4), ring(30, () => 0.05, 0, 0, 0.4),
        [[-0.025, 0.27], [-0.025, -0.55], [0.025, -0.55], [0.13, -0.55], [0.13, -0.48], [0.07, -0.48], [0.07, -0.44], [0.13, -0.44],
          [0.13, -0.37], [0.025, -0.37], [0.025, 0.27]], [[-0.07, 0.22], [0.07, 0.22]]];
    };
    const s = 1 + 0.12 * bass, sw = 0.08 * Math.sin(t * 0.8);
    return [...key(0).map((p) => turned(scaled(p, s), 0.55 + sw)), ...key(1).map((p) => turned(scaled(p, s), -0.55 - sw))];
  }
  // ---- Christmas's presents, and the Grinch's sort of things (StormAmp's own drawings)
  // a quadratic curve from a through b (its control) to c
  const qb = (a, b, c, n = 16) => Array.from({ length: n + 1 }, (_, i) => { const q = i / n, w = 1 - q;
    return [w * w * a[0] + 2 * w * q * b[0] + q * q * c[0], w * w * a[1] + 2 * w * q * b[1] + q * q * c[1]]; });
  // a box round (cx, cy), half-sizes w and h, and its ribbon each way
  const box = (cx, cy, w, h) => [[[cx - w, cy - h], [cx + w, cy - h], [cx + w, cy + h], [cx - w, cy + h], [cx - w, cy - h]],
    [[cx, cy - h], [cx, cy + h]], [[cx - w, cy], [cx + w, cy]]];
  // a bow sitting at (cx, cy): two loops (perking up by perk) and two tails
  const bow = (cx, cy, s, perk) => [about(ell(cx - s * 0.55, cy + s * 0.25, s * 0.55, s * 0.28, 24), cx, cy, -0.35 - perk),
    about(ell(cx + s * 0.55, cy + s * 0.25, s * 0.55, s * 0.28, 24), cx, cy, 0.35 + perk),
    [[cx, cy], [cx - s * 0.45, cy - s * 0.65]], [[cx, cy], [cx + s * 0.45, cy - s * 0.65]]];
  // a present: its lid lifting with the bass (sparkles getting out), its bow perking up with the music
  function present(lv, t, e, bass) {
    const s = 1 + 0.08 * bass, w = 0.32, out = box(0, -0.13, w, 0.26), lift = 0.015 + 0.13 * bass, tip = 0.12 * band(lv, 0.3);
    const ly = 0.13 + lift, lid = [[-w - 0.03, ly], [w + 0.03, ly], [w + 0.03, ly + 0.09], [-w - 0.03, ly + 0.09], [-w - 0.03, ly]];
    out.push(about(lid, 0, ly, tip), about([[0, ly], [0, ly + 0.09]], 0, ly, tip));
    bow(0, ly + 0.09, 0.13 * (1 + 0.3 * band(lv, 0.6)), 0.15 * Math.sin(t * 2.5)).forEach((p) => out.push(about(p, 0, ly, tip)));
    for (let k = 0; k < 5; k++) {
      const L = (0.02 + 0.18 * band(lv, 0.1 + k * 0.18)) * Math.min(1, lift * 9), a = Math.PI / 2 + (k - 2) * 0.4, x0 = (k - 2) * 0.12;
      if (L > 0.03) out.push([[x0, 0.14], [x0 + L * Math.cos(a), 0.14 + L * Math.sin(a)]]);
    }
    return out.map((p) => turned(scaled(p, s), 0.05 * Math.sin(t * 0.8)));
  }
  // three presents stacked, each jumping with its part of the music (those above with it)
  function presents(lv, t, e, bass) {
    const out = [];
    let up = 0;
    [[0, -0.36, 0.36, 0.15], [0.05, -0.06, 0.25, 0.15], [-0.02, 0.19, 0.15, 0.1]].forEach(([cx, cy, w, h], k) => {
      up += 0.07 * band(lv, 0.08 + k * 0.3) ** 1.4 + (k ? 0 : 0.03 * bass);
      const a = 0.06 * Math.sin(t * 0.9 + k * 2);
      box(cx, cy + up, w, h).forEach((p) => out.push(about(p, cx, cy + up, a)));
      if (k === 2) bow(cx, cy + up + h, 0.1, 0.1 * Math.sin(t * 2)).forEach((p) => out.push(about(p, cx, cy + up, a)));
    });
    return out;
  }
  // a heart (the usual curve), round (cx, cy), about s across each way
  const heart = (cx, cy, s, n = 72) => Array.from({ length: n + 1 }, (_, i) => { const a = (i / n) * TAU;
    return [cx + (s * 16 * Math.sin(a) ** 3) / 17, cy + (s * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))) / 17]; });
  // a small heart that grows three sizes, a size at a time, bursting the frame round it,
  // then shrinking back to begin again; beating with the bass
  function growingHeart(lv, t, e, bass) {
    const ph = (t / 2.4) % 4, f = Math.floor(ph), q = ph - f, pop = (x) => 1 - (1 - Math.min(1, x * 4)) ** 3;
    const size = f < 2 ? f + pop(q) : f === 2 ? 2 : 2 * (1 - (q < 0.5 ? 0 : (q - 0.5) * 2));
    const s = 0.13 * (1 + size) * (1 + 0.12 * bass + 0.05 * band(lv, 0.4)), out = [heart(0, 0, s), heart(0, 0, s * 0.7)];
    const burst = Math.max(0, size - 1.1), F = 0.27;      // (the frame: whole till the heart's past it, then flying apart)
    [[[-F, -F], [F, -F], 0, -1], [[F, -F], [F, F], 1, 0], [[F, F], [-F, F], 0, 1], [[-F, F], [-F, -F], -1, 0]].forEach(([a, b, dx, dy], k) => {
      const o = burst * 0.35, c = [(a[0] + b[0]) / 2 + dx * o, (a[1] + b[1]) / 2 + dy * o], spin = burst * (k % 2 ? 0.6 : -0.6);
      out.push(about([[a[0] + dx * o, a[1] + dy * o], [b[0] + dx * o, b[1] + dy * o]], c[0], c[1], spin));
    });
    return out;
  }
  // a Santa hat, its tip flopping over and swinging, the pompom fluffing up with the bass
  function santaHat(lv, t, e, bass) {
    const sw = 0.06 * Math.sin(t * 1.4) + 0.05 * band(lv, 0.3), tip = [0.36 + sw, 0.12 - 0.1 * Math.abs(sw)];
    const out = [qb([-0.3, -0.1], [-0.1, 0.62], tip, 24).concat(qb(tip, [0.12, 0.3], [0.3, -0.1], 16))];
    const fur = [];
    for (let i = 0; i <= 56; i++) { const x = -0.36 + (0.72 * i) / 56; fur.push([x, -0.1 + 0.024 * Math.sqrt(Math.abs(Math.sin(i * 0.45))) * (1 + 0.8 * band(lv, 0.25))]); }   // (fluffy: scalloped, fluffing up with the music)
    for (let i = 56; i >= 0; i--) { const x = -0.36 + (0.72 * i) / 56; fur.push([x, -0.28 - 0.024 * Math.sqrt(Math.abs(Math.sin(i * 0.45))) * (1 + 0.8 * band(lv, 0.5))]); }
    fur.push(fur[0]);
    out.push(fur, ring(36, (q) => (0.07 + 0.045 * bass) * (1 + 0.035 * Math.cos(q * TAU * 7 + t * 3)), t, tip[0], tip[1] - 0.04));
    return out.map((p) => scaled(p, 1.1, -0.05));
  }
  // a crooked tree, as in a storybook town: a wobbly trunk, a curl on top, baubles on drooping stalks
  function crookedTree(lv, t, e, bass) {
    const out = [], lean = 0.06 * Math.sin(t * 0.6);
    const at = (y) => 0.1 * Math.sin(y * 4.5 + 0.6) * (y + 0.55) + lean * (y + 0.55) ** 2;
    for (const d of [-1, 1]) out.push(line(30, (x) => { const y = -0.55 + (x + 1) * 0.45; return [at(y) + d * 0.03 * (1 - (y + 0.55) * 0.6), y]; }));
    const top = [at(0.35), 0.35], curl = [];
    for (let i = 0; i <= 50; i++) { const a = (i / 50) * TAU * 1.7 - Math.PI / 2, r = 0.16 * (1 - i / 60) * (1 + 0.2 * bass); curl.push([top[0] + 0.0 + r * Math.cos(a) * (i ? 1 : 0), top[1] + 0.16 + r * Math.sin(a)]); }
    out.push(curl);
    [[-0.1, -1], [0.08, 1], [0.24, -1]].forEach(([y, d], k) => {
      const x0 = at(y), end = [x0 + d * (0.22 + 0.06 * band(lv, 0.2 + k * 0.25)), y - 0.12 + 0.03 * Math.sin(t * 2 + k)];
      out.push(qb([x0, y], [x0 + d * 0.16, y + 0.12], end, 12), ring(24, () => 0.04 + 0.05 * band(lv, 0.15 + k * 0.3), 0, end[0], end[1] - 0.05));
    });
    return out;
  }

  // ---- more of Christmas's (2026-12-02, the user's ask; vizshapes.js XMAS_MORE, StormAmp's own drawings): a stocking, a
  // wreath, holly, mistletoe, a gingerbread man, a sleigh, a reindeer, and a bell (Waves had one, Flow hadn't). Each moved
  // as a whole (swinging, rocking, hopping), its small parts (berries, the nose, the bow) with the music
  const xmOf = (k) => VizShapes.XMAS_MORE[k];
  const xmPut = (P, s, dx, dy) => P.map(([x, y]) => [x * s + dx, y * s + dy]);
  const xmSpot = ([x, y, r], k = 1) => ring(20, () => r * k, 0, x, y);
  // a stocking hanging by its loop, swinging; its cuff's zigzag jumping with the music, a candy cane's hook peeping out
  function xmasStocking(lv, t, e, bass) {
    const X = xmOf("stocking"), a = 0.1 * Math.sin(t * 1.1) + 0.06 * bass * Math.sin(t * 3), up = 0.04 + 0.12 * bass;
    const out = X.fill.map(([p]) => shut(p));
    out.push(X.lines[0], X.lines[1], X.lines[2].map(([x, y], i) => [x, 0.7 + (y - 0.7) * (0.6 + 1.4 * band(lv, 0.1 + (i / X.lines[2].length) * 0.6))]));
    out.push(qb([0.02, 0.84], [0.02, 0.9 + up], [-0.06, 0.92 + up], 8).concat(qb([-0.06, 0.92 + up], [-0.14, 0.94 + up], [-0.13, 0.85 + up], 8)));   // (the cane's hook)
    return out.map((p) => xmPut(about(p, -0.29, 1.0, a), 0.72, 0.02, -0.12));
  }
  // a wreath turning a little to and fro, its berries swelling each with its part of the music, its bow perking up on the bass
  function xmasWreath(lv, t, e, bass) {
    const X = xmOf("wreath"), a = 0.08 * Math.sin(t * 0.6), s = 0.78 * (1 + 0.05 * bass), perk = 0.12 * bass + 0.05 * Math.sin(t * 2.2);
    const out = [shut(X.fill[0][0]), shut(X.hole), ...X.lines];
    X.fill.slice(1, 5).forEach(([p], i) => out.push(shut(about(p, 0, -0.66, (i % 2 ? -1 : 1) * perk))));
    out.push(shut(X.fill[5][0]));
    X.spots.forEach((b, i) => out.push(xmSpot(b, 1 + 0.9 * band(lv, 0.05 + (Math.floor(i / 3) / 5) * 0.8))));
    return out.map((p) => xmPut(turned(p, a), s, 0, 0));
  }
  // holly: each leaf nodding with its part of the music, the berries growing with the bass, the sprig rocking
  function xmasHolly(lv, t, e, bass) {
    const X = xmOf("holly"), out = [];
    X.fill.forEach(([p], i) => { const a = 0.12 * band(lv, 0.15 + i * 0.3) * (i % 2 ? -1 : 1) + 0.04 * Math.sin(t * 1.3 + i * 2);
      out.push(turned(shut(p), a), turned(X.lines[i], a)); });
    X.spots.forEach((b, i) => out.push(xmSpot(b, 1 + 0.45 * bass + 0.2 * band(lv, 0.5 + i * 0.15))));
    return out.map((p) => xmPut(turned(p, 0.08 * Math.sin(t * 0.7)), 0.8, 0, 0.04));
  }
  // mistletoe hanging from its bow, swaying; its leaves fluttering with the music, its berries with the bass
  function xmasMistletoe(lv, t, e, bass) {
    const X = xmOf("mistletoe"), a = 0.14 * Math.sin(t * 0.9) + 0.05 * bass, out = [];
    X.fill.forEach(([p], i) => {
      const leafAt = i >= 3 && i < 9 ? [[-0.3, -0.18], [-0.3, -0.18], [0.32, -0.2], [0.32, -0.2], [-0.06, 0.28], [0.08, 0.28]][i - 3] : null;
      out.push(shut(leafAt ? about(p, leafAt[0], leafAt[1], 0.18 * band(lv, 0.1 + (i - 3) * 0.13) * (i % 2 ? 1 : -1)) : p));
    });
    X.spots.forEach((b, i) => out.push(xmSpot(b, 1 + 0.6 * bass + 0.3 * band(lv, 0.3 + i * 0.1))));
    return out.map((p) => xmPut(about(p, 0, 0.74, a), 0.85, 0, -0.08));
  }
  // a gingerbread man dancing: rocking from foot to foot, hopping on the bass, his buttons popping with the music
  function gingerbreadMan(lv, t, e, bass) {
    const X = xmOf("gingerbread"), rock = 0.14 * Math.sin(t * 2.4), hop = 0.1 * bass, foot = Math.sin(t * 2.4) > 0 ? 0.34 : -0.34;
    const out = [shut(X.fill[0][0]), ...X.lines];
    X.spots.forEach((b, i) => out.push(xmSpot(b, i < 2 ? 1 : 1 + 0.7 * band(lv, 0.1 + i * 0.15))));
    return out.map((p) => xmPut(about(p, foot, -0.8, rock), 0.7, 0, -0.02 + hop));
  }
  // a sleigh flying: bobbing and pitching, its sack bouncing with the bass, wind lines streaming out behind it with the music
  function xmasSleigh(lv, t, e, bass) {
    const X = xmOf("sleigh"), out = [...X.fill.slice(0, 4).map(([p]) => shut(p)), ...X.lines];   // (the body, the runner, two struts; the swirl on its side)
    out.push(xmPut(shut(X.fill[4][0]), 1, 0, 0.05 * bass));
    for (let k = 0; k < 5; k++) {                                      // (the wind behind it)
      const y = -0.4 + k * 0.2, L = 0.1 + 0.45 * band(lv, 0.05 + k * 0.18), x0 = -0.8 - 0.05 * (k % 2), sh = (t * 1.5 + k * 0.37) % 1;
      out.push([[x0 - sh * 0.15, y], [x0 - sh * 0.15 - L, y]]);
    }
    const pitch = 0.06 * Math.sin(t * 1.2) - 0.05 * bass, bob = 0.05 * Math.sin(t * 1.6);
    return out.map((p) => xmPut(turned(p, pitch), 0.72, 0.06, bob));
  }
  // a reindeer's head nodding, its ears flicking, its nose glowing with the bass (rays round it on a beat)
  function reindeerHead(lv, t, e, bass) {
    const X = xmOf("reindeer"), blink = (t % 4.3) < 0.15 ? 0.15 : 1, out = [shut(X.fill[0][0]), ...X.antlers];
    X.eyes.forEach(([x, y, r]) => out.push(ell(x, y, r, r * blink, 20)));
    const nose = X.spots[0], k = 1 + 0.5 * bass;
    out.push(xmSpot(nose, k), xmSpot(nose, k * 0.55));
    if (bass > 0.3) for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + t, r0 = nose[2] * k + 0.03, r1 = r0 + 0.12 * bass;
      out.push([[nose[0] + r0 * Math.cos(a), nose[1] + r0 * Math.sin(a)], [nose[0] + r1 * Math.cos(a), nose[1] + r1 * Math.sin(a)]]); }
    const nod = 0.07 * Math.sin(t * 1.3) + 0.05 * band(lv, 0.2);
    return out.map((p) => xmPut(about(p, 0, -0.1, nod), 0.78, 0, -0.12));
  }
  // a bell ringing: swinging from its bow, its clapper swinging the other way, rings of sound going out on the bass
  function xmasBell(lv, t, e, bass) {
    const X = xmOf("bell"), sw = (0.22 + 0.25 * e) * Math.sin(t * 2.6), out = [shut(X.fill[0][0]), ...X.lines];
    const cl = [0.16 * Math.sin(t * 2.6 - 0.9), -0.36];
    out.push([[0, 0.3], [cl[0] * 0.7, cl[1] + 0.06]], ring(18, () => 0.055, 0, cl[0], cl[1]));
    const s = 0.95 * (1 + 0.05 * bass), body = out.map((p) => about(p, 0, 0.5, sw));
    bow(0, 0.52, 0.13 * (1 + 0.3 * band(lv, 0.4)), 0.1 * Math.sin(t * 2)).forEach((p) => body.push(p));
    if (bass > 0.15) for (const d of [-1, 1]) for (let k = 0; k < 2; k++) {        // (the sound: two arcs each side)
      const R = 0.5 + k * 0.13 + 0.15 * bass;
      body.push(Array.from({ length: 9 }, (_, i) => { const a = -0.45 + (i / 8) * 0.9; return [d * R * Math.cos(a), -0.08 + R * Math.sin(a)]; }));
    }
    return body.map((p) => xmPut(p, s, 0, -0.06));
  }

  // ---- KISS: the faces' paint, outlined (traced from pictures of it; StormAmp's own drawings)
  // a smooth curve through pts (Catmull-Rom), k steps between each; closed, or ending at its ends
  const smooth = (pts, k, closed) => {
    const n = pts.length, out = [], at = (i) => pts[closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))];
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
      for (let j = 0; j < k; j++) {
        const q = j / k, q2 = q * q, q3 = q2 * q;
        out.push([0, 1].map((m) => 0.5 * (2 * b[m] + (c[m] - a[m]) * q + (2 * a[m] - 5 * b[m] + 4 * c[m] - d[m]) * q2 + (3 * b[m] - a[m] - 3 * c[m] + d[m]) * q3)));
      }
    }
    out.push(closed ? out[0] : pts[n - 1]);
    return out;
  };
  const shut = (p) => p.concat([p[0]]);
  // (2026-11-25, the user: "The KISS faces in the KISS theme should never be distorted." Each face is its tracing, as
  // drawn at rest, made once; the music only moves it as a whole: it swells and shrinks evenly, sways, nods on the
  // bass and drifts a little. Nothing inside it moves on its own: no part stretched, flared, widened or opened.)
  const kissPose = (lv, t, bass) => ({ s: 1.12 + 0.08 * bass, a: 0.05 * Math.sin(t * 0.7) + 0.035 * bass * Math.sin(t * 2.3),
    dx: 0.025 * Math.sin(t * 0.37), dy: 0.02 * Math.sin(t * 1.1) + 0.03 * band(lv, 0.05) - 0.015 });
  const rigidly = (out, P) => { const c = Math.cos(P.a) * P.s, n = Math.sin(P.a) * P.s;
    return out.map((p) => p.map(([x, y]) => [P.dx + x * c - y * n, P.dy + x * n + y * c])); };
  // (function declarations, as SHAPES above names them: each face's picture made the first time it's drawn, kept)
  const kissPic = new Map();
  const kissDraw = (f, lv, t, bass, rest) => { let pic = kissPic.get(f); if (!pic) kissPic.set(f, (pic = rest()));
    return rigidly(pic, (f.pose || kissPose)(lv, t, bass)); };
  function kissStar(lv, t, e, bass) {
    return kissDraw(kissStar, lv, t, bass, () => VizShapes.KISS_FACES.starchild.map(shut));
  }
  function kissDemon(lv, t, e, bass) {
    return kissDraw(kissDemon, lv, t, bass, () => VizShapes.KISS_FACES.demon.map(shut));
  }
  function kissSpace(lv, t, e, bass) {
    return kissDraw(kissSpace, lv, t, bass, () => VizShapes.KISS_FACES.spaceman.map(shut));
  }
  function kissCat(lv, t, e, bass) {
    return kissDraw(kissCat, lv, t, bass, () => VizShapes.KISS_FACES.catman.map(shut));
  }

  function kissFox(lv, t, e, bass) {
    return kissDraw(kissFox, lv, t, bass, () => VizShapes.KISS_FACES.fox.map(shut));
  }

  // the KISS logo's letters
  const K_LOGO = [[[-0.681, 0.261], [-0.548, 0.261], [-0.548, 0.134], [-0.523, 0.140], [-0.496, 0.159], [-0.468, 0.192], [-0.451, 0.226], [-0.436, 0.259], [-0.303, 0.259], [-0.307, 0.231], [-0.323, 0.187], [-0.351, 0.131], [-0.379, 0.092], [-0.407, 0.064], [-0.373, 0.033], [-0.334, -0.013], [-0.301, -0.069], [-0.273, -0.136], [-0.257, -0.202], [-0.251, -0.260], [-0.398, -0.260], [-0.401, -0.213], [-0.412, -0.158], [-0.434, -0.102], [-0.468, -0.052], [-0.507, -0.019], [-0.546, -0.002], [-0.548, -0.260], [-0.681, -0.260]], [[-0.217, 0.261], [-0.064, 0.261], [-0.064, -0.263], [-0.217, -0.263]], [[0.099, 0.261], [0.239, 0.261], [0.163, 0.104], [0.327, 0.104], [0.174, -0.260], [-0.004, -0.260], [0.160, 0.046], [-0.032, 0.046]], [[0.434, 0.261], [0.579, 0.261], [0.518, 0.104], [0.682, 0.104], [0.573, -0.260], [0.407, -0.260], [0.530, 0.046], [0.337, 0.046]]];
  // the Zelda logo's letters (traced from the user's picture 2026-11-09: its outline, and the holes in it)
  const Z_LOGO = [[[-0.331, 0.45], [-0.317, 0.45], [-0.317, 0.422], [-0.359, 0.359], [-0.352, 0.331], [-0.049, 0.331], [-0.042, 0.345], [-0.028, 0.331], [0.162, 0.331], [0.176, 0.345], [0.176, 0.324], [0.12, 0.267], [0.127, -0.211], [0.141, -0.225], [0.169, -0.218], [0.211, -0.049], [0.246, 0.0], [0.246, -0.239], [0.26, -0.232], [0.26, -0.246], [0.281, -0.246], [0.289, -0.225], [0.296, 0.26], [0.289, 0.281], [0.246, 0.303], [0.239, 0.331], [0.422, 0.331], [0.457, 0.31], [0.479, 0.317], [0.5, 0.281], [0.521, 0.281], [0.584, 0.155], [0.598, -0.007], [0.612, -0.021], [0.676, 0.246], [0.661, 0.296], [0.626, 0.331], [0.781, 0.338], [0.894, -0.218], [0.95, -0.289], [0.739, -0.296], [0.725, -0.274], [0.774, -0.239], [0.774, -0.19], [0.753, -0.091], [0.739, -0.106], [0.739, -0.084], [0.725, -0.084], [0.661, -0.106], [0.64, -0.239], [0.676, -0.289], [0.5, -0.296], [0.521, -0.253], [0.57, -0.218], [0.556, -0.169], [0.549, -0.204], [0.5, -0.253], [0.408, -0.289], [-0.317, -0.289], [-0.345, -0.317], [-0.359, -0.408], [-0.387, -0.45], [-0.929, -0.443], [-0.507, 0.352], [-0.521, 0.373], [-0.774, 0.373], [-0.908, 0.232], [-0.95, 0.211], [-0.88, 0.436]],
    [[-0.366, 0.324], [-0.739, -0.338], [-0.739, -0.359], [-0.725, -0.359], [-0.739, -0.373], [-0.45, -0.373], [-0.31, -0.232], [-0.31, 0.26]],
    [[-0.028, 0.303], [-0.042, 0.296], [-0.049, 0.091], [-0.07, 0.106], [-0.12, 0.267], [-0.134, 0.26], [-0.148, 0.281], [-0.204, 0.267], [-0.197, 0.063], [-0.155, 0.063], [-0.141, 0.099], [-0.113, 0.127], [-0.099, 0.12], [-0.106, -0.077], [-0.127, -0.07], [-0.162, -0.007], [-0.204, -0.014], [-0.211, -0.197], [-0.19, -0.225], [-0.12, -0.218], [-0.077, -0.049], [-0.049, 0.0], [-0.035, 0.0], [-0.049, -0.014], [-0.042, -0.239], [-0.007, -0.246], [0.007, -0.225], [0.007, 0.274], [-0.007, 0.267], [0.0, 0.289]],
    [[0.415, 0.267], [0.415, 0.253], [0.394, 0.26], [0.394, -0.197], [0.422, -0.211], [0.443, -0.197], [0.486, -0.099], [0.493, 0.056], [0.457, 0.225]],
    [[0.718, 0.07], [0.683, 0.007], [0.711, -0.014], [0.69, -0.021], [0.739, -0.021], [0.725, 0.056], [0.711, 0.042]]];
  function zeldaLogo(lv, t, e, bass) {
    // (swelling a little with the bass, gently rocking; a second outline just inside, as Flow draws the KISS logo's)
    const s = 0.8 + 0.06 * bass + 0.03 * band(lv, 0.2), a = 0.04 * Math.sin(t * 0.7);
    return Z_LOGO.map((p) => turned(scaled(shut(p), s), a)).concat(Z_LOGO.map((p) => turned(scaled(shut(p), s * 0.985), a)));
  }
  // (the KISS logo as one piece too, 2026-11-25: its letters no longer jump on their own, so it keeps its shape)
  function kissLogo(lv, t, e, bass) { return kissDraw(kissLogo, lv, t, bass, () => K_LOGO.map(shut)); }
  kissLogo.pose = (lv, t, bass) => ({ s: 1.05 + 0.08 * bass, a: 0.04 * Math.sin(t * 0.8), dx: 0, dy: 0.02 * Math.sin(t * 0.9) });
  // (these keep their shape: Flow's bending motions held off while one's up or its trails still show: see firm, below)
  const RIGID = [kissStar, kissDemon, kissSpace, kissCat, kissFox, kissLogo, bfmvLogo, tdg2003, tdgLogo, tdg2018, tdg2024, ...instruments, ...tdgMotifs, ...powerCoins, ...rangerDrawings];

  // ---- Linkin Park: a broken hexagon, a candle, and the Reanimation pictures' winged mech and
  // honeycomb, and spray paint (StormAmp's own drawings)
  // a hexagon in six pieces, each pushed out by its part of the music, one now and then
  // jumping aside (a glitch); a second, smaller, turning the other way
  function brokenHex(lv, t, e, bass) {
    const out = [], rnd = seeded(Math.floor(t * 8) * 131 + 7);
    [[0.44 * (1 + 0.1 * bass), t * 0.15, 0.06], [0.22, -t * 0.3, 0.12]].forEach(([R, spin, gap], j) => {
      for (let k = 0; k < 6; k++) {
        const a0 = spin + (k * TAU) / 6 + gap, a1 = spin + ((k + 1) * TAU) / 6 - gap, mid = (a0 + a1) / 2;
        const push = 0.12 * band(lv, (k + j * 3) / 9 + 0.03) ** 1.3, g = rnd() < 0.08 + 0.3 * bass ? (rnd() - 0.5) * 0.14 : 0;
        const ox = push * Math.cos(mid) + g, oy = push * Math.sin(mid);
        out.push([[R * Math.cos(a0) + ox, R * Math.sin(a0) + oy], [R * Math.cos(a1) + ox, R * Math.sin(a1) + oy]]);
      }
    });
    return out;
  }
  // Reanimation mech traced in three-quarter view from the supplied reference.
  const MECH_ARMOR = [
    [[110,202],[136,177],[159,181],[176,196],[167,220],[118,233]],
    [[106,185],[121,190],[145,172],[150,150],[159,146],[161,166],[144,183],[134,202],[106,207]],
    [[110,228],[151,199],[190,202],[222,230],[226,277],[172,295],[118,313],[92,294]],
    [[100,255],[134,232],[162,237],[186,224],[213,239],[223,259],[187,254],[160,267],[132,253],[112,273]],
    [[124,248],[144,242],[158,256],[153,281],[135,294],[120,281]],
    [[181,205],[192,164],[231,148],[259,120],[285,136],[284,165],[249,198],[232,230]],
    [[202,174],[260,131],[273,141],[219,194],[198,197]],
    [[101,252],[77,256],[43,281],[34,321],[58,341],[88,333],[109,304]],
    [[236,204],[265,221],[282,251],[269,276],[243,275],[224,239]],
    [[246,249],[275,239],[303,262],[297,286],[277,303],[248,292],[232,270]],
    [[57,335],[78,336],[93,372],[75,404],[46,384],[37,357]],
    [[46,380],[75,393],[73,428],[49,462],[23,456],[31,424]],
    [[56,406],[76,423],[78,499],[60,519],[44,495],[46,455]],
    [[60,491],[78,497],[87,534],[78,546],[59,537],[51,508]],
    [[116,302],[167,283],[196,273],[224,281],[227,326],[194,353],[156,335],[102,347]],
    [[106,321],[139,309],[148,334],[142,359],[120,375],[101,351]],
    [[145,343],[169,325],[196,340],[184,379],[155,400],[141,380]],
    [[109,354],[146,382],[139,428],[121,459],[88,433],[89,393]],
    [[193,343],[219,327],[242,384],[226,423],[210,433],[183,388]],
    [[87,426],[118,443],[141,483],[138,534],[116,573],[77,564],[74,523]],
    [[199,416],[226,390],[244,434],[293,466],[332,483],[385,544],[375,577],[348,592],
      [293,541],[253,536],[219,574],[188,580],[184,548]],
    [[78,557],[113,559],[119,593],[88,605],[62,590]],
    [[226,568],[260,534],[291,532],[330,553],[350,603],[236,609],[218,597]],
    [[236,582],[284,568],[326,576],[342,595],[237,600]],
  ];
  const MECH_WING_STROKES = [
    [[62,274],[1,159],[20,142],[122,236]], [[57,247],[17,168],[26,162],[102,240]],
    [[169,180],[245,1],[277,20],[272,118],[252,134]], [[192,150],[250,18],[263,26],[261,73],[245,84],[228,132]],
    [[282,289],[393,404],[347,419],[243,353]], [[280,312],[350,378],[356,391],[340,405],[263,350]],
  ];
  function wingedMech(lv, t, e, bass) {
    const ripple = 5 * Math.sin(t * 4) * (0.4 + bass);
    const flag = [[313,104],[335,42],[360,43],[382,56],[390,73],[378,111],
      [357,141],[371,175 + ripple],[393,189 + ripple],[411,211 + ripple],
      [377,196],[346,183],[336,156],[347,118],[336,106],[313,104]];
    const paths = MECH_WING_STROKES.concat(MECH_ARMOR.map(shut), [flag,
      [[122,608],[314,103]], [[132,613],[322,107]], [[122,608],[132,613]],
      [[114,211],[132,204],[147,210]], [[126,257],[136,253],[139,273],[129,272]],
      [[165,321],[179,307],[178,288],[190,284],[192,309],[181,326]],
      [[238,384],[265,395],[282,414],[287,440],[275,456]]]);
    const scale = 1 + 0.035 * bass;
    return paths.map((path) => turned(path.map(([x, y]) => [(x - 202) * scale / 330, (307 - y) * scale / 330]),
      0.028 * Math.sin(t * 0.5)));
  }
  // meteors falling across, rough rocks with trails as long as the music
  function meteors(lv, t, e, bass) {
    const out = [], dx = -0.55, dy = -0.84;
    for (let k = 0; k < 5; k++) {
      const p = (t * 0.22 + k / 5) % 1, big = k === 0 ? 1.8 : 1, cx = 0.95 - k * 0.32 + dx * p * 2.2, cy = 0.95 + dy * p * 2.2;
      const r = (0.025 + 0.04 * band(lv, 0.1 + k * 0.18)) * big, rough = seeded(k * 97 + 3), bumps = Array.from({ length: 9 }, () => 0.75 + 0.5 * rough());
      out.push(ring(9, (q) => r * bumps[Math.round(q * 9) % 9], t * (k % 2 ? 1 : -1), cx, cy));
      const L = (0.12 + 0.45 * band(lv, 0.05 + k * 0.2)) * big;
      for (const o of [-0.6, 0, 0.6]) out.push([[cx - dy * o * r * 0.8, cy + dx * o * r * 0.8], [cx - dx * L * (1 - Math.abs(o) * 0.4) - dy * o * r, cy - dy * L * (1 - Math.abs(o) * 0.4) + dx * o * r]]);
    }
    return out;
  }
  // a candle: its flame flickering and rising with the bass, a soft glow round it as big as the music
  function candle(lv, t, e, bass) {
    const out = [[[-0.08, 0.04], [-0.08, -0.5], [0.08, -0.5], [0.08, 0.06]], qb([-0.08, 0.04], [0, 0.0], [0.08, 0.06], 10),
      [[0.06, 0.05], [0.065, -0.05], [0.07, 0.03]], [[0, 0.03], [0, 0.09]]];
    const hf = 0.16 + 0.12 * bass + 0.025 * Math.sin(t * 9) + 0.015 * Math.sin(t * 23), sw = 0.03 * Math.sin(t * 3.1) + 0.02 * band(lv, 0.5);
    for (const f of [1, 0.55]) out.push(Array.from({ length: 33 }, (_, i) => { const q = (i / 32) * TAU, up = (1 + Math.cos(q)) / 2;
      return [0.055 * f * Math.sin(q) * Math.abs(Math.sin(q / 2)) + sw * up, 0.09 + hf * f * up]; }));
    const glow = 0.2 + 0.12 * band(lv, 0.3) + 0.06 * bass;      // (a soft round glow, breathing with the music)
    out.push(ring(64, (q) => glow * (1 + 0.04 * Math.sin(q * TAU * 3 + t * 2)), t * 0.1, 0, 0.17), ring(64, () => glow * 1.25, 0, 0, 0.17));
    return out;
  }

  // ---- Bullet For My Valentine: a gun with smoke scrolling up from it (as in a guitar's inlay), a
  // heart in the sights, a heart shot through (StormAmp's own drawings)
  function smokingGun(lv, t, e, bass) { return VizShapes.BFMV.smoke(t, e, bass, lv); }   // (its curls each as big as their part of the music)
  function heartSights(lv, t, e, bass) { return VizShapes.BFMV.sights(t, e, bass); }
  function shotHeart(lv, t, e, bass) { return VizShapes.BFMV.shot(t, e, bass); }
  // spray paint (Meteora's graffiti): a can spraying Linkin Park's stencil logo on (the bracket frame round
  // the L and the P), piece by piece, turning to aim at each (its mist fanning out wider with the music);
  // then the paint dripping down and the speckles; held a while, then sprayed again
  const LP_STENCIL = [[[-0.668, 0.426], [-0.369, 0.426], [-0.369, -0.416], [-0.668, -0.416]],
    [[-0.354, -0.247], [-0.043, -0.247], [-0.043, -0.416], [-0.354, -0.416]],
    [[0.041, 0.426], [-0.119, 0.426], [-0.196, 0.413], [-0.244, 0.375], [-0.267, 0.319], [-0.272, 0.051], [-0.255, -0.018], [-0.209, -0.059], [-0.137, -0.079], [0.041, -0.079], [0.041, 0.089], [0.0, 0.089], [0.0, 0.273], [0.041, 0.273]],
    [[0.064, 0.426], [0.36, 0.426], [0.36, -0.416], [0.064, -0.416]],
    [[-0.974, 0.663], [-0.737, 0.663], [-0.737, 0.587], [-0.89, 0.587], [-0.89, 0.064], [-0.974, 0.064]],
    [[-0.604, 0.663], [0.314, 0.663], [0.314, 0.587], [-0.604, 0.587]],
    [[0.442, 0.663], [0.676, 0.663], [0.676, 0.064], [0.595, 0.064], [0.595, 0.587], [0.442, 0.587]],
    [[0.595, -0.069], [0.676, -0.069], [0.676, -0.663], [0.442, -0.663], [0.442, -0.592], [0.595, -0.592]],
    [[-0.604, -0.592], [0.314, -0.592], [0.314, -0.663], [-0.604, -0.663]],
    [[-0.974, -0.069], [-0.89, -0.069], [-0.89, -0.592], [-0.737, -0.592], [-0.737, -0.663], [-0.974, -0.663]]];
  const LP_DRIPS = [[-0.647, -0.416, -0.599], [-0.02, -0.079, -0.204], [0.138, -0.416, -0.663], [0.189, -0.416, -0.701], [0.261, -0.416, -0.752], [0.562, -0.663, -0.842]];
  const CAN = [[[-0.08, -0.22], [0.08, -0.22], [0.08, 0.18], [0.04, 0.235], [-0.04, 0.235], [-0.08, 0.18], [-0.08, -0.22]],
    [[-0.025, 0.235], [-0.025, 0.29], [0.025, 0.29], [0.025, 0.235]], [[-0.08, 0.07], [0.08, 0.07]], [[-0.08, -0.12], [0.08, -0.12]]];
  const loop = (p) => p.concat([p[0]]);
  const pathLen = (p) => { let L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return L; };
  // (the first f of a path, and where it's got to)
  const partway = (p, f) => {
    let left = pathLen(p) * f; const out = [p[0]];
    for (let i = 1; i < p.length; i++) {
      const d = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
      if (d >= left) { const u = d ? left / d : 0; out.push([p[i - 1][0] + (p[i][0] - p[i - 1][0]) * u, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * u]); return out; }
      left -= d; out.push(p[i]);
    }
    return out;
  };
  function sprayPaint(lv, t, e, bass) {
    const N = LP_STENCIL.length, SLOT = 0.55, cyc = N * SLOT + 1.2 + 3.5, ph = t % cyc, out = [];
    let pen = null, painting = false;
    for (let k = 0; k < N; k++) {
      const p = loop(LP_STENCIL[k]), t0 = k * SLOT, f = (ph - t0 - 0.12) / (SLOT - 0.12);       // (a moment to swing to it, then round it)
      if (f >= 1) out.push(p);
      else if (f > 0) { const q = partway(p, f); out.push(q); pen = q[q.length - 1]; painting = true; }
      else if (ph > t0) { const prev = k ? LP_STENCIL[k - 1][0] : [0, 0], nx = p[0], u = (ph - t0) / 0.12; pen = [prev[0] + (nx[0] - prev[0]) * u, prev[1] + (nx[1] - prev[1]) * u]; }
    }
    const dr = Math.min(1, Math.max(0, (ph - N * SLOT) / 1.2));
    if (dr > 0) {
      for (const [x, y0, y1] of LP_DRIPS) { const y = y0 + (y1 - y0) * dr; out.push([[x, y0], [x, y]], ring(8, () => 0.009, 0, x, y - 0.006)); }
      for (let k = 0; k < 22; k++) {                                // (the speckles round it)
        const hx = Math.abs(Math.sin(k * 12.9898) * 43758.5453) % 1, hy = Math.abs(Math.sin(k * 78.233) * 12345.678) % 1;
        const x = -1.1 + 1.9 * hx, y = -0.75 + 1.5 * hy;
        if (Math.abs(x + 0.15) < 0.78 && Math.abs(y) < 0.6 && k % 3) continue;
        out.push(ring(5, () => 0.004 + 0.008 * hy * dr, 0, x, y));
      }
    }
    // the can, off to the right, turned to aim at where it's spraying (else at the middle)
    const px = Math.min(1.42, aspectNow - 0.14), py = -0.72, aim = pen || [-0.05, 0.05];
    const ang = Math.atan2(aim[1] - py, aim[0] - px) - Math.PI / 2;
    const place = (pts) => turned(pts.map(([x, y]) => [x * 1.35, (y + 0.22) * 1.35]), ang).map(([x, y]) => [x + px, y + py]);
    out.push(...CAN.map(place));
    if (painting) {
      const nz = place([[0, 0.29]])[0], dir = Math.atan2(pen[1] - nz[1], pen[0] - nz[0]), D = Math.hypot(pen[0] - nz[0], pen[1] - nz[1]);
      for (let k = 0; k < 16; k++) {                                // (the mist, from the nozzle to the paint)
        const hsh = (Math.sin(k * 12.9898) * 43758.5453) % 1, q = (t * 2.2 + Math.abs(hsh)) % 1, sp = (Math.abs(hsh * 7) % 1 - 0.5) * (0.12 + 0.18 * band(lv, 0.3 + k * 0.03));
        out.push(ring(6, () => 0.005 + 0.012 * q, 0, nz[0] + q * D * Math.cos(dir + sp), nz[1] + q * D * Math.sin(dir + sp)));
      }
    }
    return out;
  }

  // a honeycomb, as behind the Reanimation pictures: each cell as big as its part of the music (the
  // bass in the middle)
  const hexAt = (cx, cy, r) => Array.from({ length: 7 }, (_, i) => { const a = (i * Math.PI) / 3 + Math.PI / 6; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
  function hexGrid(lv, t, e, bass) {
    const out = [], R = 0.085;
    for (let row = -5; row <= 5; row++) for (let col = -7; col <= 7; col++) {
      const cx = (col + (row & 1 ? 0.5 : 0)) * R * Math.sqrt(3), cy = row * R * 1.5, d = Math.hypot(cx / 1.3, cy);
      if (d > 0.62) continue;
      const b = band(lv, Math.min(0.95, 0.03 + (d / 0.62) * 0.85 + 0.04 * Math.sin(Math.atan2(cy, cx) * 3 + t)));
      out.push(hexAt(cx, cy, R * (0.25 + 0.68 * Math.min(1, b * 1.2))));
    }
    return out;
  }

  // ---- Deftones: White Pony's pony and Private Music's corn snake (traced from and drawn after the covers)
  const PONY = [[-0.293, 0.438], [-0.269, 0.381], [-0.228, 0.350], [-0.197, 0.333], [-0.182, 0.332], [-0.200, 0.322], [-0.163, 0.304], [-0.164, 0.293], [-0.178, 0.292], [-0.188, 0.281], [-0.189, 0.261], [-0.163, 0.226], [-0.128, 0.194], [-0.086, 0.194], [-0.036, 0.232], [0.001, 0.249], [0.029, 0.257], [0.075, 0.257], [0.108, 0.247], [0.171, 0.207], [0.219, 0.154], [0.237, 0.126], [0.292, 0.083], [0.343, 0.078], [0.374, 0.083], [0.392, 0.099], [0.396, 0.096], [0.392, 0.081], [0.369, 0.064], [0.375, 0.057], [0.401, 0.056], [0.376, 0.031], [0.396, 0.014], [0.394, 0.010], [0.365, -0.007], [0.340, -0.013], [0.335, -0.021], [0.344, -0.029], [0.333, -0.037], [0.296, -0.049], [0.244, -0.049], [0.207, -0.032], [0.192, -0.013], [0.188, 0.039], [0.181, 0.043], [0.171, 0.037], [0.175, 0.006], [0.167, -0.007], [0.136, -0.028], [0.136, -0.111], [0.128, -0.125], [0.126, -0.178], [0.139, -0.221], [0.104, -0.268], [0.087, -0.310], [0.087, -0.376], [0.078, -0.386], [0.085, -0.414], [0.083, -0.433], [0.074, -0.446], [0.053, -0.454], [0.022, -0.447], [0.022, -0.436], [0.033, -0.429], [0.029, -0.412], [0.039, -0.392], [0.039, -0.379], [0.029, -0.371], [0.031, -0.340], [0.029, -0.192], [-0.061, -0.107], [-0.100, -0.100], [-0.106, -0.106], [-0.113, -0.117], [-0.124, -0.169], [-0.172, -0.251], [-0.165, -0.269], [-0.163, -0.304], [-0.144, -0.333], [-0.129, -0.333], [-0.104, -0.317], [-0.085, -0.317], [-0.067, -0.338], [-0.076, -0.357], [-0.092, -0.360], [-0.101, -0.354], [-0.114, -0.365], [-0.125, -0.365], [-0.131, -0.371], [-0.114, -0.375], [-0.108, -0.368], [-0.100, -0.375], [-0.093, -0.412], [-0.097, -0.439], [-0.110, -0.450], [-0.128, -0.447], [-0.138, -0.418], [-0.161, -0.386], [-0.157, -0.361], [-0.178, -0.351], [-0.197, -0.310], [-0.228, -0.278], [-0.236, -0.250], [-0.237, -0.193], [-0.269, -0.129], [-0.271, -0.068], [-0.294, -0.025], [-0.296, 0.021], [-0.269, 0.063], [-0.269, 0.075], [-0.287, 0.154], [-0.303, 0.193], [-0.303, 0.212], [-0.311, 0.217], [-0.357, 0.156], [-0.368, 0.150], [-0.393, 0.151], [-0.414, 0.188], [-0.411, 0.211], [-0.381, 0.269], [-0.388, 0.325], [-0.372, 0.347], [-0.365, 0.371], [-0.379, 0.396], [-0.379, 0.422], [-0.368, 0.424], [-0.342, 0.396], [-0.332, 0.394], [-0.313, 0.401], [-0.304, 0.414], [-0.303, 0.433], [-0.294, 0.436]];
  // the pony standing as on the cover, its tail swishing with the music
  function whitePony(lv, t, e, bass) {
    const p = PONY.map(([x, y]) => {
      if (x > 0.2 && y < 0.11 && y > -0.06) y += 0.025 * Math.sin(t * 6 + x * 12) * (0.5 + band(lv, 0.5));     // (the tail)
      return [x * 1.25, y * 1.25 - 0.02];
    });
    return [smooth(p, 2, true)];
  }
  // the corn snake, as on Private Music's cover: coiled over the whole screen, a thick body looping over
  // itself (the parts nearer the head lying over the rest, hiding them), the tail thinning off; slithering,
  // swelling a little with the music; its head on the right, a red eye, the tongue flicking out with the bass
  const COIL = [[0.550, -0.556], [0.250, -0.475], [-0.125, -0.338], [-0.500, -0.188], [-0.844, -0.031], [-1.125, 0.125], [-1.219, 0.406], [-1.094, 0.656], [-0.844, 0.781], [-0.562, 0.719], [-0.344, 0.500], [-0.200, 0.219], [-0.156, -0.094], [-0.250, -0.388], [-0.438, -0.613], [-0.550, -0.844], [-0.469, -1.094], [-0.125, -1.156], [0.156, -0.988], [0.237, -0.688], [0.156, -0.375], [0.050, -0.075], [-0.050, 0.237], [-0.175, 0.550], [-0.263, 0.812], [-0.156, 1.000], [0.156, 1.050], [0.469, 0.875], [0.637, 0.562], [0.675, 0.263], [0.613, 0.013], [0.487, -0.175], [0.475, -0.338], [0.575, -0.438], [0.700, -0.463]];
  function cornSnake(lv, t, e, bass) {
    const sx = Math.min(2, aspectNow) * 0.9, sy = 0.98, W = 0.135 * (1 + 0.07 * band(lv, 0.3));
    const c0 = smooth(COIL.map(([x, y]) => [x * sx, y * sy]), 6), n = c0.length, len = [0];
    for (let i = 1; i < n; i++) len.push(len[i - 1] + Math.hypot(c0[i][0] - c0[i - 1][0], c0[i][1] - c0[i - 1][1]));
    const L = len[n - 1], nrm = [], C = [], w = [];
    for (let i = 0; i < n; i++) {
      const a = c0[Math.max(0, i - 1)], b = c0[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1, q = len[i] / L;
      nrm.push([-dy / d, dx / d]);
      const wig = 0.022 * Math.sin(len[i] * 5 - t * 2.4) * Math.min(1, q * 5) * (1 - q);              // (slithering; the head steady)
      C.push([c0[i][0] + nrm[i][0] * wig, c0[i][1] + nrm[i][1] * wig]);
      w.push(W * Math.min(1, q / 0.3) ** 0.85 * (q > 0.94 ? 1 - (q - 0.94) * 3 : 1));                  // (the tail thinning; the neck)
    }
    // (a side's point hidden under any part of the body further along, nearer the head)
    const hid = (p, i) => { for (let j = n - 1; j > i && len[j] - len[i] > 2.5 * W; j -= 2) if (Math.hypot(p[0] - C[j][0], p[1] - C[j][1]) < w[j] * 0.97) return true; return false; };
    const out = [];
    for (const sd of [1, -1]) {
      let run = [];
      for (let i = 0; i < n; i++) {
        const p = [C[i][0] + nrm[i][0] * w[i] * sd, C[i][1] + nrm[i][1] * w[i] * sd];
        if (hid(p, i)) { if (run.length > 1) out.push(run); run = []; } else run.push(p);
      }
      if (run.length > 1) out.push(run);
    }
    // the head: from the neck's sides, round the snout; the eye, the mouth, the tongue
    const h = C[n - 1], A = C[n - 5], ang = Math.atan2(h[1] - A[1], h[0] - A[0]), wn = w[n - 1];
    const at = (pts) => pts.map(([x, y]) => [h[0] + x * Math.cos(ang) - y * Math.sin(ang), h[1] + x * Math.sin(ang) + y * Math.cos(ang)]);
    out.push(at(smooth([[0, wn]].concat([[0.08, 0.125], [0.17, 0.115], [0.26, 0.08], [0.31, 0.03], [0.32, 0], [0.31, -0.03], [0.26, -0.08], [0.17, -0.115], [0.08, -0.125]].map(([x, y]) => [x * 1.3, y * 1.3]), [[0, -wn]]), 3)));
    out.push(at(ring(14, () => 0.03, 0, 0.235, 0.07)), at(ring(8, () => 0.012, 0, 0.24, 0.07)), at([[0.41, -0.013], [0.26, -0.06]]));
    const tl = 0.03 + 0.17 * bass * (0.6 + 0.4 * Math.sin(t * 18) ** 2);
    if (tl > 0.05) out.push(at([[0.415, -0.005], [0.415 + tl, -0.015], [0.415 + tl + 0.045, 0.008]]), at([[0.415 + tl, -0.015], [0.415 + tl + 0.04, -0.042]]));
    return out;
  }

  // ---- Deftones: Diamond Eyes' owl (drawn after the cover) and the self-titled album's skull (traced from it)
  const mirX = (pts) => pts.map(([x, y]) => [-x, y]);
  // the owl, wings raised as on the cover, beating slowly (bending at the wrist) and lifting with the bass; its heart-shaped
  // face, dark eyes (glinting like diamonds on a big beat), beak, and talons hanging
  function owl(lv, t, e, bass) {
    const a = 0.095 * Math.sin(t * 0.9) + 0.045 * bass, b2 = 0.08 * Math.sin(t * 0.9 - 0.7), out = [];    // (the wings beating slowly: the tips lagging)
    const flap = (pts) => pts.map(([x, y]) => { const k = Math.max(0, Math.min(1, (x - 0.22) / 0.25)); return about(about([[x, y]], 0.34, 0.72, b2 * k), 0.13, 0.2, a)[0]; });
    for (const d of [1, -1]) {
      const m = (pts) => (d > 0 ? pts : mirX(pts)), wing = (pts) => m(flap(pts));
      out.push(wing(smooth(OWL_WING, 3, true)), ...OWL_SHAFTS.map(wing));
      out.push(m(OWL_BODY.concat([[0.04, -0.35], [0.05, -0.46]])), m([[0.05, -0.46], [0.02, -0.5]]), m([[0.05, -0.46], [0.065, -0.505]]), m([[0.05, -0.46], [0.085, -0.49]]));
      out.push(m([[0.07, -0.02], [0.1, -0.1]]), m([[0.03, -0.12], [0.06, -0.2]]));                           // (the breast feathers)
      out.push(ell(d * 0.057, 0.284, 0.023, 0.027, 20), ell(d * 0.054, 0.289, 0.007, 0.009, 10));             // (the eyes)
      if (bass > 0.45) out.push(star(d * 0.055, 0.285, 0.012 + 0.08 * (bass - 0.45), t * 2, 4, 0.25));         // (the glint)
    }
    const face = OWL_FACE.concat(mirX(OWL_FACE.slice(1, -1)).reverse());
    out.push(smooth(face, 3, true), smooth(scaled(face, 1.1, -0.025), 3, true));                              // (the face, its rim)
    out.push(smooth([[-0.019, 0.25], [0, 0.234], [0.019, 0.25]], 2), [[-0.014, 0.245], [0, 0.202], [0.014, 0.245]]);                         // (the ridge, the beak)
    return out.map((p) => scaled(p, 0.95, -0.1));
  }
  // ---- Disturbed: the Guy (as on Ten Thousand Fists, his hood's void left out: just what glows in it)
  // an eye (a slanted slit: from its outer point along the top to the inner point, back along the bottom);
  // the grin's half width, its corners' and middle's heights
  const GUY_SLIT = [[0.215, 0.15], [0.15, 0.13], [0.09, 0.1], [0.04, 0.065], [0.075, 0.06], [0.13, 0.075], [0.185, 0.105]];
  const GUY_GRIN = { w: 0.19, top: -0.13, topEnd: -0.07, bot: -0.27, botEnd: -0.1 };
  // his eyes; his grin, the teeth parting a little with the bass
  function theGuy(lv, t, e, bass) {
    const out = [];
    for (const d of [1, -1]) {
      const eye = GUY_SLIT.map(([x, y]) => [d * x, y]);
      out.push(eye.concat([eye[0]]));                                                    // (the slit)
    }
    // the grin: its top and bottom curving up to the corners, the teeth between, clenched (a bite line), parting with the bass
    const G = GUY_GRIN, open = 0.012 + 0.06 * bass * bass, top = (x) => G.top + (G.topEnd - G.top) * (x / G.w) ** 2;
    const bot = (x) => G.bot - open + (G.botEnd - G.bot + open) * (x / G.w) ** 2, mid = (x) => (top(x) + bot(x)) / 2;
    const xs = Array.from({ length: 25 }, (_, i) => -G.w + (2 * G.w * i) / 24);
    out.push(xs.map((x) => [x, top(x)]).concat(xs.slice().reverse().map((x) => [x, bot(x)]), [[-G.w, top(-G.w)]]));
    out.push(xs.map((x) => [x, mid(x) + open / 2]), xs.map((x) => [x, mid(x) - open / 2]));
    for (let i = -6; i <= 6; i++) {
      const x = G.w * 0.96 * Math.sin((Math.PI / 2) * (i / 6.5));
      out.push([[x, top(x)], [x, mid(x) + open / 2]], [[x, mid(x) - open / 2], [x, bot(x)]]);
    }
    return out.map((p) => turned(scaled(p, 2.3 + 0.08 * bass, 0.06), 0.03 * Math.sin(t * 0.5)));
  }

  // ---- Silversun Pickups: their 2026 tour tees (StormAmp's own drawings after them, no logo or lettering): Tenterhooks'
  // plane seen from above, flying into an op-art tunnel, and the Giraffe tee's giraffe with wings (traced: below)
  // the plane's right half, nose up (the nose, the cowling, the wing out to its round tip and back, the tailplane, the tail)
  const SSP_PLANE = [[0, 0.6], [0.04, 0.585], [0.065, 0.54], [0.07, 0.3], [0.075, 0.25], [0.5, 0.215], [0.57, 0.205], [0.615, 0.18],
    [0.625, 0.145], [0.605, 0.11], [0.55, 0.09], [0.075, 0.07], [0.06, -0.1], [0.04, -0.36], [0.17, -0.37], [0.215, -0.39], [0.22, -0.43],
    [0.19, -0.455], [0.035, -0.46], [0, -0.5]];
  // the plane: banking gently, lifting with the bass, its propeller turning (faster with the music)
  function sspPlane(lv, t, e, bass) {
    const bank = 0.35 * Math.sin(t * 0.45), cb = Math.cos(bank), sb = Math.sin(bank), out = [];
    out.push(SSP_PLANE.concat(mirX(SSP_PLANE).reverse().slice(1)));
    out.push(ell(0, 0.33, 0.032, 0.085, 24), [[0, 0.24], [0, -0.3]]);                                         // (the canopy, the spine)
    for (const d of [1, -1]) out.push([[d * 0.42, 0.2], [d * 0.42, 0.095]], [[d * 0.42, 0.095], [d * 0.6, 0.11]]);   // (the ailerons)
    const p = t * (14 + 30 * e), L = 0.21 * (0.85 + 0.15 * band(lv, 0.2));
    out.push([[-L * Math.cos(p), 0.62], [L * Math.cos(p), 0.62]], ell(0, 0.615, 0.03, 0.022, 12));           // (the propeller, the spinner)
    if (e > 0.2) out.push(ell(0, 0.62, L, 0.012, 32));                                                        // (its blur)
    const s = 0.95 + 0.1 * bass, lift = 0.04 * bass;
    return out.map((pts) => turned(pts.map(([x, y]) => [x * cb * s, (y + x * sb * 0.2 + lift - 0.05) * s]), 0.05 * Math.sin(t * 0.3)));
  }
  // the op-art tunnel: rounded squares rushing out from the middle (faster with the music), warped like the tee's checks,
  // each swelling with its part of the music, and spokes bending through them
  function sspTunnel(lv, t, e, bass) {
    const out = [], N = 10, go = (t * (0.18 + 0.35 * e)) % 1;
    for (let k = 0; k < N; k++) {
      const q = (k + go) / N, R = 0.04 + 1.05 * q * q, wob = 0.05 + 0.07 * bass;
      out.push(ring(120, (f) => {
        const a = f * TAU, sq = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) ** -0.7;
        return R * sq * (1 + wob * Math.sin(a * 4 + t * 1.3 + q * 7) + 0.15 * band(lv, q * 0.8));
      }, 0));
    }
    for (let i = 0; i < 16; i++) {
      const a0 = (i / 16) * TAU + t * 0.08;
      out.push(line(24, (x) => { const r = 0.05 + 0.75 * (x + 1); const a = a0 + 0.22 * Math.sin(r * 5 - t * 1.6); return [r * Math.cos(a), r * Math.sin(a)]; }));
    }
    return out;
  }
  // the giraffe with wings (2026-11-26: traced from the user's picture of the Giraffe tee's art, vizshapes SSP_GIRAFFE_LINES;
  // it had been StormAmp's own sketch): held whole, swelling a little with the bass, as the band logos are
  // ---- the Christian theme's (2026-11-28; vizshapes HOLY, StormAmp's own drawings). The cross upright and still, never
  // turned or bent (out of KIND: no theme motion), only swelling a little with the bass; the rest as logos
  function holyCross(lv, t, e, bass) { const s = Math.min(0.95, aspectNow * 0.95 * 0.55) * (1 + 0.03 * bass); return VizShapes.HOLY.cross.map((P) => shut(P.map(([x, y]) => [x * s, y * s]))); }
  function holyDove(lv, t, e, bass) { return (holyDove.f || (holyDove.f = lpLogo(VizShapes.HOLY.dove, 0.95)))(lv, t, e, bass); }
  function holyFish(lv, t, e, bass) { return (holyFish.f || (holyFish.f = lpLogo(VizShapes.HOLY.fish, 0.95)))(lv, t, e, bass); }
  function holyThorns(lv, t, e, bass) { return (holyThorns.f || (holyThorns.f = lpLogo(VizShapes.HOLY.thorns, 0.95)))(lv, t, e, bass); }
  function holyHands(lv, t, e, bass) { return (holyHands.f || (holyHands.f = lpLogo(VizShapes.HOLY.hands, 0.95)))(lv, t, e, bass); }
  function chiRho(lv, t, e, bass) { return (chiRho.f || (chiRho.f = lpLogo(VizShapes.HOLY.chiRho, 0.95)))(lv, t, e, bass); }
  function sspGiraffe(lv, t, e, bass) { return (sspGiraffe.f || (sspGiraffe.f = lpLogo(SSP_GIRAFFE_LINES, 1.33)))(lv, t, e, bass); }   // (1.4x the first 0.95, the user's ask 2026-11-27)

  // ---- Dragon Ball Z (StormAmp's own drawings): the spirit bomb, little orbs of energy rising into it; a round
  // space pod, hovering, its thrusters with the bass; a time machine, time rings rippling out from it; the Majin M,
  // its aura crackling with the music
  function spiritBomb(lv, t, e, bass) {
    // (after the user's picture, 2026-11-09: the great orb high up, glowing, its edge rippling with the music; little
    // orbs of energy rising from all round below, drawn up into it faster as they near, shrinking as they're taken in)
    const cy = 0.34, R = 0.44 * (1 + 0.06 * bass), out = [];
    out.push(ring(160, (q) => R * (1 + 0.05 * band(lv, q) * Math.sin(q * TAU * 9 + t * 2.5) ** 2), t * 0.15, 0, cy));
    out.push(ring(120, () => R * 0.9, -t * 0.1, 0, cy), ring(90, () => R * (0.78 + 0.04 * band(lv, 0.4)), t * 0.2, 0, cy));
    out.push(ring(60, () => R * (0.45 + 0.08 * bass), -t * 0.3, 0, cy));                    // (its bright heart)
    for (let k = 0; k < 22; k++) {
      const f = (t * (0.08 + 0.02 * Math.sin(k * 2.3) + 0.04 * e) + k * 0.618) % 1, a = k * 2.39996, g = f * f;
      const x0 = 0.95 * Math.cos(a) * (0.6 + 0.4 * Math.abs(Math.sin(k * 5.1))), y0 = -0.95 + 0.6 * Math.abs(Math.sin(k * 3.7));
      const x1 = 0.55 * x0, y1 = cy - R * 0.6, x = x0 + (x1 - x0) * g + 0.02 * Math.sin(t * 1.3 + k), y = y0 + (y1 - y0) * g;
      const r = (0.018 + 0.022 * band(lv, k / 22)) * (1 - 0.8 * Math.max(0, (f - 0.75) / 0.25));
      out.push(ring(16, () => r, 0, x, y), ring(10, () => r * 0.45, 0, x, y));             // (each little orb, and its glow)
    }
    return out;
  }
  function saiyanPod(lv, t, e, bass) {
    // (redrawn after the user's picture, 2026-11-09: a round pod, a little tall, seen from a little above; two
    // grooves round its lid near the top, a seam below the middle with round lights along it, an arched doorway at
    // the front with a ramp down from it, four short legs with round feet. The lights glow with the music)
    const cy = 0.12 + 0.02 * Math.sin(t * 0.9), R = 0.33, RY = 0.35, k = 0.22, out = [];
    out.push(ell(0, cy, R, RY, 120));                                                                    // (the pod)
    const lat = (h, from = -1, to = 1) => { const w = R * Math.sqrt(Math.max(0, 1 - (h / RY) ** 2));     // (a line round it, at height h)
      return line(60, (x) => { const xx = from + ((x + 1) / 2) * (to - from), c = Math.sqrt(Math.max(0, 1 - xx * xx)); return [xx * w, cy + h - k * w * c]; }); };
    out.push(lat(0.22), lat(0.25));                                                                      // (the lid's grooves)
    out.push(lat(-0.07, -1, 0.42), lat(-0.07, 0.86, 1));                                                 // (the seam, broken by the doorway)
    const hl = -0.15, wl = R * Math.sqrt(1 - (hl / RY) ** 2);
    for (let i = 0; i < 6; i++) {                                                                        // (the round lights along it)
      const p = -1.25 + i * 0.36; if (Math.abs(p - 0.6) < 0.2) continue;                                 // (none where the doorway is)
      const x = wl * Math.sin(p), y = cy + hl - k * wl * Math.cos(p), c = Math.cos(p), r = 0.035 * (1 + 0.5 * band(lv, 0.05 + i * 0.12));
      out.push(ell(x, y, r * Math.max(0.35, c), r, 20));
    }
    // the doorway: an arch from the seam to near the bottom
    const dx = 0.2, dw = 0.075, top = cy - 0.1, bot = cy - 0.3;
    out.push(line(30, (x) => { const a = ((x + 1) / 2) * Math.PI; return [dx + dw * Math.cos(a), top + dw * 0.9 * Math.sin(a)]; }));
    out.push([[dx - dw, top], [dx - dw, bot]], [[dx + dw, top], [dx + dw, bot]]);
    // the ramp: from the doorway's foot down to the ground, slats across it
    const g = cy - 0.56, r0 = [dx - dw, bot], r1 = [dx + dw, bot], r2 = [dx + dw + 0.2, g], r3 = [dx - dw + 0.13, g];
    out.push([r0, r3, r2, r1]);
    for (let s = 1; s < 5; s++) { const f = s / 5; out.push([[r0[0] + (r3[0] - r0[0]) * f, r0[1] + (r3[1] - r0[1]) * f], [r1[0] + (r2[0] - r1[0]) * f, r1[1] + (r2[1] - r1[1]) * f]]); }
    // the legs (three seen; the fourth behind the ramp), round feet, a strut between two
    for (const [x0, x1, yb, fg] of [[-0.22, -0.3, cy - 0.27, g], [-0.04, -0.05, cy - 0.34, g + 0.05], [0.28, 0.4, cy - 0.21, g + 0.03]]) {
      out.push([[x0 - 0.018, yb], [x1 - 0.018, fg + 0.02]], [[x0 + 0.018, yb], [x1 + 0.018, fg + 0.02]]);
      out.push(ell(x1, fg + 0.012, 0.055, 0.016, 24));
    }
    out.push([[-0.27, cy - 0.38], [-0.05, cy - 0.42]]);
    return out;
  }
  function shenron(lv, t, e, bass) {
    // A long coiled body with a spiky mane, belly plates, four clawed legs, and a raised head with antlers.
    // It slithers along itself, the whiskers waving and the body swelling with the music)
    const out = [], N = 140, ph = t * 0.6;
    // (its head up at the top, near the middle, looking out; its body coiling round below it, all in the frame)
    const sp = (s) => { const a = Math.PI / 2 - 0.45 - s * 2.3 * Math.PI, r = 1 - 0.5 * s, wob = 0.03 * Math.sin(s * 26 - ph * 3);
      return [0.52 * r * Math.cos(a) + wob * Math.cos(a), -0.12 + 0.46 * r * Math.sin(a) + wob * Math.sin(a)]; };
    const P = [], NR = [], W = [];
    for (let i = 0; i <= N; i++) {
      const s = i / N, p = sp(s), q = sp(Math.min(1, s + 0.002)), o = sp(Math.max(0, s - 0.002));
      const tx = q[0] - o[0], ty = q[1] - o[1], l = Math.hypot(tx, ty) || 1;
      P.push(p); NR.push([-ty / l, tx / l]); W.push(0.08 * (1 - 0.75 * s) * (1 + 0.15 * bass + 0.1 * band(lv, s * 0.5)));
    }
    const side = (k) => P.map((p, i) => [p[0] + NR[i][0] * W[i] * k, p[1] + NR[i][1] * W[i] * k]);
    out.push(side(1), side(-1));                                                                        // (its body)
    for (let i = 4; i < N; i += 4) out.push([[P[i][0] - NR[i][0] * W[i], P[i][1] - NR[i][1] * W[i]], [P[i][0] - NR[i][0] * W[i] * 0.2, P[i][1] - NR[i][1] * W[i] * 0.2]]);   // (belly plates)
    for (let i = 3; i < N - 4; i += 5) {                                                                 // (the mane's spikes)
      const a = [P[i][0] + NR[i][0] * W[i], P[i][1] + NR[i][1] * W[i]], j = i + 3, b = [P[j][0] + NR[j][0] * W[j], P[j][1] + NR[j][1] * W[j]];
      const m = (i + j) >> 1, hgt = W[m] * (0.7 + 0.3 * Math.sin(i + ph * 4));
      out.push([a, [P[m][0] + NR[m][0] * (W[m] + hgt), P[m][1] + NR[m][1] * (W[m] + hgt)], b]);
    }
    for (const s of [0.13, 0.22, 0.45, 0.55]) {                                                          // (four legs, clawed)
      const i = Math.round(s * N), p = [P[i][0] - NR[i][0] * W[i], P[i][1] - NR[i][1] * W[i]], n = NR[i];
      const tg = [n[1], -n[0]], kn = [p[0] - n[0] * 0.11 + tg[0] * 0.05, p[1] - n[1] * 0.11 + tg[1] * 0.05], ft = [kn[0] - n[0] * 0.04 - tg[0] * 0.07, kn[1] - n[1] * 0.04 - tg[1] * 0.07];
      out.push([p, kn, ft]);
      for (const c of [-0.6, 0, 0.6]) { const ca = Math.atan2(-tg[1], -tg[0]) + c; out.push([ft, [ft[0] + 0.035 * Math.cos(ca), ft[1] + 0.035 * Math.sin(ca)]]); }
    }
    { const f = [P[N - 1][0] - P[N][0], P[N - 1][1] - P[N][1]], l = Math.hypot(f[0], f[1]) || 1, d = [-f[0] / l, -f[1] / l], n = [-d[1], d[0]], p = P[N];   // (the tail's fin)
      out.push([[p[0] + n[0] * 0.04, p[1] + n[1] * 0.04], [p[0] + d[0] * 0.07, p[1] + d[1] * 0.07], [p[0] - n[0] * 0.04, p[1] - n[1] * 0.04]]); }
    // the head: facing on from the body's front end, its jaw opening a little with the bass
    const h = P[0], fw = [P[0][0] - P[3][0], P[0][1] - P[3][1]], fl = Math.hypot(fw[0], fw[1]) || 1, fx = fw[0] / fl, fy = fw[1] / fl;
    const up = fx < 0 ? -1 : 1;                                                                        // (its brow kept on top, whichever way it faces)
    const HS = 1.7, at = (x, y) => [h[0] + (fx * x - fy * y * up) * HS, h[1] + (fy * x + fx * y * up) * HS], jaw = 0.012 + 0.03 * bass;   // (HS: the head's size)
    out.push([[-0.06, 0.054], [-0.015, 0.091], [0.049, 0.097], [0.099, 0.065], [0.15, 0.043], [0.205, 0.041],
      [0.228, 0.026], [0.222, 0.01], [0.12, 0.005]].map(([x, y]) => at(x, y)));   // (brow and snout)
    out.push([[-0.02, -0.06], [0.06, -0.05], [0.14, -0.03 - jaw], [0.2, -0.01 - jaw], [0.12, -0.005]].map(([x, y]) => at(x, y)));                 // (the jaw)
    out.push(shut([[0.045, 0.067], [0.08, 0.054], [0.063, 0.043], [0.049, 0.049]].map(([x, y]) => at(x, y))));
    for (const sg of [1, -1]) {
      const root = -0.018 + 0.027 * sg, tip = -0.18 + 0.024 * sg;
      out.push([[root, 0.078], [root - 0.055, 0.137], [tip + 0.039, 0.158], [tip, 0.185]].map(([x, y]) => at(x, y)),
        [[tip + 0.048, 0.154], [tip + 0.025, 0.213]].map(([x, y]) => at(x, y)));
      out.push(line(24, (x) => { const f = (x + 1) / 2; return at(0.203 + 0.12 * Math.sin(Math.PI * f) - 0.28 * f,
        sg * (0.022 + 0.115 * f) + 0.042 * Math.sin(f * 5 + t * 2.2 + sg) * f * (1 + band(lv, 0.1))); }));
    }
    return out;
  }
  function timeMachine(lv, t, e, bass) {
    const y = 0.03 * Math.sin(t * 1.2), out = [];
    out.push(ell(0, y, 0.44, 0.15, 72));                                                                 // (its body)
    out.push(line(40, (x) => { const a = ((x + 1) / 2) * Math.PI; return [0.04 + 0.19 * Math.cos(a), y + 0.08 + 0.17 * Math.sin(a)]; }));   // (the glass dome)
    out.push([[-0.15, y + 0.08], [0.23, y + 0.08]]);
    for (const s of [1, -1]) {
      out.push([[-0.41, y + 0.03 * s], [-0.55, y + 0.02 * s], [-0.55, y + 0.12 * s], [-0.39, y + 0.09 * s]]);   // (its thrusters, and their flames)
      out.push([[-0.56, y + 0.07 * s], [-0.6 - 0.32 * band(lv, 0.04), y + 0.07 * s]]);
      out.push([[s * 0.2, y - 0.13], [s * 0.3, y - 0.3]], [[s * 0.25, y - 0.3], [s * 0.35, y - 0.3]]);   // (its legs)
    }
    for (let k = 0; k < 3; k++) { const f = (t * 0.35 + k / 3) % 1, rx = (0.5 + 0.5 * f) * (1 + 0.1 * band(lv, 0.2 + k * 0.2)); out.push(ell(0, y, rx, rx * 0.28, 64)); }
    return out;
  }
  // (the Majin M, traced from the user's picture 2026-11-09: two blades from the peaks to a point, a notch
  // between them, a hooked leg each side)
  const MAJIN_M = [[-0.46, 0.011], [-0.452, -0.061], [-0.426, -0.12], [-0.378, -0.141], [-0.332, -0.122], [-0.316, -0.061], [-0.316, 0.024], [-0.324, 0.13], [-0.346, 0.237], [-0.38, 0.335], [-0.293, 0.237], [-0.199, 0.117], [-0.106, -0.016], [0.0, -0.168], [0.106, -0.016], [0.199, 0.117], [0.293, 0.237], [0.38, 0.335], [0.346, 0.237], [0.324, 0.13], [0.316, 0.024], [0.316, -0.061], [0.332, -0.122], [0.378, -0.141], [0.426, -0.12], [0.452, -0.061], [0.46, 0.011], [0.5, -0.061], [0.489, -0.136], [0.447, -0.173], [0.372, -0.186], [0.298, -0.17], [0.253, -0.122], [0.242, -0.029], [0.242, 0.104], [0.239, 0.13], [0.16, -0.029], [0.08, -0.189], [0.0, -0.335], [-0.08, -0.189], [-0.16, -0.029], [-0.239, 0.13], [-0.242, 0.104], [-0.242, -0.029], [-0.253, -0.122], [-0.298, -0.17], [-0.372, -0.186], [-0.447, -0.173], [-0.489, -0.136], [-0.5, -0.061], [-0.46, 0.011]];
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
  const majoraLines = () => {
    const out = [];
    for (const p of mjBoth(MJ_SOCKET_R).concat(mjBoth(MJ_RED_R))) out.push(p.map(MJ));                    // (the eye sockets; the red of the face)
    out.push([[562, 410], [585, 600], [600, 610], [615, 600], [638, 410]].map(MJ));                         // (the lines down the nose)
    out.push([[530, 735], [600, 668], [670, 735]].map(MJ));                                                  // (the point over the chin)
    for (const s of [1, -1]) {
      const m = (x) => 600 + s * (x - 600);
      out.push([[m(722), 340], [m(740), 315], [m(758), 340], [m(722), 340]].map(MJ));                        // (the band's shapes: a triangle, a ring, a triangle)
      out.push(ell(...MJ([m(800), 326]), 0.022, 0.017, 14));
      out.push([[m(845), 315], [m(880), 315], [m(862), 342], [m(845), 315]].map(MJ));
    }
    for (let k = 0; k < 6; k++) for (const x of [583, 617]) out.push(ell(...MJ([x, 580 + k * 52]), 0.006, 0.006, 6));   // (the dots)
    return out;
  };
  const MJ_EYE = MJ([790, 530]);                                                                             // (the right eye's middle; the left's mirrored)
  // the Keaton mask (Zelda; StormAmp's own drawing after the user's picture, 2026-11-09): a fox's head from the front,
  // two tall pointed ears (their dark tips marked off, twitching with the music), full cheeks, two closed smiling eyes,
  // the snout coming forward to a diamond nose; bobbing, its head tilting
  function keaton(lv, t, e, bass) {
    const y0 = 0.03 * Math.sin(t * 0.9), tw = 0.05 * bass + 0.04 * band(lv, 0.2), out = [];
    const half = (sx, tip) => [[0, 0.4], [sx * 0.17, 0.43], tip, [sx * 0.44, 0.33], [sx * 0.52, 0.1], [sx * 0.49, -0.12], [sx * 0.37, -0.33], [sx * 0.19, -0.46], [0, -0.51]];
    const tipR = [0.44 + tw, 0.98 + tw * 0.5], tipL = [-0.44 - tw, 0.98 + tw * 0.5];
    out.push(half(1, tipR), half(-1, tipL));                                                                     // (the head's outline, an ear in each half)
    for (const [sx, tp] of [[1, tipR], [-1, tipL]]) {
      const a = [sx * 0.17, 0.43], b = [sx * 0.44, 0.33], m = (p) => [p[0] + (tp[0] - p[0]) * 0.7, p[1] + (tp[1] - p[1]) * 0.7];
      out.push([m(a), m(b)], [[sx * 0.23, 0.4], [tp[0] * 0.85 + sx * 0.04, tp[1] * 0.85]]);                       // (the dark tip marked off; the ear's fold)
      const pts = []; for (let i = 0; i <= 14; i++) { const an = Math.PI * 0.12 + (i / 14) * Math.PI * 0.76; pts.push([sx * 0.2 + 0.1 * Math.cos(an), 0.13 + 0.1 * Math.sin(an)]); }
      out.push(pts);                                                                                               // (the eye, closed, smiling)
    }
    out.push([[-0.1, 0.02], [-0.17, -0.2], [0, -0.32], [0.17, -0.2], [0.1, 0.02]]);                               // (the snout)
    const ns = 1 + 0.25 * bass;
    out.push([[0, -0.06 * ns - 0.06], [0.06 * ns, -0.13], [0, -0.13 - 0.07 * ns], [-0.06 * ns, -0.13], [0, -0.06 * ns - 0.06]]);   // (the nose)
    return out.map((p) => turned(p.map(([x, y]) => [x * 0.8, y * 0.8 + y0 - 0.12]), 0.1 * Math.sin(t * 0.45)));
  }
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
  // Mario (StormAmp's own drawings after the user's pictures, 2026-11-09): the M, jumping with the bass; Bowser's
  // emblem, glaring (its eyes flaring with the music); the super star, bobbing, its eyes, sparkling on the beat; the
  // fire flower, its rings pulsing; a coin, spinning; a ? block, bumped up by the bass and a coin popping out
  function marioM(lv, t, e, bass) {
    const j = 0.12 * bass ** 1.5, s = 0.66 * (1 + 0.05 * bass), m = MARIO_M.map(([x, y]) => [x * s, y * s + j]);
    const out = [shut(m), shut(m.map(([x, y]) => [x * 1.08, (y - j) * 1.08 + j]))];
    for (let k = 0; k < 9; k++) { const x = -0.6 + k * 0.15, L = 0.04 + 0.25 * band(lv, k / 9 + 0.03); out.push([[x, -0.62 + j * 0.3], [x, -0.62 - L]]); }   // (the ground below it, as the music)
    return out.map((p) => turned(p, 0.05 * Math.sin(t * 0.6)));
  }
  function bowserMark(lv, t, e, bass) {
    const s = 0.62 * (1 + 0.08 * bass), sc = (p) => p.map(([x, y]) => [x * s, y * s]);
    const out = [shut(sc(BOWSER)), shut(sc(BOWSER_MOUTH))];
    for (const eye of BOWSER_EYES) {                                          // (each eye, and its glare inside it, flaring with the music)
      const a = sc(eye), cx = a.reduce((q, p) => q + p[0], 0) / a.length, cy = a.reduce((q, p) => q + p[1], 0) / a.length, g = 0.35 + 0.35 * bass;
      out.push(shut(a), shut(a.map(([x, y]) => [cx + (x - cx) * g, cy + (y - cy) * g])));
    }
    return out.map((p) => turned(p, 0.04 * Math.sin(t * 0.7)));
  }
  function superStar(lv, t, e, bass) {
    const y0 = 0.05 * Math.sin(t * 2.2), s = 0.72 * (1 + 0.08 * bass), sp = 0.15 * Math.sin(t * 0.8);
    const st = STAR5(0.78, 0.36), soft = [];
    for (let i = 0; i < 10; i++) {                                            // (its points rounded off)
      const a = st[i], b = st[(i + 1) % 10];
      for (let k = 0; k < 6; k++) { const f = k / 6; soft.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]); }
    }
    const sm = soft.map((p, i) => { const a = soft[(i + 59) % 60], b = soft[(i + 1) % 60]; return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4]; });
    const out = [shut(sm), shut(sm.map(([x, y]) => [x * 0.88, y * 0.88 - 0.006]))];
    for (const ex of [-0.1, 0.1]) out.push(ell(ex, 0.0, 0.04, 0.12 * (1 - 0.8 * Math.max(0, Math.sin(t * 1.3) - 0.96) / 0.04), 20));   // (its eyes, now and then a blink)
    for (let k = 0; k < 10; k++) {                                            // (sparkling: rays as long as the music)
      const a = Math.PI / 2 + (k * Math.PI) / 5, L = 0.05 + 0.25 * band(lv, k / 10 + 0.02) * (k % 2 ? 0.6 : 1), r0 = k % 2 ? 0.45 : 0.86;
      out.push([[r0 * Math.cos(a), r0 * Math.sin(a) - 0.06], [(r0 + L) * Math.cos(a), (r0 + L) * Math.sin(a) - 0.06]]);
    }
    return out.map((p) => turned(p.map(([x, y]) => [x * s, y * s + y0]), sp));
  }
  function fireFlower(lv, t, e, bass) {
    const hy = 0.22, p1 = 1 + 0.06 * bass, p2 = 1 + 0.1 * band(lv, 0.3), out = [];
    out.push(ell(0, hy, 0.6 * p1, 0.46 * p1, 64), ell(0, hy, 0.44 * p2, 0.33 * p2, 56), ell(0, hy, 0.26, 0.19, 44));
    for (const ex of [-0.1, 0.1]) out.push(ell(ex, hy + 0.01, 0.025, 0.08, 14));
    out.push([[-0.05, hy - 0.46], [-0.05, -0.75]], [[0.05, hy - 0.46], [0.05, -0.75]]);   // (the stem)
    for (const sx of [-1, 1]) {
      const sw = 0.04 * Math.sin(t * 1.5 + sx), leaf = [];
      for (let k = 0; k <= 20; k++) { const f = k / 20; leaf.push([sx * (0.05 + 0.75 * f), -0.72 + 0.28 * f * f + 0.14 * Math.sin(Math.PI * f) + sw * f]); }
      for (let k = 20; k >= 0; k--) { const f = k / 20; leaf.push([sx * (0.05 + 0.75 * f), -0.72 + 0.28 * f * f - 0.08 * Math.sin(Math.PI * f) + sw * f]); }
      out.push(leaf, leaf.slice(0, 21).map(([x, y], k) => [x, y - 0.11 * Math.sin((Math.PI * k) / 20)]));
    }
    for (let k = 0; k < 6; k++) {                                             // (flames flickering up off it)
      const f = (t * 0.8 + k / 6) % 1, x = 0.5 * Math.sin(k * 2.3 + t * 0.4), y = hy + 0.45 + f * 0.4, r = 0.035 * (1 - f) * (1 + bass);
      if (r > 0.003) out.push(ell(x, y, r, r * 1.4, 10));
    }
    return out;
  }
  function coin(lv, t, e, bass) {
    const c = Math.cos(t * 1.8), w = 0.42 * Math.abs(c) + 0.02, H = 0.58 * (1 + 0.05 * bass), th = 0.06 * Math.sqrt(1 - c * c), out = [];
    out.push(ell(0, 0, w, H, 60), ell(th * Math.sign(c || 1), 0, w, H, 60), ell(0, 0, w * 0.78, H * 0.8, 52));
    const bw = 0.06 * Math.abs(c), bh = 0.32 * (1 + 0.2 * bass);
    out.push([[-bw, -bh], [bw, -bh], [bw, bh], [-bw, bh], [-bw, -bh]]);
    for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU + t, L = 0.04 + 0.18 * band(lv, k / 8 + 0.04); out.push([[0.7 * Math.cos(a), 0.7 * Math.sin(a)], [(0.7 + L) * Math.cos(a), (0.7 + L) * Math.sin(a)]]); }
    return out;
  }
  function qBlock(lv, t, e, bass) {
    const bump = 0.12 * bass * bass, S = 0.48, out = [], at = (p) => p.map(([x, y]) => [x * S, y * S + bump - 0.05]);
    const sq = [[-1, -0.88], [-1, 0.88], [-0.88, 1], [0.88, 1], [1, 0.88], [1, -0.88], [0.88, -1], [-0.88, -1], [-1, -0.88]];
    out.push(at(sq), at(sq.map(([x, y]) => [x * 0.93, y * 0.93])), at(shut(Q_MARK)), at(shut(Q_DOT)));
    for (const cx of [-0.8, 0.8]) for (const cy of [-0.8, 0.8]) out.push(at(ell(cx, cy, 0.07, 0.07, 12)));
    const cy = 0.62 + bump * 2.5;                                             // (a coin popping up out of it with the bass)
    if (bass > 0.35) { const w = 0.12 * Math.abs(Math.cos(t * 6)) + 0.01; out.push(ell(0, cy, w, 0.16, 24), [[0, cy - 0.09], [0, cy + 0.09]]); }
    return out;
  }
  // more of Mario's (2026-11-10, after the user's pictures; Peach's Castle from the user's 3D print model): Luigi's L,
  // jumping with the bass; the super mushroom, bouncing; Peach's Castle, its windows lit by the music (the Koopa shell
  // and the piranha plant taken out, the user: 2026-11-10)
  const LUIGI_L = [[123, 67], [221, 67], [213, 364], [404, 354], [407, 450], [136, 450]].map(([x, y]) => [(x - 265) * 0.0041, -(y - 258.5) * 0.0041]);   // (the user's picture, 2026-11-10)
  const arc = (cx, cy, rx, ry, a0, a1, n = 32) => { const p = []; for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; p.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); } return p; };
  function luigiL(lv, t, e, bass) {
    const j = 0.12 * bass ** 1.5, s = 0.85 * (1 + 0.05 * bass), m = LUIGI_L.map(([x, y]) => [x * s, y * s + j]);
    const out = [shut(m), shut(m.map(([x, y]) => [x * 1.08, (y - j) * 1.08 + j]))];
    for (let k = 0; k < 9; k++) { const x = -0.6 + k * 0.15, L = 0.04 + 0.25 * band(lv, k / 9 + 0.03); out.push([[x, -0.78 + j * 0.3], [x, -0.78 - L]]); }   // (the ground below it, as the music)
    return out.map((p) => turned(p, 0.05 * Math.sin(t * 0.6)));
  }
  function superMushroom(lv, t, e, bass) {
    const out = [], sq = 1 + 0.08 * bass;
    out.push(arc(0, 0, 1, 0.98, -0.22, Math.PI + 0.22, 60));                                  // (its cap)
    out.push([[-0.97, -0.21], [-0.85, -0.36], [-0.61, -0.51]], [[0.97, -0.21], [0.85, -0.36], [0.61, -0.51]]);
    out.push(ell(0, 0.47, 0.49 * sq, 0.47 * sq, 48));                                          // (its spots)
    for (const sx of [-1, 1]) out.push([[sx * 0.8, 0.56], [sx * 0.75, 0.42], [sx * 0.76, 0.28], [sx * 0.8, 0.1], [sx * 0.88, -0.07], [sx * 0.97, -0.21]]);
    out.push(arc(0, -0.86, 0.61, 0.58, 0.39, Math.PI - 0.39, 24));                            // (the top of its stem, under the cap)
    out.push([[-0.61, -0.51], [-0.62, -0.68], [-0.57, -0.86], [-0.35, -0.97], [0, -0.99], [0.35, -0.97], [0.57, -0.86], [0.62, -0.68], [0.61, -0.51]]);
    const blink = 1 - 0.9 * Math.max(0, Math.sin(t * 1.1) - 0.97) / 0.03;
    for (const ex of [-0.2, 0.21]) out.push(ell(ex, -0.545, 0.045, 0.165 * blink, 18));        // (its eyes, now and then a blink)
    const hop = 0.12 * bass * bass, st = 1 - 0.06 * bass;
    return out.map((q) => q.map(([x, y]) => [x * 0.78 / st, (y + 1) * 0.78 * st - 0.85 + hop]));
  }
  // Peach's Castle from the front (traced from the user's model): its tower, its window, its roofs; its towers at
  // the corners; the door, the bridge
  const PC = (p) => p.map(([x, y]) => [(x - 210) / 175, (165 - y) / 175]);
  const PEACH_PARTS = [
    [[172, 68], [176, 45], [190, 22], [210, 5], [230, 22], [244, 45], [248, 68]],                         // (the tower's roof)
    [[172, 68], [170, 100], [160, 100], [160, 108], [175, 108], [175, 125], [155, 140], [152, 150], [165, 150], [165, 170], [148, 170], [148, 182]],
    [[248, 68], [250, 100], [262, 100], [262, 108], [245, 108], [245, 125], [265, 140], [270, 150], [255, 150], [255, 170], [275, 170], [275, 182]],
    [[148, 182], [105, 205]], [[275, 182], [328, 205]],                                                    // (the roof down to the towers)
    [[42, 320], [42, 205], [55, 188], [72, 178], [90, 188], [105, 205], [105, 320]],                       // (the corner towers at the front)
    [[328, 320], [328, 205], [342, 188], [360, 176], [376, 188], [390, 205], [390, 320]],
    [[42, 215], [22, 192], [10, 205], [6, 320]], [[390, 215], [394, 205], [397, 320]],                    // (the ones behind)
    [[105, 210], [328, 210]], [[105, 228], [165, 228]], [[255, 228], [328, 228]],
    [[160, 320], [160, 250], [172, 215], [210, 182], [248, 215], [260, 250], [260, 320]],                 // (the door, its arch)
    [[190, 320], [190, 250], [200, 236], [210, 232], [220, 236], [230, 250], [230, 320]],
    [[180, 320], [180, 296], [270, 296], [270, 320]], [[195, 296], [195, 320]], [[255, 296], [255, 320]], // (the bridge)
  ].map(PC);
  function peachCastle(lv, t, e, bass) {
    const out = PEACH_PARTS.slice(), w = 0.035 + 0.02 * bass;
    out.push(ell(0, (165 - 85) / 175, w * 1.3, w * 1.3, 24));                                  // (her window up the tower)
    for (const [x, y] of [[72, 245], [72, 280], [360, 245], [360, 280], [130, 250], [290, 250]]) {   // (its windows, lit by the music)
      const [cx, cy] = PC([[x, y]])[0], k = 0.6 + 0.8 * band(lv, (x / 400) * 0.6 + 0.05);
      out.push(shut([[cx - 0.025, cy - 0.05 * k], [cx + 0.025, cy - 0.05 * k], [cx + 0.025, cy + 0.03 * k], [cx, cy + 0.05 * k], [cx - 0.025, cy + 0.03 * k]]));
    }
    const tip = PC([[210, 5]])[0];
    for (let k = 0; k < 8; k++) { const a = Math.PI / 2 + (k - 3.5) * 0.22, L = 0.03 + 0.18 * band(lv, k / 8 + 0.03), r0 = 0.08;   // (rays off its tip, as the music)
      out.push([[tip[0] + r0 * Math.cos(a), tip[1] + r0 * Math.sin(a)], [tip[0] + (r0 + L) * Math.cos(a), tip[1] + (r0 + L) * Math.sin(a)]]); }
    return out.map((q) => turned(q.map(([x, y]) => [x * 0.85, y * 0.85 - 0.05]), 0.02 * Math.sin(t * 0.5)));
  }
  // Top Gun (2026-11-10, for Danger Zone): its logo (after the user's picture: the wings, their stripes, the letters,
  // the star), the stripes streaking out with the music, the star pulsing; the F-14 Tomcat from above (traced from
  // the user's 3D print kit, its wings spread), banking, its afterburners lit by the bass, vapour off its wingtips;
  // four of them in a diamond
  const F14_TOP = [[0.001,0.95],[-0.034,0.86],[-0.066,0.7],[-0.082,0.357],[-0.169,0.35],[-0.326,-0.07],[-0.89,-0.313],[-0.941,-0.461],[-0.925,-0.467],[-0.249,-0.377],[-0.239,-0.544],[-0.428,-0.781],[-0.428,-0.951],[-0.207,-0.816],[-0.191,-0.871],[-0.172,-0.877],[-0.172,-0.922],[-0.159,-0.922],[-0.143,-0.874],[-0.104,-0.874],[-0.082,-0.8],[0.001,-0.8],[0.081,-0.8],[0.104,-0.871],[0.142,-0.874],[0.158,-0.922],[0.171,-0.922],[0.171,-0.877],[0.19,-0.874],[0.206,-0.816],[0.431,-0.951],[0.431,-0.784],[0.238,-0.541],[0.248,-0.377],[0.94,-0.467],[0.889,-0.313],[0.325,-0.07],[0.168,0.35],[0.081,0.357],[0.065,0.706],[0.037,0.85],[0.001,0.946],[0.001,0.95]];
  const F14_CANOPY = [[-0.015,0.584],[-0.028,0.571],[-0.047,0.533],[-0.053,0.507],[-0.053,0.424],[-0.034,0.302],[-0.021,0.257],[-0.008,0.232],[0.008,0.232],[0.024,0.264],[0.037,0.315],[0.056,0.456],[0.056,0.482],[0.046,0.533],[0.037,0.559],[0.014,0.584]];
  const F14_TAILS = [[[-0.159,-0.539],[-0.159,-0.924]],[[0.159,-0.539],[0.159,-0.924]]];
  const TG = (p) => p.map(([x, y]) => [(x - 400) / 375, -(y - 150) / 375]);
  const TG_LETTERS = [
    [[200, 47], [264, 47], [264, 66], [242, 66], [242, 150], [222, 150], [222, 66], [200, 66]],                                 // T
    [[269, 47], [305, 47], [315, 57], [315, 140], [305, 150], [269, 150], [259, 140], [259, 57]], [[279, 66], [296, 66], [296, 132], [279, 132]],   // O
    [[322, 47], [366, 47], [376, 57], [376, 105], [366, 115], [341, 115], [341, 150], [322, 150]], [[341, 66], [356, 66], [356, 96], [341, 96]],   // P
    [[406, 47], [441, 47], [451, 57], [451, 84], [432, 84], [432, 66], [416, 66], [416, 132], [432, 132], [432, 114], [424, 114], [424, 99], [453, 99], [453, 140], [443, 150], [406, 150], [396, 140], [396, 57]],   // G
    [[459, 47], [478, 47], [478, 132], [496, 132], [496, 47], [515, 47], [515, 140], [505, 150], [469, 150], [459, 140]],     // U
    [[522, 47], [541, 47], [560, 100], [560, 47], [579, 47], [579, 150], [560, 150], [541, 97], [541, 150], [522, 150]],     // N
  ].map((p) => shut(TG(p)));
  // (each stripe: its top, its bottom; on the left wing its outer end at the top and the bottom, on the right the same)
  const TG_STRIPES = [[75, 93, 67, 82, 734, 723], [105, 120, 84, 97, 717, 707], [132, 147, 101, 112, 700, 691]];
  function topGunLogo(lv, t, e, bass) {
    const out = TG_LETTERS.slice();
    out.push(shut(TG([[47, 47], [200, 47], [200, 66], [59, 66]])), shut(TG([[579, 47], [752, 47], [740, 66], [579, 66]])));   // (the bar across the top)
    TG_STRIPES.forEach(([y0, y1, a, b, c, d], k) => {                                        // (the stripes, streaking out with the music)
      const L = 40 * band(lv, 0.05 + k * 0.12), R = 40 * band(lv, 0.11 + k * 0.12);
      out.push(shut(TG([[a - L, y0], [212, y0], [212, y1], [b - L, y1]])), shut(TG([[589, y0], [c + R, y0], [d + R, y1], [589, y1]])));
    });
    out.push(shut(TG([[118, 159], [372, 159], [376, 177], [128, 177]])), shut(TG([[400, 159], [681, 159], [669, 177], [396, 177]])));   // (the bar under them)
    const s = 1 + 0.15 * bass, st = [];
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = (i % 2 ? 19 : 47) * s; st.push([386 + q * Math.cos(a), 206 + q * Math.sin(a)]); }
    out.push(shut(TG(st)));
    return out.map((p) => p.map(([x, y]) => [x * 1.05, y * 1.05 + 0.08]));
  }
  // an F-14 from above (nose up), at (x, y), s its size, bank: its tilt; its afterburners (as long as `burn`), the
  // vapour off its wingtips (as long as `vap`)
  function tomcat(x, y, s, bank, burn, vap, t) {
    const out = [F14_TOP, F14_CANOPY, ...F14_TAILS].map((p) => p.map(([px, py]) => [px * (1 - 0.25 * Math.abs(bank)), py]));
    for (const sx of [-1, 1]) {
      const nx = sx * 0.165, L = 0.12 + 0.5 * burn, fl = 0.03 * Math.sin(t * 40 + sx);
      out.push([[nx - 0.05, -0.93], [nx + fl, -0.93 - L], [nx + 0.05, -0.93]], [[nx - 0.025, -0.93], [nx - fl, -0.93 - L * 0.55], [nx + 0.025, -0.93]]);
      out.push([[sx * 0.93 * (1 - 0.25 * Math.abs(bank)), -0.47], [sx * 0.93 * (1 - 0.25 * Math.abs(bank)), -0.47 - vap]]);
    }
    return out.map((p) => turned(p, bank * 0.3).map(([px, py]) => [x + px * s, y + py * s]));
  }
  function f14Tomcat(lv, t, e, bass) {
    const bank = Math.sin(t * 0.35), y = 0.04 * Math.sin(t * 0.9);
    return tomcat(0.06 * Math.sin(t * 0.5), y, 0.75, bank, bass, 0.1 + 0.4 * band(lv, 0.5), t);
  }
  function tomcatFormation(lv, t, e, bass) {
    const out = [], bank = 0.5 * Math.sin(t * 0.3);
    for (const [fx, fy, k] of [[0, 0.42, 0], [-0.46, -0.02, 1], [0.46, -0.02, 2], [0, -0.46, 3]]) {   // (lead, the wings, the slot)
      const dx = 0.03 * Math.sin(t * 0.7 + k * 1.7), dy = 0.03 * Math.sin(t * 0.9 + k * 2.3);
      out.push(...tomcat(fx + dx, fy + dy, 0.36, bank, bass * (0.8 + 0.2 * band(lv, 0.1 + k * 0.2)), 0.25 * band(lv, 0.3 + k * 0.15), t + k));
    }
    return out;
  }
  // ---- ten more themes' (2026-11-10): StormAmp's own simple drawings. Pokémon: a Poké Ball, a thunderbolt;
  // Sonic: a gold ring turning, a chaos emerald; Doom: a spiked orb, hellfire; Star Wars: the Death Star, a TIE
  // fighter, two lightsabers crossed; Metallica: a throwing star (and the thunderbolt); Pink Floyd: a prism and its
  // rainbow, a heartbeat; AC/DC: the thunderbolt, a bell; Valentine's Day: hearts, a heart and its arrow; St
  // Patrick's Day: a shamrock, a pot of gold; ANZAC Day: a poppy, the sun coming up at dawn
  function pokeBall(lv, t, e, bass) {
    const R = 0.82, b = 0.25, out = [ell(0, 0, R, R, 64)];
    for (const y of [0.035, -0.035]) out.push([[-R * 0.999, y], [-b, y]], [[b, y], [R * 0.999, y]]);
    const k = 1 + 0.35 * bass;
    out.push(ell(0, 0, b, b, 32), ell(0, 0, 0.13 * k, 0.13 * k, 24), arc(0, 0, R * 0.8, R * 0.8, 2.0, 2.6, 10));
    return out.map((p) => turned(p, 0.2 * Math.sin(t * 1.3) * (0.4 + bass)));
  }
  const BOLT = [[-0.12, 0.95], [0.42, 0.95], [0.1, 0.2], [0.42, 0.2], [-0.3, -0.95], [-0.04, -0.1], [-0.36, -0.1]];
  function thunderBolt(lv, t, e, bass) {
    const s = 0.9 * (1 + 0.06 * bass), out = [shut(BOLT.map(([x, y]) => [x * s, y * s]))];
    for (let k = 0; k < 6; k++) {                                                            // (crackling off it, with the music)
      const a = (k / 6) * TAU + t * 0.7, L = 0.08 + 0.3 * band(lv, k / 6 + 0.04), r0 = 0.6, p = [];
      for (let i = 0; i <= 3; i++) { const rr = r0 + (L * i) / 3, aa = a + (i % 2 ? 0.08 : -0.08) * (i ? 1 : 0); p.push([Math.cos(aa) * rr, Math.sin(aa) * rr * 1.25]); }
      out.push(p);
    }
    return out;
  }
  function sonicRing(lv, t, e, bass) {
    const spin = t * 1.8, w = Math.max(0.08, Math.abs(Math.cos(spin))), R = 0.68 * (1 + 0.05 * bass), out = [];
    for (const k of [1, 0.76]) out.push(ell(0, 0, R * k * w, R * k, 60));
    if (w > 0.5) out.push(arc(0, 0, R * 0.88 * w, R * 0.88, 1.9, 2.9, 12));
    for (let k = 0; k < 4; k++) {                                                            // (sparkles round it, with the music)
      const a = (k / 4) * TAU + t * 0.5 + 0.4, x = Math.cos(a) * R * 1.3, y = Math.sin(a) * R * 1.3, s = 0.04 + 0.12 * band(lv, k / 4 + 0.05);
      out.push([[x - s, y], [x + s, y]], [[x, y - s], [x, y + s]]);
    }
    return out;
  }
  function chaosEmerald(lv, t, e, bass) {
    const k = 1 + 0.05 * bass, top = 0.42 * k, gir = 0.12 * k, W = 0.82 * k, TW = 0.42 * k, tip = -0.85 * k, out = [];
    out.push(shut([[-TW, top], [TW, top], [W, gir], [0, tip], [-W, gir]]), [[-W, gir], [W, gir]]);
    const ph = (t * 0.25) % 1;
    for (let i = 0; i < 4; i++) { const xs = Math.sin(((-1 + (2 * (i + ph)) / 4) * Math.PI) / 2); out.push([[xs * TW, top], [xs * W, gir], [0, tip]]); }   // (its facets, turning)
    return out.map((p) => p.map(([x, y]) => [x, y + 0.1]));
  }
  function spikeOrb(lv, t, e, bass) {
    const N = 12, spin = t * 0.3, R = 0.4, p = [];
    for (let i = 0; i <= N * 2; i++) { const a = spin + (i / (N * 2)) * TAU, k = i % 2 ? R : R + 0.12 + 0.38 * band(lv, ((i >> 1) / N) * 0.8 + 0.03); p.push([Math.cos(a) * k, Math.sin(a) * k]); }
    const c = R * 0.35 * (1 + 0.5 * bass);
    return [p, ell(0, 0, R * 0.8, R * 0.8, 40), ell(0, 0, c, c, 24)];
  }
  function hellFire(lv, t, e, bass) {
    const n = 7, out = [];                                                                   // (a wall of flames along the bottom, each as tall as its part
    for (const k of [1, 0.55]) {                                                             // of the music, licking up; a line of flames inside it)
      const p = [[-1, -0.95]];
      for (let i = 0; i < n; i++) {
        const x0 = -1 + (2 * i) / n, w = 2 / n, h = k * (0.25 + 0.5 * band(lv, (i / n) * 0.85 + 0.02) + 0.05 * Math.sin(t * 9 + i * 2.1)), sw = 0.06 * Math.sin(t * 3 + i * 1.7);
        const base = -0.95 + h * 0.22;
        p.push([x0 + w * 0.12, base + h * 0.12], [x0 + w * 0.28, base + h * 0.45], [x0 + w * 0.42 + sw * 0.6, base + h * 0.72], [x0 + w * 0.5 + sw, -0.95 + h],
          [x0 + w * 0.6 + sw * 0.6, base + h * 0.6], [x0 + w * 0.75, base + h * 0.3], [x0 + w, base]);
      }
      p.push([1, -0.95]);
      out.push(p);
    }
    return out;
  }
  function deathStar(lv, t, e, bass) {
    const R = 0.78, out = [ell(0, 0, R, R, 64)], dx = -0.3, dy = 0.32, dr = 0.21;
    for (const s of [-1, 1]) out.push(arc(0, s * 0.03, R * 0.997, R * 0.1, Math.PI, TAU, 40));            // (its trench)
    out.push(ell(dx, dy, dr, dr, 36), ell(dx, dy, dr * 0.3, dr * 0.3, 16));                             // (its dish)
    for (const y of [0.5, -0.32, -0.56]) {                                                   // (its surface's lines, turning)
      const rl = Math.sqrt(R * R - y * y);
      for (let j = 0; j < 5; j++) { const l = t * 0.2 + (j * TAU) / 5; if (Math.cos(l) < 0.2 || Math.cos(l + 0.3) < 0.2) continue;
        out.push([[rl * Math.sin(l), y], [rl * Math.sin(l + 0.3), y]]); }
    }
    if (bass > 0.55) {                                                                       // (on a big beat: its superlaser)
      const F = [dx - 0.2, dy + 0.2];
      for (let k = 0; k < 4; k++) { const a = (k * TAU) / 4 + 0.6; out.push([[dx + Math.cos(a) * dr, dy + Math.sin(a) * dr], F]); }
      out.push([F, [-1.2, 1.1]]);
    }
    return out;
  }
  function tieFighter(lv, t, e, bass) {
    const turn = Math.sin(t * 0.5), w = 0.04 + 0.16 * Math.abs(turn), H = 0.85, out = [];
    for (const s of [-1, 1]) { const cx = s * 0.75;                                          // (its wings, turning a little)
      out.push(shut([[cx, H], [cx + w, H * 0.5], [cx + w, -H * 0.5], [cx, -H], [cx - w, -H * 0.5], [cx - w, H * 0.5]]), [[cx, H], [cx, -H]]);
      out.push([[s * 0.26, 0.04], [cx - s * w, 0.04]], [[s * 0.26, -0.04], [cx - s * w, -0.04]]);   // (its struts)
    }
    const k = 1 + 0.08 * bass;
    out.push(ell(0, 0, 0.27 * k, 0.27 * k, 40));
    const win = []; for (let i = 0; i <= 8; i++) { const a = (i / 8) * TAU + Math.PI / 8; win.push([Math.cos(a) * 0.16 * k, Math.sin(a) * 0.16 * k]); }
    out.push(win);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + Math.PI / 8; out.push([[0, 0], [Math.cos(a) * 0.16 * k, Math.sin(a) * 0.16 * k]]); }
    return out.map((p) => p.map(([x, y]) => [x, y + 0.05 * Math.sin(t * 0.9)]));
  }
  function lightsabers(lv, t, e, bass) {
    const out = [];
    for (const s of [-1, 1]) {
      const a = Math.PI / 2 + s * (0.55 + 0.12 * Math.sin(t * 0.9 + s)), c = Math.cos(a), sn = Math.sin(a), bx = s * 0.5, by = -0.78;
      const P = (u, v) => [bx + c * u - sn * v, by + sn * u + c * v], L = 1.0 + 0.3 * bass, w = 0.022;
      out.push(shut([P(0, -0.045), P(0.32, -0.045), P(0.32, 0.045), P(0, 0.045)]));            // (the hilt, its grips)
      for (const k of [0.08, 0.14, 0.2]) out.push([P(k, -0.045), P(k, 0.045)]);
      out.push([P(0.32, -w), P(0.32 + L, -w), P(0.32 + L + w, 0), P(0.32 + L, w), P(0.32, w)]);   // (the blade, longer with the music)
    }
    return out;
  }
  // Metallica's throwing star (2026-11-10, after the user's picture; vizshapes.js), spinning, faster with the music
  function ninjaStar(lv, t, e, bass) {
    const spin = -(t * 0.6 + bass * 0.4), s = 0.9 * (1 + 0.05 * bass);
    return MET_STAR.map((V) => turned(shut(V.map(([x, y]) => [x * s, y * s])), spin));
  }
  function prismRainbow(lv, t, e, bass) {
    const out = [shut([[0, 0.5], [0.52, -0.4], [-0.52, -0.4]])], hit = [-0.208, 0.14], ex = [0.218, 0.122];
    out.push([[-1, -0.2], hit, ex]);
    for (let k = 0; k < 6; k++) { const l = 0.55 + 0.45 * Math.min(1, 0.3 + band(lv, k / 6 + 0.04)), y = 0.1 - (0.1 + 0.03 * e) * k - 0.06;   // (its rainbow, each colour with its part of the music)
      out.push([[ex[0], ex[1] - 0.012 * k], [ex[0] + (1 - ex[0]) * l, ex[1] + (y - ex[1]) * l]]); }
    return out;
  }
  // Pink Floyd's wall (2026-11-10, the user's ask): seven courses of bricks, four to a course, each course half a
  // brick along from the one under it; swelling a little with the bass
  function brickWall(lv, t, e, bass) {
    const s = 1 + 0.04 * bass, W = Math.min(1.5, aspectNow * 0.85) * s, H = 1.05 * s, N = 7, bw = W / 4, ch = H / N, out = [];
    const L = -W / 2, R = W / 2, top = H / 2;
    for (let k = 0; k <= N; k++) out.push([[L, top - k * ch], [R, top - k * ch]]);
    out.push([[L, top], [L, -top]], [[R, top], [R, -top]]);
    for (let k = 0; k < N; k++) {
      const y0 = top - k * ch, y1 = y0 - ch, off = k % 2 ? bw / 2 : 0;
      for (let x = L + (off || bw); x < R - 1e-6; x += bw) out.push([[x, y0], [x, y1]]);
    }
    return out;
  }
  // Metallica's logo (2026-11-10, after the user's picture; vizshapes.js), swelling a little with the bass, and with
  // the music up, lightning crackling down off its blades' tips (new bolts twelve times a second)
  function metLogo(lv, t, e, bass) {
    const s = Math.min(0.9, aspectNow * 0.46) * (1 + 0.04 * bass), out = MET_LOGO.map((V) => shut(V.map(([x, y]) => [x * s, y * s])));
    if (bass > 0.35) {
      const rnd = seeded(Math.floor(t * 12) * 7919 + 3);
      for (const dx of [-1, 1]) {
        const a = [dx * 1.007 * s, -0.443 * s];
        bolt(a, [a[0] + dx * (0.05 + 0.2 * rnd()), a[1] - 0.2 - 0.35 * bass], 0.5, rnd, 4, out);
      }
    }
    return out;
  }
  // AC/DC's logo (2026-11-10, after the user's picture; vizshapes.js), swelling a little with the bass, and with the
  // music up, lightning crackling down off its bolt's tip (new bolts twelve times a second)
  function acdcLogo(lv, t, e, bass) {
    const s = Math.min(0.9, aspectNow * 0.46) * (1 + 0.04 * bass), out = ACDC_LOGO.map((V) => shut(V.map(([x, y]) => [x * s, y * s])));
    if (bass > 0.35) {
      const rnd = seeded(Math.floor(t * 12) * 6271 + 5), a = [-0.171 * s, -0.437 * s];
      for (let k = 0; k < 2; k++) bolt(a, [a[0] + (k ? 1 : -1) * (0.05 + 0.2 * rnd()), a[1] - 0.2 - 0.35 * bass], 0.5, rnd, 4, out);
    }
    return out;
  }
  // the Power Rangers logo (2026-11-10, after the user's picture; vizshapes.js), swelling a little with the bass, and
  // with the music up, lightning crackling down off its bolt's tip (new bolts twelve times a second)
  function dbzLogo(lv, t, e, bass) {
    const scale = 1 + 0.04 * bass;
    return DBZ_LOGO.map((path) => shut(path.map(([x, y]) => [x * scale, y * scale])));
  }
  function prLogo(lv, t, e, bass) {
    const s = Math.min(1.15, aspectNow * 0.6) * (1 + 0.04 * bass), out = PR_LOGO.map((V) => shut(V.map(([x, y]) => [x * s, y * s])));
    if (bass > 0.35) {
      const rnd = seeded(Math.floor(t * 12) * 4211 + 9), a = [0.007 * s, -0.192 * s];
      for (let k = 0; k < 2; k++) bolt(a, [a[0] + (k ? 1 : -1) * (0.05 + 0.2 * rnd()), a[1] - 0.2 - 0.35 * bass], 0.5, rnd, 4, out);
    }
    return out;
  }
  // the Red Ranger's helmet from the front (2026-11-10, after the user's 3D model of it; vizshapes.js), swelling a
  // little with the bass; its visor's teeth snapping a little with the beat
  function prHelmet(lv, t, e, bass) {
    const s = Math.min(0.9, aspectNow * 0.72) * (1 + 0.04 * bass), sc = (P) => P.map(([x, y]) => [x * s, y * s]);
    const out = ["outline", "plate", "eyeL", "eyeR", "mouth", "mouthIn", "lips"].map((k) => shut(sc(PR_HELMET[k])));
    const bite = 0.012 * e;                              // (its teeth: the visor's top (its first 27 points) down a touch, its bottom up)
    out.push(shut(sc(PR_HELMET.visor.map(([x, y], i) => [x, i < 27 ? y - bite : y + bite]))));
    return out;
  }
  // the Foo Fighters' FF in its ring (2026-11-11, after the user's picture; vizshapes.js), swelling a little with the bass
  function ffLogo(lv, t, e, bass) {
    const s = Math.min(0.9, aspectNow * 0.5) * (1 + 0.04 * bass);
    return FF_LOGO.map((V) => shut(V.map(([x, y]) => [x * s, y * s])));
  }
  // The Colour and the Shape's molecule (2026-11-11, the user's picture of the album's cover; vizshapes.js): its balls
  // (each swelling with its own part of the music) and the rods between them, turning slowly round, seen in depth
  // Everlong with Super Mario 64's sounds (2026-11-12, the user's picture: the molecule's balls as bob-ombs): turning
  // as the album's molecule does, each ball a bob-omb (its round body swelling with its part of the music, the cap on
  // top, its eyes and feet on the side turned to us), the rods between them
  function bobombMolecule(lv, t, e, bass) {
    const s = Math.min(0.8, aspectNow * 0.42), a = t * 0.3, ca = Math.cos(a), sa = Math.sin(a), out = [];
    const at = (x, y, z) => { const X = x * ca + z * sa, Z = -x * sa + z * ca, k = 3 / (3 + Z); return [X * s * k, y * s * k, Z, k]; };
    const oval = (cx, cy, rx, ry, n = 14) => Array.from({ length: n + 1 }, (_, i) => { const q = (i / n) * TAU; return [cx + rx * Math.cos(q), cy + ry * Math.sin(q)]; });
    const P = FF_MOLECULE.balls.map(([x, y, z, r], i) => { const [X, Y, Z, k] = at(x, y, z); return [X, Y, r * s * k * (1 + 0.2 * band(lv, i / 7)), Z]; });
    FF_MOLECULE.balls.forEach(([x, y, z, r], i) => {
      const [X, Y, R] = P[i];
      out.push(ring(40, () => R, t * 0.2 + i, X, Y));
      const [cx, cy] = at(x - 0.04 * r, y + 1.0 * r, z), w = 0.3 * r * s;                             // (the cap: a little box on top)
      out.push([[cx - w, cy - 0.1 * w], [cx + w, cy - 0.1 * w], [cx + w, cy + 0.6 * w], [cx - w, cy + 0.6 * w], [cx - w, cy - 0.1 * w]]);
      for (const sd of [-1, 1]) {
        const ex = x + sd * 0.3 * r, ez = z - 0.9 * r, [qx, qy, qz] = at(ex, y + 0.12 * r, ez), face = -(-sd * 0.3 * sa + -0.9 * ca);   // (its eyes: on its front, seen when that's toward us)
        if (face > 0.15) out.push(oval(qx, qy, 0.1 * r * s * face, 0.24 * r * s));
        const [fx, fy, fz] = at(x + sd * 0.42 * r, y - 0.88 * r, z - 0.3 * r);                       // (its feet)
        out.push(oval(fx, fy, 0.24 * r * s, 0.14 * r * s, 10));
      }
    });
    for (const [i, j] of FF_MOLECULE.rods) {
      const A = P[i], B = P[j], dx = B[0] - A[0], dy = B[1] - A[1], l = Math.hypot(dx, dy) || 1;
      if (l <= A[2] + B[2]) continue;
      out.push([[A[0] + (dx / l) * A[2], A[1] + (dy / l) * A[2]], [B[0] - (dx / l) * B[2], B[1] - (dy / l) * B[2]]]);
    }
    return out;
  }
  function ffMolecule(lv, t, e, bass) {
    const s = Math.min(0.8, aspectNow * 0.42), a = t * 0.3, ca = Math.cos(a), sa = Math.sin(a);
    const P = FF_MOLECULE.balls.map(([x, y, z, r], i) => {
      const X = x * ca + z * sa, Z = -x * sa + z * ca, k = 3 / (3 + Z);                 // (turned round its middle, seen from in front)
      return [X * s * k, y * s * k, r * s * k * (1 + 0.25 * band(lv, i / 7)), Z];
    });
    const out = P.map(([x, y, r], i) => ring(40, () => r, t * 0.2 + i, x, y));
    for (const [i, j] of FF_MOLECULE.rods) {
      const A = P[i], B = P[j], dx = B[0] - A[0], dy = B[1] - A[1], l = Math.hypot(dx, dy) || 1;
      if (l <= A[2] + B[2]) continue;                                                  // (one ball in front of the other: no rod showing)
      out.push([[A[0] + (dx / l) * A[2], A[1] + (dy / l) * A[2]], [B[0] - (dx / l) * B[2], B[1] - (dy / l) * B[2]]]);
    }
    return out;
  }
  // Shooting Stars (2026-11-11, the user's ask: Bag Raiders' Shooting Stars; StormAmp's own): a shooting star, its
  // trail of streaks behind it (each as long as its own part of the music), sparkles twinkling along it
  function shootingStar(lv, t, e, bass) {
    const s = Math.min(0.9, aspectNow * 0.62), hx = (0.42 + 0.03 * Math.sin(t * 0.7)) * s, hy = (0.3 + 0.03 * Math.cos(t * 0.9)) * s, a = Math.PI + 0.62;
    const out = [star(hx, hy, (0.15 + 0.06 * bass) * s, -0.25 + 0.15 * Math.sin(t * 0.8), 5, 0.42)];
    for (let k = -2; k <= 2; k++) {
      const len = (0.75 + 0.55 * band(lv, (k + 2) / 5 + 0.05)) * s * (1 - 0.15 * Math.abs(k)), w = 0.035 * k * s, p = [];
      for (let i = 0; i <= 24; i++) { const f = i / 24, d = 0.09 * s + len * f, b = a + 0.25 * f * f;
        p.push([hx + d * Math.cos(b) - w * Math.sin(a) * (1 - 0.6 * f), hy + d * Math.sin(b) + w * Math.cos(a) * (1 - 0.6 * f)]); }
      out.push(p);
    }
    for (let i = 0; i < 6; i++) {                                                   // (the sparkles, drifting back along it)
      const f = ((t * 0.18 + i / 6) % 1), d = 0.2 * s + 0.9 * s * f, b = a + 0.25 * f * f + 0.12 * Math.sin(i * 2.3), tw = 0.5 + 0.5 * Math.sin(t * 6 + i * 1.7);
      const r = 0.035 * s * (1 - f) * (0.4 + tw);
      if (r > 0.004) out.push(star(hx + d * Math.cos(b), hy + d * Math.sin(b), r, t * 0.5 + i, 4, 0.3));
    }
    return out;
  }
  // a shower of them: seven shooting stars falling across, each its own way along, size and speed, its streak
  // behind it, each star swelling with its part of the music
  function starShower(lv, t, e, bass) {
    const W = Math.min(1, aspectNow), out = [];
    for (let i = 0; i < 7; i++) {
      const sp = 0.09 + 0.05 * ((i * 0.37) % 1), p = (t * sp + i * 0.389) % 1, x0 = W * (1.1 - 0.35 * ((i * 0.61) % 1)), y0 = 0.95 - 0.25 * ((i * 0.83) % 1);
      const x = x0 - p * 2.2 * W, y = y0 - p * 1.5, a = Math.atan2(1.5, 2.2 * W), fade = Math.sin(Math.PI * p);
      const r = (0.03 + 0.05 * band(lv, i / 7 + 0.04) + 0.02 * bass) * fade, len = 0.35 * fade * (0.7 + 0.6 * band(lv, i / 7 + 0.04));
      if (r < 0.006) continue;
      out.push(star(x, y, r, t * (i % 2 ? 1 : -1) * 0.8, 5, 0.42), [[x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8], [x + Math.cos(a) * len, y + Math.sin(a) * len]]);
    }
    return out;
  }
  // ---- Command & Conquer (2026-11-11, the user's pictures and models; vizshapes.js): the wordmark; Nod's scorpion in its
  // frame, each piece of its tail swelling with its own part of the music; GDI's eagle in its ring; the hammer and
  // sickle with the Red Alert banner's rays behind it, reaching with the music; the Obelisk of Light side on, its tip
  // glowing, firing its beam on a hard beat
  function cncLogo(lv, t, e, bass) {
    const s = Math.min(1, aspectNow * 0.55) * (1 + 0.03 * bass);
    return CNC_LOGO.map((V) => shut(V.map(([x, y]) => [x * s, y * s])));
  }
  function nodLogo(lv, t, e, bass) {
    const s = Math.min(0.95, aspectNow * 0.55), sc = (P) => shut(P.map(([x, y]) => [x * s, y * s]));
    const out = [sc(NOD_LOGO.frame), sc(NOD_LOGO.frame.map(([x, y]) => [x * 0.88, y * 0.88 - 0.01]))];
    NOD_LOGO.segs.forEach((P, i) => {
      const cx = P.reduce((a, p) => a + p[0], 0) / P.length, cy = P.reduce((a, p) => a + p[1], 0) / P.length, k = 1 + 0.18 * band(lv, i / 8 + 0.03);
      out.push(sc(P.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k])));
    });
    return out;
  }
  function gdiLogo(lv, t, e, bass) {
    const s = Math.min(0.95, aspectNow * 0.55) * (1 + 0.04 * bass);
    return [ring(64, () => GDI_LOGO.ring[0] * s, 0), ring(64, () => GDI_LOGO.ring[1] * s, 0), shut(GDI_LOGO.eagle.map(([x, y]) => [x * s, y * s]))];
  }
  function sovLogo(lv, t, e, bass) {
    const s = Math.min(0.8, aspectNow * 0.45), out = [];
    for (let i = 0; i < 12; i++) {                                                  // (the banner's rays, from behind it)
      const a = (i / 12) * TAU + Math.PI / 12, r0 = 0.95 * s, r1 = r0 + (0.25 + 0.5 * band(lv, i / 12 + 0.02)) * s, w = 0.05;
      out.push([[r0 * Math.cos(a - w), r0 * Math.sin(a - w)], [r1 * Math.cos(a), r1 * Math.sin(a)], [r0 * Math.cos(a + w), r0 * Math.sin(a + w)]]);
    }
    out.push(star(0, 0, (0.42 + 0.08 * bass) * s, 0, 5, 0.42), shut(SOV_LOGO.map(([x, y]) => [x * s, y * s])));
    return out;
  }
  const OB_SIDE = (() => {                                                          // (its outline side on, from its rings: front and back)
    const k = 1.7 / 434, front = [], back = [];
    for (const R of OBELISK_RINGS) {
      let lo = 1e9, hi = -1e9;
      for (let j = 0; j < 48; j++) { const z = R[2] + R[3 + j] * Math.sin((j / 48) * TAU); lo = Math.min(lo, z); hi = Math.max(hi, z); }
      const y = (R[0] - 217) * k; front.push([(hi - 95) * k, y]); back.push([(lo - 95) * k, y]);
    }
    const tipR = OBELISK_RINGS[0], tip = [(tipR[2] - 95) * k, (438 - 217) * k];
    return { outline: [tip, ...front, ...back.reverse()], tip };
  })();
  let obFire = -9;
  function obeliskFlow(lv, t, e, bass) {
    const s = Math.min(1, aspectNow * 0.6), dx = -0.25 * s, [tx, ty] = [OB_SIDE.tip[0] * s + dx, OB_SIDE.tip[1] * s];
    const out = [shut(OB_SIDE.outline.map(([x, y]) => [x * s + dx, y * s]))];
    out.push(star(tx, ty - 0.02, (0.03 + 0.05 * bass) * s, t * 2, 6, 0.4));       // (its light)
    if (typeof VizTheme !== "undefined" && VizTheme.gun) VizTheme.gun({ own: true, kind: "obelisk" });   // (it fires its own: the theme's laser held back)
    if (bass > 0.6 && t - obFire > 3.5) obFire = t;   // (less often, 2026-11-11)
    const f = t - obFire;
    if (f < 0.35) {                                                                 // (its beam: steeply down to the ground off to the
      const L = Math.min(1, f / 0.08), gx = tx + 1.25 * s, gy = -0.85 * s;         // right, a jag in it, a flash where it hits;
      const sx = tx + 0.01, sy = ty - 0.03, ex = sx + (gx - sx) * L, ey = sy + (gy - sy) * L;   // (2026-11-11: down more, the user's ask)
      out.push([[sx, sy], [ex, ey]]);   // (straight: a jag flicking about left two beams in the trails, 2026-11-11)
      if (L >= 1) out.push(star(gx, gy, (0.05 + 0.04 * bass) * s * (1 - f / 0.35), t * 4, 8, 0.35));
    }
    return out;
  }
  // Red Alert 2's (2026-11-11, the user's ask): the Allies' eagle over its triangle, each wing's feathers lifting with
  // their part of the music; the Soviets' star behind its plate and the hammer and sickle, the star swelling on the
  // bass; then the units and defences from the same models as Waves' (vizshapes.js RA2_KITS), as wire turning slowly:
  // each piece's rings and the lines along it. The Tesla coil throws a bolt from its ball on a hard beat, the Prism
  // tower its beam from its crystals
  function alliesLogo(lv, t, e, bass) {
    const s = Math.min(1, aspectNow * 0.62), out = [];
    RA2_ALLIES.forEach((V, i) => {
      let P = V;
      if (i >= 4 && i < 16) {                                                       // (the feathers: turned up round their roots)
        const sd = i < 10 ? -1 : 1, k = (i - 4) % 6, a = sd * 0.14 * band(lv, k / 6 + 0.02), [rx, ry] = V[0], c = Math.cos(a), sn = Math.sin(a);
        P = V.map(([x, y]) => [rx + (x - rx) * c - (y - ry) * sn, ry + (x - rx) * sn + (y - ry) * c]);
      }
      out.push(shut(P.map(([x, y]) => [x * s, y * s])));
    });
    return out;
  }
  function sov2Logo(lv, t, e, bass) {
    const s = Math.min(0.85, aspectNow * 0.5), k = 1 + 0.12 * bass;
    return RA2_SOVIET.map((V, i) => shut(V.map(([x, y]) => [x * s * (i ? 1 : k), y * s * (i ? 1 : k)])));
  }
  const kitWire = (T) => {                                                          // (each piece: its rings, and lines along it)
    const L = [];
    for (const t of T) {
      const [, , , n, R] = t, P = (j, i) => { const o = 7 + (j * n + (i % n)) * 3; return [t[o] / 500, t[o + 1] / 500, t[o + 2] / 500]; };
      for (let j = 0; j < R; j++) L.push(Array.from({ length: n + 1 }, (_, i) => P(j, i)));
      if (R > 1) for (let i = 0; i < n; i += n > 4 ? 2 : 1) L.push(Array.from({ length: R }, (_, j) => P(j, i)));
    }
    let top = L[0][0]; for (const l of L) for (const p of l) if (p[1] > top[1]) top = p;
    return { L, top };
  };
  const kitFlow = (W, o = {}) => {
    let fire = -9;
    return (lv, t, e, bass) => {
      const s = Math.min(1, aspectNow * 0.62) * (o.size || 0.95), yaw = (o.yaw || -0.6) + 0.5 * Math.sin(t * 0.15), pitch = o.pitch || 0.3;
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), dy = o.float ? 0.04 * Math.sin(t * 0.6) : 0;
      const pr = ([x, y, z]) => { const X = x * cy - z * sy, Z = x * sy + z * cy; return [X * s, (y * cp - Z * sp) * s + dy]; };
      const out = W.L.map((l) => l.map(pr));
      if (o.zap) {
      if (typeof VizTheme !== "undefined" && VizTheme.gun) VizTheme.gun({ own: true, kind: o.zap });   // (it fires its own: the theme's laser held back)
        if (bass > 0.6 && t - fire > 3.5) fire = t;   // (less often, 2026-11-11)
        const f = t - fire, [tx, ty] = pr(W.top);
        if (f < 0.35) {
          const gx = tx + 0.9 * s, gy = -0.8 * s, L = Math.min(1, f / 0.06), ex = tx + (gx - tx) * L, ey = ty + (gy - ty) * L;
          if (o.zap === "bolt") out.push(Array.from({ length: 9 }, (_, i) => { const k = i / 8, j = i % 8 ? 0.05 * s * Math.sin(t * 50 + i * 2.3) : 0; return [tx + (ex - tx) * k + j, ty + (ey - ty) * k + j * 0.7]; }));
          else out.push([[tx, ty], [ex, ey]]);                                        // (one beam)
          if (L >= 1) out.push(star(gx, gy, (0.05 + 0.04 * bass) * s * (1 - f / 0.35), t * 4, 8, 0.35));
        }
        out.push(star(tx, ty, (0.025 + 0.04 * bass) * s, t * 2, 6, 0.4));             // (its glow)
      }
      return out;
    };
  };
  // (functions, so SHAPES above can list them; each one's wire made the first time it's drawn)
  function kirovFlow(lv, t, e, bass) { return (kirovFlow.f || (kirovFlow.f = kitFlow(kitWire(RA2_KITS.kirov), { float: true, pitch: 0.2 })))(lv, t, e, bass); }
  function apocFlow(lv, t, e, bass) { return (apocFlow.f || (apocFlow.f = kitFlow(kitWire(RA2_KITS.apocalypse), {})))(lv, t, e, bass); }
  function prismTankFlow(lv, t, e, bass) { return (prismTankFlow.f || (prismTankFlow.f = kitFlow(kitWire(RA2_KITS.prismtank), {})))(lv, t, e, bass); }
  function mammothFlow(lv, t, e, bass) { return (mammothFlow.f || (mammothFlow.f = kitFlow(kitWire(RA2_KITS.mammoth), {})))(lv, t, e, bass); }
  function prismTowerFlow(lv, t, e, bass) { return (prismTowerFlow.f || (prismTowerFlow.f = kitFlow(kitWire(RA2_KITS.prismtower), { zap: "beam", pitch: 0.15, size: 0.9 })))(lv, t, e, bass); }
  function teslaFlow(lv, t, e, bass) { return (teslaFlow.f || (teslaFlow.f = kitFlow(kitWire(RA2_KITS.tesla), { zap: "bolt", pitch: 0.15, size: 0.9 })))(lv, t, e, bass); }
  // ---- Linkin Park's logos (2026-11-12; vizshapes.js): each held still, swelling a little with the bass, turning a touch
  const lpLogo = (V, size) => (lv, t, e, bass) => { const s = Math.min(size, aspectNow * size * 0.55) * (1 + 0.04 * bass);
    return V.map((P) => turned(shut(P.map(([x, y]) => [x * s, y * s])), 0.03 * Math.sin(t * 0.4))); };
  function lpWingedSoldier(lv, t, e, bass) {
    const scale = 1 + 0.045 * bass, angle = 0.018 * Math.sin(t * 0.4);
    return LP_WINGED_SOLDIER.map((path) => turned(path.map(([x, y]) => [x * scale, y * scale]), angle));
  }
  function lpXero(lv, t, e, bass) { return (lpXero.f || (lpXero.f = lpLogo(LP_XERO, 0.95)))(lv, t, e, bass); }
  function lpGlyph(lv, t, e, bass) { return (lpGlyph.f || (lpGlyph.f = lpLogo(LP_GLYPH, 0.9)))(lv, t, e, bass); }
  function lpWord(lv, t, e, bass) { return (lpWord.f || (lpWord.f = lpLogo(LP_WORD, 1.0)))(lv, t, e, bass); }
  function lpMtm(lv, t, e, bass) { return (lpMtm.f || (lpMtm.f = lpLogo(LP_MTM, 0.85)))(lv, t, e, bass); }
  function lpBracket(lv, t, e, bass) { return (lpBracket.f || (lpBracket.f = lpLogo(LP_BRACKET, 1.0)))(lv, t, e, bass); }
  // the screaming face (2026-11-12, traced from the user's stencil picture: its light parts' edges): its mouth opening
  // wider with the bass, the whole swelling a little, shaking on a big beat
  const LP_SCREAM = [[[-0.03, 0.9], [-0.017, 0.897], [-0.017, 0.872], [0.005, 0.891], [0.027, 0.877], [0.046, 0.877], [0.03, 0.868], [0.046, 0.849], [0.087, 0.846], [0.104, 0.853], [0.113, 0.842], [0.145, 0.846], [0.139, 0.833], [0.155, 0.833], [0.171, 0.814], [0.195, 0.827], [0.221, 0.798], [0.256, 0.783], [0.288, 0.753], [0.365, 0.648], [0.396, 0.585], [0.421, 0.506], [0.418, 0.442], [0.425, 0.413], [0.437, 0.394], [0.453, 0.387], [0.451, 0.337], [0.437, 0.369], [0.405, 0.394], [0.234, 0.439], [0.132, 0.442], [0.059, 0.432], [0.02, 0.42], [0.008, 0.385], [-0.001, 0.385], [-0.017, 0.397], [-0.017, 0.413], [-0.027, 0.42], [-0.081, 0.422], [-0.256, 0.471], [-0.453, 0.471], [-0.453, 0.483], [-0.444, 0.492], [-0.453, 0.515], [-0.453, 0.553], [-0.431, 0.585], [-0.447, 0.601], [-0.444, 0.636], [-0.453, 0.658], [-0.453, 0.683], [-0.469, 0.718], [-0.456, 0.776], [-0.418, 0.804], [-0.377, 0.807], [-0.339, 0.827], [-0.307, 0.827], [-0.256, 0.842], [-0.215, 0.872], [-0.19, 0.868], [-0.18, 0.877], [-0.171, 0.872], [-0.173, 0.856], [-0.164, 0.853], [-0.125, 0.872], [-0.062, 0.881]],
    [[-0.355, 0.448], [-0.234, 0.442], [-0.167, 0.429], [-0.125, 0.401], [-0.116, 0.372], [-0.12, 0.356], [-0.122, 0.369], [-0.167, 0.359], [-0.215, 0.394], [-0.272, 0.404], [-0.307, 0.385], [-0.313, 0.366], [-0.234, 0.321], [-0.227, 0.305], [-0.409, 0.305], [-0.425, 0.292], [-0.451, 0.289], [-0.451, 0.308], [-0.434, 0.312], [-0.425, 0.334], [-0.39, 0.35], [-0.39, 0.372], [-0.396, 0.378], [-0.418, 0.378], [-0.444, 0.359], [-0.475, 0.359], [-0.463, 0.42], [-0.472, 0.432], [-0.495, 0.429], [-0.526, 0.401], [-0.536, 0.382], [-0.542, 0.317], [-0.536, 0.296], [-0.521, 0.308], [-0.51, 0.289], [-0.521, 0.261], [-0.517, 0.235], [-0.504, 0.216], [-0.479, 0.203], [-0.517, 0.216], [-0.542, 0.251], [-0.552, 0.296], [-0.549, 0.352], [-0.53, 0.41], [-0.498, 0.432]],
    [[0.157, 0.422], [0.295, 0.41], [0.412, 0.378], [0.431, 0.359], [0.44, 0.331], [0.435, 0.245], [0.386, 0.282], [0.377, 0.273], [0.348, 0.28], [0.351, 0.222], [0.335, 0.222], [0.32, 0.245], [0.304, 0.245], [0.244, 0.273], [0.145, 0.305], [0.148, 0.317], [0.174, 0.321], [0.26, 0.362], [0.244, 0.366], [0.237, 0.375], [0.174, 0.375], [0.116, 0.404], [0.094, 0.372], [0.094, 0.347], [0.075, 0.334], [0.059, 0.337], [0.053, 0.331], [0.053, 0.302], [0.065, 0.289], [0.094, 0.282], [0.062, 0.282], [0.059, 0.27], [0.069, 0.261], [0.09, 0.261], [0.085, 0.248], [0.101, 0.242], [0.157, 0.229], [0.23, 0.231], [0.269, 0.219], [0.311, 0.2], [0.346, 0.156], [0.355, 0.156], [0.361, 0.168], [0.39, 0.161], [0.405, 0.172], [0.4, 0.159], [0.332, 0.146], [0.246, 0.149], [0.202, 0.159], [0.234, 0.159], [0.234, 0.168], [0.221, 0.168], [0.186, 0.191], [0.129, 0.213], [0.12, 0.213], [0.11, 0.196], [0.148, 0.172], [0.122, 0.178], [0.101, 0.196], [0.069, 0.242], [0.046, 0.289], [0.036, 0.327], [0.036, 0.369], [0.043, 0.385], [0.081, 0.413]],
    [[-0.065, 0.366], [-0.024, 0.359], [0.005, 0.315], [0.02, 0.261], [0.034, 0.257], [0.03, 0.277], [0.036, 0.257], [0.065, 0.222], [0.075, 0.191], [0.069, 0.14], [0.09, 0.095], [0.104, 0.032], [0.157, -0.108], [0.176, -0.213], [0.176, -0.341], [0.151, -0.513], [0.155, -0.551], [0.176, -0.509], [0.186, -0.446], [0.218, -0.338], [0.23, -0.163], [0.199, -0.042], [0.125, 0.098], [0.125, 0.111], [0.139, 0.121], [0.106, 0.156], [0.094, 0.184], [0.151, 0.152], [0.244, 0.137], [0.351, 0.133], [0.428, 0.146], [0.451, 0.126], [0.46, 0.073], [0.491, 0.091], [0.521, 0.091], [0.542, 0.076], [0.552, 0.041], [0.545, -0.14], [0.498, -0.296], [0.495, -0.353], [0.466, -0.385], [0.444, -0.397], [0.412, -0.395], [0.396, -0.376], [0.374, -0.385], [0.342, -0.427], [0.253, -0.63], [0.164, -0.763], [0.075, -0.856], [0.055, -0.859], [0.024, -0.884], [-0.05, -0.9], [-0.129, -0.894], [-0.192, -0.872], [-0.227, -0.833], [-0.243, -0.83], [-0.265, -0.793], [-0.272, -0.774], [-0.265, -0.748], [-0.221, -0.77], [-0.104, -0.744], [-0.097, -0.732], [-0.078, -0.748], [-0.04, -0.742], [-0.036, -0.732], [-0.02, -0.728], [-0.011, -0.716], [-0.017, -0.693], [-0.011, -0.681], [-0.036, -0.665], [-0.097, -0.672], [-0.183, -0.637], [-0.243, -0.538], [-0.297, -0.401], [-0.297, -0.376], [-0.285, -0.378], [-0.202, -0.548], [-0.164, -0.567], [-0.155, -0.553], [-0.132, -0.551], [-0.148, -0.563], [-0.145, -0.569], [-0.097, -0.563], [-0.085, -0.569], [-0.017, -0.569], [-0.005, -0.557], [0.008, -0.557], [0.015, -0.563], [-0.011, -0.588], [-0.005, -0.595], [0.071, -0.499], [0.132, -0.369], [0.139, -0.331], [0.136, -0.248], [0.12, -0.207], [0.097, -0.185], [0.046, -0.163], [-0.055, -0.156], [-0.132, -0.134], [-0.129, -0.121], [-0.094, -0.108], [-0.071, -0.108], [-0.001, -0.061], [-0.005, 0.009], [-0.024, 0.025], [-0.05, 0.025], [-0.078, 0.041], [-0.097, 0.086], [-0.09, 0.102], [-0.113, 0.149], [-0.106, 0.245], [-0.094, 0.254], [-0.106, 0.266], [-0.087, 0.286], [-0.094, 0.334], [-0.085, 0.352]],
    [[-0.335, 0.257], [-0.269, 0.257], [-0.225, 0.242], [-0.234, 0.222], [-0.278, 0.2], [-0.276, 0.191], [-0.202, 0.207], [-0.253, 0.187], [-0.409, 0.191], [-0.437, 0.219], [-0.393, 0.213], [-0.383, 0.238]],
    [[-0.281, 0.172], [-0.234, 0.172], [-0.241, 0.159], [-0.234, 0.149], [-0.221, 0.159], [-0.208, 0.159], [-0.208, 0.149], [-0.297, -0.012], [-0.323, -0.073], [-0.346, -0.089], [-0.37, -0.166], [-0.374, -0.257], [-0.346, -0.483], [-0.348, -0.583], [-0.37, -0.499], [-0.402, -0.28], [-0.396, -0.147], [-0.405, -0.14], [-0.396, -0.128], [-0.393, -0.102], [-0.405, -0.099], [-0.396, -0.093], [-0.396, -0.064], [-0.425, 0.009], [-0.418, 0.067], [-0.44, 0.086], [-0.472, 0.073], [-0.469, 0.086], [-0.456, 0.095], [-0.46, 0.105], [-0.472, 0.105], [-0.488, 0.091], [-0.498, 0.098], [-0.479, 0.111], [-0.472, 0.137], [-0.451, 0.159], [-0.405, 0.149], [-0.37, 0.165]],
    [[-0.11, -0.187], [-0.081, -0.194], [-0.02, -0.191], [0.053, -0.217], [0.075, -0.217], [0.081, -0.252], [0.106, -0.277], [0.085, -0.299], [0.075, -0.29], [0.059, -0.29], [0.04, -0.271], [0.015, -0.273], [0.005, -0.264], [-0.02, -0.271], [-0.075, -0.264], [-0.097, -0.271], [-0.145, -0.255], [-0.16, -0.264], [-0.183, -0.257], [-0.206, -0.273], [-0.218, -0.268], [-0.241, -0.273], [-0.246, -0.257], [-0.221, -0.248], [-0.215, -0.213], [-0.186, -0.217], [-0.171, -0.198], [-0.155, -0.198], [-0.139, -0.22]]];
  function lpScream(lv, t, e, bass) {
    const s = Math.min(0.95, aspectNow * 0.6) * (1 + 0.04 * bass), j = bass > 0.6 ? 0.012 * (bass - 0.6) * Math.sin(t * 60) : 0, open = 0.12 * bass;
    return LP_SCREAM.map((P) => shut(P.map(([x, y]) => { if (y < -0.05 && y > -0.85 && x > -0.3 && x < 0.15) y -= open * Math.min(1, (-0.05 - y) / 0.3) * 0.5;   // (the jaw dropping)
      return [(x + j) * s, y * s]; })));
  }
  // the end of a level (2026-11-12; StormAmp's own drawing, a flagpole and a little castle, not the game's art): the
  // ground; a stone castle (a wide keep, battlements, an arched door, a tower above with its battlements, two windows and a
  // pennant); the flagpole, a ball on top and a block at its foot, its flag (a star on it) sliding slowly down the pole,
  // a moment at the bottom, then up again; a cloud drifting over. The castle's windows glow with the music
  function flagCastle(lv, t, e, bass) {
    const out = [], G = -0.55, rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
    const merlons = (x0, x1, y, n, h) => { const w = (x1 - x0) / (2 * n - 1), p = [[x0, y - h]];
      for (let i = 0; i < n; i++) { const a = x0 + 2 * i * w; p.push([a, y], [a + w, y], [a + w, y - h]); if (i < n - 1) p.push([a + 2 * w, y - h]); }
      p.push([x1, y - h]); return p; };
    out.push([[-1.3, G], [1.3, G]], [[-1.3, G - 0.07], [1.3, G - 0.07]]);                                   // (the ground)
    for (let x = -1.2; x < 1.3; x += 0.2) out.push([[x, G], [x, G - 0.07]]);
    // the castle: the keep, its battlements, the door, the brick courses
    const K = [0.05, 0.85], top = -0.08;
    out.push([[K[0], G], [K[0], top - 0.07], ...merlons(K[0], K[1], top, 6, 0.07).slice(1, -1), [K[1], top - 0.07], [K[1], G]]);
    for (let y = G + 0.09; y < top - 0.08; y += 0.09) out.push([[K[0], y], [K[1], y]]);
    const door = [[0.37, G]]; for (let i = 0; i <= 12; i++) { const a = Math.PI - (i / 12) * Math.PI; door.push([0.45 + 0.08 * Math.cos(a), G + 0.16 + 0.08 * Math.sin(a)]); }
    door.push([0.53, G]); out.push(door);
    // the tower: its walls, battlements, windows (glowing), its pennant on a little pole
    const T = [0.24, 0.66], tt = 0.3;
    out.push([[T[0], top - 0.07], [T[0], tt - 0.06], ...merlons(T[0], T[1], tt, 4, 0.06).slice(1, -1), [T[1], tt - 0.06], [T[1], top - 0.07]]);
    for (let y = top + 0.02; y < tt - 0.07; y += 0.09) out.push([[T[0], y], [T[1], y]]);
    const glow = 0.03 + 0.012 * band(lv, 0.3);
    for (const x of [0.34, 0.56]) { out.push(rect(x - 0.035, 0.05, x + 0.035, 0.17)); out.push(ring(10, () => glow * 0.5, 0, x, 0.11)); }
    const wv = 0.015 * Math.sin(t * 3);
    out.push([[0.45, tt], [0.45, tt + 0.16]], [[0.45, tt + 0.16], [0.53, tt + 0.135 + wv], [0.45, tt + 0.11]]);
    // the flagpole: its block, the pole, the ball; the flag sliding down (11 s), resting (2 s), going back up (3 s)
    const PX = -0.62, PT = 0.72, PB = G + 0.09;
    out.push(rect(PX - 0.06, G, PX + 0.06, PB), [[PX, PB], [PX, PT]], ring(16, () => 0.04, 0, PX, PT + 0.04));
    const cyc = t % 16, k = cyc < 11 ? cyc / 11 : cyc < 13 ? 1 : 1 - (cyc - 13) / 3, ease = k * k * (3 - 2 * k);
    const fy = PT - 0.04 - ease * (PT - 0.04 - PB - 0.2), flap = 0.012 * Math.sin(t * 4 + 1) * (1 + bass);
    out.push([[PX, fy], [PX - 0.24, fy - 0.08 + flap], [PX, fy - 0.17], [PX, fy]]);
    out.push(star(PX - 0.075, fy - 0.085, 0.032, 0, 5, 0.45));
    // a cloud drifting slowly across, high up
    const cx = ((t * 0.025 + 0.3) % 2.8) - 1.4, cy = 0.62;
    out.push(smooth([[cx - 0.22, cy], [cx - 0.2, cy + 0.06], [cx - 0.12, cy + 0.08], [cx - 0.08, cy + 0.14], [cx + 0.02, cy + 0.15], [cx + 0.08, cy + 0.1],
      [cx + 0.16, cy + 0.11], [cx + 0.22, cy + 0.04], [cx + 0.2, cy - 0.02], [cx - 0.2, cy - 0.02]], 3, true));
    const s = Math.min(1, aspectNow * 0.62);
    return out.map((p) => p.map(([x, y]) => [x * s, y * s]));
  }
  // ---- Deftones: the face from the user's keyring (2026-11-12; traced from the user's picture of it, its loop
  // left off): its edge, the light parts of the face and hand, the dark marks in them (the eye, the nose, the mouth)
  const KEY_EDGE = [[-0.845, 0.9], [0.403, 0.9], [0.407, 0.889], [0.41, 0.9], [0.481, 0.9], [0.583, 0.797], [0.587, 0.759], [0.555, 0.691], [0.566, 0.667], [0.555, 0.652], [0.559, 0.628], [0.534, 0.589], [0.52, 0.518], [0.612, 0.486], [0.732, 0.465], [0.736, 0.451], [0.753, 0.458], [0.785, 0.437], [0.806, 0.416], [0.803, 0.384], [0.813, 0.384], [0.831, 0.352], [0.852, 0.285], [0.835, 0.263], [0.845, 0.232], [0.831, 0.196], [0.831, 0.157], [0.82, 0.154], [0.806, 0.115], [0.785, 0.108], [0.792, 0.087], [0.76, 0.023], [0.736, -0.005], [0.714, -0.012], [0.725, -0.03], [0.711, -0.037], [0.714, -0.058], [0.704, -0.076], [0.686, -0.087], [0.697, -0.094], [0.69, -0.108], [0.679, -0.108], [0.644, -0.15], [0.668, -0.221], [0.665, -0.341], [0.633, -0.497], [0.583, -0.564], [0.492, -0.61], [0.506, -0.66], [0.499, -0.695], [0.509, -0.67], [0.523, -0.681], [0.523, -0.716], [0.552, -0.73], [0.52, -0.751], [0.534, -0.79], [0.516, -0.819], [0.52, -0.843], [0.502, -0.861], [0.463, -0.882], [0.435, -0.882], [0.431, -0.875], [0.46, -0.85], [0.456, -0.836], [0.424, -0.872], [-0.12, -0.886], [-0.187, -0.808], [-0.194, -0.819], [-0.127, -0.9], [-0.202, -0.896], [-0.209, -0.805], [-0.223, -0.794], [-0.205, -0.663], [-0.24, -0.638], [-0.286, -0.557], [-0.294, -0.525], [-0.325, -0.515], [-0.315, -0.465], [-0.336, -0.433], [-0.347, -0.37], [-0.368, -0.355], [-0.357, -0.338], [-0.385, -0.324], [-0.393, -0.288], [-0.428, -0.274], [-0.495, -0.189], [-0.538, -0.175], [-0.538, -0.154], [-0.573, -0.126], [-0.591, -0.048], [-0.626, 0.005], [-0.654, 0.016], [-0.661, 0.058], [-0.714, 0.115], [-0.707, 0.133], [-0.728, 0.2], [-0.725, 0.221], [-0.739, 0.232], [-0.725, 0.278], [-0.714, 0.281], [-0.743, 0.313], [-0.764, 0.401], [-0.782, 0.412], [-0.82, 0.543], [-0.813, 0.561], [-0.842, 0.617], [-0.838, 0.67], [-0.852, 0.681], [-0.852, 0.716], [-0.831, 0.72], [-0.82, 0.709], [-0.81, 0.727], [-0.852, 0.755], [-0.852, 0.776], [-0.835, 0.78], [-0.849, 0.794], [-0.849, 0.815], [-0.838, 0.822], [-0.849, 0.854]];
  const KEY_LIGHT = [[[0.081, 0.794], [0.131, 0.776], [0.149, 0.78], [0.106, 0.681], [0.12, 0.656], [0.149, 0.652], [0.166, 0.663], [0.184, 0.652], [0.202, 0.688], [0.248, 0.645], [0.279, 0.645], [0.329, 0.592], [0.336, 0.568], [0.322, 0.518], [0.336, 0.483], [0.325, 0.454], [0.35, 0.451], [0.364, 0.398], [0.35, 0.341], [0.322, 0.32], [0.29, 0.246], [0.29, 0.232], [0.311, 0.217], [0.283, 0.154], [0.283, 0.122], [0.297, 0.118], [0.272, 0.097], [0.276, 0.087], [0.24, 0.019], [0.258, 0.009], [0.248, -0.048], [0.272, -0.037], [0.325, 0.062], [0.329, 0.005], [0.286, -0.041], [0.29, -0.055], [0.255, -0.118], [0.202, -0.126], [0.244, -0.041], [0.237, -0.023], [0.202, -0.041], [0.156, -0.154], [0.177, -0.172], [0.159, -0.182], [0.138, -0.235], [0.18, -0.235], [0.248, -0.203], [0.262, -0.172], [0.276, -0.168], [0.301, -0.133], [0.364, -0.009], [0.364, 0.016], [0.382, 0.037], [0.382, 0.083], [0.371, 0.101], [0.385, 0.111], [0.385, 0.143], [0.371, 0.175], [0.393, 0.271], [0.393, 0.366], [0.417, 0.38], [0.467, 0.302], [0.509, 0.168], [0.576, -0.306], [0.541, -0.479], [0.509, -0.529], [0.453, -0.575], [0.396, -0.592], [0.336, -0.592], [0.304, -0.578], [0.269, -0.539], [0.265, -0.5], [0.244, -0.465], [0.248, -0.433], [0.23, -0.416], [0.184, -0.511], [0.18, -0.568], [0.163, -0.529], [0.117, -0.61], [0.088, -0.624], [0.025, -0.628], [-0.064, -0.596], [-0.156, -0.515], [-0.311, -0.285], [-0.361, -0.034], [-0.421, 0.019], [-0.382, 0.023], [-0.361, 0.041], [-0.339, 0.104], [-0.325, 0.115], [-0.35, 0.14], [-0.339, 0.164], [-0.378, 0.175], [-0.393, 0.129], [-0.414, 0.118], [-0.393, 0.161], [-0.4, 0.172], [-0.527, 0.179], [-0.587, 0.207], [-0.629, 0.21], [-0.707, 0.362], [-0.767, 0.451], [-0.792, 0.518], [-0.753, 0.55], [-0.732, 0.61], [-0.711, 0.592], [-0.644, 0.575], [-0.619, 0.589], [-0.598, 0.635], [-0.552, 0.617], [-0.492, 0.617], [-0.456, 0.592], [-0.336, 0.568], [-0.233, 0.621], [-0.194, 0.621], [-0.145, 0.667], [-0.085, 0.688], [-0.05, 0.741], [-0.014, 0.737], [0.014, 0.769]],
    [[0.449, 0.794], [0.477, 0.766], [0.481, 0.709], [0.463, 0.645], [0.46, 0.561], [0.449, 0.539], [0.41, 0.511], [0.403, 0.546], [0.424, 0.592], [0.41, 0.614], [0.442, 0.624], [0.424, 0.638], [0.424, 0.667], [0.442, 0.684], [0.431, 0.72]],
    [[0.725, 0.454], [0.753, 0.426], [0.728, 0.44], [0.7, 0.377], [0.75, 0.324], [0.771, 0.331], [0.792, 0.394], [0.799, 0.384], [0.764, 0.309], [0.774, 0.242], [0.76, 0.157], [0.721, 0.041], [0.69, -0.005], [0.654, -0.094], [0.647, -0.136], [0.619, 0.147], [0.566, 0.387], [0.598, 0.359], [0.615, 0.38], [0.626, 0.362], [0.644, 0.38], [0.69, 0.38], [0.718, 0.44], [0.686, 0.451]],
    [[-0.594, 0.076], [-0.594, 0.051], [-0.566, 0.069], [-0.548, 0.055], [-0.53, 0.016], [-0.477, -0.048], [-0.442, -0.154], [-0.538, -0.069], [-0.605, -0.027], [-0.612, 0.002], [-0.598, 0.012], [-0.633, 0.065]],
    [[0.23, -0.66], [0.35, -0.695], [0.41, -0.695], [0.424, -0.709], [0.403, -0.79], [0.378, -0.808], [0.378, -0.822], [0.329, -0.843], [0.318, -0.868], [0.205, -0.875], [0.216, -0.861], [0.219, -0.808], [0.202, -0.783], [0.18, -0.776], [0.134, -0.875], [-0.06, -0.882], [-0.145, -0.769], [-0.018, -0.755], [0.124, -0.688], [0.156, -0.695], [0.177, -0.677], [0.216, -0.684]]];
  const KEY_DARK = [[[0.262, 0.49], [0.294, 0.49], [0.294, 0.426], [0.226, 0.288], [0.233, 0.26], [0.191, 0.179], [0.113, 0.14], [0.088, 0.115], [0.039, 0.108], [-0.06, 0.115], [-0.067, 0.143], [-0.092, 0.143], [-0.074, 0.108], [-0.032, 0.097], [-0.032, 0.083], [-0.007, 0.069], [-0.021, 0.062], [-0.025, 0.03], [-0.05, -0.009], [-0.042, -0.041], [-0.081, -0.126], [-0.124, -0.122], [-0.138, -0.104], [-0.124, -0.058], [-0.141, -0.051], [-0.149, -0.009], [-0.177, -0.03], [-0.173, -0.002], [-0.191, 0.027], [-0.163, 0.108], [-0.173, 0.126], [-0.205, 0.115], [-0.216, 0.122], [-0.194, 0.182], [-0.18, 0.189], [-0.187, 0.207], [-0.17, 0.207], [-0.085, 0.263], [-0.046, 0.271], [0.127, 0.384], [0.194, 0.405], [0.244, 0.451]],
    [[-0.297, 0.14], [-0.212, 0.058], [-0.219, 0.03], [-0.18, -0.037], [-0.18, -0.08], [-0.138, -0.147], [-0.191, -0.267], [-0.24, -0.214], [-0.265, -0.147], [-0.269, -0.094], [-0.308, -0.058], [-0.325, -0.019], [-0.322, 0.03], [-0.332, 0.051]],
    [[0.018, 0.03], [0.053, 0.023], [0.057, -0.027], [-0.007, -0.143], [0.035, -0.14], [0.156, -0.034], [0.163, -0.048], [0.099, -0.189], [0.071, -0.221], [0.021, -0.242], [-0.053, -0.253], [-0.025, -0.172], [-0.032, -0.164], [-0.067, -0.193], [-0.06, -0.161], [-0.078, -0.172], [-0.081, -0.164], [-0.021, -0.009]],
    [[0.18, -0.78], [0.202, -0.787], [0.216, -0.808], [0.212, -0.861], [0.202, -0.875], [0.081, -0.882], [0.145, -0.872]]];
  // the face, swaying a little and swelling with the bass; its dark marks pulsing with the music
  function keyFace(lv, t, e, bass) {
    const s = 1.05 + 0.05 * bass, a = 0.04 * Math.sin(t * 0.5), out = [smooth(KEY_EDGE, 2, true)];
    for (const P of KEY_LIGHT) out.push(smooth(P, 2, true));
    KEY_DARK.forEach((P, i) => { const k = 1 + 0.06 * band(lv, 0.2 + i * 0.15); const cx = P.reduce((a, p) => a + p[0], 0) / P.length, cy = P.reduce((a, p) => a + p[1], 0) / P.length;
      out.push(smooth(P.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]), 2, true)); });
    return out.map((p) => turned(scaled(p, s, 0), a));
  }
  // ---- Marvel (2026-11-12; vizshapes.js says whose): the logos held still, swelling with the bass (lpLogo); Iron Man
  // reaching out, his palm's repulsor flaring with the bass; Mjolnir and the arc reactor turning (kitFlow)
  function marvelLogo(lv, t, e, bass) { return (marvelLogo.f || (marvelLogo.f = lpLogo(MV_LOGO, 1.0)))(lv, t, e, bass); }
  function avengersLogo(lv, t, e, bass) { return (avengersLogo.f || (avengersLogo.f = lpLogo(AV_LOGO, 0.95)))(lv, t, e, bass); }
  function mvMask(lv, t, e, bass) { return (mvMask.f || (mvMask.f = lpLogo(MV_MASK, 0.95)))(lv, t, e, bass); }
  function ironManFlow(lv, t, e, bass) {
    const s = Math.min(1.0, aspectNow * 0.6) * (1 + 0.03 * bass), a = 0.03 * Math.sin(t * 0.4);
    const rp = ironManFlow.rp || (ironManFlow.rp = (() => { const H = MV_IRONMAN.filter((P) => P.length <= 9); let x = 0, y = 0, n = 0;   // (the repulsor: the small holes in the palm)
      for (const P of H) for (const p of P) { x += p[0]; y += p[1]; n++; } return [x / n, y / n]; })());   // (audit 4 Dec: no ||= here or above, the 2019 TV's Chrome 63 can't read it)
    const k = 1 + 0.25 * bass;
    return MV_IRONMAN.map((P) => { const near = Math.hypot(P[0][0] - rp[0], P[0][1] - rp[1]) < 0.2;
      return turned(shut(P.map(([x, y]) => near ? [(rp[0] + (x - rp[0]) * k) * s, (rp[1] + (y - rp[1]) * k) * s] : [x * s, y * s])), a); });
  }
  function mjolnirFlow(lv, t, e, bass) { return (mjolnirFlow.f || (mjolnirFlow.f = kitFlow(kitWire(MV_KITS.mjolnir), { float: true, pitch: 0.2 })))(lv, t, e, bass); }
  function wandaCrown(lv, t, e, bass) { return (wandaCrown.f || (wandaCrown.f = lpLogo(WANDA_CROWN, 0.95)))(lv, t, e, bass); }   // (its front outline)
  // Three Days Grace (2026-11-12): the logos held still; One-X's paper chain with the marks on its chests
  function tdg2003(lv, t, e, bass) { return (tdg2003.f || (tdg2003.f = lpLogo(TDG_2003, 0.95)))(lv, t, e, bass); }
  function tdgLogo(lv, t, e, bass) { return (tdgLogo.f || (tdgLogo.f = lpLogo(TDG_LOGO, 1.0)))(lv, t, e, bass); }
  function tdg2018(lv, t, e, bass) { return (tdg2018.f || (tdg2018.f = lpLogo(TDG_2018, 1)))(lv, t, e, bass); }
  function tdg2024(lv, t, e, bass) { return (tdg2024.f || (tdg2024.f = lpLogo(TDG_2024, 1)))(lv, t, e, bass); }
  function tdgOneX(lv, t, e, bass) { return (tdgOneX.f || (tdgOneX.f = lpLogo(TDG_ONEX.chain.concat(TDG_ONEX.marks), 1.0)))(lv, t, e, bass); }
  function dreadMace(lv, t, e, bass) { return (dreadMace.f || (dreadMace.f = lpLogo(MACE_FLOW, 1.0)))(lv, t, e, bass); }   // (Doom's Dreadmace, side on)
  function shieldSaw(lv, t, e, bass) { return (shieldSaw.f || (shieldSaw.f = lpLogo(SAW_FLOW, 1.0)))(lv, t, e, bass); }   // (Doom's Shield Saw, face on)
  // ---- space (2026-11-16, the user's ask): Saturn, Jupiter, a black hole and a galaxy, drawn
  // flat for Flow (Waves has them in the round, vizmesh.js). Usual shapes, so they can share the
  // screen with another one.
  // Saturn, leaning: its ball with cloud bands rippling across it, and its rings round it, the
  // C and B rings, the dark Cassini division and the A ring, widening with the bass.
  function flowSaturn(lv, t, e, bass) {
    const R = 0.3 * (1 + 0.16 * band(lv, 0.08)), out = [ell(0, 0, R, R * 0.93, 64)];
    for (let k = 0; k < 6; k++) {                                       // the cloud bands, across the ball
      const y = (-0.8 + k * 0.32) * R * 0.93, w = Math.sqrt(Math.max(0, 1 - (y / (R * 0.93)) ** 2)) * R;
      out.push(line(28, (x) => [x * w * 0.98, y + 0.05 * R * Math.sin(x * 4 + t * 0.8 + k) * (0.4 + band(lv, 0.2 + k * 0.1))]));
    }
    const s = 1 + 0.12 * bass + 0.08 * band(lv, 0.2);
    for (const rx of [1.22, 1.5, 1.72, 2.05, 2.3]) out.push(ell(0, 0, R * rx * s, R * rx * s * 0.3, 80));
    return out.map((p) => about(p, 0, 0, -0.32));
  }
  // Jupiter: its ball, a dozen belts and zones churning across it, and the Great Red Spot coming
  // round with it (narrowing as it goes over the edge), with two white ovals below.
  function flowJupiter(lv, t, e, bass) {
    const R = 0.42 * (1 + 0.14 * band(lv, 0.08)), out = [ell(0, 0, R, R * 0.94, 72)];
    for (let k = 0; k < 9; k++) {
      const y = (-0.88 + k * 0.22) * R * 0.94, w = Math.sqrt(Math.max(0, 1 - (y / (R * 0.94)) ** 2)) * R;
      out.push(line(44, (x) => [x * w * 0.99,
        y + 0.035 * R * Math.sin(x * 5 - t * (0.5 + 0.18 * (k % 3)) + k) * (0.5 + band(lv, 0.15 + k * 0.08))]));
    }
    const a = t * 0.22, front = Math.cos(a);                            // the spot, round the front
    if (front > 0.1) out.push(ell(R * 0.66 * Math.sin(a), -0.3 * R, 0.2 * R * front, 0.11 * R * (1 + 0.3 * bass), 28));
    for (let i = 0; i < 2; i++) {
      const b = a + 1.7 + i * 0.5, fr = Math.cos(b);
      if (fr > 0.1) out.push(ell(R * 0.66 * Math.sin(b), -0.56 * R, 0.07 * R * fr, 0.045 * R, 16));
    }
    return out;
  }
  // A black hole: the event horizon, the photon ring round it, and the accretion disc almost edge
  // on, its far half bent up over the top of the hole and streaked with gas; it widens with the bass.
  function flowBlackHole(lv, t, e, bass) {
    const R = 0.2 * (1 + 0.1 * bass), out = [ell(0, 0, R, R, 48), ell(0, 0, R * 1.32, R * 1.32, 72)];
    for (let k = 0; k < 4; k++) {
      const rx = R * (1.75 + k * 0.6) * (1 + 0.14 * band(lv, 0.1 + k * 0.2) + 0.12 * bass), ry = rx * 0.17;
      const lift = (R * 1.45) / (1 + k * 0.9);                           // its light bent round the hole
      out.push(line(96, (x) => { const w = (x + 1) * Math.PI;
        return [rx * Math.cos(w), ry * Math.sin(w) + (Math.sin(w) > 0 ? lift * Math.sin(w) ** 0.6 : 0)]; }, true));
    }
    for (let k = 0; k < 10; k++) {                                      // gas streaming round it
      const w = (k / 10) * TAU + t * 0.5, r0 = R * 1.8, r1 = r0 + R * (0.5 + 1.6 * band(lv, (k / 10) % 1));
      out.push([[r0 * Math.cos(w), r0 * 0.17 * Math.sin(w)], [r1 * Math.cos(w), r1 * 0.17 * Math.sin(w)]]);
    }
    return out;
  }
  // A galaxy, leaning: two grand arms winding out of the bar across its bulge with a shorter spur
  // between each pair, knots of new stars along them, and the bulge itself; it turns slowly and
  // the arms swell with the music.
  function flowGalaxy(lv, t, e, bass) {
    const out = [], SQ = 0.5;
    for (let k = 0; k < 4; k++) {
      const main = k < 2, a0 = (k % 2) * Math.PI + (main ? 0 : 1.1) + t * 0.12;
      out.push(line(96, (x) => { const s = (x + 1) / 2, r = (main ? 0.1 : 0.28) + s * (main ? 0.6 : 0.34) * (1 + 0.2 * band(lv, s));
        const a = a0 + 2.1 * Math.log(r / 0.1);
        return [r * Math.cos(a) * 1.25, r * Math.sin(a) * SQ]; }));
    }
    for (let k = 0; k < 8; k++) {                                       // knots of new stars along the arms
      const s = 0.3 + (k % 4) * 0.2, r = 0.1 + s * 0.6, a = (k < 4 ? 0 : Math.PI) + 2.1 * Math.log(r / 0.1) + t * 0.12;
      const q = 0.018 + 0.03 * band(lv, s);
      out.push(ell(r * Math.cos(a) * 1.25, r * Math.sin(a) * SQ, q * 1.25, q * SQ, 12));
    }
    const b = 0.16 * (1 + 0.25 * bass);
    out.push(ell(0, 0, b * 1.25, b * SQ * 1.2, 40), ell(0, 0, b * 2.3 * 1.25, b * 0.7 * SQ, 40));   // the bulge and its bar
    return out.map((p) => about(p, 0, 0, -0.3));
  }
  function bfmvLogo(lv, t, e, bass) { return (bfmvLogo.f || (bfmvLogo.f = lpLogo(BFMV_LOGO, 1.25)))(lv, t, e, bass); }   // (Bullet For My Valentine's logo)
  function dfWord(lv, t, e, bass) { return (dfWord.f || (dfWord.f = lpLogo(DF_WORD, 0.95)))(lv, t, e, bass); }   // (Deftones' wordmark)
  function shieldLogo(lv, t, e, bass) { return (shieldLogo.f || (shieldLogo.f = lpLogo(SHIELD_LOGO, 0.95)))(lv, t, e, bass); }
  function arcFlow(lv, t, e, bass) { return (arcFlow.f || (arcFlow.f = lpLogo(ARC_LOGO, 0.95)))(lv, t, e, bass); }   // (the user's picture, 2026-11-12)
  // Ohms' eyes (2026-11-12, traced from the user's picture): held still, swelling a little with the bass, turning a touch
  function ohmsEyes(lv, t, e, bass) {
    const s = Math.min(1.0, aspectNow * 0.6) * (1 + 0.04 * bass), a = 0.03 * Math.sin(t * 0.4);
    return OHMS_EYES.map((P) => turned(shut(P.map(([x, y]) => [x * s, y * s])), a));
  }
  function heartbeat(lv, t, e, bass) {
    const p = [], n = 400, ph = (t * 0.6) % 1, G = (b, c, w) => Math.exp(-(((b - c) / w) ** 2));
    for (let i = 0; i <= n; i++) {
      const x = -1 + (2 * i) / n, b = ((((i / n - ph) % 1) + 1) % 1 * 2) % 1;
      p.push([x, 0.08 * G(b, 0.2, 0.03) - 0.12 * G(b, 0.3, 0.012) + (0.55 + 0.35 * bass) * G(b, 0.33, 0.012) - 0.2 * G(b, 0.36, 0.012) + 0.12 * G(b, 0.52, 0.04)]);
    }
    return [p];
  }
  function hellsBell(lv, t, e, bass) {
    const sw = 0.3 * Math.sin(t * 2.2) * (0.3 + bass), prof = [[0, 0.8], [0.12, 0.79], [0.22, 0.72], [0.3, 0.55], [0.34, 0.2], [0.42, -0.2], [0.58, -0.42], [0.66, -0.5]];
    const out = [prof.map(([x, y]) => [-x, y]).reverse().concat(prof.slice(1)), ell(0, -0.5, 0.66, 0.08, 36), ell(0, 0.87, 0.07, 0.07, 16)];
    const cx = -Math.sin(sw) * 0.5;
    out.push([[0, 0.75], [cx * 0.6, -0.45]], ell(cx * 0.65, -0.55, 0.07, 0.07, 16));            // (its clapper, swinging the other way)
    return out.map((p) => turned(p.map(([x, y]) => [x, y - 0.9]), sw).map(([x, y]) => [x, y + 0.82]));
  }
  const HEART = (() => { const p = []; for (let i = 0; i <= 80; i++) { const a = (i / 80) * TAU;
    p.push([(16 * Math.sin(a) ** 3) / 17, (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 17 + 0.15]); } return p; })();
  function hearts(lv, t, e, bass) {
    const k = 1 + 0.12 * bass + 0.04 * Math.max(0, Math.sin(t * 6)) ** 12;
    return [0.85, 0.62, 0.4].map((s) => HEART.map(([x, y]) => [x * s * k, y * s * k]));
  }
  function cupidArrow(lv, t, e, bass) {
    const k = 0.62 * (1 + 0.08 * bass), out = [HEART.map(([x, y]) => [x * k, y * k])], a = 0.45, c = Math.cos(a), s = Math.sin(a), d = 0.03 * Math.sin(t * 0.8);
    const P = (u, v) => [(u + d) * c - v * s, (u + d) * s + v * c];
    out.push([P(-1.0, 0), P(-0.5, 0)], [P(0.5, 0), P(0.95, 0)], [P(0.83, 0.07), P(0.97, 0), P(0.83, -0.07)]);   // (the arrow through it, its head)
    for (const f of [0, 0.07, 0.14]) out.push([P(-0.9 + f, 0), P(-1.0 + f, 0.08)], [P(-0.9 + f, 0), P(-1.0 + f, -0.08)]);   // (its flights)
    return out;
  }
  const LEAF = (() => { const p = []; for (let i = 0; i <= 48; i++) { const a = (i / 48) * TAU;   // (a heart, its point at the middle)
    p.push([(0.46 * 16 * Math.sin(a) ** 3) / 17, 0.46 * ((13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 17 + 1)]); } return p; })();
  function shamrock(lv, t, e, bass) {
    const out = [];
    for (let k = 0; k < 3; k++) { const g = 1 + 0.15 * band(lv, k / 3 + 0.05); out.push(turned(LEAF.map(([x, y]) => [x * g, y * g]), (k * TAU) / 3)); }
    out.push([[0, -0.05], [0.05, -0.4], [0.14, -0.7], [0.26, -0.95]]);
    return out.map((p) => turned(p.map(([x, y]) => [x, y + 0.08]), 0.08 * Math.sin(t * 0.7)));
  }
  function goldPot(lv, t, e, bass) {
    const out = [[[-0.42, 0], [-0.55, -0.25], [-0.5, -0.55], [-0.3, -0.75], [0.3, -0.75], [0.5, -0.55], [0.55, -0.25], [0.42, 0]], ell(0, 0, 0.47, 0.07, 36)];
    out.push([[-0.3, -0.75], [-0.38, -0.88]], [[0.3, -0.75], [0.38, -0.88]]);
    for (const r of [0.5, 0.42, 0.34]) out.push(arc(-0.45, 0.02, r, r, 0, Math.PI, 36));     // (a rainbow down into it)
    for (let k = 0; k < 6; k++) {                                                            // (coins flying up out of it with the music)
      const f = (t * 0.45 + k / 6) % 1, x = 0.12 + 0.28 * Math.sin(k * 2.3) * f, y = 0.05 + f * 0.85 * (0.4 + band(lv, k / 6 + 0.05)), w = 0.06 * Math.abs(Math.cos(t * 3 + k)) + 0.01;
      out.push(ell(x, y, w, 0.06, 16));
    }
    for (let j = 0; j < 5; j++) out.push(arc(-0.32 + j * 0.16, 0.02, 0.08, 0.06, 0, Math.PI, 8));   // (the gold heaped in it)
    return out.map((p) => p.map(([x, y]) => [x + 0.1, y + 0.05]));
  }
  function poppyFlower(lv, t, e, bass) {
    const b = 1 + 0.03 * Math.sin(t * 0.5) + 0.04 * bass, R = (th) => { let m = 0; for (let k = 0; k < 4; k++) {
      const dl = th - (Math.PI / 4 + (k * Math.PI) / 2); m = Math.max(m, 0.36 * Math.cos(dl) + Math.sqrt(0.42 * 0.42 - (0.36 * Math.sin(dl)) ** 2)); } return m * b * (1 + 0.025 * Math.sin(th * 11)); };
    const p = []; for (let i = 0; i <= 96; i++) { const th = (i / 96) * TAU; p.push([R(th) * Math.cos(th), R(th) * Math.sin(th)]); }
    const out = [p, ell(0, 0, 0.16, 0.16, 24)];
    for (let k = 0; k < 10; k++) { const a = (k * TAU) / 10 + 0.2; out.push([[Math.cos(a) * 0.16, Math.sin(a) * 0.16], [Math.cos(a) * 0.23, Math.sin(a) * 0.23]]); }   // (its stamens)
    return out.map((q) => turned(q, 0.05 * Math.sin(t * 0.2)));
  }
  function dawnSun(lv, t, e, bass) {
    const hy = -0.3, y0 = hy + 0.04 * Math.sin(t * 0.15), out = [[[-1, hy], [1, hy]], arc(0, y0, 0.42, 0.42, Math.max(0, Math.asin((hy - y0) / 0.42)), Math.PI - Math.max(0, Math.asin((hy - y0) / 0.42)), 40)];
    for (let k = 0; k <= 12; k++) { const a = (k / 12) * Math.PI, L = 0.12 + 0.25 * band(lv, (k / 13) * 0.7 + 0.03);   // (its rays, gently with the music)
      out.push([[Math.cos(a) * 0.5, y0 + Math.sin(a) * 0.5], [Math.cos(a) * (0.55 + L), y0 + Math.sin(a) * (0.55 + L)]]); }
    for (let k = 1; k <= 3; k++) { const y = hy - k * 0.16, w = 0.75 - k * 0.15; out.push([[-w, y], [w, y]]); }   // (the sea, calm)
    return out;
  }
  function majorasMask(lv, t, e, bass) {
    // (the mask, bobbing and swaying; its horns longer with the music, its eyes' irises pulsing with the bass)
    const y0 = 0.03 * Math.sin(t * 0.8), sw = 0.06 * Math.sin(t * 0.5), sp = 1 + 0.3 * bass + 0.15 * band(lv, 0.3), out = [majoraFace()];
    for (const h of majoraHorns(sp)) out.push(h);                                                       // (the horns, standing apart)
    for (const p of majoraLines()) out.push(p);                                                         // (the sockets and markings)
    for (const s of [1, -1]) {
      const ex = s * MJ_EYE[0], ey = MJ_EYE[1], ir = 0.07 * (1 + 0.25 * bass);
      out.push(ell(ex, ey, 0.13, 0.13, 44), ell(ex, ey, ir, ir, 36), ell(ex, ey, 0.03, 0.03, 16));       // (the eyes: rim, iris, pupil)
    }
    return out.map((p) => turned(p.map(([x, y]) => [x, y + y0]), sw));
  }
  function majinM(lv, t, e, bass) {
    const s = 1.1 * (1 + 0.12 * bass);
    return [scaled(MAJIN_M, s), scaled(MAJIN_M, s * 1.12),
      ring(140, (q) => 0.82 + 0.16 * band(lv, Math.abs(q - 0.5) * 2) * (0.6 + 0.4 * Math.sin(q * TAU * 11 + t * 4)), t * 0.3)];
  }

  // ---- Halo (StormAmp's own drawings; redrawn 2026-11-28, the user's ask to improve them). The ring world: a broad
  // band seen tilted, slowly turning, the gas giant behind it with its lit side and bands. Its inner edges ripple
  // a little with the music, no lines across it (the user's). Rising ring: the ring as you see it standing on it, a band leaving the horizon
  // wide and narrowing as it climbs away into the sky, curving a little, just its edges;
  // the hills on the horizon with the music, a few stars
  function haloRing(lv, t, e, bass) {
    // (in perspective, the user's, 2026-11-28: drawn flat it read as an oval. The near side is nearer: bigger, lower,
    // its band deeper; the far side smaller and further back)
    const out = [], tilt = 0.32 + 0.06 * Math.sin(t * 0.15), turn = -0.14 + 0.08 * Math.sin(t * 0.09), R = 0.9 * (1 + 0.04 * bass), w = 0.12, D = 2.1;
    const ct = Math.cos(turn), st = Math.sin(turn), up = Math.sqrt(1 - tilt * tilt);
    const pt = (a, r, dz) => {
      const x = r * Math.cos(a), y = r * Math.sin(a) * tilt + dz * up, z = r * Math.sin(a) * up - dz * tilt, k = D / (D + z);
      const X = x * k, Y = y * k - 0.12; return [X * ct - Y * st, X * st + Y * ct];
    };
    // the planet behind (up and to the right), its terminator and two bands
    const P = [0.5, 0.42], pr = 0.24;
    out.push(ring(90, () => pr, 0, P[0], P[1]));
    out.push(line(40, (x) => { const a = x * Math.PI / 2; return [P[0] - pr * 0.45 * Math.cos(a), P[1] + pr * Math.sin(a)]; }));
    for (const [y, k] of [[0.35, 0.94], [-0.2, 0.98]]) { const h = pr * Math.sqrt(1 - y * y) * k; out.push(line(24, (x) => [P[0] + x * h, P[1] + y * pr + 0.012 * Math.sin(x * 3)])); }
    // the band's two edges, all the way round
    const loop = (r, dz) => Array.from({ length: 145 }, (_, i) => pt((i / 144) * TAU, r, dz));
    out.push(loop(R, w), loop(R, -w));
    // (no lines across or along the band, the user's, 2026-11-28: its inner edges just ripple a little with the music)
    const ripple = (dz) => Array.from({ length: 145 }, (_, i) => { const q = i / 144; return pt(q * TAU, R * (0.975 - 0.03 * band(lv, Math.abs(q - 0.5) * 2)), dz); });
    out.push(ripple(w), ripple(-w));
    return out;
  }
  function ringRise(lv, t, e, bass) {
    const out = [], hz = -0.6, x0 = -0.05;
    // the hills on the horizon, with the music
    out.push(line(140, (x) => [x * 0.98, hz - 0.02 + 0.035 * Math.sin(x * 7 + 1) + 0.025 * Math.sin(x * 19) + 0.16 * band(lv, Math.abs(x)) ** 1.3]));
    // the band: q 0 at the horizon, 1 at the top of the screen; half its width, flaring at the foot like the picture
    const hw = (q) => (0.045 + 0.05 * (1 - q) + 0.42 * (1 - q) ** 7) * (1 + 0.04 * bass);
    const cx = (q) => x0 + 0.1 * q * q, cy = (q) => hz + q * 1.72;
    const edge = (k) => line(120, (x) => { const q = ((x + 1) / 2) ** 1.6; return [cx(q) + k * hw(q), cy(q)]; });
    out.push(edge(-1), edge(1));
    // (just its edges: no lines across it or down it, the user's, 2026-11-28)
    for (const [x, y, k] of [[-0.66, 0.62, 0.1], [0.6, 0.32, 0.5], [-0.42, 0.2, 0.8], [0.75, 0.75, 0.3], [0.32, 0.86, 0.6]])
      out.push(star(x, y, 0.022 + 0.03 * band(lv, k), t * 0.3, 4, 0.35));
    return out;
  }

  // ---- The Sims: the plumbob (StormAmp's own drawing of the green diamond), turning and bobbing, a smaller one
  // inside pulsing with the music; Build mode's grid, its walls rising with the music
  function plumbob(lv, t, e, bass) {
    const n = 6, a0 = t * (0.6 + 0.8 * e), R = 0.27 * (1 + 0.15 * bass), top = 0.5, bot = -0.62, tilt = 0.16, bob = 0.04 * Math.sin(t * 1.3);
    const v = [];
    for (let i = 0; i < n; i++) { const a = a0 + (i * TAU) / n; v.push([R * Math.cos(a), R * tilt * Math.sin(a)]); }
    const T = [0, top], B = [0, bot], out = [v.concat([v[0]])];
    for (const p of v) out.push([T, p, B]);
    const k = 0.4 + 0.3 * band(lv, 0.3);
    out.push([[0, top * k], [R * k, 0], [0, bot * k], [-R * k, 0], [0, top * k]]);
    return out.map((p) => p.map(([x, y]) => [x, y + bob + 0.04]));
  }
  function buildGrid(lv, t, e, bass) {
    const N = 8, h2 = N / 2, s = 0.105, out = [];
    const iso = (x, z, h = 0) => [(x - z) * s * 0.95, -(x + z) * s * 0.5 - 0.18 + h];
    for (let i = -h2; i <= h2; i++) out.push([iso(i, -h2), iso(i, h2)], [iso(-h2, i), iso(h2, i)]);
    for (let i = -h2; i < h2; i++) {                                     // (the back walls: each as high as its part of the music)
      const hb = 0.04 + 0.42 * band(lv, (i + h2) / N), hl = 0.04 + 0.42 * band(lv, (h2 - 1 - i) / N + 0.02);
      out.push([iso(i, -h2), iso(i, -h2, hb), iso(i + 1, -h2, hb), iso(i + 1, -h2)]);
      out.push([iso(-h2, i), iso(-h2, i, hl), iso(-h2, i + 1, hl), iso(-h2, i + 1)]);
    }
    const c = (t * 0.4) % N, x = Math.floor(c) - h2;                     // (a tile being laid, along the front)
    out.push([iso(x, h2 - 1), iso(x + 1, h2 - 1), iso(x + 1, h2), iso(x, h2), iso(x, h2 - 1)]);
    return out;
  }

  // the self-titled album's skull (redrawn 2026-11-12 from the user's picture of the cover: vizshapes DF_SKULL, the same
  // trace as Waves' solid one): its outline, eye sockets, nose and the slots by its teeth, swelling with the bass. (It
  // was "skull" too, the sugar skull's name, so one hid the other: now dfSkull)
  function dfSkull(lv, t, e, bass) { return (dfSkull.f || (dfSkull.f = lpLogo(DF_SKULL, 0.98)))(lv, t, e, bass); }

  // ---- Disturbed: the Believe symbol (StormAmp's drawings after the covers)
  // a shape's outlines: where f turns true or false on an n-wide grid over the box, as polylines
  function outlines(f, x0, x1, y0, y1, N, eps) {
    const M = Math.round((N * (y1 - y0)) / (x1 - x0)), dx = (x1 - x0) / N, dy = (y1 - y0) / M, v = new Uint8Array((N + 1) * (M + 1));
    for (let j = 0; j <= M; j++) for (let i = 0; i <= N; i++) v[j * (N + 1) + i] = f(x0 + i * dx, y0 + j * dy) ? 1 : 0;
    const H = N * (M + 1), link = new Map(), add = (a, b) => { (link.get(a) || link.set(a, []).get(a)).push(b); (link.get(b) || link.set(b, []).get(b)).push(a); };
    const hE = (i, j) => j * N + i, vE = (i, j) => H + j * (N + 1) + i;
    const pt = (e) => (e < H ? [x0 + ((e % N) + 0.5) * dx, y0 + Math.floor(e / N) * dy] : [x0 + ((e - H) % (N + 1)) * dx, y0 + (Math.floor((e - H) / (N + 1)) + 0.5) * dy]);
    for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) {
      const a = v[j * (N + 1) + i], b = v[j * (N + 1) + i + 1], c = v[(j + 1) * (N + 1) + i + 1], d = v[(j + 1) * (N + 1) + i];
      const E = [a !== b && hE(i, j), b !== c && vE(i + 1, j), c !== d && hE(i, j + 1), d !== a && vE(i, j)].filter((e) => e !== false);
      if (E.length === 2) add(E[0], E[1]);
      else if (E.length === 4) { if (a) { add(E[0], E[3]); add(E[1], E[2]); } else { add(E[0], E[1]); add(E[2], E[3]); } }
    }
    const seen = new Set(), out = [];
    const rdp = (P) => { if (P.length < 3) return P; const A = P[0], B = P[P.length - 1]; let mx = 0, mi = 0;
      for (let i = 1; i < P.length - 1; i++) { const L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1, d = Math.abs((B[1] - A[1]) * P[i][0] - (B[0] - A[0]) * P[i][1] + B[0] * A[1] - B[1] * A[0]) / L; if (d > mx) { mx = d; mi = i; } }
      return mx > eps ? rdp(P.slice(0, mi + 1)).slice(0, -1).concat(rdp(P.slice(mi))) : [A, B]; };
    for (const k0 of link.keys()) {
      if (seen.has(k0)) continue;
      const chain = [k0]; seen.add(k0); let k = k0;
      for (;;) { const nx = link.get(k).find((q) => !seen.has(q)); if (nx === undefined) break; seen.add(nx); chain.push(nx); k = nx; }
      if (chain.length < 6) continue;
      const P = chain.map(pt), h = P.length >> 1, line = rdp(P.slice(0, h + 1)).slice(0, -1).concat(rdp(P.slice(h).concat([P[0]])));
      out.push(line);
    }
    return out;
  }
  // the Believe symbol, as on the cover (its outlines: the red showing between the silver), pulsing with
  // the bass, swaying a little
  let believeLines = null;
  function believe(lv, t, e, bass) {
    if (!believeLines) believeLines = outlines(believeIn, -0.7, 0.7, -0.68, 0.98, 260, 0.004);
    const s = 1.02 + 0.05 * bass;
    return believeLines.map((p) => turned(scaled(p, s, -0.145), 0.03 * Math.sin(t * 0.6)));
  }

  // ---- more of the usual shapes (2026-12-10, the user's ask after looking at G-Force; StormAmp's own drawings):
  // gears, a spirograph, walls of spectrum, a record, aurora curtains, a radar, a tornado, a dodecahedron, Metatron's
  // cube. Added at the end of SHAPES (GF_SHAPES), named so in vizset.js VIZ_NAMES.shapes and flowUsual.
  function gear(cx, cy, R, teeth, depth, a) {
    return ring(teeth * 8, (q) => { const f = (q * teeth) % 1; return R + (f > 0.12 && f < 0.5 ? depth : 0); }, a, cx, cy);
  }
  function gfGears(lv, t, e, bass) {
    const out = [], ra = 0.34, rb = 0.22, d = 0.045 + 0.05 * bass, sp = 0.35 + 0.6 * e;
    const ax = -0.22 * Math.min(1.6, aspectNow), bx = ax + ra + rb + d * 0.6, cyB = 0.06;
    const a = t * sp, b = -a * (16 / 11) + Math.PI / 11;
    out.push(gear(ax, 0, ra, 16, d, a), ring(24, () => 0.06 + 0.03 * band(lv, 0.1), a, ax, 0));
    out.push(gear(bx, cyB, rb, 11, d * 0.9, b), ring(20, () => 0.045 + 0.03 * band(lv, 0.5), b, bx, cyB));
    for (let k = 0; k < 4; k++) { const s = a + k * Math.PI / 2; out.push([[ax + 0.07 * Math.cos(s), 0.07 * Math.sin(s)], [ax + (ra - 0.03) * Math.cos(s), (ra - 0.03) * Math.sin(s)]]); }
    const rc = 0.13, cx = ax - 0.02, cy = -(ra + rc + d * 0.6) + 0.02, c = -a * (16 / 7);
    out.push(gear(cx, cy, rc, 7, d * 0.8, c));
    return out;
  }
  function gfSpiro(lv, t, e, bass) {                       // a spirograph: a new one every 12 s
    const k = Math.floor(t / 12), r1 = seeded(k * 977 + 13);
    const R = 1, r = [0.22, 0.27, 0.31, 0.36, 0.41, 0.45][Math.floor(r1() * 6)], d = 0.5 + 0.45 * r1() + 0.25 * bass;
    const s = 0.62 / (R - r + d), turns = 12;
    return [line(900, (x) => { const u = (x + 1) * Math.PI * turns, w = 1 + 0.15 * band(lv, ((x + 1) / 2 * 6) % 1);
      const px = (R - r) * Math.cos(u) + d * Math.cos(((R - r) / r) * u), py = (R - r) * Math.sin(u) - d * Math.sin(((R - r) / r) * u);
      const a = t * 0.1; return [s * w * (px * Math.cos(a) - py * Math.sin(a)), s * w * (px * Math.sin(a) + py * Math.cos(a))]; })];
  }
  function gfWalls(lv, t, e, bass) {                       // walls of the spectrum, going off into the distance
    const out = [], W = Math.min(1.5, aspectNow * 0.85);
    for (let j = 0; j < 6; j++) {
      const z = ((j + t * 0.25) % 6) / 6, s = 0.12 + 0.88 * (1 - z) ** 1.5;
      for (const sg of [-1, 1]) out.push(line(64, (x) => [x * W * s, sg * s * (0.12 + 0.75 * band(lv, Math.abs(x)) ** 1.3)]));
    }
    return out;
  }
  function gfVinyl(lv, t, e, bass) {                       // a record turning, its grooves shaking with the music, the arm on it
    const R = 0.62 + 0.03 * bass, a = t * 3.5, out = [ring(120, () => R, a)];
    for (let k = 0; k < 5; k++) { const r = R * (0.42 + 0.11 * k); out.push(ring(140, (q) => r * (1 + 0.035 * band(lv, (q + k * 0.2) % 1)), a + k)); }
    out.push(ring(48, () => R * 0.26, a), [[R * 0.2 * Math.cos(a), R * 0.2 * Math.sin(a)], [R * 0.08 * Math.cos(a), R * 0.08 * Math.sin(a)]]);
    const px = R * 1.05, py = R * 0.85, sw = 0.03 * Math.sin(t * 0.7);
    out.push([[px, py], [px - 0.08, py - 0.25], [R * 0.6 + sw, -R * 0.1]]);
    return out;
  }
  function gfAurora(lv, t, e, bass) {                      // curtains of light hanging from a wavy line
    const out = [], W = Math.min(1.6, aspectNow * 0.9);
    for (let c = 0; c < 2; c++) {
      const top = (x) => 0.45 - 0.15 * c + 0.12 * Math.sin(x * 2.3 + t * (0.4 + 0.15 * c) + c) + 0.05 * Math.sin(x * 5.1 - t * 0.7);
      out.push(line(80, (x) => [x * W, top(x)]));
      for (let i = 0; i <= 34; i++) {
        const x = -1 + 2 * i / 34 + 0.02 * Math.sin(t + i), y = top(x), L = 0.15 + 0.55 * band(lv, (i / 34 + c * 0.37) % 1) + 0.1 * bass;
        out.push([[x * W, y], [x * W + 0.03 * Math.sin(t * 0.8 + i * 0.4), y - L]]);
      }
    }
    return out;
  }
  // (later on 2026-12-10, after G-Force's wave shapes; StormAmp's own)
  function gfBars(lv, t, e, bass) {                        // spectrum bars, mirrored up and down from the middle
    const out = [], n = 28, W = Math.min(1.5, aspectNow * 0.85);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1) * 2 - 1) * W, h = 0.04 + 0.6 * band(lv, Math.abs(i / (n - 1) * 2 - 1)) ** 1.2, w = W / n * 0.7;
      out.push([[x - w, -h], [x - w, h], [x + w, h], [x + w, -h], [x - w, -h]]); }
    return out;
  }
  function gfRound(lv, t, e, bass) {                       // the spectrum all round, spokes out from a ring
    const out = [ring(96, () => 0.22 + 0.02 * bass, t * 0.2)], n = 64;
    for (let i = 0; i < n; i++) { const a = t * 0.2 + (i / n) * TAU, L = 0.05 + 0.5 * band(lv, Math.abs(i / n * 2 - 1)) ** 1.1;
      out.push([[0.25 * Math.cos(a), 0.25 * Math.sin(a)], [(0.25 + L) * Math.cos(a), (0.25 + L) * Math.sin(a)]]); }
    return out;
  }
  function gfCorridor(lv, t, e, bass) {                    // a corridor going away, frames rushing out at you, turning slowly
    const out = [], a = 0.3 * Math.sin(t * 0.15);
    for (let j = 0; j < 8; j++) { const z = 1 - ((j + t * 0.6) % 8) / 8, s = 0.08 / (z + 0.06), lvl = band(lv, j / 8);
      const pts = [[-1, -0.7], [1, -0.7], [1, 0.7], [-1, 0.7], [-1, -0.7]].map(([x, y]) => { const X = x * s * (1 + 0.1 * lvl), Y = y * s; return [X * Math.cos(a) - Y * Math.sin(a), X * Math.sin(a) + Y * Math.cos(a)]; });
      out.push(pts); }
    for (const [x, y] of [[-1, -0.7], [1, -0.7], [1, 0.7], [-1, 0.7]]) out.push([[x * 0.08 / 1.06 * Math.cos(a) - y * 0.08 / 1.06 * Math.sin(a), x * 0.08 / 1.06 * Math.sin(a) + y * 0.08 / 1.06 * Math.cos(a)], [x * 2 * Math.cos(a) - y * 2 * Math.sin(a), x * 2 * Math.sin(a) + y * 2 * Math.cos(a)]]);
    return out;
  }
  function gfDisco(lv, t, e, bass) {                       // a mirror ball, its spots of light thrown round the room
    const out = [], R = 0.2 + 0.02 * bass;
    for (let k = -3; k <= 3; k++) { const y = (k / 4) * R; out.push(line(24, (x) => [x * Math.sqrt(Math.max(0, R * R - y * y)), y])); }
    for (let k = 0; k < 8; k++) { const a = t * 0.8 + (k / 8) * Math.PI; out.push(line(24, (x) => { const y = x * R; return [Math.cos(a) * Math.sqrt(Math.max(0, R * R - y * y)), y]; })); }
    for (let k = 0; k < 14; k++) { const a = t * 0.5 + k * 2.4, r = 0.45 + 0.4 * ((k * 0.37) % 1), x = r * Math.cos(a) * aspectNow * 0.9, y = r * Math.sin(a) * 0.9, lvl = band(lv, k / 14);
      if (lvl > 0.15) out.push(ring(10, () => 0.01 + 0.04 * lvl, 0, x, y)); }
    return out;
  }
  const voiceHist = []; let voiceLast = -1;
  function gfVoice(lv, t, e, bass) {                       // a voice print: the spectrum's recent past, scrolling up the screen
    if (Math.abs(t - voiceLast) > 0.07) { voiceHist.unshift(Array.from({ length: 40 }, (_, i) => band(lv, i / 39))); voiceHist.length = Math.min(voiceHist.length, 22); voiceLast = Math.abs(t - voiceLast) > 0.5 ? t : voiceLast + 0.07; }   // (on the beat of its rows, not a little late each time: 2026-12-21)
    const W = Math.min(1.5, aspectNow * 0.85);
    const f = Math.min(1, Math.max(0, (t - voiceLast) / 0.07));   // (sliding on between rows, not a row at a time: 2026-12-21)
    return voiceHist.map((h, k) => fade(line(40, (x) => [x * W, -0.8 + (k + f) * 0.075 + 0.07 * h[Math.round((Math.abs(x)) * 39)]]), k === 0 ? f : k === 21 ? 1 - f : 1));   // (the newest fading in, the oldest out)
  }
  function gfTurnBars(lv, t, e, bass) {                    // turning bars, a turning cross and arcs, at three speeds
    const out = [];
    for (let k = 0; k < 3; k++) { const a = t * (0.4 + 0.3 * k) * (k % 2 ? -1 : 1), L = 0.25 + 0.2 * k + 0.1 * band(lv, k / 3), c = Math.cos(a), s = Math.sin(a);
      out.push([[-L * c, -L * s], [L * c, L * s]]); }
    const b = -t * 0.6, X = 0.62 + 0.05 * bass;
    for (const d of [0, Math.PI / 2]) out.push([[-X * Math.cos(b + d), -X * Math.sin(b + d)], [X * Math.cos(b + d), X * Math.sin(b + d)]]);
    for (let k = 0; k < 4; k++) { const a0 = t * 0.9 + (k * TAU) / 4, R = 0.75 + 0.04 * band(lv, k / 4); out.push(line(20, (x) => { const a = a0 + (x + 1) * 0.45; return [R * Math.cos(a), R * Math.sin(a)]; })); }
    return out;
  }
  function gfHourglass(lv, t, e, bass) {                   // an hourglass, turning over now and then, its sand the music
    const turn = Math.min(1, Math.max(0, (t % 16) - 14) / 2), a = Math.PI * (Math.floor(t / 16) + turn * turn * (3 - 2 * turn)), c = Math.cos(a), s = Math.sin(a), out = [];
    const rot = (P) => P.map(([x, y]) => [x * c - y * s, x * s + y * c]);
    out.push(rot(line(40, (x) => [0.3 * (0.08 + Math.abs(x) ** 1.4 * 0.92), x * 0.6])), rot(line(40, (x) => [-0.3 * (0.08 + Math.abs(x) ** 1.4 * 0.92), x * 0.6])));
    out.push(rot([[-0.34, 0.6], [0.34, 0.6]]), rot([[-0.34, -0.6], [0.34, -0.6]]));
    const f = (t % 16) / 14;
    for (let i = 0; i < 12; i++) { const y = -0.58 + 0.25 * f * (i / 12), w = 0.27 * (0.08 + Math.abs(y / 0.6) ** 1.4 * 0.92) * (0.7 + 0.3 * band(lv, i / 12)); out.push(rot([[-w, y], [w, y]])); }
    return out;
  }
  function gfCylinder(lv, t, e, bass) {                    // a turning cylinder of the spectrum
    const out = [], R = 0.35, H = 0.6, n = 24, a0 = t * 0.6;
    for (const y of [-H, H]) out.push(ring(60, () => R, 0, 0, y).map(([x, yy]) => [x, y + (yy - y) * 0.25]));
    for (let i = 0; i < n; i++) { const a = a0 + (i / n) * TAU, z = Math.sin(a); if (z < -0.2) continue; const x = R * Math.cos(a), h = H * (0.3 + 0.7 * band(lv, i / n));
      out.push([[x, -h + 0.25 * R * z * 0.3], [x, h + 0.25 * R * z * 0.3]]); }
    return out;
  }
  function gfEye(lv, t, e, bass) {                         // an eye, its iris the spectrum, looking about and blinking
    const blink = (t % 7) > 6.8 ? 1 - Math.abs(((t % 7) - 6.9) / 0.1) : 0, open = 0.32 * (1 - blink), out = [];
    out.push(line(50, (x) => [x * 0.8, open * (1 - x * x)]), line(50, (x) => [x * 0.8, -open * (1 - x * x)]));
    if (open > 0.05) { const lx = 0.18 * Math.sin(t * 0.5), ly = 0.06 * Math.sin(t * 0.37), r = Math.min(0.24, open * 0.85);
      out.push(ring(40, (q) => r * (0.95 + 0.1 * band(lv, q)), 0, lx, ly), ring(24, () => r * (0.35 + 0.15 * bass), 0, lx, ly));
      for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU, L = r * (0.45 + 0.4 * band(lv, k / 16)); out.push([[lx + Math.cos(a) * r * 0.4, ly + Math.sin(a) * r * 0.4], [lx + Math.cos(a) * L, ly + Math.sin(a) * L]]); } }
    return out;
  }
  function gfWindmill(lv, t, e, bass) {                    // a windmill, its sails turning with the music
    const out = [], a = t * (0.6 + 1.5 * e), hy = 0.18;
    out.push([[-0.16, -0.85], [-0.06, hy - 0.05], [0.06, hy - 0.05], [0.16, -0.85], [-0.16, -0.85]], [[-0.03, -0.85], [-0.03, -0.65], [0.03, -0.65], [0.03, -0.85]]);
    for (let k = 0; k < 4; k++) { const b = a + (k * TAU) / 4, L = 0.55 + 0.06 * band(lv, k / 4), c = Math.cos(b), s = Math.sin(b), w = 0.09;
      out.push([[0, hy], [L * c, hy + L * s]], [[0.12 * c - w * s, hy + 0.12 * s + w * c], [L * c - w * s, hy + L * s + w * c], [L * c, hy + L * s]]); }
    out.push(ring(12, () => 0.025, 0, 0, hy));
    return out;
  }
  function gfEllipses(lv, t, e, bass) {                    // ellipses turning about one middle, each its own band
    const out = [];
    for (let k = 0; k < 6; k++) { const a = t * (0.15 + 0.07 * k) * (k % 2 ? -1 : 1), A = 0.25 + 0.08 * k + 0.08 * band(lv, k / 6), B = A * (0.3 + 0.1 * Math.sin(t * 0.3 + k)), c = Math.cos(a), s = Math.sin(a);
      out.push(line(64, (x) => { const u = (x + 1) * Math.PI, X = A * Math.cos(u), Y = B * Math.sin(u); return [X * c - Y * s, X * s + Y * c]; })); }
    return out;
  }
  function gfInterlace(lv, t, e, bass) {                   // lines across, every other one the other way, shaken by the music
    const out = [], W = aspectNow * 1.05;
    for (let k = 0; k < 18; k++) { const y = -0.85 + (k / 17) * 1.7, d = k % 2 ? 1 : -1, lvl = band(lv, k / 17);
      out.push(line(48, (x) => [x * W, y + 0.04 * lvl * Math.sin(x * 9 + d * t * 3)])); }
    return out;
  }
  // (later still on 2026-12-10, the user's: "dig deeper into the shapes and scenes of WhiteCap and G-Force, add as many
  // as you can"; after their wave shapes, StormAmp's own: 226 on, usual ones)
  const ICOSA = (() => { const g = (1 + Math.sqrt(5)) / 2, v = [];
    for (const a of [-1, 1]) for (const b of [-1, 1]) v.push([0, a, b * g], [a, b * g, 0], [b * g, 0, a]);
    const e = []; for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) { const d = Math.hypot(v[i][0] - v[j][0], v[i][1] - v[j][1], v[i][2] - v[j][2]); if (Math.abs(d - 2) < 0.01) e.push([i, j]); }
    return { v: v.map((p) => p.map((x) => x * 0.62)), e }; })();
  const TORUS = (() => { const v = [], e = [], A = 16, B = 8;
    for (let i = 0; i < A; i++) for (let j = 0; j < B; j++) { const a = (i / A) * TAU, b = (j / B) * TAU; v.push([(1 + 0.42 * Math.cos(b)) * Math.cos(a), (1 + 0.42 * Math.cos(b)) * Math.sin(a), 0.42 * Math.sin(b)]);
      e.push([i * B + j, i * B + (j + 1) % B], [i * B + j, ((i + 1) % A) * B + j]); }
    return { v, e }; })();
  function gfCube(lv, t, e, bass) {                        // a cube turning, a smaller one inside it turning the other way
    return solid(POLY.cube, t * 0.4, t * 0.31, t * 0.13, 0.3 + 0.05 * bass, 0, 0).concat(solid(POLY.cube, -t * 0.5, -t * 0.27, t * 0.2, 0.13 + 0.06 * e, 0, 0));
  }
  function gfOcta(lv, t, e, bass) { return solid(POLY.octa, t * 0.33, t * 0.41, -t * 0.12, 0.33 + 0.06 * bass, 0, 0); }   // an octahedron
  function gfIcosa(lv, t, e, bass) { return solid(ICOSA, t * 0.27, t * 0.35, t * 0.09, 0.62 + 0.08 * bass + 0.05 * e, 0, 0); }   // an icosahedron
  function gfTorus(lv, t, e, bass) { return solid(TORUS, 1.1 + 0.3 * Math.sin(t * 0.2), t * 0.3, t * 0.1, 0.42 + 0.05 * bass, 0, 0); }   // a wire donut, tumbling
  function gfVesica(lv, t, e, bass) {                      // two circles overlapping, breathing apart and together, the lens between
    const d = 0.16 + 0.08 * Math.sin(t * 0.5) + 0.05 * bass, R = 0.34, out = [];
    for (const s of [-1, 1]) out.push(ring(90, (q) => R * (1 + 0.06 * band(lv, q)), t * 0.2 * s, s * d, 0));
    for (let k = 1; k <= 3; k++) out.push(ring(60, () => R * (1 - k * 0.22), 0, -d * (1 - k * 0.2), 0), ring(60, () => R * (1 - k * 0.22), 0, d * (1 - k * 0.2), 0));
    return out;
  }
  function gfTriLobe(lv, t, e, bass) {                     // three lobes, nested, each wobbling with its band
    const out = [];
    for (let k = 0; k < 4; k++) { const s = 0.2 + 0.14 * k, a = t * (0.2 + 0.05 * k) * (k % 2 ? -1 : 1);
      out.push(ring(120, (q) => s * (1 + 0.45 * Math.cos(3 * q * TAU)) * (1 + 0.15 * band(lv, (q + k * 0.25) % 1)), a)); }
    return out;
  }
  function gfJelly(lv, t, e, bass) {                       // a jellyfish: its bell pulsing with the bass, tentacles trailing and waving
    const out = [], P = 1 + 0.12 * bass, y0 = 0.25 + 0.05 * Math.sin(t * 0.6), W = 0.32 * P;
    out.push(line(40, (x) => [x * W, y0 + 0.28 * (1 - x * x) ** 0.6]), line(40, (x) => [x * W, y0 + 0.02 * Math.sin(x * 12 + t * 3)]));
    for (let k = 0; k < 9; k++) { const x0 = (k / 8 * 2 - 1) * W * 0.85, L = 0.55 + 0.35 * band(lv, k / 8);
      out.push(line(24, (x) => { const f = (x + 1) / 2; return [x0 + 0.05 * Math.sin(f * 7 - t * 2.2 + k) * f, y0 - f * L]; })); }
    return out;
  }
  function gfBessel(lv, t, e, bass) {                      // ripples from the middle, seen from above at a slant
    const out = [];
    // (each ring shaken by the band of where it is, not of its number, and the innermost fading in and the outermost out as
    // they go round, 2026-12-21: they swapped shakes and popped in and out, the user's "stuttery")
    const g = ((t * 0.12) % 0.07) / 0.07;
    for (let k = 1; k <= 12; k++) { const r = (k + g) * 0.07, h = 0.12 * Math.cos(r * 18 - t * 3) / Math.sqrt(1 + r * 10) * (0.5 + band(lv, r / 0.91) + bass);
      out.push(fade(ring(80, () => r * 1.3, 0).map(([x, y]) => [x, y * 0.42 + h]), k === 1 ? g : k === 12 ? 1 - g : 1)); }
    return out;
  }
  function gfButterfly(lv, t, e, bass) {                   // the butterfly curve, its wings flapping
    const f = 0.75 + 0.25 * Math.sin(t * 2.5) * (0.4 + bass);
    return [line(400, (x) => { const u = (x + 1) * 6 * Math.PI, r = (Math.exp(Math.cos(u)) - 2 * Math.cos(4 * u) - Math.sin(u / 12) ** 5) * 0.12 * (1 + 0.1 * band(lv, (x + 1) / 2));
      return [r * Math.sin(u) * f, r * Math.cos(u) - 0.1]; })];
  }
  function gfHarmonograph(lv, t, e, bass) {                // a harmonograph: two swinging pens, dying away, drawing again
    const ph = t * 0.13, d = 0.0025, k = 1 + 0.2 * bass;
    return [line(500, (x) => { const s = (x + 1) * 100, damp = Math.exp(-d * s);
      return [0.38 * k * damp * (Math.sin(2.01 * s * 0.1 + ph) + Math.sin(3 * s * 0.1 + 1.3)), 0.38 * k * damp * (Math.sin(3.02 * s * 0.1 + ph * 0.7) + Math.sin(2 * s * 0.1 + 0.4))]; })];
  }
  function gfSunflower(lv, t, e, bass) {                   // a sunflower's seeds, the spiral turning, each seed by its band
    const out = [], ga = Math.PI * (3 - Math.sqrt(5)), n = 160;
    for (let i = 1; i < n; i++) { const r = 0.06 * Math.sqrt(i) * (1 + 0.08 * bass), a = i * ga + t * 0.1, lvl = band(lv, (i / n) % 1);
      out.push(ring(6, () => 0.006 + 0.016 * lvl, 0, r * Math.cos(a), r * Math.sin(a))); }
    return out;
  }
  function gfSuperformula(lv, t, e, bass) {                // a flower that changes its petals with the music (the superformula)
    const m = 3 + 2 * Math.floor((t / 6) % 4), out = [];
    for (let k = 0; k < 3; k++) { const n1 = 0.4 + 0.3 * k + 0.6 * bass, s = 0.28 + 0.12 * k;
      out.push(ring(200, (q) => { const u = q * TAU, a = Math.abs(Math.cos(m * u / 4)), b = Math.abs(Math.sin(m * u / 4)); return s * Math.pow(a ** 1.7 + b ** 1.7, -1 / n1) * 0.55 * (1 + 0.1 * band(lv, q)); }, t * 0.15 * (k % 2 ? -1 : 1))); }
    return out;
  }
  function gfStringArt(lv, t, e, bass) {                   // string art: points round a circle joined by a times table, the table slowly changing
    const n = 90, m = 2 + (t * 0.05) % 8, R = 0.62 + 0.03 * bass, out = [ring(90, () => R, 0)], P = (i) => { const a = (i / n) * TAU + Math.PI / 2; return [R * Math.cos(a), R * Math.sin(a)]; };
    for (let i = 0; i < n; i++) if (band(lv, i / n) > 0.08 || i % 2 === 0) out.push([P(i), P(i * m)]);
    return out;
  }
  function gfArcs(lv, t, e, bass) {                        // arcs round one middle, each turning at its own speed, as long as its band
    const out = [];
    for (let k = 0; k < 10; k++) { const R = 0.12 + 0.065 * k, a0 = t * (0.2 + 0.11 * k) * (k % 2 ? -1 : 1), L = 0.4 + 2.4 * band(lv, k / 10);
      out.push(line(30, (x) => { const a = a0 + (x + 1) / 2 * L; return [R * Math.cos(a), R * Math.sin(a)]; }), line(30, (x) => { const a = a0 + Math.PI + (x + 1) / 2 * L; return [R * Math.cos(a), R * Math.sin(a)]; })); }
    return out;
  }
  function gfCrosses(lv, t, e, bass) {                     // crosses turning, in a ring, round a big one
    const out = [], X = (cx, cy, s, a) => { const c = Math.cos(a) * s, d = Math.sin(a) * s; return [[[cx - c, cy - d], [cx + c, cy + d]], [[cx + d, cy - c], [cx - d, cy + c]]]; };
    out.push(...X(0, 0, 0.3 + 0.05 * bass, t * 0.3));
    for (let k = 0; k < 8; k++) { const a = t * 0.15 + (k / 8) * TAU; out.push(...X(0.6 * Math.cos(a), 0.6 * Math.sin(a), 0.05 + 0.08 * band(lv, k / 8), -t * (0.8 + 0.1 * k))); }
    return out;
  }
  function gfSierpinski(lv, t, e, bass) {                  // Sierpinski's triangle, turning, its small ones lit by the music
    const out = [], a0 = t * 0.12, R = 0.75 + 0.04 * bass;
    const tri = (p, s, d, idx) => {
      if (d === 0) { const g = s * (0.9 + 0.3 * band(lv, (idx % 27) / 27)); out.push([0, 1, 2, 0].map((k) => { const a = a0 + Math.PI / 2 + (k * TAU) / 3; return [p[0] + g * Math.cos(a), p[1] + g * Math.sin(a)]; })); return; }
      for (let k = 0; k < 3; k++) { const a = a0 + Math.PI / 2 + (k * TAU) / 3; tri([p[0] + (s / 2) * Math.cos(a), p[1] + (s / 2) * Math.sin(a)], s / 2, d - 1, idx * 3 + k); }
    };
    tri([0, -0.05], R, 3, 0);
    return out;
  }

  function gfCrown(lv, t, e, bass) {                       // a crown, turning, its points rising with the music
    const out = [], n = 9, R = 0.42, a0 = t * 0.35, P = (a, y) => [R * Math.cos(a), y + 0.18 * Math.sin(a)];
    out.push(line(80, (x) => P(a0 + (x + 1) * Math.PI, -0.3)));
    out.push(line(n * 2 * 4, (x) => { const q = (x + 1) / 2, a = a0 + q * TAU, f = (q * n) % 1, k = Math.floor(q * n), tip = 0.15 + 0.35 * band(lv, k / n) + 0.05 * bass; return P(a, -0.05 + tip * (1 - Math.abs(2 * f - 1))); }));
    for (let k = 0; k < n; k++) { const a = a0 + ((k + 0.5) / n) * TAU; if (Math.sin(a) > -0.2) out.push(ring(8, () => 0.02, 0, ...P(a, -0.18))); }
    return out;
  }
  function gfStarPoly(lv, t, e, bass) {                    // star polygons, {7/3} in {5/2}, turning against each other
    const out = [], S = (n, m, R, a0) => { const p = []; for (let i = 0; i <= n; i++) { const a = a0 + ((i * m) / n) * TAU + Math.PI / 2; p.push([R * Math.cos(a), R * Math.sin(a)]); } return p; };
    out.push(S(7, 3, 0.62 + 0.05 * bass, t * 0.2), S(5, 2, 0.36 + 0.08 * band(lv, 0.2), -t * 0.3), S(9, 4, 0.18 + 0.06 * band(lv, 0.6), t * 0.5));
    return out;
  }
  function gfWindTunnel(lv, t, e, bass) {                  // a wind tunnel: lines flowing past a ball, bending round it
    const out = [], R = 0.22 + 0.03 * bass, W = aspectNow * 1.05;
    out.push(ring(48, () => R, 0));
    for (let k = 0; k < 16; k++) { const y0 = -0.85 + (k / 15) * 1.7, lvl = band(lv, k / 15);
      out.push(line(60, (x) => { const X = x * W, d2 = X * X + y0 * y0, push = R * R / Math.max(d2, R * R * 0.6); return [X, y0 * (1 + push) + 0.02 * lvl * Math.sin(X * 10 - t * 6)]; })); }
    return out;
  }
  function gfMoire(lv, t, e, bass) {                       // two sets of rings sliding over each other
    const out = [], d = 0.12 * Math.sin(t * 0.3) + 0.04 * bass;
    for (let k = 1; k <= 8; k++) { const r = k * 0.09; out.push(ring(64, () => r, 0, -d, 0), ring(64, (q) => r * (1 + 0.04 * band(lv, q)), 0, d, 0.5 * d)); }
    return out;
  }
  // (later still on 2026-12-10, the user's "add them all": the rest of G-Force's wave shape ideas not already here,
  // StormAmp's own drawings; none doubling a shape Flow has, a theme's included)
  const PYRA = { v: [[0, 1.1, 0], [-1, -0.6, -1], [1, -0.6, -1], [1, -0.6, 1], [-1, -0.6, 1]], e: [[0, 1], [0, 2], [0, 3], [0, 4], [1, 2], [2, 3], [3, 4], [4, 1]] };
  const LATTICE = (() => { const v = [], e = [], n = 3; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) v.push([i - 1, j - 1, k - 1]);
    const id = (i, j, k) => (i * n + j) * n + k; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) { if (i < n - 1) e.push([id(i, j, k), id(i + 1, j, k)]); if (j < n - 1) e.push([id(i, j, k), id(i, j + 1, k)]); if (k < n - 1) e.push([id(i, j, k), id(i, j, k + 1)]); }
    return { v, e }; })();
  const rot2 = (P, a, cx, cy) => { const c = Math.cos(a), s = Math.sin(a); return P.map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]); };
  function gfPeacock(lv, t, e, bass) {                     // a peacock's tail: feathers fanned out, an eye on each, opening with the music
    const out = [], n = 15, spread = 1.1 + 0.25 * bass;
    for (let k = 0; k < n; k++) { const a = Math.PI / 2 + (k / (n - 1) - 0.5) * 2 * spread, L = 0.55 + 0.2 * band(lv, k / n), x = L * Math.cos(a), y = -0.55 + L * Math.sin(a);
      out.push([[0, -0.55], [x, y]], ring(16, () => 0.035 + 0.02 * band(lv, k / n), 0, x, y), ring(10, () => 0.015, 0, x, y)); }
    return out;
  }
  function gfBearings(lv, t, e, bass) {                    // a ball bearing: balls rolling round between two rings
    const out = [ring(90, () => 0.62, 0), ring(70, () => 0.34, 0)], n = 9, a0 = t * 0.5;
    for (let k = 0; k < n; k++) { const a = a0 + (k / n) * TAU, r = 0.12 * (1 + 0.15 * band(lv, k / n)), cx = 0.48 * Math.cos(a), cy = 0.48 * Math.sin(a);
      out.push(ring(24, () => r, -t * 1.5, cx, cy), [[cx, cy], [cx + r * Math.cos(-t * 1.5), cy + r * Math.sin(-t * 1.5)]]); }
    return out;
  }
  const specHist = []; let specLast = -1;
  function gfSpecRadial(lv, t, e, bass) {                  // a round spectrogram: the music's recent past in rings going out
    if (Math.abs(t - specLast) > 0.1) { specHist.unshift(Array.from({ length: 32 }, (_, i) => band(lv, i / 31))); specHist.length = Math.min(specHist.length, 14); specLast = Math.abs(t - specLast) > 0.5 ? t : specLast + 0.1; }
    const f = Math.min(1, Math.max(0, (t - specLast) / 0.1));   // (sliding out between rings, not a ring at a time: 2026-12-21)
    return specHist.map((h, k) => fade(ring(64, (q) => 0.12 + (k + f) * 0.05 + 0.05 * h[Math.round(Math.abs(q * 2 - 1) * 31)], t * 0.05), k === 0 ? f : k === 13 ? 1 - f : 1));
  }
  const snakeTrail = []; let snakeLast = -1;
  function gfSnake(lv, t, e, bass) {                       // a snake winding about, its body the music
    const hx = 0.6 * Math.sin(t * 0.37) * aspectNow * 0.8 + 0.15 * Math.sin(t * 1.3), hy = 0.55 * Math.sin(t * 0.51 + 1) + 0.1 * Math.cos(t * 1.1);
    if (Math.abs(t - snakeLast) > 0.03) { snakeTrail.unshift([hx, hy]); snakeTrail.length = Math.min(snakeTrail.length, 60); snakeLast = t; }
    const out = [snakeTrail.slice()];
    for (let i = 2; i < snakeTrail.length; i += 3) { const [x, y] = snakeTrail[i], w = 0.04 * (1 - i / 60) * (0.6 + band(lv, i / 60)); out.push(ring(8, () => w, 0, x, y)); }
    return out;
  }
  function gfCircleDance(lv, t, e, bass) {                 // circles dancing round each other in threes and fours
    const out = [];
    for (let g = 0; g < 3; g++) { const ga = t * 0.2 + (g / 3) * TAU, gx = 0.42 * Math.cos(ga), gy = 0.42 * Math.sin(ga), n = 3 + g % 2;
      for (let k = 0; k < n; k++) { const a = -t * (0.8 + 0.2 * g) + (k / n) * TAU; out.push(ring(30, () => 0.07 + 0.06 * band(lv, (g * 4 + k) / 12), 0, gx + 0.14 * Math.cos(a), gy + 0.14 * Math.sin(a))); } }
    return out;
  }
  function gfSticks(lv, t, e, bass) {                      // sticks swinging in from both sides, clashing on the beat
    const out = [], swing = Math.abs(Math.sin(t * 1.4)) ** 0.5;
    for (let k = 0; k < 6; k++) { const y = -0.6 + 0.24 * k, L = 0.5 + 0.2 * band(lv, k / 6), a = (1 - swing) * 0.9 * (k % 2 ? 1 : -1);
      out.push([[-1.1 * aspectNow * 0.7, y], [-1.1 * aspectNow * 0.7 + L * Math.cos(a), y + L * Math.sin(a)]], [[1.1 * aspectNow * 0.7, y], [1.1 * aspectNow * 0.7 - L * Math.cos(a), y - L * Math.sin(a)]]); }
    return out;
  }
  function gfCorona(lv, t, e, bass) {                      // the sun's corona: streamers curling out from a dark disc
    const out = [ring(80, () => 0.25, 0)], n = 36;
    for (let k = 0; k < n; k++) { const a = (k / n) * TAU, L = 0.08 + 0.45 * band(lv, Math.abs((k / n) * 2 - 1)), c = 0.4 * Math.sin(t * 0.7 + k);
      out.push(line(14, (x) => { const f = (x + 1) / 2, r = 0.26 + f * L, b = a + c * f * f; return [r * Math.cos(b), r * Math.sin(b)]; })); }
    return out;
  }
  function gfCrosshairs(lv, t, e, bass) {                  // crosshairs, sweeping about and locking on
    const cx = 0.4 * Math.sin(t * 0.43), cy = 0.3 * Math.sin(t * 0.61), r = 0.22 * (1 - 0.15 * bass), out = [ring(60, () => r, 0, cx, cy), ring(40, () => r * 0.4, 0, cx, cy)];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) out.push([[cx + dx * r * 0.55, cy + dy * r * 0.55], [cx + dx * r * 1.6, cy + dy * r * 1.6]]);
    for (let k = 0; k < 4; k++) { const a = t * 0.8 + (k * TAU) / 4; out.push(line(10, (x) => { const b = a + x * 0.3; return [cx + r * 1.3 * Math.cos(b), cy + r * 1.3 * Math.sin(b)]; })); }
    return out;
  }
  function gfCrosshatch(lv, t, e, bass) {                  // lines crossing both ways, sliding, shaken by the music
    const out = [], W = aspectNow * 1.1;
    for (let k = -5; k <= 5; k++) { const o = k * 0.24 + ((t * 0.05) % 0.24), lvl = 0.03 * band(lv, (k + 5) / 10);   // (half as many, 2026-12-20: they filled the screen)
      out.push([[o - 1.2, -1.2 + lvl], [o + 1.2, 1.2 - lvl]].map(([x, y]) => [x * W * 0.6, y]), [[o - 1.2, 1.2 - lvl], [o + 1.2, -1.2 + lvl]].map(([x, y]) => [x * W * 0.6, y])); }
    return out;
  }
  function gfDendrite(lv, t, e, bass) {                    // a frost or lightning tree, branching out from the middle, regrowing
    // (it grows in 3.5 s, stays, and draws back in, not quite away, before the next, 2026-12-20: it went all at once every 5 s, the whole
    // screen blinking; and which twigs it had hung on the music, so they jumped about)
    const p = t % 9, g = Math.max(0, Math.min(1, p / 3.5, (9 - p) / 3)), out = [], r0 = seeded(Math.floor(t / 9) * 97 + 3), grow = 0.35 + 0.65 * g * g * (3 - 2 * g);
    const br = (x, y, a, L, d) => { if (d > 4) return; const ex = x + L * grow * Math.cos(a), ey = y + L * grow * Math.sin(a); out.push([[x, y], [ex, ey]]);
      const k = 2 + (r0() < 0.4 ? 1 : 0); for (let i = 0; i < k; i++) br(ex, ey, a + (r0() - 0.5) * 1.4, L * (0.6 + 0.15 * band(lv, d / 6)), d + 1); };
    for (let k = 0; k < 6; k++) br(0, 0, (k / 6) * TAU + t * 0.05, 0.22 + 0.05 * bass, 0);
    return out;
  }
  function gfDotGrid(lv, t, e, bass) {                     // a grid of dots, rippling out from the middle with the bass
    const out = [];
    for (let i = -7; i <= 7; i++) for (let j = -5; j <= 5; j++) { const x = i * 0.12 * Math.min(1.4, aspectNow), y = j * 0.15, r = Math.hypot(x, y), s = 0.008 + 0.022 * Math.max(0, Math.sin(r * 8 - t * 4)) * (0.4 + bass) + 0.01 * band(lv, Math.min(1, r));
      out.push(ring(6, () => s, 0, x, y)); }
    return out;
  }
  function gfFlowerOfLife(lv, t, e, bass) {                // the flower of life: nineteen circles overlapping, turning
    const out = [], R = 0.17 * (1 + 0.04 * bass), a0 = t * 0.06, c = [[0, 0]];
    for (let k = 0; k < 6; k++) { const a = a0 + (k * TAU) / 6; c.push([R * Math.cos(a), R * Math.sin(a)], [2 * R * Math.cos(a), 2 * R * Math.sin(a)], [R * Math.cos(a) + R * Math.cos(a + TAU / 6), R * Math.sin(a) + R * Math.sin(a + TAU / 6)]); }
    c.forEach(([x, y], i) => out.push(ring(48, (q) => R * (1 + 0.05 * band(lv, (i / 19 + q * 0.2) % 1)), 0, x, y)));
    out.push(ring(90, () => 3 * R, 0));
    return out;
  }
  function gfJacob(lv, t, e, bass) {                       // a Jacob's ladder: an arc climbing between two rods, breaking at the top
    const out = [[[-0.12, -0.75], [-0.35, 0.75]], [[0.12, -0.75], [0.35, 0.75]]], f = (t * 0.45) % 1, y = -0.75 + f * 1.5, w = 0.12 + 0.23 * f, r0 = seeded(Math.floor(t * 14));
    out.push(line(20, (x) => [x * w, y + 0.12 * f * (1 - x * x) + (r0() - 0.5) * 0.04 * (0.5 + bass)]));
    if (e > 0.25) out.push(line(20, (x) => [x * w * 0.95, y - 0.02 + 0.1 * f * (1 - x * x) + (r0() - 0.5) * 0.05]));
    return out;
  }
  function gfLattice(lv, t, e, bass) { return solid(LATTICE, t * 0.23, t * 0.31, t * 0.07, 0.28 + 0.04 * bass, 0, 0); }   // a cube lattice, turning
  function gfPyramid(lv, t, e, bass) { return solid(PYRA, 0.35, t * 0.5, 0, 0.38 + 0.05 * bass, 0, -0.05); }   // a pyramid, turning
  function gfTetra(lv, t, e, bass) { return solid(POLY.tetra, t * 0.45, t * 0.3, t * 0.2, 0.35 + 0.06 * bass, 0, 0).concat(solid(POLY.tetra, -t * 0.45, t * 0.3, -t * 0.2, 0.2 + 0.05 * e, 0, 0)); }   // two tetrahedra, turning against each other
  function gfMoonSun(lv, t, e, bass) {                     // the sun and the moon going round each other, the moon's phase changing
    const a = t * 0.25, sx = 0.32 * Math.cos(a), sy = 0.2 * Math.sin(a), mx = -sx, my = -sy, out = [ring(48, () => 0.16 + 0.03 * bass, 0, sx, sy)];
    for (let k = 0; k < 12; k++) { const b = (k / 12) * TAU + t * 0.2, L = 0.05 + 0.1 * band(lv, k / 12); out.push([[sx + 0.2 * Math.cos(b), sy + 0.2 * Math.sin(b)], [sx + (0.2 + L) * Math.cos(b), sy + (0.2 + L) * Math.sin(b)]]); }
    const ph = Math.cos(a * 2);
    out.push(ring(40, () => 0.12, 0, mx, my), line(30, (x) => [mx + 0.12 * ph * Math.sqrt(1 - x * x), my + 0.12 * x]));
    return out;
  }
  function gfMorphagon(lv, t, e, bass) {                   // a polygon changing its number of sides, nested and turning
    const out = [], n = 3 + ((t / 3) % 6), f = n % 1, m = Math.floor(n);
    for (let k = 0; k < 6; k++) { const R = 0.15 + 0.1 * k + 0.04 * band(lv, k / 6), a0 = t * 0.15 * (k % 2 ? -1 : 1);
      out.push(ring(m * 12, (q) => { const s = q * m, i = Math.floor(s), g = s - i, a = (i / m) * TAU, b = ((i + 1) / m) * TAU, P = [(1 - g) * Math.cos(a) + g * Math.cos(b), (1 - g) * Math.sin(a) + g * Math.sin(b)]; return R * ((1 - f) * Math.hypot(P[0], P[1]) + f); }, a0)); }
    return out;
  }
  function gfOrbitRods(lv, t, e, bass) {                   // rods orbiting the middle, each turning on its own
    const out = [];
    for (let k = 0; k < 10; k++) { const a = t * (0.2 + 0.04 * k) + (k / 10) * TAU, R = 0.25 + 0.05 * k, cx = R * Math.cos(a), cy = R * Math.sin(a), b = t * (1 + 0.2 * k), L = 0.05 + 0.12 * band(lv, k / 10);
      out.push([[cx - L * Math.cos(b), cy - L * Math.sin(b)], [cx + L * Math.cos(b), cy + L * Math.sin(b)]]); }
    return out;
  }
  function gfPearls(lv, t, e, bass) {                      // a string of pearls swinging, each pearl its band
    const out = [], pts = [];
    for (let k = 0; k < 24; k++) { const f = k / 23, x = (f * 2 - 1) * 0.75, y = 0.35 - 0.6 * (1 - (f * 2 - 1) ** 2) * (1 + 0.1 * Math.sin(t * 1.2)), X = x * Math.cos(0.15 * Math.sin(t * 0.7)) - y * Math.sin(0.15 * Math.sin(t * 0.7)), Y = x * Math.sin(0.15 * Math.sin(t * 0.7)) + y * Math.cos(0.15 * Math.sin(t * 0.7));
      pts.push([X, Y]); out.push(ring(14, () => 0.025 + 0.015 * band(lv, f), 0, X, Y)); }
    out.push(pts);
    return out;
  }
  function gfPlanets(lv, t, e, bass) {                     // planets on their orbits, lining up now and then
    const out = [ring(24, () => 0.07 + 0.02 * bass, 0)];
    for (let k = 0; k < 6; k++) { const R = 0.16 + 0.1 * k, a = t * (0.9 / (k + 1)) + k * 1.3; out.push(ring(80, () => R, 0).map(([x, y]) => [x, y * 0.45]));
      out.push(ring(12, () => 0.02 + 0.03 * band(lv, k / 6), 0, R * Math.cos(a), R * Math.sin(a) * 0.45)); }
    return out;
  }
  function gfPollock(lv, t, e, bass) {                     // paint flicked on with the beat, drips and splats, building up then wiped
    const out = [], r0 = seeded(Math.floor(t / 8) * 53 + 1), n = Math.floor(((t % 8) / 8) * 40);
    for (let k = 0; k < n; k++) { const x = (r0() * 2 - 1) * aspectNow * 0.85, y = (r0() * 2 - 1) * 0.85, s = 0.02 + 0.05 * r0(), a = r0() * TAU;
      out.push(ring(10, (q) => s * (0.6 + 0.6 * Math.abs(Math.sin(q * 17 + k))) * (1 + 0.3 * band(lv, k / 40)), a, x, y), [[x, y], [x + 0.2 * s * 4 * Math.cos(a), y + 0.2 * s * 4 * Math.sin(a)]]); }
    return out;
  }
  function gfPopCircles(lv, t, e, bass) {                  // circles popping up, growing and fading
    const out = [];
    for (let k = 0; k < 14; k++) { const r0 = seeded(Math.floor(t * 0.7 + k / 14) * 31 + k), f = (t * 0.7 + k / 14) % 1, x = (r0() * 2 - 1) * aspectNow * 0.8, y = (r0() * 2 - 1) * 0.8;
      if (f < 0.85) out.push(ring(30, () => 0.02 + 0.25 * f * (0.6 + band(lv, k / 14)), 0, x, y)); }
    return out;
  }
  function gfPunchCard(lv, t, e, bass) {                   // a punch card: rows of holes punched by the music, scrolling
    const out = [], W = Math.min(1.3, aspectNow * 0.8), cols = 26;
    out.push([[-W, -0.6], [W, -0.6], [W, 0.5], [W - 0.12, 0.6], [-W, 0.6], [-W, -0.6]]);
    for (let c = 0; c < cols; c++) for (let r = 0; r < 10; r++) { const x = -W + 0.08 + (c / (cols - 1)) * (2 * W - 0.16), y = -0.5 + r * 0.11, on = band(lv, ((c + Math.floor(t * 3)) % cols) / cols) > (r + 1) / 12;
      if (on) out.push([[x - 0.012, y - 0.03], [x + 0.012, y - 0.03], [x + 0.012, y + 0.03], [x - 0.012, y + 0.03], [x - 0.012, y - 0.03]]); }
    return out;
  }
  function gfRays(lv, t, e, bass) {                        // rays of light fanning down from above, swaying
    const out = [], n = 22;
    for (let k = 0; k < n; k++) { const a = -Math.PI / 2 + (k / (n - 1) - 0.5) * 1.6 + 0.08 * Math.sin(t * 0.5 + k), L = 1.2 + 0.6 * band(lv, k / n), ox = 0.1 * Math.sin(t * 0.2);
      out.push([[ox, 1.0], [ox + L * Math.cos(a), 1.0 + L * Math.sin(a)]]); }
    return out;
  }
  function gfSakura(lv, t, e, bass) {                      // a cherry branch, its blossoms opening with the music, petals falling
    const out = [line(30, (x) => [x * 0.8, 0.45 - 0.15 * x * x + 0.05 * x])];
    for (let k = 0; k < 7; k++) { const bx = -0.65 + k * 0.21, by = 0.45 - 0.15 * ((bx / 0.8) ** 2) + 0.05 * (bx / 0.8), s = 0.03 + 0.03 * band(lv, k / 7);
      out.push([[bx, by], [bx + 0.06, by + 0.08 * (k % 2 ? 1 : -1)]]);
      out.push(ring(30, (q) => s * (0.5 + 0.5 * Math.abs(Math.cos(q * 5 * Math.PI))), t * 0.1, bx + 0.06, by + 0.08 * (k % 2 ? 1 : -1))); }
    for (let k = 0; k < 10; k++) { const f = (t * 0.12 + k / 10) % 1, x = -0.7 + 1.4 * ((k * 0.37) % 1) + 0.1 * Math.sin(t + k), y = 0.4 - f * 1.4, a = t * 2 + k;
      out.push(rot2([[-0.02, 0], [0, 0.01], [0.02, 0], [0, -0.01], [-0.02, 0]], a, x, y)); }
    return out;
  }
  function gfSeaSurface(lv, t, e, bass) {                  // the sea's surface seen low, swell rolling towards you
    const out = [];
    for (let k = 0; k < 16; k++) { const z = 1 - ((k + t * 0.6) % 16) / 16, p = 0.35 / (z + 0.25), y = -0.1 - 0.9 * (1 - z) ** 1.6, lvl = band(lv, z);
      out.push(line(60, (x) => [x * aspectNow * 1.05, y + 0.06 * (1 - z) * Math.sin(x * p * 6 + t * 1.5) * (0.5 + lvl + bass)])); }
    return out;
  }
  function gfShiftSquares(lv, t, e, bass) {                // a grid of squares sliding past each other, row by row
    const out = [], s = 0.1;
    for (let r = -5; r <= 5; r++) { const off = ((t * 0.2 * (r % 2 ? 1 : -1)) % (3 * s) + 3 * s) % (3 * s);
      for (let c = -12; c <= 12; c++) { const x = c * 3 * s * 0.5 + off - 0.15, y = r * 0.16, k = s * 0.35 * (0.5 + band(lv, Math.abs(c) / 12));
        if (Math.abs(x) < aspectNow) out.push([[x - k, y - k], [x + k, y - k], [x + k, y + k], [x - k, y + k], [x - k, y - k]]); } }
    return out;
  }
  function gfStepSine(lv, t, e, bass) {                    // sine waves drawn in steps, stacked, each its band
    const out = [], W = aspectNow * 1.05;
    for (let k = 0; k < 7; k++) { const y0 = -0.75 + k * 0.25, A = 0.04 + 0.1 * band(lv, k / 7), st = 6 + k * 2;
      out.push(line(st * 8, (x) => { const xs = Math.floor((x + 1) * st) / st - 1; return [x * W, y0 + A * Math.sin(xs * 6 + t * (1 + 0.3 * k))]; })); }
    return out;
  }
  function gfSpringBall(lv, t, e, bass) {                  // a ball wound from one spring, squashing with the bass
    const sq = 1 - 0.2 * bass, a0 = t * 0.4;
    return [line(600, (x) => { const f = (x + 1) / 2, b = f * Math.PI, a = f * 40 * Math.PI + a0, R = 0.5 * (1 + 0.05 * band(lv, f));
      return [R * Math.sin(b) * Math.cos(a) / sq, R * Math.cos(b) * sq + 0.1 * R * Math.sin(b) * Math.sin(a)]; })];
  }
  function gfSquareWheel(lv, t, e, bass) {                 // a square wheel rolling over bumps (it does roll smoothly)
    const out = [], s = 0.25, roll = (t * 0.5) % (Math.PI / 2), base = -0.35, x0 = ((t * 0.5 / (Math.PI / 2)) % 2 - 1) * 0.6;
    const P = 2 * s * Math.asinh(1);
    out.push(line(160, (x) => { const X = x * aspectNow, u = ((X % P) + P) % P - P / 2; return [X, base - s * Math.cosh(u / s) + s * Math.SQRT2 - s * Math.SQRT2]; }));
    out.push(rot2([[-s, -s], [s, -s], [s, s], [-s, s], [-s, -s]], -roll - Math.PI / 4 + 0.1 * band(lv, 0.1), x0, base + s * 0.2));
    return out;
  }
  function gfStairway(lv, t, e, bass) {                    // a stairway climbing away, the steps lit by the music
    const out = [];
    for (let k = 0; k < 14; k++) { const z = 1 - ((k + t * 0.5) % 14) / 14, s = 0.25 / (z + 0.2), y = -0.9 + (1 - z) * 1.2, w = 0.9 * s * 0.4;
      out.push([[-w, y], [w, y]], [[-w, y], [-w * 0.95, y + 0.08 * s * 0.4]], [[w, y], [w * 0.95, y + 0.08 * s * 0.4]]);
      if (band(lv, z) > 0.3) out.push([[-w * 0.8, y + 0.01], [w * 0.8, y + 0.01]]); }
    return out;
  }
  function gfTriskele(lv, t, e, bass) {                    // a triskele: three spirals joined, turning
    const out = [];
    for (let k = 0; k < 3; k++) { const a0 = t * 0.2 + (k * TAU) / 3, cx = 0.22 * Math.cos(a0), cy = 0.22 * Math.sin(a0);
      out.push(line(120, (x) => { const f = (x + 1) / 2, r = 0.2 * f * (1 + 0.15 * band(lv, f)), a = a0 + Math.PI + f * 3 * TAU; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; })); }
    return out;
  }
  function gfRoad(lv, t, e, bass) {                        // a road of bricks running away to the horizon
    const out = [], H = 0.2;
    out.push([[-0.06, H], [-1.2, -1]], [[0.06, H], [1.2, -1]]);
    for (let k = 0; k < 18; k++) { const z = 1 - ((k + t * 0.8) % 18) / 18, y = H - (1 - z) ** 2 * 1.2, w = 0.06 + (1.2 - 0.06) * (1 - z) ** 2, lvl = band(lv, z);
      out.push([[-w, y], [w, y]]); for (let b = -2; b <= 2; b++) if ((b + k) % 2 === 0) out.push([[b * w / 3, y], [b * w / 3, y - 0.02 * (1 - z) * (1 + lvl)]]); }
    return out;
  }
  function gfPillars(lv, t, e, bass) {                     // walking between two rows of pillars, each lit by its band
    const out = [];
    for (let k = 0; k < 10; k++) { const z = 1 - ((k + t * 0.5) % 10) / 10, s = 0.2 / (z + 0.15), x = 0.35 * s, h = 0.5 * s, lvl = band(lv, z);
      for (const sd of [-1, 1]) out.push([[sd * x, -h * 0.6], [sd * x, h * 0.6]], [[sd * (x + 0.04 * s), -h * 0.6], [sd * (x + 0.04 * s), h * 0.6 * (0.6 + 0.4 * lvl)]]); }
    return out;
  }
  function gfRadar(lv, t, e, bass) {                       // a radar: the sweep, the music along it, blips where it's been
    const R = 0.7, a = t * 1.6, out = [ring(120, () => R, 0), ring(80, () => R * 0.66, 0), ring(60, () => R * 0.33, 0), [[-R, 0], [R, 0]], [[0, -R], [0, R]]];
    out.push([[0, 0], [R * Math.cos(a), R * Math.sin(a)]]);
    for (let k = 1; k <= 6; k++) { const b = a - k * 0.06; out.push(line(24, (x) => { const r = R * (x + 1) / 2, o = 0.04 * band(lv, (x + 1) / 2) * (1 - k / 7); return [r * Math.cos(b) - o * Math.sin(b), r * Math.sin(b) + o * Math.cos(b)]; })); }
    const r1 = seeded(Math.floor(t / 4) * 131 + 7);
    for (let k = 0; k < 7; k++) { const ba = r1() * TAU, br = R * (0.15 + 0.8 * r1()), since = ((a - ba) % TAU + TAU) % TAU;
      if (since < 2.5) out.push(ring(8, () => 0.012 + 0.03 * (1 - since / 2.5) * (0.5 + bass), 0, br * Math.cos(ba), br * Math.sin(ba))); }
    return out;
  }
  function gfTornado(lv, t, e, bass) {                     // rings stacked into a twisting funnel
    const out = [];
    for (let k = 0; k < 15; k++) {
      const y = -0.75 + k * 0.105, h = (y + 0.75) / 1.5, r = 0.05 + 0.5 * h ** 1.4 * (1 + 0.35 * band(lv, h)) + 0.04 * bass;
      const cx = 0.18 * Math.sin(t * 0.9 + y * 3) * h;
      out.push(line(48, (x) => { const u = (x + 1) * Math.PI + t * (2 - h); return [cx + r * Math.cos(u), y + r * 0.22 * Math.sin(u)]; }, true));
    }
    return out;
  }
  // a dodecahedron's corners and edges (made once), turned in 3D and seen in perspective
  const PHI = (1 + Math.sqrt(5)) / 2;
  const DODECA = (() => {
    const v = [];
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) v.push([x, y, z]);
    for (const a of [-1, 1]) for (const b of [-1, 1]) { v.push([0, a / PHI, b * PHI]); v.push([a / PHI, b * PHI, 0]); v.push([a * PHI, 0, b / PHI]); }
    const e = [];
    for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) if (Math.abs(Math.hypot(v[i][0] - v[j][0], v[i][1] - v[j][1], v[i][2] - v[j][2]) - 2 / PHI) < 1e-6) e.push([i, j]);
    return { v, e };
  })();
  function solid(model, ax, ay, az, s, cx, cy) {
    const cxa = Math.cos(ax), sxa = Math.sin(ax), cya = Math.cos(ay), sya = Math.sin(ay), cza = Math.cos(az), sza = Math.sin(az);
    const p = model.v.map(([x, y, z]) => {
      let y1 = y * cxa - z * sxa, z1 = y * sxa + z * cxa;
      let x2 = x * cya + z1 * sya, z2 = -x * sya + z1 * cya;
      const x3 = x2 * cza - y1 * sza, y3 = x2 * sza + y1 * cza, f = 4 / (4 + z2);
      return [cx + x3 * s * f, cy + y3 * s * f];
    });
    return model.e.map(([i, j]) => [p[i], p[j]]);
  }
  function gfDodeca(lv, t, e, bass) { return solid(DODECA, t * 0.37, t * 0.29, t * 0.11, 0.29 + 0.06 * bass + 0.05 * e, 0, 0); }
  function gfMetatron(lv, t, e, bass) {                    // Metatron's cube: thirteen circles, every middle joined
    const d = 0.2 + 0.02 * bass, rr = 0.09 + 0.015 * bass, a0 = t * 0.08, c = [[0, 0]];
    for (let k = 0; k < 6; k++) { const a = a0 + k * TAU / 6; c.push([d * Math.cos(a), d * Math.sin(a)], [2 * d * Math.cos(a), 2 * d * Math.sin(a)]); }
    const out = c.map(([x, y], i) => ring(40, () => rr * (1 + 0.3 * band(lv, i / 13)), 0, x, y));
    for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) out.push([c[i], c[j]]);
    return out;
  }

  // (2026-12-12, so Flow has as many usual shapes as G-Force: 105 more (281-385), StormAmp's own drawings, each checked
  // against every shape Flow has (a theme's too) so none doubles one; the ideas from G-Force's names and our own)
  const fade = (L, a) => { if (a < 1) L.fade = Math.max(0, a); return L; };   // (a line drawn fainter: the abstract ones only, 2026-12-21)
  const gfSt = {};                                             // (the ones that keep something from frame to frame)
  // a phase that runs at a rate that changes (with the music) without jumping
  const gfSpin = (k, t, rate) => { const c = gfSt["sp:" + k] || (gfSt["sp:" + k] = { t, ph: 0 }); const d = t - c.t; c.t = t; if (d > 0 && d < 0.5) c.ph += d * rate; return c.ph; };
  // a point in 3D, turned (as solid() turns a model) and seen in perspective
  const gfView = (ax, ay, az, s, cx = 0, cy = 0) => { const cxa = Math.cos(ax), sxa = Math.sin(ax), cya = Math.cos(ay), sya = Math.sin(ay), cza = Math.cos(az), sza = Math.sin(az);
    return (x, y, z) => { const y1 = y * cxa - z * sxa, z1 = y * sxa + z * cxa, x2 = x * cya + z1 * sya, z2 = -x * sya + z1 * cya, x3 = x2 * cza - y1 * sza, y3 = x2 * sza + y1 * cza, f = 4 / (4 + z2); return [cx + x3 * s * f, cy + y3 * s * f]; }; };
  // paths scaled to fit W by H, about the middle
  const gfFit = (paths, W, H) => { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const p of paths) for (const [x, y] of p) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const s = Math.min(W / Math.max(1e-6, x1 - x0), H / Math.max(1e-6, y1 - y0)), mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    return paths.map((p) => p.map(([x, y]) => [(x - mx) * s, (y - my) * s])); };
  // the lines where f crosses each level, over an nx by ny grid (marching squares), into out
  const gfContour = (f, nx, ny, x0, y0, x1, y1, levels, out) => {
    const dx = (x1 - x0) / nx, dy = (y1 - y0) / ny, g = [];
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) g.push(f(x0 + i * dx, y0 + j * dy));
    const cut = (xa, ya, va, xb, yb, vb) => { const u = va / (va - vb); return [xa + (xb - xa) * u, ya + (yb - ya) * u]; };
    for (const lvl of levels) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = g[j * (nx + 1) + i] - lvl, b = g[j * (nx + 1) + i + 1] - lvl, c = g[(j + 1) * (nx + 1) + i + 1] - lvl, d = g[(j + 1) * (nx + 1) + i] - lvl, X = x0 + i * dx, Y = y0 + j * dy, p = [];
      if ((a < 0) !== (b < 0)) p.push(cut(X, Y, a, X + dx, Y, b));
      if ((b < 0) !== (c < 0)) p.push(cut(X + dx, Y, b, X + dx, Y + dy, c));
      if ((c < 0) !== (d < 0)) p.push(cut(X + dx, Y + dy, c, X, Y + dy, d));
      if ((d < 0) !== (a < 0)) p.push(cut(X, Y + dy, d, X, Y, a));
      if (p.length === 2) out.push(p); else if (p.length === 4) out.push([p[0], p[1]], [p[2], p[3]]);
    }
    return out;
  };
  const GF_CUBOCTA = (() => { const v = []; for (const a of [-1, 1]) for (const b of [-1, 1]) v.push([a, b, 0], [a, 0, b], [0, a, b]);
    const e = []; for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) if (Math.abs(Math.hypot(v[i][0] - v[j][0], v[i][1] - v[j][1], v[i][2] - v[j][2]) - Math.SQRT2) < 1e-6) e.push([i, j]);
    return { v, e }; })();
  const GF_DOME = (() => {                                     // (an icosahedron's faces each cut in four, pushed out to the sphere; the top half)
    const v = [], e = [], seen = {}, mid = {}, f = [];
    for (const a of [-1, 1]) for (const b of [-1, 1]) v.push([0, a, b * PHI], [a, b * PHI, 0], [b * PHI, 0, a]);
    const d = (i, j) => Math.hypot(v[i][0] - v[j][0], v[i][1] - v[j][1], v[i][2] - v[j][2]);
    for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) for (let k = j + 1; k < 12; k++) if (Math.abs(d(i, j) - 2) < 1e-6 && Math.abs(d(j, k) - 2) < 1e-6 && Math.abs(d(i, k) - 2) < 1e-6) f.push([i, j, k]);
    const m = (i, j) => { const key = Math.min(i, j) + "," + Math.max(i, j); if (!(key in mid)) { mid[key] = v.length; v.push([0, 1, 2].map((c) => (v[i][c] + v[j][c]) / 2)); } return mid[key]; };
    const edge = (i, j) => { const key = Math.min(i, j) + "," + Math.max(i, j); if (!seen[key]) { seen[key] = 1; e.push([i, j]); } };
    for (const [a, b, c] of f) { const ab = m(a, b), bc = m(b, c), ca = m(c, a); edge(a, ab); edge(ab, b); edge(b, bc); edge(bc, c); edge(c, ca); edge(ca, a); edge(ab, bc); edge(bc, ca); edge(ca, ab); }
    const u = v.map((p) => { const r = Math.hypot(p[0], p[1], p[2]); return p.map((x) => x / r); });
    return { v: u, e: e.filter(([i, j]) => u[i][1] > -0.2 && u[j][1] > -0.2) };
  })();
  function gfCubocta(lv, t, e, bass) { return solid(GF_CUBOCTA, t * 0.29, t * 0.37, t * 0.13, 0.36 + 0.07 * bass + 0.05 * e, 0, 0); }   // a cuboctahedron, turning
  function gfMobius(lv, t, e, bass) {                      // a Mobius strip turning: its one edge, and rungs across it
    const P = gfView(1.0 + 0.25 * Math.sin(t * 0.3), t * 0.35, 0, 0.42 + 0.05 * bass), w = (u) => 0.3 + 0.25 * band(lv, Math.abs(((u / TAU) % 1) * 2 - 1));
    const at = (u, v) => { const r = 1 + v * Math.cos(u / 2); return P(r * Math.cos(u), v * Math.sin(u / 2), r * Math.sin(u)); };
    const out = [line(160, (x) => { const u = (x + 1) * TAU; return at(u, w(u)); })];
    for (let k = 0; k < 28; k++) { const u = (k / 28) * TAU, h = w(u); out.push([at(u, -h), at(u, h)]); }
    return out;
  }
  function gfHyperboloid(lv, t, e, bass) {                 // a hyperboloid of straight lines between two rings, twisting tighter with the bass
    const P = gfView(0.35, t * 0.3, 0, 0.5), n = 28, tw = 1.6 + 0.9 * bass, H = 0.75;
    const out = [line(60, (x) => P(Math.cos(x * Math.PI), H, Math.sin(x * Math.PI))), line(60, (x) => P(Math.cos(x * Math.PI), -H, Math.sin(x * Math.PI)))];
    for (let k = 0; k < n; k++) { const a = (k / n) * TAU, r = 1 + 0.12 * band(lv, k / n); out.push([P(Math.cos(a), -H, Math.sin(a)), P(r * Math.cos(a + tw), H, r * Math.sin(a + tw))]); }
    return out;
  }
  function gfSaddle(lv, t, e, bass) {                      // a saddle (a hyperbolic paraboloid) of wire, turning, bowed by the bass
    const P = gfView(0.55, t * 0.25, 0, 0.42), k = 0.35 + 0.35 * bass, n = 8, out = [];
    const z = (x, y) => k * (x * x - y * y) + 0.1 * band(lv, (Math.abs(x) + Math.abs(y)) / 2) * Math.sin(t * 2 + x * 3);
    for (let i = 0; i <= n; i++) { const c = (i / n) * 2 - 1; out.push(line(16, (x) => P(x, z(x, c), c)), line(16, (y) => P(c, z(c, y), y))); }
    return out;
  }
  function gfDome(lv, t, e, bass) {                        // a geodesic dome, turning, its joints lifted by the music
    const P = gfView(0.4, t * 0.25, 0, 0.6 + 0.04 * bass, 0, -0.15), n = GF_DOME.v.length;
    const p = GF_DOME.v.map(([x, y, z], i) => { const r = 1 + 0.08 * band(lv, i / n); return P(x * r, y * r, z * r); });
    return GF_DOME.e.map(([i, j]) => [p[i], p[j]]).concat([line(48, (x) => P(Math.cos(x * Math.PI) * 0.98, -0.2, Math.sin(x * Math.PI) * 0.98))]);
  }
  function gfLadder(lv, t, e, bass) {                      // a ladder sliding down a wall, where it's been tracing a curve (an astroid)
    const L = 1.15, ox = -0.55, oy = -0.55, out = [[[ox, oy + L + 0.1], [ox, oy], [ox + L + 0.15, oy]]], th = (Math.PI / 2) * (0.5 + 0.5 * Math.sin(gfSpin("ladder", t, 0.4 + 0.5 * e)));
    for (let k = 0; k < 18; k++) { const a = ((k + 0.5) / 18) * (Math.PI / 2), f = 0.15 + 0.85 * band(lv, k / 18), cx = ox + (L / 2) * Math.cos(a), cy = oy + (L / 2) * Math.sin(a), dx = (L / 2) * Math.cos(a) * f, dy = (L / 2) * Math.sin(a) * f;
      out.push([[cx - dx, cy + dy], [cx + dx, cy - dy]]); }
    const fx = ox + L * Math.cos(th), ty = oy + L * Math.sin(th), nx = Math.sin(th) * 0.03, ny = Math.cos(th) * 0.03;
    out.push([[fx, oy], [ox, ty]], [[fx + nx, oy + ny], [ox + nx, ty + ny]]);
    for (let k = 1; k < 9; k++) { const f = k / 9, x = fx + (ox - fx) * f, y = oy + (ty - oy) * f; out.push([[x, y], [x + nx, y + ny]]); }
    return out;
  }
  function gfGolden(lv, t, e, bass) {                      // golden rectangles, each cut into a square and a smaller one, a quarter circle in each square
    const out = [], s0 = 0.78 + 0.05 * bass, a = t * 0.1, c = Math.cos(a), s = Math.sin(a), sq = [];
    let x = 0, y = 0, w = PHI, h = 1;
    for (let k = 0; k < 10; k++) {
      if (k % 4 === 0) { sq.push([x, y, h, x + h, y, Math.PI]); x += h; w -= h; }
      else if (k % 4 === 1) { sq.push([x, y + h - w, w, x, y + h - w, Math.PI / 2]); h -= w; }
      else if (k % 4 === 2) { sq.push([x + w - h, y, h, x + w - h, y + h, 0]); w -= h; }
      else { sq.push([x, y, w, x + w, y + w, -Math.PI / 2]); y += w; h -= w; }
    }
    const T = ([px, py]) => { const X = (px - PHI / 2) * s0, Y = (py - 0.5) * s0; return [X * c - Y * s, X * s + Y * c]; };
    sq.forEach(([sx, sy, S, cx, cy, a0], k) => { const g = S * 0.08 * band(lv, k / 10);
      out.push([[sx + g, sy + g], [sx + S - g, sy + g], [sx + S - g, sy + S - g], [sx + g, sy + S - g], [sx + g, sy + g]].map(T));
      out.push(line(14, (q) => { const b = a0 - ((q + 1) * Math.PI) / 4; return T([cx + S * Math.cos(b), cy + S * Math.sin(b)]); })); });
    return out;
  }
  function gfEuler(lv, t, e, bass) {                       // an Euler spiral: an S curling tighter and tighter at both ends, ticks along it with the music
    const n = 110, L = 2.1 + 0.8 * e + 0.3 * Math.sin(t * 0.3), ds = L / n, a = t * 0.12, c = Math.cos(a), sn = Math.sin(a), S = 0.6 + 0.04 * bass;
    const half = (sg) => { const p = []; let x = 0, y = 0; for (let i = 0; i <= n; i++) { const u = sg * i * ds; p.push([x, y, u]); x += sg * Math.cos(u * u) * ds; y += sg * Math.sin(u * u) * ds; } return p; };
    const pts = half(-1).reverse().concat(half(1).slice(1)), T = (x, y) => [(x * c - y * sn) * S, (x * sn + y * c) * S], out = [pts.map(([x, y]) => T(x, y))];
    for (let i = 4; i < pts.length; i += 10) { const [x, y, u] = pts[i], l = 0.03 + 0.08 * band(lv, i / pts.length); out.push([T(x, y), T(x - Math.sin(u * u) * l, y + Math.cos(u * u) * l)]); }
    return out;
  }
  const GF_HILBERT = (() => { const n = 16, p = [];
    for (let d = 0; d < n * n; d++) { let x = 0, y = 0, q = d;
      for (let s = 1; s < n; s *= 2) { const rx = 1 & (q / 2), ry = 1 & (q ^ rx); if (ry === 0) { if (rx === 1) { x = s - 1 - x; y = s - 1 - y; } const w = x; x = y; y = w; } x += s * rx; y += s * ry; q = Math.floor(q / 4); }
      p.push([(x / (n - 1)) * 2 - 1, (y / (n - 1)) * 2 - 1]); }
    return p; })();
  function gfHilbert(lv, t, e, bass) {                     // a Hilbert curve drawing itself till it fills its square, shaken by the music
    const n = GF_HILBERT.length, k = Math.max(8, Math.floor(Math.min(1, (t % 14) / 9) * n)), S = 0.62 + 0.04 * bass;
    return [GF_HILBERT.slice(0, k).map(([x, y], i) => { const j = 0.03 * band(lv, i / n) * Math.sin(i * 1.7 + t * 3); return [(x + j) * S, (y - j) * S]; })];
  }
  const GF_DRAGON = Array.from({ length: 255 }, (_, i) => { const n = i + 1; return ((n & -n) << 1) & n ? -1 : 1; });
  function gfDragon(lv, t, e, bass) {                      // a dragon curve, folding up from a straight line and opening out again
    const u = 0.5 - 0.5 * Math.cos(t * 0.25), tw = (Math.PI / 2) * Math.min(1, u + 0.05 * bass), p = [[0, 0]];
    let x = 0, y = 0, a = 0;
    for (let i = 0; i <= GF_DRAGON.length; i++) { x += Math.cos(a); y += Math.sin(a); p.push([x, y]); if (i < GF_DRAGON.length) a += GF_DRAGON[i] * tw * (0.9 + 0.2 * band(lv, i / 255)); }
    return gfFit([p], 1.5 * Math.min(1.4, aspectNow), 1.5);
  }
  function gfPythagoras(lv, t, e, bass) {                  // a Pythagoras tree: squares on squares, leaning with the music
    const out = [], al = Math.PI / 4 + 0.28 * Math.sin(t * 0.35) + 0.12 * (bass - 0.4), ca = Math.cos(al), sa = Math.sin(al);
    const grow = (ax, ay, bx, by, d) => {
      const dx = bx - ax, dy = by - ay, cx = ax - dy, cy = ay + dx, ex = bx - dy, ey = by + dx;
      out.push([[ax, ay], [bx, by], [ex, ey], [cx, cy], [ax, ay]]);
      if (d >= 5) return;
      const f = ca * (0.95 + 0.1 * band(lv, d / 6)), mx = cx + f * (dx * ca - dy * sa), my = cy + f * (dx * sa + dy * ca);
      grow(cx, cy, mx, my, d + 1); grow(mx, my, ex, ey, d + 1);
    };
    grow(-0.15, -0.85, 0.15, -0.85, 0);
    return out;
  }
  function gfCantor(lv, t, e, bass) {                      // Cantor's bars: each row the one above with its middle taken out, the gap breathing
    const out = [], g = 1 / 3 + 0.12 * Math.sin(t * 0.4) + 0.08 * bass, W = Math.min(1.4, aspectNow * 0.8);
    let segs = [[-W, W]];
    for (let r = 0; r < 6; r++) {
      const y = 0.62 - r * 0.25, h = 0.04 + 0.04 * band(lv, r / 6);
      segs.forEach(([a, b], i) => { const hh = h * (0.7 + 0.6 * band(lv, (i + 0.5) / segs.length)); out.push([[a, y - hh], [b, y - hh], [b, y + hh], [a, y + hh], [a, y - hh]]); });
      segs = [].concat(...segs.map(([a, b]) => { const m = ((b - a) * (1 - g)) / 2; return [[a, a + m], [b - m, b]]; }));
    }
    return out;
  }
  const GF_PACK = (() => { const r0 = seeded(7171), c = [];   // (circles packed into one, biggest first: the best of eighty tries each)
    for (let k = 0; k < 28; k++) { let best = null;
      for (let i = 0; i < 80; i++) { const a = r0() * TAU, d = Math.sqrt(r0()) * 0.97, x = d * Math.cos(a), y = d * Math.sin(a);
        let r = 1 - d; for (const [cx, cy, cr] of c) r = Math.min(r, Math.hypot(x - cx, y - cy) - cr);
        if (!best || r > best[2]) best = [x, y, Math.min(r, 0.45)]; }
      if (best[2] > 0.02) c.push(best); }
    return c; })();
  function gfPacking(lv, t, e, bass) {                     // circles packed inside a circle, turning, each breathing with its band
    const S = 0.72 + 0.03 * bass, a = t * 0.07, c = Math.cos(a), s = Math.sin(a), out = [ring(72, () => S, 0)];
    GF_PACK.forEach(([x, y, r], i) => out.push(ring(7 + Math.round(r * 40), () => r * S * (0.8 + 0.2 * band(lv, i / GF_PACK.length)), a, (x * c - y * s) * S, (x * s + y * c) * S)));
    return out;
  }
  function gfHTree(lv, t, e, bass) {                       // an H-tree: H's on the ends of H's, each level its band
    const out = [];
    const h = (x, y, L, a, d) => { const f = L * (0.75 + 0.35 * band(lv, d / 7)), dx = (f / 2) * Math.cos(a), dy = (f / 2) * Math.sin(a);
      out.push([[x - dx, y - dy], [x + dx, y + dy]]); if (d < 6) { h(x - dx, y - dy, L / Math.SQRT2, a + Math.PI / 2, d + 1); h(x + dx, y + dy, L / Math.SQRT2, a + Math.PI / 2, d + 1); } };
    h(0, 0, 0.72 + 0.05 * bass, t * 0.07, 0);
    return out;
  }
  function gfVU(lv, t, e, bass) {                          // three meters, their needles thrown by the bass, the middle and the top
    const out = [];
    for (let k = 0; k < 3; k++) { const cx = (k - 1) * 0.66 * Math.min(1.2, aspectNow * 0.7), cy = -0.12, R = 0.26;
      out.push([[cx - 0.3, cy - 0.06], [cx + 0.3, cy - 0.06], [cx + 0.3, cy + 0.36], [cx - 0.3, cy + 0.36], [cx - 0.3, cy - 0.06]]);
      out.push(line(24, (x) => { const a = Math.PI / 2 - x * 0.75; return [cx + R * Math.cos(a), cy + R * Math.sin(a)]; }));
      for (let i = 0; i <= 10; i++) { const a = Math.PI / 2 - (i / 5 - 1) * 0.75, L = i > 7 ? 0.05 : 0.03; out.push([[cx + R * Math.cos(a), cy + R * Math.sin(a)], [cx + (R + L) * Math.cos(a), cy + (R + L) * Math.sin(a)]]); }
      let v = 0; for (let i = 0; i < 8; i++) v += band(lv, k / 3 + i / 24); v /= 8;
      const a = Math.PI / 2 - (Math.min(1, v * 1.3) * 2 - 1) * 0.8; out.push([[cx, cy], [cx + (R + 0.04) * Math.cos(a), cy + (R + 0.04) * Math.sin(a)]], ring(8, () => 0.02, 0, cx, cy)); }
    return out;
  }
  const GF_SKY = (() => { const r0 = seeded(911), b = []; let x = -1; while (x < 1) { const w = 0.07 + 0.1 * r0(); b.push([x, Math.min(1, x + w), 0.2 + 0.75 * r0(), r0()]); x += w + 0.01; } return b; })();
  function gfSkyline(lv, t, e, bass) {                     // a city skyline at night, its windows lit by the music
    const out = [], W = aspectNow * 1.02, base = -0.75, roof = [[-W, base]];
    GF_SKY.forEach(([x0, x1, h, r], i) => { const X0 = x0 * W, X1 = x1 * W, top = base + h; roof.push([X0, base], [X0, top], [X1, top], [X1, base]);
      const lit = band(lv, i / GF_SKY.length), rows = Math.floor(h / 0.08);
      for (let j = 0; j < rows; j++) if (((j * 7 + i * 3 + Math.floor(t * 0.5 + r * 5)) % 5) / 5 < lit) { const y = base + 0.05 + j * 0.08; out.push([[X0 + (X1 - X0) * 0.25, y], [X1 - (X1 - X0) * 0.25, y]]); } });
    roof.push([W, base]); out.unshift(roof);
    return out;
  }
  function gfTruchet(lv, t, e, bass) {                     // Truchet tiles: two quarter circles in every square, the squares flipping now and then
    const out = [], nx = 8, ny = 5, s = Math.min((2 * aspectNow * 0.95) / nx, 1.9 / ny), ox = (-nx * s) / 2, oy = (-ny * s) / 2;
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const r0 = seeded(i * 31 + j * 17 + Math.floor(t / 3 + ((i * 7 + j * 3) % 5) / 5) * 101), x = ox + i * s, y = oy + j * s, R = (s / 2) * (0.85 + 0.3 * band(lv, (i + j * nx) / (nx * ny)));
      const arc = (cx, cy, a0) => line(5, (q) => { const a = a0 + ((q + 1) * Math.PI) / 4; return [cx + R * Math.cos(a), cy + R * Math.sin(a)]; });
      if (r0() < 0.5) out.push(arc(x, y, 0), arc(x + s, y + s, Math.PI)); else out.push(arc(x + s, y, Math.PI / 2), arc(x, y + s, -Math.PI / 2));
    }
    return out;
  }
  function gfBulge(lv, t, e, bass) {                       // a square grid bulging under a lens that wanders about, swelling with the bass
    const out = [], W = aspectNow, cx = 0.5 * W * Math.sin(t * 0.31), cy = 0.4 * Math.sin(t * 0.47 + 1), k = 0.25 + 0.5 * bass;
    const P = (x, y) => { const dx = x - cx, dy = y - cy, f = 1 + k * Math.exp(-(dx * dx + dy * dy) / 0.18); return [cx + dx * f, cy + dy * f]; };
    for (let i = 0; i <= 11; i++) { const x = ((i / 11) * 2 - 1) * W; out.push(line(18, (q) => P(x + 0.02 * band(lv, i / 11) * Math.sin(q * 9 + t * 2), q * 0.95))); }
    for (let j = 0; j <= 7; j++) { const y = ((j / 7) * 2 - 1) * 0.95; out.push(line(24, (q) => P(q * W, y))); }
    return out;
  }
  function gfChevrons(lv, t, e, bass) {                    // chevrons climbing the screen one behind another, each as wide as its band (eight, 2026-12-20: ten ran into one another)
    const out = [];
    for (let k = 0; k < 8; k++) { const f = (k / 8 + t * 0.08) % 1, y = -1.1 + f * 2.5, w = 0.35 + 0.5 * band(lv, k / 8), d = 0.25 + 0.1 * bass, th = 0.07;
      out.push([[-w, y - d], [0, y], [w, y - d], [w, y - d - th], [0, y - th], [-w, y - d - th], [-w, y - d]]); }
    return out;
  }
  function gfPendWave(lv, t, e, bass) {                    // a pendulum wave: fifteen pendulums of different lengths drifting in and out of step
    const n = 15, W = Math.min(1.3, aspectNow * 0.75), top = 0.75, out = [[[-W - 0.05, top], [W + 0.05, top]]];
    for (let k = 0; k < n; k++) { const x = ((k / (n - 1)) * 2 - 1) * W, L = 1.1 * (20 / (20 + k)) ** 2, th = (0.35 + 0.25 * bass) * Math.sin((TAU * (20 + k) * t) / 40), by = top - L * Math.cos(th) * 0.8 - L * Math.sin(th) * 0.5;
      out.push([[x, top], [x, by]], ring(12, () => 0.03 + 0.03 * band(lv, k / n), 0, x, by)); }
    return out;
  }
  function gfCradle(lv, t, e, bass) {                      // Newton's cradle: the end balls knocking each other back and forth
    const out = [[[-0.62, 0.55], [0.62, 0.55]], [[-0.62, 0.55], [-0.62, -0.5]], [[0.62, 0.55], [0.62, -0.5]], [[-0.75, -0.5], [0.75, -0.5]]], r = 0.1, L = 0.75, A = 0.25 + 0.45 * e, ph = Math.sin(gfSpin("cradle", t, 2.6));
    for (let k = 0; k < 5; k++) { const px = (k - 2) * 2 * r, th = k === 0 && ph < 0 ? ph * A : k === 4 && ph > 0 ? ph * A : 0, bx = px + L * Math.sin(th), by = 0.55 - L * Math.cos(th);
      out.push([[px, 0.55], [bx, by]], ring(20, () => r * (0.95 + 0.05 * band(lv, k / 5)), 0, bx, by)); }
    return out;
  }
  function gfMetronome(lv, t, e, bass) {                   // a metronome ticking, faster as the music gets louder, its weight sliding down the arm
    const a = 0.55 * Math.sin(gfSpin("metro", t, 1.6 + 2.6 * e)), py = -0.55, L = 1.05, w = 0.25 + 0.45 * (1 - e), out = [[[-0.42, -0.75], [0.42, -0.75], [0.16, 0.65], [-0.16, 0.65], [-0.42, -0.75]]];
    for (let i = 1; i < 8; i++) { const y = py + i * 0.13; out.push([[-0.03, y], [0.03, y]]); }
    out.push([[0, py], [L * Math.sin(a), py + L * Math.cos(a)]], rot2([[-0.06, -0.04], [0.06, -0.04], [0.04, 0.04], [-0.04, 0.04], [-0.06, -0.04]], -a, w * L * Math.sin(a), py + w * L * Math.cos(a)), ring(10, () => 0.025 + 0.02 * band(lv, 0.1), 0, 0, py));
    return out;
  }
  function gfCompass(lv, t, e, bass) {                     // a compass rose, its needle swinging, ticks round it by the music
    const R = 0.62, out = [ring(80, () => R, 0), ring(60, () => R * 0.9, 0)];
    for (let k = 0; k < 32; k++) { const a = (k / 32) * TAU, L = 0.03 + 0.08 * band(lv, Math.abs(k / 16 - 1)); out.push([[R * Math.cos(a), R * Math.sin(a)], [(R + L) * Math.cos(a), (R + L) * Math.sin(a)]]); }
    for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU + Math.PI / 2, L = k % 2 ? 0.38 : 0.8 * R, w = k % 2 ? 0.06 : 0.1;
      out.push([[w * Math.cos(a - Math.PI / 4), w * Math.sin(a - Math.PI / 4)], [L * Math.cos(a), L * Math.sin(a)], [w * Math.cos(a + Math.PI / 4), w * Math.sin(a + Math.PI / 4)]]); }
    const n = Math.PI / 2 + 0.5 * Math.sin(t * 0.6) + 0.25 * Math.sin(t * 2.3) * bass, c = Math.cos(n), s = Math.sin(n);
    out.push([[0.42 * c, 0.42 * s], [-0.04 * s, 0.04 * c], [-0.42 * c, -0.42 * s], [0.04 * s, -0.04 * c], [0.42 * c, 0.42 * s]]);
    return out;
  }
  function gfFerris(lv, t, e, bass) {                      // a Ferris wheel turning, its cars hanging level and swinging
    const R = 0.55, cy = 0.1, a0 = t * 0.18, out = [ring(90, () => R, 0, 0, cy), ring(70, () => R * 0.92, 0, 0, cy), [[-0.35, -0.85], [0, cy], [0.35, -0.85]], [[-0.6, -0.85], [0.6, -0.85]]];
    for (let k = 0; k < 12; k++) { const a = a0 + (k / 12) * TAU, x = R * Math.cos(a), y = cy + R * Math.sin(a), sw = 0.25 * band(lv, k / 12) * Math.sin(t * 2 + k), hx = x + 0.1 * Math.sin(sw), hy = y - 0.1 * Math.cos(sw);
      out.push([[0, cy], [x, y]], [[x, y], [hx, hy]], rot2([[-0.05, 0], [0.05, 0], [0.04, -0.06], [-0.04, -0.06], [-0.05, 0]], sw, hx, hy)); }
    out.push(ring(16, () => 0.04 + 0.02 * bass, 0, 0, cy));
    return out;
  }
  function gfLighthouse(lv, t, e, bass) {                  // a lighthouse, its beam turning round, reaching further with the music
    const ty = (y) => 0.14 - 0.06 * (y + 0.7), out = [[[-0.14, -0.7], [-0.08, 0.3], [0.08, 0.3], [0.14, -0.7]], [[-0.1, 0.3], [-0.1, 0.42], [0.1, 0.42], [0.1, 0.3]], [[-0.12, 0.42], [0, 0.52], [0.12, 0.42]]];
    for (let k = 1; k < 4; k++) { const y = -0.7 + k * 0.25; out.push([[-ty(y), y], [ty(y), y]]); }
    out.push(line(60, (x) => [x * aspectNow, -0.72 + 0.02 * Math.sin(x * 12 + t * 2) * (0.5 + bass)]));
    const a = t * 0.8, d = Math.cos(a), L = (0.4 + 1.1 * band(lv, 0.15) + 0.2 * bass) * aspectNow * 0.8, h = 0.05 + 0.14 * Math.abs(Math.sin(a));
    out.push([[d * L, 0.36 + h], [0, 0.36], [d * L, 0.36 - h]]);
    if (Math.sin(a) > 0.7) for (let k = 0; k < 8; k++) { const b = (k / 8) * TAU, r = 0.06 + (0.14 * band(lv, k / 8) * (Math.sin(a) - 0.7)) / 0.3; out.push([[0, 0.36], [r * Math.cos(b), 0.36 + r * Math.sin(b)]]); }
    return out;
  }
  function gfSpeaker(lv, t, e, bass) {                     // a loudspeaker from the side, its cone pushing with the bass, the sound going out
    const p = 0.05 * bass * Math.sin(t * 30), cx = -0.6, out = [[[cx - 0.22, -0.12], [cx - 0.08, -0.12], [cx - 0.08, 0.12], [cx - 0.22, 0.12], [cx - 0.22, -0.12]]];
    out.push([[cx - 0.08, 0.08], [cx + 0.15 + p, 0.42], [cx + 0.15 + p, -0.42], [cx - 0.08, -0.08]], line(10, (q) => [cx - 0.02 + p * 0.6 + 0.05 * Math.cos((q * Math.PI) / 2), 0.08 * q]));
    for (let k = 0; k < 6; k++) { const r = 0.25 + ((t * 0.5 + k / 6) % 1) * 1.2, A = 0.03 * band(lv, k / 6);
      out.push(line(16, (q) => { const a = q * 0.55, rr = r + A * Math.sin(q * 20 + t * 5); return [cx + 0.15 + rr * Math.cos(a), rr * Math.sin(a)]; })); }
    return out;
  }
  function gfFork(lv, t, e, bass) {                        // a tuning fork ringing: its prongs a blur, waves leaving their tips
    const out = [[[0, -0.85], [0, -0.29]]], v = 0.015 + 0.05 * bass;
    for (const s of [-1, 1]) for (const o of [-1, 1]) out.push(line(14, (x) => { const f = (x + 1) / 2; return [s * 0.09 + o * v * f * f, -0.2 + f * 0.9]; }));
    out.push(line(16, (x) => { const a = Math.PI + ((x + 1) / 2) * Math.PI; return [0.09 * Math.cos(a), -0.2 + 0.09 * Math.sin(a)]; }));
    for (let k = 0; k < 4; k++) { const r = 0.08 + ((t * 0.7 + k / 4) % 1) * 0.6, A = 0.4 * (0.3 + band(lv, k / 4)); for (const s of [-1, 1]) out.push(line(10, (x) => { const a = x * A; return [s * (0.1 + r * Math.cos(a)), 0.55 + r * Math.sin(a)]; })); }
    return out;
  }
  function gfPiano(lv, t, e, bass) {                       // two octaves of piano keys, each pressed by its band
    const out = [], n = 14, W = Math.min(1.4, aspectNow * 0.8), kw = (2 * W) / n, top = 0.3, bot = -0.45;
    for (let i = 0; i < n; i++) { const x = -W + i * kw, on = band(lv, i / n) > 0.45, d = on ? 0.04 : 0; out.push([[x, top], [x, bot + d], [x + kw, bot + d], [x + kw, top]]); if (on) out.push([[x + kw * 0.3, bot + 0.1], [x + kw * 0.7, bot + 0.1]]); }
    out.push([[-W, top], [W, top]]);
    for (let i = 0; i < n - 1; i++) { if (i % 7 === 2 || i % 7 === 6) continue; const x = -W + (i + 1) * kw - kw * 0.3, d = band(lv, (i + 0.5) / n + 0.02) > 0.5 ? 0.03 : 0;
      out.push([[x, top], [x, top - 0.45 + d], [x + kw * 0.6, top - 0.45 + d], [x + kw * 0.6, top]]); }
    return out;
  }
  function gfCassette(lv, t, e, bass) {                    // a cassette playing: its reels turning, the tape winding from one to the other
    const f = (t % 40) / 40, rl = 0.08 + 0.14 * Math.sqrt(1 - f), rr = 0.08 + 0.14 * Math.sqrt(f), a = -gfSpin("tape", t, 1.5 + 1.5 * e);
    const out = [[[-0.7, -0.42], [0.7, -0.42], [0.7, 0.42], [-0.7, 0.42], [-0.7, -0.42]], [[-0.5, -0.42], [-0.42, -0.28], [0.42, -0.28], [0.5, -0.42]], [[-0.45, -0.05], [0.45, -0.05], [0.45, 0.3], [-0.45, 0.3], [-0.45, -0.05]]];
    for (const [cx, r] of [[-0.26, rl], [0.26, rr]]) { out.push(ring(30, (q) => r * (1 + 0.05 * band(lv, q)), 0, cx, 0.12), ring(14, () => 0.05, 0, cx, 0.12));
      for (let k = 0; k < 6; k++) { const b = a + (k * Math.PI) / 3; out.push([[cx + 0.03 * Math.cos(b), 0.12 + 0.03 * Math.sin(b)], [cx + 0.05 * Math.cos(b), 0.12 + 0.05 * Math.sin(b)]]); } }
    out.push([[-0.26, 0.12 - rl], [-0.42, -0.33], [0.42, -0.33], [0.26, 0.12 - rr]]);
    return out;
  }
  function gfTurbine(lv, t, e, bass) {                     // a jet engine's fan from the front, its blades turning faster with the music
    const ph = gfSpin("turbine", t, 1.2 + 5 * e), R = 0.66, out = [ring(72, () => R, 0), ring(64, () => R * 1.06, 0), ring(24, () => 0.12 + 0.02 * bass, 0)];
    for (let k = 0; k < 18; k++) { const a = ph + (k / 18) * TAU, bend = 0.35 + 0.35 * band(lv, k / 18); out.push(line(10, (x) => { const f = (x + 1) / 2, r = 0.13 + f * (R - 0.15), b = a + bend * f * f; return [r * Math.cos(b), r * Math.sin(b)]; })); }
    out.push(line(30, (x) => { const f = (x + 1) / 2, r = 0.11 * f, b = ph * 2 + f * 9; return [r * Math.cos(b), r * Math.sin(b)]; }));
    return out;
  }
  function gfZipper(lv, t, e, bass) {                      // a zip running up and down, its teeth meshing below the pull and parting above it
    const out = [], sy = -0.7 + 1.4 * (0.5 - 0.5 * Math.cos(t * 0.45)), n = 22, xo = (y) => (y > sy ? 0.03 + (y - sy) * 0.35 : 0.03);
    for (const s of [-1, 1]) {
      out.push(line(24, (q) => { const y = q * 0.85; return [s * (xo(y) + 0.09), y]; }));
      for (let i = 0; i < n; i++) { const y = -0.85 + (i + (s > 0 ? 0.5 : 0)) * (1.7 / n); out.push([[s * (xo(y) + 0.09), y], [s * (xo(y) - 0.03 - 0.03 * band(lv, i / n)), y]]); }
    }
    out.push([[-0.13, sy - 0.05], [0.13, sy - 0.05], [0.09, sy + 0.1], [-0.09, sy + 0.1], [-0.13, sy - 0.05]], rot2([[-0.03, 0], [0.03, 0], [0.03, -0.2], [-0.03, -0.2], [-0.03, 0]], 0.4 * bass * Math.sin(t * 3), 0, sy - 0.05));
    return out;
  }
  function gfBridge(lv, t, e, bass) {                      // a suspension bridge, its deck swaying with the bass, its hangers each a band
    const W = aspectNow * 1.02, T = 0.55, out = [], dk = (x) => -0.25 + 0.04 * bass * Math.sin(x * 5 - t * 3);
    const cab = (x) => (Math.abs(x) <= T ? -0.15 + 0.65 * (x / T) ** 2 : -0.25 + 0.75 * ((W - Math.abs(x)) / (W - T)) ** 2);
    out.push(line(50, (q) => [q * W, cab(q * W)]), line(50, (q) => [q * W, dk(q * W)]), line(50, (q) => [q * W, -0.75 + 0.015 * Math.sin(q * 20 + t * 1.5)]));
    for (const s of [-1, 1]) out.push([[s * T - 0.02, -0.75], [s * T - 0.02, 0.55]], [[s * T + 0.02, -0.75], [s * T + 0.02, 0.55]], [[s * T - 0.02, 0.35], [s * T + 0.02, 0.35]]);
    for (let x = -W + 0.06, i = 0; x < W; x += 0.08, i++) { if (Math.abs(Math.abs(x) - T) < 0.04) continue; const y0 = cab(x), y1 = dk(x); if (y0 - y1 > 0.02) out.push([[x, y0], [x + 0.02 * band(lv, Math.abs(x) / W) * Math.sin(t * 4 + i), y1]]); }
    return out;
  }
  function gfWeb(lv, t, e, bass) {                         // a spider's web, trembling with the music
    const n = 13, out = [], ang = Array.from({ length: n }, (_, k) => (k / n) * TAU + 0.18 * Math.sin(k * 2.7)), R = (k) => 0.75 * (0.85 + 0.15 * Math.sin(k * 1.9)), S = 1 + 0.05 * bass;
    const P = (k, r) => { const a = ang[k % n], w = 0.025 * band(lv, (k % n) / n) * Math.sin(t * 6 + k + r * 9); return [(r + w) * Math.cos(a) * 1.1 * S, (r + w) * Math.sin(a) * S]; };
    for (let k = 0; k < n; k++) out.push(line(6, (q) => P(k, ((q + 1) / 2) * R(k))));
    const sp = []; for (let i = 0; i < n * 9; i++) { const k = i % n, r = 0.07 + (i / (n * 9)) * 0.62 * (R(k) / 0.75); sp.push(P(k, r)); } out.push(sp);
    return out;
  }
  function gfMandala(lv, t, e, bass) {                     // a mandala: rings of petals, beads and points, each ring turning its own way
    const a = t * 0.12, out = [ring(96, (q) => 0.62 + 0.03 * Math.cos(q * TAU * 24) * (0.5 + band(lv, 0.8)), -a * 0.5), star(0, 0, 0.13 + 0.03 * bass, a * 2, 8, 0.5)];
    for (let k = 0; k < 8; k++) { const b = a + (k / 8) * TAU, L = 0.3 * (0.8 + 0.3 * band(lv, k / 8)), c = Math.cos(b), s = Math.sin(b);
      out.push(line(20, (q) => { const f = 1 - Math.abs(q), r = 0.18 + f * L, w = 0.09 * Math.sin(f * Math.PI) * (q < 0 ? 1 : -1); return [r * c - w * s, r * s + w * c]; })); }
    for (let k = 0; k < 16; k++) { const b = -a * 1.5 + (k / 16) * TAU; out.push(ring(8, () => 0.02 + 0.02 * band(lv, k / 16), 0, 0.54 * Math.cos(b), 0.54 * Math.sin(b))); }
    return out;
  }
  function gfNautilus(lv, t, e, bass) {                    // a nautilus shell: its spiral and the walls between its chambers
    const b = 0.18, S = 0.024 * (1 + 0.05 * bass), rot = t * 0.08, P = (th) => { const r = S * Math.exp(b * th); return [r * Math.cos(th + rot) - 0.05, r * Math.sin(th + rot)]; }, out = [line(100, (x) => P((x + 1) * 3 * Math.PI))];
    out.push([P(6 * Math.PI), P(4 * Math.PI)]);
    for (let k = 0, th = 2 * Math.PI + 0.3; th < 6 * Math.PI; k++, th += 0.45) { const A = P(th), B = P(th - TAU), dx = B[0] - A[0], dy = B[1] - A[1], bow = 0.25 * (0.4 + band(lv, k / 28));
      out.push(line(5, (q) => { const u = (q + 1) / 2, m = 4 * u * (1 - u) * bow; return [A[0] + dx * u - dy * m, A[1] + dy * u + dx * m]; })); }
    return out;
  }
  function gfEpicycles(lv, t, e, bass) {                   // epicycles: circles riding on circles, the last one's pen drawing a loop
    const R = [0.34, 0.18, 0.11, 0.07, 0.045].map((r, k) => r * (0.8 + 0.4 * band(lv, k / 5))), W = [1, -3, 5, -7, 9].map((w) => w * 0.35), arms = [];
    const tip = (tt, keep) => { let x = 0, y = 0; for (let k = 0; k < 5; k++) { const a = W[k] * tt; if (keep) keep.push([x, y]); x += R[k] * Math.cos(a); y += R[k] * Math.sin(a); } return [x, y]; };
    const end = tip(t, arms), out = arms.map(([x, y], k) => ring(20, () => R[k], 0, x, y));
    out.push(arms.concat([end]), line(140, (x) => tip(t - ((x + 1) / 2) * (TAU / 0.35))), ring(8, () => 0.02 + 0.015 * bass, 0, end[0], end[1]));
    return out;
  }
  function gfDoublePend(lv, t, e, bass) {                  // a double pendulum swinging wildly, its end's path trailing behind
    const s = gfSt.dp || (gfSt.dp = { a1: 2.2, a2: 2.6, w1: 0, w2: 0, t, trail: [] }), d = t - s.t; s.t = t;
    if (d > 0 && d < 0.5) { const n = Math.ceil(d / 0.004), h = d / n, g = 9.8;
      for (let i = 0; i < n; i++) { const del = s.a1 - s.a2, den = 3 - Math.cos(2 * del);
        const al1 = (-3 * g * Math.sin(s.a1) - g * Math.sin(s.a1 - 2 * s.a2) - 2 * Math.sin(del) * (s.w2 * s.w2 + s.w1 * s.w1 * Math.cos(del))) / den;
        const al2 = (2 * Math.sin(del) * (2 * s.w1 * s.w1 + 2 * g * Math.cos(s.a1) + s.w2 * s.w2 * Math.cos(del))) / den;
        s.w1 += al1 * h; s.w2 += al2 * h; s.a1 += s.w1 * h; s.a2 += s.w2 * h; }
      if (bass > 0.7) s.w1 += 3 * d;
      s.w1 = Math.max(-12, Math.min(12, s.w1)); s.w2 = Math.max(-12, Math.min(12, s.w2));
      if (!isFinite(s.a1 + s.a2 + s.w1 + s.w2)) { s.a1 = 2.2; s.a2 = 2.6; s.w1 = s.w2 = 0; s.trail = []; } }
    const L = 0.34, P0 = [0, 0.15], P1 = [P0[0] + L * Math.sin(s.a1), P0[1] - L * Math.cos(s.a1)], P2 = [P1[0] + L * Math.sin(s.a2), P1[1] - L * Math.cos(s.a2)];
    if (!s.trail.length || Math.hypot(P2[0] - s.trail[0][0], P2[1] - s.trail[0][1]) > 0.004) { s.trail.unshift(P2); s.trail.length = Math.min(s.trail.length, 90); }
    const out = [[P0, P1, P2], ring(16, () => 0.04 + 0.02 * band(lv, 0.2), 0, P1[0], P1[1]), ring(16, () => 0.04 + 0.02 * band(lv, 0.6), 0, P2[0], P2[1]), ring(8, () => 0.015, 0, P0[0], P0[1])];
    if (s.trail.length > 1) out.push(s.trail.slice());
    return out;
  }
  function gfBalls(lv, t, e, bass) {                       // balls bouncing in a box, kicked up again by the bass
    const W = Math.min(1.5, aspectNow * 0.88), F = -0.7, Tp = 0.75, s = gfSt.balls || (gfSt.balls = { t, b: null }), d = t - s.t; s.t = t;
    if (!s.b) { const r0 = seeded(5); s.b = Array.from({ length: 7 }, () => ({ x: (r0() * 2 - 1) * W * 0.8, y: r0() * 0.5, vx: (r0() - 0.5) * 1.2, vy: 0, r: 0.05 + 0.04 * r0() })); }
    if (d > 0 && d < 0.5) for (const b of s.b) { b.vy -= 3.2 * d; b.x += b.vx * d; b.y += b.vy * d;
      if (b.y - b.r < F) { b.y = F + b.r; b.vy = Math.abs(b.vy) * 0.88 + (bass > 0.5 ? 1.6 * bass : 0); if (b.vy < 0.3) b.vy = 1.2 + 1.5 * e; }
      if (b.y + b.r > Tp) { b.y = Tp - b.r; b.vy = -Math.abs(b.vy); }
      if (Math.abs(b.x) + b.r > W) { b.x = Math.sign(b.x) * (W - b.r); b.vx = -b.vx; }
      if (!isFinite(b.x + b.y + b.vx + b.vy)) { b.x = 0; b.y = 0; b.vx = 0.4; b.vy = 0; } }
    const out = [[[-W, Tp], [-W, F], [W, F], [W, Tp]]];
    s.b.forEach((b, i) => { const sq = b.y - b.r < F + 0.02 ? 0.75 : 1, r = b.r * (1 + 0.15 * band(lv, i / 7)); out.push(ring(18, () => r, 0).map(([x, y]) => [b.x + x / sq, F + (b.y - F) * (sq < 1 ? 0.95 : 1) + y * sq])); });
    return out;
  }
  function gfMagnet(lv, t, e, bass) {                      // a bar magnet and the lines of its field, swelling with the music
    const a = t * 0.1, c = Math.cos(a), s = Math.sin(a), R = (P) => P.map(([x, y]) => [x * c - y * s, x * s + y * c]);
    const out = [R([[-0.24, -0.06], [0.24, -0.06], [0.24, 0.06], [-0.24, 0.06], [-0.24, -0.06]]), R([[0, -0.06], [0, 0.06]])];
    for (let k = 0; k < 6; k++) { const K = (0.22 + 0.11 * k) * (0.9 + 0.25 * band(lv, k / 6)) + 0.04 * bass;
      out.push(R(line(56, (x) => { const ph = (x + 1) * Math.PI, r = K * Math.sin(ph) ** 2; return [r * Math.cos(ph) * 1.25, r * Math.sin(ph)]; }))); }
    return out;
  }
  const GF_CHL = [[1, 2], [1, 3], [2, 3], [1, 4], [2, 5], [3, 4], [3, 5], [1, 5]];
  function gfChladni(lv, t, e, bass) {                     // a Chladni plate: sand gathered on the still lines of a ringing square, the note changing
    const k = Math.floor(t / 8), u = Math.min(1, Math.max(0, (t % 8) - 6.5) / 1.5), A = GF_CHL[k % GF_CHL.length], B = GF_CHL[(k + 1) % GF_CHL.length], S = 0.78;
    const m = (p, x, y) => Math.cos(p[0] * Math.PI * x) * Math.cos(p[1] * Math.PI * y) - Math.cos(p[1] * Math.PI * x) * Math.cos(p[0] * Math.PI * y), w = 0.3 * (e + 0.5 * bass) * Math.sin(t * 0.8);
    const f = (x, y) => { const X = x / S, Y = y / S; return (1 - u) * m(A, X, Y) + u * m(B, X, Y) + w * Math.cos(2 * Math.PI * X) * Math.cos(2 * Math.PI * Y); };
    return gfContour(f, 16, 16, -S, -S, S, S, [0], [[[-S, -S], [S, -S], [S, S], [-S, S], [-S, -S]]]);
  }
  function gfContourMap(lv, t, e, bass) {                    // a contour map of hills rising and falling with the music
    const W = aspectNow, hills = [0, 1, 2, 3, 4].map((k) => [0.7 * W * Math.sin(t * (0.11 + 0.03 * k) + k * 2.1), 0.6 * Math.sin(t * (0.13 + 0.02 * k) + k * 1.3), 0.3 + 0.7 * band(lv, k / 5) + 0.2 * bass]);
    const f = (x, y) => { let s = 0; for (const [hx, hy, h] of hills) s += h * Math.exp(-((x - hx) ** 2 + (y - hy) ** 2) / 0.18); return s; };
    return gfContour(f, 20, 12, -W, -0.95, W, 0.95, [0.2, 0.45, 0.7, 0.95], []);
  }
  const GF_BARS = (() => { const r0 = seeded(4321); return Array.from({ length: 34 }, () => [0.4 + r0() * 1.6, 0.5 + r0() * 1.5]); })();   // (each bar's width and the gap after it)
  function gfBarcode(lv, t, e, bass) {                     // a barcode sliding past, its bars thickening with the music, a scanner line sweeping
    const W = aspectNow * 1.05, total = GF_BARS.reduce((s, [w, g]) => s + w + g, 0), sc = (2 * W) / total, out = [], sy = 0.55 * Math.sin(t * 1.7);
    let x = -W - ((t * 0.08) % 1) * 2 * W;
    for (let rep = 0; rep < 2; rep++) GF_BARS.forEach(([w, g], i) => { const bw = w * sc * 0.5 * (0.6 + 0.8 * band(lv, i / GF_BARS.length)); if (x + bw > -W && x < W) out.push([[x, -0.5], [x + bw, -0.5], [x + bw, 0.5], [x, 0.5], [x, -0.5]]); x += (w + g) * sc; });
    out.push([[-W, sy], [W, sy]]);
    return out;
  }
  const GF_CIRCUIT = (() => { const r0 = seeded(2468), tr = [];
    for (let k = 0; k < 14; k++) { let x = -1, y = (r0() * 2 - 1) * 0.85; const p = [[x, y]];
      while (x < 1) { x += 0.15 + 0.3 * r0(); if (r0() < 0.5) { const dy = (r0() < 0.5 ? -1 : 1) * (0.08 + 0.2 * r0()); p.push([Math.min(x, 1), y]); x += Math.abs(dy); y = Math.max(-0.9, Math.min(0.9, y + dy)); } p.push([Math.min(x, 1), y]); }
      tr.push(p); }
    return tr; })();
  function gfCircuit(lv, t, e, bass) {                     // a circuit board: traces with pads at their ends, signals running along them
    const W = aspectNow * 0.95, out = [];
    GF_CIRCUIT.forEach((tr, k) => { const p = tr.map(([x, y]) => [x * W, y]); out.push(p);
      for (const [x, y] of [p[0], p[p.length - 1]]) out.push([[x - 0.025, y - 0.025], [x + 0.025, y - 0.025], [x + 0.025, y + 0.025], [x - 0.025, y + 0.025], [x - 0.025, y - 0.025]]);
      const len = []; let tot = 0; for (let i = 1; i < p.length; i++) { tot += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); len.push(tot); }
      let at = ((t * (0.15 + 0.35 * band(lv, k / 14)) + k * 0.37) % 1) * tot, i = 0; while (i < len.length - 1 && len[i] < at) i++;
      const l0 = i ? len[i - 1] : 0, u = (at - l0) / Math.max(1e-6, len[i] - l0), x = p[i][0] + (p[i + 1][0] - p[i][0]) * u, y = p[i][1] + (p[i + 1][1] - p[i][1]) * u;
      out.push(ring(6, () => 0.015 + 0.015 * bass, 0, x, y)); });
    return out;
  }
  function gfBalloons(lv, t, e, bass) {                    // balloons rising on their strings, swaying
    const out = [], W = aspectNow * 0.9;
    for (let k = 0; k < 9; k++) { const f = (t * (0.05 + 0.012 * (k % 4)) + k * 0.37) % 1, x = (((k * 0.61) % 1) * 2 - 1) * W + 0.08 * Math.sin(t * 0.7 + k), y = -1.3 + f * 2.6, r = 0.09 + 0.03 * band(lv, k / 9), by = y - r * 1.15;
      out.push(ell(x, y, r * 0.85, r * 1.15, 22), [[x - 0.015, by - 0.025], [x, by], [x + 0.015, by - 0.025], [x - 0.015, by - 0.025]], line(10, (q) => { const g = (q + 1) / 2; return [x + 0.025 * Math.sin(g * 8 + t * 3 + k) * (0.4 + bass), by - 0.025 - g * 0.35]; })); }
    return out;
  }
  const GF_PRIMES = (() => { const p = [], N = 441, isP = (n) => { if (n < 2) return false; for (let d = 2; d * d <= n; d++) if (n % d === 0) return false; return true; };
    let x = 0, y = 0, dx = 1, dy = 0, seg = 1, run = 0, turns = 0;
    for (let n = 1; n <= N; n++) { if (isP(n)) p.push([x, y, n / N]); x += dx; y += dy; if (++run === seg) { run = 0; const q = dx; dx = -dy; dy = q; if (++turns % 2 === 0) seg++; } }
    return p; })();
  function gfPrimes(lv, t, e, bass) {                      // Ulam's spiral: the numbers wound round in a square spiral, the primes marked, lining up on the diagonals
    const g = 0.075 * (1 + 0.04 * bass), a = t * 0.05, c = Math.cos(a), s = Math.sin(a);
    return GF_PRIMES.map(([x, y, f]) => { const X = (x * c - y * s) * g, Y = (x * s + y * c) * g, r = 0.012 + 0.025 * band(lv, f); return [[X - r, Y], [X, Y + r], [X + r, Y], [X, Y - r], [X - r, Y]]; });
  }
  const GF_SPIROL = [[5, 90], [7, 90], [4, 120], [7, 120], [9, 90], [6, 72], [11, 90], [5, 60]];
  function gfSpirolateral(lv, t, e, bass) {                // spirolaterals: 1, 2, 3... steps with a turn after each, round again till the path closes
    const [n, deg] = GF_SPIROL[Math.floor(t / 10) % GF_SPIROL.length], turn = (deg * Math.PI) / 180, gcd = (a, b) => (b ? gcd(b, a % b) : a), reps = 360 / gcd((n * deg) % 360, 360), p = [[0, 0]];
    let x = 0, y = 0, a = t * 0.05;
    for (let r = 0; r < reps; r++) for (let i = 1; i <= n; i++) { const L = i * (0.85 + 0.3 * band(lv, (i - 1) / n)); x += L * Math.cos(a); y += L * Math.sin(a); p.push([x, y]); a += turn; }
    return gfFit([p], 1.3 + 0.1 * bass, 1.3 + 0.1 * bass);
  }
  function gfReuleaux(lv, t, e, bass) {                    // Reuleaux triangles rolling under a board that stays level: as wide whichever way they turn
    const w = 0.42, F = -0.45, W = aspectNow * 0.98, ph = gfSpin("reul", t, 0.8 + 1.6 * e), out = [[[-W, F], [W, F]], [[-W, F + w], [W, F + w]], [[-W, F + w + 0.05], [W, F + w + 0.05]]];
    for (let j = 0; j < 3; j++) { const a = -ph - j * 0.7, v = [0, 1, 2].map((k) => [(w / Math.sqrt(3)) * Math.cos(a + (k * TAU) / 3), (w / Math.sqrt(3)) * Math.sin(a + (k * TAU) / 3)]), p = [];
      for (let k = 0; k < 3; k++) { const from = a + (k * TAU) / 3 + Math.PI - Math.PI / 6; for (let i = 0; i <= 10; i++) { const b = from + (i / 10) * (Math.PI / 3); p.push([v[k][0] + w * Math.cos(b), v[k][1] + w * Math.sin(b)]); } }
      let lo = 1e9; for (const q of p) lo = Math.min(lo, q[1]);
      const X = -W + (((j / 3 + ph * 0.06) % 1) * 2 * W), Y = F - lo;
      out.push(p.concat([p[0]]).map(([x, y]) => [X + x, Y + y]), ring(8, () => 0.015 + 0.02 * band(lv, j / 3), 0, X, Y)); }
    for (let k = 0; k < 8; k++) { const x = -W + ((((k / 8) + ph * 0.06 * 0.5) % 1) * 2 * W); out.push([[x, F + w], [x + 0.03, F + w + 0.05]]); }
    return out;
  }
  function gfPistons(lv, t, e, bass) {                     // an engine's four pistons on their crankshaft, firing with the music
    const ph = gfSpin("pist", t, 2 + 6 * e), out = [], cy = -0.55, r = 0.14, L = 0.42;
    for (let k = 0; k < 4; k++) { const x = (k - 1.5) * 0.36, a = ph + (k === 0 || k === 3 ? 0 : Math.PI), px = x + r * Math.sin(a), py = cy + r * Math.cos(a), y0 = py + Math.sqrt(L * L - (px - x) ** 2);
      out.push(ring(16, () => r, 0, x, cy), [[x, cy], [px, py]], [[px, py], [x, y0]], [[x - 0.12, y0 - 0.04], [x + 0.12, y0 - 0.04], [x + 0.12, y0 + 0.12], [x - 0.12, y0 + 0.12], [x - 0.12, y0 - 0.04]], [[x - 0.14, cy + 0.3], [x - 0.14, cy + L + r + 0.32]], [[x + 0.14, cy + 0.3], [x + 0.14, cy + L + r + 0.32]]);
      if (Math.cos(a) > 0.9) { const b = band(lv, k / 4); for (let i = 0; i < 5; i++) { const g = (i / 4 - 0.5) * 1.6 + Math.PI / 2; out.push([[x, y0 + 0.14], [x + 0.1 * b * Math.cos(g), y0 + 0.14 + 0.1 * b * Math.sin(g)]]); } } }
    out.push([[-0.75, cy - r - 0.08], [0.75, cy - r - 0.08]]);
    return out;
  }
  function gfAbacus(lv, t, e, bass) {                      // an abacus, each rod's beads counted out by its band
    const out = [], W = Math.min(1.2, aspectNow * 0.7), n = 8, H = 0.62, bw = 0.045;
    out.push([[-W - 0.05, -H - 0.08], [W + 0.05, -H - 0.08], [W + 0.05, H + 0.08], [-W - 0.05, H + 0.08], [-W - 0.05, -H - 0.08]]);
    for (let r = 0; r < n; r++) { const y = -H + (r / (n - 1)) * 2 * H, c = Math.round(band(lv, r / n) * 9); out.push([[-W, y], [W, y]]);
      for (let i = 0; i < 9; i++) { const x = i < c ? -W + bw + i * 2 * bw : W - bw - (8 - i) * 2 * bw; out.push([[x - bw, y], [x, y + 0.05], [x + bw, y], [x, y - 0.05], [x - bw, y]]); } }
    return out;
  }
  function gfBlind(lv, t, e, bass) {                       // a venetian blind, its slats tilting open and shut with the music
    const W = Math.min(0.9, aspectNow * 0.55), n = 15, top = 0.7, gap = 0.095, out = [[[-W - 0.04, top + 0.06], [W + 0.04, top + 0.06], [W + 0.04, top], [-W - 0.04, top], [-W - 0.04, top + 0.06]], [[-W * 0.6, top], [-W * 0.6, top - n * gap]], [[W * 0.6, top], [W * 0.6, top - n * gap]]];
    for (let i = 0; i < n; i++) { const y = top - (i + 0.5) * gap, a = 0.25 + 1.2 * band(lv, i / n) + 0.2 * Math.sin(t * 0.5) + 0.1 * bass, h = 0.045 * Math.cos(a), sk = 0.02 * Math.sin(a);
      out.push([[-W, y - h], [W, y - h + sk], [W, y + h + sk], [-W, y + h], [-W, y - h]]); }
    return out;
  }
  function gfPie(lv, t, e, bass) {                         // a pie chart of the music: eight slices, each as wide as its share, the biggest pulled out
    const v = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => 0.05 + band(lv, k / 8 + 1 / 16)), sum = v.reduce((a, b) => a + b, 0), big = v.indexOf(Math.max(...v)), R = 0.55, out = [];
    let a = t * 0.15;
    v.forEach((x, k) => { const da = (x / sum) * TAU, m = a + da / 2, o = k === big ? 0.08 + 0.06 * bass : 0, cx = o * Math.cos(m), cy = o * Math.sin(m), a0 = a;
      out.push([[cx, cy]].concat(line(Math.max(3, Math.round(da * 12)), (q) => { const b = a0 + ((q + 1) / 2) * da; return [cx + R * Math.cos(b), cy + R * Math.sin(b)]; }), [[cx, cy]])); a += da; });
    return out;
  }
  function gfDominoes(lv, t, e, bass) {                    // a row of dominoes toppling one after another, then standing up again
    const n = 22, W = Math.min(1.5, aspectNow * 0.85), gap = (2 * W) / n, w = 0.05, F = -0.3, out = [[[-W - 0.1, F], [W + 0.1, F]]], ph = gfSpin("dom", t, 0.25 + 0.4 * e) % 2, front = (ph < 1 ? ph : 2 - ph) * (n + 3);
    for (let i = 0; i < n; i++) { const h = 0.28 + 0.08 * band(lv, i / n), x = -W + (i + 0.5) * gap, lean = i === n - 1 ? Math.PI / 2 : Math.asin(Math.min(1, (gap - w) / h)), tilt = Math.max(0, Math.min(1, front - i)) * lean;
      out.push(rot2([[-w, 0], [0, 0], [0, h], [-w, h], [-w, 0]], -tilt, x + w / 2, F)); }
    return out;
  }
  const GF_ZEN = [[-0.55, 0.15, 0.13], [0.35, -0.2, 0.1], [0.75, 0.35, 0.07]];
  function gfZen(lv, t, e, bass) {                         // a Zen garden: raked lines in the sand, rings round the stones, rippling with the music
    const W = aspectNow * 0.92, out = [], st = GF_ZEN.map(([x, y, r]) => [x * W, y, r]), gap = 0.045, keep = 3 * gap * 1.25 + 0.02;
    st.forEach(([x, y, r], k) => { out.push(ring(16, (q) => r * (1 + 0.15 * Math.sin(q * 11 + k)), k, x, y)); for (let j = 1; j <= 3; j++) out.push(ring(18, () => r + j * gap * (1 + 0.2 * band(lv, (k * 3 + j) / 9)), 0, x, y)); });
    for (let i = 0; i < 9; i++) { const y0 = -0.8 + i * 0.2; let seg = [];
      for (let s = 0; s <= 28; s++) { const x = ((s / 28) * 2 - 1) * W, y = y0 + 0.012 * Math.sin(x * 4 + t * 0.6 + i) * (1 + 2 * bass);
        if (st.some(([sx, sy, r]) => Math.hypot(x - sx, y - sy) < r + keep)) { if (seg.length > 1) out.push(seg); seg = []; } else seg.push([x, y]); }
      if (seg.length > 1) out.push(seg); }
    return out;
  }
  function gfChimes(lv, t, e, bass) {                      // wind chimes swinging, each tube its band
    const out = [ell(0, 0.55, 0.32, 0.06, 30), [[0, 0.61], [0, 0.85]]], n = 6;
    for (let k = 0; k < n; k++) { const a = (k / n) * TAU, px = 0.26 * Math.cos(a), py = 0.55 + 0.05 * Math.sin(a), L = 0.35 + 0.08 * k, sw = 0.25 * (0.2 + band(lv, k / n)) * Math.sin(t * (1.3 + 0.2 * k) + k), sx = px + 0.12 * Math.sin(sw), sy = py - 0.12 * Math.cos(sw);
      out.push([[px, py], [sx, sy]], rot2([[-0.025, 0], [0.025, 0], [0.025, -L], [-0.025, -L], [-0.025, 0]], sw, sx, sy)); }
    const ssw = 0.3 * (0.3 + bass) * Math.sin(t * 2.1), ex = 0.75 * Math.sin(ssw), ey = 0.55 - 0.75 * Math.cos(ssw);
    out.push([[0, 0.55], [ex, ey]], ring(14, () => 0.06, 0, 0.35 * Math.sin(ssw), 0.55 - 0.35 * Math.cos(ssw)), rot2([[-0.05, 0], [0.05, 0], [0.05, -0.12], [-0.05, -0.12], [-0.05, 0]], ssw, ex, ey));
    return out.map((p) => p.map(([x, y]) => [x, y - 0.15]));
  }
  function gfMobile(lv, t, e, bass) {                      // a hanging mobile: arms balanced on arms, turning in the air
    const out = [[[0, 0.9], [0, 0.6]]];
    const arm = (x, y, L, d, k) => { const a = t * (0.25 + 0.1 * d) * (d % 2 ? -1 : 1) + k, c = Math.cos(a), ends = [[x - L * c, y - 0.02 * Math.sin(a)], [x + L * c, y + 0.02 * Math.sin(a)]];
      out.push([ends[0], ends[1]]);
      ends.forEach(([ex, ey], s) => { const hy = ey - 0.18; out.push([[ex, ey], [ex, hy]]);
        if (s === 1 && d < 2) arm(ex, hy, L * 0.62, d + 1, k + 1.7);
        else { const r = 0.05 + 0.04 * band(lv, (d * 2 + s) / 6) + 0.02 * bass; out.push(d === 0 ? ring(18, () => r, 0, ex, hy - r) : d === 1 ? ring(3, () => r * 1.2, a, ex, hy - r) : ring(4, () => r, a * 0.5 + 0.785, ex, hy - r)); } }); };
    arm(0, 0.6, 0.55, 0, 0);
    return out.map((p) => p.map(([x, y]) => [x, y - 0.3]));
  }
  function gfBunting(lv, t, e, bass) {                     // bunting: strings of flags in swags, fluttering with the music
    const out = [], W = aspectNow * 1.02;
    for (let r = 0; r < 3; r++) { const y0 = 0.7 - r * 0.5, sag = 0.18 + 0.04 * bass, S = (x) => y0 - sag * (1 - (x / W) ** 2);
      out.push(line(30, (q) => [q * W, S(q * W)]));
      for (let i = 0; i < 13; i++) { const x = -W + (i + 0.5) * ((2 * W) / 13), fl = 0.04 * band(lv, (i + 13 * r) / 39) * Math.sin(t * 5 + i + r);
        out.push([[x - 0.06, S(x - 0.06)], [x + 0.06, S(x + 0.06)], [x + fl, S(x) - 0.16], [x - 0.06, S(x - 0.06)]]); } }
    return out;
  }
  function gfCoaster(lv, t, e, bass) {                     // a roller coaster with loops, its train racing round
    const W = aspectNow * 0.98, A = W / (3 * Math.PI), b = 0.28 + 0.06 * bass, out = [];
    const P = (u, o) => { const dx = A - b * Math.cos(u), dy = b * Math.sin(u), l = Math.hypot(dx, dy) || 1; return [A * u - b * Math.sin(u) - (dy / l) * o, -0.1 - b * Math.cos(u) + (dx / l) * o]; };
    for (const o of [-0.015, 0.015]) out.push(line(100, (q) => P(q * 3 * Math.PI, o)));
    for (let k = -6; k <= 6; k++) { const u = (k / 6) * 3 * Math.PI; if (Math.cos(u) > 0.3) { const [x, y] = P(u, -0.015); out.push([[x, y], [x, -0.85]]); } }
    out.push([[-W, -0.85], [W, -0.85]]);
    const ph = gfSpin("coaster", t, 0.04 + 0.06 * e) % 1;
    for (let c = 0; c < 3; c++) { const u = -3 * Math.PI + ph * 6 * Math.PI - c * 0.3, [x0, y0] = P(u, 0.04), [x1, y1] = P(u + 0.12, 0.04), r = 0.025 + 0.015 * band(lv, c / 3);
      out.push([[x0, y0], [x1, y1]], ring(8, () => r, 0, x0, y0), ring(8, () => r, 0, x1, y1)); }
    return out;
  }
  function gfDandelion(lv, t, e, bass) {                   // a dandelion clock, its seeds blowing away and growing back
    const sway = 0.04 * Math.sin(t * 0.4), cy = 0.2, cyc = (t % 24) / 24, gone = Math.max(0, (cyc - 0.25) / 0.6), n = 36;
    const out = [line(20, (q) => { const f = (q + 1) / 2; return [sway * f * f, -0.9 + f * (cy + 0.9)]; }), ring(12, () => 0.04, 0, sway, cy)];
    for (let k = 0; k < n; k++) { const a = (k / n) * TAU + 0.1 * Math.sin(k * 3.1), L = 0.28 * (0.85 + 0.3 * band(lv, k / n)), when = (k * 0.618) % 1;
      let bx = sway, by = cy, ox = 0, oy = 0;
      if (when < gone) { const tau = (gone - when) * 14; if (tau > 9) continue; ox = 0.12 * tau + 0.05 * Math.sin(tau * 2 + k) + 0.1 * bass * tau; oy = 0.05 * tau + 0.04 * Math.sin(tau * 1.3 + k); bx += ox + L * 0.5 * Math.cos(a); by += oy + L * 0.5 * Math.sin(a); }
      const tx = bx + L * Math.cos(a) * (when < gone ? 0.5 : 1), ty = by + L * Math.sin(a) * (when < gone ? 0.5 : 1), ux = Math.cos(a), uy = Math.sin(a);
      out.push([[bx, by], [tx, ty]], [[tx - 0.035 * uy + 0.03 * ux, ty + 0.035 * ux + 0.03 * uy], [tx, ty], [tx + 0.035 * uy + 0.03 * ux, ty - 0.035 * ux + 0.03 * uy]]); }
    return out;
  }
  function gfVine(lv, t, e, bass) {                        // a vine growing up the screen, curling tendrils and leaves off it
    const g = Math.min(1, (t % 20) / 14), out = [], S = (f) => [0.25 * Math.sin(f * 7 + 0.5) + 0.06 * Math.sin(f * 17 + t * 0.5), -0.88 + f * 1.7];
    out.push(line(60, (q) => S(((q + 1) / 2) * Math.max(0.02, g))));
    for (let k = 0; k < 9; k++) { const f = 0.08 + k * 0.1; if (f > g) break; const [x, y] = S(f), s = k % 2 ? 1 : -1, grow = Math.min(1, (g - f) * 4);
      if (k % 3 === 2) { const Lf = 0.16 * (0.7 + 0.5 * band(lv, k / 9)) * grow, dx = s * Math.cos(0.5), dy = Math.sin(0.5);
        out.push(line(16, (q) => { const u = (q + 1) * Math.PI, al = (Lf * (1 - Math.cos(u))) / 2, ac = 0.3 * Lf * Math.sin(u); return [x + dx * al - dy * ac, y + dy * al + dx * ac]; })); }
      else { const r = (0.08 + 0.06 * band(lv, k / 9)) * (0.9 + 0.2 * bass); out.push(line(24, (q) => { const u = ((q + 1) / 2) * grow, a = u * 3.2 * Math.PI, rr = r * (1 - u * 0.8); return [x + s * (r - rr * Math.cos(a)), y + rr * Math.sin(a)]; })); } }
    return out;
  }
  function gfCell(lv, t, e, bass) {                        // a cell dividing in two, its chromosomes pulled apart, then back to one again
    const ph = 0.5 - 0.5 * Math.cos(t * 0.35), b = 0.34, a = 0.05 + 0.45 * ph, out = [], wob = (k) => 1 + 0.05 * band(lv, k) + 0.02 * bass;
    if (a < b) out.push(ring(80, (q) => { const th = q * TAU, c2 = Math.cos(2 * th), s2 = Math.sin(2 * th); return Math.sqrt(Math.max(0, a * a * c2 + Math.sqrt(Math.max(0, b ** 4 - a ** 4 * s2 * s2)))) * 1.4 * wob(q); }, 0));
    else { const tm = 0.5 * Math.asin(Math.min(1, (b * b) / (a * a))), R = (th, sg) => { const s2 = Math.sin(2 * th); return Math.sqrt(Math.max(0, a * a * Math.cos(2 * th) + sg * Math.sqrt(Math.max(0, b ** 4 - a ** 4 * s2 * s2)))) * 1.4; };
      for (const sd of [1, -1]) { const p = []; for (let i = 0; i <= 30; i++) { const th = -tm + (2 * tm * i) / 30, r = R(th, 1) * wob(i / 30); p.push([sd * r * Math.cos(th), r * Math.sin(th)]); }
        for (let i = 30; i >= 0; i--) { const th = -tm + (2 * tm * i) / 30, r = R(th, -1) * wob(i / 30); p.push([sd * r * Math.cos(th), r * Math.sin(th)]); }
        p.push(p[0]); out.push(p); } }
    const s = Math.max(0, Math.min(1, (a - 0.18) / 0.25)), pole = (a + 0.12) * 1.4;
    for (let k = 0; k < 4; k++) { const y = (k - 1.5) * 0.06; for (const sd of [-1, 1]) { const cx = sd * (0.015 + s * a * 1.1); out.push([[cx - 0.02, y - 0.02], [cx + 0.02, y + 0.02]]); if (s > 0 && s < 1) out.push([[sd * pole, 0], [cx, y]]); } }
    return out;
  }
  function gfTusi(lv, t, e, bass) {                        // dots each running to and fro along its own line, together a circle rolling round inside a circle
    const ph = gfSpin("tusi", t, 0.8 + 1.8 * e), n = 8, R = 0.6, out = [ring(80, () => R + 0.02, 0), ring(40, () => R / 2, 0, (R / 2) * Math.cos(ph), (R / 2) * Math.sin(ph))];
    for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI, c = Math.cos(a), s = Math.sin(a), d = R * Math.cos(ph - a); out.push([[-R * c, -R * s], [R * c, R * s]], ring(14, () => 0.035 + 0.03 * band(lv, k / n), 0, d * c, d * s)); }
    return out;
  }
  function gfShutter(lv, t, e, bass) {                     // a camera's iris: seven blades closing in with the bass and opening again
    const R = 0.66, n = 7, ra = 0.08 + 0.42 * (1 - Math.min(1, bass * 1.2)) * (0.85 + 0.15 * Math.sin(t * 0.5)), rot = 1.2 * ra + t * 0.05, out = [ring(84, () => R, 0)], v = [];
    for (let k = 0; k <= n; k++) { const a = rot + (k / n) * TAU; v.push([ra * Math.cos(a), ra * Math.sin(a)]); }
    out.push(v);
    for (let k = 0; k < n; k++) { const [x0, y0] = v[k], [x1, y1] = v[k + 1], L = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / L, uy = (y1 - y0) / L, pu = x1 * ux + y1 * uy, sl = -pu + Math.sqrt(Math.max(0, pu * pu - (x1 * x1 + y1 * y1 - R * R))), bw = 0.04 * band(lv, k / n);
      out.push(line(6, (q) => { const f = (q + 1) / 2; return [x1 + ux * sl * f - uy * bw * Math.sin(f * Math.PI), y1 + uy * sl * f + ux * bw * Math.sin(f * Math.PI)]; })); }
    return out;
  }
  function gfBamboo(lv, t, e, bass) {                      // bamboo stalks swaying in the wind, each its band, their joints ringed
    const out = [], W = aspectNow * 0.85, n = 7;
    for (let k = 0; k < n; k++) { const x0 = (((k + 0.5) / n) * 2 - 1) * W, H = 1.3 + 0.35 * ((k * 0.73) % 1), sw = (0.08 + 0.18 * band(lv, k / n)) * Math.sin(t * (0.6 + 0.07 * k) + k) + 0.05 * bass, P = (f) => [x0 + sw * f * f, -1 + f * H];
      out.push(line(20, (q) => P((q + 1) / 2)));
      for (let j = 1; j <= 6; j++) { const f = j / 7, [x, y] = P(f); out.push([[x - 0.035, y], [x + 0.035, y]]);
        if (j % 2 === k % 2 && j > 2) { const d = j % 4 < 2 ? 1 : -1, ang = 0.35 + 0.15 * Math.sin(t + j + k), dx = d * Math.cos(ang), dy = -Math.sin(ang);
          out.push(line(8, (q) => { const u = 1 - Math.abs(q), al = 0.22 * u, wd = 0.035 * Math.sin(u * Math.PI) * (q < 0 ? 1 : -1); return [x + dx * al - dy * wd, y + dy * al + dx * wd]; })); } } }
    return out;
  }
  function gfBubbleChamber(lv, t, e, bass) {               // a bubble chamber: particles bursting from a point, curling round in the magnetic field
    const ev = Math.floor(t / 5), r0 = seeded(ev * 977 + 13), age = Math.min(1, (t % 5) / 1.2), vx = (r0() * 2 - 1) * 0.4, vy = (r0() * 2 - 1) * 0.3, out = [ring(10, () => 0.02 + 0.02 * bass, 0, vx, vy)];
    for (let k = 0; k < 9; k++) { const a0 = r0() * TAU, q = r0() < 0.5 ? -1 : 1, k0 = (k < 2 ? 0.2 : 1.5 + 5 * r0()) * (1 + 0.6 * band(lv, k / 9)), sp = r0(), loss = 0.6 + r0() * 0.8, L = (0.4 + 0.9 * sp) * age, ds = L / 30, p = [[vx, vy]];
      let x = vx, y = vy, h = a0;
      for (let i = 0; i < 30; i++) { h += q * k0 * (1 + loss * i * ds * 3) * ds; x += Math.cos(h) * ds; y += Math.sin(h) * ds; p.push([x, y]); }
      out.push(p); }
    return out;
  }
  function gfSheet(lv, t, e, bass) {                       // sheet music: the loudest notes written onto two staves as they play, scrolling by
    const W = aspectNow * 0.95, gap = 0.09, sp = 0.45, out = [], s = gfSt.sheet || (gfSt.sheet = { t: -1, n: [] });
    if (t < s.t) { s.t = -1; s.n = []; }
    if (t - s.t > 0.4) { s.t = t; let best = 0, at = 0; for (let i = 0; i < 16; i++) { const v = band(lv, i / 16); if (v > best) { best = v; at = i; } } s.n.push([t, at, best]); if (s.n.length > 24) s.n.shift(); }
    for (const y0 of [0.15, -0.55]) for (let j = 0; j < 5; j++) out.push([[-W, y0 + j * gap], [W, y0 + j * gap]]);
    for (let m = 0; m < 8; m++) { const x = W - ((t % 1.6) + m * 1.6) * sp; if (x > -W) for (const y0 of [0.15, -0.55]) out.push([[x, y0], [x, y0 + 4 * gap]]); }
    s.n.forEach(([nt, at, v]) => { const x = W - (t - nt) * sp; if (x < -W || x > W) return; const y = (at < 8 ? -0.55 : 0.15) + ((at % 8) / 7) * 4 * gap;
      out.push(ell(x, y, 0.035, 0.026, 10), [[x + 0.033, y], [x + 0.033, y + 0.18 + 0.12 * v + 0.05 * bass]]); });
    return out;
  }
  function gfAttractor(lv, t, e, bass) {                   // a strange attractor's cloud of points, its shape drifting with the music
    // (its numbers kept while it's up, new ones each time it comes back; the cloud turning and breathing instead, 2026-12-21,
    // the user's "get rid of stuttery movements": its numbers drifting a little every frame sent every point somewhere else)
    const st = gfSt.attr || (gfSt.attr = { seen: -1e9, p: null });
    if (!st.p || t - st.seen > 12 || t < st.seen) { const q = Math.random; st.p = [1.4 + 0.3 * (q() * 2 - 1), -2.3 + 0.2 * (q() * 2 - 1), 2.4 + 0.2 * (q() * 2 - 1), -2.1 + 0.2 * (q() * 2 - 1)]; }
    st.seen = t;
    const [a, b, c, d] = st.p, out = [], S = Math.min(1.3, aspectNow * 0.75) * (1 + 0.06 * bass), ca = Math.cos(t * 0.06), sa = Math.sin(t * 0.06);
    let x = 0.1, y = 0.1;
    for (let i = 0; i < 280; i++) { const nx = Math.sin(a * y) - Math.cos(b * x), ny = Math.sin(c * x) - Math.cos(d * y); x = nx; y = ny; if (i >= 30) out.push(dotAt((x * ca - y * sa) * 0.38 * S, (x * sa + y * ca) * 0.38, 0.004 + 0.008 * band(lv, (i % 64) / 64))); }
    return out;
  }
  function gfBifurcation(lv, t, e, bass) {                 // the logistic map's bifurcations: order splitting in two, and two, into chaos, panning along
    const W = aspectNow * 0.95, lo = 2.9 + 0.5 * (0.5 - 0.5 * Math.cos(t * 0.06)), hi = lo + 0.6, out = [[[-W, -0.85], [W, -0.85]]];
    for (let i = 0; i < 56; i++) { const r = lo + ((hi - lo) * i) / 55; let x = 0.5; for (let k = 0; k < 50; k++) x = r * x * (1 - x);
      for (let k = 0; k < 4; k++) { x = r * x * (1 - x); out.push(dotAt(((i / 55) * 2 - 1) * W, (x * 2 - 1) * 0.8 * (0.95 + 0.05 * bass), 0.005 + 0.01 * band(lv, i / 55))); } }
    return out;
  }
  function gfLife(lv, t, e, bass) {                        // the game of life on a small board, sown again with the beat
    const nx = 18, ny = 11, s = gfSt.life || (gfSt.life = { t: -1, g: null, gen: 0 });
    if (!s.g || t < s.t - 1) { const r0 = seeded(Math.floor(t) + 1); s.g = Array.from({ length: nx * ny }, () => (r0() < 0.3 ? 1 : 0)); s.t = t; s.gen = 0; }
    if (t - s.t > 0.18) { s.t = t; const g = s.g, n = g.slice(); let alive = 0;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { let c = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (di || dj) c += g[((j + dj + ny) % ny) * nx + ((i + di + nx) % nx)];
        const v = g[j * nx + i] ? (c === 2 || c === 3 ? 1 : 0) : c === 3 ? 1 : 0; n[j * nx + i] = v; alive += v; }
      if (bass > 0.6 || alive < 20 || ++s.gen > 150) { const r0 = seeded(Math.floor(t * 10)), ci = Math.floor(r0() * nx), cj = Math.floor(r0() * ny); for (let k = 0; k < 10; k++) n[((cj + Math.floor(r0() * 4)) % ny) * nx + ((ci + Math.floor(r0() * 4)) % nx)] = 1; if (s.gen > 150) s.gen = 0; }
      s.g = n; }
    const W = aspectNow * 0.95, cw = Math.min((2 * W) / nx, 1.9 / ny), out = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (s.g[j * nx + i]) { const x = (i - nx / 2 + 0.5) * cw, y = (j - ny / 2 + 0.5) * cw, h = cw * (0.25 + 0.2 * band(lv, i / nx)); out.push([[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h], [x - h, y - h]]); }
    return out;
  }
  function gfMystify(lv, t, e, bass) {                     // two four-sided shapes bouncing off the screen's edges, echoes trailing behind them
    const W = aspectNow * 0.95, H = 0.92, s = gfSt.mys || (gfSt.mys = { t, p: null, hist: [] }), d = t - s.t; s.t = t;
    if (!s.p) { const r0 = seeded(77); s.p = Array.from({ length: 8 }, () => [(r0() * 2 - 1) * W * 0.8, (r0() * 2 - 1) * H * 0.8, (r0() - 0.5) * 1.4, (r0() - 0.5) * 1.4]); }
    if (d < 0) s.hist = [];
    if (d > 0 && d < 0.5) { const sp = 0.6 + 1.2 * e + 0.4 * bass; for (const p of s.p) { p[0] += p[2] * d * sp; p[1] += p[3] * d * sp; if (Math.abs(p[0]) > W) { p[0] = Math.sign(p[0]) * W; p[2] = -p[2]; } if (Math.abs(p[1]) > H) { p[1] = Math.sign(p[1]) * H; p[3] = -p[3]; } }
      if (!s.hist.length || t - s.hist[0][0] > 0.09) { s.hist.unshift([t, s.p.map((p) => [p[0], p[1]])]); s.hist.length = Math.min(s.hist.length, 6); } }
    const out = [];
    [s.p.map((p) => [p[0], p[1]])].concat(s.hist.slice(1).map((h) => h[1])).forEach((f) => { for (let k = 0; k < 2; k++) { const q = f.slice(k * 4, k * 4 + 4); out.push(q.concat([q[0]])); } });
    return out;
  }
  function gfMaypole(lv, t, e, bass) {                     // a maypole, its ribbons swinging round it, in and out, with the music
    const top = 0.75, out = [[[0, -0.8], [0, top]], ring(10, () => 0.03, 0, 0, top + 0.03), ell(0, -0.8, 0.85, 0.15, 40)], n = 10, ph = gfSpin("maypole", t, 0.5 + 0.8 * e);
    for (let k = 0; k < n; k++) { const dir = k % 2 ? 1 : -1, a = dir * ph + (k / n) * TAU, rr = 0.75 * (0.75 + 0.25 * Math.sin(ph * 3 + (k % 2) * Math.PI)) * (0.9 + 0.15 * band(lv, k / n)), ex = rr * Math.cos(a), ey = -0.8 + 0.15 * Math.sin(a) * (rr / 0.85), sag = 0.05 + 0.04 * bass;
      out.push(line(12, (q) => { const f = (q + 1) / 2; return [ex * f, top + (ey - top) * f - sag * Math.sin(f * Math.PI)]; })); }
    return out;
  }
  function gfAnemometer(lv, t, e, bass) {                  // an anemometer's cups spinning round, faster with the music
    const ph = gfSpin("anemo", t, 1 + 6 * e), hy = 0.2, out = [[[0, -0.85], [0, hy]], [[-0.15, -0.85], [0.15, -0.85]], ring(10, () => 0.03, 0, 0, hy)];
    for (let k = 0; k < 3; k++) { const a = ph + (k / 3) * TAU, x = 0.5 * Math.cos(a), y = hy + 0.12 * Math.sin(a), r = 0.09 + 0.03 * band(lv, k / 3), w = r * (0.35 + 0.65 * Math.abs(Math.sin(a)));
      out.push([[0, hy], [x, y]], ell(x, y, w, r * 0.8, 16), [[x, y - r * 0.8], [x, y + r * 0.8]]); }
    return out;
  }
  function gfPhasor(lv, t, e, bass) {                      // phasors: an arm turning in a circle, a second riding on it, their height drawn out as a wave
    const W = aspectNow * 0.95, cx = -W + 0.45, w = 1.4, A = 0.22 + 0.15 * bass, B = 0.04 + 0.12 * band(lv, 0.7), out = [ring(60, () => A, 0, cx, 0)];
    const p = (tt) => [A * Math.cos(w * tt) + B * Math.cos(3 * w * tt), A * Math.sin(w * tt) + B * Math.sin(3 * w * tt)], x1 = A * Math.cos(w * t), y1 = A * Math.sin(w * t), [x2, y2] = p(t), x0 = cx + A + 0.25;
    out.push([[cx, 0], [cx + x1, y1], [cx + x2, y2]], ring(24, () => B, 0, cx + x1, y1), [[cx + x2, y2], [x0, y2]], [[x0, -0.5], [x0, 0.5]], [[x0, 0], [W, 0]]);
    out.push(line(110, (q) => { const f = (q + 1) / 2, x = x0 + f * (W - x0); return [x, p(t - (f * (W - x0)) / 0.35)[1]]; }));
    return out;
  }
  function gfSprings(lv, t, e, bass) {                     // weights bouncing on springs, each its band
    const out = [], n = 8, W = Math.min(1.4, aspectNow * 0.8), top = 0.75;
    out.push([[-W - 0.1, top], [W + 0.1, top]]);
    for (let k = 0; k < n; k++) { const x = ((k / (n - 1)) * 2 - 1) * W, L = 0.65 + (0.08 + 0.2 * band(lv, k / n)) * Math.sin(t * (2.2 + 0.35 * k) + k), sp = [[x, top]];
      for (let i = 1; i < 20; i++) sp.push([x + (i % 2 ? 0.05 : -0.05), top - (i / 20) * L]);
      sp.push([x, top - L]); out.push(sp, [[x - 0.07, top - L], [x + 0.07, top - L], [x + 0.07, top - L - 0.12], [x - 0.07, top - L - 0.12], [x - 0.07, top - L]]); }
    return out;
  }
  function gfRope(lv, t, e, bass) {                        // a skipping rope turning over and over, slapping the ground each time round
    const ph = gfSpin("rope", t, 3 + 3 * e), W = Math.min(0.85, aspectNow * 0.5), hy = -0.05, A = 0.7 + 0.08 * bass, F = -0.75, c = Math.cos(ph), s = Math.sin(ph);
    const out = [[[-W - 0.3, F], [W + 0.3, F]], [[-W, hy], [-W - 0.04, hy - 0.16]], [[W, hy], [W + 0.04, hy - 0.16]]];
    out.push(line(40, (q) => { const sag = Math.cos((q * Math.PI) / 2); return [q * W * (1 + 0.06 * s * sag), Math.max(F, hy - A * sag * c + 0.18 * A * sag * s)]; }));
    if (c > 0.9) for (let k = 0; k < 6; k++) { const x = (k / 5 - 0.5) * 0.5, L = 0.04 + 0.08 * band(lv, k / 6); out.push([[x, F], [x * 1.3, F + L]]); }
    return out;
  }
  function gfKoch(lv, t, e, bass) {                        // Koch curves: each line's middle third pushed out into a point, four times over, each level its band
    const out = [], W = Math.min(1.5, aspectNow * 0.88);
    for (const [y0, sg] of [[0.18, 1], [-0.18, -1]]) {
      let pts = [[-W, y0], [W, y0]];
      for (let l = 0; l < 4; l++) { const ht = Math.tan((Math.PI / 3) * (0.35 + 0.65 * band(lv, l / 4 + (sg > 0 ? 0 : 0.12))) * (0.9 + 0.1 * Math.sin(t * 0.7 + l))) * 0.5 * sg, np = [pts[0]];
        for (let i = 1; i < pts.length; i++) { const [ax, ay] = pts[i - 1], [bx, by] = pts[i], dx = (bx - ax) / 3, dy = (by - ay) / 3, mx = (ax + bx) / 2, my = (ay + by) / 2;
          np.push([ax + dx, ay + dy], [mx - dy * ht, my + dx * ht], [ax + 2 * dx, ay + 2 * dy], [bx, by]); }
        pts = np; }
      out.push(pts.map(([x, y]) => [x, y + 0.03 * bass * sg])); }
    return out;
  }
  function gfStarTiles(lv, t, e, bass) {                   // eight-pointed stars tiled across the screen, crosses between them, each star its band
    const out = [], s = 0.7, W = aspectNow + 0.2, nx = Math.ceil(W / s) + 1;
    for (let i = -nx; i <= nx; i++) for (let j = -2; j <= 2; j++) { const x = i * s + (j % 2 ? s / 2 : 0), y = j * s * 0.75; if (Math.abs(x) > W) continue; const k = Math.abs(i * 3 + j * 5) % 16, R = s * 0.4 * (0.8 + 0.3 * band(lv, k / 16)) + 0.02 * bass, a = t * 0.2 * ((i + j) % 2 ? 1 : -1);
      out.push(ring(16, (q) => (Math.round(q * 16) % 2 ? R * 0.77 : R), a, x, y)); }
    return out;
  }
  const GF_KEY = [[0, 0], [0, 4], [4, 4], [4, 1], [2, 1], [2, 2], [3, 2], [3, 3], [1, 3], [1, 0]];
  function gfGreekKey(lv, t, e, bass) {                    // Greek key borders running across the screen, each strip its own way and band
    const W = aspectNow * 1.05, out = [], u = 0.06, step = 5 * u;
    [0.62, 0, -0.62].forEach((y0, r) => { const v = u * (0.8 + 0.4 * band(lv, r / 3 + 0.1)) + 0.01 * bass, off = ((gfSpin("key" + r, t, (r % 2 ? -1 : 1) * (0.1 + 0.15 * e)) % step) + step) % step, p = [];
      for (let x = -W - step + off; x < W + step; x += step) for (const [kx, ky] of GF_KEY) p.push([x + kx * u, y0 - 2 * v + ky * v]);
      out.push(p); });
    return out;
  }
  const GF_DIGITS = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f];
  function gfFlipBoard(lv, t, e, bass) {                   // a split-flap board, its flaps flipping over to new numbers as the music changes
    const out = [], cols = 8, rows = 3, fw = Math.min(0.3, (aspectNow * 1.7) / cols), fh = 0.4, x0 = (-cols * fw) / 2, y0 = (-rows * (fh + 0.08)) / 2;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const x = x0 + c * fw + 0.015, y = y0 + r * (fh + 0.08), w = fw - 0.03, k = r * cols + c, ph = gfSpin("flap" + k, t, 0.15 + 0.6 * band(lv, c / cols)) + ((k * 0.37) % 1), f = ph % 1, m = GF_DIGITS[(Math.floor(ph) * 7 + k * 3) % 10], my = y + fh / 2;
      out.push([[x, y], [x + w, y], [x + w, y + fh], [x, y + fh], [x, y]]);
      const X0 = x + w * 0.25, X1 = x + w * 0.75, Y0 = y + fh * 0.15, Y1 = y + fh * 0.85, seg = [[[X0, Y1], [X1, Y1]], [[X1, Y1], [X1, my]], [[X1, my], [X1, Y0]], [[X0, Y0], [X1, Y0]], [[X0, Y0], [X0, my]], [[X0, my], [X0, Y1]], [[X0, my], [X1, my]]];
      for (let i = 0; i < 7; i++) if (m & (1 << i)) out.push(seg[i]);
      if (f > 0.85) { const h = Math.cos(((f - 0.85) / 0.15) * Math.PI) * (fh / 2); out.push([[x, my], [x + w, my], [x + w, my + h], [x, my + h], [x, my]]); } }
    return out;
  }
  function gfGalton(lv, t, e, bass) {                      // a Galton board: balls dropping through rows of pegs, piling up into a bell curve
    const rows = 9, dx = 0.1, dy = 0.09, top = 0.7, out = [], bins = new Array(rows + 1).fill(0), per = 0.25, tt = t % 40, n = Math.floor(tt / per), fall = rows * 0.18, bot = top - rows * dy - 0.05;
    for (let r = 0; r < rows; r++) for (let i = 0; i <= r; i++) out.push(dotAt((i - r / 2) * dx, top - r * dy, 0.008 + 0.006 * band(lv, r / rows)));
    for (let m = 0; m <= n; m++) { const tau = tt - m * per, r0 = seeded(m * 37 + Math.floor(t / 40) * 7919 + 1), path = [];
      let k = 0; for (let r = 0; r < rows; r++) { path.push(k); if (r0() < 0.5) k++; }
      if (tau >= fall) { bins[k]++; continue; }
      const fr = tau / 0.18, r = Math.floor(fr), u = fr - r, k0 = path[r], k1 = r + 1 < rows ? path[r + 1] : k, x = ((k0 - r / 2) * (1 - u) + (k1 - (r + 1) / 2) * u) * dx, y = top - (r + u) * dy + 0.03 * Math.sin(u * Math.PI);
      out.push(ring(8, () => 0.018 + 0.01 * bass, 0, x, y + 0.025)); }
    for (let k = 0; k <= rows + 1; k++) { const x = (k - rows / 2 - 0.5) * dx; out.push([[x, bot], [x, -0.85]]); }
    for (let k = 0; k <= rows; k++) { const x = (k - rows / 2) * dx, h = Math.min(0.75, bins[k] * 0.014); if (h > 0) out.push([[x - dx * 0.4, -0.85], [x - dx * 0.4, -0.85 + h], [x + dx * 0.4, -0.85 + h], [x + dx * 0.4, -0.85]]); }
    return out;
  }
  const GF_NET = (() => { const r0 = seeded(1357), v = Array.from({ length: 18 }, () => [r0() * 2 - 1, (r0() * 2 - 1) * 0.85, r0() * TAU]), ed = [];
    v.forEach((p, i) => { const d = v.map((q, j) => [Math.hypot(p[0] - q[0], p[1] - q[1]), j]).sort((a, b) => a[0] - b[0]); for (let k = 1; k <= 2; k++) { const j = d[k][1]; if (!ed.some(([a, b]) => (a === i && b === j) || (a === j && b === i))) ed.push([i, j]); } });
    return { v, e: ed }; })();
  function gfNetwork(lv, t, e, bass) {                     // a network: nodes joined to their neighbours, jostling, signals running along the links
    const W = aspectNow * 0.85, p = GF_NET.v.map(([x, y, ph]) => [x * W + 0.05 * Math.sin(t * 0.7 + ph), y + 0.05 * Math.cos(t * 0.6 + ph * 1.3)]), out = [];
    GF_NET.e.forEach(([a, b], k) => { out.push([p[a], p[b]]); if (k % 2) return; const f = (t * (0.3 + 0.5 * band(lv, k / GF_NET.e.length)) + k * 0.29) % 1; out.push(ring(6, () => 0.012 + 0.012 * bass, 0, p[a][0] + (p[b][0] - p[a][0]) * f, p[a][1] + (p[b][1] - p[a][1]) * f)); });
    p.forEach(([x, y], i) => out.push(ring(10, () => 0.025 + 0.03 * band(lv, i / 18), 0, x, y)));
    return out;
  }
  function gfLilyPads(lv, t, e, bass) {                    // lily pads drifting on a pond, ripples spreading from them with the music
    const out = [], W = aspectNow * 0.9;
    for (let k = 0; k < 7; k++) { const x = (((k * 0.618 + t * 0.012) % 1) * 2 - 1) * W, y = (((k * 0.37) % 1) * 2 - 1) * 0.7 + 0.04 * Math.sin(t * 0.3 + k), r = 0.1 + 0.05 * ((k * 0.53) % 1), a = t * 0.05 * (k % 2 ? 1 : -1) + k, nt = 0.35;
      out.push(line(22, (q) => { const b = a + nt / 2 + ((q + 1) / 2) * (TAU - nt); return [x + r * Math.cos(b), y + r * 0.6 * Math.sin(b)]; }).concat([[x, y], [x + r * Math.cos(a + nt / 2), y + r * 0.6 * Math.sin(a + nt / 2)]]));
      const rr = r * (1.1 + 1.2 * ((t * 0.4 + k * 0.3) % 1)); if (band(lv, k / 7) > 0.25) out.push(ell(x, y, rr, rr * 0.6, 20));
      if (k % 3 === 0) out.push(star(x, y + 0.01, 0.04 + 0.02 * bass, t * 0.3, 6, 0.45)); }
    return out;
  }
  function gfScissors(lv, t, e, bass) {                    // scissors snipping with the beat
    const op = 0.08 + 0.4 * Math.max(bass, 0.5 + 0.5 * Math.sin(t * 2.2)), rot = 0.25 * Math.sin(t * 0.3), out = [ring(10, () => 0.025, 0)];
    for (const s of [-1, 1]) { const a = rot + (s * op) / 2, hr = 0.12 + 0.02 * band(lv, s > 0 ? 0.2 : 0.7);
      out.push(rot2([[0, 0], [0.72, 0.035 * s], [0.76, 0], [0.55, -0.05 * s], [0.05, -0.06 * s], [0, 0]], a, 0, 0), rot2([[0, 0], [-0.22, 0.05 * s]], a, 0, 0), rot2(ring(20, () => hr, 0, -0.22 - hr, 0.05 * s + 0.04 * s), a, 0, 0)); }
    return out;
  }
  function gfConveyor(lv, t, e, bass) {                    // a conveyor belt carrying boxes along, each box as big as its band
    const W = Math.min(1.5, aspectNow * 0.88), y = -0.3, r = 0.09, ph = gfSpin("belt", t, 0.25 + 0.4 * e), out = [];
    out.push([[-W, y + r], [W, y + r]], [[-W, y - r], [W, y - r]], line(10, (q) => [W + r * Math.cos((q * Math.PI) / 2), y + r * Math.sin((q * Math.PI) / 2)]), line(10, (q) => [-W - r * Math.cos((q * Math.PI) / 2), y + r * Math.sin((q * Math.PI) / 2)]));
    for (let k = 0; k < 7; k++) { const x = -W + (k / 6) * 2 * W, a = -ph / r; out.push(ring(12, () => r * 0.8, a, x, y), [[x, y], [x + r * 0.8 * Math.cos(a), y + r * 0.8 * Math.sin(a)]]); }
    for (let k = 0; k < 6; k++) { const x = -W + ((ph + (k / 6) * 2 * W) % (2 * W)), s = 0.07 + 0.1 * band(lv, k / 6) + 0.02 * bass;
      out.push([[x - s, y + r], [x + s, y + r], [x + s, y + r + 2 * s], [x - s, y + r + 2 * s], [x - s, y + r]], [[x - s, y + r + 2 * s], [x, y + r + 2.4 * s], [x + s, y + r + 2 * s]]); }
    return out;
  }
  function gfBlocks(lv, t, e, bass) {                      // a tower of wooden blocks wobbling, one block easing out and back in
    const out = [], n = 13, bh = 0.11, bw = 0.42, base = -0.8, pull = 2 * (Math.floor(t / 6) % 5) + 2, f = Math.sin(((t % 6) / 6) * Math.PI) * 0.3;
    for (let r = 0; r < n; r++) { const y = base + r * bh, sh = (0.02 + 0.06 * bass) * Math.sin(t * 2.3) * (r / n) ** 2 + 0.01 * band(lv, r / n) * Math.sin(t * 7 + r), box = (x0, x1) => [[x0 + sh, y], [x1 + sh, y], [x1 + sh, y + bh], [x0 + sh, y + bh], [x0 + sh, y]];
      if (r % 2) out.push(box(-bw / 2, bw / 2), [[-bw / 6 + sh, y + bh * 0.2], [-bw / 6 + sh, y + bh * 0.8]], [[bw / 6 + sh, y + bh * 0.2], [bw / 6 + sh, y + bh * 0.8]]);
      else for (let i = 0; i < 3; i++) { const o = r === pull && i === 1 ? f : 0; out.push(box(-bw / 2 + (i * bw) / 3 + o, -bw / 2 + ((i + 1) * bw) / 3 + o)); } }
    out.push([[-0.5, base], [0.5, base]]);
    return out;
  }
  function gfKite(lv, t, e, bass) {                        // a kite riding the wind, its tail of bows waving
    const kx = 0.25 + 0.2 * Math.sin(t * 0.31), ky = 0.35 + 0.15 * Math.sin(t * 0.47), a = 0.25 * Math.sin(t * 0.9) + 0.2 * (bass - 0.3), K = (P) => rot2(P, a, kx, ky), out = [];
    out.push(K([[0, 0.22], [0.14, 0.04], [0, -0.3], [-0.14, 0.04], [0, 0.22]]), K([[0, 0.22], [0, -0.3]]), K([[-0.14, 0.04], [0.14, 0.04]]));
    const [sx, sy] = K([[0, 0]])[0], ex = -aspectNow * 0.9, ey = -0.95;
    out.push(line(20, (q) => { const f = (q + 1) / 2; return [sx + (ex - sx) * f, sy + (ey - sy) * f - 0.12 * Math.sin(f * Math.PI)]; }));
    const [bx, by] = K([[0, -0.3]])[0], tail = (f) => [bx - 0.1 * f + 0.06 * Math.sin(f * 10 - t * 5) * (0.4 + band(lv, f)), by - 0.6 * f];
    out.push(line(24, (q) => tail((q + 1) / 2)));
    for (let k = 1; k <= 5; k++) { const [x, y] = tail(k / 5.5); out.push([[x - 0.03, y + 0.015], [x + 0.03, y - 0.015], [x + 0.03, y + 0.015], [x - 0.03, y - 0.015], [x - 0.03, y + 0.015]]); }
    return out;
  }
  function gfPulleys(lv, t, e, bass) {                     // pulleys: ropes over wheels, a weight on each end, see-sawing with the music
    const W = Math.min(1, aspectNow * 0.6), out = [[[-W, 0.85], [W, 0.85]]];
    for (let k = 0; k < 3; k++) { const x = (k - 1) * 0.6, R = 0.09, cy = 0.65, h = 0.25 + 0.4 * band(lv, k / 3 + 0.1) + 0.05 * Math.sin(t * 1.5 + k) + 0.05 * bass, h2 = 0.95 - h, a = -h / R;
      out.push([[x, 0.85], [x, cy]], ring(20, () => R, a, x, cy), [[x, cy], [x + R * Math.cos(a), cy + R * Math.sin(a)]], [[x - R, cy], [x - R, cy - h]], [[x + R, cy], [x + R, cy - h2]]);
      out.push([[x - R - 0.08, cy - h], [x - R + 0.08, cy - h], [x - R + 0.06, cy - h - 0.14], [x - R - 0.06, cy - h - 0.14], [x - R - 0.08, cy - h]], ring(12, () => 0.05, 0, x + R, cy - h2 - 0.05)); }
    return out.map((p) => p.map(([x, y]) => [x, y - 0.3]));
  }
  function gfPumpJack(lv, t, e, bass) {                    // an oil pump jack nodding, its crank turning faster with the music
    const ph = gfSpin("pump", t, 1 + 2.5 * e), P = [0, 0.25], cr = [0.5, -0.45], R = 0.17, pin = [cr[0] + R * Math.cos(ph), cr[1] + R * Math.sin(ph)], Lt = 0.5, Lh = 0.6;
    const th = Math.asin(Math.max(-0.9, Math.min(0.9, ((pin[1] - cr[1]) / Lt) * 0.9))), c = Math.cos(th), s = Math.sin(th), tail = [P[0] + Lt * c, P[1] + Lt * s], head = [P[0] - Lh * c, P[1] - Lh * s];
    const out = [[[-1, -0.75], [0.85, -0.75]], [[-0.12, -0.75], P, [0.12, -0.75]], [tail, head], [tail, pin], ring(24, () => R, 0, cr[0], cr[1]), [[cr[0], cr[1]], pin], [[cr[0] - 0.08, -0.75], [cr[0], cr[1]], [cr[0] + 0.08, -0.75]]];
    out.push(line(10, (q) => { const b = th + Math.PI + q * 0.8; return [head[0] + 0.16 * Math.cos(b) + 0.16 * c, head[1] + 0.16 * Math.sin(b) + 0.16 * s]; }));
    const rx = head[0] - 0.16 + 0.16 * c, ry = head[1] - 0.16 * Math.sin(0.8) + 0.16 * s;
    out.push([[rx, ry], [rx, -0.65]], [[rx - 0.06, -0.75], [rx + 0.06, -0.75], [rx + 0.06, -0.65], [rx - 0.06, -0.65], [rx - 0.06, -0.75]], ring(14, () => 0.06 + 0.04 * band(lv, 0.15), ph, pin[0], pin[1]));
    return out;
  }
  function gfInkBlot(lv, t, e, bass) {                     // an ink blot folded in half: both sides the same, shifting shape with the music
    const out = [];
    [[0.28, 0.25, 0.2], [0.35, -0.15, 0.24], [0.15, -0.5, 0.13]].forEach(([bx, by, br], k) => { const pts = line(48, (q) => { const a = (q + 1) * Math.PI, r = br * (1 + 0.25 * Math.sin(3 * a + t * 0.3 + k) + 0.15 * Math.sin(5 * a - t * 0.4 + 2 * k) + 0.2 * band(lv, ((Math.abs(q) + k) / 3) % 1)); return [bx + r * Math.cos(a), by + r * Math.sin(a) * 1.2]; });
      out.push(pts, pts.map(([x, y]) => [-x, y])); });
    for (let k = 0; k < 4; k++) { const x = 0.55 + 0.15 * Math.sin(k * 2.3), y = 0.5 - k * 0.35, r = 0.02 + 0.03 * band(lv, k / 4) + 0.01 * bass; out.push(ring(10, () => r, 0, x, y), ring(10, () => r, 0, -x, y)); }
    return out;
  }
  function gfScales(lv, t, e, bass) {                      // balance scales, tipped down by the bass on one side and the treble on the other
    let lo = 0, hi = 0; for (let i = 0; i < 10; i++) { lo += band(lv, i / 40); hi += band(lv, 0.6 + i / 30); }
    const tilt = Math.max(-0.4, Math.min(0.4, ((lo - hi) / 10) * 0.9)), L = 0.6, c = Math.cos(tilt), s = Math.sin(tilt), out = [[[0, -0.8], [0, 0.5]], [[-0.25, -0.8], [0.25, -0.8]], [[-L * c, 0.5 - L * s], [L * c, 0.5 + L * s]], [[0, 0.5], [-0.22 * s, 0.5 + 0.22 * c]], ring(10, () => 0.025, 0, 0, 0.5)];
    [[-L * c, 0.5 - L * s, lo], [L * c, 0.5 + L * s, hi]].forEach(([ex, ey, v]) => { const py = ey - 0.35;
      out.push([[ex - 0.17, py], [ex, ey], [ex + 0.17, py]], line(12, (q) => [ex + 0.17 * q, py - 0.06 * (1 - q * q)]));
      for (let k = 0; k < Math.round((v / 10) * 4); k++) out.push(ring(8, () => 0.025, 0, ex + (k - 1.5) * 0.06, py - 0.02)); });
    return out;
  }
  function gfStringFigure(lv, t, e, bass) {                // a string figure (a cat's cradle): string crossing between two rows of pegs, changing pattern
    const out = [], n = 5, W = 0.6, top = 0.45, bot = -0.45, k = Math.floor(t / 4), u = Math.min(1, (t % 4) / 1.2), ease = u * u * (3 - 2 * u), X = (i) => ((i / (n - 1)) * 2 - 1) * W;
    const perm = (m) => { const r0 = seeded(m * 71 + 5), p = [0, 1, 2, 3, 4]; for (let i = 4; i > 0; i--) { const j = Math.floor(r0() * (i + 1)), x = p[i]; p[i] = p[j]; p[j] = x; } return p; };
    for (let i = 0; i < n; i++) out.push(ring(10, () => 0.03, 0, X(i), top), ring(10, () => 0.03, 0, X(i), bot));
    for (let f = 0; f < 2; f++) { const A = perm(k * 2 + f - 2), B = perm(k * 2 + f);
      for (let i = 0; i < n; i++) { const bx = X(A[i]) + (X(B[i]) - X(A[i])) * ease, v = (0.05 * band(lv, (i + f * 5) / 10) + 0.02 * bass) * Math.sin(t * 9 + i + f), mx = (X(i) + bx) / 2;
        out.push(f ? [[X(i), bot], [mx + v, 0], [bx, top]] : [[X(i), top], [mx + v, 0], [bx, bot]]); } }
    return out;
  }
  function gfSprinkler(lv, t, e, bass) {                   // a lawn sprinkler from above: its arms spinning, water spiralling off them
    const om = 2 + 3 * e, ph = gfSpin("sprk", t, om), out = [ring(14, () => 0.05, 0), ring(72, () => 0.82 + 0.04 * bass, 0)], L = 0.18;
    for (let k = 0; k < 3; k++) { const tipAt = (b) => [L * Math.cos(b) - 0.05 * Math.sin(b), L * Math.sin(b) + 0.05 * Math.cos(b)], a = ph + (k / 3) * TAU, v = 0.45 + 0.4 * band(lv, k / 3), p = [];
      out.push([[0, 0], [L * Math.cos(a), L * Math.sin(a)], tipAt(a)]);
      for (let i = 0; i <= 18; i++) { const tau = i * 0.06, b = a - om * tau, [x, y] = tipAt(b); p.push([x + v * tau * Math.cos(b + 0.4), y + v * tau * Math.sin(b + 0.4)]); }
      out.push(p); }
    return out;
  }
  function gfWaterJets(lv, t, e, bass) {                   // a musical fountain: jets of water leaping as high as their band
    const W = Math.min(1.5, aspectNow * 0.85), base = -0.65, out = [[[-W - 0.1, base], [W + 0.1, base]], [[-W - 0.1, base - 0.12], [W + 0.1, base - 0.12]]];
    for (let k = 0; k < 12; k++) { const x0 = ((k / 11) * 2 - 1) * W, H = 0.1 + 1.2 * band(lv, Math.abs((k / 11) * 2 - 1)) + 0.1 * bass, D = (k % 2 ? 1 : -1) * (0.16 + 0.2 * Math.sin(t * 0.4 + k * 0.5));
      out.push(line(14, (q) => { const f = (q + 1) / 2; return [x0 + D * f, base + 4 * H * f * (1 - f)]; })); }
    return out;
  }
  function gfMusicBox(lv, t, e, bass) {                    // a music box: the pinned drum turning, its pins plucking the comb's teeth
    const out = [], n = 15, W = 0.6, ph = gfSpin("mbox", t, 0.4 + 0.5 * e), cy = -0.25, R = 0.2, r0 = seeded(31), pins = Array.from({ length: 36 }, () => [Math.floor(r0() * n), r0() * TAU]);
    out.push([[-W - 0.05, cy + R], [W + 0.05, cy + R], [W + 0.05, cy - R], [-W - 0.05, cy - R], [-W - 0.05, cy + R]], [[-W - 0.05, cy + R + 0.6], [W + 0.05, cy + R + 0.6], [W + 0.05, cy + R + 0.52], [-W - 0.05, cy + R + 0.52], [-W - 0.05, cy + R + 0.6]]);
    const amp = new Array(n).fill(0);
    for (const [i, a] of pins) { const b = ph + a, x = -W + (i + 0.5) * ((2 * W) / n); if (Math.cos(b) > 0) out.push(dotAt(x, cy + R * Math.sin(b), 0.008 + 0.008 * band(lv, i / n))); const past = ((b - Math.PI / 2) % TAU + TAU) % TAU; amp[i] = Math.max(amp[i], Math.exp(-past * 3)); }
    for (let i = 0; i < n; i++) { const x = -W + (i + 0.5) * ((2 * W) / n), L = 0.5 - 0.016 * i, j = amp[i] * 0.03 * Math.sin(t * 40 + i); out.push([[x, cy + R + 0.52], [x + j, cy + R + 0.52 - L + 0.02]]); }
    return out;
  }
  function gfConics(lv, t, e, bass) {                      // a double cone cut by a tilting plane: circle, ellipse, parabola and hyperbola in turn
    const P = gfView(0.35, t * 0.2, 0, 0.42), k = 0.75, H = 1.1, m = 1.6 * (0.5 - 0.5 * Math.cos(t * 0.25)), h0 = 0.35 + 0.1 * bass, out = [];
    for (const y of [-H, H]) out.push(line(40, (q) => P(k * H * (1 + 0.04 * band(lv, Math.abs(q))) * Math.cos(q * Math.PI), y, k * H * Math.sin(q * Math.PI))));
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; out.push([P(k * H * Math.cos(a), H, k * H * Math.sin(a)), P(-k * H * Math.cos(a), -H, -k * H * Math.sin(a))]); }
    const x0 = m > 0.01 ? Math.max(-1.1, (-H - 0.2 - h0) / m) : -1.1, x1 = m > 0.01 ? Math.min(1.1, (H + 0.2 - h0) / m) : 1.1;
    out.push([[x0, -1.1], [x1, -1.1], [x1, 1.1], [x0, 1.1], [x0, -1.1]].map(([x, z]) => P(x, h0 + m * x, z)));
    for (const up of [1, -1]) { let seg = [];
      for (let i = 0; i <= 72; i++) { const ph = (i / 72) * TAU, den = 1 - up * (m / k) * Math.cos(ph), y = h0 / den, ok = den !== 0 && up * y > 0 && Math.abs(y) <= H;
        if (ok) { const r = k * Math.abs(y); seg.push(P(r * Math.cos(ph), y, r * Math.sin(ph))); } else { if (seg.length > 1) out.push(seg); seg = []; } }
      if (seg.length > 1) out.push(seg); }
    return out;
  }
  function gfBezier(lv, t, e, bass) {                      // a Bezier curve being built: its four control points wandering, the lines between them sliding to the point that draws it
    const C = [0, 1, 2, 3].map((k) => [0.75 * Math.sin(t * (0.21 + 0.07 * k) + k * 1.7) * Math.min(1.4, aspectNow * 0.8) * (0.8 + 0.3 * band(lv, k / 4)), 0.65 * Math.cos(t * (0.17 + 0.05 * k) + k * 2.3)]);
    const L = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u], u = 0.5 - 0.5 * Math.cos(t * 0.9);
    const B = (u) => { const p = [L(C[0], C[1], u), L(C[1], C[2], u), L(C[2], C[3], u)], q = [L(p[0], p[1], u), L(p[1], p[2], u)]; return [p, q, L(q[0], q[1], u)]; };
    const [p, q, r] = B(u), out = [C, p, q, line(60, (x) => B((x + 1) / 2)[2])];
    C.forEach(([x, y]) => out.push(ring(10, () => 0.025 + 0.01 * bass, 0, x, y)));
    out.push(ring(12, () => 0.035, 0, r[0], r[1]));
    return out;
  }
  function gfScallops(lv, t, e, bass) {                    // scalloped waves, row over row, the pattern rising slowly
    const out = [], s = 0.6, W = aspectNow * 1.05, off = (t * 0.05) % s;
    for (let r = -2; r < 8; r++) { const y = -1 + r * s * 0.5 + off, sh = ((r % 2) + 2) % 2 ? s / 2 : 0; if (y < -1.15 || y > 1.0) continue;
      for (let x = -W - s / 2 + sh; x < W + s / 2; x += s) { const R = (s / 2) * (0.9 + 0.25 * band(lv, Math.min(1, Math.abs(x / W)) * 0.9)) + 0.01 * bass; out.push(line(7, (q) => { const a = ((q + 1) / 2) * Math.PI; return [x + R * Math.cos(a), y + R * Math.sin(a)]; })); } }
    return out;
  }
  function gfLeaf(lv, t, e, bass) {                        // a leaf turning in the air, its veins lit by the music
    const L = 1.15, tl = 0.35 * Math.sin(t * 0.4), sq = 0.75 + 0.25 * Math.cos(t * 0.3), c = Math.cos(tl), s = Math.sin(tl), T = ([x, y]) => [x * sq * c - y * s, x * sq * s + y * c];
    const w = (f) => 0.42 * Math.sin(f * Math.PI) ** 0.8 * (1 - 0.3 * f) * (1 + 0.04 * bass), out = [];
    out.push(line(48, (q) => { const f = 1 - Math.abs(q); return T([(q < 0 ? 1 : -1) * w(f), -L / 2 + f * L]); }), [T([0, -L / 2 - 0.15]), T([0, L / 2])]);
    for (let k = 1; k <= 7; k++) { const f = k / 8.5, b = 0.6 + 0.4 * band(lv, k / 8); for (const sd of [-1, 1]) out.push(line(4, (q) => { const u = ((q + 1) / 2) * b; return T([sd * w(f + 0.08) * 0.9 * u, -L / 2 + f * L + 0.12 * u * u]); })); }
    return out;
  }
  function gfFocal(lv, t, e, bass) {                       // light through a lens: parallel rays bent to a point, the point moving with the bass
    const f = 0.25 + 0.35 * (1 - bass) + 0.05 * Math.sin(t * 0.7), lx = -0.15, H = 0.5, W = aspectNow, out = [[[-W, 0], [W, 0]]];
    out.push(line(24, (q) => [lx + 0.08 * (1 - q * q), q * H]), line(24, (q) => [lx - 0.08 * (1 - q * q), q * H]));
    for (let i = 0; i < 9; i++) { const y = ((i / 8) * 2 - 1) * H * 0.85 * (0.8 + 0.25 * band(lv, i / 9)); out.push([[-W, y], [lx, y], [W, y - (y / f) * (W - lx)]]); }
    return out;
  }
  function gfRubberBands(lv, t, e, bass) {                 // rubber bands stretched round pegs on a board, hopping to new pegs
    const n = 5, g = 0.28, out = [], k = Math.floor(t / 4), u = Math.min(1, (t % 4) / 0.8), ease = u * u * (3 - 2 * u), peg = (i) => [((i % n) - 2) * g, (Math.floor(i / n) - 2) * g];
    for (let i = 0; i < n * n; i++) { const [x, y] = peg(i); out.push(ring(6, () => 0.018, 0, x, y)); }
    const pick = (m, b) => { const r0 = seeded(m * 13 + b * 101 + 7), ids = []; while (ids.length < 5) { const i = Math.floor(r0() * n * n); if (ids.indexOf(i) < 0) ids.push(i); }
      const p = ids.map(peg), cx = p.reduce((a, q) => a + q[0], 0) / 5, cy = p.reduce((a, q) => a + q[1], 0) / 5; return p.sort((a, q) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(q[1] - cy, q[0] - cx)); };
    for (let b = 0; b < 3; b++) { const A = pick(k - 1, b), B = pick(k, b), pts = A.map((p, i) => [p[0] + (B[i][0] - p[0]) * ease, p[1] + (B[i][1] - p[1]) * ease]), poly = [];
      pts.forEach((p, i) => { const q = pts[(i + 1) % 5], dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1, v = (0.03 * band(lv, (b * 5 + i) / 15) + 0.01 * bass) * Math.sin(t * 12 + i + b); poly.push(p, [(p[0] + q[0]) / 2 - (dy / l) * v, (p[1] + q[1]) / 2 + (dx / l) * v]); });
      poly.push(poly[0]); out.push(poly); }
    return out;
  }
  function gfNeedles(lv, t, e, bass) {                     // a field of compass needles, every one turning to point at a magnet moving about
    const W = aspectNow * 0.95, mx = 0.6 * W * Math.sin(t * 0.33), my = 0.55 * Math.sin(t * 0.51 + 1), out = [ring(16, () => 0.05 + 0.03 * bass, 0, mx, my)];
    for (let i = 0; i < 13; i++) for (let j = 0; j < 7; j++) { const x = ((i / 12) * 2 - 1) * W, y = ((j / 6) * 2 - 1) * 0.85, a = Math.atan2(my - y, mx - x), L = 0.035 + 0.04 * band(lv, i / 13), c = Math.cos(a), s = Math.sin(a);
      out.push([[x - L * c, y - L * s], [x + L * c, y + L * s], [x + L * 0.6 * c - 0.02 * s, y + L * 0.6 * s + 0.02 * c]]); }
    return out;
  }
  function gfSailboat(lv, t, e, bass) {                    // a sailboat heeling in the wind, its sails filling with the bass, waves rolling under it
    const heel = 0.12 * Math.sin(t * 0.5) + 0.12 * bass, bob = 0.03 * Math.sin(t * 1.3), R = (P) => rot2(P, -heel, 0, -0.35 + bob), fill = 0.08 + 0.12 * bass, out = [];
    out.push(line(60, (q) => [q * aspectNow, -0.45 + 0.03 * Math.sin(q * 9 + t * 1.6) * (0.6 + band(lv, Math.abs(q)))]));
    out.push(R([[-0.5, 0], [0.5, 0], [0.38, -0.12], [-0.4, -0.12], [-0.5, 0]]), R([[0, 0], [0, 0.85]]));
    out.push(R(line(16, (q) => { const f = (q + 1) / 2; return [0.03 + 0.38 * (1 - f) + fill * Math.sin(f * Math.PI), 0.08 + 0.74 * f]; }).concat([[0.03, 0.82], [0.03, 0.08], [0.41, 0.08]])));
    out.push(R(line(12, (q) => { const f = (q + 1) / 2; return [-0.45 + 0.43 * f - fill * 0.7 * Math.sin(f * Math.PI), 0.03 + 0.67 * f]; }).concat([[-0.02, 0.7], [-0.45, 0.03]])));
    return out;
  }
  function gfWindsock(lv, t, e, bass) {                    // a windsock on its pole, held out straight by loud music, drooping when it's quiet, flapping
    const px = -0.55, py = 0.45, droop = (1 - Math.min(1, 0.25 + e * 1.2)) * 1.1, n = 6, L = 0.95, out = [[[px, -0.85], [px, py + 0.05]]];
    const C = (f, k) => { const a = -droop * f * f, w = 0.015 * Math.sin(t * 7 - f * 9 + k) * (0.3 + band(lv, f)) * f; return [px + L * f * Math.cos(a), py + L * f * Math.sin(a) + w]; };
    for (let k = 0; k <= n; k++) { const f = k / n, [x, y] = C(f, 0), r = 0.13 * (1 - 0.45 * f) * (1 + 0.05 * bass); out.push(ell(x, y, r * 0.25, r, 14)); }
    for (const sd of [1, -1]) out.push(line(20, (q) => { const f = (q + 1) / 2, [x, y] = C(f, sd > 0 ? 0 : 1); return [x, y + sd * 0.13 * (1 - 0.45 * f)]; }));
    return out;
  }
  function gfPlates(lv, t, e, bass) {                      // plates spinning on poles, wobbling more and more till they're spun up again
    const out = [], n = 4, W = Math.min(1.2, aspectNow * 0.7);
    for (let k = 0; k < n; k++) { const x = ((k / (n - 1)) * 2 - 1) * W, cyc = (t + k * 2.3) % 9, wob = 0.05 + 0.35 * (cyc / 9) ** 2 * (0.6 + 0.6 * band(lv, k / n)) + 0.05 * bass, ph = t * 6 + k, tx = x + 0.12 * wob * Math.cos(ph), ty = 0.35 + 0.03 * Math.sin(ph), tilt = wob * 0.5 * Math.sin(ph);
      out.push([[x, -0.85], [tx, ty]], about(ell(tx, ty, 0.2, 0.05 + 0.06 * wob * (0.5 + 0.5 * Math.sin(ph)), 26), tx, ty, tilt), about(ell(tx, ty, 0.08, 0.02, 12), tx, ty, tilt)); }
    return out;
  }
  function gfBulb(lv, t, e, bass) {                        // a light bulb, its filament buzzing with the music, glowing when it's loud
    const out = [], cy = 0.15, R = 0.38;
    out.push(line(50, (q) => { const a = -Math.PI / 2 + 0.6 + ((q + 1) / 2) * (TAU - 1.2); return [R * Math.cos(a), cy + R * Math.sin(a)]; }).concat([[-0.14, -0.4]]), [[R * Math.cos(-Math.PI / 2 + 0.6), cy + R * Math.sin(-Math.PI / 2 + 0.6)], [0.14, -0.4]]);
    for (let k = 0; k < 4; k++) { const y = -0.4 - k * 0.05; out.push([[-0.14, y], [0.14, y - 0.03]]); }
    out.push([[-0.05, -0.62], [0.05, -0.62]], [[-0.04, -0.4], [-0.08, 0.05]], [[0.04, -0.4], [0.08, 0.05]]);
    out.push(line(24, (q) => [q * 0.08, 0.05 + (Math.round((q + 1) * 12) % 2 ? 1 : -1) * (0.02 + 0.04 * band(lv, (q + 1) / 2)) * (0.7 + 0.3 * Math.sin(t * 30 + q * 7))]));
    if (e > 0.3) for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU, r0 = R + 0.06, r1 = r0 + 0.1 * band(lv, k / 12) + 0.05 * bass; out.push([[r0 * Math.cos(a), cy + r0 * Math.sin(a)], [r1 * Math.cos(a), cy + r1 * Math.sin(a)]]); }
    return out;
  }
  function gfSatellite(lv, t, e, bass) {                   // a satellite turning, its solar panels tilting, its dish sending with the beat
    const P = gfView(0.3 * Math.sin(t * 0.2), t * 0.3, 0.15, 0.38, 0, -0.28), out = [], b = 0.3 * Math.sin(t * 0.4), cb = Math.cos(b) * 0.35, sb = Math.sin(b) * 0.35;
    const cv = POLY.cube.v.map(([x, y, z]) => P(x * 0.4, y * 0.4, z * 0.4)); POLY.cube.e.forEach(([i, j]) => out.push([cv[i], cv[j]]));
    for (const sd of [-1, 1]) { const x0 = sd * 0.5, x1 = sd * 1.7;
      out.push([P(sd * 0.4, 0, 0), P(x0, 0, 0)], [P(x0, -sb, -cb), P(x1, -sb, -cb), P(x1, sb, cb), P(x0, sb, cb), P(x0, -sb, -cb)]);
      for (let i = 1; i < 4; i++) { const x = x0 + ((x1 - x0) * i) / 4; out.push([P(x, -sb, -cb), P(x, sb, cb)]); } }
    out.push([P(0, 0.4, 0), P(0, 0.75, 0)], line(24, (q) => P(0.35 * Math.cos(q * Math.PI), 0.9, 0.35 * Math.sin(q * Math.PI))), [P(-0.35, 0.9, 0), P(0, 0.75, 0), P(0.35, 0.9, 0)]);
    if (band(lv, 0.1) > 0.3) for (let k = 0; k < 3; k++) { const d = ((t * 0.8 + k / 3) % 1) * 0.8; out.push(line(24, (q) => P((0.35 + d * 0.6) * Math.cos(q * Math.PI), 0.9 + d, (0.35 + d * 0.6) * Math.sin(q * Math.PI)))); }
    return out;
  }

  // ---- particles (2026-12-10, after G-Force's; StormAmp's own): small things that come and go by themselves, one to
  // three at a time, each for 8-18 s, over whatever shape is up (Settings › Flow › Particles). Each gives paths with
  // their own brightness: [[points...], brightness]. p: its own numbers (made as it starts), age 0..1, since: seconds.
  const POLY = {
    cube: (() => { const v = []; for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) v.push([x, y, z]);
      const e = []; for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) if ([0, 1, 2].filter((k) => v[i][k] !== v[j][k]).length === 1) e.push([i, j]); return { v, e }; })(),
    tetra: { v: [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]], e: [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]] },
    octa: { v: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map((p) => p.map((x) => x * 1.4)), e: [[0, 2], [0, 3], [0, 4], [0, 5], [1, 2], [1, 3], [1, 4], [1, 5], [2, 4], [2, 5], [3, 4], [3, 5]] },
    plane: { v: [[-1.4, -1, 0], [1.4, -1, 0], [1.4, 1, 0], [-1.4, 1, 0], [0, 0, 0.6]], e: [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2], [1, 3]] },
  };
  const dotAt = (x, y, s = 0.005) => [[x - s, y], [x + s, y]];
  const bounce = (x) => 2 * Math.abs(x - Math.floor(x + 0.5));     // (a bounce: 0..1..0)
  let fernPts = null;
  const fern = () => {                                     // (a fern grown from the usual four leaf rules, made once)
    if (fernPts) return fernPts;
    const r = seeded(4242); let x = 0, y = 0; fernPts = [];
    for (let i = 0; i < 1400; i++) {
      const k = r();
      if (k < 0.02) { x = 0; y = 0.16 * y; }
      else if (k < 0.86) { const nx = 0.85 * x + 0.04 * y; y = -0.04 * x + 0.85 * y + 1.6; x = nx; }
      else if (k < 0.93) { const nx = 0.2 * x - 0.26 * y; y = 0.23 * x + 0.22 * y + 1.6; x = nx; }
      else { const nx = -0.15 * x + 0.28 * y; y = 0.26 * x + 0.24 * y + 0.44; x = nx; }
      if (i > 20) fernPts.push([x / 10, y / 10]);
    }
    return fernPts;
  };
  const PARTS = [
    { name: "meteors", make: (r) => ({ n: 4 + Math.floor(r() * 9), a: r() * TAU, seeds: Array.from({ length: 14 }, () => [r() * 2 - 1, 0.5 + r() * 0.7, r()]) }),
      draw: (p, age, since, lv, e, bass) => p.seeds.slice(0, p.n).map(([o, v, ph], i) => {
        const u = (ph + since * v * 0.35) % 1, s = -1.4 + 2.8 * u, dx = Math.cos(p.a), dy = Math.sin(p.a), L = 0.1 + 0.2 * band(lv, i / p.n);
        const hx = dx * s * aspectNow - dy * o * 0.9 * aspectNow, hy = dy * s + dx * o * 0.9;
        return [[[hx, hy], [hx - dx * L, hy - dy * L]], Math.sin(Math.PI * u)]; }) },
    { name: "fireflies", make: (r) => ({ f: Array.from({ length: 10 + Math.floor(r() * 14) }, () => [r() * 6, r() * 6, 0.2 + r() * 0.5, 0.15 + r() * 0.4, r() * 6, 1 + r() * 3]) }),
      draw: (p, age, since, lv, e) => p.f.map(([a, b, fa, fb, ph, bl], i) => {
        const x = 0.85 * aspectNow * Math.sin(since * fa + a) * Math.cos(since * fb * 0.7 + b), y = 0.75 * Math.sin(since * fb + b + 1) * Math.cos(since * fa * 0.6 + a);
        return [dotAt(x, y, 0.006 + 0.006 * band(lv, i / p.f.length)), 0.35 + 0.65 * Math.max(0, Math.sin(since * bl + ph)) * (0.5 + band(lv, 0.7))]; }) },
    { name: "raindrops", make: (r) => ({ seed: Math.floor(r() * 1e6) }),
      draw: (p, age, since) => { const out = [], tick = Math.floor(since / 0.12);
        for (let k = 0; k < 8; k++) { const r = seeded(p.seed + (tick - k) * 7919), f = (since / 0.12 - (tick - k)) / 8;
          for (let j = 0; j < 4; j++) { const x = (r() * 2 - 1) * aspectNow * 0.9, y = r() * 1.8 - 0.9; out.push([ring(10, () => 0.01 + 0.08 * f, 0, x, y), 1 - f]); } }
        return out; } },
    { name: "pulse", make: (r) => ({ x: (r() - 0.5) * 0.8 * aspectNow, y: (r() - 0.5) * 0.6, rings: [], last: -9 }),
      draw: (p, age, since, lv, e, bass, beat) => {
        if ((beat > 0.5 && since - p.last > 0.25) || since - p.last > 1.2) { p.rings.push(since); p.last = since; }
        p.rings = p.rings.filter((b) => since - b < 2.2);
        return p.rings.map((b) => { const f = (since - b) / 2.2; return [ring(48, (q) => (0.04 + 0.7 * f) * (1 + 0.1 * band(lv, q)), 0, p.x, p.y), (1 - f) ** 1.5]; }); } },
    { name: "solid", make: (r) => ({ m: ["cube", "tetra", "octa"][Math.floor(r() * 3)], w: [0.3 + r() * 0.8, 0.2 + r() * 0.7, 0.1 + r() * 0.3], v: [0.05 + r() * 0.07, 0.04 + r() * 0.06], ph: [r(), r()], s: 0.08 + r() * 0.06 }),
      draw: (p, age, since, lv, e, bass) => { const x = (bounce(since * p.v[0] + p.ph[0]) * 2 - 1) * (aspectNow * 0.8), y = (bounce(since * p.v[1] + p.ph[1]) * 2 - 1) * 0.7;
        return solid(POLY[p.m], since * p.w[0], since * p.w[1], since * p.w[2], p.s * (1 + 0.4 * bass), x, y).map((l) => [l, 1]); } },
    { name: "comet", make: (r) => ({ a: 0.3 + r() * 0.4, b: 0.2 + r() * 0.4, ph: r() * 6 }),
      draw: (p, age, since, lv, e, bass) => { const at = (s) => [0.85 * aspectNow * Math.sin(p.a * s + p.ph), 0.65 * Math.sin(p.b * s)];
        const tail = []; for (let k = 0; k < 26; k++) tail.push(at(since - k * 0.045));
        const [hx, hy] = tail[0]; return [[tail, 1], [ring(12, () => 0.015 + 0.02 * bass, 0, hx, hy), 1]]; } },
    { name: "fern", make: (r) => ({ x: (r() - 0.5) * aspectNow * 1.1, s: 0.75 + r() * 0.35, flip: r() < 0.5 ? -1 : 1 }),
      draw: (p, age, since, lv, e, bass) => { const pts = fern(), n = Math.floor(pts.length * Math.min(1, age * 3)), sw = 0.05 * Math.sin(since * 0.8) + 0.04 * bass, out = [];
        for (let i = 0; i < n; i += 2) { const [x, y] = pts[i]; out.push([dotAt(p.x + p.flip * (x + sw * y * y) * p.s, -0.95 + y * p.s, 0.004), 0.6]); }
        return out; } },
    { name: "sierpinski", make: (r) => { const a0 = r() * TAU, v = [0, 1, 2].map((k) => [Math.cos(a0 + k * TAU / 3), Math.sin(a0 + k * TAU / 3)]);
        let x = 0, y = 0; const pts = []; for (let i = 0; i < 700; i++) { const c = v[Math.floor(r() * 3)]; x = (x + c[0]) / 2; y = (y + c[1]) / 2; if (i > 10) pts.push([x, y]); }
        return { pts, x: (r() - 0.5) * aspectNow * 0.8, y: (r() - 0.5) * 0.5, s: 0.25 + r() * 0.15, w: (r() - 0.5) * 0.6 }; },
      draw: (p, age, since, lv, e, bass) => { const a = since * p.w, c = Math.cos(a), s = Math.sin(a), k = p.s * (1 + 0.15 * bass), n = Math.floor(p.pts.length * Math.min(1, age * 3));
        return p.pts.slice(0, n).map(([x, y]) => [dotAt(p.x + k * (x * c - y * s), p.y + k * (x * s + y * c), 0.004), 0.6]); } },
    { name: "orbits", make: (r) => ({ n: 2 + Math.floor(r() * 5), R: 0.4 + r() * 0.45, w: (0.15 + r() * 0.4) * (r() < 0.5 ? -1 : 1), L: 0.25 + r() * 0.5 }),
      draw: (p, age, since, lv) => Array.from({ length: p.n }, (_, i) => { const a = p.w * since + TAU * i / p.n, R = p.R * (1 + 0.1 * band(lv, i / p.n));
        return [line(14, (x) => { const u = a + (x + 1) / 2 * p.L; return [R * Math.min(1.4, aspectNow) * Math.cos(u), R * Math.sin(u)]; }), 1]; }) },
    { name: "birds", make: (r) => ({ n: 5 + Math.floor(r() * 5), dir: r() < 0.5 ? -1 : 1, y: 0.1 + r() * 0.5, v: 0.12 + r() * 0.1 }),
      draw: (p, age, since, lv, e, bass) => { const out = [], x0 = -p.dir * (1.3 * aspectNow) + p.dir * since * p.v * aspectNow;
        for (let i = 0; i < p.n; i++) { const row = Math.ceil(i / 2), side = i % 2 ? 1 : -1, x = x0 - p.dir * row * 0.09, y = p.y + 0.06 * Math.sin(since * 0.5) - side * row * 0.05 * (i ? 1 : 0);
          const fl = Math.sin(since * 7 + i) * (0.025 + 0.02 * bass), w = 0.035; out.push([[[x - w, y + fl], [x, y], [x + w, y + fl]], 1]); }
        return out; } },
    // (10-25: more, later on 2026-12-10)
    { name: "explosion", make: (r) => ({ x: (r() - 0.5) * aspectNow, y: (r() - 0.5) * 0.7, n: 30 + Math.floor(r() * 30), seeds: Array.from({ length: 60 }, () => [r() * TAU, 0.3 + r() * 0.9]), last: -9, bursts: [] }),
      draw: (p, age, since, lv, e, bass, beat) => {
        if ((beat > 0.5 && since - p.last > 1.5) || since - p.last > 3.5) { p.bursts.push(since); p.last = since; }
        p.bursts = p.bursts.filter((b) => since - b < 2);
        const out = [];
        for (const b of p.bursts) { const f = (since - b) / 2, d = 1 - Math.pow(1 - f, 3);
          for (let i = 0; i < p.n; i++) { const [a, v] = p.seeds[i], R = d * v * 0.6, R0 = Math.max(0, R - 0.05);
            out.push([[[p.x + Math.cos(a) * R0, p.y + Math.sin(a) * R0 - 0.1 * f * f], [p.x + Math.cos(a) * R, p.y + Math.sin(a) * R - 0.1 * f * f]], 1 - f]); } }
        return out; } },
    { name: "converge", make: (r) => ({ seeds: Array.from({ length: 40 }, () => [r() * TAU, r()]), w: (r() - 0.5) * 1.2 }),
      draw: (p, age, since, lv) => p.seeds.map(([a, ph], i) => { const u = (ph + since * 0.25) % 1, R = 1.3 * (1 - u), b = a + p.w * u * 3;
        return [dotAt(R * Math.cos(b) * aspectNow, R * Math.sin(b), 0.004 + 0.006 * band(lv, i / 40)), Math.sin(Math.PI * u)]; }) },
    { name: "splatter", make: (r) => ({ seed: Math.floor(r() * 1e6), drops: [] }),
      draw: (p, age, since, lv, e, bass, beat) => {
        if (beat > 0.5 || (p.drops.length < 3 && Math.random() < 0.02)) { const r = seeded(p.seed + p.drops.length * 131); p.seed++;
          const x = (r() * 2 - 1) * aspectNow * 0.8, y = r() * 1.6 - 0.8, pts = [];
          for (let k = 0; k < 9; k++) { const a = r() * TAU, R = 0.02 + r() * 0.12; pts.push([[x, y], [x + Math.cos(a) * R, y + Math.sin(a) * R]]); }
          p.drops.push({ at: since, pts, x, y }); }
        p.drops = p.drops.filter((d) => since - d.at < 3);
        const out = []; for (const d of p.drops) { const f = (since - d.at) / 3; out.push([ring(14, (q) => 0.025 * (1 + 0.4 * Math.sin(q * 9)), 0, d.x, d.y), 1 - f]); for (const l of d.pts) out.push([l, (1 - f) * 0.8]); }
        return out; } },
    { name: "pop circles", make: (r) => ({ seed: Math.floor(r() * 1e6) }),
      draw: (p, age, since, lv) => { const out = [], tick = Math.floor(since / 0.4);
        for (let k = 0; k < 5; k++) { const r = seeded(p.seed + (tick - k) * 31), f = (since / 0.4 - (tick - k)) / 5, x = (r() * 2 - 1) * aspectNow * 0.85, y = r() * 1.6 - 0.8, R = 0.03 + 0.1 * r();
          out.push([ring(28, () => R * (f < 0.15 ? f / 0.15 : 1) * (1 + 0.2 * band(lv, r())), 0, x, y), f < 0.8 ? 1 : (1 - f) * 5]); }
        return out; } },
    { name: "snakes", make: (r) => ({ n: 2 + Math.floor(r() * 3), s: Array.from({ length: 4 }, () => [r() * 6, 0.3 + r() * 0.4, 0.2 + r() * 0.4, r() * 6]) }),
      draw: (p, age, since, lv, e, bass) => p.s.slice(0, p.n).map(([ph, fa, fb, w], i) => {
        const at = (u) => [0.85 * aspectNow * Math.sin(fa * u + ph), 0.7 * Math.sin(fb * u + w)], pts = [];
        for (let k = 0; k < 40; k++) { const u = since - k * 0.03, [x, y] = at(u), [x2, y2] = at(u - 0.01), dx = x - x2, dy = y - y2, L = Math.hypot(dx, dy) || 1, wig = 0.03 * Math.sin(k * 0.6 - since * 8) * (0.5 + bass);
          pts.push([x - (dy / L) * wig, y + (dx / L) * wig]); }
        return [pts, 1]; }) },
    { name: "spinners", make: (r) => ({ n: 3 + Math.floor(r() * 4), seeds: Array.from({ length: 7 }, () => [(r() - 0.5) * 1.6, (r() - 0.5) * 1.2, 0.04 + r() * 0.08, (r() - 0.5) * 8, 2 + Math.floor(r() * 4)]) }),
      draw: (p, age, since, lv, e, bass) => { const out = [];
        for (const [x0, y0, R, w, k] of p.seeds.slice(0, p.n)) for (let j = 0; j < k; j++) { const a = since * w + TAU * j / k, x = x0 * aspectNow, Rr = R * (1 + 0.5 * bass);
          out.push([[[x, y0], [x + Math.cos(a) * Rr, y0 + Math.sin(a) * Rr]], 1]); }
        return out; } },
    { name: "typhoon", make: (r) => ({ w: (r() < 0.5 ? -1 : 1) * (0.6 + r() * 0.6), seeds: Array.from({ length: 50 }, () => [r() * TAU, r()]) }),
      draw: (p, age, since, lv) => p.seeds.map(([a, h], i) => { const y = -0.9 + 1.8 * ((h + since * 0.06) % 1), R = 0.05 + 0.5 * Math.pow((y + 0.9) / 1.8, 1.4), b = a + since * p.w * (2 - R * 2);
        return [[[R * Math.cos(b), y + 0.05 * R * Math.sin(b)], [R * Math.cos(b + 0.25), y + 0.05 * R * Math.sin(b + 0.25)]], 0.4 + 0.6 * band(lv, i / 50)]; }) },
    { name: "sea surface", make: (r) => ({ y: -0.55 - r() * 0.2, k: 3 + r() * 4 }),
      draw: (p, age, since, lv, e, bass) => Array.from({ length: 6 }, (_, j) => [line(60, (x) => { const z = j / 6, X = x * aspectNow * (1 + z * 0.4);
        return [X, p.y - z * 0.35 + (0.03 - z * 0.015) * (Math.sin(x * p.k * (1 + z) + since * (1.5 - z)) + band(lv, (x + 1) / 2) * 0.8)]; }), 1 - j / 7]) },
    { name: "planets align", make: (r) => ({ n: 4 + Math.floor(r() * 3), w: Array.from({ length: 7 }, (_, i) => (0.6 / (i + 1)) * (r() < 0.8 ? 1 : -1)) }),
      draw: (p, age, since, lv) => { const out = [], S = Math.min(1, aspectNow) * 0.9;
        for (let i = 0; i < p.n; i++) { const R = S * (0.15 + 0.12 * i), a = since * p.w[i] * 0.6;
          out.push([ring(60, () => R, 0, 0, 0), 0.25]); out.push([ring(12, () => 0.015 + 0.012 * band(lv, i / p.n), 0, R * Math.cos(a), R * Math.sin(a)), 1]); }
        return out; } },
    { name: "moon and sun", make: (r) => ({ w: 0.15 + r() * 0.15 }),
      draw: (p, age, since, lv, e, bass) => { const a = since * p.w, R = 0.55, sx = Math.cos(a) * R * aspectNow, sy = Math.sin(a) * R, out = [];
        out.push([ring(32, () => 0.07 * (1 + 0.2 * bass), 0, sx, sy), 1]);
        for (let k = 0; k < 12; k++) { const b = (k * TAU) / 12 + since * 0.3; out.push([[[sx + Math.cos(b) * 0.09, sy + Math.sin(b) * 0.09], [sx + Math.cos(b) * (0.12 + 0.03 * band(lv, k / 12)), sy + Math.sin(b) * (0.12 + 0.03 * band(lv, k / 12))]], 0.8]); }
        const mx = -sx, my = -sy, c = [];
        for (let k = 0; k <= 20; k++) { const b = -Math.PI / 2 + (Math.PI * k) / 20; c.push([mx + Math.cos(b) * 0.06, my + Math.sin(b) * 0.06]); }
        for (let k = 20; k >= 0; k--) { const b = -Math.PI / 2 + (Math.PI * k) / 20; c.push([mx + Math.cos(b) * 0.03, my + Math.sin(b) * 0.06]); }
        out.push([c, 1]); return out; } },
    { name: "sprinkles", make: (r) => ({ seeds: Array.from({ length: 60 }, () => [r() * 2 - 1, r(), r() * TAU, 0.3 + r() * 0.5]) }),
      draw: (p, age, since, lv) => p.seeds.map(([x, ph, a, v], i) => { const y = 1 - 2 * ((ph + since * v * 0.3) % 1), b = a + since * 3, X = x * aspectNow * 0.95;
        return [[[X - Math.cos(b) * 0.012, y - Math.sin(b) * 0.012], [X + Math.cos(b) * 0.012, y + Math.sin(b) * 0.012]], 0.5 + 0.5 * band(lv, i / 60)]; }) },
    { name: "dot grid", make: (r) => ({ n: 9 + Math.floor(r() * 6), w: (r() - 0.5) * 0.4 }),
      draw: (p, age, since, lv) => { const out = [], c = Math.cos(since * p.w), s = Math.sin(since * p.w);
        for (let i = 0; i < p.n; i++) for (let j = 0; j < p.n; j++) { const x = (i / (p.n - 1) - 0.5) * 1.6, y = (j / (p.n - 1) - 0.5) * 1.6, lvl = band(lv, Math.hypot(x, y) / 1.2);
          out.push([dotAt((x * c - y * s) * Math.min(1.2, aspectNow), x * s + y * c, 0.003 + 0.008 * lvl), 0.3 + 0.7 * lvl]); }
        return out; } },
    { name: "crosshairs", make: (r) => ({ a: [0.3 + r() * 0.4, 0.2 + r() * 0.4], ph: r() * 6 }),
      draw: (p, age, since, lv, e, bass) => { const x = 0.7 * aspectNow * Math.sin(since * p.a[0] + p.ph), y = 0.6 * Math.sin(since * p.a[1]), R = 0.08 + 0.04 * bass, out = [];
        out.push([ring(32, () => R, 0, x, y), 1]);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) out.push([[[x + dx * R * 0.5, y + dy * R * 0.5], [x + dx * R * 1.6, y + dy * R * 1.6]], 1]);
        out.push([[[-1.5 * aspectNow, y], [1.5 * aspectNow, y]], 0.15]); out.push([[[x, -1.2], [x, 1.2]], 0.15]); return out; } },
    { name: "spectrogram", make: (r) => ({ hist: [], last: -1, w: (r() - 0.5) * 0.3 }),
      draw: (p, age, since, lv) => { if (since - p.last > 0.08) { p.hist.unshift(Array.from({ length: 24 }, (_, i) => band(lv, i / 24))); p.hist.length = Math.min(p.hist.length, 14); p.last = since; }
        return p.hist.map((h, k) => [ring(48, (q) => 0.12 + k * 0.045 + 0.035 * h[Math.floor(q * 24) % 24], since * p.w, 0, 0), 1 - k / 14]); } },
    { name: "dna string", make: (r) => ({ y: (r() - 0.5) * 0.8, k: 5 + r() * 5 }),
      draw: (p, age, since, lv, e, bass) => { const out = [], amp = 0.12 + 0.05 * bass, X = (x) => x * aspectNow;
        out.push([line(60, (x) => [X(x), p.y + amp * Math.sin(x * p.k + since * 2)]), 1]); out.push([line(60, (x) => [X(x), p.y - amp * Math.sin(x * p.k + since * 2)]), 1]);
        for (let i = 0; i <= 24; i++) { const x = -1 + (2 * i) / 24, y = amp * Math.sin(x * p.k + since * 2); out.push([[[X(x), p.y + y], [X(x), p.y - y]], 0.35 + 0.65 * band(lv, i / 24)]); }
        return out; } },
    { name: "spinning plane", make: (r) => ({ w: [0.3 + r() * 0.6, 0.2 + r() * 0.5, 0.1 + r() * 0.2], s: 0.12 + r() * 0.08, ph: [r(), r()] }),
      draw: (p, age, since, lv, e, bass) => { const x = (bounce(since * 0.05 + p.ph[0]) * 2 - 1) * aspectNow * 0.75, y = (bounce(since * 0.04 + p.ph[1]) * 2 - 1) * 0.65;
        return solid(POLY.plane, since * p.w[0], since * p.w[1], since * p.w[2], p.s * (1 + 0.3 * bass), x, y).map((l) => [l, 1]); } },
  ];
  // light layers (later on 2026-12-10, Light Layers, after G-Force's library ones; StormAmp's own): beams sweeping
  // in from the edges, lightning strikes, a starfield and dots over a turning sphere. Made and drawn as the particles
  const LIGHTS = [
    { name: "beams", make: (r) => ({ n: 3 + Math.floor(r() * 4), seeds: Array.from({ length: 7 }, () => [r() * 2 - 1, r() < 0.5 ? -1 : 1, 0.3 + r() * 0.7, r() * 6]) }),
      draw: (p, age, since, lv, e, bass) => p.seeds.slice(0, p.n).map(([x0, side, w, ph], i) => {
        const ox = x0 * aspectNow, oy = side * 1.05, a = -side * Math.PI / 2 + 0.6 * Math.sin(since * w + ph), L = 2.4;
        return [[[ox, oy], [ox + Math.cos(a) * L, oy + Math.sin(a) * L]], 0.25 + 0.75 * band(lv, i / p.n)]; }) },
    { name: "lightning", make: (r) => ({ seed: Math.floor(r() * 1e6), last: -9, bolt: null }),
      draw: (p, age, since, lv, e, bass, beat) => {
        if ((beat > 0.5 && since - p.last > 0.6) || since - p.last > 2.5) { const r = seeded(p.seed++); let x = (r() * 2 - 1) * aspectNow * 0.8, y = 1.05; const pts = [[x, y]];
          while (y > -0.6 + r() * 0.4) { y -= 0.05 + r() * 0.08; x += (r() - 0.5) * 0.14; pts.push([x, y]); }
          const fork = pts.slice(Math.floor(pts.length / 2)).map(([fx, fy], k) => [fx + k * 0.03 * (r() < 0.5 ? -1 : 1), fy - k * 0.01]);
          p.bolt = { at: since, pts, fork }; p.last = since; }
        if (!p.bolt) return [];
        const f = (since - p.bolt.at) / 0.5; if (f >= 1) return [];
        const a = (1 - f) * (f < 0.15 || (f > 0.3 && f < 0.4) ? 1 : 0.55);
        return [[p.bolt.pts, a], [p.bolt.fork, a * 0.7]]; } },
    { name: "starfield", make: (r) => ({ st: Array.from({ length: 70 }, () => [r() * 2 - 1, r() * 2 - 1, r()]) }),
      draw: (p, age, since, lv, e, bass) => p.st.map(([x, y, z0], i) => { const z = 1 - ((z0 + since * (0.12 + 0.2 * e)) % 1), k = 0.12 / (z + 0.08), k2 = 0.12 / (z + 0.1);
        return [[[x * k * aspectNow, y * k], [x * k2 * aspectNow, y * k2]], Math.min(1, (1 - z) * 1.5)]; }) },
    { name: "sphere dots", make: (r) => ({ n: 120, w: [0.2 + r() * 0.3, 0.1 + r() * 0.2], R: 0.35 + r() * 0.15 }),
      draw: (p, age, since, lv, e, bass) => { const out = [], R = p.R * (1 + 0.15 * bass), ga = Math.PI * (3 - Math.sqrt(5)), ay = since * p.w[0], ax = since * p.w[1];
        for (let i = 0; i < p.n; i++) { const y = 1 - (2 * (i + 0.5)) / p.n, rr0 = Math.sqrt(1 - y * y), th = ga * i;
          let X = Math.cos(th) * rr0, Y = y, Z = Math.sin(th) * rr0;
          [X, Z] = [X * Math.cos(ay) + Z * Math.sin(ay), -X * Math.sin(ay) + Z * Math.cos(ay)]; [Y, Z] = [Y * Math.cos(ax) - Z * Math.sin(ax), Y * Math.sin(ax) + Z * Math.cos(ax)];
          const f = 3 / (3 + Z); out.push([dotAt(X * R * f, Y * R * f, 0.003 + 0.004 * band(lv, i / p.n)), 0.3 + 0.7 * (1 - Z) / 2]); }
        return out; } },
  ];
  const parts = [];                                        // (the ones up: {k, p, t0, life})
  let nextPart = 20;

  // (the theme's colours: how far in, and its map, kept while they fade out)
  let xmasMix = 0, wasTheme, themeTex = null, aspectNow = 16 / 9;
  let themeOld = null, palMix = 1, wasPal = null;               // (a theme's colours changing: the last, fading out)
  function ring(n, rad, spin, cx = 0, cy = 0) {
    const pts = [];
    for (let i = 0; i <= n; i++) { const q = i / n, a = q * TAU + spin, r = rad(q % 1); pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
    return pts;
  }
  function line(n, f, closed) {
    const pts = [];
    for (let i = 0; i <= n; i++) pts.push(f(-1 + 2 * i / n));
    if (closed) pts.push(pts[0]);
    return pts;
  }
  // a polyline as a triangle strip of the given half-width (in -1..1 units)
  const verts = new Float32Array(14000 * 3), burstVerts = new Float32Array(3000 * 3);
  // Every band logo (READABLE, but One-X's paper chain) as big as the screen allows (2026-11-12, the user: "make the logos in
  // flow bigger, in all themes"): its size measured once, drawn still and quiet, then scaled so it spans 80% of the screen's
  // width or 88% of its height, whichever comes first. (A wide wordmark grows most; a round one, already near the height, little.)
  const logoExt = new Map(), quiet = new Float32Array(64);
  function logoFit(fn, aspect) {
    if (!READABLE.includes(fn) || fn === tdgOneX) return 1;
    let x = logoExt.get(fn);
    if (!x || Math.abs(x[2] - aspect) > 0.01 * aspect) {   // (measured again when the screen changes shape: some logos size themselves by it)
      let hw = 0, hh = 0;
      for (const P of fn(quiet, 0, 0, 0)) for (const [px, py] of P) { hw = Math.max(hw, Math.abs(px)); hh = Math.max(hh, Math.abs(py)); }
      logoExt.set(fn, (x = [hw || 1, hh || 1, aspect]));
    }
    return Math.min((aspect * 0.72) / x[0], 0.8 / x[1]);   // (room left for the beat to swell it)
  }
  // Emit a filled fan into the same strip as the outlines, with a degenerate join.
  function filledFan(pts, aspect, alpha, out, at) {
    const [x, y] = pts[0];
    let n = at;
    if (n + 6 * pts.length + 6 > out.length) return at;
    if (n) { out.set([out[n - 3], out[n - 2], 0, x / aspect, y, 0], n); n += 6; }
    for (const [px, py] of pts) {
      out.set([x / aspect, y, alpha, px / aspect, py, alpha], n);
      n += 6;
    }
    return n;
  }
  function thick(pts, hw, aspect, alpha, out, at) {
    let n = at;
    for (let i = 0; i < pts.length && n + 12 < out.length; i++) {
      const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      let dx = b[0] - a[0], dy = b[1] - a[1];
      const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
      const nx = -dy * hw, ny = dx * hw;
      if (i === 0 && at > 0) {                                   // (a break from the last strip: two repeated points)
        out.set([out[n - 3], out[n - 2], 0, (p[0] + nx) / aspect, p[1] + ny, 0], n); n += 6;
      }
      out.set([(p[0] + nx) / aspect, p[1] + ny, alpha, (p[0] - nx) / aspect, p[1] - ny, alpha], n); n += 6;
    }
    return n;
  }

  // state
  let last = performance.now(), t = 0;
  let motion = { ...MOTIONS[0], drift: [...MOTIONS[0].drift] }, target = MOTIONS[0], unfold = 1, firm = 0, faceSeen = -1e9, flat = 0, ownSeen = -1e9;
  const TOWERS = [obeliskFlow, prismTowerFlow, teslaFlow];
  // (logos with lettering: no mirror or kaleidoscope either while one shows, or they come back reflected and can't be
  // read (2026-11-12: the user, Linkin Park's))
  // Fine linework keeps the engraved detail legible when the bass thickens the other shapes.
  smokingGun.strokeWidth = (i, hw) => (i === 0 ? Math.min(hw, 0.011) : i < 5 ? Math.min(hw, 0.006) : hw);   // (the smoke: the usual width, as before ecb1cbb)
  heartSights.strokeWidth = shotHeart.strokeWidth = (i, hw) => Math.min(hw, i === 0 ? 0.012 : 0.006);
  bfmvLogo.strokeWidth = (_, hw) => Math.min(hw, 0.006);
  for (const logo of [tdg2003, tdgLogo, tdg2018, tdg2024]) logo.strokeWidth = (_, hw) => Math.min(hw, 0.0045);
  const READABLE = [wingedMech, dbzLogo, lpWingedSoldier, lpXero, lpGlyph, lpWord, lpMtm, lpBracket, kissLogo, zeldaLogo, topGunLogo, metLogo, acdcLogo, prLogo, ffLogo, cncLogo, marvelLogo, avengersLogo, dfWord, tdg2003, tdgLogo, tdg2018, tdg2024, tdgOneX, bfmvLogo, arcFlow];
  // ---- a theme's own shapes moving more (2026-11-25, the user: "The custom theme shapes can be a bit more chaotic in motion
  // where it makes sense"). By kind, as they chose: faces and masks wander round the screen, rocking and nodding on the bass;
  // logos drift a little and rock gently, staying big and readable; objects pulse with the beat and throw out a burst of
  // light from behind them (rays round their outline and a ring of it going out on a beat), the object itself left whole.
  // All of it moves, turns or grows a shape evenly as a whole: nothing in it is bent, so traced outlines and the KISS faces
  // keep their exact shape. Always upright. Scenes (trees, the castle, the brick wall, towers, tunnels...) stay as they were.
  // Settings › Flow › Theme Shape Motion: Off, Gentle, Lively (the usual) or Wild (F.themeMotion 0, 0.5, 1, 1.6).
  const KIND = new Map();
  for (const f of [kissStar, kissDemon, kissSpace, kissCat, kissFox, skull, owl, dfSkull, theGuy, majorasMask, keaton, prHelmet, keyFace,
    lpScream, ohmsEyes, mvMask, ironManFlow]) KIND.set(f, "face");
  for (const f of READABLE.filter((f) => f !== tdgOneX).concat([believe, majinM, marioM, bowserMark, luigiL, nodLogo, gdiLogo, sovLogo,
    alliesLogo, sov2Logo, shieldLogo, whitePony, sspGiraffe, holyDove, holyFish, holyThorns, holyHands, chiRho])) KIND.set(f, "logo");
  for (const f of [SHAPES[11] /* the star */, snowflake, bauble, cane, pumpkin, batShape, ghost, egg, bunny, boomerang, clockShape, marigold,
    boltShape, sword, shield, keys, present, presents, growingHeart, santaHat, candle, smokingGun, heartSights, shotHeart, sprayPaint, plumbob,
    spiritBomb, saiyanPod, superStar, fireFlower, coin, qBlock, superMushroom, f14Tomcat, pokeBall, thunderBolt, sonicRing, chaosEmerald,
    spikeOrb, deathStar, tieFighter, lightsabers, ninjaStar, hellsBell, hearts, cupidArrow, shamrock, goldPot, poppyFlower, ffMolecule,
    shootingStar, kirovFlow, apocFlow, prismTankFlow, mammothFlow, mjolnirFlow, wandaCrown, bobombMolecule, shieldSaw, dreadMace,
    ...instruments, ...XMAS_FLOW]) KIND.set(f, "object");
  // (a shape's size, still and quiet, measured once for each screen shape: how much room it has to move in)
  const sizeOf = new Map();
  function extent(fn, aspect) {
    let x = sizeOf.get(fn);
    if (!x || Math.abs(x[2] - aspect) > 0.01 * aspect) {
      let hw = 0, hh = 0;
      for (const P of fn(quiet, 0, 0, 0)) for (const [px, py] of P) { hw = Math.max(hw, Math.abs(px)); hh = Math.max(hh, Math.abs(py)); }
      sizeOf.set(fn, (x = [hw || 0.5, hh || 0.5, aspect]));
    }
    return x;
  }
  // how a face or logo is moved now: turned by a, then moved by (dx, dy). Its room: from its size still, or the most it has
  // been seen to reach (some grow with the music)
  const seen = new Map();
  function wander(fn, kind, k, fit, aspect, bass, amt, box) {
    const [hw0, hh0] = extent(fn, aspect), ph = k * 1.7, face = kind === "face";
    let sz = seen.get(fn);
    if (!sz || sz[2] !== aspect) seen.set(fn, (sz = [hw0 * fit, hh0 * fit, aspect]));
    sz[0] = Math.max(sz[0], -box[0], box[1]); sz[1] = Math.max(sz[1], -box[2], box[3]);
    const [hw, hh] = sz;
    const aMax = Math.min(0.2, (face ? 0.12 : 0.04) * amt);
    const a = Math.max(-aMax, Math.min(aMax, aMax * (0.75 * Math.sin(t * 0.53 + ph) + (face ? 0.25 * bass * Math.sin(t * 2.1) : 0.25 * Math.sin(t * 0.21)))));
    const sa = Math.abs(Math.sin(aMax)), ca = Math.cos(aMax);
    const roomX = Math.max(0, aspect * 0.95 - (hw * ca + hh * sa) * 1.06), roomY = Math.max(0, 0.95 - (hh * ca + hw * sa) * 1.06);
    const ax = Math.min(roomX, (face ? 0.3 : 0.08) * aspect * amt), ay = Math.min(roomY, (face ? 0.2 : 0.05) * amt);
    const nod = face ? Math.min(Math.max(0, roomY - ay), 0.03 * amt) * bass : 0;
    return { a, dx: ax * (0.65 * Math.sin(t * 0.29 + ph) + 0.35 * Math.sin(t * 0.71 + 2 * ph)),
      dy: ay * (0.6 * Math.sin(t * 0.37 + 1.3 * ph) + 0.4 * Math.sin(t * 0.83 + ph)) - nod };
  }
  const boxOf = (paths) => { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const P of paths) for (const [x, y] of P) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return [x0, x1, y0, y1]; };
  const turnAll = (paths, c, s, dx, dy) => paths.map((P) => P.map(([x, y]) => [dx + x * c - y * s, dy + x * s + y * c]));
  // a theme shape (already at its size) moved by its kind; never further off the screen than it's drawn anyway: an object grows
  // no further than the screen's edge, a turn too far for the room is lessened, and a move is held at the edge
  function posed(paths, kind, fn, k, fit, aspect, bass, amt) {
    const b = boxOf(paths);
    if (b[1] < b[0]) return paths;
    const limX = Math.max(aspect * 0.98, -b[0], b[1]), limY = Math.max(0.98, -b[2], b[3]);
    if (kind === "object") {                       // (pulsing with the beat: grown evenly)
      const m = Math.max(Math.max(-b[0], b[1]) / limX, Math.max(-b[2], b[3]) / limY) || 1;
      const s = Math.max(1, Math.min(1 / m, 1 + amt * (0.05 * bass + 0.08 * kick)));
      return s === 1 ? paths : turnAll(paths, s, 0, 0, 0);
    }
    const w = wander(fn, kind, k, fit, aspect, bass, amt, b);
    const turned_ = (f) => { const o = turnAll(paths, Math.cos(w.a * f), Math.sin(w.a * f), 0, 0), q = boxOf(o);
      return { o, q, fits: q[1] - q[0] <= 2 * limX && q[3] - q[2] <= 2 * limY }; };
    let best = turned_(1);
    if (!best.fits) {                              // (as much of the turn as fits: found by halving, so it eases rather than jumps)
      let lo = 0, hi = 1; best = { o: paths, q: b };
      for (let i = 0; i < 6; i++) { const mid = (lo + hi) / 2, x = turned_(mid); if (x.fits) { lo = mid; best = x; } else hi = mid; }
    }
    const out = best.o, r = best.q;
    const dx = Math.max(-limX - r[0], Math.min(limX - r[1], w.dx)), dy = Math.max(-limY - r[2], Math.min(limY - r[3], w.dy));
    return out.map((P) => P.map(([x, y]) => [x + dx, y + dy]));
  }
  // an object's burst from behind it: its outline's reach in each of 64 directions from its middle, rays out from there as long as
  // the music in that band, and on a beat a ring of that outline going out and fading (each is the outline grown evenly)
  const BURST_N = 64, reach = new Float32Array(BURST_N), bursts = [];
  let lastBurst = -1e9;
  function burst(paths, lv, beat, alpha, amt, aspect, out, at) {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const P of paths) for (const [x, y] of P) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < x0) return at;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    reach.fill(0);
    for (const P of paths) for (let i = 0; i < P.length; i++) {           // (each line's points, and its middles: long straight edges count too)
      const [x, y] = P[i], q = P[i + 1];
      for (const [px, py] of q ? [[x, y], [(x + q[0]) / 2, (y + q[1]) / 2]] : [[x, y]]) {
        const b = Math.floor(((Math.atan2(py - cy, px - cx) / TAU + 1) % 1) * BURST_N) % BURST_N;
        reach[b] = Math.max(reach[b], Math.hypot(px - cx, py - cy));
      }
    }
    const R = Array.from(reach);
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < BURST_N; i++) {   // (a gap between parts: its neighbours' reach)
      if (R[i] > 0) continue;
      const l = R[(i + BURST_N - 1) % BURST_N], r = R[(i + 1) % BURST_N];
      R[i] = l && r ? (l + r) / 2 : l || r;
    }
    const sm = R.map((r, i) => Math.max(r, 0.5 * (R[(i + BURST_N - 1) % BURST_N] + R[(i + 1) % BURST_N])));   // (smoothed, never inside it)
    const dir = (i) => (i + 0.5) / BURST_N * TAU;
    if (beat > 0.5 && t - lastBurst > 0.3) { bursts.push(t); lastBurst = t; if (bursts.length > 3) bursts.shift(); }
    let n = at;
    for (let i = 0; i < BURST_N; i++) {
      const r0 = sm[i] * 1.06 + 0.015, L = (0.02 + 0.2 * band(lv, Math.abs(i / (BURST_N / 2) - 1)) ** 1.3) * amt;
      n = thick([[cx + r0 * Math.cos(dir(i)), cy + r0 * Math.sin(dir(i))], [cx + (r0 + L) * Math.cos(dir(i)), cy + (r0 + L) * Math.sin(dir(i))]],
        0.0035, aspect, alpha * 0.55, out, n);
    }
    for (let j = bursts.length - 1; j >= 0; j--) {
      const age = (t - bursts[j]) / 0.8;
      if (age >= 1 || age < 0) { if (age >= 1) bursts.splice(j, 1); continue; }
      const g = 1.08 + 0.55 * amt * age, ring_ = [];
      for (let i = 0; i <= BURST_N; i++) { const m = i % BURST_N; ring_.push([cx + sm[m] * g * Math.cos(dir(m)), cy + sm[m] * g * Math.sin(dir(m))]); }
      n = thick(ring_, 0.004, aspect, alpha * 0.6 * (1 - age), out, n);
    }
    return n;
  }
  let shapeA = 0, shapeB = 0, shapeMix = 1, mapA = 5, mapB = 5, mapMix = 1, quick = false, quickMap = false;   // (quick: picked by hand, 2026-12-11)
  // rainbow: whose turn it is; spin: how fast the colour wheel turns (slow in a colour map's turn)
  // ---- the new kinds of motion (FAMILY, in the warp; 2026-12-10): each its kind (k), whether it reflects the picture
  // (a fractal's and the many-sliced kaleidoscope's do: never over a theme's own shape or a lettered logo, as the mirror
  // and kaleidoscope), and its numbers, new each time it comes up (gen). VIZ_NAMES.motions names them after MOTIONS'.
  const rr = (a, b) => a + Math.random() * (b - a), sgn = () => (Math.random() < 0.5 ? -1 : 1);
  const JULIA = [[-0.745, 0.113], [-0.8, 0.156], [0.285, 0.01], [-0.4, 0.6], [-0.70176, -0.3842], [0.355, 0.355], [-0.54, 0.54]];
  const FAMS = [
    { k: 1, gen: () => [Math.floor(rr(6, 36)), rr(0.002, 0.006) * sgn(), rr(-0.005, 0.005), 0] },                        // tiles
    { k: 2, gen: () => [Math.floor(rr(20, 70)), rr(0.004, 0.01), rr(0.5, 2), rr(-0.003, 0.003)] },                         // mosaic rings
    { k: 3, refl: true, gen: () => { const j = JULIA[Math.floor(Math.random() * JULIA.length)]; return [j[0] + rr(-0.02, 0.02), j[1] + rr(-0.02, 0.02), rr(0.022, 0.036) * sgn(), rr(2.2, 3)]; } },   // fractal
    { k: 4, gen: () => [Math.floor(rr(12, 36)), rr(0.002, 0.006) * sgn(), 0, 0] },                                        // stepped rings
    { k: 5, gen: () => [rr(0.01, 0.03), rr(0.02, 0.06), rr(-0.002, 0.002), 0] },                                           // sand
    { k: 6, gen: () => [rr(0.12, 0.27), 0, rr(0.01, 0.025), rr(-0.5, 0.5)] },                                              // floor
    { k: 7, gen: () => [rr(0.9, 1.2), rr(0.003, 0.006) * sgn(), rr(5, 12), 0] },                                           // sphere
    { k: 8, gen: () => [rr(1.04, 1.44), Math.floor(rr(8, 24)), rr(3, 9), 1] },                                             // waterfall
    { k: 8, gen: () => [rr(1.04, 1.44), Math.floor(rr(8, 24)), rr(3, 9), -1] },                                            // fountain
    { k: 9, gen: () => [Math.floor(rr(2, 6)), rr(0, TAU), 0, 0] },                                                          // splitting
    { k: 10, refl: true, gen: () => [[3, 4, 5, 7, 8, 10, 12][Math.floor(Math.random() * 7)], rr(0.975, 0.995), rr(-0.2, 0.2), 0] },   // kaleidoscope, many slices
    { k: 11, gen: () => [Math.floor(rr(2, 11)), rr(6, 26), rr(0.004, 0.014), rr(0.004, 0.014)] },                          // crossed swirls
    // (the streams (STREAM, in the warp), 2026-12-20)
    { k: 12, gen: () => [rr(0, Math.PI), rr(0.004, 0.01), rr(0.001, 0.003) * sgn(), rr(-0.06, 0.06)] },                     // parting
    { k: 13, gen: () => [Math.floor(rr(3, 13)), rr(0.006, 0.016), rr(-0.004, 0.004), rr(-0.3, 0.3)] },                     // rays
    { k: 14, gen: () => [rr(0.0014, 0.003), rr(4, 8), rr(6, 12), rr(0.0015, 0.006)] },                                    // currents
    { k: 15, gen: () => [rr(0.0014, 0.003) * sgn(), rr(0, TAU), rr(0, TAU), rr(0.002, 0.007)] },                            // eddies
    { k: 16, gen: () => [rr(0, Math.PI), rr(0.004, 0.011), rr(0.0005, 0.0015), rr(-0.08, 0.08)] },                            // pull
    { k: 17, gen: () => [Math.floor(rr(2, 6)), rr(0.006, 0.015), rr(3, 9) * sgn(), rr(0.002, 0.006) * sgn()] },            // spiral stream
    { k: 18, gen: () => [rr(0.0014, 0.0035), rr(4, 10), rr(0.001, 0.003), rr(4, 9)] },                                      // shear
    // (2026-12-21)
    { k: 19, gen: () => [rr(0, TAU), rr(0.002, 0.0045), rr(0.0008, 0.002), rr(-0.05, 0.05)] },                              // drift
    { k: 20, gen: () => [rr(6, 16), rr(0.006, 0.018) * sgn(), rr(0.3, 1), rr(0, 0.004)] },                                 // turning rings
    { k: 21, gen: () => [rr(0, TAU), rr(0.0008, 0.002) * sgn(), rr(0.12, 0.3), rr(0.003, 0.008)] },                        // orbit pull
    { k: 22, refl: true, gen: () => [0, rr(0.985, 1.0), rr(0.03, 0.12) * sgn(), 0] },                                      // four-way mirror
    { k: 23, refl: true, gen: () => [rr(-0.004, 0.004), rr(0.985, 1.0), 0, rr(0.0005, 0.002) * sgn()] },                     // top and bottom mirror
  ];
  const BASIC_GEN = () => [rr(0.97, 1.02), rr(-0.02, 0.02), rr(-0.08, 0.08), 0];   // (a second motion that's just a zoom, turn and swirl)
  const MIXES = [() => [rr(0.1, 0.4), rr(5, 15), 0, 0], () => [Math.floor(rr(2, 5)), 0, rr(-0.3, 0.3), 0], () => [rr(8, 22), 0, rr(-1.5, 1.5), 0],
    () => [rr(0.25, 0.45), rr(0.2, 0.4), 0, 0], () => [rr(2, 6), rr(0.08, 0.2), rr(-1, 1), 0], () => [rr(0.2, 0.45), 0, 0, 0],
    () => [rr(2, 5), 0, rr(0, 0.4), 0], () => [rr(2, 5), 0, 0, 0], () => { const a = rr(0.15, 0.3); return [a, a + rr(0.12, 0.25), 0, 0]; },
    () => [rr(0.1, 0.22), 0, sgn(), 0], () => [rr(0.3, 0.7), 0, 0, 0], () => [rr(0.08, 0.2), 0, 0, 0], () => [rr(0.15, 0.4), rr(4, 10), 0, 0]];
  const HELD_BASE = M({ zoom: 0.995, rot: 0.002 });                   // (under a kind of motion held in Settings)
  // Moods (Settings › Flow › Mood, 2026-12-10, after G-Force's themes): which motions (MOTIONS' and FAMS'), particles and
  // colour maps come up, how often a new kind of motion does (odds), how fast, how many particles at most and how far apart
  const ALL = (n) => Array.from({ length: n }, (_, i) => i);
  // (each part's own change time, 2026-12-11, the user's, after G-Force's: Shape/Motion/Colours/Particles Change Every,
  // seconds; 0 as Change Every says)
  const every = (k, lo, hi) => (+F0()[k] > 0 ? +F0()[k] : VizCfg.every(lo, hi));
  const F0 = () => VizCfg.c.flow;
  const FEELS = {
    any: { motions: ALL(MOTIONS.length), fams: ALL(FAMS.length), odds: 0.6, speed: 1, parts: ALL(PARTS.length), lights: ALL(LIGHTS.length), most: 2, gap: 1, maps: null },
    calm: { motions: [0, 3, 4, 10, 14, 15, 16], fams: [1, 6, 7, 8, 12, 14, 15, 16, 18], odds: 0.6, speed: 0.7, parts: [1, 2, 6, 8, 17, 18, 20, 24], lights: [2, 3], most: 1, gap: 1.6, maps: [0, 1, 2, 4, 7, 16, 17, 18] },
    intense: { motions: [1, 2, 5, 6, 9, 11, 13, 17], fams: [0, 3, 4, 5, 9, 11, 13, 16, 17], odds: 0.6, speed: 1.3, parts: [0, 3, 4, 5, 9, 10, 12, 13, 15], lights: [0, 1], most: 3, gap: 0.6, maps: [3, 6, 8, 9, 10, 11, 12, 14, 20, 21] },
    kaleido: { motions: [7, 8, 12, 13, 11], fams: [10, 0, 2], odds: 0.55, speed: 1, parts: [3, 4, 7, 8, 15, 21, 23], lights: [0, 3], most: 2, gap: 1, maps: null },
    fractal: { motions: [7, 0, 2], fams: [2, 3, 10, 11, 1], odds: 0.65, speed: 0.9, parts: [6, 7, 16, 21], lights: [3], most: 1, gap: 1.2, maps: null },
    space: { motions: [0, 1, 2, 14, 17], fams: [5, 6, 3, 13, 15, 17], odds: 0.5, speed: 0.9, parts: [0, 4, 5, 8, 11, 18, 19, 25], lights: [2, 3], most: 2, gap: 1, maps: [1, 4, 6, 7, 13, 15] },
    // (later on 2026-12-10, after G-Force's Infernal and Voltage themes)
    infernal: { motions: [1, 2, 4, 6, 10, 16], fams: [2, 4, 8, 11, 12, 13, 14], odds: 0.55, speed: 1.15, parts: [0, 10, 12, 16], lights: [1], most: 2, gap: 0.8, maps: [3, 12, 14, 20] },
    voltage: { motions: [1, 5, 6, 9, 11, 13], fams: [0, 3, 9, 11, 13, 17], odds: 0.55, speed: 1.2, parts: [3, 15, 21, 22, 23], lights: [0, 1, 3], most: 2, gap: 0.7, maps: [4, 6, 7, 13, 21] },
    // (In The Club, 2026-12-11, after G-Force's: tunnels, spins and pinwheels, beams and stars, rings and dots in neon)
    club: { motions: [0, 1, 3, 5, 9, 13], fams: [0, 3, 9, 11, 13, 17], odds: 0.5, speed: 1.2, parts: [3, 13, 15, 20, 21, 23], lights: [0, 2], most: 2, gap: 0.8, maps: [6, 8, 10, 11, 13, 21] },
  };
  const lights = []; let nextLight = 35;
  // (a particle or light layer's fade: in and out over its life; one held, in over 1.5 s and staying; either, once let
  // go (out), out over 1.5 s)
  const layerFade = (q, since, age) => {
    let f = q.held ? Math.min(1, since / 1.5) : Math.max(0, Math.min(1, age / 0.12, (1 - age) / 0.2));
    if (q.out != null) f = Math.min(f, Math.max(0, 1 - (t - q.out) / 1.5));
    return f;
  };
  // (particles only a theme's: the crosshairs sweeping about, Command & Conquer's)
  const PART_THEME = { [PARTS.findIndex((x) => x.name === "crosshairs")]: "cnc" };                    // (the light layers up: as parts)
  let targetBase = MOTIONS[0], famNow = -1, famPend = -1, famW = 0, famTo = 0, famP = [0, 0, 0, 0], moodSpeed = 1;
  let mixK = 0, mixP = [0, 0, 0, 0], fam2 = -1, fam2P = [1, 0, 0, 0], mixW = 0, mixTo = 0, mixEnd = 0, nextMix = 50;
  let bendK = 1, bendPend = -1, bendAmt = 0, bendTo = 0;
  // (the background, as the bends: bgK 1-3, faded out before another comes in; flash: the beat's brightening, eased in,
  // three a second at most, as much as Flash On The Beat says)
  let bgK = 0, bgPend = -1, bgAmt = 0, bgTo = 0, bgWas = null, flash = 0, flashTo = 0, flashAt = -9, swell = 0, breath = 0;
  const BG_KINDS = { black: 0, glow: 1, deep: 2, sky: 3 }, FLASH = { off: 0, gentle: 0.1, strong: 0.35 }, KICK = { off: 0, gentle: 0.3, strong: 1 };
  // Off-Centre Scenes (later on 2026-12-10, the user's: not every scene centred): with each new motion, where it's
  // about: the middle (two in five), a side, above or below, a corner, or wandering slowly. The usual shapes go there
  // too; a theme's own shape, and while a rigid face is due, up or fading (bend), it all comes back to the middle
  let focX = 0, focY = 0, focTo = [0, 0], focWander = false, focAmt = 0;
  const focPick = () => {
    const r = Math.random(); focWander = false;
    if (r < 0.4) focTo = [0, 0];
    else if (r < 0.6) focTo = [sgn() * rr(0.15, 0.24), rr(-0.04, 0.04)];
    else if (r < 0.72) focTo = [rr(-0.05, 0.05), sgn() * rr(0.12, 0.18)];
    else if (r < 0.87) focTo = [sgn() * rr(0.14, 0.22), sgn() * rr(0.1, 0.16)];
    else { focWander = true; focTo = [0, 0]; }
  };
  let driftOn = false, driftT0 = 0, driftLen = 12, nextDrift = 70, driftP = [0, 0, 0, 0, 0, 0];
  // a usual motion with its own numbers this time: each part somewhat more or less, turning either way (mirror and
  // kaleidoscope kept as they are)
  const vary = (m) => {
    const o = M(m), f = () => 0.7 + 0.6 * Math.random(), turn = sgn();
    o.zoom = 1 + (m.zoom - 1) * f();
    for (const k of ["rot", "swirl", "twin", "arms"]) o[k] = m[k] * f() * turn;
    for (const k of ["ripple", "bulge", "wave", "breathe"]) o[k] = m[k] * f();
    o.drift = [m.drift[0] * f(), m.drift[1] * f()];
    return o;
  };
  const famNext = (i) => { if (famW < 0.02) { famNow = i; famP = FAMS[i].gen(); famPend = -1; famTo = 1; } else { famPend = i; famTo = 0; } };
  const ease3 = (x) => x * x * (3 - 2 * x);
  // The abstract shapes' lines: x, y, how bright, how far across (-1..1). One shape melts into the next (melted): every
  // line's points slide from where they were to where they're going, as G-Force's do, over up to 9 s. lastLines: those last
  // drawn, so a change in the middle of a melt starts from what's showing (frozen); airyNow: how abstract it is now, eased
  const wireVerts = new Float32Array(16000 * 4), wireStrip = make("Buffer"), blendMax = gl.getExtension("EXT_blend_minmax");
  const AIRY_LONG = 0.5;                                  // (how much of the fading the abstract shapes' trails are spared)
  let airyNow = 0, meltFor = 2.5, lastLines = null, lastMid = false, frozen = null, wasB = -1, kindsWas = "", pace = 1;
  const meltable = (P) => P.length > 0 && P.length <= 8 && P.every((L) => L.length >= 24);
  const evenly = (P, N) => {                               // (a line as N + 1 points, however many it had)
    if (P.length === N + 1) return P;
    const out = [], n = P.length - 1;
    for (let i = 0; i <= N; i++) { const f = (i / N) * n, k = Math.min(n - 1, Math.floor(f)), g = f - k, a = P[k], b = P[k + 1]; out.push([a[0] + (b[0] - a[0]) * g, a[1] + (b[1] - a[1]) * g]); }
    return out;
  };
  // (A: [line, how bright] each, B: lines. Fewer lines on one side: each stands in for several of the other's, sharing its light)
  function melted(A, B, m) {
    const N = lite ? 120 : 240, n = Math.max(A.length, B.length), out = [], shareA = A.length / n, shareB = B.length / n, a = A.map((x) => evenly(x[0], N)), b = B.map((x) => evenly(x, N));
    for (let i = 0; i < n; i++) {
      const p = a[i % A.length], q = b[i % B.length], L = [];
      for (let k = 0; k <= N; k++) L.push([p[k][0] + (q[k][0] - p[k][0]) * m, p[k][1] + (q[k][1] - p[k][1]) * m]);
      out.push([L, A[i % A.length][1] * shareA * (1 - m) + shareB * m]);
    }
    return out;
  }
  function wireLine(pts, hw, aspect, alpha, at) {
    const out = wireVerts; let n = at;
    if (n + 8 * pts.length + 8 > out.length) return at;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      let dx = b[0] - a[0], dy = b[1] - a[1]; const l = Math.hypot(dx, dy) || 1; dx *= hw / l; dy *= hw / l;
      const x = (p[0] - dy) / aspect, y = p[1] + dx;
      if (i === 0 && n) { out[n] = out[n - 4]; out[n + 1] = out[n - 3]; out[n + 2] = out[n + 3] = 0; out[n + 4] = x; out[n + 5] = y; out[n + 6] = out[n + 7] = 0; n += 8; }
      out[n] = x; out[n + 1] = y; out[n + 2] = alpha; out[n + 3] = 1;
      out[n + 4] = (p[0] + dy) / aspect; out[n + 5] = p[1] - dx; out[n + 6] = alpha; out[n + 7] = -1; n += 8;
    }
    return n;
  }
  const partVerts = new Float32Array(24000 * 3), syNow = new Float32Array(18); let symAt = 0;   // (symAt: which of the kaleidoscope's slices is next)
  let hue = Math.random(), hueVel = 0, cyc = 0, mood = [...COLOURS], moodTo = COLOURS, rainbow = false, spin = 0.15;
  let shapeC = -1, cMix = 0, cOn = false, cWant = false;        // (a second shape, now and then)
  let nextShape = 0, nextMotion = 0, nextMap = 0, kick = 0, kickTo = 0, cur = 0, fresh = true;   // (0: picked on the first frame, at random, 2026-12-11; it always began on the ring, the tunnel and map 5)
  // (the shapes shown before, for the back button (2026-11-11); shapeBack: one asked back; onShape: told each change)
  const shapeHist = []; let shapeBack = -1, onShape = null;
  const pick = (n, not) => { let k; do k = Math.floor(Math.random() * n); while (k === not && n > 1); return k; };
  // sparks: thrown out on a beat, slowing, fading
  const sparks = [];
  let sparkAt = -9;
  // the song's title: drawn once into a texture, stamped in for a few seconds
  const tc = document.createElement("canvas");
  // (drawn at twice or four times the points where it's shown that large, 2026-12-19: opts.fine, 1 a phone, 2 a PC)
  const TS = opts && opts.fine ? (opts.fine > 1 ? 4 : 2) : 1;
  tc.width = 512 * TS; tc.height = 256 * TS;
  const tg = tc.getContext("2d");
  if (TS > 1) tg.scale(TS, TS);
  const titleTex = texture(512 * TS, 256 * TS);
  let cornerInfo = false;   // (the song's details are showing in the full-screen corner: viz.js, tvviz.js)
  const song = { stage: 0, waited: 0, held: 0, melt: 1, fxIn: 0, fxOut: 0 };   // (where the title and cover are: vizSongStep, vizset.js; fx: their effects)
  // (gate(visible): asked as they're about to come in; false, they've been seen this play: they stay out. viz.js, tvviz.js)
  let gate = null, lastFx = -1;
  const still = () => { try { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; } };
  const fxPick = () => { lastFx = vizSongFx(VizCfg.c.flow, lastFx, Math.random(), still()); return lastFx; };
  // the song's cover: from Now Playing's picture once it's loaded
  const artTex = texture(1, 1);
  // (Pictures Drift Through's loader of Thunderstorm's pictures went in the audit of 11 Dec: unreachable since they left
  // Flow on 2026-12-10, the user's. Only the cover drifts through now)
  let artOk = false, artImg = null;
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
      while (s.length > 1 && tg.measureText(s + "\u2026").width > max) s = s.slice(0, -1);
      return s + "\u2026";
    };
    const a = fit(name || "", 64, 700, 470);
    for (let i = 0; i < 2; i++) tg.fillText(a, 256, artist ? 104 : 128);   // (twice: a deeper glow)
    if (artist) { const b = fit(artist, 36, 500, 450); for (let i = 0; i < 2; i++) tg.fillText(b, 256, 172); }
    gl.bindTexture(gl.TEXTURE_2D, titleTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tc);
    song.stage = 1; song.waited = 0; song.melt = 1;   // A track change restarts the wait before anything enters the trails.
  }

  const lvS = new Float32Array(64); let eS = 0, bassS = 0;
  function draw(lv, beat) {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now; t += dt;
    const w = canvas.width, h = canvas.height, aspect = w / h;
    aspectNow = aspect;
    size(w, h);
    let e = 0, bass = 0;
    for (let i = 0; i < 64; i++) e += lv[i];
    e /= 64;
    for (let i = 0; i < 6; i++) bass += lv[i];
    bass /= 6;
    // (the shapes get the music eased, quick up and slower down, 2026-12-21, the user's "get rid of stuttery movements": fed
    // each frame's raw levels, the older shapes (the scope, ring, arcs, corona...) jittered with every flicker of every band.
    // Flash On The Beat's Strong has them raw, as before)
    const rawOn = VizCfg.c.flow.flash === "strong", su = 1 - Math.exp(-dt / 0.06), sd = 1 - Math.exp(-dt / 0.2);
    for (let i = 0; i < 64; i++) lvS[i] = rawOn ? lv[i] : lvS[i] + (lv[i] - lvS[i]) * (lv[i] > lvS[i] ? su : sd);
    eS = rawOn ? e : eS + (e - eS) * (e > eS ? su : sd); bassS = rawOn ? bass : bassS + (bass - bassS) * (bass > bassS ? su : sd);

    // (how loud it is, for how bright the lines are drawn and how long the trails last: following the song over a second or
    // so, 2026-12-20. Beat by beat, both at once, the whole picture swelled and sank with every kick. Flash On The Beat's
    // Strong has it as it was)
    // (breath: the bass for the Breathing motion, the same way: it lunged on every kick)
    if (VizCfg.c.flow.flash === "strong") { swell = e; breath = bass; }
    else { swell += (e - swell) * (1 - Math.exp(-dt / (e > swell ? 0.5 : 1.2))); breath += (bass - breath) * (1 - Math.exp(-dt / 0.6)); }
    const F = VizCfg.c.flow, fShape = typeof vizHolyHid === "function" && vizHolyHid("shape", F.shape) ? -1 : F.shape;   // (a Christian shape held, hidden: changing)
    // changes, now and then (and sooner on a big beat); or held to the one chosen
    if (beat > 0.8 && VizCfg.c.every === 0 && t > nextShape - 6) nextShape = t;
    const th = typeof VizTheme !== "undefined" ? VizTheme.now() : null, ex = th && VizTheme.also ? VizTheme.also() : null;
    const tid = th ? th.id + (ex ? "+" + ex.id : "") + (VizTheme.uses("shapes") ? "" : "~") : null, xmas = !!th && VizTheme.uses("colours") && F.palette < 0, shapes = pool(F, th && th.id, ex && ex.id);
    // (one just ticked in the menu: it, now; the list changed and the one up not in it: another from it)
    const mine = fShape < 0 ? ticked(F) : null, tickedNow = vizPoolNew(tickSt, mine);
    // (one tapped in the menu, ticked or not, 2026-12-03: it now, the ticks as they were; a shape's turn while they
    // change, held while one's held, till that changes; VizVisit)
    const vk = VizVisit.take("flow"), vs = Number(vk), sig = vizVisitSig(F, "shape");
    if (vk !== undefined && vs >= 0 && vs < SHAPES.length) {
      visit = vs; visitFor = sig; shapeBack = -1; nextShape = t + every("shapeEvery", 15, 30);
      if (shapeB !== vs) { shapeA = shapeB; shapeB = vs; shapeMix = 0; quick = true; cOn = false; if (onShape) onShape(shapeB); }
    } else if (visit >= 0 && visitFor !== sig) visit = -1;
    if (mine && tickedNow != null) { shapeBack = tickedNow; nextShape = t; }
    else if (mine && !mine.includes(shapeB) && shapeB !== visit && shapeBack < 0 && t < nextShape - 0.5) nextShape = t;
    if (tid !== wasTheme) {                                      // a theme on, off or another: its shapes (or the usual) now
      if (fShape < 0 && !shapes.includes(shapeB) && shapeB !== visit) nextShape = t;
      if (shapeC >= 0 && !shapes.includes(shapeC)) cOn = false;
      wasPal = tid ? VizTheme.palNow || th.id : null;
      if (tid) themeTex = themeMap(wasPal);
      themeOld = null; palMix = 1;
      wasTheme = tid;
    }
    const palId = tid ? VizTheme.palNow || th.id : null;
    if (palId && palId !== wasPal) { themeOld = themeTex; themeTex = themeMap(palId); wasPal = palId; palMix = 0; }
    palMix = Math.min(1, palMix + dt / 4);
    // (Real-World Objects, Patterns And Solids or Theme Shapes In Flow, changed: a shape from the new list, now)
    const kindsNow = F.things + "|" + F.figures + "|" + F.themeObjects;
    if (kindsNow !== kindsWas) { if (kindsWas && fShape < 0 && !mine && visit < 0 && !shapes.includes(shapeB)) nextShape = t; kindsWas = kindsNow; }
    xmasMix = Math.max(0, Math.min(1, xmasMix + (xmas ? dt : -dt) / 2));
    if (fShape >= 0 && fShape < SHAPES.length && shapeB !== fShape && visit < 0) { shapeA = shapeB; shapeB = fShape; shapeMix = 0; quick = true; cOn = false; }
    if (t >= nextShape) {
      if (fShape < 0) {
        visit = -1;
        // (Theme Shapes In Flow, Now And Then: one of the theme's after every four of the usual; `some`: that's how it is now)
        const some = !!th && F.themeObjects === "some" && !mine;
        const back = shapeBack >= 0 && shapes.includes(shapeBack) ? shapeBack : -1; shapeBack = -1;
        if (back < 0) { shapeHist.push(shapeB); if (shapeHist.length > 40) shapeHist.shift(); }
        shapeA = shapeB; shapeB = back >= 0 ? back : some && themeTurn ? pickOf(shapes, shapeA) : deal(shapes, shapeA, mine ? null : RARE, mine ? null : (k) => oddsOf(F, k)); shapeMix = 0; quick = back >= 0;   // (the candle ticked: as often as the rest)
        if (some && themeTurn) { themeTurn = false; sinceTheme = 0; } else themeTurn = some && ++sinceTheme >= 4;
        if (onShape) onShape(shapeB);
      }
      nextShape = t + (F.themeObjects === "some" && !mine && fShape < 0 && solo(shapeB) ? Math.min(14, every("shapeEvery", 15, 30)) : every("shapeEvery", 15, 30));
      meltFor = Math.max(2.5, Math.min(9, (nextShape - t) * 0.4));
      cWant = Math.random() < 0.35;                              // a second shape with it, a third of the time (once the change is done)
      cOn = false;                                               // (the last second shape goes first: never three at once)
    }
    if (!F.second) cOn = cWant = false;
    // (Which Second Shape, 2026-12-11, the user's, after G-Force's control panel: one held goes with every shape but itself,
    // coming in once the shape's change is done, as ever; -1, one now and then that goes with it)
    // (audit 18 Dec, heldOf: a whole number in the list, or -1 (the usual, changing). A fraction (2.5, only from a
    // hand-made settings save) passed the old tests and then named nothing in the list: an error every frame, Flow blank)
    const heldOf = (v, n) => { v = +v; return v >= 0 && v < n && v === Math.floor(v) ? v : -1; };
    const s2 = F.second ? heldOf(F.shape2, SHAPES.length) : -1;
    if (s2 >= 0) {
      cWant = false;
      if (shapeC === s2) cOn = shapeB !== s2;
      else if (shapeC >= 0) cOn = false;                         // (another going first)
      else if (shapeMix >= 1 && cMix === 0 && shapeB !== s2) { shapeC = s2; cOn = true; }
    }
    if (cWant && shapeMix >= 1 && cMix === 0) {                  // (one that goes with the shape up now, if there is one)
      cWant = false;
      const ok = shapes.filter((k) => goesWith(shapeB, k));
      if (ok.length) { shapeC = pickOf(ok); cOn = true; }
    }
    if (shapeC >= 0 && shapeC !== s2 && !goesWith(shapeB, shapeC)) cOn = false;
    const one0 = apart(shapeA, shapeB);
    cMix = Math.max(0, Math.min(1, cMix + (cOn && shapeC >= 0 ? dt / 3 : -dt / 0.6)));
    if (!cOn && cMix === 0) shapeC = -1;
    // (the Mood: which come up, and how fast)
    const feel = FEELS[F.mood] || FEELS.any;
    moodSpeed += (feel.speed - moodSpeed) * (1 - Math.pow(0.5, dt / 2));
    // (a motion held in Settings: one of MOTIONS, or one of the new kinds (after them), over a gentle zoom)
    const famHeld = F.motion >= MOTIONS.length && F.motion < MOTIONS.length + FAMS.length ? F.motion - MOTIONS.length : -1;
    if (F.motion >= 0) { target = targetBase = famHeld >= 0 ? HELD_BASE : MOTIONS[F.motion] || target; }
    if (famHeld >= 0) { if (famNow !== famHeld && famPend !== famHeld) famNext(famHeld); }
    else if (F.motion >= 0) { famTo = 0; famPend = -1; }
    if (t >= nextMotion) {
      if (F.motion < 0) {                                        // (no mirror or kaleidoscope picked while a theme's own shape is up: see flat, below)
        const fams = feel.fams.filter((i) => i !== famNow && !(solo(shapeB) && FAMS[i].refl));
        if (fams.length && Math.random() < feel.odds) famNext(fams[Math.floor(Math.random() * fams.length)]);   // (a new kind, over the usual)
        else {
          famTo = 0; famPend = -1;
          let ok = feel.motions.map((i) => MOTIONS[i]).filter((m) => m !== targetBase && !(solo(shapeB) && (m.kal || m.mir)));
          if (!ok.length) ok = MOTIONS.filter((m) => m !== targetBase && !(solo(shapeB) && (m.kal || m.mir)));
          targetBase = ok[Math.floor(Math.random() * ok.length)];
          target = vary(targetBase);                             // (its own numbers this time)
        }
        focPick();
      }
      nextMotion = t + every("motionEvery", 14, 28);
    }
    famW = Math.max(0, Math.min(1, famW + (famTo ? dt : -dt) / (famHeld >= 0 ? 4 : 4 + 3 * airyNow)));
    if (famPend >= 0 && famW === 0) { famNow = famPend; famP = FAMS[famNow].gen(); famPend = -1; famTo = 1; }
    // (sand: the same grains from one frame to the next, 2026-12-21: new ones each frame fizzed, the user's "stuttery")
    // now and then (every 40-90 s, for 18-32 s) a second motion in part of the screen (Two Motions At Once)
    // (Which Two Motions, 2026-12-11: one held stays up, the part of the screen it's in that one, a new second motion
    // in it now and then; the one up first fading if it's another)
    const splitHeld = F.mixes ? heldOf(F.split, MIXES.length) : -1;
    const mixNew = (k) => {
      mixK = k; mixP = MIXES[mixK]();
      const ok = [-1].concat(feel.fams.filter((i) => i !== famNow && !(solo(shapeB) && FAMS[i].refl)));
      fam2 = ok[Math.floor(Math.random() * ok.length)]; fam2P = fam2 < 0 ? BASIC_GEN() : FAMS[fam2].gen();
      mixTo = 1; mixEnd = t + rr(18, 32);
    };
    if (splitHeld >= 0) {
      if (mixK !== splitHeld && mixW > 0) mixTo = 0;
      else if (mixW === 0 && (!mixTo || mixK !== splitHeld)) mixNew(splitHeld);
      else { mixTo = 1; mixEnd = t + 8; }                       // (let go: gone in 8 s at most)
    } else if (!F.mixes || F.motion >= 0) mixTo = 0;
    else if (!mixTo && mixW === 0 && t >= nextMix) mixNew(Math.floor(Math.random() * MIXES.length)); else if (mixTo && t >= mixEnd) { mixTo = 0; nextMix = t + rr(40, 90) * Math.max(0.3, Math.min(3, +F.mixEvery || 1)); }   // (How Often Two Motions)
    mixW = Math.max(0, Math.min(1, mixW + (mixTo ? dt : -dt) / 3));
    // the colours' turns: a colour map's own colours, or rainbow (alternating, or one of them)
    const wantRainbow = F.colours === "rainbow" ? true : F.colours === "palette" ? false : null;
    const turn = t >= nextMap;
    if (turn || (wantRainbow !== null && wantRainbow !== rainbow)) {
      rainbow = wantRainbow != null ? wantRainbow : !rainbow;
      moodTo = rainbow ? MOODS[Math.floor(Math.random() * MOODS.length)] : COLOURS;
      if (turn) nextMap = t + every("colourEvery", 20, 35);
      if (turn && F.palette < 0) {
        mapA = mapB;
        do mapB = pick(maps.length, mapA); while ((!rainbow && RAINBOW_MAPS.includes(mapB)) || (feel.maps && !feel.maps.includes(mapB)) || (!feel.maps && !F.lightMaps && LIGHT_MAPS.includes(mapB)));   // (the Mood's maps: each has two or more of the plain ones)
        mapMix = 0;
      }
      if (turn) {                                                // (Colour Bends: two turns in five, the map bent one of four ways)
        const k = F.colourBends !== false && Math.random() < 0.4 ? 1 + Math.floor(Math.random() * 4) : 0;
        if (!k) { bendTo = 0; bendPend = -1; } else if (bendAmt < 0.02) { bendK = k; bendTo = 1; bendPend = -1; } else { bendPend = k; bendTo = 0; }
      }
    }
    if (F.colourBends === false) { bendTo = 0; bendPend = -1; }
    // (Which Colour Bend, 2026-12-11: one held stays, 1-4 as bent() in SHOW)
    const bendHeld = F.colourBends !== false && F.bend >= 1 && F.bend <= 4 ? +F.bend : 0;
    if (bendHeld) { if (bendK === bendHeld) { bendTo = 1; if (bendPend > 0) bendPend = -1; } else if (bendAmt < 0.02) { bendK = bendHeld; bendTo = 1; bendPend = -1; } else { bendPend = bendHeld; bendTo = 0; } }
    if (fresh) {                                                 // (the first frame: the shape, motion and colours just picked, at once)
      fresh = false; shapeA = shapeB; shapeMix = 1; mapA = mapB; mapMix = 1; mood = [...moodTo];
      motion = { ...target, drift: [...(target.drift || [0, 0])] }; if (famTo) famW = 1;
    }
    // the background: a new one with each colour turn on Any, else the one picked; none on a light map
    const bgSet = F.background || "any";
    if (bgSet !== bgWas || turn) {
      const k = bgSet === "any" ? [0, 0, 1, 2, 3][Math.floor(Math.random() * 5)] : BG_KINDS[bgSet] || 0;
      if (bgSet !== bgWas || bgSet === "any") { if (!k) { bgTo = 0; bgPend = -1; } else if (bgAmt < 0.02) { bgK = k; bgTo = 1; bgPend = -1; } else if (k !== bgK) { bgPend = k; bgTo = 0; } else bgTo = 1; }
      bgWas = bgSet;
    }
    const lightNow = LIGHT_MAPS.includes(mapB) || (mapMix < 1 && LIGHT_MAPS.includes(mapA));
    bgAmt = Math.max(0, Math.min(1, bgAmt + (bgTo && !lightNow ? dt : -dt) / 3));
    if (bgPend > 0 && bgAmt === 0) { bgK = bgPend; bgPend = -1; bgTo = 1; }
    bendAmt = Math.max(0, Math.min(1, bendAmt + (bendTo ? dt : -dt) / 4));
    if (bendPend > 0 && bendAmt === 0) { bendK = bendPend; bendPend = -1; bendTo = 1; }
    if (F.palette >= 0 && mapB !== F.palette && F.palette < maps.length) { mapA = mapB; mapB = F.palette; mapMix = 0; quickMap = true; }
    spin += ((rainbow ? 1 : 0.15) - spin) * (1 - Math.pow(0.5, dt / 1.5));
    // the colours: always turning, faster with the music; a beat spins them (and it settles).
    // At colour speed 0 they go back to the palette's own.
    const moodEase = 1 - Math.pow(0.5, dt / 1.5);
    const mt = xmas ? XMAS_MOOD : moodTo;
    for (let i = 0; i < 3; i++) mood[i] += (mt[i] - mood[i]) * moodEase;
    // (a beat's spin held to 1.2 a second unless Flash On The Beat's Strong: big ones whipped the colours round, strobing)
    const flashAmt = FLASH[F.flash] !== undefined ? FLASH[F.flash] : FLASH.gentle;
    hueVel = hueVel * Math.pow(0.15, dt) + beat * 2.5 * spin * F.hueSpeed * (flashAmt ? 1 : 0.4);
    if (flashAmt < FLASH.strong) hueVel = Math.min(hueVel, 1.2);
    if (F.hueSpeed > 0 && !xmas) hue = (hue + ((0.15 + 0.9 * e) * spin * F.hueSpeed + hueVel) * dt) % TAU;
    else hue += ((hue > Math.PI ? TAU : 0) - hue) * moodEase;
    // (the bands' pace: a round in about 8 s, 2026-12-20; it was nearly one a second with a loud song, so whatever was lit
    // right through pulsed with it)
    cyc = (cyc + (0.05 + 0.2 * swell) * dt) % 1;
    // (one picked by hand comes in quickly, in 0.8 s, 2026-12-11, after G-Force's: the usual change takes 2.5)
    // (a second shape still going: the change waits for it, a quick one too: never three at once)
    // (one abstract shape to another: melted from line to line, slowly, the next motion and colours easing in alongside)
    if (shapeB !== wasB) { frozen = lastMid && lastLines && airy(shapeA) && shapeMix === 0 ? lastLines : null; wasB = shapeB; }
    const melting = airy(shapeA) && airy(shapeB);
    if (cMix === 0) shapeMix = Math.min(1, shapeMix + dt / (quick ? 0.8 : melting ? meltFor : 2.5));
    airyNow += ((airy(shapeB) ? 1 : 0) - airyNow) * (1 - Math.pow(0.5, dt / 1.2));
    if (shapeMix >= 1) quick = false;
    mapMix = Math.min(1, mapMix + dt / (quickMap ? 0.8 : 4));
    if (mapMix >= 1) quickMap = false;
    const ease = 1 - Math.pow(F.motion >= 0 ? 0.4 : 0.4 + 0.32 * airyNow, dt);                             // (motion settles into the next over a few seconds)
    for (const k of MKEYS) motion[k] += (target[k] - motion[k]) * ease;
    // (a C&C tower firing: no mirror or kaleidoscope while it's up, or its beam comes back as two, 2026-11-11; a
    // lettered logo: none either, 2026-11-12)
    // (only while it's still showing: the one before stayed shapeA after its change was done, holding them off for the next
    // shape too (till 2026-11-25); its trails are kept unreflected by flat, below)
    const tower = [[shapeA, shapeMix < 1], [shapeB, true], [shapeC, cMix > 0]].some(([k, on]) => on && k >= 0 && (TOWERS.includes(SHAPES[k]) || READABLE.includes(SHAPES[k])));
    unfold += ((tower ? 0 : 1) - unfold) * Math.min(1, dt * 3);
    // (a rigid shape coming in, up, or its trails still showing: the motions that bend the picture held off
    // (swirl, ripples, lens, liquid, butterfly, pinwheel, kaleidoscope, mirror), so its trails are only ever the face moved,
    // turned, and grown or shrunk evenly: never warped (2026-11-25). Held till the trails have faded to 1%; fully off by the
    // time the face itself is drawn)
    const faceDue = [[shapeA, 1 - shapeMix], [shapeB, shapeMix]].some(([k, w]) => k >= 0 && w > 0.001 && RIGID.includes(SHAPES[k]));
    const faceDrawn = [[shapeA, one0 ? Math.max(0, 1 - 2 * shapeMix) : 1 - shapeMix], [shapeB, one0 ? Math.max(0, 2 * shapeMix - 1) : shapeMix]]
      .some(([k, w]) => k >= 0 && w > 0.01 && RIGID.includes(SHAPES[k]));
    if (faceDue) faceSeen = t;
    const keep = Math.log(0.01) / (60 * Math.log(Math.min(0.995, 0.935 + 0.06 * F.trails)));   // (seconds for its trails to fade to 1%)
    firm += ((faceDue || t - faceSeen < keep ? 1 : 0) - firm) * Math.min(1, dt * 3);
    if (faceDrawn) firm = 1;
    const bend = 1 - firm;
    // (any theme's own shape the same, for the reflections alone (2026-11-25, the user: "the custom theme shapes shouldn't have
    // the half mirror thing applied to them"; no kaleidoscope either, they chose): coming in, up, or its trails still showing.
    // The usual shapes keep both, a theme's list's usual ones (Halo's ring, Easter's flower) too)
    const ownDue = [[shapeA, 1 - shapeMix], [shapeB, shapeMix]].some(([k, w]) => k >= 0 && w > 0.001 && solo(k));
    const ownDrawn = [[shapeA, one0 ? Math.max(0, 1 - 2 * shapeMix) : 1 - shapeMix], [shapeB, one0 ? Math.max(0, 2 * shapeMix - 1) : shapeMix]]
      .some(([k, w]) => k >= 0 && w > 0.01 && solo(k));
    if (ownDue) ownSeen = t;
    flat += ((ownDue || t - ownSeen < keep ? 1 : 0) - flat) * Math.min(1, dt * 3);
    if (ownDrawn) flat = 1;
    for (const i of [0, 1]) motion.drift[i] += (target.drift[i] - motion.drift[i]) * ease;
    // (the beat's jolt to the zoom and spin, eased in over 90 ms and as big as Flash On The Beat says: it jumped in at full
    // in one frame, shaking a screen full of pattern on every beat, 2026-12-11, the user's "very unpleasant")
    kickTo = Math.max(kickTo * Math.pow(0.08, dt), beat * (KICK[F.flash] != null ? KICK[F.flash] : KICK.gentle));
    kick += (kickTo - kick) * Math.min(1, dt / 0.09);
    if (beat > 0.3 && t - flashAt > 0.34) { flashTo = Math.max(flashTo, beat); flashAt = t; }
    flash += (flashTo - flash) * Math.min(1, dt / 0.07); flashTo *= Math.pow(0.03, dt);
    if (F.sparks && beat > 0.35 && airy(shapeB)) {               // the abstract shapes: a few, thrown off the line itself
      if (lastLines && lastLines.length && t - sparkAt > 2.5) {
        sparkAt = t;
        for (let i = 0; i < 4 + 8 * beat && sparks.length < 60; i++) {
          const L = lastLines[Math.floor(Math.random() * lastLines.length)][0], k = Math.floor(Math.random() * (L.length - 1)), p = L[k], q = L[k + 1];
          const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, v = (0.25 + Math.random() * 0.5) * (Math.random() < 0.5 ? -1 : 1);
          sparks.push({ x: p[0], y: p[1], vx: (-(q[1] - p[1]) / l) * v, vy: ((q[0] - p[0]) / l) * v, life: 0.8 });
        }
      }
    } else if (F.sparks && beat > 0.35) {                        // a burst of sparks
      const n = Math.round(10 + 30 * beat), s0 = Math.random() * TAU;
      for (let i = 0; i < n && sparks.length < 400; i++) {
        const a = s0 + (i / n) * TAU + Math.random() * 0.2, v = 0.5 + Math.random() * (0.8 + beat), r = 0.1 + Math.random() * 0.1;
        sparks.push({ x: r * Math.cos(a), y: r * Math.sin(a), vx: v * Math.cos(a), vy: v * Math.sin(a), life: 1 });
      }
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i], drag = Math.pow(0.35, dt);
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= drag; p.vy *= drag; p.life -= dt / 1.4;
      if (p.life <= 0 || Math.abs(p.x) > 1.6 || Math.abs(p.y) > 1.2) sparks.splice(i, 1);
    }
    // particles: a new one now and then (the Mood's kinds, not one already up), none starting while a rigid face is due
    // (Which Particles, Which Light Layer, 2026-12-11, the user's, after G-Force's control panel: one held stays up, round
    // and round its life (age goes 0 to 1 and again), fading in over 1.5 s; the others fading out (out: when they began to).
    // The crosshairs sweeping about the screen: Command & Conquer's only, as its Crosshairs shape (2026-12-11, the user's))
    const themeIds = [th && th.id, ex && ex.id], kMost = often(F, 1) + often(F, 2) > 0, partOk = (k) => (PART_THEME[k] ? F.themeObjects !== "colours" : often(F, vizFlowPartKind(k)) > 0) && (!PART_THEME[k] || typeof VizTheme !== "undefined" && VizTheme.uses("shapes") && themeIds.indexOf(PART_THEME[k]) >= 0);
    const layer = (list, on, held, next, kinds, most, make) => {
      for (const q of list) if (q.out == null && (held >= 0 ? q.k !== held : q.held)) q.out = t;   // (let go: changing again, the held one too)
      if (on && held >= 0 && !list.some((q) => q.k === held && q.out == null)) { list.push(make(held, true)); return next; }
      if (on && held < 0 && t >= next && !faceDue && list.length < most) {
        const ks = kinds.filter((k) => !list.some((q) => q.k === k));
        if (ks.length) list.push(make(ks[Math.floor(Math.random() * ks.length)], false));
        return -1;
      }
      return next;
    };
    const live = (q) => q.held ? q.out == null || t - q.out < 1.5 : t - q.t0 < q.life && (q.out == null || t - q.out < 1.5);
    // (audit 18 Dec: one held that's a theme's own (the crosshairs) only while that theme's on, as partOk; held from
    // the Control Panel during a Command & Conquer song it swept every song after. Outside its theme: the usual, changing)
    const partWant = F.particles !== false ? heldOf(F.part, PARTS.length) : -1;
    const partsOn = F.particles !== false, partHeld = partWant >= 0 && (!PART_THEME[partWant] || partOk(partWant)) ? partWant : -1;
    const pn = layer(parts, partsOn, partHeld, nextPart, t >= nextPart ? feel.parts.filter((k) => partOk(k) && (PART_THEME[k] || Math.random() < often(F, vizFlowPartKind(k)))) : [], kMost ? feel.most : Math.min(feel.most, F.mood === "any" ? 1 : 2),
      (k, held) => ({ k, held, p: PARTS[k].make(seeded(Math.floor(Math.random() * 1e9))), t0: t, life: rr(8, 18) * Math.max(0.4, Math.min(3, +F.partLife || 1)) }));
    nextPart = pn < 0 ? t + (+F.partEvery > 0 ? +F.partEvery : rr(6, 18) * feel.gap * (kMost ? 1 : 2.5)) : pn;
    for (let i = parts.length - 1; i >= 0; i--) if (!partsOn || !live(parts[i])) parts.splice(i, 1);
    // (and the light layers: one at a time (two, Intense), now and then, none starting while a rigid face is due)
    const lightsOn = F.lights !== false, lightHeld = lightsOn ? heldOf(F.light, LIGHTS.length) : -1;
    const ln = layer(lights, lightsOn, lightHeld, nextLight, kMost ? feel.lights : feel.lights.filter((k) => k !== 1), F.mood === "intense" ? 2 : 1,
      (k, held) => ({ k, held, p: LIGHTS[k].make(seeded(Math.floor(Math.random() * 1e9))), t0: t, life: rr(10, 20) * Math.max(0.4, Math.min(3, +F.partLife || 1)) }));
    nextLight = ln < 0 ? t + (+F.partEvery > 0 ? +F.partEvery * 2 : rr(15, 40) * feel.gap) : ln;
    for (let i = lights.length - 1; i >= 0; i--) if (!lightsOn || !live(lights[i])) lights.splice(i, 1);

    function setField(u, sf, bent = 1) {
      gl.uniform1f(u.zoom, 1 - (1 - (motion.zoom - 0.03 * kick + motion.breathe * (1 - 0.4 * airyNow) * (0.4 * breath - 0.2 - 0.25 * Math.sin(t)))) * sf);
      gl.uniform1f(u.rot, motion.rot * (1 + kick) * sf);
      gl.uniform1f(u.swirl, motion.swirl * sf * bent);
      gl.uniform1f(u.ripple, motion.ripple * sf * bent);
      gl.uniform1f(u.kal, motion.kal * unfold * bent * (1 - flat));
      gl.uniform1f(u.bulge, motion.bulge * (1 + kick) * sf * bent);
      gl.uniform1f(u.wave, motion.wave * sf * bent);
      gl.uniform1f(u.twin, motion.twin * sf * bent);
      gl.uniform1f(u.mir, motion.mir * unfold * bent * (1 - flat));
      gl.uniform1f(u.arms, motion.arms * sf * bent);
      gl.uniform1f(u.aspect, aspect);
      gl.uniform1f(u.t, t);
      gl.uniform2f(u.drift, motion.drift[0] * sf, motion.drift[1] * sf);
    }

    // 1. the last frame, moved and faded, into the other buffer
    const src = bufs[cur], dst = bufs[1 - cur];
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src.tex);
    // (each a frame's worth at 60 a second: so much per second, at the speed set)
    const fr = Math.min(6, dt * 60);
    pace += (1 + airyNow * (0.6 * swell - 0.35) - pace) * (1 - Math.pow(0.5, dt / 0.6));   // (the abstract shapes' flow runs with how loud the song is, smoothly)
    const sf = fr * F.speed * moodSpeed * pace;
    // (the motion's middle: eased there over a few seconds; back to the middle for a theme's own shape or a rigid face)
    const fT = focWander ? [0.2 * Math.sin(t * 0.07), 0.13 * Math.sin(t * 0.053 + 1)] : focTo, fk = 1 - Math.pow(0.5, dt / 1.5);
    focX += (fT[0] - focX) * fk; focY += (fT[1] - focY) * fk;
    focAmt += ((F.offCentre !== false && F.motion < 0 && !solo(shapeB) ? 1 : 0) - focAmt) * (1 - Math.pow(0.5, dt / 1.2));
    const fA = focAmt * bend, fcx = focX * fA, fcy = focY * fA;
    // (the new kinds of motion, and the second one in part of the screen: held off while a rigid face is due, up or
    // fading (bend), the reflecting ones also while a theme's own shape or a lettered logo is (flat, unfold), as the
    // mirror and kaleidoscope are)
    const reflOk = (i) => (i >= 0 && FAMS[i].refl ? (1 - flat) * unfold : 1);
    const famSend = famNow >= 0 ? ease3(famW) * bend * reflOk(famNow) : 0, mixSend = ease3(mixW) * bend * reflOk(fam2);
    // (the abstract shapes' trails last over twice as long, and stay finer: the motion makes the picture, not the shape)
    const fading = 1 - Math.min(0.995, 0.905 + 0.06 * F.trails + 0.03 * swell);
    const decayNow = Math.pow((1 - fading * (1 - AIRY_LONG * airyNow * (1 - gov))) * (1 - 0.15 * gov), fr);
    // (the abstract shapes in two or three neighbouring colours at a time, not the whole rainbow across the screen, unless
    // Rainbow's picked in Colours)
    const tint = F.colours === "rainbow" ? 1 : 1 - 0.7 * airyNow;
    const soft = 0.1 - 0.065 * airyNow, ebb = 0.006 - 0.0034 * airyNow * (1 - gov) + 0.004 * airyNow * gov, head = (0.11 + 0.12 * gov) * airyNow * Math.min(3, fr);   // (too full: gone sooner)
    const onMesh = lite && (!(famSend > 0.001) || (FAMS[famNow].k >= 12 && FAMS[famNow].k < 22)) && !(mixSend > 0.001) && Math.abs(motion.kal * unfold * bend * (1 - flat)) < 0.004 && Math.abs(motion.mir * unfold * bend * (1 - flat)) < 0.004 && meshReady();
    if (onMesh) {
      gl.useProgram(warpMesh.p);
      gl.uniform1i(warpMesh.u.img, 0);
      setField(warpMesh.u, sf, bend);
      gl.uniform2f(warpMesh.u.foc, fcx, fcy);
      gl.uniform1f(warpMesh.u.decay, decayNow); gl.uniform1f(warpMesh.u.soft, soft); gl.uniform1f(warpMesh.u.ebb, ebb); gl.uniform1f(warpMesh.u.head, head);
      gl.uniform1f(warpMesh.u.sf, sf); gl.uniform1f(warpMesh.u.famW, famSend); gl.uniform1f(warpMesh.u.famK, famNow >= 0 ? FAMS[famNow].k : 12);
      gl.uniform4f(warpMesh.u.famP, famP[0], famP[1], famP[2], famP[3]);
      gl.bindBuffer(gl.ARRAY_BUFFER, meshB);
      gl.enableVertexAttribArray(warpMesh.pos);
      gl.vertexAttribPointer(warpMesh.pos, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, meshN);
    } else {
    gl.useProgram(warp.p);
    gl.uniform1i(warp.u.prev, 0);
    setField(warp.u, sf, bend);
    gl.uniform2f(warp.u.foc, fcx, fcy);
    gl.uniform1f(warp.u.sf, sf);
    gl.uniform1f(warp.u.famW, famSend); gl.uniform1f(warp.u.famK, famNow >= 0 ? FAMS[famNow].k : 0);
    gl.uniform4f(warp.u.famP, famP[0], famP[1], famP[2], famP[3]);
    gl.uniform1f(warp.u.mixW, mixSend); gl.uniform1f(warp.u.mixK, mixK); gl.uniform1f(warp.u.fam2K, fam2 >= 0 ? FAMS[fam2].k : 0);
    gl.uniform4f(warp.u.fam2P, fam2P[0], fam2P[1], fam2P[2], fam2P[3]); gl.uniform4f(warp.u.mixP, mixP[0], mixP[1], mixP[2], mixP[3]);
    gl.uniform1f(warp.u.decay, decayNow); gl.uniform1f(warp.u.soft, soft); gl.uniform1f(warp.u.ebb, ebb); gl.uniform1f(warp.u.head, head);
    // (the kaleidoscope up, if one is: how far in, how many slices, and this frame's six of them, each once round
    // before any comes again)
    const kalNow = motion.kal * unfold * bend * (1 - flat), many = famNow >= 0 && FAMS[famNow].k === 10 ? famSend : 0, slices = many > 0.5 ? famP[0] : 6;
    const symNow = Math.max(0, Math.min(1, many > 0.5 ? many : kalNow * (1 - famSend)));
    gl.uniform1f(warp.u.symW, symNow > 0.01 ? symNow : 0); gl.uniform1f(warp.u.symA, many > 0.5 ? famP[2] * t : 0);
    for (let i = 0; i < 6; i++) {
      const k = (symAt++ * 11) % (2 * slices), a = (TAU * (k >> 1)) / slices;
      syNow[i * 3] = Math.cos(a); syNow[i * 3 + 1] = Math.sin(a); syNow[i * 3 + 2] = k & 1 ? -1 : 1;
    }
    symAt %= 2 * slices;
    gl.uniform3fv(warp.u["sy[0]"] || warp.u.sy, syNow);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(warp.pos);
    gl.vertexAttribPointer(warp.pos, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    const inCorner = F.hideWithInfo && cornerInfo;           // (Hide When Song Info Shows: its clock runs on regardless)
    const showTitle = F.title && !inCorner, showArt = F.art && artOk && !inCorner;
    // the cover drifting through, now and then (every 1-2.5 min, for 10-16 s; Cover Drifts Through): only once its
    // title has been and gone (song.stage 0), never with Reduce Motion; stamped faintly, so the flow carries it off
    // (Thunderstorm's pictures not in Flow, 2026-12-10, the user's: only the cover)
    const coverOk = F.coverDrift !== false && showArt;
    const driftOk = coverOk && song.stage === 0 && !still();
    if (!driftOn && driftOk && t >= nextDrift) {
      driftOn = true; driftT0 = t; driftLen = rr(10, 16); driftP = [Math.random(), Math.random(), rr(0.04, 0.09), rr(0.05, 0.1), rr(-0.4, 0.4), rr(-0.3, 0.3)];
    }
    if (driftOn) {
      const s = t - driftT0, u = s / driftLen;
      if (u >= 1 || !driftOk) { driftOn = false; nextDrift = t + rr(60, 150); }
      else {
        const sz = 0.26, x = (bounce(driftP[0] + s * driftP[2]) * 2 - 1) * Math.max(0, 1 - (sz * 1.3) / aspect), y = (bounce(driftP[1] + s * driftP[3]) * 2 - 1) * (1 - sz * 1.3);
        gl.useProgram(drift.p);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, artTex);
        gl.uniform1i(drift.u.txt, 0);
        gl.uniform4f(drift.u.box, x, y, sz, sz); gl.uniform1f(drift.u.aspect, aspect); gl.uniform1f(drift.u.ang, driftP[4] + s * driftP[5]);
        gl.uniform1f(drift.u.pen, 0.16 * Math.pow(Math.sin(Math.PI * u), 0.8) * (0.7 + 0.6 * e) * fr);
        gl.bindBuffer(gl.ARRAY_BUFFER, quad);
        gl.enableVertexAttribArray(drift.pos); gl.vertexAttribPointer(drift.pos, 2, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.disable(gl.BLEND);
      }
    }
    // Run the same tear backwards on entry, hold (Time On Screen), then release. No fade: no tear left in the trails.
    const lastMelt = song.melt, was = song.stage;
    vizSongStep(song, dt, F.fade, F.hold, F.wait);
    if (was === 1 && song.stage !== 1) {                    // about to come in: unless seen this play, with an effect
      if (gate && !gate(showTitle || showArt)) { song.stage = 0; song.melt = 1; } else song.fxIn = fxPick();
    }
    if (song.stage === 4 && was !== 4) song.fxOut = song.fxIn;   // (they go the way they came)
    const melt = song.melt, fx = song.stage === 4 || (song.stage === 0 && was === 4) ? song.fxOut : song.fxIn;
    if (F.fade > 0 && fx === 0 && melt !== lastMelt && (showTitle || showArt)) {   // (Melt's tear: its ink into the trails)
      gl.useProgram(stamp.p);
      setField(stamp.u, F.speed);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      songQuads(false, aspect, showTitle, showArt, melt, lastMelt, 0);
      gl.disable(gl.BLEND);
    }

    // 2. the shapes on top (added), the old one fading out as the new one comes in, and the sparks
    let n = 0;
    const hw = (0.006 + 0.012 * swell) * Math.max(0.4, Math.min(2.5, +F.lineSize || 1));   // (Line Thickness)
    const one = apart(shapeA, shapeB);               // (one fading out before the other comes in)
    const wA = one ? Math.max(0, 1 - 2 * shapeMix) : 1 - shapeMix, wB = one ? Math.max(0, 2 * shapeMix - 1) : shapeMix;
    const amt = Math.max(0, Math.min(2, +F.themeMotion || 0));
    let nb = 0;                                      // (the objects' bursts: drawn first, behind)
    // the abstract ones, in their own strip: melted from one to the next where both are a few long lines, else crossed over
    let nw = 0;
    const aA = airy(shapeA) && shapeMix < 1, aB = airy(shapeB), aC = airy(shapeC) && cMix > 0;
    if (aA || aB || aC) {
      const thin = Math.max(1.6 / H, (0.0045 + 0.004 * Math.min(1, swell * 1.4)) * Math.max(0.4, Math.min(2.5, +F.lineSize || 1)));
      waveNow(lv, t, dt);
      const ox = fcx * 2 * aspect, oy = fcy * 2, moved = (P) => (fcx || fcy ? P.map((L) => { const M = L.map(([x, y]) => [x + ox, y + oy]); if (L.fade !== undefined) M.fade = L.fade; return M; }) : P);   // (Off-Centre Scenes)
      const PB = aB ? moved(SHAPES[shapeB](lvS, t, eS, bassS)) : null;
      const PA = aA ? frozen || moved(SHAPES[shapeA](lvS, t, eS, bassS)).map((L) => [L, 1]) : null;
      let lines;
      if (PA && PB && meltable(PB) && meltable(PA.map((x) => x[0]))) lines = melted(PA, PB, ease3(shapeMix));
      else lines = (PA ? PA.map(([L, a]) => [L, a * (aB ? 1 - shapeMix : wA)]) : []).concat(PB ? PB.map((L) => [L, aA ? shapeMix : wB]) : []);
      lastLines = aB ? lines : null; lastMid = shapeMix < 1;
      if (aC) lines = lines.concat(moved(SHAPES[shapeC](lvS, t, eS, bassS)).map((L) => [L, cMix * 0.7]));
      for (const [L, a0] of lines) { const a = L.fade === undefined ? a0 : a0 * L.fade; if (a > 0.01) nw = wireLine(L, thin, aspect, a, nw); }
    } else lastLines = null;
    if (nw) {
      // (over the trails, not added to them: the brighter of the two at each point, so a trail shows how long ago the line was
      // there, colour by colour, and never burns out white however long it stays)
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, blendMax ? gl.ONE : gl.ONE_MINUS_SRC_COLOR); if (blendMax) gl.blendEquation(blendMax.MAX_EXT);
      gl.useProgram(wire.p);
      gl.uniform1f(wire.u.bright, (0.5 + 0.4 * Math.min(1, swell * 1.6) + 0.7 * flashAmt * flash) * F.bright * (1 - 0.5 * gov));
      gl.bindBuffer(gl.ARRAY_BUFFER, wireStrip);
      gl.bufferData(gl.ARRAY_BUFFER, wireVerts.subarray(0, nw), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(wire.pos); gl.vertexAttribPointer(wire.pos, 2, gl.FLOAT, false, 16, 0);
      gl.enableVertexAttribArray(wire.a); gl.vertexAttribPointer(wire.a, 2, gl.FLOAT, false, 16, 8);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, nw / 4);
      gl.disableVertexAttribArray(wire.a);
      if (blendMax) gl.blendEquation(gl.FUNC_ADD);
      gl.disable(gl.BLEND);
    }
    for (const [k, a] of [[shapeA, wA], [shapeB, wB], [shapeC, cMix * 0.7]]) {
      if (k < 0 || a <= 0.01 || airy(k)) continue;
      const fn = SHAPES[k], kind = amt > 0 ? KIND.get(fn) : null;
      const fit = logoFit(fn, aspect);
      let paths = fn(lvS, t, eS, bassS);
      if (fit !== 1) paths = paths.map((P) => P.map(([x, y]) => [x * fit, y * fit]));
      if ((fcx || fcy) && !solo(k) && !kind) { const ox = fcx * 2 * aspect, oy = fcy * 2; paths = paths.map((P) => P.map(([x, y]) => [x + ox, y + oy])); }   // (Off-Centre Scenes)
      if (kind) paths = posed(paths, kind, fn, k, fit, aspect, bass, amt);
      if (kind === "object") nb = burst(paths, lv, beat, a, amt, aspect, burstVerts, nb);
      for (let i = 0; i < paths.length; i++) {
        const pts = paths[i];
        if (fn === kissSpace && i === 0) n = filledFan(pts, aspect, a, verts, n);
        else n = thick(pts, fn.strokeWidth ? fn.strokeWidth(i, hw) : hw, aspect, a, verts, n);
      }
    }
    if (nb) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(shape.p);
      gl.uniform1f(shape.u.bright, (0.2 + 0.35 * Math.min(1, swell * 1.6) + 0.7 * flashAmt * flash) * F.bright * (1 - 0.5 * gov));
      gl.bindBuffer(gl.ARRAY_BUFFER, strip);
      gl.bufferData(gl.ARRAY_BUFFER, burstVerts.subarray(0, nb), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(shape.pos);
      gl.vertexAttribPointer(shape.pos, 2, gl.FLOAT, false, 12, 0);
      gl.enableVertexAttribArray(shape.a);
      gl.vertexAttribPointer(shape.a, 1, gl.FLOAT, false, 12, 8);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, nb / 3);
      gl.disableVertexAttribArray(shape.a);
      gl.disable(gl.BLEND);
    }
    for (const p of sparks) n = thick([[p.x, p.y], [p.x - p.vx * 0.04, p.y - p.vy * 0.04]], 0.005, aspect, p.life, verts, n);
    // the particles, fading in and out (and away while a rigid face is due: bend), in their own strip
    let np = 0;
    for (const q of parts) {
      const since = t - q.t0, age = q.held ? (since / q.life) % 1 : since / q.life, fade = layerFade(q, since, age) * bend;
      if (fade <= 0.001) continue;
      for (const [pts, a] of PARTS[q.k].draw(q.p, age, since, lv, e, bass, beat)) np = thick(pts, 0.0045, aspect, Math.max(0, a) * fade * 0.8, partVerts, np);
    }
    for (const q of lights) {
      const since = t - q.t0, age = q.held ? (since / q.life) % 1 : since / q.life, fade = layerFade(q, since, age) * bend;
      if (fade <= 0.001) continue;
      for (const [pts, a] of LIGHTS[q.k].draw(q.p, age, since, lv, e, bass, beat)) np = thick(pts, q.k === 0 ? 0.008 : 0.0045, aspect, Math.max(0, a) * fade * 0.7, partVerts, np);
    }
    if (np) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(shape.p);
      gl.uniform1f(shape.u.bright, (0.2 + 0.35 * Math.min(1, swell * 1.6) + 0.7 * flashAmt * flash) * F.bright * (1 - 0.5 * gov));
      gl.bindBuffer(gl.ARRAY_BUFFER, strip);
      gl.bufferData(gl.ARRAY_BUFFER, partVerts.subarray(0, np), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(shape.pos);
      gl.vertexAttribPointer(shape.pos, 2, gl.FLOAT, false, 12, 0);
      gl.enableVertexAttribArray(shape.a);
      gl.vertexAttribPointer(shape.a, 1, gl.FLOAT, false, 12, 8);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, np / 3);
      gl.disableVertexAttribArray(shape.a);
      gl.disable(gl.BLEND);
    }
    if (n) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(shape.p);
      gl.uniform1f(shape.u.bright, (0.2 + 0.35 * Math.min(1, swell * 1.6) + 0.7 * flashAmt * flash) * F.bright * (1 - 0.5 * gov));
      gl.bindBuffer(gl.ARRAY_BUFFER, strip);
      gl.bufferData(gl.ARRAY_BUFFER, verts.subarray(0, n), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(shape.pos);
      gl.vertexAttribPointer(shape.pos, 2, gl.FLOAT, false, 12, 0);
      gl.enableVertexAttribArray(shape.a);
      gl.vertexAttribPointer(shape.a, 1, gl.FLOAT, false, 12, 8);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, n / 3);
      gl.disableVertexAttribArray(shape.a);
      gl.disable(gl.BLEND);
    }

    // (how full it is now, every 8th frame; the trails' fading eased to it)
    if (++probeN % 8 === 0) fillCheck(dst.tex);
    gov += ((F.fillGuard === false ? 0 : govTo) - gov) * Math.min(1, dt / (govTo > gov ? 0.5 : 3));   // (fillGuard false: tests' only)
    // 3. to the screen, in colour
    const bgNow = ease3(bgAmt), byTable = lite && !(bgNow > 0) && meshReady(), P3 = byTable ? tabler : show, S3 = P3.u;
    gl.bindFramebuffer(gl.FRAMEBUFFER, byTable ? tabFb : null);
    gl.viewport(0, 0, byTable ? 256 : w, byTable ? 64 : h);
    gl.useProgram(P3.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    // (a theme on, or going to or from one: from the usual colours to the theme's)
    // (or, the theme fully in, from its last colours to its new)
    const turning = xmasMix >= 1 && themeOld && palMix < 1;
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, turning ? themeOld : xmasMix > 0 ? maps[mapB] : maps[mapA]);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, xmasMix > 0 && themeTex ? themeTex : maps[mapB]);
    gl.uniform1i(S3.img, 0); gl.uniform1i(S3.mapA, 1); gl.uniform1i(S3.mapB, 2);
    gl.uniform1f(S3.mix_, turning ? palMix : xmasMix > 0 ? xmasMix : mapMix);
    gl.uniform1f(S3.gain, 1 + flashAmt * flash);             // (a flash on the beat, eased in, three a second at most)
    gl.uniform1f(S3.hue, hue); gl.uniform1f(S3.spread, mood[0] * tint); gl.uniform1f(S3.cycAmt, mood[1]);
    gl.uniform1f(S3.sat, mood[2] * F.sat); gl.uniform1f(S3.cyc, cyc); gl.uniform1f(S3.aspect, aspect); gl.uniform1f(S3.t, t);
    gl.uniform1f(S3.bendK, bendK); gl.uniform1f(S3.bendAmt, ease3(bendAmt));
    gl.uniform1f(S3.bgK, bgK); gl.uniform1f(S3.bgAmt, bgNow);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(P3.pos);
    gl.vertexAttribPointer(P3.pos, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (byTable) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.useProgram(looker.p);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tabTex);
      gl.uniform1i(looker.u.img, 0); gl.uniform1i(looker.u.table, 1);
      gl.uniform1f(looker.u.hue, hue % (2 * Math.PI)); gl.uniform1f(looker.u.spread, mood[0] * tint); gl.uniform1f(looker.u.aspect, aspect); gl.uniform1f(looker.u.t, t);
      gl.bindBuffer(gl.ARRAY_BUFFER, meshB);
      gl.enableVertexAttribArray(looker.pos);
      gl.vertexAttribPointer(looker.pos, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, meshN);
    }
    gl.activeTexture(gl.TEXTURE0);

    if (melt < 1 && (showTitle || showArt)) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      songQuads(true, aspect, showTitle, showArt, melt, lastMelt, fx);
      gl.disable(gl.BLEND);
    }
    cur = 1 - cur;
  }
  function songQuads(over, aspect, withTitle, withArt, melt, lastMelt, fx) {
    const scale = 1 / Math.max(1, aspect), ts = Math.max(0.6, Math.min(1.5, +VizCfg.c.flow.titleSize || 1));   // (Title Size)
    const artBox = [0, withTitle ? 0.2 + 0.15 * (ts - 1) : 0, 0.3 * scale * ts, 0.3 * scale * aspect * ts], titleBox = [0, -0.56 - 0.1 * (ts - 1), 0.72 * scale * ts, 0.36 * scale * aspect * ts];
    if (fx === 1 && melt > 0) {                             // Ash: specks
      gl.useProgram(ash.p);
      gl.uniform1f(ash.u.melt, melt); gl.uniform1f(ash.u.aspect, aspect); gl.uniform1f(ash.u.tm, t % 600);
      if (withArt) ashSpecks(artTex, artSpecks, artBox);
      if (withTitle) ashSpecks(titleTex, titleSpecks, titleBox);
      return;
    }
    if (fx >= 7 && melt > 0) {                              // Shatter, Fold, Swell, Unfurl: pieces moved whole
      if (!over) return;
      gl.useProgram(shard.p);
      gl.uniform1f(shard.u.melt, melt); gl.uniform1f(shard.u.fx, fx);
      gl.bindBuffer(gl.ARRAY_BUFFER, shardMesh);
      gl.enableVertexAttribArray(shard.pos); gl.vertexAttribPointer(shard.pos, 2, gl.FLOAT, false, 16, 0);
      gl.enableVertexAttribArray(shard.a); gl.vertexAttribPointer(shard.a, 2, gl.FLOAT, false, 16, 8);
      for (const [tex, box, on] of [[artTex, artBox, withArt], [titleTex, titleBox, withTitle]]) {
        if (!on) continue;
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.uniform1i(shard.u.txt, 0);
        gl.uniform4f(shard.u.box, box[0], box[1], box[2], box[3]);
        gl.drawArrays(gl.TRIANGLES, 0, shardCount);
      }
      gl.disableVertexAttribArray(shard.a);
      return;
    }
    gl.useProgram(stamp.p);
    gl.uniform1f(stamp.u.over, over ? 1 : 0);
    gl.uniform1f(stamp.u.melt, melt);
    gl.uniform1f(stamp.u.lastMelt, lastMelt);
    gl.uniform1f(stamp.u.fx, fx === 1 ? 6 : fx);
    gl.uniform1f(stamp.u.tm, t % 600);   // (small, for the phones' shaders)
    gl.uniform1f(stamp.u.grow, fx === 2 && melt > 0 ? 1.25 : 1);   // (the glitch's rows jolt out past the edges)
    const pull = fx === 0 && melt > 0, count = pull ? pullCount : 4;
    gl.bindBuffer(gl.ARRAY_BUFFER, pull ? pullMesh : quad);
    if (withArt) stampQuad(artTex, count, artBox, [18, 18]);
    if (withTitle) stampQuad(titleTex, count, titleBox, [40, 20]);
  }
  function stampQuad(tex, count, box, cells) {
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(stamp.u.txt, 0);
    gl.uniform4f(stamp.u.box, box[0], box[1], box[2], box[3]);
    gl.uniform2f(stamp.u.cells, cells[0], cells[1]);
    gl.enableVertexAttribArray(stamp.pos);
    gl.vertexAttribPointer(stamp.pos, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, count);
  }
  function ashSpecks(tex, sp, box) {
    const pw = box[2] * canvas.width / sp.nx, ph = box[3] * canvas.height / sp.ny, pt = Math.ceil(Math.max(pw, ph)) + 1;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(ash.u.txt, 0);
    gl.uniform4f(ash.u.box, box[0], box[1], box[2], box[3]);
    gl.uniform1f(ash.u.pt, pt);
    gl.uniform2f(ash.u.span, pt / (box[2] * canvas.width), pt / (box[3] * canvas.height));
    gl.bindBuffer(gl.ARRAY_BUFFER, sp.b);
    gl.enableVertexAttribArray(ash.pos);
    gl.vertexAttribPointer(ash.pos, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.POINTS, 0, sp.n);
  }
  // songAway(): gone from the screen (the app in the background, Now Playing closed...): what had come in is done, not
  // carried on when it's back; still waiting to come in, it waits on. gate(f): see above. songNow(): for the tests.
  return { draw, title, art, quality, cornerInfo: (on) => { cornerInfo = !!on; }, gate: (f) => { gate = f; },
    songAway: () => { if (song.stage >= 2) { song.stage = 0; song.melt = 1; } }, songNow: () => ({ stage: song.stage, melt: song.melt, fxIn: song.fxIn, fxOut: song.fxOut }), lost: () => gl.isContextLost(), free, held: () => made.size, next: (only) => { shapeBack = -1; nextShape = t; if (!only) nextMotion = nextMap = t; },
    prev: () => { if (shapeBack < 0 && shapeHist.length) { shapeBack = shapeHist.pop(); nextShape = t; } },   // (back to the one before)
    shape: () => shapeB, showing: () => shapeB,
    // (what's up now, for the Control Panel (vizpanel.js): each part as its setting's value; -1 none up)
    now: () => ({ shape: shapeB, shape2: cOn && shapeC >= 0 ? shapeC : -1, motion: famNow >= 0 && famW > 0.5 ? MOTIONS.length + famNow : Math.max(0, MOTIONS.indexOf(targetBase)),
      split: mixTo && mixW > 0.3 ? mixK : -1, palette: xmasMix > 0.5 ? -1 : mapB, bend: bendTo && bendAmt > 0.3 ? bendK : -1, background: ["black", "glow", "deep", "sky"][bgTo && bgAmt > 0.3 ? bgK : 0],
      part: (parts.find((q) => q.out == null) || { k: -1 }).k, light: (lights.find((q) => q.out == null) || { k: -1 }).k }),
    fill: () => ({ full: fillNow.full, mean: fillNow.mean, gov }), watchShape: (f) => { onShape = f; },
    // (the look showing now, for Saved Lists (vizFlowLook's order): the motion (one of the new kinds while it's mostly
    // in), the colour map (or the theme's: -1), the Mood and Colours as set)
    look: () => { const F = VizCfg.c.flow, m = famNow >= 0 && famW > 0.5 ? MOTIONS.length + famNow : Math.max(0, MOTIONS.indexOf(targetBase));
      return [F.motion >= 0 ? F.motion : m, F.palette >= 0 ? F.palette : xmasMix > 0.5 ? -1 : mapB, String(F.mood || "any"), String(F.colours || "alternate")]; } };   // (next: change everything now; next(true): just the shape)
}
