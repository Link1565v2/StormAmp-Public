using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO.Compression;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using StormAmp.TvSign;
using StormAmp.YtmClient.Secrets;

// tvsign's checks.
//   StormAmp.TvSign.SelfTest                                   stand-in tools and server (no TV, no network)
//   StormAmp.TvSign.SelfTest real <tizen-studio> <certs> <pw>  Samsung's real packager, test certificates
//   StormAmp.TvSign.SelfTest fake tizen|sdb ...                (the stand-in tools themselves: run by the checks)
// The launcher's files are found from here upwards (tizen/config.xml), or given as --launcher <folder>.

static class Program
{
    static readonly List<string> Fails = [];
    static int _passed;

    static void Ok(bool c, string what)
    {
        if (c) { _passed++; Console.WriteLine("ok   " + what); }
        else { Fails.Add(what); Console.WriteLine("FAIL " + what); }
    }

    static int Main(string[] args)
    {
        if (args.Length > 0 && args[0] == "fake") return Fake.Run(args[1], args[2..]);
        var launcher = LauncherFolder(args);
        if (launcher is null) { Console.WriteLine("Can't find the launcher's files (tizen/config.xml): give --launcher <folder>"); return 2; }
        try
        {
            if (args.Length >= 4 && args[0] == "real") Real(args[1], args[2], args[3], launcher);
            else Offline(launcher);
        }
        catch (Exception e) { Fails.Add("threw: " + e); Console.WriteLine("FAIL threw: " + e); }
        Console.WriteLine(Fails.Count == 0 ? $"ok tvsign ({_passed} checks)" : $"FAIL tvsign: {Fails.Count} of {_passed + Fails.Count}\n  " + string.Join("\n  ", Fails));
        return Fails.Count == 0 ? 0 : 1;
    }

    static string? LauncherFolder(string[] args)
    {
        int at = Array.IndexOf(args, "--launcher");
        if (at >= 0 && at + 1 < args.Length) return args[at + 1];
        for (var d = new DirectoryInfo(AppContext.BaseDirectory); d is not null; d = d.Parent)
            if (File.Exists(Path.Combine(d.FullName, "tizen", "config.xml"))) return Path.Combine(d.FullName, "tizen");
        return null;
    }

    static readonly string[] LauncherNames = [.. SamsungTv.AppFiles, "icon.png", "icon-ru7100.png"];

    static string LauncherJson(string folder, bool playing, string? version = null)
    {
        var files = new JsonObject();
        foreach (var f in LauncherNames) files[f] = Convert.ToBase64String(File.ReadAllBytes(Path.Combine(folder, f)));
        files["../evil.txt"] = Convert.ToBase64String("nope"u8.ToArray());
        version ??= Regex.Match(File.ReadAllText(Path.Combine(folder, "config.xml")), @"<widget[^>]*\sversion=""([^""]+)""").Groups[1].Value;
        return new JsonObject { ["version"] = version, ["files"] = files, ["playing"] = playing }.ToJsonString();
    }

    static void WaitFor(Func<bool> c, int seconds, string what)
    {
        var end = DateTime.UtcNow.AddSeconds(seconds);
        while (!c() && DateTime.UtcNow < end) Thread.Sleep(50);
        if (!c()) Console.WriteLine("  (gave up waiting for " + what + ")");
    }

