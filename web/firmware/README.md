# Compiled Firmware Images

CI (`.github/workflows/firmware.yml`) builds all standalone firmware projects and stages the merged `0x0` flash images here before building the web app, desktop binaries, Android APK, and GitHub Releases:

| File | Source Project | Purpose |
| :--- | :--- | :--- |
| `slaprf-xiao-c5.bin` | `firmware/slaprf_xiao_c5_usb/` | Seeed Studio XIAO ESP32-C5 USB Hub (`H1`) & Spoke (`T1`-`T6`). Force-tracked in git so clean checkouts always flash real firmware. |
| `slaprf-xiao-c5-ble.bin` | `firmware/slaprf_xiao_c5_ble/` | Seeed Studio XIAO ESP32-C5 Bluetooth Hub (`H1`). |
| `slaprf-waveshare-c5-zero-usb.bin` | `firmware/slaprf_waveshare_c5_zero_usb/` | Waveshare ESP32-C5-Zero USB Hub (`H1`) & Spoke (`T1`-`T6`). |
| `slaprf-waveshare-c5-zero-ble.bin` | `firmware/slaprf_waveshare_c5_zero_ble/` | Waveshare ESP32-C5-Zero Bluetooth Hub (`H1`). |
| `slaprf-waveshare-c5-mini-kit-usb.bin` | `firmware/slaprf_waveshare_c5_mini_kit_usb/` | Waveshare ESP32-C5-MINI-KIT USB Hub (`H1`) & Spoke (`T1`-`T6`). |
| `slaprf-waveshare-c5-mini-kit-ble.bin` | `firmware/slaprf_waveshare_c5_mini_kit_ble/` | Waveshare ESP32-C5-MINI-KIT Bluetooth Hub (`H1`). |
| `slaprf-waveshare-c5-pico-usb.bin` | `firmware/slaprf_waveshare_c5_pico_usb/` | Waveshare ESP32-C5-Pico USB Hub (`H1`) & Spoke (`T1`-`T6`). |
| `slaprf-waveshare-c5-pico-ble.bin` | `firmware/slaprf_waveshare_c5_pico_ble/` | Waveshare ESP32-C5-Pico Bluetooth Hub (`H1`). |
| `slaprf-waveshare-c5-wifi6-kit-usb.bin` | `firmware/slaprf_waveshare_c5_wifi6_kit_usb/` | Waveshare ESP32-C5-WIFI6-KIT USB Hub (`H1`) & Spoke (`T1`-`T6`). |
| `slaprf-waveshare-c5-wifi6-kit-ble.bin` | `firmware/slaprf_waveshare_c5_wifi6_kit_ble/` | Waveshare ESP32-C5-WIFI6-KIT Bluetooth Hub (`H1`). |
| `slaprf-p4-poe-bridge.bin` | `firmware/slaprf_p4_poe_bridge/` | Waveshare `ESP32-P4-WIFI6-POE-ETH` PoE Ethernet serial bridge (`:5480`). |

- The web flasher fetches `./firmware/<image>.bin` and patches the 160-byte `SLAPRF02` config block (including byte `[131]` `antenna_mode` for boards with an RF switch) in the browser.
- If `slaprf-xiao-c5.bin` is missing on a minimal build, `cmd/build-web` falls back to a synthetic placeholder image; optional board/BLE images have no placeholder and disable their selector option when absent.
