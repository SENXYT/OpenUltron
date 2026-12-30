package com.ultron.phone

import android.Manifest
import android.app.Activity
import android.app.DownloadManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.speech.RecognitionService
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import android.util.Base64
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity
import app.tauri.PermissionState
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.EncodeHintType
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import java.io.File
import java.util.Locale
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

@InvokeArg
class ListenArgs {
    var lang: String = "de-DE"
    var offline: Boolean = false // recognised on the tablet, no sound leaves it
}

@InvokeArg
class SpeakArgs {
    var text: String = ""
    var lang: String = "de-DE"
    var male: Boolean = true
    var rate: Float = 1f
    var pitch: Float = 1f // lower or higher than it is
    var volume: Float = 1f // of what the tablet is set to
    var offline: Boolean = false // private: no voice that sends the text away
    var voice: String = "" // the one you chose, or the best
}

@InvokeArg
class VoicesArgs {
    var lang: String = "de-DE"
}

@InvokeArg
class QrArgs {
    var gray: String = "" // base64, one brightness byte per pixel
    var width: Int = 0
}

@InvokeArg
class CodeArgs {
    var text: String = ""
}

/**
 * The phone's own ears and voice for the Ultron HUD (Android's WebView has no
 * Web Speech API). listen: one sentence via SpeechRecognizer. speak: Android
 * TextToSpeech, resolved when the sentence finishes. stop: cut both off.
 * qr: the text of a QR code in one camera picture (Android's web BarcodeDetector
 * needs a Google module many phones lack, and then silently finds nothing).
 * Nothing here talks to the network itself; Android's recognizer may.
 */
@TauriPlugin(
    permissions = [Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "microphone")]
)
class VoicePlugin(private val activity: Activity) : Plugin(activity) {
    private var recognizer: SpeechRecognizer? = null
    private var recognizerFrom: Source? = null // which one it is
    private var good: Source? = null // it answered when Android's usual one didn't
    private var goodUntil = 0L // then the usual one gets another chance
    private val own = OwnEars(activity.applicationContext)
    private var turn: Turn? = null // the listen call still waiting for a sentence
    @Volatile private var tts: TextToSpeech? = null
    @Volatile private var ttsReady = false
    private val mouth = Executors.newSingleThreadScheduledExecutor() // Android's voice can take seconds to answer: never on the main thread
    private val starts = ConcurrentHashMap<String, ScheduledFuture<*>>() // said, but not heard yet
    private val chosen = ConcurrentHashMap<String, Voice>() // looked up once: a phone has hundreds of voices
    private val broken = ConcurrentHashMap.newKeySet<String>() // voices that failed since the app opened
    private val sentences = ConcurrentHashMap<String, Pair<SpeakArgs, Voice?>>() // what is being said, in which chosen voice
    @Volatile private var using: Voice? = null
    @Volatile private var onlineAgain = 0L // no internet: leave the online voices alone until then
    private val speaking = ConcurrentHashMap<String, Invoke>()

    private val waiting = ConcurrentLinkedQueue<() -> Unit>() // to do once the voice is there, or isn't
    private var connecting: Any? = null // on mouth

    override fun load(webView: WebView) {
        mouth.execute { connect() }
        progress()
    }

