---
name: slaprf-radio-link-firmware
description: >-
  Build, patch, pack, and verify SlapRF Link EdgeTX radio firmware artifacts: the SlapRF Link TX
  Backpack (ESP8285 & ESP32-C3), the zero-vendor CRSF 0xCE-bridged ExpressLRS 3.6.4 and 4.1.0
  Unified TX images (slaprf-elrs-tx-*.bin + slaprf-elrs-tx-targets.json), the one-shot WebSerial
  dual flasher with automatic binding-phrase/UID preservation, and the ExpressLRS 4.1+ passive
  CRSF MSP UID auto-read protocol. Activate whenever updating radio link firmware, bumping
  ExpressLRS tags, adding a new EdgeTX radio model, or debugging radio USB flashing / UID sync.
---

# SlapRF Radio Link & ExpressLRS Bridge Firmware Guide

SlapRF Link turns an internal ExpressLRS EdgeTX handset into a live Wi-Fi race/practice controller by pairing two chips inside the handset over internal UART (`GPIO 16/17` at `460800` baud):

1. **SlapRF Link TX Backpack** (`ESP8285` or `ESP32-C3`, source in [firmware/slaprf_radio_link_backpack/](../../firmware/slaprf_radio_link_backpack/)): Connects to 2.4 GHz Wi-Fi, discovers the SlapRF server via mDNS/UDP, and relays compact 54-byte binary CRSF (`0xCE`) frames between EdgeTX `SlapRF.lua` and `/v1/radio:frame`.
2. **CRSF `0xCE`-Bridged Main ExpressLRS TX** (`ESP32` or `ESP32-S3`, patches + zero-vendor builder in [firmware/tools/elrs_tx_bridge/](../../firmware/tools/elrs_tx_bridge/)): Stock ExpressLRS `3.x` and `4.x` internal TX modules do not forward extended CRSF `0x2D` frames addressed to `0xCE` across the internal `TxBackpack` / `BackpackOrLogStrm` UART. Our ~60-line patches forward `dest_addr == 0xCE` (`Lua -> Backpack`) and `orig_addr == 0xCE -> 0xEA` (`Backpack -> Lua`) while keeping `MSP` (`$X...`) backpack commands intact and stamping `\xBE\xEF\x53\x52SLAPRF_CRSF_0XCE_V1` into `.rodata`.

> **Zero-Vendor Policy**: Never commit or vendor the upstream ExpressLRS repository into SlapRF. Store **only** the small `.patch` files and [build_elrs_tx_bridge.sh](../../firmware/tools/elrs_tx_bridge/build_elrs_tx_bridge.sh) under `firmware/tools/elrs_tx_bridge/`, plus the compiled `.bin` images and [slaprf-elrs-tx-targets.json](../../web/firmware/slaprf-elrs-tx-targets.json) under `web/firmware/`.

---

## 1. Artifact Matrix & Critical Flash Layout Rules

All outputs live in `web/firmware/` and must end **strictly at the bare application boundary** (no trailing padding or default PostAction tail) so the WebSerial flasher can append a 4-byte-aligned `UnifiedConfiguration` tail directly after the app image.

