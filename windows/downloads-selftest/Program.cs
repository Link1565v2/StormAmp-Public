using System.Net;
using System.Text;
using StormAmpPlayer;

// The Windows app's downloads (StormAmpPlayer/Downloads.cs, the real file) in temporary folders, with a stand-in
// for the server. The rules being checked are at the top of that file's index section: the download folder is
// StormAmp's own, the index says what's in it, and only what's in the index is ever listed, moved or deleted.
//   dotnet run -c Release      (in this folder; not part of tests\run_all.py)
Scenarios.Run();
Console.WriteLine("Windows download self-test passed");

static class Scenarios
{
    static void Check(bool ok, string step) { if (!ok) throw new Exception(step); }
    static void Fetch(Downloads d, string rk)
    {
        d.Save(rk, "original");
        Check(SpinWait.SpinUntil(() => d.Pending == 0, 10000) && d.Status(rk).StartsWith("done:"), "downloaded " + rk);
    }
    static void In(Action<DirectoryInfo> body)
    {
        var root = Directory.CreateTempSubdirectory("stormamp-downloads-");
        try { Settings.DataDir = root.FullName; body(root); }
        finally { root.Delete(true); }
    }
    static string Index(DirectoryInfo root) => Path.Combine(root.FullName, "downloads.json");
    static Downloads Open(Func<string> dir) => new(() => "http://unused.invalid", _ => null, dir, new Audio());

