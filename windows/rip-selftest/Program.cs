using System.Diagnostics;
using System.Text.Json.Nodes;
using StormAmpPlayer;

// Rip CD (StormAmpPlayer/CdRom.cs, Flac.cs, CdRip.cs: the real files) with a stand-in CD drive and a stand-in
// server, so no disc and no StormAmp are needed. Checks: the disc IDs MusicBrainz expects; the FLAC encoder gives
// back every sample (decoded with ffmpeg, when it's on this PC); careful reading fixes a sector that reads wrong
// once and owns up to one that never reads; and whole rips to a folder and to the library, Cancel, a swapped disc
// and a file already there.
//   dotnet run -c Release      (in this folder; not part of tests\run_all.py)
var t = new Tests();
t.Run();
// (audit 18 Dec: with no ffmpeg nothing here proves the FLAC encoder lossless, and it used to say "passed" all the same)
if (t.Skipped > 0) Console.WriteLine($"SKIPPED: {t.Skipped} decode checks, no ffmpeg on this PC: the FLAC encoder was NOT proved lossless");
Console.WriteLine(t.Failed > 0 ? $"Rip CD self-test: {t.Failed} FAILED"
    : t.Skipped > 0 ? $"Rip CD self-test passed, with {t.Skipped} decode checks SKIPPED" : "Rip CD self-test passed");
return t.Failed == 0 ? 0 : 1;

sealed class Tests
{
    public int Failed, Skipped;
    void Check(bool ok, string what, object? got = null)
    {
        Console.WriteLine((ok ? "ok   " : "FAIL ") + what + (ok || got == null ? "" : $"  -> {got}"));
        if (!ok) Failed++;
    }

