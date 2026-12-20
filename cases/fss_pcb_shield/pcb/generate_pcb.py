#!/usr/bin/env python3
"""Programmatic PCB & JLCPCB Gerber Generator for the SlapRF 5.8 GHz Band-Stop FSS Panel.

Generates from exact FDTD-verified parameters (`dx = 0.10 mm` full-wave Maxwell solver):
  - `slaprf-fss-5g8-panel.kicad_pcb` (KiCad 7/8/9 native S-expression PCB)
  - `jlcpcb-slaprf-fss-5g8-panel.zip` (RS-274X Gerbers + Excellon drill ready for JLCPCB $2 5-pack)
  - `slaprf-fss-5g8-panel-preview.png` (2x Retina visual inspection sheet)

Board specs (1 single $2.00 5-pack order builds 1 Floor + 4 Side Walls = 5 faces):
  - Size: 62.00 x 62.00 mm (<= 100 x 100 mm JLCPCB promotional tier), 1.60 mm FR-4 (eps_r ~ 4.4), 1 oz Cu
  - Grid: 6 x 6 periodic array (pitch P = 10.00 mm, 34 intact convoluted 4-arm resonators per panel)
  - Resonator (`F.Cu`): L_out = 8.00 mm, trace width w = 0.60 mm, U-slot span s = 2.00 mm, inset d = 2.20 mm
    -> 3D FDTD S21: -22.3 dB @ 5.60 GHz, -30.0 dB @ 5.70 GHz, -29.0 dB @ 5.80 GHz, -21.3 dB @ 5.90 GHz,
       and -1.50 dB pass-through @ 2.40 GHz BLE / ESP-NOW!
  - Edge notch: 13.40 x 8.20 mm USB-C cutout centered on one edge (passes the USB power cable through the
    bottom Floor PCB + Flat Base opening, while all 4 side Wall PCBs orient notch-up so the lower 52 mm is 100% solid cells).
  - CAM tooling & mask openings: Two Ø 1.00 mm PTH holes in the copper-free border flanking the USB-C notch
    plus two Ø 1.00 mm top-corner fiducials for JLCPCB automated CAM inspection.
"""
import math
import os
import zipfile
from PIL import Image, ImageDraw, ImageFont

DIR = os.path.dirname(os.path.abspath(__file__))

# ---- Exact FDTD-Verified Parameters (`mm`) ----
BOARD_W = 62.00
BOARD_H = 62.00
CORNER_R = 1.00

PITCH = 10.00
NX, NY = 6, 6
L_OUT = 8.00
TRACE_W = 0.60
INSET_S = 2.00
INSET_D = 2.20

# USB-C edge cutout on bottom edge (`y = -31.0 .. -22.8 mm`, `x = -6.7 .. +6.7 mm`; leaves 3.80 mm to row-2 copper!)
USB_NOTCH_W = 13.40
USB_NOTCH_H = 8.20

# Two Ø 1.00 mm plated tooling/tie holes in the copper-free zone flanking the USB-C notch
# (>= 1.20 mm clear of Row-1 resonators and >= 1.30 mm clear of the USB-C notch edge) + two Ø 1.00 mm
# top-corner fiducials so JLCPCB automated CAM sees populated PTH drill + top/bottom solder-mask
# openings while keeping 100% protective solder mask over all 34 FSS resonators.
CAM_PTH_HOLES: list[tuple[float, float]] = [(-8.90, -26.50), (8.90, -26.50)]
CAM_PTH_DRILL = 1.00
CAM_PTH_PAD = 1.80
CAM_PTH_MASK = 1.90

CAM_FIDUCIALS: list[tuple[float, float]] = [(-29.50, 29.50), (29.50, 29.50)]
CAM_FID_CU = 1.00
CAM_FID_MASK = 1.60


