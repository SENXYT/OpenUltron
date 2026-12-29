package com.ultron.phone

import kotlin.math.max
import kotlin.math.roundToInt
import kotlin.math.sqrt
import kotlin.random.Random

/** The part of the screen the orb may use, in pixels. */
data class Area(val left: Int, val top: Int, val right: Int, val bottom: Int)

/** Where the orb rests: which side, and how far down (0 top, 1 bottom). Survives turning the tablet. */
data class Dock(val right: Boolean, val down: Float) {
    /** The orb's upper left corner. */
    fun at(area: Area, size: Int): Pair<Int, Int> =
        (if (right) max(area.left, area.right - size) else area.left) to
            area.top + (max(0, area.bottom - area.top - size) * down.coerceIn(0f, 1f)).roundToInt()
}

/** What decides in the background (LiveService.kt, WakeWord.kt), without Android: tested in LiveRulesTest. */
object LiveRules {
    // The wake word, tuned here and nowhere else.
    const val THRESHOLD = 0.9f // the model's score, 0 to 1
    const val HITS = 3 // this many of 3 scores in a row; measured in scripts/wakeword
    const val COOLDOWN = 2_000L

    const val RATE = 16_000
    const val CHUNK = 1_280 // 80 ms: one score each

    const val KEEP = 10_000L // an event nobody waited for is still worth telling
    const val PATIENCE = 90_000L // the page never said ready: listen again

    /** Pause before trying the microphone again: 1 s, doubling, a minute at most. */
    fun backoff(failures: Int): Long = (1_000L shl (failures - 1).coerceIn(0, 6)).coerceAtMost(60_000L)

    fun rms(pcm: ShortArray, from: Int, count: Int): Float {
        var sum = 0.0
        for (i in from until from + count) sum += pcm[i].toDouble() * pcm[i]
        return sqrt(sum / count).toFloat()
    }

    /** Let go of at (x, y): the nearer side, at that height. */
    fun dock(x: Int, y: Int, area: Area, size: Int): Dock {
        val free = area.bottom - area.top - size
        return Dock(x + size / 2 > (area.left + area.right) / 2, if (free <= 0) 0f else ((y - area.top).toFloat() / free).coerceIn(0f, 1f))
    }

    /** The line in the notification. */
    fun note(word: Boolean, taken: Boolean, broken: Boolean): String = when {
        word && broken -> "Das Weckwort geht gerade nicht. Tippe hier, um Ultron zu öffnen."
        word && taken -> "Das Mikrofon ist gerade belegt. Tippe hier, um Ultron zu öffnen."
        word -> "Sag „Ultron“ oder tippe hier."
        else -> "Tippe hier, um Ultron zu öffnen."
    }
}

/** One high score is a slip of the tongue, [hits] of 3 in a row are the wake word. */
class Trigger(private val threshold: Float, private val hits: Int, private val cooldownMs: Long) {
    private val last = ArrayDeque<Boolean>()
    private var quietUntil = Long.MIN_VALUE

    fun hear(score: Float, now: Long): Boolean {
        if (now < quietUntil) return false
        last.addLast(score >= threshold)
        if (last.size > 3) last.removeFirst()
        if (last.count { it } < hits) return false
        last.clear()
        quietUntil = now + cooldownMs
        return true
    }

    fun forget() = last.clear()
}

/** Is it worth listening closely? Open at the start, and until it has been quiet for 1.5 s. Adapts to the room. */
class Gate {
    private var floor = 0f // the room's own noise
    private var quiet = 0 // chunks
    val open get() = quiet < HOLD

    fun hear(rms: Float) {
        if (rms > max(LOUD, floor * FACTOR)) quiet = 0 else if (quiet < HOLD) quiet++
        if (rms < 1f) return // a microphone that isn't running yet, or muted, says nothing about the room
        // Down fast, up slowly (doubles in 11 s): speech has gaps, a fan has none.
        floor = if (floor == 0f || rms > floor) (if (floor == 0f) rms else minOf(rms, floor * 1.005f)) else floor + (rms - floor) * 0.3f
    }

    private companion object {
        const val HOLD = 19 // 1.5 s
        const val FACTOR = 1.8f
        const val LOUD = 25f // of 32767: below this it is never speech
    }
}

/** The last [chunks] chunks of sound, in memory only. */
class Ring(chunks: Int) {
    private val pcm = ShortArray(chunks * LiveRules.CHUNK)
    private var next = 0

    fun add(from: ShortArray, at: Int) {
        from.copyInto(pcm, next, at, at + LiveRules.CHUNK)
        next = (next + LiveRules.CHUNK) % pcm.size
    }

    /** Oldest first, until [each] says stop. */
    fun replay(each: (ShortArray, Int) -> Boolean) {
        for (i in pcm.indices step LiveRules.CHUNK) if (!each(pcm, (next + i) % pcm.size)) return
    }

    fun wipe() { pcm.fill(0); next = 0 }

    /** Faint hiss instead of nothing: so the wake word counts right away, not only after two seconds. */
    fun hiss() {
        val random = Random(1)
        for (i in pcm.indices) pcm[i] = random.nextInt(-8, 9).toShort()
        next = 0
    }
}

/** What happened while the page wasn't waiting for it. One event: the newest counts, but "stop" stays. */
class Mail {
    private var by: String? = null
    private var at = 0L

    fun put(what: String, now: Long) {
        if (by == "stop" && now - at <= LiveRules.KEEP) return
        by = what
        at = now
    }

    fun forget() { by = null }

    fun take(now: Long): String? = by.takeIf { now - at <= LiveRules.KEEP }.also { by = null }

    /** Nobody asked for it in time. True once. */
    fun missed(now: Long): Boolean = (by != null && now - at >= LiveRules.KEEP).also { if (it) by = null }
}
