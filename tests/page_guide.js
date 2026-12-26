// The guide page's own logic (static/guide.js; audit 2026-11-27, M24), with the real code cut out of the file and run
// against stand-ins: the README's Markdown made into the page (headings, links, lists, tables, code, and nothing in it
// getting in as HTML), and the search over it. Run by tests/check_pages.py.
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(ROOT, "static", "guide.js"), "utf8");
const cut = (s, a, b, what) => {
  const i = s.indexOf(a), j = s.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(what + " isn't in the shape this harness cuts");
  return s.slice(i, j);
};
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log("  FAIL " + what); } else console.log("  ok   " + what); };

// the Markdown and the search, as the page has them (the page being guide.html?<search>)
const md = cut(src, "const esc = (s)", "// ---------------------------------------------------------------- the parts", "guide.js's Markdown");
const parts = cut(src, "let parts = [];", "function buildToc()", "guide.js's parts");
const searchSrc = cut(src, "const wordsOf = (s)", "let found = {", "guide.js's search");
const start = cut(src, 'fetch("/api/guide"', ".then(async (r)", "guide.js's start");
function guide(search = "") {
  const fake = {};
  const doc = { children: [] };
  const $ = (s) => (s === "#gDoc" ? doc : fake);
  const asked = [];
  const fetch = (u, opt) => { asked.push([u, opt]); return "asked"; };
  const names = ["$", "location", "fetch", "inApp", "IDP", "opts"];   // (mount(root, opts): the guide page itself, not the app's panel)
  const body = md + parts + searchSrc + "\nreturn { esc, fold, docLink, render, index, find, snippet, marked, wordsOf, DOC, " +
    "parts: () => parts, start: () => " + start + " };";
  const G = new Function(...names, body)($, { search }, fetch, false, "", {});
  G.doc = doc; G.asked = asked;
  return G;
}

