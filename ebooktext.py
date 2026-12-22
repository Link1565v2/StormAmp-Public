"""Read-along text in the ebook's own words. The transcriber (readalong.py) says what was
said and when, but it hears names and invented words as best it can and breaks lines where
the narrator pauses. When the book has an EPUB in Audiobookshelf, its words are lined up
with the transcript's: the ebook's sentences are shown, each at the time its words were
read (the transcript's lines have a start and an end; a word's time is taken by its place in
the line).

Lining up: words that come once in both, four in a row, are sure matches. The longest run of
those in the same order is kept. Between them, the same again on the smaller stretch, and
difflib for what's left. Parts the ebook has that aren't read (contents, notes, an excerpt
of the next book) are left out; parts read that aren't in the ebook (the narrator's intro,
credits) keep the transcript's words. How much of the transcript matched says whether it's
the same book: under MATCH_MIN it isn't used (another edition, or abridged).
"""
import difflib
import html
import io
import posixpath
import re
import unicodedata
import urllib.parse
import zipfile
import zlib
from html.parser import HTMLParser

MATCH_MIN = 0.6      # under this share of the transcript's words matched: not the same text
LONG = 30            # a sentence longer than this many words is shown in parts
MAX_ENTRY = 20_000_000
MAX_TOTAL = 120_000_000


class EbookError(Exception):
    pass


def norm(w):
    """A word as compared: letters and digits, lower case, accents off ("Don’t," -> "dont")."""
    w = unicodedata.normalize("NFKD", w).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "", w.replace("&", "and"))


# ---------------------------------------------------------------- the EPUB's text
BLOCK = {"p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "li", "blockquote", "section", "article", "tr", "dd", "dt",
         "pre", "figcaption", "br", "hr", "header", "footer", "table", "ul", "ol", "body"}
HEAD = {"h1", "h2", "h3", "h4", "h5", "h6"}
SKIP = {"script", "style", "head", "title", "sup", "rt", "svg", "math"}
VOID = {"br", "hr", "img", "meta", "link", "input", "col", "area", "base", "wbr", "source"}


class _Blocks(HTMLParser):
    """A chapter's paragraphs: [(text, heading?)]. Notes and note marks are left out."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out, self.buf, self.head, self.skip = [], [], 0, []

    def _flush(self):
        t = re.sub(r"\s+", " ", "".join(self.buf)).strip()
        if t:
            self.out.append((t, self.head > 0))
        self.buf = []

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        a = {k.lower(): (v or "") for k, v in attrs}
        kind = (a.get("epub:type", "") + " " + a.get("role", "")).lower()
        if tag in VOID:
            if tag in BLOCK:
                self._flush()
            return
        if self.skip or tag in SKIP or re.search(r"\b(?:doc-)?(?:footnotes?|endnotes?|noteref|rearnotes?|pagebreak)\b", kind):
            self.skip.append(tag)
            return
        if tag in BLOCK:
            self._flush()
        if tag in HEAD:
            self.head += 1

    def handle_endtag(self, tag):
        tag = tag.lower()
        if self.skip:
            if self.skip[-1] == tag:
                self.skip.pop()
            elif tag in self.skip:              # (a tag left open inside: closed with it)
                del self.skip[self.skip.index(tag):]
            return
        if tag in BLOCK:
            self._flush()
        if tag in HEAD and self.head:
            self.head -= 1

    def handle_data(self, data):
        if not self.skip:
            self.buf.append(data)

    def close(self):
        super().close()
        self._flush()
        return self.out


def paragraphs(data):
    """An EPUB's paragraphs in reading order: [(text, heading?)]."""
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except (zipfile.BadZipFile, ValueError) as e:
        raise EbookError(f"That isn't an EPUB ({e})") from None
    total = 0

    def read(name):
        nonlocal total
        try:
            info = z.getinfo(name)
        except KeyError:
            raise EbookError(f"The EPUB is missing {name}") from None
        total += info.file_size
        if info.file_size > MAX_ENTRY or total > MAX_TOTAL:
            raise EbookError("The EPUB's text is too big to read")
        try:
            return z.read(info)
        # (a damaged entry - bad CRC, a compression zipfile can't read, an encrypted one - is a damaged EPUB, said as
        # one and kept as such: it was fetched again on every ask, audit 2026-12-11 L11)
        except (zipfile.BadZipFile, NotImplementedError, RuntimeError, ValueError, EOFError, OSError,
                zlib.error) as e:
            raise EbookError(f"The EPUB is damaged ({type(e).__name__}: {str(e)[:120]})") from None

    m = re.search(rb'full-path\s*=\s*"([^"]+)"', read("META-INF/container.xml"))
    if not m:
        raise EbookError("The EPUB doesn't say where its contents are")
    opf_path = m.group(1).decode("utf-8", "replace")
    opf = read(opf_path).decode("utf-8", "replace")
    base = posixpath.dirname(opf_path)
    items = {}
    for tag in re.findall(r"<(?:\w+:)?item\b[^>]*>", opf):
        at = dict((k.lower(), html.unescape(v)) for k, v in re.findall(r'([\w:-]+)\s*=\s*"([^"]*)"', tag))
        if at.get("id") and at.get("href"):
            items[at["id"]] = at
    out = []
    spine = re.search(r"<(?:\w+:)?spine\b.*?</(?:\w+:)?spine>", opf, re.S)
    for tag in re.findall(r"<(?:\w+:)?itemref\b[^>]*>", spine.group(0) if spine else ""):
        at = dict((k.lower(), v) for k, v in re.findall(r'([\w:-]+)\s*=\s*"([^"]*)"', tag))
        it = items.get(at.get("idref", ""))
        if not it or at.get("linear") == "no" or "nav" in it.get("properties", "").split():
            continue
        if not re.search(r"x?html", it.get("media-type", "")):
            continue
        path = posixpath.normpath(posixpath.join(base, urllib.parse.unquote(it["href"].split("#")[0])))
        p = _Blocks()
        p.feed(read(path).decode("utf-8", "replace"))
        out += p.close()
    if not out:
        raise EbookError("The EPUB has no text in it")
    return out


