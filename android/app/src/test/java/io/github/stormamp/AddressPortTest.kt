package io.github.stormamp

import org.junit.Assert.assertEquals
import org.junit.Test

class AddressPortTest {
    @Test fun split() {
        assertEquals("192.168.1.10" to "8765", AddressPort.split("192.168.1.10:8765"))
        assertEquals("music.example.com" to "", AddressPort.split("music.example.com"))
        assertEquals("nas/storm" to "8765", AddressPort.split("nas:8765/storm"))
        assertEquals("[::1]" to "8765", AddressPort.split("[::1]:8765"))
        assertEquals("[fe80::1]" to "", AddressPort.split("[fe80::1]"))
        assertEquals("" to "8765", AddressPort.split(":8765"))
    }

    @Test fun join() {
        assertEquals("192.168.1.10:8765", AddressPort.join("192.168.1.10", "8765"))
        assertEquals("music.example.com", AddressPort.join("music.example.com", ""))
        assertEquals("nas:8765/storm", AddressPort.join("nas/storm", "8765"))
    }
}
