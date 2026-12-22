using System.Buffers.Binary;
using System.Diagnostics;
using System.IO.Pipes;
using System.Text;
using System.Text.Json.Nodes;

namespace StormAmpPlayer;

/// <summary>
/// "Listening to StormAmp" on the person's Discord profile: the song, who it's by, the album's cover and a
/// progress bar, while they play on this PC. Off until they turn it on (Settings › App › Show On Discord)
/// and paste a Discord Application ID of their own.
///
/// It talks to the Discord app running on this same PC over its local pipe (\\?\pipe\discord-ipc-0..9).
/// Discord has no way for a server or a phone to set someone's status, so this only ever works beside the
/// Discord desktop app, and only ever posts to the Discord signed in there.
///
/// Nothing about the person goes to Discord but what's shown: title, artist, album, and an address for the
/// cover (AlbumArt finds a public one: never this StormAmp server's).
/// </summary>
public sealed class Discord : IDisposable
{
    /// <summary>What's playing, as the page tells it (Bridge.discordNowPlaying).</summary>
    public sealed record Song(string Title, string Artist, string Album, long DurMs, long PosMs, bool Playing, string? Art);

    // Discord's own limit is 5 status updates per 20 seconds: one every 4 s at most, and only on a change.
    static readonly TimeSpan MinGap = TimeSpan.FromSeconds(4);
    const int OpHandshake = 0, OpFrame = 1, OpClose = 2, OpPing = 3, OpPong = 4;

    // How far the song has to have moved for it to count as a jump worth telling Discord about, rather than
    // the page saying where it is up to a moment later. Discord's bar is minute-sized: less than this would
    // not show anyway, and sending it would spend the allowance.
    const int SeekMs = 10_000;
    // Paused: the status comes off, once it has stayed paused this long. Discord has no way to show a stopped
    // clock - an activity with no timestamps gets a green timer counting up from when it first went up, so
    // a paused song read "♫ 21:09" (18 Dec). The wait is so the moment between one song ending and the next
    // starting does not take it off and put it straight back.
    internal static TimeSpan PauseGrace = TimeSpan.FromMilliseconds(2500);
    static readonly TimeSpan ArtGrace = TimeSpan.FromSeconds(3);   // how long the page gets to bring a cover
                                                                   // address of its own before one is looked
                                                                   // up by name (Build)

    readonly Settings _set;
    readonly AlbumArt _art;
    readonly CancellationTokenSource _stop = new();
    readonly SemaphoreSlim _poke = new(0, 1);
    readonly SemaphoreSlim _writing = new(1, 1);    // the loop writes, and the reader answers pings: one at a time
    readonly object _lock = new();

    Song? _want;                        // what should be showing (null: nothing playing)
    long _wantAt;                       // when the page took that reading, so the bar is worked out from it
    string _sent = "";                  // what went last, bar the timestamps, so the same thing is not sent twice
    long _sentStart;                    // the start that went with it, to tell a seek from the clock ticking on
    NamedPipeClientStream? _pipe;
    Task? _reader;                      // drains what Discord says back (it echoes every command)
    volatile bool _dead;                // the connection went while the reader was on it
    string _artKey = "";                // the song the cover below was found for: looked up once, not every tick
    string? _artUrl;
    string _artWait = "";               // a song waiting for the page to bring its server's cover address
    DateTime _artWaitFrom;
    DateTime _pausedFrom;               // when what's playing was first seen paused (MinValue: it isn't)
    DateTime _last = DateTime.MinValue; // when the last one went
    DateTime _nextTry = DateTime.MinValue;
    int _backoff = 5;                   // seconds before trying the pipe again, up to a minute
    volatile string _state = "off";     // off | waiting | on | error  (the Settings row shows it)
    volatile string? _problem;

    public Discord(Settings set, AlbumArt art)
    {
        _set = set; _art = art;
        _ = Task.Run(Loop);
    }

