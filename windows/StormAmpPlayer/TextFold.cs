using System.Text;

namespace StormAmpPlayer;

/// <summary>Text as searches compare it (18 Dec 2026): the Library search's spelling rules, the same as
/// static/textfold.js and the Android app's TextFold.kt (tests/check_textfold.py keeps them identical; the rules are
/// listed in textfold.js). Case, accents and letters written another way (ø, æ, ß, ł…) don't count, apostrophes and
/// ? don't count at all, &amp; is "and", 10,000 is 10000, P!nk / Ke$ha / @ read as letters too, every other mark is a
/// space, and words run together count from the start of a word ("acdc" finds AC/DC).</summary>
static class TextFold
{
    static readonly Dictionary<char, string> Letters = new()
    {
        ['ø'] = "o", ['æ'] = "ae", ['œ'] = "oe", ['ß'] = "ss", ['ẞ'] = "ss", ['đ'] = "d", ['ð'] = "d", ['ł'] = "l",
        ['þ'] = "th", ['ı'] = "i", ['ĸ'] = "k", ['ŋ'] = "ng",
    };
    const string Gone = "'\u2018\u2019\u02bc\u00b4`\u2032?";

    static bool Digit(char? c) => c is >= '0' and <= '9';
    static bool Sep(char c)
    {
        int n = c;
        if (n < 128) return !(c is >= '0' and <= '9' or >= 'a' and <= 'z' or >= 'A' and <= 'Z');
        return n is >= 0xa0 and <= 0xbf or 0xd7 or 0xf7 or >= 0x2000 and <= 0x2bff or >= 0x2e00 and <= 0x2e7f
            or >= 0x3000 and <= 0x303f or >= 0xfe10 and <= 0xfe1f or >= 0xfe30 and <= 0xfe6f or >= 0xff00 and <= 0xff0f
            or >= 0xff1a and <= 0xff20 or >= 0xff3b and <= 0xff40 or >= 0xff5b and <= 0xff65 or >= 0xfff0
            or >= 0xd800 and <= 0xdfff;
    }
    static bool Mark(int n) => n is >= 0x300 and <= 0x36f or >= 0x1ab0 and <= 0x1aff or >= 0x1dc0 and <= 0x1dff
        or >= 0x20d0 and <= 0x20ff or >= 0xfe20 and <= 0xfe2f or >= 0x3099 and <= 0x309a;
    static bool Letter(char? c) => c is char x && !Digit(x) && !Sep(x) && !Mark(x) && Gone.IndexOf(x) < 0;

    static string Bare(char c)
    {
        var d = c.ToString().ToLowerInvariant();
        if (d.Length == 1 && Letters.TryGetValue(d[0], out var l)) return l;
        // (audit 18 Dec: half a pair on its own, or U+FFFE: Normalize throws on those, where textfold.js and
        // TextFold.kt leave them be - and Fold then makes each a space, as they do. Nothing else is read differently.)
        if (d[0] > 127 && !char.IsSurrogate(d[0]) && d[0] != '\uFFFE')
        {
            try { d = d.Normalize(NormalizationForm.FormKD); }
            catch (ArgumentException) { }
        }
        var b = new StringBuilder();
        foreach (var x in d)
        {
            if (Mark(x)) continue;
            foreach (var e in x.ToString().ToLowerInvariant()) b.Append(Letters.TryGetValue(e, out var m) ? m : e.ToString());
        }
        return b.ToString();
    }

    /// <summary>The text as compared (plain: symbols aren't read as letters, P!nk is "p nk").</summary>
    public static string Fold(string? s, bool plain = false)
    {
        var t = s ?? "";
        int n = t.Length;
        var o = new StringBuilder(n);
        char? Ch(int k) => k >= 0 && k < n ? t[k] : null;
        void Put(string text)
        {
            foreach (var x in text)
            {
                if (x == ' ' || Sep(x)) { if (o.Length > 0 && o[^1] != ' ') o.Append(' '); }
                else o.Append(x);
            }
        }
        for (int i = 0; i < n;)
        {
            char c = t[i]; var p = Ch(i - 1); var q = Ch(i + 1);
            if (char.IsHighSurrogate(c) && q is char lo && char.IsLowSurrogate(lo)) { Put(" "); i += 2; continue; }
            int k = i++;
            if (Gone.IndexOf(c) >= 0) continue;
            if (c == '&') { Put(" and "); continue; }
            if ((c == ',' || c == '.') && Digit(p) && Digit(q) && Digit(Ch(k + 2)) && Digit(Ch(k + 3))
                && !Letter(Ch(k + 4)) && !Digit(Ch(k + 4)) && Ch(k + 4) != '_') continue;
            if (!plain)
            {
                if (c == '!' && Letter(p) && Letter(q)) { Put("i"); continue; }
                if (c == '$' && (Letter(p) || Letter(q))) { Put("s"); continue; }
                if (c == '@' && Letter(q)) { Put("a"); continue; }
            }
            Put(Bare(c));
        }
        if (o.Length > 0 && o[^1] == ' ') o.Length--;
        return o.ToString();
    }

    /// <summary>What texts are searched in: each folded, and plainly too when that differs.</summary>
    public static string Hay(params string?[] texts)
    {
        var parts = new List<string>();
        foreach (var x in texts)
        {
            if (string.IsNullOrEmpty(x)) continue;
            var a = Fold(x); var b = Fold(x, true);
            parts.Add(a);
            if (b != a) parts.Add(b);
        }
        return string.Join("\n", parts);
    }

    /// <summary>w (one folded word) in h: inside a word, or run over several from the start of one ("acdc").</summary>
    public static bool WordIn(string h, string w)
    {
        if (h.Contains(w, StringComparison.Ordinal)) return true;
        for (int i = 0; i < h.Length; i++)
        {
            if (i > 0 && h[i - 1] != ' ' && h[i - 1] != '\n') continue;
            int k = 0, j = i;
            while (j < h.Length && k < w.Length)
            {
                char c = h[j];
                if (c == '\n') break;
                if (c != ' ') { if (c != w[k]) break; k++; }
                j++;
            }
            if (k == w.Length) return true;
        }
        return false;
    }

    public static string[] Words(string? query)
    {
        var f = Fold(query);
        return f.Length == 0 ? Array.Empty<string>() : f.Split(' ');
    }
}
