using System.Text.Json.Nodes;
using StormAmp.YtmClient;
using StormAmp.YtmClient.Secrets;

namespace StormAmpPlayer;

/// <summary>
/// YouTube Music uploads done here, on this computer, rather than on the StormAmp server.
///
/// Google only takes uploads from a signed-in YouTube web session, and a server that uploads for
/// you has to hold your sign-in while it does. This is the way round that: the sign-in is made
/// in a browser here, kept here (encrypted for this Windows account), and used from here.
/// StormAmp is asked what to upload and told which upload turned out to be which song, and that
/// is all it ever learns.
///
/// Everything that isn't the window lives in ytmclient (a net8.0 project, so a Linux StormAmp app
/// can use it unchanged). This class is only the Windows end of it: running the work off the
/// window's thread and telling the page how it's going (ppeYtm, like Updater's ppeUpdate).
/// </summary>
public sealed class YtmUploads
{
    readonly YtmUploader _up;
    CancellationTokenSource? _going;
    string _note = "";

    /// <summary>Something new to show: the page is handed <see cref="Json"/>.</summary>
    public event Action<string>? Changed;

    /// <param name="serverBase">The server's address now (the home one while it answers).</param>
    /// <param name="webBase">Its web address: a sign-in is only ever handed over there, and only over https
    /// (never the home address, plain http on the local network: audit 2026-11-27).</param>
    /// <param name="confirm">The app's own question, before a sign-in leaves this computer (given where to).</param>
    public YtmUploads(Func<string> serverBase, Func<string?> cookie, Func<string> webBase, Func<string, Task<bool>> confirm)
    {
        var folder = Settings.DataDir;
        _up = new YtmUploader(folder, SecretStore.ForThisComputer(folder), new StormAmpServer(serverBase, cookie, webBase))
        {
            ConfirmHandOver = (to, _) => confirm(to),
        };
        _up.TidyUp();           // (files a run left behind when the app was closed partway through)
        // syncing through this app, for as long as it's open (ytmclient/Relay.cs): StormAmp's
        // server makes this person's YouTube Music calls through it, so the session stays here
        _up.RelayChanged += Tell;
        _up.UploadAsked += Asked;
        _ = Task.Run(() => _up.RelayAsync(_closing.Token));
    }

    readonly CancellationTokenSource _closing = new();
    DateTime _woken;

    /// <summary>The app is closing: stop syncing through it.</summary>
    public void Close() => _closing.Cancel();

    /// <summary>How things stand, for the page (static/tidal.js).</summary>
    public string Json()
    {
        var s = _up.Status();
        var relay = _up.RelayState();
        // the page looking is a good moment to ask StormAmp again (the person may have just
        // chosen this way), but not every time it looks
        if (!relay.Connected && DateTime.UtcNow - _woken > TimeSpan.FromSeconds(10))
        {
            _woken = DateTime.UtcNow;
            _up.RelayWake();
        }
        var run = s.Run is null ? null : new JsonObject
        {
            ["total"] = s.Run.Total, ["done"] = s.Run.Done, ["found"] = s.Run.Found,
            ["waiting"] = s.Run.Waiting, ["step"] = s.Run.Step, ["title"] = s.Run.Title,
            ["errors"] = new JsonArray([.. s.Run.Errors.Select(e => (JsonNode)JsonValue.Create(e)!)]),
        };
        return new JsonObject
        {
            ["signedIn"] = s.SignedIn,
            ["account"] = s.Account,
            ["kept"] = s.Kept,
            ["browser"] = s.Browser,
            ["running"] = s.Running,
            ["note"] = _note,
            ["move"] = _move,
            ["error"] = s.Error,
            ["run"] = run,
            ["relay"] = new JsonObject
            {
                ["connected"] = relay.Connected, ["served"] = relay.Served,
                ["refused"] = relay.Refused, ["note"] = relay.Note,
            },
        }.ToJsonString();
    }

    void Tell() => Changed?.Invoke(Json());

    void Say(string note)
    {
        _note = note;
        Tell();
    }

    // ---------------------------------------------------------------- what the page asks for
    /// <summary>Sign in: their own browser opens at Google's sign-in page, and the cookies it
    /// ends up with are kept here. Takes as long as they take, so it runs off the window.</summary>
    public void SignIn() => Work(async ct =>
    {
        await _up.SignInAsync(Say, ct);
    });

