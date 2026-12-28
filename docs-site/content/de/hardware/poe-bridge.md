---
title: PoE-Ethernet-Bridge
sidebar:
  exclude: true
excludeSearch: true
build:
  list: never
prev: false
next: false
---

Verbindet einen eigenständigen `ESP32-C5` USB-Hub (`H1`) mit einer Waveshare `ESP32-P4-WIFI6-POE-ETH` (`SKU 32832`) PoE-Bridge am Start-/Ziel-Gate in bis zu `100 m` (`328 ft`) Entfernung über `802.3af` PoE-Ethernet.

{{< themed-image light="/images/slaprf-setup-poe-bridge.jpg" dark="/images/slaprf-setup-poe-bridge-dark.jpg" alt="SlapRF PoE-Ethernet-Bridge Aufbau" >}}

## Stückliste

| Bauteil | Zweck | Bezugsquelle | Preis ca. |
| :--- | :--- | :--- | ---: |
| ESP32-P4-WIFI6-POE-ETH | Verbindet Hub `H1` per USB-A mit `100 Mbps`-Ethernet samt integrierter `802.3af`-PoE-Stromversorgung (`SKU 32832` Basic Kit). | [Waveshare](https://www.waveshare.com/esp32-p4-wifi6-poe-eth.htm?sku=32832)<br/>[Amazon](https://www.amazon.com/ESP32-P4-WIFI6-POE-ETH-ESP32-P4-ESP32-C6-Supports-Integrated/dp/B0GFJQSN9B/?tag=oneeyefpv-20) | \$25 - \$30 |
| ESP32-C5 Gate-Timer | Hub-Timer `H1` am Start-/Ziel-Gate, geflasht mit der `USB cable` Hub-Firmware. | [Bauteile & Aufbau](../parts-and-assembly/) | \$6.90 - \$11.99 |
| Kurzes USB-A-auf-USB-C-Kabel | Datenkabel zwischen dem USB-A-Port der PoE-Bridge und Hub `H1`. | [USB-A auf USB-C](https://www.amazon.com/s?k=short+usb-a+to+usb-c+data+cable&tag=oneeyefpv-20) | \$5 - \$8 |

## Einrichtung

{{% steps %}}

### PoE-Bridge flashen

Verbinde den **USB-C**-Port deines Waveshare `ESP32-P4-WIFI6-POE-ETH` über ein USB-C-Datenkabel mit dem Computer und flashe unten die Bridge-Firmware:

{{< web-flasher role="poe_bridge" label="PoE-Bridge-Flasher öffnen" >}}

### Am Gate anschließen

Ziehe das USB-C-Programmierkabel ab. Stecke deinen `ESP32-C5` USB-Hub (`H1`) in den **USB-A**-Port des `ESP32-P4-WIFI6-POE-ETH` und schließe dein `802.3af`-PoE-Netzwerkkabel am **RJ45**-Port an.

### In SlapRF verbinden

Öffne **Netzwerk**, stelle **Zeitmesssystem** auf **`SlapRF (Network)`**, klicke auf **Suchen** und anschließend auf **Verbinden**.

{{% /steps %}}

## Gehäuse

| Gehäuse | Konstruktionsmerkmale | Modell-Link |
| :--- | :--- | :--- |
| ESP32-P4 PoE-Bridge-Gehäuse | Passgenaues Gehäuse für das `ESP32-P4-WIFI6-POE-ETH` mit Aussparungen für RJ45, USB-A, USB-C und Status-LEDs. | [MakerWorld #3645555](https://makerworld.com/en/models/3645555-waveshare-esp32-p4-wifi6-poe-eth-case) |
