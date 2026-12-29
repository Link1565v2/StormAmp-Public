"""Draws the app icons and branding from the vector mark (standard library only).

    python tools\\make_icons.py [another folder to write it all to, to look at first]

The design: StormAmp's logo (tools/logo-amp.svg, since 2026-12-27: a radio, its
speaker the bolt "S" in a dark circle, the radio and letters white, the bolt in Plex orange) on a dark rounded square. "maskable"
versions keep the drawing inside the middle 60% so Android can crop them to any shape. The S and bolt are
tools/logo-mark.svg's, unchanged (traced on 2026-12-23 from a picture whose edges were jagged), so every size
is drawn at that size from its lines.

Writes static/icons/ (with the header's logo as two stencils, brand-mark.png the radio and letters and
brand-bolt.png the bolt, which the page colours itself so the ink follows the light or dark theme and the bolt
the person's accent colour, and the TV's word split the same way: word_stencils), branding/, the
Android and watch launcher icons (the plain picture and the adaptive icon's layers), the Linux app's icons, the Samsung TV icon and logo, CleanFrame's stormamp.svg (the speaker,
one white shape), and tools/tray/stormamp.ico (StormAmp.exe's tray icon) with the Windows app's app.ico.
The logo and wordmark are put together from the logo and their STORMAMP lettering, kept as it was drawn in
tools/lettering-logo.png and tools/lettering-wordmark.png.

Also tools/tray/server.ico, the server's tray and installer icon: the same radio on an amber square, its speaker
filled dark so the bolt still shows (since 2026-12-27, in place of make_server_icon.ps1's badge). Not drawn here: the two
pictures with a painted background, android's tv_banner.png and tizen/icon-ru7100.png.
"""
import math
import os
import re
import struct
import sys
import zlib

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TO = os.path.abspath(sys.argv[1]) if __name__ == "__main__" and len(sys.argv) > 1 else HERE
SVG = os.path.join(HERE, "tools", "logo-amp.svg")
with open(SVG, encoding="utf-8") as _f:
    VW, VH = (float(v) for v in re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"', _f.read()).groups())
BG = (0x1C, 0x1A, 0x16)                          # the icons' square, and the letters on a light background
WHITE, ORANGE = (255, 255, 255), (0xE5, 0xA0, 0x0D)


def png_bytes(w, h, pixels):
    raw = b"".join(b"\x00" + bytes(c for px in pixels[y * w:(y + 1) * w] for c in px) for y in range(h))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def read_png(path):
    """8-bit RGBA, not interlaced (as the logos here are): (w, h, [(r, g, b, a), ...])."""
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


def shapes():
    """{"body": [polygon, ...], "letters": [...], "bolt": [...]}: the SVG's paths, curves as short lines
    (filled even-odd, so the radio's speaker and tuning slots are holes, and the S sits in the speaker)."""
    with open(SVG, encoding="utf-8") as f:
        svg = f.read()
    out = {}
    for tag in re.findall(r"<path\b[^>]*>", svg):
        name = re.search(r'\bid="([^"]+)"', tag).group(1)
        toks = re.findall(r"[A-Za-z]|-?\d*\.?\d+(?:e-?\d+)?", re.search(r'\bd="([^"]+)"', tag).group(1))
        polys, cur, i, cmd = [], [], 0, ""
        while i < len(toks):
            if toks[i].isalpha():
                cmd = toks[i]; i += 1
            if cmd == "Z":
                polys.append(cur); cur = []; continue
            n = {"M": 2, "L": 2, "C": 6}[cmd]
            v = [float(t) for t in toks[i:i + n]]; i += n
            if cmd == "C":
                (x0, y0), (x1, y1, x2, y2, x3, y3) = cur[-1], v
                for k in range(1, 49):
                    t = k / 48; u = 1 - t
                    cur.append((u**3 * x0 + 3*u*u*t * x1 + 3*u*t*t * x2 + t**3 * x3,
                                u**3 * y0 + 3*u*u*t * y1 + 3*u*t*t * y2 + t**3 * y3))
            else:
                cur.append((v[0], v[1]))
                if cmd == "M": cmd = "L"
        out[name] = polys
    return out



def cover(polys, w, h, sx, sy, ox=0.0, oy=0.0, sub=16):
    """How much of each pixel of a w x h picture the polygons cover (0-1), drawn at scale sx, sy from ox, oy:
    exact along each of `sub` lines per pixel row."""
    out = [0.0] * (w * h)
    edges = []
    for p in polys:
        q = [(x * sx + ox, y * sy + oy) for x, y in p]
        edges += [(a, b) for a, b in zip(q, q[1:] + q[:1]) if a[1] != b[1]]
    for y in range(h):
        near = [e for e in edges if min(e[0][1], e[1][1]) < y + 1 and max(e[0][1], e[1][1]) > y]
        if not near: continue
        for k in range(sub):
            yy = y + (k + .5) / sub
            xs = sorted(a[0] + (yy - a[1]) * (b[0] - a[0]) / (b[1] - a[1]) for a, b in near if (a[1] <= yy) != (b[1] <= yy))
            for x0, x1 in zip(xs[::2], xs[1::2]):
                x0, x1 = max(x0, 0.0), min(x1, float(w))
                if x1 <= x0: continue
                i0, i1 = int(x0), min(int(x1), w - 1)
                if i0 == i1:
                    out[y * w + i0] += (x1 - x0) / sub
                else:
                    out[y * w + i0] += (i0 + 1 - x0) / sub
                    for i in range(i0 + 1, i1): out[y * w + i] += 1 / sub
                    out[y * w + i1] += (x1 - i1) / sub
    return [min(1.0, c) for c in out]


S = shapes()
INK = S["body"] + S["letters"]                # everything but the bolt: white, or dark on a light background


def mark(w, h, sx, sy, ox, oy, ink=WHITE):
    L, B = cover(INK, w, h, sx, sy, ox, oy), cover(S["bolt"], w, h, sx, sy, ox, oy)
    out = []
    for l, b in zip(L, B):
        a = min(1.0, l + b)
        out.append(tuple(round((i * l + o * b) / (l + b)) for i, o in zip(ink, ORANGE)) + (round(255 * a),) if round(255 * a) else (0, 0, 0, 0))
    return out


def icon(n, maskable=False, server=False):
    """The icon: the logo centred on a dark rounded square (a full square for maskable). server: on an amber
    square instead, with the speaker filled dark (the hole would show the amber, and the bolt with it).
    48 px and under (the favicon, tray, taskbar and title bar sizes) it's only the speaker: the dark circle with the S, on a white
    rounded square (amber for the server), with no outline round it (the user's ask, 28 Dec 2026)."""
    small = n <= 48 and not maskable           # (48 too, and 40: the taskbar at 125-200% scaling)
    disc = [(410 + 300 * math.cos(i * math.pi / 64), 380 + 300 * math.sin(i * math.pi / 64)) for i in range(128)]
    if small:
        tile = ORANGE if server else WHITE
        k = n * 0.82 / 600; ox, oy = n / 2 - 410 * k, n / 2 - 380 * k     # (logo-amp.svg's speaker: (410, 380), radius 300)
        D, L, B = (cover(part, n, n, k, k, ox, oy) for part in ([disc], S["letters"], S["bolt"]))
        m = []
        for d, l, b in zip(D, L, B):
            col = [BG[i] * d + tile[i] * (1 - d) for i in range(3)]               # the speaker, then the S over it
            col = [WHITE[i] * l + col[i] * (1 - l) for i in range(3)]
            col = [ORANGE[i] * b + col[i] * (1 - b) for i in range(3)]
            m.append(tuple(round(v) for v in col) + (255,))
    else:
        tile = ORANGE if server else BG
        # whole-pixel margins, the same each side (rounding the width and height apart left the small icons a
        # pixel high or to the left): the width's margin from n, the height from the drawing's own shape
        mx = round(n * (1 - (0.6 if maskable else 0.84)) / 2); tw = n - 2 * mx
        k = tw / VW; th = VH * k
        m = mark(n, n, k, k, mx, (n - th) / 2)
        if server:   # the dark speaker under the mark
            d = cover([disc], n, n, k, k, mx, (n - th) / 2)
            m = [tuple(round(v * (a / 255) + q * (1 - a / 255)) for v, q in zip(px[:3], BG)) + (max(a, round(255 * dv)),) if (a or dv) else px
                 for px, dv in zip(m, d) for a in (px[3],)]
    r, k = .2 * n, .2 * n * .5522847
    pts = [(r, 0), (n - r, 0), ("c", n - r + k, 0, n, r - k, n, r), (n, n - r), ("c", n, n - r + k, n - r + k, n, n - r, n),
           (r, n), ("c", r - k, n, 0, n - r + k, 0, n - r), (0, r), ("c", 0, r - k, r - k, 0, r, 0)]
    poly = []
    for p in pts:
        if p[0] == "c":
            x0, y0 = poly[-1]; _, x1, y1, x2, y2, x3, y3 = p
            for i in range(1, 49):
                t = i / 48; u = 1 - t
                poly.append((u**3*x0 + 3*u*u*t*x1 + 3*u*t*t*x2 + t**3*x3, u**3*y0 + 3*u*u*t*y1 + 3*u*t*t*y2 + t**3*y3))
        else: poly.append(p)
    c = [1.0] * (n * n) if maskable else cover([poly], n, n, 1, 1)
    out = []
    for (r_, g, b, a), cv in zip(m, c):
        a /= 255
        out.append(tuple(round(v * a + q * (1 - a)) for v, q in zip((r_, g, b), tile)) + (round(255 * cv),) if cv else (0, 0, 0, 0))
    return out


def adaptive(n, mono=False):
    """Android's adaptive launcher icon layers (108 dp, n px): the radio on a clear square, small enough that
    its rounded corners stay inside the 66 dp circle every launcher shape keeps (circle, squircle, the watch's
    round face), over the dark background colour (ic_launcher_bg). mono: the same shape all white, the
    layer Android 13+ tints for themed icons (the bolt keeps the dark edge the S has round it)."""
    R, r = n * 33 / 108, 110 / VW              # (the safe circle's radius; the radio's corner radius / width)
    lo, hi = 0.0, 1.0
    for _ in range(40):                        # the widest radio whose corners' arcs stay in the circle
        w = (lo + hi) / 2 * n; h = w * VH / VW; c = r * w
        lo, hi = (w / n, hi) if math.hypot(w / 2 - c, h / 2 - c) + c <= R else (lo, w / n)
    tw = 2 * math.floor(lo * n / 2); k = tw / VW
    m = mark(n, n, k, k, (n - tw) / 2, (n - VH * k) / 2)
    return [WHITE + (p[3],) if p[3] else p for p in m] if mono else m


def path(rel):
    p = os.path.join(TO, *rel.split("/"))
    os.makedirs(os.path.dirname(p), exist_ok=True)
    return p


def save(rel, w, h, px, *copies):
    data = png_bytes(w, h, px)
    write(data, rel, *copies)


def write(data, *rels):
    for rel in rels:
        with open(path(rel), "wb") as f:
            f.write(data)
        print("wrote", rel)


def lockup(rel, w, h, box, lettering, at, ink, *copies):
    """a logo or wordmark put together: the logo fitted into box (x, y, width, height), centred, and the
    STORMAMP lettering (tools/lettering-*.png: STORM white, AMP orange) at `at`, STORM in ink."""
    bx, by, bw, bh = box
    k = min(bw / VW, bh / VH)
    px = mark(w, h, k, k, bx + (bw - VW * k) / 2, by + (bh - VH * k) / 2, ink)
    lw, lh, lp = read_png(os.path.join(HERE, "tools", lettering))
    for i, p in enumerate(lp):
        if p[3]:
            white = p[2] > 0.6 * p[0]                    # (STORM: white; AMP: orange, which stays)
            px[(at[1] + i // lw) * w + at[0] + i % lw] = (ink if white else p[:3]) + (p[3],)
    save(rel, w, h, px, *copies)


def word_stencils():
    """The TV's STORMAMP (static/icons/brand-word.png, drawn in Impact) as two white stencils the same size,
    brand-word-storm.png and brand-word-amp.png, cut at the gap before the A: tv.css colours STORM in the
    text colour and AMP in the person's accent colour (--logo), as the web app's logo has them."""
    w, h, px = read_png(os.path.join(HERE, "static", "icons", "brand-word.png"))
    gap = [x for x in range(w) if all(px[y * w + x][3] == 0 for y in range(h))]
    cut = max(x for x in gap if x < w * 0.7)             # (the last clear column before the A)
    for rel, keep in (("brand-word-storm", lambda x: x < cut), ("brand-word-amp", lambda x: x >= cut)):
        save(f"static/icons/{rel}.png", w, h, [WHITE + (p[3],) if p[3] and keep(i % w) else (0, 0, 0, 0)
                                                for i, p in enumerate(px)])
    # and the TV's splash logo (splash-logo.png: the mark over the name) split by colour, the white parts
    # (splash-logo-ink.png) from the orange bolt and AMP (splash-logo-accent.png), for tv.css's .splash
    w, h, px = read_png(os.path.join(HERE, "static", "icons", "splash-logo.png"))
    orange = lambda p: p[2] < 0.6 * p[0]
    for rel, want in (("splash-logo-ink", False), ("splash-logo-accent", True)):   # (and the TV app's launch screen's)
        save(f"static/icons/{rel}.png", w, h, [WHITE + (p[3],) if p[3] and orange(p) == want else (0, 0, 0, 0) for p in px],
             "tizen/" + rel.replace("splash-", "") + ".png")


def one_shape():
    """CleanFrame's StormAmp mark, one white shape in a 24 x 24 box as its other marks are: the radio's speaker
    (since 2026-12-29; it was the plain S), the circle filling the box with the S and the bolt cut out of it
    and the S's edge round the bolt left white between them, as the small icons have it in colour."""
    with open(SVG, encoding="utf-8") as f:
        svg = f.read()
    tags = {re.search(r'\bid="([^"]+)"', t).group(1): t for t in re.findall(r"<path\b[^>]*>", svg)}
    d = " ".join(re.search(r'\bd="([^"]+)"', tags[name]).group(1) for name in ("letters", "bolt"))
    c = 300 * 0.5522847                          # (logo-amp.svg's speaker: (410, 380), radius 300, as 4 curves)
    d = (f"M 410 80 C {410 + c} 80 710 {380 - c} 710 380 C 710 {380 + c} {410 + c} 680 410 680 "
         f"C {410 - c} 680 110 {380 + c} 110 380 C 110 {380 - c} {410 - c} 80 410 80 Z " + re.sub(r"\s+", " ", d))
    k, n = 12 / 300, [0]
    def num(m):
        n[0] += 1                                # x, y, x, y...
        v = (float(m[0]) - (410 if n[0] % 2 else 380)) * k + 12
        return f"{v:.3f}".rstrip("0").rstrip(".")
    d = re.sub(r"-?\d+(?:\.\d+)?", num, d)
    return ('<svg fill="white" fill-rule="evenodd" role="img" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">'
            f'<title>StormAmp</title><path d="{d}"/></svg>\n').encode()


def ico(sizes, server=False):
    """Windows icon: small sizes as 32-bit bitmaps (what every Windows API reads),
    256 px as PNG (allowed for that size)."""
    images = []
    for n in sizes:
        px = icon(n, server=server)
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
    return out + b"".join(images)


if __name__ == "__main__":
    mw, mh = round(VW), round(VH)
    save("tools/logo-amp.png", mw, mh, mark(mw, mh, 1, 1, 0, 0), "branding/stormamp-mark.png")
    save("branding/stormamp-mark-dark.png", mw, mh, mark(mw, mh, 1, 1, 0, 0, BG))
    save("branding/stormamp-icon-1024.png", 1024, 1024, icon(1024))
    # the logo (1018 x 794: the logo over STORMAMP) and the wordmark (the logo beside it, 457 high, 60 px margins)
    for ink, end in ((WHITE, ""), (BG, "-dark")):
        lockup(f"branding/stormamp-logo{end}.png", 1018, 794, (60, 40, 898, 490), "lettering-logo.png", (60, 577), ink,
               *(("static/icons/splash-logo.png", "tizen/logo.png") if ink == WHITE else ()))
        ww = round(457 * VW / VH)
        lockup(f"branding/stormamp-wordmark{end}.png", 60 + ww + 60 + 1626 + 61, 577, (60, 60, ww, 457),
               "lettering-wordmark.png", (60 + ww + 60, 147), ink)
    res = "/src/main/res/mipmap-xxxhdpi/ic_launcher.png"
    save("static/icons/icon-32.png", 32, 32, icon(32), "linux/StormAmpPlayer/src/tray.png")
    save("static/icons/icon-192.png", 192, 192, icon(192), "android/app" + res, "android/wear" + res)
    save("static/icons/icon-512.png", 512, 512, icon(512), "tizen/icon.png", "linux/StormAmpPlayer/build/icon.png",
         "linux/StormAmpPlayer/src/icon.png")
    save("static/icons/maskable-512.png", 512, 512, icon(512, True))
    # the adaptive launcher icon (mipmap-anydpi-v26/ic_launcher.xml, phone and watch; ic_launcher.png stays for
    # anything that reads the plain picture): 108 dp at xxxhdpi = 432 px
    for layer, mono in (("foreground", False), ("monochrome", True)):
        rel = res.replace("ic_launcher.png", f"ic_launcher_{layer}.png")
        save("android/app" + rel, 432, 432, adaptive(432, mono), "android/wear" + rel)
    bw, bh = 160, round(160 * VH / VW)                                             # (160 x 107)
    for part, rel in ((INK, "brand-mark"), (S["bolt"], "brand-bolt")):             # white shapes: the page colours them
        c = [round(255 * v) for v in cover(part, bw, bh, bw / VW, bh / VH)]
        save(f"static/icons/{rel}.png", bw, bh, [WHITE + (a,) if a else (0, 0, 0, 0) for a in c])
    write(ico((16, 20, 24, 32, 40, 48, 256)), "tools/tray/stormamp.ico", "windows/StormAmpPlayer/app.ico")
    write(ico((16, 20, 24, 32, 40, 48, 256), server=True), "tools/tray/server.ico")
    write(one_shape(), "tizen/cleanframe/stormamp.svg")
    word_stencils()
