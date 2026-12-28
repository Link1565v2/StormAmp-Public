using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace StormAmpPlayer;

/// <summary>
/// What the page can ask of the app: window.StormAmpPC (put there for the StormAmp server's pages only, by the
/// script in MainForm.Inject). The same names and answers as the Android app's bridge (window.StormAmpApp)
/// where they do the same thing, so offline.js and local.js work with either: downloads (saveTrack…), Music on
/// this PC (localCall…). Each call comes on the window's thread; the slow ones answer later, by
/// ppeLocalDone / ppePcDone, so the page isn't held up.
/// </summary>
[ComVisible(true)]
[ClassInterface(ClassInterfaceType.AutoDual)]
public class Bridge
{
    readonly MainForm _f;
    public Bridge(MainForm f) { _f = f; }
    Downloads D => _f.Downloads;
    PcMusic M => _f.Music;

    public string version() => Application.ProductVersion.Split('+')[0];
    public bool kbps() => true;

    // ---- downloads (offline.js)
    public void saveTrack(string rk, string quality) => D.Save(rk, quality);
    public void saveTracks(string json, string quality) => D.SaveAll(json, quality);
    public string saveStatus(string rk) => D.Status(rk);
    public string saveStatuses(string json) => D.Statuses(json);
    public void cancelSave(string rk) => D.Cancel(rk);
    public void cancelSaves(string json) => D.CancelMany(json);
    public bool downloadsAway() => D.WaitingForServer;
    public void deleteTrack(string rk) => D.Delete(rk);
    public string savedTracks() => D.Saved();
    public string savedSizes() => D.SavedSizes();
    public double freeSpace() => D.Free();
    public void setDownloadLists(string json) { /* (Android Auto's: nothing here uses them) */ }

    // ---- Music on this PC (local.js)
    public bool localMusic() => true;
    public bool localGranted() => M.Granted;
    public bool localSearch() => _f.Set.LocalSearch;
    public void setLocalSearch(bool on) { _f.Set.LocalSearch = on; _f.Set.Save(); }
    public void localCall(int id, string fn, string arg) => M.Call(fn, arg, json => _f.Tell("ppeLocalDone", id, json));
    /// <summary>A music folder chosen (Windows' folder picker), answered {ok, name} or {cancelled}.</summary>
    public void localPickFolder(int id) => _f.Later(() => _f.Tell("ppeLocalDone", id, _f.PickMusicFolder()));
    /// <summary>On a PC "allowing" is choosing a folder: {granted}.</summary>
    public void localAsk(int id) => _f.Later(() =>
    {
        if (!M.Granted) _f.PickMusicFolder();
        _f.Tell("ppeLocalDone", id, new JsonObject { ["granted"] = M.Granted }.ToJsonString());
    });
    public void localAppSettings() { }
    public string localArt(string id, int size) => M.ArtUrl(id, size);

    // ---- the app's own settings (Settings › App)
    public string pcSettings() => new JsonObject
    {
        ["server"] = _f.Set.Server, ["homeServer"] = _f.Home.Address, ["atHome"] = _f.Home.AtHome, ["downloadFolder"] = D.Where, ["defaultFolder"] = Settings.DefaultDownloads,
        ["closeToTray"] = _f.Set.CloseToTray, ["musicFolders"] = M.FoldersJson(), ["version"] = version(),
    }.ToJsonString();
    public void setCloseToTray(bool on) { _f.Set.CloseToTray = on; _f.Set.Save(); }

