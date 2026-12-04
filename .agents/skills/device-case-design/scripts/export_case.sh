#!/usr/bin/env bash
# Export STLs, preview PNGs and a Bambu Studio / OrcaSlicer 3MF for a device-case-design case.
#
#   export_case.sh path/to/case.scad OUT_DIR NAME [extra openscad -D args...]
#   export_case.sh examples/waveshare_esp32_c5_pico/case.scad /tmp/out pico_u -D 'variant="U"'
#
# Produces in OUT_DIR:
#   NAME_base.stl  NAME_lid.stl  NAME_both.stl  NAME_case.3mf
#   NAME_assembled.png  NAME_open.png  NAME_top.png  NAME_plate.png
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
CASE="$(realpath "$1")"; OUT="$2"; NAME="$3"; shift 3
mkdir -p "$OUT"
for p in base lid both; do
    log="$(openscad "$@" -D "part=\"$p\"" -o "$OUT/${NAME}_$p.stl" "$CASE" 2>&1)"
    grep -E "ECHO|ERROR|WARNING" <<<"$log" | sed "s/^/  [$p] /" || true
done
R=(--imgsize=1400,1000 --colorscheme=Tomorrow)
openscad "$@" -D 'part="assembled"' --camera=12,28,5,55,0,35,120 "${R[@]}" -o "$OUT/${NAME}_assembled.png" "$CASE" 2>/dev/null
openscad "$@" -D 'part="assembled_open"' --camera=12,28,5,55,0,215,120 "${R[@]}" -o "$OUT/${NAME}_open.png" "$CASE" 2>/dev/null
openscad "$@" -D 'part="assembled"' --projection=o --camera=0,0,0,0,0,0,0 --viewall --autocenter \
    --imgsize=700,1500 --colorscheme=Tomorrow -o "$OUT/${NAME}_top.png" "$CASE" 2>/dev/null
openscad "$@" -D 'part="both"' --viewall --autocenter "${R[@]}" -o "$OUT/${NAME}_plate.png" "$CASE" 2>/dev/null
python3 "$HERE/stl_to_3mf.py" -o "$OUT/${NAME}_case.3mf" \
    --name "$NAME base" "$OUT/${NAME}_base.stl" --name "$NAME lid" "$OUT/${NAME}_lid.stl"

# Optional multi-material board + antenna / SMA pigtail preview 3MF (for WebGL 3D docs viewer)
board_args=()
for bp in board_pcb board_fpc board_metal board_brass board_heatshrink board_coax board_led; do
    bstl="$OUT/${NAME}_${bp}.stl"
    if openscad "$@" -D "part=\"$bp\"" -o "$bstl" "$CASE" >/dev/null 2>&1 && [ -s "$bstl" ]; then
        board_args+=(--name "$bp" "$bstl")
    fi
done
if [ ${#board_args[@]} -gt 0 ]; then
    python3 "$HERE/stl_to_3mf.py" --keep-coords -o "$OUT/${NAME}_board.3mf" "${board_args[@]}" >/dev/null
fi
