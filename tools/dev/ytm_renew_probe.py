# REAL SERVICES: run only on purpose (it uses the real sign-ins, Plex or YouTube Music; moved from tests/ by the 2026-11-20 audit)
"""Does a YouTube Music web session renew itself without a browser? Read-only, on the StormAmp PC.

Today the browser session is kept alive by opening music.youtube.com in StormAmp's own browser
profile every hour (ytmusic.BrowserSignIn.renew) - which only works for the owner, on this PC.
For anyone else (per-person YouTube Music), that profile doesn't exist, so the question is
whether Google hands back refreshed cookies on ordinary requests:

  A. the youtubei API calls ytmusicapi makes (through a requests.Session we own)
  B. a plain fetch of music.youtube.com with the same cookies

It makes two requests with the saved sign-in and prints only cookie NAMES, counts and expiry
times - never a cookie, token or header value. It saves nothing and changes nothing.

    python tools\\dev\\ytm_renew_probe.py
"""
import datetime
import json
import os
import sys

HERE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, HERE)
import requests  # noqa: E402
import dpapi  # noqa: E402
import ytmusic  # noqa: E402
from ytmusicapi import YTMusic as Api  # noqa: E402

DATA = os.environ.get("STORMAMP_DATA") or r"C:\StormAmp Data"
cfg = json.load(open(os.path.join(DATA, "settings.json"), encoding="utf-8")).get("ytmusic") or {}
if not cfg.get("session"):
    sys.exit("No browser sign-in saved: nothing to probe.")
cookie = dpapi.unprotect(cfg["session"])
names = sorted({kv.split("=", 1)[0].strip() for kv in cookie.split(";") if "=" in kv})
age = (datetime.datetime.now() - datetime.datetime.fromtimestamp(cfg.get("sessionAt") or 0))
print(f"The saved session: {len(names)} cookies, last renewed {age.total_seconds() / 60:.0f} minutes ago")
print("  names:", ", ".join(names))


def show(what, jar, headers_seen):
    """What came back, by name only."""
    got = sorted({c.name for c in jar})
    print(f"\n--- {what}")
    print(f"  Set-Cookie headers seen: {headers_seen}")
    if not got:
        print("  nothing came back: this request doesn't renew the session")
        return set()
    for c in sorted(jar, key=lambda c: c.name):
        when = datetime.datetime.fromtimestamp(c.expires).strftime("%d %b %Y") if c.expires else "session"
        print(f"  {c.name:28} expires {when}")
    return set(got)


# ---- A: the API calls StormAmp already makes, through a session we own
mine = requests.Session()
api = Api(ytmusic.session_headers(cookie), requests_session=mine)
sent = []
hook = lambda r, *a, **k: sent.append(r.headers.get("set-cookie") is not None)
mine.hooks["response"].append(hook)
try:
    info = api.get_account_info()
    print(f"\nthe API answered for: {info.get('accountName')}")
except Exception as e:
    print(f"\nthe API call failed: {type(e).__name__}: {str(e)[:200]}")
a_names = show("A. youtubei API call (get_account_info)", mine.cookies, sum(1 for x in sent if x))

# ---- B: a plain page fetch, as the browser profile does when StormAmp renews
page = requests.Session()
try:
    r = page.get(ytmusic.ORIGIN + "/", headers={"cookie": cookie, "user-agent": ytmusic.session_headers(cookie).get("user-agent", "Mozilla/5.0")},
                 timeout=30)
    print(f"\nthe page answered: HTTP {r.status_code}, {len(r.content)} bytes")
except Exception as e:
    print(f"\nthe page fetch failed: {type(e).__name__}: {str(e)[:200]}")
b_names = show("B. a plain fetch of music.youtube.com", page.cookies, 1 if page.cookies else 0)

# ---- what it means
KEEPS_YOU_IN = {"SID", "HSID", "SSID", "APISID", "SAPISID", "__Secure-1PSID", "__Secure-3PSID",
                "__Secure-1PSIDTS", "__Secure-3PSIDTS", "LOGIN_INFO"}
print("\n================ what this means")
for what, got in (("A (API calls)", a_names), ("B (page fetch)", b_names)):
    useful = got & KEEPS_YOU_IN
    print(f"  {what}: {len(got)} cookies back, {len(useful)} of them sign-in ones"
          + (f" ({', '.join(sorted(useful))})" if useful else ""))
print("  A sign-in cookie coming back means the session can be kept alive by using it,")
print("  with no browser profile - which is what per-person YouTube Music needs.")