    /// <summary>The page's Settings row: whether it is on, whether Discord is actually there, what is wrong.</summary>
    public string StatusJson() => new JsonObject
    {
        ["on"] = _set.Discord,
        ["hasApp"] = AppId.Length > 0,
        ["appId"] = AppId,
        ["state"] = _set.Discord ? _state : "off",
        ["problem"] = _problem,
    }.ToJsonString();

    string AppId => (_set.DiscordAppId ?? "").Trim();

    /// <summary>Turned on or off, or given a different Application ID: it connects or lets go at once.</summary>
    public void Set(bool on, string? appId = null)
    {
        _set.Discord = on;
        if (appId != null) _set.DiscordAppId = appId.Trim();
        _set.Save();
        lock (_lock) { _sent = ""; _sentStart = 0; _nextTry = DateTime.MinValue; _backoff = 5; }
        _problem = null;
        Poke();
    }

    /// <summary>What is playing now, from the page. null (nothing playing) takes the status off.</summary>
    public void Now(Song? s)
    {
        lock (_lock)
        {
            _want = s;
            _wantAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        }
        Poke();
    }

    void Poke() { try { if (_poke.CurrentCount == 0) _poke.Release(); } catch (SemaphoreFullException) { } }

    async Task Loop()
    {
        while (!_stop.IsCancellationRequested)
        {
            try
            {
                // woken by a change, and every 2 s anyway, to catch one that had to wait for the gap
                try { await _poke.WaitAsync(TimeSpan.FromSeconds(2), _stop.Token); }
                catch (OperationCanceledException) { break; }

                if (!_set.Discord || AppId.Length == 0)
                {
                    if (_pipe != null) await ClearAndDrop();
                    _state = "off";
                    continue;
                }
                if (_pipe == null)
                {
                    if (DateTime.UtcNow < _nextTry) continue;
                    if (!await Connect()) continue;
                }
                if (_dead) { Drop(); _state = "waiting"; continue; }    // Discord went: the next tick reconnects
                await SendIfChanged();
            }
            catch (OperationCanceledException) { break; }
            catch (Exception e)     // a pipe that went away mid-write, Discord quitting: try again later
            {
                Drop();
                _state = "waiting";
                _problem = null;
                Debug.WriteLine($"[discord] {e.GetType().Name}: {e.Message}");
            }
        }
        // (stopped: Dispose takes the status off and lets the pipe go - not here as well, where letting it go
        // could cut that short)
    }

    /// <summary>The Discord app on this PC, on whichever of its pipes answers. false: it is not running.</summary>
    async Task<bool> Connect()
    {
        // (a test puts pipes of its own in Discord's place: STORMAMP_DISCORD_PIPE)
        var name = Environment.GetEnvironmentVariable("STORMAMP_DISCORD_PIPE") is { Length: > 0 } t ? t : "discord-ipc-";
        for (int i = 0; i < 10; i++)
        {
            var p = new NamedPipeClientStream(".", name + i, PipeDirection.InOut, PipeOptions.Asynchronous);
            try
            {
                await p.ConnectAsync(1500, _stop.Token);
                _pipe = p;
                await Write(OpHandshake, new JsonObject { ["v"] = 1, ["client_id"] = AppId });
                var reply = await Read();
                var evt = reply?["evt"]?.GetValue<string>();
                if (evt != "READY")
                {
                    // a wrong Application ID ends up here: worth saying so rather than looking broken
                    var msg = reply?["data"]?["message"]?.GetValue<string>();
                    _problem = msg ?? "Discord would not take that Application ID. Check it in the Discord Developer Portal.";
                    _state = "error";
                    Drop();
                    _nextTry = DateTime.UtcNow.AddMinutes(5);   // (it will not fix itself: stop knocking)
                    return false;
                }
                _state = "on";
                _problem = null;
                _backoff = 5;
                lock (_lock) { _sent = ""; _sentStart = 0; }   // a fresh connection shows what is playing again
                // Discord echoes every command and pings now and then: it all has to be read, or the pipe
                // fills up and the next thing we send never goes anywhere.
                _dead = false;
                _reader = Task.Run(() => ReadLoop(p));
                return true;
            }
            catch (OperationCanceledException) { p.Dispose(); _pipe = null; throw; }
            catch (Exception) { p.Dispose(); _pipe = null; }
        }
        // Discord is not running (or is still starting): try again, less and less often
        _state = "waiting";
        _problem = null;
        _nextTry = DateTime.UtcNow.AddSeconds(_backoff);
        _backoff = Math.Min(_backoff * 2, 60);
        return false;
    }

