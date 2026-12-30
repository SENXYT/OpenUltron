package com.ultron.phone

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews
import androidx.core.content.edit
import java.util.Calendar
import java.util.TimeZone
import org.json.JSONArray
import org.json.JSONObject

/** What needs no Android, so JUnit can check it. */
object WidgetRules {
    /** until: then it is out of date. 0: it stays. */
    class Lesson(val head: String, val name: String, val time: String, val off: String, val until: Long)
    private val DAYS = listOf("Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag")
    private const val PAUSE = 25 * 60_000L

    private class L(val date: String, val from: Long, val to: Long, val name: String, val room: String, val kind: String)
    private fun time(date: String, clock: String, zone: TimeZone): Long = Calendar.getInstance(zone).apply {
        clear()
        set(date.substring(0, 4).toInt(), date.substring(5, 7).toInt() - 1, date.substring(8, 10).toInt(), clock.substring(0, 2).toInt(), clock.substring(3, 5).toInt())
    }.timeInMillis
    private fun clock(t: Long, zone: TimeZone) = Calendar.getInstance(zone).run { timeInMillis = t; "${get(Calendar.HOUR_OF_DAY)}:${get(Calendar.MINUTE).toString().padStart(2, '0')}" }
    private fun day(t: Long, zone: TimeZone) = Calendar.getInstance(zone).run { timeInMillis = t; get(Calendar.YEAR) * 1000 + get(Calendar.DAY_OF_YEAR) }

    /** The lesson you are in or the next one, and what falls out that day. [lessons]: as Untis.kt keeps them. null: none to come. */
    fun next(lessons: JSONArray?, now: Long, zone: TimeZone): Lesson? {
        val all = (0 until (lessons?.length() ?: 0)).mapNotNull { i ->
            runCatching { lessons!!.getJSONObject(i).run { L(getString("date"), time(getString("date"), getString("from"), zone), time(getString("date"), getString("to"), zone), optString("name").ifBlank { optString("subject") }.ifBlank { "Unterricht" }, optString("room"), optString("kind")) } }.getOrNull()
        }.sortedBy { it.from }
        val on = all.filter { it.kind != "cancelled" && it.to > now }
        val first = on.firstOrNull() ?: return null
        // A double lesson is one.
        var end = first.to
        for (l in on.drop(1)) if (l.date == first.date && l.name == first.name && l.room == first.room && l.from - end in 0..PAUSE) end = l.to
        val runs = first.from <= now
        val tomorrow = Calendar.getInstance(zone).apply { timeInMillis = now; add(Calendar.DAY_OF_MONTH, 1) }.timeInMillis
        val head = when (day(first.from, zone)) {
            day(now, zone) -> if (runs) "Jetzt" else "Als Nächstes"
            day(tomorrow, zone) -> "Morgen"
            else -> DAYS[Calendar.getInstance(zone).apply { timeInMillis = first.from }.get(Calendar.DAY_OF_WEEK) - 1]
        }
        val note = when (first.kind) { "substitute" -> ", Vertretung"; "changed" -> ", geändert"; else -> "" }
        val off = all.filter { it.kind == "cancelled" && it.date == first.date && it.to > now }.map { it.name }.distinct()
        return Lesson(head, first.name, "${clock(first.from, zone)} bis ${clock(end, zone)}${if (first.room.isBlank()) "" else ", ${first.room}"}$note",
            if (off.isEmpty()) "" else "Fällt aus: ${off.joinToString(", ")}", if (runs) end else first.from)
    }
}

/** On your home screen: the next lesson and what is open on your list (frontend/src/lib/extras/alerts.ts sends that). */
class DayWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = draw(context)
    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action == TURN) draw(context)
    }

    companion object {
        private const val TURN = "com.ultron.phone.TURN"
        private fun kept(c: Context) = c.getSharedPreferences("widget", Context.MODE_PRIVATE)

        fun tasks(c: Context, lines: List<String>, count: Int) {
            kept(c).edit { putString("tasks", JSONArray(lines).toString()); putInt("count", count) }
            draw(c)
        }

        /** Draws all of them. Never fails: whoever calls has something better to do. */
        fun draw(c: Context) {
            runCatching {
                val manager = AppWidgetManager.getInstance(c) ?: return
                val ids = manager.getAppWidgetIds(ComponentName(c, DayWidget::class.java))
                if (ids.isEmpty()) return
                val now = System.currentTimeMillis()
                val data = Untis.data(c).takeIf { it.isNotEmpty() }?.let { runCatching { JSONObject(it) }.getOrNull() }
                val next = WidgetRules.next(data?.optJSONArray("lessons"), now, TimeZone.getDefault())
                val lines = runCatching { JSONArray(kept(c).getString("tasks", "[]")).run { (0 until length()).map { getString(it) } } }.getOrDefault(emptyList())
                val count = kept(c).getInt("count", lines.size)
                val v = RemoteViews(c.packageName, R.layout.widget_day)
                fun text(id: Int, t: String) { v.setTextViewText(id, t); v.setViewVisibility(id, if (t.isEmpty()) View.GONE else View.VISIBLE) }
                text(R.id.widget_head, next?.head ?: "Schule")
                text(R.id.widget_name, next?.name ?: if (data == null) "Kein Stundenplan" else "Nichts mehr geplant")
                text(R.id.widget_when, next?.time ?: if (data == null) "Tippe hier für die Anmeldung bei WebUntis" else "")
                text(R.id.widget_off, next?.off ?: "")
                text(R.id.widget_count, if (count == 0) "Nichts offen" else if (count == 1) "Eine Sache offen" else "$count Sachen offen")
                text(R.id.widget_tasks, lines.joinToString("\n") { "• $it" })
                v.setOnClickPendingIntent(R.id.widget_lesson, Remind.page(c, "school"))
                v.setOnClickPendingIntent(R.id.widget_list, Remind.page(c, "tasks"))
                manager.updateAppWidget(ids, v)
                val turn = PendingIntent.getBroadcast(c, 2, Intent(c, DayWidget::class.java).setAction(TURN), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
                // It wakes nothing up: the next time you look the device is on.
                if (next != null && next.until > now) c.getSystemService(AlarmManager::class.java).set(AlarmManager.RTC, next.until + 1000, turn)
            }
        }
    }
}
