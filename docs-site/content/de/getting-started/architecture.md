---
title: Architektur & Modi
weight: 1
---

SlapRF trennt die Zeitmesssoftware auf deinem Smartphone oder Laptop von kleinen 5.8 GHz Sensoren an den Gates. Dadurch bleibt die Strecken-Hardware einfach und günstig, während du am Pilotentisch die volle Rennkontrolle behältst.

## Systemübersicht

Jeder Gate-Timer empfängt aktive 5.8 GHz Videosignale der Drohnen und überträgt die Signalstärke live an dein Smartphone oder deinen Laptop. Die SlapRF App filtert das Signal, erkennt Durchflüge, berechnet Runden- und Sektorzeiten, gibt Ergebnisse per Sprachansage aus und speichert deine Sessions.

```mermaid
flowchart LR
    subgraph Bench["Pilotentisch"]
        App["<b>SlapRF App</b><br/>Smartphone oder Laptop"]
    end

    subgraph Track["FPV-Strecke"]
        H1["<b>Hub</b><br/>Start-/Ziel-Gate"]
        T1["<b>Spoke 1</b><br/>Sektor-Gate"]
        T2["<b>Weitere Spokes</b><br/>Bis zu 6 Sektor-Gates"]
    end

    App <-->|"BLE, Wi-Fi, USB oder PoE"| H1
    H1 <-->|"2.4 GHz<br/>Funk"| T1
    H1 <-->|"2.4 GHz<br/>Funk"| T2
```

## Hub-Verbindungsmodi

Jede SlapRF-Strecke nutzt einen zentralen **Hub**-Timer, der mit deinem Smartphone oder Laptop verbunden ist, sowie bis zu 6 optionale **Spoke**-Timer an weiteren Gates für Sektorzeiten. Jeder Hub-Modus unterstützt Einzel-Gate-Runden und Multi-Gate-Sektorzeiten, und alle Spokes nutzen dieselbe Firmware unabhängig vom gewählten Hub-Modus.

Wechsle unten zwischen den Tabs, um die Verbindungsarten des Hubs zu vergleichen:

{{< tabs >}}
  {{< tab name="Bluetooth-Modus" >}}
  Der Bluetooth-Modus kommt ganz ohne Kabel zwischen Strecke und Pilotentisch aus, während dein Smartphone oder Laptop mit seinem normalen WLAN oder Mobilfunknetz verbunden bleibt.

  Platziere einen akkubetriebenen Hub am Start-/Ziel-Gate und verbinde dein Smartphone, Tablet oder deinen Laptop per Bluetooth. Optionale Spoke-Timer an weiteren Gates verbinden sich kabellos mit dem Hub.

  {{< themed-image light="/images/slaprf-setup-ble.jpg" dark="/images/slaprf-setup-ble-dark.jpg" alt="SlapRF Bluetooth-Modus" >}}

  | Spezifikation | Bluetooth-Modus |
  | :--- | :--- |
  | Flasher-Option | `Bluetooth` |
  | Host-Verbindung | Bluetooth LE |
  | Hub-Abtastrate | `50 Hz` |
  | Spoke-Abtastrate | `100 Hz` |
  | Unterstützte Boards | Alle 6 DIY-Gate-Timer-Boards |
  | Hub-Stromversorgung | Akku oder USB-Powerbank |
  | Hub-Position | Start-/Ziel-Gate |
  | Max. Gates auf Strecke | Bis zu `7` |
  | Internetzugang | Aktiv über normales WLAN oder Mobilfunk |
  | Verbindungsverzögerung | `15-20 ms` |
  {{< /tab >}}
  {{< tab name="Wi-Fi-Hotspot-Modus" >}}
  Im Wi-Fi-Hotspot-Modus arbeitet der Hub kabellos am Start-/Ziel-Gate mit der vollen Abtastrate von `100 Hz` ganz ohne separaten Router auf dem Feld.

  Flashe den Hub im [Firmware-Flasher](../../hardware/flashing/) mit **Create Hotspot** und schalte ihn am Start-/Ziel-Gate ein. Verbinde dein Gerät mit dem WLAN-Hotspot des Timers, öffne **Netzwerk**, wähle **`SlapRF (Wi-Fi)`** und tippe auf **Verbinden**.

  {{< themed-image light="/images/slaprf-setup-wifi-ap.jpg" dark="/images/slaprf-setup-wifi-ap-dark.jpg" alt="SlapRF Wi-Fi-Hotspot-Modus" >}}

  | Spezifikation | Wi-Fi-Hotspot-Modus |
  | :--- | :--- |
  | Flasher-Option | `Create Hotspot` |
  | Host-Verbindung | `2.4 GHz` Timer-Hotspot |
  | Hub-Abtastrate | `100 Hz` |
  | Spoke-Abtastrate | `100 Hz` |
  | Unterstützte Boards | Alle 6 DIY-Gate-Timer-Boards |
  | Hub-Stromversorgung | Akku oder USB-Powerbank |
  | Hub-Position | Start-/Ziel-Gate, `10-15 m` Reichweite |
  | Max. Gates auf Strecke | Bis zu `7` |
  | Internetzugang | Offline auf Geräten ohne Mobilfunk |
  | Verbindungsverzögerung | `8-20 ms` |
  {{< /tab >}}
  {{< tab name="Wi-Fi-Netzwerkmodus" >}}
  Im Wi-Fi-Netzwerkmodus verbindet sich der Hub mit einem vorhandenen `2.4 GHz` WLAN-Router, sodass Smartphone, Tablet oder Laptop vollen Zugriff auf das lokale Netzwerk und das Internet behalten.

  Flashe den Hub im [Firmware-Flasher](../../hardware/flashing/) mit **Join Wi-Fi Network**, trage deine WLAN-Zugangsdaten ein und schalte ihn am Start-/Ziel-Gate ein. Öffne auf einem Gerät im selben WLAN **Netzwerk**, wähle **`SlapRF (Wi-Fi)`** und tippe auf **Verbinden**.

  {{< themed-image light="/images/slaprf-setup-wifi-sta.jpg" dark="/images/slaprf-setup-wifi-sta-dark.jpg" alt="SlapRF Wi-Fi-Netzwerkmodus" >}}

  | Spezifikation | Wi-Fi-Netzwerkmodus |
  | :--- | :--- |
  | Flasher-Option | `Join Wi-Fi Network` |
  | Host-Verbindung | Gemeinsamer `2.4 GHz` WLAN-Router |
  | Hub-Abtastrate | `100 Hz` |
  | Spoke-Abtastrate | `100 Hz` |
  | Unterstützte Boards | Alle 6 DIY-Gate-Timer-Boards |
  | Hub-Stromversorgung | Akku oder USB-Powerbank |
  | Hub-Position | Start-/Ziel-Gate, in Router-Reichweite |
  | Max. Gates auf Strecke | Bis zu `7` |
  | Internetzugang | Aktiv über gemeinsamen WLAN-Router |
  | Verbindungsverzögerung | `8-20 ms` |
  {{< /tab >}}
  {{< tab name="USB-Modus" >}}
  Der USB-Modus verbindet den Hub über ein USB-C-Datenkabel direkt mit deinem Laptop oder Android-Gerät und bietet die geringste Verzögerung.

  Dein Laptop oder Android-Gerät versorgt den Hub direkt über USB mit Strom, sodass kein Akku nötig ist. Platziere akkubetriebene Spoke-Timer an den Gates oder stelle den Hub selbst an das Start-/Ziel-Gate, sofern dein USB-Kabel ausreicht.

  {{< themed-image light="/images/slaprf-setup.jpg" dark="/images/slaprf-setup-dark.jpg" alt="SlapRF USB-Modus" >}}

  | Spezifikation | USB-Modus |
  | :--- | :--- |
  | Flasher-Option | `USB cable` |
  | Host-Verbindung | USB-C-Datenkabel |
  | Hub-Abtastrate | `100 Hz` |
  | Spoke-Abtastrate | `100 Hz` |
  | Unterstützte Boards | Alle 6 DIY-Gate-Timer-Boards |
  | Hub-Stromversorgung | Über den USB-Port des Host-Geräts |
  | Hub-Position | Pilotentisch oder Start-/Ziel-Gate |
  | Max. Gates auf Strecke | Bis zu `7` |
  | Internetzugang | Aktiv über WLAN, Ethernet oder Mobilfunk des Hosts |
  | Verbindungsverzögerung | `< 0.2 ms` |
  {{< /tab >}}
  {{< tab name="PoE-Netzwerkmodus" >}}
  Der PoE-Netzwerkmodus überträgt Strom und kabelgebundenes Ethernet über ein einziges Netzwerkkabel bis zu `100 m` weit zum Start-/Ziel-Gate.

  Flashe ein `Waveshare ESP32-P4-NANO-WIFI6-DB-KIT-B` als **Ethernet**-Hub und versorge es über einen [PoE-Switch](../../hardware/poe-ethernet/) am Pilotentisch. Das Start-/Ziel-Gate benötigt keinen Akku, und optionale Spoke-Timer an weiteren Gates verbinden sich kabellos.

  {{< themed-image light="/images/slaprf-setup-poe.jpg" dark="/images/slaprf-setup-poe-dark.jpg" alt="SlapRF PoE-Modus" >}}

  | Spezifikation | PoE-Netzwerkmodus |
  | :--- | :--- |
  | Flasher-Option | `Ethernet` |
  | Host-Verbindung | Kabelgebundenes `100 Mbps` PoE-Ethernet |
  | Hub-Abtastrate | `100 Hz` |
  | Spoke-Abtastrate | `100 Hz` |
  | Unterstützte Boards | `Waveshare ESP32-P4-NANO-WIFI6-DB-KIT-B` |
  | Hub-Stromversorgung | `802.3af` PoE-Netzwerkkabel |
  | Hub-Position | Start-/Ziel-Gate, bis zu `100 m` Kabellänge |
  | Max. Gates auf Strecke | Bis zu `7` |
  | Internetzugang | Aktiv über WLAN des Hosts oder LAN-Router |
  | Verbindungsverzögerung | `< 0.5 ms` |
  {{< /tab >}}
{{< /tabs >}}

