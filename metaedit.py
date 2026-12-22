r"""Edit Info: changing a song's, album's or artist's details in Plex from StormAmp.

The server owner only (app.py gates every route, and API keys never reach them). Edits go to
the Plex server through its own metadata API with the owner's token, exactly as Plex's own web
app does it (plex.Plex.edit_item), and every field that's edited is locked, so Plex's next
refresh of that item leaves it alone. Locks are shown in the editor and can be taken off again.

What can be changed is every field Plex's own edit API takes for that kind of item, as
python-plexapi lists them (plexapi/mixins/__init__.py, TrackEditMixins and AlbumEditMixins,
read 2026-11-20) - nothing more, because a field Plex doesn't take would only look saved:

    song    title, track artist (Plex's originalTitle), track and disc number, year, your
            rating, genre, mood, collection, label, and under More: date added, critic and
            audience rating. Plex has no sort title, summary or picture of a track's own (a
            song shows its album's cover), so none is offered. Its album and album artist are
            not fields of the song at all in Plex: they're the album it sits in and that
            album's artist. They're shown, with the album's own editor one tap away.
    album   title, sort title, album artist, release date, record label (Plex's studio),
            review (summary), your rating, genres, styles, moods, collections, labels, cover,
            background, and under More: date added, critic and audience rating. There is no
            year to edit: setting the year column on its own takes the value but Plex drops
            the lock, while setting the release date takes, locks the date AND the year, and
            the year follows the date (all of that checked on a real server, 2026-11-17).
    artist  name, biography, genres, picture.

"Your rating" is the owner's own star rating (Plex keeps one per person, and it's set the way
the stars are everywhere else, PUT /:/rate); critic and audience rating are the item's own
numbers, 0 to 10, which Plex shows on some screens.

Nothing here assumes a change went in. After saving, the item is read back from Plex, and
both the values and the locks are checked against what was asked for: anything Plex didn't
take is reported, and so is any field Plex took the value for but wouldn't keep a lock on.
A song's year locks; an album's year column does not, which is why an album is edited by its
release date instead. Album artist ("artist.title") does go in and moves the album to that
artist, but Plex reports no lock for it.
"""
import base64
import datetime
import re

# Plex's name for the field that holds an item's chosen cover or picture (and for an album's
# background, "art"); each art field below names its own as "plex", and where it's uploaded.
ART_FIELD = "thumb"
MAX_TEXT = 255

MAX_SUMMARY = 20_000
MAX_TAGS = 40
MAX_ART = 8 * 1024 * 1024
ART_TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}


def image_ok(u):
    """May Plex be told to fetch this picture? Only from the information providers' own image
    hosts (infoproviders.IMAGE_URL) or Tidal's - never an address of any other kind (Plex would
    fetch whatever it's given, from inside the network)."""
    import infoproviders
    return bool(infoproviders.IMAGE_URL.fullmatch(u) or re.fullmatch(
        r"https://resources\.tidal\.com/(?:images|videos)/[A-Za-z0-9/_-]+\.(?:jpg|png)", u))


class EditError(Exception):
    """Something the owner asked for can't be done (a bad value, a field that isn't editable)."""

    def __init__(self, msg, status=400):
        super().__init__(msg)
        self.status = status


# Each field: "key" as the editor and the providers know it; "label" as it's shown; "type"
# (text, textarea, number, decimal, date, added, stars, tags, art, readonly); "plex", the field
# Plex calls it (plain fields, and an art field's own picture field), or "tag", its tag field;
# "group", the part of the form it's in (General, Tags, Pictures, More); "note", a line of
# explanation; "lockable": False for a field Plex keeps no lock on; "upload", where an art
# field's picture goes ("posters" or "arts").
_MORE = [
    {"key": "addedAt", "label": "Date Added", "type": "added", "plex": "addedAt", "group": "More",
     "note": "When it came into the library. Recently Added goes by this."},
    {"key": "criticRating", "label": "Critic Rating", "type": "decimal", "plex": "rating", "group": "More",
     "note": "0 to 10. Not your stars: a rating of the item's own, which some Plex screens show."},
    {"key": "audienceRating", "label": "Audience Rating", "type": "decimal", "plex": "audienceRating",
     "group": "More", "note": "0 to 10, as Critic Rating."},
]
_STARS = {"key": "rating", "label": "Your Rating", "type": "stars", "plex": "userRating", "lockable": False,
          "group": "General", "note": "Your own stars, the same ones as everywhere else in StormAmp."}
