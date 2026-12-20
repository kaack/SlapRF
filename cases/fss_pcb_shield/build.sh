#!/usr/bin/env bash
# Build & verify the Frameless 5-PCB 5.8 GHz FSS Shield (Flat Hook Base + 8 Corner End Caps `.3mf` + JLCPCB Gerbers)
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
SCAD="$DIR/fss_pcb_frame.scad"
STL23MF="$DIR/../../.agents/skills/device-case-design/scripts/stl_to_3mf.py"

mkdir -p "$DIR/images" "$DIR/preview"

echo "== 1. Generating 62x62mm KiCad PCB & JLCPCB Gerber ZIP =="
python3 "$DIR/pcb/generate_pcb.py"

check_tris() {
    local want="$1" label="$2"; shift 2
    local tmp_stl
    tmp_stl="$(mktemp --suffix=.stl)"
    openscad -o "$tmp_stl" "$@" "$SCAD" >/dev/null 2>&1 || true
    local tris
    tris="$(grep -c 'facet normal' "$tmp_stl" || true)"
    rm -f "$tmp_stl"
    if [ "$want" = "zero" ] && [ "$tris" -ne 0 ]; then
        echo "FAIL: $label expected 0 triangles, got $tris" >&2
        exit 1
    fi
    if [ "$want" = "nonzero" ] && [ "$tris" -eq 0 ]; then
        echo "FAIL: $label expected >0 triangles, got 0" >&2
        exit 1
    fi
    echo "  [ok] $label ($tris tris)"
}

NAME="slaprf-fss-pcb-frame"
echo "== 2. Building & Verifying $NAME.3mf (1x Flat Base + 4x B Bottom Corner Caps + 4x T Top Corner Caps) =="

check_tris zero    "all_5_pcbs_base_caps_timer_usb_clearance" -D 'part="check_rigid"'      -D 'enable_latch=false'
check_tris nonzero "corner_cap_pcb_click_detents"             -D 'part="check_cap_detent"' -D 'enable_latch=true'

tmp="$(mktemp -d)"
openscad -o "$tmp/base.stl"    -D 'part="base"'    "$SCAD" >/dev/null 2>&1
openscad -o "$tmp/bot_cap.stl" -D 'part="bot_cap"' "$SCAD" >/dev/null 2>&1
openscad -o "$tmp/top_cap.stl" -D 'part="top_cap"' "$SCAD" >/dev/null 2>&1

python3 - "$tmp/base.stl" "$tmp/bot_cap.stl" "$tmp/top_cap.stl" <<'PY'
import sys, math
from collections import defaultdict, deque

for p in sys.argv[1:]:
    tris, adj, cur = [], defaultdict(list), []
    for line in open(p):
        s = line.strip()
        if s.startswith("vertex"):
            cur.append(tuple(round(float(x), 4) for x in s.split()[1:4]))
            if len(cur) == 3:
                ti = len(tris); tris.append(cur)
                for v in cur: adj[v].append(ti)
                cur = []
    seen = [False] * len(tris); comps = 0
    for i in range(len(tris)):
        if not seen[i]:
            comps += 1; q = deque([i]); seen[i] = True
            while q:
                u = q.popleft()
                for v in tris[u]:
                    for w in adj[v]:
                        if not seen[w]: seen[w] = True; q.append(w)
    if comps != 1:
        raise SystemExit(f"FAIL: {p} has {comps} disconnected shells (expected 1 monolithic shell)!")
    zmin = min(v[2] for t in tris for v in t)
    worst = 0.0
    for p0, p1, p2 in tris:
        if max(p0[2], p1[2], p2[2]) <= zmin + 0.55:
            continue
        ux, uy, uz = p1[0]-p0[0], p1[1]-p0[1], p1[2]-p0[2]
        vx, vy, vz = p2[0]-p0[0], p2[1]-p0[1], p2[2]-p0[2]
        nx, ny, nz = uy*vz - uz*vy, uz*vx - ux*vz, ux*vy - uy*vx
        a2 = math.hypot(nx, math.hypot(ny, nz))
        if a2 < 0.01:
            continue
        nz /= a2
        if nz < -0.01:
            deg = math.degrees(math.asin(min(1.0, -nz)))
            if deg > worst:
                worst = deg
    if worst > 46.5:
        raise SystemExit(f"FAIL: {p} has {worst:.1f} deg overhang from vertical (limit 46.5 deg)!")
    print(f"  [ok] supportless overhang {p.split('/')[-1]} ({len(tris)} tris, max overhang = {worst:.1f} deg)")
PY

# Arrange all 9 parts cleanly onto the 256x256 mm Bambu plate as individually selectable 3MF objects!
python3 - "$tmp" <<'PY'
import os, sys