    async Task SendIfChanged()
    {
        Song? s;
        long at;
        lock (_lock) { s = _want; at = _wantAt; }
        if (s != null && !s.Playing)
        {
            if (_pausedFrom == DateTime.MinValue) _pausedFrom = DateTime.UtcNow;
            if (DateTime.UtcNow - _pausedFrom < PauseGrace) return;   // (the 2 s tick comes back to it)
            s = null;                                                 // paused: off the profile (PauseGrace)
        }
        else _pausedFrom = DateTime.MinValue;
        var activity = s == null ? null : await Build(s, at);

        // The page says where it is up to every few seconds, and the start that goes with that creeps by a
        // fraction each time; sending it again would say the same thing and eat the five-in-twenty-seconds
        // allowance. So: everything but the timestamps has to differ, or the start has to have really moved
        // (a seek, a pause, a new song), before anything goes.
        long start = activity?["timestamps"]?["start"]?.GetValue<long>() ?? 0;
        var shape = activity?.DeepClone().AsObject();
        shape?.Remove("timestamps");
        var payload = shape?.ToJsonString() ?? "";
        lock (_lock)
        {
            if (payload == _sent && Math.Abs(start - _sentStart) < SeekMs) return;
        }
        if (DateTime.UtcNow - _last < MinGap) return;   // too soon: the 2 s tick comes back to it
        await Write(OpFrame, new JsonObject
        {
            ["cmd"] = "SET_ACTIVITY",
            ["nonce"] = Guid.NewGuid().ToString(),
            ["args"] = new JsonObject { ["pid"] = Environment.ProcessId, ["activity"] = activity },
        });
        _last = DateTime.UtcNow;
        lock (_lock) { _sent = payload; _sentStart = start; }
    }

    /// <summary>The activity: type 2, so it reads "Listening to" the Discord application's own name (not
    /// ours to set here), then the song, the cover, and start and end for the progress bar.</summary>
    async Task<JsonObject> Build(Song s, long at)
    {
        var o = new JsonObject { ["type"] = 2 };            // 2 = Listening
        o["details"] = Fit(s.Title, 128);                   // the top line
        if (s.Artist.Trim().Length > 0) o["state"] = Fit(s.Artist, 128);

        var art = s.Art;
        var hold = false;
        if (string.IsNullOrEmpty(art))
        {
            // No cover came with the song. For one from your own library the page is off asking your
            // StormAmp for its address, which takes a moment, and it says so again when the answer
            // comes - so looking one up by name straight away would do it for every song you play,
            // and put that one up before the real cover arrived. The name lookup holds back a few
            // seconds first; by then the page has normally answered, and this is never reached.
            var key = $"{s.Artist}\u0000{s.Album}\u0000{s.Title}";
            if (key != _artKey)
            {
                if (_artWait != key) { _artWait = key; _artWaitFrom = DateTime.UtcNow; }
                if (DateTime.UtcNow - _artWaitFrom < ArtGrace) hold = true;
                else { _artUrl = await _art.Find(s.Artist, s.Album, s.Title); _artKey = key; }
            }
            if (!hold) art = _artUrl;        // (holding: no picture this time round, not a looked-up one)
        }
        var assets = new JsonObject();
        if (!string.IsNullOrEmpty(art)) assets["large_image"] = art;
        if (s.Album.Trim().Length > 1) assets["large_text"] = Fit(s.Album, 128);
        if (assets.Count > 0) o["assets"] = assets;

        // The bar: start and end from where the song is up to. (Only ever built while it plays: paused, the
        // whole status comes off - SendIfChanged.) Worked out from when the page took the reading, not from now — otherwise the same reading, built
        // again two seconds later, would look like the song had jumped, and be sent all over again.
        // A place a touch past the end (the page's clock running on at the last moment) is held at the end,
        // not left without a bar, where Discord would count up from when the status first went up instead.
        if (s.Playing && s.DurMs > 1000)
        {
            var pos = Math.Clamp(s.PosMs, 0, s.DurMs);
            o["timestamps"] = new JsonObject { ["start"] = at - pos, ["end"] = at - pos + s.DurMs };
        }
        return o;
    }

