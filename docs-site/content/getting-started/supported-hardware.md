---
title: Supported Hardware
weight: 3
---

SlapRF runs with DIY `ESP32-C5` gate timers, an optional `ESP32-P4` PoE Ethernet bridge, and commercial RotorHazard or ImmersionRC LapRF timing systems.

## SlapRF DIY Hardware

All SlapRF `ESP32-C5` boards run the same `100 Hz` `5.8 GHz` sweep engine (`5180` to `5917 MHz`) and `2.4 GHz` `ESP-NOW` protocol (`WIRE_PROTO_VER = 2`). You can mix and match any supported `ESP32-C5` board as the course Hub (`H1`) or wireless Spokes (`T1` through `T6`) on the same track.

| Board / Device | BLE Hub | USB Hub | Spoke | PoE LAN | Verified Hardware & Notes |
| :--- | :---: | :---: | :---: | :---: | :--- |
| Seeed XIAO ESP32-C5 | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | Recommended default (\$6.90). Includes snap-on `2.4 / 5 GHz` U.FL antenna, yellow `GPIO27` LED, and `< 100 mA` draw. |
| Waveshare ESP32-C5-Zero | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | Verified (~\$6.99). Built-in ceramic antenna plus `GPIO26`-switched `IPEX-1` (`U.FL`) socket and color-coded `WS2812` RGB LED. |
| ESP32-P4 PoE Bridge | {{< no >}} | {{< no >}} | {{< no >}} | {{< yes >}} | Verified Waveshare `ESP32-P4-WIFI6-POE-ETH` `802.3af` bridge (`TCP/UDP :5480`). Powers a USB Hub (`H1`) up to `100 m` over Cat5e/Cat6. |

<div class="doc-status-legend not-prose" aria-label="Hardware support legend">
  <span class="doc-status-legend-item">{{< yes >}} <span>Verified on physical hardware</span></span>
  <span class="doc-status-legend-item">{{< no >}} <span>Not applicable</span></span>
</div>

> [!TIP]
> The **Seeed Studio XIAO ESP32-C5** includes a snap-on external `2.4 / 5 GHz` antenna in the box. If you prefer using an external antenna without buying one separately, pick the XIAO ([Parts & Assembly](../../hardware/parts-and-assembly/)).

### ESP32-C5 Board Comparison

| Feature | Seeed Studio XIAO ESP32-C5 | Waveshare ESP32-C5-Zero |
| :--- | :--- | :--- |
| Footprint | `21.0 x 17.8 mm` | `18.0 x 28.0 mm` |
| Default Antenna | Snap-on `U.FL` dual-band antenna (included) | Onboard `2.4 / 5 GHz` ceramic antenna (`GPIO26` Low) |
| External Antenna | Included `U.FL` socket | Optional `IPEX-1` (`U.FL`) socket (`GPIO26` High in Flasher) |
| Status Indicator | Yellow `0603` SMD LED (`GPIO27` blink codes) | `WS2812` RGB LED (`GPIO27` solid green/cyan + color blinks) |
| Firmware Images | `slaprf-xiao-c5.bin` / `slaprf-xiao-c5-ble.bin` | `slaprf-waveshare-c5-zero-usb.bin` / `slaprf-waveshare-c5-zero-ble.bin` |
| Recommended Supply | `5 V` BEC or USB port (`>= 350 mA`) | Regulated `5 V / 500 mA` BEC or direct USB port |

## External Timing Systems

SlapRF also connects directly to existing club timing hardware without modifying timer firmware. See [External Timers](../../journeys/external-timers/) for connection steps.

| Timing System | Multi-Gate Splits | Max Pilots | Host Transport | Verified Notes |
| :--- | :---: | :---: | :--- | :--- |
| RotorHazard (`RH`) | {{< yes >}} | Up to 8 | USB Serial or Wi-Fi / Ethernet | Streams live RSSI and pass events from RotorHazard servers or serial nodes. |
| ImmersionRC LapRF 8-Way | {{< no >}} | 8 | Ethernet (`TCP :5403`) or USB | Connects directly to the LapRF 8-Way puck for single-gate Practice and Races. |
