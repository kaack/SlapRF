#!/usr/bin/env bash
# Build & stage both SlapRF Link TX Backpack firmware images:
#   1. ESP8285   -> web/firmware/slaprf-radio-link-backpack-esp8285.bin (flashed at 0x0)
#   2. ESP32-C3  -> web/firmware/slaprf-radio-link-backpack-c3.bin      (merged 0x0000 bootloader + 0x8000 partitions + 0xe000 boot_app0 + 0x10000 app)
#
# Both bare output images end right at the application boundary so WebSerial / UnifiedConfiguration
# can append the 4-byte-aligned 512-byte {"uid":[...]} JSON tail directly to the end of the image.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
BP_DIR="${REPO_ROOT}/firmware/slaprf_radio_link_backpack"
OUT_DIR="${REPO_ROOT}/web/firmware"

PIO_BIN="${PIO:-$(command -v pio || true)}"
if [[ -z "${PIO_BIN}" && -x "${HOME}/.slaprf/py-bench/bin/pio" ]]; then
  PIO_BIN="${HOME}/.slaprf/py-bench/bin/pio"
fi
if [[ -z "${PIO_BIN}" && -x "${HOME}/.platformio/penv/bin/pio" ]]; then
  PIO_BIN="${HOME}/.platformio/penv/bin/pio"
fi
if [[ -z "${PIO_BIN}" ]]; then
  echo "ERROR: PlatformIO ('pio') not found on PATH or ~/.slaprf/py-bench/bin/pio" >&2
  exit 1
fi

mkdir -p "${OUT_DIR}"

echo "[backpack-build] Compiling ESP8285 & ESP32-C3 SlapRF Link TX Backpack via ${PIO_BIN}..."
(
  cd "${BP_DIR}"
  "${PIO_BIN}" run -e slaprf_txbp_esp8285 -e slaprf_txbp_esp32c3 < /dev/null
)

ESP8285_BIN="${BP_DIR}/.pio/build/slaprf_txbp_esp8285/firmware.bin"
rm -f "${OUT_DIR}/slaprf-radio-link-backpack.bin"
cp "${ESP8285_BIN}" "${OUT_DIR}/slaprf-radio-link-backpack-esp8285.bin"
python3 - "${OUT_DIR}/slaprf-radio-link-backpack-esp8285.bin" <<'PY'
import sys
b = open(sys.argv[1], "rb").read()
if b[0] != 0xE9:
    raise SystemExit("Invalid ESP8285 image magic (expected 0xE9)")
if b"\xbe\xef\xca\xfeESP_TX_BACKPACK" not in b:
    raise SystemExit("Missing ELRS_OTA_TARGET_MARKER (ESP_TX_BACKPACK) in ESP8285 app")
PY
echo "[backpack-build] Staged ESP8285 -> ${OUT_DIR}/slaprf-radio-link-backpack-esp8285.bin ($(wc -c < "${OUT_DIR}/slaprf-radio-link-backpack-esp8285.bin" | tr -d ' ') bytes)"

C3_BUILD="${BP_DIR}/.pio/build/slaprf_txbp_esp32c3"
python3 - "${C3_BUILD}" "${OUT_DIR}/slaprf-radio-link-backpack-c3.bin" <<'PY'
import os
import sys

build_dir, out_path = sys.argv[1], sys.argv[2]
bootloader = open(os.path.join(build_dir, "bootloader.bin"), "rb").read()
partitions = open(os.path.join(build_dir, "partitions.bin"), "rb").read()
boot_app0_path = os.path.join(build_dir, "boot_app0.bin")
if not os.path.exists(boot_app0_path):
    boot_app0_path = os.path.expanduser("~/.platformio/packages/framework-arduinoespressif32/tools/partitions/boot_app0.bin")
boot_app0 = open(boot_app0_path, "rb").read()
app = open(os.path.join(build_dir, "firmware.bin"), "rb").read()

if bootloader[0] != 0xE9 or app[0] != 0xE9:
    raise SystemExit("Invalid ESP32-C3 bootloader/app magic (expected 0xE9)")
if b"\xbe\xef\xca\xfeESP32C3_TX_BACKPACK" not in app:
    raise SystemExit("Missing ELRS_OTA_TARGET_MARKER (ESP32C3_TX_BACKPACK) in ESP32-C3 app")

# ESP32-C3 ROM loads bootloader at 0x0000, partitions at 0x8000, boot_app0 at 0xe000, app at 0x10000.
total_len = 0x10000 + len(app)
img = bytearray(b"\xff" * total_len)
img[0x0000 : 0x0000 + len(bootloader)] = bootloader
img[0x8000 : 0x8000 + len(partitions)] = partitions
img[0xE000 : 0xE000 + len(boot_app0)] = boot_app0
img[0x10000 : 0x10000 + len(app)] = app

with open(out_path, "wb") as f:
    f.write(img)
print(f"[backpack-build] Staged ESP32-C3 -> {out_path} ({len(img)} bytes, app={len(app)} bytes)")
PY
