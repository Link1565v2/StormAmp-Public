// The updater checks the release itself (audit 2026-11-27): before, the installer it ran and that installer's hash
// both came from updates\apply.json, a file in the data folder, so whoever could write there could have their own
// program run as the server's account. Now apply.json also carries the release's signed list (stormamp-release.json)
// and its signature, as updates.py fetched them; the signature is checked here with StormAmp's public key, built into
// this program, and the installer must be the one that list names (its SHA-256), a newer version than the one
// installed. (The same key and the same check as updates.py's verify: both are tested by tests\check_tray_release.py.)
//
// .NET Framework has no Ed25519, so it's here: RFC 8032's verification, with System.Numerics.BigInteger. Slow next to
// a library (a few milliseconds), and only ever run once an update.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Numerics;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

static class Ed25519
{
    static readonly BigInteger P = BigInteger.Pow(2, 255) - 19;
    static readonly BigInteger L = BigInteger.Pow(2, 252) + BigInteger.Parse("27742317777372353535851937790883648493");
    static readonly BigInteger D, SqrtM1;
    static readonly BigInteger[] G;

    static Ed25519()
    {
        D = Mod(-121665 * Inv(121666));
        SqrtM1 = BigInteger.ModPow(2, (P - 1) / 4, P);
        BigInteger gy = Mod(4 * Inv(5));
        BigInteger? gx = RecoverX(gy, 0);
        G = new[] { gx.Value, gy, BigInteger.One, Mod(gx.Value * gy) };
    }

    static BigInteger Mod(BigInteger a) { BigInteger r = a % P; return r.Sign < 0 ? r + P : r; }
    static BigInteger Inv(BigInteger a) { return BigInteger.ModPow(Mod(a), P - 2, P); }
    static BigInteger Le(byte[] b, int at, int n)
    {
        var x = new byte[n + 1];                    // (a 0 on the end: never read as negative)
        Array.Copy(b, at, x, 0, n);
        return new BigInteger(x);
    }

    // points in extended coordinates (X, Y, Z, T), RFC 8032 5.1.4
    static BigInteger[] Add(BigInteger[] p, BigInteger[] q)
    {
        BigInteger a = Mod((p[1] - p[0]) * (q[1] - q[0])), b = Mod((p[1] + p[0]) * (q[1] + q[0]));
        BigInteger c = Mod(2 * p[3] * q[3] * D), d = Mod(2 * p[2] * q[2]);
        BigInteger e = b - a, f = d - c, g = d + c, h = b + a;
        return new[] { Mod(e * f), Mod(g * h), Mod(f * g), Mod(e * h) };
    }

    static BigInteger[] Mul(BigInteger s, BigInteger[] p)
    {
        var q = new[] { BigInteger.Zero, BigInteger.One, BigInteger.One, BigInteger.Zero };
        while (s.Sign > 0)
        {
            if (!s.IsEven) q = Add(q, p);
            p = Add(p, p);
            s >>= 1;
        }
        return q;
    }

    static bool Same(BigInteger[] p, BigInteger[] q)
    {
        return Mod(p[0] * q[2] - q[0] * p[2]).IsZero && Mod(p[1] * q[2] - q[1] * p[2]).IsZero;
    }

    static BigInteger? RecoverX(BigInteger y, int sign)
    {
        if (y >= P) return null;
        BigInteger x2 = Mod((y * y - 1) * Inv(D * y * y + 1));
        if (x2.IsZero) return sign == 1 ? (BigInteger?)null : BigInteger.Zero;
        BigInteger x = BigInteger.ModPow(x2, (P + 3) / 8, P);
        if (!Mod(x * x - x2).IsZero) x = Mod(x * SqrtM1);
        if (!Mod(x * x - x2).IsZero) return null;
        if ((int)(x & 1) != sign) x = P - x;
        return x;
    }

    static BigInteger[] Decompress(byte[] b, int at)
    {
        var y = new byte[32];
        Array.Copy(b, at, y, 0, 32);
        int sign = y[31] >> 7;
        y[31] &= 0x7f;
        BigInteger yy = Le(y, 0, 32);
        BigInteger? x = RecoverX(yy, sign);
        return x == null ? null : new[] { x.Value, yy, BigInteger.One, Mod(x.Value * yy) };
    }

    /// <summary>Is <paramref name="sig"/> (64 bytes) <paramref name="msg"/> signed with the key <paramref name="pub"/> (32 bytes)?</summary>
    public static bool Verify(byte[] pub, byte[] msg, byte[] sig)
    {
        if (pub == null || sig == null || msg == null || pub.Length != 32 || sig.Length != 64) return false;
        BigInteger[] a = Decompress(pub, 0), r = Decompress(sig, 0);
        if (a == null || r == null) return false;
        BigInteger s = Le(sig, 32, 32);
        if (s >= L) return false;
        byte[] hash;
        using (var sha = SHA512.Create()) hash = sha.ComputeHash(sig.Take(32).Concat(pub).Concat(msg).ToArray());
        BigInteger h = Le(hash, 0, 64) % L;
        return Same(Mul(s, G), Add(r, Mul(h, a)));
    }
}

static class Release
{
    /// <summary>StormAmp's public key: the same as updates.py's PUBLIC_KEY (tests\check_tray_release.py checks they agree).</summary>
    public const string PublicKey = "UAIe4P0CE0sQY6+/Yv86X87ZzhCmyQaEHBpi3E8HiZE=";

    static string S(Dictionary<string, object> d, string k)
    {
        object v;
        return d != null && d.TryGetValue(k, out v) && v != null ? v.ToString() : "";
    }

