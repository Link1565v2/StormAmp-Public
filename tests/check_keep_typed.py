r"""A text box is never emptied, or put back as it was saved, because what was typed in it won't do; and an address that
needs http:// or https:// has them in a drop-down, not typed (the user's rules, 23 Dec 2026). Offline: reads the files,
runs a little of app.js under node. Nothing real is read or written.

What it catches coming back:
- a window that reads a box after it's closed and then just toasts what's wrong (the text gone with the window):
  such a check belongs in dialog()'s `check`, which keeps the window open;
- a `catch` that sets a box's .value back (only drop-downs may be put back to what's saved, listed below);
- a window opened again with the error and the saved values (`return xDialog(e.message)`);
- an address box with "http://..." as its placeholder, i.e. with the scheme typed, instead of app.js urlBox;
- the known address boxes (Tidarr, Plex server, Audiobookshelf, transcriber, Libation helper, Self-Hosted Services,
  the Android/Windows/TV apps' StormAmp server) without their drop-down, or the native ones asking again with the
  saved addresses over what was typed;
- urlBox itself: a pasted whole address moves its scheme into the drop-down, the saved value is the whole address.
"""
import glob
import json
import os
import re
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
fails = 0


def check(what, ok, detail=""):
    global fails
    if not ok:
        fails += 1
    print(("PASS  " if ok else "FAIL  ") + what + (f"  {detail}" if detail and not ok else ""))


