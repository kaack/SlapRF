# Waveshare ESP32-C5-Zero Case

![Assembled case (FPC antenna)](./images/slaprf-case-waveshare-esp32-c5-zero-fpc-assembled.png)

| File | Antenna | Size (W x L x H) |
|---|---|---|
| [slaprf-case-waveshare-esp32-c5-zero.3mf](./slaprf-case-waveshare-esp32-c5-zero.3mf) | **Onboard ceramic** (IPEX-1 socket empty) | 21.6 x 33.4 x 7.0 mm |
| [slaprf-case-waveshare-esp32-c5-zero-fpc.3mf](./slaprf-case-waveshare-esp32-c5-zero-fpc.3mf) | **External IPEX-1 FPC sticker** inside the case, under the board | 21.6 x 52.2 x 9.0 mm |

> [!WARNING]
> The XY positions come from the Waveshare dimension drawing. The heights are estimates until they
> are caliper-measured on a real board (see the table below). Print the lid first and check it on
> your board before you print the base.

The C5-Zero does not include an FPC antenna. Buy a 2.4 / 5 GHz dual-band `IPEX-1` (`U.FL`, `MHF1`)
sticker antenna separately. The `-fpc` case fits stickers up to **48 x 13 mm** (most common ones are
41-48 x 10-13 mm). In **Flasher**, select **External U.FL / IPEX** only when the antenna is plugged in.

## Features

- **Board cradle**: cantilever ledges from the side walls with 45° undersides (supportless), snap
  nubs, the USB-C opening holds the front, rear stop blocks at the board corners. Ribs under the lid
  press lightly on the side edge pads.
- **Antenna (`-fpc`)**: the sticker goes on the flat floor, about 2.0 mm under the PCB, and continues
  into the open rear bay. The coax bends down behind the board through a 3.5 mm or larger gap.
- **Antenna (ceramic)**: the board sits directly on the floor. Only the plastic lid covers the
  ceramic antenna at the rear corner.
- **Lid**: drop-and-slide (2.4 mm) with the over-the-wall rear catch. Press the rear down while you
  lower it, then slide it forward until it clicks. The closed lid has no play. To open, push the grip
  grooves on the tongue backward.
- **Buttons**: print-in-place levers with posts over RESET (R) and BOOT (B). Both buttons sit at the
  USB-C edge and the RGB LED sits right behind R, so the levers run sideways and hinge toward the
  board centre.
- **LED window** (1.2 mm) over the RGB status LED.
- **Vent grille**: 5 Jeep-style slots between the front features and the push tab.
- **USB-C**: rounded opening with an outer recess, so the plug seats fully.

## Assembly

1. `-fpc` only: peel the sticker and press it flat on the floor, centred side to side, with the
   coax end toward the rear bay.
2. Tilt the board, put the USB-C end into the front opening first, then press the rear down past the
   side clips.
3. `-fpc` only: route the coax from the rear bay up behind the board and plug it into the `IPEX-1`
   socket. Keep spare cable on top of the board, at least 5 mm from the antenna pattern.
4. Lower the lid straight down 2.4 mm behind its closed position and slide it forward until it clicks.

## Board values

XY positions come from the Waveshare dimension drawing (docs.waveshare.com/ESP32-C5-Zero), +/-0.3 mm.
Heights are **estimates** that still need caliper measurements on a real board.

| Item | Value | Source |
|---|---|---|
| PCB | 18.0 x 28.0 x 1.2 mm | drawing, thickness est. |
| USB-C shell | 8.94 wide, extends 1.5 mm past the PCB edge, top 3.2 mm above the PCB top (tallest part, sets the lid height) | drawing, height est. |
| Buttons R / B | centres (3.11, 1.75) / (15.11, 1.75), cap top 1.5 mm above the PCB top | drawing, height est. |
| RGB LED | centre (3.11, 5.20) | drawing |
| Module shield | x 2.55-15.45, y 7.91-20.44, 2.6 mm high | drawing, height est. |
| IPEX-1 socket | centre (13.33, 25.84); plug top with cable 2.5 mm above the PCB top | drawing, height est. |
| Ceramic antenna | x 3.11-7.11, y 25.95-27.68 | drawing |
| FPC sticker (`-fpc`) | up to 48 x 13 mm, coax 1.13 mm | common Amazon parts |

X is measured from the left edge (TX / RX pin side, R button side), looking down with the USB-C
toward you. Y is measured from the USB-C edge.

Rebuild after you edit `case.scad`: `cases/build.sh waveshare_esp32_c5_zero`.
