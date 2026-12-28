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
    /// <summary>How fast the disc is turned to read (4: four times playing speed; 0: as fast as it goes). Asked for only:
    /// a drive may not listen, and nothing depends on it.</summary>
    void Speed(int times) { }
    /// <summary>The drive's maker and model, as it gives them ("ASUS DRW-24F1MT"): its read offset is by model.</summary>
    string Model => "";
}

/// <summary>A CD drive, read through Windows' own CD-ROM driver (DeviceIoControl: the table of contents, raw audio
/// sectors, eject). Nothing to install: every Windows has it.</summary>
public sealed class WinCdReader : ICdReader
{
    const uint GENERIC_READ = 0x80000000, FILE_SHARE_READ = 1, FILE_SHARE_WRITE = 2, OPEN_EXISTING = 3;
    const uint IOCTL_CDROM_READ_TOC = 0x00024000, IOCTL_CDROM_RAW_READ = 0x0002403E, IOCTL_STORAGE_EJECT_MEDIA = 0x002D4808,
        IOCTL_STORAGE_QUERY_PROPERTY = 0x002D1400, IOCTL_CDROM_SET_SPEED = 0x00024060;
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

    public void Speed(int times)
    {
        // CDROM_SET_SPEED: {request (0), read kB/s, write kB/s (0xFFFF: the fastest), rotation (0: the drive's own)}
        var q = new byte[12];
        BitConverter.TryWriteBytes(q.AsSpan(4, 2), times <= 0 ? ushort.MaxValue : (ushort)Math.Min(ushort.MaxValue, times * 177));
        BitConverter.TryWriteBytes(q.AsSpan(6, 2), ushort.MaxValue);
        DeviceIoControl(_h, IOCTL_CDROM_SET_SPEED, q, q.Length, null, 0, out _, IntPtr.Zero);
    }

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

/// <summary>How hard a track is read (CdRead).</summary>
public enum CdMode { Fast, Careful, Thorough }

/// <summary>
/// Reading a track. Fast: once; a sector that won't read is tried again. Careful (the default): the whole track read
/// twice and compared, sector by sector; one that differs, or wouldn't read, is read again (after reading somewhere far
/// off, so the drive's cache can't give the same answer back) until two reads agree. Thorough (28 Dec 2026): as Careful,
/// but up to 40 more tries at a slow speed until three agree. A sector is judged by itself, so a scratch doesn't cost the
/// good audio beside it; one no reads agreed on is counted unsure (the commonest answer kept), and one that never read
/// is left silent and counted bad. Each has its place in the track (Report.Spots), to listen to.
/// </summary>
public static class CdRead
{
    public const int Chunk = 26;            // sectors a read (61 kB: under the 64 kB many drives take at once)
    public const int Retries = 8, ThoroughRetries = 40;
    public const int SlowSpeed = 4;         // (times playing speed, for a bad spot read thoroughly)
    public const int Margin = 7;            // sectors read either side of a track for AccurateRip's shifted check
    // (a drive can take many seconds over one read that fails: the most spent on a piece of 26 sectors, a third of a second of audio)
    static readonly TimeSpan FirstLook = TimeSpan.FromSeconds(20), CarefulLook = TimeSpan.FromSeconds(60), ThoroughLook = TimeSpan.FromSeconds(240);

    /// <summary>A stretch of a track to listen to: seconds from its start, and how many sectors in it are bad or unsure.</summary>
    public sealed record Spot(double At, double To, int Bad, int Unsure);

    /// <summary>How a track's reading went.</summary>
    public sealed class Report
    {
        public int Reread;     // sectors read again (they differed, or wouldn't read)
        public int Fixed;      // of those, ones that came right
        public int Unsure;     // sectors no reads agreed on
        public int Bad;        // sectors that wouldn't read at all (left silent)
        public List<Spot> Spots = [];
        public uint Crc;       // CRC32 of the track's audio, as EAC shows it ("Copy CRC")
        public long RawStart;  // where the track's audio begins in the raw read (samples), when one was asked for
        public string Word => Bad > 0 || Unsure > 0 ? "Possible Errors" : Fixed > 0 ? "Fixed by Reading Again" : "Read Cleanly";
    }

    /// <summary>The track's audio, written to <paramref name="to"/> (empty, and the track's alone). progress: 0..1.</summary>
    public static Report Track(ICdReader cd, CdTrack t, int discEnd, CdMode mode, Stream to, Action<double> progress, CancellationToken ct) =>
        Track(cd, t, discEnd, mode, 0, to, null, progress, ct);

