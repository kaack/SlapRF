---
title: Unterstützte Hardware
weight: 3
---

Mit SlapRF baust du Gate-Timer aus handelsüblichen `ESP32-C5`- und `ESP32-P4`-Boards oder verbindest dich direkt mit vorhandener Hardware von FPVGate, RotorHazard und ImmersionRC LapRF.

## DIY-Gate-Timer

Jedes unten aufgeführte Board nutzt ein `ESP32-C5` `5.8 GHz`-Funkmodul, entweder eigenständig oder integriert als Coprozessor auf dem `ESP32-P4-NANO-WIFI6-DB`. Auf allen Boards laufen dieselbe Zeitmess-Engine und dieselbe kabellose Spoke-Verbindung, sodass du beliebige Boards auf derselben Strecke kombinieren kannst.

| Timer-Board | BLE | Wi-Fi | USB | PoE | Spoke | Hinweise |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| [Seeed XIAO ESP32-C5](https://www.seeedstudio.com/Seeed-Studio-XIAO-ESP32C5-p-6609.html) | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Empfohlenes kabelloses Einsteiger-Board (\$6.90). Daumengroß mit mitgelieferter Antenne und gelber LED. |
| [Waveshare ESP32-P4-NANO-WIFI6-DB-KIT-B](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm?sku=35556) | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | Empfohlenes kabelgebundenes PoE-Set (\$25 - \$29). Enthält `ESP32-C5`-Coprozessor, RJ45-Ethernet, aufsteckbares PoE-Modul und Antenne. |
| [Waveshare ESP32-C5-Zero](https://www.waveshare.com/esp32-c5-zero.htm) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Kompaktes Board (\$6.99) mit integrierter Keramikantenne, Anschluss für externe Antenne und RGB-LED. |
| [Waveshare ESP32-C5-MINI-KIT](https://www.waveshare.com/esp32-c5-mini-kit.htm) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Kompaktes Board (\$7.99 - \$13.79), erhältlich mit integrierter oder externer Antenne und RGB-LED. |
| [Waveshare ESP32-C5-Pico](https://www.waveshare.com/esp32-c5-pico.htm?sku=35532) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Größeres Board (\$9.99 - \$14.99) mit gut erreichbaren Tasten, integrierter oder externer Antenne und RGB-LED. |
| [Waveshare ESP32-C5-WIFI6-KIT](https://www.waveshare.com/esp32-c5-wifi6-kit-n16r4.htm?sku=34455) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Größeres Board mit zwei `USB-C`-Ports (\$11.99), integrierter oder externer Antenne und RGB-LED. |

> [!TIP]
> Unsicher, welches Board oder welche Antenne passt? Unter [Board- & Antennenauswahl](../../hardware/board-and-antenna-selection/) findest du den Vergleich für Indoor- und Outdoor-Setups.

### Vergleich der Gate-Timer-Boards

| Merkmal | XIAO C5 | P4-NANO-WIFI6-DB | C5-Zero | C5-MINI-KIT | C5-Pico | C5-WIFI6-KIT |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Chipsatz | `ESP32-C5` | `ESP32-P4` + `C5` | `ESP32-C5` | `ESP32-C5` | `ESP32-C5` | `ESP32-C5` |
| Antenne | `U.FL` (inkl.) | `IPEX-4` (inkl.) | Keramik + `IPEX-1` | PCB oder `IPEX-4` | PCB oder `IPEX-4` | PCB oder `U.FL` |
| Statusanzeigen | Gelbe LED | Power rot + RJ45 | RGB-LED | RGB-LED | RGB-LED | RGB-LED |
| Stromversorgung | `5 V` USB-C | `5 V` USB-C oder PoE | `5 V` USB-C | `5 V` USB-C | `5 V` USB-C | `5 V` USB-C |
| Anschlüsse | `USB-C` | `USB-C` + `RJ45` | `USB-C` | `USB-C` | `USB-C` | Dual `USB-C` |

## Zeitmesssysteme von Drittanbietern

SlapRF verbindet sich auch direkt mit vorhandener Club-Zeitmesshardware, ohne die Firmware deiner Timer zu ändern. Die Verbindungsschritte findest du unter [Drittanbieter-Timer](../../journeys/third-party-timers/).

| Zeitmesssystem | Status | Multi-Gate-Sektorzeiten | Max. Piloten | Host-Verbindung | Hinweise |
| :--- | :---: | :---: | :---: | :--- | :--- |
| RotorHazard | {{< yes >}} | {{< yes >}} | Bis zu 8 | USB-Seriell oder Wi-Fi / Ethernet | Überträgt Live-RSSI und Durchflüge von RotorHazard-Servern oder seriellen Knoten. |
| ImmersionRC LapRF 8-Way | {{< yes >}} | {{< unverified >}} | 8 | Ethernet oder USB | Verbindet sich direkt mit LapRF 8-Way-Geräten für Training und Rennen. |
| [FPVGate](https://fpvgate.xyz/shop) | {{< unverified >}} | {{< unverified >}} | 1 oder 8 | Wi-Fi / LAN, USB-Netzwerk oder USB-Seriell | Unterstützt [FPVGate C5MK AIO](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO), [Novacore AIO](https://fpvgate.xyz/shop?id=FPVGate-AIO) und [C5MK Standalone](https://fpvgate.xyz/c5.html). |

<div class="doc-status-legend not-prose" aria-label="Legende zur Hardwareunterstützung">
  <span class="doc-status-legend-item">{{< yes >}} <span>Auf echter Hardware verifiziert</span></span>
  <span class="doc-status-legend-item">{{< unverified >}} <span>Implementiert, Hardware-Verifizierung steht noch aus</span></span>
  <span class="doc-status-legend-item">{{< no >}} <span>Nicht unterstützt</span></span>
</div>
