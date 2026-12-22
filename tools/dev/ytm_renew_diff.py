# REAL SERVICES: run only on purpose (it uses the real sign-ins, Plex or YouTube Music; moved from tests/ by the 2026-11-20 audit)
"""Which cookies does StormAmp's hourly renewal actually change? Read-only, on the StormAmp PC.

The browser session is renewed by opening music.youtube.com in StormAmp's own browser profile
(ytmusic.BrowserSignIn.renew), which only the owner, on this PC, can do. A plain fetch of the
same page from anywhere hands back the SIDCC cookies - so if the renewal changes only those,
per-person sessions can be kept alive from the server with no browser at all.

It waits for the server's own next renewal (it changes nothing itself), then says which cookie
names changed value. Values are compared as SHA-256 digests and never printed, shown or saved.

    python tools\\dev\\ytm_renew_diff.py [minutes to wait, default 40]
"""
import datetime
import hashlib
import json
import os
import sys
import time

DATA = os.environ.get("STORMAMP_DATA") or r"C:\StormAmp Data"
HERE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, HERE)
import dpapi  # noqa: E402

WAIT_MINUTES = int(sys.argv[1]) if len(sys.argv) > 1 else 40


def sample():
    """{"at": when it was renewed, "cookies": {name: digest of its value}} - no values kept."""
    cfg = json.load(open(os.path.join(DATA, "settings.json"), encoding="utf-8")).get("ytmusic") or {}
    if not cfg.get("session"):
        sys.exit("No browser sign-in saved.")
    cookie = dpapi.unprotect(cfg["session"])
    out = {}
    for kv in cookie.split(";"):
        if "=" in kv:
            name, value = kv.split("=", 1)
            out[name.strip()] = hashlib.sha256(value.strip().encode()).hexdigest()[:12]
    return {"at": cfg.get("sessionAt") or 0, "cookies": out}


first = sample()
when = datetime.datetime.fromtimestamp(first["at"]).strftime("%H:%M:%S")
print(f"Now: {len(first['cookies'])} cookies, renewed at {when} "
      f"({(time.time() - first['at']) / 60:.0f} minutes ago)")
print(f"Waiting up to {WAIT_MINUTES} minutes for the server's own next renewal...", flush=True)

end = time.time() + WAIT_MINUTES * 60
second = None
while time.time() < end:
    time.sleep(30)
    s = sample()
    if s["at"] != first["at"]:
        second = s
        break
if not second:
    sys.exit(f"No renewal in {WAIT_MINUTES} minutes (the keep-alive skips one while a sync, "
             "uploads or the sign-in window are going).")

print(f"Renewed at {datetime.datetime.fromtimestamp(second['at']).strftime('%H:%M:%S')}, "
      f"{(second['at'] - first['at']) / 60:.0f} minutes after the last one\n")
before, after = first["cookies"], second["cookies"]
changed = sorted(n for n in before if n in after and before[n] != after[n])
same = sorted(n for n in before if n in after and before[n] == after[n])
gone = sorted(set(before) - set(after))
new = sorted(set(after) - set(before))
print(f"changed value ({len(changed)}): {', '.join(changed) or 'none'}")
print(f"unchanged     ({len(same)}): {', '.join(same) or 'none'}")
if gone:
    print(f"no longer there ({len(gone)}): {', '.join(gone)}")
if new:
    print(f"new ({len(new)}): {', '.join(new)}")

PAGE_GIVES = {"SIDCC", "__Secure-1PSIDCC", "__Secure-3PSIDCC", "VISITOR_INFO1_LIVE", "VISITOR_PRIVACY_METADATA"}
missed = [n for n in changed if n not in PAGE_GIVES]
print("\n================ what this means")
if not changed:
    print("  the renewal changed nothing: whatever keeps the session alive, it isn't new cookies")
elif not missed:
    print("  everything the renewal changes is what a plain page fetch hands back as well,")
    print("  so a per-person session can be kept alive from the server, with no browser.")
else:
    print(f"  the renewal also changes {', '.join(missed)}, which a plain page fetch did not give,")
    print("  so a server-side fetch alone may not be enough: the phone would have to renew.")
