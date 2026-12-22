"""Exercise playlist_details() (description and poster) against the real Plex server on a
throwaway playlist.

Creates "ZZ PPE test <time>", sets and clears its description, uploads a PNG and a JPEG
poster, checks each by reading the playlist back, then deletes it. Your real playlists are
only read (to borrow track IDs).

    python tests\\check_details.py
"""
import base64
import hashlib
import os
import struct
import sys
import time
import zlib

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import app  # noqa: E402

plex = app.plex
fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra}")


def png(w, h, rgb):
    """A plain one-colour PNG."""
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    rows = b"".join(b"\0" + bytes(rgb) * w for _ in range(h))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


def b64(data):
    return base64.b64encode(data).decode()


src = next(p for p in plex.playlists() if not p["smart"] and p["count"] >= 3)
pool = [t["ratingKey"] for t in plex.playlist_items(src["id"])][:3]
pid = None
try:
    pid = plex.create_playlist(time.strftime("ZZ PPE test %H%M%S"), pool)
    first = plex.playlist(pid)
    print("new playlist poster:", first["thumb"])

    blurb = "Songs for testing — ünïcode, “quotes” & ampersands\nand a second line"
    r = app.playlist_details(plex, pid, {"summary": blurb})
    check("set description", r["verified"] and plex.playlist(pid)["summary"] == blurb)

    r = app.playlist_details(plex, pid, {"poster": b64(png(400, 400, (200, 40, 40)))})
    after = plex.playlist(pid)
    check("upload PNG poster", r["verified"] and after["thumb"] != first["thumb"], after["thumb"])
    check("description kept", after["summary"] == blurb)
    data, ctype = plex.thumb(after["thumb"], 120)
    check("poster can be fetched", len(data) > 100 and ctype.startswith("image/"), f"{ctype} {len(data)} bytes")

    try:
        app.playlist_details(plex, pid, {"poster": b64(b"GIF89a" + b"\0" * 50)})
        check("non-JPEG/PNG refused", False)
    except app.ApiError as e:
        check("non-JPEG/PNG refused", e.status == 400, str(e))

    other = next(p for p in plex.playlists() if p["thumb"] and p["id"] != pid)
    jpg = plex.thumb(other["thumb"], 240)[0]   # another playlist's poster, as a JPEG (only read)
    if jpg[:3] == b"\xff\xd8\xff":
        r = app.playlist_details(plex, pid, {"poster": b64(jpg), "summary": ""})
        check("upload JPEG poster and clear description", r["verified"] and plex.playlist(pid)["summary"] == ""
              and plex.chosen_poster(pid) == "upload://posters/" + hashlib.sha1(jpg).hexdigest())
    else:
        check("transcoded poster is a JPEG (for the JPEG test)", False, ctype)

    r = app.playlist_details(plex, pid, {"collage": True})
    check("back to Plex's collage", r["verified"] and plex.chosen_poster(pid) == "default://", r["playlist"]["thumb"])

    # the check really looks: a poster upload that Plex didn't choose is reported
    real = plex.upload_poster
    plex.upload_poster = lambda *a: None
    try:
        r = app.playlist_details(plex, pid, {"poster": b64(png(64, 64, (1, 2, 3)))})
        check("unchosen poster reported as not verified", not r["verified"])
    finally:
        plex.upload_poster = real
finally:
    if pid:
        plex.delete_playlist(pid)
        check("test playlist deleted", all(p["id"] != pid for p in plex.playlists()))
    print(f"\n{fails} failures")
sys.exit(1 if fails else 0)     # (audit 2026-12-11: it printed its failures and always exited 0)