    static byte[] MakeP12(string password)
    {
        using var rsa = RSA.Create(2048);
        var req = new CertificateRequest("CN=test", rsa, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        using var cert = req.CreateSelfSigned(DateTimeOffset.UtcNow.AddMinutes(-5), DateTimeOffset.UtcNow.AddDays(2));
        return cert.Export(X509ContentType.Pkcs12, password);
    }

    static string Temp(string prefix)
    {
        var d = Path.Combine(Path.GetTempPath(), prefix + Guid.NewGuid().ToString("N")[..8]);
        Directory.CreateDirectory(d);
        return d;
    }

    static List<string> LeftOver() => [.. Directory.GetDirectories(Path.GetTempPath(), "stormamp-tvsign-*").Select(x => Path.GetFileName(x)!)];

    /// <summary>A tvCall answer that's {"error": ...} (a state has "error" too, among much else).</summary>
    static bool Err(JsonNode r) => r is JsonObject o && o.Count == 1 && o.ContainsKey("error");

    static void Rm(string d) { if (Directory.Exists(d)) Directory.Delete(d, true); }

    // ======================================================================== offline, with stand-ins
    static void Offline(string launcher)
    {
        bool win = OperatingSystem.IsWindows();
        var d = Temp("stv-");
        Environment.SetEnvironmentVariable("FAKE_TIZEN_DIR", d);
        Environment.SetEnvironmentVariable("XDG_DATA_HOME", Path.Combine(d, "xdg"));     // (Linux's secret store: here, not the real one)
        var leftBefore = LeftOver();

        // a stand-in tizen-studio: tools/ide/bin/tizen(.bat), tools/sdb(.bat), tools/.tizen-cli-config
        var root = Path.Combine(d, "tizen-studio");
        Directory.CreateDirectory(Path.Combine(root, "tools", "ide", "bin"));
        var self = Environment.ProcessPath!;
        var tizen = Path.Combine(root, "tools", "ide", "bin", win ? "tizen.bat" : "tizen");
        var sdb = Path.Combine(root, "tools", win ? "sdb.bat" : "sdb");
        foreach (var (exe, tool) in new[] { (tizen, "tizen"), (sdb, "sdb") })
        {
            if (win) File.WriteAllText(exe, $"@\"{self}\" fake {tool} %*\r\n");
            else
            {
                File.WriteAllText(exe, $"#!/bin/sh\nexec \"{self}\" fake {tool} \"$@\"\n");
                File.SetUnixFileMode(exe, (UnixFileMode)0b111_101_101);
            }
        }
        Environment.SetEnvironmentVariable("FAKE_TIZEN_ROOT", root);
        var cfg = Path.Combine(root, "tools", ".tizen-cli-config");
        var cfgBytes = "#This is generated by Tizen CLI! (1.2)\ndefault.sdb.timeout=60000\ndefault.profiles.path=X\\:\\\\keep\\\\profiles.xml\n"u8.ToArray();
        File.WriteAllBytes(cfg, cfgBytes);
        File.WriteAllText(Path.Combine(d, "tvs.json"), """{"10.9.9.1": "6.5", "10.9.9.2": "5.0", "10.9.9.3": "7.0"}""");

        // certificates: in a SamsungCertificate folder of a home folder (Samsung's own place)
        var home = Path.Combine(d, "home");
        var certs = Path.Combine(home, "SamsungCertificate", "MyTVs");
        Directory.CreateDirectory(certs);
        File.WriteAllBytes(Path.Combine(certs, "author.p12"), MakeP12("authpw"));
        File.WriteAllBytes(Path.Combine(certs, "distributor.p12"), MakeP12("distpw"));
        File.WriteAllText(Path.Combine(certs, "device-profile.xml"),
            "<Profile><TestDeviceInfo><TestDevice>AAA</TestDevice><TestDevice>BBB</TestDevice></TestDeviceInfo></Profile>");

        // the stand-in StormAmp server
        bool playing = false, refuse = false;
        var jobs = new ConcurrentQueue<string>();
        using var server = new StandIn((method, path, body) =>
        {
            if (refuse && path.StartsWith("/api/tvapp/")) return (403, """{"error":"Not allowed"}""");
            if (path == "/api/tvapp/launcher") return (200, LauncherJson(launcher, playing));
            if (path == "/api/tvapp/relay/next")
            {
                var end = DateTime.UtcNow.AddSeconds(1.5);
                while (DateTime.UtcNow < end) { if (jobs.TryDequeue(out var j)) return (200, j); Thread.Sleep(50); }
                return (200, """{"job":null}""");
            }
            if (path == "/api/tvapp/relay/state" && method == "POST") return (200, "{}");
            return (404, """{"error":"Not found"}""");
        });

        var data = Path.Combine(d, "data");
        var store = SecretStore.ForThisComputer(data);
        var tv = new SamsungTv(data, store, () => server.Base, () => "ppe_session=abc")
        {
            ToolsOverride = () => new ToolSet(root, tizen, sdb, "chosen"),
            TvInfoFor = (host, _) => host.StartsWith("10.9.9.") ? new SamsungTv.TvInfo("TV " + host, "QA00", "Tizen", true, "10.9.9.9") : null,
            AutoFirst = TimeSpan.FromHours(1),
            StateEvery = TimeSpan.FromSeconds(2),
            LookAround = false,         // (never the computer's real home folders, Tizen or signing keys)
        };
        tv.ExtraHomes.Add(home);
        var changes = 0;
        tv.Changed += _ => Interlocked.Increment(ref changes);
        List<JsonNode> Calls() => File.Exists(Path.Combine(d, "calls.txt"))
            ? [.. File.ReadAllLines(Path.Combine(d, "calls.txt")).Select(l => JsonNode.Parse(l)!)] : [];
        List<JsonNode> Kind(string k) => [.. Calls().Where(c => c[0]!.GetValue<string>() == k)];
        JsonObject Wait() { tv.Wait(TimeSpan.FromMinutes(3)); return tv.Info(); }

        // ---- the .p12 check
        Ok(SamsungTv.Opens(Path.Combine(certs, "author.p12"), "authpw") == true, "the right password opens a .p12");
        Ok(SamsungTv.Opens(Path.Combine(certs, "author.p12"), "nope") == false, "a wrong one doesn't");
        File.WriteAllBytes(Path.Combine(d, "junk.p12"), [1, 2, 3, 4]);
        Ok(SamsungTv.Opens(Path.Combine(d, "junk.p12"), "x") is null, "a file that isn't a .p12 can't be told (left to the packager)");

        // ---- certificates found, saved, checked
        var found = tv.DetectCerts();
        Ok(found.Any(f => string.Equals(f.Folder, certs, StringComparison.OrdinalIgnoreCase) && f.Duids.SequenceEqual(["AAA", "BBB"])),
            "finds the certificates in SamsungCertificate, with the DUIDs");
        var certsCall = JsonNode.Parse(tv.Call("certs", "{}"))!;
        Ok(certsCall["found"] is JsonArray fa && fa.Count >= 1 && fa[0]!["duids"] is JsonArray, "tvCall certs: {found:[{folder,name,duids}]}");
        foreach (var (a, b) in new[] { ("authpw-no", "distpw"), ("authpw", "nope") })
        {
            var r = JsonNode.Parse(tv.Call("profile", new JsonObject { ["name"] = "My TVs", ["folder"] = certs, ["author"] = a, ["distributor"] = b }.ToJsonString()))!;
            Ok(S(r["error"]).Contains("doesn't open"), $"a wrong password refused on Save: {r["error"]}");
        }
        var saved = JsonNode.Parse(tv.Call("profile", new JsonObject { ["name"] = "My TVs", ["folder"] = certs, ["author"] = "authpw", ["distributor"] = "distpw" }.ToJsonString()))!;
        Ok(!Err(saved) &&saved["profiles"]![0]!["name"]!.GetValue<string>() == "My TVs", "saved: the new state comes back");
        var plain = File.ReadAllText(Path.Combine(data, "tvsign.json"));
        Ok(!plain.Contains("authpw") && !plain.Contains("distpw") && plain.Contains("My TVs"), "the passwords aren't in the plain settings file (tvsign.json)");
        Ok(tv.Passwords("My TVs") == ("authpw", "distpw"), "they're in the secret store, and come back");
        if (win)
        {
            var dpapi = Directory.GetFiles(data, "tvsign.*.dpapi");
            Ok(dpapi.Length == 2 && dpapi.All(f => !Encoding.UTF8.GetString(File.ReadAllBytes(f)).Contains("authpw")
                                                  && !Encoding.Unicode.GetString(File.ReadAllBytes(f)).Contains("authpw")),
                "Windows: kept DPAPI-encrypted (two .dpapi files, no password in them)");
        }
        else
        {
            var files = Directory.GetFiles(Path.Combine(d, "xdg", "stormamp"), "tvsign.*");
            Ok(files.Length == 2 && files.All(f => (File.GetUnixFileMode(f) & (UnixFileMode)0b000_111_111) == 0),
                "Linux: kept in files only this user can read (0600)");
        }
        tv.Call("profile", new JsonObject { ["name"] = "My TVs", ["folder"] = certs, ["author"] = "", ["distributor"] = "" }.ToJsonString());
        Ok(tv.Passwords("My TVs") == ("authpw", "distpw"), "saved again with the passwords left empty: the saved ones kept");
        Ok(!tv.StateJson().Contains("authpw") && !tv.StateJson().Contains("distpw"), "the page never gets the passwords");

        // ---- TVs
        foreach (var h in new[] { "10.9.9.1", "10.9.9.2", "10.9.9.3", "10.9.9.4" })
            Ok(!Err(JsonNode.Parse(tv.Call("addtv", new JsonObject { ["host"] = h }.ToJsonString()))!), "added " + h);
        Ok(S(JsonNode.Parse(tv.Call("addtv", """{"host":"10.9.9.1"}"""))!["error"]).Contains("already"), "a TV isn't added twice");
        foreach (var bad in new[] { "-x", "a b", "" })
            Ok(Err(JsonNode.Parse(tv.Call("addtv", new JsonObject { ["host"] = bad }.ToJsonString()))!), $"a bad address refused: '{bad}'");
        var st0 = tv.Info();
        var tvs = st0["tvs"]!.AsArray();
        Ok(tvs[0]!["name"]!.GetValue<string>() == "TV 10.9.9.1" && tvs[1]!["name"]!.GetValue<string>() == "TV 10.9.9.2", "TVs named from Samsung's own info");
        Ok(tvs.All(t => t!["profile"]!.GetValue<string>() == "My TVs"), "TVs take the saved certificates");
        Ok(st0["where"]!.GetValue<string>() == "app" && st0["docker"]!.GetValue<bool>() == false && st0["relay"] is JsonObject, "state: where app, docker false, relay");
        string id0 = S(tvs[0]!["id"]);

        // ---- updating: the launcher from the server, the build by Tizen version, the passwords to the packager
        Ok(JsonNode.Parse(tv.Call("update", """{"tvs":null}"""))!["busy"]!.GetValue<bool>(), "tvCall update answers at once, busy");
        var st = Wait();
        var res = st["results"]!.AsArray().ToDictionary(r => S(r!["name"]), r => r!);
        Ok(S(st["phase"]) == "partly" && res.Values.Count(r => r["ok"]!.GetValue<bool>()) == 3, $"three updated, one not: {S(st["phase"])} {S(st["detail"])} {S(st["error"])}");
        Ok(res.TryGetValue("TV 10.9.9.4", out var r4) && S(r4["msg"]).Contains("Developer Mode Host PC IP"), "the TV that doesn't answer is said plainly");
        Ok(!File.Exists(Path.Combine(data, "tvsign", "..", "evil.txt")) && !File.Exists(Path.Combine(d, "evil.txt")), "a file name the launcher hasn't got is never written");
        Ok(tv.AppVersion().Length > 0 && S(st["app"]) == tv.AppVersion() && st["appOk"]!.GetValue<bool>(), $"the launcher's version from the server: {tv.AppVersion()}");
        var pk = Kind("package");
        Ok(pk.Count == 2, $"each kind signed once for three TVs: {pk.Count}");
        var want = win ? "pwd-file:authpw" : "typed:authpw";
        Ok(pk.All(c => S(c[1]![0]) == want && S(c[1]![1]) == (win ? "pwd-file:distpw" : "typed:distpw")),
            $"the packager got the passwords ({(win ? "Tizen .pwd files that decrypt to them" : "typed at its prompts through a pseudo-terminal")}): {string.Join(",", pk.Select(c => c[1]!.ToJsonString()))}");
        long sq = new FileInfo(Path.Combine(launcher, "icon.png")).Length, wide = new FileInfo(Path.Combine(launcher, "icon-ru7100.png")).Length;
        Ok(pk.Select(c => c[3]!.GetValue<long>()).OrderBy(x => x).SequenceEqual(new[] { sq, wide }.OrderBy(x => x)), "one square-icon build (Tizen 6+) and one wide-icon build (Tizen 5)");
        var wantFiles = SamsungTv.AppFiles.Append("icon.png").OrderBy(x => x, StringComparer.Ordinal).ToArray();
        Ok(pk.All(c => c[2]!.AsArray().Select(x => S(x)).OrderBy(x => x, StringComparer.Ordinal).SequenceEqual(wantFiles)), "only the launcher's own files are signed");
        var inst = Kind("install").Select(c => S(c[1])).OrderBy(x => x).ToList();
        Ok(inst.SequenceEqual(["10.9.9.1:26101", "10.9.9.2:26101", "10.9.9.3:26101"]), $"installed on the three: {string.Join(",", inst)}");
        Ok(File.ReadAllBytes(cfg).SequenceEqual(cfgBytes), "Tizen's .tizen-cli-config put back byte for byte");
        var ver = tv.AppVersion();
        var conf = tv.Info()["tvs"]!.AsArray();
        Ok(conf.Take(3).All(t => S(t!["installed"]) == ver) && S(conf[3]!["installed"]) == "", "installed versions kept");
        Ok(conf.First(t => S(t!["host"]) == "10.9.9.2")!["tizen"]!.GetValue<string>() == "5.0", "each TV's Tizen version kept");

        File.Delete(cfg);                    // (a fresh install has none until Tizen first writes it)
        Rm(tv.Builds);
        tv.Update([id0]);
        st = Wait();
        Ok(st["results"]!.AsArray().FirstOrDefault()?["ok"]?.GetValue<bool>() == true && Kind("package-unsigned").Count == 0, "signs with no .tizen-cli-config there before");
        Ok(!File.Exists(cfg), "and leaves none behind");
        File.WriteAllBytes(cfg, cfgBytes);
        var left = LeftOver().Except(leftBefore).ToList();
        Ok(left.Count == 0, $"no signing folders left behind: {string.Join(",", left)}");

        // ---- an unsigned package (Samsung's packager couldn't use the profile) is never installed
        Rm(tv.Builds);
        SamsungTv.ProfileName = "SomethingElse";
        int nInst = Kind("install").Count;
        tv.Update([id0]);
        st = Wait();
        SamsungTv.ProfileName = "StormAmpSign";
        var r0 = st["results"]!.AsArray().FirstOrDefault();
        Ok(r0 is not null && !r0["ok"]!.GetValue<bool>() && S(r0["msg"]).Contains("didn't sign"), $"an unsigned .wgt refused: {S(r0?["msg"])}");
        Ok(Kind("install").Count == nInst, "and nothing installed");

        // ---- a wrong saved password: the packager's own refusal, said plainly
        var pkBefore = Kind("package").Count;
        store.Write(SecretName("My TVs", "author"), "wrongpw");
        Rm(tv.Builds);
        tv.Update([id0]);
        st = Wait();
        r0 = st["results"]!.AsArray().FirstOrDefault();
        Ok(r0 is not null && S(r0["msg"]).Contains("password is wrong") && !S(r0["msg"]).Contains("wrongpw"), $"a wrong password at signing said (and never shown): {S(r0?["msg"])}");
        Ok(File.ReadAllBytes(cfg).SequenceEqual(cfgBytes), "the .tizen-cli-config put back after a failure too");
        store.Write(SecretName("My TVs", "author"), "authpw");
        tv.Update([id0]);
        Wait();

        // ---- a build is kept: updating again signs nothing new
        int n = Kind("package").Count;
        tv.Update([id0]);
        Wait();
        Ok(Kind("package").Count == n, "an update with nothing changed signs nothing (the build is kept)");

        // ---- automatic updates: off, then on but a TV playing, then on and something behind
        foreach (var t in tv.Info()["tvs"]!.AsArray()) tv.SetInstalled(S(t!["id"]), "1.0.0");
        Ok(!tv.AutoOnce().Result, "automatic updates off: nothing");
        Ok(JsonNode.Parse(tv.Call("auto", """{"on":true}"""))!["auto"]!.GetValue<bool>(), "tvCall auto {on:true}");
        playing = true;
        Ok(!tv.AutoOnce().Result, "never while the server says a TV is playing");
        playing = false;
        int before = Kind("install").Count;
        Ok(tv.AutoOnce().Result, "behind and nothing playing: it updates");
        st = Wait();
        Ok(Kind("install").Count == before + 3, "the TVs that answer, only");
        Ok(S(st["by"]) == "auto", "said as automatic");

        tv.Check();
        st = Wait();
        var cres = st["results"]!.AsArray();
        Ok(cres.Count == 4 && cres.Count(r => r!["ok"]!.GetValue<bool>()) == 3 && cres.Where(r => r!["ok"]!.GetValue<bool>()).All(r => S(r!["msg"]).Contains("StormAmp is on it")),
            "Check: three reached, StormAmp on them");

        // ---- the relay: a job asked for with an API key runs here, and how it went is posted back
        tv.Start();
        WaitFor(() => tv.Info()["relay"]!["connected"]!.GetValue<bool>(), 10, "the relay");
        Ok(tv.Info()["relay"]!["connected"]!.GetValue<bool>(), "the relay connects (signed in, with the grant)");
        int instR = Kind("install").Count;
        jobs.Enqueue(new JsonObject { ["job"] = new JsonObject { ["id"] = 7, ["action"] = "update", ["tvs"] = new JsonArray(id0), ["tv"] = null } }.ToJsonString());
        WaitFor(() => server.Posted("/api/tvapp/relay/state").Any(b => b.Contains("\"done\"")), 60, "the job's done");
        var doneBody = server.Posted("/api/tvapp/relay/state").Select(b => JsonNode.Parse(b)!).FirstOrDefault(b => b["done"] is not null);
        Ok(doneBody is not null && doneBody["done"]!["id"]!.GetValue<long>() == 7 && doneBody["done"]!["ok"]!.GetValue<bool>()
           && doneBody["done"]!["results"]!.AsArray().Count == 1, $"relay job ran the update and posted done: {doneBody?["done"]?.ToJsonString()}");
        Ok(Kind("install").Count == instR + 1, "and it installed on the TV asked for");
        jobs.Enqueue("""{"job":{"id":8,"action":"check","tvs":null,"tv":null}}""");
        WaitFor(() => server.Posted("/api/tvapp/relay/state").Any(b => b.Contains("\"id\":8")), 60, "the check's done");
        var d8 = server.Posted("/api/tvapp/relay/state").Select(b => JsonNode.Parse(b)!).FirstOrDefault(b => b["done"]?["id"]?.GetValue<long>() == 8);
        Ok(d8 is not null && d8["done"]!["ok"]!.GetValue<bool>() && d8["done"]!["results"]!.AsArray().Count == 4, "a relayed check: done, four results");
        Ok(server.Posted("/api/tvapp/relay/state").All(b => !b.Contains("authpw") && !b.Contains("distpw")) && server.Posted("/api/tvapp/relay/state").All(b => JsonNode.Parse(b)!["state"]!["where"]!.GetValue<string>() == "app"),
            "the states posted carry no secrets");
        Ok(server.Requests.All(r => r.cookie == "ppe_session=abc" && r.ppe), "signed in as the app's page (its cookie, X-PPE)");
        tv.Close();

        // ---- 403: no grant: the relay waits quietly (ten minutes), never an error
        refuse = true;
        var tv2 = new SamsungTv(Path.Combine(d, "data2"), store, () => server.Base, () => "ppe_session=abc") { AutoFirst = TimeSpan.FromHours(1), LookAround = false };
        int asked0 = server.Requests.Count(r => r.path == "/api/tvapp/relay/next");
        tv2.Start();
        Thread.Sleep(3000);
        int asked = server.Requests.Count(r => r.path == "/api/tvapp/relay/next") - asked0;
        var st2 = tv2.Info();
        Ok(asked == 1 && !st2["relay"]!["connected"]!.GetValue<bool>() && S(st2["error"]) == "", $"403: asked once, then left alone (asked {asked}), no error shown");
        tv2.Close();
        refuse = false;

        // ---- the .tizen-cli-config written as Java does (\ : = escaped, other letters as \\uXXXX)
        var cfgBefore = File.ReadAllBytes(cfg);
        using (new SamsungTv.ProfilesPath(root, "C:\\Tëst=x\\profiles.xml"))
        {
            var text = File.ReadAllText(cfg, Encoding.Latin1);
            Ok(text.Contains("default.profiles.path=C\\:\\\\T\\u00ebst\\=x\\\\profiles.xml") && text.Contains("default.sdb.timeout=60000")
               && Regex.Matches(text, "default.profiles.path").Count == 1, "the profile path escaped as Java reads it, the rest kept");
        }
        Ok(File.ReadAllBytes(cfg).SequenceEqual(cfgBefore), "and put back");

        // ---- Tizen's folder chosen by the tool itself; nonsense refused
        Ok(S(JsonNode.Parse(tv.Call("tizenpath", new JsonObject { ["path"] = Path.Combine(d, "nothing") }.ToJsonString()))!["error"]).Contains("no Tizen Studio"), "a folder without Tizen refused");
        Ok(S(JsonNode.Parse(tv.Call("nonsense", "{}"))!["error"]).Length > 0, "an unknown action: an error, not a throw");

        // ---- forgetting the certificates takes the passwords away
        var forgot = JsonNode.Parse(tv.Call("forgetprofile", """{"name":"My TVs"}"""))!;
        Ok(forgot["profiles"]!.AsArray().Count == 0 && forgot["tvs"]!.AsArray().All(t => S(t!["profile"]) == ""), "Forget: no certificates, the TVs' choice cleared");
        Ok(store.Read(SecretName("My TVs", "author")) is null && store.Read(SecretName("My TVs", "dist")) is null, "and the passwords are gone from the store");
        Ok(S(JsonNode.Parse(tv.Call("update", "{}"))!["error"]).Contains("certificates"), "updating with no certificates said");
        Ok(JsonNode.Parse(tv.Call("removetv", new JsonObject { ["tv"] = id0 }.ToJsonString()))!["tvs"]!.AsArray().Count == 3, "a TV removed");
        Ok(changes > 10, $"every change told to the page (ppeTv): {changes}");

        try { Directory.Delete(d, true); } catch { }
    }

    static string SecretName(string profile, string which) =>
        "tvsign." + Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(profile)))[..16].ToLowerInvariant() + "." + which;

    static string S(JsonNode? n) { try { return n?.GetValue<string>() ?? ""; } catch { return n?.ToString() ?? ""; } }

    // ======================================================================== Samsung's real packager
    static void Real(string root, string certDir, string pw, string launcher)
    {
        var d = Temp("stv-real-");
        Environment.SetEnvironmentVariable("XDG_DATA_HOME", Path.Combine(d, "xdg"));
        var leftBefore = LeftOver();
        using var server = new StandIn((m, p, b) => p == "/api/tvapp/launcher" ? (200, LauncherJson(launcher, false)) : (404, "{}"));
        var data = Path.Combine(d, "data");
        var store = SecretStore.ForThisComputer(data);
        var tv = new SamsungTv(data, store, () => server.Base, () => null) { LookAround = false };
        Console.WriteLine($"  Tizen: {root}  certificates: {certDir}  on {Environment.OSVersion}");
        Ok(!Err(JsonNode.Parse(tv.Call("tizenpath", new JsonObject { ["path"] = root }.ToJsonString()))!), "Samsung's real Tizen CLI chosen");
        var cfg = Path.Combine(root, "tools", ".tizen-cli-config");
        var before = File.Exists(cfg) ? File.ReadAllBytes(cfg) : null;
        Console.WriteLine($"  .tizen-cli-config before: {(before is null ? "none" : before.Length + " bytes")}");
        Ok(SamsungTv.Opens(Path.Combine(certDir, "author.p12"), pw) == true && SamsungTv.Opens(Path.Combine(certDir, "distributor.p12"), pw) == true,
            "the real test certificates open with their password (the .p12 MAC check)");
        var wrong = JsonNode.Parse(tv.Call("profile", new JsonObject { ["name"] = "Test", ["folder"] = certDir, ["author"] = "wrongpw", ["distributor"] = pw }.ToJsonString()))!;
        Ok(S(wrong["error"]).Contains("doesn't open the author"), $"a wrong password refused on Save: {S(wrong["error"])}");
        var ok = JsonNode.Parse(tv.Call("profile", new JsonObject { ["name"] = "Test", ["folder"] = certDir, ["author"] = pw, ["distributor"] = pw }.ToJsonString()))!;
        Ok(!Err(ok), "saved: " + (Err(ok) ? S(ok["error"]) : "ok"));
        Ok(!File.ReadAllText(Path.Combine(data, "tvsign.json")).Contains(pw), "the password isn't in tvsign.json");
        Ok(tv.RefreshLauncher(), "the launcher's files from the (stand-in) server");
        foreach (var v in new[] { "square", "wide" })
        {
            var sw = Stopwatch.StartNew();
            string wgt;
            try { wgt = tv.Build("Test", v); }
            catch (TvSignException e) { Ok(false, $"{v}: signing: {e.Message}"); continue; }
            List<string> names;
            using (var z = ZipFile.OpenRead(wgt)) names = [.. z.Entries.Select(e => e.FullName).OrderBy(x => x)];
            Console.WriteLine($"  {v}: {new FileInfo(wgt).Length} bytes in {sw.Elapsed.TotalSeconds:0.0} s: {string.Join(" ", names)}");
            Ok(names.Contains("author-signature.xml") && names.Contains("signature1.xml"), $"{v}: Samsung's packager signed it (author-signature.xml + signature1.xml)");
            using (var z = ZipFile.OpenRead(wgt))
            {
                var icon = z.GetEntry("icon.png")!;
                Ok(icon.Length == new FileInfo(Path.Combine(launcher, v == "square" ? "icon.png" : "icon-ru7100.png")).Length, $"{v}: the {(v == "square" ? "square" : "wide")} icon as icon.png");
                var sig = new StreamReader(z.GetEntry("author-signature.xml")!.Open()).ReadToEnd();
                Ok(sig.Contains("<SignatureValue") && sig.Contains("X509Certificate"), $"{v}: a real XML signature with the certificate in it");
            }
            var sw2 = Stopwatch.StartNew();
            Ok(tv.Build("Test", v) == wgt && sw2.Elapsed.TotalSeconds < 2, $"{v}: kept: asked again, the same build at once");
        }
        var after = File.Exists(cfg) ? File.ReadAllBytes(cfg) : null;
        Ok(before is null ? after is null : after is not null && after.SequenceEqual(before), ".tizen-cli-config put back as it was (byte for byte, or none)");
        // a wrong password saved: Samsung's packager refuses, said plainly, and the config put back again
        store.Write(SecretName("Test", "author"), "wrongpw");
        Rm(tv.Builds);
        try { tv.Build("Test", "square"); Ok(false, "a wrong saved password still signed?!"); }
        catch (TvSignException e)
        {
            Console.WriteLine("  wrong saved password: " + e.Message);
            Ok(e.Message.Contains("password is wrong") && !e.Message.Contains("wrongpw"), "a wrong saved password: Samsung's packager refuses, said plainly");
        }
        after = File.Exists(cfg) ? File.ReadAllBytes(cfg) : null;
        Ok(before is null ? after is null : after is not null && after.SequenceEqual(before), ".tizen-cli-config put back after the failure too");
        var left = LeftOver().Except(leftBefore).ToList();
        Ok(left.Count == 0, $"no signing folders left behind: {string.Join(",", left)}");
        try { Directory.Delete(d, true); } catch { }
    }
}

