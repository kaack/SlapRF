# SlapRF Timer Firmware

ESP-IDF `v5.5.1` firmware for `ESP32-C5` gate timers and ESP-IDF `v5.5.6` firmware for the `ESP32-P4` PoE Ethernet bridge. Each board and link mode lives in its own isolated ESP-IDF project directory so board-specific peripherals never pollute shared components:

1. **`firmware/slaprf_xiao_c5_usb/` -> `slaprf-xiao-c5.bin`**:
   Seeed Studio XIAO ESP32-C5 USB Hub (`H1`) and wireless Spoke (`T1` to `T6`) image.
2. **`firmware/slaprf_xiao_c5_ble/` -> `slaprf-xiao-c5-ble.bin`**:
   Seeed Studio XIAO ESP32-C5 Bluetooth Hub (`H1`) image (`2M PHY`, `MTU 247`, phase-locked `10 ms` intervals).
3. **`firmware/slaprf_waveshare_c5_zero_usb/` -> `slaprf-waveshare-c5-zero-usb.bin`**:
   Waveshare ESP32-C5-Zero USB Hub (`H1`) and wireless Spoke (`T1` to `T6`) image (`WS2812` RGB LED on `GPIO27` + `GPIO26` RF antenna switch).
4. **`firmware/slaprf_waveshare_c5_zero_ble/` -> `slaprf-waveshare-c5-zero-ble.bin`**:
   Waveshare ESP32-C5-Zero Bluetooth Hub (`H1`) image.
5. **`firmware/slaprf_waveshare_c5_mini_kit_usb/` -> `slaprf-waveshare-c5-mini-kit-usb.bin`**:
   Waveshare ESP32-C5-MINI-KIT USB Hub (`H1`) and wireless Spoke (`T1` to `T6`) image (`WS2812` RGB LED on `GPIO27` + fixed `ESP32-C5-MINI-1U` `IPEX-4` / `MINI-1` PCB antenna).
6. **`firmware/slaprf_waveshare_c5_mini_kit_ble/` -> `slaprf-waveshare-c5-mini-kit-ble.bin`**:
   Waveshare ESP32-C5-MINI-KIT Bluetooth Hub (`H1`) image.
7. **`firmware/slaprf_waveshare_c5_pico_usb/` -> `slaprf-waveshare-c5-pico-usb.bin`**:
   Waveshare ESP32-C5-Pico USB Hub (`H1`) and wireless Spoke (`T1` to `T6`) image (`RGB` LED on `GPIO27` with RGB byte order + fixed module antenna).
8. **`firmware/slaprf_waveshare_c5_pico_ble/` -> `slaprf-waveshare-c5-pico-ble.bin`**:
   Waveshare ESP32-C5-Pico Bluetooth Hub (`H1`) image.
7. **`firmware/slaprf_waveshare_c5_wifi6_kit_usb/` -> `slaprf-waveshare-c5-wifi6-kit-usb.bin`**:
   Waveshare ESP32-C5-WIFI6-KIT USB Hub (`H1`) and wireless Spoke (`T1` to `T6`) image (`WS2812` RGB LED on `GPIO27` + fixed module antenna).
8. **`firmware/slaprf_waveshare_c5_wifi6_kit_ble/` -> `slaprf-waveshare-c5-wifi6-kit-ble.bin`**:
   Waveshare ESP32-C5-WIFI6-KIT Bluetooth Hub (`H1`) image.
9. **`firmware/slaprf_waveshare_p4_nano_wifi6_db_{usb,ble,wifi,p4_host,p4_prov}/` -> `slaprf-waveshare-p4-nano-wifi6-db-{usb,ble,wifi}.bin`**:
   Waveshare `ESP32-P4-NANO-WIFI6-DB` all-in-one PoE / 100 Mbps Ethernet, USB-C (`921600`), Bluetooth, and Wi-Fi gate timer (`ESP32-P4` host + zero-wire SDIO/UART-managed onboard `ESP32-C5-MINI-1U`, 90% `5.8 GHz` RF duty / up to `800 Hz` hop rate when no wireless Spokes are active).
