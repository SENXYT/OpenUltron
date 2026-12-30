package com.ultron.phone

import com.ultron.phone.UntisRules.all
import java.io.IOException
import java.util.Calendar
import java.util.TimeZone
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** Schools, people and lessons are made up. The shapes are those of the npm package "webuntis". */
class UntisRulesTest {
    private val berlin = TimeZone.getTimeZone("Europe/Berlin")
    private fun at(y: Int, m: Int, d: Int, h: Int = 0, mi: Int = 0) = Calendar.getInstance(berlin).apply { clear(); set(y, m - 1, d, h, mi) }.timeInMillis
    private val now = at(2027, 1, 7, 9) // a Thursday
    private val secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ" // "12345678901234567890", from RFC 6238

    // ------------------------------------------------------------------- the way in
    @Test fun codesAsInRfc6238() {
        val key = UntisRules.base32(secret)!!
        assertEquals("12345678901234567890", String(key))
        for ((seconds, code) in listOf(59L to "94287082", 1111111109L to "07081804", 1111111111L to "14050471", 1234567890L to "89005924", 2000000000L to "69279037", 20000000000L to "65353130")) {
            assertEquals(code, UntisRules.totp(key, seconds * 1000, 8))
            assertEquals(code.takeLast(6), UntisRules.totp(key, seconds * 1000))
        }
    }

    @Test fun base32() {
        assertEquals("foobar", String(UntisRules.base32("MZXW6YTBOI======")!!))
        assertEquals("foobar", String(UntisRules.base32("mzxw 6ytb-oi")!!))
        assertNull(UntisRules.base32(""))
        assertNull(UntisRules.base32("ABC1"))
    }

    @Test fun onlyHostsOfWebUntis() {
        for (s in listOf("tolle.webuntis.com", "https://Tolle.WebUntis.com", " https://tolle.webuntis.com/WebUntis/?school=x ", "tolle.webuntis.com?x=1")) assertEquals("tolle.webuntis.com", UntisRules.host(s))
        assertEquals("a.b.webuntis.com", UntisRules.host("a.b.webuntis.com"))
        for (s in listOf("", "webuntis.com", "http://tolle.webuntis.com", "boesewebuntis.com", "tolle.webuntis.com.evil.de", "evil.de/tolle.webuntis.com", "evil.de?x=.webuntis.com", "evil.de#.webuntis.com",
            "ich@tolle.webuntis.com", "tolle.webuntis.com:8443", "evil.de\\.webuntis.com", "-.webuntis.com", "tolle..webuntis.com", "tolle.webuntis.com\nx", "tölle.webuntis.com", "ftp://tolle.webuntis.com")) assertNull(s, UntisRules.host(s))
    }

    @Test fun theCodeOfTheApp() {
        val c = UntisRules.qr("untis://setschool?url=tolle.webuntis.com&school=tolle+schule&user=max.muster%40x&key=$secret&schoolNumber=123")!!
        assertEquals(listOf("tolle.webuntis.com", "tolle schule", "max.muster@x", secret), listOf(c.host, c.school, c.user, c.secret))
        assertEquals("tolle.webuntis.com", UntisRules.qr("untis://setschool?key=$secret&url=https%3A%2F%2Ftolle.webuntis.com&user=m&school=s")!!.host)
        for (s in listOf("", "https://tolle.webuntis.com", "untis://setschool", "untis://setschool?url=evil.de&school=s&user=m&key=$secret", "untis://setschool?url=tolle.webuntis.com&school=s&key=$secret",
            "untis://setschool?url=tolle.webuntis.com&school=s&user=m&key=!!", "untis://setschool?url=tolle.webuntis.com&school=%zz&user=m&key=$secret")) assertNull(s, UntisRules.qr(s))
    }

    @Test fun schoolsOnlyFromWebUntis() {
        val s = Server { asked, body -> assertEquals("searchSchool", asked); assertEquals("Tolle", body!!.getJSONArray("params").getJSONObject(0).getString("search")); """{"result":{"size":4,"schools":[
            {"server":"tolle.webuntis.com","displayName":"Tolle Schule","loginName":"tolle","address":"1234 Ort,\nWeg 1"},{"server":"evil.de","displayName":"Falsch","loginName":"x"},
            {"server":"tolle.webuntis.com","displayName":"Ohne"},{"serverUrl":"https://neu.webuntis.com/WebUntis/?school=neu","loginName":"neu"}]}}""" }
        val got = UntisRules.schools(s.visit(now).search("Tolle"))
        assertEquals(listOf("Tolle Schule|1234 Ort, Weg 1|tolle.webuntis.com|tolle", "neu||neu.webuntis.com|neu"), got.all().map { "${it["name"]}|${it["ort"]}|${it["server"]}|${it["school"]}" })
        try { Server { _, _ -> error(-6003) }.visit(now).search("Schule"); fail() } catch (e: UntisFault) { assertTrue(e.message!!.contains("zu viele")) }
    }

