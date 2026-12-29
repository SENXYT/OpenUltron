# Das Weckwort „Ultron“

So entstand `android/src-tauri/gen/android/app/src/main/assets/wake/ultron.onnx`. Fertige Modelle erkannten das deutsche „Ultron“ gar nicht.

Die Skripte sind Werkzeuge für den Neubau, kein Teil der App. Sie laufen in einem Arbeitsordner mit `oww/` (die zwei Modelle aus
`assets/wake/`), `x/` (Piper-Stimmen von sherpa-onnx), `g/` (Testtöne), `f/` (Merkmale), `mls/` und `fltr/`, `flte/` (echte Sprache).

| Schritt | Skript |
|---|---|
| „Ultron“ und ähnliche Wörter, 904 künstliche Sprecher | `libritts.py` |
| dasselbe mit deutschen Piper-Stimmen | `german_voices.py` |
| mit Hall, Rauschen, anderer Stimmhöhe mischen | `clips.py` |
| echte deutsche Sprache ohne „Ultron“ (FLEURS, MLS; CC BY 4.0) | `fleurs.py`, `mls.py` |
| trainieren (drei kleine Netze), zu einem Modell zusammenfassen | `train.py`, `export.py` |
| messen | `measure.py` |

## Gemessen mit dem Code der App (Schwelle 0,9, drei Treffer in Folge)

Die Stimmen der ersten beiden Zeilen kamen im Training nicht vor. „Thorsten“ ist derselbe Sprecher wie eine Trainingsstimme.

| | erkannt |
|---|---|
| Karlsson | 17 von 20 |
| Kerstin | 8 von 20 (sie verschluckt das Wort oft) |
| Thorsten | 20 von 20 |
| Sätze mit ähnlichen Wörtern | 0 von 60 falsch |
| 72 Minuten echte, durchgehende Sprache | 3 Mal falsch |

In 9 Stunden Sprache waren es rund 1,1 Fehlalarme je Stunde. In Stille rechnet das Modell nicht.
Alles sind künstliche Stimmen in Ruhe: Wie gut es echte Menschen im Raum erkennt, zeigt erst das Tablet.
Erkennt es dich zu selten, senke `THRESHOLD` oder `HITS` in `LiveRules.kt`; wacht es zu oft auf, erhöhe `THRESHOLD`.
