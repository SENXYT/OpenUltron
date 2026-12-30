package com.ultron.phone

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import java.nio.IntBuffer
import java.nio.LongBuffer
import java.security.MessageDigest
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Speech to text on the tablet itself, without Android's recognizer: Parakeet Ultra (a transducer: sound to
 * features, features to encoder frames, and at each frame the next piece of a word or a step ahead).
 * It can't be told the language, and took a short "Öffne" for English or Russian. So it first hears a German sentence ([lead],
 * the app's own computer voice saying SpeechRules.LEAD) and writes down only what comes after it.
 * One thread at a time. Tested with a real German sentence in SpeechTest.
 */
class Speech(dir: File, private val lead: FloatArray) : AutoCloseable {
    private val env = OrtEnvironment.getEnvironment()
    private val open = ArrayList<OrtSession>()
    private val pieces: List<String>
    private val allowed: BooleanArray
    private val encoder: OrtSession
    private val decoder: OrtSession
    private val joiner: OrtSession
    private val fresh: State // it has written nothing yet
    private val german: State // it has just written LEAD

    init {
        try {
            pieces = File(dir, SpeechFiles.PIECES).readLines().filter { it.isNotEmpty() }.map { it.substringBeforeLast(' ') }
            allowed = BooleanArray(pieces.size) { it == pieces.size - 1 || SpeechRules.german(pieces[it]) }
            encoder = session(File(dir, SpeechFiles.ENCODER), 4)
            decoder = session(File(dir, SpeechFiles.DECODER), 1)
            joiner = session(File(dir, SpeechFiles.JOINER), 1)
            fresh = said(pieces.size - 1, FloatArray(2 * MEMORY), FloatArray(2 * MEMORY))
            german = SpeechRules.split(SpeechRules.LEAD, pieces).fold(fresh) { s, piece -> said(piece, s.h, s.c) }
        } catch (e: Throwable) {
            close()
            throw e
        }
    }

    private fun session(model: File, threads: Int): OrtSession = OrtSession.SessionOptions().use { o ->
        o.setIntraOpNumThreads(threads)
        o.addConfigEntry("session.intra_op.allow_spinning", "0")
        o.addConfigEntry("session.disable_prepacking", "1") // saves almost 1 GB of memory, costs next to no time
        env.createSession(model.path, o).also { open.add(it) }
    }

    /** What was said in these 16 kHz samples (-1 to 1), or "". Only with letters that German writing has. */
    fun text(said: FloatArray, inGerman: Boolean = true): String {
        if (said.size < SpeechRules.RATE / 10) return ""
        val before = if (inGerman) lead else FloatArray(0)
        val features = Mel.features(SpeechRules.framed(before, said))
        val from = (before.size + SpeechRules.GAP / 2) / FRAME
        val frames = features.size / Mel.BANDS
        val out = StringBuilder()
        floats(features, 1, Mel.BANDS.toLong(), frames.toLong()).use { signal ->
            OnnxTensor.createTensor(env, LongBuffer.wrap(longArrayOf(frames.toLong())), longArrayOf(1)).use { length ->
                encoder.run(named(encoder, signal, length)).use { answer ->
                    val shape = (answer.get(0) as OnnxTensor).info.shape
                    val heard = (answer.get(0) as OnnxTensor).floatBuffer
                    val steps = min(shape[2], (answer.get(1) as OnnxTensor).longBuffer.get(0)).toInt()
                    decode(heard, shape[1].toInt(), shape[2].toInt(), from, steps, if (inGerman) german else fresh, out)
                }
            }
        }
        return SpeechRules.tidy(out.toString().replace('▁', ' ').trim())
    }

    private class State(val seen: FloatArray, val h: FloatArray, val c: FloatArray)

    private fun decode(heard: FloatBuffer, width: Int, total: Int, from: Int, steps: Int, start: State, out: StringBuilder) {
        val blank = pieces.size - 1
        val frame = FloatArray(width)
        var state = start
        var at = from
        var here = 0 // pieces at this frame
        while (at < steps) {
            for (i in 0 until width) frame[i] = heard.get(i * total + at)
            val scores = floats(frame, 1, width.toLong(), 1).use { f ->
                floats(state.seen, 1, MEMORY.toLong(), 1).use { s ->
                    joiner.run(named(joiner, f, s)).use { (it.get(0) as OnnxTensor).floatBuffer }
                }
            }
            var best = blank
            for (i in pieces.indices) if (allowed[i] && scores.get(i) > scores.get(best)) best = i
            var ahead = 0
            for (i in 1 until scores.capacity() - pieces.size) if (scores.get(pieces.size + i) > scores.get(pieces.size + ahead)) ahead = i
            if (best != blank) {
                out.append(pieces[best])
                state = said(best, state.h, state.c)
                here++
            }
            if (ahead == 0 && (best == blank || here >= 10)) ahead = 1
            if (ahead > 0) here = 0
            at += ahead
        }
    }

