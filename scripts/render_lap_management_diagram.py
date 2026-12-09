#!/usr/bin/env python3
"""Deterministically render matched Light and Dark 2x Retina RSSI diagrams
for docs-site/content/journeys/managing-laps.md.

Usage:
  python3 scripts/render_lap_management_diagram.py
"""

from __future__ import annotations

import math
import os
import random
import subprocess
import tempfile
from pathlib import Path
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = REPO_ROOT / "docs-site" / "static" / "images"

W = 1160
PANEL_H = 216
GAP = 22
PAD_TOP = 18
PAD_BOT = 18
H = PAD_TOP + 3 * PANEL_H + 2 * GAP + PAD_BOT

PX0 = 76
PX1 = W - 26
PW = PX1 - PX0

THEMES = {
    "dark": {
        "bg": "#0f172a",
        "plot_bg": "#131c31",
        "plot_border": "#26334d",
        "grid_h": "#1c2840",
        "grid_v": "#182338",
        "title": "#f1f5f9",
        "sub": "#94a3b8",
        "axis": "#64748b",
        "trace": "#38bdf8",
        "thresh": "#f59e0b",
        "ok": "#34d399",
        "lap": "#38bdf8",
        "ign": "#f87171",
        "warn": "#facc15",
        "warn_hatch": "#eab308",
        "warn_alpha": "0.20",
        "brk": "#c084fc",
        "brk_bg": "#231938",
        "brk_hatch": "#94a3b8",
        "brk_alpha": "0.14",
        "pill_bg": "#131c31",
    },
    "light": {
        "bg": "#f8fafc",
        "plot_bg": "#ffffff",
        "plot_border": "#cbd5e1",
        "grid_h": "#e2e8f0",
        "grid_v": "#f1f5f9",
        "title": "#0f172a",
        "sub": "#475569",
        "axis": "#64748b",
        "trace": "#0284c7",
        "thresh": "#d97706",
        "ok": "#059669",
        "lap": "#0284c7",
        "ign": "#dc2626",
        "warn": "#b45309",
        "warn_hatch": "#d97706",
        "warn_alpha": "0.18",
        "brk": "#7c3aed",
        "brk_bg": "#f3e8ff",
        "brk_hatch": "#64748b",
        "brk_alpha": "0.14",
        "pill_bg": "#ffffff",
    },
}


def rssi_path(samples: list[tuple[float, float]], y_top: float, y_bot: float) -> str:
    pts = []
    for u, v in samples:
        x = PX0 + u * PW
        y = y_bot - max(0.0, min(1.0, v)) * (y_bot - y_top)
        pts.append(f"{x:.1f},{y:.1f}")
    return " ".join(pts)


def synth_trace(
    peaks: list[tuple[float, float, float]],
    seed: int = 7,
    dropout: tuple[float, float] | None = None,
    n: int = 640,
) -> list[tuple[float, float]]:
    rng = random.Random(seed)
    out: list[tuple[float, float]] = []
    lp = 0.16
    for i in range(n + 1):
        u = i / n
        base = 0.17 + 0.015 * math.sin(u * 37.0) + 0.01 * math.cos(u * 83.0)
        if dropout and dropout[0] < u < dropout[1]:
            edge = min((u - dropout[0]) / 0.012, (dropout[1] - u) / 0.012, 1.0)
            base = base * (1.0 - edge) + 0.045 * edge
        sig = 0.0
        for pu, amp, wid in peaks:
            d = (u - pu) / wid
            sig += amp * math.exp(-0.5 * d * d)
            sig += 0.11 * amp * math.exp(-0.5 * ((u - (pu - wid * 1.65)) / (wid * 0.7)) ** 2)
            sig += 0.08 * amp * math.exp(-0.5 * ((u - (pu + wid * 1.55)) / (wid * 0.65)) ** 2)
        noise = rng.gauss(0, 0.014 if (dropout and dropout[0] < u < dropout[1]) else 0.020)
        raw = base + sig + noise
        lp = 0.42 * lp + 0.58 * raw
        out.append((u, max(0.02, min(0.97, lp))))
    return out


