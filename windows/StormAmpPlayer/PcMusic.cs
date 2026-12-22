using System.Collections.Concurrent;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace StormAmpPlayer;

/// <summary>
/// Music on this PC (a port of the Android app's LocalMusic.kt): the songs in the folders the person has chosen
/// (Settings, or Library › On This PC › Choose Music Folder), never the whole PC, and the .m3u/.m3u8 playlists
/// in them. Kept on the PC, always: nothing here (names, paths, tags, what's played) goes to the StormAmp server.
/// The page asks through the bridge (localCall, answered by ppeLocalDone), plays a song from /__pc/l/&lt;id&gt;
/// (MainForm serves it from the file), and local.js's guard stops any request that carries one.
///
/// A song is a queue track like the library's, with ratingKey "lcl_&lt;id&gt;" (its path's hash), "local": true and
/// "uri" (its /__pc/l/ link). The tags are read with TagLib once and kept (pc-music.json), read again only for
/// a file that's changed.
/// </summary>
public sealed class PcMusic
{
    public const string PREFIX = "lcl_";
    static readonly string[] EXTS = [".mp3", ".flac", ".m4a", ".aac", ".ogg", ".oga", ".opus", ".wav", ".webm"];

    readonly Settings _set;
    public PcPlaylists Playlists { get; }
    public PcMusic(Settings set) { _set = set; Playlists = new PcPlaylists(this); }

    public sealed class Song
    {
        public long Id { get; set; }
        public string Path { get; set; } = "";
        public long Size { get; set; }
        public long Mtime { get; set; }
        public string Title { get; set; } = "";
        public string Artist { get; set; } = "";
        public string AlbumArtist { get; set; } = "";
        public string Album { get; set; } = "";
        public long AlbumId { get; set; }
        public long DurationMs { get; set; }
        public int Track { get; set; }
        public int Disc { get; set; }
        public int Year { get; set; }
        public bool Pic { get; set; }   // (a picture in the file)
        public string Who => AlbumArtist.Length > 0 ? AlbumArtist : Artist;
    }

    // ------------------------------------------------------------------ the songs
    volatile List<Song>? _songs;
    volatile Dictionary<long, Song> _byId = new();
    DateTime _scannedAt;
    readonly object _scanLock = new();
    static string CachePath => System.IO.Path.Combine(Settings.DataDir, "pc-music.json");

    public bool Granted => _set.MusicFolders.Any(Directory.Exists);

    /// <summary>The songs in the chosen folders: looked at again after 5 minutes (in the background, the list
    /// before used meanwhile), or now if <paramref name="fresh"/>.</summary>
    public List<Song> Songs(bool fresh = false)
    {
        if (!Granted) return [];
        lock (_scanLock)
        {
            var have = _songs;
            if (have == null) { have = LoadCache(); if (have != null) { Keep(have); _scannedAt = DateTime.MinValue; } }
            if (_stale) { fresh = true; _stale = false; }
            if (have != null && !fresh)
            {
                if (DateTime.UtcNow - _scannedAt > TimeSpan.FromMinutes(5) && !_bgScan)
                {
                    _bgScan = true; _scannedAt = DateTime.UtcNow;
                    ThreadPool.QueueUserWorkItem(_ => { try { lock (_scanLock) Keep(Scan(_songs)); } catch { } finally { _bgScan = false; } });
                }
                return have;
            }
            var got = Scan(have);
            Keep(got);
            return got;
        }
    }
    volatile bool _bgScan, _stale;

    void Keep(List<Song> got)
    {
        var by = new Dictionary<long, Song>();
        foreach (var s in got) by[s.Id] = s;
        _byId = by; _songs = got; _scannedAt = DateTime.UtcNow;
        SaveCache(got);
    }
    public Song? SongById(long id) { Songs(); return _byId.GetValueOrDefault(id); }
    /// <summary>The file for /__pc/l/&lt;id&gt;: only a song found in a chosen folder.</summary>
    public string? FileFor(long id)
    {
        var s = _byId.GetValueOrDefault(id) ?? SongById(id);
        return s != null && File.Exists(s.Path) ? s.Path : null;
    }

    List<Song>? LoadCache()
    {
        try { return JsonSerializer.Deserialize<List<Song>>(File.ReadAllText(CachePath)); } catch { return null; }
    }
    void SaveCache(List<Song> l)
    {
        try { var tmp = CachePath + ".tmp"; File.WriteAllText(tmp, JsonSerializer.Serialize(l)); File.Move(tmp, CachePath, true); } catch { }
    }

