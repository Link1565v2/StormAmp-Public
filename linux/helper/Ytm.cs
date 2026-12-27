using System.Text.Json.Nodes;
using StormAmp.YtmClient;
using StormAmp.YtmClient.Secrets;

namespace StormAmp.Helper;

/// <summary>
/// stormamp-helper ytm: YouTube Music uploads, windows/StormAmpPlayer/YtmUploads.cs with the Electron app
/// (linux/StormAmpPlayer/src/ytm.js) in place of the window. Everything real is in ytmclient, unchanged.
///
/// In:  {"set":{"base":..,"cookie":..,"web":..}}   the server's address now, the sign-in cookie, its web address
///      {"op":"signIn"|"signOut"|"upload"|"moveToServer"|"signInForServer"|"cancel"|"look"}
///      {"op":"uploadSongs","songs":["123",..]}
///      {"answer":n,"yes":true|false}              the app's answer to a "confirm"
/// Out: {"status":{...}}                           how things stand (the page's ppeYtm)
///      {"confirm":n,"to":"https://.."}            ask before a sign-in leaves this computer
/// </summary>
static class YtmJob
{
    public static async Task Run(string data)
    {
        var ytm = new Uploads(data, () => Program.Base, () => Program.Cookie, () => Program.Web);
        ytm.Changed += json => Program.Send(new JsonObject { ["status"] = JsonNode.Parse(json) });
        Program.Send(new JsonObject { ["status"] = JsonNode.Parse(ytm.Json()) });
        await Program.Lines(m =>
        {
            if (m["answer"] is JsonNode n) ytm.Answer(n.GetValue<int>(), m["yes"]?.GetValue<bool>() == true);
            switch (m["op"]?.GetValue<string>())
            {
                case "signIn": ytm.SignIn(); break;
                case "signOut": ytm.SignOut(); break;
                case "upload": ytm.Upload(); break;
                case "uploadSongs":
                    string[] only = [.. (m["songs"] as JsonArray ?? [])
                        .Select(x => x?.GetValue<string>() ?? "")
                        .Where(r => r.Length is > 0 and < 20 && r.All(char.IsAsciiDigit))];
                    if (only.Length > 0 && !ytm.Running) ytm.Upload(only);      // (never "all of them"; checked by the app first too)
                    break;
                case "moveToServer": ytm.MoveToServer(); break;
                case "signInForServer": ytm.SignInForServer(); break;
                case "cancel": ytm.Cancel(); break;
                case "look": ytm.Look(); break;
            }
        });
        ytm.Close();
    }
}

/// <summary>YtmUploads.cs, line for line where it can be, with the window's parts handed to the app.</summary>
sealed class Uploads
{
    readonly YtmUploader _up;
    CancellationTokenSource? _going;
    string _note = "";
    string? _move;

    public event Action<string>? Changed;

    public Uploads(string folder, Func<string> serverBase, Func<string?> cookie, Func<string> webBase)
    {
        _up = new YtmUploader(folder, SecretStore.ForThisComputer(folder), new StormAmpServer(serverBase, cookie, webBase))
        {
            ConfirmHandOver = (to, ct) => Confirm(to, ct),
        };
        _up.TidyUp();
        _up.RelayChanged += Tell;
        _up.UploadAsked += Asked;
        _ = Task.Run(() => _up.RelayAsync(_closing.Token));
    }

    readonly CancellationTokenSource _closing = new();
    DateTime _woken;

    public void Close() => _closing.Cancel();

    // ---- asking the app before a sign-in leaves this computer (MainForm.AskHandOver on Windows)
    readonly Dictionary<int, TaskCompletionSource<bool>> _asks = [];
    int _askId;

    Task<bool> Confirm(string to, CancellationToken ct)
    {
        var said = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        int id;
        lock (_asks) { id = ++_askId; _asks[id] = said; }
        ct.Register(() => { lock (_asks) _asks.Remove(id); said.TrySetResult(false); });
        Program.Send(new JsonObject { ["confirm"] = id, ["to"] = to });
        return said.Task;
    }

    public void Answer(int id, bool yes)
    {
        TaskCompletionSource<bool>? said;
        lock (_asks) { if (_asks.Remove(id, out said)) { } }
        said?.TrySetResult(yes);
    }

    /// <summary>The page looked (ytmStatus): a good moment to ask StormAmp again, but not every time.</summary>
    public void Look()
    {
        if (!_up.RelayState().Connected && DateTime.UtcNow - _woken > TimeSpan.FromSeconds(10))
        {
            _woken = DateTime.UtcNow;
            _up.RelayWake();
        }
        Tell();
    }

    public string Json()
    {
        var s = _up.Status();
        var relay = _up.RelayState();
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

    public void SignIn() => Work(async ct => await _up.SignInAsync(Say, ct));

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

    public void SignOut()
    {
        _up.SignOut();
        Say("");
    }

    public bool Running => _up.Status().Running;

    public void Upload(IReadOnlyCollection<string>? only = null) => Work(async ct =>
    {
        Say("");
        await _up.RunAsync(_ => Tell(), only, ct);
        var s = _up.Status().Run;
        Say(s is null ? "" : Ended(s));
    });

    // ---- uploads asked for from a phone (collected through the relay): one run after another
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
                await Task.Delay(3000);
            }
        });
    }

    static string Ended(UploadRun r) =>
        r.Total == 0 ? "Nothing was waiting to be uploaded."
        : $"{r.Found} of {r.Total} uploaded and used"
          + (r.Waiting > 0 ? $"; {r.Waiting} still being processed by YouTube Music (press Look Again on them later)" : "")
          + (r.Errors.Count > 0 ? $"; {r.Errors.Count} wouldn't upload" : "") + ".";

    public void Cancel()
    {
        _going?.Cancel();
        Say("Stopped.");
    }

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
