namespace StormAmp.YtmClient.Secrets;

/// <summary>
/// Where the YouTube sign-in is kept on this computer. This is the one piece that has to be
/// written per operating system - everything else in ytmclient is the same everywhere - so it's
/// behind this one small interface and nothing above it knows which store it got.
///
/// What a store must promise: only this person's account on this computer can read back what it
/// wrote, and the value never lands anywhere another account could read it. A YouTube session is
/// as good as the Google account itself.
/// </summary>
public interface ISecretStore
{
    /// <summary>What was kept under this name, or null if nothing was (or it can't be read back
    /// any more - a Windows account's keys are gone once its password is reset by an
    /// administrator, say; that reads as "signed out", which is the truth).</summary>
    string? Read(string name);

    /// <summary>Keep a value under this name; null forgets it.</summary>
    void Write(string name, string? value);

    /// <summary>What this store is, in words, for the page to show ("Windows, to this account
    /// only"). Honest about how well it's kept.</summary>
    string Describe { get; }
}

/// <summary>Picks the store for the computer this is running on.</summary>
public static class SecretStore
{
    /// <summary>The store for this operating system. <paramref name="folder"/> is where a store
    /// that needs files of its own may put them (the front end's own data folder).</summary>
    public static ISecretStore ForThisComputer(string folder) =>
        OperatingSystem.IsWindows() ? new WindowsDpapiStore(folder) : new LinuxFileStore(folder);
}
