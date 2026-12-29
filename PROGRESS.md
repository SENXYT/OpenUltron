# Mein Ultron: Stand der Arbeit

Persönlicher Fork von [OpenUltron](https://github.com/codeWithNitish01/OpenUltron) für ein Samsung Galaxy Tab S10 Plus.
Wichtig ist nur die Android-App (`android/`, `frontend/`). Eine neue Sitzung liest zuerst diese Datei.

## Übersicht

| Phase | Stand |
|---|---|
| 1 Grundlage | in Arbeit |
| 2 Deutsch, Tablet, KI | offen |
| 3 Hintergrund | offen |
| 4 bis 6 | erst nach dem OK des Nutzers |

## Das muss der Nutzer noch tun

1. **Signaturschlüssel anlegen** (einmal, am Tablet): In GitHub unter
   *Settings > Secrets and variables > Actions > New repository secret* den Namen `ANDROID_SIGNING_SEED`
   und als Wert ein **zufälliges** Passwort mit mindestens 32 Zeichen aus dem Passwort-Manager eintragen.
   Das Passwort sicher aufheben: Ohne es gibt es keine Updates mehr, die sich über die App installieren lassen.
   Danach unter *Actions > Android APK > Run workflow* auf `main` neu bauen.
2. Die Test-APK danach deinstallieren. Sie ist eine eigene App (`….test`) und lässt sich nicht aktualisieren.

## Entscheidungen

- **App-ID** `io.github.senxyt.meinultron`. Der Kotlin-Namensraum bleibt `com.ultron.phone`, weil Tauri und Rust
  die Klassen darüber finden.
- **Signatur:** Der Schlüssel wird bei jedem Bau aus dem Secret berechnet (`scripts/android_signing_key.py`).
  So braucht es keinen PC und keine Schlüsseldatei. Nur der Job `sign` sieht das Secret, dort läuft kein fremder App-Code.
  Ohne Secret entsteht eine Test-APK mit Wegwerf-Schlüssel und eigener App-ID.
- **Updater** des Originals ist entfernt, auch die Berechtigung „Apps installieren“.
- `autotag.yml` (Versionen der PC-Fassung) läuft im Fork nicht mehr.
- LICENSE, NOTICE und CREDITS sind unverändert.

## Bauen im Container

- Android SDK (Plattform 37.0, NDK 27.2.12479018), `npm@11.19.0`, Rust-Ziel `aarch64-linux-android`.
- `cd frontend && npm ci && npm test && npm run build:tauri`
- `cd android && ../frontend/node_modules/.bin/tauri android build --apk --target aarch64`
- Meldet Maven Central „429“, hilft der offizielle Google-Spiegel als Gradle-Init-Skript.
- Es gibt hier kein Gerät und keinen schnellen Emulator (kein KVM).