| Artifact (`web/firmware/`) | MCU / Architecture | Flash Offset Layout inside `.bin` | Notes |
| :--- | :--- | :--- | :--- |
| `slaprf-radio-link-backpack-esp8285.bin` | `ESP8285` | `0x0000` raw app | Appends optional 512-byte `{"uid":[...]}` JSON tail at `align4(len)`. |
| `slaprf-radio-link-backpack-c3.bin` | `ESP32-C3` (RISC-V) | `0x0000` bootloader, `0x8000` partitions, `0xE000` `boot_app0`, `0x10000` app | Keep `(void)pgm_read_byte(ELRS_OTA_TARGET_MARKER);` in `setup()` so `--gc-sections` retains `\xBE\xEF\xCA\xFEESP32C3_TX_BACKPACK` without triggering an Xtensa `Exception (3) LoadStoreError` on ESP8285 `PROGMEM`. |
| `slaprf-elrs-tx-{3.6.4,4.1.0}-esp32-2400.bin` | `ESP32` (`SX1280` 2.4 GHz) | `0x0000..0x0FFF` `0xFF`, **`0x1000` bootloader**, `0x8000` partitions, `0xE000` `boot_app0`, `0x10000` bare app | Covers RadioMaster TX16S Mk2, Boxer, Zorro, Pocket, MT12; Jumper T15, T20, T-Pro S, Bumblebee; Radiomaster/Helloradio V16/V14, etc. |
| `slaprf-elrs-tx-{3.6.4,4.1.0}-esp32-lr1121.bin` | `ESP32` (`LR1121` Dual-Band) | `0x0000..0x0FFF` `0xFF`, **`0x1000` bootloader**, `0x8000` partitions, `0xE000` `boot_app0`, `0x10000` bare app | Covers RadioMaster TX16S Mk2/Mk3 Gemini Xrossband, GX12, TX15 LR1121, Jumper T20 V2 Gemini, etc. |
| `slaprf-elrs-tx-{3.6.4,4.1.0}-esp32s3-2400.bin` | `ESP32-S3` (`SX1280` 2.4 GHz) | **`0x0000` bootloader**, `0x8000` partitions, `0xE000` `boot_app0`, `0x10000` bare app | Note `ESP32-S3` ROM loads bootloader at `0x0000` (not `0x1000`). |
| `slaprf-elrs-tx-targets.json` | Metadata JSON | Maps all `SupportedRadioId`s -> `slug`, `product_name`, `lua_name`, `layout` | Extracted from upstream `ExpressLRS/targets` (`targets.json` + `TX/*.json`) during `build_elrs_tx_bridge.sh`. |

### Partition Preservation Invariant (Never Wipe NVS or LittleFS/SPIFFS)
When flashing a Main ELRS TX in [web/src/services/radio_flasher.ts](../../web/src/services/radio_flasher.ts) (`buildUnifiedElrsTxWriteFlashOptions`), **never write a contiguous `0x0` blob across `0x9000..0xDFFF`**. Always split `writeFlash` into 3 segments leaving NVS (`0x9000`, per-model packet rates/power/telemetry) and SPIFFS/LittleFS (`0x290000+`, `/options.json` & `/hardware.json`) untouched:
1. `[0x1000` (ESP32) or `0x0000` (ESP32-S3) `.. 0x8FFF]` (bootloader + partition table)
2. `[0xE000 .. 0xFFFF]` (`boot_app0` -> resets active OTA slot cleanly to `ota_0` at `0x10000`)
3. `[0x10000 .. end]` (bare app + `128 B` `product_name` + `32 B` `lua_name` + `512 B` preserved `options` JSON + `2048 B` `hardware` layout JSON)

---

## 2. Building the Firmware Locally

PlatformIO (`pio`) is installed at `~/.slaprf/py-bench/bin/pio` (both scripts auto-detect `PATH`, `~/.slaprf/py-bench/bin/pio`, and `~/.platformio/penv/bin/pio`).

### A. Build SlapRF Link TX Backpack (`ESP8285` + `ESP32-C3`, ~5s)
```bash
bash firmware/tools/build_slaprf_radio_link_backpack.sh
```
Compiles [firmware/slaprf_radio_link_backpack/src/main.cpp](../../firmware/slaprf_radio_link_backpack/src/main.cpp) (invoking `go run ./cmd/backpack-web-embed` via `scripts/embed_web.py`), stages `slaprf-radio-link-backpack-esp8285.bin` and merged `slaprf-radio-link-backpack-c3.bin` into `web/firmware/`, and verifies `0xE9` magic and `ELRS_OTA_TARGET_MARKER`.

### B. Build Patched ExpressLRS `3.6.4` & `4.1.0` Unified TX Images (~4.5m)
```bash
bash firmware/tools/elrs_tx_bridge/build_elrs_tx_bridge.sh
```
What [build_elrs_tx_bridge.sh](../../firmware/tools/elrs_tx_bridge/build_elrs_tx_bridge.sh) does automatically:
1. Clones `ExpressLRS/targets` and `ExpressLRS/ExpressLRS` at pinned tags `3.6.4` (`b61c9e24305b2f80046a5e0b3c4edf56c4f059a3`) and `4.1.0` (`a9d4a9cb5b5687c4c9d7e9e7fbdf44ad93651da6`) into an ephemeral `/tmp/slaprf-elrs-tx-bridge.*` directory (deleted on exit unless `--keep-temp` is passed).
2. Applies [elrs-3.6.4-crsf-backpack.patch](../../firmware/tools/elrs_tx_bridge/elrs-3.6.4-crsf-backpack.patch) and [elrs-4.1.0-crsf-backpack.patch](../../firmware/tools/elrs_tx_bridge/elrs-4.1.0-crsf-backpack.patch).
3. Applies three non-interactive build guards inside `/tmp`:
   - Prepends PlatformIO's `tool-esptoolpy` to `sys.path` (`sys.path.insert(0, ...)`) so host Python environments with newer `esptool` never fail on `from esptool.cmds import make_image`.
   - Appends `-DRegulatory_Domain_FCC_915` to `user_defines.txt` so dual-band `LR1121` targets compile cleanly (runtime `"domain"` in the Unified JSON tail overrides this per user).
   - Redirects `< /dev/null` on `pio run` so `UnifiedConfiguration.py` never blocks waiting on an interactive TTY target menu.
