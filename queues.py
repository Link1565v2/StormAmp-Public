r"""Recent queues (2026-11-16): getting a play queue back after it's lost.

A queue is lost easily - Clear Up Next, Stop, playing something else over it, or another
device sending it a queue with "Play on...". Each player already keeps only its *current*
queue (static/player.js localStorage, the phone app's files/queue.json), so until now there
was nothing to go back to.

Now, just before a queue is replaced, cleared or stopped, the player keeps a copy of it:
on the device itself (so Undo works at once, and offline), and here on the server, so a queue
lost on the phone can be brought back from the PC and clearing a browser's data doesn't lose
them. The last MAX_KEPT per person are kept, in queues.json beside users.json.

Songs on the phone itself (static/local.js) are never sent to the server, so they're left out
of the copy kept here; how many were left out is kept with it, and the device's own copy still
has them. That's why both copies exist.

A party's queue is kept here too, by the server, when the party ends (party.py): the host can
bring it back even if they never saved it as a playlist.
"""
import jsonstore
import json
import os
import threading
import time

MAX_KEPT = 10          # recent queues per person: the oldest goes
MAX_TRACKS = 500       # of one queue (the part around the song that was playing)
MAX_BYTES = 8_000_000  # all of one person's, as written: older ones go first if it's bigger
# What is kept of a song: enough to play it again and to show the list. Nothing about the
# person (plays, ratings) and never where the file is.
FIELDS = ("ratingKey", "title", "artist", "album", "albumKey", "duration", "tidal",
          "image", "albumId", "artistId", "book", "start", "end", "series")   # (series: a book's, for its theme)
WHY = {"replaced": "Played something else", "cleared": "Cleared up next", "stopped": "Stopped",
       "loaded": "A queue sent from another player", "party": "A party ended", "archived": "Archived by hand"}


def is_local_key(rk):
    """A song on the device itself, by its key alone: the phone's or the Windows app's own ("lcl_<id>", "lcd_<n>",
    static/player.js isLocal), or the Windows app's stand-in for one ("pc", static/remote.js hide). Those come
    marked `local`; an older page's stand-in didn't, and was kept as a song nothing could play (audit
    2026-11-27 L18)."""
    # (review 5 Dec 2026: and a song lent by a phone, "lent:<id>". A player open since before lent songs reported
    # one unmarked, and its title was kept on disk)
    return rk == "pc" or rk.startswith(("lcl_", "lcd_", "lent:"))


def slim(t):
    """One song, as it's kept. None for anything that isn't a song, or that's on the phone (or this PC)."""
    if not isinstance(t, dict) or t.get("local") or t.get("lent"):
        return None
    rk = str(t.get("ratingKey") or "")
    if not rk or is_local_key(rk):
        return None
    out = {"ratingKey": rk}
    for k in FIELDS[1:]:
        v = t.get(k)
        if isinstance(v, str):
            out[k] = v[:400]
        elif isinstance(v, (int, float)) and not isinstance(v, bool):
            out[k] = v
    out["title"] = str(t.get("title") or "")[:400]
    return out


def around(tracks, index):
    """The part of a long queue worth keeping: the song that was playing, what's after it, and
    a little of what came before."""
    if len(tracks) <= MAX_TRACKS:
        return tracks, index
    before = min(index, 50)
    a = index - before
    return tracks[a:a + MAX_TRACKS], before


class Queues:
    def __init__(self, path):
        self.path = path
        self._lock = threading.Lock()
        d = jsonstore.load(path, {})
        self._d = {str(u): [q for q in v if isinstance(q, dict) and isinstance(q.get("tracks"), list)]
                   for u, v in (d.items() if isinstance(d, dict) else []) if isinstance(v, list)}
        self._seq = int(time.time() * 1000)

    def _save(self):
        jsonstore.save(self.path, self._d)

    def _trim(self, mine):
        del mine[MAX_KEPT:]
        while len(mine) > 1 and len(json.dumps(mine)) > MAX_BYTES:
            mine.pop()

    def keep(self, uid, body):
        """Keep this queue for this person. Returns what was kept (without its songs)."""
        body = body if isinstance(body, dict) else {}
        tracks = body.get("tracks")
        if not isinstance(tracks, list):
            raise ValueError("Which queue?")
        index = body.get("index")
        index = int(index) if isinstance(index, (int, float)) and not isinstance(index, bool) else 0
        index = max(0, min(index, max(0, len(tracks) - 1)))
        kept = [slim(t) for t in tracks]
        left = sum(1 for t in kept if t is None)
        said = body.get("left")
        said = said if isinstance(said, int) and not isinstance(said, bool) and 0 < said <= 100000 else 0
        # the songs on the phone go, and the index moves with them
        index -= sum(1 for t in kept[:index] if t is None)
        kept = [t for t in kept if t is not None]
        if not kept:
            raise ValueError("Nothing in that queue to keep")
        kept, index = around(kept, max(0, min(index, len(kept) - 1)))
        now = time.time()
        with self._lock:
            self._seq += 1
            why = body.get("why")
            rec = {"id": f"q{self._seq:x}", "at": now, "index": index, "tracks": kept,
                   # (a queue with songs on the device in it: never their folder's or album's name, audit 2026-11-20)
                   "from": "On the device" if left else str(body.get("from") or "")[:200],
                   "why": why if why in WHY else "replaced",
                   # (and the ones the page itself left out, which never come here: it says how many,
                   # follow-up audit 2026-11-20)
                   "device": str(body.get("device") or "")[:60], "left": left + said,
                   "shuffled": bool(body.get("shuffled"))}
            mine = self._d.setdefault(uid, [])
            # the same queue kept twice in a row (two players telling us, or a retry): the newer one wins
            same = next((i for i, q in enumerate(mine) if q["index"] == rec["index"] and len(q["tracks"]) == len(kept)
                         and now - q["at"] < 60 and [t["ratingKey"] for t in q["tracks"]] == [t["ratingKey"] for t in kept]), None)
            if same is not None:
                del mine[same]
            mine.insert(0, rec)
            self._trim(mine)
            self._save()
            return self._head(rec)

    @staticmethod
    def _head(rec):
        """One recent queue, without its songs: what the list shows."""
        t = rec["tracks"][rec["index"]] if rec["tracks"] else {}
        return {"id": rec["id"], "at": rec["at"], "count": len(rec["tracks"]), "from": rec["from"],
                "why": rec["why"], "whyText": WHY.get(rec["why"], WHY["replaced"]), "device": rec["device"],
                "left": rec["left"], "title": t.get("title") or "", "artist": t.get("artist") or "",
                "albumKey": t.get("albumKey")}

    def listing(self, uid):
        with self._lock:
            return [self._head(q) for q in self._d.get(uid, [])]

    def get(self, uid, qid):
        with self._lock:
            q = next((q for q in self._d.get(uid, []) if q["id"] == str(qid)), None)
            if q is None:
                raise LookupError("That queue isn't kept any more")
            return dict(q)

    def forget(self, uid, qid=None):
        """One of them, or (qid None) all of this person's."""
        with self._lock:
            mine = self._d.get(uid, [])
            if qid is None:
                self._d.pop(uid, None)
            else:
                keep = [q for q in mine if q["id"] != str(qid)]
                if len(keep) == len(mine):
                    raise LookupError("That queue isn't kept any more")
                self._d[uid] = keep
            self._save()
            return {"ok": True}

    def drop_person(self, uid):
        """They signed out everywhere, or lost access to the server."""
        with self._lock:
            if self._d.pop(uid, None) is not None:
                self._save()