const G = guide();
console.log("Headings");
{
  const h = G.render("# StormAmp\n\n## Server updates\n\nText.\n\n## Server updates\n\n### Café  Notes ##");
  ok(h.includes('<h1 id="stormamp">StormAmp</h1>'), "the title is a heading of its own, with no link mark on it");
  ok(h.includes('<h2 id="server-updates"><a class="anchor" href="#server-updates"'), "a section heading gets its own link (guide.html#server-updates)");
  ok(h.includes('id="server-updates-2"'), "two headings with the same words get different links");
  ok(h.includes('<h3 id="cafe-notes">') && !/Notes ##/.test(h), "accents are dropped from a heading's link, and the #s after a heading aren't shown");
  ok(G.render("## `code` and **bold**").includes('id="code-and-bold"'), "a heading's link leaves out the ` and * marks");
}

console.log("Nothing in the README gets in as HTML");
{
  const h = G.render('Hello <script>alert(1)</script> & "you"');
  ok(h === "<p>Hello &lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;you&quot;</p>", "< > & and quotes in a paragraph are shown as text");
  ok(!G.render("## <img src=x onerror=alert(1)>").includes("<img"), "...and in a heading");
  ok(!G.render("| <b>a</b> | b |\n|---|---|\n| <i>c</i> | d |").match(/<b>|<i>/), "...and in a table");
  ok(!G.render("- <svg onload=x>").includes("<svg"), "...and in a list");
  const c = G.render("```\nif (a < b && c) { <div> }\n```");
  ok(c === "<pre><code>if (a &lt; b &amp;&amp; c) { &lt;div&gt; }</code></pre>", "a code block is shown as it is, < and & as text");
  ok(G.render("Use `<b>**not bold**</b>` here").includes("<code>&lt;b&gt;**not bold**&lt;/b&gt;</code>"), "`code` is shown as text: no bold made in it");
}

console.log("Pictures: the guides' own shown, GitHub's banner and anything else left out");
{
  const h = G.render('<p align="center">\n<picture>\n<source media="(prefers-color-scheme: dark)" srcset="branding/a.png">\n' +
    '<img src="branding/b.png" alt="StormAmp" width="360">\n</picture>\n</p>\n\n# StormAmp\n\nText.\n\n![Now Playing](docs/screenshots/np.png)\n\nMore.');
  ok(h === '<h1 id="stormamp">StormAmp</h1>\n<p>Text.</p>\n<p>More.</p>', "a banner's HTML lines and a picture line leave nothing behind");
  ok(!G.render("<img src=x onerror=alert(1)> and words").includes("<img"), "...but HTML with words on the line is still text");
  ok(G.render("Look at ![this](x.png) here").includes("Look at"), "...and a picture inside a sentence keeps the sentence");
  const pics = { "np.png": [1640, 680] };
  const one = '<p class="gpic"><img src="/api/guide?picture=np.png" alt="Now Playing" width="1640" height="680" loading="lazy" decoding="async"></p>';
  ok(G.render("Text.\n\n![Now Playing](docs/screenshots/np.png)\n\nMore.", pics) === "<p>Text.</p>\n" + one + "\n<p>More.</p>", "a picture this server has is shown, with its size");
  ok(G.render("![Now Playing](../docs/screenshots/np.png)", pics) === one && G.render("![Now Playing](../../docs/screenshots/np.png)", pics) === one, "...from a README in a folder too");
  ok(G.render("![x](docs/screenshots/gone.png)", pics) === "" && G.render("![x](docs/screenshots/constructor)", pics) === "", "one it hasn't got: nothing");
  ok(G.render("![x](https://a.com/np.png)", pics) === "" && G.render("![x](docs/screenshots/../np.png)", pics) === "", "...nor one from anywhere else");
  ok(G.render('![a" onerror="b](docs/screenshots/np.png)', pics).includes('alt="a&quot; onerror=&quot;b"'), "a quote in its words can't add to its HTML");
}

console.log("Links");
{
  const a = G.render("[Plex](https://plex.tv/a?x=1&y=2)");
  ok(a.includes('<a href="https://plex.tv/a?x=1&amp;y=2" target="_blank" rel="noopener noreferrer">Plex</a>'), "a web link opens in a new tab, its & kept right");
  ok(!/href/.test(G.render("[click](javascript:alert(1))")) && !/href/.test(G.render("[x](data:text/html,hi)")), "a javascript: or data: link isn't made a link");
  ok(!/onmouseover="/.test(G.render('[x](https://a.com/"onmouseover="alert(1))')), "a quote in a link can't add to the link's HTML");
  ok(G.render("[see](#server-updates)").includes('<a href="#server-updates">see</a>'), "a link to a part of the page stays one");
  ok(G.render("[the licence](LICENSE)") === "<p>the licence</p>", "a link to a file in the project (not on this server): just its words");
  ok(G.render("[HA](homeassistant/README.md#setup)").includes('href="/guide.html?doc=homeassistant%2FREADME.md#setup"'), "a link to another README opens it in the guide, at its part");
  ok(G.render("[new](CHANGELOG.md)").includes('href="/guide.html?doc=CHANGELOG.md"'), "the changelog opens in the guide");
  const H = guide("?doc=homeassistant/README.md");
  ok(H.DOC === "homeassistant/README.md" && H.docLink("../README.md") === "/guide.html", "from another README, ../README.md is the main guide page");
  ok(H.docLink("../windows/README.md#x") === "/guide.html?doc=windows%2FREADME.md#x", "...and ../windows/README.md the Windows one");
}

console.log("Text, lists and tables");
{
  ok(G.render("one\ntwo\n\nthree") === "<p>one two</p>\n<p>three</p>", "lines run together into a paragraph; a blank line starts the next");
  ok(G.render("Text\n## Next") === '<p>Text</p>\n<h2 id="next"><a class="anchor" href="#next" aria-label="Link to this part">#</a>Next</h2>', "a heading straight after text ends the paragraph");
  ok(G.render("a\r\nb") === "<p>a b</p>", "Windows line ends read the same");
  ok(G.render("**bold** and *italic*") === "<p><strong>bold</strong> and <em>italic</em></p>", "**bold** and *italic*");
  ok(!G.render("2*3*4 and a * b * c").includes("<em>"), "a * between numbers or with spaces isn't italic");
  const l = G.render("- one\n  - inner\n- two\n\n- three\n\nThen:\n\n1. first\n2. second");
  ok(l.startsWith("<ul><li>one<ul><li>inner</li></ul></li><li>two</li><li>three</li></ul>"), "a list in a list; a blank line between items is still the same list");
  ok(l.includes("<ol><li>first</li><li>second</li></ol>"), "a numbered list");
  ok(G.render("- a\n- b\n\n1. first\n2. second").includes("<ol><li>first</li>"),
    "a numbered list straight after a bulleted one (only a blank line between) starts a list of its own (it's run into the bullets)");
  const lc = G.render("- run it:\n  ```\n  python app.py <x>\n\n  done\n  ```\n  then this").replace(/<p>\s+/g, "<p>");
  ok(lc === "<ul><li>run it:<pre><code>python app.py &lt;x&gt;\n\ndone</code></pre><p>then this</p></li></ul>", "a code block in a list item, blank line and all, and the text after it");
  const t = G.render("| What | `How` |\n|:---|---:|\n| a | b |\n| c | d |");
  ok(t.includes("<thead><tr><th>What</th><th><code>How</code></th></tr></thead>") && (t.match(/<tr>/g) || []).length === 3, "a table: its headings, then a row each (the |---| line not shown)");
  ok(G.render("    indented\n    code") === "<pre><code>indented\ncode</code></pre>", "lines indented 4 spaces are a code block");
  ok(G.render("") === "" && G.render("\n\n") === "", "an empty README: an empty page, no error");
}

console.log("Search");
{
  const html = G.render("# StormAmp\n\nWelcome.\n## Server updates\nThe updater checks the feed.\n### Café mode\nPlays music in a café.\n## Books\nThe updater is not here, but feed is.\n## Other\nNothing.");
  // (the page's own parts of the page: one per line here, as there's no code block in it)
  G.doc.children = html.split("\n").map((h) => ({ tagName: /^<(\w+)/.exec(h)[1].toUpperCase(), id: (/id="([^"]+)"/.exec(h) || [])[1] || "",
    textContent: h.replace(/<a class="anchor"[^>]*>#<\/a>/, "#").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&") }));
  G.index();
  const ps = G.parts();
  ok(ps.map((p) => p.title).join("|") === "Introduction|Server updates|Café mode|Books|Other" && ps[2].path === "Server updates",
    "the contents: the title is the Introduction, and a smaller heading says which section it's in");
  let r = G.find("updater feed");
  ok(r.hits.length === 2 && r.hits.every((h) => /Server updates|Books/.test(h.p.title)), "only the parts with all the words are found");
  r = G.find("server updates");
  ok(r.hits[0].p.title === "Server updates", "a part whose heading has the words comes first");
  r = G.find("CAFE");
  ok(r.hits.length === 1 && r.hits[0].p.title === "Café mode", "searching ignores capitals and accents (cafe finds Café)");
  ok(G.find("").hits.length === 0 && G.find("  ?! ").hits.length === 0, "nothing typed (or only punctuation): nothing found");
  ok(G.find("nothinglikethis").hits.length === 0, "words that aren't there: nothing found");
  ok(G.marked("A <b> café & Cafe", ["cafe"]) === "A &lt;b&gt; <mark>café</mark> &amp; <mark>Cafe</mark>", "the words found are marked, the rest shown as text");
  const long = { text: "word ".repeat(60) + "needle " + "word ".repeat(60), f: "" };
  long.f = G.fold(long.text);
  const s = G.snippet(long, ["needle"]);
  ok(s.startsWith("…") && s.endsWith("…") && s.includes("<mark>needle</mark>"), "a long part shows the bit around the word, with … either side");
  const many = Array.from({ length: 50 }, (_, i) => `## Part ${i}\nsame word here`).join("\n");
  G.doc.children = G.render(many).split("\n").map((h) => ({ tagName: /^<(\w+)/.exec(h)[1].toUpperCase(), id: "", textContent: h.replace(/<[^>]+>/g, "") }));
  G.index();
  ok(G.find("same").hits.length === 40, "at most 40 parts are listed");
}

console.log("Which page is asked for");
{
  const a = guide(""); a.start();
  ok(a.asked[0][0] === "/api/guide" && a.asked[0][1].credentials === "same-origin", "the main guide: /api/guide, signed in as the page is");
  const b = guide("?doc=windows/README.md"); b.start();
  ok(b.asked[0][0] === "/api/guide?doc=windows%2FREADME.md", "another README: asked for by name (the server says which may be)");
}

console.log(fails ? `\n${fails} failed` : "\nall good");
process.exit(fails ? 1 : 0);