    // ---------------------------------------------------------------------- reading
    private fun line(l: JSONObject) = listOf("date", "from", "to", "subject", "name", "room", "kind", "info").joinToString("|") { l.getString(it) }
    private val m = """"su":[{"id":1,"name":"M","longname":"Mathematik"}]"""

    @Test fun lessonsFromTheRpc() {
        val got = UntisRules.fromRpc(JSONArray("""[
            {"id":2,"date":20270108,"startTime":845,"endTime":930,"kl":[],"te":[{"id":9}],$m,"ro":[{"id":3,"name":"A12"},{"id":4,"name":"A13"}],"lstext":"Bring\nden Zirkel mit"},
            {"id":1,"date":20270108,"startTime":755,"endTime":840,$m,"ro":[{"id":3,"name":"A12"}],"code":"cancelled","substText":"Fortbildung","info":"Fortbildung"},
            {"id":3,"date":20270108,"startTime":1000,"endTime":1045,"su":[{"id":2,"name":"D"}],"ro":[],"te":[{"id":5,"orgid":6}]},
            {"id":4,"date":20270108,"startTime":1050,"endTime":1135,"su":[{"id":2,"name":"E","longname":"Englisch"}],"ro":[{"id":5,"name":"B1","orgid":7}]},
            {"id":5,"date":20270109,"startTime":800,"endTime":1300,"su":[],"ro":[],"code":"irregular","lstext":"Wandertag"},
            {"id":6,"date":20270109,"startTime":930,"endTime":945,"su":[],"ro":[],"lstype":"bs"}]"""))
        assertEquals(listOf(
            "2027-01-08|07:55|08:40|M|Mathematik|A12|cancelled|Fortbildung", "2027-01-08|08:45|09:30|M|Mathematik|A12, A13|normal|Bring den Zirkel mit", "2027-01-08|10:00|10:45|D|D||substitute|",
            "2027-01-08|10:50|11:35|E|Englisch|B1|changed|", "2027-01-09|08:00|13:00||Wandertag||substitute|Wandertag"), got.all().map(::line))
    }

    private fun week(periods: String) = JSONObject("""{"data":{"isParentMode":false,"result":{"data":{"noDetails":false,"elementIds":[77],"elementPeriods":{"77":[$periods]},
        "elements":[{"type":3,"id":1,"name":"M","longName":"Mathematik","displayname":"M"},{"type":3,"id":2,"name":"D","longName":"Deutsch"},{"type":4,"id":1,"name":"A12"},{"type":4,"id":2,"name":"A13"},{"type":2,"id":1,"name":"Xy"}]},"lastImportTimestamp":1}}}""")
    private fun period(start: Int, state: String, more: String = "", subject: Int = 1, room: String = """{"type":4,"id":1,"orgId":0,"state":"REGULAR"}""", teacher: String = """{"type":2,"id":1,"orgId":0,"state":"REGULAR"}""", date: Int = 20270108) =
        """{"id":$start,"lessonCode":"LESSON","date":$date,"startTime":$start,"endTime":${start + 45},"elements":[{"type":1,"id":3},{"type":3,"id":$subject,"orgId":0,"state":"REGULAR"},$room,$teacher],"cellState":"$state","is":{"event":false}$more}"""

