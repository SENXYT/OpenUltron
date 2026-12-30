package com.ultron.phone

import android.app.Activity
import android.content.ClipData
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Base64
import androidx.core.content.FileProvider
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.util.concurrent.Executors

@InvokeArg
class ShareFile {
    var name: String = ""
    var mime: String = ""
    var data: String = "" // base64
}

@InvokeArg
class ShareArgs {
    var files: Array<ShareFile> = emptyArray()
    var to: String = "" // "notes": straight to Samsung Notes
}

/**
 * Pages in your handwriting (frontend/src/lib/hand/share.ts) and the diary's text file: into the gallery or the downloads, or to another app.
 * Only when you tap it. What is in them is never logged.
 */
@TauriPlugin
class SharePlugin(private val activity: Activity) : Plugin(activity) {
    private val work = Executors.newSingleThreadExecutor()

    /** From Android 10 on without any permission. {where}: the folder, to tell you. */
    @Command
    fun save(invoke: Invoke) {
        if (Build.VERSION.SDK_INT < 29) return invoke.reject("Dieses Android ist zu alt zum Speichern. Tippe stattdessen auf Teilen.")
        off(invoke, "Das konnte ich nicht speichern. Ist der Speicher voll?") {
            val f = invoke.parseArgs(ShareFile::class.java)
            val bytes = read(listOf(f)).single()
            val picture = f.mime == ShareRules.PNG
            val folder = if (picture) "Pictures/Mein Ultron" else "Download/Mein Ultron"
            val resolver = activity.contentResolver
            val about = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, ShareRules.name(f.name, f.mime))
                put(MediaStore.MediaColumns.MIME_TYPE, f.mime)
                put(MediaStore.MediaColumns.RELATIVE_PATH, folder)
                put(MediaStore.MediaColumns.IS_PENDING, 1) // other apps see it once it is complete
            }
            val file = resolver.insert(if (picture) MediaStore.Images.Media.EXTERNAL_CONTENT_URI else MediaStore.Downloads.EXTERNAL_CONTENT_URI, about)!!
            try {
                resolver.openOutputStream(file)!!.use { it.write(bytes) }
                resolver.update(file, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
            } catch (e: Exception) {
                resolver.delete(file, null, null) // no half file
                throw e
            }
            JSObject().apply { put("where", if (picture) "Bilder/Mein Ultron" else "Downloads/Mein Ultron") }
        }
    }

    /** {to}: "notes", or "menu" when Android's share menu opened. */
    @Command
    fun share(invoke: Invoke) = off(invoke, "Das konnte ich nicht teilen. Speichere es stattdessen.") {
        val a = invoke.parseArgs(ShareArgs::class.java)
        val all = read(a.files.toList())
        val folder = File(activity.cacheDir, "handschrift")
        folder.deleteRecursively() // what you shared before
        folder.mkdirs()
        val names = ShareRules.names(a.files.map { ShareRules.name(it.name, it.mime) })
        val uris = all.mapIndexed { i, bytes ->
            FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", File(folder, names[i]).apply { writeBytes(bytes) })
        }
        val send = send(uris, a.files[0].mime)
        val notes = Intent(send).setPackage(NOTES)
        val direct = a.to == "notes" && notes.resolveActivity(activity.packageManager) != null
        val went = if (direct && open(notes)) "notes" else "menu"
        if (went == "menu" && !open(Intent.createChooser(send, null))) throw Refused("Auf diesem Tablet ist keine App, die das annimmt.")
        JSObject().apply { put("to", went) }
    }

    private fun send(uris: List<Uri>, type: String) = Intent(if (uris.size > 1) Intent.ACTION_SEND_MULTIPLE else Intent.ACTION_SEND).apply {
        this.type = type
        if (uris.size > 1) putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(uris)) else putExtra(Intent.EXTRA_STREAM, uris[0])
        clipData = ClipData.newRawUri("", uris[0]).apply { uris.drop(1).forEach { addItem(ClipData.Item(it)) } } // the right to read goes with it
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }

    private fun open(intent: Intent): Boolean = try {
        activity.startActivity(intent)
        true
    } catch (_: Exception) { false } // gone, or it doesn't let others in

    /** The files, once they are what they say they are. */
    private fun read(files: List<ShareFile>): List<ByteArray> {
        ShareRules.problem(files.map { it.mime to it.data.length })?.let { throw Refused(it) }
        return files.map { f ->
            val bytes = try { Base64.decode(f.data, Base64.DEFAULT) } catch (_: IllegalArgumentException) { ByteArray(0) }
            if (!ShareRules.isReally(f.mime, bytes)) throw Refused("Die Datei ist beschädigt. Versuch es noch einmal.")
            bytes
        }
    }

    private class Refused(message: String) : Exception(message)

    /** Files and long base64 stay off the main thread. */
    private fun off(invoke: Invoke, failed: String, act: () -> JSObject) = work.execute {
        try {
            invoke.resolve(act())
        } catch (e: Refused) {
            invoke.reject(e.message)
        } catch (_: Exception) {
            invoke.reject(failed)
        } catch (_: OutOfMemoryError) {
            invoke.reject("Das ist zu viel auf einmal. Kürze den Text oder nimm PDF.")
        }
    }

    private companion object {
        const val NOTES = "com.samsung.android.app.notes"
    }
}

