package com.ultron.phone

import com.ultron.phone.UntisRules.all
import com.ultron.phone.UntisRules.words
import java.io.IOException
import java.net.URLDecoder
import java.net.URLEncoder
import java.nio.ByteBuffer
import java.util.Calendar
import java.util.TimeZone
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/** Why WebUntis said no, in words for you. A missing network stays an IOException. */
class UntisFault(val why: Why, said: String) : Exception(said) {
    enum class Why {
        DENIED, // the sign-in is wrong or locked: trying again only makes it worse
        SCHOOL, RIGHT, // no such school; this account may not see that
        CLOCK, BUSY, ODD,
    }
}

/** What WebUntis sends, turned into what frontend/src/lib/school/school.ts keeps, and what is news. No Android: tested in UntisRulesTest. */
object UntisRules {
    const val BACK = 14 // days of the timetable
    const val AHEAD = 28
    private const val DAY = 86_400_000L
    private const val QR = "nimm den QR-Code aus der Untis-App: Profil, Freigaben, Anzeigen."
    const val WRONG = "Benutzername oder Passwort stimmt nicht. Meldest du dich in der Schule über IServ oder Microsoft an? Dann $QR"
    const val HIDDEN = "Deine Schule gibt das über WebUntis nicht heraus."
    const val AGAIN = "WebUntis nimmt den gespeicherten Zugang nicht mehr an. Melde dich bitte neu an."

    // ------------------------------------------------------------------- the way in

    /** "https://abc.webuntis.com/WebUntis/…" or "abc.webuntis.com": the host. null for anything that isn't WebUntis. */
    fun host(said: String): String? = said.trim().replace(Regex("^https://", RegexOption.IGNORE_CASE), "").substringBefore('/').substringBefore('?').lowercase()
        .takeIf { it.length <= 100 && Regex("(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+webuntis\\.com").matches(it) }

    class Code(val host: String, val school: String, val user: String, val secret: String)

    /** The QR code of the Untis app. null: another code, or one of a host that isn't WebUntis. */
    fun qr(text: String): Code? {
        val m = Regex("untis://setschool/?\\?(.+)", RegexOption.IGNORE_CASE).matchEntire(text.trim()) ?: return null
        val got = try {
            m.groupValues[1].split('&').associate { it.substringBefore('=') to URLDecoder.decode(it.substringAfter('=', ""), "UTF-8").trim() }
        } catch (_: IllegalArgumentException) { return null }
        val secret = got["key"].orEmpty()
        return Code(host(got["url"].orEmpty()) ?: return null, got["school"].orEmpty(), got["user"].orEmpty(), secret)
            .takeIf { it.school.isNotEmpty() && it.user.isNotEmpty() && base32(secret) != null }
    }