    @Test fun lessonsFromTheWeek() {
        val got = UntisRules.fromWeek(week(listOf(
            period(1300, "STANDARD", teacher = """{"type":2,"id":1,"orgId":4,"state":"SUBSTITUTED"}"""),
            period(800, "STANDARD", ""","lessonText":"Kapitel 3","periodText":"","substText":null"""),
            period(900, "CANCEL", ""","substText":"entfällt""""),
            period(1000, "SUBSTITUTION", subject = 2),
            period(1100, "ROOMSUBSTITUTION", room = """{"type":4,"id":2,"orgId":1,"state":"SUBSTITUTED"}"""),
            period(1200, "EXAM"),
        ).joinToString(",")), 77)!!
        assertEquals(listOf(
            "2027-01-08|08:00|08:45|M|Mathematik|A12|normal|Kapitel 3", "2027-01-08|09:00|09:45|M|Mathematik|A12|cancelled|entfällt", "2027-01-08|10:00|10:45|D|Deutsch|A12|substitute|",
            "2027-01-08|11:00|11:45|M|Mathematik|A13|changed|", "2027-01-08|12:00|12:45|M|Mathematik|A12|normal|Prüfung", "2027-01-08|13:00|13:45|M|Mathematik|A12|substitute|"), got.all().map(::line))
        assertNull(UntisRules.fromWeek(JSONObject("""{"data":{"error":{"data":{"messageKey":"ERR_TTVIEW_NOTALLOWED_ONDATE"}}}}"""), 77))
        assertEquals(0, UntisRules.fromWeek(JSONObject("""{"data":{"result":{"data":{"elementPeriods":{},"elements":[]}}}}"""), 77)!!.length()) // holidays
    }

    @Test fun homeworkAndExams() {
        val hw = UntisRules.homework(JSONObject("""{"data":{"records":[],"homeworks":[{"id":5,"lessonId":40,"date":20270105,"dueDate":20270112,"text":"S. 42\nNr. 3","remark":"","completed":false,"attachments":[]},
            {"id":6,"lessonId":41,"date":20270105,"dueDate":20270106,"text":"","remark":null,"completed":true},{"id":7,"lessonId":99,"date":20270105,"text":"Lesen","remark":"Kapitel 2","completed":true}],
            "lessons":[{"id":40,"subject":"Mathematik","lessonType":"Unterricht"}],"teachers":[]}}"""))!!
        assertEquals(listOf("hw-5|Mathematik|2027-01-12|2027-01-05|S. 42 Nr. 3|false", "hw-7||2027-01-05|2027-01-05|Lesen · Kapitel 2|true"), hw.all().map { "${it["id"]}|${it["subject"]}|${it["due"]}|${it["given"]}|${it["text"]}|${it["done"]}" })
        val ex = UntisRules.exams(JSONObject("""{"data":{"exams":[{"id":3,"examType":"Klausur","name":"1. Klausur","examDate":20270115,"startTime":755,"endTime":930,"subject":"D","teachers":[],"rooms":["A12"],"text":"Gedichte"},{"id":4,"examType":"Test","examDate":20270120,"subject":"M"}]}}"""))!!
        assertEquals(listOf("ex-3|D|2027-01-15|07:55|1. Klausur|Gedichte", "ex-4|M|2027-01-20||Test|"), ex.all().map { "${it["id"]}|${it["subject"]}|${it["date"]}|${it["from"]}|${it["name"]}|${it["text"]}" })
        assertNull(UntisRules.homework(JSONObject("{}")))
        assertNull(UntisRules.exams(JSONObject("""{"data":{}}""")))
    }

    @Test fun theDaysThatAreFetched() {
        assertEquals(20261224, UntisRules.date(now, -14, berlin))
        assertEquals(20270204, UntisRules.date(now, 28, berlin))
        assertEquals(listOf(20261221, 20261228, 20270104, 20270111, 20270118, 20270125, 20270201), UntisRules.weeks(now, berlin))
        assertEquals(listOf(20270104), UntisRules.weeks(now, berlin, 0, 2))
        assertEquals(20270329, UntisRules.date(at(2027, 3, 27, 23, 30), 2, berlin)) // over the clock change
    }

    // ------------------------------------------------------------------------- news
    private fun lesson(date: String, from: String, to: String, kind: String, subject: String = "Mathe", room: String = "", info: String = "") = """{"date":"$date","from":"$from","to":"$to","subject":"$subject","name":"$subject","room":"$room","kind":"$kind","info":"$info"}"""
    private fun data(lessons: List<String> = emptyList(), homework: List<String> = emptyList(), exams: List<String> = emptyList()) =
        JSONObject("""{"lessons":[${lessons.joinToString(",")}],"homework":[${homework.joinToString(",")}],"exams":[${exams.joinToString(",")}]}""")
    private val parts = setOf("lessons", "homework", "exams")
    private fun hw(id: String, due: String = "2027-01-12", done: Boolean = false) = """{"id":"$id","subject":"M","due":"$due","given":"2027-01-05","text":"S. 42","done":$done}"""
    private fun ex(id: String, date: String) = """{"id":"$id","subject":"D","date":"$date","from":"","name":"","text":""}"""
    private val nothing by lazy { UntisRules.news(data(), parts, JSONObject(), now, berlin).known }
    private fun plan(vararg lessons: String, known: JSONObject = nothing, at: Long = now) = UntisRules.news(data(lessons.toList()), parts, known, at, berlin).plan

    @Test fun theFirstTimeNothingIsNews() {
        val all = data(listOf(lesson("2027-01-08", "07:55", "08:40", "cancelled")), listOf(hw("a")), listOf(ex("x", "2027-01-15")))
        fun none(n: UntisRules.News) { assertNull(n.plan); assertNull(n.other) }
        val first = UntisRules.news(all, parts, JSONObject(), now, berlin)
        none(first)
        none(UntisRules.news(all, parts, first.known, now, berlin))
        // Homework that could not be read the first time is no flood of news the second time.
        val without = UntisRules.news(all, setOf("lessons"), JSONObject(), now, berlin)
        assertFalse(without.known.has("homework"))
        none(UntisRules.news(all, parts, without.known, now, berlin))
    }

    @Test fun whatFallsOutAndWhatItMeans() {
        val rest = arrayOf(lesson("2027-01-08", "09:20", "10:05", "normal", "Deutsch"), lesson("2027-01-08", "10:15", "11:00", "normal", "Bio"))
        val double = arrayOf(lesson("2027-01-08", "07:30", "08:15", "cancelled"), lesson("2027-01-08", "08:15", "09:00", "cancelled"))
        plan(*double, *rest)!!.let { assertEquals("Mathe fällt aus", it.title); assertEquals("Morgen, 7:30 bis 9:00 Uhr. Du hast erst um 9:20 Uhr.", it.text); assertEquals(emptyList<String>(), it.lines) }
        // Something else in that time: then you start as always.
        assertEquals("Morgen, 7:30 bis 9:00 Uhr.", plan(*double, *rest, lesson("2027-01-08", "07:30", "08:15", "normal", "Kunst"))!!.text)
        assertEquals("Morgen, 11:20 bis 12:05 Uhr. Du hast schon um 11:00 Uhr aus. Dazu steht: Fortbildung", plan(*rest, lesson("2027-01-08", "11:20", "12:05", "cancelled", info = "Fortbildung"))!!.text)
        assertEquals("Morgen, 7:30 bis 9:00 Uhr. Du hast morgen keine Schule.", plan(*double)!!.text)
        assertEquals("Vertretung in Mathe|Heute, 9:45 bis 10:30 Uhr.", plan(lesson("2027-01-07", "09:45", "10:30", "substitute", room = "A1"))!!.run { "$title|$text" })
        assertEquals("Änderung in Mathe|Übermorgen, 9:45 bis 10:30 Uhr, Raum A1.", plan(lesson("2027-01-09", "09:45", "10:30", "changed", room = "A1"))!!.run { "$title|$text" })
    }

    @Test fun severalInOneNotification() {
        val last = lesson("2027-01-07", "12:00", "12:45", "normal", "Deutsch")
        val got = plan(lesson("2027-01-07", "09:45", "10:30", "cancelled", "Bio"), last, lesson("2027-01-08", "07:30", "08:15", "cancelled"), lesson("2027-01-08", "08:35", "09:30", "normal", "Kunst"))!!
        assertEquals("2 Ausfälle|Bio fällt aus, Mathe fällt aus", "${got.title}|${got.text}")
        assertEquals(listOf("Heute, 9:45 bis 10:30 Uhr: Bio fällt aus", "Heute: Du hast erst um 12:00 Uhr.", "Morgen, 7:30 bis 8:15 Uhr: Mathe fällt aus", "Morgen: Du hast erst um 8:35 Uhr."), got.lines)
        assertEquals("2 Änderungen im Stundenplan", plan(lesson("2027-01-08", "09:45", "10:30", "cancelled", "Bio"), lesson("2027-01-08", "10:45", "11:30", "substitute"))!!.title)
    }

    @Test fun onlyWhatIsStillToCome() {
        assertNull(plan(lesson("2027-01-07", "07:55", "08:40", "cancelled")))
        assertNull(plan(lesson("2027-01-08", "07:55", "08:40", "normal")))
        val far = lesson("2027-01-10", "07:55", "08:40", "cancelled")
        assertNull(plan(far))
        assertEquals("Mathe fällt aus", plan(far, at = at(2027, 1, 9, 9))!!.title) // told when it comes near
        val known = UntisRules.news(data(listOf(lesson("2027-01-08", "07:55", "08:40", "substitute"))), parts, nothing, now, berlin).known
        assertNull(plan(lesson("2027-01-08", "07:55", "08:40", "substitute"), known = known))
        assertEquals("Mathe fällt aus", plan(lesson("2027-01-08", "07:55", "08:40", "cancelled"), known = known)!!.title) // after all
    }

    @Test fun takenBackAndOffAgain() {
        fun news(known: JSONObject, vararg l: String) = UntisRules.news(data(l.toList()), parts, known, now, berlin)
        val on = lesson("2027-01-08", "07:55", "08:40", "normal")
        val off = lesson("2027-01-08", "07:55", "08:40", "cancelled")
        val first = news(nothing, off)
        assertEquals("Morgen, 7:55 bis 8:40 Uhr. Du hast morgen keine Schule.", first.plan!!.text)
        val back = news(first.known, on)
        assertEquals("Mathe findet doch statt|Morgen, 7:55 bis 8:40 Uhr.", back.plan!!.run { "$title|$text" })
        assertNull(news(back.known, on).plan)
        val again = news(back.known, off)
        assertEquals("Mathe fällt aus", again.plan!!.title)
        // One group is off, the other has it: that is no taking back. And a day that came without anything changes nothing.
        assertNull(news(again.known, off, on).plan)
        val empty = news(again.known, lesson("2027-01-07", "09:45", "10:30", "normal"))
        assertNull(empty.plan)
        assertNull(news(empty.known, off).plan)
    }

    @Test fun newHomeworkAndExams() {
        val got = UntisRules.news(data(emptyList(), listOf(hw("a"), hw("b", done = true), hw("c", "2027-01-06")), listOf(ex("x", "2027-01-15"), ex("y", "2027-01-06"))), parts, nothing, now, berlin)
        assertNull(got.plan)
        assertEquals("2 Neuigkeiten aus der Schule", got.other!!.title)
        assertEquals(listOf("Neue Hausaufgabe in M: Bis 12.1.: S. 42", "Klausur in D am 15.1.: Neu in WebUntis"), got.other.lines)
        // An exam that moves is told again.
        assertEquals("Klausur in D am 18.1.", UntisRules.news(data(emptyList(), listOf(hw("a")), listOf(ex("x", "2027-01-18"))), parts, got.known, now, berlin).other!!.title)
        // A part that failed this time keeps what was known.
        assertEquals(got.known.getJSONArray("homework").toString(), UntisRules.news(data(), setOf("lessons"), got.known, now, berlin).known.getJSONArray("homework").toString())
    }

    @Test fun whenToLookNext() {
        val lessons = JSONArray("[${lesson("2027-01-08", "07:30", "08:15", "cancelled")},${lesson("2027-01-08", "12:15", "13:00", "normal")},${lesson("2027-01-11", "09:00", "09:45", "normal")}]")
        fun next(d: Int, h: Int, mi: Int = 0, list: JSONArray? = lessons) = UntisRules.nextLook(list, at(2027, 1, d, h, mi), berlin)
        assertEquals(at(2027, 1, 7, 18), next(7, 13))
        assertEquals(at(2027, 1, 7, 19), next(7, 18))
        assertEquals(at(2027, 1, 7, 22), next(7, 21, 3))
        assertEquals(at(2027, 1, 8, 6, 0), next(7, 22)) // 90 minutes before the first lesson, also when that one falls out
        assertEquals(at(2027, 1, 8, 6, 15), next(8, 6))
        assertEquals(at(2027, 1, 8, 6, 15), next(8, 6, 14))
        assertEquals(at(2027, 1, 8, 13, 0), next(8, 12, 45))
        assertEquals(at(2027, 1, 8, 18), next(8, 13))
        assertEquals(at(2027, 1, 9, 18), next(8, 23)) // Saturday: no school
        assertEquals(at(2027, 1, 11, 7, 30), next(10, 23))
        assertEquals(at(2027, 1, 8, 18), next(8, 6, 0, null))
        // The clock goes forward that night.
        assertEquals(at(2027, 3, 28, 6, 30), UntisRules.nextLook(JSONArray("[${lesson("2027-03-28", "08:00", "08:45", "normal")}]"), at(2027, 3, 27, 23), berlin))
        // A whole day's event doesn't wake the tablet all night.
        assertEquals(at(2027, 1, 8, 5), UntisRules.nextLook(JSONArray("[${lesson("2027-01-08", "00:00", "23:59", "normal")}]"), at(2027, 1, 7, 23), berlin))
    }

    // ----------------------------------------------------------------------- a visit
    private class Server(val answer: (String, JSONObject?) -> Any) {
        val asked = ArrayList<String>()
        val cookies = ArrayList<String>()
        fun visit(clock: Long, date: Long = 0) = UntisVisit("tolle schule", { path, body, cookie ->
            val b = body?.let { JSONObject(it) }
            asked.add(b?.getString("method") ?: path)
            cookies.add(cookie)
            when (val a = answer(b?.getString("method") ?: path, b)) {
                is UntisReply -> a
                is Int -> UntisReply(a, "")
                else -> UntisReply(200, a.toString(), if (b?.getString("method") == "getUserData2017") listOf("JSESSIONID=S1; Path=/WebUntis; HttpOnly") else emptyList(), date)
            }
        }, { clock })
    }
    private val me = """{"result":{"userData":{"elemType":"STUDENT","elemId":77,"schoolName":"Tolle Schule"}}}"""
    private fun error(code: Int) = """{"error":{"code":$code,"message":"x"}}"""
    private fun denied(why: UntisFault.Why, job: () -> Unit) {
        try { job() } catch (e: UntisFault) { return assertEquals(why, e.why) }
        fail("no fault")
    }
    private fun JSONObject.auth() = getJSONArray("params").getJSONObject(0)

    @Test fun keepsTheSecretInsteadOfThePassword() {
        val s = Server { method, body ->
            when (method) {
                "getAppSharedSecret" -> """{"result":"$secret"}""".also { assertEquals("geheim", body!!.auth().getString("password")) }
                "getUserData2017" -> me.also { assertEquals(UntisRules.totp(UntisRules.base32(secret)!!, now), body!!.auth().getJSONObject("auth").getString("otp")) }
                else -> fail(method)
            }
        }
        val v = s.visit(now)
        val key = v.first("max", "geheim")
        assertEquals(listOf(secret, "secret", "Tolle Schule"), listOf(key.secret, key.keeps, v.name))
    }

    @Test fun keepsThePasswordOnlyWithoutASecret() {
        val s = Server { method, _ -> when (method) { "getAppSharedSecret" -> error(-32601); "authenticate" -> """{"result":{"sessionId":"S2","personId":77,"personType":5}}"""; else -> fail(method) } }
        assertEquals("password", s.visit(now).first("max", "geheim").keeps)
    }

    @Test fun aWrongPasswordIsTriedOnce() {
        val s = Server { _, _ -> error(-8504) }
        denied(UntisFault.Why.DENIED) { s.visit(now).first("max", "falsch") }
        assertEquals(listOf("getAppSharedSecret"), s.asked)
        val again = Server { _, _ -> error(-8504) }
        denied(UntisFault.Why.DENIED) { again.visit(now, now).again("max", UntisVisit.Key(secret, "secret")) }
        assertEquals(1, again.asked.size)
        denied(UntisFault.Why.BUSY) { Server { _, _ -> 503 }.visit(now).first("max", "x") }
        denied(UntisFault.Why.BUSY) { Server { _, _ -> "<html>Wartung</html>" }.visit(now).first("max", "x") }
    }

    @Test fun aClockThatIsWrongIsPutRight() {
        val right = now + 300_000
        val s = Server { _, body -> if (body!!.auth().getJSONObject("auth").getString("otp") == UntisRules.totp(UntisRules.base32(secret)!!, right)) me else error(-8504) }
        s.visit(now, right).again("max", UntisVisit.Key(secret, "secret"))
        assertEquals(2, s.asked.size)
    }

    private fun signedIn(s: Server) = s.visit(now).apply { again("max", UntisVisit.Key(secret, "secret")) }
    private val weeks = Server { asked, _ ->
        when {
            asked == "getUserData2017" -> me
            asked == "getTimetable" -> error(-8509)
            "date=2027-01-04" in asked -> week(period(800, "CANCEL") + "," + period(900, "STANDARD", date = 20270107))
            "date=2026-12-21" in asked -> week(period(800, "STANDARD", date = 20261222) + "," + period(900, "STANDARD", date = 20261224)) // the 22nd is too long ago
            "date=2026-12-28" in asked -> 403
            "weekly" in asked -> week("")
            "homeworks" in asked -> UntisReply(302, "")
            "exams" in asked -> """{"data":{"exams":[]}}"""
            else -> fail(asked)
        }
    }
    private fun days(d: JSONObject) = d.getJSONArray("lessons").all().map { "${it["date"]} ${it["from"]}" }

    @Test fun takesTheWeeksWhenTheRpcIsForbidden() {
        val got = signedIn(weeks).everything(null, now, berlin)
        assertEquals(listOf("2026-12-24 09:00", "2027-01-07 09:00", "2027-01-08 08:00"), days(got.data))
        assertEquals(setOf("lessons", "exams"), got.parts)
        assertEquals("""["Die Hausaufgaben gibt deine Schule nicht über WebUntis heraus."]""", got.data.getJSONArray("notes").toString())
        assertEquals(0, got.data.getJSONArray("homework").length())
        assertTrue(weeks.asked.any { it == "/WebUntis/api/public/timetable/weekly/data?elementType=5&elementId=77&date=2027-01-04&formatId=1" })
        assertTrue(weeks.cookies.last().contains("JSESSIONID=S1"))
    }

    @Test fun aQuickLookOnlyChangesTheNextDays() {
        val old = data(listOf(lesson("2027-01-06", "08:00", "08:45", "normal"), lesson("2027-01-07", "08:00", "08:45", "normal"), lesson("2027-01-12", "08:00", "08:45", "normal")), listOf(hw("a")))
        val got = signedIn(weeks).quick(old, now, berlin)
        assertEquals(listOf("2027-01-06 08:00", "2027-01-07 09:00", "2027-01-08 08:00", "2027-01-12 08:00"), days(got.data))
        assertEquals(1, got.data.getJSONArray("homework").length())
        assertEquals(setOf("lessons"), got.parts)
        assertEquals(3, weeks.asked.size) // sign in, the refused request, one week
    }

    @Test fun oneRequestIsEnoughWhereItIsAllowed() {
        val s = Server { asked, _ -> when { asked == "getUserData2017" -> me; asked == "getTimetable" -> """{"result":[{"date":20270108,"startTime":755,"endTime":840,$m}]}"""; "homeworks" in asked -> throw IOException(); else -> 502 } }
        val got = signedIn(s).everything(data(emptyList(), listOf(hw("a")), listOf(ex("x", "2027-01-15"))), now, berlin)
        assertEquals(1, got.data.getJSONArray("lessons").length())
        assertFalse(s.asked.any { "weekly" in it })
        assertEquals(1, got.data.getJSONArray("homework").length())
        assertEquals(1, got.data.getJSONArray("exams").length())
        assertEquals(setOf("lessons"), got.parts)
    }

    @Test fun withoutANetworkEverythingStays() {
        var threw = false
        try { signedIn(Server { asked, _ -> if (asked == "getUserData2017") me else throw IOException() }).everything(null, now, berlin) } catch (_: IOException) { threw = true }
        assertTrue(threw)
        denied(UntisFault.Why.BUSY) { signedIn(Server { asked, _ -> if (asked == "getUserData2017") me else 503 }).everything(null, now, berlin) }
    }

    @Test fun findsWhoYouAreElsewhere() {
        val s = Server { asked, _ -> when { asked == "getUserData2017" -> """{"result":{"userData":{}}}"""; "app/config" in asked -> """{"data":{"loginServiceConfig":{"user":{"personId":12,"persons":[{"id":11,"type":2},{"id":12,"type":5}]}}}}"""
            asked == "getTimetable" -> """{"result":[]}"""; else -> 403 } }
        assertEquals(0, signedIn(s).lessons(now, berlin).length())
        assertTrue(s.asked.any { "elementType=5&elementId=12" in it })
        val parent = signedIn(Server { asked, _ -> if (asked == "getUserData2017") """{"result":{}}""" else 403 }).everything(null, now, berlin)
        assertEquals("Zu diesem Konto gehört kein eigener Stundenplan.", parent.data.getJSONArray("notes").getString(0))
    }
}