Unter [Funk-Sweeps & TDMA](../../timing-accuracy/radio-sweeps/) siehst du interaktiv, wie das Funkmodul des Timers die Sendezeit zwischen der 5.8 GHz Drohnenerkennung und der kabellosen 2.4 GHz Kommunikation aufteilt. Im selben `2.4 GHz`-Zeitfenster kann der Hub außerdem Live-Rundenzeiten und VTX-Kanalwechsel direkt an Videobrillen und ExpressLRS-Fernsteuerungen senden; siehe [OSD-Rundenzeiten](../../journeys/osd-lap-timing/) und [VTX-Steuerung im Rennen](../../journeys/vtx-control/).

> [!TIP]
> **Welchen Modus solltest du wählen?**
> - **Bluetooth**: Schnellstes kabelloses Setup auf Smartphone oder Tablet ohne WLAN-Wechsel.
> - **Wi-Fi**: Schnellere kabellose `100 Hz`-Abtastung am Start-/Ziel-Gate. Nutze **Create Hotspot** auf freiem Feld oder **Join Wi-Fi Network**, wenn ein `2.4 GHz`-Router in Reichweite ist.
> - **USB oder PoE**: Ideal für feste Strecken und organisierte Rennen, bei denen feste Stromversorgung und minimale Latenz zählen.
