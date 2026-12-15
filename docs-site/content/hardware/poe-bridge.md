---
title: PoE Ethernet Bridge
weight: 6
---

In organized FPV racing, race directors typically run Power over Ethernet (PoE) to the Start / Finish gate so the primary timer has continuous wired power and a wired network link with no risk of dead gate batteries or `2.4 GHz` wireless interference. This is the recommended setup for official events such as MultiGP qualifiers and championships.

Because `ESP32-C5` timer boards do not include an onboard Ethernet port, SlapRF pairs Hub `H1` with a Waveshare `ESP32-P4-WIFI6-POE-ETH` bridge at the Start / Finish gate up to `100 m` (`328 ft`) away. One Ethernet cable delivers both power and timing data (`H1` plugs into the bridge's USB-A port with no battery needed at the gate), while optional Spoke timers (`T1` through `T6`) link wirelessly to `H1` as usual.

{{< themed-image light="/images/slaprf-setup-poe.jpg" dark="/images/slaprf-setup-poe-dark.jpg" alt="SlapRF PoE Mode" >}}

## Bill of Materials

The PoE Bridge and Hub `H1` draw under `2 W` combined, so any standard `802.3af` PoE switch or inline PoE injector powers the gate continuously all day.

| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-P4-WIFI6-POE-ETH | Bridges Hub `H1` on USB-A to `100 Mbps` Ethernet with integrated onboard `802.3af` PoE power (`SKU 32832` Basic Kit). | [Waveshare](https://www.waveshare.com/esp32-p4-wifi6-poe-eth.htm?sku=32832)<br/>[Amazon](https://www.amazon.com/ESP32-P4-WIFI6-POE-ETH-ESP32-P4-ESP32-C6-Supports-Integrated/dp/B0GFJQSN9B/?tag=oneeyefpv-20)<br/>[Board Docs](https://docs.waveshare.com/ESP32-P4-WIFI6-POE-ETH) | \$25 - \$30 |
| ESP32-C5 Gate Timer | Hub `H1` timer at the Start / Finish gate (`XIAO ESP32-C5`, `ESP32-C5-Zero`, or `ESP32-C5-WIFI6-KIT` flashed as a USB Hub). | [Parts & Assembly](../parts-and-assembly/) | \$6.90 - \$9.99 |
| Short USB-A to USB-C | Data cable connecting the bridge's USB-A port to Hub `H1` (`USB` port on `C5-WIFI6-KIT`). | [USB-A to USB-C](https://www.amazon.com/s?k=short+usb-a+to+usb-c+data+cable&tag=oneeyefpv-20) | \$5 - \$8 |
| 802.3af PoE Switch / Injector | Supplies power and network connectivity from the pilot bench over one Ethernet cable. | [PoE Switch](https://www.amazon.com/s?k=5+port+802.3af+poe+switch&tag=oneeyefpv-20)<br/>[PoE Injector](https://www.amazon.com/s?k=802.3af+poe+injector&tag=oneeyefpv-20) | \$15 - \$28 |
| Cat5e or Cat6 Cable | Runs power and `100 Mbps` Ethernet between the pilot bench and the Start / Finish gate (up to `100 m`). | [Outdoor Cat6](https://www.amazon.com/s?k=outdoor+cat6+ethernet+cable&tag=oneeyefpv-20) | \$10 - \$25 |

<p class="doc-table-note">Amazon links are affiliate links that help support the SlapRF application development.</p>

## Setup

{{% steps %}}

### Flash the PoE Bridge

Plug the **USB-C** port on your Waveshare `ESP32-P4-WIFI6-POE-ETH` into your computer using a USB-C data cable. Click **Open PoE Bridge Flasher** below, click **Flash PoE Bridge to USB**, and select the `USB Single Serial` port:

{{< web-flasher role="poe_bridge" label="Open PoE Bridge Flasher" >}}

If you have not flashed your `ESP32-C5` Hub (`H1`) yet, flash it with the **Hub (`USB cable`)** option on [Flashing Firmware](../flashing/).

### Connect at the Gate

Unplug the USB-C programming cable from your computer. Plug Hub `H1` into the **USB-A** port on the Waveshare board with a short USB-A to USB-C data cable, then plug your PoE Ethernet cable into the **RJ45** port. Both boards power on automatically from the Ethernet cable.

### Connect in SlapRF

Connect your laptop, tablet, or phone to the same network (wired Ethernet or Wi-Fi router connected to your PoE switch, or a direct cable from your laptop to a PoE injector) and open **Network** in the SlapRF desktop, Android, or iOS app:

1. Set **Timing system** to **`SlapRF (Network)`**.
2. Click **Discover**, select the detected PoE Bridge, and click **Connect**.
3. Confirm Hub `H1` appears as **Active** with live RSSI bars.

{{% /steps %}}

## IP Addresses & Direct Ethernet (`169.254.x.x`)

Both the Waveshare `ESP32-P4-WIFI6-POE-ETH` (USB-A bridge) and Waveshare `ESP32-S3-ETH` (UART bridge) use DHCP by default and fall back to RFC 3927 Link-Local Auto-IP (`169.254.x.x/16`) when no DHCP router is present on the Ethernet cable:

| Network Topology | Assigned Bridge IPv4 | How to Connect |
| :--- | :--- | :--- |
| **Router or Managed LAN (DHCP)** | Router subnet (for example `192.168.1.x` or `10.0.0.x`) | Click **Discover** in **Network** (`UDP :5480`), or enter `<ip>:5480` manually. |
| **Direct Cable or Unmanaged PoE Switch (No Router)** | **`169.254.x.x`** (`255.255.0.0` link-local Auto-IP) | Click **Discover** in **Network**. Your computer or USB-C Ethernet adapter self-assigns a matching `169.254.x.x` address after 5 to 15 seconds. |
| **Fixed Static IPv4** | Custom IPv4 (for example `192.168.10.50`) | Connect once via **Discover**, open the **PoE Bridge** tab, switch **IPv4 mode** to **Static**, and click **Save & Apply**. |

> [!TIP]
> Connecting to a bridge in **`SlapRF (Network)`** adds a **PoE Bridge** tab to the main navigation so you can inspect the active IPv4 address and Ethernet link speed, switch between Automatic (`DHCP` / `169.254.x.x`) and a persistent Static IPv4 address, change serial baud rate, restart the attached Hub timer, or reboot the bridge remotely.

## Recommended Case

Print a protective enclosure in PETG, ASA, or TPU to shield the `ESP32-P4-WIFI6-POE-ETH` board and its onboard PoE module from prop strikes, grass, and dirt at the base of the Start / Finish gate:

| Enclosure | Design Highlights | Model Link |
| :--- | :--- | :--- |
| ESP32-P4 PoE Bridge Case | Verified custom-fit case for the `ESP32-P4-WIFI6-POE-ETH` (with onboard PoE module), including cutouts for the RJ45 Ethernet jack, USB-A host port, USB-C port, and status LEDs. | [MakerWorld #3645555](https://makerworld.com/en/models/3645555-waveshare-esp32-p4-wifi6-poe-eth-case) |
