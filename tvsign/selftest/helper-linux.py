"""Drive the real stormamp-helper's tvsign job on a Linux test VM: a stand-in StormAmp server (launcher + relay),
the helper over its stdin/stdout lines as the Electron app talks to it, Samsung's real tizen packager (test install),
and a stand-in sdb (no real TV). Usage: python3 helper_tvsign_drive.py <helper> <tizen-studio> <certs> <launcher dir>"""
import base64, json, os, shutil, subprocess, sys, tempfile, threading, time, zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

helper, root, certs, launcher = sys.argv[1:5]
FILES = ["config.xml", "index.html", "launcher.js", "setup.js", "launcher.css", "logo.png", "logo-ink.png",
         "logo-accent.png", "icon.png", "icon-ru7100.png"]
jobs, posted, asked = [], [], []
fails = []
def ok(c, what):
    print(("ok   " if c else "FAIL ") + what, flush=True)
    if not c: fails.append(what)

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def answer(self, obj, status=200):
        b = json.dumps(obj).encode()
        self.send_response(status); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        asked.append((self.path, self.headers.get("Cookie"), self.headers.get("X-PPE")))
        if self.path == "/api/tvapp/launcher":
            self.answer({"version": "1.0.7", "playing": False,
                         "files": {f: base64.b64encode(open(os.path.join(launcher, f), "rb").read()).decode() for f in FILES}})
        elif self.path == "/api/tvapp/relay/next":
            end = time.time() + 2
            while time.time() < end:
                if jobs: return self.answer({"job": jobs.pop(0)})
                time.sleep(0.05)
            self.answer({"job": None})
        else: self.answer({"error": "no"}, 404)
    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(n).decode()
        asked.append((self.path, self.headers.get("Cookie"), self.headers.get("X-PPE")))
        if self.path == "/api/tvapp/relay/state": posted.append(json.loads(body)); self.answer({})
        else: self.answer({"error": "no"}, 404)

srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{srv.server_address[1]}"

# a stand-in sdb in the test install (the real one put back afterwards): a Tizen 5 TV that answers
cfg_was = os.path.exists(os.path.join(root, "tools", ".tizen-cli-config"))
sdb = os.path.join(root, "tools", "sdb")
shutil.move(sdb, sdb + ".real")
open(sdb, "w").write('#!/bin/sh\ncase "$*" in\n connect*) echo "connected to $2";;\n *capability*) echo "platform_version:5.0";;\n'
                     ' *applist*) echo "StrmAmpTV1.StormAmp";;\n *) echo "error: no real TV here"; exit 1;;\nesac\n')
os.chmod(sdb, 0o755)
data = tempfile.mkdtemp(prefix="hv-")
env = dict(os.environ, XDG_DATA_HOME=os.path.join(data, "xdg"))
p = subprocess.Popen([helper, "tvsign", "--data", data], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=env)
lines, done = [], {}
def reader():
    for l in p.stdout:
        m = json.loads(l); lines.append(m)
        if "done" in m: done[m["done"]] = m["result"]
threading.Thread(target=reader, daemon=True).start()
errs = []
threading.Thread(target=lambda: errs.extend(p.stderr), daemon=True).start()
def send(o): p.stdin.write(json.dumps(o) + "\n"); p.stdin.flush()
def call(n, action, args, wait=60):
    send({"call": n, "action": action, "args": args})
    end = time.time() + wait
    while n not in done and time.time() < end: time.sleep(0.05)
    return done.get(n, {"error": "no answer"})
def state(): return next((m["state"] for m in reversed(lines) if "state" in m), {})
def until(f, s):
    end = time.time() + s
    while not f() and time.time() < end: time.sleep(0.1)
    return f()
try:
    ok(until(lambda: lines, 15), "the helper's first line is its state")
    ok(state().get("where") == "app" and "relay" in state(), "state: where app, relay")
    send({"set": {"base": base, "web": "", "cookie": "ppe_session=t1"}})
    ok(until(lambda: state().get("relay", {}).get("connected"), 20), "the relay connects to the server")
    r = call(1, "tizenpath", {"path": root}); ok("error" not in r or len(r) > 1, "Samsung's tizen-studio chosen")
    r = call(2, "profile", {"name": "Test", "folder": certs, "author": "wrongpw", "distributor": "testpw123"})
    ok("doesn't open the author" in r.get("error", ""), "a wrong password refused: " + r.get("error", ""))
    r = call(3, "profile", {"name": "Test", "folder": certs, "author": "testpw123", "distributor": "testpw123"})
    ok(r.get("profiles", [{}])[0].get("name") == "Test", "saved")
    ok("testpw123" not in open(os.path.join(data, "tvsign.json")).read(), "not in tvsign.json")
    sec = os.listdir(os.path.join(data, "xdg", "stormamp"))
    ok(len(sec) == 2 and all(oct(os.stat(os.path.join(data, "xdg", "stormamp", f)).st_mode & 0o777) == "0o600" for f in sec), f"kept in two 0600 files: {sec}")
    r = call(4, "certs", {}); ok(isinstance(r.get("found"), list), f"certs: {len(r.get('found', []))} found")
    r = call(5, "addtv", {"host": "10.99.99.5", "name": "Lounge"}, 30); ok(r.get("tvs", [{}])[0].get("name") == "Lounge", "TV added")
    tid = r["tvs"][0]["id"]
    # an update asked for through the relay (an API key): the real packager signs under the helper's pseudo-terminal
    jobs.append({"id": 11, "action": "update", "tvs": [tid], "tv": None})
    ok(until(lambda: any((b.get("done") or {}).get("id") == 11 for b in posted), 240), "the relayed update posted done")
    d = next(b["done"] for b in posted if (b.get("done") or {}).get("id") == 11)
    print("  done:", json.dumps(d)[:400])
    wgts = [os.path.join(a, f) for a, _, fs in os.walk(os.path.join(data, "tvsign-builds")) for f in fs if f.endswith(".wgt")]
    names = sorted(zipfile.ZipFile(wgts[0]).namelist()) if wgts else []
    print("  build:", wgts, names)
    ok(len(wgts) == 1 and "author-signature.xml" in names and "signature1.xml" in names,
       "signed by Samsung's real packager inside the helper (pseudo-terminal), the Tizen 5 build")
    ok(zipfile.ZipFile(wgts[0]).getinfo("icon.png").file_size == os.path.getsize(os.path.join(launcher, "icon-ru7100.png")), "with the wide icon")
    # (Samsung's own `tizen install` writes its default config when there's none: never pointing at ours)
    cfg = os.path.join(root, "tools", ".tizen-cli-config")
    ok(not os.path.exists(cfg) or "stormamp-tvsign" not in open(cfg, encoding="latin-1").read(), ".tizen-cli-config never left pointing at the temporary profile")
    if os.path.exists(cfg) and not cfg_was: os.remove(cfg)
    ok(all("testpw123" not in json.dumps(b) for b in posted) and all("testpw123" not in json.dumps(m) for m in lines), "no password in anything said")
    ok(all(c == "ppe_session=t1" and x == "1" for path, c, x in asked if path.startswith("/api/tvapp/")), "signed in as the page (cookie, X-PPE)")
finally:
    try: p.stdin.close()
    except Exception: pass
    try: p.wait(10)
    except Exception: p.kill()
    os.remove(sdb); shutil.move(sdb + ".real", sdb)
    shutil.rmtree(data, ignore_errors=True)
    srv.shutdown()
print("helper exit", p.returncode, "| stderr:", "".join(errs)[-300:].strip())
print("FAIL helper tvsign" if fails else "ok helper tvsign")
