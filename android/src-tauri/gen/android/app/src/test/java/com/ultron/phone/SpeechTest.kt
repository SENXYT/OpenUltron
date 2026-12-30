package com.ultron.phone

import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test

/** "Öffne WhatsApp." from a computer voice, and what NVIDIA's features look like for it (resources/speech/make.py). */
class SpeechTest {
    private fun bytes(name: String) = ByteBuffer.wrap(javaClass.getResourceAsStream("/speech/$name")!!.readBytes()).order(ByteOrder.LITTLE_ENDIAN)
    private val sound = bytes("befehl.pcm").asShortBuffer().let { b -> FloatArray(b.remaining()) { b.get(it) / 32768f } }

    @Test fun featuresAreTheOnesTheModelLearnedWith() {
        val got = Mel.features(sound)
        val frames = got.size / Mel.BANDS
        val want = bytes("features.f32").asFloatBuffer()
        assertEquals(sound.size / 160 + 1, frames)
        for (t in 0 until frames step 10) for (b in 0 until Mel.BANDS) assertEquals("frame $t, band $b", want.get(), got[b * frames + t], 0.01f)
        assertEquals(0, want.remaining())
    }

    private fun Sentence.run(voice: Float, times: Int): List<Sentence.Is> = List(times) { hear(voice) }

    @Test fun silenceEndsAfterNineSeconds() {
        val s = Sentence()
        assertTrue(s.run(0f, Sentence.NOBODY - 1).all { it == Sentence.Is.WAITING })
        assertEquals(Sentence.Is.NOBODY, s.hear(0f))
    }

    @Test fun aSentenceEndsWithAPauseAndABreathIsNone() {
        val s = Sentence()
        s.run(0f, 40)
        s.run(0.9f, 40)
        assertEquals(40 - Sentence.BEFORE, s.from) // a little before the first sound
        assertTrue(s.run(0f, Sentence.PAUSE - 1).all { it == Sentence.Is.TALKING })
        s.run(0.9f, 10)
        assertEquals(Sentence.Is.DONE, s.run(0f, Sentence.PAUSE).last())
    }

    @Test fun aClickIsNoWordAndNoiseDoesNotListenForEver() {
        val s = Sentence()
        repeat(20) { s.hear(0.9f); s.hear(0.9f); assertEquals(Sentence.Is.WAITING, s.hear(0f)) }
        s.run(0.9f, 20)
        s.again()
        assertEquals(-1, s.from)
        assertEquals(Sentence.Is.NOBODY, s.run(0f, Sentence.NOBODY).first { it != Sentence.Is.WAITING })
        assertEquals(Sentence.Is.DONE, Sentence().run(0.9f, Sentence.LONGEST + 5).first { it != Sentence.Is.WAITING && it != Sentence.Is.TALKING })
    }

    @Test fun onlyGermanSpelling() {
        for (ok in listOf("▁Öff", "ne", "ß", "▁10", ",", "'", "é")) assertTrue(ok, SpeechRules.german(ok))
        for (no in listOf("▁Эф", "č", "ł", "ω", "<unk>", "<|nospeech|>")) assertFalse(no, SpeechRules.german(no))
        assertTrue(SpeechRules.knows("de-DE"))
        assertFalse(SpeechRules.knows("hi-IN"))
    }

    @Test fun knowsWhatWhatsAppSoundsLike() {
        assertEquals("Öffne WhatsApp.", SpeechRules.tidy("Öffne was ab."))
        assertEquals("Schreib Mama auf WhatsApp, dass ich komme.", SpeechRules.tidy("Schreib Mama auf Warz ab, dass ich komme."))
        for (same in listOf("Sag mir, was ab morgen gilt.", "Wie spät ist es?")) assertEquals(same, SpeechRules.tidy(same))
    }

    @Test fun splitsIntoTheLongestPieces() =
        assertEquals(listOf(2, 1, 3), SpeechRules.split("Hallo du", listOf("", "lo", "▁Hal", "▁du", "▁", "▁H")))

