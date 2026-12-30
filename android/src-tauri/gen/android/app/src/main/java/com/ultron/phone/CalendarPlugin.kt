package com.ultron.phone

import android.Manifest
import android.app.Activity
import android.content.ContentUris
import android.content.pm.PackageManager
import android.provider.CalendarContract
import android.provider.CalendarContract.Attendees
import android.provider.CalendarContract.Calendars
import android.provider.CalendarContract.Events
import android.provider.CalendarContract.Instances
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
import java.util.Calendar
import java.util.TimeZone
import java.util.concurrent.Executors

@InvokeArg
class CalendarArgs {
    var from: Long = 0
    var to: Long = 0
    var title: String = ""
    var start: Long = 0
    var end: Long = 0 // of a whole day: the midnight after the last one
    var allDay: Boolean = false
    var place: String = ""
    var calendar: String = "" // the id you chose, empty: the usual one
}

/** What needs no Android, so JUnit can check it. */
object CalendarRules {
    const val TITLE = 100
    const val PLACE = 100
    const val MINUTES_BEFORE = 30
    private const val DAY = 86_400_000L
    private val UTC = TimeZone.getTimeZone("UTC")

    data class Cal(val id: Long, val name: String, val account: String, val primary: Boolean)

    /** Titles and places were written by others: one line, no control characters, not endless. */
    fun clean(text: String?, most: Int): String = text.orEmpty().replace(Regex("[\\p{Cc}\\p{Cf}\\s]+"), " ").trim().take(most)

    /** The same calendar date at midnight of another zone. */
    private fun move(ms: Long, from: TimeZone, to: TimeZone): Long {
        val a = Calendar.getInstance(from).apply { timeInMillis = ms }
        return Calendar.getInstance(to).apply { clear(); set(a.get(Calendar.YEAR), a.get(Calendar.MONTH), a.get(Calendar.DAY_OF_MONTH)) }.timeInMillis
    }

    /** CalendarContract keeps whole days at midnight UTC, the page at your midnight. */
    fun toUtcDay(local: Long, zone: TimeZone) = move(local, zone, UTC)
    fun toLocalDay(utc: Long, zone: TimeZone) = move(utc, UTC, zone)

    /** DTSTART and DTEND of a new entry. */
    fun span(start: Long, end: Long, allDay: Boolean, zone: TimeZone): Pair<Long, Long> {
        if (!allDay) return start to if (end > start) end else start + 3_600_000L
        val first = toUtcDay(start, zone)
        return first to maxOf(toUtcDay(end, zone), first + DAY)
    }

    fun overlaps(start: Long, end: Long, from: Long, to: Long) = start < to && (end > from || start >= from)

    /** The calendar you chose, else the main one, else the first you may write to. */
    fun pick(all: List<Cal>, wanted: String): Cal? = all.firstOrNull { it.id.toString() == wanted } ?: all.firstOrNull { it.primary } ?: all.firstOrNull()
}

/**
 * Android's calendar, only to read (frontend/src/lib/extras/agenda.ts): Ultron keeps a calendar of its own. Each command
 * answers with a "state". Nothing from the calendar is logged.
 */
@TauriPlugin(permissions = [Permission(strings = [Manifest.permission.READ_CALENDAR], alias = "calendar")])
class CalendarPlugin(private val activity: Activity) : Plugin(activity) {
    private val work = Executors.newSingleThreadExecutor()

    @Command
    fun state(invoke: Invoke) = invoke.resolve(JSObject().put("state", now()))

    /** Android's own question. */
    @Command
    fun allow(invoke: Invoke) {
        if (now() == "ask") requestPermissionForAlias("calendar", invoke, "allowed") else state(invoke)
    }

    @PermissionCallback
    private fun allowed(invoke: Invoke) = state(invoke)

    @Command
    fun events(invoke: Invoke) = run(invoke) {
        val a = invoke.parseArgs(CalendarArgs::class.java)
        if (Live.locked(activity)) return@run JSObject().put("state", "locked")
        JSObject().put("state", "ready").put("events", read(a.from, a.to))
    }

    private fun now(): String = when {
        activity.packageManager.resolveContentProvider(CalendarContract.AUTHORITY, 0) == null -> "none"
        ContextCompat.checkSelfPermission(activity, Manifest.permission.READ_CALENDAR) == PackageManager.PERMISSION_GRANTED -> "ready"
        else -> "ask"
    }

    /** Off the main thread, and only with the permission. */
    private fun run(invoke: Invoke, job: () -> JSObject) {
        work.execute {
            val state = now()
            invoke.resolve(if (state != "ready") JSObject().put("state", state) else try { job() } catch (_: Exception) { JSObject().put("state", "failed") })
        }
    }

    /** Instances, so that repeating appointments show up on each of their days. */
    private fun read(from: Long, to: Long): JSArray {
        val zone = TimeZone.getDefault()
        // Whole days are kept in UTC: look a day further both ways and sort out below.
        val uri = Instances.CONTENT_URI.buildUpon().also {
            ContentUris.appendId(it, from - 86_400_000L)
            ContentUris.appendId(it, to + 86_400_000L)
        }.build()
        val columns = arrayOf(Instances.EVENT_ID, Instances.BEGIN, Instances.END, Instances.ALL_DAY, Instances.TITLE, Instances.EVENT_LOCATION, Instances.CALENDAR_DISPLAY_NAME)
        // Only the calendars you show, without cancelled and declined ones.
        val where = "${Calendars.VISIBLE} = 1 AND (${Events.STATUS} IS NULL OR ${Events.STATUS} != ${Events.STATUS_CANCELED}) AND " +
            "(${Instances.SELF_ATTENDEE_STATUS} IS NULL OR ${Instances.SELF_ATTENDEE_STATUS} != ${Attendees.ATTENDEE_STATUS_DECLINED})"
        val list = JSArray()
        activity.contentResolver.query(uri, columns, where, null, "${Instances.BEGIN} ASC")?.use { c ->
            while (c.moveToNext() && list.length() < 500) {
                val allDay = c.getInt(3) == 1
                val start = c.getLong(1).let { if (allDay) CalendarRules.toLocalDay(it, zone) else it }
                val end = c.getLong(2).let { if (allDay) CalendarRules.toLocalDay(it, zone) else it }
                if (!CalendarRules.overlaps(start, end, from, to)) continue
                list.put(JSObject()
                    .put("id", c.getLong(0).toString())
                    .put("title", CalendarRules.clean(c.getString(4), CalendarRules.TITLE))
                    .put("start", start)
                    .put("end", end)
                    .put("allDay", allDay)
                    .put("place", CalendarRules.clean(c.getString(5), CalendarRules.PLACE))
                    .put("calendar", CalendarRules.clean(c.getString(6), CalendarRules.TITLE)))
            }
        }
        return list
    }

}
