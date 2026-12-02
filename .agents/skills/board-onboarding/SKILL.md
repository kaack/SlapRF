---
name: board-onboarding
description: >-
  End-to-end recipe and reusable scripts for onboarding a new ESP32-C5 hardware timer board variant
  into SlapRF: schematic/pinout audit, non-destructive RAM/eFuse fingerprinting & USB Flasher
  auto-detect, isolated _usb/_ble ESP-IDF v5.5.1 firmware projects, Go/TS flasher & simulator
  wiring, CI/release workflows, reusable board photo cutout + normalized coordinate grid + matched
  Light/Dark callout diagram generation, and Hugo 4+ tab Board Selector documentation. Activate
  whenever evaluating, adding, or documenting a new ESP32-C5 board variant.
---

# Onboarding a New ESP32-C5 Board Variant

Use this step-by-step recipe and its reusable scripts whenever adding a new `ESP32-C5` dev board (for example Seeed Studio XIAO, Waveshare Zero / MINI-KIT / WIFI6-KIT, or Espressif DevKitC) to SlapRF. **Never write throwaway scratch Python scripts** to crop photos, draw coordinate grids, or render callout diagrams — always use [board_cutout.py](./scripts/board_cutout.py) and [render_board_diagrams.py](./scripts/render_board_diagrams.py) with a declarative JSON spec in `specs/<board_id>.json`.

---

## 1. Schematic & Hardware Audit

Before copying any firmware folder, verify these 6 hardware details from the vendor schematic PDF and official repo:

1. **Module / SiP & SPI Flash Size**:
   - Bare `ESP32-C5HF4` SiP (`4 MB` in-package flash, `efuseFlashCap = 1`, `efuseTemp = 1`) vs module (`ESP32-C5-MINI-1/1U` `4 MB`, `ESP32-C5-WROOM-1/1U` `8 MB` / `16 MB` / `32 MB`, `efuseFlashCap = 0`).
   - Set `CONFIG_ESPTOOLPY_FLASHSIZE_4MB=y` (or `8MB` / `16MB`) in `sdkconfig.defaults` to match the smallest flash variant in that board family.
2. **RF Antenna Path (`2.4 GHz` + `5.8 GHz`)**:
   - **Fixed hardware RF path** (`XIAO`, `WIFI6-KIT`, `MINI-KIT`): single RF trace to `U.FL` / `IPEX-4` (`MHF4`) or PCB antenna. Do **not** drive `GPIO26` if it routes to a user header pin; stub `xiao_c5_apply_antenna()` as a no-op and hide the Flasher antenna selector for this board.
   - **GPIO-switched SPDT RF switch** (`C5-Zero`): wire `SLAPRF02` byte `[131]` (`0` = onboard ceramic default, `1` = external `U.FL`/`IPEX`) and `ANTENNA 0|1|RESET` console command.
3. **USB Ports**:
   - Single native `USB-C` (`GPIO13`/`GPIO14` USB-Serial/JTAG, `VID:PID = 303A:1001`), or dual `USB` (`303A:1001`) + `UART` (`CH343`/`CP2102`) ports. SlapRF always flashes and streams over the native **`USB`** port (`CONFIG_ESP_CONSOLE_USB_SERIAL_JTAG=y`).
4. **Status LED & Auxiliary Power/Charge LEDs**:
   - Single-color active-low LED (`GPIO27` on XIAO) vs addressable RGB LED (`GPIO27` RMT TX on Waveshare boards).
   - Check vendor demo code AND schematic for **`LED_COLOR_ORDER_RGB` vs `GRB`** (`WS2812B-0807` / `1010` packages on Waveshare C5 boards frequently wire `RGB` order — verify visually on physical arrival that Hub Ready glows **Green** and not Red).
   - Note any hardwired `PWR` (red) or `CHG` (battery charger) LEDs so documentation distinguishes them from the SlapRF status LED.
5. **`BOOT` Button**:
   - Confirm active-low `BOOT` strapping pin (`GPIO28` on `ESP32-C5`) for the 3-second Bluetooth bond-clear hold.
