#!/usr/bin/env bash
# Phase 0 Wi-Fi Hub spike: build the self-contained XIAO ESP32-C5 Wi-Fi variant
# (firmware/slaprf_xiao_c5_wifi), run the RAM/symbol checks, and write a merged flash image.
# The same image runs as the Wi-Fi Hub (SLAPRF02 role = Hub) or as a protocol v4 Spoke (role = Spoke);
# stamp the role, fingerprint and label with the app flasher (Custom image) or internal/firmware.
#
# Usage:
#   bash firmware/tools/build_local_xiao_c5_wifi.sh                 # build only
#   bash firmware/tools/build_local_xiao_c5_wifi.sh /dev/ttyACM0    # + flash the unpatched image
#
# Output (not copied into web/firmware/ until the Wi-Fi Hub ships):
#   firmware/slaprf_xiao_c5_wifi/build/slaprf-xiao-c5-wifi.bin
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
IDF_DIR="${IDF_PATH:-$HOME/esp/esp-idf-v5.5.1}"
# shellcheck disable=SC1091
source "$IDF_DIR/export.sh" >/dev/null 2>&1

OUT="$ROOT/firmware/slaprf_xiao_c5_wifi/build/slaprf-xiao-c5-wifi.bin"
cd "$ROOT/firmware/slaprf_xiao_c5_wifi"
idf.py build
bash ../tools/check_image.sh
(cd build && python -m esptool --chip esp32c5 merge_bin -o "$OUT" @flash_args)
echo "-> $OUT"

if [ "${1:-}" != "" ]; then
  python -m esptool --chip esp32c5 -p "$1" -b 460800 --no-stub --before default_reset --after watchdog_reset \
    write_flash 0x0 "$OUT"
fi
