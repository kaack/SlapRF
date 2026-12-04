#!/usr/bin/env bash
# Rebuild every 3D-printed case under cases/: interference checks, then 3MF + preview images.
#
#   cases/build.sh                      # all cases
#   cases/build.sh waveshare_esp32_c5_pico
#
# Each case directory holds:
#   case.scad      parametric OpenSCAD source (follows the device-case-design "case contract")
#   variants.tsv   one line per printable variant: <output-name><TAB><openscad -D assignment>
# Outputs written next to case.scad:
#   <name>.3mf                 base + lid as two objects, ready for Bambu Studio / OrcaSlicer
#   images/<name>-assembled.png, -open.png, -top.png, -plate.png
# STLs are built in a temp dir and not kept (see cases/.gitignore).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
TOOLS="$ROOT/../.agents/skills/device-case-design/scripts"
command -v openscad >/dev/null || { echo "openscad not found (sudo apt install openscad)"; exit 1; }

cases=("$@")
if [ ${#cases[@]} -eq 0 ]; then
    for d in "$ROOT"/*/; do [ -f "$d/case.scad" ] && cases+=("$(basename "$d")"); done
fi

for c in "${cases[@]}"; do
    dir="$ROOT/$c"
    [ -f "$dir/case.scad" ] && [ -f "$dir/variants.tsv" ] || { echo "skip $c (needs case.scad + variants.tsv)"; continue; }
    mkdir -p "$dir/images" "$dir/preview"
    while IFS=$'\t' read -r name assign; do
        [ -z "$name" ] || [ "${name:0:1}" = "#" ] && continue
        echo "== $c / $name ($assign)"
        "$TOOLS/check_case.sh" "$dir/case.scad" -D "$assign"
        tmp="$(mktemp -d)"
        "$TOOLS/export_case.sh" "$dir/case.scad" "$tmp" "$name" -D "$assign" | grep -E "OUTER|wrote" | sort -u
        cp "$tmp/$name""_case.3mf" "$dir/$name.3mf"
        [ -f "$tmp/${name}_board.3mf" ] && cp "$tmp/${name}_board.3mf" "$dir/preview/$name-board.3mf"
        for v in assembled open top plate; do cp "$tmp/${name}_$v.png" "$dir/images/$name-$v.png"; done
        rm -rf "$tmp"
    done < "$dir/variants.tsv"
done
