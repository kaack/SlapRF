#!/usr/bin/env bash
# Build & merge the Waveshare ESP32-C5-WIFI6-KIT 2.4 GHz Wi-Fi SoftAP Hub & protocol-v4 Spoke firmware image locally.
# Usage: bash firmware/tools/build_local_waveshare_c5_wifi6_kit_wifi.sh [/dev/ttyACM0]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
IDF_DIR="${IDF_PATH:-$HOME/esp/esp-idf-v5.5.1}"
if [ ! -d "$IDF_DIR" ]; then
  IDF_DIR="$HOME/esp/esp-idf"
fi

# shellcheck disable=SC1091
source "$IDF_DIR/export.sh" >/dev/null 2>&1

mkdir -p "$ROOT/web/firmware"
OUT="$ROOT/firmware/slaprf_waveshare_c5_wifi6_kit_wifi/build/slaprf-waveshare-c5-wifi6-kit-wifi.bin"
WEB_OUT="$ROOT/web/firmware/slaprf-waveshare-c5-wifi6-kit-wifi.bin"
cd "$ROOT/firmware/slaprf_waveshare_c5_wifi6_kit_wifi"
idf.py build
bash ../tools/check_image.sh
(cd build && python -m esptool --chip esp32c5 merge_bin -o "$OUT" @flash_args)
cp "$OUT" "$WEB_OUT"
echo "-> Updated $WEB_OUT"

if [ "${1:-}" != "" ]; then
  python -m esptool --chip esp32c5 -p "$1" -b 460800 --before default_reset --after hard_reset \
    write_flash 0x0 "$WEB_OUT"
fi
