using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace StormAmpPlayer;

/// <summary>
/// A public address for an album's cover, for Discord (Discord.cs) — Discord fetches the picture itself, so it
/// has to be one anybody can reach. The covers in your own library are on your own StormAmp server, which stays
/// private, so the cover is looked up by name instead, in Apple's public music search (no account, no key).
///
/// Songs from Tidal, Spotify and YouTube Music already carry a public cover address, and the page passes that
/// straight through: those never come here.
///
/// What leaves this PC is the artist, album and title of what is playing, and only while Show On Discord is on.
/// Answers are kept in discord-art.json so the same album is looked up once, and ones that come to nothing are
/// remembered too (retried in a week), so a song with no match does not ask every time.
/// </summary>
public class AlbumArt
{
    const string Search = "https://itunes.apple.com/search";
    static readonly TimeSpan RetryMisses = TimeSpan.FromDays(7);
    const int MaxKept = 2000;

    sealed class Hit
    {
        public string? Url { get; set; }
        public long At { get; set; }            // when it was looked up (unix seconds)
        public long Used { get; set; }          // when it was last wanted, so the stale ones go first
    }

    readonly HttpClient _http = new(new SocketsHttpHandler { ConnectTimeout = TimeSpan.FromSeconds(6) })
    { Timeout = TimeSpan.FromSeconds(8) };
    readonly object _lock = new();
    readonly Dictionary<string, Hit> _kept;
    readonly Dictionary<string, Task<string?>> _going = new();
    readonly string _path;
    bool _dirty;

    public AlbumArt()
    {
        _path = Path.Combine(Settings.DataDir, "discord-art.json");
        _kept = Read();
        // (nothing about the person: the name of the program only)
        _http.DefaultRequestHeaders.UserAgent.ParseAdd("StormAmp");
    }

    /// <summary>A cover for this song, or null if none was found. Never throws.</summary>
    public virtual async Task<string?> Find(string? artist, string? album, string? title)
    {
        artist = (artist ?? "").Trim();
        album = (album ?? "").Trim();
        title = (title ?? "").Trim();
        if (artist.Length == 0 && album.Length == 0 && title.Length == 0) return null;

        var key = Key(artist, album, title);
        var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        Task<string?>? going = null;
        lock (_lock)
        {
            if (_kept.TryGetValue(key, out var had))
            {
                // a miss is worth another go in a week, in case it has been added since
                if (had.Url != null || now - had.At < (long)RetryMisses.TotalSeconds)
                {
                    had.Used = now;
                    _dirty = true;
                    return had.Url;
                }
            }
            if (!_going.TryGetValue(key, out going))
            {
                going = Look(artist, album, title, key);
                _going[key] = going;
            }
        }
        try { return await going; }
        catch { return null; }      // (no cover is no disaster: the status just has no picture)
    }

    async Task<string?> Look(string artist, string album, string title, string key)
    {
        string? url = null;
        try
        {
            // The song first. Apple ranks a song by its own name far better than it ranks an album:
            // asked for the album "Poppy / Am I a Girl?" it answers with a Joe record, while asked for
            // the song "Poppy / Fashion After All" it answers with the right one - and a song's answer
            // carries its album's cover anyway. The right album's copy of the song is preferred, then
            // any copy of it, and the album on its own last. Nothing is used unless it really is this
            // song or album (Fits): no cover at all beats somebody else's.
            if (title.Length > 0)
            {
                var term = $"{artist} {title}".Trim();
                if (album.Length > 0) url = await One("song", term, artist, album, title, true);
                url ??= await One("song", term, artist, album, title, false);
            }
            if (url == null && album.Length > 0)
                url = await One("album", $"{artist} {album}".Trim(), artist, album, null, true);
        }
        catch (Exception)
        {
            // offline, Apple down, a timeout: no cover this time, and nothing kept - "no cover" is kept
            // (for a week) only when Apple answered and had none
            lock (_lock) _going.Remove(key);
            return null;
        }

        var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        lock (_lock)
        {
            _kept[key] = new Hit { Url = url, At = now, Used = now };
            _going.Remove(key);
            _dirty = true;
            Trim();
        }
        Save();
        return url;
    }

    /// <summary>The first answer that really is this song (or album). Apple's search always answers
    /// something, so the answers are checked rather than counted on.</summary>
    async Task<string?> One(string entity, string term, string artist, string album, string? title, bool sameAlbum)
    {
        if (term.Length == 0) return null;
        var q = $"{Search}?media=music&entity={entity}&limit=10&term={Uri.EscapeDataString(term)}";
        using var r = await _http.GetAsync(q);
        // (a refusal or an outage isn't "no cover": not kept as one)
        if (!r.IsSuccessStatusCode) throw new HttpRequestException($"Apple answered {(int)r.StatusCode}");
        var body = JsonNode.Parse(await r.Content.ReadAsStringAsync());
        foreach (var got in body?["results"]?.AsArray() ?? new JsonArray())
        {
            if (!Fits(got, artist, album, title, sameAlbum)) continue;
            var art = Text(got, "artworkUrl100");
            if (art.Length == 0) continue;
            // 100px is what the search gives; the same address serves a bigger one, which is what Discord shows
            art = art.Replace("/100x100bb", "/600x600bb");
            if (art.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) return art;
        }
        return null;
    }

