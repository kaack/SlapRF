# Waveshare ESP32-C5-MINI-KIT Case

Published on MakerWorld (`@oneeyefpv`): [MakerWorld #3735755](https://makerworld.com/en/models/3735755-waveshare-esp32-c5-mini-kit-u-slim-snap-case)

![Assembled case](./images/slaprf-case-waveshare-esp32-c5-mini-kit-fpc-assembled.png)

| File | Board | Size (W x L x H) |
|---|---|---|
| [slaprf-case-waveshare-esp32-c5-mini-kit-pcb.3mf](./slaprf-case-waveshare-esp32-c5-mini-kit-pcb.3mf) | **`PCB-ANT` (`-pcb`)**: ultra-compact shell tailored to `ESP32-C5-MINI-KIT` (`5.75 mm` PCB-antenna overhang, zero extra rear or under-board space) | 24.6 x 39.1 x 7.75 mm |
| [slaprf-case-waveshare-esp32-c5-mini-kit-fpc.3mf](./slaprf-case-waveshare-esp32-c5-mini-kit-fpc.3mf) | **`FPC-ANT` (`-fpc`)**: `ESP32-C5-MINI-KIT-U` with its included `OA-FW4810` 48 x 10 mm FPC sticker inside | 24.6 x 52.6 x 9.4 mm |
| [slaprf-case-waveshare-esp32-c5-mini-kit-sma.3mf](./slaprf-case-waveshare-esp32-c5-mini-kit-sma.3mf) | **`SMA-ANT` (`-sma`)**: `ESP32-C5-MINI-KIT-U` with an `IPEX -> SMA/RP-SMA` bulkhead pigtail in a reinforced rear `8.18 mm` hex tunnel + under-board coax bay | 24.6 x 54.5 x 11.35 mm |

## Features

- **No-backstop half-moon cradle**: side ledges and snap clips hold the board vertically, **3 half-round
  pegs fused into each side wall** drop into the `2.54 mm`-spaced castellated half-moon notches (`#3`,
  `#6`, `#9`) to lock the board fore-and-aft, and the rear of the cradle stays completely open so a
  `15.40 x 5.75 mm` PCB antenna extends freely into the rear bay.
- **Antenna (`-U`)**: the included `OA-FW4810` (`48 x 10 mm`) sticker antenna presses onto the flat
  floor (`2.0 mm` below the PCB, clearing its `1.10 mm` coax solder bump anywhere).
- **Front-corner buttons (`RESET` & `BOOT`)**: rear-hinged levers (`3.9 mm` wide) with D-shaped
  plunger posts (`0.55 mm` slide-safe gap above the `0.50 mm` switch caps) and `1.0 mm` `RGB` / `CHG`
  LED windows passing cleanly through the lever arms behind the posts.
- **Lid**: drop-and-slide (`2.4 mm`) with outward-angled anti-rattle spring ribs, preloaded over-the-wall rear catch, and 5-slot Jeep-style vent grille aligned directly over the ESP32-C5 metal RF/heat shield.

## Assembly

1. *(`-U` model)* Peel the `OA-FW4810` (`48 x 10 mm`) sticker antenna and press it onto the flat
   floor between the side ledges.
2. Tilt the board, seat the USB-C port into the front opening, align the side half-moon notches with
   the 3 side-wall pegs, and press the rear down past the side snap clips.
3. *(`-U` model)* Route the coax up through the open rear bay and snap it onto the `IPEX-4` (`MHF4`)
   socket. Coil spare cable in the rear bay away from the antenna pattern.
4. Lower the lid straight down `2.4 mm` behind its closed position (press the rear tab down over the
   rear wall) and slide it forward until it clicks.

## Measured board values

XY positions come from Waveshare's `21.00 x 28.50 mm` dimension drawing and straight-down `-U` cutout
(`~33 px/mm`). Heights were caliper-measured from the PCB bottom surface on a real board.

| Item | Value |
|---|---|
| PCB | 21.00 x 28.50 x 1.60 mm (11 castellated half-moons/side at 2.54 mm pitch from y = 1.55) |
| Buttons `RESET` / `BOOT` | 2.10 mm from PCB bottom (`0.50 mm` above top); centers `(3.40, 1.95)` / `(17.60, 1.95)` |
| USB-C shell | 4.80 mm from PCB bottom (`3.20 mm` above top, tallest part, sets lid height); 8.95 mm wide, overhangs 1.25 mm |
| Module metal shield | 4.00 mm from PCB bottom (`2.40 mm` above top); `x = 3.30..17.70`, `y = 13.61..27.32` |
| `IPEX-4` (`MHF4`) plug (connected) | 3.65 mm from PCB bottom (`2.05 mm` above top); center `(16.78, 26.96)` |
| `RGB` / `CHG` LEDs | `(4.25, 6.10)` / `(16.72, 6.00)` |
| Included `OA-FW4810` FPC antenna (`-U`) | 48.0 x 10.0 mm, coax solder bump 1.10 mm high |
| PCB antenna overhang (non-`-U`) | 15.40 mm wide x 5.75 mm past rear PCB edge |

X is measured from the left edge (`BAT` / `RESET` / `RGB` side) looking down at the component side
with USB-C toward you. Y is measured from the USB-C PCB edge.

Rebuild after editing `case.scad`: `cases/build.sh waveshare_esp32_c5_mini_kit`.
