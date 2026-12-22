using System.Security.Cryptography;

namespace StormAmpPlayer;

/// <summary>
/// A FLAC encoder for CD audio (16-bit stereo, 44.1 kHz), so a rip needs nothing installed: lossless, every
/// sample comes back as it went in (the self-test decodes it with ffmpeg and compares). It uses FLAC's fixed
/// predictors (orders 0-4) with partitioned Rice coding and the best of the four stereo ways for each block - what
/// the reference encoder's quickest settings do - so files are a few per cent bigger than `flac -8`'s, no more.
/// The stream's MD5 (of the audio) is in its STREAMINFO, as FLAC players and checkers expect.
/// </summary>
public static class Flac
{
    public const int BlockSize = 4096, Rate = 44100, Bps = 16;
    const int MaxPartOrder = 4, MaxRice = 14;

    /// <summary>The audio in <paramref name="pcm"/> (little-endian 16-bit, left then right, as a CD's sectors carry
    /// it) as a FLAC to <paramref name="output"/>, which must be one that can be gone back over (a file).</summary>
    public static void Encode(Stream pcm, long totalSamples, Stream output, CancellationToken ct = default, Action<double>? progress = null)
    {
        var w = new Bits();
        w.Put(0x664C6143, 32);                              // "fLaC"
        w.Put(1, 1); w.Put(0, 7); w.Put(34, 24);            // STREAMINFO, the last block (tags are put in after)
        long infoAt = 8;
        int bs = (int)Math.Min(BlockSize, Math.Max(16, totalSamples));
        w.Put((uint)bs, 16); w.Put((uint)bs, 16);
        w.Put(0, 24); w.Put(0, 24);                         // (frame sizes: filled in at the end)
        w.Put(Rate, 20); w.Put(1, 3); w.Put(Bps - 1, 5);
        w.Put((uint)(totalSamples >> 32), 4); w.Put((uint)totalSamples, 32);
        for (int i = 0; i < 4; i++) w.Put(0, 32);           // (MD5: at the end)
        w.Flush(output);

        using var md5 = IncrementalHash.CreateHash(HashAlgorithmName.MD5);
        var raw = new byte[BlockSize * 4];
        var L = new int[BlockSize]; var R = new int[BlockSize]; var S = new int[BlockSize]; var M = new int[BlockSize];
        long done = 0; uint frame = 0;
        int minFrame = int.MaxValue, maxFrame = 0;
        while (done < totalSamples)
        {
            ct.ThrowIfCancellationRequested();
            int n = (int)Math.Min(BlockSize, totalSamples - done);
            ReadFully(pcm, raw, n * 4);
            md5.AppendData(raw, 0, n * 4);
            for (int i = 0; i < n; i++)
            {
                int l = (short)(raw[i * 4] | raw[i * 4 + 1] << 8), r = (short)(raw[i * 4 + 2] | raw[i * 4 + 3] << 8);
                L[i] = l; R[i] = r; S[i] = l - r; M[i] = (l + r) >> 1;
            }
            int size = Frame(w, frame++, n, L, R, S, M);
            w.Flush(output);
            minFrame = Math.Min(minFrame, size); maxFrame = Math.Max(maxFrame, size);
            done += n;
            progress?.Invoke((double)done / totalSamples);
        }
        // the frame sizes and the MD5, into STREAMINFO
        long end = output.Position;
        output.Position = infoAt + 4;
        var t = new Bits();
        t.Put((uint)(minFrame == int.MaxValue ? 0 : minFrame), 24); t.Put((uint)maxFrame, 24);
        t.Flush(output);
        output.Position = infoAt + 18;
        output.Write(md5.GetHashAndReset());
        output.Position = end;
    }

    static void ReadFully(Stream s, byte[] b, int n)
    {
        int got = 0;
        while (got < n)
        {
            int k = s.Read(b, got, n - got);
            if (k <= 0) throw new EndOfStreamException("The audio ended early");
            got += k;
        }
    }

