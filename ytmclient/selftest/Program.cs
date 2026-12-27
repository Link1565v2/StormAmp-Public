using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using StormAmp.YtmClient;
using StormAmp.YtmClient.Secrets;

namespace StormAmp.YtmClient.SelfTest;

/// <summary>
/// Offline checks for ytmclient. Everything YouTube Music and StormAmp would answer is answered
/// by a stand-in web server on 127.0.0.1 instead, so this needs no Google account, makes no
/// sign-in, and touches nothing real. What it can't check is whether Google itself still accepts
/// these two upload calls - only a real upload tells you that.
/// </summary>
public static class Program
{
    static readonly List<string> Bad = [];

    static void Is(string what, object? got, object? want)
    {
        var a = got is IEnumerable<string> ga ? string.Join("|", ga) : got?.ToString();
        var b = want is IEnumerable<string> gb ? string.Join("|", gb) : want?.ToString();
        if (a != b) Bad.Add($"{what}: {a ?? "null"} - wanted {b ?? "null"}");
    }

    static void Ok(string what, bool got) => Is(what, got, true);

    public static async Task<int> Main()
    {
        // the Linux store keeps the sign-in under $XDG_DATA_HOME/stormamp whatever folder it's given: pointed at a
        // throwaway one here, so a run never leaves a stand-in sign-in where the real Linux app would read it (27 Dec)
        var xdg = Path.Combine(Path.GetTempPath(), "stormamp-ytmclient-xdg-" + Guid.NewGuid().ToString("N")[..8]);
        if (!OperatingSystem.IsWindows()) Environment.SetEnvironmentVariable("XDG_DATA_HOME", xdg);
        try { return await Run(); }
        finally { try { if (Directory.Exists(xdg)) Directory.Delete(xdg, true); } catch (IOException) { } }
    }

    static async Task<int> Run()
    {
        Cookies_();
        Authorization_();
        Reading_();
        Secrets_();
        await Renewing_();
        await Uploading_();
        await Server_();
        await WholeRun_();
        await Relay_();

        Console.WriteLine(Bad.Count == 0 ? "ytmclient ok" : "FAILED:\n  " + string.Join("\n  ", Bad));
        return Bad.Count == 0 ? 0 : 1;
    }

    // ---------------------------------------------------------------- cookies
    static void Cookies_()
    {
        Is("a cookie header read", Cookies.Write(Cookies.Parse("SID=a; HSID=b")), "SID=a; HSID=b");
        Is("spaces and empties are fine", Cookies.Write(Cookies.Parse(" SID=a ;; HSID=b ; =x ;")), "SID=a; HSID=b");
        Is("a value with = in it", Cookies.Value("PREF=f6=40000000&tz=UTC", "PREF"), "f6=40000000&tz=UTC");
        Is("nothing at all", Cookies.Parse("").Count, 0);

        const string old = "SID=1; HSID=2; SIDCC=old; __Secure-1PSIDCC=old1; __Secure-3PSIDCC=old3";
        var fresh = new Dictionary<string, string>
        {
            ["SIDCC"] = "new", ["__Secure-1PSIDCC"] = "new1", ["__Secure-3PSIDCC"] = "new3",
        };
        var merged = Cookies.Merge(old, fresh);
        Is("the rotated ones are replaced", Cookies.Value(merged, "SIDCC"), "new");
        Is("and the rest left alone", Cookies.Value(merged, "SID") + Cookies.Value(merged, "HSID"), "12");
        Is("the order is kept", Cookies.Parse(merged)[0].Key, "SID");
        Is("a new name is added at the end",
            Cookies.Parse(Cookies.Merge(old, new Dictionary<string, string> { ["NEW"] = "x" })).Last().Key, "NEW");
        Is("empty values are ignored",
            Cookies.Value(Cookies.Merge(old, new Dictionary<string, string> { ["SID"] = "" }), "SID"), "1");
        Is("nothing to merge", Cookies.Merge(old, null), old);

        // only the sign-in is kept, exactly as the server does it (ytmusic.only_needed)
        const string whole = "VISITOR_INFO1_LIVE=v; SID=1; HSID=2; SAPISID=3; __Secure-3PAPISID=4; "
                             + "__Secure-1PSIDTS=5; PREF=f6=40000000&tz=UTC; SIDCC=c; wide=1; __Secure-YNID=y";
        var kept = Cookies.OnlyNeeded(whole);
        Is("the sign-in itself is kept",
            string.Join(",", new[] { "SID", "SAPISID", "__Secure-3PAPISID" }.Select(n => Cookies.Value(kept, n))), "1,3,4");
        Is("what keeps it alive too",
            string.Join(",", new[] { "SIDCC", "__Secure-1PSIDTS" }.Select(n => Cookies.Value(kept, n))), "c,5");
        Is("their settings are not", Cookies.Value(kept, "PREF"), null);
        Is("nor whatever else the browser had", Cookies.Value(kept, "wide") ?? Cookies.Value(kept, "__Secure-YNID"), null);
        Is("the order they came in", Cookies.Parse(kept)[0].Key, "VISITOR_INFO1_LIVE");

        Is("a usable sign-in is missing nothing", Cookies.Missing(whole).Length, 0);
        Is("one without the upload cookies says which", Cookies.Missing("SID=1"), new[] { "SAPISID", "__Secure-3PAPISID" });
        Ok("a rotation is noticed", Cookies.Rotated(fresh));
        Ok("and nothing rotating is noticed too",
            !Cookies.Rotated(new Dictionary<string, string> { ["VISITOR_INFO1_LIVE"] = "anon" }));
    }

    // ---------------------------------------------------------------- the SAPISIDHASH header
    static void Authorization_()
    {
        // the digests come from Python's hashlib, run on its own: this checks ytmclient agrees
        // with the server's ytmusicapi, not just with itself
        Is("the header YouTube wants",
            YtmSession.Authorization("__Secure-3PAPISID=SAPI-VALUE", "https://music.youtube.com", 1700000000),
            "SAPISIDHASH 1700000000_b988518ef0881f28581f1c56e5c05bacb505fd14");
        Is("non-ASCII in the cookie is hashed as UTF-8",
            YtmSession.Authorization("__Secure-3PAPISID=ABCé", "https://music.youtube.com", 1763000000),
            "SAPISIDHASH 1763000000_e11a15414fb9c4c8a3b0e238d02489f9ce61f358");
        Is("SAPISID stands in when the other isn't there",
            YtmSession.Authorization("SAPISID=SAPI-VALUE", "https://music.youtube.com", 1700000000),
            "SAPISIDHASH 1700000000_b988518ef0881f28581f1c56e5c05bacb505fd14");
        Is("and __Secure-3PAPISID wins when both are",
            YtmSession.Authorization("SAPISID=other; __Secure-3PAPISID=SAPI-VALUE", "https://music.youtube.com", 1700000000),
            "SAPISIDHASH 1700000000_b988518ef0881f28581f1c56e5c05bacb505fd14");
        try
        {
            YtmSession.Authorization("SID=1", "https://music.youtube.com", 1700000000);
            Bad.Add("a sign-in without the cookie: should have refused");
        }
        catch (YtmException e)
        {
            Ok("a sign-in without the cookie says so", e.Message.Contains("__Secure-3PAPISID"));
        }
        var now = YtmSession.Authorization("SAPISID=x", "https://music.youtube.com");
        Ok("the time it uses is now", long.Parse(now.Split(' ')[1].Split('_')[0]) > 1760000000);
    }

    // ---------------------------------------------------------------- reading YouTube's answers
    static void Reading_()
    {
        Is("a length", Finding.Length("3:45"), 225L);
        Is("a long one", Finding.Length("1:02:03"), 3723L);
        Is("something that isn't one", Finding.Length("Pink Floyd"), null);
        Is("nor is a year", Finding.Length("2019"), null);

        var answer = JsonNode.Parse(Canned)!;
        var rows = Finding.Rows(answer);
        Is("every song in the answer", rows.Count, 2);
        Is("its videoId", rows[0].Id, "UPLOADED1");
        Is("its title", rows[0].Title, "Basura! Basura!");
        Is("its artist", rows[0].Artist, "Ensemble Studios");
        Is("its album", rows[0].Album, "Age of Empires II");
        Is("its length in ms", rows[0].Duration, 134000L);
        Is("one with no length yet", rows[1].Duration, 0L);
        Is("rows without a videoId are left out", rows.Any(r => r.Title == "A heading"), false);

        var list = new List<UploadRow>
        {
            new("A", "Basura! Basura!", "Ensemble Studios", "", 134000),
            new("B", "Something Else Entirely", "Someone", "", 100000),
            new("C", "BASURA BASURA", "Stephen Rippy", "", 134000),
        };
        Is("the shortlist is the ones that could be it",
            Finding.Shortlist(list, "Basura! Basura!").Select(r => r.Id), new[] { "A", "C" });
        Is("the file's own title counts too",
            Finding.Shortlist(list, "Roi-r!", "Something Else Entirely").Select(r => r.Id), new[] { "B" });
        Is("nothing to go on: nothing sent", Finding.Shortlist(list, "", null).Count, 0);
        Is("and nothing matching: nothing sent", Finding.Shortlist(list, "Dark Side of the Moon").Count, 0);
    }

