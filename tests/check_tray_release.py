"""Offline: the tray's updater checks the release itself (tools\\tray\\Release.cs, audit 2026-11-27), with keys made here
(never the project's private one). Compiles Release.cs with a small harness, using the C# compiler that comes with
Windows (as the real build does), and has it check:

- Ed25519 against RFC 8032's first test vector and against signatures Python's cryptography makes (the library
  updates.py checks with), and that a changed message, signature or key, or an S past the group order, is refused;
- Release.Refused on apply.json as updates.py writes it: fine when signed and matching; refused when the signature is
  another key's, the list is missing, the version or the installer's hash isn't the signed one, or it isn't newer;
- that the key built into Release.cs is updates.PUBLIC_KEY;
- (review 2026-11-27) HeldFile: the installer, once opened and hashed, can't be written, deleted, moved or replaced until
  it has run, and still runs (and can read itself, as an installer does) while held;
- Kept: the list of the copy kept before an update, and that Roll Back's check against it refuses a copy with a file
  changed, added or missing, or with no list; and that the updater asks both before it runs or puts back anything,
  and leaves result.json before it starts the server again when an update didn't go ahead.

    python -I tests\\check_tray_release.py
"""
import base64
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import updates  # noqa: E402
from cryptography.hazmat.primitives import serialization  # noqa: E402
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra if not cond else ''}")


src = open(os.path.join(ROOT, "tools", "tray", "Release.cs"), encoding="utf-8").read()
check("the key built into the tray is updates.py's", f'PublicKey = "{updates.PUBLIC_KEY}"' in src)
tray = open(os.path.join(ROOT, "tools", "tray", "StormAmp.cs"), encoding="utf-8").read()
check("the tray's updater asks Release.Refused before running an installer",
      tray.index("Release.Refused(job") < tray.index("new ProcessStartInfo(inst,"))

# (review 2026-11-27) what's checked is what runs; Roll Back checks the copy kept; a failure is said before the restart
check("the installer is opened once and held while it's checked, the copy is made and it runs",
      "new HeldFile(inst)" in tray and "Sha256(inst)" not in tray and "using (held) stopped = RunInstaller(" in tray
      and tray.index("static Dictionary<string, object> RunInstaller(") < tray.index("new ProcessStartInfo(inst,")
      and "Release.Refused(job, held.Sha256," in tray)
check("Roll Back checks the copy kept against the program folder's list before putting it back",
      "Kept.Differs(prev, Path.Combine(app, Kept.ListName))" in tray
      and tray.index("Kept.Differs(prev") < tray.index("string err = Restore();"))
check("...which is written in the program folder when the copy is made, and left alone by the copying",
      "string list = Path.Combine(app, Kept.ListName);" in tray and "/XF \" + Kept.ListName + \"" in tray
      and tray.index("int rc = Robocopy(app, prev);") < tray.index("Kept.Write(app, list)") < tray.index("new ProcessStartInfo(inst,"))
check("an update that didn't go ahead: result.json is left before the server is started again",
      not re.search(r"StartTray\(\);\s+return Result\(false", tray)
      and re.search(r"Back\(Dictionary<string, object> result\)\s+\{\s+Leave\(result\);\s+StartTray\(\);", tray) is not None
      and tray.index("Back(failed);") < tray.index("if (!Healthy(from))"))

csc = os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe")
if not os.path.exists(csc):
    print("SKIP  no C# compiler on this machine (it comes with Windows)")
    sys.exit(1 if fails else 0)