    static readonly string? Ffmpeg = Find("ffmpeg");
    static string? Find(string exe)
    {
        foreach (var d in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'))
            if (d.Length > 0 && File.Exists(Path.Combine(d, exe + ".exe"))) return Path.Combine(d, exe + ".exe");
        var wg = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Microsoft", "WinGet", "Packages");
        return Directory.Exists(wg) ? Directory.EnumerateFiles(wg, exe + ".exe", SearchOption.AllDirectories).FirstOrDefault() : null;
    }

    public void Run()
    {
        var tmp = Directory.CreateTempSubdirectory("stormamp-rip-");
        try
        {
            DiscIds();
            FlacRoundTrip(tmp.FullName);
            CarefulReading();
            AccurateRipChecks();
            DamagedDiscs();
            Rips(tmp.FullName);
            BadTracksAgain(tmp.FullName);
            RippedAlready(tmp.FullName);
            Remembered(tmp.FullName);
            Clips(tmp.FullName);
            Parsing();
            OverHttp(tmp.FullName);
            Sweeping(tmp.FullName);
        }
        finally { tmp.Delete(true); }
    }

    // ---- MusicBrainz's own example (its "Disc ID Calculation" page) and an Enhanced CD
    void DiscIds()
    {
        var toc = CdToc.Of(1, 6, [(0, true), (15213, true), (32164, true), (46442, true), (63264, true), (80339, true)], 95312);
        Check(toc.MusicBrainzId() == "49HHV7Eb8UKF3aQiNmu1GR8vKTY-", "MusicBrainz's example disc ID", toc.MusicBrainzId());
        var (f, l, lead, offs) = toc.MbToc();
        Check(f == 1 && l == 6 && lead == 95462 && offs[0] == 150 && offs[5] == 80489, "its table of contents, +150 as MusicBrainz counts");
        // audio tracks 1-3 then a data session: the audio ends 11400 sectors before the data track
        var enh = CdToc.Of(1, 4, [(0, true), (20000, true), (40000, true), (70000, false)], 90000);
        Check(enh.Audio.Count == 3 && enh.AudioLeadOut == 58600, "Enhanced CD: the data track left out, the audio's end before it", enh.AudioLeadOut);
        Check(enh.Tracks[2].Sectors == 58600 - 40000, "Enhanced CD: the last audio track ends before the gap", enh.Tracks[2].Sectors);
        Check(enh.MbToc().leadout == 58750 && enh.MbToc().last == 3, "Enhanced CD: MusicBrainz is asked about the audio alone");
    }

    // ---- the encoder: lossless, whatever the audio
    static byte[] Audio(int samples, int seed)
    {
        var b = new byte[samples * 4];
        var rnd = new Random(seed);
        for (int i = 0; i < samples; i++)
        {
            int seg = i / 5000 % 6;
            int l = seg switch
            {
                0 => (int)(12000 * Math.Sin(i * 0.031)),                         // a tone
                1 => rnd.Next(-32768, 32768),                                    // white noise (verbatim beats prediction)
                2 => 0,                                                          // digital silence (constant)
                3 => (i / 50 % 2 == 0) ? 32767 : -32768,                        // full scale square
                4 => (int)(8000 * Math.Sin(i * 0.002) + rnd.Next(-200, 200)),   // quiet, slow
                _ => (int)(30000 * Math.Sin(i * 0.4)),                           // loud, fast
            };
            int r = seg == 2 ? 0 : seg == 1 ? rnd.Next(-32768, 32768) : seg == 5 ? -l : Math.Clamp(l + (int)(3000 * Math.Cos(i * 0.017)), -32768, 32767);
            b[i * 4] = (byte)l; b[i * 4 + 1] = (byte)(l >> 8); b[i * 4 + 2] = (byte)r; b[i * 4 + 3] = (byte)(r >> 8);
        }
        return b;
    }

    byte[]? Decode(string flac)
    {
        if (Ffmpeg == null) return null;
        var p = Process.Start(new ProcessStartInfo(Ffmpeg, $"-v error -i \"{flac}\" -map 0:a -f s16le -acodec pcm_s16le -")
            { RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false })!;
        using var ms = new MemoryStream();
        var err = p.StandardError.ReadToEndAsync();
        p.StandardOutput.BaseStream.CopyTo(ms);
        p.WaitForExit();
        var e = err.Result;
        if (e.Trim().Length > 0) Console.WriteLine("     ffmpeg said: " + e.Trim());
        return p.ExitCode == 0 ? ms.ToArray() : [];   // (the stand-in cover is no real picture: ffmpeg says so, and the audio still has to match)
    }

    /// <summary>(audit 18 Dec) Decode, or with no ffmpeg null: counted and said, so the run can't read as having checked it.</summary>
    byte[]? DecodeOrSkip(string flac, string what)
    {
        var back = Decode(flac);
        if (back == null) { Skipped++; Console.WriteLine($"SKIPPED {what}: no ffmpeg on this PC"); }
        return back;
    }

    void FlacRoundTrip(string tmp)
    {
        foreach (int samples in new[] { 4096 * 7 + 1234, 4096 * 3, 3000 })   // (a short last block; whole blocks; shorter than one)
        {
            var pcm = Audio(samples, samples);
            var path = Path.Combine(tmp, $"t{samples}.flac");
            using (var o = File.Create(path)) Flac.Encode(new MemoryStream(pcm), samples, o);
            var head = File.ReadAllBytes(path);
            Check(head.Length > 42 && head[0] == (byte)'f' && head[3] == (byte)'C', $"FLAC ({samples} samples) begins fLaC");
            // STREAMINFO's MD5 is the audio's
            var md5 = System.Security.Cryptography.MD5.HashData(pcm);
            Check(head.AsSpan(26, 16).SequenceEqual(md5), $"FLAC ({samples}): STREAMINFO carries the audio's MD5");
            long total = ((long)(head[21] & 0x0F) << 32) | ((long)head[22] << 24) | ((long)head[23] << 16) | ((long)head[24] << 8) | head[25];
            Check(total == samples, $"FLAC ({samples}): STREAMINFO says how many samples", total);
            var back = DecodeOrSkip(path, $"FLAC ({samples}): ffmpeg gives back every sample");
            if (back == null) continue;
            Check(back.AsSpan().SequenceEqual(pcm), $"FLAC ({samples}): ffmpeg gives back every sample", $"{back.Length} vs {pcm.Length} bytes");
            if (samples > 20000) Check(head.Length < pcm.Length * 0.92, $"FLAC ({samples}): smaller than the audio", $"{head.Length} of {pcm.Length}");
        }
        // real-ish music compresses: a tone with a little noise
        var tone = new byte[44100 * 4 * 3];
        var rnd = new Random(1);
        for (int i = 0; i < tone.Length / 4; i++)
        {
            short v = (short)(9000 * Math.Sin(i * 0.05) + 4000 * Math.Sin(i * 0.013) + rnd.Next(-40, 40));
            tone[i * 4] = (byte)v; tone[i * 4 + 1] = (byte)(v >> 8); tone[i * 4 + 2] = (byte)v; tone[i * 4 + 3] = (byte)(v >> 8);
        }
        var tp = Path.Combine(tmp, "tone.flac");
        using (var o = File.Create(tp)) Flac.Encode(new MemoryStream(tone), tone.Length / 4, o);
        Check(new FileInfo(tp).Length < tone.Length / 3, "FLAC: music-like audio comes out at under a third", $"{new FileInfo(tp).Length} of {tone.Length}");
        if (DecodeOrSkip(tp, "FLAC: and comes back whole") is { } tb) Check(tb.AsSpan().SequenceEqual(tone), "FLAC: and comes back whole");
        // fast enough: a minute of audio in well under a minute (a CD drive reads at about 8-20x, so the encoder mustn't be what's slow)
        var minute = Audio(44100 * 60, 7);
        var sw = Stopwatch.StartNew();
        using (var f = File.Create(Path.Combine(tmp, "minute.flac"))) Flac.Encode(new MemoryStream(minute), minute.Length / 4, f);
        Console.WriteLine($"     a minute of audio encoded in {sw.Elapsed.TotalSeconds:0.00} s");
        Check(sw.Elapsed.TotalSeconds < 3, "FLAC: a minute of audio in under 3 seconds", sw.Elapsed);
        // (audit 18 Dec) a frame's number past 127 is written in two bytes, past 2047 in three (Flac.Utf8): every real
        // track has those, and the files decoded above have 33 frames at most. So the minute (646 frames) is decoded
        // too, and one of over 2048 frames.
        if (DecodeOrSkip(Path.Combine(tmp, "minute.flac"), "FLAC: a minute (two-byte frame numbers) comes back whole") is { } mb)
            Check(mb.AsSpan().SequenceEqual(minute), "FLAC: a minute (646 frames, two-byte frame numbers) comes back whole", $"{mb.Length} vs {minute.Length} bytes");
        var longer = Audio(4096 * 2100 + 777, 11);
        var lp = Path.Combine(tmp, "longer.flac");
        using (var f = File.Create(lp)) Flac.Encode(new MemoryStream(longer), longer.Length / 4, f);
        if (DecodeOrSkip(lp, "FLAC: over 2048 frames (three-byte frame numbers) comes back whole") is { } lb)
            Check(lb.AsSpan().SequenceEqual(longer), "FLAC: over 2048 frames (three-byte frame numbers) comes back whole", $"{lb.Length} vs {longer.Length} bytes");
    }

    // ---- careful reading
    void CarefulReading()
    {
        var cd = new FakeCd();
        var t = cd.ReadToc().Tracks[0];
        cd.WrongOnce.Add(t.Lba + 40);           // reads wrong the first time only
        var ms = new MemoryStream();
        var rep = CdRead.Track(cd, t, cd.ReadToc().AudioLeadOut, CdMode.Careful, ms, _ => { }, default);
        Check(rep.Fixed >= 1 && rep.Unsure == 0 && rep.Bad == 0 && rep.Word == "Fixed by Reading Again", "careful: a sector that read wrong once is put right", $"{rep.Word} fixed={rep.Fixed}");
        Check(ms.ToArray().AsSpan().SequenceEqual(cd.TrackAudio(t)), "careful: what's kept is the disc's audio");
        var cd2 = new FakeCd();
        var t2 = cd2.ReadToc().Tracks[1];
        cd2.Dead.Add(t2.Lba + 10);
        var ms2 = new MemoryStream();
        var rep2 = CdRead.Track(cd2, t2, cd2.ReadToc().AudioLeadOut, CdMode.Careful, ms2, _ => { }, default);
        Check(rep2.Bad == 1 && rep2.Word == "Possible Errors", "careful: a sector that never reads is counted, not hidden", $"{rep2.Word} bad={rep2.Bad}");
        var want = cd2.TrackAudio(t2);
        Array.Clear(want, 10 * CdToc.SectorBytes, CdToc.SectorBytes);
        Check(ms2.ToArray().AsSpan().SequenceEqual(want), "careful: it's left silent, the rest as it is");
        var cd3 = new FakeCd();
        var ms3 = new MemoryStream();
        var rep3 = CdRead.Track(cd3, cd3.ReadToc().Tracks[0], cd3.ReadToc().AudioLeadOut, CdMode.Fast, ms3, _ => { }, default);
        Check(rep3.Word == "Read Cleanly" && cd3.Reads > 0 && ms3.ToArray().AsSpan().SequenceEqual(cd3.TrackAudio(cd3.ReadToc().Tracks[0])), "fast: a clean track read once");
        var cd4 = new FakeCd();
        cd4.Flaky.Add(cd4.ReadToc().Tracks[0].Lba + 3);     // won't read the first two tries
        var ms4 = new MemoryStream();
        var rep4 = CdRead.Track(cd4, cd4.ReadToc().Tracks[0], cd4.ReadToc().AudioLeadOut, CdMode.Fast, ms4, _ => { }, default);
        Check(rep4.Bad == 0 && ms4.ToArray().AsSpan().SequenceEqual(cd4.TrackAudio(cd4.ReadToc().Tracks[0])), "fast: a piece that won't read at first is tried again");
    }

    // ---- AccurateRip: the disc's IDs, the checksums, a shifted match, reading with the drive's offset put right
    static uint[] Words(byte[] b) { var w = new uint[b.Length / 4]; Buffer.BlockCopy(b, 0, w, 0, w.Length * 4); return w; }
    static byte[] Bytes(uint[] w) { var b = new byte[w.Length * 4]; Buffer.BlockCopy(w, 0, b, 0, b.Length); return b; }
    /// <summary>The checksums as the AccurateRip reference loop (leo-bogert's accuraterip-checksum) works them out: no shortcuts.</summary>
    public static (uint, uint) Naive(uint[] x, int pos, int count)
    {
        long from = pos == 1 ? 2940 : 0, to = pos == count ? x.Length - 2940 : x.Length;
        uint v1 = 0, v2 = 0;
        for (long i = 0; i < x.Length; i++)
        {
            long m = i + 1;
            if (m < from || m > to) continue;
            ulong p = (ulong)x[i] * (ulong)m;
            v1 += (uint)p; v2 += (uint)p + (uint)(p >> 32);
        }
        return (v1, v2);
    }

    void AccurateRipChecks()
    {
        // whipper's own test (Ladyhawke, 12 audio tracks and a data track), checked by its authors against EAC
        int[] starts = [0, 15537, 31691, 50866, 66466, 81202, 99409, 115920, 133093, 149847, 161560, 177682, 207106];
        var lady = CdToc.Of(1, 13, [.. starts.Select((s, i) => (s, i < 12))], 210385);
        var ids = AccurateRip.DiscIds(lady);
        Check(ids.Tracks == 12 && ids.Hex1 == "0013bd5a" && ids.Hex2 == "00b8d489" && ids.HexCddb == "c60af50d",
              "AccurateRip: the disc's IDs as whipper/EAC work them out (an Enhanced CD)", $"{ids.Tracks} {ids.Hex1} {ids.Hex2} {ids.HexCddb}");

        // the checksums: as the reference loop, and the same numbers check_ripcd.py works out in Python
        var x = new uint[10000];
        for (int i = 0; i < x.Length; i++) x[i] = unchecked((uint)i * 2654435761u + 12345u);
        var xs = new MemoryStream(Bytes(x));
        string Hex((uint a, uint b) v) => $"{v.a:X8} {v.b:X8}";
        var want = new Dictionary<(int, int), string> { [(1, 3)] = "8C888B46 8DE4F7B8", [(2, 3)] = "7134E518 72B2460D", [(3, 3)] = "18D84926 19966D54", [(1, 1)] = "342BEF54 34C91EFF" };
        foreach (var ((pos, count), w) in want)
        {
            var got = Hex(AccurateRip.Checksums(xs, 0, x.Length, pos, count));
            Check(got == w && Hex(Naive(x, pos, count)) == w, $"AccurateRip: v1 and v2, track {pos} of {count}", got);
        }

        // found shifted: the same audio read some samples early or late
        var rnd = new Random(5);
        int n = 60000, pad = AccurateRip.Search + 700;
        var raw = new uint[n + 2 * pad];
        for (int i = 0; i < raw.Length; i++) raw[i] = (uint)rnd.Next() ^ ((uint)rnd.Next() << 16);
        var rs = new MemoryStream(Bytes(raw));
        foreach (int shift in new[] { 0, 37, -1234, 667, AccurateRip.Search, -AccurateRip.Search })
            foreach (var (pos, count) in new[] { (2, 3), (1, 3), (3, 3) })
            {
                var slice = raw.AsSpan(pad + shift, n).ToArray();
                var (v1, _) = Naive(slice, pos, count);
                var found = AccurateRip.FindShift(rs, pad, n, pos, count, new HashSet<uint> { v1 });
                Check(found.Contains(shift), $"AccurateRip: a match {shift:+0;-0;0} samples off is found (track {pos} of {count})", string.Join(",", found));
            }
        Check(AccurateRip.FindShift(rs, pad, n, 2, 3, new HashSet<uint> { 0xDEADBEEF }).Count == 0, "AccurateRip: nothing found when nothing matches");

        // reading with the drive's offset put right: a drive that reads 48 samples early
        var cd = new FakeCd { DriveOffset = 48 };
        var toc = cd.ReadToc();
        var t2 = toc.Tracks[1];
        var ms = new MemoryStream(); var rawS = new MemoryStream();
        var rep = CdRead.Track(cd, t2, toc.AudioLeadOut, CdMode.Careful, 48, ms, rawS, _ => { }, default);
        Check(ms.ToArray().AsSpan().SequenceEqual(cd.TrackAudio(t2)), "offset +48 put right: the track's own audio, sample for sample");
        Check(rep.Word == "Read Cleanly" && rep.RawStart == CdRead.Margin * 588 + 48, "and the raw read keeps margins either side", rep.RawStart);
        var ms0 = new MemoryStream(); var raw0 = new MemoryStream();
        var rep0 = CdRead.Track(cd, t2, toc.AudioLeadOut, CdMode.Fast, 0, ms0, raw0, _ => { }, default);
        var (true1, _) = Naive(Words(cd.TrackAudio(t2)), 2, 3);
        var sh = AccurateRip.FindShift(raw0, rep0.RawStart, (long)t2.Sectors * 588, 2, 3, new HashSet<uint> { true1 });
        Check(sh.Count == 1 && sh[0] == 48, "read with no offset set: AccurateRip's match is found 48 samples on", string.Join(",", sh));
        // a negative offset, and the disc's end: past the last audio sector is silence
        var cdn = new FakeCd { DriveOffset = -30 };
        var t3 = toc.Tracks[2];
        var msn = new MemoryStream();
        CdRead.Track(cdn, t3, toc.AudioLeadOut, CdMode.Fast, -30, msn, null, _ => { }, default);
        Check(msn.ToArray().AsSpan().SequenceEqual(cdn.TrackAudio(t3)), "offset -30 put right too");
        var msl = new MemoryStream();
        CdRead.Track(cd, t3, toc.AudioLeadOut, CdMode.Careful, 48, msl, new MemoryStream(), _ => { }, default);
        var tw = cd.TrackAudio(t3);
        Check(msl.ToArray().AsSpan(0, tw.Length - 48 * 4).SequenceEqual(tw.AsSpan(0, tw.Length - 48 * 4)) && msl.ToArray().AsSpan(tw.Length - 48 * 4).IndexOfAnyExcept((byte)0) < 0,
              "the last track: its last 48 samples (past the disc's audio) silent, as EAC leaves them");
    }

    // ---- whole rips
    void Rips(string tmp)
    {
        string work = Path.Combine(tmp, "work"), into = Path.Combine(tmp, "rips");
        var cd = new FakeCd();
        var server = new FakeServer();
        var rip = new CdRip(_ => cd, server, work);
        string discid = cd.ReadToc().MusicBrainzId();
        string Job(string dest, string fmt, object? extra = null, string? id = null) => new JsonObject
        {
            ["drive"] = "Z:", ["dest"] = dest, ["folder"] = into, ["libFolder"] = 0, ["format"] = fmt, ["careful"] = true, ["scan"] = true,
            ["album"] = new JsonObject { ["artist"] = "The Testers", ["album"] = "Made Up: Live?", ["year"] = 1999, ["disc"] = 1, ["discs"] = 2,
                                         ["release"] = "11111111-2222-3333-4444-555555555555", ["group"] = "", ["discid"] = id ?? discid, ["genre"] = "Metal" },
            ["tracks"] = new JsonArray(new JsonObject { ["n"] = 1, ["title"] = "First / One", ["artist"] = "The Testers feat. X", ["recording"] = "aaaaaaaa-0000-0000-0000-000000000001" },
                                       new JsonObject { ["n"] = 2, ["title"] = "Second", ["artist"] = "" }),
        }.ToJsonString();

        // to a folder, FLAC
        Check(rip.Start(CdRip.Parse(Job("folder", "flac"), into)) == "", "rip to a folder starts");
        Check(rip.Wait(TimeSpan.FromSeconds(60)), "and ends");
        var st = JsonNode.Parse(rip.StatusJson())!;
        Check(st["state"]!.GetValue<string>() == "done" && st["done"]!.GetValue<int>() == 2, "both tracks ripped", rip.StatusJson());
        var dir = Path.Combine(into, "The Testers", "[1999] Made Up_ Live_");
        var f1 = Path.Combine(dir, "1-01. First _ One.flac");
        Check(File.Exists(f1) && File.Exists(Path.Combine(dir, "1-02. Second.flac")), "named Album Artist\\[Year] Album\\D-NN. Title, made safe for Windows",
              string.Join(", ", Directory.Exists(dir) ? Directory.GetFiles(dir).Select(Path.GetFileName) : ["(no folder)"]));
        Check(File.Exists(Path.Combine(dir, "cover.jpg")), "the cover beside them");
        Check(!Directory.EnumerateFiles(into, "*.part", SearchOption.AllDirectories).Any() && !Directory.EnumerateFiles(work).Any(), "nothing half-made left behind");
        if (File.Exists(f1))
        {
            using var tf = TagLib.File.Create(f1);
            var tg = tf.Tag;
            Check(tg.Title == "First / One" && tg.Album == "Made Up: Live?" && tg.Track == 1 && tg.TrackCount == 3 && tg.Disc == 1 && tg.DiscCount == 2
                  && tg.Year == 1999 && tg.FirstAlbumArtist == "The Testers" && tg.FirstPerformer == "The Testers feat. X" && tg.FirstGenre == "Metal",
                  "tagged: title, album, artists, numbers, year, genre", $"{tg.Title}|{tg.Album}|{tg.Track}/{tg.TrackCount}|{tg.Disc}/{tg.DiscCount}|{tg.FirstPerformer}");
            Check(tg.MusicBrainzReleaseId == "11111111-2222-3333-4444-555555555555" && tg.MusicBrainzDiscId == discid && tg.MusicBrainzTrackId == "aaaaaaaa-0000-0000-0000-000000000001",
                  "tagged: MusicBrainz release, disc and recording IDs");
            Check(tg.Pictures.Length == 1 && tg.Pictures[0].Data.Count == FakeServer.CoverBytes.Length, "tagged: the cover inside");
            using var t2 = TagLib.File.Create(Path.Combine(dir, "1-02. Second.flac"));
            Check(t2.Tag.FirstPerformer == "The Testers", "a track with no artist of its own: the album's");
            var back = DecodeOrSkip(f1, "the ripped FLAC is the disc's audio, sample for sample");
            if (back != null) Check(back.AsSpan().SequenceEqual(cd.TrackAudio(cd.ReadToc().Tracks[0])), "the ripped FLAC is the disc's audio, sample for sample");
        }

        // AccurateRip: an entry made from the disc's own audio
        var atoc = cd.ReadToc();
        var crcs = atoc.Audio.Select((t, i) => Naive(Words(cd.TrackAudio(t)), i + 1, atoc.Audio.Count).Item1.ToString("x8")).ToArray();
        server.Ar = new JsonObject { ["found"] = true, ["responses"] = new JsonArray(new JsonObject
            { ["conf"] = new JsonArray(12, 9, 7), ["crc"] = new JsonArray([.. crcs.Select(c => (JsonNode)c)]) }) };
        string ArRow(JsonNode s, int i) => s["tracks"]![i]!["ar"]?["state"]?.GetValue<string>() ?? "(none)";
        var into2 = Path.Combine(tmp, "rips-ar");
        int arRuns = 0;   // (each into a folder of its own, into2 + arRuns: the app's own folder for that rip, given to Parse beside it)
        string ArJob(int offset) => Job("folder", "flac").Replace(JsonValue.Create(into)!.ToJsonString(), JsonValue.Create(into2 + (++arRuns))!.ToJsonString())
            .Replace("\"drive\":", $"\"offset\":{offset},\"drive\":");
        rip.Start(CdRip.Parse(ArJob(0), into2 + arRuns)); rip.Wait(TimeSpan.FromSeconds(60));
        st = JsonNode.Parse(rip.StatusJson())!;
        Check(ArRow(st, 0) == "match" && ArRow(st, 1) == "match" && st["tracks"]![0]!["ar"]!["conf"]!.GetValue<int>() == 12
              && st["ar"]!["matched"]!.GetValue<int>() == 2 && st["ar"]!["suggest"] == null, "AccurateRip: both tracks match, and how many agree", rip.StatusJson());
        cd.DriveOffset = 48;
        rip.Start(CdRip.Parse(ArJob(0), into2 + arRuns)); rip.Wait(TimeSpan.FromSeconds(60));
        st = JsonNode.Parse(rip.StatusJson())!;
        Check(ArRow(st, 0) == "shifted" && st["tracks"]![1]!["ar"]!["shift"]!.GetValue<int>() == 48 && st["ar"]!["suggest"]?.GetValue<int>() == 48,
              "AccurateRip: a drive 48 samples out matches shifted, and +48 is offered", rip.StatusJson());
        rip.Start(CdRip.Parse(ArJob(48), into2 + arRuns)); rip.Wait(TimeSpan.FromSeconds(60));
        st = JsonNode.Parse(rip.StatusJson())!;
        Check(ArRow(st, 0) == "match" && ArRow(st, 1) == "match" && st["offset"]!.GetValue<int>() == 48, "AccurateRip: with +48 set, they match", rip.StatusJson());
        cd.DriveOffset = 0;
        server.Ar = new JsonObject { ["found"] = true, ["responses"] = new JsonArray(new JsonObject
            { ["conf"] = new JsonArray(3, 3, 3), ["crc"] = new JsonArray("00000001", "00000002", "00000003") }) };
        rip.Start(CdRip.Parse(ArJob(0), into2 + arRuns)); rip.Wait(TimeSpan.FromSeconds(60));
        st = JsonNode.Parse(rip.StatusJson())!;
        Check(ArRow(st, 0) == "nomatch" && st["tracks"]![0]!["ar"]!["others"]!.GetValue<int>() == 3, "AccurateRip: a track that doesn't match says so", rip.StatusJson());
        server.Ar = null;
        rip.Start(CdRip.Parse(ArJob(0), into2 + arRuns)); rip.Wait(TimeSpan.FromSeconds(60));
        st = JsonNode.Parse(rip.StatusJson())!;
        Check(st["ar"]!["state"]!.GetValue<string>() == "absent" && ArRow(st, 0) == "absent", "AccurateRip: a disc it hasn't got is \"not in AccurateRip\"", rip.StatusJson());
        server.ArFails = true;
        rip.Start(CdRip.Parse(ArJob(0), into2 + arRuns)); rip.Wait(TimeSpan.FromSeconds(60));
        st = JsonNode.Parse(rip.StatusJson())!;
        Check(st["ar"]!["state"]!.GetValue<string>() == "error" && st["state"]!.GetValue<string>() == "done", "AccurateRip out of reach: said, and the rip still done", rip.StatusJson());
        server.ArFails = false;
        rip.Start(CdRip.Parse(ArJob(0).Replace("\"drive\":", "\"accuraterip\":false,\"drive\":"), into2 + arRuns)); rip.Wait(TimeSpan.FromSeconds(60));
        st = JsonNode.Parse(rip.StatusJson())!;
        Check(st["ar"]!["state"]!.GetValue<string>() == "off" && ArRow(st, 0) == "(none)", "AccurateRip turned off: not asked", rip.StatusJson());

        // a cover of the person's own, one that's gone, and a release's that can't be fetched
        string OwnJob(char c, string into) => ArJob(0).Replace("\"album\":{", $"\"album\":{{\"ownCover\":\"{new string(c, 32)}\",");
        rip.Start(CdRip.Parse(OwnJob('a', into2), into2 + arRuns)); rip.Wait(TimeSpan.FromSeconds(60));
        st = JsonNode.Parse(rip.StatusJson())!;
        var mine = Directory.GetFiles(into2 + arRuns, "*.flac", SearchOption.AllDirectories).OrderBy(x => x).ToArray();
        using (var tf = TagLib.File.Create(mine[0]))
            Check(mine.Length == 2 && tf.Tag.Pictures.Length == 1 && tf.Tag.Pictures[0].Data.Data.AsSpan().SequenceEqual(FakeServer.Mine)
                  && File.ReadAllBytes(Path.Combine(Path.GetDirectoryName(mine[0])!, "cover.jpg")).AsSpan().SequenceEqual(FakeServer.Mine) && st["coverMissed"] == null,
                  "a cover of the person's own: in the files and beside them, not the release's", rip.StatusJson());
        rip.Start(CdRip.Parse(OwnJob('b', into2), into2 + arRuns)); rip.Wait(TimeSpan.FromSeconds(60));
        st = JsonNode.Parse(rip.StatusJson())!;
        Check(st["coverMissed"]?.GetValue<bool>() == true && st["done"]!.GetValue<int>() == 2, "one the server no longer has: ripped, and said", rip.StatusJson());
        server.CoverFails = true;
        rip.Start(CdRip.Parse(ArJob(0), into2 + arRuns)); rip.Wait(TimeSpan.FromSeconds(60));
        st = JsonNode.Parse(rip.StatusJson())!;
        Check(st["coverMissed"]?.GetValue<bool>() == true && st["done"]!.GetValue<int>() == 2, "a release's cover that can't be fetched: ripped, and said", rip.StatusJson());
        server.CoverFails = false;

        // the same again: what's there is never replaced
        rip.Start(CdRip.Parse(Job("folder", "flac"), into)); rip.Wait(TimeSpan.FromSeconds(60));
        st = JsonNode.Parse(rip.StatusJson())!;
        Check(st["failed"]!.GetValue<int>() == 2 && st["tracks"]![0]!["error"]!.GetValue<string>().Contains("there already"), "ripped again: the files there are left alone, and it says so");

        // to a folder, another format: made by the server
        rip.Start(CdRip.Parse(Job("folder", "mp3-320"), into)); rip.Wait(TimeSpan.FromSeconds(60));
        Check(File.Exists(Path.Combine(dir, "1-01. First _ One.mp3")) && server.Converted.All(c => c == "mp3-320") && server.Converted.Count == 2, "MP3: the server makes it from the FLAC");

        // into the library
        server.Library.Clear();
        rip.Start(CdRip.Parse(Job("library", "alac"), null)); rip.Wait(TimeSpan.FromSeconds(60));
        st = JsonNode.Parse(rip.StatusJson())!;
        Check(st["state"]!.GetValue<string>() == "done" && server.Library.Count == 2, "rip to the library: each track sent", rip.StatusJson());
        if (server.Library.Count == 2)
        {
            var q1 = Uri.UnescapeDataString(server.Library[0]); var q2 = Uri.UnescapeDataString(server.Library[1]);
            Check(q1.Contains("\"format\":\"alac\"") && q1.Contains("\"number\":1") && q1.Contains("folder=0") && q1.Contains("scan=1") && q2.Contains("scan=1"),
                  "the format, number and music folder said; Plex told to look with each one filed", q1 + " | " + q2);
            Check(server.SentFlac.All(b => b.Length > 4 && b[0] == (byte)'f'), "what's sent is a FLAC");
        }
        // (audit 18 Dec) the last chosen track is one that's never filed (4 is the disc's data track): Plex was never
        // told about the one before it. And with Tell Plex Now off it's never asked.
        server.Library.Clear();
        rip.Start(CdRip.Parse(Job("library", "flac").Replace("\"n\":2,", "\"n\":4,"), null)); rip.Wait(TimeSpan.FromSeconds(60));
        st = JsonNode.Parse(rip.StatusJson())!;
        Check(server.Library.Count == 1 && server.Library[0].Contains("scan=1") && st["failed"]!.GetValue<int>() == 1,
              "the last chosen track not filed: Plex is still told, with the one that was", string.Join(" | ", server.Library));
        server.Library.Clear();
        rip.Start(CdRip.Parse(Job("library", "flac").Replace("\"scan\":true", "\"scan\":false"), null)); rip.Wait(TimeSpan.FromSeconds(60));
        Check(server.Library.Count == 2 && server.Library.All(u => u.Contains("scan=0")), "Tell Plex Now off: Plex isn't asked", string.Join(" | ", server.Library));

        // Cancel part way
        cd.Slow = 15;
        rip.Start(CdRip.Parse(Job("library", "flac"), null));
        Thread.Sleep(300);
        rip.Cancel();
        rip.Wait(TimeSpan.FromSeconds(30));
        cd.Slow = 0;
        st = JsonNode.Parse(rip.StatusJson())!;
        Check(st["state"]!.GetValue<string>() == "cancelled", "Cancel stops it", st["state"]);
        Check(!Directory.EnumerateFiles(work).Any(), "Cancel leaves nothing in the work folder");

        // a different disc from the one looked up
        rip.Start(CdRip.Parse(Job("folder", "flac", id: "notthisdisc_________________"), into)); rip.Wait(TimeSpan.FromSeconds(30));
        st = JsonNode.Parse(rip.StatusJson())!;
        Check(st["state"]!.GetValue<string>() == "failed" && st["error"]!.GetValue<string>().Contains("different disc"), "a swapped disc isn't ripped under the other's names");

        // one at a time
        cd.Slow = 20;
        rip.Start(CdRip.Parse(Job("library", "flac"), null));
        Check(rip.Start(CdRip.Parse(Job("library", "flac"), null)).Contains("already"), "one rip at a time");
        rip.Cancel(); rip.Wait(TimeSpan.FromSeconds(30)); cd.Slow = 0;

        // the server refusing: said on the track
        server.Refuse = "The owner hasn't let you rip into the library";
        rip.Start(CdRip.Parse(Job("library", "flac"), null)); rip.Wait(TimeSpan.FromSeconds(30));
        st = JsonNode.Parse(rip.StatusJson())!;
        Check(st["tracks"]![0]!["error"]?.GetValue<string>() == server.Refuse, "the server's refusal is what the track says", st["tracks"]![0]!["error"]);
        server.Refuse = null;

        // the drives' scan
        var scan = CdRip.Scan(["Z:", "Y:"], d => d == "Z:" ? new FakeCd() : throw new IOException("none"));
        Check(scan[0]!["disc"]!.GetValue<bool>() && scan[0]!["discid"]!.GetValue<string>() == discid && scan[0]!["toc"]!["offsets"]!.AsArray().Count == 3
              && scan[0]!["tracks"]!.AsArray().Count == 4 && !scan[0]!["tracks"]![3]!["audio"]!.GetValue<bool>(), "scan: the disc's tracks, its data track marked, its disc ID");
        Check(!scan[1]!["disc"]!.GetValue<bool>() && scan[1]!["error"] != null, "scan: an empty drive says so");
        var bare = CdRip.Scan(["X:"], _ => new EmptyCd())[0]!;
        Check(!bare["disc"]!.GetValue<bool>() && bare["model"]?.GetValue<string>() == "STORMAMP EMPTY" && bare["ownCover"]!.GetValue<bool>(), "scan: an empty drive still says what it is", bare.ToJsonString());
        var sar = AccurateRip.DiscIds(cd.ReadToc());
        Check(scan[0]!["ar"]?["id1"]?.GetValue<string>() == sar.Hex1 && scan[0]!["ar"]!["tracks"]!.GetValue<int>() == 3 && scan[0]!["model"]?.GetValue<string>() == "STORMAMP FAKE-CD",
              "scan: the disc's AccurateRip IDs and the drive's model", scan[0]!.ToJsonString());
    }

    // ---- (28 Dec 2026) damaged discs: sectors judged one by one, Thorough, and where to listen
    void DamagedDiscs()
    {
        (CdRead.Report, byte[], FakeCd) Read(CdMode mode, int track, Action<FakeCd, CdTrack> harm)
        {
            var cd = new FakeCd();
            var t = cd.ReadToc().Tracks[track - 1];
            harm(cd, t);
            var ms = new MemoryStream();
            var rep = CdRead.Track(cd, t, cd.ReadToc().AudioLeadOut, mode, 0, ms, new MemoryStream(), _ => { }, default);
            return (rep, ms.ToArray(), cd);
        }
        List<int> Wrong(byte[] got, FakeCd cd, int track)
        {
            var want = cd.TrackAudio(cd.ReadToc().Tracks[track - 1]);
            return [.. Enumerable.Range(0, want.Length / CdToc.SectorBytes).Where(s => !got.AsSpan(s * CdToc.SectorBytes, CdToc.SectorBytes).SequenceEqual(want.AsSpan(s * CdToc.SectorBytes, CdToc.SectorBytes)))];
        }
        foreach (var mode in new[] { CdMode.Fast, CdMode.Careful, CdMode.Thorough })
        {
            var (r, got, cd) = Read(mode, 1, (d, t) => { d.Dead.Add(80); if (mode != CdMode.Fast) { d.WrongOnce.Add(79); d.WrongOnce.Add(82); } });
            Check(r.Bad == 1 && r.Unsure == 0 && Wrong(got, cd, 1) is [80], $"{mode}: one dead sector costs only itself, the ones beside it put right", $"bad={r.Bad} unsure={r.Unsure} wrong={string.Join(",", Wrong(got, cd, 1))}");
            Check(r.Spots is [{ Bad: 1, Unsure: 0 } s] && Math.Abs(s.At - 80 / 75.0) < 0.02 && Math.Abs(s.To - 81 / 75.0) < 0.02, $"{mode}: and where it is in the track is said", string.Join("; ", r.Spots));
        }
        var (c, cgot, ccd) = Read(CdMode.Careful, 2, (d, t) => d.Seldom[t.Lba + 60] = 6);
        Check(c.Unsure == 1 && c.Bad == 0 && c.Word == "Possible Errors" && Wrong(cgot, ccd, 2) is [60] && ccd.Speeds.Count == 0, "careful: a sector right only one read in six is owned up to", $"{c.Word} unsure={c.Unsure}");
        var (h, hgot, hcd) = Read(CdMode.Thorough, 2, (d, t) => d.Seldom[t.Lba + 60] = 6);
        Check(h.Unsure == 0 && h.Bad == 0 && h.Fixed == 1 && h.Word == "Fixed by Reading Again" && Wrong(hgot, hcd, 2).Count == 0, "thorough: the same sector is got right", $"{h.Word} unsure={h.Unsure} fixed={h.Fixed}");
        Check(hcd.Speeds is [CdRead.SlowSpeed, .., 0], "thorough: the drive slowed for it, and set back after", string.Join(",", hcd.Speeds));
        var (n, ngot, ncd) = Read(CdMode.Thorough, 2, (d, t) => d.Seldom[t.Lba + 60] = 1000);
        Check(n.Unsure == 1 && n.Spots.Count == 1, "thorough: one that's never the same twice is still owned up to", $"unsure={n.Unsure}");
        var (far, _, _) = Read(CdMode.Careful, 1, (d, t) => { d.Dead.Add(20); d.Dead.Add(22); d.Dead.Add(150); });
        Check(far.Bad == 3 && far.Spots is [{ Bad: 2 }, { Bad: 1 }], "bad sectors close together are one spot, far apart two", string.Join("; ", far.Spots));
        var (edge, _, _) = Read(CdMode.Careful, 2, (d, t) => d.Dead.Add(t.Lba - 3));
        Check(edge.Bad == 0 && edge.Word == "Read Cleanly", "a bad sector outside the track (read for AccurateRip's sake) isn't counted against it", edge.Word);
    }

    // ---- (28 Dec 2026) Skip This Track, Rip Bad Tracks Again and Past Rips
    void BadTracksAgain(string tmp)
    {
        string into = Path.Combine(tmp, "again"), reports = Path.Combine(tmp, "reports");
        string Job(string dest, bool eject = false) => new JsonObject
        {
            ["drive"] = "Z:", ["dest"] = dest, ["libFolder"] = 0, ["format"] = "flac", ["mode"] = "careful", ["eject"] = eject, ["accuraterip"] = false,
            ["album"] = new JsonObject { ["artist"] = "The Testers", ["album"] = "Scratched" },
            ["tracks"] = new JsonArray([.. new[] { 1, 2, 3 }.Select(i => (JsonNode)new JsonObject { ["n"] = i, ["title"] = $"T{i}" })]),
        }.ToJsonString();
        FakeCd cd = new();
        var server = new FakeServer();
        CdRip rip = new(_ => cd, server, Path.Combine(tmp, "again-work"), reports);
        JsonNode St() => JsonNode.Parse(rip.StatusJson())!;
        string S(int i, string k) => St()["tracks"]![i]![k]?.ToString() ?? "";
        void Go(string why) { Check(why == "", "it starts", why); Check(rip.Wait(TimeSpan.FromSeconds(60)), "and ends"); }
        string F(int i) => Path.Combine(into, "The Testers", "Scratched", $"{i:00}. T{i}.flac");
        bool Right(int i) => DecodeOrSkip(F(i), $"track {i} is the disc's audio") is not { } b || b.AsSpan().SequenceEqual(cd.TrackAudio(cd.ReadToc().Tracks[i - 1]));

        Check(rip.Again() != "", "nothing ripped yet: nothing to read again");
        // track 2 has a sector careful can't get but thorough can; track 3 one that never reads
        cd.Seldom[180 + 60] = 6; cd.Dead.Add(330 + 30);
        Go(rip.Start(CdRip.Parse(Job("folder"), into)));
        Check(St()["done"]!.GetValue<int>() == 3 && St()["doubtful"]!.GetValue<int>() == 2, "a scratched disc: all ripped, two to check", rip.StatusJson());
        byte[] one = File.ReadAllBytes(F(1)), three = File.ReadAllBytes(F(3));
        var oneWhen = File.GetLastWriteTimeUtc(F(1));
        Go(rip.Again());
        Check(S(1, "again") == "better" && S(1, "unsure") == "0" && Right(2), "again: track 2 comes right, and its file is the better one", rip.StatusJson());
        Check(S(2, "again") == "same" && S(2, "bad") == "1" && File.ReadAllBytes(F(3)).AsSpan().SequenceEqual(three), "again: track 3 is no better, so its first file stays");
        Check(S(0, "again") == "" && File.GetLastWriteTimeUtc(F(1)) == oneWhen && St()["doubtful"]!.GetValue<int>() == 1, "again: track 1 was fine, and isn't touched");
        Check(!Directory.EnumerateFiles(into, "*.part", SearchOption.AllDirectories).Any(), "again: nothing half-made left");

        // changed since (tagged by hand, say): never replaced
        cd.Dead.Clear();
        File.WriteAllBytes(F(3), [.. three, 0]);
        Go(rip.Again());
        Check(S(2, "again") == "failed" && S(2, "againWhy").Contains("changed since") && new FileInfo(F(3)).Length == three.Length + 1, "again: a file changed since the rip is left", rip.StatusJson());
        // deleted since: simply made again
        File.Delete(F(3));
        cd.Leads = 21000;
        Go(rip.Again());
        Check(St()["state"]!.ToString() == "failed" && St()["error"]!.ToString().Contains("different disc") && !File.Exists(F(3)) && S(2, "state") == "done", "again: another disc in the drive is refused", rip.StatusJson());
        cd.Leads = 20000;
        Go(rip.Again());
        Check(S(2, "again") == "better" && Right(3) && St()["doubtful"]!.GetValue<int>() == 0 && St()["error"] == null, "again: with its own disc back, it's made", rip.StatusJson());
        Check(rip.Again() != "", "nothing left to read again: says so");

        // the report: one for that rip, brought up to date
        var all = JsonNode.Parse(CdRip.Reports(reports))!.AsArray();
        Check(all.Count == 1 && all[0]!["album"]!.ToString() == "Scratched" && all[0]!["doubtful"]!.GetValue<int>() == 0, "one report of it, as it now stands", all.ToJsonString());
        Check(JsonNode.Parse(CdRip.ReportOf(reports, all[0]!["id"]!.ToString()))!["tracks"]!.AsArray().Count == 3 && CdRip.ReportOf(reports, "..\\x") == "" && CdRip.ReportOf(reports, "20200101-000000") == "",
              "opened by its id, and nothing else is");
        for (int i = 0; i < 40; i++) File.WriteAllText(Path.Combine(reports, $"rip-20200101-0000{i:00}.json"), "{}");

        // skipped while stuck, the rest ripped; then read again when the disc's been cleaned
        cd = new FakeCd { Slow = 40, SlowFrom = 180, SlowTo = 330 };
        into = Path.Combine(tmp, "again2");
        Check(rip.Start(CdRip.Parse(Job("folder"), into)) == "", "a rip with a stuck track starts");
        var until = DateTime.UtcNow.AddSeconds(30);
        while (S(1, "state") != "reading" && DateTime.UtcNow < until) { rip.Skip(2); Thread.Sleep(2); }     // (too early: it isn't being read yet)
        rip.Skip(1); rip.Skip(3);
        Thread.Sleep(60);
        Check(S(1, "state") == "reading", "a press meant for another track does nothing");
        rip.Skip(2);
        rip.Wait(TimeSpan.FromSeconds(60));
        Check(S(0, "state") == "done" && S(1, "state") == "skipped" && S(2, "state") == "done" && St()["state"]!.ToString() == "done" && !File.Exists(F(2)), "Skip This Track: that one left out, the rest ripped", rip.StatusJson());
        Check(Directory.GetFiles(reports, "rip-*.json").Length == 30, "the last 30 reports are kept", Directory.GetFiles(reports, "rip-*.json").Length);
        cd.Slow = 0;
        Go(rip.Again());
        Check(S(1, "state") == "done" && Right(2), "and a skipped track can be ripped after all", rip.StatusJson());

        // into the library: the server's told which of its files the better read replaces
        cd = new FakeCd(); cd.Seldom[180 + 60] = 6;
        Go(rip.Start(CdRip.Parse(Job("library"), null)));
        Go(rip.Again());
        Check(server.Library.Count == 4 && server.Library[3].EndsWith("&replace=put2") && !server.Library[1].Contains("replace="), "library: the better read sent to replace that rip's own file", string.Join("\n", server.Library));
        cd = new FakeCd(); cd.Seldom[180 + 60] = 6; server.Old = true; server.Library.Clear();
        Go(rip.Start(CdRip.Parse(Job("library"), null)));
        Go(rip.Again());
        Check(server.Library.Count == 3 && S(1, "again") == "failed" && S(1, "state") == "done", "library: an older server isn't sent one, and why is said", rip.StatusJson());

        // cancelled part way through reading again: what was there stands
        cd = new FakeCd(); cd.Seldom[180 + 60] = 6; into = Path.Combine(tmp, "again3");
        Go(rip.Start(CdRip.Parse(Job("folder"), into)));
        var two = File.ReadAllBytes(F(2));
        cd.Slow = 40;
        Check(rip.Again() == "", "read again, to be cancelled");
        until = DateTime.UtcNow.AddSeconds(30);
        while (S(1, "state") != "reading" && DateTime.UtcNow < until) Thread.Sleep(5);
        rip.Cancel(); rip.Wait(TimeSpan.FromSeconds(30));
        Check(S(1, "state") == "done" && S(1, "again") == "cancelled" && File.ReadAllBytes(F(2)).AsSpan().SequenceEqual(two), "Cancel while reading again: the first file stays", rip.StatusJson());
    }

    // ---- (28 Dec 2026) a CD that's been ripped already: asked about, then replaced or saved beside it
    void RippedAlready(string tmp)
    {
        string into = Path.Combine(tmp, "already");
        var cd = new FakeCd();
        var server = new FakeServer();
        var rip = new CdRip(_ => cd, server, Path.Combine(tmp, "already-work"));
        string Job(string clash, int copy = 0, string fmt = "flac", bool albums = true, string dest = "folder") => new JsonObject
        {
            ["drive"] = "Z:", ["dest"] = dest, ["libFolder"] = 0, ["format"] = fmt, ["mode"] = "fast", ["accuraterip"] = false, ["albumFolders"] = albums, ["clash"] = clash, ["copy"] = copy,
            ["album"] = new JsonObject { ["artist"] = "The Testers", ["album"] = "Twice", ["year"] = 1999 },
            ["tracks"] = new JsonArray(new JsonObject { ["n"] = 1, ["title"] = "A" }, new JsonObject { ["n"] = 2, ["title"] = "B" }),
        }.ToJsonString();
        JsonNode Go(string job) { rip.Start(CdRip.Parse(job, into)); rip.Wait(TimeSpan.FromSeconds(60)); return JsonNode.Parse(rip.StatusJson())!; }
        string dir = Path.Combine(into, "The Testers", "[1999] Twice"), a = Path.Combine(dir, "01. A.flac"), b = Path.Combine(dir, "02. B.flac");
        var st = Go(Job("ask"));
        Check(st["state"]!.ToString() == "done" && File.Exists(a), "nothing there: ripped without a question", rip.StatusJson());
        File.WriteAllText(a, "old"); File.Delete(b);
        int reads = cd.Reads;
        st = Go(Job("ask"));
        Check(st["state"]!.ToString() == "clash" && st["there"]!.GetValue<int>() == 1 && st["of"]!.GetValue<int>() == 2 && st["where"]!.ToString() == dir && st["as"]!.ToString() == "[1999] Twice-1"
              && !rip.Running && cd.Reads == reads && File.ReadAllText(a) == "old", "there already: asked, and nothing read or touched", rip.StatusJson());
        Check(rip.Again() != "", "and there's no rip of it to read again");
        st = Go(Job("copy", 1));
        Check(st["done"]!.GetValue<int>() == 2 && File.Exists(Path.Combine(dir + "-1", "01. A.flac")) && File.ReadAllText(a) == "old", "another folder: \"-1\" beside it, the first left as it was", rip.StatusJson());
        Check(Go(Job("ask"))["as"]!.ToString() == "[1999] Twice-2", "and the next would be -2");
        st = Go(Job(""));
        Check(st["failed"]!.GetValue<int>() == 1 && File.ReadAllText(a) == "old", "not asked (an older page): the file there is left, as before", rip.StatusJson());
        File.WriteAllText(Path.ChangeExtension(a, ".mp3"), "old mp3"); File.WriteAllText(Path.Combine(dir, "03. C.flac"), "other");
        st = Go(Job("replace"));
        Check(st["done"]!.GetValue<int>() == 2 && new FileInfo(a).Length > 1000 && !File.Exists(Path.ChangeExtension(a, ".mp3")) && File.ReadAllText(Path.Combine(dir, "03. C.flac")) == "other",
              "replaced: the new file in the old one's place, its MP3 gone too, other tracks left", rip.StatusJson());
        File.WriteAllText(a, "old"); cd.Dead.UnionWith(Enumerable.Range(0, 180)); server.ConvertFails = true;
        File.WriteAllText(Path.ChangeExtension(a, ".mp3"), "old mp3");
        st = Go(Job("replace", fmt: "mp3-320"));
        Check(st["failed"]!.GetValue<int>() == 2 && File.ReadAllText(a) == "old" && File.ReadAllText(Path.ChangeExtension(a, ".mp3")) == "old mp3", "a track that can't be made: its old files stay", rip.StatusJson());
        cd.Dead.Clear(); server.ConvertFails = false;
        // straight in the folder: a second copy gets a folder of its own
        into = Path.Combine(tmp, "already-flat");
        Go(Job("ask", albums: false));
        st = Go(Job("ask", albums: false));
        Check(st["state"]!.ToString() == "clash" && st["as"]!.ToString() == "Twice-1", "straight in the folder: another folder named for the album", rip.StatusJson());
        Go(Job("copy", 1, albums: false));
        Check(File.Exists(Path.Combine(into, "Twice-1", "02. B.flac")), "and it's put there");
        // the library: the answer goes to the server with each track
        Go(Job("replace", dest: "library")); Go(Job("copy", 3, dest: "library"));
        Check(server.Library.Count == 4 && server.Library[0].EndsWith("&clash=replace") && !server.Library[2].Contains("clash") && Uri.UnescapeDataString(server.Library[2]).Contains("\"copy\":3"), "library: the server's told which", string.Join("\n", server.Library));
    }

    // ---- (28 Dec 2026) a disc ripped before is known again when it's put in, by the disc, while its files are there
    void Remembered(string tmp)
    {
        string into = Path.Combine(tmp, "known"), discs = Path.Combine(tmp, "known-discs");
        var cd = new FakeCd();
        string Job(string album, bool albums = true, string fmt = "flac", int[]? ns = null, string dest = "folder") => new JsonObject
        {
            ["drive"] = "Z:", ["dest"] = dest, ["libFolder"] = 0, ["format"] = fmt, ["mode"] = "fast", ["accuraterip"] = false, ["albumFolders"] = albums,
            ["album"] = new JsonObject { ["artist"] = "Unknown Artist", ["album"] = album, ["year"] = 1999, ["genre"] = "Techno", ["disc"] = 2, ["discs"] = 2, ["discid"] = cd.ReadToc().MusicBrainzId() },
            ["tracks"] = new JsonArray([.. (ns ?? [1, 2]).Select(n => (JsonNode)new JsonObject { ["n"] = n, ["title"] = $"Song {n}", ["artist"] = n == 2 ? "A Guest" : "Unknown Artist" })]),
        }.ToJsonString();
        // (a CdRip of its own each time: the app closed and opened again)
        void Go(string job) { var rip = new CdRip(_ => cd, new FakeServer(), Path.Combine(tmp, "known-work"), null, discs); rip.Start(CdRip.Parse(job, into)); rip.Wait(TimeSpan.FromSeconds(60)); }
        JsonArray Known() => (JsonArray)CdRip.Scan(["Z:"], _ => cd, discs)[0]!["ripped"]!;
        Check(Known().Count == 0 && CdRip.Scan(["Z:"], _ => cd)[0]!["ripped"] == null, "a disc not ripped before isn't known");
        Go(Job("Mine"));
        var k = Known();
        string dir = Path.Combine(into, "Unknown Artist", "[1999] Mine");
        Check(k.Count == 1 && k[0]!["folder"]!.ToString() == dir && k[0]!["dest"]!.ToString() == "folder" && k[0]!["album"]!["album"]!.ToString() == "Mine" && k[0]!["album"]!["disc"]!.GetValue<int>() == 2
              && k[0]!["album"]!["genre"]!.ToString() == "Techno" && k[0]!["tracks"]!.AsArray().Count == 2 && k[0]!["tracks"]![1]!["title"]!.ToString() == "Song 2" && k[0]!["tracks"]![1]!["artist"]!.ToString() == "A Guest"
              && k[0]!["tracks"]![0]!["artist"]!.ToString() == "" && k[0]!["tracks"]!.AsArray().All(t => t!["there"]!.GetValue<bool>()), "ripped, the app closed and opened: known, with where, its names and its tracks", k.ToJsonString());
        // (the server knows the disc by the tag of this very name: ripcd.remember)
        Check(System.Text.Encoding.Latin1.GetString(File.ReadAllBytes(Path.Combine(dir, "2-01. Song 1.flac"))).Contains("MUSICBRAINZ_DISCID=" + cd.ReadToc().MusicBrainzId()), "and the file's tagged with the disc's ID");
        Go(Job("Mine", ns: [3]));
        Check(Known() is { Count: 1 } m && m[0]!["tracks"]!.AsArray().Count == 3, "the rest of it ripped later: one place, all its tracks");
        File.Delete(Path.Combine(dir, "2-02. Song 2.flac"));
        Check(Known()[0]!["tracks"]!.AsArray().Select(t => t!["there"]!.GetValue<bool>()).SequenceEqual([true, false, true]), "a file deleted: that track isn't there");
        cd.Leads = 20300;
        Check(Known().Count == 0, "another disc isn't taken for it");
        cd.Leads = 20000;
        Go(Job("Flat One", albums: false)); Go(Job("Flat Two", albums: false, ns: [3]));
        k = Known();
        Check(k.Count == 3 && k[0]!["album"]!["album"]!.ToString() == "Flat Two" && k[1]!["album"]!["album"]!.ToString() == "Flat One" && k[1]!["tracks"]!.AsArray().Count == 2, "other places are kept apart, newest first, albums straight in the folder too", k.ToJsonString());
        Go(Job("In The Library", dest: "library"));
        Check(Known().Count == 3, "the library's rips are the server's to remember");
        Directory.Delete(into, true);
        Check(Known().Count == 0, "all its files gone: not ripped any more");
        foreach (var f in Directory.GetFiles(discs)) File.WriteAllText(f, "{");
        Check(Known().Count == 0, "a spoilt record is no record, not an error");
    }

    // ---- (28 Dec 2026) a few seconds of a track, for naming it by its sound
    void Clips(string tmp)
    {
        var cd = new FakeCd { Leads = 40000 };                 // (its third track is minutes long; the first two a few seconds)
        var rip = new CdRip(_ => cd, new FakeServer(), Path.Combine(tmp, "clip-work"));
        string id = cd.ReadToc().MusicBrainzId();
        var t3 = cd.ReadToc().Tracks[2];
        byte[] Wav(JsonObject o) => Convert.FromBase64String(o["audio"]!.ToString());
        var c = Wav(rip.Clip("Z:", 3, 50, id));
        Check(c.Length == 44 + 12 * 44100 * 2 && BitConverter.ToInt32(c, 4) == c.Length - 8 && BitConverter.ToInt32(c, 40) == c.Length - 44, "clip: 12 seconds, mono, a whole WAV", c.Length);
        var all = cd.TrackAudio(t3);
        int from = (t3.Sectors - 900) / 2 * CdToc.SectorSamples;
        bool same = true;
        for (int i = 0; i < 900 * CdToc.SectorSamples && same; i += 97)
            same = BitConverter.ToInt16(c, 44 + i * 2) == (BitConverter.ToInt16(all, (from + i) * 4) + BitConverter.ToInt16(all, (from + i) * 4 + 2)) / 2;
        Check(same, "...from the part of the track asked for, its two sides together");
        var f = Path.Combine(tmp, "clip.wav"); File.WriteAllBytes(f, c);
        var back = DecodeOrSkip(f, "the clip");
        Check(back == null || back.AsSpan().SequenceEqual(c.AsSpan(44)), "...and ffmpeg (the server's) reads it");
        Check(Wav(rip.Clip("Z:", 1, 90, id)).Length == 44 + 180 * CdToc.SectorBytes / 2 && rip.Clip("Z:", 3, 999, id)["audio"] != null, "clip: a track shorter than that, all of it; never past a track's end");
        Check(rip.Clip("Z:", 4, 0, id)["error"] != null && rip.Clip("Z:", 9, 0, id)["error"] != null && rip.Clip("Z:", 3, 0, "another disc")["error"]!.ToString().Contains("different disc"), "clip: a data track, no such track or another disc: said, not named");
        int a = t3.Lba;
        cd.Dead.UnionWith(Enumerable.Range(a, 30));
        Check(rip.Clip("Z:", 3, 0, id)["audio"] != null, "clip: a scratch in it doesn't stop it");
        cd.Dead.UnionWith(Enumerable.Range(a, 900));
        Check(rip.Clip("Z:", 3, 0, id)["error"] != null, "clip: a part that can't be read at all is said");
        cd.Dead.Clear(); cd.Slow = 20;
        rip.Start(CdRip.Parse("""{"drive":"Z:","dest":"library","libFolder":0,"format":"flac","mode":"fast","accuraterip":false,"album":{"artist":"A","album":"B"},"tracks":[{"n":1,"title":"T"}]}""", null));
        Check(rip.Clip("Z:", 3, 0, id)["error"]!.ToString().Contains("being ripped"), "clip: not while a CD's being ripped");
        rip.Cancel(); rip.Wait(TimeSpan.FromSeconds(30));
        var gone = new CdRip(_ => throw new IOException("no drive"), new FakeServer(), Path.Combine(tmp, "clip-work2"));
        Check(gone.Clip("Z:", 1, 0, "")["error"] != null, "clip: no disc is said");
    }

    void Parsing()
    {
        CdMode M(string extra) => CdRip.Parse("""{"drive":"D:","dest":"library","format":"flac",X"album":{"artist":"A","album":"B"},"tracks":[{"n":1,"title":"T"}]}""".Replace("X", extra), null).Mode;
        Check(M("\"mode\":\"thorough\",") == CdMode.Thorough && M("\"mode\":\"fast\",") == CdMode.Fast && M("\"careful\":false,") == CdMode.Fast && M("") == CdMode.Careful,
              "how to read: the new setting, or an older page's");
        // (audit 18 Dec: the folder is the app's own, here C:\Rips, as Bridge.ripStart gives Settings' one)
        string Err(string json) { try { CdRip.Parse(json, "C:\\Rips"); return ""; } catch (ArgumentException e) { return e.Message; } }
        var ok = """{"drive":"D:","dest":"folder","folder":"C:\\Rips","format":"flac","album":{"artist":"A","album":"B"},"tracks":[{"n":1,"title":"T"}]}""";
        Check(Err(ok) == "", "a good request is taken");
        Check(Err(ok.Replace("\"flac\"", "\"exe\"")) != "", "an unknown format is refused");
        Check(Err(ok.Replace("C:\\\\Rips", "rips")) != "", "a folder that isn't a whole path is refused");
        Check(Err(ok.Replace("C:\\\\Rips", "C:\\\\Elsewhere")) != "", "a folder the page names that isn't the app's own is refused");
        Check(Err(ok.Replace("C:\\\\Rips", "c:\\\\rips\\\\")) == "" && Err(ok.Replace("C:\\\\Rips", "")) == "" && CdRip.Parse(ok.Replace("C:\\\\Rips", ""), "C:\\Rips").Folder == "C:\\Rips",
              "the app's own folder named, or none: the app's own is where it goes");
        string NoDefault() { try { CdRip.Parse(ok, null); return ""; } catch (ArgumentException e) { return e.Message; } }
        Check(NoDefault() != "", "no folder of the app's own: nothing's ripped, whatever the page names");
        Check(Err(ok.Replace("\"folder\",", "\"elsewhere\",")) != "", "only the library or a folder");
        Check(Err(ok.Replace("\"title\":\"T\"", "\"title\":\"\"")) != "", "a track needs its title");
        Check(Err(ok.Replace("\"artist\":\"A\"", "\"artist\":\"\"")) != "", "the album needs its artist");
        Check(Err(ok.Replace("[{\"n\":1,\"title\":\"T\"}]", "[{\"n\":1,\"title\":\"T\"},{\"n\":1,\"title\":\"U\"}]")) != "", "a track twice is refused");
        Check(Err(ok.Replace("\"drive\":", "\"offset\":5000,\"drive\":")) != "" && Err(ok.Replace("\"drive\":", "\"offset\":-667,\"drive\":")) == "", "a read offset past ±3000 is refused");
        var pj = CdRip.Parse(ok.Replace("\"drive\":", "\"offset\":6,\"model\":\"ASUS DRW-24F1MT\",\"drive\":"), "C:\\Rips");
        Check(pj.Offset == 6 && pj.Model == "ASUS DRW-24F1MT" && pj.Check, "the offset and drive taken; AccurateRip on unless turned off");
        Check(CdRip.Safe("AC/DC: Back?. ") == "AC_DC_ Back_", "names made safe as the server makes them", CdRip.Safe("AC/DC: Back?. "));
        // (audit 18 Dec) Windows' own names
        Check(CdRip.Safe("CON") == "CON_" && CdRip.Safe("nul") == "nul_" && CdRip.Safe("Com1") == "Com1_" && CdRip.Safe("LPT9.") == "LPT9_"
              && CdRip.Safe("Aux.Live") == "Aux_.Live" && CdRip.Safe("PRN .x") == "PRN_.x",
              "Windows' own names (CON, NUL, COM1..., with or without an extension) get a _", $"{CdRip.Safe("CON")} {CdRip.Safe("Aux.Live")} {CdRip.Safe("PRN .x")}");
        Check(CdRip.Safe("Conan") == "Conan" && CdRip.Safe("COM10") == "COM10" && CdRip.Safe("Null") == "Null" && CdRip.Safe("The CON") == "The CON" && CdRip.Safe("COM0") == "COM0",
              "and names that only look like them are left as they are");
    }

    // ---- (audit 18 Dec) the app's real RipServer and ServerApi.PostFile, over HTTP to a stand-in that guards as the
    // real server does (app.py _guard): the uploads were sent without X-PPE, and nothing here ever met the refusal
    void OverHttp(string tmp)
    {
        FakeHttp http;
        try { http = new FakeHttp(); }
        catch (System.Net.HttpListenerException e) { Check(false, "the stand-in HTTP server starts", e.Message); return; }
        using (http)
        {
            using (var plain = new HttpClient())
            using (var r = plain.PostAsync(http.Base + "/api/rip/track", new ByteArrayContent([1, 2, 3])).GetAwaiter().GetResult())
                Check((int)r.StatusCode == 403 && r.Content.ReadAsStringAsync().GetAwaiter().GetResult().Contains("Missing X-PPE header"),
                      "the stand-in refuses a POST without X-PPE, as the real server does", (int)r.StatusCode);
            var flac = Path.Combine(tmp, "post.flac");
            File.WriteAllBytes(flac, [(byte)'f', (byte)'L', (byte)'a', (byte)'C', 1, 2, 3, 4]);
            var real = new RipServer(new ServerApi(() => http.Base, _ => null));
            string put = "", token = "", note = "", why = "";
            try { (put, token, note) = real.ToLibrary(flac, "folder=0&scan=1", default).GetAwaiter().GetResult(); }
            catch (HttpRequestException e) { why = e.Message; }
            Check(put == "The Testers\\x.flac" && token == "tok" && note == "n", "RipServer.ToLibrary: the track sent gets past the server's guard, and its answer read", why);
            var to = Path.Combine(tmp, "post.mp3");
            why = "";
            try { real.Convert(flac, "mp3-320", to, default).GetAwaiter().GetResult(); }
            catch (HttpRequestException e) { why = e.Message; }
            Check(File.Exists(to) && new FileInfo(to).Length == 10, "RipServer.Convert: the same, and what comes back written where asked", why);
            Check(http.Posts.Count == 2 && http.Got == 16, "both arrived whole", $"{http.Posts.Count} posts, {http.Got} bytes");
        }
    }

    // ---- (audit 18 Dec) what a rip left when the app was killed is cleared when the app next starts
    void Sweeping(string tmp)
    {
        string work = Path.Combine(tmp, "sweep-work"), album = Path.Combine(tmp, "sweep-album");
        Directory.CreateDirectory(work); Directory.CreateDirectory(album);
        string flac = Path.Combine(work, "rip-123-5.flac"), part = Path.Combine(album, "05. Song.mp3.part"),
               song = Path.Combine(album, "05. Song.mp3"), other = Path.Combine(work, "notes.txt");
        foreach (var f in new[] { flac, part, song, other }) File.WriteAllBytes(f, [1, 2, 3]);
        File.WriteAllText(Path.Combine(work, "rip-123.part.txt"), part);
        File.WriteAllText(Path.Combine(work, "rip-124.part.txt"), song);      // (a note naming a file that isn't a .part: never deleted)
        var swept = new CdRip(d => new FakeCd(), new FakeServer(), work);
        Check(!swept.Running && !File.Exists(flac) && !File.Exists(part), "a killed rip's FLAC and the .part it had noted are cleared at the next start");
        Check(File.Exists(song) && File.Exists(other), "and nothing else: a finished song and other files stay");
        Check(!Directory.EnumerateFiles(work, "rip-*.part.txt").Any(), "the notes themselves cleared");
    }
}

/// <summary>A stand-in CD: three audio tracks and a data track, each sector's audio made from its number.</summary>
sealed class FakeCd : ICdReader
{
    public readonly HashSet<int> WrongOnce = [], Dead = [], Flaky = [];
    readonly Dictionary<int, int> _tries = [];
    public readonly Dictionary<int, int> Seldom = [];     // (a sector right only every so many reads, different rubbish the rest)
    public readonly List<int> Speeds = [];
    public int SlowFrom, SlowTo, Leads = 20000;           // (Slow only there, when SlowTo is given; Leads: another disc)
    readonly Random _rnd = new(7);
    public void Speed(int times) => Speeds.Add(times);
    public int Reads, Slow, DriveOffset;      // (DriveOffset: what the drive's correction would be: it reads that many samples early)
    public string Model => "STORMAMP FAKE-CD";
    public CdToc ReadToc() => CdToc.Of(1, 4, [(0, true), (180, true), (330, true), (11900 + 450 + Leads - 20000, false)], Leads);
    public static void Fill(int lba, byte[] b, int at, int early = 0)
    {
        for (int i = 0; i < CdToc.SectorBytes; i += 4)
        {
            int k = lba * 588 + i / 4 - early;
            short l = (short)(10000 * Math.Sin(k * 0.021) + (k * 7919 % 301) - 150), r = (short)(9000 * Math.Cos(k * 0.017));
            b[at + i] = (byte)l; b[at + i + 1] = (byte)(l >> 8); b[at + i + 2] = (byte)r; b[at + i + 3] = (byte)(r >> 8);
        }
    }
    public byte[] TrackAudio(CdTrack t)
    {
        var b = new byte[t.Sectors * CdToc.SectorBytes];
        for (int s = 0; s < t.Sectors; s++) Fill(t.Lba + s, b, s * CdToc.SectorBytes);
        return b;
    }
    public void Read(int lba, int count, byte[] buf)
    {
        if (Slow > 0 && (SlowTo == 0 || (lba >= SlowFrom && lba < SlowTo))) Thread.Sleep(Slow);
        Reads++;
        for (int s = 0; s < count; s++)
        {
            int x = lba + s;
            int n = _tries[x] = _tries.GetValueOrDefault(x) + 1;
            if (Dead.Contains(x) || (Flaky.Contains(x) && n <= 2)) throw new IOException($"sector {x} won't read");
            Fill(x, buf, s * CdToc.SectorBytes, DriveOffset);
            if (Seldom.TryGetValue(x, out int every) && n % every != 0) _rnd.NextBytes(buf.AsSpan(s * CdToc.SectorBytes + 40, 60));
            if (WrongOnce.Contains(x) && n == 1) buf[s * CdToc.SectorBytes + 100] ^= 0x5A;
        }
    }
    public void Eject() { }
    public void Dispose() { }
}

sealed class EmptyCd : ICdReader
{
    public string Model => "STORMAMP EMPTY";
    public CdToc ReadToc() => throw new IOException("no disc");
    public void Read(int lba, int count, byte[] buf) => throw new IOException("no disc");
    public void Eject() { }
    public void Dispose() { }
}

sealed class FakeServer : IRipServer
{
    public static readonly byte[] CoverBytes = [0xFF, 0xD8, 0xFF, 0xE0, 0, 16, (byte)'J', (byte)'F', (byte)'I', (byte)'F', 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xFF, 0xD9];
    public readonly List<string> Library = [], Converted = [];
    public readonly List<byte[]> SentFlac = [];
    public string? Refuse;
    public JsonNode? Ar;
    public bool ConvertFails, ArFails, Old;                  // (Old: a server from before a ripped file could be replaced)
    public Task<JsonNode?> AccurateRip(AccurateRip.Ids ids, CancellationToken ct) =>
        ArFails ? throw new HttpRequestException("Couldn't reach AccurateRip") : Task.FromResult(Ar?.DeepClone() ?? JsonNode.Parse("""{"found":false,"responses":[]}"""));
    public Task<byte[]?> Cover(string release, string group, CancellationToken ct) => CoverFails ? throw new HttpRequestException("HTTP 503") : Task.FromResult<byte[]?>(CoverBytes);
    public bool CoverFails;
    public static readonly byte[] Mine = [.. CoverBytes, 1, 2, 3];
    public Task<byte[]?> OwnCover(string token, CancellationToken ct) => Task.FromResult(token == new string('a', 32) ? Mine : null);
    public Task<(string Name, string Put, string Note)> ToLibrary(string flac, string query, CancellationToken ct)
    {
        if (Refuse != null) throw new HttpRequestException(Refuse, null, System.Net.HttpStatusCode.Forbidden);
        Library.Add(query); SentFlac.Add(File.ReadAllBytes(flac));
        return Task.FromResult(("The Testers\\x.flac", Old ? "" : $"put{Library.Count}", ""));
    }
    public Task Convert(string flac, string format, string to, CancellationToken ct)
    {
        if (ConvertFails) throw new HttpRequestException("no");
        Converted.Add(format);
        File.WriteAllBytes(to, [0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0]);   // (an empty ID3 tag: the stand-in's "MP3")
        return Task.CompletedTask;
    }
}

/// <summary>(audit 18 Dec) A stand-in StormAmp over real HTTP (this PC alone, a port of its own), for the app's real
/// RipServer and ServerApi.PostFile. As the real server (app.py _guard): anything but a GET without "X-PPE: 1" is
/// refused, 403 {"error": "Missing X-PPE header"}. Else /api/rip/convert answers a file, anything else a track's JSON.</summary>
sealed class FakeHttp : IDisposable
{
    readonly System.Net.HttpListener _listener = new();
    public readonly string Base;
    public readonly List<string> Posts = [];
    public long Got;

