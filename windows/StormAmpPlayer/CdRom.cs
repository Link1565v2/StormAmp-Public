using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Win32.SafeHandles;

namespace StormAmpPlayer;

/// <summary>A track in a CD's table of contents: where it starts (sector, 0 = the first after the lead-in), how
/// many sectors of it there are, and whether it's audio (a data track on an Enhanced CD isn't).</summary>
public sealed record CdTrack(int Number, int Lba, int Sectors, bool Audio);

/// <summary>A CD's table of contents, from the drive. Sectors are 2352 bytes of 16-bit stereo at 44.1 kHz: 588
/// samples each, 75 a second.</summary>
public sealed record CdToc(int First, int Last, IReadOnlyList<CdTrack> Tracks, int LeadOut)
{
    public const int SectorBytes = 2352, SectorSamples = 588;
    public IReadOnlyList<CdTrack> Audio => [.. Tracks.Where(t => t.Audio)];
    /// <summary>Where the audio ends: the lead-out, or on an Enhanced CD (audio, then a data session) 11400 sectors
    /// before the data track, as MusicBrainz counts it.</summary>
    public int AudioLeadOut
    {
        get
        {
            var a = Audio;
            if (a.Count == 0) return LeadOut;
            var after = Tracks.FirstOrDefault(t => t.Number > a[^1].Number && !t.Audio);
            return after != null ? after.Lba - 11400 : LeadOut;
        }
    }

    /// <summary>The table of contents built from each track's start, its tracks' lengths worked out from the next one.</summary>
    public static CdToc Of(int first, int last, IList<(int lba, bool audio)> starts, int leadOut)
    {
        var tracks = new List<CdTrack>();
        for (int i = 0; i < starts.Count; i++)
        {
            int end = i + 1 < starts.Count ? starts[i + 1].lba : leadOut;
            // (the last audio track before a data session ends 11400 sectors before it: the gap between sessions)
            if (starts[i].audio && i + 1 < starts.Count && !starts[i + 1].audio) end -= 11400;
            tracks.Add(new CdTrack(first + i, starts[i].lba, Math.Max(0, end - starts[i].lba), starts[i].audio));
        }
        return new CdToc(first, last, tracks, leadOut);
    }

    /// <summary>What MusicBrainz is asked with: the audio's first and last track, its end and each start, all
    /// counted from the start of the lead-in (+150), as ripcd.check_toc takes them.</summary>
    public (int first, int last, int leadout, int[] offsets) MbToc()
    {
        var a = Audio;
        return (a[0].Number, a[^1].Number, AudioLeadOut + 150, [.. a.Select(t => t.Lba + 150)]);
    }

    /// <summary>MusicBrainz's disc ID (the server works it out the same way, ripcd.disc_id).</summary>
    public string MusicBrainzId()
    {
        var (first, last, lead, offs) = MbToc();
        var sb = new StringBuilder();
        sb.Append(first.ToString("X2")).Append(last.ToString("X2")).Append(lead.ToString("X8"));
        for (int n = 1; n <= 99; n++)
        {
            int i = n - first;
            sb.Append((i >= 0 && i < offs.Length ? offs[i] : 0).ToString("X8"));
        }
        var b64 = Convert.ToBase64String(SHA1.HashData(Encoding.ASCII.GetBytes(sb.ToString())));
        return b64.Replace('+', '.').Replace('/', '_').Replace('=', '-');
    }
}

/// <summary>Something that reads a CD: the real drive (WinCdReader), or a stand-in for the self-test.</summary>
public interface ICdReader : IDisposable
{
    CdToc ReadToc();
    /// <summary><paramref name="count"/> sectors from <paramref name="lba"/> into <paramref name="buf"/> (2352 bytes
    /// each). Throws IOException when the drive can't read them.</summary>
    void Read(int lba, int count, byte[] buf);
    void Eject();
    /// <summary>The drive's maker and model, as it gives them ("ASUS DRW-24F1MT"): its read offset is by model.</summary>
    string Model => "";
}

