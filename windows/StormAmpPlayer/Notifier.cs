using System.Text.Json;
using System.Text.Json.Nodes;

namespace StormAmpPlayer;

/// <summary>
/// Notifications on the PC (2026-11-13), as the Android app's (Notify.kt, FollowCheck.kt) but asked for while the app
/// runs, not pushed: the person's jobs on the server (/api/notify: Tidal downloads, uploads, syncs, backups, Audible,
/// read-along text) every 20 s (4 s while one's going), each ended one told once in a Windows notification, the ones
/// going in the tray icon's tooltip; and new releases from followed artists (/api/follow) every 3 hours, the first time
/// only noting what's there. Each kind has its own switch (Settings › Notifications in the page: notifyPrefs/setNotify).
/// </summary>
public sealed class Notifier
{
    public static readonly (string id, string name)[] KINDS =
    [
        ("tidarr", "Tidal downloads"), ("upload", "YouTube Music uploads"), ("sync", "Playlist syncs"),
        ("backup", "Playlist backups"), ("audible", "Audible downloads"), ("readalong", "Read-along text"),
        ("tidalpay", "Pay Back on Tidal"), ("yearvideo", "Year videos"), ("aihelper", "AI Helper"),
    ];
    public static readonly (string id, string name)[] OWN = [("releases", "New releases"), ("update", "App updates")];

    readonly MainForm _f;
    readonly ServerApi _api;
    readonly string _file = Path.Combine(Settings.DataDir, "notify.json");
    readonly object _lock = new();
    State _s;
    List<string> _allowed = [];
    DateTime _nextFollow = DateTime.MinValue;
    /// <summary>The jobs going now, as the tooltip says them ("" none).</summary>
    public string Going { get; private set; } = "";
    public event Action? GoingChanged;

    sealed class State
    {
        public List<string> Off { get; set; } = [];
        public List<string> Told { get; set; } = [];
        public long? Last { get; set; }          // (new releases: the newest one told of, ms; null: not asked yet)
        public List<string> Allowed { get; set; } = [];
    }

    public Notifier(MainForm f, ServerApi api)
    {
        _f = f; _api = api;
        try { _s = JsonSerializer.Deserialize<State>(File.ReadAllText(_file)) ?? new(); } catch { _s = new(); }
        _allowed = _s.Allowed;
    }

    void Save()
    {
        lock (_lock)
        {
            try { File.WriteAllText(_file + ".tmp", JsonSerializer.Serialize(_s)); File.Move(_file + ".tmp", _file, true); } catch { }
        }
    }

    public bool On(string kind) { lock (_lock) return !_s.Off.Contains(kind); }

    /// <summary>For the page: {"kinds": [{id, name, on}], "push": true} (Android's Notify.prefsJson).</summary>
    public string PrefsJson()
    {
        var list = new JsonArray();
        foreach (var (id, name) in KINDS) if (_allowed.Contains(id)) list.Add(new JsonObject { ["id"] = id, ["name"] = name, ["on"] = On(id) });
        foreach (var (id, name) in OWN) list.Add(new JsonObject { ["id"] = id, ["name"] = name, ["on"] = On(id) });
        return new JsonObject { ["kinds"] = list, ["push"] = true, ["pc"] = true }.ToJsonString();
    }

    public void Set(string kind, bool on)
    {
        if (!KINDS.Any(k => k.id == kind) && !OWN.Any(k => k.id == kind)) return;
        lock (_lock) { _s.Off.Remove(kind); if (!on) _s.Off.Add(kind); }
        Save();
        _wake.Set();
    }

    // ------------------------------------------------------------------ asking
    readonly AutoResetEvent _wake = new(false);
    Thread? _t;
    public void Start()
    {
        if (_t != null) return;
        _t = new Thread(Loop) { IsBackground = true, Name = "notify" };
        _t.Start();
    }
    /// <summary>Ask now (the window shown, the person signed in…).</summary>
    public void Poke() => _wake.Set();

    void Loop()
    {
        Thread.Sleep(5000);   // (the page signs in first)
        while (true)
        {
            bool going = false;
            if (_api.Base.Length > 0)
            {
                try { going = Jobs(); }
                catch (Exception e) { System.Diagnostics.Debug.WriteLine("notify: " + e.Message); SetGoing(""); }
                if (DateTime.UtcNow >= _nextFollow)
                {
                    try { Follow(); _nextFollow = DateTime.UtcNow.AddHours(3); }
                    catch (HttpRequestException e) when (e.StatusCode is System.Net.HttpStatusCode.Forbidden or System.Net.HttpStatusCode.Unauthorized)
                    { _nextFollow = DateTime.UtcNow.AddHours(3); }
                    catch { _nextFollow = DateTime.UtcNow.AddMinutes(10); }
                }
            }
            _wake.WaitOne(going ? 4000 : 20000);
        }
    }

