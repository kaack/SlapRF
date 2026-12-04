---
name: device-case-design
description: >-
  Design compact 3D-printable enclosures for dev boards and gadgets (SlapRF timers, ESP32 boards,
  any PCB) in parametric OpenSCAD: source orthographic vendor drawings, convert pixels to mm,
  caliper-measure component heights, then build a drop-in PCB cradle, drop-and-slide snap lid,
  print-in-place push-button levers, LED windows, flush USB-C opening and an internal antenna bay.
  Verify with automated interference checks and export STL + multi-object 3MF for Bambu Studio /
  OrcaSlicer. Activate whenever designing, revising, or printing a case or enclosure for a device.
---

# Device Case Design (OpenSCAD -> Bambu Studio)

A repeatable recipe for a slim, supportless, two-part case: **base** (cradle) + **sliding lid**
(buttons, LED windows, snap detent). All cases live in the repo under [`cases/`](../../../cases/README.md),
one directory per board (`cases/<board_id>/case.scad` + `variants.tsv` + generated `.3mf` and
`images/`). The reference implementation is
[cases/waveshare_esp32_c5_pico/case.scad](../../../cases/waveshare_esp32_c5_pico/case.scad).
Copy it as the starting point for a new device and change only the parameter block.

Reusable tools (never rewrite these as throwaway scripts):

| Script | Purpose |
|---|---|
| [scripts/photo_to_mm.py](./scripts/photo_to_mm.py) | `grid` overlay to read pixel coordinates; `ortho` pixel -> mm on a drawing; `persp` 4-point homography for angled photos |
| [scripts/check_case.sh](./scripts/check_case.sh) | 5 interference checks (lid drop / closed vs base and vs components, base vs components) |
| [scripts/export_case.sh](./scripts/export_case.sh) | STL (base, lid, both) + 4 preview PNGs + 3MF in one command |
| [scripts/stl_to_3mf.py](./scripts/stl_to_3mf.py) | Pack STLs into one multi-object 3MF laid out on a 256 mm plate |

---

## 0. Tooling

```bash
sudo apt install -y openscad          # 2021.01+ (CLI + GUI); Pillow is needed for photo_to_mm.py
openscad --info | grep lib3mf         # optional native 3MF; stl_to_3mf.py does not need it
QT_QPA_PLATFORM=xcb openscad case.scad   # open GUI; on Wayland plain launch gives "GLEW Error" + blank view
```

In the GUI: **F5** preview (colored mockup), **F6** full render, **Window -> Customizer** to switch
`part` / `variant` and tweak parameters live. Enable **Design -> Automatic Reload and Preview** when
the agent edits the file while the user watches.

---

## 1. Identify the exact hardware variant

Ask the user for the exact product name and check the physical board. Variants change the case:
`-U` = external IPEX/U.FL antenna (no PCB antenna overhang, needs coax routing and an antenna bay),
plain = PCB antenna that may overhang the board end (5.85 mm on ESP32-C5-Pico). Support both with
a `variant` parameter instead of separate files.

## 2. Get orthographic reference images (XY positions)

Preference order: **dimensioned top-view drawing** > straight top-view photo > angled product photo.

1. **Vendor docs sites** usually host a `*-size*` / `*-dimension*` drawing and an onboard-resources
   (`*-de*`) callout image. Waveshare example: find the page in `https://docs.waveshare.com/sitemap.xml`,
   fetch `https://docs.waveshare.com/<Board>`, grep `src=/assets/images/...webp`.
2. **Vendor GitHub org** (`api.github.com/repos/<org>/<board>/git/trees/HEAD?recursive=1`): schematics
   (`schematic/*.pdf`), sometimes DXF/STEP.
3. If a shop or vendor page returns a Cloudflare "Just a moment..." / human-verification page, **stop
   using that source**. Never try to bypass it; use another source or ask the user for photos.
4. Angled photos are a last resort (see `persp` below). Their error is about +/-0.5-1 mm, which is
   enough to miss a 2 mm LED.