# ---------------------------------------------------------------- lining them up
def _unique_grams(seq, lo, hi, n):
    seen, once = {}, {}
    for i in range(lo, hi - n + 1):
        g = tuple(seq[i:i + n])
        if g in seen:
            once.pop(g, None)
        else:
            seen[g] = True
            once[g] = i
    return once


def _lis(pairs):
    """The longest run of (i, j) pairs (sorted by i) whose j's go up too."""
    import bisect
    tails, tail_k, prev = [], [], [-1] * len(pairs)
    for k, (_, j) in enumerate(pairs):
        x = bisect.bisect_left(tails, j)
        if x == len(tails):
            tails.append(j)
            tail_k.append(k)
        else:
            tails[x], tail_k[x] = j, k
        prev[k] = tail_k[x - 1] if x else -1
    out, k = [], tail_k[-1] if tail_k else -1
    while k >= 0:
        out.append(pairs[k])
        k = prev[k]
    return out[::-1]


def _align(a, b, m, ai, aj, bi, bj, depth=0):
    """Fill m (a index -> b index) for a[ai:aj] against b[bi:bj]."""
    if ai >= aj or bi >= bj:
        return
    for n in (4, 3):
        ga, gb = _unique_grams(a, ai, aj, n), _unique_grams(b, bi, bj, n)
        pairs = sorted((i, gb[g]) for g, i in ga.items() if g in gb)
        if pairs:
            break
    chain = []
    for i, j in _lis(pairs) if pairs else []:
        if chain and (i < chain[-1][0] + n or j < chain[-1][1] + n):
            continue                            # (overlapping the last: its words are matched already)
        chain.append((i, j))
    if not chain or depth > 6:
        if (aj - ai) * (bj - bi) <= 4_000_000:
            sm = difflib.SequenceMatcher(None, a[ai:aj], b[bi:bj], autojunk=False)
            for x, y, size in sm.get_matching_blocks():
                for k in range(size):
                    m[ai + x + k] = bi + y + k
        return
    pi, pj = ai, bi
    for i, j in chain:
        _align(a, b, m, pi, i, pj, j, depth + 1)
        for k in range(n):
            m[i + k] = j + k
        pi, pj = i + n, j + n
    _align(a, b, m, pi, aj, pj, bj, depth + 1)