    // ---- Show On Discord (Settings › App; Discord.cs)
    /// <summary>This app can post to Discord, so the page can offer the row. Only this app says true.</summary>
    public bool discord() => true;
    /// <summary>Show On Discord is turned on (audit 4 Dec). discord() only says the app can, and the page took that
    /// for "on", so it asked the server for a cover address for every song with it off. Kept apart from discord(),
    /// which Settings uses to decide whether to show the row at all: that has to stay true while it's off.</summary>
    public bool discordOn() => _f.Set.Discord;
    /// <summary>{on, hasApp, appId, state: off|waiting|on|error, problem}.</summary>
    public string discordStatus() => _f.Discord.StatusJson();
    /// <summary>Turned on or off, and the Application ID when one is given (null leaves it as it is).</summary>
    public void setDiscord(bool on, string? appId) => _f.Discord.Set(on, appId);
    /// <summary>What is playing, from the page (player.js): {title, artist, album, durMs, posMs, playing, art},
    /// or nothing at all to take the status off. Only ever passed on when Show On Discord is on.</summary>
    public void discordNowPlaying(string json)
    {
        if (!_f.Set.Discord) return;
        Discord.Song? s = null;
        try
        {
            if (JsonNode.Parse(json ?? "null") is JsonObject o && (o["title"]?.GetValue<string>() ?? "").Trim().Length > 0)
                s = new Discord.Song(
                    o["title"]!.GetValue<string>(),
                    o["artist"]?.GetValue<string>() ?? "",
                    o["album"]?.GetValue<string>() ?? "",
                    (long)(o["durMs"]?.GetValue<double>() ?? 0),
                    (long)(o["posMs"]?.GetValue<double>() ?? 0),
                    o["playing"]?.GetValue<bool>() ?? false,
                    Art(o["art"]?.GetValue<string>()));
        }
        catch (Exception) { return; }   // (nonsense from the page changes nothing)
        _f.Discord.Now(s);
    }

