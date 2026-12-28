"use strict";
// A stand-in for stormamp-helper's rip job (linux/helper/Rip.cs), for check_rip.js: one drive with a disc, a rip that
// goes "reading" then "done", and a refusal for an album called "Refuse Me". What it's sent goes in <data>/standin.log.
const fs = require("fs");
const path = require("path");
const data = process.argv[process.argv.indexOf("--data") + 1];
const log = (o) => fs.appendFileSync(path.join(data, "standin.log"), JSON.stringify(o) + "\n");
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
out({ status: { state: "idle" } });
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    log(m);
    if (m.op === "scan") out({ scan: m.id, json: [{ drive: "sr0", disc: true, model: "ASUS DRW-24F1MT", tracks: [{ n: 1, secs: 200, audio: true }], ripped: [{ dest: "folder", folder: "/x", tracks: [] }] }] });
    if (m.op === "clip") out({ clip: m.id, json: { audio: `UklGRg==${m.drive}${m.track}at${m.percent}` } });
    if (m.op === "again") out({ again: "No track of that rip needs reading again" });
    if (m.op === "start") {
      if (m.job.album.album === "Refuse Me") { out({ started: "A CD is being ripped already", model: "", offset: 0 }); continue; }
      out({ started: "", model: m.job.model, offset: m.job.offset });
      out({ status: { state: "reading", album: m.job.album.album, folder: m.folder + "/X", tracks: [{ n: 1, title: "T", state: "reading", pct: 50 }] } });
      setTimeout(() => out({ status: { state: "done", done: 1, failed: 0, album: m.job.album.album, folder: m.folder + "/X", tracks: [{ n: 1, title: "T", state: "done", pct: 100 }] } }), 300);
    }
  }
});
process.stdin.on("end", () => { log({ ended: true }); process.exit(0); });
