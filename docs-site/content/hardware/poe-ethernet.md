---
title: PoE Ethernet
weight: 6
---

In organized FPV racing, race directors run Power over Ethernet (PoE) to the Start / Finish gate so Hub `H1` has continuous wired power and a `100 Mbps` wired network link up to `100 m` (`328 ft`) from the pilot bench with no gate battery to swap.

SlapRF runs wired PoE on a single **Waveshare `ESP32-P4-NANO-WIFI6-DB`** board, which combines a `100 Mbps` Ethernet controller and an onboard `ESP32-C5` `5.8 GHz` radio on one PCB. Optional wireless Spoke timers (`T1` through `T6`) pair with `H1` over `2.4 GHz` ESP-NOW for section splits, and when `0` wireless Spokes are active, `H1` expands `5.8 GHz` sensing to `90%` radio duty (`600-800 Hz` channel hop rate).

{{< themed-image light="/images/slaprf-setup-poe.jpg" dark="/images/slaprf-setup-poe-dark.jpg" alt="SlapRF PoE Ethernet Setup" >}}

## Bill of Materials

The `ESP32-P4-NANO-WIFI6-DB` draws under `2 W`, so any standard `802.3af` PoE switch or inline PoE injector powers the Start / Finish gate all day.

> [!IMPORTANT]
> Waveshare does **not** sell the snap-on PoE module by itself; it is only sold bundled inside **`ESP32-P4-NANO-WIFI6-DB-KIT-B`**. To power the gate over PoE, either buy **`KIT-B`** (includes the snap-on PoE module) or pair the base **`ESP32-P4-NANO-WIFI6-DB`** board with an external **`802.3af` `5 V` USB-C PoE splitter** (which plugs into `RJ45` for data and `USB-C` for power, and fits directly inside the slim [3D-printed case](../3d-printed-cases/?board=waveshare_p4_nano_wifi6_db)).

| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| **Option A:** `ESP32-P4-NANO-WIFI6-DB-KIT-B` | Bundle with `ESP32-P4-NANO-WIFI6-DB`, snap-on `802.3af` PoE module, and `IPEX-4` dual-band antenna. One PoE cable plugs directly into `RJ45`. | [Waveshare (`KIT-B`)](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm?sku=35556)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO-WIFI6-DB+PoE&tag=oneeyefpv-20)<br/>[Board Wiki](https://www.waveshare.com/wiki/ESP32-P4-NANO-WIFI6-DB) | \$25 - \$29 |
| **Option B:** Base `ESP32-P4-NANO-WIFI6-DB` + `5 V` USB-C PoE Splitter | Base board (\$19.99, includes `IPEX-4` antenna) plus an inline `802.3af` splitter (\$8 - \$12) that feeds `RJ45` Ethernet and `5 V` USB-C power into the board. | [Waveshare (Base)](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm)<br/>[Amazon (Base)](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO-WIFI6-DB&tag=oneeyefpv-20)<br/>[USB-C PoE Splitter](https://www.amazon.com/s?k=802.3af+active+PoE+splitter+5V+USB-C&tag=oneeyefpv-20) | \$28 - \$32 |
| 802.3af PoE Switch / Injector | Supplies power and network connectivity from the pilot bench over one Ethernet cable. | [PoE Switch](https://www.amazon.com/s?k=5+port+802.3af+poe+switch&tag=oneeyefpv-20)<br/>[PoE Injector](https://www.amazon.com/s?k=802.3af+poe+injector&tag=oneeyefpv-20) | \$15 - \$28 |
| Cat5e or Cat6 Cable | Runs power and `100 Mbps` Ethernet between the pilot bench and the Start / Finish gate (up to `100 m`). | [Outdoor Cat6](https://www.amazon.com/s?k=outdoor+cat6+ethernet+cable&tag=oneeyefpv-20) | \$10 - \$25 |

<p class="doc-table-note">Amazon links are affiliate links that help support the SlapRF application development.</p>

## Setup

{{% steps %}}

### Attach Antenna (and KIT-B PoE Module)

Snap the included `2.4 / 5 GHz` `IPEX-4` (`MHF4`) sticker antenna onto the onboard `ESP32-C5-MINI-1U` socket. If you bought **`KIT-B`**, press its bundled PoE module onto the yellow 4-pin `PoE` header and 2-pin `5V/GND` header (see [Parts & Assembly](../parts-and-assembly/?board=waveshare_p4_nano_wifi6_db) for connector callouts).

### Flash Ethernet Hub Firmware

Plug the top **USB-C** port (`USB & Power`) on `ESP32-P4-NANO-WIFI6-DB` into your computer with a USB-C data cable. Click **Open Firmware Flasher** below (which pre-selects **Hub -> P4 + C5 Board -> Ethernet**), and click **Flash H1 to USB**:

{{< web-flasher role="poe_timer" >}}

After the `ESP32-P4` write finishes, keep the USB-C cable connected for about `10 to 15 seconds` while the board automatically updates its onboard `ESP32-C5` radio coprocessor.

### Connect at the Gate and in SlapRF

Unplug the USB-C programming cable. On **`KIT-B`**, plug the PoE Ethernet cable directly into the board's **RJ45** jack; on the **base board with a PoE splitter**, plug the PoE cable into the splitter and connect the splitter's `RJ45` plug and `5 V` USB-C plug to the board. Confirm the red `USER` power LED and RJ45 link LEDs light up, then open **Network** in the SlapRF app on the same network:

1. Set **Timing system** to **`SlapRF (Network)`**.
2. Click **Discover**, select the detected PoE Hub, and click **Connect**.
3. Confirm Hub `H1` appears as **Active** with live RSSI bars.

{{% /steps %}}

## IP Addresses & Direct Ethernet (`169.254.x.x`)

The `ESP32-P4-NANO-WIFI6-DB` uses DHCP by default and falls back to RFC 3927 Link-Local Auto-IP (`169.254.x.x/16`) when no DHCP router is present on the Ethernet cable:

| Setup | Assigned IPv4 | How to Connect |
| :--- | :--- | :--- |
| **DHCP Router** | Router subnet (for example `192.168.1.x` or `10.0.0.x`) | Click **Discover** in **Network** (`UDP :5480`), or enter `<ip>:5480` manually. |
| **Direct Cable** | **`169.254.x.x`** (`255.255.0.0` link-local Auto-IP with no router or an unmanaged PoE switch) | Click **Discover** in **Network**. Your computer or USB-C Ethernet adapter self-assigns a matching `169.254.x.x` address after 5 to 15 seconds. |
| **Static IP** | Custom IPv4 (for example `192.168.10.50`) | Connect once via **Discover**, open the Ethernet management tab in SlapRF, switch **IPv4 mode** to **Static**, and click **Save & Apply**. |

> [!TIP]
> Connecting over **`SlapRF (Network)`** adds an Ethernet hardware tab (`#/poe`) to the navigation bar so you can inspect the active IPv4 address and `100 Mbps` link state, assign a persistent Static IPv4 address, restart the onboard `ESP32-C5` radio coprocessor, or reboot the PoE Hub remotely.
