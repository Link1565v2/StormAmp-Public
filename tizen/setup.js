// StormAmp's TV app: what setting the TV up from a phone needs (audit 2026-11-27, M15; launcher.js uses it,
// app.py's TV_CODE_CHARS says how it goes). Written for the 2019 TVs (about Chrome 63), without the browser's own
// crypto, which a TV app's page may not have: SHA-256 and HMAC (to check the server has the code, and show it this
// TV has it too), the code made into a key (30 Nov 2026), and a QR code for the phone to scan. Nothing here goes anywhere: launcher.js does the asking.
// tests/check_tv_setup.py checks it all (against Python's hashlib and hmac, RFC test vectors, and a QR reader of
// its own).
"use strict";
var TvSetup = (function () {
  // ---------------------------------------------------------------- SHA-256 and HMAC (FIPS 180-4, RFC 2104)
  var K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];

  function sha256(bytes) {          // bytes: an array of 0-255; an array of 32 back
    var h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var m = bytes.slice(), bitLen = bytes.length * 8, i, j;
    m.push(0x80);
    while (m.length % 64 !== 56) m.push(0);
    var hi = Math.floor(bitLen / 0x100000000), lo = bitLen >>> 0;
    m.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255, (lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);
    var w = new Array(64);
    for (i = 0; i < m.length; i += 64) {
      for (j = 0; j < 16; j++) w[j] = (m[i + 4 * j] << 24) | (m[i + 4 * j + 1] << 16) | (m[i + 4 * j + 2] << 8) | m[i + 4 * j + 3];
      for (j = 16; j < 64; j++) {
        var a0 = w[j - 15], a1 = w[j - 2];
        var s0 = ((a0 >>> 7) | (a0 << 25)) ^ ((a0 >>> 18) | (a0 << 14)) ^ (a0 >>> 3);
        var s1 = ((a1 >>> 17) | (a1 << 15)) ^ ((a1 >>> 19) | (a1 << 13)) ^ (a1 >>> 10);
        w[j] = (w[j - 16] + s0 + w[j - 7] + s1) | 0;
      }
      var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], k = h[7];
      for (j = 0; j < 64; j++) {
        var S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        var ch = (e & f) ^ (~e & g);
        var t1 = (k + S1 + ch + K[j] + w[j]) | 0;
        var S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        var mj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + mj) | 0;
        k = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
      h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + k) | 0;
    }
    var out = [];
    for (i = 0; i < 8; i++) out.push((h[i] >>> 24) & 255, (h[i] >>> 16) & 255, (h[i] >>> 8) & 255, h[i] & 255);
    return out;
  }
  function ascii(s) { var o = []; for (var i = 0; i < s.length; i++) o.push(s.charCodeAt(i) & 255); return o; }
  function hex(b) { var s = ""; for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? "0" : "") + b[i].toString(16); return s; }
  function hmac(key, msg) {         // (both strings of plain ASCII, as the server's tv_mac): hex back
    var k = ascii(key), i;
    if (k.length > 64) k = sha256(k);
    while (k.length < 64) k.push(0);
    var ip = [], op = [];
    for (i = 0; i < 64; i++) { ip.push(k[i] ^ 0x36); op.push(k[i] ^ 0x5c); }
    return hex(sha256(op.concat(sha256(ip.concat(ascii(msg))))));
  }
  function same(a, b) {             // (as hmac.compare_digest: no early way out)
    if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
    var d = 0;
    for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return d === 0;
  }

  // ---------------------------------------------------------------- the code made into a key (30 Nov 2026)
  // Nothing made from the code goes out as it is: the code is short (nine characters), and anything on the network
  // that the TV took for a StormAmp could try every code against what it was told until one fitted, in minutes. So
  // the code is first put through PBKDF2 (RFC 8018, HMAC-SHA256, ROUNDS times, as app.py's tv_key: the two must
  // agree), which makes each try cost that many times more: years, for a code that's replaced within the quarter
  // hour. Its own SHA-256 rounds on 32-bit numbers kept in place, because the plain one above would take a 2019 TV
  // too long; and a slice at a time (key), so the remote still answers while it's worked out.
  var ROUNDS = 10000, SALT = "StormAmp TV set-up 2";
  function compress(h, w) {         // one block: w's first 16 numbers are the block, h is carried on
    var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], k = h[7], j, t1, t2, a0, a1;
    for (j = 16; j < 64; j++) {
      a0 = w[j - 15]; a1 = w[j - 2];
      w[j] = (w[j - 16] + (((a0 >>> 7) | (a0 << 25)) ^ ((a0 >>> 18) | (a0 << 14)) ^ (a0 >>> 3)) + w[j - 7] +
        (((a1 >>> 17) | (a1 << 15)) ^ ((a1 >>> 19) | (a1 << 13)) ^ (a1 >>> 10))) | 0;
    }
    for (j = 0; j < 64; j++) {
      t1 = (k + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + K[j] + w[j]) | 0;
      t2 = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      k = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
    h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + k) | 0;
  }
  var H0 = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  function stretch(pass, salt, rounds) {
    // (HMAC's two starting points, worked out once: the key's block is the same every round)
    var k = ascii(pass), i, w = new Int32Array(64), inner = new Int32Array(8), outer = new Int32Array(8);
    if (k.length > 64) k = sha256(k);
    while (k.length < 64) k.push(0);
    for (i = 0; i < 8; i++) inner[i] = outer[i] = H0[i];
    for (i = 0; i < 16; i++) w[i] = ((k[4 * i] ^ 0x36) << 24) | ((k[4 * i + 1] ^ 0x36) << 16) | ((k[4 * i + 2] ^ 0x36) << 8) | (k[4 * i + 3] ^ 0x36);
    compress(inner, w);
    for (i = 0; i < 16; i++) w[i] = ((k[4 * i] ^ 0x5c) << 24) | ((k[4 * i + 1] ^ 0x5c) << 16) | ((k[4 * i + 2] ^ 0x5c) << 8) | (k[4 * i + 3] ^ 0x5c);
    compress(outer, w);
    // the first round is the salt and the block's number (1: one block of 32 bytes is all that's wanted)
    var first = sha256(k.map(function (b) { return b ^ 0x36; }).concat(ascii(salt), [0, 0, 0, 1]));
    first = sha256(k.map(function (b) { return b ^ 0x5c; }).concat(first));
    var u = new Int32Array(8), t = new Int32Array(8), h = new Int32Array(8), done = 1;
    for (i = 0; i < 8; i++) u[i] = t[i] = (first[4 * i] << 24) | (first[4 * i + 1] << 16) | (first[4 * i + 2] << 8) | first[4 * i + 3];
    function more(n) {              // n more rounds (or what's left): true when it's all done
      var j;
      for (; n > 0 && done < rounds; n--, done++) {
        // (each a 32-byte message after the key's block: 96 bytes in all, 768 bits)
        for (j = 0; j < 8; j++) { w[j] = u[j]; h[j] = inner[j]; }
        w[8] = 0x80000000 | 0; for (j = 9; j < 15; j++) w[j] = 0; w[15] = 768;
        compress(h, w);
        for (j = 0; j < 8; j++) { w[j] = h[j]; h[j] = outer[j]; }
        w[8] = 0x80000000 | 0; for (j = 9; j < 15; j++) w[j] = 0; w[15] = 768;
        compress(h, w);
        for (j = 0; j < 8; j++) { u[j] = h[j]; t[j] ^= h[j]; }
      }
      return done >= rounds;
    }
    function out() {
      var b = [];
      for (var j = 0; j < 8; j++) b.push((t[j] >>> 24) & 255, (t[j] >>> 16) & 255, (t[j] >>> 8) & 255, t[j] & 255);
      return hex(b);
    }
    return { more: more, out: out };
  }
  function pbkdf2(pass, salt, rounds) { var s = stretch(pass, salt, rounds); s.more(rounds); return s.out(); }
  function key(code, done) {        // the code's key (64 hex), handed to done() a little later
    var s = stretch(code, SALT, ROUNDS);
    (function step() { if (s.more(250)) done(s.out()); else setTimeout(step, 0); })();
  }
  // A ticket as the server sends it, sealed (app.py: each of its letters mixed with a pad only the code's key
  // makes), opened; or null if what comes out isn't a ticket
  function open(sealed, pad) {
    if (!/^([0-9a-f]{2}){20,32}$/.test(String(sealed)) || !/^[0-9a-f]{64}$/.test(String(pad))) return null;
    var s = "";
    for (var i = 0; i < sealed.length; i += 2) s += String.fromCharCode(parseInt(sealed.substr(i, 2), 16) ^ parseInt(pad.substr(i, 2), 16));
    return /^[A-Za-z0-9_-]+$/.test(s) ? s : null;
  }

  // ---------------------------------------------------------------- the code: ABC-DEF-GHJ
  var CHARS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";   // (as app.py's TV_CODE_CHARS: no 0/O, 1/I)
  function random(n) {
    var c = window.crypto || window.msCrypto;
    if (!c || !c.getRandomValues) return null;      // (no safe random numbers: no code, the address is typed instead)
    var a = new Uint8Array(n);
    c.getRandomValues(a);
    return a;
  }
  function newCode() {
    var r = random(9);
    if (!r) return null;
    var s = "";
    for (var i = 0; i < 9; i++) s += CHARS.charAt(r[i] & 31);
    return { id: s.slice(0, 3), secret: s.slice(3), shown: s.slice(0, 3) + "-" + s.slice(3, 6) + "-" + s.slice(6) };
  }
  function nonce() { var r = random(16); return r ? hex([].slice.call(r)) : null; }

  // ---------------------------------------------------------------- a QR code (ISO/IEC 18004), byte mode,
  // error correction M, versions 1 to 3 (up to 42 bytes: the link is 33). After Nayuki's QR Code generator.
  var VER = { 1: { data: 16, ec: 10, align: 0 }, 2: { data: 28, ec: 16, align: 18 }, 3: { data: 44, ec: 26, align: 22 } };
  function gmul(x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
    return z & 255;
  }
  function rsDivisor(degree) {
    var r = [], root = 1, i, j;
    for (i = 0; i < degree - 1; i++) r.push(0);
    r.push(1);
    for (i = 0; i < degree; i++) {
      for (j = 0; j < r.length; j++) { r[j] = gmul(r[j], root); if (j + 1 < r.length) r[j] ^= r[j + 1]; }
      root = gmul(root, 2);
    }
    return r;
  }
  function rsRemainder(data, divisor) {
    var r = divisor.map(function () { return 0; });
    data.forEach(function (b) {
      var f = b ^ r.shift();
      r.push(0);
      for (var i = 0; i < r.length; i++) r[i] ^= gmul(divisor[i], f);
    });
    return r;
  }
  function codewords(bytes, v) {
    var cap = VER[v].data, bits = [], i;
    function put(val, n) { for (var k = n - 1; k >= 0; k--) bits.push((val >>> k) & 1); }
    put(4, 4); put(bytes.length, 8);
    bytes.forEach(function (b) { put(b, 8); });
    for (i = 0; i < 4 && bits.length < cap * 8; i++) bits.push(0);
    while (bits.length % 8) bits.push(0);
    var out = [];
    for (i = 0; i < bits.length; i += 8) { var b = 0; for (var k = 0; k < 8; k++) b = (b << 1) | bits[i + k]; out.push(b); }
    for (i = 0; out.length < cap; i++) out.push(i % 2 ? 0x11 : 0xec);
    return out.concat(rsRemainder(out, rsDivisor(VER[v].ec)));
  }
  function maskAt(m, x, y) {
    switch (m) {
      case 0: return (x + y) % 2 === 0;
      case 1: return y % 2 === 0;
      case 2: return x % 3 === 0;
      case 3: return (x + y) % 3 === 0;
      case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
      case 5: return x * y % 2 + x * y % 3 === 0;
      case 6: return (x * y % 2 + x * y % 3) % 2 === 0;
      default: return ((x + y) % 2 + x * y % 3) % 2 === 0;
    }
  }
  function formatBits(mask) {       // (error correction M is 00)
    var data = mask, rem = data, i;
    for (i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    return ((data << 10) | (rem & 0x3ff)) ^ 0x5412;
  }
  function build(text) {
    var bytes = ascii(text), v = 0;
    for (var t = 1; t <= 3; t++) if (bytes.length + 2 <= VER[t].data) { v = t; break; }
    if (!v) return null;
    var size = 17 + 4 * v, mods = [], fn = [], x, y, i;
    for (y = 0; y < size; y++) { mods.push([]); fn.push([]); for (x = 0; x < size; x++) { mods[y].push(false); fn[y].push(false); } }
    function set(x, y, dark) { mods[y][x] = dark; fn[y][x] = true; }
    for (i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    [[3, 3], [size - 4, 3], [3, size - 4]].forEach(function (c) {
      for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
        var xx = c[0] + dx, yy = c[1] + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
        if (xx >= 0 && xx < size && yy >= 0 && yy < size) set(xx, yy, d !== 2 && d !== 4);
      }
    });
    if (VER[v].align) {
      var a = VER[v].align;
      for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) set(a + dx, a + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
    function drawFormat(mask) {
      var f = formatBits(mask), bit = function (k) { return ((f >>> k) & 1) === 1; };
      for (var k = 0; k <= 5; k++) set(8, k, bit(k));
      set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
      for (k = 9; k < 15; k++) set(14 - k, 8, bit(k));
      for (k = 0; k < 8; k++) set(size - 1 - k, 8, bit(k));
      for (k = 8; k < 15; k++) set(8, size - 15 + k, bit(k));
      set(8, size - 8, true);                       // (the dark module)
    }
    drawFormat(0);                                  // (marks where it goes)
    var data = codewords(bytes, v), n = 0;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) for (var j = 0; j < 2; j++) {
        x = right - j;
        y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
        if (!fn[y][x] && n < data.length * 8) { mods[y][x] = ((data[n >>> 3] >>> (7 - (n & 7))) & 1) === 1; n++; }
      }
    }
    var best = null, bestScore = Infinity, base = mods.map(function (r) { return r.slice(); });
    for (var m = 0; m < 8; m++) {
      mods = base.map(function (r) { return r.slice(); });
      for (y = 0; y < size; y++) for (x = 0; x < size; x++) if (!fn[y][x] && maskAt(m, x, y)) mods[y][x] = !mods[y][x];
      drawFormat(m);
      var s = penalty(mods, size);
      if (s < bestScore) { bestScore = s; best = { size: size, version: v, mask: m, modules: mods }; }
    }
    return best;
  }
  function penalty(g, size) {       // (the standard's four rules, so the reader has the easiest pattern)
    var p = 0, x, y, run, i;
    for (var pass = 0; pass < 2; pass++) for (y = 0; y < size; y++) {
      run = 1;
      for (x = 1; x <= size; x++) {
        var cur = x < size && (pass ? g[x][y] : g[y][x]), prev = pass ? g[x - 1][y] : g[y][x - 1];
        if (x < size && cur === prev) run++;
        else { if (run >= 5) p += run - 2; run = 1; }
      }
    }
    for (y = 0; y < size - 1; y++) for (x = 0; x < size - 1; x++)
      if (g[y][x] === g[y][x + 1] && g[y][x] === g[y + 1][x] && g[y][x] === g[y + 1][x + 1]) p += 3;
    var pat = [true, false, true, true, true, false, true];
    function look(get) {
      for (i = 0; i + 7 <= size; i++) {
        var ok = true;
        for (var k = 0; k < 7; k++) if (get(i + k) !== pat[k]) { ok = false; break; }
        if (!ok) continue;
        var before = true, after = true;
        for (k = 1; k <= 4; k++) { if (i - k >= 0 && get(i - k)) before = false; if (i + 6 + k < size && get(i + 6 + k)) after = false; }
        if (before || after) p += 40;
      }
    }
    for (y = 0; y < size; y++) { look(function (k) { return g[y][k]; }); look(function (k) { return g[k][y]; }); }
    var dark = 0;
    for (y = 0; y < size; y++) for (x = 0; x < size; x++) if (g[y][x]) dark++;
    p += Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
    return p;
  }
  function draw(canvas, text) {     // the QR code on a canvas, with its quiet border
    var q = build(text);
    if (!q || !canvas.getContext) return false;
    var cells = q.size + 8, px = Math.max(1, Math.floor(canvas.width / cells)), off = Math.floor((canvas.width - px * cells) / 2);
    var c = canvas.getContext("2d");
    c.fillStyle = "#fff"; c.fillRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = "#000";
    for (var y = 0; y < q.size; y++) for (var x = 0; x < q.size; x++) if (q.modules[y][x]) c.fillRect(off + (x + 4) * px, off + (y + 4) * px, px, px);
    return true;
  }

  return { sha256: sha256, hmac: hmac, same: same, newCode: newCode, nonce: nonce, build: build, draw: draw,
           pbkdf2: pbkdf2, key: key, open: open, ROUNDS: ROUNDS, SALT: SALT,
           codewords: codewords, formatBits: formatBits, rsDivisor: rsDivisor, rsRemainder: rsRemainder, CHARS: CHARS };
})();
if (typeof module !== "undefined") module.exports = TvSetup;   // (for tests/check_tv_setup.py, under node)