6. **Battery Divider vs `80 MS/s` SAR ADC Contention**:
   - `slaprf_rf58.c` captures `5.8 GHz` IQ samples at `80 MS/s` via `adctrig` into `0x40830000` (`0x40820000..0x4083FFFF`). Never call `esp_adc` (`adc_oneshot`) during active `5.8 GHz` sweeps (`xiao_c5_read_battery_mv()` returns `0`).

---

## 2. Non-Destructive Hardware Fingerprinting & USB Auto-Detect

1. **Bench-Probe Unflashed Hardware (`--no-stub load_ram`)**:
   When a physical board arrives, run [probe_c5_ram.py](../../../firmware/tools/probe_c5_ram.py) **before** flashing it for the first time so factory flash strings, JEDEC `flashId`, `EFUSE_BLK1` (`wafer`, `pkg`, `efuseFlashCap`, `efuseTemp`, `efusePsramCap`), and `GPIO6`/`GPIO26`/`GPIO27` pull-up/RC traits are recorded without touching SPI flash:
   ```bash
   # Build RAM-only probe once with ~/esp/esp-idf-v5.5.1
   bash -c 'source ~/esp/esp-idf-v5.5.1/export.sh && cd firmware/tools/c5_ram_probe && idf.py build'
   # Run non-destructively in SRAM
   python3 firmware/tools/probe_c5_ram.py --port /dev/ttyACM0
   ```
2. **Wire USB Auto-Detect (`detectConnectedBoard`)**:
   Update `web/src/services/esptool_flasher.ts` (`detectConnectedBoard()`) so `Auto-detect over USB (Recommended)` identifies the board via:
   - Step 1: Running SlapRF `STATUS?` JSON `"board": "<board_id>"` tag (100% authoritative on already-flashed timers).
   - Step 2: ROM `ESP_GET_SECURITY_INFO` (`0x14`, `chipId = 23` for `ESP32-C5`), RAM-stub (`IS_STUB`) 8 KB flash peek at `0x10000` (`esp_app_desc_t` factory demo strings), 24-bit JEDEC `readFlashId()` capacity (`16/32 MB`, `8 MB`, `4 MB`), `EFUSE_BLK1` Word 2 (`0x600b484c`: `efuseFlashCap`, `efuseTemp`, `efusePsramCap`), and board-specific passive pin signatures (for example `GPIO6` `BAT_ADC` `100 kΩ + 200 nF` pull-down RC check).

---

## 3. Isolated ESP-IDF `v5.5.1` Firmware Projects (`_usb` & `_ble`)

Keep dedicated per-board folders so board-specific `sdkconfig.defaults`, LED drivers, and pin headers stay isolated until shared components are extracted:

1. Create `firmware/slaprf_<board_id>_usb/` and `firmware/slaprf_<board_id>_ble/` (cloning the closest existing `ESP32-C5` project).
2. Update `CMakeLists.txt` `project(slaprf_<board_id>_{usb,ble})`, `main/xiao_c5_board.{h,c}`, and `main/main.c` (`STATUS?` `"board":"<board_id>"` and boot banner).
3. Create local build scripts `firmware/tools/build_local_<board_id>_{usb,ble}.{sh,ps1}` that compile under `~/esp/esp-idf-v5.5.1`, merge at `0x0` into `web/firmware/slaprf-<slug>-{usb,ble}.bin`, and run `firmware/tools/check_image.sh` (verifying `SLAPRF02` magic and `_bss_end < 0x40820000`!).
4. Build locally and verify both images:
   ```bash
   bash firmware/tools/build_local_<board_id>_usb.sh
   bash firmware/tools/build_local_<board_id>_ble.sh
   ```
5. If staging prebuilt `.bin` assets in git, use `git add -f web/firmware/slaprf-<slug>-{usb,ble}.bin` (never touch or delete `web/firmware/slaprf-xiao-c5.bin`).

---

## 4. Go Metadata, Web Flasher, Simulator & Unit Tests

Update these files in lockstep (`wire-protocols-and-sim-parity` + `build-and-test`):