HARNESS = r"""
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Web.Script.Serialization;
static class Harness
{
    static string Try(Action a)
    {
        try { a(); return "done"; }
        catch (IOException) { return "held"; }
        catch (UnauthorizedAccessException) { return "held"; }
    }

    // (the file held as the updater holds the installer: what can and can't be done with it meanwhile)
    static string Held(string path, string other)
    {
        var r = new List<string>();
        using (var h = new HeldFile(path))
        {
            r.Add(h.Sha256);
            r.Add(Try(delegate { using (File.Open(path, FileMode.Open, FileAccess.Write, FileShare.ReadWrite | FileShare.Delete)) { } }));
            r.Add(Try(delegate { File.Delete(path); }));
            r.Add(Try(delegate { File.Move(path, path + ".moved"); }));
            r.Add(Try(delegate { File.Copy(other, path, true); }));
            var psi = new ProcessStartInfo(path, "selfread");
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            using (var p = Process.Start(psi)) { p.WaitForExit(30000); r.Add("ran:" + p.ExitCode); }
        }
        r.Add(Try(delegate { File.Delete(path); }));
        return string.Join("|", r);
    }

    static int Main(string[] args)
    {
        if (args.Length == 1 && args[0] == "selfread")
        {
            // (as an installer reads its own file for what's packed in it: for reading, others may read)
            try { using (var f = new FileStream(Assembly.GetExecutingAssembly().Location, FileMode.Open, FileAccess.Read, FileShare.Read)) f.ReadByte(); return 0; }
            catch (Exception) { return 3; }
        }
        var js = new JavaScriptSerializer();
        var cases = js.Deserialize<List<Dictionary<string, object>>>(File.ReadAllText(args[0]));
        var outp = new List<string>();
        foreach (var c in cases)
        {
            if ((string)c["kind"] == "held") outp.Add(Held((string)c["path"], (string)c["other"]));
            else if ((string)c["kind"] == "list") { Kept.Write((string)c["folder"], (string)c["list"]); outp.Add("written"); }
            else if ((string)c["kind"] == "differs") outp.Add(Kept.Differs((string)c["folder"], (string)c["list"]) ?? "null");
            else if ((string)c["kind"] == "verify")
                outp.Add(Ed25519.Verify(Convert.FromBase64String((string)c["key"]), Convert.FromBase64String((string)c["msg"]),
                                        Convert.FromBase64String((string)c["sig"])) ? "true" : "false");
            else
                outp.Add(Release.Refused((Dictionary<string, object>)c["job"], (string)c["sha"], (string)c["installed"], (string)c["key"]) ?? "null");
        }
        File.WriteAllLines(args[1], outp);
        return 0;
    }
}
"""

b64 = lambda b: base64.b64encode(b).decode()
raw = lambda k: k.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
key, other = Ed25519PrivateKey.generate(), Ed25519PrivateKey.generate()
KEY = b64(raw(key))
L = 2 ** 252 + 27742317777372353535851937790883648493

V, R = [], []           # verify cases (what's wanted, what it is); Refused cases
# RFC 8032 7.1, test 1: an empty message
rfc_pub = bytes.fromhex("d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a")
rfc_sig = bytes.fromhex("e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b")
V.append(("RFC 8032 test 1", True, rfc_pub, b"", rfc_sig))
V.append(("RFC 8032 test 1, a byte of message added", False, rfc_pub, b"x", rfc_sig))
for n in range(12):
    msg = os.urandom(n * 37)
    sig = key.sign(msg)
    V.append((f"a signature of {len(msg)} bytes, made by Python", True, raw(key), msg, sig))
    if msg:
        bad = bytearray(msg); bad[n % len(msg)] ^= 1
        V.append((f"...the message changed ({len(msg)} bytes)", False, raw(key), bytes(bad), sig))
    bs = bytearray(sig); bs[n % 64] ^= 0x10
    V.append((f"...the signature changed (byte {n % 64})", False, raw(key), msg, bytes(bs)))
    V.append(("...checked with another key", False, raw(other), msg, sig))
sig = key.sign(b"m")
s = int.from_bytes(sig[32:], "little") + L               # (the same S plus the group order: must be refused)
if s < 2 ** 256:
    V.append(("an S past the group order", False, raw(key), b"m", sig[:32] + s.to_bytes(32, "little")))
