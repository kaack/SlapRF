---
title: Parts & Assembly
description: "Bill of materials, battery options, zero-solder assembly steps, and 3D-printed snap cases for DIY ESP32-C5 SlapRF FPV gate timers."
weight: 2
---

Each battery-powered SlapRF Gate Timer snaps together from off-the-shelf parts with no soldering or custom PCBs required, and fits inside a compact 3D-printed case for field durability.

{{< board-selector >}}

## Board Layout

{{< board-only id="xiao_c5" >}}
Use this callout diagram to locate the USB-C port, yellow status LED (`L`), U.FL antenna connector, `BOOT` button (`B`), and `RESET` button (`R`) on the XIAO ESP32-C5:

{{< themed-image light="/images/xiao-c5-board-guide.jpg" dark="/images/xiao-c5-board-guide-dark.jpg" alt="Seeed Studio XIAO ESP32-C5 Board Layout" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
Use this callout diagram to locate the USB-C port, top-left `BOOT` button (`B`), top-right `RESET` button (`R`), RGB status LED, `IPEX-1` (`U.FL`) external antenna socket, and red onboard ceramic antenna on the Waveshare ESP32-C5-Zero:

{{< themed-image light="/images/c5-zero-board-guide.jpg" dark="/images/c5-zero-board-guide-dark.jpg" alt="Waveshare ESP32-C5-Zero Board Layout" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
Use this callout diagram to locate the USB-C port, `RGB` status LED (left side above `RESET`), `CHG` battery-charger LED (right side above `BOOT`), `BOOT` button, `RESET` button, and antenna area (`IPEX-4` socket on `-U` models, or built-in PCB trace antenna at the top edge on standard models):

{{< themed-image light="/images/c5-mini-kit-board-guide.jpg" dark="/images/c5-mini-kit-board-guide-dark.jpg" alt="Waveshare ESP32-C5-MINI-KIT Board Layout" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
Use this callout diagram to locate the USB-C port, centered `RGB` status LED (above the USB-C port), `PWR` and `CHG` power/charger LEDs, center-left `RESET` button, center-right `BOOT` button, and antenna area (`IPEX-4` socket on `-U` models, or built-in PCB trace antenna at the top edge on standard models):

{{< themed-image light="/images/c5-pico-board-guide.jpg" dark="/images/c5-pico-board-guide-dark.jpg" alt="Waveshare ESP32-C5-Pico Board Layout" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
Use this callout diagram to locate the native **`USB`** port (next to `RST`), the RGB status LED (centered between the two USB-C ports), the `BOOT` button, the `RESET` button (`RST`), and the antenna area (`U.FL` socket `ANT1` on `WROOM-1U` models, or built-in PCB trace antenna on `WROOM-1` models):

{{< themed-image light="/images/c5-wifi6-kit-board-guide.jpg" dark="/images/c5-wifi6-kit-board-guide-dark.jpg" alt="Waveshare ESP32-C5-WIFI6-KIT Board Layout" >}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Use this callout diagram to locate the top **USB-C** port (`USB & Power`), red `5 V` power LED (marked `USER`), `BOOT` button, `RESET` button, yellow **`PoE` + `5V/GND` headers** (for the PoE module bundled in `KIT-B`), **`100 Mbps` RJ45 Ethernet** jack, and **`IPEX-4` (`MHF4`) antenna socket** on the onboard `ESP32-C5` module:

{{< themed-image light="/images/p4-nano-wifi6-db-board-guide.jpg" dark="/images/p4-nano-wifi6-db-board-guide-dark.jpg" alt="Waveshare ESP32-P4-NANO-WIFI6-DB Board Layout" >}}

Here is the snap-on **`PoE Module (C)`** board, which only comes bundled in the [**`KIT-B`**](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm?sku=35556) variant and is not sold separately. If you do not buy the `KIT-B` variant, use an external `5 V` USB-C PoE splitter to supply power to the board when running Power over Ethernet:

{{< themed-image light="/images/p4-nano-poe-module-guide.jpg" dark="/images/p4-nano-poe-module-guide-dark.jpg" alt="Waveshare KIT-B PoE Module (C) Layout" >}}
{{< /board-only >}}

## Bill of Materials

{{< board-only id="xiao_c5 waveshare_c5_zero waveshare_c5_mini_kit waveshare_c5_pico waveshare_c5_wifi6_kit" >}}
Choose **Using Field LiPo** (if you already carry spare XT60 flight packs) or **Using Power Bank** (a self-contained `10,000 mAh` USB-C battery with an included cable that runs one timer for **50 to 60 hours** per charge):

{{< tabs >}}
  {{< tab name="Using Field LiPo" >}}
  {{< board-only id="xiao_c5" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| XIAO ESP32-C5 | Measures 5.8 GHz VTX RSSI and communicates over ESP-NOW, Bluetooth LE, 2.4 GHz Wi-Fi, or USB-C (includes snap-on U.FL antenna). | [Seeed Studio](https://www.seeedstudio.com/Seeed-Studio-XIAO-ESP32C5-p-6609.html)<br/>[Amazon](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20) | \$6.90 |
| 5 V USB-C BEC | Steps down 3S-6S LiPo voltage to regulated `5 V` USB-C power. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[XT60 USB-C BEC](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Short USB-C Cable | Short USB-C cable connecting the `5 V` BEC output to the XIAO ESP32-C5. | [Short USB-C](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| 3S-6S LiPo Pack | Any spare XT60 flight pack from your field bag (`650 mAh` 3S runs one timer for ~8 hours). | Spare flight pack | \$0 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_zero" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-C5-Zero | Measures 5.8 GHz VTX RSSI and communicates over ESP-NOW, Bluetooth LE, 2.4 GHz Wi-Fi, or USB-C (unsoldered pinless version; includes onboard ceramic antenna and `IPEX-1` socket). | [Waveshare](https://www.waveshare.com/esp32-c5-zero.htm)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20) | \$6.99 |
| Optional IPEX-1 Antenna | Optional `2.4 / 5.8 GHz` `IPEX-1` (`U.FL`) FPC sticker or `SMA` pigtail for extended outdoor range (not needed for the `Ceramic` case; see [Board & Antenna Selection](../board-and-antenna-selection/)). | [IPEX-1 FPC Antenna](https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&tag=oneeyefpv-20) | \$0 - \$6 |
| 5 V USB-C BEC | Regulated `5 V` (`>= 500 mA`) XT60-to-USB-C adapter for 3S-6S LiPo packs. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[XT60 USB-C BEC](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Short USB-C Cable | Short USB-C cable connecting the `5 V` BEC output to the ESP32-C5-Zero. | [Short USB-C](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| 3S-6S LiPo Pack | Any spare XT60 flight pack from your field bag (`650 mAh` 3S runs one timer for ~8 hours). | Spare flight pack | \$0 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_mini_kit" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-C5-MINI-KIT | Measures 5.8 GHz VTX RSSI and communicates over ESP-NOW, Bluetooth LE, 2.4 GHz Wi-Fi, or USB-C (unsoldered pinless board; choose PCB antenna or `-U` external `IPEX-4` antenna per [Board & Antenna Selection](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-mini-kit.htm)<br/>[Amazon](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20) | \$7.99 - \$13.79 |
| 5 V USB-C BEC | Regulated `5 V` (`>= 500 mA`) XT60-to-USB-C adapter for 3S-6S LiPo packs. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[XT60 USB-C BEC](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Short USB-C Cable | Short USB-C cable connecting the `5 V` BEC output to the ESP32-C5-MINI-KIT. | [Short USB-C](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| 3S-6S LiPo Pack | Any spare XT60 flight pack from your field bag (`650 mAh` 3S runs one timer for ~8 hours). | Spare flight pack | \$0 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_pico" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-C5-Pico | Measures 5.8 GHz VTX RSSI and communicates over ESP-NOW, Bluetooth LE, 2.4 GHz Wi-Fi, or USB-C (unsoldered pinless board; choose PCB antenna or `-U` external `IPEX-4` antenna per [Board & Antenna Selection](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-pico.htm?sku=35532)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico&tag=oneeyefpv-20) | \$9.99 - \$14.99 |
| 5 V USB-C BEC | Regulated `5 V` (`>= 500 mA`) XT60-to-USB-C adapter for 3S-6S LiPo packs. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[XT60 USB-C BEC](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Short USB-C Cable | Short USB-C cable connecting the `5 V` BEC output to the ESP32-C5-Pico. | [Short USB-C](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| 3S-6S LiPo Pack | Any spare XT60 flight pack from your field bag (`650 mAh` 3S runs one timer for ~8 hours). | Spare flight pack | \$0 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_wifi6_kit" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-C5-WIFI6-KIT | Measures 5.8 GHz VTX RSSI and communicates over ESP-NOW, Bluetooth LE, 2.4 GHz Wi-Fi, or USB-C (unsoldered pinless board; choose PCB antenna or `-U` external `U.FL` antenna per [Board & Antenna Selection](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-wifi6-kit-n16r4.htm?sku=34455)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT&tag=oneeyefpv-20) | \$11.99 |
| 5 V USB-C BEC | Regulated `5 V` (`>= 500 mA`) XT60-to-USB-C adapter for 3S-6S LiPo packs. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[XT60 USB-C BEC](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Short USB-C Cable | Short USB-C cable connecting the `5 V` BEC output to the **`USB`** port (next to `RST`). | [Short USB-C](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| 3S-6S LiPo Pack | Any spare XT60 flight pack from your field bag (`650 mAh` 3S runs one timer for ~8 hours). | Spare flight pack | \$0 |
  {{< /board-only >}}
  {{< /tab >}}

  {{< tab name="Using Power Bank" >}}
  {{< board-only id="xiao_c5" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| XIAO ESP32-C5 | Measures 5.8 GHz VTX RSSI and communicates over ESP-NOW, Bluetooth LE, 2.4 GHz Wi-Fi, or USB-C (includes snap-on U.FL antenna). | [Seeed Studio](https://www.seeedstudio.com/Seeed-Studio-XIAO-ESP32C5-p-6609.html)<br/>[Amazon](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20) | \$6.90 |
| 10,000 mAh USB-C Power Bank | Runs one timer for **50 to 60 hours** on a full charge (`37 Wh`) with low-current support and an **included detachable USB-C cable** (no BEC or extra cable needed). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_zero" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-C5-Zero | Measures 5.8 GHz VTX RSSI and communicates over ESP-NOW, Bluetooth LE, 2.4 GHz Wi-Fi, or USB-C (unsoldered pinless version; includes onboard ceramic antenna and `IPEX-1` socket). | [Waveshare](https://www.waveshare.com/esp32-c5-zero.htm)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20) | \$6.99 |
| Optional IPEX-1 Antenna | Optional `2.4 / 5.8 GHz` `IPEX-1` (`U.FL`) FPC sticker or `SMA` pigtail for extended outdoor range (not needed for the `Ceramic` case; see [Board & Antenna Selection](../board-and-antenna-selection/)). | [IPEX-1 FPC Antenna](https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&tag=oneeyefpv-20) | \$0 - \$6 |
| 10,000 mAh USB-C Power Bank | Runs one timer for **50 to 60 hours** on a full charge (`37 Wh`) with low-current support and an **included detachable USB-C cable** (no BEC or extra cable needed). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_mini_kit" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-C5-MINI-KIT | Measures 5.8 GHz VTX RSSI and communicates over ESP-NOW, Bluetooth LE, 2.4 GHz Wi-Fi, or USB-C (unsoldered pinless board; choose PCB antenna or `-U` external `IPEX-4` antenna per [Board & Antenna Selection](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-mini-kit.htm)<br/>[Amazon](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20) | \$7.99 - \$13.79 |
| 10,000 mAh USB-C Power Bank | Runs one timer for **50 to 60 hours** on a full charge (`37 Wh`) with low-current support and an **included detachable USB-C cable** (no BEC or extra cable needed). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_pico" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-C5-Pico | Measures 5.8 GHz VTX RSSI and communicates over ESP-NOW, Bluetooth LE, 2.4 GHz Wi-Fi, or USB-C (unsoldered pinless board; choose PCB antenna or `-U` external `IPEX-4` antenna per [Board & Antenna Selection](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-pico.htm?sku=35532)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico&tag=oneeyefpv-20) | \$9.99 - \$14.99 |
| 10,000 mAh USB-C Power Bank | Runs one timer for **50 to 60 hours** on a full charge (`37 Wh`) with low-current support and an **included detachable USB-C cable** (no BEC or extra cable needed). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_wifi6_kit" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-C5-WIFI6-KIT | Measures 5.8 GHz VTX RSSI and communicates over ESP-NOW, Bluetooth LE, 2.4 GHz Wi-Fi, or USB-C (unsoldered pinless board; choose PCB antenna or `-U` external `U.FL` antenna per [Board & Antenna Selection](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-wifi6-kit-n16r4.htm?sku=34455)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT&tag=oneeyefpv-20) | \$11.99 |
| 10,000 mAh USB-C Power Bank | Runs one timer for **50 to 60 hours** on a full charge (`37 Wh`) with low-current support and an **included detachable USB-C cable** plugged into the **`USB`** port (no BEC or extra cable needed). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}
  {{< /tab >}}
{{< /tabs >}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Choose **Using PoE Module (KIT-B)** (snap-on PoE HAT included in `KIT-B`), **Using PoE Splitter** (base board powered over Ethernet via a `5 V` USB-C PoE splitter), **Using Field LiPo**, or **Using Power Bank**:

{{< tabs >}}
  {{< tab name="Using PoE Module (KIT-B)" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-P4-NANO-WIFI6-DB-KIT-B | Bundle with `ESP32-P4-NANO-WIFI6-DB`, snap-on `802.3af` `PoE Module (C)`, M2 standoffs, and `2.4 / 5 GHz` `IPEX-4` antenna. One PoE cable plugs directly into `RJ45`. | [Waveshare (`KIT-B`)](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm?sku=35556)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO-WIFI6-DB+PoE&tag=oneeyefpv-20) | \$25 - \$29 |
| 802.3af PoE Switch / Injector | Supplies wired power and `100 Mbps` Ethernet from the pilot bench over one cable. | [PoE Switch](https://www.amazon.com/s?k=5+port+802.3af+poe+switch&tag=oneeyefpv-20)<br/>[PoE Injector](https://www.amazon.com/s?k=802.3af+poe+injector&tag=oneeyefpv-20) | \$15 - \$28 |
| Cat5e or Cat6 Cable | Runs power and Ethernet between the pilot bench and the Start / Finish gate (up to `100 m`). | [Outdoor Cat6](https://www.amazon.com/s?k=outdoor+cat6+ethernet+cable&tag=oneeyefpv-20) | \$10 - \$25 |
  {{< /tab >}}

  {{< tab name="Using PoE Splitter" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-P4-NANO-WIFI6-DB (Base) | Base gate timer board with `100 Mbps` RJ45 Ethernet and onboard `ESP32-C5` `5.8 GHz` radio (includes `2.4 / 5 GHz` `IPEX-4` antenna; fits inside the [3D-printed case](../3d-printed-cases/?board=waveshare_p4_nano_wifi6_db)). | [Waveshare (Base)](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO-WIFI6-DB&tag=oneeyefpv-20) | \$19.99 |
| 802.3af 5 V USB-C PoE Splitter | Splits incoming PoE cable into standard `RJ45` Ethernet (to `RJ45` jack) and regulated `5 V` USB-C power (to `USB & Power` port). | [USB-C PoE Splitter](https://www.amazon.com/s?k=802.3af+active+PoE+splitter+5V+USB-C&tag=oneeyefpv-20) | \$8 - \$12 |
| 802.3af PoE Switch / Injector | Supplies wired power and `100 Mbps` Ethernet from the pilot bench over one cable. | [PoE Switch](https://www.amazon.com/s?k=5+port+802.3af+poe+switch&tag=oneeyefpv-20)<br/>[PoE Injector](https://www.amazon.com/s?k=802.3af+poe+injector&tag=oneeyefpv-20) | \$15 - \$28 |
| Cat5e or Cat6 Cable | Runs power and Ethernet between the pilot bench and the Start / Finish gate (up to `100 m`). | [Outdoor Cat6](https://www.amazon.com/s?k=outdoor+cat6+ethernet+cable&tag=oneeyefpv-20) | \$10 - \$25 |
  {{< /tab >}}

  {{< tab name="Using Field LiPo" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-P4-NANO-WIFI6-DB (Base) | All-in-one gate timer with `100 Mbps` RJ45 Ethernet and onboard `ESP32-C5` `5.8 GHz` radio (includes `2.4 / 5 GHz` `IPEX-4` sticker antenna). | [Waveshare (Base)](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO-WIFI6-DB&tag=oneeyefpv-20) | \$19.99 |
| 5 V USB-C BEC | Regulated `5 V` (`>= 1 A`) XT60-to-USB-C adapter for wireless operation from a 3S-6S LiPo pack. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[XT60 USB-C BEC](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Short USB-C Cable | Short USB-C cable connecting the `5 V` BEC output to the top `USB & Power` port. | [Short USB-C](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| 3S-6S LiPo Pack | Any spare XT60 flight pack from your field bag. | Spare flight pack | \$0 |
  {{< /tab >}}

  {{< tab name="Using Power Bank" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-P4-NANO-WIFI6-DB (Base) | All-in-one gate timer with `100 Mbps` RJ45 Ethernet and onboard `ESP32-C5` `5.8 GHz` radio (includes `2.4 / 5 GHz` `IPEX-4` sticker antenna). | [Waveshare (Base)](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO-WIFI6-DB&tag=oneeyefpv-20) | \$19.99 |
| 10,000 mAh USB-C Power Bank | Powers the board wirelessly over USB-C for **30 to 40 hours** per charge (`37 Wh`) with an included detachable USB-C cable. | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /tab >}}
{{< /tabs >}}
{{< /board-only >}}

<p class="doc-table-note">Amazon links are affiliate links that help support the SlapRF application development.</p>

{{< board-only id="xiao_c5" >}}
> [!IMPORTANT]
> Always power the timer through regulated `5 V` USB-C (never connect raw LiPo voltage straight to the board). One XIAO ESP32-C5 draws roughly `90 to 120 mA` at `5 V`: a `650 mAh` 3S LiPo runs a gate timer for ~8 hours, and a `10,000 mAh` (`37 Wh`) USB-C power bank runs it for **50 to 60 hours** (if using a third-party power bank that auto-sleeps on low current, enable its trickle-charge mode).
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
> [!IMPORTANT]
> Always power the timer through regulated `5 V` (`>= 500 mA`) USB-C (never connect raw LiPo voltage straight to `5V` or `3V3`). One Waveshare ESP32-C5-Zero draws roughly `100 mA` average with `+20 dBm` `2.4 GHz` transmit peaks up to `350 mA`, so a `10,000 mAh` power bank runs it for **50 to 60 hours** per charge.
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
> [!IMPORTANT]
> Always power the timer through regulated `5 V` (`>= 500 mA`) USB-C (never connect raw 3S-6S LiPo voltage straight to `BAT`, `5V`, or `3V3`). One Waveshare ESP32-C5-MINI-KIT draws roughly `100 mA` average at `5 V`, so a `10,000 mAh` power bank runs it for **50 to 60 hours** per charge.
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
> [!IMPORTANT]
> Always power the timer through regulated `5 V` (`>= 500 mA`) USB-C (never connect raw 3S-6S LiPo voltage straight to `BAT`, `VSYS`, or `3V3`). One Waveshare ESP32-C5-Pico draws roughly `100 mA` average at `5 V`, so a `10,000 mAh` power bank runs it for **50 to 60 hours** per charge.
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
> [!IMPORTANT]
> Always power the timer through regulated `5 V` (`>= 500 mA`) USB-C plugged into the **`USB`** port (never connect raw LiPo voltage straight to `5V` or `3V3`). One Waveshare ESP32-C5-WIFI6-KIT draws roughly `100 mA` average at `5 V`, so a `10,000 mAh` power bank runs it for **50 to 60 hours** per charge.
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
> [!IMPORTANT]
> Waveshare only sells the snap-on PoE module inside **`ESP32-P4-NANO-WIFI6-DB-KIT-B`** (not separately). Power the board over `802.3af` PoE using either **`KIT-B`** or an external `5 V` USB-C PoE splitter (see [PoE Ethernet](../poe-ethernet/)), or power it directly from regulated `5 V` (`>= 1 A`) USB-C. Never connect raw 3S-6S LiPo voltage straight to the `5V` or `3V3` headers.
{{< /board-only >}}

### Example Track Costs

| Setup | Boards Needed | Field LiPo (Spare Packs) | Power Bank Included |
| :--- | :--- | ---: | ---: |
| 1-Gate Wireless | 1 Bluetooth or Wi-Fi Hub (`H1`) | \$20 - \$36 | \$25 - \$34 |
| 1-Gate Wired PoE | 1 `ESP32-P4-NANO-WIFI6-DB-KIT-B` (or base board + USB-C PoE splitter) | \$25 - \$32 | \$25 - \$32 |
| 3-Gate Wireless | 1 Bluetooth or Wi-Fi Hub (`H1`) + 2 Spokes (`T1`, `T2`) | \$60 - \$108 | \$75 - \$102 |
| 3-Gate Wired PoE | 1 `ESP32-P4-NANO` PoE Hub (`H1`) + 2 wireless `ESP32-C5` Spokes (`T1`, `T2`) | \$68 - \$104 | \$78 - \$100 |

> [!TIP]
> You can mix **Seeed Studio XIAO ESP32-C5**, **Waveshare ESP32-P4-NANO-WIFI6-DB**, **Waveshare ESP32-C5-Zero**, **Waveshare ESP32-C5-MINI-KIT**, **Waveshare ESP32-C5-Pico**, and **Waveshare ESP32-C5-WIFI6-KIT** timers on the same track when all boards run the same SlapRF firmware version.

## Hardware Assembly

{{< board-only id="xiao_c5" >}}
The setup below shows how to assemble a XIAO ESP32-C5 gate timer with a `5 V` USB-C adapter and a spare LiPo pack. Enclose the board and U.FL antenna in a 3D-printed case (see [Recommended Cases](#recommended-cases)) to protect them from prop strikes, dust, and wet grass.

```mermaid
flowchart LR
    subgraph Power["Field Power"]
        LiPo["<b>3S-6S LiPo Pack</b><br/>XT60 Flight Battery"]
        BEC["<b>5V USB-C BEC</b><br/>Voltage Adapter"]
    end

    subgraph Timer["SlapRF Gate Timer"]
        XIAO["<b>XIAO ESP32-C5</b><br/>5.8 GHz Gate Node"]
        Ant["<b>2.4 / 5 GHz Antenna</b><br/>Included Dual-Band"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"Short USB-C"| XIAO
    XIAO ---|"Snap-on U.FL"| Ant
```

{{% steps %}}

### Attach Antenna

Align the included dual-band (`2.4 / 5 GHz`) U.FL antenna plug flat over the gold receptacle on the XIAO ESP32-C5 and press straight down until it clicks into place.

{{< themed-image light="/images/xiao-c5-antenna.jpg" dark="/images/xiao-c5-antenna-dark.jpg" alt="XIAO ESP32-C5 U.FL Antenna Socket" >}}

> [!WARNING]
> Always snap on the U.FL antenna before applying power. Operating without the antenna reduces both 5.8 GHz VTX sensitivity and 2.4 GHz wireless range.

### Flash Firmware

Connect one XIAO ESP32-C5 at a time over USB-C to your phone (in the SlapRF Android app) or computer and flash its role using the in-app **Flasher** or the [Flashing Firmware](../flashing/) page. Mark each board (`H1`, `T1`, `T2`, `T3`) with tape or a paint pen for quick field setup.

### Connect Power

Plug a 3S-6S LiPo battery into your `5 V` XT60-to-USB-C BEC and connect the short USB-C cable (or plug in a `10,000 mAh` USB-C power bank using its built-in USB-C cable). Set the timer flat on the ground centered inside the gate opening.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
The Waveshare ESP32-C5-Zero includes both a built-in `2.4 / 5 GHz` ceramic antenna and a gold `IPEX-1` (`U.FL`) socket selected in software when flashing. Use the onboard ceramic antenna for compact indoor builds (`Ceramic` case), or attach an external `2.4 / 5.8 GHz` `IPEX-1` FPC or `SMA` antenna (`FPC-ANT` or `SMA-ANT` case) for longer outdoor range (see [Board & Antenna Selection](../board-and-antenna-selection/)).

```mermaid
flowchart LR
    subgraph Power["Field Power"]
        LiPo["<b>3S-6S LiPo Pack</b><br/>XT60 Flight Battery"]
        BEC["<b>5V USB-C BEC</b><br/>500 mA+ Adapter"]
    end

    subgraph Timer["SlapRF Gate Timer"]
        ZERO["<b>ESP32-C5-Zero</b><br/>5.8 GHz Gate Node"]
        Ant["<b>Ceramic or IPEX-1</b><br/>Selected in Flasher"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"Short USB-C"| ZERO
    ZERO ---|"Dual Antenna Path"| Ant
```

{{% steps %}}

### Choose Antenna Path

Leave the `IPEX-1` socket empty and select **Onboard ceramic** when flashing for the slim `Ceramic` case. If building the `FPC-ANT` or `SMA-ANT` case, press a `2.4 / 5.8 GHz` `IPEX-1` (`U.FL`) plug straight down onto the gold socket until it clicks and select **External U.FL / IPEX** when flashing.

{{< themed-image light="/images/c5-zero-antenna.jpg" dark="/images/c5-zero-antenna-dark.jpg" alt="Waveshare ESP32-C5-Zero Dual Antenna Paths" >}}

> [!IMPORTANT]
> Match your Flasher setting to your physical antenna. Selecting **External U.FL / IPEX** switches the radio away from its onboard ceramic antenna, so never select **External U.FL / IPEX** when the `IPEX-1` socket is empty.

### Flash Firmware

Connect one Waveshare ESP32-C5-Zero at a time over USB-C, open **Flasher** (or the [Flashing Firmware](../flashing/?board=waveshare_c5_zero) page), select **Waveshare ESP32-C5-Zero** in Step 3, choose **Onboard ceramic** or **External U.FL / IPEX**, and flash its role (`H1` or `T1`-`T6`).

### Connect Power

Plug a 3S-6S LiPo battery into your `5 V` (`>= 500 mA`) XT60-to-USB-C BEC and connect the short USB-C cable to the ESP32-C5-Zero (or plug in a `10,000 mAh` USB-C power bank directly). The RGB status LED lights **solid green** on a ready Hub or **solid cyan** on a synced Spoke.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
Both the standard PCB-antenna `ESP32-C5-MINI-KIT` (`PCB-ANT` case) and the `-U` external-antenna `ESP32-C5-MINI-KIT-U` (`FPC-ANT` or `SMA-ANT` case) run the same SlapRF firmware with no software antenna switch. See [Board & Antenna Selection](../board-and-antenna-selection/) to pick the best variant for your track.

```mermaid
flowchart LR
    subgraph Power["Field Power"]
        LiPo["<b>3S-6S LiPo Pack</b><br/>XT60 Flight Battery"]
        BEC["<b>5V USB-C BEC</b><br/>500 mA+ Adapter"]
    end

    subgraph Timer["SlapRF Gate Timer"]
        MINI["<b>ESP32-C5-MINI-KIT</b><br/>5.8 GHz Gate Node"]
        Ant["<b>PCB or IPEX-4 (-U)</b><br/>2.4 / 5 GHz Antenna"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"Short USB-C"| MINI
    MINI ---|"Built-in or IPEX-4"| Ant
```

{{% steps %}}

### Antenna Setup

If you have the standard PCB-antenna board, no cable attachment is needed. On the `-U` model (`ESP32-C5-MINI-1U`), align the dual-band (`2.4 / 5 GHz`) `IPEX-4` (`MHF4`) antenna or `SMA` pigtail flat over the top-right module socket and press straight down until it clicks (`IPEX-4` is `1.5 mm` wide, smaller than `U.FL` / `IPEX-1`).

{{< themed-image light="/images/c5-mini-kit-antenna.jpg" dark="/images/c5-mini-kit-antenna-dark.jpg" alt="Waveshare ESP32-C5-MINI-KIT IPEX-4 Antenna Socket" >}}

### Flash Firmware

Connect one Waveshare ESP32-C5-MINI-KIT at a time over USB-C, open **Flasher** (or the [Flashing Firmware](../flashing/?board=waveshare_c5_mini_kit) page), leave **C5 Board** on **Auto-detect** (or click **Detect** / select **Waveshare ESP32-C5-MINI-KIT**), and flash its role (`H1` or `T1`-`T6`).

### Connect Power

Plug a 3S-6S LiPo battery into your `5 V` (`>= 500 mA`) XT60-to-USB-C BEC and connect the short USB-C cable to the ESP32-C5-MINI-KIT (or plug in a `10,000 mAh` USB-C power bank directly). The `RGB` status LED (left side above `RESET`) lights **solid green** on a ready Hub or **solid cyan** on a synced Spoke.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
Both the standard PCB-antenna `ESP32-C5-Pico` (`PCB-ANT` case) and the `-U` external-antenna `ESP32-C5-Pico-U` (`FPC-ANT` or `SMA-ANT` case) run the same SlapRF firmware with no software antenna switch. See [Board & Antenna Selection](../board-and-antenna-selection/) to pick the best variant for your track.

```mermaid
flowchart LR
    subgraph Power["Field Power"]
        LiPo["<b>3S-6S LiPo Pack</b><br/>XT60 Flight Battery"]
        BEC["<b>5V USB-C BEC</b><br/>500 mA+ Adapter"]
    end

    subgraph Timer["SlapRF Gate Timer"]
        PICO["<b>ESP32-C5-Pico</b><br/>5.8 GHz Gate Node"]
        Ant["<b>PCB or IPEX-4 (-U)</b><br/>2.4 / 5 GHz Antenna"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"Short USB-C"| PICO
    PICO ---|"Built-in or IPEX-4"| Ant
```

{{% steps %}}

### Antenna Setup

If you have the standard PCB-antenna board, no cable attachment is needed. On the `-U` model (`ESP32-C5-MINI-1U`), align the dual-band (`2.4 / 5 GHz`) `IPEX-4` (`MHF4`) antenna or `SMA` pigtail flat over the top-right module socket and press straight down until it clicks (`IPEX-4` is `1.5 mm` wide, smaller than `U.FL` / `IPEX-1`).

{{< themed-image light="/images/c5-pico-antenna.jpg" dark="/images/c5-pico-antenna-dark.jpg" alt="Waveshare ESP32-C5-Pico IPEX-4 Antenna Socket" >}}

### Flash Firmware

Connect one Waveshare ESP32-C5-Pico at a time over USB-C, open **Flasher** (or the [Flashing Firmware](../flashing/?board=waveshare_c5_pico) page), leave **C5 Board** on **Auto-detect** (or click **Detect** / select **Waveshare ESP32-C5-Pico**), and flash its role (`H1` or `T1`-`T6`).

### Connect Power

Plug a 3S-6S LiPo battery into your `5 V` (`>= 500 mA`) XT60-to-USB-C BEC and connect the short USB-C cable to the ESP32-C5-Pico (or plug in a `10,000 mAh` USB-C power bank directly). The centered `RGB` status LED (above the USB-C port) lights **solid green** on a ready Hub or **solid cyan** on a synced Spoke.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
Both the standard PCB-antenna `ESP32-C5-WIFI6-KIT` (`PCB-ANT` case) and the `-U` external-antenna `ESP32-C5-WIFI6-KIT-N32R8-U` (`FPC-ANT` or `SMA-ANT` case) run the same SlapRF firmware with no software antenna switch. See [Board & Antenna Selection](../board-and-antenna-selection/) to pick the best variant for your track.

```mermaid
flowchart LR
    subgraph Power["Field Power"]
        LiPo["<b>3S-6S LiPo Pack</b><br/>XT60 Flight Battery"]
        BEC["<b>5V USB-C BEC</b><br/>500 mA+ Adapter"]
    end

    subgraph Timer["SlapRF Gate Timer"]
        KIT["<b>ESP32-C5-WIFI6-KIT</b><br/>5.8 GHz Gate Node"]
        Ant["<b>PCB or U.FL (-U)</b><br/>2.4 / 5 GHz Antenna"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"Short USB-C (USB Port)"| KIT
    KIT ---|"Built-in or U.FL"| Ant
```

{{% steps %}}

### Antenna Setup & Check USB Port

If you have the standard `WROOM-1` PCB-antenna board, no cable attachment is needed. On the `-U` model (`ESP32-C5-WROOM-1U`), align the dual-band (`2.4 / 5 GHz`) `U.FL` antenna or `SMA` pigtail flat over the gold `ANT1` socket and press straight down until it clicks. Always plug USB-C cables into the port labeled **`USB`** (next to **`RST`**), not `UART`.

{{< themed-image light="/images/c5-wifi6-kit-antenna.jpg" dark="/images/c5-wifi6-kit-antenna-dark.jpg" alt="Waveshare ESP32-C5-WIFI6-KIT U.FL Antenna Socket" >}}

### Flash Firmware

Connect one Waveshare ESP32-C5-WIFI6-KIT at a time via its **`USB`** port (next to **`RST`**), open **Flasher** (or the [Flashing Firmware](../flashing/?board=waveshare_c5_wifi6_kit) page), confirm **Waveshare ESP32-C5-WIFI6-KIT** is selected in Step 3, and flash its role (`H1` or `T1`-`T6`).

### Connect Power

Plug a 3S-6S LiPo battery into your `5 V` (`>= 500 mA`) XT60-to-USB-C BEC and connect the short USB-C cable to the **`USB`** port (next to **`RST`**) on the ESP32-C5-WIFI6-KIT (or plug a `10,000 mAh` USB-C power bank into the **`USB`** port). The middle RGB LED (between the two USB-C ports) lights **solid green** on a ready Hub or **solid cyan** on a synced Spoke.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
The Waveshare `ESP32-P4-NANO-WIFI6-DB` pairs an `ESP32-P4` `100 Mbps` Ethernet controller with an onboard `ESP32-C5-MINI-1U` `5.8 GHz` radio module. Run power and data over one `802.3af` PoE cable up to `100 m` from the bench using either **`ESP32-P4-NANO-WIFI6-DB-KIT-B`** (which bundles the snap-on PoE module) or the base board with an inline `5 V` USB-C PoE splitter (see [PoE Ethernet](../poe-ethernet/)), or power it over USB-C in USB, Wi-Fi, Bluetooth, or Spoke mode.

```mermaid
flowchart LR
    subgraph Power["Bench PoE or Field 5V"]
        PoE["<b>802.3af PoE Switch</b><br/>or 5V USB-C Power"]
    end

    subgraph Timer["SlapRF All-in-One Gate Timer"]
        P4N["<b>ESP32-P4-NANO-WIFI6-DB</b><br/>KIT-B PoE or USB-C Splitter"]
        Ant["<b>Included IPEX-4 Antenna</b><br/>2.4 / 5 GHz Dual-Band"]
    end

    PoE -->|"Cat6 PoE or USB-C"| P4N
    P4N ---|"Snap-on IPEX-4"| Ant
```

{{% steps %}}

### Attach Included IPEX-4 Antenna (and KIT-B PoE Module)

Align the included `2.4 / 5 GHz` `IPEX-4` (`MHF4`) sticker antenna (or an `IPEX-4` `SMA` whip pigtail) flat over the receptacle on the onboard `ESP32-C5-MINI-1U` shield and press straight down until it clicks. If you ordered **`KIT-B`**, press its bundled PoE module onto the yellow 4-pin `PoE` header and 2-pin `5V/GND` header.

{{< themed-image light="/images/p4-nano-wifi6-db-antenna.jpg" dark="/images/p4-nano-wifi6-db-antenna-dark.jpg" alt="Waveshare ESP32-P4-NANO-WIFI6-DB IPEX-4 Antenna Socket" >}}

### Flash Firmware

Connect the top **USB-C** port (`USB & Power`) to your computer, open **Flasher** (or the [Flashing Firmware](../flashing/?board=waveshare_p4_nano_wifi6_db) page), pick **Hub** or **Spoke**, select **P4 + C5 Board**, choose **Ethernet** (or **USB cable**, **Create Hotspot**, **Join Wi-Fi Network**, or **Bluetooth**), and flash. Keep USB-C plugged in for `10 to 15 seconds` after the write completes while the board updates its onboard `ESP32-C5` coprocessor.

### Connect PoE Ethernet or 5 V Power

Unplug the USB-C programming cable. On **`KIT-B`**, plug your `802.3af` PoE Ethernet cable straight into **RJ45**; on the base board with a `5 V` USB-C PoE splitter, connect the splitter's `RJ45` plug and `5 V` USB-C plug to the board (see [PoE Ethernet](../poe-ethernet/)). For wireless or USB operation, connect a `5 V` (`>= 1 A`) USB-C power bank, BEC, or host USB-C cable. The red `USER` power LED lights whenever `5 V` power is present.

{{% /steps %}}
{{< /board-only >}}

## Recommended Cases

{{< board-only id="xiao_c5" >}}
Go to [3D Printed Cases](../3d-printed-cases/?board=xiao_c5) to view and download the cases available for this board.
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
Go to [3D Printed Cases](../3d-printed-cases/?board=waveshare_c5_zero) to view and download the cases available for this board.
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
Go to [3D Printed Cases](../3d-printed-cases/?board=waveshare_c5_mini_kit) to view and download the cases available for this board.
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
Go to [3D Printed Cases](../3d-printed-cases/?board=waveshare_c5_pico) to view and download the cases available for this board.
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
Go to [3D Printed Cases](../3d-printed-cases/?board=waveshare_c5_wifi6_kit) to view and download the cases available for this board.
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Go to [3D Printed Cases](../3d-printed-cases/?board=waveshare_p4_nano_wifi6_db) to view and download the `FPC-ANT` and `SMA-ANT` cases for the base `ESP32-P4-NANO-WIFI6-DB` board.
{{< /board-only >}}

## Track Placement

Center each gate timer on the ground at the base of its gate with the antenna facing upward toward the flight path. Keep pilot pits and powered VTX benches at least 5 to 10 meters away from active gates so parked quads do not hold channel RSSI elevated.

On tight technical tracks where an adjacent lane passes right beside a gate, placing the timer inside a shallow open-top metal cup or foil-lined tray shields side-lobe RF energy so only direct overhead passes register a peak.
