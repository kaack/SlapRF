---
title: Piezas y montaje
description: "Lista de materiales, opciones de batería, pasos de montaje sin soldadura y carcasas impresas en 3D a presión para timers de portal FPV DIY ESP32-C5 de SlapRF."
weight: 2
---

Cada timer de portal SlapRF alimentado por batería se ensambla con piezas comerciales sin necesidad de soldar ni fabricar PCBs a medida, y encaja dentro de una carcasa compacta impresa en 3D para resistir el uso en pista.

{{< board-selector >}}

## Distribución de la placa

{{< board-only id="xiao_c5" >}}
Usa este diagrama para ubicar el puerto USB-C, el LED amarillo de estado (`L`), el conector de antena U.FL, el botón `BOOT` (`B`) y el botón `RESET` (`R`) en el XIAO ESP32-C5:

{{< themed-image light="/images/xiao-c5-board-guide.jpg" dark="/images/xiao-c5-board-guide-dark.jpg" alt="Distribución de la placa Seeed Studio XIAO ESP32-C5" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
Usa este diagrama para ubicar el puerto USB-C, el botón `BOOT` superior izquierdo (`B`), el botón `RESET` superior derecho (`R`), el LED de estado RGB, el conector de antena externa `IPEX-1` (`U.FL`) y la antena cerámica integrada roja en el Waveshare ESP32-C5-Zero:

{{< themed-image light="/images/c5-zero-board-guide.jpg" dark="/images/c5-zero-board-guide-dark.jpg" alt="Distribución de la placa Waveshare ESP32-C5-Zero" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
Usa este diagrama para ubicar el puerto USB-C, el LED de estado `RGB` (a la izquierda sobre `RESET`), el LED de carga `CHG` (a la derecha sobre `BOOT`), el botón `BOOT`, el botón `RESET` y la zona de antena (conector `IPEX-4` en modelos `-U`, o antena de pista en PCB integrada en el borde superior en modelos estándar):

{{< themed-image light="/images/c5-mini-kit-board-guide.jpg" dark="/images/c5-mini-kit-board-guide-dark.jpg" alt="Distribución de la placa Waveshare ESP32-C5-MINI-KIT" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
Usa este diagrama para ubicar el puerto USB-C, el LED de estado `RGB` centrado (sobre el puerto USB-C), los LEDs `PWR` y `CHG` de encendido y carga, el botón `RESET` central izquierdo, el botón `BOOT` central derecho y la zona de antena (conector `IPEX-4` en modelos `-U`, o antena de pista en PCB integrada en el borde superior en modelos estándar):

{{< themed-image light="/images/c5-pico-board-guide.jpg" dark="/images/c5-pico-board-guide-dark.jpg" alt="Distribución de la placa Waveshare ESP32-C5-Pico" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
Usa este diagrama para ubicar el puerto **`USB`** nativo (junto a `RST`), el LED de estado RGB (centrado entre los dos puertos USB-C), el botón `BOOT`, el botón `RESET` (`RST`) y la zona de antena (conector `U.FL` `ANT1` en modelos `WROOM-1U`, o antena de pista en PCB integrada en modelos `WROOM-1`):

{{< themed-image light="/images/c5-wifi6-kit-board-guide.jpg" dark="/images/c5-wifi6-kit-board-guide-dark.jpg" alt="Distribución de la placa Waveshare ESP32-C5-WIFI6-KIT" >}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Usa este diagrama para ubicar el puerto **USB-C** superior (`USB & Power`), el LED rojo de alimentación de `5 V` (marcado como `USER`), el botón `BOOT`, el botón `RESET`, los cabezales amarillos **`PoE` + `5V/GND`**, el puerto **RJ45 Ethernet de `100 Mbps`** y el **conector de antena `IPEX-4` (`MHF4`)** en el módulo `ESP32-C5` integrado:

{{< themed-image light="/images/p4-nano-wifi6-db-board-guide.jpg" dark="/images/p4-nano-wifi6-db-board-guide-dark.jpg" alt="Distribución de la placa Waveshare ESP32-P4-NANO-WIFI6-DB" >}}

El lote `KIT-B` incluye el módulo acoplable **`PoE Module (C)`**, que se conecta sobre los cabezales amarillos `PoE` y `5V/GND`:

{{< themed-image light="/images/p4-nano-poe-module-guide.jpg" dark="/images/p4-nano-poe-module-guide-dark.jpg" alt="Distribución del módulo Waveshare KIT-B PoE Module (C)" >}}
{{< /board-only >}}

## Lista de materiales

{{< board-only id="xiao_c5 waveshare_c5_zero waveshare_c5_mini_kit waveshare_c5_pico waveshare_c5_wifi6_kit" >}}
Elige **Con LiPo de campo** si ya llevas baterías de vuelo de repuesto, o **Con batería externa USB** para usar una batería USB-C autónoma que alimenta un timer durante 50 a 60 horas por carga.

{{< tabs >}}
  {{< tab name="Con LiPo de campo" >}}
  {{< board-only id="xiao_c5" >}}
| Pieza | Función | Fuente de ejemplo | Costo aprox. |
| :--- | :--- | :--- | ---: |
| XIAO ESP32-C5 | Mide el RSSI de VTX en 5.8 GHz y se comunica por ESP-NOW, Bluetooth LE, Wi-Fi de 2.4 GHz o USB-C (incluye antena U.FL a presión). | [Seeed Studio](https://www.seeedstudio.com/Seeed-Studio-XIAO-ESP32C5-p-6609.html)<br/>[Amazon](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20) | \$6.90 |
| BEC USB-C de 5 V | Reduce el voltaje de una LiPo 3S-6S a alimentación USB-C regulada de `5 V`. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[BEC XT60 USB-C](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Cable USB-C corto | Cable USB-C corto que conecta la salida del BEC de `5 V` al XIAO ESP32-C5. | [USB-C corto](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| Batería LiPo 3S-6S | Cualquier batería de vuelo XT60 de repuesto de tu mochila (una 3S de `650 mAh` alimenta un timer ~8 horas). | Batería de vuelo de repuesto | \$0 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_zero" >}}
| Pieza | Función | Fuente de ejemplo | Costo aprox. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-Zero | Mide el RSSI de VTX en 5.8 GHz y se comunica por ESP-NOW, Bluetooth LE, Wi-Fi de 2.4 GHz o USB-C (versión sin pines soldados; incluye antena cerámica integrada y conector `IPEX-1`). | [Waveshare](https://www.waveshare.com/esp32-c5-zero.htm)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20) | \$6.99 |
| Antena IPEX-1 opcional | Antena adhesiva FPC `IPEX-1` (`U.FL`) o latiguillo `SMA` de `2.4 / 5.8 GHz` opcional para mayor alcance exterior (no necesaria con la carcasa `Ceramic`; consulta [Selección de placa y antena](../board-and-antenna-selection/)). | [Antena FPC IPEX-1](https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&tag=oneeyefpv-20) | \$0 - \$6 |
| BEC USB-C de 5 V | Adaptador regulado de `5 V` (`>= 500 mA`) de XT60 a USB-C para baterías LiPo 3S-6S. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[BEC XT60 USB-C](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Cable USB-C corto | Cable USB-C corto que conecta la salida del BEC de `5 V` al ESP32-C5-Zero. | [USB-C corto](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| Batería LiPo 3S-6S | Cualquier batería de vuelo XT60 de repuesto de tu mochila (una 3S de `650 mAh` alimenta un timer ~8 horas). | Batería de vuelo de repuesto | \$0 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_mini_kit" >}}
| Pieza | Función | Fuente de ejemplo | Costo aprox. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-MINI-KIT | Mide el RSSI de VTX en 5.8 GHz y se comunica por ESP-NOW, Bluetooth LE, Wi-Fi de 2.4 GHz o USB-C (placa sin pines soldados; elige antena PCB o antena externa `-U` `IPEX-4` según [Selección de placa y antena](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-mini-kit.htm)<br/>[Amazon](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20) | \$7.99 - \$13.79 |
| BEC USB-C de 5 V | Adaptador regulado de `5 V` (`>= 500 mA`) de XT60 a USB-C para baterías LiPo 3S-6S. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[BEC XT60 USB-C](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Cable USB-C corto | Cable USB-C corto que conecta la salida del BEC de `5 V` al ESP32-C5-MINI-KIT. | [USB-C corto](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| Batería LiPo 3S-6S | Cualquier batería de vuelo XT60 de repuesto de tu mochila (una 3S de `650 mAh` alimenta un timer ~8 horas). | Batería de vuelo de repuesto | \$0 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_pico" >}}
| Pieza | Función | Fuente de ejemplo | Costo aprox. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-Pico | Mide el RSSI de VTX en 5.8 GHz y se comunica por ESP-NOW, Bluetooth LE, Wi-Fi de 2.4 GHz o USB-C (placa sin pines soldados; elige antena PCB o antena externa `-U` `IPEX-4` según [Selección de placa y antena](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-pico.htm?sku=35532)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico&tag=oneeyefpv-20) | \$9.99 - \$14.99 |
| BEC USB-C de 5 V | Adaptador regulado de `5 V` (`>= 500 mA`) de XT60 a USB-C para baterías LiPo 3S-6S. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[BEC XT60 USB-C](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Cable USB-C corto | Cable USB-C corto que conecta la salida del BEC de `5 V` al ESP32-C5-Pico. | [USB-C corto](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| Batería LiPo 3S-6S | Cualquier batería de vuelo XT60 de repuesto de tu mochila (una 3S de `650 mAh` alimenta un timer ~8 horas). | Batería de vuelo de repuesto | \$0 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_wifi6_kit" >}}
| Pieza | Función | Fuente de ejemplo | Costo aprox. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-WIFI6-KIT | Mide el RSSI de VTX en 5.8 GHz y se comunica por ESP-NOW, Bluetooth LE, Wi-Fi de 2.4 GHz o USB-C (placa sin pines soldados; elige antena PCB o antena externa `-U` `U.FL` según [Selección de placa y antena](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-wifi6-kit-n16r4.htm?sku=34455)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT&tag=oneeyefpv-20) | \$11.99 |
| BEC USB-C de 5 V | Adaptador regulado de `5 V` (`>= 500 mA`) de XT60 a USB-C para baterías LiPo 3S-6S. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[BEC XT60 USB-C](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Cable USB-C corto | Cable USB-C corto que conecta la salida del BEC de `5 V` al puerto **`USB`** (junto a `RST`). | [USB-C corto](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| Batería LiPo 3S-6S | Cualquier batería de vuelo XT60 de repuesto de tu mochila (una 3S de `650 mAh` alimenta un timer ~8 horas). | Batería de vuelo de repuesto | \$0 |
  {{< /board-only >}}
  {{< /tab >}}

  {{< tab name="Con batería externa USB" >}}
  {{< board-only id="xiao_c5" >}}
| Pieza | Función | Fuente de ejemplo | Costo aprox. |
| :--- | :--- | :--- | ---: |
| XIAO ESP32-C5 | Mide el RSSI de VTX en 5.8 GHz y se comunica por ESP-NOW, Bluetooth LE, Wi-Fi de 2.4 GHz o USB-C (incluye antena U.FL a presión). | [Seeed Studio](https://www.seeedstudio.com/Seeed-Studio-XIAO-ESP32C5-p-6609.html)<br/>[Amazon](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20) | \$6.90 |
| Batería externa USB-C de 10,000 mAh | Alimenta un timer durante **50 a 60 horas** con carga completa (`37 Wh`), soporta bajo consumo e **incluye cable USB-C desmontable** (sin necesidad de BEC ni cables extra). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_zero" >}}
| Pieza | Función | Fuente de ejemplo | Costo aprox. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-Zero | Mide el RSSI de VTX en 5.8 GHz y se comunica por ESP-NOW, Bluetooth LE, Wi-Fi de 2.4 GHz o USB-C (versión sin pines soldados; incluye antena cerámica integrada y conector `IPEX-1`). | [Waveshare](https://www.waveshare.com/esp32-c5-zero.htm)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20) | \$6.99 |
| Antena IPEX-1 opcional | Antena adhesiva FPC `IPEX-1` (`U.FL`) o latiguillo `SMA` de `2.4 / 5.8 GHz` opcional para mayor alcance exterior (no necesaria con la carcasa `Ceramic`; consulta [Selección de placa y antena](../board-and-antenna-selection/)). | [Antena FPC IPEX-1](https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&tag=oneeyefpv-20) | \$0 - \$6 |
| Batería externa USB-C de 10,000 mAh | Alimenta un timer durante **50 a 60 horas** con carga completa (`37 Wh`), soporta bajo consumo e **incluye cable USB-C desmontable** (sin necesidad de BEC ni cables extra). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_mini_kit" >}}
| Pieza | Función | Fuente de ejemplo | Costo aprox. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-MINI-KIT | Mide el RSSI de VTX en 5.8 GHz y se comunica por ESP-NOW, Bluetooth LE, Wi-Fi de 2.4 GHz o USB-C (placa sin pines soldados; elige antena PCB o antena externa `-U` `IPEX-4` según [Selección de placa y antena](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-mini-kit.htm)<br/>[Amazon](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20) | \$7.99 - \$13.79 |
| Batería externa USB-C de 10,000 mAh | Alimenta un timer durante **50 a 60 horas** con carga completa (`37 Wh`), soporta bajo consumo e **incluye cable USB-C desmontable** (sin necesidad de BEC ni cables extra). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_pico" >}}
| Pieza | Función | Fuente de ejemplo | Costo aprox. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-Pico | Mide el RSSI de VTX en 5.8 GHz y se comunica por ESP-NOW, Bluetooth LE, Wi-Fi de 2.4 GHz o USB-C (placa sin pines soldados; elige antena PCB o antena externa `-U` `IPEX-4` según [Selección de placa y antena](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-pico.htm?sku=35532)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico&tag=oneeyefpv-20) | \$9.99 - \$14.99 |
| Batería externa USB-C de 10,000 mAh | Alimenta un timer durante **50 a 60 horas** con carga completa (`37 Wh`), soporta bajo consumo e **incluye cable USB-C desmontable** (sin necesidad de BEC ni cables extra). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_wifi6_kit" >}}
| Pieza | Función | Fuente de ejemplo | Costo aprox. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-WIFI6-KIT | Mide el RSSI de VTX en 5.8 GHz y se comunica por ESP-NOW, Bluetooth LE, Wi-Fi de 2.4 GHz o USB-C (placa sin pines soldados; elige antena PCB o antena externa `-U` `U.FL` según [Selección de placa y antena](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-wifi6-kit-n16r4.htm?sku=34455)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT&tag=oneeyefpv-20) | \$11.99 |
| Batería externa USB-C de 10,000 mAh | Alimenta un timer durante **50 a 60 horas** con carga completa (`37 Wh`), soporta bajo consumo e **incluye cable USB-C desmontable** conectado al puerto **`USB`** (sin necesidad de BEC ni cables extra). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}
  {{< /tab >}}
{{< /tabs >}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
| Pieza | Función | Fuente de ejemplo | Costo aprox. |
| :--- | :--- | :--- | ---: |
| ESP32-P4-NANO-WIFI6-DB-KIT-B | Lote con `ESP32-P4-NANO-WIFI6-DB`, módulo acoplable `802.3af` `PoE Module (C)`, separadores M2 y antena `IPEX-4` de `2.4 / 5 GHz`. Un solo cable PoE se conecta directo al puerto `RJ45`. | [Waveshare (`KIT-B`)](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm?sku=35556)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO-WIFI6-DB+PoE&tag=oneeyefpv-20) | \$25 - \$29 |
| Switch o inyector PoE 802.3af | Suministra energía cableada y Ethernet de `100 Mbps` desde la mesa de pilotos por un solo cable. | [Switch PoE](https://www.amazon.com/s?k=5+port+802.3af+poe+switch&tag=oneeyefpv-20)<br/>[Inyector PoE](https://www.amazon.com/s?k=802.3af+poe+injector&tag=oneeyefpv-20) | \$15 - \$28 |
| Cable Cat5e o Cat6 | Lleva energía y Ethernet entre la mesa de pilotos y el portal de salida / meta (hasta `100 m`). | [Cat6 exterior](https://www.amazon.com/s?k=outdoor+cat6+ethernet+cable&tag=oneeyefpv-20) | \$10 - \$25 |
{{< /board-only >}}

<p class="doc-table-note">Los enlaces de Amazon son enlaces de afiliado que ayudan a financiar el desarrollo de SlapRF.</p>

{{< board-only id="xiao_c5" >}}
> [!IMPORTANT]
> Alimenta siempre el timer con `5 V` regulados por USB-C (nunca conectes el voltaje directo de una LiPo a la placa). Un XIAO ESP32-C5 consume entre `90 y 120 mA` a `5 V`: una LiPo 3S de `650 mAh` alimenta un timer durante ~8 horas, y una batería externa USB-C de `10,000 mAh` (`37 Wh`) lo alimenta de **50 a 60 horas** (si tu batería externa se apaga sola por bajo consumo, activa su modo de carga lenta).
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
> [!IMPORTANT]
> Alimenta siempre el timer con `5 V` regulados (`>= 500 mA`) por USB-C (nunca conectes el voltaje directo de una LiPo a `5V` ni a `3V3`). Un Waveshare ESP32-C5-Zero consume unos `100 mA` de media con picos de transmisión en `2.4 GHz` a `+20 dBm` de hasta `350 mA`, por lo que una batería externa de `10,000 mAh` lo alimenta de **50 a 60 horas** por carga.
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
> [!IMPORTANT]
> Alimenta siempre el timer con `5 V` regulados (`>= 500 mA`) por USB-C (nunca conectes voltaje LiPo 3S-6S directo a `BAT`, `5V` ni `3V3`). Un Waveshare ESP32-C5-MINI-KIT consume unos `100 mA` de media a `5 V`, por lo que una batería externa de `10,000 mAh` lo alimenta de **50 a 60 horas** por carga.
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
> [!IMPORTANT]
> Alimenta siempre el timer con `5 V` regulados (`>= 500 mA`) por USB-C (nunca conectes voltaje LiPo 3S-6S directo a `BAT`, `VSYS` ni `3V3`). Un Waveshare ESP32-C5-Pico consume unos `100 mA` de media a `5 V`, por lo que una batería externa de `10,000 mAh` lo alimenta de **50 a 60 horas** por carga.
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
> [!IMPORTANT]
> Alimenta siempre el timer con `5 V` regulados (`>= 500 mA`) por USB-C conectado al puerto **`USB`** (nunca conectes voltaje directo de una LiPo a `5V` ni `3V3`). Un Waveshare ESP32-C5-WIFI6-KIT consume unos `100 mA` de media a `5 V`, por lo que una batería externa de `10,000 mAh` lo alimenta de **50 a 60 horas** por carga.
{{< /board-only >}}

### Costos de ejemplo por pista

| Configuración | Placas necesarias | Con LiPo de campo (repuesto) | Con batería externa incluida |
| :--- | :--- | ---: | ---: |
| 1 portal inalámbrico | 1 Hub Bluetooth o Wi-Fi (`H1`) | \$20 - \$36 | \$25 - \$34 |
| 1 portal PoE cableado | 1 `ESP32-P4-NANO-WIFI6-DB-KIT-B` | \$25 - \$29 | \$25 - \$29 |
| 3 portales inalámbricos | 1 Hub Bluetooth o Wi-Fi (`H1`) + 2 Spokes (`T1`, `T2`) | \$60 - \$108 | \$75 - \$102 |
| 3 portales con PoE cableado | 1 Hub PoE `ESP32-P4-NANO-WIFI6-DB-KIT-B` (`H1`) + 2 Spokes inalámbricos `ESP32-C5` (`T1`, `T2`) | \$65 - \$101 | \$75 - \$97 |

## Montaje del hardware

{{< board-only id="xiao_c5" >}}
El diagrama siguiente muestra cómo montar un timer de portal XIAO ESP32-C5 con un adaptador USB-C de `5 V` y una batería LiPo de repuesto. Coloca la placa y la antena U.FL dentro de una carcasa impresa en 3D (consulta [Carcasas recomendadas](#carcasas-recomendadas)) para protegerlas frente a golpes de hélice, polvo y césped húmedo.

```mermaid
flowchart LR
    subgraph Power["Alimentación en campo"]
        LiPo["<b>LiPo 3S-6S</b><br/>Batería de vuelo XT60"]
        BEC["<b>BEC USB-C de 5V</b><br/>Adaptador de voltaje"]
    end

    subgraph Timer["Timer de portal SlapRF"]
        XIAO["<b>XIAO ESP32-C5</b><br/>Nodo de portal 5.8 GHz"]
        Ant["<b>Antena 2.4 / 5 GHz</b><br/>Doble banda incluida"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"USB-C corto"| XIAO
    XIAO ---|"U.FL a presión"| Ant
```

{{% steps %}}

### Conectar la antena

Alinea el conector U.FL de la antena de doble banda (`2.4 / 5 GHz`) incluida plano sobre el receptáculo dorado del XIAO ESP32-C5 y presiona recto hacia abajo hasta que encaje con un clic.

{{< themed-image light="/images/xiao-c5-antenna.jpg" dark="/images/xiao-c5-antenna-dark.jpg" alt="Conector de antena U.FL del XIAO ESP32-C5" >}}

> [!WARNING]
> Conecta siempre la antena U.FL antes de alimentar la placa. Operar sin antena reduce tanto la sensibilidad de VTX en 5.8 GHz como el alcance inalámbrico en 2.4 GHz.

### Flashear el firmware

Conecta un XIAO ESP32-C5 a la vez por USB-C a tu teléfono (en la app SlapRF para Android) o computadora y flashea su rol desde la pantalla **Flasheador** o la página [Flashear firmware](../flashing/). Marca cada placa (`H1`, `T1`, `T2`, `T3`) con cinta o rotulador para identificarlas rápido en pista.

### Conectar la alimentación

Conecta una batería LiPo 3S-6S al BEC XT60 a USB-C de `5 V` y enchufa el cable USB-C corto (o conecta directamente una batería externa USB-C de `10,000 mAh` con su cable integrado). Apoya el timer plano en el suelo, centrado en la base del portal.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
El Waveshare ESP32-C5-Zero incorpora tanto una antena cerámica `2.4 / 5 GHz` integrada como un conector dorado `IPEX-1` (`U.FL`) que se selecciona por software al flashear. Usa la antena cerámica integrada para montajes interiores compactos (carcasa `Ceramic`), o conecta una antena externa `IPEX-1` FPC o `SMA` de `2.4 / 5.8 GHz` (carcasa `FPC-ANT` o `SMA-ANT`) para mayor alcance exterior (consulta [Selección de placa y antena](../board-and-antenna-selection/)).

```mermaid
flowchart LR
    subgraph Power["Alimentación en campo"]
        LiPo["<b>LiPo 3S-6S</b><br/>Batería de vuelo XT60"]
        BEC["<b>BEC USB-C de 5V</b><br/>Adaptador de 500 mA+"]
    end

    subgraph Timer["Timer de portal SlapRF"]
        ZERO["<b>ESP32-C5-Zero</b><br/>Nodo de portal 5.8 GHz"]
        Ant["<b>Cerámica o IPEX-1</b><br/>Elegida en Flasheador"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"USB-C corto"| ZERO
    ZERO ---|"Doble ruta de antena"| Ant
```

{{% steps %}}

### Elegir la ruta de antena

Deja vacío el conector `IPEX-1` y selecciona **Cerámica integrada** al flashear para usar la carcasa delgada `Ceramic`. Si vas a montar la carcasa `FPC-ANT` o `SMA-ANT`, presiona recto un conector `IPEX-1` (`U.FL`) de `2.4 / 5.8 GHz` sobre el receptáculo dorado hasta escuchar un clic y selecciona **U.FL / IPEX externa** al flashear.

{{< themed-image light="/images/c5-zero-antenna.jpg" dark="/images/c5-zero-antenna-dark.jpg" alt="Rutas de antena dual del Waveshare ESP32-C5-Zero" >}}

> [!IMPORTANT]
> Haz coincidir el ajuste del Flasheador con tu antena física. Elegir **U.FL / IPEX externa** desconecta la radio de la antena cerámica integrada, así que nunca selecciones **U.FL / IPEX externa** si el conector `IPEX-1` está vacío.

### Flashear el firmware

Conecta un Waveshare ESP32-C5-Zero a la vez por USB-C, abre **Flasheador** (o la página [Flashear firmware](../flashing/?board=waveshare_c5_zero)), selecciona **Waveshare ESP32-C5-Zero** en el Paso 3, elige **Cerámica integrada** o **U.FL / IPEX externa** y flashea su rol (`H1` o `T1`-`T6`).

### Conectar la alimentación

Conecta una batería LiPo 3S-6S a tu BEC XT60 a USB-C de `5 V` (`>= 500 mA`) y enchufa el cable USB-C corto al ESP32-C5-Zero (o conecta directamente una batería externa USB-C de `10,000 mAh`). El LED de estado RGB se ilumina en **verde fijo** en un Hub listo o en **cian fijo** en un Spoke sincronizado.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
Tanto el modelo estándar con antena PCB `ESP32-C5-MINI-KIT` (carcasa `PCB-ANT`) como el modelo `-U` con antena externa `ESP32-C5-MINI-KIT-U` (carcasa `FPC-ANT` o `SMA-ANT`) ejecutan el mismo firmware de SlapRF sin conmutador de antena por software. Consulta [Selección de placa y antena](../board-and-antenna-selection/) para elegir la variante ideal para tu pista.

```mermaid
flowchart LR
    subgraph Power["Alimentación en campo"]
        LiPo["<b>LiPo 3S-6S</b><br/>Batería de vuelo XT60"]
        BEC["<b>BEC USB-C de 5V</b><br/>Adaptador de 500 mA+"]
    end

    subgraph Timer["Timer de portal SlapRF"]
        MINI["<b>ESP32-C5-MINI-KIT</b><br/>Nodo de portal 5.8 GHz"]
        Ant["<b>PCB o IPEX-4 (-U)</b><br/>Antena 2.4 / 5 GHz"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"USB-C corto"| MINI
    MINI ---|"Integrada o IPEX-4"| Ant
```

{{% steps %}}

### Configurar la antena

Si tienes la placa estándar con antena PCB, no necesitas conectar ningún cable. En el modelo `-U` (`ESP32-C5-MINI-1U`), alinea la antena `IPEX-4` (`MHF4`) de doble banda (`2.4 / 5 GHz`) o el latiguillo `SMA` plano sobre el conector superior derecho del módulo y presiona recto hasta que haga clic (`IPEX-4` mide `1.5 mm`, más pequeño que `U.FL` / `IPEX-1`).

{{< themed-image light="/images/c5-mini-kit-antenna.jpg" dark="/images/c5-mini-kit-antenna-dark.jpg" alt="Conector de antena IPEX-4 del Waveshare ESP32-C5-MINI-KIT" >}}

### Flashear el firmware

Conecta un Waveshare ESP32-C5-MINI-KIT a la vez por USB-C, abre **Flasheador** (o la página [Flashear firmware](../flashing/?board=waveshare_c5_mini_kit)), deja **Placa C5** en **Detección automática** (o selecciona **Waveshare ESP32-C5-MINI-KIT**) y flashea su rol (`H1` o `T1`-`T6`).

### Conectar la alimentación

Conecta una batería LiPo 3S-6S a tu BEC XT60 a USB-C de `5 V` (`>= 500 mA`) y enchufa el cable USB-C corto al ESP32-C5-MINI-KIT (o conecta directamente una batería externa USB-C de `10,000 mAh`). El LED de estado `RGB` (a la izquierda sobre `RESET`) se ilumina en **verde fijo** en un Hub listo o en **cian fijo** en un Spoke sincronizado.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
Tanto el modelo estándar con antena PCB `ESP32-C5-Pico` (carcasa `PCB-ANT`) como el modelo `-U` con antena externa `ESP32-C5-Pico-U` (carcasa `FPC-ANT` o `SMA-ANT`) ejecutan el mismo firmware de SlapRF sin conmutador de antena por software. Consulta [Selección de placa y antena](../board-and-antenna-selection/) para elegir la variante ideal para tu pista.

```mermaid
flowchart LR
    subgraph Power["Alimentación en campo"]
        LiPo["<b>LiPo 3S-6S</b><br/>Batería de vuelo XT60"]
        BEC["<b>BEC USB-C de 5V</b><br/>Adaptador de 500 mA+"]
    end

    subgraph Timer["Timer de portal SlapRF"]
        PICO["<b>ESP32-C5-Pico</b><br/>Nodo de portal 5.8 GHz"]
        Ant["<b>PCB o IPEX-4 (-U)</b><br/>Antena 2.4 / 5 GHz"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"USB-C corto"| PICO
    PICO ---|"Integrada o IPEX-4"| Ant
```

{{% steps %}}

### Configurar la antena

Si tienes la placa estándar con antena PCB, no necesitas conectar ningún cable. En el modelo `-U` (`ESP32-C5-MINI-1U`), alinea la antena `IPEX-4` (`MHF4`) de doble banda (`2.4 / 5 GHz`) o el latiguillo `SMA` plano sobre el conector superior derecho del módulo y presiona recto hasta que haga clic (`IPEX-4` mide `1.5 mm`, más pequeño que `U.FL` / `IPEX-1`).

{{< themed-image light="/images/c5-pico-antenna.jpg" dark="/images/c5-pico-antenna-dark.jpg" alt="Conector de antena IPEX-4 del Waveshare ESP32-C5-Pico" >}}

### Flashear el firmware

Conecta un Waveshare ESP32-C5-Pico a la vez por USB-C, abre **Flasheador** (o la página [Flashear firmware](../flashing/?board=waveshare_c5_pico)), deja **Placa C5** en **Detección automática** (o selecciona **Waveshare ESP32-C5-Pico**) y flashea su rol (`H1` o `T1`-`T6`).

### Conectar la alimentación

Conecta una batería LiPo 3S-6S a tu BEC XT60 a USB-C de `5 V` (`>= 500 mA`) y enchufa el cable USB-C corto al ESP32-C5-Pico (o conecta directamente una batería externa USB-C de `10,000 mAh`). El LED de estado `RGB` centrado (sobre el puerto USB-C) se ilumina en **verde fijo** en un Hub listo o en **cian fijo** en un Spoke sincronizado.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
Tanto el modelo estándar con antena PCB `ESP32-C5-WIFI6-KIT` (carcasa `PCB-ANT`) como el modelo `-U` con antena externa `ESP32-C5-WIFI6-KIT-N32R8-U` (carcasa `FPC-ANT` o `SMA-ANT`) ejecutan el mismo firmware de SlapRF sin conmutador de antena por software. Consulta [Selección de placa y antena](../board-and-antenna-selection/) para elegir la variante ideal para tu pista.

```mermaid
flowchart LR
    subgraph Power["Alimentación en campo"]
        LiPo["<b>LiPo 3S-6S</b><br/>Batería de vuelo XT60"]
        BEC["<b>BEC USB-C de 5V</b><br/>Adaptador de 500 mA+"]
    end

    subgraph Timer["Timer de portal SlapRF"]
        KIT["<b>ESP32-C5-WIFI6-KIT</b><br/>Nodo de portal 5.8 GHz"]
        Ant["<b>PCB o U.FL (-U)</b><br/>Antena 2.4 / 5 GHz"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"USB-C corto (puerto USB)"| KIT
    KIT ---|"Integrada o U.FL"| Ant
```

{{% steps %}}

### Configurar la antena y verificar el puerto USB

Si tienes la placa estándar `WROOM-1` con antena PCB, no necesitas conectar ningún cable. En el modelo `-U` (`ESP32-C5-WROOM-1U`), alinea la antena `U.FL` de doble banda (`2.4 / 5 GHz`) o el latiguillo `SMA` plano sobre el conector dorado `ANT1` y presiona recto hasta que haga clic. Enchufa siempre los cables USB-C en el puerto marcado **`USB`** (junto a **`RST`**), nunca en `UART`.

{{< themed-image light="/images/c5-wifi6-kit-antenna.jpg" dark="/images/c5-wifi6-kit-antenna-dark.jpg" alt="Conector de antena U.FL del Waveshare ESP32-C5-WIFI6-KIT" >}}

### Flashear el firmware

Conecta un Waveshare ESP32-C5-WIFI6-KIT a la vez por su puerto **`USB`** (junto a **`RST`**), abre **Flasheador** (o la página [Flashear firmware](../flashing/?board=waveshare_c5_wifi6_kit)), confirma que **Waveshare ESP32-C5-WIFI6-KIT** esté seleccionado en el Paso 3 y flashea su rol (`H1` o `T1`-`T6`).

### Conectar la alimentación

Conecta una batería LiPo 3S-6S a tu BEC XT60 a USB-C de `5 V` (`>= 500 mA`) y enchufa el cable USB-C corto al puerto **`USB`** (junto a **`RST`**) del ESP32-C5-WIFI6-KIT (o conecta una batería externa USB-C de `10,000 mAh` al puerto **`USB`**). El LED RGB central (entre los dos puertos USB-C) se ilumina en **verde fijo** en un Hub listo o en **cian fijo** en un Spoke sincronizado.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Ve a [Ethernet PoE](../poe-ethernet/#montaje-y-puesta-en-marcha) para consultar los pasos de montaje de la antena, el módulo PoE, el flasheo del firmware y la conexión en red.
{{< /board-only >}}

## Carcasas recomendadas

{{< board-only id="xiao_c5" >}}
Ve a [Carcasas impresas en 3D](../3d-printed-cases/?board=xiao_c5) para ver y descargar las carcasas disponibles para esta placa.
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
Ve a [Carcasas impresas en 3D](../3d-printed-cases/?board=waveshare_c5_zero) para ver y descargar las carcasas disponibles para esta placa.
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
Ve a [Carcasas impresas en 3D](../3d-printed-cases/?board=waveshare_c5_mini_kit) para ver y descargar las carcasas disponibles para esta placa.
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
Ve a [Carcasas impresas en 3D](../3d-printed-cases/?board=waveshare_c5_pico) para ver y descargar las carcasas disponibles para esta placa.
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
Ve a [Carcasas impresas en 3D](../3d-printed-cases/?board=waveshare_c5_wifi6_kit) para ver y descargar las carcasas disponibles para esta placa.
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Ve a [Carcasas impresas en 3D](../3d-printed-cases/?board=waveshare_p4_nano_wifi6_db) para ver y descargar las carcasas disponibles para esta placa.
{{< /board-only >}}

## Ubicación en pista

Coloca cada timer en el suelo centrado en la base de su portal, con la antena orientada hacia arriba hacia la trayectoria de vuelo. Mantén los boxes de pilotos y las mesas con VTX encendidos a un mínimo de 5 a 10 metros de los portales activos para que los drones estacionados no mantengan elevado el RSSI del canal.

En pistas técnicas estrechas donde otro carril pasa justo al lado de un portal, colocar el timer dentro de un recipiente metálico poco profundo abierto por arriba o una bandeja forrada con aluminio atenúa la energía RF lateral para que solo los pases directos por encima registren un pico.
