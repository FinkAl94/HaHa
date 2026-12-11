#Requires -Version 5.1
<#
    PC-Aufräumer für Windows 10/11
    --------------------------------
    Räumt den Computer auf, findet große und lange nicht genutzte Dateien,
    sucht doppelte Dateien, aktualisiert Treiber und Programme und führt
    Systemwartung durch.

    Sicherheitsprinzip:
      * Es wird NICHTS ohne Rückfrage gelöscht.
      * Eigene Dateien (alte, große, doppelte) kommen nur in den PAPIERKORB,
        und nur die, die du in der Auswahlliste markierst.
      * Vor Treiber-Updates und Wartung wird ein Wiederherstellungspunkt angelegt.

    Start: Doppelklick auf "PC-Aufraeumen-starten.bat" (fragt nach Admin-Rechten).
#>

# ----------------------------------------------------------------------------
# Grundeinstellungen
# ----------------------------------------------------------------------------
$ErrorActionPreference = 'Continue'
$Host.UI.RawUI.WindowTitle = 'PC-Aufräumer'
Add-Type -AssemblyName Microsoft.VisualBasic

$Script:BerichtOrdner = Join-Path ([Environment]::GetFolderPath('Desktop')) 'PC-Aufraeumen-Berichte'
$Script:IstAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
                   ).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

