package com.ultron.phone

import android.accessibilityservice.AccessibilityService
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.drawable.GradientDrawable
import android.hardware.display.DisplayManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Base64
import android.view.Display
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowManager
import android.view.accessibility.AccessibilityWindowInfo
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import android.window.OnBackInvokedDispatcher
import androidx.annotation.RequiresApi
import androidx.core.content.ContextCompat
import app.tauri.plugin.JSObject
import java.io.ByteArrayOutputStream
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.math.hypot

/**
 * The pen circle: freezes the screen, you circle something on it with pen or finger, and only that goes to the page
 * (frontend/src/lib/extras/circle.ts). It belongs to PilotService, the only one Android lets take a picture and cover any app.
 * The picture lives in memory until you choose or leave, and is never saved or logged.
 * The windows are touched on the main thread, the picture off it. Whatever goes wrong takes the sheet away: see [close].
 */
class PenCircle(private val service: PilotService) {
    private val main = Handler(Looper.getMainLooper())
    private val windows get() = service.getSystemService(WindowManager::class.java)
    private val screens get() = service.getSystemService(DisplayManager::class.java)
    private var turn = 0 // what began before the last close is over
    private var starting = false
    private var own = false // you said "privat"
    private var sheet: Sheet? = null
    private var panel: View? = null
    private var words = "" // on the panel
    private var rotation = 0
    @Volatile private var apps = emptySet<String>() // in the picture

    // ------------------------------------------------------------ the picture
    /** [shade]: the notification shade is open and has to go first. [done] gets the outcome in one word (PenRules.said), on the main thread. */
    fun start(own: Boolean, shade: Boolean, done: (String) -> Unit) { main.post {
        if (sheet != null || starting) return@post done(PenRules.SHOWN)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return@post done("old")
        close()
        val mine = turn
        starting = true
        this.own = own
        rotation = turned()
        LiveService.on?.veil(true)
        service.clear()
        var told = false
        fun end(state: String, picture: Bitmap? = null) {
            val over = told || mine != turn
            if (over) picture?.recycle()
            if (told) return
            told = true
            if (over) return done(PenRules.ENDED)
            starting = false
            LiveService.on?.veil(false)
            done(if (picture == null) state else if (open(picture)) PenRules.SHOWN else "failed")
        }
        main.postDelayed({ end("failed") }, 12_000) // an app that doesn't answer Android can hold it up
        work.execute {
            val (state, picture) = try { look(shade) } catch (_: SecurityException) { "right" to null } catch (_: Throwable) { "failed" to null }
            main.post { end(state, picture) }
        }
    } }

    @RequiresApi(Build.VERSION_CODES.R)
    private fun look(shade: Boolean): Pair<String, Bitmap?> {
        if (shade) fold()
        SystemClock.sleep(150) // the orb and the bar are really gone
        val seen = HashSet<String>()
        service.shut(seen).let { if (it.isNotEmpty()) return it to null }
        apps = seen
        repeat(4) {
            val got = shot()
            if (got is Bitmap) {
                val problem = if (hidden(got)) "secure" else service.shut(null) // did you change the app meanwhile?
                if (problem.isEmpty()) return "" to got
                got.recycle()
                return problem to null
            }
            when (got) {
                AccessibilityService.ERROR_TAKE_SCREENSHOT_INTERVAL_TIME_SHORT -> SystemClock.sleep(400) // Android allows one or two a second
                SECURE -> return "secure" to null
                AccessibilityService.ERROR_TAKE_SCREENSHOT_NO_ACCESSIBILITY_ACCESS -> return "right" to null
                else -> return "failed" to null
            }
        }
        return "failed" to null
    }

