# Waveshare ESP32-C5-WIFI6-KIT Case

Published on MakerWorld: **[Waveshare ESP32-C5-WIFI6-KIT Slim & SMA Snap Case (#3736027)](https://makerworld.com/en/models/3736027-waveshare-esp32-c5-wifi6-kit-slim-sma-snap-case)**

![Assembled case (SMA pigtail variant)](./images/slaprf-case-waveshare-esp32-c5-wifi6-kit-sma-assembled.png)

| File | Antenna / Variant | Size (W x L x H) |
|---|---|---|
| [slaprf-case-waveshare-esp32-c5-wifi6-kit-pcb.3mf](./slaprf-case-waveshare-esp32-c5-wifi6-kit-pcb.3mf) | **`PCB-ANT` (`-pcb`)**: slim exact-fit shell for `WROOM-1` PCB-antenna boards with zero extra rear or under-board space | 29.0 x 65.1 x 9.2 mm |
| [slaprf-case-waveshare-esp32-c5-wifi6-kit-fpc.3mf](./slaprf-case-waveshare-esp32-c5-wifi6-kit-fpc.3mf) | **`FPC-ANT` (`-fpc`)**: `-U` (`WROOM-1U`) with an under-board `U.FL` FPC sticker antenna on the flat floor | 29.0 x 67.6 x 10.8 mm |
| [slaprf-case-waveshare-esp32-c5-wifi6-kit-sma.3mf](./slaprf-case-waveshare-esp32-c5-wifi6-kit-sma.3mf) | **`SMA-ANT` (`-sma`)**: `-U` (`WROOM-1U`) with the included `U.FL -> RP-SMA / SMA` pigtail & whip antenna via a reinforced rear hex bulkhead tunnel | 29.0 x 79.0 x 11.35 mm |

## Features

- **Reinforced one-piece SMA hex bulkhead tunnel (`-sma`)**: the entire bulkhead tunnel sits **100%
  inside the base below the sliding lid** (no split clamshell hole!). Push the pigtail's `8.0 mm`
  hex flange from inside the rear bay into the snug `2.5 mm`-deep flat-top hex socket (chamfered
  entry, side gussets, `0.81 mm` continuous roof), spin the `1.95 mm` outer nut onto the `4.8 mm`
  of protruding threads (`1.20 mm` 3-perimeter compression panel wall leaves `~2.85 mm` of thread
  for the whip antenna even on short `6.0 mm` barrels), snap the `U.FL` onto the board (all with
  the lid **completely open**), and slide the lid closed or open anytime without touching the SMA
  nut or whip antenna.
- **Board cradle**: side ledges, snap clips, rear corner stops behind the mounting ears, **3
  half-round vertical pegs per side wall** indexing into the `2.54 mm`-spaced castellated half-moon
  notches (`#2`, `#8`, `#14`), and tapered lid clamp ribs.
- **Dual front USB-C openings**: clean rounded openings and outer recesses for both the native
  **`USB`** port (left: use this for SlapRF power, flashing & USB Hub) and the **`UART`** port
  (right).
- **Buttons & LEDs**: print-in-place levers over `RST` and `BOOT` (clearing the centered `GH1.25`
  battery header), `1.0 mm` windows for `RGB` (`IO27`), `PWR`, and `CHG`.
- **Lid**: drop-and-slide (`2.4 mm`) with outward-angled anti-rattle spring ribs, positive-catch over-the-wall rear detent, and 5-slot Jeep-style vent grille aligned directly over the ESP32-C5 metal RF/heat shield.

## Assembly (`-sma` variant)

1. With the lid off, push the pigtail's threaded barrel from inside the open rear bay through the
   rear hex tunnel until the `8.0 mm` hex flange seats snugly inside the hex socket.
2. Thread the outer nut onto the barrel from the outside and tighten (the internal hex tunnel
   prevents the pigtail from spinning).
3. Snap the `U.FL` plug onto the `ESP32-C5-WROOM-1U` socket, seat the front USB-C ports into the
   front bezel, align the side half-moons with the 3 side pegs, and press the board down past the
   side snap clips, looping the spare coax gently in the `12 mm` rear bay.
4. Lower the lid straight down `2.4 mm` behind its closed position (press the rear tab down onto
   the rear bulkhead top) and slide it forward until it clicks.

## Measured hardware values

XY positions come from Waveshare's `25.40 x 61.40 mm` dimension drawing (`~10.1 px/mm`). Heights
and SMA bulkhead dimensions were caliper-measured on real hardware.

| Item | Value |
|---|---|
| PCB | 25.40 x 61.40 x 1.55 mm (USB-C front faces flush with front PCB ears; 16 half-moons/side from y = 14.54) |
| `GH1.25` battery header | 6.20 mm from PCB bottom (`4.65 mm` above top, tallest part, sets lid height) |
| Module metal shield (`WROOM-1 / 1U`) | 5.00 mm from PCB bottom (`3.45 mm` above top); `x = 3.97..21.43`, `y = 34.69..54.21` |
| `U.FL` plug (connected) | 5.00 mm from PCB bottom (`3.45 mm` above top) |
| Dual USB-C shells (`USB` / `UART`) | 4.90 mm from PCB bottom (`3.35 mm` above top); centers `x = 6.325` / `19.075` (`12.75 mm` spacing) |
| Buttons `RST` / `BOOT` | 3.63 mm from PCB bottom (`2.08 mm` above top); centers `(6.20, 11.73)` / `(19.20, 11.73)` |
| LEDs `RGB` / `PWR` / `CHG` | `(12.70, 3.55)` / `(8.10, 8.38)` / `(17.30, 8.38)` |
| Included SMA pigtail bulkhead | hex flange `7.95-8.00 mm` AF x `1.85 mm` thick; barrel `Ø6.15 mm` x `6.0 mm` long; nut `1.95 mm` thick |

X is measured from the left edge (native `USB` / `RST` / `PWR` side) looking down at the component
side with the dual USB-C ports toward you. Y is measured from the front PCB/USB edge.

Rebuild after editing `case.scad`: `cases/build.sh waveshare_esp32_c5_wifi6_kit`.