FIELDS = {
    "song": [
        {"key": "title", "label": "Title", "type": "text", "plex": "title", "group": "General"},
        {"key": "artist", "label": "Track Artist", "type": "text", "plex": "originalTitle", "group": "General",
         "note": "This song's own artist, when it isn't the album artist (a guest, say). Plex shows it in "
                 "place of the album artist."},
        {"key": "album", "label": "Album", "type": "readonly", "group": "Album",
         "note": "In Plex a song belongs to an album rather than having an album name of its own."},
        {"key": "albumArtist", "label": "Album Artist", "type": "readonly", "group": "Album",
         "note": "The album's artist: a song gets it from its album."},
        {"key": "track", "label": "Track Number", "type": "number", "plex": "index", "group": "General"},
        {"key": "disc", "label": "Disc Number", "type": "number", "plex": "parentIndex", "group": "General"},
        {"key": "year", "label": "Year", "type": "number", "plex": "year", "group": "General",
         "note": "A year of this song's own. Left empty it follows the album's, which is what "
                 "most songs do."},
        dict(_STARS),
        {"key": "genres", "label": "Genre", "type": "tags", "tag": "genre", "group": "Tags"},
        {"key": "moods", "label": "Mood", "type": "tags", "tag": "mood", "group": "Tags"},
        {"key": "collections", "label": "Collection", "type": "tags", "tag": "collection", "group": "Tags"},
        {"key": "labels", "label": "Label", "type": "tags", "tag": "label", "group": "Tags",
         "note": "Plex's own labels, for sorting and sharing rules - not the record label."},
        *[dict(f) for f in _MORE],
    ],
    "album": [
        {"key": "title", "label": "Title", "type": "text", "plex": "title", "group": "General"},
        {"key": "titleSort", "label": "Sort Title", "type": "text", "plex": "titleSort", "group": "General",
         "note": "What it's sorted by, when not its title (“Black Album, The”). Empty sorts by the title."},
        {"key": "albumArtist", "label": "Album Artist", "type": "text", "plex": "artist.title", "lockable": False,
         "group": "General",
         "note": "Moves the album to that artist. Plex keeps no lock on it, so a later scan can put it back "
                 "from the files' tags."},
        {"key": "released", "label": "Release Date", "type": "date", "plex": "originallyAvailableAt",
         "group": "General",
         "note": "The day it came out. Plex works the album's year out from it and locks both, "
                 "which it won't do for a year on its own."},
        {"key": "studio", "label": "Record Label", "type": "text", "plex": "studio", "group": "General"},
        dict(_STARS),
        {"key": "summary", "label": "Review", "type": "textarea", "plex": "summary", "group": "General",
         "note": "The words about the album that Plex shows on its page."},
        {"key": "genres", "label": "Genres", "type": "tags", "tag": "genre", "group": "Tags"},
        {"key": "styles", "label": "Styles", "type": "tags", "tag": "style", "group": "Tags"},
        {"key": "moods", "label": "Moods", "type": "tags", "tag": "mood", "group": "Tags"},
        {"key": "collections", "label": "Collections", "type": "tags", "tag": "collection", "group": "Tags"},
        {"key": "labels", "label": "Labels", "type": "tags", "tag": "label", "group": "Tags",
         "note": "Plex's own labels, for sorting and sharing rules - the record label is above."},
        {"key": "cover", "label": "Cover", "type": "art", "plex": "thumb", "upload": "posters", "group": "Pictures"},
        {"key": "background", "label": "Background", "type": "art", "plex": "art", "upload": "arts",
         "group": "Pictures", "note": "The wide picture behind the album in Plex's own apps."},
        *[dict(f) for f in _MORE],
    ],
    "artist": [
        {"key": "title", "label": "Name", "type": "text", "plex": "title"},
        {"key": "summary", "label": "Biography", "type": "textarea", "plex": "summary"},
        {"key": "genres", "label": "Genres", "type": "tags", "tag": "genre"},
        {"key": "picture", "label": "Picture", "type": "art", "plex": "thumb", "upload": "posters"},
    ],
}
# Plex's own name for each tag field's list in an item's metadata
TAG_LIST = {"genre": "Genre", "mood": "Mood", "style": "Style", "collection": "Collection", "label": "Label"}
# Plex's own word for each kind (its metadata type, and what plex.edit_item takes)
PLEX_KIND = {"song": "track", "album": "album", "artist": "artist"}
KIND_OF = {"track": "song", "album": "album", "artist": "artist"}


