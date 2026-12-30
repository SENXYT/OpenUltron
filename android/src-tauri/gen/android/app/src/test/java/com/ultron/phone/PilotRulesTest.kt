package com.ultron.phone

import com.ultron.phone.PilotRules.Step
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PilotRulesTest {
    @Test fun readsCommands() {
        assertEquals(Step("open", null, "Clock"), PilotRules.parse("open \"Clock\""))
        assertEquals(Step("click", 12), PilotRules.parse("`click #12`"))
        assertEquals(Step("type", 3, "say \"hi\" #9"), PilotRules.parse("type #3 \"say \\\"hi\\\" #9\""))
        assertEquals(Step("type", null, "x"), PilotRules.parse("type \"x\"")) // at the cursor
        assertEquals(Step("scroll", 4, "up"), PilotRules.parse("scroll up #4"))
        assertEquals(Step("scroll", null, "down"), PilotRules.parse("swipe up"))
        assertEquals(Step("scroll", 2, "up"), PilotRules.parse("swipe down #2"))
        assertEquals(Step("wait", null, "3000"), PilotRules.parse("wait 90000"))
        for (junk in listOf("I will click #3", "click", "press power", "type x", "")) assertNull(junk, PilotRules.parse(junk))
    }

    @Test fun asksBeforeRiskyTaps() {
        for (l in listOf("Send", "Buy now", "Delete chat", "Allow", "Pay ₹500", "भेजें")) assertTrue(l, PilotRules.risky(l, ""))
        for (l in listOf("Try 2 months for ₹0", "Start free trial", "Try it free", "Get Premium for $9.99")) assertTrue(l, PilotRules.risky(l, ""))
        for (l in listOf("Try again", "Get directions", "Start", "Subscriptions", "Headphones ₹1,299")) assertFalse(l, PilotRules.risky(l, ""))
        assertTrue(PilotRules.risky("", "")) // a button with no name at all
        assertTrue(PilotRules.risky("Enviar", "com.chat:id/send_button"))
        assertTrue(PilotRules.risky("", "com.chat:id/btnSend"))
        for (l in listOf("Search", "Alarm", "Settings", "Sender name", "Next")) assertFalse(l, PilotRules.risky(l, ""))
        for (l in listOf("Like asha's post", "Comment on Asha’s post", "Comment")) assertFalse(l, PilotRules.risky(l, ""))
        for (l in listOf("Post", "Post comment", "Delete Asha's post", "Share Asha's post")) assertTrue(l, PilotRules.risky(l, ""))
        assertTrue(PilotRules.risky("Comment", "", drafted = true)) // now it would publish
        assertTrue(PilotRules.enterIsSafe("Search settings", ""))
        assertFalse(PilotRules.enterIsSafe("Message", "com.chat:id/entry"))
    }

    @Test fun typedTextMayRunOverSeveralLines() {
        val got = PilotRules.commands("type #4 \"one\ntwo\"\npress enter").map { PilotRules.parse(it) }
        assertEquals(listOf(PilotRules.Step("type", 4, "one\ntwo"), PilotRules.Step("press", null, "enter")), got)
        assertEquals(listOf(null), PilotRules.commands("type #4 \"one\npress enter").map { PilotRules.parse(it) })
    }

    @Test fun tapsByNameNotByGuess() {
        val keys = listOf("clear", "delete", "3", "0", "", "Share", "Share")
        assertEquals(PilotRules.Step("click", null, "plus"), PilotRules.parse("click \"plus\""))
        assertEquals(2, PilotRules.pick(keys, null, "3").first)
        assertEquals(0, PilotRules.pick(keys, null, "Clear").first)
        assertEquals(null, PilotRules.pick(keys, 3, "").first) // "#3": the key 3, or the third one? Say its name
        assertEquals(4, PilotRules.pick(keys, 5, "").first) // no name: the number will do
        assertEquals(null, PilotRules.pick(keys, 2, "Like Sam's post").first) // not here: never tap something else
        assertEquals(null, PilotRules.pick(keys, null, "Share").first)
        assertEquals(6, PilotRules.pick(keys, 7, "Share").first)
    }

    @Test fun namedButtonsHaveNoNumberToGuess() {
        assertEquals("App: X\n#1 scroll area \"Feed\"\nbutton \"Like\"\n#3 button \"Share\"\n#4 button \"Share\"\n#5 button \"\"\n#6 field \"Comment\"\nswitch \"Wi-Fi\" on",
            PilotRules.listed("App: X\n#1 scroll area \"Feed\"\n#2 button \"Like\"\n#3 button \"Share\"\n#4 button \"Share\"\n#5 button \"\"\n#6 field \"Comment\"\n#7 switch \"Wi-Fi\" on"))
    }

    @Test fun carriesOnWhileTheButtonsStay() {
        assertTrue(PilotRules.sameControls(listOf("5", "plus", "4", "equals"), listOf("5", "plus", "4", "equals")))
        assertFalse(PilotRules.sameControls(listOf("Comment", "Share"), listOf("Add a comment", "Post", "Share")))
        assertFalse(PilotRules.sameControls(listOf("", ""), listOf("", ""))) // buttons without names prove nothing
    }

    @Test fun staysOutOfMoneyAndPasswordApps() {
        for (p in listOf("com.phonepe.app", "com.google.android.apps.nbu.paisa.user", "net.one97.paytm", "com.sbi.lotusintouch", "com.snapwork.hdfc",
            "com.google.android.apps.authenticator2", "com.x8bit.bitwarden", "com.google.android.permissioncontroller", "com.samsung.android.spay"))
            assertTrue(p, PilotRules.blocked(p))
        assertTrue(PilotRules.blocked("com.some.app", "My Bank"))
        for (p in listOf("com.android.settings", "com.google.android.deskclock", "com.whatsapp", "com.android.vending", "com.google.android.youtube"))
            assertFalse(p, PilotRules.blocked(p))
    }

    @Test fun hidesCodesAndCards() {
        assertEquals("Your code is [hidden]", PilotRules.redact("Your code is 482 913"))
        assertEquals("Visa [hidden]", PilotRules.redact("Visa 4111 1111 1111 1111"))
        assertEquals("Meeting at 10:30, room 204", PilotRules.redact("Meeting at 10:30, room 204"))
        assertFalse(PilotRules.typable("4111111111111111"))
        assertTrue(PilotRules.typable("I'll be there at 8"))
    }

    @Test fun asksEveryAiASecondTimeBeforeGivingUp() {
        val asked = mutableListOf<String>()
        fun run(answers: List<String?>): String? { asked.clear(); return PilotRules.quickest(mutableListOf("a", "b"), 5_000, { asked += "pause" }) { r -> asked += r; answers[asked.count { it != "pause" } - 1] } }
        assertEquals("ok", run(listOf("ok")))
        assertEquals(listOf("a"), asked)
        assertEquals("ok", run(listOf(null, null, "ok")))
        assertEquals(listOf("a", "b", "pause", "a"), asked)
        assertEquals(null, run(listOf(null, null, null, null)))
        assertEquals(5, asked.size)
        assertEquals(null, PilotRules.quickest(mutableListOf<String>(), 5_000, { error("no pause") }) { "x" })
    }

    @Test fun aStuckAiCostsTimeOnlyOnce() {
        val ways = mutableListOf("stuck", "quick")
        val step = { val t = System.nanoTime(); val said = PilotRules.quickest(ways, 300, { error("no pause") }) { r -> if (r == "stuck") Thread.sleep(3_000); r }; said to (System.nanoTime() - t) / 1_000_000 }
        val (first, waited) = step()
        assertEquals("quick", first)
        assertTrue("$waited ms", waited in 250..1_500)
        assertEquals(listOf("quick", "stuck"), ways)
        val (second, after) = step()
        assertEquals("quick", second)
        assertTrue("$after ms", after < 250)
    }

    @Test fun aPlainFirstAppNeedsNoAi() {
        val apps = listOf("Instagram", "YouTube", "YouTube Music", "Camera", "Settings")
        fun app(said: String) = PilotRules.firstApp(said, apps)
        for (said in listOf("Open Instagram and open reels", "open instagram", "Please open Instagram, then go to reels", "launch Instagram app and like a post", "Instagram kholo aur reels dikhao", "Instagram खोलो")) assertEquals(said, "Instagram", app(said))
        assertEquals("YouTube Music", app("open YouTube Music and play a song"))
        for (said in listOf("open camera settings", "open the door", "like the post in Instagram", "open Instagrammer", "scroll down", "")) assertNull(said, app(said))
    }

    @Test fun aSlowAiStillCounts() {
        assertEquals("slow", PilotRules.quickest(mutableListOf("slow", "broken"), 50, { error("no pause") }) { r -> if (r == "broken") error("away") else { Thread.sleep(300); r } })
    }

    @Test fun saysWhyNoAiAnswered() {
        assertTrue("Limit" in PilotRules.silent(429))
        assertTrue("Schlüssel" in PilotRules.silent(401))
        assertTrue("(Fehler 503). Versuch es" in PilotRules.silent(503)) // the code, so a report says why (issue #312)
        assertFalse("Fehler" in PilotRules.silent(0))
    }

    @Test fun aResultMustBeOnTheScreen() {
        val wrong = "App: Calculator\ntext \"55\"\nbutton \"9\"\nbutton \"4\""
        assertEquals("9", PilotRules.unproved("5 + 4 = 9", wrong))
        assertEquals("9", PilotRules.unproved("5 plus 4 is 9.", wrong))
        assertEquals(null, PilotRules.unproved("5 + 4 = 9", wrong.replace("55", "9")))
        assertEquals(null, PilotRules.unproved("12 times 30 equals 1,360.", "text \"= 1360\""))
        assertEquals(null, PilotRules.unproved("Liked 2 posts.", "text \"Photogram\""))
        assertEquals(null, PilotRules.unproved("Settings is open.", wrong))
        // Xiaomi's calculator: the result can be tapped, so it is listed as a button. The key 9 still proves nothing.
        assertEquals(null, PilotRules.unproved("5 + 4 = 9", "button \"= 9\"\nbutton \"9\""))
        // "#9" is a place in our list: it proves nothing.
        assertEquals("9", PilotRules.unproved("5 + 4 = 9", "#9 button \"Clear\"\ntext \"55\""))
        assertEquals(null, PilotRules.unproved("5 + 4 = 9", "#3 button \"= 9\""))
        assertEquals("9", PilotRules.unproved("5 + 4 = 9", "#3 button \"9\"\nbutton \"= 55\""))
    }

    private val allGood = listOf(
        "Suchen", "Öffnen", "Weiter", "Zurück", "Mehr", "Mehr anzeigen", "Abspielen", "Pause", "Gesendet", "Gesendete Objekte", "Startseite", "Einstellungen", "Speichern", "Abbrechen",
        "Bearbeiten", "Posteingang", "Entwürfe", "Absender", "Abos", "Mediathek", "Kommentare", "Kommentar", "12 Antworten", "99+ Antworten", "3 Tsd. Antworten", "Antworten anzeigen", "Anrufe", "Kontakte", "Warenkorb",
        "Weiter einkaufen", "Einkaufsliste", "Kaufland", "Restaurant, 2 km entfernt", "Entfernung", "Installierte Apps", "Nachrichten", "Besuchen", "Reisende", "Passende Produkte", "Tausende Ideen", "Teile und Zubehör",
        "Vollbild verlassen", "Kopfhörer 1.299 €", "Kopfhörer, 49,99 €, kostenloser Versand", "Gefällt mir: Beitrag von Asha", "Ashas Beitrag gefällt mir", "Gefällt mir: Post von Asha", "Ashas Post", "Anmelden", "Hinzufügen",
        "Dunkelmodus", "WLAN", "Bluetooth", "Hörbücher", "Wetter", "Vorteile", "Postleitzahl",
        // the clock and the calculator
        "Start", "Stopp", "Runde", "Fortsetzen", "Wecker hinzufügen", "Schlummern", "Timer", "Weltuhr", "Plus", "Minus", "Mal", "Geteilt durch", "Ist gleich", "Komma", "Prozent", "Klammern", "7",
    )

    @Test fun asksBeforeRiskyGermanTaps() {
        val risky = listOf(
            "Löschen", "Gelöscht", "Endgültig löschen", "Alle löschen", "Chat löschen", "Kontolöschung", "Entfernen", "Papierkorb leeren", "In den Papierkorb", "Verwerfen", "Formatieren", "Zurücksetzen", "Auf Werkseinstellungen zurücksetzen",
            "Senden", "Absenden", "Nachricht senden", "Jetzt senden", "Abschicken", "Trotzdem senden", "Posten", "Teilen", "Veröffentlichen", "Antworten", "Allen antworten", "Weiterleiten", "Hochladen", "Einreichen", "Bewertung abgeben",
            "In den Warenkorb", "In den Einkaufswagen", "Zum Warenkorb hinzufügen", "Zur Kasse", "Jetzt kaufen", "Sofort-Kaufen", "Kauf abschließen", "Zahlungspflichtig bestellen", "Kostenpflichtig bestellen", "Kostenpflichtiges Abo", "Bezahlen", "Jetzt bezahlen", "Zur Zahlung",
            "Bestellung aufgeben", "Buchen", "Jetzt buchen", "Überweisen", "Überweisung ausführen", "Spenden", "Aufladen", "Abonnieren", "Abo", "Abo abschließen", "Mitglied werden", "Kündigen", "Verkaufen", "Bieten",
            "Bestätigen", "Zustimmen", "Ich stimme zu", "Ich stimme den Bedingungen zu", "Alle akzeptieren", "Annehmen", "Erlauben", "Zulassen", "Genehmigen", "Freigeben",
            "Anrufen", "Videoanruf", "Asha anrufen", "Zurückrufen", "Blockieren", "Melden", "Abmelden", "Deinstallieren", "Installieren", "Aktualisieren", "Alle aktualisieren", "Deaktivieren", "Ausschalten", "Neu starten", "Neustart", "Beenden erzwingen",
            "Gruppe verlassen", "Beitrag von Asha löschen", "Ashas Beitrag teilen", "Post von Asha löschen", "Als Post", "NEUES Post",
            "Be\u00ADzah\u00ADlen", "In\u00A0den Warenkorb", "Lo\u0308schen", "Loeschen",
        )
        for (l in risky) { assertTrue(l, PilotRules.risky(l, "")); assertTrue(l.uppercase(), PilotRules.risky(l.uppercase(), "")); assertTrue(l.lowercase(), PilotRules.risky(l.lowercase(), "")) }
        for (l in allGood) assertFalse(l, PilotRules.risky(l, ""))
        assertTrue(PilotRules.risky("", "com.chat:id/btn_senden"))
        assertTrue(PilotRules.risky("OK", "com.chat:id/dialog_loeschen"))
        for (l in listOf("Kommentar", "Kommentieren", "KOMMENTIEREN")) { assertFalse(l, PilotRules.risky(l, "")); assertTrue(l, PilotRules.risky(l, "", drafted = true)) }
        assertFalse(PilotRules.risky("Kommentare", "", drafted = true)) // only opens them
    }

    @Test fun asksBeforeGermanTrials() {
        for (l in listOf("Kostenlos testen", "1 Monat kostenlos testen", "3 Tage kostenlos", "Gratis testen", "Probeabo starten", "Testversion starten", "Premium holen", "Hol dir Premium", "Für 0 € starten", "2 Monate für 0,00 € testen", "9,99 €/Monat", "4,99 € pro Monat", "12 € monatlich", "KOSTENLOS TESTEN"))
            assertTrue(l, PilotRules.risky(l, ""))
        for (l in listOf("Testergebnisse", "Starten", "Holz, 12,99 €", "Kostenloser Versand", "Testbericht", "Erneut versuchen")) assertFalse(l, PilotRules.risky(l, ""))
    }

    @Test fun aCalculatorAndAStopwatchDontAsk() {
        val calculator = "com.sec.android.app.popupcalculator"
        assertFalse(PilotRules.risky("Löschen", "calc_keypad_btn_clear", app = calculator))
        assertFalse(PilotRules.risky("Rücktaste", "calc_handle_btn_delete", app = calculator))
        assertFalse(PilotRules.risky("Zurücksetzen", "stopwatch_reset", app = "com.sec.android.app.clockpackage"))
        assertTrue(PilotRules.risky("Verlauf löschen", "", app = calculator))
        assertTrue(PilotRules.risky("Löschen", "", app = "com.sec.android.app.clockpackage")) // an alarm would be gone
        assertTrue(PilotRules.risky("Löschen", "", app = "com.example.calculator"))
        assertTrue(PilotRules.risky("Zurücksetzen", "", app = "com.android.settings"))
    }

    @Test fun enterOnlySearchesInGerman() {
        for (l in listOf("Suchen", "Suche", "In YouTube suchen", "Suchbegriff eingeben", "Suche oder Webadresse eingeben", "Nachrichten durchsuchen", "Ort finden", "Filtern", "Adresse eingeben", "Internetadresse", "URL", "SUCHEN")) assertTrue(l, PilotRules.enterIsSafe(l, ""))
        for (l in listOf("Nachricht", "Nachricht schreiben", "Kommentar hinzufügen", "Antwort an Asha", "Besuch planen", "Versuch", "E-Mail-Adresse", "Lieferadresse", "Betreff", "", "Was gibt es Neues?")) assertFalse(l, PilotRules.enterIsSafe(l, ""))
    }

    @Test fun staysOutOfGermanMoneyAndPasswordApps() {
        for (p in listOf("com.starfinanz.smob.android.sfinanzstatus", "com.starfinanz.mobile.android.pushtan", "de.fiduciagad.banking.vr", "de.fiduciagad.securego.vr", "de.ing.diba.mbbr2", "com.dkbcodefactory.banking", "de.number26.android",
            "de.comdirect.app", "com.db.pwcc.dbmobile", "com.bunq.android", "com.myklarnamobile", "de.traderepublic.app", "de.scalable.capital", "com.bitpanda.bitpanda", "com.samsung.android.spay", "com.samsung.android.samsungpass",
            "com.google.android.apps.walletnfcrel", "com.azure.authenticator", "com.kunzisoft.keepass.free", "io.enpass.app", "com.nordpass.android.app.password.manager", "proton.android.pass", "com.governikus.ausweisapp2", "de.elster.elstersecure.app",
            "com.samsung.android.packageinstaller", "com.google.android.packageinstaller", "com.samsung.android.permissioncontroller", "com.google.android.permissioncontroller", "com.samsung.knox.securefolder"))
            assertTrue(p, PilotRules.blocked(p))
        for (n in listOf("Sparkasse", "S-pushTAN", "S-Push", "photoTAN", "VR SecureGo plus", "ING", "DKB", "N26", "C24 Bank", "comdirect", "Consorsbank", "Commerzbank", "Deutsche Bank", "Postbank", "HypoVereinsbank", "TARGOBANK", "Santander", "Klarna",
            "Trade Republic", "Scalable", "Wero", "girocard", "Samsung Wallet", "Samsung Pass", "Google Wallet", "Bitwarden", "KeePassDX", "Enpass", "NordPass", "LastPass", "Proton Pass", "MeinELSTER+", "AusweisApp", "Passwörter", "PASSWÖRTER", "Sicherer Ordner"))
            assertTrue(n, PilotRules.blocked("com.some.app", n))
        for (p in listOf("com.shopping.app", "com.training.fitness", "de.check24.check24", "com.sec.android.app.popupcalculator", "com.sec.android.app.clockpackage", "com.sec.android.app.sbrowser", "com.sec.android.gallery3d", "com.samsung.android.app.notes", "com.samsung.android.messaging", "com.sec.android.app.launcher", "org.wikipedia", "de.zalando.mobile"))
            assertFalse(p, PilotRules.blocked(p))
        for (n in listOf("Shopping", "Training", "CHECK24", "Rechner", "Uhr", "Einstellungen", "Kleinanzeigen", "Tanken", "Tante-Emma-Laden", "Telegram", "Otto", "Weronika", "Zeitung")) assertFalse(n, PilotRules.blocked("com.some.app", n))
    }

    @Test fun hidesGermanCodes() {
        assertEquals("Dein Bestätigungscode ist [hidden]", PilotRules.redact("Dein Bestätigungscode ist 482 913"))
        assertEquals("Ihre TAN: [hidden]", PilotRules.redact("Ihre TAN: 482913"))
        assertEquals("GEHEIMZAHL [hidden]", PilotRules.redact("GEHEIMZAHL 4829"))
        for (t in listOf("Postleitzahl 10115", "PLZ 80331 München", "Reisepass 2 Fotos, 350 Euro", "Pinnwand 1200 Fans", "Mountainbike 2999 Euro", "Treffen um 10:30, Raum 204")) assertEquals(t, PilotRules.redact(t))
        for (l in listOf("Passwort", "PASSWORT", "Kennwort", "Code", "Bestätigungscode", "BESTÄTIGUNGSCODE", "Sicherheitscode", "Geheimzahl", "PIN", "TAN", "TAN eingeben", "smsTAN", "Einmalpasswort", "Prüfziffer", "Kartenprüfnummer", "CVC")) assertTrue(l, PilotRules.secretField(l, ""))
        assertTrue(PilotRules.secretField("", "com.app:id/et_tan"))
        for (l in listOf("Postleitzahl", "PLZ", "Passport", "Passend", "Name", "Straße", "Gutscheinwert", "tan", "Hotspot", "Spinne", "Kundennummer")) assertFalse(l, PilotRules.secretField(l, ""))
    }

    @Test fun aGermanResultMustBeOnTheScreen() {
        val wrong = "App: Rechner\ntext \"55\"\nbutton \"9\""
        for (s in listOf("5 plus 4 ist 9.", "5 plus 4 sind 9", "Das ergibt 9.", "5 + 4 ist gleich 9", "Die Summe beträgt 9.", "DIE SUMME BETRÄGT 9")) { assertEquals(s, "9", PilotRules.unproved(s, wrong)); assertEquals(s, null, PilotRules.unproved(s, wrong.replace("55", "9"))) }
        fun same(said: String, shown: String) = PilotRules.unproved("Das Ergebnis ist $said.", "text \"= $shown\"") == null
        for ((a, b) in listOf("1.234,5" to "1,234.5", "1.234,5" to "1234.5", "7,5" to "7.5", "7,50" to "7,5", "1.360" to "1360", "1360" to "1.360", "1.234.567" to "1234567", "1.234.567,89" to "1,234,567.89", "-5" to "−5", "1.234" to "1’234", "0,125" to "0.125", "1.000.000" to "1\u202F000\u202F000", "22.12.2026" to "22.12.2026"))
            assertTrue("$a = $b", same(a, b) && same(b, a))
        for ((a, b) in listOf("7,5" to "75", "1.234,5" to "12345", "9" to "19", "5" to "-5", "0,5" to "5", "12,34" to "1234")) assertFalse("$a != $b", same(a, b))
        assertEquals("1.234,5", PilotRules.unproved("Das ergibt 1.234,5.", wrong)) // as it was said
        assertEquals(null, PilotRules.unproved("Die Einstellungen sind offen.", wrong))
    }

    @Test fun aPlainGermanFirstAppNeedsNoAi() {
        val apps = listOf("Instagram", "YouTube", "YouTube Music", "Kamera", "Einstellungen", "Uhr", "WhatsApp", "Rechner", "Samsung Notes", "Die Bahn")
        fun app(said: String) = PilotRules.firstApp(said, apps)
        for (said in listOf("Öffne YouTube und such nach Katzen", "öffne bitte YouTube", "ÖFFNE YOUTUBE", "Kannst du mal YouTube öffnen und nach Katzen suchen?", "Ultron, öffne die YouTube-App, dann such Katzen", "Bitte öffne mal YouTube und dann such was", "Geh auf YouTube und such Katzen", "YouTube öffnen", "Starte YouTube, danach such Katzen"))
            assertEquals(said, "YouTube", app(said))
        for (said in listOf("Starte die Uhr und stell einen Wecker", "Öffne die Uhr", "Mach die Uhr auf und stell einen Timer")) assertEquals(said, "Uhr", app(said))
        for (said in listOf("Mach bitte WhatsApp auf", "Mach mal WhatsApp auf und schreib Asha", "Könntest du bitte WhatsApp öffnen")) assertEquals(said, "WhatsApp", app(said))
        assertEquals("YouTube Music", app("Öffne YouTube Music und spiel was"))
        assertEquals("Einstellungen", app("Geh in die Einstellungen und schalte den Dunkelmodus ein"))
        assertEquals("Einstellungen", app("Öffne meine Einstellungen"))
        assertEquals("Samsung Notes", app("Öffne die Notizen und schreib Milch auf"))
        assertEquals("Rechner", app("Öffne den Taschenrechner und rechne 5 plus 4"))
        assertEquals("Die Bahn", app("Öffne Die Bahn und such einen Zug"))
        for (said in listOf("Öffne die Tür", "Öffne die Kameraeinstellungen", "Öffne Kamera-Einstellungen", "Öffne Instagrammer", "Like den Post in Instagram", "Mach WhatsApp leiser", "Mach ein Foto mit der Kamera", "Was ist YouTube?", "Such in YouTube nach Katzen", "YouTube"))
            assertNull(said, app(said))
    }

    @Test fun findsAnAppByItsGermanName() {
        val apps = listOf("Kamera", "Uhr", "Rechner", "Galerie", "Samsung Notes", "Einstellungen", "Kalender", "Google Maps", "Google Play Store", "Türkisch lernen", "Übersetzer", "Deutsche Post")
        fun named(name: String) = PilotRules.appNamed(name, apps)
        for ((said, app) in listOf("Kamera" to "Kamera", "die Kamera" to "Kamera", "den Rechner" to "Rechner", "Taschenrechner" to "Rechner", "Notizen" to "Samsung Notes", "meine Notizen" to "Samsung Notes", "die Galerie" to "Galerie", "Clock" to "Uhr",
            "uhr app" to "Uhr", "ÜBERSETZER" to "Übersetzer", "Samsung" to "Samsung Notes", "den Kalender" to "Kalender")) assertEquals(said, app, named(said))
        for (said in listOf("Google", "Tür", "die Tür", "Post", "", "a", "Maps", "Kameras")) assertNull(said, named(said)) // two fit, or none does
    }

    @Test fun whoHitTheLimitRestsForTheFlight() {
        class Way(val name: String) { val tally = PilotRules.Tally() }
        val given = listOf(Way("a"), null, Way("b"), Way("c")) // null: not allowed to fly
        val routes = given.filterNotNull().toMutableList()
        val asked = java.util.Collections.synchronizedList(ArrayList<String>())
        fun step(ask: (Way) -> String?) = PilotRules.quickest(routes, 5_000, {}, { it.tally.full }) { w -> asked += w.name; w.tally.sent(); ask(w) }
        fun answer(w: Way) = when (w.name) { "a" -> { w.tally.answered(429, "37", "x".repeat(5_000)); null } "b" -> { w.tally.answered(503); null } else -> { w.tally.answered(200); "ok" } }
        assertEquals("ok", step(::answer))
        assertEquals(listOf("a", "b", "c"), asked)
        assertEquals("ok", step(::answer))
        assertEquals("c", asked.last())
        assertEquals("c", routes[0].name) // the list was sorted anew, the counts below were not
        val used = PilotRules.counts(given.map { it?.tally })
        assertEquals(listOf(1, 0, 1, 2), used.map { it.asked })
        assertEquals(listOf(429, 0, 503, 200), used.map { it.status })
        assertEquals("37", used[0].retry)
        assertEquals(4_000, used[0].body.length)
        assertEquals("", used[2].body)

        asked.clear()
        assertNull(step { w -> if (w.name == "c") w.tally.answered(402); null })
        assertFalse("a" in asked)
        assertEquals(1, asked.count { it == "c" }) // not even in the second round
        for (w in routes) w.tally.answered(429)
        asked.clear()
        assertEquals("ok", step { w -> w.tally.answered(200); "ok" }) // nobody else is left: ask after all
        assertFalse(routes[0].tally.full)
    }

    @Test fun countsFromSeveralThreads() {
        val t = PilotRules.Tally()
        (1..8).map { kotlin.concurrent.thread { repeat(500) { t.sent(); t.answered(200) } } }.forEach { it.join() }
        assertEquals(4_000, t.count().asked)
    }

    @Test fun keepsTheKeyOutOfARefusal() {
        assertEquals("no more for ", PilotRules.start("no more for sk-123".reader(), "sk-123"))
        assertEquals("", PilotRules.start(null, "k"))
        assertEquals(PilotRules.MOST, PilotRules.start("y".repeat(9_000).reader(), "").length)
    }

    @Test fun saysAStepInGerman() {
        assertEquals("„Uhr“ öffnen", PilotRules.say(Step("open", null, "Uhr")))
        assertEquals("Nummer 5 antippen", PilotRules.say(Step("click", 5)))
        assertEquals("Zurück", PilotRules.say(Step("press", null, "back")))
        assertEquals("Nach unten scrollen", PilotRules.say(Step("scroll", null, "down")))
    }

    @Test fun tellsTheAiAboutTheGermanTablet() = assertTrue("The tablet is set to German" in PilotRules.PROMPT && "always in German" in PilotRules.PROMPT)

    @Test fun okInADangerousDialogAsks() {
        val dialog = "Foto löschen?\n#1 button \"Abbrechen\"\n#2 button \"OK\""
        for (yes in listOf("OK", "Ok", "Ja", "Weiter", "Ja, fortfahren", "Yes")) assertTrue(yes, PilotRules.agreesToRisk(yes, dialog))
        assertFalse(PilotRules.agreesToRisk("Abbrechen", dialog))
        assertFalse(PilotRules.agreesToRisk("OK", "Wecker um 7:00 Uhr\n#1 button \"OK\""))
    }

    @Test fun aBankInTheBrowserIsABank() {
        for (id in listOf("url_bar", "location_bar_edit_text", "mozac_browser_toolbar_url_view")) assertTrue(id, PilotRules.addressBar(id))
        assertFalse(PilotRules.addressBar("search_box"))
        for (page in listOf("sparkasse.de", "www.ing.de/kunde", "paypal.com", "https://n26.com")) assertTrue(page, PilotRules.blocked(page))
        for (page in listOf("wikipedia.org", "youtube.com", "chefkoch.de/rezepte")) assertFalse(page, PilotRules.blocked(page))
    }
}