    static int[] Version(string v)
    {
        v = (v ?? "").Trim().TrimStart('v');
        if (v.Length == 0) return null;
        var parts = v.Split('.');
        var n = new int[parts.Length];
        for (int i = 0; i < parts.Length; i++) if (!int.TryParse(parts[i], out n[i]) || n[i] < 0) return null;
        return n;
    }

    static int Compare(int[] a, int[] b)
    {
        for (int i = 0; i < Math.Max(a.Length, b.Length); i++)
        {
            int x = i < a.Length ? a[i] : 0, y = i < b.Length ? b[i] : 0;
            if (x != y) return x < y ? -1 : 1;
        }
        return 0;
    }

    /// <summary>May this install go ahead? null: yes. Else why not, in words. <paramref name="installerSha256"/> is
    /// the installer's own (lower-case hex), <paramref name="installed"/> the program folder's VERSION ("" if none).</summary>
    public static string Refused(Dictionary<string, object> job, string installerSha256, string installed, string keyB64)
    {
        byte[] man, sig, key;
        try
        {
            man = Convert.FromBase64String(S(job, "manifest"));
            sig = Convert.FromBase64String(S(job, "signature").Trim());
            key = Convert.FromBase64String(keyB64);
        }
        catch (FormatException) { return "The update came without its release's signed list"; }
        if (man.Length == 0) return "The update came without its release's signed list";
        if (!Ed25519.Verify(key, man, sig)) return "The update isn't signed with StormAmp's key";
        Dictionary<string, object> m;
        try { m = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(Encoding.UTF8.GetString(man)); }
        catch (Exception) { return "The release's signed list isn't readable"; }
        string v = S(m, "version");
        if (v.Length == 0 || v != S(job, "version")) return "The update isn't the version its release signed";
        if (S(m, "sha256").ToLowerInvariant() != (installerSha256 ?? "").ToLowerInvariant()) return "The installer isn't the one its release signed";
        int[] want = Version(v), have = Version(installed);
        if (want == null) return "The release's version isn't one";
        if (have != null && Compare(want, have) <= 0) return "The update isn't newer than the version installed";
        return null;
    }
}

/// <summary>The installer, held open from before it's checked until it has run (review 2026-11-27). It was hashed by
/// its path, the program folder was copied (a minute or more), and then the path was opened again to run it: whoever
/// could write in updates\ could change the file in between. Opened once here, shared for reading only - so nothing
/// can write to it, delete it or put another in its place while this is open - and hashed through that same handle.</summary>
sealed class HeldFile : IDisposable
{
    readonly FileStream f;
    /// <summary>Its SHA-256, lower-case hex.</summary>
    public readonly string Sha256;

    public HeldFile(string path)
    {
        f = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read);
        try { using (var s = SHA256.Create()) Sha256 = Kept.Hex(s.ComputeHash(f)); }
        catch (Exception) { f.Dispose(); throw; }
    }

    public void Dispose() { f.Dispose(); }
}

/// <summary>The copy of the program folder kept before an update (updates\previous, in the data folder), which Roll
/// Back puts back over the program folder. A list of what went into it - each file's SHA-256 - is left in the PROGRAM
/// folder, and Roll Back only goes ahead if the copy still matches it (review 2026-11-27): else whoever could write
/// in the data folder could have their own files put where the server runs from.</summary>
static class Kept
{
    public const string ListName = "previous-files.sha256";

    public static string Hex(byte[] b) { return BitConverter.ToString(b).Replace("-", "").ToLowerInvariant(); }

    // (each file under the folder, by its path from there; not Python's caches or the list itself, which the copy
    // leaves out too: Updater.Robocopy)
    static Dictionary<string, string> Hashes(string folder)
    {
        var d = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        string root = folder.TrimEnd('\\') + "\\";
        using (var sha = SHA256.Create())
            foreach (string f in Directory.EnumerateFiles(root, "*", SearchOption.AllDirectories))
            {
                string rel = f.Substring(root.Length);
                if (("\\" + rel).IndexOf("\\__pycache__\\", StringComparison.OrdinalIgnoreCase) >= 0) continue;
                if (Path.GetFileName(rel).Equals(ListName, StringComparison.OrdinalIgnoreCase)) continue;
                using (var s = new FileStream(f, FileMode.Open, FileAccess.Read, FileShare.Read)) d[rel] = Hex(sha.ComputeHash(s));
            }
        return d;
    }

    /// <summary>Write the list of <paramref name="folder"/>'s files to <paramref name="list"/>.</summary>
    public static void Write(string folder, string list)
    {
        File.WriteAllLines(list, Hashes(folder).Select(kv => kv.Value + " " + kv.Key).ToArray(), Encoding.UTF8);
    }

    /// <summary>Is <paramref name="folder"/> still what <paramref name="list"/> says? null: yes. Else what isn't, in words.</summary>
    public static string Differs(string folder, string list)
    {
        if (!File.Exists(list)) return "there's no list of what was kept: it was kept before copies were checked";
        var want = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (string line in File.ReadAllLines(list, Encoding.UTF8))
            if (line.Length > 65 && line[64] == ' ') want[line.Substring(65)] = line.Substring(0, 64);
        if (want.Count == 0) return "the list of what was kept is empty";
        var have = Hashes(folder);
        foreach (var kv in have)
        {
            string h;
            if (!want.TryGetValue(kv.Key, out h)) return kv.Key + " wasn't in it when it was kept";
            if (h != kv.Value) return kv.Key + " has changed since it was kept";
        }
        foreach (string k in want.Keys) if (!have.ContainsKey(k)) return k + " is missing from it";
        return null;
    }
}
