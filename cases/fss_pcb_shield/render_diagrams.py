#!/usr/bin/env python3
"""Deterministic Light/Dark Retina diagram generator for the 5.8 GHz FSS 5-PCB Shield Box.

Renders matched Light & Dark documentation illustrations directly from
`cases/fss_pcb_shield/fss_pcb_frame.scad` using:
  - Pure CGAL solid boolean rendering (`--render`, zero OpenCSG z-fighting),
  - Dual-background Porter-Duff matte extraction + RGB material Z-buffer mask
    (slate 3D-printed corner frame, green FR-4 solder mask, and metallic gold/copper FSS loops),
  - Fixed orthographic isometric projection (`--projection=o`) with calibrated 3D->2D matrix,
  - Multi-layer 3D depth occlusion (`Back Walls` -> `Overhead 5.8 GHz Cone` -> `Front Walls`).

Usage:
    python3 ./cases/fss_pcb_shield/render_diagrams.py
"""
import base64
from concurrent.futures import ProcessPoolExecutor
import io
import math
import os
import shutil
import subprocess
import tempfile
from PIL import Image

DIR = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(DIR, "..", ".."))
SCAD = os.path.join(DIR, "fss_pcb_frame.scad")
OUT_DIR = os.path.join(REPO, "docs-site", "static", "images")

# Fixed orthographic isometric camera for the 3D directional-filtering diagram
ISO_W, ISO_H = 1480, 1160  # 2x supersampled (`740 x 580` CSS px)
CAM_TX, CAM_TY, CAM_TZ = 0.0, 0.0, 34.0
CAM_RX, CAM_RY, CAM_RZ = 60.0, 0.0, 36.0
CAM_DIST = 278.0


def _openscad_prefix() -> list[str]:
    if not os.environ.get("DISPLAY") and shutil.which("xvfb-run"):
        return ["xvfb-run", "-a", "openscad"]
    return ["openscad"]