    /// <summary>
    /// The track's audio with the drive's read offset put right (<paramref name="offset"/> samples: the drive's
    /// correction, as AccurateRip's list gives it; + means the audio is read that much later), written to
    /// <paramref name="to"/>. Past either end of the disc's audio (the lead-in, the lead-out) is silence, as EAC
    /// leaves it: few drives read there. raw, if given: what was read, Margin sectors more each side (for
    /// AccurateRip.FindShift), its track's start in Report.RawStart. trying: a bad spot being read again (seconds into
    /// the track, which try; 0 tries: past it).
    /// </summary>
    public static Report Track(ICdReader cd, CdTrack t, int discEnd, CdMode mode, int offset, Stream to, Stream? raw,
        Action<double> progress, CancellationToken ct, Action<double, int>? trying = null)
    {
        long samples = (long)t.Sectors * CdToc.SectorSamples;
        if (offset == 0 && raw == null)
        {
            var whole = Tally(Range(cd, t.Lba, t.Sectors, discEnd, mode, to, progress, ct, (s, k) => trying?.Invoke(s / 75.0, k)), 0, samples);
            whole.Crc = Crc(to, samples * 4);
            return whole;
        }
        long s0 = (long)t.Lba * CdToc.SectorSamples + offset;
        int first = (int)Math.Floor(s0 / (double)CdToc.SectorSamples);
        int head = (int)(s0 - (long)first * CdToc.SectorSamples);
        int m = raw != null ? Margin : 0;
        int sectors = (int)((head + samples + CdToc.SectorSamples - 1) / CdToc.SectorSamples) + 2 * m;
        Stream store = raw ?? new FileStream(Path.GetTempFileName(), FileMode.Create, FileAccess.ReadWrite, FileShare.None, 1 << 16, FileOptions.DeleteOnClose);
        try
        {
            store.SetLength(0);
            long start = (long)m * CdToc.SectorSamples + head;
            var rep = Tally(Range(cd, first - m, sectors, discEnd, mode, store, progress, ct,
                (s, k) => trying?.Invoke(Math.Clamp((s - m) / 75.0, 0, t.Sectors / 75.0), k)), start, samples);
            rep.RawStart = start;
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

    const byte Good = 0, WasFixed = 1, NotSure = 2, Dead = 3;

    /// <summary>What Range said of each sector, as the track's report: only the sectors with some of the track in them
    /// (from sample <paramref name="start"/>, for <paramref name="samples"/>), not the few read either side.</summary>
    static Report Tally(byte[] state, long start, long samples)
    {
        var rep = new Report();
        const int S = CdToc.SectorSamples;
        int near = 37;                      // (half a second: closer than that is one spot)
        int from = -1, to = -1, bad = 0, unsure = 0;
        void Put()
        {
            if (from < 0) return;
            double At(long sector) => Math.Round(Math.Clamp((sector * S - start) / 44100.0, 0, samples / 44100.0), 2);
            rep.Spots.Add(new Spot(At(from), At(to + 1), bad, unsure));
            from = -1; bad = unsure = 0;
        }
        for (int i = (int)(start / S); i < state.Length && (long)i * S < start + samples; i++)
        {
            if (state[i] == Good) continue;
            rep.Reread++;
            if (state[i] == WasFixed) { rep.Fixed++; continue; }
            if (from >= 0 && i - to > near) Put();
            if (from < 0) from = i;
            to = i;
            if (state[i] == Dead) { rep.Bad++; bad++; } else { rep.Unsure++; unsure++; }
        }
        Put();
        return rep;
    }

    /// <summary><paramref name="count"/> sectors from <paramref name="lba0"/> read into <paramref name="to"/>: how each
    /// one went (Good, WasFixed, NotSure, Dead).</summary>
    static byte[] Range(ICdReader cd, int lba0, int count, int discEnd, CdMode mode, Stream to, Action<double> progress, CancellationToken ct, Action<int, int> trying)
    {
        var state = new byte[count];
        var sums = new ulong[count];
        var read = new bool[count];
        int pieces = (count + Chunk - 1) / Chunk;
        byte[] buf = new byte[Chunk * CdToc.SectorBytes], again = new byte[buf.Length];
        var ok = new bool[Chunk];
        double steps = mode == CdMode.Fast ? pieces : pieces * 2.0;
        bool slow = false;
        int clean = 0;                      // (pieces since the last bad one: the drive's sped up again after a while, not at once)
        void Mend(int i, int n, List<int> which, byte[]? second)
        {
            if (mode == CdMode.Thorough && !slow) { cd.Speed(SlowSpeed); slow = true; }
            clean = 0;
            Repair(cd, lba0, i, n, which, buf, second, ok, sums, read, state, discEnd, mode, to, ct, trying);
        }
        try
        {
            for (int i = 0; i < count; i += Chunk)
            {
                ct.ThrowIfCancellationRequested();
                int n = Math.Min(Chunk, count - i);
                ReadOnce(cd, lba0 + i, n, buf, ok, discEnd, ct);
                for (int s = 0; s < n; s++) { read[i + s] = ok[s]; sums[i + s] = Sum(buf, s); }
                to.Write(buf, 0, n * CdToc.SectorBytes);
                if (mode == CdMode.Fast)
                {
                    var no = Enumerable.Range(0, n).Where(s => !ok[s]).ToList();
                    if (no.Count > 0) Mend(i, n, no, null);
                }
                progress((i / Chunk + 1) / steps);
            }
            if (mode != CdMode.Fast)
                for (int i = 0; i < count; i += Chunk)
                {
                    ct.ThrowIfCancellationRequested();
                    int n = Math.Min(Chunk, count - i);
                    ReadOnce(cd, lba0 + i, n, again, ok, discEnd, ct);
                    var differ = Enumerable.Range(0, n).Where(s => !ok[s] || !read[i + s] || Sum(again, s) != sums[i + s]).ToList();
                    if (differ.Count > 0)
                    {
                        long end = to.Position;
                        to.Position = (long)i * CdToc.SectorBytes;
                        to.ReadExactly(buf, 0, n * CdToc.SectorBytes);
                        to.Position = end;
                        Mend(i, n, differ, again);
                    }
                    else if (slow && ++clean >= 40) { cd.Speed(0); slow = false; }
                    progress((pieces + i / Chunk + 1) / steps);
                }
        }
        finally { if (slow) cd.Speed(0); }
        return state;
    }

    /// <summary>One sector's answers so far: what each different one was, and how many reads gave it. A read that failed
    /// is no answer.</summary>
    sealed class Votes
    {
        readonly List<(ulong sum, byte[] data)> _seen = [];
        readonly List<int> _count = [];
        public void Add(byte[] b, int sector)
        {
            ulong sum = Sum(b, sector);
            int i = _seen.FindIndex(x => x.sum == sum);
            if (i >= 0) { _count[i]++; return; }
            _seen.Add((sum, b.AsSpan(sector * CdToc.SectorBytes, CdToc.SectorBytes).ToArray()));
            _count.Add(1);
        }
        public int Best => _count.Count == 0 ? 0 : _count.Max();
        /// <summary>The next commonest answer's reads.</summary>
        public int Next => _count.Count < 2 ? 0 : _count.OrderDescending().ElementAt(1);
        /// <summary>The commonest answer (the first of them to come, in a tie); null when no read worked.</summary>
        public byte[]? Data => _count.Count == 0 ? null : _seen[_count.IndexOf(Best)].data;
    }

    /// <summary>The sectors <paramref name="which"/> of the piece at <paramref name="i"/> read again until enough reads
    /// agree on each, the tries run out or it's taken too long; the best answer for each is put in
    /// <paramref name="to"/>. buf: the piece as first read; second: as read the second time (ok: which of those worked).</summary>
    static void Repair(ICdReader cd, int lba0, int i, int n, List<int> which, byte[] buf, byte[]? second, bool[] ok, ulong[] sums, bool[] read,
        byte[] state, int discEnd, CdMode mode, Stream to, CancellationToken ct, Action<int, int> trying)
    {
        var votes = which.ToDictionary(s => s, _ => new Votes());
        foreach (int s in which)
        {
            if (read[i + s]) votes[s].Add(buf, s);
            if (second != null && ok[s]) votes[s].Add(second, s);
        }
        int need = mode switch { CdMode.Fast => 1, CdMode.Careful => 2, _ => 3 }, tries = mode == CdMode.Thorough ? ThoroughRetries : Retries;
        var most = mode == CdMode.Thorough ? ThoroughLook : CarefulLook;
        var time = System.Diagnostics.Stopwatch.StartNew();
        byte[] some = new byte[Chunk * CdToc.SectorBytes], one = new byte[CdToc.SectorBytes];
        for (int k = 0; k < tries && time.Elapsed < most; k++)
        {
            var open = which.Where(s => votes[s].Best < need).ToList();
            if (open.Count == 0) break;
            trying(i + open[0], k + 1);
            FarRead(cd, lba0 + i, discEnd, some);
            // (from the first to the last of them at once; every third time, and when that fails, one at a time)
            if (k % 3 != 2)
            {
                ct.ThrowIfCancellationRequested();
                int lo = open[0], len = open[^1] - lo + 1;
                try
                {
                    cd.Read(lba0 + i + lo, len, some);
                    foreach (int s in open) votes[s].Add(some, s - lo);
                    continue;
                }
                catch (IOException) { }
            }
            for (int j = 0; j < open.Count && time.Elapsed < most; j++)
            {
                ct.ThrowIfCancellationRequested();
                int s = open[(j + k) % open.Count];      // (a different one first each time, so a dead one doesn't use up the others' time)
                try { cd.Read(lba0 + i + s, 1, one); votes[s].Add(one, 0); }
                catch (IOException) { }
            }
        }
        trying(i, 0);
        long at = to.Position;
        foreach (int s in which)
        {
            var v = votes[s];
            // (thorough, out of tries: two that agree will do when no other two did)
            state[i + s] = v.Best == 0 ? Dead : v.Best >= need || (v.Best >= 2 && v.Next <= 1) ? WasFixed : NotSure;
            to.Position = (long)(i + s) * CdToc.SectorBytes;
            to.Write(v.Data ?? new byte[CdToc.SectorBytes]);
        }
        to.Position = at;
    }

    /// <summary>A piece read once: whole, or when it won't, sector by sector; ok: which came (the rest are silent).
    /// Sectors before the disc's first or from its audio's end on are silence, not read.</summary>
    static void ReadOnce(ICdReader cd, int lba, int n, byte[] buf, bool[] ok, int discEnd, CancellationToken ct)
    {
        int lo = Math.Max(lba, 0), hi = Math.Min(lba + n, discEnd);
        Array.Fill(ok, true);
        if (lo > lba || hi < lba + n) Array.Clear(buf, 0, n * CdToc.SectorBytes);
        if (hi <= lo) return;
        try
        {
            if (lo == lba) { cd.Read(lba, hi - lo, buf); return; }
            var part = new byte[(hi - lo) * CdToc.SectorBytes];
            cd.Read(lo, hi - lo, part);
            Buffer.BlockCopy(part, 0, buf, (lo - lba) * CdToc.SectorBytes, part.Length);
            return;
        }
        catch (IOException) { }
        var one = new byte[CdToc.SectorBytes];
        var time = System.Diagnostics.Stopwatch.StartNew();
        for (int x = lo; x < hi; x++)
        {
            ct.ThrowIfCancellationRequested();
            int s = x - lba;
            ok[s] = false;
            if (time.Elapsed < FirstLook)          // (one not come to is Repair's to try)
                try { cd.Read(x, 1, one); ok[s] = true; }
                catch (IOException) { }
            if (ok[s]) Buffer.BlockCopy(one, 0, buf, s * CdToc.SectorBytes, CdToc.SectorBytes);
            else Array.Clear(buf, s * CdToc.SectorBytes, CdToc.SectorBytes);
        }
    }

    /// <summary>A read a long way off, so the drive's cache doesn't hand the same piece back.</summary>
    static void FarRead(ICdReader cd, int lba, int discEnd, byte[] buf)
    {
        int far = lba > discEnd / 2 ? Math.Max(0, lba - 20000) : Math.Min(Math.Max(0, discEnd - Chunk), lba + 20000);
        try { cd.Read(far, Math.Min(Chunk, Math.Max(1, discEnd - far)), buf); } catch (IOException) { }
    }

    /// <summary>Sector number <paramref name="sector"/> of a buffer, summed.</summary>
    static ulong Sum(byte[] b, int sector)
    {
        // (64 bits of SHA-256: two different reads never sum the same by chance)
        return BitConverter.ToUInt64(SHA256.HashData(b.AsSpan(sector * CdToc.SectorBytes, CdToc.SectorBytes)), 0);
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
