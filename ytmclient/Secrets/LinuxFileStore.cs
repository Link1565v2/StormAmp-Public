namespace StormAmp.YtmClient.Secrets;

/// <summary>
/// Linux (and anything else that isn't Windows): a file only this user can read, 0600, under
/// $XDG_DATA_HOME/stormamp (~/.local/share/stormamp if that isn't set).
///
/// Be clear about what this is and isn't. The file is not encrypted: it's kept out of other
/// users' reach by its permissions, which is how ssh keys and most desktop credentials sit on a
/// Linux box, and no better. Anything running as this user can read it. The stronger thing to do
/// is the desktop keyring (libsecret / Secret Service, where the value is locked with the login
/// session), and that is the intended next store: it goes beside this one as another
/// ISecretStore and nothing above here changes. It isn't written yet, which is why this one
/// says plainly what it does, so a person on Linux can judge it for themselves.
/// </summary>
public sealed class LinuxFileStore : ISecretStore
{
    readonly string _folder;

    /// <summary><paramref name="fallback"/> is used only if there's no home folder to speak of.</summary>
    public LinuxFileStore(string fallback)
    {
        var data = Environment.GetEnvironmentVariable("XDG_DATA_HOME");
        if (string.IsNullOrWhiteSpace(data))
        {
            var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            data = string.IsNullOrWhiteSpace(home) ? null : Path.Combine(home, ".local", "share");
        }
        _folder = data is null ? fallback : Path.Combine(data, "stormamp");
    }

    public string Describe => "in a file only your user account can read (not encrypted)";

    string Path_(string name) => Path.Combine(_folder, name);

    public string? Read(string name)
    {
        try { return File.Exists(Path_(name)) ? File.ReadAllText(Path_(name)) : null; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return null; }
    }

    public void Write(string name, string? value)
    {
        var path = Path_(name);
        if (value is null)
        {
            try { File.Delete(path); } catch (IOException) { /* (gone already) */ }
            return;
        }
        Directory.CreateDirectory(_folder);
        if (!OperatingSystem.IsWindows())
        {
            // owner only, before anything is written into it
            File.SetUnixFileMode(_folder, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
            using (File.Open(path, FileMode.Create, FileAccess.Write)) { }
            File.SetUnixFileMode(path, UnixFileMode.UserRead | UnixFileMode.UserWrite);
        }
        File.WriteAllText(path, value);
    }
}
