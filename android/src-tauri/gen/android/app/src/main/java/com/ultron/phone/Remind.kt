package com.ultron.phone

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.location.Location
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.content.edit
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import java.util.Calendar
import java.util.TimeZone
import java.util.UUID
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt
import org.json.JSONArray
import org.json.JSONObject

/** What decides about reminders, without Android: tested in RemindRulesTest. */
object RemindRules {
    const val NEAR = 150f // metres: you are there
    const val AWAY = 250f // and away again. Between the two nothing changes, or one wobbly position fires twice
    const val ROUGH = 200f // a position less exact than this says nothing
    const val GAP = 10 * 60_000L // "immer wenn": not again within ten minutes

    fun metres(aLat: Double, aLon: Double, bLat: Double, bLon: Double): Float {
        val r = Math.PI / 180
        val h = sin((bLat - aLat) * r / 2).pow(2) + cos(aLat * r) * cos(bLat * r) * sin((bLon - aLon) * r / 2).pow(2)
        return (2 * 6_371_000 * asin(sqrt(h.coerceIn(0.0, 1.0)))).toFloat()
    }

    /** Are you there now? [was]: before, null when not known yet. */
    fun there(was: Boolean?, metres: Float): Boolean? = when {
        metres <= NEAR -> true
        metres > AWAY -> false
        else -> was
    }

    /** You came ([leave]: went) just now. Not known before: it only counts from the next time on. */
    fun crossed(was: Boolean?, now: Boolean?, leave: Boolean) = was != null && now != null && was != now && now != leave

    fun again(firedAt: Long, now: Long) = firedAt == 0L || now - firedAt >= GAP || now < firedAt

    const val MISSED = 12 * 3_600_000L // the tablet was off when it was due: older than this it is no news

    /** What is due now, and when to ring again: null, nothing is left. [times]: of everything planned. */
    fun due(times: List<Long>, now: Long): Pair<List<Int>, Long?> =
        times.indices.filter { times[it] <= now + 1000 && times[it] > now - MISSED } to times.filter { it > now + 1000 }.minOrNull()

    /** Minutes left of the time you are in; [times]: from, to, from, to … null: in none. */
    fun left(times: List<Long>, now: Long): Long? =
        times.chunked(2).firstOrNull { it.size == 2 && now >= it[0] && now < it[1] }?.let { (it[1] - now + 59_999) / 60_000 }

    /** The next time the clock shows that. */
    fun next(now: Long, hour: Int, minute: Int, zone: TimeZone = TimeZone.getDefault()): Long = Calendar.getInstance(zone).run {
        timeInMillis = now
        set(Calendar.HOUR_OF_DAY, hour); set(Calendar.MINUTE, minute); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
        if (timeInMillis <= now) add(Calendar.DAY_OF_MONTH, 1)
        timeInMillis
    }
}

/**
 * Reminders for when you open an app (PilotService sees that) or come to a place or leave it (LiveService, while Ultron
 * runs), and a notification every day at a time you chose. Kept here, because the page may be gone when one is due.
 * Places and positions never leave the tablet. Main thread only, except [put] and the like.
 */
object Remind {
    class Rule(
        val id: String, val text: String, val app: String, val name: String, // app: its package. name: of the app or the place
        val place: Boolean, val leave: Boolean, val always: Boolean, var there: Boolean?, var firedAt: Long,
    )
    class Place(val name: String, val lat: Double, val lon: Double)
    class Daily(val id: String, val hour: Int, val minute: Int, val title: String, val text: String)

    private const val CHANNEL = "remind"
    private const val ASK = "ultron.ask"
    private const val KEY = "ultron.key"
    const val DAILY = "com.ultron.phone.DAILY"
    const val PLANNED = "com.ultron.phone.PLANNED"

    // ---------------------------------------------------------------- what is kept
    private fun kept(c: Context) = c.getSharedPreferences("remind", Context.MODE_PRIVATE)
    private fun <T> read(c: Context, key: String, one: (JSONObject) -> T): List<T> = try {
        JSONArray(kept(c).getString(key, "[]")).run { (0 until length()).mapNotNull { i -> optJSONObject(i)?.let { runCatching { one(it) }.getOrNull() } } }
    } catch (_: Exception) { emptyList() }
    private fun write(c: Context, key: String, all: List<JSONObject>) = kept(c).edit { putString(key, JSONArray(all).toString()) }

