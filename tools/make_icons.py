"""Draws the app icons in static/icons/ (standard library only).

    python tools\\make_icons.py

The design: the "SB" mark (tools/logo-mark.png, cut from the source logo,
tools/source-logo.png: white letters, the lightning bolt in Plex orange) on a dark rounded square. "maskable"
versions keep the drawing inside the middle 60% so Android can crop them to any shape.
Also writes tools/tray/playlists.ico for StormAmp.exe and its tray icon, and the header's
logo as two stencils (brand-mark.png the letters, brand-bolt.png the bolt), which the page
colours itself so the letters follow the light or dark theme.
"""
import os
import struct
import zlib

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(HERE, "static", "icons")
MARK = os.path.join(HERE, "tools", "logo-mark.png")
BG = (0x1C, 0x1A, 0x16)


def png_bytes(w, h, pixels):
    raw = b"".join(b"\x00" + bytes(c for px in pixels[y * w:(y + 1) * w] for c in px) for y in range(h))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def png(path, w, h, pixels):
    with open(path, "wb") as f:
        f.write(png_bytes(w, h, pixels))


def read_png(path):
    """8-bit RGBA, not interlaced (as logo-mark.png is): (w, h, [(r, g, b, a), ...])."""
    d = open(path, "rb").read()
    i, idat = 8, b""
    while i < len(d):
        n, = struct.unpack(">I", d[i:i + 4])
        t, c = d[i + 4:i + 8], d[i + 8:i + 8 + n]
        i += 12 + n
        if t == b"IHDR":
            w, h, depth, kind, _, _, interlace = struct.unpack(">IIBBBBB", c)
            assert (depth, kind, interlace) == (8, 6, 0), "needs 8-bit RGBA, not interlaced"
        elif t == b"IDAT":
            idat += c
    raw, row, prev, out, k = zlib.decompress(idat), w * 4, bytearray(w * 4), [], 0
    for _ in range(h):
        f, line = raw[k], bytearray(raw[k + 1:k + 1 + row])
        k += 1 + row
        for x in range(row):
            a = line[x - 4] if x >= 4 else 0
            b = prev[x]
            c = prev[x - 4] if x >= 4 else 0
            if f == 1: line[x] = (line[x] + a) & 255
            elif f == 2: line[x] = (line[x] + b) & 255
            elif f == 3: line[x] = (line[x] + (a + b) // 2) & 255
            elif f == 4:
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                line[x] = (line[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        out += [tuple(line[x:x + 4]) for x in range(0, row, 4)]
        prev = line
    return w, h, out


def shrink(src, tw, th):
    """src (w, h, pixels) scaled to tw x th by averaging (alpha-weighted) the pixels each covers."""
    w, h, px = src
    out = []
    for ty in range(th):
        y0, y1 = ty * h / th, (ty + 1) * h / th
        for tx in range(tw):
            x0, x1 = tx * w / tw, (tx + 1) * w / tw
            acc, area = [0.0, 0.0, 0.0, 0.0], 0.0
            for sy in range(int(y0), min(h, int(y1) + 1)):
                fy = min(y1, sy + 1) - max(y0, sy)
                if fy <= 0: continue
                for sx in range(int(x0), min(w, int(x1) + 1)):
                    f = (min(x1, sx + 1) - max(x0, sx)) * fy
                    if f <= 0: continue
                    r, g, b, a = px[sy * w + sx]
                    acc[0] += r * a * f; acc[1] += g * a * f; acc[2] += b * a * f; acc[3] += a * f
                    area += f
            a = acc[3] / area if area else 0
            out.append((round(acc[0] / acc[3]), round(acc[1] / acc[3]), round(acc[2] / acc[3]), round(a)) if acc[3] else (0, 0, 0, 0))
    return out


def over(top, bottom):
    """top composited over bottom (both (r, g, b, a))."""
    ta, ba = top[3] / 255, bottom[3] / 255
    a = ta + ba * (1 - ta)
    if not a: return (0, 0, 0, 0)
    return tuple(round((t * ta + b * ba * (1 - ta)) / a) for t, b in zip(top[:3], bottom[:3])) + (round(a * 255),)


def draw(size, maskable, mark=None):
    """The icon: the mark centred on a dark rounded square (a full square for maskable)."""
    mark = mark or read_png(MARK)
    mw, mh, _ = mark
    th = round(size * (0.58 if maskable else 0.72))
    tw = round(th * mw / mh)
    small = shrink(mark, tw, th)
    ox, oy = (size - tw) // 2, (size - th) // 2
    ss, r = 4, 0.2
    px = []
    for y in range(size):
        for x in range(size):
            if maskable:
                cov = 1.0
            else:   # rounded corners, antialiased
                n = 0
                for sy in range(ss):
                    for sx in range(ss):
                        u, v = (x + (sx + .5) / ss) / size, (y + (sy + .5) / ss) / size
                        cx, cy = min(max(u, r), 1 - r), min(max(v, r), 1 - r)
                        n += (u - cx) ** 2 + (v - cy) ** 2 <= r * r
                cov = n / (ss * ss)
            base = BG + (round(255 * cov),)
            mx, my = x - ox, y - oy
            if cov and 0 <= mx < tw and 0 <= my < th:
                m = small[my * tw + mx]
                base = over(m[:3] + (round(m[3] * cov),), base)
            px.append(base)
    return px


def stencils(mark, height=128):
    """The header logo: the letters and the bolt as separate white shapes."""
    mw, mh, px = mark
    bolt = lambda p: p[0] > p[2] + 60          # orange, as against white
    letters = (mw, mh, [(255, 255, 255, p[3]) if p[3] and not bolt(p) else (0, 0, 0, 0) for p in px])
    bolts = (mw, mh, [(255, 255, 255, p[3]) if p[3] and bolt(p) else (0, 0, 0, 0) for p in px])
    tw = round(height * mw / mh)
    for name, src in (("brand-mark.png", letters), ("brand-bolt.png", bolts)):
        png(os.path.join(OUT, name), tw, height, shrink(src, tw, height))
        print("wrote", name)


def ico(path, sizes, mark):
    """Windows icon: small sizes as 32-bit bitmaps (what every Windows API reads),
    256 px as PNG (allowed for that size)."""
    images = []
    for n in sizes:
        px = draw(n, False, mark)
        if n >= 256:
            images.append(png_bytes(n, n, px))
            continue
        # bottom-up BGRA rows, then an all-zero AND mask (the alpha channel is used instead)
        rows = b"".join(bytes(c for r, g, b, a in px[y * n:(y + 1) * n] for c in (b, g, r, a)) for y in reversed(range(n)))
        mask = b"\x00" * (((n + 31) // 32) * 4 * n)
        images.append(struct.pack("<IiiHHIIiiII", 40, n, n * 2, 1, 32, 0, len(rows) + len(mask), 0, 0, 0, 0) + rows + mask)
    out = struct.pack("<HHH", 0, 1, len(sizes))
    offset = 6 + 16 * len(sizes)
    for n, data in zip(sizes, images):
        out += struct.pack("<BBBBHHII", n % 256, n % 256, 0, 0, 1, 32, len(data), offset)
        offset += len(data)
    with open(path, "wb") as f:
        f.write(out + b"".join(images))


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    mark = read_png(MARK)
    for name, size, mask in (("icon-192.png", 192, False), ("icon-512.png", 512, False),
                             ("maskable-512.png", 512, True), ("icon-32.png", 32, False)):
        png(os.path.join(OUT, name), size, size, draw(size, mask, mark))
        print("wrote", name)
    stencils(mark)
    tray = os.path.join(HERE, "tools", "tray", "playlists.ico")
    ico(tray, (16, 20, 24, 32, 48, 256), mark)
    print("wrote", os.path.relpath(tray, HERE))
    launcher = os.path.join(HERE, "android", "app", "src", "main", "res", "mipmap-xxxhdpi", "ic_launcher.png")
    with open(os.path.join(OUT, "icon-192.png"), "rb") as a, open(launcher, "wb") as b:
        b.write(a.read())
    print("wrote", os.path.relpath(launcher, HERE))
