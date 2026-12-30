using System.Text.Json;
using System.Text.Json.Nodes;

namespace StormAmpPlayer;

/// <summary>What the rip asks of the StormAmp server (ripcd.py): the real one through ServerApi, a stand-in in the
/// self-test.</summary>
public interface IRipServer
{
    /// <summary>The release's front cover (Cover Art Archive), or null.</summary>
    Task<byte[]?> Cover(string release, string group, CancellationToken ct);
    /// <summary>The person's own cover picture, by the token the server gave the page for it, or null (gone).</summary>
    Task<byte[]?> OwnCover(string token, CancellationToken ct);
    /// <summary>A tagged FLAC put into one of Plex's music folders: where it went (from the music folder), and the
    /// server's word for having put it there ("" from an older one), which lets this rip replace it with a better read.</summary>
    Task<(string Name, string Put, string Note)> ToLibrary(string flac, string query, CancellationToken ct);
    /// <summary>A tagged FLAC made into another format by the server, written to <paramref name="to"/>.</summary>
    Task Convert(string flac, string format, string to, CancellationToken ct);
    /// <summary>The disc's AccurateRip entry (ripcd.accuraterip): {found, responses: [{conf: [n], crc: ["hex"]}]}.</summary>
    Task<JsonNode?> AccurateRip(AccurateRip.Ids ids, CancellationToken ct);
}

/// <summary>
/// Ripping a CD (18 Dec 2026): Settings-free, the page says everything (CdRip.Start's JSON). Each chosen track is
/// read (CdRead: fast, careful or thorough), made into FLAC here (Flac.cs), tagged (TagLibSharp: names, numbers, MusicBrainz
/// IDs, the cover), then put where it was asked to go:
///   library: sent to the server, which makes it into the format chosen and files it in the Plex music folder chosen
///            (Album Artist\[Year] Album\NN. Title), Plex told to look as each one is in (if asked);
///   folder:  kept in a folder on this PC of the person's choosing, Album Artist\[Year] Album\NN. Title.ext inside it
///            (or straight in it); FLAC as it is, any other format made by the server and sent back.
/// Tracks there already are asked about first (Replace Files, or another folder: "Album-1"). Otherwise a file already
/// there is never replaced, but for one: a track of the rip just done, read again (Again) with fewer
/// errors, when its file is still as that rip left it. One rip at a time; Cancel stops it after the sector it's on, and
/// what's finished stays; Skip leaves the track it's on and goes on to the next. How each rip went is kept (reports).
/// </summary>
public sealed class CdRip
{
    public static readonly string[] Formats = ["flac", "alac", "mp3-320", "mp3-v0", "aac-256", "opus-192", "wav"];
    static readonly Dictionary<string, string> Ext = new()
    {
        ["flac"] = "flac", ["alac"] = "m4a", ["mp3-320"] = "mp3", ["mp3-v0"] = "mp3", ["aac-256"] = "m4a", ["opus-192"] = "opus", ["wav"] = "wav",
    };

    readonly Func<string, ICdReader> _open;
    readonly IRipServer _server;
    readonly string _work;
    readonly string? _reports, _discs;
    readonly object _lock = new();
    CancellationTokenSource? _cts, _skip;       // (_skip: the track being read, alone)
    int _reading;                               // (its number; 0: none that can be skipped)
    // the rip last done, for Again: what was asked, and each track's file as it was left (by track number)
    sealed record Made(string Path, long Size, DateTime When, string Put);
    Job? _last;
    string _disc = "";                         // (the disc it was: another one in the drive never replaces its files)
    readonly Dictionary<int, Made> _made = [];
    Task? _task;
    JsonObject _state = new() { ["state"] = "idle" };

    /// <summary>Something's changed: the status (StatusJson), for the page.</summary>
    public event Action<string>? Changed;

    /// <summary>reports: the folder how each rip went is kept in; discs: the one the discs ripped to a folder are
    /// remembered in (null: not kept).</summary>
    public CdRip(Func<string, ICdReader> open, IRipServer server, string workFolder, string? reports = null, string? discs = null)
    {
        _open = open; _server = server; _work = workFolder; _reports = reports; _discs = discs;
        Sweep(workFolder);
    }

    /// <summary>(audit 18 Dec) What a rip left when the app was killed part way, cleared when the app next starts: its
    /// FLAC in the work folder (the .pcm and .raw go by themselves), and the one .part it had noted there before
    /// making it (so only ever a file the ripper named itself; anything else in an album folder is left alone).</summary>
    static void Sweep(string work)
    {
        try
        {
            if (!Directory.Exists(work)) return;
            foreach (var note in Directory.GetFiles(work, "rip-*.part.txt"))
            {
                try
                {
                    var part = File.ReadAllText(note).Trim();
                    if (part.EndsWith(".part", StringComparison.OrdinalIgnoreCase) && Path.IsPathFullyQualified(part) && File.Exists(part))
                        File.Delete(part);
                    File.Delete(note);
                }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException) { }
            }
            // (the .pcm and .raw too: they go by themselves when the app is killed, not after a power cut)
            foreach (var kind in new[] { "rip-*.flac", "rip-*.pcm", "rip-*.raw" })
                foreach (var left in Directory.GetFiles(work, kind))
                {
                    try { File.Delete(left); }
                    catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
                }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
    }

    public bool Running { get { lock (_lock) return _task is { IsCompleted: false }; } }
    public string StatusJson() { lock (_lock) return _state.ToJsonString(); }

