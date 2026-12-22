using System.Buffers.Binary;
using System.IO.Pipes;
using System.Text;
using System.Text.Json.Nodes;
using StormAmpPlayer;

namespace DTest;

/// A fake Discord: a named pipe that speaks the same frames the real client does, so the whole of
/// Discord.cs can be exercised without touching anyone's Discord account.
sealed class FakeDiscord : IAsyncDisposable
{
    public readonly List<JsonNode?> Activities = new();      // every SET_ACTIVITY's activity, in order
    public readonly List<JsonNode> Commands = new();
    public string? Handshook;                                // the client_id it handshook with
    public bool RefuseHandshake;                             // answer ERROR instead of READY (a wrong app id)
    readonly string _name;
    readonly CancellationTokenSource _stop = new();
    NamedPipeServerStream? _srv;
    Task? _loop;

    public FakeDiscord(string name) { _name = name; _loop = Task.Run(Serve); }

    public void DropConnection() { try { _srv?.Dispose(); } catch { } }

    async Task Serve()
    {
        while (!_stop.IsCancellationRequested)
        {
            try
            {
                _srv = new NamedPipeServerStream(_name, PipeDirection.InOut, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous);
                await _srv.WaitForConnectionAsync(_stop.Token);
                while (_srv.IsConnected && !_stop.IsCancellationRequested)
                {
                    var (op, node) = await ReadFrame(_srv);
                    if (op == 0)
                    {
                        Handshook = node?["client_id"]?.GetValue<string>();
                        if (RefuseHandshake)
                            await Send(_srv, 1, new JsonObject { ["cmd"] = "DISPATCH", ["evt"] = "ERROR", ["data"] = new JsonObject { ["code"] = 4000, ["message"] = "Invalid Client ID" } });
                        else
                            await Send(_srv, 1, new JsonObject { ["cmd"] = "DISPATCH", ["evt"] = "READY", ["data"] = new JsonObject { ["v"] = 1 } });
                        continue;
                    }
                    if (op == 1 && node is JsonObject o)
                    {
                        lock (Commands) { Commands.Add(o); }
                        if (o["cmd"]?.GetValue<string>() == "SET_ACTIVITY")
                        {
                            lock (Activities) { Activities.Add(o["args"]?["activity"]?.DeepClone()); }
                            await Send(_srv, 1, new JsonObject { ["cmd"] = "SET_ACTIVITY", ["evt"] = null, ["nonce"] = o["nonce"]?.DeepClone(), ["data"] = new JsonObject() });
                        }
                    }
                }
            }
            catch (OperationCanceledException) { break; }
            catch (Exception) { /* client went: wait for the next one */ }
            finally { try { _srv?.Dispose(); } catch { } }
        }
    }

    static async Task<(int, JsonNode?)> ReadFrame(Stream s)
    {
        var head = new byte[8];
        for (int at = 0; at < 8;)
        {
            int n = await s.ReadAsync(head.AsMemory(at));
            if (n <= 0) throw new IOException("gone");
            at += n;
        }
        int op = (int)BinaryPrimitives.ReadUInt32LittleEndian(head.AsSpan(0, 4));
        int len = (int)BinaryPrimitives.ReadUInt32LittleEndian(head.AsSpan(4, 4));
        var body = new byte[len];
        for (int at = 0; at < len;)
        {
            int n = await s.ReadAsync(body.AsMemory(at));
            if (n <= 0) throw new IOException("gone");
            at += n;
        }
        return (op, len > 0 ? JsonNode.Parse(Encoding.UTF8.GetString(body)) : null);
    }

    static async Task Send(Stream s, int op, JsonNode body)
    {
        var json = Encoding.UTF8.GetBytes(body.ToJsonString());
        var buf = new byte[8 + json.Length];
        BinaryPrimitives.WriteUInt32LittleEndian(buf.AsSpan(0, 4), (uint)op);
        BinaryPrimitives.WriteUInt32LittleEndian(buf.AsSpan(4, 4), (uint)json.Length);
        json.CopyTo(buf, 8);
        await s.WriteAsync(buf);
        await s.FlushAsync();
    }

    public async ValueTask DisposeAsync()
    {
        _stop.Cancel();
        try { _srv?.Dispose(); } catch { }
        if (_loop != null) { try { await _loop; } catch { } }
    }
}

