package com.ultron.phone

import java.util.Calendar
import java.util.TimeZone
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class WidgetRulesTest {
    private val zone = TimeZone.getTimeZone("Europe/Berlin")
    private fun at(d: Int, h: Int, m: Int = 0) = Calendar.getInstance(zone).apply { clear(); set(2027, 0, d, h, m) }.timeInMillis
    private fun l(d: Int, from: String, to: String, name: String, kind: String = "normal", room: String = "A12") = """{"date":"2027-01-0$d","from":"$from","to":"$to","subject":"X","name":"$name","room":"$room","kind":"$kind","info":""}"""
    private val plan = JSONArray("[" + listOf(
        l(7, "08:00", "08:45", "Deutsch", "cancelled"), l(7, "08:50", "09:35", "Mathe"), l(7, "09:40", "10:25", "Mathe"), l(7, "10:45", "11:30", "Bio", "substitute", ""),
        l(8, "08:00", "08:45", "Sport"), "{\"date\":\"kaputt\"}",
    ).joinToString(",") + "]")
    private fun say(now: Long) = WidgetRules.next(plan, now, zone)?.let { "${it.head}|${it.name}|${it.time}|${it.off}" }

    @Test fun theNextLesson() {
        assertEquals("Als Nächstes|Mathe|8:50 bis 10:25, A12|Fällt aus: Deutsch", say(at(7, 7)))
        assertEquals("Jetzt|Mathe|8:50 bis 10:25, A12|", say(at(7, 9)))
        assertEquals("Als Nächstes|Bio|10:45 bis 11:30, Vertretung|", say(at(7, 10, 30)))
        assertEquals("Morgen|Sport|8:00 bis 8:45, A12|", say(at(7, 12)))
        assertEquals("Freitag", WidgetRules.next(JSONArray("[" + l(8, "08:00", "08:45", "Sport") + "]"), at(4, 12), zone)!!.head)
        assertNull(say(at(8, 9)))
        assertNull(WidgetRules.next(null, 0, zone))
    }
    @Test fun whenItIsOutOfDate() {
        assertEquals(at(7, 8, 50), WidgetRules.next(plan, at(7, 7), zone)!!.until)
        assertEquals(at(7, 10, 25), WidgetRules.next(plan, at(7, 9), zone)!!.until)
    }
}