def spec():
    """The fields, for the editor to draw itself from (no server-only details)."""
    keep = ("key", "label", "type", "note", "lockable", "group")
    return {kind: [{k: f[k] for k in keep if k in f} for f in fs] for kind, fs in FIELDS.items()}


def field(kind, key):
    for f in FIELDS.get(kind) or []:
        if f["key"] == key:
            return f
    raise EditError(f"There's no “{key}” to edit on a {kind}")


def art_fields(kind):
    return [f for f in FIELDS.get(kind) or [] if f["type"] == "art"]


def plex_name(f):
    """The name Plex reports a field's lock under."""
    return f.get("plex") or f.get("tag")


def kind_of(plex_type):
    kind = KIND_OF.get(plex_type)
    if not kind:
        raise EditError(f"Only songs, albums and artists can be edited here (that's a {plex_type or 'something else'})", 404)
    return kind


def _tags(m, name):
    return [t.get("tag") for t in m.get(name) or [] if t.get("tag")]


def _stars(v):
    """Plex's 0-10 user rating (a float, 8.0) as a whole number of half stars, or None."""
    try:
        return None if v in (None, "") else max(0, min(10, round(float(v))))
    except (TypeError, ValueError):
        return None


def _num(v):
    """A critic or audience rating as Plex hands it back (7.5, or 7.0 for 7)."""
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return int(f) if f == int(f) else round(f, 1)


def _day(ts):
    """A Plex timestamp (seconds) as the day it falls on here, yyyy-mm-dd."""
    try:
        return datetime.datetime.fromtimestamp(int(ts)).date().isoformat()
    except (TypeError, ValueError, OSError, OverflowError):
        return ""


def current(m, kind):
    """What Plex has now for an item, as the editor's own field keys: {"values", "locked",
    "thumb", "title", "artist"}. `m` is Plex's metadata for it (plex.Plex.details)."""
    values = {}
    for f in FIELDS[kind]:
        if f["type"] == "tags":
            values[f["key"]] = _tags(m, TAG_LIST[f["tag"]])
        elif f["type"] == "art":
            values[f["key"]] = m.get(f["plex"]) or ""
        elif f["type"] == "stars":
            values[f["key"]] = _stars(m.get("userRating"))
        elif f["type"] == "decimal":
            values[f["key"]] = _num(m.get(f["plex"]))
        elif f["type"] == "added":
            values[f["key"]] = _day(m.get("addedAt"))
        elif f["type"] == "number":
            values[f["key"]] = m.get(f["plex"])
        elif f.get("plex") and f["type"] != "readonly":
            values[f["key"]] = m.get({"artist.title": "parentTitle"}.get(f["plex"], f["plex"])) or ""
    if kind == "song":
        values["album"] = m.get("parentTitle") or ""
        values["albumArtist"] = m.get("grandparentTitle") or ""
        shown = (m.get("title") or "", m.get("originalTitle") or m.get("grandparentTitle") or "")
    elif kind == "album":
        shown = (m.get("title") or "", m.get("parentTitle") or "")
    else:
        shown = (m.get("title") or "", "")
    locked = sorted({f.get("name") for f in m.get("Field") or [] if f.get("locked") and f.get("name")})
    # what an empty box is going by, for the editor to show greyed out in it: a song with no
    # year of its own follows the album's, and the box would otherwise look simply blank
    hints = {}
    if kind == "song" and not values.get("year") and m.get("parentYear"):
        hints["year"] = f"{m['parentYear']} — the album's"
    return {"values": values, "locked": locked, "thumb": m.get("thumb") or "", "hints": hints,
            "title": shown[0], "artist": shown[1], "year": m.get("year") or m.get("parentYear"),
            "addedAt": m.get("addedAt")}