    /// <summary>Move the sign-in kept here to StormAmp's server (the page's "Kept by StormAmp"):
    /// "going", then "done" or what went wrong, in <see cref="Json"/>'s "move".</summary>
    public void MoveToServer()
    {
        _move = "going";
        Work(async ct =>
        {
            try
            {
                Say("Moving your sign-in to StormAmp…");
                await _up.MoveToServerAsync(ct);
                _move = "done";
                Say("Your sign-in is kept by StormAmp now, and forgotten on this computer.");
            }
            catch (Exception e)
            {
                _move = e is OperationCanceledException ? "Stopped." : e.Message;
                throw;
            }
        });
    }

    string? _move;

    /// <summary>"Kept by StormAmp", signed in from here: the browser sign-in, handed straight to
    /// StormAmp and kept nowhere on this computer. How it went is <see cref="Json"/>'s "move" too.</summary>
    public void SignInForServer()
    {
        _move = "going";
        Work(async ct =>
        {
            try
            {
                await _up.SignInForServerAsync(Say, ct);
                _move = "done";
            }
            catch (Exception e)
            {
                _move = e is OperationCanceledException ? "Stopped." : e.Message;
                throw;
            }
        });
    }

    /// <summary>Forget the sign-in kept here. It doesn't end the YouTube session itself: signing
    /// out of YouTube Music in the browser does that, everywhere at once.</summary>
    public void SignOut()
    {
        _up.SignOut();
        Say("");
    }

    /// <summary>Whether a run of uploads is going.</summary>
    public bool Running => _up.Status().Running;

    /// <summary>Upload everything StormAmp is waiting for, or (Upload My File on a song) only
    /// these of them.</summary>
    public void Upload(IReadOnlyCollection<string>? only = null) => Work(async ct =>
    {
        Say("");
        await _up.RunAsync(_ => Tell(), only, ct);
        var s = _up.Status().Run;
        Say(s is null ? "" : Ended(s));
    });

    // ---- uploads asked for from a phone (collected through the relay): run here, one run after
    // another, never stopping one going
    readonly object _askLock = new();
    bool _askAll, _askLoop;
    HashSet<string>? _asked;

    void Asked(IReadOnlyCollection<string>? only)
    {
        lock (_askLock)
        {
            if (only is null) _askAll = true;
            else (_asked ??= []).UnionWith(only);
            if (_askLoop) return;
            _askLoop = true;
        }
        _ = Task.Run(async () =>
        {
            while (true)
            {
                while (Running) await Task.Delay(2000);
                IReadOnlyCollection<string>? songs;
                lock (_askLock)
                {
                    if (!_askAll && _asked is null) { _askLoop = false; return; }
                    songs = _askAll ? null : [.. _asked!];
                    (_askAll, _asked) = (false, null);
                }
                Upload(songs);
                await Task.Delay(3000);             // (it's going by then: the next waits for it)
            }
        });
    }

    static string Ended(UploadRun r) =>
        r.Total == 0 ? "Nothing was waiting to be uploaded."
        : $"{r.Found} of {r.Total} uploaded and used"
          + (r.Waiting > 0 ? $"; {r.Waiting} still being processed by YouTube Music (press Look Again on them later)" : "")
          + (r.Errors.Count > 0 ? $"; {r.Errors.Count} wouldn't upload" : "") + ".";

    /// <summary>Stop a run, or give up waiting at a sign-in window.</summary>
    public void Cancel()
    {
        _going?.Cancel();
        Say("Stopped.");
    }

    /// <summary>Run something off the window's thread, with whatever went wrong shown to the
    /// person rather than thrown away.</summary>
    void Work(Func<CancellationToken, Task> what)
    {
        var mine = new CancellationTokenSource();
        var was = Interlocked.Exchange(ref _going, mine);
        was?.Cancel();
        was?.Dispose();
        _ = Task.Run(async () =>
        {
            try
            {
                await what(mine.Token);
            }
            catch (OperationCanceledException)
            {
                Say("Stopped.");
            }
            catch (Exception e) when (e is YtmException or StormAmpException or HttpRequestException
                                          or IOException or UnauthorizedAccessException)
            {
                Say(e.Message);
            }
            catch (Exception e)
            {
                Say("Something went wrong: " + e.Message);
            }
            finally
            {
                if (Interlocked.CompareExchange(ref _going, null, mine) == mine) mine.Dispose();
                Tell();
            }
        });
    }
}
