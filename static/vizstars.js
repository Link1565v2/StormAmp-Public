"use strict";
// Starfield for the TVs (2026-12-19, the user's: "the starfield viz was notoriously difficult for tvs"). The same flight
// as vizscene.js's (the phones' and computers', and the TVs' where there's no WebGL): the same stars, steady speed,
// colours and glow. There each star is a line of its own with round ends, 520 of them, each a separate job for the
// graphics chip over a wash of the whole screen; a TV's chip chokes on the number, so a smaller picture didn't help it.
// Here all of them go to it in one draw on a cleared screen. On a stand-in for a slow chip (software WebGL, 960 across):
// 16.6 ms a frame became 0.7. The trail the wash left is drawn as part of each streak, fading out at its tail.
// The streaks are a fixed length of time long, not "4 frames", so one late frame doesn't make them all jump in length.
// Chrome 63 (the 2019 Samsung): no ?. or ??, no catch without its (e).
// VizStars(canvas) -> { draw(levels: 64 bands 0..1), lost(), free() } or null (no WebGL).
function VizStars(canvas) {
  const opt = { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, powerPreference: "high-performance" };
  const gl = canvas.getContext("webgl", opt) || canvas.getContext("experimental-webgl", opt);
  if (!gl) return null;
  // a corner (in pixels from the top left); where it is along and across the streak, how long that is and half its width
  // (all in half widths, so the numbers stay small: 16-bit on some TVs); its colour
  const VS = "attribute vec2 p; attribute vec4 s; attribute vec4 c; uniform vec2 size; varying vec4 u; varying vec4 k;\n" +
    "void main() { gl_Position = vec4(p.x / size.x * 2.0 - 1.0, 1.0 - p.y / size.y * 2.0, 0.0, 1.0); u = s; k = c; }";
  const FS = "#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n" +
    "varying vec4 u; varying vec4 k;\n" +
    "void main() {\n" +
    "  float x = u.x - clamp(u.x, 0.0, u.z);\n" +                     // (how far past either end: the round ends)
    "  float d = sqrt(x * x + u.y * u.y);\n" +
    "  float a = clamp((1.0 - d) * u.w + 0.5, 0.0, 1.0);\n" +         // (u.w: half the width in pixels, for a soft edge one pixel wide)
    "  a *= smoothstep(-0.02, 0.5, u.x / max(u.z, 0.001));\n" +      // (the tail fades in, as the old trail did)
    "  gl_FragColor = vec4(k.rgb * k.a, k.a) * a;\n}";
  const shader = (t, src) => { const o = gl.createShader(t); gl.shaderSource(o, src); gl.compileShader(o); return o; };
  const prog = gl.createProgram(), v = shader(gl.VERTEX_SHADER, VS), f = shader(gl.FRAGMENT_SHADER, FS);
  gl.attachShader(prog, v); gl.attachShader(prog, f);
  gl.bindAttribLocation(prog, 0, "p"); gl.bindAttribLocation(prog, 1, "s"); gl.bindAttribLocation(prog, 2, "c");
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;     // (then it's drawn the other way)
  const size = gl.getUniformLocation(prog, "size");
  const N = 520, F = 10, HUES = 24;
  const data = new Float32Array(N * 4 * F), index = new Uint16Array(N * 6);
  for (let i = 0; i < N; i++) { const o = i * 6, q = i * 4; index[o] = q; index[o + 1] = q + 1; index[o + 2] = q + 2; index[o + 3] = q + 2; index[o + 4] = q + 1; index[o + 5] = q + 3; }
  const vb = gl.createBuffer(), ib = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);

  const stars = [], rnd = () => Math.random() * 2 - 1;
  for (let i = 0; i < N; i++) stars.push({ x: rnd(), y: rnd(), z: Math.random(), b: Math.floor(Math.random() * 64), a: 0 });
  const still = () => { try { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; } };
  let last = 0, cols = null, colAt = 0, colFor = "", shown = 0;

  // the palette, in steps (made again 4 times a second, for a theme's changing one, and when it's picked)
  function colours(id, now) {
    if (cols && id === colFor && now - colAt < 250) return;
    colFor = id; colAt = now; cols = [];
    for (let j = 0; j < HUES; j++) cols.push(VizPal.at(id, j / (HUES - 1), false));
  }
  function draw(lv) {
    const now = performance.now(), dt = last ? Math.min(0.1, Math.max(0.001, (now - last) / 1000)) : 1 / 30;
    last = now;
    const W = canvas.width, H = canvas.height, C = VizCfg.c.stars, speed = C.speed * (still() ? 0.25 : 1) * 0.6;   // (steady: never with the music)
    const cx = W / 2, cy = H / 2, k = Math.max(W, H) * 0.5, unit = W / (window.innerWidth || W), back = Math.max(speed * 0.21, 0.004);
    colours(C.colour, now);
    let o = 0, n = 0;
    for (let i = 0; i < N; i++) {
      const s = stars[i];
      s.z -= dt * speed;
      if (s.z <= 0.02) { s.x = rnd(); s.y = rnd(); s.z = 1; continue; }
      s.a += (lv[s.b] - s.a) * Math.min(1, dt * 4);                   // (its glow follows its band smoothly)
      const tz = Math.min(1, s.z + back), px = cx + s.x / tz * k, py = cy + s.y / tz * k;
      if (px < -20 || px > W + 20 || py < -20 || py > H + 20) { s.z = 0; continue; }   // (its tail has gone off too)
      const x = cx + s.x / s.z * k, y = cy + s.y / s.z * k, near = 1 - s.z, w = 0.3 * near;
      const c = cols[Math.round((s.b / 63 * 0.8 + s.a * 0.2) * (HUES - 1))] || cols[0], al = Math.min(1, 0.45 + near * 0.6 + s.a * 0.4);
      const r = (c[0] + (255 - c[0]) * w) / 255, g = (c[1] + (255 - c[1]) * w) / 255, b = (c[2] + (255 - c[2]) * w) / 255;
      const hw = Math.max(0.6, (0.9 + near * 2.6) * unit / 2), dx = x - px, dy = y - py, len = Math.sqrt(dx * dx + dy * dy);
      const ux = len > 0.01 ? dx / len : 1, uy = len > 0.01 ? dy / len : 0, out = hw + 1, e = out / hw, L = len / hw;   // (a pixel over all round, for the soft edge)
      for (let j = 0; j < 4; j++) {
        const end = j > 1, side = j & 1 ? 1 : -1, bx = end ? x + ux * out : px - ux * out, by = end ? y + uy * out : py - uy * out;
        data[o++] = bx - uy * out * side; data[o++] = by + ux * out * side;
        data[o++] = end ? L + e : -e; data[o++] = e * side; data[o++] = L; data[o++] = hw;
        data[o++] = r; data[o++] = g; data[o++] = b; data[o++] = al;
      }
      n++;
    }
    shown = n;
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    if (!n) return;
    gl.useProgram(prog); gl.uniform2f(size, W, H);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, o), gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1); gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, F * 4, 0); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, F * 4, 8); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, F * 4, 24);
    gl.drawElements(gl.TRIANGLES, n * 6, gl.UNSIGNED_SHORT, 0);
  }
  function free() {
    gl.deleteBuffer(vb); gl.deleteBuffer(ib); gl.deleteProgram(prog); gl.deleteShader(v); gl.deleteShader(f);
    canvas.width = canvas.height = 1;
  }
  return { draw: draw, lost: () => gl.isContextLost(), free: free, stats: () => ({ shown: shown, error: gl.getError() }) };
}
