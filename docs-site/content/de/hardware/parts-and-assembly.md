---
title: Bauteile & Aufbau
description: "Stückliste, Akku-Optionen, lötfreier Zusammenbau und 3D-gedruckte Snap-Gehäuse für DIY ESP32-C5 SlapRF FPV-Gate-Timer."
weight: 2
---

Jeder akkubetriebene SlapRF Gate-Timer wird aus serienmäßigen Bauteilen komplett ohne Löten oder Spezialplatinen zusammengesteckt und sitzt geschützt in einem kompakten 3D-gedruckten Gehäuse.

{{< board-selector >}}

## Platinenübersicht

{{< board-only id="xiao_c5" >}}
Nutze diese Übersicht, um den USB-C-Port, die gelbe Status-LED (`L`), die U.FL-Antennenbuchse, die `BOOT`-Taste (`B`) und die `RESET`-Taste (`R`) auf dem XIAO ESP32-C5 zu finden:

{{< themed-image light="/images/xiao-c5-board-guide.jpg" dark="/images/xiao-c5-board-guide-dark.jpg" alt="Platinenübersicht Seeed Studio XIAO ESP32-C5" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
Nutze diese Übersicht, um den USB-C-Port, die `BOOT`-Taste oben links (`B`), die `RESET`-Taste oben rechts (`R`), die RGB-Status-LED, die externe `IPEX-1`-Antennenbuchse (`U.FL`) und die rote integrierte Keramikantenne auf dem Waveshare ESP32-C5-Zero zu finden:

{{< themed-image light="/images/c5-zero-board-guide.jpg" dark="/images/c5-zero-board-guide-dark.jpg" alt="Platinenübersicht Waveshare ESP32-C5-Zero" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
Nutze diese Übersicht, um den USB-C-Port, die `RGB`-Status-LED (links über `RESET`), die `CHG`-Lade-LED (rechts über `BOOT`), die `BOOT`-Taste, die `RESET`-Taste und den Antennenbereich (`IPEX-4`-Buchse bei `-U`-Modellen bzw. integrierte PCB-Antenne am oberen Rand bei Standardmodellen) zu finden:

{{< themed-image light="/images/c5-mini-kit-board-guide.jpg" dark="/images/c5-mini-kit-board-guide-dark.jpg" alt="Platinenübersicht Waveshare ESP32-C5-MINI-KIT" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
Nutze diese Übersicht, um den USB-C-Port, die mittige `RGB`-Status-LED (über dem USB-C-Port), die `PWR`- und `CHG`-LEDs, die `RESET`-Taste links der Mitte, die `BOOT`-Taste rechts der Mitte und den Antennenbereich (`IPEX-4`-Buchse bei `-U`-Modellen bzw. integrierte PCB-Antenne am oberen Rand bei Standardmodellen) zu finden:

{{< themed-image light="/images/c5-pico-board-guide.jpg" dark="/images/c5-pico-board-guide-dark.jpg" alt="Platinenübersicht Waveshare ESP32-C5-Pico" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
Nutze diese Übersicht, um den nativen **`USB`**-Port (neben `RST`), die RGB-Status-LED (mittig zwischen beiden USB-C-Ports), die `BOOT`-Taste, die `RESET`-Taste (`RST`) und den Antennenbereich (`U.FL`-Buchse `ANT1` bei `WROOM-1U`-Modellen bzw. integrierte PCB-Antenne bei `WROOM-1`-Modellen) zu finden:

{{< themed-image light="/images/c5-wifi6-kit-board-guide.jpg" dark="/images/c5-wifi6-kit-board-guide-dark.jpg" alt="Platinenübersicht Waveshare ESP32-C5-WIFI6-KIT" >}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Nutze diese Übersicht, um den oberen **USB-C**-Port (`USB & Power`), die rote `5 V` Power-LED (beschriftet mit `USER`), die `BOOT`-Taste, die `RESET`-Taste, die gelben **`PoE`- + `5V/GND`-Stiftleisten**, die **`100 Mbps` RJ45-Ethernet-Buchse** und die **`IPEX-4`-Antennenbuchse (`MHF4`)** auf dem integrierten `ESP32-C5`-Modul zu finden:

{{< themed-image light="/images/p4-nano-wifi6-db-board-guide.jpg" dark="/images/p4-nano-wifi6-db-board-guide-dark.jpg" alt="Platinenübersicht Waveshare ESP32-P4-NANO-WIFI6-DB" >}}

`KIT-B` enthält das aufsteckbare **`PoE Module (C)`**, das direkt auf die gelben `PoE`- und `5V/GND`-Stiftleisten gesteckt wird:

{{< themed-image light="/images/p4-nano-poe-module-guide.jpg" dark="/images/p4-nano-poe-module-guide-dark.jpg" alt="Übersicht Waveshare KIT-B PoE Module (C)" >}}
{{< /board-only >}}

## Stückliste

{{< board-only id="xiao_c5 waveshare_c5_zero waveshare_c5_mini_kit waveshare_c5_pico waveshare_c5_wifi6_kit" >}}
Wähle **Mit Feld-LiPo**, wenn du ohnehin Flugakkus dabei hast, oder **Mit Powerbank** für einen kompakten USB-C-Akku, der einen Timer mit einer Ladung 50 bis 60 Stunden lang versorgt.

{{< tabs >}}
  {{< tab name="Mit Feld-LiPo" >}}
  {{< board-only id="xiao_c5" >}}
| Bauteil | Zweck | Bezugsquelle | Preis ca. |
| :--- | :--- | :--- | ---: |
| XIAO ESP32-C5 | Misst 5.8 GHz VTX-RSSI und funkt über ESP-NOW, Bluetooth LE, 2.4 GHz WLAN oder USB-C (inkl. aufsteckbarer U.FL-Antenne). | [Seeed Studio](https://www.seeedstudio.com/Seeed-Studio-XIAO-ESP32C5-p-6609.html)<br/>[Amazon](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20) | \$6.90 |
| 5 V USB-C BEC | Regelt 3S-6S LiPo-Spannung auf stabile `5 V` per USB-C herunter. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[XT60 USB-C BEC](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Kurzes USB-C-Kabel | Verbindet den `5 V`-BEC-Ausgang mit dem XIAO ESP32-C5. | [Kurzes USB-C](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| 3S-6S LiPo-Akku | Beliebiger XT60-Flugakku aus deiner Tasche (`650 mAh` 3S versorgt einen Timer ca. 8 Stunden). | Vorhandener Flugakku | \$0 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_zero" >}}
| Bauteil | Zweck | Bezugsquelle | Preis ca. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-Zero | Misst 5.8 GHz VTX-RSSI und funkt über ESP-NOW, Bluetooth LE, 2.4 GHz WLAN oder USB-C (ungelötete Version ohne Pins; mit Keramikantenne und `IPEX-1`-Buchse). | [Waveshare](https://www.waveshare.com/esp32-c5-zero.htm)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20) | \$6.99 |
| Optionale IPEX-1-Antenne | Optionale `2.4 / 5.8 GHz` `IPEX-1` (`U.FL`) FPC-Klebeantenne oder `SMA`-Pigtail für hohe Outdoor-Reichweite (nicht nötig für das `Ceramic`-Gehäuse; siehe [Board- & Antennenauswahl](../board-and-antenna-selection/)). | [IPEX-1 FPC-Antenne](https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&tag=oneeyefpv-20) | \$0 - \$6 |
| 5 V USB-C BEC | Geregelter `5 V` (`>= 500 mA`) XT60-auf-USB-C-Adapter für 3S-6S LiPo-Akkus. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[XT60 USB-C BEC](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Kurzes USB-C-Kabel | Verbindet den `5 V`-BEC-Ausgang mit dem ESP32-C5-Zero. | [Kurzes USB-C](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| 3S-6S LiPo-Akku | Beliebiger XT60-Flugakku aus deiner Tasche (`650 mAh` 3S versorgt einen Timer ca. 8 Stunden). | Vorhandener Flugakku | \$0 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_mini_kit" >}}
| Bauteil | Zweck | Bezugsquelle | Preis ca. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-MINI-KIT | Misst 5.8 GHz VTX-RSSI und funkt über ESP-NOW, Bluetooth LE, 2.4 GHz WLAN oder USB-C (ungelötetes Board ohne Pins; wähle PCB-Antenne oder `-U` mit externer `IPEX-4`-Antenne gemäß [Board- & Antennenauswahl](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-mini-kit.htm)<br/>[Amazon](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20) | \$7.99 - \$13.79 |
| 5 V USB-C BEC | Geregelter `5 V` (`>= 500 mA`) XT60-auf-USB-C-Adapter für 3S-6S LiPo-Akkus. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[XT60 USB-C BEC](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Kurzes USB-C-Kabel | Verbindet den `5 V`-BEC-Ausgang mit dem ESP32-C5-MINI-KIT. | [Kurzes USB-C](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| 3S-6S LiPo-Akku | Beliebiger XT60-Flugakku aus deiner Tasche (`650 mAh` 3S versorgt einen Timer ca. 8 Stunden). | Vorhandener Flugakku | \$0 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_pico" >}}
| Bauteil | Zweck | Bezugsquelle | Preis ca. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-Pico | Misst 5.8 GHz VTX-RSSI und funkt über ESP-NOW, Bluetooth LE, 2.4 GHz WLAN oder USB-C (ungelötetes Board ohne Pins; wähle PCB-Antenne oder `-U` mit externer `IPEX-4`-Antenne gemäß [Board- & Antennenauswahl](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-pico.htm?sku=35532)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico&tag=oneeyefpv-20) | \$9.99 - \$14.99 |
| 5 V USB-C BEC | Geregelter `5 V` (`>= 500 mA`) XT60-auf-USB-C-Adapter für 3S-6S LiPo-Akkus. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[XT60 USB-C BEC](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Kurzes USB-C-Kabel | Verbindet den `5 V`-BEC-Ausgang mit dem ESP32-C5-Pico. | [Kurzes USB-C](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| 3S-6S LiPo-Akku | Beliebiger XT60-Flugakku aus deiner Tasche (`650 mAh` 3S versorgt einen Timer ca. 8 Stunden). | Vorhandener Flugakku | \$0 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_wifi6_kit" >}}
| Bauteil | Zweck | Bezugsquelle | Preis ca. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-WIFI6-KIT | Misst 5.8 GHz VTX-RSSI und funkt über ESP-NOW, Bluetooth LE, 2.4 GHz WLAN oder USB-C (ungelötetes Board ohne Pins; wähle PCB-Antenne oder `-U` mit externer `U.FL`-Antenne gemäß [Board- & Antennenauswahl](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-wifi6-kit-n16r4.htm?sku=34455)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT&tag=oneeyefpv-20) | \$11.99 |
| 5 V USB-C BEC | Geregelter `5 V` (`>= 500 mA`) XT60-auf-USB-C-Adapter für 3S-6S LiPo-Akkus. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[XT60 USB-C BEC](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Kurzes USB-C-Kabel | Verbindet den `5 V`-BEC-Ausgang mit dem **`USB`**-Port (neben `RST`). | [Kurzes USB-C](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| 3S-6S LiPo-Akku | Beliebiger XT60-Flugakku aus deiner Tasche (`650 mAh` 3S versorgt einen Timer ca. 8 Stunden). | Vorhandener Flugakku | \$0 |
  {{< /board-only >}}
  {{< /tab >}}

  {{< tab name="Mit Powerbank" >}}
  {{< board-only id="xiao_c5" >}}
| Bauteil | Zweck | Bezugsquelle | Preis ca. |
| :--- | :--- | :--- | ---: |
| XIAO ESP32-C5 | Misst 5.8 GHz VTX-RSSI und funkt über ESP-NOW, Bluetooth LE, 2.4 GHz WLAN oder USB-C (inkl. aufsteckbarer U.FL-Antenne). | [Seeed Studio](https://www.seeedstudio.com/Seeed-Studio-XIAO-ESP32C5-p-6609.html)<br/>[Amazon](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20) | \$6.90 |
| 10,000 mAh USB-C-Powerbank | Versorgt einen Timer für **50 bis 60 Stunden** pro Ladung (`37 Wh`) ohne Niedrigstrom-Abschaltung und mit **abnehmbarem USB-C-Kabel** (kein BEC oder Extrakabel nötig). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_zero" >}}
| Bauteil | Zweck | Bezugsquelle | Preis ca. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-Zero | Misst 5.8 GHz VTX-RSSI und funkt über ESP-NOW, Bluetooth LE, 2.4 GHz WLAN oder USB-C (ungelötete Version ohne Pins; mit Keramikantenne und `IPEX-1`-Buchse). | [Waveshare](https://www.waveshare.com/esp32-c5-zero.htm)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20) | \$6.99 |
| Optionale IPEX-1-Antenne | Optionale `2.4 / 5.8 GHz` `IPEX-1` (`U.FL`) FPC-Klebeantenne oder `SMA`-Pigtail für hohe Outdoor-Reichweite (nicht nötig für das `Ceramic`-Gehäuse; siehe [Board- & Antennenauswahl](../board-and-antenna-selection/)). | [IPEX-1 FPC-Antenne](https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&tag=oneeyefpv-20) | \$0 - \$6 |
| 10,000 mAh USB-C-Powerbank | Versorgt einen Timer für **50 bis 60 Stunden** pro Ladung (`37 Wh`) ohne Niedrigstrom-Abschaltung und mit **abnehmbarem USB-C-Kabel** (kein BEC oder Extrakabel nötig). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_mini_kit" >}}
| Bauteil | Zweck | Bezugsquelle | Preis ca. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-MINI-KIT | Misst 5.8 GHz VTX-RSSI und funkt über ESP-NOW, Bluetooth LE, 2.4 GHz WLAN oder USB-C (ungelötetes Board ohne Pins; wähle PCB-Antenne oder `-U` mit externer `IPEX-4`-Antenne gemäß [Board- & Antennenauswahl](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-mini-kit.htm)<br/>[Amazon](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20) | \$7.99 - \$13.79 |
| 10,000 mAh USB-C-Powerbank | Versorgt einen Timer für **50 bis 60 Stunden** pro Ladung (`37 Wh`) ohne Niedrigstrom-Abschaltung und mit **abnehmbarem USB-C-Kabel** (kein BEC oder Extrakabel nötig). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_pico" >}}
| Bauteil | Zweck | Bezugsquelle | Preis ca. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-Pico | Misst 5.8 GHz VTX-RSSI und funkt über ESP-NOW, Bluetooth LE, 2.4 GHz WLAN oder USB-C (ungelötetes Board ohne Pins; wähle PCB-Antenne oder `-U` mit externer `IPEX-4`-Antenne gemäß [Board- & Antennenauswahl](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-pico.htm?sku=35532)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico&tag=oneeyefpv-20) | \$9.99 - \$14.99 |
| 10,000 mAh USB-C-Powerbank | Versorgt einen Timer für **50 bis 60 Stunden** pro Ladung (`37 Wh`) ohne Niedrigstrom-Abschaltung und mit **abnehmbarem USB-C-Kabel** (kein BEC oder Extrakabel nötig). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_wifi6_kit" >}}
| Bauteil | Zweck | Bezugsquelle | Preis ca. |
| :--- | :--- | :--- | ---: |
| ESP32-C5-WIFI6-KIT | Misst 5.8 GHz VTX-RSSI und funkt über ESP-NOW, Bluetooth LE, 2.4 GHz WLAN oder USB-C (ungelötetes Board ohne Pins; wähle PCB-Antenne oder `-U` mit externer `U.FL`-Antenne gemäß [Board- & Antennenauswahl](../board-and-antenna-selection/)). | [Waveshare](https://www.waveshare.com/esp32-c5-wifi6-kit-n16r4.htm?sku=34455)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT&tag=oneeyefpv-20) | \$11.99 |
| 10,000 mAh USB-C-Powerbank | Versorgt einen Timer für **50 bis 60 Stunden** pro Ladung (`37 Wh`) ohne Niedrigstrom-Abschaltung über das **abnehmbare USB-C-Kabel** am **`USB`**-Port (kein BEC oder Extrakabel nötig). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}
  {{< /tab >}}
{{< /tabs >}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
| Bauteil | Zweck | Bezugsquelle | Preis ca. |
| :--- | :--- | :--- | ---: |
| ESP32-P4-NANO-WIFI6-DB-KIT-B | Set aus `ESP32-P4-NANO-WIFI6-DB`, aufsteckbarem `802.3af` `PoE Module (C)`, M2-Abstandshaltern und `2.4 / 5 GHz` `IPEX-4`-Antenne. Ein einziges PoE-Kabel wird direkt in `RJ45` gesteckt. | [Waveshare (`KIT-B`)](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm?sku=35556)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO-WIFI6-DB+PoE&tag=oneeyefpv-20) | \$25 - \$29 |
| 802.3af PoE-Switch / -Injektor | Liefert Strom und `100 Mbps`-Ethernet von der Rennleitung über ein einziges Kabel. | [PoE-Switch](https://www.amazon.com/s?k=5+port+802.3af+poe+switch&tag=oneeyefpv-20)<br/>[PoE-Injektor](https://www.amazon.com/s?k=802.3af+poe+injector&tag=oneeyefpv-20) | \$15 - \$28 |
| Cat5e- oder Cat6-Kabel | Verbindet Rennleitung und Start-/Ziel-Gate mit Strom und Ethernet (bis zu `100 m`). | [Outdoor-Cat6](https://www.amazon.com/s?k=outdoor+cat6+ethernet+cable&tag=oneeyefpv-20) | \$10 - \$25 |
{{< /board-only >}}

<p class="doc-table-note">Amazon-Links sind Affiliate-Links, die die Weiterentwicklung der SlapRF-App unterstützen.</p>

{{< board-only id="xiao_c5" >}}
> [!IMPORTANT]
> Versorge den Timer ausschließlich mit geregelten `5 V` über USB-C (niemals ungeregelte LiPo-Spannung direkt an die Platine anlegen). Ein XIAO ESP32-C5 zieht etwa `90 bis 120 mA` bei `5 V`: ein `650 mAh` 3S-LiPo reicht für rund 8 Stunden, eine `10,000 mAh` (`37 Wh`) USB-C-Powerbank für **50 bis 60 Stunden** (aktiviere bei Powerbanks mit Auto-Abschaltung den Erhaltungslademodus).
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
> [!IMPORTANT]
> Versorge den Timer ausschließlich mit geregelten `5 V` (`>= 500 mA`) über USB-C (niemals direkte LiPo-Spannung an `5V` oder `3V3` anlegen). Ein Waveshare ESP32-C5-Zero zieht im Schnitt rund `100 mA` mit `+20 dBm` `2.4 GHz`-Sendespitzen bis `350 mA`, sodass eine `10,000 mAh` Powerbank für **50 bis 60 Stunden** pro Ladung reicht.
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
> [!IMPORTANT]
> Versorge den Timer ausschließlich mit geregelten `5 V` (`>= 500 mA`) über USB-C (niemals direkte 3S-6S LiPo-Spannung an `BAT`, `5V` oder `3V3` anlegen). Ein Waveshare ESP32-C5-MINI-KIT zieht im Schnitt rund `100 mA` bei `5 V`, sodass eine `10,000 mAh` Powerbank für **50 bis 60 Stunden** pro Ladung reicht.
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
> [!IMPORTANT]
> Versorge den Timer ausschließlich mit geregelten `5 V` (`>= 500 mA`) über USB-C (niemals direkte 3S-6S LiPo-Spannung an `BAT`, `VSYS` oder `3V3` anlegen). Ein Waveshare ESP32-C5-Pico zieht im Schnitt rund `100 mA` bei `5 V`, sodass eine `10,000 mAh` Powerbank für **50 bis 60 Stunden** pro Ladung reicht.
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
> [!IMPORTANT]
> Versorge den Timer ausschließlich mit geregelten `5 V` (`>= 500 mA`) über den **`USB`**-Port per USB-C (niemals direkte LiPo-Spannung an `5V` oder `3V3` anlegen). Ein Waveshare ESP32-C5-WIFI6-KIT zieht im Schnitt rund `100 mA` bei `5 V`, sodass eine `10,000 mAh` Powerbank für **50 bis 60 Stunden** pro Ladung reicht.
{{< /board-only >}}

### Beispielkosten nach Streckenaufbau

| Aufbau | Benötigte Boards | Mit Feld-LiPo (vorhandene Packs) | Inkl. Powerbank |
| :--- | :--- | ---: | ---: |
| 1-Gate kabellos | 1 Bluetooth- oder WLAN-Hub (`H1`) | \$20 - \$36 | \$25 - \$34 |
| 1-Gate PoE-Kabel | 1 `ESP32-P4-NANO-WIFI6-DB-KIT-B` | \$25 - \$29 | \$25 - \$29 |
| 3-Gates kabellos | 1 Bluetooth- oder WLAN-Hub (`H1`) + 2 Spokes (`T1`, `T2`) | \$60 - \$108 | \$75 - \$102 |
| 3-Gates PoE-Kabel | 1 `ESP32-P4-NANO-WIFI6-DB-KIT-B` PoE-Hub (`H1`) + 2 kabellose `ESP32-C5` Spokes (`T1`, `T2`) | \$65 - \$101 | \$75 - \$97 |

## Hardware-Zusammenbau

{{< board-only id="xiao_c5" >}}
Das folgende Schema zeigt den Aufbau eines XIAO ESP32-C5 Gate-Timers mit `5 V` USB-C-BEC und einem Flugakku. Setze Board und U.FL-Antenne in ein 3D-gedrucktes Gehäuse ein (siehe [Empfohlene Gehäuse](#empfohlene-gehäuse)), um sie vor Propellertreffern, Staub und feuchtem Gras zu schützen.

```mermaid
flowchart LR
    subgraph Power["Stromversorgung"]
        LiPo["<b>3S-6S LiPo-Akku</b><br/>XT60-Flugakku"]
        BEC["<b>5V USB-C BEC</b><br/>Spannungswandler"]
    end

    subgraph Timer["SlapRF Gate-Timer"]
        XIAO["<b>XIAO ESP32-C5</b><br/>5.8 GHz Gate-Knoten"]
        Ant["<b>2.4 / 5 GHz Antenne</b><br/>Mitgelieferte Dual-Band"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"Kurzes USB-C"| XIAO
    XIAO ---|"U.FL aufgesteckt"| Ant
```

{{% steps %}}

### Antenne aufstecken

Richte den Stecker der mitgelieferten Dual-Band-U.FL-Antenne (`2.4 / 5 GHz`) flach über der vergoldeten Buchse des XIAO ESP32-C5 aus und drücke ihn senkrecht nach unten, bis er hörbar einrastet.

{{< themed-image light="/images/xiao-c5-antenna.jpg" dark="/images/xiao-c5-antenna-dark.jpg" alt="U.FL-Antennenbuchse am XIAO ESP32-C5" >}}

> [!WARNING]
> Stecke die U.FL-Antenne immer vor dem Einschalten auf. Ein Betrieb ohne Antenne verschlechtert sowohl die 5.8-GHz-Empfindlichkeit als auch die 2.4-GHz-Funkreichweite.

### Firmware flashen

Schließe jeweils einen XIAO ESP32-C5 per USB-C an dein Smartphone (in der SlapRF Android-App) oder deinen Computer an und flashe die gewünschte Rolle über den integrierten **Flasher** oder die Seite [Firmware flashen](../flashing/). Beschrifte jedes Board (`H1`, `T1`, `T2`, `T3`) mit Klebeband oder Lackstift für schnellen Aufbau am Feld.

### Stromversorgung anschließen

Stecke einen 3S-6S LiPo-Akku an deinen `5 V` XT60-auf-USB-C-BEC und verbinde das kurze USB-C-Kabel (oder schließe eine `10,000 mAh` USB-C-Powerbank direkt über ihr Kabel an). Lege den Timer flach und mittig auf den Boden in die Gate-Öffnung.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
Der Waveshare ESP32-C5-Zero besitzt sowohl eine integrierte `2.4 / 5 GHz`-Keramikantenne als auch eine vergoldete `IPEX-1`-Buchse (`U.FL`), die beim Flashen per Software gewählt wird. Nutze die Keramikantenne für kompakte Hallen-Timer (`Ceramic`-Gehäuse) oder stecke eine externe `2.4 / 5.8 GHz` `IPEX-1`-FPC- bzw. `SMA`-Antenne (`FPC-ANT`- oder `SMA-ANT`-Gehäuse) für hohe Reichweite im Freien auf (siehe [Board- & Antennenauswahl](../board-and-antenna-selection/)).

```mermaid
flowchart LR
    subgraph Power["Stromversorgung"]
        LiPo["<b>3S-6S LiPo-Akku</b><br/>XT60-Flugakku"]
        BEC["<b>5V USB-C BEC</b><br/>500 mA+ Adapter"]
    end

    subgraph Timer["SlapRF Gate-Timer"]
        ZERO["<b>ESP32-C5-Zero</b><br/>5.8 GHz Gate-Knoten"]
        Ant["<b>Keramik oder IPEX-1</b><br/>Im Flasher gewählt"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"Kurzes USB-C"| ZERO
    ZERO ---|"Wählbarer Antennenpfad"| Ant
```

{{% steps %}}

### Antennenpfad wählen

Lass die `IPEX-1`-Buchse für das flache `Ceramic`-Gehäuse frei und wähle beim Flashen **Integrierte Keramik**. Für das `FPC-ANT`- oder `SMA-ANT`-Gehäuse drückst du einen `2.4 / 5.8 GHz` `IPEX-1`-Stecker (`U.FL`) senkrecht auf die vergoldete Buchse, bis er einrastet, und wählst beim Flashen **Externe U.FL / IPEX**.

{{< themed-image light="/images/c5-zero-antenna.jpg" dark="/images/c5-zero-antenna-dark.jpg" alt="Beide Antennenpfade am Waveshare ESP32-C5-Zero" >}}

> [!IMPORTANT]
> Die Einstellung im Flasher muss mit der verbauten Antenne übereinstimmen. **Externe U.FL / IPEX** schaltet das Funkmodul von der Keramikantenne weg; wähle diese Option niemals bei leerer `IPEX-1`-Buchse.

### Firmware flashen

Verbinde jeweils einen Waveshare ESP32-C5-Zero per USB-C, öffne den **Flasher** (oder die Seite [Firmware flashen](../flashing/?board=waveshare_c5_zero)), wähle in Schritt 3 **Waveshare ESP32-C5-Zero**, stelle **Integrierte Keramik** oder **Externe U.FL / IPEX** ein und flashe die Rolle (`H1` oder `T1`-`T6`).

### Stromversorgung anschließen

Stecke einen 3S-6S LiPo-Akku an deinen `5 V` (`>= 500 mA`) XT60-auf-USB-C-BEC und verbinde das kurze USB-C-Kabel mit dem ESP32-C5-Zero (oder schließe direkt eine `10,000 mAh` USB-C-Powerbank an). Die RGB-Status-LED leuchtet bei einem bereiten Hub **dauerhaft grün** und bei einem synchronisierten Spoke **dauerhaft cyan**.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
Sowohl das Standardmodell `ESP32-C5-MINI-KIT` mit PCB-Antenne (`PCB-ANT`-Gehäuse) als auch das `-U`-Modell `ESP32-C5-MINI-KIT-U` mit externer Antenne (`FPC-ANT`- oder `SMA-ANT`-Gehäuse) nutzen dieselbe SlapRF-Firmware ohne Software-Umschaltung. Siehe [Board- & Antennenauswahl](../board-and-antenna-selection/) für die passende Variante auf deiner Strecke.

```mermaid
flowchart LR
    subgraph Power["Stromversorgung"]
        LiPo["<b>3S-6S LiPo-Akku</b><br/>XT60-Flugakku"]
        BEC["<b>5V USB-C BEC</b><br/>500 mA+ Adapter"]
    end

    subgraph Timer["SlapRF Gate-Timer"]
        MINI["<b>ESP32-C5-MINI-KIT</b><br/>5.8 GHz Gate-Knoten"]
        Ant["<b>PCB oder IPEX-4 (-U)</b><br/>2.4 / 5 GHz Antenne"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"Kurzes USB-C"| MINI
    MINI ---|"Integriert oder IPEX-4"| Ant
```

{{% steps %}}

### Antenne vorbereiten

Beim Standardmodell mit PCB-Antenne ist kein Antennenkabel erforderlich. Beim `-U`-Modell (`ESP32-C5-MINI-1U`) richtest du die Dual-Band-`IPEX-4`-Antenne (`MHF4`, `2.4 / 5 GHz`) oder das `SMA`-Pigtail flach über der Buchse oben rechts auf dem Modul aus und drückst den Stecker senkrecht fest, bis er einrastet (`IPEX-4` misst `1.5 mm` und ist kleiner als `U.FL` / `IPEX-1`).

{{< themed-image light="/images/c5-mini-kit-antenna.jpg" dark="/images/c5-mini-kit-antenna-dark.jpg" alt="IPEX-4-Antennenbuchse am Waveshare ESP32-C5-MINI-KIT" >}}

### Firmware flashen

Verbinde jeweils ein Waveshare ESP32-C5-MINI-KIT per USB-C, öffne den **Flasher** (oder die Seite [Firmware flashen](../flashing/?board=waveshare_c5_mini_kit)), lass **C5 Board** auf **Automatisch erkennen** (oder wähle **Waveshare ESP32-C5-MINI-KIT**) und flashe die Rolle (`H1` oder `T1`-`T6`).

### Stromversorgung anschließen

Stecke einen 3S-6S LiPo-Akku an deinen `5 V` (`>= 500 mA`) XT60-auf-USB-C-BEC und verbinde das kurze USB-C-Kabel mit dem ESP32-C5-MINI-KIT (oder schließe direkt eine `10,000 mAh` USB-C-Powerbank an). Die `RGB`-Status-LED (links über `RESET`) leuchtet bei einem bereiten Hub **dauerhaft grün** und bei einem synchronisierten Spoke **dauerhaft cyan**.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
Sowohl das Standardmodell `ESP32-C5-Pico` mit PCB-Antenne (`PCB-ANT`-Gehäuse) als auch das `-U`-Modell `ESP32-C5-Pico-U` mit externer Antenne (`FPC-ANT`- oder `SMA-ANT`-Gehäuse) nutzen dieselbe SlapRF-Firmware ohne Software-Umschaltung. Siehe [Board- & Antennenauswahl](../board-and-antenna-selection/) für die passende Variante auf deiner Strecke.

```mermaid
flowchart LR
    subgraph Power["Stromversorgung"]
        LiPo["<b>3S-6S LiPo-Akku</b><br/>XT60-Flugakku"]
        BEC["<b>5V USB-C BEC</b><br/>500 mA+ Adapter"]
    end

    subgraph Timer["SlapRF Gate-Timer"]
        PICO["<b>ESP32-C5-Pico</b><br/>5.8 GHz Gate-Knoten"]
        Ant["<b>PCB oder IPEX-4 (-U)</b><br/>2.4 / 5 GHz Antenne"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"Kurzes USB-C"| PICO
    PICO ---|"Integriert oder IPEX-4"| Ant
```

{{% steps %}}

### Antenne vorbereiten

Beim Standardmodell mit PCB-Antenne ist kein Antennenkabel erforderlich. Beim `-U`-Modell (`ESP32-C5-MINI-1U`) richtest du die Dual-Band-`IPEX-4`-Antenne (`MHF4`, `2.4 / 5 GHz`) oder das `SMA`-Pigtail flach über der Buchse oben rechts auf dem Modul aus und drückst den Stecker senkrecht fest, bis er einrastet (`IPEX-4` misst `1.5 mm` und ist kleiner als `U.FL` / `IPEX-1`).

{{< themed-image light="/images/c5-pico-antenna.jpg" dark="/images/c5-pico-antenna-dark.jpg" alt="IPEX-4-Antennenbuchse am Waveshare ESP32-C5-Pico" >}}

### Firmware flashen

Verbinde jeweils einen Waveshare ESP32-C5-Pico per USB-C, öffne den **Flasher** (oder die Seite [Firmware flashen](../flashing/?board=waveshare_c5_pico)), lass **C5 Board** auf **Automatisch erkennen** (oder wähle **Waveshare ESP32-C5-Pico**) und flashe die Rolle (`H1` oder `T1`-`T6`).

### Stromversorgung anschließen

Stecke einen 3S-6S LiPo-Akku an deinen `5 V` (`>= 500 mA`) XT60-auf-USB-C-BEC und verbinde das kurze USB-C-Kabel mit dem ESP32-C5-Pico (oder schließe direkt eine `10,000 mAh` USB-C-Powerbank an). Die mittige `RGB`-Status-LED (über dem USB-C-Port) leuchtet bei einem bereiten Hub **dauerhaft grün** und bei einem synchronisierten Spoke **dauerhaft cyan**.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
Sowohl das Standardmodell `ESP32-C5-WIFI6-KIT` mit PCB-Antenne (`PCB-ANT`-Gehäuse) als auch das `-U`-Modell `ESP32-C5-WIFI6-KIT-N32R8-U` mit externer Antenne (`FPC-ANT`- oder `SMA-ANT`-Gehäuse) nutzen dieselbe SlapRF-Firmware ohne Software-Umschaltung. Siehe [Board- & Antennenauswahl](../board-and-antenna-selection/) für die passende Variante auf deiner Strecke.

```mermaid
flowchart LR
    subgraph Power["Stromversorgung"]
        LiPo["<b>3S-6S LiPo-Akku</b><br/>XT60-Flugakku"]
        BEC["<b>5V USB-C BEC</b><br/>500 mA+ Adapter"]
    end

    subgraph Timer["SlapRF Gate-Timer"]
        KIT["<b>ESP32-C5-WIFI6-KIT</b><br/>5.8 GHz Gate-Knoten"]
        Ant["<b>PCB oder U.FL (-U)</b><br/>2.4 / 5 GHz Antenne"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"Kurzes USB-C (USB-Port)"| KIT
    KIT ---|"Integriert oder U.FL"| Ant
```

{{% steps %}}

### Antenne aufstecken & USB-Port prüfen

Beim Standardmodell `WROOM-1` mit PCB-Antenne wird kein Antennenkabel benötigt. Beim `-U`-Modell (`ESP32-C5-WROOM-1U`) richtest du die Dual-Band-`U.FL`-Antenne (`2.4 / 5 GHz`) oder das `SMA`-Pigtail flach über der vergoldeten Buchse `ANT1` aus und drückst den Stecker senkrecht fest, bis er einrastet. Stecke USB-C-Kabel immer in den Port **`USB`** (neben **`RST`**), nicht in `UART`.

{{< themed-image light="/images/c5-wifi6-kit-antenna.jpg" dark="/images/c5-wifi6-kit-antenna-dark.jpg" alt="U.FL-Antennenbuchse am Waveshare ESP32-C5-WIFI6-KIT" >}}

### Firmware flashen

Verbinde jeweils ein Waveshare ESP32-C5-WIFI6-KIT über seinen **`USB`**-Port (neben **`RST`**), öffne den **Flasher** (oder die Seite [Firmware flashen](../flashing/?board=waveshare_c5_wifi6_kit)), prüfe in Schritt 3 die Auswahl **Waveshare ESP32-C5-WIFI6-KIT** und flashe die Rolle (`H1` oder `T1`-`T6`).

### Stromversorgung anschließen

Stecke einen 3S-6S LiPo-Akku an deinen `5 V` (`>= 500 mA`) XT60-auf-USB-C-BEC und verbinde das kurze USB-C-Kabel mit dem **`USB`**-Port (neben **`RST`**) des ESP32-C5-WIFI6-KIT (oder stecke dort direkt eine `10,000 mAh` USB-C-Powerbank ein). Die mittlere RGB-LED (zwischen beiden USB-C-Ports) leuchtet bei einem bereiten Hub **dauerhaft grün** und bei einem synchronisierten Spoke **dauerhaft cyan**.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Folge der Anleitung unter [PoE-Ethernet](../poe-ethernet/#einrichtung) für Antennenmontage, PoE-Modul, Firmware-Flashen und Netzwerkeinrichtung.
{{< /board-only >}}

## Empfohlene Gehäuse

{{< board-only id="xiao_c5" >}}
Öffne [3D-gedruckte Gehäuse](../3d-printed-cases/?board=xiao_c5), um die passenden Gehäuse für dieses Board anzusehen und herunterzuladen.
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
Öffne [3D-gedruckte Gehäuse](../3d-printed-cases/?board=waveshare_c5_zero), um die passenden Gehäuse für dieses Board anzusehen und herunterzuladen.
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
Öffne [3D-gedruckte Gehäuse](../3d-printed-cases/?board=waveshare_c5_mini_kit), um die passenden Gehäuse für dieses Board anzusehen und herunterzuladen.
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
Öffne [3D-gedruckte Gehäuse](../3d-printed-cases/?board=waveshare_c5_pico), um die passenden Gehäuse für dieses Board anzusehen und herunterzuladen.
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
Öffne [3D-gedruckte Gehäuse](../3d-printed-cases/?board=waveshare_c5_wifi6_kit), um die passenden Gehäuse für dieses Board anzusehen und herunterzuladen.
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Öffne [3D-gedruckte Gehäuse](../3d-printed-cases/?board=waveshare_p4_nano_wifi6_db), um die passenden Gehäuse für dieses Board anzusehen und herunterzuladen.
{{< /board-only >}}

## Platzierung auf der Strecke

Lege jeden Gate-Timer mittig am Boden unter das jeweilige Gate, sodass die Antenne nach oben zur Flugbahn zeigt. Halte das Pilotendepot und Tische mit eingeschalteten VTX mindestens 5 bis 10 Meter von aktiven Gates entfernt, damit abgestellte Quads das Kanal-RSSI nicht dauerhaft anheben.

Verläuft auf engen technischen Kursen eine Nachbarspur dicht neben einem Gate, schirmt eine flache, oben offene Metallschale oder eine mit Alufolie ausgekleidete Wanne seitliche HF-Energie ab, sodass nur direkte Überflüge einen Spitzenwert auslösen.
