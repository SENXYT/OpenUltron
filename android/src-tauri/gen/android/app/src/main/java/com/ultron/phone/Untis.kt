package com.ultron.phone

import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.SystemClock
import android.util.AtomicFile
import android.util.Base64
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import app.tauri.plugin.JSObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.TimeZone
import java.util.UUID
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.thread
import org.json.JSONException
import org.json.JSONObject

/**
 * Your timetable, homework and exams from WebUntis, fetched by this device itself, also while Ultron is closed. Both files lie where
 * Android never backs them up. The way in is encrypted (Vault.kt); it is never logged and never given to the page.
 */
object Untis {
    private const val JOB = 7101
    private const val MOST = 12_000_000 // bytes of one answer
    const val NO_NET = "Ich erreiche WebUntis gerade nicht. Schau, ob das Internet geht. Ich versuche es später noch einmal."
    private val turn = ReentrantLock() // one visit at a time
    const val LOOK = "com.ultron.phone.LOOK"

    // ---------------------------------------------------------------- what is kept
    // login: host, school, user, iv, data, keeps, id. And at, error, paused, minutes, known (UntisRules.news).
    private fun file(c: Context, name: String) = AtomicFile(File(c.noBackupFilesDir, name))
    private fun read(c: Context, name: String): JSONObject? = try { JSONObject(String(file(c, name).readFully(), Charsets.UTF_8)) } catch (_: FileNotFoundException) { null } catch (_: IOException) { null } catch (_: JSONException) { null }
    private fun write(c: Context, name: String, what: JSONObject) {
        val f = file(c, name)
        val out = f.startWrite()
        try { out.write(what.toString().toByteArray()); f.finishWrite(out) } catch (e: IOException) { f.failWrite(out); throw e }
    }
    @Synchronized private fun kept(c: Context) = read(c, "untis.json") ?: JSONObject()
    /** Only while you are still signed in as [login]: a visit may end after you signed out. */
    @Synchronized private fun change(c: Context, login: String, how: (JSONObject) -> Unit): Boolean {
        val k = kept(c)
        if (k.optJSONObject("login")?.optString("id") != login) return false
        how(k)
        write(c, "untis.json", k)
        return true
    }
    @Synchronized fun data(c: Context): String = read(c, "untis-data.json")?.toString() ?: ""

    fun state(c: Context): JSObject {
        val k = kept(c)
        val login = k.optJSONObject("login")
        return JSObject().apply {
            put("signedIn", login != null)
            put("school", login?.optString("name") ?: "")
            put("user", login?.optString("user") ?: "")
            put("keeps", login?.optString("keeps") ?: "")
            put("at", k.optLong("at"))
            put("error", k.optString("error"))
            put("again", k.optBoolean("paused")) // it waits for you to sign in again
            put("minutes", k.optInt("minutes", 60))
            put("notes", Remind.mayNotify(c))
        }
    }

    // ------------------------------------------------------------------- the network
    /** Only https, only [host], no redirect is followed, and nothing of it is logged. */
    private fun wire(host: String, school: String = "", quick: Boolean = false): (String, String?, String) -> UntisReply {
        require(UntisRules.host(host) == host)
        val mine = if (school.isEmpty()) "" else "schoolname=\"_${Base64.encodeToString(school.toByteArray(), Base64.NO_WRAP)}\""
        val until = SystemClock.elapsedRealtime() + 20_000 // Android soon puts a device back to sleep that it woke for a quick look
        return { path, body, cookies ->
            if (quick && SystemClock.elapsedRealtime() > until) throw IOException("late")
            val c = URL("https://$host$path").openConnection() as HttpURLConnection
            try {
                c.instanceFollowRedirects = false
                c.connectTimeout = if (quick) 5_000 else 15_000
                c.readTimeout = if (quick) 8_000 else 30_000
                c.useCaches = false
                c.setRequestProperty("Accept", "application/json")
                c.setRequestProperty("User-Agent", "Ultron")
                val all = if ("schoolname=" in cookies) cookies else listOf(cookies, mine).filter { it.isNotEmpty() }.joinToString("; ")
                if (all.isNotEmpty()) c.setRequestProperty("Cookie", all)
                if (body != null) {
                    c.requestMethod = "POST"
                    c.doOutput = true
                    c.setRequestProperty("Content-Type", "application/json")
                    c.outputStream.use { it.write(body.toByteArray()) }
                }
                val code = c.responseCode
                val out = ByteArrayOutputStream()
                (if (code >= 400) c.errorStream else c.inputStream)?.use { s ->
                    val part = ByteArray(16_384)
                    while (true) {
                        val n = s.read(part)
                        if (n < 0) break
                        out.write(part, 0, n)
                        if (out.size() > MOST) throw IOException("too long")
                    }
                }
                UntisReply(code, out.toString("UTF-8"), c.headerFields.filterKeys { it.equals("Set-Cookie", true) }.values.flatten(), c.date)
            } finally {
                c.disconnect()
            }
        }
    }

