#!/usr/bin/env python3
"""
Reusable board photo cutout + normalized (0.00..1.00) coordinate grid generator for SlapRF hardware docs.

Step 1 (Inspect raw image dimensions & crop):
  python3 .agents/skills/board-onboarding/scripts/board_cutout.py \
    --image path/to/raw-photo.jpg \
    --out-cutout /tmp/board-cutout.png \
    --out-grid /tmp/board-grid.jpg

Step 2 (Refine rotation, crop, protected interior boxes, and screw-hole seeds):
  python3 .agents/skills/board-onboarding/scripts/board_cutout.py \
    --image path/to/raw-photo.jpg \
    --rotate 90 \
    --crop 340,170,866,1434 \
    --protect 0.14,0.12,0.86,0.88 \
    --hole 0.08,0.03 --hole 0.92,0.03 \
    --out-cutout /tmp/board-cutout.png \
    --out-grid /tmp/board-grid.jpg

View `/tmp/board-grid.jpg` to read exact normalized (nx, ny) component coordinates for `render_board_diagrams.py`.
"""
from __future__ import annotations

import argparse
import base64
from collections import deque
import io
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFilter, ImageFont


def cut_out_board(
    image_path: str | Path,
    rotate_deg: int = 0,
    crop_box: tuple[int, int, int, int] | None = None,
    protect_boxes: list[tuple[float, float, float, float]] | None = None,
    hole_seeds: list[tuple[float, float]] | None = None,
    auto_hole_x_bands: list[tuple[float, float]] | None = None,
    bg_min_rgb: int = 235,
    bg_max_chroma: int = 16,
    feather_radius: float = 0.6,
) -> Image.Image:
    im = Image.open(image_path)
    if rotate_deg == 90:
        im = im.transpose(Image.Transpose.ROTATE_90)
    elif rotate_deg == 180:
        im = im.transpose(Image.Transpose.ROTATE_180)
    elif rotate_deg == 270:
        im = im.transpose(Image.Transpose.ROTATE_270)
    elif rotate_deg != 0:
        raise ValueError(f"Unsupported rotate_deg={rotate_deg}; use 0, 90, 180, or 270")

    if crop_box is not None:
        im = im.crop(crop_box)

    src = im.convert("RGBA")
    w, h = src.size
    px = src.load()
    protects = protect_boxes or []
    holes = hole_seeds or []
    x_bands = auto_hole_x_bands or []

    ext = bytearray(w * h)
    q: deque[tuple[int, int]] = deque()
    for x in range(w):
        q.append((x, 0))
        q.append((x, h - 1))
    for y in range(h):
        q.append((0, y))
        q.append((w - 1, y))
    for hx, hy in holes:
        sx = max(0, min(w - 1, int(round(hx * w))))
        sy = max(0, min(h - 1, int(round(hy * h))))
        q.append((sx, sy))
    for bx1, bx2 in x_bands:
        ix1 = max(0, int(round(bx1 * w)))
        ix2 = min(w - 1, int(round(bx2 * w)))
        for y in range(0, h, 2):
            for x in range(ix1, ix2 + 1, 2):
                r, g, b, _ = px[x, y]
                if r >= 244 and g >= 244 and b >= 242 and max(r, g, b) - min(r, g, b) <= 10:
                    q.append((x, y))

    def is_protected(nx: float, ny: float) -> bool:
        for x1, y1, x2, y2 in protects:
            if x1 <= nx <= x2 and y1 <= ny <= y2:
                return True
        return False

    def is_bg(x: int, y: int) -> bool:
        nx = x / w
        ny = y / h
        if is_protected(nx, ny):
            return False
        r, g, b, a = px[x, y]
        if a < 16:
            return True
        return (
            r >= bg_min_rgb
            and g >= bg_min_rgb
            and b >= (bg_min_rgb - 3)
            and max(r, g, b) - min(r, g, b) <= bg_max_chroma
        )

    while q:
        x, y = q.popleft()
        idx = y * w + x
        if ext[idx] or not is_bg(x, y):
            continue
        ext[idx] = 1
        if x > 0:
            q.append((x - 1, y))
        if x + 1 < w:
            q.append((x + 1, y))
        if y > 0:
            q.append((x, y - 1))
        if y + 1 < h:
            q.append((x, y + 1))

    alpha = Image.new("L", (w, h), 255)
    apx = alpha.load()
    for y in range(h):
        row = y * w
        ny = y / h
        for x in range(w):
            if ext[row + x]:
                apx[x, y] = 0
            else:
                nx = x / w
                if is_protected(nx, ny):
                    continue
                r, g, b, _ = px[x, y]
                lum = (r + g + b) // 3
                has_ext_nb = (
                    (x > 0 and ext[row + x - 1])
                    or (x + 1 < w and ext[row + x + 1])
                    or (y > 0 and ext[row - w + x])
                    or (y + 1 < h and ext[row + w + x])
                )
                if has_ext_nb and lum > 216:
                    apx[x, y] = max(0, min(255, (246 - lum) * 7))

    if feather_radius > 0:
        alpha = alpha.filter(ImageFilter.GaussianBlur(radius=feather_radius))
    src.putalpha(alpha)
    return src


