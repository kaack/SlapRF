#!/usr/bin/env bash
# Interference checks for a sliding-lid case that follows the device-case-design "case contract".
#
#   check_case.sh path/to/case.scad [extra openscad -D args...]
#   check_case.sh case.scad -D 'variant="PCB"'
#
# Checks (each must print "EMPTY"):
#   base_vs_lid_drop    lid lowered straight down in its open (drop-in) position vs base
#   base_vs_lid_closed  lid slid fully closed vs base (tabs under lips, detent seated)
#   parts_vs_lid_drop   lid in drop position vs board components (PCB slab itself excluded)
#   parts_vs_lid_closed lid closed vs board components (clamp ribs may touch PCB top only)
#   base_vs_parts       base vs board components (USB shell must pass through its opening)
set -euo pipefail
CASE="$(realpath "$1")"; shift
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
cat > "$TMP/check.scad" <<EOF
include <$CASE>
mode = "base_vs_lid_drop";
module _parts() {
    difference() {
        board();
        translate([pcb_x0-1, pcb_y0-2, pcb_z-0.01]) cube([pcb_wid+2, pcb_len+4, pcb_thick+0.02]);
    }
}
if (mode == "base_vs_lid_drop")    intersection() { base(); translate([0, slide_s, rb]) lid(); }
if (mode == "base_vs_lid_closed")  intersection() { base(); translate([0, 0, rb]) lid(); }
if (mode == "parts_vs_lid_drop")   intersection() { _parts(); translate([0, slide_s, rb]) lid(); }
if (mode == "parts_vs_lid_closed") intersection() { _parts(); translate([0, 0, rb]) lid(); }
if (mode == "base_vs_parts")       intersection() { base(); _parts(); }
EOF
fail=0
for m in base_vs_lid_drop base_vs_lid_closed parts_vs_lid_drop parts_vs_lid_closed base_vs_parts; do
    out="$(openscad -D 'part="none"' "$@" -D "mode=\"$m\"" -o "$TMP/$m.stl" "$TMP/check.scad" 2>&1 || true)"
    if grep -q "Current top level object is empty" <<<"$out"; then
        printf '  %-22s EMPTY\n' "$m"
    else
        fail=1
        printf '  %-22s COLLISION\n' "$m"
        python3 - "$TMP/$m.stl" <<'PY'
import sys
v=[tuple(map(float,l.split()[1:4])) for l in open(sys.argv[1]) if l.strip().startswith("vertex")]
if v:
    xs,ys,zs=zip(*v)
    print(f"      bbox x {min(xs):.2f}..{max(xs):.2f}  y {min(ys):.2f}..{max(ys):.2f}  z {min(zs):.2f}..{max(zs):.2f}")
PY
    fi
done
exit $fail
