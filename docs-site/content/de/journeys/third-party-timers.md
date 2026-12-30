---
title: Drittanbieter-Timer (FPVGate, RotorHazard & LapRF)
linkTitle: Drittanbieter-Timer
weight: 6
audience: [practice_directors, race_directors]
---

Verbinde die SlapRF App per WLAN, Ethernet oder USB mit FPVGate-, RotorHazard- oder ImmersionRC LapRF 8-Way-Timern, während die vorhandene Firmware auf deinem Timer unverändert bleibt.

## Modus wählen

Öffne **Netzwerk** in der SlapRF App und wähle deine Hardware im Dropdown **Zeitnahmesystem**:

| Dropdown-Option | Verbindung | Hardware & Einsatzzweck |
| :--- | :--- | :--- |
| **FPVGate (Network)** | WLAN oder Ethernet | [FPVGate C5MK AIO](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO), [Novacore AIO](https://fpvgate.xyz/shop?id=FPVGate-AIO) oder DIY-S3-Timer per WLAN oder Ethernet auf jeder Plattform. |
| **FPVGate (USB Net)** | S3 USB-C (`RNDIS`) | [FPVGate C5MK AIO](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO), [Novacore AIO](https://fpvgate.xyz/shop?id=FPVGate-AIO) oder DIY-S3-Timer über den **S3**-USB-C-Anschluss unter Windows oder Linux. |
| **FPVGate (USB Serial)** | USB seriell | [FPVGate C5MK Standalone](https://fpvgate.xyz/c5.html)-Empfängerplatine per USB-C direkt am Computer oder Android-Smartphone ohne S3-Board. |
| **RotorHazard (Network)** | WLAN oder Ethernet | Vollständiger RotorHazard-Server im lokalen Netzwerk. |
| **RotorHazard (USB)** | USB seriell | Eigenständiges RotorHazard-Node-Board direkt per USB ohne Raspberry Pi. |
| **LapRF 8-Way (Network)** | Ethernet-LAN | ImmersionRC LapRF 8-Way an einem Feldrouter oder Netzwerk-Switch. |
| **LapRF 8-Way (USB)** | USB seriell | ImmersionRC LapRF 8-Way direkt per USB an Smartphone oder Computer. |

> [!NOTE]
> Solange ein Timer verbunden ist, ist das Dropdown **Zeitnahmesystem** gesperrt, um versehentliche Moduswechsel während einer laufenden Session zu verhindern. Klicke neben dem Dropdown auf **Trennen**, um das Zeitnahmesystem zu wechseln.

## FPVGate einrichten

{{< tabs >}}
  {{< tab name="FPVGate (Netzwerk)" >}}
  ### FPVGate (Network)

  Nutze **FPVGate (Network)**, um [FPVGate C5MK AIO](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO), [Novacore AIO](https://fpvgate.xyz/shop?id=FPVGate-AIO) und DIY-FPVGate-S3-Timer per WLAN oder Ethernet unter Windows, macOS, Linux, iOS oder Android zu verbinden. SlapRF kommuniziert direkt mit der HTTP- und Server-Sent-Events-(SSE)-Schnittstelle `/api/rh/*` des Timers, ohne dass ein RotorHazard-Server nötig ist.

  1. Verbinde dein Endgerät über eine der drei Möglichkeiten mit dem Timer-Netzwerk:
     - **WLAN-Hotspot des Timers**: Verbinde Laptop, Smartphone oder Tablet mit dem WLAN des Timers (`FPVGate_xxxx`). Der Timer ist unter `192.168.4.1` erreichbar. Während der Zeitnahme per WLAN kannst du ihn über eine USB-Powerbank oder einen Akku versorgen.
     - **Feld-WLAN-LAN**: Binde einen oder mehrere FPVGate-Timer im Station-Modus in einen gemeinsamen Feldrouter ein, um mehrere Timer gleichzeitig für Sektorzeiten zu koppeln (`192.168.1.x`).
     - **Ethernet (`S3-ETH`)**: Verbinde einen `Waveshare ESP32-S3-ETH`-Timer mit deinem LAN-Switch oder dem Ethernet-Port deines Computers. Mit Router bezieht der Timer eine DHCP-Adresse (`192.168.x.x`). An einem direkten Netzwerkkabel oder ungemanagten PoE-Switch ohne DHCP vergibt sich der Timer selbst eine Link-Local-Auto-IP **`169.254.x.x`** (oder `192.168.8.1` als Fallback) und antwortet per mDNS unter `fpvgate.local`.
  2. Öffne **Netzwerk** und wähle unter **Zeitnahmesystem** die Option **FPVGate (Network)**.
  3. Klicke auf **Suchen**, um `192.168.4.1`, `192.168.8.1`, `fpvgate.local`, Link-Local-Ethernet `169.254.x.x` und dein lokales LAN-Subnetz automatisch zu durchsuchen, oder gib die IP-Adresse des Timers ein und klicke auf **Verbinden**.
  4. Prüfe, ob die Timer-Karte `10-bit C5 · 8 nodes` (bei [FPVGate C5MK AIO](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO)) bzw. `RX5808 · 1 node`, einen `Synced`-Uhrenabgleich im Mikrosekundenbereich und Live-RSSI-Balken von `0` bis `255` (`20 Hz` mit Spitzenwertspeicher) anzeigt.
  5. Optional: Schalte auf der Timer-Karte **Timer-LED/Audio** ein, um Rennstarts und -stopps aus SlapRF auf den integrierten WS2812-LEDs, dem Lautsprecher und dem LCD des Timers auszugeben.
  {{< /tab >}}
  {{< tab name="FPVGate (USB Net)" >}}
  ### FPVGate (USB Net)

  Nutze **FPVGate (USB Net)**, wenn du ein USB-C-Datenkabel in den **S3**-USB-C-Port eines [FPVGate C5MK AIO](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO), [Novacore AIO](https://fpvgate.xyz/shop?id=FPVGate-AIO) oder DIY-FPVGate-S3-Timers unter **Windows** oder **Linux** steckst. Die S3-Firmware stellt automatisch eine USB-Ethernet-Schnittstelle (`RNDIS`) bereit, sodass keine IP-Adresse eingegeben werden muss.

  1. Stecke ein USB-C-Datenkabel in den **S3**-USB-C-Port des Timers und verbinde ihn mit deinem Windows- oder Linux-Computer.
  2. Öffne **Netzwerk** und wähle unter **Zeitnahmesystem** die Option **FPVGate (USB Net)**.
  3. Klicke auf **USB verbinden**.
  4. Prüfe, ob die Timer-Karte `USB Net`, `10-bit C5 · 8 nodes` (bzw. `RX5808 · 1 node`), einen `Synced`-Uhrenabgleich und Live-RSSI-Balken von `0` bis `255` anzeigt.

  > [!NOTE]
  > macOS, iOS und Android bringen keine integrierten Treiber für S3-USB-`RNDIS`-Netzwerke mit. Versorge den Timer auf diesen Plattformen bei Bedarf per USB mit Strom, verbinde dich mit seinem WLAN (`FPVGate_xxxx`) und wähle stattdessen **FPVGate (Network)**.
  {{< /tab >}}
  {{< tab name="FPVGate (USB Serial)" >}}
  ### FPVGate (USB Serial)

  Nutze **FPVGate (USB Serial)** für die Direktverbindung mit einem [FPVGate C5MK Standalone](https://fpvgate.xyz/c5.html)-Empfängerboard ([XIAO C5](https://fpvgate.xyz/shop?id=SeedStudio+XIAO+C5)) (oder dem **C5**-USB-C-Port eines [FPVGate C5MK AIO](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO) mit NodeMode-Firmware) über das binäre serielle Protokoll `API 36`.

  1. Stecke ein USB-C-Datenkabel in den **C5**-USB-C-Port der Platine.
  2. Öffne **Netzwerk** und wähle unter **Zeitnahmesystem** die Option **FPVGate (USB Serial)**.
  3. Klicke neben dem Dropdown auf **USB verbinden** und wähle den seriellen Port aus.
  4. Prüfe, ob die Gerätekarte `Connected`, die Node-Anzahl, die serielle RTT sowie Live-RSSI-Balken von `0` bis `255` anzeigt. Unter **Debug** kannst du außerdem Spektrum-Scans von `5180` bis `5945 MHz` und Wasserfalldiagramme starten.
  {{< /tab >}}
{{< /tabs >}}

## RotorHazard einrichten

{{< tabs >}}
  {{< tab name="RotorHazard (Netzwerk)" >}}
  ### RotorHazard (Network)

  Nutze **RotorHazard (Network)**, wenn dein RotorHazard-Timer auf einem Raspberry-Pi-Host über WLAN oder Ethernet läuft.

  1. Öffne **Netzwerk** und wähle unter **Zeitnahmesystem** die Option **RotorHazard (Network)**.
  2. Klicke neben dem Dropdown auf **Verbinden**, um das lokale Netzwerk auf Port `5000` nach RotorHazard-Servern zu durchsuchen, oder gib Server-IP und Port manuell ein (zum Beispiel `192.168.1.101` und `5000`).
  3. Gib im Anmeldedialog Benutzername und Passwort des RotorHazard-Administrators ein (Standard `admin` / `rotorhazard`) und klicke auf **Anmelden & verbinden**.
  4. Prüfe, ob die Gerätekarte `Admin`, Live-RSSI-Balken von `0` bis `255` und die Uhrensynchronisation meldet. Weise die VTX-Kanäle unter **Piloten** (oder in einem **Rennlauf**) zu und fliege im **Training** oder in **Rennen**.
  {{< /tab >}}
  {{< tab name="RotorHazard (USB)" >}}
  ### RotorHazard (USB)

  Nutze **RotorHazard (USB)**, wenn du ein eigenständiges serielles RotorHazard-Node-Board (binäres Protokoll `API 36`, 1 bis 8 RX5808-Plätze) per USB-C direkt an deinen Computer oder dein Android-Smartphone anschließt.

  1. Verbinde das RotorHazard-Node-Board über ein USB-Datenkabel mit deinem Host-Gerät.
  2. Öffne **Netzwerk** und wähle unter **Zeitnahmesystem** die Option **RotorHazard (USB)**.
  3. Klicke neben dem Dropdown auf **USB verbinden**, belasse **Baudrate** auf `Auto (115200 / 921600)` (oder wähle `115200` / `921600`) und wähle den seriellen Port aus.
  4. Prüfe, ob die Gerätekarte `Connected`, die Node-Anzahl, die serielle RTT sowie Live-RSSI-Balken von `0` bis `255` anzeigt. Unter **Debug** stehen ebenfalls Spektrum-Scans von `5180` bis `5945 MHz` und Wasserfalldiagramme bereit.
  {{< /tab >}}
{{< /tabs >}}

## LapRF 8-Way einrichten

{{< tabs >}}
  {{< tab name="LapRF 8-Way (Netzwerk)" >}}
  ### LapRF 8-Way (Network)

  Nutze **LapRF 8-Way (Network)**, wenn dein LapRF 8-Way-Timer am selben WLAN-Router oder Ethernet-Switch hängt wie dein Laptop, Raspberry Pi oder Smartphone.

  1. Öffne **Netzwerk** und wähle unter **Zeitnahmesystem** die Option **LapRF 8-Way (Network)**.
  2. Klicke neben dem Dropdown auf **Verbinden**, um eingeschaltete Geräte auf `TCP :5403` automatisch zu finden, oder gib IP-Adresse (Standard `192.168.1.2`) und Port (`5403`) manuell ein.
  3. Prüfe, ob die Timer-Karte Versorgungsspannung, `Synced`-Uhrenabgleich und Live-RSSI-Balken von `300` bis `3500` über alle 8 Empfängerplätze anzeigt. SlapRF überträgt Pilotenfrequenzen und Schwellen beim Start einer Session oder eines Laufs automatisch.
  {{< /tab >}}
  {{< tab name="LapRF 8-Way (USB)" >}}
  ### LapRF 8-Way (USB)

  Nutze **LapRF 8-Way (USB)**, wenn du einen LapRF 8-Way per USB (`115200` Baud CDC seriell) direkt an Laptop, Raspberry Pi oder Android-Smartphone anschließt. Beachte, dass der LapRF 8-Way weiterhin eine externe Gleichspannung von `10 V` bis `25 V` am XT60-Eingang benötigt, um seine `5.8 GHz`-HF-Empfänger zu versorgen.

  1. Versorge den LapRF 8-Way über XT60 mit einem LiPo-Akku und verbinde seinen USB-Port mit deinem Endgerät.
  2. Öffne **Netzwerk** und wähle unter **Zeitnahmesystem** die Option **LapRF 8-Way (USB)**.
  3. Klicke neben dem Dropdown auf **USB verbinden** und wähle den seriellen Port des LapRF aus.
  4. Prüfe, ob die Timer-Karte Versorgungsspannung, `Synced`-Uhrenabgleich und Live-RSSI-Werte auf allen 8 Plätzen meldet.
  {{< /tab >}}
{{< /tabs >}}

## Strecken mit mehreren Timern & Sektorzeiten

Die meisten Clubs stellen einen 8-Kanal-Timer (FPVGate, RotorHazard oder LapRF 8-Way) an das Start-/Ziel-Gate. Verbindest du zwei oder mehr FPVGate-, RotorHazard- oder LapRF-Timer gleichzeitig, öffne deine **Trainingssession** oder dein **Rennen**, wechsle in den Tab **Strecke** und ziehe jedes Gerät in Flugrichtung auf die Streckenlinie, um `S1`-, `S2`- und `S3`-Sektorzeiten zu messen. Für kabellose Sektor-Gates über das gesamte Flugfeld ohne Netzwerkkabel verwendest du akkubetriebene [SlapRF DIY-Timer](../../hardware/parts-and-assembly/).

## LapRF 8-Way-Emulator

Wenn du unter Windows, macOS, Linux oder Android mit SlapRF DIY-Hardware, FPVGate oder RotorHazard misst, kannst du unter **Einstellungen -> LapRF 8-Way-Emulator** einen lokalen ImmersionRC LapRF 8-Way-Server auf `TCP :5403` starten. Externe LapRF-kompatible Rennsoftware (etwa LiveTime) und Livestream-Overlays verbinden sich mit Port `5403` und empfangen alle Durchflüge aus SlapRF in Echtzeit. Solange **LapRF 8-Way (Network)** oder **LapRF 8-Way (USB)** aktiv ist, blendet sich der Emulator automatisch aus, damit Port `5403` keine Schleife mit sich selbst bildet.
