---
title: KI-Durchflugerkennung & Training
linkTitle: KI-Erkennung & Training
weight: 3
audience: [practice_directors, race_directors]
---

SlapRF unterstützt zwei Modi zur Durchflugerkennung am Gate: einen **KI**-Detektor und einen klassischen **DSP**-Schwellendetektor. Die Gate-Timer übertragen rohe `5.8 GHz`-Signalmesswerte, während der Detektor direkt in der SlapRF App auf deinem Smartphone, Tablet oder Computer läuft. Im Tab **Strecke** kannst du jederzeit zwischen KI und DSP wechseln.

## KI- vs. DSP-Erkennung

| Modus | Funktionsweise | Ideal für |
| :--- | :--- | :--- |
| **AI** | Erkennt die Signalform eines `5.8 GHz`-Gate-Durchflugs per neuronalem Netz (`1D-TCN`) ganz ohne dBm-Schwellenkonfiguration. | Sofortiges Losfliegen mit unterschiedlichen VTX-Leistungen, Multi-Gate-Strecken und Hallen mit starken Reflexionen. |
| **DSP** | Startet einen Durchflug, sobald das Signal über `Enter dBm` steigt, verfolgt den Spitzenwert und schließt ihn unterhalb von `Exit dBm`. | Manuelle dBm-Schwellenkontrolle, Reichweitentests zu Fuß und Setups mit festen Schwellenlinien. |

## Sofort losfliegen mit `SlapRF Base`

SlapRF bringt das integrierte Modell **`SlapRF Base (1P)`** mit, das auf realer Multi-Gate-Flugtelemetrie vortrainiert wurde. Vor dem Start ist keine Schwellenkalibrierung nötig.

1. Öffne im **Training** oder in **Rennen** den Tab **Strecke** deiner Session.
2. Wähle in der Karte **Durchflugdetektor** die Option **`AI`**.
3. Prüfe, ob im Modellmenü **`SlapRF Base (1P)`** ausgewählt ist.
4. Schalte unter **Zeitnahmeregeln** die Option **Ton bei Durchflug** ein oder aus.

> [!TIP]
> Lasse **`2L Tune`** bei normalen Flügen mit `SlapRF Base` oder einem eigenen Modell ausgeschaltet. Aktiviere die Funktion nur, wenn sich das Modell auf einem ungewohnten Gate-Aufbau nach den ersten zwei Runden automatisch anpassen soll.

## Auf klassische DSP-Schwellen wechseln

Wenn du manuelle `Enter`- und `Exit`-Schwellenlinien bevorzugst, stelle den Detektor auf **DSP** um. Unter [Signalfilterung & Ansagen](../../timing-accuracy/signal-filtering) findest du eine interaktive Vorschau, wie DSP verrauschte VTX-Signale glättet.

1. Öffne im **Training** oder in **Rennen** den Tab **Strecke** und wähle in der Karte **Durchflugdetektor** die Option **`DSP`**.
2. Starte deine Session und fliege 2 bis 3 Durchflüge durch das Gate. Gates starten mit `-58 dBm` Eintrittsschwelle und `-68 dBm` Austrittsschwelle und bleiben unverändert, bis du sie anpasst.
3. Öffne **Signale**, wähle einen Timer-Chip und ziehe die Regler **Eintritt** und **Austritt**, tippe auf **Kalibrieren** oder öffne **Feinabstimmung**:
   - **Eintrittsschwelle (`dBm`)**: Erhöhe den Wert Richtung `0 dBm`, wenn Nachbarbahnen Fehlauslösungen verursachen. Senke ihn ab, wenn schnelle oder weite Durchflüge fehlen.
   - **Austrittsschwelle (`dBm`)**: Halte den Wert `6 dB` bis `12 dB` unter der **Eintrittsschwelle**, damit kurze Signaleinbrüche einen Durchflug nicht doppelt zählen.
   - **Ton bei Durchflug**: Wähle **`Aus`**, **`Eintritt`**, **`Spitze`** oder **`Austritt`**.

