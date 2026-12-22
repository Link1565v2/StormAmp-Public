r"""Activity's Plex rows, each matched to its own StormAmp player (app.py _players_playing), with
stand-ins only. Run:  python -I check_actmatch.py C:\path\to\StormAmp

The owner's case (2026-11-16): the Fold paused on Villain and the iPhone playing it are two Plex
rows of the same song; each row gets its own player's id (so Control and Bring Here show on the
iPhone's row), whichever order Plex lists them in. Plex's id for a device isn't passed to the page.
"""
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, sys.argv[1] if len(sys.argv) > 1 else ".."]
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app                      # noqa: E402
import remote as remotemod      # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


ME = app.OWNER
FOLD, IPHONE = "5264bb5e-aaaa", "8cebc1f3-bbbb.96g1pg"
song = {"ratingKey": "77", "title": "Villain", "artist": "From Ashes to New", "duration": 234000}


def report(did, name, kind, playing, pos):
    h = app.Handler.__new__(app.Handler)
    h.uid, h.guest, h.command, h.px, h.api_scope = ME, None, "POST", None, None
    h.client_address, h.headers = ("10.1.2.50", 0), {}     # (where from: remote.state is told since lent songs)
    body = {"id": did, "name": name, "kind": kind, "queue": {"tracks": [song], "index": 0},
            "state": {"track": song, "pos": pos, "playing": playing}}
    h._body = lambda: json.loads(json.dumps(body))
    h._send = lambda *a, **k: None
    h._remote_routes("/api/remote/state", {})


def rows(order):
    fold = {"ratingKey": "77", "title": "Villain", "user": "owner", "uid": ME, "player": "StormAmp on SM-X000B",
            "product": "StormAmp", "client": "playlists-" + FOLD, "state": "paused"}
    iph = {"ratingKey": "77", "title": "Villain", "user": "owner", "uid": ME, "player": "Safari on iOS",
           "product": "StormAmp", "client": "playlists-8cebc1f3-bbbb", "state": "playing"}
    return [fold, iph] if order else [iph, fold]


for order in (True, False):
    app.remote = remotemod.Remote()
    app.places.heard = lambda *a, **k: None
    report(FOLD, "owner's Z Fold7", "phone", False, 4)
    report(IPHONE, "Safari on iOS", "web", True, 58)
    s = rows(order)
    plexid = {id(x): x["client"] for x in s}
    extra = app._players_playing(s, time.time())
    by = {"Safari on iOS" if plexid[id(x)].endswith("bbbb") else "StormAmp on SM-X000B": x.get("playerId") for x in s}
    names = {x.get("playerId"): (x["player"], x.get("playerKind")) for x in s}
    tag = "Fold listed first" if order else "iPhone listed first"
    check(f"the iPhone's row is the iPhone's ({tag})", by["Safari on iOS"] == IPHONE, by)
    check(f"the Fold's row is the Fold's ({tag})", by["StormAmp on SM-X000B"] == FOLD, by)
    check(f"both can be controlled ({tag})", all(x.get("canControl") for x in s))
    check(f"the Fold's row says the name StormAmp knows it by ({tag})", names[FOLD] == ("owner's Z Fold7", "phone"), names)
    check(f"and the iPhone's, with its kind ({tag})", names[IPHONE] == ("Safari on iOS", "web"), names)
    check(f"no extra rows ({tag})", extra == [], extra)
    check(f"Plex's id for the device isn't passed on ({tag})", not any("client" in x for x in s))

print("actmatch ok" if not fails else f"FAILED: {fails}")
sys.exit(1 if fails else 0)
