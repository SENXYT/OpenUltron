package com.ultron.phone

import android.app.Activity
import android.app.SearchManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.net.Uri
import android.os.BatteryManager
import android.os.Handler
import android.os.Looper
import android.provider.AlarmClock
import android.provider.MediaStore
import android.provider.Settings
import android.view.KeyEvent
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.Calendar
import java.util.concurrent.Executors
import kotlin.math.roundToInt

@InvokeArg
class CommandArgs {
    var action: String = ""
    var text: String = ""
    var number: Int = -1
    var hour: Int = -1
    var minute: Int = -1
}

@InvokeArg
class LookupArgs {
    var kind: String = ""
    var query: String = ""
}

/**
 * The instant commands (frontend/src/lib/commands.ts), with what every app may do: no permission is
 * asked for. Media keys and volume are adapted from Vikas Kashyap's Ultron phone app (Player.kt).
 */
@TauriPlugin
class CommandPlugin(private val activity: Activity) : Plugin(activity) {
    private val work = Executors.newSingleThreadExecutor()
    private val audio get() = activity.getSystemService(Context.AUDIO_SERVICE) as AudioManager

    @Command
    fun run(invoke: Invoke) {
        val a = invoke.parseArgs(CommandArgs::class.java)
        val said = try { act(a) } catch (_: ActivityNotFoundException) { if (a.action in CLOCK) "Deine Uhr-App lässt mich das nicht stellen. Bitte mach es dort selbst." else null }
            catch (_: SecurityException) { "Das Tablet hat das nicht erlaubt." }
        val answer = { text: String? -> invoke.resolve(JSObject().apply { if (text != null) put("said", text) }) }
        val sound = when (a.action) { "play", "next", "previous" -> true; "pause" -> false; else -> null }
        if (said == null || sound == null || said == SILENT) return answer(said)
        // A music app may ignore the key, or none may be open: say what really happened.
        Handler(Looper.getMainLooper()).postDelayed({ answer(if (audio.isMusicActive == sound) said else if (sound) "Es spielt nichts. Öffne zuerst deine Musik-App." else "Es spielt noch. Bitte halte es in der App selbst an.") }, 1500)
    }

    /** A search page or news feed for frontend/src/lib/skills.ts. Only these two addresses, and no redirects: a web page can't send Ultron anywhere. */
    @Command
    fun lookup(invoke: Invoke) {
        val a = invoke.parseArgs(LookupArgs::class.java)
        val base = LOOKUPS[a.kind] ?: return invoke.reject("Diese Suche kenne ich nicht.")
        val where = if (a.kind == "news") "&hl=de&gl=DE&ceid=DE:de" else "&kl=de-de"
        val url = if (a.kind == "news" && a.query.isBlank()) "https://news.google.com/rss?${where.drop(1)}" else base + Uri.encode(a.query.take(200)) + where
        work.execute {
            var c: HttpURLConnection? = null
            try {
                c = URL(url).openConnection() as HttpURLConnection
                c.instanceFollowRedirects = false
                c.connectTimeout = 6_000
                c.readTimeout = 8_000
                c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36")
                if (c.responseCode != 200) throw IOException("HTTP ${c.responseCode}")
                val page = c.inputStream.reader().use { r ->
                    val out = StringBuilder()
                    val part = CharArray(8192)
                    while (out.length < 400_000) { val n = r.read(part); if (n < 0) break; out.append(part, 0, n) }
                    out.toString()
                }
                invoke.resolve(JSObject().apply { put("page", page) })
            } catch (e: Exception) {
                invoke.reject("Die Suche ging nicht: ${e.message}")
            } finally {
                c?.disconnect()
            }
        }
    }