/// <summary>A CD drive, read through Windows' own CD-ROM driver (DeviceIoControl: the table of contents, raw audio
/// sectors, eject). Nothing to install: every Windows has it.</summary>
public sealed class WinCdReader : ICdReader
{
    const uint GENERIC_READ = 0x80000000, FILE_SHARE_READ = 1, FILE_SHARE_WRITE = 2, OPEN_EXISTING = 3;
    const uint IOCTL_CDROM_READ_TOC = 0x00024000, IOCTL_CDROM_RAW_READ = 0x0002403E, IOCTL_STORAGE_EJECT_MEDIA = 0x002D4808,
        IOCTL_STORAGE_QUERY_PROPERTY = 0x002D1400;
    const int CDDA = 2;

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern SafeFileHandle CreateFileW(string name, uint access, uint share, IntPtr sec, uint disp, uint flags, IntPtr tmpl);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool DeviceIoControl(SafeFileHandle h, uint code, byte[]? inb, int insz, byte[]? outb, int outsz, out int ret, IntPtr ov);

    readonly SafeFileHandle _h;
    public string Drive { get; }

    /// <summary>The drive by its letter ("D:").</summary>
    public WinCdReader(string drive)
    {
        if (drive.Length < 2 || !char.IsAsciiLetter(drive[0]) || drive[1] != ':') throw new ArgumentException("Not a drive letter");
        Drive = char.ToUpperInvariant(drive[0]) + ":";
        _h = CreateFileW(@"\\.\" + Drive, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, IntPtr.Zero, OPEN_EXISTING, 0, IntPtr.Zero);
        if (_h.IsInvalid) throw new IOException($"Couldn't open drive {Drive} (Windows error {Marshal.GetLastWin32Error()})");
    }

    /// <summary>The CD drives on this PC, by letter.</summary>
    public static string[] Drives() =>
        [.. DriveInfo.GetDrives().Where(d => d.DriveType == DriveType.CDRom).Select(d => d.Name[..2].ToUpperInvariant())];

    public CdToc ReadToc()
    {
        var o = new byte[804];
        if (!DeviceIoControl(_h, IOCTL_CDROM_READ_TOC, null, 0, o, o.Length, out _, IntPtr.Zero))
            throw new IOException("No disc in the drive, or it can't be read", Marshal.GetLastWin32Error());
        int first = o[2], last = o[3];
        if (first < 1 || last < first || last > 99) throw new IOException("That disc has no tracks");
        var starts = new List<(int, bool)>();
        int lead = 0;
        for (int i = 0; i <= last - first + 1; i++)
        {
            int p = 4 + i * 8;
            int lba = (o[p + 5] * 60 + o[p + 6]) * 75 + o[p + 7] - 150;   // (minutes, seconds, frames)
            bool audio = (o[p + 1] & 0x04) == 0;                            // (the control bits: 4 is data)
            if (i == last - first + 1) lead = lba; else starts.Add((lba, audio));
        }
        return CdToc.Of(first, last, starts, lead);
    }

    public void Read(int lba, int count, byte[] buf)
    {
        var info = new byte[16];
        BitConverter.TryWriteBytes(info.AsSpan(0, 8), (long)lba * 2048);   // (the driver counts in 2048-byte sectors)
        BitConverter.TryWriteBytes(info.AsSpan(8, 4), count);
        BitConverter.TryWriteBytes(info.AsSpan(12, 4), CDDA);
        int want = count * CdToc.SectorBytes;
        if (!DeviceIoControl(_h, IOCTL_CDROM_RAW_READ, info, info.Length, buf, want, out int got, IntPtr.Zero) || got < want)
            throw new IOException($"The drive couldn't read sectors {lba}-{lba + count - 1}");
    }

    public void Eject() => DeviceIoControl(_h, IOCTL_STORAGE_EJECT_MEDIA, null, 0, null, 0, out _, IntPtr.Zero);

    string? _model;
    /// <summary>The maker and model (STORAGE_DEVICE_DESCRIPTOR's vendor and product), "" when Windows won't say.</summary>
    public string Model => _model ??= ReadModel();
    string ReadModel()
    {
        var q = new byte[12];                       // (StorageDeviceProperty, PropertyStandardQuery)
        var o = new byte[1024];
        if (!DeviceIoControl(_h, IOCTL_STORAGE_QUERY_PROPERTY, q, q.Length, o, o.Length, out int got, IntPtr.Zero) || got < 28) return "";
        string At(int field)
        {
            int at = BitConverter.ToInt32(o, field);
            if (at <= 0 || at >= got) return "";
            int end = Array.IndexOf(o, (byte)0, at);
            return Encoding.ASCII.GetString(o, at, (end < 0 ? got : end) - at).Trim();
        }
        return string.Join(" ", new[] { At(12), At(16) }.Where(s => s.Length > 0));
    }

    public void Dispose() => _h.Dispose();
}

/// <summary>
/// Reading a track carefully. Fast: once, a piece that won't read tried again (up to Retries times, then sector by
/// sector, an unreadable sector left silent and counted). Careful (the default): the whole track read a second time
/// and each piece compared; one that differs is read again (after reading somewhere far off, so the drive's cache
/// can't give the same answer back) until two reads agree, or Retries run out - then it's counted as unsure.
/// </summary>
public static class CdRead
{
    public const int Chunk = 26;            // sectors a read (61 kB: under the 64 kB many drives take at once)
    public const int Retries = 8;
    public const int Margin = 7;            // sectors read either side of a track for AccurateRip's shifted check

