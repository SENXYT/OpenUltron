package com.ultron.phone

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.annotation.SuppressLint
import android.app.KeyguardManager
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.Message
import android.os.PersistableBundle
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.text.Spanned
import android.text.style.StyleSpan
import android.text.style.URLSpan
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONObject

/** An AI to ask: the address, key and settings the app already uses for chat. */
class PilotRoute(val url: String, val key: String, val body: JSONObject) {
    val tally = PilotRules.Tally()
}

/**
 * Pilot on the phone: reads the screen as a numbered list, asks the AI for the next steps, does them.
 * Android starts this only after you switch Ultron on under Settings > Accessibility, and it does
 * nothing until the app hands it a request. Risky taps wait for your Ja on Ultron's own bar.
 * Stop: the STOPP button, or Volume Down twice.
 *
 * Reading the windows and falling back from a click to a tap follow OpenPhoneUse
 * (MIT, Copyright (c) 2026 joungminsung, github.com/joungminsung/OpenPhoneUse): see android/CREDITS.md.
 */
class PilotService : AccessibilityService() {
    private class Item(val node: AccessibilityNodeInfo, val label: String, val pkg: String, val title: String = "") {
        var switch: AccessibilityNodeInfo? = null // itself, or the one switch in this row
        var row: List<String> = emptyList() // the texts in the list row around it
        val near by lazy { Lessons.near(row) }
    }
    private class Screen(val pkg: String, val text: String, val items: List<Item>)
    private class Stopped(why: String) : Exception(why)

    private val main = Handler(Looper.getMainLooper())
    @Volatile private var lastEvent = 0L
    @Volatile private var stopped = ""
    private val calls: MutableSet<HttpURLConnection> = ConcurrentHashMap.newKeySet() // the AIs being asked now
    @Volatile private var refused = 0
    @Volatile private var running = false
    private var volumeAt = 0L
    private var bar: LinearLayout? = null
    val pen = PenCircle(this)
    private val answers = SynchronousQueue<Boolean>()