1. `internal/firmware/firmware.go`: Add `Board<Name> = "<board_id>"`, `NormalizeBoard()`, `DefaultFilenameForTarget()`, and `ResolveImagePath()`.
2. `internal/firmware/hub_link_test.go` & `internal/firmware/image_test.go`: Add table cases verifying `DefaultFilenameForTarget`, `ResolveImagePath`, and `PatchImageForBoard` on the real compiled `.bin` files.
3. `web/src/services/esp_flasher.ts`: Add `"<board_id>"` to `FirmwareBoard`, `FIRMWARE_BOARDS`, `normalizeFirmwareBoard()`, and `firmwareFilenameForSelection()`.
4. `web/src/widgets/TimerFlasher.ts` & `web/src/views/FlasherView.ts`: Add the `<option value="<board_id>">` entry and board-specific helper hint.
5. `web/src/services/sim_serial_port.ts` & `web/src/__tests__/flasher_hub_link.test.ts`: Support simulated auto-detect/flashing and add unit test assertions.
6. Run `go test -count=1 ./internal/firmware/... ./web`.

---

## 5. CI & Release Workflows

Add build/stage/release steps in all 3 workflows (`ci-and-release`):
- `.github/workflows/firmware.yml`: Build `slaprf-<slug>-usb.bin` & `slaprf-<slug>-ble.bin`, run `check_image.sh`, and upload artifacts.
- `.github/workflows/pages.yml`: Build & copy both `.bin` files into `web/firmware/` before `cmd/build-web` and `cmd/build-docs`.
- `.github/workflows/release.yml`: Build both `.bin` files (`ubuntu-24.04`, ESP-IDF `v5.5.1`), copy into `dist/`, include in `SHA256SUMS.txt`, and attach to GitHub Releases.

---

## 6. Matched Light & Dark Hardware Diagrams (Reusable Scripts)

Every supported board needs 4 matched Light + Dark JPEG pairs (`8` files total) in `docs-site/static/images/`:
- `<slug>-board-guide.jpg` & `<slug>-board-guide-dark.jpg` (`1376 x 768`)
- `<slug>-antenna.jpg` & `<slug>-antenna-dark.jpg` (`1376 x 600`)
- `<slug>-boot.jpg` & `<slug>-boot-dark.jpg` (`1376 x 584`)
- `<slug>-led.jpg` & `<slug>-led-dark.jpg` (`1376 x 560`)

### Step 6.1: Cut Out Studio Photo & Inspect Normalized `(nx, ny)` Coordinate Grid

 Obtain a flat top-down orthographic photo of the board (prefer the external-antenna `-U` model when applicable) and run [board_cutout.py](./scripts/board_cutout.py):

```bash
python3 .agents/skills/board-onboarding/scripts/board_cutout.py \
  --image /path/to/vendor-topdown-photo.jpg \
  --rotate 0 \
  --crop 440,95,1160,1095 \
  --protect 0.14,0.06,0.86,0.90 \
  --protect 0.312,0.72,0.692,0.999 \
  --auto-holes-x 0.06,0.13 --auto-holes-x 0.86,0.94 \
  --out-cutout .agents/skills/board-onboarding/assets/<slug>-cutout.webp \
  --out-grid /tmp/<slug>-grid.jpg
```

- `--protect nx1,ny1,nx2,ny2`: Protects bright interior silver shields, white JST headers, or USB-C shells from the border flood-fill.
- `--auto-holes-x nx1,nx2` / `--hole nx,ny`: Makes enclosed plated through-holes and corner mounting holes transparent so Light and Dark slate backgrounds show cleanly through them.
- Open `/tmp/<slug>-grid.jpg` with `read_file` and read off the exact normalized `(nx, ny)` coordinates (`0.00 .. 1.00`) for `usb`, `boot`, `reset`, `led`, `chg`/`pwr`, and `ufl`/`ipex`/`ceramic`.

### Step 6.2: Author Declarative Spec & Render All 8 JPEGs

Copy [waveshare_c5_mini_kit.json](./specs/waveshare_c5_mini_kit.json) to `.agents/skills/board-onboarding/specs/<board_id>.json`, update `"slug"`, `"cutoutPng"`, `"points"`, `"highlights"`, and `"callouts"`, and run [render_board_diagrams.py](./scripts/render_board_diagrams.py):

```bash
python3 .agents/skills/board-onboarding/scripts/render_board_diagrams.py \
  --spec .agents/skills/board-onboarding/specs/<board_id>.json \
  --out-dir docs-site/static/images
```