/// <summary>A stand-in StormAmp server on 127.0.0.1: one request a connection, what was asked kept.</summary>
sealed class StandIn : IDisposable
{
    readonly TcpListener _l = new(IPAddress.Loopback, 0);
    readonly Func<string, string, string, (int, string)> _answer;
    public readonly ConcurrentQueue<(string method, string path, string body, string cookie, bool ppe)> Asked = new();
    public List<(string method, string path, string body, string cookie, bool ppe)> Requests => [.. Asked];
    public string Base => $"http://127.0.0.1:{((IPEndPoint)_l.LocalEndpoint).Port}";
    volatile bool _closed;

    public StandIn(Func<string, string, string, (int, string)> answer)
    {
        _answer = answer;
        _l.Start();
        _ = Task.Run(async () =>
        {
            while (!_closed)
            {
                TcpClient c;
                try { c = await _l.AcceptTcpClientAsync(); } catch { return; }
                _ = Task.Run(() => Serve(c));
            }
        });
    }

    public List<string> Posted(string path) => [.. Asked.Where(a => a.path == path && a.method == "POST").Select(a => a.body)];

    void Serve(TcpClient c)
    {
        using (c)
        {
            try
            {
                var s = c.GetStream();
                var head = new StringBuilder();
                var one = new byte[1];
                while (!head.ToString().EndsWith("\r\n\r\n") && s.Read(one, 0, 1) == 1) head.Append((char)one[0]);
                var lines = head.ToString().Split("\r\n");
                var first = lines[0].Split(' ');
                var headers = lines.Skip(1).Where(l => l.Contains(':')).ToDictionary(l => l[..l.IndexOf(':')].Trim().ToLowerInvariant(), l => l[(l.IndexOf(':') + 1)..].Trim());
                int len = headers.TryGetValue("content-length", out var cl) ? int.Parse(cl) : 0;
                var body = new byte[len];
                int got = 0;
                while (got < len) { int n = s.Read(body, got, len - got); if (n <= 0) break; got += n; }
                var text = Encoding.UTF8.GetString(body, 0, got);
                Asked.Enqueue((first[0], first[1], text, headers.GetValueOrDefault("cookie", ""), headers.GetValueOrDefault("x-ppe", "") == "1"));
                var (status, answer) = _answer(first[0], first[1], text);
                var a = Encoding.UTF8.GetBytes(answer);
                var h = Encoding.ASCII.GetBytes($"HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {a.Length}\r\nConnection: close\r\n\r\n");
                s.Write(h);
                s.Write(a);
            }
            catch (IOException) { }
        }
    }