    @Synchronized fun rules(c: Context): List<Rule> = read(c, "rules") {
        Rule(it.getString("id"), it.getString("text"), it.optString("app"), it.optString("name"), it.optBoolean("place"), it.optBoolean("leave"), it.optBoolean("always"),
            if (it.has("there")) it.getBoolean("there") else null, it.optLong("firedAt"))
    }
    @Synchronized private fun save(c: Context, all: List<Rule>) = write(c, "rules", all.map { r ->
        JSONObject().put("id", r.id).put("text", r.text).put("app", r.app).put("name", r.name).put("place", r.place).put("leave", r.leave).put("always", r.always).put("firedAt", r.firedAt)
            .apply { r.there?.let { put("there", it) } }
    })
    @Synchronized fun add(c: Context, r: Rule) = save(c, (rules(c).filter { it.id != r.id } + r).takeLast(100))
    @Synchronized fun drop(c: Context, id: String) = save(c, rules(c).filter { it.id != id })

    @Synchronized fun places(c: Context): List<Place> = read(c, "places") { Place(it.getString("name"), it.getDouble("lat"), it.getDouble("lon")) }
    @Synchronized private fun savePlaces(c: Context, all: List<Place>) = write(c, "places", all.map { JSONObject().put("name", it.name).put("lat", it.lat).put("lon", it.lon) })
    @Synchronized fun keep(c: Context, p: Place) {
        savePlaces(c, places(c).filter { !it.name.equals(p.name, true) } + p)
        save(c, rules(c).onEach { if (it.place && it.name.equals(p.name, true)) it.there = null }) // it moved
    }
    /** Its reminders go with it. */
    @Synchronized fun forget(c: Context, name: String) {
        savePlaces(c, places(c).filter { !it.name.equals(name, true) })
        save(c, rules(c).filter { !(it.place && it.name.equals(name, true)) })
    }

    // ------------------------------------------------------------------- when it is due
    private var front = "" // the app you see
    private var watched: Set<String>? = null // packages with a reminder: the window events come by the hundred

    fun changed() { watched = null }

    // -------------------------------------------------- Lernzeit (frontend/src/lib/extras/focus.ts)
    private class Learning(val times: List<Long>, val apps: Set<String>) // when you work: from, to, from, to …
    private var learning: Learning? = null

    fun focus(c: Context, times: List<Long>, apps: List<String>) {
        kept(c).edit { putString("focus", JSONObject().put("times", JSONArray(times)).put("apps", JSONArray(apps)).toString()) }
        learning = Learning(times, apps.toSet())
    }
    private fun learned(c: Context): Learning = learning ?: runCatching {
        val o = JSONObject(kept(c).getString("focus", "{}")!!)
        val times = o.getJSONArray("times")
        val apps = o.getJSONArray("apps")
        Learning((0 until times.length()).map { times.getLong(it) }, (0 until apps.length()).map { apps.getString(it) }.toSet())
    }.getOrDefault(Learning(emptyList(), emptySet())).also { learning = it }

    /** An app you wanted to leave alone, while you are at work. */
    private fun learning(c: Context, app: String) {
        val l = learned(c)
        if (app !in l.apps) return
        val left = RemindRules.left(l.times, System.currentTimeMillis()) ?: return
        notify(c, "learning".hashCode(), "Du hast gerade Lernzeit", if (left == 1L) "Noch eine Minute, dann ist Pause." else "Noch $left Minuten, dann ist Pause.",
            Live.app(c).putExtra(ASK, "page:focus").putExtra(KEY, key(c)))
    }

    /** Another app came to the front. */
    fun opened(c: Context, app: String) {
        if (app == front || app == "com.android.systemui" || Live.locked(c)) return
        // The keyboard has a window of its own: you are still in the same app.
        if (Settings.Secure.getString(c.contentResolver, Settings.Secure.DEFAULT_INPUT_METHOD)?.startsWith("$app/") == true) return
        front = app
        learning(c, app)
        val mine = watched ?: rules(c).map { it.app }.filter { it.isNotEmpty() }.toSet().also { watched = it }
        if (app !in mine) return
        val now = System.currentTimeMillis()
        rules(c).filter { it.app == app && RemindRules.again(it.firedAt, now) }.forEach { fire(c, it, "${it.name} ist offen") }
    }

