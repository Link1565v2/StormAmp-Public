using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace StormAmpPlayer;

/// <summary>
/// Playlists kept on this PC (a port of the Android app's PhonePlaylists.kt): made in the app, holding songs on
/// the PC and songs from the library (Plex) side by side, in the person's order. Kept only here
/// (%LOCALAPPDATA%\StormAmp Player\pc-playlists.json): never sent to the StormAmp server, not copied into Plex.
///
/// Each entry is kept as enough to find it again: a PC song by its id, path and tags (kind "phone", as the
/// page and the Android app call it), a library song as the track the page had ("plex"), with the Plex
/// server's id. Ids are "lpl_&lt;n&gt;" (the page's guard stops any request that carries one). Everything runs on
/// PcMusic's one thread, so changes never cross.
/// </summary>
public sealed class PcPlaylists(PcMusic music)
{
    const string PREFIX = "lpl_";
    const int MAX_ITEMS = 10_000;
    static string FilePath => Path.Combine(Settings.DataDir, "pc-playlists.json");
    static string Bak => FilePath + ".bak";

    JsonObject? _data;

    /// <summary>The playlists: the file, else (damaged) its .bak, else none yet. A file that's there but can't be read
    /// just now (a virus check or sync tool holding it) is tried again, then refused rather than taken for "use the
    /// .bak" or "none": a save after that would have put the older or empty set over both (audit 11 Dec 2026).</summary>
    JsonObject Load()
    {
        if (_data != null) return _data;
        var (main, mainBusy) = Read(FilePath);
        if (main != null) return _data = main;
        if (mainBusy) throw new IOException("The playlists on this PC couldn't be read just now: try again in a moment");
        var (bak, bakBusy) = Read(Bak);
        if (bak != null) return _data = bak;
        if (bakBusy) throw new IOException("The playlists on this PC couldn't be read just now: try again in a moment");
        return _data = new JsonObject { ["v"] = 1, ["next"] = 1, ["lists"] = new JsonArray() };
    }
    /// <summary>(the playlists, or null if there's no file or it isn't one; busy: there, but couldn't be read)</summary>
    static (JsonObject?, bool busy) Read(string f)
    {
        for (int i = 0; ; i++)
        {
            try
            {
                if (!File.Exists(f)) return (null, false);
                return (JsonNode.Parse(File.ReadAllText(f)) is JsonObject o && o["lists"] is JsonArray ? o : null, false);
            }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
            {
                if (e is FileNotFoundException || e is DirectoryNotFoundException) return (null, false);
                if (i >= 4) return (null, true);
                // (only ever reached on PcMusic's own "pcmusic" thread, so the window never waits on this. Were it ever
                // the window's thread, it's tried again at once, not slept on)
                if (!System.Windows.Forms.Application.MessageLoop) Thread.Sleep(150 * (i + 1));
            }
            catch { return (null, false); }         // (not JSON: damaged)
        }
    }
    /// <summary>Written whole to a new file, then put in place; the one before kept as .bak.</summary>
    void Save(JsonObject d)
    {
        var tmp = FilePath + ".tmp";
        File.WriteAllText(tmp, d.ToJsonString());
        if (Read(tmp).Item1 == null) throw new IOException("the playlists couldn't be saved");
        if (File.Exists(FilePath)) File.Copy(FilePath, Bak, true);
        File.Move(tmp, FilePath, true);
        _data = d;
    }

    JsonArray Lists() => (JsonArray)Load()["lists"]!;
    JsonObject? Find(string id) => Lists().OfType<JsonObject>().FirstOrDefault(p => (string?)p["id"] == id);
    JsonObject Need(string id) => Find(id) ?? throw new ArgumentException("That playlist isn't on this PC any more");
    static string CleanName(string s) { s = Regex.Replace(s.Trim(), @"\s+", " "); return s.Length > 120 ? s[..120] : s; }
    static long Now => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    static string S(JsonNode? n) => n is JsonValue v && v.TryGetValue<string>(out var s) ? s : n?.ToString() ?? "";