    fun base32(text: String): ByteArray? {
        val s = text.uppercase().filter { it != ' ' && it != '-' }.trimEnd('=')
        val out = ArrayList<Byte>()
        var bits = 0
        var held = 0
        for (c in s) {
            val v = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c)
            if (v < 0) return null
            held = (held shl 5 or v) and 0xfff
            bits += 5
            if (bits >= 8) { bits -= 8; out.add((held shr bits).toByte()) }
        }
        return out.toByteArray().takeIf { it.isNotEmpty() }
    }

    /** RFC 6238 with SHA-1 and steps of 30 seconds. */
    fun totp(secret: ByteArray, now: Long, digits: Int = 6): String {
        val hash = Mac.getInstance("HmacSHA1").run { init(SecretKeySpec(secret, "HmacSHA1")); doFinal(ByteBuffer.allocate(8).putLong(now / 30_000).array()) }
        val at = hash.last().toInt() and 15
        val n = ByteBuffer.wrap(hash, at, 4).int and 0x7fffffff
        return (n % Math.pow(10.0, digits.toDouble()).toLong()).toString().padStart(digits, '0')
    }

    fun fault(code: Int): UntisFault = when (code) {
        -8504 -> UntisFault(UntisFault.Why.DENIED, WRONG)
        -8511 -> UntisFault(UntisFault.Why.DENIED, "Dein Konto bei WebUntis ist gesperrt, meist nach zu vielen falschen Passwörtern. Warte etwas oder frag in der Schule nach.")
        -8500 -> UntisFault(UntisFault.Why.SCHOOL, "WebUntis kennt diese Schule nicht. Such sie bitte noch einmal.")
        -8509 -> UntisFault(UntisFault.Why.RIGHT, HIDDEN)
        -8524 -> UntisFault(UntisFault.Why.CLOCK, "Die Uhrzeit dieses Geräts stimmt nicht. Stell sie in den Android-Einstellungen auf automatisch.")
        -8998 -> busy()
        -6003 -> UntisFault(UntisFault.Why.ODD, "Das sind zu viele Schulen. Schreib den Namen und den Ort dazu.")
        else -> UntisFault(UntisFault.Why.ODD, "WebUntis meldet einen Fehler ($code). Klappt es öfter nicht, $QR")
    }
    fun busy() = UntisFault(UntisFault.Why.BUSY, "WebUntis ist gerade nicht erreichbar, vielleicht wegen einer Wartung. Ich versuche es später noch einmal.")

    /** What the search found, only schools on WebUntis' own servers. */
    fun schools(result: JSONObject): JSONArray = JSONArray().also { out ->
        for (s in result.optJSONArray("schools").all()) {
            val host = host(s.words("server")) ?: host(s.words("serverUrl")) ?: continue
            val school = s.words("loginName", 100)
            if (school.isNotEmpty()) out.put(JSONObject().put("name", s.words("displayName", 100).ifEmpty { school }).put("ort", s.words("address", 120)).put("server", host).put("school", school))
        }
    }

    // ---------------------------------------------------------------------- reading

    fun JSONArray?.all(): List<JSONObject> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }
    /** Written by others: one line, not endless. */
    fun JSONObject.words(key: String, most: Int = 60): String = if (isNull(key)) "" else CalendarRules.clean(optString(key), most)
    private fun together(vararg parts: String) = parts.filter { it.isNotEmpty() }.distinct().joinToString(" · ").take(400)

    /** 20270108: "2027-01-08", 755: "07:55" */
    fun day(n: Int) = "%04d-%02d-%02d".format(n / 10_000, n / 100 % 100, n % 100)
    fun time(n: Int) = "%02d:%02d".format(n / 100, n % 100)
    private fun at(now: Long, plus: Int, zone: TimeZone) = Calendar.getInstance(zone).apply { timeInMillis = now; add(Calendar.DAY_OF_MONTH, plus) }
    private fun Calendar.number() = get(Calendar.YEAR) * 10_000 + (get(Calendar.MONTH) + 1) * 100 + get(Calendar.DAY_OF_MONTH)
    fun date(now: Long, plus: Int, zone: TimeZone): Int = at(now, plus, zone).number()
    /** The Monday of each week of the timetable. */
    fun weeks(now: Long, zone: TimeZone, back: Int = BACK, ahead: Int = AHEAD): List<Int> =
        (-back..ahead).map { d -> at(now, d, zone).run { add(Calendar.DAY_OF_MONTH, -((get(Calendar.DAY_OF_WEEK) + 5) % 7)); number() } }.distinct()

    /** null: nothing you could go to, like a break somebody watches over. */
    private fun lesson(s: JSONObject, subject: String, name: String, room: String, kind: String, info: String): JSONObject? {
        val long = name.ifEmpty { subject }.ifEmpty { info.take(60) }
        if (long.isEmpty() || s.optInt("date") < 20_000_000) return null
        return JSONObject().put("date", day(s.optInt("date"))).put("from", time(s.optInt("startTime"))).put("to", time(s.optInt("endTime")))
            .put("subject", subject).put("name", long).put("room", room).put("kind", kind).put("info", info)
    }
    private fun sorted(list: List<JSONObject>) = JSONArray(list.distinctBy { it.toString() }.sortedBy { it.getString("date") + it.getString("from") + it.getString("to") })

    /** getTimetable: names stand in each lesson, "orgid" tells who or what it was before. */
    fun fromRpc(all: JSONArray): JSONArray = sorted(all.all().mapNotNull { s ->
        fun moved(what: String) = s.optJSONArray(what).all().any { it.optInt("orgid") > 0 }
        val subject = s.optJSONArray("su").all().firstOrNull()
        val kind = when {
            s.words("code") == "cancelled" -> "cancelled"
            s.words("code") == "irregular" || moved("te") -> "substitute"
            moved("ro") || moved("su") -> "changed"
            else -> "normal"
        }
        lesson(s, subject?.words("name").orEmpty(), subject?.words("longname").orEmpty(), s.optJSONArray("ro").all().map { it.words("name") }.filter { it.isNotEmpty() }.joinToString(", "),
            kind, together(s.words("substText", 200), s.words("info", 200), s.words("lstext", 200)))
    })

    /** The week as WebUntis' own page gets it: the lessons name only ids, their names stand in a list beside them. null: a refusal. */
    fun fromWeek(answer: JSONObject, element: Int): JSONArray? {
        val data = answer.optJSONObject("data")?.optJSONObject("result")?.optJSONObject("data") ?: return null
        val lessons = data.optJSONObject("elementPeriods")?.optJSONArray("$element") // none in the holidays
        val names = data.optJSONArray("elements").all().associateBy { it.optInt("type") to it.optInt("id") }
        return sorted(lessons.all().mapNotNull { s ->
            val parts = s.optJSONArray("elements").all()
            fun of(type: Int) = parts.filter { it.optInt("type") == type }.mapNotNull { names[type to it.optInt("id")] }
            fun moved(type: Int) = parts.any { it.optInt("type") == type && (it.optInt("orgId") > 0 || it.words("state") == "SUBSTITUTED") }
            val state = s.words("cellState")
            val flags = s.optJSONObject("is") ?: JSONObject()
            val kind = when {
                state == "CANCEL" || flags.optBoolean("cancelled") -> "cancelled"
                state in setOf("SUBSTITUTION", "ADDITIONAL", "SHIFT") || flags.optBoolean("substitution") || flags.optBoolean("additional") || moved(2) -> "substitute"
                state in setOf("ROOMSUBSTITUTION", "FREE") || flags.optBoolean("roomSubstitution") || moved(3) || moved(4) -> "changed"
                else -> "normal"
            }
            val subject = of(3).firstOrNull()
            lesson(s, subject?.words("name").orEmpty(), subject?.words("longName").orEmpty(), of(4).map { it.words("name") }.filter { it.isNotEmpty() }.joinToString(", "), kind,
                together(if (state == "EXAM") "Prüfung" else "", s.words("substText", 200), s.words("periodInfo", 200), s.words("periodText", 200), s.words("lessonText", 200)))
        })
    }

    /** A homework names a lesson, and the lesson the subject. null: no homework in it. */
    fun homework(answer: JSONObject): JSONArray? {
        val data = answer.optJSONObject("data") ?: return null
        val list = data.optJSONArray("homeworks") ?: return null
        val subjects = data.optJSONArray("lessons").all().associate { it.optInt("id") to it.words("subject") }
        return JSONArray(list.all().mapNotNull { h ->
            val text = together(h.words("text", 400), h.words("remark", 200))
            val given = h.optInt("date")
            val due = h.optInt("dueDate").takeIf { it > 0 } ?: given
            if (text.isEmpty() || due <= 0) null
            else JSONObject().put("id", "hw-${h.optLong("id")}").put("subject", subjects[h.optInt("lessonId")].orEmpty()).put("due", day(due)).put("given", day(if (given > 0) given else due)).put("text", text).put("done", h.optBoolean("completed"))
        })
    }

    fun exams(answer: JSONObject): JSONArray? {
        val list = answer.optJSONObject("data")?.optJSONArray("exams") ?: return null
        return JSONArray(list.all().filter { it.optInt("examDate") > 0 }.map { e ->
            JSONObject().put("id", "ex-${e.optLong("id")}").put("subject", e.words("subject")).put("date", day(e.optInt("examDate"))).put("from", if (e.isNull("startTime")) "" else time(e.optInt("startTime")))
                .put("name", e.words("name", 100).ifEmpty { e.words("examType") }).put("text", e.words("text", 300))
        })
    }

    // ------------------------------------------------------------------------- news

    /** One notification: with several things in it they stand in [lines]. */
    class Note(val title: String, val text: String, val lines: List<String> = emptyList())
    /** [plan]: what falls out or changes, to be heard at once. [other]: homework and exams. */
    class News(val plan: Note?, val other: Note?, val known: JSONObject)

    /**
     * What you should hear about: something in the timetable from now until the day after tomorrow, new homework, new exams.
     * [known]: what was there before, by part. A part that comes for the first time is not news. [parts]: what was fetched now.
     */
    fun news(data: JSONObject, parts: Set<String>, known: JSONObject, now: Long, zone: TimeZone): News {
        val today = day(date(now, 0, zone))
        val near = (0..2).associate { day(date(now, it, zone)) to listOf("Heute", "Morgen", "Übermorgen")[it] }
        val clock = at(now, 0, zone).run { time(get(Calendar.HOUR_OF_DAY) * 100 + get(Calendar.MINUTE)) }
        val next = JSONObject(known.toString())
        fun fresh(name: String, key: (JSONObject) -> String, wanted: (JSONObject) -> Boolean): List<JSONObject> {
            if (name !in parts) return emptyList()
            val before = known.optJSONArray(name)?.let { a -> (0 until a.length()).map { a.optString(it) } }
            val here = data.optJSONArray(name).all().filter(wanted)
            next.put(name, JSONArray((before.orEmpty() + here.map(key)).distinct().takeLast(1000)))
            return if (before == null) emptyList() else here.filter { key(it) !in before }
        }
        fun slot(l: JSONObject) = "${l.getString("date")} ${l.getString("from")} ${l.getString("subject")} "
        fun told(l: JSONObject) = "${slot(l)}${l.getString("kind")}${if (l.getString("kind") == "changed") " " + l.getString("room") else ""}"
        val moved = if ("lessons" !in parts) emptyList() else {
            val before = known.optJSONArray("lessons")?.let { a -> (0 until a.length()).map { a.optString(it) } }
            val all = data.optJSONArray("lessons").all()
            val here = all.filter { it.getString("date") in near && (it.getString("date") != today || it.getString("to") > clock) }
            val (plain, other) = here.partition { it.getString("kind") == "normal" }
            // Only how it is now: what falls out, comes back and falls out again is told each time. A day that came without a single lesson keeps what was told.
            val days = all.mapTo(HashSet()) { it.getString("date") }
            next.put("lessons", JSONArray((before.orEmpty().filter { it.take(10) >= today && it.take(10) !in days } + other.map(::told)).distinct()))
            val off = other.filter { it.getString("kind") == "cancelled" }.map(::slot)
            if (before == null) emptyList()
            else here.filter { if (it in plain) "${slot(it)}cancelled" in before && slot(it) !in off else told(it) !in before }
        }
        fun short(iso: String) = "${iso.substring(8).toInt()}.${iso.substring(5, 7).toInt()}."
        fun about(l: JSONObject) = l.words("subject").let { if (it.isEmpty()) "" else " in $it" }
        val more = fresh("homework", { it.getString("id") }) { !it.optBoolean("done") && it.getString("due") >= today }.map { Note("Neue Hausaufgabe${about(it)}", "Bis ${short(it.getString("due"))}: ${it.getString("text").take(200)}") } +
            fresh("exams", { "${it.getString("id")} ${it.getString("date")}" }) { it.getString("date") >= today }.map { Note("Klausur${about(it)} am ${short(it.getString("date"))}", it.getString("name").ifEmpty { "Neu in WebUntis" }) }
        val other = more.singleOrNull() ?: if (more.isEmpty()) null else Note("${more.size} Neuigkeiten aus der Schule", more.joinToString(", ") { it.title }, more.map { "${it.title}: ${it.text}" })
        return News(plan(moved, data.optJSONArray("lessons").all(), near), other, next)
    }

    private class Block(val l: JSONObject, var to: String) {
        val date: String = l.getString("date")
        val off = l.getString("kind") == "cancelled"
        val what = l.getString("name").let { if (off) "$it fällt aus" else if (l.getString("kind") == "normal") "$it findet doch statt" else if (l.getString("kind") == "substitute") "Vertretung in $it" else "Änderung in $it" }
        val room: String = l.getString("room").takeIf { it.isNotEmpty() && l.getString("kind") == "changed" }?.let { ", Raum $it" }.orEmpty()
        val time get() = "${said(l.getString("from"))} bis ${said(to)} Uhr"
    }
    private fun said(time: String) = time.removePrefix("0")
    fun minutes(time: String) = time.take(2).toInt() * 60 + time.drop(3).toInt()

    /** [moved]: what is new. [all]: the whole timetable, to say what it means for your day. */
    private fun plan(moved: List<JSONObject>, all: List<JSONObject>, near: Map<String, String>): Note? {
        val blocks = ArrayList<Block>()
        for (l in moved) {
            // A double lesson is one thing.
            val half = blocks.lastOrNull { b -> b.date == l.getString("date") && listOf("name", "kind", "room").all { b.l.getString(it) == l.getString(it) } && minutes(l.getString("from")) - minutes(b.to) in 0..25 }
            if (half != null) half.to = l.getString("to") else blocks.add(Block(l, l.getString("to")))
        }
        if (blocks.isEmpty()) return null
        fun day(b: Block) = near.getValue(b.date)
        fun means(date: String): String {
            val off = blocks.filter { it.date == date && it.off }
            val (gone, on) = all.filter { it.getString("date") == date }.partition { it.getString("kind") == "cancelled" }
            if (off.isEmpty() || gone.isEmpty()) return ""
            if (on.isEmpty()) return "Du hast ${near.getValue(date).lowercase()} keine Schule."
            val first = on.minOf { it.getString("from") }
            val last = on.maxOf { it.getString("to") }
            return listOf(if (off.any { it.to <= first }) "Du hast erst um ${said(first)} Uhr." else "", if (off.any { it.l.getString("from") >= last }) "Du hast schon um ${said(last)} Uhr aus." else "").filter { it.isNotEmpty() }.joinToString(" ")
        }
        blocks.singleOrNull()?.let { b ->
            val info = b.l.getString("info").take(120).let { if (it.isEmpty()) "" else "Dazu steht: $it" }
            return Note(b.what, listOf("${day(b)}, ${b.time}${b.room}.", means(b.date), info).filter { it.isNotEmpty() }.joinToString(" "))
        }
        val lines = blocks.groupBy { it.date }.flatMap { (date, some) -> some.map { "${day(it)}, ${it.time}: ${it.what}${it.room}" } + listOf(means(date)).filter { it.isNotEmpty() }.map { "${near[date]}: $it" } }
        return Note(if (blocks.all { it.off }) "${blocks.size} Ausfälle" else "${blocks.size} Änderungen im Stundenplan", blocks.joinToString(", ") { it.what }, lines)
    }

    /**
     * When to look next while it matters: on a school day every 15 minutes from 90 minutes before the first lesson until the end of the
     * last, and every evening from 18 to 22 o'clock on the hour. The rest of the time the usual distance is enough (Untis.arm).
     */
    fun nextLook(lessons: JSONArray?, now: Long, zone: TimeZone): Long {
        val days = lessons.all().groupBy { it.getString("date") }
        val looks = ArrayList<Long>()
        for (d in 0..7) {
            val start = at(now, d, zone).apply { set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0) }
            fun clock(minutes: Int) = (start.clone() as Calendar).apply { set(Calendar.HOUR_OF_DAY, minutes / 60); set(Calendar.MINUTE, minutes % 60) }.timeInMillis // not start + minutes: the clock changes twice a year
            val school = days[day(start.number())]
            if (school != null) looks += (maxOf(5 * 60, school.minOf { minutes(it.getString("from")) } - 90)..minOf(18 * 60, school.maxOf { minutes(it.getString("to")) }) step 15).map(::clock)
            looks += (18..22).map { clock(it * 60) }
        }
        return looks.filter { it > now }.min()
    }
}

