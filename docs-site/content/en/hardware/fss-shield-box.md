---
title: 5.8 GHz FSS Shield Box
description: "Build a 5-PCB Frequency Selective Surface gate box that blocks indoor 5.8 GHz wall reflections while passing 2.4 GHz Wi-Fi, Bluetooth, and ExpressLRS OSD links."
weight: 7
aliases:
  - /hardware/fss-shield-cage/
---

The `5.8 GHz` Frequency Selective Surface (FSS) Shield Box puts directional radio blinders around your gate timer. Five identical `62 x 62 mm` PCBs block stray `5.8 GHz` video reflections from the sides and floor while letting overhead `5.8 GHz` gate passes enter through the open top and letting `2.4 GHz` wireless links pass straight through the walls.

{{< themed-image light="images/fss-shield-principle.jpg" dark="images/fss-shield-principle-dark.jpg" alt="How the 5.8 GHz FSS 5-PCB Shield Box Filters Signals" >}}

## Why Not Use Metal Foil?

Each `ESP32-C5` timer shares one radio path for both `5.8 GHz` lap timing and `2.4 GHz` wireless data. Wrapping a timer in aluminum or copper foil blocks side `5.8 GHz` reflections, but it also blocks `2.4 GHz` Wi-Fi, Bluetooth, ESP-NOW, and ExpressLRS Backpack OSD packets.

| Setup | `5.8 GHz` From Above (Gate) | `5.8 GHz` From Sides & Floor | `2.4 GHz` Wireless Links |
| :--- | :--- | :--- | :--- |
| Standard Case Only | Passes | Passes (picks up wall echoes and nearby lanes) | Passes |
| Solid Metal Foil | Passes | Blocked | **Blocked** (drops Wi-Fi, BLE, and OSD) |
| **5.8 GHz FSS Shield Box** | **Passes (`+3.2 dB` floor boost)** | **Attenuated (`~5 to 8 dB`)** | **Passes** |

Each `62 x 62 mm` FR-4 panel carries `34` etched copper loop resonators tuned to `5.8 GHz` (`170` resonators across the five panels). At `5.8 GHz`, the loops resonate and reflect video energy away from the interior. At `2.4 GHz`, the loops are electrically small and let data packets pass through with negligible loss.

## Measured Indoor Flight Results (`~8 dB` Gain)

{{< themed-image light="images/fss-measured-passes.jpg" dark="images/fss-measured-passes-dark.jpg" alt="Measured Indoor Gate Passes Without vs With the 5-PCB FSS Shield Box" >}}

We tested the assembled 5-PCB box indoors across back-to-back flight packs using the same `XIAO ESP32-C5` timer, flat `FPC` antenna, track layout, and `0%` RF sensitivity (`-76.7 dBm` Enter threshold):

| Measurement | Without FSS Box | With Tuned 5-PCB FSS Box | Measured Change |
| :--- | :--- | :--- | :--- |
| **Overhead Gate Peak** | `-69.6 dBm` | **`-66.4 dBm`** | **`+3.2 dB` stronger** (bottom FSS floor reflects upward) |
| **Room Background Floor** | `-81.6 dBm` | **`-86.9 dBm`** (hits `-89 dBm` floor) | **`-5.3 dB` quieter** (`~70%` of room echo power blocked) |
| **Gate-to-Room Contrast** | `12.0 dB` (distance alone) | **`20.5 dB`** (`12.0 + 8.5 dB`) | **`+8.5 dB` (`~86%` power contrast gain)** |
| **Direct Panel Blocking (Covered-Top Test)** | `-66.4 dBm` (open top) | **`-73.7 dBm`** (6th panel on top) | **`-7.3 dB` attenuation** (`~81%` of `5.8 GHz` power blocked) |
| **Worst Off-Gate Wall Echo** | `-69.4 dBm` (false trigger above Enter) | **Stayed below `-76.7 dBm` Enter** | **`0` false triggers** across `12` consecutive indoor laps |

Why does a real `62 mm` open-top box measure `5 to 8 dB` of attenuation instead of ideal infinite-wall simulation numbers? On a compact open-top box, `5.8 GHz` waves still diffract slightly over the top rim and reflect downward off indoor ceilings. Even so, combining `-5.3 dB` of side-wall suppression with `+3.2 dB` of upward floor reflection adds **`+8.5 dB`** (`~7x` power separation) on top of natural distance falloff, turning noisy indoor traces into sharp, single-peak gate passes while `100 Hz` Wi-Fi telemetry and ExpressLRS Goggles OSD stream without drops.

## Interactive 3D Model & Downloads

