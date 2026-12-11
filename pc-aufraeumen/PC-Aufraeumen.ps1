#Requires -Version 5.1
<#
    PC-Aufräumer für Windows 11 - Fensterversion (Entwurf)
    -------------------------------------------------------
    Start: Doppelklick auf "PC-Aufraeumen-starten.bat" (fragt nach Admin-Rechten).

    Sicherheitsprinzip:
      * Eigene Dateien werden nur gelöscht, wenn du sie markierst - und nur in den Papierkorb.
      * Von doppelten Dateien bleibt immer mindestens ein Exemplar.
      * Vor Treiber-Updates und Systemwartung wird ein Wiederherstellungspunkt angelegt.

    Parameter:
      -Konsole   Konsolenfenster sichtbar lassen (zum Testen / Fehlersuche)
      -NurXaml   nur die Oberflächenbeschreibung als Datei ausgeben (Entwicklung)
#>
param(
    [switch]$Konsole,
    [string]$NurXaml
)

$ErrorActionPreference = 'Continue'

# ============================================================================
# Gemeinsamer Code: läuft im Hauptfenster UND in Hintergrund-Aufgaben
# ============================================================================
$Script:GemeinsamerCode = @'
$Ausschluesse = @(
    "$env:SystemRoot", "$env:ProgramFiles", "${env:ProgramFiles(x86)}", "$env:ProgramData",
    "$env:USERPROFILE\AppData"
) | Where-Object { $_ } | ForEach-Object { $_.TrimEnd('\') + '\' }

function Format-Groesse([double]$Bytes) {
    if ($Bytes -ge 1GB) { return '{0:N2} GB' -f ($Bytes / 1GB) }
    if ($Bytes -ge 1MB) { return '{0:N1} MB' -f ($Bytes / 1MB) }
    if ($Bytes -ge 1KB) { return '{0:N0} KB' -f ($Bytes / 1KB) }
    return ('{0:N0} Bytes' -f $Bytes)
}

# Letzte Nutzung = jüngstes Datum aus "geändert" und "zuletzt geöffnet"
function Letzte-Nutzung($Datei) {
    if ($Datei.LastAccessTime -gt $Datei.LastWriteTime) { return $Datei.LastAccessTime }
    return $Datei.LastWriteTime
}

function Ist-Ausgeschlossen([string]$Pfad) {
    foreach ($a in $Ausschluesse) {
        if ($Pfad.StartsWith($a, [StringComparison]::OrdinalIgnoreCase)) { return $true }
    }
    return $false
}

# Durchsucht einen Ordner rekursiv. Überspringt Systemordner, Verknüpfungen (Junctions)
# und OneDrive-Dateien, die nur online liegen.
function Hole-Dateien([string]$Ordner, [long]$MinBytes) {
    $stapel = New-Object 'System.Collections.Generic.Stack[string]'
    $stapel.Push($Ordner)
    $anzahl = 0
    $ohne = [IO.FileAttributes]::System -bor [IO.FileAttributes]::Offline -bor [IO.FileAttributes]::ReparsePoint
    while ($stapel.Count -gt 0) {
        $pfad = $stapel.Pop()
        try {
            $di = New-Object IO.DirectoryInfo $pfad
            foreach ($u in $di.EnumerateDirectories()) {
                if ($u.Attributes -band ([IO.FileAttributes]::ReparsePoint -bor [IO.FileAttributes]::System)) { continue }
                if (Ist-Ausgeschlossen ($u.FullName + '\')) { continue }
                $stapel.Push($u.FullName)
            }
            foreach ($f in $di.EnumerateFiles()) {
                $anzahl++
                if ($anzahl % 2000 -eq 0) { $Sync.Status = "$anzahl Dateien geprüft ..." }
                if ($f.Length -lt $MinBytes) { continue }
                if ($f.Attributes -band $ohne) { continue }
                if ([int]$f.Attributes -band 0x400000) { continue }   # OneDrive: "nur online"
                $f
            }
        } catch { }   # kein Zugriff -> Ordner überspringen
    }
}

function Neuer-Eintrag($Datei) {
    $z = Letzte-Nutzung $Datei
    $e = New-Object PCA.DateiEintrag
    $e.Name    = $Datei.Name
    $e.Bytes   = $Datei.Length
    $e.Groesse = Format-Groesse $Datei.Length
    $e.Zuletzt = $z.ToString('yyyy-MM-dd')
    $e.Tage    = [int]((Get-Date) - $z).TotalDays
    $e.Ordner  = $Datei.DirectoryName
    $e.Pfad    = $Datei.FullName
    $e
}

function Log([string]$Text) { [void]$Sync.Log.Add($Text) }

function Neuer-Wiederherstellungspunkt([string]$Beschreibung) {
    $Sync.Status = 'Lege Wiederherstellungspunkt an ...'
    try {
        Enable-ComputerRestore -Drive "$env:SystemDrive\" -ErrorAction SilentlyContinue
        Checkpoint-Computer -Description $Beschreibung -RestorePointType MODIFY_SETTINGS -ErrorAction Stop
        Log 'Wiederherstellungspunkt erstellt.'
    } catch {
        # Windows erlaubt standardmäßig nur einen Punkt pro 24 Stunden - kein Problem.
        Log "Hinweis: kein neuer Wiederherstellungspunkt ($($_.Exception.Message))"
    }
}

# Startet ein Windows-Programm und schreibt dessen Ausgabe ins Protokoll.
# Fortschrittszeilen (z. B. "45 %") landen in der Statuszeile statt im Protokoll.
function Lauf([string]$Programm, [string[]]$Argumente, [Text.Encoding]$Kodierung) {
    $alt = $null
    try { $alt = [Console]::OutputEncoding; if ($Kodierung) { [Console]::OutputEncoding = $Kodierung } } catch { }
    try {
        & $Programm @Argumente 2>&1 | ForEach-Object {
            $z = ("$_" -replace "`0", '').Trim()
            if (-not $z) { return }
            if ($z -match '^[-\\|/]$' -or $z -match '[█▒]') { return }        # Ladeanimationen
            if ($z -match '\d{1,3}([.,]\d)?\s?%' -and $z.Length -lt 90) { $Sync.Status = $z; return }
            Log $z
        }
        return $LASTEXITCODE
    } finally {
        try { if ($alt) { [Console]::OutputEncoding = $alt } } catch { }
    }
}
'@

# Datenklassen für die Listen (Häkchen-Spalten brauchen echte Eigenschaften)
$Script:Klassen = @'
using System;
using System.Runtime.InteropServices;
namespace PCA {
    public class DateiEintrag {
        public bool Auswahl { get; set; }
        public string Name { get; set; }
        public string Groesse { get; set; }
        public long Bytes { get; set; }
        public string Zuletzt { get; set; }
        public int Tage { get; set; }
        public string Ordner { get; set; }
        public string Pfad { get; set; }
        public int Gruppe { get; set; }
        public string Rolle { get; set; }
        public int Dateien { get; set; }
    }
    public class Bereich {
        public bool Auswahl { get; set; }
        public string Name { get; set; }
        public string Groesse { get; set; }
        public long Bytes { get; set; }
        public string[] Muster { get; set; }
        public bool BrauchtAdmin { get; set; }
    }
    public class WuEintrag {
        public bool Auswahl { get; set; }
        public string Titel { get; set; }
        public string Id { get; set; }
        public string Groesse { get; set; }
    }
    public static class Konsole {
        [DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow();
        [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
    }
}
'@

# ============================================================================
# Oberfläche (XAML)
# ============================================================================
function Xaml-Kopf([string]$Titel, [string]$Text) {
@"
<StackPanel Grid.Row='0' Margin='0,0,0,16'>
  <TextBlock Text='$Titel' FontSize='26' FontWeight='SemiBold'/>
  <TextBlock Text='$Text' Foreground='#A3A7B3' TextWrapping='Wrap' Margin='0,4,0,0'/>
</StackPanel>
"@
}

function Xaml-Feld([string]$Name, [string]$Beschriftung, [string]$Wert, [int]$Breite) {
@"
<StackPanel Margin='0,0,16,0'>
  <TextBlock Text='$Beschriftung' Foreground='#A3A7B3' Margin='0,0,0,4'/>
  <TextBox x:Name='$Name' Text='$Wert' Width='$Breite'/>
</StackPanel>
"@
}

# Erzeugt eine Seite mit Suchoptionen, Ergebnisliste und Aktionsknöpfen
function Xaml-Dateiseite {
    param([string]$P, [string]$Titel, [string]$Text, [switch]$MitOrdner, [string]$MinMB,
          [string]$Tage, [switch]$Duplikate, [switch]$OrdnerModus)

    $optionen = ''
    if ($MitOrdner) {
        $optionen += @"
<StackPanel Margin='0,0,16,0'>
  <TextBlock Text='Suchen in' Foreground='#A3A7B3' Margin='0,0,0,4'/>
  <StackPanel Orientation='Horizontal'>
    <TextBox x:Name='${P}Ordner' Width='340'/>
    <Button x:Name='${P}Waehlen' Content='Ändern …' Margin='6,0,0,0'/>
  </StackPanel>
</StackPanel>
"@
    }
    if ($MinMB) { $optionen += Xaml-Feld "${P}MinMB" 'Mindestgröße (MB)' $MinMB 110 }
    if ($Tage)  { $optionen += Xaml-Feld "${P}Tage" 'Ungenutzt seit (Tagen)' $Tage 140 }

    $spalten = ''
    if (-not $OrdnerModus) {
        $spalten += @"
<DataGridTemplateColumn Header='' Width='44'>
  <DataGridTemplateColumn.CellTemplate><DataTemplate>
    <CheckBox IsChecked='{Binding Auswahl, Mode=TwoWay, UpdateSourceTrigger=PropertyChanged}' HorizontalAlignment='Center' VerticalAlignment='Center'/>
  </DataTemplate></DataGridTemplateColumn.CellTemplate>
</DataGridTemplateColumn>
"@
    }
    if ($Duplikate) {
        $spalten += "<DataGridTextColumn Header='Gruppe' Binding='{Binding Gruppe}' Width='70' IsReadOnly='True'/>"
        $spalten += "<DataGridTextColumn Header='Rolle' Binding='{Binding Rolle}' Width='150' IsReadOnly='True'/>"
    }
    if ($OrdnerModus) {
        $spalten += "<DataGridTextColumn Header='Größe' Binding='{Binding Groesse}' SortMemberPath='Bytes' Width='110' IsReadOnly='True'/>"
        $spalten += "<DataGridTextColumn Header='Dateien' Binding='{Binding Dateien}' Width='90' IsReadOnly='True'/>"
        $spalten += "<DataGridTextColumn Header='Ordner' Binding='{Binding Ordner}' Width='*' IsReadOnly='True'/>"
    } else {
        $spalten += "<DataGridTextColumn Header='Name' Binding='{Binding Name}' Width='2*' IsReadOnly='True'/>"
        $spalten += "<DataGridTextColumn Header='Größe' Binding='{Binding Groesse}' SortMemberPath='Bytes' Width='100' IsReadOnly='True'/>"
        if (-not $Duplikate) {
            $spalten += "<DataGridTextColumn Header='Zuletzt benutzt' Binding='{Binding Zuletzt}' Width='130' IsReadOnly='True'/>"
        }
        $spalten += "<DataGridTextColumn Header='Ordner' Binding='{Binding Ordner}' Width='3*' IsReadOnly='True'/>"
    }

    $knoepfe = if ($OrdnerModus) {
        "<Button x:Name='${P}Zeigen' Content='Ordner öffnen'/><Button x:Name='${P}Bericht' Content='Bericht speichern'/>"
    } else {
        "<Button x:Name='${P}Alle' Content='Alle markieren'/><Button x:Name='${P}Keine' Content='Keine'/>" +
        "<Button x:Name='${P}Zeigen' Content='Im Explorer zeigen'/><Button x:Name='${P}Bericht' Content='Bericht speichern'/>" +
        "<Button x:Name='${P}Loeschen' Content='Markierte in den Papierkorb' Style='{StaticResource Gefahr}' Margin='12,0,0,0'/>"
    }

@"
<Grid x:Name='S_$P' Visibility='Collapsed'>
  <Grid.RowDefinitions><RowDefinition Height='Auto'/><RowDefinition Height='Auto'/><RowDefinition Height='*'/><RowDefinition Height='Auto'/></Grid.RowDefinitions>
  $(Xaml-Kopf $Titel $Text)
  <Border Grid.Row='1' Style='{StaticResource Karte}'>
    <WrapPanel VerticalAlignment='Bottom'>
      $optionen
      <Button x:Name='${P}Suchen' Content='Suchen' Style='{StaticResource Haupt}' VerticalAlignment='Bottom'/>
    </WrapPanel>
  </Border>
  <DataGrid x:Name='${P}Liste' Grid.Row='2'>
    <DataGrid.Columns>$spalten</DataGrid.Columns>
  </DataGrid>
  <DockPanel Grid.Row='3' Margin='0,12,0,0'>
    <StackPanel Orientation='Horizontal' DockPanel.Dock='Right'>$knoepfe</StackPanel>
    <TextBlock x:Name='${P}Info' Foreground='#A3A7B3' VerticalAlignment='Center' TextWrapping='Wrap'/>
  </DockPanel>
</Grid>
"@
}

$Script:Xaml = @"
<Window xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation'
        xmlns:x='http://schemas.microsoft.com/winfx/2006/xaml'
        Title='PC-Aufräumer' Width='1200' Height='780' MinWidth='980' MinHeight='620'
        WindowStartupLocation='CenterScreen' Background='#17181D' Foreground='#E7E8EC'
        FontFamily='Segoe UI' FontSize='14'>
<Window.Resources>
  <Style TargetType='Button'>
    <Setter Property='Foreground' Value='#E7E8EC'/>
    <Setter Property='Background' Value='#2C2F38'/>
    <Setter Property='Padding' Value='14,7'/>
    <Setter Property='Margin' Value='0,0,8,0'/>
    <Setter Property='Cursor' Value='Hand'/>
    <Setter Property='Template'>
      <Setter.Value>
        <ControlTemplate TargetType='Button'>
          <Border x:Name='b' Background='{TemplateBinding Background}' CornerRadius='6' Padding='{TemplateBinding Padding}'>
            <ContentPresenter HorizontalAlignment='Center' VerticalAlignment='Center'/>
          </Border>
          <ControlTemplate.Triggers>
            <Trigger Property='IsMouseOver' Value='True'><Setter TargetName='b' Property='Opacity' Value='0.82'/></Trigger>
            <Trigger Property='IsEnabled' Value='False'><Setter TargetName='b' Property='Opacity' Value='0.4'/></Trigger>
          </ControlTemplate.Triggers>
        </ControlTemplate>
      </Setter.Value>
    </Setter>
  </Style>
  <Style x:Key='Haupt' TargetType='Button' BasedOn='{StaticResource {x:Type Button}}'>
    <Setter Property='Background' Value='#3B82F6'/>
    <Setter Property='Foreground' Value='White'/>
  </Style>
  <Style x:Key='Gefahr' TargetType='Button' BasedOn='{StaticResource {x:Type Button}}'>
    <Setter Property='Background' Value='#B4232A'/>
    <Setter Property='Foreground' Value='White'/>
  </Style>
  <Style x:Key='Nav' TargetType='RadioButton'>
    <Setter Property='Foreground' Value='#C9CCD5'/>
    <Setter Property='Cursor' Value='Hand'/>
    <Setter Property='GroupName' Value='nav'/>
    <Setter Property='Template'>
      <Setter.Value>
        <ControlTemplate TargetType='RadioButton'>
          <Border x:Name='b' Background='Transparent' CornerRadius='6' Padding='14,9' Margin='10,1'>
            <ContentPresenter/>
          </Border>
          <ControlTemplate.Triggers>
            <Trigger Property='IsMouseOver' Value='True'><Setter TargetName='b' Property='Background' Value='#262932'/></Trigger>
            <Trigger Property='IsChecked' Value='True'><Setter TargetName='b' Property='Background' Value='#2D3A55'/></Trigger>
          </ControlTemplate.Triggers>
        </ControlTemplate>
      </Setter.Value>
    </Setter>
  </Style>
  <Style TargetType='TextBox'>
    <Setter Property='Background' Value='#2C2F38'/>
    <Setter Property='Foreground' Value='#E7E8EC'/>
    <Setter Property='BorderBrush' Value='#3A3E4A'/>
    <Setter Property='CaretBrush' Value='White'/>
    <Setter Property='Padding' Value='6,5'/>
  </Style>
  <Style TargetType='CheckBox'>
    <Setter Property='Foreground' Value='#E7E8EC'/>
    <Setter Property='Margin' Value='0,4,16,4'/>
  </Style>
  <Style x:Key='Karte' TargetType='Border'>
    <Setter Property='Background' Value='#22242B'/>
    <Setter Property='CornerRadius' Value='10'/>
    <Setter Property='Padding' Value='18'/>
    <Setter Property='Margin' Value='0,0,0,14'/>
  </Style>
  <Style x:Key='KarteTitel' TargetType='TextBlock'>
    <Setter Property='FontSize' Value='17'/>
    <Setter Property='FontWeight' Value='SemiBold'/>
    <Setter Property='Margin' Value='0,0,0,10'/>
  </Style>
  <Style x:Key='Protokoll' TargetType='TextBox' BasedOn='{StaticResource {x:Type TextBox}}'>
    <Setter Property='Background' Value='#111216'/>
    <Setter Property='FontFamily' Value='Consolas'/>
    <Setter Property='FontSize' Value='13'/>
    <Setter Property='IsReadOnly' Value='True'/>
    <Setter Property='TextWrapping' Value='Wrap'/>
    <Setter Property='VerticalScrollBarVisibility' Value='Auto'/>
  </Style>
  <Style TargetType='DataGrid'>
    <Setter Property='Background' Value='#1C1E24'/>
    <Setter Property='Foreground' Value='#E7E8EC'/>
    <Setter Property='RowBackground' Value='#22242B'/>
    <Setter Property='AlternatingRowBackground' Value='#262932'/>
    <Setter Property='BorderBrush' Value='#30333C'/>
    <Setter Property='GridLinesVisibility' Value='None'/>
    <Setter Property='HeadersVisibility' Value='Column'/>
    <Setter Property='AutoGenerateColumns' Value='False'/>
    <Setter Property='CanUserAddRows' Value='False'/>
    <Setter Property='CanUserDeleteRows' Value='False'/>
    <Setter Property='SelectionMode' Value='Single'/>
    <Setter Property='RowHeight' Value='30'/>
  </Style>
  <Style TargetType='DataGridColumnHeader'>
    <Setter Property='Background' Value='#2C2F38'/>
    <Setter Property='Foreground' Value='#C9CCD5'/>
    <Setter Property='Padding' Value='8,7'/>
    <Setter Property='BorderThickness' Value='0'/>
  </Style>
  <Style TargetType='DataGridCell'>
    <Setter Property='BorderThickness' Value='0'/>
    <Setter Property='VerticalContentAlignment' Value='Center'/>
    <Style.Triggers>
      <Trigger Property='IsSelected' Value='True'>
        <Setter Property='Background' Value='#2D3A55'/>
        <Setter Property='Foreground' Value='White'/>
      </Trigger>
    </Style.Triggers>
  </Style>
  <Style TargetType='ProgressBar'>
    <Setter Property='Foreground' Value='#3B82F6'/>
    <Setter Property='Background' Value='#2C2F38'/>
    <Setter Property='BorderThickness' Value='0'/>
    <Setter Property='Height' Value='8'/>
  </Style>
</Window.Resources>

<Grid>
  <Grid.ColumnDefinitions><ColumnDefinition Width='240'/><ColumnDefinition Width='*'/></Grid.ColumnDefinitions>
  <Grid.RowDefinitions><RowDefinition Height='*'/><RowDefinition Height='Auto'/></Grid.RowDefinitions>

  <!-- Navigation -->
  <Border Grid.Column='0' Grid.Row='0' Background='#1B1C22'>
    <DockPanel>
      <StackPanel DockPanel.Dock='Top' Margin='24,24,24,18'>
        <TextBlock Text='PC-Aufräumer' FontSize='22' FontWeight='SemiBold'/>
        <TextBlock x:Name='AdminHinweis' Foreground='#A3A7B3' FontSize='12' Margin='0,4,0,0' TextWrapping='Wrap'/>
      </StackPanel>
      <TextBlock DockPanel.Dock='Bottom' Margin='24,0,24,18' FontSize='12' Foreground='#7C808C' TextWrapping='Wrap'
                 Text='Eigene Dateien werden nur gelöscht, wenn du sie markierst - und nur in den Papierkorb.'/>
      <StackPanel>
        <RadioButton Style='{StaticResource Nav}' Tag='Ueb'  Content='Übersicht' IsChecked='True'/>
        <RadioButton Style='{StaticResource Nav}' Tag='Temp' Content='Temporäre Dateien'/>
        <RadioButton Style='{StaticResource Nav}' Tag='Alt'  Content='Große, alte Dateien'/>
        <RadioButton Style='{StaticResource Nav}' Tag='Ord'  Content='Ordner-Übersicht'/>
        <RadioButton Style='{StaticResource Nav}' Tag='Dup'  Content='Doppelte Dateien'/>
        <RadioButton Style='{StaticResource Nav}' Tag='Dl'   Content='Downloads'/>
        <RadioButton Style='{StaticResource Nav}' Tag='Tr'   Content='Treiber'/>
        <RadioButton Style='{StaticResource Nav}' Tag='Wg'   Content='Programme'/>
        <RadioButton Style='{StaticResource Nav}' Tag='Wa'   Content='Systemwartung'/>
      </StackPanel>
    </DockPanel>
  </Border>

  <!-- Seiten -->
  <Grid Grid.Column='1' Grid.Row='0' Margin='30,24,30,16'>

    <!-- Übersicht -->
    <ScrollViewer x:Name='S_Ueb' VerticalScrollBarVisibility='Auto'>
      <StackPanel>
        $(Xaml-Kopf 'Übersicht' 'Der Zustand deines PCs auf einen Blick.')
        <UniformGrid Columns='4' >
          <Border Style='{StaticResource Karte}' Margin='0,0,10,14'><StackPanel><TextBlock Text='Windows' Foreground='#A3A7B3'/><TextBlock x:Name='UebWindows' FontSize='15' TextWrapping='Wrap' Margin='0,4,0,0'/></StackPanel></Border>
          <Border Style='{StaticResource Karte}' Margin='0,0,10,14'><StackPanel><TextBlock Text='Prozessor' Foreground='#A3A7B3'/><TextBlock x:Name='UebCpu' FontSize='15' TextWrapping='Wrap' Margin='0,4,0,0'/></StackPanel></Border>
          <Border Style='{StaticResource Karte}' Margin='0,0,10,14'><StackPanel><TextBlock Text='Arbeitsspeicher' Foreground='#A3A7B3'/><TextBlock x:Name='UebRam' FontSize='15' TextWrapping='Wrap' Margin='0,4,0,0'/></StackPanel></Border>
          <Border Style='{StaticResource Karte}' Margin='0,0,0,14'><StackPanel><TextBlock Text='Läuft seit' Foreground='#A3A7B3'/><TextBlock x:Name='UebLaufzeit' FontSize='15' TextWrapping='Wrap' Margin='0,4,0,0'/></StackPanel></Border>
        </UniformGrid>
        <TextBlock x:Name='UebTipp' Foreground='#FACC15' TextWrapping='Wrap' Margin='0,0,0,14' Visibility='Collapsed'/>
        <Border Style='{StaticResource Karte}'>
          <StackPanel><TextBlock Text='Laufwerke' Style='{StaticResource KarteTitel}'/><StackPanel x:Name='UebLaufwerke'/></StackPanel>
        </Border>
        <Grid>
          <Grid.ColumnDefinitions><ColumnDefinition/><ColumnDefinition Width='14'/><ColumnDefinition/></Grid.ColumnDefinitions>
          <Border Grid.Column='0' Style='{StaticResource Karte}'>
            <StackPanel>
              <TextBlock Text='Autostart-Programme' Style='{StaticResource KarteTitel}'/>
              <TextBlock Text='Starten mit Windows und verlangsamen den Start.' Foreground='#A3A7B3' TextWrapping='Wrap' Margin='0,0,0,8'/>
              <TextBlock x:Name='UebAutostart' TextWrapping='Wrap' Margin='0,0,0,12'/>
              <Button x:Name='UebAutostartBtn' Content='Autostart-Apps verwalten' HorizontalAlignment='Left'/>
            </StackPanel>
          </Border>
          <Border Grid.Column='2' Style='{StaticResource Karte}'>
            <StackPanel>
              <TextBlock Text='Größte Arbeitsspeicher-Verbraucher' Style='{StaticResource KarteTitel}'/>
              <TextBlock x:Name='UebProzesse' FontFamily='Consolas' TextWrapping='Wrap'/>
            </StackPanel>
          </Border>
        </Grid>
        <Button x:Name='UebAktualisieren' Content='Aktualisieren' HorizontalAlignment='Left'/>
      </StackPanel>
    </ScrollViewer>

    <!-- Temporäre Dateien -->
    <Grid x:Name='S_Temp' Visibility='Collapsed'>
      <Grid.RowDefinitions><RowDefinition Height='Auto'/><RowDefinition Height='*'/><RowDefinition Height='Auto'/></Grid.RowDefinitions>
      $(Xaml-Kopf 'Temporäre Dateien und Caches' 'Reine Zwischenspeicher - Windows und Programme legen sie bei Bedarf neu an. Tipp: Browser vorher schließen.')
      <DataGrid x:Name='TempListe' Grid.Row='1'>
        <DataGrid.Columns>
          <DataGridTemplateColumn Header='' Width='44'>
            <DataGridTemplateColumn.CellTemplate><DataTemplate>
              <CheckBox IsChecked='{Binding Auswahl, Mode=TwoWay, UpdateSourceTrigger=PropertyChanged}' HorizontalAlignment='Center' VerticalAlignment='Center'/>
            </DataTemplate></DataGridTemplateColumn.CellTemplate>
          </DataGridTemplateColumn>
          <DataGridTextColumn Header='Bereich' Binding='{Binding Name}' Width='*' IsReadOnly='True'/>
          <DataGridTextColumn Header='Größe' Binding='{Binding Groesse}' SortMemberPath='Bytes' Width='140' IsReadOnly='True'/>
        </DataGrid.Columns>
      </DataGrid>
      <DockPanel Grid.Row='2' Margin='0,12,0,0'>
        <StackPanel Orientation='Horizontal' DockPanel.Dock='Right'>
          <CheckBox x:Name='TempPapierkorb' Content='Papierkorb leeren' VerticalAlignment='Center'/>
          <Button x:Name='TempAnalyse' Content='Analysieren'/>
          <Button x:Name='TempLos' Content='Markierte aufräumen' Style='{StaticResource Haupt}' IsEnabled='False'/>
        </StackPanel>
        <TextBlock x:Name='TempInfo' Foreground='#A3A7B3' VerticalAlignment='Center' TextWrapping='Wrap' Text='Auf „Analysieren“ klicken.'/>
      </DockPanel>
    </Grid>

    $(Xaml-Dateiseite -P 'Alt' -Titel 'Große, lange nicht genutzte Dateien' -Text 'Findet große Dateien, die du lange nicht geöffnet oder geändert hast.' -MitOrdner -MinMB '100' -Tage '365')
    $(Xaml-Dateiseite -P 'Ord' -Titel 'Ordner-Übersicht' -Text 'Zeigt, in welchen Ordnern sich lange ungenutzte Dateien sammeln.' -MitOrdner -Tage '730' -OrdnerModus)
    $(Xaml-Dateiseite -P 'Dup' -Titel 'Doppelte Dateien' -Text 'Vergleicht den Inhalt (nicht nur den Namen). Die älteste Datei gilt als Original - markiere nur Kopien.' -MitOrdner -MinMB '1' -Duplikate)
    $(Xaml-Dateiseite -P 'Dl' -Titel 'Downloads' -Text 'Alte Dateien im Downloads-Ordner. Installationsdateien und ZIP-Archive braucht man meist nicht mehr.' -Tage '90')

    <!-- Treiber -->
    <ScrollViewer x:Name='S_Tr' Visibility='Collapsed' VerticalScrollBarVisibility='Auto'>
      <StackPanel>
        $(Xaml-Kopf 'Treiber' 'Grafikkarten werden automatisch erkannt. Alle übrigen Treiber kommen über Windows Update.')
        <Border Style='{StaticResource Karte}'>
          <StackPanel>
            <TextBlock Text='Grafikkarten' Style='{StaticResource KarteTitel}'/>
            <StackPanel x:Name='TrGrafik'/>
            <TextBox x:Name='TrLog' Style='{StaticResource Protokoll}' Height='110' Margin='0,8,0,0' Visibility='Collapsed'/>
          </StackPanel>
        </Border>
        <Border Style='{StaticResource Karte}'>
          <StackPanel>
            <TextBlock Text='Weitere Treiber (Windows Update)' Style='{StaticResource KarteTitel}'/>
            <StackPanel Orientation='Horizontal' Margin='0,0,0,10'>
              <Button x:Name='TrWuSuchen' Content='Nach Treiber-Updates suchen' Style='{StaticResource Haupt}'/>
              <Button x:Name='TrWuInstall' Content='Markierte installieren' IsEnabled='False'/>
            </StackPanel>
            <TextBlock x:Name='TrWuInfo' Foreground='#A3A7B3' TextWrapping='Wrap' Margin='0,0,0,8'/>
            <DataGrid x:Name='TrWuListe' MaxHeight='260' Visibility='Collapsed'>
              <DataGrid.Columns>
                <DataGridTemplateColumn Header='' Width='44'>
                  <DataGridTemplateColumn.CellTemplate><DataTemplate>
                    <CheckBox IsChecked='{Binding Auswahl, Mode=TwoWay, UpdateSourceTrigger=PropertyChanged}' HorizontalAlignment='Center' VerticalAlignment='Center'/>
                  </DataTemplate></DataGridTemplateColumn.CellTemplate>
                </DataGridTemplateColumn>
                <DataGridTextColumn Header='Treiber' Binding='{Binding Titel}' Width='*' IsReadOnly='True'/>
                <DataGridTextColumn Header='Download' Binding='{Binding Groesse}' Width='110' IsReadOnly='True'/>
              </DataGrid.Columns>
            </DataGrid>
          </StackPanel>
        </Border>
        <Border Style='{StaticResource Karte}'>
          <StackPanel>
            <TextBlock Text='Geräte mit Problemen' Style='{StaticResource KarteTitel}'/>
            <TextBlock x:Name='TrProbleme' TextWrapping='Wrap'/>
          </StackPanel>
        </Border>
      </StackPanel>
    </ScrollViewer>

    <!-- Programme -->
    <Grid x:Name='S_Wg' Visibility='Collapsed'>
      <Grid.RowDefinitions><RowDefinition Height='Auto'/><RowDefinition Height='Auto'/><RowDefinition Height='*'/></Grid.RowDefinitions>
      $(Xaml-Kopf 'Programme aktualisieren' 'Prüft mit winget, für welche installierten Programme es neuere Versionen gibt.')
      <StackPanel Grid.Row='1' Orientation='Horizontal' Margin='0,0,0,12'>
        <Button x:Name='WgListe' Content='Updates anzeigen' Style='{StaticResource Haupt}'/>
        <Button x:Name='WgAlle' Content='Alle aktualisieren'/>
      </StackPanel>
      <TextBox x:Name='WgLog' Grid.Row='2' Style='{StaticResource Protokoll}' TextWrapping='NoWrap' HorizontalScrollBarVisibility='Auto'/>
    </Grid>

    <!-- Systemwartung -->
    <Grid x:Name='S_Wa' Visibility='Collapsed'>
      <Grid.RowDefinitions><RowDefinition Height='Auto'/><RowDefinition Height='Auto'/><RowDefinition Height='*'/></Grid.RowDefinitions>
      $(Xaml-Kopf 'Systemwartung' 'Repariert Windows-Dateien und optimiert die Laufwerke. Dauert 15 bis 45 Minuten, der PC bleibt nutzbar.')
      <Border Grid.Row='1' Style='{StaticResource Karte}'>
        <StackPanel>
          <CheckBox x:Name='WaDism' IsChecked='True' Content='Windows-Komponenten prüfen und reparieren (DISM)'/>
          <CheckBox x:Name='WaSfc' IsChecked='True' Content='Systemdateien prüfen (SFC)'/>
          <CheckBox x:Name='WaReste' IsChecked='True' Content='Alte Update-Reste entfernen'/>
          <CheckBox x:Name='WaOpt' IsChecked='True' Content='Laufwerke optimieren (SSD: TRIM, Festplatte: Defragmentieren)'/>
          <Button x:Name='WaStart' Content='Wartung starten' Style='{StaticResource Haupt}' HorizontalAlignment='Left' Margin='0,10,0,0'/>
        </StackPanel>
      </Border>
      <TextBox x:Name='WaLog' Grid.Row='2' Style='{StaticResource Protokoll}'/>
    </Grid>
  </Grid>

  <!-- Statusleiste -->
  <Border Grid.Row='1' Grid.ColumnSpan='2' Background='#1B1C22' Padding='24,8'>
    <DockPanel>
      <ProgressBar x:Name='StatusBalken' DockPanel.Dock='Right' Width='260' Visibility='Collapsed'/>
      <TextBlock x:Name='StatusText' Text='Bereit.' Foreground='#A3A7B3' VerticalAlignment='Center' TextTrimming='CharacterEllipsis' Margin='0,0,16,0'/>
    </DockPanel>
  </Border>
</Grid>
</Window>
"@

if ($NurXaml) { $Script:Xaml | Set-Content -LiteralPath $NurXaml -Encoding UTF8; return }

# ============================================================================
# Start
# ============================================================================
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase, System.Windows.Forms, Microsoft.VisualBasic
if (-not ('PCA.DateiEintrag' -as [type])) { Add-Type -TypeDefinition $Script:Klassen }
. ([scriptblock]::Create($Script:GemeinsamerCode))

if (-not $Konsole) { [void][PCA.Konsole]::ShowWindow([PCA.Konsole]::GetConsoleWindow(), 0) }

$Script:IstAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
                   ).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$Script:DatenOrdner   = Join-Path $env:LOCALAPPDATA 'PC-Aufraeumer'
$Script:BerichtOrdner = Join-Path ([Environment]::GetFolderPath('Desktop')) 'PC-Aufraeumen-Berichte'
New-Item -ItemType Directory -Path $Script:DatenOrdner -Force | Out-Null

$Script:Sync = [hashtable]::Synchronized(@{
    Status  = ''
    Prozent = -1
    Log     = [Collections.ArrayList]::Synchronized((New-Object Collections.ArrayList))
})
$Sync = $Script:Sync
$Script:Aufgabe = $null

# Fenster laden und alle benannten Elemente in $UI sammeln
[xml]$xml = $Script:Xaml
$Fenster = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $xml))
$UI = @{}
foreach ($k in $xml.SelectNodes("//*[@*[local-name()='Name']]")) {
    $n = $k.Attributes | Where-Object { $_.LocalName -eq 'Name' } | Select-Object -First 1 -ExpandProperty Value
    if ($n) { $UI[$n] = $Fenster.FindName($n) }
}

# ============================================================================
# Hilfsfunktionen für die Oberfläche
# ============================================================================
function Pinsel([string]$Hex) { New-Object Windows.Media.SolidColorBrush ([Windows.Media.ColorConverter]::ConvertFromString($Hex)) }

function Neuer-Text([string]$Text, [double]$Groesse = 14, [string]$Farbe, [switch]$Fett) {
    $t = New-Object Windows.Controls.TextBlock
    $t.Text = $Text; $t.FontSize = $Groesse; $t.TextWrapping = 'Wrap'; $t.Margin = '0,0,0,4'
    if ($Farbe) { $t.Foreground = Pinsel $Farbe }
    if ($Fett) { $t.FontWeight = 'SemiBold' }
    $t
}

function Neuer-Knopf([string]$Text, $Tag, [scriptblock]$Klick, [switch]$Haupt) {
    $b = New-Object Windows.Controls.Button
    $b.Content = $Text; $b.Tag = $Tag; $b.Margin = '0,8,8,0'
    if ($Haupt) { $b.Style = $Fenster.FindResource('Haupt') }
    $b.Add_Click($Klick)
    $b
}

function Meldung([string]$Text) {
    [void][Windows.MessageBox]::Show($Fenster, $Text, 'PC-Aufräumer', 'OK', 'Information')
}

function Frage([string]$Text) {
    return ([Windows.MessageBox]::Show($Fenster, $Text, 'PC-Aufräumer', 'YesNo', 'Question') -eq 'Yes')
}

function Zeige-Fehler($Fehler) {
    $text = if ($Fehler -is [Management.Automation.ErrorRecord]) { "$Fehler`n$($Fehler.ScriptStackTrace)" } else { "$Fehler" }
    Add-Content -LiteralPath (Join-Path $Script:DatenOrdner 'fehler.log') -Value ("[{0:yyyy-MM-dd HH:mm:ss}] {1}" -f (Get-Date), $text)
    [void][Windows.MessageBox]::Show($Fenster, "Es ist ein Fehler aufgetreten:`n`n$Fehler`n`nDetails: $Script:DatenOrdner\fehler.log", 'PC-Aufräumer', 'OK', 'Error')
}

function Braucht-Admin([string]$Was) {
    if ($Script:IstAdmin) { return $true }
    Meldung "„$Was“ braucht Administratorrechte. Bitte das Programm über „PC-Aufraeumen-starten.bat“ starten."
    return $false
}

function Zahl([string]$Text, [int]$Standard) {
    $z = 0
    if ([int]::TryParse($Text, [ref]$z) -and $z -gt 0) { return $z }
    return $Standard
}

# ---------------------------------------------------------------------------
# Hintergrund-Aufgaben: lange Arbeiten laufen getrennt, damit das Fenster nicht einfriert
# ---------------------------------------------------------------------------
function Starte-Aufgabe {
    param([string]$Titel, [scriptblock]$Arbeit, $Argument, [scriptblock]$Fertig, $Kontext, $Log)
    if ($Script:Aufgabe) { Meldung 'Es läuft gerade schon eine Aufgabe. Bitte warten, bis sie fertig ist.'; return }
    $Sync.Status = $Titel; $Sync.Prozent = -1; $Sync.Log.Clear()

    $rs = [runspacefactory]::CreateRunspace()
    $rs.ApartmentState = 'STA'
    $rs.Open()
    $rs.SessionStateProxy.SetVariable('Sync', $Sync)
    $rs.SessionStateProxy.SetVariable('Arg', $Argument)
    $ps = [powershell]::Create()
    $ps.Runspace = $rs
    [void]$ps.AddScript($Script:GemeinsamerCode + "`n" + $Arbeit.ToString())

    $Script:Aufgabe = @{ PS = $ps; RS = $rs; Handle = $ps.BeginInvoke(); Fertig = $Fertig; Kontext = $Kontext; Log = $Log }
    if ($Log) { $Log.Visibility = 'Visible' }
    $UI.StatusText.Text = $Titel
    $UI.StatusBalken.Visibility = 'Visible'
    $UI.StatusBalken.IsIndeterminate = $true
}

function Timer-Tick {
    $a = $Script:Aufgabe
    if (-not $a) { return }
    $UI.StatusText.Text = $Sync.Status
    if ($Sync.Prozent -ge 0) { $UI.StatusBalken.IsIndeterminate = $false; $UI.StatusBalken.Value = $Sync.Prozent }
    else { $UI.StatusBalken.IsIndeterminate = $true }

    $n = $Sync.Log.Count
    if ($n -gt 0) {
        $zeilen = $Sync.Log.GetRange(0, $n); $Sync.Log.RemoveRange(0, $n)
        if ($a.Log) { $a.Log.AppendText((($zeilen -join "`r`n") + "`r`n")); $a.Log.ScrollToEnd() }
    }

    if ($a.Handle.IsCompleted) {
        $Script:Aufgabe = $null
        $ergebnis = @(); $fehler = @()
        try {
            $ergebnis = @($a.PS.EndInvoke($a.Handle) | ForEach-Object { if ($_ -is [psobject]) { $_.BaseObject } else { $_ } })
        } catch { $fehler += $_ }
        $fehler += @($a.PS.Streams.Error)
        $a.PS.Dispose(); $a.RS.Dispose()
        foreach ($f in $fehler) {
            Add-Content -LiteralPath (Join-Path $Script:DatenOrdner 'fehler.log') -Value ("[{0:yyyy-MM-dd HH:mm:ss}] {1}" -f (Get-Date), $f)
        }
        $UI.StatusBalken.Visibility = 'Collapsed'
        $UI.StatusText.Text = 'Bereit.'
        if ($a.Fertig) {
            try { & $a.Fertig $ergebnis $a.Kontext $fehler } catch { Zeige-Fehler $_ }
        }
    }
}

# ============================================================================
# Seite: Übersicht
# ============================================================================
function Lade-Uebersicht {
    $os  = Get-CimInstance Win32_OperatingSystem
    $cs  = Get-CimInstance Win32_ComputerSystem
    $cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
    $lauf = (Get-Date) - $os.LastBootUpTime

    $UI.UebWindows.Text  = "$($os.Caption -replace 'Microsoft ', '')`nBuild $($os.BuildNumber)"
    $UI.UebCpu.Text      = ($cpu.Name -replace '\s+', ' ').Trim()
    $UI.UebRam.Text      = "{0} gesamt`n{1} frei" -f (Format-Groesse $cs.TotalPhysicalMemory), (Format-Groesse ($os.FreePhysicalMemory * 1KB))
    $UI.UebLaufzeit.Text = "{0} Tage, {1} Std." -f $lauf.Days, $lauf.Hours
    if ($lauf.Days -ge 7) {
        $UI.UebTipp.Text = 'Tipp: Der PC wurde seit über einer Woche nicht neu gestartet. „Herunterfahren“ zählt wegen des Schnellstarts nicht - bitte einmal „Neu starten“ wählen.'
        $UI.UebTipp.Visibility = 'Visible'
    } else { $UI.UebTipp.Visibility = 'Collapsed' }

    $UI.UebLaufwerke.Children.Clear()
    foreach ($d in Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3') {
        if (-not $d.Size) { continue }
        $freiProz = [math]::Round(100 * $d.FreeSpace / $d.Size)
        $farbe = if ($freiProz -lt 10) { '#EF4444' } elseif ($freiProz -lt 20) { '#FACC15' } else { '#22C55E' }
        $name = if ($d.VolumeName) { "$($d.DeviceID) $($d.VolumeName)" } else { $d.DeviceID }
        [void]$UI.UebLaufwerke.Children.Add((Neuer-Text ("{0}   -   {1} frei von {2} ({3} % frei)" -f $name, (Format-Groesse $d.FreeSpace), (Format-Groesse $d.Size), $freiProz)))
        $balken = New-Object Windows.Controls.ProgressBar
        $balken.Value = 100 - $freiProz; $balken.Foreground = Pinsel $farbe; $balken.Margin = '0,2,0,14'
        [void]$UI.UebLaufwerke.Children.Add($balken)
    }

    $auto = @(Get-CimInstance Win32_StartupCommand -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Name -Unique)
    $UI.UebAutostart.Text = if ($auto.Count) { ($auto | ForEach-Object { "•  $_" }) -join "`n" } else { 'keine gefunden' }

    $UI.UebProzesse.Text = (Get-Process | Group-Object ProcessName | ForEach-Object {
            [pscustomobject]@{ Name = $_.Name; Bytes = ($_.Group | Measure-Object WorkingSet64 -Sum).Sum }
        } | Sort-Object Bytes -Descending | Select-Object -First 8 | ForEach-Object {
            '{0,-28}{1,10}' -f ($_.Name.Substring(0, [math]::Min(27, $_.Name.Length))), (Format-Groesse $_.Bytes)
        }) -join "`n"
}

# ============================================================================
# Seite: Temporäre Dateien
# ============================================================================
$Script:TempBereiche = @(
    @{ Name = 'Temp-Ordner (Benutzer)';      Admin = $false; Muster = @("$env:TEMP") }
    @{ Name = 'Temp-Ordner (Windows)';       Admin = $true;  Muster = @("$env:SystemRoot\Temp") }
    @{ Name = 'Miniaturansichten-Cache';     Admin = $false; Muster = @("$env:LOCALAPPDATA\Microsoft\Windows\Explorer\thumbcache_*.db") }
    @{ Name = 'Absturzberichte';             Admin = $true;  Muster = @("$env:LOCALAPPDATA\CrashDumps", "$env:ProgramData\Microsoft\Windows\WER\ReportArchive", "$env:ProgramData\Microsoft\Windows\WER\ReportQueue") }
    @{ Name = 'Windows-Update-Downloads';    Admin = $true;  Muster = @("$env:SystemRoot\SoftwareDistribution\Download") }
    @{ Name = 'Übermittlungsoptimierung';    Admin = $true;  Muster = @("$env:SystemRoot\ServiceProfiles\NetworkService\AppData\Local\Microsoft\Windows\DeliveryOptimization\Cache") }
    @{ Name = 'Chrome-Cache';                Admin = $false; Muster = @("$env:LOCALAPPDATA\Google\Chrome\User Data\*\Cache", "$env:LOCALAPPDATA\Google\Chrome\User Data\*\Code Cache") }
    @{ Name = 'Edge-Cache';                  Admin = $false; Muster = @("$env:LOCALAPPDATA\Microsoft\Edge\User Data\*\Cache", "$env:LOCALAPPDATA\Microsoft\Edge\User Data\*\Code Cache") }
    @{ Name = 'Firefox-Cache';               Admin = $false; Muster = @("$env:LOCALAPPDATA\Mozilla\Firefox\Profiles\*\cache2") }
    @{ Name = 'Teams-Cache (klassisch)';     Admin = $false; Muster = @("$env:APPDATA\Microsoft\Teams\Cache", "$env:APPDATA\Microsoft\Teams\Service Worker\CacheStorage") }
)

function Temp-Analysieren {
    Starte-Aufgabe -Titel 'Analysiere temporäre Dateien ...' -Argument $Script:TempBereiche -Arbeit {
        foreach ($b in $Arg) {
            $Sync.Status = "Analysiere: $($b.Name) ..."
            $bytes = 0
            foreach ($m in $b.Muster) {
                Get-Item -Path $m -Force -ErrorAction SilentlyContinue | ForEach-Object {
                    if ($_.PSIsContainer) {
                        $bytes += (Get-ChildItem -LiteralPath $_.FullName -Recurse -Force -File -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum
                    } else { $bytes += $_.Length }
                }
            }
            $e = New-Object PCA.Bereich
            $e.Name = $b.Name; $e.Bytes = $bytes; $e.Groesse = Format-Groesse $bytes
            $e.Muster = $b.Muster; $e.BrauchtAdmin = $b.Admin; $e.Auswahl = ($bytes -gt 0)
            $e
        }
    } -Fertig {
        param($Ergebnis)
        $UI.TempListe.ItemsSource = $Ergebnis
        $summe = ($Ergebnis | Measure-Object Bytes -Sum).Sum
        $UI.TempInfo.Text = "Zusammen etwa $(Format-Groesse $summe). Gerade benutzte Dateien werden beim Aufräumen übersprungen."
        $UI.TempLos.IsEnabled = $true
    }
}

function Temp-Aufraeumen {
    $auswahl = @($UI.TempListe.ItemsSource | Where-Object Auswahl)
    if ($auswahl.Count -eq 0 -and -not $UI.TempPapierkorb.IsChecked) { Meldung 'Nichts markiert.'; return }
    if (-not $Script:IstAdmin -and ($auswahl | Where-Object BrauchtAdmin)) {
        Meldung 'Ohne Administratorrechte werden die Windows-Bereiche übersprungen.'
        $auswahl = @($auswahl | Where-Object { -not $_.BrauchtAdmin })
    }
    $text = "$($auswahl.Count) Bereich(e) aufräumen"
    if ($UI.TempPapierkorb.IsChecked) { $text += ' und den Papierkorb leeren' }
    if (-not (Frage "$text?")) { return }

    $arg = @{ Bereiche = $auswahl; Papierkorb = [bool]$UI.TempPapierkorb.IsChecked; Admin = $Script:IstAdmin }
    Starte-Aufgabe -Titel 'Räume auf ...' -Argument $arg -Arbeit {
        $frei = [long]0
        $wu = $Arg.Admin -and ($Arg.Bereiche | Where-Object { $_.Name -like 'Windows-Update*' })
        if ($wu) { Stop-Service wuauserv -Force -ErrorAction SilentlyContinue }
        foreach ($b in $Arg.Bereiche) {
            $Sync.Status = "Räume auf: $($b.Name) ..."
            foreach ($m in $b.Muster) {
                Get-Item -Path $m -Force -ErrorAction SilentlyContinue | ForEach-Object {
                    $wurzel = $_
                    $dateien = if ($wurzel.PSIsContainer) { Get-ChildItem -LiteralPath $wurzel.FullName -Recurse -Force -File -ErrorAction SilentlyContinue } else { $wurzel }
                    foreach ($d in $dateien) {
                        $l = $d.Length
                        try { Remove-Item -LiteralPath $d.FullName -Force -ErrorAction Stop; $frei += $l } catch { }
                    }
                    if ($wurzel.PSIsContainer) {
                        Get-ChildItem -LiteralPath $wurzel.FullName -Recurse -Force -Directory -ErrorAction SilentlyContinue |
                            Sort-Object { $_.FullName.Length } -Descending |
                            ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue }
                    }
                }
            }
        }
        if ($wu) { Start-Service wuauserv -ErrorAction SilentlyContinue }
        if ($Arg.Papierkorb) { Clear-RecycleBin -Force -ErrorAction SilentlyContinue }
        $frei
    } -Fertig {
        param($Ergebnis)
        $frei = [long]($Ergebnis | Select-Object -Last 1)
        Meldung "Fertig. Freigegeben: $(Format-Groesse $frei)."
        Temp-Analysieren
    }
}

# ============================================================================
# Seiten mit Dateilisten (Große alte Dateien, Ordner, Duplikate, Downloads)
# ============================================================================
$Script:DownloadOrdner = try { (New-Object -ComObject Shell.Application).Namespace('shell:Downloads').Self.Path } catch { $null }
if (-not $Script:DownloadOrdner) { $Script:DownloadOrdner = Join-Path $env:USERPROFILE 'Downloads' }

$Script:DateiSuche = {
    $A = $Arg
    $grenze = (Get-Date).AddDays(-$A.Tage)
    switch ($A.Modus) {
        'Alt' {
            $liste = foreach ($f in Hole-Dateien $A.Ordner $A.MinBytes) {
                if ((Letzte-Nutzung $f) -lt $grenze) { Neuer-Eintrag $f }
            }
            $liste | Sort-Object Bytes -Descending
        }
        'Dl' {
            $liste = foreach ($f in Hole-Dateien $A.Ordner 0) {
                if ((Letzte-Nutzung $f) -lt $grenze) { Neuer-Eintrag $f }
            }
            $liste | Sort-Object Bytes -Descending
        }
        'Ord' {
            $alt = @(foreach ($f in Hole-Dateien $A.Ordner 0) { if ((Letzte-Nutzung $f) -lt $grenze) { $f } })
            $alt | Group-Object DirectoryName | ForEach-Object {
                $e = New-Object PCA.DateiEintrag
                $e.Ordner = $_.Name; $e.Pfad = $_.Name; $e.Dateien = $_.Count
                $e.Bytes = ($_.Group | Measure-Object Length -Sum).Sum
                $e.Groesse = Format-Groesse $e.Bytes
                $e
            } | Sort-Object Bytes -Descending
        }
        'Dup' {
            $dateien = @(Hole-Dateien $A.Ordner $A.MinBytes)
            $kandidaten = @($dateien | Group-Object Length | Where-Object Count -gt 1 | ForEach-Object Group)
            $i = 0
            $mitHash = foreach ($d in $kandidaten) {
                $i++
                $Sync.Status = "Vergleiche Inhalte: $i von $($kandidaten.Count)"
                $Sync.Prozent = [int](100 * $i / $kandidaten.Count)
                $h = Get-FileHash -LiteralPath $d.FullName -Algorithm SHA256 -ErrorAction SilentlyContinue
                if ($h) { [pscustomobject]@{ Datei = $d; Hash = $h.Hash } }
            }
            $nr = 0
            foreach ($g in ($mitHash | Group-Object Hash | Where-Object Count -gt 1)) {
                $nr++
                $erste = $true
                foreach ($x in ($g.Group | Sort-Object { $_.Datei.CreationTime })) {
                    $e = Neuer-Eintrag $x.Datei
                    $e.Gruppe = $nr
                    $e.Rolle = if ($erste) { 'Original (behalten)' } else { 'Kopie' }
                    $erste = $false
                    $e
                }
            }
        }
    }
}

function Datei-Info([string]$P) {
    $liste = @($UI["${P}Liste"].ItemsSource)
    if ($liste.Count -eq 0) { $UI["${P}Info"].Text = 'Nichts gefunden.'; return }
    $summe = ($liste | Measure-Object Bytes -Sum).Sum
    $text = "{0} Einträge, zusammen {1}" -f $liste.Count, (Format-Groesse $summe)
    if ($P -eq 'Dup') {
        $kopien = ($liste | Where-Object Rolle -eq 'Kopie' | Measure-Object Bytes -Sum).Sum
        $text += " - davon durch Kopien belegt: $(Format-Groesse $kopien)"
    }
    $mark = @($liste | Where-Object Auswahl)
    if ($mark.Count) { $text += "   |   markiert: {0} ({1})" -f $mark.Count, (Format-Groesse (($mark | Measure-Object Bytes -Sum).Sum)) }
    $UI["${P}Info"].Text = $text
}

function Datei-Suchen([string]$P) {
    $arg = @{ Modus = $P; MinBytes = 0; Tage = 0 }
    $arg.Ordner = if ($P -eq 'Dl') { $Script:DownloadOrdner } else { $UI["${P}Ordner"].Text.Trim('"', ' ') }
    if (-not (Test-Path -LiteralPath $arg.Ordner -PathType Container)) { Meldung "Ordner nicht gefunden:`n$($arg.Ordner)"; return }
    if ($UI["${P}MinMB"]) { $arg.MinBytes = [long](Zahl $UI["${P}MinMB"].Text 1) * 1MB }
    if ($UI["${P}Tage"])  { $arg.Tage = Zahl $UI["${P}Tage"].Text 365 }

    $UI["${P}Info"].Text = 'Suche läuft ...'
    Starte-Aufgabe -Titel "Durchsuche $($arg.Ordner) ..." -Argument $arg -Kontext $P -Arbeit $Script:DateiSuche -Fertig {
        param($Ergebnis, $P)
        $UI["${P}Liste"].ItemsSource = $Ergebnis
        Datei-Info $P
    }
}

function Datei-Loeschen([string]$P) {
    $liste = @($UI["${P}Liste"].ItemsSource)
    $mark = @($liste | Where-Object Auswahl)
    if ($mark.Count -eq 0) { Meldung 'Bitte zuerst Dateien markieren.'; return }

    if ($P -eq 'Dup') {
        # Von jeder Gruppe muss mindestens eine Datei übrig bleiben
        foreach ($g in ($mark | Group-Object Gruppe)) {
            $gesamt = @($liste | Where-Object { $_.Gruppe -eq [int]$g.Name }).Count
            if ($g.Count -ge $gesamt) {
                foreach ($e in $g.Group) { if ($e.Rolle -like 'Original*') { $e.Auswahl = $false } }
            }
        }
        $UI["${P}Liste"].Items.Refresh()
        $vorher = $mark.Count
        $mark = @($liste | Where-Object Auswahl)
        if ($mark.Count -lt $vorher) { Meldung 'Hinweis: Bei manchen Gruppen waren alle Exemplare markiert. Das Original bleibt dort erhalten.' }
        if ($mark.Count -eq 0) { return }
    }

    $summe = Format-Groesse (($mark | Measure-Object Bytes -Sum).Sum)
    if (-not (Frage "$($mark.Count) Datei(en) mit zusammen $summe in den Papierkorb verschieben?`n`nDu kannst sie dort jederzeit wiederherstellen.")) { return }

    Starte-Aufgabe -Titel 'Verschiebe in den Papierkorb ...' -Argument @($mark | ForEach-Object Pfad) -Kontext $P -Arbeit {
        $i = 0
        foreach ($p in $Arg) {
            $i++; $Sync.Prozent = [int](100 * $i / $Arg.Count); $Sync.Status = "Papierkorb: $i von $($Arg.Count)"
            try {
                [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p,
                    [Microsoft.VisualBasic.FileIO.UIOption]::OnlyErrorDialogs,
                    [Microsoft.VisualBasic.FileIO.RecycleOption]::SendToRecycleBin)
                $p
            } catch { }
        }
    } -Fertig {
        param($Ergebnis, $P)
        $weg = @{}; foreach ($x in $Ergebnis) { $weg[$x] = $true }
        $UI["${P}Liste"].ItemsSource = @($UI["${P}Liste"].ItemsSource | Where-Object { -not $weg.ContainsKey($_.Pfad) })
        Datei-Info $P
        Meldung "$($weg.Count) Datei(en) in den Papierkorb verschoben."
    }
}

function Datei-Zeigen([string]$P) {
    $e = $UI["${P}Liste"].SelectedItem
    if (-not $e) { Meldung 'Bitte zuerst eine Zeile anklicken.'; return }
    if ($P -eq 'Ord') { Start-Process explorer.exe "`"$($e.Ordner)`"" }
    else { Start-Process explorer.exe "/select,`"$($e.Pfad)`"" }
}

function Datei-Bericht([string]$P) {
    $liste = @($UI["${P}Liste"].ItemsSource)
    if ($liste.Count -eq 0) { Meldung 'Die Liste ist leer.'; return }
    New-Item -ItemType Directory -Path $Script:BerichtOrdner -Force | Out-Null
    $datei = Join-Path $Script:BerichtOrdner ('{0}_{1:yyyy-MM-dd_HH-mm}.csv' -f $P, (Get-Date))
    $liste | Select-Object Gruppe, Rolle, Name, Groesse, Bytes, Zuletzt, Tage, Dateien, Ordner, Pfad |
        Export-Csv -LiteralPath $datei -NoTypeInformation -Delimiter ';' -Encoding UTF8
    Start-Process explorer.exe "/select,`"$datei`""
}

function Datei-Markieren([string]$P, [bool]$Wert) {
    foreach ($e in @($UI["${P}Liste"].ItemsSource)) {
        if ($Wert -and $e.Rolle -like 'Original*') { continue }   # Originale nie automatisch markieren
        $e.Auswahl = $Wert
    }
    $UI["${P}Liste"].Items.Refresh()
    Datei-Info $P
}

# ============================================================================
# Seite: Treiber
# ============================================================================
$Script:Hersteller = @{
    '10DE' = @{ Name = 'Nvidia'; Tool = 'NVIDIA App'; Muster = @('*NVIDIA app*', '*GeForce Experience*')
                Winget = @('Nvidia.NvidiaApp', 'Nvidia.App', 'Nvidia.GeForceExperience')
                Seite = 'https://www.nvidia.com/de-de/drivers/'; ToolSeite = 'https://www.nvidia.com/de-de/software/nvidia-app/' }
    '1002' = @{ Name = 'AMD'; Tool = 'AMD Software: Adrenalin Edition'; Muster = @('*AMD Software*', '*Radeon Software*')
                Winget = @()
                Seite = 'https://www.amd.com/de/support/download/drivers.html'; ToolSeite = 'https://www.amd.com/de/support/download/drivers.html' }
    '8086' = @{ Name = 'Intel'; Tool = 'Intel Driver & Support Assistant'; Muster = @('*Driver*Support Assistant*')
                Winget = @('Intel.IntelDriverAndSupportAssistant')
                Seite = 'https://www.intel.de/content/www/de/de/support/detect.html'; ToolSeite = 'https://www.intel.de/content/www/de/de/support/detect.html' }
}
$Script:StartApps = $null

function Finde-App([string[]]$Muster) {
    if ($null -eq $Script:StartApps) {
        $Script:StartApps = @(try { Get-StartApps } catch { })
    }
    foreach ($m in $Muster) {
        $t = $Script:StartApps | Where-Object { $_.Name -like $m } | Select-Object -First 1
        if ($t) { return $t }
    }
    return $null
}

# Windows zählt Nvidia-Treiber anders: 32.0.15.6094 entspricht Nvidia-Version 560.94
function Nvidia-Version([string]$V) {
    $t = $V.Split('.')
    if ($t.Count -lt 4) { return $V }
    $s = $t[2] + $t[3].PadLeft(4, '0')
    $s = $s.Substring($s.Length - 5)
    return '{0}.{1}' -f $s.Substring(0, 3), $s.Substring(3)
}

function Lade-Grafikkarten {
    $panel = $UI.TrGrafik
    $panel.Children.Clear()
    $Script:StartApps = $null
    $karten = @(Get-CimInstance Win32_VideoController | Where-Object { $_.PNPDeviceID -match 'VEN_(10DE|1002|8086)' })
    if ($karten.Count -eq 0) {
        [void]$panel.Children.Add((Neuer-Text 'Keine Grafikkarte von Nvidia, AMD oder Intel gefunden.' -Farbe '#A3A7B3'))
        return
    }
    foreach ($k in $karten) {
        $ven = [regex]::Match($k.PNPDeviceID, 'VEN_([0-9A-F]{4})').Groups[1].Value
        $h = $Script:Hersteller[$ven]
        $alter = if ($k.DriverDate) { [int]((Get-Date) - $k.DriverDate).TotalDays } else { -1 }

        $karte = New-Object Windows.Controls.Border
        $karte.Background = Pinsel '#2A2D36'; $karte.CornerRadius = '8'; $karte.Padding = '14'; $karte.Margin = '0,0,0,10'
        $sp = New-Object Windows.Controls.StackPanel
        [void]$sp.Children.Add((Neuer-Text $k.Name 16 -Fett))

        $version = $k.DriverVersion
        if ($ven -eq '10DE') { $version = "$(Nvidia-Version $k.DriverVersion)  (Windows-Zählung $($k.DriverVersion))" }
        $datum = if ($k.DriverDate) { $k.DriverDate.ToString('dd.MM.yyyy') } else { 'unbekannt' }
        [void]$sp.Children.Add((Neuer-Text "$($h.Name)  ·  Treiber $version  ·  vom $datum" 14 '#A3A7B3'))

        if ($alter -ge 0) {
            $monate = [math]::Floor($alter / 30.4)
            $farbe, $text = if ($monate -lt 6) { '#22C55E', "Treiber ist $monate Monat(e) alt." }
                            elseif ($monate -lt 12) { '#FACC15', "Treiber ist $monate Monate alt - ein Update lohnt sich vermutlich." }
                            else { '#EF4444', "Treiber ist über ein Jahr alt ($monate Monate) - bitte aktualisieren." }
            [void]$sp.Children.Add((Neuer-Text $text 14 $farbe))
        }

        $app = Finde-App $h.Muster
        $knoepfe = New-Object Windows.Controls.WrapPanel
        if ($app) {
            [void]$sp.Children.Add((Neuer-Text "$($app.Name) ist installiert. Es zeigt die neueste Version an und installiert sie." 13 '#A3A7B3'))
            [void]$knoepfe.Children.Add((Neuer-Knopf "$($app.Name) öffnen" $app.AppID { Start-Process explorer.exe "shell:AppsFolder\$($this.Tag)" } -Haupt))
        } else {
            [void]$sp.Children.Add((Neuer-Text "Für automatische Treiber-Updates empfiehlt sich das offizielle Hersteller-Tool „$($h.Tool)“." 13 '#A3A7B3'))
            [void]$knoepfe.Children.Add((Neuer-Knopf "$($h.Tool) installieren" $ven { Installiere-Tool $this.Tag } -Haupt))
        }
        [void]$knoepfe.Children.Add((Neuer-Knopf 'Treiber-Downloadseite öffnen' $h.Seite { Start-Process $this.Tag }))
        [void]$sp.Children.Add($knoepfe)
        $karte.Child = $sp
        [void]$panel.Children.Add($karte)
    }
    if ($karten.Count -gt 1) {
        [void]$panel.Children.Add((Neuer-Text 'Hinweis: Bei Laptops mit zwei Grafikkarten liefert manchmal nur der Laptop-Hersteller passende Treiber. Falls das Hersteller-Tool das meldet, die Support-Seite des Laptop-Herstellers nutzen.' 13 '#A3A7B3'))
    }
}

function Installiere-Tool([string]$Ven) {
    $h = $Script:Hersteller[$Ven]
    if ($h.Winget.Count -eq 0 -or -not (Get-Command winget -ErrorAction SilentlyContinue)) {
        Meldung "„$($h.Tool)“ wird über die Hersteller-Seite installiert. Die Seite öffnet sich jetzt."
        Start-Process $h.ToolSeite; return
    }
    if (-not (Frage "„$($h.Tool)“ jetzt installieren?")) { return }
    $UI.TrLog.Clear()
    Starte-Aufgabe -Titel "Installiere $($h.Tool) ..." -Argument $h.Winget -Kontext $Ven -Log $UI.TrLog -Arbeit {
        foreach ($id in $Arg) {
            Log "Prüfe Paket $id ..."
            $null = & winget show --id $id -e --accept-source-agreements 2>&1
            if ($LASTEXITCODE -eq 0) {
                Log "Installiere $id ..."
                $code = Lauf 'winget' @('install', '--id', $id, '-e', '--silent', '--accept-source-agreements', '--accept-package-agreements') ([Text.Encoding]::UTF8)
                return [bool]($code -eq 0)
            }
        }
        Log 'Kein passendes Paket bei winget gefunden.'
        return $false
    } -Fertig {
        param($Ergebnis, $Ven)
        $h = $Script:Hersteller[$Ven]
        if ($Ergebnis -and $Ergebnis[-1] -eq $true) {
            Meldung "„$($h.Tool)“ wurde installiert. Öffne es, um nach dem neuesten Treiber zu suchen."
        } else {
            Meldung "Die automatische Installation hat nicht geklappt. Die Hersteller-Seite öffnet sich jetzt."
            Start-Process $h.ToolSeite
        }
        Lade-Grafikkarten
    }
}

function Lade-Probleme {
    $p = @(Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue | Where-Object { $_.Status -in 'Error', 'Degraded', 'Unknown' })
    if ($p.Count -eq 0) { $UI.TrProbleme.Text = 'Keine - alle Geräte arbeiten normal.'; $UI.TrProbleme.Foreground = Pinsel '#22C55E' }
    else {
        $UI.TrProbleme.Text = ($p | ForEach-Object { "•  $($_.FriendlyName)  [$($_.Status)]" }) -join "`n"
        $UI.TrProbleme.Foreground = Pinsel '#FACC15'
    }
}

function Wu-Suchen {
    if (-not (Braucht-Admin 'Treiber-Updates')) { return }
    $UI.TrWuInfo.Text = 'Suche bei Windows Update ... (dauert 1 bis 3 Minuten)'
    Starte-Aufgabe -Titel 'Suche Treiber-Updates bei Windows Update ...' -Arbeit {
        $s = New-Object -ComObject Microsoft.Update.Session
        $su = $s.CreateUpdateSearcher()
        $su.ServerSelection = 2   # Windows Update
        $r = $su.Search("IsInstalled=0 and Type='Driver' and IsHidden=0")
        for ($i = 0; $i -lt $r.Updates.Count; $i++) {
            $u = $r.Updates.Item($i)
            $e = New-Object PCA.WuEintrag
            $e.Titel = $u.Title; $e.Id = $u.Identity.UpdateID; $e.Auswahl = $true
            $e.Groesse = Format-Groesse $u.MaxDownloadSize
            $e
        }
    } -Fertig {
        param($Ergebnis, $k, $Fehler)
        if ($Fehler.Count -and -not $Ergebnis.Count) {
            $UI.TrWuInfo.Text = "Suche fehlgeschlagen: $($Fehler[0]). Alternative: Einstellungen > Windows Update > Erweiterte Optionen > Optionale Updates."
            return
        }
        $UI.TrWuListe.ItemsSource = $Ergebnis
        if ($Ergebnis.Count -eq 0) {
            $UI.TrWuInfo.Text = 'Alle Treiber sind laut Windows Update aktuell.'
            $UI.TrWuListe.Visibility = 'Collapsed'; $UI.TrWuInstall.IsEnabled = $false
        } else {
            $UI.TrWuInfo.Text = "$($Ergebnis.Count) Treiber-Update(s) gefunden."
            $UI.TrWuListe.Visibility = 'Visible'; $UI.TrWuInstall.IsEnabled = $true
        }
    }
}

function Wu-Installieren {
    $ids = @($UI.TrWuListe.ItemsSource | Where-Object Auswahl | ForEach-Object Id)
    if ($ids.Count -eq 0) { Meldung 'Nichts markiert.'; return }
    if (-not (Frage "$($ids.Count) Treiber installieren? Vorher wird ein Wiederherstellungspunkt angelegt.")) { return }
    $UI.TrLog.Clear()
    Starte-Aufgabe -Titel 'Installiere Treiber ...' -Argument $ids -Log $UI.TrLog -Arbeit {
        Neuer-Wiederherstellungspunkt 'PC-Aufraeumer: vor Treiber-Update'
        $s = New-Object -ComObject Microsoft.Update.Session
        $su = $s.CreateUpdateSearcher(); $su.ServerSelection = 2
        $r = $su.Search("IsInstalled=0 and Type='Driver' and IsHidden=0")
        $paket = New-Object -ComObject Microsoft.Update.UpdateColl
        for ($i = 0; $i -lt $r.Updates.Count; $i++) {
            $u = $r.Updates.Item($i)
            if ($Arg -contains $u.Identity.UpdateID) {
                if (-not $u.EulaAccepted) { $u.AcceptEula() }
                [void]$paket.Add($u); Log "Ausgewählt: $($u.Title)"
            }
        }
        if ($paket.Count -eq 0) { Log 'Die Updates werden nicht mehr angeboten.'; return @{ Code = 0; Neustart = $false } }
        $Sync.Status = 'Lade Treiber herunter ...'
        $d = $s.CreateUpdateDownloader(); $d.Updates = $paket; [void]$d.Download()
        $Sync.Status = 'Installiere Treiber ...'
        $inst = $s.CreateUpdateInstaller(); $inst.Updates = $paket
        $res = $inst.Install()
        @{ Code = [int]$res.ResultCode; Neustart = [bool]$res.RebootRequired }
    } -Fertig {
        param($Ergebnis)
        $r = $Ergebnis | Where-Object { $_ -is [hashtable] } | Select-Object -Last 1
        $text = switch ($r.Code) { 2 { 'Installation erfolgreich.' } 3 { 'Teilweise erfolgreich.' } 4 { 'Installation fehlgeschlagen.' } 5 { 'Abgebrochen.' } default { 'Fertig.' } }
        if ($r.Neustart) { $text += "`n`nBitte den PC neu starten, damit die Treiber aktiv werden." }
        Meldung $text
        Wu-Suchen
    }
}

# ============================================================================
# Seite: Programme (winget)
# ============================================================================
function Wg-Starte([string[]]$Argumente, [string]$Titel) {
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
        Meldung '„winget“ fehlt. Bitte im Microsoft Store die App „App-Installer“ installieren oder aktualisieren.'; return
    }
    $UI.WgLog.Clear()
    Starte-Aufgabe -Titel $Titel -Argument $Argumente -Log $UI.WgLog -Arbeit {
        $code = Lauf 'winget' $Arg ([Text.Encoding]::UTF8)
        Log ''
        Log "Fertig (Code $code)."
    }
}

# ============================================================================
# Seite: Systemwartung
# ============================================================================
function Wartung-Starten {
    if (-not (Braucht-Admin 'Systemwartung')) { return }
    $arg = @{ Dism = [bool]$UI.WaDism.IsChecked; Sfc = [bool]$UI.WaSfc.IsChecked; Reste = [bool]$UI.WaReste.IsChecked; Opt = [bool]$UI.WaOpt.IsChecked }
    if (-not ($arg.Values -contains $true)) { Meldung 'Bitte mindestens einen Punkt auswählen.'; return }
    if (-not (Frage 'Systemwartung jetzt starten? Vorher wird ein Wiederherstellungspunkt angelegt.')) { return }
    $UI.WaLog.Clear()
    Starte-Aufgabe -Titel 'Systemwartung läuft ...' -Argument $arg -Log $UI.WaLog -Arbeit {
        Neuer-Wiederherstellungspunkt 'PC-Aufraeumer: vor Systemwartung'
        if ($Arg.Dism) {
            Log ''; Log '=== Windows-Komponenten prüfen und reparieren (DISM) ==='
            $null = Lauf 'DISM.exe' @('/Online', '/Cleanup-Image', '/RestoreHealth')
        }
        if ($Arg.Sfc) {
            Log ''; Log '=== Systemdateien prüfen (SFC) ==='
            $null = Lauf 'sfc.exe' @('/scannow') ([Text.Encoding]::Unicode)
        }
        if ($Arg.Reste) {
            Log ''; Log '=== Alte Update-Reste entfernen ==='
            $null = Lauf 'DISM.exe' @('/Online', '/Cleanup-Image', '/StartComponentCleanup')
        }
        if ($Arg.Opt) {
            Log ''; Log '=== Laufwerke optimieren ==='
            Get-Volume | Where-Object { $_.DriveLetter -and $_.DriveType -eq 'Fixed' -and $_.FileSystem -eq 'NTFS' } | ForEach-Object {
                $Sync.Status = "Optimiere Laufwerk $($_.DriveLetter): ..."
                Log "Laufwerk $($_.DriveLetter): ..."
                try { Optimize-Volume -DriveLetter $_.DriveLetter -ErrorAction Stop; Log '  ok' }
                catch { Log "  übersprungen: $($_.Exception.Message)" }
            }
        }
        Log ''; Log 'Systemwartung abgeschlossen. Ein Neustart ist empfehlenswert.'
    } -Fertig { Meldung 'Systemwartung abgeschlossen. Ein Neustart ist empfehlenswert.' }
}

# ============================================================================
# Ereignisse verdrahten
# ============================================================================
$Script:Geladen = @{}
function Zeige-Seite([string]$Key) {
    foreach ($s in 'Ueb', 'Temp', 'Alt', 'Ord', 'Dup', 'Dl', 'Tr', 'Wg', 'Wa') {
        $UI["S_$s"].Visibility = if ($s -eq $Key) { 'Visible' } else { 'Collapsed' }
    }
    if (-not $Script:Geladen[$Key]) {
        $Script:Geladen[$Key] = $true
        switch ($Key) {
            'Tr' { Lade-Grafikkarten; Lade-Probleme }
        }
    }
}

# Navigation: alle RadioButtons der Seitenleiste
function Finde-Kinder($Element, [type]$Typ) {
    for ($i = 0; $i -lt [Windows.Media.VisualTreeHelper]::GetChildrenCount($Element); $i++) {
        $c = [Windows.Media.VisualTreeHelper]::GetChild($Element, $i)
        if ($c -is $Typ) { $c }
        Finde-Kinder $c $Typ
    }
}

$Fenster.Add_Loaded({
    foreach ($rb in (Finde-Kinder $Fenster ([Windows.Controls.RadioButton]))) {
        $rb.Add_Checked({ Zeige-Seite $this.Tag })
    }
    try { Lade-Uebersicht } catch { Zeige-Fehler $_ }
})

$UI.AdminHinweis.Text = if ($Script:IstAdmin) { 'mit Administratorrechten' } else { 'ohne Adminrechte - Treiber und Wartung gesperrt' }
$UI.UebAktualisieren.Add_Click({ Lade-Uebersicht })
$UI.UebAutostartBtn.Add_Click({ Start-Process 'ms-settings:startupapps' })

$UI.TempAnalyse.Add_Click({ Temp-Analysieren })
$UI.TempLos.Add_Click({ Temp-Aufraeumen })

foreach ($P in 'Alt', 'Ord', 'Dup', 'Dl') {
    if ($UI["${P}Ordner"]) { $UI["${P}Ordner"].Text = $env:USERPROFILE }
    foreach ($k in 'Suchen', 'Waehlen', 'Alle', 'Keine', 'Zeigen', 'Bericht', 'Loeschen') {
        if ($UI["$P$k"]) { $UI["$P$k"].Tag = $P }
    }
    $UI["${P}Suchen"].Add_Click({ Datei-Suchen $this.Tag })
    $UI["${P}Zeigen"].Add_Click({ Datei-Zeigen $this.Tag })
    $UI["${P}Bericht"].Add_Click({ Datei-Bericht $this.Tag })
    if ($UI["${P}Loeschen"]) {
        $UI["${P}Loeschen"].Add_Click({ Datei-Loeschen $this.Tag })
        $UI["${P}Alle"].Add_Click({ Datei-Markieren $this.Tag $true })
        $UI["${P}Keine"].Add_Click({ Datei-Markieren $this.Tag $false })
        $UI["${P}Liste"].Tag = $P
        # Klick auf ein Häkchen -> Summe aktualisieren
        $UI["${P}Liste"].AddHandler([Windows.Controls.Primitives.ButtonBase]::ClickEvent,
            [Windows.RoutedEventHandler]{ param($s, $e) Datei-Info $s.Tag })
    }
    if ($UI["${P}Waehlen"]) {
        $UI["${P}Waehlen"].Add_Click({
            $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
            $dlg.SelectedPath = $UI["$($this.Tag)Ordner"].Text
            if ($dlg.ShowDialog() -eq 'OK') { $UI["$($this.Tag)Ordner"].Text = $dlg.SelectedPath }
        })
    }
}
$UI.DlInfo.Text = "Ordner: $Script:DownloadOrdner"

$UI.TrWuSuchen.Add_Click({ Wu-Suchen })
$UI.TrWuInstall.Add_Click({ Wu-Installieren })

$UI.WgListe.Add_Click({ Wg-Starte @('upgrade', '--include-unknown', '--accept-source-agreements') 'Suche Programm-Updates ...' })
$UI.WgAlle.Add_Click({
    if (Frage 'Alle Programme mit verfügbarem Update jetzt aktualisieren? Offene Programme werden dabei eventuell geschlossen.') {
        Wg-Starte @('upgrade', '--all', '--silent', '--accept-source-agreements', '--accept-package-agreements') 'Aktualisiere Programme ...'
    }
})

$UI.WaStart.Add_Click({ Wartung-Starten })

$Script:Timer = New-Object Windows.Threading.DispatcherTimer
$Script:Timer.Interval = [TimeSpan]::FromMilliseconds(250)
$Script:Timer.Add_Tick({ try { Timer-Tick } catch { Zeige-Fehler $_ } })
$Script:Timer.Start()

$Fenster.Add_Closing({
    param($s, $e)
    if ($Script:Aufgabe) {
        if (Frage 'Es läuft noch eine Aufgabe. Trotzdem beenden?') { try { $Script:Aufgabe.PS.Stop() } catch { } }
        else { $e.Cancel = $true }
    }
})

$Fenster.Dispatcher.Add_UnhandledException({
    param($s, $e)
    Zeige-Fehler $e.Exception
    $e.Handled = $true
})

[void]$Fenster.ShowDialog()