## 3. Convert pixels to board millimetres

Define the board frame once and use it everywhere: **X from one named long edge (for example the
VBUS pin edge), Y from the USB-C edge, top side up, viewed from above**. Write this frame in the
`.scad` header. Check mirroring: a bottom-view photo is mirrored relative to the top view.

```bash
S=.agents/skills/device-case-design/scripts
# 1. Find calibration lines (dimension extension lines are 1 px dark columns/rows) and read features:
python3 $S/photo_to_mm.py grid size.png --crop 140 90 520 330 --zoom 4 -o grid.png   # then view grid.png
# 2. Board drawn lengthwise (USB at left, 51 mm wide in image): image X -> board Y, so use --swap
python3 $S/photo_to_mm.py ortho --x0 151 --x1 664 --len 51 --y0 102 --y1 315 --wid 21 --swap \
    --pt reset=360,167.5 --pt boot=360,247.5 --pt rgb=257,208.75 --pt chg=204.5,143
# 3. Angled photo only: 4 known points on the PCB plane (castellated pads: 2.54 pitch)
python3 $S/photo_to_mm.py persp --ref 98,605=1.61,1.37 --ref 405,930=19.39,1.37 \
    --ref 1010,125=1.61,39.47 --ref 1143,530=19.39,31.85 --pt btn=650,437
```

Detect extension lines in code when possible (columns where every pixel in a band is dark) rather
than by eye. Cross-check the computed scale on both axes (they should agree within ~1%) and against
a known feature (for example the USB-C shell must come out 8.94-8.95 mm wide and centered).

## 4. Caliper measurements (Z heights) — ask the user

Photos give XY; heights must be measured on the real board. Ask for these in priority order.
**Measure every height from the PCB bottom surface**: it is easy to reference with the depth rod,
and the board rests on its bottom surface in the cradle.

1. Button cap top (sets plunger length)
2. Tallest component top (battery JST/GH header, module shield, IPEX plug, electrolytic cap...) (sets `comp_h`)
3. PCB thickness (sets snap nubs, clamp ribs, USB opening height; boards are not always 1.6)
4. PCB length x width
5. USB-C shell overhang past the board edge, and shell top height
6. Antenna/IPEX connector top with the cable plugged in
7. Module shield top (sanity check)
8. External antenna: length x width x thickness, coax diameter (0.81 or 1.13), cable length

Convert to above-top-surface values: `h_above_top = h_from_bottom - pcb_thick`. Record every
measured value in the `.scad` with a `// measured:` comment. Values measured on the Pico-U that
differed from datasheet assumptions: PCB 1.5 (not 1.6), GH1.25 header 4.8 above top (not 4.25),
USB-C shell 3.0 (not 3.16), USB overhang 1.3, coax 0.8 mm (allowed a thinner antenna bay).

## 5. Design rules (proven defaults)

