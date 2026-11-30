---
title: Flashing Firmware
weight: 2
---

Configure and flash Hub (`H1`) and Spoke (`T1` through `T6`) firmware onto `ESP32-C5` gate timer boards, or flash the optional [PoE Ethernet Bridge](../poe-bridge/) (`slaprf-p4-poe-bridge.bin`) onto a Waveshare `ESP32-P4-WIFI6-POE-ETH`, directly from your desktop browser below or from the built-in **Flasher** screen inside the SlapRF Android and desktop apps over USB-C. No ESP-IDF toolchain, Python install, or serial driver is needed.

{{< board-selector >}}

## Browser Flasher

{{< board-only id="xiao_c5" >}}
Connect your Seeed Studio XIAO ESP32-C5 with a USB-C data cable in Chrome, Edge, or Opera to flash directly from this page (the wizard automatically pre-selects **Seeed Studio XIAO ESP32-C5** when this board tab is active), or flash from the **Flasher** screen inside the SlapRF Android or desktop app:
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
Connect your Waveshare ESP32-C5-Zero with a USB-C data cable in Chrome, Edge, or Opera to flash directly from this page (the wizard automatically pre-selects **Waveshare ESP32-C5-Zero** when this board tab is active), or flash from the **Flasher** screen inside the SlapRF Android or desktop app:
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
Connect the **`USB`** port (next to **`RST`**, not `UART`) on your Waveshare ESP32-C5-WIFI6-KIT with a USB-C data cable in Chrome, Edge, or Opera to flash directly from this page (the wizard automatically pre-selects **Waveshare ESP32-C5-WIFI6-KIT** when this board tab is active), or flash from the **Flasher** screen inside the SlapRF Android or desktop app:
{{< /board-only >}}

{{< web-flasher >}}

> [!WARNING]
> Connect only one `ESP32-C5` board at a time while flashing. During `2.4 GHz` radio calibration bursts, each `ESP32-C5` draws up to `350 mA`, and plugging multiple boards into shared USB ports or unpowered hubs can cause `5 V` sag and interrupted writes.

## Before Flashing

| Requirement | Details |
| :--- | :--- |
| Supported Host | Built-in **Flasher** in the SlapRF Android or desktop app (over USB-C / OTG), or desktop Chrome, Edge, or Opera for the browser flasher above. |
| USB-C Data Cable | Plug directly into a `5 V / 500 mA` computer or phone port (avoid charge-only cables and unpowered hubs). |
| Matching Versions | When updating SlapRF firmware, re-flash both the Hub (`H1`) and all Spokes (`T1`-`T6`) so their `ESP-NOW` protocol version matches. Mixed XIAO and Waveshare boards work together on the same course. |

## Flashing Steps

{{< board-only id="xiao_c5" >}}
{{% steps %}}

### Open Flasher

Click **Open Firmware Flasher** above to launch the firmware wizard.

### Select Device, Role, and Board

1. In Step 1 (**What are you flashing?**), pick **Gate Timer** (or **PoE Bridge** for `ESP32-P4-WIFI6-POE-ETH`; see [PoE Ethernet Bridge](../poe-bridge/)).
2. In Step 2, pick **Hub** (`H1`, one per course) or **Spoke** (`T1` through `T6` wireless split gates).
3. In Step 3, confirm **Firmware** is set to **Seeed Studio XIAO ESP32-C5**, then pick **USB cable** (`slaprf-xiao-c5.bin`) or **Bluetooth** (`slaprf-xiao-c5-ble.bin`) for a Hub, or timer label `T1` through `T6` for a Spoke.

### Flash via USB

Click **Flash to USB**, select the USB serial port in the browser chooser, and click **Connect**. Erasing, writing, and verification finish in about 20 seconds without holding the `BOOT` button.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
{{% steps %}}

### Open Flasher

Click **Open Firmware Flasher** above to launch the firmware wizard.

### Select Role, Board, and Antenna

1. In Step 1 (**What are you flashing?**), pick **Gate Timer**.
2. In Step 2, pick **Hub** (`H1`, one per course) or **Spoke** (`T1` through `T6` wireless split gates).
3. In Step 3, set **Firmware** to **Waveshare ESP32-C5-Zero**, choose **USB cable** (`slaprf-waveshare-c5-zero-usb.bin`) or **Bluetooth** (`slaprf-waveshare-c5-zero-ble.bin`) if flashing a Hub, and set **5.8 GHz antenna** to **External U.FL / IPEX** (`GPIO26` High, recommended for track use with an `IPEX-1` antenna attached) or **Onboard ceramic** (`GPIO26` Low, default for bench setup without an external antenna).