    /// <summary>How a track's reading went.</summary>
    public sealed class Report
    {
        public int Reread;     // pieces read again (they differed, or wouldn't read)
        public int Fixed;      // of those, ones that came right
        public int Unsure;     // sectors no two reads agreed on
        public int Bad;        // sectors that wouldn't read at all (left silent)
        public uint Crc;       // CRC32 of the track's audio, as EAC shows it ("Copy CRC")
        public long RawStart;  // where the track's audio begins in the raw read (samples), when one was asked for
        public string Word => Bad > 0 || Unsure > 0 ? "Possible Errors" : Fixed > 0 ? "Fixed by Reading Again" : "Read Cleanly";
    }

    /// <summary>The track's audio, written to <paramref name="to"/> (empty, and the track's alone). progress: 0..1.</summary>
    public static Report Track(ICdReader cd, CdTrack t, int discEnd, bool careful, Stream to, Action<double> progress, CancellationToken ct) =>
        Track(cd, t, discEnd, careful, 0, to, null, progress, ct);

    /// <summary>
    /// The track's audio with the drive's read offset put right (<paramref name="offset"/> samples: the drive's
    /// correction, as AccurateRip's list gives it; + means the audio is read that much later), written to
    /// <paramref name="to"/>. Past either end of the disc's audio (the lead-in, the lead-out) is silence, as EAC
    /// leaves it: few drives read there. raw, if given: what was read, Margin sectors more each side (for
    /// AccurateRip.FindShift), its track's start in Report.RawStart.
    /// </summary>
    public static Report Track(ICdReader cd, CdTrack t, int discEnd, bool careful, int offset, Stream to, Stream? raw,
        Action<double> progress, CancellationToken ct)
    {
        long samples = (long)t.Sectors * CdToc.SectorSamples;
        if (offset == 0 && raw == null) return Range(cd, t.Lba, t.Sectors, discEnd, careful, to, progress, ct, samples);
        long s = (long)t.Lba * CdToc.SectorSamples + offset;
        int first = (int)Math.Floor(s / (double)CdToc.SectorSamples);
        int head = (int)(s - (long)first * CdToc.SectorSamples);
        int m = raw != null ? Margin : 0;
        int sectors = (int)((head + samples + CdToc.SectorSamples - 1) / CdToc.SectorSamples) + 2 * m;
        Stream store = raw ?? new FileStream(Path.GetTempFileName(), FileMode.Create, FileAccess.ReadWrite, FileShare.None, 1 << 16, FileOptions.DeleteOnClose);
        try
        {
            store.SetLength(0);
            var rep = Range(cd, first - m, sectors, discEnd, careful, store, progress, ct, 0);
            rep.RawStart = (long)m * CdToc.SectorSamples + head;
            store.Position = rep.RawStart * 4;
            var b = new byte[1 << 16];
            long left = samples * 4;
            while (left > 0)
            {
                int k = store.Read(b, 0, (int)Math.Min(b.Length, left));
                if (k <= 0) throw new IOException("The track's read came out short");
                to.Write(b, 0, k);
                left -= k;
            }
            rep.Crc = Crc(to, samples * 4);
            return rep;
        }
        finally { if (raw == null) store.Dispose(); }
    }

