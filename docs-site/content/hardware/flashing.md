---
title: Flashing Firmware
description: "Flash SlapRF Hub (Ethernet / PoE, USB, Wi-Fi, Bluetooth) and Spoke (T1-T6) firmware over USB-C from Chrome, Edge, or the SlapRF Android app."
weight: 4
---

Flash Hub (`H1`) and Spoke (`T1` through `T6`) firmware onto `ESP32-C5` and `ESP32-P4-NANO-WIFI6-DB` gate timer boards. Run the flasher over USB-C from your desktop browser below, or open the **Flasher** screen inside the SlapRF Android and desktop apps. No ESP-IDF toolchain, Python install, or serial driver is needed.

{{< board-selector >}}

## Browser Flasher

{{< board-only id="xiao_c5" >}}
Connect your Seeed Studio XIAO ESP32-C5 with a USB-C data cable in Chrome, Edge, or Opera to flash directly from this page (the wizard automatically pre-selects **Seeed Studio XIAO ESP32-C5** when this board tab is active), or flash from the **Flasher** screen inside the SlapRF Android or desktop app:
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
Connect your Waveshare ESP32-C5-Zero with a USB-C data cable in Chrome, Edge, or Opera to flash directly from this page (the wizard auto-detects your board over USB or pre-selects **Waveshare ESP32-C5-Zero** when this tab is active), or flash from the **Flasher** screen inside the SlapRF Android or desktop app:
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
Connect your Waveshare ESP32-C5-MINI-KIT with a USB-C data cable in Chrome, Edge, or Opera to flash directly from this page (the wizard auto-detects your board over USB or pre-selects **Waveshare ESP32-C5-MINI-KIT** when this tab is active), or flash from the **Flasher** screen inside the SlapRF Android or desktop app:
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
Connect your Waveshare ESP32-C5-Pico with a USB-C data cable in Chrome, Edge, or Opera to flash directly from this page (the wizard auto-detects your board over USB or pre-selects **Waveshare ESP32-C5-Pico** when this tab is active), or flash from the **Flasher** screen inside the SlapRF Android or desktop app:
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
Connect the **`USB`** port (next to **`RST`**, not `UART`) on your Waveshare ESP32-C5-WIFI6-KIT with a USB-C data cable in Chrome, Edge, or Opera to flash directly from this page (the wizard auto-detects your board over USB or pre-selects **Waveshare ESP32-C5-WIFI6-KIT** when this tab is active), or flash from the **Flasher** screen inside the SlapRF Android or desktop app:
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Connect the top **USB-C** port (`USB & Power`) on your Waveshare ESP32-P4-NANO-WIFI6-DB with a USB-C data cable in Chrome, Edge, or Opera to flash directly from this page (the wizard auto-detects your board over USB and pre-selects **Ethernet / PoE** for Hub `H1`), or flash from the **Flasher** screen inside the SlapRF Android or desktop app:
{{< /board-only >}}

{{< web-flasher >}}

> [!WARNING]
> Connect only one `ESP32-C5` board at a time while flashing. During `2.4 GHz` radio calibration bursts, each `ESP32-C5` draws up to `350 mA`, and plugging multiple boards into shared USB ports or unpowered hubs can cause `5 V` sag and interrupted writes.

## Before Flashing

| Requirement | Details |
| :--- | :--- |
| Supported Host | Built-in **Flasher** in the SlapRF Android or desktop app (over USB-C / OTG), or desktop Chrome, Edge, or Opera for the browser flasher above. |
| USB-C Data Cable | Plug directly into a `5 V / 500 mA` computer or phone port (avoid charge-only cables and unpowered hubs). |
| Matching Versions | When updating SlapRF firmware, re-flash both the Hub (`H1`) and all Spokes (`T1`-`T6`) so their `ESP-NOW` protocol version matches. Spokes use one universal Spoke firmware across Ethernet / PoE, USB, Bluetooth, and Wi-Fi Hubs, and mixed XIAO and Waveshare boards work together on the same track. |

