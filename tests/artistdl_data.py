"""The made-up discography tests/check_artistdl.py tries the rules on (a module of its own so a stand-in server can show it)."""


ART = "9000"


def rel(i, title, typ="ALBUM", date="2020-01-01", **k):
    return {"id": str(i), "title": title, "artist": "Stand-In Band", "artistId": k.pop("artistId", ART), "type": typ,
            "date": date, "year": date[:4], "tracks": k.pop("tracks", 10), "explicit": k.pop("explicit", False),
            "atmos": k.pop("atmos", False), "inLibrary": k.pop("inLibrary", None), **k}


DISC = [
    rel(1, "First Light", date="2010-03-01"),
    rel(2, "First Light (Deluxe Edition)", date="2012-03-01", tracks=14),      # (an edition of 1: the one picked)
    rel(3, "First Light", date="2010-03-01", atmos=True),                       # (its Dolby Atmos edition)
    rel(4, "Second Wind", date="2013-05-05"),
    rel(5, "Live at the Stand-In Hall", date="2014-01-01"),
    rel(6, "Second Wind (Live)", date="2014-06-01"),
    rel(7, "MTV Unplugged", date="2015-01-01"),
    rel(8, "In Concert", date="2015-06-01"),
    rel(9, "Live Through This", date="2016-01-01"),                             # (a studio album: starts with "Live")
    rel(10, "Long Live", date="2016-06-01"),                                    # (a studio album: ends with "Live")
    rel(11, "Alive", date="2016-09-01"),                                        # (a studio album: "live" inside a word)
    rel(12, "Acoustic Sessions", date="2017-01-01"),
    rel(13, "Third Time (Acoustic)", typ="EP", date="2017-06-01"),
    rel(14, "Greatest Hits", date="2018-01-01"),
    rel(15, "The Very Best Of Stand-In Band", typ="COMPILATION", date="2018-06-01"),
    rel(16, "Run", typ="SINGLE", date="2019-01-01"),
    rel(17, "Fourth Wall", typ="EP", date="2019-06-01"),
    rel(18, "Guest Spot", artistId="1234", date="2019-07-01"),                  # (they're only a guest on it)
    rel(19, "Have It Already", date="2020-01-01", inLibrary="555"),
    rel(20, "Queued Already", date="2020-02-01"),
    rel(21, "Got Before", date="2020-03-01"),
    rel(22, "Atmos Only Thing", date="2020-04-01", atmos=True),
    rel(23, "Fifth Gear - Live", date="2021-01-01"),
    rel(24, "Rock Show Live!", date="2021-02-01"),
    rel(25, "Live", date="2021-03-01"),
]
