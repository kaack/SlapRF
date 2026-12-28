#!/usr/bin/env bash
set -euo pipefail

# Deploy SlapRF EdgeTX Lua 5.2 Tools (tools/edgetx/SlapRF.lua + SlapRF/*) to a mounted
# EdgeTX transmitter SD card ("USB Storage (SD)" mode), automatically selecting Color vs
# Monochrome assets (or overriding via --color / --mono / --all), purging stale .luac
# bytecode & macOS AppleDouble files, and unmounting cleanly.

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC_DIR="${REPO_ROOT}/tools/edgetx"

SCREEN_MODE="auto"
SD_MOUNT=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --mono|--bw)
      SCREEN_MODE="mono"
      shift
      ;;
    --color)
      SCREEN_MODE="color"
      shift
      ;;
    --all)
      SCREEN_MODE="all"
      shift
      ;;
    -h|--help)
      echo "Usage: ./scripts/deploy-edgetx.sh [--mono|--color|--all] [SD_MOUNT_PATH]"
      exit 0
      ;;
    *)
      SD_MOUNT="$1"
      shift
      ;;
  esac
done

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
  echo "or pass the mount path explicitly: ./scripts/deploy-edgetx.sh [--mono|--color] \"/Volumes/NO NAME\"" >&2
  exit 1
fi

# Auto-detect Color vs Monochrome radio from mounted flash LUN or edgetx.sdcard.version
detect_screen_mode() {
  if [[ "$(uname -s)" == "Darwin" ]]; then
    for v in "/Volumes/RM Boxer" "/Volumes/RM BOXER" "/Volumes/BOXER" "/Volumes/RM Zorro" "/Volumes/RM ZORRO" "/Volumes/RM TX12" "/Volumes/RM GX12" "/Volumes/RM Pocket" "/Volumes/RM POCKET"; do
      if [[ -d "${v}" ]]; then echo "mono"; return; fi
    done
    for v in "/Volumes/RM TX16S" "/Volumes/TX16S" "/Volumes/RM TX15" "/Volumes/RM GX15"; do
      if [[ -d "${v}" ]]; then echo "color"; return; fi
    done
  fi
  for vf in "${SD_MOUNT}/edgetx.sdcard.version" "${SD_MOUNT}/EDGETX.SDCARD.VERSION"; do
    if [[ -f "${vf}" ]]; then
      local ver
      ver="$(tr '[:upper:]' '[:lower:]' < "${vf}" 2>/dev/null || true)"
      if [[ "${ver}" == *"bw128"* || "${ver}" == *"bw212"* || "${ver}" == *"128x64"* || "${ver}" == *"212x64"* ]]; then
        echo "mono"; return
      elif [[ "${ver}" == *"480x272"* || "${ver}" == *"480x320"* || "${ver}" == *"320x480"* || "${ver}" == *"800x480"* || "${ver}" == *"c480"* || "${ver}" == *"c320"* || "${ver}" == *"c800"* ]]; then
        echo "color"; return
      fi
    fi
  done
  echo "all"
}

if [[ "${SCREEN_MODE}" == "auto" ]]; then
  SCREEN_MODE="$(detect_screen_mode)"
  if [[ "${SCREEN_MODE}" == "all" ]]; then
    echo "[deploy-edgetx] Could not auto-detect Color vs Monochrome; deploying both (pass --mono or --color to deploy only one)."
  else
    echo "[deploy-edgetx] Auto-detected ${SCREEN_MODE} radio."
  fi
fi

is_mono_module() {
  case "$1" in
    qr.lua|mb_*.lua|mp_*.lua|mr_*.lua|mpd_*.lua|mrd_*.lua|m_*.lua) return 0 ;;
    *) return 1 ;;
  esac
}

is_color_module() {
  case "$1" in
    qr.lua|ldr_color.lua|ui_prim.lua|ui_net.lua|ui_laps.lua|ui_sig.lua|*_color.lua) return 0 ;;
    *) return 1 ;;
  esac
}

DEST_DIR="${SD_MOUNT}/SCRIPTS/TOOLS"
echo "[deploy-edgetx] Target SD tools dir: ${DEST_DIR} (mode: ${SCREEN_MODE})"

# 0. Tell macOS Spotlight not to index the radio FAT32 SD card (prevents mds lock / dirty unmount)
touch "${SD_MOUNT}/.metadata_never_index" 2>/dev/null || true