## Flashing Steps

{{< board-only id="xiao_c5" >}}
{{% steps %}}

### Open Flasher

Click **Open Firmware Flasher** above to launch the firmware wizard.

### Select Role, Device, and Board

1. In Step 1 (**What role will this timer play?**), pick **Hub** (Start / Finish timer, `H1`) or **Spoke** (`T1` through `T6` wireless split timers).
2. In Step 2 (**What board are you flashing?**), pick **C5 Gate Timer** (or click **Auto-detect**).
3. In Step 3, leave **C5 Board** on **Auto-detect** (or click **Detect** / select **Seeed Studio XIAO ESP32-C5**). For a Hub, choose **USB cable**, **Bluetooth**, **Create Hotspot**, or **Join Wi-Fi Network**. For a Spoke, pick timer label `T1` through `T6`.

### Flash via USB

Click **Flash to USB**, select the USB serial port in the browser chooser, and click **Connect**. Erasing, writing, and verification finish in about 20 seconds without holding the `BOOT` button.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
{{% steps %}}

### Open Flasher

Click **Open Firmware Flasher** above to launch the firmware wizard.

### Select Role, Device, and Antenna

1. In Step 1 (**What role will this timer play?**), pick **Hub** (Start / Finish timer, `H1`) or **Spoke** (`T1` through `T6` wireless split timers).
2. In Step 2 (**What board are you flashing?**), pick **C5 Gate Timer** (or click **Auto-detect**).
3. In Step 3, set **C5 Board** to **Auto-detect** (or **Waveshare ESP32-C5-Zero**), choose **USB cable**, **Bluetooth**, **Create Hotspot**, or **Join Wi-Fi Network** for a Hub (or pick timer label `T1` through `T6` for a Spoke), and set **5.8 GHz antenna** to **Onboard ceramic** (when using the built-in ceramic antenna) or **External U.FL / IPEX** (when an `IPEX-1` FPC or SMA antenna is attached; see [Board & Antenna Selection](../board-and-antenna-selection/)).

### Flash via USB

Click **Flash to USB**, select the USB serial port in the browser chooser, and click **Connect**. Erasing, writing, and verification finish in about 20 seconds without holding the `BOOT` button.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
{{% steps %}}

### Open Flasher

Click **Open Firmware Flasher** above to launch the firmware wizard.

### Select Role, Device, and Board

1. In Step 1 (**What role will this timer play?**), pick **Hub** (Start / Finish timer, `H1`) or **Spoke** (`T1` through `T6` wireless split timers).
2. In Step 2 (**What board are you flashing?**), pick **C5 Gate Timer** (or click **Auto-detect**).
3. In Step 3, leave **C5 Board** on **Auto-detect** (or click **Detect** / select **Waveshare ESP32-C5-MINI-KIT**). Choose **USB cable**, **Bluetooth**, **Create Hotspot**, or **Join Wi-Fi Network** for a Hub, or pick timer label `T1` through `T6` for a Spoke. Both the PCB-antenna model and the `-U` external-antenna model use the same firmware.

### Flash via USB

Click **Flash to USB**, select the `USB JTAG/serial debug unit` port in the browser chooser, and click **Connect**. Erasing, writing, and verification finish in about 20 seconds without holding the `BOOT` button.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
{{% steps %}}

### Open Flasher

Click **Open Firmware Flasher** above to launch the firmware wizard.

### Select Role, Device, and Board

1. In Step 1 (**What role will this timer play?**), pick **Hub** (Start / Finish timer, `H1`) or **Spoke** (`T1` through `T6` wireless split timers).
2. In Step 2 (**What board are you flashing?**), pick **C5 Gate Timer** (or click **Auto-detect**).
3. In Step 3, leave **C5 Board** on **Auto-detect** (or click **Detect** / select **Waveshare ESP32-C5-Pico**). Choose **USB cable**, **Bluetooth**, **Create Hotspot**, or **Join Wi-Fi Network** for a Hub, or pick timer label `T1` through `T6` for a Spoke. Both the PCB-antenna model and the `-U` external-antenna model use the same firmware.