    fun wantsPlaces(c: Context) = rules(c).any { it.place } && exact(c)
    fun exact(c: Context) = ContextCompat.checkSelfPermission(c, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED

    fun at(c: Context, l: Location) {
        if (l.hasAccuracy() && l.accuracy > RemindRules.ROUGH) return
        val places = places(c)
        val all = rules(c)
        val due = ArrayList<Rule>()
        var moved = false
        for (r in all) {
            if (!r.place) continue
            val p = places.firstOrNull { it.name.equals(r.name, true) } ?: continue
            val there = RemindRules.there(r.there, RemindRules.metres(l.latitude, l.longitude, p.lat, p.lon))
            if (RemindRules.crossed(r.there, there, r.leave) && RemindRules.again(r.firedAt, System.currentTimeMillis())) due.add(r)
            if (there != r.there) { r.there = there; moved = true }
        }
        if (moved) save(c, all)
        due.forEach { fire(c, it, if (it.leave) "Du gehst: ${it.name}" else "Du bist da: ${it.name}") }
    }

    private fun fire(c: Context, r: Rule, why: String) {
        if (!mayNotify(c) && (Live.locked(c) || MainActivity.current == null)) return // nobody would notice: it stays for the next time
        if (r.always) save(c, rules(c).onEach { if (it.id == r.id) it.firedAt = System.currentTimeMillis() })
        else { drop(c, r.id); changed(); LiveService.on?.places() }
        notify(c, r.id.hashCode(), r.text, why, Live.app(c))
        // Out loud too, if the page is there. Never while the tablet is locked: anyone could hear it.
        if (Live.locked(c) || MainActivity.current == null) return
        LiveService.on?.think()
        Pen.page?.rouse()
        tell(JSObject().put("kind", "reminder").put("text", r.text))
    }

    // ---------------------------------------------------------------- what the page is told
    private val mail = ArrayDeque<JSObject>()
    private var waiting: Invoke? = null

    private fun tell(e: JSObject) {
        waiting?.resolve(e) ?: run { mail.addLast(e); while (mail.size > 5) mail.removeFirst() }
        waiting = null
    }
    fun wait(page: Invoke) {
        waiting?.resolve(JSObject().put("kind", "gone"))
        waiting = null
        mail.removeFirstOrNull()?.let { page.resolve(it) } ?: run { waiting = page }
    }

    // ------------------------------------------------------------------- notifications
    fun mayNotify(c: Context) = NotificationManagerCompat.from(c).areNotificationsEnabled()

    @SuppressLint("MissingPermission") // without it Android shows nothing, and nothing breaks
    private fun notify(c: Context, id: Int, title: String, text: String, open: Intent) {
        if (!mayNotify(c)) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
            c.getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(CHANNEL, "Erinnerungen", NotificationManager.IMPORTANCE_HIGH))
        fun base() = NotificationCompat.Builder(c, CHANNEL).setSmallIcon(R.drawable.ic_live).setColor(Color.parseColor("#FF2A1F"))
        val seen = base().setContentTitle(title).setContentText(text).setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(PendingIntent.getActivity(c, id, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
            .setAutoCancel(true).setPriority(NotificationCompat.PRIORITY_HIGH).setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(base().setContentTitle("Ultron").setContentText("Eine Erinnerung für dich").build())
            .build()
        NotificationManagerCompat.from(c).notify("remind", id, seen)
    }

    // -------------------------------------------------------------- every day at a time
    @Synchronized fun dailies(c: Context): List<Daily> = read(c, "daily") { Daily(it.getString("id"), it.getInt("hour"), it.getInt("minute"), it.getString("title"), it.getString("text")) }
    @Synchronized private fun saveDailies(c: Context, all: List<Daily>) =
        write(c, "daily", all.map { JSONObject().put("id", it.id).put("hour", it.hour).put("minute", it.minute).put("title", it.title).put("text", it.text) })

    fun schedule(c: Context, d: Daily) {
        saveDailies(c, dailies(c).filter { it.id != d.id } + d)
        arm(c, d)
    }
    fun unschedule(c: Context, id: String) {
        saveDailies(c, dailies(c).filter { it.id != id })
        c.getSystemService(AlarmManager::class.java).cancel(alarm(c, id))
    }
    fun armAll(c: Context) {
        dailies(c).forEach { arm(c, it) }
        planned(c)
    }

    // --------------------------------------------- appointments, tasks, exams (frontend/src/lib/extras/alerts.ts)
    /** page: what a tap opens. */
    class Alert(val id: String, val at: Long, val title: String, val text: String, val page: String)
    @Synchronized private fun alerts(c: Context): List<Alert> = read(c, "alerts") { Alert(it.getString("id"), it.getLong("at"), it.getString("title"), it.optString("text"), it.optString("page")) }
    @Synchronized private fun saveAlerts(c: Context, all: List<Alert>) =
        write(c, "alerts", all.map { JSONObject().put("id", it.id).put("at", it.at).put("title", it.title).put("text", it.text).put("page", it.page) })

    /** The page knows them all and sends the whole list each time. */
    @Synchronized fun plan(c: Context, all: List<Alert>) {
        // What is due this very moment stays: the page only sends what is still to come.
        val now = System.currentTimeMillis()
        val ids = all.map { it.id }.toSet()
        saveAlerts(c, alerts(c).filter { it.at <= now && it.id !in ids } + all)
        planned(c)
    }

    /** Shows what is due and sets the clock for the next one. Not out loud: you may be in class. */
    @Synchronized fun planned(c: Context) {
        val now = System.currentTimeMillis()
        val all = alerts(c)
        val (due, next) = RemindRules.due(all.map { it.at }, now)
        if (due.isNotEmpty() || all.any { it.at <= now }) saveAlerts(c, all.filter { it.at > now + 1000 })
        for (a in due.map { all[it] }) notify(c, a.id.hashCode(), a.title, a.text, Live.app(c).putExtra(ASK, "page:" + a.page).putExtra(KEY, key(c)))
        val clock = c.getSystemService(AlarmManager::class.java)
        val ring = PendingIntent.getBroadcast(c, 1, Intent(c, RemindReceiver::class.java).setAction(PLANNED), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        if (next == null) return clock.cancel(ring)
        when {
            Build.VERSION.SDK_INT < Build.VERSION_CODES.M -> clock.setExact(AlarmManager.RTC_WAKEUP, next, ring)
            Build.VERSION.SDK_INT < Build.VERSION_CODES.S || clock.canScheduleExactAlarms() -> clock.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, ring)
            else -> clock.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, ring) // a few minutes late at most
        }
    }

    private fun alarm(c: Context, id: String) =
        PendingIntent.getBroadcast(c, id.hashCode(), Intent(c, RemindReceiver::class.java).setAction(DAILY).putExtra("id", id), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    /** Android may ring it a few minutes late, for that it needs no permission. */
    private fun arm(c: Context, d: Daily) {
        val at = RemindRules.next(System.currentTimeMillis(), d.hour, d.minute)
        val clock = c.getSystemService(AlarmManager::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) clock.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarm(c, d.id)) else clock.set(AlarmManager.RTC_WAKEUP, at, alarm(c, d.id))
    }

    fun rang(c: Context, id: String) {
        val d = dailies(c).firstOrNull { it.id == id } ?: return
        arm(c, d)
        notify(c, d.id.hashCode(), d.title, d.text, Live.app(c).putExtra(ASK, d.id).putExtra(KEY, key(c)))
    }

    /** Only our own notification knows it: another app can't make Ultron read out your day. */
    private fun key(c: Context) = kept(c).run { getString("key", null) ?: UUID.randomUUID().toString().also { k -> edit { putString("key", k) } } }

    /** Opens Ultron with one of his pages (remind.ts, PAGES). */
    fun page(c: Context, name: String): PendingIntent =
        PendingIntent.getActivity(c, "page:$name".hashCode(), Live.app(c).putExtra(ASK, "page:$name").putExtra(KEY, key(c)), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    /** You tapped the notification of the morning or the evening. */
    fun tapped(c: Context, intent: Intent?) {
        val id = intent?.getStringExtra(ASK) ?: return
        val mine = intent.getStringExtra(KEY) == key(c)
        intent.removeExtra(ASK)
        if (mine) Handler(Looper.getMainLooper()).post { tell(if (id.startsWith("page:")) JSObject().put("kind", "page").put("id", id.removePrefix("page:")) else JSObject().put("kind", "daily").put("id", id)) }
    }
}

/** Rings every day, and puts the times back after a restart, an update or another time zone. */
class RemindReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Remind.DAILY -> Remind.rang(context, intent.getStringExtra("id") ?: return)
            Remind.PLANNED -> Remind.planned(context)
            else -> Remind.armAll(context)
        }
    }
}
