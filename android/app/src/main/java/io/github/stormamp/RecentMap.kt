package io.github.stormamp

/**
 * A map that keeps only the [max] entries used last (got or put), dropping the one used longest ago when
 * another comes in. Safe to use from several threads at once. For caches that would otherwise grow for as
 * long as the app runs (PlaybackService's searches).
 */
class RecentMap<K, V>(private val max: Int) {
    private val m = object : LinkedHashMap<K, V>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<K, V>?) = size > max
    }
    operator fun get(k: K): V? = synchronized(m) { m[k] }
    operator fun set(k: K, v: V) { synchronized(m) { m[k] = v } }
    fun clear() = synchronized(m) { m.clear() }
    val size: Int get() = synchronized(m) { m.size }
}
