package com.ultron.phone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DockRulesTest {
    @Test fun aFullBatteryOnTheCableCounts() {
        assertTrue(DockRules.charging(5, 1)) // BATTERY_STATUS_FULL
        assertTrue(DockRules.charging(2, 0))
        assertFalse(DockRules.charging(3, 0))
        assertFalse(DockRules.charging(-1, 0))
    }

    @Test fun percent() {
        assertEquals(50, DockRules.percent(100, 200))
        assertEquals(-1, DockRules.percent(-1, 100))
        assertEquals(-1, DockRules.percent(5, 0))
    }
}
