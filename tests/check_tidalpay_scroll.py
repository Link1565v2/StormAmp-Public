"""Pay Back on Tidal's page: Your Plays Lately keeps its scroll place as the page redraws every 5 s (2026-12-20).

The user: "the scroll bar on windows for the Your Plays Lately is jumpy and glitchy". Each redraw built the list again,
so it went back to the top, even mid-drag. Opens the real tidalpay.js and style.css in a hidden Edge with a stand-in
server and dialog: no Plex, no Tidal, no StormAmp server.
"""
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
PAGE = r"""<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="%CSS%"><body><script>
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const toast = () => {};
const play = (n) => ({ title: "Song " + n, artist: "Band <b>", at: 1797760000 + n * 200.5, heard: 100, tidal: 99, started: true });
const S = { on: true, helper: { running: true, state: "playing", beats: true }, now: { title: "x", artist: "y", tid: "1" }, live: {},
  tally: { songs: 30, heard: 100, onTidal: 90, counted: 29 }, lastfm: { user: null },
  reports: { at: 1, addrs: [...Array(30)].map((_, i) => ({ addr: "POST a.test/" + i, n: 1, status: 200, at: 5 })) },
  recent: [...Array(30)].map((_, i) => play(30 - i)) };
const api = async () => JSON.parse(JSON.stringify(S));
let tick, box;
const realInterval = window.setInterval;
window.setInterval = (f) => { tick = f; return 1; };
const dialog = async (t, h, o) => { box = document.createElement("div"); box.innerHTML = h; document.body.append(box); o.onOpen(box); };
</script><script src="%JS%"></script><script>
(async () => {
  const r = {}, ul = () => box.querySelector("#tpList ul");
  try {
    await tidalPayDialog();
    const first = ul();
    r.scrolls = first.scrollHeight > first.clientHeight + 100;
    box.querySelector("details").open = true;
    const a = box.querySelector("#tpAddrs ul"); a.scrollTop = 150;
    first.scrollTop = 200; await tick();
    r.same = ul().scrollTop; r.kept = ul() === first; r.addrs = box.querySelector("#tpAddrs ul").scrollTop;
    const rowAt = () => [...ul().children].find((li) => li.getBoundingClientRect().bottom > ul().getBoundingClientRect().top + 1);
    let top = rowAt(), name = top.textContent, y = top.getBoundingClientRect().top;
    S.recent.unshift(play(31)); S.recent.pop(); S.recent[1].tidal = 55; S.recent[5].reported = 9; await tick();
    top = rowAt(); r.newRow = top.textContent === name && Math.abs(top.getBoundingClientRect().top - y) < 2;
    r.order = [...ul().children].map((li) => +li.textContent.match(/Song (\d+)/)[1]).join() === S.recent.map((p) => +p.title.slice(5)).join();
    r.updated = ul().children[1].textContent.includes("0:55") && ul().children[5].textContent.includes("Reported");
    ul().scrollTop = 0; S.recent.unshift(play(32)); S.recent.pop(); await tick();
    r.atTop = ul().scrollTop === 0 && ul().children[0].textContent.includes("Song 32");
    S.recent = []; await tick(); r.empty = !ul() && box.querySelector("#tpList").textContent.includes("Nothing yet");
    S.recent = [play(40)]; await tick(); r.back = ul()?.children.length === 1;
    S.recent = []; await tick(); r.emptyAgain = !ul() && box.querySelector("#tpList").textContent.includes("Nothing yet");
  } catch (e) { r.error = String(e.stack || e); }
  const p = document.createElement("pre"); p.textContent = "RESULT" + JSON.stringify(r) + "TLUSER"; document.body.append(p);
})();
</script>"""


def main():
    exe = next((p for p in (os.path.join(os.environ.get(v, ""), r"Microsoft\Edge\Application\msedge.exe")
                            for v in ("ProgramFiles(x86)", "ProgramFiles")) if os.path.isfile(p)), None) or shutil.which("msedge")
    if not exe:
        print("SKIP  no Edge on this machine")
        return 0
    tmp = Path(tempfile.mkdtemp(prefix="tidalpay-scroll-"))
    try:
        page = tmp / "page.html"
        page.write_text(PAGE.replace("%CSS%", (ROOT / "static/style.css").as_uri())
                        .replace("%JS%", (ROOT / "static/tidalpay.js").as_uri()), encoding="utf-8")
        p = subprocess.Popen([exe, "--headless=new", "--no-first-run", "--disable-gpu", "--disable-extensions",
                              "--disable-background-networking", "--disable-sync", "--window-size=1200,800",
                              f"--user-data-dir={tmp / 'profile'}", "--virtual-time-budget=5000", "--dump-dom", page.as_uri()],
                             stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        try:
            text = p.communicate(timeout=90)[0].decode("utf-8", "replace")
        except subprocess.TimeoutExpired:
            if os.name == "nt":                                  # (it and the ones it started, only this one's)
                subprocess.run(["taskkill", "/T", "/F", "/PID", str(p.pid)], capture_output=True)
            p.kill()
            print("FAIL  the browser took too long")
            return 1
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    m = re.search(r"RESULT(\{.*?\})TLUSER", html.unescape(text), re.S)
    if not m:
        print("FAIL  the browser gave no result\n" + text[-800:])
        return 1
    r = json.loads(m.group(1))
    if r.get("error"):
        print("FAIL ", r["error"])
        return 1
    bad = 0
    for name, ok in (("the list scrolls at all", r["scrolls"]),
                     ("a redraw leaves the list where it was scrolled", r["same"] == 200 and r["kept"]),
                     ("and What Tidal's Page Sent too", r["addrs"] == 150),
                     ("a new play above doesn't move the rows in view", r["newRow"]),
                     ("the rows stay newest first", r["order"]),
                     ("a row's marks still change", r["updated"]),
                     ("at the top, a new play shows", r["atTop"]),
                     ("an empty list, then one play, then empty", r["empty"] and r["back"] and r["emptyAgain"])):
        print(("ok    " if ok else "FAIL  ") + name)
        bad += not ok
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
