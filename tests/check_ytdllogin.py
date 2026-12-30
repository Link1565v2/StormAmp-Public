r"""The spare Google account for downloads (ytdl.Login, app.ytdl_login_save; 30 Dec 2026). Made-up cookies and stand-ins
only: no yt-dlp, no YouTube, no real sign-in.

What it checks: it's used only when YouTube refuses without one; yt-dlp has it as a file that's gone afterwards; what
yt-dlp renewed is kept; one that has ended isn't used again; it's kept encrypted, never logged or shown; the account the
playlists sync with is refused, and so is one of several accounts.
"""
import json
import os
import subprocess
import sys
import tempfile

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import ytdl                             # noqa: E402
import app                              # noqa: E402
import auth as authmod                  # noqa: E402

bad = 0


def check(ok, what):
    global bad
    bad += not ok
    print(("PASS  " if ok else "FAIL  ") + what, flush=True)


TMP = tempfile.mkdtemp(prefix="stormamp-ytdllogin-")
app.auth = authmod.Auth(TMP) if not getattr(app, "auth", None) else app.auth
COOKIE = "SID=made-up-sid; SAPISID=made-up-sapi; __Secure-3PAPISID=made-up-3p; LOGIN_INFO=made-up-info"
BOT = "ERROR: [youtube] x: Sign in to confirm you\ufffdre not a bot. Use --cookies"
AGE = "ERROR: [youtube] x: Sign in to confirm your age."
logged, cmds, files = [], [], []
mode = {"plain": BOT, "login": None, "warn": "", "renew": None}


def run(cmd, **k):
    cmds.append(cmd)
    login = "--cookies" in cmd
    if login:
        p = cmd[cmd.index("--cookies") + 1]
        text = open(p, encoding="utf-8").read()
        files.append((p, text))
        if mode["renew"]:
            open(p, "w", encoding="utf-8").write(text.replace("made-up-sid", mode["renew"]))
    said = mode["login" if login else "plain"]
    return subprocess.CompletedProcess(cmd, 1 if said else 0, "", (mode["warn"] if login else "") + (said or ""))


class Fake:
    """YouTube Music, saying who a sign-in is."""
    who = {"name": "Spare", "handle": "@spare"}

    def __init__(self, session=None):
        pass

    def session_me(self):
        return dict(self.who)


app.ytmusic.YTMusic = Fake
app.ytmusic.available = lambda: None
app.SERVICES["ytm"].cfg = lambda: {"sessionUser": {"name": "Main", "handle": "@main"}}
clock = [1_800_000_000.0]
L = ytdl.Login(os.path.join(TMP, "login"), app.ytdl_login_load,
               lambda c, at: app._ytdl_login_change(at, session=app.dpapi.protect(c)), app.ytdl_login_trouble,
               app.ytmusic.only_needed, now=lambda: clock[0])
D = ytdl.Downloader(os.path.join(TMP, "ytdl.json"), None, dict, lambda: TMP, dict, lambda: "ff", lambda u: None,
                    log=logged.append, run=run, now=lambda: clock[0], login=L)
CMD = ["yt-dlp", "--ignore-config", "--no-cookies", "--no-cookies-from-browser", "--", "https://example.test/x"]


def refused(b):
    try:
        app.ytdl_login_save(b)
        return ""
    except app.ApiError as e:
        return str(e)


# none added
r, used = D._ytdlp(CMD, 5)
check(not used and r.returncode == 1 and len(cmds) == 1, "none added: asked once, without one")
check("add a spare Google account" in ytdl.why_failed(r, used)[0], "none added: the message says one can be added")

# what's refused
check("isn't a signed-in" in refused({"cookie": "SID=x"}), "save: not a signed-in page's, refused")
check("isn't a signed-in" in refused({"cookie": ["x"]}), "save: not text, refused")
check("more than one account" in refused({"cookie": COOKIE, "authuser": "1"}), "save: one of several accounts, refused")
Fake.who = {"name": "Other", "handle": "@main"}
check("syncs your playlists" in refused({"cookie": COOKIE}), "save: the playlists' own account, refused")
Fake.who = {"name": "Main", "handle": ""}
check("syncs your playlists" in refused({"cookie": COOKIE}), "save: ...told by its name when there's no handle")
Fake.who = {"name": "", "handle": ""}
check("isn't signed in" in refused({"cookie": COOKIE}), "save: nobody's, refused")
check(not app.ytdl_login_status()["on"], "save: nothing kept from any of those")
Fake.who = {"name": "Main", "handle": "@spare"}
check(refused({"cookie": COOKIE + "; PREF=what-they-browsed", "authuser": "0"}) == "", "save: a spare one with the same name but its own handle is taken")
kept = json.dumps(app.auth.settings["ytdlLogin"])
check("made-up" not in kept and "browsed" not in app.ytdl_login_load()["cookie"], "save: kept encrypted, and only the sign-in")
st = app.ytdl_login_status()
check(st["on"] and st["user"] == "@spare" and "made-up" not in json.dumps(st) and "session" not in st, "status: who it is, never the sign-in")

