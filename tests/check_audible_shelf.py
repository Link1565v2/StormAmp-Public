"""Audible downloads into the downloader's My Books (app.audible_to_shelf), against
tests/fake_abs.py, with the Libation helper's status stood in for. Offline.

    python tests\\check_audible_shelf.py          (about 10 s)

Checks: a book goes in once Audiobookshelf has it (found by the ASIN in its folder's name
or its details), not before; only for whoever's account it was downloaded under; the ones
downloaded before they linked too (from their account's book list), but not ones still
waiting; failed ones and other accounts' are left alone; taken off, it stays off; no Books,
not added; and one never found is given up on after two days.
"""
import json
import os
import shutil
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import _isolate  # noqa: E402,F401  (a temp data folder, no real Plex: tests/_isolate.py; before app)
os.environ["PPE_PORT"] = str(_isolate.free_port())
import app          # noqa: E402
import audible      # noqa: E402
import audiobooks   # noqa: E402
import fake_abs     # noqa: E402
from auth import Auth, Prefs  # noqa: E402

PORT = None   # (fake_abs's: a free port, set in main(), audit 2026-11-20)
fails = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


class People:
    def name(self, uid):
        return {"plex:2": "Bob", "plex:3": "Carol"}.get(uid)

    def people(self):
        return [{"id": "plex:2", "name": "Bob"}, {"id": "plex:3", "name": "Carol"}]


