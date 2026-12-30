package com.ultron.phone

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.util.UUID

@InvokeArg
class RemindArgs {
    var id: String = ""
    var text: String = ""
    var app: String = "" // its name, as you said it
    var place: String = "" // one you saved
    var leave: Boolean = false
    var always: Boolean = false
    var hour: Int = 0
    var minute: Int = 0
    var title: String = ""
    var alerts: List<AlertArgs> = emptyList()
    var times: List<Long> = emptyList()
    var apps: List<String> = emptyList()
    var tasks: List<String> = emptyList()
    var open: Int = 0
}

@InvokeArg
class AlertArgs {
    var id: String = ""
    var at: Long = 0
    var title: String = ""
    var text: String = ""
    var page: String = ""
}

/** Reminders for an app, a place or a time (frontend/src/lib/extras/remind.ts, schedule.ts). The work is in Remind.kt. */
@TauriPlugin(
    permissions = [
        Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notes"),
        Permission(strings = [Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION], alias = "place"),
    ]
)
class RemindPlugin(private val activity: Activity) : Plugin(activity) {
    private val main = Handler(Looper.getMainLooper())

    private fun rough() = ContextCompat.checkSelfPermission(activity, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
    private fun now() = JSObject().apply {
        put("notes", Remind.mayNotify(activity))
        put("place", if (Remind.exact(activity)) "ready" else if (rough()) "rough" else "ask")
        put("pilot", PilotService.on != null) // sees which app you open
        put("live", LiveService.on != null) // sees where you are
    }

    @Command
    fun state(invoke: Invoke) = invoke.resolve(now())

    /** Android's question: for notifications, or with place = "1" for where you are. */
    @Command
    fun allow(invoke: Invoke) {
        val place = invoke.parseArgs(RemindArgs::class.java).place.isNotEmpty()
        when {
            place && !Remind.exact(activity) -> requestPermissionForAlias("place", invoke, "allowed")
            !place && !Remind.mayNotify(activity) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU -> requestPermissionForAlias("notes", invoke, "allowed")
            else -> invoke.resolve(now())
        }
    }

    @PermissionCallback
    private fun allowed(invoke: Invoke) {
        LiveService.on?.places()
        invoke.resolve(now())
    }

    @Command
    fun list(invoke: Invoke) {
        if (Live.locked(activity)) return invoke.resolve(JSObject().put("rules", JSArray()).put("places", JSArray()))
        val rules = JSArray()
        for (r in Remind.rules(activity)) rules.put(JSObject().put("id", r.id).put("text", r.text).put("name", r.name).put("place", r.place).put("leave", r.leave).put("always", r.always))
        val places = JSArray()
        for (p in Remind.places(activity)) places.put(p.name)
        invoke.resolve(JSObject().put("rules", rules).put("places", places))
    }

    /** state: done with the app's own name, or noapp, noplace, failed. */
    @Command
    fun put(invoke: Invoke) {
        val a = invoke.parseArgs(RemindArgs::class.java)
        val text = a.text.trim().take(200)
        if (text.isEmpty() || a.app.isBlank() == a.place.isBlank()) return answer(invoke, "failed")
        val (pkg, name) = if (a.place.isNotBlank()) "" to (Remind.places(activity).firstOrNull { it.name.equals(a.place.trim(), true) }?.name ?: return answer(invoke, "noplace"))
        else {
            val apps = activity.packageManager.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)
                .map { it.loadLabel(activity.packageManager).toString() to it.activityInfo.packageName }.filter { it.second != activity.packageName }
            val label = PilotRules.appNamed(a.app, apps.map { it.first }) ?: return answer(invoke, "noapp")
            apps.first { it.first == label }.let { it.second to it.first }
        }
        Remind.add(activity, Remind.Rule(UUID.randomUUID().toString(), text, pkg, name, pkg.isEmpty(), a.leave, a.always, null, 0))
        main.post { Remind.changed(); LiveService.on?.places() }
        invoke.resolve(JSObject().put("state", "done").put("name", name))
    }