| Feature | Rule / default |
|---|---|
| PCB pocket | `pcb_clr = 0.2` per side; side ledges `ledge_w = 1.5` under the edge pads |
| Walls / floor | side+front `1.6`, rear `2.0` (carries detent), floor `1.0`, outer corner `r = 1.2` |
| Height | most compact: `comp_h = tallest_part_above_top` (lid underside grazes the tallest part, zero gap; the user prefers this); add `+0.2-0.3` only if the part must not be pressed. `lid_h = 1.6` |
| PCB retention | wedge snap nubs on side walls: flat underside at `pcb_top + 0.05`, protrude `0.45` (≈0.25 overlap over the PCB edge), sloped top for drop-in; rear stop blocks bonded to floor + side wall + rear wall; lid clamp ribs with a tapered buttress section (1.0 mm contact tip, ~2.8 mm root) that touch only the edge pads. Insert board USB-end first at a slight tilt, then press down. |
| USB-C opening | rounded rectangle `shell + 0.9` with `r = 0.8` (**not a stadium**: stadium ends clip the shell corners), plus an outer counterbore `12.0 x 5.6` deep enough that the receptacle face is flush with it so the plug seats fully |
| Push buttons | U-slot cantilever in the lid: lever `3.4 x 8.0`, slots `0.6`, hinge toward the rear, thinned from the **underside** to `flex_t = 0.9` (prints without bridging when the lid is flipped); plunger post `d 2.2` tip -> `d 3.2` root, tip **`0.55-0.65` above the cap** so real-world FDM layer-height tolerance never catches or knocks off a button edge when sliding the lid (the flexible `0.9 mm` PETG/PLA lever easily deflects the extra `0.5 mm` when pressed) |
| LED windows | size to the LED, not to the eye: 0603/0402 SMD LEDs are ~1 mm, so `led_d = 1.0` at the underside with a small chamfer to `led_d_top = 1.4`. Keep `>= 0.8` mm web to lever slots and edges (a 2.2-3.0 mm hole between the button levers left a dangerously thin divider) |
| Lid tabs / grooves | **blind per-tab rail pockets (`y = lid_y0+o-0.15 .. lid_y0+o+slide_s+tab_len+gap_clr`), NEVER a full-length open groove**: cutting a continuous groove out the rear lets the user pull the lid past the lift-out opening so plungers crash into board components. Ending each groove pocket right at the rear edge of its vertical drop-in slot (`tab_len + 2 x 0.25`) creates 6-8 solid side-wall stops right at the lift-out alignment (`slide_back_stop STOPPED` in `check_case.sh`). 45° groove ceiling (supportless), groove depth `gd = 0.7`, outer vertical face `0.3`, base `tc = 0.18`, lid `lid_tc = 0.12` |
| Side anti-rattle spring ribs | **single row of outward-angled leaf-spring ribs (`rib_pre = 0.18 mm`/side, never double-rib next to a vertical fin)**: static inward-tapered clamp ribs leave `0.25-0.40 mm` lateral clearance so the closed lid rattles when shaken. Instead, angle `~1.15 mm`-thick compliant side ribs **outward** from the lid underside so their outer apex overlaps each inside base wall (`x = wall` and `x = out_w - wall`) by `rib_pre = 0.18 mm` (`0.36 mm` total preload), with `0.85 mm` bottom and Y-end 45° lead-in bevels for smooth drop-and-slide. Keep spring ribs clear of wall snap nubs over the full `slide_s` sweep. `check_case.sh` proves interference with `side_spring SNUG` while passing `lid(false, false)` to the rigid drop/closed checks |
| Snap detent | **over-the-wall positive catch, no groove**: flexible tongue (`12.6 x 14-16`, thinned to `1.0`) in the lid rear carries a tall consistent wedge (`lid_det_h = 1.35` below the lid across all cases, **45° front closing ramp**, **steeper ~62.6° rear locking flank** via `det_rear_run = 0.70`, `0.40 mm` flat tip). A shallow 45° rear flank with `det_h = 0.8` can cam open under finger push without lifting the tab — especially if the rear wall has a centered cutout/chamfer (such as an SMA hex socket). Span the tongue/wedge **wider than any centered rear-wall cutout** (`12.6 mm` wide so `3.5+ mm` on each side hooks full-height vertical wall) and preload the steeper rear flank onto the inner top corner by `lid_det_pre = 0.25` (`front_gap = 0.1`). `check_case.sh` proves it with `detent_holds` and `detent_preload`. Put shallow thumb grip grooves on the rear of the tongue directly over the thick ridge base |
| Vent grille | Jeep-style row of vertical stadium slots (`vent_n = 5`, `1.6 x 7.2-7.5`, pitch `2.7-3.2`) **aligned directly over the ESP32 metal RF/heat shield** (`shield_cy = by(shield) + shield[3]/2`), clamped only as needed to preserve `>= 1.2-1.4` mm solid web to button levers, LED windows, and the rear push/snap tab (never center blindly between levers and tongue when buttons sit at the rear board edge like XIAO, which would place vents over empty air behind the PCB!) |
| Antenna bay (external FPC) | keep the bottom floor **flat** (no locating recess — lets the user stick the adhesive antenna anywhere on the floor and preserves full floor thickness). Keep the FPC **about 1.8-2 mm or more from PCB copper** (bay `2.0`). Vendor guides (Taoglas, Molex) say never on metal, 1-3 mm spacer minimum, 5-20 mm ideal. Rear coax gap `>= 3.5` mm so a 0.8 mm coax can bend from the IPEX on the board top down to the antenna (2.4 was too tight). Store the spare coax on top of the board, **at least 5 mm from the antenna pattern** |

