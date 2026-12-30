package com.ultron.phone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin

class PenRulesTest {
    private fun ring(x: Float, y: Float, r: Float, part: Float = 1f) = (0..60).map { (it / 60.0 * 2 * PI * part).let { a -> Dot(x + r * cos(a).toFloat(), y + r * sin(a).toFloat()) } }
    private fun BooleanArray.at(x: Int, y: Int, width: Int) = this[y * width + x]

    // ---------------------------------------------------------------- mask
    @Test fun keepsTheInsideAndARimAndNothingElse() {
        val keep = PenRules.mask(ring(50f, 50f, 30f), 100, 100, 5f)
        for (y in 0 until 100) for (x in 0 until 100) {
            val away = hypot(x + 0.5f - 50, y + 0.5f - 50)
            if (away < 34) assertTrue("$x $y", keep.at(x, y, 100))
            if (away > 36.5) assertFalse("$x $y", keep.at(x, y, 100))
        }
    }

    @Test fun closesAnOpenLine() {
        val keep = PenRules.mask(ring(50f, 50f, 40f, 0.75f), 100, 100, 1f) // the upper right quarter is missing
        assertTrue(keep.at(50, 50, 100))
        assertTrue(keep.at(65, 40, 100)) // inside the straight line that closes it
        assertFalse(keep.at(77, 23, 100)) // beyond it
    }

    @Test fun anEightKeepsBothHalvesAndOverlapsStay() {
        val eight = listOf(Dot(10f, 10f), Dot(90f, 90f), Dot(90f, 10f), Dot(10f, 90f))
        val keep = PenRules.mask(eight, 100, 100, 0f)
        assertTrue(keep.at(80, 50, 100))
        assertTrue(keep.at(20, 50, 100))
        assertFalse(keep.at(50, 15, 100))
        val twice = PenRules.mask(ring(50f, 50f, 30f) + ring(50f, 50f, 30f), 100, 100, 1f)
        assertTrue(twice.at(50, 50, 100))
    }

    @Test fun staysInsideThePicture() {
        val keep = PenRules.mask(ring(0f, 0f, 60f), 50, 40, 5f)
        assertEquals(50 * 40, keep.size)
        assertTrue(keep.at(0, 0, 50))
        assertTrue(PenRules.mask(listOf(Dot(5f, 5f), Dot(5f, 5f), Dot(5f, 5f)), 10, 10, 2f).at(5, 5, 10)) // all in one place
    }

    // ------------------------------------------------------------ box, size
    @Test fun theBoxHoldsTheRimAndEndsAtTheScreen() {
        assertEquals(Area(10, 10, 90, 90), PenRules.box(ring(50f, 50f, 30f), 10f, 2800, 1752))
        assertEquals(Area(0, 0, 40, 40), PenRules.box(ring(0f, 0f, 30f), 10f, 2800, 1752))
        assertEquals(Area(2760, 1712, 2800, 1752), PenRules.box(ring(2800f, 1752f, 30f), 10f, 2800, 1752))
        assertEquals(Area(2799, 1751, 2800, 1752), PenRules.box(listOf(Dot(9e3f, 9e3f)), 1f, 2800, 1752)) // never empty
    }

    @Test fun tooSmallIsNoCircle() {
        assertTrue(PenRules.enough(ring(500f, 500f, 60f), 2f))
        assertFalse(PenRules.enough(ring(500f, 500f, 10f), 2f))
        assertFalse(PenRules.enough((0..50).map { Dot(it * 10f, 500f + it % 3) }, 2f)) // a line under a word
        assertFalse(PenRules.enough(listOf(Dot(0f, 0f), Dot(500f, 500f)), 2f))
        assertFalse(PenRules.enough(emptyList(), 2f))
    }

