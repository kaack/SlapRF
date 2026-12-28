---
title: Funk-Sweeps & TDMA
description: "Wie jeder ESP32-C5-Timer sein einzelnes Funkmodul in 20-ms-Zyklen aufteilt, Spokes per TDMA koordiniert und 5.8 GHz VTX-Kanäle direkt auf dem Chip überabtastet."
weight: 3
---

Jedes `ESP32-C5`-Board teilt sich ein einziges Funkmodul für die `5.8 GHz`-Copter-Erkennung und die drahtlose `2.4 GHz`-Kommunikation. Da es nicht gleichzeitig auf `5.8 GHz` empfangen und auf `2.4 GHz` senden kann, folgen alle Timer auf der Strecke einem synchronisierten `20 ms`-Zeitplan und führen in jedem `7 ms`-Messfenster ein On-Chip-Oversampling durch.

## Aufteilung jedes `20 ms`-Zyklus

Wähle unten einen Verbindungsmodus aus, um zu sehen, wie der Hub jeden `20 ms`-Zyklus zwischen `5.8 GHz`-Kanal-Sweeps und `2.4 GHz`-Verbindungen aufteilt:

{{< tabs >}}
  {{< tab name="Bluetooth-Modus" >}}
  {{< radio-schedule-chart mode="ble" title="Bluetooth-Modus: 20 ms Funkzyklus" >}}

  - **`0.0 bis 7.0 ms` (`5.8 GHz`-Messung)**: Schaltet den `2.4 GHz`-Sender ab und tastet aktive Pilotenkanäle mit `50` Sweeps/s ab.
  - **`7.0 bis 10.0 ms` (`2.4 GHz`-Spokes)**: Sendet das Sync-Beacon und sammelt `100 Hz`-Messwerte von gekoppelten Spokes.
  - **`10.0 bis 20.0 ms` (`2.4 GHz` Bluetooth & Schutzzeit)**: Lauscht `8.5 ms` lang auf `2.4 GHz` auf Bluetooth-LE-Abfragen; `1.5 ms` bleiben für Spoke-Beitritte und Frequenzwechsel.

  > [!TIP]
  > Sind keine drahtlosen Spokes gekoppelt, überspringt der Hub die Spoke-TDMA-Schlitze und erweitert die `5.8 GHz`-Messung auf **`48%` Einschaltdauer** (`9.6 ms` pro `20 ms`-Zyklus), während `10.4 ms` auf `2.4 GHz` für Bluetooth und die automatische Spoke-Erkennung reserviert bleiben.
  {{< /tab >}}
  {{< tab name="Wi-Fi-Modus" >}}
  {{< radio-schedule-chart mode="wifi" title="Wi-Fi-Modus: 20 ms Funkzyklus" >}}

  - **`0.0 bis 7.0 ms` & `10.0 bis 17.0 ms` (`5.8 GHz`-Messung)**: Führt zwei `7 ms`-Sweeps pro Zyklus aus (`100` Sweeps/s) und packt beide in ein einziges `20 ms`-UDP-Paket.
  - **`7.0 bis 10.0 ms` (`2.4 GHz`-Spokes)**: Sendet das Sync-Beacon und sammelt `100 Hz`-Messwerte von gekoppelten Spokes.
  - **`17.0 bis 20.0 ms` (`2.4 GHz` Wi-Fi & Schutzzeit)**: Sendet einen `2.0 ms` kurzen Wi-Fi-Burst an die App; `1.0 ms` bleibt für Spoke-Beitritte und Frequenzwechsel.

  > [!TIP]
  > Sind keine drahtlosen Spokes gekoppelt, überspringt der Hub ungenutzte TDMA-Schlitze und erweitert die `5.8 GHz`-Messung auf **`83%` Einschaltdauer** (`16.6 ms` pro `20 ms`-Zyklus, `700 Hz` Sprungrate), während `1.4 ms` für die Spoke-Erkennung und `2.0 ms` für Wi-Fi verbleiben.
  {{< /tab >}}
  {{< tab name="USB-Modus" >}}
  {{< radio-schedule-chart mode="usb" title="USB-Modus: 20 ms Funkzyklus" >}}

  - **`0.0 bis 7.0 ms` & `10.0 bis 17.0 ms` (`5.8 GHz`-Messung)**: Führt zwei `7 ms`-Sweeps pro Zyklus aus (`100` Sweeps/s) und überträgt direkt über USB-C ohne jegliche `2.4 GHz`-Sendezeit zur App.
  - **`7.0 bis 10.0 ms` (`2.4 GHz`-Spokes)**: Sendet das Sync-Beacon und sammelt `100 Hz`-Messwerte von gekoppelten Spokes.
  - **`17.0 bis 20.0 ms` (`2.4 GHz` Spoke-Join & Schutzzeit)**: Hält `2.4 GHz` für `3.0 ms` offen, um neu eingeschaltete Spokes aufzunehmen und LED-Befehle zu senden.

  > [!TIP]
  > Sind keine drahtlosen Spokes gekoppelt, überspringt der Hub ungenutzte TDMA-Schlitze und erweitert die `5.8 GHz`-Messung auf **`90%` Einschaltdauer** (`18.0 ms` pro `20 ms`-Zyklus, `800 Hz` Sprungrate). Sobald sich ein Spoke einschaltet und verbindet, wechselt der Hub automatisch zurück in den `3.0 ms`-TDMA-Zeitplan.
  {{< /tab >}}
  {{< tab name="Ethernet-Modus" >}}
  {{< radio-schedule-chart mode="eth" title="Ethernet-Modus: 20 ms Funkzyklus" >}}

  - **`0.0 bis 7.0 ms` & `10.0 bis 17.0 ms` (`5.8 GHz`-Messung)**: Der integrierte `ESP32-C5`-Koprozessor führt zwei `7 ms`-Sweeps pro Zyklus aus (`100` Sweeps/s) und leitet die Frames ohne `2.4 GHz`-Sendezeit zur App direkt an den `ESP32-P4`-Ethernet-Port weiter.
  - **`7.0 bis 10.0 ms` (`2.4 GHz`-Spokes)**: Sendet das Sync-Beacon und sammelt `100 Hz`-Messwerte von gekoppelten Spokes.
  - **`17.0 bis 20.0 ms` (`2.4 GHz` Spoke-Join & Schutzzeit)**: Hält `2.4 GHz` für `3.0 ms` offen, um neu eingeschaltete Spokes aufzunehmen und LED-Befehle zu senden.

  > [!TIP]
  > Sind keine drahtlosen Spokes gekoppelt, überspringt der integrierte `ESP32-C5`-Koprozessor ungenutzte TDMA-Schlitze und erweitert die `5.8 GHz`-Messung auf **`90%` Einschaltdauer** (`18.0 ms` pro `20 ms`-Zyklus, `600-800 Hz` Sprungrate). Sobald sich ein Spoke einschaltet und verbindet, kehrt er automatisch zum `3.0 ms`-TDMA-Zeitplan zurück.
  {{< /tab >}}
{{< /tabs >}}