    bool Jobs()
    {
        var r = _api.Get("/api/notify").GetAwaiter().GetResult();
        var kinds = (r?["kinds"] as JsonArray)?.Select(k => k?.GetValue<string>() ?? "").ToList() ?? [];
        if (!kinds.SequenceEqual(_allowed)) { _allowed = kinds; lock (_lock) _s.Allowed = kinds; Save(); }
        var going = new List<string>();
        bool changed = false;
        foreach (var j in (r?["jobs"] as JsonArray ?? []).OfType<JsonObject>())
        {
            string kind = Str(j, "kind"), id = Str(j, "id"), state = Str(j, "state");
            if (!KINDS.Any(k => k.id == kind) || id.Length == 0 || !On(kind)) continue;
            if (state == "running")
            {
                int done = Int(j, "done"), total = Int(j, "total");
                going.Add(Str(j, "title") + (total > 0 ? $" ({Math.Min(done, total)} of {total})" : ""));
                continue;
            }
            lock (_lock)
            {
                if (_s.Told.Contains(id)) continue;
                _s.Told.Add(id);
                if (_s.Told.Count > 200) _s.Told.RemoveRange(0, _s.Told.Count - 200);
            }
            changed = true;
            // (one that ended long ago, from before this PC was asking: not news)
            if (Long(j, "at") > 0 && DateTimeOffset.UtcNow.ToUnixTimeSeconds() - Long(j, "at") > 20 * 60) continue;
            _f.Toast(Str(j, "title"), Str(j, "text"), state == "failed" ? ToolTipIcon.Warning : ToolTipIcon.Info, null);
        }
        if (changed) Save();
        SetGoing(string.Join(" · ", going));
        return going.Count > 0;
    }

    void SetGoing(string g)
    {
        if (g == Going) return;
        Going = g;
        GoingChanged?.Invoke();
    }

    void Follow()
    {
        var r = _api.Get("/api/follow").GetAwaiter().GetResult();
        var all = (r?["news"] as JsonArray ?? []).OfType<JsonObject>().ToList();
        long Found(JsonObject o) => o["found"] is JsonValue v && v.TryGetValue<double>(out var d) ? (long)(d * 1000) : 0;
        long newest = all.Count == 0 ? 0 : all.Max(Found);
        long last;
        lock (_lock)
        {
            if (_s.Last == null) { _s.Last = newest; Save(); return; }   // (the first time: only what's there now)
            last = _s.Last.Value;
            if (newest > last) _s.Last = newest;
        }
        if (newest > last) Save();
        var fresh = all.Where(o => !(o["seen"] is JsonValue s && s.TryGetValue<bool>(out var b) && b) && Found(o) > last).ToList();
        if (fresh.Count == 0 || !On("releases")) return;
        static string Kind(JsonObject o) => Str(o, "type") switch { "SINGLE" => "single", "EP" => "EP", _ => "album" };
        // (its service by name, YouTube Music's said too; nowOn: told before from a service they put lower, now on the one
        // they put first - Settings › New Releases, follows.py, 2026-12-18)
        static string Svc(JsonObject o) => Str(o, "src") == "ytm" ? "YouTube Music" : "Tidal";
        static bool NowOn(JsonObject o) => o["nowOn"] is JsonValue n && n.TryGetValue<bool>(out var b) && b;
        if (fresh.Count == 1 && NowOn(fresh[0]))
            _f.Toast($"Now on {Svc(fresh[0])}: " + Str(fresh[0], "artistName"), $"“{Str(fresh[0], "title")}”, the {Kind(fresh[0])} you heard about, is on {Svc(fresh[0])} now", ToolTipIcon.Info, "releases");
        else if (fresh.Count == 1)
            _f.Toast("New from " + Str(fresh[0], "artistName"), $"“{Str(fresh[0], "title")}”, a new {Kind(fresh[0])} on {Svc(fresh[0])}", ToolTipIcon.Info, "releases");
        else
            _f.Toast($"{fresh.Count} new releases from artists you follow",
                string.Join(", ", fresh.Take(3).Select(o => Str(o, "artistName") + ": " + Str(o, "title"))) + (fresh.Count > 3 ? "…" : ""),
                ToolTipIcon.Info, "releases");
    }

    static string Str(JsonObject o, string k) => o[k] is JsonValue v && v.TryGetValue<string>(out var s) ? s : "";
    static long Long(JsonObject o, string k) => o[k] is JsonValue v && v.TryGetValue<double>(out var d) ? (long)d : 0;
    static int Int(JsonObject o, string k) => (int)Math.Clamp(Long(o, k), int.MinValue, int.MaxValue);
}