### Flash via USB

Click **Flash to USB**, select the `USB JTAG/serial debug unit` port in the browser chooser, and click **Connect**. Erasing, writing, and verification finish in about 20 seconds without holding the `BOOT` button.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
{{% steps %}}

### Open Flasher

Plug your USB-C data cable into the port labeled **`USB`** (next to the **`RST`** button; leave the `UART` port unplugged), then click **Open Firmware Flasher** above.

### Select Role, Device, and Board

1. In Step 1 (**What role will this timer play?**), pick **Hub** (Start / Finish timer, `H1`) or **Spoke** (`T1` through `T6` wireless split timers).
2. In Step 2 (**What board are you flashing?**), pick **C5 Gate Timer** (or click **Auto-detect**).
3. In Step 3, leave **C5 Board** on **Auto-detect** (or select **Waveshare ESP32-C5-WIFI6-KIT**). Choose **USB cable**, **Bluetooth**, **Create Hotspot**, or **Join Wi-Fi Network** for a Hub, or pick timer label `T1` through `T6` for a Spoke. Both the PCB-antenna model and the `-U` external-antenna model use the same firmware image.

### Flash via USB

Click **Flash to USB**, select the `USB JTAG/serial debug unit` port in the browser chooser, and click **Connect**. Erasing, writing, and verification finish in about 20 seconds without holding the `BOOT` button.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
{{% steps %}}

### Open Flasher

Plug your USB-C data cable into the top **USB-C** port (`USB & Power`) on your Waveshare ESP32-P4-NANO-WIFI6-DB, then click **Open Firmware Flasher** above.

### Select Role, Device, and Hub Link

1. In Step 1 (**What role will this timer play?**), pick **Hub** (Start / Finish timer, `H1`) or **Spoke** (`T1` through `T6` wireless split timers).
2. In Step 2 (**What board are you flashing?**), pick **P4 Gate Timer** (`ESP32-P4 + C5`, or click **Auto-detect**).
3. In Step 3, leave **P4 Board** on **Auto-detect** (or click **Detect** / select **Waveshare ESP32-P4-NANO-WIFI6-DB**). For a Hub, choose **Ethernet / PoE** (recommended for wired `100 Mbps` PoE gates), **USB cable**, **Bluetooth**, **Create Hotspot**, or **Join Wi-Fi Network**. For a Spoke, pick timer label `T1` through `T6`.

### Flash via USB and Wait for Coprocessor Sync

Click **Flash to USB**, select the `USB Single Serial` port in the browser chooser, and click **Connect**. Keep the USB-C cable plugged in until verification finishes: after writing the `ESP32-P4` flash, the board takes `10 to 15 seconds` to update its onboard `ESP32-C5` radio coprocessor automatically.

{{% /steps %}}
{{< /board-only >}}

## Wi-Fi Hub Settings

When you select **Create Hotspot** or **Join Wi-Fi Network** for a Hub (`H1`), Step 3 displays two Wi-Fi configuration fields stamped directly into the firmware image:

| Option | Wi-Fi Network ID | Wi-Fi Network Password |
| :--- | :--- | :--- |
| **Create Hotspot** | Pre-filled hotspot name (`SlapRF-H1-xxxx`, up to `32` characters). Edit it if you want a custom hotspot name. | Optional WPA2 password (`8` to `39` characters), or leave blank for an open hotspot. Only one client can connect at a time. |
| **Join Wi-Fi Network** | Required `2.4 GHz` router network name (`32` characters max). In the desktop app, click the dropdown arrow to pick from nearby `2.4 GHz` Wi-Fi networks, or type the name directly. | WPA2 password (`8` to `39` characters) for the `2.4 GHz` router, or leave blank if the network is open. |

## LED Reference

After flashing finishes, your board reboots automatically and indicates its role and link status on the onboard LED. Open [Status LED Patterns](../status-leds/) to check live LED animations and status patterns for your board.
