#!/usr/bin/env bash
# Build & merge the self-contained Seeed Studio XIAO ESP32-C5 2.4 GHz Wi-Fi SoftAP
# variant (firmware/slaprf_xiao_c5_wifi), run RAM/symbol checks, and stage the merged image.
# The same image runs as the Wi-Fi 2.4 GHz AP Hub (SLAPRF02 role = Hub) or as a protocol v4 Spoke
# (role = Spoke); stamp the role, fingerprint, and label with the app flasher (#/flasher) or internal/firmware.
#
# Usage:
#   bash firmware/tools/build_local_xiao_c5_wifi.sh                 # build & stage into web/firmware/
#   bash firmware/tools/build_local_xiao_c5_wifi.sh /dev/ttyACM0    # + flash the unpatched image
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
IDF_DIR="${IDF_PATH:-$HOME/esp/esp-idf-v5.5.1}"
if [ ! -d "$IDF_DIR" ]; then
  IDF_DIR="$HOME/esp/esp-idf"
fi

# shellcheck disable=SC1091
source "$IDF_DIR/export.sh" >/dev/null 2>&1

mkdir -p "$ROOT/web/firmware"
OUT="$ROOT/firmware/slaprf_xiao_c5_wifi/build/slaprf-xiao-c5-wifi.bin"
WEB_OUT="$ROOT/web/firmware/slaprf-xiao-c5-wifi.bin"
cd "$ROOT/firmware/slaprf_xiao_c5_wifi"
idf.py build
bash ../tools/check_image.sh
(cd build && python -m esptool --chip esp32c5 merge_bin -o "$OUT" @flash_args)
cp "$OUT" "$WEB_OUT"
echo "-> Updated $WEB_OUT"

if [ "${1:-}" != "" ]; then
  python -m esptool --chip esp32c5 -p "$1" -b 460800 --before default_reset --after hard_reset \
    write_flash 0x0 "$WEB_OUT"
fi