    // ---------------------------------------------------------------- where the sign-in is kept
    static void Secrets_()
    {
        var folder = Path.Combine(Path.GetTempPath(), "stormamp-ytmclient-" + Guid.NewGuid().ToString("N")[..8]);
        try
        {
            var store = SecretStore.ForThisComputer(folder);
            Is("nothing kept yet", store.Read(YtmUploader.SecretName), null);
            store.Write(YtmUploader.SecretName, "SAPISID=secret; SID=1");
            Is("it comes back", store.Read(YtmUploader.SecretName), "SAPISID=secret; SID=1");
            store.Write(YtmUploader.SecretName, "SAPISID=other");
            Is("and is replaced", store.Read(YtmUploader.SecretName), "SAPISID=other");
            store.Write(YtmUploader.SecretName, null);
            Is("and forgotten", store.Read(YtmUploader.SecretName), null);
            Ok("it says what it is", store.Describe.Length > 10);
            if (OperatingSystem.IsWindows())
            {
                store.Write("plain-check", "SAPISID=secret");
                var onDisk = File.ReadAllBytes(Path.Combine(folder, "plain-check.dpapi"));
                Ok("what lands on disk isn't the sign-in in the clear",
                    !Encoding.UTF8.GetString(onDisk).Contains("SAPISID"));
            }
        }
        finally
        {
            try { Directory.Delete(folder, true); } catch (IOException) { }
        }
    }

    // ---------------------------------------------------------------- staying signed in
    static async Task Renewing_()
    {
        var mode = "signed in";
        using var ytm = new Stand(ctx =>
        {
            if (mode == "away") { ctx.Response.StatusCode = 503; return; }
            if (mode == "signed in")
                foreach (var (n, v) in new[] { ("SIDCC", "fresh"), ("__Secure-1PSIDCC", "fresh1"), ("__Secure-3PSIDCC", "fresh3") })
                    ctx.Response.Headers.Add("Set-Cookie", $"{n}={v}; Path=/; Secure");
            if (mode == "lapsed")
                ctx.Response.Headers.Add("Set-Cookie", "VISITOR_INFO1_LIVE=anon; Path=/");   // (nothing of the sign-in)
            Say(ctx, "text/html", Encoding.UTF8.GetBytes("<html>ytcfg.set({\"accountName\":\"Jay T\"});</html>"));
        });
        var was = Endpoints.Origin;
        Endpoints.Origin = ytm.Address;
        try
        {
            using var http = new HttpClient(new SocketsHttpHandler { UseCookies = false });
            var s = new YtmSession("SAPISID=3; __Secure-3PAPISID=4; SID=1; SIDCC=old");
            Ok("renewed from the page", await s.RenewAsync(http));
            Is("the new cookies are in", Cookies.Value(s.Cookie, "SIDCC"), "fresh");
            Is("all three", string.Join(",", Cookies.Rotate.Select(n => Cookies.Value(s.Cookie, n))), "fresh,fresh1,fresh3");
            Is("the sign-in itself is untouched", Cookies.Value(s.Cookie, "SID"), "1");
            Is("who it is, if the page says", s.Account, "Jay T");
            Ok("and when it was renewed", s.RenewedAt is not null);

            mode = "lapsed";
            var lapsed = new YtmSession("SAPISID=3; __Secure-3PAPISID=4; SID=1");
            Ok("nothing rotated: taken as lapsed", !await lapsed.RenewAsync(http));

            mode = "away";
            try
            {
                await lapsed.RenewAsync(http);
                Bad.Add("YouTube Music answering 503: should have raised");
            }
            catch (YtmException e)
            {
                Ok("YouTube Music being down says so", e.Message.Contains("503"));
            }
        }
        finally { Endpoints.Origin = was; }
    }

    // ---------------------------------------------------------------- the two upload calls
    static async Task Uploading_()
    {
        var folder = Path.Combine(Path.GetTempPath(), "stormamp-ytmclient-" + Guid.NewGuid().ToString("N")[..8]);
        Directory.CreateDirectory(folder);
        var song = Path.Combine(folder, "A Song.mp3");
        await File.WriteAllBytesAsync(song, Encoding.UTF8.GetBytes("ID3 pretend this is music"));
        var seen = new Dictionary<string, string>();
        var got = Array.Empty<byte>();
        var answer = 200;
        var upAt = "";                          // (its own address, for the upload URL it hands back)
        using var up = new Stand(ctx =>
        {
            var path = ctx.Request.Url!.AbsolutePath;
            if (path.EndsWith("/usermusic/http"))
            {
                foreach (var h in new[] { "X-Goog-Upload-Command", "X-Goog-Upload-Protocol",
                                          "X-Goog-Upload-Header-Content-Length", "authorization", "cookie", "Content-Type" })
                    seen[h] = ctx.Request.Headers[h] ?? "";
                seen["body"] = new StreamReader(ctx.Request.InputStream).ReadToEnd();
                ctx.Response.Headers.Add("X-Goog-Upload-URL", upAt + "/put-it-here");
                Say(ctx, "text/plain", []);
                return;
            }
            if (path == "/put-it-here")
            {
                seen["putCommand"] = ctx.Request.Headers["X-Goog-Upload-Command"] ?? "";
                seen["putOffset"] = ctx.Request.Headers["X-Goog-Upload-Offset"] ?? "";
                seen["putAuth"] = ctx.Request.Headers["authorization"] ?? "";
                using var ms = new MemoryStream();
                ctx.Request.InputStream.CopyTo(ms);
                got = ms.ToArray();
                ctx.Response.StatusCode = answer;
                Say(ctx, "text/plain", []);
                return;
            }
            ctx.Response.StatusCode = 404;
            Say(ctx, "text/plain", []);
        });
        upAt = up.Address;
        var wasOrigin = Endpoints.Origin;
        var wasUpload = Endpoints.UploadStart;
        Endpoints.Origin = up.Address;
        Endpoints.UploadStart = up.Address + "/upload/usermusic/http?authuser=0";
        try
        {
            using var http = new HttpClient(new SocketsHttpHandler { UseCookies = false });
            var s = new YtmSession("SAPISID=3; __Secure-3PAPISID=SAPI-VALUE; SID=1");
            await Uploads.UploadAsync(http, s, song);

            Is("the first call says it's starting a resumable upload",
                seen["X-Goog-Upload-Command"] + "/" + seen["X-Goog-Upload-Protocol"], "start/resumable");
            Is("and how big the file is", seen["X-Goog-Upload-Header-Content-Length"], new FileInfo(song).Length.ToString());
            Is("the name goes in the body as a form", seen["body"], "filename=A Song.mp3");
            Is("as a form", seen["Content-Type"], "application/x-www-form-urlencoded;charset=utf-8");
            Ok("signed with SAPISIDHASH", seen["authorization"].StartsWith("SAPISIDHASH "));
            Ok("and carries the sign-in", seen["cookie"].Contains("__Secure-3PAPISID=SAPI-VALUE"));
            Is("the second call says this is the whole file", seen["putCommand"], "upload, finalize");
            Is("from the start", seen["putOffset"], "0");
            Ok("and is signed too", seen["putAuth"].StartsWith("SAPISIDHASH "));
            Is("the bytes that arrived are the file's", Encoding.UTF8.GetString(got), "ID3 pretend this is music");

            answer = 409;
            try
            {
                await Uploads.UploadAsync(http, s, song);
                Bad.Add("a file already up there: should have said so");
            }
            catch (YtmAlreadyThereException) { Ok("a file already up there is told apart", true); }

            answer = 401;
            try
            {
                await Uploads.UploadAsync(http, s, song);
                Bad.Add("being signed out: should have said so");
            }
            catch (YtmSignedOutException) { Ok("being signed out is told apart", true); }

            // what YouTube Music won't take is refused here, before anything is sent
            var wav = Path.Combine(folder, "song.wav");
            await File.WriteAllTextAsync(wav, "x");
            Ok("a format YouTube Music won't take is refused", Uploads.Refuse(wav)?.Contains(".wav") == true);
            Ok("an empty file is refused", Uploads.Refuse(Blank(folder, "empty.mp3", 0))?.Contains("empty") == true);
            Ok("one over 300 MB is refused", Uploads.Refuse(Blank(folder, "huge.flac", Uploads.Limit))?.Contains("300 MB") == true);
            Is("and the ones it does take", string.Join(",", Uploads.Types), "mp3,m4a,wma,flac,ogg");
            Ok("a normal file isn't refused", Uploads.Refuse(song) is null);
        }
        finally
        {
            Endpoints.Origin = wasOrigin;
            Endpoints.UploadStart = wasUpload;
            try { Directory.Delete(folder, true); } catch (IOException) { }
        }
    }

    /// <summary>A file of exactly this many bytes, made without writing them all.</summary>
    static string Blank(string folder, string name, long size)
    {
        var path = Path.Combine(folder, name);
        using var f = File.Create(path);
        f.SetLength(size);
        return path;
    }

