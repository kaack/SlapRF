---
title: "Unterstützte Fernsteuerungen"
linkTitle: "Unterstützte Fernsteuerungen"
description: "Prüfe, welche EdgeTX-Fernsteuerungen mit Farb-Touchscreen oder Monochrom-Display und integriertem ExpressLRS mit SlapRF Link kompatibel sind."
weight: 6
audience: [pilots, race_directors, practice_directors]
---

SlapRF Link läuft auf EdgeTX-Fernsteuerungen mit integriertem ExpressLRS und ELRS-Backpack-Chip. Es bietet eine Touch-Oberfläche für neuere Fernsteuerungen mit großem Farbdisplay sowie eine kompakte Scrollrad-Oberfläche für Monochrom-Fernsteuerungen mit ausreichend großem Display wie die RadioMaster Boxer.

## Farb-Touchscreen-Fernsteuerungen

| Fernsteuerung | Status | Backpack-Chip | Display | Displaygröße | Auflösung |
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

## Monochrom-Fernsteuerungen

| Fernsteuerung | Status | Backpack-Chip | Display | Displaygröße | Auflösung |
| :--- | :---: | :--- | :--- | :--- | :--- |
| RadioMaster Boxer | {{< yes >}} | `ESP8285` | LCD | `2.0"` | `128 × 64` |
| RadioMaster GX12 | {{< unverified >}} | `ESP32-C3` | OLED | `2.4"` | `128 × 64` |
| RadioMaster Zorro | {{< unverified >}} | `ESP8285` | LCD | `1.8"` | `128 × 64` |
| RadioMaster Pocket | {{< unverified >}} | `ESP8285` | LCD | `1.7"` | `128 × 64` |
| RadioMaster TX12 MKII | {{< unverified >}} | `ESP8285` | LCD | `1.7"` | `128 × 64` |
| Jumper T14 | {{< unverified >}} | `ESP8285` | OLED | `2.4"` | `128 × 64` |
| Jumper T12 MAX | {{< unverified >}} | `ESP8285` | OLED | `1.7"` | `128 × 64` |
| HelloRadio V14 | {{< unverified >}} | `ESP8285` | OLED | `2.4"` | `128 × 64` |

<div class="doc-status-legend not-prose" aria-label="Legende zur Unterstützung von Fernsteuerungen">
  <span class="doc-status-legend-item">{{< yes >}} <span>Auf physischer Hardware verifiziert</span></span>
  <span class="doc-status-legend-item">{{< unverified >}} <span>Gebaut, Hardware-Verifizierung steht noch aus</span></span>
</div>

## Hardware-Voraussetzungen

- **Integriertes ExpressLRS**: Die Fernsteuerung muss ein integriertes ExpressLRS-Modul mit ELRS-Backpack-Chip besitzen. Externe ExpressLRS-Module sowie 4-in-1-Multiprotokoll-Versionen werden nicht unterstützt.
- **Display**: Funktioniert auf aktuellen EdgeTX-Fernsteuerungen mit großem Farb-Touchscreen sowie auf monochromen LCD- oder OLED-Fernsteuerungen ab der Displaygröße einer RadioMaster Pocket oder Boxer. Fernsteuerungen ohne Display oder mit winzigen Statuszeilen-Displays werden nicht unterstützt.
- **EdgeTX `2.10` oder neuer** auf der Fernsteuerung installiert.