object ShareRules {
    const val PNG = "image/png"
    const val PDF = "application/pdf"
    const val TEXT = "text/plain"
    private const val MOST_FILES = 30
    private const val MOST_EACH = 19_000_000 // the bridge to the page takes no longer text
    private const val MOST_CHARS = 60_000_000L // base64 of about 45 MB, all files together

    /** Why these files can't go out; null: they can. [files]: kind and length of the base64. */
    fun problem(files: List<Pair<String, Int>>): String? = when {
        files.isEmpty() || files.any { it.second == 0 } -> "Es gibt nichts zu speichern."
        files.any { it.first != PNG && it.first != PDF && it.first != TEXT } || files.distinctBy { it.first }.size > 1 -> "Ich kann nur Bilder, PDFs oder Text weitergeben."
        files.any { it.second > MOST_EACH } || files.size > MOST_FILES || files.sumOf { it.second.toLong() } > MOST_CHARS -> "Das ist zu viel auf einmal. Kürze den Text."
        else -> null
    }

    fun isReally(mime: String, bytes: ByteArray): Boolean {
        // Text: UTF-8 and nothing binary.
        if (mime == TEXT) return bytes.isNotEmpty() && 0.toByte() !in bytes && try {
            Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes))
            true
        } catch (_: CharacterCodingException) { false }
        val start = if (mime == PNG) byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A) else "%PDF-".toByteArray()
        return bytes.size > start.size && start.indices.all { bytes[it] == start[it] }
    }

    /** Only a name: no folder, nothing a file system stumbles over, and always the right ending. */
    fun name(raw: String, mime: String): String {
        val end = when (mime) {
            PNG -> ".png"
            TEXT -> ".txt"
            else -> ".pdf"
        }
        val clean = raw.substringAfterLast('/').substringAfterLast('\\')
            .replace(Regex("""[\p{Cc}\p{Cf}<>:"|?*%]"""), "")
            .let { if (it.endsWith(end, ignoreCase = true)) it.dropLast(end.length) else it }
            .trim { it == '.' || it.isWhitespace() }
            .take(80).trimEnd()
        return clean.ifEmpty { "Handschrift" } + end
    }

    /** The same name twice would overwrite the first page. */
    fun names(all: List<String>): List<String> {
        val used = HashSet<String>()
        return all.map { n ->
            var name = n
            var i = 2
            while (!used.add(name.lowercase())) name = "${n.substringBeforeLast('.')} (${i++}).${n.substringAfterLast('.')}"
            name
        }
    }
}
