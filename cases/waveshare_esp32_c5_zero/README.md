# Waveshare ESP32-C5-Zero Case

Published on MakerWorld (`@oneeyefpv`): [MakerWorld #3735549](https://makerworld.com/en/models/3735549-waveshare-esp32-c5-zero-slim-snap-case)

![Assembled case](./images/slaprf-case-waveshare-esp32-c5-zero-fpc-assembled.png)

| File | Antenna | Size (W x L x H) |
|---|---|---|
| [slaprf-case-waveshare-esp32-c5-zero-ceramic.3mf](./slaprf-case-waveshare-esp32-c5-zero-ceramic.3mf) | **`CERAMIC` (`-ceramic`)**: ultra-slim shell for the onboard `2.4 / 5 GHz` ceramic antenna (flat single-sided PCB rests directly on the `1.0 mm` floor with zero under-board gap) | 21.6 x 35.0 x 7.5 mm |
| [slaprf-case-waveshare-esp32-c5-zero-fpc.3mf](./slaprf-case-waveshare-esp32-c5-zero-fpc.3mf) | **`FPC-ANT` (`-fpc`)**: external `IPEX-1` (`U.FL`) 40 x 20 mm FPC sticker antenna in a `2.4 mm` under-board bay | 23.8 x 44.8 x 9.9 mm |
| [slaprf-case-waveshare-esp32-c5-zero-sma.3mf](./slaprf-case-waveshare-esp32-c5-zero-sma.3mf) | **`SMA-ANT` (`-sma`)**: `IPEX-1` (`U.FL`) -> `SMA/RP-SMA` bulkhead pigtail in a reinforced rear `8.18 mm` hex tunnel + under-board coax bay | 23.8 x 51.0 x 11.35 mm |

One unified enclosure supports both antenna modes so you only ever download and print one model:
- **External `IPEX-1` (`U.FL`) FPC sticker antenna** (recommended for track range): stick the 40 x 20 mm
  antenna onto the flat floor under the board and select **External U.FL / IPEX** in **Flasher**.
- **Onboard ceramic antenna** (bench / short range): leave the floor empty and select **Onboard ceramic**
  in **Flasher**.

## Features

- **Board cradle**: 45° cantilever ledges from the side walls (prints without supports, and the
  40 x 20 mm antenna slides underneath), pocket walls with snap clips, flush USB-C front opening,
  rear corner stops clear of both the `IPEX-1` socket and ceramic antenna, and tapered lid clamp ribs.
- **Fragile front-corner buttons (`R` & `B`)**: rear-hinged levers with **D-shaped plunger posts**
  (flat on the inner face toward the USB-C shell with ~1.0 mm clearance so they never touch or
  scrape the port, flared cone on the outer sides for strength) and a `0.55 mm` slide-safe gap so
  FDM layer tolerance never catches or knocks off the tiny switches when sliding the lid.
- **RGB LED window** (`1.0 mm`): aligned over the `WS2812` status LED just behind `RESET`, passing
  cleanly through the `RESET` lever arm behind its plunger post.
- **Lid**: drop-and-slide (`2.4 mm`) with the preloaded over-the-wall rear catch (zero fore/aft
  play) and thumb grip grooves on the rear push tab.
- **Vent grille**: 5 Jeep-style slots aligned directly over the ESP32-C5 metal RF/heat shield.

## Assembly

1. *(External FPC antenna only)* Peel the 40 x 20 mm sticker antenna and press it onto the flat
   bottom floor, centered side to side, with the coax solder joint in the open rear bay.
2. Tilt the board, put the USB-C end into the front opening first, then press the rear down past
   the side snap clips.
3. *(External FPC antenna only)* Route the coax up behind the board and snap it onto the `IPEX-1`
   socket. Coil any spare cable in the open rear bay away from the antenna pattern.
4. Lower the lid straight down `2.4 mm` behind its closed position (press the rear tab down over the
   rear wall) and slide it forward until it clicks.

## Measured board values

XY positions come from Waveshare's orthographic dimension drawing (`docs.waveshare.com/ESP32-C5-Zero`,
calibrated on `18.00 x 28.00 mm`). Heights were caliper-measured from the PCB bottom surface on a
real board.

| Item | Value |
|---|---|
| PCB | 18.0 x 28.0 x 1.65 mm |
| Buttons `RESET` (`R`) / `BOOT` (`B`) | 2.45 mm from PCB bottom (`0.80 mm` above top); centers `(2.80, 1.75)` / `(15.20, 1.75)` |
| USB-C shell | 4.90 mm from PCB bottom (`3.25 mm` above top, tallest part, sets lid height); 8.95 mm wide, overhangs 1.95 mm |
| Module metal shield | 3.15 mm from PCB bottom (`1.50 mm` above top); `x = 2.80..15.20`, `y = 7.71..20.55` |
| `IPEX-1` (`U.FL`) plug (connected) | 3.50 mm from PCB bottom (`1.85 mm` above top); center `(13.60, 25.93)` |
| RGB status LED | center `(2.70, 5.28)` |
| Onboard ceramic antenna | `x = 3.73..7.73`, `y = 26.19..27.68` |
| Optional FPC sticker antenna | up to 40 x 20 mm on flat floor (`2.4 mm` below PCB bottom) |

X is measured from the left edge (`TX` / `RX` / `RESET` / `RGB` side) looking down at the component
side with USB-C toward you. Y is measured from the USB-C PCB edge.

Rebuild after editing `case.scad`: `cases/build.sh waveshare_esp32_c5_zero`.
