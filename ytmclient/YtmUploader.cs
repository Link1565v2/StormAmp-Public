using System.Text.Json.Nodes;
using StormAmp.YtmClient.Secrets;

namespace StormAmp.YtmClient;

/// <summary>How things stand, for a front end to show.</summary>
/// <param name="SignedIn">Is there a sign-in here?</param>
/// <param name="Account">Whose, if YouTube said (may be empty even when signed in).</param>
/// <param name="Kept">Where the sign-in is kept, in words.</param>
/// <param name="Browser">The browser a sign-in would use, or null if none can be.</param>
/// <param name="Running">Is a run of uploads going now?</param>
public sealed record UploadStatus(bool SignedIn, string Account, string Kept, string? Browser, bool Running,
                                  string? Error, UploadRun? Run);

/// <summary>What a run of uploads is doing, for a front end to show. Shaped like the server's own
/// upload job (musicservices.YTMusicService.upload_job) so a page can show either the same way.</summary>
/// <param name="Total">Songs in this run.</param>
/// <param name="Done">Songs sent so far.</param>
/// <param name="Found">Songs YouTube Music has processed and StormAmp has paired up.</param>
/// <param name="Waiting">Songs sent that YouTube Music hadn't finished with when the run gave up
/// waiting. They aren't lost: Look again on the song later finds them.</param>
/// <param name="Step">What it's doing now.</param>
/// <param name="Title">The song it's on.</param>
public sealed record UploadRun(int Total, int Done, int Found, int Waiting, string Step, string Title,
                               List<string> Errors);

/// <summary>
/// YouTube Music uploads that happen on the person's own computer.
///
/// The point of it: Google only takes uploads from a signed-in YouTube web session, and a server
/// that uploads for you must hold your sign-in while it does. This way it never has it. The
/// sign-in is made in a browser here, kept here, and used from here; StormAmp's server is asked
/// what to upload, handed nothing, and told afterwards which upload is which song.
///
/// What it costs the person: uploads happen while this app is running, not nightly on the server.
/// That is the trade.
///
/// No UI, no Windows: a front end drives this and shows what it reports.
/// </summary>
public sealed class YtmUploader
{
    /// <summary>What the sign-in is kept under in the secret store.</summary>
    public const string SecretName = "ytm-session";

    /// <summary>How long a sign-in is used before it's renewed. Google rotates its cookies as a
    /// session is used; left alone a kept copy lapsed in 2 to 4 hours, so it's renewed before
    /// each run and hourly while the app is open.</summary>
    public static readonly TimeSpan RenewEvery = TimeSpan.FromHours(1);

    // How long a sent song is watched for while YouTube Music processes it, and how often it's
    // looked for: the same as the server's (UPLOAD_WAIT, UPLOAD_CHECK). Settable only so the
    // checks in selftest/ don't have to sit through real minutes; nothing else changes them.
    public static TimeSpan Patience { get; set; } = TimeSpan.FromMinutes(20);
    public static TimeSpan LookEvery { get; set; } = TimeSpan.FromSeconds(20);
    /// <summary>A search costs YouTube Music a request a song, so each song is searched for at
    /// most this often; the uploads list (one request for all of them) is read every look.</summary>
    public static TimeSpan SearchEvery { get; set; } = TimeSpan.FromMinutes(2);
    /// <summary>How often StormAmp is told how a run is going (for its Activity), at most.</summary>
    public static TimeSpan ReportEvery { get; set; } = TimeSpan.FromSeconds(2);

    readonly string _folder;
    readonly ISecretStore _store;
    readonly StormAmpServer _server;
    readonly HttpClient _http = new(new SocketsHttpHandler { UseCookies = false, ConnectTimeout = TimeSpan.FromSeconds(15) })
        { Timeout = TimeSpan.FromMinutes(30) };
    readonly SemaphoreSlim _one = new(1, 1);        // (one run of uploads at a time)
    YtmSession? _session;
    UploadRun? _run;
    string? _error;

    /// <param name="folder">The front end's own data folder: the browser profile and the files
    /// being uploaded go in here.</param>
    public YtmUploader(string folder, ISecretStore store, StormAmpServer server)
    {
        (_folder, _store, _server) = (folder, store, server);
        if (_store.Read(SecretName) is { Length: > 20 } kept) _session = new YtmSession(kept);
    }

