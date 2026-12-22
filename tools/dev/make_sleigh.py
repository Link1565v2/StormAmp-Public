"""Draw the two rear-view sleigh cels. Run from any directory."""
from pathlib import Path
import struct
import zlib

W, H = 72, 60
PALETTE = {
    "k": "32202b", "a": "563225", "b": "94552f", "t": "b77a50",
    "p": "ca9872", "r": "d6202c", "R": "f54543", "s": "a01c30",
    "d": "761b30", "g": "c88c2b", "G": "f2c230", "Y": "ffe279",
    "w": "fff5e4", "i": "d5c6c7", "v": "7fb03a", "m": "4a7a26",
}
COLORS = {key: bytes.fromhex(rgb + "ff") for key, rgb in PALETTE.items()}

DEER = """
.a.a.....a.a
.aaa.....aaa
a..aa...aa..a
.aaaa...aaaa
....aakaa
.kbk.kbbk.kbk
..kbbbbbabbk
....kbbbak
....kgGGgk
...kbbtbbak
...kbptpbak
...kbptpbak
...kbtttbak
....kbabak
"""
LEGS = ("""
...kbk..kbk
..kbk....kbk
...akk..kka
""", """
....kbk.kbk
....kbk.kbk
....kak.kak
...kak...kak
...kk.....kk
""")

GRINCH = """
.............kkkkkk
..........kkkRRrrrsk
.........kRRRrrrrrrsk
........kRRrrrrrsskrsk
........krrrrrrrssk.kwwk
........kwwwwwwwwik.kiwk
........kiwwwwwwiik..kk
.......kmvvmvvvvvmk
......kmvvvvvvvvvmkm
..v.v..kmvvvvvvvmmk.....v.v
..vmvkmmvvvvvvvmmmk....kvmv
...kmvk..kmmvvmmk.....kvmk
....kmvk...kvvmk.....kvmk
.....kmvkkkiwwiikkk.kvmk
......kmvkrRwwwwRrskvmk
.......kkrrRrrrrrrrskk
........krrrrrrrrrssk
........krrrrrrrrrssk
........kiwwwwwwwiiik
"""
SACK = """
....kak.kak
....kbtbbk
.....kGGk
....kttbbk
...kttabbbk
..kttbbbbbbk
.kttbbbbbbabk
.kbbbbbbbaabk
kbbbbbbbaaaabk
kbbbaaaaaaaabk
"""

# Each row reaches toward the center seam. Reflect across it for the far side.
SEAT = """
.........kkkkkkkkkkkkkkkkkkkkk
.......kksdddddddddddddddddddd
.....kksddkkkkkkkkkkkkkkkkkkkk
....ksddkkkkkkkkkkkkkkkkkkkkkk
...ksdkkkkkkkkkkkkkkkkkkkkkkkk
..ksdkkkkkkkkkkkkkkkkkkkkkkkkk
.ksddkkkkkkkkkkkkkkkkkkkkkkkkk
"""
PANEL = """
...kkkk
..kYGGGk
.kGgkkGGk
.kGk.GkGk
.kGGkgkGkkkkkkkkkkkkkkkkkkkkkk
..kGGGGYYYYYYYYYYYYYYYYYYYYYYY
...kgGGGGGGGGGGGGGGGGGGGGGGGGG
...kgrrRRRRRRRRRRRRRRRRRRRRRRR
....ksrrrrrrrrrrrrrrrrrrrrrrrr
....ksrrrrrrrrrrrrrrrrrrrrrrrr
....kssrrrrrrrrrrrrrrrrrrrrrrr
.....kssrrrrrrrrrrrrrrrrrrrrrr
.....kdsssssssssssssssssssssss
......kddddddddddddddddddddddd
.......kkkkkkkkkkkkkkkkkkkkkkk
"""
RUNNER = """
.....kGgk
.....kGgk
..kk.kGgk
.kYGkkGgk
.kGGkgGgk
..kGGGgk
...kkkk
"""
def frame(phase):
    pixels = bytearray(W * H * 4)

    def put(x, y, ink):
        if ink not in ". ":
            assert 0 <= x < W and 0 <= y < H
            offset = 4 * (y * W + x)
            pixels[offset:offset + 4] = COLORS[ink]

    def stamp(grid, x, y, reflect=False):
        for dy, row in enumerate(grid.strip("\n").splitlines()):
            for dx, ink in enumerate(row):
                put(x + dx, y + dy, ink)
                if reflect:
                    put(W - 1 - x - dx, y + dy, ink)

    for x in (21, 38):
        stamp(LEGS[phase], x, 14 + phase)
        stamp(DEER, x, phase)
    for y in range(8 + phase, 32):
        x = 25 - (y - 8 - phase) // 6
        put(x, y, "G")
        right_x = 46 - (y - 8 - phase) // 12
        put(right_x, y, "G")

    stamp(RUNNER, 14, 53, reflect=True)
    stamp(SEAT, 6, 35, reflect=True)
    stamp(SACK, 47, 29)
    stamp(GRINCH, 19, 20)
    stamp(PANEL, 6, 39, reflect=True)
    return pixels


def chunk(kind, data):
    return (struct.pack(">I", len(data)) + kind + data
            + struct.pack(">I", zlib.crc32(kind + data)))


def main():
    frames = [frame(0), frame(1)]
    stride = W * 4
    rows = b"".join(b"\0" + b"".join(f[y*stride:(y+1)*stride] for f in frames)
                    for y in range(H))
    header = struct.pack(">IIBBBBB", W * 2, H, 8, 6, 0, 0, 0)
    png = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header)
           + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))
    (Path(__file__).resolve().parents[2] / "static/xmas-sleigh.png").write_bytes(png)
    print(f"Frame size: {W} x {H} px")


if __name__ == "__main__":
    main()