def image_to_data_uri(im: Image.Image) -> tuple[str, int, int]:
    buf = io.BytesIO()
    im.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    w, h = im.size
    return f"data:image/png;base64,{b64}", w, h


def load_cutout_from_spec(spec: dict[str, Any], spec_dir: Path) -> tuple[str, int, int]:
    if "cutoutPng" in spec and spec["cutoutPng"]:
        p = Path(spec["cutoutPng"])
        if not p.is_absolute():
            p = (spec_dir / p).resolve()
        im = Image.open(p).convert("RGBA")
        return image_to_data_uri(im)

    src = spec.get("source")
    if not src or "image" not in src:
        raise ValueError("Spec must define either 'cutoutPng' or 'source.image'")
    img_path = Path(src["image"])
    if not img_path.is_absolute():
        img_path = (spec_dir / img_path).resolve()
    crop = tuple(src["crop"]) if src.get("crop") else None
    protects = [tuple(b) for b in src.get("protectBoxes", [])]
    holes = [tuple(h) for h in src.get("holeSeeds", [])]
    x_bands = [tuple(b) for b in src.get("autoHoleXBands", [])]
    im = cut_out_board(
        image_path=img_path,
        rotate_deg=int(src.get("rotate", 0)),
        crop_box=crop,  # type: ignore[arg-type]
        protect_boxes=protects,  # type: ignore[arg-type]
        hole_seeds=holes,  # type: ignore[arg-type]
        auto_hole_x_bands=x_bands,  # type: ignore[arg-type]
        bg_min_rgb=int(src.get("bgMinRgb", 235)),
        bg_max_chroma=int(src.get("bgMaxChroma", 16)),
        feather_radius=float(src.get("featherRadius", 0.6)),
    )
    return image_to_data_uri(im)


def render_coordinate_grid(cutout: Image.Image, out_grid: str | Path) -> None:
    """Renders a high-contrast normalized (0.00..1.00) coordinate grid over the board cutout."""
    target_h = 1000
    bw = max(200, int(round(target_h * (cutout.width / cutout.height))))
    bh = target_h
    pad_left, pad_top, pad_right, pad_bottom = 84, 68, 48, 48
    cw = pad_left + bw + pad_right
    ch = pad_top + bh + pad_bottom

    canvas = Image.new("RGBA", (cw, ch), (18, 25, 38, 255))
    # Subtle checkerboard inside board frame so alpha cutouts are easy to verify visually
    draw = ImageDraw.Draw(canvas)
    tile = 20
    for ty in range(0, bh, tile):
        for tx in range(0, bw, tile):
            if ((tx // tile) + (ty // tile)) % 2 == 0:
                draw.rectangle(
                    [pad_left + tx, pad_top + ty, min(pad_left + bw, pad_left + tx + tile), min(pad_top + bh, pad_top + ty + tile)],
                    fill=(28, 38, 56, 255),
                )

    resized = cutout.resize((bw, bh), Image.Resampling.LANCZOS)
    canvas.alpha_composite(resized, (pad_left, pad_top))

    overlay = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 15)
        font_sm = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 11)
    except OSError:
        font = ImageFont.load_default()
        font_sm = font

    # Minor 0.02 grid lines, medium 0.05 lines, major 0.10 lines
    for step in range(0, 51):
        frac = step * 0.02
        gx = int(round(pad_left + frac * bw))
        gy = int(round(pad_top + frac * bh))
        is_major = step % 5 == 0
        color = (56, 189, 248, 185) if is_major else (148, 163, 184, 70)
        width = 2 if is_major else 1
        od.line([(gx, pad_top), (gx, pad_top + bh)], fill=color, width=width)
        od.line([(pad_left, gy), (pad_left + bw, gy)], fill=color, width=width)

        if is_major:
            lbl = f"{frac:.1f}"
            od.text((gx - 12, pad_top - 26), lbl, fill=(125, 211, 252, 255), font=font)
            od.text((pad_left - 44, gy - 8), lbl, fill=(125, 211, 252, 255), font=font)
        elif step % 1 == 0 and bw >= 420 and step % 2 == 1:
            lbl2 = f"{frac:.2f}"[1:]
            od.text((gx - 10, pad_top - 13), lbl2, fill=(148, 163, 184, 210), font=font_sm)
        if not is_major and step % 1 == 0:
            lbl_y = f"{frac:.2f}"
            od.text((pad_left + bw + 6, gy - 6), lbl_y, fill=(148, 163, 184, 190), font=font_sm)

    od.rectangle([pad_left, pad_top, pad_left + bw, pad_top + bh], outline=(248, 113, 113, 220), width=2)
    od.text(
        (pad_left, 12),
        f"Normalized Board Grid (cutout {cutout.width}x{cutout.height}px) — read (nx, ny) in [0.00..1.00]",
        fill=(241, 245, 249, 255),
        font=font,
    )

    merged = Image.alpha_composite(canvas, overlay).convert("RGB")
    Path(out_grid).parent.mkdir(parents=True, exist_ok=True)
    merged.save(out_grid, format="JPEG", quality=92)


