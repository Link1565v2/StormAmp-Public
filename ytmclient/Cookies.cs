namespace StormAmp.YtmClient;

/// <summary>
/// A YouTube sign-in as a cookie header, and the three things done to one: reading it, merging
/// in the cookies Google hands back, and throwing away everything that isn't the sign-in.
/// The same rules as the server's ytmusic.py (ROTATE, KEEP, cookies_of, merge_cookies,
/// only_needed): both ends must agree, or a sign-in made here wouldn't be renewable there and
/// the other way round.
/// </summary>
public static class Cookies
{
    /// <summary>The ones Google replaces as a session is used. Nothing rotating is how a lapsed
    /// sign-in is told apart from a live one: the page is served to anyone, signed in or not.</summary>
    public static readonly string[] Rotate = ["SIDCC", "__Secure-1PSIDCC", "__Secure-3PSIDCC"];

    /// <summary>The cookies that are the sign-in itself, and the few YouTube wants alongside.
    /// Anything else a browser had (what was last searched for, settings, the ads cookies) is
    /// left behind rather than kept.</summary>
    public static readonly string[] Keep =
    [
        "SID", "HSID", "SSID", "APISID", "SAPISID", "LOGIN_INFO",
        "__Secure-1PAPISID", "__Secure-3PAPISID", "__Secure-1PSID", "__Secure-3PSID",
        "__Secure-1PSIDTS", "__Secure-3PSIDTS", "VISITOR_INFO1_LIVE", "YSC",
        .. Rotate,
    ];

    /// <summary>What a sign-in can't do without: without these two, uploads are refused.</summary>
    public static readonly string[] Needed = ["SAPISID", "__Secure-3PAPISID"];

    /// <summary>A cookie header read into name/value pairs, in the order it was written. A value
    /// may itself hold "=" (PREF does), so only the first one splits.</summary>
    public static List<KeyValuePair<string, string>> Parse(string? header)
    {
        var got = new List<KeyValuePair<string, string>>();
        foreach (var part in (header ?? "").Split(';'))
        {
            var i = part.IndexOf('=');
            if (i < 0) continue;
            var name = part[..i].Trim();
            if (name.Length == 0) continue;
            got.Add(new(name, part[(i + 1)..].Trim()));
        }
        return got;
    }

    /// <summary>One cookie's value out of a header, or null.</summary>
    public static string? Value(string? header, string name) =>
        Parse(header).Where(kv => kv.Key == name).Select(kv => (string?)kv.Value).LastOrDefault();

    /// <summary>The header written back out.</summary>
    public static string Write(IEnumerable<KeyValuePair<string, string>> got) =>
        string.Join("; ", got.Select(kv => $"{kv.Key}={kv.Value}"));

    /// <summary>The session's cookies with renewed ones in: the old order kept, new names added
    /// at the end, and anything Google didn't mention left as it was. An empty value is ignored
    /// (Google clearing a cookie isn't a renewal).</summary>
    public static string Merge(string? header, IEnumerable<KeyValuePair<string, string>>? fresh)
    {
        var got = Parse(header);
        foreach (var (name, value) in (fresh ?? []).Select(kv => (kv.Key, kv.Value)))
        {
            if (string.IsNullOrEmpty(name) || string.IsNullOrEmpty(value)) continue;
            var at = got.FindIndex(kv => kv.Key == name);
            if (at >= 0) got[at] = new(name, value);
            else got.Add(new(name, value));
        }
        return Write(got);
    }

    /// <summary>The sign-in cookies out of a whole browser's worth, in the order they came.</summary>
    public static string OnlyNeeded(string? header) =>
        Write(Parse(header).Where(kv => Keep.Contains(kv.Key)));

    /// <summary>What <see cref="Needed"/> cookies a header hasn't got (empty: it has them all).</summary>
    public static string[] Missing(string? header)
    {
        var got = Parse(header).Select(kv => kv.Key).ToHashSet();
        return Needed.Where(n => !got.Contains(n)).ToArray();
    }

    /// <summary>Did any of <see cref="Rotate"/> come back? (that, and not the page itself, is
    /// what says a session is still signed in)</summary>
    public static bool Rotated(IEnumerable<KeyValuePair<string, string>> fresh) =>
        fresh.Any(kv => Rotate.Contains(kv.Key) && !string.IsNullOrEmpty(kv.Value));
}
