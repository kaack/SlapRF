# Waveshare ESP32-P4-NANO-WIFI6-DB Snap Case (`FPC-ANT` & `SMA-ANT`)

Two-piece supportless 100% left-right symmetric outer enclosure (**2 parts total: `base` + sliding `lid`**) for the `Waveshare ESP32-P4-NANO-WIFI6-DB` (`ESP32-P4` + onboard `ESP32-C5-MINI-1U` with 100 Mbps Ethernet), available in two antenna variants:

- **`FPC-ANT` (`62.68 x 55.90 x 22.39 mm`)**: Identical full-length vertical side pockets (`48.60 x 2.30 mm`) on both `-X` and `+X` walls accept the included `47.00 x 10.00 mm` dual-band `IPEX-4` FPC antenna on either side, separated from the center electronics bay by `1.20 mm` inner divider walls with a lowered coax routing saddle below the sliding lid.
- **`SMA-ANT` (`59.78 x 57.20 x 22.39 mm`)**: Slims the unused side FPC pockets down to compact `0.85 mm` spring-flex gaps and adds a reinforced `3.70 mm` rear bulkhead wall with an internal `8.18 mm` anti-spin hex SMA / RP-SMA bulkhead tunnel centered directly above the `BOOT` and `RESET` buttons (below the sliding lid).
- **6 Compliant Leaf-Spring PCB Retention & Tension Fingers**: Three free-standing vertical leaf-spring fingers cut into **each** inner divider wall preload the `52.00 x 50.00 mm` PCB symmetrically with `0.16 mm`/side active spring squeeze and snap over all 4 bare corner pads while giving `+0.70 mm`/end fore-and-aft drop-in room (`51.40 mm` cavity for the `51.25 mm` PCB + `USB-C` span).
- **Ports, Horizontal `BOOT` / `RESET` Levers & Power LED Window**: Unified front opening for the `100 Mbps RJ45` Ethernet jack (`0.95 mm` overhang) and vertical `USB-A` host port (`1.90 mm` overhang) under a solid full-width top crossbar; flush counterbored rear `USB-C` stadium opening (`1.25 mm` overhang); print-in-place horizontal XY-perimeter cantilever levers with T-pegs aligned to the side-actuated `BOOT` and `RESET` stems; and a top lid window over the red `USER` power LED alongside a 7-slot vent grille over the `ESP32-P4`.

## Caliper Measurements (`2026-12`)

| Feature | Measured Value |
| :--- | :--- |
| `ESP32-P4-NANO-WIFI6-DB` PCB (`W x L x T`) | `52.00 x 50.00 x 1.64 mm` |
| Underside protrusions (below PCB bottom) | `~2.00 mm` tallest chip (`4R7` inductor), `~1.00 mm` `microSD` metal shell, `~0.60 mm` solder tips |
| `100 Mbps RJ45` Ethernet jack (`W`, height from PCB bottom, overhang) | `16.00 mm` wide, `15.05 mm` (`13.41 mm` above PCB top), `0.95 mm` overhang |
| Vertical `USB-A` host port (`W`, height from PCB bottom, overhang) | `7.15 mm` wide, `15.64 mm` (`14.00 mm` above PCB top), `1.90 mm` overhang |
| `2x13` GPIO & `4-pin PoE` male pin headers (from PCB bottom) | `10.00 mm` (`8.36 mm` above PCB top) |
| `USB-C` receptacle (height from PCB bottom, overhang) | `4.80 mm` (`3.16 mm` above PCB top), `1.25 mm` overhang |
| `BOOT` & `RESET` edge buttons (stem `D`, stem top from PCB bottom) | `2.00 mm` round stem (horizontal inward), `4.19 mm` (`2.55 mm` above PCB top; center `1.55 mm` above PCB top), `~0.44 mm` past PCB edge |
| Included dual-band `IPEX-4` FPC antenna | `47.00 x 10.00 mm`, `1.13 mm` coax |

## Print Settings (Bambu Studio / OrcaSlicer)

Open [slaprf-case-waveshare-esp32-p4-nano-wifi6-db-fpc.3mf](./slaprf-case-waveshare-esp32-p4-nano-wifi6-db-fpc.3mf) or [slaprf-case-waveshare-esp32-p4-nano-wifi6-db-sma.3mf](./slaprf-case-waveshare-esp32-p4-nano-wifi6-db-sma.3mf): both parts (`base` and `lid`) arrive pre-oriented flat on the build plate.

- **Material**: PETG (recommended for leaf-spring fingers, button levers, and snap tongue) or PLA
- **Nozzle / Layer Height**: `0.4 mm` nozzle, `0.16 mm` or `0.20 mm` layer height
- **Supports**: **None** (100% supportless)

## Assembly Order

1. **Snap the `IPEX-4` FPC antenna onto the `ESP32-C5-MINI-1U` socket** before inserting the board.
2. **Insert the board `RJ45 / USB-A` end first** at a slight `~10°` tilt into the front cutouts, then press the `USB-C` rear edge straight down — the `USB-C` shell glides down the internal rear-wall guide chute into its opening as all four corner spring fingers click over the PCB corners.
3. **Slide the `47 x 10 mm` FPC antenna vertically into either side pocket** (right pocket is closest to the `ESP32-C5`) and lay the spare coax loop over the lowered inner divider wall (`3.6 mm` headroom).
4. **Close the sliding `lid`**: Lower the lid tabs into the side-rail drop-in slots and slide forward `2.4 mm` toward the Ethernet end until the rear detent tongue clicks locked.
