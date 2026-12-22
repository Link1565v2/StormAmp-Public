"""Upscale the original Oozaru sheet with four rotated xBR corner passes."""
import argparse
import struct
import zlib
from functools import lru_cache
from pathlib import Path

CLEAR = (0, 0, 0, 0)

SIGNATURE = b"\x89PNG\r\n\x1a\n"
CELLS = ((0, 0, 68, 92), (69, 0, 70, 92), (140, 0, 70, 98))


def read_png(path):
    data = path.read_bytes()
    if not data.startswith(SIGNATURE):
        raise ValueError("Invalid PNG signature")
    pos = 8
    compressed = bytearray()
    while pos < len(data):
        size, tag = struct.unpack_from(">I4s", data, pos)
        body = data[pos + 8:pos + 8 + size]
        crc, = struct.unpack_from(">I", data, pos + 8 + size)
        if zlib.crc32(tag + body) != crc:
            raise ValueError("Invalid PNG checksum")
        pos += size + 12
        if tag == b"IHDR":
            w, h, *fmt = struct.unpack(">IIBBBBB", body)
            if fmt != [8, 6, 0, 0, 0]:
                raise ValueError("Expected non-interlaced 8-bit RGBA")
        elif tag == b"IDAT":
            compressed.extend(body)
        elif tag == b"IEND":
            break
    raw = zlib.decompress(compressed)
    stride = 1 + w * 4
    if len(raw) != h * stride:
        raise ValueError("Invalid PNG scanline length")
    pixels = [bytearray(w * 4) for _ in range(h)]
    for y in range(h):
        row = raw[y*stride:(y+1)*stride]
        mode = row[0]
        if mode > 4:
            raise ValueError("Unknown PNG filter")
        for i, value in enumerate(row[1:]):
            a = int(pixels[y][i-4]) if i >= 4 else 0
            b = int(pixels[y-1][i]) if y else 0
            c = int(pixels[y-1][i-4]) if y and i >= 4 else 0
            p = a + b - c
            paeth = min((a, b, c), key=lambda v: abs(p-v))
            predictor = (0, a, b, (a+b)//2, paeth)[mode]
            pixels[y][i] = (int(value) + predictor) & 255
    return [[tuple(row[i:i+4]) for i in range(0, w*4, 4)] for row in pixels]


def write_png(path, pixels):
    def chunk(tag, data):
        return (struct.pack(">I", len(data)) + tag + data
                + struct.pack(">I", zlib.crc32(tag + data)))
    h, w = len(pixels), len(pixels[0])
    header = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    rows = b"".join(b"\0" + b"".join(map(bytes, row)) for row in pixels)
    path.write_bytes(SIGNATURE + chunk(b"IHDR", header)
                     + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))


@lru_cache(maxsize=65536)
def distance(a, b):
    if a[3] != b[3]:
        return 1000
    r, g, blue = (a[i] - b[i] for i in range(3))
    luma = .299*r + .587*g + .114*blue
    return 3*abs(luma) + abs(blue-luma) + abs(r-luma)


def upscale_cell(cell):
    height, width = len(cell), len(cell[0])
    result = [[pixel for pixel in row for _ in range(4)]
              for row in cell for _ in range(4)]
    padded = ([[CLEAR] * (width+4)] * 2 + [[CLEAR]*2 + row + [CLEAR]*2 for row in cell]
              + [[CLEAR] * (width+4)] * 2)
    for y in range(height):
        for x in range(width):
            for dx, dy in ((1, 0), (0, 1), (-1, 0), (0, -1)):
                def sample(u, v):
                    return tuple(padded[y+2+u*dy+v*dx][x+2+u*dx-v*dy])
                e, f, h = sample(0, 0), sample(1, 0), sample(0, 1)
                if e != f and e != h:
                    # Compare the two xBR diagonal edge costs in a 5x5 stencil.
                    i, c, g = sample(1, 1), sample(1, -1), sample(-1, 1)
                    inward = (distance(e, c) + distance(e, g) + 4*distance(h, f)
                              + distance(i, sample(1, 2)) + distance(i, sample(2, 1)))
                    outward = (distance(h, sample(-1, 0)) + distance(f, sample(0, -1))
                               + 4*distance(e, i) + distance(h, sample(0, 2))
                               + distance(f, sample(2, 0)))
                    if inward < outward:
                        color = min((f, h), key=lambda p: distance(e, p))
                        # Rasterize the 45-degree corner with hard alpha at half coverage.
                        for v, u, weight in ((3, 3, 4), (2, 3, 4), (3, 2, 4),
                                             (1, 3, 2), (2, 2, 2), (3, 1, 2)):
                            ox = (3 + dx*(2*u-3) - dy*(2*v-3)) // 2
                            oy = (3 + dy*(2*u-3) + dx*(2*v-3)) // 2
                            row = result[4*y+oy]
                            index = 4*x+ox
                            old = row[index]
                            if weight == 4 or old[3] != color[3]:
                                row[index] = color
                            else:
                                row[index] = tuple((a+b)//2 for a, b in zip(old, color))
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("scale", type=int, choices=[4])
    args = parser.parse_args()
    source = read_png(args.input)
    if (len(source), len(source[0])) != (98, 211):
        raise ValueError("Expected the original 211x98 sheet")
    if any(p[3] not in (0, 255) for row in source for p in row):
        raise ValueError("Expected hard alpha")
    result = [[CLEAR] * 844 for _ in range(392)]
    for x, y, w, h in CELLS:
        cell = [[p if p[3] else CLEAR for p in row[x:x+w]] for row in source[y:y+h]]
        for offset, row in enumerate(upscale_cell(cell)):
            result[4*y+offset][4*x:4*(x+w)] = row
    write_png(args.output, result)


if __name__ == "__main__":
    main()