def locks(kind, locked):
    """Which of this kind's editable fields Plex has locked: {field key: True}. (A field Plex
    doesn't report a lock for - an album's artist - is left out.)"""
    out = {}
    for f in FIELDS[kind]:
        if f.get("lockable") is False or f["type"] == "readonly":
            continue
        if plex_name(f) in locked:
            out[f["key"]] = True
    return out


def _text(f, v):
    v = re.sub(r"\s+", " ", str(v or "")).strip() if f["type"] == "text" else str(v or "").strip()
    limit = MAX_SUMMARY if f["type"] == "textarea" else MAX_TEXT
    if len(v) > limit:
        raise EditError(f"{f['label']} is too long ({len(v)} characters; {limit} at most)")
    return v


def _number(f, v):
    if v in (None, "", "-"):
        return None
    try:
        n = int(str(v).strip())
    except ValueError:
        raise EditError(f"{f['label']} has to be a number") from None
    top = 2100 if f["key"] == "year" else 9999
    low = 1000 if f["key"] == "year" else 0
    if not low <= n <= top:
        raise EditError(f"{f['label']} has to be between {low} and {top}")
    return n


def _decimal(f, v):
    """A critic or audience rating: 0 to 10, to one decimal place, or None to clear it."""
    if v in (None, "", "-"):
        return None
    try:
        n = float(str(v).strip().replace(",", "."))
    except ValueError:
        raise EditError(f"{f['label']} has to be a number") from None
    if not 0 <= n <= 10:
        raise EditError(f"{f['label']} has to be between 0 and 10")
    return _num(round(n, 1))


def _star_value(f, v):
    """Your Rating: 0 to 10 half stars (Plex's own scale: 7 is three and a half stars), or None."""
    if v in (None, "", "-"):
        return None
    try:
        n = int(str(v).strip())
    except ValueError:
        raise EditError(f"{f['label']} has to be a number of half stars, 0 to 10") from None
    if not 0 <= n <= 10:
        raise EditError(f"{f['label']} has to be between 0 and 10 half stars")
    return n


def _whole_date(f, v):
    v = str(v or "").strip()
    if not v:
        return None
    if re.fullmatch(r"\d{4}", v):
        raise EditError(f"{f['label']} needs the whole date, as 2003-03-24 — a year on its own would "
                        f"put it on the 1st of January")
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", v):
        raise EditError(f"{f['label']} has to be a date, as 2003-03-24")
    try:
        datetime.date.fromisoformat(v)
    except ValueError:
        raise EditError(f"There's no such date as {v}") from None
    if not 1000 <= int(v[:4]) <= 2100:
        raise EditError(f"{f['label']} has to be between 1000 and 2100")
    return v


def _date(f, v):
    """A release date as Plex keeps it, yyyy-mm-dd, or None to clear it. A year on its own is
    refused rather than turned into the 1st of January: Plex has whole libraries of albums
    sitting on 1 January because something did exactly that."""
    return _whole_date(f, v)


def _added(f, v):
    """Date Added: a whole date (it can't be cleared - Plex always has one), not in the future."""
    v = _whole_date(f, v)
    if v is None:
        raise EditError(f"{f['label']} can't be empty: Plex always has one")
    if v > datetime.date.today().isoformat():
        raise EditError(f"{f['label']} can't be in the future")
    return v


