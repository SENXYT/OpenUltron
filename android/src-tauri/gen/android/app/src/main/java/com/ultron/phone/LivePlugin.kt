package com.ultron.phone

import android.Manifest
import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.content.edit
import app.tauri.PermissionState
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.util.concurrent.Executors

@InvokeArg
class LiveArgs { // what is left out stays as it is
    var orb: Boolean? = null
    var word: Boolean? = null
    var look: String? = null
    var step: String? = null // what it is doing, '' when it is done
}

@InvokeArg
class AwakeArgs {
    var on: Boolean = false
}

/** Tells the Rust side (src/lib.rs) whether the app may end with its window. */
object LiveNative {
    external fun keep(on: Boolean)
}

/** Between the page (LivePlugin) and the service (LiveService): either can be there without the other. Main thread only. */
object Live {
    private val mail = Mail()
    private var waiting: Invoke? = null
    var starting: ((String?) -> Unit)? = null // the start call: null once it runs, or what went wrong
    var awake = false // the page wants the screen to stay on

    /** True when the page was waiting for it. Else it gets it if it asks within 10 seconds. */
    fun post(by: String): Boolean {
        val page = waiting
        waiting = null
        if (page == null) mail.put(by, SystemClock.elapsedRealtime()) else page.resolve(JSObject().apply { put("by", by) })
        return page != null
    }

    fun wait(page: Invoke) {
        waiting?.resolve(JSObject().apply { put("by", "replaced") })
        waiting = null
        val by = mail.take(SystemClock.elapsedRealtime()) ?: if (LiveService.on == null) "stop" else null
        if (by == null) waiting = page else page.resolve(JSObject().apply { put("by", by) })
    }

    fun missed() = mail.missed(SystemClock.elapsedRealtime())
    fun pageGone() {
        waiting = null
        LiveService.on?.ready() // it can't say so itself any more
    }
    fun fresh() = mail.forget()

    // Your choices, kept until you change them. wanted: you switched Ultron on, and not off since.
    private fun kept(c: Context) = c.getSharedPreferences("live", Context.MODE_PRIVATE)
    fun wanted(c: Context) = kept(c).getBoolean("wanted", false)
    fun orb(c: Context) = kept(c).getBoolean("orb", true)
    fun word(c: Context) = kept(c).getBoolean("word", true)
    fun want(c: Context, on: Boolean) = kept(c).edit { putBoolean("wanted", on) }
    fun choose(c: Context, orb: Boolean?, word: Boolean?) = kept(c).edit {
        orb?.let { putBoolean("orb", it) }
        word?.let { putBoolean("word", it) }
    }
    fun dock(c: Context) = kept(c).run { Dock(getBoolean("right", true), getFloat("down", 0.4f)) }
    fun dock(c: Context, d: Dock) = kept(c).edit { putBoolean("right", d.right); putFloat("down", d.down) }

    fun locked(c: Context) = c.getSystemService(KeyguardManager::class.java)?.isKeyguardLocked == true
    fun mic(c: Context) = ContextCompat.checkSelfPermission(c, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    /** The app, as if you tapped its icon. */
    fun app(c: Context): Intent = Intent(c, MainActivity::class.java).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
}

/**
 * "Ultron läuft im Hintergrund", for frontend/src/lib/live.ts. LiveService holds the microphone, hears its name
 * and shows the orb; the page does the rest and says when it is done (ready). Commands run on the main thread.
 */
@TauriPlugin(
    permissions = [
        Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "microphone"),
        Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notes"),
    ]
)
class LivePlugin(private val activity: Activity) : Plugin(activity) {
    private val main = Handler(Looper.getMainLooper())

    /** on: it runs. wanted, orb, wordOn: what you chose. word: the wake word works on this tablet. The rest: what Android allows. */
    @Command
    fun state(invoke: Invoke) {
        work.execute { // loading the models takes a moment, the first time
            val word = WakeWord.works(activity.applicationContext)
            main.post {
                invoke.resolve(JSObject().apply {
                    put("on", LiveService.on != null)
                    put("wanted", Live.wanted(activity))
                    put("mic", Live.mic(activity))
                    put("notes", NotificationManagerCompat.from(activity).areNotificationsEnabled())
                    put("overlay", Settings.canDrawOverlays(activity))
                    put("word", word && LiveService.on?.broken != true)
                    put("locked", Live.locked(activity))
                    put("shown", MainActivity.current?.shown == true)
                    put("orb", Live.orb(activity))
                    put("wordOn", Live.word(activity))
                })
            }
        }
    }

