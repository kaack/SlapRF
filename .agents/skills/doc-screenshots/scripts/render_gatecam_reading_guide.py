#!/usr/bin/env python3
"""Deterministically render 2x Retina Light & Dark GateCam reading-guide diagrams from source data.

Reads Dataset #1 (`2026-12-06-indoor-tinywhoop-usb-240fps.zip`) from `benchmarks/remote_runs.json`
(cached in `~/.cache/slaprf-gatecam/`), builds vector HTML + SVG directly from `gatecam-report.json`
(`Pass #3`, frame `75`) and the original archive JPEG frame, renders via headless Chromium at 2x
Retina (`--force-device-scale-factor=2`), and writes lossless-chroma (`4:4:4`) JPEGs to:
  - `docs-site/static/images/gatecam-reading-guide.jpg`
  - `docs-site/static/images/gatecam-reading-guide-dark.jpg`

Because every run renders fresh from vector SVG + the original camera frame inside the `.zip` bundle,
editing labels, colors, or geometry never re-compresses or degrades previous output images.
"""

import base64
import json
import math
import subprocess
import tempfile
import urllib.request
import zipfile
from pathlib import Path
from PIL import Image

REPO = Path(__file__).resolve().parents[4]
REMOTE_RUNS = REPO / "benchmarks/remote_runs.json"
CACHE_DIR = Path.home() / ".cache/slaprf-gatecam"
TARGET_BUNDLE = "2026-12-06-indoor-tinywhoop-usb-240fps.zip"
OUT_LIGHT = REPO / "docs-site/static/images/gatecam-reading-guide.jpg"
OUT_DARK = REPO / "docs-site/static/images/gatecam-reading-guide-dark.jpg"


def ensure_bundle() -> Path:
    local_bench = REPO / "benchmarks" / TARGET_BUNDLE
    if local_bench.exists():
        return local_bench
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cached = CACHE_DIR / TARGET_BUNDLE
    if cached.exists() and cached.stat().st_size > 0:
        return cached
    runs = json.loads(REMOTE_RUNS.read_text(encoding="utf-8"))
    entry = next((r for r in runs if r.get("file") == TARGET_BUNDLE), None)
    if not entry:
        raise RuntimeError(f"{TARGET_BUNDLE} not found in {REMOTE_RUNS}")
    print(f"Downloading {entry['src']} -> {cached}...")
    urllib.request.urlretrieve(entry["src"], cached)
    return cached


def find_chrome() -> str:
    root = Path.home() / ".cache/ms-playwright"
    for d in sorted(root.glob("chromium_headless_shell-*"), reverse=True):
        cand = d / "chrome-headless-shell-linux64/chrome-headless-shell"
        if cand.exists():
            return str(cand)
    for d in sorted(root.glob("chromium-*"), reverse=True):
        cand = d / "chrome-linux64/chrome"
        if cand.exists():
            return str(cand)
    raise RuntimeError("No Playwright Chromium found (run `playwright install chromium`)")


def interp_rssi(trace, rel_ms: float) -> float:
    if rel_ms <= trace[0]["relMs"]:
        return trace[0]["rssiDbm"]
    if rel_ms >= trace[-1]["relMs"]:
        return trace[-1]["rssiDbm"]
    for a, b in zip(trace, trace[1:]):
        if a["relMs"] <= rel_ms <= b["relMs"]:
            dt = b["relMs"] - a["relMs"]
            if dt <= 1e-3:
                return a["rssiDbm"]
            return a["rssiDbm"] + ((rel_ms - a["relMs"]) / dt) * (b["rssiDbm"] - a["rssiDbm"])
    return trace[-1]["rssiDbm"]


