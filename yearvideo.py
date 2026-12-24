"""Your year in music as a video (2026-12-07, the owner's request: "a Spotify Wrapped equivalent, with video",
made on the server, not the device). Story-shaped (1080x1920), about a minute and a half: animated slides of the
Year page's numbers (foryou.py ForYou.year) with a piece of their top song under it, as an MP4 (H.264 + AAC)
that every phone and app will take.

Only ffmpeg, which the server already has (mvmove.tool): each slide is one ffmpeg run (a moving gradient or the
artwork blurred behind, text by drawtext, pictures by overlay), then one more run joins them with cross-fades,
adds the song (faded in and out) and a waveform of it along the bottom. Text goes to ffmpeg in files, never in
the command, so a song called anything at all can't break it (or run anything). Fonts are Windows's own,
copied into the work folder (drawtext's paths can't have a drive letter's colon without escaping).

    make(data, out, ff, image, song, work, size=(1080, 1920), fps=30, progress=None, logo=None)

data: the year as /api/foryou/year gives it (topSongs as tracks); image(thumb) -> JPEG/PNG bytes or None;
song(track) -> (path, seconds) or None; logo: StormAmp's logo (a PNG), at the top of the first and last slides
(without it, the word STORMAMP). Tests (tests/check_yearvideo.py) give fakes and a small size.
"""
import os
import shutil
import subprocess
import time
from datetime import datetime

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "BELOW_NORMAL_PRIORITY_CLASS", 0)
SLIDE = 10.0        # s each slide is shown (4.2 at first: the owner asked for about 10, 7 Dec)
OPENING = 7.0       # s the first one is (the owner, 7 Dec)
FADE = 0.6          # s of cross-fade between them
THREADS = "4"       # (the server's PC is someone's PC: not all of it)
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
          "November", "December"]
FONT_DIR = os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts")
FONTS = {"black": ["seguibl.ttf", "arialbd.ttf"], "bold": ["segoeuib.ttf", "arialbd.ttf"],
         "semi": ["seguisb.ttf", "arial.ttf"],
         # names in other scripts: a font that has them (one font a drawtext)
         "cjk": ["YuGothB.ttc", "msyhbd.ttc", "malgunbd.ttf"]}
PALETTES = [("0x2b0f54", "0xe0218a", "0xff8a3d"), ("0x0b3d91", "0x1fb7c9", "0x7cf7c0"),
            ("0x3a0ca3", "0x7209b7", "0xf72585"), ("0x102a43", "0x2f80ed", "0x56ccf2"),
            ("0x4a1942", "0xc23b22", "0xffc145"), ("0x0f3d3e", "0x1b998b", "0xe7f9a9"),
            ("0x1a1a40", "0x7a0bc0", "0xfa58b6"), ("0x14213d", "0xfca311", "0xe5e5e5")]


class VideoError(Exception):
    pass


def num(n):
    return f"{int(n or 0):,}"


def _font(kind, text, have):
    """The font file (copied into the work folder) for this text."""
    if any(ord(c) > 0x24F and not 0x2000 <= ord(c) <= 0x2BFF for c in text):   # (beyond Latin; not dashes/quotes)
        kind = "cjk"
    for name in FONTS[kind] + FONTS["bold"]:
        if name in have:
            return name
    raise VideoError("No font to draw with")


def _fit(text, width, size, least, most=2):
    """Lines and font size so `text` fits `width` px (Segoe Black is about 0.62 of its size a letter):
    smaller first, then two lines, then cut short with an ellipsis."""
    text = " ".join(str(text or "").split()) or "?"
    per = lambda s: max(1, int(width / (s * 0.62)))   # noqa: E731  (letters a line at size s)
    s = size
    while s > least and len(text) > per(s):
        s -= 4
    if len(text) <= per(s):
        return [text], s
    if most == 1:
        return [text[:per(s) - 1].rstrip() + "…"], s
    words, lines, cur = text.split(" "), [], ""
    for w in words:
        if cur and len(cur) + 1 + len(w) > per(s):
            lines.append(cur)
            cur = w
        else:
            cur = f"{cur} {w}".strip()
    lines.append(cur)
    if len(lines) > 2:
        lines = [lines[0], " ".join(lines[1:])]
    return [ln if len(ln) <= per(s) else ln[:per(s) - 1].rstrip() + "…" for ln in lines], s


