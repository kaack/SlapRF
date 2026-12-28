---
title: 5.8 GHz FSS-Abschirmbox
description: "Baue eine frequenzselektive 5-PCB-Gate-Box, die 5.8-GHz-Wandreflexionen in Hallen dämpft und 2.4-GHz-WLAN-, Bluetooth- sowie ExpressLRS-OSD-Signale durchlässt."
weight: 7
---

Die frequenzselektive `5.8 GHz` FSS-Abschirmbox (Frequency Selective Surface) legt gezielte Funkblenden um deinen Gate-Timer. Fünf identische `62 x 62 mm` PCBs dämpfen seitliche und bodennahe `5.8 GHz`-Videoreflexionen ab, lassen direkte `5.8 GHz`-Durchflüge von oben durch die offene Oberseite herein und lassen `2.4 GHz`-Funkverbindungen ungehindert durch die Seitenwände passieren.

{{< themed-image light="images/fss-shield-principle.jpg" dark="images/fss-shield-principle-dark.jpg" alt="Funktionsprinzip der 5.8 GHz FSS-Abschirmbox aus 5 PCBs" >}}

## Warum keine Metallfolie verwenden?

Jeder `ESP32-C5`-Timer nutzt denselben Funkpfad für die `5.8 GHz`-Zeitmessung und die `2.4 GHz`-Datenübertragung. Wickelt man einen Timer in Aluminium- oder Kupferfolie, blockiert das zwar seitliche `5.8 GHz`-Reflexionen, schneidet aber gleichzeitig `2.4 GHz`-WLAN, Bluetooth, ESP-NOW und ExpressLRS-Backpack-OSD-Pakete ab.

| Aufbau | `5.8 GHz` von oben (Gate) | `5.8 GHz` von Seiten & Boden | `2.4 GHz` Funkverbindungen |
| :--- | :--- | :--- | :--- |
| Nur Standardgehäuse | Durchlässig | Durchlässig (fängt Wandechos und Nachbarspuren ein) | Durchlässig |
| Geschlossene Metallfolie | Durchlässig | Blockiert | **Blockiert** (trennt WLAN, BLE und OSD) |
| **5.8 GHz FSS-Abschirmbox** | **Durchlässig (`+3.2 dB` Bodenreflexion)** | **Gedämpft (`~5 bis 8 dB`)** | **Durchlässig** |

Jede `62 x 62 mm` FR-4-Platine trägt `34` geätzte Kupferschleifen-Resonatoren, abgestimmt auf `5.8 GHz` (`170` Resonatoren über alle fünf Platten). Bei `5.8 GHz` geraten die Schleifen in Resonanz und reflektieren die Videoenergie vom Innenraum weg. Bei `2.4 GHz` sind die Schleifen elektrisch klein und lassen Datenpakete nahezu verlustfrei passieren.

## Gemessene Hallen-Flugergebnisse (`~8 dB` Gewinn)

{{< themed-image light="images/fss-measured-passes.jpg" dark="images/fss-measured-passes-dark.jpg" alt="Gemessene Gate-Durchflüge in der Halle ohne vs. mit der 5-PCB FSS-Abschirmbox" >}}

Wir haben die aufgebaute 5-PCB-Box in der Halle über direkt aufeinanderfolgende Akkus mit demselben `XIAO ESP32-C5`-Timer, flacher `FPC`-Antenne, identischem Kurs und `0%` HF-Empfindlichkeit (`-76.7 dBm` Eintrittsschwelle) vermessen:

