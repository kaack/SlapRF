---
title: Board & Antenna Selection
weight: 1
aliases:
  - /hardware/antenna-selection/
---

Every supported board runs the same `ESP32-C5` dual-band (`2.4 / 5 GHz`) radio, SlapRF firmware, and low power draw, so you can mix any of them on the same track. Pick a board based on **what you plan to use it for**:

1. **Form factor and handling**: thumb-sized stamps for minimal gate clutter (`XIAO C5`, `WS C5 Zero`), bright `RGB` status LEDs (all `WS` Waveshare boards), or larger boards with spaced-out buttons and dual `USB-C` ports for bench Hubs (`WS C5 Pico`, `WS C5 WiFi6 Kit`).
2. **Track venue and antenna style**: built-in low-gain **ceramic** or **PCB** antennas for tight indoor tracks where low gain prevents gate crosstalk, versus external **FPC** sticker or upright **SMA** whip antennas for wide outdoor fields.

Once you pick a board below, continue to [Parts & Assembly](../parts-and-assembly/) for battery options and [3D Printed Cases](../3d-printed-cases/) for printable snap cases.

## Choosing a Board by Use Case

`WS` below stands for Waveshare:

| Board | Best Use Case & Why Pick It | Amazon |
| :--- | :--- | :--- |
| XIAO C5<span class="doc-enclosure-sub">Seeed Studio</span> | **Compact default.** Ships with a snap-on antenna in the box, so you can build an indoor or outdoor timer right away or swap in an `SMA` whip later. Uses a single yellow status LED. | [XIAO C5](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20) |
| WS C5 Zero<span class="doc-enclosure-sub">Waveshare</span> | **Indoor and outdoor flexibility.** Includes both a built-in ceramic antenna for tiny indoor builds and an external antenna socket for outdoor range, plus an RGB LED. | [WS C5 Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20) |
| WS C5 Mini Kit<span class="doc-enclosure-sub">Waveshare</span> | **Small footprint with RGB LED.** Pick the PCB model for a simple cable-free indoor gate, or the `-U` model when you want an external FPC or SMA antenna. | [PCB Model](https://www.amazon.com/s?k=Waveshare+ESP32-C5-MINI-KIT&tag=oneeyefpv-20)<br/>[-U Model](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20) |
| WS C5 Pico<span class="doc-enclosure-sub">Waveshare</span> | **Easy bench handling.** Full Pico length gives spaced `RESET` and `BOOT` buttons and visible indicator LEDs, making it convenient as a bench USB Hub or club loaner. | [PCB Model](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico&tag=oneeyefpv-20)<br/>[-U Model](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico-U&tag=oneeyefpv-20) |
| WS C5 WiFi6 Kit<span class="doc-enclosure-sub">Waveshare</span> | **Outdoor SMA gates and bench USB Hubs.** Uses a full-size `U.FL` socket on `-U` models that is easier to find pigtails for than tiny `IPEX-4`, plus dual USB-C ports and an RGB LED. | [PCB Model](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT&tag=oneeyefpv-20)<br/>[-U Model](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT-N32R8-U&tag=oneeyefpv-20) |
| WS P4 Nano WiFi6 (`KIT-B`)<span class="doc-enclosure-sub">Waveshare</span> | **Wired PoE Ethernet Hub.** Combines Ethernet, an onboard `ESP32-C5` radio, and a snap-on PoE module so one cable carries power and data up to `100 m` from the bench. See [PoE Ethernet](../poe-ethernet/). | [Waveshare (`KIT-B`)](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm?sku=35556)<br/>[WS P4 Nano](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO-WIFI6-DB+PoE&tag=oneeyefpv-20) |

<p class="doc-table-note">Amazon links are affiliate links that help support the SlapRF application development.</p>

## Choosing an Antenna Type

Every `ESP32-C5` timer uses one shared antenna for both `5.8 GHz` and `2.4 GHz`: drone crossings are detected on `5.8 GHz`, and wireless telemetry runs on `2.4 GHz`.

| Antenna Type | Case Variant | Best Venue & Track Layout | Example Boards & Kits |
| :--- | :--- | :--- | :--- |
| Onboard Ceramic<span class="doc-enclosure-sub">Low gain</span> | `Ceramic` | Tight indoor whoop tracks and micro gates where low gain prevents adjacent-lane crosstalk in the flattest possible shell. | [WS C5 Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20) |
| Onboard PCB Trace<span class="doc-enclosure-sub">Low-moderate gain</span> | `PCB-ANT` | Indoor gyms, backyard practice gates, and compact courses (`20 to 30 m` Hub distance) with zero coax cables to snap on. | [WS C5 Mini Kit](https://www.amazon.com/s?k=Waveshare+ESP32-C5-MINI-KIT&tag=oneeyefpv-20)<br/>[WS C5 Pico](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico&tag=oneeyefpv-20)<br/>[WS C5 WiFi6 Kit](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT&tag=oneeyefpv-20) |
| Internal FPC Sticker<span class="doc-enclosure-sub">Moderate gain</span> | `FPC-ANT` | All-around indoor and medium outdoor club tracks. Seals a peel-and-stick dual-band antenna inside the shell against prop strikes. | [XIAO C5](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20)<br/>[WS C5 Mini Kit (-U)](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20)<br/>[WS C5 Pico (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico-U&tag=oneeyefpv-20)<br/>[WS C5 WiFi6 Kit (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT-N32R8-U&tag=oneeyefpv-20)<br/>[IPEX-1 FPC Antenna](https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&tag=oneeyefpv-20) |
| External SMA Whip<span class="doc-enclosure-sub">Higher gain</span> | `SMA-ANT` | Large outdoor fields where Spokes sit `30 to 100+ m` from the Hub, or where the pilot bench sits far from the Start / Finish line. | [XIAO C5](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20)<br/>[WS C5 Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20)<br/>[U.FL SMA Whip Kit](https://www.amazon.com/s?k=2.4GHz+5.8GHz+dual+band+SMA+antenna+U.FL+IPEX+pigtail&tag=oneeyefpv-20)<br/>[IPEX-4 SMA Whip Kit](https://www.amazon.com/s?k=2.4GHz+5.8GHz+dual+band+SMA+antenna+MHF4+IPEX4+pigtail&tag=oneeyefpv-20) |

## Indoor vs. Outdoor Track Tradeoffs

### Indoor Venues and Tight Gate Spacing

On indoor tracks, gates often sit `2 to 5 m` apart, walls and metal rafters reflect `5.8 GHz` video signals, and the pilot bench is usually within `5 to 20 m` of every timer.

- **Prevent gate crosstalk**: High-gain antennas pick up strong side-lobe energy when a drone passes an adjacent lane or nearby split gate, raising baseline RSSI and risking false triggers. Low-gain **onboard ceramic** ([WS C5 Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20)) and **onboard PCB trace** boards ([WS C5 Mini Kit](https://www.amazon.com/s?k=Waveshare+ESP32-C5-MINI-KIT&tag=oneeyefpv-20), [WS C5 Pico](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico&tag=oneeyefpv-20), [WS C5 WiFi6 Kit](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT&tag=oneeyefpv-20)) keep sensitivity concentrated near the gate opening.
- **Slim cases with zero coax**: Built-in ceramic and PCB antennas have no snap-on coax plug to pop loose in a crash and fit inside flat `Ceramic` and `PCB-ANT` shells.
- **Optional directional side shielding**: On tight indoor tracks with strong wall reflections or closely spaced lanes, place a compact `WS C5 Zero`, `XIAO ESP32-C5`, or `WS C5 Mini Kit` timer inside the DIY [5.8 GHz FSS Shield Box](../fss-shield-box/) to add `+8.5 dB` of gate-to-room separation without blocking `2.4 GHz` Wi-Fi, Bluetooth, or ExpressLRS OSD links.

### Outdoor Fields and Long Hub Distances

On full-size outdoor tracks, gates sit `30 to 100+ m` apart across open grass, and race directors often place Hub `H1` or the pilot bench well away from the Start / Finish line.

- **Overcome ground absorption on `2.4 GHz`**: Wet grass and soil absorb `2.4 GHz` wireless telemetry signals when a small trace antenna rests flat on the ground.
- **Internal FPC vs. upright SMA whip**: For backyard and mid-size park tracks, an **internal FPC sticker** (`FPC-ANT`) adds balanced `2.4 / 5 GHz` aperture while staying enclosed inside the plastic shell. For wide fields or distant pilot benches, an **external dual-band `SMA` whip** (`SMA-ANT`) raises the radiating element vertically above the grass for maximum `2.4 GHz` Hub-to-Spoke link margin.

> [!TIP]
> You can mix boards and antenna types on the same track. Putting an **`SMA-ANT`** whip on Hub `H1` (at the pilot bench or Start / Finish gate) improves `2.4 GHz` reception for every wireless Spoke on the field, even when split gates (`T1`-`T6`) use compact `FPC-ANT`, `PCB-ANT`, or `Ceramic` cases.

## Coax Connector Sizes for FPC and SMA Upgrades

When ordering a dual-band (`2.4 / 5.8 GHz`) `SMA` bulkhead pigtail (`5 to 8 cm` `RG1.13` coax) or replacement FPC sticker antenna for a socketed board, match the receptacle diameter:

| Connector Standard | Ring Diameter | Matching Boards | Example Antennas |
| :--- | :--- | :--- | :--- |
| `U.FL` / `IPEX-1` (`MHF1`) | `2.0 mm` | [XIAO C5](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20)<br/>[WS C5 Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20)<br/>[WS C5 WiFi6 Kit (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT-N32R8-U&tag=oneeyefpv-20) | [IPEX-1 FPC](https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&tag=oneeyefpv-20)<br/>[U.FL SMA Whip](https://www.amazon.com/s?k=2.4GHz+5.8GHz+dual+band+SMA+antenna+U.FL+IPEX+pigtail&tag=oneeyefpv-20) |
| `IPEX-4` (`MHF4`) | `1.5 mm` | [WS P4 Nano WiFi6](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO-WIFI6-DB&tag=oneeyefpv-20)<br/>[WS C5 Mini Kit (-U)](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20)<br/>[WS C5 Pico (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico-U&tag=oneeyefpv-20) | [IPEX-4 FPC](https://www.amazon.com/s?k=2.4GHz+5.8GHz+MHF4+IPEX4+FPC+internal+antenna&tag=oneeyefpv-20)<br/>[IPEX-4 SMA Whip](https://www.amazon.com/s?k=2.4GHz+5.8GHz+dual+band+SMA+antenna+MHF4+IPEX4+pigtail&tag=oneeyefpv-20) |

> [!IMPORTANT]
> Always buy **dual-band `2.4 / 5.8 GHz`** (Wi-Fi 6) antennas and pigtails. Single-band `2.4 GHz` antennas attenuate `5.8 GHz` drone crossings, and `5.8 GHz` FPV video antennas weaken `2.4 GHz` wireless telemetry.
