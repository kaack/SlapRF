#!/usr/bin/env python3
"""
Declarative Light + Dark hardware callout diagram renderer for SlapRF documentation (`docs-site/static/images/`).

Reads a board diagram spec JSON (see `.agents/skills/board-onboarding/specs/*.json`) and renders matched
Light (`<slug>-<diagram>.jpg`) and Dark (`<slug>-<diagram>-dark.jpg`) JPEGs using headless Chrome + SVG
leader lines snapped cleanly to pill card borders via `getBoundingClientRect()`.

Also enforces SlapRF documentation copy guardrails (rejecting internal `GPIO`/`IO` pin numbers, `WS2812`
part numbers, `.bin` filenames, `course`, or em-dashes in user-facing callout labels).

Usage:
  python3 .agents/skills/board-onboarding/scripts/render_board_diagrams.py \
    --spec .agents/skills/board-onboarding/specs/waveshare_c5_mini_kit.json \
    --out-dir docs-site/static/images
"""
from __future__ import annotations

import argparse
import html as html_lib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from typing import Any

from PIL import Image

from board_cutout import load_cutout_from_spec

BANNED_CALLOUT_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\bGPIO\s*\d+\b", re.I), "internal GPIO pin number"),
    (re.compile(r"\bIO\s*\d+\b", re.I), "internal IO pin number"),
    (re.compile(r"\bWS2812\w*\b", re.I), "internal WS2812 LED part number (use 'RGB Status LED')"),
    (re.compile(r"\bSK6812\w*\b", re.I), "internal SK6812 LED part number (use 'RGB Status LED')"),
    (re.compile(r"\.bin\b", re.I), "raw .bin filename"),
    (re.compile(r"\bcourse\b", re.I), "'course' terminology (use 'track')"),
    (re.compile(r"—"), "em-dash character (use '·', ':', or parentheses)"),
]

COLOR_MAP = {
    "blue": ("#2563eb", "rgba(37,99,235,0.09)", "#3b82f6", "arr-blue"),
    "rgb": ("#10b981", "rgba(16,185,129,0.12)", "#10b981", "arr-rgb"),
    "green": ("#10b981", "rgba(16,185,129,0.12)", "#10b981", "arr-rgb"),
    "amber": ("#f59e0b", "rgba(245,158,11,0.10)", "#f59e0b", "arr-amber"),
}


def find_chrome_binary() -> str:
    for candidate in (
        "/usr/bin/google-chrome",
        "/usr/bin/google-chrome-stable",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
    ):
        if Path(candidate).is_file():
            return candidate
    which = shutil.which("google-chrome") or shutil.which("chromium") or shutil.which("chromium-browser")
    if which:
        return which
    pw_cache = Path.home() / ".cache" / "ms-playwright"
    if pw_cache.is_dir():
        matches = sorted(pw_cache.glob("chromium-*/chrome-linux*/chrome"), reverse=True)
        if matches:
            return str(matches[0])
    raise FileNotFoundError("Could not locate google-chrome or chromium binary for headless diagram rendering.")


def validate_spec_copy(spec: dict[str, Any]) -> None:
    errors: list[str] = []
    for diag in spec.get("diagrams", []):
        dname = diag.get("name", "<unnamed>")
        for callout in diag.get("callouts", []):
            cid = callout.get("id", "<callout>")
            for field in ("title", "subtitle"):
                val = str(callout.get(field, ""))
                for pat, reason in BANNED_CALLOUT_PATTERNS:
                    if pat.search(val):
                        errors.append(f"  - diagram '{dname}' callout '{cid}' {field}={val!r}: contains {reason}")
    if errors:
        raise ValueError(
            "Callout copy failed SlapRF user-facing documentation guardrails:\n" + "\n".join(errors)
        )


def board_pt(
    bx: float, by: float, bh: float, bw_ratio: float, nx: float, ny: float
) -> tuple[float, float]:
    bw = bh * bw_ratio
    return (bx - bw / 2.0 + nx * bw, by + ny * bh)