def cell_centerline_loop(cx: float, cy: float) -> list[tuple[float, float]]:
    """Return closed centerline points `(x, y)` of the `0.60 mm`-wide convoluted 4-arm square loop.

    With a `0.60 x 0.60 mm` square aperture (`Gerber D10`), drawing along this centerline
    produces the exact `8.00 mm` outer / `6.80 mm` inner / `2.20 mm` inset copper geometry!
    """
    rc = 0.5 * L_OUT - 0.5 * TRACE_W          # 3.70 mm centerline outer radius
    u_leg = 0.5 * INSET_S - 0.5 * TRACE_W     # 0.70 mm centerline U-leg offset (`inner slot = 0.80 mm`!)
    v_bot = rc - INSET_D                      # 1.50 mm centerline U-bottom radius (`outer = 1.80, inner = 1.20`!)

    # Walk clockwise around all 4 sides starting from Top inset center `(0, +v_bot)`
    pts_local = [
        (0.00,   v_bot),
        (u_leg,  v_bot),
        (u_leg,  rc),
        (rc,     rc),
        (rc,     u_leg),
        (v_bot,  u_leg),
        (v_bot, -u_leg),
        (rc,    -u_leg),
        (rc,    -rc),
        (u_leg, -rc),
        (u_leg, -v_bot),
        (-u_leg,-v_bot),
        (-u_leg,-rc),
        (-rc,   -rc),
        (-rc,   -u_leg),
        (-v_bot,-u_leg),
        (-v_bot, u_leg),
        (-rc,    u_leg),
        (-rc,    rc),
        (-u_leg, rc),
        (-u_leg, v_bot),
        (0.00,   v_bot),
    ]
    return [(round(cx + dx, 4), round(cy + dy, 4)) for (dx, dy) in pts_local]


def cell_outer_inner_polys(cx: float, cy: float) -> tuple[list[tuple[float, float]], list[tuple[float, float]]]:
    """Exact outer and inner boundary polygons (for KiCad `gr_poly` / `fp_poly` & 2D preview)."""
    ro = 0.5 * L_OUT                       # 4.00 mm
    ri = ro - TRACE_W                      # 3.40 mm
    hs_in = 0.5 * INSET_S - TRACE_W        # 0.40 mm (`0.80 mm` slot gap)
    hs_out = 0.5 * INSET_S                 # 1.00 mm
    vo = ro - INSET_D                      # 1.80 mm
    vi = ro - INSET_D - TRACE_W            # 1.20 mm

    outer_q = [
        (hs_in, vo), (hs_in, ro), (ro, ro), (ro, hs_in), (vo, hs_in),
        (vo, -hs_in), (ro, -hs_in), (ro, -ro), (hs_in, -ro), (hs_in, -vo),
        (-hs_in, -vo), (-hs_in, -ro), (-ro, -ro), (-ro, -hs_in), (-vo, -hs_in),
        (-vo, hs_in), (-ro, hs_in), (-ro, ro), (-hs_in, ro), (-hs_in, vo),
    ]
    inner_q = [
        (hs_out, vi), (hs_out, ri), (ri, ri), (ri, hs_out), (vi, hs_out),
        (vi, -hs_out), (ri, -hs_out), (ri, -ri), (hs_out, -ri), (hs_out, -vi),
        (-hs_out, -vi), (-hs_out, -ri), (-ri, -ri), (-ri, -hs_out), (-vi, -hs_out),
        (-vi, hs_out), (-ri, hs_out), (-ri, ri), (-hs_out, ri), (-hs_out, vi),
    ]
    return (
        [(round(cx + x, 4), round(cy + y, 4)) for x, y in outer_q],
        [(round(cx + x, 4), round(cy + y, 4)) for x, y in inner_q],
    )


def active_cell_centers() -> list[tuple[float, float]]:
    """Return centers `(cx, cy)` of all intact `10.0 mm` cells outside the bottom-center USB-C notch."""
    centers = []
    for iy in range(NY):
        cy = (iy - (NY - 1) * 0.5) * PITCH  # -25, -15, -5, +5, +15, +25 mm
        for ix in range(NX):
            cx = (ix - (NX - 1) * 0.5) * PITCH
            # Skip the 2 bottom-center cells `(cx = +/-5, cy = -25)` where the 13.4 x 8.0 mm USB-C notch sits!
            if iy == 0 and abs(cx) < 10.0:
                continue
            centers.append((cx, cy))
    return centers


