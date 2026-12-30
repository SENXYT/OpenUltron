package com.ultron.phone

import java.util.Calendar
import java.util.TimeZone
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CalendarRulesTest {
    private val berlin = TimeZone.getTimeZone("Europe/Berlin")
    private val utc = TimeZone.getTimeZone("UTC")
    private fun at(zone: TimeZone, y: Int, m: Int, d: Int, h: Int = 0) = Calendar.getInstance(zone).apply { clear(); set(y, m - 1, d, h, 0) }.timeInMillis

    @Test
    fun aWholeDayIsKeptAtMidnightUtc() {
        assertEquals(at(utc, 2027, 1, 1), CalendarRules.toUtcDay(at(berlin, 2027, 1, 1), berlin))
        assertEquals(at(berlin, 2027, 1, 1), CalendarRules.toLocalDay(at(utc, 2027, 1, 1), berlin))
        val pacific = TimeZone.getTimeZone("America/Los_Angeles")
        assertEquals(at(pacific, 2027, 1, 1), CalendarRules.toLocalDay(at(utc, 2027, 1, 1), pacific))
    }

    @Test
    fun theClockChangeKeepsTheDays() {
        // 28 March 2027 has 23 hours, 31 October 25.
        for ((y, m, d) in listOf(Triple(2027, 3, 28), Triple(2027, 10, 31))) {
            val (start, end) = CalendarRules.span(at(berlin, y, m, d), at(berlin, y, m, d + 1), true, berlin)
            assertEquals(at(utc, y, m, d), start)
            assertEquals(86_400_000L, end - start)
        }
    }

    @Test
    fun anEntryAlwaysEndsAfterItBegins() {
        assertEquals(1000L to 3_601_000L, CalendarRules.span(1000, 0, false, berlin))
        assertEquals(1000L to 5000L, CalendarRules.span(1000, 5000, false, berlin))
        val day = at(berlin, 2027, 1, 1)
        assertEquals(86_400_000L, CalendarRules.span(day, day, true, berlin).let { it.second - it.first })
        assertEquals(3 * 86_400_000L, CalendarRules.span(day, at(berlin, 2027, 1, 4), true, berlin).let { it.second - it.first })
    }

    @Test
    fun whatTouchesAStretch() {
        assertTrue(CalendarRules.overlaps(5, 15, 10, 20))
        assertTrue(CalendarRules.overlaps(10, 10, 10, 20))
        assertFalse(CalendarRules.overlaps(0, 10, 10, 20))
        assertFalse(CalendarRules.overlaps(20, 30, 10, 20))
    }

    @Test
    fun textFromOthersIsOneShortLine() {
        assertEquals("a b c", CalendarRules.clean(" a\n\tb‮ c ", 100))
        assertEquals(100, CalendarRules.clean("x".repeat(500), CalendarRules.TITLE).length)
        assertEquals("", CalendarRules.clean(null, 10))
    }

    @Test
    fun whichCalendarGetsANewEntry() {
        val a = CalendarRules.Cal(1, "a", "x", false)
        val b = CalendarRules.Cal(2, "b", "x", true)
        assertEquals(a, CalendarRules.pick(listOf(a, b), "1"))
        assertEquals(b, CalendarRules.pick(listOf(a, b), ""))
        assertEquals(b, CalendarRules.pick(listOf(a, b), "9"))
        assertEquals(a, CalendarRules.pick(listOf(a), ""))
        assertNull(CalendarRules.pick(emptyList(), "1"))
    }
}
