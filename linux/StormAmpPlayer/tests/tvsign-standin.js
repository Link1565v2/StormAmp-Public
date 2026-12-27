"use strict";
// A stand-in for stormamp-helper's tvsign job (linux/helper/TvSign.cs), for check_tvsign.js: a state at once, each call
// answered ({"done": n, "result": ...}: "addtv" adds a TV and says so, "certs" finds one folder, anything with a bad
// host an error), and a state change after each. What it's sent goes in <data>/standin.log.
const fs = require("fs");
const path = require("path");
const data = process.argv[process.argv.indexOf("--data") + 1];
const log = (o) => fs.appendFileSync(path.join(data, "standin.log"), JSON.stringify(o) + "\n");
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const state = { phase: "idle", detail: "", error: "", busy: false, where: "app", docker: false, tvs: [], profiles: [], relay: { connected: false, note: "" } };
out({ state });
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    log(m);
    if (!Number.isInteger(m.call)) continue;
    if (m.action === "certs") { out({ done: m.call, result: { found: [{ folder: "/home/x/SamsungCertificate/TVs", name: "TVs", duids: ["AAA"] }] } }); continue; }
    if (m.action === "addtv") {
      if (!/^[A-Za-z0-9.-]+$/.test(String(m.args.host || ""))) { out({ done: m.call, result: { error: "Type the TV's address, such as 192.168.1.40" } }); continue; }
      state.tvs.push({ id: "t" + state.tvs.length, host: m.args.host, name: "Samsung TV " + m.args.host });
      out({ state });
      out({ done: m.call, result: state });
      continue;
    }
    if (m.action === "die") process.exit(3);
    out({ done: m.call, result: state });
  }
});
process.stdin.on("end", () => { log({ ended: true }); process.exit(0); });
