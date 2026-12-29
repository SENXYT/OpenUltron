package com.ultron.phone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LiveRulesTest {
    // ------------------------------------------------------------- trigger
    @Test fun oneHighScoreIsNotTheWord() {
        val t = Trigger(0.5f, 2, 2_000)
        for ((i, s) in listOf(0.9f, 0.1f, 0.1f, 0.9f, 0.1f, 0.1f).withIndex()) assertFalse(t.hear(s, i * 80L))
    }

    @Test fun twoOfThreeAre() {
        val t = Trigger(0.5f, 2, 2_000)
        assertFalse(t.hear(0.9f, 0))
        assertFalse(t.hear(0.2f, 80))
        assertTrue(t.hear(0.5f, 160)) // exactly the threshold counts
    }

    @Test fun onceNotTwice() {
        val t = Trigger(0.5f, 2, 2_000)
        t.hear(0.9f, 0)
        assertTrue(t.hear(0.9f, 80))
        for (now in 160L until 2_080 step 80) assertFalse(t.hear(0.99f, now))
        assertFalse(t.hear(0.9f, 2_080)) // starts counting afresh
        assertTrue(t.hear(0.9f, 2_160))
    }

    @Test fun forgetsHalfAWord() {
        val t = Trigger(0.5f, 2, 2_000)
        t.hear(0.9f, 0)
        t.forget()
        assertFalse(t.hear(0.9f, 80))
    }

    @Test fun aBrokenScoreIsNoHit() {
        val t = Trigger(0.5f, 1, 2_000)
        assertFalse(t.hear(Float.NaN, 0))
    }

    // ---------------------------------------------------------------- gate
    private fun Gate.hear(rms: Float, times: Int): Gate { repeat(times) { hear(rms) }; return this }

    @Test fun closesInAQuietRoomAndOpensAtOnce() {
        val g = Gate()
        assertTrue(g.open) // the first moments count
        g.hear(15f, 18)
        assertTrue(g.open)
        g.hear(15f)
        assertFalse(g.open)
        g.hear(400f)
        assertTrue(g.open)
        g.hear(15f, 10).hear(400f, 1).hear(15f, 18) // a pause in the sentence
        assertTrue(g.open)
        g.hear(15f)
        assertFalse(g.open)
    }

    @Test fun getsUsedToAFan() {
        val g = Gate().hear(15f, 30).hear(150f, 5)
        assertTrue(g.open)
        g.hear(150f, 600) // 48 seconds
        assertFalse(g.open)
        g.hear(400f)
        assertTrue(g.open)
    }

    @Test fun staysOpenWhileSomebodyTalks() {
        val g = Gate().hear(20f, 30)
        repeat(300) { g.hear(600f, 4).hear(30f, 1); assertTrue(g.open) } // 2 minutes, with the gaps speech has
    }

    @Test fun aMutedMicrophoneTeachesNothing() {
        val g = Gate().hear(0f, 100)
        assertFalse(g.open)
        g.hear(50f, 19 + 1) // the room's noise, not speech, though louder than nothing
        assertFalse(g.open)
    }

    // ---------------------------------------------------------------- ring
    private fun chunk(value: Int) = ShortArray(LiveRules.CHUNK) { value.toShort() }

    @Test fun keepsOnlyTheLast() {
        val r = Ring(3)
        for (i in 1..5) r.add(chunk(i), 0)
        val got = ArrayList<Int>()
        r.replay { s, at -> got.add(s[at].toInt()); assertEquals(s[at], s[at + LiveRules.CHUNK - 1]); true }
        assertEquals(listOf(3, 4, 5), got)
    }

    @Test fun replayStopsWhenToldTo() {
        val r = Ring(3)
        var n = 0
        r.replay { _, _ -> ++n < 2 }
        assertEquals(2, n)
    }

    @Test fun wipeLeavesNothing() {
        val r = Ring(2)
        r.add(chunk(9), 0)
        r.wipe()
        r.replay { s, _ -> assertTrue(s.all { it.toInt() == 0 }); true }
        r.hiss()
        r.replay { s, at -> assertTrue(LiveRules.rms(s, at, LiveRules.CHUNK) in 1f..10f); true }
    }

    @Test fun loudness() {
        assertEquals(0f, LiveRules.rms(ShortArray(100), 0, 100), 0f)
        assertEquals(32768f, LiveRules.rms(ShortArray(LiveRules.CHUNK) { Short.MIN_VALUE }, 0, LiveRules.CHUNK), 1f)
        assertEquals(5f, LiveRules.rms(shortArrayOf(900, 5, -5, 900), 1, 2), 0.001f)
    }

    // ---------------------------------------------------------------- mail
    @Test fun aFreshEventIsHandedOnOnce() {
        val m = Mail()
        assertNull(m.take(0))
        m.put("word", 1_000)
        assertEquals("word", m.take(11_000))
        assertNull(m.take(11_000))
        assertFalse(m.missed(30_000))
    }

    @Test fun anOldOneIsNot() {
        val m = Mail()
        m.put("orb", 1_000)
        assertFalse(m.missed(5_000))
        assertTrue(m.missed(11_100))
        assertFalse(m.missed(11_200))
        m.put("orb", 20_000)
        assertNull(m.take(30_001))
    }

    @Test fun stopIsNotTalkedOver() {
        val m = Mail()
        m.put("word", 0)
        m.put("stop", 10)
        m.put("orb", 20)
        assertEquals("stop", m.take(30))
        m.put("stop", 100)
        m.forget()
        assertNull(m.take(110))
    }

    // --------------------------------------------------------------- errors
    @Test fun waitsLongerEachTimeButNeverForever() {
        assertEquals(listOf(1_000L, 2_000L, 4_000L, 8_000L, 16_000L, 32_000L, 60_000L, 60_000L), (1..8).map(LiveRules::backoff))
        assertEquals(60_000L, LiveRules.backoff(Int.MAX_VALUE))
        assertEquals(1_000L, LiveRules.backoff(0))
    }

    // ------------------------------------------------------------------ orb
    private val wide = Area(0, 40, 2800, 1700)
    private val tall = Area(0, 60, 1752, 2700)

    @Test fun snapsToTheNearerSide() {
        assertFalse(LiveRules.dock(900, 500, wide, 128).right)
        assertTrue(LiveRules.dock(1_500, 500, wide, 128).right)
        assertEquals(0 to 40, LiveRules.dock(-50, -900, wide, 128).at(wide, 128))
        assertEquals(2_672 to 1_572, LiveRules.dock(9_000, 9_000, wide, 128).at(wide, 128))
    }

    @Test fun staysWhereYouLeftIt() {
        val d = LiveRules.dock(2_600, 800, wide, 128)
        assertEquals(2_672 to 800, d.at(wide, 128))
        val (x, y) = d.at(tall, 128) // turned: same side, same share of the height, all of it visible
        assertEquals(tall.right - 128, x)
        assertTrue(y in tall.top..tall.bottom - 128)
        assertEquals((800 - 40) / 1_532f, (y - 60) / 2_512f, 0.001f)
    }

    @Test fun aScreenSmallerThanTheOrb() {
        val tiny = Area(10, 10, 60, 60)
        assertEquals(10 to 10, LiveRules.dock(20, 20, tiny, 128).at(tiny, 128))
        assertEquals(0 to 40, Dock(false, Float.NEGATIVE_INFINITY).at(wide, 128))
    }

    // --------------------------------------------------------- notification
    @Test fun saysWhatYouCanDo() {
        assertEquals("Sag „Ultron“ oder tippe hier.", LiveRules.note(word = true, taken = false, broken = false))
        assertTrue("belegt" in LiveRules.note(word = true, taken = true, broken = false))
        assertTrue("Weckwort geht" in LiveRules.note(word = true, taken = true, broken = true))
        for (taken in listOf(true, false)) assertEquals("Tippe hier, um Ultron zu öffnen.", LiveRules.note(word = false, taken = taken, broken = true))
    }
}