## Spoke-Zeitschlitzverfahren (TDMA)

Auf einer Strecke mit mehreren Gates teilen sich bis zu `7` Timer einen einzigen `2.4 GHz`-Kanal. Würden Spokes zu zufälligen Zeitpunkten senden, würden ihre Pakete in der Luft kollidieren und benachbarte Gates bei der `5.8 GHz`-Messung stören.

SlapRF verhindert Kollisionen durch **TDMA (Time-Division Multiple Access)**. Alle `20 ms` verlassen sämtliche Timer gemeinsam das `2.4 GHz`-Band, messen bei Funkstille auf `5.8 GHz`, kehren bei `7.0 ms` auf `2.4 GHz` zurück und senden nacheinander in festen Mikrosekunden-Zeitschlitzen:

{{< tdma-slot-chart title="Detailansicht: 3.0 ms Spoke-TDMA-Fenster (7.0 bis 10.0 ms)" >}}

1. **Hub-Sync-Beacon (`7.0 bis 7.3 ms`, `300 us`)**: Direkt nach Ende von Sweep #1 bei `7.0 ms` sendet `H1` ein `27-Byte` großes Sync-Beacon mit der aktiven `5.8 GHz`-Frequenzliste für `8` Piloten und den RF-Gain-Werten pro Spoke. Jeder Spoke koppelt seine lokale Mikrosekundenuhr an den Empfang dieses Beacons (`t_cycle = t_beacon - 7000 us`), sodass alle `7` Timer ohne GPS oder Kabel synchron laufen.
2. **Feste `400 us`-Zeitschlitze pro Spoke (`7.3 bis 9.7 ms`)**: Beim Koppeln weist `H1` jedem Spoke einen von sechs festen `400 us`-Schlitzen zu (`T1` bei `7.3 ms` bis `T6` bei `9.3 ms`). Bei `6 Mbps` OFDM belegt das `62-Byte`-Paket eines Spokes `~160 us` Sendezeit und lässt `~240 us` stillen Schutzpuffer vor dem nächsten Spoke.
3. **3-fache Paketredundanz per gleitendem Fenster**: Obwohl jeder Spoke einmal alle `20 ms` sendet (`2` neue `100 Hz`-Sweeps), enthält sein `62-Byte`-Paket die **letzten `6` Sweeps (`60 ms` Verlauf)**. Jeder `10 ms`-Messwert wird in `3` aufeinanderfolgenden Paketen übertragen, sodass selbst bei zwei verlorenen Funkpaketen in Folge kein einziger Sektor-Gate-Messwert fehlt.
4. **Separates Join-Fenster (`19.0 bis 19.5 ms`)**: Neu eingeschaltete Spokes senden `JOIN`-Anfragen in versetzten `80 us`-Schlitzen am Ende des `20 ms`-Zyklus. Dadurch bleibt der Verbindungsaufbau vollständig außerhalb der Live-Datenschlitze von `7.3 bis 9.7 ms`.