def _parse_box_int(raw: str) -> tuple[int, int, int, int]:
    parts = [int(p.strip()) for p in raw.split(",")]
    if len(parts) != 4:
        raise argparse.ArgumentTypeError("Expected x1,y1,x2,y2")
    return parts[0], parts[1], parts[2], parts[3]


def _parse_box_float(raw: str) -> tuple[float, float, float, float]:
    parts = [float(p.strip()) for p in raw.split(",")]
    if len(parts) != 4:
        raise argparse.ArgumentTypeError("Expected nx1,ny1,nx2,ny2 in 0..1")
    return parts[0], parts[1], parts[2], parts[3]


def _parse_pt_float(raw: str) -> tuple[float, float]:
    parts = [float(p.strip()) for p in raw.split(",")]
    if len(parts) != 2:
        raise argparse.ArgumentTypeError("Expected nx,ny in 0..1")
    return parts[0], parts[1]


def main() -> None:
    ap = argparse.ArgumentParser(description="Cut out a board photo and render a normalized (nx, ny) coordinate grid.")
    ap.add_argument("--image", required=True, help="Input product photo (JPG/PNG/WebP)")
    ap.add_argument("--rotate", type=int, default=0, choices=[0, 90, 180, 270], help="CCW rotation in degrees")
    ap.add_argument("--crop", type=_parse_box_int, default=None, help="Pixel crop box x1,y1,x2,y2 after rotation")
    ap.add_argument("--protect", type=_parse_box_float, action="append", default=[], help="Normalized box nx1,ny1,nx2,ny2 protected from bg flood-fill")
    ap.add_argument("--hole", type=_parse_pt_float, action="append", default=[], help="Normalized seed nx,ny for interior mounting holes")
    ap.add_argument("--auto-holes-x", type=_parse_pt_float, action="append", default=[], help="Normalized x band nx1,nx2 to auto-seed white pin through-holes")
    ap.add_argument("--bg-min", type=int, default=235, help="Minimum RGB value treated as white studio background")
    ap.add_argument("--bg-chroma", type=int, default=16, help="Maximum RGB channel spread treated as neutral background")
    ap.add_argument("--feather", type=float, default=0.6, help="Alpha Gaussian blur radius")
    ap.add_argument("--out-cutout", required=True, help="Output transparent PNG or WebP path")
    ap.add_argument("--out-grid", default="", help="Optional output normalized coordinate grid JPEG path")
    args = ap.parse_args()

    cutout = cut_out_board(
        image_path=args.image,
        rotate_deg=args.rotate,
        crop_box=args.crop,
        protect_boxes=args.protect,
        hole_seeds=args.hole,
        auto_hole_x_bands=args.auto_holes_x,
        bg_min_rgb=args.bg_min,
        bg_max_chroma=args.bg_chroma,
        feather_radius=args.feather,
    )
    out_cut = Path(args.out_cutout)
    out_cut.parent.mkdir(parents=True, exist_ok=True)
    if out_cut.suffix.lower() == ".webp":
        cutout.save(out_cut, format="WEBP", quality=94, method=6)
    else:
        cutout.save(out_cut, format="PNG")
    print(f"Saved cutout ({cutout.width}x{cutout.height}): {out_cut}")

    if args.out_grid:
        render_coordinate_grid(cutout, args.out_grid)
        print(f"Saved normalized grid JPEG: {args.out_grid}")


if __name__ == "__main__":
    main()
