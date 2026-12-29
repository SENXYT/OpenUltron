package com.ultron.phone

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtException
import ai.onnxruntime.OrtSession
import ai.onnxruntime.TensorInfo
import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioRecordingConfiguration
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.annotation.RequiresApi
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock
import kotlin.math.max

/**
 * "Ultron", recognised on the tablet itself: sound to mel lines, mel lines to embeddings (both models from
 * openWakeWord), embeddings to a score. In steps of 80 ms and with openWakeWord's own numbers, so it sees
 * what the word model was trained on. One thread at a time.
 */
class WakeWord(melModel: ByteArray, embeddingModel: ByteArray, wordModel: ByteArray) : AutoCloseable {
    private val env = OrtEnvironment.getEnvironment()
    private val open = ArrayList<AutoCloseable>()
    private val mel: OrtSession
    private val embedding: OrtSession
    private val word: OrtSession
    // Direct buffers: the tensors look straight into them, nothing is created per step.
    private val sound = floats(BEFORE + LiveRules.CHUNK)
    private val lines = floats(LINES * BANDS)
    private val seen: FloatBuffer // the embeddings the word model looks at
    private val melIn: Map<String, OnnxTensor>
    private val embeddingIn: Map<String, OnnxTensor>
    private val wordIn: Map<String, OnnxTensor>
    private var steps = 0 // since the last reset

    /** Steps after a reset until there is a score. */
    val warmUp: Int

    init {
        try {
            mel = session(melModel)
            embedding = session(embeddingModel)
            word = session(wordModel)
            val shape = (word.inputInfo.values.first().info as TensorInfo).shape
            require(shape.size == 3 && shape[1] in 1L..200L && shape[2] == WIDTH.toLong()) { "word model ${shape.toList()}" }
            warmUp = FIRST + shape[1].toInt() - 1
            seen = floats(shape[1].toInt() * WIDTH)
            melIn = input(mel, sound, 1, sound.capacity().toLong())
            embeddingIn = input(embedding, lines, 1, LINES.toLong(), BANDS.toLong(), 1)
            wordIn = input(word, seen, 1, shape[1], WIDTH.toLong())
            // Once through with silence: a model that doesn't fit fails here, not while you talk.
            repeat(FIRST) { embed(ShortArray(LiveRules.CHUNK), 0) }
            check(run(word, wordIn).get(0) in 0f..1f) { "no score" }
            reset()
        } catch (e: Throwable) {
            close()
            throw e
        }
    }

    /** 80 ms of sound. The score 0 to 1, or null while there isn't enough sound yet. */
    fun step(pcm: ShortArray, from: Int): Float? {
        push(seen, embed(pcm, from) ?: return null, WIDTH)
        return if (steps < warmUp) null else run(word, wordIn).get(0)
    }

    /** 80 ms of sound to 8 mel lines, and the last 76 of those to an embedding. */
    internal fun embed(pcm: ShortArray, from: Int): FloatBuffer? {
        for (i in 0 until BEFORE) sound.put(i, sound.get(i + LiveRules.CHUNK))
        for (i in 0 until LiveRules.CHUNK) sound.put(BEFORE + i, pcm[from + i].toFloat())
        val m = run(mel, melIn)
        for (i in 0 until m.capacity()) m.put(i, m.get(i) / 10 + 2)
        push(lines, m, BANDS * 8)
        return if (++steps < FIRST) null else run(embedding, embeddingIn)
    }

    /** Forgets all sound. */
    fun reset() {
        for (b in listOf(sound, lines, seen)) for (i in 0 until b.capacity()) b.put(i, 0f)
        steps = 0
    }

    override fun close() {
        open.asReversed().forEach { runCatching { it.close() } }
        open.clear()
    }

    private fun push(to: FloatBuffer, more: FloatBuffer, count: Int) {
        check(more.capacity() == count) { "${more.capacity()} values instead of $count" }
        for (i in 0 until to.capacity() - count) to.put(i, to.get(i + count))
        for (i in 0 until count) to.put(to.capacity() - count + i, more.get(i))
    }

    /** The answer, as a copy. */
    private fun run(s: OrtSession, input: Map<String, OnnxTensor>): FloatBuffer = s.run(input).use { (it.get(0) as OnnxTensor).floatBuffer }