### Layout adaptations (learned on the XIAO & C5-Zero)

- **Antenna larger than the board:** size the cavity to `max(board, antenna)`. Support the board
  on cantilever ledges from the side walls with a **45° underside**, and make the bay tall enough
  (`ant_bay_h >= ledge protrusion`) that the antenna edges slide under the chamfers. Put the
  antenna's raised feed joint in the open bay beyond the board footprint.
- **Buttons right beside the USB-C shell (fragile micro-switches):** use **D-shaped plunger posts**
  (tapered cone on the outer/front/rear sides, clipped flat on the USB-facing side so ~1.0 mm gap
  remains to the metal USB shell), and set the plunger-to-cap gap to `0.55 mm` so FDM Z-tolerance
  never catches or shears the tiny switch edges when sliding the lid closed or open. If an LED sits directly behind a corner button
  (for example C5-Zero RGB behind RESET), punch its 1.0 mm window cleanly through the lever arm
  behind the plunger root.
- **SMA / RP-SMA pigtail bulkhead (`U.FL -> SMA` whip antenna, WIFI6-KIT `-sma`):** **never split
  the SMA hole across base and lid** — keep the entire bulkhead tunnel **100% inside the base below
  `rb`** so the pigtail and outer nut install with the lid completely open, and keep the outer
  `8 mm` hex nut corners (`r = 4.62 mm`) strictly between `z = 0` (table) and `z = rb` (sliding lid
  underside) so the lid slides open right over the nut! Orient the internal anti-rotation hex
  **flat-top / flat-bottom** (`circle(r = af/sqrt(3), $fn = 6)` — 60° sides + 4.7 mm bridge print
  with zero supports), size `af = 8.18 mm` for a snug 0.4-nozzle fit on a `7.95-8.00 mm` hex
  flange (`2.5 mm` deep with a `0.35 mm` inner lead-in chamfer + side wall gussets), and keep the
  front panel wall thin (`sma_web = 1.20 mm`, 3 perimeters clamped in pure compression between the
  inner flange and outer nut) so even a short `6.0 mm` barrel still leaves `~2.85 mm` of thread
  past a `1.95 mm` nut for the whip antenna!
- **Unified case when a board has both external FPC and overhanging PCB-antenna variants (MINI-KIT):**
  when the FPC sticker (`48 mm`) is already longer than the PCB (`28.5 mm`) + PCB-antenna overhang
  (`5.75 mm`), omit rear backstops completely so the PCB antenna projects freely into the rear bay,
  and lock the board fore-and-aft with **3 half-round vertical pegs fused into each inner side wall**
  that index into the board's `2.54 mm`-spaced castellated half-moon cutouts.
- **Unified case when a board has both onboard ceramic and external IPEX:** prefer **one single
  case** sized for the external FPC antenna so users can print once and use either antenna path
  without choosing between variants, keeping the ceramic-antenna corner free of ribs and walls.
- **Buttons at the rear board edge:** hinge the levers toward the front (free end just behind the
  button). The plunger sweep during drop-and-slide then goes over the open rear bay.
- **LEDs right at the front edge:** let the lid overhang the inner part of the front wall
  (`lid_over`) so the LED windows keep at least 0.8 mm of plastic to the lid edge.
- **Shield or tall parts near the board edge:** narrow the clamp-rib buttress so its root stays
  over the edge pads, and keep snap nubs out of the ribs' swept range (closed position to closed
  position + `slide_s`).
