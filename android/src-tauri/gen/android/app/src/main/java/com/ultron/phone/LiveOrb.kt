package com.ultron.phone

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.ComponentCallbacks
import android.content.Context
import android.content.res.Configuration
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RadialGradient
import android.graphics.Shader
import android.graphics.drawable.GradientDrawable
import android.hardware.display.DisplayManager
import android.os.Build
import android.os.SystemClock
import android.view.Display
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowInsets
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.min
import kotlin.math.sin

/**
 * Ultron's orb over other apps: tap it to talk, drag it with finger or S Pen, hold it for its menu.
 * An ordinary overlay: Android keeps it off the lock screen, and it never takes the keyboard.
 */
@SuppressLint("ClickableViewAccessibility") // it performs the click and the long click itself
class LiveOrb(service: Context, private val tapped: () -> Unit, private val chosen: (String) -> Unit) {
    // Android 11 and newer: a context of its own knows the size of the screen, however the tablet is held.
    private val context: Context = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R)
        service.createDisplayContext(service.getSystemService(DisplayManager::class.java).getDisplay(Display.DEFAULT_DISPLAY)).createWindowContext(KIND, null)
    else service
    private val windows = context.getSystemService(WindowManager::class.java)
    private val density get() = context.resources.displayMetrics.density
    private val size get() = px(64)
    private var ball: Ball? = null
    private var menu: View? = null
    private var slide: ValueAnimator? = null

    private val turned = object : ComponentCallbacks {
        override fun onConfigurationChanged(newConfig: Configuration) { closeMenu(); ball?.post { settle() } }
        @Deprecated("Deprecated in Java") override fun onLowMemory() {}
    }

    fun show(look: String, stayOn: Boolean) {
        val b = ball ?: Ball(context).also { b ->
            b.contentDescription = "Ultron. Tippen zum Sprechen, lange drücken für das Menü."
            b.setOnClickListener { closeMenu(); tapped() }
            b.setOnLongClickListener { openMenu(); true }
            b.setOnTouchListener(Drag())
            val (x, y) = Live.dock(context).at(area(), size)
            try { windows.addView(b, params(size, size).also { it.x = x; it.y = y }) } catch (_: Exception) { return } // not allowed any more
            ball = b
            context.registerComponentCallbacks(turned)
        }
        b.look = look
        b.move { flags = if (stayOn) flags or KEEP_ON else flags and KEEP_ON.inv() }
    }

    fun hide() {
        closeMenu()
        slide?.cancel()
        val b = ball ?: return
        ball = null
        context.unregisterComponentCallbacks(turned)
        remove(b)
    }

    /** Back to its place, on whatever screen there is now. */
    private fun settle() {
        slide?.cancel()
        val (x, y) = Live.dock(context).at(area(), size)
        ball?.move { this.x = x; this.y = y; width = size; height = size }
    }

    private fun View.move(change: WindowManager.LayoutParams.() -> Unit) {
        val p = layoutParams as? WindowManager.LayoutParams ?: return
        val before = WindowManager.LayoutParams().also { it.copyFrom(p) }
        p.change()
        if (before.copyFrom(p) != 0) try { windows.updateViewLayout(this, p) } catch (_: Exception) {}
    }

    private fun remove(v: View) { try { windows.removeViewImmediate(v) } catch (_: Exception) {} }

    private fun px(dp: Int) = (dp * density).toInt()

    /** The screen without the status bar, the navigation bar and the camera hole. */
    private fun area(): Area {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return context.resources.displayMetrics.run { Area(0, 0, widthPixels, heightPixels) }
        val m = windows.currentWindowMetrics
        val i = m.windowInsets.getInsetsIgnoringVisibility(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
        return Area(i.left, i.top, m.bounds.width() - i.right, m.bounds.height() - i.bottom)
    }

    private fun params(w: Int, h: Int) = WindowManager.LayoutParams(w, h, KIND, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN, PixelFormat.TRANSLUCENT).apply {
        gravity = Gravity.TOP or Gravity.LEFT
        title = "Ultron"
        // Placed by area(), so Android needn't push it away from the bars as well.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            fitInsetsTypes = 0
            layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
        }
    }

    /** Follows the finger or pen, then slides to the nearer side. */
    private inner class Drag : View.OnTouchListener {
        private val slop = ViewConfiguration.get(context).scaledTouchSlop
        private var fromX = 0f
        private var fromY = 0f
        private var atX = 0
        private var atY = 0
        private var dragging = false
        private var held = false
        private val hold = Runnable { held = true; ball?.performLongClick() }

        override fun onTouch(v: View, m: MotionEvent): Boolean {
            val p = v.layoutParams as? WindowManager.LayoutParams ?: return false
            when (m.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    slide?.cancel()
                    fromX = m.rawX; fromY = m.rawY; atX = p.x; atY = p.y
                    dragging = false; held = false
                    v.postDelayed(hold, ViewConfiguration.getLongPressTimeout().toLong())
                }
                MotionEvent.ACTION_MOVE -> {
                    if (!dragging && !held && hypot(m.rawX - fromX, m.rawY - fromY) > slop) { dragging = true; v.removeCallbacks(hold); closeMenu() }
                    if (dragging) {
                        val a = area()
                        v.move {
                            x = (atX + m.rawX - fromX).toInt().coerceIn(a.left, maxOf(a.left, a.right - size))
                            y = (atY + m.rawY - fromY).toInt().coerceIn(a.top, maxOf(a.top, a.bottom - size))
                        }
                    }
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    v.removeCallbacks(hold)
                    if (dragging) dock(p.x, p.y) else if (!held && m.actionMasked == MotionEvent.ACTION_UP) v.performClick()
                }
            }
            return true
        }

        private fun dock(x: Int, y: Int) {
            val d = LiveRules.dock(x, y, area(), size)
            Live.dock(context, d)
            slide = ValueAnimator.ofInt(x, d.at(area(), size).first).apply {
                duration = 160
                addUpdateListener { a -> ball?.move { this.x = a.animatedValue as Int } }
                start()
            }
        }
    }

    // ------------------------------------------------------------- the menu
    private fun openMenu() {
        closeMenu()
        val at = ball?.layoutParams as? WindowManager.LayoutParams ?: return
        val box = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(px(8), px(8), px(8), px(8))
            background = GradientDrawable().apply { setColor(Color.parseColor("#F0170808")); cornerRadius = 24 * density; setStroke(px(1), Color.parseColor("#FF3A3A")) }
            setOnTouchListener { _, m -> if (m.action == MotionEvent.ACTION_OUTSIDE) closeMenu(); false }
        }
        for (choice in listOf(OPEN, CIRCLE, HIDE, OFF)) box.addView(Button(context).apply {
            text = choice
            isAllCaps = false
            textSize = 16f
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.TRANSPARENT)
            minHeight = px(48)
            filterTouchesWhenObscured = true
            setOnClickListener { closeMenu(); chosen(choice) }
        }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
        val a = area()
        val w = px(240)
        box.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.UNSPECIFIED)
        val p = params(w, WindowManager.LayoutParams.WRAP_CONTENT)
        p.flags = p.flags or WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH
        val right = at.x + size + w > a.right // no room beside it: on the other side
        p.x = (if (right) at.x - w else at.x + size).coerceIn(a.left, maxOf(a.left, a.right - w))
        p.y = at.y.coerceIn(a.top, maxOf(a.top, a.bottom - box.measuredHeight))
        try { windows.addView(box, p) } catch (_: Exception) { return }
        menu = box
    }

    private fun closeMenu() {
        menu?.let(::remove)
        menu = null
    }

    /** Drawn, not a picture. Still while it only waits: a moving orb would cost battery all day. */
    private class Ball(context: Context) : View(context) {
        var look = "idle"
            set(new) { if (field != new) { field = new; invalidate() } }
        private val core = Paint(Paint.ANTI_ALIAS_FLAG)
        private val glow = Paint(Paint.ANTI_ALIAS_FLAG)
        private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND }

        override fun onSizeChanged(w: Int, h: Int, oldW: Int, oldH: Int) {
            val r = min(w, h) / 2f
            if (r <= 0) return
            core.shader = RadialGradient(-r * 0.15f, -r * 0.18f, r * 0.62f, intArrayOf(0xFFFFB0A6.toInt(), RED, 0xFF7A0D06.toInt(), 0xFF120202.toInt()), floatArrayOf(0f, 0.32f, 0.75f, 1f), Shader.TileMode.CLAMP)
            glow.shader = RadialGradient(0f, 0f, r, intArrayOf(0xB0FF2A1F.toInt(), 0x50FF2A1F, 0x00FF2A1F), floatArrayOf(0.45f, 0.7f, 1f), Shader.TileMode.CLAMP)
        }

        override fun onDraw(canvas: Canvas) {
            val r = min(width, height) / 2f
            // Animations switched off in Android's settings: the looks still differ, they just hold still.
            val moves = look != "idle" && (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || ValueAnimator.areAnimatorsEnabled())
            val t = if (moves) SystemClock.uptimeMillis() % 60_000 / 1000f else 0.25f
            fun wave(hertz: Double) = sin(t * hertz * 2 * PI).toFloat()
            canvas.save()
            canvas.translate(width / 2f, height / 2f)
            val grow = when (look) {
                "speak" -> 1.08f + 0.07f * wave(2.0) + 0.05f * wave(3.4)
                "listen" -> 1.05f
                else -> 1f
            }
            glow.alpha = when (look) { "idle" -> 130; "think" -> 170; else -> 255 }
            canvas.drawCircle(0f, 0f, r, glow)
            canvas.save()
            canvas.scale(grow, grow)
            canvas.drawCircle(0f, 0f, r * 0.6f, core)
            canvas.restore()
            line.strokeWidth = r * 0.07f
            when (look) {
                "listen" -> { // a ring that goes out
                    val out = t % 1.5f / 1.5f
                    line.color = Color.WHITE
                    line.alpha = (255 * (1 - out)).toInt()
                    canvas.drawCircle(0f, 0f, r * (0.66f + 0.28f * out), line)
                }
                "think" -> { // two arcs that go round
                    line.color = 0xFFFFB0A6.toInt()
                    val o = r * 0.8f
                    for (half in 0..1) canvas.drawArc(-o, -o, o, o, t * 240 % 360 + half * 180, 70f, false, line)
                }
                "speak" -> { // a bright rim that swings with the voice
                    line.color = 0xFFFF6A5E.toInt()
                    line.alpha = 150 + (90 * abs(wave(1.7))).toInt()
                    canvas.drawCircle(0f, 0f, r * (0.8f + 0.06f * wave(2.6)), line)
                }
                else -> {
                    line.color = RED
                    line.alpha = 150
                    canvas.drawCircle(0f, 0f, r * 0.72f, line)
                }
            }
            canvas.restore()
            if (moves) postInvalidateDelayed(33)
        }
    }

    companion object {
        const val OPEN = "Öffnen"
        const val CIRCLE = "Stift-Kreis"
        const val HIDE = "Kugel ausblenden"
        const val OFF = "Ultron ausschalten"
        private const val RED = 0xFFFF2A1F.toInt()
        private const val KEEP_ON = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
        @Suppress("DEPRECATION", "InlinedApi")
        private val KIND = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY else WindowManager.LayoutParams.TYPE_PHONE
    }
}
