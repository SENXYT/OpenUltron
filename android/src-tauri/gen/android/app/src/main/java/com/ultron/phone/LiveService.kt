package com.ultron.phone

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import java.util.UUID

/**
 * Keeps Ultron running until you switch it off: holds the microphone for the wake word (Ear), shows the orb over
 * other apps (LiveOrb) and keeps the app's process, and with it the page, alive. It tells the page when it is
 * wanted, and then leaves the microphone alone until the page says ready.
 * Android gives it the microphone only because you started it from the open app: it can't restart itself.
 * Everything here runs on the main thread; the sound has its own.
 */
class LiveService : Service() {
    private val main = Handler(Looper.getMainLooper())
    private lateinit var ear: Ear
    private lateinit var orb: LiveOrb
    private var look = "idle"
    private var away = false // the page has the microphone, or may take it any moment
    private var pageAt = 0L // it last said so
    private var taken = false // another app has the microphone
    private var veiled = false // the pen circle takes a picture: without the orb
    private var asked = false // the pen circle has a question for you
    private var note = ""
    var broken = false // the wake word gave up
        private set

    private val screen = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) = refresh()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP) {
            Live.want(this, false)
            if (on === this) end() else stopSelf()
        } else if (on == null) begin()
        return START_NOT_STICKY
    }

    private fun begin() {
        channels()
        note = line()
        val problem = try {
            ServiceCompat.startForeground(this, RUNNING, notification(), if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0)
            null
        } catch (_: SecurityException) {
            "Android gibt mir das Mikrofon nicht. Prüfe die Berechtigungen von Ultron in den Android-Einstellungen."
        } catch (_: IllegalStateException) { // ForegroundServiceStartNotAllowedException, Android 12 and newer
            "Android lässt Ultron nur starten, solange du ihn siehst. Öffne Ultron und versuch es noch einmal."
        }
        if (problem != null) {
            stopSelf()
            Live.starting?.invoke(problem)
            return
        }
        ear = Ear(applicationContext, { event("word") }, { taken = it; refresh() }, { broken = true; refresh() })
        orb = LiveOrb(this, { event("orb") }) { choice ->
            when (choice) {
                LiveOrb.OPEN -> openApp()
                LiveOrb.CIRCLE -> PenCircle.begin(this, false)
                LiveOrb.HIDE -> { Live.choose(this, false, null); refresh() }
                LiveOrb.OFF -> { Live.want(this, false); end() }
            }
        }
        val events = IntentFilter(Intent.ACTION_SCREEN_OFF).apply { addAction(Intent.ACTION_SCREEN_ON); addAction(Intent.ACTION_USER_PRESENT) }
        ContextCompat.registerReceiver(this, screen, events, ContextCompat.RECEIVER_NOT_EXPORTED)
        on = this
        Live.fresh()
        Live.want(this, true)
        keep(true)
        places()
        refresh()
        Live.starting?.invoke(null)
    }

    /** Off: the microphone is let go, the orb is gone, the page knows. */
    fun end() {
        if (on !== this) return
        on = null
        letSleep()
        main.removeCallbacksAndMessages(null)
        unregisterReceiver(screen)
        ear.close()
        orb.hide()
        Live.awake = false
        dropPlaces()
        keep(false)
        manager().cancel(HINT)
        Live.post("stop")
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        end()
        super.onDestroy()
    }

    private fun keep(on: Boolean) {
        try { LiveNative.keep(on) } catch (_: UnsatisfiedLinkError) {}
        MainActivity.current?.liveChanged()
    }

    // ------------------------------------------------- reminders for a place (Remind.kt)
    private val moved = object : LocationListener {
        override fun onLocationChanged(location: Location) = Remind.at(this@LiveService, location)
        override fun onProviderEnabled(provider: String) {}
        override fun onProviderDisabled(provider: String) {}
        @Deprecated("Android before 11 calls it") override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
    }
    private var watching = false

    /** Looks where you are every two minutes, but only while a reminder waits for a place. */
    @SuppressLint("MissingPermission") // wantsPlaces asks
    fun places() {
        if (on !== this) return
        if (!Remind.wantsPlaces(this)) return dropPlaces()
        if (watching) return
        try {
            // Android wants to know that the service uses it. It allows that only while you see the app.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R)
                ServiceCompat.startForeground(this, RUNNING, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE or ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
            val m = getSystemService(LocationManager::class.java)
            val from = providers(m)
            from.forEach { m.requestLocationUpdates(it, 120_000, 0f, moved, mainLooper) }
            watching = from.isNotEmpty()
        } catch (_: SecurityException) {
        } catch (_: IllegalStateException) {}
    }

    private fun dropPlaces() {
        if (!watching) return
        watching = false
        getSystemService(LocationManager::class.java).removeUpdates(moved)
    }

    // ------------------------------------------------------- what the page says
    fun set(look: String?, step: String?) {
        if (look != null) this.look = look
        if (step != null) this.step = step.take(80)
        if (look == "listen") asked = false // it listens already
        if (away) hold()
        refresh()
    }

    /** The page takes the microphone itself; [then] once it is free. */
    fun busy(then: () -> Unit) {
        hold()
        var told = false
        val once = { if (!told) { told = true; then() } }
        ear.rest(once)
        main.postDelayed(once, 1_500) // whatever happens to the microphone: the page never waits for ever
    }

    fun ready() {
        if (asked && MainActivity.current != null && !Live.locked(this)) return event("orb") // it has asked: now you, as if you had tapped the orb
        away = false
        letSleep()
        main.removeCallbacks(patience)
        look = "idle"
        step = ""
        MainActivity.current?.work(false)
        refresh()
    }

    /** Leaves the microphone alone until ready. A page that crashed never says so: then for 90 seconds. */
    private fun hold() {
        away = true
        MainActivity.current?.work(true)
        cpu.acquire(LiveRules.PATIENCE)
        pageAt = SystemClock.elapsedRealtime()
        main.removeCallbacks(patience)
        main.postDelayed(patience, LiveRules.PATIENCE)
    }

    /** The page has just been hidden: while it works for you it stays awake. */
    fun nudge() { if (away) MainActivity.current?.work(true) }

    private val patience = Runnable { asked = false; ready() }

    /** The pen circle, or a reminder: the page gets work, maybe over another app. It says ready itself. */
    fun think() {
        look = "think"
        hold()
        refresh()
    }

    /** The page is about to ask you something: once it is done, it listens. */
    fun listenNext() { asked = true }

    fun veil(on: Boolean) { veiled = on; refresh() }

    // With the screen off nothing else keeps the processor awake between your question and the answer.
    private val cpu by lazy { getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ultron:answer").apply { setReferenceCounted(false) } }
    private fun letSleep() { if (cpu.isHeld) try { cpu.release() } catch (_: RuntimeException) {} } // it may just have run out

    // --------------------------------------------------- what the page is told
    private fun event(by: String) {
        asked = false
        hold()
        look = "listen" // you see at once that it heard you
        refresh()
        val told = pageAt
        ear.rest { // the page's own recognizer would hear nothing while we record
            if (on !== this || Live.post(by)) return@rest
            if (MainActivity.current == null) openApp()
            main.postDelayed({
                if (Live.missed()) { // nobody there, or the page is stuck
                    if (MainActivity.current?.shown != true) hint()
                    if (pageAt == told) ready()
                }
            }, LiveRules.KEEP + 100)
        }
    }

    /** You tapped "Tippe hier, um mit Ultron zu sprechen": the app that opens now gets it as a tap on the orb. */
    fun knocked(intent: Intent?) {
        val with = intent?.getStringExtra(KNOCK) ?: return
        if (with != knock) return // not from us, or used before
        knock = null
        event("orb")
    }

    /** Brings the app to the front. Android allows that from the background only with "Über anderen Apps einblenden". */
    fun openApp() {
        if (!Live.locked(this)) try { startActivity(Live.app(this)) } catch (_: Exception) {}
        main.postDelayed({ if (MainActivity.current?.shown != true) hint() }, 2_000)
    }

    // ------------------------------------------------------------ what you see
    /** Puts everything in order: microphone, orb, notification, screen. */
    fun refresh() {
        if (on !== this) return
        val word = Live.word(this)
        if (word && !away && !broken) ear.listen() else ear.rest()
        if (!word) taken = false
        val locked = Live.locked(this)
        val bright = getSystemService(PowerManager::class.java).isInteractive
        MainActivity.current?.stayOn(Live.awake && !locked)
        if (Live.orb(this) && !veiled && !locked && bright && MainActivity.current?.shown != true && Settings.canDrawOverlays(this)) orb.show(look, Live.awake) else orb.hide()
        if (MainActivity.current?.shown == true) manager().cancel(HINT)
        val line = line()
        if (line != note) {
            note = line
            manager().notify(RUNNING, notification())
        }
    }

    private var step = ""
    private fun line() = if (look == "think" && step.isNotEmpty()) step else LiveRules.note(Live.word(this), taken, broken)

    private fun manager() = getSystemService(NotificationManager::class.java)

    private fun channels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        manager().createNotificationChannel(NotificationChannel(QUIET, "Ultron läuft", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
        manager().createNotificationChannel(NotificationChannel(LOUD, "Ultron hat dich gehört", NotificationManager.IMPORTANCE_HIGH))
    }

    private fun base(channel: String) = NotificationCompat.Builder(this, channel)
        .setSmallIcon(R.drawable.ic_live)
        .setColor(Color.parseColor("#FF2A1F"))
        .setContentTitle(if (channel == QUIET) "Ultron läuft" else "Ultron hat dich gehört")

    private fun notification(): Notification {
        val stop = PendingIntent.getService(this, 1, Intent(this, LiveService::class.java).setAction(STOP), PendingIntent.FLAG_IMMUTABLE)
        return base(QUIET)
            .setContentText(note)
            .setContentIntent(PendingIntent.getActivity(this, 2, Live.app(this), PendingIntent.FLAG_IMMUTABLE))
            .addAction(0, "Stopp", stop)
            .setOngoing(true)
            .setSilent(true)
            .setShowWhen(false)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build()
    }

    /** Android didn't let us open the app: you can. */
    private fun hint() {
        val key = UUID.randomUUID().toString()
        knock = key
        val open = PendingIntent.getActivity(this, 3, Live.app(this).putExtra(KNOCK, key), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        manager().notify(HINT, base(LOUD)
            .setContentText("Tippe hier, um mit Ultron zu sprechen.")
            .setContentIntent(open)
            .setAutoCancel(true)
            .setTimeoutAfter(60_000)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .build())
    }

    private var knock: String? = null

    companion object {
        private const val STOP = "stop"
        private const val KNOCK = "knock"
        private const val RUNNING = 1
        private const val HINT = 2
        private const val QUIET = "live"
        private const val LOUD = "heard"
        /** Where a position comes from: the tablet's own mix of all, else Wi-Fi. GPS only if there is nothing else, it costs battery. */
        fun providers(m: LocationManager): List<String> = m.allProviders.let { all ->
            when {
                "fused" in all -> listOf("fused")
                LocationManager.NETWORK_PROVIDER in all -> listOf(LocationManager.NETWORK_PROVIDER)
                else -> listOf(LocationManager.GPS_PROVIDER).filter { it in all }
            }
        }

        var on: LiveService? = null // main thread only
            private set
    }
}
