---
name: setup-diagrams
description: >-
  Generate and update SlapRF's matched Light and Dark isometric setup mode diagrams
  (slaprf-setup-*.jpg in docs-site/static/images/) without iterative diffusion degradation.
  Separates clean unannotated 4:3 base scene illustrations (.agents/skills/setup-diagrams/assets/*.webp)
  from a deterministic headless-Chrome HTML/CSS + SVG callout and curved-ribbon-arrow renderer
  (.agents/skills/setup-diagrams/scripts/render_setup_diagrams.py + specs/setup_diagrams.json).
  Activate whenever creating, editing, relabeling, or adding a hardware connectivity or setup diagram.
---

# Setup Mode Diagrams (`slaprf-setup-*.jpg`)

SlapRF's architecture and hardware pages use paired Light and Dark 4:3 (`1800x1344` Retina) isometric illustrations (`docs-site/static/images/slaprf-setup-*.jpg`) to orient newcomers in seconds.

## 1. Purpose of Setup Diagrams

Setup diagrams appear on the first pages a new pilot or race director reads (`getting-started/architecture.md`, `hardware/poe-bridge.md`, `README.md`). Their sole job is to answer three spatial questions at a glance:

1. **Where does each physical piece sit?** (At the timing table vs. on the ground at the gate.)
2. **How do power and data travel between them?** (Phone, laptop, router, PoE switch, USB cable, or wireless link.)
3. **Which board runs Hub firmware (`H1`) vs. Spoke firmware (`T1`)?**

Keep every diagram uncluttered and literal. Do not turn callouts into marketing slogans, feature comparisons, or troubleshooting notes; put prose explanations in the Markdown tab or table below the image.

---

## 2. Two-Layer Zero-Degradation Architecture

Never ask an image model to bake text banners, callout boxes, leader lines, or arrows into an illustration, and **never** feed an already-rendered `.jpg` back through image-to-image diffusion to edit labels. Iterative image-to-image passes blur hands, keyboards, PCB traces, and isometric background grids, while mixing LLM-drawn callouts with Pillow patches creates mismatched box fills, borders, and arrow styles.

Instead, every setup diagram is built from two strictly separated layers:

1. **Layer 1: Clean Unannotated Base Scenes (`.agents/skills/setup-diagrams/assets/*.webp`)**
   - Pure physical artwork only (operator, folding table, host device, gate pillar, hovering quadcopter, and timer hardware on dark charcoal `#141820` and cool pale bluish-slate `#f1f5f9` isometric grids). Never attempt programmatic flood-fill recoloring on base scene backgrounds (which breaks behind motion-blurred propellers); use the `image-generator` subagent with `scene_wifi_router_light.webp` as a color reference whenever matching background tone across scenes.
   - **Zero** floating text, banners, callout pills, arrows, or RF wave overlays.
   - Stored once at `1200x896` high-quality WebP (`quality=96`):
     - `scene_mobile_wireless_{light,dark}.webp` (shared by `Bluetooth Mode` and `Wi-Fi Hotspot Mode`)
     - `scene_wifi_router_{light,dark}.webp` (`Wi-Fi Network Mode`)
     - `scene_usb_bench_{light,dark}.webp` (`USB Mode`)
     - `scene_poe_single_{light,dark}.webp` (`PoE Mode` single-board `ESP32-P4-NANO-WIFI6-DB` Hub)
     - `scene_poe_wired_{light,dark}.webp` (`PoE Bridge` 2-board `ESP32-P4` + `ESP32-C5` adapter)
2. **Layer 2: Deterministic Programmatic Overlay (`.agents/skills/setup-diagrams/scripts/render_setup_diagrams.py`)**
   - Reads `.agents/skills/setup-diagrams/specs/setup_diagrams.json`.
   - Rasterizes 100% of title banners, rounded callout pills, floating VTX labels, curved tapered cel-shaded sky-blue ribbon arrows (`#9dc0db` / `#a5cde6` fill with `#070d18` ink outline using `paint-order="stroke fill"` and spine-aligned `pts[iEnd] -> p2` arrowheads so short curved arrows never collapse a barb), and vector Wi-Fi signal arcs on a transparent `4x` (`4800x3584`) headless-Chrome canvas.
   - Downsamples the vector overlay with premultiplied-alpha Lanczos to `1800x1344` Retina (`4:4:4` `subsampling=0` JPEG) over the clean base scene so diagonal arrow edges have zero stair-stepping and blend naturally with the hand-inked artwork.
   - Enforces automated copy guardrails (`BANNED_CALLOUT_PATTERNS`) and automated DOM bounding-box overlap + canvas-bounds validation on every render.

---

## 3. Callout Copy & Arrow Style Guardrails

1. **Never State What Is Already Obvious in the Picture**:
   - Do **not** add `(wireless)` under `BLUETOOTH LE` or `2.4 GHz WI-FI`.
   - Do **not** add `(Phone, Tablet, or Laptop)` under `SLAPRF APP` when the arrow already points at a phone or laptop.
   - Do **not** label absent hardware or abstract side effects such as `(No Router Needed)` or `(Keeps Internet Active)`. Label what is physically happening in the scene (for example, `TIMER HOSTS` / `WI-FI HOTSPOT` with a curved arrow pointing to the Hub timer).
2. **Use Curved Tapered Ribbon Arrows Everywhere**:
   - Every pointer arrow and wireless link arch uses `buildCurvedRibbonPath` in `render_setup_diagrams.py` with a non-zero `bend` so all arrows share the same comic-technical tapered ribbon look. Single-pointed arrows start pinched at the tail and open smoothly toward the arrowhead; double-pointed link arches (`twoWay: true`) swell slightly wider in the middle (`midWidth`), pass directly through their link callout pill so the pill breaks up long spans, and taper smoothly narrower toward both arrowheads. Do not mix straight thin stick lines with curved ribbon arrows.
3. **Keep Callouts Out of Hardware Silhouettes**:
   - Place callout pills in open isometric grid corridors with generous breathing room around laptop screens, router antennas, folding table corners, and the MultiGP gate pillar (`x = [0.648, 0.750], y = [0.00, 0.475]`).
   - Do not crowd two arrowheads onto the same target pixel; offset landing points cleanly across the device or board.
4. **Enforced Terminology (`technical-writing-ste`)**:
   - Use uppercase concise nouns for primary titles (`HUB TIMER (H1)`, `SPOKE TIMER (T1)`, `2.4 GHz WI-FI`, `POE SWITCH`) and short parenthetical role clarifications only when needed (`(At Start / Finish Gate)`, `(USB-C to Host)`, `(Power + Data)`).
   - Zero em-dashes, zero GPIO/part numbers, and never use `course` (use `track`).

---

## 4. Workflow: Editing Callouts or Adding a New Setup Mode

### A. Updating Labels, Positions, or Arrows on Existing Modes
Edit `.agents/skills/setup-diagrams/specs/setup_diagrams.json` and re-render directly from the clean `.webp` masters (zero image diffusion needed):

```bash
# Optional: render with a normalized [0.00..1.00] coordinate grid into a scratch directory to read exact targets
python3 .agents/skills/setup-diagrams/scripts/render_setup_diagrams.py \
  --only slaprf-setup-wifi-sta \
  --out-dir /tmp/setup-preview \
  --debug-grid

# Render all 10 production Light + Dark JPEGs into docs-site/static/images/
python3 .agents/skills/setup-diagrams/scripts/render_setup_diagrams.py \
  --spec .agents/skills/setup-diagrams/specs/setup_diagrams.json \
  --out-dir docs-site/static/images
```

Always inspect **both** the Dark (`*-dark.jpg`) and Light (`*.jpg`) outputs visually after rendering.

### B. Adding a New Physical Scene
If a future connectivity mode introduces new physical hardware on the table or gate pad:
1. Generate **completely unannotated** matched Dark and Light 4:3 base illustrations starting from the cleanest existing `.webp` master in `.agents/skills/setup-diagrams/assets/` (never from an annotated `.jpg` in `docs-site/static/images/`).
2. Explicitly instruct the image generator: **zero floating text, zero banners, zero callout boxes, zero leader lines, zero arrows, and zero RF wave rings**, with identical object coordinates between Dark and Light.
3. Visually inspect both raw images to verify sharp hands, crisp keyboard/PCB linework, and uniform isometric grids, then save as `1200x896` WebP (`quality=96`) under `.agents/skills/setup-diagrams/assets/scene_<name>_{light,dark}.webp`.
4. Register the new scene and diagram entry in `.agents/skills/setup-diagrams/specs/setup_diagrams.json` and run `render_setup_diagrams.py`.
