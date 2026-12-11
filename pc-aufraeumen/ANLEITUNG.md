# PC-Aufräumer (Windows 11) – Fensterversion, Entwurf

## Starten
1. `PC-Aufraeumen.ps1` und `PC-Aufraeumen-starten.bat` in **denselben Ordner** legen.
2. Doppelklick auf **`PC-Aufraeumen-starten.bat`** → Adminrechte mit „Ja“ bestätigen.

Falls Windows die Datei blockiert: Rechtsklick auf die `.ps1` → Eigenschaften → „Zulassen“ anhaken.
Zur Fehlersuche mit sichtbarem Konsolenfenster starten:
`powershell -STA -ExecutionPolicy Bypass -File PC-Aufraeumen.ps1 -Konsole`
Fehler werden in `%LOCALAPPDATA%\PC-Aufraeumer\fehler.log` protokolliert.

## Bereiche (Seitenleiste)
| Bereich | Was passiert |
|---|---|
| Übersicht | Windows, Prozessor, RAM, Laufzeit, Laufwerke mit Füllstand, Autostart, RAM-Verbraucher |
| Temporäre Dateien | Analysieren → Bereiche abhaken → aufräumen; optional Papierkorb leeren |
| Große, alte Dateien | Ordner, Mindestgröße, Tage einstellen → Liste mit Häkchen |
| Ordner-Übersicht | Welche Ordner viele lange ungenutzte Dateien enthalten |
| Doppelte Dateien | Inhaltsvergleich; das Original bleibt immer erhalten |
| Downloads | Alte Dateien im Downloads-Ordner |
| Treiber | Grafikkarten automatisch erkennen (Hersteller, Version, Alter), Hersteller-Tool öffnen oder installieren; übrige Treiber über Windows Update |
| Programme | Updates über winget anzeigen und installieren |
| Systemwartung | DISM, SFC, Update-Reste, Laufwerke optimieren – mit Protokoll |

## Sicherheit
- Eigene Dateien werden nur gelöscht, wenn du sie markierst, und kommen in den **Papierkorb**.
- Bei Duplikaten bleibt pro Gruppe immer mindestens eine Datei.
- Systemordner, Programme, AppData und OneDrive-„nur online“-Dateien werden nie durchsucht.
- Vor Treiber-Installationen und Systemwartung wird ein **Wiederherstellungspunkt** angelegt.
- Berichte (CSV, öffnet in Excel) landen im Ordner `PC-Aufraeumen-Berichte` auf dem Desktop.

## Grafiktreiber
Das Programm erkennt Nvidia-, AMD- und Intel-Grafik und zeigt das Alter des Treibers.
Die neueste Version prüfen und installieren die offiziellen Hersteller-Tools
(NVIDIA App, AMD Software: Adrenalin Edition, Intel Driver & Support Assistant).
Fehlt das Tool, installiert das Programm es per winget oder öffnet die Hersteller-Seite.