    /// <summary>A cover address from the page. Either a public https one (a service's own), or a
    /// "/nowart/..." path, which is this server's own cover for that one song, signed by it and
    /// reachable without signing in (app.py _now_cover) - Discord fetches the picture itself, so it
    /// has to be. The server's address is put in front here, not by the page, so the public one is
    /// used even while the music is coming from home. Anything else of the server's is dropped.</summary>
    string? Art(string? u)
    {
        if (string.IsNullOrWhiteSpace(u) || u.Length > 512) return null;
        if (u.StartsWith("/nowart/", StringComparison.Ordinal))
        {
            var home = (_f.Set.Server ?? "").TrimEnd('/');
            if (!home.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) return null;
            u = home + u;
        }
        return Uri.TryCreate(u, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps ? u : null;
    }
    public bool startWithWindows() { try { return MainForm.StartsWithWindows(); } catch { return false; } }
    public bool setStartWithWindows(bool on) { try { MainForm.SetStartWithWindows(on); return true; } catch { return false; } }

    // ---- full screen (FullScreen.cs) and the screen kept on
    /// <summary>The whole app is in full screen (F11, or the page's button). It's told of changes by ppeFull(on).</summary>
    public bool fullScreen() => _f.Full.App;
    public void setFullScreen(bool on) => _f.Later(() => _f.Full.Set(on));
    /// <summary>There's something to watch (player.js screenAwake), as the Android app's tvAwake.</summary>
    public void screenAwake(bool on) => _f.Later(() => _f.Awake.Ask(on));

    // ---- notifications (Settings › Notifications: as Android's notifyPrefs / setNotify)
    public string notifyPrefs() => _f.Notify.PrefsJson();
    public void setNotify(string kind, bool on) => _f.Notify.Set(kind, on);

    // ---- YouTube Music uploads from this computer (the YouTube Music page; answers by ppeYtm)
    /// <summary>This app can upload for you, so the page can offer it. Only this app says true:
    /// the page shows the choice nowhere else, because nowhere else does it work.</summary>
    public bool ytmUploads() => true;
    /// <summary>{signedIn, account, kept, browser, running, note, error, run}.</summary>
    public string ytmStatus() => _f.Ytm.Json();
    /// <summary>Opens your own browser at Google's sign-in page. Sign in there, then close it.</summary>
    public void ytmSignIn() => _f.Ytm.SignIn();
    /// <summary>Forget the sign-in kept on this computer.</summary>
    public void ytmSignOut() => _f.Ytm.SignOut();
    /// <summary>Upload everything StormAmp is waiting for, from here.</summary>
    public void ytmUpload() => _f.Ytm.Upload();
    /// <summary>Move the sign-in kept here to StormAmp (Kept by StormAmp): handed over, then
    /// forgotten here. How it went is ytmStatus()'s "move".</summary>
    public void ytmMoveToServer() => _f.Ytm.MoveToServer();
    /// <summary>Kept by StormAmp, signed in here: your own browser signs in, and the session goes
    /// straight to StormAmp (nothing kept here). How it went is ytmStatus()'s "move".</summary>
    public void ytmSignInForServer() => _f.Ytm.SignInForServer();
    /// <summary>Upload only these songs (a JSON list of ratingKeys) of those waiting: a song's
    /// Upload My File. Refused while uploads are going, rather than stopping them.</summary>
    public void ytmUploadSongs(string json)
    {
        if (_f.Ytm.Running) throw new InvalidOperationException("Uploads are going already: it's sent with them if it's waiting.");
        var rks = System.Text.Json.JsonSerializer.Deserialize<string[]>(json ?? "[]") ?? [];
        string[] only = [.. rks.Where(r => r.Length is > 0 and < 20 && r.All(char.IsAsciiDigit))];
        if (only.Length == 0) throw new ArgumentException("No song to upload");   // (never "all of them")
        _f.Ytm.Upload(only);
    }
    public void ytmCancel() => _f.Ytm.Cancel();

    // ---- the Samsung TV app, signed and installed from here (tvsign/; the same calls in the Linux app's bridge.js)
    /// <summary>This app can sign and install the Samsung TV app with the person's own certificates.</summary>
    public bool tvSign() => true;
    /// <summary>How things stand (samsungtv.py's info(), "where": "app"), as last known: at once, never a secret.</summary>
    public string tvState() => _f.TvApps.Last();
    /// <summary>One of the page's actions (update, check, find, tizen, certs, profile, addtv…), off the window's thread:
    /// answered by ppeTvDone(id, the new state or {"error"}); how a long one goes comes by ppeTv.</summary>
    public void tvCall(int id, string action, string json) => Task.Run(() =>
    {
        string r;
        try { r = _f.TvApps.Call(action, json); }
        catch (Exception e) { r = new JsonObject { ["error"] = e.Message }.ToJsonString(); }
        _f.Tell("ppeTvDone", id, r);
    });

    // ---- Rip CD (CdRip.cs; the page's rip.js): only this app can read a CD, so only it says true. Whether this person
    // may rip at all, and to where, is the server's (S.can.rip, ripLibrary, ripFolder; ripcd.py checks again)
    public bool rip() => true;
    /// <summary>The CD drives and the disc in each (CdRip.Scan), answered by ppePcDone: reading a disc takes a moment.</summary>
    public void ripScan(int id) => Task.Run(() =>
    {
        string json;
        try
        {
            var found = CdRip.Scan(WinCdReader.Drives(), d => new WinCdReader(d), MainForm.RipDiscs);
            foreach (var d in found)
                if (d?["model"]?.GetValue<string>() is { Length: > 0 } m && _f.Set.RipOffsets.TryGetValue(m, out int off)) d["offset"] = off;
            json = found.ToJsonString();
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { json = new JsonObject { ["error"] = e.Message }.ToJsonString(); }
        _f.Tell("ppePcDone", id, json);
    });
    /// <summary>A rip begun (CdRip.Parse's JSON): "" or why not. How it goes: ripStatus(), and ppeRip(status) as it changes.</summary>
    public string ripStart(string json)
    {
        try
        {
            var job = CdRip.Parse(json, _f.Set.Rips);
            var why = _f.Rip.Start(job);
            if (why == "" && job.Model.Length > 0) ripSetOffset(job.Model, job.Offset);   // (kept for this drive)
            return why;
        }
        catch (Exception e) when (e is ArgumentException or JsonException or InvalidOperationException) { return e.Message; }
    }
    public string ripStatus() => _f.Rip.StatusJson();
    /// <summary>A drive's read offset kept (by its maker and model), for the next disc in it.</summary>
    public void ripSetOffset(string model, int offset)
    {
        if (string.IsNullOrWhiteSpace(model) || model.Length > 80 || Math.Abs(offset) > CdRip.MaxOffset) return;
        if (_f.Set.RipOffsets.TryGetValue(model, out int had) && had == offset) return;
        _f.Set.RipOffsets[model] = offset;
        _f.Set.Save();
    }
    public void ripCancel() => _f.Rip.Cancel();
    /// <summary>(28 Dec) The track being read left out, by its number: a late press never skips the next one.</summary>
    public void ripSkip(int track) => _f.Rip.Skip(track);
    /// <summary>The rip just done, its doubtful tracks read again thoroughly: "" or why not.</summary>
    public string ripAgain() => _f.Rip.Again();
    /// <summary>How the last rips went (CdRip.Reports), and one of them whole.</summary>
    public string ripReports() => CdRip.Reports(MainForm.RipReports);
    public string ripReport(string id) => CdRip.ReportOf(MainForm.RipReports, id ?? "");
    /// <summary>The disc out (not while it's being ripped).</summary>
    public void ripEject(string drive)
    {
        if (_f.Rip.Running) return;
        Task.Run(() => { try { using var cd = new WinCdReader(drive); cd.Eject(); } catch (Exception e) when (e is IOException or ArgumentException) { } });
    }
    /// <summary>(28 Dec) A few seconds of a track, to be named by its sound (CdRip.Clip), answered by ppePcDone: {audio} or {error}.</summary>
    public void ripClip(int id, string drive, int track, int percent, string disc) =>
        Task.Run(() => _f.Tell("ppePcDone", id, _f.Rip.Clip(drive ?? "", track, percent, disc ?? "").ToJsonString()));
    /// <summary>{folder, isDefault}: where Rip To Folder puts things.</summary>
    public string ripFolder() => new JsonObject { ["folder"] = _f.Set.Rips, ["isDefault"] = string.IsNullOrWhiteSpace(_f.Set.RipFolder) }.ToJsonString();
    /// <summary>Another folder for Rip To Folder (Windows' folder picker): {ok, folder} or {cancelled}.</summary>
    public void ripPickFolder(int id) => _f.Later(() => _f.Tell("ppePcDone", id, _f.PickRipFolder()));
    /// <summary>The last rip's folder (or the rip folder), in File Explorer: never a folder the page names.</summary>
    public void ripOpenFolder() => _f.Later(() =>
    {
        var f = (JsonNode.Parse(_f.Rip.StatusJson())?["folder"]?.GetValue<string>()) is { Length: > 0 } d && Directory.Exists(d) ? d : _f.Set.Rips;
        Directory.CreateDirectory(f);
        MainForm.OpenOutside(f);
    });

    // ---- updating (Settings' App version, and the page's asking: answers by ppeUpdate, as Android's)
    // ---- Thunderstorm's From My PC pictures (StormPics.cs, 26 Dec 2026): the linked folder, read by stormpics.js
    public string stormFolder() => _f.Storm.List();
    public void stormPickFolder(int id) => _f.Later(() => _f.Tell("ppeStormDone", id, _f.Storm.Pick()));
    public void stormUnlink() => _f.Storm.Unlink();
    public bool stormSavePoints(string name, string json) => _f.Storm.SavePoints(name, json);
    public string stormHostName() => Environment.MachineName;

    public string appUpdate() => _f.Updates.Info();
    public void checkUpdate() => _f.Updates.Check(force: true);
    public void updateAskDone() => _f.Updates.Asked = false;
    public void downloadUpdate() => _f.Updates.Download();
    public void installUpdate() => _f.Later(_f.InstallUpdate);
    /// <summary>Another download folder: {ok, path, moved} or {cancelled} or {error}.</summary>
    public void chooseDownloadFolder(int id) => _f.Later(() => _f.Tell("ppePcDone", id, _f.ChooseDownloadFolder()));
    public void openDownloadFolder() => _f.Later(() => MainForm.OpenOutside(D.Where));
    public void changeServer() => _f.Later(_f.AskServer);
    public void quit() => _f.Later(_f.Quit);
}
