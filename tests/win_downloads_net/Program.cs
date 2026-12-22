using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Text;
using StormAmpPlayer;

// The Windows app's downloads (windows/StormAmpPlayer/Downloads.cs, the real file, with the real HttpClient) against
// a stand-in server on this PC (127.0.0.1 only) that misbehaves the ways the audit of 2026-11-30 found (8, 9, 14):
// a converted song cut short, a server that stops sending without closing, a download cancelled and asked for again,
// and the download folder changed while downloads are going.
// Nothing here goes near the real server or the real download folder: temporary folders only.
//
// Not part of tests\run_all.py (it builds a .NET project). By hand, about 20 seconds once built; the build goes to
// the temp folder (Directory.Build.props) so nothing is left here:
//   dotnet run --project tests\win_downloads_net
var root = Directory.CreateTempSubdirectory("stormamp-downloads-net-");
using var server = new Stall();
try
{
    Settings.DataDir = root.FullName;
    var dir = root.CreateSubdirectory("downloads").FullName;
    var d = new Downloads(() => server.Base, _ => null, () => dir) { Quiet = TimeSpan.FromSeconds(2) };

    // 8: a converted song, sent in chunks and ended properly, is kept; and the app says it wants it whole
    d.Save("1", "original");
    Check(Done(d, "1", 10) && File.ReadAllText(Path.Combine(dir, "1")) == Stall.Song, "a song sent in chunks and ended properly is kept, whole");
    Check(server.Asked("1").All(h => h.Contains("\nX-StormAmp-Whole: 1\r")), "every download asks for the song whole (X-StormAmp-Whole: 1)");

    // 8: cut short (the chunks never ended), it isn't kept as it is: it's fetched again from the start, with no Range
    d.Save("2", "original");
    Check(Done(d, "2", 30), "a song cut short the first time is there after a second try");
    Check(File.ReadAllText(Path.Combine(dir, "2")) == Stall.Song, "...whole, and not the cut one with the rest stuck on the end");
    Check(server.Asked("2").Count == 2 && !server.Asked("2")[1].Contains("\nRange:"), "...asked for from the start again (no Range: it can't be carried on)");

    // 8: the same from a server that answers as HTTP/1.0 (as StormAmp's does) while sending chunks
    d.Save("8", "original");
    Check(Done(d, "8", 30) && File.ReadAllText(Path.Combine(dir, "8")) == Stall.Song && server.Asked("8").Count == 2,
        "the same when the answer says HTTP/1.0: cut short isn't kept, the second try is, whole");

    // 8: a server from before (no length, no chunks, the connection just closes) is as it was
    d.Save("3", "original");
    Check(Done(d, "3", 10) && File.ReadAllText(Path.Combine(dir, "3")) == Stall.Song, "an older server's converted song (no length, no chunks) still downloads");

    // 9: the server stops sending part way without closing: given up after Quiet (2 s here, 2 minutes in the app),
    // then carried on from where it stopped
    var sw = Stopwatch.StartNew();
    d.Save("4", "original");
    Check(Done(d, "4", 30), "a song whose server went quiet part way is there after another try (it used to wait for good)");
    Check(File.ReadAllText(Path.Combine(dir, "4")) == Stall.Song, "...whole");
    Check(server.Asked("4").Count == 2 && server.Asked("4")[1].Contains("\nRange: bytes=10-"), "...carried on from where it stopped (Range)");
    Check(sw.Elapsed > TimeSpan.FromSeconds(1.5), "(it did wait for the quiet time first)");

    // 9: cancel while the server is quiet (it never sends another byte for this one), then Change Folder
    d.Quiet = TimeSpan.FromMinutes(2);                       // (as in the app: only the cancel can end it)
    d.Save("5", "original");
    Check(SpinWait.SpinUntil(() => server.Asked("5").Count == 1, 10000), "(the download that will go quiet has started)");
    Thread.Sleep(1000);                                      // (well into waiting for the next piece)
    // 14: one waiting its turn behind it, cancelled, then asked for again before its turn comes
    d.Save("6", "original");
    d.Cancel("6");
    d.Save("6", "original");
    sw.Restart();
    d.Cancel("5");
    Check(SpinWait.SpinUntil(() => d.Status("5") == "error:AbortError:stopped", 5000), "a download whose server went quiet can be cancelled");
    Check(sw.Elapsed < TimeSpan.FromSeconds(3), "...at once, not after the two minutes");
    Check(Done(d, "6", 10) && File.ReadAllText(Path.Combine(dir, "6")) == Stall.Song, "one cancelled while waiting its turn, then asked for again, is downloaded (it was dropped quietly)");
    Check(SpinWait.SpinUntil(() => d.Pending == 0, 5000), "nothing left downloading");
    var to = root.CreateSubdirectory("moved").FullName;
    Check(d.MoveTo(to, () => dir = to) == 6 && File.Exists(Path.Combine(to, "4")), "the folder can be changed afterwards (it was refused: a download was still going)");

    // 14: cancelled while waiting its turn and not asked for again: still stopped, as before
    d.Save("5", "original");
    Check(SpinWait.SpinUntil(() => server.Asked("5").Count == 2, 10000), "(one going quiet again)");
    d.Save("7", "original");
    d.Cancel("7");
    d.Cancel("5");
    Check(SpinWait.SpinUntil(() => d.Pending == 0, 5000) && d.Status("7") == "error:AbortError:stopped" && !File.Exists(Path.Combine(to, "7")),
        "one cancelled while waiting its turn, and not asked for again, is still stopped");
    d.Status("5");

    // 14: asked for again in the moment after the downloader has acted on the cancel, the song still down as
    // "running" while it stops: back in the queue once it has stopped (it reported "stopped", the asking dropped)
    d.Save("5", "original");
    Check(SpinWait.SpinUntil(() => server.Asked("5").Count == 3, 10000), "(one going quiet a third time)");
    Thread.Sleep(600);
    int asks = 0;
    d.StopAt = where => { if (where == "stopping" && asks++ == 0) d.Save("5", "original"); };
    d.Cancel("5");
    Check(SpinWait.SpinUntil(() => server.Asked("5").Count == 4, 10000) && asks == 1 && d.Status("5") == "running",
        "one asked for again just as its cancel was acted on is fetched again, not reported stopped");
    d.StopAt = null;
    d.Cancel("5");
    Check(SpinWait.SpinUntil(() => d.Pending == 0, 5000) && d.Status("5") == "error:AbortError:stopped", "(and can be cancelled like any other)");

    // 9: Change Folder while one download has gone quiet and another waits its turn - with no cancel. The first is
    // a converted song (no length stated) that went quiet part way; then one with a length, the same.
    foreach (var (quiet, behind, folder) in new[] { ("9", "10", "moved-2"), ("5", "11", "moved-3") })
    {
        int before = server.Asked(quiet).Count;
        var old = dir;
        d.Save(quiet, "original");
        d.Save(behind, "original");
        Check(SpinWait.SpinUntil(() => server.Asked(quiet).Count == before + 1, 10000), $"(song {quiet} has started, and will go quiet)");
        Thread.Sleep(600);
        Check(d.Pending == 2, "(two downloads on their way)");
        var next = root.CreateSubdirectory(folder).FullName;
        sw.Restart();
        int moved;
        try { moved = d.MoveTo(next, () => dir = next); }
        catch (Exception e) { Console.WriteLine("      (" + e.Message + ")"); moved = -1; }
        Check(moved >= 6 && File.Exists(Path.Combine(next, "4")) && !File.Exists(Path.Combine(old, "4")),
            $"the folder can be changed while song {quiet} has gone quiet and another waits, with no cancel");
        Check(sw.Elapsed < TimeSpan.FromSeconds(5), "...straight away");
        Check(Directory.GetFiles(old).Length == 0, "...leaving nothing behind in the old folder (no unfinished file)");
        Check(SpinWait.SpinUntil(() => server.Asked(quiet).Count == before + 2, 10000) && !server.Asked(quiet).Last().Contains("\nRange:"),
            "...and the one that was being fetched is fetched again from its start");
        if (quiet == "9")
            Check(Done(d, "9", 10) && File.ReadAllText(Path.Combine(next, "9")) == Stall.Song, "...into the new folder, whole");
        else
            d.Cancel(quiet);                                 // (this one goes quiet every time)
        Check(Done(d, behind, 10) && File.ReadAllText(Path.Combine(next, behind)) == Stall.Song, "...and the one waiting its turn after it, into the new folder");
        Check(SpinWait.SpinUntil(() => d.Pending == 0, 5000), "(nothing left downloading)");
        d.Status(quiet);
    }
    Console.WriteLine("Windows downloads network self-test passed");
}
finally
{
    try { root.Delete(true); } catch { }
}

