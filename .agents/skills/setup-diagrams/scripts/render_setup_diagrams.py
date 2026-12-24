#!/usr/bin/env python3
"""
Declarative Light + Dark setup mode illustration renderer for SlapRF documentation (`docs-site/static/images/`).

Two-layer architecture (zero iterative diffusion degradation):
  1. Layer 1 — Clean, unannotated 4:3 isometric base scenes (`.agents/skills/setup-diagrams/assets/*.webp`),
     containing ONLY the physical artwork (person, table, devices, gate, drone, boards) with ZERO baked-in text,
     callout boxes, or pointer arrows.
  2. Layer 2 — Deterministic headless-Chrome HTML/CSS + SVG overlay renderer (`render_setup_diagrams.py`),
     reading `.agents/skills/setup-diagrams/specs/setup_diagrams.json` to render 100% consistent title banners,
     callout pills, curved tapered comic-technical cyan ribbon arrows, and optional vector Wi-Fi signal arcs
     into matched Light (`slaprf-setup-*.jpg`) and Dark (`slaprf-setup-*-dark.jpg`) `1200x896` JPEGs.

Usage:
  python3 .agents/skills/setup-diagrams/scripts/render_setup_diagrams.py \
    --spec .agents/skills/setup-diagrams/specs/setup_diagrams.json \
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

from PIL import Image, ImageChops

BANNED_CALLOUT_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\(\s*wireless\s*\)", re.I), "redundant '(wireless)' label on a wireless protocol"),
    (re.compile(r"no\s+router\s+needed", re.I), "out-of-context 'No Router Needed' prose (label what IS in the scene)"),
    (re.compile(r"keeps\s+internet\s+active", re.I), "out-of-context 'Keeps Internet Active' prose on a router"),
    (re.compile(r"phone,\s*tablet,\s*or\s*laptop", re.I), "redundant device list under SLAPRF APP"),
    (re.compile(r"\bGPIO\s*\d+\b", re.I), "internal GPIO pin number"),
    (re.compile(r"\bWS2812\w*\b", re.I), "internal WS2812 LED part number"),
    (re.compile(r"\.bin\b", re.I), "raw .bin filename"),
    (re.compile(r"\bcourse\b", re.I), "'course' terminology (use 'track')"),
    (re.compile(r"—"), "em-dash character"),
]


def find_chrome_binary() -> str:
    for candidate in (
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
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
        dname = diag.get("outputSlug", "<unnamed>")
        banner = str(diag.get("banner", ""))
        for pat, reason in BANNED_CALLOUT_PATTERNS:
            if pat.search(banner):
                errors.append(f"  - diagram '{dname}' banner={banner!r}: contains {reason}")
        for callout in diag.get("callouts", []):
            cid = callout.get("id", "<callout>")
            for field in ("title", "titleLine2", "subtitle"):
                val = str(callout.get(field, ""))
                for pat, reason in BANNED_CALLOUT_PATTERNS:
                    if pat.search(val):
                        errors.append(f"  - diagram '{dname}' callout '{cid}' {field}={val!r}: contains {reason}")
    if errors:
        raise ValueError(
            "Setup diagram callout copy failed SlapRF visual clarity guardrails:\n" + "\n".join(errors)
        )


def render_single_diagram(
    chrome_bin: str,
    tmp_dir: Path,
    out_jpg: Path,
    bg_path: Path,
    diag: dict[str, Any],
    dark: bool,
    debug_grid: bool = False,
) -> None:
    width = int(diag.get("width", 1200))
    height = int(diag.get("height", 896))
    banner_text = html_lib.escape(str(diag.get("banner", "")))
    bg_uri = bg_path.resolve().as_uri()

    cards_html: list[str] = []
    if banner_text:
        bx = float(diag.get("bannerX", 0.5)) * width
        by = float(diag.get("bannerY", 0.064)) * height
        cards_html.append(
            f'<div id="__banner" class="banner-pill" style="left:{bx:.1f}px;top:{by:.1f}px;">{banner_text}</div>'
        )

    for c in diag.get("callouts", []):
        cid = html_lib.escape(str(c["id"]))
        cx = float(c["x"]) * width
        cy = float(c["y"]) * height
        variant = str(c.get("variant", "card"))
        t1 = html_lib.escape(str(c.get("title", "")))
        t2 = html_lib.escape(str(c.get("titleLine2", "")))
        sub = html_lib.escape(str(c.get("subtitle", "")))
        inner = f"<h4>{t1}</h4>"
        if t2:
            inner += f"<h4>{t2}</h4>"
        if sub:
            inner += f"<p>{sub}</p>"
        cls = "callout-float" if variant == "float" else "callout-pill"
        cards_html.append(
            f'<div id="{cid}" class="{cls}" style="left:{cx:.1f}px;top:{cy:.1f}px;">{inner}</div>'
        )

    arrows_json = json.dumps(diag.get("arrows", []))
    arcs_json = json.dumps(diag.get("wifiArcs", []))

    grid_html = ""
    if debug_grid:
        lines = []
        for gx in range(0, width + 1, 60):
            nx = gx / width
            lines.append(
                f'<line x1="{gx}" y1="0" x2="{gx}" y2="{height}" stroke="rgba(255,70,70,0.42)" stroke-width="1"/>'
                f'<text x="{gx + 3}" y="14" fill="#ff8080" font-size="11" font-family="monospace">{nx:.2f}</text>'
            )
        for gy in range(0, height + 1, 60):
            ny = gy / height
            lines.append(
                f'<line x1="0" y1="{gy}" x2="{width}" y2="{gy}" stroke="rgba(255,70,70,0.42)" stroke-width="1"/>'
                f'<text x="3" y="{gy + 12}" fill="#ff8080" font-size="11" font-family="monospace">{ny:.2f}</text>'
            )
        grid_html = f'<svg class="debug-grid" viewBox="0 0 {width} {height}">{"".join(lines)}</svg>'

    pill_bg = "rgba(22, 26, 37, 0.96)" if dark else "rgba(213, 215, 221, 0.96)"
    pill_border = "#384150" if dark else "#bfc5cf"
    pill_shadow = (
        "0 6px 18px rgba(0, 0, 0, 0.45)"
        if dark
        else "0 5px 14px rgba(15, 23, 42, 0.09)"
    )
    text_main = "#e8ecf2" if dark else "#10151f"
    text_sub = "#d5dce6" if dark else "#1f2836"
    float_shadow = (
        "0 2px 6px rgba(0,0,0,0.92), 0 0 3px rgba(0,0,0,0.96)"
        if dark
        else "0 1px 5px rgba(255,255,255,0.96), 0 0 3px rgba(255,255,255,0.98)"
    )
    arrow_fill_hi = "#a7cae2" if dark else "#aed2ea"
    arrow_fill_lo = "#93b9d4" if dark else "#9bc4e0"
    arrow_stroke = "#070d18" if dark else "#0b111c"
    arc_color = "#86bdd8" if dark else "#499ec2"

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
    background: transparent;
    font-family: "Ubuntu Sans", "Inter", "Plus Jakarta Sans", "Noto Sans", "DejaVu Sans", sans-serif;
    -webkit-font-smoothing: antialiased;
  }}
  .canvas {{
    position: relative;
    width: {width}px;
    height: {height}px;
    background: transparent;
  }}
  .scene-bg {{
    position: absolute;
    inset: 0;
    width: {width}px;
    height: {height}px;
    object-fit: cover;
    z-index: 1;
  }}
  .svg-under {{
    position: absolute;
    inset: 0;
    width: {width}px;
    height: {height}px;
    z-index: 3;
    pointer-events: none;
  }}
  .svg-over {{
    position: absolute;
    inset: 0;
    width: {width}px;
    height: {height}px;
    z-index: 6;
    pointer-events: none;
  }}
  .banner-pill {{
    position: absolute;
    transform: translate(-50%, -50%);
    padding: 13px 34px;
    border-radius: 14px;
    background: {pill_bg};
    border: 1.8px solid {pill_border};
    box-shadow: {pill_shadow};
    color: {text_main};
    font-size: 31px;
    font-weight: 780;
    letter-spacing: 0.01em;
    white-space: nowrap;
    z-index: 5;
  }}
  .callout-pill {{
    position: absolute;
    transform: translate(-50%, -50%);
    padding: 11px 22px;
    border-radius: 13px;
    background: {pill_bg};
    border: 1.7px solid {pill_border};
    box-shadow: {pill_shadow};
    text-align: center;
    white-space: nowrap;
    z-index: 5;
  }}
  .callout-pill h4 {{
    font-size: 23.5px;
    font-weight: 760;
    line-height: 1.18;
    letter-spacing: 0.005em;
    color: {text_main};
  }}
  .callout-pill p {{
    margin-top: 3px;
    font-size: 18.5px;
    font-weight: 560;
    line-height: 1.18;
    color: {text_sub};
  }}
  .callout-float {{
    position: absolute;
    transform: translate(-50%, -50%);
    text-align: center;
    white-space: nowrap;
    z-index: 5;
    text-shadow: {float_shadow};
  }}
  .callout-float h4 {{
    font-size: 21.5px;
    font-weight: 740;
    line-height: 1.18;
    color: {text_main};
  }}
  .callout-float p {{
    margin-top: 2px;
    font-size: 18.5px;
    font-weight: 580;
    line-height: 1.18;
    color: {text_sub};
  }}
  .debug-grid {{
    position: absolute;
    inset: 0;
    width: {width}px;
    height: {height}px;
    z-index: 20;
    pointer-events: none;
  }}
</style>
</head>
<body>
  <div class="canvas">
    <svg id="svg-under" class="svg-under" viewBox="0 0 {width} {height}" fill="none" shape-rendering="geometricPrecision">
      <defs>
        <linearGradient id="arrow-grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="{arrow_fill_hi}" />
          <stop offset="100%" stop-color="{arrow_fill_lo}" />
        </linearGradient>
        <filter id="arrow-shadow" x="-15%" y="-15%" width="130%" height="130%">
          <feDropShadow dx="0" dy="2" stdDeviation="2.2" flood-color="#000000" flood-opacity="{('0.42' if dark else '0.18')}" />
        </filter>
      </defs>
    </svg>
    {"".join(cards_html)}
    <svg id="svg-over" class="svg-over" viewBox="0 0 {width} {height}" fill="none" shape-rendering="geometricPrecision"></svg>
    {grid_html}
  </div>
  <script>
    const W = {width}, H = {height};
    const ARROW_STROKE = "{arrow_stroke}";
    const ARC_COLOR = "{arc_color}";
    const ARROWS = {arrows_json};
    const ARCS = {arcs_json};
    const ns = "http://www.w3.org/2000/svg";
    const svgUnder = document.getElementById("svg-under");
    const svgOver = document.getElementById("svg-over");

    function anchorOnPill(pillId, side, offsetPx) {{
      const el = document.getElementById(pillId);
      if (!el) throw new Error("Missing callout id: " + pillId);
      const r = el.getBoundingClientRect();
      const off = offsetPx || 0;
      const tuck = 5; // tuck pinched tail slightly underneath pill border
      if (side === "left") return [r.left + tuck, r.top + r.height / 2 + off];
      if (side === "right") return [r.right - tuck, r.top + r.height / 2 + off];
      if (side === "top") return [r.left + r.width / 2 + off, r.top + tuck];
      if (side === "bottom") return [r.left + r.width / 2 + off, r.bottom - tuck];
      return [r.left + r.width / 2, r.top + r.height / 2];
    }}

    function qBez(p0, p1, p2, t) {{
      const u = 1 - t;
      return [
        u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
        u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
      ];
    }}

    function qBezTan(p0, p1, p2, t) {{
      const dx = 2 * (1 - t) * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]);
      const dy = 2 * (1 - t) * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]);
      const len = Math.hypot(dx, dy) || 1;
      return [dx / len, dy / len];
    }}

    function buildCurvedRibbonPath(p0, p2, opts) {{
      const bend = opts.bend || 0;
      const mx = (p0[0] + p2[0]) / 2;
      const my = (p0[1] + p2[1]) / 2;
      const dx = p2[0] - p0[0];
      const dy = p2[1] - p0[1];
      const dist = Math.hypot(dx, dy) || 1;
      const nx = -dy / dist;
      const ny = dx / dist;
      const p1 = [mx + nx * bend, my + ny * bend];

      const N = 240;
      const pts = [];
      const tans = [];
      const cum = [0];
      for (let i = 0; i <= N; i++) {{
        const t = i / N;
        pts.push(qBez(p0, p1, p2, t));
        tans.push(qBezTan(p0, p1, p2, t));
        if (i > 0) {{
          cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
        }}
      }}
      const totalLen = cum[N] || 1;
      const twoWay = Boolean(opts.twoWay);
      const fromPill = Boolean(opts.fromCallout);
      const rawHeadLen = opts.headLen || (twoWay ? 29 : 22);
      const effHeadLen = Math.min(rawHeadLen, totalLen * (twoWay ? 0.33 : 0.36));
      const headScale = effHeadLen / rawHeadLen;
      const headHalfW = ((opts.headWidth || (twoWay ? 31 : 24)) * Math.max(0.80, headScale)) / 2;
      const barbBack = (opts.barbBack !== undefined ? opts.barbBack : (twoWay ? 3.8 : 3.2)) * headScale;
      const startW = opts.startWidth !== undefined ? opts.startWidth : (twoWay ? 11.5 : (fromPill ? 2.4 : 1.5));
      const endW = opts.endWidth !== undefined ? opts.endWidth : (twoWay ? 11.5 : 12.6);
      const midW = opts.midWidth !== undefined ? opts.midWidth : (twoWay ? 20.0 : (startW + endW) / 2);

      const sStart = twoWay ? effHeadLen : 0;
      const sEnd = Math.max(sStart + 2, totalLen - effHeadLen);

      let iStart = 0;
      while (iStart < N && cum[iStart] < sStart) iStart++;
      let iEnd = N;
      while (iEnd > iStart + 1 && cum[iEnd] > sEnd) iEnd--;

      const leftPts = [];
      const rightPts = [];
      for (let i = iStart; i <= iEnd; i++) {{
        const frac = (cum[i] - cum[iStart]) / Math.max(1, cum[iEnd] - cum[iStart]);
        let hw;
        if (twoWay) {{
          // Swell fuller in the middle and taper smoothly narrower toward both arrowheads
          const endNow = startW + (endW - startW) * frac;
          hw = (endNow + (midW - endNow) * Math.sin(Math.PI * frac)) / 2;
        }} else {{
          // Pinched tail opening smoothly toward the arrowhead
          hw = (startW + (endW - startW) * Math.pow(frac, 0.88)) / 2;
        }}
        const tx = tans[i][0], ty = tans[i][1];
        const px = -ty, py = tx;
        leftPts.push([pts[i][0] + px * hw, pts[i][1] + py * hw]);
        rightPts.push([pts[i][0] - px * hw, pts[i][1] - py * hw]);
      }}
      if (leftPts.length < 2) return "";

      // End arrowhead centered strictly on actual spine neck pts[iEnd] -> p2
      const neckPt = pts[iEnd];
      const hdx = p2[0] - neckPt[0];
      const hdy = p2[1] - neckPt[1];
      const hlen = Math.hypot(hdx, hdy) || 1;
      const headDir = [hdx / hlen, hdy / hlen];
      let endPerp = [-headDir[1], headDir[0]];
      const spinePerpEnd = [-tans[iEnd][1], tans[iEnd][0]];
      if (endPerp[0] * spinePerpEnd[0] + endPerp[1] * spinePerpEnd[1] < 0) {{
        endPerp = [-endPerp[0], -endPerp[1]];
      }}
      const barbL = [
        neckPt[0] - headDir[0] * barbBack + endPerp[0] * headHalfW,
        neckPt[1] - headDir[1] * barbBack + endPerp[1] * headHalfW,
      ];
      const barbR = [
        neckPt[0] - headDir[0] * barbBack - endPerp[0] * headHalfW,
        neckPt[1] - headDir[1] * barbBack - endPerp[1] * headHalfW,
      ];

      const poly = [];
      if (twoWay) {{
        const stNeck = pts[iStart];
        const sdx = p0[0] - stNeck[0];
        const sdy = p0[1] - stNeck[1];
        const slen = Math.hypot(sdx, sdy) || 1;
        const stDir = [sdx / slen, sdy / slen]; // points toward p0
        let stPerp = [-stDir[1], stDir[0]];
        const spinePerpStart = [-tans[iStart][1], tans[iStart][0]];
        if (stPerp[0] * spinePerpStart[0] + stPerp[1] * spinePerpStart[1] < 0) {{
          stPerp = [-stPerp[0], -stPerp[1]];
        }}
        const stBarbL = [
          stNeck[0] - stDir[0] * barbBack + stPerp[0] * headHalfW,
          stNeck[1] - stDir[1] * barbBack + stPerp[1] * headHalfW,
        ];
        const stBarbR = [
          stNeck[0] - stDir[0] * barbBack - stPerp[0] * headHalfW,
          stNeck[1] - stDir[1] * barbBack - stPerp[1] * headHalfW,
        ];
        poly.push(p0, stBarbL, ...leftPts, barbL, p2, barbR, ...rightPts.reverse(), stBarbR);
      }} else {{
        poly.push(...leftPts, barbL, p2, barbR, ...rightPts.reverse());
      }}

      return "M " + poly.map((p) => p[0].toFixed(2) + " " + p[1].toFixed(2)).join(" L ") + " Z";
    }}

    for (const a of ARROWS) {{
      let p0;
      if (a.fromCallout) {{
        p0 = anchorOnPill(a.fromCallout, a.fromSide || "bottom", a.fromOffset || 0);
      }} else {{
        p0 = [a.from[0] * W, a.from[1] * H];
      }}
      const p2 = [a.to[0] * W, a.to[1] * H];
      const targetSvg = a.layer === "over" ? svgOver : svgUnder;

      if (a.kind === "pin") {{
        const line = document.createElementNS(ns, "line");
        line.setAttribute("x1", p0[0].toFixed(1));
        line.setAttribute("y1", p0[1].toFixed(1));
        line.setAttribute("x2", p2[0].toFixed(1));
        line.setAttribute("y2", p2[1].toFixed(1));
        line.setAttribute("stroke", "{('#8fa0b8' if dark else '#5a687c')}");
        line.setAttribute("stroke-width", "2.4");
        targetSvg.appendChild(line);
        const dot = document.createElementNS(ns, "circle");
        dot.setAttribute("cx", p2[0].toFixed(1));
        dot.setAttribute("cy", p2[1].toFixed(1));
        dot.setAttribute("r", "4.8");
        dot.setAttribute("fill", "{('#a6d9eb' if dark else '#5a687c')}");
        targetSvg.appendChild(dot);
        continue;
      }}

      const d = buildCurvedRibbonPath(p0, p2, a);
      if (!d) continue;
      const path = document.createElementNS(ns, "path");
      path.setAttribute("d", d);
      path.setAttribute("fill", "url(#arrow-grad)");
      path.setAttribute("stroke", ARROW_STROKE);
      path.setAttribute("stroke-width", "4.5");
      path.setAttribute("paint-order", "stroke fill");
      path.setAttribute("stroke-linejoin", "round");
      path.setAttribute("stroke-linecap", "round");
      targetSvg.appendChild(path);
    }}

    for (const arc of ARCS) {{
      const cx = arc.x * W;
      const cy = arc.y * H;
      const deg = arc.angleDeg !== undefined ? arc.angleDeg : -90;
      const span = arc.spanDeg || 68;
      const count = arc.count || 3;
      const baseR = arc.r0 || 14;
      const stepR = arc.rStep || 11;
      for (let i = 0; i < count; i++) {{
        const r = baseR + i * stepR;
        const a0 = ((deg - span / 2) * Math.PI) / 180;
        const a1 = ((deg + span / 2) * Math.PI) / 180;
        const x0 = cx + r * Math.cos(a0);
        const y0 = cy + r * Math.sin(a0);
        const x1 = cx + r * Math.cos(a1);
        const y1 = cy + r * Math.sin(a1);
        const p = document.createElementNS(ns, "path");
        p.setAttribute("d", `M ${{x0.toFixed(1)}} ${{y0.toFixed(1)}} A ${{r}} ${{r}} 0 0 1 ${{x1.toFixed(1)}} ${{y1.toFixed(1)}}`);
        p.setAttribute("stroke", ARC_COLOR);
        p.setAttribute("stroke-width", "3.4");
        p.setAttribute("stroke-linecap", "round");
        p.setAttribute("opacity", (0.92 - i * 0.18).toFixed(2));
        svgUnder.appendChild(p);
      }}
    }}

    // Automated DOM bounding-box overlap & canvas-clip guardrail
    const boxes = Array.from(document.querySelectorAll(".banner-pill, .callout-pill, .callout-float")).map((el) => ({{
      id: el.id,
      r: el.getBoundingClientRect(),
    }}));
    const layoutErrors = [];
    for (const b of boxes) {{
      if (b.r.left < 8 || b.r.top < 8 || b.r.right > W - 8 || b.r.bottom > H - 8) {{
        layoutErrors.push(`out-of-bounds: ${{b.id}} [${{b.r.left.toFixed(0)}},${{b.r.top.toFixed(0)}}..${{b.r.right.toFixed(0)}},${{b.r.bottom.toFixed(0)}}]`);
      }}
    }}
    for (let i = 0; i < boxes.length; i++) {{
      for (let j = i + 1; j < boxes.length; j++) {{
        const a = boxes[i].r, b = boxes[j].r;
        const pad = 8;
        if (!(a.right + pad < b.left || b.right + pad < a.left || a.bottom + pad < b.top || b.bottom + pad < a.top)) {{
          layoutErrors.push(`overlap: ${{boxes[i].id}} <-> ${{boxes[j].id}}`);
        }}
      }}
    }}
    if (layoutErrors.length > 0) {{
      const sentinel = document.createElement("div");
      sentinel.style.cssText = "position:fixed;left:0;top:0;width:8px;height:8px;background:#ff00ff;z-index:9999;";
      document.body.appendChild(sentinel);
      const msg = document.createElement("div");
      msg.style.cssText = "position:fixed;left:12px;top:12px;background:#ff00ff;color:#000;font:700 14px monospace;padding:6px 10px;z-index:9999;";
      msg.textContent = layoutErrors.join(" | ");
      document.body.appendChild(msg);
    }}
  </script>
</body>
</html>"""

    html_path = tmp_dir / f"{out_jpg.stem}.html"
    png_path = tmp_dir / f"{out_jpg.stem}.png"
    html_path.write_text(html, encoding="utf-8")

    scale = 4
    out_w = int(round(width * 1.5))   # 1800x1344 Retina output (2.25x pixel density vs 1200x896)
    out_h = int(round(height * 1.5))
    subprocess.run(
        [
            chrome_bin,
            "--headless=new",
            "--default-background-color=00000000",
            f"--force-device-scale-factor={scale}",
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
    ov_hi = Image.open(png_path).convert("RGBA")
    target_hi = (width * scale, height * scale)
    if ov_hi.size != target_hi:
        ov_hi = ov_hi.crop((0, 0, target_hi[0], target_hi[1]))
    r0, g0, b0, a0 = ov_hi.getpixel((2 * scale, 2 * scale))
    if a0 > 240 and r0 > 245 and g0 < 15 and b0 > 245:
        err_preview = tmp_dir.parent / f"LAYOUT_ERR_{out_jpg.name}"
        ov_hi.convert("RGB").save(err_preview, format="JPEG", quality=90)
        raise RuntimeError(f"Layout collision or out-of-bounds callout detected in {out_jpg.name} (see {err_preview})")

    # Premultiplied-alpha 4x -> 1.5x Lanczos downsample so Retina vector edges have zero stair-stepping
    r_hi, g_hi, b_hi, a_hi = ov_hi.split()
    r_pm = ImageChops.multiply(r_hi, a_hi).resize((out_w, out_h), Image.Resampling.LANCZOS)
    g_pm = ImageChops.multiply(g_hi, a_hi).resize((out_w, out_h), Image.Resampling.LANCZOS)
    b_pm = ImageChops.multiply(b_hi, a_hi).resize((out_w, out_h), Image.Resampling.LANCZOS)
    a_lo = a_hi.resize((out_w, out_h), Image.Resampling.LANCZOS)
    inv_a = ImageChops.invert(a_lo)

    base_im = Image.open(bg_path).convert("RGB")
    if base_im.size != (out_w, out_h):
        base_im = base_im.resize((out_w, out_h), Image.Resampling.LANCZOS)
    br, bg_ch, bb = base_im.split()
    out_r = ImageChops.add(r_pm, ImageChops.multiply(br, inv_a))
    out_g = ImageChops.add(g_pm, ImageChops.multiply(bg_ch, inv_a))
    out_b = ImageChops.add(b_pm, ImageChops.multiply(bb, inv_a))
    im = Image.merge("RGB", (out_r, out_g, out_b))
    out_jpg.parent.mkdir(parents=True, exist_ok=True)
    im.save(out_jpg, format="JPEG", quality=93, subsampling=0, optimize=True)
    print(f"Wrote {out_jpg}")


def main() -> None:
    repo_root = Path(__file__).resolve().parents[4]
    ap = argparse.ArgumentParser(description="Render matched Light + Dark SlapRF setup mode diagrams from JSON spec.")
    ap.add_argument(
        "--spec",
        default=str(repo_root / ".agents" / "skills" / "setup-diagrams" / "specs" / "setup_diagrams.json"),
        help="Path to setup_diagrams.json spec",
    )
    ap.add_argument(
        "--out-dir",
        default=str(repo_root / "docs-site" / "static" / "images"),
        help="Output directory for slaprf-setup-*.jpg images",
    )
    ap.add_argument(
        "--only",
        default="",
        help="Optional comma-separated outputSlug filter (e.g. 'slaprf-setup-wifi-ap,slaprf-setup-wifi-sta')",
    )
    ap.add_argument(
        "--debug-grid",
        action="store_true",
        help="Overlay normalized [0.00..1.00] coordinate grid lines for tuning callout/arrow coordinates",
    )
    args = ap.parse_args()

    spec_path = Path(args.spec).resolve()
    spec = json.loads(spec_path.read_text(encoding="utf-8"))
    validate_spec_copy(spec)

    assets_dir = (spec_path.parent.parent / "assets").resolve()
    scenes: dict[str, dict[str, str]] = spec["scenes"]
    only_set = {s.strip() for s in args.only.split(",") if s.strip()}

    chrome_bin = find_chrome_binary()
    out_dir = Path(args.out_dir).resolve()

    with tempfile.TemporaryDirectory(prefix="slaprf-setup-diag-") as tmp:
        tmp_dir = Path(tmp)
        for diag in spec["diagrams"]:
            slug = diag["outputSlug"]
            if only_set and slug not in only_set:
                continue
            scene_id = diag["scene"]
            if scene_id not in scenes:
                raise KeyError(f"Unknown scene '{scene_id}' in diagram '{slug}'")
            for dark in (False, True):
                theme_key = "dark" if dark else "light"
                bg_rel = scenes[scene_id][theme_key]
                bg_path = (assets_dir / bg_rel).resolve()
                if not bg_path.is_file():
                    raise FileNotFoundError(f"Missing clean base scene asset: {bg_path}")
                suffix = "-dark" if dark else ""
                out_jpg = out_dir / f"{slug}{suffix}.jpg"
                render_single_diagram(
                    chrome_bin,
                    tmp_dir,
                    out_jpg,
                    bg_path,
                    diag,
                    dark=dark,
                    debug_grid=args.debug_grid,
                )


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        sys.exit(1)