def board_outline_points() -> list[tuple[float, float]]:
    """Closed clockwise board outline `(x, y)` in mm with rounded corners, USB-C bottom notch,
    and 8 subtle 0.55 mm corner-cap snap dimples (`at +/-22.5 mm`, 1.45 mm clear of all copper!)."""
    hw, hh = BOARD_W * 0.5, BOARD_H * 0.5
    nw = USB_NOTCH_W * 0.5
    nh = -hh + USB_NOTCH_H
    d_pos = 22.50   # Distance from center along each edge (`8.5 mm` from each corner)
    d_half = 1.25   # Half-width of smooth snap dimple (`2.50 mm` wide)
    d_dep = 0.55    # Depth of snap dimple (`leaves 1.45 mm / 57 mil margin to 29.0 mm copper!`)
    pts: list[tuple[float, float]] = []

    def arc_pts(acx, acy, r, a0_deg, a1_deg, steps=8):
        for k in range(steps + 1):
            a = math.radians(a0_deg + (a1_deg - a0_deg) * k / steps)
            pts.append((round(acx + r * math.cos(a), 4), round(acy + r * math.sin(a), 4)))

    def dimple_along_edge(p_start, p_end, inward_nx, inward_ny, centers_t):
        ex, ey = p_end[0] - p_start[0], p_end[1] - p_start[1]
        L = math.hypot(ex, ey)
        ux, uy = ex / L, ey / L
        for tc in centers_t:
            t0, t1 = tc - d_half, tc + d_half
            pts.append((round(p_start[0] + ux * t0, 4), round(p_start[1] + uy * t0, 4)))
            for s in range(1, 8):
                ang = math.pi * s / 8.0
                off_u = -d_half * math.cos(ang)
                off_n = d_dep * math.sin(ang)
                pts.append((
                    round(p_start[0] + ux * (tc + off_u) + inward_nx * off_n, 4),
                    round(p_start[1] + uy * (tc + off_u) + inward_ny * off_n, 4),
                ))
            pts.append((round(p_start[0] + ux * t1, 4), round(p_start[1] + uy * t1, 4)))

    # 1. Bottom-left corner + Left edge (`x = -hw`, going up from `-hh` to `+hh`)
    arc_pts(-hw + CORNER_R, -hh + CORNER_R, CORNER_R, 270, 180)
    dimple_along_edge((-hw, -hh), (-hw, hh), +1.0, 0.0, [hh - d_pos, hh + d_pos])

    # 2. Top-left corner + Top edge (`y = +hh`, going right from `-hw` to `+hw`)
    arc_pts(-hw + CORNER_R, hh - CORNER_R, CORNER_R, 180, 90)
    dimple_along_edge((-hw, hh), (hw, hh), 0.0, -1.0, [hw - d_pos, hw + d_pos])

    # 3. Top-right corner + Right edge (`x = +hw`, going down from `+hh` to `-hh`)
    arc_pts(hw - CORNER_R, hh - CORNER_R, CORNER_R, 90, 0)
    dimple_along_edge((hw, hh), (hw, -hh), -1.0, 0.0, [hh - d_pos, hh + d_pos])

    # 4. Bottom-right corner + Bottom edge (`y = -hh`, going left from `+hw` to `-hw` with right dimple, USB-C notch, left dimple)
    arc_pts(hw - CORNER_R, -hh + CORNER_R, CORNER_R, 0, -90)
    dimple_along_edge((hw, -hh), (-hw, -hh), 0.0, +1.0, [hw - d_pos])
    pts.append((round(nw, 4), round(-hh, 4)))
    arc_pts( nw - 1.0, nh - 1.0, 1.0,  0,  90, steps=6)
    arc_pts(-nw + 1.0, nh - 1.0, 1.0, 90, 180, steps=6)
    pts.append((round(-nw, 4), round(-hh, 4)))
    dimple_along_edge((hw, -hh), (-hw, -hh), 0.0, +1.0, [hw + d_pos])

    pts.append(pts[0])
    return pts


# ============================================================================
# 1. RS-274X Gerber & Excellon Drill Generator (`%FSLAX46Y46*%`, `%MOMM*%`)
# ============================================================================

def _gcoord(val_mm: float) -> str:
    return str(int(round(val_mm * 1_000_000)))


def _gerber_header(func_comment: str) -> list[str]:
    return [
        f"G04 {func_comment}*",
        "G04 Generated deterministically by SlapRF generate_pcb.py*",
        "%FSLAX46Y46*%",
        "%MOMM*%",
        "%LPD*%",
    ]