d = sys.argv[1]
def shift_stl(in_p, out_p, dx, dy):
    out = []
    for line in open(in_p):
        s = line.strip()
        if s.startswith("vertex"):
            _, x, y, z = s.split()
            out.append(f"      vertex {float(x)+dx:.4f} {float(y)+dy:.4f} {float(z):.4f}\n")
        else:
            out.append(line)
    open(out_p, "w").write("".join(out))

shift_stl(f"{d}/base.stl", f"{d}/obj_base.stl", -28.0, 0.0)
for i in range(4):
    yy = -30.0 + i * 20.0
    shift_stl(f"{d}/bot_cap.stl", f"{d}/obj_bot_{i+1}.stl", 22.0, yy)
    shift_stl(f"{d}/top_cap.stl", f"{d}/obj_top_{i+1}.stl", 44.0, yy)
PY

python3 "$STL23MF" --plate 256 --cols 5 --gap 6 -o "$DIR/$NAME.3mf" \
    --name "Flat Base"            "$tmp/obj_base.stl" \
    --name "Bottom Corner Cap 1"  "$tmp/obj_bot_1.stl" \
    --name "Bottom Corner Cap 2"  "$tmp/obj_bot_2.stl" \
    --name "Bottom Corner Cap 3"  "$tmp/obj_bot_3.stl" \
    --name "Bottom Corner Cap 4"  "$tmp/obj_bot_4.stl" \
    --name "Top Corner Cap 1"     "$tmp/obj_top_1.stl" \
    --name "Top Corner Cap 2"     "$tmp/obj_top_2.stl" \
    --name "Top Corner Cap 3"     "$tmp/obj_top_3.stl" \
    --name "Top Corner Cap 4"     "$tmp/obj_top_4.stl"

echo "== 3. Building 3D Assembled Docs Viewer Model ($DIR/preview/$NAME-board.3mf) =="
for p in \
    preview_frame_base preview_frame_top \
    preview_pcb_floor preview_pcb_wall_s preview_pcb_wall_e preview_pcb_wall_n preview_pcb_wall_w \
    preview_copper_floor preview_copper_wall_s preview_copper_wall_e preview_copper_wall_n preview_copper_wall_w \
    preview_timer; do
    openscad -o "$tmp/$p.stl" -D "part=\"$p\"" "$SCAD" >/dev/null 2>&1
done

python3 "$STL23MF" --keep-coords -o "$DIR/preview/$NAME-board.3mf" \
    --name "fss_frame_base"    "$tmp/preview_frame_base.stl" \
    --name "fss_frame_top"     "$tmp/preview_frame_top.stl" \
    --name "fss_pcb_floor"     "$tmp/preview_pcb_floor.stl" \
    --name "fss_pcb_wall_s"    "$tmp/preview_pcb_wall_s.stl" \
    --name "fss_pcb_wall_e"    "$tmp/preview_pcb_wall_e.stl" \
    --name "fss_pcb_wall_n"    "$tmp/preview_pcb_wall_n.stl" \
    --name "fss_pcb_wall_w"    "$tmp/preview_pcb_wall_w.stl" \
    --name "fss_copper_floor"  "$tmp/preview_copper_floor.stl" \
    --name "fss_copper_wall_s" "$tmp/preview_copper_wall_s.stl" \
    --name "fss_copper_wall_e" "$tmp/preview_copper_wall_e.stl" \
    --name "fss_copper_wall_n" "$tmp/preview_copper_wall_n.stl" \
    --name "fss_copper_wall_w" "$tmp/preview_copper_wall_w.stl" \
    --name "fss_timer"         "$tmp/preview_timer.stl"

xvfb-run -a openscad -o "$DIR/images/$NAME-step1-base.png" \
    --imgsize=1600,1200 --colorscheme="Tomorrow Night" --projection=p --autocenter --viewall \
    --camera=0,0,0,50,0,34,210 -D 'part="step_base_caps"' "$SCAD" >/dev/null 2>&1

xvfb-run -a openscad -o "$DIR/images/$NAME-assembled.png" \
    --imgsize=1600,1200 --colorscheme="Tomorrow Night" --projection=p --autocenter --viewall \
    --camera=0,0,0,54,0,34,250 -D 'part="assembled"' "$SCAD" >/dev/null 2>&1

xvfb-run -a openscad --render -o "$DIR/images/$NAME-plate.png" \
    --imgsize=1600,1200 --colorscheme="Tomorrow Night" --projection=p --autocenter --viewall \
    --camera=0,0,0,48,0,25,280 -D 'part="plate"' "$SCAD" >/dev/null 2>&1

rm -rf "$tmp"
echo "== Built $DIR/$NAME.3mf (9 objects) & $DIR/pcb/jlcpcb-slaprf-fss-5g8-panel.zip OK =="
