---
title: Firmware flashen
description: "Flashe SlapRF Hub- (Ethernet, USB, WLAN, Bluetooth) und Spoke-Firmware (T1-T6) per USB-C über Chrome, Edge oder die SlapRF Android-App."
weight: 4
---

Flashe die Hub- und Spoke-Firmware direkt auf dieser Seite per USB-C auf deine Gate-Timer-Boards oder nutze die Ansicht **Flasher** in der SlapRF-App. Es werden keine zusätzlichen Programme oder Treiber benötigt.

{{< board-selector >}}

## Browser-Flasher

{{< board-only id="xiao_c5" >}}
Verbinde deinen Seeed Studio XIAO ESP32-C5 über ein USB-C-Datenkabel mit dem Computer und öffne diese Seite in Chrome, Edge oder Opera. Alternativ kannst du direkt über die Ansicht **Flasher** in der SlapRF-App flashen:
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
Verbinde deinen Waveshare ESP32-C5-Zero über ein USB-C-Datenkabel mit dem Computer und öffne diese Seite in Chrome, Edge oder Opera. Alternativ kannst du direkt über die Ansicht **Flasher** in der SlapRF-App flashen:
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
Verbinde dein Waveshare ESP32-C5-MINI-KIT über ein USB-C-Datenkabel mit dem Computer und öffne diese Seite in Chrome, Edge oder Opera. Alternativ kannst du direkt über die Ansicht **Flasher** in der SlapRF-App flashen:
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
Verbinde deinen Waveshare ESP32-C5-Pico über ein USB-C-Datenkabel mit dem Computer und öffne diese Seite in Chrome, Edge oder Opera. Alternativ kannst du direkt über die Ansicht **Flasher** in der SlapRF-App flashen:
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
Verbinde dein Waveshare ESP32-C5-WIFI6-KIT über ein USB-C-Datenkabel am Port **`USB`** neben **`RST`** (nicht `UART`) mit dem Computer und öffne diese Seite in Chrome, Edge oder Opera. Alternativ kannst du direkt über die Ansicht **Flasher** in der SlapRF-App flashen:
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Verbinde dein Waveshare ESP32-P4-NANO-WIFI6-DB über ein USB-C-Datenkabel am oberen Port **`USB & Power`** mit dem Computer und öffne diese Seite in Chrome, Edge oder Opera. Alternativ kannst du direkt über die Ansicht **Flasher** in der SlapRF-App flashen:
{{< /board-only >}}

{{< web-flasher >}}

> [!WARNING]
> Schließe beim Flashen immer nur ein einzelnes Timer-Board gleichzeitig an. Mehrere Boards an einem passiven USB-Hub können die `5 V`-Spannung einbrechen lassen und den Schreibvorgang abbrechen.

## Vor dem Flashen

| Voraussetzung | Details |
| :--- | :--- |
| Unterstützter Host | Integrierter **Flasher** in der SlapRF Android- oder Desktop-App, oder Chrome, Edge bzw. Opera am Desktop für den Browser-Flasher oben. |
| USB-C-Datenkabel | Direkt am USB-Port des Computers oder Smartphones anschließen. Reine Ladekabel und passive USB-Hubs vermeiden. |
| Gleiche Versionen | Aktualisiere bei Firmware-Updates sowohl den Hub als auch alle Spokes, damit das Funkprotokoll übereinstimmt. Spokes nutzen eine einheitliche Firmware für alle Hub-Modi. |

## Schritte zum Flashen

{{< board-only id="xiao_c5" >}}
{{% steps %}}

### Flasher öffnen

Klicke oben auf **Firmware-Flasher öffnen**, um den Firmware-Assistenten zu starten.

### Rolle und Verbindung wählen

1. Wähle **Hub** für deinen Haupttimer am Start-/Ziel-Gate oder **Spoke** für ein zusätzliches Sektor-Gate.
2. Wähle **C5 Board** oder klicke auf **Automatisch erkennen**.
3. Lass die Boardauswahl auf **Automatisch erkennen** oder wähle **Seeed Studio XIAO ESP32-C5**. Wähle beim Hub die Verbindungsart oder beim Spoke eine Kennung von `T1` bis `T6`.

### Per USB flashen

Klicke auf **Per USB flashen**, wähle im Browserdialog den seriellen USB-Port aus und klicke auf **Verbinden**. Der Flashvorgang dauert rund 20 Sekunden, ohne dass die `BOOT`-Taste gehalten werden muss.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
{{% steps %}}

### Flasher öffnen

Klicke oben auf **Firmware-Flasher öffnen**, um den Firmware-Assistenten zu starten.

### Rolle und Antenne wählen

1. Wähle **Hub** für deinen Haupttimer am Start-/Ziel-Gate oder **Spoke** für ein zusätzliches Sektor-Gate.
2. Wähle **C5 Board** oder klicke auf **Automatisch erkennen**.
3. Lass die Boardauswahl auf **Automatisch erkennen** oder wähle **Waveshare ESP32-C5-Zero**, bestimme den Hub-Modus bzw. die Spoke-Kennung und stelle **5.8-GHz-Antenne** passend zu deiner Hardware auf **Integrierte Keramik** oder **Externe U.FL / IPEX**.

### Per USB flashen

Klicke auf **Per USB flashen**, wähle im Browserdialog den seriellen USB-Port aus und klicke auf **Verbinden**. Der Flashvorgang dauert rund 20 Sekunden, ohne dass die `BOOT`-Taste gehalten werden muss.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
{{% steps %}}

### Flasher öffnen

Klicke oben auf **Firmware-Flasher öffnen**, um den Firmware-Assistenten zu starten.

### Rolle und Verbindung wählen

