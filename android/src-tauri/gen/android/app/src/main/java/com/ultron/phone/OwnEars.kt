package com.ultron.phone

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.Looper
import java.io.File
import java.util.concurrent.Callable
import java.util.concurrent.Future
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import kotlin.math.max
import kotlin.math.min

/**
 * Ultron's own ears: records one sentence and writes it down on the tablet (Speech.kt). Android's recognizer isn't
 * asked, and no sound leaves the tablet or is stored. listen and stop: main thread only, the answer comes there too.
 * Its threads end by themselves when there is nothing to do: the window can go and come back while this stays.
 */
class OwnEars(private val context: Context) {
    class Deaf(message: String) : Exception(message)

    private class Turn(val done: (Result<String>) -> Unit) {
        @Volatile var live = true
        @Volatile var mic: AudioRecord? = null
        @Volatile var sound = false // the microphone gives some
    }

    private val main = Handler(Looper.getMainLooper())
    private var ears = thread()
    private val mind = ScheduledThreadPoolExecutor(1) { Thread(it, "ultron-write") }.apply { setKeepAliveTime(30, TimeUnit.SECONDS); allowCoreThreadTimeOut(true) }
    private var turn: Turn? = null
    private var speech: Speech? = null // on mind
    private var forget: ScheduledFuture<*>? = null // on mind

    private fun thread() = ThreadPoolExecutor(1, 1, 30, TimeUnit.SECONDS, LinkedBlockingQueue()) { Thread(it, "ultron-listen") }.apply { allowCoreThreadTimeOut(true) }

    val folder: File? get() = context.getExternalFilesDir(null)?.let { File(it, "ears") }
    fun ready() = SpeechFiles.ready(folder)

    /** "" when you said nothing or it was stopped. */
    fun listen(german: Boolean, done: (Result<String>) -> Unit) {
        stop()
        val t = Turn(done)
        turn = t
        val loaded = mind.submit(Callable { load() }) // while you talk
        main.postDelayed({
            if (turn === t && !t.sound) {
                ears = thread() // that one may hang for good
                end(t, Result.failure(Deaf("Das Mikrofon antwortet nicht. Versuch es noch einmal.")))
            }
        }, FIRST)
        main.postDelayed({ if (turn === t) end(t, Result.failure(Deaf("Ich habe nur Geräusche gehört. Sag es noch einmal."))) }, LATEST)
        ears.execute {
            val r = runCatching { hear(t, loaded, german) }
            main.post { end(t, r) }
        }
    }

    fun stop() { turn?.let { end(it, Result.success("")) } }

    private fun end(t: Turn, r: Result<String>) {
        t.live = false
        runCatching { t.mic?.stop() } // ends a waiting read at once
        if (turn !== t) return
        turn = null
        t.done(r)
    }

    /** The model leaves the memory again. Deleted files need that first: [then]. */
    fun rest(then: () -> Unit = {}) { mind.execute { unload(); then() } }

    private fun unload() {
        forget?.cancel(false)
        runCatching { speech?.close() }
        speech = null
    }

    private fun asset(name: String) = context.assets.open("wake/$name").use { it.readBytes() }

    private fun load(): Speech {
        forget?.cancel(false)
        val s = speech ?: Speech(folder ?: throw Deaf("Der Speicher ist nicht erreichbar."), Speech.samples(asset("deutsch.pcm"))).also { speech = it }
        forget = mind.schedule({ unload() }, 5, TimeUnit.MINUTES)
        return s
    }

    /** Records until you are done, then writes it down. A noise that is no word doesn't count. */
    @SuppressLint("MissingPermission") // VoicePlugin asked
    private fun hear(t: Turn, loaded: Future<Speech>, german: Boolean): String = Voice32(asset("silence.onnx")).use { v ->
        val mono = AudioFormat.CHANNEL_IN_MONO
        val pcm16 = AudioFormat.ENCODING_PCM_16BIT
        val room = max(AudioRecord.getMinBufferSize(SpeechRules.RATE, mono, pcm16), SpeechRules.RATE * 2 * 2) // two seconds
        val mic = AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, SpeechRules.RATE, mono, pcm16, room)
        val sound = FloatArray((Sentence.NOBODY + Sentence.LONGEST) * 2 * SpeechRules.STEP)
        var count = 0
        try {
            if (mic.state != AudioRecord.STATE_INITIALIZED) throw Deaf("Android gibt mir das Mikrofon nicht.")
            t.mic = mic
            if (!t.live) return@use ""
            mic.startRecording()
            if (mic.recordingState != AudioRecord.RECORDSTATE_RECORDING) throw Deaf("Android gibt mir das Mikrofon nicht.")
            val pcm = ShortArray(SpeechRules.STEP)
            val step = FloatArray(SpeechRules.STEP)
            val sentence = Sentence()
            while (t.live && count + SpeechRules.STEP <= sound.size) {
                var got = 0
                while (got < pcm.size) {
                    val n = mic.read(pcm, got, pcm.size - got)
                    if (n <= 0) { if (t.live) throw Deaf("Das Mikrofon ist ausgefallen.") else return@use "" }
                    got += n
                    t.sound = true
                }
                for (i in pcm.indices) step[i] = pcm[i] / 32768f
                step.copyInto(sound, count)
                count += step.size
                when (sentence.hear(v.step(step))) {
                    Sentence.Is.NOBODY -> {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && mic.activeRecordingConfiguration?.isClientSilenced == true)
                            throw Deaf("Eine andere App benutzt gerade das Mikrofon.")
                        return@use ""
                    }
                    Sentence.Is.DONE -> {
                        val from = sentence.from * SpeechRules.STEP
                        val said = sound.copyOfRange(min(from, count), count)
                        val text = mind.submit(Callable { loaded.get().text(said, german) }).get(WRITE, TimeUnit.SECONDS)
                        said.fill(0f)
                        if (text.any { it.isLetterOrDigit() }) return@use text
                        sentence.again()
                    }
                    else -> {}
                }
            }
            return@use ""
        } finally {
            t.mic = null
            sound.fill(0f)
            runCatching { mic.stop() }
            mic.release()
        }
    }

    private companion object {
        const val FIRST = 4_000L // until the microphone gives the first sound
        const val LATEST = 50_000L // the page gives up after 60 seconds
        const val WRITE = 20L // seconds, with loading the model
    }
}
