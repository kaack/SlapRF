---
title: Hardware compatible
weight: 3
---

SlapRF te permite armar timers de portal con placas comerciales `ESP32-C5` y `ESP32-P4`, o conectarte directamente a hardware existente de FPVGate, RotorHazard e ImmersionRC LapRF.

## Timers de portal DIY

Todas las placas siguientes utilizan una radio `ESP32-C5` de `5.8 GHz`, ya sea de forma independiente o integrada como coprocesador en la placa `ESP32-P4-NANO-WIFI6-DB`. Todas ejecutan el mismo motor de cronometraje y enlace inalámbrico Spoke, por lo que puedes combinar cualquiera de ellas en la misma pista.

| Placa de timer | BLE | Wi-Fi | USB | PoE | Spoke | Notas |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| [Seeed XIAO ESP32-C5](https://www.seeedstudio.com/Seeed-Studio-XIAO-ESP32C5-p-6609.html) | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Placa inalámbrica inicial recomendada (\$6.90). Tamaño miniatura con antena incluida y LED amarillo. |
| [Waveshare ESP32-P4-NANO-WIFI6-DB-KIT-B](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm?sku=35556) | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | Kit PoE por cable recomendado (\$25 - \$29). Incluye coprocesador `ESP32-C5` integrado, Ethernet RJ45, módulo PoE acoplable y antena. |
| [Waveshare ESP32-C5-Zero](https://www.waveshare.com/esp32-c5-zero.htm) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Placa compacta (\$6.99) con antena cerámica integrada, conector para antena externa y LED RGB. |
| [Waveshare ESP32-C5-MINI-KIT](https://www.waveshare.com/esp32-c5-mini-kit.htm) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Placa compacta (\$7.99 - \$13.79) disponible con antena integrada o externa y LED RGB. |
| [Waveshare ESP32-C5-Pico](https://www.waveshare.com/esp32-c5-pico.htm?sku=35532) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Placa de tamaño completo (\$9.99 - \$14.99) con botones espaciados, antena integrada o externa y LED RGB. |
| [Waveshare ESP32-C5-WIFI6-KIT](https://www.waveshare.com/esp32-c5-wifi6-kit-n16r4.htm?sku=34455) | {{< yes >}} | {{< unverified >}} | {{< yes >}} | {{< no >}} | {{< yes >}} | Placa de mayor tamaño con doble `USB-C` (\$11.99), antena integrada o externa y LED RGB. |

> [!TIP]
> ¿No sabes qué placa o antena comprar? Consulta [Selección de placa y antena](../../hardware/board-and-antenna-selection/) para comparar configuraciones de interior y exterior.

### Comparativa de placas de timer

| Característica | XIAO C5 | P4-NANO-WIFI6-DB | C5-Zero | C5-MINI-KIT | C5-Pico | C5-WIFI6-KIT |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Chipset | `ESP32-C5` | `ESP32-P4` + `C5` | `ESP32-C5` | `ESP32-C5` | `ESP32-C5` | `ESP32-C5` |
| Antena | `U.FL` (incl.) | `IPEX-4` (incl.) | Cerámica + `IPEX-1` | PCB o `IPEX-4` | PCB o `IPEX-4` | PCB o `U.FL` |
| Indicadores | LED amarillo | Alimentación rojo + RJ45 | LED RGB | LED RGB | LED RGB | LED RGB |
| Alimentación | `5 V` USB-C | `5 V` USB-C o PoE | `5 V` USB-C | `5 V` USB-C | `5 V` USB-C | `5 V` USB-C |
| Puertos por cable | `USB-C` | `USB-C` + `RJ45` | `USB-C` | `USB-C` | `USB-C` | Doble `USB-C` |

## Sistemas de cronometraje de terceros

SlapRF también se conecta directamente a sistemas de cronometraje existentes en clubes sin modificar el firmware de tus timers. Consulta [Timers de terceros](../../journeys/third-party-timers/) para ver los pasos de conexión.

| Sistema de cronometraje | Estado | Parciales multiportal | Máx. pilotos | Conexión con el host | Notas |
| :--- | :---: | :---: | :---: | :--- | :--- |
| RotorHazard | {{< yes >}} | {{< yes >}} | Hasta 8 | USB Serie o Wi-Fi / Ethernet | Transmite RSSI en vivo y eventos de pase desde servidores o nodos serie de RotorHazard. |
| ImmersionRC LapRF 8-Way | {{< yes >}} | {{< unverified >}} | 8 | Ethernet o USB | Se conecta directamente a unidades LapRF 8-Way para sesiones de práctica y carreras. |
| [FPVGate](https://fpvgate.xyz/shop) | {{< unverified >}} | {{< unverified >}} | 1 u 8 | Wi-Fi / LAN, USB Net o USB Serie | Compatible con [FPVGate C5MK AIO](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO), [Novacore AIO](https://fpvgate.xyz/shop?id=FPVGate-AIO) y [C5MK Standalone](https://fpvgate.xyz/c5.html). |

<div class="doc-status-legend not-prose" aria-label="Leyenda de compatibilidad de hardware">
  <span class="doc-status-legend-item">{{< yes >}} <span>Verificado en hardware físico</span></span>
  <span class="doc-status-legend-item">{{< unverified >}} <span>Implementado, pendiente de verificación física</span></span>
  <span class="doc-status-legend-item">{{< no >}} <span>No compatible</span></span>
</div>
