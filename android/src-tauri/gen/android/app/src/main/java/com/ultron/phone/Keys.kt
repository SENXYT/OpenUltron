package com.ultron.phone

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.InputMethod
import android.os.SystemClock
import android.view.inputmethod.EditorInfo
import androidx.annotation.RequiresApi

/**
 * Types like a keyboard, into whatever the cursor is in. Some pages to write on are no text box to Android (the page of Samsung Notes
 * is one drawing), so PilotService finds nothing it could fill; a keyboard can still write there. Android 13 and later.
 */
@RequiresApi(33)
class Keys private constructor(private val link: InputMethod.AccessibilityInputConnection, private val info: EditorInfo) {
    val pkg: String = info.packageName ?: ""
    val secret get() = WriteRules.passwordType(info.inputType) || PilotRules.secretField(hint, info.fieldName ?: "")
    val hint get() = info.hintText?.toString() ?: ""

    /** The text around the cursor and where the cursor is in it, or null when the app doesn't tell. */
    private fun around(): Pair<String, Int>? = try { link.getSurroundingText(AROUND, AROUND, 0)?.let { it.text.toString() to maxOf(it.selectionStart, it.selectionEnd).coerceIn(0, it.text.length) } } catch (_: Exception) { null }

    /** Nothing is written here yet. An app that doesn't tell counts as empty. */
    fun blank() = around()?.first.isNullOrBlank()
    /** The same, and the app says so. */
    fun empty() = around()?.first?.isBlank() == true

    /** Writes at the cursor. "done": read back. "sent": the app doesn't let anyone look. "failed": it didn't take it. */
    fun type(text: String): String {
        val old = around()
        try {
            // Marked words stay: the cursor goes behind them.
            link.getSurroundingText(0, 0, 0)?.let { if (it.selectionStart != it.selectionEnd && it.offset >= 0) maxOf(it.selectionStart, it.selectionEnd).let { end -> link.setSelection(it.offset + end, it.offset + end) } }
        } catch (_: Exception) {}
        val add = if (old == null) text else WriteRules.join(old.first, old.second, text).add
        link.commitText(add, 1, null)
        if (old == null) return "sent"
        var moved = false
        repeat(16) {
            SystemClock.sleep(125)
            val now = around() ?: return "sent"
            if (WriteRules.typed(now.first.take(now.second), add)) return "done"
            moved = moved || now.first != old.first
        }
        return if (moved) "sent" else "failed"
    }

    companion object {
        private const val AROUND = 25_000

        /** null: no cursor anywhere, or it is in another app than [app] (empty: any but Ultron). */
        fun at(service: AccessibilityService, app: String): Keys? {
            val method = service.inputMethod?.takeIf { it.currentInputStarted } ?: return null
            val info = method.currentInputEditorInfo ?: return null
            val pkg = info.packageName ?: return null
            // A game or a list says "no text" (0) and would turn letters into key presses.
            if (pkg == service.packageName || (app.isNotEmpty() && pkg != app) || (info.inputType == 0 && pkg != WriteRules.NOTES)) return null
            return method.currentInputConnection?.let { Keys(it, info) }
        }
    }
}