static void Check(bool ok, string step)
{
    Console.WriteLine((ok ? "PASS  " : "FAIL  ") + step);
    if (!ok) { Console.WriteLine("Windows downloads network self-test FAILED"); Environment.Exit(1); }
}
static bool Done(Downloads d, string rk, int seconds)
{
    string s = "running";
    SpinWait.SpinUntil(() => { Thread.Sleep(50); return (s = d.Status(rk)) != "running"; }, seconds * 1000);
    if (!s.StartsWith("done:")) Console.WriteLine($"      ({rk}: {s})");
    return s.StartsWith("done:");
}

/// <summary>The stand-in server: /api/status answers; /api/stream/N answers as song N is written to, below.</summary>
sealed class Stall : IDisposable
{
    public const string Song = "ID3 a song of forty-odd bytes, sent in pieces";
    readonly TcpListener _l = new(IPAddress.Loopback, 0);
    readonly ConcurrentDictionary<string, List<string>> _asked = new();
    readonly ManualResetEventSlim _closing = new();
    public string Base => $"http://127.0.0.1:{((IPEndPoint)_l.LocalEndpoint).Port}";
    /// <summary>The requests (their header text) made for a song so far, in order.</summary>
    public List<string> Asked(string rk) { lock (_asked) return _asked.TryGetValue(rk, out var l) ? l.ToList() : []; }

