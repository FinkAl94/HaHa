# Spielesammlung (Sport)

Offline-App für Spiele und Spielformen: alphabetische Liste, eigene Kategorien (mehrere pro Spiel), Favoriten, TPT (Time to Play),
Filter (Gruppengröße, Jahrgangsstufe, Dauer, Intensität, Material), Notizen, Skizzen/Fotos, Import aus PDF, Word, PowerPoint, Text/Markdown,
Fotos (Texterkennung) und Excel.

## Speicher und Abgleich
- Zwei Dateien im selben Cloud-Ordner: `Spielesammlung.json` (alle Daten) und `Spielesammlung-Bilder.zip` (Bilder).
- Bilder werden erst geladen, wenn sie auf der Spielkarte angetippt werden, und dann auf dem Gerät zwischengespeichert.
- Abgleich pro Spiel (ID + Änderungszeit): mehrere Speicherorte (z. B. Google Drive und OneDrive) ergänzen sich, nichts wird ganz überschrieben.
- PC: Edge/Chrome, Ordner wählen. Android: beide Dateien über die Dateiauswahl verbinden.

## Bauen
```
npm install
node build.js                 # dist/index.html, dist/lib/, dist/Spielesammlung.html (PC-Einzeldatei)
node android/make-icons.js    # braucht Playwright
TOOLS=… AAPT2=… bash android/build-apk.sh   # build/Spielesammlung.apk
```

Der Signaturschlüssel für die APK liegt nicht hier, sondern in der privaten Claude-Seite „Spielesammlung“. Ohne ihn bricht der APK-Bau ab.
Ablauf und Seiteninhalt: `artefakt/LIESMICH.md`.
