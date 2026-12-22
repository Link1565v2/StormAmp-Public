using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace StormAmp.YtmClient;

/// <summary>A song StormAmp would like uploaded: one in a playlist being copied that YouTube
/// Music hasn't got. The id is Plex's (its ratingKey), which is what StormAmp calls it.</summary>
public sealed record PendingSong(string RatingKey, string Title, string Artist, string Album, long Duration)
{
    public string Describe => Artist.Length > 0 ? $"{Title} / {Artist}" : Title;
}

/// <summary>The file StormAmp handed over for a song, and the tags it carries (YouTube Music shows
/// an upload by the file's own tags, which can differ from what Plex says).</summary>
public sealed record SongFile(string Path, string Name, string Title, string Artist);

/// <summary>
/// The StormAmp server's side of uploads-from-this-computer. Three things are asked of it and
/// nothing is told to it about the sign-in: what should be uploaded, the file for one of them,
/// and - once YouTube Music has it - which upload turned out to be which song, so the playlist
/// copy can use it.
///
/// Signed in as the app's window is (its cookie). Portable on purpose: a Linux front end uses
/// this unchanged.
/// </summary>
/// <param name="handOverBase">Where a sign-in is handed over (<see cref="HandOverAsync"/>), if not
/// <paramref name="baseUrl"/>: the Windows app's web address, while baseUrl may be the server's home
/// address on the local network, plain http (audit 2026-11-27).</param>
public sealed class StormAmpServer(Func<string> baseUrl, Func<string?> cookie, Func<string>? handOverBase = null)
{
    readonly HttpClient _http = new(new SocketsHttpHandler { UseCookies = false, ConnectTimeout = TimeSpan.FromSeconds(10) })
        { Timeout = Timeout.InfiniteTimeSpan };
    // (a sign-in handed over: no redirects followed, so it goes to the address checked and nowhere else)
    readonly HttpClient _handing = new(new SocketsHttpHandler { UseCookies = false, AllowAutoRedirect = false, ConnectTimeout = TimeSpan.FromSeconds(10) })
        { Timeout = Timeout.InfiniteTimeSpan };

    public string Base => baseUrl().TrimEnd('/');

    /// <summary>Where a sign-in would be handed over to now.</summary>
    public string HandOverTo => (handOverBase?.Invoke() ?? baseUrl()).TrimEnd('/');

    /// <summary>A Google sign-in may only go there over https, or plain http to this PC itself (the
    /// server's own rule, app.py /api/ytm/session) - checked here, before it's sent, not by the server
    /// refusing it once it has crossed the network in the open. Null: fine; else why not.</summary>
    public static string? HandOverRefused(string address)
    {
        if (!Uri.TryCreate(address, UriKind.Absolute, out var u)) return "StormAmp's address isn't one this app can use";
        if (u.Scheme == Uri.UriSchemeHttps || (u.Scheme == Uri.UriSchemeHttp && u.IsLoopback)) return null;
        return "Not handed over: StormAmp's web address in this app is plain http, so your Google sign-in would cross "
             + "the network in the open. Set StormAmp's https address in this app first";
    }

    HttpRequestMessage Ask(HttpMethod how, string path, string? at = null)
    {
        var req = new HttpRequestMessage(how, (at ?? Base) + path);
        if (cookie() is { } c) req.Headers.TryAddWithoutValidation("Cookie", c);
        req.Headers.TryAddWithoutValidation("User-Agent", "StormAmp-YtmClient/1.0");
        // StormAmp refuses any write without this ("Missing X-PPE header"): it's how it tells its own
        // apps from a page on another site, which a browser won't let send a custom header
        req.Headers.TryAddWithoutValidation("X-PPE", "1");
        return req;
    }

    async Task<JsonNode?> SendAsync(HttpRequestMessage req, CancellationToken ct, HttpClient? by = null)
    {
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(TimeSpan.FromSeconds(60));
        using var r = await (by ?? _http).SendAsync(req, cts.Token);
        var text = await r.Content.ReadAsStringAsync(cts.Token);
        if (!r.IsSuccessStatusCode)
        {
            var said = Said(text);
            throw new StormAmpException(r.StatusCode,
                said ?? $"StormAmp answered {(int)r.StatusCode}");
        }
        try { return JsonNode.Parse(text); }
        catch (JsonException) { return null; }
    }

