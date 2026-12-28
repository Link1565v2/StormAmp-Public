// electron-builder's afterPack (28 Dec 2026): the unpacked app, before it's made into the AppImage, .deb and Arch
// package, gets ordinary modes: folders rwxr-xr-x, files readable by everyone, and runnable by everyone where the owner
// could run them. 1.0.1 and 1.0.2 were built in a folder whose modes made /opt/StormAmp Player rwxrwx--- root, so no
// one but root could start the installed app. (chrome-sandbox keeps its setuid bit: electron-builder's deb/pacman
// scripts set that themselves after installing.)
const fs = require("fs");
const path = require("path");

function fix(p) {
  const st = fs.lstatSync(p);
  if (st.isSymbolicLink()) return;
  if (st.isDirectory()) {
    fs.chmodSync(p, 0o755);
    for (const n of fs.readdirSync(p)) fix(path.join(p, n));
  } else {
    const keep = st.mode & 0o7000;                 // (setuid/setgid/sticky, if any)
    fs.chmodSync(p, keep | (st.mode & 0o100 ? 0o755 : 0o644));
  }
}

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== "linux") return;
  fix(context.appOutDir);
  const bad = [];
  (function check(p) {
    const st = fs.lstatSync(p);
    if (st.isSymbolicLink()) return;
    if (st.isDirectory() ? (st.mode & 0o755) !== 0o755 : (st.mode & 0o004) === 0) bad.push(p);
    if (st.isDirectory()) for (const n of fs.readdirSync(p)) check(path.join(p, n));
  })(context.appOutDir);
  if (bad.length) throw new Error(`afterPack: still not readable by everyone: ${bad.slice(0, 5).join(", ")}`);
  console.log(`  • afterPack: modes made ordinary in ${context.appOutDir}`);
};