    /// <summary>Discord wants two characters at least, and not too many: a one-character title gets a space.</summary>
    static string Fit(string? s, int max)
    {
        s = (s ?? "").Trim();
        if (s.Length > max)
        {
            int cut = max - 1;
            if (char.IsHighSurrogate(s[cut - 1])) cut--;   // (not half an emoji)
            s = s[..cut].TrimEnd() + "…";
        }
        return s.Length == 1 ? s + " " : s;
    }

    /// <summary>Everything Discord says back, read and thrown away: it echoes every command, and pings.
    /// Unread, the pipe fills and the next thing we send never gets out, so this runs the whole time a
    /// connection is up. It ends by itself when the pipe goes.</summary>
    async Task ReadLoop(NamedPipeClientStream p)
    {
        try
        {
            while (!_stop.IsCancellationRequested && p.IsConnected)
            {
                var (op, node) = await ReadFrame(p);
                if (op == OpClose) break;
                if (op == OpPing) { await Write(OpPong, node); continue; }
                // a SET_ACTIVITY Discord would not take (a cover address it dislikes, say): worth saying
                if (node?["evt"]?.GetValue<string>() == "ERROR")
                    _problem = node?["data"]?["message"]?.GetValue<string>() ?? "Discord would not show that";
            }
        }
        catch (Exception) { /* the pipe went: the loop reconnects */ }
        finally { if (ReferenceEquals(_pipe, p)) _dead = true; }
    }

    // ---- the pipe itself: [opcode][length], little-endian, then the JSON, all in the one write
    async Task Write(int op, JsonNode? body)
    {
        var p = _pipe ?? throw new IOException("Not connected to Discord");
        var json = Encoding.UTF8.GetBytes(body?.ToJsonString() ?? "{}");
        var buf = Framed(op, json);
        await _writing.WaitAsync(_stop.Token);
        try
        {
            await p.WriteAsync(buf, _stop.Token);
            await p.FlushAsync(_stop.Token);
        }
        finally { _writing.Release(); }
    }

    static byte[] Framed(int op, byte[] json)
    {
        var buf = new byte[8 + json.Length];
        BinaryPrimitives.WriteUInt32LittleEndian(buf.AsSpan(0, 4), (uint)op);
        BinaryPrimitives.WriteUInt32LittleEndian(buf.AsSpan(4, 4), (uint)json.Length);
        json.CopyTo(buf, 8);
        return buf;
    }