    /// <summary>The CD drives and what's in each: [{drive, disc, error, tracks: [{n, secs, audio}], toc: {first, last,
    /// leadout, offsets}, discid, ripped}]. Reading a table of contents spins the disc up: it can take a few seconds.
    /// discs: where the discs ripped before are remembered, for "ripped" (Ripped).</summary>
    public static JsonArray Scan(IEnumerable<string> drives, Func<string, ICdReader> open, string? discs = null)
    {
        var out_ = new JsonArray();
        foreach (var d in drives)
        {
            // (ownCover: this app takes a cover of the person's own - the page only offers one when it does)
            var o = new JsonObject { ["drive"] = d, ["ownCover"] = true };
            try
            {
                using var cd = open(d);
                o["model"] = cd.Model;            // (before the disc: an empty drive says what it is too)
                var toc = cd.ReadToc();
                o["disc"] = true;
                o["tracks"] = new JsonArray([.. toc.Tracks.Select(t => (JsonNode)new JsonObject
                    { ["n"] = t.Number, ["secs"] = Math.Round(t.Sectors / 75.0, 1), ["audio"] = t.Audio })]);
                if (toc.Audio.Count > 0)
                {
                    var (first, last, lead, offs) = toc.MbToc();
                    o["toc"] = new JsonObject { ["first"] = first, ["last"] = last, ["leadout"] = lead, ["offsets"] = new JsonArray([.. offs.Select(x => (JsonNode)x)]) };
                    o["discid"] = toc.MusicBrainzId();
                    if (discs != null) o["ripped"] = Ripped(discs, toc.MusicBrainzId());
                    var ar = StormAmpPlayer.AccurateRip.DiscIds(toc);
                    o["ar"] = new JsonObject { ["tracks"] = ar.Tracks, ["id1"] = ar.Hex1, ["id2"] = ar.Hex2, ["cddb"] = ar.HexCddb };
                }
                else o["error"] = "That disc has no audio tracks";
            }
            catch (UnauthorizedAccessException e)    // (Linux: not allowed to open the drive - say so, not "no disc")
            {
                o["disc"] = false;
                o["error"] = e.Message;
            }
            catch (Exception e) when (e is IOException or ArgumentException)
            {
                o["disc"] = false;
                o["error"] = "No disc in the drive, or it can't be read";
            }
            out_.Add(o);
        }
        return out_;
    }

    public sealed record Track(int N, string Title, string Artist, string Recording);
    public sealed record Job(string Drive, string Dest, string Folder, int LibFolder, string Format, CdMode Mode, bool Scan,
        bool Eject, bool AlbumFolders, string AlbumArtist, string Album, int? Year, string Genre, int Disc, int Discs,
        string Release, string Group, string DiscId, List<Track> Tracks, int Offset = 0, string Model = "", bool Check = true, string OwnCover = "",
        // (28 Dec 2026, ripped before: Ask - say so first and don't begin; Replace - its files take the old ones' place;
        // Copy - the album's folder is "Album-1", -2...)
        bool Ask = false, bool Replace = false, int Copy = 0);

    /// <summary>The furthest a drive's read offset goes either way (AccurateRip's list has none past about ±2000).</summary>
    public const int MaxOffset = 3000;