    private fun input(s: OrtSession, data: FloatBuffer, vararg shape: Long) =
        mapOf(s.inputNames.first() to OnnxTensor.createTensor(env, data, shape).also { open.add(it) })

    private fun session(model: ByteArray): OrtSession = OrtSession.SessionOptions().use { o ->
        // One thread that sleeps when it has nothing to do: this runs all day.
        o.setIntraOpNumThreads(1)
        o.setInterOpNumThreads(1)
        o.addConfigEntry("session.intra_op.allow_spinning", "0")
        o.addConfigEntry("session.inter_op.allow_spinning", "0")
        env.createSession(model, o).also { open.add(it) }
    }

    companion object {
        private const val BEFORE = 480 // three mel lines reach back into the sound before
        private const val LINES = 76 // mel lines per embedding
        private const val BANDS = 32
        private const val WIDTH = 96
        internal const val FIRST = 10 // steps until there are 76 whole mel lines

        private fun floats(n: Int): FloatBuffer = ByteBuffer.allocateDirect(n * 4).order(ByteOrder.nativeOrder()).asFloatBuffer()

        /** From the app's own files. Null when a model is missing, doesn't fit or can't run on this device. */
        fun load(context: Context): WakeWord? = try {
            fun read(name: String) = context.assets.open("wake/$name.onnx").use { it.readBytes() }
            val word = read("ultron") // first: without it nothing else needs loading
            WakeWord(read("melspectrogram"), read("embedding_model"), word)
        } catch (_: Exception) {
            null
        } catch (_: LinkageError) {
            null
        }

        private var known: Boolean? = null

        /** Does it work here? Slow the first time: not on the main thread. */
        @Synchronized fun works(context: Context): Boolean = known ?: (load(context)?.close() != null).also { known = it }
    }
}

/** Sound in, "that was the wake word" out. In a quiet room only the last two seconds are kept and nothing is calculated. */
class Hearing(private val word: WakeWord) : AutoCloseable {
    private val ring = Ring(max(25, word.warmUp + 1))
    private val trigger = Trigger(LiveRules.THRESHOLD, LiveRules.HITS, LiveRules.COOLDOWN)
    private var gate = Gate()
    private var warm = false // the models have seen everything in the ring

    /** Steps calculated so far. */
    var steps = 0L
        private set

    /** Somebody may be talking. */
    val awake get() = gate.open

    /** The first [count] samples, whole chunks only. True when the wake word was in there. */
    fun hear(pcm: ShortArray, count: Int, now: Long): Boolean {
        for (at in 0 until count step LiveRules.CHUNK) {
            ring.add(pcm, at)
            gate.hear(LiveRules.rms(pcm, at, LiveRules.CHUNK))
            if (!gate.open) { warm = false; continue }
            var heard = false
            if (warm) heard = calculate(pcm, at, now)
            else {
                // It got loud: catch up on what came just before.
                word.reset()
                trigger.forget()
                ring.replay { sound, from -> heard = calculate(sound, from, now); !heard }
                warm = true
            }
            if (heard) { restart(); return true }
        }
        return false
    }

    private fun calculate(pcm: ShortArray, at: Int, now: Long): Boolean {
        steps++
        return trigger.hear(word.step(pcm, at) ?: return false, now)
    }

    /** Forgets what was said, ready for something new. */
    fun restart() {
        wipe()
        ring.hiss()
        gate = Gate()
    }

    /** Leaves no sound behind. */
    fun wipe() {
        ring.wipe()
        word.reset()
        trigger.forget()
        warm = false
    }

    override fun close() { wipe(); word.close() }
}

/**
 * The open microphone, on a thread of its own. The sound only ever exists in these few buffers: it is never
 * stored, sent or logged, and overwritten when listening ends. No wake lock of our own: while a recording
 * runs, Android's audio server already keeps the processor awake, and without one there is nothing to hear.
 * listen, rest and close: main thread only. The answers come there too.
 */
class Ear(private val context: Context, private val heard: () -> Unit, private val taken: (Boolean) -> Unit, private val broken: () -> Unit) {
    /** From listen to rest. */
    private class Round {
        private val lock = ReentrantLock()
        private val ended = lock.newCondition()
        @Volatile var live = true
        @Volatile var mic: AudioRecord? = null

        fun end() {
            live = false
            runCatching { mic?.stop() } // ends a waiting read at once
            lock.withLock { ended.signalAll() }
        }

