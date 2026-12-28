"""The accent colour per app (auth.py Prefs "accentApps", 28 Dec 2026), with no server.

  - one colour for all their apps ("accent"), kept as before: someone's colour from before is theirs everywhere;
  - an app kind can have its own (a colour, or "own" for StormAmp's amber), changed a kind at a time; null follows
    "accent" again, and None clears them all; anything else is refused with nothing changed;
  - accent_for (the TV launch screen's /api/tvlook) gives a kind its own colour, or the one for all;
  - the web app, the TV page and the TV launch screen read it (app.js Accent, tv.js tvAccentFrom, app.py tvlook).
"""
import os
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import auth  # noqa: E402

bad = []


def check(what, ok):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        bad.append(what)


path = os.path.join(tempfile.mkdtemp(), "prefs.json")
P = auth.Prefs(path)
P.update("u", {"accent": "#A066FF"})
g = P.get("u")
check("a colour from before is the one for all, with no app of its own", g["accent"] == "#a066ff" and g["accentApps"] == {})
check("every kind takes it", all(P.accent_for("u", k) == "#a066ff" for k in auth.Prefs.ACCENT_APPS))
g = P.update("u", {"accentApps": {"windows": "#E5394B", "tv": "own"}})
check("kinds of their own, kept lower case", g["accentApps"] == {"windows": "#e5394b", "tv": "own"})
check("accent_for: own colour, amber as None, the rest the one for all",
      (P.accent_for("u", "windows"), P.accent_for("u", "tv"), P.accent_for("u", "android")) == ("#e5394b", None, "#a066ff"))
g = P.update("u", {"accent": "#1fb58f"})
check("changing the one for all keeps the apps' own", g["accent"] == "#1fb58f" and g["accentApps"] == {"windows": "#e5394b", "tv": "own"})
g = P.update("u", {"accentApps": {}})
check("an empty change changes nothing", g["accentApps"] == {"windows": "#e5394b", "tv": "own"})
g = P.update("u", {"accentApps": {"windows": None}})
check("null: that kind follows the one for all again", g["accentApps"] == {"tv": "own"} and P.accent_for("u", "windows") == "#1fb58f")
check("kept across a restart", auth.Prefs(path).get("u")["accentApps"] == {"tv": "own"})
for b in ({"accentApps": {"fridge": "#000000"}}, {"accentApps": {"tv": "red"}}, {"accentApps": ["tv"]},
          {"accent": "#000000", "accentApps": {"tv": "nope"}}):
    try:
        P.update("u", b)
        check(f"refused: {b}", False)
    except ValueError:
        check(f"refused, nothing changed: {b}", P.get("u")["accent"] == "#1fb58f" and P.get("u")["accentApps"] == {"tv": "own"})
check("None clears them all", P.update("u", {"accentApps": None})["accentApps"] == {})


def has(f, *bits):
    s = open(os.path.join(ROOT, f), encoding="utf-8").read()
    return all(b in s for b in bits)


check("app.js: Accent takes the prefs and saves for all or one kind", has("static/app.js", "Accent.take(p)", "body.accentApps = { [only]:", "body.accentApps = { [k]: null }"))
check("app.js: kinds as auth.py has them", has("static/app.js", *[f"{k}: \"" for k in auth.Prefs.ACCENT_APPS]))
check("tv.js: the TVs' own colour, at each read", has("static/tv.js", "function tvAccentFrom(p)", 'aa.hasOwnProperty("tv")', "tvAccentFrom(p);"))
check("app.py: the TV launch screen takes the TVs' own", has("app.py", 'prefs.accent_for(uid, "tv")'))
print("\nall ok" if not bad else f"\n{len(bad)} FAILED")
sys.exit(1 if bad else 0)