def align(a, b):
    """For each word of a, the word of b it is (or -1). Words that compare as nothing (a lone
    dash) are matched by their neighbours or not at all."""
    ka = [i for i, w in enumerate(a) if w]
    kb = [j for j, w in enumerate(b) if w]
    m = [-1] * len(ka)
    _align([a[i] for i in ka], [b[j] for j in kb], m, 0, len(ka), 0, len(kb))
    out = [-1] * len(a)
    for x, y in enumerate(m):
        if y >= 0:
            out[ka[x]] = kb[y]
    return out


# ---------------------------------------------------------------- the lines
def _sentences(text):
    """A paragraph's sentences, the long ones in parts: [[word, ...]]."""
    words = re.findall(r"[^\s—–]+[—–]?|[—–]", text)
    out, cur = [], []
    for k, w in enumerate(words):
        cur.append(w)
        nxt = words[k + 1] if k + 1 < len(words) else ""
        end = re.search(r"[.!?…][\"'”’)\]]*$", w) and not re.fullmatch(r"(?:Mr|Mrs|Ms|Dr|St|Jr|Sr|Mt|vs)\.", w) \
            and (not nxt or not nxt[0].islower())
        if end or (len(cur) >= LONG and re.search(r"[,;:—–]$", w)) or len(cur) >= LONG + 15:
            out.append(cur)
            cur = []
    if cur:
        out.append(cur)
    return out


def build(paras, files):
    """The read-along lines in the ebook's words. paras: [(text, heading?)] (paragraphs);
    files: [(ino, [{"t", "end", "text"}])] (the transcript, file by file, in order).
    -> {"files": {ino: [{"t", "text", "p"?, "h"?, "w"?}]}, "matched": share of the
    transcript's words found in the ebook, "used": share of the ebook's that were read}."""
    sents = []                                  # (words, paragraph start?, heading?)
    for text, head in paras:
        for k, s in enumerate(_sentences(text)):
            sents.append((s, k == 0, head))
    a, a_sent = [], []
    for si, (s, _, _) in enumerate(sents):
        for w in s:
            a.append(norm(w))
            a_sent.append(si)
    b, b_at = [], []                            # (file, line, time)
    for fk, (_, lines) in enumerate(files):
        for li, ln in enumerate(lines):
            ws = str(ln.get("text") or "").split()
            t0, t1 = float(ln.get("t") or 0), float(ln.get("end") or ln.get("t") or 0)
            for k, w in enumerate(ws):
                b.append(norm(w))
                b_at.append((fk, li, t0 + (max(t1, t0) - t0) * k / max(1, len(ws))))
    m = align(a, b) if a and b else [-1] * len(a)
    read_b = {j for j in m if j >= 0}
    matched = len(read_b) / max(1, sum(1 for w in b if w))
    used = sum(1 for i, j in enumerate(m) if j >= 0 and a[i]) / max(1, sum(1 for w in a if w))
    out = {ino: [] for ino, _ in files}
    first = {}                                  # sentence -> the b word its first matched word is
    last = {}
    for i, j in enumerate(m):
        if j >= 0:
            first.setdefault(a_sent[i], j)
            last[a_sent[i]] = j
    for si, (s, para, head) in enumerate(sents):
        if si not in first:
            continue                            # (not read aloud)
        fk, _, t = b_at[first[si]]
        line = {"t": round(t, 2), "text": " ".join(s)}
        if para:
            line["p"] = 1
        if head:
            line["h"] = 1
        out[files[fk][0]].append(line)
        lk = b_at[last[si]][0]
        if lk != fk:                            # (it runs on into the next file: shown there too, from its start)
            out[files[lk][0]].append({**line, "t": 0.0})
    # what's read that isn't in the ebook: the transcript's own lines
    hit = {}
    for j in read_b:
        fk, li, _ = b_at[j]
        hit[(fk, li)] = hit.get((fk, li), 0) + 1
    for fk, (ino, lines) in enumerate(files):
        for li, ln in enumerate(lines):
            n = len([w for w in str(ln.get("text") or "").split() if norm(w)])
            if n and hit.get((fk, li), 0) <= n * 0.2:
                out[ino].append({"t": round(float(ln.get("t") or 0), 2), "text": str(ln.get("text") or "").strip(), "w": 1})
        out[ino].sort(key=lambda x: x["t"])
    return {"files": out, "matched": round(matched, 4), "used": round(used, 4)}
