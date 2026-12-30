package com.ultron.phone

import android.speech.SpeechRecognizer
import com.ultron.phone.EarRules.Next
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class EarRulesTest {
    @Test fun `words it already understood are never thrown away`() {
        for (error in 1..13) assertEquals(Next.ANSWER, EarRules.next(error, "Wecker auf 7", 5_000, 1))
    }

    @Test fun `a recognizer that is busy, gone or offline for a moment gets another chance, not for ever`() {
        for (error in listOf(SpeechRecognizer.ERROR_RECOGNIZER_BUSY, SpeechRecognizer.ERROR_CLIENT, SpeechRecognizer.ERROR_SERVER_DISCONNECTED, SpeechRecognizer.ERROR_NETWORK)) {
            assertEquals(Next.AGAIN, EarRules.next(error, "", 100, 1))
            assertEquals(Next.FAIL, EarRules.next(error, "", 100, 4))
        }
    }

    @Test fun `silence ends it, unless it gave up before you could speak`() {
        assertEquals(Next.ANSWER, EarRules.next(SpeechRecognizer.ERROR_SPEECH_TIMEOUT, "", 5_000, 1))
        assertEquals(Next.AGAIN, EarRules.next(SpeechRecognizer.ERROR_NO_MATCH, "", 300, 1))
        assertEquals(Next.ANSWER, EarRules.next(SpeechRecognizer.ERROR_NO_MATCH, "", 300, 2))
    }

    @Test fun `what trying again can't fix is said at once`() {
        for (error in listOf(SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS, 12, 13)) assertEquals(Next.FAIL, EarRules.next(error, "", 100, 1))
        assertTrue(EarRules.words(13).contains("Sprachpaket"))
    }
}
