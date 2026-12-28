# Compiled Firmware Images

CI (`.github/workflows/firmware.yml`) builds all standalone firmware projects and stages the merged `0x0` flash images here before building the web app, desktop binaries, Android APK, and GitHub Releases:

| File | Source Project | Purpose |
| :--- | :--- | :--- |
| `slaprf-xiao-c5.bin` | `firmware/slaprf_xiao_c5_usb/` | Seeed Studio XIAO ESP32-C5 USB Hub (`H1`) & Spoke (`T1`-`T6`). Force-tracked in git so clean checkouts always flash real firmware. |
| `slaprf-xiao-c5-ble.bin` | `firmware/slaprf_xiao_c5_ble/` | Seeed Studio XIAO ESP32-C5 Bluetooth Hub (`H1`). |
| `slaprf-xiao-c5-wifi.bin` | `firmware/slaprf_xiao_c5_wifi/` | Seeed Studio XIAO ESP32-C5 Wi-Fi Hub (`H1`, Hotspot & Join Network). |
| `slaprf-waveshare-c5-zero-usb.bin` | `firmware/slaprf_waveshare_c5_zero_usb/` | Waveshare ESP32-C5-Zero USB Hub (`H1`) & Spoke (`T1`-`T6`). |
| `slaprf-waveshare-c5-zero-ble.bin` | `firmware/slaprf_waveshare_c5_zero_ble/` | Waveshare ESP32-C5-Zero Bluetooth Hub (`H1`). |
| `slaprf-waveshare-c5-zero-wifi.bin` | `firmware/slaprf_waveshare_c5_zero_wifi/` | Waveshare ESP32-C5-Zero Wi-Fi Hub (`H1`). |
| `slaprf-waveshare-c5-mini-kit-usb.bin` | `firmware/slaprf_waveshare_c5_mini_kit_usb/` | Waveshare ESP32-C5-MINI-KIT USB Hub (`H1`) & Spoke (`T1`-`T6`). |
| `slaprf-waveshare-c5-mini-kit-ble.bin` | `firmware/slaprf_waveshare_c5_mini_kit_ble/` | Waveshare ESP32-C5-MINI-KIT Bluetooth Hub (`H1`). |
| `slaprf-waveshare-c5-mini-kit-wifi.bin` | `firmware/slaprf_waveshare_c5_mini_kit_wifi/` | Waveshare ESP32-C5-MINI-KIT Wi-Fi Hub (`H1`). |
| `slaprf-waveshare-c5-pico-usb.bin` | `firmware/slaprf_waveshare_c5_pico_usb/` | Waveshare ESP32-C5-Pico USB Hub (`H1`) & Spoke (`T1`-`T6`). |
| `slaprf-waveshare-c5-pico-ble.bin` | `firmware/slaprf_waveshare_c5_pico_ble/` | Waveshare ESP32-C5-Pico Bluetooth Hub (`H1`). |
| `slaprf-waveshare-c5-pico-wifi.bin` | `firmware/slaprf_waveshare_c5_pico_wifi/` | Waveshare ESP32-C5-Pico Wi-Fi Hub (`H1`). |
| `slaprf-waveshare-c5-wifi6-kit-usb.bin` | `firmware/slaprf_waveshare_c5_wifi6_kit_usb/` | Waveshare ESP32-C5-WIFI6-KIT USB Hub (`H1`) & Spoke (`T1`-`T6`). |
| `slaprf-waveshare-c5-wifi6-kit-ble.bin` | `firmware/slaprf_waveshare_c5_wifi6_kit_ble/` | Waveshare ESP32-C5-WIFI6-KIT Bluetooth Hub (`H1`). |
| `slaprf-waveshare-c5-wifi6-kit-wifi.bin` | `firmware/slaprf_waveshare_c5_wifi6_kit_wifi/` | Waveshare ESP32-C5-WIFI6-KIT Wi-Fi Hub (`H1`). |
| `slaprf-waveshare-p4-nano-wifi6-db-usb.bin` | `firmware/slaprf_waveshare_p4_nano_wifi6_db_{p4_host,p4_prov,usb}/` | Waveshare ESP32-P4-NANO-WIFI6-DB merged `ESP32-P4` + staged `0x420000` `ESP32-C5` Ethernet/PoE Hub, USB Hub, & Spoke (`T1`-`T6`). |
| `slaprf-waveshare-p4-nano-wifi6-db-ble.bin` | `firmware/slaprf_waveshare_p4_nano_wifi6_db_{p4_host,p4_prov,ble}/` | Waveshare ESP32-P4-NANO-WIFI6-DB merged `ESP32-P4` + staged `0x420000` `ESP32-C5` Bluetooth Hub (`H1`). |
| `slaprf-waveshare-p4-nano-wifi6-db-wifi.bin` | `firmware/slaprf_waveshare_p4_nano_wifi6_db_{p4_host,p4_prov,wifi}/` | Waveshare ESP32-P4-NANO-WIFI6-DB merged `ESP32-P4` + staged `0x420000` `ESP32-C5` Wi-Fi Hub (`H1`). |
| `slaprf-p4-poe-bridge.bin` | `firmware/slaprf_p4_poe_bridge/` | Waveshare `ESP32-P4-WIFI6-POE-ETH` 2-board PoE Ethernet serial bridge (`:5480`). |
| `slaprf-radio-link-backpack-esp8285.bin` | `firmware/slaprf_radio_link_backpack/` | SlapRF Link `ESP8285` ExpressLRS TX Backpack Wi-Fi firmware (`0x0000` app). |
| `slaprf-radio-link-backpack-c3.bin` | `firmware/slaprf_radio_link_backpack/` | SlapRF Link `ESP32-C3` ExpressLRS TX Backpack Wi-Fi firmware (merged `0x0000` image). |

- The web flasher fetches `./firmware/<image>.bin`, patches the 160-byte `SLAPRF02` config block (including byte `[131]` `antenna_mode` for boards with an RF switch), and recomputes the ESP app image XOR checksum and trailing SHA-256 (at `0x420000`, `0x10000`, or `0x0`) in the browser.
- If `slaprf-xiao-c5.bin` is missing on a minimal build, `cmd/build-web` falls back to a synthetic placeholder image; optional board/BLE/Wi-Fi images have no placeholder and disable their selector option when absent.
