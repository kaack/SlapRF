---
name: makerworld-publish
description: Create, update, and publish SlapRF 3D-printed case models (`.3mf`, `.scad`, renders, real print photos, and rich HTML descriptions) on MakerWorld (`@oneeyefpv`) via `cmd/publish-makerworld` over Chrome DevTools Protocol (`-launch-chrome` / `-cdp http://127.0.0.1:9224`). Works from any CLI or coding agent without built-in browser tools. Activate whenever uploading, updating, formatting, or publishing 3D-printed enclosures on MakerWorld.
---

# MakerWorld Case Publishing (`cmd/publish-makerworld`)

Use `cmd/publish-makerworld` to upload, update, and publish SlapRF 3D-printed case models on the official `@oneeyefpv` MakerWorld account over **Chrome DevTools Protocol (CDP)**.

Because `cmd/publish-makerworld` drives a regular desktop Google Chrome window (`127.0.0.1:9224`) using raw CDP WebSockets (`github.com/coder/websocket`) and `DOM.setFileInputFiles`, **any** terminal or coding agent on Linux, macOS, or Windows can upload local `.3mf` / `.scad` / `.png` files without needing a built-in IDE browser subagent.

---

## 1. Per-Case Manifest Contract (`cases/<board_id>/`)

Each publishable case directory under `cases/<board_id>/` stores two declarative files alongside `case.scad`, `*.3mf`, and `images/*.png`:

1. `cases/<board_id>/makerworld.json`:
   ```json
   {
     "title": "Waveshare ESP32-C5-Pico / C5-Pico-U Slim Snap Case",
     "category": "Electronics",
     "tags": [
       "esp32-c5",
       "esp32-c5-pico",
       "waveshare",
       "esp32",
       "fpv",
       "slaprf",
       "enclosure",
       "case"
     ],
     "descriptionHtmlFile": "description.html",
     "rawModelFiles": [
       "slaprf-case-waveshare-esp32-c5-pico-fpc.3mf",
       "slaprf-case-waveshare-esp32-c5-pico-pcb.3mf",
       "slaprf-case-waveshare-esp32-c5-pico-sma.3mf",
       "case.scad"
     ],
     "openSource": true,
     "cover4x3": "images/slaprf-case-waveshare-esp32-c5-pico-fpc-assembled.png",
     "modelPictures": [
       "images/slaprf-case-waveshare-esp32-c5-pico-fpc-open.png",
       "images/slaprf-case-waveshare-esp32-c5-pico-fpc-plate.png",
       "images/slaprf-case-waveshare-esp32-c5-pico-fpc-top.png",
       "images/slaprf-case-waveshare-esp32-c5-pico-pcb-assembled.png"
     ],
     "realLifePhotos": [],
     "draftId": "10921759",
     "modelUrl": ""
   }
   ```
2. `cases/<board_id>/description.html`:
   - Clean semantic HTML injected into MakerWorld's CKEditor 5 WYSIWYG editor (`.ck-editor__editable`) via a real CKEditor 5 model transaction (`ck.data.processor.toView(html)` -> `ck.data.toModel` -> `ck.model.insertContent`), never flat plain text and never `ck.setData(html)` (which `@ckeditor/ckeditor5-react` ignores for React `onChange` state updates).

---

## 2. Rich HTML & Anti-AI-Slop Rules (Enforced by `-dry-run`)

`ValidateRichDescriptionHTML` in `cmd/publish-makerworld/main.go` enforces both MakerWorld's schema limits and `.agents/skills/technical-writing-ste/SKILL.md`:

- **Title limit (`<= 50` characters)**: MakerWorld truncates or rejects `Model Name` above 50 runes. Keep titles `<= 50` chars with zero em/en-dashes.
- **Genuine rich HTML formatting**:
  - Use `<p>` paragraphs, `<h3>` (or `<h2>`) section headings, `<table>` (for multi-variant `.3mf`/`.scad` tables), `<ul>` bullet lists, `<ol>` numbered assembly steps, `<strong>` bold callouts, and `<a href="https://...">` links.
  - **Never** leave raw Markdown syntax (`**bold**`, `` `code` ``, `### Heading`, `- bullet`) inside `description.html`.
- **Zero em-dashes or en-dashes**:
  - Do not use `—` (`\u2014`, `&mdash;`) or `–` (`\u2013`, `&ndash;`). Use colons, commas, parentheses, ASCII `-`, or `to` (`0.16 to 0.20 mm`).
