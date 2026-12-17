---
title: Supported Hardware
weight: 3
---

SlapRF runs with DIY `ESP32-C5` and `ESP32-P4-NANO` gate timers (Bluetooth, Wi-Fi, USB-C, or PoE Ethernet) and third-party FPVGate, RotorHazard, or ImmersionRC LapRF timing systems.

## DIY Gate Timers

All supported DIY gate timers share the same `5.8 GHz` timing engine and `2.4 GHz` wireless Spoke protocol, so you can mix any of the boards below as a Hub (`H1`) or wireless Spoke (`T1` to `T6`) on the same track.

| Timer Board | BLE | Wi-Fi | USB | PoE | Spoke | Notes |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| [Seeed XIAO ESP32-C5](https://www.seeedstudio.com/Seeed-Studio-XIAO-ESP32C5-p-6609.html) | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Recommended wireless starter board (\$6.90). Thumb-sized with included antenna and yellow LED. |
| [Waveshare ESP32-P4-NANO-WIFI6-DB](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm) | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | Recommended wired PoE board (\$19.99, plus optional `PoE Module (C)`). Built-in RJ45 Ethernet and included antenna. |
| [Waveshare ESP32-C5-Zero](https://www.waveshare.com/esp32-c5-zero.htm) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Compact board (\$6.99) with built-in ceramic antenna, external antenna socket, and RGB LED. |
| [Waveshare ESP32-C5-MINI-KIT](https://www.waveshare.com/esp32-c5-mini-kit.htm) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Compact board (\$7.99 - \$13.79) with built-in antenna or external antenna (`-U`) and RGB LED. |
| [Waveshare ESP32-C5-Pico](https://www.waveshare.com/esp32-c5-pico.htm?sku=35532) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Full-size board (\$9.99 - \$14.99) with spaced center buttons, built-in or external antenna (`-U`), and RGB LED. |
| [Waveshare ESP32-C5-WIFI6-KIT](https://www.waveshare.com/esp32-c5-wifi6-kit-n16r4.htm?sku=34455) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Larger dual-`USB-C` board (\$11.99) with built-in antenna or external antenna (`-U`) and RGB LED. |

> [!TIP]
> Boards with built-in ceramic or PCB antennas and boards with external `FPC` or `SMA` antennas run the same SlapRF protocol. See [Board & Antenna Selection](../../hardware/board-and-antenna-selection/) to compare board footprints and choose the right antenna for indoor or outdoor gate layouts.

### Gate Timer Board Comparison

| Feature | XIAO C5 | P4-NANO-WIFI6-DB | C5-Zero | C5-MINI-KIT | C5-Pico | C5-WIFI6-KIT |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Size (`mm`) | `21.0 x 17.8` | `39.0 x 36.0` | `18.0 x 28.0` | `21.0 x 28.5` | `21.0 x 51.0` | `25.4 x 61.4` |
| Antenna | `U.FL` (inc.) | `IPEX-4` (inc.) | Ceramic + `IPEX-1` | PCB or `IPEX-4` | PCB or `IPEX-4` | PCB or `U.FL` |
| Indicators | Yellow LED | Red Power + RJ45 | RGB LED | RGB LED | RGB LED | RGB LED |
| Power Input | `5 V` USB-C | `5 V` USB-C or PoE | `5 V` USB-C | `5 V` USB-C | `5 V` USB-C | `5 V` USB-C |
| Wired Ports | `USB-C` | `USB-C` + `RJ45` | `USB-C` | `USB-C` | `USB-C` | Dual `USB-C` |

## DIY PoE Ethernet Options

For permanent tracks and organized races up to `100 m` (`328 ft`) from the bench, **Waveshare `ESP32-P4-NANO-WIFI6-DB`** is the recommended single-board PoE Hub. Snap on the optional `802.3af` **`PoE Module (C)`** to power and connect Hub `H1` over one Cat5e or Cat6 cable with no second board or USB jumper cable. If you already own a standalone `ESP32-C5` USB Hub, you can also adapt it to Ethernet with the two-board PoE Bridge. See [PoE Ethernet](../../hardware/poe-bridge/) for setup steps.

| PoE Option | Boards at Gate | 802.3af PoE | Notes |
| :--- | :---: | :---: | :--- |
| [Waveshare ESP32-P4-NANO-WIFI6-DB](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm) | `1` (All-in-One) | {{< yes >}} | **Recommended** (\$19.99 board + ~\$8 `PoE Module (C)`). All-in-one `100 Mbps` Ethernet + `ESP32-C5` gate timer (`90%` `5.8 GHz` sweep duty when running with `0` wireless Spokes). |
| [Waveshare ESP32-P4-WIFI6-POE-ETH](https://www.waveshare.com/esp32-p4-wifi6-poe-eth.htm?sku=32832) | `2` (Bridge + C5) | {{< yes >}} | Secondary adapter (\$24.99 - \$30.00, plus an `ESP32-C5` board). Bridges and powers an existing standalone `ESP32-C5` USB Hub (`H1`) over USB-A. |

## Third-Party Timing Systems

SlapRF also connects directly to existing club timing hardware without modifying timer firmware. See [Third-Party Timers](../../journeys/third-party-timers/) for connection steps.

| Timing System | Multi-Gate Splits | Max Pilots | Host Transport | Verified Notes |
| :--- | :---: | :---: | :--- | :--- |
| [FPVGate](https://fpvgate.xyz/shop) | {{< unverified >}} | 1 or 8 | Wi-Fi / LAN, USB Net, or USB Serial | Supports [FPVGate C5MK AIO](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO), [Novacore AIO](https://fpvgate.xyz/shop?id=FPVGate-AIO), and [C5MK Standalone](https://fpvgate.xyz/c5.html) (`20 Hz` C5 RSSI, USB Net, and `API 36` serial). Pending physical verification. |
| RotorHazard (`RH`) | {{< yes >}} | Up to 8 | USB Serial or Wi-Fi / Ethernet | Streams live RSSI and pass events from RotorHazard servers or serial nodes. |
| ImmersionRC LapRF 8-Way | {{< no >}} | 8 | Ethernet (`TCP :5403`) or USB | Connects directly to the LapRF 8-Way unit for single-gate Practice and Races. |

<div class="doc-status-legend not-prose" aria-label="Hardware support legend">
  <span class="doc-status-legend-item">{{< yes >}} <span>Verified on physical hardware</span></span>
  <span class="doc-status-legend-item">{{< unverified >}} <span>Built, pending physical verification</span></span>
  <span class="doc-status-legend-item">{{< no >}} <span>Not supported</span></span>
</div>