    /// <summary>The page's request, checked: a Job, or why not (ArgumentException).</summary>
    public static Job Parse(string json, string? defaultFolder)
    {
        if (JsonNode.Parse(json) is not JsonObject o) throw new ArgumentException("Expected what to rip");
        string S(JsonNode? n, int max = 300) => (n is JsonValue v && v.TryGetValue(out string? s) ? s ?? "" : "").Trim() is var t && t.Length > max ? t[..max] : t;
        int I(JsonNode? n, int def) => n is JsonValue v && v.TryGetValue(out int i) ? i : n is JsonValue v2 && v2.TryGetValue(out double d) ? (int)d : def;
        bool B(JsonNode? n, bool def) => n is JsonValue v && v.TryGetValue(out bool b) ? b : def;
        var a = o["album"] as JsonObject ?? new JsonObject();
        string dest = S(o["dest"]);
        if (dest is not ("library" or "folder")) throw new ArgumentException("Rip to the library or to a folder");
        string fmt = S(o["format"]);
        if (!Formats.Contains(fmt)) throw new ArgumentException("That isn't a format StormAmp rips to");
        // (audit 18 Dec: the folder is the app's own - the one its folder picker gave, kept in Settings - and never
        // one the page names: a folder the page does name has to be that same one, or nothing's ripped)
        string named = S(o["folder"], 400);
        string folder = dest == "folder" ? defaultFolder ?? "" : "";
        if (dest == "folder" && (folder.Length == 0 || !Path.IsPathFullyQualified(folder)))
            throw new ArgumentException("Choose the folder to rip into");
        if (dest == "folder" && named.Length > 0 && !string.Equals(named.TrimEnd('\\'), folder.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("Choose the folder to rip into");
        int? year = I(a["year"], 0) is int y and >= 1000 and <= 2999 ? y : null;
        var tracks = new List<Track>();
        foreach (var t in o["tracks"] as JsonArray ?? [])
        {
            int n = I(t?["n"], 0);
            string title = S(t?["title"]);
            if (n is < 1 or > 99 || title.Length == 0) throw new ArgumentException("Each track needs its number and title");
            if (tracks.Any(x => x.N == n)) throw new ArgumentException("A track is there twice");
            tracks.Add(new Track(n, title, S(t?["artist"]), S(t?["recording"], 40)));
        }
        if (tracks.Count == 0) throw new ArgumentException("Choose at least one track");
        string artist = S(a["artist"]), album = S(a["album"]);
        if (artist.Length == 0 || album.Length == 0) throw new ArgumentException("The album needs its artist and name");
        int disc = Math.Clamp(I(a["disc"], 1), 1, 99), discs = Math.Clamp(I(a["discs"], 1), 1, 99);
        // (28 Dec: "mode"; an older page says careful, or not)
        var mode = S(o["mode"]) switch { "thorough" => CdMode.Thorough, "careful" => CdMode.Careful, "fast" => CdMode.Fast,
            _ => B(o["careful"], true) ? CdMode.Careful : CdMode.Fast };
        int offset = I(o["offset"], 0);
        if (Math.Abs(offset) > MaxOffset) throw new ArgumentException($"A drive's read offset is between -{MaxOffset} and +{MaxOffset}");
        return new Job(S(o["drive"], 3), dest, folder, I(o["libFolder"], -1), fmt, mode, B(o["scan"], true),
            B(o["eject"], false), B(o["albumFolders"], true), artist, album, year, S(a["genre"], 80), disc, Math.Max(disc, discs),
            S(a["release"], 40), S(a["group"], 40), S(a["discid"], 40), [.. tracks.OrderBy(x => x.N)],
            offset, S(o["model"], 80), B(o["accuraterip"], true),
            S(a["ownCover"], 40) is { Length: 32 } own && own.All(char.IsAsciiHexDigitLower) ? own : "",
            S(o["clash"]) == "ask", S(o["clash"]) == "replace", I(o["copy"], 0) is int cp and >= 1 and <= 99 ? cp : 0);
    }

    /// <summary>The rip begun (in the background): "" or why it can't.</summary>
    public string Start(Job job)
    {
        lock (_lock)
        {
            if (_task is { IsCompleted: false }) return "A CD is being ripped already";
            if (job.Ask && job.Dest == "folder" && There(job) is { } had)
            {
                _last = null;
                _state = had;                       // (nothing begun: the page asks, and starts it again with the answer)
                goto told;
            }
            _cts = new CancellationTokenSource();
            _last = job;
            _disc = "";
            _made.Clear();
            var when = DateTime.Now;
            _state = new JsonObject
            {
                ["when"] = when.ToString("yyyy-MM-dd HH:mm", System.Globalization.CultureInfo.InvariantCulture),
                ["id"] = when.ToString("yyyyMMdd-HHmmss", System.Globalization.CultureInfo.InvariantCulture), ["mode"] = job.Mode.ToString().ToLowerInvariant(),
                ["state"] = "reading", ["drive"] = job.Drive, ["dest"] = job.Dest, ["format"] = job.Format, ["album"] = job.Album,
                ["artist"] = job.AlbumArtist, ["folder"] = job.Dest == "folder" ? AlbumFolder(job) : null, ["pct"] = 0, ["at"] = 0,
                ["offset"] = job.Offset, ["model"] = job.Model, ["ar"] = new JsonObject { ["state"] = job.Check ? "asking" : "off" },
                ["tracks"] = new JsonArray([.. job.Tracks.Select(t => (JsonNode)new JsonObject { ["n"] = t.N, ["title"] = t.Title, ["state"] = "waiting", ["pct"] = 0 })]),
            };
            var ct = _cts.Token;
            _task = Task.Run(() => Run(job, null, ct));
        told:;
        }
        Tell();
        return "";
    }

    /// <summary>Is this track worth reading again: skipped, or with sectors bad or unsure - unless AccurateRip has other
    /// people's rips the same, which proves it right whatever the drive thought.</summary>
    static bool Doubtful(JsonNode? r)
    {
        int N(string k) => r?[k]?.GetValue<int>() ?? 0;
        return r?["state"]?.GetValue<string>() switch
        {
            "skipped" => true,
            "done" => N("bad") + N("unsure") > 0 && r["ar"]?["state"]?.GetValue<string>() != "match",
            _ => false,
        };
    }

    /// <summary>The rip just done, its doubtful tracks read again, thoroughly (28 Dec 2026): one that comes out better
    /// takes its file's place; one that doesn't leaves it. "" or why it can't.</summary>
    public string Again()
    {
        lock (_lock)
        {
            if (_task is { IsCompleted: false }) return "A CD is being ripped already";
            if (_last is not Job job || _state["tracks"] is not JsonArray rows) return "There's no rip to read again: rip the CD first";
            var which = rows.Where(Doubtful).Select(r => r!["n"]!.GetValue<int>()).ToHashSet();
            if (which.Count == 0) return "No track of that rip needs reading again";
            _cts = new CancellationTokenSource();
            _state["state"] = "reading"; _state["pct"] = 0; _state["mode"] = "thorough";
            _state.Remove("error"); _state.Remove("doubtful");
            var ct = _cts.Token;
            _task = Task.Run(() => Run(job with { Mode = CdMode.Thorough }, which, ct));
        }
        Tell();
        return "";
    }

    /// <summary>Track <paramref name="n"/> left out, if it's the one being read, and the rip goes on with the next.</summary>
    public void Skip(int n) { lock (_lock) if (n > 0 && n == _reading) _skip?.Cancel(); }

    public void Cancel() { lock (_lock) _cts?.Cancel(); }

    /// <summary>Waits for the rip to end (the self-test).</summary>
    public bool Wait(TimeSpan t) { Task? k; lock (_lock) k = _task; return k == null || k.Wait(t); }

    DateTime _told = DateTime.MinValue;
    void Tell(bool now = true)
    {
        if (!now && DateTime.UtcNow - _told < TimeSpan.FromMilliseconds(400)) return;
        _told = DateTime.UtcNow;
        Changed?.Invoke(StatusJson());
    }
    void Set(Action<JsonObject> f, bool now = true) { lock (_lock) f(_state); Tell(now); }
    JsonObject Row(JsonObject s, int i) => (JsonObject)((JsonArray)s["tracks"]!)[i]!;

    static string AlbumFolder(Job j)
    {
        string copy = j.Copy > 0 ? $"-{j.Copy}" : "";
        return j.AlbumFolders ? Path.Combine(j.Folder, Safe(j.AlbumArtist), (j.Year is int y ? $"[{y}] " : "") + Safe(j.Album) + copy)
            : copy.Length > 0 ? Path.Combine(j.Folder, Safe(j.Album) + copy) : j.Folder;      // (straight in the folder: a second copy needs one of its own)
    }

    /// <summary>A track's file name, without what's after the dot.</summary>
    static string Named(Job j, Track t) => (j.Discs > 1 ? $"{j.Disc}-" : "") + $"{t.N:00}. " + Safe(t.Title);

    /// <summary>The files in a folder of this track's name, in any format StormAmp rips to.</summary>
    static List<string> SameName(string dir, string name) => [.. Ext.Values.Distinct().Select(x => Path.Combine(dir, name + "." + x)).Where(File.Exists)];

    /// <summary>A rip to a folder that's there already: {state: "clash", there: how many of its tracks are, of, where: the
    /// folder, copy: the first free number for another ("Album-1"; 0: none), as: its name}; null when none of it is.</summary>
    static JsonObject? There(Job j)
    {
        var first = j with { Copy = 0 };
        string dir = AlbumFolder(first);
        int n = j.Tracks.Count(t => SameName(dir, Named(j, t)).Count > 0);
        if (n == 0) return null;
        int copy = Enumerable.Range(1, 99).FirstOrDefault(k => AlbumFolder(first with { Copy = k }) is var d && !Directory.Exists(d) && !File.Exists(d));
        return new JsonObject { ["state"] = "clash", ["there"] = n, ["of"] = j.Tracks.Count, ["where"] = dir, ["copy"] = copy,
            ["as"] = copy > 0 ? Path.GetFileName(AlbumFolder(first with { Copy = copy })) : "", ["replace"] = true };
    }

    /// <summary>again: the numbers of the tracks to read again (Again); null for a rip, all of job's.</summary>
    async Task Run(Job job, HashSet<int>? again, CancellationToken ct)
    {
        Directory.CreateDirectory(_work);
        var before = new Dictionary<int, JsonObject>();         // (row -> how it stood, for one read again that comes out no better)
        if (again != null)
            Set(s =>
            {
                for (int i = 0; i < job.Tracks.Count; i++)
                    if (again.Contains(job.Tracks[i].N))
                    {
                        before[i] = (JsonObject)Row(s, i).DeepClone();
                        ((JsonArray)s["tracks"]!)[i] = new JsonObject { ["n"] = job.Tracks[i].N, ["title"] = job.Tracks[i].Title, ["state"] = "waiting", ["pct"] = 0 };
                    }
            });
        // a row as it stood before it was read again, with what came of that ("same", "failed" with why, "skipped", "cancelled")
        void Back(JsonObject s, int row, string word, string? why = null)
        {
            var r = (JsonObject)before[row].DeepClone();
            r["again"] = word;
            if (why != null) r["againWhy"] = why; else r.Remove("againWhy");
            ((JsonArray)s["tracks"]!)[row] = r;
        }
        void Count(JsonObject s)
        {
            var rows = (JsonArray)s["tracks"]!;
            int Of(string w) => rows.Count(r => r!["state"]!.GetValue<string>() == w);
            s["done"] = Of("done"); s["failed"] = Of("failed"); s["skipped"] = Of("skipped");
            s["doubtful"] = rows.Count(Doubtful);
        }
        int turn = 0, turns = again?.Count ?? job.Tracks.Count;
        try
        {
            using var cd = _open(job.Drive);
            var toc = cd.ReadToc();
            if (job.DiscId.Length > 0 && toc.Audio.Count > 0 && toc.MusicBrainzId() != job.DiscId)
                throw new InvalidOperationException("That's a different disc from the one looked up: look it up again");
            string disc = toc.Audio.Count > 0 ? toc.MusicBrainzId() : "";
            if (again == null) _disc = disc;
            else if (_disc.Length == 0 || disc != _disc)
                throw new InvalidOperationException("That's a different disc from the one ripped: put that one back in, then try again");
            byte[]? cover = null;
            if (job.OwnCover.Length > 0 || job.Release.Length > 0 || job.Group.Length > 0)
            {
                bool missed = false;
                try
                {
                    cover = job.OwnCover.Length > 0 ? await _server.OwnCover(job.OwnCover, ct) : await _server.Cover(job.Release, job.Group, ct);
                    missed = cover == null && job.OwnCover.Length > 0;
                }
                catch (Exception e) when (e is HttpRequestException or TaskCanceledException && !ct.IsCancellationRequested) { missed = true; }
                if (missed) Set(s => s["coverMissed"] = true);      // (said on the page: the files have no cover)
            }
            int totalAudio = toc.Audio.Count;
            JsonArray? arSaid = null;
            if (job.Check)
            {
                try
                {
                    var got = await _server.AccurateRip(StormAmpPlayer.AccurateRip.DiscIds(toc), ct);
                    arSaid = got?["found"]?.GetValue<bool>() == true ? got["responses"] as JsonArray : null;
                    Set(s => s["ar"] = new JsonObject { ["state"] = arSaid != null ? "found" : "absent", ["pressings"] = arSaid?.Count ?? 0 });
                }
                catch (Exception e) when (e is HttpRequestException or TaskCanceledException or System.Text.Json.JsonException or InvalidOperationException
                                          && !ct.IsCancellationRequested)
                {
                    var why = e.Message;
                    Set(s => s["ar"] = new JsonObject { ["state"] = "error", ["error"] = why });
                }
            }
            for (int i = 0; i < job.Tracks.Count; i++)
            {
                ct.ThrowIfCancellationRequested();
                var want = job.Tracks[i];
                if (again != null && !again.Contains(want.N)) continue;
                int nth = turn++;
                var t = toc.Tracks.FirstOrDefault(x => x.Number == want.N);
                int row = i;
                if (t == null || !t.Audio)
                {
                    Set(s => { Row(s, row)["state"] = "failed"; Row(s, row)["error"] = "There's no audio track of that number on the disc"; });
                    continue;
                }
                string pcm = Path.Combine(_work, $"rip-{Environment.ProcessId}-{want.N}.pcm"), flac = Path.ChangeExtension(pcm, ".flac"),
                       rawFile = Path.ChangeExtension(pcm, ".raw");
                using var skip = CancellationTokenSource.CreateLinkedTokenSource(ct);
                lock (_lock) { _skip = skip; _reading = want.N; }
                try
                {
                    Set(s => { s["at"] = row; Row(s, row)["state"] = "reading"; });
                    bool better = true;
                    CdRead.Report rep;
                    using (var raw = new FileStream(rawFile, FileMode.Create, FileAccess.ReadWrite, FileShare.None, 1 << 16, FileOptions.DeleteOnClose))
                    using (var f = new FileStream(pcm, FileMode.Create, FileAccess.ReadWrite, FileShare.None, 1 << 16, FileOptions.DeleteOnClose))
                    {
                        rep = CdRead.Track(cd, t, toc.AudioLeadOut, job.Mode, job.Offset, f, raw, p => Set(s =>
                        {
                            Row(s, row)["pct"] = Math.Round(p * 80, 1);
                            s["pct"] = Math.Round((nth + p * 0.8) * 100.0 / turns, 1);
                        }, now: false), skip.Token, (at, k) => Set(s =>
                        {
                            // (a bad spot being read again: said, so a long one doesn't look stuck)
                            if (k > 0) Row(s, row)["trying"] = new JsonObject { ["at"] = Math.Round(at, 1), ["n"] = k }; else Row(s, row).Remove("trying");
                        }, now: false));
                        lock (_lock) { skip.Token.ThrowIfCancellationRequested(); _reading = 0; }      // (read: too late to skip it)
                        Set(s => { Row(s, row)["state"] = "encoding"; Row(s, row)["report"] = rep.Word; Row(s, row)["crc"] = rep.Crc.ToString("X8");
                                   Row(s, row)["reread"] = rep.Reread; Row(s, row)["unsure"] = rep.Unsure; Row(s, row)["bad"] = rep.Bad;
                                   Row(s, row)["fixed"] = rep.Fixed; Row(s, row).Remove("trying");
                                   if (rep.Spots.Count > 0)
                                   {
                                       Row(s, row)["spotCount"] = rep.Spots.Count;
                                       Row(s, row)["spots"] = new JsonArray([.. rep.Spots.Take(MaxSpots).Select(x => (JsonNode)new JsonObject
                                           { ["at"] = x.At, ["to"] = x.To, ["bad"] = x.Bad, ["unsure"] = x.Unsure })]);
                                   } });
                        if (job.Check)
                        {
                            int pos = 1 + toc.Audio.ToList().FindIndex(x => x.Number == t.Number);
                            var ar = ArCheck(raw, rep.RawStart, (long)t.Sectors * CdToc.SectorSamples, pos, totalAudio, arSaid);
                            Set(s => Row(s, row)["ar"] = ar);
                        }
                        if (before.TryGetValue(row, out var was) && was["state"]!.GetValue<string>() == "done")
                        {
                            JsonNode? now = null;
                            Set(s => now = Row(s, row).DeepClone());
                            better = Errors(now).CompareTo(Errors(was)) < 0;
                        }
                        if (!better) { Set(s => { Back(s, row, "same"); s["pct"] = Math.Round((nth + 1) * 100.0 / turns, 1); }); continue; }
                        f.Position = 0;
                        using var o = new FileStream(flac, FileMode.Create, FileAccess.ReadWrite);
                        Flac.Encode(f, (long)t.Sectors * CdToc.SectorSamples, o, ct);
                    }
                    Tag(flac, job, want, totalAudio, cover);
                    ct.ThrowIfCancellationRequested();
                    Set(s => { Row(s, row)["state"] = "saving"; Row(s, row)["pct"] = 90; });
                    string name = Named(job, want);
                    if (job.Dest == "library")
                    {
                        // (audit 18 Dec: "Tell Plex Now" went with the last chosen track alone, so Plex was never told
                        // when that one failed, wasn't audio or the rip was cancelled before it. Which track will be the
                        // last one filed can't be known beforehand, so it's asked with each: the server asks Plex to
                        // look at the one album folder, which is quick.)
                        var meta = new JsonObject
                        {
                            ["albumArtist"] = job.AlbumArtist, ["album"] = job.Album, ["year"] = job.Year, ["number"] = want.N, ["title"] = want.Title,
                            ["disc"] = job.Disc, ["discs"] = job.Discs, ["format"] = job.Format, ["copy"] = job.Copy,
                        };
                        var q = $"meta={Uri.EscapeDataString(meta.ToJsonString())}&folder={job.LibFolder}&release={Uri.EscapeDataString(job.Release)}"
                            + $"&group={Uri.EscapeDataString(job.Group)}&own={job.OwnCover}&scan={(job.Scan ? 1 : 0)}";
                        if (_made.TryGetValue(want.N, out var there))
                            q += "&replace=" + (there.Put.Length > 0 ? there.Put : throw new IOException("This server can't replace a ripped file: delete it, then rip this track again"));
                        else if (job.Replace) q += "&clash=replace";
                        var (put, token, note) = await _server.ToLibrary(flac, q, ct);
                        if (note.Length > 0) Set(s => Row(s, row)["note"] = note);
                        _made[want.N] = new Made(put, 0, default, token);
                        Set(s => Row(s, row)["file"] = put);
                    }
                    else
                    {
                        var dir = AlbumFolder(job);
                        Directory.CreateDirectory(dir);
                        var dest = Path.Combine(dir, name + "." + Ext[job.Format]);
                        // (a track of this rip read again: its own file, and only while it's as the rip left it)
                        bool Mine() => _made.TryGetValue(want.N, out var had) && had.Path == dest && new FileInfo(dest) is { Exists: true } fi
                            && fi.Length == had.Size && fi.LastWriteTimeUtc == had.When;
                        bool own = _made.ContainsKey(want.N), over = job.Replace && !own;        // (Replace Files: the first time only; after that it's this rip's own)
                        if (File.Exists(dest) && !over && !Mine())
                            throw new IOException(_made.ContainsKey(want.N) ? "The file has been changed since it was ripped, so it was left as it is" : "A file of that name is there already, so it was left as it is");
                        var part = dest + ".part";
                        // (audit 18 Dec: where the .part is, noted in the work folder while it exists: if the app's
                        // killed now, the next start clears it - Sweep)
                        var note = Path.Combine(_work, $"rip-{Environment.ProcessId}.part.txt");
                        try
                        {
                            try { File.WriteAllText(note, part); }
                            catch (IOException) { }
                            catch (UnauthorizedAccessException) { }
                            if (job.Format == "flac") File.Copy(flac, part, overwrite: true);
                            else
                            {
                                await _server.Convert(flac, job.Format, part, ct);
                                if (job.Format == "opus") AddCover(part, cover);   // (the server's ffmpeg leaves Opus without)
                            }
                            File.Move(part, dest, overwrite: over || Mine());
                            var made = new FileInfo(dest);
                            _made[want.N] = new Made(dest, made.Length, made.LastWriteTimeUtc, "");
                            Remember(job, want, disc, dest);
                            // (the same track in another format goes too, once the new one's in its place)
                            if (over)
                                foreach (var old in SameName(dir, name).Where(x => !string.Equals(x, dest, StringComparison.OrdinalIgnoreCase)))
                                    try { File.Delete(old); }
                                    catch (Exception e) when (e is IOException or UnauthorizedAccessException)
                                    { Set(s => Row(s, row)["note"] = $"The old {Path.GetExtension(old)[1..].ToUpperInvariant()} file couldn't be removed"); }
                        }
                        finally
                        {
                            try { File.Delete(part); } catch (IOException) { }
                            try { File.Delete(note); } catch (IOException) { } catch (UnauthorizedAccessException) { }
                        }
                        if (cover != null && !File.Exists(Path.Combine(dir, "cover.jpg")))
                            try { File.WriteAllBytes(Path.Combine(dir, "cover.jpg"), cover); } catch (IOException) { }
                        Set(s => Row(s, row)["file"] = Path.GetFileName(dest));
                    }
                    Set(s =>
                    {
                        Row(s, row)["state"] = "done"; Row(s, row)["pct"] = 100; s["pct"] = Math.Round((nth + 1) * 100.0 / turns, 1);
                        if (again != null) Row(s, row)["again"] = "better";
                    });
                }
                catch (OperationCanceledException) when (!ct.IsCancellationRequested && skip.IsCancellationRequested)
                {
                    Set(s =>
                    {
                        if (before.ContainsKey(row)) Back(s, row, "skipped");
                        else { Row(s, row)["state"] = "skipped"; Row(s, row).Remove("trying"); }
                        s["pct"] = Math.Round((nth + 1) * 100.0 / turns, 1);
                    });
                }
                catch (OperationCanceledException) { throw; }
                catch (Exception e) when (e is not OperationCanceledException)   // (whatever it was: that track failed, said, and the rest go on)
                {
                    var why = e.Message;
                    Set(s =>
                    {
                        if (before.ContainsKey(row)) Back(s, row, "failed", why);       // (the file it made the first time is still there)
                        else { Row(s, row)["state"] = "failed"; Row(s, row)["error"] = why; Row(s, row).Remove("trying"); }
                    });
                }
                finally
                {
                    lock (_lock) { _skip = null; _reading = 0; }
                    try { File.Delete(flac); } catch (IOException) { }
                }
            }
            Set(s => { ArSum(s, job.Offset); Count(s); s["state"] = (int)s["failed"]! > 0 && (int)s["done"]! == 0 ? "failed" : "done"; KeepReport(s); });
            // (not with tracks worth reading again: the disc's still wanted)
            bool keepIn = false;
            Set(s => keepIn = (int)s["doubtful"]! > 0);
            if (job.Eject && !keepIn) try { cd.Eject(); } catch (Exception) { }
        }
        catch (OperationCanceledException)
        {
            Set(s =>
            {
                s["state"] = "cancelled";
                var rows = (JsonArray)s["tracks"]!;
                for (int i = 0; i < rows.Count; i++)
                    if (rows[i]!["state"]!.GetValue<string>() is not ("done" or "failed" or "skipped"))
                    {
                        if (before.ContainsKey(i)) Back(s, i, "cancelled");
                        else { rows[i]!["state"] = "cancelled"; ((JsonObject)rows[i]!).Remove("trying"); }
                    }
                ArSum(s, job.Offset); Count(s); KeepReport(s);
            });
        }
        catch (Exception e)   // (never left saying it's ripping: the page would wait for ever)
        {
            Set(s =>
            {
                s["state"] = "failed"; s["error"] = e.Message;
                foreach (int i in before.Keys) if (Row(s, i)["state"]!.GetValue<string>() is not ("done" or "failed" or "skipped")) Back(s, i, "failed", e.Message);
                Count(s);
                if ((int)s["done"]! > 0) KeepReport(s);
            });
        }
    }

    /// <summary>The most spots of a track listed (a wrecked one has hundreds: how many there are is said).</summary>
    const int MaxSpots = 40, MaxReports = 30;

    /// <summary>How wrong a read is, least first: proved right by AccurateRip, then its sectors bad or unsure, then those bad.</summary>
    static (int, int, int) Errors(JsonNode? r)
    {
        int N(string k) => r?[k]?.GetValue<int>() ?? 0;
        return (r?["ar"]?["state"]?.GetValue<string>() == "match" ? 0 : 1, N("bad") + N("unsure"), N("bad"));
    }

    // ---- how each rip went, kept (28 Dec 2026: it was gone once the page was left): the status as it ended, a file each,
    // the last 30. A rip whose tracks are read again is the same report, brought up to date
    static readonly System.Text.RegularExpressions.Regex ReportId = new(@"^\d{8}-\d{6}$", System.Text.RegularExpressions.RegexOptions.CultureInvariant);

    void KeepReport(JsonObject s)
    {
        if (_reports == null || s["id"]?.GetValue<string>() is not { } id || !ReportId.IsMatch(id)) return;
        try
        {
            Directory.CreateDirectory(_reports);
            var to = Path.Combine(_reports, $"rip-{id}.json");
            File.WriteAllText(to + ".tmp", s.ToJsonString());
            File.Move(to + ".tmp", to, overwrite: true);
            foreach (var old in ReportFiles(_reports).Skip(MaxReports)) File.Delete(old);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
    }

    static IEnumerable<string> ReportFiles(string folder) =>
        Directory.GetFiles(folder, "rip-*.json").Where(f => ReportId.IsMatch(Path.GetFileNameWithoutExtension(f)[4..])).OrderByDescending(f => f, StringComparer.Ordinal).ToList();

    /// <summary>The rips kept, newest first: [{id, when, album, artist, state, done, failed, skipped, doubtful}].</summary>
    public static string Reports(string folder)
    {
        var all = new JsonArray();
        try
        {
            if (Directory.Exists(folder))
                foreach (var f in ReportFiles(folder).Take(MaxReports))
                    try
                    {
                        if (JsonNode.Parse(File.ReadAllText(f)) is not JsonObject s) continue;
                        var o = new JsonObject { ["id"] = Path.GetFileNameWithoutExtension(f)[4..] };
                        foreach (var k in new[] { "when", "album", "artist", "state", "done", "failed", "skipped", "doubtful" }) o[k] = s[k]?.DeepClone();
                        all.Add(o);
                    }
                    catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException) { }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        return all.ToJsonString();
    }

    /// <summary>One of them, whole ("" when there isn't one of that id).</summary>
    public static string ReportOf(string folder, string id)
    {
        if (id == null || !ReportId.IsMatch(id)) return "";
        try { return File.ReadAllText(Path.Combine(folder, $"rip-{id}.json")); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return ""; }
    }

    /// <summary>The most of a track heard to name it (Clip): what Identify Song sends of a microphone.</summary>
    const int ClipSecs = 12;
    readonly object _clipping = new();

    /// <summary>A few seconds of a track, <paramref name="percent"/> of the way in, for the page to have named by its sound
    /// (28 Dec 2026: mixtapes): {audio: a WAV as base64, mono} or {error}. One quick read, not a rip's care. disc: the disc
    /// ID the page is showing, so another one put in since isn't named for it.</summary>
    public JsonObject Clip(string drive, int track, int percent, string disc)
    {
        static JsonObject No(string why) => new() { ["error"] = why };
        if (Running) return No("A CD is being ripped");
        lock (_clipping)
            try
            {
                using var cd = _open(drive);
                var toc = cd.ReadToc();
                if (disc.Length > 0 && (toc.Audio.Count == 0 || toc.MusicBrainzId() != disc)) return No("That's a different disc now: press Look Again");
                if (toc.Tracks.FirstOrDefault(x => x.Number == track) is not { Audio: true } t) return No("There's no audio track of that number on the disc");
                int want = Math.Min(ClipSecs * 75, t.Sectors), from = t.Lba + (int)((long)(t.Sectors - want) * Math.Clamp(percent, 0, 100) / 100);
                var pcm = new byte[want * CdToc.SectorBytes / 2];
                var piece = new byte[26 * CdToc.SectorBytes];
                int missed = 0;
                for (int at = 0; at < want; at += 26)
                {
                    int k = Math.Min(26, want - at);
                    if (Running) return No("A CD is being ripped");
                    try { cd.Read(from + at, k, piece); }
                    catch (IOException) { if ((missed += k) > want / 2) return No("That part of the disc can't be read"); continue; }      // (left silent)
                    for (int i = 0, o = at * CdToc.SectorBytes / 2; i < k * CdToc.SectorBytes; i += 4, o += 2)
                    {
                        int m = ((short)(piece[i] | piece[i + 1] << 8) + (short)(piece[i + 2] | piece[i + 3] << 8)) / 2;
                        pcm[o] = (byte)m; pcm[o + 1] = (byte)(m >> 8);
                    }
                }
                using var wav = new MemoryStream();
                using (var w = new BinaryWriter(wav))
                {
                    w.Write("RIFF"u8); w.Write(36 + pcm.Length); w.Write("WAVEfmt "u8); w.Write(16); w.Write((short)1); w.Write((short)1);
                    w.Write(44100); w.Write(88200); w.Write((short)2); w.Write((short)16); w.Write("data"u8); w.Write(pcm.Length); w.Write(pcm);
                }
                return new JsonObject { ["audio"] = Convert.ToBase64String(wav.ToArray()) };
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException) { return No("The disc can't be read: " + e.Message); }
    }

    // ---- the discs ripped to a folder before (28 Dec 2026), by each one's own ID, whatever it was called: known again
    // for as long as the files are there. A file each, {discid, places: [..]} newest first (the library's are the
    // server's to remember: ripcd.remember)
    const int MaxPlaces = 10;
    static readonly object DiscsLock = new();

    static string DiscFile(string folder, string disc) =>
        Path.Combine(folder, "disc-" + Convert.ToHexString(System.Security.Cryptography.SHA1.HashData(System.Text.Encoding.UTF8.GetBytes(disc))).ToLowerInvariant() + ".json");

    static List<JsonObject> Places(string folder, string disc)
    {
        try
        {
            var f = DiscFile(folder, disc);
            if (File.Exists(f) && JsonNode.Parse(File.ReadAllText(f)) is JsonObject o && o["places"] is JsonArray a)
                return [.. a.OfType<JsonObject>().Select(x => (JsonObject)x.DeepClone())];
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException) { }
        return [];
    }

    void Remember(Job j, Track t, string disc, string file)
    {
        if (_discs == null || disc.Length == 0) return;
        try
        {
            lock (DiscsLock)
            {
                var places = Places(_discs, disc);
                string dir = Path.GetDirectoryName(file)!;
                // (straight in the folder, several albums share it: one place an album)
                var same = places.FirstOrDefault(p => p["folder"]?.ToString() == dir && (j.AlbumFolders || p["album"]?["album"]?.ToString() == j.Album));
                var tracks = same?["tracks"]?.DeepClone() as JsonObject ?? new JsonObject();
                tracks[t.N.ToString()] = new JsonObject { ["title"] = t.Title, ["artist"] = t.Artist == j.AlbumArtist ? "" : t.Artist, ["recording"] = t.Recording, ["file"] = Path.GetFileName(file) };
                if (same != null) places.Remove(same);
                places.Insert(0, new JsonObject
                {
                    ["folder"] = dir, ["when"] = DateTime.Now.ToString("yyyy-MM-dd HH:mm", System.Globalization.CultureInfo.InvariantCulture), ["format"] = j.Format, ["ownCover"] = j.OwnCover.Length > 0,
                    ["album"] = new JsonObject { ["artist"] = j.AlbumArtist, ["album"] = j.Album, ["year"] = j.Year, ["genre"] = j.Genre, ["disc"] = j.Disc, ["discs"] = j.Discs, ["release"] = j.Release, ["group"] = j.Group },
                    ["tracks"] = tracks,
                });
                Directory.CreateDirectory(_discs);
                var to = DiscFile(_discs, disc);
                File.WriteAllText(to + ".tmp", new JsonObject { ["discid"] = disc, ["places"] = new JsonArray([.. places.Take(MaxPlaces)]) }.ToJsonString());
                File.Move(to + ".tmp", to, overwrite: true);
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }      // (the track's saved: only the remembering was missed)
    }

    /// <summary>Where a disc's been ripped to on this computer, newest first: only the places with a track of it still
    /// there. [{dest: "folder", folder, when, format, ownCover, album, tracks: [{n, title, artist, recording, there}]}]</summary>
    public static JsonArray Ripped(string folder, string disc)
    {
        var all = new JsonArray();
        List<JsonObject> places;
        lock (DiscsLock) places = Places(folder, disc);
        foreach (var p in places)
        {
            if (p["folder"]?.ToString() is not { Length: > 0 } dir || p["tracks"] is not JsonObject had || !Directory.Exists(dir)) continue;
            var tracks = new JsonArray();
            bool any = false;
            foreach (var (n, t) in had.Where(x => int.TryParse(x.Key, out _)).OrderBy(x => int.Parse(x.Key)))
            {
                bool there = t?["file"]?.ToString() is { Length: > 0 } f && File.Exists(Path.Combine(dir, f));
                any |= there;
                tracks.Add(new JsonObject { ["n"] = int.Parse(n), ["title"] = t?["title"]?.ToString() ?? "", ["artist"] = t?["artist"]?.ToString() ?? "", ["recording"] = t?["recording"]?.ToString() ?? "", ["there"] = there });
            }
            if (!any) continue;
            var o = (JsonObject)p.DeepClone();
            o["dest"] = "folder"; o["tracks"] = tracks;
            all.Add(o);
        }
        return all;
    }

    /// <summary>How a track stands against AccurateRip: {state: match (conf: how many agree, v: 1 or 2) | shifted
    /// (shift: samples) | nomatch (others: how many sent something else) | absent (nobody's sent this track in), v1, v2}.</summary>
    public static JsonObject ArCheck(Stream raw, long start, long samples, int pos, int count, JsonArray? said)
    {
        var (v1, v2) = StormAmpPlayer.AccurateRip.Checksums(raw, start, samples, pos, count);
        var o = new JsonObject { ["v1"] = v1.ToString("X8"), ["v2"] = v2.ToString("X8") };
        int c1 = 0, c2 = 0, others = 0;
        var theirs = new HashSet<uint>();
        foreach (var r in said ?? [])
        {
            if (r?["crc"] is not JsonArray crcs || r["conf"] is not JsonArray confs || pos > crcs.Count || pos > confs.Count) continue;
            if (!uint.TryParse(crcs[pos - 1]?.GetValue<string>(), System.Globalization.NumberStyles.HexNumber, null, out uint crc)) continue;
            int conf = confs[pos - 1]?.GetValue<int>() ?? 0;
            if (crc == 0 && conf == 0) continue;
            theirs.Add(crc);
            if (crc == v1) c1 += conf; else if (crc == v2) c2 += conf; else others += conf;
        }
        if (theirs.Count == 0) { o["state"] = "absent"; return o; }
        if (c1 + c2 > 0)
        {
            o["state"] = "match"; o["conf"] = c1 + c2; o["v"] = c2 > 0 ? 2 : 1; o["others"] = others;
            return o;
        }
        var shifts = StormAmpPlayer.AccurateRip.FindShift(raw, start, samples, pos, count, theirs);
        if (shifts.Count > 0) { o["state"] = "shifted"; o["shift"] = shifts.OrderBy(Math.Abs).First(); }
        else o["state"] = "nomatch";
        o["others"] = others;
        return o;
    }

    /// <summary>The disc's AccurateRip summary (s["ar"]): matched of checked, and, when tracks only agree shifted
    /// (two or more, all the same way, none as read), the offset that would make them agree.</summary>
    static void ArSum(JsonObject s, int offset)
    {
        if (s["ar"] is not JsonObject ar || ar["state"]?.GetValue<string>() is not ("found" or "absent")) return;
        var rows = ((JsonArray)s["tracks"]!).Select(r => r?["ar"] as JsonObject).Where(x => x != null).ToList();
        string St(JsonObject? x) => x?["state"]?.GetValue<string>() ?? "";
        ar["checked"] = rows.Count(x => St(x) != "absent");
        ar["matched"] = rows.Count(x => St(x) == "match");
        var shifted = rows.Where(x => St(x) == "shifted").Select(x => x!["shift"]!.GetValue<int>()).ToList();
        if ((int)ar["matched"]! == 0 && shifted.Count >= 2 && shifted.Distinct().Count() == 1 && Math.Abs(offset + shifted[0]) <= MaxOffset)
            ar["suggest"] = offset + shifted[0];
    }

    static void Tag(string flac, Job job, Track t, int tracks, byte[]? cover)
    {
        using var f = TagLib.File.Create(flac, "audio/flac", TagLib.ReadStyle.Average);
        var tag = f.Tag;
        tag.Title = t.Title;
        tag.Performers = [t.Artist.Length > 0 ? t.Artist : job.AlbumArtist];
        tag.AlbumArtists = [job.AlbumArtist];
        tag.Album = job.Album;
        if (job.Year is int y) tag.Year = (uint)y;
        tag.Track = (uint)t.N; tag.TrackCount = (uint)tracks;
        tag.Disc = (uint)job.Disc; tag.DiscCount = (uint)job.Discs;
        if (job.Genre.Length > 0) tag.Genres = [job.Genre];
        if (job.Release.Length > 0) tag.MusicBrainzReleaseId = job.Release;
        if (job.Group.Length > 0) tag.MusicBrainzReleaseGroupId = job.Group;
        if (job.DiscId.Length > 0) tag.MusicBrainzDiscId = job.DiscId;
        if (t.Recording.Length > 0) tag.MusicBrainzTrackId = t.Recording;
        if (cover != null) tag.Pictures = [Picture(cover)];
        f.Save();
    }

    static TagLib.Picture Picture(byte[] cover) => new(new TagLib.ByteVector(cover))
    {
        Type = TagLib.PictureType.FrontCover, MimeType = cover.Length > 3 && cover[0] == 0x89 ? "image/png" : "image/jpeg", Description = "Front Cover",
    };

    static void AddCover(string file, byte[]? cover)
    {
        if (cover == null) return;
        try
        {
            using var f = TagLib.File.Create(file, "audio/opus", TagLib.ReadStyle.Average);
            if (f.Tag.Pictures.Length > 0) return;
            f.Tag.Pictures = [Picture(cover)];
            f.Save();
        }
        catch (Exception e) when (e is TagLib.UnsupportedFormatException or TagLib.CorruptFileException or IOException) { }
    }

    /// <summary>A name as a Windows file or folder name (as the server's ytdl.safe).</summary>
    public static string Safe(string s, int max = 120)
    {
        var chars = s.Select(c => c < 32 || "\\/:*?\"<>|".Contains(c) ? '_' : c).ToArray();
        var t = System.Text.RegularExpressions.Regex.Replace(new string(chars).Trim(), @"\s+", " ");
        if (t.Length > max) t = t[..max];
        t = t.TrimEnd(' ', '.');
        // (audit 18 Dec: Windows' own names - CON, PRN, AUX, NUL, COM1-9, LPT1-9, with or without an extension, in
        // capitals or not - can't be a file or folder: a _ after the name, before any extension)
        int dot = t.IndexOf('.');
        string stem = (dot < 0 ? t : t[..dot]).TrimEnd(' ');
        if (Reserved.IsMatch(stem)) t = stem + "_" + (dot < 0 ? "" : t[dot..]);
        return t.Length == 0 ? "_" : t;
    }
    static readonly System.Text.RegularExpressions.Regex Reserved = new(@"^(CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(COM|LPT)[1-9\u00b9\u00b2\u00b3])$",
        System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.CultureInvariant);
}

/// <summary>The rip's server half, through the app's ServerApi (signed in as the page is).</summary>
public sealed class RipServer(ServerApi api) : IRipServer
{
    public async Task<byte[]?> Cover(string release, string group, CancellationToken ct)
    {
        try { return await api.GetBytes($"/api/rip/cover?release={Uri.EscapeDataString(release)}&group={Uri.EscapeDataString(group)}", ct); }
        catch (HttpRequestException e) when (e.StatusCode == System.Net.HttpStatusCode.NotFound) { return null; }
    }

    public async Task<byte[]?> OwnCover(string token, CancellationToken ct)
    {
        try { return await api.GetBytes("/api/rip/cover?own=" + Uri.EscapeDataString(token), ct); }
        catch (HttpRequestException e) when (e.StatusCode == System.Net.HttpStatusCode.NotFound) { return null; }
    }

    public async Task<(string Name, string Put, string Note)> ToLibrary(string flac, string query, CancellationToken ct)
    {
        var said = await api.PostFile("/api/rip/track?" + query, flac, null, ct);
        return (said?["name"]?.GetValue<string>() ?? "", said?["put"]?.GetValue<string>() ?? "", said?["note"]?.GetValue<string>() ?? "");
    }

    public async Task Convert(string flac, string format, string to, CancellationToken ct) =>
        await api.PostFile("/api/rip/convert?format=" + Uri.EscapeDataString(format), flac, to, ct);

    public Task<JsonNode?> AccurateRip(AccurateRip.Ids ids, CancellationToken ct) =>
        api.Get($"/api/rip/accuraterip?tracks={ids.Tracks}&id1={ids.Hex1}&id2={ids.Hex2}&cddb={ids.HexCddb}", ct);
}