10. **`firmware/slaprf_p4_poe_bridge/` -> `slaprf-p4-poe-bridge.bin`**:
    Waveshare `ESP32-P4-WIFI6-POE-ETH` USB-to-PoE Ethernet serial bridge (`TCP/UDP :5480`).

All `ESP32-C5` images run `500 Hz` on-chip multi-pass `5.8 GHz` sweeps (`5` passes per `10 ms` tick combined via trimmed linear mean into `100 Hz` `0.5 dB` samples) and send 4-sweep sliding windows every `20 ms` over `6 Mbps` OFDM ESP-NOW at `+20 dBm`.

```text
firmware/
  slaprf_xiao_c5_usb/               Seeed XIAO ESP32-C5 USB Hub & Spoke (components/slaprf_radio)
  slaprf_xiao_c5_ble/               Seeed XIAO ESP32-C5 Bluetooth Hub (components/slaprf_ble_link)
  slaprf_waveshare_c5_zero_usb/     Waveshare ESP32-C5-Zero USB Hub & Spoke (components/slaprf_radio)
  slaprf_waveshare_c5_zero_ble/     Waveshare ESP32-C5-Zero Bluetooth Hub (components/slaprf_ble_link)
  slaprf_waveshare_c5_mini_kit_usb/ Waveshare ESP32-C5-MINI-KIT USB Hub & Spoke (components/slaprf_radio)
  slaprf_waveshare_c5_mini_kit_ble/ Waveshare ESP32-C5-MINI-KIT Bluetooth Hub (components/slaprf_ble_link)
  slaprf_waveshare_c5_pico_usb/     Waveshare ESP32-C5-Pico USB Hub & Spoke (components/slaprf_radio)
  slaprf_waveshare_c5_pico_ble/     Waveshare ESP32-C5-Pico Bluetooth Hub (components/slaprf_ble_link)
  slaprf_waveshare_c5_wifi6_kit_usb/ Waveshare ESP32-C5-WIFI6-KIT USB Hub & Spoke (components/slaprf_radio)
  slaprf_waveshare_c5_wifi6_kit_ble/ Waveshare ESP32-C5-WIFI6-KIT Bluetooth Hub (components/slaprf_ble_link)
  slaprf_waveshare_p4_nano_wifi6_db_usb/     ESP32-P4-NANO-WIFI6-DB C5 Wired/Spoke coprocessor (esp32c5)
  slaprf_waveshare_p4_nano_wifi6_db_ble/     ESP32-P4-NANO-WIFI6-DB C5 Bluetooth Hub coprocessor (esp32c5)
  slaprf_waveshare_p4_nano_wifi6_db_wifi/    ESP32-P4-NANO-WIFI6-DB C5 Wi-Fi Hub coprocessor (esp32c5)
  slaprf_waveshare_p4_nano_wifi6_db_p4_host/ ESP32-P4-NANO-WIFI6-DB P4 Ethernet/USB host & C5 UART OTA (esp32p4)
  slaprf_waveshare_p4_nano_wifi6_db_p4_prov/ ESP32-P4-NANO-WIFI6-DB P4 zero-wire SDIO C5 provisioner (esp32p4)
  slaprf_p4_poe_bridge/             Waveshare ESP32-P4 PoE Ethernet Bridge (esp32p4)
  tools/                            CI, RAM probe, and local build / flash / verification scripts
```

## ESP32-C5 Board Comparison

All supported `ESP32-C5` boards run the identical `WIRE_PROTO_VER = 2` protocol and `SLAPRF02` config block, so Hubs and Spokes from different boards mix and match on the same track:

| Feature | Seeed Studio XIAO ESP32-C5 | Waveshare ESP32-C5-Zero | Waveshare ESP32-C5-MINI-KIT | Waveshare ESP32-C5-Pico | Waveshare ESP32-C5-WIFI6-KIT |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Status LED (`GPIO27`) | Yellow `0603` SMD (pulse patterns) | `WS2812` RGB via RMT (`GRB`) | `WS2812` RGB via RMT (`GRB`) | RGB LED via RMT (`RGB`) | `WS2812` RGB via RMT (`IO27` between USB ports) |
| Antenna Selection | Fixed trace to `U.FL` socket | `GPIO26` SPDT (`0` = ceramic, `1` = `IPEX-1`) | Fixed module antenna (`MINI-1U` `IPEX-4` or `MINI-1` PCB) | Fixed module antenna (`IPEX-4` `-U` or PCB) | Fixed module antenna (`WROOM-1` PCB or `-U` `U.FL`) |
| `BOOT` Button | `GPIO28` (bottom-right `B`) | `GPIO28` (top-left `B`) | `GPIO28` (bottom-right `BOOT`) | `GPIO28` (`BOOT`) | `GPIO28` (above `UART` port) |
| Flash | `8 MB` (`4 MB` partition) | `4 MB` (`ESP32-C5HF4`) | `4 MB` (`ESP32-C5-MINI-1U`) | `4 MB` (`ESP32-C5HF4`) | `16 MB` / `32 MB` (`8 MB` PSRAM) |

## Building

**CI (default path):** [`.github/workflows/firmware.yml`](../.github/workflows/firmware.yml) compiles all eight `ESP32-C5` projects with ESP-IDF **v5.5.1** and the `ESP32-P4` bridge with ESP-IDF **v5.5.6**. All images are staged into the web flasher, desktop binaries, Android APK, and GitHub Releases.

**Locally on Linux or macOS** (`~/esp/esp-idf-v5.5.1` for `esp32c5`, `~/esp/esp-idf` `v5.5.6` for `esp32p4`):

```bash
# Waveshare ESP32-C5-Zero & ESP32-C5-MINI-KIT (USB + BLE)
bash firmware/tools/build_local_waveshare_c5_zero_usb.sh [/dev/ttyACM0]
bash firmware/tools/build_local_waveshare_c5_zero_ble.sh [/dev/ttyACM0]
bash firmware/tools/build_local_waveshare_c5_mini_kit_usb.sh [/dev/ttyACM0]
bash firmware/tools/build_local_waveshare_c5_mini_kit_ble.sh [/dev/ttyACM0]
bash firmware/tools/build_local_waveshare_c5_pico_usb.sh [/dev/ttyACM0]
bash firmware/tools/build_local_waveshare_c5_pico_ble.sh [/dev/ttyACM0]

# Waveshare ESP32-C5-WIFI6-KIT (USB + BLE; connect native USB port next to RST)
bash firmware/tools/build_local_waveshare_c5_wifi6_kit_usb.sh [/dev/ttyACM0]
bash firmware/tools/build_local_waveshare_c5_wifi6_kit_ble.sh [/dev/ttyACM0]

# Seeed Studio XIAO ESP32-C5 (USB + BLE)
bash firmware/tools/build_local_xiao_c5_usb.sh [/dev/ttyACM0]
bash firmware/tools/build_local_xiao_c5_ble.sh [/dev/ttyACM0]

# Waveshare ESP32-P4-NANO-WIFI6-DB all-in-one PoE / USB / BLE / Wi-Fi timer
bash firmware/tools/build_local_waveshare_p4_nano_wifi6_db.sh [/dev/ttyACM0] [usb|ble|wifi]

# Waveshare ESP32-P4 PoE Bridge
bash firmware/tools/build_local_p4.sh [/dev/ttyACM0]
```

**Locally on Windows** (ESP-IDF `v5.5.1` installed in `C:\esp`):