4. Strips any default PostAction tail via ESP32 segment parsing (`findFirmwareEnd()`), asserts `\xBE\xEF\x53\x52SLAPRF_CRSF_0XCE_V1` sits within the first `32 KiB` of the app image (required for fast `460800`-baud bootloader signature inspection), packs all 6 `.bin` files + `slaprf-elrs-tx-targets.json` into `web/firmware/`.

> **Bumping our Main ELRS TX patch sub-version or an upstream ExpressLRS `3.x` / `4.x` release tag**:
> - Whenever changing our Main ELRS TX patch (`elrs-*-crsf-backpack.patch`), increment `SLAPRF_BRIDGE_REV` (`"1"` -> `"2"` -> `"3"`, stamping `\xBE\xEF\x53\x52SLAPRF_CRSF_0XCE_V<N>` into `.rodata` and `"marker"` in `slaprf-elrs-tx-targets.json`) at the top of [build_elrs_tx_bridge.sh](../../firmware/tools/elrs_tx_bridge/build_elrs_tx_bridge.sh). `shouldSkipMainTxFlash` compares both `bridgeRevision` (`_V<N>`) and `releases[major]` (`3.6.4`, `4.1.0`, ...) against the installed Main TX image so radios on an older bridge sub-version or older ELRS patch release are upgraded automatically without checking **Force re-flash**.
> - To update an upstream ELRS tag, run `bash firmware/tools/elrs_tx_bridge/build_elrs_tx_bridge.sh --keep-temp`, update `ELRS_3_TAG`/`ELRS_3_SHA` or `ELRS_4_TAG`/`ELRS_4_SHA`, refresh the `git diff` into the `.patch` file inside `firmware/tools/elrs_tx_bridge/`, and re-run without `--keep-temp` to verify a clean ephemeral build.

### C. Stage Assets into Docs, Dev Server & Static Bundles
Whenever any file in `web/firmware/` or `web/src/` changes:
```bash
# 1. Stage into docs-site/static/firmware/ and rebuild docs-radio-flasher.js
#    IMPORTANT: Omit -skip-firmware whenever web/firmware/*.bin or slaprf-elrs-tx-targets.json changed!
go run ./cmd/build-docs -web ./web -docs ./docs-site -out ./_site/docs -base-url /docs/

# 2. Confirm git status has zero vendored ExpressLRS files
git status -s
```
If adding a **new** firmware filename, register it in all 4 Go asset pipeline locations:
- [internal/firmware/firmware.go](../../internal/firmware/firmware.go) (+ image count test in [internal/firmware/hub_link_test.go](../../internal/firmware/hub_link_test.go))
- [internal/portable/firmware_cache.go](../../internal/portable/firmware_cache.go)
- [cmd/build-web/main.go](../../cmd/build-web/main.go)
- [cmd/build-docs/main.go](../../cmd/build-docs/main.go)

---

## 3. One-Shot WebSerial Dual Flash & Binding Phrase Preservation

Implemented in [web/src/services/radio_flasher.ts](../../web/src/services/radio_flasher.ts) (`flashRadioOneShotWithEsptool`):

