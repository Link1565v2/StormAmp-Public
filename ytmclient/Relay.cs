using System.Net;
using System.Text;
using System.Text.Json.Nodes;

namespace StormAmp.YtmClient;

/// <summary>
/// Syncing for someone whose YouTube session is on this computer, without it leaving here.
///
/// Since August 2025 YouTube Music refuses a Google sign-in from an app like StormAmp, so a
/// playlist copy needs a YouTube web session - and for someone who chose "On This Computer", that
/// is here and must stay here. So StormAmp's server runs the sync as it always does, but hands
/// each YouTube Music call it would make to this app instead (the server's ytmrelay.py). Here it's
/// checked, signed with the session kept on this computer, sent to YouTube Music, and the answer
/// handed back. The cookies never go to the server; only YouTube Music's answers do.
///
/// What this will make is decided here, not by the server: only the calls a playlist sync makes
/// (<see cref="Allowed"/>). Anything else - deleting a playlist, liking songs, another site - is
/// refused, so a server that went wrong, or anyone who got into it, can't use the session for
/// anything more than that.
/// </summary>
public static class Relay
{
    /// <summary>Where the server's calls are addressed (ytmusicapi's own idea of YouTube Music).
    /// They're sent on to <see cref="Endpoints.Origin"/>, which is the same thing except in the
    /// checks in selftest/.</summary>
    public const string YouTubeMusic = "https://music.youtube.com";

    /// <summary>
    /// The YouTube Music calls a playlist sync makes, and no others: reading the library, playlists
    /// and uploads (browse), searching, song details (player), whose account it is, making a
    /// playlist, and adding, removing and reordering songs in one (browse/edit_playlist).
    /// Not on it, among everything else: playlist/delete.
    /// </summary>
    public static readonly HashSet<string> Calls =
        ["browse", "browse/edit_playlist", "playlist/create", "account/account_menu", "player", "search"];

    /// <summary>The most of an answer handed back (the server takes no more than this either).</summary>
    public const int Most = 15 * 1024 * 1024;

    /// <summary>The request headers passed on as they came. The rest are this app's own: the
    /// cookie and SAPISIDHASH are added here, and never come from the server.</summary>
    static readonly HashSet<string> PassOn = new(StringComparer.OrdinalIgnoreCase)
        { "content-type", "accept", "x-goog-visitor-id", "x-youtube-client-name", "x-youtube-client-version" };

    /// <summary>A call's id, however its number arrived (0 if it can't be read).</summary>
    public static long Id(JsonNode? job)
    {
        try { return long.TryParse(job?["id"]?.ToString(), out var id) ? id : 0; }
        catch (ArgumentException) { return 0; }             // (a name in it twice: see Plain)
    }

    /// <summary>
    /// What a sync changes in a playlist (browse/edit_playlist's actions): its name and description,
    /// and adding, removing and moving songs. Not on it: making it public or unlisted, adding a
    /// whole other playlist, collaboration links, and everything else. Privacy may only be set to
    /// private.
    /// </summary>
    public static readonly HashSet<string> EditActions =
        ["ACTION_SET_PLAYLIST_NAME", "ACTION_SET_PLAYLIST_DESCRIPTION", "ACTION_ADD_VIDEO", "ACTION_REMOVE_VIDEO",
         "ACTION_MOVE_VIDEO_BEFORE", "ACTION_SET_PLAYLIST_PRIVACY"];

    /// <summary>Is this a call a sync makes, with what a sync sends in it? Null if so, or why not.
    /// The path alone isn't enough (audit 2026-11-17): browse/edit_playlist can also make a
    /// playlist public, and playlist/create can make a public one; and browse reads anything at
    /// all, so only what a sync reads is read (audit 2026-11-27).</summary>
    public static string? Allowed(string method, string url, string? body) => Allowed(method, url, body, null);

    /// <summary>As above; and with <paramref name="synced"/>, an edit is only to a playlist this
    /// sync has read or made (<see cref="Playlists"/>).</summary>
    public static string? Allowed(string method, string url, string? body, Playlists? synced)
    {
        if (Allowed(method, url) is { } why) return why;
        var call = new Uri(url).AbsolutePath;
        if (call.EndsWith("/playlist/create", StringComparison.Ordinal)) return CreateAllowed(body);
        if (call.EndsWith("/browse/edit_playlist", StringComparison.Ordinal)) return EditAllowed(body, synced);
        if (call.EndsWith("/browse", StringComparison.Ordinal)) return BrowseAllowed(body);
        return null;
    }

