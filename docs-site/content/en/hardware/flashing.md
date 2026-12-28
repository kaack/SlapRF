---
title: Flashing Firmware
description: "Flash SlapRF Hub (Ethernet, USB, Wi-Fi, Bluetooth) and Spoke (T1-T6) firmware over USB-C from Chrome, Edge, or the SlapRF Android app."
weight: 4
---

Flash Hub and Spoke firmware onto your gate timer boards right from this page over USB-C, or from the **Flasher** screen inside the SlapRF app. No extra software or drivers are required.

{{< board-selector >}}

## Browser Flasher

{{< board-only id="xiao_c5" >}}
Connect your Seeed Studio XIAO ESP32-C5 to your computer with a USB-C data cable, then open this page in Chrome, Edge, or Opera to flash. You can also flash from the **Flasher** screen inside the SlapRF app:
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
Connect your Waveshare ESP32-C5-Zero to your computer with a USB-C data cable, then open this page in Chrome, Edge, or Opera to flash. You can also flash from the **Flasher** screen inside the SlapRF app:
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
Connect your Waveshare ESP32-C5-MINI-KIT to your computer with a USB-C data cable, then open this page in Chrome, Edge, or Opera to flash. You can also flash from the **Flasher** screen inside the SlapRF app:
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
Connect your Waveshare ESP32-C5-Pico to your computer with a USB-C data cable, then open this page in Chrome, Edge, or Opera to flash. You can also flash from the **Flasher** screen inside the SlapRF app:
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
Connect your Waveshare ESP32-C5-WIFI6-KIT to your computer with a USB-C data cable plugged into the **`USB`** port next to **`RST`** (not `UART`), then open this page in Chrome, Edge, or Opera to flash. You can also flash from the **Flasher** screen inside the SlapRF app:
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Connect your Waveshare ESP32-P4-NANO-WIFI6-DB to your computer with a USB-C data cable plugged into the top **`USB & Power`** port, then open this page in Chrome, Edge, or Opera to flash. You can also flash from the **Flasher** screen inside the SlapRF app:
{{< /board-only >}}

{{< web-flasher >}}

> [!WARNING]
> Plug in only one timer board at a time while flashing. Multiple boards on an unpowered USB hub can sag `5 V` power and interrupt the write.

## Before Flashing

| Requirement | Details |
| :--- | :--- |
| Supported Host | Built-in **Flasher** in the SlapRF Android or desktop app, or desktop Chrome, Edge, or Opera for the browser flasher above. |
| USB-C Data Cable | Plug directly into a computer or phone USB port. Avoid charge-only cables and unpowered hubs. |
| Matching Versions | When updating firmware, re-flash both your Hub and all Spokes so their wireless protocol matches. Spokes use one universal firmware across all Hub modes. |

## Flashing Steps

{{< board-only id="xiao_c5" >}}
{{% steps %}}

### Open Flasher

Click **Open Firmware Flasher** above to launch the firmware wizard.

### Select Role and Connection

1. Pick **Hub** for your main Start / Finish timer, or **Spoke** for an extra split gate.
2. Pick **C5 Board** or click **Auto-detect**.
3. Leave the board on **Auto-detect** or select **Seeed Studio XIAO ESP32-C5**. For a Hub, choose your connection mode. For a Spoke, choose a gate label from `T1` to `T6`.

### Flash via USB

Click **Flash to USB**, select the USB serial port in the browser prompt, and click **Connect**. Flashing finishes in about 20 seconds without holding the `BOOT` button.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
{{% steps %}}

### Open Flasher

Click **Open Firmware Flasher** above to launch the firmware wizard.

### Select Role and Antenna

1. Pick **Hub** for your main Start / Finish timer, or **Spoke** for an extra split gate.
2. Pick **C5 Board** or click **Auto-detect**.
3. Leave the board on **Auto-detect** or select **Waveshare ESP32-C5-Zero**, choose your Hub connection mode or Spoke label, and set **5.8 GHz antenna** to **Onboard ceramic** or **External U.FL / IPEX** to match your physical antenna.

### Flash via USB

Click **Flash to USB**, select the USB serial port in the browser prompt, and click **Connect**. Flashing finishes in about 20 seconds without holding the `BOOT` button.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
{{% steps %}}