    /// <summary>A path's id: its hash, below 2^53 (a number the page keeps exactly).</summary>
    public static long IdOf(string s)
    {
        var h = SHA1.HashData(Encoding.UTF8.GetBytes(s.ToLowerInvariant()));
        return (long)(BitConverter.ToUInt64(h, 0) & ((1UL << 53) - 1));
    }

    static readonly Regex DiscDir = new(@"^(cd|dis[ck])\s*\d+$", RegexOptions.IgnoreCase);

    List<Song> Scan(List<Song>? before)
    {
        var old = new Dictionary<string, Song>(StringComparer.OrdinalIgnoreCase);
        foreach (var s in before ?? []) old[s.Path] = s;
        var outp = new List<Song>(); var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var plFiles = new List<string>();
        foreach (var root in _set.MusicFolders.ToList())
        {
            if (!Directory.Exists(root)) continue;
            foreach (var f in Walk(root))
            {
                var ext = System.IO.Path.GetExtension(f).ToLowerInvariant();
                if (ext is ".m3u" or ".m3u8") { plFiles.Add(f); continue; }
                if (!EXTS.Contains(ext) || !seen.Add(f)) continue;
                FileInfo fi; try { fi = new FileInfo(f); } catch { continue; }
                long mt = fi.LastWriteTimeUtc.Ticks;
                if (old.TryGetValue(f, out var was) && was.Size == fi.Length && was.Mtime == mt) { outp.Add(was); continue; }
                outp.Add(Read(f, fi.Length, mt));
            }
        }
        _plFiles = plFiles;
        return outp;
    }
    volatile List<string> _plFiles = [];