    /// <summary>The next proper answer (the handshake's): a PING on the way is answered and passed over.
    /// Only used before the reader takes the connection over.</summary>
    async Task<JsonNode?> Read()
    {
        var p = _pipe ?? throw new IOException("Not connected to Discord");
        for (int i = 0; i < 8; i++)
        {
            // (a pipe that takes the connection and never answers doesn't hold this up for good)
            using var wait = CancellationTokenSource.CreateLinkedTokenSource(_stop.Token);
            wait.CancelAfter(TimeSpan.FromSeconds(5));
            JsonNode? node; int op;
            try { (op, node) = await ReadFrame(p, wait.Token); }
            catch (OperationCanceledException) when (!_stop.IsCancellationRequested)
            { throw new IOException("Discord didn't answer"); }
            // Discord turns a wrong Application ID away by closing, with why: handed back as the answer, so
            // it's said in Settings (and not tried again every few seconds) rather than "not running"
            if (op == OpClose)
                return new JsonObject { ["evt"] = "CLOSE", ["data"] = new JsonObject { ["message"] = node?["message"]?.GetValue<string>() } };
            if (op == OpPing) { await Write(OpPong, node); continue; }
            if (op == OpFrame) return node;
        }
        throw new IOException("Discord kept talking without answering");
    }

    /// <summary>One frame: the opcode and what came with it.</summary>
    static async Task<(int, JsonNode?)> ReadFrame(Stream p, CancellationToken ct = default)
    {
        var head = new byte[8];
        await ReadAll(p, head, ct);
        int op = (int)BinaryPrimitives.ReadUInt32LittleEndian(head.AsSpan(0, 4));
        long len = BinaryPrimitives.ReadUInt32LittleEndian(head.AsSpan(4, 4));
        if (len > (1 << 20)) throw new IOException("Discord sent a frame of an unlikely size");
        var body = new byte[len];
        await ReadAll(p, body, ct);
        return (op, len > 0 ? JsonNode.Parse(Encoding.UTF8.GetString(body)) : null);
    }

    static async Task ReadAll(Stream s, byte[] into, CancellationToken ct = default)
    {
        for (int at = 0; at < into.Length;)
        {
            int n = await s.ReadAsync(into.AsMemory(at), ct);
            if (n <= 0) throw new IOException("Discord closed the connection");
            at += n;
        }
    }

    JsonObject ClearFrame() => new()
    {
        ["cmd"] = "SET_ACTIVITY",
        ["nonce"] = Guid.NewGuid().ToString(),
        ["args"] = new JsonObject { ["pid"] = Environment.ProcessId, ["activity"] = null },
    };

    async Task ClearAndDrop()
    {
        if (_pipe != null)
        {
            try { await Write(OpFrame, ClearFrame()); } catch { /* going anyway */ }
        }
        Drop();
    }

    void Drop()
    {
        try { _pipe?.Dispose(); } catch { }
        _pipe = null;
        lock (_lock) { _sent = ""; _sentStart = 0; }
    }

    /// <summary>How long quitting waits for the status to come off: a Discord that's stopped reading its pipe
    /// doesn't hold the window up (audit L16).</summary>
    internal static TimeSpan ClearWait = TimeSpan.FromSeconds(1);

    /// <summary>Quitting: the status comes off the profile rather than being left there. Written on another
    /// thread, waited for a moment at most (ClearWait): Dispose is called on the window's thread.</summary>
    public void Dispose()
    {
        _stop.Cancel();
        var p = _pipe;
        if (p != null)
        {
            var buf = Framed(OpFrame, Encoding.UTF8.GetBytes(ClearFrame().ToJsonString()));
            var clear = Task.Run(async () =>
            {
                try
                {
                    using var gone = new CancellationTokenSource(ClearWait);
                    await _writing.WaitAsync(gone.Token);    // (after anything being written now: frames never mixed)
                    try
                    {
                        await p.WriteAsync(buf, gone.Token);
                        await p.FlushAsync(gone.Token);
                    }
                    finally { _writing.Release(); }
                }
                catch { /* Discord gone, or already shut, or too slow: nothing to do */ }
            });
            clear.Wait(ClearWait + TimeSpan.FromMilliseconds(250));
        }
        try { p?.Dispose(); } catch { }
        _pipe = null;
        _stop.Dispose();
    }
}
