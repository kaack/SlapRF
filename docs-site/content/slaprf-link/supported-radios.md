---
title: Supported Radios
weight: 2
---

SlapRF Link runs on EdgeTX radios with a built-in ExpressLRS TX module and an internal `ESP8285` or `ESP32-C3` Wi-Fi backpack. The Lua app provides a full-color touch interface on `480 × 272` and higher displays, and a compact 1-bit interface on `128 × 64` monochrome LCD and OLED displays.

## Color Touch Radios

| Radio | Status | Backpack Chip | Display | Screen Size | Resolution |
| :--- | :---: | :--- | :--- | :--- | :--- |
| RadioMaster TX16S MKII | {{< yes >}} | `ESP8285` | IPS Color Touch | `4.3"` | `480 × 272` |
| RadioMaster TX16S MK3 | {{< unverified >}} | `ESP32-C3` | IPS Color Touch | `5.0"` | `800 × 480` |
| RadioMaster TX15 | {{< unverified >}} | `ESP32-C3` | IPS Color Touch | `3.5"` | `480 × 320` |
| RadioMaster GX15 | {{< unverified >}} | `ESP32-C3` | IPS Color Touch | `3.5"` | `480 × 320` |
| Jumper T15 | {{< unverified >}} | `ESP8285` | IPS Color Touch | `3.5"` | `480 × 320` |
| Jumper T15 DUO | {{< unverified >}} | `ESP32-C3` | IPS Color Touch | `3.5"` | `480 × 320` |
| Jumper T18 DUO | {{< unverified >}} | `ESP32-C3` | IPS Color Touch | `4.3"` | `480 × 272` |
| Jumper T22 DUO | {{< unverified >}} | `ESP32-C3` | IPS Color Touch | `3.5"` | `480 × 320` |
| HelloRadio V16 / V16R | {{< unverified >}} | `ESP8285` | IPS Color Touch | `4.3"` | `480 × 272` |
| HelloRadio V15 | {{< unverified >}} | `ESP32-C3` | IPS Color Touch | `4.3"` | `480 × 272` |

## Monochrome Radios

| Radio | Status | Backpack Chip | Display | Screen Size | Resolution |
| :--- | :---: | :--- | :--- | :--- | :--- |
| RadioMaster Boxer | {{< unverified >}} | `ESP8285` | Monochrome LCD | `2.0"` | `128 × 64` |
| RadioMaster GX12 | {{< unverified >}} | `ESP32-C3` | Monochrome OLED | `2.4"` | `128 × 64` |
| RadioMaster Zorro | {{< unverified >}} | `ESP8285` | Monochrome LCD | `1.8"` | `128 × 64` |
| RadioMaster Pocket | {{< unverified >}} | `ESP8285` | Monochrome LCD | `1.7"` | `128 × 64` |
| RadioMaster TX12 MKII | {{< unverified >}} | `ESP8285` | Monochrome LCD | `1.7"` | `128 × 64` |
| Jumper T14 | {{< unverified >}} | `ESP8285` | Monochrome OLED | `2.4"` | `128 × 64` |
| Jumper T12 MAX | {{< unverified >}} | `ESP8285` | Monochrome OLED | `1.7"` | `128 × 64` |
| HelloRadio V14 | {{< unverified >}} | `ESP8285` | Monochrome OLED | `2.4"` | `128 × 64` |

<div class="doc-status-legend not-prose" aria-label="Radio support legend">
  <span class="doc-status-legend-item">{{< yes >}} <span>Verified on physical hardware</span></span>
  <span class="doc-status-legend-item">{{< unverified >}} <span>Built, pending physical verification</span></span>
</div>

## Hardware Requirements

- **Built-in ExpressLRS with TX Backpack**: The radio must use an internal ExpressLRS module with an `ESP8285` or `ESP32-C3` TX Backpack. External ExpressLRS modules and 4-in-1 multi-protocol versions are not supported.
- **Display resolution**: Color radios require at least `480 × 272` pixels. Monochrome radios require `128 × 64` pixels on a `1.7"` or larger screen. Screenless transmitters and `1.3"` micro-OLED panels are not supported.
- **EdgeTX `2.10` or newer**: Required for CRSF parameter routing and dynamic Lua script loading.