        fun pause(ms: Long) = lock.withLock {
            var left = TimeUnit.MILLISECONDS.toNanos(ms)
            while (live && left > 0) left = ended.awaitNanos(left)
        }
    }

    private val main = Handler(Looper.getMainLooper())
    private val work = Executors.newSingleThreadExecutor { Thread(it, "ultron-ear") } // one round after the other
    private var round: Round? = null
    private var hearing: Hearing? = null // on work

    fun listen() {
        if (round != null) return
        val r = Round()
        round = r
        work.execute { follow(r) }
    }

    /** Lets go of the microphone, then [then]. */
    fun rest(then: () -> Unit = {}) {
        round?.end()
        round = null
        work.execute { main.post(then) }
    }

    fun close() {
        rest()
        work.execute { hearing?.close(); hearing = null }
        work.shutdown()
    }

    private fun tell(r: Round, what: () -> Unit) { main.post { if (round === r) what() } }

    private fun follow(r: Round) {
        val h = hearing ?: WakeWord.load(context)?.let(::Hearing) ?: return tell(r, broken)
        hearing = h
        var failures = 0
        while (r.live) {
            val started = SystemClock.elapsedRealtime()
            val word = try {
                record(r, h)
            } catch (_: OrtException) {
                return tell(r, broken)
            } catch (_: Exception) {
                false // the microphone went away, or never came
            } finally {
                h.wipe()
            }
            if (word) return tell(r) { round = null; heard() }
            failures = if (SystemClock.elapsedRealtime() - started > 60_000) 1 else failures + 1
            r.pause(LiveRules.backoff(failures))
        }
    }

    /** Until the wake word (true), an error or the end of the round (false). Afterwards the microphone is free again. */
    @SuppressLint("MissingPermission") // LivePlugin asked; without it this fails like any other error
    private fun record(r: Round, h: Hearing): Boolean {
        val mono = AudioFormat.CHANNEL_IN_MONO
        val pcm16 = AudioFormat.ENCODING_PCM_16BIT
        // Two seconds of room, so nothing is lost while the models catch up.
        val room = max(AudioRecord.getMinBufferSize(LiveRules.RATE, mono, pcm16), LiveRules.RATE * 2 * 2)
        val mic = AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, LiveRules.RATE, mono, pcm16, room)
        val pcm = ShortArray(LiveRules.CHUNK * 4)
        val silence = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) Silence(mic) { tell(r) { taken(it) } } else null
        try {
            if (mic.state != AudioRecord.STATE_INITIALIZED) return false
            r.mic = mic
            if (!r.live) return false
            mic.startRecording()
            if (mic.recordingState != AudioRecord.RECORDSTATE_RECORDING) return false
            silence?.watch()
            h.restart()
            var away = false
            while (r.live) {
                val want = if (h.awake) LiveRules.CHUNK * 2 else pcm.size // in a quiet room wake up less often
                var got = 0
                while (got < want) {
                    val n = mic.read(pcm, got, want - got)
                    if (n <= 0) return false
                    got += n
                }
                // A call or a video has the microphone: Android gives us silence. Start afresh afterwards.
                if (silence?.on == true) { away = true; continue }
                if (away) { away = false; h.restart() }
                if (h.hear(pcm, want, SystemClock.elapsedRealtime())) return true
            }
            return false
        } finally {
            r.mic = null
            silence?.close()
            pcm.fill(0)
            runCatching { mic.stop() }
            mic.release()
        }
    }

    /** Has somebody else got the microphone? */
    @RequiresApi(Build.VERSION_CODES.Q)
    private class Silence(private val mic: AudioRecord, private val changed: (Boolean) -> Unit) : AudioManager.AudioRecordingCallback() {
        @Volatile var on = false
            private set

        fun watch() {
            changed(false) // whatever the last round said
            mic.registerAudioRecordingCallback({ it.run() }, this)
            look(mic.activeRecordingConfiguration)
        }

        override fun onRecordingConfigChanged(configs: List<AudioRecordingConfiguration>) =
            look(configs.firstOrNull { it.clientAudioSessionId == mic.audioSessionId })

        private fun look(config: AudioRecordingConfiguration?) {
            val now = config?.isClientSilenced ?: return
            if (now == on) return
            on = now
            changed(now)
        }

        fun close() { runCatching { mic.unregisterAudioRecordingCallback(this) } }
    }
}
