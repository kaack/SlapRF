---
title: PoE Ethernet
weight: 6
---

In organized FPV racing, race directors run Power over Ethernet (PoE) to the Start / Finish gate so Hub `H1` has continuous wired power and a `100 Mbps` wired network link up to `100 m` (`328 ft`) from the pilot bench with no gate battery to swap.

The recommended PoE setup uses a single **Waveshare `ESP32-P4-NANO-WIFI6-DB`** board with its snap-on `802.3af` **`PoE Module (C)`**. It combines an `ESP32-P4` `100 Mbps` Ethernet controller and an onboard `ESP32-C5` `5.8 GHz` radio on one PCB, requiring no second board or USB jumper cable at the gate. Optional wireless Spoke timers (`T1` through `T6`) still pair with `H1` over `2.4 GHz` ESP-NOW for section splits, and when `0` wireless Spokes are active, `H1` expands `5.8 GHz` sensing to `90%` radio duty (`600-800 Hz` channel hop rate).

{{< themed-image light="/images/slaprf-setup-poe.jpg" dark="/images/slaprf-setup-poe-dark.jpg" alt="SlapRF Single-Board PoE Mode" >}}

## Recommended: Single-Board PoE Hub (`ESP32-P4-NANO-WIFI6-DB`)

### Bill of Materials

The `ESP32-P4-NANO-WIFI6-DB` draws under `2 W`, so any standard `802.3af` PoE switch or inline PoE injector powers the Start / Finish gate continuously all day.

| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-P4-NANO-WIFI6-DB | All-in-one Hub `H1` timer combining `100 Mbps` RJ45 Ethernet, PoE header, and onboard `ESP32-C5` `5.8 GHz` radio (includes `IPEX-4` dual-band antenna). | [Waveshare](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO-WIFI6-DB&tag=oneeyefpv-20)<br/>[Board Wiki](https://www.waveshare.com/wiki/ESP32-P4-NANO-WIFI6-DB) | \$19.99 |
| 802.3af PoE Module (C) | Snap-on `802.3af` (`5 V / 2.5 A`) module that plugs directly onto the yellow `PoE` and `5V/GND` headers on `ESP32-P4-NANO-WIFI6-DB` (or use an external `5 V` USB-C PoE splitter). | [Waveshare Kits](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm)<br/>[Amazon PoE Module](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO+PoE+Module&tag=oneeyefpv-20)<br/>[USB-C PoE Splitter](https://www.amazon.com/s?k=802.3af+active+PoE+splitter+5V+USB-C&tag=oneeyefpv-20) | \$8 - \$12 |
| 802.3af PoE Switch / Injector | Supplies power and network connectivity from the pilot bench over one Ethernet cable. | [PoE Switch](https://www.amazon.com/s?k=5+port+802.3af+poe+switch&tag=oneeyefpv-20)<br/>[PoE Injector](https://www.amazon.com/s?k=802.3af+poe+injector&tag=oneeyefpv-20) | \$15 - \$28 |
| Cat5e or Cat6 Cable | Runs power and `100 Mbps` Ethernet between the pilot bench and the Start / Finish gate (up to `100 m`). | [Outdoor Cat6](https://www.amazon.com/s?k=outdoor+cat6+ethernet+cable&tag=oneeyefpv-20) | \$10 - \$25 |

<p class="doc-table-note">Amazon links are affiliate links that help support the SlapRF application development.</p>

**Setup Steps**

{{% steps %}}

### Attach Antenna and PoE Module

Snap the included `2.4 / 5 GHz` `IPEX-4` (`MHF4`) sticker antenna onto the onboard `ESP32-C5-MINI-1U` socket, and press the **`PoE Module (C)`** onto the yellow 4-pin `PoE` header and 2-pin `5V/GND` header (see [Parts & Assembly](../parts-and-assembly/?board=waveshare_p4_nano_wifi6_db) for connector callouts).

### Flash Ethernet / PoE Hub Firmware

Plug the **USB-C** port on `ESP32-P4-NANO-WIFI6-DB` into your computer with a USB-C data cable. Click **Open Firmware Flasher** below, keep **Gate Timer -> Hub -> Ethernet / PoE** selected (auto-detected over USB), and click **Flash to USB**:

{{< web-flasher >}}

After the `ESP32-P4` write finishes, keep the USB-C cable connected for about `10 to 15 seconds` while the board automatically updates its onboard `ESP32-C5` radio coprocessor.

### Connect at the Gate and in SlapRF

Unplug the USB-C programming cable and plug your PoE Ethernet cable into the **RJ45** jack at the Start / Finish gate (the red `USER` power LED and RJ45 link LEDs light immediately). On a laptop, tablet, or phone connected to the same network, open **Network** in the SlapRF app:

1. Set **Timing system** to **`SlapRF (Network)`**.
2. Click **Discover**, select the detected PoE Hub, and click **Connect**.
3. Confirm Hub `H1` appears as **Active** with live RSSI bars.

{{% /steps %}}

## IP Addresses & Direct Ethernet (`169.254.x.x`)

Both the single-board `ESP32-P4-NANO-WIFI6-DB` PoE Hub and the 2-board PoE Ethernet Bridge use DHCP by default and fall back to RFC 3927 Link-Local Auto-IP (`169.254.x.x/16`) when no DHCP router is present on the cable:

| Setup | Assigned IPv4 | How to Connect |
| :--- | :--- | :--- |
| **DHCP Router** | Router subnet (for example `192.168.1.x` or `10.0.0.x`) | Click **Discover** in **Network** (`UDP :5480`), or enter `<ip>:5480` manually. |
| **Direct Cable** | **`169.254.x.x`** (`255.255.0.0` link-local Auto-IP with no router or an unmanaged PoE switch) | Click **Discover** in **Network**. Your computer or USB-C Ethernet adapter self-assigns a matching `169.254.x.x` address after 5 to 15 seconds. |
| **Static IP** | Custom IPv4 (for example `192.168.10.50`) | Connect once via **Discover**, open the **PoE Bridge** tab in SlapRF, switch **IPv4 mode** to **Static**, and click **Save & Apply**. |

> [!TIP]
> Connecting over **`SlapRF (Network)`** adds a **PoE Bridge** hardware management tab to the navigation bar so you can inspect the active IPv4 address and Ethernet link speed, assign a persistent Static IPv4 address, restart the `ESP32-C5` radio coprocessor (or attached USB timer), or reboot the PoE Hub remotely.

## Alternative: 2-Board PoE Ethernet Bridge

If you already own a standalone `ESP32-C5` timer (`XIAO ESP32-C5`, `ESP32-C5-Zero`, or `ESP32-C5-WIFI6-KIT`) and want to run it over PoE without replacing it, you can pair it with a Waveshare **`ESP32-P4-WIFI6-POE-ETH`** (`SKU 32832`) bridge board ([Waveshare](https://www.waveshare.com/esp32-p4-wifi6-poe-eth.htm?sku=32832) · [Amazon](https://www.amazon.com/ESP32-P4-WIFI6-POE-ETH-ESP32-P4-ESP32-C6-Supports-Integrated/dp/B0GFJQSN9B/?tag=oneeyefpv-20)) and a short USB-A to USB-C data cable.

{{< themed-image light="/images/slaprf-setup-poe-bridge.jpg" dark="/images/slaprf-setup-poe-bridge-dark.jpg" alt="SlapRF 2-Board PoE Ethernet Bridge Setup" >}}

1. Flash your standalone `ESP32-C5` board as a **Hub (`USB cable`)** on [Flashing Firmware](../flashing/).
2. Connect the USB-C port on `ESP32-P4-WIFI6-POE-ETH` to your computer and flash **PoE Bridge** firmware:

{{< web-flasher role="poe_bridge" label="Open PoE Bridge Flasher" >}}

3. Plug Hub `H1` into the **USB-A** port on `ESP32-P4-WIFI6-POE-ETH`, connect your `802.3af` PoE Ethernet cable to the **RJ45** jack, and connect via **`SlapRF (Network)` -> Discover**.
4. For field protection on the 2-board bridge, print the verified [ESP32-P4 PoE Bridge Case on MakerWorld (#3645555)](https://makerworld.com/en/models/3645555-waveshare-esp32-p4-wifi6-poe-eth-case).
