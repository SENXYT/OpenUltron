package com.ultron.phone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ShareRulesTest {
    private val png = ShareRules.PNG
    private val pdf = ShareRules.PDF

    @Test fun keepsOnlyAName() {
        assertEquals("Handschrift 2026-12-30 Seite 1.png", ShareRules.name("Handschrift 2026-12-30 Seite 1.png", png))
        assertEquals("passwd.pdf", ShareRules.name("../../etc/passwd", pdf))
        assertEquals("b.png", ShareRules.name("C:\\a\\b.PNG", png))
        assertEquals("Brief.exe.pdf", ShareRules.name("Brief.exe", pdf))
        assertEquals("ab.pdf", ShareRules.name("a\u0000\n<>:\"|?*\u202Eb", pdf))
        for (empty in listOf("", "..", "/", " . ", ".png", "a/..")) assertEquals(empty, "Handschrift.png", ShareRules.name(empty, png))
        val long = ShareRules.name("ä".repeat(500), pdf)
        assertEquals(84, long.length)
        assertTrue(long.endsWith(".pdf"))
    }

    @Test fun neverUsesANameTwice() {
        assertEquals(listOf("a.png", "a (2).png", "A (3).png", "b.png"), ShareRules.names(listOf("a.png", "a.png", "A.png", "b.png")))
        assertEquals(listOf("a.png", "a (2).png", "a (2) (2).png"), ShareRules.names(listOf("a.png", "a.png", "a (2).png")))
    }

    @Test fun aSubjectIsOneFolderAndNeverAWayOut() {
        assertEquals("Mathematik", ShareRules.folder("Mathematik"))
        assertEquals("Deutsch-Geschichte", ShareRules.folder("Deutsch / Geschichte"))
        for (bad in listOf("../../Download", "..\\..\\x", "/etc/passwd", "a/../../b", ".hidden", "..", "a\u0000/..\u202E/b", "x:y*?")) {
            val f = ShareRules.folder(bad)
            assertFalse("$bad: $f", f.contains("..") || f.contains('/') || f.contains('\\') || f.startsWith(".") || f.any { it.isISOControl() || it in "<>:\"|?*" })
            assertTrue(f.isNotEmpty())
        }
        for (empty in listOf("", " ", "..", "/", "./.", "-")) assertEquals(empty, "Sonstiges", ShareRules.folder(empty))
        assertEquals(50, ShareRules.folder("ä".repeat(300)).length)
    }

    @Test fun neverWritesOverAFile() {
        val name = "2027-01-08 Lösung S. 42 Nr. 3.pdf"
        assertEquals(name, ShareRules.free(name, emptyList()))
        assertEquals("2027-01-08 Lösung S. 42 Nr. 3 (2).pdf", ShareRules.free(name, listOf(name.uppercase())))
        assertEquals("a (4).pdf", ShareRules.free("a.pdf", listOf("a.pdf", "a (2).pdf", "A (3).PDF", "a (5).pdf")))
    }

    @Test fun letsOnlyPagesOut() {
        assertNull(ShareRules.problem(listOf(pdf to 100)))
        assertNull(ShareRules.problem(List(30) { png to 1_000_000 }))
        assertNotNull(ShareRules.problem(emptyList()))
        assertNotNull(ShareRules.problem(listOf(png to 0)))
        assertNotNull(ShareRules.problem(listOf(png to 9, pdf to 9)))
        assertNotNull(ShareRules.problem(List(31) { png to 9 }))
        assertNotNull(ShareRules.problem(List(3) { png to 1_000_000_000 })) // more than an Int can count
        for (m in listOf("", "text/html", "image/svg+xml", "application/vnd.android.package-archive", "IMAGE/PNG")) assertNotNull(m, ShareRules.problem(listOf(m to 9)))
    }

    @Test fun letsTheDiaryOutAsText() {
        val text = ShareRules.TEXT
        assertNull(ShareRules.problem(listOf(text to 100)))
        assertNotNull(ShareRules.problem(listOf(text to 9, pdf to 9)))
        assertEquals("Tagebuch 2026-12-30.txt", ShareRules.name("Tagebuch 2026-12-30.txt", text))
        assertEquals("x.pdf.txt", ShareRules.name("../x.pdf", text))
        assertTrue(ShareRules.isReally(text, "Schön war’s.\n".toByteArray()))
        assertFalse(ShareRules.isReally(text, ByteArray(0)))
        assertFalse(ShareRules.isReally(text, byteArrayOf(65, 0, 66)))
        assertFalse(ShareRules.isReally(text, byteArrayOf(0xC3.toByte(), 0x28)))
    }

    @Test fun looksAtWhatIsInside() {
        val picture = byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0)
        assertTrue(ShareRules.isReally(png, picture))
        assertTrue(ShareRules.isReally(pdf, "%PDF-1.4\n".toByteArray()))
        assertFalse(ShareRules.isReally(pdf, picture))
        assertFalse(ShareRules.isReally(png, "<html></html>".toByteArray()))
        assertFalse(ShareRules.isReally(png, ByteArray(0)))
    }
}
