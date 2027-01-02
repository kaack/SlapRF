---
title: Radios compatibles
weight: 6
audience: [pilots, race_directors, practice_directors]
---

SlapRF Link funciona en radios EdgeTX con ExpressLRS integrado y chip ELRS Backpack. Incluye una interfaz táctil para radios recientes con pantallas grandes a color y una interfaz compacta controlada por rueda de desplazamiento para radios monocromáticas con pantalla suficiente, como la RadioMaster Boxer.

## Radios táctiles a color

| Radio | Estado | Chip Backpack | Pantalla | Tamaño | Resolución |
| :--- | :---: | :--- | :--- | :--- | :--- |
| RadioMaster TX16S MKII | {{< yes >}} | `ESP8285` | IPS táctil | `4.3"` | `480 × 272` |
| RadioMaster TX16S MK3 | {{< unverified >}} | `ESP32-C3` | IPS táctil | `5.0"` | `800 × 480` |
| RadioMaster TX15 | {{< unverified >}} | `ESP32-C3` | IPS táctil | `3.5"` | `480 × 320` |
| RadioMaster GX15 | {{< unverified >}} | `ESP32-C3` | IPS táctil | `3.5"` | `480 × 320` |
| Jumper T15 | {{< unverified >}} | `ESP8285` | IPS táctil | `3.5"` | `480 × 320` |
| Jumper T15 DUO | {{< unverified >}} | `ESP32-C3` | IPS táctil | `3.5"` | `480 × 320` |
| Jumper T18 DUO | {{< unverified >}} | `ESP32-C3` | IPS táctil | `4.3"` | `480 × 272` |
| Jumper T22 DUO | {{< unverified >}} | `ESP32-C3` | IPS táctil | `3.5"` | `480 × 320` |
| HelloRadio V16 / V16R | {{< unverified >}} | `ESP8285` | IPS táctil | `4.3"` | `480 × 272` |
| HelloRadio V15 | {{< unverified >}} | `ESP32-C3` | IPS táctil | `4.3"` | `480 × 272` |

## Radios monocromáticas

| Radio | Estado | Chip Backpack | Pantalla | Tamaño | Resolución |
| :--- | :---: | :--- | :--- | :--- | :--- |
| RadioMaster Boxer | {{< yes >}} | `ESP8285` | LCD | `2.0"` | `128 × 64` |
| RadioMaster GX12 | {{< unverified >}} | `ESP32-C3` | OLED | `2.4"` | `128 × 64` |
| RadioMaster Zorro | {{< unverified >}} | `ESP8285` | LCD | `1.8"` | `128 × 64` |
| RadioMaster Pocket | {{< unverified >}} | `ESP8285` | LCD | `1.7"` | `128 × 64` |
| RadioMaster TX12 MKII | {{< unverified >}} | `ESP8285` | LCD | `1.7"` | `128 × 64` |
| Jumper T14 | {{< unverified >}} | `ESP8285` | OLED | `2.4"` | `128 × 64` |
| Jumper T12 MAX | {{< unverified >}} | `ESP8285` | OLED | `1.7"` | `128 × 64` |
| HelloRadio V14 | {{< unverified >}} | `ESP8285` | OLED | `2.4"` | `128 × 64` |

<div class="doc-status-legend not-prose" aria-label="Leyenda de compatibilidad de radios">
  <span class="doc-status-legend-item">{{< yes >}} <span>Verificada en hardware físico</span></span>
  <span class="doc-status-legend-item">{{< unverified >}} <span>Compilada, pendiente de verificación física</span></span>
</div>

## Requisitos de hardware

- **ExpressLRS integrado**: La radio debe contar con un módulo ExpressLRS integrado con chip ELRS Backpack. Los módulos ExpressLRS externos y las versiones multiprotocolo 4-en-1 no son compatibles.
- **Pantalla**: Funciona en radios EdgeTX recientes con pantallas táctiles grandes a color y en radios monocromáticas LCD u OLED con pantalla del tamaño de la RadioMaster Pocket, Boxer o superior. Las radios sin pantalla o con pantallas diminutas de barra de estado no son compatibles.
- **EdgeTX `2.10` o posterior** instalado en la radio.
