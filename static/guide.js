"use strict";
// The StormAmp guide (guide.html, 2026-11-13): the README.md that comes with the server (/api/guide, whoever's
// signed in), as a wiki page: contents on the left (the part you're reading lit up), every heading linkable
// (guide.html#server-updates), and search across it all (/ or Ctrl+K), with the words found marked in the page.
// The Markdown is what the README uses: headings, paragraphs, lists (nested), tables, `code`, **bold**, *italic*,
// links, and code blocks.
//
// It draws into a root: guide.html's own page, or (2026-12-10) a full-screen panel over the app on phones and in
// the StormAmp apps (activity.js openGuide), so reading it never leaves the app - going to guide.html did, and
// coming back opened the app again from the start. In the panel: no page history or address of its own (a link
// to another part, or to What's New, opens it in the same panel), the headings' ids start "g-" (none can be one
// of the app's), and stop() takes its listeners away with it.
(() => {
function mount(root, opts = {}) {
  const inApp = !!opts.inApp;
  const IDP = inApp ? "g-" : "";
  const $ = (s) => root.querySelector(s);
  const scroller = inApp ? root : window;
  const on = [];                                   // (every listener outside the root, for stop())
  const listen = (el, ev, fn, o) => { el.addEventListener(ev, fn, o); on.push([el, ev, fn, o]); };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // (lower case without accents, the same length as what it came from, so places found in it are places in the text)
  const fold = (s) => s.replace(/[^\u0000-\u007f]/g, (c) => { const b = c.normalize("NFKD")[0]; return b && b.length === c.length ? b : c; }).toLowerCase();
  const doc = $("#gDoc"), toc = $("#gTocNav"), q = $("#gQ"), res = $("#gRes");
  // Which document: the README, or (?doc=) another README it links to (the server says which may be: GUIDE_DOCS)
  const DOC = (inApp ? opts.doc : new URLSearchParams(location.search).get("doc")) || "README.md";
  // a link to another README (relative to this one's folder), or the changelog → that one in the guide; anything else: null
  function docLink(url) {
    const [path, hash] = url.split("#");
    if (!/(^|\/)(README|CHANGELOG)\.md$/.test(path)) return null;
    const parts = DOC.split("/").slice(0, -1);
    for (const seg of path.split("/")) { if (seg === "..") parts.pop(); else if (seg && seg !== ".") parts.push(seg); }
    const to = parts.join("/");
    return (to === "README.md" ? "/guide.html" : `/guide.html?doc=${encodeURIComponent(to)}`) + (hash ? "#" + hash : "");
  }

  // ---------------------------------------------------------------- Markdown
  function inline(text) {
    const codes = [];
    let s = esc(text).replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => {
      const url = u.replace(/&amp;/g, "&");
      if (/^https?:\/\//i.test(url)) return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${t}</a>`;
      if (url.startsWith("#")) return `<a href="#${esc(IDP + url.slice(1))}">${t}</a>`;
      const to = docLink(url);
      if (to) return `<a href="${esc(to)}">${t}</a>`;
      return t;                                   // (a file in the project's repository: not on this server)
    });
    s = s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[\s(“"'/])\*(?![\s*])([^*]+?)\*(?=[\s).,:;!?”"'/]|$)/g, "$1<em>$2</em>");
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
  }
  const ITEM = /^( *)([-*]|\d+\.) +/;
  function list(buf) {
    // each item: its text, then any code block in it (```, indented under the item) and the text after that
    const items = [];
    let fence = null;
    for (const x of buf) {
      const last = items[items.length - 1];
      if (fence) {
        if (/^\s*```/.test(x)) { last.parts.push(`<pre><code>${esc(fence.lines.join("\n"))}</code></pre>`, ""); fence = null; }
        else fence.lines.push(x.slice(Math.min(fence.ind, x.search(/\S|$/))));
        continue;
      }
      const f = /^( *)```/.exec(x);
      if (f && last) { fence = { ind: f[1].length, lines: [] }; continue; }
      const m = ITEM.exec(x);
      if (m) items.push({ ind: m[1].length, ord: /\d/.test(m[2]), parts: [x.slice(m[0].length)] });
      else if (last) last.parts[last.parts.length - 1] += " " + x.trim();
    }
    const body = (it) => it.parts.map((s, k) => (k % 2 ? s : s.trim() ? (k ? `<p>${inline(s)}</p>` : inline(s)) : "")).join("");
    let html = "";
    const stack = [];
    for (const it of items) {
      while (stack.length > 1 && it.ind < stack[stack.length - 1].ind) html += `</li></${stack.pop().tag}>`;
      // (a numbered list straight after a bulleted one at the same depth, or the other way: a list of its own)
      const t0 = stack[stack.length - 1];
      if (t0 && it.ind === t0.ind && t0.tag !== (it.ord ? "ol" : "ul")) html += `</li></${stack.pop().tag}>`;
      const top = stack[stack.length - 1];
      if (!top || it.ind > top.ind) { const tag = it.ord ? "ol" : "ul"; html += `<${tag}>`; stack.push({ ind: it.ind, tag }); }
      else html += "</li>";
      html += `<li>${body(it)}`;
    }
    while (stack.length) html += `</li></${stack.pop().tag}>`;
    return html;
  }
  function table(rows) {
    const cells = (r) => r.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
    const body = rows.slice(/^\|[\s:|-]+$/.test(rows[1] || "") ? 2 : 1);
    return `<div class="tw"><table><thead><tr>${cells(rows[0]).map((h) => `<th>${inline(h)}</th>`).join("")}</tr></thead><tbody>` +
      body.map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("") + "</tbody></table></div>";
  }
  // (a picture on a line of its own, from docs/screenshots: shown if this server has it (pics, /api/guide's
  // {name: [width, height]}), its place kept while it loads; anything else, nothing)
  function picture(l, pics) {
    const m = /^\s*!\[([^\]]*)\]\((?:\.\.\/)*docs\/screenshots\/([a-z0-9-]+\.png)\)\s*$/.exec(l);
    const size = m && Object.hasOwn(pics, m[2]) && pics[m[2]];
    return size ? `<p class="gpic"><img src="/api/guide?picture=${m[2]}" alt="${esc(m[1])}" width="${+size[0]}" height="${+size[1]}" loading="lazy" decoding="async"></p>` : "";
  }
  function render(md, pics = {}) {
    const lines = md.replace(/\r\n?/g, "\n").split("\n");
    const out = [], ids = new Set();
    const slug = (t) => {
      const b = fold(t).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "section";
      let id = IDP + b, n = 2;
      while (ids.has(id)) id = `${IDP}${b}-${n++}`;
      ids.add(id);
      return id;
    };
    const special = (l) => /^(#{1,6} |```|\|)/.test(l) || ITEM.test(l);
    let i = 0;
    while (i < lines.length) {
      const l = lines[i];
      let m;
      if (!l.trim()) { i++; continue; }
      // (a line that's just a picture, ![..](..): shown if it's one of the guides' own (picture()). One that isn't, and
      // the HTML that holds GitHub's banner, <p align>, <picture>, <source>, <img>, is left out: as text they'd show as
      // code. Never let in as HTML either.)
      if (/^\s*(!\[[^\]]*\]\([^)\s]+\)|<\/?(p|picture|source|img)\b[^<>]*>)\s*$/i.test(l)) { const pic = picture(l, pics); if (pic) out.push(pic); i++; continue; }
      if ((m = /^(#{1,6}) +(.*?)\s*#*\s*$/.exec(l))) {
        const lv = m[1].length, id = slug(m[2].replace(/[`*]/g, ""));
        out.push(`<h${lv} id="${id}">${lv > 1 ? `<a class="anchor" href="#${id}" aria-label="Link to this part">#</a>` : ""}${inline(m[2])}</h${lv}>`);
        i++;
      } else if (/^```/.test(l)) {
        const buf = [];
        for (i++; i < lines.length && !/^```/.test(lines[i]); i++) buf.push(lines[i]);
        i++;
        out.push(`<pre><code>${esc(buf.join("\n"))}</code></pre>`);
      } else if (/^ {4}/.test(l)) {
        const buf = [];
        while (i < lines.length && (/^ {4}/.test(lines[i]) || (!lines[i].trim() && /^ {4}/.test(lines[i + 1] || "")))) buf.push(lines[i++].slice(4));
        out.push(`<pre><code>${esc(buf.join("\n"))}</code></pre>`);
      } else if (/^\|/.test(l)) {
        const rows = [];
        while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
        out.push(table(rows));
      } else if (ITEM.test(l)) {
        const buf = [];
        let inFence = false;
        while (i < lines.length) {
          const x = lines[i];
          if (/^ +```/.test(x)) inFence = !inFence;
          if (inFence || /^ +```/.test(x)) { buf.push(x); i++; continue; }   // (a code block in an item, blank lines and all)
          if (x.trim() && (ITEM.test(x) || /^ +\S/.test(x))) { buf.push(x); i++; continue; }
          // (a blank line, then more of the list: still the list)
          let j = i;
          while (j < lines.length && !lines[j].trim()) j++;
          if (j > i && j < lines.length && (ITEM.test(lines[j]) || /^ {2,}\S/.test(lines[j]))) { i = j; continue; }
          break;
        }
        out.push(list(buf));
      } else {
        const buf = [];
        while (i < lines.length && lines[i].trim() && !(buf.length && special(lines[i]))) buf.push(lines[i++].trim());
        out.push(`<p>${inline(buf.join(" "))}</p>`);
      }
    }
    return out.join("\n");
  }

  // ---------------------------------------------------------------- the parts: for contents and search
  let parts = [];        // {id, level, title, path, el, nodes, text, f}
  function index() {
    parts = [];
    let cur = null, h2 = null;
    for (const el of doc.children) {
      const lv = /^H([1-4])$/.exec(el.tagName);
      if (lv) {
        const level = +lv[1], title = el.textContent.replace(/^#/, "").trim();
        if (level <= 2) h2 = level === 2 ? title : null;
        cur = { id: el.id, level, title: level === 1 ? "Introduction" : title, path: level > 2 && h2 ? h2 : "", el, nodes: [], text: "" };
        parts.push(cur);
      } else if (cur) { cur.nodes.push(el); cur.text += " " + el.textContent; }
    }
    for (const p of parts) { p.text = p.text.replace(/\s+/g, " ").trim(); p.f = fold(p.text); p.ft = fold(p.title + " " + p.path); }
  }
  function buildToc() {
    let html = "<ol>", open = false;
    for (const p of parts) {
      if (p.level === 1 || p.level === 2) {
        if (open) html += "</ol></li>";
        html += `<li data-id="${p.id}"><a href="#${p.id}" data-id="${p.id}">${esc(p.title)}</a><ol>`;
        open = true;
      } else if (p.level === 3 && open) html += `<li><a href="#${p.id}" data-id="${p.id}">${esc(p.title)}</a></li>`;
    }
    toc.innerHTML = html + (open ? "</ol></li>" : "") + "</ol>";
    toc.querySelectorAll("ol ol").forEach((o) => { if (!o.children.length) o.remove(); });
  }
  // (the part being read: the last heading above the top of the page, lit up in the contents)
  let lit = "";
  function spy() {
    let at = parts[0];
    const line = Math.max(100, innerHeight * 0.3);   // a part counts as being read once its heading is in the top third
    for (const p of parts) { const top = p.el.getBoundingClientRect().top; if (p.level <= 3 && top < line) at = p; else if (top >= line) break; }
    if (!at || at.id === lit) return;
    lit = at.id;
    toc.querySelectorAll("a.on").forEach((a) => a.classList.remove("on"));
    toc.querySelectorAll("li.open").forEach((li) => li.classList.remove("open"));
    const a = toc.querySelector(`a[data-id="${CSS.escape(at.id)}"]`);
    if (!a) return;
    a.classList.add("on");
    a.closest("nav > ol > li")?.classList.add("open");
    const r = a.getBoundingClientRect(), t = toc.getBoundingClientRect();
    if (getComputedStyle(toc).position === "sticky" && (r.top < t.top + 10 || r.bottom > t.bottom - 10)) a.scrollIntoView({ block: "center" });
  }
  let spyQueued = false;
  listen(scroller, "scroll", () => { if (!spyQueued) { spyQueued = true; requestAnimationFrame(() => { spyQueued = false; spy(); }); } }, { passive: true });

  // ---------------------------------------------------------------- search
  const wordsOf = (s) => [...new Set(fold(s).split(/[^a-z0-9#.\-_]+/).filter((w) => w.length > 1 || /\d/.test(w)))];
  // (text with the words marked: found in its folded copy, cut from the real one)
  function marked(text, words) {
    const f = fold(text), spans = [];
    for (const w of words) for (let k = f.indexOf(w); k >= 0; k = f.indexOf(w, k + w.length)) spans.push([k, k + w.length]);
    spans.sort((a, b) => a[0] - b[0]);
    let html = "", at = 0;
    for (const [a, b] of spans) { if (a < at) continue; html += esc(text.slice(at, a)) + `<mark>${esc(text.slice(a, b))}</mark>`; at = b; }
    return html + esc(text.slice(at));
  }
  function find(query) {
    const words = wordsOf(query);
    if (!words.length) return { words, hits: [] };
    const hits = [];
    for (const p of parts) {
      if (!words.every((w) => p.f.includes(w) || p.ft.includes(w))) continue;
      let score = p.level === 2 ? 1 : 0;
      for (const w of words) {
        if (fold(p.title).includes(w)) score += 25;
        else if (p.ft.includes(w)) score += 6;
        let n = 0;
        for (let k = p.f.indexOf(w); k >= 0 && n < 25; k = p.f.indexOf(w, k + w.length)) n++;
        score += n;
      }
      if (words.length > 1 && p.f.includes(words.join(" "))) score += 15;     // (the words together)
      hits.push({ p, score });
    }
    hits.sort((a, b) => b.score - a.score);
    return { words, hits: hits.slice(0, 40) };
  }
  function snippet(p, words) {
    let k = -1;
    for (const w of words) { const x = p.f.indexOf(w); if (x >= 0 && (k < 0 || x < k)) k = x; }
    if (k < 0) return esc(p.text.slice(0, 170)) + (p.text.length > 170 ? "…" : "");
    let a = Math.max(0, k - 60);
    if (a > 0) { const sp = p.text.indexOf(" ", a); if (sp >= 0 && sp < k) a = sp + 1; }
    const b = Math.min(p.text.length, a + 190);
    return (a > 0 ? "…" : "") + marked(p.text.slice(a, b), words) + (b < p.text.length ? "…" : "");
  }
  let found = { words: [], hits: [] }, sel = 0;
  function showResults() {
    found = find(q.value);
    sel = 0;
    if (!q.value.trim()) { res.hidden = true; return; }
    const n = found.hits.length;
    res.innerHTML = `<div class="n">${n ? `${n === 40 ? "The first 40" : n} part${n === 1 ? "" : "s"} of the guide` : "Nothing in the guide has all of those words."}</div>` +
      found.hits.map(({ p }, i) => `<a href="#${p.id}" data-i="${i}" role="option" class="${i === 0 ? "on" : ""}">
        ${p.path ? `<div class="p">${esc(p.path)}</div>` : ""}<div class="t">${marked(p.title, found.words)}</div>
        <div class="s">${snippet(p, found.words)}</div></a>`).join("");
    res.hidden = false;
  }
  function choose(i) {
    const h = found.hits[i];
    if (!h) return;
    res.hidden = true;
    if (!inApp) history.pushState(null, "", "#" + h.p.id);
    go(h.p.id, found.words);
  }
  // (marks the words in a part of the page; the last ones marked are taken away first)
  function unmark() {
    doc.querySelectorAll("mark.hit").forEach((m) => m.replaceWith(document.createTextNode(m.textContent)));
    doc.normalize();
  }
  function markIn(p, words) {
    for (const root of [p.el, ...p.nodes]) {
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const texts = [];
      for (let t; (t = walk.nextNode());) if (!t.parentElement.closest(".anchor")) texts.push(t);
      for (const t of texts) {
        const html = marked(t.data, words);
        if (!html.includes("<mark>")) continue;
        const span = document.createElement("span");
        span.innerHTML = html.replace(/<mark>/g, '<mark class="hit">');
        t.replaceWith(...span.childNodes);
      }
    }
    return doc.querySelector("mark.hit");
  }
  function go(id, words) {
    unmark();
    const p = parts.find((x) => x.id === id);
    const el = p ? p.el : root.querySelector("#" + CSS.escape(id));
    if (!el) return;
    root.classList.remove("toc-open");
    const m = p && words && words.length ? markIn(p, words) : null;
    (m || el).scrollIntoView({ block: m ? "center" : "start" });
    el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
    spy();
  }
  let t = 0;
  q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(showResults, 120); if (!q.value.trim()) unmark(); });
  q.addEventListener("focus", () => { if (q.value.trim()) showResults(); });
  q.addEventListener("keydown", (e) => {
    const n = found.hits.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!n) return;
      sel = (sel + (e.key === "ArrowDown" ? 1 : n - 1)) % n;
      res.querySelectorAll("a").forEach((a) => a.classList.toggle("on", +a.dataset.i === sel));
      res.querySelector(`a[data-i="${sel}"]`)?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") { e.preventDefault(); clearTimeout(t); if (res.hidden) showResults(); choose(sel); }
    else if (e.key === "Escape") { e.preventDefault(); if (!res.hidden) res.hidden = true; else { q.value = ""; unmark(); q.blur(); } }   // (in the panel: not closing it too)
  });
  res.addEventListener("mousedown", (e) => e.preventDefault());     // (the box keeps focus)
  res.addEventListener("click", (e) => { const a = e.target.closest("a[data-i]"); if (a) { e.preventDefault(); choose(+a.dataset.i); } });
  listen(document, "click", (e) => { if (!e.target.closest(".gsearch")) res.hidden = true; });
  // (in the panel, ahead of the app's own keys: its / is the guide's search while the guide is open)
  listen(inApp ? window : document, "keydown", (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "");
    if ((e.key === "/" && !typing) || (e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey))) { e.preventDefault(); e.stopPropagation(); q.focus(); q.select(); }
  }, inApp);

  // ---------------------------------------------------------------- contents on a phone; links within the page
  const tocBtn = $("#gToc");
  tocBtn.onclick = () => {
    document.documentElement.style.setProperty("--gh-h", $("#gHead").getBoundingClientRect().bottom + "px");
    const open = root.classList.toggle("toc-open");
    tocBtn.setAttribute("aria-expanded", String(open));
    // (opened at the part being read, not wherever the list was last scrolled to)
    if (open) toc.querySelector("a.on")?.scrollIntoView({ block: "center" });
  };
  root.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey) return;
    // (in the panel, a link to the guide or What's New: that one, in the same panel)
    const g = inApp && e.target.closest('a[href^="/guide.html"]');
    if (g) {
      e.preventDefault();
      const u = new URL(g.getAttribute("href"), location.origin);
      opts.open?.(u.searchParams.get("doc") || "README.md", u.hash.slice(1));
      return;
    }
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    e.preventDefault();
    const id = decodeURIComponent(a.getAttribute("href").slice(1));
    if (!inApp) history.pushState(null, "", "#" + id);
    go(id);
    tocBtn.setAttribute("aria-expanded", "false");
  });
  // (a hash that isn't proper %-encoding, as typed: not a URIError)
  const unhash = () => { try { return decodeURIComponent(location.hash.slice(1)); } catch { return location.hash.slice(1); } };
  if (!inApp) listen(window, "popstate", () => go(unhash() || parts[0]?.id));

  // ---------------------------------------------------------------- start
  function gate(status) {
    if (stopped) return;
    $(".gwrap").innerHTML = `<div class="gate"><h2>StormAmp Guide</h2><p>${status === 401 ? "Sign in to StormAmp first."
      : status === 403 ? "You can't read the guide on this StormAmp."
      : status === 404 ? "That page isn't in the guide." : "The guide couldn't be loaded."}</p>
      ${inApp ? "" : `<p><a href="/">Back to StormAmp</a></p>`}</div>`;
  }
  fetch("/api/guide" + (DOC === "README.md" ? "" : "?doc=" + encodeURIComponent(DOC)), { cache: "no-store", credentials: "same-origin" }).then(async (r) => {
    if (!r.ok) return gate(r.status);
    const g = await r.json();
    if (stopped) return;
    const main = g.doc === "README.md";
    $("#gSub").textContent = main ? `StormAmp ${g.version} · how it all works` : `${g.title} · StormAmp ${g.version}`;
    if (!main && !inApp) document.title = `${g.title} · StormAmp Guide`;
    doc.innerHTML = (main ? "" : `<p class="gback"><a href="/guide.html">‹ The StormAmp Guide</a></p>`) + render(g.markdown, g.pictures || {}) +
      `<div class="gfoot">This page is the ${esc(g.doc)} that comes with StormAmp ${esc(g.version)}.</div>`;
    index();
    buildToc();
    const h = inApp ? (opts.hash ? IDP + opts.hash : "") : unhash();
    if (h) go(h);
    spy();
  }).catch((e) => { console.error(e); gate(0); });
  let stopped = false;
  return function stop() {
    stopped = true;
    for (const [el, ev, fn, o] of on) el.removeEventListener(ev, fn, o);
  };
}
window.StormGuide = { mount };
if (document.body.classList.contains("guide")) mount(document.querySelector(".gv"));   // (guide.html, its own page)
})();
