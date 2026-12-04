---
title: Board & Antenna Selection
weight: 1
aliases:
  - /hardware/antenna-selection/
---

Every supported `ESP32-C5` board uses the same dual-band (`2.4 / 5 GHz`) radio silicon and runs the same SlapRF timing engine. Choose one board over another based on two physical traits:

1. **Board footprint and features**: ultra-compact pocket dimensions (`XIAO ESP32-C5` or `ESP32-C5-Zero`), color-coded `RGB` status LEDs (all Waveshare boards), or dual `USB-C` ports (`C5-WIFI6-KIT`).
2. **Antenna style and venue range**: built-in low-gain **ceramic** or **PCB** antennas for tight indoor tracks where low gain prevents gate crosstalk, versus external **FPC** sticker or upright **SMA** whip antennas for wide outdoor fields.

Once you pick a board below, continue to [Parts & Assembly](../parts-and-assembly/) for the battery bill of materials and 3D-printed snap case.

## Choosing a Board by Footprint & Features

All five verified boards can mix and match on the same track as a Hub (`H1`) or wireless Spoke (`T1` through `T6`):

| Board | Footprint, Cases & Hardware Traits | Amazon |
| :--- | :--- | :--- |
| XIAO ESP32-C5<span class="doc-enclosure-sub">21.0 x 17.8 mm PCB</span> | Smallest bare board (`< 100 mA` draw, yellow status LED) with a `U.FL` FPC antenna included in the box. Fits `FPC-ANT` (`23.8 x 44.8 x 9.7 mm`) and `SMA-ANT` cases. | [XIAO ESP32-C5](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20) |
| ESP32-C5-Zero<span class="doc-enclosure-sub">18.0 x 28.0 mm PCB</span> | Includes both an onboard ceramic antenna and an `IPEX-1` (`U.FL`) socket on one board, plus an `RGB` LED. Fits ultra-slim `Ceramic` (`21.6 x 35.0 x 7.5 mm`), `FPC-ANT`, and `SMA-ANT` cases. | [ESP32-C5-Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20) |
| C5-MINI-KIT<span class="doc-enclosure-sub">21.0 x 28.5 mm PCB</span> | Compact module board with `RGB` LED. Sold as a standard `PCB-ANT` board (`24.6 x 39.1 x 7.75 mm` case) or a `-U` model with bundled `IPEX-4` FPC antenna (`FPC-ANT` and `SMA-ANT` cases). | [PCB Model](https://www.amazon.com/s?k=Waveshare+ESP32-C5-MINI-KIT&tag=oneeyefpv-20)<br/>[-U Model](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20) |
| ESP32-C5-Pico<span class="doc-enclosure-sub">21.0 x 51.0 mm PCB</span> | Classic Pico layout with centered `RGB` LED and easy-access center `RESET` / `BOOT` buttons. Sold in standard `PCB-ANT` (`24.6 x 61.15 x 9.5 mm`) and `-U` (`IPEX-4` `FPC-ANT` / `SMA-ANT`) models. | [PCB Model](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico&tag=oneeyefpv-20)<br/>[-U Model](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico-U&tag=oneeyefpv-20) |
| C5-WIFI6-KIT<span class="doc-enclosure-sub">25.4 x 61.4 mm PCB</span> | Dual `USB-C` ports and `RGB` LED. Sold in standard `PCB-ANT` (`29.0 x 65.1 x 9.2 mm` case) and `-U` (`2.0 mm` `U.FL` socket for `FPC-ANT` and `SMA-ANT` cases) models. | [PCB Model](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT&tag=oneeyefpv-20)<br/>[-U Model](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT-N32R8-U&tag=oneeyefpv-20) |

<p class="doc-table-note">Amazon links are affiliate links that help support the SlapRF application development.</p>

## Choosing an Antenna Type

Every `ESP32-C5` timer uses one shared `2.4 / 5 GHz` antenna path for both **`5.8 GHz` VTX gate peak detection** and **`2.4 GHz` wireless telemetry** (ESP-NOW Spoke sync and Bluetooth LE Hub connection):

| Antenna Type | Case Variant | Best Venue & Track Layout | Example Boards & Kits |
| :--- | :--- | :--- | :--- |
| Onboard Ceramic<span class="doc-enclosure-sub">~0 to 1 dBi</span> | `Ceramic` | Tight indoor whoop tracks and micro gates where low gain prevents adjacent-lane crosstalk in the slimmest shell (`7.5 mm` tall). | [ESP32-C5-Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20) |
| Onboard PCB Trace<span class="doc-enclosure-sub">~1 to 2 dBi</span> | `PCB-ANT` | Indoor gyms, backyard practice gates, and compact courses (`20 to 30 m` Hub distance) with zero coax cables to snap on. | [C5-MINI-KIT](https://www.amazon.com/s?k=Waveshare+ESP32-C5-MINI-KIT&tag=oneeyefpv-20)<br/>[C5-Pico](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico&tag=oneeyefpv-20)<br/>[C5-WIFI6-KIT](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT&tag=oneeyefpv-20) |
| Internal FPC Sticker<span class="doc-enclosure-sub">~2 to 3 dBi</span> | `FPC-ANT` | All-around indoor and medium outdoor club tracks. Seals a peel-and-stick dual-band antenna inside the shell against prop strikes. | [XIAO ESP32-C5](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20)<br/>[C5-MINI-KIT (-U)](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20)<br/>[C5-Pico (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico-U&tag=oneeyefpv-20)<br/>[C5-WIFI6-KIT (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT-N32R8-U&tag=oneeyefpv-20)<br/>[IPEX-1 FPC Antenna](https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&tag=oneeyefpv-20) |
| External SMA Whip<span class="doc-enclosure-sub">~3 to 5 dBi</span> | `SMA-ANT` | Large outdoor fields where Spokes sit `30 to 100+ m` from the Hub, or where the pilot bench sits far from the Start / Finish line. | [XIAO ESP32-C5](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20)<br/>[ESP32-C5-Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20)<br/>[U.FL SMA Whip Kit](https://www.amazon.com/s?k=2.4GHz+5.8GHz+dual+band+SMA+antenna+U.FL+IPEX+pigtail&tag=oneeyefpv-20)<br/>[IPEX-4 SMA Whip Kit](https://www.amazon.com/s?k=2.4GHz+5.8GHz+dual+band+SMA+antenna+MHF4+IPEX4+pigtail&tag=oneeyefpv-20) |

## Indoor vs. Outdoor Track Tradeoffs

### Indoor Venues and Tight Gate Spacing

On indoor tracks, gates often sit `2 to 5 m` apart, walls and metal rafters reflect `5.8 GHz` video signals, and the pilot bench is usually within `5 to 20 m` of every timer.

- **Prevent gate crosstalk**: High-gain antennas pick up strong side-lobe energy when a drone passes an adjacent lane or nearby split gate, raising baseline RSSI and risking false triggers. Low-gain **onboard ceramic** ([ESP32-C5-Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20)) and **onboard PCB trace** boards ([C5-MINI-KIT](https://www.amazon.com/s?k=Waveshare+ESP32-C5-MINI-KIT&tag=oneeyefpv-20), [C5-Pico](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico&tag=oneeyefpv-20), [C5-WIFI6-KIT](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT&tag=oneeyefpv-20)) keep sensitivity concentrated near the gate opening.
- **Ultra-slim cases with zero coax**: Built-in ceramic and PCB antennas have no snap-on coax plug to pop loose in a crash and fit inside `7.5 to 9.5 mm` tall `Ceramic` and `PCB-ANT` shells.

### Outdoor Fields and Long Hub Distances

On full-size outdoor tracks, gates sit `30 to 100+ m` apart across open grass, and race directors often place Hub `H1` or the pilot bench well away from the Start / Finish line.

- **Overcome ground absorption on `2.4 GHz`**: Wet grass and soil absorb `2.4 GHz` ESP-NOW and Bluetooth LE signals when a small trace antenna rests flat on the ground.
- **Internal FPC vs. upright SMA whip**: For backyard and mid-size park tracks, an **internal FPC sticker** (`FPC-ANT`) adds balanced `2.4 / 5 GHz` aperture while staying enclosed inside the plastic shell. For wide fields or distant pilot benches, an **external dual-band `SMA` whip** (`SMA-ANT`) raises the radiating element vertically above the grass for maximum `2.4 GHz` Hub-to-Spoke link margin.

> [!TIP]
> You can mix boards and antenna types on the same track. Putting an **`SMA-ANT`** whip on Hub `H1` (at the pilot bench or Start / Finish gate) improves `2.4 GHz` reception for every wireless Spoke on the field, even when split gates (`T1`-`T6`) use compact `FPC-ANT`, `PCB-ANT`, or `Ceramic` cases.

## Coax Connector Sizes for FPC and SMA Upgrades

When ordering a dual-band (`2.4 / 5.8 GHz`) `SMA` bulkhead pigtail (`5 to 8 cm` `RG1.13` coax) or replacement FPC sticker antenna for a socketed board, match the receptacle diameter:

| Connector Standard | Ring Diameter | Matching Boards | Example Antennas |
| :--- | :--- | :--- | :--- |
| `U.FL` / `IPEX-1` (`MHF1`) | `2.0 mm` | [XIAO ESP32-C5](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20)<br/>[ESP32-C5-Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20)<br/>[C5-WIFI6-KIT (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT-N32R8-U&tag=oneeyefpv-20) | [IPEX-1 FPC](https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&tag=oneeyefpv-20)<br/>[U.FL SMA Whip](https://www.amazon.com/s?k=2.4GHz+5.8GHz+dual+band+SMA+antenna+U.FL+IPEX+pigtail&tag=oneeyefpv-20) |
| `IPEX-4` (`MHF4`) | `1.5 mm` | [C5-MINI-KIT (-U)](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20)<br/>[C5-Pico (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico-U&tag=oneeyefpv-20) | [IPEX-4 FPC](https://www.amazon.com/s?k=2.4GHz+5.8GHz+MHF4+IPEX4+FPC+internal+antenna&tag=oneeyefpv-20)<br/>[IPEX-4 SMA Whip](https://www.amazon.com/s?k=2.4GHz+5.8GHz+dual+band+SMA+antenna+MHF4+IPEX4+pigtail&tag=oneeyefpv-20) |

> [!IMPORTANT]
> Always buy **dual-band `2.4 / 5.8 GHz`** (Wi-Fi 6) antennas and pigtails. Single-band `2.4 GHz` antennas attenuate `5.8 GHz` VTX gate crossings, and `5.8 GHz` FPV video antennas weaken `2.4 GHz` ESP-NOW and Bluetooth links.
