package io.github.stormamp

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * TextFold.kt (the phone's On This Phone search) folds text and matches words exactly as static/textfold.js does:
 * the cases tests/check_textfold.py writes (src/test/resources/textfold-cases.txt, JavaScript's answers) after
 * checking those against the Library search's own rules. A line is a kind and its fields, tab-separated, each field
 * UTF-8 as hex (so any character can be in a case): F text folded plain, or M query names-joined-by-U+0001 0|1.
 */
class TextFoldJvmTest {
    private fun hex(s: String): String = String(ByteArray(s.length / 2) { s.substring(it * 2, it * 2 + 2).toInt(16).toByte() }, Charsets.UTF_8)
    private val lines: List<List<String>> by lazy {
        javaClass.classLoader!!.getResourceAsStream("textfold-cases.txt")!!.readBytes().toString(Charsets.UTF_8)
            .split('\n').map { it.trimEnd('\r') }.filter { it.isNotEmpty() }.map { it.split('\t') }
    }

    @Test fun foldsAsTheWebPagesDo() {
        val fs = lines.filter { it[0] == "F" }
        assertTrue("no fold cases", fs.size > 20)
        for (l in fs) {
            val text = hex(l[1])
            assertEquals("fold of «$text»", hex(l[2]), TextFold.fold(text))
            assertEquals("plain fold of «$text»", hex(l[3]), TextFold.foldMap(text, true).first)
        }
    }

    @Test fun matchesAsTheWebPagesDo() {
        val ms = lines.filter { it[0] == "M" }
        assertTrue("no match cases", ms.size > 20)
        for (l in ms) {
            val q = hex(l[1])
            val names = hex(l[2]).split('\u0001').toTypedArray()
            assertEquals("«$q» in ${names.toList()}", l[3] == "1", TextFold.matches(q, *names))
        }
    }
}