    /// <summary>What a sync reads (the server's ytmusic.py, through ytmusicapi 1.12.3): the
    /// library's playlists, the uploads (in an order: "params"), and a playlist (VL and its id),
    /// each page after the first by a continuation - in the address with the same body
    /// (library, uploads), or as the body itself, with no browseId (a playlist's songs).</summary>
    public static readonly HashSet<string> Reads = ["FEmusic_liked_playlists", "FEmusic_library_privately_owned_tracks"];

    /// <summary>Liked Music and saved episodes: not playlists a sync reads or changes
    /// (ytmusic.py SPECIAL).</summary>
    public static readonly HashSet<string> NotPlaylists = ["LM", "SE"];

    static readonly HashSet<string> BrowseKeys = ["context", "browseId", "params", "continuation"];

    /// <summary>A playlist's id as YouTube Music has them: letters, digits, - and _.</summary>
    static bool PlaylistId(string? id) =>
        id is { Length: >= 2 and <= 200 } && id.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_');

    static string? BrowseAllowed(string? body)
    {
        if (Json(body) is not { } b) return "a browse that isn't JSON";
        foreach (var (k, _) in b)
            if (!BrowseKeys.Contains(k)) return $"a browse with {k} in it isn't a sync's";
        var id = Text(b["browseId"]);
        if (id is null)
            return b.ContainsKey("browseId") || b.ContainsKey("params") || Text(b["continuation"]) is not { Length: > 0 }
                ? "a browse with nothing a sync reads" : null;              // (a playlist's next page)
        if (b.ContainsKey("continuation")) return "a browse that's both a page and the next one";
        if (Reads.Contains(id))
            return b.ContainsKey("params") && id != "FEmusic_library_privately_owned_tracks" ? $"{id} is read as it is" : null;
        if (b.ContainsKey("params")) return "a playlist is read as it is";
        if (id.StartsWith("VL", StringComparison.Ordinal) && PlaylistId(id[2..]))
            return NotPlaylists.Contains(id[2..]) ? $"{id[2..]} isn't a playlist a sync reads" : null;
        return $"{id} isn't something a sync reads";
    }

    /// <summary>The playlist a browse reads (VL and its id), or null.</summary>
    static string? ReadOf(string? body) =>
        Json(body) is { } b && Text(b["browseId"]) is { } id && id.StartsWith("VL", StringComparison.Ordinal) && PlaylistId(id[2..]) ? id[2..] : null;

    /// <summary>
    /// The playlists a sync is working on: each one read (browse, VL and its id) or made
    /// (playlist/create) through this app, for a while after. An edit (browse/edit_playlist) is
    /// only made to one of these (audit 2026-11-27): a sync always reads a playlist before it
    /// changes it, or has just made it. So a call to change any other playlist of theirs - a
    /// fault in the server's sync, say - is refused. (It can't tell a server that reads a
    /// playlist first in order to change it from a sync: only this computer could, and it
    /// doesn't know which playlists the person syncs.)
    /// </summary>
    public sealed class Playlists
    {
        /// <summary>How long after it was last read or made a playlist can be changed.</summary>
        public static TimeSpan Keep = TimeSpan.FromHours(2);
        readonly Dictionary<string, DateTime> _at = new(StringComparer.Ordinal);
        readonly object _lock = new();

        public void Note(string id)
        {
            lock (_lock)
            {
                _at[id] = DateTime.UtcNow;
                if (_at.Count > 2000)                               // (old ones let go)
                    foreach (var old in _at.Where(x => DateTime.UtcNow - x.Value >= Keep).Select(x => x.Key).ToList())
                        _at.Remove(old);
            }
        }

        public bool Has(string id)
        {
            lock (_lock) return _at.TryGetValue(id, out var at) && DateTime.UtcNow - at < Keep;
        }
    }

    /// <summary>The playlists this app's syncs work on (AnswerAsync's, unless it's given others).</summary>
    public static readonly Playlists Synced = new();

    /// <summary>A body as JSON, or null if it isn't - or isn't plain (<see cref="Plain"/>).</summary>
    static JsonObject? Json(string? body)
    {
        try { return JsonNode.Parse(body ?? "") is JsonObject o && Plain(o) ? o : null; }
        catch (System.Text.Json.JsonException) { return null; }
    }