class UntisReply(val code: Int, val body: String, val cookies: List<String> = emptyList(), val date: Long = 0)

/**
 * One visit to a school's WebUntis: sign in, read, sign out. It never keeps or logs what it was given. [send]: path, body (null: just read)
 * and cookies; it throws an IOException without a network. Addresses as in the MIT licensed npm package "webuntis".
 */
class UntisVisit(private val school: String, private val send: (String, String?, String) -> UntisReply, private val clock: () -> Long = System::currentTimeMillis) {
    class Key(val secret: String, val keeps: String) // keeps: "secret", or "password" where the school gives no secret

    private val cookies = LinkedHashMap<String, String>()
    private var skew = 0L // how far this device's clock is off, if it matters
    private var id = 0
    private var type = 0
    var name = "" // the school's, if it says so
        private set

    private fun ask(path: String, body: String? = null): UntisReply {
        val r = send(path, body, cookies.entries.joinToString("; ") { "${it.key}=${it.value}" })
        for (c in r.cookies) c.substringBefore(';').let { if ('=' in it) cookies[it.substringBefore('=').trim()] = it.substringAfter('=').trim() }
        if (r.date > 0) skew = (r.date - clock()).takeIf { it !in -20_000..20_000 } ?: 0
        if (r.code >= 500 || r.code == 429) throw UntisRules.busy()
        return r
    }
    private fun rpc(path: String, method: String, params: Any): JSONObject {
        val at = if (school.isEmpty()) path else "$path${if ('?' in path) '&' else '?'}school=${URLEncoder.encode(school, "UTF-8")}"
        val r = ask(at, JSONObject().put("id", "ultron").put("method", method).put("params", params).put("jsonrpc", "2.0").toString())
        val answer = try { JSONObject(r.body) } catch (_: JSONException) { throw UntisRules.busy() } // a page that says "Wartung"
        answer.optJSONObject("error")?.let { throw UntisRules.fault(it.optInt("code")) }
        answer.optJSONObject("result")?.optInt("code")?.takeIf { it < 0 }?.let { throw UntisRules.fault(it) }
        return answer
    }
    private fun app(method: String, params: JSONObject, version: String) = rpc("/WebUntis/jsonrpc_intern.do?m=$method&v=$version", method, JSONArray().put(params))
    private fun page(path: String): JSONObject {
        val r = ask(path)
        // Sent to the sign-in page, or refused: this account doesn't get it.
        return if (r.code in 200..299) try { JSONObject(r.body) } catch (_: JSONException) { throw UntisRules.fault(-8509) } else throw UntisRules.fault(-8509)
    }

