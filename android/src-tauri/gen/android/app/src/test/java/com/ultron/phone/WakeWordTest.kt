package com.ultron.phone

import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Random
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** With the app's own two models, and a stand-in word model that knows one made-up sound (resources/wake/make.py). */
class WakeWordTest {
    private fun asset(name: String) = File("src/main/assets/wake/$name.onnx").readBytes()
    private fun made(name: String) = javaClass.getResourceAsStream("/wake/$name")!!.readBytes()
    private fun bytes(name: String) = ByteBuffer.wrap(made(name)).order(ByteOrder.LITTLE_ENDIAN)
    private val sound = bytes("sound.pcm").asShortBuffer().let { b -> ShortArray(b.remaining() / LiveRules.CHUNK * LiveRules.CHUNK) { b.get(it) } }
    private val word = WakeWord(asset("melspectrogram"), asset("embedding_model"), made("word.onnx"))
    private val hearing = Hearing(word)

    @After fun close() = hearing.close()

    private fun quiet(ms: Int, loud: Int = 8) = Random(5).let { r -> ShortArray(ms * 16 / LiveRules.CHUNK * LiveRules.CHUNK) { (r.nextGaussian() * loud).toInt().toShort() } }

    /** Heard within these samples, in blocks as the microphone gives them? */
    private fun Hearing.hears(pcm: ShortArray, block: Int = LiveRules.CHUNK * 2, from: Long = 0): Boolean =
        (pcm.indices step block).count { at -> hear(pcm.copyOfRange(at, minOf(at + block, pcm.size)), minOf(block, pcm.size - at), from + at / 16) } > 0

    /** Step by step gives what the Python reference says about the whole file. */
    @Test fun streamingIsTheSameAsTheWholeFile() {
        val want = bytes("embeddings.f32").asFloatBuffer()
        repeat(2) { // and again after a reset
            word.reset()
            var n = 0
            for (at in sound.indices step LiveRules.CHUNK) {
                val got = word.embed(sound, at)
                assertEquals(at / LiveRules.CHUNK >= WakeWord.FIRST - 1, got != null)
                if (got == null) continue
                assertEquals(96, got.capacity())
                for (i in 0 until 96) assertEquals("embedding $n, $i", want.get(n * 96 + i), got.get(i), 0.002f)
                n++
            }
            assertEquals(28, n)
            assertEquals(want.capacity(), n * 96)
        }
    }

    @Test fun scoresOnceThereIsEnoughSound() {
        assertEquals(25, word.warmUp) // 16 embeddings
        val scores = (sound.indices step LiveRules.CHUNK).map { word.step(sound, it) }
        assertTrue(scores.take(24).all { it == null })
        assertTrue(scores.drop(24).all { it!! in 0f..1f })
        assertTrue(scores.last()!! > LiveRules.THRESHOLD)
        word.reset()
        assertNull(word.step(sound, 0))
    }

    @Test fun hearsItsWordAfterSilence() {
        hearing.restart()
        assertFalse(hearing.hears(quiet(5_000)))
        assertFalse(hearing.awake)
        assertTrue(hearing.hears(sound, from = 5_000))
    }

    @Test fun hearsItAtTheVeryBeginning() {
        hearing.restart()
        assertTrue(hearing.hears(sound))
    }

    @Test fun largeBlocksAreNoDifferent() {
        hearing.restart()
        assertFalse(hearing.hears(quiet(5_000), LiveRules.CHUNK * 4))
        assertTrue(hearing.hears(sound, LiveRules.CHUNK * 4, 5_000))
    }

    @Test fun ignoresOtherSounds() {
        hearing.restart()
        assertFalse(hearing.hears(quiet(6_000, 300)))
        assertTrue(hearing.steps > 0) // it did listen
    }

    @Test fun aQuietRoomCostsNothing() {
        hearing.restart()
        hearing.hears(quiet(2_000))
        val before = hearing.steps
        hearing.hears(quiet(60_000))
        assertEquals(before, hearing.steps)
    }

    @Test fun nothingIsLeftToHearAfterwards() {
        hearing.restart()
        hearing.hears(sound.copyOf(LiveRules.CHUNK * 20))
        hearing.wipe()
        assertNull(word.step(ShortArray(LiveRules.CHUNK), 0))
    }

    @Test fun refusesAModelThatDoesNotFit() {
        for (wrong in listOf(asset("embedding_model"), ByteArray(0), "not a model".toByteArray())) {
            val error = runCatching { WakeWord(asset("melspectrogram"), asset("embedding_model"), wrong) }.exceptionOrNull()
            assertNotNull(error)
            assertTrue("$error", error is Exception) // load() turns it into "geht hier nicht"
        }
    }

    /** The real word model, once it is there: it must fit, and stay calm in silence and noise. */
    @Test fun theRealModelFits() {
        val real = File("src/main/assets/wake/ultron.onnx").takeIf { it.exists() } ?: return
        Hearing(WakeWord(asset("melspectrogram"), asset("embedding_model"), real.readBytes())).use { h ->
            h.restart()
            assertFalse(h.hears(quiet(5_000)))
            assertFalse(h.hears(quiet(10_000, 400), from = 5_000))
            assertTrue(h.steps > 0)
        }
    }
}