    /** What the decoder remembers after this piece. */
    private fun said(piece: Int, h: FloatArray, c: FloatArray): State =
        OnnxTensor.createTensor(env, IntBuffer.wrap(intArrayOf(piece)), longArrayOf(1, 1)).use { p ->
            OnnxTensor.createTensor(env, IntBuffer.wrap(intArrayOf(1)), longArrayOf(1)).use { n ->
                floats(h, 2, 1, MEMORY.toLong()).use { a ->
                    floats(c, 2, 1, MEMORY.toLong()).use { b ->
                        decoder.run(named(decoder, p, n, a, b)).use { State(array(it, 0), array(it, 2), array(it, 3)) }
                    }
                }
            }
        }

    private fun array(r: OrtSession.Result, i: Int) = (r.get(i) as OnnxTensor).floatBuffer.let { b -> FloatArray(b.remaining()).also { b.get(it) } }
    private fun named(s: OrtSession, vararg t: OnnxTensor) = s.inputNames.zip(t).toMap()
    private fun floats(data: FloatArray, vararg shape: Long): OnnxTensor {
        val direct = ByteBuffer.allocateDirect(data.size * 4).order(ByteOrder.nativeOrder()).asFloatBuffer().put(data)
        direct.rewind()
        return OnnxTensor.createTensor(env, direct, shape)
    }

    override fun close() {
        open.forEach { runCatching { it.close() } }
        open.clear()
    }

    companion object {
        private const val MEMORY = 640
        private const val FRAME = 1280 // samples per encoder frame

        /** 16 bit samples, as in assets/wake/deutsch.pcm. */
        fun samples(pcm: ByteArray) = ByteBuffer.wrap(pcm).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().let { b -> FloatArray(b.remaining()) { b.get(it) / 32768f } }
    }
}

/** Is somebody talking? Silero's small model, 32 ms at a time. */
class Voice32(model: ByteArray) : AutoCloseable {
    private val env = OrtEnvironment.getEnvironment()
    private val session = OrtSession.SessionOptions().use { o ->
        o.setIntraOpNumThreads(1)
        o.addConfigEntry("session.intra_op.allow_spinning", "0")
        env.createSession(model, o)
    }
    private var h = FloatArray(128)
    private var c = FloatArray(128)

    /** 0 to 1, for [SpeechRules.STEP] samples (-1 to 1). */
    fun step(sound: FloatArray): Float =
        OnnxTensor.createTensor(env, FloatBuffer.wrap(sound), longArrayOf(1, SpeechRules.STEP.toLong())).use { x ->
            OnnxTensor.createTensor(env, FloatBuffer.wrap(h), longArrayOf(2, 1, 64)).use { a ->
                OnnxTensor.createTensor(env, FloatBuffer.wrap(c), longArrayOf(2, 1, 64)).use { b ->
                    session.run(mapOf("x" to x, "h" to a, "c" to b)).use { r ->
                        (r.get(1) as OnnxTensor).floatBuffer.get(h)
                        (r.get(2) as OnnxTensor).floatBuffer.get(c)
                        (r.get(0) as OnnxTensor).floatBuffer.get(0)
                    }
                }
            }
        }

    /** Forgets what it heard. */
    fun reset() { h.fill(0f); c.fill(0f) }

    override fun close() = session.close()
}

/** The files of the model, pinned to one published version (CC BY 4.0, android/CREDITS.md). */
object SpeechFiles {
    class Part(val name: String, val size: Long, val sha256: String)

    const val ENCODER = "encoder.int8.onnx"
    const val DECODER = "decoder.int8.onnx"
    const val JOINER = "joiner.int8.onnx"
    const val PIECES = "tokens.txt"
    const val FROM = "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-ultra-int8/resolve/4b0343cafa24552cee726dedd0c36d7aaf97d87d/"
    val PARTS = listOf(
        Part(ENCODER, 653_312_951, "11c856ea0e80397aeff33bdb14ff80e7adf67d331da1797626a9c57b16aa1250"),
        Part(DECODER, 11_845_274, "1fab98fe6c12aded87d2da66272cc9e148d0a0044ce3850a12fe56302ec4a922"),
        Part(JOINER, 6_355_277, "8a71aaccfdba3d451775507a889afd2257d2e754463fd81095a8c8f290f924c2"),
        Part(PIECES, 93_939, "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d"),
    )
    val SIZE = PARTS.sumOf { it.size }

