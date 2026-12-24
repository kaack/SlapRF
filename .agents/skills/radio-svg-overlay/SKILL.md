---
name: radio-svg-overlay
description: >-
  Convert an overhead photo of an EdgeTX radio transmitter (such as RadioMaster TX16S or Boxer)
  into compact SlapRF Matte Carbon vector SVGs (<model>-console.svg and <model>-full.svg) with
  transparent evenodd LCD cutouts and mapped interactive button and scroll-roller hotspots for
  cmd/edgetx-sim and tutorial PiP overlays.
---

# Radio Vector SVG Overlay Pipeline

Use this workflow to build interactive transmitter faceplates (`cmd/edgetx-sim/assets/<model>-console.svg` and `<model>-full.svg`) that match the SlapRF Matte Carbon design system while preserving the exact physical proportions and control locations of the real hardware.

Never include personal names, usernames, or private hostnames in any SVG, script, or commit.

---

## 1. Stage 1: Orthographic Studio Prep (Nano Banana / Image Retouch)

Start from a straight-on overhead photo of the physical transmitter. Run an image-retouch pass (`image-generator` subagent or Gemini image editor) to normalize lighting, geometry, and background before vector tracing.

### Required Retouch Rules
1. **Preserve Hardware Details**: Keep the exact chassis silhouette, carbon-fiber or matte texture, switches (`SA` through `SD`), rotary knobs (`S1`, `S2`), trims (`T1` through `T4`), gimbals, brand/model grille, shoulder keys (`SYS`, `MDL`), left function keys (`RTN`, `PAGE>`, `PAGE<`, `TELE`), and right knurled scroll roller.
2. **Isolate Background**: Remove the tabletop and all cast background shadows. Place the full radio on a flat pure white (`#FFFFFF`) background without cropping any outer edge, switch tip, or bottom lip.
3. **Level Geometry**: Correct camera tilt and mild perspective distortion so the outer LCD bezel rectangle is horizontal (`0 deg` tilt) and left/right shoulders are symmetric.
4. **Clean the Active LCD Window**: Remove reflections, glare, and dust inside the inner active display area so it becomes a uniform flat `#0A0C10` rectangle. Keep the surrounding stepped plastic bezel frame sharp on all four sides.
5. **Apply Even Studio Lighting**: Replace directional room glare and bottom shadow falloff with balanced, diffused studio product lighting.

---

## 2. Stage 2: Auto-Level, 1:1 Coordinate Grid, and `baidu/Unlimited-SVG` Trace

Trace the studio-prepped image on a CUDA GPU with `baidu/Unlimited-SVG` to extract accurate structural contours, and generate a `1024x1024` coordinate-grid reference image so switches and controls never float outside their physical sockets.

### Coordinate Space Rule
`baidu/Unlimited-SVG` pads the input image to a square with `ImageOps.pad(img, (2048, 2048))` and outputs an SVG in `viewBox="0 0 1024 1024"`.
If you pad the leveled reference photo to `(1024, 1024)` using the exact same `ImageOps.pad` call and draw a `50 px` pixel grid on it, **every `(x, y)` pixel on the grid image equals the exact `(x, y)` coordinate in the `1024x1024` SVG**.

### Reference Prep & Trace Steps
1. Measure any residual sub-degree tilt along the top/bottom edges of the inner `#0A0C10` LCD rectangle and rotate the image so the screen is horizontal to `< 0.05 deg`.
2. Produce two inputs from the leveled photo:
   - **Full radio**: the complete transmitter silhouette for `<model>-full.svg`.
   - **Lower console crop**: cropped tightly around the lower console seam (`SYS` / `MDL` shoulder line down to the bottom chin) for `<model>-console.svg`.