    /** Connects to Android's voice, also again after it died. On mouth. */
    private fun connect() {
        if (connecting != null) return
        val me = Any()
        connecting = me
        ttsReady = false
        runCatching { tts?.shutdown() }
        fun there(ok: Boolean) {
            if (connecting !== me) return
            connecting = null
            ttsReady = ok
            while (true) (waiting.poll() ?: break)()
        }
        val t = TextToSpeech(activity.applicationContext) { status -> runCatching { mouth.execute { there(status == TextToSpeech.SUCCESS) } } }
        tts = t
        t.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(id: String) { starts.remove(id)?.cancel(false) }
            override fun onDone(id: String) = finish(id)
            @Deprecated("Deprecated in Java")
            override fun onError(id: String) { runCatching { mouth.execute { failed(id) } } }
            override fun onStop(id: String, interrupted: Boolean) = finish(id)
        })
        mouth.schedule({ there(false) }, 8, TimeUnit.SECONDS)
    }

    /** With the voice connected, or after trying to. */
    private fun ready(then: () -> Unit) = mouth.execute {
        if (ttsReady) then() else { waiting.add(then); connect() }
    }

    @Command
    fun listen(invoke: Invoke) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", invoke, "micAnswered")
            return
        }
        startListening(invoke)
    }

    @PermissionCallback
    private fun micAnswered(invoke: Invoke) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) startListening(invoke)
        else invoke.reject("Ich darf das Mikrofon nicht benutzen. Erlaube es in den Android-Einstellungen.")
    }

    private fun startListening(invoke: Invoke) {
        val args = invoke.parseArgs(ListenArgs::class.java)
        activity.runOnUiThread {
            val ears = progress().first // a finished download is put in its place here too, Settings may be long closed
            if (ears == "checking") return@runOnUiThread invoke.reject("Meine eigenen Ohren sind gleich fertig. Versuch es in ein paar Sekunden noch einmal.")
            if (ears != "ready" || !SpeechRules.knows(args.lang)) return@runOnUiThread android(invoke, args)
            runCatching { recognizer?.cancel() }
            turn?.end("") // a newer listen replaces it
            own.listen(args.lang.startsWith("de")) { r ->
                r.onSuccess { invoke.resolve(JSObject().apply { put("text", it) }) }.onFailure {
                    // Never on to Android's recognizer: with its own ears no sound goes to Google.
                    invoke.reject((it as? OwnEars.Deaf)?.message ?: "Meine eigenen Ohren haben gerade nicht funktioniert. Versuch es noch einmal.")
                }
            }
        }
    }

    /** With Android's recognizer: until its own ears are loaded. Main thread. */
    private fun android(invoke: Invoke, args: ListenArgs) {
        own.stop()
        if (args.offline && !(Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && SpeechRecognizer.isOnDeviceRecognitionAvailable(activity)))
            return invoke.reject("Dein Tablet kann Sprache nicht ohne Internet erkennen. Lade in den Einstellungen unter „Stimme und Sprache“ Ultrons eigene Ohren.")
        if (!args.offline && !SpeechRecognizer.isRecognitionAvailable(activity))
            return invoke.reject("Dieses Tablet hat keine Spracherkennung. Lade in den Einstellungen unter „Stimme und Sprache“ Ultrons eigene Ohren.")
        turn?.end("") // a newer listen replaces it
        turn = Turn(invoke, args).also { it.begin() }
    }

    private fun drop() {
        runCatching { recognizer?.destroy() }
        recognizer = null
    }

    /** One of the recognizers on this tablet. No [app]: Android's usual one, or with [tablet] its own that needs no internet. */
    private data class Source(val app: ComponentName? = null, val tablet: Boolean = false)

    /** Whom to ask, in this order: the usual one can hang for hours, until the tablet is restarted. */
    private fun sources(offline: Boolean): List<Source> {
        val tablet = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && SpeechRecognizer.isOnDeviceRecognitionAvailable(activity)) listOf(Source(tablet = true)) else emptyList()
        if (offline) return tablet
        val usual = runCatching { Settings.Secure.getString(activity.contentResolver, "voice_recognition_service") }.getOrNull()?.let(ComponentName::unflattenFromString)
        val others = runCatching { activity.packageManager.queryIntentServices(Intent(RecognitionService.SERVICE_INTERFACE), 0) }.getOrDefault(emptyList())
            .mapNotNull { it.serviceInfo }.filter { it.exported }.map { ComponentName(it.packageName, it.name) }.filter { it != usual }
        val all = listOf(Source()) + others.map { Source(it) } + tablet
        val first = good?.takeIf { it in all && SystemClock.elapsedRealtime() < goodUntil } ?: return all
        return listOf(first) + (all - first)
    }

    private fun open(from: Source): SpeechRecognizer = when {
        from.tablet && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> SpeechRecognizer.createOnDeviceSpeechRecognizer(activity)
        from.app != null -> SpeechRecognizer.createSpeechRecognizer(activity, from.app)
        else -> SpeechRecognizer.createSpeechRecognizer(activity)
    }

    /**
     * One sentence. Android's recognizer sometimes never says that it is ready or done, or drops the connection:
     * then this goes on by itself (EarRules), so you never wait for a microphone that is long off. Main thread only.
     */
    private inner class Turn(private val invoke: Invoke, private val args: ListenArgs) {
        private val clock = Handler(Looper.getMainLooper())
        private var heard = ""
        private var tries = 0
        private val sources = sources(args.offline)
        private var at = 0 // whom of them it asks
        private var since = 0L
        private val began = SystemClock.elapsedRealtime()
        private val asked = LinkedHashSet<String>() // who didn't answer, for the message
        private val live get() = turn === this

        fun begin() {
            if (!live) return // stopped or replaced while waiting to retry
            tries++
            since = SystemClock.elapsedRealtime()
            // One recognizer, reused: re-binding it for every sentence makes some tablets' recognition drop the connection.
            val from = sources.getOrNull(at) ?: return fail(SpeechRecognizer.ERROR_SERVER_DISCONNECTED)
            if (recognizerFrom != from) drop()
            recognizerFrom = from
            val r = recognizer ?: try { open(from) } catch (_: Exception) { return again(SpeechRecognizer.ERROR_SERVER_DISCONNECTED, mute = true) }.also { recognizer = it }
            r.setRecognitionListener(Ears(r))
            wait(EarRules.READY) { again(SpeechRecognizer.ERROR_SERVER_DISCONNECTED, mute = true) }
            try { r.startListening(request()) } catch (_: Exception) { again(SpeechRecognizer.ERROR_CLIENT) }
        }

        fun end(text: String) {
            if (!live) return
            turn = null
            clock.removeCallbacksAndMessages(null)
            invoke.resolve(JSObject().apply { put("text", text) })
        }

        private fun fail(error: Int) {
            if (!live) return
            turn = null
            clock.removeCallbacksAndMessages(null)
            invoke.reject(EarRules.words(error) + if (error in EarRules.LANGUAGE) "" else " (Gefragt: ${asked.joinToString()})")
        }

        /** One thing is awaited at a time. */
        private fun wait(ms: Long, then: () -> Unit) {
            clock.removeCallbacksAndMessages(null)
            clock.postDelayed({ if (live) then() }, ms)
        }

        /** [mute]: it said nothing at all, not even an error. */
        private fun again(error: Int, mute: Boolean = false) {
            if (error in EarRules.LANGUAGE && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) runCatching { recognizer?.triggerModelDownload(request()) }
            val from = sources.getOrNull(at)
            asked.add((if (from?.tablet == true) "Tablet" else from?.app?.packageName?.substringAfterLast('.') ?: "Standard") + if (mute) " stumm" else " $error")
            val more = at + 1 < sources.size && SystemClock.elapsedRealtime() - began < EarRules.LONGEST
            val dead = mute && !more && tries > 1 && heard.isEmpty() // nobody left to ask: say so soon
            when (if (dead) EarRules.Next.FAIL else EarRules.next(error, heard, SystemClock.elapsedRealtime() - since, tries, more)) {
                EarRules.Next.ANSWER -> end(heard)
                EarRules.Next.FAIL -> { if (error !in EarRules.LANGUAGE) drop(); fail(error) }
                EarRules.Next.AGAIN -> {
                    if (error != SpeechRecognizer.ERROR_NO_MATCH && error != SpeechRecognizer.ERROR_SPEECH_TIMEOUT) drop()
                    val other = more && EarRules.other(error, mute, tries)
                    if (other) at++
                    wait(if (other) EarRules.SWITCH else EarRules.pause(error, tries)) { begin() }
                }
            }
        }

        /** You are done: a result now, or what it understood on the way. That recognizer hangs, the next sentence gets a new one. */
        private fun settle() = wait(EarRules.RESULT) { drop(); end(heard) }

        private fun first(b: Bundle?) = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim() ?: ""

        private inner class Ears(private val r: SpeechRecognizer) : RecognitionListener {
            // A dropped recognizer may still send something: that is not about the new one.
            private val mine get() = live && recognizer === r
            override fun onReadyForSpeech(params: Bundle?) {
                if (!mine) return
                if (at > 0) { good = sources[at]; goodUntil = SystemClock.elapsedRealtime() + EarRules.GOOD }
                wait(EarRules.NOBODY) { r.stopListening(); settle() }
            }
            override fun onBeginningOfSpeech() { if (mine && heard.isEmpty()) wait(EarRules.NOISE) { r.stopListening(); settle() } }
            override fun onPartialResults(partialResults: Bundle?) {
                val now = first(partialResults)
                if (!mine || now.isEmpty() || now == heard) return
                heard = now
                wait(EarRules.SETTLED) { r.stopListening(); settle() }
            }
            override fun onEndOfSpeech() { if (mine) settle() }
            override fun onResults(results: Bundle) { if (mine) end(first(results).ifEmpty { heard }) }
            override fun onError(error: Int) { if (mine) again(error) }
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEvent(eventType: Int, params: Bundle?) {}
        }

        private fun request() = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, args.lang)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            // Android 13 and newer: words of ours it otherwise hears wrong
            putStringArrayListExtra("android.speech.extra.BIASING_STRINGS", arrayListOf("Ultron", "Kugel", "Humanoid", "Pilot", "Notes"))
        }
    }

    /** The voice you chose in Settings. Where the phone has none, its usual one, lowered or raised. */
    private fun choose(t: TextToSpeech, want: Locale, male: Boolean, offline: Boolean, pitch: Float, name: String): Boolean {
        // Without that language Android silently keeps the last one: English read by a Hindi voice.
        val locale = listOf(want, Locale.GERMANY).firstOrNull { t.setLanguage(it) >= TextToSpeech.LANG_AVAILABLE } ?: Locale.US.also { t.language = it }
        val key = "$locale $male"
        val mine = if (name.isEmpty() || iso(locale) != iso(want)) null else runCatching { t.voices?.firstOrNull { it?.name == name && iso(it.locale) == iso(locale) && usable(it, offline) } }.getOrNull()
        val voice = mine ?: chosen[key] ?: find(t, locale, male, offline)?.also { if (!it.isNetworkConnectionRequired) chosen[key] = it }
        using = voice?.takeIf { t.setVoice(it) == TextToSpeech.SUCCESS }
        val sex = if (using != null) male else runCatching { t.voice?.name }.getOrNull()?.let { VoiceRules.isMale(it) }
        t.setPitch((if (sex == male) 1f else if (male) 0.75f else 1.2f) * pitch.coerceIn(0.5f, 1.5f))
        // The usual voice may be an online one too.
        return !offline || using != null || runCatching { t.voice }.getOrNull()?.isNetworkConnectionRequired == false
    }

    private fun usable(v: Voice, offline: Boolean) = v.name !in broken && (!v.isNetworkConnectionRequired || (!offline && System.currentTimeMillis() > onlineAgain))

    private fun info(v: Voice) = VoiceInfo(v.name, iso(v.locale), land(v.locale), v.quality, v.isNetworkConnectionRequired,
        TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in v.features.orEmpty())

    private fun find(t: TextToSpeech, locale: Locale, male: Boolean, offline: Boolean): Voice? {
        val all = runCatching { t.voices.orEmpty().filterNotNull() }.getOrDefault(emptyList())
            .filter { usable(it, offline) }
        val best = VoiceRules.pick(all.map(::info), iso(locale), land(locale), male)
        return all.firstOrNull { it.name == best?.name }
            ?: if (offline) all.firstOrNull { iso(it.locale) == iso(locale) && TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in it.features.orEmpty() } else null
    }

    /** One sentence. A voice that turns out not to work is left out from then on, and the sentence said again. */
    private fun say(id: String, args: SpeakArgs) {
        val t = tts ?: return finish(id)
        if (!speaking.containsKey(id)) return // stopped before its turn
        synchronized(speaking) {
            if (!choose(t, Locale.forLanguageTag(args.lang), args.male, args.offline, args.pitch, args.voice)) return finish(id) // it stays on the screen
            t.setSpeechRate(args.rate.coerceIn(0.5f, 2f))
            sentences[id] = args to using
            val how = Bundle().apply { putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, args.volume.coerceIn(0.05f, 1f)) }
            watch(id)
            if (t.speak(args.text, TextToSpeech.QUEUE_ADD, how, id) != TextToSpeech.SUCCESS) mute(id)
        }
    }

    /** Not while another sentence is still being said: then this one only waits its turn. */
    private fun watch(id: String) {
        starts[id] = mouth.schedule({
            if (!starts.containsKey(id)) return@schedule
            if (sentences.keys.any { it != id && !starts.containsKey(it) }) watch(id) else mute(id)
        }, SILENT, TimeUnit.MILLISECONDS)
    }

    /** Android's voice says nothing at all: once more with a new connection, then the words only stay on the screen. */
    private fun mute(id: String) {
        starts.remove(id)?.cancel(false)
        val (args, voice) = sentences.remove(id) ?: (null to null)
        val call = speaking.remove(id) ?: return
        if (voice?.isNetworkConnectionRequired == true) onlineAgain = System.currentTimeMillis() + 60_000
        if (args == null || id.startsWith(AGAIN)) {
            runCatching { tts?.stop() } // or it says it later, while you speak
            return call.resolve()
        }
        val next = AGAIN + id // the old connection may still report the old one
        speaking[next] = call
        ttsReady = false
        ready { if (ttsReady) say(next, args) else finish(next) }
    }

    private fun failed(id: String) {
        starts.remove(id)?.cancel(false)
        val (args, voice) = sentences.remove(id) ?: return finish(id)
        if (voice == null || !speaking.containsKey(id)) return finish(id) // the usual voice failed too, or you stopped it
        if (voice.isNetworkConnectionRequired) onlineAgain = System.currentTimeMillis() + 60_000
        else {
            broken.add(voice.name)
            chosen.values.removeAll { it.name == voice.name }
        }
        say(id, args)
    }

    private fun finish(id: String) {
        starts.remove(id)?.cancel(false)
        sentences.remove(id)
        speaking.remove(id)?.resolve()
    }

    private fun iso(l: Locale) = runCatching { l.isO3Language }.getOrDefault(l.language)
    private fun land(l: Locale) = runCatching { l.isO3Country }.getOrDefault(l.country)

    @Command
    fun speak(invoke: Invoke) {
        val args = invoke.parseArgs(SpeakArgs::class.java)
        val id = UUID.randomUUID().toString()
        speaking[id] = invoke
        ready { if (ttsReady) say(id, args) else speaking.remove(id)?.reject("Die Sprachausgabe ist noch nicht bereit.") }
    }

    /** The voices to choose from in Settings. */
    @Command
    fun voices(invoke: Invoke) {
        val want = Locale.forLanguageTag(invoke.parseArgs(VoicesArgs::class.java).lang)
        ready {
            val all = runCatching { tts?.voices.orEmpty().filterNotNull().map(::info) }.getOrDefault(emptyList())
            val list = JSArray()
            for (v in VoiceRules.choices(all, iso(want), land(want))) list.put(JSObject().put("name", v.name).put("online", v.network).apply { VoiceRules.isMale(v.name)?.let { put("male", it) } })
            invoke.resolve(JSObject().put("voices", list))
        }
    }

    @Command
    fun stop(invoke: Invoke) {
        activity.runOnUiThread {
            runCatching { recognizer?.cancel() }
            turn?.end("") // the page stops waiting too
            own.stop()
        }
        mouth.execute { runCatching { tts?.stop() } }
        starts.values.forEach { it.cancel(false) }
        starts.clear()
        sentences.clear()
        speaking.values.forEach { it.resolve() }
        speaking.clear()
        invoke.resolve()
    }

    @Command
    fun qr(invoke: Invoke) {
        val args = invoke.parseArgs(QrArgs::class.java)
        val gray = Base64.decode(args.gray, Base64.DEFAULT)
        val w = args.width
        if (w <= 0 || gray.size < w || gray.size > 4_000_000) return invoke.reject("Das Bild ist nicht lesbar.")
        val h = gray.size / w
        val out = JSObject()
        val picture = PlanarYUVLuminanceSource(gray, w, h, 0, 0, w, h, false)
        out.put("text", try {
            QRCodeReader().decode(BinaryBitmap(HybridBinarizer(picture))).text
        } catch (_: ReaderException) {
            "" // no code in this picture
        })
        invoke.resolve(out)
    }

    /** A code for your other device to scan: rows of 0 and 1. */
    @Command
    fun code(invoke: Invoke) {
        val text = invoke.parseArgs(CodeArgs::class.java).text
        if (text.isEmpty() || text.length > 1500) return invoke.reject("Das passt nicht in einen Code.")
        val m = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, mapOf(EncodeHintType.MARGIN to 0, EncodeHintType.CHARACTER_SET to "UTF-8", EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.L))
        invoke.resolve(JSObject().put("rows", (0 until m.height).joinToString("\n") { y -> (0 until m.width).joinToString("") { x -> if (m.get(x, y)) "1" else "0" } }))
    }

    // ------------------------------------------------- its own ears: the download
    private val kept = activity.getSharedPreferences("ears", Context.MODE_PRIVATE)
    private val downloads = activity.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
    private val files = Executors.newSingleThreadExecutor()
    @Volatile private var checking = false

    private fun parts() = activity.getExternalFilesDir(null)?.let { File(it, "ears-part") }
    private fun ids() = kept.getString("ids", "").orEmpty().split(',').mapNotNull { it.toLongOrNull() }.toLongArray()
    private fun giveUp(failed: Boolean) {
        ids().let { if (it.isNotEmpty()) downloads.remove(*it) }
        parts()?.deleteRecursively()
        kept.edit().remove("ids").putBoolean("failed", failed).commit()
    }

    @Command
    fun earsget(invoke: Invoke) {
        val dir = parts() ?: return invoke.reject("Dieses Tablet hat dafür keinen Speicher.")
        if (checking || own.ready()) return invoke.resolve()
        giveUp(false)
        dir.mkdirs()
        if (dir.usableSpace < SpeechFiles.SIZE + 500_000_000) return invoke.reject("Dafür brauche ich gut 1 GB freien Speicher. Mach etwas Platz und versuch es noch einmal.")
        val ids = SpeechFiles.PARTS.map {
            downloads.enqueue(DownloadManager.Request(Uri.parse(SpeechFiles.FROM + it.name))
                .setTitle("Ohren für Ultron")
                .setDestinationInExternalFilesDir(activity, null, "ears-part/${it.name}")
                .setAllowedOverMetered(false)) // 670 MB: not on mobile data
        }
        kept.edit().putString("ids", ids.joinToString(",")).commit()
        invoke.resolve()
    }

    /** Settings ask this once a second while they show it. */
    @Command
    fun earsstatus(invoke: Invoke) {
        val (state, done) = progress()
        invoke.resolve(JSObject().apply { put("state", state); put("done", done) })
    }

    /** How far the download is. A finished one is checked and put in its place. Main thread. */
    private fun progress(): Pair<String, Double> {
        if (checking) return "checking" to 1.0
        val ids = ids()
        if (ids.isEmpty()) return (if (own.ready()) "ready" else if (kept.getBoolean("failed", false)) "failed" else "none") to 0.0
        var done = 0L
        val states = ArrayList<Int>()
        val at = HashMap<String, File>() // Android may have given a file another name
        runCatching {
            downloads.query(DownloadManager.Query().setFilterById(*ids)).use { q ->
                fun text(column: String) = q.getString(q.getColumnIndexOrThrow(column))
                while (q.moveToNext()) {
                    done += q.getLong(q.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))
                    states.add(q.getInt(q.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)))
                    Uri.parse(text(DownloadManager.COLUMN_LOCAL_URI).orEmpty()).path?.let { at[text(DownloadManager.COLUMN_URI).substringAfterLast('/')] = File(it) }
                }
            }
        }.onFailure { return "waiting" to 0.0 }
        val state = when {
            states.size < SpeechFiles.PARTS.size || DownloadManager.STATUS_FAILED in states -> { giveUp(true); "failed" }
            states.all { it == DownloadManager.STATUS_SUCCESSFUL } -> { check(at); "checking" }
            DownloadManager.STATUS_RUNNING in states -> "loading"
            else -> "waiting"
        }
        return state to done.toDouble() / SpeechFiles.SIZE
    }

    /** Only the exact published files are ever loaded: once all are right they get their place and name. */
    private fun check(at: Map<String, File>) {
        checking = true
        files.execute {
            val ok = runCatching { SpeechFiles.settle(at, own.folder!!) }.getOrDefault(false)
            if (!ok) own.folder?.deleteRecursively()
            giveUp(!ok)
            checking = false
        }
    }

    @Command
    fun earsdelete(invoke: Invoke) {
        activity.runOnUiThread {
            own.stop()
            own.rest {
                giveUp(false)
                own.folder?.deleteRecursively()
                invoke.resolve()
            }
        }
    }

    private companion object {
        const val SILENT = 5_000L
        const val AGAIN = "again-"
    }

    /** The window is gone. If Android builds it anew, this plugin stays: so nothing here ends for good. */
    override fun onDestroy(activity: AppCompatActivity) {
        if (activity === this.activity) {
            turn?.end("")
            drop()
            own.stop()
            own.rest()
            mouth.execute {
                ttsReady = false // connects again when there is something to say
                runCatching { tts?.shutdown() }
                tts = null
            }
        }
        super.onDestroy(activity)
    }
}