    public void Dispose() { _closed = true; _l.Stop(); }
}

/// <summary>
/// The stand-in `tizen` (package, install) and `sdb` (connect, capability, shell 0 applist), as check_samsungtv.py's
/// FAKE: what they're asked is written to calls.txt. The packager reads the .pwd files the profile names (Windows: a
/// 4-byte length, then the password DPAPI-encrypted, decrypted here to prove it), or asks for the passwords at its
/// prompts as Samsung's does when the profile has none (Linux; read from the pseudo-terminal).
/// </summary>
static class Fake
{
    static string Dir => Environment.GetEnvironmentVariable("FAKE_TIZEN_DIR")!;

    static void Log(JsonArray x) => File.AppendAllText(Path.Combine(Dir, "calls.txt"), x.ToJsonString() + "\n");

    public static int Run(string tool, string[] a)
    {
        // (raw streams: .NET's console would add terminal codes of its own under the pseudo-terminal)
        var o = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };
        var stdin = Console.OpenStandardInput();
        string ReadLine()
        {
            var sb = new List<byte>();
            var one = new byte[1];
            while (stdin.Read(one, 0, 1) == 1 && one[0] != (byte)'\n') if (one[0] != (byte)'\r') sb.Add(one[0]);
            return Encoding.UTF8.GetString([.. sb]);
        }
        if (tool == "sdb")
        {
            Log(new JsonArray([.. new[] { "sdb" }.Concat(a).Select(x => (JsonNode)JsonValue.Create(x)!)]));
            var hosts = JsonNode.Parse(File.ReadAllText(Path.Combine(Dir, "tvs.json")))!.AsObject();
            if (a[0] == "connect")
            {
                var h = a[1].Split(':')[0];
                // (as the real sdb: once it has a TV, it says "already connected")
                var had = Path.Combine(Dir, "had-" + h);
                o.WriteLine(!hosts.ContainsKey(h) ? "failed to connect to " + a[1] : File.Exists(had) ? a[1] + " is already connected" : "connected to " + a[1]);
                if (hosts.ContainsKey(h)) File.WriteAllText(had, "");
                return 0;
            }
            var host = a[0] == "-s" ? a[1].Split(':')[0] : "";
            if (a.Contains("capability")) { o.WriteLine("secure_protocol:enabled\nplatform_version:" + hosts[host]); return 0; }
            if (a.Contains("applist")) { o.WriteLine("\t'StormAmp'\t 'StrmAmpTV1.StormAmp'"); return 0; }
            return 0;
        }
        var root = Environment.GetEnvironmentVariable("FAKE_TIZEN_ROOT")!;
        if (a[0] == "package")
        {
            var outDir = a[Array.IndexOf(a, "-o") + 1];
            var stage = a[Array.IndexOf(a, "--") + 1];
            var cfg = File.ReadAllText(Path.Combine(root, "tools", ".tizen-cli-config"), Encoding.Latin1);
            var m = Regex.Match(cfg, @"(?m)^default\.profiles\.path=([^\r\n]*)");
            var path = m.Success && cfg.StartsWith("#This is generated by Tizen CLI!")
                ? Regex.Replace(m.Groups[1].Value, @"\\(.)", x => x.Groups[1].Value) : "";
            if (!File.Exists(path) || !File.ReadAllText(path).Contains("name=\"StormAmpSign\""))
            {
                // (as Samsung's does: no such profile, so an unsigned package, and it says all went well)
                Log(["package-unsigned"]);
                using (var z = ZipFile.Open(Path.Combine(outDir, "StormAmp.wgt"), ZipArchiveMode.Create))
                    foreach (var f in Directory.GetFiles(stage)) z.CreateEntryFromFile(f, Path.GetFileName(f));
                o.WriteLine("Warning: Not found tizen signature file");
                return 0;
            }
            var prof = File.ReadAllText(path);
            var pws = Regex.Matches(prof, "password=\"([^\"]*)\"").Take(2).Select(x => x.Groups[1].Value).ToList();
            var got = new List<string>();
            if (OperatingSystem.IsWindows())
            {
                foreach (var p in pws)
                {
                    var b = File.ReadAllBytes(p);
                    if (BitConverter.ToInt32(b, 0) != b.Length - 4) { got.Add("bad-length"); continue; }
                    var plain = ProtectedData.Unprotect(b[4..], null, DataProtectionScope.CurrentUser);
                    var s = Encoding.UTF8.GetString(plain);
                    got.Add(s.EndsWith('\0') ? "pwd-file:" + s[..^1] : "no-zero-byte");
                }
            }
            else
            {
                foreach (var who in new[] { "Author", "Distributor1" })
                {
                    o.Write(who + " password: "); o.Flush();
                    got.Add("typed:" + ReadLine().Trim());
                    o.Write("\nSave " + who.ToLowerInvariant() + " password\nYes: (Y), No: (N) ?"); o.Flush();
                    ReadLine();
                }
            }
            var icon = new FileInfo(Path.Combine(stage, "icon.png")).Length;
            Log([.. new JsonNode[] { "package", new JsonArray([.. got.Select(g => (JsonNode)JsonValue.Create(g)!)]),
                new JsonArray([.. Directory.GetFiles(stage).Select(f => (JsonNode)JsonValue.Create(Path.GetFileName(f))!)]), icon }]);
            if (got.Count != 2 || !got[0].EndsWith(":authpw") || !got[1].EndsWith(":distpw"))
            {
                o.WriteLine("\nInvaild password");
                return 1;
            }
            using (var z = ZipFile.Open(Path.Combine(outDir, "StormAmp.wgt"), ZipArchiveMode.Create))
            {
                foreach (var f in Directory.GetFiles(stage)) z.CreateEntryFromFile(f, Path.GetFileName(f));
                using (var w = new StreamWriter(z.CreateEntry("author-signature.xml").Open())) w.Write("<Signature/>");
                using (var w = new StreamWriter(z.CreateEntry("signature1.xml").Open())) w.Write("<Signature/>");
            }
            o.WriteLine("\nPackage File Location: " + outDir);
            return 0;
        }
        if (a[0] == "install")
        {
            Log(["install", a[Array.IndexOf(a, "-s") + 1]]);
            o.WriteLine("app_id[StrmAmpTV1.StormAmp] install completed\nTizen application is successfully installed.");
            return 0;
        }
        return 1;
    }
}