    static readonly HashSet<string> KEEP_OUT = ["local", "uri", "itemId", "playlistItemID", "viewOffset", "uid", "lart", "lalbum", "lartist"];

    /// <summary>The page's track as an entry to keep, or null if it isn't one that can be (a Tidal song, an audiobook).</summary>
    JsonObject? Entry(JsonObject t, string srv)
    {
        var rk = S(t["ratingKey"]);
        if (rk.StartsWith(PcMusic.PREFIX))
        {
            var s = long.TryParse(rk[PcMusic.PREFIX.Length..], out var id) ? music.SongById(id) : null;
            if (s == null) return null;
            return new JsonObject
            {
                ["k"] = "phone", ["id"] = s.Id, ["path"] = s.Path, ["title"] = s.Title, ["artist"] = s.Artist,
                ["albumArtist"] = s.AlbumArtist, ["album"] = s.Album, ["duration"] = s.DurationMs,
            };
        }
        if (!Regex.IsMatch(rk, @"^\d{1,12}$") || S(t["tidal"]).Length > 0 || t.ContainsKey("book")) return null;
        var keep = new JsonObject();
        foreach (var (k, v) in t)
        {
            if (KEEP_OUT.Contains(k) || keep.Count >= 40 || v is not JsonValue jv) continue;
            if (jv.TryGetValue<string>(out var str)) { if (str.Length <= 500) keep[k] = str; }
            else keep[k] = jv.DeepClone();      // (a number or true/false)
        }
        return new JsonObject { ["k"] = "plex", ["srv"] = srv, ["t"] = keep };
    }

    /// <summary>What makes two entries the same song (a playlist doesn't hold one twice).</summary>
    static string Same(JsonObject e) => S(e["k"]) switch
    {
        "phone" => "p:" + (S(e["path"]).ToLowerInvariant() is { Length: > 0 } p ? p : S(e["id"])),
        _ => "x:" + S(e["srv"]) + ":" + S((e["t"] as JsonObject)?["ratingKey"]),
    };
    static string Label(JsonObject e)
    {
        var t = S(e["k"]) == "plex" ? e["t"] as JsonObject ?? new JsonObject() : e;
        var l = string.Join(" - ", new[] { S(t["artist"]), S(t["title"]) }.Where(x => x.Length > 0));
        return l.Length > 0 ? l : "A song";
    }

    /// <summary>An entry as a track to play now, or why it can't be: "gone", "noperm" (no music folder chosen), "server".</summary>
    (JsonObject?, string) Track(JsonObject e, string srv, PcMusic.Finder? idx)
    {
        if (S(e["k"]) == "phone")
        {
            if (idx == null) return (null, "noperm");
            long.TryParse(S(e["id"]), out var id);
            var s = idx.Find(id, S(e["path"]), S(e["artist"]), S(e["albumArtist"]), S(e["title"]));
            return s != null ? (PcMusic.Json(s), "") : (null, "gone");
        }
        if (e["t"] is not JsonObject t) return (null, "gone");
        var es = S(e["srv"]);
        if (srv.Length > 0 && es.Length > 0 && es != srv) return (null, "server");
        return ((JsonObject)t.DeepClone(), "");
    }

