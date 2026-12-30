using System.Runtime.InteropServices;
using StormAmpPlayer;

namespace StormAmp.Helper;

/// <summary>
/// A CD drive on Linux, read through the kernel's own CD-ROM driver (the ioctls in linux/cdrom.h: the table of
/// contents, raw audio sectors, eject), as WinCdReader reads one through Windows' driver. Nothing to install: every
/// Linux with a CD drive has it. The drive's name is the kernel's ("sr0"), always short: CdRip.Parse keeps 3 letters.
///
/// Reading needs the drive opened, which a desktop gives the person at the screen (udev's uaccess, or the cdrom group).
/// </summary>
public sealed unsafe class LinuxCdReader : ICdReader
{
    const int O_RDONLY = 0, O_NONBLOCK = 0x800;     // (the same on x64 and arm64)
    const ulong CDROMREADTOCHDR = 0x5305, CDROMREADTOCENTRY = 0x5306, CDROMEJECT = 0x5309, CDROMREADAUDIO = 0x530e,
        CDROM_LOCKDOOR = 0x5329, CDROM_SELECT_SPEED = 0x5322;
    const byte CDROM_LBA = 0x01, CDROM_LEADOUT = 0xAA;
    const int MaxFrames = 75;                       // (the kernel's most a CDROMREADAUDIO: CD_FRAMES)

    [DllImport("libc", SetLastError = true)] static extern int open([MarshalAs(UnmanagedType.LPStr)] string path, int flags);
    [DllImport("libc", SetLastError = true)] static extern int close(int fd);
    [DllImport("libc", SetLastError = true)] static extern int ioctl(int fd, ulong request, void* arg);
    [DllImport("libc", SetLastError = true)] static extern int ioctl(int fd, ulong request, nint arg);

    // linux/cdrom.h, as laid out on 64-bit Linux
    [StructLayout(LayoutKind.Sequential)] struct TocHeader { public byte First, Last; }
    [StructLayout(LayoutKind.Explicit, Size = 12)]
    struct TocEntry
    {
        [FieldOffset(0)] public byte Track;
        [FieldOffset(1)] public byte AdrCtrl;       // (adr: the low four bits; ctrl: the high four, 4 = data)
        [FieldOffset(2)] public byte Format;
        [FieldOffset(4)] public int Lba;
        [FieldOffset(8)] public byte DataMode;
    }
    [StructLayout(LayoutKind.Explicit, Size = 24)]
    struct ReadAudio
    {
        [FieldOffset(0)] public int Lba;
        [FieldOffset(4)] public byte AddrFormat;
        [FieldOffset(8)] public int Frames;
        [FieldOffset(16)] public byte* Buf;
    }

    readonly int _fd;
    public string Drive { get; }

    /// <summary>The drive by the kernel's name for it ("sr0").</summary>
    /// <summary>The group CD drives belong to: optical on Arch, cdrom on Debian and Ubuntu (and if it can't be told).</summary>
    static string DriveGroup(string drive)
    {
        try
        {
            var names = File.ReadLines("/etc/group").Select(l => l.Split(':')[0]).ToHashSet();
            if (names.Contains("optical")) return "optical";      // (Arch and its kin; Debian and Ubuntu have cdrom)
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        return "cdrom";
    }

    public LinuxCdReader(string drive)
    {
        if (!IsName(drive)) throw new ArgumentException("Not a CD drive's name");
        Drive = drive;
        _fd = open("/dev/" + drive, O_RDONLY | O_NONBLOCK);
        if (_fd < 0)
        {
            int e = Marshal.GetLastPInvokeError();
            if (e is 1 or 13) throw new UnauthorizedAccessException($"StormAmp isn't allowed to read the CD drive (/dev/{drive}). Sign in at this computer itself, or add yourself to the drive's group ({DriveGroup(drive)}) and sign in again.");
            throw new IOException($"Couldn't open /dev/{drive} (error {e})");
        }
    }

    /// <summary>"sr0" to "sr99": nothing else is opened.</summary>
    public static bool IsName(string? d) =>
        d is { Length: >= 3 and <= 4 } && d.StartsWith("sr", StringComparison.Ordinal) && d[2..].All(char.IsAsciiDigit);

    /// <summary>The CD drives on this computer, by the kernel's name ("sr0"), from /sys/block.</summary>
    public static string[] Drives()
    {
        try
        {
            return [.. Directory.GetDirectories("/sys/block", "sr*").Select(Path.GetFileName).OfType<string>()
                .Where(n => IsName(n) && n.Length == 3).Order(StringComparer.Ordinal)];
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return []; }
    }

    public CdToc ReadToc()
    {
        TocHeader h;
        if (ioctl(_fd, CDROMREADTOCHDR, &h) < 0) throw new IOException("No disc in the drive, or it can't be read");
        int first = h.First, last = h.Last;
        if (first < 1 || last < first || last > 99) throw new IOException("That disc has no tracks");
        var starts = new List<(int, bool)>();
        int lead = 0;
        for (int n = first; n <= last + 1; n++)
        {
            var e = new TocEntry { Track = n > last ? CDROM_LEADOUT : (byte)n, Format = CDROM_LBA };
            if (ioctl(_fd, CDROMREADTOCENTRY, &e) < 0) throw new IOException("The disc's table of contents couldn't be read");
            if (n > last) lead = e.Lba;
            else starts.Add((e.Lba, ((e.AdrCtrl >> 4) & 0x04) == 0));
        }
        return CdToc.Of(first, last, starts, lead);
    }

    public void Read(int lba, int count, byte[] buf)
    {
        if (count * CdToc.SectorBytes > buf.Length) throw new ArgumentException("The buffer's too small");
        fixed (byte* p = buf)
        {
            for (int done = 0; done < count;)
            {
                int n = Math.Min(MaxFrames, count - done);
                var r = new ReadAudio { Lba = lba + done, AddrFormat = CDROM_LBA, Frames = n, Buf = p + done * CdToc.SectorBytes };
                if (ioctl(_fd, CDROMREADAUDIO, &r) < 0)
                    throw new IOException($"The drive couldn't read sectors {lba + done}-{lba + done + n - 1}");
                done += n;
            }
        }
    }

    public void Eject()
    {
        ioctl(_fd, CDROM_LOCKDOOR, 0);              // (a door locked by something else, unlocked first)
        ioctl(_fd, CDROMEJECT, 0);
    }

    public void Speed(int times) => ioctl(_fd, CDROM_SELECT_SPEED, (nint)Math.Max(0, times));     // (0: as fast as it goes)

    string? _model;
    /// <summary>The maker and model, as the kernel has them in /sys ("ASUS DRW-24F1MT"); "" if it doesn't say.</summary>
    public string Model => _model ??= ReadModel();
    string ReadModel()
    {
        string Of(string f)
        {
            try { return File.ReadAllText($"/sys/block/{Drive}/device/{f}").Trim(); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return ""; }
        }
        return string.Join(" ", new[] { Of("vendor"), Of("model") }.Where(s => s.Length > 0));
    }

    public void Dispose() => close(_fd);
}
