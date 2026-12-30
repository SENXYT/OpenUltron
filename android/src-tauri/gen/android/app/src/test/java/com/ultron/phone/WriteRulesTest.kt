package com.ultron.phone

import com.ultron.phone.WriteRules.Field
import com.ultron.phone.WriteRules.NONE
import com.ultron.phone.WriteRules.Now
import com.ultron.phone.WriteRules.SECRET
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WriteRulesTest {
    private fun pick(vararg f: Field, here: Boolean = false, asked: Boolean = false) = WriteRules.choose(f.toList(), here, asked)
    private val message = Field("Nachricht", "entry")
    private val search = Field("Suchen", "search_src_text")

    @Test fun takesTheBoxYouAreInOrTheOnlyOne() {
        assertEquals(1, pick(message, Field("Kommentar", "", focused = true)))
        assertEquals(0, pick(message))
        assertEquals(1, pick(search, message))
        assertEquals(NONE, pick(message, Field("Kommentar", "")))
        assertEquals(NONE, pick())
    }

    @Test fun neverUnaskedIntoSearchAddressOrRecipient() {
        for (f in listOf(search, Field("Suche oder Web-Adresse", "url_bar"), Field("", "location_bar_edit_text"), Field("An", "to"), Field("Empfänger", ""), Field("Betreff", "subject"), Field("", "url_bar"))) {
            assertEquals(f.label + f.code, NONE, pick(f))
            val inIt = Field(f.label, f.code, focused = true)
            assertEquals(NONE, pick(inIt)) // the app may have put the cursor there
            assertEquals(NONE, pick(inIt, here = true, asked = true))
            assertEquals(0, pick(inIt, here = true)) // "Schreib hier": you are in it
        }
        // A mail that was just opened: the cursor is in "An", the text belongs in the body.
        assertEquals(2, pick(Field("An", "to", focused = true), Field("Betreff", "subject"), Field("E-Mail schreiben", "body")))
        assertEquals(0, pick(Field("Nachricht an Tom", "message_to_send")))
    }

    @Test fun neverIntoPasswords() {
        assertEquals(SECRET, pick(Field("Passwort", "", focused = true, secret = true), here = true))
        assertEquals(SECRET, pick(message, Field("PIN", "", focused = true, secret = true), asked = true))
        assertEquals(NONE, pick(Field("E-Mail oder Nutzername", "login"), Field("Passwort", "", secret = true))) // a sign-in page
        assertEquals(NONE, pick(Field("Passwort", "", secret = true)))
        for (t in listOf(0x81, 0x91, 0xe1, 0x12)) assertTrue("$t", WriteRules.passwordType(t))
        for (t in listOf(0, 1, 2, 3, 0x21, 0x20001, 0x41, 0x14)) assertFalse("$t", WriteRules.passwordType(t))
    }

    @Test fun afterAskingOnlyTheBoxYouTap() {
        assertEquals(NONE, pick(message, asked = true))
        assertEquals(0, pick(Field("Nachricht", "entry", focused = true), asked = true))
    }

    private fun joined(old: String, caret: Int, text: String) = WriteRules.join(old, caret, text).all

    @Test fun keepsWhatIsThere() {
        assertEquals("Hallo", joined("", 0, "Hallo"))
        assertEquals("Hallo", joined("", -1, "Hallo"))
        assertEquals("Hi Mama. Bin da", joined("Hi Mama.", 8, "Bin da"))
        assertEquals("Hi Mama. Bin da", joined("Hi Mama.", 99, "Bin da"))
        assertEquals("Hi Mama. Bin da", joined("Hi Mama. ", 9, "Bin da"))
        assertEquals("Bin da Hi", joined("Hi", 0, "Bin da"))
        assertEquals("eins zwei drei", joined("eins drei", 5, "zwei"))
        assertEquals("eins zwei, drei", joined("eins, drei", 4, "zwei"))
        assertEquals("Plan\nListe\n- Milch", joined("Plan", 4, "Liste\n- Milch"))
        val j = WriteRules.join("eins drei", 5, "zwei")
        assertEquals("zwei ", j.add)
        assertEquals(9, j.at)
    }

    @Test fun looksWhetherItWentIn() {
        val want = WriteRules.join("Alt", 3, "Liste\n- Milch\n- Brot")
        assertEquals(Now.SAME, WriteRules.look("Alt", "Alt", want))
        assertEquals(Now.THERE, WriteRules.look("Alt", "Alt\nListe\n• Milch\n• Brot\n", want))
        assertEquals(Now.THERE, WriteRules.look("Alt", "Alt Liste - Milch - Brot".replace(" - ", "\n- "), want))
        assertEquals(Now.OTHER, WriteRules.look("Alt", "Liste\n- Milch\n- Brot", want)) // the old text is gone
        assertEquals(Now.OTHER, WriteRules.look("Alt", "Alt\nListe\n- Mil", want)) // cut off
    }

    @Test fun knowsWhenTheNoteIsThere() {
        val list = "Einkaufsliste\n- Milch\n- Brot"
        assertTrue(WriteRules.arrived(listOf("Titel" to false, "Einkaufsliste\n- Milch\n- Brot" to true), list, asks = false))
        assertTrue(WriteRules.arrived(listOf("Einkaufsliste" to false, "Milch" to false, "• Brot" to false), list, asks = false))
        assertFalse(WriteRules.arrived(listOf("Einkaufsliste" to false, "Milch" to false), list, asks = false))
        assertFalse(WriteRules.arrived(listOf("Einkaufsliste - Milch - Brot" to false, list to false), list, asks = true)) // last week's note in the list
        assertFalse(WriteRules.arrived(emptyList(), list, asks = false))
        assertFalse(WriteRules.arrived(listOf("" to true), list, asks = false))
    }

    @Test fun aShortTextInAnOldNoteIsNoProof() {
        assertFalse(WriteRules.arrived(listOf("Milch, Eier und Mehl vom Montag" to true), "Milch", asks = true))
        assertFalse(WriteRules.arrived(listOf("Milch, Eier und Mehl vom Montag" to true, "Milch" to false), "Milch", asks = false))
        assertTrue(WriteRules.arrived(listOf("Milch" to true), "Milch", asks = false))
    }

    @Test fun onlyTheChatWithThatName() {
        val window = WriteRules.Place(0, 0, 2800, 1752)
        val box = WriteRules.Place(1250, 1600, 2600, 1700)
        fun open(vararg seen: Pair<String, WriteRules.Place>) = WriteRules.inChat("Mama", seen.toList(), box, window)
        val title = WriteRules.Place(1300, 70, 1700, 130)
        assertTrue(open("Mama" to title))
        assertTrue(open("Mama ❤" to title))
        assertFalse(open("Chef" to title))
        assertFalse(open("Mamasita" to title))
        assertFalse(open("Chef" to title, "Mama" to WriteRules.Place(150, 200, 400, 250))) // beside it in the list of chats
        assertFalse(open("Chef" to title, "Sag Mama Bescheid" to WriteRules.Place(1300, 700, 1900, 760))) // in a message
    }

    @Test fun findsTheButtonForANewNote() {
        for (l in listOf("Neue Notiz", "Neue Notiz erstellen", "Notiz erstellen", "Create note", "New note")) assertTrue(l, WriteRules.newNote(l, ""))
        assertTrue(WriteRules.newNote("", "fab"))
        assertTrue(WriteRules.newNote("", "add_note_button"))
        for (l in listOf("Neuer Ordner", "Notizen", "Neue Notiz vom Montag", "Notiz löschen", "")) assertFalse(l, WriteRules.newNote(l, "note_item"))
        assertTrue(WriteRules.title("Titel", ""))
        assertTrue(WriteRules.title("", "title_edit_text"))
        assertFalse(WriteRules.title("Notiz", "body"))
    }

    @Test fun findsTheButtonForTheKeyboard() {
        for (l in listOf("Tastatur", "Tastatur einblenden", "Bildschirmtastatur", "Tastaturmodus", "Textmodus", "Zu Text wechseln", "Text", "Keyboard", "Text mode")) assertTrue(l, WriteRules.toKeys(l, ""))
        for (c in listOf("hw_toolbar_keyboard", "composer_btn_keyboard", "textMode")) assertTrue(c, WriteRules.toKeys("", c))
        for (l in listOf("Tastatur ausblenden", "Tastatureinstellungen", "Tastaturkurzbefehle", "In Text konvertieren", "Textgröße", "Text formatieren", "Stift", "Radierer", "Text vom Montag", "Kontext", ""))
            assertFalse(l, WriteRules.toKeys(l, "button"))
        assertFalse(WriteRules.toKeys("", "keyboard_hide"))
    }

    @Test fun knowsWhenTheKeyboardsTextIsThere() {
        assertTrue(WriteRules.typed("Alt\n• Milch\n• Brot", "- Milch\n- Brot"))
        assertTrue(WriteRules.typed("Hallo Welt", "Hallo Welt"))
        assertFalse(WriteRules.typed("Hallo", "Hallo Welt"))
        assertFalse(WriteRules.typed("", "Hallo"))
        assertFalse(WriteRules.typed("Hallo", " "))
    }

    @Test fun findsTheApp() {
        val apps = listOf("Google", "Docs", "Google Notizen", "Samsung Notes", "WhatsApp", "Microsoft Word", "Gmail")
        assertEquals("Docs", WriteRules.app("Google Docs", apps))
        assertEquals("WhatsApp", WriteRules.app("whatsapp", apps))
        assertEquals("Microsoft Word", WriteRules.app("Word", apps))
        assertEquals("Google Notizen", WriteRules.app("Google Keep", apps))
        assertEquals("Google Notizen", WriteRules.app("Keep", apps))
        assertNull(WriteRules.app("Telegram", apps))
    }

    @Test fun bankAndPasswordAppsStayShut() {
        for (a in listOf("Sparkasse", "PayPal", "Bitwarden", "Google Wallet")) assertTrue(a, PilotRules.blocked("com.some.app", a))
        for (a in listOf("Samsung Notes", "Docs", "Gmail", "WhatsApp")) assertFalse(a, PilotRules.blocked("com.some.app", a))
        assertFalse(PilotRules.blocked(WriteRules.NOTES))
    }
}