V.append(("a short signature", False, raw(key), b"m", sig[:63]))

exe = b"the installer " * 1000
import hashlib  # noqa: E402
sha = hashlib.sha256(exe).hexdigest()


def job(ver="1.2.3", signer=key, man=None, **over):
    man = man if man is not None else json.dumps({"version": ver, "installer": f"StormAmpServerSetup-{ver}.exe", "size": len(exe), "sha256": sha}).encode()
    j = {"version": ver, "installer": "x", "sha256": sha, "manifest": b64(man), "signature": b64(signer.sign(man)), "from": "1.2.2"}
    j.update(over)
    return j


R.append(("signed and as listed: goes ahead", None, job(), sha, "1.2.2"))
R.append(("no VERSION file to compare with: goes ahead", None, job(), sha, ""))
R.append(("signed with another key", "isn't signed with StormAmp's key", job(signer=other), sha, "1.2.2"))
R.append(("no signed list with it (an older server's apply.json)", "without its release's signed list", job(manifest="", signature=""), sha, "1.2.2"))
R.append(("apply.json's version isn't the signed one", "isn't the version its release signed", job(version="9.9.9"), sha, "1.2.2"))
R.append(("the installer isn't the signed one", "isn't the one its release signed", job(), hashlib.sha256(b"other").hexdigest(), "1.2.2"))
R.append(("apply.json's own hash changed to match another installer: still the signed one that counts",
          "isn't the one its release signed", job(sha256=hashlib.sha256(b"other").hexdigest()), hashlib.sha256(b"other").hexdigest(), "1.2.2"))
R.append(("the same version as installed", "isn't newer", job(), sha, "1.2.3"))
R.append(("an older signed release, played back", "isn't newer", job("1.0.0"), sha, "1.2.2"))
R.append(("a signature of other bytes than the list", "isn't signed", {**job(), "signature": b64(key.sign(b"something else"))}, sha, "1.2.2"))