    /// <summary>Any one call to StormAmp, with a JSON body or none.</summary>
    internal async Task<JsonNode?> AskAsync(HttpMethod how, string path, JsonObject? body, CancellationToken ct)
    {
        using var req = Ask(how, path);
        if (body is not null)
            req.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
        return await SendAsync(req, ct);
    }

    /// <summary>What StormAmp said went wrong, out of its answer ({"error": "..."}).</summary>
    static string? Said(string text)
    {
        try { return (JsonNode.Parse(text) as JsonObject)?["error"]?.GetValue<string>(); }
        catch (Exception e) when (e is JsonException or InvalidOperationException or FormatException) { return null; }
    }

    /// <summary>Which way this person chose for uploads, recorded on the server: "pc" (this
    /// computer), "server" (they handed a sign-in over) or "none".</summary>
    public async Task SetWayAsync(string way, CancellationToken ct = default)
    {
        using var req = Ask(HttpMethod.Post, "/api/ytm/way");
        req.Content = new StringContent(new JsonObject { ["way"] = way }.ToJsonString(), Encoding.UTF8, "application/json");
        await SendAsync(req, ct);
    }

    /// <summary>Hand StormAmp this sign-in to keep (the person moved to "Kept by StormAmp"). It
    /// checks it with YouTube Music before keeping it, and refuses it over plain http from
    /// anywhere but its own PC - so this doesn't send it there at all (<see cref="HandOverRefused"/>).
    /// It goes to <see cref="HandOverTo"/>, the web address, never the home one.</summary>
    public async Task HandOverAsync(string cookie, CancellationToken ct = default)
    {
        var to = HandOverTo;
        if (HandOverRefused(to) is { } why) throw new StormAmpException(HttpStatusCode.BadRequest, why);
        using var req = Ask(HttpMethod.Post, "/api/ytm/session", to);
        req.Content = new StringContent(new JsonObject { ["cookie"] = cookie }.ToJsonString(), Encoding.UTF8, "application/json");
        await SendAsync(req, ct, _handing);
    }

    /// <summary>The songs waiting to be uploaded for this person.</summary>
    public async Task<List<PendingSong>> PendingAsync(CancellationToken ct = default)
    {
        using var req = Ask(HttpMethod.Get, "/api/ytm/client/pending");
        var said = await SendAsync(req, ct);
        var songs = new List<PendingSong>();
        foreach (var s in said?["songs"] as JsonArray ?? [])
        {
            var rk = s?["ratingKey"]?.GetValue<string>();
            if (string.IsNullOrEmpty(rk)) continue;
            songs.Add(new PendingSong(rk, Text(s, "title"), Text(s, "artist"), Text(s, "album"),
                                      s?["duration"]?.GetValue<long>() ?? 0));
        }
        return songs;
    }

    static string Text(JsonNode? n, string key) => n?[key]?.GetValue<string>() ?? "";