## Eigenes KI-Modell trainieren oder feinabstimmen

`SlapRF Base` funktioniert sofort ohne Einrichtung. Bei Bedarf kannst du `SlapRF Base` jedoch mit deinen eigenen Sessions feinabstimmen oder ein eigenes Modell für eine bestimmte VTX-Leistung, Antennenpolarisation, Sporthalle oder enge Gate-Abstände trainieren.

SlapRF zeichnet während jeder **Trainingssession** automatisch rohe `.rfbin`-RSSI-Signalverläufe auf.

{{% steps %}}

### Trainingssession aufzeichnen

Verbinde deine Timer, starte eine **Trainingssession** und fliege einen oder mehrere Akkus in normalem Tempo. Pausiere die Session nach der Landung.

### Durchflüge prüfen und bereinigen

Öffne in deiner **Trainingssession** den Tab **Auswertung** und klicke bei Runde 1 auf **RSSI**, um den Signalverlaufs-Editor für einzelne Runden zu öffnen:
- Blättere in der Diagramm-Werkzeugleiste mit **Zurück** und **Weiter** durch alle Runden.
- Wenn du zwischendurch ohne Pause den Akku gewechselt hast, klicke während der Flugpause oben im Fenster auf **Pause**, damit die Standzeit aus Runden und Trainingsdaten ausgeschlossen wird.
- Um fehlende oder falsche Durchflüge zu korrigieren, entsperre das Diagramm (`Schloss`-Symbol), klicke auf **`+`**, um einen fehlenden Durchflug auf der RSSI-Spitze zu setzen, ziehe vorhandene Marker auf das echte Maximum oder lösche Fehlauslösungen mit **`×`**.
- In den Desktop-Versionen kannst du außerdem auf **Auto-Label** klicken, um Gate-Durchflüge automatisch in Streckenreihenfolge zu markieren.

### Im KI-Training feinabstimmen oder neu trainieren

Öffne in deiner **Trainingssession** den Tab **KI-Training**:
- **Bestehendes Modell feinabstimmen (Empfohlen)**: Wähle **`SlapRF Base`** (oder ein anderes trainiertes Modell) in der Modellliste. Aktiviere **Andere Trainings einbeziehen**, wenn du mehrere Sessions kombinieren möchtest, und klicke auf **Feinabstimmen**. SlapRF lässt das Originalmodell unverändert, speichert eine neue Kopie namens **`SlapRF Base FT`** (bei weiteren Läufen **`SlapRF Base FT (1)`**, **`SlapRF Base FT (2)`** usw.) und wählt diese automatisch aus.
- **Benanntes Modell anlegen (Neu trainieren oder feinabstimmen)**: Gib unter **Modell suchen oder hinzufügen...** einen Namen ein und klicke auf **`+ Hinzufügen`**. Stelle **Basismodell** auf **`Leer (von Grund auf trainieren)`** und klicke auf **Trainieren**, oder wähle ein bestehendes Modell unter **Basismodell** und klicke auf **Feinabstimmen**, um es unter deinem neuen Modellnamen anzupassen.

### Genauigkeit vergleichen und aktivieren

Sobald das Training abgeschlossen ist (auf Laptop oder Smartphone meist unter 90 Sekunden), prüfe die Vergleichskarte **DSP vs. KI** (`Erkannte Durchflüge`, `Fehlauslösungen` und `Genauigkeit`). Wähle dein neues Modell unter **Strecke -> Durchflugdetektor**, um damit im **Training** oder in **Rennen** zu fliegen.

{{% /steps %}}

## Modelle und Datensätze zwischen Geräten teilen

Nutze unten im Tab **KI-Training** die Schaltflächen **Paket exportieren** und **Paket importieren**, um ein portables `.tar.gz`-Archiv mit markierten Trainingssessions, `.rfbin`-Signalverläufen und trainierten Modellen zwischen Smartphone und Desktop-Computer zu übertragen.
