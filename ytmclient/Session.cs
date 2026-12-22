using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace StormAmp.YtmClient;

/// <summary>Where this talks to. Settable so a test can point it at a stand-in server
/// (ytmclient/selftest) instead of Google.</summary>
public static class Endpoints
{
    public static string Origin { get; set; } = "https://music.youtube.com";
    public static string UploadStart { get; set; } = "https://upload.youtube.com/upload/usermusic/http?authuser=0";

    /// <summary>What the requests say they are: a current desktop browser, so YouTube serves the
    /// signed-in page, and matching what the sign-in window would have reported.</summary>
    public const string Agent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
                                + "Chrome/131.0.0.0 Safari/537.36";
}

/// <summary>
/// One person's signed-in YouTube Music session, as cookies, on their own computer. It never
/// leaves this machine: StormAmp's server is told what was uploaded, never how.
///
/// Two things are done with it. Keeping it alive: asking music.youtube.com for its page hands
/// back the cookies Google rotates, which is the whole of what a browser sitting on that page
/// renews - so no browser need stay open (the server does the same, ytmusic.renew_fetch).
/// And proving who it is on each request: YouTube wants a SAPISIDHASH header, worked out afresh
/// each time from the current second and one of the cookies.
/// </summary>
public sealed class YtmSession(string cookie)
{
    /// <summary>The cookie header, sign-in cookies only.</summary>
    public string Cookie { get; private set; } = Cookies.OnlyNeeded(cookie);

    /// <summary>The account's name, if the page said (best effort: Google doesn't promise to put
    /// it there, so an empty one means "not known", never "not signed in").</summary>
    public string Account { get; private set; } = "";

    /// <summary>When the cookies were last renewed (UTC), or null.</summary>
    public DateTimeOffset? RenewedAt { get; private set; }

    /// <summary>What a sign-in can't do without, missing (empty: usable).</summary>
    public string[] Missing => Cookies.Missing(Cookie);

    // ---------------------------------------------------------------- the authorization header
    /// <summary>
    /// YouTube's own way of signing a request from a browser session: SHA-1 of
    /// "&lt;unix seconds&gt; &lt;SAPISID&gt; &lt;origin&gt;", sent as "SAPISIDHASH &lt;seconds&gt;_&lt;hex&gt;".
    /// The cookie used is __Secure-3PAPISID (SAPISID is the same value, and stands in if the
    /// other isn't there). Works out a fresh one each call: YouTube refuses an old timestamp.
    /// </summary>
    public static string Authorization(string cookie, string origin, long? seconds = null)
    {
        var sapisid = Cookies.Value(cookie, "__Secure-3PAPISID") ?? Cookies.Value(cookie, "SAPISID")
            ?? throw new YtmException("This sign-in hasn't the cookie YouTube needs to upload (__Secure-3PAPISID): sign in again");
        var when = (seconds ?? DateTimeOffset.UtcNow.ToUnixTimeSeconds()).ToString(CultureInfo.InvariantCulture);
        var hex = Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes($"{when} {sapisid} {origin}"))).ToLowerInvariant();
        return $"SAPISIDHASH {when}_{hex}";
    }

    public string Authorization() => Authorization(Cookie, Endpoints.Origin);

    /// <summary>The headers a signed-in YouTube Music web session sends.</summary>
    public void Sign(HttpRequestMessage req)
    {
        req.Headers.TryAddWithoutValidation("cookie", Cookie);
        req.Headers.TryAddWithoutValidation("authorization", Authorization());
        req.Headers.TryAddWithoutValidation("user-agent", Endpoints.Agent);
        req.Headers.TryAddWithoutValidation("accept-language", "en-US,en;q=0.9");
        req.Headers.TryAddWithoutValidation("origin", Endpoints.Origin);
        req.Headers.TryAddWithoutValidation("x-origin", Endpoints.Origin);
        req.Headers.TryAddWithoutValidation("x-goog-authuser", "0");
    }

    // ---------------------------------------------------------------- staying signed in
    /// <summary>
    /// Ask YouTube Music for its page and keep whatever cookies it hands back. True if it did
    /// rotate something (so the sign-in is live); false if it rotated nothing, which is how a
    /// lapsed sign-in looks - the page is served to anyone, so what tells them apart is whether
    /// Google bothers. Only reads: it asks for a page, nothing else.
    /// </summary>
    public async Task<bool> RenewAsync(HttpClient http, CancellationToken ct = default)
    {
        using var req = new HttpRequestMessage(HttpMethod.Get, Endpoints.Origin + "/");
        req.Headers.TryAddWithoutValidation("cookie", Cookie);
        req.Headers.TryAddWithoutValidation("user-agent", Endpoints.Agent);
        req.Headers.TryAddWithoutValidation("accept-language", "en-US,en;q=0.9");
        using var r = await http.SendAsync(req, ct);
        if (!r.IsSuccessStatusCode)
            throw new YtmException($"YouTube Music answered {(int)r.StatusCode} when renewing the sign-in");
        var fresh = SetCookies(r);
        if (!Cookies.Rotated(fresh)) return false;
        Cookie = Cookies.OnlyNeeded(Cookies.Merge(Cookie, fresh));
        RenewedAt = DateTimeOffset.UtcNow;
        var body = await r.Content.ReadAsStringAsync(ct);
        // the account's name, if the page happens to carry it (it isn't promised: an empty name
        // means "not known", never "not signed in")
        var name = System.Text.RegularExpressions.Regex.Match(body, @"""accountName""\s*:\s*""(?<n>[^""]{1,120})""");
        if (name.Success)
        {
            var raw = name.Groups["n"].Value;
            try { Account = System.Text.Json.JsonSerializer.Deserialize<string>('"' + raw + '"') ?? ""; }
            catch (System.Text.Json.JsonException) { Account = raw; }
        }
        return true;
    }

    /// <summary>Keep what Google handed back with an answer (it rotates a few cookies as a session
    /// is used, and the next call has to carry the new ones). True if anything changed, so the
    /// caller knows to keep the new cookies.</summary>
    public bool Absorb(IEnumerable<KeyValuePair<string, string>> fresh)
    {
        var merged = Cookies.OnlyNeeded(Cookies.Merge(Cookie, fresh));
        if (merged == Cookie || Cookies.Missing(merged).Length > 0) return false;
        Cookie = merged;
        if (Cookies.Rotated(fresh)) RenewedAt = DateTimeOffset.UtcNow;
        return true;
    }

    /// <summary>The name=value of each Set-Cookie an answer carried (its other bits - Path,
    /// Secure, Expires - say nothing we keep).</summary>
    public static List<KeyValuePair<string, string>> SetCookies(HttpResponseMessage r)
    {
        var out_ = new List<KeyValuePair<string, string>>();
        if (!r.Headers.TryGetValues("Set-Cookie", out var lines)) return out_;
        foreach (var line in lines)
        {
            var first = line.Split(';')[0];
            var i = first.IndexOf('=');
            if (i <= 0) continue;
            out_.Add(new(first[..i].Trim(), first[(i + 1)..].Trim()));
        }
        return out_;
    }
}

/// <summary>Something YouTube Music (or this code's reading of it) wouldn't do. The message is
/// meant to be shown to the person as it is.</summary>
public class YtmException(string message) : Exception(message);