    /** The screen as a picture this app can read, or Android's error number. */
    @RequiresApi(Build.VERSION_CODES.R)
    private fun shot(): Any {
        val got = ArrayBlockingQueue<Any>(1)
        service.takeScreenshot(Display.DEFAULT_DISPLAY, { it.run() }, object : AccessibilityService.TakeScreenshotCallback {
            override fun onSuccess(result: AccessibilityService.ScreenshotResult) {
                got.offer(try {
                    result.hardwareBuffer.use { buffer ->
                        val hard = Bitmap.wrapHardwareBuffer(buffer, result.colorSpace)
                        try { hard?.copy(Bitmap.Config.ARGB_8888, false) } finally { hard?.recycle() }
                    }
                } catch (_: Throwable) { null } ?: FAILED)
            }
            override fun onFailure(errorCode: Int) { got.offer(errorCode) }
        })
        return got.poll(3, TimeUnit.SECONDS) ?: FAILED
    }

    /** An app that forbids pictures is black in them. Looked at without the bars above and below. */
    private fun hidden(picture: Bitmap): Boolean {
        val row = IntArray(picture.width)
        return (picture.height / 10 until picture.height * 9 / 10 step 8).all { y -> picture.getPixels(row, 0, row.size, 0, y, row.size, 1); PenRules.black(row) }
    }