    // ---------------------------------------------------------------- StormAmp's own calls
    static async Task Server_()
    {
        JsonObject? done = null;
        var ways = new List<string>();
        using var stormamp = new Stand(ctx =>
        {
            if (Refused(ctx)) return;          // (as the real StormAmp does)
            var path = ctx.Request.Url!.AbsolutePath;
            if (path == "/api/ytm/client/pending")
            {
                Say(ctx, "application/json", Encoding.UTF8.GetBytes(new JsonObject
                {
                    ["way"] = "pc",
                    ["songs"] = new JsonArray
                    {
                        new JsonObject { ["ratingKey"] = "101", ["title"] = "Basura! Basura!",
                                         ["artist"] = "Stephen Rippy", ["album"] = "AoE II", ["duration"] = 134000 },
                        new JsonObject { ["ratingKey"] = "", ["title"] = "no id, left out" },
                    },
                }.ToJsonString()));
                return;
            }
            if (path.StartsWith("/api/ytm/client/file/"))
            {
                ctx.Response.Headers.Add("X-Upload-Name", "Roi-r and Basura Basura.mp3");
                ctx.Response.Headers.Add("X-Upload-Title", "=?utf-8?B?" + Convert.ToBase64String(Encoding.UTF8.GetBytes("Roi-r! / Basura!")) + "?=");
                ctx.Response.Headers.Add("X-Upload-Artist", "Ensemble Studios");
                Say(ctx, "audio/mpeg", Encoding.UTF8.GetBytes("ID3 the file itself"));
                return;
            }
            if (path == "/api/ytm/client/done")
            {
                done = JsonNode.Parse(new StreamReader(ctx.Request.InputStream).ReadToEnd()) as JsonObject;
                Say(ctx, "application/json", Encoding.UTF8.GetBytes("{\"paired\": true}"));
                return;
            }
            if (path == "/api/ytm/way")
            {
                var body = JsonNode.Parse(new StreamReader(ctx.Request.InputStream).ReadToEnd()) as JsonObject;
                ways.Add(body?["way"]?.GetValue<string>() ?? "");
                Say(ctx, "application/json", Encoding.UTF8.GetBytes("{\"ok\": true}"));
                return;
            }
            if (path == "/api/ytm/client/failed")
            {
                ctx.Response.StatusCode = 403;
                Say(ctx, "application/json", Encoding.UTF8.GetBytes("{\"error\": \"The owner hasn't let you upload songs\"}"));
                return;
            }
            ctx.Response.StatusCode = 404;
            Say(ctx, "text/plain", []);
        });
        var folder = Path.Combine(Path.GetTempPath(), "stormamp-ytmclient-" + Guid.NewGuid().ToString("N")[..8]);
        try
        {
            var server = new StormAmpServer(() => stormamp.Address, () => "session=abc");
            var songs = await server.PendingAsync();
            Is("the songs waiting", songs.Count, 1);
            Is("what it is", songs[0].Describe, "Basura! Basura! / Stephen Rippy");
            Is("and how long", songs[0].Duration, 134000L);

            var file = await server.FetchFileAsync("101", folder);
            Is("the file landed under the name StormAmp gave", Path.GetFileName(file.Path), "Roi-r and Basura Basura.mp3");
            Is("with the bytes", await File.ReadAllTextAsync(file.Path), "ID3 the file itself");
            Is("and the file's own tags, which YouTube Music shows it by", file.Title, "Roi-r! / Basura!");
            Is("the artist too", file.Artist, "Ensemble Studios");

            Ok("StormAmp paired it up", await server.DoneAsync("101", file, [new UploadRow("VID1", "Roi-r! / Basura!", "Ensemble Studios", "", 134000)]));
            Is("it was told which song", done?["ratingKey"]?.GetValue<string>(), "101");
            Is("what the file said it was", done?["sent"]?["title"]?.GetValue<string>(), "Roi-r! / Basura!");
            Is("and the shortlist", done?["uploads"]?[0]?["id"]?.GetValue<string>(), "VID1");

            await server.SetWayAsync("pc");
            Is("the way chosen is recorded", string.Join(",", ways), "pc");

            try
            {
                await server.FailedAsync("101", "nope");
                Bad.Add("StormAmp refusing: should have raised");
            }
            catch (StormAmpException e)
            {
                Is("StormAmp's own words come through", e.Message, "The owner hasn't let you upload songs");
                Is("with its answer", (int)e.Status, 403);
            }
        }
        finally
        {
            try { Directory.Delete(folder, true); } catch (IOException) { }
        }
    }

