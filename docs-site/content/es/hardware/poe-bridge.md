---
title: PoE Ethernet Bridge
sidebar:
  exclude: true
excludeSearch: true
build:
  list: never
prev: false
next: false
---

Pairs a standalone `ESP32-C5` USB Hub (`H1`) with a Waveshare `ESP32-P4-WIFI6-POE-ETH` (`SKU 32832`) bridge at the Start / Finish gate up to `100 m` (`328 ft`) away over `802.3af` PoE Ethernet.

{{< themed-image light="/images/slaprf-setup-poe-bridge.jpg" dark="/images/slaprf-setup-poe-bridge-dark.jpg" alt="SlapRF PoE Ethernet Bridge Setup" >}}

## Bill of Materials

| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-P4-WIFI6-POE-ETH | Bridges Hub `H1` on USB-A to `100 Mbps` Ethernet with integrated onboard `802.3af` PoE power (`SKU 32832` Basic Kit). | [Waveshare](https://www.waveshare.com/esp32-p4-wifi6-poe-eth.htm?sku=32832)<br/>[Amazon](https://www.amazon.com/ESP32-P4-WIFI6-POE-ETH-ESP32-P4-ESP32-C6-Supports-Integrated/dp/B0GFJQSN9B/?tag=oneeyefpv-20) | \$25 - \$30 |
| ESP32-C5 Gate Timer | Hub `H1` timer at the Start / Finish gate flashed with the `USB cable` Hub image. | [Parts & Assembly](../parts-and-assembly/) | \$6.90 - \$11.99 |
| Short USB-A to USB-C | Data cable connecting the bridge USB-A port to Hub `H1`. | [USB-A to USB-C](https://www.amazon.com/s?k=short+usb-a+to+usb-c+data+cable&tag=oneeyefpv-20) | \$5 - \$8 |

## Setup

{{% steps %}}

### Flash the PoE Bridge

Plug the **USB-C** port on your Waveshare `ESP32-P4-WIFI6-POE-ETH` into your computer using a USB-C data cable and flash the bridge image below:

{{< web-flasher role="poe_bridge" label="Open PoE Bridge Flasher" >}}

### Connect at the Gate

Unplug the USB-C programming cable. Plug your `ESP32-C5` USB Hub (`H1`) into the **USB-A** port on `ESP32-P4-WIFI6-POE-ETH` and connect your `802.3af` PoE Ethernet cable to the **RJ45** port.

### Connect in SlapRF

Open **Network**, set **Timing system** to **`SlapRF (Network)`**, click **Discover**, and click **Connect**.

{{% /steps %}}

## Enclosure

| Enclosure | Design Highlights | Model Link |
| :--- | :--- | :--- |
| ESP32-P4 PoE Bridge Case | Custom-fit case for `ESP32-P4-WIFI6-POE-ETH` with cutouts for RJ45, USB-A, USB-C, and status LEDs. | [MakerWorld #3645555](https://makerworld.com/en/models/3645555-waveshare-esp32-p4-wifi6-poe-eth-case) |