def build_gerber_f_cu() -> str:
    lines = _gerber_header("SlapRF 5.8 GHz FSS Panel - Top Copper (F.Cu)")
    # Exact `0.6000 x 0.6000 mm` square aperture draws crisp rectilinear 0.60 mm traces!
    lines.append("%ADD10R,0.600000X0.600000*%")
    lines.append(f"%ADD11C,{CAM_PTH_PAD:.6f}*%")
    lines.append(f"%ADD12C,{CAM_FID_CU:.6f}*%")
    lines.append("D10*")
    for cx, cy in active_cell_centers():
        pts = cell_centerline_loop(cx, cy)
        x0, y0 = pts[0]
        lines.append(f"X{_gcoord(x0)}Y{_gcoord(y0)}D02*")
        for x, y in pts[1:]:
            lines.append(f"X{_gcoord(x)}Y{_gcoord(y)}D01*")
    lines.append("D11*")
    for hx, hy in CAM_PTH_HOLES:
        lines.append(f"X{_gcoord(hx)}Y{_gcoord(hy)}D03*")
    lines.append("D12*")
    for fx, fy in CAM_FIDUCIALS:
        lines.append(f"X{_gcoord(fx)}Y{_gcoord(fy)}D03*")
    lines.append("M02*")
    return "\n".join(lines) + "\n"


def build_gerber_b_cu() -> str:
    # Keep B.Cu RF-clear across the entire 60x60 mm active array (so broadside mutual inductance
    # never shifts the 5.80 GHz notch!), placing only the 2 PTH annular pads flanking the USB-C
    # notch and 2 top-corner fiducial dots outside the array.
    lines = _gerber_header("SlapRF 5.8 GHz FSS Panel - Bottom Copper (B.Cu - RF Clear)")
    lines.append(f"%ADD11C,{CAM_PTH_PAD:.6f}*%")
    lines.append(f"%ADD12C,{CAM_FID_CU:.6f}*%")
    lines.append("D11*")
    for hx, hy in CAM_PTH_HOLES:
        lines.append(f"X{_gcoord(hx)}Y{_gcoord(hy)}D03*")
    lines.append("D12*")
    for fx, fy in CAM_FIDUCIALS:
        lines.append(f"X{_gcoord(fx)}Y{_gcoord(fy)}D03*")
    lines.append("M02*")
    return "\n".join(lines) + "\n"


def build_gerber_mask(layer_name: str) -> str:
    # Negative solder-mask layer: expose ONLY the 2 PTH pads and 2 corner fiducials so JLCPCB CAM
    # sees valid top & bottom mask openings while keeping 100% LPI solder mask over all 34 FSS loops!
    lines = _gerber_header(f"SlapRF 5.8 GHz FSS Panel - {layer_name}")
    lines.append(f"%ADD11C,{CAM_PTH_MASK:.6f}*%")
    lines.append(f"%ADD12C,{CAM_FID_MASK:.6f}*%")
    lines.append("D11*")
    for hx, hy in CAM_PTH_HOLES:
        lines.append(f"X{_gcoord(hx)}Y{_gcoord(hy)}D03*")
    lines.append("D12*")
    for fx, fy in CAM_FIDUCIALS:
        lines.append(f"X{_gcoord(fx)}Y{_gcoord(fy)}D03*")
    lines.append("M02*")
    return "\n".join(lines) + "\n"


def build_gerber_edge_cuts() -> str:
    lines = _gerber_header("SlapRF 5.8 GHz FSS Panel - Board Outline (Edge.Cuts)")
    lines.append("%ADD10C,0.150000*%")
    lines.append("D10*")
    pts = board_outline_points()
    lines.append(f"X{_gcoord(pts[0][0])}Y{_gcoord(pts[0][1])}D02*")
    for x, y in pts[1:]:
        lines.append(f"X{_gcoord(x)}Y{_gcoord(y)}D01*")
    lines.append("M02*")
    return "\n".join(lines) + "\n"


def build_gerber_silkscreen(top: bool) -> str:
    lines = _gerber_header("SlapRF 5.8 GHz FSS Panel - " + ("Top Silkscreen" if top else "Bottom Silkscreen"))
    lines.append("%ADD10C,0.180000*%")
    lines.append("D10*")
    if top:
        # Subtle orientation bracket around the USB-C notch (kept clear of PTH mask openings)
        lines.append(f"X{_gcoord(-7.2)}Y{_gcoord(-30.3)}D02*")
        lines.append(f"X{_gcoord(-7.2)}Y{_gcoord(-22.1)}D01*")
        lines.append(f"X{_gcoord(7.2)}Y{_gcoord(-22.1)}D01*")
        lines.append(f"X{_gcoord(7.2)}Y{_gcoord(-30.3)}D01*")
    else:
        # Small rear corner orientation tick so B_Silkscreen is also non-empty
        lines.append(f"X{_gcoord(-7.2)}Y{_gcoord(-22.1)}D02*")
        lines.append(f"X{_gcoord(7.2)}Y{_gcoord(-22.1)}D01*")
    lines.append("M02*")
    return "\n".join(lines) + "\n"