    // ---- a frame
    static int Frame(Bits w, uint index, int n, int[] L, int[] R, int[] S, int[] M)
    {
        var pl = Plan(L, n, Bps); var pr = Plan(R, n, Bps); var ps = Plan(S, n, Bps + 1); var pm = Plan(M, n, Bps);
        // (independent, left/side, right/side, mid/side: whichever comes out smallest)
        long[] cost = [pl.Bits + pr.Bits, pl.Bits + ps.Bits, ps.Bits + pr.Bits, pm.Bits + ps.Bits];
        int how = Array.IndexOf(cost, cost.Min());
        int start = w.Length;
        w.Put(0x3FFE, 14); w.Put(0, 1); w.Put(0, 1);
        w.Put(n == BlockSize ? 12u : 7u, 4);                // (4096, or the size given below)
        w.Put(9, 4);                                         // 44.1 kHz
        w.Put(how switch { 0 => 1u, 1 => 8u, 2 => 9u, _ => 10u }, 4);
        w.Put(4, 3); w.Put(0, 1);                            // 16 bits a sample
        Utf8(w, index);
        if (n != BlockSize) w.Put((uint)(n - 1), 16);
        w.Put(w.Crc8(start), 8);
        switch (how)
        {
            case 0: Sub(w, L, n, Bps, pl); Sub(w, R, n, Bps, pr); break;
            case 1: Sub(w, L, n, Bps, pl); Sub(w, S, n, Bps + 1, ps); break;
            case 2: Sub(w, S, n, Bps + 1, ps); Sub(w, R, n, Bps, pr); break;
            default: Sub(w, M, n, Bps, pm); Sub(w, S, n, Bps + 1, ps); break;
        }
        w.Align();
        w.Put(w.Crc16(start), 16);
        return w.Length - start;
    }

    static void Utf8(Bits w, uint v)
    {
        if (v < 0x80) { w.Put(v, 8); return; }
        int bytes = v < 0x800 ? 2 : v < 0x10000 ? 3 : v < 0x200000 ? 4 : v < 0x4000000 ? 5 : 6;
        uint lead = (uint)(0xFF00 >> bytes) & 0xFF;
        w.Put(lead | (v >> (6 * (bytes - 1))), 8);
        for (int i = bytes - 2; i >= 0; i--) w.Put(0x80 | ((v >> (6 * i)) & 0x3F), 8);
    }

    // ---- a subframe: constant, verbatim or fixed predictor, whichever is smallest
    sealed record SubPlan(int Kind, int Order, int PartOrder, int[] Rice, long Bits);   // Kind: 0 constant, 1 verbatim, 2 fixed

    static SubPlan Plan(int[] x, int n, int bps)
    {
        bool same = true;
        for (int i = 1; i < n && same; i++) same = x[i] == x[0];
        if (same) return new SubPlan(0, 0, 0, [], 8 + bps);
        var best = new SubPlan(1, 0, 0, [], 8 + (long)n * bps);
        var res = new int[n];
        for (int order = 0; order <= 4 && order < n; order++)
        {
            Residual(x, n, order, res);
            int maxP = 0;
            while (maxP < MaxPartOrder && n % (1 << (maxP + 1)) == 0 && (n >> (maxP + 1)) > order) maxP++;
            // the sum of each finest partition's coded values, added up for the coarser ones
            int parts = 1 << maxP, psize = n >> maxP;
            var sums = new long[parts];
            var counts = new int[parts];
            for (int p = 0; p < parts; p++)
            {
                int from = p == 0 ? order : p * psize, to = (p + 1) * psize;
                long s = 0;
                for (int i = from; i < to; i++) s += Zig(res[i]);
                sums[p] = s; counts[p] = to - from;
            }
            for (int po = maxP; po >= 0; po--)
            {
                int np = 1 << po, group = 1 << (maxP - po);
                long bits = 8 + (long)order * bps + 2 + 4;
                var rice = new int[np];
                for (int p = 0; p < np; p++)
                {
                    long s = 0; int c = 0;
                    for (int g = 0; g < group; g++) { s += sums[p * group + g]; c += counts[p * group + g]; }
                    int bk = 0; long bb = long.MaxValue;
                    for (int k = 0; k <= MaxRice; k++)
                    {
                        long b = (long)c * (k + 1) + (s >> k);
                        if (b < bb) { bb = b; bk = k; }
                    }
                    rice[p] = bk; bits += 4 + bb;
                }
                if (bits < best.Bits) best = new SubPlan(2, order, po, rice, bits);
            }
        }
        return best;
    }