    /// <summary>Every file under a folder (hidden folders left out), quietly past the ones that can't be read.</summary>
    static IEnumerable<string> Walk(string root)
    {
        var opts = new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true, AttributesToSkip = FileAttributes.Hidden | FileAttributes.System };
        IEnumerable<string> all;
        try { all = Directory.EnumerateFiles(root, "*", opts); } catch { yield break; }
        using var e = all.GetEnumerator();
        while (true)
        {
            string f;
            try { if (!e.MoveNext()) yield break; f = e.Current; } catch { yield break; }
            yield return f;
        }
    }

    static Song Read(string f, long size, long mtime)
    {
        var s = new Song { Path = f, Size = size, Mtime = mtime, Id = IdOf(f) };
        try
        {
            using var tf = TagLib.File.Create(f);
            var t = tf.Tag;
            s.Title = (t.Title ?? "").Trim();
            s.Artist = (t.JoinedPerformers ?? "").Trim();
            s.AlbumArtist = (t.JoinedAlbumArtists ?? "").Trim();
            s.Album = (t.Album ?? "").Trim();
            s.Track = (int)t.Track; s.Disc = (int)t.Disc; s.Year = (int)t.Year;
            s.DurationMs = (long)tf.Properties.Duration.TotalMilliseconds;
            s.Pic = t.Pictures?.Length > 0;
        }
        catch { /* (no tags it can read: named by its file) */ }
        if (s.Title.Length == 0) s.Title = System.IO.Path.GetFileNameWithoutExtension(f);
        // an album: its name and the folder it's in (a "CD 2" folder counted as its parent)
        var dir = System.IO.Path.GetDirectoryName(f) ?? "";
        if (DiscDir.IsMatch(System.IO.Path.GetFileName(dir))) dir = System.IO.Path.GetDirectoryName(dir) ?? dir;
        s.AlbumId = IdOf((s.Album.Length > 0 ? s.Album : "~") + "\n" + dir);
        return s;
    }

    // ------------------------------------------------------------------ as the page has them
    public static string Url(long id) => "/__pc/l/" + id;
    static string Key(string name) => name.Length == 0 ? "~" : name.ToLowerInvariant();
    static string Fold(string s) => TextFold.Fold(s);   // (the Library search's spelling rules: TextFold.cs)
    static string SortName(string s) => s.StartsWith("The ") || s.StartsWith("the ") ? s[4..] : s;
    static readonly StringComparer CI = StringComparer.OrdinalIgnoreCase;
    static int InAlbum(Song a, Song b)
    {
        int c = a.Disc.CompareTo(b.Disc); if (c != 0) return c;
        c = a.Track.CompareTo(b.Track); if (c != 0) return c;
        return string.Compare(a.Title, b.Title, StringComparison.OrdinalIgnoreCase);
    }

    public static JsonObject Json(Song s) => new()
    {
        ["ratingKey"] = PREFIX + s.Id, ["local"] = true, ["uri"] = Url(s.Id),
        ["title"] = s.Title, ["artist"] = s.Artist.Length > 0 ? s.Artist : "Unknown Artist", ["album"] = s.Album,
        ["lalbum"] = s.AlbumId.ToString(), ["lartist"] = Key(s.Who), ["lart"] = s.Id.ToString(),
        ["duration"] = s.DurationMs, ["track"] = s.Track, ["disc"] = s.Disc, ["year"] = s.Year,
    };

    static JsonObject AlbumJson(long id, List<Song> list)
    {
        var first = list.OrderBy(x => x, Comparer<Song>.Create(InAlbum)).First();
        var artists = list.Select(x => x.Who).Distinct().Count();
        return new JsonObject
        {
            ["key"] = id.ToString(), ["title"] = first.Album.Length > 0 ? first.Album : "Unknown Album",
            ["artist"] = artists > 1 ? "Various Artists" : first.Who.Length > 0 ? first.Who : "Unknown Artist",
            ["lartist"] = Key(first.Who), ["year"] = list.Max(x => x.Year), ["tracks"] = list.Count,
            ["duration"] = list.Sum(x => x.DurationMs), ["lart"] = first.Id.ToString(),
        };
    }
    static JsonObject ArtistJson(List<Song> l) => new()
    {
        ["key"] = Key(l[0].Who), ["name"] = l[0].Who.Length > 0 ? l[0].Who : "Unknown Artist",
        ["albums"] = l.Select(x => x.AlbumId).Distinct().Count(), ["tracks"] = l.Count, ["lart"] = l[0].Id.ToString(),
    };
    static JsonArray Arr(IEnumerable<JsonNode?> xs) => new(xs.ToArray());

    JsonArray ArtistsJson() => Arr(Songs().GroupBy(s => Key(s.Who)).Select(g => g.ToList())
        .OrderBy(l => SortName(l[0].Who), CI).Select(ArtistJson));
    static JsonArray AlbumsJson(IEnumerable<Song> list) => Arr(list.GroupBy(s => s.AlbumId).Select(g => AlbumJson(g.Key, g.ToList()))
        .OrderBy(a => SortName((string)a["title"]!), CI));

    JsonObject ArtistPage(string k)
    {
        var all = Songs();
        var own = all.Where(s => Key(s.Who) == k).ToList();
        var also = all.Where(s => Key(s.Who) != k && Key(s.Artist) == k).ToList();
        var name = own.FirstOrDefault()?.Who ?? also.FirstOrDefault()?.Artist ?? "";
        return new JsonObject
        {
            ["key"] = k, ["name"] = name.Length > 0 ? name : "Unknown Artist", ["albums"] = AlbumsJson(own),
            ["tracks"] = Arr(own.Concat(also).OrderBy(s => s.Title, CI).Select(Json)),
        };
    }
    JsonObject AlbumPage(string k)
    {
        long.TryParse(k, out var id);
        var list = Songs().Where(s => s.AlbumId == id).ToList();
        list.Sort(InAlbum);
        if (list.Count == 0) return new JsonObject { ["error"] = "That album isn't on this PC any more" };
        return new JsonObject { ["album"] = AlbumJson(id, list), ["tracks"] = Arr(list.Select(Json)) };
    }

    /// <summary>Library search's PC part: artists, albums and songs whose names have every word.</summary>
    JsonObject Search(string q, int n)
    {
        var words = TextFold.Words(q);
        if (words.Length == 0 || !Granted)
            return new JsonObject { ["artists"] = new JsonArray(), ["albums"] = new JsonArray(), ["tracks"] = new JsonArray(), ["totals"] = new JsonArray(0, 0, 0) };
        var all = Songs();
        bool Has(params string[] t) { var h = TextFold.Hay(t); return words.All(w => TextFold.WordIn(h, w)); }
        var artists = all.GroupBy(s => Key(s.Who)).Select(g => g.ToList()).Where(l => Has(l[0].Who))
            .OrderBy(l => !Fold(l[0].Who).StartsWith(words[0])).ThenBy(l => l[0].Who, CI).ToList();
        var albums = all.GroupBy(s => s.AlbumId).Select(g => g.ToList()).Where(l => Has(l[0].Album, l[0].Who))
            .Select(l => AlbumJson(l[0].AlbumId, l))
            .OrderBy(a => !Fold((string)a["title"]!).StartsWith(words[0])).ThenBy(a => (string)a["title"]!, CI).ToList();
        var tracks = all.Where(s => Has(s.Title, s.Artist, s.Album, s.AlbumArtist))
            .OrderBy(s => !Fold(s.Title).StartsWith(words[0])).ThenBy(s => s.Title, CI).ToList();
        return new JsonObject
        {
            ["artists"] = Arr(artists.Take(10).Select(ArtistJson)), ["albums"] = Arr(albums.Take(20)),
            ["tracks"] = Arr(tracks.Take(n).Select(Json)), ["totals"] = new JsonArray(artists.Count, albums.Count, tracks.Count),
        };
    }

    // ------------------------------------------------------------------ playlists (.m3u, .m3u8) in the chosen folders
    sealed record Pl(string Id, string Title, string Where, string Path);
    readonly ConcurrentDictionary<string, Pl> _known = new();

    List<Pl> PlaylistFiles()
    {
        Songs();
        var list = _plFiles.Select(f => new Pl("f" + IdOf(f).ToString("x"), System.IO.Path.GetFileNameWithoutExtension(f),
            ShortWhere(System.IO.Path.GetDirectoryName(f) ?? ""), f)).OrderBy(p => p.Title, CI).ToList();
        foreach (var p in list) _known[p.Id] = p;
        return list;
    }
    string ShortWhere(string dir)
    {
        foreach (var r in _set.MusicFolders)
            if (dir.StartsWith(r, StringComparison.OrdinalIgnoreCase))
            {
                var rest = dir[r.Length..].TrimStart('\\', '/');
                var name = System.IO.Path.GetFileName(r.TrimEnd('\\', '/'));
                if (name.Length == 0) name = r;
                return rest.Length > 0 ? name + "\\" + rest : name;
            }
        return dir;
    }

    /// <summary>Text from a playlist's bytes: UTF-8 (an .m3u8, or an .m3u that is), else UTF-16 by its mark, else Windows' Latin.</summary>
    static string Decode(byte[] b)
    {
        if (b.Length >= 2 && ((b[0] == 0xFF && b[1] == 0xFE) || (b[0] == 0xFE && b[1] == 0xFF)))
            return (b[0] == 0xFF ? Encoding.Unicode : Encoding.BigEndianUnicode).GetString(b, 2, b.Length - 2);
        int off = b.Length >= 3 && b[0] == 0xEF && b[1] == 0xBB && b[2] == 0xBF ? 3 : 0;
        try { return new UTF8Encoding(false, true).GetString(b, off, b.Length - off); }
        catch (DecoderFallbackException) { return Encoding.Latin1.GetString(b, off, b.Length - off); }
    }

    /// <summary>"a/./b/../c" → "a/c" (a ".." past the start is dropped), with "/" between.</summary>
    static string Tidy(string p)
    {
        var parts = new List<string>();
        foreach (var s in p.Replace('\\', '/').Split('/'))
        {
            if (s is "" or ".") continue;
            if (s == "..") { if (parts.Count > 0) parts.RemoveAt(parts.Count - 1); } else parts.Add(s);
        }
        return string.Join("/", parts);
    }
    static string Norm(string path) => Tidy(path).ToLowerInvariant();

    sealed class Index
    {
        public readonly Dictionary<string, Song> ByPath = new();
        public readonly Dictionary<string, List<Song>> ByName = new();
        public readonly Dictionary<string, List<Song>> ByTags = new();
        public static string Tags(string artist, string title) => artist.Trim().ToLowerInvariant() + "\0" + title.Trim().ToLowerInvariant();
        public Index(List<Song> all)
        {
            foreach (var s in all)
            {
                var p = Norm(s.Path);
                ByPath[p] = s;
                Add(ByName, p[(p.LastIndexOf('/') + 1)..], s);
                Add(ByTags, Tags(s.Artist, s.Title), s);
                if (s.AlbumArtist.Length > 0) Add(ByTags, Tags(s.AlbumArtist, s.Title), s);
            }
        }
        static void Add(Dictionary<string, List<Song>> d, string k, Song s) { if (!d.TryGetValue(k, out var l)) d[k] = l = []; l.Add(s); }
    }

    /// <summary>A kept song found again (PcPlaylists): by its id if it's still the same file, else by its path, else by its artist and title if just one song has them.</summary>
    public sealed class Finder
    {
        readonly Dictionary<long, Song> _byId; readonly Index _idx;
        internal Finder(Dictionary<long, Song> byId, List<Song> all) { _byId = byId; _idx = new Index(all); }
        public Song? Find(long id, string path, string artist, string albumArtist, string title)
        {
            if (_byId.TryGetValue(id, out var s) && (path.Length == 0 || s.Path.Equals(path, StringComparison.OrdinalIgnoreCase))) return s;
            if (path.Length > 0 && _idx.ByPath.TryGetValue(Norm(path), out s)) return s;
            foreach (var who in new[] { artist, albumArtist }.Where(x => x.Length > 0).Distinct())
            {
                var l = _idx.ByTags.GetValueOrDefault(Index.Tags(who, title))?.DistinctBy(x => x.Id).ToList();
                if (l?.Count == 1) return l[0];
            }
            return null;
        }
    }
    public Finder MakeFinder() { var all = Songs(); return new Finder(_byId, all); }

    /// <summary>A playlist's entries, read now (nothing kept): each the PC's song it names, or missing.</summary>
    JsonObject PlaylistJson(string id)
    {
        var pl = _known.GetValueOrDefault(id) ?? PlaylistFiles().FirstOrDefault(p => p.Id == id);
        if (pl == null) return new JsonObject { ["error"] = "That playlist isn't on this PC any more" };
        byte[] bytes;
        try
        {
            using var fs = File.OpenRead(pl.Path);
            var len = (int)Math.Min(fs.Length, 8_000_000);
            bytes = new byte[len]; fs.ReadExactly(bytes, 0, len);
        }
        catch (Exception e) { return new JsonObject { ["error"] = $"Couldn't read “{pl.Title}”: {e.Message}" }; }
        var idx = new Index(Songs());
        var baseDir = System.IO.Path.GetDirectoryName(pl.Path) ?? "";
        var items = new JsonArray();
        (long secs, string text)? hint = null;
        int found = 0, missing = 0, n = 0;
        foreach (var raw in Decode(bytes).Split('\n'))
        {
            var line = raw.Trim();
            if (line.Length == 0) continue;
            if (line.StartsWith('#'))
            {
                if (line.StartsWith("#EXTINF:", StringComparison.OrdinalIgnoreCase))
                {
                    var rest = line[8..]; var comma = rest.IndexOf(',');
                    var head = (comma >= 0 ? rest[..comma] : rest).Trim().Split(' ')[0];
                    hint = (double.TryParse(head, NumberStyles.Float, CultureInfo.InvariantCulture, out var d) ? (long)d : -1,
                        comma >= 0 ? rest[(comma + 1)..].Trim() : "");
                }
                continue;
            }
            var (how, t) = Resolve(line, baseDir, idx, hint);
            var o = new JsonObject { ["n"] = ++n, ["entry"] = line };
            if (hint is { text.Length: > 0 } h) o["label"] = h.text;
            if (t != null) { o["track"] = t; o["how"] = how; found++; } else missing++;
            items.Add(o);
            hint = null;
        }
        return new JsonObject { ["id"] = pl.Id, ["title"] = pl.Title, ["where"] = pl.Where, ["items"] = items, ["found"] = found, ["missing"] = missing };
    }

    static (string?, JsonObject?) Resolve(string entry, string baseDir, Index idx, (long secs, string text)? hint)
    {
        var e = entry;
        if (e.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || e.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) return (null, null);
        if (e.StartsWith("file:", StringComparison.OrdinalIgnoreCase))
        {
            try { e = new Uri(e).LocalPath; } catch { e = Uri.UnescapeDataString(e[5..].TrimStart('/')); }
        }
        // 1. the path itself: absolute (C:\…, \\server\…), or from the playlist's folder
        string full;
        try { full = System.IO.Path.IsPathFullyQualified(e) ? e : System.IO.Path.Combine(baseDir, e); } catch { full = e; }
        if (idx.ByPath.TryGetValue(Norm(full), out var s)) return ("path", Json(s));
        // 2. by its last folders and file name, the closest one (e.g. a playlist made on another PC)
        var parts = Norm(e).Split('/').Where(x => x.Length > 0 && !Regex.IsMatch(x, "^[a-z]:$")).ToArray();
        if (parts.Length == 0) return (null, null);
        var cands = idx.ByName.GetValueOrDefault(parts[^1]);
        if (cands is { Count: > 0 })
        {
            int Same(Song c)
            {
                var sp = Norm(c.Path).Split('/'); int k = 0;
                while (k < parts.Length && k < sp.Length && parts[parts.Length - 1 - k] == sp[sp.Length - 1 - k]) k++;
                return k;
            }
            var scored = cands.Select(c => (c, Same(c))).OrderByDescending(x => x.Item2).ToList();
            if (scored.Count == 1 || scored[0].Item2 > scored[1].Item2) return ("near", Json(scored[0].c));
        }
        // 3. by the #EXTINF's "Artist - Title", if just one song has those
        if (hint is { } h && h.text.Contains(" - "))
        {
            var i = h.text.IndexOf(" - ");
            var l = idx.ByTags.GetValueOrDefault(Index.Tags(h.text[..i], h.text[(i + 3)..]))?.DistinctBy(x => x.Id).ToList();
            if (l?.Count == 1) return ("tags", Json(l[0]));
        }
        return (null, null);
    }

    // ------------------------------------------------------------------ covers
    readonly ConcurrentDictionary<string, bool> _noArt = new();
    static readonly string[] FOLDER_ART = ["cover.jpg", "folder.jpg", "front.jpg", "cover.png", "folder.png", "albumart.jpg"];

    /// <summary>A song's cover as a JPEG kept in StormAmp Player's own folder (the picture in the file, else
    /// the album folder's cover.jpg/folder.jpg), or null.</summary>
    byte[]? Art(long id, int size)
    {
        var dir = System.IO.Path.Combine(Settings.DataDir, "art"); Directory.CreateDirectory(dir);
        var s = _byId.GetValueOrDefault(id); if (s == null) return null;
        var name = $"lm_{id}_{size}_{s.Mtime % 1000000}.jpg";
        var f = System.IO.Path.Combine(dir, name);
        try { if (File.Exists(f)) return File.ReadAllBytes(f); } catch { }
        if (_noArt.ContainsKey(name)) return null;
        byte[]? pic = null;
        if (s.Pic) try { using var tf = TagLib.File.Create(s.Path); pic = tf.Tag.Pictures.FirstOrDefault(p => p.Type == TagLib.PictureType.FrontCover)?.Data.Data ?? tf.Tag.Pictures.FirstOrDefault()?.Data.Data; } catch { }
        if (pic == null)
        {
            var d = System.IO.Path.GetDirectoryName(s.Path) ?? "";
            foreach (var n in FOLDER_ART)
            {
                var p = System.IO.Path.Combine(d, n);
                try { if (File.Exists(p)) { pic = File.ReadAllBytes(p); break; } } catch { }
            }
        }
        var jpg = pic == null ? null : Shrink(pic, size);
        if (jpg == null) { _noArt[name] = true; return null; }
        try { File.WriteAllBytes(f + ".tmp", jpg); File.Move(f + ".tmp", f, true); } catch { }
        return jpg;
    }
    static byte[]? Shrink(byte[] pic, int size)
    {
        try
        {
            using var ms = new MemoryStream(pic);
            using var img = Image.FromStream(ms);
            double k = Math.Min(1.0, (double)size / Math.Max(img.Width, img.Height));
            int w = Math.Max(1, (int)(img.Width * k)), h = Math.Max(1, (int)(img.Height * k));
            using var bmp = new Bitmap(w, h);
            using (var g = Graphics.FromImage(bmp)) { g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.DrawImage(img, 0, 0, w, h); }
            using var outp = new MemoryStream();
            var enc = ImageCodecInfo.GetImageEncoders().First(c => c.FormatID == ImageFormat.Jpeg.Guid);
            var ps = new EncoderParameters(1); ps.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 85L);
            bmp.Save(outp, enc, ps);
            return outp.ToArray();
        }
        catch { return null; }
    }
    /// <summary>A song's cover for the player bar (Bridge.localArt): a data: address, or "".</summary>
    public string ArtUrl(string id, int size)
    {
        var b = long.TryParse(id, out var n) ? Art(n, Math.Clamp(size, 48, 480)) : null;
        return b != null ? "data:image/jpeg;base64," + Convert.ToBase64String(b) : "";
    }
    JsonObject ArtJson(JsonObject a)
    {
        int size = Math.Clamp((int?)a["size"] ?? 120, 48, 480);
        var o = new JsonObject();
        foreach (var x in (a["ids"] as JsonArray ?? []).Take(200))
        {
            var id = x?.ToString() ?? "";
            var b = long.TryParse(id, out var n) ? Art(n, size) : null;
            o[id] = b != null ? "data:image/jpeg;base64," + Convert.ToBase64String(b) : "";
        }
        return o;
    }

    // ------------------------------------------------------------------ the page's questions
    public JsonArray FoldersJson() => Arr(_set.MusicFolders.Select(f => (JsonNode)new JsonObject { ["uri"] = f, ["name"] = f }));

    public void AddFolder(string path)
    {
        path = System.IO.Path.GetFullPath(path);
        if (!_set.MusicFolders.Contains(path, StringComparer.OrdinalIgnoreCase)) { _set.MusicFolders.Add(path); _set.Save(); }
    }
    public void RemoveFolder(string path)
    {
        _set.MusicFolders.RemoveAll(f => f.Equals(path, StringComparison.OrdinalIgnoreCase)); _set.Save();
    }

    readonly BlockingCollection<Action> _work = new();
    Thread? _thread;
    /// <summary>What the page asked (Bridge.localCall), answered on <paramref name="done"/> with JSON, off the window's thread, one at a time.</summary>
    public void Call(string fn, string arg, Action<string> done)
    {
        if (_thread == null) { _thread = new Thread(() => { foreach (var w in _work.GetConsumingEnumerable()) w(); }) { IsBackground = true, Name = "pcmusic" }; _thread.Start(); }
        _work.Add(() => done(Answer(fn, arg)));
    }
    /// <summary>Run on the same thread as the page's questions (so a playlist isn't read while it's changed).</summary>
    public void OnThread(Action a) { if (_thread == null) Call("status", "{}", _ => { }); _work.Add(a); }

    string Answer(string fn, string arg)
    {
        try
        {
            JsonObject a; try { a = JsonNode.Parse(arg) as JsonObject ?? new(); } catch { a = new(); }
            JsonNode r;
            if (fn.StartsWith("pl.")) r = Playlists.Call(fn, a);
            else if (fn != "status" && !Granted) r = new JsonObject { ["error"] = "denied" };
            else r = fn switch
            {
                "status" => new JsonObject
                {
                    ["granted"] = Granted, ["asked"] = Granted, ["search"] = _set.LocalSearch, ["folders"] = FoldersJson(),
                    ["count"] = Granted ? Songs().Count : 0, ["pc"] = true,
                },
                "rescan" => new JsonObject { ["count"] = Songs(fresh: true).Count },
                "artists" => ArtistsJson(),
                "artist" => ArtistPage((string?)a["key"] ?? ""),
                "albums" => AlbumsJson(Songs()),
                "album" => AlbumPage((string?)a["key"] ?? ""),
                "tracks" => Arr(Songs().OrderBy(s => s.Title, CI).Select(Json)),
                "search" => Search((string?)a["q"] ?? "", (int?)a["n"] ?? 50),
                "playlists" => Arr(PlaylistFiles().Select(p => (JsonNode)new JsonObject { ["id"] = p.Id, ["title"] = p.Title, ["where"] = p.Where })),
                "playlist" => PlaylistJson((string?)a["id"] ?? ""),
                "art" => ArtJson(a),
                "removeFolder" => Do(() => { RemoveFolder((string?)a["uri"] ?? ""); _stale = true; }),
                _ => new JsonObject { ["error"] = "unknown: " + fn },
            };
            return r.ToJsonString();
        }
        catch (Exception e) { return new JsonObject { ["error"] = e.Message }.ToJsonString(); }
    }
    static JsonObject Do(Action a) { a(); return new JsonObject { ["ok"] = true }; }
    /// <summary>A new folder chosen: the songs looked at afresh on the next question.</summary>
    public void Forget() { _stale = true; }
}