def added_stamp(day, was):
    """The Plex timestamp for a new Date Added: the same time of day as it had, on that day
    (so moving a whole album's songs keeps them in the order they came in)."""
    old = datetime.datetime.fromtimestamp(int(was)) if was else None
    d = datetime.date.fromisoformat(day)
    t = old.time() if old else datetime.time(12, 0)
    return int(datetime.datetime.combine(d, t).timestamp())


def _tag_list(f, v):
    raw = v if isinstance(v, list) else re.split(r"\s*[,;]\s*", str(v or ""))
    out = []
    for t in raw:
        t = re.sub(r"\s+", " ", str(t or "")).strip()
        if t and len(t) <= MAX_TEXT and t.lower() not in {x.lower() for x in out}:
            out.append(t)
    if len(out) > MAX_TAGS:
        raise EditError(f"{f['label']}: {MAX_TAGS} at most")
    return out


def same_tags(a, b):
    """Two tag lists meaning the same thing. Plex keeps a tag field in its own order (it gave
    ["Nu Metal", "Pop/Rock"] back for ["Pop/Rock", "Nu Metal"]), so order is not a difference,
    and neither is case."""
    return {str(t).lower() for t in (a or [])} == {str(t).lower() for t in (b or [])}


def clean(kind, key, value):
    """One value from the editor, as Plex should have it (a number, trimmed text, a tag list)."""
    f = field(kind, key)
    if f["type"] == "readonly":
        raise EditError(f"{f['label']} can't be changed here. {f.get('note', '')}".strip())
    if f["type"] == "art":
        raise EditError(f"{f['label']} is a picture: send it as the edit's “art”")
    return {"number": _number, "decimal": _decimal, "stars": _star_value, "date": _date, "added": _added,
            "tags": _tag_list}.get(f["type"], _text)(f, value)


def art_bytes(art):
    """An uploaded picture from the editor ({"data": base64, "type": "image/jpeg"}): its bytes
    and content type."""
    ctype = str((art or {}).get("type") or "").split(";")[0].strip().lower()
    if ctype not in ART_TYPES:
        raise EditError("A picture has to be a JPEG, PNG or WebP")
    try:
        data = base64.b64decode(str(art.get("data") or ""), validate=True)
    except (ValueError, TypeError):
        raise EditError("That picture couldn't be read") from None
    if not data:
        raise EditError("That picture is empty")
    if len(data) > MAX_ART:
        raise EditError(f"That picture is too big ({len(data) // (1024 * 1024)} MB; {MAX_ART // (1024 * 1024)} MB at most)")
    return data, ctype


def plan(kind, cur, want, unlock=()):
    """What to send Plex for these changes: (fields, tags, changed, rating), where `changed`
    is [{"key", "label", "from", "to"}] for the editor's own report and `rating` is the new
    star rating (0-10, or -1 to clear it) when it changed, else None. Values are compared with
    what Plex has, so saving a form with nothing altered sends nothing."""
    fields, tags, changed, rating = {}, {}, [], None
    for key, raw in (want or {}).items():
        f = field(kind, key)
        if f["type"] == "art":
            continue                                        # (its own request: see save)
        new, now = clean(kind, key, raw), cur["values"].get(key)
        if f["type"] == "tags":
            if same_tags(new, now):
                continue
            have = now or []
            tags[f["tag"]] = {"add": [t for t in new if t.lower() not in {x.lower() for x in have}],
                              "remove": [t for t in have if t.lower() not in {x.lower() for x in new}],
                              "locked": True}
        else:
            if new == now or (new in (None, "") and now in (None, "")):
                continue
            if f["type"] == "stars":
                rating = -1 if new is None else new         # (its own request, as the stars everywhere else)
            else:
                value = added_stamp(new, cur.get("addedAt")) if f["type"] == "added" else new
                fields[f["plex"]] = {"value": value, **({} if f.get("lockable") is False else {"locked": True})}
        changed.append({"key": key, "label": f["label"], "from": now, "to": new})
    for key in unlock or ():
        f = field(kind, key)
        if f.get("lockable") is False or f["type"] == "readonly":
            raise EditError(f"{f['label']} has no lock to take off")
        (tags if f["type"] == "tags" else fields).setdefault(plex_name(f), {})["locked"] = False
    return fields, tags, changed, rating


