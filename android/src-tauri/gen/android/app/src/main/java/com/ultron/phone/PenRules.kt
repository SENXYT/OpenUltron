package com.ultron.phone

import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

/** A place on the frozen screen, in its pixels. */
data class Dot(val x: Float, val y: Float)

/** The pen circle without Android (PenCircle.kt): tested in PenRulesTest. */
object PenRules {
    const val LONGEST = 1280 // of the picture an AI gets
    const val RIM = 6 // dp around the line that still belong to it
    const val SHOWN = "shown" // how a start ends when you can draw
    const val ENDED = "ended" // it was called off meanwhile: nothing to say

    /** What you hear when there is no circle to draw. Empty: nothing. */
    fun said(state: String): String = when (state) {
        SHOWN, ENDED -> ""
        "old" -> "Der Stift-Kreis braucht Android 11 oder neuer."
        "off" -> "Dafür muss Ultron Pilot an sein: Android-Einstellungen, Bedienungshilfen, Installierte Apps, Ultron Pilot."
        "right" -> "Android gibt mir noch kein Bild vom Bildschirm. Schalte Ultron Pilot in den Bedienungshilfen einmal aus und wieder ein." // switched on before an update
        "locked" -> "Das Tablet ist gesperrt. Entsperr es zuerst."
        "blocked" -> "Von Banking- und Passwort-Apps mache ich kein Bild."
        "secure" -> "Hier sehe ich nur Schwarz. Diese App erlaubt kein Bild."
        "busy" -> "Ich bin gerade noch mit etwas anderem beschäftigt. Versuch es gleich noch einmal."
        else -> "Das Bild vom Bildschirm hat nicht geklappt. Versuch es noch einmal."
    }

    /** Samsung reports a pen whose button is held with numbers of its own (211 down, 212 up, 213 move, 214 cancel). */
    fun action(masked: Int): Int = if (masked in 211..214) masked - 211 else masked

    /** May this touch begin a line? The pen always, unless it draws already. A finger or palm only when nothing draws and the pen isn't near. */
    fun begins(pen: Boolean, drawing: Boolean, byPen: Boolean, sincePen: Long): Boolean =
        if (pen) !(drawing && byPen) else !drawing && sincePen > 1_000

    /** Big enough to be a circle, not a tap or a line under a word. */
    fun enough(loop: List<Dot>, density: Float): Boolean {
        if (loop.size < 3) return false
        val w = loop.maxOf { it.x } - loop.minOf { it.x }
        val h = loop.maxOf { it.y } - loop.minOf { it.y }
        return min(w, h) >= 16 * density && max(w, h) >= 32 * density
    }

    /** The box around the loop and its rim, inside a picture of [width] x [height]. */
    fun box(loop: List<Dot>, rim: Float, width: Int, height: Int): Area {
        val left = (loop.minOf { it.x } - rim).toInt().coerceIn(0, width - 1)
        val top = (loop.minOf { it.y } - rim).toInt().coerceIn(0, height - 1)
        return Area(left, top, (loop.maxOf { it.x } + rim).roundToInt().coerceIn(left + 1, width), (loop.maxOf { it.y } + rim).roundToInt().coerceIn(top + 1, height))
    }

    /** How large the cut-out goes to the AI: at most [LONGEST], a tiny one up to twice its size. */
    fun size(width: Int, height: Int): Pair<Int, Int> {
        val longest = max(width, height)
        val scale = if (longest * 2 <= LONGEST) 2f else min(1f, LONGEST.toFloat() / longest)
        return max(1, (width * scale).roundToInt()) to max(1, (height * scale).roundToInt())
    }

    /**
     * Which pixels of the cut-out you circled: those inside the line or within [rim] of it. Its end is joined to its start,
     * and where the line crosses itself every part counts.
     */
    fun mask(loop: List<Dot>, width: Int, height: Int, rim: Float): BooleanArray {
        val keep = BooleanArray(width * height)
        val edges = loop.indices.map { loop[it] to loop[(it + 1) % loop.size] }
        for (y in 0 until height) {
            val at = y + 0.5f
            val crossings = edges.filter { (a, b) -> (a.y <= at) != (b.y <= at) }
                .map { (a, b) -> a.x + (at - a.y) / (b.y - a.y) * (b.x - a.x) to if (a.y < b.y) 1 else -1 }.sortedBy { it.first }
            var wound = 0
            for (i in 0 until crossings.size - 1) {
                wound += crossings[i].second
                if (wound != 0) fill(keep, y, crossings[i].first, crossings[i + 1].first, width)
            }
            for ((a, b) in edges) if (at >= min(a.y, b.y) - rim && at <= max(a.y, b.y) + rim) near(a, b, at, rim)?.let { (from, to) -> fill(keep, y, from, to, width) }
        }
        return keep
    }

    private fun fill(keep: BooleanArray, y: Int, from: Float, to: Float, width: Int) {
        for (x in max(0, (from - 0.5f).roundToInt()) until min(width, (to + 0.5f).roundToInt())) keep[y * width + x] = true
    }

    /** From where to where the row [y] is within [rim] of the line from [a] to [b]: around its ends, and along it. */
    private fun near(a: Dot, b: Dot, y: Float, rim: Float): Pair<Float, Float>? {
        var from = Float.MAX_VALUE
        var to = -Float.MAX_VALUE
        fun add(x: Float) { from = min(from, x); to = max(to, x) }
        for (end in listOf(a, b)) {
            val up = y - end.y
            if (up * up <= rim * rim) sqrt(rim * rim - up * up).let { add(end.x - it); add(end.x + it) }
        }
        val length = hypot(b.x - a.x, b.y - a.y)
        if (length > 0) {
            // The long sides of the band, where they cross the row.
            val dx = -(b.y - a.y) / length * rim
            val dy = (b.x - a.x) / length * rim
            for (s in listOf(1, -1)) {
                val fromY = a.y + s * dy
                val toY = b.y + s * dy
                if (fromY != toY && y >= min(fromY, toY) && y <= max(fromY, toY)) add(a.x + s * dx + (y - fromY) / (toY - fromY) * (b.x - a.x))
            }
        }
        return if (from > to) null else from to to
    }

    /** Nothing but black: the app hides itself from pictures. */
    fun black(pixels: IntArray): Boolean = pixels.all { it and 0xFFFFFF == 0 }

    /** Buttons of these widths in rows of at most [room]: the numbers of each row's buttons. */
    fun rows(widths: List<Int>, room: Int): List<List<Int>> {
        val rows = ArrayList<MutableList<Int>>()
        var used = 0
        for ((i, w) in widths.withIndex()) {
            if (rows.isEmpty() || used + w > room) { rows.add(mutableListOf()); used = 0 }
            rows.last().add(i)
            used += w
        }
        return rows
    }

    /** Where the bar goes: under the circle, else above it, else over its lower end. Always inside [room]. */
    fun place(cut: Area, width: Int, height: Int, room: Area, gap: Int): Pair<Int, Int> {
        val x = ((cut.left + cut.right - width) / 2).coerceIn(room.left, max(room.left, room.right - width))
        val y = when {
            cut.bottom + gap + height <= room.bottom -> max(room.top, cut.bottom + gap)
            cut.top - gap - height >= room.top -> cut.top - gap - height
            else -> max(room.top, room.bottom - height)
        }
        return x to y
    }
}