def build_excellon_drill() -> str:
    lines = [
        "M48",
        "; DRILL file {SlapRF 5.8 GHz FSS Panel} PTH",
        "; FORMAT={-:-/ absolute / metric / decimal}",
        "; #@! TF.FileFunction,Plated,1,2,PTH",
        "FMAT,2",
        "METRIC",
        f"T1C{CAM_PTH_DRILL:.3f}",
        "%",
        "G90",
        "G05",
        "T1",
    ]
    for hx, hy in CAM_PTH_HOLES:
        lines.append(f"X{hx:.3f}Y{hy:.3f}")
    lines.append("M30")
    return "\n".join(lines) + "\n"


# ============================================================================
# 2. Native KiCad 7/8/9 `.kicad_pcb` Generator (`Y` positive downward in KiCad)
# ============================================================================

def build_kicad_pcb() -> str:
    # Center the 62x62 mm board at `(100.0, 100.0)` on the KiCad sheet; note KiCad Y increases downward (`ky = 100 - y`).
    ox, oy = 100.0, 100.0

    def K(x: float, y: float) -> tuple[float, float]:
        return (round(ox + x, 4), round(oy - y, 4))

    out = [
        '(kicad_pcb (version 20221018) (generator "slaprf_generate_pcb")',
        '  (general (thickness 1.6))',
        '  (paper "A4")',
        '  (layers',
        '    (0 "F.Cu" signal)',
        '    (31 "B.Cu" signal)',
        '    (36 "B.SilkS" user "B.Silkscreen")',
        '    (37 "F.SilkS" user "F.Silkscreen")',
        '    (38 "B.Mask" user)',
        '    (39 "F.Mask" user)',
        '    (44 "Edge.Cuts" user)',
        '  )',
        '  (setup (pad_to_mask_clearance 0))',
        '  (net 0 "")',
    ]

    # Board outline on `Edge.Cuts`
    bpts = board_outline_points()
    for i in range(len(bpts) - 1):
        p0, p1 = K(*bpts[i]), K(*bpts[i + 1])
        out.append(f'  (gr_line (start {p0[0]} {p0[1]}) (end {p1[0]} {p1[1]}) (stroke (width 0.15) (type default)) (layer "Edge.Cuts"))')

    # Silkscreen labels
    out.append(f'  (gr_text "SLAPRF 5.8GHz FSS v1.0 (62x62mm)" (at {ox} {round(oy - 30.1, 3)}) (layer "F.SilkS") (effects (font (size 1.0 1.0) (thickness 0.18))))')
    out.append(f'  (gr_text "USB-C / TOP" (at {ox} {round(oy + 21.6, 3)}) (layer "F.SilkS") (effects (font (size 0.9 0.9) (thickness 0.16))))')

    # 2 PTH tooling/tie holes flanking the USB-C notch + 2 top-corner fiducials
    for hx, hy in CAM_PTH_HOLES:
        kx, ky = K(hx, hy)
        out.append(
            f'  (footprint "MountingHole:PTH_1.0mm" (layer "F.Cu") (at {kx} {ky})'
            f' (pad "1" thru_hole circle (at 0 0) (size {CAM_PTH_PAD} {CAM_PTH_PAD}) (drill {CAM_PTH_DRILL}) (layers "*.Cu" "*.Mask")))'
        )
    for fx, fy in CAM_FIDUCIALS:
        kx, ky = K(fx, fy)
        out.append(
            f'  (footprint "Fiducial:Fiducial_1mm" (layer "F.Cu") (at {kx} {ky})'
            f' (pad "1" smd circle (at 0 0) (size {CAM_FID_CU} {CAM_FID_CU}) (layers "F.Cu" "B.Cu" "F.Mask" "B.Mask")))'
        )

    # 34 Convoluted 4-arm FSS resonators on `F.Cu`
    for cx, cy in active_cell_centers():
        pts = cell_centerline_loop(cx, cy)
        for i in range(len(pts) - 1):
            p0, p1 = K(*pts[i]), K(*pts[i + 1])
            out.append(f'  (segment (start {p0[0]} {p0[1]}) (end {p1[0]} {p1[1]}) (width {TRACE_W}) (layer "F.Cu") (net 0))')

    out.append(")")
    return "\n".join(out) + "\n"