cases = [{"kind": "verify", "key": b64(k), "msg": b64(m), "sig": b64(sg)} for _, _, k, m, sg in V]
cases += [{"kind": "refused", "job": j, "sha": h, "installed": inst, "key": KEY} for _, _, j, h, inst in R]
with tempfile.TemporaryDirectory() as d:
    open(os.path.join(d, "h.cs"), "w").write(HARNESS)
    r = subprocess.run([csc, "/nologo", "/target:exe", f"/out:{d}\\h.exe", "/reference:System.Numerics.dll", "/reference:System.Core.dll",
                        "/reference:System.Web.Extensions.dll", os.path.join(ROOT, "tools", "tray", "Release.cs"), os.path.join(d, "h.cs")],
                       capture_output=True, text=True)
    check("Release.cs builds", r.returncode == 0, r.stdout[-600:])
    if r.returncode == 0:
        json.dump(cases, open(os.path.join(d, "cases.json"), "w"))
        r = subprocess.run([os.path.join(d, "h.exe"), os.path.join(d, "cases.json"), os.path.join(d, "out.txt")], capture_output=True, text=True, timeout=120)
        got = open(os.path.join(d, "out.txt")).read().splitlines() if r.returncode == 0 else []
        check("the harness ran", len(got) == len(cases), (r.returncode, r.stdout[-400:], r.stderr[-400:]))
        if len(got) == len(cases):
            for (name, want, *_), g in zip(V, got):
                check("Ed25519: " + name, g == ("true" if want else "false"), g)
            for (name, want, *_), g in zip(R, got[len(V):]):
                check("Refused: " + name, g == "null" if want is None else want in g, g)

        def ask(*cases):
            """(the harness again, for cases that depend on what's on disk in between)"""
            json.dump(list(cases), open(os.path.join(d, "cases.json"), "w"))
            r = subprocess.run([os.path.join(d, "h.exe"), os.path.join(d, "cases.json"), os.path.join(d, "out.txt")], capture_output=True, text=True, timeout=120)
            return open(os.path.join(d, "out.txt")).read().splitlines() if r.returncode == 0 else [f"the harness stopped: {r.stderr[-300:]}"]

        # --- HeldFile: the installer between being checked and having run
        fake = os.path.join(d, "updates", "StormAmpServerSetup-9.9.9.exe")
        os.makedirs(os.path.dirname(fake))
        shutil.copy(os.path.join(d, "h.exe"), fake)             # (a program that reads its own file and ends, as "the installer")
        want_sha = hashlib.sha256(open(fake, "rb").read()).hexdigest()
        swap = os.path.join(d, "another.exe")
        open(swap, "wb").write(b"someone else's program")
        got = (ask({"kind": "held", "path": fake, "other": swap}) + [""])[0].split("|")
        check("HeldFile: hashed through the handle it's held by", got[0] == want_sha, got)
        check("...while held it can't be written to, deleted, moved or replaced", got[1:5] == ["held"] * 4, got)
        check("...and still runs, and can read its own file", got[5:6] == ["ran:0"], got)
        check("...and is let go afterwards (the server clears it away)", got[6:7] == ["done"] and not os.path.exists(fake), got)

        # --- Kept: the copy of the program folder, and the list Roll Back checks it against
        prog, kept, lst = os.path.join(d, "program"), os.path.join(d, "updates", "previous"), os.path.join(d, "program", "previous-files.sha256")
        for rel, body in (("app.py", b"print('one')\r\n"), ("VERSION", b"1.0.0"), ("static\\app.js", b"//js"), ("python\\Lib\\x.py", b"x = 1\n"),
                          ("__pycache__\\app.cpython-312.pyc", b"cache"), ("python\\Lib\\__pycache__\\x.pyc", b"cache")):
            os.makedirs(os.path.dirname(os.path.join(prog, rel)), exist_ok=True)
            open(os.path.join(prog, rel), "wb").write(body)
        shutil.copytree(prog, kept, ignore=shutil.ignore_patterns("__pycache__"))      # (as robocopy /MIR /XD __pycache__)
        differs = lambda: (ask({"kind": "differs", "folder": kept, "list": lst}) + [""])[0]
        check("Kept: no list in the program folder: refused", "no list" in differs())
        check("Kept: the list is written", ask({"kind": "list", "folder": prog, "list": lst}) == ["written"] and os.path.getsize(lst) > 4 * 65)
        check("...the copy as it was kept: goes ahead", differs() == "null", differs())
        check("...and so does the program folder itself, with the list in it", (ask({"kind": "differs", "folder": prog, "list": lst}) + [""])[0] == "null")
        os.makedirs(os.path.join(kept, "__pycache__"))
        open(os.path.join(kept, "__pycache__", "y.pyc"), "wb").write(b"not copied back either")
        check("...Python's caches don't count (they aren't put back)", differs() == "null", differs())
        open(os.path.join(kept, "app.py"), "wb").write(b"print('0ne')\r\n")              # (the same size, one letter)
        check("...a file changed: refused, naming it", "app.py has changed" in differs(), differs())
        open(os.path.join(kept, "app.py"), "wb").write(b"print('one')\r\n")
        check("...put right again: goes ahead", differs() == "null", differs())
        open(os.path.join(kept, "python", "sitecustomize.py"), "wb").write(b"import os")
        check("...a file added: refused, naming it", "sitecustomize.py wasn't in it" in differs(), differs())
        os.remove(os.path.join(kept, "python", "sitecustomize.py"))
        os.remove(os.path.join(kept, "static", "app.js"))
        check("...a file missing: refused, naming it", "app.js is missing" in differs(), differs())
        open(lst, "w").close()
        check("...an emptied list: refused", "empty" in differs(), differs())

print(f"\n{'all ok' if not fails else f'{fails} failed'}")
sys.exit(1 if fails else 0)
