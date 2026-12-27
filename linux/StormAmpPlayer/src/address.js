"use strict";
// Server addresses checked (serverdialog.js), kept apart from Electron so tests/check_player.js can run them in Node.
const net = require("net");

/** An address made tidy ("" for none), or null with why. */
function clean(text) {
  let s = String(text || "").trim().replace(/\/+$/, "");
  if (!s) return { v: "" };
  if (!s.includes("://")) s = "http://" + s;
  try {
    const u = new URL(s);
    if ((u.protocol === "http:" || u.protocol === "https:") && u.hostname) return { v: u.origin };
  } catch { }
  return { err: "that isn't an address, like music.example.com, or 192.168.1.10 with port 8765 (a port is at most 65535)" };
}

/** A plain http:// address that isn't on this PC or the home network: the sign-in and the music would cross the
 *  internet unencrypted. The same list as the Windows app's (ServerDialog.PublicHttp) and the phone app's. */
function publicHttp(address) {
  let u; try { u = new URL(address); } catch { return false; }
  if (u.protocol !== "http:") return false;
  let host = u.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  const m4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(host); if (m4) host = m4[1];
  if (net.isIPv4(host)) {
    const b = host.split(".").map(Number);
    return !(b[0] === 10 || (b[0] === 172 && b[1] >= 16 && b[1] <= 31) || (b[0] === 192 && b[1] === 168)
      || (b[0] === 169 && b[1] === 254) || b[0] === 127 || (b[0] === 100 && b[1] >= 64 && b[1] <= 127));
  }
  if (net.isIPv6(host)) return !(host === "::1" || /^fe[89ab]/.test(host) || /^fe[c-f]/.test(host) || /^f[cd]/.test(host));
  return !(host === "localhost" || !host.includes(".")
    || [".localhost", ".local", ".lan", ".home.arpa", ".internal", ".ts.net"].some((e) => host.endsWith(e)));
}

module.exports = { clean, publicHttp };
