---
title: Supported Hardware
weight: 3
---

SlapRF runs with DIY `ESP32-C5` gate timers, an optional `ESP32-P4` PoE Ethernet bridge, and third-party FPVGate, RotorHazard, or ImmersionRC LapRF timing systems.

## DIY Gate Timers

All supported `ESP32-C5` gate timers share the same timing engine and wireless link, so you can mix and match any of the boards below as a Hub or wireless Spoke on the same track.

| Timer Board | BLE Hub | USB Hub | Spoke | Verified Hardware & Notes |
| :--- | :---: | :---: | :---: | :--- |
| [Seeed XIAO ESP32-C5](https://www.seeedstudio.com/Seeed-Studio-XIAO-ESP32C5-p-6609.html) | {{< yes >}} | {{< yes >}} | {{< yes >}} | Recommended default (\$6.90). Includes snap-on `2.4 / 5 GHz` `U.FL` antenna, yellow `GPIO27` LED, and `< 100 mA` draw. |
| [Waveshare ESP32-C5-Zero](https://www.waveshare.com/esp32-c5-zero.htm) | {{< yes >}} | {{< yes >}} | {{< yes >}} | Verified (\$6.99). Mini `18 x 28 mm` stamp with `GPIO26`-switched `IPEX-1` (`U.FL`) socket, ceramic antenna, and `WS2812` RGB LED. Add an external `IPEX-1` antenna for track use. |
| [Waveshare ESP32-C5-WIFI6-KIT](https://www.waveshare.com/esp32-c5-wifi6-kit-n16r4.htm?sku=34455) | {{< yes >}} | {{< yes >}} | {{< yes >}} | Verified (\$11.99). Order the **`-U` external `U.FL` antenna model** (`ESP32-C5-WIFI6-KIT-N32R8-U`, includes `2.4 / 5 GHz` antenna and `WS2812` `IO27` RGB LED). |

> [!WARNING]
> **Make sure to buy the `U.FL` (`IPEX-1`) external-antenna models.** Some boards also come in PCB-antenna-only variants without a `U.FL` connector (such as non-`-U` **Waveshare ESP32-C5-WIFI6-KIT** listings); do not buy those when building from scratch. If you already own a board with only a built-in PCB or ceramic antenna, it is still supported with the same firmware, but an external `2.4 / 5 GHz` antenna is recommended for field gate timing ([Parts & Assembly](../../hardware/parts-and-assembly/)).

### ESP32-C5 Board Comparison

| Feature | Seeed XIAO ESP32-C5 | Waveshare ESP32-C5-Zero | Waveshare ESP32-C5-WIFI6-KIT |
| :--- | :--- | :--- | :--- |
| Footprint | `21.0 x 17.8 mm` | `18.0 x 28.0 mm` | `25.4 x 61.4 mm` |
| Default Antenna | Snap-on `U.FL` antenna (included) | Onboard ceramic (`GPIO26` Low) | Snap-on `U.FL` antenna (included on `-U` model) |
| External Antenna | Included `U.FL` socket | Recommended `IPEX-1` (`GPIO26` High) | Included `U.FL` socket (`-U` model recommended) |
| Status Indicator | Yellow SMD LED (`GPIO27` blinks) | `WS2812` RGB LED (`GPIO27`) | `WS2812` RGB LED (`IO27` between USB ports) |
| Power Input | External `5 V` USB-C BEC | External `5 V / 500 mA` USB-C BEC | External `5 V / 500 mA` USB-C BEC |
| USB Port | Single native `USB-C` | Single native `USB-C` | Dual `USB-C` (use **`USB`** port next to `RST`) |

## DIY PoE Ethernet Hardware

Current `ESP32-C5` timer boards do not include built-in Ethernet or PoE. To run PoE to the Start / Finish gate up to `100 m` (`328 ft`) away over a single Cat5e or Cat6 cable, pair any supported `ESP32-C5` USB Hub (`H1`) with a PoE Ethernet bridge. See [PoE Ethernet Bridge](../../hardware/poe-bridge/) for wiring and setup.

| PoE Bridge Board | 802.3af PoE | Powers USB Hub | Verified Hardware & Notes |
| :--- | :---: | :---: | :--- |
| [Waveshare ESP32-P4-WIFI6-POE-ETH](https://www.waveshare.com/esp32-p4-wifi6-poe-eth.htm?sku=32832) | {{< yes >}} | {{< yes >}} | Verified (\$24.99 - \$30.00, `SKU 32832` Basic Kit). Bridges any `ESP32-C5` USB Hub (`H1`) over `USB-A` to `100 Mbps` RJ45 (`TCP/UDP :5480`) with no gate battery needed. |

## Third-Party Timing Systems

SlapRF also connects directly to existing club timing hardware without modifying timer firmware. See [Third-Party Timers](../../journeys/third-party-timers/) for connection steps.

| Timing System | Multi-Gate Splits | Max Pilots | Host Transport | Verified Notes |
| :--- | :---: | :---: | :--- | :--- |
| [FPVGate C5MK AIO](https://fpvgate.xyz/shop-fpvgate?id=FPVGate+C5MK+AIO) / [S3](https://fpvgate.xyz/shop-fpvgate.html) / [C5MK Standalone](https://fpvgate.xyz/c5.html) | {{< unverified >}} | 1 (RX5808) or 8 (C5) | Wi-Fi / LAN (`HTTP` + `SSE`), S3 USB Net (Windows/Linux), or C5MK USB Serial | Native `/api/rh/*` SSE client (`20 Hz` 10-bit C5 RSSI + gate LED/audio sync), one-click USB Net, and C5MK `API 36` serial support. Pending physical bench verification. |
| RotorHazard (`RH`) | {{< yes >}} | Up to 8 | USB Serial or Wi-Fi / Ethernet | Streams live RSSI and pass events from RotorHazard servers or serial nodes. |
| ImmersionRC LapRF 8-Way | {{< no >}} | 8 | Ethernet (`TCP :5403`) or USB | Connects directly to the LapRF 8-Way puck for single-gate Practice and Races. |

<div class="doc-status-legend not-prose" aria-label="Hardware support legend">
  <span class="doc-status-legend-item">{{< yes >}} <span>Verified on physical hardware</span></span>
  <span class="doc-status-legend-item">{{< unverified >}} <span>Built, pending physical verification</span></span>
  <span class="doc-status-legend-item">{{< no >}} <span>Not supported</span></span>
</div>
