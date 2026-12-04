# Waveshare ESP32-C5-Pico / ESP32-C5-Pico-U Case

Published on MakerWorld (`@oneeyefpv`): [MakerWorld #3735171](https://makerworld.com/en/models/3735171-waveshare-esp32-c5-pico-c5-pico-u-slim-snap-case)

![Assembled case (Pico-U)](./images/slaprf-case-waveshare-esp32-c5-pico-fpc-assembled.png)

| File | Board | Size (W x L x H) |
|---|---|---|
| [slaprf-case-waveshare-esp32-c5-pico-fpc.3mf](./slaprf-case-waveshare-esp32-c5-pico-fpc.3mf) | **ESP32-C5-Pico-U (`-fpc`)**: IPEX connector, FPC sticker antenna inside the case under the PCB | 24.6 x 58.3 x 10.9 mm |
| [slaprf-case-waveshare-esp32-c5-pico-pcb.3mf](./slaprf-case-waveshare-esp32-c5-pico-pcb.3mf) | **ESP32-C5-Pico (`-pcb`)**: module PCB antenna that extends 5.85 mm past the board end | 24.6 x 61.15 x 9.5 mm |
| [slaprf-case-waveshare-esp32-c5-pico-sma.3mf](./slaprf-case-waveshare-esp32-c5-pico-sma.3mf) | **ESP32-C5-Pico-U (`-sma`)**: `IPEX -> SMA/RP-SMA` bulkhead pigtail in a reinforced rear `8.18 mm` hex tunnel + under-board coax bay | 24.6 x 71.7 x 11.35 mm |

## Features

- **Board cradle**: side ledges under the edge pads, wedge snap clips, the USB-C opening holds the
  front, solid rear stop blocks. Ribs under the lid press lightly on the edge pads.
- **Antenna (Pico-U)**: the 47.5 x 10 mm sticker antenna sticks onto the flat floor about
  1.8 mm under the PCB. The coax bends down through a 3.5 mm gap behind the module.
- **Lid**: lower it straight down 2.4 mm behind its closed position (press the rear down so the
  tongue flexes over the rear wall), then slide it forward. The tongue's 0.8 mm ridge crosses the
  rear wall and clicks down behind its inner face. The ridge stays pressed against the rear wall corner, so the closed lid has no play. To open,
  push the grip grooves backward firmly.
- **Buttons**: print-in-place levers with posts over RESET and BOOT.
- **LED windows** (1.0 mm): CHG, PWR, RGB (IO27), WARN.
- **Vent grille**: 5 Jeep-style slots aligned over the ESP32-C5 metal RF/heat shield.
- **USB-C**: rounded opening with an outer recess, so the plug seats fully.

## Assembly

1. Peel the sticker antenna and press it onto the flat bottom floor.
2. Route the coax up through the rear gap and plug it into the module IPEX connector. Coil the
   spare cable on top of the board, not next to the antenna (antenna makers recommend keeping
   the coax at least 5 mm from the antenna pattern).
3. Tilt the board, put the USB-C end into the front opening first, then press the rear down past
   the side clips.
4. Lower the lid straight down 2.4 mm behind its closed position and slide it forward until it clicks.

## Measured board values

Positions come from the Waveshare dimension drawing (docs.waveshare.com/ESP32-C5-Pico). Heights
were caliper-measured from the PCB bottom surface on a real board.

| Item | Value |
|---|---|
| PCB | 51.0 x 21.0 x 1.5 mm |
| Buttons (RESET / BOOT) top | 4.0 mm from the PCB bottom; centers (6.5, 20.7) / (14.4, 20.7) |
| GH1.25 battery header top (tallest part) | 6.3 mm from the PCB bottom; the lid underside grazes it |
| USB-C shell | 4.5 mm from the PCB bottom, extends 1.3 mm past the PCB edge, 8.95 mm wide |
| IPEX plug top / module shield top | 3.5 / 3.7 mm from the PCB bottom |
| FPC antenna / coax | 47.5 x 10 mm / 0.8 mm diameter |

X is measured from the VBUS pin edge, Y from the USB-C edge.

Rebuild after you edit `case.scad`: `cases/build.sh waveshare_esp32_c5_pico`.