3. Pad each input to `(2048, 2048)` with neutral gray `(127, 127, 127)` and run `baidu/Unlimited-SVG` (`prompt="<image> SVG:"`, `base_size=2048`, `image_size=2048`, `crop_mode=False`, `eval_mode=True`).
4. Render a `1024x1024` `ImageOps.pad` coordinate-grid PNG over the leveled reference photo (`50 px` minor lines, `100 px` labeled major lines). Read the exact `(x, y)` centers and bounding boxes for:
   - Outer chassis path and console seam
   - Stepped outer screen bezel vs. inner active LCD cutout (`x_min, y_min, width, height`)
   - Recessed front-face switch wells and hex collars (`SA`..`SD`), top rotary pots (`S1`, `S2`), gimbals, trims, and quick-select buttons (`1`..`6`)
   - `SYS`, `MDL`, `RTN`, `PAGE>`, `PAGE<`, `TELE`, and the scroll roller well + barrel

---

## 3. Stage 3: Sleek SlapRF Dark-Graphite Vector Restyling & `evenodd` Screen Cutout

Raw neural SVG traces contain noisy OCR text paths, surface textures (such as carbon-fiber weaves), and opaque LCD rectangles. Rebuild or clean the final `<model>-console.svg` and `<model>-full.svg` against the exact Stage 2 coordinates using the **smooth, sleek SlapRF dark-graphite vector style** (modeled directly on `cmd/edgetx-sim/assets/tx16s-console.svg` and `tx16s-full.svg`) so each asset stays compact (`5 KB` to `15 KB`), crisp at any Retina zoom, and visually unified across radio models.

**Never draw a carbon-fiber weave pattern or surface noise.** Even when the physical reference radio has a carbon-fiber shell or colored custom switch boots/stick ends, normalize the vector surface to smooth dark-graphite linear gradients (`#1c1e22` -> `#14161a` -> `#0e1013`), neutral dark hardware switches, subtle `#ffffff` specular rim lines, and subtle volt/emerald gimbal accents (`#d4ff3a` / `#34d399` on full-radio SVGs).

### Palette & Material Tokens
| Element | Gradient / Fill | Stroke |
| :--- | :--- | :--- |
| Outer rim (`slapOuterRim`) | `#2b2e35` -> `#181a1f` -> `#0b0c0f` | `#31353e` (`1.6px`) |
| Main case (`slapCase`) | `#1c1e22` -> `#14161a` -> `#0e1013` | Top highlight `#ffffff` @ `0.11` |
| Lower chin (`slapChin`) | `#121418` -> `#090a0c` | `#262930` (`1.5px`) |
| Stepped LCD bezel (`slapBezelOuter`) | `#0c0e11` -> `#131519` -> `#1d2026` | `#2b2f37` (`1.4px`), inner rim `#060709` |
| Shoulder & function keys | `#24272e` -> `#16181d` / `#202329` -> `#14161a` | `#343841` / `#2b2f37` |
| Roller well & knurled barrel | `#0a0b0e` well, `#14161a` -> `#333740` -> `#121418` barrel + `6px` horizontal knurl pattern | `#2b2f37` well, `#08090b` barrel |
| Key legends | `#e2e5ea` (`SYS`/`MDL`), `#a0a5b1` (`RTN`, `PAGE>`, `PAGE<`, `TELE`) | `Plus Jakarta Sans, Inter, system-ui, sans-serif`, weight `700` |

### Mandatory SVG Rules
1. **Transparent LCD Cutout (`fill-rule="evenodd"`)**:
   Punch the exact inner active display rectangle (`M<lcdX> <lcdY>H<lcdRight>V<lcdBottom>H<lcdX>Z`) out of `slapOuterRim`, `slapCase`, and `slapBezelOuter` using `fill-rule="evenodd"`. Never leave an opaque `<rect>` over the active LCD window, because the live simulator `<canvas>` renders behind the SVG (`z-index: 1` behind `z-index: 2`).
2. **Tight `viewBox`**:
   Crop the `viewBox="<vx> <vy> <vw> <vh>"` tightly around the console or full radio silhouette with `2 px` to `6 px` breathing room so aspect-ratio containers size predictably.
