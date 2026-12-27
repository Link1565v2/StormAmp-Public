"use strict";
// Start When I Sign In: an XDG autostart entry (~/.config/autostart/stormamp-player.desktop) starting the app with
// --hidden, to the tray. The Windows app's HKCU Run value, for Linux desktops (GNOME, KDE, XFCE, Cinnamon, MATE...).
const fs = require("fs");
const path = require("path");
const os = require("os");

const FILE = () => path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "autostart", "stormamp-player.desktop");

/** What starts this copy: the AppImage's own file, else the program itself. */
function command() {
  const exe = process.env.APPIMAGE || process.execPath;
  return `"${exe.replace(/(["`$\\])/g, "\\$1")}" --hidden`;
}

function entry() {
  return ["[Desktop Entry]", "Type=Application", "Name=StormAmp", "Comment=StormAmp Player, started when you sign in",
    `Exec=${command()}`, "Icon=stormamp-player", "Terminal=false", "X-GNOME-Autostart-enabled=true", ""].join("\n");
}

function isOn() {
  try { return /^Exec=/m.test(fs.readFileSync(FILE(), "utf8")) && !/^Hidden=true/m.test(fs.readFileSync(FILE(), "utf8")); }
  catch { return false; }
}

function set(on) {
  const f = FILE();
  if (on) {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + ".tmp", entry());
    fs.renameSync(f + ".tmp", f);
  } else fs.rmSync(f, { force: true });
}

/** On, but for another copy of the app (an AppImage moved, say): this one's put there instead. Never for a test copy. */
function keepPath() {
  if (process.env.STORMAMP_PLAYER_DATA) return;
  try {
    const t = fs.readFileSync(FILE(), "utf8");
    if (isOn() && !t.includes(`Exec=${command()}`)) set(true);
  } catch { }
}

module.exports = { isOn, set, keepPath };