    public FakeHttp()
    {
        var probe = new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback, 0);
        probe.Start();
        int port = ((System.Net.IPEndPoint)probe.LocalEndpoint).Port;
        probe.Stop();
        Base = $"http://127.0.0.1:{port}";
        _listener.Prefixes.Add(Base + "/");
        _listener.Start();
        _ = Task.Run(Serve);
    }

    async Task Serve()
    {
        while (_listener.IsListening)
        {
            System.Net.HttpListenerContext c;
            try { c = await _listener.GetContextAsync(); }
            catch (Exception e) when (e is System.Net.HttpListenerException or ObjectDisposedException or InvalidOperationException) { return; }
            try
            {
                using var body = new MemoryStream();
                await c.Request.InputStream.CopyToAsync(body);
                byte[] say;
                string type = "application/json";
                if (c.Request.HttpMethod != "GET" && c.Request.Headers["X-PPE"] != "1")
                {
                    c.Response.StatusCode = 403;
                    say = System.Text.Encoding.UTF8.GetBytes("""{"error": "Missing X-PPE header"}""");
                }
                else
                {
                    string path = c.Request.Url?.AbsolutePath ?? "";
                    lock (Posts) { Posts.Add(c.Request.HttpMethod + " " + path); Got += body.Length; }
                    if (path == "/api/rip/convert") { say = [0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0]; type = "audio/mpeg"; }
                    else say = System.Text.Encoding.UTF8.GetBytes("""{"ok": true, "name": "The Testers\\x.flac", "put": "tok", "note": "n"}""");
                }
                c.Response.ContentType = type;
                c.Response.ContentLength64 = say.Length;
                await c.Response.OutputStream.WriteAsync(say, 0, say.Length);
                c.Response.Close();
            }
            catch (Exception e) when (e is System.Net.HttpListenerException or IOException) { }
        }
    }

    public void Dispose()
    {
        try { _listener.Stop(); _listener.Close(); }
        catch (Exception e) when (e is System.Net.HttpListenerException or ObjectDisposedException) { }
    }
}