3. **Unique Gradient/Pattern Prefixes Per Model**:
   Prefix `<defs>` IDs per radio model (`slap*` for TX16S, `bx*` for Boxer) so rendering two different transmitters side by side in the same DOM document never collides on `<defs>` IDs.
4. **Bilateral Symmetry, Grounded Switches, and Cylindrical 3D Antennas on Full-Radio SVGs**:
   Mirror the outer chassis silhouette, top crown steps, and paired shoulder switches/knobs symmetrically across the LCD horizontal centerline (`cx = (lcdLeft + lcdRight) / 2`). Anchor front-face toggle levers (`SA`..`SD`) inside recessed circular wells with metallic collar rings on the front faceplate. On `<model>-full.svg`, render the radio's signature top antenna behind the top crown with cross-axis cylindrical gradients and specular highlight lines so it reads as round and 3D: a tapered rounded-tip whip angled `35 deg` to the right from a knurled RP-SMA swivel base on the TX16S (`tx16s-full.svg`), and a centered T-antenna with knurled SMA collar, tapered stem, and rounded-bottom horizontal T-bar on the Boxer (`boxer-full.svg`).

---

## 4. Stage 4: DOM Layer Stack & Hotspot Mapping in `cmd/edgetx-sim`

Compute every percentage coordinate directly from the console SVG `viewBox="<vx> <vy> <vw> <vh>"`:

- `left%   = ((x - vx) / vw) * 100`
- `top%    = ((y - vy) / vh) * 100`
- `width%  = (w / vw) * 100`
- `height% = (h / vh) * 100`

### Layer Stack (back to front)
1. **LCD Backing (`z-index: 1`)**: Positioned at the exact inner LCD cutout percentages. For color IPS (`480x272`), `<canvas>` fills `100% x 100%`. For monochrome displays (`128x64` Boxer), apply the active backlight palette (`white_oled`, `classic_lcd`, `ice_blue`, `amber`) to the LCD backing inset and center/fill the crisp pixel-art `<canvas>` inside the monochrome display glass.
2. **Console SVG (`z-index: 2`, `pointer-events: none`)**: Inline `<model>-console.svg` scaled to `100% x 100%`.
3. **Glass Sheen (`z-index: 3`, `pointer-events: none`)**: Subtle inner bevel shadow and diagonal sheen over the LCD cutout.
4. **Touch Surface (`z-index: 4`)**: Present on touch-capable radios (`TX16S`) for projected Lua hitboxes; omit or make `pointer-events: none` on non-touch monochrome radios (`Boxer`).
5. **Hardware Hotspots (`z-index: 5`)**: Transparent `<button class="tx16s-studio-hotspot">` elements with `data-hw` and `data-slot`:
   - Map `SYS`, `MDL`, `RTN` (`exit`), `PAGE>` (`next_page`), `PAGE<` (`prev_page`), and `TELE` (`link`) directly over their keycaps.
   - **Scroll Roller Mapping**: Do **not** stack `prev` / `enter` / `next` vertically on top/middle/bottom of the roller. Map **the entire vertical knurled barrel** to `enter` (press down), map a vertical strip **just left of the roller (overlapping the left edge by ~1%)** to `prev` (roll left), and map a vertical strip **just right of the roller (overlapping the right edge by ~1%)** to `next` (roll right).

### Verification Checklist
1. Render the SVG on a dark `#0b0c0f` stage and verify the LCD window is truly transparent (`evenodd`) with zero background fill leaks.
2. Verify in `http://127.0.0.1:8095` at both wide (`1 Radio`) and dual-radio (`2 Radios`) widths that the `<canvas>` aligns edge-to-edge inside the stepped bezel with zero subpixel gap.
3. Click every physical key hotspot (`RTN`, `PAGE>`, `PAGE<`, `TELE`, roller left flank, roller center press, roller right flank) and confirm zero console errors.