    // ---------------------------------------------------------------- a whole run of uploads
    /// <summary>
    /// The lot, end to end: a sign-in already kept here, StormAmp asked what's waiting, each
    /// song's file fetched and sent to YouTube Music, and then - once YouTube Music admits to
    /// having processed it - the shortlist handed back and the song paired up. Two stand-ins play
    /// YouTube Music and StormAmp; the only thing stubbed out in ytmclient itself is the browser
    /// sign-in, which can't be done without a real Google account.
    /// </summary>
    static async Task WholeRun_()
    {
        var sent = new List<string>();          // the file names that arrived at YouTube Music
        var processed = false;                  // has YouTube Music finished with the upload yet?
        var searches = 0;
        var ytmAt = "";                         // (its own address: there are two stand-ins here)
        using var ytm = new Stand(ctx =>
        {
            var path = ctx.Request.Url!.AbsolutePath;
            if (path == "/")
            {
                ctx.Response.Headers.Add("Set-Cookie", "SIDCC=fresh; Path=/");
                Say(ctx, "text/html", Encoding.UTF8.GetBytes("<html>YouTube Music</html>"));
                return;
            }
            if (path.EndsWith("/usermusic/http"))
            {
                sent.Add(new StreamReader(ctx.Request.InputStream).ReadToEnd());
                ctx.Response.Headers.Add("X-Goog-Upload-URL", ytmAt + "/put");
                Say(ctx, "text/plain", []);
                return;
            }
            if (path == "/put")
            {
                using var ms = new MemoryStream();
                ctx.Request.InputStream.CopyTo(ms);
                processed = true;               // (the real thing takes minutes; here it's at once)
                Say(ctx, "text/plain", []);
                return;
            }
            if (path.StartsWith("/youtubei/v1/"))
            {
                if (path.EndsWith("/search")) searches++;
                var rows = processed ? Row("VID-MINE", "Roi-r! / Basura!", "Ensemble Studios", "2:14") : "";
                Say(ctx, "application/json", Encoding.UTF8.GetBytes(
                    "{\"contents\":{\"sectionListRenderer\":{\"contents\":[{\"musicShelfRenderer\":{\"contents\":[" + rows + "]}}]}}}"));
                return;
            }
            ctx.Response.StatusCode = 404;
            Say(ctx, "text/plain", []);
        });
        ytmAt = ytm.Address;

        var pendingAsked = 0;
        JsonObject? done = null;
        var failed = new List<string>();
        var told = new List<JsonObject>();     // what StormAmp was told of the run (its Activity)
        var ways = new List<string>();          // the ways it was told of (moving the sign-in)
        string? handed = null;                  // a sign-in handed over to keep
        var refuseHandOver = false;
        using var stormamp = new Stand(ctx =>
        {
            if (Refused(ctx)) return;          // (as the real StormAmp does)
            var path = ctx.Request.Url!.AbsolutePath;
            if (path == "/api/ytm/client/pending")
            {
                pendingAsked++;
                Say(ctx, "application/json", Encoding.UTF8.GetBytes(new JsonObject
                {
                    ["way"] = "pc",
                    ["songs"] = new JsonArray
                    {
                        new JsonObject { ["ratingKey"] = "101", ["title"] = "Basura! Basura!",
                                         ["artist"] = "Stephen Rippy", ["album"] = "AoE II", ["duration"] = 134000 },
                        new JsonObject { ["ratingKey"] = "102", ["title"] = "A Song In A Format",
                                         ["artist"] = "Nobody", ["album"] = "", ["duration"] = 90000 },
                    },
                }.ToJsonString()));
                return;
            }
            if (path == "/api/ytm/client/file/101")
            {
                ctx.Response.Headers.Add("X-Upload-Name", "Roi-r and Basura Basura.mp3");
                ctx.Response.Headers.Add("X-Upload-Title", "Roi-r! / Basura!");
                ctx.Response.Headers.Add("X-Upload-Artist", "Ensemble Studios");
                Say(ctx, "audio/mpeg", Encoding.UTF8.GetBytes("ID3 song one"));
                return;
            }
            if (path == "/api/ytm/client/file/102")
            {
                // a file YouTube Music won't take: refused here, before anything is sent
                ctx.Response.Headers.Add("X-Upload-Name", "a song.wav");
                Say(ctx, "audio/wav", Encoding.UTF8.GetBytes("RIFF not music to Google"));
                return;
            }
            if (path == "/api/ytm/client/done")
            {
                done = JsonNode.Parse(new StreamReader(ctx.Request.InputStream).ReadToEnd()) as JsonObject;
                Say(ctx, "application/json", Encoding.UTF8.GetBytes("{\"paired\": true}"));
                return;
            }
            if (path == "/api/ytm/client/failed")
            {
                failed.Add(JsonNode.Parse(new StreamReader(ctx.Request.InputStream).ReadToEnd())
                    ?["error"]?.GetValue<string>() ?? "");
                Say(ctx, "application/json", Encoding.UTF8.GetBytes("{\"ok\": true}"));
                return;
            }
            if (path == "/api/ytm/client/progress")
            {
                lock (told) told.Add((JsonObject)JsonNode.Parse(new StreamReader(ctx.Request.InputStream).ReadToEnd())!);
                Say(ctx, "application/json", Encoding.UTF8.GetBytes("{\"ok\": true}"));
                return;
            }
            if (path == "/api/ytm/way")
            {
                ways.Add(JsonNode.Parse(new StreamReader(ctx.Request.InputStream).ReadToEnd())?["way"]?.GetValue<string>() ?? "");
                Say(ctx, "application/json", Encoding.UTF8.GetBytes("{\"ok\": true}"));
                return;
            }
            if (path == "/api/ytm/session")
            {
                var cookie = JsonNode.Parse(new StreamReader(ctx.Request.InputStream).ReadToEnd())?["cookie"]?.GetValue<string>();
                if (refuseHandOver)
                {
                    ctx.Response.StatusCode = 400;      // (as the real one does over plain http)
                    Say(ctx, "application/json", Encoding.UTF8.GetBytes("{\"error\": \"Open StormAmp at its https address\"}"));
                    return;
                }
                handed = cookie;
                Say(ctx, "application/json", Encoding.UTF8.GetBytes("{\"ok\": true}"));
                return;
            }
            ctx.Response.StatusCode = 404;
            Say(ctx, "text/plain", []);
        });

        var folder = Path.Combine(Path.GetTempPath(), "stormamp-ytmclient-" + Guid.NewGuid().ToString("N")[..8]);
        var wasOrigin = Endpoints.Origin;
        var wasUpload = Endpoints.UploadStart;
        var wasLook = YtmUploader.LookEvery;
        var wasSearch = YtmUploader.SearchEvery;
        var wasReport = YtmUploader.ReportEvery;
        YtmUploader.ReportEvery = TimeSpan.FromMilliseconds(50);
        Endpoints.Origin = ytm.Address;
        Endpoints.UploadStart = ytm.Address + "/upload/usermusic/http?authuser=0";
        YtmUploader.LookEvery = TimeSpan.FromMilliseconds(200);
        YtmUploader.SearchEvery = TimeSpan.Zero;
        try
        {
            var store = SecretStore.ForThisComputer(folder);
            store.Write(YtmUploader.SecretName, "SAPISID=3; __Secure-3PAPISID=4; SID=1; SIDCC=old");
            var up = new YtmUploader(folder, store, new StormAmpServer(() => stormamp.Address, () => "session=abc"));
            Ok("a kept sign-in is picked up", up.SignedIn);

            UploadRun? last = null;
            await up.RunAsync(r => last = r, new CancellationTokenSource(TimeSpan.FromSeconds(30)).Token);

            Is("StormAmp was asked what's waiting", pendingAsked, 1);
            Is("the one file YouTube Music takes was sent", string.Join(",", sent), "filename=Roi-r and Basura Basura.mp3");
            Ok("the one it wouldn't take was refused here, and StormAmp told why",
                failed.Count == 1 && failed[0].Contains(".wav"));
            Is("it was told which song the upload is", done?["ratingKey"]?.GetValue<string>(), "101");
            Is("with the file's own title, which YouTube Music shows it by",
                done?["sent"]?["title"]?.GetValue<string>(), "Roi-r! / Basura!");
            Is("and only the uploads that could be it",
                string.Join(",", (done?["uploads"] as JsonArray ?? []).Select(u => u?["id"]?.GetValue<string>())), "VID-MINE");
            Ok("YouTube Music was searched as well as listed", searches > 0);
            Is("both songs were got through", last?.Total + "/" + last?.Done, "2/2");
            Is("one paired up", last?.Found, 1);
            Is("none left waiting", last?.Waiting, 0);
            Is("and the one that wouldn't upload is reported",
                last?.Errors.Count == 1 ? "1" : "1, but it said: " + string.Join(" | ", last?.Errors ?? []), "1");
            Is("the run has ended", up.Status().Running, false);
            Is("and the files it fetched are gone again", Directory.EnumerateFiles(Path.Combine(folder, "ytm-uploads")).Count(), 0);

            // StormAmp was told how it went, so its Activity shows uploads done here
            for (var i = 0; i < 100 && !up.Reported; i++) await Task.Delay(20);
            JsonObject[] heard;
            lock (told) heard = [.. told];
            Ok("StormAmp was told the run was going", heard.Any(b => b["running"]?.GetValue<bool>() == true));
            Is("and, last, that it had ended", heard.LastOrDefault()?["running"]?.GetValue<bool>(), false);
            Is("with how many were used", heard.LastOrDefault()?["found"]?.GetValue<int>(), 1);
            Is("and what went wrong", (heard.LastOrDefault()?["errors"] as JsonArray)?.Count, 1);

            // Upload My File on one song: only that one, of those waiting
            await up.RunAsync(r => last = r, ["102"], new CancellationTokenSource(TimeSpan.FromSeconds(30)).Token);
            Is("one song asked for: only it", last?.Total, 1);
            Is("nothing else was sent", sent.Count, 1);
            Is("it was the one tried", failed.Count, 2);
            await up.RunAsync(r => last = r, ["999"], new CancellationTokenSource(TimeSpan.FromSeconds(30)).Token);
            Is("a song that isn't waiting: nothing uploaded", last?.Total + "/" + sent.Count, "0/1");

            // moving the sign-in to StormAmp is asked first, by the app itself - never the page, which
            // is the server's (audit 2026-11-27). No: nothing is sent and nothing changes
            string? askedAbout = null;
            var answer = false;
            up.ConfirmHandOver = (to, _) => { askedAbout = to; return Task.FromResult(answer); };
            try
            {
                await up.MoveToServerAsync();
                Bad.Add("a hand-over the person said no to: should have raised");
            }
            catch (YtmException e) { Is("said no: not handed over", e.Message, "Not handed over: you said no."); }
            Is("asked, naming where it would go", askedAbout, stormamp.Address.TrimEnd('/'));
            Ok("nothing sent, the way not changed, the sign-in still here", handed is null && ways.Count == 0 && up.SignedIn);
            // a front end that can't ask: never handed over
            up.ConfirmHandOver = null;
            try
            {
                await up.MoveToServerAsync();
                Bad.Add("a hand-over nobody could be asked about: should have raised");
            }
            catch (YtmException e) { Ok("no way to ask: not handed over", e.Message.Contains("can't ask")); }
            Ok("...nothing sent or changed", handed is null && ways.Count == 0 && up.SignedIn);
            // a plain http web address (not this PC): refused before it's asked, sent or anything's changed - the
            // server's own refusal came only once the sign-in had crossed the network in the open
            askedAbout = null;
            var plain = new YtmUploader(folder, store, new StormAmpServer(() => stormamp.Address, () => "session=abc", () => "http://192.0.2.7:8765"))
                { ConfirmHandOver = (to, _) => { askedAbout = to; return Task.FromResult(true); } };
            try
            {
                await plain.MoveToServerAsync();
                Bad.Add("a hand-over to a plain http address: should have raised");
            }
            catch (YtmException e) { Ok("a plain http web address: refused, saying why", e.Message.Contains("plain http")); }
            Ok("...before asking, sending or changing anything", askedAbout is null && handed is null && ways.Count == 0 && plain.SignedIn);
            // the hand-over goes to the web address given for it, not the server's address now (the home one)
            var split = new StormAmpServer(() => "http://192.0.2.7:9", () => "session=abc", () => stormamp.Address);
            await split.HandOverAsync("SAPISID=test");
            Is("handed to the web address, not the home one", handed, "SAPISID=test");
            handed = null;
            Ok("https, or plain http to this PC: fine; plain http elsewhere: not",
                StormAmpServer.HandOverRefused("https://music.example:8443") is null && StormAmpServer.HandOverRefused("http://localhost:8765") is null
                && StormAmpServer.HandOverRefused("http://127.0.0.1:8765") is null && StormAmpServer.HandOverRefused("http://10.0.0.5:8765") is not null);
            answer = true;
            up.ConfirmHandOver = (to, _) => { askedAbout = to; return Task.FromResult(answer); };

            // moving the sign-in to StormAmp (the person chose "Kept by StormAmp"): refused, and
            // nothing changes; taken, and it's forgotten here
            refuseHandOver = true;
            try
            {
                await up.MoveToServerAsync();
                Bad.Add("a hand-over StormAmp refused: should have raised");
            }
            catch (StormAmpException e)
            {
                Is("refused: StormAmp's reason comes through", e.Message, "Open StormAmp at its https address");
            }
            Is("and the way goes back to this computer", string.Join(",", ways), "server,pc");
            Ok("with the sign-in still here", up.SignedIn && store.Read(YtmUploader.SecretName) is not null);
            refuseHandOver = false;
            ways.Clear();
            var profile = Path.Combine(folder, "ytm-signin", BrowserSignIn.Kinds[0].Profile);
            Directory.CreateDirectory(profile);
            File.WriteAllText(Path.Combine(profile, "Cookies"), "a copy of the session");
            await up.MoveToServerAsync();
            Ok("the sign-in browser's own copy is gone too", !Directory.Exists(profile));
            Is("moved: the server's way first", string.Join(",", ways), "server");
            Ok("StormAmp was handed the sign-in", handed?.Contains("SAPISID=3") == true);
            Ok("and it's forgotten here", !up.SignedIn && store.Read(YtmUploader.SecretName) is null);
            try
            {
                await up.MoveToServerAsync();
                Bad.Add("nothing to move: should have raised");
            }
            catch (YtmException) { }

            // signing in here for StormAmp to keep: refused while this computer keeps one for itself
            store.Write(YtmUploader.SecretName, "SAPISID=3; __Secure-3PAPISID=4; SID=1; SIDCC=old");
            var keeps = new YtmUploader(folder, store, new StormAmpServer(() => stormamp.Address, () => "session=abc"));
            try
            {
                await keeps.SignInForServerAsync(_ => { });
                Bad.Add("a sign-in for StormAmp while this computer keeps one: should have raised");
            }
            catch (YtmException e) { Ok("it says to move it instead", e.Message.Contains("move it")); }

            store.Write(YtmUploader.SecretName, "SAPISID=3; __Secure-3PAPISID=4; SID=1; SIDCC=old");
            up = new YtmUploader(folder, store, new StormAmpServer(() => stormamp.Address, () => "session=abc"));
            up.SignOut();
            Ok("signing out forgets it", !up.SignedIn && store.Read(YtmUploader.SecretName) is null);
        }
        finally
        {
            Endpoints.Origin = wasOrigin;
            Endpoints.UploadStart = wasUpload;
            YtmUploader.LookEvery = wasLook;
            YtmUploader.SearchEvery = wasSearch;
            YtmUploader.ReportEvery = wasReport;
            try { Directory.Delete(folder, true); } catch (IOException) { }
        }
    }