def _cgal_render_scene(args: tuple) -> tuple[Image.Image, Image.Image, Image.Image | None]:
    """Render `plastic_scad + pcb_scad` with CGAL `--render` against light & dark backgrounds,
    plus an optional Z-buffered material pass (`blue` = plastic, `green` = FR-4, `red` = copper)."""
    plastic_scad, pcb_scad, copper_scad, width, height, cam_str, ortho = args
    proj_flag = "--projection=" + ("o" if ortho else "p")
    inc = f"include <{SCAD}>\n"
    combined_body = f"{inc}\n{plastic_scad}\n{pcb_scad}\n"

    with tempfile.TemporaryDirectory() as d:
        sp = os.path.join(d, "body.scad")
        pw = os.path.join(d, "white.png")
        pk = os.path.join(d, "dark.png")
        with open(sp, "w", encoding="utf-8") as f:
            f.write(combined_body)

        base_cmd = _openscad_prefix() + [
            "--render",
            f"--imgsize={width},{height}",
            proj_flag,
            f"--camera={cam_str}",
            "-D",
            'part="none"',
        ]
        subprocess.run(
            base_cmd + ["--colorscheme=Tomorrow", "-o", pw, sp],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        subprocess.run(
            base_cmd + ["--colorscheme=Tomorrow Night", "-o", pk, sp],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        im_w = Image.open(pw).convert("RGB")
        im_k = Image.open(pk).convert("RGB")

        im_mat = None
        if pcb_scad.strip() or copper_scad.strip():
            pl_stl = os.path.join(d, "plastic.stl")
            has_pl = bool(plastic_scad.strip())
            if has_pl:
                pl_scad_p = os.path.join(d, "pl.scad")
                with open(pl_scad_p, "w", encoding="utf-8") as f:
                    f.write(f"{inc}\n{plastic_scad}\n")
                subprocess.run(
                    ["openscad", "-o", pl_stl, "-D", 'part="none"', pl_scad_p],
                    check=True,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )

            has_pcb = bool(pcb_scad.strip())
            pcb_stl = os.path.join(d, "pcb.stl")
            if has_pcb:
                pcb_scad_p = os.path.join(d, "pcb_only.scad")
                with open(pcb_scad_p, "w", encoding="utf-8") as f:
                    f.write(f"{inc}\n{pcb_scad}\n")
                subprocess.run(
                    ["openscad", "-o", pcb_stl, "-D", 'part="none"', pcb_scad_p],
                    check=True,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )

            z_lines = [inc]
            if has_pl:
                z_lines.append(f'color([0.05, 0.25, 1.0]) import("{pl_stl}");')
            if has_pcb:
                z_lines.append(f'color([0.05, 0.90, 0.20]) import("{pcb_stl}");')
            if copper_scad.strip():
                z_lines.append(f"color([1.0, 0.15, 0.05]) {{\n{copper_scad}\n}}")

            zm_scad = os.path.join(d, "zmat.scad")
            zm_png = os.path.join(d, "zmat.png")
            with open(zm_scad, "w", encoding="utf-8") as f:
                f.write("\n".join(z_lines))

            subprocess.run(
                _openscad_prefix()
                + [
                    f"--imgsize={width},{height}",
                    proj_flag,
                    f"--camera={cam_str}",
                    "--colorscheme=Tomorrow Night",
                    "-D",
                    'part="none"',
                    "-o",
                    zm_png,
                    zm_scad,
                ],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            im_mat = Image.open(zm_png).convert("RGB")

        return im_w, im_k, im_mat


def _extract_alpha_only(im_w: Image.Image, im_k: Image.Image) -> Image.Image:
    w, h = im_w.size
    pw = im_w.load()
    pk = im_k.load()
    bw = pw[2, 2]
    bk = pk[2, 2]
    bg_span = max(1, (bw[0] - bk[0]) + (bw[1] - bk[1]) + (bw[2] - bk[2]))
    out = Image.new("L", (w, h), 0)
    po = out.load()
    for y in range(h):
        for x in range(w):
            rw, gw, b_w = pw[x, y]
            rk, gk, b_k = pk[x, y]
            diff = (rw - rk) + (gw - gk) + (b_w - b_k)
            a = 1.0 - (diff / bg_span)
            if a > 0.02:
                po[x, y] = min(255, max(0, int(round(a * 255.0))))
    return out


def _shade_materials(
    im_w: Image.Image, im_k: Image.Image, im_mat: Image.Image | None
) -> Image.Image:
    """Convert CGAL directional lighting + material Z-buffer into slate frame + green FR-4 + gold/copper FSS RGBA."""
    w, h = im_w.size
    pw = im_w.load()
    pk = im_k.load()
    pm = im_mat.load() if im_mat is not None else None
    bw = pw[2, 2]
    bk = pk[2, 2]
    bg_span = max(1, (bw[0] - bk[0]) + (bw[1] - bk[1]) + (bw[2] - bk[2]))

    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    po = out.load()
    for y in range(h):
        for x in range(w):
            rw, gw, b_w = pw[x, y]
            rk, gk, b_k = pk[x, y]
            diff = (rw - rk) + (gw - gk) + (b_w - b_k)
            a = 1.0 - (diff / bg_span)
            if a <= 0.02:
                continue
            a = min(1.0, a)
            cr = (rk - (1.0 - a) * bk[0]) / a
            cg = (gk - (1.0 - a) * bk[1]) / a
            cb = (b_k - (1.0 - a) * bk[2]) / a
            lum = max(0.0, min(1.0, (0.28 * cr + 0.58 * cg + 0.14 * cb) / 225.0))

            # Default: Slate 3D-printed corner frame (`#27303f` shadow -> `#7c8ba6` lit)
            sr = 39.0 + lum * 85.0
            sg = 48.0 + lum * 91.0
            sb = 63.0 + lum * 103.0

            if pm is not None:
                mr, mg, mb = pm[x, y]
                tot = max(1.0, float(mr + mg + mb))
                # Detect FR-4 PCB green vs Copper red vs Plastic blue smoothly
                if mg > mb + 14 or mr > mb + 14:
                    # Base green FR-4 solder mask (`#0d3b25` shadow -> `#1f7f4c` lit)
                    fr_r = 13.0 + lum * 22.0
                    fr_g = 55.0 + lum * 82.0
                    fr_b = 35.0 + lum * 46.0
                    # Copper/HASL-gold FSS traces (`#9c5616` shadow -> `#f4a83a` lit)
                    cu_r = 156.0 + lum * 92.0
                    cu_g = 88.0 + lum * 84.0
                    cu_b = 24.0 + lum * 42.0

                    cu_w = min(1.0, max(0.0, (mr - mg * 0.35 - 12.0) / max(24.0, (mr + mg) * 0.62)))
                    pcb_w_cov = min(1.0, max(0.0, (max(mr, mg) - mb * 0.75) / max(20.0, tot * 0.42)))
                    panel_r = fr_r * (1.0 - cu_w) + cu_r * cu_w
                    panel_g = fr_g * (1.0 - cu_w) + cu_g * cu_w
                    panel_b = fr_b * (1.0 - cu_w) + cu_b * cu_w

                    sr = sr * (1.0 - pcb_w_cov) + panel_r * pcb_w_cov
                    sg = sg * (1.0 - pcb_w_cov) + panel_g * pcb_w_cov
                    sb = sb * (1.0 - pcb_w_cov) + panel_b * pcb_w_cov

            po[x, y] = (int(round(sr)), int(round(sg)), int(round(sb)), int(round(a * 255.0)))
    return out


def _calibrate_ortho_matrix() -> tuple:
    """Measure the exact 2x3 affine matrix `(u, v) = M * (x, y, z) + c` of OpenSCAD's fixed ortho camera."""
    cal_scad = """
    color([1,0,0]) translate([0,0,0]) sphere(r=1.4, $fn=16);
    color([0,1,0]) translate([30,0,0]) sphere(r=1.4, $fn=16);
    color([0,0,1]) translate([0,30,0]) sphere(r=1.4, $fn=16);
    color([1,1,0]) translate([0,0,30]) sphere(r=1.4, $fn=16);
    """
    cam_str = f"{CAM_TX},{CAM_TY},{CAM_TZ},{CAM_RX},{CAM_RY},{CAM_RZ},{CAM_DIST}"
    with tempfile.TemporaryDirectory() as d:
        sp = os.path.join(d, "cal.scad")
        pp = os.path.join(d, "cal.png")
        with open(sp, "w", encoding="utf-8") as f:
            f.write(cal_scad)
        subprocess.run(
            _openscad_prefix()
            + [
                "-o",
                pp,
                f"--imgsize={ISO_W},{ISO_H}",
                "--colorscheme=Tomorrow Night",
                "--projection=o",
                f"--camera={cam_str}",
                sp,
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        im = Image.open(pp).convert("RGB")
        px = im.load()
        buckets = {"o": [], "x": [], "y": [], "z": []}
        for y in range(ISO_H):
            for x in range(ISO_W):
                r, g, b = px[x, y]
                if r > 180 and g < 80 and b < 80:
                    buckets["o"].append((x, y))
                elif g > 180 and r < 80 and b < 80:
                    buckets["x"].append((x, y))
                elif b > 180 and r < 80 and g < 80:
                    buckets["y"].append((x, y))
                elif r > 180 and g > 180 and b < 80:
                    buckets["z"].append((x, y))
        c = {k: (sum(p[0] for p in v) / len(v), sum(p[1] for p in v) / len(v)) for k, v in buckets.items()}
        ox, oy = c["o"]
        vx = ((c["x"][0] - ox) / 30.0, (c["x"][1] - oy) / 30.0)
        vy = ((c["y"][0] - ox) / 30.0, (c["y"][1] - oy) / 30.0)
        vz = ((c["z"][0] - ox) / 30.0, (c["z"][1] - oy) / 30.0)
        return (ox, oy), vx, vy, vz


def _to_cropped_b64(im: Image.Image) -> str:
    bbox = im.getbbox()
    if bbox:
        im = im.crop(bbox)
    im = im.resize((max(1, im.width // 2), max(1, im.height // 2)), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def _to_fixed_b64(im: Image.Image) -> str:
    im_1x = im.resize((ISO_W // 2, ISO_H // 2), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    im_1x.save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def render_all_scad_assets() -> tuple:
    """Render all 6 CGAL scenes in parallel across CPU cores."""
    cam_iso = f"{CAM_TX},{CAM_TY},{CAM_TZ},{CAM_RX},{CAM_RY},{CAM_RZ},{CAM_DIST}"

    full_pl = """
flat_hook_base_assembled();
all_4_bottom_boots_assembled();
all_4_top_caps_assembled();
reference_zero_timer(false);
"""
    full_pcb = """
ref_floor_pcb();
for (a = [0, 90, 180, 270]) ref_wall_pcb_at(a);
"""
    full_cu = """
ref_floor_copper();
for (a = [0, 90, 180, 270]) ref_wall_copper_at(a);
"""

    # Back half (`Floor + Base + Timer + North Wall 180 + West Wall 270 + NW corner caps 90`)
    back_pl = """
flat_hook_base_assembled();
rotate([0, 0, 90]) bottom_corner_boot_ne();
rotate([0, 0, 90]) top_corner_cap_ne_assembled();
reference_zero_timer(false);
"""
    back_pcb = """
ref_floor_pcb();
ref_wall_pcb_at(180);
ref_wall_pcb_at(270);
"""
    back_cu = """
ref_floor_copper();
ref_wall_copper_at(180);
ref_wall_copper_at(270);
"""

    # Front occluder (`South Wall 0 + East Wall 90 + NE/SW/SE corner caps 0, 180, 270`)
    front_pl = """
for (a = [0, 180, 270]) {
    rotate([0, 0, a]) bottom_corner_boot_ne();
    rotate([0, 0, a]) top_corner_cap_ne_assembled();
}
"""
    front_pcb = """
ref_wall_pcb_at(0);
ref_wall_pcb_at(90);
"""

    # Step 1: 9-part supportless print plate (`1x Flat Base + 4x B Caps + 4x T Caps`)
    step1_pl = """
translate([-32.0, 0, 0]) flat_hook_base_print();
for (i = [0 : 3]) {
    translate([16.0, -30.0 + i * 20.0, 0]) bottom_corner_boot_print();
    translate([38.0, -30.0 + i * 20.0, 0]) top_corner_cap_print();
}
"""

    # Step 2: Floor PCB #1 + Flat Base + 4 `B` Bottom Corner Caps + Timer mounted inside
    step2_pl = """
flat_hook_base_assembled();
all_4_bottom_boots_assembled();
reference_zero_timer(false);
"""
    step2_pcb = "ref_floor_pcb();"
    step2_cu = "ref_floor_copper();"

    jobs = [
        (full_pl, full_pcb, full_cu, ISO_W, ISO_H, cam_iso, True),
        (back_pl, back_pcb, back_cu, ISO_W, ISO_H, cam_iso, True),
        (front_pl, front_pcb, "", ISO_W, ISO_H, cam_iso, True),
        (step1_pl, "", "", 1600, 1280, "-4,0,0,46,0,28,275", False),
        (step2_pl, step2_pcb, step2_cu, 1600, 1280, "0,0,6,50,0,34,210", False),
        (full_pl, full_pcb, full_cu, 1600, 1280, "0,0,33,56,0,36,245", False),
    ]

    with ProcessPoolExecutor(max_workers=6) as ex:
        results = list(ex.map(_cgal_render_scene, jobs))

    full_im = _shade_materials(*results[0])
    back_im = _shade_materials(*results[1])
    front_alpha = _extract_alpha_only(results[2][0], results[2][1])

    front_im = Image.new("RGBA", (ISO_W, ISO_H), (0, 0, 0, 0))
    pf = full_im.load()
    pa = front_alpha.load()
    po = front_im.load()
    for y in range(ISO_H):
        for x in range(ISO_W):
            ma = pa[x, y]
            if ma > 0:
                r, g, b, fa = pf[x, y]
                po[x, y] = (r, g, b, min(fa, ma))

    plate_im = _shade_materials(*results[3])
    base_step_im = _shade_materials(*results[4])
    closed_im = _shade_materials(*results[5])

    proj = _calibrate_ortho_matrix()
    return (
        _to_fixed_b64(back_im),
        _to_fixed_b64(front_im),
        proj,
        _to_cropped_b64(plate_im),
        _to_cropped_b64(base_step_im),
        _to_cropped_b64(closed_im),
    )


def build_principle_html(dark: bool, back_b64: str, front_b64: str, proj: tuple) -> str:
    (ox2, oy2), vx2, vy2, vz2 = proj

    def P(x: float, y: float, z: float) -> tuple[float, float]:
        u = 0.5 * (ox2 + vx2[0] * x + vy2[0] * y + vz2[0] * z)
        v = 0.5 * (oy2 + vx2[1] * x + vy2[1] * y + vz2[1] * z)
        return (round(u, 2), round(v, 2))

    # 1. Green 5.8 GHz Top Opening Cone & Arrow (`open top rim at z = 68.87 mm`, inner walls `+-31.16 mm`):
    g_apex = P(0.0, 0.0, 22.0)
    w_L = P(-22.0, -22.0, 68.87)
    w_R = P(22.0, 22.0, 68.87)
    w_C = P(0.0, 0.0, 68.87)
    y_top = 62.0
    t_L = (y_top - g_apex[1]) / (w_L[1] - g_apex[1])
    t_R = (y_top - g_apex[1]) / (w_R[1] - g_apex[1])
    g_top_l = (round(g_apex[0] + t_L * (w_L[0] - g_apex[0]), 2), y_top)
    g_top_r = (round(g_apex[0] + t_R * (w_R[0] - g_apex[0]), 2), y_top)
    g_arr_top = (w_C[0], y_top + 10.0)
    g_arr_bot = P(0.0, 0.0, 56.0)

    # 2. Cyan 2.4 GHz Isometric Pass-Through Ray along 3D `+X` axis (`y = 6.0, z = 38.0 mm`):
    z_ble = 38.0
    y_ble = 6.0
    x_wall = 32.75
    b_in_start = P(-72.0, y_ble, z_ble)
    b_in_entry = P(-x_wall, y_ble, z_ble)
    b_mid_end = P(x_wall, y_ble, z_ble)
    b_out_end = P(68.0, y_ble, z_ble)

    # 3. Red 5.8 GHz Side-Blocked Wave hitting vertical South FSS PCB wall (`y = -32.75, z = 40.0 mm`) & bouncing off:
    def iso_wave_svg(
        p0: tuple[float, float],
        p1: tuple[float, float],
        cycles: float,
        amp_px: float,
        tip_gap_px: float = 4.0,
        neck_px: float = 11.0,
    ) -> str:
        dx, dy = p1[0] - p0[0], p1[1] - p0[1]
        dist = math.hypot(dx, dy)
        tx, ty = dx / dist, dy / dist
        nx, ny = -ty, tx
        end_s = dist - tip_gap_px
        wave_len = max(10.0, end_s - neck_px)
        pts = []
        steps = int(max(90, cycles * 36))
        for i in range(steps + 1):
            s = (i / steps) * wave_len
            u = i / steps
            taper = 1.0
            if u < 0.12:
                taper = math.sin(0.5 * math.pi * (u / 0.12))
            elif u > 0.88:
                taper = math.sin(0.5 * math.pi * ((1.0 - u) / 0.12))
            off = amp_px * taper * math.sin(2.0 * math.pi * cycles * u)
            pts.append((round(p0[0] + s * tx + off * nx, 2), round(p0[1] + s * ty + off * ny, 2)))
        pts.append((round(p0[0] + end_s * tx, 2), round(p0[1] + end_s * ty, 2)))
        return "M " + " L ".join(f"{pt[0]},{pt[1]}" for pt in pts)

    x_hit, y_hit, z_hit = -2.0, -32.75, 40.0
    r_hit = P(x_hit, y_hit, z_hit)
    r_in_axis0 = P(x_hit - 22.0, y_hit - 60.0, z_hit)
    r_in_svg = iso_wave_svg(r_in_axis0, r_hit, cycles=4.5, amp_px=7.0, tip_gap_px=5.5, neck_px=12.0)

    r_refl_start = P(x_hit + 1.2, y_hit - 2.6, z_hit + 0.5)
    r_refl_end = P(x_hit + 18.0, y_hit - 48.0, z_hit + 8.0)
    r_refl_svg = iso_wave_svg(r_refl_start, r_refl_end, cycles=3.0, amp_px=5.5, tip_gap_px=2.0, neck_px=11.0)

    bg = (
        "radial-gradient(circle at 30% 25%, #162238 0%, #0f172a 68%, #090e1a 100%)"
        if dark
        else "radial-gradient(circle at 30% 25%, #ffffff 0%, #f4f7fb 70%, #eaeff7 100%)"
    )
    card_bg = "rgba(19, 29, 49, 0.92)" if dark else "rgba(255, 255, 255, 0.96)"
    card_border = "rgba(148, 163, 184, 0.22)" if dark else "rgba(71, 85, 105, 0.18)"
    fg = "#f1f5f9" if dark else "#0f172a"
    sub = "#94a3b8" if dark else "#475569"
    grid_stroke = "#26354d" if dark else "#cbd5e1"
    axis_fg = "#cbd5e1" if dark else "#334155"

    # Exact SVG polygon for one convoluted 4-arm FSS PCB cell (`scale = 17 px/mm`, center `(132, 106)`)
    def cell_svg_pts(pts_mm: list[tuple[float, float]]) -> str:
        cx_px, cy_px, sc = 128.0, 112.0, 16.5
        return " ".join(f"{cx_px + x * sc:.1f},{cy_px - y * sc:.1f}" for x, y in pts_mm)

    outer_mm = [
        (0.40, 1.80), (0.40, 4.00), (4.00, 4.00), (4.00, 0.40), (1.80, 0.40),
        (1.80, -0.40), (4.00, -0.40), (4.00, -4.00), (0.40, -4.00), (0.40, -1.80),
        (-0.40, -1.80), (-0.40, -4.00), (-4.00, -4.00), (-4.00, -0.40), (-1.80, -0.40),
        (-1.80, 0.40), (-4.00, 0.40), (-4.00, 4.00), (-0.40, 4.00), (-0.40, 1.80),
    ]
    inner_mm = [
        (1.00, 1.20), (1.00, 3.40), (3.40, 3.40), (3.40, 1.00), (1.20, 1.00),
        (1.20, -1.00), (3.40, -1.00), (3.40, -3.40), (1.00, -3.40), (1.00, -1.20),
        (-1.00, -1.20), (-1.00, -3.40), (-3.40, -3.40), (-3.40, -1.00), (-1.20, -1.00),
        (-1.20, 1.00), (-3.40, 1.00), (-3.40, 3.40), (-1.00, 3.40), (-1.00, 1.20),
    ]
    cell_path = (
        "M "
        + " L ".join(cell_svg_pts([p]) for p in outer_mm)
        + " Z M "
        + " L ".join(cell_svg_pts([p]) for p in reversed(inner_mm))
        + " Z"
    )

    return f"""<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
* {{ box-sizing: border-box; margin: 0; padding: 0; }}
body {{
  width: 1520px; height: 800px; overflow: hidden;
  background: {bg}; color: {fg};
  font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  display: flex; flex-direction: column; padding: 28px 36px; gap: 20px;
}}
.header {{ display: flex; justify-content: space-between; align-items: baseline; }}
.title {{ font-size: 27px; font-weight: 800; letter-spacing: -0.02em; }}
.subtitle {{ font-size: 15px; color: {sub}; font-weight: 500; }}
.cols {{ display: grid; grid-template-columns: 1.08fr 0.92fr; gap: 24px; flex: 1; min-height: 0; }}
.card {{
  background: {card_bg}; border: 1.5px solid {card_border}; border-radius: 18px;
  padding: 20px 24px; display: flex; flex-direction: column; position: relative;
  box-shadow: 0 12px 32px rgba(0,0,0,{0.28 if dark else 0.06});
}}
.card-title {{ font-size: 17px; font-weight: 700; margin-bottom: 4px; }}
.card-sub {{ font-size: 13.5px; color: {sub}; margin-bottom: 8px; }}
.right-stack {{ display: grid; grid-template-rows: 0.95fr 1.05fr; gap: 18px; }}
.pill {{
  position: absolute; padding: 9px 15px; border-radius: 11px; font-size: 14px;
  background: {card_bg}; border: 1.8px solid {card_border}; font-weight: 700;
  box-shadow: 0 6px 18px rgba(0,0,0,{0.25 if dark else 0.07});
}}
.pill.green {{ border-color: #22c55e; color: {"#4ade80" if dark else "#15803d"}; }}
.pill.red {{ border-color: #ef4444; color: {"#f87171" if dark else "#dc2626"}; }}
.pill.cyan {{ border-color: #06b6d4; color: {"#22d3ee" if dark else "#0e7490"}; }}
</style></head><body>
  <div class="header">
    <div class="title">How the 5.8 GHz FSS 5-PCB Shield Box Works</div>
    <div class="subtitle">Five 62 x 62 mm FSS PCBs block side and rear 5.8 GHz crosstalk while letting 2.4 GHz pass through</div>
  </div>
  <div class="cols">
    <div class="card">
      <div class="card-title">Signal Paths Around the 5-PCB Shield Box</div>
      <div class="card-sub">Overhead 5.8 GHz enters the open top while side 5.8 GHz signals reflect off the PCB walls</div>
      <div style="position:relative; width:740px; height:580px; margin:auto;">
        <svg viewBox="0 0 740 580" style="position:absolute; inset:0; width:740px; height:580px; pointer-events:none;">
          <line x1="{b_in_start[0]}" y1="{b_in_start[1]}" x2="{b_in_entry[0]}" y2="{b_in_entry[1]}"
                stroke="#06b6d4" stroke-width="4.2" stroke-dasharray="9 6" stroke-linecap="round"/>
        </svg>

        <img src="{back_b64}" style="position:absolute; inset:0; width:740px; height:580px; filter:drop-shadow(0 16px 26px rgba(0,0,0,0.32));" />

        <svg viewBox="0 0 740 580" style="position:absolute; inset:0; width:740px; height:580px; pointer-events:none;">
          <defs>
            <marker id="ag" markerWidth="8.5" markerHeight="8.5" refX="6.5" refY="4.25" orient="auto">
              <path d="M0,0 L8.5,4.25 L0,8.5 z" fill="#22c55e"/>
            </marker>
          </defs>
          <polygon points="{g_top_l[0]},{g_top_l[1]} {g_top_r[0]},{g_top_r[1]} {g_apex[0]},{g_apex[1]}"
                   fill="rgba(34,197,94,0.16)" stroke="#22c55e" stroke-width="2.1" stroke-dasharray="6 5"/>
          <line x1="{g_arr_top[0]}" y1="{g_arr_top[1]}" x2="{g_arr_bot[0]}" y2="{g_arr_bot[1]}"
                stroke="#22c55e" stroke-width="4.4" stroke-linecap="round" marker-end="url(#ag)"/>
        </svg>

        <img src="{front_b64}" style="position:absolute; inset:0; width:740px; height:580px; pointer-events:none;" />

        <svg viewBox="0 0 740 580" style="position:absolute; inset:0; width:740px; height:580px; pointer-events:none;">
          <defs>
            <marker id="ac" markerWidth="8.5" markerHeight="8.5" refX="6.5" refY="4.25" orient="auto">
              <path d="M0,0 L8.5,4.25 L0,8.5 z" fill="#06b6d4"/>
            </marker>
            <marker id="ar" markerWidth="8.5" markerHeight="8.5" refX="6.5" refY="4.25" orient="auto">
              <path d="M0,0 L8.5,4.25 L0,8.5 z" fill="#ef4444"/>
            </marker>
          </defs>

          <ellipse cx="{b_mid_end[0]}" cy="{b_mid_end[1]}" rx="4.2" ry="6.0"
                   fill="rgba(6,182,212,0.28)" stroke="#06b6d4" stroke-width="1.8"/>
          <line x1="{b_mid_end[0]}" y1="{b_mid_end[1]}" x2="{b_out_end[0]}" y2="{b_out_end[1]}"
                stroke="#06b6d4" stroke-width="4.2" stroke-dasharray="9 6" stroke-linecap="round" marker-end="url(#ac)"/>

          <line x1="{r_in_axis0[0]}" y1="{r_in_axis0[1]}" x2="{r_hit[0]}" y2="{r_hit[1]}"
                stroke="rgba(239,68,68,0.28)" stroke-width="1.6" stroke-dasharray="4 4"/>
          <line x1="{r_hit[0]}" y1="{r_hit[1]}" x2="{r_refl_end[0]}" y2="{r_refl_end[1]}"
                stroke="rgba(239,68,68,0.28)" stroke-width="1.6" stroke-dasharray="4 4"/>
          <ellipse cx="{r_hit[0]}" cy="{r_hit[1]}" rx="6.0" ry="4.6"
                   transform="rotate(21 {r_hit[0]} {r_hit[1]})"
                   fill="rgba(239,68,68,0.30)" stroke="#ef4444" stroke-width="2.0"/>
          <path d="{r_in_svg}"
                fill="none" stroke="#ef4444" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round" marker-end="url(#ar)"/>
          <path d="{r_refl_svg}"
                fill="none" stroke="#ef4444" stroke-width="3.2" stroke-opacity="0.94" stroke-linecap="round" stroke-linejoin="round" marker-end="url(#ar)"/>
        </svg>

        <div class="pill green" style="top:10px; left:50%; transform:translateX(-50%);">
          5.8 GHz enters from the top
        </div>
        <div class="pill red" style="bottom:20px; left:14px;">
          5.8 GHz blocked from the side
        </div>
        <div class="pill cyan" style="bottom:20px; right:14px;">
          2.4 GHz passes through
        </div>
      </div>
    </div>

    <div class="right-stack">
      <div class="card" style="padding:18px 24px;">
        <div class="card-title">FSS Unit Cell on Each 62 x 62 mm FR-4 Panel</div>
        <div class="card-sub">34 etched copper resonators per panel (170 resonators across all 5 faces)</div>
        <div style="flex:1; display:flex; align-items:center; justify-content:space-around; gap:14px;">
          <svg viewBox="0 0 265 215" style="width:248px; height:198px;">
            <rect x="45.5" y="34.5" width="165" height="165" rx="8" fill="#14532d" fill-opacity="0.90" stroke="#22c55e" stroke-width="1.4" stroke-dasharray="5 4"/>
            <g transform="translate(0, 5)">
              <path d="{cell_path}" fill="#eab308" fill-rule="evenodd" stroke="#a16207" stroke-width="1.2"/>
            </g>
            <line x1="62" y1="22" x2="194" y2="22" stroke="{fg}" stroke-width="1.6"/>
            <line x1="62" y1="17" x2="62" y2="27" stroke="{fg}" stroke-width="1.6"/>
            <line x1="194" y1="17" x2="194" y2="27" stroke="{fg}" stroke-width="1.6"/>
            <text x="128" y="12" fill="{fg}" font-size="12.5" font-weight="700" text-anchor="middle">8.0 mm loop (10.0 mm pitch)</text>
          </svg>
          <div style="font-size:14px; line-height:1.85; color:{fg};">
            <div><b>Panel Size:</b> <code>62 x 62 mm</code></div>
            <div><b>Substrate:</b> <code>1.6 mm FR-4</code></div>
            <div><b>Grid:</b> <code>6 x 6 (34 cells)</code></div>
            <div><b>1 PCB 5-Pack:</b> <code>1 complete box</code></div>
          </div>
        </div>
      </div>

      <div class="card" style="padding:18px 24px;">
        <div class="card-title">Frequency Selective Filtering (2 - 7 GHz)</div>
        <div class="card-sub">2.4 GHz links pass through while ~70 - 86% of stray 5.8 GHz power is blocked</div>
        <svg viewBox="0 0 600 210" style="width:100%; height:195px;">
          <g stroke="{grid_stroke}" stroke-width="1">
            <line x1="58" y1="24" x2="575" y2="24"/>
            <line x1="58" y1="62" x2="575" y2="62"/>
            <line x1="58" y1="100" x2="575" y2="100"/>
            <line x1="58" y1="138" x2="575" y2="138"/>
            <line x1="58" y1="175" x2="575" y2="175"/>
          </g>
          <rect x="99" y="18" width="24" height="157" fill="rgba(6,182,212,0.18)"/>
          <text x="111" y="14" fill="#06b6d4" font-size="11.5" font-weight="700" text-anchor="middle">2.4 GHz</text>
          <rect x="434" y="18" width="32" height="157" fill="rgba(239,68,68,0.18)"/>
          <text x="450" y="14" fill="#ef4444" font-size="11.5" font-weight="700" text-anchor="middle">5.8 GHz</text>
          <path d="M58,28 C145,29 265,33 345,48 C398,60 426,95 450,136 C470,96 506,48 575,30"
                fill="none" stroke="#eab308" stroke-width="4" stroke-linecap="round"/>
          <circle cx="110" cy="30" r="5.5" fill="#06b6d4"/>
          <text x="126" y="48" fill="{"#22d3ee" if dark else "#0e7490"}" font-size="13" font-weight="700">Passes Wi-Fi / BLE / OSD</text>
          <circle cx="450" cy="136" r="5.5" fill="#ef4444"/>
          <text x="432" y="145" fill="{"#f87171" if dark else "#dc2626"}" font-size="13" font-weight="700" text-anchor="end">~5 - 8 dB real box attenuation</text>
          <g fill="{axis_fg}" font-size="11.5" text-anchor="end">
            <text x="50" y="28">0 dB</text><text x="50" y="66">-3 dB</text>
            <text x="50" y="104">-6 dB</text><text x="50" y="142">-8 dB</text><text x="50" y="178">-10 dB</text>
          </g>
          <g fill="{axis_fg}" font-size="11.5" text-anchor="middle">
            <text x="58" y="196">2.0</text><text x="161" y="196">3.0</text><text x="265" y="196">4.0</text>
            <text x="368" y="196">5.0</text><text x="451" y="196" font-weight="700">5.8 GHz</text><text x="575" y="196">7.0 GHz</text>
          </g>
        </svg>
      </div>
    </div>
  </div>
</body></html>"""


def build_steps_html(dark: bool, plate_b64: str, base_step_b64: str, closed_b64: str) -> str:
    bg = (
        "radial-gradient(circle at 50% 20%, #162238 0%, #0f172a 70%, #090e1a 100%)"
        if dark
        else "radial-gradient(circle at 50% 20%, #ffffff 0%, #f4f7fb 70%, #eaeff7 100%)"
    )
    card_bg = "rgba(19, 29, 49, 0.92)" if dark else "rgba(255, 255, 255, 0.96)"
    card_border = "rgba(148, 163, 184, 0.22)" if dark else "rgba(71, 85, 105, 0.18)"
    fg = "#f1f5f9" if dark else "#0f172a"
    sub = "#94a3b8" if dark else "#475569"

    return f"""<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
* {{ box-sizing: border-box; margin: 0; padding: 0; }}
body {{
  width: 1520px; height: 620px; overflow: hidden;
  background: {bg}; color: {fg};
  font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  display: flex; flex-direction: column; padding: 28px 34px; gap: 20px;
}}
.header {{ display: flex; justify-content: space-between; align-items: baseline; }}
.title {{ font-size: 26px; font-weight: 800; letter-spacing: -0.02em; }}
.subtitle {{ font-size: 15px; color: {sub}; font-weight: 500; }}
.grid {{ display: grid; grid-template-columns: repeat(3, 1fr); gap: 22px; flex: 1; }}
.step {{
  background: {card_bg}; border: 1.5px solid {card_border}; border-radius: 18px;
  padding: 20px 22px; display: flex; flex-direction: column; justify-content: space-between;
  box-shadow: 0 10px 28px rgba(0,0,0,{0.26 if dark else 0.05});
}}
.step-top {{ display: flex; align-items: center; gap: 10px; }}
.num {{
  width: 30px; height: 30px; border-radius: 9px; background: #2563eb; color: #fff;
  font-weight: 800; font-size: 15px; display: flex; align-items: center; justify-content: center; flex-shrink: 0;
}}
.step-title {{ font-size: 17px; font-weight: 700; }}
.art {{ height: 290px; display: flex; align-items: center; justify-content: center; }}
.desc {{ font-size: 14px; line-height: 1.55; color: {sub}; }}
.desc b {{ color: {fg}; }}
</style></head><body>
  <div class="header">
    <div class="title">3-Step Assembly</div>
    <div class="subtitle">Zero screws, zero glue, and zero print supports using labeled B, T, and USB parts</div>
  </div>
  <div class="grid">
    <div class="step">
      <div class="step-top"><div class="num">1</div><div class="step-title">Print the 9-Part Frame</div></div>
      <div class="art">
        <img src="{plate_b64}" style="max-width:415px; max-height:270px; filter:drop-shadow(0 12px 20px rgba(0,0,0,0.34));" />
      </div>
      <div class="desc">Print <b>slaprf-fss-pcb-frame.3mf</b> in PLA or PETG with no supports: 1 <b>USB</b> Flat Base, 4 <b>B</b> Bottom Caps, and 4 <b>T</b> Top Caps.</div>
    </div>

    <div class="step">
      <div class="step-top"><div class="num">2</div><div class="step-title">Slide B Caps On &amp; Mount Timer</div></div>
      <div class="art">
        <img src="{base_step_b64}" style="max-width:415px; max-height:270px; filter:drop-shadow(0 12px 20px rgba(0,0,0,0.34));" />
      </div>
      <div class="desc">Stack the <b>Flat Base</b> on top of Floor PCB #1 with the <b>USB</b> notches aligned, slide the 4 <b>B</b> caps onto the corners, and keep the timer and antenna low on the floor with Velcro.</div>
    </div>

    <div class="step">
      <div class="step-top"><div class="num">3</div><div class="step-title">Insert 4 Wall PCBs &amp; T Caps</div></div>
      <div class="art">
        <img src="{closed_b64}" style="max-width:340px; max-height:275px; filter:drop-shadow(0 14px 22px rgba(0,0,0,0.36));" />
      </div>
      <div class="desc">Slide all 4 Wall PCBs into the <b>B</b> slots with their notches facing <b>up</b> (pass the USB cable through the bottom base opening), then press the 4 <b>T</b> caps on top.</div>
    </div>
  </div>
</body></html>"""


# Exact 100 Hz indoor flight-test telemetry (`-3.5 s .. +3.5 s` at `50 ms` intervals, XIAO ESP32-C5 @ 0% gain, Enter = -76.7 dBm):
NO_CAGE_MED = [
    -82.87, -82.77, -83.18, -83.48, -82.75, -82.88, -83.22, -83.65, -84.38, -84.77, -85.66, -86.25, -86.11, -85.68, -85.13,
    -85.49, -84.7, -84.05, -83.95, -84.3, -84.75, -85.5, -85.54, -84.88, -83.35, -82.63, -81.71, -80.92, -80.55, -80.67,
    -81.06, -80.77, -80.64, -81.55, -81.52, -80.71, -80.12, -80.71, -81.23, -80.86, -81.14, -80.19, -78.73, -78.2, -77.37,
    -77.43, -77.2, -77.59, -78.95, -77.78, -78.51, -78.37, -78.17, -78.01, -77.54, -76.94, -77.02, -76.94, -77.12, -77.38,
    -76.76, -76.83, -76.53, -75.65, -74.55, -73.81, -73.52, -72.91, -73.18, -73.34, -72.02, -70.29, -69.75, -70.97, -72.23,
    -74.47, -75.54, -76.35, -76.59, -77.61, -77.4, -77.99, -78.43, -78.87, -80.7, -82.22, -81.27, -80.59, -80.49, -80.76,
    -81.22, -80.62, -80.42, -80.69, -80.75, -79.93, -79.99, -80.17, -79.67, -78.02, -77.39, -77.83, -78.91, -78.0, -77.85,
    -78.56, -79.25, -79.08, -79.11, -78.05, -78.1, -79.21, -80.33, -81.68, -82.38, -82.6, -82.47, -82.57, -82.2, -82.3,
    -81.63, -81.25, -80.96, -80.77, -80.71, -80.14, -80.35, -80.72, -80.96, -81.35, -81.79, -81.72, -81.36, -80.82, -80.14,
    -80.63, -80.67, -80.96, -81.44, -82.37, -82.24,
]
NO_CAGE_MAX = [
    -74.78, -77.2, -78.88, -80.2, -80.32, -79.81, -79.3, -79.11, -78.18, -77.29, -76.56, -76.5, -76.59, -76.89, -77.54,
    -79.15, -80.32, -80.38, -79.84, -79.76, -80.1, -79.95, -79.72, -79.87, -80.39, -78.54, -77.34, -77.2, -77.37, -77.24,
    -76.87, -76.87, -77.22, -77.88, -78.2, -78.86, -78.67, -77.95, -78.17, -78.4, -77.86, -77.83, -76.51, -74.92, -74.29,
    -74.4, -75.67, -75.91, -75.82, -76.58, -75.58, -75.18, -75.55, -72.53, -71.79, -71.97, -73.35, -74.09, -74.27, -74.27,
    -74.01, -73.57, -72.83, -72.07, -71.44, -71.15, -70.29, -70.13, -70.56, -70.05, -68.82, -68.07, -67.94, -68.16, -69.24,
    -70.02, -71.29, -72.1, -72.84, -73.19, -72.5, -72.73, -74.08, -75.85, -75.54, -75.47, -75.3, -75.18, -76.26, -76.68,
    -77.06, -77.2, -74.71, -73.44, -73.18, -72.69, -71.38, -70.87, -70.95, -70.9, -70.91, -71.54, -69.94, -69.4, -69.78,
    -71.54, -73.05, -72.21, -71.44, -71.41, -71.37, -71.56, -73.58, -76.4, -78.31, -79.81, -79.76, -78.59, -78.58, -76.27,
    -75.81, -76.18, -77.59, -78.47, -78.56, -79.16, -77.98, -77.57, -77.65, -78.46, -79.78, -79.62, -79.64, -78.5, -77.2,
    -75.71, -75.21, -75.14, -75.31, -75.99, -76.36,
]
TUNED_FSS_MED = [
    -88.63, -88.79, -88.72, -88.88, -88.83, -88.96, -88.7, -88.17, -86.55, -86.81, -87.24, -86.75, -86.59, -87.61, -87.95,
    -87.39, -86.69, -86.58, -86.57, -86.52, -86.31, -86.95, -87.55, -87.16, -86.44, -85.57, -85.71, -85.19, -85.33, -85.44,
    -84.75, -84.62, -85.25, -85.69, -85.79, -86.05, -85.43, -84.76, -84.3, -83.94, -83.72, -83.64, -83.73, -83.69, -83.62,
    -83.17, -83.17, -83.08, -82.48, -82.61, -82.25, -81.89, -81.1, -80.88, -80.36, -80.15, -79.93, -80.28, -79.92, -79.81,
    -79.48, -79.34, -79.81, -80.42, -80.25, -80.26, -79.89, -77.24, -74.14, -71.65, -68.71, -67.15, -66.4, -67.13, -69.87,
    -72.08, -73.17, -74.9, -76.53, -76.61, -78.34, -78.86, -79.59, -80.08, -80.2, -80.3, -80.7, -81.61, -82.26, -82.33,
    -82.67, -83.3, -84.2, -84.91, -85.76, -86.31, -86.58, -87.39, -87.86, -88.37, -88.73, -88.94, -89.03, -88.97, -88.85,
    -88.5, -88.48, -88.91, -88.87, -88.99, -88.82, -88.21, -87.93, -87.93, -87.53, -88.29, -87.84, -87.93, -87.39, -87.56,
    -88.07, -88.24, -88.21, -88.04, -87.81, -86.7, -86.77, -86.87, -86.36, -86.42, -86.25, -85.47, -85.13, -85.74, -85.75,
    -85.73, -85.53, -85.39, -84.26, -84.3, -83.44,
]
COVERED_TOP_MED = [
    -84.01, -83.94, -83.11, -82.46, -83.68, -83.81, -82.93, -83.1, -84.33, -84.03, -83.44, -83.65, -83.91, -82.97, -83.56,
    -83.6, -83.32, -82.29, -82.22, -81.54, -82.1, -81.49, -81.18, -81.66, -82.66, -82.11, -81.93, -82.57, -83.73, -83.76,
    -83.87, -83.39, -83.13, -82.42, -81.62, -81.05, -81.28, -81.16, -81.24, -81.76, -81.19, -81.51, -81.52, -81.17, -81.63,
    -81.22, -80.49, -81.04, -80.68, -81.26, -81.59, -81.3, -80.65, -80.29, -79.36, -79.06, -79.12, -79.28, -79.14, -79.04,
    -78.51, -78.07, -77.56, -77.51, -77.39, -76.64, -76.46, -76.35, -76.29, -75.59, -75.18, -74.44, -73.92, -73.8, -74.93,
    -76.62, -78.13, -77.99, -77.59, -76.98, -77.47, -77.46, -77.11, -77.43, -78.54, -79.45, -80.29, -81.25, -81.46, -80.76,
    -80.96, -81.48, -80.87, -80.71, -81.38, -81.32, -80.56, -79.83, -78.55, -78.93, -79.75, -79.56, -78.33, -79.35, -77.77,
    -77.62, -78.56, -79.24, -79.85, -80.13, -79.58, -80.05, -80.05, -80.51, -80.33, -80.56, -80.96, -81.31, -81.34, -81.64,
    -81.55, -81.37, -81.52, -81.75, -81.08, -81.37, -81.2, -82.23, -81.88, -82.04, -82.11, -82.09, -81.87, -81.98, -82.01,
    -81.86, -81.38, -80.89, -81.46, -81.4, -81.88,
]


def build_measured_passes_html(dark: bool) -> str:
    """Side-by-side indoor 100 Hz gate-pass graphs: Dirty uncaged peaks vs Clean tuned 5-PCB FSS peaks."""
    bg = (
        "radial-gradient(circle at 50% 20%, #162238 0%, #0f172a 70%, #090e1a 100%)"
        if dark
        else "radial-gradient(circle at 50% 20%, #ffffff 0%, #f4f7fb 70%, #eaeff7 100%)"
    )
    card_bg = "rgba(19, 29, 49, 0.94)" if dark else "rgba(255, 255, 255, 0.97)"
    card_border = "rgba(148, 163, 184, 0.22)" if dark else "rgba(71, 85, 105, 0.18)"
    fg = "#f1f5f9" if dark else "#0f172a"
    sub = "#94a3b8" if dark else "#475569"
    grid_stroke = "#26354d" if dark else "#dbe3ef"
    axis_fg = "#94a3b8" if dark else "#475569"

    W, H = 660.0, 310.0
    pad_l, pad_r, pad_t, pad_b = 52.0, 18.0, 18.0, 36.0
    pw, ph = W - pad_l - pad_r, H - pad_t - pad_b
    y_min, y_max = -91.0, -64.0

    def x_of(idx: float) -> float:
        return round(pad_l + (idx / 140.0) * pw, 2)

    def y_of(dbm: float) -> float:
        clamped = max(y_min, min(y_max, dbm))
        return round(pad_t + ((y_max - clamped) / (y_max - y_min)) * ph, 2)

    def poly_path(arr: list[float]) -> str:
        return "M " + " L ".join(f"{x_of(i)},{y_of(v)}" for i, v in enumerate(arr))

    def area_path(arr: list[float]) -> str:
        yb = y_of(y_min)
        pts = " L ".join(f"{x_of(i)},{y_of(v)}" for i, v in enumerate(arr))
        return f"M {x_of(0)},{yb} L {pts} L {x_of(len(arr) - 1)},{yb} Z"

    y_enter = y_of(-76.7)
    x_gate = x_of(70)

    def axes_svg() -> str:
        out = []
        for db in (-65, -70, -75, -80, -85, -90):
            yy = y_of(db)
            out.append(f'<line x1="{pad_l}" y1="{yy}" x2="{W - pad_r}" y2="{yy}" stroke="{grid_stroke}" stroke-width="1"/>')
            out.append(f'<text x="{pad_l - 8}" y="{yy + 4}" fill="{axis_fg}" font-size="11.5" font-family="ui-monospace, monospace" text-anchor="end">{db}</text>')
        for sec in range(-3, 4):
            xx = x_of((sec + 3.5) / 0.05)
            if sec == 0:
                out.append(f'<line x1="{xx}" y1="{pad_t}" x2="{xx}" y2="{H - pad_b}" stroke="{axis_fg}" stroke-opacity="0.45" stroke-width="1.3"/>')
                out.append(f'<text x="{xx}" y="{H - 10}" fill="{fg}" font-size="12" font-weight="700" text-anchor="middle">Gate (0s)</text>')
            else:
                lbl = f"+{sec}s" if sec > 0 else f"{sec}s"
                out.append(f'<text x="{xx}" y="{H - 10}" fill="{axis_fg}" font-size="11.5" text-anchor="middle">{lbl}</text>')
        # Enter trigger line
        halo = "#131d31" if dark else "#ffffff"
        out.append(f'<line x1="{pad_l}" y1="{y_enter}" x2="{W - pad_r}" y2="{y_enter}" stroke="#f59e0b" stroke-width="1.8" stroke-dasharray="6 4"/>')
        out.append(f'<text x="{pad_l + 8}" y="{y_enter - 7}" fill="#f59e0b" font-size="11.5" font-weight="700" style="paint-order:stroke; stroke:{halo}; stroke-width:4.5px; stroke-linejoin:round;">Enter Trigger (-76.7 dBm)</text>')
        return "\n".join(out)

    # Key annotation points
    x_bounce, y_bounce = x_of(103), y_of(NO_CAGE_MAX[103])  # -69.4 dBm at +1.65s!
    x_no_pk, y_no_pk = x_of(72), y_of(NO_CAGE_MED[72])      # -69.7 dBm
    x_fss_pk, y_fss_pk = x_of(72), y_of(TUNED_FSS_MED[72])  # -66.4 dBm
    x_cov_pk, y_cov_pk = x_of(73), y_of(COVERED_TOP_MED[73])# -73.8 dBm

    red_main = "#fb7185" if dark else "#e11d48"
    red_max = "#fda4af" if dark else "#f43f5e"
    grn_main = "#34d399" if dark else "#059669"
    pur_cov = "#a78bfa" if dark else "#7c3aed"

    return f"""<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
* {{ box-sizing: border-box; margin: 0; padding: 0; }}
body {{
  width: 1520px; height: 610px; overflow: hidden;
  background: {bg}; color: {fg};
  font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  display: flex; flex-direction: column; padding: 26px 34px; gap: 18px;
}}
.header {{ display: flex; justify-content: space-between; align-items: baseline; }}
.title {{ font-size: 26px; font-weight: 800; letter-spacing: -0.02em; }}
.subtitle {{ font-size: 14.5px; color: {sub}; font-weight: 500; }}
.grid {{ display: grid; grid-template-columns: 1fr 1fr; gap: 22px; flex: 1; min-height: 0; }}
.card {{
  background: {card_bg}; border: 1.5px solid {card_border}; border-radius: 18px;
  padding: 18px 22px; display: flex; flex-direction: column; justify-content: space-between;
  box-shadow: 0 10px 28px rgba(0,0,0,{0.26 if dark else 0.05});
}}
.top-row {{ display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }}
.ctitle {{ font-size: 17.5px; font-weight: 800; }}
.csub {{ font-size: 13px; color: {sub}; margin-top: 2px; }}
.badge {{
  padding: 5px 11px; border-radius: 9px; font-size: 12.5px; font-weight: 800; white-space: nowrap;
}}
.badge.red {{ background: rgba(244,63,94,0.14); color: {red_main}; border: 1px solid rgba(244,63,94,0.35); }}
.badge.grn {{ background: rgba(16,185,129,0.15); color: {grn_main}; border: 1px solid rgba(16,185,129,0.38); }}
.legend {{ display: flex; gap: 16px; font-size: 12.5px; color: {sub}; padding-top: 6px; border-top: 1px solid {card_border}; flex-wrap: wrap; }}
.sw {{ display: inline-flex; align-items: center; gap: 6px; font-weight: 600; color: {fg}; }}
.ln {{ width: 16px; height: 3px; border-radius: 2px; display: inline-block; }}
</style></head><body>
  <div class="header">
    <div class="title">Measured Indoor Gate Passes: Without vs. With 5-PCB FSS Box</div>
    <div class="subtitle">Same XIAO ESP32-C5 timer, antenna, indoor track, and 0% RF sensitivity across back-to-back runs</div>
  </div>

  <div class="grid">
    <div class="card">
      <div class="top-row">
        <div>
          <div class="ctitle">1. Without FSS Box: Wide Pass &amp; Wall Bounces</div>
          <div class="csub">High room floor (-81.6 dBm) and a +1.6s wall echo that crosses Enter (-69.4 dBm)</div>
        </div>
        <div class="badge red">12.0 dB contrast</div>
      </div>

      <svg viewBox="0 0 {int(W)} {int(H)}" style="width:100%; height:305px;">
        {axes_svg()}
        <path d="{area_path(NO_CAGE_MED)}" fill="rgba(244,63,94,0.13)"/>
        <path d="{poly_path(NO_CAGE_MAX)}" fill="none" stroke="{red_max}" stroke-width="1.9" stroke-dasharray="4 3" stroke-opacity="0.92"/>
        <path d="{poly_path(NO_CAGE_MED)}" fill="none" stroke="{red_main}" stroke-width="3.0" stroke-linecap="round" stroke-linejoin="round"/>

        <circle cx="{x_no_pk}" cy="{y_no_pk}" r="4.8" fill="{red_main}"/>
        <text x="{x_no_pk - 10}" y="{y_no_pk - 9}" fill="{red_main}" font-size="12" font-weight="800" text-anchor="end">Gate Peak (-69.6 dBm)</text>

        <circle cx="{x_bounce}" cy="{y_bounce}" r="5.5" fill="none" stroke="{red_main}" stroke-width="2.2"/>
        <circle cx="{x_bounce}" cy="{y_bounce}" r="2.8" fill="{red_main}"/>
        <text x="{x_bounce + 8}" y="{y_bounce - 6}" fill="{red_main}" font-size="12" font-weight="800">Wall Echo (-69.4 dBm)</text>
        <text x="{x_bounce + 8}" y="{y_bounce + 9}" fill="{red_main}" font-size="11" font-weight="700">False trigger above Enter!</text>
      </svg>

      <div class="legend">
        <span class="sw"><span class="ln" style="background:{red_main}"></span>Typical Pass (Median)</span>
        <span class="sw"><span class="ln" style="border-top:2.5px dashed {red_max}; height:0;"></span>Worst Wall Bounces (Max)</span>
        <span>Wide 1.42 s cone + premature reflection trigger</span>
      </div>
    </div>

    <div class="card">
      <div class="top-row">
        <div>
          <div class="ctitle">2. With Tuned 5-PCB FSS Box: Clean Sharp Peak</div>
          <div class="csub">Low antenna on floor + all 4 wall notches up: +8.5 dB (+86%) cleaner gate separation</div>
        </div>
        <div class="badge grn">20.5 dB contrast (+8.5 dB)</div>
      </div>

      <svg viewBox="0 0 {int(W)} {int(H)}" style="width:100%; height:305px;">
        {axes_svg()}
        <path d="{area_path(TUNED_FSS_MED)}" fill="rgba(16,185,129,0.15)"/>
        <path d="{poly_path(COVERED_TOP_MED)}" fill="none" stroke="{pur_cov}" stroke-width="2.0" stroke-dasharray="5 4"/>
        <path d="{poly_path(TUNED_FSS_MED)}" fill="none" stroke="{grn_main}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>

        <circle cx="{x_fss_pk}" cy="{y_fss_pk}" r="5.0" fill="{grn_main}"/>
        <text x="{x_fss_pk + 10}" y="{y_fss_pk + 4}" fill="{grn_main}" font-size="12.5" font-weight="800">Gate Peak (-66.4 dBm, +3.2 dB boost)</text>

        <circle cx="{x_cov_pk}" cy="{y_cov_pk}" r="4.2" fill="{pur_cov}"/>
        <text x="{x_cov_pk + 24}" y="{y_cov_pk + 12}" fill="{pur_cov}" font-size="11.5" font-weight="700">Covered-Top Test (-73.7 dBm = -7.3 dB panel block)</text>

        <text x="{x_of(110)}" y="{y_of(-85.0)}" fill="{grn_main}" font-size="11.5" font-weight="700" text-anchor="middle" style="paint-order:stroke; stroke:{"#131d31" if dark else "#ffffff"}; stroke-width:4.5px; stroke-linejoin:round;">Room floor: -86.9 dBm (-5.3 dB)</text>
      </svg>

      <div class="legend">
        <span class="sw"><span class="ln" style="background:{grn_main}"></span>Tuned 5-PCB FSS Box</span>
        <span class="sw"><span class="ln" style="border-top:2.5px dashed {pur_cov}; height:0;"></span>6th Panel Covered-Top Test</span>
        <span>12/12 clean indoor laps, 0 false triggers</span>
      </div>
    </div>
  </div>
</body></html>"""


def html_to_jpg(html_str: str, out_jpg: str, w: int, h: int) -> None:
    with tempfile.TemporaryDirectory() as d:
        hp = os.path.join(d, "page.html")
        pp = os.path.join(d, "shot.png")
        with open(hp, "w", encoding="utf-8") as f:
            f.write(html_str)
        subprocess.run(
            [
                "google-chrome",
                "--headless=new",
                "--disable-gpu",
                "--hide-scrollbars",
                f"--window-size={w},{h}",
                "--force-device-scale-factor=2",
                f"--screenshot={pp}",
                f"file://{hp}",
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        im = Image.open(pp).convert("RGB").crop((0, 0, w * 2, h * 2))
        im.resize((int(w * 1.5), int(h * 1.5)), Image.Resampling.LANCZOS).save(out_jpg, quality=92, optimize=True)
        print(f"Wrote {out_jpg} ({os.path.getsize(out_jpg) // 1024} KB)")


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    back_b64, front_b64, proj, plate_b64, base_step_b64, closed_b64 = render_all_scad_assets()

    html_to_jpg(
        build_principle_html(False, back_b64, front_b64, proj),
        os.path.join(OUT_DIR, "fss-shield-principle.jpg"),
        1520,
        800,
    )
    html_to_jpg(
        build_principle_html(True, back_b64, front_b64, proj),
        os.path.join(OUT_DIR, "fss-shield-principle-dark.jpg"),
        1520,
        800,
    )
    html_to_jpg(
        build_steps_html(False, plate_b64, base_step_b64, closed_b64),
        os.path.join(OUT_DIR, "fss-shield-assembly-steps.jpg"),
        1520,
        620,
    )
    html_to_jpg(
        build_steps_html(True, plate_b64, base_step_b64, closed_b64),
        os.path.join(OUT_DIR, "fss-shield-assembly-steps-dark.jpg"),
        1520,
        620,
    )
    html_to_jpg(
        build_measured_passes_html(False),
        os.path.join(OUT_DIR, "fss-measured-passes.jpg"),
        1520,
        610,
    )
    html_to_jpg(
        build_measured_passes_html(True),
        os.path.join(OUT_DIR, "fss-measured-passes-dark.jpg"),
        1520,
        610,
    )


if __name__ == "__main__":
    main()
