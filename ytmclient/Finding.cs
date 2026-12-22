using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace StormAmp.YtmClient;

/// <summary>One of the person's uploads, as YouTube Music lists it. The id is its videoId, which
/// is what a playlist is made of - it's the whole point of looking: without it StormAmp can't put
/// the song in the playlist copy.</summary>
public sealed record UploadRow(string Id, string Title, string Artist, string Album, long Duration);

/// <summary>
/// Finding an upload again once it's sent. YouTube Music takes a while to process a file, and
/// only afterwards does it appear - under the file's own tags, which can differ from what Plex
/// says. So this gathers the candidates (a search of the person's uploads, and the newest ones
/// listed, because a fresh upload shows in the list before the search catches up) and hands the
/// likely-looking ones to StormAmp's server, which does the real matching with the same code it
/// uses for its own uploads. Nothing is decided here; this only gathers.
///
/// It speaks YouTube Music's own web API (youtubei), the same one ytmusicapi speaks. The two
/// requests and their "params" are taken from ytmusicapi (search scope uploads, and the library
/// browse with recently_added order).
/// </summary>
public static class Finding
{
    public const string UploadsBrowseId = "FEmusic_library_privately_owned_tracks";
    public const string RecentlyAdded = "ggMGKgQIABAB";        // (ytmusicapi: prepare_order_params)
    public const string UploadsScope = "agIYAw%3D%3D";         // (ytmusicapi: get_search_params)

    static JsonObject Context() => new()
    {
        ["context"] = new JsonObject
        {
            ["client"] = new JsonObject
            {
                ["clientName"] = "WEB_REMIX",
                ["clientVersion"] = "1." + DateTime.UtcNow.ToString("yyyyMMdd") + ".01.00",
                ["hl"] = "en",
            },
            ["user"] = new JsonObject(),
        },
    };

    static async Task<JsonNode?> CallAsync(HttpClient http, YtmSession session, string what, JsonObject body,
                                           CancellationToken ct)
    {
        using var req = new HttpRequestMessage(HttpMethod.Post, $"{Endpoints.Origin}/youtubei/v1/{what}?prettyPrint=false");
        session.Sign(req);
        req.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
        using var r = await http.SendAsync(req, ct);
        if ((int)r.StatusCode is 401 or 403)
            throw new YtmSignedOutException($"YouTube Music wouldn't say what's been uploaded ({(int)r.StatusCode}): sign in again");
        if (!r.IsSuccessStatusCode)
            throw new YtmException($"YouTube Music answered {(int)r.StatusCode} when asked for the uploads");
        var text = await r.Content.ReadAsStringAsync(ct);
        try { return JsonNode.Parse(text); }
        catch (JsonException) { throw new YtmException("YouTube Music sent back something that isn't an answer when asked for the uploads"); }
    }

    /// <summary>The person's uploads, newest first (one request; only the first page, which is
    /// where anything just sent will be).</summary>
    public static async Task<List<UploadRow>> NewestAsync(HttpClient http, YtmSession session, CancellationToken ct = default)
    {
        var body = Context();
        body["browseId"] = UploadsBrowseId;
        body["params"] = RecentlyAdded;
        return Rows(await CallAsync(http, session, "browse", body, ct));
    }

    /// <summary>The person's uploads matching a search.</summary>
    public static async Task<List<UploadRow>> SearchAsync(HttpClient http, YtmSession session, string query,
                                                          CancellationToken ct = default)
    {
        var body = Context();
        body["query"] = query.Length > 200 ? query[..200] : query;
        body["params"] = UploadsScope;
        return Rows(await CallAsync(http, session, "search", body, ct));
    }