def read(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
        return f.read()


# ---------------------------------------------------------------- the web app's files
# (each: a few words the line has, and why it's allowed)
ALLOWED = [
    ("tidalback.js", "t.value = from", "a sync's drop-down put back to what it is: not typed text"),
    ("tidalback.js", "ev.target.value = was", "Wins drop-down"),
    ("tidalback.js", "el.value = was", "Find Missing's source drop-down"),
    ("app.js", "#wiPairAt", "Install on Watch: its window stays open (an onclick inside it)"),
    ("app.js", "#wiInstAt", "Install on Watch: its window stays open"),
    ("app.js", "#tiInstAt", "Android TV App: its window stays open (an onclick inside it)"),
    ("app.js", "#tiPairAt", "Android TV App: its window stays open"),
    ("app.js", "#stAddAt", "Samsung TV App: its window stays open"),
    ("books.js", 'id="auUrl"', "Amazon's whole sign-in link is pasted there, not an address"),
]


def allowed(f, lines):
    return any(os.path.basename(f) == a and any(s in l for l in lines) for a, s, _ in ALLOWED)


bad_after, bad_catch, bad_reopen, bad_ph = [], [], [], []
for f in sorted(glob.glob(os.path.join(ROOT, "static", "*.js"))) + [os.path.join(ROOT, "tizen", "launcher.js")]:
    L = open(f, encoding="utf-8").read().split("\n")
    name = os.path.relpath(f, ROOT)
    for i, l in enumerate(L):
        if re.search(r"(?<![\w.])(body|b)\??\.querySelector\(\"[^\"]+\"\)\??\.value", l):
            near = L[i:i + 3]
            if any(re.search(r"return toast\(", x) for x in near) and not allowed(f, near):
                bad_after.append(f"{name}:{i + 1}")
        if re.search(r"catch \([^)]*\) \{[^}]*\.value = ", l) and not allowed(f, [l]):
            bad_catch.append(f"{name}:{i + 1}")
        if re.search(r"return \w+Dialog\(e\.message\)", l):
            bad_reopen.append(f"{name}:{i + 1}")
        if re.search(r"placeholder=\"https?://", l) and not allowed(f, [l]):
            bad_ph.append(f"{name}:{i + 1}")
check("no window reads a box once it's closed and only toasts what's wrong (use dialog's check)", not bad_after, bad_after)
check("no catch sets a text box back to what it was", not bad_catch, bad_catch)
check("no window opened again with the error over the saved values", not bad_reopen, bad_reopen)
check("no address box has the scheme to type (placeholder \"http://...\"): urlBox", not bad_ph, bad_ph)

app = read("static/app.js")
check("dialog() has check: the window stays open with the error, everything typed in it kept",
      "function dialog(title, html, { ok = \"OK\", cancel = \"Cancel\", onOpen, check } = {})" in app
      and "form.onsubmit = !check ? null" in app and "dlg-err" in app)
check("Enter in a box presses OK as the button does (so the check runs)", "requestSubmit($(\"#dlgOk\"))" in app)
BOXES = {"static/tidal.js": 'urlBox("dTdrUrl"', "static/app.js": 'urlBox("srvAddr"', "static/books.js": 'urlBox("bkUrl"'}
for rel, s in BOXES.items():
    check(f"{rel}: {s.split('(')[1]} is an urlBox", s in read(rel))
books = read("static/books.js")
check("books.js: the transcriber's and Libation helper's addresses are urlBoxes, the key kept when asked again",
      'urlBox("trUrl"' in books and 'urlBox("auHUrl"' in books and "bkTranscriber({ url, key," in books and "auSetup({ url, key," in books)
check("player.js: Self-Hosted Services' address boxes share urlBox's paste handling", 'class="svc-url" data-urlbox="1"' in read("static/player.js"))

# (23 Dec 2026, the user's report: a sync going, back to the window after copying Tidarr's key, and the page was drawn
# again with its boxes empty)
td = read("static/tidal.js")
check("Services › Tidarr isn't drawn again by a sync or by coming back to the window",
      "if (S.tdPid === TDR_PID) return;" in td and td.count("OWN_PIDS.includes(S.tdPid)") >= 3)
check("...and drawn again for any other reason, shows what was typed", "urlBox(\"dTdrUrl\", typed.url ?? st.url" in td and "typed.key" in td)
check("the services' own pages put what's typed back when they're drawn again", "o.value === o.defaultValue" in td and "await tdRefresh1(note);" in td)
for rel, port in (("static/tidal.js", "8484"), ("static/app.js", "32400"), ("static/books.js", "13378"), ("static/books.js", "9300"), ("static/books.js", "9310")):
    check(f"{rel}: the usual port, {port}, said beside its box", re.search(r"usual port is " + port, read(rel)) and f'port: "{port}"' in read(rel))

# ---------------------------------------------------------------- urlBox itself, under node
node = shutil.which("node")
if not node:
    check("node is here to run urlBox", False, "no node")
else:
    i = app.index("const URL_SCHEME = ")
    j = app.index("// ---------------------------------------------------------------- state", i)
    js = r"""
const listeners = [];
const document = { addEventListener: (t, f) => listeners.push(f) };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
""" + app[i:j] + r"""
const out = {};
out.https = urlBox("x", "https://music.example.com", {});
out.plain = urlBox("x", "", { placeholder: "http://192.168.1.20:8484" });
out.either = urlBox("x", "nas:32400", { auto: true });
const sel = { tagName: "SELECT", value: "http://" };
const pb = { value: "" };
const inp = { dataset: { urlbox: "1" }, value: "https://192.168.1.20:8484", previousElementSibling: sel, parentElement: { querySelector: () => pb } };
listeners.forEach((f) => f({ target: inp, inputType: "insertFromPaste" }));
out.pasted = [sel.value, inp.value, pb.value];
out.whole = urlBoxValue(inp);
pb.value = ""; out.proper = (inp.value = "tidarr.example.com", urlBoxValue(inp));
inp.value = "nas/tidarr/"; pb.value = "8484"; sel.value = "http://"; out.path = urlBoxValue(inp);
inp.value = ""; out.portonly = [urlBoxValue(inp), urlBoxRaw(inp), urlSplit(urlBoxRaw(inp)).port];
out.v6 = [urlSplit("http://[::1]:8484"), urlSplit("http://[fe80::1]")].map((u) => u.name + "|" + u.port);
pb.value = "";
inp.value = "  192.168.1.20:8484/  "; sel.value = "http://";
out.trimmed = urlBoxValue(inp);
inp.value = "   "; out.empty = urlBoxValue(inp);
const sel2 = { tagName: "SELECT", value: "" }, inp2 = { value: "nas", previousElementSibling: sel2 };
out.auto = urlBoxValue(inp2);
urlBoxSet(inp, "http://192.168.1.9:8484"); out.set = [sel.value, inp.value, pb.value];
urlBoxSet(inp, "https://tidarr.example.com"); out.setnone = [sel.value, inp.value, pb.value];
console.log(JSON.stringify(out));
"""
    r = subprocess.run([node, "-e", js], capture_output=True, text=True, timeout=60)
    try:
        o = json.loads(r.stdout.strip().splitlines()[-1])
    except (ValueError, IndexError):
        o = {}
        print(r.stderr)
    check("urlBox: a saved https:// address shows https:// picked and the rest in the box",
          '<option selected>https://</option>' in o.get("https", "") and 'value="music.example.com"' in o.get("https", ""))
    check("urlBox: no scheme or port in the placeholder", 'placeholder="192.168.1.20"' in o.get("plain", ""), o.get("plain"))
    check("urlBox: a port box of its own, a saved port in it", 'id="xPort" class="url-port" value="32400"' in o.get("either", "")
          and 'value="nas"' in o.get("either", "") and 'id="xPort" class="url-port" value=""' in o.get("https", ""), o.get("either"))
    check("urlBox auto: Either picked for an address without one", '<option value="" selected>Either</option>' in o.get("either", ""))
    check("a whole address pasted in: its scheme into the drop-down, its port into the port box",
          o.get("pasted") == ["https://", "192.168.1.20", "8484"], o.get("pasted"))
    check("the port left empty: a proper address goes as it is", o.get("proper") == "https://tidarr.example.com", o.get("proper"))
    check("the port goes before a path", o.get("path") == "http://nas:8484/tidarr", o.get("path"))
    check("a port with no name isn't an address, but is kept as typed", o.get("portonly") == ["", "http://:8484", "8484"], o.get("portonly"))
    check("IPv6's own colons aren't a port", o.get("v6") == ["[::1]|8484", "[fe80::1]|"], o.get("v6"))
    check("what's saved is the whole address", o.get("whole") == "https://192.168.1.20:8484", o.get("whole"))
    check("...without spaces or a / at the end", o.get("trimmed") == "http://192.168.1.20:8484", o.get("trimmed"))
    check("...and nothing for an empty box", o.get("empty") == "", o.get("empty"))
    check("...and no scheme for Either", o.get("auto") == "nas", o.get("auto"))
    check("urlBoxSet (Find On Network's pick): the drop-down, the box and the port box", o.get("set") == ["http://", "192.168.1.9", "8484"], o.get("set"))
    check("...and no port left behind from the one before", o.get("setnone") == ["https://", "tidarr.example.com", ""], o.get("setnone"))

# ---------------------------------------------------------------- the apps
kt = read("android/app/src/main/java/io/github/stormamp/MainActivity.kt")
check("Android: Find on Network gives back what was typed if nothing's found",
      "findServer(first, typedWeb = web.raw(), typedHome = home.raw())" in kt and "f == null -> askServer(first, typedWeb, typedHome," in kt)
check("Android: asked again with no address, the port and http/https stay as they were", "askServer(first, web.raw(), home.raw(), \"Type" in kt)
check("Android: a pasted whole address picks its scheme in the drop-down", "pick.setSelection(if (it.value.trim().startsWith(\"https\", true)) 0 else 1)" in kt)
sp = read("android/app/src/main/java/io/github/stormamp/SetupPage.kt")
check("Android TV's phone page: asked again with what was sent, not the saved addresses",
      'form("Type at least the web address.",' in sp and "private fun form(err: String, w: String = web, h: String = home)" in sp)
cs = read("windows/StormAmpPlayer/MainForm.cs")
check("Windows: the server's addresses have http/https drop-downs", "Scheme(ts, t, tp, now, \"https://\")" in cs and "Clean(Whole(ts, t, tp)" in cs)
tz = read("tizen/launcher.js")
check("Samsung TV: the address has an http/https button, and what was typed comes back when it fails",
      "setAddr(typedLast != null ? typedLast : stored())" in tz and 'getElementById("addrSch")' in tz and 'id="addrSch"' in read("tizen/index.html"))

check("the apps' address boxes have a port box", "AddressPort.join(n, port.text" in kt and "class=p value=" in sp and 'id="addrPort"' in read("tizen/index.html"))

print(f"\n{fails} failed" if fails else "\nall passed")
sys.exit(1 if fails else 0)
