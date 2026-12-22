"""Exercise apply_changes() against the real Plex server on a throwaway playlist.

Creates "ZZ PPE test <time>", edits it every way the UI can, checks each result
by reading the playlist back, then deletes it and its snapshots. Your real
playlists are only read (to borrow track IDs).

    python tests\\check_apply.py
"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import app  # noqa: E402

plex = app.plex
fails = 0
# as the owner (the app passes in whoever is signed in)
_apply, _delete = app.apply_changes, app.delete_playlist
app.apply_changes = lambda body: _apply(body, plex)
app.delete_playlist = lambda pid: _delete(plex, pid)


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


def state(pid):
    items = plex.playlist_items(pid)
    return items, [t["itemId"] for t in items], [t["ratingKey"] for t in items]


def desired_from(items, order):
    return [{"itemId": items[i]["itemId"], "ratingKey": items[i]["ratingKey"]} for i in order]


app._load_library()
src = next(p for p in plex.playlists() if p["title"] == "Wage War")
pool = [t["ratingKey"] for t in plex.playlist_items(src["id"])][:12]
title = time.strftime("ZZ PPE test %H%M%S")
snaps = []
pid = None
try:
    r = app.apply_changes({"playlistId": None, "title": title, "desired": [{"ratingKey": k} for k in pool[:6]]})
    pid = r["playlistId"]
    items, ids, keys = state(pid)
    check("create 6 tracks", r["verified"] and keys == pool[:6])

    r = app.apply_changes({"playlistId": pid, "title": title, "expected": ids,
                           "desired": desired_from(items, [5, 4, 3, 2, 1, 0])})
    snaps.append(r["snapshot"])
    items2, ids2, keys2 = state(pid)
    check("reverse order", r["verified"] and keys2 == pool[:6][::-1], r["log"])
    check("itemIds preserved by reorder", sorted(ids2) == sorted(ids))

    # remove 2 (pool[4], pool[1]), add 3 new in the middle and at the ends
    d = desired_from(items2, [0, 1, 3, 5])  # keys: p5 p4 p2 p0
    d = [{"ratingKey": pool[6]}] + d[:2] + [{"ratingKey": pool[7]}] + d[2:] + [{"ratingKey": pool[8]}]
    want = [pool[6], pool[5], pool[4], pool[7], pool[2], pool[0], pool[8]]
    r = app.apply_changes({"playlistId": pid, "title": title, "expected": ids2, "desired": d})
    snaps.append(r["snapshot"])
    items3, ids3, keys3 = state(pid)
    check("remove + add + reorder", r["verified"] and keys3 == want, r["log"])

    r = app.apply_changes({"playlistId": pid, "title": title + " renamed", "expected": ids3,
                           "desired": desired_from(items3, range(len(items3)))})
    snaps.append(r["snapshot"])
    check("rename", r["verified"] and plex.playlist(pid)["title"] == title + " renamed", r["log"])

    try:
        app.apply_changes({"playlistId": pid, "title": title, "expected": ids3[:-1],
                           "desired": desired_from(items3, range(len(items3)))})
        check("stale edit refused (409)", False)
    except app.ApiError as e:
        check("stale edit refused (409)", e.status == 409)

    try:
        app.apply_changes({"playlistId": pid, "title": title, "expected": ids3,
                           "desired": desired_from(items3, range(len(items3))) + [{"ratingKey": keys3[0]}]})
        check("duplicate track refused (400)", False)
    except app.ApiError as e:
        check("duplicate track refused (400)", e.status == 400)

    # Plex 1.43 ignores adding a track that is already in the playlist, so hidden
    # duplicates can't be created here to test their removal; only check that behaviour.
    plex.add_items(pid, [keys3[2]])
    items5, _, keys5 = state(pid)
    rows = app.db_playlist_rows(pid)
    check("re-adding an existing track is a no-op in Plex", keys5 == keys3 and rows is not None
          and [i for i, _ in rows] == [t["itemId"] for t in items5], f"db rows={len(rows or [])}")
    check("DB check reports no hidden entries", app.hidden_duplicates(pid, items5) == [])

    # a bigger shuffle to exercise the minimal-move reorder
    big = [t["ratingKey"] for t in plex.playlist_items(src["id"])]
    r = app.apply_changes({"playlistId": pid, "title": title, "expected": [t["itemId"] for t in items5],
                           "desired": desired_from(items5, range(len(items5))) +
                           [{"ratingKey": k} for k in big if k not in keys5]})
    snaps.append(r["snapshot"])
    items6, ids6, keys6 = state(pid)
    import random
    random.seed(1)
    order = list(range(len(items6)))
    random.shuffle(order)
    t0 = time.time()
    r = app.apply_changes({"playlistId": pid, "title": title, "expected": ids6, "desired": desired_from(items6, order)})
    snaps.append(r["snapshot"])
    _, _, keys7 = state(pid)
    check(f"shuffle {len(order)} tracks", r["verified"] and keys7 == [keys6[i] for i in order],
          f"{r['log']} {time.time() - t0:.1f}s")
finally:
    if pid:
        r = app.delete_playlist(pid)
        snaps.append(r["snapshot"])
        check("test playlist deleted", all(p["id"] != pid for p in plex.playlists()))
    for s in snaps:
        if s and os.path.exists(s):
            os.remove(s)
    print(f"\n{fails} failures")
sys.exit(1 if fails else 0)     # (audit 2026-12-11: it printed its failures and always exited 0)