    /** Closes the notification shade and waits until it is gone, 2 seconds at most. */
    @Suppress("DEPRECATION")
    private fun fold() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) service.performGlobalAction(AccessibilityService.GLOBAL_ACTION_DISMISS_NOTIFICATION_SHADE)
        else service.sendBroadcast(Intent(Intent.ACTION_CLOSE_SYSTEM_DIALOGS))
        val t = SystemClock.uptimeMillis()
        val r = Rect()
        val half = service.resources.displayMetrics.heightPixels / 2
        do SystemClock.sleep(350) while (SystemClock.uptimeMillis() - t < 2_000 && service.windows.any { it.type == AccessibilityWindowInfo.TYPE_SYSTEM && run { it.getBoundsInScreen(r); r.height() > half } })
    }

    // -------------------------------------------------------------- the end
    /** Takes everything away and ends what still runs. Safe at any time, from any thread. */
    fun close() {
        if (Looper.myLooper() != main.looper) { main.post { close() }; return }
        turn++
        if (starting) { starting = false; LiveService.on?.veil(false) }
        val s = sheet
        sheet = null
        s?.let { remove(it); it.picture.recycle() }
        closePanel()
        unwatch()
    }

    private fun closePanel() {
        main.removeCallbacks(read)
        panel?.let(::remove)
        panel = null
        words = ""
        if (sheet == null) unwatch()
    }

    private fun remove(v: View) { try { windows.removeViewImmediate(v) } catch (_: Exception) {} }

    private val idle = Runnable { close() } // nobody touched the sheet
    private val read = Runnable { closePanel() }

    /** Another app opened a page, an alarm or one you started: you should see that, not the frozen picture. A menu or keyboard is no page, nor is what comes up when you pull out the pen. */
    fun opened(app: String?, page: String?) {
        if (sheet == null || app == null || page == null || app in apps || app == service.packageName) return
        if (try { service.packageManager.getActivityInfo(ComponentName(app, page), 0); true } catch (_: Exception) { false }) close()
    }

    private var watching = false
    private val events = object : BroadcastReceiver() {
        // Home and Recents announce themselves with a reason.
        override fun onReceive(context: Context, intent: Intent) { if (intent.action == Intent.ACTION_SCREEN_OFF || (sheet != null && intent.hasExtra("reason"))) close() }
    }
    private val turning = object : DisplayManager.DisplayListener {
        override fun onDisplayAdded(id: Int) {}
        override fun onDisplayRemoved(id: Int) {}
        override fun onDisplayChanged(id: Int) {
            if (id != Display.DEFAULT_DISPLAY || turned() == rotation) return
            val text = words
            close()
            if (text.isNotEmpty()) show(text) // again, on the new screen
        }
    }
    private fun turned() = screens.getDisplay(Display.DEFAULT_DISPLAY)?.rotation ?: 0

    @Suppress("DEPRECATION")
    private fun watch() {
        rotation = turned()
        if (watching) return
        watching = true
        ContextCompat.registerReceiver(service, events, IntentFilter(Intent.ACTION_SCREEN_OFF).apply { addAction(Intent.ACTION_CLOSE_SYSTEM_DIALOGS) }, ContextCompat.RECEIVER_NOT_EXPORTED)
        screens.registerDisplayListener(turning, main)
    }

    private fun unwatch() {
        main.removeCallbacks(idle)
        if (!watching) return
        watching = false
        try { service.unregisterReceiver(events) } catch (_: Exception) {}
        screens.unregisterDisplayListener(turning)
    }

    // ------------------------------------------------------------- the sheet
    private fun open(picture: Bitmap): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || turned() != rotation || Live.locked(service)) { picture.recycle(); return false }
        return try {
            val s = Sheet(picture)
            val p = WindowManager.LayoutParams(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                // Takes the Back key, but leaves the keyboard alone.
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM, PixelFormat.TRANSLUCENT)
            p.title = "Ultron"
            p.fitInsetsTypes = WindowInsets.Type.navigationBars() // Back and Home stay in reach
            p.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
            sheet = s
            windows.addView(s, p)
            s.requestFocus()
            watch()
            main.postDelayed(idle, IDLE)
            true
        } catch (_: Exception) {
            close()
            picture.recycle()
            false
        }
    }

    /** Cuts out what you circled, and lets go of the rest at once. */
    private fun choose(what: String) {
        val s = sheet ?: return
        val cut = s.cut ?: return
        val loop = s.loop.toList()
        val rim = PenRules.RIM * density()
        sheet = null // its picture is still needed
        remove(s)
        close()
        val mine = turn
        work.execute {
            val image = try { snip(s.picture, cut, loop, rim) } catch (_: Throwable) { null } finally { s.picture.recycle() }
            main.post {
                if (mine != turn) return@post
                if (image.isNullOrEmpty()) return@post show(PenRules.said(if (image == null) "failed" else "secure"))
                hand(JSObject().apply { put("what", what); put("image", image); put("own", own) })
            }
        }
    }

    /** As a data URL. Empty: there is only black in it. */
    private fun snip(picture: Bitmap, cut: Area, loop: List<Dot>, rim: Float): String {
        val (w, h) = PenRules.size(cut.right - cut.left, cut.bottom - cut.top)
        val scale = w.toFloat() / (cut.right - cut.left)
        val out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        try {
            Canvas(out).drawBitmap(picture, Rect(cut.left, cut.top, cut.right, cut.bottom), RectF(0f, 0f, w.toFloat(), h.toFloat()), Paint(Paint.FILTER_BITMAP_FLAG))
            val pixels = IntArray(w * h)
            out.getPixels(pixels, 0, w, 0, 0, w, h)
            if (PenRules.black(pixels)) return ""
            val keep = PenRules.mask(loop.map { Dot((it.x - cut.left) * scale, (it.y - cut.top) * scale) }, w, h, rim * scale)
            for (i in pixels.indices) if (!keep[i]) pixels[i] = Color.WHITE
            out.setPixels(pixels, 0, w, 0, 0, w, h)
            val bytes = ByteArrayOutputStream()
            if (!out.compress(Bitmap.CompressFormat.JPEG, 90, bytes)) throw IllegalStateException()
            return "data:image/jpeg;base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
        } finally {
            out.recycle()
        }
    }

    /** To the page. When Ultron itself isn't open, it opens now and gets it as soon as it asks. */
    private fun hand(got: JSObject) {
        LiveService.on?.think()
        Pen.page?.rouse()
        if (Pen.post(got)) return
        if (Pen.page == null) try { service.startActivity(Live.app(service)) } catch (_: Exception) {}
        main.postDelayed({ if (Pen.missed(got)) show("Ultron hat nicht geantwortet. Öffne ihn und versuch es noch einmal.") }, 30_000)
    }

    private fun density() = service.resources.displayMetrics.density
    private fun px(dp: Int) = (dp * density()).toInt()

    private fun box() = LinearLayout(service).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(px(8), px(4), px(8), px(4))
        background = GradientDrawable().apply { setColor(Color.parseColor("#F0170808")); cornerRadius = 24 * density(); setStroke(px(1), ACCENT) }
        isClickable = true // a touch between its buttons isn't for what lies under it
    }

    private fun label(said: String) = TextView(service).apply {
        text = said
        setTextColor(Color.WHITE)
        textSize = 16f
        setPadding(px(12), px(8), px(12), px(8))
    }

    private fun button(name: String, tapped: () -> Unit) = Button(service).apply {
        text = name
        isAllCaps = false
        textSize = 16f
        setTextColor(Color.WHITE)
        setBackgroundColor(Color.TRANSPARENT)
        minHeight = px(48)
        minimumWidth = px(48)
        minWidth = px(48)
        setPadding(px(14), 0, px(14), 0)
        setOnClickListener { tapped() }
    }

    /** The frozen screen you draw on. The line is kept in the picture's pixels. */
    @RequiresApi(Build.VERSION_CODES.R)
    @SuppressLint("ViewConstructor", "ClickableViewAccessibility")
    private inner class Sheet(val picture: Bitmap) : FrameLayout(service) {
        val loop = ArrayList<Dot>()
        var cut: Area? = null
        private val path = Path()
        private var pointer = NOBODY
        private var byPen = false
        private var penAt = -10_000L // the pen was last seen
        private var bar: View? = null
        private val at = IntArray(2)
        private val dim = Paint().apply { color = Color.BLACK; alpha = 110 }
        private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = ACCENT; style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND; strokeWidth = 4 * density() }
        private val glow = Paint(line).apply { alpha = 70; strokeWidth = 12 * density() }

        init {
            setWillNotDraw(false)
            isFocusableInTouchMode = true
            contentDescription = "Stift-Kreis. Kreise ein, was Ultron sich ansehen soll."
            ask(DRAW)
        }

        override fun onAttachedToWindow() {
            super.onAttachedToWindow()
            // Newer Androids tell apps about "back" this way, older ones by the key below.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) findOnBackInvokedDispatcher()?.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { close() }
        }

        /** The navigation bar came or went. */
        override fun onSizeChanged(w: Int, h: Int, oldW: Int, oldH: Int) {
            super.onSizeChanged(w, h, oldW, oldH)
            if (cut != null) post { offer() }
        }

        override fun dispatchKeyEvent(event: KeyEvent): Boolean {
            if (event.keyCode != KeyEvent.KEYCODE_BACK && event.keyCode != KeyEvent.KEYCODE_ESCAPE) return super.dispatchKeyEvent(event)
            if (event.action == KeyEvent.ACTION_UP) close()
            return true
        }

        override fun onDraw(canvas: Canvas) {
            val whole = canvas.save() // the buttons are drawn after this, in their own places
            try {
                getLocationOnScreen(at)
                canvas.translate(-at[0].toFloat(), -at[1].toFloat())
                canvas.drawBitmap(picture, 0f, 0f, null)
                canvas.drawRect(0f, 0f, picture.width.toFloat(), picture.height.toFloat(), dim)
                if (cut != null) {
                    canvas.save()
                    canvas.clipPath(path)
                    canvas.drawBitmap(picture, 0f, 0f, null)
                    canvas.restore()
                }
                canvas.drawPath(path, glow)
                canvas.drawPath(path, line)
            } catch (_: Exception) {
                main.post { close() }
            } finally {
                canvas.restoreToCount(whole)
            }
        }

        override fun dispatchTouchEvent(m: MotionEvent): Boolean {
            main.removeCallbacks(idle)
            main.postDelayed(idle, IDLE)
            return try { super.dispatchTouchEvent(m) } catch (_: Exception) { main.post { close() }; true }
        }

        /** The hovering pen: the palm beside it is not a finger. */
        override fun dispatchHoverEvent(m: MotionEvent): Boolean {
            if (pen(m, 0)) penAt = m.eventTime
            return super.dispatchHoverEvent(m)
        }

        private fun pen(m: MotionEvent, i: Int) = m.getToolType(i) == MotionEvent.TOOL_TYPE_STYLUS || m.getToolType(i) == MotionEvent.TOOL_TYPE_ERASER

        override fun onTouchEvent(m: MotionEvent): Boolean {
            val now = m.actionIndex
            if (pen(m, now)) penAt = m.eventTime
            if (cut != null) return true // choose first
            if (m.actionMasked == MotionEvent.ACTION_DOWN) pointer = NOBODY // whatever was before is over
            when (PenRules.action(m.actionMasked)) {
                MotionEvent.ACTION_DOWN, MotionEvent.ACTION_POINTER_DOWN -> if (PenRules.begins(pen(m, now), pointer != NOBODY, byPen, m.eventTime - penAt)) {
                    wipe()
                    pointer = m.getPointerId(now)
                    byPen = pen(m, now)
                    bar?.visibility = View.INVISIBLE
                    add(m, now)
                }
                MotionEvent.ACTION_MOVE -> m.findPointerIndex(pointer).let { if (it >= 0) add(m, it) }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP -> if (m.getPointerId(now) == pointer) {
                    add(m, now)
                    // Android can call a touch off after all, as a palm.
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && m.flags and MotionEvent.FLAG_CANCELED != 0) again() else finish()
                }
                MotionEvent.ACTION_CANCEL -> if (pointer != NOBODY) again()
            }
            invalidate()
            return true
        }

        private fun add(m: MotionEvent, i: Int) {
            val dx = m.getRawX(i) - m.getX(i)
            val dy = m.getRawY(i) - m.getY(i)
            for (h in 0 until m.historySize) add(m.getHistoricalX(i, h) + dx, m.getHistoricalY(i, h) + dy)
            add(m.getX(i) + dx, m.getY(i) + dy)
        }

        /** Curves through the middle of every two points: a soft line. */
        private fun add(x: Float, y: Float) {
            val last = loop.lastOrNull()
            if (last == null) path.moveTo(x, y)
            else if (hypot(x - last.x, y - last.y) < 2 * density()) return
            else path.quadTo(last.x, last.y, (last.x + x) / 2, (last.y + y) / 2)
            loop.add(Dot(x, y))
        }

        private fun wipe() { loop.clear(); path.reset(); pointer = NOBODY; cut = null }

        private fun again(hint: String = DRAW) { wipe(); ask(hint); invalidate() }

        private fun finish() {
            pointer = NOBODY
            if (!PenRules.enough(loop, density())) return again("Kreis etwas größer.")
            path.close()
            cut = PenRules.box(loop, PenRules.RIM * density(), picture.width, picture.height)
            offer()
        }

        /** Above: what to do, and the way out. */
        private fun ask(hint: String) {
            bar?.let(::removeView)
            val b = box().apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                addView(label(hint), LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
                addView(button(CANCEL) { close() })
            }
            val wide = service.resources.displayMetrics.widthPixels
            addView(b, LayoutParams(minOf(px(460), wide - px(24)), LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.CENTER_HORIZONTAL).apply { topMargin = px(40) })
            bar = b
        }

        /** What to do with it: beside the circle, always on the screen. */
        private fun offer() {
            bar?.let(::removeView)
            val cut = cut ?: return
            getLocationOnScreen(at)
            val edge = px(12)
            val top = rootWindowInsets?.getInsets(WindowInsets.Type.statusBars() or WindowInsets.Type.displayCutout())?.top ?: 0
            val room = Area(edge, top + edge, width - edge, height - edge)
            val all = CHOICES.map { (name, what) -> button(name) { choose(what) } } + button("Nochmal") { again() } + button(CANCEL) { close() }
            all.forEach { it.measure(MeasureSpec.UNSPECIFIED, MeasureSpec.UNSPECIFIED) }
            val b = box()
            for (row in PenRules.rows(all.map { it.measuredWidth }, room.right - room.left - b.paddingLeft - b.paddingRight))
                b.addView(LinearLayout(service).apply { gravity = Gravity.CENTER; row.forEach { addView(all[it]) } }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            b.measure(MeasureSpec.makeMeasureSpec(room.right - room.left, MeasureSpec.AT_MOST), MeasureSpec.UNSPECIFIED)
            val (x, y) = PenRules.place(Area(cut.left - at[0], cut.top - at[1], cut.right - at[0], cut.bottom - at[1]), b.measuredWidth, b.measuredHeight, room, edge)
            addView(b, LayoutParams(b.measuredWidth, b.measuredHeight, Gravity.TOP or Gravity.LEFT).apply { leftMargin = x; topMargin = y })
            bar = b
        }
    }

    // ------------------------------------------------------------- the panel
    /** What Ultron says about it, to read at the edge of the screen: you may not see the app. Never while the tablet is locked. */
    fun show(text: String) { main.post {
        if (sheet != null || starting || text.isBlank()) return@post
        closePanel()
        if (Live.locked(service)) return@post
        val screen = service.resources.displayMetrics
        val b = box().apply {
            addView(object : ScrollView(service) {
                override fun onMeasure(w: Int, h: Int) = super.onMeasure(w, MeasureSpec.makeMeasureSpec((screen.heightPixels * 0.4f).toInt(), MeasureSpec.AT_MOST))
            }.apply { addView(label(text)) })
            addView(LinearLayout(service).apply {
                gravity = Gravity.END
                addView(button("Kopieren") { copy(text) })
                addView(button("Schließen") { closePanel() })
            })
            // Reading and scrolling keep it there.
            setOnTouchListener { _, _ -> stay(); false }
        }
        val p = WindowManager.LayoutParams(minOf(px(420), screen.widthPixels - px(24)), WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH, PixelFormat.TRANSLUCENT)
        p.gravity = Gravity.BOTTOM or Gravity.END
        p.x = px(12)
        p.y = px(12)
        p.title = "Ultron"
        try { windows.addView(b, p) } catch (_: Exception) { return@post }
        panel = b
        words = text
        watch()
        stay()
    } }

    private fun stay() { main.removeCallbacks(read); main.postDelayed(read, READ) }

    private fun copy(text: String) {
        val said = try { service.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("Ultron", text)); "Kopiert" } catch (_: Exception) { "Das Kopieren hat nicht geklappt" }
        Toast.makeText(service, said, Toast.LENGTH_SHORT).show()
    }

    companion object {
        private val work = Executors.newSingleThreadExecutor()
        private val ACCENT = Color.parseColor("#FF3A3A")
        private val CHOICES = listOf("Erklären" to "explain", "Übersetzen" to "translate", "Rechnen" to "solve", "Text abschreiben" to "copy", "Fragen" to "ask")
        private const val CANCEL = "Abbrechen"
        private const val DRAW = "Kreise ein, was ich mir ansehen soll."
        private const val NOBODY = -1
        private const val FAILED = -1
        private const val SECURE = 6 // AccessibilityService.ERROR_TAKE_SCREENSHOT_SECURE_WINDOW, Android 14 and newer
        private const val IDLE = 60_000L
        private const val READ = 180_000L

        /** From the orb's menu or the tile: what goes wrong is shown on the screen. False when Pilot is off. Main thread. */
        fun begin(context: Context, shade: Boolean): Boolean {
            val pen = PilotService.on?.pen
            if (pen == null) Toast.makeText(context.applicationContext, PenRules.said(if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) "old" else "off"), Toast.LENGTH_LONG).show()
            else pen.start(false, shade) { state -> PenRules.said(state).let { if (it.isNotEmpty()) pen.show(it) } }
            return pen != null
        }
    }
}