    /// <summary>
    /// The file to upload for one song, put in <paramref name="folder"/>. StormAmp makes it
    /// ready: a format YouTube Music takes (converting if it has to), under 300 MB, and named
    /// safely. Its tags come back in the answer's headers, because that's what YouTube Music
    /// will show the upload by.
    /// </summary>
    public async Task<SongFile> FetchFileAsync(string ratingKey, string folder, CancellationToken ct = default)
    {
        using var req = Ask(HttpMethod.Get, "/api/ytm/client/file/" + Uri.EscapeDataString(ratingKey));
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(TimeSpan.FromMinutes(30));
        using var r = await _http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, cts.Token);
        if (!r.IsSuccessStatusCode)
            throw new StormAmpException(r.StatusCode, Said(await r.Content.ReadAsStringAsync(cts.Token))
                ?? $"StormAmp wouldn't hand over the file ({(int)r.StatusCode})");
        var name = Head(r, "X-Upload-Name") is { Length: > 0 } n ? n : ratingKey + ".mp3";
        name = Path.GetFileName(name);           // (whatever the header said, it goes in this folder)
        Directory.CreateDirectory(folder);
        var path = Path.Combine(folder, name);
        await using (var inp = await r.Content.ReadAsStreamAsync(cts.Token))
        await using (var outp = new FileStream(path, FileMode.Create, FileAccess.Write))
            await inp.CopyToAsync(outp, cts.Token);
        return new SongFile(path, name, Head(r, "X-Upload-Title") ?? "", Head(r, "X-Upload-Artist") ?? "");
    }

    static string? Head(HttpResponseMessage r, string name) =>
        r.Headers.TryGetValues(name, out var v) || r.Content.Headers.TryGetValues(name, out v)
            ? Unwrap(v.FirstOrDefault()) : null;

    /// <summary>A header value sent as RFC 2047 ("=?utf-8?B?...?="), which is how a title with
    /// anything but plain ASCII in it travels.</summary>
    static string? Unwrap(string? value)
    {
        if (value is null || !value.StartsWith("=?utf-8?B?", StringComparison.OrdinalIgnoreCase) || !value.EndsWith("?=")) return value;
        try { return Encoding.UTF8.GetString(Convert.FromBase64String(value[10..^2])); }
        catch (FormatException) { return value; }
    }

    /// <summary>
    /// A song has been uploaded. The shortlist is the uploads that could be it (title-wise);
    /// StormAmp decides which one it is, with the same matching it uses for its own uploads, and
    /// says whether it managed. False means YouTube Music hasn't finished processing it yet -
    /// ask again in a while.
    /// </summary>
    public async Task<bool> DoneAsync(string ratingKey, SongFile file, IEnumerable<UploadRow> shortlist,
                                      CancellationToken ct = default)
    {
        var rows = new JsonArray();
        foreach (var u in shortlist)
            rows.Add(new JsonObject
            {
                ["id"] = u.Id, ["title"] = u.Title, ["artist"] = u.Artist,
                ["album"] = u.Album, ["duration"] = u.Duration,
            });
        var body = new JsonObject
        {
            ["ratingKey"] = ratingKey,
            ["sent"] = new JsonObject { ["title"] = file.Title, ["artist"] = file.Artist, ["name"] = file.Name },
            ["uploads"] = rows,
        };
        using var req = Ask(HttpMethod.Post, "/api/ytm/client/done");
        req.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
        var said = await SendAsync(req, ct);
        return said?["paired"]?.GetValue<bool>() ?? false;
    }

    /// <summary>A song that couldn't be uploaded, so StormAmp can show why instead of leaving it
    /// looking as though nothing happened.</summary>
    public async Task FailedAsync(string ratingKey, string why, CancellationToken ct = default)
    {
        var body = new JsonObject { ["ratingKey"] = ratingKey, ["error"] = why };
        using var req = Ask(HttpMethod.Post, "/api/ytm/client/failed");
        req.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
        await SendAsync(req, ct);
    }
}

/// <summary>The relay's two calls (see Relay.cs): StormAmp's server hands over a YouTube Music
/// call its sync wants made, and is given the answer.</summary>
public static class RelayCalls
{
    /// <summary>The next call StormAmp wants made, or null if it had none (it holds the question
    /// open for up to 25 seconds first, so this is how often it's asked) - and uploads asked for
    /// from somewhere else (a phone), if there are any: {"rks": [...] or null for every song
    /// waiting}. Saying it takes those is what lets the page offer them.</summary>
    public static async Task<(JsonObject? Job, JsonObject? Upload)> RelayNextAsync(this StormAmpServer server, CancellationToken ct = default)
    {
        var said = await server.AskAsync(HttpMethod.Get, "/api/ytm/relay/next?take=uploads", null, ct);
        return (said?["job"] as JsonObject, said?["upload"] as JsonObject);
    }

    /// <summary>The answer to one of those calls.</summary>
    public static Task RelayAnswerAsync(this StormAmpServer server, JsonObject answer, CancellationToken ct = default) =>
        server.AskAsync(HttpMethod.Post, "/api/ytm/relay/answer", answer, ct);
}

/// <summary>StormAmp's server said no. <see cref="Status"/> is what it answered.</summary>
public sealed class StormAmpException(HttpStatusCode status, string message) : Exception(message)
{
    public HttpStatusCode Status { get; } = status;
}
