r"""Cuts the SB mark out of the source logo (tools/source-logo.png) and colours
its lightning bolt Plex orange: tools/logo-mark.png, which make_icons.py draws everything from.

    python tools\make_logo_mark.py

In the logo the bolt is joined to the S's top bar; it's split off along the line of its own
left edge, leaving a gap as wide as the ones between it and the rest of the letters.
"""
import os
from collections import deque

from make_icons import png, read_png

HERE = os.path.dirname(os.path.abspath(__file__))
X0, Y0, X1, Y1 = 303, 128, 706, 585      # the mark within the 1024 px logo
ORANGE = (0xE5, 0xA0, 0x0D)
GAP = 20                                 # px across, measured along a row, as the other gaps
SS = 4


def edge(gy):
    """x of the bolt's left edge at row gy (the line of the notch's right side, carried up)."""
    return 539 + 0.595 * (230 - gy)


def in_gap(gx, gy):
    return gy < 232 and 0 <= edge(gy) - gx < GAP


def main():
    w, h, px = read_png(os.path.join(HERE, "source-logo.png"))
    W, H = X1 - X0, Y1 - Y0
    alpha = [[px[(y + Y0) * w + x + X0][3] for x in range(W)] for y in range(H)]
    # how much of each pixel the new gap takes
    gap = [[sum(in_gap(x + X0 + (sx + .5) / SS - .5, y + Y0 + (sy + .5) / SS - .5) for sy in range(SS) for sx in range(SS)) / SS ** 2
            for x in range(W)] for y in range(H)]
    solid = [[alpha[y][x] > 128 and gap[y][x] < .5 for x in range(W)] for y in range(H)]
    lab = [[0] * W for _ in range(H)]
    n = 0
    for y in range(H):
        for x in range(W):
            if solid[y][x] and not lab[y][x]:
                n += 1
                q = deque([(x, y)]); lab[y][x] = n
                while q:
                    cx, cy = q.popleft()
                    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < W and 0 <= ny < H and solid[ny][nx] and not lab[ny][nx]:
                            lab[ny][nx] = n; q.append((nx, ny))
    bolt = next((lab[y - Y0][x - X0] for y in range(578, 540, -1) for x in range(395, 440) if lab[y - Y0][x - X0]), 0)  # holds the bottom tip
    assert bolt, "bolt tip not found"

    def near(x, y):                       # soft edge pixels: the colour of the nearest shape
        for r in range(1, 5):
            for yy in range(max(0, y - r), min(H, y + r + 1)):
                for xx in range(max(0, x - r), min(W, x + r + 1)):
                    if lab[yy][xx]:
                        return lab[yy][xx]
        return 0

    out = []
    for y in range(H):
        for x in range(W):
            a = round(alpha[y][x] * (1 - gap[y][x]))
            if not a:
                out.append((0, 0, 0, 0)); continue
            out.append((ORANGE if (lab[y][x] or near(x, y)) == bolt else (255, 255, 255)) + (a,))
    png(os.path.join(HERE, "logo-mark.png"), W, H, out)
    print("wrote logo-mark.png", W, H)


if __name__ == "__main__":
    main()
