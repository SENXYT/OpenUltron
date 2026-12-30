package com.ultron.phone

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.view.WindowManager
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@InvokeArg
class DockArgs {
    var on: Boolean = false
    var dark: Boolean = false // as dim as the screen gets
}

object DockRules {
    /** Of BatteryManager.EXTRA_STATUS and EXTRA_PLUGGED: a full battery on the cable counts too. */
    fun charging(status: Int, plugged: Int) = plugged != 0 || status == BatteryManager.BATTERY_STATUS_CHARGING

    fun percent(level: Int, scale: Int) = if (level < 0 || scale <= 0) -1 else level * 100 / scale
}

/** The charger, and the screen while the clock is on it (frontend/src/lib/extras/dock.ts). */
@TauriPlugin
class DockPlugin(private val activity: Activity) : Plugin(activity) {
    private var waiting: Invoke? = null
    private var cable: BroadcastReceiver? = null

    private fun now(): JSObject {
        val b = activity.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        return JSObject().apply {
            put("charging", b != null && DockRules.charging(b.getIntExtra(BatteryManager.EXTRA_STATUS, -1), b.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0)))
            put("percent", if (b == null) -1 else DockRules.percent(b.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), b.getIntExtra(BatteryManager.EXTRA_SCALE, -1)))
        }
    }

    @Command
    fun power(invoke: Invoke) = invoke.resolve(now())

    /** Waits, often for hours, until the cable goes in or out. A newer call takes over. */
    @Command
    fun next(invoke: Invoke) = activity.runOnUiThread {
        waiting?.resolve(JSObject().apply { put("gone", true) })
        waiting = invoke
        if (cable != null) return@runOnUiThread
        cable = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                waiting?.resolve(JSObject().apply { put("charging", intent.action == Intent.ACTION_POWER_CONNECTED) })
                waiting = null
            }
        }.also {
            activity.registerReceiver(it, IntentFilter().apply { addAction(Intent.ACTION_POWER_CONNECTED); addAction(Intent.ACTION_POWER_DISCONNECTED) })
        }
    }

    /** The clock is on the screen: it stays on, without Android's bars. */
    @Command
    fun bright(invoke: Invoke) {
        val args = invoke.parseArgs(DockArgs::class.java)
        activity.runOnUiThread {
            (activity as? MainActivity)?.dock(args.on)
            val window = activity.window
            window.attributes = window.attributes.apply {
                screenBrightness = if (args.on && args.dark) 0.01f else WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
            }
            WindowCompat.getInsetsController(window, window.decorView).run {
                systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                if (args.on) hide(WindowInsetsCompat.Type.systemBars()) else show(WindowInsetsCompat.Type.systemBars())
            }
            invoke.resolve()
        }
    }

    override fun onDestroy() {
        cable?.let { runCatching { activity.unregisterReceiver(it) } }
        cable = null
    }
}