def _arts(kind, art, arts):
    """The pictures a save brings, as [(field, picture)]: `arts` is {field key: picture}, and
    `art` on its own (as the whole-album fix sends it) is the kind's first picture field."""
    if art is not None and not isinstance(art, dict):
        raise EditError("That picture wasn't understood")
    if arts is not None and not isinstance(arts, dict):
        raise EditError("Those pictures weren't understood")
    out = []
    if art:
        if not art_fields(kind):
            raise EditError(f"A {kind} has no picture to change")
        out.append((art_fields(kind)[0], art))
    for key, pic in (arts or {}).items():
        if not pic:
            continue
        f = field(kind, key)
        if f["type"] != "art" or not isinstance(pic, dict):
            raise EditError(f"{f['label']} isn't a picture")
        if any(x[0]["key"] == key for x in out):
            raise EditError(f"Two pictures were sent for {f['label']}")
        out.append((f, pic))
    for f, pic in out:                                      # (all checked before anything is sent)
        if pic.get("url"):
            if not image_ok(str(pic["url"])):
                raise EditError("Pictures can only come from the information providers' own image addresses")
        else:
            art_bytes(pic)
    return out


def _undo(px, section, kind, rating_key, m, cur, fields, tags, fields_went_in, old_rating):
    """Put back what part of a failed save had already changed: the fields and tags as they
    were (values and locks alike), and the star rating (`old_rating` False: it wasn't changed).
    True when that went in, else what went wrong."""
    was_locked = set(cur["locked"])
    back_f, back_t = {}, {}
    if fields_went_in:
        for name, f in fields.items():
            b = {}
            if "value" in f and name != "artist.id":
                b["value"] = m.get({"artist.title": "parentTitle"}.get(name, name))
                if b["value"] == "":
                    b["value"] = None
            if "locked" in f:
                b["locked"] = name in was_locked
            if b:
                back_f[name] = b
        for name, t in tags.items():
            back_t[name] = {"add": list(t.get("remove") or []), "remove": list(t.get("add") or []),
                            "locked": name in was_locked}
    try:
        if back_f or back_t:
            px.edit_item(section, PLEX_KIND[kind], rating_key, back_f, back_t)
        if old_rating is not False:
            px.rate(rating_key, -1 if old_rating is None else old_rating)
    except Exception as e:                                  # noqa: BLE001  (said to the owner, not hidden)
        return str(e) or type(e).__name__
    return True