- **USB-C overhang longer than the wall:** thicken the front wall (`wall_f`) so the shell face ends
  about flush.
- **Single-variant cases:** still give `variants.tsv` one harmless `-D` assignment (for example
  `variant="std"`). Never put `part=` there, because it overrides the scripts' `part="none"`.

### Design for FDM layer strength (apply to every feature)

FDM parts are weakest **between layers** (along print Z): a thin feature standing up from the bed
snaps along a layer line when it is bent sideways. Check every feature in its **print
orientation** (the lid prints top-face down, so everything that hangs under the lid stands up on
the bed):

- No free-standing thin posts or fins. Keep height:thickness at or below about 2:1, or add a
  buttress: taper the section (wide root, narrow tip), add triangular gussets or cross struts, or
  bond the feature to a wall or floor on two or more faces.
- Fuse supports into existing walls instead of standing them alone (for example, rear PCB stops
  run from the floor to the rear wall and are bonded to the side wall).
- Give root fillets or flares to plungers and pins (`d1 < d2` cone toward the root).
- Orient flexures (button levers, detent tongue) so they bend **within** the layers. Here the
  levers and the tongue are flat plates printed flat on the bed. Never make a flexure out of a
  vertical feature.
- Snap hooks and nubs: load them in compression or along the layers where possible. Wall-mounted
  wedges are fine because the wall carries them.
- Minimum wall/rib thickness: 2 extrusion widths (0.9 mm with a 0.4 mm nozzle). Prefer 1.2 mm or
  more for anything load-bearing.

### Why drop-and-slide instead of a full-length slide

Everything that hangs under the lid (plungers, clamp ribs, detent ridge) sweeps over the board
while the lid slides. On a full-length dovetail the plungers crash into taller parts (battery
header, IPEX plug). Drop-and-slide lowers the lid vertically through gaps in the side lips and then
slides only `slide_s` (2.4 mm) to lock. Constraints:

- `slide_s >= tab_len + gap_clr` so the tabs end fully under the lips.
- The plunger footprint shifted by `+slide_s` must clear every part taller than the plunger tip
  (Pico: plunger edge 0.45 mm from the GH1.25 header). `check_case.sh` proves this.

### Antenna under the PCB: RF caution

Standard FPC antennas lose efficiency and detune near copper, and 5 GHz is more sensitive than
2.4 GHz. Many dual-band FPCs are dipoles, so the loss is gradual: on the Pico-U at 1.15 mm the
timer still read LIVE well at gate range. Its large signal margin hides several dB of loss. Use
about 2 mm as the compact default, expose `ant_bay_h_u`, and confirm with an A/B `LIVE` RSSI test
(antenna inside vs. taped to an outside wall). The FPC length (about 48 mm) is set by a 2.4 GHz
half-wave, not by the board size.

## 6. Case contract (required by the scripts)

`check_case.sh` and `export_case.sh` `include` the case file and expect:

- Modules `base()`, `lid(detent = true, spring = true)` (local z = 0 at the lid underside, same XY frame as the base;
  `lid(false, false)` omits flexing catch and outward side-spring features for the rigid drop/closed collision checks), `board()`
  (colored mockup of the PCB plus every tall component, using measured heights).
- Variables `slide_s`, `rb` (lid underside z), `pcb_x0`, `pcb_y0`, `pcb_z`, `pcb_wid`, `pcb_len`, `pcb_thick`,
  `out_w`, `out_l`, `wall`, `wall_r` (the detent check looks only at the rear-wall zone).
- A `part` selector with `base`, `lid` (flipped top-face-down for printing), `both`, `assembled`,
  `assembled_open`, and any other value rendering nothing. The scripts pass `-D part="none"`.
  An in-file assignment inside an `include` overrides earlier assignments, so only `-D` wins.

## 7. Verify

```bash
S=.agents/skills/device-case-design/scripts
$S/check_case.sh path/case.scad -D 'variant="U"'     # 5 x EMPTY + detent_holds HOLDS + detent_preload PRELOADED + side_spring SNUG
```

