#!/usr/bin/env python3
"""Turn vendor board images into millimetre coordinates for case features (buttons, LEDs, ports).

Three subcommands (Pillow only, no numpy):

  grid   Overlay a labelled pixel grid on an image crop, zoomed, so pixel coordinates of features
         can be read off visually.
           photo_to_mm.py grid drawing.png --crop 140 90 520 330 --zoom 4 -o grid.png

  ortho  Convert pixels -> mm on an ORTHOGRAPHIC top view / dimension drawing (preferred source).
         Calibrate with two known spans (e.g. the 51.00 and 21.00 dimension extension lines).
         --x0/--x1 are the pixel columns of the board's left/right edges and --len the mm between
         them; --y0/--y1/--wid the same for rows.  --flip-x / --flip-y reverse the mm axis.
         --swap maps image X to board Y (use when the drawing shows the board lengthwise).
           photo_to_mm.py ortho --x0 151 --x1 664 --len 51 --y0 102 --y1 315 --wid 21 --swap \
               --pt reset=360,167.5 --pt boot=360,247.5 --pt rgb=257,208.75

  persp  Convert pixels -> mm on an ANGLED photo via a 4-point homography.  Give four pixel points
         whose board mm are known (e.g. castellated pad centres: pitch 2.54, first pad 1.37 mm from
         the end on a 51 mm Pico, rows 1.61 mm in from each long edge).  Only valid for points ON
         the PCB plane; tall parts shift in the image, so click their footprint, not their top.
           photo_to_mm.py persp --ref 98,605=1.61,1.37 --ref 405,930=19.39,1.37 \
               --ref 1010,125=1.61,39.47 --ref 1143,530=19.39,31.85 --pt btn=650,437

Point syntax: NAME=PX,PY.  Always cross-check with a caliper on the real board.
"""
import argparse
import sys


def parse_pt(s):
    name, xy = s.split("=", 1)
    x, y = xy.split(",")
    return name, float(x), float(y)


def cmd_grid(a):
    from PIL import Image, ImageDraw

    im = Image.open(a.image).convert("RGB")
    x0, y0, x1, y1 = a.crop if a.crop else (0, 0, im.width, im.height)
    z = a.zoom
    c = im.crop((x0, y0, x1, y1)).resize((int((x1 - x0) * z), int((y1 - y0) * z)), Image.LANCZOS)
    d = ImageDraw.Draw(c)
    step, major = a.step, a.step * 5
    for x in range(int(x0 - x0 % step), int(x1) + 1, step):
        X = (x - x0) * z
        d.line([(X, 0), (X, c.height)], fill=(0, 200, 255) if x % major == 0 else (0, 90, 110))
        if x % major == 0:
            d.text((X + 2, 2), str(x), fill="red")
    for y in range(int(y0 - y0 % step), int(y1) + 1, step):
        Y = (y - y0) * z
        d.line([(0, Y), (c.width, Y)], fill=(0, 200, 255) if y % major == 0 else (0, 90, 110))
        if y % major == 0:
            d.text((2, Y + 2), str(y), fill="red")
    c.save(a.output)
    print(f"wrote {a.output}  (labels are ORIGINAL image pixel coordinates)")


def cmd_ortho(a):
    sx = (a.x1 - a.x0) / a.len if not a.swap else (a.x1 - a.x0) / a.len
    sy = (a.y1 - a.y0) / a.wid
    print(f"scale: {sx:.3f} px/mm (image X), {sy:.3f} px/mm (image Y)")
    for name, px, py in map(parse_pt, a.pt):
        u = (px - a.x0) / sx  # mm along image X
        v = (py - a.y0) / sy  # mm along image Y
        if a.flip_x:
            u = a.len - u
        if a.flip_y:
            v = a.wid - v
        bx, by = (v, u) if a.swap else (u, v)
        print(f"  {name:12s} x={bx:6.2f}  y={by:6.2f} mm")


def solve(A, b):
    n = len(b)
    M = [row[:] + [b[i]] for i, row in enumerate(A)]
    for c in range(n):
        p = max(range(c, n), key=lambda r: abs(M[r][c]))
        M[c], M[p] = M[p], M[c]
        for r in range(n):
            if r != c:
                f = M[r][c] / M[c][c]
                M[r] = [x - f * y for x, y in zip(M[r], M[c])]
    return [M[i][n] / M[i][i] for i in range(n)]


def cmd_persp(a):
    refs = []
    for s in a.ref:
        pix, mm = s.split("=")
        u, v = map(float, pix.split(","))
        x, y = map(float, mm.split(","))
        refs.append((u, v, x, y))
    if len(refs) != 4:
        sys.exit("persp needs exactly 4 --ref points")
    A, b = [], []
    for u, v, x, y in refs:
        A.append([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.append(x)
        A.append([0, 0, 0, u, v, 1, -u * y, -v * y]); b.append(y)
    h = solve(A, b) + [1.0]

    def H(u, v):
        w = h[6] * u + h[7] * v + 1
        return (h[0] * u + h[1] * v + h[2]) / w, (h[3] * u + h[4] * v + h[5]) / w

    for name, px, py in map(parse_pt, a.pt):
        x, y = H(px, py)
        print(f"  {name:12s} x={x:6.2f}  y={y:6.2f} mm")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest="cmd", required=True)
    g = sp.add_parser("grid")
    g.add_argument("image")
    g.add_argument("--crop", type=float, nargs=4, metavar=("X0", "Y0", "X1", "Y1"))
    g.add_argument("--zoom", type=float, default=3)
    g.add_argument("--step", type=int, default=5)
    g.add_argument("-o", "--output", required=True)
    o = sp.add_parser("ortho")
    for k in ("x0", "x1", "len", "y0", "y1", "wid"):
        o.add_argument("--" + k, type=float, required=True)
    o.add_argument("--swap", action="store_true", help="image X is board Y (board drawn lengthwise)")
    o.add_argument("--flip-x", action="store_true")
    o.add_argument("--flip-y", action="store_true")
    o.add_argument("--pt", action="append", default=[])
    p = sp.add_parser("persp")
    p.add_argument("--ref", action="append", default=[], help="PX,PY=MMX,MMY (exactly 4)")
    p.add_argument("--pt", action="append", default=[])
    a = ap.parse_args()
    {"grid": cmd_grid, "ortho": cmd_ortho, "persp": cmd_persp}[a.cmd](a)


if __name__ == "__main__":
    main()
