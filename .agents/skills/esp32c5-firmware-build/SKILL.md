---
name: esp32c5-firmware-build
description: >-
  Compile, verify, and stage SlapRF ESP-IDF v5.5.1 firmware images locally for every supported
  board (see Supported Boards). Always build and verify firmware locally before pushing to
  GitHub. Activate when modifying C firmware under firmware/ or updating web/firmware/*.bin.
---

# Building SlapRF Firmware Locally

SlapRF maintains isolated per-board, per-link ESP-IDF projects under `firmware/`. **Always compile and verify firmware locally before pushing to GitHub** (`~/esp/esp-idf-v5.5.1` for `esp32c5`, because `libphy.a` in `v5.5.6` hides `phy_set_freq_i2c`, and `~/esp/esp-idf` `v5.5.6` for `esp32p4`).

## Supported Boards & Projects

| Board | Project Directory | Output (`web/firmware/`) | Hardware Peripherals |
| --- | --- | --- | --- |
| Seeed Studio XIAO ESP32-C5 (**default**) | `firmware/slaprf_xiao_c5_usb/`<br>`firmware/slaprf_xiao_c5_ble/`<br>`firmware/slaprf_xiao_c5_wifi/` | `slaprf-xiao-c5.bin` *(force-tracked)*<br>`slaprf-xiao-c5-ble.bin`<br>`slaprf-xiao-c5-wifi.bin` | Yellow active-low `0603` LED on `GPIO27`; fixed `U.FL` RF trace; `BOOT` on `GPIO28`. |
| Waveshare ESP32-C5-Zero | `firmware/slaprf_waveshare_c5_zero_usb/`<br>`firmware/slaprf_waveshare_c5_zero_ble/`<br>`firmware/slaprf_waveshare_c5_zero_wifi/` | `slaprf-waveshare-c5-zero-usb.bin`<br>`slaprf-waveshare-c5-zero-ble.bin`<br>`slaprf-waveshare-c5-zero-wifi.bin` | `WS2812` RGB LED on `GPIO27` (RMT TX: solid green Hub, solid cyan Spoke, 2 Hz blue BLE pairing, 1 Hz amber waiting, 5 Hz white identify, 2 Hz purple diag, 5 Hz red fault); `GPIO26` SPDT RF switch (`0` = ceramic default, `1` = external `IPEX-1`, `SLAPRF02` byte `[131]` + `ANTENNA 0\|1\|RESET`); `BOOT` on `GPIO28`. |
| Waveshare ESP32-C5-MINI-KIT | `firmware/slaprf_waveshare_c5_mini_kit_usb/`<br>`firmware/slaprf_waveshare_c5_mini_kit_ble/`<br>`firmware/slaprf_waveshare_c5_mini_kit_wifi/` | `slaprf-waveshare-c5-mini-kit-usb.bin`<br>`slaprf-waveshare-c5-mini-kit-ble.bin`<br>`slaprf-waveshare-c5-mini-kit-wifi.bin` | `WS2812` RGB LED (`GPIO27` left side above `RESET`, separate `CHG` LED on right); fixed `ESP32-C5-MINI-1U` `IPEX-4` (`MHF4`) / `MINI-1` PCB RF path (no `GPIO26` RF switch); `BOOT` on `GPIO28`; single native `USB-C` (`303A:1001`). |
| Waveshare ESP32-C5-Pico | `firmware/slaprf_waveshare_c5_pico_usb/`<br>`firmware/slaprf_waveshare_c5_pico_ble/`<br>`firmware/slaprf_waveshare_c5_pico_wifi/` | `slaprf-waveshare-c5-pico-usb.bin`<br>`slaprf-waveshare-c5-pico-ble.bin`<br>`slaprf-waveshare-c5-pico-wifi.bin` | RGB LED on `GPIO27` with **`RGB` byte order** (not `GRB`); fixed `IPEX-4` (`MHF4`) / PCB RF path (no `GPIO26` RF switch); `TCA9554` I2C expander at `0x20`; `BOOT` on `GPIO28`; single native `USB-C` (`303A:1001`). |
| Waveshare ESP32-C5-WIFI6-KIT | `firmware/slaprf_waveshare_c5_wifi6_kit_usb/`<br>`firmware/slaprf_waveshare_c5_wifi6_kit_ble/`<br>`firmware/slaprf_waveshare_c5_wifi6_kit_wifi/` | `slaprf-waveshare-c5-wifi6-kit-usb.bin`<br>`slaprf-waveshare-c5-wifi6-kit-ble.bin`<br>`slaprf-waveshare-c5-wifi6-kit-wifi.bin` | `WS2812B-0807` RGB LED (`IO27`, between `USB` and `UART` Type-C ports); fixed module RF path (`WROOM-1` PCB antenna or `-U`/`-UM` `WROOM-1U` `U.FL`, no `GPIO26` RF switch); `BOOT` on `GPIO28`; flash & stream via **`USB`** port next to `RST` (`303A:1001`). |
| Waveshare ESP32-P4-NANO-WIFI6-DB | `firmware/slaprf_waveshare_p4_nano_wifi6_db_usb/`<br>`firmware/slaprf_waveshare_p4_nano_wifi6_db_ble/`<br>`firmware/slaprf_waveshare_p4_nano_wifi6_db_wifi/`<br>`firmware/slaprf_waveshare_p4_nano_wifi6_db_p4_host/`<br>`firmware/slaprf_waveshare_p4_nano_wifi6_db_p4_prov/` | `slaprf-waveshare-p4-nano-wifi6-db-usb.bin`<br>`slaprf-waveshare-p4-nano-wifi6-db-ble.bin`<br>`slaprf-waveshare-p4-nano-wifi6-db-wifi.bin` | Dual-MCU all-in-one wired/PoE/USB/BLE/Wi-Fi timer (`ESP32-P4` 400 MHz + `IP101GRI` 100 Mbps RMII Ethernet / optional PoE HAT + `CH343` `1A86:55D3` USB-C @ `921600` + onboard `ESP32-C5-MINI-1U` with `IPEX-1` antenna). Zero-wire ESP-Hosted SDIO initial C5 provisioning (`_p4_prov`) + `UART1` (`P4 GPIO14/15` <-> `C5 GPIO8/7`) live bridge & self-OTA (`OTA?` / `OTA BEGIN`); 90% 5.8 GHz RF duty (`600-800 Hz` hop rate) when no wireless Spokes are active. `SLAPRF02` block lives inside the staged C5 app at `0x420000`. |
| Waveshare ESP32-P4-POE-ETH | `firmware/slaprf_p4_poe_bridge/` | `slaprf-p4-poe-bridge.bin` | `ESP32-P4` PoE Ethernet serial bridge (`USB-Serial/JTAG Host` -> `TCP/UDP :5480`). Flashed raw at `0x0` (no `SLAPRF02` block). |

## Critical Hardware & Linker Constraints

- **Reserved 128 KiB SRAM IQ Capture Bank (`0x40820000`..`0x4083FFFF`)**:
  `slaprf_rf58.c` captures raw 80 MS/s 10-bit ADC IQ samples via `adctrig` into `0x40830000`. Static `_bss_end` in the compiled ELF **must stay strictly below `0x40820000`**! Both `build_local*.ps1`, `build_local_waveshare_c5_zero_*.sh`, and `firmware/tools/check_image.sh` enforce this automatically.
- **160-Byte `SLAPRF02` Flash Config Block**:
  Every merged `ESP32-C5` `.bin` must contain the `SLAPRF02` magic block so `internal/firmware.PatchImageForBoard` and `web/src/services/esp_flasher.ts` can stamp board role, 32-bit fingerprint, channel frequencies, label, and `GPIO26` antenna byte (`[131]`) at flash time and recompute the ESP-IDF segment XOR checksum + trailing SHA-256 digest.
- **Wire Protocol Compatibility**:
  Keep Hub and Spokes on matching `WIRE_PROTO_VER` (`4`, verified during Spoke `JOIN`). Spokes run one universal Spoke firmware (`*-usb.bin` / `slaprf-xiao-c5.bin`) across USB, PoE Bridge, Bluetooth, and Wi-Fi Hubs, and mixed XIAO and Waveshare `ESP32-C5` Hubs and Spokes interoperate 100% over `2.4 GHz` ESP-NOW.

---

## 1. Local Build on Linux / macOS (`~/esp/esp-idf-v5.5.1` + `~/esp/esp-idf`)

```bash
# 1. Waveshare ESP32-C5-Zero, C5-MINI-KIT, C5-Pico & C5-WIFI6-KIT (USB, Bluetooth Hub & Wi-Fi 2.4 GHz AP)
bash firmware/tools/build_local_waveshare_c5_zero_usb.sh [/dev/ttyACM0]
bash firmware/tools/build_local_waveshare_c5_zero_ble.sh [/dev/ttyACM0]
bash firmware/tools/build_local_waveshare_c5_zero_wifi.sh [/dev/ttyACM0]
bash firmware/tools/build_local_waveshare_c5_mini_kit_usb.sh [/dev/ttyACM0]
bash firmware/tools/build_local_waveshare_c5_mini_kit_ble.sh [/dev/ttyACM0]
bash firmware/tools/build_local_waveshare_c5_mini_kit_wifi.sh [/dev/ttyACM0]
bash firmware/tools/build_local_waveshare_c5_pico_usb.sh [/dev/ttyACM0]
bash firmware/tools/build_local_waveshare_c5_pico_ble.sh [/dev/ttyACM0]
bash firmware/tools/build_local_waveshare_c5_pico_wifi.sh [/dev/ttyACM0]
bash firmware/tools/build_local_waveshare_c5_wifi6_kit_usb.sh [/dev/ttyACM0]
bash firmware/tools/build_local_waveshare_c5_wifi6_kit_ble.sh [/dev/ttyACM0]
bash firmware/tools/build_local_waveshare_c5_wifi6_kit_wifi.sh [/dev/ttyACM0]

# 2. Seeed Studio XIAO ESP32-C5 (USB, Bluetooth Hub & Wi-Fi 2.4 GHz AP)
bash firmware/tools/build_local_xiao_c5_usb.sh [/dev/ttyACM0]
bash firmware/tools/build_local_xiao_c5_ble.sh [/dev/ttyACM0]
bash firmware/tools/build_local_xiao_c5_wifi.sh [/dev/ttyACM0]

# 3. Waveshare ESP32-P4-NANO-WIFI6-DB all-in-one PoE/USB/BLE/Wi-Fi timer (C5 via v5.5.1 + P4 via v5.5.6)
bash firmware/tools/build_local_waveshare_p4_nano_wifi6_db.sh [/dev/ttyACM0] [usb|ble|wifi]

# 4. Waveshare ESP32-P4 PoE Ethernet Bridge (esp32p4 via ~/esp/esp-idf v5.5.6)
bash firmware/tools/build_local_p4.sh [/dev/ttyACM0]
```

---

## 2. Local Build on Windows (`C:\esp` ESP-IDF v5.5.1)

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\firmware\tools\build_local.ps1 [-FlashPort COM3]
powershell -NoProfile -ExecutionPolicy Bypass -File .\firmware\tools\build_local_ble.ps1 [-FlashPort COM6]
powershell -NoProfile -ExecutionPolicy Bypass -File .\firmware\tools\build_local_waveshare_c5_zero_usb.ps1 [-FlashPort COM5]
powershell -NoProfile -ExecutionPolicy Bypass -File .\firmware\tools\build_local_waveshare_c5_zero_ble.ps1 [-FlashPort COM5]
powershell -NoProfile -ExecutionPolicy Bypass -File .\firmware\tools\build_local_waveshare_c5_wifi6_kit_usb.ps1 [-FlashPort COM5]
powershell -NoProfile -ExecutionPolicy Bypass -File .\firmware\tools\build_local_waveshare_c5_wifi6_kit_ble.ps1 [-FlashPort COM5]
```

---

## 3. Fetching CI Artifacts

```bash
gh run download <RUN_ID> -n firmware -D web/firmware
gh run download <RUN_ID> -n firmware-ble -D web/firmware
gh run download <RUN_ID> -n firmware-waveshare-c5-zero-usb -D web/firmware
gh run download <RUN_ID> -n firmware-waveshare-c5-zero-ble -D web/firmware
gh run download <RUN_ID> -n firmware-waveshare-c5-wifi6-kit-usb -D web/firmware
gh run download <RUN_ID> -n firmware-waveshare-c5-wifi6-kit-ble -D web/firmware
gh run download <RUN_ID> -n firmware-poe-bridge -D web/firmware
```

Note that `web/firmware/*.bin` is ignored by `.gitignore`, while `web/firmware/slaprf-xiao-c5.bin` is force-tracked. When intentionally updating the tracked XIAO USB image in git, stage with `git add -f web/firmware/slaprf-xiao-c5.bin` and run `go test ./internal/firmware/...`.
