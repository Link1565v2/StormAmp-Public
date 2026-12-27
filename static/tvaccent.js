// StormAmp on a TV: the person's accent colour over tv.css's own amber (tvAccent, called by tv.js with each
// person's prefs). Loaded in tv.html's <head>, before the splash shows, with the last person's colour kept on
// this TV (tv.accent), so the splash is in it from the start rather than changing from orange. ES5, for the TVs.
// The colour lightened till it stands out on the TV's dark background, as app.js Accent's dark theme does
// (--accent), white or black on it (--accent-ink), the logo's bolt and AMP (--logo), and the splash's glow and
// background (--glow, --splash1/2). StormAmp's own amber, or none: tv.css's as it is. The logo stays Plex
// orange too for a grey so near the text colour that the bolt would vanish into the S.
function tvAccent(hex) {
  var root = document.documentElement.style, ps = ["--accent", "--accent-ink", "--logo", "--glow", "--glow0", "--splash1", "--splash2"];
  var mine = typeof hex === "string" && /^#[0-9a-f]{6}$/i.test(hex) && hex.toLowerCase() !== "#e5a00d";
  try { mine ? localStorage.setItem("tv.accent", hex) : localStorage.removeItem("tv.accent"); } catch (e) { /* */ }
  if (!mine) {
    ps.forEach(function (p) { root.removeProperty(p); });
    return;
  }
  var c = [1, 3, 5].map(function (i) { return parseInt(hex.slice(i, i + 2), 16); }), bg = [18, 18, 17];
  function lum(v) {
    var l = v.map(function (x) { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); });
    return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
  }
  function contrast(a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  function hx(v) { return "#" + v.map(function (x) { return ("0" + Math.round(x).toString(16)).slice(-2); }).join(""); }
  for (var i = 0; i < 25 && contrast(c, bg) < 3; i++) c = c.map(function (x) { return x + (255 - x) * 0.08; });
  var hi = Math.max.apply(null, c), grey = hi - Math.min.apply(null, c) < 0.25 * Math.max(hi, 1);
  root.setProperty("--accent", hx(c));
  root.setProperty("--accent-ink", contrast(c, [255, 255, 255]) >= 3 ? "#ffffff" : "#141414");
  if (grey && contrast(c, [240, 239, 234]) < 1.6) root.removeProperty("--logo");
  else root.setProperty("--logo", hx(c));
  // the splash: its glow, and the warm middle of its background, tinted with the colour as it is (not lightened)
  var o = [1, 3, 5].map(function (i) { return parseInt(hex.slice(i, i + 2), 16); }), rgb = o.join(", ");
  function tint(f) { return hx(o.map(function (x, k) { return bg[k] + (x - bg[k]) * f; })); }
  root.setProperty("--glow", "rgba(" + rgb + ", .16)");
  root.setProperty("--glow0", "rgba(" + rgb + ", 0)");
  root.setProperty("--splash1", tint(0.12));
  root.setProperty("--splash2", tint(0.04));
}

(function () {
  var hex = null;
  try { hex = localStorage.getItem("tv.accent"); } catch (e) { /* */ }
  if (hex) tvAccent(hex);
})();