Drag to rotate the assembled 5-PCB box, switch between **Assembled**, **Exploded**, and **Print Plate**, or click **3D Frame**, **5 FSS PCBs**, and **Timer** to inspect the interior in X-ray view. Use the buttons in the bottom-right corner to download both the 3D-printable corner frame (`.3mf`) and the PCB fabrication archive (`Gerber .zip`):

{{< case-viewer title="5.8 GHz FSS 5-PCB Shield Box" model="models/slaprf-fss-pcb-frame.3mf" gerber="models/jlcpcb-slaprf-fss-5g8-panel.zip" >}}

## What You Need

| Item | Quantity | Notes & Settings |
| :--- | :--- | :--- |
| **FSS PCB 5-Pack** | `1` pack (`5` identical `62 x 62 mm` boards) | Upload [`jlcpcb-slaprf-fss-5g8-panel.zip`](/docs/models/jlcpcb-slaprf-fss-5g8-panel.zip) to JLCPCB or any PCB fab: `2 Layers`, `1.6 mm` FR-4 thickness, `1 oz` copper weight, `HASL` finish, `Qty = 5`. One standard promotional 5-pack builds one complete box (`1` floor + `4` walls). |
| **3D-Printed Frame** | `1` plate (`9` parts, `~22 g`) | Print [`slaprf-fss-pcb-frame.3mf`](/docs/models/slaprf-fss-pcb-frame.3mf) in `PLA` or `PETG` at `0.20 mm` layer height, `15%` infill, **no supports**. Includes `1` `Flat Base` (`USB`), `4` Bottom Corner Caps (`B`), and `4` Top Corner Caps (`T`). |
| **Double-Sided Velcro** | `1` short strip (`~20 x 30 mm`) | Secures an encased **WS C5 Zero**, **XIAO ESP32-C5**, or **WS C5 Mini Kit** timer flat onto the `Flat Base` (longer `WS C5 Pico` and `WS C5 WiFi6 Kit` boards do not fit inside the `62 x 62 mm` bay). |

## Assembly Steps

{{< themed-image light="images/fss-shield-assembly-steps.jpg" dark="images/fss-shield-assembly-steps-dark.jpg" alt="3-Step 5.8 GHz FSS 5-PCB Shield Box Assembly" >}}

Every printed piece carries a debossed alignment mark (`USB` on the `Flat Base`, `B` on the underside of the four Bottom Corner Caps, and `T` on the top face of the four Top Corner Caps). No screws, glue, or tools are required:

1. **Print the frame**: Print `slaprf-fss-pcb-frame.3mf` in `PLA` or `PETG` with no supports. All nine parts load pre-oriented flat on the build plate.
2. **Lock the floor stack into the `B` corner caps**: Place the printed `Flat Base` (`USB` label facing up) directly on top of one FSS PCB (`Floor PCB #1`) so their `USB` edge cutouts line up. Slide the four **`B`** Bottom Corner Caps horizontally onto the four corners until friction ribs grip the stacked pair.
3. **Mount the timer low on the floor**: Attach your encased timer and antenna flat against the center of the `Flat Base` with double-sided Velcro. Route your `USB-C` power cable out through the aligned bottom `USB` cutout.
4. **Insert all four Wall PCBs notch-up**: Slide the remaining four FSS PCBs down into the vertical slots of the **`B`** corner caps with **all four notches facing up** at the top rim.
5. **Press on the `T` top caps**: Press the four **`T`** Top Corner Caps down onto the top corners to lock all four walls into a rigid cube.

## Placement Rules That Matter Most

Indoor flight testing showed two setup details make the biggest difference in real attenuation:

- **Keep the timer and antenna flat on the floor**: Do not stand an antenna vertically up toward the open top rim. Mounting the timer and antenna flat on the `Flat Base` keeps the antenna deep in the shadow of all four `62 mm` FSS walls and lets the bottom Floor PCB reflect upward gain (`+3.2 dB`) straight into the gate.
- **Orient all four side walls with their notches facing up**: Each `62 x 62 mm` panel has one `13.4 x 8.2 mm` edge cutout so all five panels share a single identical PCB design. Only the bottom floor stack uses that cutout to pass the `USB-C` cable under the front wall. Inserting all four vertical side walls with their notches at the top rim eliminates low-level side gaps around the antenna.
- **Keep external batteries outside the box**: Place your USB power bank outside the FSS box on the ground so the metal battery cells do not sit above or next to the timer antenna.

## Reference

The convoluted four-arm square loop resonator geometry is adapted from Frequency Selective Surface research on `1.6 mm` FR-4 substrates (see T.Y. Hong et al., *"Study of 5.8 GHz Band-Stop Frequency Selective Surface (FSS)"*, *International Journal of Integrated Engineering*, Vol. 11, No. 4, pp. 244-251, 2019, [DOI: 10.30880/ijie.2019.11.04.028](https://doi.org/10.30880/ijie.2019.11.04.028)).
