# REAL SERVICES: run only on purpose (it uses the real sign-ins, Plex or YouTube Music; moved from tests/ by the 2026-11-20 audit)
"""Read-only check of the YouTube Music sign-ins StormAmp has saved: run it on the StormAmp PC.
It changes nothing, and prints no cookie or token values (only names, counts, ids and titles).

    python tools\\dev\\ytm_check.py
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, HERE)
import dpapi  # noqa: E402
import ytmusic  # noqa: E402
from ytmusicapi import YTMusic as Api  # noqa: E402

c = json.load(open(os.path.join(HERE, "settings.json"), encoding="utf-8"))["ytmusic"]
state = json.load(open(os.path.join(HERE, "ytmusic.json"), encoding="utf-8"))
saved = {pid: p.get("tidalId") for pid, p in (state.get("playlists") or {}).items() if p.get("tidalId")}
print("Saved YT copies:", {k: f"{v} ({len(v)} chars)" for k, v in saved.items()})


def short(e):
    s = f"{type(e).__name__}: {e}"
    return s[:300] + ("..." if len(s) > 300 else "")


def check(label, api):
    print(f"\n=== {label} ===")
    try:
        info = api.get_account_info()
        print("account:", info.get("accountName"), info.get("channelHandle"))
    except Exception as e:
        print("account: FAILED", short(e))
    try:
        pls = api.get_library_playlists(limit=None)
        print(f"library: {len(pls)} playlists")
        for p in pls:
            pid = p.get("playlistId") or ""
            print(f"   {pid:40} {len(pid):3}  {p.get('title')}")
    except Exception as e:
        print("library: FAILED", short(e))
    for pid in list(saved.values())[:2]:
        try:
            r = api.get_playlist(pid, limit=5)
            print(f"read {pid}: OK '{r.get('title')}', {r.get('trackCount')} songs")
        except Exception as e:
            print(f"read {pid}: FAILED", short(e))


if c.get("session"):
    cookie = dpapi.unprotect(c["session"])
    names = [kv.split("=", 1)[0].strip() for kv in cookie.split(";") if "=" in kv]
    dup = sorted({n for n in names if names.count(n) > 1})
    print(f"\nBrowser sign-in cookie header: {len(cookie)} chars, {len(names)} cookies; repeated names: {dup or 'none'}")
    check("Browser sign-in (as saved)", Api(ytmusic.session_headers(cookie)))
    if dup:
        seen, keep = set(), []
        for kv in cookie.split(";"):
            n = kv.split("=", 1)[0].strip()
            if n not in seen:
                seen.add(n)
                keep.append(kv.strip())
        check("Browser sign-in (repeated names dropped)", Api(ytmusic.session_headers("; ".join(keep))))
else:
    print("\n(no browser sign-in saved)")

if "--renew" in sys.argv:
    # What StormAmp's automatic renewal would make (hidden Edge on the sign-in window's
    # profile, at YouTube Music for 20 s), checked here and NOT saved.
    print("\nRenewing from the sign-in window's profile (about 25 s)...")
    renewed = ytmusic.BrowserSignIn(os.path.join(HERE, "cache"), c.get("sessionBrowser") or "edge").renew()
    if not renewed:
        print("couldn't renew: the sign-in window is open (or there's no profile)")
    else:
        print("renewed cookies:", "the same as saved" if renewed == dpapi.unprotect(c.get("session") or "") else "different from saved")
        check("Browser sign-in (renewed, not saved)", Api(ytmusic.session_headers(renewed)))
