# Seeed Studio XIAO ESP32-C5 Case

Published on MakerWorld (`@oneeyefpv`): [MakerWorld #3735418](https://makerworld.com/en/models/3735418-seeed-studio-xiao-esp32-c5-slim-snap-case)

![Assembled case](./images/slaprf-case-seeed-xiao-esp32c5-fpc-assembled.png)

| File | Board | Size (W x L x H) |
|---|---|---|
| [slaprf-case-seeed-xiao-esp32c5-fpc.3mf](./slaprf-case-seeed-xiao-esp32c5-fpc.3mf) | **XIAO ESP32-C5 (`-fpc`)** with the included 40 x 20 mm U.FL FPC antenna inside the case | 23.8 x 44.8 x 9.7 mm |
| [slaprf-case-seeed-xiao-esp32c5-sma.3mf](./slaprf-case-seeed-xiao-esp32c5-sma.3mf) | **XIAO ESP32-C5 (`-sma`)** with a `U.FL -> SMA/RP-SMA` bulkhead pigtail in a reinforced rear `8.18 mm` hex tunnel + under-board coax bay | 23.8 x 46.7 x 11.35 mm |

The included antenna is larger than the 21 x 17.8 mm board, so it sets the case width and length.
The board sits at the front. The antenna runs under it and continues into an open rear bay, where
its raised feed joint and the coax have room.

## Features

- **Board cradle**: cantilever ledges from the side walls with 45° undersides (supportless, and the
  antenna edges slide under them), pocket walls with snap clips, the USB-C opening holds the front,
  rear stop blocks at the board corners. Ribs under the lid press lightly on the front edge pads.
- **Antenna**: the 40 x 20 mm sticker goes on the flat floor, about 2.6 mm under the PCB. Put the
  raised feed joint (1.35 mm) at the rear, outside the board footprint.
- **Lid**: drop-and-slide (2.4 mm) with the over-the-wall rear catch. Press the rear down while
  you lower it, slide forward until it clicks. The ridge stays pressed against the rear wall corner, so the closed lid has no play. To open,
  push the grip grooves on the tongue backward.
- **Buttons**: print-in-place levers with posts over BOOT (B) and RESET (R). The buttons sit at the
  rear board edge, so the levers hinge toward the front.
- **LED windows** (1.0 mm): L (status) and C (charge), beside the USB-C port. The lid overlaps the
  inner part of the front wall so these windows are not at the lid edge.
- **Vent grille**: 5 Jeep-style slots positioned directly over the ESP32-C5 metal RF/heat shield (between the front LEDs and the front-hinged button levers).
- **USB-C**: rounded opening. The 2.5 mm shell overhang ends about flush with the 2.4 mm front wall.

## Assembly

1. Peel the antenna and stick it flat on the floor, centred side to side, feed joint toward the rear.
2. Tilt the board, put the USB-C end into the front opening first, then press the rear down past
   the side clips.
3. Route the coax from the feed joint up through the rear bay to the U.FL connector and plug it in.
   Coil any spare cable in the rear bay, away from the antenna pattern.
4. Lower the lid straight down 2.4 mm behind its closed position and slide it forward until it clicks.

## Measured board values

Positions come from Seeed's top-view product photo, scaled to the 21.0 x 17.8 mm outline. Heights
were caliper-measured from the PCB bottom surface on a real board.

| Item | Value |
|---|---|
| PCB | 21.0 x 17.8 x 1.1 mm |
| Buttons BOOT / RESET top | 2.75 mm from the PCB bottom; centres (4.4, 19.65) / (13.1, 19.65) |
| Metal shield top | 3.0 mm from the PCB bottom |
| U.FL plug top (cable attached) | 3.6 mm from the PCB bottom; centre (8.8, 19.4) |
| USB-C shell top | 4.5 mm from the PCB bottom (tallest part, sets the lid height); extends 2.5 mm past the PCB edge |
| LEDs L / C | (3.0, 1.0) / (14.7, 1.0) |
| FPC antenna | 40 x 20 mm, feed joint 1.35 mm high, coax 1.1 mm |

X is measured from the left edge (L LED side), looking down with the USB-C toward you. Y is
measured from the USB-C edge.

Rebuild after you edit `case.scad`: `cases/build.sh seeed_xiao_esp32c5`.