### Open Flasher

Click **Open Firmware Flasher** above to launch the firmware wizard.

### Select Role and Connection

1. Pick **Hub** for your main Start / Finish timer, or **Spoke** for an extra split gate.
2. Pick **C5 Board** or click **Auto-detect**.
3. Leave the board on **Auto-detect** or select **Waveshare ESP32-C5-MINI-KIT**, then choose your Hub connection mode or Spoke label. Both PCB-antenna and `-U` external-antenna models use the same firmware.

### Flash via USB

Click **Flash to USB**, select the `USB JTAG/serial debug unit` port in the browser prompt, and click **Connect**. Flashing finishes in about 20 seconds without holding the `BOOT` button.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
{{% steps %}}

### Open Flasher

Click **Open Firmware Flasher** above to launch the firmware wizard.

### Select Role and Connection

1. Pick **Hub** for your main Start / Finish timer, or **Spoke** for an extra split gate.
2. Pick **C5 Board** or click **Auto-detect**.
3. Leave the board on **Auto-detect** or select **Waveshare ESP32-C5-Pico**, then choose your Hub connection mode or Spoke label. Both PCB-antenna and `-U` external-antenna models use the same firmware.

### Flash via USB

Click **Flash to USB**, select the `USB JTAG/serial debug unit` port in the browser prompt, and click **Connect**. Flashing finishes in about 20 seconds without holding the `BOOT` button.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
{{% steps %}}

### Open Flasher

Plug your USB-C data cable into the **`USB`** port next to **`RST`** (leave `UART` unplugged), then click **Open Firmware Flasher** above.

### Select Role and Connection

1. Pick **Hub** for your main Start / Finish timer, or **Spoke** for an extra split gate.
2. Pick **C5 Board** or click **Auto-detect**.
3. Leave the board on **Auto-detect** or select **Waveshare ESP32-C5-WIFI6-KIT**, then choose your Hub connection mode or Spoke label. Both PCB-antenna and `-U` external-antenna models use the same firmware.

### Flash via USB

Click **Flash to USB**, select the `USB JTAG/serial debug unit` port in the browser prompt, and click **Connect**. Flashing finishes in about 20 seconds without holding the `BOOT` button.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
{{% steps %}}

### Open Flasher

Plug your USB-C data cable into the top **`USB & Power`** port on your Waveshare ESP32-P4-NANO-WIFI6-DB, then click **Open Firmware Flasher** above.

### Select Role and Hub Link

1. Pick **Hub** for your main Start / Finish timer, or **Spoke** for an extra split gate.
2. Pick **P4 + C5 Board** or click **Auto-detect**.
3. Leave the board on **Auto-detect** or select **Waveshare ESP32-P4-NANO-WIFI6-DB**. For a Hub, choose **Ethernet** for PoE gates, or pick another connection mode.

### Flash via USB and Wait for Coprocessor Sync

Click **Flash to USB**, select the `USB Single Serial` port in the browser prompt, and click **Connect**. Keep USB-C plugged in for 10 to 15 seconds after the write finishes so the board can update its onboard `ESP32-C5` radio automatically.

{{% /steps %}}
{{< /board-only >}}

## Wi-Fi Hub Settings

When you choose **Create Hotspot** or **Join Wi-Fi Network** for a Hub, Step 3 shows two Wi-Fi fields written directly into the firmware:

| Option | Wi-Fi Network ID | Wi-Fi Network Password |
| :--- | :--- | :--- |
| **Create Hotspot** | Pre-filled hotspot name (`SlapRF-H1-xxxx`, up to `32` characters). Edit it if you want a custom hotspot name. | Optional WPA2 password (`8` to `39` characters), or leave blank for an open hotspot. Only one client can connect at a time. |
| **Join Wi-Fi Network** | Required `2.4 GHz` router network name (`32` characters max). In the desktop app, click the dropdown arrow to pick from nearby `2.4 GHz` Wi-Fi networks, or type the name directly. | WPA2 password (`8` to `39` characters) for the `2.4 GHz` router, or leave blank if the network is open. |

## LED Reference

After flashing finishes, your board reboots automatically and indicates its role and link status on the onboard LED. Open [Status LED Patterns](../status-leds/) to check live LED animations and status patterns for your board.