    string Profiles => Path.Combine(_folder, "ytm-signin");
    string Staging => Path.Combine(_folder, "ytm-uploads");

    public bool SignedIn => _session is not null && _session.Missing.Length == 0;

    public UploadStatus Status() => new(
        SignedIn, _session?.Account ?? "", _store.Describe,
        BrowserSignIn.Pick(Profiles)?.Kind.Name, _one.CurrentCount == 0, _error, _run);

    // ---------------------------------------------------------------- signing in
    /// <summary>
    /// Sign in: the person's own browser opens at Google's sign-in page, they sign in and close
    /// it, and the cookies it left are kept here. <paramref name="say"/> is told what's going on,
    /// a line at a time, for the front end to show.
    /// </summary>
    public async Task SignInAsync(Action<string> say, CancellationToken ct = default)
    {
        var session = await BrowserSessionAsync(say, ct);
        _session = session;
        Keep(session);
        _error = null;
        // the server stops offering to hold a sign-in for this person, and forgets any it has
        try { await _server.SetWayAsync("pc", ct); }
        catch (Exception e) when (e is StormAmpException or HttpRequestException)
        {
            say("Signed in here, but StormAmp couldn't be told yet (it will be next time): " + e.Message);
        }
        RelayWake();
        say(session.Account.Length > 0 ? $"Signed in to YouTube Music as {session.Account}." : "Signed in to YouTube Music.");
    }

    /// <summary>The browser sign-in itself: their own browser opens at Google's sign-in page, and
    /// once they've signed in and closed it, the session it left is read and checked.</summary>
    async Task<YtmSession> BrowserSessionAsync(Action<string> say, CancellationToken ct)
    {
        var win = BrowserSignIn.Pick(Profiles) ?? throw new YtmException(BrowserSignIn.NoBrowser);
        if (win.Open) throw new YtmException($"The sign-in window ({win.Kind.Name}) is already open.");
        say($"Opening {win.Kind.Name}. Sign in with the Google account your uploads should go to, then close the window.");
        win.Start();
        var cookie = await win.WaitAndReadAsync(ct: ct);
        say("Checking the sign-in with YouTube Music…");
        var session = new YtmSession(cookie);
        if (!await session.RenewAsync(_http, ct))
            throw new YtmException("YouTube Music doesn't treat that as signed in. Open the window again and sign in there.");
        return session;
    }

    /// <summary>
    /// "Kept by StormAmp", signed in from this computer: the browser sign-in as above, and the
    /// session handed straight to StormAmp's server - nothing of it kept here, the sign-in
    /// browser's own profile included. No copying cookies out of a browser's developer tools.
    /// </summary>
    public async Task SignInForServerAsync(Action<string> say, CancellationToken ct = default)
    {
        if (_session is not null)
            throw new YtmException("This computer keeps your sign-in for itself (On This Computer): move it to StormAmp instead.");
        CanHandOver();
        try
        {
            var session = await BrowserSessionAsync(say, ct);
            await AskFirst(ct);
            say("Handing the sign-in to StormAmp…");
            await _server.HandOverAsync(session.Cookie, ct);
        }
        finally
        {
            ForgetProfile();
        }
        say("Signed in: StormAmp keeps your sign-in now, and nothing of it is kept on this computer.");
    }

    /// <summary>
    /// Asked of the person by the front end itself, never the page, before a sign-in leaves this
    /// computer (audit 2026-11-27): the page that asks for a hand-over is the server's own, so a
    /// server or a connection that isn't what it should be could ask for it with nobody the wiser.
    /// Given where it would go; true: go ahead. Unset, nothing is handed over.
    /// </summary>
    public Func<string, CancellationToken, Task<bool>>? ConfirmHandOver { get; set; }

    async Task AskFirst(CancellationToken ct)
    {
        var ask = ConfirmHandOver ?? throw new YtmException("This app can't ask you first, so your sign-in isn't handed over.");
        if (!await ask(_server.HandOverTo, ct)) throw new YtmException("Not handed over: you said no.");
    }