1. **Enter Main ELRS TX Bootloader at `115200` Baud (`enterEdgeTxMainTxBootloader`)**:
   Wraps the serial port (`wrapEdgeTxSerialPort`) so every `open()` asserts `DTR=true` with a `16 KB` buffer, pulses a `50 ms` USB Serial Break, and runs `set pulses 0` -> `set rfmod 0 power off` -> `set rfmod 0 bootpin 1` -> `set rfmod 0 power on` -> `set rfmod 0 bootpin 0` -> `serialpassthrough rfmod 0 115200`.
   - **Why `115200` first**: ESP32 ROM bootloaders boot at `115200` baud (`ESP_ROM_BAUD`), and EdgeTX's `cliSerialPassthrough` dynamically mirrors the host USB CDC `baudRate` onto `rfmod 0` UART (`cliGetBaudRate()`). Small header reads run at `115200`, while optional `~1.5 MB` Main TX backups (`readFlashFastWithFallback`) upgrade via `trySwitchStubBaud` to `460800` using `64 KB` MD5-verified windows with `max_in_flight = 1` (`2 KB` stop-and-wait flow control, avoiding `esptool-js`'s `max_in_flight = 64` STM32 RX buffer overflow and `O(N²)` buffer copies) and automatically downgrade back to `115200` from the failed `64 KB` window if any read/MD5 check fails. `writeFlash` (`Host -> ESP32` with 10-byte ACKs) also runs at `460800` with safe `115200` fallback.
2. **Fast Bootloader Signature Inspection (`inspectInstalledElrsSignature`)**:
   Reads `0x8000` partition table + `0xE000` `otadata` (resolving active `ota_0` vs `ota_1`) + first `32 KiB` of the active app:
   - Validates `\xBE\xEF\xCA\xFE<TARGET_NAME>` against the user-selected radio (`validateDetectedElrsTargetAgainstRadio`) to block wrong-radio flashes.
   - Detects installed major ELRS generation (`3.x` -> flash `3.6.4`; `4.x` -> flash `4.1.0`) by scanning the `±160 B` window around `\xBE\xEF\xCA\xFE` (avoiding false matches on `esp-idf: v4.4.5` at `+0x3a`).
   - Checks `\xBE\xEF\x53\x52SLAPRF_CRSF_0XCE_V<N>` and installed ELRS semver against `slaprf-elrs-tx-targets.json` (`marker` + `releases[major]`) — if the installed bridge sub-version `<N>` and ELRS release are already current, **skips Main ELRS TX flashing completely** and proceeds straight to the TX Backpack; if either is older, **automatically upgrades Main ELRS TX** even when **Force re-flash** is unchecked.
3. **100% Automatic Binding Phrase / UID Preservation (`extractPreservedElrsOptions`)**:
   Never ask the user to type their binding phrase in the USB flasher. Extracts `uid`, `domain`, `flash-discriminator`, Wi-Fi credentials, and timing options in exact ExpressLRS precedence order:
   1. SPIFFS (`3.x`) / LittleFS (`4.x`) `/options.json` Web-UI overrides (when `"customised": true` and `flash-discriminator` matches), merged on top of:
   2. Active `ota_0`/`ota_1` `UnifiedConfiguration` JSON tail (`locateFlashFirmwareEnd`), or
   3. Legacy non-Unified `3.0` `flashedOptions` binary struct, or
   4. ESP32 factory eFuse MAC (`efuseMacToElrsUid`, clearing multicast bit 0) when the radio had no custom binding phrase.
4. **Universal Single-Session Transition to TX Backpack (`EdgeTX 2.11+` CLI + `EdgeTX 2.8–2.10` `SBLP`)**:
   - First triggers a full **RTC-domain hardware reset** of the Main ESP32 TX from the `esptool-js` stub (`rebootEsp32FromStub`: unlocks `RTC_CNTL_WDTWPROTECT_REG` `0x50D83AA1` and arms `RTC_CNTL_WDTCONFIG0_REG` with `RTC_WDT_STG_SEL_RESET_RTC = 4` on `0x3FF4808C` ESP32 / `0x60008098` ESP32-S3; unlike `RTC_CNTL_SW_SYS_RST`, an RTC WDT reset re-samples `GPIO0 = HIGH` so the bridged Main ELRS TX exits `DOWNLOAD_BOOT` and boots `SPI_FAST_FLASH_BOOT` cleanly).
   - Next, pulses a `50 ms` USB Break and probes `"\n"` (`stopIfSilent = true`):
     - **EdgeTX versions with Break exit** return to the `> ` CLI prompt (`cliResponded === true`) and execute the CLI `bootpin 1/0` backpack passthrough sequence.
     - **EdgeTX `2.8–2.11.0`** stays inside `while (usbPlugged())` passthrough (`cliResponded === false`): `triggerInPassthroughBackpackBootloader` aborts before sending ASCII CLI text, waits `2.1 s` for the newly reset Main ELRS TX to finish `setup()` and switch `CRSFHandset` to `400000` uninverted autobaud, and sends **one single** CRC-valid CRSF `0x2D` `"SBLP"` frame (`[0xEE, 0x08, 0x2D, 0xCE, 0xEA, 'S', 'B', 'L', 'P', 0xAD]`) with zero trailing bytes (preventing any late `400000`-baud byte from landing in `UART0`'s `460800`-baud RX ringbuffer during the `250 ms` ESP8285 reset and mis-training ESP8285 ROM autobaud). Our patched `devBackpack.cpp` cleanly tears down `CRSFHandset::Port` and `backpack` (`end()`), clears `UART_AUTOBAUD_EN`/`UART_GLITCH_FILT_EN`, allocates `16384`-byte buffers *before* `begin()`, opens both UARTs at `460800` `SERIAL_8N2` (2 TX stop bits / 1 RX stop bit via ESP32 `dl1_en`, preventing inter-byte framing drift on ESP8285's 26 MHz crystal), drains `uplink->available()`, and bridges straight to the TX Backpack ROM bootloader without ever leaving EdgeTX passthrough.

