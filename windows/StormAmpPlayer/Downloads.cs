using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;

namespace StormAmpPlayer;

/// <summary>
/// Downloaded songs, kept as files in the folder chosen in Settings › App › Download Folder (a port of the
/// Android app's Downloads.kt). The page (offline.js) keeps the playlists, artwork, lyrics and records, and
/// hands the songs' audio to fetch here; each is named by its ratingKey. Fetched one at a time to a ".part"
/// file, carried on from where it stopped (Range), up to TRIES times; tries while the server can't be reached
/// (restarting, the PC off) don't count, for up to 30 minutes.
/// </summary>
public sealed class Downloads
{
    const long KEEP_FREE = 500_000_000L;     // below this much free space, a download stops as "storage full"
    const int TRIES = 6;
    static readonly TimeSpan SERVER_WAIT = TimeSpan.FromMinutes(30);

    readonly Func<string> _base;              // the server's address
    readonly Func<bool, string?> _cookie;     // the page's sign-in cookie (true: read afresh)
    readonly Func<string> _dir;
    /// <summary>rk -> "queued", "running", "done:&lt;size&gt;" or "error:&lt;name&gt;:&lt;message&gt;" (named as the web's errors)</summary>
    readonly ConcurrentDictionary<string, string> _states = new();
    readonly ConcurrentDictionary<string, byte> _cancelled = new();
    readonly BlockingCollection<(string rk, string quality)> _queue = new();
    readonly HttpClient _http;
    public volatile bool WaitingForServer;
    int _pending;
    public int Pending => Volatile.Read(ref _pending);
    public event Action? Changed;             // (the tray's tooltip: how many are still to come)

    public Downloads(Func<string> baseUrl, Func<bool, string?> cookie, Func<string> dir)
        : this(baseUrl, cookie, dir, new SocketsHttpHandler { UseCookies = false,
            AutomaticDecompression = DecompressionMethods.None, ConnectTimeout = TimeSpan.FromSeconds(15) }) { }

    internal Downloads(Func<string> baseUrl, Func<bool, string?> cookie, Func<string> dir, HttpMessageHandler handler)
    {
        _base = baseUrl; _cookie = cookie; _dir = dir;
        _http = new HttpClient(handler) { Timeout = Timeout.InfiniteTimeSpan };
        _http.DefaultRequestHeaders.UserAgent.ParseAdd("StormAmp-Windows/1.0");
        new Thread(Run) { IsBackground = true, Name = "downloads" }.Start();
    }

    /// <summary>The download folder, made if it isn't there (a first run, or deleted by hand: its downloads then
    /// drop out of the index as any deleted by hand do). Not when it's away - the index has downloads in it, and the
    /// folder it's in isn't there either (a drive unplugged, a share that can't be reached): made empty then, the
    /// index would be taken for that empty folder's and every download in it forgotten (audit L15). Then it throws.</summary>
    public string Dir
    {
        get
        {
            var d = _dir();
            if (Directory.Exists(d)) return d;
            if (Away(d)) throw new DirectoryNotFoundException($"The download folder isn't there just now ({d}): is its drive plugged in?");
            Directory.CreateDirectory(d);
            return d;
        }
    }
    /// <summary>The download folder, to show or open: as Dir, but never throws (it's the folder chosen, there or not).</summary>
    public string Where { get { try { return Dir; } catch { return _dir(); } } }
    /// <summary>Is this folder, which isn't there, away for now: one the index has downloads in, with the folder
    /// it's in (or its drive) not there either? With that still there, the folder itself was deleted by hand
    /// (2026-11-27: that was taken for a drive away too, and every download failed until it was made again by hand).</summary>
    bool Away(string d)
    {
        lock (_mlock)
        {
            var m = _m ?? Load(ManifestPath);
            if (m == null || !SameFolder(m.Folder, d) || m.Names.Count == 0) return false;
            string? parent;
            try { parent = Path.GetDirectoryName(Norm(d)); } catch { parent = null; }
            return string.IsNullOrEmpty(parent) || !Directory.Exists(parent);     // (no parent: it's a drive itself)
        }
    }

    // (a song's ratingKey, or an audiobook file's: "abs-<file>-<book>")
    public static bool Safe(string rk) => rk.Length is > 0 and <= 100 && char.IsAsciiLetterOrDigit(rk[0]) &&
        rk.All(c => char.IsAsciiLetterOrDigit(c) || c == '-' || c == '_');
    /// <summary>The file of a download (in the index), or null.</summary>
    public string? File(string rk)
    {
        lock (_mlock)
        {
            if (!Safe(rk)) return null;
            try
            {
                if (!Owns(rk)) return null;
                var f = Path.Combine(Dir, rk);
                return System.IO.File.Exists(f) ? f : null;
            }
            catch (IOException) { return null; }     // (the folder away)
        }
    }