/// Art that never goes near the network.
sealed class NoArt : AlbumArt
{
    public int Asked;
    public override Task<string?> Find(string? a, string? b, string? c) { Asked++; return Task.FromResult<string?>("https://example.test/looked-up.jpg"); }
}

static class Program
{
    static int _fail;

    static void Ok(bool cond, string what)
    {
        Console.WriteLine((cond ? "  ok   " : "  FAIL ") + what);
        if (!cond) _fail++;
    }

    /// Waits for a condition rather than sleeping a fixed time (the loop ticks every 2 s).
    static async Task<bool> Until(Func<bool> cond, int seconds = 25)
    {
        var until = DateTime.UtcNow.AddSeconds(seconds);
        while (DateTime.UtcNow < until)
        {
            if (cond()) return true;
            await Task.Delay(100);
        }
        return cond();
    }

    static async Task<int> Main(string[] args)
    {
        // "serve <pipe-name> <log-file>": just the fake Discord, for driving the real app against
        if (args.Length >= 3 && args[0] == "serve")
        {
            await using var only = new FakeDiscord(args[1]);
            Console.WriteLine($"fake Discord on pipe {args[1]}, writing to {args[2]}");
            int seen = 0;
            while (true)
            {
                await Task.Delay(300);
                lock (only.Activities)
                {
                    for (; seen < only.Activities.Count; seen++)
                        File.AppendAllText(args[2], (only.Activities[seen]?.ToJsonString() ?? "null") + "\n");
                }
            }
        }

        var data = Path.Combine(Path.GetTempPath(), "dtest-data-" + Guid.NewGuid().ToString("N")[..8]);
        Directory.CreateDirectory(data);
        Environment.SetEnvironmentVariable("STORMAMP_PLAYER_DATA", data);
        var pipeBase = "stormamp-test-ipc-" + Guid.NewGuid().ToString("N")[..6] + "-";
        Environment.SetEnvironmentVariable("STORMAMP_DISCORD_PIPE", pipeBase);

        Console.WriteLine("== 1. nothing there: Discord is not running ==");
        {
            var set = new Settings { Discord = true, DiscordAppId = "123456789012345678" };
            using var d = new Discord(set, new NoArt());
            d.Now(new Discord.Song("A Song", "An Artist", "An Album", 200000, 1000, true, "https://example.test/a.jpg"));
            var waiting = await Until(() => JsonNode.Parse(d.StatusJson())?["state"]?.GetValue<string>() == "waiting", 20);
            Ok(waiting, "state is \"waiting\" when no Discord answers, and nothing falls over");
        }

        Console.WriteLine("== 2. the usual run: handshake, a song, a seek, a pause, a stop ==");
        {
            await using var fake = new FakeDiscord(pipeBase + "0");
            var set = new Settings { Discord = true, DiscordAppId = "123456789012345678" };
            var art = new NoArt();
            using var d = new Discord(set, art);

            d.Now(new Discord.Song("Teardrop", "Massive Attack", "Mezzanine", 330000, 5000, true, "https://resources.tidal.com/images/x/640x640.jpg"));
            Ok(await Until(() => fake.Activities.Count >= 1), "the song reached Discord");
            Ok(fake.Handshook == "123456789012345678", "it handshook with the Application ID it was given");

            var a = fake.Activities.Count > 0 ? fake.Activities[0] : null;
            Ok(a?["type"]?.GetValue<int>() == 2, "type is 2, so it reads \"Listening to\"");
            Ok(a?["details"]?.GetValue<string>() == "Teardrop", "details is the song's title");
            Ok(a?["state"]?.GetValue<string>() == "Massive Attack", "state is the artist");
            Ok(a?["assets"]?["large_text"]?.GetValue<string>() == "Mezzanine", "the album is the cover's label");
            Ok(a?["assets"]?["large_image"]?.GetValue<string>() == "https://resources.tidal.com/images/x/640x640.jpg",
                "the public cover address the page passed is used as it is");
            Ok(art.Asked == 0, "no cover was looked up: the page already had a public one");
            var start = a?["timestamps"]?["start"]?.GetValue<long>() ?? 0;
            var end = a?["timestamps"]?["end"]?.GetValue<long>() ?? 0;
            Ok(end - start == 330000, "start and end are a song's length apart, for the progress bar");
            Ok(Math.Abs(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - 5000 - start) < 4000, "start is where the song is up to");

            var sent = fake.Activities.Count;
            Console.WriteLine("   (the page says the same thing again, with the clock ticking on)");
            for (int i = 1; i <= 4; i++)
            {
                d.Now(new Discord.Song("Teardrop", "Massive Attack", "Mezzanine", 330000, 5000 + i * 1000, true, "https://resources.tidal.com/images/x/640x640.jpg"));
                await Task.Delay(600);
            }
            await Task.Delay(6000);
            Ok(fake.Activities.Count == sent, "the same song creeping on is not sent again (Discord allows 5 in 20 s)");
            Console.WriteLine("   STATUS after creeping: " + d.StatusJson());

            Console.WriteLine("   (a seek)");
            d.Now(new Discord.Song("Teardrop", "Massive Attack", "Mezzanine", 330000, 180000, true, "https://resources.tidal.com/images/x/640x640.jpg"));
            Ok(await Until(() => fake.Activities.Count == sent + 1), "a real jump IS sent");
            Console.WriteLine($"   STATUS after seek: {d.StatusJson()}  (activities={fake.Activities.Count}, was {sent})");

            Console.WriteLine("   (paused)");
            d.Now(new Discord.Song("Teardrop", "Massive Attack", "Mezzanine", 330000, 180000, false, "https://resources.tidal.com/images/x/640x640.jpg"));
            Ok(await Until(() => fake.Activities.Count == sent + 2), "pausing is sent");
            Ok(fake.Activities[^1] == null, "paused: the status comes off, so Discord's own timer does not count up (18 Dec: \"♫ 21:09\")");

            Console.WriteLine("   (playing again, where it was paused)");
            d.Now(new Discord.Song("Teardrop", "Massive Attack", "Mezzanine", 330000, 180000, true, "https://resources.tidal.com/images/x/640x640.jpg"));
            Ok(await Until(() => fake.Activities.Count == sent + 3), "playing again is sent");
            var ra = fake.Activities[^1];
            var rs = ra?["timestamps"]?["start"]?.GetValue<long>() ?? 0;
            Ok(ra?["details"]?.GetValue<string>() == "Teardrop", "playing again: the song is back");
            Ok(Math.Abs(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - 180000 - rs) < 6000, "playing again: the bar starts from where it was paused");
            Ok((ra?["timestamps"]?["end"]?.GetValue<long>() ?? 0) - rs == 330000, "playing again: the bar is the song's length");
            sent++;

            Console.WriteLine("   (a song with no cover address of its own)");
            d.Now(new Discord.Song("Local Song", "Someone", "Some Album", 120000, 0, true, null));
            Ok(await Until(() => fake.Activities.Count >= sent + 3), "the next song is sent");
            Ok(art.Asked == 1, "a cover was looked up for it");
            Ok(fake.Activities[^1]?["assets"]?["large_image"]?.GetValue<string>() == "https://example.test/looked-up.jpg", "the looked-up cover is used");

            Console.WriteLine("   (nothing playing)");
            d.Now(null);
            Ok(await Until(() => fake.Activities.Count >= sent + 4 && fake.Activities[^1] == null), "stopping clears the status (activity: null)");
        }

        Console.WriteLine("== 2b. a song ending and the next starting does not blink the status off ==");
        {
            await using var fake = new FakeDiscord(pipeBase + "0");
            var set = new Settings { Discord = true, DiscordAppId = "123456789012345678" };
            using var d = new Discord(set, new NoArt());
            d.Now(new Discord.Song("Ending", "An Artist", "An Album", 200000, 199000, true, "https://example.test/a.jpg"));
            Ok(await Until(() => fake.Activities.Count >= 1), "sent");
            await Task.Delay(4500);                          // (past Discord's 4 s gap)
            d.Now(new Discord.Song("Ending", "An Artist", "An Album", 200000, 200400, false, "https://example.test/a.jpg"));
            await Task.Delay(800);
            d.Now(new Discord.Song("Next One", "An Artist", "An Album", 180000, 0, true, "https://example.test/a.jpg"));
            Ok(await Until(() => fake.Activities.Count >= 2), "the next song is sent");
            await Task.Delay(3000);
            Ok(fake.Activities.All(x => x != null), "and no clear went between them (the moment's pause is waited out)");
            Ok(fake.Activities[^1]?["details"]?.GetValue<string>() == "Next One", "the next song shows");

            Console.WriteLine("   (a place a touch past the end still has a bar)");
            await Task.Delay(4500);
            d.Now(new Discord.Song("Over", "An Artist", "An Album", 180000, 181000, true, "https://example.test/a.jpg"));
            Ok(await Until(() => fake.Activities.Count >= 3), "sent");
            Ok(fake.Activities[^1]?["timestamps"]?["end"] != null, "it has timestamps, not Discord's count-up timer");
        }

        Console.WriteLine("== 3. a wrong Application ID ==");
        {
            await using var fake = new FakeDiscord(pipeBase + "0") { RefuseHandshake = true };
            var set = new Settings { Discord = true, DiscordAppId = "999999999999999999" };
            using var d = new Discord(set, new NoArt());
            d.Now(new Discord.Song("A Song", "An Artist", "An Album", 200000, 0, true, "https://example.test/a.jpg"));
            Ok(await Until(() =>
            {
                var st = JsonNode.Parse(d.StatusJson());
                return st?["state"]?.GetValue<string>() == "error" && (st?["problem"]?.GetValue<string>() ?? "").Length > 0;
            }), "a refused Application ID shows as an error, with Discord's own reason");
            Ok(JsonNode.Parse(d.StatusJson())?["problem"]?.GetValue<string>() == "Invalid Client ID", "the reason is passed through");
            Ok(fake.Activities.Count == 0, "nothing was posted");
        }

        Console.WriteLine("== 4. off means off ==");
        {
            await using var fake = new FakeDiscord(pipeBase + "0");
            var set = new Settings { Discord = false, DiscordAppId = "123456789012345678" };
            using var d = new Discord(set, new NoArt());
            d.Now(new Discord.Song("A Song", "An Artist", "An Album", 200000, 0, true, "https://example.test/a.jpg"));
            await Task.Delay(6000);
            Ok(fake.Handshook == null, "turned off, it never even connects to Discord");
            Ok(fake.Activities.Count == 0, "and posts nothing");

            Console.WriteLine("   (turned on while it is running)");
            d.Set(true);
            Ok(await Until(() => fake.Activities.Count >= 1), "turning it on starts posting, with no restart");
            Console.WriteLine("   (turned off again)");
            d.Set(false);
            Ok(await Until(() => fake.Activities.Count >= 2 && fake.Activities[^1] == null), "turning it off takes the status off the profile");
        }

        Console.WriteLine("== 5. Discord quits and comes back ==");
        {
            var fake = new FakeDiscord(pipeBase + "0");
            var set = new Settings { Discord = true, DiscordAppId = "123456789012345678" };
            using var d = new Discord(set, new NoArt());
            d.Now(new Discord.Song("First", "An Artist", "An Album", 200000, 0, true, "https://example.test/a.jpg"));
            Ok(await Until(() => fake.Activities.Count >= 1), "posting to begin with");
            await fake.DisposeAsync();                   // Discord quits
            d.Now(new Discord.Song("While Away", "An Artist", "An Album", 200000, 0, true, "https://example.test/a.jpg"));
            await Task.Delay(3000);
            await using var again = new FakeDiscord(pipeBase + "0");   // Discord comes back
            d.Now(new Discord.Song("Back Again", "An Artist", "An Album", 200000, 1000, true, "https://example.test/b.jpg"));
            Ok(await Until(() => again.Handshook == "123456789012345678", 40), "it handshakes again by itself");
            Ok(await Until(() => again.Activities.Count >= 1, 40), "and what is playing is posted again");
        }

        Console.WriteLine("== 6. a title of one character, and a very long one ==");
        {
            await using var fake = new FakeDiscord(pipeBase + "0");
            var set = new Settings { Discord = true, DiscordAppId = "123456789012345678" };
            using var d = new Discord(set, new NoArt());
            d.Now(new Discord.Song("4", "X", new string('L', 400), 200000, 0, true, "https://example.test/a.jpg"));
            Ok(await Until(() => fake.Activities.Count >= 1), "sent");
            var a = fake.Activities[^1];
            Ok(a?["details"]?.GetValue<string>()?.Length >= 2, "a one-character title is padded to the two Discord wants");
            Ok((a?["assets"]?["large_text"]?.GetValue<string>() ?? "").Length <= 128, "a very long album name is cut short");
        }

        Console.WriteLine("== 7. quitting: the status comes off, without holding the window up ==");
        {
            await using var fake = new FakeDiscord(pipeBase + "0");
            var set = new Settings { Discord = true, DiscordAppId = "123456789012345678" };
            var d = new Discord(set, new NoArt());
            d.Now(new Discord.Song("Last One", "An Artist", "An Album", 200000, 0, true, "https://example.test/a.jpg"));
            Ok(await Until(() => fake.Activities.Count >= 1), "posting to begin with");
            var took = System.Diagnostics.Stopwatch.StartNew();
            d.Dispose();                                    // (as the window does, on its own thread)
            took.Stop();
            Ok(took.Elapsed < Discord.ClearWait + TimeSpan.FromMilliseconds(500), $"quitting waits a moment at most ({took.ElapsedMilliseconds} ms)");
            Ok(await Until(() => { lock (fake.Activities) return fake.Activities.Count >= 2 && fake.Activities[^1] == null; }, 5), "and takes the status off the profile");
        }

        Console.WriteLine("== 8. one reading, left alone, is not sent over and over ==");
        {
            await using var fake = new FakeDiscord(pipeBase + "0");
            var set = new Settings { Discord = true, DiscordAppId = "123456789012345678" };
            using var d = new Discord(set, new NoArt());
            d.Now(new Discord.Song("Just Once", "An Artist", "An Album", 400000, 30000, true, "https://example.test/a.jpg"));
            Ok(await Until(() => fake.Activities.Count >= 1), "sent once");
            var first = fake.Activities[0]?["timestamps"]?["start"]?.GetValue<long>();
            await Task.Delay(25000);        // (longer than a jump counts as: the old way sent again here)
            Ok(fake.Activities.Count == 1, "still just the one, 25 s later: the clock ticking on is not a jump");
            Console.WriteLine($"   (activities={fake.Activities.Count}, start={first})");

            Console.WriteLine("   (the page keeps saying where it is up to, as it does while playing: in step with the clock)");
            var clock = System.Diagnostics.Stopwatch.StartNew();
            var posWas = 30000 + 25000;       // where the song would really be by now
            for (int i = 1; i <= 6; i++)
            {
                await Task.Delay(2000);
                d.Now(new Discord.Song("Just Once", "An Artist", "An Album", 400000, posWas + clock.ElapsedMilliseconds, true, "https://example.test/a.jpg"));
            }
            Ok(fake.Activities.Count == 1, "and still just the one while it plays along normally");
            Ok(fake.Activities[0]?["timestamps"]?["start"]?.GetValue<long>() == first, "the bar keeps the same start throughout");
        }

        Console.WriteLine("== 12. a library song's own cover beats looking one up by name ==");
        {
            // The page asks the StormAmp server for the cover of a song from your library, and says so
            // again when the answer comes. The name lookup must not jump in first, or every song you
            // play costs a lookup and shows that cover before the real one arrives.
            await using var fake = new FakeDiscord(pipeBase + "0");
            var set = new Settings { Discord = true, DiscordAppId = "123456789012345678" };
            var art = new NoArt();
            using var d = new Discord(set, art);

            d.Now(new Discord.Song("Control", "Puddle of Mudd", "Come Clean", 215000, 1000, true, null));
            Ok(await Until(() => fake.Activities.Count >= 1), "the song reached Discord");
            Ok(art.Asked == 0, "nothing was looked up by name straight away");
            Ok(fake.Activities[0]?["assets"]?["large_image"] == null, "...and no cover went up yet");

            // the page comes back with the server's address for that song's own cover
            d.Now(new Discord.Song("Control", "Puddle of Mudd", "Come Clean", 215000, 3000, true,
                                   "https://music.example.test/nowart/abc.1799999999." + new string('0', 32)));
            Ok(await Until(() => fake.Activities.Count >= 2), "the cover's address reached Discord");
            Ok(fake.Activities[^1]?["assets"]?["large_image"]?.GetValue<string>()?.Contains("/nowart/") == true,
                "the cover shown is the one from your own library");
            Ok(art.Asked == 0, "and nothing was ever looked up by name");
        }

        Console.WriteLine("== 9. the cover lookup only takes an answer that is really the song ==");
        {
            // Apple's search always answers something: asked for the album "Poppy / Am I a Girl?" it
            // once answered with Joe's "All That I Am", and that cover went up on Discord. These are
            // the checks that answer now has to pass.
            JsonObject R(string artist, string album, string track) => new()
            { ["artistName"] = artist, ["collectionName"] = album, ["trackName"] = track };

            Ok(!AlbumArt.Fits(R("Joe", "All That I Am", "I Wanna Know"), "Poppy", "Am I a Girl?", "Fashion After All", false),
                "somebody else's record is turned down");
            Ok(AlbumArt.Fits(R("Poppy", "Am I a Girl?", "Fashion After All"), "Poppy", "Am I a Girl?", "Fashion After All", true),
                "the right song on the right album is taken");
            Ok(!AlbumArt.Fits(R("Poppy", "Poppy.Computer", "Fashion After All"), "Poppy", "Am I a Girl?", "Fashion After All", true),
                "the right song on the wrong album waits for a better answer");
            Ok(AlbumArt.Fits(R("Poppy", "Poppy.Computer", "Fashion After All"), "Poppy", "Am I a Girl?", "Fashion After All", false),
                "...and is taken on the second pass, when there is nothing better");
            Ok(!AlbumArt.Fits(R("Poppy", "Am I a Girl?", "X Girlfriend"), "Poppy", "Am I a Girl?", "Fashion After All", false),
                "the wrong song is turned down");
            Ok(AlbumArt.Fits(R("Poppy", "Am I a Girl? (Deluxe Edition)", null), "Poppy", "Am I a Girl?", null, true),
                "an album search matches through a tail Apple adds");

            Ok(AlbumArt.SameArtist("Beyonc\u00e9", "Beyonce"), "accents don't matter");
            Ok(AlbumArt.SameArtist("Florence + the Machine", "Florence and the Machine"), "\"+\" and \"and\" are the same");
            Ok(AlbumArt.SameArtist("Poppy", "Poppy feat. Grimes"), "a guest on one side doesn't matter");
            Ok(!AlbumArt.SameArtist("Sleeping with Sirens", "Sleeping"), "a name with \"with\" in it is one whole name");
            Ok(!AlbumArt.SameArtist("Poppy", "Joe"), "two different artists are not the same");

            Ok(AlbumArt.Close("Rockstar", "Rockstar (2020 Remaster)"), "a remaster is the same song");
            Ok(AlbumArt.Close("The Poison", "The Poison - Single"), "a single is the same record");
            Ok(!AlbumArt.Close("Am I a Girl?", "All That I Am"), "two different names are not close");
            Ok(!AlbumArt.Close("", "Anything"), "nothing matches nothing");
        }

        if (Environment.GetEnvironmentVariable("DTEST_ART") == "1")
        {
            Console.WriteLine("== 10. the real cover lookup (Apple's public search) ==");
            var art = new AlbumArt();
            var u = await art.Find("Massive Attack", "Mezzanine", "Teardrop");
            Console.WriteLine("   got: " + (u ?? "(nothing)"));
            Ok(u != null && u.StartsWith("https://"), "a known album gets a public https cover address");
            Ok(u?.Contains("600x600") == true, "at the bigger size");
            var again = await art.Find("Massive Attack", "Mezzanine", "Teardrop");
            Ok(again == u, "asked again, it comes from the file rather than the network");
            var none = await art.Find("Zzzq Nonexistent Artist 99181", "Zzzq Nonexistent Album 99181", "Zzzq Nonexistent Song 99181");
            Console.WriteLine("   nonsense gave: " + (none ?? "(nothing)"));
            Ok(File.Exists(Path.Combine(data, "discord-art.json")), "answers are kept in discord-art.json");

            Console.WriteLine("== 11. the song that used to get the wrong cover ==");
            var joe = await art.Find("Joe", "All That I Am", "I Wanna Know");
            var poppy = await art.Find("Poppy", "Am I a Girl?", "Fashion After All");
            Console.WriteLine("   Poppy got: " + (poppy ?? "(nothing)"));
            Console.WriteLine("   Joe got:   " + (joe ?? "(nothing)"));
            Ok(poppy != null, "Poppy's song finds a cover");
            Ok(poppy != joe, "and it is not Joe's record, which it used to be");
        }

        try { Directory.Delete(data, true); } catch { }
        Console.WriteLine(_fail == 0 ? "\nALL PASSED" : $"\n{_fail} FAILED");
        return _fail == 0 ? 0 : 1;
    }
}
