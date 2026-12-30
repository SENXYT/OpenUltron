# Mein Ultron: Stand der Arbeit

Persönlicher Fork von [OpenUltron](https://github.com/codeWithNitish01/OpenUltron) für ein Samsung Galaxy Tab S10 Plus.
Wichtig ist nur die Android-App (`android/`, `frontend/`). Eine neue Sitzung liest zuerst diese Datei.

## Übersicht

| Phase | Stand |
|---|---|
| 1 Grundlage | fertig, geprüft, veröffentlicht (2.1.0) |
| 2 Deutsch, Tablet, KI | fertig, geprüft, Funde behoben (2.2.0) |
| 3 Hintergrund | fertig, vom Nutzer am Tablet bestätigt (2.3.0). Der Akku-Test ist verschoben |
| 2.4 Hänger, Tempo, Klugheit, Stimme | fertig. Wartet auf den Test am Tablet |
| 4 Schreiben, 5 Handschrift | fertig, geprüft, Funde behoben (2.5.0). Veröffentlicht als `tablet-v2.5.0-b14`. Wartet auf den Test am Tablet |
| 2.5.1 Spracherkennung antwortet nicht | Android-Erkennung hing (Video 30.12., vermutlich noch mit 2.3.0). Jetzt fragt `VoicePlugin.sources` nach 4 s eine andere. Nicht am Tablet geprüft |
| 2.6.0 Eigene Ohren | 2.5.1 half am Tablet nicht (Video 30.12., 13:10): Androids Erkennung blieb 28 s stumm, auch die Ersatz-Erkenner. Jetzt `Speech.kt`/`OwnEars.kt`: Parakeet Ultra (CC BY 4.0, 670 MB, Download in Einstellungen, Stimme und Sprache) mit ONNX Runtime 1.28.0. Vor jedem Satz hört das Modell einen deutschen Satz (`assets/wake/deutsch.pcm`), sonst hält es kurze Befehle für Englisch oder Russisch (48 statt 34 von 48 Zuschnitten richtig). Test mit echtem Modell: `ULTRON_EARS=<Ordner>` (SpeechTest), im GitHub-Bau ohne Modell übersprungen. Geprüft vom pruefer, Funde behoben. Auf dem Tablet noch ungetestet: Tempo, Speicher, kurze Wörter (Ja, Stopp). Groq-Erkennung nur, wenn das nicht hilft (Wunsch des Nutzers) |
| 2.7.0 Notes und Handschrift | 2.6.0 vom Nutzer bestätigt (er antwortet wieder). In Samsung Notes tippte er nichts: Dessen Schreibfläche ist vermutlich kein Textfeld. `Keys.kt` schreibt jetzt als Tastatur der Bedienungshilfe (`flagInputMethodEditor`, ab Android 13), `PilotService.typeNote` schaltet vorher vom Stift auf die Tastatur. Findet er keinen Weg, zeigt die Karte die Knöpfe, die Notes anbietet: Danach `WriteRules.toKeys` anpassen. Handschrift: 5 Proben, Wort-/Buchstaben-/Zeilenabstand, Neigung. Am Tablet ungeprüft |
| 6 Extras (3.0.0) | alle acht gebaut, geprüft, Funde behoben. Das OK dafür kam am 30.12. Am Tablet noch ungeprüft |

## Signaturschlüssel

Der Nutzer hat das Secret `ANDROID_SIGNING_SEED` angelegt (*Settings > Secrets and variables > Actions*).
Er muss den Wert sicher aufheben: Geht er verloren, lassen sich keine Updates mehr über die App installieren.

## Entscheidungen

- **App-ID** `io.github.senxyt.meinultron`. Der Kotlin-Namensraum bleibt `com.ultron.phone`, weil Tauri und Rust
  die Klassen darüber finden.
- **Signatur:** Der Schlüssel wird bei jedem Bau aus dem Secret berechnet (`scripts/android_signing_key.py`).
  So braucht es keinen PC und keine Schlüsseldatei. Nur der Job `sign` sieht das Secret, dort läuft kein fremder App-Code.
  Ohne Secret entsteht eine Test-APK mit Wegwerf-Schlüssel und eigener App-ID.
- **Updater** des Originals ist entfernt, auch die Berechtigung „Apps installieren“.
- `autotag.yml` (Versionen der PC-Fassung) läuft im Fork nicht mehr.
- LICENSE, NOTICE und CREDITS sind unverändert.

## Phase 2: wo was liegt

- **Modellnamen** nur in `frontend/src/lib/models.ts`. Dort auch die Reihenfolge der KIs.
- **Limits und Zähler:** `lib/limits.ts`. Eine KI mit 429/402 ruht so lange, wie sie es verlangt, und kommt von selbst zurück.
- **Privat:** `lib/private.ts` und `UltronPage.tsx` (`secret`). Privates geht nur an Gemma, nie an Cloud, PC, Websuche oder Pilot.
- **Pilot-Test:** `lib/pilotTest.ts`. Google, NVIDIA, OpenRouter gelten als geprüft (so lieferte sie das Original), Groq muss den Test
  in den Einstellungen bestehen. Der Test lief hier nie mit echten Schlüsseln.
- **Pilot-Schutz deutsch:** `PilotRules.kt` (`RISKY_DE`, `BLOCKED_DE`, `SECRET_DE`, `agreesToRisk`).
- **Oberfläche:** `components/PhoneHud.tsx`; quer nebeneinander ab 700 px Breite. Geprüft mit Playwright in 7 Größen, nicht am Gerät.
- **Gemma auf Deutsch:** 16 Fragen auf einem Server. Sprache gut, Wissen schwach (WM 2014 falsch), etwa 25 Token/s dort.

## Phase 3: wo was liegt

- **Dienst:** `LiveService.kt` (Vordergrunddienst, Benachrichtigung), `LivePlugin.kt` (Befehle), `LiveOrb.kt` (Kugel), `WakeWord.kt`
  (Weckwort), `LiveRules.kt` (Schwelle und alles Testbare). Die Seite macht den Rest: `lib/live.ts`, `lib/useLive.ts`, `UltronPage.tsx`.
- **Mikrofon:** Es hat immer nur einer: der Dienst oder die Spracherkennung der Seite. `liveBusy` nimmt es dem Dienst weg, `liveReady` gibt es zurück.
- **Gesperrtes Tablet:** `lib/locked.ts` und der Abschnitt `locked` in `respond`. Persönliches, Apps, Pilot und PC erst nach dem Entsperren.
- **ONNX Runtime bleibt bei 1.28:** Ab 1.29 startet sie von selbst Microsoft-Telemetrie.
- **Weckwort-Modell** `assets/wake/ultron.onnx`: selbst trainiert, `scripts/wakeword/` zeigt wie. Messwerte stehen dort im README.
- **Wegwischen** der App beendet den Dienst nicht (`lib.rs`, Modul `outlive`).
- Kein Neustart nach dem Hochfahren: Android erlaubt einem Mikrofondienst den Start nur aus der sichtbaren App.

## 2.4: Hänger, Tempo, Klugheit, Stimme

- **Ursache des Hängers:** Androids WebView friert eine Seite ein, die fünf Minuten niemand gesehen hat. Timer, Netz und Anzeige stehen dann,
  nur direkte Aufrufe aus Kotlin laufen noch. `MainActivity.work` macht die Seite deshalb „sichtbar“, solange sie arbeitet.
  Ob man sie wirklich sieht, sagt `lib/behind.ts`, nicht mehr `document.hidden`. Mit Chromium nachgestellt, nicht am Gerät.
- **Zuhören:** `VoicePlugin.kt` (`Turn`) und `EarRules.kt`: Wächter für jeden Schritt, Teil-Ergebnisse gehen nie verloren.
- **Sprechen:** eigener Thread; meldet sich Androids Stimme fünf Sekunden nicht, wird sie neu verbunden.
- **Wettlauf der KIs:** `race` in `lib/brain.ts`. Die Reihenfolge des Nutzers bleibt.
- **Klügere Modelle:** `smart` in `lib/models.ts`, entschieden von `needsThought` in `lib/mind.ts`.
- **Werkzeuge der KI:** `lib/mind.ts`. Nur eine feste Liste harmloser Befehle; nach gelesenem fremden Text keine mehr.
- **Bildschirm lesen** (`asksScreen`) nur bei eindeutigen Sätzen, im Zweifel nicht: Der Text geht an eine Online-KI.
- **Messwerte:** `lib/pace.ts` (nur Zeiten), sichtbar unter Info und Hilfe.

## Phase 4: wo was liegt

- **Verstehen und Sätze:** `lib/write.ts` (`parseWriting`, `write`), Karte `components/WriteCard.tsx`, Einbau in `respond` (`writing`).
- **Schreiben:** `WritePlugin.kt`, `WriteRules.kt` (testbar), Abschnitt „writing where you ask“ in `PilotService.kt`.
- **Empfänger:** „in WhatsApp an Mama …“ (`to`) schreibt nur, wenn „Mama“ als Titel über dem Feld steht (`WriteRules.inChat`), sonst `nochat`.
- **„Das“, „deine Antwort“** (`last`) meint, was Ultron zuletzt gesagt hat. Läuft Pilot, gehen Chats und Knöpfe an ihn.
- **Samsung Notes** bekommt den Text per Teilen. Was Notes daraus am Tablet macht (Auswahldialog, Titel doppelt?), ist nicht geprüft.

## Phase 5: wo was liegt

- **Seite:** `components/Handwriting.tsx`, Logik in `lib/hand/` (Proben `store.ts` in IndexedDB, Satz `layout.ts`, Ausgabe `page.ts` und `pdf.ts`,
  Sprachbefehle `ask.ts`). **Speichern und Teilen:** `SharePlugin.kt`.
- Geprüft mit künstlichen Strichbuchstaben und simuliertem Stift, nicht mit echter Handschrift und nicht mit dem S Pen.

## Phase 6: wo was liegt

- **Gerüst:** `lib/extras/` (`types.ts`, `index.ts`). Jedes Extra hört einen Satz (`hears`), antwortet (`answer`) und kann zurückfragen (`next`).
  `listen` meldet, was vom Tablet selbst kommt. Seiten in `components/extras/` (Rahmen `Frame.tsx`), Schalter unter „Alltag und Extras“.
- **Alltag:** `diary.ts`, `diaryStore.ts` (IndexedDB), `evening.ts`, `morning.ts` mit `lib/brief.ts`, `tasks.ts`. Tägliche Uhrzeit: `schedule.ts`.
- **Kalender:** `calendar.ts`, `when.ts` (Datum und Uhrzeit aus Sätzen), `CalendarPlugin.kt`. Nur lesen und nach einem Ja anlegen.
- **Stift-Kreis:** `circle.ts`, `PenCircle.kt` (gehört zu Pilot), `PenRules.kt`. Außerhalb der Linie wird das Bild weiß. Sperrliste wie bei Pilot.
- **Handschrift lesen:** `read.ts`, `ReadPage.tsx`. **Schritte:** `lib/steps.ts`. **Charakter:** `lib/character.ts`.
- **Ladegerät:** `dock.ts`, `DockPage.tsx`, `DockPlugin.kt`.
- **Erinnerungen:** `remind.ts`, `Remind.kt`, `RemindPlugin.kt`. Apps sieht der Pilot-Dienst, Orte nur der laufende Hintergrunddienst
  (alle zwei Minuten, nur wenn eine Erinnerung darauf wartet). Kein Standort im Hintergrund ohne ihn.
- Persönliche Seiten tragen `data-private`: Der Stift-Kreis gibt sie nur Gemma.

## Phase 7: Schule, eigener Kalender, zwei Geräte (3.1.0)

Entscheidungen des Nutzers: Abgleich über einen privaten Speicher in seinem GitHub-Konto; WebUntis mit Benutzername und Passwort;
Online-KIs dürfen Stundenplan, Hausaufgaben und Buchseiten sehen; Lösungen werden direkt gezeigt; statt Ausfall-Wecker eine sofortige Meldung.
Tagebuch, Schriftproben, private Chats und Passwörter werden nie abgeglichen.

- **Listen, die zwei Geräte haben können:** `lib/extras/keep.ts` (`shelf`: letzte Änderung gewinnt, Gelöschtes hinterlässt eine Marke).
- **Abgleich:** `lib/sync/` (`box.ts` verschließt mit AES-256-GCM, `store.ts` GitHub, `sync.ts` mischt, `code.ts` QR-Code, `shared.ts` was geteilt wird),
  Seite `SyncPage.tsx`. Der Schlüssel liegt nur auf den Geräten (Tresor), KI-Schlüssel gehen nur direkt per QR-Code.
- **Kalender:** `agenda.ts` (Daten, Wiederholen), `calendar.ts` (Sprache), `CalendarPage.tsx`. Der Android-Kalender wird nur noch gelesen.
- **Benachrichtigungen:** `alerts.ts` rechnet alles für drei Wochen aus und gibt Android die ganze Liste (`Remind.plan`). Genaue Wecker (USE_EXACT_ALARM).
- **WebUntis:** `UntisRules.kt` (testbar), `Untis.kt`, `UntisPlugin.kt`, `lib/school/{untis,plan,school}.ts`, `lib/extras/school.ts`, `SchoolPage.tsx`.
  Das Gerät fragt selbst: am Schulmorgen alle 15 Minuten, abends stündlich, sonst im gewählten Abstand. Nie gegen ein echtes WebUntis geprüft.
- **Hausaufgaben und Tafelfoto:** `lib/school/{homework,files,filing,solve,paper,subjects}.ts`, `HomeworkPage.tsx`, `BoardPage.tsx`.
- **Lernen:** `study.ts` (Lernplan), `focus.ts` (Lernzeit, meldet sich bei TikTok über den Pilot-Dienst), `lib/school/grades.ts` und `extras/grades.ts` (Noten),
  `bag.ts` (Tasche, auch im Abend-Check), `week.ts` (Wochenrückblick).
- **Widget:** `DayWidget.kt`, Stunden aus `Untis.data`, Aufgaben schickt `alerts.ts`.

**Stand:** 3.1.0 veröffentlicht (`tablet-v3.1.0-b33`), wartet auf den Test des Nutzers an Tablet und Handy. Endprüfung gemacht, 8 Funde behoben.
Offen: nichts davon am echten Gerät, mit echtem WebUntis oder echtem GitHub-Speicher geprüft. Fotos und Lösungen der Hausaufgaben werden nicht abgeglichen, nur die Aufgaben.
Die Prüfung „Rust advisories (frontend/src-tauri)“ auf main ist rot: ein Paket der PC-App, die hier niemand benutzt („lint“ scheitert nur deshalb mit).

## Bauen im Container

- Den Bau von Hand starten: `gh api -X POST repos/SENXYT/OpenUltron/actions/workflows/android.yml/dispatches -f ref=main`. Meldet GitHub „Actions has been disabled“
  (so am 30.12.), muss der Nutzer es unter *Settings > Actions > General* wieder erlauben.
- Android SDK (Plattform 37.0, NDK 27.2.12479018), `npm@11.19.0`, Rust-Ziel `aarch64-linux-android`.
- `cd frontend && npm ci && npm test && npm run build:tauri`
- `cd android && ../frontend/node_modules/.bin/tauri android build --apk --target aarch64`
- Kotlin-Tests: siehe den Schritt „Kotlin tests“ in `android.yml`. Seit AGP 9 gibt es sie nur für Debug.
- Meldet Maven Central „429“, hilft der offizielle Google-Spiegel als Gradle-Init-Skript.
- Es gibt hier kein Gerät und keinen schnellen Emulator (kein KVM).
