---
title: PoE Ethernet
weight: 6
---

Power over Ethernet (PoE) sends both power and wired Ethernet to your Start / Finish gate over one network cable up to 100 meters. You do not need to charge or swap a gate battery.

SlapRF uses the **Waveshare ESP32-P4-NANO-WIFI6-DB** board for wired PoE setups. The board combines an Ethernet port and a 5.8 GHz ESP32-C5 radio on one PCB. It can also pair wirelessly with battery-powered Spoke timers on other gates to measure section splits.

{{< themed-image light="/images/slaprf-setup-poe.jpg" dark="/images/slaprf-setup-poe-dark.jpg" alt="SlapRF PoE Ethernet Setup" >}}

> [!IMPORTANT]
> Waveshare only includes the snap-on PoE module in the [**ESP32-P4-NANO-WIFI6-DB-KIT-B**](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm?sku=35556) bundle and does not sell the module on its own. Choose your setup below for either **KIT-B** or the base board with a **USB-C PoE splitter**.

{{< poe-selector >}}

## Bill of Materials

The board draws under `2 W`, so any standard `802.3af` PoE switch or PoE injector can power the gate all day.

{{< poe-only id="hat" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-P4-NANO-WIFI6-DB-KIT-B | Bundle with `ESP32-P4-NANO-WIFI6-DB`, snap-on `802.3af` `PoE Module (C)`, M2 standoffs, and `IPEX-4` dual-band antenna. One PoE cable plugs directly into `RJ45`. | [Waveshare (`KIT-B`)](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm?sku=35556)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO-WIFI6-DB+PoE&tag=oneeyefpv-20)<br/>[Board Wiki](https://www.waveshare.com/wiki/ESP32-P4-NANO-WIFI6-DB) | \$25 - \$29 |
| 802.3af PoE Switch / Injector | Supplies power and `100 Mbps` network connectivity from the pilot bench over one Ethernet cable. | [PoE Switch](https://www.amazon.com/s?k=5+port+802.3af+poe+switch&tag=oneeyefpv-20)<br/>[PoE Injector](https://www.amazon.com/s?k=802.3af+poe+injector&tag=oneeyefpv-20) | \$15 - \$28 |
| Cat5e or Cat6 Cable | Runs power and `100 Mbps` Ethernet between the pilot bench and the Start / Finish gate (up to `100 m`). | [Outdoor Cat6](https://www.amazon.com/s?k=outdoor+cat6+ethernet+cable&tag=oneeyefpv-20) | \$10 - \$25 |
{{< /poe-only >}}

{{< poe-only id="splitter" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-P4-NANO-WIFI6-DB (Base) | Base board (includes `IPEX-4` dual-band antenna; fits directly inside the slim [3D-printed `FPC-ANT` or `SMA-ANT` case](../3d-printed-cases/?board=waveshare_p4_nano_wifi6_db)). | [Waveshare (Base)](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO-WIFI6-DB&tag=oneeyefpv-20)<br/>[Board Wiki](https://www.waveshare.com/wiki/ESP32-P4-NANO-WIFI6-DB) | \$19.99 |
| 802.3af 5 V USB-C PoE Splitter | Splits incoming PoE cable into standard `RJ45` Ethernet (to `RJ45` jack) and regulated `5 V` USB-C power (to `USB & Power` port). | [USB-C PoE Splitter](https://www.amazon.com/s?k=802.3af+active+PoE+splitter+5V+USB-C&tag=oneeyefpv-20) | \$8 - \$12 |
| 802.3af PoE Switch / Injector | Supplies power and `100 Mbps` network connectivity from the pilot bench over one Ethernet cable. | [PoE Switch](https://www.amazon.com/s?k=5+port+802.3af+poe+switch&tag=oneeyefpv-20)<br/>[PoE Injector](https://www.amazon.com/s?k=802.3af+poe+injector&tag=oneeyefpv-20) | \$15 - \$28 |
| Cat5e or Cat6 Cable | Runs power and `100 Mbps` Ethernet between the pilot bench and the Start / Finish gate (up to `100 m`). | [Outdoor Cat6](https://www.amazon.com/s?k=outdoor+cat6+ethernet+cable&tag=oneeyefpv-20) | \$10 - \$25 |
{{< /poe-only >}}

<p class="doc-table-note">Amazon links are affiliate links that help support the SlapRF application development.</p>

## Setup

{{< poe-only id="hat" >}}
{{% steps %}}

### Attach Antenna and Snap-On PoE Module

Snap the included `2.4 / 5 GHz` `IPEX-4` (`MHF4`) sticker antenna onto the onboard `ESP32-C5-MINI-1U` socket. Press the `KIT-B` **`PoE Module (C)`** onto the yellow 4-pin `PoE` header and 2-pin `5V/GND` header, and secure it with the included M2 brass standoffs (see [Parts & Assembly](../parts-and-assembly/?board=waveshare_p4_nano_wifi6_db) for connector callouts).

{{< themed-image light="/images/p4-nano-wifi6-db-antenna.jpg" dark="/images/p4-nano-wifi6-db-antenna-dark.jpg" alt="Waveshare ESP32-P4-NANO-WIFI6-DB IPEX-4 Antenna Socket" >}}

### Flash Ethernet Hub Firmware

Plug the top **USB-C** port (`USB & Power`) on `ESP32-P4-NANO-WIFI6-DB` into your computer with a USB-C data cable. Click **Open Firmware Flasher** below (which pre-selects **Hub -> P4 + C5 Board -> Ethernet**), and click **Flash H1 to USB**:

{{< web-flasher role="poe_timer" >}}

After the `ESP32-P4` write finishes, keep the USB-C cable connected for about `10 to 15 seconds` while the board automatically updates its onboard `ESP32-C5` radio coprocessor.

### Connect PoE Cable at the Gate

Unplug the USB-C programming cable and plug the Cat5e or Cat6 cable from your `802.3af` PoE switch or PoE injector directly into the board's **RJ45** jack at the Start / Finish gate. Confirm the red `USER` power LED and RJ45 link LEDs light up, then open **Network** in the SlapRF app on the same network:

1. Set **Timing system** to **`SlapRF (Network)`**.
2. Click **Discover**, select the detected PoE Hub, and click **Connect**.
3. Confirm Hub `H1` appears as **Active** with live RSSI bars.

{{% /steps %}}
{{< /poe-only >}}

{{< poe-only id="splitter" >}}
{{% steps %}}

### Attach Antenna and Optional 3D-Printed Case

Snap the included `2.4 / 5 GHz` `IPEX-4` (`MHF4`) sticker antenna (or an `IPEX-4` `SMA` whip pigtail) onto the onboard `ESP32-C5-MINI-1U` socket, and optionally seat the base board inside the [3D-printed `FPC-ANT` or `SMA-ANT` snap case](../3d-printed-cases/?board=waveshare_p4_nano_wifi6_db).

{{< themed-image light="/images/p4-nano-wifi6-db-antenna.jpg" dark="/images/p4-nano-wifi6-db-antenna-dark.jpg" alt="Waveshare ESP32-P4-NANO-WIFI6-DB IPEX-4 Antenna Socket" >}}

### Flash Ethernet Hub Firmware

Plug the top **USB-C** port (`USB & Power`) on `ESP32-P4-NANO-WIFI6-DB` into your computer with a USB-C data cable. Click **Open Firmware Flasher** below (which pre-selects **Hub -> P4 + C5 Board -> Ethernet**), and click **Flash H1 to USB**:

{{< web-flasher role="poe_timer" >}}

After the `ESP32-P4` write finishes, keep the USB-C cable connected for about `10 to 15 seconds` while the board automatically updates its onboard `ESP32-C5` radio coprocessor.

### Connect PoE Splitter at the Gate

Unplug the USB-C programming cable. Plug the Cat5e or Cat6 cable from your `802.3af` PoE switch or PoE injector into the input jack of your `5 V` USB-C PoE splitter, then connect the splitter's **RJ45** plug to the board's **RJ45** jack and the splitter's **USB-C** plug to the board's **`USB & Power`** port. Confirm the red `USER` power LED and RJ45 link LEDs light up, then open **Network** in the SlapRF app on the same network:

1. Set **Timing system** to **`SlapRF (Network)`**.
2. Click **Discover**, select the detected PoE Hub, and click **Connect**.
3. Confirm Hub `H1` appears as **Active** with live RSSI bars.

{{% /steps %}}
{{< /poe-only >}}

## IP Addresses & Direct Ethernet (`169.254.x.x`)

The `ESP32-P4-NANO-WIFI6-DB` uses DHCP by default and falls back to RFC 3927 Link-Local Auto-IP (`169.254.x.x/16`) when no DHCP router is present on the Ethernet cable:

| Setup | Assigned IPv4 | How to Connect |
| :--- | :--- | :--- |
| **DHCP Router** | Router subnet (for example `192.168.1.x` or `10.0.0.x`) | Click **Discover** in **Network** (`UDP :5480`), or enter `<ip>:5480` manually. |
| **Direct Cable** | **`169.254.x.x`** (`255.255.0.0` link-local Auto-IP with no router or an unmanaged PoE switch) | Click **Discover** in **Network**. Your computer or USB-C Ethernet adapter self-assigns a matching `169.254.x.x` address after 5 to 15 seconds. |
| **Static IP** | Custom IPv4 (for example `192.168.10.50`) | Connect once via **Discover**, open the Ethernet management tab in SlapRF, switch **IPv4 mode** to **Static**, and click **Save & Apply**. |

> [!TIP]
> Connecting over **`SlapRF (Network)`** adds an Ethernet hardware tab (`#/poe`) to the navigation bar so you can inspect the active IPv4 address and `100 Mbps` link state, assign a persistent Static IPv4 address, restart the onboard `ESP32-C5` radio coprocessor, or reboot the PoE Hub remotely.