def build_svg_underlay(
    diag: dict[str, Any],
    points: dict[str, list[float]],
    bx: float,
    by: float,
    bh: float,
    bw_ratio: float,
    dark: bool,
) -> str:
    bw = bh * bw_ratio
    parts: list[str] = []
    if diag.get("showGuides", False):
        guide = "rgba(148,163,184,0.16)" if dark else "rgba(100,116,139,0.15)"
        gy_top = by + float(diag.get("guideInsetTop", 12.0))
        gy_bot = by + bh - float(diag.get("guideInsetBottom", 8.0))
        parts.append(
            f'<line x1="{bx - bw / 2 - 90:.1f}" y1="{gy_top:.1f}" x2="{bx + bw / 2 + 90:.1f}" y2="{gy_top:.1f}" stroke="{guide}" stroke-width="1" />'
        )
        parts.append(
            f'<line x1="{bx - bw / 2 - 90:.1f}" y1="{gy_bot:.1f}" x2="{bx + bw / 2 + 90:.1f}" y2="{gy_bot:.1f}" stroke="{guide}" stroke-width="1" />'
        )

    for hl in diag.get("highlights", []):
        pname = hl["point"]
        if pname not in points:
            raise KeyError(f"Unknown point '{pname}' in diagram '{diag.get('name')}' highlight")
        px, py = board_pt(bx, by, bh, bw_ratio, points[pname][0], points[pname][1])
        px += float(hl.get("dx", 0.0))
        py += float(hl.get("dy", 0.0))
        kind = hl.get("kind", "ring")
        if kind == "led-glow":
            r = float(hl.get("r", 18.0))
            parts.append(f'<circle cx="{px:.1f}" cy="{py:.1f}" r="{r:.1f}" fill="rgba(34,197,94,0.32)" />')
            parts.append(f'<circle cx="{px:.1f}" cy="{py:.1f}" r="{r * 0.48:.1f}" fill="rgba(74,222,128,0.68)" />')
        elif kind == "ring":
            color_key = hl.get("color", "blue")
            stroke, fill, _, _ = COLOR_MAP.get(color_key, COLOR_MAP["blue"])
            r = float(hl.get("r", 20.0))
            sw = float(hl.get("strokeWidth", 3.8))
            parts.append(
                f'<circle cx="{px:.1f}" cy="{py:.1f}" r="{r:.1f}" stroke="{stroke}" stroke-width="{sw:.1f}" fill="{fill}" />'
            )
        elif kind == "rect":
            color_key = hl.get("color", "blue")
            stroke, fill, _, _ = COLOR_MAP.get(color_key, COLOR_MAP["blue"])
            rw = float(hl.get("w", 84.0))
            rh = float(hl.get("h", 64.0))
            rx = float(hl.get("rx", 10.0))
            sw = float(hl.get("strokeWidth", 3.5))
            parts.append(
                f'<rect x="{px - rw / 2:.1f}" y="{py - rh / 2:.1f}" width="{rw:.1f}" height="{rh:.1f}" rx="{rx:.1f}" stroke="{stroke}" stroke-width="{sw:.1f}" fill="{fill}" />'
            )
        else:
            raise ValueError(f"Unsupported highlight kind '{kind}'")
    return "\n      ".join(parts)


def build_cards_and_leaders(
    diag: dict[str, Any],
    points: dict[str, list[float]],
    bx: float,
    by: float,
    bh: float,
    bw_ratio: float,
    dark: bool,
) -> tuple[str, str]:
    default_stroke = "#94a3b8" if dark else "#526071"
    cards: list[str] = []
    leaders: list[str] = []

    for c in diag.get("callouts", []):
        cid = c["id"]
        style = c.get("style", "default")
        cls = "pill" if style == "default" else f"pill is-{style}"
        cx = float(c["x"])
        cy = float(c["y"])
        title = html_lib.escape(str(c["title"]))
        subtitle = html_lib.escape(str(c["subtitle"]))
        cards.append(
            f'<div id="{cid}" class="{cls}" style="left: {cx:.1f}px; top: {cy:.1f}px;">'
            f"<h4>{title}</h4><p>{subtitle}</p></div>"
        )

        pname = c["point"]
        if pname not in points:
            raise KeyError(f"Unknown point '{pname}' in diagram '{diag.get('name')}' callout '{cid}'")
        tx, ty = board_pt(bx, by, bh, bw_ratio, points[pname][0], points[pname][1])
        tx += float(c.get("dx", 0.0))
        ty += float(c.get("dy", 0.0))

        side = c["side"]
        elbow_x = "null" if c.get("elbowX") is None else f"{float(c['elbowX']):.1f}"
        elbow_y = "null" if c.get("elbowY") is None else f"{float(c['elbowY']):.1f}"

        leader_style = c.get("leaderColor", style)
        if leader_style in COLOR_MAP:
            _, _, lcolor, marker = COLOR_MAP[leader_style]
        else:
            lcolor, marker = default_stroke, "arr"

        leaders.append(
            f'addLeader("{cid}", "{side}", {elbow_x}, {elbow_y}, {tx:.1f}, {ty:.1f}, "{lcolor}", "{marker}");'
        )

    return "\n    ".join(cards), "\n    ".join(leaders)


