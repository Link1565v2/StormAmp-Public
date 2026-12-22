using System.Net.NetworkInformation;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace StormAmpPlayer;

/// <summary>
/// The server's home address (2026-11-13), as the Android app's (Server.kt home/atHome): e.g. http://192.168.1.10:8765,
/// used instead of the web address for the music (MainForm proxies the page's audio there) and for downloads while it
/// answers, so songs come straight over the home network rather than out to the internet and back. The page itself stays
/// at the web address (its sign-in, settings and downloads list are that address's). Checked when the app starts, when
/// the network changes, and 15 s after it last didn't answer; a request there that can't connect goes back to the web.
/// </summary>
public sealed class Home
{
    readonly Settings _set;
    readonly Func<string?> _cookie;          // the page's sign-in cookie, as last read
    // (no cookies of its own, and no redirects followed: the secret is only ever asked of the web address itself)
    readonly HttpClient _http = new(new SocketsHttpHandler { UseCookies = false, AllowAutoRedirect = false })
        { Timeout = TimeSpan.FromSeconds(8) };
    long _secretAskedAt = -60_000;
    volatile bool _at;
    long _checkedAt;
    int _checking;
    public event Action? Changed;

    public Home(Settings set, Func<string?> cookie)
    {
        _set = set; _cookie = cookie;
        try { NetworkChange.NetworkAddressChanged += (_, _) => { _at = false; Check(); }; } catch { }
        Check();
    }

    public string Address => (_set.HomeServer ?? "").Trim().TrimEnd('/');
    /// <summary>The home address answered when last asked (on this network).</summary>
    public bool AtHome => _at && Address.Length > 0;

    /// <summary>The address to use now for the server's things: the home one while it answers, else the web one.</summary>
    public string Base
    {
        get
        {
            // (asked again every 15 s either way: back home, or gone out)
            if (Address.Length > 0 && Environment.TickCount64 - Interlocked.Read(ref _checkedAt) > 15_000) Check();
            return AtHome ? Address : _set.Server.TrimEnd('/');
        }
    }

    public void Check() => CheckNow();

    /// <summary>As <see cref="Check"/>, to wait for (one check at a time: a second caller while one's going gets no wait).</summary>
    public Task CheckNow()
    {
        var h = Address;
        if (h.Length == 0) { Set(false); return Task.CompletedTask; }
        if (Interlocked.Exchange(ref _checking, 1) == 1) return Task.CompletedTask;
        return Task.Run(async () =>
        {
            bool up = false;
            try { up = await IsOurs(h); } catch { }
            finally
            {
                Interlocked.Exchange(ref _checkedAt, Environment.TickCount64);
                Interlocked.Exchange(ref _checking, 0);
            }
            Set(up && h == Address);
        });
    }

    // ---- the home address proves it's this server (2026-11-20; app.py /api/home/proof, auth.py home_secret)
    // It only had to answer, and then got the page's requests, sign-in cookie and all, over plain http: on someone
    // else's network, anything at that address did. Now the web address (https, signed in) gives the app a secret,
    // the app sends the home address a number it's just made up, and only this server can send it back signed
    // with that secret. A web address that's plain http is asked the same way (audit 2026-11-27, M14: anything at the
    // home address was trusted on a bare answer): the server gives the secret over https, or straight over Tailscale;
    // any other plain http web address has it refused, and the app keeps to the web address.

    /// <summary>(the sign-in's name, its secret): the one kept, or (<paramref name="fresh"/>, or none kept) asked of
    /// the web address now, at most every half minute. Kept in the app's settings, so home still works with the web
    /// address down.</summary>
    async Task<(string sid, string secret)?> Secret(string web, bool fresh)
    {
        if (!fresh && _set.HomeSecretFor == web && _set.HomeSid.Length > 0 && _set.HomeSecret.Length > 0)
            return (_set.HomeSid, _set.HomeSecret);
        var cookie = _cookie();
        if (string.IsNullOrEmpty(cookie)) return null;                    // (not signed in yet)
        if (Environment.TickCount64 - Interlocked.Read(ref _secretAskedAt) < 30_000) return null;
        Interlocked.Exchange(ref _secretAskedAt, Environment.TickCount64);
        using var req = new HttpRequestMessage(HttpMethod.Get, web + "/api/home/secret");
        req.Headers.TryAddWithoutValidation("Cookie", cookie);
        using var r = await _http.SendAsync(req);
        if (!r.IsSuccessStatusCode) return null;
        using var d = JsonDocument.Parse(await r.Content.ReadAsStringAsync());
        string sid = d.RootElement.GetProperty("sid").GetString() ?? "", secret = d.RootElement.GetProperty("secret").GetString() ?? "";
        if (sid.Length != 16 || !sid.All(Uri.IsHexDigit) || secret.Length == 0) return null;
        _set.HomeSid = sid; _set.HomeSecret = secret; _set.HomeSecretFor = web;
        try { _set.Save(); } catch { }
        return (sid, secret);
    }

    /// <summary>Whether <paramref name="h"/> answers, and as this server. A wrong answer, or a 404 (the kept secret's
    /// sign-in has ended), has the secret asked for once more (the server's may be new: reinstalled) before it's taken
    /// as not ours.</summary>
    async Task<bool> IsOurs(string h)
    {
        var web = _set.Server.TrimEnd('/');
        foreach (var fresh in new[] { false, true })
        {
            if (await Secret(web, fresh) is not var (sid, secret)) return false;
            var n = Convert.ToHexString(RandomNumberGenerator.GetBytes(16)).ToLowerInvariant();
            using var r = await _http.GetAsync($"{h}/api/home/proof?sid={sid}&n={n}");
            // (audit 4 Dec: a 404 to the kept secret is the server saying that sign-in has ended (signed out and in
            // again: app.py answers 404 for a sid that isn't live). It gave up here, so home was never used again;
            // now a fresh secret is asked for once, as for a wrong answer. Any other failure is still "not ours".)
            if (r.StatusCode == System.Net.HttpStatusCode.NotFound && !fresh) continue;
            if (!r.IsSuccessStatusCode) return false;
            using var d = JsonDocument.Parse(await r.Content.ReadAsStringAsync());
            var got = d.RootElement.GetProperty("proof").GetString() ?? "";
            var want = Convert.ToHexString(HMACSHA256.HashData(Encoding.ASCII.GetBytes(secret), Encoding.ASCII.GetBytes(n))).ToLowerInvariant();
            if (CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(want), Encoding.ASCII.GetBytes(got))) return true;
        }
        return false;
    }

    /// <summary>A request to the home address couldn't connect (twice): asked again whether it's there, and the web
    /// address from then on if it isn't (that request went to the web one meanwhile).</summary>
    public void Failed() => Check();

    void Set(bool at)
    {
        if (_at == at) return;
        _at = at;
        Changed?.Invoke();
    }
}