    static void Residual(int[] x, int n, int order, int[] r)
    {
        switch (order)
        {
            case 0: for (int i = 0; i < n; i++) r[i] = x[i]; break;
            case 1: for (int i = 1; i < n; i++) r[i] = x[i] - x[i - 1]; break;
            case 2: for (int i = 2; i < n; i++) r[i] = x[i] - 2 * x[i - 1] + x[i - 2]; break;
            case 3: for (int i = 3; i < n; i++) r[i] = x[i] - 3 * x[i - 1] + 3 * x[i - 2] - x[i - 3]; break;
            default: for (int i = 4; i < n; i++) r[i] = x[i] - 4 * x[i - 1] + 6 * x[i - 2] - 4 * x[i - 3] + x[i - 4]; break;
        }
    }

    static uint Zig(int v) => (uint)((v << 1) ^ (v >> 31));

    static void Sub(Bits w, int[] x, int n, int bps, SubPlan p)
    {
        w.Put(0, 1);
        if (p.Kind == 0) { w.Put(0, 6); w.Put(0, 1); w.PutSigned(x[0], bps); return; }
        if (p.Kind == 1) { w.Put(1, 6); w.Put(0, 1); for (int i = 0; i < n; i++) w.PutSigned(x[i], bps); return; }
        w.Put((uint)(8 | p.Order), 6); w.Put(0, 1);
        for (int i = 0; i < p.Order; i++) w.PutSigned(x[i], bps);
        var res = new int[n];
        Residual(x, n, p.Order, res);
        w.Put(0, 2);                                         // (Rice parameters of 4 bits)
        w.Put((uint)p.PartOrder, 4);
        int np = 1 << p.PartOrder, psize = n >> p.PartOrder;
        for (int part = 0; part < np; part++)
        {
            int k = p.Rice[part];
            w.Put((uint)k, 4);
            int from = part == 0 ? p.Order : part * psize, to = (part + 1) * psize;
            for (int i = from; i < to; i++) w.Rice(Zig(res[i]), k);
        }
    }

    // ---- bits, written high bit first
    sealed class Bits
    {
        byte[] _b = new byte[1 << 16];
        int _len;
        ulong _acc; int _n;
        public int Length => _len;

        void Add(byte v)
        {
            if (_len == _b.Length) Array.Resize(ref _b, _b.Length * 2);
            _b[_len++] = v;
        }
        public void Put(uint v, int bits)
        {
            if (bits == 0) return;
            _acc = (_acc << bits) | (bits == 32 ? v : v & ((1u << bits) - 1));
            _n += bits;
            while (_n >= 8) { _n -= 8; Add((byte)(_acc >> _n)); }
            _acc &= (1UL << _n) - 1;
        }
        public void PutSigned(int v, int bits) => Put((uint)v, bits);
        public void Rice(uint u, int k)
        {
            uint q = u >> k;
            while (q >= 32) { Put(0, 32); q -= 32; }
            Put(1, (int)q + 1);                              // (q zeros, then a one)
            Put(u, k);
        }
        public void Align() { if (_n > 0) Put(0, 8 - _n); }
        public byte Crc8(int from)
        {
            int c = 0;
            for (int i = from; i < _len; i++)
            {
                c ^= _b[i];
                for (int k = 0; k < 8; k++) c = (c & 0x80) != 0 ? ((c << 1) ^ 0x07) & 0xFF : (c << 1) & 0xFF;
            }
            return (byte)c;
        }
        public ushort Crc16(int from)
        {
            int c = 0;
            for (int i = from; i < _len; i++)
            {
                c ^= _b[i] << 8;
                for (int k = 0; k < 8; k++) c = (c & 0x8000) != 0 ? ((c << 1) ^ 0x8005) & 0xFFFF : (c << 1) & 0xFFFF;
            }
            return (ushort)c;
        }
        /// <summary>The whole bytes so far, to the stream (a frame always ends on a whole byte).</summary>
        public void Flush(Stream s)
        {
            s.Write(_b, 0, _len);
            _len = 0;
        }
    }
}
