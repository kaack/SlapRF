#!/usr/bin/env bash
# Build & merge the Waveshare ESP32-C5-WIFI6-KIT USB Hub/Spoke firmware image locally.
# Usage: bash firmware/tools/build_local_waveshare_c5_wifi6_kit_usb.sh [/dev/ttyACM0]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
IDF_DIR="${IDF_PATH:-$HOME/esp/esp-idf-v5.5.1}"
if [ ! -d "$IDF_DIR" ]; then
  IDF_DIR="$HOME/esp/esp-idf"
fi

# shellcheck disable=SC1091
source "$IDF_DIR/export.sh" >/dev/null 2>&1

mkdir -p "$ROOT/web/firmware"
cd "$ROOT/firmware/slaprf_waveshare_c5_wifi6_kit_usb"
idf.py build
bash ../tools/check_image.sh
(
  cd build
  python -m esptool --chip esp32c5 merge_bin -o "$ROOT/web/firmware/slaprf-waveshare-c5-wifi6-kit-usb.bin" @flash_args
)
echo "-> Updated $ROOT/web/firmware/slaprf-waveshare-c5-wifi6-kit-usb.bin"

if [ "${1:-}" != "" ]; then
  python -m esptool --chip esp32c5 -p "$1" -b 460800 --no-stub --before default_reset --after watchdog_reset write_flash 0x0 "$ROOT/web/firmware/slaprf-waveshare-c5-wifi6-kit-usb.bin"
fi