- **Zero AI-slop filler & natural readability**:
  - Banned words (`seamless`, `effortless`, `robust`, `cutting-edge`, `next-generation`, `leverage`, `utilize`, `delve`, `unlock`, `supercharge`, `empower`, `streamline`, `elevate`, `game-changer`, `ecosystem`, `comprehensive`, `battle-tested`, `under the hood`, `first-class`) fail validation immediately.
  - Keep paragraphs and bullets short (15 to 22 words, one clear idea per sentence) without nested parenthetical run-ons. State `PLA or PETG` with `0.4 mm nozzle, 0.20 mm layer height, 15% infill, no supports` (do not claim PETG is required and do not claim carbon-fiber filament blocks RF).
- **Binary EXIF / GPS / XMP / Trailing-Stream Privacy Scrubbing (`ValidateImageMetadataClean`)**:
  - `LoadAndValidateSpec` inspects every `cover4x3`, `cover3x4`, `modelPictures`, and `realLifePhotos` file at the binary container level and rejects any JPEG with `0xFFE1..0xFFEF` (EXIF, GPS, XMP, ICC, MPF, C2PA), `0xFFFE` (COM), or trailing UltraHDR/MotionPhoto bytes after `0xFFD9`, and any PNG with `eXIf`, `tEXt`, `zTXt`, `iTXt`, or `tIME` chunks.
  - Whenever importing smartphone photos (`PXL_*.jpg`, `IMG_*.jpg`), always re-encode through `ImageOps.exif_transpose(im)` + `im.save(..., quality=94)` in PIL so 100% of camera, timestamp, and location metadata is stripped before staging in git or uploading to MakerWorld.
- **No Cover Repetition in `realLifePhotos`**:
  - MakerWorld **always** prepends `Web/App cover 4:3` as **Thumbnail #1** without deduplicating it against `Real life photos` (Thumbnails #2..#4), while enforcing `>= 3` `Real life photos`.
  - Always set `cover4x3` to the full open-case shot showing the board inside alongside the lid, and populate `realLifePhotos` with **3 distinct non-cover views**: `[closed, usb, cradle]` (where `*-cradle.jpg` is a tight macro crop of just the seated PCB, castellated pegs/clips, and antenna bay with no detached lid). `LoadAndValidateSpec` rejects `makerworld.json` if `realLifePhotos` repeats `cover4x3`.

---

## 3. End-to-End CDP Workflow

### Step 1: Validate Offline First

Always run `-dry-run` (and `cases/build.sh <board_id>` if `case.scad` changed) before touching Chrome:

```bash
go test -count=1 ./cmd/publish-makerworld/...
go run ./cmd/publish-makerworld -case waveshare_esp32_c5_pico -dry-run
```

### Step 2: Launch Visible Desktop Chrome & Sign In Once

Launch Chrome with a dedicated persistent profile (`~/.config/slaprf/chrome-makerworld-profile` on Linux/macOS, `%APPDATA%\SlapRF\chrome-makerworld-profile` on Windows) and remote debugging bound to `127.0.0.1:9224`:

```bash
go run ./cmd/publish-makerworld -launch-chrome
```

- Chrome starts **without** `--enable-automation`, so Bambu Lab SSO and Cloudflare checks behave like a normal desktop browser. Never attempt to bypass or solve any CAPTCHA or anti-bot challenge programmatically; let the user sign in normally in the visible Chrome window.
- Once signed in to `@oneeyefpv`, session cookies persist across runs in `~/.config/slaprf/chrome-makerworld-profile`.

### Step 3: Create or Update a MakerWorld Draft

```bash
# Create a new draft (or update the draftId recorded in makerworld.json):
go run ./cmd/publish-makerworld -case waveshare_esp32_c5_pico

# Update only Title + rich HTML Description on an existing draft without re-uploading 3MF/PNG files:
go run ./cmd/publish-makerworld -case waveshare_esp32_c5_pico -description-only

# Copy validated rich HTML (text/html + text/plain) straight onto the desktop OS clipboard via CDP:
go run ./cmd/publish-makerworld -case waveshare_esp32_c5_pico -copy-clipboard

# Replace Raw Model Files (.3mf/.scad) AND Model Pictures (CAD renders) on a published model:
go run ./cmd/publish-makerworld -case waveshare_esp32_c5_pico -replace-files -replace-model-pictures -publish

# Re-upload ONLY 4:3 and 3:4 covers on an existing draft/model without touching gallery or real-life photos:
go run ./cmd/publish-makerworld -case seeed_xiao_esp32c5 -replace-covers

# Replace all Real life photos sequentially (1-by-1 OSS upload + remove old front tiles) and republish:
go run ./cmd/publish-makerworld -case waveshare_esp32_c5_mini_kit -replace-real-photos -publish

# Re-upload covers and top up any missing realLifePhotos up to the spec count:
go run ./cmd/publish-makerworld -case waveshare_esp32_c5_pico -replace-media
```