def save(px, rating_key, want=None, art=None, unlock=(), log=None, arts=None):
    """Make these changes to one item in Plex, then read it back and say what went in.

    `px` is the owner's Plex. `want` is {field key: value} (only the fields to change; ones
    that already match are skipped). `art` is {"url": ...} for a picture Plex fetches itself,
    or {"data": base64, "type": ...} for one uploaded from the owner's device, for the kind's
    cover or picture; `arts` is {field key: picture} for any of its pictures (an album's cover
    and background). `unlock` is field keys whose locks come off.

    Everything is checked before anything is sent, so a bad value, picture or field changes
    nothing at all. The fields go in Plex's one edit request; a picture or a star rating is a
    request of its own, made after it.

    Returns {"kind", "ratingKey", "changed", "notApplied", "values", "locked", "thumb"}:
    `notApplied` is every change Plex didn't take (an album artist it wouldn't move, say),
    with what it has instead.
    """
    if art is not None and not isinstance(art, dict):       # (before Plex is asked anything)
        raise EditError("That picture wasn't understood")
    if arts is not None and not isinstance(arts, dict):
        raise EditError("Those pictures weren't understood")
    m, _ = px.details(rating_key)
    kind = kind_of(m.get("type"))
    section = m.get("librarySectionID")
    if section in (None, ""):
        raise EditError("Plex doesn't say which library that's in, so it can't be edited", 409)
    cur = current(m, kind)
    fields, tags, changed, rating = plan(kind, cur, want, unlock)
    pics = _arts(kind, art, arts)
    # an album's title goes with its artist's id, as python-plexapi's editTitle sends it ("editing
    # album title also requires the artist ratingKey") - unless the artist is being changed too
    if kind == "album" and "title" in fields and "artist.title" not in fields and m.get("parentRatingKey"):
        fields["artist.id"] = {"value": str(m["parentRatingKey"])}
    for f, _pic in pics:
        fields.setdefault(f["plex"], {})["locked"] = True
    # which fields this save asks Plex to lock, as Plex names them (checked after: Plex
    # quietly ignores a lock on a field it has no lock for - an album's year is one, a Plex
    # bug of long standing - and nothing here claims a lock Plex didn't actually apply)
    asked_locks = {name for name, f in fields.items() if f.get("locked")}
    asked_locks |= {name for name, t in tags.items() if t.get("locked")}
    # The fields first (one request: Plex takes all of it or none), then the stars, then the
    # pictures. When a later one fails, the ones before it are put back as they were, so a
    # failed save leaves the item as it found it; only a picture that went in can't be taken
    # back (Plex keeps no "previous" to return to), and the error then says so.
    sent_fields = sent_rating = False
    pics_in = []
    try:
        if fields or tags:
            px.edit_item(section, PLEX_KIND[kind], rating_key, fields, tags)
            sent_fields = True
        if rating is not None:
            px.rate(rating_key, rating)
            sent_rating = True
        for f, pic in pics:
            if pic.get("url"):
                px.poster_from_url(rating_key, pic["url"], f.get("upload", "posters"))
            else:
                px.upload_poster(rating_key, *art_bytes(pic), f.get("upload", "posters"))
            pics_in.append(f["label"])
            changed.append({"key": f["key"], "label": f["label"], "from": None, "to": "a new picture"})
    except Exception as e:
        why = str(e) or type(e).__name__
        if not (sent_fields or sent_rating):
            if pics_in:
                raise EditError(f"Plex took {' and '.join(pics_in)}, then failed ({why}); nothing else was "
                                f"changed.", 502) from None
            raise
        undone = _undo(px, section, kind, rating_key, m, cur, fields, tags, sent_fields,
                       cur["values"].get("rating") if sent_rating else False)
        kept = (f" {' and '.join(pics_in)} did go in, and can't be taken back from here." if pics_in else "")
        if undone is True:
            raise EditError(f"Plex failed part-way through the save ({why}), so what had gone in was put back: "
                            f"nothing was changed.{kept}", 502) from None
        raise EditError(f"Plex failed part-way through the save ({why}), and putting the rest back failed too "
                        f"({undone}). Open Edit Info again to see what Plex has now.{kept}", 502) from None
    if log and changed:
        log(f"Edit Info: {kind} {rating_key} ({cur['title']}) - " + ", ".join(c["label"] for c in changed))
    after_m, _ = px.details(rating_key)
    after = current(after_m, kind)
    not_applied = []
    for c in changed:
        f = field(kind, c["key"])
        if f["type"] == "art":
            continue                                        # (Plex keeps the old address a moment: not worth calling wrong)
        got = after["values"].get(c["key"])
        same = (same_tags(got, c["to"]) if f["type"] == "tags"
                else got == c["to"] or (got in (None, "") and c["to"] in (None, "")))
        if not same:
            not_applied.append({**c, "got": got})
    # locks that didn't take: said plainly, so the editor can warn that Plex's next refresh
    # may still change that field
    by_plex_name = {plex_name(f): f for f in FIELDS[kind] if plex_name(f)}
    not_locked = [{"key": by_plex_name[n]["key"], "label": by_plex_name[n]["label"]}
                  for n in sorted(asked_locks) if n not in after["locked"] and n in by_plex_name]
    return {"kind": kind, "ratingKey": str(rating_key), "changed": changed, "notApplied": not_applied,
            "notLocked": not_locked, "values": after["values"], "locked": locks(kind, after["locked"]),
            "thumb": after["thumb"], "itemTitle": after["title"], "itemArtist": after["artist"]}
