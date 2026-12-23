package io.github.stormamp

/**
 * The StormAmp servers this phone has used, for the drop-down in Settings > This App > StormAmp Server (23 Dec 2026):
 * each one's web address and home address, the last used first. Only addresses: a sign-in stays with its own address
 * in the app's web view, so going back to a server is usually still signed in. Kept as text, a line each ("web TAB
 * home"), so its rules are tested without a phone (SavedServersTest).
 */
object SavedServers {
    const val MAX = 8
    data class Saved(val web: String, val home: String)

    fun read(text: String?): List<Saved> = (text ?: "").lines().mapNotNull { ln ->
        val p = ln.split('\t')
        if (p[0].startsWith("http://") || p[0].startsWith("https://")) Saved(p[0], p.getOrElse(1) { "" }) else null
    }.distinctBy { it.web.lowercase() }.take(MAX)

    fun write(list: List<Saved>) = list.joinToString("\n") { "${it.web}\t${it.home}" }

    private fun clean(a: String) = a.filterNot { it.isWhitespace() }.trimEnd('/')

    /** `list` with this server first, with its home address as it is now (an empty web address: as it was). */
    fun used(list: List<Saved>, web: String, home: String): List<Saved> {
        val w = clean(web)
        if (w.isEmpty()) return list
        return (listOf(Saved(w, clean(home))) + without(list, w)).take(MAX)
    }

    fun without(list: List<Saved>, web: String) = list.filterNot { it.web.equals(clean(web), true) }
}