### Flash via USB

Click **Flash to USB**, select the USB serial port in the browser chooser, and click **Connect**. Erasing, writing, and verification finish in about 20 seconds without holding the `BOOT` button.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
{{% steps %}}

### Open Flasher

Plug your USB-C data cable into the port labeled **`USB`** (next to the **`RST`** button; leave the `UART` port unplugged), then click **Open Firmware Flasher** above.

### Select Role and Board

1. In Step 1 (**What are you flashing?**), pick **Gate Timer**.
2. In Step 2, pick **Hub** (`H1`, one per course) or **Spoke** (`T1` through `T6` wireless split gates).
3. In Step 3, confirm **Firmware** is set to **Waveshare ESP32-C5-WIFI6-KIT**, then choose **USB cable** (`slaprf-waveshare-c5-wifi6-kit-usb.bin`) or **Bluetooth** (`slaprf-waveshare-c5-wifi6-kit-ble.bin`) for a Hub, or timer label `T1` through `T6` for a Spoke. Both the recommended `-U` external-antenna model and the PCB-antenna model use the same firmware image.

### Flash via USB

Click **Flash to USB**, select the `USB JTAG/serial debug unit` port in the browser chooser, and click **Connect**. Erasing, writing, and verification finish in about 20 seconds without holding the `BOOT` button.

{{% /steps %}}
{{< /board-only >}}

## LED Quick Reference

{{< board-only id="xiao_c5" >}}
After flashing, the onboard yellow LED (`GPIO27`) indicates board status. See [Status LED Patterns](../status-leds/) for live animations and millisecond timing charts.

| Board State | Blink Pattern | Meaning |
| :--- | :--- | :--- |
| Hub Ready | Single `70 ms` blip every `2.0 s` | USB Hub active, or Bluetooth Hub connected to your paired host. |
| Spoke Synced | Double `70 ms` blip every `2.0 s` | Spoke (`T1`-`T6`) paired with the Hub over ESP-NOW and sweeping. |
| BLE Pairing Mode | Fast double-blink every `1.0 s` | Unclaimed Bluetooth Hub ready to pair with a phone or laptop. |
| Searching / Waiting | Steady `1 Hz` (`500 ms` ON / `500 ms` OFF) | Spoke searching for Hub, or paired BLE Hub waiting to reconnect. |
| Identify | `3` quick flashes + pause (`600 ms` cycle) | Identify mode triggered from the SlapRF UI. |
| Radio Fault | Continuous `10 Hz` strobe (`50 ms` ON / `50 ms` OFF) | 5.8 GHz radio check failed; power-cycle or re-flash the board. |
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero waveshare_c5_wifi6_kit" >}}
After flashing, the onboard `WS2812` RGB LED (`GPIO27`, labeled `IO27` / `RGB` between the two USB-C ports on the `ESP32-C5-WIFI6-KIT`) uses distinct colors and simple cadences to show board status at a glance. See [Status LED Patterns](../status-leds/) for live RGB animations.

| Board State | RGB Color & Pattern | Meaning |
| :--- | :--- | :--- |
| Hub Ready | **Green** · Solid ON | USB Hub active, or Bluetooth Hub connected to your paired host. |
| Spoke Synced | **Cyan** · Solid ON | Spoke (`T1`-`T6`) synced with the Hub over ESP-NOW and sweeping. |
| BLE Pairing Mode | **Blue** · `2 Hz` blink (`250 ms` ON / `250 ms` OFF) | Unclaimed Bluetooth Hub ready to pair with a phone or laptop. |
| Searching / Waiting | **Amber** · `1 Hz` blink (`500 ms` ON / `500 ms` OFF) | Spoke searching for Hub, or paired BLE Hub waiting to reconnect. |
| Live Spectrum / Debug | **Purple** · `2 Hz` blink (`250 ms` ON / `250 ms` OFF) | Active `LIVE` or wideband `SCAN LIVE` diagnostic stream. |
| Identify | **White** · `5 Hz` bright strobe (`100 ms` ON / `100 ms` OFF) | Identify mode triggered from the SlapRF UI. |
| Radio Fault | **Red** · `5 Hz` fast blink (`100 ms` ON / `100 ms` OFF) | 5.8 GHz radio check failed; check `5 V` supply and power-cycle. |
{{< /board-only >}}