| Messwert | Ohne FSS-Box | Mit abgestimmter 5-PCB FSS-Box | Gemessene Änderung |
| :--- | :--- | :--- | :--- |
| **Spitzenwert im Gate (von oben)** | `-69.6 dBm` | **`-66.4 dBm`** | **`+3.2 dB` stärker** (untere FSS-Platine reflektiert nach oben) |
| **Grundrauschen im Raum** | `-81.6 dBm` | **`-86.9 dBm`** (erreicht `-89 dBm` Grundpegel) | **`-5.3 dB` ruhiger** (`~70%` der Raumecho-Leistung blockiert) |
| **Kontrast Gate zu Raum** | `12.0 dB` (nur durch Distanz) | **`20.5 dB`** (`12.0 + 8.5 dB`) | **`+8.5 dB` (`~86%` Gewinn beim Leistungskontrast)** |
| **Direkte Platinendämpfung (Deckeltest)** | `-66.4 dBm` (oben offen) | **`-73.7 dBm`** (6. Platine als Deckel) | **`-7.3 dB` Dämpfung** (`~81%` der `5.8 GHz`-Leistung blockiert) |
| **Stärkstes Wandecho abseits vom Gate** | `-69.4 dBm` (Fehlauslösung über Schwelle) | **Blieb unter `-76.7 dBm` Eintrittsschwelle** | **`0` Fehlauslösungen** über `12` aufeinanderfolgende Hallenrunden |

Warum misst eine reale, oben offene `62 mm`-Box `5 bis 8 dB` Dämpfung statt idealisierter Simulationswerte einer unendlichen Wand? An einer kompakten, oben offenen Box beugen sich `5.8 GHz`-Wellen leicht über die Oberkante und reflektieren an Hallendecken nach unten. Trotzdem ergibt die Kombination aus `-5.3 dB` Seitendämpfung und `+3.2 dB` Bodenreflexion nach oben volle **`+8.5 dB`** (`~7x` Leistungstrennung) zusätzlich zum natürlichen Distanzabfall. Unruhige Hallensignale werden zu scharfen Einzelspitzen beim Durchflug, während `100 Hz` WLAN-Telemetrie und ExpressLRS-Brillen-OSD ohne Aussetzer weiterlaufen.

## Interaktives 3D-Modell & Downloads

Ziehe das Modell zum Drehen der 5-PCB-Box, wechsle zwischen **Assembled**, **Exploded** und **Print Plate**, oder blende **3D Frame**, **5 FSS PCBs** und **Timer** in der Röntgenansicht ein. Über die Schaltflächen unten rechts lädst du den 3D-druckbaren Eckrahmen (`.3mf`) und das PCB-Fertigungsarchiv (`Gerber .zip`) herunter:

{{< case-viewer title="5.8 GHz FSS-Abschirmbox (5 PCBs)" model="models/slaprf-fss-pcb-frame.3mf" gerber="models/jlcpcb-slaprf-fss-5g8-panel.zip" >}}

## Benötigte Teile

| Bauteil | Menge | Hinweise & Fertigungswerte |
| :--- | :--- | :--- |
| **FSS-PCB 5er-Pack** | `1` Satz (`5` identische `62 x 62 mm` Platinen) | Lade [`jlcpcb-slaprf-fss-5g8-panel.zip`](/docs/models/jlcpcb-slaprf-fss-5g8-panel.zip) bei JLCPCB oder einem anderen Platinenfertiger hoch: `2 Layers`, `1.6 mm` FR-4, `1 oz` Kupferauflage, `HASL`-Oberfläche, `Qty = 5`. Ein günstiges 5er-Standardpaket ergibt eine komplette Box (`1` Boden + `4` Wände). |
| **3D-gedruckter Rahmen** | `1` Druckplatte (`9` Teile, `~22 g`) | Drucke [`slaprf-fss-pcb-frame.3mf`](/docs/models/slaprf-fss-pcb-frame.3mf) aus `PLA` oder `PETG` mit `0.20 mm` Schichthöhe, `15%` Infill und **ohne Stützstrukturen**. Enthält `1` Bodenplatte `Flat Base` (`USB`), `4` untere Eckkappen (`B`) und `4` obere Eckkappen (`T`). |
| **Doppelseitiges Klettband** | `1` kurzer Streifen (`~20 x 30 mm`) | Fixiert einen **WS C5 Zero**, **XIAO ESP32-C5** oder **WS C5 Mini Kit** im Gehäuse flach auf der `Flat Base` (die längeren Boards `WS C5 Pico` und `WS C5 WiFi6 Kit` passen nicht in den `62 x 62 mm` Innenraum). |