    /// <summary><paramref name="count"/> sectors from <paramref name="lba0"/> read into <paramref name="to"/>;
    /// crcSamples: how much of it (from the start) the CRC covers (0: none, the caller works it out).</summary>
    static Report Range(ICdReader cd, int lba0, int count, int discEnd, bool careful, Stream to, Action<double> progress, CancellationToken ct, long crcSamples)
    {
        var t = new CdTrack(0, lba0, count, true);
        var rep = new Report();
        int pieces = (t.Sectors + Chunk - 1) / Chunk;
        var sums = new ulong[pieces];
        var buf = new byte[Chunk * CdToc.SectorBytes];
        double steps = careful ? pieces * 2.0 : pieces;
        for (int i = 0; i < pieces; i++)
        {
            ct.ThrowIfCancellationRequested();
            int lba = t.Lba + i * Chunk, n = Math.Min(Chunk, t.Lba + t.Sectors - lba);
            ReadSure(cd, lba, n, buf, rep, discEnd);
            sums[i] = Sum(buf, n);
            to.Write(buf, 0, n * CdToc.SectorBytes);
            progress((i + 1) / steps);
        }
        if (careful)
        {
            var again = new byte[buf.Length];
            var quiet = new Report();      // (second reads: a sector that never reads was counted the first time)
            for (int i = 0; i < pieces; i++)
            {
                ct.ThrowIfCancellationRequested();
                int lba = t.Lba + i * Chunk, n = Math.Min(Chunk, t.Lba + t.Sectors - lba);
                ReadSure(cd, lba, n, again, quiet, discEnd);
                if (Sum(again, n) != sums[i])
                {
                    // (they differ: read again until two reads agree; the first read wins a tie)
                    rep.Reread++;
                    var counts = new Dictionary<ulong, int> { [sums[i]] = 1 };
                    var datas = new Dictionary<ulong, byte[]>();
                    void Seen(byte[] d)
                    {
                        var s = Sum(d, n);
                        counts[s] = counts.GetValueOrDefault(s) + 1;
                        if (s != sums[i] && !datas.ContainsKey(s)) datas[s] = (byte[])d.Clone();
                    }
                    Seen(again);
                    for (int k = 0; k < Retries && !counts.Values.Any(v => v >= 2); k++)
                    {
                        ct.ThrowIfCancellationRequested();
                        FarRead(cd, lba, discEnd, buf);
                        ReadSure(cd, lba, n, again, quiet, discEnd);
                        Seen(again);
                    }
                    var best = counts.OrderByDescending(x => x.Value).ThenBy(x => x.Key == sums[i] ? 0 : 1).First();
                    if (best.Value >= 2) rep.Fixed++; else rep.Unsure += n;
                    if (best.Key != sums[i])
                    {
                        long at = to.Position;
                        to.Position = (long)i * Chunk * CdToc.SectorBytes;
                        to.Write(datas[best.Key], 0, n * CdToc.SectorBytes);
                        to.Position = at;
                        sums[i] = best.Key;
                    }
                }
                progress((pieces + i + 1) / steps);
            }
        }
        if (crcSamples > 0) rep.Crc = Crc(to, crcSamples * 4);
        return rep;
    }