    @Test fun framesWhatYouSaid() {
        val f = SpeechRules.framed(floatArrayOf(1f, 1f), floatArrayOf(0.1f, -0.2f))
        assertEquals(2 + SpeechRules.GAP + 2 + SpeechRules.RATE / 2, f.size)
        assertEquals(0f, f[2], 0f)
        assertEquals(-0.5f, f[2 + SpeechRules.GAP + 1], 1e-6f)
        assertEquals(30f * 0.002f, SpeechRules.framed(FloatArray(0), floatArrayOf(0.002f))[SpeechRules.GAP], 1e-6f) // not without end
    }

    /** The app's own small model finds the sentence between two silences. */
    @Test fun hearsWhenSomebodyTalks() {
        val all = FloatArray(16_000) + sound + FloatArray(32_000)
        Voice32(File("src/main/assets/wake/silence.onnx").readBytes()).use { v ->
            repeat(2) {
                v.reset()
                val s = Sentence()
                val done = (0 until all.size / SpeechRules.STEP).first { s.hear(v.step(all.copyOfRange(it * SpeechRules.STEP, (it + 1) * SpeechRules.STEP))) == Sentence.Is.DONE }
                assertTrue("from ${s.from}", s.from * SpeechRules.STEP in 6_000..18_000)
                assertTrue("to $done", done * SpeechRules.STEP in 16_000 + sound.size - 4_000..16_000 + sound.size + 24_000)
            }
        }
    }

    /** A download that isn't exactly the published one is never put in place, not even partly. */
    @Test fun wrongFilesStayOut() {
        val from = java.nio.file.Files.createTempDirectory("ears").toFile()
        val to = File(from, "ears")
        val at = SpeechFiles.PARTS.associate { p -> p.name to File(from, p.name + "-1").apply { writeText("x") } }
        assertFalse(SpeechFiles.settle(at, to))
        assertFalse(SpeechFiles.settle(emptyMap(), to))
        assertFalse(to.exists())
        assertFalse(SpeechFiles.ready(to))
        from.deleteRecursively()
    }

    /** With the real model (670 MB, not in the repository): ULTRON_EARS=folder with SpeechFiles.PARTS, and *.pcm with *.txt beside them. */
    @Test fun writesDownWhatWasSaid() {
        val dir = System.getenv("ULTRON_EARS")?.let(::File)
        assumeTrue("no model here", SpeechFiles.ready(dir))
        // Right files under any name are moved: hard links, the originals stay.
        val from = java.nio.file.Files.createTempDirectory(dir!!.toPath(), "dl").toFile()
        val at = SpeechFiles.PARTS.associate { p -> p.name to File(from, p.name + "-1").also { java.nio.file.Files.createLink(it.toPath(), File(dir, p.name).toPath()) } }
        assertTrue(SpeechFiles.settle(at, File(from, "ears")) && SpeechFiles.ready(File(from, "ears")))
        from.deleteRecursively()
        Speech(dir, Speech.samples(File("src/main/assets/wake/deutsch.pcm").readBytes())).use { speech ->
            assertEquals("", speech.text(FloatArray(100)))
            val clips = dir.listFiles { f -> f.extension == "pcm" }!!.sorted()
            assertTrue(clips.isNotEmpty())
            for (f in clips) {
                val b = ByteBuffer.wrap(f.readBytes()).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
                // As from the microphone: find the sentence, cut it out, write it down.
                val all = FloatArray(b.remaining()) { b.get(it) / 32768f } + FloatArray(32_000)
                val s = Sentence()
                val end = Voice32(File("src/main/assets/wake/silence.onnx").readBytes()).use { v ->
                    (1..all.size / SpeechRules.STEP).first { s.hear(v.step(all.copyOfRange((it - 1) * SpeechRules.STEP, it * SpeechRules.STEP))) == Sentence.Is.DONE }
                }
                val said = all.copyOfRange(s.from * SpeechRules.STEP, end * SpeechRules.STEP)
                val began = System.nanoTime()
                val got = speech.text(said)
                println("EARS ${f.name}: $got (${said.size / 16} ms of sound, ${(System.nanoTime() - began) / 1_000_000} ms)")
                assertEquals(File(dir, f.nameWithoutExtension + ".txt").readText().trim().lowercase(), got.lowercase())
            }
        }
    }
}
