package com.ultron.phone

import java.util.Calendar
import java.util.TimeZone
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RemindRulesTest {
    @Test fun distance() {
        assertEquals(0f, RemindRules.metres(50.9413, 6.9583, 50.9413, 6.9583), 0.1f)
        assertEquals(477_000f, RemindRules.metres(50.9413, 6.9583, 52.5200, 13.4050), 3_000f) // Köln to Berlin
        assertEquals(111f, RemindRules.metres(50.0, 7.0, 50.001, 7.0), 1f)
    }

    @Test fun aWobblyPositionChangesNothing() {
        assertEquals(true, RemindRules.there(null, 100f))
        assertEquals(true, RemindRules.there(true, 200f))
        assertEquals(false, RemindRules.there(false, 200f))
        assertNull(RemindRules.there(null, 200f))
        assertEquals(false, RemindRules.there(true, 300f))
    }

    @Test fun firesWhenYouComeOrGo() {
        assertTrue(RemindRules.crossed(false, true, leave = false))
        assertFalse(RemindRules.crossed(true, false, leave = false))
        assertTrue(RemindRules.crossed(true, false, leave = true))
        assertFalse(RemindRules.crossed(false, true, leave = true))
        assertFalse(RemindRules.crossed(null, true, leave = false)) // you were there already when you set it
        assertFalse(RemindRules.crossed(true, true, leave = false))
        assertFalse(RemindRules.crossed(true, null, leave = true))
    }

    @Test fun notTwiceInTenMinutes() {
        assertTrue(RemindRules.again(0, 5))
        assertFalse(RemindRules.again(1_000, 2_000))
        assertTrue(RemindRules.again(1_000, 1_000 + RemindRules.GAP))
        assertTrue(RemindRules.again(9_000, 1_000)) // the clock was set back
    }

    @Test fun everyDayAtThatTime() {
        val berlin = TimeZone.getTimeZone("Europe/Berlin")
        fun at(mo: Int, d: Int, h: Int, mi: Int = 0) = Calendar.getInstance(berlin).apply { clear(); set(2027, mo - 1, d, h, mi) }.timeInMillis
        assertEquals(at(1, 5, 7, 30), RemindRules.next(at(1, 5, 6), 7, 30, berlin))
        assertEquals(at(1, 6, 7, 30), RemindRules.next(at(1, 5, 7, 30), 7, 30, berlin))
        assertEquals(at(2, 1, 7), RemindRules.next(at(1, 31, 8), 7, 0, berlin))
        assertEquals(at(3, 28, 7), RemindRules.next(at(3, 27, 8), 7, 0, berlin)) // an hour shorter that night
    }

    @Test fun whatIsDueAndWhatComesNext() {
        val h = 3_600_000L
        assertEquals(listOf(1, 2) to 30 * h, RemindRules.due(listOf(7 * h, 19 * h, 20 * h, 30 * h, 40 * h), 20 * h)) // 7 is long gone: the tablet was off
        assertEquals(emptyList<Int>() to 30 * h, RemindRules.due(listOf(30 * h), 20 * h))
        assertEquals(emptyList<Int>() to null, RemindRules.due(emptyList(), 20 * h))
    }

    @Test fun minutesLeftOfTheLernzeit() {
        val m = 60_000L
        val times = listOf(0L, 25 * m, 30 * m, 55 * m)
        assertEquals(25L, RemindRules.left(times, 0))
        assertEquals(1L, RemindRules.left(times, 25 * m - 1))
        assertEquals(null, RemindRules.left(times, 25 * m)) // the break is yours
        assertEquals(5L, RemindRules.left(times, 50 * m))
        assertEquals(null, RemindRules.left(emptyList(), 5))
    }
}
