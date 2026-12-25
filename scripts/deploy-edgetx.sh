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

# 1. Remove cached .luac bytecode, legacy SlapRF_*.lua split tools, and macOS AppleDouble files
find "${DEST_DIR}" -maxdepth 1 \( -name "SlapRF*.luac" -o -name "SlapRF_*.lua" -o -name "._SlapRF*" \) -print -delete
if [[ -d "${DEST_DIR}/SlapRF" ]]; then
  find "${DEST_DIR}/SlapRF" \( -name "*.luac" -o -name "._*" \) -print -delete
fi

# 2. Copy unified SlapRF.lua + modular support files (/SCRIPTS/TOOLS/SlapRF/*.lua) + PNG sprites (/SCRIPTS/TOOLS/SlapRF/img/*.png)
cp -f "${SRC_DIR}/SlapRF.lua" "${DEST_DIR}/SlapRF.lua"
if [[ -d "${SRC_DIR}/SlapRF" ]]; then
  mkdir -p "${DEST_DIR}/SlapRF"
  for mod in "${SRC_DIR}"/SlapRF/*.lua; do
    [[ -f "${mod}" ]] || continue
    cp -f "${mod}" "${DEST_DIR}/SlapRF/$(basename "${mod}")"
  done
  if [[ -d "${SRC_DIR}/SlapRF/img" ]]; then
    mkdir -p "${DEST_DIR}/SlapRF/img"
    if command -v rsync >/dev/null 2>&1; then
      rsync -r --size-only --delete --no-perms --no-owner --no-group --no-times "${SRC_DIR}/SlapRF/img/" "${DEST_DIR}/SlapRF/img/"
    else
      rm -f "${DEST_DIR}/SlapRF/img"/*.png
      for png in "${SRC_DIR}"/SlapRF/img/*.png; do
        [[ -f "${png}" ]] || continue
        cp -f "${png}" "${DEST_DIR}/SlapRF/img/$(basename "${png}")"
      done
    fi
  fi
  if [[ -d "${SRC_DIR}/SlapRF/snd" ]]; then
    mkdir -p "${DEST_DIR}/SlapRF/snd"
    for wav in "${SRC_DIR}"/SlapRF/snd/*.wav; do
      [[ -f "${wav}" ]] || continue
      cp -f "${wav}" "${DEST_DIR}/SlapRF/snd/$(basename "${wav}")"
    done
  fi
fi

if command -v dot_clean >/dev/null 2>&1; then
  dot_clean -m "${DEST_DIR}" 2>/dev/null || true
  dot_clean -m "${SD_MOUNT}" 2>/dev/null || true
fi
find "${DEST_DIR}" -maxdepth 3 -name "._*" -delete 2>/dev/null || true

echo "[deploy-edgetx] Installed SlapRF Link:"
printf "  %-24s %s\n" "SlapRF.lua" "$(head -n 1 "${DEST_DIR}/SlapRF.lua")"
if [[ -d "${DEST_DIR}/SlapRF/img" ]]; then
  echo "  PNG sprites: $(ls -1 "${DEST_DIR}/SlapRF/img"/*.png 2>/dev/null | wc -l | tr -d ' ') files in SCRIPTS/TOOLS/SlapRF/img/"
fi

# 3. Flush FAT32 buffers and eject BOTH USB LUNs cleanly (flash LUN first so macOS storagekitd never dissents)
sync
if [[ "$(uname -s)" == "Darwin" ]]; then
  sleep 2
  for flash_vol in "/Volumes/RM TX16S" "/Volumes/TX16S" "/Volumes/EDGETX_FLASH"; do
    if [[ -d "${flash_vol}" ]]; then
      flash_dev="$(df "${flash_vol}" 2>/dev/null | awk 'NR==2 {print $1}')"
      diskutil unmount force "${flash_vol}" >/dev/null 2>&1 || true
      if [[ -n "${flash_dev}" ]]; then
        diskutil eject "${flash_dev}" >/dev/null 2>&1 || true
      fi
    fi
  done
  sd_dev="$(df "${SD_MOUNT}" 2>/dev/null | awk 'NR==2 {print $1}')"
  if ! diskutil eject "${SD_MOUNT}" 2>/dev/null; then
    sleep 1
    diskutil unmount force "${SD_MOUNT}" >/dev/null 2>&1 || true
    [[ -n "${sd_dev}" ]] && diskutil eject "${sd_dev}" >/dev/null 2>&1 || true
  fi
  echo "[deploy-edgetx] EdgeTX USB volumes safely ejected. Unplug USB to test."
else
  sync
  echo "[deploy-edgetx] Synced to ${DEST_DIR}. Eject ${SD_MOUNT} before unplugging USB."
fi
