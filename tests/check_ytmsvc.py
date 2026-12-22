"""Offline: one person's own YouTube Music (musicservices.Service with a uid). Whose settings
it reads and writes, whose Plex it copies from, and that two people never see each other's.
A stand-in for app and a temporary folder: no Plex, no Google, no real data folder."""
import json
import os
import sys
import tempfile
import threading
import types

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
import ytmpeople  # noqa: E402

bad = []


def is_(what, got, want):
    if got != want:
        bad.append(f"{what}: {got!r} - wanted {want!r}")


d = tempfile.mkdtemp(prefix="stormamp-ytmsvc-")

# ---------------------------------------------------------------- a stand-in for app
class FakeAuth:
    def __init__(self):
        self.settings = {"ytmusic": {"session": "dpapi:OWNER-COOKIES",
                                     "sessionUser": {"name": "Owner"}, "playlists": ["1"], "nightly": True}}

    def save_setting(self, key, value):
        self.settings[key] = value


app = types.ModuleType("app")
app.OWNER = "owner"
app.auth = FakeAuth()
app.ytm_people = ytmpeople.People(os.path.join(d, "ytm-people.json"))
app.plex = object()
app.library = lambda: {}
app.ApiError = type("ApiError", (Exception,), {"__init__": lambda self, s, m: Exception.__init__(self, m)})
PLEXES = {"owner": "the owner's Plex", "plex:2": "Guest's Plex"}
app.plex_for = lambda uid, force=False: PLEXES.get(uid)
sys.modules["app"] = app
import musicservices  # noqa: E402
musicservices.app = app                  # (app.py sets this itself as it starts)
musicservices.owner_plex = lambda: PLEXES["owner"]

owner = musicservices.YTMusicService()
hers = musicservices.YTMusicService("plex:2")

# ---------------------------------------------------------------- whose settings
is_("the owner's are settings.json's", owner.cfg()["sessionUser"], {"name": "Owner"})
is_("hers are empty to begin with", hers.cfg().get("sessionUser"), None)
is_("and not the owner's session", hers.cfg().get("session"), None)

# ---------------------------------------------------------------- saving stays hers
hers.save(session="dpapi:HER-COOKIES", sessionUser={"name": "Guest"}, playlists=["77"])
is_("hers came back", (hers.cfg()["sessionUser"], hers.cfg()["session"], hers.cfg()["playlists"]),
    ({"name": "Guest"}, "dpapi:HER-COOKIES", ["77"]))
is_("the owner's untouched", (owner.cfg()["sessionUser"], owner.cfg()["session"], owner.cfg()["playlists"]),
    ({"name": "Owner"}, "dpapi:OWNER-COOKIES", ["1"]))
is_("hers went to the people file, not settings.json",
    json.load(open(os.path.join(d, "ytm-people.json"), encoding="utf-8"))["plex:2"]["session"], "dpapi:HER-COOKIES")
owner.save(playlists=["1", "2"])
is_("the owner's save still goes to settings.json", app.auth.settings["ytmusic"]["playlists"], ["1", "2"])
is_("and hers is still hers", hers.cfg()["playlists"], ["77"])

# a third person sees nothing of hers
theirs = musicservices.YTMusicService("plex:9")
is_("a third person starts clean", theirs.cfg().get("session"), None)

# ---------------------------------------------------------------- the old Google sign-in, forgotten
# (2026-11-17) what was kept of it - the owner's Google Cloud client and everyone's Google
# tokens and account - is thrown away as StormAmp starts; nothing else is touched
OLD = {"clientId": "1-x.apps.googleusercontent.com", "secret": "dpapi:SECRET", "oauth": "dpapi:TOKENS",
       "user": {"name": "Owner", "email": "owner@example.com"}, "googleLapsed": {"at": 1}}
app.auth.settings["ytmusic"] = {**app.auth.settings["ytmusic"], **OLD}
hers.save(oauth="dpapi:HER-TOKENS", user="guest@example.com")
musicservices.forget_google()
own = app.auth.settings["ytmusic"]
is_("the owner's Google client and sign-in are gone", [k for k in OLD if k in own], [])
is_("the owner's session and playlists stay", (own["session"], own["playlists"]), ("dpapi:OWNER-COOKIES", ["1", "2"]))
on_disk = json.load(open(os.path.join(d, "ytm-people.json"), encoding="utf-8"))["plex:2"]
is_("hers are gone, on disk too", [k for k in OLD if k in on_disk], [])
is_("her session and playlists stay", (on_disk["session"], on_disk["playlists"]), ("dpapi:HER-COOKIES", ["77"]))
saved = []
real_save = app.auth.save_setting
app.auth.save_setting = lambda k, v: saved.append(k)
musicservices.forget_google()
app.auth.save_setting = real_save
is_("again: nothing to do, nothing saved", saved, [])

# ---------------------------------------------------------------- whose Plex
is_("the owner copies from the owner's Plex", owner.plex(), "the owner's Plex")
is_("she copies from her own", hers.plex(), "Guest's Plex")

# ---------------------------------------------------------------- each runs on its own
is_("their own sign-in client", owner._api_key is hers._api_key, True)   # (both None to begin with)
is_("their own sync locks", owner._sync_lock is not hers._sync_lock, True)
is_("their own upload queues", owner._upload_queue is not hers._upload_queue, True)
is_("their own renew locks", owner._renew_lock is not hers._renew_lock, True)
is_("and nothing is a class attribute by mistake",
    [k for k, v in vars(musicservices.YTMusicService).items() if isinstance(v, (dict, list, set, threading.Lock().__class__))], [])

# ---------------------------------------------------------------- which service has people
is_("YouTube Music can be other people's", musicservices.YTMusicService.people, True)
is_("...and so can Tidal (2026-11-15)", musicservices.TidalService.people, True)

print("ytmsvc ok" if not bad else "FAILED:\n" + "\n".join(bad))
sys.exit(1 if bad else 0)
