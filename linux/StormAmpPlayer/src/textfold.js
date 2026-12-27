// Text as filters and find boxes compare it (18 Dec 2026): the same spelling rules as the Library search
// (textsearch.py), so every box finds what that one does. Written three times, kept identical by
// tests/check_textfold.py: here (every page, the TV's too: plain ES5, no arrows or \p{}), TextFold.kt (the
// Android app) and TextFold.cs (the Windows app). The server's own fold is textsearch.py (key), which the same
// check compares this one with. (audit 18 Dec: this named a textfold.py; there is none.)
//
// The rules, one character at a time (so a match can be marked in the text as it was, whatever its length):
// - case and accents don't count: "beyonce" finds Beyoncé, "motley" Mötley Crüe (NFKD, marks dropped);
// - letters written another way read as plain ones: ø o, æ ae, œ oe, ß ss, đ ð d, ł l, þ th, ı i, ĸ k, ŋ ng
//   ("lolo" finds LØLØ);
// - apostrophes (straight or curly), ´ ` ′ and ? don't count at all ("dont" finds Don't, and Don’t);
// - & is "and" ("guns and roses" finds Guns N' Roses' "&" titles, "r&b" is "r and b");
// - a thousands comma or point between digits doesn't count (10,000 is 10000);
// - symbols standing in for letters read as those letters, and as they are: ! between letters is i (P!nk:
//   pink), $ next to a letter s (Ke$ha: kesha, A$AP: asap), @ before a letter a;
// - every other punctuation mark or symbol is a space ("ac dc" and "acdc" find AC/DC: words run together
//   count from the start of a word, so "kesha" isn't found inside "Rattlesnake Shake").
// Letters of every script are kept (Library search drops non-Latin ones: a filter of Japanese titles needs them).
// A query's words may be in any order and anywhere in the text, each one part of a word.
(function (root) {
  "use strict";
  var LETTERS = { "ø": "o", "æ": "ae", "œ": "oe", "ß": "ss", "ẞ": "ss", "đ": "d", "ð": "d", "ł": "l", "þ": "th",
    "ı": "i", "ĸ": "k", "ŋ": "ng" };
  var GONE = "'\u2018\u2019\u02bc\u00b4`\u2032?";
  var hasNorm = typeof "".normalize === "function";

  function isDigit(c) { return c >= "0" && c <= "9"; }
  // A separator: ASCII punctuation, Latin-1 symbols, general punctuation / symbols / arrows / dingbats, CJK
  // punctuation, the halfwidth and fullwidth forms' punctuation, specials, and anything outside the BMP (emoji)
  function isSep(c) {
    var n = c.charCodeAt(0);
    if (n < 128) return !((n >= 48 && n <= 57) || (n >= 97 && n <= 122) || (n >= 65 && n <= 90));
    return (n >= 0xa0 && n <= 0xbf) || n === 0xd7 || n === 0xf7 || (n >= 0x2000 && n <= 0x2bff) ||
      (n >= 0x2e00 && n <= 0x2e7f) || (n >= 0x3000 && n <= 0x303f) || (n >= 0xfe10 && n <= 0xfe1f) ||
      (n >= 0xfe30 && n <= 0xfe6f) || (n >= 0xff00 && n <= 0xff0f) || (n >= 0xff1a && n <= 0xff20) ||
      (n >= 0xff3b && n <= 0xff40) || (n >= 0xff5b && n <= 0xff65) || n >= 0xfff0 || (n >= 0xd800 && n <= 0xdfff);
  }
  function isMark(n) {
    return (n >= 0x300 && n <= 0x36f) || (n >= 0x1ab0 && n <= 0x1aff) || (n >= 0x1dc0 && n <= 0x1dff) ||
      (n >= 0x20d0 && n <= 0x20ff) || (n >= 0xfe20 && n <= 0xfe2f) || (n >= 0x3099 && n <= 0x309a);
  }
  function isLetter(c) { return !!c && !isDigit(c) && !isSep(c) && !isMark(c.charCodeAt(0)) && GONE.indexOf(c) < 0; }
  // One character with its case and accents dropped ("" for a mark on its own)
  function bare(c) {
    var d = c.toLowerCase(), out = "", i, e;
    if (LETTERS[d] !== undefined) return LETTERS[d];
    if (hasNorm && d.charCodeAt(0) > 127) d = d.normalize("NFKD");
    for (i = 0; i < d.length; i++) {
      if (isMark(d.charCodeAt(i))) continue;
      e = d.charAt(i).toLowerCase();
      out += LETTERS[e] !== undefined ? LETTERS[e] : e;
    }
    return out;
  }

  // The text as compared, and where each of its characters came from: at[j] is the index in s of out's j'th
  // character (at[out.length] is s.length). `plain`: symbols aren't read as letters (P!nk is "p nk").
  function foldMap(s, plain) {
    s = s == null ? "" : String(s);
    var out = "", at = [], n = s.length, i, c, r, p, q, k, j, ch;
    function put(str, from) {
      for (var m = 0; m < str.length; m++) {
        var x = str.charAt(m);
        if (x === " " || isSep(x)) {
          if (out.length && out.charAt(out.length - 1) !== " ") { out += " "; at.push(from); }
        } else { out += x; at.push(from); }
      }
    }
    for (i = 0; i < n; i++) {
      c = s.charAt(i);
      p = i > 0 ? s.charAt(i - 1) : ""; q = i + 1 < n ? s.charAt(i + 1) : "";
      if (c >= "\ud800" && c <= "\udbff" && q >= "\udc00" && q <= "\udfff") { put(" ", i); i++; continue; }
      if (GONE.indexOf(c) >= 0) continue;
      if (c === "&") { put(" and ", i); continue; }
      if ((c === "," || c === ".") && isDigit(p) && isDigit(q) && isDigit(s.charAt(i + 2)) && isDigit(s.charAt(i + 3)) &&
          !isLetter(s.charAt(i + 4)) && !isDigit(s.charAt(i + 4)) && s.charAt(i + 4) !== "_") continue;
      if (!plain) {
        if (c === "!" && isLetter(p) && isLetter(q)) { put("i", i); continue; }
        if (c === "$" && (isLetter(p) || isLetter(q))) { put("s", i); continue; }
        if (c === "@" && isLetter(q)) { put("a", i); continue; }
      }
      r = bare(c);
      put(r, i);
    }
    if (out.charAt(out.length - 1) === " ") { out = out.slice(0, -1); at.pop(); }
    at.push(n);
    return { s: out, at: at };
  }
  function fold(s) { return foldMap(s).s; }
  // What a name is searched in: its folded text, and its plain one when that differs (so "p nk" finds P!nk too)
  function hay() {
    var parts = [], i, a, b;
    for (i = 0; i < arguments.length; i++) {
      if (arguments[i] == null || arguments[i] === "") continue;
      a = fold(arguments[i]); b = foldMap(arguments[i], true).s;
      parts.push(a);
      if (b !== a) parts.push(b);
    }
    return parts.join("\n");
  }
  // w (one folded word, no spaces) in h: inside a word, or run over several from the start of one ("acdc")
  function wordIn(h, w) {
    if (h.indexOf(w) >= 0) return true;
    for (var i = 0; i < h.length; i++) {
      if (i && h.charAt(i - 1) !== " " && h.charAt(i - 1) !== "\n") continue;
      var k = 0, j = i;
      while (j < h.length && k < w.length) {
        var c = h.charAt(j);
        if (c === "\n") break;
        if (c !== " ") { if (c !== w.charAt(k)) break; k++; }
        j++;
      }
      if (k === w.length) return true;
    }
    return false;
  }
  function words(query) { var f = fold(query); return f ? f.split(" ") : []; }
  // A test for the query: m(text, …more texts) true when every word is in one of them (null when nothing's typed)
  function matcher(query) {
    var ws = words(query);
    if (!ws.length) return null;
    var fn = function () {
      var h = hay.apply(null, arguments);
      for (var i = 0; i < ws.length; i++) if (!wordIn(h, ws[i])) return false;
      return true;
    };
    fn.hay = function (h) {                 // the same, against a hay() made beforehand (a long list's cache)
      for (var i = 0; i < ws.length; i++) if (!wordIn(h, ws[i])) return false;
      return true;
    };
    fn.words = ws;
    return fn;
  }
  function matches(query) {
    var m = matcher(query);
    return !m || m.apply(null, Array.prototype.slice.call(arguments, 1));
  }
  // Where the query's words are in text, as [start, end) ranges of the text as it was, merged, in order
  function spans(text, query) {
    text = text == null ? "" : String(text);
    var ws = words(query), out = [], fm = [foldMap(text), foldMap(text, true)], f, w, i, j, k, from, m;
    for (f = 0; f < fm.length; f++) {
      m = fm[f];
      for (w = 0; w < ws.length; w++) {
        from = 0;
        while ((i = m.s.indexOf(ws[w], from)) >= 0) { out.push([m.at[i], m.at[i + ws[w].length - 1] + 1]); from = i + 1; }
        // run over several words from the start of one
        for (i = 0; i < m.s.length; i++) {
          if (i && m.s.charAt(i - 1) !== " ") continue;
          for (j = i, k = 0; j < m.s.length && k < ws[w].length; j++) {
            if (m.s.charAt(j) === " ") continue;
            if (m.s.charAt(j) !== ws[w].charAt(k)) break;
            k++;
          }
          if (k === ws[w].length && m.s.slice(i, j).indexOf(" ") >= 0) out.push([m.at[i], m.at[j - 1] + 1]);
        }
      }
    }
    out.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    var merged = [];
    for (i = 0; i < out.length; i++) {
      var last = merged[merged.length - 1];
      if (last && out[i][0] <= last[1]) { if (out[i][1] > last[1]) last[1] = out[i][1]; } else merged.push([out[i][0], out[i][1]]);
    }
    return merged;
  }
  // text as HTML (through esc) with the query's words in <mark>: right whatever folding did to the lengths
  function mark(text, query, esc) {
    text = text == null ? "" : String(text);
    var sp = spans(text, query), out = "", at = 0, i;
    for (i = 0; i < sp.length; i++) {
      out += esc(text.slice(at, sp[i][0])) + "<mark>" + esc(text.slice(sp[i][0], sp[i][1])) + "</mark>";
      at = sp[i][1];
    }
    return out + esc(text.slice(at));
  }
  // hay(...texts) kept per object (a long list filtered at every key press), made again when the texts change
  var memo = typeof WeakMap === "function" ? new WeakMap() : null;
  function hayOf(obj, texts) {
    var src = texts.join("\u0001");
    if (!memo || !obj || typeof obj !== "object") return hay.apply(null, texts);
    var c = memo.get(obj);
    if (!c || c[0] !== src) memo.set(obj, c = [src, hay.apply(null, texts)]);
    return c[1];
  }
  var TF = { fold: fold, foldMap: foldMap, hay: hay, hayOf: hayOf, wordIn: wordIn, words: words, matcher: matcher,
    matches: matches, spans: spans, mark: mark };
  if (typeof module === "object" && module.exports) module.exports = TF;
  root.TF = TF;
})(typeof self !== "undefined" ? self : this);
