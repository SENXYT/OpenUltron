# Mein Ultron auf dem Tablet

Kurze Anleitung für das Samsung Galaxy Tab S10 Plus. Ein PC ist nicht nötig.

## Installieren und aktualisieren

1. Öffne am Tablet **[Mein Ultron herunterladen](https://github.com/SENXYT/OpenUltron/releases/latest/download/mein-ultron-arm64.apk)**.
2. Tippe auf die geladene Datei und erlaube deinem Browser einmal, Apps zu installieren.
3. Blockiert Samsung das? Schalte kurz **Einstellungen > Sicherheit und Datenschutz > Automatische Sperre** aus und danach wieder ein.

Ein Update installierst du genauso über die alte App. Einstellungen, Chats und Schlüssel bleiben.
Die App heißt **Mein Ultron** und läuft neben dem Original.

## KI einrichten

**Einstellungen > KI und Schlüssel.** Trag möglichst mehrere kostenlose Schlüssel ein.

| KI | Kosten | Gut zu wissen |
|---|---|---|
| Google | kostenlos | gut mit Fotos; im Gratis-Tarif darf Google Eingaben zur Verbesserung nutzen |
| NVIDIA | kostenlos | fragt vielleicht nach der Handynummer |
| OpenRouter | kostenlos | wenige Anfragen am Tag |
| Groq | kostenlos | sehr schnell, kann Pilot nicht steuern |
| Gemma | kostenlos | läuft auf dem Tablet, 2,5 GB, ohne Internet |
| Claude, OpenAI | kostet Geld | nur, wenn du sie selbst einschaltest |

- Ultron fragt von oben nach unten. Mit den Pfeilen änderst du die Reihenfolge.
- Ist ein Gratis-Limit erreicht, antwortet die nächste KI. Später geht es von selbst zurück.
- Oben im Bild steht, welche KI antwortet und wie viele Anfragen du heute gemacht hast. Gezählt wird nur, was diese App schickt.

### Schnell oder gründlich

- Kurze Fragen beantwortet eine schnelle KI. Bei schweren Fragen („Erklär mir …“, „Vergleiche …“) nimmt Ultron die klügste und denkt länger nach.
  Umstellen: **Einstellungen > Gespräch > Nachdenken**.
- Schweigt eine KI zu lange, fragt Ultron zusätzlich die nächste. Die erste Antwort zählt, der Zähler zählt beide.
- Online-KIs dürfen selbst im Internet nachsehen und Harmloses tun: Timer, Wecker, Erinnerung, App öffnen, Musik, Lautstärke, Licht, sich etwas merken.
  Haben sie gerade etwas aus dem Internet gelesen, tun sie in derselben Antwort nichts mehr auf dem Tablet.
- **Am schnellsten** ist Groq. Schieb es nach oben, wenn dir Tempo am wichtigsten ist.
- **Einstellungen > Info und Hilfe > Tempo** zeigt, wie lange die letzten Antworten gedauert haben.

### Bildschirm lesen

„Was siehst du auf meinem Bildschirm?“ oder „Fass diese Seite zusammen“: Nur dann liest Ultron den Text der App, die vorne ist, und schickt ihn an die KI.
Dafür muss **Pilot** in Android erlaubt sein. Bank- und Passwort-Apps, Passwortfelder und ein gesperrtes Tablet liest er nie. Bilder sieht er so nicht.

## Schreiben auf Ansage

- „Schreib in Notes eine Einkaufsliste mit Milch, Eiern und Brot“ legt eine neue Notiz in Samsung Notes an.
- „Schreib hier: Ich komme später“ schreibt in das Feld, in dem du gerade bist. „Schreib in WhatsApp: …“ öffnet die App. Gibt es dort mehrere Felder, tippst du kurz in das richtige.
- „Schreib in Notes einen kurzen Text über Katzen“: Den Text denkt sich die KI aus. Deine eigenen Worte gehen an keine KI,
  außer bei einer Liste ohne Pausen, damit sie richtig getrennt wird.
- Für Samsung Notes reicht die App. Ist **Pilot** in Android erlaubt, schaut Ultron zusätzlich nach, ob der Text angekommen ist. Für andere Apps braucht er Pilot.
- Gesendet wird nie etwas. In Bank-Apps und Passwortfelder schreibt er nicht. Klappt es nicht, sagt er es und zeigt den Text zum Kopieren.
- Seltene Apps erkennt er nur so: „Schreib in der App Obsidian …“ oder mit einer Pause nach dem Namen.
- Es entsteht immer eine neue Notiz. Eine vorhandene Liste ergänzen kann er noch nicht.

## Meine Handschrift

1. **Einstellungen > Meine Handschrift**, oder sag „Öffne meine Handschrift“.
2. Schreib jedes Zeichen 3- bis 5-mal mit dem S Pen. Du kannst jederzeit aufhören und später weitermachen. Einzelne Zeichen kannst du neu schreiben.
3. Tippe deinen Text ein, oder sag „Schreib in meiner Handschrift: Liebe Oma …“. Wähle Papier, Farbe und Dicke, dann speichern oder teilen.

- Bilder landen in **Bilder/Mein Ultron**, PDFs in **Downloads/Mein Ultron**.
- Die Schriftproben bleiben auf dem Tablet, der Löschknopf entfernt alle. Beim Deinstallieren der App sind sie auch weg.
- Fehlt ein Zeichen, sagt Ultron es und du kannst es gleich nachschreiben.
- **Schreibschrift** ist nur ein Versuch: Manche Buchstaben verbindet er nicht.
- Unterschriften sind nicht vorgesehen.

## Stimme

- „Sprich leiser“, „Sprich tiefer“, „Sprich langsamer“, „Sprich normal“. Oder die Regler unter **Einstellungen > Stimme und Sprache**.
- „Leiser“ allein ändert die Lautstärke des Tablets, wie bisher.
- „Ich brauche dich nicht mehr“ beendet das Gespräch. „Schalte dich aus“ schaltet ihn ganz aus.

## Privates bleibt auf dem Tablet

- Fängt dein Satz mit „Privat“ oder „Tagebuch“ an, antwortet nur Gemma. Mit dem Schloss über dem Chat gilt das für den ganzen Chat.
- Fragen zu Gemerktem beantwortet ebenfalls nur Gemma, außer du erlaubst es den Online-KIs in **KI und Schlüssel**.
- Ohne Gemma sagt Ultron das und schickt nichts ins Internet.
- **Ausnahme Sprechen:** Aus deiner Stimme macht die Spracherkennung von Android Text. Je nach Einstellung nutzt sie dafür Google-Server.
  Willst du das nicht, schalte unter **Stimme und Sprache** „Nur auf dem Tablet zuhören“ ein oder tippe Privates ein. Vorgelesen wird Privates nur mit einer Stimme, die auf dem Tablet liegt.

## Wie gut ist Gemma?

Getestet mit 16 deutschen Fragen (Gemma 4 E2B, auf einem Server, nicht auf dem Tablet):

- **Gut:** Deutsch, einfache Erklärungen, Rechnen (17 mal 24), Übersetzen, kurze Nachrichten, Zuhören.
- **Schlecht:** Wissen. Beispiel: Als Sieger der Fußball-WM 2014 nannte es Brasilien, richtig ist Deutschland. Auch beim weichen Ei war die Kochzeit zu lang.
- **Tempo:** Der Server schaffte etwa 25 Wortstücke in der Sekunde. Am Tablet kann es anders sein.

Also: Gemma für Privates und ohne Internet, eine Online-KI für alles, was stimmen muss.

## Sofortbefehle

Sie gehen ohne KI, die meisten auch ohne Internet:

„Stell einen Timer auf 10 Minuten“, „Wecker um halb acht“, „Erinnere mich um 17 Uhr daran, Mama anzurufen“,
„Öffne YouTube“, „Lauter“, „Lautstärke 40“, „Pause“, „Taschenlampe an“, „Wie voll ist mein Akku?“,
„Merk dir, dass ich auf Ebene 3 parke“, „Vergiss, wo ich parke“, „Lies meine Benachrichtigungen vor“.

Erinnerungen gehen bis 24 Stunden im Voraus, denn sie stehen in deiner Uhr-App.

## Hintergrund: „Ultron“ in jeder App

1. Öffne **Einstellungen > Hintergrund** und schalte **Ultron läuft** ein. Android fragt nach Mikrofon und Benachrichtigungen.
2. Erlaube **Über anderen Apps einblenden**. Das braucht die Kugel, und Ultron braucht es, um aus einer anderen App heraus etwas zu öffnen.
3. Sag „Ultron“, warte auf die leuchtende Kugel und stell deine Frage. Oder tippe auf die Kugel.

- Nach der Antwort hört Ultron noch kurz zu. Sagst du nichts, wartet er wieder auf seinen Namen. Nach sechs Fragen auch.
- **Ausschalten:** Schalter in der App, **Stopp** in der Benachrichtigung oder lange auf die Kugel drücken.
- **Ton:** Bis zum Wort „Ultron“ hört nur das Tablet selbst zu. Nichts davon wird gespeichert oder gesendet. Danach schreibt die
  Spracherkennung von Android deine Frage auf, und die kann Google-Server nutzen.
- **Gesperrtes Tablet:** Nur Timer, Wecker, Musik, Licht und einfache Fragen. Alles Persönliche erst nach dem Entsperren.
  Einen Wecker, den du bei gesperrtem Tablet stellst, prüfe bitte in der Uhr-App.
- **Fehler gehören dazu:** Im Labor überhörte er etwa jeden vierten Ruf und wachte bei durchgehendem Gerede ein- bis zweimal in der Stunde falsch auf.
- **Nach einem Neustart** des Tablets öffne die App einmal, dann läuft er wieder. Android erlaubt es nicht anders.

**Akku.** Damit Samsung Ultron nicht beendet: **Einstellungen > Apps > Mein Ultron > Akku > Nicht eingeschränkt**. So misst du den Verbrauch:
Lade auf 100 %, schalte Ultron ein und lass das Tablet zwei Stunden mit ausgeschaltetem Bildschirm liegen. Notiere den Akkustand.
Mach am nächsten Tag dasselbe mit ausgeschaltetem Ultron. Der Unterschied ist sein Verbrauch.
**Bildschirm anlassen** braucht mit Abstand am meisten.

## Pilot

1. Tippe auf das Fadenkreuz und dann auf **Android-Einstellungen öffnen**.
2. Wähle **Installierte Apps > Ultron Pilot** und schalte ihn ein.
3. Sagt Android „Eingeschränkte Einstellung“? Öffne **Einstellungen > Apps > Mein Ultron**, tippe oben auf die drei Punkte
   (oder unten auf der Seite) auf **Eingeschränkte Einstellungen zulassen** und versuch es noch einmal.

- Pilot fragt vor dem Senden, Kaufen, Löschen und Installieren. **STOPP** oder zweimal „Leiser“ hält ihn an.
- Er tippt nie in Passwortfelder und bleibt aus Banking-, Bezahl- und Passwort-Apps draußen. Sperrst du das Tablet, hört er auf.
- Steuern dürfen ihn nur Google, NVIDIA und OpenRouter mit geprüften Modellen. Andere müssen erst einen Test bestehen: **Einstellungen > Pilot**.
- Nach 5 Minuten ohne Aufgabe schaltet er sich ab. Unter **Einstellungen > Hintergrund** gehen auch 15, 30 Minuten oder nie.
- Pilot kann sich vertippen. Schau ihm zu.