class _Slide:
    """One slide: a background, then texts and pictures that come in at their moment."""

    def __init__(self, mk, palette, dur=SLIDE):
        self.mk, self.palette, self.items, self.inputs, self.bg_image, self.dur = mk, palette, [], [], None, dur

    def text(self, text, size, y, at=0.3, kind="black", width=None, least=None, alpha=1.0, count=None, most=2):
        """Centred text, its top at `y` (of the 1080x1920 frame: scaled to the size made), rising in at `at` s.
        count: a number counted up to (then shown with its commas)."""
        k = self.mk.k
        width = (width or 920) * k
        lines, s = _fit(text, width, size * k, (least or size * 0.55) * k, most)
        self.items.append(("text", "\n".join(lines), s, y * k, at, kind, alpha, count))
        return y + (s / k) * 1.25 * len(lines)

    def picture(self, thumb, side, y, at=0.2, round_=False):
        path = self.mk.picture(thumb)
        if path:
            self.inputs.append(path)
            self.items.append(("pic", len(self.inputs), round(side * self.mk.k) // 2 * 2, y * self.mk.k, at, round_))
        return bool(path)

    def logo(self, width, y, at=0.2):
        """StormAmp's logo (its picture as it is, see-through round it), centred, `width` px wide, its top at `y`."""
        if self.mk.logo:
            self.inputs.append(self.mk.logo)
            self.items.append(("logo", len(self.inputs), round(width * self.mk.k) // 2 * 2, y * self.mk.k, at, False))
        return bool(self.mk.logo)

    def behind(self, thumb):
        """The artwork, blurred and darkened, as the whole background."""
        path = self.mk.picture(thumb)
        if path:
            self.inputs.append(path)
            self.bg_image = len(self.inputs)

    def graph(self, out):
        W, H, fps, k, SLIDE = self.mk.W, self.mk.H, self.mk.fps, self.mk.k, self.dur  # noqa: N806
        c0, c1, c2 = self.palette
        parts = []
        if self.bg_image:
            parts.append(f"[{self.bg_image}:v]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},"
                         f"gblur=sigma={max(8, round(60 * k))},eq=brightness=-0.22:saturation=1.3,"
                         f"loop=loop=-1:size=1,fps={fps},trim=duration={SLIDE},setpts=PTS-STARTPTS,"
                         f"scale=w='iw*(1+0.06*t/{SLIDE})':h=-2:eval=frame,crop={W}:{H},format=yuv420p[b0]")
        else:
            parts.append(f"[0:v]format=yuv420p[b0]")
        last, n = "b0", 0
        for it in self.items:
            n += 1
            if it[0] in ("pic", "logo"):
                _, idx, side, y, at, round_ = it
                src = (f"[{idx}:v]scale={side}:-2,format=rgba" if it[0] == "logo" else
                       f"[{idx}:v]scale={side}:{side}:force_original_aspect_ratio=increase,crop={side}:{side},format=rgba")
                if round_:
                    mask = self.mk.mask(side)
                    self.inputs.append(mask)
                    src += f"[p{n}];[{len(self.inputs)}:v]format=gray,scale={side}:{side}[m{n}];[p{n}][m{n}]alphamerge"
                src += (f",loop=loop=-1:size=1,fps={fps},trim=duration={SLIDE},setpts=PTS-STARTPTS,"
                        f"fade=in:st={at}:d=0.5:alpha=1[q{n}]")
                parts.append(src)
                rise = f"{y}+{60 * k}*pow(1-min(1,max(0,(t-{at})/0.6)),2)"
                parts.append(f"[{last}][q{n}]overlay=x=(W-w)/2:y='{rise}':eval=frame[b{n}]")
            else:
                _, text, s, y, at, kind, alpha, count = it
                font = _font(kind, text, self.mk.fonts)
                name = self.mk.write_text(text)
                fade = f"{alpha}*min(1,max(0,(t-{at})/0.45))"
                rise = f"{y}+{50 * k}*pow(1-min(1,max(0,(t-{at})/0.5)),2)"
                common = (f"fontfile={font}:fontsize={round(s)}:fontcolor=white:alpha='{fade}':x=(w-text_w)/2:y='{rise}':"
                          f"line_spacing={round(s * 0.2)}:text_align=C:shadowcolor=black@0.35:shadowx={max(1, round(3 * k))}:"
                          f"shadowy={max(1, round(3 * k))}")
                if count:
                    # counting up for 1.6 s, then the number with its commas (text from files, as everything)
                    up = self.mk.write_text(f"%{{eif:{count}*(1-pow(1-min(1,max(0,(t-{at})/1.6)),3)):d}}")
                    done = at + 1.6
                    parts.append(f"[{last}]drawtext={common}:textfile={up}:expansion=normal:enable='lt(t,{done})'[c{n}]")
                    parts.append(f"[c{n}]drawtext={common}:textfile={name}:expansion=none:enable='gte(t,{done})'[b{n}]")
                else:
                    parts.append(f"[{last}]drawtext={common}:textfile={name}:expansion=none[b{n}]")
            last = f"b{n}"
        parts.append(f"[{last}]format=yuv420p[v]")
        g = ";\n".join(parts)
        self.mk.write_text(g, ext=".fg")       # (only to look at. FFmpeg 9 has no -filter_complex_script; given in the command,
                                               # every version takes it, and at 3 or 4 KB it's far from Windows's limit, 32 KB)
        cmd = [self.mk.ff, "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i",
               f"gradients=s={W}x{H}:c0={c0}:c1={c1}:c2={c2}:nb_colors=3:speed=0.012:rate={fps}:duration={SLIDE}:type=linear"]
        for p in self.inputs:
            cmd += ["-i", p]
        cmd += ["-filter_complex", g, "-map", "[v]", "-t", str(SLIDE), "-r", str(fps),
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-threads", THREADS, "-pix_fmt", "yuv420p", out]
        return cmd


class _Maker:
    def __init__(self, ff, image, work, size, fps, logo=None):
        self.ff, self.image, self.work, self.fps = ff, image, work, fps
        self.logo = None
        if logo and os.path.isfile(logo):
            shutil.copyfile(logo, os.path.join(work, "logo.png"))
            self.logo = "logo.png"
        self.W, self.H = size
        self.k = self.W / 1080
        self.n, self.pics, self.masks = 0, {}, {}
        self.fonts = set()
        for names in FONTS.values():
            for name in names:
                src = os.path.join(FONT_DIR, name)
                if name not in self.fonts and os.path.isfile(src):
                    shutil.copyfile(src, os.path.join(work, name))
                    self.fonts.add(name)

    def write_text(self, text, ext=".txt"):
        self.n += 1
        name = f"t{self.n}{ext}"
        with open(os.path.join(self.work, name), "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        return name

    def picture(self, thumb):
        if not thumb:
            return None
        if thumb not in self.pics:
            try:
                b = self.image(thumb)
            except Exception:  # noqa: BLE001  (no picture: the slide goes without)
                b = None
            name = None
            if b and len(b) > 16:
                name = f"p{len(self.pics) + 1}.{'png' if b[:4] == b'\x89PNG' else 'jpg'}"
                with open(os.path.join(self.work, name), "wb") as f:
                    f.write(b)
            self.pics[thumb] = name
        return self.pics[thumb]

    def mask(self, side):
        """A round mask (soft-edged) as a PGM picture: ffmpeg reads those, and nothing else is needed to write one."""
        if side not in self.masks:
            r, c, rows = side / 2, (side - 1) / 2, bytearray()
            for y in range(side):
                for x in range(side):
                    d = ((x - c) ** 2 + (y - c) ** 2) ** 0.5
                    rows.append(max(0, min(255, round((r - d) * 255))))
            name = f"m{side}.pgm"
            with open(os.path.join(self.work, name), "wb") as f:
                f.write(f"P5 {side} {side} 255\n".encode() + bytes(rows))
            self.masks[side] = name
        return self.masks[side]

    def run(self, cmd):
        try:
            r = subprocess.run(cmd, cwd=self.work, capture_output=True, timeout=300, creationflags=NO_WINDOW)
        except (OSError, subprocess.TimeoutExpired) as e:
            raise VideoError(f"ffmpeg: {e}") from None
        if r.returncode:
            raise VideoError("ffmpeg: " + (r.stderr.decode("utf-8", "replace").strip().splitlines() or ["failed"])[-1][:300])


def slides(mk, d):
    """The slides, in order, for this year's numbers."""
    y, so_far = d["year"], d.get("soFar")
    out, pal = [], iter(PALETTES * 3)
    new = lambda dur=SLIDE: _Slide(mk, next(pal), dur)   # noqa: E731
    arts, songs = d.get("topArtists") or [], d.get("topSongs") or []

    s = new(OPENING)
    if not s.logo(440, 250, at=0.2):
        s.text("STORMAMP", 54, 560, at=0.2, kind="bold", alpha=0.85)
    s.text(str(y), 300, 660, at=0.5)
    s.text("so far" if so_far else "in music", 96, 1010, at=1.0, kind="bold")
    s.text("Your year, played back", 52, 1200, at=1.6, kind="semi", alpha=0.85)
    out.append(s)

    s = new()
    s.text("You listened for", 64, 600, at=0.2, kind="bold")
    s.text(num(d.get("minutes")), 230, 720, at=0.5, count=int(d.get("minutes") or 0))
    s.text("minutes", 90, 1000, at=0.9, kind="bold")
    days = (d.get("minutes") or 0) / 1440
    s.text(f"{num(d.get('plays'))} plays · {num(d.get('songs'))} songs" +
           (f" · about {days:.0f} days" if days >= 2 else ""), 48, 1200, at=1.6, kind="semi", alpha=0.9)
    out.append(s)

    if arts:
        a = arts[0]
        s = new()
        s.behind(a.get("thumb"))
        s.text("Your top artist", 64, 330, at=0.2, kind="bold")
        y2 = 1120 if s.picture(a.get("thumb"), 620, 440, at=0.4, round_=True) else 700
        y3 = s.text(a.get("title") or "", 120, y2, at=1.0, least=64)
        s.text(f"{num(a.get('plays'))} plays · {num(a.get('minutes'))} minutes", 50, y3 + 30, at=1.6, kind="semi", alpha=0.9)
        out.append(s)

    if len(arts) > 1:
        s = new()
        s.text("Top Artists", 84, 380, at=0.2)
        for i, a in enumerate(arts[:5]):
            s.text(f"{i + 1}  {a.get('title') or ''}", 66, 600 + i * 190, at=0.6 + i * 0.35, kind="bold", least=44, most=1)
            s.text(f"{num(a.get('plays'))} plays", 40, 690 + i * 190, at=0.7 + i * 0.35, kind="semi", alpha=0.75, most=1)
        out.append(s)

    if songs:
        s = new()
        if songs[0].get("thumb"):
            s.behind(songs[0].get("thumb"))
        s.text("Top Songs", 84, 380, at=0.2)
        for i, t in enumerate(songs[:5]):
            s.text(f"{i + 1}  {t.get('title') or ''}", 62, 600 + i * 190, at=0.6 + i * 0.35, kind="bold", least=42, most=1)
            s.text(f"{t.get('artist') or ''} · {num(t.get('yearPlays'))} plays", 40, 685 + i * 190,
                   at=0.7 + i * 0.35, kind="semi", alpha=0.75, least=30, most=1)
        out.append(s)

    al = d.get("topAlbum")
    if al:
        s = new()
        s.behind(al.get("thumb"))
        s.text("Your top album", 64, 330, at=0.2, kind="bold")
        y2 = 1120 if s.picture(al.get("thumb"), 640, 440, at=0.4) else 700
        y3 = s.text(al.get("title") or "", 100, y2, at=1.0, least=56)
        s.text(f"{al.get('artist') or ''} · {num(al.get('plays'))} plays", 48, y3 + 30, at=1.6, kind="semi", alpha=0.9, least=34)
        out.append(s)

    months = d.get("months") or []
    busiest = d.get("busiest")
    if any(months) or busiest:
        s = new()
        yy = 470
        if any(months):
            m = max(range(12), key=lambda i: months[i])
            s.text("Your biggest month", 56, yy, at=0.2, kind="bold", alpha=0.85)
            s.text(MONTHS[m], 140, yy + 90, at=0.5)
            s.text(f"{num(months[m])} plays", 48, yy + 280, at=0.8, kind="semi", alpha=0.85)
            yy += 470
        if busiest:
            try:
                day = datetime.strptime(busiest["date"], "%Y-%m-%d")
                when = f"{day.day} {MONTHS[day.month - 1]}"
            except (KeyError, ValueError):
                when = str(busiest.get("date") or "")
            s.text("Your busiest day", 56, yy, at=1.2, kind="bold", alpha=0.85)
            s.text(when, 110, yy + 90, at=1.5)
            s.text(f"{num(busiest.get('plays'))} plays in one day", 48, yy + 240, at=1.8, kind="semi", alpha=0.85)
            yy += 430
        if d.get("newArtists"):
            s.text(f"…and {num(d['newArtists'])} artists new to you", 50, min(yy, 1650), at=2.3, kind="semi")
        out.append(s)

    f = d.get("first")
    if f:
        s = new()
        s.behind(f.get("thumb"))
        s.text(f"Your first song of {y}", 60, 420, at=0.2, kind="bold")
        y2 = 1080 if s.picture(f.get("thumb"), 520, 540, at=0.4) else 700
        y3 = s.text(f.get("title") or "", 96, y2, at=1.0, least=52)
        when = ""
        if f.get("at"):
            t = datetime.fromtimestamp(f["at"])
            when = f" · {t.day} {MONTHS[t.month - 1]}, {t.strftime('%I:%M %p').lstrip('0').lower()}"
        s.text(f"{f.get('artist') or ''}{when}", 46, y3 + 30, at=1.6, kind="semi", alpha=0.9, least=32)
        out.append(s)

    s = new()
    top = 0 if s.logo(400, 150, at=0.2) else -1
    s.text(f"That was your {y}" if not so_far else f"Your {y} so far", 72, 560 if top == 0 else 420, at=0.3)
    rows = [("Minutes", num(d.get("minutes")))]
    if arts:
        rows.append(("Top artist", arts[0].get("title") or ""))
    if songs:
        rows.append(("Top song", songs[0].get("title") or ""))
    if d.get("artists"):
        rows.append(("Artists", num(d["artists"])))
    first = 760 if top == 0 else 640
    for i, (label, value) in enumerate(rows):
        s.text(label.upper(), 40, first + i * 230, at=0.6 + i * 0.3, kind="bold", alpha=0.7)
        s.text(value, 84, first + 55 + i * 230, at=0.7 + i * 0.3, least=48)
    if top:
        s.text("STORMAMP", 50, 1720, at=1.8, kind="bold", alpha=0.8)
    out.append(s)
    return out


def length(durs):
    """The video's length (s) for slides this long each: the cross-fades overlap them."""
    return sum(durs) - (len(durs) - 1) * FADE


def make(data, out, ff, image, song, work, size=(1080, 1920), fps=30, progress=None, logo=None):
    """Make the video at `out` (replaced only once it's whole). Returns its length in seconds."""
    if not ff:
        raise VideoError("ffmpeg isn't installed on the StormAmp PC")
    if not data or not data.get("plays"):
        raise VideoError("No plays that year")
    work = os.path.abspath(work)
    os.makedirs(work, exist_ok=True)
    mk = _Maker(ff, image, work, size, fps, logo)
    say = progress or (lambda _msg: None)
    parts = slides(mk, data)
    files = []
    for i, s in enumerate(parts):
        say(f"Drawing slide {i + 1} of {len(parts)}")
        name = f"s{i + 1}.mp4"
        mk.run(s.graph(name))
        files.append(name)
    total = length([s.dur for s in parts])
    say("Adding the music")
    cmd = [ff, "-nostdin", "-v", "error", "-y"]
    for f in files:
        cmd += ["-i", f]
    top = (data.get("topSongs") or [None])[0]
    got = None
    if top:
        try:
            got = song(top)
        except Exception:  # noqa: BLE001  (no music: the video goes without)
            got = None
    g, last, off = [], "0:v", 0.0
    for i in range(1, len(files)):
        off += parts[i - 1].dur - FADE
        g.append(f"[{last}][{i}:v]xfade=transition=fade:duration={FADE}:offset={off:.3f}[x{i}]")
        last = f"x{i}"
    if got:
        path, secs = got
        start = max(0.0, min(secs * 0.3, secs - total - 1)) if secs > total + 1 else 0.0
        if secs and secs < total + 1:
            cmd += ["-stream_loop", "-1"]
        cmd += ["-ss", f"{start:.2f}", "-t", f"{total:.2f}", "-i", path]
        a = len(files)
        W, H = size
        wh = round(H * 0.09) // 2 * 2
        g.append(f"[{a}:a]aresample=48000,aformat=channel_layouts=stereo,afade=in:d=1.5,"
                 f"afade=out:st={max(0, total - 2.5):.2f}:d=2.5,asplit[aout][aw]")
        g.append(f"[aw]showwaves=s={W}x{wh}:mode=cline:rate={fps}:colors=white@0.45:scale=sqrt[w]")
        g.append(f"[{last}][w]overlay=x=0:y={H - wh - round(H * 0.03)}:shortest=1,format=yuv420p[v]")
        maps = ["-map", "[v]", "-map", "[aout]", "-c:a", "aac", "-b:a", "192k"]
    else:
        g.append(f"[{last}]format=yuv420p[v]")
        maps = ["-map", "[v]"]
    g = ";\n".join(g)
    mk.write_text(g, ext=".fg")
    tmp = os.path.join(work, "out.mp4")
    cmd += ["-filter_complex", g, *maps, "-t", f"{total:.2f}", "-r", str(fps),
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-threads", THREADS, "-pix_fmt", "yuv420p",
            "-movflags", "+faststart", tmp]
    mk.run(cmd)
    os.makedirs(os.path.dirname(os.path.abspath(out)) or ".", exist_ok=True)
    # (app.py makes each video under a name of its own, so `out` isn't one being watched; a virus scanner can still
    # hold the new file a moment: tried again for a few seconds, audit 2026-12-11)
    for i in range(20):
        try:
            os.replace(tmp, out)
            break
        except PermissionError:
            if i == 19:
                raise
            time.sleep(0.25)
    return total