    public Stall()
    {
        _l.Start();
        new Thread(() =>
        {
            while (true)
            {
                TcpClient c;
                try { c = _l.AcceptTcpClient(); } catch { return; }
                new Thread(() => { try { using (c) Answer(c); } catch { } }) { IsBackground = true }.Start();
            }
        }) { IsBackground = true }.Start();
    }
    public void Dispose() { _closing.Set(); _l.Stop(); }

    void Answer(TcpClient c)
    {
        var s = c.GetStream();
        var head = new StringBuilder();
        var one = new byte[1];
        while (!head.ToString().EndsWith("\r\n\r\n")) { if (s.Read(one, 0, 1) <= 0) return; head.Append((char)one[0]); }
        var path = head.ToString().Split(' ')[1];
        void Send(string text) { var b = Encoding.ASCII.GetBytes(text); s.Write(b, 0, b.Length); s.Flush(); }
        if (path == "/api/status") { Send("HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}"); return; }
        var rk = path.Split('/').Last();
        int nth;
        lock (_asked) { var l = _asked.GetOrAdd(rk, _ => new()); l.Add(head.ToString()); nth = l.Count; }
        string Chunk(string t) => $"{t.Length:x}\r\n{t}\r\n";
        const string chunked = "HTTP/1.1 200 OK\r\nContent-Type: audio/mpeg\r\nTransfer-Encoding: chunked\r\nX-StormAmp-Whole: 1\r\nConnection: close\r\n\r\n";
        switch (rk)
        {
            case "2" when nth == 1:      // converted, and cut short: the chunks never end, the connection just closes
                Send(chunked + Chunk(Song[..10]));
                c.Client.Shutdown(SocketShutdown.Send);
                Thread.Sleep(200);
                return;
            case "8" when nth == 1:
                Send(chunked.Replace("HTTP/1.1", "HTTP/1.0") + Chunk(Song[..10]));
                c.Client.Shutdown(SocketShutdown.Send);
                Thread.Sleep(200);
                return;
            case "8":
                Send(chunked.Replace("HTTP/1.1", "HTTP/1.0") + Chunk(Song[..10]) + Chunk(Song[10..]) + "0\r\n\r\n");
                return;
            case "1": case "2":          // converted, whole: in chunks, ended properly
                Send(chunked + Chunk(Song[..10]) + Chunk(Song[10..]) + "0\r\n\r\n");
                return;
            case "3":                    // a server from before: no length, no chunks, ends when the connection does
                Send("HTTP/1.1 200 OK\r\nContent-Type: audio/mpeg\r\nConnection: close\r\n\r\n" + Song);
                c.Client.Shutdown(SocketShutdown.Send);
                Thread.Sleep(200);
                return;
            case "4" when nth == 1:      // a file with a length: 10 bytes of it, then nothing, the connection left open
                Send($"HTTP/1.1 200 OK\r\nContent-Type: audio/flac\r\nContent-Length: {Song.Length}\r\n\r\n" + Song[..10]);
                _closing.Wait(60000);
                return;
            case "4":                    // ...and the rest when asked to carry on
                Send($"HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 10-{Song.Length - 1}/{Song.Length}\r\nContent-Length: {Song.Length - 10}\r\nConnection: close\r\n\r\n" + Song[10..]);
                return;
            case "9" when nth == 1:      // converted (no length), and goes quiet part way, the connection left open
                Send(chunked + Chunk(Song[..10]));
                _closing.Wait(60000);
                return;
            case "9":
                Send(chunked + Chunk(Song[..10]) + Chunk(Song[10..]) + "0\r\n\r\n");
                return;
            case "5":                    // goes quiet every time
                Send($"HTTP/1.1 200 OK\r\nContent-Type: audio/flac\r\nContent-Length: {Song.Length}\r\n\r\n" + Song[..10]);
                _closing.Wait(60000);
                return;
            default:                     // an ordinary file
                Send($"HTTP/1.1 200 OK\r\nContent-Type: audio/flac\r\nContent-Length: {Song.Length}\r\nConnection: close\r\n\r\n" + Song);
                return;
        }
    }
}

namespace StormAmpPlayer
{
    /// <summary>Stands in for the app's settings: only where the index is kept.</summary>
    internal static class Settings
    {
        public static string DataDir { get; set; } = "";
        public static string DefaultDownloads => Path.Combine(DataDir, "default");
    }
}