    /** One reminder by its id, or a place with all its reminders. */
    @Command
    fun remove(invoke: Invoke) {
        val a = invoke.parseArgs(RemindArgs::class.java)
        if (a.place.isNotEmpty()) Remind.forget(activity, a.place) else Remind.drop(activity, a.id)
        main.post { Remind.changed(); LiveService.on?.places() }
        invoke.resolve()
    }

    /** Waits, often for hours: a reminder is due, or you tapped the notification of the day. */
    @Command
    fun next(invoke: Invoke) = activity.runOnUiThread { Remind.wait(invoke) }

    /** Saves where you are now under a name. state: done, ask, off (location is switched off), nowhere. */
    @SuppressLint("MissingPermission")
    @Command
    fun here(invoke: Invoke) {
        val name = invoke.parseArgs(RemindArgs::class.java).place.trim().take(40)
        if (name.isEmpty()) return answer(invoke, "failed")
        if (!Remind.exact(activity)) return answer(invoke, "ask")
        val m = activity.getSystemService(LocationManager::class.java)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return answer(invoke, "old")
        if (!m.isLocationEnabled) return answer(invoke, "off")
        // The first exact answer of any of them; after 25 seconds the best there was.
        val stop = CancellationSignal()
        val got = ArrayList<Location>()
        var open = 0
        var done = false
        fun end() {
            if (done) return
            done = true
            main.removeCallbacksAndMessages(stop)
            stop.cancel()
            val best = got.filter { !it.hasAccuracy() || it.accuracy <= RemindRules.ROUGH }.minByOrNull { it.accuracy } ?: return answer(invoke, "nowhere")
            Remind.keep(activity, Remind.Place(name, best.latitude, best.longitude))
            Remind.changed()
            LiveService.on?.places()
            invoke.resolve(JSObject().put("state", "done").put("name", name))
        }
        val from = LiveService.providers(m) + LocationManager.GPS_PROVIDER
        for (p in from.distinct().filter { m.isProviderEnabled(it) }) {
            open++
            m.getCurrentLocation(p, stop, ContextCompat.getMainExecutor(activity)) { l ->
                open--
                if (l != null) got.add(l)
                if (open == 0 || (l != null && l.hasAccuracy() && l.accuracy <= 60)) end()
            }
        }
        if (open == 0) return end()
        main.postAtTime({ end() }, stop, android.os.SystemClock.uptimeMillis() + 25_000)
    }

    /** Every day at that time. Asks for notifications first; state: done or ask (you said no). */
    @Command
    fun schedule(invoke: Invoke) {
        if (!Remind.mayNotify(activity) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) requestPermissionForAlias("notes", invoke, "scheduled") else scheduled(invoke)
    }

    @PermissionCallback
    private fun scheduled(invoke: Invoke) {
        val a = invoke.parseArgs(RemindArgs::class.java)
        if (!Remind.mayNotify(activity)) return answer(invoke, "ask")
        if (a.id.isEmpty() || a.hour !in 0..23 || a.minute !in 0..59) return answer(invoke, "failed")
        Remind.schedule(activity, Remind.Daily(a.id, a.hour, a.minute, a.title, a.text))
        answer(invoke, "done")
    }

    /** When you want to learn, and the apps that would keep you from it. Empty: it is over. */
    @Command
    fun focus(invoke: Invoke) {
        val a = invoke.parseArgs(RemindArgs::class.java)
        main.post { Remind.focus(activity, a.times.take(50), a.apps.take(50)) }
        invoke.resolve(now())
    }

    /** All notifications to come: the list from before goes. And what is open, for the widget. */
    @Command
    fun plan(invoke: Invoke) {
        val a = invoke.parseArgs(RemindArgs::class.java)
        Remind.plan(activity, a.alerts.filter { it.id.isNotEmpty() && it.at > 0 && it.title.isNotBlank() }.take(200)
            .map { Remind.Alert(it.id, it.at, it.title.take(120), it.text.take(400), it.page) })
        DayWidget.tasks(activity, a.tasks.take(8).map { it.take(120) }, a.open)
        invoke.resolve(now())
    }

    @Command
    fun unschedule(invoke: Invoke) {
        Remind.unschedule(activity, invoke.parseArgs(RemindArgs::class.java).id)
        invoke.resolve()
    }

    private fun answer(invoke: Invoke, state: String) = invoke.resolve(JSObject().put("state", state))
}