    /// <summary>Has no object in this the same name twice, however deep? One that has is never
    /// passed on: what's checked here might not be the one YouTube Music goes by. (And .NET 8
    /// only finds out when the object is first looked into, throwing ArgumentException from
    /// there - which once got past AnswerAsync's callers and ended the relay until the app was
    /// started again, 2026-11-27. So everything is looked into here, once, first.)</summary>
    static bool Plain(JsonNode? n)
    {
        try
        {
            if (n is JsonObject o)
            {
                var names = new HashSet<string>(StringComparer.Ordinal);
                foreach (var (k, v) in o)
                    if (!names.Add(k) || !Plain(v)) return false;
            }
            else if (n is JsonArray a)
            {
                foreach (var v in a)
                    if (!Plain(v)) return false;
            }
            return true;
        }
        catch (ArgumentException) { return false; }
    }

    /// <summary>What playlist/create is sent with by a sync (ytmusic.py create_playlist, through
    /// ytmusicapi 1.12.3), and nothing else: not "sourcePlaylistId" or "videoIds", and not another
    /// spelling of one of these ("privacy_status") that YouTube Music might take and this
    /// wouldn't have looked at.</summary>
    static readonly HashSet<string> CreateKeys = ["context", "title", "description", "privacyStatus"];

    static readonly HashSet<string> EditKeys = ["context", "playlistId", "actions"];

    /// <summary>What each of a sync's changes is sent with, beside "action" (ytmusic.py's
    /// update_playlist, add, remove and move, through ytmusicapi 1.12.3).</summary>
    static readonly Dictionary<string, HashSet<string>> ActionKeys = new()
    {
        ["ACTION_SET_PLAYLIST_NAME"] = ["playlistName"],
        ["ACTION_SET_PLAYLIST_DESCRIPTION"] = ["playlistDescription"],
        ["ACTION_ADD_VIDEO"] = ["addedVideoId", "dedupeOption"],
        ["ACTION_REMOVE_VIDEO"] = ["setVideoId", "removedVideoId"],
        ["ACTION_MOVE_VIDEO_BEFORE"] = ["setVideoId", "movedSetVideoIdSuccessor"],
        ["ACTION_SET_PLAYLIST_PRIVACY"] = ["playlistPrivacy"],
    };

    static string? Text(JsonNode? n) => n is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;

    static string? CreateAllowed(string? body)
    {
        if (Json(body) is not { } b) return "a playlist/create that isn't JSON";
        if (Text(b["privacyStatus"]) != "PRIVATE") return "only private playlists are made";
        if (b.ContainsKey("sourcePlaylistId")) return "a sync doesn't copy another playlist";
        foreach (var (k, _) in b)
            if (!CreateKeys.Contains(k)) return $"a playlist/create with {k} in it isn't a sync's";
        return null;
    }

    static string? EditAllowed(string? body, Playlists? synced)
    {
        if (Json(body) is not { } b) return "a browse/edit_playlist that isn't JSON";
        if (b["actions"] is not JsonArray acts) return "a browse/edit_playlist with no actions";
        foreach (var (k, _) in b)
            if (!EditKeys.Contains(k)) return $"a browse/edit_playlist with {k} in it isn't a sync's";
        if (synced is not null)
        {
            var pid = Text(b["playlistId"]);
            if (pid is not null && pid.StartsWith("VL", StringComparison.Ordinal)) pid = pid[2..];
            if (!PlaylistId(pid)) return "an edit that doesn't say which playlist";
            if (NotPlaylists.Contains(pid!)) return $"{pid} isn't a playlist a sync changes";
            if (!synced.Has(pid!)) return $"playlist {pid} hasn't been read or made by this sync, so it isn't changed";
        }
        foreach (var a in acts)
        {
            var act = a is JsonObject o ? Text(o["action"]) : null;
            if (act is null || !EditActions.Contains(act)) return $"{act ?? "an odd action"} isn't something a sync does";
            if (act == "ACTION_SET_PLAYLIST_PRIVACY" && Text(a!["playlistPrivacy"]) != "PRIVATE")
                return "a playlist is only ever made private";
            foreach (var (k, _) in (JsonObject)a!)
                if (k != "action" && !ActionKeys[act].Contains(k)) return $"{act} with {k} in it isn't a sync's";
        }
        return null;
    }