def build_svg(theme_name: str) -> str:
    t = THEMES[theme_name]
    svg = [
        f'''<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">
<defs>
  <pattern id="hatchWarn" width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
    <line x1="0" y1="0" x2="0" y2="8" stroke="{t["warn_hatch"]}" stroke-opacity="{t["warn_alpha"]}" stroke-width="2"/>
  </pattern>
  <pattern id="hatchBreak" width="10" height="10" patternTransform="rotate(-45 0 0)" patternUnits="userSpaceOnUse">
    <line x1="0" y1="0" x2="0" y2="10" stroke="{t["brk_hatch"]}" stroke-opacity="{t["brk_alpha"]}" stroke-width="2"/>
  </pattern>
</defs>
<rect width="{W}" height="{H}" fill="{t["bg"]}"/>
<style>
  .ptitle {{ font: 700 13.5px "JetBrains Mono", "Fira Code", Consolas, monospace; fill: {t["title"]}; }}
  .psub {{ font: 500 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; fill: {t["sub"]}; }}
  .axis {{ font: 500 10.5px "JetBrains Mono", Consolas, monospace; fill: {t["axis"]}; }}
  .thlbl {{ font: 700 10px "JetBrains Mono", Consolas, monospace; fill: {t["thresh"]}; }}
  .lap-ign {{ font: 600 10.5px "JetBrains Mono", Consolas, monospace; fill: {t["ign"]}; }}
  .brk-lbl {{ font: 700 11px "JetBrains Mono", Consolas, monospace; fill: {t["brk"]}; }}
</style>'''
    ]

    def draw_grid(py: float, title_left: str, title_right: str, th: float = 0.52) -> tuple[float, float]:
        y_plot0 = py + 28
        y_plot1 = py + PANEL_H - 26
        ph = y_plot1 - y_plot0
        svg.append(f'<text x="{PX0}" y="{py + 17}" class="ptitle">{title_left}</text>')
        svg.append(f'<text x="{PX1}" y="{py + 17}" text-anchor="end" class="psub">{title_right}</text>')
        svg.append(
            f'<rect x="{PX0}" y="{y_plot0}" width="{PW}" height="{ph}" fill="{t["plot_bg"]}" stroke="{t["plot_border"]}" stroke-width="1"/>'
        )
        for frac, lbl in [(0.0, "-95"), (0.25, "-78"), (0.50, "-60"), (0.75, "-42"), (1.0, "-25")]:
            yg = y_plot1 - frac * ph
            if 0.0 < frac < 1.0:
                svg.append(f'<line x1="{PX0}" y1="{yg:.1f}" x2="{PX1}" y2="{yg:.1f}" stroke="{t["grid_h"]}" stroke-width="1"/>')
            if frac in (0.0, 0.5, 1.0):
                svg.append(f'<text x="{PX0 - 8}" y="{yg + 3.5:.1f}" text-anchor="end" class="axis">{lbl}</text>')
        for k in range(1, 10):
            xg = PX0 + (k / 10.0) * PW
            svg.append(f'<line x1="{xg:.1f}" y1="{y_plot0}" x2="{xg:.1f}" y2="{y_plot1}" stroke="{t["grid_v"]}" stroke-width="1"/>')
        yth = y_plot1 - th * ph
        svg.append(
            f'<line x1="{PX0}" y1="{yth:.1f}" x2="{PX1}" y2="{yth:.1f}" stroke="{t["thresh"]}" stroke-opacity="0.65" stroke-width="1.2" stroke-dasharray="5,4"/>'
        )
        svg.append(f'<text x="{PX1 - 6}" y="{yth - 6:.1f}" text-anchor="end" class="thlbl">ENTER -58 dBm</text>')
        svg.append(
            f'<text x="20" y="{(y_plot0 + y_plot1) / 2:.1f}" text-anchor="middle" transform="rotate(-90 20 {(y_plot0 + y_plot1) / 2:.1f})" class="axis">RSSI (dBm)</text>'
        )
        return y_plot0, y_plot1

    def draw_bracket(u0: float, u1: float, y: float, label: str, color: str, strike: bool = False) -> None:
        x0 = PX0 + u0 * PW
        x1 = PX0 + u1 * PW
        xm = (x0 + x1) / 2
        svg.append(f'<line x1="{x0 + 3:.1f}" y1="{y}" x2="{x1 - 3:.1f}" y2="{y}" stroke="{color}" stroke-width="1.5"/>')
        svg.append(
            f'<polyline points="{x0 + 8:.1f},{y - 3.5} {x0 + 3:.1f},{y} {x0 + 8:.1f},{y + 3.5}" fill="none" stroke="{color}" stroke-width="1.5"/>'
        )
        svg.append(
            f'<polyline points="{x1 - 8:.1f},{y - 3.5} {x1 - 3:.1f},{y} {x1 - 8:.1f},{y + 3.5}" fill="none" stroke="{color}" stroke-width="1.5"/>'
        )
        bw = len(label) * 7.2 + 14
        svg.append(f'<rect x="{xm - bw / 2:.1f}" y="{y - 9:.1f}" width="{bw:.1f}" height="17" rx="3" fill="{t["pill_bg"]}"/>')
        td = ' text-decoration="line-through"' if strike else ""
        svg.append(
            f'<text x="{xm:.1f}" y="{y + 3.8:.1f}" text-anchor="middle" font-family="JetBrains Mono, Consolas, monospace" font-size="11.5" font-weight="700" fill="{color}"{td}>{label}</text>'
        )

    # Panel 1: False RF Trigger (Short Lap)
    py1 = PAD_TOP
    y0, y1 = draw_grid(
        py1,
        "1. FALSE RF TRIGGER (SHORT LAP)  ->  invalidate or delete crossing",
        "Skips 4.0s spike and heals split back to 14.00s",
    )
    u_0, u_4, u_14 = 0.08, 0.32, 0.82
    tr1 = synth_trace([(u_0, 0.72, 0.017), (u_4, 0.43, 0.013), (u_14, 0.75, 0.017)], seed=11)
    svg.append(f'<polyline points="{rssi_path(tr1, y0, y1)}" fill="none" stroke="{t["trace"]}" stroke-width="1.9"/>')
    for u, lbl, col, dashed in [
        (u_0, "0.0s (Start)", t["ok"], False),
        (u_4, "4.0s", t["ign"], True),
        (u_14, "14.0s", t["lap"], False),
    ]:
        x = PX0 + u * PW
        da = ' stroke-dasharray="4,3"' if dashed else ""
        svg.append(f'<line x1="{x:.1f}" y1="{y0}" x2="{x:.1f}" y2="{y1}" stroke="{col}" stroke-width="1.6"{da}/>')
        svg.append(f'<text x="{x:.1f}" y="{y1 + 15}" text-anchor="middle" class="axis" style="fill:{col};font-weight:600">{lbl}</text>')
    x4 = PX0 + u_4 * PW
    ypk4 = y1 - 0.61 * (y1 - y0)
    svg.append(f'<circle cx="{x4:.1f}" cy="{ypk4:.1f}" r="5" fill="none" stroke="{t["ign"]}" stroke-width="1.8"/>')
    svg.append(f'<text x="{x4 + 9:.1f}" y="{ypk4 - 6:.1f}" class="lap-ign">adjacent-lane flyby spike (ignored, 1-click undo)</text>')
    draw_bracket(u_0, u_14, y0 + 16, "Lap 1: 14.00s  (healed from 4.0s + 10.0s)", t["ok"])

    # Panel 2: Missed Gate on a Real Lap
    py2 = PAD_TOP + PANEL_H + GAP
    y0, y1 = draw_grid(
        py2,
        "2. MISSED GATE (PRACTICE / TIME TRIAL)  ->  scratch lap (keep crossings)",
        "Preserves 12.0s and 23.0s passes (in Races/GQ, merge L2 + L3 instead)",
    )
    u_a, u_b, u_c, u_d = 0.07, 0.32, 0.57, 0.82
    xb, xc = PX0 + u_b * PW, PX0 + u_c * PW
    svg.append(f'<rect x="{xb:.1f}" y="{y0}" width="{xc - xb:.1f}" height="{y1 - y0}" fill="url(#hatchWarn)"/>')
    tr2 = synth_trace([(u_a, 0.73, 0.015), (u_b, 0.76, 0.015), (u_c, 0.71, 0.015), (u_d, 0.75, 0.015)], seed=23)
    svg.append(f'<polyline points="{rssi_path(tr2, y0, y1)}" fill="none" stroke="{t["trace"]}" stroke-width="1.9"/>')
    for u, lbl, col in [(u_a, "0.0s", t["ok"]), (u_b, "12.0s", t["lap"]), (u_c, "23.0s", t["lap"]), (u_d, "35.0s", t["lap"])]:
        x = PX0 + u * PW
        svg.append(f'<line x1="{x:.1f}" y1="{y0}" x2="{x:.1f}" y2="{y1}" stroke="{col}" stroke-width="1.6"/>')
        svg.append(f'<text x="{x:.1f}" y="{y1 + 15}" text-anchor="middle" class="axis" style="fill:{col};font-weight:600">{lbl}</text>')
    draw_bracket(u_a, u_b, y0 + 16, "L1: 12.00s", t["lap"])
    draw_bracket(u_b, u_c, y0 + 16, "L2: 11.00s", t["warn"], strike=True)
    svg.append(f'<rect x="{(xb + xc) / 2 - 114:.1f}" y="{y0 + 24}" width="228" height="15" rx="2" fill="{t["pill_bg"]}" fill-opacity="0.90"/>')
    svg.append(
        f'<text x="{(xb + xc) / 2:.1f}" y="{y0 + 35}" text-anchor="middle" class="axis" style="fill:{t["warn"]};font-weight:600">scratched from Best / Avg stats</text>'
    )
    draw_bracket(u_c, u_d, y0 + 16, "L3: 12.00s", t["lap"])

    # Panel 3: Landing / Battery Swap Break
    py3 = PAD_TOP + 2 * (PANEL_H + GAP)
    y0, y1 = draw_grid(
        py3,
        "3. LANDING / BATTERY SWAP  ->  insert Break (auto or click RSSI chart)",
        "Discards 180s pit gap and treats 204.0s as a fresh start",
    )
    u_p1, u_p2, u_p3, u_p4 = 0.07, 0.27, 0.64, 0.83
    xp2, xp3 = PX0 + u_p2 * PW, PX0 + u_p3 * PW
    svg.append(f'<rect x="{xp2:.1f}" y="{y0}" width="{xp3 - xp2:.1f}" height="{y1 - y0}" fill="url(#hatchBreak)"/>')
    tr3 = synth_trace([(u_p1, 0.73, 0.015), (u_p2, 0.75, 0.015), (u_p3, 0.72, 0.015), (u_p4, 0.76, 0.015)], seed=39, dropout=(0.32, 0.59))
    svg.append(f'<polyline points="{rssi_path(tr3, y0, y1)}" fill="none" stroke="{t["trace"]}" stroke-width="1.9"/>')
    for u, lbl, col in [
        (u_p1, "12.0s", t["lap"]),
        (u_p2, "24.0s (End)", t["lap"]),
        (u_p3, "204.0s (New Start)", t["ok"]),
        (u_p4, "216.0s", t["lap"]),
    ]:
        x = PX0 + u * PW
        svg.append(f'<line x1="{x:.1f}" y1="{y0}" x2="{x:.1f}" y2="{y1}" stroke="{col}" stroke-width="1.6"/>')
        svg.append(f'<text x="{x:.1f}" y="{y1 + 15}" text-anchor="middle" class="axis" style="fill:{col};font-weight:600">{lbl}</text>')
    ubrk = 0.455
    xbrk = PX0 + ubrk * PW
    svg.append(f'<line x1="{xbrk:.1f}" y1="{y0}" x2="{xbrk:.1f}" y2="{y1}" stroke="{t["brk"]}" stroke-width="2" stroke-dasharray="6,4"/>')
    svg.append(f'<rect x="{xbrk - 122:.1f}" y="{y0 + 6}" width="244" height="20" rx="3" fill="{t["brk_bg"]}" stroke="{t["brk"]}" stroke-width="1"/>')
    svg.append(f'<text x="{xbrk:.1f}" y="{y0 + 20}" text-anchor="middle" class="brk-lbl">BREAK (no 180.0s slow lap)</text>')
    svg.append(f'<rect x="{xbrk - 128:.1f}" y="{y1 - 26}" width="256" height="15" rx="2" fill="{t["pill_bg"]}" fill-opacity="0.92"/>')
    svg.append(
        f'<text x="{xbrk:.1f}" y="{y1 - 15}" text-anchor="middle" class="axis" style="fill:{t["sub"]};font-weight:600">VTX powered off / bench pit stop (3 min)</text>'
    )
    draw_bracket(u_p1, u_p2, y0 + 16, "L1: 12.00s", t["lap"])
    draw_bracket(u_p3, u_p4, y0 + 16, "L2: 12.00s", t["lap"])

    svg.append("</svg>")
    return "\n".join(svg)