    /// <summary>A piece read, tried again when it won't: whole, then sector by sector, an unreadable sector silent.
    /// Sectors before the disc's first or from its audio's end on are silence, not read.</summary>
    static void ReadSure(ICdReader cd, int lba, int n, byte[] buf, Report rep, int discEnd)
    {
        int lo = Math.Max(lba, 0), hi = Math.Min(lba + n, discEnd);
        if (lo > lba || hi < lba + n)
        {
            Array.Clear(buf, 0, n * CdToc.SectorBytes);
            if (hi <= lo) return;
            var part = new byte[(hi - lo) * CdToc.SectorBytes];
            ReadSure(cd, lo, hi - lo, part, rep, discEnd);
            Buffer.BlockCopy(part, 0, buf, (lo - lba) * CdToc.SectorBytes, part.Length);
            return;
        }
        for (int k = 0; k <= Retries; k++)
        {
            try { cd.Read(lba, n, buf); return; }
            catch (IOException) { if (k == 0) rep.Reread++; }
        }
        var one = new byte[CdToc.SectorBytes];
        for (int s = 0; s < n; s++)
        {
            bool ok = false;
            for (int k = 0; k <= Retries && !ok; k++)
            {
                try { cd.Read(lba + s, 1, one); ok = true; }
                catch (IOException) { FarRead(cd, lba + s, discEnd, new byte[Chunk * CdToc.SectorBytes]); }
            }
            if (!ok) { Array.Clear(one); rep.Bad++; }
            Buffer.BlockCopy(one, 0, buf, s * CdToc.SectorBytes, CdToc.SectorBytes);
        }
    }

    /// <summary>A read a long way off, so the drive's cache doesn't hand the same piece back.</summary>
    static void FarRead(ICdReader cd, int lba, int discEnd, byte[] buf)
    {
        int far = lba > discEnd / 2 ? Math.Max(0, lba - 20000) : Math.Min(Math.Max(0, discEnd - Chunk), lba + 20000);
        try { cd.Read(far, Math.Min(Chunk, Math.Max(1, discEnd - far)), buf); } catch (IOException) { }
    }

    static ulong Sum(byte[] b, int sectors)
    {
        // (64 bits of SHA-256: two different reads never sum the same by chance)
        return BitConverter.ToUInt64(SHA256.HashData(b.AsSpan(0, sectors * CdToc.SectorBytes)), 0);
    }

    static readonly uint[] CrcTable = MakeCrc();
    static uint[] MakeCrc()
    {
        var t = new uint[256];
        for (uint i = 0; i < 256; i++) { uint c = i; for (int k = 0; k < 8; k++) c = (c & 1) != 0 ? 0xEDB88320 ^ (c >> 1) : c >> 1; t[i] = c; }
        return t;
    }
    /// <summary>CRC32 of the first <paramref name="bytes"/> of the stream (the track's audio).</summary>
    static uint Crc(Stream s, long bytes)
    {
        long at = s.Position;
        s.Position = 0;
        uint c = 0xFFFFFFFF;
        var b = new byte[1 << 16];
        long left = bytes;
        int k;
        while (left > 0 && (k = s.Read(b, 0, (int)Math.Min(b.Length, left))) > 0)
        {
            for (int i = 0; i < k; i++) c = CrcTable[(c ^ b[i]) & 0xFF] ^ (c >> 8);
            left -= k;
        }
        s.Position = at;
        return ~c;
    }
}
