"""A throwaway StormAmp for testing the Home Assistant integration: the real app.py, auth.py and remote.py,
temporary settings, a stand-in for Plex (covers only), on 127.0.0.1:<port>. Writes the keys to the file named third:
a control key, a read key, a play key, and a session (to act as a player and to revoke keys). Nothing real is touched.

    python stormamp_test_server.py <StormAmp folder> 8776
"""
import json
import os
import sys
import tempfile

REAL, PORT = sys.argv[1], sys.argv[2]
sys.path.insert(0, REAL)
os.environ["PPE_PORT"] = PORT
import app  # noqa: E402

app.remote_mod.WAIT = 3          # (long polls held 3 s, not 25: the tests run quicker)
app.remote_mod.GONE = 6


class FakePlex:
    _token = "x"

    def as_user(self, token):
        return self

    def thumb(self, path, size):
        return b"\x89PNG cover " + path.encode(), "image/png"

    def playlists(self):
        return [{"id": "7001", "title": "Favourites", "smart": False, "count": 3},
                {"id": "7002", "title": "Gym", "smart": False, "count": 1}]

    def playlist_items(self, pid):
        return [dict(t) for t in PLAYLIST_SONGS[pid]]


def song(rk, title, artist="Linkin Park"):
    return {"ratingKey": rk, "title": title, "artist": artist, "albumArtist": artist, "album": "Hybrid Theory",
            "albumKey": "501", "duration": 200000, "file": "/music/" + title + ".flac"}


PLAYLIST_SONGS = {"7001": [song("11", "Numb"), song("12", "In the End"), song("13", "Crawling")],
                  "7002": [song("21", "Stronger", "Kanye West")]}


class FakeLib:
    tracks = [song("12", "In the End"), song("31", "Hello", "Adele")]

    def get(self, rk):
        return next((t for t in self.tracks if t["ratingKey"] == str(rk)), None)

    def search(self, q, limit=50):
        from textsearch import Index
        idx = Index([[t["title"], t["artist"]] for t in self.tracks], second=(1,))
        return [self.tracks[d] for _, d in sorted(idx.find(q))][:limit]


class FakeBrowser:
    albums = {"501": {"thumb": "/library/metadata/501/thumb/7"}}


tmp = tempfile.mkdtemp()
app.auth = app.Auth(os.path.join(tmp, "settings.json"))
app.users = app.Users(os.path.join(tmp, "users.json"))
app.LAN = True
app.plex = FakePlex()
app.browser = lambda: FakeBrowser()
app.remote = app.remote_mod.Remote()


app._lib["lib"] = FakeLib()
app.shared_playlists = lambda uid: []
app.share_fields = lambda pid, uid: {}
out = {"control": app.auth.new_api_key(app.OWNER, "HA test", "control"),
       "read": app.auth.new_api_key(app.OWNER, "HA read test", "read"),
       "play": app.auth.new_api_key(app.OWNER, "HA play test", "play"),
       "session": app.auth.new_session(app.OWNER, "test player"), "cookie": app.COOKIE}
json.dump(out, open(sys.argv[3], "w"))
print(f"serving on 127.0.0.1:{PORT}", flush=True)
app.Server(("127.0.0.1", int(PORT)), app.Handler).serve_forever()