```powershell
firmware\tools\build_local.ps1 [-FlashPort COM3]
firmware\tools\build_local_ble.ps1 [-FlashPort COM6]
firmware\tools\build_local_waveshare_c5_zero_usb.ps1 [-FlashPort COM5]
firmware\tools\build_local_waveshare_c5_zero_ble.ps1 [-FlashPort COM5]
firmware\tools\build_local_waveshare_c5_mini_kit_usb.ps1 [-FlashPort COM5]
firmware\tools\build_local_waveshare_c5_mini_kit_ble.ps1 [-FlashPort COM5]
firmware\tools\build_local_waveshare_c5_pico_usb.ps1 [-FlashPort COM5]
firmware\tools\build_local_waveshare_c5_pico_ble.ps1 [-FlashPort COM5]
firmware\tools\build_local_waveshare_c5_wifi6_kit_usb.ps1 [-FlashPort COM5]
firmware\tools\build_local_waveshare_c5_wifi6_kit_ble.ps1 [-FlashPort COM5]
```

`tools/check_image.sh` verifies that static code and data end below the `128 KiB` ADC capture bank at `0x40820000`, that the PHY capture symbols are linked, and that the `SLAPRF02` block is present.

**Per-board settings are patched at flash time.** `internal/firmware.PatchImageForBoard` and `web/src/services/esp_flasher.ts` locate the 160-byte `SLAPRF02` block in the compiled image, write the role, 32-bit fingerprint, 8 pilot frequencies, timer label, and `GPIO26` antenna byte (`[131]`), and recompute the ESP-IDF segment checksum and trailing SHA-256 digest.

## Wire Protocol

- **Matching firmware versions:** Keep the Hub and all Spokes on matching firmware (`WIRE_PROTO_VER = 2` is checked on Spoke `JOIN`).
- **`SLAPRF02` 160-byte config block:** Defined in `internal/firmware/image.go` and `web/src/services/esp_flasher.ts`.
- **Hub & Spoke binary frames:** `0.5 dB` sliding window `0xC5 0x60`, single sweep `0xC5 0x61`, Hello `0xC5 0x5A`, Join `0xC5 0x5B`, Assign `0xC5 0x5C`, Sync Beacon `0xC5 0x5D`, and Channel Table `0xC5 0x5E`. Decoded on the host in `internal/ingest/hub_frames.go`.
- **Bluetooth Hub GATT protocol:** Documented in [`docs/ble-hub-protocol.md`](../docs/ble-hub-protocol.md).

## 5.8 GHz Sensing on the ESP32-C5

[`slaprf_xiao_c5_usb/components/slaprf_radio/slaprf_rf58.c`](slaprf_xiao_c5_usb/components/slaprf_radio/slaprf_rf58.c) measures `5.8 GHz` VTX signal strength using the `ESP32-C5` ADC capture engine (hardware facts documented in [FPVGateC5MK `docs/RADIO_INTERNALS.md`](https://github.com/LouisHitchcock/FPVGateC5MK/blob/main/docs/RADIO_INTERNALS.md)):

- **Raw ADC capture:** `adctrig` (`CONFIG_ESP_PHY_ENABLE_CERT_TEST=y`) writes 10-bit I/Q samples at `80 MS/s` into SRAM at `0x40830000`. The `128 KiB` SRAM bank `0x40820000` to `0x4083FFFF` is reserved from the heap.
- **Fast hops:** `phy_set_chanfreq(5180, 1)` calibrates the `5 GHz` band once at boot; each channel hop moves the PLL with `phy_set_rf_freq_offset` at fixed RX gain (`force_rx_gain`).
- **Band power:** Tunes the local oscillator `10 MHz` below the pilot channel, mixes down, and integrates Hann-windowed 8-sample blocks across `5180` to `5917 MHz` (including Raceband `R8`). Boscam `E7` and `E8` (`5925` / `5945 MHz`) sit above PLL range.

**Licensing note:** [esp-sdr](https://github.com/ESPARGOS/esp-sdr) is GPL-3.0. FPVGateC5MK and FPVGateC5RX are CC BY-NC-SA 4.0. Hardware facts (register addresses, call order, timings) are implemented independently in SlapRF.
