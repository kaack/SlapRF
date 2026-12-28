---
title: Supported Hardware
weight: 3
---

SlapRF lets you build gate timers from off-the-shelf `ESP32-C5` and `ESP32-P4` boards, or connect directly to existing FPVGate, RotorHazard, and ImmersionRC LapRF hardware.

## DIY Gate Timers

Every board below uses an `ESP32-C5` `5.8 GHz` radio, either standalone or built in as a coprocessor on the `ESP32-P4-NANO-WIFI6-DB`. All boards run the same timing engine and wireless Spoke link, so you can mix any of them on the same track.

| Timer Board | BLE | Wi-Fi | USB | PoE | Spoke | Notes |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| [Seeed XIAO ESP32-C5](https://www.seeedstudio.com/Seeed-Studio-XIAO-ESP32C5-p-6609.html) | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Recommended wireless starter board (\$6.90). Thumb-sized with included antenna and yellow LED. |
| [Waveshare ESP32-P4-NANO-WIFI6-DB-KIT-B](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm?sku=35556) | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | Recommended wired PoE bundle (\$25 - \$29). Includes an onboard `ESP32-C5` coprocessor, RJ45 Ethernet, snap-on PoE module, and antenna. |
| [Waveshare ESP32-C5-Zero](https://www.waveshare.com/esp32-c5-zero.htm) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Compact board (\$6.99) with built-in ceramic antenna, external antenna socket, and RGB LED. |
| [Waveshare ESP32-C5-MINI-KIT](https://www.waveshare.com/esp32-c5-mini-kit.htm) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Compact board (\$7.99 - \$13.79) available with built-in or external antenna and RGB LED. |
| [Waveshare ESP32-C5-Pico](https://www.waveshare.com/esp32-c5-pico.htm?sku=35532) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Full-size board (\$9.99 - \$14.99) with spaced buttons, built-in or external antenna, and RGB LED. |
| [Waveshare ESP32-C5-WIFI6-KIT](https://www.waveshare.com/esp32-c5-wifi6-kit-n16r4.htm?sku=34455) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Larger dual-`USB-C` board (\$11.99) with built-in or external antenna and RGB LED. |

> [!TIP]
> Not sure which board or antenna to buy? See [Board & Antenna Selection](../../hardware/board-and-antenna-selection/) to compare indoor and outdoor setups.

### Gate Timer Board Comparison

| Feature | XIAO C5 | P4-NANO-WIFI6-DB | C5-Zero | C5-MINI-KIT | C5-Pico | C5-WIFI6-KIT |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Chipset | `ESP32-C5` | `ESP32-P4` + `C5` | `ESP32-C5` | `ESP32-C5` | `ESP32-C5` | `ESP32-C5` |
| Antenna | `U.FL` (inc.) | `IPEX-4` (inc.) | Ceramic + `IPEX-1` | PCB or `IPEX-4` | PCB or `IPEX-4` | PCB or `U.FL` |
| Indicators | Yellow LED | Red Power + RJ45 | RGB LED | RGB LED | RGB LED | RGB LED |
| Power Input | `5 V` USB-C | `5 V` USB-C or PoE | `5 V` USB-C | `5 V` USB-C | `5 V` USB-C | `5 V` USB-C |
| Wired Ports | `USB-C` | `USB-C` + `RJ45` | `USB-C` | `USB-C` | `USB-C` | Dual `USB-C` |

## Third-Party Timing Systems

SlapRF also connects directly to existing club timing hardware without changing your timer firmware. See [Third-Party Timers](../../journeys/third-party-timers/) for connection steps.

| Timing System | Status | Multi-Gate Splits | Max Pilots | Host Transport | Notes |
| :--- | :---: | :---: | :---: | :--- | :--- |
| RotorHazard | {{< yes >}} | {{< yes >}} | Up to 8 | USB Serial or Wi-Fi / Ethernet | Streams live RSSI and pass events from RotorHazard servers or serial nodes. |
| ImmersionRC LapRF 8-Way | {{< yes >}} | {{< unverified >}} | 8 | Ethernet or USB | Connects directly to LapRF 8-Way units for Practice and Races. |
| [FPVGate](https://fpvgate.xyz/shop) | {{< unverified >}} | {{< unverified >}} | 1 or 8 | Wi-Fi / LAN, USB Net, or USB Serial | Supports [FPVGate C5MK AIO](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO), [Novacore AIO](https://fpvgate.xyz/shop?id=FPVGate-AIO), and [C5MK Standalone](https://fpvgate.xyz/c5.html). |

<div class="doc-status-legend not-prose" aria-label="Hardware support legend">
  <span class="doc-status-legend-item">{{< yes >}} <span>Verified on physical hardware</span></span>
  <span class="doc-status-legend-item">{{< unverified >}} <span>Built, pending physical verification</span></span>
  <span class="doc-status-legend-item">{{< no >}} <span>Not supported</span></span>
</div>