    /// <summary>Only to an https address (or this PC itself): said before anything happens.</summary>
    void CanHandOver()
    {
        if (StormAmpServer.HandOverRefused(_server.HandOverTo) is { } why) throw new YtmException(why);
    }

    /// <summary>The sign-in browser's profile holds a copy of the session too: gone, once the
    /// session isn't to be kept here.</summary>
    void ForgetProfile()
    {
        foreach (var kind in BrowserSignIn.Kinds)
        {
            var dir = Path.Combine(Profiles, kind.Profile);
            for (var i = 0; i < 6 && Directory.Exists(dir); i++)
            {
                try { Directory.Delete(dir, true); }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException) { Thread.Sleep(500); }   // (the browser letting go)
            }
        }
    }

    /// <summary>
    /// The person moved to "Kept by StormAmp": the sign-in kept here is handed to StormAmp's
    /// server and then forgotten here - moved, not copied, since two copies of one session drift
    /// apart as Google rotates its cookies and one of them lapses. If StormAmp won't take it,
    /// nothing changes: the way goes back to this computer and the sign-in stays here.
    /// </summary>
    public async Task MoveToServerAsync(CancellationToken ct = default)
    {
        var session = _session ?? throw new YtmException("There's no YouTube Music sign-in on this computer to move.");
        CanHandOver();
        await AskFirst(ct);                             // (nothing changes unless they say yes, here)
        if (!await RenewAsync(ct)) throw new YtmSignedOutException(_error!);    // (the freshest cookies)
        await _server.SetWayAsync("server", ct);        // (StormAmp only takes one for the server's way)
        try
        {
            await _server.HandOverAsync(session.Cookie, ct);
        }
        catch (Exception e) when (e is StormAmpException or HttpRequestException or OperationCanceledException)
        {
            try { await _server.SetWayAsync("pc", CancellationToken.None); }
            catch (Exception e2) when (e2 is StormAmpException or HttpRequestException) { }
            throw;
        }
        SignOut();
        ForgetProfile();
    }

    /// <summary>Forget the sign-in kept here. It doesn't end the YouTube session itself: signing
    /// out of YouTube Music in the browser does that, everywhere at once.</summary>
    public void SignOut()
    {
        lock (_keeping)
        {
            _session = null;
            _store.Write(SecretName, null);
        }
        _error = null;
        RelayWake();
    }

    /// <summary>Keep the sign-in from lapsing. False if YouTube Music treats it as signed out
    /// (then it's forgotten: there's nothing to renew).</summary>
    public async Task<bool> RenewAsync(CancellationToken ct = default)
    {
        if (_session is null) return false;
        if (_session.RenewedAt is { } at && DateTimeOffset.UtcNow - at < RenewEvery) return true;
        if (!await _session.RenewAsync(_http, ct))
        {
            _error = "YouTube Music treats the sign-in as lapsed: sign in again.";
            SignOut();
            return false;
        }
        Keep(_session);
        return true;
    }

    // ---------------------------------------------------------------- a run of uploads
    /// <summary>
    /// Upload everything StormAmp is waiting for: each song's file fetched from StormAmp, sent to
    /// YouTube Music, and then watched for until YouTube Music has processed it, at which point
    /// StormAmp is told which upload it turned out to be. <paramref name="changed"/> is called
    /// each time there's something new to show.
    /// </summary>
    public Task RunAsync(Action<UploadRun> changed, CancellationToken ct = default) => RunAsync(changed, null, ct);

    /// <summary>The same, for only these songs (by ratingKey) of those waiting: Upload My File on
    /// one song. A song asked for that isn't waiting any more is simply not uploaded.</summary>
    public async Task RunAsync(Action<UploadRun> changed, IReadOnlyCollection<string>? only, CancellationToken ct = default)
    {
        if (!await _one.WaitAsync(0, ct)) throw new YtmException("Uploads are already going.");
        Run? run = null;
        try
        {
            if (_session is null) throw new YtmException("Sign in to YouTube Music on this computer first.");
            if (!await RenewAsync(ct)) throw new YtmSignedOutException(_error!);
            var songs = await _server.PendingAsync(ct);
            if (only is not null) songs = songs.Where(s => only.Contains(s.RatingKey)).ToList();
            run = new Run(this, songs, changed);
            _run = run.Show("Starting", "");
            await run.GoAsync(ct);
        }
        catch (Exception e) when (run is not null)
        {
            // StormAmp is told the run has ended, so its Activity doesn't show it going on forever
            run.Show(e is OperationCanceledException ? "Stopped" : "Stopped: " + e.Message, "", ended: true);
            throw;
        }
        finally
        {
            _one.Release();
        }
    }

    // ---- telling StormAmp how a run is going (its Activity shows it, as it does its own uploads).
    // Only ever the latest, at most every ReportEvery, and never in the way: a StormAmp that
    // doesn't answer (or is too old to know the call) changes nothing about the uploads.
    readonly object _tellLock = new();
    JsonObject? _tell;
    bool _telling;

    void Report(UploadRun r, bool running)
    {
        var body = new JsonObject
        {
            ["running"] = running, ["total"] = r.Total, ["done"] = r.Done, ["found"] = r.Found,
            ["waiting"] = r.Waiting, ["step"] = r.Step, ["title"] = r.Title,
            ["errors"] = new JsonArray([.. r.Errors.Select(e => (JsonNode?)JsonValue.Create(e))]),
        };
        lock (_tellLock)
        {
            _tell = body;
            if (_telling) return;
            _telling = true;
        }
        _ = Task.Run(async () =>
        {
            while (true)
            {
                JsonObject? b;
                lock (_tellLock)
                {
                    b = _tell;
                    _tell = null;
                    if (b is null) { _telling = false; return; }
                }
                try
                {
                    using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(15));
                    await _server.AskAsync(HttpMethod.Post, "/api/ytm/client/progress", b, cts.Token);
                }
                catch (Exception e) when (e is StormAmpException or HttpRequestException or OperationCanceledException) { }
                await Task.Delay(ReportEvery);
            }
        });
    }

    /// <summary>Whether StormAmp has been told everything so far (the checks wait on it).</summary>
    public bool Reported { get { lock (_tellLock) return !_telling; } }

    /// <summary>One run. Kept as a class of its own because it carries a fair bit: what's been
    /// sent, when each was last searched for, and the tags each file went up with.</summary>
    sealed class Run(YtmUploader up, List<PendingSong> songs, Action<UploadRun> changed)
    {
        readonly List<(PendingSong Song, SongFile File, DateTimeOffset Sent)> _waiting = [];
        readonly Dictionary<string, DateTimeOffset> _searched = [];
        readonly List<string> _errors = [];
        int _done, _found, _gaveUp;

        public UploadRun Show(string step, string title, bool ended = false)
        {
            var run = new UploadRun(songs.Count, _done, _found, _gaveUp, step, title, [.. _errors]);
            up._run = run;
            changed(run);
            up.Report(run, running: !(ended || step == "Done"));
            return run;
        }

        public async Task GoAsync(CancellationToken ct)
        {
            foreach (var song in songs)
            {
                ct.ThrowIfCancellationRequested();
                Show("Uploading", song.Describe);
                await SendAsync(song, ct);
                _done++;
                Show("Uploading", song.Describe);
            }
            while (_waiting.Count > 0)
            {
                ct.ThrowIfCancellationRequested();
                Show("Waiting for YouTube Music to process the uploads", "");
                await Task.Delay(LookEvery, ct);
                await LookAsync(ct);
            }
            Show("Done", "");
        }

        /// <summary>One song: its file fetched from StormAmp, sent, and then watched for.</summary>
        async Task SendAsync(PendingSong song, CancellationToken ct)
        {
            SongFile? file = null;
            try
            {
                file = await up._server.FetchFileAsync(song.RatingKey, up.Staging, ct);
                await Uploads.UploadAsync(up._http, up._session!, file.Path, ct);
                _waiting.Add((song, file, DateTimeOffset.UtcNow));
            }
            catch (YtmAlreadyThereException)
            {
                // the very same file is up there already (an earlier run, or one still being
                // processed): watched for as though it had just been sent
                if (file is not null) _waiting.Add((song, file, DateTimeOffset.UtcNow));
            }
            catch (Exception e) when (e is YtmException or StormAmpException or IOException or HttpRequestException)
            {
                if (e is YtmSignedOutException) throw;
                _errors.Add($"{song.Describe}: {e.Message}");
                await Tell(song, e.Message, ct);
            }
            finally
            {
                // the copy StormAmp handed over is deleted as soon as it's been sent: the person's
                // computer isn't where their library lives
                if (file is not null) Delete(file.Path);
            }
        }

        /// <summary>A look for each sent song: the uploads list once (it has everything, and shows
        /// a fresh upload before a search catches up), plus a search per song now and then.</summary>
        async Task LookAsync(CancellationToken ct)
        {
            List<UploadRow> newest;
            try { newest = await Finding.NewestAsync(up._http, up._session!, ct); }
            catch (YtmSignedOutException) { throw; }
            catch (YtmException) { newest = []; }        // (YouTube Music being odd: looked again next time)
            foreach (var item in _waiting.ToList())
            {
                var (song, file, sent) = item;
                var rows = new List<UploadRow>(newest);
                if (DateTimeOffset.UtcNow - _searched.GetValueOrDefault(song.RatingKey) > SearchEvery)
                {
                    _searched[song.RatingKey] = DateTimeOffset.UtcNow;
                    foreach (var query in new[] { $"{song.Title} {song.Artist}".Trim(), file.Title }.Distinct())
                    {
                        if (string.IsNullOrWhiteSpace(query)) continue;
                        try { rows.AddRange(await Finding.SearchAsync(up._http, up._session!, query, ct)); }
                        catch (YtmSignedOutException) { throw; }
                        catch (YtmException) { /* (looked again next time) */ }
                    }
                }
                var shortlist = Finding.Shortlist(rows.DistinctBy(r => r.Id), song.Title, file.Title);
                var paired = false;
                if (shortlist.Count > 0)
                {
                    try { paired = await up._server.DoneAsync(song.RatingKey, file, shortlist, ct); }
                    catch (Exception e) when (e is StormAmpException or HttpRequestException)
                    {
                        _errors.Add($"{song.Describe}: StormAmp wouldn't take the result ({e.Message})");
                        _waiting.Remove(item);
                        continue;
                    }
                }
                if (paired)
                {
                    _waiting.Remove(item);
                    _found++;
                }
                else if (DateTimeOffset.UtcNow - sent > Patience)
                {
                    // still being processed. Not lost: Look again on the song in StormAmp finds it
                    _waiting.Remove(item);
                    _gaveUp++;
                }
            }
        }

        async Task Tell(PendingSong song, string why, CancellationToken ct)
        {
            try { await up._server.FailedAsync(song.RatingKey, why, ct); }
            catch (Exception e) when (e is StormAmpException or HttpRequestException) { /* (the error is shown here anyway) */ }
        }

        static void Delete(string path)
        {
            try { if (File.Exists(path)) File.Delete(path); }
            catch (IOException) { /* (it's a copy in a staging folder: tidied next run) */ }
        }
    }

    // ---------------------------------------------------------------- syncing through this app (Relay.cs)
    // YouTube Music refuses a Google sign-in from StormAmp, so StormAmp's server syncs this
    // person's playlists through this app: it hands over each YouTube Music call, and this makes
    // it with the session kept here. The session never goes to the server.
    readonly HttpClient _relayHttp = new(new SocketsHttpHandler { UseCookies = false, ConnectTimeout = TimeSpan.FromSeconds(15) })
        { Timeout = TimeSpan.FromSeconds(60) };
    readonly SemaphoreSlim _wake = new(0, 1);
    readonly object _keeping = new();
    int _served, _refused;
    bool _connected;
    string? _relayNote;

    /// <summary>How long it waits before asking again when StormAmp said no (this person doesn't
    /// sync through this app) or couldn't be reached. Settable for the checks in selftest/.</summary>
    public static TimeSpan RelayRest { get; set; } = TimeSpan.FromSeconds(60);
    public static TimeSpan RelayRetry { get; set; } = TimeSpan.FromSeconds(10);

    /// <summary>Something about the relay changed, for a front end to show.</summary>
    public event Action? RelayChanged;

    /// <summary>Uploads asked for from somewhere else (StormAmp on a phone): these songs
    /// (ratingKeys), or every song waiting (null). The front end runs them, after any run going.</summary>
    public event Action<IReadOnlyCollection<string>?>? UploadAsked;

    /// <summary>The songs an upload request names: null for every song waiting; only ids that
    /// look like StormAmp's (digits), whatever came.</summary>
    public static IReadOnlyCollection<string>? AskedSongs(JsonObject ask) =>
        ask["rks"] is JsonArray a
            ? [.. a.Select(x => x?.ToString() ?? "").Where(r => r.Length is > 0 and < 20 && r.All(char.IsAsciiDigit)).Distinct()]
            : null;

    public RelayStatus RelayState() => new(_connected, _served, _refused, _relayNote);

    /// <summary>Ask StormAmp again now, rather than after a rest (just signed in, say, or the
    /// person has just chosen this way on the page).</summary>
    public void RelayWake()
    {
        lock (_wake) { if (_wake.CurrentCount == 0) _wake.Release(); }
    }

    void Keep(YtmSession session)
    {
        lock (_keeping) { if (_session == session) _store.Write(SecretName, session.Cookie); }
    }

    void Connected(bool on, string? note)
    {
        if (_connected == on && _relayNote == note) return;
        (_connected, _relayNote) = (on, note);
        RelayChanged?.Invoke();
    }

    async Task Rest(TimeSpan how, CancellationToken ct)
    {
        try { await _wake.WaitAsync(how, ct); }
        catch (OperationCanceledException) { }
    }

    /// <summary>
    /// Make StormAmp's YouTube Music calls for as long as the app is open (a front end starts this
    /// once, and cancels it when closing). It asks only while there's a sign-in here: asking is
    /// what tells StormAmp it can sync through this app, so asking without one would only make
    /// its syncs fail. StormAmp answers "not for you" to someone who doesn't sync this way, and
    /// then it rests and asks again later.
    /// </summary>
    public async Task RelayAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            var session = _session;
            if (session is null || session.Missing.Length > 0)
            {
                Connected(false, "Not signed in to YouTube Music on this computer.");
                await Rest(RelayRest, ct);
                continue;
            }
            try
            {
                if (!await RenewAsync(ct))
                    continue;                           // (signed out now: the top of the loop says so)
                var (job, ask) = await _server.RelayNextAsync(ct);
                Connected(true, null);
                if (ask is not null)
                {
                    var only = AskedSongs(ask);
                    if (only is null || only.Count > 0) UploadAsked?.Invoke(only);   // (never "all" for a list that came empty)
                }
                if (job is null) continue;
                JsonObject answer;
                try
                {
                    answer = await Relay.AnswerAsync(job, session, _relayHttp, () => Keep(session), ct);
                }
                catch (Exception e) when (e is HttpRequestException or TaskCanceledException or IOException
                                              or InvalidOperationException or FormatException && !ct.IsCancellationRequested)
                {
                    // YouTube Music couldn't be reached from here: said so, so the sync isn't left waiting
                    answer = new JsonObject
                    {
                        ["id"] = Relay.Id(job), ["status"] = 502, ["text"] = "",
                        ["reason"] = "YouTube Music couldn't be reached from the computer: " + e.Message,
                    };
                }
                if (answer["refused"] is not null) _refused++;
                else _served++;
                await _server.RelayAnswerAsync(answer, ct);   // (the counts aren't news: the page reads them when it looks)
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                break;
            }
            catch (StormAmpException e) when ((int)e.Status is 401 or 403 or 404 or 409)
            {
                // not signed in to StormAmp, not allowed, an older server, or not this person's way
                Connected(false, e.Message);
                await Rest(RelayRest, ct);
            }
            catch (Exception e) when (e is StormAmpException or HttpRequestException or TaskCanceledException
                                          or IOException or YtmException)
            {
                Connected(false, "Couldn't reach StormAmp: " + e.Message);
                await Rest(RelayRetry, ct);
            }
        }
        Connected(false, null);
    }

    /// <summary>Delete whatever an interrupted run left in the staging folder (the app was closed
    /// partway through). Called when a front end starts.</summary>
    public void TidyUp()
    {
        try
        {
            if (!Directory.Exists(Staging)) return;
            foreach (var f in Directory.EnumerateFiles(Staging)) File.Delete(f);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { /* (next time) */ }
    }
}