    /** Checks the downloaded files ([at]: where each one is), then moves them to [to]. Nothing is moved before all are right. */
    fun settle(at: Map<String, File>, to: File): Boolean {
        val open = PARTS.filter { File(to, it.name).length() != it.size } // moved before, when the app was closed in between
        if (!open.all { p -> at[p.name]?.let { it.length() == p.size && sha256(it) == p.sha256 } == true }) return false
        return (to.isDirectory || to.mkdirs()) && open.all { at.getValue(it.name).renameTo(File(to, it.name)) }
    }

    private fun sha256(f: File): String {
        val sha = MessageDigest.getInstance("SHA-256")
        f.inputStream().use { s ->
            val buf = ByteArray(1 shl 20)
            while (true) { val n = s.read(buf); if (n < 0) break; sha.update(buf, 0, n) }
        }
        return sha.digest().joinToString("") { "%02x".format(it) }
    }

    /** All there. They only get these names after their checksum was right. */
    fun ready(dir: File?) = dir != null && PARTS.all { File(dir, it.name).length() == it.size }
}

/** Without Android and without a model: tested in SpeechTest. */
object SpeechRules {
    const val RATE = 16_000
    const val STEP = 512 // samples, 32 ms
    private const val FOREIGN = "éèêáàâçñóôíúëïÉÀÇ" // in names and borrowed words

    /** A piece of a word that German writing can contain. The model's own signs (<unk>, <|de|>) never belong to the text. */
    fun german(piece: String) = !(piece.startsWith("<") && piece.endsWith(">")) &&
        piece.all { !it.isLetter() || it in 'a'..'z' || it in 'A'..'Z' || it in "äöüßÄÖÜ" || it in FOREIGN }

    /** Which of our languages the model can write down. */
    fun knows(lang: String) = lang.substringBefore('-').lowercase() in setOf("de", "en")

    const val LEAD = "Hallo Ultron, ich habe eine Bitte."
    const val GAP = RATE / 5 // silence before what you said

    /** The words as pieces, the longest ones that fit. */
    fun split(text: String, pieces: List<String>): List<Int> {
        val out = ArrayList<Int>()
        var rest = "▁" + text.replace(' ', '▁')
        while (rest.isNotEmpty()) {
            val best = pieces.indices.filter { pieces[it].isNotEmpty() && rest.startsWith(pieces[it]) }.maxByOrNull { pieces[it].length } ?: break
            out.add(best)
            rest = rest.drop(pieces[best].length)
        }
        return out
    }

    /** "Öffne was ab": nobody says that. */
    fun tidy(text: String) = text.replace(Regex("(?<![a-zäöüß])(öffne|auf|per|in|mit) (was|wats|watts|watz|warz) ab(?![a-zäöüß])", RegexOption.IGNORE_CASE), "$1 WhatsApp")

    /** [before], then what you said, as loud as the model is used to, and a moment of silence. */
    fun framed(before: FloatArray, sound: FloatArray): FloatArray {
        val loud = sound.maxOfOrNull { abs(it) } ?: 0f
        val by = if (loud > 0.001f) min(0.5f / loud, 30f) else 1f
        val out = before.copyOf(before.size + GAP + sound.size + RATE / 2)
        for (i in sound.indices) out[before.size + GAP + i] = sound[i] * by
        return out
    }
}

/** When did you begin, and are you done? Fed with [Voice32]'s answers, one per 32 ms. */
class Sentence {
    enum class Is { WAITING, TALKING, DONE, NOBODY }

    private var steps = 0
    private var voiced = 0 // in a row
    private var quiet = 0 // in a row
    private var talked = 0 // steps with a voice in this sentence

    /** The step it began at, a little before the first sound of it. -1: it hasn't. */
    var from = -1
        private set

    fun hear(voice: Float): Is {
        steps++
        if (voice >= 0.5f) { voiced++; quiet = 0; if (from >= 0) talked++ } else if (voice < 0.35f) { voiced = 0; quiet++ }
        if (from < 0) {
            if (voiced < 3) return if (steps >= NOBODY) Is.NOBODY else Is.WAITING
            from = max(0, steps - 3 - BEFORE)
            talked = voiced
        }
        // After a word or two you may only be thinking.
        val enough = if (talked < SHORT) PAUSE_SHORT else PAUSE
        return if (quiet >= enough || steps - from >= LONGEST) Is.DONE else Is.TALKING
    }

