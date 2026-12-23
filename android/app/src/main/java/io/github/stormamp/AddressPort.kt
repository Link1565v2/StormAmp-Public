package io.github.stormamp

/** An address box's port, which has a box of its own after the name (23 Dec 2026, the user's ask). It can be left
 *  empty: the address is then used as typed, so https://music.example.com, or one with its port typed in, still works. */
object AddressPort {
    private val AT = Regex("^(|.*[^:]):(\\d{1,5})$")      // (the name's own ":port", not IPv6's colons, which are in [ ])
    private fun cut(rest: String) = rest.indexOfAny(charArrayOf('/', '?', '#')).let { if (it < 0) rest.length else it }

    /** An address without its http:// or https://, as the name (with any path) and the port ("" with none). */
    fun split(rest: String): Pair<String, String> {
        val at = cut(rest)
        val m = AT.find(rest.substring(0, at)) ?: return rest to ""
        return (m.groupValues[1] + rest.substring(at)) to m.groupValues[2]
    }

    /** The two put back together: the port after the name, before any path. */
    fun join(name: String, port: String): String {
        val at = cut(name)
        return if (port.isEmpty()) name else name.substring(0, at) + ":" + port + name.substring(at)
    }
}