- `render_board_diagrams.py` automatically rejects banned internal hardware tokens in user-facing callout copy (`GPIO26`, `IO27`, `WS2812`, `.bin`, `course`, or em-dashes).
- Visually inspect all generated Light and Dark `.jpg` files with `read_file` to verify zero overlapping leader lines and exact ring/arrow alignment.

---

## 7. Documentation & Hugo Board Selector (`docs-site/`)

Follow `docs-site-authoring` and `technical-writing-ste` (**zero** `GPIO`/`IO` pin numbers, **zero** `WS2812` part numbers, **zero** raw `.bin` filenames, `"track"` instead of `"course"`, and zero em-dashes):

1. **Board Switcher Plumbing**:
   - `docs-site/layouts/shortcodes/board-selector.html`: Add `<span data-board-label="<board_id>">...</span>` inside `.doc-board-select-trigger-label` and `<button type="button" role="option" class="doc-board-select-option" data-board-tab="<board_id>" ...>` inside `.doc-board-select-popover`.
   - `docs-site/assets/js/theme-switch.js` & `docs-site/layouts/_partials/custom/head-end.html`: Add `"<board_id>"` to `VALID_BOARDS`.
   - `docs-site/assets/css/custom.css`: Add `html[data-doc-board="<board_id>"] [data-board-label]:not([data-board-label="<board_id>"])` and `html[data-doc-board="<board_id>"] [data-board-only]:not([data-board-only~="<board_id>"]) { display: none !important; }`.
2. **Content Pages**:
   - `docs-site/content/getting-started/supported-hardware.md`: Add row with `{{< unverified >}}` until physical hardware bench tests pass, and update `ESP32-C5 Board Comparison` (verify zero horizontal overflow!).
   - `docs-site/content/hardware/parts-and-assembly.md`: Add `{{< board-only id="<board_id>" >}}` Bill of Materials (include vendor link + Amazon `?tag=oneeyefpv-20` affiliate parameter when available), Board Layout (`themed-image`), Hardware Assembly, and Recommended Cases.
   - `docs-site/content/hardware/flashing.md`: Add `{{< board-only id="<board_id>" >}}` cable/antenna notes.
   - `docs-site/content/hardware/status-leds.md`: Add `{{< board-only id="<board_id>" >}}` LED location diagram and include `<board_id>` in shared RGB/single-color `board-only` space-separated `id` lists.
   - `docs-site/content/reference/troubleshooting.md`: Add `{{< board-only id="<board_id>" >}}` `BOOT` button diagram and antenna check.
3. **Developer Docs**:
   - Update `AGENTS.md`, `firmware/README.md`, `web/firmware/README.md`, and `.agents/skills/esp32c5-firmware-build/SKILL.md`.
4. **Build & Verify Docs**:
   ```bash
   go run ./cmd/build-docs -out ./cmd/slaprf/site/docs
   git checkout -- cmd/slaprf/site/.keep internal/api/generated/version.json 2>/dev/null || true
   ```

---

## 8. Physical Bench Verification Checklist (Upon Hardware Arrival)

1. Plug in the factory-fresh board over USB and run `python3 firmware/tools/probe_c5_ram.py --port /dev/ttyACM0` to confirm eFuse/flash/GPIO signatures match `detectConnectedBoard()`.
2. Open `#/flasher` with `Auto-detect over USB (Recommended)` selected, connect the board, and verify the green auto-detected badge resolves `<board_id>`.
3. Flash as **USB Hub (`H1`)**; run `STATUS?` (`115200` baud) to verify `"board":"<board_id>"` and confirm the status LED glows **solid Green** (fixing `RGB` vs `GRB` order in `xiao_c5_board.c` if swapped).
4. Run a `5.8 GHz` `SCAN` / live VTX sweep test (`usb-timer-debug-and-flash`) to verify RSSI dynamic range (`>= 800 raw` delta near a powered 25 mW VTX).
5. Reflash as **Wireless Spoke (`S1`)** (or pair with an existing Hub) and verify `2.4 GHz` ESP-NOW `JOIN` + `SYNC` + `50 Hz` telemetry + 3-second `BOOT` button bond clear.
6. Replace `{{< unverified >}}` with `{{< yes >}}` in `docs-site/content/getting-started/supported-hardware.md`.