def main():
    d = tempfile.mkdtemp(prefix="aushelf-")
    global PORT
    srv = fake_abs.start(0, os.path.join(d, "audio"))
    PORT = srv.server_address[1]
    st = srv.state
    try:
        json.dump({"grants": {"plex:2": ["books", "audible"], "plex:3": ["audible"]}, "ownerName": "Owner",
                   "audiobookshelf": {"url": f"http://127.0.0.1:{PORT}"}}, open(os.path.join(d, "settings.json"), "w"))
        app.auth = Auth(os.path.join(d, "settings.json"))
        app.users = People()
        app.prefs = Prefs(os.path.join(d, "prefs.json"))
        app.books = audiobooks.Books(os.path.join(d, "books.json"), lambda: f"http://127.0.0.1:{PORT}")
        app.books.signin(app.OWNER, "alice", fake_abs.PEOPLE["alice"])
        A = app.aud = audible.Audible(os.path.join(d, "audible.json"), lambda: {"url": "x", "key": "y"})
        now = time.time()
        A.links = {"plex:2": {"account": "bob@example.com", "locale": "au", "since": now - 3600},
                   "owner": {"account": "alice@example.com", "locale": "au", "since": now - 3600},
                   "plex:3": {"account": "carol@example.com", "locale": "au", "since": now - 3600}}
        recent = [
            {"asin": "B0BACK0003", "title": "The Road Back", "account": "BOB@example.com", "at": now - 60, "ok": True},
            {"asin": "B0SHORT002", "title": "Short Stories", "account": "alice@example.com", "at": now - 50, "ok": True},
            {"asin": "B0FAILED01", "title": "Broken", "account": "bob@example.com", "at": now - 40, "ok": False},
            {"asin": "B0BEFORE01", "title": "Before linking", "account": "bob@example.com", "at": now - 7200, "ok": True},
            {"asin": "B0NOBODY01", "title": "Someone else's", "account": "zed@example.com", "at": now - 30, "ok": True},
            {"asin": "B0SHORT002", "title": "Short Stories", "account": "carol@example.com", "at": now - 20, "ok": True},
        ]
        A.status = lambda fresh=False: {"data": {"recent": recent}, "error": None}
        lists = {"bob@example.com": [
            {"asin": "B0LONG0001", "title": "The Long Road", "state": "downloaded"},   # (from before linking)
            {"asin": "B0WAIT0001", "title": "Not Yet", "state": "waiting"},
            {"asin": "B0FAIL0001", "title": "Failed", "state": "failed"}]}
        asked = []

        class Helper:
            def call(self, method, path, body=None, timeout=30):
                acc = path.split("account=", 1)[1].replace("%40", "@")
                asked.append(acc)
                if acc == "alice@example.com":
                    raise audible.AudibleError("helper down", 502)   # (that one: next time)
                return {"books": lists.get(acc, [])}
        A.helper = lambda: Helper()

        st.unscanned = {"li_back03"}                     # (Bob's book: in the folder, not scanned in yet)
        app.audible_to_shelf()
        ok(app.prefs.shelf("owner") == ["li_short02"], f"the owner's: found by the ASIN in its details ({app.prefs.shelf('owner')})")
        ok("li_back03" not in app.prefs.shelf("plex:2"), "Bob's new one: not yet (Audiobookshelf hasn't scanned it in)")
        ok(app.prefs.shelf("plex:2") == ["3f9c2a1e-0b7d-4c55-9a10-aa01b2c3d4e5"],
           f"Bob's from before linking (his account's list): in ({app.prefs.shelf('plex:2')})")
        pend = {(p["uid"], p["asin"]) for p in A.shelf["pending"]}
        ok(pend == {("plex:2", "B0BACK0003"), ("plex:2", "B0BEFORE01")}, f"so it waits, and one not in Audiobookshelf ({pend})")
        ok(sorted(set(asked)) == ["alice@example.com", "bob@example.com", "carol@example.com"], "each linked account's list asked for")
        ok(app.prefs.shelf("plex:3") == [] and "plex:3|B0SHORT002" in A.shelf["done"], "Carol has no Books: not added, and not asked again")

        app.books.scan(app.OWNER, fake_abs.LIB)
        time.sleep(fake_abs.SCAN_SECS + 0.5)
        app.audible_to_shelf()
        ok(sorted(app.prefs.shelf("plex:2")) == ["3f9c2a1e-0b7d-4c55-9a10-aa01b2c3d4e5", "li_back03"], f"scanned in: Bob's, found by the ASIN in its folder's name ({app.prefs.shelf('plex:2')})")
        ok([p["asin"] for p in A.shelf["pending"]] == ["B0BEFORE01"], "only the one not in Audiobookshelf waiting now")
        ok(os.path.exists(os.path.join(d, "audible-shelf.json")), "kept in audible-shelf.json")

        app.prefs.shelf_set("plex:2", "li_back03", False)  # (Bob takes it off)
        app.audible_to_shelf()
        A2 = audible.Audible(os.path.join(d, "audible.json"), lambda: {"url": "x", "key": "y"})
        A2.links, A2.status, A2.helper = A.links, A.status, A.helper
        app.aud = A2
        app.audible_to_shelf()
        ok(app.prefs.shelf("plex:2") == ["3f9c2a1e-0b7d-4c55-9a10-aa01b2c3d4e5"], "taken off: stays off (after a restart too)")
        ok(app.prefs.shelf("owner") == ["li_short02"] and not any("B0FAIL" in k or "B0WAIT" in k or "B0FAILED" in k or "B0NOBODY" in k
                                                                    for k in list(A2.shelf["done"]) + [p["asin"] for p in A2.shelf["pending"]]),
           "failed, still waiting, and another account's: none added")

        # one Audiobookshelf never shows: given up on after two days
        recent.append({"asin": "B0NEVER001", "title": "Never Seen", "account": "bob@example.com", "at": now - 10, "ok": True})
        app.audible_to_shelf()
        ok(any(p["asin"] == "B0NEVER001" for p in A2.shelf["pending"]), "a book not in Audiobookshelf yet: waiting")
        for p in A2.shelf["pending"]:
            p["at"] -= audible.SHELF_FOR + 10
        app.audible_to_shelf()
        ok(A2.shelf["pending"] == [] and "plex:2|B0NEVER001" in A2.shelf["done"] and "plex:2|B0BEFORE01" in A2.shelf["done"],
           "after two days: given up on")

        # no one signed in to Audiobookshelf: waits, doesn't fail
        recent.append({"asin": "B0BACK0003", "title": "The Road Back", "account": "alice@example.com", "at": time.time(), "ok": True})
        app.books.signout(app.OWNER) if hasattr(app.books, "signout") else None
        try:
            app.audible_to_shelf()
            ok(True, "Audiobookshelf not reachable as anyone: no error")
        except Exception as e:
            ok(False, f"Audiobookshelf not reachable as anyone: no error ({e!r})")
    finally:
        srv.shutdown()
        shutil.rmtree(d, ignore_errors=True)
    print("\nALL OK" if not fails else f"\n{len(fails)} FAILED")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