# used only when YouTube wants one
cmds.clear(); mode["plain"] = None
r, used = D._ytdlp(CMD, 5)
check(not used and len(cmds) == 1, "used: not when YouTube answers without it")
mode["plain"] = "ERROR: [youtube] x: Private video"
r, used = D._ytdlp(CMD, 5)
check(not used and len(cmds) == 2, "used: not for a private video")
mode["plain"], mode["renew"] = AGE, "renewed-sid"
cmds.clear()
r, used = D._ytdlp(CMD, 5)
check(used and r.returncode == 0 and len(cmds) == 2, "used: for an age-restricted one, after asking without it")
c = cmds[1]
check("--no-cookies" not in c and "--no-cookies-from-browser" in c and "--sleep-requests" in c and c[-2:] == CMD[-2:], "used: given as a file, slower, the address still last")
p, text = files[-1]
check(text.startswith("# Netscape") and ".youtube.com\tTRUE\t/\tTRUE\t" in text and "\tSAPISID\tmade-up-sapi" in text, "used: a cookies file yt-dlp reads")
check(not os.path.exists(p) and not os.listdir(L.folder), "used: that file is gone afterwards")
check("SID=renewed-sid" in app.ytdl_login_load()["cookie"], "used: what yt-dlp renewed is kept")
mode["renew"] = None

# the "not a bot" check lasts: it's given at once for a while, then without it first again
mode["plain"] = BOT; cmds.clear()
D._ytdlp(CMD, 5); D._ytdlp(CMD, 5)
check([("--cookies" in x) for x in cmds] == [False, True, True], "bot check: given at once the next time")
clock[0] += L.AGAIN + 1; cmds.clear()
D._ytdlp(CMD, 5)
check([("--cookies" in x) for x in cmds] == [False, True], "bot check: without it first again after a while")

# refused all the same, and ended
mode["login"] = BOT
r, used = D._ytdlp(CMD, 5)
check("even with the spare" in ytdl.why_failed(r, used)[0] and app.ytdl_login_status()["problem"], "refused with it too: said, here and in Settings")
mode["login"] = None
D._ytdlp(CMD, 5)
check(app.ytdl_login_status()["problem"] is None, "...and cleared once it works")
mode["warn"], mode["login"] = "WARNING: [youtube] The provided YouTube account cookies are no longer valid.\n", BOT
D._ytdlp(CMD, 5)
check("has ended" in app.ytdl_login_status()["problem"] and app.ytdl_login_load() is None, "ended: said, and not used again")
clock[0] += L.AGAIN + 1; cmds.clear()
D._ytdlp(CMD, 5)
check(len(cmds) == 1, "ended: only asked without it")

# replaced or taken off while a download had the old one: the old one never comes back
check(refused({"cookie": COOKIE}) == "" and app.ytdl_login_load(), "added again: used again")
old = app.ytdl_login_load()["at"]
app.ytdl_login_save({"forget": True})
app._ytdl_login_change(old, session=app.dpapi.protect("SID=late"))
check(not app.ytdl_login_status()["on"] and "ytdlLogin" not in app.auth.settings, "Forget It: gone, and a late renewal doesn't bring it back")
check(not any("made-up" in str(x) or "renewed-sid" in str(x) for x in logged), "log: never the sign-in")

# a file a stopped server left is cleared at the next start; a value can't add a line of its own
os.makedirs(os.path.join(TMP, "login", "left"))
L2 = ytdl.Login(os.path.join(TMP, "login"), lambda: None, None, None, None)
check(not os.path.exists(L2.folder), "start: a file left behind is cleared")
with L2.file({"cookie": "A=ok; B=x\ty\n.evil\tTRUE"}) as p:
    check(open(p, encoding="utf-8").read().count("\n") == 2, "file: a value with a tab or line end is left out")

print(f"\n{'FAIL' if bad else 'PASS'}  the spare account for downloads: {bad} wrong")
sys.exit(1 if bad else 0)