### Adding a New Supported EdgeTX Radio Model
1. Add the radio ID -> upstream `ExpressLRS/targets` `[category, key]` mapping to `RADIO_NAME_MAP` inside [firmware/tools/elrs_tx_bridge/build_elrs_tx_bridge.sh](../../firmware/tools/elrs_tx_bridge/build_elrs_tx_bridge.sh) and regenerate `web/firmware/slaprf-elrs-tx-targets.json`.
2. Add the `SupportedRadioId` and `SUPPORTED_RADIOS` entry (`backpackChip`, `elrsTxSlug`, `screenType`: `"color"` vs `"mono"`) in [web/src/services/radio_flasher.ts](../../web/src/services/radio_flasher.ts).

---

## 4. Automatic ExpressLRS 4.1+ Lua UID Sync (Zero Bind Mode)

Even if a backpack was flashed over wireless OTA (without USB pre-seeding) or the pilot later changed their binding phrase using ExpressLRS 4.1's `ExpressLRS Bind` Lua tool:

- Both Color ([tools/edgetx/SlapRF/boot_color.lua](../../tools/edgetx/SlapRF/boot_color.lua)) and Monochrome ([tools/edgetx/SlapRF/mb_claim.lua](../../tools/edgetx/SlapRF/mb_claim.lua), kept out of resident `SlapRF.lua` to preserve the STM32F407 Boxer RAM budget enforced by `TestMonoScriptsFitBoxerRAMBudget`) passively send ExpressLRS 4.1's official `CRSF_FRAMETYPE_MSP_REQ` (`0x7A`) query whenever the backpack reports unsynced UID:
  ```lua
  -- dest=0xEE (ELRS TX), orig=0xEA (Handset), MSPv1 hdr=0x30, len=1, MSP_ELRS_RXTX_CONFIG=0x2D, subcmd UID=0x00, xorCrc=0x2C
  crossfireTelemetryPush(0x7A, { 0xEE, 0xEA, 0x30, 0x01, 0x2D, 0x00, 0x2C })
  ```
- ExpressLRS `4.1+` (`RxTxEndpoint::handleMspGetRxTxConfig`) replies in `< 20 ms` without entering RF Bind mode:
  `cmd = 0x7B` (`CRSF_FRAMETYPE_MSP_RESP`), `d = { 0xEA, 0xEE, 0x30, 0x07, 0x2D, 0x00, UID[0..5], mspCrc }`.
- Lua clears multicast bit 0 (`bit32.band(UID[0], 0xFE)`), marks `elrsUidSynced = true` silently (skipping the `"Sync ELRS Radio (2/3)"` / `"SYNC ELRS UID"` prompt screen), and persists the 12-char hex UID to the backpack EEPROM via `CMD_BP_SET_PHRASE` (`0x0C`, `arg0 = 1`, `extraStr = "18E455B9021C"`).
- On older `3.x` modules that do not answer `0x7A` (if not already pre-seeded via USB), Lua falls back cleanly to the `0x2C`/`0x2D` `Bind` parameter discovery screen.

---

## 5. Verification Checklist

Always run all three test suites after modifying backpack C++, flasher TypeScript, or EdgeTX Lua:
```bash
go test -count=1 ./internal/firmware/... ./internal/portable/...
go test -count=1 ./tools/edgetx/...
go test -count=1 ./web/...
```
