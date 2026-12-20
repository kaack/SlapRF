# SlapRF 5.8 GHz FSS 5-PCB Shield Box (`fss_pcb_shield`)

Frameless `5.8 GHz` Frequency Selective Surface (FSS) gate shield box built from five identical `62.0 x 62.0 mm` `1.6 mm` FR-4 PCBs (one standard 5-pack order) and nine supportless 3D-printed parts (`1` smooth Velcro `Flat Base`, `4` `B` Bottom Corner Caps, and `4` `T` Top Corner Caps).

- **Directional 5.8 GHz filtering**: Each `62 x 62 mm` FR-4 panel carries `34` convoluted 4-arm loop resonators (`10.0 mm` pitch, `8.0 mm` outer loop, `0.60 mm` copper trace, `170` resonators total across all 5 faces). Blocks `5.8 GHz` video signals from adjacent lanes and behind the base (`~-29 dB` per panel at `5.8 GHz`) while passing overhead `5.8 GHz` signals through the open top and letting `2.4 GHz` Bluetooth / ESP-NOW / Wi-Fi links pass through the walls (`~-1.5 dB`).
- **Supportless friction-fit assembly**:
  - `Flat Base` (`0.0 deg` overhang, `USB` marker): Stacks on top of Floor PCB #1 and holds an encased `WS C5 Zero`, `Seeed XIAO ESP32-C5`, or `WS C5 Mini Kit` timer low on the floor with double-sided Velcro while the aligned bottom `USB` opening passes the power cable.
  - `4x Bottom Corner Caps` (`B` marker on underside, `44.5 deg` self-supporting channel roof): Clamp the `(Floor PCB #1 + Flat Base)` stack horizontally and grip all 4 vertical Wall PCBs (oriented notch-up at the top rim) with internal vertical friction ribs.
  - `4x Top Corner Caps` (`T` marker on top face, printed upside-down for `19.3 deg` max overhang): Lock the top corners of all 4 vertical Wall PCBs together.

## Files

- `slaprf-fss-pcb-frame.3mf`: 9-object multi-part build plate ready for Bambu Studio / OrcaSlicer / PrusaSlicer (`PLA` or `PETG`, `0.20 mm` layers, **no supports**).
- `pcb/jlcpcb-slaprf-fss-5g8-panel.zip`: Ready-to-order RS-274X Gerber + Excellon drill archive (`2` layers, `62 x 62 mm`, `1.6 mm` FR-4, `1 oz` Cu, `Qty = 5`).
- `pcb/slaprf-fss-5g8-panel.kicad_pcb` & `pcb/generate_pcb.py`: Native KiCad PCB file and deterministic Python generator.
- `fss_pcb_frame.scad` & `build.sh`: Parametric OpenSCAD source and automated interference + overhang verification build script.

## Rebuild and Verify

```bash
bash cases/fss_pcb_shield/build.sh
```
