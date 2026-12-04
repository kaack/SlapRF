#!/usr/bin/env bash
# Interference checks for a sliding-lid case that follows the device-case-design "case contract".
#
#   check_case.sh path/to/case.scad [extra openscad -D args...]
#   check_case.sh case.scad -D 'variant="PCB"'
#
# Checks (each must print "EMPTY"):
#   base_vs_lid_drop    lid lowered straight down in its open (drop-in) position vs base, using
#                       lid(false) = without the flexing detent ridge (it rides over the rear wall)
#   base_vs_lid_closed  lid slid fully closed vs base (tabs under lips), using lid(false): the detent ridge
#                       intentionally overlaps the rear wall corner by det_pre (wedge preload, no play)
#   parts_vs_lid_drop   lid in drop position vs board components (PCB slab itself excluded)
#   parts_vs_lid_closed lid closed vs board components (clamp ribs may touch PCB top only)
#   base_vs_parts       base vs board components (USB shell must pass through its opening)
# And three checks where a collision is REQUIRED:
#   detent_preload      closed lid's ridge overlaps the rear wall's inner top corner (det_pre), so the
#                       flexed tongue pushes the lid against its front stop: no fore/aft play (PRELOADED)
#   detent_holds        lid pulled 1.5 mm open AND lifted 0.4 mm (0.3 play + 0.1 print tolerance) must hit the base (ridge
#                       against the lip behind its groove); otherwise the catch "floats"
#   side_spring         closed lid's outward-angled side ribs must overlap the inside walls (rib_pre),
#                       applying outward spring pressure so the lid does not rattle (SNUG)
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
if (mode == "base_vs_lid_drop")    intersection() { base(); translate([0, slide_s, rb]) lid(false, false); }
if (mode == "base_vs_lid_closed")  intersection() { base(); translate([0, 0, rb]) lid(false, false); }
if (mode == "parts_vs_lid_drop")   intersection() { _parts(); translate([0, slide_s, rb]) lid(false, true); }
if (mode == "parts_vs_lid_closed") intersection() { _parts(); translate([0, 0, rb]) lid(true, true); }
if (mode == "base_vs_parts")       intersection() { base(); _parts(); }
// detent preload: closed lid (with ridge) must touch the rear wall corner -> no fore/aft play
if (mode == "detent_preload")      intersection() { base(); translate([0, 0, rb]) lid(true, false);
    translate([wall + 0.05, out_l - wall_r - 2, -50]) cube([out_w - 2*wall - 0.1, wall_r + 5, 100]); }
// detent: only look at the rear-wall zone between the side walls (ignore tabs/lips)
if (mode == "detent_holds")        intersection() { base(); translate([0, 1.5, rb + 0.4]) lid(true, false);
    translate([wall + 0.05, out_l - wall_r - 0.3, -50]) cube([out_w - 2*wall - 0.1, wall_r + 5, 100]); }
// side spring preload: outward-angled side ribs must press into the inside side walls
if (mode == "side_spring")         intersection() { base(); translate([0, 0, rb]) lid(false, true); }
// rear slide hard-stopper: pulling past the lift-out opening (+slide_s + gap_clr) must hit solid rail stops
if (mode == "slide_back_stop")     intersection() { base(); translate([0, slide_s + 0.65, rb]) lid(false, false); }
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
out="$(openscad -D 'part="none"' "$@" -D 'mode="detent_holds"' -o "$TMP/detent.stl" "$TMP/check.scad" 2>&1 || true)"
if grep -q "Current top level object is empty" <<<"$out"; then
    fail=1; printf '  %-22s FLOATS (nothing stops the lid sliding open)\n' detent_holds
else
    printf '  %-22s HOLDS\n' detent_holds
fi
out="$(openscad -D 'part="none"' "$@" -D 'mode="detent_preload"' -o "$TMP/preload.stl" "$TMP/check.scad" 2>&1 || true)"
if grep -q "Current top level object is empty" <<<"$out"; then
    fail=1; printf '  %-22s LOOSE (closed lid can slide: ridge does not preload the rear wall)\n' detent_preload
else
    printf '  %-22s PRELOADED\n' detent_preload
fi
out="$(openscad -D 'part="none"' "$@" -D 'mode="side_spring"' -o "$TMP/spring.stl" "$TMP/check.scad" 2>&1 || true)"
if grep -q "Current top level object is empty" <<<"$out"; then
    fail=1; printf '  %-22s RATTLE (side ribs do not preload the inside case walls)\n' side_spring
else
    printf '  %-22s SNUG\n' side_spring
fi
out="$(openscad -D 'part="none"' "$@" -D 'mode="slide_back_stop"' -o "$TMP/stop.stl" "$TMP/check.scad" 2>&1 || true)"
if grep -q "Current top level object is empty" <<<"$out"; then
    fail=1; printf '  %-22s OVERRUN (lid can slide past the lift-out opening into board components!)\n' slide_back_stop
else
    printf '  %-22s STOPPED\n' slide_back_stop
fi
exit $fail