    /** What Ultron says, or null when this phone can't: the sentence then goes to the AI. */
    private fun act(a: CommandArgs): String? = when (a.action) {
        "open" -> open(a.text)
        "settings" -> PAGES[a.text]?.let { go(Intent(it)); "Ich öffne die Einstellungen." }
        "alarm" -> if (a.hour !in 0..23 || a.minute !in 0..59) null else {
            go(Intent(AlarmClock.ACTION_SET_ALARM).putExtra(AlarmClock.EXTRA_HOUR, a.hour).putExtra(AlarmClock.EXTRA_MINUTES, a.minute)
                .putExtra(AlarmClock.EXTRA_MESSAGE, a.text.take(60)).putExtra(AlarmClock.EXTRA_SKIP_UI, true))
            "Wecker gestellt für ${clock(a.hour, a.minute)}."
        }
        "timer" -> if (a.number !in 1..86400) null else {
            countdown(a.number, "")?.let { "Deine Uhr-App nimmt von mir keinen Timer an. Ich habe stattdessen einen Wecker für $it gestellt." } ?: "Timer läuft: ${span(a.number)}."
        }
        "remindat" -> if (a.hour !in 0..23 || a.minute !in 0..59 || a.text.isBlank()) null else {
            go(Intent(AlarmClock.ACTION_SET_ALARM).putExtra(AlarmClock.EXTRA_HOUR, a.hour).putExtra(AlarmClock.EXTRA_MINUTES, a.minute)
                .putExtra(AlarmClock.EXTRA_MESSAGE, a.text.take(100)).putExtra(AlarmClock.EXTRA_SKIP_UI, true))
            "Ich erinnere dich um ${clock(a.hour, a.minute)}: ${a.text}. Das steht in deiner Uhr-App."
        }
        "remindin" -> if (a.number !in 1..86400 || a.text.isBlank()) null else {
            val at = countdown(a.number, a.text.take(100))
            "Ich erinnere dich ${if (at == null) "in ${span(a.number)}" else "um $at"}: ${a.text}. Das steht in deiner Uhr-App."
        }
        "pause" -> if (!audio.isMusicActive) SILENT else { key(KeyEvent.KEYCODE_MEDIA_PAUSE); "Pausiert." }
        "play" -> { key(KeyEvent.KEYCODE_MEDIA_PLAY); "Es spielt." }
        "next" -> { key(KeyEvent.KEYCODE_MEDIA_NEXT); "Das nächste." }
        "previous" -> { key(KeyEvent.KEYCODE_MEDIA_PREVIOUS); "Das vorherige." }
        "louder" -> { audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI); "Lauter." }
        "quieter" -> { audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI); "Leiser." }
        "volume" -> if (a.number !in 0..100) null else volume(a.number)
        "torch" -> torch(a.number == 1)
        "battery" -> battery()
        // The dialer opens with the number: you press call.
        "call" -> if (!Regex("""\+?\d{3,15}""").matches(a.text)) null else { go(Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", a.text, null))); "Tippe auf Anrufen, wenn du bereit bist." }
        "playthis" -> play(a.text.take(100))
        else -> null
    }

    /** Starts a timer. Samsung's clock takes none from other apps: then it sets an alarm, and gives its time. */
    private fun countdown(seconds: Int, label: String): String? {
        try {
            go(Intent(AlarmClock.ACTION_SET_TIMER).putExtra(AlarmClock.EXTRA_LENGTH, seconds).putExtra(AlarmClock.EXTRA_MESSAGE, label.ifEmpty { null }).putExtra(AlarmClock.EXTRA_SKIP_UI, true))
            return null
        } catch (e: ActivityNotFoundException) {
            val (hour, minute) = alarmFor(Calendar.getInstance(), seconds) ?: throw e
            go(Intent(AlarmClock.ACTION_SET_ALARM).putExtra(AlarmClock.EXTRA_HOUR, hour).putExtra(AlarmClock.EXTRA_MINUTES, minute)
                .putExtra(AlarmClock.EXTRA_MESSAGE, label.ifEmpty { null }).putExtra(AlarmClock.EXTRA_SKIP_UI, true))
            return clock(hour, minute)
        }
    }

    private fun go(intent: Intent) = activity.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))

    /** Only an app that is called that (PilotRules.appNamed): "open the door" is not for us. */
    private fun open(name: String): String? {
        val pm = activity.packageManager
        val apps = pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)
            .map { it.loadLabel(pm).toString() to it.activityInfo.packageName }
        val label = PilotRules.appNamed(name, apps.map { it.first }) ?: return null
        val id = apps.first { it.first == label }.second
        go(pm.getLaunchIntentForPackage(id) ?: return null)
        return "Ich öffne $label."
    }

    private fun key(code: Int) {
        audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, code))
        audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, code))
    }

    private fun volume(percent: Int): String {
        val most = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        audio.setStreamVolume(AudioManager.STREAM_MUSIC, (percent * most / 100.0).roundToInt().coerceAtLeast(if (percent > 0) 1 else 0), AudioManager.FLAG_SHOW_UI)
        return if (percent == 0) "Der Ton ist aus." else "Lautstärke $percent Prozent."
    }

    private fun torch(on: Boolean): String {
        val cameras = activity.getSystemService(Context.CAMERA_SERVICE) as CameraManager
        val none = "Dieses Tablet hat keine Taschenlampe."
        return try {
            val id = cameras.cameraIdList.firstOrNull { cameras.getCameraCharacteristics(it).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true } ?: return none
            cameras.setTorchMode(id, on)
            if (on) "Taschenlampe an." else "Taschenlampe aus."
        } catch (_: Exception) {
            "Die Kamera ist belegt. Ich kann die Taschenlampe gerade nicht schalten."
        }
    }

    private fun battery(): String {
        val b = activity.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        return "Dein Akku ist bei ${b.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)} Prozent${if (b.isCharging) " und lädt" else ""}."
    }

    /** Your music app plays it; without one that takes a search, YouTube shows it. */
    private fun play(what: String): String? {
        if (what.isBlank()) return null
        val ask = Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH).putExtra(SearchManager.QUERY, what).putExtra(MediaStore.EXTRA_MEDIA_FOCUS, "vnd.android.cursor.item/*")
        return try {
            // With several music apps and no favourite, Android asks which one.
            val asks = activity.packageManager.resolveActivity(ask, PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName == "android"
            go(ask)
            if (asks) "Wähle die App, die $what spielen soll." else "Ich spiele $what."
        } catch (_: ActivityNotFoundException) {
            go(Intent(Intent.ACTION_VIEW, Uri.parse("https://www.youtube.com/results?search_query=${Uri.encode(what)}")))
            "Hier ist $what auf YouTube."
        }
    }

    companion object {
        private val LOOKUPS = mapOf("web" to "https://html.duckduckgo.com/html/?q=", "news" to "https://news.google.com/rss/search?q=")
        private const val SILENT = "Es spielt gerade nichts."
        private val PAGES = mapOf(
            "main" to Settings.ACTION_SETTINGS, "wifi" to Settings.ACTION_WIFI_SETTINGS, "bluetooth" to Settings.ACTION_BLUETOOTH_SETTINGS,
            "display" to Settings.ACTION_DISPLAY_SETTINGS, "sound" to Settings.ACTION_SOUND_SETTINGS, "battery" to Intent.ACTION_POWER_USAGE_SUMMARY,
            "storage" to Settings.ACTION_INTERNAL_STORAGE_SETTINGS, "apps" to Settings.ACTION_APPLICATION_SETTINGS,
            "location" to Settings.ACTION_LOCATION_SOURCE_SETTINGS, "notifications" to "android.settings.ALL_APPS_NOTIFICATION_SETTINGS",
        )

        fun clock(h: Int, m: Int) = "$h:${m.toString().padStart(2, '0')} Uhr"

        fun span(s: Int): String = listOf(s / 3600 to "Stunde", s / 60 % 60 to "Minute", s % 60 to "Sekunde")
            .filter { it.first > 0 }.joinToString(" ") { "${it.first} ${it.second}${if (it.first == 1) "" else "n"}" }
    }
}

private val CLOCK = setOf("alarm", "timer", "remindat", "remindin")

/** The alarm that stands in for a timer: whole minutes, never early. Null when an alarm can't: under a minute, or a day away. */
internal fun alarmFor(now: Calendar, seconds: Int): Pair<Int, Int>? {
    if (seconds !in 60..86_000) return null
    val at = (now.clone() as Calendar).apply { add(Calendar.SECOND, seconds + 59) }
    return at.get(Calendar.HOUR_OF_DAY) to at.get(Calendar.MINUTE)
}
