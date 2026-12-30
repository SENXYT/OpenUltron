package com.ultron.phone

import android.Manifest
import android.app.Activity
import android.content.ContentUris
import android.content.ContentValues
import android.content.pm.PackageManager
import android.provider.CalendarContract
import android.provider.CalendarContract.Attendees
import android.provider.CalendarContract.Calendars
import android.provider.CalendarContract.Events
import android.provider.CalendarContract.Instances
import android.provider.CalendarContract.Reminders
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
 * The calendar on the tablet (frontend/src/lib/extras/calendar.ts). Each command answers with a "state"; the sentences are
 * in calendar.ts, which also asks you before anything is added. Nothing from the calendar is logged.
 */
@TauriPlugin(permissions = [Permission(strings = [Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR], alias = "calendar")])
class CalendarPlugin(private val activity: Activity) : Plugin(activity) {
    private val work = Executors.newSingleThreadExecutor()

    @Command
    fun state(invoke: Invoke) = invoke.resolve(JSObject().put("state", now()))

    /** Android's own question, for reading and writing together. */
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

    @Command
    fun calendars(invoke: Invoke) = run(invoke) {
        val list = JSArray()
        writable().forEach { list.put(JSObject().put("id", it.id.toString()).put("name", it.name).put("account", it.account).put("primary", it.primary)) }
        JSObject().put("state", "ready").put("calendars", list)
    }

    @Command
    fun add(invoke: Invoke) = run(invoke) {
        val a = invoke.parseArgs(CalendarArgs::class.java)
        val title = CalendarRules.clean(a.title, CalendarRules.TITLE)
        if (Live.locked(activity)) return@run JSObject().put("state", "locked")
        if (title.isEmpty() || a.start <= 0) return@run JSObject().put("state", "failed")
        val calendar = CalendarRules.pick(writable(), a.calendar) ?: return@run JSObject().put("state", "none")
        val zone = TimeZone.getDefault()
        val (start, end) = CalendarRules.span(a.start, a.end, a.allDay, zone)
        val event = ContentValues().apply {
            put(Events.CALENDAR_ID, calendar.id)
            put(Events.TITLE, title)
            put(Events.DTSTART, start)
            put(Events.DTEND, end)
            put(Events.ALL_DAY, if (a.allDay) 1 else 0)
            put(Events.EVENT_TIMEZONE, if (a.allDay) "UTC" else zone.id)
            CalendarRules.clean(a.place, CalendarRules.PLACE).takeIf { it.isNotEmpty() }?.let { put(Events.EVENT_LOCATION, it) }
        }
        val resolver = activity.contentResolver
        val id = resolver.insert(Events.CONTENT_URI, event)?.let { ContentUris.parseId(it) } ?: return@run JSObject().put("state", "failed")
        val reminder = a.allDay || runCatching {
            resolver.insert(Reminders.CONTENT_URI, ContentValues().apply {
                put(Reminders.EVENT_ID, id)
                put(Reminders.MINUTES, CalendarRules.MINUTES_BEFORE)
                put(Reminders.METHOD, Reminders.METHOD_ALERT)
            }) != null
        }.getOrDefault(false)
        // Read it back: only then is it really there.
        val there = resolver.query(ContentUris.withAppendedId(Events.CONTENT_URI, id), arrayOf(Events.DTSTART), null, null, null)
            ?.use { it.moveToFirst() && it.getLong(0) == start } == true
        JSObject().put("state", if (there) "done" else "failed").put("calendar", calendar.name).put("reminder", reminder)
    }

    private fun now(): String = when {
        activity.packageManager.resolveContentProvider(CalendarContract.AUTHORITY, 0) == null -> "none"
        listOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR)
            .all { ContextCompat.checkSelfPermission(activity, it) == PackageManager.PERMISSION_GRANTED } -> "ready"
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

    private fun writable(): List<CalendarRules.Cal> {
        val columns = arrayOf(Calendars._ID, Calendars.CALENDAR_DISPLAY_NAME, Calendars.ACCOUNT_NAME, Calendars.IS_PRIMARY)
        val list = ArrayList<CalendarRules.Cal>()
        activity.contentResolver.query(Calendars.CONTENT_URI, columns, "${Calendars.CALENDAR_ACCESS_LEVEL} >= ${Calendars.CAL_ACCESS_CONTRIBUTOR}", null, Calendars._ID)?.use { c ->
            while (c.moveToNext()) list.add(CalendarRules.Cal(c.getLong(0), CalendarRules.clean(c.getString(1), 60), CalendarRules.clean(c.getString(2), 80), c.getInt(3) == 1))
        }
        return list
    }
}
