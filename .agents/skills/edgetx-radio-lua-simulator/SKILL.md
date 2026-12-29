---
name: edgetx-radio-lua-simulator
description: >-
  Develop, test, and record 1080p tutorial videos or 2x Retina screenshots of SlapRF's EdgeTX
  radio Lua 5.2 apps (tools/edgetx/*.lua) using the standalone EdgeTX Lua Studio (cmd/edgetx-sim),
  the paged 54-byte CRSF binary BFF (/v1/radio/frame), and the SlapRF Radio Link Backpack firmware
  (firmware/slaprf_radio_link_backpack). Activate whenever modifying EdgeTX Lua scripts, radio
  binary BFF frames, TX Backpack firmware, or recording multi-radio EdgeTX demos.
---

# EdgeTX Radio Lua 5.2 Simulator & Binary BFF Architecture

SlapRF ships the unified **SlapRF Link** EdgeTX Tool ([tools/edgetx/SlapRF.lua](../../tools/edgetx/SlapRF.lua)) with hot-loaded adaptive Color (`480x272`) and Monochrome (`128x64`) modules in [tools/edgetx/SlapRF/](../../tools/edgetx/SlapRF/) (`boot_{color,mono}.lua`, `rd_{color,mono}.lua`, `pd_{color,mono}.lua`, `rp_{color,mono}.lua`, `pp_{color,mono}.lua`, plus shared `ui_prim.lua` and `ui_net.lua`), paired with the standalone **EdgeTX Lua 5.2 Studio** in [cmd/edgetx-sim/main.go](../../cmd/edgetx-sim/main.go).

For physical radio SD card deployment (`./scripts/deploy-edgetx.sh`), `.luac` cache clearing, ExpressLRS VCP passthrough backup/flashing, and live `2.4 GHz` Wi-Fi + mDNS field link testing, see [edgetx-radio-hardware-deploy](../edgetx-radio-hardware-deploy/SKILL.md).

For writing and running Lua unit, UI, simulated-BFF, static guard, and binary protocol tests (`tools/edgetx/tests/*_test.lua` + `harness.lua` + `lua_regression_test.go`), see [edgetx-lua-testing](../edgetx-lua-testing/SKILL.md).

For the `54`-byte binary page map (`0x10` through `0x1B`), URL preset parameters, and Playwright / `cmd/build-tutorials` demo recipes, read [protocol-and-demo-recipes.md](./references/protocol-and-demo-recipes.md).

> **Note (`SlapRF Link Sim`: Radios, Phones & Tablets)**: `cmd/link-sim` (`cmd/edgetx-sim`, `:8095`) and `/link/` (`https://slaprf.link`) also simulate **Phones** (`Google Pixel 9`, `iPhone 16 Pro`) and **Tablets** (`iPad Air`, `Pixel Tablet`) running `Mobile Link` (`/fly/`) at `1:1` native CSS dimensions with live `Portrait | Landscape` rotation, Android vs. iOS haptics, and emulated Android Gboard / iOS virtual keyboards (`web/src/fly/sim_keyboard.ts`). Read [mobile-app-design](../mobile-app-design/SKILL.md) whenever working on simulated phones/tablets or `/fly/`.

---

## 1. Why This Standalone Simulator Exists

1. **Official EdgeTX Companion Cannot Emulate CRSF TX Backpacks**:
   - The desktop EdgeTX Companion simulator does not emulate an internal ExpressLRS TX module or Wi-Fi TX Backpack. Calling `crossfireTelemetryPush()` or `crossfireTelemetryPop()` in EdgeTX Companion returns `nil`, leaving networked Lua tools stuck offline.
2. **Instant Disk Hot-Reload Without SD Card Swaps**:
   - Iterating on physical radios requires mounting the SD card over USB, copying `.lua` files to `/SCRIPTS/TOOLS/`, ejecting, and relaunching on both a `480x272` color touch handset and a `128x64` monochrome handset. `cmd/edgetx-sim` loads `tools/edgetx/*.lua` directly from disk on click or refresh in `< 50 ms`.
3. **Hardware Guardrails Before Flashing**:
   - Real EdgeTX transmitters run Lua `5.2` (not `5.3`), encode Color LCD font sizes as an exclusive 4-bit enum (`BOLD = 0x0100`, `TINSIZE = 0x0200`, `SMLSIZE = 0x0300`, `MIDSIZE = 0x0400`, `DBLSIZE = 0x0500`), and drop CRSF `0x2D` frames exceeding `64` total wire bytes (`56` payload bytes). The simulator's built-in linter rejects Lua `5.3` operators (`//`, `<<`, `>>`) and invalid `BOLD + SMLSIZE` font enum combinations on load, and enforces the `56`-byte CRSF payload and `0xD5` DVB-S2 CRC8 limits on every packet.
4. **Zero Main-App Bundle Bloat or UI Thread Contention**:
   - End users run `.lua` scripts on physical EdgeTX transmitters, never inside the SlapRF browser UI. Packaging the Fengari Lua VM inside standalone `cmd/edgetx-sim` (default `http://127.0.0.1:8095`) keeps `fengari-web.js` (`340 KB`) and Canvas/Lua timers out of the production `cmd/slaprf` portable binary, PWA, iOS, and Android builds.
5. **Deterministic Multi-Radio Demo Recording**:
   - Physical radio LCDs are difficult to film without glare. `cmd/edgetx-sim` renders two independent transmitters side-by-side (for example a `480x272` TX16S Race Director and a `128x64` Boxer Pilot, or a split-screen view beside live SlapRF Race Control) with DOM-addressable touch hitboxes for automated cursor choreography.

---

## 2. End-to-End Architecture

Physical hardware and `cmd/edgetx-sim` share the exact same `.lua` scripts and Go binary BFF endpoints:

```text
Physical Radio Path:
  tools/edgetx/*.lua (STM32 EdgeTX)
    <-> CRSF 0x2D (addr 0xCE <-> 0xEA, <= 56B payload, CRC8 0xD5)
    <-> ESP8285 TX Backpack (firmware/slaprf_radio_link_backpack, MSP 0x0059 VTX sync)
    <-> Wi-Fi HTTP GET /v1/radio/frame & POST /v1/radio:frame (54-byte binary octet-stream)
    <-> SlapRF Go Server (internal/api/radio_bff_handlers.go)

Simulator Path (cmd/edgetx-sim on :8095):
  tools/edgetx/*.lua (Isolated Fengari lua_State VMs in cmd/edgetx-sim/assets/sim.js)
    <-> Emulated CRSF 0x2D + 56B ceiling + MSP 0x0059 VTX push detector
    <-> Local HTTP proxy (/v1/* on :8095 -> SlapRF Server on :8090)
    <-> SlapRF Go Server (internal/api/radio_bff_handlers.go)
```

### Key Architectural Invariants
- **Zero-JSON Binary BFF**: Go packs and unpacks fixed `54`-byte binary pages (`'S'`, `pageId`, `seq`, `flags`, ...). The ESP8285 Backpack (`80 KB` RAM) performs zero JSON parsing and does not need reflashing when UI pages or fields change.
- **Identity via 6-Byte ExpressLRS UID**: The Backpack (and each simulated handset slot) sends `X-SlapRF-UID: <12-hex>`. Unrecognized radios automatically receive Page `0x1A` (`PAGE_CLAIM_UID`) for one-tap pilot callsign pairing.
- **Pre-Compiled `lua_pcall` + Event-Driven Redraws**: `cmd/edgetx-sim/assets/sim.js` compiles `__ETX_STEP` once per script load and invokes it via `lua_pcall` (zero per-frame `luaL_dostring` compilation). Redraws fire immediately via `requestAnimationFrame` on input or incoming CRSF frames, drop to a `4 Hz` (`250 ms`) idle heartbeat, and pause completely when `document.hidden` is true.

---

## 3. Launching & Developing EdgeTX Lua Apps

1. **Start SlapRF, Hydrate the UX Verification Dataset, and Launch EdgeTX Studio**:
   ```bash
   # Terminal 1: SlapRF dev server on :8090
   go run ./cmd/devserver -web ./web -addr 0.0.0.0:8090

   # Terminal 2: Standalone EdgeTX Lua 5.2 Studio on :8095
   go run ./cmd/edgetx-sim -addr 127.0.0.1:8095 -target http://127.0.0.1:8090 -scripts ./tools/edgetx

   # Terminal 3 (optional): Seed deterministic UX verification simulator dataset
   # (OneEye as Director across Active Open Qualifier, Mid-Tournament Double Elim, and Practice with full RSSI traces)
   python3 ./scripts/seed-ux-sim.py
   # (To regenerate embedded assets after editing internal/tracker/ux_sim_gen.go:)
   go run -tags demo_gen ./cmd/gen-ux-sim-assets
   ```
2. **Edit and Hot-Reload Scripts**:
   - Edit the unified launcher or any sub-module in `tools/edgetx/`:
     - `SlapRF.lua` (Unified launcher & `DIR <-> PILOT` hot-swapper)
     - `SlapRF/boot_color.lua` / `SlapRF/boot_mono.lua` (Splash → Wi-Fi → Pilot Profile → Auto-Role Event Picker)
     - `SlapRF/rd_color.lua` / `SlapRF/rd_mono.lua` (Race Director: Track, Pilots, Queue, Run, Schedule, 3-level Review/RSSI, Profile)
     - `SlapRF/pd_color.lua` / `SlapRF/pd_mono.lua` (Practice Director)
     - `SlapRF/rp_color.lua` / `SlapRF/rp_mono.lua` (Race Pilot)
     - `SlapRF/pp_color.lua` / `SlapRF/pp_mono.lua` (Practice Pilot)
     - `SlapRF/ui_prim.lua` & `SlapRF/ui_net.lua` (Shared 0-LVGL-op primitives, icons, pixel-width clipping, Wi-Fi/keyboard)
   - Click **Reload .lua** (`[data-testid="etx-reload-scripts"]`) in `http://127.0.0.1:8095` to reload directly from disk.
3. **Mandatory Dual-Screen & Lua 5.2 Rules**:
   - **Adaptive Color + TBS-Agent Monochrome**: Every script must detect `local IS_COLOR = (lcd.RGB ~= nil and LCD_W >= 320)` and implement both `drawColorUI` (`480x272` TX16S / TX15 touch + roller) and `drawMonoUI` (`128x64` Boxer / Zorro / TX12 and `212x64` X9D; the RadioMaster Boxer is the smallest supported screen, tiny-screen radios like the Pocket are NOT targeted, and the simulator must always render the simulated radio's true width x height using `10 px` inverted `SOLID` title bars, inverted focus rows, `ERASE` modal overlays with `2 px` drop shadows, and bottom softkeys).
   - **Lua 5.2 Only**: Never use `//`, `<<`, or `>>`. Use `math.floor(a / b)` and `bit32.band`, `bit32.bor`, `bit32.btest`, `bit32.lshift`, `bit32.rshift`.
   - **EdgeTX 2.10 Color LCD Hardware Rendering Rules**:
     - Never combine `BOLD` with `TINSIZE`, `SMLSIZE`, `MIDSIZE`, or `DBLSIZE`. On EdgeTX 2.10/2.11 Color LCD (`gui/colorlcd/fonts.h`), `BOLD` is font index `1` (`0x0100`), not a bitflag: writing `SMLSIZE + BOLD` (`0x0300 + 0x0100`) evaluates to `0x0400` (`MIDSIZE`), causing 2x oversized overflowing text! Use `BOLD` only for standard-size bold text, use `SMLSIZE` (not microscopic `TINSIZE`) for UI pills and IP/status chips, use `lcd.sizeText` plus left-aligned text in `addIconBtn` so uppercase labels never expand leftward into leading icons, and calibrate `vcenter` with physical TX16S optical cap-box heights (`FH_TIN = 9`, `FH_SML = 17`, `FH_STD = 20`, `FH_MID = 29`, `FH_DBL = 36`).
     - Draw rounded boxes (`drawBox`) using only **2** `lcd.drawFilledRectangle` calls (`bord` + `bg`) plus direct-RAM `lcd.drawPoint` corner sculpting, and gate idle `IS_COLOR` redraws on `uiDirty` / `200 ms` ticks. Never use four `lcd.drawFilledCircle` calls (which render 360-degree anti-aliased LVGL arcs leaving corner halo rings) and never loop `1-px` `lcd.drawFilledRectangle` scanlines: in EdgeTX 2.10/2.11 `StandaloneLuaWindow`, every `lcd.drawFilledRectangle` invokes `lv_canvas_draw_rect` (`init_fake_disp` + `malloc` + `free`), so >170 LVGL canvas calls in one synchronous `lua_pcall` frame exceeds STM32 `WDG_DURATION = 500 ms` and trips EdgeTX Emergency Mode. `lcd.drawPoint` writes `*p = value` directly to the RGB565 buffer with zero LVGL overhead, and `cmd/edgetx-sim` enforces a strict `<= 135` LVGL-ops-per-frame watchdog budget.
   - **Export Touch Hitboxes**: Keep `label` and `target` populated in `addBtn(...)` and export `return { init = init, run = run, hitboxes = function() return buttons end }`. Real EdgeTX hardware ignores extra keys on the returned tool table, while `cmd/edgetx-sim` projects them as transparent DOM `<button class="etx-touch-hitbox">` elements over `<canvas>`.
4. **Mandatory Bug-Fix Regression Tests & Automated Verification**:
   - **Every user-reported bug merits a regression test**: Whenever the user identifies a bug (runtime crash, nil/forward-reference lookup, focus/scroll jump, BFF wire-format issue, or visual/state mismatch), add a targeted regression test in standalone Lua test files under `tools/edgetx/tests/*_test.lua` (loaded dynamically by `TestLuaRuntimeTestsWithFengari` in `tools/edgetx/lua_regression_test.go`), static guards in `tools/edgetx/lua_regression_test.go`, and/or Go BFF tests in `internal/api/radio_bff*_test.go` **in the same commit as the fix** — never fix a reported bug without encoding a test that would have caught it.
   ```bash
   # Fengari Lua syntax + 200-local limit + forward-ref guard + runtime smoke tests
   go test -v -count=1 ./tools/edgetx/...

   # Radio binary BFF + Director Queue/Track/Review/Lifecycle/RSSI pagination tests
   go test -v -count=1 ./internal/api -run "TestRadio|TestComputeMarshalRssiWindowPaged"

   # EdgeTX simulator HTTP/proxy tests
   go test -v -count=1 ./internal/edgetxsim/... ./cmd/edgetx-sim

   # Playwright-driven EdgeTX E2E User Journeys (J1-J10 across TX16S Color, Split-Screen Web+Radio, and Boxer 128x64 Mono)
   bash ./scripts/test-e2e.sh --edgetx-only --skip-build
   ```

---

## 4. Recording Demos, Tutorial Videos & Retina Screenshots

`cmd/edgetx-sim` is built for automated capture via `cmd/build-tutorials` (`1920x1080` at `60 FPS`, `uiScale: 1.4` -> `1371x771` logical viewport) and `.agents/skills/doc-screenshots` (`2x` Retina PNG/GIF):

1. **Use Stage Mode or Split-Screen URL Presets**:
   - **Clean Dual-Radio Stage (`TX16S` + `Boxer 128x64`)**:
     `http://127.0.0.1:8095/?stage=1&clean=1&dual=1&sound=1&a=SlapRF_RaceDir.lua&aForm=tx16s_color&b=SlapRF_RacePilot.lua&bForm=boxer_mono&bBl=ice_blue`
   - **Dual `480x272` Color Touch Stage**:
     `http://127.0.0.1:8095/?stage=1&clean=1&dual=1&sound=1&a=SlapRF_RaceDir.lua&aForm=tx16s_color&b=SlapRF_RacePilot.lua&bForm=tx16s_color`
   - **Split Live SlapRF App + Radio Stage**:
     `http://127.0.0.1:8095/?stage=1&clean=1&split=1&appHash=/races&dual=0&sound=1&a=SlapRF_RaceDir.lua&aForm=tx16s_color`
   - **TX16S Picture-in-Picture (PiP) Corner-Dock & Click-to-Enlarge Preview**:
     `http://127.0.0.1:8095/?pip=1&appHash=/practice&a=SlapRF_PracPilot.lua&aUid=7C00FF31A844&aLabel=TX16S+%C2%B7+Practice+Pilot`
     For narrated `1080p60` dual App + TX16S Radio walkthroughs recorded via `cmd/build-tutorials`, set `"radioOverlay"` in `tutorials/<id>/video.json` and use `"expandRadio"`, `"dockRadio"`, and `"radioType"` actions (see [tutorial-videos](../tutorial-videos/SKILL.md)).
2. **Target Virtual Touchscreen Buttons by Semantic DOM Selector (Never Raw Canvas Pixels)**:
   - Touch buttons on Handset `A` or `B`:
     - `[data-etx-hit="A"][data-etx-target="RUN"]` (Home Landing tile into Heat Control)
     - `[data-etx-hit="A"][data-etx-target="BACK"]` (Icon-only `[ < ]` back chevron returning to the previous panel)
     - `[data-etx-hit="A"][data-etx-target="ALERT + VTX"]`
     - `[data-etx-hit="A"][data-etx-target="START HEAT"]`
     - `[data-etx-hit="B"][data-etx-target="I'M READY"]`
     - `[data-etx-hit="B"][data-etx-target="BOARD"]`
     - `[data-etx-hit="B"][data-etx-target="P2 R4"]` (specific ZippyQ Pack 2, Channel R4 slot)
3. **Target Hardware Controls via `data-testid` or Keyboard Shortcuts**:
   - `[data-testid="etx-B-prev-page"]` (`PAGE <`, or `PageUp` / `[`), `[data-testid="etx-B-next-page"]` (`PAGE >`, or `PageDown` / `]`)
   - `[data-testid="etx-B-prev"]` (`Roller Up`, or `ArrowLeft` / `ArrowUp`), `[data-testid="etx-B-next"]` (`Roller Down`, or `ArrowRight` / `ArrowDown`)
   - `[data-testid="etx-B-enter"]` (`Roller Press`, or `Enter`), `[data-testid="etx-B-exit"]` (`RTN`, or `Backspace` / `Escape`)
   - `[data-testid="etx-A-arm"]` (`CH5: SAFE` / `CH5: ARMED` safety lock switch)
4. **Capture Radio Beeps & Haptics in Tutorial Audio**:
   - Pass `sound=1` in the URL (or `"soundMuted": false` in `localStorage["slaprf.sim.edgetx.config.v1"]`). `playTone` and `playHaptic` synthesize through `window.AudioContext`, which `cmd/build-tutorials`'s `webAudioCaptureInitJS` hook records at `48 kHz` stereo with automatic narrator ducking.
