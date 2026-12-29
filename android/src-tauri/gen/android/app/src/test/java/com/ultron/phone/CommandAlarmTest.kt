package com.ultron.phone

import java.util.Calendar
import org.junit.Assert.assertEquals
import org.junit.Test

class CommandAlarmTest {
    private fun at(h: Int, m: Int, s: Int) = Calendar.getInstance().apply { set(2026, Calendar.DECEMBER, 22, h, m, s); set(Calendar.MILLISECOND, 0) }

    @Test fun anAlarmStandsInForATimerAndIsNeverEarly() {
        assertEquals(5 to 2, alarmFor(at(4, 37, 0), 25 * 60))
        assertEquals(5 to 3, alarmFor(at(4, 37, 1), 25 * 60)) // 5:02:01 would be missed by a 5:02 alarm
        assertEquals(0 to 10, alarmFor(at(23, 50, 0), 20 * 60)) // past midnight
    }

    @Test fun someTimersNoAlarmCanStandInFor() {
        assertEquals(null, alarmFor(at(4, 37, 0), 30)) // under a minute
        assertEquals(null, alarmFor(at(4, 37, 30), 86_400)) // would ring today, not tomorrow
    }

    @Test fun saysTimesInGerman() {
        assertEquals("7:05 Uhr", CommandPlugin.clock(7, 5))
        assertEquals("0:00 Uhr", CommandPlugin.clock(0, 0))
        assertEquals("19:30 Uhr", CommandPlugin.clock(19, 30))
        assertEquals("1 Stunde 5 Minuten", CommandPlugin.span(3900))
        assertEquals("10 Minuten", CommandPlugin.span(600))
        assertEquals("2 Stunden 1 Minute 1 Sekunde", CommandPlugin.span(7261))
        assertEquals("30 Sekunden", CommandPlugin.span(30))
    }
}