    public static void Run()
    {
        // the everyday: a download is in the index, listed, served, deleted; anything else there is left alone
        In(root =>
        {
            var dir = root.CreateSubdirectory("downloads").FullName;
            File.WriteAllText(Path.Combine(dir, "README"), "not audio, not a download's name");
            File.WriteAllText(Path.Combine(dir, "FieldRecording"), "ID3 audio, but not a download's name");
            File.WriteAllText(Path.Combine(dir, "17"), "ID3 an older download");       // (no index yet: taken up)
            File.WriteAllText(Path.Combine(dir, "18"), "a damaged download: not audio at all");
            File.WriteAllText(Path.Combine(dir, "19.stormamp-part"), "an older version's unfinished download");
            var d = Open(() => dir);
            // (named as a download, so listed whatever is in it: the page keeps or deletes it, and nothing of
            // StormAmp's sits in the folder unlisted)
            Check(d.Saved() == "[\"17\",\"18\"]", "with no index: every file named as a download is taken up, and nothing else");
            Check(!File.Exists(Path.Combine(dir, "19.stormamp-part")), "an unfinished download from before is cleared at the start");
            Check(d.Delete("18") && d.Saved() == "[\"17\"]", "the damaged one can be deleted like any other");
            Fetch(d, "42");
            Check(d.File("42") == Path.Combine(dir, "42") && File.ReadAllText(d.File("42")!) == Audio.Content, "a download, under its own name");
            Check(d.Saved() == "[\"17\",\"42\"]" && d.SavedSizes().Contains("\"42\":" + Audio.Content.Length), "listed, with its size");
            Check(!d.Delete("README") && !d.Delete("FieldRecording") && d.File("FieldRecording") == null, "what isn't in the index can't be deleted or served");
            Check(d.Delete("42") && !File.Exists(Path.Combine(dir, "42")) && d.Saved() == "[\"17\"]", "a download deleted");
            Check(File.Exists(Path.Combine(dir, "README")) && File.Exists(Path.Combine(dir, "FieldRecording")), "the rest untouched");
            Check(Directory.GetFiles(dir, "*.stormamp-part").Length == 0, "no unfinished file left by a finished download");
        });

        // a download deleted by hand is taken out of the index; with the folder away, the index is left alone
        In(root =>
        {
            var drive = root.CreateSubdirectory("drive").FullName;                      // (stands in for the drive it's on)
            var dir = Directory.CreateDirectory(Path.Combine(drive, "downloads")).FullName;
            var d = Open(() => dir);
            Fetch(d, "42"); Fetch(d, "43");
            File.Delete(Path.Combine(dir, "42"));
            Check(d.Saved() == "[\"43\"]" && !File.ReadAllText(Index(root)).Contains("\"42\""), "deleted by hand: out of the list and the index");
            Fetch(d, "42");
            Check(d.Saved() == "[\"43\",\"42\"]", "and it can be downloaded again");
            var real = dir;
            Directory.Move(drive, drive + "-unplugged");                                // (the folder can't be reached)
            Check(Open(() => real).Saved() == "[]" && File.ReadAllText(Index(root)).Contains("\"43\""), "the folder away: nothing listed, the index kept");
            // (neither the folder nor the one it's in - a drive not back yet: it's never made again empty, which
            // would leave an index for an empty folder and forget every download, audit L15)
            var away = Open(() => real);
            Check(away.File("43") == null && !away.Delete("43") && away.Where == real && !Directory.Exists(real), "the folder away: nothing served or deleted, and it isn't made");
            away.Save("44", "original");
            Check(SpinWait.SpinUntil(() => away.Pending == 0, 10000) && away.Status("44").StartsWith("error:") && !Directory.Exists(real), "a download then fails, saying so, and doesn't make it either");
            Check(away.Free() >= 0 && File.ReadAllText(Index(root)).Contains("\"43\""), "the index still kept");
            Directory.Move(drive + "-unplugged", drive);
            Check(Open(() => real).Saved() == "[\"43\",\"42\"]", "back again: all there");
        });

        // the download folder deleted by hand, the folder it was in still there: that's not a drive away, so it's
        // made again and downloading carries on (2026-11-27: every download failed, asking after its drive)
        In(root =>
        {
            var dir = root.CreateSubdirectory("downloads").FullName;
            var d = Open(() => dir);
            Fetch(d, "42");
            Directory.Delete(dir, true);
            Check(d.Saved() == "[]", "the folder deleted by hand: nothing listed");
            d.Save("43", "original");
            Check(SpinWait.SpinUntil(() => d.Pending == 0, 10000), "a download after that finished trying");
            var st = d.Status("43");
            Check(st.StartsWith("done:"), "and it worked, the folder made again: " + st);
            Check(File.Exists(Path.Combine(dir, "43")) && d.Saved() == "[\"43\"]" && !File.ReadAllText(Index(root)).Contains("\"42\""),
                  "the new download listed; the one deleted with the folder out of the index");
            Fetch(d, "42");
            Directory.Delete(dir, true);
            d = Open(() => dir);                                                        // (the same, found as the app starts)
            Fetch(d, "44");
            Check(d.Saved() == "[\"44\"]", "deleted while the app was closed: made again too, and only the new download listed");
        });

        // the index can't be written as a download finishes (something else has it open): whatever comes of that
        // try, no file of the download's name is left that the index doesn't know, so trying again works
        // (2026-11-27: the file was named first, so it stayed, and every later try took it for someone else's)
        In(root =>
        {
            var dir = root.CreateSubdirectory("downloads").FullName;
            var d = Open(() => dir);
            Fetch(d, "42");
            FileStream? held = null; int asked = 0;
            Audio.During = req =>
            {
                if (!req.RequestUri!.AbsolutePath.EndsWith("/api/stream/44")) return;
                if (++asked == 1) held = new FileStream(Index(root), FileMode.Open, FileAccess.Read, FileShare.Read);
                else { held?.Dispose(); held = null; }                                  // (a second try: let go by then)
            };
            try
            {
                d.Save("44", "original");
                Check(SpinWait.SpinUntil(() => d.Pending == 0, 60000), "the download finished trying");
            }
            finally { Audio.During = null; held?.Dispose(); }
            Check(asked >= 1, "(the index was held as it finished)");
            d.Status("44");
            Check(!File.Exists(Path.Combine(dir, "44")) || d.File("44") != null, "no file of its name left that the index doesn't know");
            Fetch(d, "44");
            Check(d.Saved() == "[\"42\",\"44\"]" && File.ReadAllText(d.File("44")!) == Audio.Content, "trying again works");
            // (the app closed between the index being written and the file being given its name)
            d.StopAt = at => { if (at == "owned") throw new Downloads.Stopped(); };
            d.Save("45", "original");
            Check(SpinWait.SpinUntil(() => d.Pending == 0, 10000) && d.Status("45").StartsWith("error:"), "stopped as it was named");
            d.StopAt = null;
            d = Open(() => dir);
            Check(d.File("45") == null && d.Saved() == "[\"42\",\"44\"]" && !File.ReadAllText(Index(root)).Contains("\"45\""), "in the index with no file: let go");
            Check(Directory.GetFiles(dir, "*.stormamp-part").Length == 0, "nothing unfinished left");
            Fetch(d, "45");
            // (and one that really is someone else's still isn't replaced, nor put in the index)
            File.WriteAllText(Path.Combine(dir, "46"), "the person's own file");
            d.Save("46", "original");
            Check(SpinWait.SpinUntil(() => d.Pending == 0, 10000), "the download finished trying");
            var st = d.Status("46");
            Check(st.StartsWith("error:") && st.Contains("isn't one of StormAmp's"), "someone else's file: it fails, saying why: " + st);
            Check(File.ReadAllText(Path.Combine(dir, "46")) == "the person's own file" && d.File("46") == null && !d.Saved().Contains("46")
                  && !File.ReadAllText(Index(root)).Contains("\"46\""), "left as it was, and not taken up");
        });

        // a first run: the folder isn't there yet, and is made
        In(root =>
        {
            var dir = Path.Combine(root.FullName, "not-made-yet");
            var d = Open(() => dir);
            Fetch(d, "42");
            Check(File.Exists(Path.Combine(dir, "42")), "a first run: the folder made, and the download in it");
        });

        // a file of a download's name that isn't StormAmp's (put there after the index was made): never replaced
        In(root =>
        {
            var dir = root.CreateSubdirectory("downloads").FullName;
            var d = Open(() => dir);
            Fetch(d, "42");
            File.WriteAllText(Path.Combine(dir, "44"), "the person's own file, named like a download");
            d.Save("44", "original");
            Check(SpinWait.SpinUntil(() => d.Pending == 0, 10000), "the download finished trying");
            var st = d.Status("44");
            Check(st.StartsWith("error:") && st.Contains("isn't one of StormAmp's"), "it fails, saying why: " + st);
            Check(File.ReadAllText(Path.Combine(dir, "44")) == "the person's own file, named like a download", "and the file is left as it was");
            Check(d.File("44") == null && d.Saved() == "[\"42\"]" && Directory.GetFiles(dir, "*.stormamp-part").Length == 0, "not taken up, nothing left over");
        });

        // the index lost, or an older version's: made again from the downloads in the folder, and nothing else
        In(root =>
        {
            var dir = root.CreateSubdirectory("downloads").FullName;
            File.WriteAllText(Path.Combine(dir, "FieldRecording"), "ID3 not a download");
            var d = Open(() => dir);
            Fetch(d, "42"); Fetch(d, "abs-7-book");
            foreach (var lost in new[] { "", "{", null })
            {
                if (lost == null) File.Delete(Index(root)); else File.WriteAllText(Index(root), lost);
                d = Open(() => dir);
                Check(d.File("42") != null && d.File("abs-7-book") != null && d.File("FieldRecording") == null, "the index lost: the downloads are known again");
            }
            // (1.0.17 listed every file that started like audio; 1.0.18 could have an empty list not yet claimed)
            File.WriteAllText(Index(root), "{\"Folder\":" + System.Text.Json.JsonSerializer.Serialize(dir) + ",\"Names\":[\"FieldRecording\"],\"Unclaimed\":true,\"V\":2}");
            d = Open(() => dir);
            Check(d.Saved().Contains("\"42\"") && d.Saved().Contains("abs-7-book") && !d.Saved().Contains("FieldRecording") && !d.Delete("FieldRecording"),
                  "an older version's index: the downloads taken up, what was never one let go");
            Check(File.Exists(Path.Combine(dir, "FieldRecording")), "and it's untouched");
        });

        // another folder chosen by hand (the settings edited, or lost): each folder's downloads are its own
        In(root =>
        {
            var a = root.CreateSubdirectory("a").FullName;
            var b = root.CreateSubdirectory("b").FullName;
            var dir = a;
            var d = Open(() => dir);
            Fetch(d, "42");
            dir = b;
            d = Open(() => dir);
            Check(d.Saved() == "[]" && File.Exists(Path.Combine(a, "42")), "another folder: nothing listed, nothing touched");
            Fetch(d, "7");
            dir = a;
            Check(Open(() => dir).Saved() == "[\"42\"]", "back to the first folder: its downloads");
        });

        // an unfinished file noted in the index (the app died mid-download) is cleared at the next start; nothing else is
        In(root =>
        {
            var dir = root.CreateSubdirectory("downloads").FullName;
            var d = Open(() => dir);
            Fetch(d, "42");
            var node = System.Text.Json.Nodes.JsonNode.Parse(File.ReadAllText(Index(root)))!;
            node["Parts"] = new System.Text.Json.Nodes.JsonArray("dead.stormamp-part", "..\\outside.stormamp-part", "42");
            File.WriteAllText(Index(root), node.ToJsonString());
            File.WriteAllText(Path.Combine(dir, "dead.stormamp-part"), "left by a crash");
            File.WriteAllText(Path.Combine(dir, "other.stormamp-part"), "not noted: an older version's");
            File.WriteAllText(Path.Combine(root.FullName, "outside.stormamp-part"), "elsewhere");
            d = Open(() => dir);
            Check(d.File("42") != null && !File.Exists(Path.Combine(dir, "dead.stormamp-part")), "a crashed download's unfinished file is cleared");
            Check(!File.Exists(Path.Combine(dir, "other.stormamp-part")), "nor is one this index never noted left behind");
            Check(File.Exists(Path.Combine(root.FullName, "outside.stormamp-part")), "nothing outside the folder is touched");
            Check(!File.ReadAllText(Index(root)).Contains("dead.stormamp-part"), "and its note goes");
        });

        // which folders can be chosen: an empty one, or one that was a download folder
        In(root =>
        {
            var empty = root.CreateSubdirectory("empty").FullName;
            var was = root.CreateSubdirectory("was").FullName;
            File.WriteAllText(Path.Combine(was, "42"), "ID3"); File.WriteAllText(Path.Combine(was, "abs-1-2"), "ID3");
            File.WriteAllText(Path.Combine(was, "x.stormamp-part"), ""); File.WriteAllText(Path.Combine(was, "desktop.ini"), "");
            var files = root.CreateSubdirectory("files").FullName;
            File.WriteAllText(Path.Combine(files, "holiday.jpg"), "x");
            var named = root.CreateSubdirectory("named").FullName;
            File.WriteAllText(Path.Combine(named, "FieldRecording"), "ID3");
            var sub = root.CreateSubdirectory("sub").FullName;
            Directory.CreateDirectory(Path.Combine(sub, "42"));
            Check(Downloads.FitFor(empty) && Downloads.FitFor(was) && Downloads.FitFor(Path.Combine(root.FullName, "not-made-yet")), "an empty folder, a new one, or an old download folder: fine");
            Check(!Downloads.FitFor(files) && !Downloads.FitFor(named) && !Downloads.FitFor(sub), "one with anything else in it: not");
        });

        // a folder change: all of it moves; one that fails is put back
        In(root =>
        {
            var dir = root.CreateSubdirectory("downloads").FullName;
            var to = root.CreateSubdirectory("new").FullName;
            File.WriteAllText(Path.Combine(dir, "README"), "left behind");
            var d = Open(() => dir);
            Fetch(d, "42"); Fetch(d, "43");
            try { d.MoveTo(to, () => throw new IOException("the settings couldn't be saved")); throw new Exception("a failed change went through"); }
            catch (IOException e) when (e.Message == "the settings couldn't be saved") { }
            Check(Open(() => dir).Saved() == "[\"42\",\"43\"]" && Directory.GetFiles(to).Length == 0, "a failed folder change: everything back, nothing left there");
            Check(d.MoveTo(to, () => dir = to) == 2 && Open(() => dir).Saved() == "[\"42\",\"43\"]", "moved, and known in the new folder");
            Check(Directory.GetFiles(Path.Combine(root.FullName, "downloads")).Select(Path.GetFileName).SequenceEqual(new[] { "README" }), "only what wasn't a download is left behind");
        });

        // a folder change never puts a file over one already in the new folder: nothing moves, and it says so
        In(root =>
        {
            var from = root.CreateSubdirectory("downloads").FullName;
            var to = root.CreateSubdirectory("new").FullName;
            var dir = from;
            var d = Open(() => dir);
            Fetch(d, "42"); Fetch(d, "43");
            File.WriteAllText(Path.Combine(to, "43"), "ID3 another copy, left there before");
            Check(Downloads.FitFor(to), "(a folder it may be moved to)");
            try { d.MoveTo(to, () => dir = to); throw new Exception("moved over a file already there"); }
            catch (IOException e) when (e.Message.Contains("43")) { }
            Check(dir == from && File.ReadAllText(Path.Combine(to, "43")) == "ID3 another copy, left there before", "nothing replaced, the folder not changed");
            Check(Open(() => dir).Saved() == "[\"42\",\"43\"]" && Directory.GetFiles(to).Length == 1, "and nothing moved");
        });

        // a folder change with the folder away (its drive not back): the new one chosen, nothing made in the old one
        In(root =>
        {
            var drive = root.CreateSubdirectory("drive").FullName;
            var from = Directory.CreateDirectory(Path.Combine(drive, "downloads")).FullName;
            var to = Path.Combine(root.FullName, "new");
            var dir = from;
            Fetch(Open(() => dir), "42");
            Directory.Move(drive, drive + "-unplugged");
            Check(Open(() => dir).MoveTo(to, () => dir = to) == 0 && dir == to && Directory.Exists(to) && !Directory.Exists(drive), "the folder away: the new one chosen, nothing made in the old");
            Directory.Move(drive + "-unplugged", drive);
            Check(File.Exists(Path.Combine(from, "42")), "and the old one's downloads still there");
        });

        // the crash log (Crash.cs): beside the settings, saying what went wrong and where
        In(root =>
        {
            var log = Crash.Log(new InvalidOperationException("a test fault"), "test");
            Check(log == Path.Combine(root.FullName, "crash.log"), "crash.log is beside the settings");
            Crash.Log(new IOException("a second one"), "test");
            var text = File.ReadAllText(log);
            Check(text.Contains("(test)") && text.Contains("a test fault") && text.Contains("a second one"), "each fault written, after the one before");
            // (the settings folder can't be made: still nothing thrown, 2026-11-27)
            Settings.Broken = true;
            try { Crash.Log(new IOException("a third"), "test"); }
            catch (Exception e) { throw new Exception("the crash log threw: " + e.Message); }
            finally { Settings.Broken = false; }
            Check(!File.ReadAllText(log).Contains("a third"), "(with nowhere to write, nothing written)");
        });

        // a folder change stopped dead at each point: put back, or finished, at the next start
        foreach (var point in new[] { "moved:1", "moved:2", "named:1", "named:2", "before-settings:1", "after-settings:1" })
            In(root =>
            {
                var from = root.CreateSubdirectory("downloads").FullName;
                var to = root.CreateSubdirectory("new").FullName;
                var dir = from;
                var d = Open(() => dir);
                Fetch(d, "42"); Fetch(d, "43");
                string where = point.Split(':')[0]; int nth = int.Parse(point.Split(':')[1]), seen = 0;
                d.StopAt = at => { if (at == where && ++seen == nth) throw new Downloads.Stopped(); };
                try { d.MoveTo(to, () => dir = to); throw new Exception("not stopped at " + point); } catch (Downloads.Stopped) { }
                bool done = where == "after-settings";
                Check((dir == to) == done, point + ": the settings");
                d = Open(() => dir);                                            // (the app started again)
                Check(d.File("42") != null && d.File("43") != null, point + ": both downloads known");
                Check(File.ReadAllText(d.File("42")!) == Audio.Content && File.ReadAllText(d.File("43")!) == Audio.Content, point + ": and whole");
                Check(Path.GetDirectoryName(d.File("42")) == (done ? to : from) && Path.GetDirectoryName(d.File("43")) == (done ? to : from), point + ": in the right folder");
                Check(Directory.GetFiles(done ? from : to).Length == 0, point + ": nothing left in the other folder");
                Check(d.MoveTo(root.CreateSubdirectory("third").FullName, () => { }) == 2, point + ": and can be moved again");
            });
    }
}

internal sealed class Audio : HttpMessageHandler
{
    public const string Content = "ID3downloaded audio";
    /// <summary>Called with each request as it's answered (to do something in the middle of a download).</summary>
    public static Action<HttpRequestMessage>? During;
    protected override HttpResponseMessage Send(HttpRequestMessage request, CancellationToken token)
    {
        During?.Invoke(request);
        return new(HttpStatusCode.OK) { Content = new ByteArrayContent(Encoding.UTF8.GetBytes(Content)) };
    }
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token) =>
        Task.FromResult(Send(request, token));
}

namespace StormAmpPlayer
{
    internal static class Settings
    {
        static string _dir = "";
        /// <summary>Broken: making the folder fails, as the real one's can.</summary>
        public static bool Broken;
        public static string DataDir { get => Broken ? throw new UnauthorizedAccessException("the settings folder can't be made") : _dir; set => _dir = value; }
        public static string DefaultDownloads => Path.Combine(DataDir, "default");
    }
}
