#!/usr/bin/env bash
set -euo pipefail

# Deploy SlapRF EdgeTX Lua 5.2 Tools (tools/edgetx/SlapRF_*.lua) to a mounted
# EdgeTX transmitter SD card ("USB Storage (SD)" mode), purge stale .luac
# bytecode & macOS AppleDouble files, verify TNS headers, and unmount cleanly.

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC_DIR="${REPO_ROOT}/tools/edgetx"

SD_MOUNT="${1:-}"
if [[ -z "${SD_MOUNT}" ]]; then
  for candidate in "/Volumes/NO NAME" "/Volumes/EDGETX" "/media/${USER:-}/NO NAME" "/media/${USER:-}/EDGETX" "/run/media/${USER:-}/NO NAME" "/run/media/${USER:-}/EDGETX"; do
    if [[ -d "${candidate}/SCRIPTS/TOOLS" ]]; then
      SD_MOUNT="${candidate}"
      break
    fi
  done
fi

if [[ -z "${SD_MOUNT}" || ! -d "${SD_MOUNT}/SCRIPTS/TOOLS" ]]; then
  echo "Error: EdgeTX SD card (/SCRIPTS/TOOLS) not found." >&2
  echo "Power on the radio, plug into the TOP USB-C port, select 'USB Storage (SD)'," >&2
  echo "or pass the mount path explicitly: ./scripts/deploy-edgetx.sh \"/Volumes/NO NAME\"" >&2
  exit 1
fi

DEST_DIR="${SD_MOUNT}/SCRIPTS/TOOLS"
echo "[deploy-edgetx] Target SD tools dir: ${DEST_DIR}"

# 0. Tell macOS Spotlight not to index the radio FAT32 SD card (prevents mds lock / dirty unmount)
touch "${SD_MOUNT}/.metadata_never_index" 2>/dev/null || true

# 1. Remove cached .luac bytecode, legacy prototype SlapRF.lua, and macOS AppleDouble files
find "${DEST_DIR}" -maxdepth 1 \( -name "SlapRF*.luac" -o -name "SlapRF.lua" -o -name "._SlapRF*" \) -print -delete
if [[ -d "${DEST_DIR}/SlapRF" ]]; then
  find "${DEST_DIR}/SlapRF" -maxdepth 1 \( -name "*.luac" -o -name "._*" \) -print -delete
fi

strip_lua_to_sd() {
  python3 - "$1" "$2" <<'PY'
import sys
src, dst = sys.argv[1], sys.argv[2]
out = []
with open(src, "r", encoding="utf-8") as f:
    for idx, line in enumerate(f):
        s = line.strip()
        if idx == 0:
            out.append(s)
            continue
        if not s or s.startswith("--"):
            continue
        out.append(s)
with open(dst, "w", encoding="utf-8", newline="\n") as f:
    f.write("\n".join(out) + "\n")
PY
}

# 2. Copy all four SlapRF EdgeTX Lua entry apps + modular support files (/SCRIPTS/TOOLS/SlapRF/*.lua)
for name in SlapRF_PracDir.lua SlapRF_PracPilot.lua SlapRF_RaceDir.lua SlapRF_RacePilot.lua; do
  strip_lua_to_sd "${SRC_DIR}/${name}" "${DEST_DIR}/${name}"
done
if [[ -d "${SRC_DIR}/SlapRF" ]]; then
  mkdir -p "${DEST_DIR}/SlapRF"
  for mod in "${SRC_DIR}"/SlapRF/*.lua; do
    [[ -f "${mod}" ]] || continue
    strip_lua_to_sd "${mod}" "${DEST_DIR}/SlapRF/$(basename "${mod}")"
  done
fi

if command -v dot_clean >/dev/null 2>&1; then
  dot_clean -m "${DEST_DIR}" 2>/dev/null || true
fi
find "${DEST_DIR}" -maxdepth 1 -name "._SlapRF*" -delete 2>/dev/null || true

echo "[deploy-edgetx] Installed scripts:"
for f in "${DEST_DIR}"/SlapRF_*.lua; do
  printf "  %-24s %s\n" "$(basename "${f}")" "$(head -n 1 "${f}")"
done

# 3. Flush FAT32 buffers and unmount cleanly (waiting out macOS Spotlight mds/mdsync)
sync
if [[ "$(uname -s)" == "Darwin" ]]; then
  sleep 2
  diskutil unmount "${SD_MOUNT}" || { sleep 2; diskutil unmount force "${SD_MOUNT}"; }
  for flash_vol in "/Volumes/RM TX16S" "/Volumes/TX16S" "/Volumes/EDGETX_FLASH"; do
    if [[ -d "${flash_vol}" ]]; then
      diskutil unmount "${flash_vol}" 2>/dev/null || true
    fi
  done
  echo "[deploy-edgetx] EdgeTX USB volumes safely unmounted. Unplug USB to test."
else
  sync
  echo "[deploy-edgetx] Synced to ${DEST_DIR}. Eject ${SD_MOUNT} before unplugging USB."
fi