    /// <summary>One row of a YouTube Music list, as its answers carry them.</summary>
    // ---------------------------------------------------------------- syncing through this app (Relay.cs)
    // StormAmp's server hands over the YouTube Music calls its sync would make; this app makes
    // them with the session kept here. What it must never do: hand the session over, or make a
    // call a sync doesn't (deleting a playlist above all), or call anywhere but YouTube Music.
    static async Task Relay_()
    {
        const string ytmApi = Relay.YouTubeMusic + "/youtubei/v1/";
        Is("reading a playlist is a sync's", Relay.Allowed("POST", ytmApi + "browse?alt=json&key=k"), null);
        Is("so is adding songs", Relay.Allowed("POST", ytmApi + "browse/edit_playlist?alt=json"), null);
        Is("and YouTube Music's page (the visitor id)", Relay.Allowed("GET", Relay.YouTubeMusic), null);
        Ok("deleting a playlist isn't", Relay.Allowed("POST", ytmApi + "playlist/delete") is not null);
        Ok("nor liking a song", Relay.Allowed("POST", ytmApi + "like/like") is not null);
        Ok("nor a path dressed up as one", Relay.Allowed("POST", ytmApi + "browse/../playlist/delete") is not null);
        Ok("nor another site", Relay.Allowed("POST", "https://www.youtube.com/youtubei/v1/browse") is not null);
        Ok("nor one named like it", Relay.Allowed("POST", "https://music.youtube.com.example.net/youtubei/v1/browse") is not null);
        Ok("nor another port", Relay.Allowed("POST", "https://music.youtube.com:8443/youtubei/v1/browse") is not null);
        Ok("nor plain http", Relay.Allowed("POST", "http://music.youtube.com/youtubei/v1/browse") is not null);
        Ok("nor someone's address with a name in it", Relay.Allowed("POST", "https://x@music.youtube.com/youtubei/v1/browse") is not null);
        Ok("nor any other page", Relay.Allowed("GET", Relay.YouTubeMusic + "/watch?v=x") is not null);
        Ok("nor any other kind of call", Relay.Allowed("DELETE", ytmApi + "browse") is not null);
        // what's in them (audit 2026-11-17): only private playlists, and only a sync's changes
        const string edit = ytmApi + "browse/edit_playlist?alt=json", make = ytmApi + "playlist/create?alt=json";
        Is("adding, removing and moving songs are a sync's", Relay.Allowed("POST", edit,
            "{\"playlistId\":\"PL1\",\"actions\":[{\"action\":\"ACTION_ADD_VIDEO\",\"addedVideoId\":\"v\",\"dedupeOption\":\"DEDUPE_OPTION_SKIP\"}," +
            "{\"action\":\"ACTION_REMOVE_VIDEO\",\"setVideoId\":\"s\",\"removedVideoId\":\"v\"},{\"action\":\"ACTION_MOVE_VIDEO_BEFORE\",\"setVideoId\":\"s\"}]}"), null);
        Is("so are its name and description", Relay.Allowed("POST", edit,
            "{\"playlistId\":\"PL1\",\"actions\":[{\"action\":\"ACTION_SET_PLAYLIST_NAME\",\"playlistName\":\"n\"},{\"action\":\"ACTION_SET_PLAYLIST_DESCRIPTION\",\"playlistDescription\":\"d\"}]}"), null);
        Ok("making a playlist public isn't", Relay.Allowed("POST", edit,
            "{\"playlistId\":\"PL1\",\"actions\":[{\"action\":\"ACTION_SET_PLAYLIST_NAME\",\"playlistName\":\"n\"},{\"action\":\"ACTION_SET_PLAYLIST_PRIVACY\",\"playlistPrivacy\":\"PUBLIC\"}]}") is not null);
        Ok("nor unlisted", Relay.Allowed("POST", edit,
            "{\"actions\":[{\"action\":\"ACTION_SET_PLAYLIST_PRIVACY\",\"playlistPrivacy\":\"UNLISTED\"}]}") is not null);
        Is("making one private is fine", Relay.Allowed("POST", edit,
            "{\"actions\":[{\"action\":\"ACTION_SET_PLAYLIST_PRIVACY\",\"playlistPrivacy\":\"PRIVATE\"}]}"), null);
        Ok("nor a collaboration link", Relay.Allowed("POST", edit,
            "{\"actions\":[{\"action\":\"ACTION_CREATE_COLLABORATION_INVITE_LINK\"}]}") is not null);
        Ok("nor an edit that isn't JSON", Relay.Allowed("POST", edit, "not json") is not null);
        Ok("nor one with no body", Relay.Allowed("POST", edit, null) is not null);
        Is("a private playlist can be made", Relay.Allowed("POST", make, "{\"title\":\"t\",\"description\":\"\",\"privacyStatus\":\"PRIVATE\"}"), null);
        Ok("a public one can't", Relay.Allowed("POST", make, "{\"title\":\"t\",\"privacyStatus\":\"PUBLIC\"}") is not null);
        Ok("nor one with no privacy said", Relay.Allowed("POST", make, "{\"title\":\"t\"}") is not null);
        // only what a sync sends in them (2026-11-27): a name spelt another way isn't looked at here, and
        // YouTube Music might take it, so nothing but a sync's own names is passed on
        foreach (var (what, to, body) in new[]
        {
            ("a playlist made with its privacy spelt another way too", make, "{\"title\":\"t\",\"privacyStatus\":\"PRIVATE\",\"privacy_status\":\"PUBLIC\"}"),
            ("one made with songs in it", make, "{\"title\":\"t\",\"privacyStatus\":\"PRIVATE\",\"videoIds\":[\"v\"]}"),
            ("one made from another, spelt another way", make, "{\"title\":\"t\",\"privacyStatus\":\"PRIVATE\",\"source_playlist_id\":\"PLx\"}"),
            ("an edit that names its playlist another way too", edit, "{\"playlistId\":\"PL1\",\"playlist_id\":\"PLother\",\"actions\":[{\"action\":\"ACTION_ADD_VIDEO\",\"addedVideoId\":\"v\"}]}"),
            ("an edit with anything else in it", edit, "{\"playlistId\":\"PL1\",\"params\":\"x\",\"actions\":[{\"action\":\"ACTION_ADD_VIDEO\",\"addedVideoId\":\"v\"}]}"),
            ("a privacy change spelt another way too", edit, "{\"actions\":[{\"action\":\"ACTION_SET_PLAYLIST_PRIVACY\",\"playlistPrivacy\":\"PRIVATE\",\"playlist_privacy\":\"PUBLIC\"}]}"),
            ("a song added along with a whole playlist", edit, "{\"actions\":[{\"action\":\"ACTION_ADD_VIDEO\",\"addedVideoId\":\"v\",\"addedFullListId\":\"PLx\"}]}"),
            ("a rename with something else in it", edit, "{\"actions\":[{\"action\":\"ACTION_SET_PLAYLIST_NAME\",\"playlistName\":\"n\",\"playlistPrivacy\":\"PUBLIC\"}]}"),
            ("a second action hidden in one", edit, "{\"actions\":[{\"action\":\"ACTION_REMOVE_VIDEO\",\"setVideoId\":\"s\",\"removedVideoId\":\"v\",\"Action\":\"ACTION_ADD_PLAYLIST\"}]}"),
            // the same name twice: which one YouTube Music would go by isn't known here
            ("a playlist made private and public at once", make, "{\"title\":\"t\",\"privacyStatus\":\"PRIVATE\",\"privacyStatus\":\"PUBLIC\"}"),
            ("an edit of two playlists at once", edit, "{\"playlistId\":\"PL1\",\"playlistId\":\"PLother\",\"actions\":[{\"action\":\"ACTION_ADD_VIDEO\",\"addedVideoId\":\"v\"}]}"),
            ("a change that's two at once", edit, "{\"playlistId\":\"PL1\",\"actions\":[{\"action\":\"ACTION_ADD_VIDEO\",\"action\":\"ACTION_ADD_PLAYLIST\",\"addedVideoId\":\"v\"}]}"),
            ("a read of two things at once", ytmApi + "browse?alt=json", "{\"browseId\":\"VLPL1\",\"browseId\":\"FEmusic_history\"}"),
            ("a read with a name twice deep inside", ytmApi + "browse?alt=json", "{\"browseId\":\"VLPL1\",\"context\":{\"client\":{\"hl\":\"en\",\"hl\":\"fr\"}}}"),
        })
        {
            string? why;
            try { why = Relay.Allowed("POST", to, body); }
            catch (Exception e) { Bad.Add($"{what}: threw {e.GetType().Name} ({e.Message})"); continue; }
            Ok($"a sync doesn't send {what}", why is not null);
        }

        // what a sync reads, and which playlists it changes (audit 2026-11-27). The calls below are the
        // server's own, as the real ytmusicapi 1.12.3 makes them for ytmusic.py (each of its calls, made
        // through a stand-in relay, 27 Nov 2026), plus the continuations it makes for a second page.
        var synced = new Relay.Playlists();
        synced.Note("PLabc");
        const string q = "?alt=json&key=k", next = "?ctoken=T&continuation=T&type=next&alt=json&key=k", ctx = "\"context\":{\"client\":{\"clientName\":\"WEB_REMIX\"}}";
        foreach (var (call, body) in new[]
        {
            ("account/account_menu" + q, "{" + ctx + "}"),
            ("search" + q, "{\"query\":\"a song\",\"params\":\"EgWKAQIIAWoMEA4QChADEAQQCRAF\"," + ctx + "}"),
            ("search" + q, "{\"query\":\"a song\",\"params\":\"agIYAw%3D%3D\"," + ctx + "}"),
            ("player" + q, "{\"playbackContext\":{\"contentPlaybackContext\":{\"signatureTimestamp\":20783}},\"video_id\":\"vid00000001\"," + ctx + "}"),
            ("browse" + q, "{\"browseId\":\"FEmusic_liked_playlists\"," + ctx + "}"),
            ("browse" + next, "{\"browseId\":\"FEmusic_liked_playlists\"," + ctx + "}"),
            ("browse" + q, "{\"browseId\":\"VLPLabc\"," + ctx + "}"),
            ("browse" + q, "{\"continuation\":\"T\"," + ctx + "}"),
            ("browse" + q, "{\"browseId\":\"FEmusic_library_privately_owned_tracks\",\"params\":\"ggMGKgQIABAB\"," + ctx + "}"),
            ("browse" + q, "{\"browseId\":\"FEmusic_library_privately_owned_tracks\"," + ctx + "}"),
            ("browse" + next, "{\"browseId\":\"FEmusic_library_privately_owned_tracks\",\"params\":\"ggMGKgQIABAB\"," + ctx + "}"),
            ("playlist/create" + q, "{\"title\":\"Name\",\"description\":\"Desc\",\"privacyStatus\":\"PRIVATE\"," + ctx + "}"),
            ("browse/edit_playlist" + q, "{\"playlistId\":\"PLabc\",\"actions\":[{\"action\":\"ACTION_SET_PLAYLIST_NAME\",\"playlistName\":\"Name\"},{\"action\":\"ACTION_SET_PLAYLIST_DESCRIPTION\",\"playlistDescription\":\"Desc\"}]," + ctx + "}"),
            ("browse/edit_playlist" + q, "{\"playlistId\":\"PLabc\",\"actions\":[{\"action\":\"ACTION_ADD_VIDEO\",\"addedVideoId\":\"vid00000001\",\"dedupeOption\":\"DEDUPE_OPTION_SKIP\"}]," + ctx + "}"),
            ("browse/edit_playlist" + q, "{\"playlistId\":\"PLabc\",\"actions\":[{\"setVideoId\":\"set1\",\"removedVideoId\":\"vid00000001\",\"action\":\"ACTION_REMOVE_VIDEO\"}]," + ctx + "}"),
            ("browse/edit_playlist" + q, "{\"playlistId\":\"PLabc\",\"actions\":[{\"action\":\"ACTION_MOVE_VIDEO_BEFORE\",\"setVideoId\":\"set1\",\"movedSetVideoIdSuccessor\":\"set2\"}]," + ctx + "}"),
            ("browse/edit_playlist" + q, "{\"playlistId\":\"PLabc\",\"actions\":[{\"action\":\"ACTION_MOVE_VIDEO_BEFORE\",\"setVideoId\":\"set1\"}]," + ctx + "}"),
        })
            Is($"a sync's own call: {call.Split('?')[0]} {body[..Math.Min(60, body.Length)]}", Relay.Allowed("POST", ytmApi + call, body, synced), null);
        Is("and the visitor id's page", Relay.Allowed("GET", Relay.YouTubeMusic + "/", null, synced), null);
        foreach (var (what, body) in new[]
        {
            ("the listening history", "{\"browseId\":\"FEmusic_history\"}"),
            ("the library's songs", "{\"browseId\":\"FEmusic_liked_videos\"}"),
            ("an album page", "{\"browseId\":\"MPREb_G8AiyN7RvFg\"}"),
            ("a channel", "{\"browseId\":\"UCxEqaQWosMHaTih-tgzDqug\"}"),
            ("Liked Music", "{\"browseId\":\"VLLM\"}"),
            ("a playlist id that isn't one", "{\"browseId\":\"VL../x\"}"),
            ("a browse with something else in it", "{\"browseId\":\"VLPLabc\",\"query\":\"x\"}"),
            ("a playlist read some other way", "{\"browseId\":\"VLPLabc\",\"params\":\"x\"}"),
            ("a page and its next one at once", "{\"browseId\":\"VLPLabc\",\"continuation\":\"T\"}"),
            ("a browse with nothing in it", "{}"),
            ("a continuation that's empty", "{\"continuation\":\"\"}"),
            ("a browse that isn't JSON", "browse"),
        })
            Ok($"a sync doesn't read {what}", Relay.Allowed("POST", ytmApi + "browse" + q, body, synced) is not null);
        Ok("nor read with no body", Relay.Allowed("POST", ytmApi + "browse" + q, null, synced) is not null);
        const string add = "\"actions\":[{\"action\":\"ACTION_ADD_VIDEO\",\"addedVideoId\":\"v\"}]";
        Ok("a playlist the sync hasn't read or made isn't changed", Relay.Allowed("POST", edit, "{\"playlistId\":\"PLother\"," + add + "}", synced) is not null);
        Is("one it has, is (with or without VL)", Relay.Allowed("POST", edit, "{\"playlistId\":\"VLPLabc\"," + add + "}", synced), null);
        Ok("nor Liked Music, ever", Relay.Allowed("POST", edit, "{\"playlistId\":\"LM\"," + add + "}", synced) is not null);
        Ok("nor an edit that doesn't say which", Relay.Allowed("POST", edit, "{" + add + "}", synced) is not null);
        var keep = Relay.Playlists.Keep;
        Relay.Playlists.Keep = TimeSpan.Zero;
        Ok("nor one read too long ago", Relay.Allowed("POST", edit, "{\"playlistId\":\"PLabc\"," + add + "}", synced) is not null);
        Relay.Playlists.Keep = keep;

        // YouTube Music's stand-in: what arrived, and whose cookies it came with
        var arrived = new List<(string Path, string Cookie, string Auth, string Visitor, string Odd, string Body)>();
        using var ytm = new Stand(ctx =>
        {
            var path = ctx.Request.Url!.AbsolutePath;
            if (path == "/")
            {
                ctx.Response.Headers.Add("Set-Cookie", "SIDCC=renewed; Path=/");
                Say(ctx, "text/html", Encoding.UTF8.GetBytes("<html><script>ytcfg.set({\"VISITOR_DATA\":\"V1\"});</script></html>"));
                return;
            }
            lock (arrived)
                arrived.Add((path, ctx.Request.Headers["cookie"] ?? "", ctx.Request.Headers["authorization"] ?? "",
                             ctx.Request.Headers["x-goog-visitor-id"] ?? "", ctx.Request.Headers["x-odd"] ?? "",
                             new StreamReader(ctx.Request.InputStream).ReadToEnd()));
            ctx.Response.Headers.Add("Set-Cookie", "__Secure-3PSIDCC=rotated; Path=/; Secure");
            Say(ctx, "application/json", Encoding.UTF8.GetBytes(path.EndsWith("/playlist/create") ? "{\"playlistId\":\"PLmade\"}" : "{\"contents\":\"a playlist\"}"));
        });

        var wasOrigin = Endpoints.Origin;
        var wasRest = YtmUploader.RelayRest;
        var wasRetry = YtmUploader.RelayRetry;
        Endpoints.Origin = ytm.Address;
        YtmUploader.RelayRest = TimeSpan.FromMilliseconds(200);
        YtmUploader.RelayRetry = TimeSpan.FromMilliseconds(200);
        var folder = Path.Combine(Path.GetTempPath(), "stormamp-ytmrelay-" + Guid.NewGuid().ToString("N")[..8]);
        try
        {
            // ---- one call, on its own
            const string mine = "SAPISID=3; __Secure-3PAPISID=4; SID=1; SIDCC=old";
            var session = new YtmSession(mine);
            using var http = new HttpClient();
            var rotated = 0;
            var job = new JsonObject
            {
                ["id"] = 7, ["method"] = "POST", ["url"] = ytmApi + "browse?alt=json",
                ["headers"] = new JsonObject
                {
                    ["Content-Type"] = "application/json", ["X-Goog-Visitor-Id"] = "V1",
                    // none of these may get through: the cookie and authorization are this app's own
                    ["cookie"] = "SAPISID=from-the-server", ["authorization"] = "SAPISIDHASH 1_server", ["x-odd"] = "y",
                },
                ["body"] = "{\"browseId\":\"VLPL1\"}",
            };
            var answer = await Relay.AnswerAsync(job, session, http, () => rotated++);
            Is("the answer is for that call", Relay.Id(answer), 7L);
            Is("and is YouTube Music's", answer["text"]?.GetValue<string>(), "{\"contents\":\"a playlist\"}");
            Is("with its status", answer["status"]?.GetValue<int>(), 200);
            var got = arrived.Single();
            Is("it went to the call asked for", got.Path, "/youtubei/v1/browse");
            Is("with what the sync sent", got.Body, "{\"browseId\":\"VLPL1\"}");
            Ok("signed with the session kept here", got.Cookie.Contains("SAPISID=3") && !got.Cookie.Contains("from-the-server"));
            Ok("and its own SAPISIDHASH, not the server's", got.Auth.StartsWith("SAPISIDHASH ") && !got.Auth.Contains("server"));
            Is("the visitor id passed on", got.Visitor, "V1");
            Is("but nothing else of the server's", got.Odd, "");
            Ok("the cookie Google rotated is kept", session.Cookie.Contains("__Secure-3PSIDCC=rotated"));
            Is("and the app told, to save it", rotated, 1);
            Ok("the answer carries no cookie of ours", !answer.ToJsonString().Contains("SAPISID"));

            var refused = await Relay.AnswerAsync(new JsonObject
                { ["id"] = 8, ["method"] = "POST", ["url"] = ytmApi + "playlist/delete", ["body"] = "{}" }, session, http);
            Ok("deleting a playlist is refused", refused["refused"]?.GetValue<bool>() == true);
            Is("and never reaches YouTube Music", arrived.Count, 1);
            var pub = await Relay.AnswerAsync(new JsonObject
                { ["id"] = 9, ["method"] = "POST", ["url"] = ytmApi + "playlist/create?alt=json",
                  ["body"] = "{\"title\":\"t\",\"privacyStatus\":\"PUBLIC\"}" }, session, http);
            Ok("a public playlist is refused", pub["refused"]?.GetValue<bool>() == true);
            Is("and never reaches YouTube Music either", arrived.Count, 1);
            // (a call with the same name in it twice - in what it sends, or in the call itself: refused, not thrown)
            try
            {
                var twice = await Relay.AnswerAsync(new JsonObject
                    { ["id"] = 10, ["method"] = "POST", ["url"] = ytmApi + "playlist/create?alt=json",
                      ["body"] = "{\"title\":\"t\",\"privacyStatus\":\"PRIVATE\",\"privacyStatus\":\"PUBLIC\"}" }, session, http);
                Ok("a playlist made private and public at once is refused", twice["refused"]?.GetValue<bool>() == true && Relay.Id(twice) == 10);
                twice = await Relay.AnswerAsync(JsonNode.Parse("{\"id\":11,\"method\":\"GET\",\"url\":\"" + Relay.YouTubeMusic + "/\",\"method\":\"POST\"}")!.AsObject(), session, http);
                Ok("so is a call that says two things at once", twice["refused"]?.GetValue<bool>() == true);
                twice = await Relay.AnswerAsync(JsonNode.Parse("{\"id\":12,\"method\":\"GET\",\"url\":\"" + Relay.YouTubeMusic + "/\",\"headers\":{\"accept\":\"a\",\"accept\":\"b\"}}")!.AsObject(), session, http);
                Ok("or sends a header twice", twice["refused"]?.GetValue<bool>() == true && Relay.Id(twice) == 12);
            }
            catch (Exception e) { Bad.Add($"a call with a name in it twice: threw {e.GetType().Name} ({e.Message})"); }
            Is("and none of those reached YouTube Music", arrived.Count, 1);

            // ---- the whole loop, against a stand-in StormAmp handing calls over
            var jobs = new Queue<JsonObject>([
                new JsonObject { ["id"] = 1, ["method"] = "POST", ["url"] = ytmApi + "search?alt=json", ["body"] = "{\"query\":\"x\"}",
                                 ["headers"] = new JsonObject { ["Content-Type"] = "application/json" } },
                new JsonObject { ["id"] = 2, ["method"] = "POST", ["url"] = ytmApi + "playlist/delete", ["body"] = "{}" },
                new JsonObject { ["id"] = 3, ["method"] = "GET", ["url"] = "https://example.com/" },
                // (the same name twice in what it sends: refused like the others, and the calls after it still made -
                // it used to end the loop until the app was started again, 2026-11-27)
                new JsonObject { ["id"] = 4, ["method"] = "POST", ["url"] = ytmApi + "browse/edit_playlist?alt=json",
                                 ["body"] = "{\"playlistId\":\"PL1\",\"playlistId\":\"PLother\",\"actions\":[]}" },
                new JsonObject { ["id"] = 5, ["method"] = "POST", ["url"] = ytmApi + "search?alt=json", ["body"] = "{\"query\":\"y\"}",
                                 ["headers"] = new JsonObject { ["Content-Type"] = "application/json" } },
            ]);
            var answers = new List<JsonObject>();
            var notForYou = false;
            var asks = new Queue<JsonNode?>();          // uploads asked for from a phone, to hand over
            var takes = new List<string>();             // what each "anything for me?" said it takes
            using var stormamp = new Stand(ctx =>
            {
                if (Refused(ctx)) return;          // (as the real StormAmp does)
                var path = ctx.Request.Url!.AbsolutePath;
                if (notForYou)
                {
                    ctx.Response.StatusCode = 409;
                    Say(ctx, "application/json", Encoding.UTF8.GetBytes("{\"error\":\"Not your way\"}"));
                    return;
                }
                if (path == "/api/ytm/relay/next")
                {
                    JsonObject? next;
                    JsonNode? ask = null;
                    lock (takes) takes.Add(ctx.Request.QueryString["take"] ?? "");
                    lock (jobs) next = jobs.Count > 0 ? jobs.Dequeue() : null;
                    lock (asks) if (next is null && asks.Count > 0) ask = asks.Dequeue();
                    if (next is null && ask is null) Thread.Sleep(100);          // (the real one holds the question open)
                    Say(ctx, "application/json", Encoding.UTF8.GetBytes(new JsonObject { ["job"] = next, ["upload"] = ask }.ToJsonString()));
                    return;
                }
                if (path == "/api/ytm/relay/answer")
                {
                    lock (answers) answers.Add(JsonNode.Parse(new StreamReader(ctx.Request.InputStream).ReadToEnd())!.AsObject());
                    Say(ctx, "application/json", Encoding.UTF8.GetBytes("{\"ok\":true}"));
                    return;
                }
                ctx.Response.StatusCode = 404;
                Say(ctx, "text/plain", []);
            });

            var store = SecretStore.ForThisComputer(folder);
            var up = new YtmUploader(folder, store, new StormAmpServer(() => stormamp.Address, () => "session=abc"));
            using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(30));

            // not signed in here: it mustn't ask, or StormAmp would take it as ready to sync
            var loop = up.RelayAsync(stop.Token);
            await Task.Delay(400);
            Is("not signed in: StormAmp isn't asked", answers.Count + jobs.Count, 5);
            Ok("and it says why", up.RelayState() is { Connected: false, Note: not null });
            stop.Cancel();
            await loop;

            store.Write(YtmUploader.SecretName, mine);
            up = new YtmUploader(folder, store, new StormAmpServer(() => stormamp.Address, () => "session=abc"));
            using var stop2 = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            loop = up.RelayAsync(stop2.Token);
            var until = DateTime.UtcNow.AddSeconds(15);
            while (DateTime.UtcNow < until && answers.Count < 5) await Task.Delay(50);
            Is("every call answered", answers.Count, 5);
            JsonObject? A(long id) { lock (answers) return answers.FirstOrDefault(a => Relay.Id(a) == id); }
            Is("the search made", A(1)?["status"]?.GetValue<int>(), 200);
            Ok("the delete refused", A(2)?["refused"]?.GetValue<bool>() == true);
            Ok("and the other site", A(3)?["refused"]?.GetValue<bool>() == true);
            Ok("and the edit with a name in it twice", A(4)?["refused"]?.GetValue<bool>() == true);
            Is("and the search after it still made", A(5)?["status"]?.GetValue<int>(), 200);
            Is("only the searches reached YouTube Music", arrived.Count(a => a.Path.EndsWith("/search")) + "/" + arrived.Count, "2/3");
            Ok("connected, while StormAmp asks", up.RelayState().Connected);
            Is("two made, three refused", up.RelayState().Served + "/" + up.RelayState().Refused, "2/3");
            Ok("the rotated cookie kept for next time", store.Read(YtmUploader.SecretName)?.Contains("__Secure-3PSIDCC=rotated") == true);
            lock (takes) Ok("it says it takes uploads asked for elsewhere", takes.Count > 0 && takes.All(t => t == "uploads"));

            // uploads asked for from a phone: handed to the front end, only ids that are StormAmp's,
            // and "every song waiting" only when that's what was asked
            var heard = new List<string>();
            up.UploadAsked += only => { lock (heard) heard.Add(only is null ? "all" : string.Join(",", only)); };
            lock (asks)
            {
                asks.Enqueue(new JsonObject { ["rks"] = new JsonArray("101", "<x>", "102", "101") });
                asks.Enqueue(new JsonObject { ["rks"] = null });
                asks.Enqueue(new JsonObject { ["rks"] = new JsonArray("../etc") });
            }
            until = DateTime.UtcNow.AddSeconds(10);
            while (DateTime.UtcNow < until && asks.Count > 0) await Task.Delay(50);
            await Task.Delay(300);
            lock (heard) Is("each upload asked for reached the front end", string.Join(" | ", heard), "101,102 | all");

            notForYou = true;               // (they chose another way on the page)
            until = DateTime.UtcNow.AddSeconds(10);
            while (DateTime.UtcNow < until && up.RelayState().Connected) await Task.Delay(50);
            Ok("not this person's way: not connected", !up.RelayState().Connected);
            Is("and StormAmp's reason shown", up.RelayState().Note, "Not your way");
            stop2.Cancel();
            await loop;
            Is("stopped when the app closes", up.RelayState().Connected, false);

            // ---- which playlists are changed: only one this sync has read, or made (audit 2026-11-27)
            var working = new Relay.Playlists();
            JsonObject Edit(long n, string pid) => new()
            {
                ["id"] = n, ["method"] = "POST", ["url"] = ytmApi + "browse/edit_playlist?alt=json",
                ["body"] = "{\"playlistId\":\"" + pid + "\",\"actions\":[{\"action\":\"ACTION_ADD_VIDEO\",\"addedVideoId\":\"v\"}]}",
            };
            var was = arrived.Count;
            Ok("a playlist not read yet isn't changed", (await Relay.AnswerAsync(Edit(20, "PLread"), session, http, synced: working))["refused"]?.GetValue<bool>() == true);
            Is("and nothing reached YouTube Music", arrived.Count, was);
            await Relay.AnswerAsync(new JsonObject { ["id"] = 21, ["method"] = "POST", ["url"] = ytmApi + "browse?alt=json",
                                                      ["body"] = "{\"browseId\":\"VLPLread\"}" }, session, http, synced: working);
            Is("read, it is", (await Relay.AnswerAsync(Edit(22, "PLread"), session, http, synced: working))["status"]?.GetValue<int>(), 200);
            var made = await Relay.AnswerAsync(new JsonObject { ["id"] = 23, ["method"] = "POST", ["url"] = ytmApi + "playlist/create?alt=json",
                                                                 ["body"] = "{\"title\":\"t\",\"privacyStatus\":\"PRIVATE\"}" }, session, http, synced: working);
            Ok("one made", made["text"]?.GetValue<string>()?.Contains("PLmade") == true);
            Is("is changed too", (await Relay.AnswerAsync(Edit(24, "PLmade"), session, http, synced: working))["status"]?.GetValue<int>(), 200);
            Ok("but still not another", (await Relay.AnswerAsync(Edit(25, "PLother"), session, http, synced: working))["refused"]?.GetValue<bool>() == true);
            Is("what reached YouTube Music: the read, the make and the two edits", arrived.Count - was, 4);
        }
        finally
        {
            Endpoints.Origin = wasOrigin;
            YtmUploader.RelayRest = wasRest;
            YtmUploader.RelayRetry = wasRetry;
            try { Directory.Delete(folder, true); } catch (IOException) { }
        }
    }

    static string Row(string id, string title, string artist, string length) =>
        "{\"musicResponsiveListItemRenderer\":{\"flexColumns\":["
        + Col(title) + "," + Col(artist) + "," + Col(length)
        + "],\"playlistItemData\":{\"videoId\":\"" + id + "\"}}}";

    static string Col(string text) =>
        "{\"musicResponsiveListItemFlexColumnRenderer\":{\"text\":{\"runs\":[{\"text\":"
        + System.Text.Json.JsonSerializer.Serialize(text) + "}]}}}";

    // ---------------------------------------------------------------- the stand-in web server
    /// <summary>What the real StormAmp refuses before anything else (app.py _guard): a write
    /// without its X-PPE header. Every stand-in StormAmp here does the same, so a call that
    /// forgets it fails here too and not only on the real server (it did, 15 November 2026).</summary>
    static bool Refused(HttpListenerContext ctx)
    {
        if (ctx.Request.HttpMethod == "GET" || ctx.Request.Headers["X-PPE"] == "1") return false;
        ctx.Response.StatusCode = 403;
        Say(ctx, "application/json", Encoding.UTF8.GetBytes("{\"error\":\"Missing X-PPE header\"}"));
        return true;
    }

    static void Say(HttpListenerContext ctx, string type, byte[] body)
    {
        ctx.Response.ContentType = type;
        ctx.Response.ContentLength64 = body.Length;
        if (body.Length > 0) ctx.Response.OutputStream.Write(body);
        ctx.Response.OutputStream.Close();
    }

    /// <summary>A web server on a port of its own that answers however the test says.</summary>
    sealed class Stand : IDisposable
    {
        readonly HttpListener _l = new();
        public string Address { get; }

        public Stand(Action<HttpListenerContext> answer)
        {
            var port = FreePort();
            Address = $"http://127.0.0.1:{port}";
            _l.Prefixes.Add($"http://127.0.0.1:{port}/");
            _l.Start();
            _ = Task.Run(async () =>
            {
                while (_l.IsListening)
                {
                    HttpListenerContext ctx;
                    try { ctx = await _l.GetContextAsync(); }
                    catch (Exception) { return; }
                    try { answer(ctx); }
                    catch (Exception e)
                    {
                        Bad.Add("the stand-in server fell over: " + e);
                        try { ctx.Response.StatusCode = 500; } catch (Exception) { }
                    }
                    // whatever happened, the answer is finished: a request left open would only
                    // hang the test for a minute and a half and tell us nothing
                    try { ctx.Response.OutputStream.Close(); } catch (Exception) { }
                }
            });
        }

        static int FreePort()
        {
            var s = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0);
            s.Start();
            var port = ((IPEndPoint)s.LocalEndpoint).Port;
            s.Stop();
            return port;
        }

        public void Dispose()
        {
            try { _l.Stop(); } catch (Exception) { }
            ((IDisposable)_l).Dispose();
        }
    }

    /// <summary>A cut-down YouTube Music answer, shaped the way the real one is: a list whose rows
    /// are musicResponsiveListItemRenderers, buried under whatever else it sends.</summary>
    const string Canned = """
    {
      "contents": { "singleColumnBrowseResultsRenderer": { "tabs": [ { "tabRenderer": { "content": {
        "sectionListRenderer": { "contents": [ { "musicShelfRenderer": {
          "title": { "runs": [ { "text": "A heading" } ] },
          "contents": [
            { "musicResponsiveListItemRenderer": {
                "flexColumns": [
                  { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [ { "text": "Basura! Basura!" } ] } } },
                  { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [ { "text": "Ensemble Studios" } ] } } },
                  { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [ { "text": "Age of Empires II" } ] } } },
                  { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [ { "text": "2:14" } ] } } }
                ],
                "playlistItemData": { "videoId": "UPLOADED1" }
            } },
            { "musicResponsiveListItemRenderer": {
                "flexColumns": [
                  { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [ { "text": "Still Being Processed" } ] } } },
                  { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [ { "text": "Someone" } ] } } }
                ],
                "overlay": { "musicItemThumbnailOverlayRenderer": { "content": { "musicPlayButtonRenderer": {
                  "playNavigationEndpoint": { "watchEndpoint": { "videoId": "UPLOADED2" } } } } } }
            } },
            { "musicResponsiveListItemRenderer": {
                "flexColumns": [
                  { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [ { "text": "A row with no song behind it" } ] } } }
                ]
            } }
          ]
        } } ] } } } } ] } }
    }
    """;
}