    // ------------------------------------------------------------------ the index: the files StormAmp made
    // The download folder is StormAmp's own: nothing else should be kept in it. The folder picker only takes an
    // empty folder, or one holding nothing but StormAmp's downloads (FitFor), and says so. downloads.json (beside
    // settings.json) is the index of what's in it. The rules (2026-11-21: far simpler than the three days before,
    // which tried to share the folder with the person's own files):
    //  - Only a file in the index is ever listed, moved or deleted. Anything else in the folder is left alone.
    //  - A file in the index that's gone from the folder (deleted by hand) is taken out of the index: the song just
    //    isn't downloaded any more. Not while the whole folder is away (a drive unplugged): then the index stays.
    //  - With no index for the folder now chosen (a first run, the index lost, an older version's, another folder
    //    chosen by hand), every file in it named as StormAmp names its downloads (Mine) is taken up, whatever is
    //    in it - a damaged one too: the page then keeps the ones its downloaded playlists and albums have and
    //    deletes the rest, so nothing of StormAmp's is ever left in the folder unlisted. Nothing else is taken.
    //  - Unfinished downloads ("*.stormamp-part") in the folder are deleted as the app starts: any there then
    //    were left by a crash, this version's or an older one's.
    //  - A download is written under its own name; a file of that name there already that's in the index is an
    //    older copy of it, and is replaced. One that isn't in the index isn't StormAmp's: it's never replaced, and
    //    that download fails, saying so (audit L15). A folder change never puts a file over one already there.
    //  - A folder that isn't there while the index has downloads in it, and nor is the folder it's in, is away (a
    //    drive not back yet): it's never made again empty, which would lose the index (Dir). With the folder it's
    //    in still there, it was deleted by hand: it's made again, and its downloads go from the index as above.
    //  - A folder change writes down what it's about to do (Moving) before it moves anything, so one cut short -
    //    the app closed, the power gone - is put back, or finished, the next time the app starts.
    sealed class Manifest
    {
        public string Folder { get; set; } = "";
        public List<string> Names { get; set; } = new();
        /// <summary>The unfinished files of downloads going on now (names in Folder): one still listed when the app
        /// starts was left by a crash or a power cut, and is deleted then. Only ever names StormAmp made up itself.</summary>
        public List<string> Parts { get; set; } = new();
        /// <summary>A folder change under way (MoveTo), or cut short: see Recover.</summary>
        public Move? Moving { get; set; }
        /// <summary>6: the rules above. An older index (1.0.17 and 1.0.18 kept other things in it) is gone over
        /// once: names that aren't download names go, and the downloads in the folder are taken up.</summary>
        public int V { get; set; }
    }
    sealed class Move
    {
        public string To { get; set; } = "";
        public Dictionary<string, Step> Files { get; set; } = new();
    }
    /// <summary>One file of a folder change: it goes to Part (a made-up name in the new folder), then to its own
    /// name there. Size: how big it is.</summary>
    sealed class Step
    {
        public string Part { get; set; } = "";
        public long Size { get; set; }
    }
    const int MANIFEST_V = 6;
    const string PART = ".stormamp-part";
    /// <summary>A name StormAmp gives a download: a song's number in Plex (digits), or an audiobook file's ("abs-...").</summary>
    public static bool Mine(string name) => Safe(name) && (name.All(char.IsAsciiDigit) || name.StartsWith("abs-", StringComparison.Ordinal));
    static bool PartName(string name) => name.EndsWith(PART, StringComparison.Ordinal) && name == Path.GetFileName(name);

    /// <summary>May this folder be chosen for downloads? Only one that's empty, or holds nothing but StormAmp's
    /// own downloads (it was a download folder before): StormAmp replaces and deletes what's in its folder by name,
    /// so nothing else should be in it.</summary>
    public static bool FitFor(string folder)
    {
        try
        {
            if (!Directory.Exists(folder)) return true;
            foreach (var path in Directory.EnumerateFileSystemEntries(folder))
            {
                var name = Path.GetFileName(path);
                if (Directory.Exists(path)) return false;
                if (Mine(name) || PartName(name)) continue;
                if (name.Equals("desktop.ini", StringComparison.OrdinalIgnoreCase) || name.Equals("Thumbs.db", StringComparison.OrdinalIgnoreCase)) continue;
                return false;
            }
            return true;
        }
        catch { return false; }
    }