def find_chrome() -> str:
    for cand in ("google-chrome", "chromium", "chromium-browser"):
        for p in os.environ.get("PATH", "").split(os.pathsep):
            full = os.path.join(p, cand)
            if os.path.isfile(full) and os.access(full, os.X_OK):
                return full
    raise RuntimeError("google-chrome or chromium is required to rasterize SVG at 2x Retina")


def render_png(svg_str: str, bg: str, out_path: Path) -> None:
    chrome = find_chrome()
    with tempfile.TemporaryDirectory() as td:
        html_path = Path(td) / "diagram.html"
        raw_png = Path(td) / "raw.png"
        html_path.write_text(
            f'<!DOCTYPE html><html><body style="margin:0;padding:0;background:{bg};overflow:hidden;">{svg_str}</body></html>',
            encoding="utf-8",
        )
        subprocess.run(
            [
                chrome,
                "--headless=new",
                "--disable-gpu",
                f"--window-size={W},{H + 80}",
                "--force-device-scale-factor=2",
                f"--screenshot={raw_png}",
                html_path.as_uri(),
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        im = Image.open(raw_png).convert("RGB").crop((0, 0, W * 2, H * 2))
        out_path.parent.mkdir(parents=True, exist_ok=True)
        # Re-saving via PIL without pnginfo strips all tIME/tEXt metadata deterministically.
        im.save(out_path, format="PNG", optimize=True)


def main() -> None:
    targets = [
        ("light", OUT_DIR / "lap-management-rssi.png"),
        ("dark", OUT_DIR / "lap-management-rssi-dark.png"),
    ]
    for theme_name, out_path in targets:
        svg_str = build_svg(theme_name)
        render_png(svg_str, THEMES[theme_name]["bg"], out_path)
        print(f"[render_lap_management_diagram] wrote {out_path.relative_to(REPO_ROOT)} ({out_path.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
