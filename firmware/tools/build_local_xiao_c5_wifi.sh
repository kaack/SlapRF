#!/usr/bin/env bash
# Phase 0 Wi-Fi Hub spike: build the XIAO ESP32-C5 Wi-Fi Hub image and the matching protocol v4
# Spoke image, run the RAM/symbol checks, and write merged flash images next to each build.
#
# Usage:
#   bash firmware/tools/build_local_xiao_c5_wifi.sh                       # build only
#   bash firmware/tools/build_local_xiao_c5_wifi.sh /dev/ttyACM0          # + flash the Hub
#   bash firmware/tools/build_local_xiao_c5_wifi.sh "" /dev/ttyACM1 ...   # + flash Spokes (v4)
#
# Outputs (not copied into web/firmware/ until the Wi-Fi Hub ships):
#   firmware/slaprf_xiao_c5_wifi/build/slaprf-xiao-c5-wifi.bin   (Hub)
#   firmware/slaprf_xiao_c5_usb/build-v4/slaprf-xiao-c5-v4.bin   (Spokes)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
IDF_DIR="${IDF_PATH:-$HOME/esp/esp-idf-v5.5.1}"
# shellcheck disable=SC1091
source "$IDF_DIR/export.sh" >/dev/null 2>&1

HUB_BIN="$ROOT/firmware/slaprf_xiao_c5_wifi/build/slaprf-xiao-c5-wifi.bin"
SPOKE_BIN="$ROOT/firmware/slaprf_xiao_c5_usb/build-v4/slaprf-xiao-c5-v4.bin"

cd "$ROOT/firmware/slaprf_xiao_c5_wifi"
idf.py build
bash ../tools/check_image.sh
(cd build && python -m esptool --chip esp32c5 merge_bin -o "$HUB_BIN" @flash_args)

cd "$ROOT/firmware/slaprf_xiao_c5_usb"
SLAPRF_PROTO_V4=1 idf.py -B build-v4 build
CHK="$(mktemp -d)"
ln -s "$PWD/build-v4" "$CHK/build"
(cd "$CHK" && bash "$ROOT/firmware/tools/check_image.sh")
rm -rf "$CHK"
(cd build-v4 && python -m esptool --chip esp32c5 merge_bin -o "$SPOKE_BIN" @flash_args)

echo "-> Hub:    $HUB_BIN"
echo "-> Spokes: $SPOKE_BIN"

flash() {
  python -m esptool --chip esp32c5 -p "$1" -b 460800 --no-stub --before default_reset --after watchdog_reset \
    write_flash 0x0 "$2"
}
if [ "${1:-}" != "" ]; then
  flash "$1" "$HUB_BIN"
fi
shift || true
for port in "$@"; do
  flash "$port" "$SPOKE_BIN"
done
