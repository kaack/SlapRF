---
title: Antenna Selection
weight: 2
---

Every `ESP32-C5` gate timer uses one dual-band (`2.4 / 5 GHz`) antenna path for two tasks at the same time:

1. **`5.8 GHz` gate detection**: measuring overhead VTX RSSI peaks as a drone flies through the gate.
2. **`2.4 GHz` wireless telemetry**: linking Spoke timers (`T1` through `T6`) to Hub `H1` over ESP-NOW, and connecting a Bluetooth Hub (`H1`) to a phone or laptop at the pilot bench.

SlapRF provides matching 3D-printed snap cases (`Ceramic`, `PCB-ANT`, `FPC-ANT`, and `SMA-ANT`) for every supported board and antenna type. Match your antenna choice to your venue and gate spacing rather than defaulting to the highest-gain antenna.

## Antenna Options at a Glance

| Antenna Type | Case Variant | Best Venue & Track Layout | Example Boards |
| :--- | :--- | :--- | :--- |
| Onboard Ceramic<span class="doc-enclosure-sub">~0 to 1 dBi</span> | `Ceramic` | Tight indoor whoop tracks and micro gates where low gain prevents adjacent-lane crosstalk in the slimmest shell (`7.5 mm` tall). | `ESP32-C5-Zero` |
| Onboard PCB Trace<span class="doc-enclosure-sub">~1 to 2 dBi</span> | `PCB-ANT` | Indoor gyms, backyard practice gates, and compact courses (`20 to 30 m` Hub distance) with zero coax cables to snap on. | Standard `C5-MINI-KIT`, `C5-Pico`, `C5-WIFI6-KIT` |
| Internal FPC Sticker<span class="doc-enclosure-sub">~2 to 3 dBi</span> | `FPC-ANT` | All-around indoor and medium outdoor club tracks. Seals a peel-and-stick dual-band antenna inside the shell against prop strikes. | `XIAO ESP32-C5`, `-U` Waveshare boards, or `C5-Zero` + FPC |
| External SMA Whip<span class="doc-enclosure-sub">~3 to 5 dBi</span> | `SMA-ANT` | Large outdoor fields where Spokes sit `30 to 100+ m` from the Hub, or where the pilot bench sits far from the Start / Finish line. | Socketed boards (`XIAO`, `C5-Zero`, `-U` models) + SMA pigtail |

## Indoor vs. Outdoor Track Tradeoffs

### Indoor Venues and Tight Gate Spacing

On indoor tracks, gates often sit `2 to 5 m` apart, walls and metal rafters reflect `5.8 GHz` video signals, and the pilot bench is usually within `5 to 20 m` of every timer.

- **Prevent gate crosstalk**: High-gain antennas pick up strong side-lobe energy when a drone passes an adjacent lane or nearby split gate, raising baseline RSSI and risking false triggers. Low-gain **onboard ceramic** (`ESP32-C5-Zero`) and **onboard PCB trace** antennas keep sensitivity concentrated near the gate opening.
- **Zero cable assembly**: Built-in ceramic and PCB antennas have no snap-on coax plug to pop loose in a crash and fit inside ultra-slim `Ceramic` and `PCB-ANT` enclosures (`7.5 to 9.5 mm` tall).

### Outdoor Fields and Long Hub Distances

On full-size outdoor tracks, gates sit `30 to 100+ m` apart across open grass, and race directors often place Hub `H1` or the pilot bench well away from the Start / Finish line.

- **Overcome ground absorption on `2.4 GHz`**: Wet grass and soil absorb `2.4 GHz` ESP-NOW and Bluetooth LE signals when a small trace antenna rests flat on the ground.
- **Internal FPC vs. upright SMA whip**: For backyard and mid-size park tracks, an **internal FPC sticker** (`FPC-ANT`) adds balanced `2.4 / 5 GHz` aperture while staying fully enclosed inside the plastic shell. For wide fields or distant pilot benches, an **external dual-band `SMA` whip** (`SMA-ANT`) raises the radiating element vertically above the grass for maximum `2.4 GHz` Hub-to-Spoke link margin.

> [!TIP]
> You can mix antenna types on the same track. Putting an **`SMA-ANT`** whip on Hub `H1` (at the pilot bench or Start / Finish gate) improves `2.4 GHz` reception for every wireless Spoke on the field, even when split gates (`T1`-`T6`) use compact `FPC-ANT`, `PCB-ANT`, or `Ceramic` cases.

## Board Examples and Connector Types

Supported `ESP32-C5` boards fall into three hardware groups that all run the same SlapRF timing engine:

- **External socket only (`Seeed Studio XIAO ESP32-C5`)**: Ships with a snap-on `2.4 / 5 GHz` FPC antenna and a standard `U.FL` (`IPEX-1`) socket. Print the **`FPC-ANT`** case for the included sticker antenna, or attach a `U.FL`-to-`SMA` bulkhead pigtail for the **`SMA-ANT`** case (always connect an antenna before powering on, as the board has no built-in trace antenna).
- **Dual onboard + external (`Waveshare ESP32-C5-Zero`)**: Includes both an onboard ceramic chip antenna and a gold `IPEX-1` (`U.FL`) socket on the same PCB. Select **Onboard ceramic** in [Flashing Firmware](../flashing/?board=waveshare_c5_zero) for the `7.5 mm` **`Ceramic`** case, or plug in an `IPEX-1` antenna and select **External U.FL / IPEX** for the **`FPC-ANT`** or **`SMA-ANT`** case.
- **Separate PCB-antenna and `-U` SKUs (`C5-MINI-KIT`, `C5-Pico`, `C5-WIFI6-KIT`)**: Waveshare sells each of these boards in two hardware variants that share the exact same firmware image:
  - **Standard (non-`-U`) board**: Etched `2.4 / 5 GHz` PCB meander antenna on the module overhang with no coax socket. Pairs with the compact **`PCB-ANT`** case.
  - **`-U` board** (`ESP32-C5-MINI-KIT-U`, `ESP32-C5-Pico-U`, `ESP32-C5-WIFI6-KIT-N32R8-U`): Coax receptacle on the module shield with an included dual-band external antenna. Pairs with the **`FPC-ANT`** or **`SMA-ANT`** case.

### Coax Connector Sizes for FPC and SMA Upgrades

When ordering a dual-band (`2.4 / 5.8 GHz`) `SMA` bulkhead pigtail (`5 to 8 cm` `RG1.13` coax) or replacement FPC sticker antenna, match the board's receptacle diameter:

| Connector Standard | Ring Diameter | Matching Boards |
| :--- | :--- | :--- |
| `U.FL` / `IPEX-1` (`MHF1`) | `2.0 mm` | `Seeed XIAO ESP32-C5`, `Waveshare ESP32-C5-Zero`, `Waveshare ESP32-C5-WIFI6-KIT (-U)` |
| `IPEX-4` (`MHF4`) | `1.5 mm` | `Waveshare ESP32-C5-MINI-KIT (-U)`, `Waveshare ESP32-C5-Pico (-U)` |

> [!IMPORTANT]
> Always buy **dual-band `2.4 / 5.8 GHz`** (Wi-Fi 6) antennas and pigtails. Single-band `2.4 GHz` antennas attenuate `5.8 GHz` VTX gate crossings, and `5.8 GHz` FPV video antennas weaken `2.4 GHz` ESP-NOW and Bluetooth links.
