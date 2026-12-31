# Spielesammlung: Aufbau und Weiterarbeit

Dieses private Artefakt ist die Arbeitsfassung der Sport-App. Änderungswünsche hier einbauen und danach neu veröffentlichen.

## Dateien
- `index.html`: Hülle mit Vorschau und Download-Knopf (Quelle: `artefakt/index.html`).
- `Spielesammlung.html`: gebaute App als eine Datei. Nie von Hand ändern, immer aus `quelle/` bauen.
- `beispiele.json`: erfundene Beispielspiele für die Vorschau.
- `quelle/`: kompletter Quellcode. Bei allen Dateien außer `.json`, `.md`, `.png` und `.svg` die angehängte Endung `.txt` entfernen.
- `quelle/android/schluessel.keystore.base64.txt`: fester Signaturschlüssel der Android-App.

## Datenschutz
- Nie echte Spiele-Sicherungen, Fotos oder Namen hier ablegen. Die Vorschau speichert nichts.
- Das Artefakt nie teilen und den Schlüssel nie in ein öffentliches Repository legen.
- Einzige Capability: `downloads`.

## Bauen
1. `quelle/` in einen Ordner `sport/` kopieren, `.txt`-Endungen entfernen (`gitignore.txt` wird `.gitignore`), dort `npm install` und `node build.js`.
2. Schlüssel: `mkdir -p build && base64 -d android/schluessel.keystore.base64.txt > build/app.keystore`
3. Symbole: `node android/make-icons.js` (braucht Playwright).
4. Werkzeuge in einem eigenen Ordner: `npm install @drxiaozhi/minapk aaptjs3`. Die Datei `aapt2` ausführbar machen (`chmod +x`).
5. `TOOLS=…/node_modules/@drxiaozhi/minapk/tools AAPT2=…/node_modules/aaptjs3/bin/x64/linux/aapt2 bash android/build-apk.sh`
6. Seite zusammenstellen: `bash artefakt/zusammenstellen.sh <Zielordner>` und den Zielordner veröffentlichen.

## Neue Version
- `APP_VERSION` in `src/ui.js` sowie `versionCode` (+1) und `versionName` in `android/AndroidManifest.xml` erhöhen.
- Cache-Name in `src/sw.js` hochzählen.
- Immer denselben Schlüssel nehmen. Das Bauskript prüft den Fingerabdruck und bricht sonst ab. Nie einen neuen erzeugen.
- Paketname `de.sport.spiele`, die Adresse `https://app.local/` und die Datenbank `spielesammlung` nie ändern, sonst findet die App ihre Daten nicht mehr.
- Nach jeder Änderung immer beide aktuellen Dateien direkt im Chat zeigen: `Spielesammlung.html` und `Spielesammlung.apk`. Nie nur auf diese Seite verweisen.
- Versionen vor 0.4 hatten Wegwerf-Schlüssel: einmal sichern, deinstallieren, neu installieren, einlesen.

## Vereinbart
- App-Farben und Systemschrift behalten, Abstände im 8-px-Raster, Textkontrast mindestens 4,5:1.
- Keine Funktion entfernen, Fortschritt nur mit echten Werten, kein künstlicher Druck.
- Speicher: `Spielesammlung.json` und `Spielesammlung-Bilder.zip`, Abgleich pro Spiel. Bilder erst auf Antippen laden.