    override fun onServiceConnected() { on = this }
    override fun onUnbind(intent: Intent?): Boolean { on = null; halt("Pilot wurde ausgeschaltet."); return super.onUnbind(intent) }
    override fun onInterrupt() = halt("Android hat mich angehalten.")
    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        lastEvent = SystemClock.uptimeMillis()
        if (event?.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            // "Erinnere mich, wenn ich YouTube öffne": only the app's name is looked at. Not while Pilot itself opens apps.
            if (!running) event.packageName?.let { Remind.opened(this, it.toString()) }
            if (event.packageName != packageName) {
                openedPage = lastEvent
                pen.opened(event.packageName?.toString(), event.className?.toString())
            }
        }
        if (learning && event != null) AccessibilityEvent.obtain(event).let { e -> hand.post { if (learning) watch(e) } } // Android reuses the event
    }

    override fun onKeyEvent(event: KeyEvent): Boolean {
        if (BuildConfig.DEBUG) android.util.Log.d("UltronPilot", "KEY ${event.keyCode} ${event.action} running=$running")
        if (running && event.action == KeyEvent.ACTION_DOWN && event.keyCode == KeyEvent.KEYCODE_VOLUME_DOWN && event.repeatCount == 0) {
            if (event.eventTime - volumeAt < 700) halt("Du hast zweimal Leiser gedrückt. Ich habe angehalten.")
            volumeAt = event.eventTime
        }
        return false // the volume still changes
    }

    fun halt(why: String) {
        pen.close()
        if (!running) return
        stopped = why
        answers.offer(false)
        taught.offer(CANCEL)
        hangUp()
    }

    private fun hangUp() = calls.toList().forEach { c -> Thread { c.disconnect() }.start() }

    /** The words on the screen, because you asked what is there. Same limits as Pilot: no bank, no passwords, not while locked. */
    fun showing(): Pair<Boolean, String> {
        if (!claim()) return false to BUSY
        return try {
            val seen = read()
            if (seen.pkg.isEmpty() || seen.pkg == packageName) false to "Vorne bin nur ich. Öffne zuerst die App, die ich lesen soll, und frag mich dann dort."
            else true to seen.text
        } catch (e: Stopped) { false to e.message!! } catch (_: Exception) { false to "Ich konnte den Bildschirm gerade nicht lesen." } finally { running = false }
    }

    /** Does the request, off the main thread. Returns what to tell the user. */
    fun fly(request: String, routes: List<PilotRoute>): String {
        if (!claim()) return BUSY
        val said = try { drive(request, routes.toMutableList()) } catch (e: Stopped) { e.message!! } catch (_: Exception) { "Pilot hatte ein Problem. Ich habe angehalten." }
        return finish(said)
    }

    /**
     * May the pen circle take a picture now? Empty: yes, else why not, in one word (PenRules.said). The same limits as for Pilot, for every
     * app in sight, also beside another or in a small window. [apps] gets their packages; without it only a quick second look. Off the main thread.
     */
    fun shut(apps: MutableSet<String>?): String {
        if (!claim(true)) return "busy"
        return try {
            check()
            for (w in windows) {
                val pkg = w.root?.packageName?.toString()
                if (pkg != null) apps?.add(pkg)
                else if (w.type != AccessibilityWindowInfo.TYPE_APPLICATION) continue
                else if (w.title.isNullOrBlank() && w.isActive) return "failed" // no telling what this is
                guard(pkg ?: w.title?.toString() ?: "")
            }
            if (apps != null) readOnce() // a bank's page in a browser
            ""
        } catch (_: Stopped) {
            if (Live.locked(this)) "locked" else if (stopped.isNotEmpty()) PenRules.ENDED else "blocked"
        } finally { running = false }
    }

    /** Pilot's own bar would be in the picture: away with it. Main thread. */
    fun clear() { if (!running) hide() }

    /** One job at a time. [circle]: it is the pen circle's own look, else its sheet and panel make room. */
    private fun claim(circle: Boolean = false): Boolean = synchronized(this) {
        if (running) return false
        running = true
        stopped = ""
        if (!circle) pen.close()
        true
    }

    private fun finish(said: String): String {
        running = false
        show(said, null)
        main.postDelayed({ if (!running) hide() }, 8000)
        return said
    }

    // ------------------------------------------------------- teach and repeat
    @Volatile private var learning = false
    private val taught = LinkedBlockingQueue<String>() // DONE or CANCEL, from the bar
    // All of teaching runs here: asking a busy app something can take 5 seconds, and Android closes Ultron if its main thread waits that long.
    private val hand by lazy { Handler(HandlerThread("ultron-hand").apply { start() }.looper) }
    private val steps = ArrayList<Act>() // on hand only, like the rest below
    private var launcher = ""
    private var atHome = true
    private var icon: String? = null
    private var iconAt = 0L
    private var launchedAt = 0L
    private var openedAt = 0L // the app is ready for you to go on. While it opens: never
    private val eyes by lazy { Handler(HandlerThread("ultron-eyes").apply { start() }.looper) }
    @Volatile private var seen: Screen? = null // the screen just before a tap: afterwards "Play" already reads "Pause"
    @Volatile private var seenAt = 0L
    private var scrolledAt = 0L
    private var clickedAt = 0L
    private var fingerAt = 0L // your last touch on the app, until the app reports what it was
    private var pageAt = 0L // when a page last opened
    private var stillAt = 0L // a new page reports a scroll that moved nothing
    private val known = java.util.concurrent.ConcurrentHashMap.newKeySet<Int>() // the windows Ultron has looked at in this lesson
    @Volatile private var openedPage = 0L // when any app last opened a page
    @Volatile private var myFinger = 0L // when Ultron last pressed something itself
    @Volatile private var window = 0 // the one it looked at last
    private var windowThen = 0 // and the one you touched
    private var knownThen = emptySet<Int>()
    private var missed = false // a touch nobody reported: the next Back takes it back
    @Volatile private var glass: View? = null // main thread: over the whole screen, while you point at something
    private var pointed: Item? = null // Ultron's own tap: the app reports that one, a moment later
    private var pointedAt = 0L

    /** Watches you do [name] once. The steps (none if it didn't work out), and what to tell you. */
    fun learn(name: String): Pair<List<Act>, String> {
        if (!claim()) return emptyList<Act>() to BUSY
        taught.clear()
        val ready = CountDownLatch(1)
        hand.post {
            steps.clear()
            seen = null
            atHome = true
            icon = null
            openedAt = 0
            fingerAt = 0
            missed = false
            known.clear()
            pointed = null
            launcher = packageManager.resolveActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName ?: ""
            listen(true)
            ready.countDown()
        }
        ready.await(2, TimeUnit.SECONDS)
        performGlobalAction(GLOBAL_ACTION_HOME)
        teachBar("Zeig mir „$name“: Öffne die App und warte, bis ich „Mach weiter“ sage. Dann mach es einmal vor. Verpasse ich etwas, frage ich nach.")
        val how = taught.poll(10, TimeUnit.MINUTES)
        val got = ArrayList<Act>()
        val done = CountDownLatch(1)
        hand.post { listen(false); got.addAll(steps); steps.clear(); seen = null; done.countDown() }
        done.await(8, TimeUnit.SECONDS) // it may still be waiting for a busy app
        val said = when {
            stopped.isNotEmpty() -> stopped
            how == null -> "Das hat über 10 Minuten gedauert. Ich schaue nicht mehr zu."
            how != DONE -> "Okay, ich habe alles wieder vergessen."
            got.isEmpty() -> "Ich habe keine Schritte gesehen. Es gibt nichts zu wiederholen."
            else -> ""
        }
        if (said.isEmpty()) {
            finish("„$name“ gelernt")
            home()
            return got to "Gelernt: $name. ${got.size} ${if (got.size == 1) "Schritt" else "Schritte"}: ${got.take(8).joinToString(", ") { Lessons.say(it, appName(it.pkg)) }}${if (got.size > 8) " und ${got.size - 8} weitere" else ""}."
        }
        finish(said)
        home()
        return emptyList<Act>() to said
    }

    /** Taps and typing are only reported to Ultron while you teach it. */
    private fun listen(on: Boolean) {
        learning = on
        if (!on) { unglass(); hand.removeCallbacks(unseen); hand.removeCallbacks(ready); hand.removeCallbacks(closer) }
        val more = AccessibilityEvent.TYPE_VIEW_CLICKED or AccessibilityEvent.TYPE_VIEW_TEXT_CHANGED or AccessibilityEvent.TYPE_VIEW_FOCUSED
        serviceInfo = serviceInfo.apply { eventTypes = if (on) eventTypes or more else eventTypes and more.inv() }
    }

    /** Back to Ultron, which says how it went. */
    private fun home() {
        try { startActivity(packageManager.getLaunchIntentForPackage(packageName)!!.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) {}
    }

    /** One thing happened on the screen while you teach. */
    private fun watch(e: AccessibilityEvent) {
        val pkg = e.packageName?.toString() ?: return
        if (e.eventType == AccessibilityEvent.TYPE_VIEW_SCROLLED) scrolledAt = SystemClock.uptimeMillis()
        if (e.eventType == AccessibilityEvent.TYPE_VIEW_SCROLLED && !moved(e)) stillAt = e.eventTime
        if (explains(e)) fingerAt = 0
        if (!eyes.hasMessages(LOOK)) eyes.sendMessageDelayed(Message.obtain(eyes) { look() }.apply { what = LOOK }, 250)
        if (pkg == packageName || pkg == Settings.Secure.getString(contentResolver, Settings.Secure.DEFAULT_INPUT_METHOD)?.substringBefore('/')) return
        if (e.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED && pkg != "com.android.systemui" && pkg != launcher) {
            pageAt = e.eventTime
            // Your touch opened something. Its tap is reported in the same moment, or never.
            if (fingerAt in 1..pageAt) { hand.removeCallbacks(unseen); hand.postDelayed(unseen, 600) }
        }
        if (e.eventTime < openedAt) return // from before the restart: that page is gone, and so is what the tap did
        try {
            // Only what is really in front: a home screen can hold other apps' windows (Google's news feed).
            if ((atHome || e.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) && rootInActiveWindow?.packageName == pkg) {
                if (pkg == launcher) { atHome = true; if (e.eventType != AccessibilityEvent.TYPE_VIEW_CLICKED) return }
                guard(pkg)
                // An app can come back on a page that belongs to another app: go by the icon you tapped.
                val app = if (atHome) icon.takeIf { SystemClock.uptimeMillis() - iconAt < 8_000 } ?: pkg else pkg
                val start = packageManager.getLaunchIntentForPackage(app)
                if (atHome && start != null && pkg != launcher) {
                    atHome = false
                    icon = null
                    guard(app)
                    note(Act("open", app))
                    // From its first page, where repeating it starts too. A slow phone needs seconds: hold your taps until then.
                    openedAt = Long.MAX_VALUE
                    launchedAt = SystemClock.uptimeMillis()
                    launch(start)
                    cover(Color.TRANSPARENT) { true }
                    hand.postDelayed(ready, 1_200)
                    return
                }
            }
            when (e.eventType) {
                // The first touch on a text box only selects it: Android reports no tap. An app that just opened may select one itself.
                AccessibilityEvent.TYPE_VIEW_FOCUSED -> if (SystemClock.uptimeMillis() - iconAt > 3_000 && (e.isPassword || e.source?.isPassword == true)) throw Stopped(NO_SECRETS)
                AccessibilityEvent.TYPE_VIEW_CLICKED -> {
                    val n = e.source
                    clickedAt = SystemClock.uptimeMillis()
                    if (pkg == "com.android.systemui") { if (n != null && codeName(n) == "back") back(); return }
                    if (pkg == launcher) { icon = appAt(e); iconAt = clickedAt; return }
                    guard(pkg)
                    if (atHome) throw Stopped(NO_START)
                    if (n?.isPassword == true) throw Stopped(NO_SECRETS)
                    // A tap that closes its own page leaves no control behind: look it up by its words.
                    val words = (e.contentDescription ?: e.text.joinToString(", ")).toString().trim()
                    pointed?.let {
                        val echo = clickedAt - pointedAt < 5_000 && pkg == it.pkg && (n == it.node || (n != null && n == it.switch) || words.isEmpty() || words == it.label || words == it.title)
                        pointed = null
                        if (echo) return // already noted
                    }
                    val item = seen?.takeIf { seenAt > scrolledAt }?.items?.let { all -> if (n != null) all.firstOrNull { it.node == n } else all.filter { it.pkg == pkg && it.label == words }.singleOrNull() }
                    val parts = if (item == null && n != null && own(n).isEmpty()) pieces(n) else emptyList()
                    val label = item?.label ?: n?.let { own(it).ifEmpty { joined(parts) } }?.ifEmpty { null } ?: words
                    // Only its inside name, though it holds more: its words are gone or not there yet. "results" could be a buy button.
                    if (label.isBlank() && (n?.childCount ?: 0) > 0 && e.className?.endsWith("Spinner") != true) {
                        val at = e.eventTime
                        hand.postDelayed({ if (learning) missed("Diesen Knopf konnte ich nicht lesen", pageAt > at - 500) }, 600)
                        return
                    }
                    val on = item?.let { turns(it) } ?: e.isChecked.takeIf { item == null && Regex("Switch|CheckBox|Toggle").containsMatchIn(e.className ?: "") }
                    val a = Act("click", pkg, label.take(160), (n ?: item?.node)?.let { codeName(it) } ?: "", on = on, title = item?.title ?: n?.let { titled(it) } ?: parts.firstOrNull() ?: "", near = item?.near ?: n?.let { nearNow(it, pkg) } ?: "")
                    if (!Lessons.findable(a)) throw Stopped("Dieser Knopf hat keinen Namen, den ich wiederfinde. Das kann ich nicht lernen.")
                    note(a)
                }
                AccessibilityEvent.TYPE_VIEW_TEXT_CHANGED -> {
                    val n = e.source ?: return
                    if (n.isPassword || e.isPassword) throw Stopped(NO_SECRETS)
                    // Not typed by you: an app fills or empties its own box after a tap.
                    val text = (n.text ?: e.text.firstOrNull())?.toString() ?: ""
                    if (!n.isEditable || !n.isFocused || n.isShowingHintText || text.isEmpty() || SystemClock.uptimeMillis() - clickedAt < 300) return
                    if (pkg == launcher) return
                    guard(pkg)
                    if (atHome) throw Stopped(NO_START)
                    val a = Act("type", pkg, own(n), codeName(n), text)
                    if (Lessons.secret(a.label, a.code, text)) throw Stopped(NO_SECRETS)
                    note(a)
                }
            }
        } catch (why: Stopped) {
            halt(why.message!!)
        }
    }

    /** How its switch will stand after a tap. */
    private fun turns(item: Item) = item.switch?.let { it.className?.contains("Radio") == true || !it.isChecked }

    /**
     * Newer screens (Jetpack Compose) don't tell Android about a tap. So you point: a sheet of glass takes
     * your touch, and Ultron notes what lies under it and taps it for you.
     */
    private fun point(ask: String = "Berühre jetzt, was ich antippen soll.") {
        if (glass != null) return
        if (atHome) return teachBar("Öffne zuerst die App über ihr Symbol.")
        cover(Color.parseColor("#33FF3A3A")) { m ->
            if (m.action == MotionEvent.ACTION_UP) {
                val (x, y) = m.rawX.toInt() to m.rawY.toInt()
                unglass()
                val at = IntArray(2).also { bar?.getLocationOnScreen(it) }
                if (y >= at[1] && y < at[1] + (bar?.height ?: 0)) teachBar("Okay, mach weiter.") // you changed your mind
                else eyes.postDelayed({ under(x, y) }, 250)
            }
            true
        }
        teachBar(ask)
    }

    /** A sheet of glass over the whole screen: your touches go to [touch] and not to the app. */
    private fun cover(color: Int, touch: (MotionEvent) -> Boolean) { main.post {
        if (glass != null || !learning) return@post
        val v = View(this)
        v.setBackgroundColor(color)
        v.setOnTouchListener { _, m -> touch(m) }
        val p = WindowManager.LayoutParams(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN, PixelFormat.TRANSLUCENT)
        try { getSystemService(WindowManager::class.java).addView(v, p) } catch (_: Exception) { return@post }
        glass = v
    } }

    /** The app is there and quiet (4 seconds at most, a feed never is): your turn. */
    private val ready: Runnable = object : Runnable {
        override fun run() {
            val now = SystemClock.uptimeMillis()
            if (!learning) return
            if (now - lastEvent < 500 && now - launchedAt < 4_000) { hand.postDelayed(this, 150); return }
            unglass()
            openedAt = now
            teachBar("${steps.size}. ${Lessons.say(steps.last(), appName(steps.last().pkg))}. Mach weiter.")
        }
    }

    private fun unglass() { main.post {
        glass?.let { try { getSystemService(WindowManager::class.java).removeView(it) } catch (_: Exception) {} }
        glass = null
    } }

    /** Notes the button at this place and taps it, if it could be found again. */
    private fun under(x: Int, y: Int) {
        if (!learning) return
        try {
            val screen = readOnce()
            val r = Rect()
            val item = screen.items.filter { (it.node.isClickable || it.node.isCheckable || it.node.isEditable) && it.node.run { getBoundsInScreen(r); r.contains(x, y) } }
                .minByOrNull { it.node.getBoundsInScreen(r); r.width().toLong() * r.height() } ?: return teachBar("Da sehe ich keinen Knopf.")
            if (item.node.isPassword) throw Stopped(NO_SECRETS)
            val a = Act("click", item.pkg, item.label, codeName(item.node), on = turns(item), title = item.title, near = item.near)
            val (at, problem) = Lessons.find(spots(screen), a)
            if (!item.node.isEditable && (at == null || screen.items[at] !== item)) return teachBar(if (Lessons.findable(a)) "Das könnte ich nicht wiederholen: ${problem.ifEmpty { "Ein anderer Knopf heißt genauso" }}." else "Dieser Knopf hat keinen Namen, den ich wiederfinde.")
            hand.post {
                if (!learning) return@post
                try {
                    pointed = item
                    pointedAt = SystemClock.uptimeMillis()
                    if (!item.node.isEditable) note(a) // a text box: what you type there is the step
                    eyes.post { push(item.node) }
                } catch (why: Stopped) { halt(why.message!!) }
            }
        } catch (why: Stopped) { halt(why.message!!) } catch (_: Exception) { teachBar("Das hat nicht geklappt. Versuch es noch einmal.") }
    }

    /** The app whose icon was tapped on the home screen, or null when its name fits none or several. */
    private fun appAt(e: AccessibilityEvent): String? {
        val name = (e.text.firstOrNull { it.isNotBlank() } ?: e.contentDescription ?: return null).toString().trim()
        return packageManager.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)
            .filter { it.loadLabel(packageManager).toString().trim().equals(name, true) }.map { it.activityInfo.packageName }.distinct().singleOrNull()
    }

    private fun front() = steps.lastOrNull()?.pkg ?: ""

    private fun note(a: Act) {
        if (steps.size >= Lessons.STEPS) throw Stopped("Das sind mehr als ${Lessons.STEPS} Schritte. Zeig mir bitte etwas Kürzeres.")
        Lessons.add(steps, a)
        missed = false
        teachBar("${steps.size}. ${Lessons.say(a, appName(a.pkg))}")
    }

    private fun look() {
        if (!learning) return
        val at = SystemClock.uptimeMillis()
        window = active()?.also { known.add(it) } ?: window
        try { seen = readOnce(); seenAt = at } catch (why: Stopped) { halt(why.message!!) } catch (_: Exception) {}
    }

    /** Back and Enter are here because Android doesn't tell Ultron about the gesture or the keyboard's own key. */
    private fun teachBar(text: String): Unit = show(text, listOf(TAP, BACK, ENTER, CANCEL, DONE)) { b ->
        if (b == CANCEL || b == DONE) taught.offer(b) else hand.post { when (b) {
            TAP -> point()
            BACK -> { performGlobalAction(GLOBAL_ACTION_BACK); try { back() } catch (why: Stopped) { halt(why.message!!) } }
            ENTER -> findFocus(AccessibilityNodeInfo.FOCUS_INPUT)?.let { f ->
                if (!f.isPassword && f.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)) add("enter")
            }
        } }
    }

    /** Going back after a tap Ultron missed undoes that tap: neither is a step. */
    private fun back() {
        if (!missed) return note(Act("press", front(), text = "back"))
        missed = false
        hand.postDelayed(closer, 700) // the page you came from is back
    }

    private val closer = Runnable { if (learning) point("Berühre es noch einmal.") }

    /** The bar hears that you touched the screen, not where. */
    private fun touched(at: Long) {
        if (at in myFinger..myFinger + 1_500) return // that was me
        if (!learning || atHome || at < openedAt || glass != null || windows.any { it.type == AccessibilityWindowInfo.TYPE_INPUT_METHOD }) return
        fingerAt = at
        windowThen = window
        knownThen = known.toSet() // by the time this counts, Ultron may have looked at the new page too
        hand.removeCallbacks(unseen)
        hand.postDelayed(unseen, 1_500)
    }

    /** This event is what your touch did: a tap, a scroll, a text box. */
    private fun explains(e: AccessibilityEvent) = e.eventTime >= fingerAt - 50 && when (e.eventType) {
        AccessibilityEvent.TYPE_VIEW_CLICKED, AccessibilityEvent.TYPE_VIEW_TEXT_CHANGED -> true
        AccessibilityEvent.TYPE_VIEW_SCROLLED -> moved(e)
        AccessibilityEvent.TYPE_VIEW_FOCUSED -> e.source?.isEditable == true
        else -> false
    }

    private fun moved(e: AccessibilityEvent) = android.os.Build.VERSION.SDK_INT < 28 || e.scrollDeltaX != 0 || e.scrollDeltaY != 0

    private val unseen = Runnable {
        if (!learning || atHome || glass != null || fingerAt == 0L || lastEvent < fingerAt) return@Runnable // it changed nothing
        if (stillAt >= fingerAt && pageAt < fingerAt) return@Runnable // older lists report every scroll that way
        missed("Das habe ich verpasst", pageAt >= fingerAt && !closed() && fingerAt - pointedAt > 2_000) // never twice in a row for one button
    }

    /** Carrying on would teach a task with a hole in it: back to where you were, and once more with the glass up. */
    private fun missed(why: String, opened: Boolean) {
        fingerAt = 0
        missed = true
        // With gestures, that touch may have been your swipe back: going back twice would be wrong.
        val swipes = Settings.Secure.getInt(contentResolver, "navigation_mode", 0) == 2 || Settings.Global.getInt(contentResolver, "force_fsg_nav_bar", 0) == 1
        if (!opened || swipes) return teachBar("$why. Hat sich etwas geändert? Mach es rückgängig. Drück dann $TAP und berühre es noch einmal.")
        performGlobalAction(GLOBAL_ACTION_BACK)
        hand.postDelayed({ if (learning) { missed = false; point("$why. Ich bin zurückgegangen. Berühre es noch einmal.") } }, 900)
    }

    private fun add(key: String) = try { note(Act("press", front(), text = key)) } catch (why: Stopped) { halt(why.message!!) }

    /** Does the steps of [name] again. Stops at the first thing that isn't where it was: it never guesses. */
    fun replay(name: String, steps: List<Act>): String {
        if (!claim()) return BUSY
        var at = 0
        val said = try {
            for (a in steps) {
                at++
                check()
                show("$at von ${steps.size}: ${Lessons.say(a, appName(a.pkg))}", listOf(STOP))
                if (at == 1) { drawn(); check() }
                val problem = redo(a)
                if (problem != null) throw Stopped("$problem. Bei Schritt $at von ${steps.size} habe ich angehalten. Hat sich die App geändert? Dann zeig es mir noch einmal.")
                settle()
            }
            // A switch can refuse, or ask something first: look before saying it worked.
            steps.lastOrNull()?.takeIf { it.on != null }?.let { a ->
                val now = readOnce()
                val i = Lessons.find(spots(now), a).first
                if (i != null && now.items[i].switch?.isChecked == !a.on!!) throw Stopped("Ich habe „${Lessons.name(a)}“ angetippt. Es ist aber noch ${if (a.on) "aus" else "an"}. Bitte sieh nach.")
            }
            "Fertig: $name."
        } catch (e: Stopped) { e.message!! } catch (_: Exception) { "Bei Schritt $at ging etwas schief. Ich habe angehalten." }
        return finish(said)
    }

    /** One step. null when it worked, or what was wrong. */
    private fun redo(a: Act): String? {
        if (a.cmd == "open") {
            val app = appName(a.pkg)
            if (PilotRules.blocked(a.pkg, app)) throw Stopped("$NO_ENTRY.")
            return if (launch(packageManager.getLaunchIntentForPackage(a.pkg) ?: return "$app ist nicht auf diesem Tablet")) null else "$app ging nicht auf"
        }
        if (a.cmd == "press") {
            if (a.text == "enter") return if (enter() == "ok") null else "Enter ging nicht"
            return if (performGlobalAction(GLOBAL_ACTION_BACK)) null else "Zurückgehen ging nicht"
        }
        val (item, screen, problem) = seek(a)
        if (item == null) return problem.ifEmpty { null } // no problem: you're on that tab already
        if (a.cmd == "type") {
            SystemClock.sleep(1_500) // a search page that just opened misses text that comes all at once
            check()
            return if (write(item, a.text) == "ok") null else "Schreiben ging nicht"
        }
        if (a.on != null && item.switch?.isChecked == a.on) return null // already how you want it
        if (!click(item, screen)) return "„${Lessons.name(a)}“ ließ sich nicht antippen"
        return null
    }

    private fun spots(screen: Screen) = screen.items.map { Spot(it.pkg, it.label, codeName(it.node), it.node.isEditable, it.title, it.near) }

    /** The tab you're on. Many apps don't let you tap that one, so it isn't among the screen's buttons. */
    private fun chosen(n: AccessibilityNodeInfo?, pkg: String): List<Spot> {
        if (n == null || !n.isVisibleToUser || n.isClickable || n.packageName?.toString() != pkg) return emptyList()
        if (n.isSelected && own(n).isNotEmpty()) return listOf(Spot(pkg, own(n), codeName(n), false))
        return (0 until n.childCount).flatMap { chosen(n.getChild(it), pkg) }
    }

    /** Waits for the step's control (longer while the app is loading), then scrolls down to look for it. */
    private fun seek(a: Act): Triple<Item?, Screen, String> {
        var screen: Screen
        var why = ""
        val start = SystemClock.uptimeMillis()
        var scrolls = 0
        while (true) {
            screen = readOnce()
            val now = spots(screen)
            val (at, problem) = Lessons.find(if (a.cmd == "click" && a.on == null) now + chosen(rootInActiveWindow, a.pkg) else now, a)
            if (at != null) return Triple(screen.items.getOrNull(at), screen, "")
            why = problem
            val waited = SystemClock.uptimeMillis() - start
            if (waited < 6_000 || (waited < 20_000 && loading(rootInActiveWindow))) { SystemClock.sleep(300); continue }
            if (scrolls++ >= 8 || screen.pkg != a.pkg || screen.items.none { it.node.isScrollable }) break
            if (act(PilotRules.Step("scroll", null, "down"), screen) != "ok") break
        }
        return Triple(null, screen, why)
    }

    /** A progress bar or spinner is on the screen. */
    private fun loading(n: AccessibilityNodeInfo?, depth: Int = 0): Boolean {
        if (n == null || depth > 25 || !n.isVisibleToUser) return false
        return n.className?.contains("ProgressBar") == true || (0 until n.childCount).any { loading(n.getChild(it), depth + 1) }
    }

    private fun drive(request: String, routes: MutableList<PilotRoute>): String {
        val did = ArrayList<String>()
        var last = ""
        var same = 0
        var doubted = false
        // The app named first needs no AI to find it, and a slow one makes you wait.
        PilotRules.firstApp(request, apps().map { it.first })?.let { app ->
            show("„$app“ öffnen", listOf(STOP))
            did.add("open \"$app\" -> ${open(app, "")}")
            settle()
        }
        repeat(ROUNDS) {
            show("Ich schaue hin", listOf(STOP))
            var screen = read()
            // Android hides some private screens (passwords, payments) from apps like this one.
            if (screen.items.isEmpty() && screen.pkg != packageName) // read() already looked three times
                // Nothing at all from the start: an app update can leave Android's switch on but dead.
                return if (did.isEmpty() && screen.pkg.isEmpty()) "Android zeigt mir deinen Bildschirm nicht. Schalte Ultron Pilot in den Bedienungshilfen einmal aus und wieder ein."
                else "Diesen Bildschirm sehe ich nicht, Android hält ihn privat. Mach diesen Teil bitte selbst."
            show("Ich denke nach", listOf(STOP))
            val reply = ask(routes, "Request: $request\n\nDone so far:\n${did.takeLast(12).joinToString("\n").ifEmpty { "(nothing yet)" }}\n\nScreen now:\n${screen.text}")
            if (BuildConfig.DEBUG) android.util.Log.d("UltronPilot", "SCREEN\n${screen.text}\nREPLY\n$reply") // never in a release: screens hold personal text
            var acted = false
            for (line in PilotRules.commands(reply)) {
                val step = PilotRules.parse(line) ?: continue
                check()
                // Claimed right after acting: look at the result first.
                if (step.cmd == "done") {
                    if (acted) break
                    val missing = PilotRules.unproved(step.text, screen.text) ?: return step.text
                    if (doubted) return "${step.text.trimEnd('.')}. Aber $missing sehe ich nicht auf dem Bildschirm. Bitte sieh nach."
                    doubted = true
                    did.add("done -> NOT accepted: the screen doesn't show $missing. Read what it shows, and do it again if it's wrong")
                    acted = true
                    break
                }
                if (step.cmd == "open" && did.any { it.startsWith("${line.trim()} -> $NO_APP") }) return "Auf diesem Tablet gibt es keine App namens ${step.text}."
                // The same step on the same screen, three times: it isn't working.
                same = if (line.trim() + screen.text == last) same + 1 else 1
                last = line.trim() + screen.text
                if (same >= 3 && step.cmd == "open" && screen.pkg != packageName) return "${appName(screen.pkg)} ist offen. Den nächsten Schritt habe ich nicht gefunden. Ich habe angehalten."
                if (same >= 3 && did.last().endsWith(OPEN_ALREADY)) return "${step.text} ist offen. Sag mir, wenn noch etwas fehlt."
                if (same >= 3) return "Ich habe es dreimal versucht: ${PilotRules.say(step)}. Es hat sich nichts geändert. Ich habe angehalten."
                show(PilotRules.say(step), listOf(STOP))
                val result = act(step, screen)
                did.add("${line.trim().take(120)} -> $result")
                acted = true
                settle()
                if (step.cmd == "type" || step.cmd == "wait") continue
                // A keypad keeps its buttons, so the AI's next tap still means the same one. Else: new screen, new numbers.
                val now = if (step.cmd == "click") read() else break
                if (now.pkg != screen.pkg || !PilotRules.sameControls(screen.items.map { it.label }, now.items.map { it.label })) break
                screen = now
            }
            if (!acted) return "Ich weiß nicht, wie es weitergeht. Ich habe angehalten."
        }
        return "Nach $ROUNDS Bildschirmen habe ich angehalten. Sag mir, wenn noch etwas fehlt."
    }

    private fun check() {
        if (stopped.isNotEmpty()) throw Stopped(stopped)
        if (!getSystemService(PowerManager::class.java).isInteractive || getSystemService(KeyguardManager::class.java).isKeyguardLocked)
            throw Stopped("Das Tablet ist gesperrt. Ich habe angehalten.")
    }

    // -------------------------------------------------------------- reading
    /** Mid-animation a screen can read as empty, and the AI then guesses: look again first. */
    private fun read(): Screen {
        repeat(3) { readOnce().let { if (it.items.isNotEmpty()) return it }; SystemClock.sleep(700) }
        return readOnce()
    }

    private fun readOnce(): Screen {
        check()
        val items = ArrayList<Item>()
        val out = StringBuilder()
        var front = ""
        val seen = HashSet<String>()
        for (w in windows) { // the top window comes first
            if (w.type == AccessibilityWindowInfo.TYPE_INPUT_METHOD || w.type == AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY) continue
            val root = w.root ?: continue
            val pkg = root.packageName?.toString() ?: continue
            if (w.type != AccessibilityWindowInfo.TYPE_APPLICATION && !w.isActive) continue // status and navigation bars
            guard(pkg)
            if (front.isEmpty() || w.isActive) front = pkg
            if (pkg == packageName) { out.append("(Ultron itself is in front: open the app you need)\n"); continue }
            out.append("App: ${appName(pkg)}\n")
            walk(root, pkg, items, out, seen)
        }
        // A bank's page in a browser is the bank as well.
        if (items.any { PilotRules.addressBar(codeName(it.node)) && PilotRules.blocked(it.node.text?.toString(), it.label) }) throw Stopped("$NO_ENTRY. Mach diesen Teil bitte selbst.")
        if (front.isNotEmpty() && front != packageName && findFocus(AccessibilityNodeInfo.FOCUS_INPUT)?.isEditable != true && keys(front) != null) out.append("Cursor: in the page itself, which is no numbered field: type \"text\" without a number writes there\n")
        if (out.isEmpty()) out.append("(this screen shows me no buttons or text)")
        return Screen(front, PilotRules.listed(out.toString()).take(9000), items)
    }

    private fun walk(n: AccessibilityNodeInfo, pkg: String, items: MutableList<Item>, out: StringBuilder, seen: MutableSet<String>, row: MutableList<String>? = null) {
        if (!n.isVisibleToUser || items.size >= 120) return
        val own = own(n)
        if (own.isNotEmpty()) row?.add(own)
        val use = n.isClickable || n.isEditable || n.isCheckable
        var at: Item? = null
        if (use || n.isScrollable) {
            val parts = if (use && own.isEmpty()) pieces(n) else emptyList()
            val label = own.ifEmpty { joined(parts) }
            val item = Item(n, label, pkg, if (parts.size > 1) titled(n) ?: parts[0] else parts.firstOrNull() ?: "")
            at = item
            row?.let { item.row = it } // still filling up: complete once the whole row is read
            val kind = when { n.isEditable -> "field"; n.isCheckable -> "switch"; n.isClickable -> "button"; else -> "scroll area" }
            items.add(item)
            out.append("#${items.size} $kind \"${PilotRules.redact(label.ifEmpty { codeName(n) })}\"")
            if (n.isPassword) out.append(" (password: only the user may fill this)")
            else if (n.isEditable && !n.text.isNullOrEmpty() && !n.isShowingHintText) out.append(" = \"${PilotRules.redact(n.text.toString().take(200))}\"")
            if (n.isCheckable) out.append(if (n.isChecked) " on" else " off")
            if (n.isSelected) out.append(" selected")
            if (!n.isEnabled) out.append(" greyed out")
            out.append('\n')
            seen.add(label)
        } else if (own.isNotEmpty() && seen.none { own in it }) {
            out.append("text \"${PilotRules.redact(own)}\"\n")
        }
        val from = items.size
        if (row == null && (n.collectionInfo != null || n.className?.let { it.endsWith("RecyclerView") || it.endsWith("ListView") } == true)) rows(n, pkg, items, out, seen)
        else for (i in 0 until n.childCount) n.getChild(i)?.let { walk(it, pkg, items, out, seen, row) }
        at?.switch = if (n.isCheckable) n else items.subList(from, items.size).filter { it.node.isCheckable }.singleOrNull()?.node
    }

    /** Reads a list and keeps the texts of each row together. */
    private fun rows(list: AccessibilityNodeInfo, pkg: String, items: MutableList<Item>, out: StringBuilder, seen: MutableSet<String>) {
        var row = ArrayList<String>()
        val names = HashSet<String>()
        for (i in 0 until list.childCount) {
            val n = list.getChild(i) ?: continue
            val name = codeName(n)
            if (n.childCount > 0) {
                val from = items.size
                walk(n, pkg, items, out, seen, if (page(n)) null else ArrayList())
                // The row itself: its words say which one it is, unless they are the same for every row ("Alarm").
                items.getOrNull(from)?.takeIf { it.node == n }?.let { me ->
                    val own = own(n)
                    if (own.isEmpty() || own.any(Char::isDigit) || me.row.count { it == own } > 1) me.row = emptyList()
                }
            } else {
                // Android often leaves the row out and gives its parts side by side: a name that comes back starts the next one.
                if (name.isNotEmpty() && !names.add(name)) { row = ArrayList(); names.clear(); names.add(name) }
                walk(n, pkg, items, out, seen, if (name.isEmpty()) null else row)
            }
        }
    }

    /** The number of the row around [n], when you tapped before I had read the screen again. */
    private fun nearNow(n: AccessibilityNodeInfo, pkg: String): String {
        val items = ArrayList<Item>()
        rootInActiveWindow?.let { walk(it, pkg, items, StringBuilder(), HashSet()) }
        return items.firstOrNull { it.node == n }?.near ?: ""
    }

    /** A page you swipe through is in a list too, but it takes nearly the whole screen. */
    private fun page(n: AccessibilityNodeInfo) = Rect().also { n.getBoundsInScreen(it) }.height() > resources.displayMetrics.heightPixels * 0.7

    private fun own(n: AccessibilityNodeInfo): String {
        val hint = if (android.os.Build.VERSION.SDK_INT >= 26) n.hintText else null
        val words = if (n.isEditable) n.contentDescription ?: hint ?: n.text?.takeIf { n.isShowingHintText } else n.contentDescription?.takeIf { it.isNotBlank() } ?: n.text
        return words?.toString()?.replace(Regex("\\s+"), " ")?.trim()?.take(120) ?: ""
    }

    /** A row's words sit in its children. */
    private fun inside(n: AccessibilityNodeInfo): String = joined(pieces(n))

    private fun active() = windows.firstOrNull { it.type == AccessibilityWindowInfo.TYPE_APPLICATION && it.isActive }?.id

    /** You are back in a window from before: your touch closed a menu or a page, so going back would be one too many. */
    private fun closed() = active().let { it != null && it != windowThen && it in knownThen }

    /** What a row in Android's own lists is called: some phones put its value first ("Off", then "Wi-Fi"). */
    private fun titled(n: AccessibilityNodeInfo, depth: Int = 0): String? {
        for (i in 0 until if (depth > 4) 0 else n.childCount) {
            val c = n.getChild(i) ?: continue
            if (c.viewIdResourceName == "android:id/title" && c.isVisibleToUser) own(c).ifEmpty { null }?.let { return it }
            titled(c, depth + 1)?.let { return it }
        }
        return null
    }

    private fun joined(parts: List<String>) = parts.joinToString(", ").take(160)

    private fun pieces(n: AccessibilityNodeInfo, depth: Int = 0): List<String> {
        if (depth > 4) return emptyList()
        val parts = ArrayList<String>()
        for (i in 0 until n.childCount) {
            val c = n.getChild(i) ?: continue
            if (c.isVisibleToUser && !c.isPassword) own(c).let { if (it.isNotEmpty()) parts.add(it) else parts.addAll(pieces(c, depth + 1)) }
        }
        return parts
    }

    private fun codeName(n: AccessibilityNodeInfo) = n.viewIdResourceName?.substringAfterLast('/') ?: ""

    private fun appName(pkg: String) = try { packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString() } catch (_: Exception) { pkg }

    private fun guard(pkg: String) {
        if (PilotRules.blocked(pkg, appName(pkg)))
            throw Stopped("$NO_ENTRY. Mach diesen Teil bitte selbst.")
    }

    // --------------------------------------------------------------- acting
    private fun act(s: PilotRules.Step, screen: Screen): String {
        val item = if (s.cmd == "click") {
            val (at, problem) = PilotRules.pick(screen.items.map { PilotRules.redact(it.label.ifEmpty { codeName(it.node) }) }, s.id, s.text)
            screen.items[at ?: return problem]
        } else s.id?.let { screen.items.getOrNull(it - 1) ?: return "there is no #$it" }
        if (item != null && (!item.node.refresh() || !item.node.isVisibleToUser)) return "#${s.id} is gone, look again"
        if (item != null) guard(item.pkg)
        return when (s.cmd) {
            "open" -> open(s.text, screen.pkg)
            "click" -> {
                val n = item!!.node
                if (n.isPassword) return "that is a password box: only the user may touch it"
                val label = own(n).ifEmpty { inside(n) }
                val already = if (n.isSelected) OPEN_ALREADY else ""
                if (click(item, screen)) "tapped \"${PilotRules.redact(label)}\"$already" else "the tap didn't work"
            }
            "type" -> {
                if (item == null) return typeAtCursor(s.text, screen.pkg)
                if (!item.node.isEditable) return "#${s.id} is not a field"
                write(item, s.text)
            }
            "press" -> when (s.text) {
                "enter" -> enter()
                else -> if (performGlobalAction(when (s.text) { "back" -> GLOBAL_ACTION_BACK; "home" -> GLOBAL_ACTION_HOME; else -> GLOBAL_ACTION_NOTIFICATIONS })) "ok" else "that didn't work"
            }
            "scroll" -> {
                val target = item?.node ?: screen.items.map { it.node }.filter { it.isScrollable }.maxByOrNull { val r = Rect(); it.getBoundsInScreen(r); r.width() * r.height() }
                // Only up/down: "forward" on a sideways pager (TikTok) opens the creator's profile.
                val way = (if (s.text == "up") AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_UP else AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_DOWN).id
                if (target != null && target.actionList.any { it.id == way } && target.performAction(way)) {
                    // A list moves a page at a time, a web page only a fifth of one.
                    if (target.className?.contains("WebView") == true) repeat(2) { SystemClock.sleep(150); target.performAction(way) }
                    settle()
                    if (readOnce().text != screen.text) return "ok"
                }
                // Video feeds (TikTok, YouTube Shorts) have no up/down action, or ignore it: move a finger instead.
                val r = Rect().also { target?.getBoundsInScreen(it) }
                if (r.isEmpty) r.set(0, 0, resources.displayMetrics.widthPixels, resources.displayMetrics.heightPixels)
                if (swipe(r, s.text == "up")) { settle(); if (readOnce().text != screen.text) return "ok" }
                if (target == null) "nothing scrolls here" else "it doesn't scroll further"
            }
            else -> { SystemClock.sleep(s.text.toLong()); "ok" }
        }
    }

    /** Taps it, after your Ja if that could send, buy or delete something. */
    private fun click(item: Item, screen: Screen): Boolean {
        val n = item.node
        if (n.isPassword) throw Stopped("Das ist ein Passwortfeld. Bitte füll es selbst aus.")
        val label = own(n).ifEmpty { inside(n) } // as it reads now, not as it did before
        val drafted = screen.items.any { it.node.isEditable && it.node.refresh() && !it.node.isShowingHintText && !it.node.text.isNullOrBlank() && !PilotRules.enterIsSafe(it.label, codeName(it.node)) }
        if (!n.isEditable && (PilotRules.risky(label, codeName(n), drafted, item.pkg) || PilotRules.agreesToRisk(label, screen.text))) {
            if (!yes("Soll ich in ${appName(item.pkg)} ${if (label.isEmpty()) "einen Knopf ohne Namen" else "„$label“"} antippen?${if (item.near.isEmpty()) "" else " Daneben steht „${item.near.replace("\n", ", ")}“."}")) throw Stopped("Okay, ich habe es nicht gemacht.")
            // A list reuses its rows: after your Ja, this must still be the one I asked about.
            if (item.near.isNotEmpty() && readOnce().items.none { it.node == n && it.near == item.near }) throw Stopped("Der Bildschirm hat sich beim Fragen geändert. Ich habe nichts angetippt.")
        }
        return n.refresh() && push(n)
    }

    private fun write(item: Item, text: String): String {
        val n = item.node
        if (n.isPassword) throw Stopped("Das ist ein Passwortfeld. Bitte füll es selbst aus.")
        if (!PilotRules.typable(text)) throw Stopped("Das sieht nach einer Kartennummer aus. Bitte tipp sie selbst ein.")
        n.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
        if (n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text) })) return "ok"
        SystemClock.sleep(200)
        return if (n.refresh() && n.isFocused && content(n).isBlank()) typeAtCursor(text, item.pkg) else "typing didn't work"
    }

    /** What a keyboard could write into now, or null: no cursor, or Android 12 and older. */
    private fun keys(app: String): Keys? = if (android.os.Build.VERSION.SDK_INT >= 33) try { Keys.at(this, app) } catch (_: Exception) { null } else null

    private fun typeAtCursor(text: String, app: String): String {
        if (android.os.Build.VERSION.SDK_INT < 33) return "say which field: type #N \"text\""
        val k = keys(app) ?: return "there is no cursor: tap the field or the page first (in a notes app its keyboard button, \"Tastatur\"), then type"
        guard(k.pkg)
        if (k.secret) throw Stopped("Das ist ein Passwortfeld. Bitte füll es selbst aus.")
        if (!PilotRules.typable(text)) throw Stopped("Das sieht nach einer Kartennummer aus. Bitte tipp sie selbst ein.")
        return when (k.type(text)) { "done" -> "ok"; "sent" -> "ok, but the app doesn't show me the text: don't write it again"; else -> "typing didn't work" }
    }

    private fun enter(): String {
        val f = findFocus(AccessibilityNodeInfo.FOCUS_INPUT) ?: return "no field is selected"
        guard(f.packageName?.toString() ?: "")
        if (f.isPassword) throw Stopped("Das ist ein Passwortfeld. Mach es bitte selbst fertig.")
        if (!PilotRules.enterIsSafe(own(f), codeName(f)) && !yes("Soll ich in ${appName(f.packageName.toString())} Enter drücken? Das kann den Text senden."))
            throw Stopped("Okay, ich habe nichts gesendet.")
        return if (f.refresh() && f.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)) "ok" else "Enter didn't work"
    }

    /** Asks the app to press it, and uses a finger if that did nothing. */
    private fun push(n: AccessibilityNodeInfo): Boolean {
        val before = state(n)
        val t = SystemClock.uptimeMillis()
        myFinger = t // Android reports a press by a service to the bar as a touch
        if (press(n)) return true
        if (!n.isClickable) return tap(n)
        // Some apps say no and do it all the same: a finger now would land on whatever just opened there.
        SystemClock.sleep(500)
        return openedPage >= t || !n.refresh() || state(n) != before || tap(n)
    }

    private fun state(n: AccessibilityNodeInfo) = listOf(Rect().also { n.getBoundsInScreen(it) }, n.isChecked, n.isSelected, n.isEnabled, own(n))

    private fun press(n: AccessibilityNodeInfo): Boolean = n.isClickable && n.performAction(AccessibilityNodeInfo.ACTION_CLICK)

    private fun tap(n: AccessibilityNodeInfo): Boolean {
        val r = Rect()
        n.getBoundsInScreen(r)
        if (r.isEmpty) return false
        return gesture(Path().apply { moveTo(r.exactCenterX(), r.exactCenterY()) }, 60)
    }

    /** A finger up the middle of [r] (content moves down, "scroll down"), or down it for [up]. */
    private fun swipe(r: Rect, up: Boolean): Boolean {
        val (from, to) = if (up) 0.3f to 0.7f else 0.7f to 0.3f
        // Slow, so a list doesn't fly past what Pilot has to read.
        return gesture(Path().apply { moveTo(r.exactCenterX(), r.top + r.height() * from); lineTo(r.exactCenterX(), r.top + r.height() * to) }, 700)
    }

    private fun gesture(path: Path, ms: Long): Boolean {
        val done = SynchronousQueue<Boolean>()
        myFinger = SystemClock.uptimeMillis()
        val g = GestureDescription.Builder().addStroke(GestureDescription.StrokeDescription(path, 0, ms)).build()
        return dispatchGesture(g, object : GestureResultCallback() {
            override fun onCompleted(d: GestureDescription?) { done.offer(true, 1, TimeUnit.SECONDS) }
            override fun onCancelled(d: GestureDescription?) { done.offer(false, 1, TimeUnit.SECONDS) }
        }, null) && done.poll(2, TimeUnit.SECONDS) == true
    }

    private fun apps() = packageManager.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0).map { it.loadLabel(packageManager).toString() to it.activityInfo.packageName }

    private fun open(name: String, front: String): String {
        val site = Regex("""^(https?://)?([\w-]+(\.[\w-]+)+(/\S*)?)$""").find(name.trim())
        if (site != null && PilotRules.blocked(site.groupValues[2])) throw Stopped("$NO_ENTRY. Öffne diese Seite bitte selbst.")
        val intent = if (site != null) Intent(Intent.ACTION_VIEW, Uri.parse("https://" + site.groupValues[2])) else {
            val apps = apps()
            val want = name.trim().lowercase()
            val named = PilotRules.appNamed(name, apps.map { it.first })
            val (label, pkg) = apps.firstOrNull { it.first == named } ?: apps.filter { want in it.first.lowercase() || it.first.lowercase() in want }.maxByOrNull { it.first.length }
                ?: return "$NO_APP \"$name\" on this phone"
            if (PilotRules.blocked(pkg, label)) throw Stopped("$NO_ENTRY. Öffne $label bitte selbst.")
            if (pkg == front) return "$label is already open and in front: go on from this screen, don't open it again"
            packageManager.getLaunchIntentForPackage(pkg) ?: return "$label can't be opened"
        }
        val before = SystemClock.uptimeMillis()
        try { startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) { return "it didn't open" }
        while (lastEvent < before && SystemClock.uptimeMillis() - before < 4000) SystemClock.sleep(50)
        SystemClock.sleep(600)
        return "ok"
    }

    /** Opens an app at its first page, so a task always starts from the same place. */
    private fun launch(start: Intent): Boolean {
        val before = SystemClock.uptimeMillis()
        try { startActivity(start.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)) } catch (_: Exception) { return false }
        if (learning) return true // you look for yourself
        while (lastEvent < before && SystemClock.uptimeMillis() - before < 4000) SystemClock.sleep(50)
        SystemClock.sleep(600)
        return true
    }

    /** Waits until the screen has been quiet for a moment, 3 seconds at most. */
    private fun settle() {
        val t = SystemClock.uptimeMillis()
        SystemClock.sleep(250)
        while (SystemClock.uptimeMillis() - lastEvent < 350 && SystemClock.uptimeMillis() - t < 3000) SystemClock.sleep(50)
        check()
    }

    // ------------------------------------------------ writing where you ask (WritePlugin, WriteRules)
    /** One job for WritePlugin. Its answer is one word; whatever stopped it is told apart here. */
    private fun writing(gone: () -> Boolean, job: () -> String): String {
        if (!claim()) return "busy"
        return try {
            if (gone()) "stopped" else job()
        } catch (_: Stopped) {
            // check() stops for you or the lock, everything else for a bank or password app.
            try { check(); "blocked" } catch (_: Stopped) { if (stopped.isNotEmpty()) "stopped" else "locked" }
        } catch (_: Exception) {
            "failed"
        } finally {
            running = false
            main.post { if (!running) hide() }
        }
    }

    /** Puts [text] into the app called [name], or (no name) into the one in front. It never sends. */
    fun type(name: String, text: String, to: String, gone: () -> Boolean): String = writing(gone) { typeInto(name, text, to) }

    private fun typeInto(name: String, text: String, to: String): String {
        if (!PilotRules.typable(text)) return "password"
        val here = name.isEmpty()
        var app = ""
        if (!here) {
            val all = apps()
            val label = WriteRules.app(name, all.map { it.first }) ?: return "noapp"
            app = all.first { it.first == label }.second
            if (app == packageName) return "self"
            guard(app)
            show("„$label“ öffnen", listOf(STOP))
            startActivity((packageManager.getLaunchIntentForPackage(app) ?: return "failed").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
        val start = SystemClock.uptimeMillis()
        var asked = 0L
        var switched = false
        while (true) {
            if (!here && asked == 0L) settle() else check() // while it loads, its one box could be the first of several
            val there = inFront(app)
            val now = SystemClock.uptimeMillis()
            if (here && !there) return "self"
            if (there) {
                val screen = readOnce()
                val all = boxes(screen, app)
                val boxes = all.filterNot { it.pkg == WriteRules.NOTES && WriteRules.title(it.label, codeName(it.node)) }
                val at = pick(boxes, here, asked > 0 && to.isEmpty())
                if (at == WriteRules.SECRET) return "password"
                if (at != WriteRules.NONE && (to.isEmpty() || inChat(boxes[at].node, to))) return insert(boxes[at], text)
                // No box, but a cursor: a page only a keyboard can write on.
                if (android.os.Build.VERSION.SDK_INT >= 33 && to.isEmpty() && all.none { it.node.isFocused }) keys(app)?.let { k ->
                    guard(k.pkg)
                    if (k.secret) return "password"
                    if (here || asked > 0 || boxes.isEmpty()) return k.type(text)
                }
                if (!switched && inFront(WriteRules.NOTES)) { switched = true; if (penToKeys() || tapPage(screen.items)) { SystemClock.sleep(700); continue } }
            } else if (asked == 0L && now - start > 8_000) return "failed"
            if (asked > 0 && now - asked > 20_000) return if (to.isEmpty()) "nofield" else "nochat"
            if (asked == 0L && there && (here || now - start > 3_000)) {
                asked = now
                show(if (to.isEmpty()) "Tippe in das Feld, dann schreibe ich." else "Öffne den Chat mit $to, dann schreibe ich.", listOf(STOP))
            }
            SystemClock.sleep(250)
        }
    }

    /** Does the name [to] stand above this box, as the title of its chat does? */
    private fun inChat(box: AccessibilityNodeInfo, to: String): Boolean {
        fun at(n: AccessibilityNodeInfo) = android.graphics.Rect().also(n::getBoundsInScreen).let { WriteRules.Place(it.left, it.top, it.right, it.bottom) }
        val window = box.window ?: return false
        val all = android.graphics.Rect().also(window::getBoundsInScreen).let { WriteRules.Place(it.left, it.top, it.right, it.bottom) }
        val seen = ArrayList<Pair<String, WriteRules.Place>>()
        fun walk(n: AccessibilityNodeInfo, depth: Int) {
            if (depth > 40 || seen.size > 600 || !n.isVisibleToUser) return
            (n.text ?: n.contentDescription)?.let { seen.add(it.toString() to at(n)) }
            for (i in 0 until n.childCount) n.getChild(i)?.let { walk(it, depth + 1) }
        }
        walk(window.root ?: return false, 0)
        return WriteRules.inChat(to, seen, at(box), all)
    }

    /** Is [app] on the screen? No name: any app but Ultron. */
    private fun inFront(app: String) = windows.any { w ->
        val pkg = if (w.type == AccessibilityWindowInfo.TYPE_APPLICATION) w.root?.packageName?.toString() else null
        pkg != null && if (app.isEmpty()) pkg != packageName else pkg == app
    }

    private fun pick(boxes: List<Item>, here: Boolean = false, asked: Boolean = false) =
        WriteRules.choose(boxes.map { WriteRules.Field(it.label, codeName(it.node), it.node.isFocused, secret(it)) }, here, asked)

    /**
     * A new note in Samsung Notes: [share] hands it the text, and Ultron looks whether it arrived. Without a share it taps "Neue Notiz"
     * itself. Once shared it never pastes: when it can't see the text it says so ("sent") instead of writing it twice.
     */
    fun notes(text: String, share: Intent?, gone: () -> Boolean): String = writing(gone) {
        seenInNotes = ""
        show("In Notes schreiben", listOf(STOP))
        if (android.os.Build.VERSION.SDK_INT >= 33) typeNote(text)?.let { return@writing it }
        val shared = share != null && try { startActivity(share); true } catch (_: Exception) { false }
        if (!shared && !launch(packageManager.getLaunchIntentForPackage(WriteRules.NOTES) ?: return@writing "noapp")) return@writing "failed"
        val unseen = if (shared) "sent" else "failed"
        // Stopped after the text was handed over: it is there, and saying otherwise would get you a second note.
        try { newNote(text, shared) ?: unseen } catch (why: Stopped) { if (shared) "sent" else throw why } catch (_: Exception) { unseen }
    }

    @Volatile var seenInNotes = "" // the buttons of an empty new note, when Ultron found no way to write there: for the card
        private set

    /** Taps the button that changes Samsung Notes from the pen to the keyboard. False: there is none. */
    private fun penToKeys(): Boolean {
        val button = readOnce().items.firstOrNull { it.pkg == WriteRules.NOTES && it.node.isClickable && !it.node.isEditable && it.node.isEnabled && WriteRules.toKeys(it.label, codeName(it.node)) } ?: return false
        return push(button.node)
    }

    /**
     * A new note, written like a keyboard does: "Neue Notiz", the keyboard button if Notes begins with the pen, then the text. An empty
     * note you already have open is used as it is. null: no new note came up, so sharing may still help.
     */
    @androidx.annotation.RequiresApi(33)
    private fun typeNote(text: String): String? {
        // The cursor is in the note itself, not in a search box or the title.
        fun page(): Keys? {
            val f = findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
            if (f != null && f.isEditable && (WriteRules.title(own(f), codeName(f)) || PilotRules.enterIsSafe(own(f), codeName(f)))) return null
            return keys(WriteRules.NOTES)?.takeUnless { WriteRules.title(it.hint, "") || PilotRules.enterIsSafe(it.hint, "") }
        }
        fun items() = readOnce().items.filter { it.pkg == WriteRules.NOTES }
        fun adds(all: List<Item>) = all.firstOrNull { it.node.isClickable && !it.node.isEditable && WriteRules.newNote(it.label, codeName(it.node)) }
        var open = inFront(WriteRules.NOTES) && page()?.empty() == true
        if (!open) {
            if (!launch(packageManager.getLaunchIntentForPackage(WriteRules.NOTES) ?: return "noapp")) return null
            val end = SystemClock.uptimeMillis() + 9_000
            while (!open) {
                SystemClock.sleep(300)
                check()
                if (SystemClock.uptimeMillis() > end) return null
                if (inFront(WriteRules.NOTES)) adds(items())?.let { settle(); open = push(it.node) }
            }
            SystemClock.sleep(600)
        }
        val start = SystemClock.uptimeMillis()
        var wrote = false
        var tried = 0
        var tapped = false
        var asked = 0L
        while (true) {
            check()
            val now = SystemClock.uptimeMillis()
            if (inFront(WriteRules.NOTES)) {
                page()?.let { k ->
                    // Only into an empty note: an old one that came up by itself stays as it is.
                    if (wrote && !k.blank()) return "sent" // it took its time
                    if (!wrote && (k.blank() || asked > 0)) { wrote = true; k.type(text).let { if (it != "failed") return it } }
                }
                val all = items()
                // Older versions of Notes have a real box.
                val below = all.filter { it.node.isEditable && it.node.isEnabled && !WriteRules.title(it.label, codeName(it.node)) }
                below.getOrNull(pick(below))?.let { box -> if (box.node.refresh() && content(box.node).isBlank()) insert(box, text).let { if (it != "failed") return it } }
                // Twice, for the first tap may only fold out the tools.
                if (tried < 2 && now - start > 700 + tried * 2_500) { tried++; if (penToKeys()) { SystemClock.sleep(700); continue } }
                if (!tapped && now - start > 3_500) { tapped = true; tapPage(all); SystemClock.sleep(700); continue }
                if (asked == 0L && now - start > 6_000) {
                    asked = now
                    seenInNotes = all.mapNotNull { i -> listOf(i.label.take(30), codeName(i.node)).filter { it.isNotEmpty() }.joinToString("/").ifEmpty { null } }.distinct().take(24).joinToString(", ")
                    show("Tippe in die Notiz, bis die Tastatur kommt. Dann schreibe ich.", listOf(STOP))
                }
            }
            if (asked > 0 && now - asked > 20_000) return "nofield"
            if (now - start > 40_000) return "failed"
            SystemClock.sleep(300)
        }
    }

    /** A finger on the page of the open note, away from its bars. */
    private fun tapPage(items: List<Item>): Boolean {
        val w = windows.firstOrNull { it.type == AccessibilityWindowInfo.TYPE_APPLICATION && it.root?.packageName == WriteRules.NOTES } ?: return false
        val r = Rect().also(w::getBoundsInScreen)
        val (x, y) = r.exactCenterX() to r.top + r.height() * 0.4f
        // Not onto a button or a menu that lies there.
        if (items.any { i -> Rect().also { i.node.getBoundsInScreen(it) }.let { b -> b.contains(x.toInt(), y.toInt()) && b.width() < r.width() / 2 } }) return false
        return gesture(Path().apply { moveTo(x, y) }, 60)
    }

    /** Can Ultron write into what is in front, without you naming it? "notes", "field" (the cursor is in some app) or "". */
    fun writable(): String = when {
        running || Live.locked(this) -> ""
        // The list of your notes: a new one. An open note: into that.
        inFront(WriteRules.NOTES) -> if (keys(WriteRules.NOTES) != null || readOnce().items.any { it.pkg == WriteRules.NOTES && WriteRules.toKeys(it.label, codeName(it.node)) }) "field" else "notes"
        (findFocus(AccessibilityNodeInfo.FOCUS_INPUT)?.let { it.isEditable && it.packageName != packageName && !it.isPassword } == true) && inFront("") -> "field"
        else -> ""
    }

    private fun newNote(text: String, shared: Boolean): String? {
        val load = if (shared) 4_000 else 1_000
        val end = SystemClock.uptimeMillis() + 14_000
        var hands = 0L // off, until Notes had time to show it
        var added = false
        while (SystemClock.uptimeMillis() < end) {
            SystemClock.sleep(300)
            check()
            if (!inFront(WriteRules.NOTES)) continue
            val screen = readOnce()
            val items = screen.items.filter { it.pkg == WriteRules.NOTES }
            val now = SystemClock.uptimeMillis()
            if (hands == 0L) hands = now + load
            val boxes = boxes(screen, WriteRules.NOTES)
            // On a tablet an open note has a button for the next one too: once there is a box to write in, that isn't meant.
            val add = items.firstOrNull { it.node.isClickable && !it.node.isEditable && WriteRules.newNote(it.label, codeName(it.node)) }.takeIf { boxes.isEmpty() || !(shared || added) }
            val shown = ArrayList<Pair<String, Boolean>>()
            for (w in windows) w.root?.takeIf { it.packageName == WriteRules.NOTES }?.let { texts(it, shown) }
            if ((shared || added) && WriteRules.arrived(shown, text, add != null || items.any { WriteRules.cancels(it.label) })) return "done"
            if (now < hands) continue
            if (add != null) {
                if (shared && WriteRules.arrived(shown, text, false)) return null // there, or a preview: a second note would be worse
                if (!added) { added = true; push(add.node); hands = now + load }
                continue
            }
            if (!shared && !added) continue // some old note: never write into that
            val below = boxes.filterNot { WriteRules.title(it.label, codeName(it.node)) }
            val box = below.getOrNull(pick(below))
            if (box != null && box.node.refresh() && content(box.node).isBlank()) return insert(box, text, paste = !shared).takeIf { it != "failed" }
            if (shared) return null
        }
        return null
    }

    /** Every box you can write in, the one that has the cursor first. */
    private fun boxes(screen: Screen, app: String): List<Item> {
        val f = findFocus(AccessibilityNodeInfo.FOCUS_INPUT)?.takeIf { it.isEditable && it.packageName != packageName && (app.isEmpty() || it.packageName == app) }
        return listOfNotNull(f?.let { Item(it, own(it), it.packageName?.toString() ?: "") }) + screen.items.filter { it.node.isEditable && it.node.isEnabled && it.node != f && (app.isEmpty() || it.pkg == app) }
    }

    private fun secret(i: Item) = i.node.isPassword || WriteRules.passwordType(i.node.inputType) || PilotRules.secretField(i.label, codeName(i.node))

    /** What is written in a box, without its grey hint. */
    private fun content(n: AccessibilityNodeInfo): String = n.text?.toString()?.takeUnless { n.isShowingHintText || it == n.hintText?.toString() } ?: ""

    private fun texts(n: AccessibilityNodeInfo, out: MutableList<Pair<String, Boolean>>, depth: Int = 0) {
        if (depth > 40 || out.size > 400 || !n.isVisibleToUser) return
        if (n.isEditable) out.add(content(n) to true) else (n.text ?: n.contentDescription)?.let { out.add(it.toString() to false) }
        for (i in 0 until n.childCount) n.getChild(i)?.let { texts(it, out, depth + 1) }
    }

    /** At the cursor, or at the end. What was there stays, and Ultron reads it back. */
    private fun insert(item: Item, text: String, paste: Boolean = true): String {
        val n = item.node
        guard(item.pkg)
        if (!n.refresh()) return "failed"
        if (secret(item)) return "password"
        val inIt = n.isFocused
        if (!inIt) { n.performAction(AccessibilityNodeInfo.ACTION_FOCUS); SystemClock.sleep(150); check(); if (!n.refresh()) return "failed" }
        val old = content(n)
        val caret = if (inIt) maxOf(n.textSelectionStart, n.textSelectionEnd) else old.length // marked words stay
        val want = WriteRules.join(old, caret, text)
        fun select(at: Int) = n.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, Bundle().apply { putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, at); putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, at) })
        // Setting the text would drop pictures, links and a mail's formatting: there it is only ever pasted.
        val styled = (n.text as? Spanned)?.run { getSpans(0, length, StyleSpan::class.java).isNotEmpty() || getSpans(0, length, URLSpan::class.java).isNotEmpty() } == true
        val rich = old.isNotEmpty() && (styled || '\uFFFC' in old || old.length > 50_000 || onPage(n)) // Android may cut a very long text short
        if (!rich && n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, want.all) })) {
            val now = reread(n, old, want)
            if (now == WriteRules.Now.THERE) { select(want.at); return "done" }
            // A box that tells nothing may well have taken it.
            if (now == WriteRules.Now.OTHER || old.isEmpty()) return "sent"
        }
        if (!paste) return "failed"
        check()
        // Like a keyboard: that leaves pictures and formatting alone, and what you copied too.
        if (n.refresh() && n.isFocused && android.os.Build.VERSION.SDK_INT >= 33) keys(item.pkg)?.let { k ->
            if (k.secret) return "password"
            val said = k.type(text)
            if (said != "failed") return said
        }
        if (old.isNotEmpty()) {
            select(caret.takeIf { it in 0..old.length } ?: old.length)
            if (!n.refresh() || n.textSelectionStart != n.textSelectionEnd) return "failed" // it would replace marked words
        }
        val board = getSystemService(ClipboardManager::class.java)
        val before = try { board.primaryClip } catch (_: Exception) { null } // Android mostly keeps it from apps in the background
        board.setPrimaryClip(ClipData.newPlainText("Ultron", want.add).apply {
            if (android.os.Build.VERSION.SDK_INT >= 33) description.extras = PersistableBundle().apply { putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true) }
        })
        try {
            if (!n.performAction(AccessibilityNodeInfo.ACTION_PASTE)) return "failed"
            return when (reread(n, old, want)) { WriteRules.Now.THERE -> if (before == null) "pasted" else "done"; WriteRules.Now.SAME -> if (old.isEmpty()) "sent" else "failed"; else -> "sent" }
        } finally {
            if (before != null) board.setPrimaryClip(before) else if (android.os.Build.VERSION.SDK_INT >= 28) board.clearPrimaryClip()
        }
    }

    private fun reread(n: AccessibilityNodeInfo, old: String, want: WriteRules.Joined): WriteRules.Now {
        var now = WriteRules.Now.SAME
        repeat(12) {
            SystemClock.sleep(125)
            if (!n.refresh()) return WriteRules.Now.OTHER
            now = WriteRules.look(old, content(n), want)
            if (now == WriteRules.Now.THERE) return now
        }
        return now
    }

    /** Part of a web page, as the body of a mail is. */
    private fun onPage(n: AccessibilityNodeInfo): Boolean {
        var up: AccessibilityNodeInfo? = n
        repeat(40) { if (up?.className?.contains("WebView") == true) return true; up = up?.parent ?: return false }
        return false
    }

    // --------------------------------------------------------------- asking
    private fun ask(routes: MutableList<PilotRoute>, user: String): String {
        refused = 0
        val said = PilotRules.quickest(routes, 6_000, { check(); SystemClock.sleep(2_000) }, { it.tally.full }) { r ->
            check()
            var c: HttpURLConnection? = null
            try {
                c = URL(r.url).openConnection() as HttpURLConnection
                calls.add(c)
                c.instanceFollowRedirects = false // the key goes nowhere else
                c.connectTimeout = 8_000
                c.readTimeout = 25_000
                c.requestMethod = "POST"
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json")
                c.setRequestProperty("Authorization", "Bearer ${r.key}")
                val messages = JSONArray().put(JSONObject().put("role", "system").put("content", PilotRules.PROMPT)).put(JSONObject().put("role", "user").put("content", user))
                val body = JSONObject(r.body.toString()).put("messages", messages).put("stream", false)
                c.outputStream.use { it.write(body.toString().toByteArray()) }
                r.tally.sent()
                val code = c.responseCode
                r.tally.answered(code)
                if (code != 200) {
                    refused = code
                    if (PilotRules.isLimit(code)) {
                        val retry = c.getHeaderField("Retry-After") ?: ""
                        r.tally.answered(code, retry)
                        r.tally.answered(code, retry, PilotRules.start(c.errorStream?.bufferedReader(), r.key))
                    }
                    return@quickest null
                }
                val text = JSONObject(c.inputStream.bufferedReader().readText()).getJSONArray("choices").getJSONObject(0).getJSONObject("message").optString("content")
                val plain = text.replace(Regex("(?s)<think>.*?</think>"), "").trim()
                if (plain.isNotEmpty() && plain != "null") return@quickest plain
            } catch (_: Exception) {
                // this one is busy or away: the next one answers
            } finally {
                c?.let { calls.remove(it); it.disconnect() }
            }
            null
        }
        hangUp() // whoever is still thinking about this screen
        check()
        return said ?: throw Stopped(PilotRules.silent(refused))
    }

    /** Your Ja, on Ultron's own bar. No answer in 30 seconds means no. */
    private fun yes(question: String): Boolean {
        show(question, listOf(NO, YES))
        val ok = answers.poll(30, TimeUnit.SECONDS) == true
        check()
        return ok
    }

    // -------------------------------------------------------------- the bar
    @SuppressLint("SetTextI18n")
    private fun show(text: String, buttons: List<String>?, tapped: (String) -> Unit = { if (it == STOP) halt("Du hast $STOP gedrückt. Ich habe angehalten.") else answers.offer(it == YES) }) { main.post {
        if (BuildConfig.DEBUG) android.util.Log.d("UltronPilot", "BAR $text")
        val d = resources.displayMetrics.density
        fun px(v: Int) = (v * d).toInt()
        val manager = getSystemService(WindowManager::class.java)
        val box = bar ?: LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(px(16), px(8), px(8), px(8))
            background = GradientDrawable().apply { setColor(Color.parseColor("#F0170808")); cornerRadius = 24 * d; setStroke(px(1), Color.parseColor("#FF3A3A")) }
            filterTouchesWhenObscured = true // no other app may cover the question
            val p = WindowManager.LayoutParams(resources.displayMetrics.widthPixels - px(24), WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH, PixelFormat.TRANSLUCENT)
            setOnTouchListener { _, m -> if (m.action == MotionEvent.ACTION_OUTSIDE && learning) { val at = m.eventTime; hand.post { touched(at) } }; false }
            p.gravity = Gravity.TOP
            p.y = px(40)
            try { manager.addView(this, p) } catch (_: Exception) { return@post }
            bar = this
        }
        box.removeAllViews()
        val many = (buttons?.size ?: 0) > 2 // the teaching bar: words above, buttons below
        box.orientation = if (many) LinearLayout.VERTICAL else LinearLayout.HORIZONTAL
        val row = if (many) LinearLayout(this) else box
        box.addView(TextView(this).apply {
            this.text = "Ultron: $text"
            setTextColor(Color.WHITE)
            textSize = 14f
            maxLines = 4
            if (many) setPadding(0, px(6), px(8), px(6))
            var from = 0f
            // It can cover an app's own buttons: drag it up or down by its words.
            setOnTouchListener { _, m ->
                val p = box.layoutParams as WindowManager.LayoutParams
                if (m.action == MotionEvent.ACTION_DOWN) from = m.rawY - p.y
                else if (m.action == MotionEvent.ACTION_MOVE) { p.y = (m.rawY - from).toInt().coerceIn(px(24), (resources.displayMetrics.heightPixels - box.height).coerceAtLeast(px(24))); manager.updateViewLayout(box, p) }
                true
            }
        }, LinearLayout.LayoutParams(if (many) LinearLayout.LayoutParams.MATCH_PARENT else 0, LinearLayout.LayoutParams.WRAP_CONTENT, if (many) 0f else 1f))
        if (many) box.addView(row, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
        for (b in buttons ?: emptyList()) row.addView(Button(this).apply {
            this.text = b
            isAllCaps = false
            if (many) setPadding(0, paddingTop, 0, paddingBottom) // five in a row on a narrow phone
            filterTouchesWhenObscured = true
            setOnClickListener { tapped(b) }
        }, if (many) LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f) else LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT))
    } }

    /** Waits until the bar is really on the screen: opening an app first can hold it back for a second, and STOPP with it. */
    private fun drawn() {
        val t = SystemClock.uptimeMillis()
        // Android's own list of what can be touched: the view itself says it's there long before that.
        while (windows.none { it.type == AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY } && SystemClock.uptimeMillis() - t < 4_000) SystemClock.sleep(50)
    }

    private fun hide() {
        bar?.let { try { getSystemService(WindowManager::class.java).removeView(it) } catch (_: Exception) {} }
        bar = null
    }

    companion object {
        const val ROUNDS = 25 // screens looked at per request
        private const val NO_APP = "no app called"
        private const val OPEN_ALREADY = ", which was already selected: if that is all the request asked for, say done"
        private const val LOOK = 1
        // The bar's buttons: what they say is also how a tap on them is told apart.
        private const val STOP = "STOPP"
        private const val YES = "Ja"
        private const val NO = "Nein"
        private const val TAP = "Tippen"
        private const val BACK = "Zurück"
        private const val ENTER = "Enter"
        private const val CANCEL = "Abbruch" // five in a row on a narrow screen
        private const val DONE = "Fertig"
        private const val BUSY = "Ich bin gerade schon dabei. Drück zuerst $STOP."
        private const val NO_ENTRY = "Von Geld, Passwörtern und Berechtigungen lasse ich die Finger"
        private const val NO_START = "Ich habe nicht erkannt, welche App das war. Zeig es mir bitte noch einmal und öffne die App über ihr Symbol."
        private const val NO_SECRETS = "Passwörter, Codes und Kartennummern lerne ich nie. Ich schaue nicht mehr zu und habe alles vergessen."
        @Volatile var on: PilotService? = null
    }
}