    public JsonNode Call(string fn, JsonObject a)
    {
        var srv = S(a["srv"]);
        switch (fn)
        {
            case "pl.list":
                return new JsonArray(Lists().OfType<JsonObject>().OrderBy(p => S(p["name"]), StringComparer.OrdinalIgnoreCase).Select(p =>
                {
                    var items = p["items"] as JsonArray ?? [];
                    return (JsonNode)new JsonObject
                    {
                        ["id"] = S(p["id"]), ["name"] = S(p["name"]), ["count"] = items.Count,
                        ["phone"] = items.OfType<JsonObject>().Count(x => S(x["k"]) != "plex"), ["updated"] = (long?)p["updated"] ?? 0,
                    };
                }).ToArray());
            case "pl.get": return Get(S(a["id"]), srv);
            case "pl.create":
            {
                var name = CleanName(S(a["name"])); if (name.Length == 0) throw new ArgumentException("The playlist needs a name");
                var d = Load(); int next = (int?)d["next"] ?? 1;
                var id = PREFIX + next;
                var p = new JsonObject { ["id"] = id, ["name"] = name, ["created"] = Now, ["updated"] = Now, ["items"] = new JsonArray() };
                var r = AddTo(p, a["tracks"] as JsonArray, srv);
                d["next"] = next + 1; Lists().Add(p);
                Save(d);
                r["id"] = id; r["name"] = name; return r;
            }
            case "pl.add":
            {
                var p = Need(S(a["id"]));
                var r = AddTo(p, a["tracks"] as JsonArray, srv);
                if ((int?)r["added"] > 0) { p["updated"] = Now; Save(Load()); }
                r["id"] = S(p["id"]); r["name"] = S(p["name"]); return r;
            }
            case "pl.rename":
            {
                var p = Need(S(a["id"]));
                var name = CleanName(S(a["name"])); if (name.Length == 0) throw new ArgumentException("The playlist needs a name");
                p["name"] = name; p["updated"] = Now; Save(Load());
                return new JsonObject { ["ok"] = true, ["name"] = name };
            }
            case "pl.delete":
            {
                var id = S(a["id"]); var p = Find(id) ?? throw new ArgumentException("That playlist isn't on this PC any more");
                Lists().Remove(p); Save(Load());
                return new JsonObject { ["ok"] = true };
            }
            // (by position, and the entry there checked against what the page saw, so a stale page can't take out the wrong one)
            case "pl.remove": case "pl.move":
            {
                var p = Need(S(a["id"]));
                var items = p["items"] as JsonArray ?? [];
                int from = (int?)a["n"] ?? -1;
                if (from < 0 || from >= items.Count || Same((JsonObject)items[from]!) != S(a["was"]))
                    throw new InvalidOperationException("The playlist changed: look again");
                var l = items.Select(x => x!.DeepClone()).ToList();
                var e = l[from]; l.RemoveAt(from);
                if (fn == "pl.move") l.Insert(Math.Clamp((int?)a["to"] ?? from, 0, l.Count), e);
                p["items"] = new JsonArray(l.ToArray()); p["updated"] = Now; Save(Load());
                return new JsonObject { ["ok"] = true };
            }
            default: return new JsonObject { ["error"] = "unknown: " + fn };
        }
    }

    JsonObject AddTo(JsonObject p, JsonArray? tracks, string srv)
    {
        if (p["items"] is not JsonArray items) p["items"] = items = new JsonArray();
        var have = items.OfType<JsonObject>().Select(Same).ToHashSet();
        int added = 0, dup = 0, cant = 0;
        foreach (var t in tracks ?? [])
        {
            var e = t is JsonObject o ? Entry(o, srv) : null;
            if (e == null) { cant++; continue; }
            if (!have.Add(Same(e))) { dup++; continue; }
            if (items.Count >= MAX_ITEMS) { cant++; continue; }
            items.Add(e); added++;
        }
        return new JsonObject { ["added"] = added, ["already"] = dup, ["cant"] = cant };
    }

    JsonObject Get(string id, string srv)
    {
        var p = Need(id);
        var items = p["items"] as JsonArray ?? [];
        var idx = music.Granted ? music.MakeFinder() : null;
        var outp = new JsonArray(); int found = 0, missing = 0, i = 0;
        foreach (var e in items.OfType<JsonObject>())
        {
            var (t, why) = Track(e, srv, idx);
            var o = new JsonObject { ["n"] = i++, ["was"] = Same(e), ["label"] = Label(e), ["kind"] = S(e["k"]) };
            if (t != null) { o["track"] = t; found++; } else { o["why"] = why; missing++; }
            outp.Add(o);
        }
        return new JsonObject { ["id"] = id, ["name"] = S(p["name"]), ["items"] = outp, ["found"] = found, ["missing"] = missing, ["updated"] = (long?)p["updated"] ?? 0 };
    }
}