    /// <summary>Is this answer the song (or album) that was asked for? The artist has to match, and the
    /// song its name - and with sameAlbum, the album it came from as well.</summary>
    internal static bool Fits(JsonNode? got, string artist, string album, string? title, bool sameAlbum)
    {
        if (artist.Length > 0 && !SameArtist(artist, Text(got, "artistName"))) return false;
        if (title == null) return Close(album, Text(got, "collectionName"));
        if (!Close(title, Text(got, "trackName"))) return false;
        return !sameAlbum || album.Length == 0 || Close(album, Text(got, "collectionName"));
    }

    static string Text(JsonNode? n, string field) =>
        n?[field] is JsonValue v && v.TryGetValue<string>(out var s) ? s : "";

    /// <summary>A name boiled down for comparing: no case, no accents, no punctuation, and "and" for
    /// "&amp;" and "+" (so "Florence + the Machine" is "Florence and the Machine").</summary>
    static string Plain(string s)
    {
        var sb = new StringBuilder(s.Length + 8);
        foreach (var c in s.Normalize(NormalizationForm.FormD))
        {
            if (CharUnicodeInfo.GetUnicodeCategory(c) == UnicodeCategory.NonSpacingMark) continue;
            if (char.IsLetterOrDigit(c)) sb.Append(char.ToLowerInvariant(c));
            else if (c == '&' || c == '+') sb.Append(" and ");
            else sb.Append(' ');
        }
        return string.Join(' ', sb.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries));
    }

    static readonly string[] Guests = { " feat ", " featuring ", " ft " };

    /// <summary>The same artist, give or take a guest on one side. Only "feat." is cut off: "Sleeping
    /// with Sirens" and "Florence and the Machine" are whole names, not an artist and a guest.</summary>
    internal static bool SameArtist(string asked, string got)
    {
        var a = WithoutGuests(asked);
        var b = WithoutGuests(got);
        if (a.Length == 0 || b.Length == 0) return false;
        return a == b || Alongside(a, b) || Alongside(b, a);
    }

    /// <summary>"Poppy" against "Poppy and Grimes": the same artist, with somebody else alongside on
    /// one side. Deliberately not "Sleeping" against "Sleeping with Sirens", which is somebody else
    /// altogether - a name that merely starts the same is not a match.</summary>
    static bool Alongside(string one, string both) =>
        both.StartsWith(one + " and ", StringComparison.Ordinal);

    static string WithoutGuests(string s)
    {
        var p = Plain(s);
        foreach (var g in Guests)
        {
            var at = p.IndexOf(g, StringComparison.Ordinal);
            if (at > 0) p = p[..at];
        }
        return p.Trim();
    }

    /// <summary>The same name, give or take a tail Apple adds: "(Deluxe Version)", "- Single",
    /// "(2020 Remaster)".</summary>
    internal static bool Close(string asked, string got)
    {
        var a = Plain(asked);
        var b = Plain(got);
        if (a.Length == 0 || b.Length == 0) return false;
        if (a == b) return true;
        return a.Length >= 3 && (b.StartsWith(a + " ", StringComparison.Ordinal)
                              || a.StartsWith(b + " ", StringComparison.Ordinal));
    }

    // (the 2: answers found before the matching was fixed aren't reused - some of them are the wrong cover)
    static string Key(string artist, string album, string title) =>
        (album.Length > 0 ? $"a2\u0000{artist}\u0000{album}" : $"s2\u0000{artist}\u0000{title}").ToLowerInvariant();

    /// <summary>Called inside the lock: the least recently wanted go when there are too many.</summary>
    void Trim()
    {
        if (_kept.Count <= MaxKept) return;
        foreach (var k in _kept.OrderBy(e => e.Value.Used).Take(_kept.Count - MaxKept * 3 / 4).Select(e => e.Key).ToList())
            _kept.Remove(k);
    }

    Dictionary<string, Hit> Read()
    {
        try
        {
            if (File.Exists(_path))
                // ...only the ones found since the matching was fixed (Key): the older ones are dropped
                return (JsonSerializer.Deserialize<Dictionary<string, Hit>>(File.ReadAllText(_path)) ?? new())
                    .Where(e => e.Key.StartsWith("a2\u0000", StringComparison.Ordinal)
                             || e.Key.StartsWith("s2\u0000", StringComparison.Ordinal))
                    .ToDictionary(e => e.Key, e => e.Value);
        }
        catch { /* (a file that cannot be read starts again: they are only covers) */ }
        return new();
    }

    void Save()
    {
        try
        {
            Dictionary<string, Hit> copy;
            lock (_lock)
            {
                if (!_dirty) return;
                _dirty = false;
                copy = new Dictionary<string, Hit>(_kept);
            }
            var tmp = _path + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(copy));
            File.Move(tmp, _path, true);
        }
        catch { /* (not worth troubling anyone over) */ }
    }
}