    fun search(text: String): JSONObject = rpc("/ms/schoolquery2", "searchSchool", JSONArray().put(JSONObject().put("search", text))).optJSONObject("result") ?: JSONObject()

    /** With name and password, once: what to come back with. */
    fun first(user: String, password: String): Key {
        val secret = try {
            app("getAppSharedSecret", JSONObject().put("userName", user).put("password", password), "i3.5").optString("result")
        } catch (e: UntisFault) {
            if (e.why != UntisFault.Why.RIGHT && e.why != UntisFault.Why.ODD) throw e // a wrong password isn't tried a second time
            ""
        }
        if (UntisRules.base32(secret) != null) try {
            bySecret(user, secret)
            return Key(secret, "secret")
        } catch (e: UntisFault) { if (e.why == UntisFault.Why.BUSY) throw e }
        byPassword(user, password)
        return Key(password, "password")
    }
    fun again(user: String, key: Key) = if (key.keeps == "secret") bySecret(user, key.secret) else byPassword(user, key.secret)

    private fun byPassword(user: String, password: String) {
        val r = rpc("/WebUntis/jsonrpc.do", "authenticate", JSONObject().put("user", user).put("password", password).put("client", "Ultron")).optJSONObject("result")
        val session = r?.words("sessionId", 200).orEmpty()
        if (session.isEmpty()) throw UntisRules.fault(-8504)
        cookies["JSESSIONID"] = session
        id = r!!.optInt("personId")
        type = r.optInt("personType")
        if (id <= 0) who()
    }
    private fun bySecret(user: String, secret: String) {
        val key = UntisRules.base32(secret) ?: throw UntisFault(UntisFault.Why.DENIED, UntisRules.AGAIN)
        fun go(): JSONObject {
            val now = clock() + skew
            return app("getUserData2017", JSONObject().put("auth", JSONObject().put("clientTime", now).put("user", user).put("otp", UntisRules.totp(key, now))), "i2.2")
        }
        val before = skew
        val r = try { go() } catch (e: UntisFault) {
            // The code depends on the time. WebUntis has told us its own by now.
            if ((e.why != UntisFault.Why.DENIED && e.why != UntisFault.Why.CLOCK) || skew == 0L || before != 0L) throw e
            go()
        }
        val me = r.optJSONObject("result")?.optJSONObject("userData")
        name = me?.words("schoolName", 100).orEmpty()
        id = me?.optInt("elemId") ?: 0
        type = when (val t = me?.words("elemType")) { "STUDENT" -> 5; "TEACHER" -> 2; "CLASS", "KLASSE" -> 1; else -> t?.toIntOrNull() ?: 0 }
        if (id <= 0 || type <= 0) who()
    }
    /** Which timetable is yours, when the sign-in didn't say. */
    private fun who() = try {
        val user = page("/WebUntis/api/app/config").optJSONObject("data")?.optJSONObject("loginServiceConfig")?.optJSONObject("user")
        id = user?.optInt("personId") ?: 0
        type = user?.optJSONArray("persons").all().firstOrNull { it.optInt("id") == id }?.optInt("type") ?: 0
    } catch (_: UntisFault) { id = 0 }

