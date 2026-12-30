#!/usr/bin/env bash
# Reproducible zero-vendor builder for SlapRF's CRSF 0xCE-bridged ExpressLRS Unified TX images.
#
# Clones upstream ExpressLRS at pinned tags 3.6.4 and 4.1.0 (+ ExpressLRS/targets) into an
# ephemeral /tmp workspace (never inside the SlapRF git tree), applies our ~60-line 0xCE
# TX Backpack CRSF bridge patches, compiles the 3 Unified TX targets covering all 18 supported
# radios, and writes the pre-merged sparse images + slaprf-elrs-tx-targets.json into web/firmware/.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../../.." && pwd)"
OUT_DIR="${REPO_ROOT}/web/firmware"

ELRS_3_TAG="3.6.4"
ELRS_3_SHA="b61c9e24305b2f80046a5e0b3c4edf56c4f059a3"
ELRS_4_TAG="4.1.0"
ELRS_4_SHA="a9d4a9cb5b5687c4c9d7e9e7fbdf44ad93651da6"
# Bump SLAPRF_BRIDGE_REV (1 -> 2 -> 3 ...) whenever SlapRF updates its Main ELRS TX patch so
# the WebSerial Radio Flasher automatically upgrades existing radios without "Force re-flash".
SLAPRF_BRIDGE_REV="1"
SLAPRF_BRIDGE_MARKER="SLAPRF_CRSF_0XCE_V${SLAPRF_BRIDGE_REV}"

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

KEEP_TEMP=0
if [[ "${1:-}" == "--keep-temp" ]]; then
  KEEP_TEMP=1
fi

WORK_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/slaprf-elrs-tx-bridge.XXXXXX")"
cleanup() {
  if [[ "${KEEP_TEMP}" -eq 0 ]]; then
    rm -rf "${WORK_ROOT}"
  else
    echo "[elrs-bridge] Kept temporary build workspace at ${WORK_ROOT}"
  fi
}
trap cleanup EXIT

mkdir -p "${OUT_DIR}"

echo "[elrs-bridge] Cloning ExpressLRS/targets into ${WORK_ROOT}/targets..."
git clone --depth 1 https://github.com/ExpressLRS/targets.git "${WORK_ROOT}/targets"

pack_unified_image() {
  local build_dir="$1"
  local platform="$2"
  local out_file="$3"

  python3 - "${build_dir}" "${platform}" "${out_file}" "${SLAPRF_BRIDGE_MARKER}" <<'PY'
import os
import struct
import sys

build_dir, platform, out_file, marker_ascii = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]

bootloader = open(os.path.join(build_dir, "bootloader.bin"), "rb").read()
partitions = open(os.path.join(build_dir, "partitions.bin"), "rb").read()
boot_app0_path = os.path.join(build_dir, "boot_app0.bin")
if not os.path.exists(boot_app0_path):
    # Locate boot_app0.bin from PlatformIO's framework-arduinoespressif32 package
    pio_pkg = os.path.expanduser("~/.platformio/packages/framework-arduinoespressif32/tools/partitions/boot_app0.bin")
    boot_app0_path = pio_pkg
boot_app0 = open(boot_app0_path, "rb").read()
fw_full = open(os.path.join(build_dir, "firmware.bin"), "rb").read()

# Compute exact findFirmwareEnd() matching ExpressLRS UnifiedConfiguration.py so we strip
# any default non-TTY PostAction tail and store the clean bare ESP32 application image.
magic, segments, _, _, _ = struct.unpack_from("<BBBBI", fw_full, 0)
if magic != 0xE9:
    raise SystemExit(f"Invalid ESP32 firmware magic 0x{magic:02x} in {build_dir}/firmware.bin")

pos = 24
for _ in range(segments):
    _, seg_size = struct.unpack_from("<II", fw_full, pos)
    pos += 8 + seg_size
fw_end = ((pos + 16) & ~15) + 32
if fw_end > len(fw_full):
    raise SystemExit(f"Computed firmware end {fw_end} exceeds file size {len(fw_full)}")
fw_bare = fw_full[:fw_end]

marker = b"\xbe\xef\x53\x52" + marker_ascii.encode("ascii") + b"\x00"
m_idx = fw_bare.find(marker)
if m_idx < 0:
    raise SystemExit(f"ERROR: {marker_ascii} marker missing from {build_dir}/firmware.bin!")

boot_offset = 0x0000 if platform.startswith("esp32-") else 0x1000
if boot_offset + len(bootloader) > 0x8000:
    raise SystemExit(f"Bootloader ({len(bootloader)} B @ 0x{boot_offset:x}) overlaps 0x8000 partitions")
