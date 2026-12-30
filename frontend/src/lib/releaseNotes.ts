/**
 * What changed in each version of the phone app, newest first. It ships inside the app, so
 * "What's new" works without internet. A test fails when the app's version has no notes here.
 */
export type Notes = { version: string; items: [title: string, text: string][] };

export const NOTES: Notes[] = [
  {
    version: '3.1.0',
    items: [
      ['Aufgaben landen auf der Liste', 'Erzählst du mir, was du noch machen musst, trage ich es selbst ein, auch mit Datum. „Setz die Aufgaben auf die Liste“ geht auch.'],
      ['Eigener Kalender', 'Termine wiederholen, ändern und löschen, mit Erinnerung. Stundenplan, Klausuren und Fälliges stehen mit drin.'],
      ['WebUntis', 'Schule suchen, anmelden, fertig. Fällt eine Stunde aus, melde ich mich sofort mit einer Benachrichtigung.'],
      ['Hausaufgaben', 'Antippen, Seiten fotografieren, lösen lassen. Die Lösung kommt in deiner Handschrift in den Ordner des Fachs. Tafelfotos auch.'],
      ['Handy und Tablet', 'Beide Geräte bleiben auf demselben Stand, verschlossen über deinen privaten Speicher bei GitHub.'],
      ['Lernen', 'Lernplan vor Klausuren, Lernzeit mit Pausen, Noten mit Schnitt und geschätzter Abi-Note.'],
      ['Abend und Woche', 'Der Abend-Check sagt, was du einpacken musst und was noch offen ist. Sonntags gibt es einen Wochenrückblick.'],
      ['Widget', 'Nächste Stunde und offene Aufgaben auf dem Startbildschirm: lang drücken, Widgets, Mein Ultron.'],
    ],
  },
  {
    version: '3.0.0',
    items: [
      ['Alltag', 'Tagebuch per Sprache, ein kurzer Abend-Check und ein Morgenbriefing mit Terminen und Aufgaben. Das Tagebuch bleibt auf dem Tablet.'],
      ['Kalender und Aufgaben', '„Was steht morgen an?“, „Trag morgen um 15 Uhr Zahnarzt ein“, „Setz Milch auf die Liste“. Eingetragen wird erst nach deinem Ja.'],
      ['Stift-Kreis', 'Kreise in irgendeiner App etwas ein: erklären, übersetzen, rechnen oder abschreiben. Nur dieser Ausschnitt geht an die KI.'],
      ['Handschrift lesen', 'Aus dem, was du schreibst, wird Text, eine Aufgabe oder ein Termin.'],
      ['Erinnerungen', '„Erinnere mich an die Wäsche, wenn ich nach Hause komme“ oder „… wenn ich YouTube öffne“.'],
      ['Charakter und Schritte', 'Name, Stimme, Farbe und Ton kannst du einstellen. Du siehst, was ich gerade tue, und kannst es stoppen.'],
      ['Ladegerät-Modus', 'Uhr, Wetter, Termine und die Kugel als Vollbild.'],
      ['Alles an einem Ort', 'Einstellungen, Alltag und Extras. Sätze zum Ausprobieren stehen unter Info und Hilfe.'],
    ],
  },
  {
    version: '2.7.0',
    items: [
      ['Er schreibt in Notes', 'Notes beginnt oft mit dem Stift. Jetzt schalte ich selbst auf die Tastatur um und tippe wie sie: „Öffne Notes und schreib …“. Ist eine Notiz schon offen, reicht „Schreib …“.'],
      ['Auch in anderen Apps', 'Steht der Cursor in einem Feld, sag einfach „Schreib …“. Gesendet wird nie etwas.'],
      ['Handschrift: mehr Abstand', 'Die Wörter stehen weiter auseinander. Wortabstand, Buchstabenabstand, Zeilenabstand und Neigung kannst du einstellen.'],
      ['Handschrift: mehr Abwechslung', 'Schreib jedes Zeichen jetzt fünfmal. Deine alten Proben bleiben, du füllst nur die fehlenden Felder auf. Kein Buchstabe gleicht mehr genau dem anderen.'],
    ],
  },
  {
    version: '2.6.0',
    items: [
      ['Eigene Ohren', 'Androids Spracherkennung hat nicht mehr geantwortet. Jetzt kann ich dich selbst verstehen. Lade sie einmal: Einstellungen, Stimme und Sprache, Eigene Ohren (670 MB, im WLAN).'],
      ['Alles auf dem Tablet', 'Mit eigenen Ohren verlässt dein Ton das Tablet nicht, und es geht ohne Internet.'],
      ['Schneller Bescheid', 'Antwortet Android nicht, sage ich es nach spätestens 15 Sekunden.'],
    ],
  },
  {
    version: '2.5.1',
    items: [
      ['Er hört wieder', 'Antwortet Androids Spracherkennung nicht, frage ich nach vier Sekunden eine andere auf deinem Tablet. Geht keine, sage ich dir Bescheid.'],
      ['Version sichtbar', 'Beim Start steht jetzt unter dem Namen, welche Version du hast.'],
    ],
  },
  {
    version: '2.5.0',
    items: [
      ['Schreiben auf Ansage', '„Schreib in Notes eine Einkaufsliste mit Milch, Eiern und Brot“. Auch in anderen Apps: „Schreib hier: …“ oder „Schreib das in Notes“. Gesendet wird nie etwas.'],
      ['Klappt es nicht?', 'Dann sage ich es, und du kannst den Text kopieren.'],
      ['Meine Handschrift', 'Schreib einmal jedes Zeichen mit dem S Pen, danach schreibe ich Texte in deiner Schrift. Unter Einstellungen, Meine Handschrift.'],
      ['Nur auf dem Tablet', 'Deine Schriftproben verlassen das Tablet nie. Mit einem Knopf löschst du sie.'],
    ],
  },
  {
    version: '2.4.0',
    items: [
      ['Kein Hängen mehr im Hintergrund', 'Android hatte Ultron nach fünf Minuten eingefroren. Jetzt wacht er auf, sobald du ihn rufst.'],
      ['Schneller', 'Schweigt eine KI, frage ich gleich die nächste. Wer zuerst antwortet, zählt.'],
      ['Klüger', 'Bei schweren Fragen denke ich länger nach. Ich sehe selbst im Internet nach und stelle Timer, auch wenn du es umständlich sagst.'],
      ['Stimme', 'Leiser, tiefer oder langsamer: „Sprich tiefer“, oder in den Einstellungen.'],
      ['Bildschirm lesen', '„Was siehst du auf meinem Bildschirm?“ Dafür muss Pilot erlaubt sein.'],
      ['Schluss machen', '„Ich brauche dich nicht mehr“ oder „Schalte dich aus“.'],
    ],
  },
  {
    version: '2.3.0',
    items: [
      ['Ultron läuft im Hintergrund', 'Schalte ihn unter Einstellungen, Hintergrund ein. Er läuft, bis du ihn ausmachst.'],
      ['Sag „Ultron“', 'Auch in anderen Apps. Das Wort erkennt nur dein Tablet, vorher verlässt kein Ton das Tablet.'],
      ['Schwebende Kugel', 'Sie liegt über anderen Apps. Verschieben, antippen, oder ganz ausschalten.'],
      ['Pilot-Zeit und Bildschirm', 'Du bestimmst, wann Pilot sich abschaltet und ob der Bildschirm anbleibt.'],
    ],
  },
  {
    version: '2.2.0',
    items: [
      ['Alles auf Deutsch', 'Ultron spricht und zeigt jetzt Deutsch.'],
      ['Chat neben der Kugel', 'Hältst du das Tablet quer, steht der Chat neben der Kugel.'],
      ['Groq und deine Reihenfolge', 'Groq ist neu dabei. Du legst fest, welche KI ich zuerst frage.'],
      ['Limits', 'Ist ein Gratis-Limit erreicht, wechsle ich von selbst und später zurück. Ein Zähler zeigt die Anfragen von heute.'],
      ['Privat', 'Privates beantwortet nur Gemma auf dem Tablet.'],
      ['Pilot', 'Nur geprüfte KIs dürfen ihn steuern.'],
    ],
  },
  {
    version: '2.1.0',
    items: [
      ['Mein Ultron', 'Deine eigene App. Sie läuft neben dem Original und hat ihre eigenen Einstellungen.'],
      ['Keine fremden Updates', 'Neue Versionen kommen nur noch von deiner eigenen Download-Seite.'],
    ],
  },
];

/** The version of this build: a test keeps it equal to android/src-tauri/tauri.conf.json. */
export const APP_VERSION = NOTES[0].version;

const SEEN = 'ultron.notes.seen';

/** The notes to show once after an update. A first install has nothing to compare, so it gets none. */
export function unseenNotes(version: string): Notes | null {
  const mine = version.split('-')[0];
  if (!mine || localStorage.getItem(SEEN) === mine) return null;
  const usedBefore = localStorage.getItem(SEEN) || localStorage.getItem('ultron.setup') || localStorage.getItem('ultron.settings');
  const notes = NOTES.find((n) => n.version === mine);
  if (usedBefore && notes) return notes;
  notesSeen(mine);
  return null;
}
export const notesSeen = (version: string) => localStorage.setItem(SEEN, version.split('-')[0]);