    fun search(text: String) = UntisRules.schools(UntisVisit("", wire("mobile.webuntis.com")).search(text))

    // ---------------------------------------------------------------- signing in and out
    fun signIn(c: Context, server: String, school: String, name: String, user: String, password: String) {
        val host = UntisRules.host(server) ?: throw UntisRules.fault(-8500)
        if (school.isBlank() || user.isBlank() || password.isEmpty()) throw UntisRules.fault(-8504)
        val visit = UntisVisit(school.trim(), wire(host, school.trim()))
        val key = visit.first(user.trim(), password)
        visit.leave()
        keep(c, host, school.trim(), name.ifBlank { visit.name }, user.trim(), key)
    }
    fun signIn(c: Context, code: String) {
        val q = UntisRules.qr(code) ?: throw UntisFault(UntisFault.Why.ODD, "Das ist nicht der Code aus der Untis-App. Du findest ihn dort unter Profil, Freigaben, Anzeigen.")
        val key = UntisVisit.Key(q.secret, "secret")
        val visit = UntisVisit(q.school, wire(q.host, q.school))
        try { visit.again(q.user, key) } catch (e: UntisFault) {
            throw if (e.why == UntisFault.Why.DENIED) UntisFault(e.why, "WebUntis nimmt diesen Code nicht an. Lass dir in der Untis-App einen neuen anzeigen: Profil, Freigaben, Anzeigen.") else e
        }
        visit.leave()
        keep(c, q.host, q.school, visit.name, q.user, key)
    }
    @Synchronized private fun keep(c: Context, host: String, school: String, name: String, user: String, key: UntisVisit.Key) {
        val sealed = Vault.seal(key.secret)
        val old = kept(c)
        val before = old.optJSONObject("login")
        val same = before != null && listOf("host" to host, "school" to school, "user" to user).all { (k, v) -> before.optString(k) == v }
        val login = JSONObject().put("host", host).put("school", school).put("name", name.ifBlank { school }).put("user", user).put("iv", sealed.iv).put("data", sealed.data).put("keeps", key.keeps).put("id", UUID.randomUUID().toString())
        // The same account again goes on where it was. Another one starts afresh.
        val k = if (same) old else JSONObject().put("minutes", old.optInt("minutes", 60)).also { file(c, "untis-data.json").delete() }
        write(c, "untis.json", k.put("login", login).put("error", "").put("paused", false))
        arm(c)
    }
    @Synchronized fun signOut(c: Context) {
        file(c, "untis.json").delete()
        file(c, "untis-data.json").delete()
        arm(c)
    }

    // ------------------------------------------------------------------------ fetching
    /** Everything new from WebUntis, or with [quick] only what falls out in the next days. Throws an UntisFault or an IOException; what was there stays then. */
    fun sync(c: Context, quick: Boolean = false) {
        if (quick) { if (!turn.tryLock()) return } else turn.lock() // somebody is looking already
        try { visit(c, quick) } finally { turn.unlock() }
    }
    private fun visit(c: Context, quick: Boolean) {
        val k = kept(c)
        val login = k.optJSONObject("login") ?: throw UntisFault(UntisFault.Why.ODD, "Melde dich zuerst bei WebUntis an.")
        val id = login.getString("id")
        if (k.optBoolean("paused")) throw UntisFault(UntisFault.Why.ODD, k.optString("error"))
        try {
            val key = try { UntisVisit.Key(Vault.open(Vault.Sealed(login.getString("iv"), login.getString("data"))), login.getString("keeps")) } catch (_: Exception) { throw UntisFault(UntisFault.Why.DENIED, UntisRules.AGAIN) }
            val visit = UntisVisit(login.getString("school"), wire(login.getString("host"), login.getString("school"), quick))
            visit.again(login.getString("user"), key)
            val now = System.currentTimeMillis()
            val zone = TimeZone.getDefault()
            val old = read(c, "untis-data.json")
            val fast = quick && old != null
            val got = if (fast) visit.quick(old, now, zone) else visit.everything(old, now, zone)
            var news: UntisRules.News? = null
            change(c, id) {
                news = UntisRules.news(got.data, got.parts, it.optJSONObject("known") ?: JSONObject(), now, zone)
                write(c, "untis-data.json", got.data)
                it.put("known", news.known).put("error", "")
                if (!fast) it.put("at", now)
            }
            news?.plan?.let { tell(c, it, true) }
            news?.other?.let { tell(c, it, false) }
            visit.leave()
        } catch (e: Exception) {
            val denied = e is UntisFault && e.why == UntisFault.Why.DENIED
            if (denied || !quick) change(c, id) { it.put("error", say(e)).put("paused", denied) }
            throw e
        } finally {
            arm(c) // the timetable may be another now; and after a refusal it stops: a wrong password again and again locks the account
        }
    }