    @Command
    fun start(invoke: Invoke) {
        val ask = ArrayList<String>()
        if (!Live.mic(activity)) ask.add("microphone")
        // Asked once. Without it Ultron runs too, you only don't see the notification.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && getPermissionState("notes") == PermissionState.PROMPT) ask.add("notes")
        if (ask.isEmpty()) begin(invoke) else requestPermissionForAliases(ask.toTypedArray(), invoke, "answered")
    }

    @PermissionCallback
    private fun answered(invoke: Invoke) = begin(invoke)

    private fun begin(invoke: Invoke) {
        if (!Live.mic(activity)) return invoke.reject("Ich darf das Mikrofon nicht benutzen. Erlaube es in den Android-Einstellungen.")
        val args = invoke.parseArgs(LiveArgs::class.java)
        Live.choose(activity, args.orb, args.word)
        LiveService.on?.let {
            Live.want(activity, true)
            it.refresh()
            return state(invoke)
        }
        // Android lets a service use the microphone only when it was started from an app you can see.
        if (MainActivity.current?.shown != true) return invoke.reject("Öffne zuerst Ultron, dann kann ich ihn einschalten.")
        if (Live.starting != null) return invoke.reject("Ultron startet gerade schon.")
        val late = Runnable { Live.starting?.invoke("Ultron ist nicht gestartet. Versuch es noch einmal.") }
        Live.starting = { problem ->
            Live.starting = null
            main.removeCallbacks(late)
            if (problem == null) state(invoke) else invoke.reject(problem)
        }
        main.postDelayed(late, 8_000)
        try {
            // Not startForegroundService: the app is visible, and that one crashes the app when Android then says no.
            if (activity.startService(Intent(activity, LiveService::class.java)) == null) Live.starting?.invoke("Ultron ist nicht gestartet. Versuch es noch einmal.")
        } catch (_: Exception) {
            Live.starting?.invoke("Android lässt Ultron gerade nicht starten. Öffne Ultron und versuch es noch einmal.")
        }
    }

    @Command
    fun stop(invoke: Invoke) {
        Live.want(activity, false)
        LiveService.on?.end()
        invoke.resolve()
    }

    @Command
    fun set(invoke: Invoke) {
        val args = invoke.parseArgs(LiveArgs::class.java)
        Live.choose(activity, args.orb, args.word)
        LiveService.on?.set(args.look, args.step)
        invoke.resolve()
    }

    @Command
    fun awake(invoke: Invoke) {
        Live.awake = invoke.parseArgs(AwakeArgs::class.java).on
        LiveService.on?.refresh()
        invoke.resolve()
    }

    /** Waits, often for hours. by: word, orb, stop, or replaced by a newer call. */
    @Command
    fun woken(invoke: Invoke) = Live.wait(invoke)

    @Command
    fun ready(invoke: Invoke) {
        LiveService.on?.ready()
        invoke.resolve()
    }

    /** Resolves once the microphone is really free. */
    @Command
    fun busy(invoke: Invoke) = LiveService.on?.busy { invoke.resolve() } ?: invoke.resolve()

    /** Android's own page: only you can allow it there. */
    @Command
    fun allowOrb(invoke: Invoke) {
        val all = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION)
        try {
            activity.startActivity(Intent(all).setData(Uri.parse("package:${activity.packageName}")))
        } catch (_: Exception) {
            activity.startActivity(all)
        }
        invoke.resolve()
    }

    @Command
    fun front(invoke: Invoke) {
        LiveService.on?.openApp() ?: activity.startActivity(Live.app(activity))
        invoke.resolve()
    }

    override fun onDestroy(activity: AppCompatActivity) {
        if (activity === this.activity) Live.pageGone()
        super.onDestroy(activity)
    }

    private companion object {
        val work = Executors.newSingleThreadExecutor() // loads the models once, for the state
    }
}
