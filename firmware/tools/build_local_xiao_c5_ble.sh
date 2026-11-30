#!/usr/bin/env bash
# Build & merge the Seeed Studio XIAO ESP32-C5 Bluetooth Hub firmware image locally.
# Usage: bash firmware/tools/build_local_xiao_c5_ble.sh [/dev/ttyACM0]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
IDF_DIR="${IDF_PATH:-$HOME/esp/esp-idf-v5.5.1}"
if [ ! -d "$IDF_DIR" ]; then
  IDF_DIR="$HOME/esp/esp-idf"
fi

# shellcheck disable=SC1091
source "$IDF_DIR/export.sh" >/dev/null 2>&1

mkdir -p "$ROOT/web/firmware"
cd "$ROOT/firmware/slaprf_xiao_c5_ble"
idf.py build
bash ../tools/check_image.sh
(
  cd build
  python -m esptool --chip esp32c5 merge_bin -o "$ROOT/web/firmware/slaprf-xiao-c5-ble.bin" @flash_args
)
echo "-> Updated $ROOT/web/firmware/slaprf-xiao-c5-ble.bin"

if [ "${1:-}" != "" ]; then
  python -m esptool --chip esp32c5 -p "$1" -b 460800 --no-stub --before default_reset --after watchdog_reset write_flash 0x0 "$ROOT/web/firmware/slaprf-xiao-c5-ble.bin"
fi