def build_html(mode: str, pass_obj: dict, frame_obj: dict, jpg_b64: str) -> str:
    is_dark = mode == "dark"

    bg_outer = "#0f172a" if is_dark else "#f8fafc"
    card_bg = "#131b2e" if is_dark else "#ffffff"
    card_border = "#24324a" if is_dark else "#dce4ef"
    chart_bg = "#0c1220" if is_dark else "#f8fafc"
    text_strong = "#f1f5f9" if is_dark else "#0f172a"
    text_body = "#cbd5e1" if is_dark else "#334155"
    text_muted = "#94a3b8" if is_dark else "#64748b"
    pill_bg = "rgba(15, 23, 42, 0.94)" if is_dark else "#ffffff"
    pill_border = "#334155" if is_dark else "#cbd5e1"

    rf_color = "#fbbf24" if is_dark else "#d97706"
    rf_lbl_color = "#fbbf24" if is_dark else "#b45309"
    rf_line_rgba = "rgba(251, 191, 36, 0.68)" if is_dark else "rgba(217, 119, 6, 0.72)"
    cam_color = "#34d399" if is_dark else "#059669"
    cam_line_rgba = "rgba(52, 211, 153, 0.68)" if is_dark else "rgba(5, 150, 105, 0.68)"
    gate_line_callout = "#a3e635" if is_dark else "#65a30d"
    play_stroke = "rgba(255, 255, 255, 0.92)" if is_dark else "rgba(15, 23, 42, 0.85)"
    play_dot_fill = "#0c0e12" if is_dark else "#ffffff"
    play_dot_stroke = "#ffffff" if is_dark else "#0f172a"
    dot_outline = "#0c0e12" if is_dark else "#ffffff"
    grid_line = "rgba(148, 163, 184, 0.18)" if is_dark else "rgba(100, 116, 139, 0.18)"
    leader_neutral = "#94a3b8" if is_dark else "#475569"

    # Symmetric vertical geometry across both panels (viewBox 0 0 510 438):
    # - Top callouts:    y = 6 .. 64   (height 58)
    # - Stage / Chart:   y = 84 .. 357.4 (height 273.375, exact 16:9 for 486px width)
    # - Bottom callouts: y = 376 .. 434 (height 58)
    vw, vh = 486.0, 273.375
    vx0, vy0 = 12.0, 84.0

    g = pass_obj["gateSnapshot"]
    p1x, p1y = vx0 + g["p1x"] * vw, vy0 + g["p1y"] * vh
    p2x, p2y = vx0 + g["p2x"] * vw, vy0 + g["p2y"] * vh
    dx, dy = p2x - p1x, p2y - p1y
    seg_len = math.hypot(dx, dy) or 1.0
    tx, ty = dx / seg_len, dy / seg_len
    dir_sign = -1 if g["dirSign"] < 0 else 1
    nx, ny = dir_sign * ty, -dir_sign * tx
    band_px = max(30.0, (g.get("bandHalfWidthNorm") or 0.18) * vw)

    c1x, c1y = p1x - nx * band_px, p1y - ny * band_px
    c2x, c2y = p1x + nx * band_px, p1y + ny * band_px
    c3x, c3y = p2x + nx * band_px, p2y + ny * band_px
    c4x, c4y = p2x - nx * band_px, p2y - ny * band_px
    mid_gx, mid_gy = 0.5 * (p1x + p2x), 0.5 * (p1y + p2y)
    arr_gx, arr_gy = mid_gx + nx * 26.0, mid_gy + ny * 26.0
    base_gx, base_gy = arr_gx - nx * 8.5, arr_gy - ny * 8.5
    ahw, ahy = tx * 6.5, ty * 6.5

    track_frames = [fr for fr in pass_obj["frames"] if fr.get("onTrack")]
    track_pts = " ".join(
        f"{vx0 + fr['blobCx'] * vw:.1f},{vy0 + fr['blobCy'] * vh:.1f}" for fr in track_frames
    )

    rf_vx, rf_vy = 0.0, 0.0
    for a, b in zip(track_frames, track_frames[1:]):
        if a["relToRfMs"] <= 0.0 <= b["relToRfMs"]:
            dt = b["relToRfMs"] - a["relToRfMs"]
            u = (0.0 - a["relToRfMs"]) / dt if dt > 0.01 else 0.0
            rf_vx = vx0 + (a["blobCx"] + u * (b["blobCx"] - a["blobCx"])) * vw
            rf_vy = vy0 + (a["blobCy"] + u * (b["blobCy"] - a["blobCy"])) * vh
            break

    traj_probe_fr = min(track_frames, key=lambda fr: abs(fr["blobCx"] - 0.63))
    traj_px = vx0 + traj_probe_fr["blobCx"] * vw
    traj_py = vy0 + traj_probe_fr["blobCy"] * vh

    bx = vx0 + frame_obj["blobBoxX"] * vw
    by = vy0 + frame_obj["blobBoxY"] * vh
    bw = max(14.0, frame_obj["blobBoxW"] * vw)
    bh = max(12.0, frame_obj["blobBoxH"] * vh)
    dcx = vx0 + frame_obj["blobCx"] * vw
    dcy = vy0 + frame_obj["blobCy"] * vh

    cx0, cy0, cw, ch = 12.0, 84.0, 486.0, 273.375
    pad_l = cx0 + 50.0
    pad_r = 510.0 - (cx0 + cw) + 16.0
    pad_t = cy0 + 22.0
    plot_w = 510.0 - pad_l - pad_r
    plot_h = 204.0
    bot_y = pad_t + plot_h
    mid_y = pad_t + 0.5 * plot_h

    min_rel, max_rel = -500.0, 500.0
    dbm_vals = [s["rssiDbm"] for s in pass_obj["rssiTrace"]] + [pass_obj["peakRssiDbm"]]
    min_dbm = math.floor(min(dbm_vals) - 3)
    max_dbm = math.ceil(max(dbm_vals) + 4.5)
    mid_dbm = round(0.5 * (min_dbm + max_dbm))

    def x_of(ms: float) -> float:
        return pad_l + ((ms - min_rel) / (max_rel - min_rel)) * plot_w

    def y_of(dbm: float) -> float:
        clamped = max(min_dbm, min(max_dbm, dbm))
        return pad_t + ((max_dbm - clamped) / (max_dbm - min_dbm)) * plot_h

    path_cmds = []
    for idx, pt in enumerate(pass_obj["rssiTrace"]):
        cmd = "M" if idx == 0 else "L"
        path_cmds.append(f"{cmd}{x_of(pt['relMs']):.1f},{y_of(pt['rssiDbm']):.1f}")
    path_d = " ".join(path_cmds)
    x_first = x_of(pass_obj["rssiTrace"][0]["relMs"])
    x_last = x_of(pass_obj["rssiTrace"][-1]["relMs"])
    area_d = f"{path_d} L{x_last:.1f},{bot_y:.1f} L{x_first:.1f},{bot_y:.1f} Z"

    clip_min_ms = pass_obj["frames"][0]["relToRfMs"]
    clip_max_ms = pass_obj["frames"][-1]["relToRfMs"]
    x_clip0 = max(pad_l, min(pad_l + plot_w, x_of(clip_min_ms)))
    x_clip1 = max(pad_l, min(pad_l + plot_w, x_of(clip_max_ms)))
    clip_w = max(2.0, x_clip1 - x_clip0)

    cam_rel_ms = -pass_obj["gateBiasMs"]
    cur_rel_ms = frame_obj["relToRfMs"]
    x_rf = x_of(0.0)
    y_rf = y_of(interp_rssi(pass_obj["rssiTrace"], 0.0))
    x_cam = x_of(cam_rel_ms)
    y_cam = y_of(interp_rssi(pass_obj["rssiTrace"], cam_rel_ms))
    x_cur = x_of(cur_rel_ms)
    y_cur = y_of(interp_rssi(pass_obj["rssiTrace"], cur_rel_ms))

    slope_ms = -270.0
    x_slope = x_of(slope_ms)
    y_slope = y_of(interp_rssi(pass_obj["rssiTrace"], slope_ms))

    bracket_y = bot_y - 30.0
    mid_bias_x = 0.5 * (x_rf + x_cam)

    return f"""<!doctype html>
<html>
<head>
<meta charset="utf-8"/>
<style>
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  body {{
    width: 1120px;
    background: {bg_outer};
    font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: {text_strong};
    padding: 16px 18px;
    -webkit-font-smoothing: antialiased;
  }}
  .grid {{
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 16px;
  }}
  .panel {{
    background: {card_bg};
    border: 1px solid {card_border};
    border-radius: 12px;
    padding: 12px 10px 10px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }}
  .panel-hdr {{
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 6px 2px;
  }}
  .panel-title {{
    font-size: 13px;
    font-weight: 700;
    color: {text_strong};
  }}
  .panel-tag {{
    font-size: 11px;
    font-family: "JetBrains Mono", ui-monospace, monospace;
    color: {text_muted};
  }}
  svg {{
    width: 100%;
    height: auto;
    display: block;
  }}
  .callout-box {{
    fill: {pill_bg};
    stroke: {pill_border};
    stroke-width: 1.15;
  }}
  .callout-title {{
    font-size: 10.5px;
    font-weight: 700;
    fill: {text_strong};
  }}
  .callout-sub {{
    font-size: 9.5px;
    fill: {text_body};
  }}
  .mono {{
    font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
  }}
</style>
</head>
<body>
  <div class="grid">
    <!-- LEFT PANEL: 240 FPS VIDEO PLAYBACK -->
    <div class="panel">
      <div class="panel-hdr">
        <span class="panel-title">1. 240 FPS Video Playback &amp; 2D Track</span>
        <span class="panel-tag">Dataset #1 · Pass #3 (right &rarr; left)</span>
      </div>
      <svg viewBox="0 0 510 438">
        <defs>
          <clipPath id="vid-clip">
            <rect x="{vx0}" y="{vy0}" width="{vw}" height="{vh}" rx="8"/>
          </clipPath>
        </defs>

        <g clip-path="url(#vid-clip)">
          <image href="data:image/jpeg;base64,{jpg_b64}" x="{vx0}" y="{vy0}" width="{vw}" height="{vh}" preserveAspectRatio="none"/>
          <polygon points="{c1x:.1f},{c1y:.1f} {c2x:.1f},{c2y:.1f} {c3x:.1f},{c3y:.1f} {c4x:.1f},{c4y:.1f}"
                   fill="rgba(212, 255, 58, 0.06)" stroke="rgba(212, 255, 58, 0.30)" stroke-dasharray="5 4" stroke-width="1.2"/>
          <line x1="{p1x:.1f}" y1="{p1y:.1f}" x2="{p2x:.1f}" y2="{p2y:.1f}" stroke="#d4ff3a" stroke-width="2.5"/>
          <line x1="{mid_gx:.1f}" y1="{mid_gy:.1f}" x2="{base_gx:.1f}" y2="{base_gy:.1f}" stroke="#d4ff3a" stroke-width="2.1"/>
          <polygon points="{arr_gx:.1f},{arr_gy:.1f} {base_gx + ahw:.1f},{base_gy + ahy:.1f} {base_gx - ahw:.1f},{base_gy - ahy:.1f}" fill="#d4ff3a"/>

          <polyline points="{track_pts}" fill="none" stroke="rgba(52, 211, 153, 0.82)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>

          <circle cx="{rf_vx:.1f}" cy="{rf_vy:.1f}" r="5.5" fill="#fbbf24" stroke="#0c0e12" stroke-width="1.9"/>
          <text x="{rf_vx:.1f}" y="{rf_vy - 10:.1f}" text-anchor="middle" fill="#fbbf24" stroke="#0c0e12" stroke-width="2.8" paint-order="stroke" class="mono" font-size="10.5" font-weight="800">RF</text>

          <rect x="{bx:.1f}" y="{by:.1f}" width="{bw:.1f}" height="{bh:.1f}" rx="3" fill="rgba(52, 211, 153, 0.16)" stroke="#34d399" stroke-width="2.1"/>
          <circle cx="{dcx:.1f}" cy="{dcy:.1f}" r="3.2" fill="#d4ff3a"/>
        </g>
        <rect x="{vx0}" y="{vy0}" width="{vw}" height="{vh}" rx="8" fill="none" stroke="{card_border}" stroke-width="1.2"/>

        <path d="M 88,64 L 88,75 L {dcx:.1f},75 L {dcx:.1f},{by - 3:.1f}" fill="none" stroke="#34d399" stroke-width="1.5"/>
        <circle cx="{dcx:.1f}" cy="{by - 3:.1f}" r="3" fill="#34d399"/>
        <rect x="12" y="6" width="152" height="58" rx="7" class="callout-box"/>
        <circle cx="24" cy="21" r="4" fill="#34d399"/>
        <text x="33" y="24.5" class="callout-title">Tracked Drone</text>
        <text x="20" y="39" class="callout-sub">Position at active frame</text>
        <text x="20" y="52.5" class="callout-sub mono">(playhead +166.0 ms)</text>

        <path d="M 255,64 L 255,75 L {p1x:.1f},75 L {p1x:.1f},{vy0 + 18:.1f}" fill="none" stroke="{gate_line_callout}" stroke-width="1.5"/>
        <circle cx="{p1x:.1f}" cy="{vy0 + 18:.1f}" r="3" fill="{gate_line_callout}"/>
        <rect x="174" y="6" width="162" height="58" rx="7" class="callout-box"/>
        <circle cx="186" cy="21" r="4" fill="{gate_line_callout}"/>
        <text x="195" y="24.5" class="callout-title">Gate Crossing Line</text>
        <text x="182" y="39" class="callout-sub">Optical gate line crossed</text>
        <text x="182" y="52.5" class="callout-sub mono">at +96.1 ms (Cam)</text>

        <path d="M 422,64 L 422,75 L {rf_vx:.1f},75 L {rf_vx:.1f},{rf_vy - 22:.1f}" fill="none" stroke="{rf_color}" stroke-width="1.5"/>
        <circle cx="{rf_vx:.1f}" cy="{rf_vy - 22:.1f}" r="3" fill="{rf_color}"/>
        <rect x="346" y="6" width="152" height="58" rx="7" class="callout-box"/>
        <circle cx="358" cy="21" r="4" fill="{rf_color}"/>
        <text x="367" y="24.5" class="callout-title">RF Point on Track</text>
        <text x="354" y="39" class="callout-sub">Drone position when RF</text>
        <text x="354" y="52.5" class="callout-sub mono">triggered (0 ms)</text>

        <path d="M {traj_px:.1f},{traj_py + 4:.1f} L {traj_px:.1f},367 L 255,367 L 255,376" fill="none" stroke="{cam_color}" stroke-width="1.5"/>
        <circle cx="{traj_px:.1f}" cy="{traj_py + 4:.1f}" r="3" fill="{cam_color}"/>
        <rect x="12" y="376" width="486" height="58" rx="7" class="callout-box"/>
        <line x1="24" y1="395" x2="42" y2="395" stroke="{cam_color}" stroke-width="2.6" stroke-linecap="round"/>
        <text x="50" y="398.5" class="callout-title">2D Flight Trajectory</text>
        <text x="24" y="414" class="callout-sub">Green polyline follows the drone centroid across the gate corridor. Comparing the RF dot against</text>
        <text x="24" y="427" class="callout-sub">the Gate Crossing Line shows whether RF triggered before or after the hoop plane.</text>
      </svg>
    </div>

    <!-- RIGHT PANEL: 5.8 GHZ RSSI GRAPH -->
    <div class="panel">
      <div class="panel-hdr">
        <span class="panel-title">2. 5.8 GHz RSSI vs. Optical Crossing Graph</span>
        <span class="panel-tag">Centered at RF = 0 ms (&plusmn;500 ms)</span>
      </div>
      <svg viewBox="0 0 510 438">
        <defs>
          <linearGradient id="rssi-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="{rf_color}" stop-opacity="{0.25 if is_dark else 0.22}"/>
            <stop offset="100%" stop-color="{rf_color}" stop-opacity="0.02"/>
          </linearGradient>
          <clipPath id="rssi-plot-clip">
            <rect x="{pad_l}" y="{pad_t - 6}" width="{plot_w}" height="{plot_h + 12}"/>
          </clipPath>
        </defs>

        <rect x="{cx0}" y="{cy0}" width="{cw}" height="{ch}" rx="8" fill="{chart_bg}" stroke="{card_border}" stroke-width="1.2"/>

        <rect x="{x_clip0:.1f}" y="{pad_t}" width="{clip_w:.1f}" height="{plot_h}" fill="rgba(52, 211, 153, 0.09)"/>
        <line x1="{x_clip0:.1f}" y1="{pad_t}" x2="{x_clip0:.1f}" y2="{bot_y}" stroke="rgba(52, 211, 153, 0.30)" stroke-dasharray="2 3"/>
        <line x1="{x_clip1:.1f}" y1="{pad_t}" x2="{x_clip1:.1f}" y2="{bot_y}" stroke="rgba(52, 211, 153, 0.30)" stroke-dasharray="2 3"/>

        <line x1="{pad_l}" y1="{pad_t}" x2="{pad_l + plot_w}" y2="{pad_t}" stroke="{grid_line}"/>
        <line x1="{pad_l}" y1="{mid_y:.1f}" x2="{pad_l + plot_w}" y2="{mid_y:.1f}" stroke="{grid_line}" stroke-dasharray="3 4"/>
        <line x1="{pad_l}" y1="{bot_y}" x2="{pad_l + plot_w}" y2="{bot_y}" stroke="{grid_line}"/>

        <g clip-path="url(#rssi-plot-clip)">
          <path d="{area_d}" fill="url(#rssi-grad)"/>
          <path d="{path_d}" fill="none" stroke="{rf_color}" stroke-width="2.2" stroke-linejoin="round"/>

          <line x1="{x_rf:.1f}" y1="{pad_t}" x2="{x_rf:.1f}" y2="{bot_y}" stroke="{rf_line_rgba}" stroke-width="1.5" stroke-dasharray="3 2"/>
          <line x1="{x_cam:.1f}" y1="{pad_t}" x2="{x_cam:.1f}" y2="{bot_y}" stroke="{cam_line_rgba}" stroke-width="1.5" stroke-dasharray="3 2"/>
          <line x1="{x_cur:.1f}" y1="{pad_t}" x2="{x_cur:.1f}" y2="{bot_y}" stroke="{play_stroke}" stroke-width="1.6"/>
          <circle cx="{x_cur:.1f}" cy="{y_cur:.1f}" r="3.6" fill="{play_dot_fill}" stroke="{play_dot_stroke}" stroke-width="1.8"/>

          <circle cx="{x_rf:.1f}" cy="{y_rf:.1f}" r="5.2" fill="{rf_color}" stroke="{dot_outline}" stroke-width="1.7"/>
          <circle cx="{x_cam:.1f}" cy="{y_cam:.1f}" r="5.2" fill="{cam_color}" stroke="{dot_outline}" stroke-width="1.7"/>

          <text x="{x_rf - 6:.1f}" y="{pad_t + 12:.1f}" text-anchor="end" fill="{rf_lbl_color}" stroke="{chart_bg}" stroke-width="3" paint-order="stroke" class="mono" font-size="10" font-weight="700">RF</text>

          <line x1="{x_rf + 2:.1f}" y1="{bracket_y:.1f}" x2="{x_cam - 2:.1f}" y2="{bracket_y:.1f}" stroke="{text_strong}" stroke-width="1.4"/>
          <polyline points="{x_rf + 6:.1f},{bracket_y - 3.5:.1f} {x_rf + 1.5:.1f},{bracket_y:.1f} {x_rf + 6:.1f},{bracket_y + 3.5:.1f}" fill="none" stroke="{text_strong}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
          <polyline points="{x_cam - 6:.1f},{bracket_y - 3.5:.1f} {x_cam - 1.5:.1f},{bracket_y:.1f} {x_cam - 6:.1f},{bracket_y + 3.5:.1f}" fill="none" stroke="{text_strong}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
        </g>

        <text x="{cx0 + 14:.1f}" y="{mid_y:.1f}" text-anchor="middle" transform="rotate(-90 {cx0 + 14:.1f} {mid_y:.1f})" fill="{text_muted}" class="mono" font-size="10" font-weight="600">dBm</text>
        <text x="{pad_l - 6:.1f}" y="{pad_t + 8:.1f}" text-anchor="end" fill="{text_muted}" class="mono" font-size="9.5">{max_dbm}</text>
        <text x="{pad_l - 6:.1f}" y="{mid_y + 3:.1f}" text-anchor="end" fill="{text_muted}" class="mono" font-size="9.5">{mid_dbm}</text>
        <text x="{pad_l - 6:.1f}" y="{bot_y:.1f}" text-anchor="end" fill="{text_muted}" class="mono" font-size="9.5">{min_dbm}</text>

        <text x="{pad_l:.1f}" y="{cy0 + ch - 8:.1f}" text-anchor="start" fill="{text_muted}" class="mono" font-size="9.5">-500 ms</text>
        <text x="{x_rf:.1f}" y="{cy0 + ch - 8:.1f}" text-anchor="middle" fill="{text_muted}" class="mono" font-size="9.5">0 ms</text>
        <text x="{pad_l + plot_w:.1f}" y="{cy0 + ch - 8:.1f}" text-anchor="end" fill="{text_muted}" class="mono" font-size="9.5">+500 ms</text>

        <!-- Playhead <-> Drag Handle below X-Axis -->
        <g transform="translate({x_cur:.1f}, {bot_y + 8.5:.1f})">
          <line x1="0" y1="-8.5" x2="0" y2="-6.5" stroke="{play_stroke}" stroke-width="1.6"/>
          <rect x="-12" y="-6.5" width="24" height="13" rx="6.5" fill="{'#182235' if is_dark else '#ffffff'}" stroke="{play_stroke}" stroke-width="1.35"/>
          <line x1="-6.2" y1="0" x2="6.2" y2="0" stroke="{'#ffffff' if is_dark else '#181d27'}" stroke-width="1.35" stroke-linecap="round"/>
          <polyline points="-3.6,-2.7 -6.6,0 -3.6,2.7" fill="none" stroke="{'#ffffff' if is_dark else '#181d27'}" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/>
          <polyline points="3.6,-2.7 6.6,0 3.6,2.7" fill="none" stroke="{'#ffffff' if is_dark else '#181d27'}" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/>
        </g>

        <path d="M 88,64 L 88,75 L {x_slope:.1f},75 L {x_slope:.1f},{y_slope - 4:.1f}" fill="none" stroke="{rf_color}" stroke-width="1.5"/>
        <circle cx="{x_slope:.1f}" cy="{y_slope - 4:.1f}" r="3" fill="{rf_color}"/>
        <rect x="12" y="6" width="152" height="58" rx="7" class="callout-box"/>
        <line x1="20" y1="21" x2="32" y2="21" stroke="{rf_color}" stroke-width="2.5" stroke-linecap="round"/>
        <text x="38" y="24.5" class="callout-title">RSSI Curve (dBm)</text>
        <text x="20" y="39" class="callout-sub">5.8 GHz signal strength</text>
        <text x="20" y="52.5" class="callout-sub">rises &amp; peaks at gate</text>

        <path d="M 255,64 L 255,75 L {x_rf:.1f},75 L {x_rf:.1f},{y_rf - 7:.1f}" fill="none" stroke="{rf_color}" stroke-width="1.5"/>
        <rect x="174" y="6" width="162" height="58" rx="7" class="callout-box"/>
        <circle cx="186" cy="21" r="4" fill="{rf_color}"/>
        <text x="195" y="24.5" class="callout-title">RF Crossing (0 ms)</text>
        <text x="182" y="39" class="callout-sub">Amber line (RF) &amp; dot</text>
        <text x="182" y="52.5" class="callout-sub">mark SlapRF timestamp</text>

        <path d="M 422,64 L 422,75 L {x_cam:.1f},75 L {x_cam:.1f},{y_cam - 7:.1f}" fill="none" stroke="{cam_color}" stroke-width="1.5"/>
        <rect x="346" y="6" width="152" height="58" rx="7" class="callout-box"/>
        <circle cx="358" cy="21" r="4" fill="{cam_color}"/>
        <text x="367" y="24.5" class="callout-title">Visual Crossing (Cam)</text>
        <text x="354" y="39" class="callout-sub">Green line &amp; dot mark</text>
        <text x="354" y="52.5" class="callout-sub mono">gate crossing (+96.1 ms)</text>

        <path d="M {mid_bias_x:.1f},{bracket_y + 4:.1f} L {mid_bias_x:.1f},367 L 136,367 L 136,376" fill="none" stroke="{leader_neutral}" stroke-width="1.4"/>
        <circle cx="{mid_bias_x:.1f}" cy="{bracket_y:.1f}" r="2.6" fill="{text_strong}"/>
        <rect x="12" y="376" width="248" height="58" rx="7" class="callout-box"/>
        <text x="22" y="394" class="callout-title">Gate Crossing Bias (-96.1 ms)</text>
        <text x="22" y="409" class="callout-sub">Gap between RF and Cam on one pass;</text>
        <text x="22" y="423" class="callout-sub">static offset cancels out across full laps.</text>

        <path d="M {x_cur:.1f},{bot_y + 17:.1f} L {x_cur:.1f},367 L 384,367 L 384,376" fill="none" stroke="{leader_neutral}" stroke-width="1.4"/>
        <rect x="270" y="376" width="228" height="58" rx="7" class="callout-box"/>
        <text x="280" y="394" class="callout-title">Playhead Handle &amp; Video Window</text>
        <text x="280" y="409" class="callout-sub">Drag the &harr; handle (+166.0 ms) to scrub</text>
        <text x="280" y="423" class="callout-sub">frames; green band is the 240 FPS clip.</text>
      </svg>
    </div>
  </div>
</body>
</html>
"""