- On COLLISION the script prints the bounding box of the overlap. Read it before changing
  anything. Example: a box exactly the size of the USB shell at the wall thickness meant the stadium
  opening clipped the shell corners.
- Render a top orthographic view (`*_top.png` from `export_case.sh`) and confirm every LED hole and
  plunger sits over its mockup part.
- CGAL `Volumes: 2` for one exported part is normal (outer void + one solid). More means floating
  pieces.

## 8. Export for Bambu Studio

```bash
cases/build.sh <board_id>     # runs check_case.sh, then export_case.sh for every line of variants.tsv
# -> cases/<board_id>/<name>.3mf (objects "<name> base" + "<name> lid") and cases/<board_id>/images/*.png
# Ad hoc / scratch export of any .scad:
$S/export_case.sh path/case.scad OUT_DIR my_device -D 'variant="U"'
```

Open the `.3mf` in Bambu Studio: both parts arrive as separate named objects already on the plate.
Print settings: PETG (best for levers and tongue) or PLA, 0.4 mm nozzle, 0.16-0.20 mm layers,
**no supports**, base upright, lid top-face down (already oriented). Print the lid first and hold it
over the board to confirm LED and button alignment before printing the base.

## 9. Where files go

- `cases/<board_id>/case.scad`: parametric source. Put the measured values and image sources in
  the header comment and in `cases/<board_id>/README.md`, which has a measured-values table,
  assembly steps and the 3MF links.
- `cases/<board_id>/variants.tsv`: `<output-name><TAB><openscad -D assignment>`, one line per
  printable variant. Name outputs `slaprf-case-<vendor>-<board>[-variant]`.
- `cases/<board_id>/<name>.3mf` + `images/`: generated by `cases/build.sh` and **committed** (small,
  so people without OpenSCAD can print). STLs are git-ignored.
- `cases/<board_id>/makerworld.json` + `description.html`: declarative MakerWorld manifest and rich
  HTML description uploaded via `cmd/publish-makerworld` (see `.agents/skills/makerworld-publish/SKILL.md`).
- Add a row to the board table in `cases/README.md`.
- Commit the `.scad`, `.3mf` and `images/` together, after `cases/build.sh` passes.

## 10. Pitfalls seen

- **Floating snap (first print):** the rear-wall lead-in chamfer cut into the detent groove's rear
  flank, so the ridge only had to rise about 0.29 mm to escape, which is less than the lid's
  vertical play. Make the ridge taller than play + tolerance and keep `detent_holds` passing.
- **0.5 mm lid play (third print):** a 0.1 mm ridge-to-wall gap, a 0.25-0.35 mm inner release
  chamfer and a 0.2 mm front gap let the closed lid slide. Preload the ridge on the wall corner
  (`det_pre`), drop the chamfer, use a 0.1 mm front gap, and keep `detent_preload` passing.
- **Unprintable groove (second design):** a V-groove that starts at a wall's inner face leaves a
  knife-thin sliver at the corner. Do not cut a groove at all: let the ridge cross the wall and
  hook its inner face (over-the-wall catch). Check every section for edges thinner than 2 nozzle
  widths.
- **Print feedback that confirmed the defaults (0.4 mm nozzle, PETG/PLA):** 1.0 mm LED windows and
  0.6 mm lever slots printed correctly, and the levers clicked the buttons.

- Vendor shop pages behind Cloudflare: do not bypass. The docs site and GitHub served the drawings.
- Assumed datasheet heights were wrong by 0.5 mm (GH1.25 header). A lid built on the guess would
  have crushed the connector. Always get caliper values for the tallest part.
- Angled-photo estimates put the buttons 3 mm off and the RGB LED 5 mm off. Use an orthographic
  drawing.
- Stadium USB cutout vs rectangular shell mockup: model the shell as a stadium, cut a rounded
  rectangle.
- `openscad` GUI on Wayland: launch with `QT_QPA_PLATFORM=xcb`.
