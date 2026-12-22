using System.Net;
using System.Text.Json.Nodes;

namespace StormAmpPlayer;

/// <summary>The app's own questions to StormAmp (notifications, new releases, updates), signed in as the page is
/// (its cookie). Throws HttpRequestException (with the status, if there was one) when it can't get an answer.</summary>
public sealed class ServerApi(Func<string> baseUrl, Func<bool, string?> cookie)
{
    readonly HttpClient _http = new(new SocketsHttpHandler { UseCookies = false, ConnectTimeout = TimeSpan.FromSeconds(10) })
        { Timeout = Timeout.InfiniteTimeSpan };

    public string Base => baseUrl();

    public async Task<JsonNode?> Get(string path, CancellationToken ct = default)
    {
        for (int k = 0; ; k++)
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, Base + path);
            var c = cookie(k > 0); if (c != null) req.Headers.Add("Cookie", c);
            req.Headers.UserAgent.ParseAdd("StormAmp-Windows/1.0");
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            cts.CancelAfter(TimeSpan.FromSeconds(20));
            using var r = await _http.SendAsync(req, cts.Token);
            if (r.StatusCode == HttpStatusCode.Unauthorized && k == 0) continue;   // (the cookie read afresh: once)
            if (!r.IsSuccessStatusCode) throw new HttpRequestException($"HTTP {(int)r.StatusCode}", null, r.StatusCode);
            return JsonNode.Parse(await r.Content.ReadAsStringAsync(cts.Token));
        }
    }

    /// <summary>A file to <paramref name="to"/>, carrying on from what's there (Range); <paramref name="progress"/>: bytes so far.</summary>
    public async Task Download(string path, string to, Action<long> progress, CancellationToken ct = default)
    {
        long had = File.Exists(to) ? new FileInfo(to).Length : 0;
        HttpResponseMessage r;
        for (; ; )
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, Base + path);
            var c = cookie(false); if (c != null) req.Headers.Add("Cookie", c);
            if (had > 0) req.Headers.Range = new System.Net.Http.Headers.RangeHeaderValue(had, null);
            r = await _http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
            // (audit 4 Dec: what's there is already the whole file, or more than it: the server answers 416 to
            // "carry on from the end", and every later try said "HTTP 416". Asked for again from the start, once.)
            if (r.StatusCode != HttpStatusCode.RequestedRangeNotSatisfiable || had == 0) break;
            r.Dispose();
            had = 0;
        }
        using var _r = r;
        if (!r.IsSuccessStatusCode) throw new HttpRequestException($"HTTP {(int)r.StatusCode}", null, r.StatusCode);
        bool resumed = had > 0 && r.StatusCode == HttpStatusCode.PartialContent && r.Content.Headers.ContentRange?.From == had;
        await using var inp = await r.Content.ReadAsStreamAsync(ct);
        await using var outp = new FileStream(to, resumed ? FileMode.Append : FileMode.Create, FileAccess.Write);
        long n = resumed ? had : 0;
        var buf = new byte[1 << 16];
        int k;
        while ((k = await inp.ReadAsync(buf, ct)) > 0) { await outp.WriteAsync(buf.AsMemory(0, k), ct); n += k; progress(n); }
    }

    /// <summary>A small file's bytes (a cover).</summary>
    public async Task<byte[]> GetBytes(string path, CancellationToken ct = default)
    {
        using var req = new HttpRequestMessage(HttpMethod.Get, Base + path);
        var c = cookie(false); if (c != null) req.Headers.Add("Cookie", c);
        req.Headers.UserAgent.ParseAdd("StormAmp-Windows/1.0");
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(TimeSpan.FromSeconds(60));
        using var r = await _http.SendAsync(req, cts.Token);
        if (!r.IsSuccessStatusCode) throw new HttpRequestException($"HTTP {(int)r.StatusCode}", null, r.StatusCode);
        return await r.Content.ReadAsByteArrayAsync(cts.Token);
    }

    /// <summary>A file sent (POST, its bytes as they are): the answer's JSON, or with <paramref name="to"/> the answer
    /// written there. A refusal throws HttpRequestException with what the server said (its "error").</summary>
    public async Task<JsonNode?> PostFile(string path, string file, string? to, CancellationToken ct = default)
    {
        await using var inp = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read, 1 << 16, true);
        using var req = new HttpRequestMessage(HttpMethod.Post, Base + path) { Content = new StreamContent(inp, 1 << 16) };
        req.Content.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue("audio/flac");
        req.Content.Headers.ContentLength = inp.Length;
        var c = cookie(false); if (c != null) req.Headers.Add("Cookie", c);
        req.Headers.UserAgent.ParseAdd("StormAmp-Windows/1.0");
        // (audit 18 Dec: the server refuses anything but a GET without this - app.py _guard, "Missing X-PPE header" -
        // so every track sent to the library or to be made into another format failed)
        req.Headers.Add("X-PPE", "1");
        using var r = await _http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
        if (!r.IsSuccessStatusCode)
        {
            string said = $"HTTP {(int)r.StatusCode}";
            try { said = JsonNode.Parse(await r.Content.ReadAsStringAsync(ct))?["error"]?.GetValue<string>() ?? said; } catch (Exception e) when (e is System.Text.Json.JsonException or InvalidOperationException) { }
            throw new HttpRequestException(said, null, r.StatusCode);
        }
        if (to == null) return JsonNode.Parse(await r.Content.ReadAsStringAsync(ct));
        await using var body = await r.Content.ReadAsStreamAsync(ct);
        await using var outp = new FileStream(to, FileMode.Create, FileAccess.Write);
        await body.CopyToAsync(outp, ct);
        return null;
    }
}
