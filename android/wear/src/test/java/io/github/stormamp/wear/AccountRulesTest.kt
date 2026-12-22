package io.github.stormamp.wear

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The watch's own sign-in and the server's two addresses (Account.kt): the home address has to prove it's this
 * server (the same HMAC as auth.py's home_proof) before it's used, it's asked again at most once a minute, and
 * Sign Out tells the server at the address the watch was using. A plain JVM test.
 */
class AccountRulesTest {
    @Test fun theProofIsHmacSha256InHex() {
        // (RFC 4231's style of check: a well-known HMAC-SHA256 answer)
        assertEquals("f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8",
            homeProof("key", "The quick brown fox jumps over the lazy dog"))
    }

    @Test fun theProofIsWhatTheServerWouldSend() {
        // (Python: hmac.new(secret.encode("ascii"), n.encode("ascii"), hashlib.sha256).hexdigest(), as auth.py)
        val secret = "5f2a".repeat(16); val n = "0123456789abcdef".repeat(2)
        val want = "d63da3a3e93bd9840570759a034302c8e1fdbf3946ff0fb5110a4fa43e395ce6"
        assertEquals(want, homeProof(secret, n))
        assertTrue(proofMatches(secret, n, want))
    }

    @Test fun aWrongProofIsRefused() {
        val secret = "5f2a".repeat(16); val n = "0123456789abcdef".repeat(2)
        assertFalse(proofMatches(secret, n, ""))
        assertFalse(proofMatches(secret, n, "d63da3a3e93bd9840570759a034302c8e1fdbf3946ff0fb5110a4fa43e395ce7"))
        assertFalse(proofMatches(secret, n, homeProof(secret, "fedcba9876543210".repeat(2))))   // (another number's)
        assertFalse(proofMatches("another".repeat(9), n, homeProof(secret, n)))               // (another secret's)
    }

    @Test fun theSecretsSignInNameIs16LowercaseHexDigits() {
        assertTrue(goodHomeSecret("0123456789abcdef", "s3cret"))
        assertFalse(goodHomeSecret("0123456789ABCDEF", "s3cret"))
        assertFalse(goodHomeSecret("0123456789abcde", "s3cret"))
        assertFalse(goodHomeSecret("0123456789abcdef0", "s3cret"))
        assertFalse(goodHomeSecret("", "s3cret"))
        assertFalse(goodHomeSecret("0123456789abcdeg", "s3cret"))
    }

    @Test fun aSecretMustBeGiven() {
        assertFalse(goodHomeSecret("0123456789abcdef", ""))
    }

    @Test fun theSecretThePhoneHandsOverIsKeptOnlyWhole() {
        // (with the sign-in, for the web address it came from: Account.received)
        assertEquals(Triple("0123456789abcdef", "s3cret", "http://100.64.0.5:8765"),
            handedHomeSecret("0123456789abcdef", "s3cret", "http://100.64.0.5:8765"))
        assertNull(handedHomeSecret("", "", "http://100.64.0.5:8765"))            // (an older phone app: none handed)
        assertNull(handedHomeSecret("0123456789abcdef", "", "http://100.64.0.5:8765"))
        assertNull(handedHomeSecret("not-a-name", "s3cret", "http://100.64.0.5:8765"))
        assertNull(handedHomeSecret("0123456789abcdef", "s3cret", ""))
    }

    @Test fun theHomeAddressIsCheckedFirstThenAtMostOnceAMinute() {
        assertTrue(homeCheckDue(null, 0, 0))
        assertTrue(homeCheckDue(null, 1_000, 1_001))
        assertFalse(homeCheckDue(true, 1_000, 31_000))
        assertFalse(homeCheckDue(false, 1_000, 61_000))       // (a minute exactly: not yet)
        assertTrue(homeCheckDue(false, 1_000, 61_001))
        assertTrue(homeCheckDue(true, 1_000, 61_001))
    }

    @Test fun signOutTellsTheHomeAddressFirstIfItWasInUse() {
        assertEquals(listOf("http://10.0.0.5:8080", "https://music.example.com"),
            logoutAddresses(true, "http://10.0.0.5:8080", "https://music.example.com"))
    }

    @Test fun signOutTellsOnlyTheWebAddressOtherwise() {
        val web = listOf("https://music.example.com")
        assertEquals(web, logoutAddresses(false, "http://10.0.0.5:8080", "https://music.example.com"))
        assertEquals(web, logoutAddresses(null, "http://10.0.0.5:8080", "https://music.example.com"))
        assertEquals(web, logoutAddresses(true, "", "https://music.example.com"))
    }

    @Test fun signOutTellsEachAddressOnce() {
        assertEquals(listOf("https://music.example.com"), logoutAddresses(true, "https://music.example.com", "https://music.example.com"))
    }
}
