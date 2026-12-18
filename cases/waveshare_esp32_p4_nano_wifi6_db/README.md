# Waveshare ESP32-P4-NANO-WIFI6-DB Snap Case (`FPC-ANT` & `SMA-ANT`)

Two-piece supportless 100% left-right symmetric outer enclosure (**2 parts total: `base` + sliding `lid`**) for the `Waveshare ESP32-P4-NANO-WIFI6-DB` (`ESP32-P4` + onboard `ESP32-C5-MINI-1U` with 100 Mbps Ethernet), available in two antenna variants:

- **`FPC-ANT` (`63.61 x 56.50 x 22.39 mm`)**: Identical full-length hollow double side walls (`50.35 x 2.30 mm` open pockets) on both `-X` and `+X` walls accept the included `47.00 x 10.00 mm` dual-band `IPEX-4` FPC antenna on either side, separated from the center electronics bay by continuous `1.20 mm` inner snap-cradle walls with a wide-open front coax saddle below the sliding lid.
- **`SMA-ANT` (`61.01 x 57.55 x 22.39 mm`)**: Keeps the same clean hollow double-wall side architecture (`1.00 mm` open air channel with nothing in between) and adds a reinforced `3.70 mm` rear bulkhead wall with an internal `8.18 mm` anti-spin hex SMA / RP-SMA bulkhead tunnel centered directly above the `BOOT` and `RESET` buttons (below the sliding lid).
- **Straight-Down Vertical Drop-In & Continuous Double-Wall Snap Cradle**: Calibrated against physical caliper measurements (`52.25 x 50.05 mm` PCB, `53.25-53.45 mm` USB-A-to-USB-C span) and FDM inner-wall swell (`-0.33 mm` X, `-0.40 mm` Y). An open-top unified front `RJ45 + USB-A` U-slot (closed flush from above by the sliding lid), a `1.50 mm`-deep internal rear `USB-C` vertical drop-in chute, and `0.50 mm` vertical button-stem guide grooves let the board drop straight down vertically with zero front ramps blocking entry. Inside the base, continuous unbroken `50.35 mm` hollow inner cradle walls (`~52.40 mm` printed X cradle pocket, `~50.50 mm` printed Y cradle pocket) carry four corner snap-cradle wedges (`~0.285 mm/side` snap click over the four bare PCB corners) that flex the hollow double wall smoothly without fragile cut-out clip tabs.
- **Ports, Horizontal `BOOT` / `RESET` Levers, Dual Lid Detents & Power LED Window**: Open-top front U-slot for `100 Mbps RJ45` (`1.00 mm` overhang) and vertical `USB-A` (`2.00 mm` overhang) with an integral flush bezel on the sliding lid; flush counterbored rear `USB-C` stadium opening (`1.40 mm` overhang); print-in-place horizontal cantilever levers with recessed T-pegs for `BOOT` and `RESET`; dual symmetric rear lid snap-lock detents flanking the `USB-C` chute; and a top lid window over the red `USER` power LED alongside a 7-slot vent grille over the `ESP32-P4`.

## Caliper Measurements (`2026-12`)

| Feature | Measured Value |
| :--- | :--- |
| `ESP32-P4-NANO-WIFI6-DB` PCB (`W x L x T`) | `52.25 x 50.05 x 1.64 mm` |
| Total `USB-A` front face to `USB-C` rear face span | `53.25 - 53.45 mm` |
| Underside protrusions (below PCB bottom) | `~2.00 mm` tallest chip (`4R7` inductor), `~1.00 mm` `microSD` metal shell, `~0.60 mm` solder tips |
| `100 Mbps RJ45` Ethernet jack (`W`, height from PCB bottom, overhang) | `16.00 mm` wide, `15.05 mm` (`13.41 mm` above PCB top), `~1.00 mm` overhang |
| Vertical `USB-A` host port (`W`, height from PCB bottom, overhang) | `7.15 mm` wide, `15.64 mm` (`14.00 mm` above PCB top), `~2.00 mm` overhang |
| `2x13` GPIO & `4-pin PoE` male pin headers (from PCB bottom) | `10.00 mm` (`8.36 mm` above PCB top) |
| `USB-C` receptacle (height from PCB bottom, overhang) | `4.80 mm` (`3.16 mm` above PCB top), `~1.40 mm` overhang |
| `BOOT` & `RESET` edge buttons (stem `D`, stem top from PCB bottom) | `2.00 mm` round stem (horizontal inward), `4.19 mm` (`2.55 mm` above PCB top; center `1.55 mm` above PCB top), `~0.65 mm` past PCB edge |
| Included dual-band `IPEX-4` FPC antenna | `47.00 x 10.00 mm`, `1.13 mm` coax |

## Print Settings (Bambu Studio / OrcaSlicer)

Open [slaprf-case-waveshare-esp32-p4-nano-wifi6-db-fpc.3mf](./slaprf-case-waveshare-esp32-p4-nano-wifi6-db-fpc.3mf) or [slaprf-case-waveshare-esp32-p4-nano-wifi6-db-sma.3mf](./slaprf-case-waveshare-esp32-p4-nano-wifi6-db-sma.3mf): both parts (`base` and `lid`) arrive pre-oriented flat on the build plate.

- **Material**: PETG (recommended for leaf-spring fingers, button levers, and snap tongue) or PLA
- **Nozzle / Layer Height**: `0.4 mm` nozzle, `0.16 mm` or `0.20 mm` layer height
- **Supports**: **None** (100% supportless)

## Assembly Order

1. **Snap the `IPEX-4` FPC antenna onto the `ESP32-C5-MINI-1U` socket** before inserting the board.
2. **Drop the board straight down vertically into the base**: Align `RJ45` and `USB-A` over the open-top front U-slot and `USB-C` over the rear vertical drop-in chute, then lower the board straight down until the four soft corner spring fingers click lightly over the PCB corners.
3. **Slide the `47 x 10 mm` FPC antenna vertically into either side pocket** (right pocket is closest to the `ESP32-C5`) and lay the spare coax loop over the lowered inner divider wall (`3.6 mm` headroom).
4. **Close the sliding `lid`**: Lower the lid tabs into the side-rail drop-in slots and slide forward `2.4 mm` toward the Ethernet end until the rear detent tongue clicks locked.