    fun leave() { try { rpc("/WebUntis/jsonrpc.do", "logout", JSONObject()) } catch (_: Exception) {} } // it ends by itself soon

    /** The days from now-[back] to now+[ahead]. */
    fun lessons(now: Long, zone: TimeZone, back: Int = UntisRules.BACK, ahead: Int = UntisRules.AHEAD): JSONArray {
        if (id <= 0 || type <= 0) throw UntisFault(UntisFault.Why.RIGHT, "Zu diesem Konto gehört kein eigener Stundenplan.")
        val (from, to) = UntisRules.date(now, -back, zone) to UntisRules.date(now, ahead, zone)
        fun fields(vararg names: String) = JSONArray(names.toList())
        val first = try {
            UntisRules.fromRpc(rpc("/WebUntis/jsonrpc.do", "getTimetable", JSONObject().put("options", JSONObject()
                .put("element", JSONObject().put("id", id).put("type", type)).put("startDate", from).put("endDate", to)
                .put("showSubstText", true).put("showInfo", true).put("showLsText", true)
                .put("subjectFields", fields("id", "name", "longname")).put("roomFields", fields("id", "name")).put("teacherFields", fields("id")))).optJSONArray("result") ?: JSONArray())
        } catch (e: UntisFault) { if (e.why == UntisFault.Why.BUSY) throw e else null } // pupils often may not, and it refuses a stretch over two school years
        if (first != null && first.length() > 0) return first
        val days = UntisRules.day(from)..UntisRules.day(to)
        val weeks = UntisRules.weeks(now, zone, back, ahead).map { w ->
            try { UntisRules.fromWeek(page("/WebUntis/api/public/timetable/weekly/data?elementType=$type&elementId=$id&date=${UntisRules.day(w)}&formatId=1"), id) } catch (e: UntisFault) { if (e.why == UntisFault.Why.BUSY) throw e else null }
        }
        if (first == null && weeks.all { it == null }) throw UntisRules.fault(-8509)
        return JSONArray(weeks.flatMap { it.all() }.filter { it.getString("date") in days })
    }
    fun homework(now: Long, zone: TimeZone) = UntisRules.homework(page("/WebUntis/api/homeworks/lessons?startDate=${UntisRules.date(now, -UntisRules.BACK, zone)}&endDate=${UntisRules.date(now, 60, zone)}")) ?: throw UntisRules.fault(-8509)
    fun exams(now: Long, zone: TimeZone) = UntisRules.exams(page("/WebUntis/api/exams?startDate=${UntisRules.date(now, -7, zone)}&endDate=${UntisRules.date(now, 180, zone)}&klasseId=-1&withGrades=false")) ?: throw UntisRules.fault(-8509)

