# Waveshare ESP32-P4-NANO-WIFI6-DB Snap Case (`FPC-ANT` & `SMA-ANT`)

Two-piece supportless 100% left-right symmetric outer enclosure (**2 parts total: `base` + sliding `lid`**) for the `Waveshare ESP32-P4-NANO-WIFI6-DB` (`ESP32-P4` + onboard `ESP32-C5-MINI-1U` with 100 Mbps Ethernet), available in two antenna variants:

- **`FPC-ANT` (`63.05 x 55.40 x 21.29 mm`)**: Identical full-length hollow double side walls (`50.55 x 2.30 mm` open pockets) on both `-X` and `+X` walls accept the included `47.00 x 10.00 mm` dual-band `IPEX-4` FPC antenna on either side, separated from the center electronics bay by clean uniform-height `1.20 mm` inner cradle rails (`z = 6.79 mm`) with wide-open coax headroom below the sliding lid.
- **`SMA-ANT` (`60.45 x 56.45 x 21.29 mm`)**: Keeps the same clean hollow double-wall side architecture (`1.00 mm` open air channel with nothing in between) and adds a reinforced `3.70 mm` rear bulkhead wall with a pointy-bottom `8.18 mm` anti-spin hex SMA / RP-SMA bulkhead tunnel aligned dead-center (`x = 13.45 mm`, `z = 14.40 mm`) between the `5.60 mm`-tall `LCD` and `CAM` MIPI connectors (`4.70 mm` gap) so the bottom hex vertex drops between them while the `30°` hex flanks clear both MIPI housings, completely isolated from the `PoE Module (C)` hat.
- **Standard SlapRF Snap Cradle (`Pico` / `XIAO` / `C5-Zero` Style)**: Calibrated against physical caliper measurements (`52.25 x 50.05 mm` PCB) and empirical FDM wall swell (`-0.33 mm` X -> `~52.52 mm` printed X cradle width; `-0.15 mm` Y -> `~50.40 mm` printed Y cradle length). Just like the other SlapRF cases, you tilt the board slightly (`~10-12°`) to insert the rear `USB-C` receptacle into the closed rear `USB-C` bezel opening (locking the rear vertically under the solid rear wall and indexing `BOOT` & `RESET` right against the rear lever T-pegs), then press the front (`RJ45 + USB-A`) end straight down through the open-top front U-slot until the bare front PCB corners click past the two `4.95 mm`-long `45°` side-wall snap wedges onto the continuous full-length `45°` bottom cradle ledges.
- **Ports, Bottom-Hinged Vertical `BOOT` / `RESET` Tabs, Centered Lid Snap Detent & Power LED Window**: Compact `21.29 mm` height (`0.25 mm` lid clearance above `USB-A`, clearing the `KIT-B` `PoE Module (C)` hat); open-top front U-slot for `100 Mbps RJ45` (`1.00 mm` overhang) and vertical `USB-A` (`2.00 mm` overhang) with an integral flush bezel on the sliding lid; flush counterbored rear `USB-C` opening (`13.40 x 6.80 mm` outer cable-sleeve recess); print-in-place bottom-hinged vertical push tabs for `BOOT` and `RESET`; a single centered rear lid snap-lock detent tab; and a top lid window over the red `USER` power LED alongside a 7-slot vent grille over the `ESP32-P4`.

## Caliper Measurements (`2026-12`)

| Feature | Measured Value |
| :--- | :--- |
| `ESP32-P4-NANO-WIFI6-DB` PCB (`W x L x T`) | `52.25 x 50.05 x 1.64 mm` |
| Total `USB-A` front face to `USB-C` rear face span | `53.25 - 53.45 mm` |
| Underside protrusions (below PCB bottom) | `~2.00 mm` tallest chip (`4R7` inductor), `~1.00 mm` `microSD` metal shell, `~0.60 mm` solder tips |
| `100 Mbps RJ45` Ethernet jack (`W`, height from PCB bottom, overhang) | `16.00 mm` wide, `15.05 mm` (`13.41 mm` above PCB top), `~1.00 mm` overhang |
| Vertical `USB-A` host port (`W`, height from PCB bottom, overhang) | `7.15 mm` wide, `15.64 mm` (`14.00 mm` above PCB top), `~2.00 mm` overhang |
| `2x13` GPIO & `4-pin PoE` male pin headers (from PCB bottom) | `10.00 mm` (`8.36 mm` above PCB top) |
| `LCD` & `CAM` vertical MIPI connectors (above PCB top, gap between) | `5.60 mm` above PCB top (`7.24 mm` from PCB bottom), `4.70 mm` clear alley between housings |
| `USB-C` receptacle (height from PCB bottom, overhang) | `4.80 mm` (`3.16 mm` above PCB top), `~1.40 mm` overhang |
| `BOOT` & `RESET` edge buttons (stem `D`, stem top from PCB bottom) | `2.00 mm` round stem (horizontal inward), `4.19 mm` (`2.55 mm` above PCB top; center `1.55 mm` above PCB top), `~0.65 mm` past PCB edge |
| Included dual-band `IPEX-4` FPC antenna | `47.00 x 10.00 mm`, `1.13 mm` coax |

## Print Settings (Bambu Studio / OrcaSlicer)

Open [slaprf-case-waveshare-esp32-p4-nano-wifi6-db-fpc.3mf](./slaprf-case-waveshare-esp32-p4-nano-wifi6-db-fpc.3mf) or [slaprf-case-waveshare-esp32-p4-nano-wifi6-db-sma.3mf](./slaprf-case-waveshare-esp32-p4-nano-wifi6-db-sma.3mf): both parts (`base` and `lid`) arrive pre-oriented flat on the build plate.

- **Material**: PETG (recommended for leaf-spring fingers, button levers, and snap tongue) or PLA
- **Nozzle / Layer Height**: `0.4 mm` nozzle, `0.16 mm` or `0.20 mm` layer height
- **Supports**: **None** (100% supportless)

## Assembly Order

1. **Snap the `IPEX-4` antenna pigtail onto the `ESP32-C5-MINI-1U` socket** before inserting the board.
2. **Tilt `USB-C` in first, then snap the front down into the cradle**: Tilt the board slightly (`~10-12°`), slide the rear `USB-C` port into the rear `USB-C` opening until the rear PCB edge seats against the rear stops, then press the front (`RJ45 + USB-A`) end straight down until the front PCB corners click past the left and right cradle snap wedges.
3. **Slide the `47 x 10 mm` FPC antenna vertically into either side pocket** (right pocket is closest to the `ESP32-C5`) and lay the spare coax loop over the lowered inner divider wall (`3.6 mm` headroom).
4. **Close the sliding `lid`**: Lower the lid tabs into the side-rail drop-in slots and slide forward `2.4 mm` toward the Ethernet end until the rear detent tongue clicks locked.
