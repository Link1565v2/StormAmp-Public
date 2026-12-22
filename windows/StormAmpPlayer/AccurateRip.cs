namespace StormAmpPlayer;

/// <summary>
/// AccurateRip (18 Dec 2026): each ripped track's checksums, to set beside what other people's rips of the same
/// pressing came out as (the server fetches the disc's entry: ripcd.accuraterip). The rules are AccurateRip's own, as
/// EAC, whipper and CUETools use them:
///   the disc's IDs: id1 the sum of each audio track's start (sectors from 0) and the lead-out; id2 the sum of each
///   start (1 for a start of 0) times its track number, and the lead-out times the audio tracks + 1; and freedb's disc
///   ID, from every track, a data track too. An Enhanced CD's data track counts only in the lead-out and freedb's ID.
///   a track's checksum: its samples as 32-bit words (left, right), each times its place (from 1); v1 adds the
///   products' low halves, v2 the low and high halves. The first track leaves out its first 5 sectors bar one sample,
///   the last its last 5 (drives can't all read so near the disc's edges).
/// The checksums only agree when the audio's been read from where AccurateRip counts it from: the drive's read
/// offset (each make and model has its own) put right, as CdRead.Track does. When a track doesn't agree, FindShift
/// tries it shifted up to 5 sectors either way: a match there means another pressing, or the wrong offset set.
/// </summary>
public static class AccurateRip
{
    public const int Edge = 5 * CdToc.SectorSamples;            // samples left out at the disc's start and end
    public const int Search = 5 * CdToc.SectorSamples;          // how far either way FindShift looks

    /// <summary>A disc's AccurateRip IDs: its number of audio tracks and three 32-bit numbers (as hex for the server).</summary>
    public sealed record Ids(int Tracks, uint Id1, uint Id2, uint Cddb)
    {
        public string Hex1 => Id1.ToString("x8");
        public string Hex2 => Id2.ToString("x8");
        public string HexCddb => Cddb.ToString("x8");
    }

    public static Ids DiscIds(CdToc toc)
    {
        uint id1 = 0, id2 = 0;
        var audio = toc.Audio;
        foreach (var t in audio)
        {
            id1 += (uint)t.Lba;
            id2 += (uint)Math.Max(t.Lba, 1) * (uint)t.Number;
        }
        id1 += (uint)toc.LeadOut;
        id2 += (uint)toc.LeadOut * (uint)(audio.Count + 1);
        return new Ids(audio.Count, id1, id2, FreedbId(toc));
    }

    /// <summary>freedb's disc ID from every track (a data track too), counted from the start of the lead-in (+150).</summary>
    public static uint FreedbId(CdToc toc)
    {
        static int Digits(int n) { int s = 0; for (; n > 0; n /= 10) s += n % 10; return s; }
        int n = 0;
        foreach (var t in toc.Tracks) n += Digits((t.Lba + 150) / 75);
        int len = (toc.LeadOut + 150) / 75 - (toc.Tracks[0].Lba + 150) / 75;
        return (uint)(n % 255) << 24 | (uint)len << 8 | (uint)toc.Tracks.Count;
    }

    /// <summary>Which samples count (by place, from 1, both ends in): <paramref name="pos"/> the track's place among the
    /// disc's <paramref name="count"/> audio tracks (from 1).</summary>
    public static (long from, long to) Counted(long samples, int pos, int count) =>
        (pos == 1 ? Edge : 1, pos == count ? samples - Edge : samples);

    /// <summary>A track's v1 and v2 checksums: <paramref name="samples"/> samples from sample <paramref name="start"/>
    /// of <paramref name="s"/> (16-bit stereo, 4 bytes a sample).</summary>
    public static (uint v1, uint v2) Checksums(Stream s, long start, long samples, int pos, int count)
    {
        var (from, to) = Counted(samples, pos, count);
        uint v1 = 0, v2 = 0;
        long at = s.Position;
        s.Position = start * 4;
        var b = new byte[1 << 16];
        long m = 1;
        long left = samples;
        while (left > 0)
        {
            int want = (int)Math.Min(b.Length, left * 4), got = ReadFull(s, b, want);
            if (got < want) Array.Clear(b, got, want - got);
            for (int i = 0; i < want; i += 4, m++)
            {
                if (m < from || m > to) continue;
                uint x = BitConverter.ToUInt32(b, i);
                ulong p = (ulong)x * (ulong)m;
                v1 += (uint)p;
                v2 += (uint)p + (uint)(p >> 32);
            }
            left -= want / 4;
        }
        s.Position = at;
        return (v1, v2);
    }

    /// <summary>The shifts (in samples, each way up to Search) at which the track's v1 checksum is one of
    /// <paramref name="wanted"/>: <paramref name="raw"/> holds the track from sample <paramref name="start"/> with at least
    /// Search + 1 samples more on each side. Shifting by one changes the sum by a running total, so every shift costs
    /// one step, not a whole track.</summary>
    public static List<int> FindShift(Stream raw, long start, long samples, int pos, int count, IReadOnlySet<uint> wanted)
    {
        var found = new List<int>();
        if (wanted.Count == 0) return found;
        var (a, b) = Counted(samples, pos, count);
        if (b < a) return found;
        int d0 = -Search;
        // C(d) = sum over m in [a, b] of m * r[start + d + m - 1]; P(d) the same without m
        uint c = 0, p = 0;
        long at = raw.Position;
        raw.Position = (start + d0 + a - 1) * 4;
        var buf = new byte[1 << 16];
        long m = a, left = b - a + 1;
        while (left > 0)
        {
            int want = (int)Math.Min(buf.Length, left * 4), got = ReadFull(raw, buf, want);
            if (got < want) Array.Clear(buf, got, want - got);
            for (int i = 0; i < want; i += 4, m++)
            {
                uint x = BitConverter.ToUInt32(buf, i);
                c += x * (uint)m;
                p += x;
            }
            left -= want / 4;
        }
        // what leaves (r[start + d + a - 1]) and what comes in (r[start + d + b]) as d goes up: two runs of samples
        int steps = 2 * Search;
        uint[] Run(long from)
        {
            var r = new uint[steps];
            var bb = new byte[steps * 4];
            raw.Position = from * 4;
            int got = ReadFull(raw, bb, bb.Length);
            if (got < bb.Length) Array.Clear(bb, got, bb.Length - got);
            Buffer.BlockCopy(bb, 0, r, 0, bb.Length);
            return r;
        }
        var outs = Run(start + d0 + a - 1);
        var ins = Run(start + d0 + b);
        raw.Position = at;
        uint am1 = (uint)(a - 1), bu = (uint)b;
        for (int k = 0; ; k++)
        {
            if (wanted.Contains(c)) found.Add(d0 + k);
            if (k == steps) break;
            uint lo = outs[k], hi = ins[k];
            c = c - p - am1 * lo + bu * hi;
            p = p - lo + hi;
        }
        return found;
    }

    static int ReadFull(Stream s, byte[] b, int n)
    {
        int got = 0, k;
        while (got < n && (k = s.Read(b, got, n - got)) > 0) got += k;
        return got;
    }
}
