---
title: Matériel pris en charge
weight: 3
---

SlapRF vous permet d'assembler des timers de porte à partir de cartes `ESP32-C5` et `ESP32-P4` du commerce, ou de vous connecter directement à du matériel FPVGate, RotorHazard et ImmersionRC LapRF existant.

## Timers de porte DIY

Toutes les cartes ci-dessous utilisent une radio `ESP32-C5` `5.8 GHz`, soit autonome, soit intégrée comme coprocesseur sur la carte `ESP32-P4-NANO-WIFI6-DB`. Toutes exécutent le même moteur de chronométrage et la même liaison sans fil Spoke : vous pouvez donc les panacher librement sur une même piste.

| Carte timer | BLE | Wi-Fi | USB | PoE | Spoke | Notes |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| [Seeed XIAO ESP32-C5](https://www.seeedstudio.com/Seeed-Studio-XIAO-ESP32C5-p-6609.html) | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Carte sans fil recommandée pour débuter (\$6.90). Format miniature avec antenne fournie et LED jaune. |
| [Waveshare ESP32-P4-NANO-WIFI6-DB-KIT-B](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm?sku=35556) | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | Kit PoE filaire recommandé (\$25 - \$29). Inclut un coprocesseur `ESP32-C5` intégré, Ethernet RJ45, module PoE enfichable et antenne. |
| [Waveshare ESP32-C5-Zero](https://www.waveshare.com/esp32-c5-zero.htm) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Carte compacte (\$6.99) avec antenne céramique intégrée, prise d'antenne externe et LED RGB. |
| [Waveshare ESP32-C5-MINI-KIT](https://www.waveshare.com/esp32-c5-mini-kit.htm) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Carte compacte (\$7.99 - \$13.79) disponible avec antenne intégrée ou externe et LED RGB. |
| [Waveshare ESP32-C5-Pico](https://www.waveshare.com/esp32-c5-pico.htm?sku=35532) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Carte grand format (\$9.99 - \$14.99) avec boutons espacés, antenne intégrée ou externe et LED RGB. |
| [Waveshare ESP32-C5-WIFI6-KIT](https://www.waveshare.com/esp32-c5-wifi6-kit-n16r4.htm?sku=34455) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Grande carte à double port `USB-C` (\$11.99) avec antenne intégrée ou externe et LED RGB. |

> [!TIP]
> Vous hésitez sur la carte ou l'antenne à choisir ? Consultez [Choix de carte et d'antenne](../../hardware/board-and-antenna-selection/) pour comparer les configurations en intérieur et en extérieur.

### Comparatif des cartes timer

| Caractéristique | XIAO C5 | P4-NANO-WIFI6-DB | C5-Zero | C5-MINI-KIT | C5-Pico | C5-WIFI6-KIT |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Puce | `ESP32-C5` | `ESP32-P4` + `C5` | `ESP32-C5` | `ESP32-C5` | `ESP32-C5` | `ESP32-C5` |
| Antenne | `U.FL` (incl.) | `IPEX-4` (incl.) | Céramique + `IPEX-1` | PCB ou `IPEX-4` | PCB ou `IPEX-4` | PCB ou `U.FL` |
| Voyants | LED jaune | Alimentation rouge + RJ45 | LED RGB | LED RGB | LED RGB | LED RGB |
| Alimentation | `5 V` USB-C | `5 V` USB-C ou PoE | `5 V` USB-C | `5 V` USB-C | `5 V` USB-C | `5 V` USB-C |
| Ports filaires | `USB-C` | `USB-C` + `RJ45` | `USB-C` | `USB-C` | `USB-C` | Double `USB-C` |

## Systèmes de chronométrage tiers

SlapRF se connecte également directement au matériel de chronométrage déjà utilisé en club sans modifier le firmware de vos timers. Consultez [Timers tiers](../../journeys/third-party-timers/) pour les étapes de connexion.

| Système de chronométrage | État | Partiels multi-portes | Pilotes max. | Connexion hôte | Notes |
| :--- | :---: | :---: | :---: | :--- | :--- |
| RotorHazard | {{< yes >}} | {{< yes >}} | Jusqu'à 8 | USB série ou Wi-Fi / Ethernet | Diffuse le RSSI en direct et les passages depuis des serveurs ou nœuds série RotorHazard. |
| ImmersionRC LapRF 8-Way | {{< yes >}} | {{< unverified >}} | 8 | Ethernet ou USB | Connexion directe aux boîtiers LapRF 8-Way pour l'entraînement et les courses. |
| [FPVGate](https://fpvgate.xyz/shop) | {{< unverified >}} | {{< unverified >}} | 1 ou 8 | Wi-Fi / LAN, USB Net ou USB série | Compatible avec [FPVGate C5MK AIO](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO), [Novacore AIO](https://fpvgate.xyz/shop?id=FPVGate-AIO) et [C5MK Standalone](https://fpvgate.xyz/c5.html). |

<div class="doc-status-legend not-prose" aria-label="Légende de compatibilité matérielle">
  <span class="doc-status-legend-item">{{< yes >}} <span>Vérifié sur matériel physique</span></span>
  <span class="doc-status-legend-item">{{< unverified >}} <span>Compilé, en attente de vérification physique</span></span>
  <span class="doc-status-legend-item">{{< no >}} <span>Non pris en charge</span></span>
</div>