## Ablauf eines `7 ms`-Sweeps (On-Chip-Oversampling)

Jeder Timer sendet alle `20 ms` ein kompaktes Paket an die SlapRF App (`50` Pakete pro Sekunde). USB-, Ethernet-, Wi-Fi- und Spoke-Timer packen **zwei** `7 ms`-Sweeps in jedes `20 ms`-Paket (`100 Hz`), während ein Bluetooth-Hub **einen** `7 ms`-Sweep pro `20 ms`-Paket überträgt (`50 Hz`).

Selbst ein einzelner `7 ms`-Sweep ist weit mehr als eine einzige Momentaufnahme. Klicke unten auf **Play** (oder pausiere und klicke auf einen Messblock), um zu verfolgen, wie der `ESP32-C5` in einem Lauf mit `4` Piloten (`R1`, `R3`, `R6`, `R8`) hin- und herspringt, bei jedem Besuch `512` Samples sammelt und Ausreißer verwirft, bevor er `1 Byte` pro Pilot packt:

{{< sweep-pingpong-chart title="Lauf mit 4 Piloten: Ablauf eines 7.0 ms 5.8 GHz Sweeps" >}}

In jedem `7 ms` langen `5.8 GHz`-Fenster führt das Funkmodul drei Schritte direkt auf dem Chip aus:

1. **`5 bis 6` Kanalbesuche verteilt über das `7 ms`-Fenster**: Das Abstimmen des analogen `5.8 GHz`-Synthesizers von einer Pilotenfrequenz zur nächsten dauert `~68 us`. In einem aktiven Lauf wechselt das Funkmodul `5 bis 6` Mal pro `7 ms`-Fenster über die Kanäle hin und her (mit mindestens `0.8 ms` Abstand), damit auch kurze Paket-Bursts digitaler VTX-Systeme zuverlässig erfasst werden.
2. **Kurzer `3.2 bis 12.8 us` Signal-Burst pro Besuch**: Ein einzelnes `12.5 ns`-ADC-Sample kann deinen Piloten nicht von einem Nachbar-Quad auf einem `37 MHz` entfernten Raceband-Kanal unterscheiden. Sobald die Frequenz eingeschwungen ist, zeichnet jeder Besuch einen zusammenhängenden Abschnitt von `256` bis `1,024` Samples (`3.2` bis `12.8 us`) mit `80 MS/s` auf und isoliert per On-Chip-Frequenzfilter (DFT) gezielt das `~10 MHz` breite Videosignal dieses Piloten.
3. **Ausreißer-Bereinigung und `1-Byte`-Packung (`0.5 dB`)**: Der Timer sortiert die `5 bis 6` Messwerte auf dem Chip, verwirft den höchsten und niedrigsten Ausreißer (etwa Einschwingtransienten oder Video-Sync-Einbrüche), mittelt die verbleibenden Werte und packt die Signalleistung jedes Piloten in **`1 Byte` (`0.5 dB`-Schritte)**. Bis zu `6` Sweeps passen gemeinsam in ein `62-Byte` kleines `20 ms`-Funkpaket, was die Sendezeit niedrig hält, ohne Messgenauigkeit einzubüßen.

| Piloten | Samples / Besuch | Besuche / `7 ms` | Samples gesamt / Pilot |
| :---: | :---: | :---: | :---: |
| `1` | `1,024` | `5 bis 6` | `5,120 bis 6,144` |
| `2 bis 4` | `512` | `5` | `2,560` |
| `5 bis 8` | `256` | `5` | `1,280` |

Wie die SlapRF App nach dem Empfang dieser Messwerte auf deinem Smartphone oder Computer die Glättungsverzögerung herausrechnet und Sprachansagen auslöst, erfährst du unter [Signalfilterung & Sprachansagen](../signal-filtering/).
