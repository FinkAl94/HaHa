# PC-Aufräumer (Windows 10/11)

## Starten
1. Beide Dateien (`PC-Aufraeumen.ps1` und `PC-Aufraeumen-starten.bat`) in **denselben Ordner** legen.
2. Doppelklick auf **`PC-Aufraeumen-starten.bat`** → Windows fragt nach Adminrechten → „Ja“.
3. Im Menü die Nummer eintippen und Enter drücken.

Falls Windows „Der Computer wurde durch Windows geschützt“ meldet: „Weitere Informationen“ → „Trotzdem ausführen“.
Falls die Datei als „aus dem Internet“ blockiert ist: Rechtsklick auf die `.ps1` → Eigenschaften → Haken bei „Zulassen“.

## Funktionen
| Nr. | Funktion | Was passiert |
|---|---|---|
| 1 | Systemübersicht | Freier Speicher, Autostart-Programme, RAM-Verbraucher, Neustart-Tipp |
| 2 | Temp & Caches | Temp-Ordner, Miniaturansichten, Absturzberichte, Update-Downloads, Browser-/Teams-Cache; optional Papierkorb leeren |
| 3 | Große, alte Dateien | z. B. > 100 MB und > 365 Tage ungenutzt → Auswahlliste |
| 4 | Ungenutzte Ordner | Zeigt, welche Ordner viele lange ungenutzte Dateien enthalten |
| 5 | Doppelte Dateien | Vergleicht den Inhalt (nicht nur den Namen) |
| 6 | Downloads | Alte Dateien im Downloads-Ordner |
| 7 | Treiber | Gerätefehler anzeigen, Treiber-Updates über Windows Update suchen und installieren |
| 8 | Programme | Updates aller Programme über `winget` |
| 9 | Systemwartung | DISM- und SFC-Reparatur, Update-Reste entfernen, SSD-TRIM bzw. Defragmentierung |
| 10 | Schnell-Durchgang | 2, 6, 3, 7, 8 nacheinander |

## Sicherheit
- **Eigene Dateien** (Punkte 3–6) werden nur gelöscht, wenn du sie im Auswahlfenster markierst – und landen im **Papierkorb**, sind also wiederherstellbar.
- Bei Duplikaten bleibt von jeder Gruppe immer mindestens eine Datei erhalten.
- Systemordner, Programme und AppData werden bei der Dateisuche nie angefasst. OneDrive-Dateien, die nur online liegen, werden übersprungen.
- Vor Treiber-Updates und Systemwartung wird ein **Wiederherstellungspunkt** angelegt.
- Zu jeder Suche wird ein Bericht (CSV, öffnet in Excel) im Ordner `PC-Aufraeumen-Berichte` auf dem Desktop gespeichert.

## Grenzen
- „Zuletzt benutzt“ = jüngstes Datum aus „geändert“ und „zuletzt geöffnet“. Windows führt „zuletzt geöffnet“ nicht immer zuverlässig – bitte die Liste vor dem Löschen kurz prüfen.
- Grafiktreiber sind beim Hersteller (Nvidia, AMD, Intel) oft aktueller als bei Windows Update.
- Kein „Registry-Cleaner“: Der bringt bei Windows 10/11 keinen messbaren Geschwindigkeitsgewinn, birgt aber Risiken.
