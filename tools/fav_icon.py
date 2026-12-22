"""Draws the Android app's ic_play_favourite_car.png (the car's "Play favourite, shuffled"
icon, by URI) from the same shapes as res/drawable/ic_play_favourite.xml: a playlist, a play
arrow and a star, white on transparent, 96 px. Run it after changing the icon there.

    python tools\\fav_icon.py [preview.png]

With a path, also writes a white-on-black copy there to look at.
"""
import os
import struct
import sys
import zlib

SHAPES = [   # polygons in the icon's 24 x 24 box
    [(10, 5), (21, 5), (21, 7), (10, 7)], [(3, 10), (21, 10), (21, 12), (3, 12)], [(3, 15), (13, 15), (13, 17), (3, 17)],
    [(15, 13.5), (15, 21.5), (21.5, 17.5)],
    [(4.6, 0.9), (5.66, 3.74), (8.69, 3.87), (6.31, 5.76), (7.13, 8.68), (4.6, 7), (2.07, 8.68), (2.89, 5.76), (0.51, 3.87), (3.54, 3.74)],
]
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                   "android", "app", "src", "main", "res", "drawable-nodpi", "ic_play_favourite_car.png")
SIZE, SS = 96, 4                                       # pixels; supersampling per side


def inside(x, y):
    for poly in SHAPES:
        hit = False
        for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
            if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
                hit = not hit
        if hit:
            return True
    return False


def cover():
    k = SIZE / 24
    return [[sum(inside((px + (i + .5) / SS) / k, (py + (j + .5) / SS) / k) for i in range(SS) for j in range(SS)) / SS / SS
             for px in range(SIZE)] for py in range(SIZE)]


def png(rows, colour):
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    kind = 6 if colour == "rgba" else 2
    raw = b"".join(b"\x00" + b"".join(bytes((255, 255, 255, round(255 * a))) if kind == 6 else bytes((round(255 * a),) * 3)
                                      for a in row) for row in rows)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", SIZE, SIZE, 8, kind, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


if __name__ == "__main__":
    c = cover()
    with open(OUT, "wb") as f:
        f.write(png(c, "rgba"))
    if len(sys.argv) > 1:
        with open(sys.argv[1], "wb") as f:
            f.write(png(c, "grey"))
    print("wrote", OUT)