## Zusammenbau

{{< themed-image light="images/fss-shield-assembly-steps.jpg" dark="images/fss-shield-assembly-steps-dark.jpg" alt="Zusammenbau der 5.8 GHz FSS-Abschirmbox in 3 Schritten" >}}

Jedes Druckteil trägt eine eingeprägte Markierung (`USB` auf der `Flat Base`, `B` auf der Unterseite der vier unteren Eckkappen und `T` auf der Oberseite der vier oberen Eckkappen). Schrauben, Klebstoff oder Werkzeug werden nicht benötigt:

1. **Rahmen drucken**: Drucke `slaprf-fss-pcb-frame.3mf` aus `PLA` oder `PETG` ohne Stützstrukturen. Alle neun Teile liegen flach vorausgerichtet auf dem Druckbett.
2. **Bodenpaket in die `B`-Eckkappen schieben**: Lege die gedruckte `Flat Base` (`USB`-Markierung nach oben) direkt auf eine FSS-Platine (`Boden-PCB #1`), sodass beide `USB`-Randaussparungen fluchten. Schiebe die vier unteren **`B`**-Eckkappen seitlich auf die vier Ecken, bis die Klemmrippen beide Platten fest greifen.
3. **Timer flach am Boden befestigen**: Klebe den Timer samt Gehäuse und Antenne mit doppelseitigem Klettband mittig und flach auf die `Flat Base`. Führe das `USB-C`-Stromkabel durch die untere `USB`-Aussparung nach außen.
4. **Alle vier Wand-PCBs mit Kerbe nach oben einsetzen**: Schiebe die übrigen vier FSS-Platinen von oben in die senkrechten Schlitze der **`B`**-Eckkappen, wobei **alle vier Kerben nach oben** zum oberen Rand zeigen.
5. **Obere `T`-Eckkappen aufdrücken**: Drücke die vier oberen **`T`**-Eckkappen von oben auf die Ecken, um alle vier Wände zu einem stabilen Würfel zu verriegeln.

## Wichtige Platzierungsregeln

Bei den Hallentests hatten zwei Aufbaudetails den größten Einfluss auf die tatsächliche Dämpfung:

- **Timer und Antenne flach auf dem Boden halten**: Stelle keine Antenne senkrecht in Richtung der offenen Oberkante auf. Nur flach auf der `Flat Base` montiert liegt die Antenne tief im Funkschatten aller vier `62 mm` hohen FSS-Wände und nutzt die `+3.2 dB` Reflexionsverstärkung der Boden-PCB direkt nach oben ins Gate.
- **Alle vier Seitenwände mit der Kerbe nach oben einsetzen**: Jede `62 x 62 mm` Platine besitzt eine `13.4 x 8.2 mm` Randaussparung, damit alle fünf Platten dasselbe Layout nutzen. Nur die untere Boden-PCB nutzt diese Aussparung für das `USB-C`-Kabel unter der Vorderwand. Zeigen die Kerben der vier Seitenwände nach oben, entstehen auf Antennenhöhe keine seitlichen Lücken.
- **Externe Akkus außerhalb der Box ablegen**: Lege deine USB-Powerbank außerhalb der FSS-Box auf den Boden, damit die metallischen Akkuzellen weder über noch neben der Timer-Antenne liegen.

## Referenz

Die gefaltete vierarmige Quadrat-Ringresonator-Geometrie basiert auf FSS-Untersuchungen auf `1.6 mm` FR-4-Substraten (siehe T.Y. Hong et al., *"Study of 5.8 GHz Band-Stop Frequency Selective Surface (FSS)"*, *International Journal of Integrated Engineering*, Vol. 11, Nr. 4, S. 244-251, 2019, [DOI: 10.30880/ijie.2019.11.04.028](https://doi.org/10.30880/ijie.2019.11.04.028)).
