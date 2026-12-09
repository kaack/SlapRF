# Waveshare ESP32-S3-ETH (+ PoE Module B) + Seeed XIAO ESP32-C5 Two-Piece Case

Two-piece supportless 100% left-right symmetric snap-together enclosure (`31.48 x 78.09 x 25.75 mm` outer dimensions; **2 parts total: `base` + sliding `lid`**) with both board snap cradles and dual side-wall FPC antenna pockets molded directly into the `base`:
- **Lower Cradle (`ESP32-S3-ETH + PoE Module B`)**: Centered `21.48 mm` wide × `73.28 mm` long bay (`0.24 mm` per side) with symmetric free-standing compliant leaf-spring snap fingers cut into **both** the left and right `1.20 mm` inner divider walls (flexing outward into `2.20 mm` air pockets behind both walls) so both sides of the S3 flex and click home symmetrically. Places the `microSD` card slot right against a recessed `1.30 mm` thin rear bezel, and uses symmetric single-ended `0.85 mm` outer-wall cantilever button levers with long monolithic T-pegs centered vertically at `z = 2.85 mm` on both `BOOT` and `RESET`.
- **Upper Rear Cradle (`Seeed Studio XIAO ESP32-C5`)**: Molded directly into the upper rear walls of `base` with 100% mirrored full-length left and right pocket walls, `45°` supportless ledges, front corner stops, and four symmetric opposing snap nubs so the XIAO locks dead-straight on the box centerline (`out_w / 2`) with its `USB-C` aligned out the upper rear wall (below a `2.05 mm` structural bridge) and its `BOOT` / `RESET` buttons under the symmetric lid's U-slot cantilever levers.
- **Symmetric Left & Right Side-Wall FPC Antenna Pockets (`-X` and `+X` sides)**: Identical `41.40 x 2.20 x 22.95 mm` vertical slots on both side walls isolated from the center electronics bay by `1.20 mm` internal divider walls whose rear tops stop flush with the XIAO cradle (`z = 19.50 mm`), leaving `4.65 mm` of open headroom below the sliding lid (`rb = 24.15 mm`) so the `40 x 20 mm` FPC antenna can be installed on either side.

## Caliper Measurements (`2026-12`)

| Feature | Measured Value |
| :--- | :--- |
| `ESP32-S3-ETH` PCB (`L x W x T`) | `72.80 x 21.00 x 1.50 mm` |
| `RJ45` jack (`W`, height from S3 bottom) | `16.30 mm` wide, `14.80 mm` (`13.30 mm` above S3 top) |
| `RJ45` top to S3 `USB-C` bottom | `18.00 mm` (`3.20 mm` S3 `USB-C` height below S3 bottom) |
| S3 `BOOT` & `RESET` buttons | `4.80 mm` from S3 top (`3.30 mm` below S3 bottom), `21.25 mm` tip-to-tip span |
| S3 `microSD` metal cage | `4.80 mm` from S3 top (`3.30 mm` below S3 bottom), centered `11.0 mm` card path |
| `PoE Module (B)` (`L x W`, top height) | `36.00 x 21.00 mm`, `18.90 mm` from S3 bottom (`17.40 mm` above S3 top) |
| Open rear tail behind `PoE Module (B)` & MIPI | `21.50 mm` |
| Soldered S3-to-XIAO wires on S3 rear tail | `2.00 mm` from S3 bottom (`9.50+ mm` clear space below XIAO cradle) |
| `Seeed XIAO ESP32-C5` (`L x W x T`) | `21.00 x 17.80 x 1.10 mm` (`USB-C` `3.40 mm` tall, `2.50 mm` overhang) |
| Included U.FL FPC antenna | `40.00 x 20.00 mm`, `1.13 mm` coax |

## Print Settings (Bambu Studio / OrcaSlicer)

MakerWorld model page: [ESP32-S3-ETH PoE + XIAO ESP32-C5 FPV Timer Case](https://makerworld.com/en/models/3781330-esp32-s3-eth-poe-xiao-esp32-c5-fpv-timer-case)

Open [custom-case-s3-poe-xiao-c5-fpc.3mf](./custom-case-s3-poe-xiao-c5-fpc.3mf): both parts (`base` and `lid`) arrive pre-oriented flat on the build plate.

- **Material**: PETG (recommended for snap nubs and button levers) or PLA
- **Nozzle / Layer Height**: `0.4 mm` nozzle, `0.16 mm` or `0.20 mm` layer height
- **Supports**: **None** (100% supportless)

## Assembly Order

1. **Snap in the `ESP32-S3-ETH + PoE Module (B)`**: Tuck the rear tail of the S3 under the upper XIAO cradle against the rear stop, lower the front onto the lower snap ramps (it perches flat between the snug `21.30 mm` walls), and press straight down until it clicks into place.
2. **Snap in the `XIAO ESP32-C5` & FPC antenna**: Insert the XIAO `USB-C` backward into the upper rear wall opening and press the front of the XIAO down past the upper snap nubs. Slide the `40 x 20 mm` FPC antenna vertically into the side-wall slot and lay the coax over the divider saddle.
3. **Close the sliding `lid`**: Lower the lid tabs into the side rail drop-in slots and slide forward `2.4 mm` until the rear detent tongue clicks locked.
