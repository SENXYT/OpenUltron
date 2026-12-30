package com.ultron.phone

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.util.UUID
import java.util.concurrent.Executors

@InvokeArg
class WriteArgs {
    var title: String = ""
    var app: String = "" // empty: the app in front
    var text: String = ""
    var to: String = "" // whose chat has to be open, empty: any
}

/**
 * Writes your text into Samsung Notes or another app (frontend/src/lib/write.ts). It only puts the text in: sending stays with you.
 * Each command answers with one word, "state"; the sentences are in write.ts. Nothing you write is logged.
 */
@TauriPlugin
class WritePlugin(private val activity: Activity) : Plugin(activity) {
    private val work = Executors.newSingleThreadExecutor() // one after the other
    private var jobs = 0 // main thread only
    @Volatile private var ended = 0 // the last job you stopped, also one that hadn't begun

    /** A new note. Samsung Notes takes a shared text without any permission; with Pilot on, Ultron also looks whether it arrived. */
    @Command
    fun notes(invoke: Invoke) {
        val a = invoke.parseArgs(WriteArgs::class.java)
        if (a.text.isBlank()) return answer(invoke, "failed")
        if (Live.locked(activity)) return answer(invoke, "locked")
        if (activity.packageManager.getLaunchIntentForPackage(WriteRules.NOTES) == null) return answer(invoke, "noapp")
        val share = share(a.title.take(100), a.text.take(MOST))
        PilotService.on?.let { service -> return run(invoke) { gone -> service.notes(a.text.take(MOST), share, gone) } }
        if (share == null) return answer(invoke, "noservice")
        // Android silently ignores a start from the background without "Über anderen Apps einblenden".
        if (MainActivity.current?.shown != true && !Settings.canDrawOverlays(activity)) return answer(invoke, "behind")
        answer(invoke, try { activity.applicationContext.startActivity(share); "sent" } catch (_: Exception) { "failed" })
    }

    /** Into the box you are in, or the one you tap next. */
    @Command
    fun type(invoke: Invoke) {
        val a = invoke.parseArgs(WriteArgs::class.java)
        if (a.text.isBlank()) return answer(invoke, "failed")
        if (Live.locked(activity)) return answer(invoke, "locked")
        val service = PilotService.on ?: return answer(invoke, "noservice")
        run(invoke) { gone -> service.type(a.app.trim(), a.text.take(MOST), a.to.trim(), gone) }
    }

    /** Where a text would go that you don't say the place for: see PilotService.writable. */
    @Command
    fun place(invoke: Invoke) {
        val service = PilotService.on ?: return answer(invoke, "")
        work.execute { answer(invoke, try { service.writable() } catch (_: Exception) { "" }) }
    }

    @Command
    fun copy(invoke: Invoke) {
        try {
            activity.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("Ultron", invoke.parseArgs(WriteArgs::class.java).text))
            answer(invoke, "done")
        } catch (_: Exception) {
            answer(invoke, "failed")
        }
    }

    @Command
    fun halt(invoke: Invoke) {
        ended = jobs
        PilotService.on?.halt("Du hast mich angehalten.")
        invoke.resolve()
    }

    private fun run(invoke: Invoke, job: (() -> Boolean) -> String) {
        val mine = ++jobs
        work.execute { answer(invoke, job { ended >= mine }) }
    }

    private fun answer(invoke: Invoke, state: String) = invoke.resolve(JSObject().apply {
        put("state", state)
        if (state == "nofield") PilotService.on?.seenInNotes?.takeIf { it.isNotEmpty() }?.let { put("seen", it) }
    })

    /** The text, addressed to the page of Samsung Notes that takes shared texts. Null when there is none. */
    private fun share(title: String, text: String): Intent? {
        val share = Intent(Intent.ACTION_SEND).setType("text/plain").setPackage(WriteRules.NOTES)
        val to = activity.packageManager.queryIntentActivities(share, PackageManager.MATCH_DEFAULT_ONLY).firstOrNull { it.activityInfo.exported }?.activityInfo ?: return null
        share.setClassName(to.packageName, to.name).putExtra(Intent.EXTRA_TEXT, text).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (title.isNotBlank()) share.putExtra(Intent.EXTRA_SUBJECT, title).putExtra(Intent.EXTRA_TITLE, title)
        // Two shares differ only in their text, and Android would take the second for the first and just show that note again.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) share.identifier = UUID.randomUUID().toString()
        return share
    }

    private companion object {
        const val MOST = 20_000
    }
}