    class Got(val data: JSONObject, val parts: Set<String>)

    /** Only what falls out today and in the next two days, put into [old]: a few short requests, for the look on a sleeping device. */
    fun quick(old: JSONObject, now: Long, zone: TimeZone): Got {
        val near = (0..2).map { UntisRules.day(UntisRules.date(now, it, zone)) }
        val list = old.optJSONArray("lessons").all().filter { it.getString("date") !in near } + lessons(now, zone, 0, 2).all()
        return Got(JSONObject(old.toString()).put("at", now).put("lessons", JSONArray(list.sortedBy { it.getString("date") })), setOf("lessons"))
    }

    /** Everything. What the school doesn't give out is a sentence in "notes"; what only failed this time stays as it was in [old]. */
    fun everything(old: JSONObject?, now: Long, zone: TimeZone): Got {
        val data = JSONObject().put("at", now)
        val notes = JSONArray()
        val parts = HashSet<String>()
        fun part(key: String, name: String, read: () -> JSONArray) {
            val kept = old?.optJSONArray(key) ?: JSONArray()
            try {
                data.put(key, read())
                parts.add(key)
            } catch (e: UntisFault) {
                if (key == "lessons" && e.why == UntisFault.Why.BUSY) throw e // then nothing else comes through either
                notes.put(if (e.why == UntisFault.Why.RIGHT) (if (e.message == UntisRules.HIDDEN) "$name gibt deine Schule nicht über WebUntis heraus." else e.message) else "$name konnte ich gerade nicht holen. Du siehst den alten Stand.")
                data.put(key, if (e.why == UntisFault.Why.RIGHT) JSONArray() else kept)
            } catch (e: IOException) {
                if (key == "lessons") throw e
                notes.put("$name konnte ich gerade nicht holen. Du siehst den alten Stand.")
                data.put(key, kept)
            }
        }
        part("lessons", "Den Stundenplan") { lessons(now, zone) }
        part("homework", "Die Hausaufgaben") { homework(now, zone) }
        part("exams", "Die Klausuren") { exams(now, zone) }
        return Got(data.put("notes", notes), parts)
    }
}
