---
title: Einzel- & Clubtraining
weight: 1
audience: [pilots, practice_directors]
---

Richte eine Trainingssession mit einem Gate ein, fliege sofort mit dem integrierten KI-Detektor oder klassischen DSP-Schwellen los und lass dir Rundenzeiten per Sprachansage vorlesen.

## Voraussetzungen

Installiere die [SlapRF App](../../getting-started/installation) auf deinem Smartphone, Tablet oder Computer und halte einen geflashten [Hub-Timer](../../hardware/flashing) bereit.

## Training einrichten

{{% steps %}}

### Hub auswählen & verbinden

Öffne **Netzwerk** und wähle im Dropdown **Zeitnahmesystem** deinen Verbindungsmodus:
- **SlapRF (Bluetooth)**: Versorge deinen Hub am Start-/Ziel-Gate mit Strom, tippe auf **Gerät koppeln** oder **Verbinden** und wähle deinen Hub aus.
- **SlapRF (Wi-Fi)**: Versorge deinen Hub am Start-/Ziel-Gate mit Strom, verbinde dich mit seinem WLAN-Hotspot oder deinem gemeinsamen `2.4 GHz`-Router und tippe auf **Verbinden** oder **Suchen**.
- **SlapRF (USB)**: Schließe deinen Hub per USB-C an dein Smartphone oder deinen Computer an und tippe auf **USB verbinden**.

Prüfe, ob der verbundene Timer-Chip eine grüne Live-Anzeige zeigt.

### Piloten hinzufügen

Öffne **Piloten** und trage für jeden Piloten das Callsign, optional eine Lautschrift für Sprachansagen sowie den Standardkanal auf `5.8 GHz` ein.

### Strecke & Durchflugdetektor konfigurieren

Öffne **Training**, wähle oder erstelle eine Trainingssession und wechsle zum Tab **Strecke**:
- Prüfe, ob dein aktiver Gate-Timer auf der Streckenlinie sitzt und die Zielflagge für Start / Ziel ausgewählt ist.
- Wähle in der Karte **Durchflugdetektor** zwischen **AI** und **DSP**. **AI** nutzt das integrierte Modell `SlapRF Base` ohne Schwelleneinstellung. **DSP** nutzt klassische `Enter`- und `Exit`-Schwellen in dBm.
- Passe bei Bedarf die **Zeitnahmeregeln** an. Jede Trainingssession speichert ihr Streckenlayout und ihre Zeitnahmeregeln unabhängig.

### Losfliegen

Öffne in deiner **Trainingssession** den Tab **Piloten**, weise die aktiven Pilotenkanäle zu, tippe auf **Start** und fliege los:
- **Im KI-Modus**: Arme deinen Copter und fliege durch das Start-/Ziel-Gate. `SlapRF Base` erkennt Durchflüge sofort ohne Kalibrierung. Eigene Modelle kannst du später unter [KI-Erkennung & Training](../ai-crossing-detection) feinabstimmen oder trainieren.
- **Im DSP-Modus**: Fliege 2 bis 3 saubere Durchflüge durch das Gate. Gates starten bei `-58 dBm` Eintrittsschwelle und `-68 dBm` Austrittsschwelle und bleiben fest, bis du sie änderst. Öffne den Tab **Signale**, um die Regler **Eintritt** und **Austritt** zu ziehen, oder tippe auf **Kalibrieren**, um die Schwellen per Klick an deine letzten Durchflüge anzupassen.

{{% /steps %}}

## DSP-Schwellen abstimmen

Im **DSP**-Modus starten Gates bei `-58 dBm` Eintritt und `-68 dBm` Austritt und verschieben sich niemals von selbst. Um ein Gate nach einigen Durchflügen anzupassen, öffne **Signale**, wähle deinen Timer-Chip und ziehe die Regler **Eintritt** und **Austritt**, tippe auf **Kalibrieren** oder öffne **Feinabstimmung**:

| Parameter | Einstellhilfe |
| :--- | :--- |
| 5.8 GHz RF-Empfindlichkeit (`0%` bis `100%`) | Hardware-Empfangsverstärkung auf `5.8 GHz` (`±20 dB`, Standard `50%`; die `2.4 GHz`-Verbindung bleibt unberührt). Schiebe den Regler in Hallen Richtung **`Indoor Whoop` (`0%`)**, um Wand- und Deckenreflexionen sowie Übersprechen benachbarter Bahnen zu dämpfen, oder im Freien bei großen Gates Richtung **`Offenes Feld` (`100%`)**. |
| Eintrittsschwelle (`dBm`) | Signalpegel, der einen Durchflug startet. Erhöhe ihn Richtung `0 dBm`, falls Nachbarbahnen Fehlrunden auslösen, oder senke ihn ab, falls schnelle Durchflüge fehlen. |
| Austrittsschwelle (`dBm`) | Signalpegel, der das Durchflugfenster schließt. Halte ihn `6` bis `12 dBm` unter der Eintrittsschwelle, um Doppelauslösungen zu vermeiden. |
| Min. Rundenzeit (`s`) | Mindestzeit in Sekunden zwischen zwei gültigen Runden desselben Piloten. |

Jeder Timer mit eigenen Anpassungen zeigt in **Signale** und **Strecke** eine hellblaue Markierung. Tippe in **Signale** jederzeit auf **Kalibrierung zurücksetzen**, um die Standardwerte wiederherzustellen.

## Sprach- & Audioansagen

Aktiviere **Ton bei Durchflug** im Tab **Strecke** deiner Session, um bei jedem erfassten Durchflug sofort einen Signalton zu hören. Öffne **Einstellungen -> Ansager**, um Offline-Stimme, Lautstärke und Ansagestil festzulegen.

## Runden & Akkuwechsel-Pausen prüfen

Öffne in deiner **Trainingssession** den Tab **Auswertung**, um Runden mit ausgelassenem Gate zu streichen, Fehlauslösungen im Signalverlauf zu korrigieren oder Akkuwechsel über eine **Pause** zu trennen. Alle Details findest du unter [Runden & Pausen verwalten](../managing-laps).
