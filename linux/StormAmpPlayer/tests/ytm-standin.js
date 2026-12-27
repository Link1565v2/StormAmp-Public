"use strict";
// A stand-in for stormamp-helper's ytm job (linux/helper/Ytm.cs), for check_ytm.js: speaks the same lines, remembers what it was sent
// (in <data>/standin.log), and behaves as asked by the ops it gets.
const fs = require("fs");
const path = require("path");
const data = process.argv[process.argv.indexOf("--data") + 1];
const log = (o) => fs.appendFileSync(path.join(data, "standin.log"), JSON.stringify(o) + "\n");
const st = { signedIn: false, account: "", kept: "", browser: "Chromium", running: false, note: "", move: null, error: null, run: null,
  relay: { connected: false, served: 0, refused: 0, note: "" } };
const say = () => process.stdout.write(JSON.stringify({ status: st }) + "\n");
say();
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    log(m);
    if (m.op === "look") { st.note = "looked"; say(); }
    if (m.op === "upload") { st.running = true; say(); }
    if (m.op === "cancel") { st.running = false; st.note = "Stopped."; say(); }
    if (m.op === "moveToServer") process.stdout.write(JSON.stringify({ confirm: 7, to: "https://music.example" }) + "\n");
    if ("answer" in m) { st.move = m.yes ? "done" : "No"; say(); }
    if (m.op === "die") process.exit(3);
  }
});
process.stdin.on("end", () => { log({ ended: true }); process.exit(0); });