1. Wähle **Hub** für deinen Haupttimer am Start-/Ziel-Gate oder **Spoke** für ein zusätzliches Sektor-Gate.
2. Wähle **C5 Board** oder klicke auf **Automatisch erkennen**.
3. Lass die Boardauswahl auf **Automatisch erkennen** oder wähle **Waveshare ESP32-C5-MINI-KIT** und lege anschließend den Hub-Modus bzw. die Spoke-Kennung fest. Das PCB-Modell und das `-U`-Modell mit externer Antenne nutzen dieselbe Firmware.

### Per USB flashen

Klicke auf **Per USB flashen**, wähle im Browserdialog den Port `USB JTAG/serial debug unit` aus und klicke auf **Verbinden**. Der Flashvorgang dauert rund 20 Sekunden, ohne dass die `BOOT`-Taste gehalten werden muss.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
{{% steps %}}

### Flasher öffnen

Klicke oben auf **Firmware-Flasher öffnen**, um den Firmware-Assistenten zu starten.

### Rolle und Verbindung wählen

1. Wähle **Hub** für deinen Haupttimer am Start-/Ziel-Gate oder **Spoke** für ein zusätzliches Sektor-Gate.
2. Wähle **C5 Board** oder klicke auf **Automatisch erkennen**.
3. Lass die Boardauswahl auf **Automatisch erkennen** oder wähle **Waveshare ESP32-C5-Pico** und lege anschließend den Hub-Modus bzw. die Spoke-Kennung fest. Das PCB-Modell und das `-U`-Modell mit externer Antenne nutzen dieselbe Firmware.

### Per USB flashen

Klicke auf **Per USB flashen**, wähle im Browserdialog den Port `USB JTAG/serial debug unit` aus und klicke auf **Verbinden**. Der Flashvorgang dauert rund 20 Sekunden, ohne dass die `BOOT`-Taste gehalten werden muss.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
{{% steps %}}

### Flasher öffnen

Stecke das USB-C-Datenkabel in den Port **`USB`** neben **`RST`** (lasse `UART` frei) und klicke oben auf **Firmware-Flasher öffnen**.

### Rolle und Verbindung wählen

1. Wähle **Hub** für deinen Haupttimer am Start-/Ziel-Gate oder **Spoke** für ein zusätzliches Sektor-Gate.
2. Wähle **C5 Board** oder klicke auf **Automatisch erkennen**.
3. Lass die Boardauswahl auf **Automatisch erkennen** oder wähle **Waveshare ESP32-C5-WIFI6-KIT** und lege anschließend den Hub-Modus bzw. die Spoke-Kennung fest. Das PCB-Modell und das `-U`-Modell mit externer Antenne nutzen dieselbe Firmware.

### Per USB flashen

Klicke auf **Per USB flashen**, wähle im Browserdialog den Port `USB JTAG/serial debug unit` aus und klicke auf **Verbinden**. Der Flashvorgang dauert rund 20 Sekunden, ohne dass die `BOOT`-Taste gehalten werden muss.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
{{% steps %}}

### Flasher öffnen

Stecke das USB-C-Datenkabel in den oberen Port **`USB & Power`** deines Waveshare ESP32-P4-NANO-WIFI6-DB und klicke oben auf **Firmware-Flasher öffnen**.

### Rolle und Hub-Verbindung wählen

1. Wähle **Hub** für deinen Haupttimer am Start-/Ziel-Gate oder **Spoke** für ein zusätzliches Sektor-Gate.
2. Wähle **P4 + C5 Board** oder klicke auf **Automatisch erkennen**.
3. Lass die Boardauswahl auf **Automatisch erkennen** oder wähle **Waveshare ESP32-P4-NANO-WIFI6-DB**. Wähle für einen PoE-Hub **Ethernet** oder eine andere gewünschte Verbindungsart.

### Per USB flashen und Coprozessor-Sync abwarten

Klicke auf **Per USB flashen**, wähle im Browserdialog den Port `USB Single Serial` aus und klicke auf **Verbinden**. Lass das USB-C-Kabel nach Abschluss des Schreibvorgangs noch 10 bis 15 Sekunden eingesteckt, damit das Board sein integriertes `ESP32-C5`-Funkmodul automatisch aktualisiert.

{{% /steps %}}
{{< /board-only >}}

## WLAN-Hub-Einstellungen

Wenn du für einen Hub **Hotspot erstellen** oder **Mit WLAN verbinden** auswählst, zeigt Schritt 3 zwei WLAN-Felder an, die direkt in die Firmware geschrieben werden:

| Option | WLAN-Netzwerkname (SSID) | WLAN-Passwort |
| :--- | :--- | :--- |
| **Hotspot erstellen** | Vorausgefüllter Hotspot-Name (`SlapRF-H1-xxxx`, bis zu `32` Zeichen). Passe ihn bei Bedarf frei an. | Optionales WPA2-Passwort (`8` bis `39` Zeichen) oder leer lassen für einen offenen Hotspot. Es kann sich jeweils ein Client gleichzeitig verbinden. |
| **Mit WLAN verbinden** | Erforderlicher Name eines `2.4 GHz`-Routers (max. `32` Zeichen). Klicke in der Desktop-App auf den Auswahlpfeil, um ein gefundenes `2.4 GHz`-WLAN auszuwählen, oder tippe den Namen ein. | WPA2-Passwort (`8` bis `39` Zeichen) des `2.4 GHz`-Routers oder leer lassen bei einem offenen Netzwerk. |

## LED-Referenz

Nach dem Flashen startet das Board automatisch neu und zeigt seine Rolle sowie den Verbindungsstatus über die integrierte LED an. Öffne [Status-LED-Muster](../status-leds/), um Live-Animationen und Blinkmuster für dein Board zu prüfen.