    /// <summary>Is this address a call a sync makes? Null if so, or why not (what's in it is
    /// checked by the overload with the body).</summary>
    public static string? Allowed(string method, string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var u)) return "not an address";
        var real = new Uri(YouTubeMusic);
        if (u.Scheme != real.Scheme || !string.Equals(u.Host, real.Host, StringComparison.OrdinalIgnoreCase) || !u.IsDefaultPort)
            return $"not YouTube Music ({u.Host})";
        if (!string.IsNullOrEmpty(u.UserInfo)) return "not a plain address";
        if (method == "GET")
            // its page: what a visitor id is read from (and what a browser sitting on it renews)
            return u.AbsolutePath == "/" ? null : $"only YouTube Music's page is read, not {u.AbsolutePath}";
        if (method != "POST") return $"no {method} calls";
        const string api = "/youtubei/v1/";
        if (!u.AbsolutePath.StartsWith(api, StringComparison.Ordinal)) return $"not a YouTube Music call ({u.AbsolutePath})";
        var call = u.AbsolutePath[api.Length..];
        return Calls.Contains(call) ? null : $"{call} isn't something a sync does";
    }

    /// <summary>
    /// Make one of the server's calls, signed with <paramref name="session"/>, and the answer to
    /// hand back ({"id", "status", "reason", "text", "type"}, or "refused": true). Cookies Google
    /// rotates on the way are kept in the session; <paramref name="rotated"/> is told, so they can
    /// be saved. <paramref name="synced"/>: the playlists edits may be made to (<see cref="Synced"/>
    /// unless given), noted here as each is read or made.
    /// </summary>
    public static async Task<JsonObject> AnswerAsync(JsonObject job, YtmSession session, HttpClient http,
                                                     Action? rotated = null, CancellationToken ct = default,
                                                     Playlists? synced = null)
    {
        synced ??= Synced;
        var id = Id(job);
        if (!Plain(job))
            return new JsonObject { ["id"] = id, ["status"] = 403, ["refused"] = true, ["reason"] = "Refused: a call with the same name in it twice" };
        var method = (job["method"]?.GetValue<string>() ?? "").ToUpperInvariant();
        var url = job["url"]?.GetValue<string>() ?? "";
        var body = method == "POST" ? job["body"]?.GetValue<string>() : null;
        if (Allowed(method, url, body, synced) is { } why)
            return new JsonObject { ["id"] = id, ["status"] = 403, ["refused"] = true, ["reason"] = "Refused: " + why };

        var to = Endpoints.Origin.TrimEnd('/') + new Uri(url).PathAndQuery;
        using var req = new HttpRequestMessage(method == "GET" ? HttpMethod.Get : HttpMethod.Post, to);
        string? type = null;
        foreach (var (k, v) in job["headers"] as JsonObject ?? [])
        {
            if (!PassOn.Contains(k) || v is null) continue;
            var value = v.ToString();
            if (value.IndexOfAny(['\r', '\n']) >= 0) continue;
            if (k.Equals("content-type", StringComparison.OrdinalIgnoreCase)) type = value;
            else req.Headers.TryAddWithoutValidation(k, value);
        }
        if (method == "POST")
        {
            req.Content = new StringContent(job["body"]?.GetValue<string>() ?? "", Encoding.UTF8);
            req.Content.Headers.Remove("Content-Type");
            req.Content.Headers.TryAddWithoutValidation("Content-Type", type ?? "application/json");
        }
        session.Sign(req);

        using var r = await http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
        if (session.Absorb(YtmSession.SetCookies(r))) rotated?.Invoke();
        var answer = new JsonObject
        {
            ["id"] = id, ["status"] = (int)r.StatusCode, ["reason"] = r.ReasonPhrase ?? "",
            ["type"] = r.Content.Headers.ContentType?.ToString() ?? "",
        };
        var text = r.Content.Headers.ContentLength is > Most ? null : await r.Content.ReadAsStringAsync(ct);
        if (text is null || text.Length > Most)
        {
            answer["status"] = (int)HttpStatusCode.BadGateway;
            text = "";
        }
        answer["text"] = text;
        // (what this sync is working on: a playlist read, or one made)
        if (r.IsSuccessStatusCode && method == "POST")
        {
            var call = new Uri(url).AbsolutePath;
            if (call.EndsWith("/browse", StringComparison.Ordinal) && ReadOf(body) is { } read) synced.Note(read);
            else if (call.EndsWith("/playlist/create", StringComparison.Ordinal)
                     && Json(text) is { } made && Text(made["playlistId"]) is { } pid && PlaylistId(pid))
                synced.Note(pid);
        }
        return answer;
    }
}

/// <summary>How the relay is going, for a front end to show.</summary>
/// <param name="Connected">Is StormAmp asking it for calls now?</param>
/// <param name="Served">Calls made for StormAmp since the app started.</param>
/// <param name="Refused">Calls refused (not ones a sync makes): should always be 0.</param>
/// <param name="Note">Why it isn't connected, if it isn't.</param>
public sealed record RelayStatus(bool Connected, int Served, int Refused, string? Note);
