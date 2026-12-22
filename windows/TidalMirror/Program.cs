// StormAmpTidal.exe: Pay Back on Tidal's helper (5 Dec 2026; the server's side is tidalmirror.py).
//
// While the owner listens to a library song in StormAmp, the same song plays on Tidal at the same time - muted,
// in this hidden Tidal web player, signed in to the owner's own Tidal - so the artist is paid for songs that were
// downloaded with Tidarr. The tray app (tools\tray\StormAmp.cs) starts it and it goes when the tray app does.
//
//   StormAmpTidal.exe --data "<StormAmp's data folder>" [--url http://127.0.0.1:8765] [--parent <pid>]
//                     [--profile <folder>] [--page <address>]
//   --profile: where the web player keeps its sign-in (default %LOCALAPPDATA%\StormAmp\TidalWeb)
//   --page:    the player's address (default https://listen.tidal.com/); tests give a stand-in page here
//   --beat:    a file written while it's well (each time round its loop): the tray app starts a fresh one when it
//              goes stale, so a helper that's stuck doesn't stay so (audit 11 Dec 2026)
//
// It only ever talks to the StormAmp server on this PC (127.0.0.1), with the key the server keeps in
// tidalmirror.key in its data folder, which only the owner's account can read:
//   GET  /api/tidalmirror/next?v=<n>  the order, once it changes from version n (a long poll):
//                                     {on, version, show, order: {seq, tid, state, title, artist} | null}
//   POST /api/tidalmirror/said        how it's going: {state: idle|playing|paused|signin|error, seq, msg}
//   POST /api/tidalmirror/beat        every 10 s (Live Check): {seq, page: {t, playing, track, title}, posts: [...]}
//                                     posts: what Tidal's page sent to Tidal, as "METHOD host/path status" only
//                                     (no query, numbers and ids blanked, never what was sent, never sign-in)
//
// The server asks for a song again (the order's "retry" going up) when Live Check finds Tidal isn't playing along.
//
// What it does with an order:
//   - a new song (new seq) playing: opens the song's page in the web player and presses its play button; Tidal's
//     own player then plays it and reports the play to Tidal as it would for anyone listening there
//   - the same song paused, played again, stopped: presses Pause or Play. Stopped (or a song that didn't start):
//     whatever Tidal's page is doing is paused, and anything that starts there unasked after that is paused at once
//   - the same song back after the server stopped it (the player out of reach for a while): resumed where it was
//   - the window on Tidal's sign-in pages: never navigated away; songs wait until the owner is signed in
//   - its browser gone, or Tidal's page not reached: the player is made or the page opened afresh for the next song
//   - when the song ends (or Tidal moves on to another), it pauses, so Tidal never goes on to play songs the owner
//     didn't listen to. If Tidal stops it (the account playing somewhere else: one place at a time), it says so and
//     leaves it stopped rather than take Tidal back from the other device.
//   - Show Tidal Window (Settings): shows the window, to sign in to Tidal. Closing it hides it again.
//   - The server restarted (the order's "boot" changed): it quits with exit code 3, and the tray app starts a fresh
//     one at once.
// Turned off in Settings: the web player is closed (and its memory freed) until it's turned on again.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace StormAmpTidal
{
    static class Program
    {
        public const int ServerRestartedExit = 3;          // (the tray app starts a fresh one at once: StormAmp.cs TidalRestart)

        [STAThread]
        static int Main(string[] args)
        {
            string data = Arg(args, "--data");
            if (string.IsNullOrEmpty(data) || !Directory.Exists(data))
                return 2;
            using var one = new Mutex(true, "Local\\StormAmpTidal-" + Hash(Path.GetFullPath(data)), out bool first);
            if (!first)
                return 0;                                   // (already running for this server)
            ApplicationConfiguration.Initialize();
            string port = Environment.GetEnvironmentVariable("PPE_PORT");
            string url = Arg(args, "--url") ?? ("http://127.0.0.1:" + (int.TryParse(port, out int n) && n > 0 && n < 65536 ? n : 8765));
            string profile = Arg(args, "--profile") ?? Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "StormAmp", "TidalWeb");
            string page = Arg(args, "--page") ?? "https://listen.tidal.com/";
            int.TryParse(Arg(args, "--parent"), out int parent);
            var form = new MirrorForm(data, url.TrimEnd('/'), profile, page, parent, Arg(args, "--beat"));
            Application.Run(form);
            return form.ServerRestarted ? ServerRestartedExit : 0;
        }

        static string Arg(string[] a, string name)
        {
            for (int i = 0; i + 1 < a.Length; i++)
                if (a[i] == name)
                    return a[i + 1];
            return null;
        }

        static string Hash(string s)
        {
            var h = System.Security.Cryptography.SHA256.HashData(Encoding.UTF8.GetBytes(s.ToLowerInvariant()));
            return Convert.ToHexString(h, 0, 8);
        }
    }

    sealed class MirrorForm : Form
    {
        // The page's side: added to every page the web player opens. Tidal's own buttons, found by the data-test
        // names its web player gives them (the same ones tidal-hifi, an open-source Tidal app, presses).
        const string PageScript = @"(() => {
  if (window.__sam) return;
  const q = (s) => document.querySelector(s);
  // (Tidal's page has more than one player: the one playing, else the one that played last, else any with a song.
  // 8 Dec 2026: Tidal went on to the album's next song on its second player, and the first - paused on the song
  // before - was the one watched, so the song StormAmp played next 'didn't start', twice)
  let lastMedia = null;
  document.addEventListener('play', (ev) => { if (ev.target instanceof HTMLMediaElement) lastMedia = ev.target; }, true);
  const players = () => [...document.querySelectorAll('video, audio')].filter((m) => m.currentSrc || m.src);
  const media = () => { const ms = players(); return ms.find((m) => !m.paused) || (lastMedia && ms.includes(lastMedia) ? lastMedia : null) || ms[0] || null; };
  const title = () => (navigator.mediaSession && navigator.mediaSession.metadata && navigator.mediaSession.metadata.title) || '';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // (hold: nothing is asked for here, so anything that starts playing - a song Tidal starts after it was given up on,
  // Tidal's autoplay after a stop - is paused at once. On until a song is asked for. Audit 11 Dec 2026: a song Tidal
  // started 19 s late played on, and Tidal's autoplay after it, with StormAmp stopped)
  const S = window.__sam = { r: {}, w: {}, want: null, guard: null, ended: false, hold: true };
  const stray = (ev) => { const m = ev.target; if (S.hold && m instanceof HTMLMediaElement && !m.paused) m.pause(); };
  document.addEventListener('play', stray, true);
  document.addEventListener('playing', stray, true);
  // (what Tidal's page was doing, said with a song that didn't start, for the server's log)
  const seen = () => { const m = media(), n = players().length;
    return 'Tidal on ' + (title() ? '\'' + title() + '\'' : 'no song') + ', ' + (m ? (m.paused ? 'stopped' : 'playing') + ' at ' + m.currentTime.toFixed(1) + ' s' : 'no player')
      + ', ' + n + ' player' + (n === 1 ? '' : 's') + ' on the page'; };
  S.signedOut = () => !!(q('[data-test=""login-button""]') || q('[data-test=""combined-login-signup-button""]'));
  // (whether Tidal is still on the song it was asked for, by its title: a title that changes without the song
  // changing - Tidal's page naming it late, still the song before's name as it started, or naming it more fully,
  // '... (Remastered)' - isn't Tidal moving on, and the newer name is taken up. 14 Dec 2026: songs were paused after
  // a few seconds and said 'Finished on Tidal', so Live Check thought all was well)
  const near = (a, b) => { a = a.toLowerCase(); b = b.toLowerCase(); return a.includes(b) || b.includes(a); };
  S.onSong = (ti) => {
    const g = S.guard;
    if (!g || !ti || !g.title || ti === g.title) return true;
    if (g.late || near(ti, g.title)) { g.title = ti; g.late = false; return true; }
    return false;
  };
  S.state = () => { const m = media(); return JSON.stringify({ out: S.signedOut(), playing: !!(m && !m.paused), ended: S.ended || !!(m && m.ended),
    t: m ? m.currentTime : 0, d: m && isFinite(m.duration) ? m.duration : 0, title: title(), moved: !S.onSong(title()), path: location.pathname }); };
  // (the song's end, or Tidal moving on to another song by itself: paused at once, so Tidal never plays on
  // into songs nobody listened to. Media events don't bubble, but they can be caught on the way down)
  document.addEventListener('timeupdate', (ev) => {
    const m = ev.target, g = S.guard;
    if (S.hold && m instanceof HTMLMediaElement && !m.paused) { m.pause(); return; }
    if (!g || !m || m.paused) return;
    const ti = title();
    if (!S.onSong(ti) || (isFinite(m.duration) && m.duration > 5 && m.currentTime >= m.duration - 0.6)) {
      S.guard = null; S.ended = true; S.pause();
    }
  }, true);
  S.play = async (id, tid) => {
    S.want = tid; S.guard = null; S.ended = false; S.hold = false;
    const done = (v) => (S.r[id] = v);
    // (given up on: nothing left playing, and a late start paused as it comes)
    const giveUp = (v) => { if (S.want === tid) S.stop(); return done(v); };
    const path = '/track/' + encodeURIComponent(tid);
    if (!location.pathname.endsWith(path)) {
      history.pushState({}, '', path);
      dispatchEvent(new PopStateEvent('popstate', { state: {} }));
    }
    const sel = '[data-test=""tracklist-row""][data-track-id=""' + CSS.escape(tid) + '""] [data-test=""play-button""]';
    // (the song before, which may still be playing out its last second: its title, so its playing isn't taken
    // for this song starting)
    const before = title(), m0 = media(), t0 = m0 ? m0.currentTime : 0;
    let end = Date.now() + 15000, pressed = false, same = false, how = '';
    while (Date.now() < end) {
      if (S.want !== tid) return done('replaced');
      if (S.signedOut()) return giveUp('signin');
      const b = q(sel);
      const m1 = media();
      const row = q('[data-test=""tracklist-row""][data-track-id=""' + CSS.escape(tid) + '""]');
      if (!b && m1 && location.pathname.endsWith(path) && (S.cur === tid || (row && Date.now() > end - 12000 && title() && row.textContent.includes(title())))) {
        // (the song Tidal's player is on already, played again in StormAmp: Tidal draws no play button in its
        // row then, so it's played from the start. 7 Dec 2026: a song played again failed with no play button.
        // Known by this page having played it, or, after a reload, by its row there without a button)
        same = true;
        m1.currentTime = 0;
        if (m1.paused) S.resume();
        pressed = true;
        how = 'already on it, started again';
        break;
      }
      if (b) {
        const m = media();
        // (this song playing already - played again in StormAmp: from the start, not paused by the button)
        same = !!b.closest('[data-test-is-playing=""true""]');
        if (m && !m.paused && same) m.currentTime = 0; else b.click();
        pressed = true;
        how = same ? 'playing it already, from the start' : 'its play button pressed';
        break;
      }
      await sleep(250);
    }
    if (!pressed) { S.w[id] = seen(); return giveUp('nobutton'); }
    end = Date.now() + 15000;
    while (Date.now() < end) {
      if (S.want !== tid) return done('replaced');
      const m = media();
      if (m && !m.paused && m.currentTime > 0.3 && (same || !before || title() !== before || m.currentTime + 1 < t0)) {
        // (late: started, known by its time starting again, with the page still showing the song before's title)
        S.guard = { title: title(), late: !same && !!before && title() === before }; S.cur = tid; return done('ok');
      }
      await sleep(250);
    }
    S.w[id] = how + '; ' + seen();
    return giveUp('notplaying');
  };
  S.pause = () => { S.hold = true; const b = q('[data-test=""pause""]'); if (b) b.click(); else { const m = media(); if (m) m.pause(); } S.want = null; };
  S.resume = () => { S.hold = false; const b = q('[data-test=""play""]'); if (b) b.click(); else { const m = media(); if (m) m.play(); } };
  // (StormAmp stopped, or a song given up on: whatever this page is doing is paused, and stays so until asked. Only
  // what plays on this PC: Tidal's pause button is only pressed when a player here is playing, as after 'taken' it
  // may be working another device's player)
  // (a player made afresh mid-song: to StormAmp's place in it, if that's inside the song)
  S.seek = (t) => { const m = media(); if (m && isFinite(t) && t > 0 && (!isFinite(m.duration) || t < m.duration - 3)) m.currentTime = t; };
  S.stop = () => { S.want = null; S.hold = true; if (players().some((m) => !m.paused)) S.pause(); };
})();";

        readonly string data, url, profile, page, beatFile;
        readonly int parent;
        bool pageOk;                                        // (the player's page opened: false, it's opened afresh before a song)
        DateTime applyingSince;
        readonly HttpClient http = new HttpClient { Timeout = TimeSpan.FromSeconds(45) };
        readonly System.Windows.Forms.Timer watch = new System.Windows.Forms.Timer { Interval = 2000 };
        WebView2 web;
        Task<bool> making;
        string key;
        bool quitting;
        // what it's doing: the order's seq, its Tidal song, and playing | paused | stopped | ended | interrupted
        long seq;
        string tid, state = "stopped", startTitle = "", said = "";
        bool confirmed;
        int lastShow = -1;
        string boot;                                        // the server's start that this player began with
        int retry;                                          // the order's "retry": the server asking for the song again
        // Live Check (7 Dec 2026): every 10 s, what Tidal's page is doing, and what it sent to Tidal since
        readonly System.Windows.Forms.Timer beat = new System.Windows.Forms.Timer { Interval = 10000 };
        readonly System.Collections.Generic.List<string> posts = new System.Collections.Generic.List<string>();
        static readonly System.Text.RegularExpressions.Regex Ids =
            new System.Text.RegularExpressions.Regex(@"[0-9a-fA-F-]{16,}|\d{3,}");
        static readonly System.Text.RegularExpressions.Regex TrackInPath =
            new System.Text.RegularExpressions.Regex(@"/track/(\d+)");
        public bool ServerRestarted { get; private set; }

        public MirrorForm(string data, string url, string profile, string page, int parent, string beatFile)
        {
            this.data = data; this.url = url; this.profile = profile; this.page = page; this.parent = parent;
            this.beatFile = string.IsNullOrEmpty(beatFile) ? null : beatFile;
            Text = "StormAmp: Tidal Player (muted)";
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
            StartPosition = FormStartPosition.Manual;
            Size = new Size(1100, 780);
            Location = new Point(-32000, -32000);           // (shown, but off the screen: WebView2 needs a shown window)
            ShowInTaskbar = false;
            watch.Tick += async (s, e) => await Watch();
            beat.Tick += async (s, e) => { _ = Probe(); await Beat(); };
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            _ = Run();
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (e.CloseReason == CloseReason.UserClosing && !quitting)
            {
                e.Cancel = true;                            // (closing the window hides it: it keeps playing along)
                HideWindow();
                return;
            }
            base.OnFormClosing(e);
        }

        void HideWindow()
        {
            ShowInTaskbar = false;
            WindowState = FormWindowState.Normal;
            Location = new Point(-32000, -32000);
        }

        void ShowWindow()
        {
            var a = Screen.PrimaryScreen.WorkingArea;
            WindowState = FormWindowState.Normal;
            ShowInTaskbar = true;
            Location = new Point(a.Left + Math.Max(0, (a.Width - Width) / 2), a.Top + Math.Max(0, (a.Height - Height) / 2));
            Activate();
        }

        void Quit()
        {
            quitting = true;
            Close();
        }

        // ---- the server
        string Key()
        {
            if (key != null)
                return key;
            try { key = File.ReadAllText(Path.Combine(data, "tidalmirror.key")).Trim(); } catch { key = null; }
            return key;
        }

        async Task<JsonElement?> Poll(long? version)
        {
            var rq = new HttpRequestMessage(HttpMethod.Get, url + "/api/tidalmirror/next" + (version.HasValue ? "?v=" + version.Value : ""));
            rq.Headers.Add("X-StormAmp-Mirror", Key() ?? "");
            using var r = await http.SendAsync(rq);
            if ((int)r.StatusCode == 403)
                key = null;                                 // (the key changed: read again next time)
            if (!r.IsSuccessStatusCode)
                return null;
            return JsonDocument.Parse(await r.Content.ReadAsStringAsync()).RootElement.Clone();
        }

        async Task Say(string st, string msg = "")
        {
            string sig = st + "|" + seq + "|" + msg;
            if (sig == said)
                return;
            said = sig;
            try
            {
                var rq = new HttpRequestMessage(HttpMethod.Post, url + "/api/tidalmirror/said")
                {
                    Content = new StringContent(JsonSerializer.Serialize(new { state = st, seq, msg }), Encoding.UTF8, "application/json")
                };
                rq.Headers.Add("X-StormAmp-Mirror", Key() ?? "");
                rq.Headers.Add("X-PPE", "1");
                using var r = await http.SendAsync(rq);
            }
            catch { said = ""; }                            // (said again next time)
        }

        async Task Run()
        {
            long? version = null;
            watch.Start();
            beat.Start();
            while (!quitting)
            {
                if (parent > 0 && Gone(parent))
                {
                    Quit();
                    return;
                }
                Heartbeat();
                // (nothing that goes wrong in one time round ends the loop: polling stopped for good once, while the
                // process lived on. Audit 11 Dec 2026)
                try
                {
                JsonElement? got = null;
                try { got = Key() == null ? null : await Poll(version); } catch { got = null; }
                if (got == null)
                {
                    version = null;
                    lastShow = -1;                          // (a server back from a restart counts its asks from 0 again)
                    await Task.Delay(5000);                 // (the server restarting, or not made the key yet)
                    continue;
                }
                var a = got.Value;
                // A server that has restarted (a new start id): this player quits, and the tray app starts a fresh
                // one, with a fresh Tidal page (the owner's choice, 7 Dec 2026)
                string b = a.TryGetProperty("boot", out var bv) && bv.ValueKind == JsonValueKind.String ? bv.GetString() : null;
                if (b != null && boot == null)
                    boot = b;
                else if (b != null && b != boot)
                {
                    ServerRestarted = true;
                    Quit();
                    return;
                }
                version = a.GetProperty("version").GetInt64();
                int show = a.GetProperty("show").GetInt32();
                if (!a.GetProperty("on").GetBoolean())
                {
                    await TurnOff();
                    lastShow = show;
                    continue;
                }
                // (kept fresh even while the player is being made: where StormAmp is in the song, for Place)
                isOn = true;
                lastOrder = a.GetProperty("order").Clone();
                lastOrderAt = DateTime.UtcNow;
                if (pending != null)
                    pending = lastOrder;                    // (a kept order: the newest one instead)
                if (!await Ready())
                {
                    await Task.Delay(5000);
                    continue;
                }
                // Only a new ask shows it: the count going up. A server that restarted starts it at 0 again, which
                // is no ask (it showed the window at every server restart until 7 Dec 2026)
                if (lastShow >= 0 && show > lastShow)
                    ShowWindow();
                lastShow = show;
                // (orders are followed one at a time, the latest one next, while this goes on asking: so Show Tidal
                // Window works at once even while a song is starting, which can take half a minute. 7 Dec 2026: it
                // showed 30 s late, while a song was tried again)
                isOn = true;
                pending = lastOrder = a.GetProperty("order").Clone();
                lastOrderAt = DateTime.UtcNow;
                if (!applying)
                    _ = ApplyAll();
                }
                catch (Exception)
                {
                    version = null;
                    await Task.Delay(5000);
                }
            }
        }

        // (each time round Run's loop: the tray app starts a fresh helper when this goes stale. Not while an order has
        // been under way for longer than any song start takes - about 2 minutes at most - as that's stuck too)
        void Heartbeat()
        {
            if (beatFile == null || (applying && DateTime.UtcNow - applyingSince > TimeSpan.FromMinutes(3)))
                return;
            try { File.WriteAllText(beatFile, DateTime.UtcNow.ToString("o")); } catch { }
        }

        JsonElement? pending, lastOrder;
        DateTime lastOrderAt;
        bool applying;
        async Task ApplyAll()
        {
            applying = true;
            applyingSince = DateTime.UtcNow;
            try
            {
                while (pending is JsonElement o && !quitting)
                {
                    pending = null;
                    applyingSince = DateTime.UtcNow;
                    try
                    {
                        if (web == null && !await Ready())  // (the player made again after its browser stopped)
                        {
                            // (not made this time - the old browser still letting go of its folder, or waiting after
                            // repeated failures: the order kept, and tried again in a few seconds. Never dropped)
                            pending ??= o;
                            _ = RetrySoon();
                            break;
                        }
                        await Apply(o);
                    }
                    catch (Exception e)
                    {
                        // (whatever it was doing is stopped on the page: nothing left playing unwatched)
                        try { await Js("window.__sam && window.__sam.stop()"); } catch { }
                        if (state != "interrupted")
                            state = "stopped";
                        await Say("error", "The Tidal player went wrong: " + e.Message);
                    }
                }
            }
            finally { applying = false; }
        }

        static bool Gone(int pid)
        {
            try { return Process.GetProcessById(pid).HasExited; } catch { return true; }
        }

        bool isOn;                                          // (turned on in Settings, as of the last answer)
        bool retrying;
        async Task RetrySoon()
        {
            if (retrying)
                return;
            retrying = true;
            try { await Task.Delay(5000); }
            finally { retrying = false; }
            if (!quitting && isOn && !applying && pending != null)
                _ = ApplyAll();
        }

        // ---- the web player
        // (after a browser that keeps failing, a wait before the next is made: notBefore)
        DateTime notBefore = DateTime.MinValue;
        Task<bool> Ready() => making ?? (DateTime.UtcNow < notBefore ? Task.FromResult(false) : (making = Make()));

        async Task<bool> Make()
        {
            try
            {
                var opts = new CoreWebView2EnvironmentOptions
                {
                    // (hidden and muted, it must still be treated as playing: no slowed timers, no "backgrounding",
                    // and a song may start without a click on the page)
                    // (and never Windows' media keys or its media flyout: Play/Pause on the keyboard is for the owner's
                    // own player, not this muted copy, which would then be read as taken. Audit 11 Dec 2026)
                    AdditionalBrowserArguments = "--autoplay-policy=no-user-gesture-required --disable-background-timer-throttling " +
                                                 "--disable-renderer-backgrounding --disable-backgrounding-occluded-windows " +
                                                 "--disable-features=HardwareMediaKeyHandling,MediaSessionService"
                };
                Directory.CreateDirectory(profile);
                var env = await CoreWebView2Environment.CreateAsync(null, profile, opts);
                web = new WebView2 { Dock = DockStyle.Fill };
                Controls.Add(web);
                await web.EnsureCoreWebView2Async(env);
                var c = web.CoreWebView2;
                c.IsMuted = true;
                c.Settings.AreDevToolsEnabled = false;
                c.Settings.IsStatusBarEnabled = false;
                c.NewWindowRequested += (s, e) => { e.Handled = true; c.Navigate(e.Uri); };   // (sign-in pages: in this window)
                c.WebResourceResponseReceived += (s, e) => Sent(e);
                // (its browser or the page's process gone: the player is made afresh, rather than every song failing
                // until the server restarts. Audit 11 Dec 2026)
                var mine = web;
                c.ProcessFailed += (s, e) =>
                {
                    var k = e.ProcessFailedKind;
                    if (k == CoreWebView2ProcessFailedKind.BrowserProcessExited || k == CoreWebView2ProcessFailedKind.RenderProcessExited)
                        BeginInvoke(new Action(() => _ = Remake(mine, k.ToString())));
                    else if (k == CoreWebView2ProcessFailedKind.RenderProcessUnresponsive)
                        BeginInvoke(new Action(() => _ = Unresponsive(mine)));
                };
                await c.AddScriptToExecuteOnDocumentCreatedAsync(PageScript);
                var loaded = new TaskCompletionSource<bool>();
                void Done(object s, CoreWebView2NavigationCompletedEventArgs e) { c.NavigationCompleted -= Done; loaded.TrySetResult(e.IsSuccess); }
                c.NavigationCompleted += Done;
                c.Navigate(page);
                await Task.WhenAny(loaded.Task, Task.Delay(30000));
                // (Tidal's page not reached - the PC not online yet at sign-in, Tidal down: noted, and opened again
                // before the next song. Until 11 Dec 2026 every song failed until the server restarted)
                pageOk = loaded.Task.IsCompleted && loaded.Task.Result;
                if (!pageOk)
                    await Say("error", "Couldn't open Tidal's page (is this PC online?): it's tried again with the next song");
                await Task.Delay(1500);                     // (the player's own script settling)
                return true;
            }
            catch (Exception e)
            {
                making = null;
                web?.Dispose();
                web = null;
                await Say("error", "Couldn't start the Tidal player (is the WebView2 Runtime installed?): " + e.Message);
                return false;
            }
        }

        async Task TurnOff()
        {
            if (web != null)
            {
                try { await Js("window.__sam && window.__sam.pause()"); } catch { }
                Controls.Remove(web);
                web.Dispose();
                web = null;
                making = null;
            }
            pageOk = false;
            isOn = false;
            pending = null;
            HideWindow();
            seq = 0; tid = null; state = "stopped"; confirmed = false;
            await Say("idle");
        }

        // The web view's browser (or its page's process) stopped: this one is put away and the next order makes a fresh
        // one; the song playing now is started again there (it was gone from Tidal's page anyway)
        bool remaking;
        DateTime lastRemake = DateTime.MinValue;
        int remakesClose;                                   // (remakes in a row, each within a minute of the last)
        long resumeSeq;                                     // (the song playing when it was remade: taken up at StormAmp's place)
        async Task Remake(WebView2 which, string why)
        {
            if (remaking || which == null || web != which || quitting)
                return;
            remaking = true;
            try
            {
                web = null;
                making = null;
                pageOk = false;
                try { Controls.Remove(which); which.Dispose(); } catch { }
                // (a page that takes its browser down every time isn't made again and again at once: after two in a
                // minute, 20 s, then 40 s, ... up to 5 minutes before the next)
                var now = DateTime.UtcNow;
                remakesClose = now - lastRemake < TimeSpan.FromMinutes(1) ? remakesClose + 1 : 0;
                lastRemake = now;
                notBefore = remakesClose == 0 ? DateTime.MinValue
                    : now + TimeSpan.FromSeconds(Math.Min(300, 20 << Math.Min(remakesClose - 1, 4)));
                resumeSeq = state == "playing" || state == "paused" || state == "halted" ? seq : 0;
                seq = 0; tid = null; state = "stopped"; confirmed = false;
                await Say("error", "The Tidal player's browser stopped (" + why + "): it's being started again");
                if (lastOrder is JsonElement o)
                {
                    pending = o;
                    if (!applying)
                        _ = ApplyAll();
                }
            }
            finally { remaking = false; }
        }

        // Tidal's page not answering (a busy PC, say): given time to come back - asked again for up to 45 s - and only
        // made afresh if it never does (WebView2 says so while it's merely hung, too)
        bool checkingHang;
        async Task Unresponsive(WebView2 which)
        {
            if (checkingHang || which == null || web != which || quitting)
                return;
            checkingHang = true;
            try
            {
                var end = DateTime.UtcNow + TimeSpan.FromSeconds(45);
                while (DateTime.UtcNow < end && web == which && !quitting)
                {
                    var probe = which.CoreWebView2?.ExecuteScriptAsync("1");
                    if (probe == null)
                        return;
                    try
                    {
                        if (await Task.WhenAny(probe, Task.Delay(5000)) == probe && probe.Result == "1")
                            return;                         // (answering again)
                    }
                    catch { }
                    await Task.Delay(2000);
                }
                if (web == which)
                    await Remake(which, "RenderProcessUnresponsive");
            }
            finally { checkingHang = false; }
        }

        // Every 10 s, whether the web view is still there: WebView2 doesn't always say when its browser has gone (with
        // the window shown, its ProcessFailed came 45 s late or not at all, and every script call just waited). The
        // browser process gone: made afresh at once; the page not answering: given its time (Unresponsive)
        bool probing;
        async Task Probe()
        {
            var which = web;
            if (probing || remaking || quitting || which == null)
                return;
            probing = true;
            try
            {
                CoreWebView2 c = null;
                try { c = which.CoreWebView2; } catch { }
                if (c == null)
                    return;                                 // (still being made)
                int bpid = 0;
                try { bpid = (int)c.BrowserProcessId; } catch { }
                if (bpid > 0 && Gone(bpid))
                {
                    await Remake(which, "BrowserProcessExited");
                    return;
                }
                Task<string> t = null;
                try { t = c.ExecuteScriptAsync("1"); } catch { }
                if (t != null && await Task.WhenAny(t, Task.Delay(8000)) != t)
                    _ = Unresponsive(which);
            }
            catch { }
            finally { probing = false; }
        }

        // Tidal's sign-in (its own sign-in pages, or another site's the owner signs in with, while they have the window
        // open): never navigated away from, or the owner's half-done sign-in is lost. Songs wait until it's done.
        bool OnSignIn()
        {
            string src = null;
            try { src = web?.CoreWebView2?.Source; } catch { }
            if (string.IsNullOrEmpty(src) || !Uri.TryCreate(src, UriKind.Absolute, out var u) || (u.Scheme != "https" && u.Scheme != "http"))
                return false;
            string h = u.Host.ToLowerInvariant(), p = u.AbsolutePath.ToLowerInvariant();
            if (h.StartsWith("login.") || h.StartsWith("auth.") || h.StartsWith("link.") || h.StartsWith("account.")
                || h.StartsWith("accounts.") || p.Contains("/login") || p.Contains("oauth") || p.Contains("/authorize")
                || p.Contains("/signup") || p.Contains("/sign-in"))
                return true;
            // (while the owner has the window open: another site's sign-in, e.g. Google's or Apple's. Never one of
            // Tidal's own hosts - Tidal moving its player to tidal.com or another of its hosts mustn't hold every song)
            if (Location.X <= -30000 || !Uri.TryCreate(page, UriKind.Absolute, out var pu))
                return false;
            string ph = pu.Host.ToLowerInvariant();
            return h != ph && h != "tidal.com" && !h.EndsWith(".tidal.com") && h != "tidalhifi.com" && !h.EndsWith(".tidalhifi.com");
        }

        async Task<bool> HasPage() => (await Js("!!window.__sam")) == "true";

        async Task<string> Js(string expr)
        {
            if (web?.CoreWebView2 == null)
                return null;
            return await web.CoreWebView2.ExecuteScriptAsync(expr);
        }

        async Task<JsonElement?> PageState()
        {
            string s = await Js("window.__sam ? window.__sam.state() : null");
            if (string.IsNullOrEmpty(s) || s == "null")
                return null;
            return JsonDocument.Parse(JsonSerializer.Deserialize<string>(s)).RootElement.Clone();
        }

        async Task<bool> LoadSong(string t)
        {
            var c = web?.CoreWebView2;
            if (c == null || !Uri.TryCreate(new Uri(page), "track/" + Uri.EscapeDataString(t), out var to))
                return false;
            var loaded = new TaskCompletionSource<bool>();
            void Done(object s, CoreWebView2NavigationCompletedEventArgs e) { c.NavigationCompleted -= Done; loaded.TrySetResult(e.IsSuccess); }
            c.NavigationCompleted += Done;
            c.Navigate(to.ToString());
            await Task.WhenAny(loaded.Task, Task.Delay(30000));
            c.NavigationCompleted -= Done;
            pageOk = loaded.Task.IsCompleted && loaded.Task.Result;
            await Task.Delay(1500);                         // (the player's own script settling)
            return pageOk;
        }

        int calls;
        string why = "";                                    // (what the page was doing when a song didn't start)
        async Task<string> PlayOnPage(string t)
        {
            int id = ++calls;
            why = "";
            await Js($"window.__sam.play({id}, {JsonSerializer.Serialize(t)})");
            for (int i = 0; i < 160; i++)                   // (the page gives up itself after 30 s)
            {
                await Task.Delay(250);
                if (web == null)
                    return "gone";                          // (its browser stopped: Remake starts it again)
                string r = await Js($"window.__sam && window.__sam.r[{id}] || null");
                if (r != null && r != "null")
                {
                    string w = await Js($"window.__sam && window.__sam.w[{id}] || ''");
                    try { why = JsonSerializer.Deserialize<string>(w) ?? ""; } catch (JsonException) { why = ""; }
                    return JsonSerializer.Deserialize<string>(r);
                }
            }
            return "timeout";
        }

        // ---- following the orders
        async Task Apply(JsonElement o)
        {
            string want = o.ValueKind == JsonValueKind.Object ? o.GetProperty("state").GetString() : "stopped";
            long s = o.ValueKind == JsonValueKind.Object ? o.GetProperty("seq").GetInt64() : 0;
            string t = o.ValueKind == JsonValueKind.Object && o.GetProperty("tid").ValueKind == JsonValueKind.String
                ? o.GetProperty("tid").GetString() : null;
            int r = o.ValueKind == JsonValueKind.Object && o.TryGetProperty("retry", out var rv) && rv.ValueKind == JsonValueKind.Number
                ? rv.GetInt32() : 0;

            if (s != seq)
            {
                retry = r;
                // a new song: whatever the page is doing is stopped (whatever this thought it was doing: a song that
                // "didn't start" may have started since), then this one played (if it's playing, and on Tidal)
                await Js("window.__sam && window.__sam.stop()");
                seq = s; tid = t; state = "stopped"; confirmed = false; startTitle = "";
                if (want != "playing" || t == null)
                {
                    await Say("idle", t == null && s != 0 ? "Not on Tidal (or not matched yet)" : "");
                    return;
                }
                bool again = s == resumeSeq && s != 0;
                resumeSeq = 0;
                await StartSong();
                // (the song that was playing when the player was made afresh: taken up where StormAmp is now, not from
                // 0. From the newest order there is: its place, how old that was, and the time since it came)
                if (again && seq == s && state == "playing" && Place() is double at && at > 5)
                    await Js("window.__sam.seek(" + at.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) + ")");
                // (a retry Live Check asked for while the player was being made is done by this start: not again from 0)
                if (again && seq == s && lastOrder is JsonElement lo && lo.ValueKind == JsonValueKind.Object
                    && lo.TryGetProperty("seq", out var ls) && ls.GetInt64() == s
                    && lo.TryGetProperty("retry", out var lr) && lr.ValueKind == JsonValueKind.Number)
                    retry = Math.Max(retry, lr.GetInt32());
                return;
            }
            if (t != tid && t != null && want == "playing")
            {
                // (the same play, its Tidal song found since: looked up the first time it was played)
                tid = t;
                retry = r;
                await StartSong();
                return;
            }
            if (r > retry)
            {
                // Live Check found Tidal not playing along: the server asks for the song once more
                retry = r;
                if (want == "playing" && tid != null)
                {
                    said = "";                              // (its word said again, even if it's the same)
                    await StartSong();
                    return;
                }
            }
            if (want == "playing" && state == "signinwait")
            {
                // (held while the owner signed in to Tidal in the window: played once that's done)
                if (!OnSignIn() && tid != null)
                {
                    said = "";
                    await StartSong();
                }
                return;
            }
            if (want == "paused" && state == "playing")
            {
                await Js("window.__sam.pause()");
                state = "paused";
                await Say("paused");
            }
            else if (want == "playing" && (state == "paused" || state == "halted"))
            {
                // (halted: the same play stopped by the server - the player out of reach for a while - and back now:
                // resumed where Tidal paused, never started again from 0. Audit 11 Dec 2026)
                await Js("window.__sam.resume()");
                state = "playing";
                stillFor = 0;
                await Say("playing");
            }
            else if (want == "paused" && state == "halted")
            {
                state = "paused";                           // (paused on the page already)
                await Say("paused");
            }
            else if (want != "playing")
            {
                // stopped (or paused) in StormAmp: whatever the page is doing is paused, whatever this thought it was
                // doing - a song given up on may have started late, or Tidal's autoplay gone on. Audit 11 Dec 2026
                await Js("window.__sam && window.__sam.stop()");
                if (state == "playing" || state == "paused")
                {
                    state = want == "stopped" ? "halted" : "paused";
                    await Say(want == "stopped" ? "idle" : "paused");
                }
                else if (state == "signinwait")
                {
                    state = "stopped";
                    await Say("idle");
                }
            }
        }

        double? Place()
        {
            if (lastOrder is not JsonElement o || o.ValueKind != JsonValueKind.Object || !o.TryGetProperty("seq", out var sv)
                || sv.GetInt64() != seq || !o.TryGetProperty("pos", out var pv) || pv.ValueKind != JsonValueKind.Number)
                return null;
            double at = pv.GetDouble() / 1000;
            if (o.TryGetProperty("state", out var st) && st.GetString() == "playing")
                at += (o.TryGetProperty("posAge", out var ag) && ag.ValueKind == JsonValueKind.Number ? ag.GetDouble() : 0)
                      + (DateTime.UtcNow - lastOrderAt).TotalSeconds;
            return at;
        }

        async Task SignInWait()
        {
            state = "signinwait";
            bool shown = Location.X > -30000;
            await Say("signin", shown ? "Finish signing in to Tidal in its window: songs play along once you're signed in"
                                      : "Sign in to Tidal: Settings › Music Services › Pay Back on Tidal › Show Tidal Window");
        }

        async Task StartSong()
        {
            long mine = seq;
            if (OnSignIn())
            {
                await SignInWait();
                return;
            }
            if (!pageOk || !await HasPage())
            {
                // (Tidal's page never opened, or isn't there now: opened afresh, at the song)
                bool ok = await LoadSong(tid);
                if (mine != seq)
                    return;
                if (!ok)
                {
                    state = "stopped";
                    await Js("window.__sam && window.__sam.stop()");
                    await Say("error", "Couldn't open Tidal's page (is this PC online?): it's tried again with the next song");
                    return;
                }
            }
            string r = await PlayOnPage(tid);
            if (mine != seq)
                return;                                     // (another order came while it was starting)
            if (r == "nobutton")
            {
                // (Tidal's page sometimes doesn't draw the song after it's moved to it in the page: loaded afresh,
                // then tried once more. 7 Dec 2026: songs that are on Tidal failed with "no play button" and played
                // when tried again. Never while the owner is signing in there)
                if (OnSignIn())
                {
                    await SignInWait();
                    return;
                }
                await LoadSong(tid);
                if (mine != seq)
                    return;
                r = await PlayOnPage(tid);
                if (mine != seq)
                    return;
            }
            switch (r)
            {
                case "ok":
                    state = "playing";
                    confirmed = true;
                    stillFor = 0;
                    var ps = await PageState();
                    startTitle = ps?.GetProperty("title").GetString() ?? "";
                    await Say("playing");
                    break;
                case "signin":
                    state = "stopped";
                    await Say("signin", "Sign in to Tidal: Settings › Music Services › Pay Back on Tidal › Show Tidal Window");
                    break;
                case "replaced":
                case "gone":
                    break;
                default:
                    // (given up on: paused on the page, and kept so - Tidal starting it late plays nothing unwatched.
                    // Audit 11 Dec 2026: started 19 s after the click, it played on, and Tidal's autoplay after it)
                    state = "stopped";
                    try { await Js("window.__sam && window.__sam.stop()"); } catch { }
                    if (OnSignIn())
                    {
                        await SignInWait();
                        break;
                    }
                    string w = why.Length > 0 ? " (" + (why.Length > 200 ? why.Substring(0, 200) : why) + ")" : "";
                    await Say("error", (r == "nobutton" ? "Tidal's page for the song had no play button: is it available on Tidal?"
                                                        : "The song didn't start on Tidal") + w);
                    break;
            }
        }

        // ---- Live Check
        // What Tidal's page sent to Tidal (or to the stand-in page, in the checks): only the method, where (no query,
        // numbers and ids blanked) and whether it went through. Never what was sent, and never a sign-in.
        void Sent(CoreWebView2WebResourceResponseReceivedEventArgs e)
        {
            try
            {
                string m = e.Request.Method ?? "";
                if (m == "GET" || m == "HEAD" || m == "OPTIONS" || !Uri.TryCreate(e.Request.Uri, UriKind.Absolute, out var u))
                    return;
                string host = u.Host.ToLowerInvariant();
                bool tidal = host == "tidal.com" || host.EndsWith(".tidal.com") || host.EndsWith(".tidalhifi.com");
                bool ours = Uri.TryCreate(page, UriKind.Absolute, out var pu) && pu.Host.ToLowerInvariant() == host;
                if (!tidal && !ours)
                    return;
                if (host.StartsWith("login.") || host.StartsWith("auth.") || u.AbsolutePath.Contains("oauth"))
                    return;                                 // (sign-in: not looked at at all)
                string where = host + Ids.Replace(u.AbsolutePath, ":id");
                if (where.Length > 200)
                    where = where.Substring(0, 200);
                if (posts.Count < 60)
                    posts.Add(m + " " + where + " " + (e.Response?.StatusCode ?? 0));
            }
            catch { }
        }

        bool beating;
        async Task Beat()
        {
            if (beating || quitting || web == null || seq == 0)
                return;
            beating = true;
            try
            {
                object pg = null;
                var p = await PageState();
                if (p != null)
                {
                    var v = p.Value;
                    string path = v.TryGetProperty("path", out var pv) ? pv.GetString() ?? "" : "";
                    var tm = TrackInPath.Match(path);
                    pg = new
                    {
                        t = v.GetProperty("t").GetDouble(),
                        d = v.GetProperty("d").GetDouble(),     // (the song's length on Tidal: "Finished" checked against it)
                        playing = v.GetProperty("playing").GetBoolean(),
                        track = tm.Success ? tm.Groups[1].Value : "",
                        title = v.GetProperty("title").GetString() ?? ""
                    };
                }
                var sent = posts.ToArray();
                posts.Clear();
                var rq = new HttpRequestMessage(HttpMethod.Post, url + "/api/tidalmirror/beat")
                {
                    Content = new StringContent(JsonSerializer.Serialize(new { seq, page = pg, posts = sent }), Encoding.UTF8, "application/json")
                };
                rq.Headers.Add("X-StormAmp-Mirror", Key() ?? "");
                rq.Headers.Add("X-PPE", "1");
                using var r = await http.SendAsync(rq);
                if (!r.IsSuccessStatusCode && posts.Count + sent.Length <= 60)
                    posts.InsertRange(0, sent);             // (sent again with the next beat)
            }
            catch { }
            finally { beating = false; }
        }

        bool watching;
        int stillFor;                                       // Watch looks every 2 s: how many times in a row it wasn't playing
        const int TakenAfter = 4;                           // (so about 8 s stopped before it's called taken)
        async Task Watch()
        {
            if (parent > 0 && !quitting && Gone(parent))
            {
                Quit();                                     // (the tray app's gone: quitting, or an update)
                return;
            }
            if (watching || web == null || !confirmed || state != "playing")
                return;
            watching = true;
            try
            {
                if (OnSignIn())
                {
                    // (the owner signing in to Tidal in the window: not Tidal taken by another device. Played again
                    // once they're done)
                    stillFor = 0;
                    await SignInWait();
                    return;
                }
                var p = await PageState();
                if (p == null)
                    return;
                var v = p.Value;
                double tm = v.GetProperty("t").GetDouble(), d = v.GetProperty("d").GetDouble();
                string ti = v.GetProperty("title").GetString() ?? "";
                if (v.GetProperty("ended").GetBoolean())
                {
                    state = "ended";                        // (the page paused it at the end itself)
                    await Say("idle", "Finished on Tidal");
                }
                else if (startTitle != "" && ti != "" && v.TryGetProperty("moved", out var mv) && mv.GetBoolean())
                {
                    // (by the page's own word on it: a song named late, or renamed, isn't another song. 14 Dec 2026)
                    // Tidal went on to another song by itself (autoplay): not the owner's listen, so it stops
                    await Js("window.__sam.pause()");
                    state = "ended";
                    await Say("idle", "Finished on Tidal");
                }
                else if (d > 5 && tm >= d - 1.0)
                {
                    await Js("window.__sam.pause()");      // (at the end, before Tidal moves on to the next song)
                    state = "ended";
                    await Say("idle", "Finished on Tidal");
                }
                else if (v.GetProperty("playing").GetBoolean())
                    stillFor = 0;
                else if (++stillFor < TakenAfter)
                {
                    // (a moment's pause: Tidal between songs, loading, or the song just ending - looked at again before
                    // it's called taken. 7 Dec: a song ending as the next began was read as taken, held for 2 hours)
                }
                else
                {
                    // stopped by Tidal, not by StormAmp: the account playing somewhere else (one place at a time). The
                    // server holds off ("taken": tidalmirror.Mirror.hold) until Resume After or Resume. Never pressed
                    // pause here after this: Tidal's page may be showing, and controlling, that other device now
                    stillFor = 0;
                    state = "interrupted";
                    if (v.GetProperty("out").GetBoolean())
                        await Say("error", "Signed out of Tidal: Settings › Music Services › Pay Back on Tidal › Show Tidal Window");
                    else
                        await Say("taken", "Tidal is playing on another device (it plays in one place at a time)");
                }
            }
            catch { }
            finally { watching = false; }
        }
    }
}
