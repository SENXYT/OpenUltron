package com.ultron.phone

import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  private var page: WebView? = null
  private var paused = false

  /** On the screen, also next to another app. */
  var shown = false
    private set

  override fun onCreate(savedInstanceState: Bundle?) {
    // Ultron is always dark: light status and navigation icons, whatever the phone's theme.
    enableEdgeToEdge(SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT))
    super.onCreate(savedInstanceState)
    current = this
    // Edge to edge, Android no longer makes room for the keyboard: lift Ultron above it.
    ViewCompat.setOnApplyWindowInsetsListener(findViewById<View>(android.R.id.content)) { view, insets ->
      view.setPadding(0, 0, 0, insets.getInsets(WindowInsetsCompat.Type.ime()).bottom)
      insets
    }
    if (savedInstanceState == null) Remind.tapped(this, intent)
    LiveService.on?.knocked(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    Remind.tapped(this, intent)
    LiveService.on?.knocked(intent)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    page = webView
    // The page answers you in the background too: Android shouldn't end its renderer because nobody looks at it.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
  }

  /**
   * Android's WebView freezes a page nobody has seen for five minutes: its timers, requests and drawing stop, only
   * what we call directly still runs. So while it has something to do for you ([on]) it counts as visible.
   */
  fun work(on: Boolean) {
    page?.dispatchWindowVisibilityChanged(if (on || shown) View.VISIBLE else View.GONE)
  }

  /** "Visible" no longer tells the page whether you can see it, so we do. */
  private fun tell() = page?.evaluateJavascript("window.ultronBehind=${!shown};document.dispatchEvent(new Event('visibilitychange'))", null)

  // Back out of the app while Ultron runs: only put it away. Closed, the page would have to load again before it can answer.
  override fun finishAfterTransition() {
    if (LiveService.on == null || !moveTaskToBack(true)) super.finishAfterTransition()
  }

  override fun onStart() {
    super.onStart()
    shown = true
    tell()
    LiveService.on?.run { places(); refresh() }
  }

  override fun onStop() {
    super.onStop()
    shown = false
    tell()
    LiveService.on?.refresh()
    // Android hides the page a moment from now, also in the middle of an answer.
    for (ms in longArrayOf(400, 2_000)) page?.postDelayed({ LiveService.on?.nudge() }, ms)
  }

  override fun onResume() {
    super.onResume()
    paused = false
  }

  override fun onPause() {
    super.onPause() // pauses the page
    paused = true
    if (LiveService.on != null) page?.onResume()
  }

  /** The service came or went: in the background the page only runs with it. */
  fun liveChanged() {
    val on = LiveService.on != null
    if (!on) stayOn(false)
    if (paused) page?.run { if (on) onResume() else onPause() }
  }

  private var live = false
  private var clock = false

  fun stayOn(on: Boolean) {
    live = on
    bright()
  }

  /** The clock for the charger is on the screen (DockPlugin.kt). */
  fun dock(on: Boolean) {
    clock = on
    bright()
  }

  private fun bright() {
    if (live || clock) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
  }

  override fun onDestroy() {
    if (current === this) current = null
    super.onDestroy()
    // The process can outlive this window: a page nobody sees must not go on listening and answering.
    page?.let { (it.parent as? ViewGroup)?.removeView(it); it.destroy() }
    page = null
  }

  companion object {
    /** The open window, if there is one. Main thread only. */
    var current: MainActivity? = null
      private set
  }
}
