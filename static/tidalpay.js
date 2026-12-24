"use strict";
// Pay Back on Tidal (Settings › Music Services, the owner's; the server's side is tidalmirror.py, the PC's is
// windows/TidalMirror): songs the owner plays from the library also play on Tidal at the same time, muted, in a
// hidden Tidal web player on the StormAmp PC, so the artist is paid for songs downloaded with Tidarr.
async function tidalPayDialog() {
  let st;
  try { st = await api("/api/tidalmirror"); } catch (e) { return toast(e.message, 8000); }
  if (st.supported === false) return dialog("Pay Back on Tidal", `<p>This needs StormAmp's server on a Windows PC. It plays along in a
    hidden Tidal player, which is a Windows program, and this server runs on Linux.</p>`, { ok: "", cancel: "Close" });
  const when = (t) => new Date(t * 1000).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const helperLine = (s) => {
    const h = s.helper || {};
    if (!s.on) return "Off.";
    if (s.held) return `<span class="bad">Waiting:</span> your Tidal started playing on another device at ${esc(when(s.held))}, and Tidal plays in one place at a time, so this stays off Tidal ${s.resumeAfter ? `until ${esc(when(s.held + s.resumeAfter * 60))} (Resume After), then takes it back with your next song, or` : "until"} you press Resume Now.`;
    if (!h.running) return `<span class="bad">The Tidal player on the StormAmp PC isn't running.</span> It runs while you're signed in to that PC, with the tray app (StormAmp.exe) running. Not there at all: install the latest StormAmp Server.`;
    if (h.state === "signin") return `<span class="bad">Sign in to Tidal:</span> Show Tidal Window, then sign in there. It stays signed in after that.`;
    if (h.state === "error") return `<span class="bad">${esc(h.msg || "Something went wrong")}</span>`;
    if (h.state === "playing") return "Playing along on Tidal now.";
    if (h.state === "paused") return "Paused, with you.";
    return h.msg ? esc(h.msg) : "Ready: waiting for you to play something.";
  };
  // Seen on Last.fm (tidalmirror.py, lastfmcheck.py): Tidal's own plays, read back from the owner's Last.fm
  const lfmLine = (s) => {
    const l = s.lastfm || {}, w = l.week || {};
    if (!l.user) return "Off: type your Last.fm username to turn it on.";
    if (!l.hasKey) return `<span class="bad">${sayHtml("Add a Last.fm API key in Settings › Information Providers first (it's free from Last.fm).", "tidalPayDialog", "Pay Back on Tidal")}</span>`;
    if (l.error) return `<span class="bad">${esc(l.error)}</span>`;
    if (!l.checked) return "Checking…";
    const counted = (w.seen || 0) + (w.notSeen || 0);
    return `Last 7 days: <b>${w.seen || 0} of ${counted}</b> seen on Last.fm` + (w.waiting ? ` · ${w.waiting} waiting` : "")
      + (w.short ? ` · ${w.short} stopped too soon to count` : "") + ` <span class="muted">(checked ${esc(when(l.checked))})</span>`;
  };
  const seenMark = (s, r) => !s.lastfm?.user ? ""
    : typeof r.seen === "number" ? ` <span class="ok">✓ Seen on Last.fm</span>`
    : r.seen === false ? ` <span class="bad">Not Seen</span>`
    : r.seen === "short" ? ` <span class="muted">(Too Short to Count)</span>` : ` <span class="muted">(Waiting)</span>`;
  // Live Check (tidalmirror.py _live): whether Tidal's own clock is moving on the right song, every 10 s
  const mmss = (s) => { s = Math.max(0, Math.round(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const liveLine = (s) => {
    const l = s.live || {};
    if (!s.on || l.state === "idle" || l.state === "held" || !l.state) return "";
    if (l.state === "ok") return `<span class="ok">✓ Live Check: Tidal is playing it</span>` + (l.pos != null ? ` <span class="muted">(at ${mmss(l.pos)} on Tidal)</span>` : "");
    if (l.state === "waiting") return `<span class="muted">Live Check: waiting for Tidal to start it${l.retried ? " (trying it again)" : ""}…</span>`;
    return `<span class="bad">Not Playing on Tidal: ${esc(l.why || "")}</span>` + (l.since ? ` <span class="muted">(since ${esc(when(l.since))}${l.retried ? ", tried once more" : ""})</span>` : "")
      + (s.helper?.beats === false ? ` <span class="muted">(install the latest StormAmp Server for the full check)</span>` : "");
  };
  const tallyLine = (s) => {
    const t = s.tally || {};
    if (!t.songs) return "Last 7 days: nothing to count yet.";
    const pc = t.heard ? Math.round(100 * Math.min(t.onTidal, t.heard) / t.heard) : 0;
    const hm = (s) => s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : mmss(s);
    return `Last 7 days: Tidal played along for <b>${pc}%</b> of your listening (${hm(t.onTidal)} of ${hm(t.heard)}) · `
      + `<b>${t.counted} of ${t.songs}</b> songs played 30 s or more on Tidal` + (t.missed ? ` · <span class="bad">${t.missed} not counted</span>` : "")
      + (t.reported ? ` · ${t.reported} reported to Tidal` : "");
  };
  const playMarks = (r) => {
    if (r.held) return ` <span class="muted">(Tidal busy on another device)</span>`;
    if (!("tidal" in r)) return "";
    const heard = r.heard || 0, on = r.tidal || 0;
    if (!heard && !on) return r.trouble ? ` <span class="bad" title="${esc(r.trouble)}">Didn't Play</span>` : "";
    let m = ` <span class="${on >= 30 || on >= heard - 5 ? "muted" : "bad"}">${mmss(on)} of ${mmss(heard)} on Tidal</span>`;
    if (r.reported) m += ` <span class="ok">✓ Reported to Tidal</span>`;
    if (r.trouble && on < 30) m += ` <span class="bad" title="${esc(r.trouble)}">Didn't Play</span>`;
    return m;
  };
  const addrList = (s) => {
    const a = s.reports?.addrs || [];
    if (!a.length) return `<p class="muted small">Nothing seen yet: it shows once Tidal's page sends something while a song plays.</p>`;
    return `<ul class="tp-list">${a.map((x) => `<li data-k="${esc(x.addr)}"><code>${esc(x.addr)}</code> <span class="muted">· ${x.n}× · ${esc(String(x.status))} · ${esc(when(x.at))}</span>${x.report ? ` <span class="ok">(play report)</span>` : ""}</li>`).join("")}</ul>`;
  };
  const instead = (x) => x.standin ? ` <span class="muted">(stand-in on Tidal: ${esc(x.standin)})</span>` : "";
  const nowLine = (s) => !s.on || !s.now ? "" : s.now.tid ? `Now: ${esc(s.now.title)} · ${esc(s.now.artist)}${instead(s.now)}`
    : `Now: ${esc(s.now.title)} · ${esc(s.now.artist)}: <span class="muted">${esc(s.now.why || "looking it up on Tidal…")}</span>`;
  const list = (s) => s.recent?.length ? `<ul class="tp-list">${s.recent.map((r) => `<li data-k="${esc(String(r.at))}">${esc(r.title)} <span class="muted">· ${esc(r.artist)} · ${esc(when(r.at))}</span>${instead(r)}${playMarks(r)}${seenMark(s, r)}</li>`).join("")}</ul>`
    : `<p class="muted small">Nothing yet.</p>`;
  // A box's HTML, left alone while it's the same (this page is redrawn every 5 s)
  const put = (el, html) => { if (el._html !== html) { el._html = html; el.innerHTML = html; } };
  // A scrolling list (ul.tp-list in `box`) brought up to date row by row (data-k), never rebuilt: a new ul starts at the
  // top, which threw the scroll bar back there every 5 s, even in the middle of a drag (20 Dec 2026). With `hold`, the
  // rows in view stay where they are when a new one comes in above them (unless it's at the top: then it shows).
  const putList = (box, html, hold) => {
    const t = document.createElement("template");
    t.innerHTML = html;
    const now = box.querySelector(":scope > ul"), next = t.content.querySelector("ul");
    if (!now || !next) return put(box, html);
    box._html = null;
    const top = now.scrollTop, had = new Map([...now.children].map((li) => [li.dataset.k, li]));
    const seen = hold && top > 0 ? [...now.children].find((li) => li.offsetTop + li.offsetHeight > now.offsetTop + top) : null;
    const was = seen ? seen.offsetTop : 0;
    [...next.children].forEach((li, i) => {
      let el = had.get(li.dataset.k);
      if (!el) el = li;
      else {
        had.delete(li.dataset.k);
        if (el.innerHTML !== li.innerHTML) el.innerHTML = li.innerHTML;
      }
      if (now.children[i] !== el) now.insertBefore(el, now.children[i] || null);
    });
    for (const li of had.values()) li.remove();
    const to = seen?.isConnected ? top + seen.offsetTop - was : top;
    if (now.scrollTop !== to) now.scrollTop = to;
  };
  await dialog("Pay Back on Tidal", `<div class="tp-page">
    <p class="small">Songs you play from your library also play on Tidal at the same time, on your own Tidal account, so the
      artist is paid as if you'd streamed them there. It plays in a hidden Tidal player on the StormAmp PC with the sound off,
      and follows you: it pauses, skips and stops when you do, and never plays on past the song.</p>
    <div class="set-card">
      <label class="set-row"><span class="set-text"><b>On</b><small>Only your plays, only songs matched to Tidal
        (as for syncing playlists), and only while you're online. Plays a phone kept offline aren't played later.</small></span>
        <input type="checkbox" class="switch" id="tpOn" ${st.on ? "checked" : ""}></label>
      <label class="set-row"><span class="set-text"><b>Stand-Ins</b><small>A song Tidal hasn't got (or whose match is
        waiting in Review) plays one of the same artist's songs instead: one from the same album if Tidal has it, else a
        different one of their popular songs each time. Only when Tidal has just one artist by that name, and never for
        a song you skipped on the Tidal page.</small></span>
        <input type="checkbox" class="switch" id="tpStand" ${st.standin ? "checked" : ""}></label>
      <label class="set-row"><span class="set-text"><b>Resume After (Minutes)</b><small>When your Tidal starts playing
        on another device, this waits this long before taking Tidal back with your next song. 0: only when you press
        Resume Now.</small></span>
        <input type="number" class="set-num" id="tpAfter" min="0" max="1440" step="5" value="${st.resumeAfter ?? 120}"></label>
      <label class="set-row"><span class="set-text"><b>Tell Me When It Stops</b><small>Every 10 seconds StormAmp checks
        that Tidal's own player is really playing your song. If it isn't, it tries the song once more, then tells your
        phone (or the StormAmp app on a PC) "Not playing on Tidal", at most every 10 minutes (signed out of Tidal: once a day). Needs the latest StormAmp
        app, with Pay Back on Tidal ticked in its Notifications.</small></span>
        <input type="checkbox" class="switch" id="tpNotify" ${st.notify !== false ? "checked" : ""}></label>
      <div class="set-row"><span class="set-text"><b>Check on Last.fm</b><small>Checks that each play below really reached
        Tidal: link Last.fm in Tidal's own settings, so Tidal sends Last.fm what it plays, then type your Last.fm username
        here. StormAmp only reads your Last.fm (with the API key in Information Providers); it never sends plays there.</small>
        <small id="tpLfm">${lfmLine(st)}</small></span>
        <span class="tp-btns"><input type="text" id="tpLfmUser" maxlength="15" autocomplete="off" spellcheck="false"
          placeholder="Last.fm Username" aria-label="Last.fm username" value="${esc(st.lastfm?.user || "")}">
        <button type="button" id="tpLfmCheck" ${st.lastfm?.user ? "" : "disabled"}>Check Now</button></span></div>
      <div class="set-row"><span class="set-text"><b>Tidal Player</b><small id="tpHelper">${helperLine(st)}</small>
        <small id="tpNow">${nowLine(st)}</small><small id="tpLive">${liveLine(st)}</small></span>
        <span class="tp-btns"><button type="button" id="tpResume" ${st.on && st.held ? "" : "hidden"}>Resume Now</button>
        <button type="button" id="tpShow" ${st.on ? "" : "disabled"}>Show Tidal Window</button></span></div>
    </div>
    <h4>Your Plays Lately</h4>
    <p class="small" id="tpTally">${tallyLine(st)}</p>
    <div id="tpList">${list(st)}</div>
    <details class="small"><summary>What Tidal's Page Sent</summary>
      <p class="muted small">Where Tidal's page sent things while it played, and whether they went through: never what
        was in them, and nothing from signing in. A play report that went through marks the plays above Reported to Tidal.
        <span id="tpRep">${st.reports?.at ? `Last report: ${esc(when(st.reports.at))}.` : ""}</span></p>
      <div id="tpAddrs">${addrList(st)}</div></details>
    <p class="muted small">Good to know: Tidal plays in one place at a time, so if you start Tidal itself somewhere else, it
      stops here and waits, rather than take Tidal back: for the Resume After time, or until you press Resume Now (here,
      or in the tray icon's menu on the StormAmp PC). Listening in two places in StormAmp, the one that
      started last is followed. Whether a muted play pays the same as one you hear is up to Tidal:
      nobody outside Tidal can see that, but Check on Last.fm shows which plays Tidal counted. Not Seen: Tidal didn't
      send that one to Last.fm (Last.fm only counts a song once half of it, or 4 minutes, has played). The list is kept
      for 14 days.</p>
  </div>`, {
    ok: "", cancel: "Close",
    onOpen: (b) => {
      const redraw = (s) => {
        st = s;
        b.querySelector("#tpOn").checked = s.on;
        b.querySelector("#tpStand").checked = !!s.standin;
        b.querySelector("#tpShow").disabled = !s.on;
        b.querySelector("#tpResume").hidden = !(s.on && s.held);
        put(b.querySelector("#tpLfm"), lfmLine(s));
        b.querySelector("#tpLfmCheck").disabled = !s.lastfm?.user || !!s.lastfm?.busy;
        // (one refused - data-held - stays as typed till it's changed and saved: 23 Dec 2026, the user's rule)
        const lu = b.querySelector("#tpLfmUser");
        if (document.activeElement !== lu && !lu.dataset.held) lu.value = s.lastfm?.user || "";
        const after = b.querySelector("#tpAfter");
        if (document.activeElement !== after && !after.dataset.held) after.value = s.resumeAfter ?? 120;
        put(b.querySelector("#tpHelper"), helperLine(s));
        put(b.querySelector("#tpNow"), nowLine(s));
        putList(b.querySelector("#tpList"), list(s), true);
        b.querySelector("#tpNotify").checked = s.notify !== false;
        put(b.querySelector("#tpLive"), liveLine(s));
        put(b.querySelector("#tpTally"), tallyLine(s));
        b.querySelector("#tpRep").textContent = s.reports?.at ? `Last report: ${when(s.reports.at)}.` : "";
        putList(b.querySelector("#tpAddrs"), addrList(s));
      };
      b.querySelector("#tpNotify").onchange = async (ev) => {
        try { redraw(await api("/api/tidalmirror", { notify: ev.target.checked })); }
        catch (e) { ev.target.checked = !ev.target.checked; toast(e.message, 8000); }
      };
      b.querySelector("#tpOn").onchange = async (ev) => {
        try { redraw(await api("/api/tidalmirror", { on: ev.target.checked })); }
        catch (e) { ev.target.checked = !ev.target.checked; toast(e.message, 8000); }
      };
      b.querySelector("#tpStand").onchange = async (ev) => {
        try { redraw(await api("/api/tidalmirror", { standin: ev.target.checked })); }
        catch (e) { ev.target.checked = !ev.target.checked; toast(e.message, 8000); }
      };
      const hold = (el, on) => { if (on) el.dataset.held = "1"; else delete el.dataset.held; el.classList.toggle("bad", on); };
      b.querySelector("#tpAfter").onchange = async (ev) => {
        const el = ev.target, n = Math.round(Number(el.value));
        if (el.value === "" || !Number.isFinite(n)) { hold(el, true); return toast("Resume After needs a number of minutes", 5000); }
        try { hold(el, false); redraw(await api("/api/tidalmirror", { resumeAfter: Math.max(0, Math.min(1440, n)) })); toast(st.resumeAfter ? `Takes Tidal back ${st.resumeAfter} minutes after another device took it` : "Waits for Resume Now", 4000); }
        catch (e) { hold(el, true); toast(e.message, 8000); }
      };
      b.querySelector("#tpLfmUser").onchange = async (ev) => {
        const el = ev.target;
        try { hold(el, false); redraw(await api("/api/tidalmirror", { lastfmUser: el.value.trim() })); toast(st.lastfm?.user ? "Checking your Last.fm…" : "Check on Last.fm is off", 4000); }
        catch (e) { hold(el, true); toast(e.message, 8000); }
      };
      b.querySelector("#tpLfmCheck").onclick = async () => {
        try { redraw(await api("/api/tidalmirror", { lastfmCheck: true })); setTimeout(async () => { try { if (b.isConnected) redraw(await api("/api/tidalmirror")); } catch {} }, 2500); }
        catch (e) { toast(e.message, 8000); }
      };
      b.querySelector("#tpResume").onclick = async () => {
        try { redraw(await api("/api/tidalmirror", { resume: true })); toast("Playing along on Tidal again (this takes Tidal from the other device)", 5000); }
        catch (e) { toast(e.message, 8000); }
      };
      b.querySelector("#tpShow").onclick = async () => {
        try { redraw(await api("/api/tidalmirror", { show: true })); toast("The Tidal window opens on the StormAmp PC", 5000); }
        catch (e) { toast(e.message, 8000); }
      };
      // (kept up to date while it's open: what's playing changes as you listen)
      const tick = setInterval(async () => {
        if (!b.isConnected) return clearInterval(tick);
        try { redraw(await api("/api/tidalmirror")); } catch {}
      }, 5000);
    },
  });
}