    // ---------------------------------------------------------------- reading the answer
    /// <summary>
    /// Every song in an answer. YouTube Music's answers are deeply nested and it moves things
    /// around, so rather than walking a fixed path this picks out every
    /// musicResponsiveListItemRenderer - the shape one row of a list is - wherever it sits.
    /// A row's columns are its title, then its artist, album and length in some order, so the
    /// length is told by looking like one ("3:45") and the rest taken in the order they came.
    /// </summary>
    public static List<UploadRow> Rows(JsonNode? answer)
    {
        var rows = new List<UploadRow>();
        var seen = new HashSet<string>();
        foreach (var item in Each(answer, "musicResponsiveListItemRenderer"))
        {
            var id = First(item, "videoId");
            if (string.IsNullOrEmpty(id) || !seen.Add(id)) continue;
            var cols = Columns(item);
            var title = cols.Count > 0 ? cols[0] : "";
            if (title.Length == 0) continue;
            string artist = "", album = "";
            long ms = 0;
            foreach (var text in cols.Skip(1))
            {
                if (Length(text) is { } secs) { ms = secs * 1000; continue; }
                if (artist.Length == 0) { artist = text; continue; }
                if (album.Length == 0) album = text;
            }
            rows.Add(new UploadRow(id, title, artist, album, ms));
        }
        return rows;
    }

    /// <summary>A row's columns as text: each flex column's runs joined, blanks and the bullet
    /// separators left out.</summary>
    static List<string> Columns(JsonNode item)
    {
        var cols = new List<string>();
        if (item["flexColumns"] is not JsonArray flex) return cols;
        foreach (var col in flex)
        {
            if (col?["musicResponsiveListItemFlexColumnRenderer"]?["text"]?["runs"] is not JsonArray runs) continue;
            var text = string.Concat(runs.Select(r => r?["text"]?.GetValue<string>() ?? ""))
                .Replace("•", " ").Trim();
            if (text.Length > 0) cols.Add(text);
        }
        return cols;
    }

    /// <summary>"3:45" or "1:02:03" in seconds, or null if it isn't a length.</summary>
    public static long? Length(string text)
    {
        var parts = text.Split(':');
        if (parts.Length is < 2 or > 3) return null;
        long secs = 0;
        foreach (var p in parts)
        {
            if (p.Length is 0 or > 2 || !p.All(char.IsAsciiDigit)) return null;
            secs = secs * 60 + long.Parse(p);
        }
        return secs;
    }

    /// <summary>Every object under <paramref name="node"/> held by a property called
    /// <paramref name="name"/>, however deep.</summary>
    static IEnumerable<JsonObject> Each(JsonNode? node, string name)
    {
        switch (node)
        {
            case JsonObject o:
                foreach (var (key, value) in o)
                {
                    if (key == name && value is JsonObject hit) yield return hit;
                    foreach (var x in Each(value, name)) yield return x;
                }
                break;
            case JsonArray a:
                foreach (var value in a)
                    foreach (var x in Each(value, name)) yield return x;
                break;
        }
    }

    /// <summary>The first string value of a property called <paramref name="name"/>, however deep.</summary>
    static string? First(JsonNode? node, string name)
    {
        switch (node)
        {
            case JsonObject o:
                foreach (var (key, value) in o)
                {
                    if (key == name && value is JsonValue v && v.TryGetValue<string>(out var s)) return s;
                    if (First(value, name) is { } found) return found;
                }
                break;
            case JsonArray a:
                foreach (var value in a)
                    if (First(value, name) is { } found) return found;
                break;
        }
        return null;
    }

    // ---------------------------------------------------------------- the shortlist
    /// <summary>
    /// The uploads worth sending to StormAmp for a song just uploaded: ones whose title looks
    /// like the song's (or the file's own title, which is what YouTube Music shows it by). Only
    /// these are sent, not the whole of what the person has uploaded - the server has no business
    /// knowing about uploads it didn't ask for.
    /// </summary>
    public static List<UploadRow> Shortlist(IEnumerable<UploadRow> rows, params string?[] titles)
    {
        var want = titles.Where(t => !string.IsNullOrWhiteSpace(t)).Select(Plain).Where(t => t.Length > 0).ToArray();
        if (want.Length == 0) return [];
        return rows.Where(r =>
        {
            var got = Plain(r.Title);
            return got.Length > 0 && want.Any(w => got == w || got.Contains(w) || w.Contains(got));
        }).ToList();
    }

    /// <summary>A title with the fiddly bits taken out, for a loose comparison only: the real
    /// matching is the server's (musicservices.sent_upload).</summary>
    public static string Plain(string? text)
    {
        var sb = new StringBuilder();
        foreach (var c in (text ?? "").ToLowerInvariant())
            if (char.IsLetterOrDigit(c)) sb.Append(c);
        return sb.ToString();
    }
}