    fun say(e: Exception): String = when (e) {
        is UntisFault -> e.message!!
        is IOException -> NO_NET
        else -> "Das hat nicht geklappt. Versuch es bitte noch einmal.".also { Log.w("Ultron", "Untis: ${e.javaClass.simpleName}") } // never the message: it may hold what you typed
    }

    // ------------------------------------------------------------------ in the background
    @Synchronized fun every(c: Context, minutes: Int) {
        write(c, "untis.json", kept(c).put("minutes", if (minutes <= 0) 0 else minutes.coerceIn(30, 24 * 60)))
        arm(c)
    }
    /**
     * The usual distance: Android's job, only with a network, also after a restart; it may come late while the device sleeps. When it matters
     * (UntisRules.nextLook) an alarm as well, which also comes then, a few minutes late at most. It needs no permission.
     */
    @Synchronized fun arm(c: Context) {
        val jobs = c.getSystemService(JobScheduler::class.java)
        val clock = c.getSystemService(AlarmManager::class.java)
        val look = PendingIntent.getBroadcast(c, JOB, Intent(c, UntisReceiver::class.java).setAction(LOOK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val k = kept(c)
        val every = k.optInt("minutes", 60) * 60_000L
        if (!k.has("login") || k.optBoolean("paused") || every <= 0) { clock.cancel(look); return jobs.cancel(JOB) }
        val at = UntisRules.nextLook(read(c, "untis-data.json")?.optJSONArray("lessons"), System.currentTimeMillis(), TimeZone.getDefault())
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) clock.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, look) else clock.set(AlarmManager.RTC_WAKEUP, at, look)
        if (jobs.allPendingJobs.any { it.id == JOB && it.intervalMillis == every }) return
        jobs.schedule(JobInfo.Builder(JOB, ComponentName(c, UntisJob::class.java)).setPeriodic(every).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).build())
    }

    /** [now]: something falls out, that is heard at once. */
    @SuppressLint("MissingPermission") // without it Android shows nothing, and nothing breaks
    fun tell(c: Context, note: UntisRules.Note, now: Boolean) {
        if (!Remind.mayNotify(c)) return
        val channel = if (now) "school-off" else "school"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) c.getSystemService(NotificationManager::class.java).createNotificationChannel(
            if (now) NotificationChannel(channel, "Ausfälle", NotificationManager.IMPORTANCE_HIGH).apply { description = "Ausfall, Vertretung und Änderungen im Stundenplan, sofort mit Ton" }
            else NotificationChannel(channel, "Schule", NotificationManager.IMPORTANCE_DEFAULT).apply { description = "Neue Hausaufgaben und Klausuren" })
        fun base() = NotificationCompat.Builder(c, channel).setSmallIcon(R.drawable.ic_live).setColor(Color.parseColor("#FF2A1F"))
        val list = NotificationCompat.InboxStyle().also { l -> note.lines.take(7).forEach { l.addLine(it) }; if (note.lines.size > 7) l.setSummaryText("und ${note.lines.size - 7} weitere") }
        val id = (System.currentTimeMillis() / 1000).toInt() // the next news doesn't cover these
        val seen = base().setContentTitle(note.title).setContentText(note.text).setStyle(if (note.lines.isEmpty()) NotificationCompat.BigTextStyle().bigText(note.text) else list)
            .setContentIntent(PendingIntent.getActivity(c, id, Live.app(c), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
            .setAutoCancel(true).setPriority(if (now) NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT).setDefaults(NotificationCompat.DEFAULT_SOUND)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(base().setContentTitle("Ultron").setContentText(if (now) "Dein Stundenplan hat sich geändert" else "Neues aus der Schule").build())
            .build()
        NotificationManagerCompat.from(c).notify(channel, id, seen)
    }

    /** Without you there. What went wrong is kept for the page; the next time comes by itself, but not after a refusal: that you hear once. */
    fun look(c: Context, quick: Boolean) {
        try { sync(c, quick) } catch (e: Exception) {
            say(e)
            if (e is UntisFault && e.why == UntisFault.Why.DENIED) tell(c, UntisRules.Note("WebUntis: bitte neu anmelden", "Deine Anmeldung gilt nicht mehr, ich sehe keine Ausfälle mehr. Öffne Ultron: Einstellungen, Alltag und Extras, Schule."), true)
        }
    }
}

/** Android's clock for the usual distance. Only Android can start it. */
class UntisJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        thread(name = "untis") {
            Untis.look(applicationContext, false)
            jobFinished(params, false)
        }
        return true
    }
    override fun onStopJob(params: JobParameters): Boolean = false
}

/** The look when it matters, also while the device sleeps. After a restart, an update or another time it is set again. */
class UntisReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val c = context.applicationContext
        val done = goAsync()
        thread(name = "untis") {
            try {
                Untis.arm(c) // first of all: this process may end any time
                if (intent.action == Untis.LOOK) Untis.look(c, true)
            } catch (e: Exception) {
                Untis.say(e)
            } finally {
                done.finish()
            }
        }
    }
}