def render_single_diagram(
    chrome_bin: str,
    tmp_dir: Path,
    out_jpg: Path,
    board_uri: str,
    bw_ratio: float,
    diag: dict[str, Any],
    points: dict[str, list[float]],
    dark: bool,
) -> None:
    width = int(diag.get("width", 1376))
    height = int(diag.get("height", 768))
    bx = float(diag.get("boardX", width / 2.0))
    by = float(diag["boardY"])
    bh = float(diag["boardH"])
    board_w = round(bh * bw_ratio, 1)

    svg_underlay = build_svg_underlay(diag, points, bx, by, bh, bw_ratio, dark)
    cards_html, leaders_js = build_cards_and_leaders(diag, points, bx, by, bh, bw_ratio, dark)

    bg_css = (
        "radial-gradient(ellipse at 50% 45%, #1c2638 0%, #141b27 72%, #111722 100%)"
        if dark
        else "radial-gradient(ellipse at 50% 45%, #f6f9fd 0%, #eef3f9 75%, #eaeff7 100%)"
    )
    html = f"""<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  html, body {{
    width: {width}px;
    height: {height}px;
    overflow: hidden;
    background: {bg_css};
    font-family: "Inter", "Plus Jakarta Sans", "DejaVu Sans", -apple-system, sans-serif;
    -webkit-font-smoothing: antialiased;
  }}
  .canvas {{ position: relative; width: {width}px; height: {height}px; }}
  .board-img {{
    position: absolute;
    left: {bx - board_w / 2:.1f}px;
    top: {by:.1f}px;
    width: {board_w:.1f}px;
    height: {bh:.1f}px;
    filter: {"drop-shadow(0 14px 28px rgba(0,0,0,0.55))" if dark else "drop-shadow(0 12px 24px rgba(15,23,42,0.16))"};
    z-index: 2;
  }}
  .pill {{
    position: absolute;
    transform: translate(-50%, -50%);
    padding: 14px 28px;
    border-radius: 999px;
    text-align: center;
    z-index: 3;
    background: {"rgba(23, 31, 46, 0.94)" if dark else "rgba(255, 255, 255, 0.96)"};
    border: 2px solid {"#4b5870" if dark else "#94a3b8"};
    box-shadow: {"0 10px 26px rgba(0,0,0,0.42)" if dark else "0 8px 22px rgba(15,23,42,0.08)"};
    white-space: nowrap;
  }}
  .pill.is-muted {{
    background: {"rgba(38, 48, 66, 0.92)" if dark else "#cbd5e1"};
    border-color: {"#475569" if dark else "#cbd5e1"};
  }}
  .pill.is-blue {{
    border: 3px solid #2563eb;
    box-shadow: {"0 0 22px rgba(59,130,246,0.34), 0 10px 26px rgba(0,0,0,0.42)" if dark else "0 6px 20px rgba(37,99,235,0.18)"};
  }}
  .pill.is-rgb {{
    border: 2.5px solid {"#22c55e" if dark else "#10b981"};
    box-shadow: {"0 0 22px rgba(34,197,94,0.32), 0 10px 26px rgba(0,0,0,0.42)" if dark else "0 6px 20px rgba(16,185,129,0.20)"};
  }}
  .pill.is-amber {{
    border: 2.5px solid #f59e0b;
    box-shadow: {"0 0 20px rgba(245,158,11,0.28), 0 10px 26px rgba(0,0,0,0.42)" if dark else "0 6px 18px rgba(245,158,11,0.18)"};
  }}
  .pill h4 {{
    font-size: 24px;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: {"#f1f5f9" if dark else "#0f172a"};
    margin-bottom: 3px;
  }}
  .pill p {{
    font-size: 16px;
    font-weight: 500;
    color: {"#cbd5e1" if dark else "#334155"};
  }}
  .overlay-svg {{
    position: absolute;
    inset: 0;
    width: {width}px;
    height: {height}px;
    z-index: 5;
    pointer-events: none;
  }}
</style>
</head>
<body>
  <div class="canvas">
    <img class="board-img" src="{board_uri}" alt="" />
    {cards_html}
    <svg id="svg" class="overlay-svg" viewBox="0 0 {width} {height}" fill="none">
      <defs>
        <marker id="arr" viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
          <path d="M 1 1.2 L 8.8 5 L 1 8.8 z" fill="{"#94a3b8" if dark else "#526071"}" />
        </marker>
        <marker id="arr-blue" viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
          <path d="M 1 1.2 L 8.8 5 L 1 8.8 z" fill="#3b82f6" />
        </marker>
        <marker id="arr-rgb" viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
          <path d="M 1 1.2 L 8.8 5 L 1 8.8 z" fill="#10b981" />
        </marker>
        <marker id="arr-amber" viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
          <path d="M 1 1.2 L 8.8 5 L 1 8.8 z" fill="#f59e0b" />
        </marker>
      </defs>
      {svg_underlay}
      <g id="leaders"></g>
    </svg>
  </div>
  <script>
    const ns = "http://www.w3.org/2000/svg";
    const g = document.getElementById("leaders");
    function addLeader(pillId, side, elbowX, elbowY, tx, ty, color, marker) {{
      const r = document.getElementById(pillId).getBoundingClientRect();
      let sx = r.left + r.width / 2, sy = r.top + r.height / 2;
      if (side === "right") sx = r.right;
      else if (side === "left") sx = r.left;
      else if (side === "top") sy = r.top;
      else if (side === "bottom") sy = r.bottom;
      const p = document.createElementNS(ns, "path");
      const ex = elbowX === null ? sx : elbowX;
      const ey = elbowY === null ? sy : elbowY;
      p.setAttribute("d", `M ${{sx.toFixed(1)}} ${{sy.toFixed(1)}} L ${{ex.toFixed(1)}} ${{ey.toFixed(1)}} L ${{tx.toFixed(1)}} ${{ty.toFixed(1)}}`);
      p.setAttribute("stroke", color);
      p.setAttribute("stroke-width", "2.3");
      p.setAttribute("stroke-linejoin", "round");
      p.setAttribute("marker-end", `url(#${{marker}})`);
      g.appendChild(p);
      const c = document.createElementNS(ns, "circle");
      c.setAttribute("cx", sx.toFixed(1));
      c.setAttribute("cy", sy.toFixed(1));
      c.setAttribute("r", "5.5");
      c.setAttribute("fill", color);
      g.appendChild(c);
    }}
    {leaders_js}
  </script>
</body>
</html>"""

    html_path = tmp_dir / "diag.html"
    png_path = tmp_dir / "diag.png"
    html_path.write_text(html, encoding="utf-8")

    subprocess.run(
        [
            chrome_bin,
            "--headless=new",
            "--use-gl=angle",
            "--use-angle=swiftshader",
            "--no-sandbox",
            "--hide-scrollbars",
            f"--window-size={width},{height}",
            f"--screenshot={png_path}",
            f"file://{html_path}",
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    im = Image.open(png_path).convert("RGB")
    if im.size != (width, height):
        im = im.crop((0, 0, width, height))
    out_jpg.parent.mkdir(parents=True, exist_ok=True)
    im.save(out_jpg, format="JPEG", quality=93, optimize=True)
    print(f"Wrote {out_jpg}")


def main() -> None:
    repo_root = Path(__file__).resolve().parents[4]
    ap = argparse.ArgumentParser(description="Render matched Light + Dark hardware callout diagrams from JSON spec.")
    ap.add_argument("--spec", required=True, help="Path to board diagram JSON spec")
    ap.add_argument(
        "--out-dir",
        default=str(repo_root / "docs-site" / "static" / "images"),
        help="Output directory for <slug>-*.jpg images",
    )
    ap.add_argument(
        "--allow-internal-tokens",
        action="store_true",
        help="Bypass GPIO/WS2812/.bin copy guardrail check (not recommended)",
    )
    args = ap.parse_args()

    spec_path = Path(args.spec).resolve()
    spec = json.loads(spec_path.read_text(encoding="utf-8"))
    if not args.allow_internal_tokens:
        validate_spec_copy(spec)

    slug = spec["slug"]
    points = spec["points"]
    board_uri, bw, bh = load_cutout_from_spec(spec, spec_path.parent)
    bw_ratio = bw / bh
    chrome_bin = find_chrome_binary()
    out_dir = Path(args.out_dir).resolve()

    with tempfile.TemporaryDirectory(prefix="slaprf-board-diag-") as tmp:
        tmp_dir = Path(tmp)
        for diag in spec["diagrams"]:
            dname = diag["name"]
            for dark in (False, True):
                suffix = "-dark" if dark else ""
                out_jpg = out_dir / f"{slug}-{dname}{suffix}.jpg"
                render_single_diagram(chrome_bin, tmp_dir, out_jpg, board_uri, bw_ratio, diag, points, dark)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        sys.exit(1)
