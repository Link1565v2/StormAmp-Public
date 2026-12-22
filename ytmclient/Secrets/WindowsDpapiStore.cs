using System.Security.Cryptography;
using System.Text;

namespace StormAmp.YtmClient.Secrets;

/// <summary>
/// Windows: the value is encrypted with DPAPI for the current user, so only this Windows account
/// on this PC can read it back, and the encrypted blob is written to a file in the app's own data
/// folder. The same way StormAmp's server keeps its secrets (dpapi.py), and the extra "entropy"
/// ties a blob to this app as well, so another program that gets hold of the file still can't
/// read it.
/// </summary>
public sealed class WindowsDpapiStore(string folder) : ISecretStore
{
    static readonly byte[] Entropy = Encoding.UTF8.GetBytes("StormAmp Player: YouTube Music sign-in");

    public string Describe => "encrypted for your Windows account on this PC (DPAPI)";

    string Path_(string name) => Path.Combine(folder, name + ".dpapi");

    public string? Read(string name)
    {
        var path = Path_(name);
        try
        {
            if (!File.Exists(path)) return null;
            if (!OperatingSystem.IsWindows()) throw new PlatformNotSupportedException();
            return Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(path), Entropy, DataProtectionScope.CurrentUser));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or CryptographicException or PlatformNotSupportedException)
        {
            return null;        // (unreadable is "signed out", which is what it amounts to)
        }
    }

    public void Write(string name, string? value)
    {
        var path = Path_(name);
        Directory.CreateDirectory(folder);
        if (value is null)
        {
            try { File.Delete(path); } catch (IOException) { /* (gone, or held open: nothing to do) */ }
            return;
        }
        if (!OperatingSystem.IsWindows()) throw new PlatformNotSupportedException("DPAPI is Windows only");
        var blob = ProtectedData.Protect(Encoding.UTF8.GetBytes(value), Entropy, DataProtectionScope.CurrentUser);
        var tmp = path + ".tmp";
        File.WriteAllBytes(tmp, blob);
        File.Move(tmp, path, true);
    }
}