if len(partitions) > 0x1000:
    raise SystemExit(f"Partitions ({len(partitions)} B) overlaps 0x9000 NVS")
if len(boot_app0) > 0x2000:
    raise SystemExit(f"boot_app0 ({len(boot_app0)} B) exceeds 0x2000 otadata")

# Pack 64 KB prefix (0xFF-padded, leaving 0x9000..0xDFFF NVS all-0xFF and sliced out at flash time) + 0x10000 bare app
out = bytearray(b"\xff" * (0x10000 + len(fw_bare)))
out[boot_offset : boot_offset + len(bootloader)] = bootloader
out[0x8000 : 0x8000 + len(partitions)] = partitions
out[0xE000 : 0xE000 + len(boot_app0)] = boot_app0
out[0x10000 : 0x10000 + len(fw_bare)] = fw_bare

with open(out_file, "wb") as f:
    f.write(out)

print(
    f"[elrs-bridge] Packed {os.path.basename(out_file)} ({len(out)} B, bareApp={len(fw_bare)} B, marker@+0x{m_idx:x})"
)
PY
}

build_elrs_release() {
  local tag="$1"
  local expected_sha="$2"
  local patch_file="$3"
  local dir="${WORK_ROOT}/elrs-${tag}"

  echo "================================================================"
  echo "[elrs-bridge] Cloning ExpressLRS ${tag}..."
  echo "================================================================"
  git clone --depth 1 --branch "${tag}" https://github.com/ExpressLRS/ExpressLRS.git "${dir}"
  local actual_sha
  actual_sha="$(git -C "${dir}" rev-parse HEAD)"
  if [[ "${actual_sha}" != "${expected_sha}" ]]; then
    echo "ERROR: ExpressLRS tag ${tag} SHA mismatch: got ${actual_sha}, expected ${expected_sha}" >&2
    exit 1
  fi

  rm -rf "${dir}/src/hardware"
  cp -R "${WORK_ROOT}/targets" "${dir}/src/hardware"

  echo "[elrs-bridge] Applying $(basename "${patch_file}")..."
  git -C "${dir}" apply --check "${patch_file}"
  git -C "${dir}" apply "${patch_file}"
  python3 - "${dir}/src/lib/OPTIONS/options.cpp" "${SLAPRF_BRIDGE_MARKER}" <<'PY'
import sys
p, marker = sys.argv[1], sys.argv[2]
s = open(p, "r", encoding="utf-8").read()
ns = s.replace("SLAPRF_CRSF_0XCE_V1", marker)
if marker not in ns:
    raise SystemExit(f"Failed to stamp {marker} into {p}")
if ns != s:
    open(p, "w", encoding="utf-8").write(ns)
PY

  # Dual-band LR1121 Unified builds require a default sub-GHz domain in user_defines.txt at build time
  # (runtime domain on Unified targets is always read from the UnifiedConfiguration JSON tail).
  printf '\n-DRegulatory_Domain_FCC_915\n' >> "${dir}/src/user_defines.txt"

  # Ensure ELRS's bundled external/esptool takes precedence over any newer esptool installed in the host Python venv
  python3 - "${dir}/src/python" <<'PY'
import glob, os, sys
for p in glob.glob(os.path.join(sys.argv[1], "*.py")):
    s = open(p, "r", encoding="utf-8").read()
    ns = s.replace("sys.path.append(dirname(__file__) + '/external/esptool')", "sys.path.insert(0, dirname(__file__) + '/external/esptool')")
    if ns != s:
        open(p, "w", encoding="utf-8").write(ns)
PY

  local envs=(
    "Unified_ESP32_2400_TX_via_ETX:esp32:esp32-2400"
    "Unified_ESP32_LR1121_TX_via_ETX:esp32:esp32-lr1121"
    "Unified_ESP32S3_2400_TX_via_ETX:esp32-s3:esp32s3-2400"
  )

  for spec in "${envs[@]}"; do
    IFS=":" read -r pio_env plat slug <<<"${spec}"
    echo "[elrs-bridge] Building ${tag} -> ${pio_env}..."
    (cd "${dir}/src" && PYTHONPATH="${dir}/src/python/external/esptool:${PYTHONPATH:-}" "${PIO_BIN}" run -e "${pio_env}" < /dev/null)
    pack_unified_image \
      "${dir}/src/.pio/build/${pio_env}" \
      "${plat}" \
      "${OUT_DIR}/slaprf-elrs-tx-${tag}-${slug}.bin"
  done
}

build_elrs_release "${ELRS_3_TAG}" "${ELRS_3_SHA}" "${SCRIPT_DIR}/elrs-3.6.4-crsf-backpack.patch"
build_elrs_release "${ELRS_4_TAG}" "${ELRS_4_SHA}" "${SCRIPT_DIR}/elrs-4.1.0-crsf-backpack.patch"

