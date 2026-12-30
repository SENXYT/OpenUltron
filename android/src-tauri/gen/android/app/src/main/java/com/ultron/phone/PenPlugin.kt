package com.ultron.phone

import android.annotation.SuppressLint
import android.app.Activity
import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@InvokeArg
class PenArgs {
    var own: Boolean = false
    var text: String = ""
}

/** What you circled, on its way from PenCircle to the page. Main thread only. */
object Pen {
    var page: PenPlugin? = null
    private var waiting: Invoke? = null
    private var kept: JSObject? = null

    /** False: nobody waits for it yet, it is kept. */
    fun post(got: JSObject): Boolean {
        val to = waiting
        waiting = null
        kept = if (to == null) got else null
        to?.resolve(got)
        return to != null
    }

    fun wait(invoke: Invoke) {
        waiting?.resolve(JSObject().apply { put("what", "replaced") })
        val got = kept
        kept = null
        waiting = if (got == null) invoke else null
        if (got != null) invoke.resolve(got)
    }

    /** It is still here: nobody will ask any more. */
    fun missed(got: JSObject): Boolean = (kept === got).also { if (it) kept = null }

    fun gone() { waiting = null; page = null }
}

/** The pen circle (PenCircle.kt), for frontend/src/lib/extras/circle.ts. Commands run on the main thread. */
@TauriPlugin
class PenPlugin(private val activity: Activity) : Plugin(activity) {
    private val main = Handler(Looper.getMainLooper())
    private var web: WebView? = null

    override fun load(webView: WebView) {
        web = webView
        main.post { Pen.page = this }
    }

    /** Freezes the screen for you to draw on. said: empty, or what stands in the way. */
    @Command
    fun circle(invoke: Invoke) {
        val own = invoke.parseArgs(PenArgs::class.java).own
        val service = PilotService.on
        fun answer(state: String) = invoke.resolve(JSObject().apply { put("ok", state == PenRules.SHOWN); put("said", PenRules.said(state)) })
        if (service == null) answer(if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) "old" else "off") else service.pen.start(own, false, ::answer)
    }

    /** Waits, often for hours. what: explain, translate, solve, copy, ask, or replaced by a newer call. */
    @Command
    fun next(invoke: Invoke) { main.post { Pen.wait(invoke) } }

    /** The answer, to read over whatever app you are in. */
    @Command
    fun show(invoke: Invoke) {
        PilotService.on?.pen?.show(invoke.parseArgs(PenArgs::class.java).text)
        main.post { rouse() }
        invoke.resolve()
    }

    /** Ultron asks you something: once it is said, it listens. */
    @Command
    fun listen(invoke: Invoke) {
        main.post { LiveService.on?.listenNext() }
        invoke.resolve()
    }

    @Command
    fun halt(invoke: Invoke) {
        PilotService.on?.pen?.close()
        invoke.resolve()
    }

    /**
     * Another app is in front, and the page has to ask an AI and speak. With "Ultron läuft" the service keeps it awake
     * (LiveService.think). Without it Android has paused the page: it runs again for as long as an answer takes.
     */
    fun rouse() {
        if (LiveService.on != null || MainActivity.current?.shown == true) return
        web?.onResume()
        MainActivity.current?.work(true)
        main.removeCallbacks(rest)
        main.postDelayed(rest, LiveRules.PATIENCE * 2)
    }

    private val rest = Runnable {
        if (LiveService.on != null || MainActivity.current?.shown == true) return@Runnable
        MainActivity.current?.work(false)
        web?.onPause()
    }

    override fun onDestroy(activity: AppCompatActivity) {
        if (activity === this.activity) {
            main.removeCallbacksAndMessages(null)
            web = null
            if (Pen.page === this) Pen.gone()
        }
        super.onDestroy(activity)
    }
}

/** "Stift-Kreis" in the quick settings: closes them, then freezes the screen. */
class PenTile : TileService() {
    override fun onStartListening() {
        qsTile?.apply { state = Tile.STATE_INACTIVE; updateTile() } // it does something, it isn't on or off
    }

    override fun onClick() = if (isLocked) unlockAndRun { circle() } else circle()

    @Suppress("DEPRECATION")
    @SuppressLint("StartActivityAndCollapseDeprecated")
    private fun circle() {
        if (PenCircle.begin(this, true)) return
        // Pilot is off: straight to the page where you switch it on.
        val page = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) startActivityAndCollapse(PendingIntent.getActivity(this, 0, page, PendingIntent.FLAG_IMMUTABLE))
        else startActivityAndCollapse(page)
    }
}
