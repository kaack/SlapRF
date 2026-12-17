#!/usr/bin/env bash
# Build the 5 isolated top-level ESP-IDF projects for the Waveshare ESP32-P4-NANO-WIFI6-DB
# (3 ESP32-C5 variants + 2 ESP32-P4 apps) and stage the three merged flash images:
#
#   firmware/slaprf_waveshare_p4_nano_wifi6_db_usb      (ESP32-C5: Network / PoE, USB Hub, & Spoke)
#   firmware/slaprf_waveshare_p4_nano_wifi6_db_ble      (ESP32-C5: Bluetooth LE Hub)
#   firmware/slaprf_waveshare_p4_nano_wifi6_db_wifi     (ESP32-C5: 2.4 GHz Wi-Fi Hotspot / Station Hub)
#   firmware/slaprf_waveshare_p4_nano_wifi6_db_p4_host  (ESP32-P4: Ethernet / PoE :5480 + USB-C 921600 + C5 UART OTA)
#   firmware/slaprf_waveshare_p4_nano_wifi6_db_p4_prov  (ESP32-P4: Zero-wire ESP-Hosted SDIO C5 provisioner)
#
# Merged outputs (flash at 0x0 on the ESP32-P4 over USB-C CH343):
#   web/firmware/slaprf-waveshare-p4-nano-wifi6-db-usb.bin
#   web/firmware/slaprf-waveshare-p4-nano-wifi6-db-ble.bin
#   web/firmware/slaprf-waveshare-p4-nano-wifi6-db-wifi.bin
#
# Optional arguments: [port] [usb|ble|wifi]
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
FW_ROOT="$REPO_ROOT/firmware"
IDF_C5="${IDF_PATH_C5:-$HOME/esp/esp-idf-v5.5.1}"
IDF_P4="${IDF_PATH_P4:-$HOME/esp/esp-idf}"

DIR_C5_USB="$FW_ROOT/slaprf_waveshare_p4_nano_wifi6_db_usb"
DIR_C5_BLE="$FW_ROOT/slaprf_waveshare_p4_nano_wifi6_db_ble"
DIR_C5_WIFI="$FW_ROOT/slaprf_waveshare_p4_nano_wifi6_db_wifi"
DIR_P4_HOST="$FW_ROOT/slaprf_waveshare_p4_nano_wifi6_db_p4_host"
DIR_P4_PROV="$FW_ROOT/slaprf_waveshare_p4_nano_wifi6_db_p4_prov"

OUT_USB="$REPO_ROOT/web/firmware/slaprf-waveshare-p4-nano-wifi6-db-usb.bin"
OUT_BLE="$REPO_ROOT/web/firmware/slaprf-waveshare-p4-nano-wifi6-db-ble.bin"
OUT_WIFI="$REPO_ROOT/web/firmware/slaprf-waveshare-p4-nano-wifi6-db-wifi.bin"

for idf in "$IDF_C5" "$IDF_P4"; do
  if [[ ! -f "$idf/export.sh" ]]; then
    echo "ERROR: ESP-IDF not found at $idf" >&2
    exit 1
  fi
done

build_project() { # <idf_dir> <target> <project_dir>
  (
    # shellcheck disable=SC1091
    . "$1/export.sh" >/dev/null
    cd "$3"
    if [[ ! -f build/CMakeCache.txt ]] || ! grep -q "IDF_TARGET:STRING=$2" build/CMakeCache.txt; then
      idf.py set-target "$2"
    fi
    idf.py build
  )
}

check_c5_ram() { # <project_dir>
  (
    # shellcheck disable=SC1091
    . "$IDF_C5/export.sh" >/dev/null
    cd "$1"
    bash "$REPO_ROOT/firmware/tools/check_image.sh"
  )
}

echo "==> [1/5] ESP32-C5 Wired / Spoke (slaprf_waveshare_p4_nano_wifi6_db_usb)"
build_project "$IDF_C5" esp32c5 "$DIR_C5_USB"
check_c5_ram "$DIR_C5_USB"

echo "==> [2/5] ESP32-C5 Bluetooth Hub (slaprf_waveshare_p4_nano_wifi6_db_ble)"
build_project "$IDF_C5" esp32c5 "$DIR_C5_BLE"
check_c5_ram "$DIR_C5_BLE"

echo "==> [3/5] ESP32-C5 Wi-Fi Hub (slaprf_waveshare_p4_nano_wifi6_db_wifi)"
build_project "$IDF_C5" esp32c5 "$DIR_C5_WIFI"
check_c5_ram "$DIR_C5_WIFI"

echo "==> [4/5] ESP32-P4 SDIO C5 provisioner (slaprf_waveshare_p4_nano_wifi6_db_p4_prov)"
build_project "$IDF_P4" esp32p4 "$DIR_P4_PROV"

echo "==> [5/5] ESP32-P4 SlapRF host app (slaprf_waveshare_p4_nano_wifi6_db_p4_host)"
build_project "$IDF_P4" esp32p4 "$DIR_P4_HOST"

merge_p4nano() { # <out_bin> <c5_app_bin>
  local out_bin="$1"
  local c5_bin="$2"
  (
    # shellcheck disable=SC1091
    . "$IDF_P4/export.sh" >/dev/null
    H="$DIR_P4_HOST/build"
    python -m esptool --chip esp32p4 merge_bin -o "$out_bin" \
      --flash_mode dio --flash_freq 80m --flash_size 16MB \
      0x2000 "$H/bootloader/bootloader.bin" \
      0x8000 "$H/partition_table/partition-table.bin" \
      0xF000 "$H/ota_data_initial.bin" \
      0x20000 "$H/slaprf_p4nano_p4_host.bin" \
      0x220000 "$DIR_P4_PROV/build/slaprf_p4nano_p4_prov.bin" \
      0x420000 "$c5_bin"
  )
  if ! grep -qa SLAPRF02 "$out_bin"; then
    echo "ERROR: SLAPRF02 config block missing from $out_bin" >&2
    exit 1
  fi
}

merge_p4nano "$OUT_USB"  "$DIR_C5_USB/build/slaprf_p4nano_c5_usb.bin"
merge_p4nano "$OUT_BLE"  "$DIR_C5_BLE/build/slaprf_p4nano_c5_ble.bin"
merge_p4nano "$OUT_WIFI" "$DIR_C5_WIFI/build/slaprf_p4nano_c5_wifi.bin"
rm -f "$REPO_ROOT/web/firmware/slaprf-waveshare-p4-nano-wifi6-db.bin" \
      "$REPO_ROOT/web/firmware/slaprf-waveshare-p4-nano-wifi6-db-c5.bin"
ls -lh "$OUT_USB" "$OUT_BLE" "$OUT_WIFI"

if [[ "${1:-}" != "" ]]; then
  PORT="$1"
  VARIANT="${2:-usb}"
  case "$VARIANT" in
    usb|network) TARGET_BIN="$OUT_USB" ;;
    ble|bluetooth) TARGET_BIN="$OUT_BLE" ;;
    wifi) TARGET_BIN="$OUT_WIFI" ;;
    *) echo "ERROR: unknown variant '$VARIANT' (expected usb|ble|wifi)" >&2; exit 1 ;;
  esac
  echo "Flashing $TARGET_BIN to $PORT..."
  (
    # shellcheck disable=SC1091
    . "$IDF_P4/export.sh" >/dev/null
    python -m esptool --chip esp32p4 --port "$PORT" --baud 921600 --before default_reset --after hard_reset \
      write_flash -z 0x0 "$TARGET_BIN"
  )
fi