def render_mode(chrome: str, mode: str, html_str: str, out_jpg: Path) -> None:
    with tempfile.TemporaryDirectory() as td:
        html_path = Path(td) / f"guide-{mode}.html"
        png_path = Path(td) / f"guide-{mode}.png"
        html_path.write_text(html_str, encoding="utf-8")
        subprocess.run(
            [
                chrome,
                "--headless",
                "--no-sandbox",
                "--disable-gpu",
                "--hide-scrollbars",
                "--force-device-scale-factor=2",
                "--window-size=1120,560",
                f"--screenshot={png_path}",
                f"file://{html_path}",
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        img = Image.open(png_path).convert("RGB")
        bg_px = img.getpixel((4, img.height - 4))
        last_content_y = img.height - 1
        for y in range(img.height - 1, 100, -1):
            row_diff = False
            for x in range(20, img.width - 20, 8):
                p = img.getpixel((x, y))
                if abs(p[0] - bg_px[0]) + abs(p[1] - bg_px[1]) + abs(p[2] - bg_px[2]) > 8:
                    row_diff = True
                    break
            if row_diff:
                last_content_y = y
                break
        crop_h = min(img.height, last_content_y + 34)
        cropped = img.crop((0, 0, img.width, crop_h))
        out_jpg.parent.mkdir(parents=True, exist_ok=True)
        cropped.save(out_jpg, format="JPEG", quality=94, subsampling=0, optimize=True)
        print(f"Saved {out_jpg} ({cropped.width}x{cropped.height}, {out_jpg.stat().st_size // 1024} KB)")


def main() -> None:
    chrome = find_chrome()
    bundle_path = ensure_bundle()
    with zipfile.ZipFile(bundle_path) as z:
        rep = json.loads(z.read("gatecam-report.json"))
        pass3 = [p for p in rep["evidencePasses"] if p["passId"] == 3][0]
        frame75 = [f for f in pass3["frames"] if f["index"] == 75][0]
        jpg_bytes = z.read(frame75["frameFile"])
        jpg_b64 = base64.b64encode(jpg_bytes).decode("ascii")

    render_mode(chrome, "light", build_html("light", pass3, frame75, jpg_b64), OUT_LIGHT)
    render_mode(chrome, "dark", build_html("dark", pass3, frame75, jpg_b64), OUT_DARK)


if __name__ == "__main__":
    main()