# ============================================================================
# 3. High-Res 2x Visual Inspection Render (`slaprf-fss-5g8-panel-preview.png`)
# ============================================================================

def render_pcb_preview(out_png: str) -> None:
    W, H = 1680, 960
    im = Image.new("RGB", (W, H), (15, 23, 42))
    dr = ImageDraw.Draw(im)

    # Left panel: 1:1 High-DPI PCB Front View (`Matte Black Solder Mask + Gold/Copper Resonators`)
    scale = 11.8  # px per mm (`62 mm -> 732 px`)
    pcx, pcy = 455, 495

    def S(x: float, y: float) -> tuple[float, float]:
        return (pcx + x * scale, pcy - y * scale)

    # Draw shadow + Matte Black PCB substrate
    bpts_px = [S(x, y) for x, y in board_outline_points()]
    dr.polygon([(x + 10, y + 14) for x, y in bpts_px], fill=(6, 10, 19))
    dr.polygon(bpts_px, fill=(26, 31, 38), outline=(148, 163, 184), width=3)

    # Draw all 34 convoluted copper resonators (`bright copper-gold under matte mask`)
    for cx, cy in active_cell_centers():
        outer_p, inner_p = cell_outer_inner_polys(cx, cy)
        dr.polygon([S(x, y) for x, y in outer_p], fill=(228, 148, 66), outline=(245, 178, 96))
        dr.polygon([S(x, y) for x, y in inner_p], fill=(26, 31, 38), outline=(245, 178, 96))

    # Draw the 2 PTH tooling/tie pads flanking the USB-C notch + 2 top-corner fiducials
    for hx, hy in CAM_PTH_HOLES:
        sx, sy = S(hx, hy)
        r_pad = (CAM_PTH_PAD * 0.5) * scale
        r_hole = (CAM_PTH_DRILL * 0.5) * scale
        dr.ellipse((sx - r_pad, sy - r_pad, sx + r_pad, sy + r_pad), fill=(212, 175, 55), outline=(250, 204, 21), width=1)
        dr.ellipse((sx - r_hole, sy - r_hole, sx + r_hole, sy + r_hole), fill=(15, 23, 42))
    for fx, fy in CAM_FIDUCIALS:
        sx, sy = S(fx, fy)
        r_fid = (CAM_FID_CU * 0.5) * scale
        dr.ellipse((sx - r_fid, sy - r_fid, sx + r_fid, sy + r_fid), fill=(212, 175, 55))

    # Silkscreen USB-C bracket
    dr.line([S(-7.2, -30.3), S(-7.2, -22.1), S(7.2, -22.1), S(7.2, -30.3)], fill=(226, 232, 240), width=2)

    # Right panel: Magnified single 10x10 mm convoluted unit cell + FDTD S21 summary
    dr.rounded_rectangle((900, 95, 1620, 505), radius=18, fill=(24, 35, 56), outline=(71, 85, 105), width=2)
    ucx, ucy, uscale = 1095, 315, 32.0
    # 10x10 mm unit cell dashed boundary
    dr.rectangle((ucx - 5 * uscale, ucy - 5 * uscale, ucx + 5 * uscale, ucy + 5 * uscale), outline=(100, 116, 139), width=2)
    o_u, i_u = cell_outer_inner_polys(0.0, 0.0)
    dr.polygon([(ucx + x * uscale, ucy - y * uscale) for x, y in o_u], fill=(232, 148, 62), outline=(251, 191, 114), width=2)
    dr.polygon([(ucx + x * uscale, ucy - y * uscale) for x, y in i_u], fill=(24, 35, 56), outline=(251, 191, 114), width=2)

    # Specs card on bottom-right
    dr.rounded_rectangle((900, 530, 1620, 880), radius=18, fill=(24, 35, 56), outline=(71, 85, 105), width=2)

    try:
        f_title = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 28)
        f_h2    = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 20)
        f_body  = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 17)
        f_mono  = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", 16)
    except Exception:
        f_title = f_h2 = f_body = f_mono = ImageFont.load_default()

    dr.text((60, 34), "SlapRF 5.8 GHz Band-Stop FSS PCB Panel (62.0 x 62.0 x 1.6 mm FR-4)", fill=(241, 245, 249), font=f_title)
    dr.text((60, 72), "1x $2.00 JLCPCB 5-pack = 5 identical panels (1 Floor + 4 Walls = 170 resonators total)", fill=(148, 163, 184), font=f_body)

    dr.text((926, 112), "Zoomed 10.0 x 10.0 mm Unit Cell (F.Cu)", fill=(241, 245, 249), font=f_h2)
    cell_lines = [
        "Pitch (P):    10.00 mm",
        "Outer (L):     8.00 mm",
        "Trace (w):     0.60 mm",
        "U-Span (s):    2.00 mm",
        "U-Inset (d):   2.20 mm",
        "Min Gap:       0.80 mm",
        "Corner Gap:    0.28 mm",
        "B.Cu Layer:    RF-Clear",
    ]
    for idx_l, txt in enumerate(cell_lines):
        dr.text((1290, 168 + idx_l * 34), txt, fill=(226, 232, 240), font=f_mono)

    dr.text((926, 550), "3D Maxwell FDTD Verified Response (dx = 0.10 mm)", fill=(241, 245, 249), font=f_h2)
    s21_lines = [
        ("2.40 GHz (BLE / ESP-NOW):", " -1.50 dB  (Passes ~71%)", (56, 189, 248)),
        ("5.60 GHz (Below R1):     ", "-22.30 dB  (99.4% blocked)", (248, 113, 113)),
        ("5.70 GHz (Raceband R2-3):", "-29.98 dB  (99.9% blocked)", (248, 113, 113)),
        ("5.80 GHz (Raceband R5):  ", "-28.99 dB  (99.9% blocked)", (248, 113, 113)),
        ("5.90 GHz (Raceband R7-8):", "-21.26 dB  (99.3% blocked)", (248, 113, 113)),
        ("JLCPCB Stackup:          ", "2-Layer 1.6mm FR-4, 1oz Cu", (167, 243, 208)),
    ]
    for idx_l, (k_txt, v_txt, col) in enumerate(s21_lines):
        y_row = 598 + idx_l * 43
        dr.text((926, y_row), k_txt, fill=(203, 213, 225), font=f_mono)
        dr.text((1225, y_row), v_txt, fill=col, font=f_mono)

    im.save(out_png, optimize=True)


