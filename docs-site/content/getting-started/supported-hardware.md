---
title: Supported Hardware
weight: 3
---

SlapRF runs with DIY `ESP32-C5` gate timers, an optional `ESP32-P4` PoE Ethernet bridge, and third-party FPVGate, RotorHazard, or ImmersionRC LapRF timing systems.

## DIY Gate Timers

All supported `ESP32-C5` gate timers share the same timing engine and wireless link, so you can mix and match any of the boards below as a Hub or wireless Spoke on the same track.

| Timer Board | Bluetooth Hub | Wi-Fi Hub | USB Hub | Spoke | Verified Hardware & Notes |
| :--- | :---: | :---: | :---: | :---: | :--- |
| [Seeed XIAO ESP32-C5](https://www.seeedstudio.com/Seeed-Studio-XIAO-ESP32C5-p-6609.html) | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | Recommended default (\$6.90). Includes snap-on `2.4 / 5 GHz` `U.FL` antenna (whip `SMA` recommended for `10-15 m` Wi-Fi Hub), yellow status LED, and `< 100 mA` draw. |
| [Waveshare ESP32-C5-Zero](https://www.waveshare.com/esp32-c5-zero.htm) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< yes >}} | Verified (\$6.99). Mini `18 x 28 mm` stamp with onboard ceramic antenna, software-switched `IPEX-1` (`U.FL`) socket, and RGB status LED. |
| [Waveshare ESP32-C5-MINI-KIT](https://www.waveshare.com/esp32-c5-mini-kit.htm) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< yes >}} | Verified (\$7.99 - \$13.79). Compact `21 x 28.5 mm` board available with a built-in PCB antenna or `-U` `IPEX-4` external antenna; RGB status LED. |
| [Waveshare ESP32-C5-Pico](https://www.waveshare.com/esp32-c5-pico.htm?sku=35532) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< yes >}} | Verified (\$9.99 - \$14.99). `21 x 51 mm` board available with a built-in PCB antenna or `-U` `IPEX-4` external antenna; RGB status LED. |
| [Waveshare ESP32-C5-WIFI6-KIT](https://www.waveshare.com/esp32-c5-wifi6-kit-n16r4.htm?sku=34455) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< yes >}} | Verified (\$11.99). Dual `USB-C` board available with a built-in PCB antenna or `-U` `U.FL` external antenna; RGB status LED. |

> [!TIP]
> Boards with built-in ceramic or PCB antennas and boards with external `FPC` or `SMA` antennas run the same SlapRF firmware, and every option has a matching 3D-printed snap case. See [Board & Antenna Selection](../../hardware/board-and-antenna-selection/) to compare board footprints and choose the right antenna for indoor or outdoor gate layouts.

### ESP32-C5 Board Comparison

| Feature | XIAO ESP32-C5 | C5-Zero | C5-MINI-KIT | C5-Pico | C5-WIFI6-KIT |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Size (`mm`) | `21.0 x 17.8` | `18.0 x 28.0` | `21.0 x 28.5` | `21.0 x 51.0` | `25.4 x 61.4` |
| Antenna | `U.FL` (included) | Ceramic + `IPEX-1` | PCB or `IPEX-4` (`-U`) | PCB or `IPEX-4` (`-U`) | PCB or `U.FL` (`-U`) |
| Status LED | Yellow SMD | RGB LED | RGB LED | RGB LED | RGB LED |
| Power Input | `5 V` USB-C (BEC or power bank) | `5 V` USB-C (BEC or power bank) | `5 V` USB-C (BEC or power bank) | `5 V` USB-C (BEC or power bank) | `5 V` USB-C (BEC or power bank) |
| USB Port | Single `USB-C` | Single `USB-C` | Single `USB-C` | Single `USB-C` | Dual `USB-C` (`USB`) |

## DIY PoE Ethernet Hardware

Current `ESP32-C5` timer boards do not include built-in Ethernet or PoE. To run PoE to the Start / Finish gate up to `100 m` (`328 ft`) away over a single Cat5e or Cat6 cable, pair any supported `ESP32-C5` USB Hub (`H1`) with a PoE Ethernet bridge. See [PoE Ethernet Bridge](../../hardware/poe-bridge/) for wiring and setup.

| PoE Bridge Board | 802.3af PoE | Powers USB Hub | Verified Hardware & Notes |
| :--- | :---: | :---: | :--- |
| [Waveshare ESP32-P4-WIFI6-POE-ETH](https://www.waveshare.com/esp32-p4-wifi6-poe-eth.htm?sku=32832) | {{< yes >}} | {{< yes >}} | Verified (\$24.99 - \$30.00, `SKU 32832` Basic Kit). Bridges any `ESP32-C5` USB Hub (`H1`) over `USB-A` to `100 Mbps` RJ45 (`TCP/UDP :5480`) with no gate battery needed. |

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