When MakerWorld assigns a new draft URL (`/en/my/models/drafts/<id>/edit`), `cmd/publish-makerworld` writes `draftId` back into `cases/<board_id>/makerworld.json`.

### Step 4: Real Print Photos & Final Publish

MakerWorld enforces **`>= 3` real-life photos of the physical printed model** (`* Real life photos`) before enabling **Publish**:

- **Never** upload OpenSCAD / CAD renders into `realLifePhotos` to fake MakerWorld's photo check. Keep CAD previews in `modelPictures`, and use real print photos for `cover4x3` / `cover3x4` (ensuring full margins around the entire base and lid with zero cropped edges).
- **Why `1` Cover + `3` Real-Life Photos = `4` Public Carousel Slots (and the `inputs[1]` shift pitfall)**:
  1. MakerWorld's public page **always** renders `Web/App cover 4:3` as **Slide #1** *plus* every image in `Real life photos` as **Slides #2..#N**, and MakerWorld rejects publishing if `Real life photos` has fewer than `3` images (`"Please upload at least 3 photos of the printed model"`). Therefore, to have zero repeated photos in the public carousel, capture **4 distinct photos** (`1` hero cover + `3` real-life views). If only `3` photos are captured, `1` photo must appear in both `cover4x3` and `realLifePhotos` to satisfy MakerWorld's `>= 3` gate — use the same `4:3` cropped file rather than mixing a close-up `4:3` cover with a zoomed-out `3:4` uncropped portrait.
  2. **DOM index-shift rule**: Once `Web/App cover 4:3` is submitted, MakerWorld unmounts its `<input type="file">` from the DOM, shifting global `input[type="file"][accept*="image"][1]` onto `[data-testid="publish-real-pictures"]`! Always scope cover uploads strictly inside the `Model Covers` card and `Real life photos` strictly to `[data-testid="publish-real-pictures"] input[type="file"]`. When updating only covers on an existing draft/model, pass `-replace-covers`.
- Once `>= 3` photos of the printed enclosure are added to `cases/<board_id>/photos/` and listed in `realLifePhotos` (or uploaded directly by the user in the draft UI):
  ```bash
  go run ./cmd/publish-makerworld -case waveshare_esp32_c5_pico -publish
  ```
- After publishing, record the public `https://makerworld.com/en/models/<id>-...` URL in `makerworld.json` (`modelUrl`) and link it in `docs-site/content/hardware/parts-and-assembly.md` and `cases/<board_id>/README.md`.

### Step 5: Build & Upload Multi-Plate Bambu Lab X1C 0.4mm PLA Print Profiles

MakerWorld flags models that only attach Raw Model Files without a Bambu Studio Print Profile. Use `scripts/build_bambu_profile.py` (which resolves Bambu Studio's `Bambu Lab X1 Carbon 0.4 nozzle` + `0.20mm Standard @BBL X1C` + `Bambu PLA Basic @BBL X1C` presets, sets `15%` infill and `enable_support = 0`, arranges each entry of `variants.tsv` onto its own named plate on Bambu Studio's 2-column `307.2 mm` grid, embeds `512x512` / `128x128` plate thumbnails, and slice-verifies every plate via `/snap/bin/bambu-studio --slice 0`) and upload with `-upload-profile`:

```bash
python3 .agents/skills/makerworld-publish/scripts/build_bambu_profile.py \
  --case-dir ./cases/waveshare_esp32_c5_pico \
  --out ~/snap/bambu-studio/common/slaprf_profiles/waveshare_esp32_c5_pico-x1c-pla.3mf

go run ./cmd/publish-makerworld -case waveshare_esp32_c5_pico \
  -upload-profile ~/snap/bambu-studio/common/slaprf_profiles/waveshare_esp32_c5_pico-x1c-pla.3mf \
  -publish
```
