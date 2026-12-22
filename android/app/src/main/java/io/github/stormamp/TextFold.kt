package io.github.stormamp

import java.text.Normalizer

/** Text as filters and searches compare it (18 Dec 2026): the Library search's spelling rules, the same as
 *  static/textfold.js and the Windows app's TextFold.cs (tests/check_textfold.py keeps the three identical, and
 *  checks them against the server's own, textsearch.py; the rules are listed in textfold.js). Case, accents and
 *  letters written another way (ø, æ, ß, ł…) don't count, apostrophes and ? don't count at all, & is "and", 10,000
 *  is 10000, P!nk / Ke$ha / @ read as letters too, every other mark is a space, and words run together count from the
 *  start of a word ("acdc" finds AC/DC). Letters of every script are kept. */
object TextFold {
    private val LETTERS = mapOf('ø' to "o", 'æ' to "ae", 'œ' to "oe", 'ß' to "ss", 'ẞ' to "ss", 'đ' to "d", 'ð' to "d",
        'ł' to "l", 'þ' to "th", 'ı' to "i", 'ĸ' to "k", 'ŋ' to "ng")
    private const val GONE = "'\u2018\u2019\u02bc\u00b4`\u2032?"

    private fun digit(c: Char?) = c != null && c in '0'..'9'
    private fun sep(c: Char): Boolean {
        val n = c.code
        if (n < 128) return !(c in '0'..'9' || c in 'a'..'z' || c in 'A'..'Z')
        return n in 0xa0..0xbf || n == 0xd7 || n == 0xf7 || n in 0x2000..0x2bff || n in 0x2e00..0x2e7f ||
            n in 0x3000..0x303f || n in 0xfe10..0xfe1f || n in 0xfe30..0xfe6f || n in 0xff00..0xff0f ||
            n in 0xff1a..0xff20 || n in 0xff3b..0xff40 || n in 0xff5b..0xff65 || n >= 0xfff0 || n in 0xd800..0xdfff
    }
    private fun mark(n: Int) = n in 0x300..0x36f || n in 0x1ab0..0x1aff || n in 0x1dc0..0x1dff || n in 0x20d0..0x20ff ||
        n in 0xfe20..0xfe2f || n in 0x3099..0x309a
    private fun letter(c: Char?) = c != null && !digit(c) && !sep(c) && !mark(c.code) && c !in GONE

    // (per character, as JavaScript's toLowerCase: Locale.ROOT, so a Turkish phone lowercases I as everyone does)
    private fun lower(c: Char) = c.toString().lowercase(java.util.Locale.ROOT)
    private fun bare(c: Char): String {
        var d = lower(c)
        if (d.length == 1) LETTERS[d[0]]?.let { return it }
        if (d[0].code > 127) d = Normalizer.normalize(d, Normalizer.Form.NFKD)
        val out = StringBuilder()
        for (x in d) {
            if (mark(x.code)) continue
            for (e in lower(x)) out.append(LETTERS[e] ?: e.toString())
        }
        return out.toString()
    }

    /** The text as compared, and at[j]: the index in s of its j'th character's source (at[length] is s.length).
     *  `plain`: symbols aren't read as letters (P!nk is "p nk"). */
    fun foldMap(s: String?, plain: Boolean = false): Pair<String, IntArray> {
        val t = s ?: ""
        val n = t.length
        val out = StringBuilder()
        val at = ArrayList<Int>(n + 1)
        fun ch(k: Int): Char? = if (k in 0 until n) t[k] else null
        fun put(text: String, from: Int) {
            for (x in text) {
                if (x == ' ' || sep(x)) {
                    if (out.isNotEmpty() && out[out.length - 1] != ' ') { out.append(' '); at.add(from) }
                } else { out.append(x); at.add(from) }
            }
        }
        var i = 0
        while (i < n) {
            val c = t[i]; val p = ch(i - 1); val q = ch(i + 1)
            if (c.isHighSurrogate() && q != null && q.isLowSurrogate()) { put(" ", i); i += 2; continue }
            val k = i
            i++
            if (c in GONE) continue
            if (c == '&') { put(" and ", k); continue }
            if ((c == ',' || c == '.') && digit(p) && digit(q) && digit(ch(k + 2)) && digit(ch(k + 3)) &&
                !letter(ch(k + 4)) && !digit(ch(k + 4)) && ch(k + 4) != '_') continue
            if (!plain) {
                if (c == '!' && letter(p) && letter(q)) { put("i", k); continue }
                if (c == '$' && (letter(p) || letter(q))) { put("s", k); continue }
                if (c == '@' && letter(q)) { put("a", k); continue }
            }
            put(bare(c), k)
        }
        if (out.isNotEmpty() && out[out.length - 1] == ' ') { out.setLength(out.length - 1); at.removeAt(at.size - 1) }
        at.add(n)
        return out.toString() to at.toIntArray()
    }

    fun fold(s: String?) = foldMap(s).first

    /** What texts are searched in: each folded, and plainly too when that differs. */
    fun hay(vararg texts: String?): String {
        val parts = ArrayList<String>()
        for (x in texts) {
            if (x.isNullOrEmpty()) continue
            val a = fold(x); val b = foldMap(x, true).first
            parts.add(a)
            if (b != a) parts.add(b)
        }
        return parts.joinToString("\n")
    }

    /** w (one folded word) in h: inside a word, or run over several from the start of one ("acdc"). */
    fun wordIn(h: String, w: String): Boolean {
        if (h.contains(w)) return true
        for (i in h.indices) {
            if (i > 0 && h[i - 1] != ' ' && h[i - 1] != '\n') continue
            var k = 0; var j = i
            while (j < h.length && k < w.length) {
                val c = h[j]
                if (c == '\n') break
                if (c != ' ') { if (c != w[k]) break; k++ }
                j++
            }
            if (k == w.length) return true
        }
        return false
    }

    fun words(query: String?): List<String> = fold(query).let { if (it.isEmpty()) emptyList() else it.split(' ') }

    /** Every word of the query in one of the texts (true when nothing's typed). */
    fun matches(query: String?, vararg texts: String?): Boolean {
        val ws = words(query)
        if (ws.isEmpty()) return true
        val h = hay(*texts)
        return ws.all { wordIn(h, it) }
    }
}