    /** That was only a noise: keep waiting, but not longer than before. */
    fun again() { from = -1; voiced = 0; quiet = 0; talked = 0 }

    companion object {
        const val BEFORE = 12 // 0.4 s
        const val NOBODY = 281 // 9 s
        const val SHORT = 16 // 0.5 s
        const val PAUSE_SHORT = 34 // 1.1 s
        const val PAUSE = 25 // 0.8 s
        const val LONGEST = 780 // 25 s
    }
}

/** Sound to the 128 mel bands the model was trained on: the same numbers as NVIDIA's NeMo. */
internal object Mel {
    const val BANDS = 128
    private const val N = 512
    private const val HOP = 160
    private const val WINDOW = 400
    private val window = DoubleArray(N).also { w -> for (i in 0 until WINDOW) w[(N - WINDOW) / 2 + i] = 0.5 - 0.5 * cos(2 * PI * i / (WINDOW - 1)) }
    private val cosine = DoubleArray(N / 2) { cos(2 * PI * it / N) }
    private val sine = DoubleArray(N / 2) { -sin(2 * PI * it / N) }

    private fun mel(hz: Double) = if (hz < 1000) hz * 3 / 200 else 15 + ln(hz / 1000) * 27 / ln(6.4)
    private fun hz(mel: Double) = if (mel < 15) mel * 200 / 3 else 1000 * exp(ln(6.4) / 27 * (mel - 15))

    private class Band(val first: Int, val weights: DoubleArray)
    private val bands = DoubleArray(BANDS + 2) { hz(mel(SpeechRules.RATE / 2.0) * it / (BANDS + 1)) }.let { edge ->
        Array(BANDS) { b ->
            val (low, mid, high) = Triple(edge[b], edge[b + 1], edge[b + 2])
            val all = DoubleArray(N / 2 + 1) { k ->
                val f = k * SpeechRules.RATE.toDouble() / N
                max(0.0, min((f - low) / (mid - low), (high - f) / (high - mid))) * 2 / (high - low)
            }
            val first = all.indexOfFirst { it > 0 }.coerceAtLeast(0)
            Band(first, all.copyOfRange(first, max(first, all.indexOfLast { it > 0 }) + 1))
        }
    }

    /** One band after the other, each normalised over the whole sentence. */
    fun features(sound: FloatArray): FloatArray {
        val frames = sound.size / HOP + 1
        val out = FloatArray(BANDS * frames)
        val re = DoubleArray(N)
        val im = DoubleArray(N)
        val power = DoubleArray(N / 2 + 1)
        for (t in 0 until frames) {
            for (i in 0 until N) {
                val at = t * HOP + i - N / 2
                val x = if (at in sound.indices) sound[at] - (if (at > 0) 0.97f * sound[at - 1] else 0f) else 0f
                re[i] = x * window[i]
                im[i] = 0.0
            }
            transform(re, im)
            for (k in power.indices) power[k] = re[k] * re[k] + im[k] * im[k]
            for (b in 0 until BANDS) {
                val band = bands[b]
                var sum = 0.0
                for (i in band.weights.indices) sum += band.weights[i] * power[band.first + i]
                out[b * frames + t] = ln(sum + 5.960464477539063e-8).toFloat()
            }
        }
        for (b in 0 until BANDS) {
            var mean = 0.0
            for (t in 0 until frames) mean += out[b * frames + t]
            mean /= frames
            var spread = 0.0
            for (t in 0 until frames) spread += (out[b * frames + t] - mean).let { it * it }
            val by = sqrt(spread / max(1, frames - 1)) + 1e-5
            for (t in 0 until frames) out[b * frames + t] = ((out[b * frames + t] - mean) / by).toFloat()
        }
        return out
    }

    /** Fast Fourier transform, in place. */
    private fun transform(re: DoubleArray, im: DoubleArray) {
        var j = 0
        for (i in 1 until N) {
            var bit = N shr 1
            while (j and bit != 0) { j = j xor bit; bit = bit shr 1 }
            j = j or bit
            if (i < j) {
                re[i] = re[j].also { re[j] = re[i] }
                im[i] = im[j].also { im[j] = im[i] }
            }
        }
        var size = 2
        while (size <= N) {
            val half = size / 2
            val step = N / size
            for (start in 0 until N step size) for (k in 0 until half) {
                val c = cosine[k * step]
                val s = sine[k * step]
                val a = start + k
                val b = a + half
                val x = re[b] * c - im[b] * s
                val y = re[b] * s + im[b] * c
                re[b] = re[a] - x; im[b] = im[a] - y
                re[a] += x; im[a] += y
            }
            size *= 2
        }
    }
}