echo "[elrs-bridge] Generating slaprf-elrs-tx-targets.json for 18 supported radios..."
python3 - "${WORK_ROOT}/targets" "${OUT_DIR}/slaprf-elrs-tx-targets.json" "${SLAPRF_BRIDGE_MARKER}" "${ELRS_3_TAG}" "${ELRS_4_TAG}" <<'PY'
import json
import os
import sys

targets_dir, out_json, marker_ascii, elrs3_tag, elrs4_tag = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5]
targets = json.load(open(os.path.join(targets_dir, "targets.json"), "r", encoding="utf-8"))

mapping = {
    "tx16s_mk2":      ("radiomaster", "tx_2400", "tx16s"),
    "tx16s_mk3":      ("radiomaster", "tx_dual", "tx16smk3"),
    "tx15":           ("radiomaster", "tx_dual", "tx15"),
    "boxer":          ("radiomaster", "tx_2400", "boxer"),
    "gx12":           ("radiomaster", "tx_dual", "gx12"),
    "zorro":          ("radiomaster", "tx_2400", "zorro"),
    "pocket":         ("radiomaster", "tx_2400", "pocket"),
    "tx12_mk2":       ("radiomaster", "tx_2400", "tx12"),
    "gx15":           ("radiomaster", "tx_2400", "gx15"),
    "jumper_t15":     ("jumper",      "tx_2400", "t-15"),
    "jumper_t15_duo": ("jumper",      "tx_dual", "t15pro"),
    "jumper_t18_duo": ("jumper",      "tx_dual", "t18duo"),
    "jumper_t22_duo": ("jumper",      "tx_dual", "t22pro"),
    "jumper_t14":     ("jumper",      "tx_2400", "t-14"),
    "jumper_t12_max": ("jumper",      "tx_2400", "t12"),
    "helloradio_v16": ("helloradio",  "tx_2400", "v16"),
    "helloradio_v15": ("helloradio",  "tx_dual", "v15"),
    "helloradio_v14": ("helloradio",  "tx_2400", "v14"),
}

slug_by_fw = {
    "Unified_ESP32_2400_TX":   "esp32-2400",
    "Unified_ESP32_LR1121_TX": "esp32-lr1121",
    "Unified_ESP32S3_2400_TX": "esp32s3-2400",
}

radios_out = {}
for radio_id, (vendor, group, key) in mapping.items():
    cfg = targets[vendor][group][key]
    fw_name = cfg["firmware"]
    if fw_name not in slug_by_fw:
        raise SystemExit(f"Unsupported Unified firmware '{fw_name}' for {radio_id}")
    layout_path = os.path.join(targets_dir, "TX", cfg["layout_file"])
    hardware = json.load(open(layout_path, "r", encoding="utf-8"))
    if "overlay" in cfg and isinstance(cfg["overlay"], dict):
        hardware.update(cfg["overlay"])
    # Pin TX Backpack bootloader passthrough to rock-solid 115200 baud across all radios
    # (runtime SlapRF Link / ELRS communication still uses debug_backpack_baud = 460800).
    hardware["passthrough_baud"] = 115200
    entry = {
        "firmware": fw_name,
        "slug": slug_by_fw[fw_name],
        "platform": cfg["platform"],
        "productName": cfg["product_name"],
        "luaName": cfg["lua_name"],
        "minVersion": cfg.get("min_version", "3.0.0"),
        "layout": hardware,
    }
    if cfg.get("prior_target_name"):
        entry["priorTargetName"] = cfg["prior_target_name"].upper()
    if cfg.get("logo_file"):
        logo_bytes = open(os.path.join(targets_dir, "logo", cfg["logo_file"]), "rb").read()
        entry["logoHex"] = logo_bytes.hex()
    radios_out[radio_id] = entry

doc = {
    "schemaVersion": 1,
    "marker": marker_ascii,
    "releases": {
        "3": elrs3_tag,
        "4": elrs4_tag,
    },
    "radios": radios_out,
}

with open(out_json, "w", encoding="utf-8") as f:
    json.dump(doc, f, indent=2, sort_keys=True)
    f.write("\n")

print(f"[elrs-bridge] Wrote {out_json} ({os.path.getsize(out_json)} B, {len(radios_out)} radios)")
PY

rm -rf /tmp/slaprf-elrs-3.6.4 /tmp/slaprf-elrs-4.1.0 /tmp/slaprf-elrs-targets 2>/dev/null || true
echo "[elrs-bridge] All 6 ExpressLRS Unified TX bridge images + target layouts built cleanly."
