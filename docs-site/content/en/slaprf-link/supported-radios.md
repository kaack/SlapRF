---
title: Supported Radios
weight: 6
audience: [pilots, race_directors, practice_directors]
---

SlapRF Link runs on EdgeTX radios with built-in ExpressLRS and an ELRS Backpack chip. It includes a touch interface for newer radios with large color screens, and a compact jog-wheel interface for monochrome radios with a large enough screen, such as the RadioMaster Boxer.

## Color Touch Radios

| Radio | Status | Backpack Chip | Display | Screen Size | Resolution |
| :--- | :---: | :--- | :--- | :--- | :--- |
| RadioMaster TX16S MKII | {{< yes >}} | `ESP8285` | IPS Touch | `4.3"` | `480 × 272` |
| RadioMaster TX16S MK3 | {{< unverified >}} | `ESP32-C3` | IPS Touch | `5.0"` | `800 × 480` |
| RadioMaster TX15 | {{< unverified >}} | `ESP32-C3` | IPS Touch | `3.5"` | `480 × 320` |
| RadioMaster GX15 | {{< unverified >}} | `ESP32-C3` | IPS Touch | `3.5"` | `480 × 320` |
| Jumper T15 | {{< unverified >}} | `ESP8285` | IPS Touch | `3.5"` | `480 × 320` |
| Jumper T15 DUO | {{< unverified >}} | `ESP32-C3` | IPS Touch | `3.5"` | `480 × 320` |
| Jumper T18 DUO | {{< unverified >}} | `ESP32-C3` | IPS Touch | `4.3"` | `480 × 272` |
| Jumper T22 DUO | {{< unverified >}} | `ESP32-C3` | IPS Touch | `3.5"` | `480 × 320` |
| HelloRadio V16 / V16R | {{< unverified >}} | `ESP8285` | IPS Touch | `4.3"` | `480 × 272` |
| HelloRadio V15 | {{< unverified >}} | `ESP32-C3` | IPS Touch | `4.3"` | `480 × 272` |

## Monochrome Radios

| Radio | Status | Backpack Chip | Display | Screen Size | Resolution |
| :--- | :---: | :--- | :--- | :--- | :--- |
| RadioMaster Boxer | {{< yes >}} | `ESP8285` | LCD | `2.0"` | `128 × 64` |
| RadioMaster GX12 | {{< unverified >}} | `ESP32-C3` | OLED | `2.4"` | `128 × 64` |
| RadioMaster Zorro | {{< unverified >}} | `ESP8285` | LCD | `1.8"` | `128 × 64` |
| RadioMaster Pocket | {{< unverified >}} | `ESP8285` | LCD | `1.7"` | `128 × 64` |
| RadioMaster TX12 MKII | {{< unverified >}} | `ESP8285` | LCD | `1.7"` | `128 × 64` |
| Jumper T14 | {{< unverified >}} | `ESP8285` | OLED | `2.4"` | `128 × 64` |
| Jumper T12 MAX | {{< unverified >}} | `ESP8285` | OLED | `1.7"` | `128 × 64` |
| HelloRadio V14 | {{< unverified >}} | `ESP8285` | OLED | `2.4"` | `128 × 64` |

<div class="doc-status-legend not-prose" aria-label="Radio support legend">
  <span class="doc-status-legend-item">{{< yes >}} <span>Verified on physical hardware</span></span>
  <span class="doc-status-legend-item">{{< unverified >}} <span>Built, pending physical verification</span></span>
</div>

## Hardware Requirements

- **Built-in ExpressLRS**: The radio must have a built-in ExpressLRS module with an ELRS Backpack chip. External ExpressLRS modules and 4-in-1 multi-protocol versions are not supported.
- **Screen**: Works on newer EdgeTX radios with large color touch screens and on monochrome LCD or OLED radios with a screen the size of the RadioMaster Pocket, Boxer, or larger. Radios without a screen or with tiny status-strip displays are not supported.
- **EdgeTX `2.10` or newer** installed on the radio.