# Ordner, die bei der Dateisuche nie angefasst werden (System, Programme, Cloud-Metadaten)
$Script:Ausschluesse = @(
    "$env:SystemRoot", "$env:ProgramFiles", "${env:ProgramFiles(x86)}", "$env:ProgramData",
    "$env:LOCALAPPDATA\Microsoft", "$env:LOCALAPPDATA\Packages", "$env:APPDATA\Microsoft",
    "$env:USERPROFILE\AppData"
) | Where-Object { $_ } | ForEach-Object { $_.TrimEnd('\') + '\' }

# ----------------------------------------------------------------------------
# Hilfsfunktionen
# ----------------------------------------------------------------------------
function Format-Groesse([double]$Bytes) {
    if ($Bytes -ge 1GB) { return '{0:N2} GB' -f ($Bytes / 1GB) }
    if ($Bytes -ge 1MB) { return '{0:N1} MB' -f ($Bytes / 1MB) }
    if ($Bytes -ge 1KB) { return '{0:N0} KB' -f ($Bytes / 1KB) }
    return "$Bytes Bytes"
}

function Schreibe-Titel([string]$Text) {
    Write-Host ''
    Write-Host ('=' * 70) -ForegroundColor DarkCyan
    Write-Host "  $Text" -ForegroundColor Cyan
    Write-Host ('=' * 70) -ForegroundColor DarkCyan
}

function Frage-JaNein([string]$Frage, [bool]$Standard = $false) {
    $hinweis = if ($Standard) { '[J/n]' } else { '[j/N]' }
    $antwort = Read-Host "$Frage $hinweis"
    if ([string]::IsNullOrWhiteSpace($antwort)) { return $Standard }
    return $antwort.Trim().ToLower().StartsWith('j')
}

function Frage-Zahl([string]$Frage, [int]$Standard) {
    $antwort = Read-Host "$Frage (Enter = $Standard)"
    $zahl = 0
    if ([int]::TryParse($antwort, [ref]$zahl) -and $zahl -gt 0) { return $zahl }
    return $Standard
}

function Warte-Taste {
    Write-Host ''
    Read-Host 'Weiter mit Enter' | Out-Null
}

function Pruefe-Admin([string]$Funktion) {
    if (-not $Script:IstAdmin) {
        Write-Host "  '$Funktion' braucht Administratorrechte." -ForegroundColor Yellow
        Write-Host '  Bitte das Programm über "PC-Aufraeumen-starten.bat" starten.' -ForegroundColor Yellow
        return $false
    }
    return $true
}

function Ist-Ausgeschlossen([string]$Pfad) {
    foreach ($a in $Script:Ausschluesse) {
        if ($Pfad.StartsWith($a, [StringComparison]::OrdinalIgnoreCase)) { return $true }
    }
    return $false
}

function In-Papierkorb([string]$Pfad) {
    [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile(
        $Pfad,
        [Microsoft.VisualBasic.FileIO.UIOption]::OnlyErrorDialogs,
        [Microsoft.VisualBasic.FileIO.RecycleOption]::SendToRecycleBin)
}

# Letzte Nutzung = jüngstes Datum aus "geändert" und "zuletzt geöffnet"
# (Windows aktualisiert "zuletzt geöffnet" nicht immer zuverlässig, daher beide.)
function Letzte-Nutzung($Datei) {
    if ($Datei.LastAccessTime -gt $Datei.LastWriteTime) { return $Datei.LastAccessTime }
    return $Datei.LastWriteTime
}

function Waehle-Suchordner {
    $vorschlag = $env:USERPROFILE
    Write-Host "  Standard-Suchordner: $vorschlag"
    Write-Host '  (Du kannst auch einen anderen Ordner oder ein Laufwerk wie D:\ angeben.)'
    $eingabe = Read-Host '  Ordner (Enter = Standard)'
    if ([string]::IsNullOrWhiteSpace($eingabe)) { return $vorschlag }
    $eingabe = $eingabe.Trim('"', ' ')
    if (Test-Path -LiteralPath $eingabe -PathType Container) { return $eingabe }
    Write-Host '  Ordner nicht gefunden, nehme den Standard.' -ForegroundColor Yellow
    return $vorschlag
}

function Hole-Dateien([string]$Ordner, [long]$MinBytes) {
    Write-Host "  Durchsuche $Ordner ... (das kann ein paar Minuten dauern)" -ForegroundColor Gray
    Get-ChildItem -LiteralPath $Ordner -File -Recurse -Force -ErrorAction SilentlyContinue |
        Where-Object {
            $_.Length -ge $MinBytes -and
            -not ($_.Attributes -band [IO.FileAttributes]::System) -and
            -not ($_.Attributes -band [IO.FileAttributes]::Offline) -and          # OneDrive "nur online"
            -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -and
            -not (Ist-Ausgeschlossen $_.FullName)
        }
}

function Speichere-Bericht($Daten, [string]$Name) {
    if (-not (Test-Path $Script:BerichtOrdner)) { New-Item -ItemType Directory -Path $Script:BerichtOrdner | Out-Null }
    $datei = Join-Path $Script:BerichtOrdner ('{0}_{1:yyyy-MM-dd_HH-mm}.csv' -f $Name, (Get-Date))
    $Daten | Export-Csv -LiteralPath $datei -NoTypeInformation -Delimiter ';' -Encoding UTF8
    Write-Host "  Bericht gespeichert: $datei" -ForegroundColor Gray
}

# Zeigt eine Liste in einem Auswahlfenster; markierte Dateien wandern in den Papierkorb
function Auswahl-UndPapierkorb($Liste, [string]$Fenstertitel) {
    if (-not $Liste -or @($Liste).Count -eq 0) {
        Write-Host '  Nichts gefunden.' -ForegroundColor Green
        return
    }
    Write-Host ''
    Write-Host '  Es öffnet sich ein Fenster mit der Liste.' -ForegroundColor White
    Write-Host '  -> Markiere die Dateien, die weg sollen (Strg/Umschalt + Klick), dann "OK".' -ForegroundColor White
    Write-Host '  -> "Abbrechen" = nichts löschen.' -ForegroundColor White
    $auswahl = @($Liste | Out-GridView -Title $Fenstertitel -PassThru)
    if ($auswahl.Count -eq 0) { Write-Host '  Keine Auswahl - nichts gelöscht.' -ForegroundColor Green; return }

    # Schutz bei Duplikaten: von jeder Gruppe muss mindestens eine Datei übrig bleiben
    if ($auswahl[0].PSObject.Properties['Gruppe']) {
        foreach ($g in ($auswahl | Group-Object Gruppe)) {
            $alle = @($Liste | Where-Object Gruppe -eq $g.Name).Count
            if ($g.Count -ge $alle) {
                Write-Host "  Achtung: In Gruppe $($g.Name) wären ALLE Exemplare gelöscht. Behalte das Original." -ForegroundColor Red
                $auswahl = @($auswahl | Where-Object { -not ($_.Gruppe -eq [int]$g.Name -and $_.Rolle -like 'Original*') })
            }
        }
    }

    $summe = ($auswahl | Measure-Object -Property Bytes -Sum).Sum
    Write-Host ("  {0} Datei(en), zusammen {1}, ausgewählt." -f $auswahl.Count, (Format-Groesse $summe)) -ForegroundColor Yellow
    if (-not (Frage-JaNein '  In den Papierkorb verschieben?')) { Write-Host '  Abgebrochen.'; return }

    $ok = 0
    foreach ($e in $auswahl) {
        try { In-Papierkorb $e.Pfad; $ok++ }
        catch { Write-Host "  Fehler bei $($e.Pfad): $($_.Exception.Message)" -ForegroundColor Red }
    }
    Write-Host "  $ok Datei(en) in den Papierkorb verschoben. Wiederherstellen ist dort jederzeit möglich." -ForegroundColor Green
}

function Erstelle-Wiederherstellungspunkt([string]$Beschreibung) {
    if (-not $Script:IstAdmin) { return }
    Write-Host '  Lege Wiederherstellungspunkt an ...' -ForegroundColor Gray
    try {
        Enable-ComputerRestore -Drive "$env:SystemDrive\" -ErrorAction SilentlyContinue
        Checkpoint-Computer -Description $Beschreibung -RestorePointType MODIFY_SETTINGS -ErrorAction Stop
        Write-Host '  Wiederherstellungspunkt erstellt.' -ForegroundColor Green
    } catch {
        # Windows erlaubt standardmäßig nur einen Punkt pro 24 h - das ist kein Problem.
        Write-Host "  Hinweis: Kein neuer Wiederherstellungspunkt ($($_.Exception.Message))" -ForegroundColor Yellow
    }
}

# ----------------------------------------------------------------------------
# 1) Systemübersicht
# ----------------------------------------------------------------------------
function Zeige-Uebersicht {
    Schreibe-Titel 'Systemübersicht'
    $os = Get-CimInstance Win32_OperatingSystem
    $cs = Get-CimInstance Win32_ComputerSystem
    $cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
    $laufzeit = (Get-Date) - $os.LastBootUpTime

    Write-Host ("  Windows:      {0} (Build {1})" -f $os.Caption, $os.BuildNumber)
    Write-Host ("  Prozessor:    {0}" -f $cpu.Name.Trim())
    Write-Host ("  Arbeitsspeicher: {0} gesamt, {1} frei" -f (Format-Groesse $cs.TotalPhysicalMemory), (Format-Groesse ($os.FreePhysicalMemory * 1KB)))
    Write-Host ("  Läuft seit:   {0} Tagen, {1} Stunden" -f $laufzeit.Days, $laufzeit.Hours)
    if ($laufzeit.Days -ge 7) {
        Write-Host '  Tipp: Der PC wurde seit über einer Woche nicht neu gestartet. Ein Neustart beschleunigt oft spürbar.' -ForegroundColor Yellow
    }

    Write-Host ''
    Write-Host '  Laufwerke:' -ForegroundColor White
    Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object {
        $proz = if ($_.Size) { [math]::Round(100 * $_.FreeSpace / $_.Size) } else { 0 }
        $farbe = if ($proz -lt 10) { 'Red' } elseif ($proz -lt 20) { 'Yellow' } else { 'Green' }
        Write-Host ("    {0}  {1} frei von {2} ({3} %)" -f $_.DeviceID, (Format-Groesse $_.FreeSpace), (Format-Groesse $_.Size), $proz) -ForegroundColor $farbe
    }

    Write-Host ''
    Write-Host '  Programme im Autostart (bremsen den Systemstart):' -ForegroundColor White
    $autostart = @(Get-CimInstance Win32_StartupCommand -ErrorAction SilentlyContinue)
    if ($autostart.Count -eq 0) { Write-Host '    keine gefunden' }
    else { $autostart | ForEach-Object { Write-Host "    - $($_.Name)" } }
    Write-Host '  Abschalten: Task-Manager (Strg+Umschalt+Esc) > Autostart > Rechtsklick > Deaktivieren.' -ForegroundColor Gray

    Write-Host ''
    Write-Host '  Größte Arbeitsspeicher-Verbraucher gerade:' -ForegroundColor White
    Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 8 | ForEach-Object {
        Write-Host ("    {0,-35} {1}" -f $_.ProcessName, (Format-Groesse $_.WorkingSet64))
    }
    Warte-Taste
}

# ----------------------------------------------------------------------------
# 2) Temporäre Dateien und Caches
# ----------------------------------------------------------------------------
function Bereinige-Temp {
    Schreibe-Titel 'Temporäre Dateien und Caches aufräumen'
    Write-Host '  Diese Dateien sind reine Zwischenspeicher. Windows und Programme legen sie bei Bedarf neu an.' -ForegroundColor Gray
    Write-Host '  Tipp: Browser vorher schließen, dann wird mehr frei.' -ForegroundColor Gray
    Write-Host ''

    $ziele = [ordered]@{
        'Temp-Ordner (Benutzer)'          = @("$env:TEMP")
        'Temp-Ordner (Windows)'           = @("$env:SystemRoot\Temp")
        'Miniaturansichten-Cache'         = @("$env:LOCALAPPDATA\Microsoft\Windows\Explorer\thumbcache_*.db")
        'Absturzberichte'                 = @("$env:LOCALAPPDATA\CrashDumps", "$env:ProgramData\Microsoft\Windows\WER\ReportArchive", "$env:ProgramData\Microsoft\Windows\WER\ReportQueue")
        'Windows-Update-Downloads'        = @("$env:SystemRoot\SoftwareDistribution\Download")
        'Übermittlungsoptimierung'        = @("$env:SystemRoot\ServiceProfiles\NetworkService\AppData\Local\Microsoft\Windows\DeliveryOptimization\Cache")
        'Chrome-Cache'                    = @("$env:LOCALAPPDATA\Google\Chrome\User Data\*\Cache", "$env:LOCALAPPDATA\Google\Chrome\User Data\*\Code Cache")
        'Edge-Cache'                      = @("$env:LOCALAPPDATA\Microsoft\Edge\User Data\*\Cache", "$env:LOCALAPPDATA\Microsoft\Edge\User Data\*\Code Cache")
        'Firefox-Cache'                   = @("$env:LOCALAPPDATA\Mozilla\Firefox\Profiles\*\cache2")
        'Teams-Cache (klassisch)'         = @("$env:APPDATA\Microsoft\Teams\Cache", "$env:APPDATA\Microsoft\Teams\Service Worker\CacheStorage")
    }

    # Größe ermitteln
    $uebersicht = foreach ($name in $ziele.Keys) {
        $bytes = 0
        foreach ($muster in $ziele[$name]) {
            Get-Item -Path $muster -Force -ErrorAction SilentlyContinue | ForEach-Object {
                if ($_.PSIsContainer) {
                    $bytes += (Get-ChildItem -LiteralPath $_.FullName -Recurse -Force -File -ErrorAction SilentlyContinue |
                               Measure-Object Length -Sum).Sum
                } else { $bytes += $_.Length }
            }
        }
        [pscustomobject]@{ Bereich = $name; Bytes = [long]$bytes; Groesse = (Format-Groesse $bytes) }
    }
    $uebersicht | Format-Table Bereich, Groesse -AutoSize | Out-Host
    $gesamt = ($uebersicht | Measure-Object Bytes -Sum).Sum
    Write-Host ("  Zusammen etwa {0}." -f (Format-Groesse $gesamt)) -ForegroundColor Yellow

    $papierkorb = Frage-JaNein '  Soll zusätzlich der Papierkorb geleert werden?'
    if (-not (Frage-JaNein '  Jetzt aufräumen?' $true)) { Write-Host '  Abgebrochen.'; Warte-Taste; return }

    if (-not $Script:IstAdmin) {
        Write-Host '  Ohne Adminrechte werden Windows-Ordner übersprungen.' -ForegroundColor Yellow
    } else {
        Stop-Service wuauserv -Force -ErrorAction SilentlyContinue   # Update-Dienst kurz anhalten
    }

    $frei = 0
    foreach ($name in $ziele.Keys) {
        foreach ($muster in $ziele[$name]) {
            Get-Item -Path $muster -Force -ErrorAction SilentlyContinue | ForEach-Object {
                $dateien = if ($_.PSIsContainer) {
                    Get-ChildItem -LiteralPath $_.FullName -Recurse -Force -File -ErrorAction SilentlyContinue
                } else { $_ }
                foreach ($d in $dateien) {
                    $laenge = $d.Length
                    try { Remove-Item -LiteralPath $d.FullName -Force -ErrorAction Stop; $frei += $laenge } catch { }  # gesperrte Dateien überspringen
                }
                if ($_.PSIsContainer) {
                    # leere Unterordner entfernen, den Ordner selbst behalten
                    Get-ChildItem -LiteralPath $_.FullName -Recurse -Force -Directory -ErrorAction SilentlyContinue |
                        Sort-Object { $_.FullName.Length } -Descending |
                        ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue }
                }
            }
        }
    }
    if ($Script:IstAdmin) { Start-Service wuauserv -ErrorAction SilentlyContinue }

    if ($papierkorb) {
        try { Clear-RecycleBin -Force -ErrorAction Stop; Write-Host '  Papierkorb geleert.' -ForegroundColor Green }
        catch { Write-Host '  Papierkorb war schon leer.' -ForegroundColor Gray }
    }
    Write-Host ("  Fertig. Freigegeben: {0} (gerade benutzte Dateien wurden übersprungen)." -f (Format-Groesse $frei)) -ForegroundColor Green
    Warte-Taste
}

# ----------------------------------------------------------------------------
# 3) Große, lange nicht genutzte Dateien
# ----------------------------------------------------------------------------
function Finde-AlteGrosseDateien {
    Schreibe-Titel 'Große, lange nicht genutzte Dateien'
    $ordner = Waehle-Suchordner
    $minMB  = Frage-Zahl '  Ab welcher Größe in MB?' 100
    $tage   = Frage-Zahl '  Seit wie vielen Tagen nicht mehr benutzt?' 365
    $grenze = (Get-Date).AddDays(-$tage)

    $liste = Hole-Dateien $ordner ($minMB * 1MB) | ForEach-Object {
        $zuletzt = Letzte-Nutzung $_
        if ($zuletzt -lt $grenze) {
            [pscustomobject]@{
                Name           = $_.Name
                Groesse        = Format-Groesse $_.Length
                'Zuletzt benutzt' = $zuletzt.ToString('yyyy-MM-dd')
                'Tage ungenutzt'  = [int]((Get-Date) - $zuletzt).TotalDays
                Ordner         = $_.DirectoryName
                Bytes          = $_.Length
                Pfad           = $_.FullName
            }
        }
    } | Sort-Object Bytes -Descending

    $liste = @($liste)
    $summe = ($liste | Measure-Object Bytes -Sum).Sum
    Write-Host ("  Gefunden: {0} Datei(en), zusammen {1}." -f $liste.Count, (Format-Groesse $summe)) -ForegroundColor Yellow
    if ($liste.Count -gt 0) { Speichere-Bericht $liste 'Alte-grosse-Dateien' }
    Auswahl-UndPapierkorb $liste "Große Dateien, seit $tage Tagen ungenutzt - zum Löschen markieren"
    Warte-Taste
}

# ----------------------------------------------------------------------------
# 4) Alle lange nicht genutzten Dateien (nach Ordner zusammengefasst)
# ----------------------------------------------------------------------------
function Finde-UngenutzteOrdner {
    Schreibe-Titel 'Lange nicht genutzte Dateien - welche Ordner sind betroffen?'
    $ordner = Waehle-Suchordner
    $tage   = Frage-Zahl '  Seit wie vielen Tagen nicht mehr benutzt?' 730
    $grenze = (Get-Date).AddDays(-$tage)

    $alt = @(Hole-Dateien $ordner 0 | Where-Object { (Letzte-Nutzung $_) -lt $grenze })
    if ($alt.Count -eq 0) { Write-Host '  Keine passenden Dateien gefunden.' -ForegroundColor Green; Warte-Taste; return }

    $gruppen = $alt | Group-Object DirectoryName | ForEach-Object {
        $b = ($_.Group | Measure-Object Length -Sum).Sum
        [pscustomobject]@{ Ordner = $_.Name; Dateien = $_.Count; Groesse = Format-Groesse $b; Bytes = $b }
    } | Sort-Object Bytes -Descending

    Write-Host ("  {0} Datei(en) in {1} Ordnern, zusammen {2}." -f $alt.Count, @($gruppen).Count,
        (Format-Groesse (($alt | Measure-Object Length -Sum).Sum))) -ForegroundColor Yellow
    Write-Host '  Die 15 größten Ordner:' -ForegroundColor White
    $gruppen | Select-Object -First 15 | Format-Table Groesse, Dateien, Ordner -AutoSize | Out-Host
    Speichere-Bericht $gruppen 'Ungenutzte-Ordner'

    if (Frage-JaNein '  Einzelne Dateien daraus zum Löschen auswählen?') {
        $liste = $alt | Sort-Object Length -Descending | ForEach-Object {
            $z = Letzte-Nutzung $_
            [pscustomobject]@{
                Name = $_.Name; Groesse = Format-Groesse $_.Length
                'Zuletzt benutzt' = $z.ToString('yyyy-MM-dd'); Ordner = $_.DirectoryName
                Bytes = $_.Length; Pfad = $_.FullName
            }
        }
        Auswahl-UndPapierkorb $liste "Seit $tage Tagen ungenutzt - zum Löschen markieren"
    }
    Warte-Taste
}

# ----------------------------------------------------------------------------
# 5) Doppelte Dateien
# ----------------------------------------------------------------------------
function Finde-Duplikate {
    Schreibe-Titel 'Doppelte Dateien finden'
    $ordner = Waehle-Suchordner
    $minMB  = Frage-Zahl '  Nur Dateien ab wie vielen MB prüfen?' 1

    $dateien = @(Hole-Dateien $ordner ($minMB * 1MB))
    Write-Host "  $($dateien.Count) Dateien werden verglichen ..." -ForegroundColor Gray

    # Erst nach Größe gruppieren (schnell), nur bei gleicher Größe den Inhalt vergleichen
    $kandidaten = $dateien | Group-Object Length | Where-Object Count -gt 1 | ForEach-Object Group
    $i = 0; $n = @($kandidaten).Count
    $mitHash = foreach ($d in $kandidaten) {
        $i++
        Write-Progress -Activity 'Vergleiche Inhalte' -Status $d.Name -PercentComplete (100 * $i / [math]::Max($n, 1))
        $h = Get-FileHash -LiteralPath $d.FullName -Algorithm SHA256 -ErrorAction SilentlyContinue
        if ($h) { [pscustomobject]@{ Datei = $d; Hash = $h.Hash } }
    }
    Write-Progress -Activity 'Vergleiche Inhalte' -Completed

    $gruppen = @($mitHash | Group-Object Hash | Where-Object Count -gt 1)
    if ($gruppen.Count -eq 0) { Write-Host '  Keine doppelten Dateien gefunden.' -ForegroundColor Green; Warte-Taste; return }

    $gruppenNr = 0
    $liste = foreach ($g in $gruppen) {
        $gruppenNr++
        # Die älteste Datei gilt als "Original", die anderen als Kopie
        $sortiert = $g.Group | Sort-Object { $_.Datei.CreationTime }
        $erste = $true
        foreach ($e in $sortiert) {
            [pscustomobject]@{
                Gruppe  = $gruppenNr
                Rolle   = if ($erste) { 'Original (behalten)' } else { 'Kopie' }
                Name    = $e.Datei.Name
                Groesse = Format-Groesse $e.Datei.Length
                Ordner  = $e.Datei.DirectoryName
                Bytes   = $e.Datei.Length
                Pfad    = $e.Datei.FullName
            }
            $erste = $false
        }
    }
    $verschwendet = ($liste | Where-Object Rolle -eq 'Kopie' | Measure-Object Bytes -Sum).Sum
    Write-Host ("  {0} Gruppen doppelter Dateien. Durch Kopien belegt: {1}." -f $gruppen.Count, (Format-Groesse $verschwendet)) -ForegroundColor Yellow
    Speichere-Bericht $liste 'Doppelte-Dateien'
    Write-Host '  Tipp: In jeder Gruppe nur die Kopien markieren, nie alle Dateien einer Gruppe.' -ForegroundColor Gray
    Auswahl-UndPapierkorb $liste 'Doppelte Dateien - nur KOPIEN markieren'
    Warte-Taste
}

# ----------------------------------------------------------------------------
# 6) Downloads-Ordner
# ----------------------------------------------------------------------------
function Bereinige-Downloads {
    Schreibe-Titel 'Downloads-Ordner aufräumen'
    $downloads = (New-Object -ComObject Shell.Application).Namespace('shell:Downloads').Self.Path
    if (-not $downloads) { $downloads = Join-Path $env:USERPROFILE 'Downloads' }
    $tage = Frage-Zahl '  Dateien älter als wie viele Tage anzeigen?' 90
    $grenze = (Get-Date).AddDays(-$tage)

    $liste = Get-ChildItem -LiteralPath $downloads -File -Recurse -Force -ErrorAction SilentlyContinue |
        Where-Object { (Letzte-Nutzung $_) -lt $grenze } |
        Sort-Object Length -Descending | ForEach-Object {
            [pscustomobject]@{
                Name = $_.Name; Groesse = Format-Groesse $_.Length; Typ = $_.Extension
                'Zuletzt benutzt' = (Letzte-Nutzung $_).ToString('yyyy-MM-dd')
                Bytes = $_.Length; Pfad = $_.FullName
            }
        }
    $liste = @($liste)
    Write-Host ("  {0} alte Datei(en) im Downloads-Ordner, zusammen {1}." -f $liste.Count,
        (Format-Groesse (($liste | Measure-Object Bytes -Sum).Sum))) -ForegroundColor Yellow
    Write-Host '  Installationsdateien (.exe, .msi) und ZIP-Archive werden meist nicht mehr gebraucht.' -ForegroundColor Gray
    Auswahl-UndPapierkorb $liste "Downloads älter als $tage Tage - zum Löschen markieren"
    Warte-Taste
}

# ----------------------------------------------------------------------------
# 7) Treiber aktualisieren (über Windows Update)
# ----------------------------------------------------------------------------
function Aktualisiere-Treiber {
    Schreibe-Titel 'Treiber aktualisieren'
    if (-not (Pruefe-Admin 'Treiber aktualisieren')) { Warte-Taste; return }

    Write-Host '  Geräte mit Problemen (Geräte-Manager):' -ForegroundColor White
    $problem = @(Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue | Where-Object { $_.Status -in 'Error', 'Degraded', 'Unknown' })
    if ($problem.Count -eq 0) { Write-Host '    keine - alles in Ordnung' -ForegroundColor Green }
    else { $problem | ForEach-Object { Write-Host "    - $($_.FriendlyName) [$($_.Status)]" -ForegroundColor Yellow } }

    Write-Host ''
    Write-Host '  Suche bei Microsoft (Windows Update) nach neueren Treibern ...' -ForegroundColor Gray
    try {
        $sitzung  = New-Object -ComObject Microsoft.Update.Session
        $sucher   = $sitzung.CreateUpdateSearcher()
        $sucher.ServiceID = '7971f918-a847-4430-9279-4a52d1efe18d'   # Microsoft Update
        $sucher.SearchScope = 1                                      # nur Computer
        $sucher.ServerSelection = 3
        $ergebnis = $sucher.Search("IsInstalled=0 and Type='Driver' and IsHidden=0")
    } catch {
        Write-Host "  Suche fehlgeschlagen: $($_.Exception.Message)" -ForegroundColor Red
        Write-Host '  Alternative: Einstellungen > Windows Update > Erweiterte Optionen > Optionale Updates.' -ForegroundColor Yellow
        Warte-Taste; return
    }

    if ($ergebnis.Updates.Count -eq 0) {
        Write-Host '  Alle Treiber sind laut Windows Update aktuell.' -ForegroundColor Green
    } else {
        Write-Host "  $($ergebnis.Updates.Count) Treiber-Update(s) gefunden:" -ForegroundColor Yellow
        for ($k = 0; $k -lt $ergebnis.Updates.Count; $k++) {
            Write-Host ("    {0}. {1}" -f ($k + 1), $ergebnis.Updates.Item($k).Title)
        }
        if (Frage-JaNein '  Alle installieren?' $true) {
            Erstelle-Wiederherstellungspunkt 'PC-Aufraeumer: vor Treiber-Update'
            $paket = New-Object -ComObject Microsoft.Update.UpdateColl
            for ($k = 0; $k -lt $ergebnis.Updates.Count; $k++) {
                $u = $ergebnis.Updates.Item($k)
                if (-not $u.EulaAccepted) { $u.AcceptEula() }
                [void]$paket.Add($u)
            }
            Write-Host '  Lade herunter ...' -ForegroundColor Gray
            $lader = $sitzung.CreateUpdateDownloader(); $lader.Updates = $paket; [void]$lader.Download()
            Write-Host '  Installiere ...' -ForegroundColor Gray
            $inst = $sitzung.CreateUpdateInstaller(); $inst.Updates = $paket
            $res = $inst.Install()
            $status = @{ 2 = 'erfolgreich'; 3 = 'teilweise erfolgreich'; 4 = 'fehlgeschlagen'; 5 = 'abgebrochen' }
            Write-Host ("  Ergebnis: {0}" -f $status[[int]$res.ResultCode]) -ForegroundColor Green
            if ($res.RebootRequired) { Write-Host '  Bitte den PC neu starten, damit die Treiber aktiv werden.' -ForegroundColor Yellow }
        }
    }

    Write-Host ''
    Write-Host '  Hinweis: Grafikkarten-Treiber sind bei Nvidia/AMD/Intel oft neuer als bei Windows Update.' -ForegroundColor Gray
    Write-Host '  Dafür am besten das Hersteller-Tool nutzen (z. B. Intel Driver & Support Assistant).' -ForegroundColor Gray
    Warte-Taste
}

# ----------------------------------------------------------------------------
# 8) Programme aktualisieren (winget)
# ----------------------------------------------------------------------------
function Aktualisiere-Programme {
    Schreibe-Titel 'Programme aktualisieren'
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
        Write-Host '  "winget" ist nicht vorhanden. Bitte im Microsoft Store "App-Installer" installieren/aktualisieren.' -ForegroundColor Yellow
        Warte-Taste; return
    }
    Write-Host '  Verfügbare Updates:' -ForegroundColor White
    winget upgrade --accept-source-agreements
    Write-Host ''
    if (Frage-JaNein '  Alle angezeigten Programme jetzt aktualisieren?') {
        winget upgrade --all --silent --accept-source-agreements --accept-package-agreements
        Write-Host '  Fertig.' -ForegroundColor Green
    }
    Warte-Taste
}

# ----------------------------------------------------------------------------
# 9) Systemwartung
# ----------------------------------------------------------------------------
function Systemwartung {
    Schreibe-Titel 'Systemwartung (Windows reparieren und Laufwerke optimieren)'
    if (-not (Pruefe-Admin 'Systemwartung')) { Warte-Taste; return }
    Write-Host '  Das dauert 15-45 Minuten. Der PC kann dabei normal weiter benutzt werden.' -ForegroundColor Gray
    if (-not (Frage-JaNein '  Starten?' $true)) { return }

    Erstelle-Wiederherstellungspunkt 'PC-Aufraeumer: vor Systemwartung'

    Write-Host ''
    Write-Host '  [1/4] Windows-Komponentenspeicher prüfen und reparieren (DISM) ...' -ForegroundColor White
    DISM.exe /Online /Cleanup-Image /RestoreHealth

    Write-Host ''
    Write-Host '  [2/4] Systemdateien prüfen (SFC) ...' -ForegroundColor White
    sfc.exe /scannow

    Write-Host ''
    Write-Host '  [3/4] Alte Update-Reste entfernen (DISM StartComponentCleanup) ...' -ForegroundColor White
    DISM.exe /Online /Cleanup-Image /StartComponentCleanup

    Write-Host ''
    Write-Host '  [4/4] Laufwerke optimieren (SSD: TRIM, Festplatte: Defragmentieren) ...' -ForegroundColor White
    Get-Volume | Where-Object { $_.DriveLetter -and $_.DriveType -eq 'Fixed' -and $_.FileSystem -eq 'NTFS' } | ForEach-Object {
        Write-Host "    Laufwerk $($_.DriveLetter): ..."
        try { Optimize-Volume -DriveLetter $_.DriveLetter -ErrorAction Stop; Write-Host '    ok' -ForegroundColor Green }
        catch { Write-Host "    übersprungen: $($_.Exception.Message)" -ForegroundColor Yellow }
    }

    Write-Host ''
    Write-Host '  Systemwartung abgeschlossen. Ein Neustart ist empfehlenswert.' -ForegroundColor Green
    Warte-Taste
}

# ----------------------------------------------------------------------------
# 10) Alles nacheinander (Schnell-Durchgang)
# ----------------------------------------------------------------------------
function Alles-Nacheinander {
    Bereinige-Temp
    Bereinige-Downloads
    Finde-AlteGrosseDateien
    Aktualisiere-Treiber
    Aktualisiere-Programme
}

# ----------------------------------------------------------------------------
# Hauptmenü
# ----------------------------------------------------------------------------
while ($true) {
    Clear-Host
    Write-Host ''
    Write-Host '   PC-AUFRÄUMER' -ForegroundColor Cyan
    if ($Script:IstAdmin) { Write-Host '   (läuft mit Administratorrechten)' -ForegroundColor Green }
    else { Write-Host '   (ohne Adminrechte - Treiber und Wartung nicht verfügbar)' -ForegroundColor Yellow }
    Write-Host ''
    Write-Host '   1  Systemübersicht (Speicherplatz, Autostart, Arbeitsspeicher)'
    Write-Host '   2  Temporäre Dateien und Caches aufräumen'
    Write-Host '   3  Große, lange nicht genutzte Dateien finden'
    Write-Host '   4  Lange nicht genutzte Dateien nach Ordnern'
    Write-Host '   5  Doppelte Dateien finden'
    Write-Host '   6  Downloads-Ordner aufräumen'
    Write-Host '   7  Treiber aktualisieren'
    Write-Host '   8  Programme aktualisieren'
    Write-Host '   9  Systemwartung (Reparatur + Laufwerke optimieren)'
    Write-Host '  10  Schnell-Durchgang (2, 6, 3, 7, 8 nacheinander)'
    Write-Host '   0  Beenden'
    Write-Host ''
    Write-Host '   Eigene Dateien werden nie ohne deine Auswahl gelöscht - und nur in den Papierkorb.' -ForegroundColor Gray
    Write-Host ''
    switch (Read-Host '   Auswahl') {
        '1'  { Zeige-Uebersicht }
        '2'  { Bereinige-Temp }
        '3'  { Finde-AlteGrosseDateien }
        '4'  { Finde-UngenutzteOrdner }
        '5'  { Finde-Duplikate }
        '6'  { Bereinige-Downloads }
        '7'  { Aktualisiere-Treiber }
        '8'  { Aktualisiere-Programme }
        '9'  { Systemwartung }
        '10' { Alles-Nacheinander }
        '0'  { return }
        default { }
    }
}