    @Test fun shrinksTheLargeAndEnlargesTheTiny() {
        assertEquals(1280 to 801, PenRules.size(2800, 1752))
        assertEquals(1280 to 1280, PenRules.size(1280, 1280))
        assertEquals(900 to 200, PenRules.size(900, 200))
        assertEquals(400 to 100, PenRules.size(200, 50))
        assertEquals(1280 to 1, PenRules.size(2800, 1))
        for (w in 1..2800 step 7) PenRules.size(w, 300).let { assertTrue("$w", it.first <= 1280 && it.second <= 1280 && it.first <= 2 * w) }
    }

    // ------------------------------------------------------------- pen, palm
    @Test fun thePenWinsOverThePalm() {
        assertTrue(PenRules.begins(pen = true, drawing = true, byPen = false, sincePen = 9_999)) // the palm came first
        assertFalse(PenRules.begins(pen = false, drawing = true, byPen = true, sincePen = 0)) // the palm comes second
        assertFalse(PenRules.begins(pen = false, drawing = false, byPen = true, sincePen = 300)) // and stays when the pen lifts
        assertFalse(PenRules.begins(pen = true, drawing = true, byPen = true, sincePen = 0))
        assertTrue(PenRules.begins(pen = false, drawing = false, byPen = false, sincePen = 5_000)) // a finger alone may
        assertFalse(PenRules.begins(pen = false, drawing = true, byPen = false, sincePen = 5_000)) // a second finger not
    }

    @Test fun thePenButtonDrawsAsWell() {
        assertEquals(listOf(0, 1, 2, 3, 5), listOf(211, 212, 213, 214, 5).map(PenRules::action))
    }

    // ------------------------------------------------------------------ bar
    private val room = Area(16, 60, 2784, 1700)

    @Test fun theBarIsAlwaysOnTheScreen() {
        assertEquals(700 to 620, PenRules.place(Area(900, 400, 1100, 600), 600, 100, room, 20))
        assertEquals(16 to 620, PenRules.place(Area(0, 400, 80, 600), 600, 100, room, 20))
        assertEquals(2184 to 1380, PenRules.place(Area(2700, 1500, 2800, 1752), 600, 100, room, 20)) // above
        assertEquals(1100 to 1600, PenRules.place(Area(0, 0, 2800, 1752), 600, 100, room, 20)) // everything circled
        for (l in 0..2700 step 90) for (t in 0..1700 step 90) PenRules.place(Area(l, t, l + 100, t + 52), 600, 100, room, 20).let { (x, y) ->
            assertTrue("$l $t: $x $y", x >= room.left && x + 600 <= room.right && y >= room.top && y + 100 <= room.bottom)
        }
        assertEquals(16 to 60, PenRules.place(Area(0, 0, 50, 50), 9_000, 9_000, room, 20)) // larger than the screen: its start is to be seen
    }

    @Test fun breaksTheButtonsIntoRows() {
        assertEquals(listOf(listOf(0, 1, 2, 3)), PenRules.rows(listOf(100, 100, 100, 100), 400))
        assertEquals(listOf(listOf(0, 1), listOf(2, 3)), PenRules.rows(listOf(100, 200, 200, 100), 399))
        assertEquals(listOf(listOf(0), listOf(1)), PenRules.rows(listOf(900, 100), 400)) // wider than the screen
        assertEquals(emptyList<List<Int>>(), PenRules.rows(emptyList(), 400))
    }

    // --------------------------------------------------------------- others
    @Test fun knowsAHiddenApp() {
        assertTrue(PenRules.black(IntArray(9) { 0xFF000000.toInt() }))
        assertFalse(PenRules.black(IntArray(9) { if (it == 4) 0xFF000001.toInt() else 0xFF000000.toInt() }))
    }

    @Test fun saysWhatIsMissing() {
        assertTrue(PenRules.said("off").contains("Bedienungshilfen"))
        assertTrue(PenRules.said("blocked").contains("Banking"))
        assertEquals("", PenRules.said(PenRules.SHOWN))
        assertEquals("", PenRules.said(PenRules.ENDED))
        assertTrue(PenRules.said("anything else").isNotEmpty())
    }
}