def main() -> None:
    os.makedirs(DIR, exist_ok=True)
    gerber_dir = os.path.join(DIR, "gerbers")
    os.makedirs(gerber_dir, exist_ok=True)

    files = {
        "slaprf-fss-5g8-panel-F_Cu.gtl": build_gerber_f_cu(),
        "slaprf-fss-5g8-panel-B_Cu.gbl": build_gerber_b_cu(),
        "slaprf-fss-5g8-panel-F_Mask.gts": build_gerber_mask("Top Solder Mask"),
        "slaprf-fss-5g8-panel-B_Mask.gbs": build_gerber_mask("Bottom Solder Mask"),
        "slaprf-fss-5g8-panel-F_Silkscreen.gto": build_gerber_silkscreen(True),
        "slaprf-fss-5g8-panel-B_Silkscreen.gbo": build_gerber_silkscreen(False),
        "slaprf-fss-5g8-panel-Edge_Cuts.gm1": build_gerber_edge_cuts(),
        "slaprf-fss-5g8-panel-PTH.drl": build_excellon_drill(),
    }

    zip_path = os.path.join(DIR, "jlcpcb-slaprf-fss-5g8-panel.zip")
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for fname, content in files.items():
            fpath = os.path.join(gerber_dir, fname)
            with open(fpath, "w", encoding="utf-8", newline="\n") as f:
                f.write(content)
            zf.writestr(fname, content)

    kicad_path = os.path.join(DIR, "slaprf-fss-5g8-panel.kicad_pcb")
    with open(kicad_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(build_kicad_pcb())

    preview_path = os.path.join(DIR, "slaprf-fss-5g8-panel-preview.png")
    render_pcb_preview(preview_path)

    print(f"Generated {len(active_cell_centers())} resonators on {BOARD_W:.1f} x {BOARD_H:.1f} mm panel")
    print(f"  KiCad PCB : {kicad_path}")
    print(f"  JLCPCB ZIP: {zip_path} ({os.path.getsize(zip_path)} bytes)")
    print(f"  2D Preview: {preview_path}")


if __name__ == "__main__":
    main()