    readonly object _mlock = new();
    Manifest? _m;
    bool _swept;
    /// <summary>For the self-test only: called at named points of a folder change (and as a download is given its
    /// name, and as a cancelled one stops), to stop it dead there (as if the app had been closed) by throwing a Stopped.</summary>
    internal Action<string>? StopAt;
    internal sealed class Stopped : Exception { }
    void At(string where) => StopAt?.Invoke(where);

    static string ManifestPath => Path.Combine(Settings.DataDir, "downloads.json");
    static string Norm(string p) { try { return Path.GetFullPath(p).TrimEnd('\\', '/'); } catch { return p; } }
    static bool SameFolder(string a, string b) => string.Equals(Norm(a), Norm(b), StringComparison.OrdinalIgnoreCase);

    static Manifest? Load(string path)
    {
        try
        {
            if (!System.IO.File.Exists(path)) return null;
            var text = System.IO.File.ReadAllText(path);
            return string.IsNullOrWhiteSpace(text) ? null : JsonSerializer.Deserialize<Manifest>(text);
        }
        catch { return null; }
    }
    /// <summary>A step tried again for a moment when the file's held by something else (a backup, a virus scan).</summary>
    static void Patiently(Action step)
    {
        for (int i = 0; ; i++)
        {
            try { step(); return; }
            catch (Exception e) when ((e is IOException or UnauthorizedAccessException) && i < 20) { Thread.Sleep(50); }
        }
    }
    /// <summary>Written whole to a file beside it and onto the disk, then put in place in one step: a power cut
    /// leaves the index as it was or as it is now, never empty or half there.</summary>
    static void Store(string path, Manifest m)
    {
        var tmp = path + ".tmp";
        var bytes = JsonSerializer.SerializeToUtf8Bytes(m);
        Patiently(() => { using var f = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None); f.Write(bytes); f.Flush(true); });
        Patiently(() => System.IO.File.Move(tmp, path, true));
    }
    void WriteManifest()
    {
        try { Store(ManifestPath, _m!); }
        catch
        {
            _m = null; // (read again from the last one that was written, before anything else is done)
            throw;
        }
    }

    /// <summary>The downloads in a folder with no index: every file named as a download is.</summary>
    static List<string> Found(string dir)
    {
        var names = new List<string>();
        try
        {
            foreach (var f in new DirectoryInfo(dir).EnumerateFiles())
                if (Mine(f.Name)) names.Add(f.Name);
        }
        catch { }
        return names;
    }
    /// <summary>Every unfinished download in a folder deleted (as the app starts: none is being fetched yet).</summary>
    static void Sweep(string dir)
    {
        try { foreach (var f in Directory.EnumerateFiles(dir, "*" + PART)) TryDelete(f); }
        catch { }
    }

    /// <summary>The index for the folder now chosen. Under _mlock.</summary>
    Manifest Current()
    {
        var dir = Dir;
        if (_m == null)
        {
            _m = Load(ManifestPath);
            // (once, as the app starts - nothing is being fetched yet: the unfinished files a crash left behind,
            // in the download folder and, if the index is for another, the ones it noted there. Nothing else
            // would ever clear them, and they can be large.)
            if (!_swept)
            {
                _swept = true;
                Sweep(dir);
                if (_m != null && _m.Parts.Count > 0)
                {
                    foreach (var name in _m.Parts)
                        if (PartName(name) && _m.Folder.Length > 0) TryDelete(Path.Combine(_m.Folder, name));
                    _m.Parts = new();
                    WriteManifest();
                }
            }
            if (_m?.Moving != null) Recover(SameFolder(dir, _m.Moving.To));    // (a folder change cut short)
        }
        if (_m != null && SameFolder(_m.Folder, dir))
        {
            if (_m.V >= MANIFEST_V) return _m;
            _m.Names = _m.Names.Where(Mine).Union(Found(dir)).Distinct().ToList();
            _m.V = MANIFEST_V;
            WriteManifest();
            return _m;
        }
        _m = new Manifest { Folder = Norm(dir), Names = Found(dir), V = MANIFEST_V };
        WriteManifest();
        return _m;
    }

    bool Owns(string rk) { lock (_mlock) return Current().Names.Contains(rk); }
    void Own(string rk, bool yes)
    {
        lock (_mlock)
        {
            var m = Current();
            if (yes == m.Names.Contains(rk)) return;
            if (yes) m.Names.Add(rk); else m.Names.Remove(rk);
            WriteManifest();
        }
    }

    /// <summary>Whether a file starts the way an audio file does (FLAC, MP3/ID3, MPEG/AAC frames, MP4/M4A/M4B,
    /// Ogg/Opus, WAV, AIFF, WMA): what an older app's downloads in a folder of the person's choosing are taken by.</summary>
    public static bool LooksLikeAudio(string path)
    {
        var b = new byte[12];
        int n;
        try { using var s = System.IO.File.OpenRead(path); n = s.ReadAtLeast(b, b.Length, false); }
        catch { return false; }
        bool At(int i, string ascii) => n >= i + ascii.Length && ascii.Select((c, k) => b[i + k] == c).All(x => x);
        return At(0, "fLaC") || At(0, "ID3") || At(0, "OggS") || At(4, "ftyp")
            || (At(0, "RIFF") && At(8, "WAVE")) || (At(0, "FORM") && (At(8, "AIFF") || At(8, "AIFC")))
            || (n >= 4 && b[0] == 0x30 && b[1] == 0x26 && b[2] == 0xB2 && b[3] == 0x75)   // (ASF: WMA)
            || (n >= 2 && b[0] == 0xFF && (b[1] & 0xE0) == 0xE0);                         // (an MPEG or AAC frame)
    }

    public void Save(string rk, string quality)
    {
        lock (_mlock)
        {
            if (!Safe(rk)) { _states[rk] = "error:Error:bad track"; return; }
            // (already on its way. Asked for again after a Cancel means it's wanted after all, or it was dropped
            // quietly and never fetched: audit 2026-11-30, 14. A cancel not acted on yet - it was still waiting
            // its turn - is taken back. One the downloader has just acted on, the song still down as "running"
            // while it stops, is noted: it goes back in the queue once it has stopped (Run). Under _clock, as
            // the downloader's own look at the cancel is, so it's always one or the other.)
            lock (_clock)
            {
                if (_states.TryGetValue(rk, out var now) && (now == "queued" || now == "running"))
                {
                    if (_stopping.Contains(rk)) _again[rk] = quality; else _cancelled.TryRemove(rk, out _);
                    return;
                }
            }
            var have = File(rk);
            if (have != null) { _states[rk] = "done:" + new FileInfo(have).Length; return; }
            lock (_clock) { _cancelled.TryRemove(rk, out _); _again.Remove(rk); _states[rk] = "queued"; }
            Interlocked.Increment(ref _pending);
        }
        Changed?.Invoke();
        _queue.Add((rk, quality));
    }
    public void SaveAll(string json, string quality)
    {
        string[]? a; try { a = JsonSerializer.Deserialize<string[]>(json); } catch { return; }
        foreach (var rk in a ?? []) Save(rk, quality);
    }

    // ---- cancelled, and asked for again while it stops (audit 2026-11-30, 14; all under _clock)
    readonly object _clock = new();
    readonly HashSet<string> _stopping = new();             // cancelled, and the downloader is stopping it now
    readonly Dictionary<string, string> _again = new();     // ...and asked for again meanwhile: rk -> quality
    /// <summary>The downloader's look at whether a song's been cancelled (it then stops it, by throwing).</summary>
    bool Taken(string rk)
    {
        lock (_clock)
        {
            if (!_cancelled.TryRemove(rk, out _)) return false;
            _stopping.Add(rk);
            return true;
        }
    }

    // ---- held for a folder change (MoveTo; all under _hlock)
    // The downloader stops what it's fetching (its unfinished file is deleted, as for any try that ends) and
    // waits; the queue is kept. After the change it carries on, in the folder chosen now, the one it was
    // fetching from its start.
    readonly object _hlock = new();
    volatile bool _hold;        // a folder change wants the downloader out of the folder
    bool _busy;                 // the downloader is on a song (not waiting for the queue, or held)
    sealed class HeldException : Exception { }
    void Enter() { lock (_hlock) { while (_hold) Monitor.Wait(_hlock); _busy = true; } }
    void Leave() { lock (_hlock) { _busy = false; Monitor.PulseAll(_hlock); } }
    void Hold()
    {
        lock (_hlock)
        {
            if (_hold) throw new InvalidOperationException("The download folder is being changed already");
            _hold = true;
            long until = Environment.TickCount64 + 30_000;
            while (_busy)
            {
                long left = until - Environment.TickCount64;
                if (left <= 0)
                {
                    _hold = false; Monitor.PulseAll(_hlock);
                    throw new InvalidOperationException("The downloads couldn't be paused just now: try again in a moment, or cancel them first");
                }
                Monitor.Wait(_hlock, (int)left);
            }
        }
    }
    void Release() { lock (_hlock) { _hold = false; Monitor.PulseAll(_hlock); } }

    void Run()
    {
        foreach (var (rk, quality) in _queue.GetConsumingEnumerable())
        {
            try
            {
                while (true)
                {
                    Enter();                                // (waits out a folder change)
                    try
                    {
                        if (Taken(rk)) throw new OperationCanceledException();
                        _states[rk] = "running";
                        _states[rk] = "done:" + FetchWithRetries(rk, quality);
                        break;
                    }
                    catch (HeldException) { }               // (stopped for a folder change: again, after it)
                    finally { Leave(); }
                }
            }
            catch (OperationCanceledException)
            {
                At("stopping");
                lock (_clock)
                {
                    _stopping.Remove(rk);
                    if (_again.Remove(rk, out var q))       // (asked for again while it was stopping: back in the queue)
                    {
                        _states[rk] = "queued";
                        Interlocked.Increment(ref _pending);
                        _queue.Add((rk, q));
                    }
                    else _states[rk] = "error:AbortError:stopped";
                }
            }
            catch (FullException) { _states[rk] = "error:QuotaExceededError:storage full"; }
            catch (Exception e) { _states[rk] = "error:Error:" + e.Message.Replace('\n', ' '); }
            finally { Interlocked.Decrement(ref _pending); Changed?.Invoke(); }
        }
    }

    sealed class FullException : IOException { }
    sealed class StatusException(int code) : IOException($"HTTP {code}")
    {
        public bool Passing => code >= 500 || code == 408 || code == 429;
        public int Code => code;
    }

    long FetchWithRetries(string rk, string quality)
    {
        // (fetched under a made-up name, noted in the index, and given its own once it's whole)
        var partName = Guid.NewGuid().ToString("N") + PART;
        var part = Path.Combine(Dir, partName);
        lock (_mlock) { Current().Parts.Add(partName); WriteManifest(); }   // (noted first: cleared up if the app dies)
        try
        {
            using (new FileStream(part, FileMode.CreateNew, FileAccess.Write, FileShare.None)) { }
            int tries = 0; DateTime awaySince = default; bool signedAgain = false;
            while (true)
            {
                try { return Fetch(rk, quality, part); }
                catch (StatusException e) when (e.Code == 401 && !signedAgain)
                {
                    signedAgain = true;                // (the cookie read afresh from the page: once)
                    _cookie(true);
                }
                catch (Exception e) when (e is IOException or HttpRequestException or TaskCanceledException)
                {
                    if (e is FullException || e is StatusException { Passing: false }) throw;
                    if (!ServerUp())
                    {
                        if (awaySince == default) awaySince = DateTime.UtcNow;
                        WaitingForServer = true;
                        try { while (DateTime.UtcNow < awaySince + SERVER_WAIT && !ServerUp()) Pause(rk, 5000); }
                        finally { WaitingForServer = false; }
                        if (ServerUp()) continue;
                        throw;
                    }
                    awaySince = default;
                    if (++tries >= TRIES) throw;
                    Pause(rk, Math.Min(30_000, 2000 << (tries - 1)));
                }
            }
        }
        finally
        {
            TryDelete(part);
            try { lock (_mlock) { if (Current().Parts.Remove(partName)) WriteManifest(); } }
            catch { /* (still noted: there's no such file to delete at the next start, and the note goes then) */ }
        }
    }

    static void TryDelete(string f) { try { System.IO.File.Delete(f); } catch { } }

    void Pause(string rk, int ms)
    {
        var until = DateTime.UtcNow.AddMilliseconds(ms);
        while (DateTime.UtcNow < until)
        {
            if (Taken(rk)) throw new OperationCanceledException();
            if (_hold) throw new HeldException();
            Thread.Sleep(250);
        }
    }

    bool ServerUp()
    {
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, _base() + "/api/status");
            var c = _cookie(false); if (c != null) req.Headers.Add("Cookie", c);
            using var cts = new CancellationTokenSource(8000);
            using var r = _http.Send(req, cts.Token);
            return (int)r.StatusCode < 500;
        }
        catch { return false; }
    }

    long FreeSpace(string dir) { try { return new DriveInfo(Path.GetPathRoot(Path.GetFullPath(dir))!).AvailableFreeSpace; } catch { return long.MaxValue; } }

    public static string Mp3Query(string q) =>
        "fmt=mp3&kbps=" + (new[] { "320", "256", "192", "128", "96" }.Contains(q) ? q : "320");

    /// <summary>How long the server may send nothing before a try is given up (2 minutes: converting to MP3 takes
    /// a few seconds before anything comes). Shorter in a self-test only.</summary>
    internal TimeSpan Quiet = TimeSpan.FromMinutes(2);

    /// <summary>Waits for one step of a download - the answer starting, or the next piece of the song - looking
    /// every quarter second at whether the download's been cancelled, and whether the server has sent nothing for
    /// too long (Quiet), and whether the folder is being changed (MoveTo). In each case the connection is let go
    /// (stop) and this returns at once by throwing: cancelled as any cancel, gone quiet as a failed try, which is
    /// tried again like one cut off, and held for a folder change to be started again after it.
    ///
    /// (audit 2026-11-30, 9: the 2 minutes used to be a timer on the token given to a plain Read, which takes no
    /// notice of it once the answer has started. A server that stopped sending without closing held the one
    /// download thread for good: nothing more downloaded, Cancel did nothing, and Change Folder was refused
    /// because a download was still going, until the app was closed.)</summary>
    T Await<T>(Task<T> step, string rk, CancellationTokenSource stop)
    {
        long until = Environment.TickCount64 + (long)Quiet.TotalMilliseconds;
        while (!step.IsCompleted)
        {
            if (Task.WaitAny([step], 250) == 0) break;      // (done, or failed: said by GetResult below)
            bool cancelled = Taken(rk), held = !cancelled && _hold;
            if (!cancelled && !held && Environment.TickCount64 < until) continue;
            try { stop.Cancel(); } catch { }
            // (whatever the step comes to now, nobody is waiting for it: an answer that arrived after all is closed)
            step.ContinueWith(t => { if (t.Status == TaskStatus.RanToCompletion) (t.Result as IDisposable)?.Dispose(); else _ = t.Exception; },
                TaskScheduler.Default);
            if (cancelled) throw new OperationCanceledException();
            if (held) throw new HeldException();
            throw new IOException("the server stopped sending");
        }
        return step.GetAwaiter().GetResult();
    }

    long Fetch(string rk, string quality, string part)
    {
        var dir = Dir;
        if (FreeSpace(dir) < KEEP_FREE) throw new FullException();
        long had = System.IO.File.Exists(part) ? new FileInfo(part).Length : 0;
        var url = $"{_base()}/api/stream/{rk}" + (quality != "original" ? $"?{Mp3Query(quality)}&whole=1" : "");
        using var req = new HttpRequestMessage(HttpMethod.Get, url);
        var c = _cookie(false); if (c != null) req.Headers.Add("Cookie", c);
        // (a download, wanted whole: a song the server converts as it sends has no length to check it by, so the
        // server then sends it in chunks and only ends them properly once the conversion really finished. Cut
        // short, the reading below fails instead of ending as if that were all: audit 2026-11-30, 8. A server
        // from before that takes no notice, and it's as it was.)
        req.Headers.Add("X-StormAmp-Whole", "1");
        if (had > 0) req.Headers.Range = new RangeHeaderValue(had, null);
        // (converting to MP3 takes a few seconds before anything comes: up to 2 minutes for the answer to start,
        // and between one piece of the song and the next: Await)
        using var cts = new CancellationTokenSource();
        using var r = Await(_http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, cts.Token), rk, cts);
        int code = (int)r.StatusCode;
        if (code == 416) { System.IO.File.Open(part, FileMode.Truncate).Dispose(); throw new IOException("couldn't carry on: starting again"); }
        if (code is < 200 or > 299) throw new StatusException(code);
        bool resumed = had > 0 && code == 206;
        if (resumed && r.Content.Headers.ContentRange?.From != had) { System.IO.File.Open(part, FileMode.Truncate).Dispose(); throw new IOException("carried on from the wrong place: starting again"); }
        long n = resumed ? had : 0;
        long expect = r.Content.Headers.ContentLength is long len and > 0 ? len + (resumed ? had : 0) : -1;
        try
        {
            using (var inp = r.Content.ReadAsStream(cts.Token))
            using (var outp = new FileStream(part, resumed ? FileMode.Append : FileMode.Create, FileAccess.Write, FileShare.None))
            {
                var buf = new byte[64 * 1024];
                while (true)
                {
                    int k = Await(inp.ReadAsync(buf, 0, buf.Length, cts.Token), rk, cts);
                    if (k <= 0) break;
                    outp.Write(buf, 0, k);
                    n += k;
                    if (Taken(rk)) throw new OperationCanceledException();
                    if (_hold) throw new HeldException();
                    if (n % (16L * 1024 * 1024) < k && FreeSpace(dir) < KEEP_FREE) throw new FullException();
                }
            }
        }
        catch (Exception e) when (expect < 0 && (e is IOException || e is HttpRequestException))
        {
            // (no length stated: it's being converted as it's sent, and can't be carried on from part way. What
            // came is thrown away, so the next try asks for it from the start, with no Range)
            try { System.IO.File.Open(part, FileMode.Truncate).Dispose(); } catch { }
            throw;
        }
        if (n == 0) throw new IOException("empty file");
        if (expect > 0 && n != expect) throw new IOException($"cut short ({n} of {expect} bytes)");
        // (under its own name. A file of that name there already that's in the index is an older copy of it, and is
        // replaced; one that isn't is someone else's, and is left as it is: this download fails instead, audit L15.
        // It goes in the index before the file is given its name (2026-11-27: it was after, so when the index
        // couldn't be written, or the app closed in between, the file was left there unknown and every later try
        // took it for someone else's). A name in the index with no file is let go by Files().)
        lock (_mlock)
        {
            var dst = Path.Combine(dir, rk);
            bool there = System.IO.File.Exists(dst), mine = Owns(rk);
            if (Directory.Exists(dst) || (there && !mine)) throw new ClashException(rk);
            Own(rk, true);
            try
            {
                At("owned");
                System.IO.File.Move(part, dst, there);
            }
            catch (Exception e) when (e is not Stopped)
            {
                if (!mine) try { Own(rk, false); } catch { /* (no file of that name: let go by Files()) */ }
                throw;
            }
        }
        return n;
    }
    /// <summary>A file of a download's name in the download folder that StormAmp didn't make (not retried: it stays so).</summary>
    sealed class ClashException(string rk) : Exception($"There's a file called {rk} in the download folder that isn't one of StormAmp's downloads: it's been left as it is. Move it out of that folder, then download again.");

    /// <summary>"running" (or waiting its turn), "done:&lt;size&gt;", "error:&lt;name&gt;:&lt;message&gt;", or "" if never
    /// asked for. Once finished, the answer is given once.</summary>
    public string Status(string rk)
    {
        if (!_states.TryGetValue(rk, out var s)) return "";
        if (s == "queued") return "running";
        if (s != "running") _states.TryRemove(rk, out _);
        return s;
    }
    public string Statuses(string json)
    {
        string[]? rks; try { rks = JsonSerializer.Deserialize<string[]>(json); } catch { return "{}"; }
        var o = new Dictionary<string, string>();
        foreach (var rk in rks ?? []) { var s = Status(rk); if (s != "running") o[rk] = s; }
        return JsonSerializer.Serialize(o);
    }
    public void Cancel(string rk) { if (_states.TryGetValue(rk, out var s) && (s == "running" || s == "queued")) _cancelled[rk] = 1; }
    public void CancelMany(string json)
    {
        string[]? rks; try { rks = JsonSerializer.Deserialize<string[]>(json); } catch { return; }
        foreach (var rk in rks ?? []) Cancel(rk);
    }
    public void CancelAll() { foreach (var (rk, s) in _states) if (s == "running" || s == "queued") _cancelled[rk] = 1; }
    /// <summary>A download deleted: only one StormAmp made (in the manifest); any other name is refused.</summary>
    public bool Delete(string rk)
    {
        lock (_mlock)
        {
            if (!Safe(rk)) return false;
            try
            {
                if (!Owns(rk)) return false;
                var f = Path.Combine(Dir, rk);
                if (System.IO.File.Exists(f)) System.IO.File.Delete(f);
            }
            catch { return false; }             // (in use, or the folder away)
            Own(rk, false);
            return true;
        }
    }

    /// <summary>The downloads that are there now. One in the index whose file has gone from the folder - deleted
    /// by hand - is taken out of the index (2026-11-21). Not when the folder itself can't be reached (a drive
    /// that's away for now: Dir throws, or the folder isn't there): then the index is left as it is.</summary>
    List<(string rk, FileInfo f)> Files()
    {
        try
        {
            lock (_mlock)
            {
                var dir = _dir();
                if (!Directory.Exists(dir)) return [];
                var m = Current();
                var all = m.Names.Where(Safe).Select(rk => (rk, f: new FileInfo(Path.Combine(dir, rk)))).ToList();
                var gone = all.Where(x => !x.f.Exists).Select(x => x.rk).ToHashSet();
                if (gone.Count > 0 && Directory.Exists(dir))
                {
                    m.Names.RemoveAll(gone.Contains);
                    WriteManifest();
                }
                return all.Where(x => x.f.Exists).ToList();
            }
        }
        catch { return []; }
    }
    public string Saved() => JsonSerializer.Serialize(Files().Select(x => x.rk));
    public string SavedSizes() => JsonSerializer.Serialize(Files().ToDictionary(x => x.rk, x => x.f.Length));
    public long Free() => Math.Max(0, FreeSpace(_dir()) - KEEP_FREE);

    /// <summary>The downloads moved to another folder (Download Folder › Change): only the files in the index are.
    /// With downloads going or waiting their turn (audit 2026-11-30, 9: it was refused then, and a server that
    /// had gone quiet could keep it refused for a long time), the downloader is held first: it stops what it's
    /// fetching, the queue is kept, and after the change it carries on in the new folder. <paramref name="chosen"/> puts the new folder in the settings, once
    /// every file is there. Returns how many moved, or throws with everything put back.
    ///
    /// What it's about to do is written in the index first (Moving): each file's made-up name in the new folder.
    /// Each file goes to the made-up name, then to its own. Cut short at any point, the next start (Recover) knows
    /// from those names alone where each file is: back they all go if the settings still say the old folder, on
    /// to their own names if they say the new one.</summary>
    public int MoveTo(string to, Action? chosen = null)
    {
        Hold();                 // (before _mlock: the downloader needs that to clear up what it was fetching)
        try { return MoveHeld(to, chosen); }
        finally { Release(); }
    }
    int MoveHeld(string to, Action? chosen)
    {
        lock (_mlock)
        {
            var from = _dir();
            if (!Directory.Exists(from) && Away(from) && !SameFolder(from, to))
            {
                // (the folder chosen now is away - its drive not back - so nothing can be moved: the new one is chosen
                // all the same, as they asked, and nothing is made or deleted in the old one. Its downloads are taken
                // up again if it's chosen again by hand, as for any folder with no index.)
                Directory.CreateDirectory(to);
                chosen?.Invoke();
                return 0;
            }
            var m = Current();
            Directory.CreateDirectory(to);
            if (SameFolder(Dir, to)) return 0;
            var files = Files();
            // (never over a file already in the new folder: that one isn't in the index, so isn't StormAmp's to
            // replace, audit L15. Said before anything moves.)
            var clash = files.Where(x => System.IO.File.Exists(Path.Combine(to, x.rk)) || Directory.Exists(Path.Combine(to, x.rk))).Select(x => x.rk).ToList();
            if (clash.Count > 0)
                throw new IOException($"That folder already has files named as downloads here ({string.Join(", ", clash.Take(5))}{(clash.Count > 5 ? ", …" : "")}), " +
                                      "so nothing was moved: choose an empty folder, or move those files out of it first");
            var mv = new Move { To = Norm(to) };
            foreach (var (rk, f) in files)
                mv.Files[rk] = new Step { Part = Guid.NewGuid().ToString("N") + PART, Size = f.Length };
            m.Moving = mv;
            WriteManifest();
            try
            {
                foreach (var (rk, f) in files)
                {
                    var part = Path.Combine(to, mv.Files[rk].Part);
                    System.IO.File.Move(f.FullName, part, false);
                    At("moved");
                    System.IO.File.Move(part, Path.Combine(to, rk), false);   // (one put there since: fails, and all goes back)
                    At("named");
                }
                At("before-settings");
                chosen?.Invoke();
                At("after-settings");
            }
            catch (Exception e) when (e is not Stopped)
            {
                try { if (_m == null) _m = Load(ManifestPath); if (_m?.Moving != null) Recover(false); }
                catch { /* (the note of it is still in the index: put right at the next start) */ }
                throw;
            }
            Recover(true);
            return mv.Files.Count;
        }
    }

    /// <summary>A folder change finished (forward: the settings say the new folder) or undone (they say the old one,
    /// or it failed), from what the index says of it. Each file is where its names say: still in the old folder
    /// (not moved: any part of a copy at its made-up name is deleted); at its made-up name in the new folder; or at
    /// its own name there, the size it was. A file that can't be moved is left where it is. Under _mlock, with _m
    /// the index that has Moving.</summary>
    void Recover(bool forward)
    {
        var m = _m!; var mv = m.Moving!;
        var next = new Manifest { Folder = Norm(mv.To), V = MANIFEST_V };
        foreach (var (rk, st) in mv.Files)
        {
            try
            {
                if (!Safe(rk)) continue;
                var src = Path.Combine(m.Folder, rk);
                var dst = Path.Combine(mv.To, rk);
                var part = PartName(st.Part) ? Path.Combine(mv.To, st.Part) : null;
                if (System.IO.File.Exists(src)) { if (part != null) TryDelete(part); continue; }     // not moved
                if (part != null && System.IO.File.Exists(part))
                {
                    // (a file of its name in the new folder isn't one of these: never put over, and this one goes
                    // back to the old folder instead, kept whole, audit L15)
                    if (!forward || System.IO.File.Exists(dst) || Directory.Exists(dst)) { System.IO.File.Move(part, src, false); continue; }
                    System.IO.File.Move(part, dst, false);
                }
                else if (!System.IO.File.Exists(dst) || new FileInfo(dst).Length != st.Size) continue;    // (gone, or not it)
                else if (!forward) { System.IO.File.Move(dst, src, false); continue; }
                next.Names.Add(rk);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { /* (left where it is) */ }
        }
        if (forward) _m = next; else m.Moving = null;
        WriteManifest();
    }
}