# 1. Remove cached .luac bytecode, legacy SlapRF_*.lua split tools, stale SlapRF/*.lua modules, and macOS AppleDouble files
find "${DEST_DIR}" -maxdepth 1 \( -name "SlapRF*.luac" -o -name "SlapRF_*.lua" -o -name "._SlapRF*" \) -print -delete
if [[ -d "${DEST_DIR}/SlapRF" ]]; then
  find "${DEST_DIR}/SlapRF" \( -name "*.luac" -o -name "*.lua" -o -name "._*" \) -print -delete 2>/dev/null || true
fi

# 2. Deploy unified SlapRF.lua + screen-appropriate SlapRF/*.lua modules (minified via luamin)
#    (+ img/*.png ONLY for Color / All) + snd/*.wav
LUA_BATCH=("${SRC_DIR}/SlapRF.lua" "${DEST_DIR}/SlapRF.lua")
LUA_COPIED=1
if [[ -d "${SRC_DIR}/SlapRF" ]]; then
  mkdir -p "${DEST_DIR}/SlapRF"
  for mod in "${SRC_DIR}"/SlapRF/*.lua; do
    [[ -f "${mod}" ]] || continue
    base="$(basename "${mod}")"
    if [[ "${SCREEN_MODE}" == "mono" ]] && ! is_mono_module "${base}"; then
      continue
    elif [[ "${SCREEN_MODE}" == "color" ]] && ! is_color_module "${base}"; then
      continue
    fi
    LUA_BATCH+=("${mod}" "${DEST_DIR}/SlapRF/${base}")
    LUA_COPIED=$((LUA_COPIED + 1))
  done
fi

MINIFY_HELPER="${REPO_ROOT}/scripts/minify-edgetx-lua.cjs"
LUA_SIZE_NOTE=""
if command -v node >/dev/null 2>&1 && [[ -f "${MINIFY_HELPER}" ]]; then
  read -r _ RAW_LUA_BYTES MIN_LUA_BYTES < <(node "${MINIFY_HELPER}" --batch "${LUA_BATCH[@]}")
  LUA_SIZE_NOTE=" (luamin: ${RAW_LUA_BYTES} B -> ${MIN_LUA_BYTES} B)"
else
  for ((i = 0; i < ${#LUA_BATCH[@]}; i += 2)); do
    cp -f "${LUA_BATCH[i]}" "${LUA_BATCH[i + 1]}"
  done
fi

if [[ -d "${SRC_DIR}/SlapRF" ]]; then

  if [[ "${SCREEN_MODE}" == "mono" ]]; then
    # Monochrome radios never use PNG sprites; remove any leftover img/ folder from prior installs
    if [[ -d "${DEST_DIR}/SlapRF/img" ]]; then
      echo "[deploy-edgetx] Removing unused Color PNG sprites (SCRIPTS/TOOLS/SlapRF/img/) for Monochrome target..."
      rm -rf "${DEST_DIR}/SlapRF/img"
    fi
  elif [[ -d "${SRC_DIR}/SlapRF/img" ]]; then
    mkdir -p "${DEST_DIR}/SlapRF/img"
    if command -v rsync >/dev/null 2>&1; then
      rsync -r --checksum --delete --no-perms --no-owner --no-group --no-times "${SRC_DIR}/SlapRF/img/" "${DEST_DIR}/SlapRF/img/"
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

echo "[deploy-edgetx] Installed SlapRF Link (${SCREEN_MODE}):"
printf "  %-24s %s\n" "SlapRF.lua" "$(head -n 1 "${DEST_DIR}/SlapRF.lua")"
echo "  Lua scripts: ${LUA_COPIED} files${LUA_SIZE_NOTE}"
if [[ -d "${DEST_DIR}/SlapRF/img" ]]; then
  echo "  PNG sprites: $(ls -1 "${DEST_DIR}/SlapRF/img"/*.png 2>/dev/null | wc -l | tr -d ' ') files in SCRIPTS/TOOLS/SlapRF/img/"
else
  echo "  PNG sprites: skipped (Monochrome target)"
fi

# 3. Flush FAT32 buffers and eject BOTH USB LUNs cleanly (flash LUN first so macOS storagekitd never dissents)
sync
if [[ "$(uname -s)" == "Darwin" ]]; then
  sleep 2
  for flash_vol in "/Volumes/RM TX16S" "/Volumes/TX16S" "/Volumes/RM TX15" "/Volumes/RM GX15" "/Volumes/RM Boxer" "/Volumes/RM BOXER" "/Volumes/BOXER" "/Volumes/RM Zorro" "/Volumes/RM ZORRO" "/Volumes/RM TX12" "/Volumes/RM GX12" "/Volumes/RM Pocket" "/Volumes/RM POCKET" "/Volumes/EDGETX_FLASH"; do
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
