// What's This Song? (9 Dec 2026, the owner's ask: "Shazam like feature?"): the header's microphone button listens
// for about LISTEN_S seconds, the StormAmp server names the song with Shazam (recognise.py: only Shazam's fingerprint
// of the sound leaves the server, the recording itself is never kept), and the answer can be played, added to a
// playlist, or looked for on the music services through the library's own search (On Tidal's Get From Tidal, On
// YouTube Music). Each person turns it on for themselves the first time; what was named goes in their Recognised list.
//
// Where it shows: any browser that can record (a secure page: https:// or this PC itself), the Windows app, and the
// Android app from the version that lends its page the microphone (MainActivity onPermissionRequest, Bridge.mic(): an
// older app has no way to, so the button stays hidden there). Not on the TV.
(() => {
  const LISTEN_S = 12;       // (Shazam's own window; recognise.py also checks a doubtful answer with its first and last 6 s)
  const btn = $("#btnRecog");
  const appMic = () => { try { return window.PlaylistsApp?.mic?.() === true; } catch { return false; } };
  const can = () => !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder && window.isSecureContext && (!window.PlaylistsApp || appMic()));
  btn.hidden = !can();
  if (btn.hidden) return;

  const R = { st: null, rec: null, stream: null, timer: null, body: null, busy: false, last: null };

  const MIC = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v4M8 21h8"/></svg>`;
  const ago = (at) => {
    const s = Math.max(0, Date.now() / 1000 - at);
    if (s < 90) return "just now";
    if (s < 5400) return `${Math.round(s / 60)} min ago`;
    if (s < 129600) return `${Math.round(s / 3600)} h ago`;
    return new Date(at * 1000).toLocaleDateString();
  };

  function stopMic() {
    clearInterval(R.timer); R.timer = null;
    try { if (R.rec && R.rec.state !== "inactive") R.rec.stop(); } catch {}
    R.stream?.getTracks().forEach((t) => t.stop());
    R.stream = null;
  }

  // one found song: the big card for a fresh answer, or a row in the Recognised list
  function songHtml(e, big) {
    // (the library's cover when it has the song; Shazam's own is on Apple's site, which the page doesn't load from)
    const art = e.cover ? `<img class="rg-art" src="${thumbUrl(e.cover, 240)}" alt="" loading="lazy">` : `<div class="rg-art rg-noart">${MIC}</div>`;
    const sub = [e.artist, e.album, e.year].filter(Boolean).map(esc).join(" · ");
    const acts = (e.track ? `<button type="button" data-rg="play" data-id="${esc(e.id)}">Play</button><button type="button" data-rg="add" data-id="${esc(e.id)}">Add to Playlist…</button>`
      : `<span class="muted small">Not in your library</span>`) +
      `<button type="button" data-rg="find" data-id="${esc(e.id)}" title="The library's search, with On Tidal and On YouTube Music">Search Everywhere</button>` +
      (big ? "" : `<button type="button" class="ghost icon rg-x" data-rg="forget" data-id="${esc(e.id)}" aria-label="Remove from Recognised" title="Remove">✕</button>`);
    return `<div class="rg-song${big ? " rg-big" : ""}">${art}<div class="rg-meta"><div class="rg-t">${esc(e.title)}</div>` +
      `<div class="muted small">${sub}${big ? "" : ` · ${ago(e.at)}`}</div><div class="rg-acts">${acts}</div></div></div>`;
  }

  function render(note) {
    const b = R.body, st = R.st;
    if (!b || !b.isConnected) return;
    if (!st.ready) { b.innerHTML = `<p>${esc(st.why || "Song recognition isn't available on this server.")}</p>`; return; }
    if (!st.on) {
      b.innerHTML = `<p>Hold your device near the music and tap Listen. It records about ${LISTEN_S} seconds, and your StormAmp
        server asks Shazam what the song is.</p>
        <ul class="small"><li>It only listens when you tap Listen, and stops after ${LISTEN_S} seconds.</li>
        <li>The recording isn't kept anywhere. Your server sends Shazam a fingerprint of the sound, as the Shazam app does.</li>
        <li>What it finds goes in your own Recognised list, which you can clear.</li>
        <li>It uses Shazam unofficially: if Shazam changes things, it may stop working for a while.</li></ul>
        <div class="rg-row"><button type="button" class="primary" data-rg="on">Turn On</button></div>`;
      return;
    }
    const hist = st.history.filter((e) => !R.last || e.id !== R.last.id);
    b.innerHTML = `<div class="rg-listen"><button type="button" class="primary rg-go" data-rg="listen" ${R.busy ? "disabled" : ""}>${MIC}<span>${R.busy ? esc(R.busy) : "Listen"}</span></button>
      <div class="rg-note muted" role="status">${note || ""}</div></div>
      ${R.last ? songHtml(R.last, true) : ""}
      <h4 class="rg-h">Recognised${st.history.length ? ` <button type="button" class="ghost small" data-rg="clear">Clear All</button>` : ""}</h4>
      ${hist.length ? hist.map((e) => songHtml(e, false)).join("") : `<p class="muted small">${st.history.length ? "" : "Songs you find show here."}</p>`}
      <p class="small"><button type="button" class="ghost small" data-rg="off">Turn Off</button></p>`;
  }

  async function load() {
    R.st = await api("/api/recognise");
    render();
  }

  // the recording as base64, for the JSON body
  const b64 = (blob) => new Promise((ok, bad) => {
    const fr = new FileReader();
    fr.onload = () => ok(String(fr.result).split(",")[1] || "");
    fr.onerror = () => bad(fr.error);
    fr.readAsDataURL(blob);
  });

  // (10 Dec: in the car Android lent the page the car's hands-free microphone - a phone-call line, which takes the
  // car's own music out as echo and often stops it - so nothing was named, while Shazam's app, which always uses the
  // phone's own microphone, named it. Chrome on Android calls the phone's own "Speakerphone" and picks a Bluetooth
  // headset before it when one's connected, so the phone's own is asked for by name.)
  const AUDIO = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  const OWN_MIC = /speakerphone|built-?in|internal/i;
  const FAR_MIC = /bluetooth|headset|hands-?free|\bsco\b|\bcar\b/i;
  const micName = (s) => s?.getAudioTracks?.()[0]?.label || "";
  async function ownMic(stream) {
    try {
      if (!/Android/i.test(navigator.userAgent) || OWN_MIC.test(micName(stream))) return stream;
      const own = (await navigator.mediaDevices.enumerateDevices()).find((d) => d.kind === "audioinput" && OWN_MIC.test(d.label));
      if (!own) return stream;
      stream.getTracks().forEach((t) => t.stop());
      return await navigator.mediaDevices.getUserMedia({ audio: { ...AUDIO, deviceId: { exact: own.deviceId } } });
    } catch {
      return stream.getAudioTracks().some((t) => t.readyState === "live") ? stream : navigator.mediaDevices.getUserMedia({ audio: AUDIO });
    }
  }

  async function listen() {
    if (R.busy) return;
    const box = R.body;
    let stream;
    try {
      // (the sound as it is: the browser's call-tidying filters would take the music out as "noise")
      stream = await ownMic(await navigator.mediaDevices.getUserMedia({ audio: AUDIO }));
    } catch (e) {
      if (!box?.isConnected || R.body !== box) return;          // (closed meanwhile: nothing to say it in)
      const blocked = e?.name === "NotAllowedError" || e?.name === "SecurityError";
      const where = window.PlaylistsApp ? "Android's Settings › Apps › StormAmp › Permissions" : "the browser's site settings";
      return render(blocked ? `The microphone is blocked for StormAmp. Allow it in ${where}, then try again.` : `Couldn't use the microphone: ${esc(e?.message || e)}`);
    }
    // (the box closed while Android or the browser was asking for the microphone: it's let go at once, not left
    // recording 12 s with nothing on screen: audit 2026-12-11, 41)
    if (!box?.isConnected || R.body !== box || R.busy) { stream.getTracks().forEach((t) => t.stop()); return; }
    R.stream = stream;
    const heard = micName(stream);
    const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus", "audio/webm"].find((t) => MediaRecorder.isTypeSupported?.(t));
    const chunks = [];
    let rec;
    try { rec = R.rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined); }
    catch (e) { stopMic(); return render(`Couldn't record here: ${esc(e?.message || e)}`); }
    rec.ondataavailable = (ev) => { if (ev.data?.size) chunks.push(ev.data); };
    const done = new Promise((ok) => { rec.onstop = ok; });
    rec.start();
    let left = LISTEN_S;
    R.busy = `Listening… ${left}`;
    render();
    R.timer = setInterval(() => {
      left--;
      if (left > 0) { R.busy = `Listening… ${left}`; const s = R.body?.querySelector(".rg-go span"); if (s) s.textContent = R.busy; }
      else stopMic();
    }, 1000);
    await done;
    stopMic();
    if (!R.body?.isConnected) { R.busy = false; return; }      // (closed while listening: nothing sent)
    R.busy = "Naming it…";
    render();
    let note = "";
    try {
      const audio = await b64(new Blob(chunks, { type: rec.mimeType || type || "audio/webm" }));
      chunks.length = 0;
      const r = await api("/api/recognise", { audio });
      if (r.match) {
        R.last = r.match;
        // (the server's list as it is now: the same song found again within the hour replaced its old entry there)
        try { R.st = await api("/api/recognise"); }
        catch { R.st.history = [r.match, ...R.st.history.filter((e) => e.id !== r.match.id)]; }
      } else {
        R.last = null;
        note = r.silent ? "Nothing was heard. Is the microphone muted or covered?" : "Couldn't name that one. Get closer to the music and try again.";
        if (FAR_MIC.test(heard)) note += ` It listened through ${esc(heard)}: a car's or headset's microphone is made for calls and takes music out. Disconnect it, or use the device's own microphone.`;
      }
    } catch (e) {
      note = esc(e.message);
    }
    R.busy = false;
    render(note);
  }

  async function act(b) {
    const what = b.dataset.rg, id = b.dataset.id;
    const e = id ? R.st.history.find((x) => x.id === id) || (R.last?.id === id ? R.last : null) : null;
    try {
      if (what === "on" || what === "off") {
        R.st.on = (await api("/api/recognise/on", { on: what === "on" })).on;
        if (!R.st.on) R.last = null;
        return render();
      }
      if (what === "listen") return listen();
      if (what === "clear") {
        if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "Clear Them All?"; return; }
        await api("/api/recognise/forget", { all: true });
        R.st.history = []; R.last = null;
        return render();
      }
      if (!e) return;
      if (what === "forget") {
        await api("/api/recognise/forget", { ids: [id] });
        R.st.history = R.st.history.filter((x) => x.id !== id);
        return render();
      }
      $("#dlg").close();
      if (what === "play") playQueue([e.track], 0, "Identify Song", { song: true });
      else if (what === "add") addToPlaylist([e.track]);
      else if (what === "find") topSearch(`${e.title} ${e.artist}`.replace(/\s*[([].*?[)\]]/g, "").trim());
    } catch (err) { toast(err.message, 6000); }
  }

  btn.onclick = async () => {
    if (S.offline) return toast("Identify Song needs the StormAmp server");
    R.last = null;
    dialog("Identify Song", `<p class="muted">Loading…</p>`, {
      ok: "", cancel: "Close",
      onOpen: (body) => {
        R.body = body;
        body.classList.add("rg");
        body.onclick = (ev) => { const b = ev.target.closest("button[data-rg]"); if (b) act(b); };
        load().catch((e) => { body.innerHTML = `<p class="bad">${esc(e.message)}</p>`; });
      },
    }).then(() => { stopMic(); R.body = null; });
  };
})();
