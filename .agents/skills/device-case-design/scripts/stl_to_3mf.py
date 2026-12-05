#!/usr/bin/env python3
"""Pack one or more STL files into a single multi-object 3MF for Bambu Studio / OrcaSlicer / PrusaSlicer.

Each STL becomes its own named object (so the slicer lists "base" and "lid" separately), dropped to
z = 0 and laid out in a row centered on the build plate.  Pure standard library, no numpy.

Usage:
  stl_to_3mf.py -o case.3mf base.stl lid.stl
  stl_to_3mf.py -o case.3mf --name "Pico case base" base.stl --name "Pico case lid" lid.stl
  stl_to_3mf.py -o case.3mf --plate 256 --gap 6 base.stl lid.stl
"""
import argparse
import os
import struct
import sys
import zipfile
from xml.sax.saxutils import escape


def read_stl(path):
    """Return list of triangles [(v0, v1, v2), ...] from an ASCII or binary STL."""
    with open(path, "rb") as f:
        data = f.read()
    tris = []
    if data[:5].lower() == b"solid" and b"facet" in data[:1024]:
        verts = []
        for line in data.decode("ascii", "replace").splitlines():
            line = line.strip()
            if line.startswith("vertex"):
                _, x, y, z = line.split()[:4]
                verts.append((float(x), float(y), float(z)))
                if len(verts) == 3:
                    tris.append(tuple(verts))
                    verts = []
        return tris
    (n,) = struct.unpack_from("<I", data, 80)
    off = 84
    for _ in range(n):
        v = struct.unpack_from("<12f", data, off)
        tris.append(((v[3], v[4], v[5]), (v[6], v[7], v[8]), (v[9], v[10], v[11])))
        off += 50
    return tris


def index_mesh(tris):
    """Deduplicate vertices -> (vertices, triangle index triples), dropping degenerate faces."""
    lut, verts, faces = {}, [], []
    for tri in tris:
        idx = []
        for v in tri:
            key = (round(v[0], 5), round(v[1], 5), round(v[2], 5))
            if key not in lut:
                lut[key] = len(verts)
                verts.append(key)
            idx.append(lut[key])
        if len(set(idx)) == 3:
            faces.append(tuple(idx))
    return verts, faces


def bbox(verts):
    xs, ys, zs = zip(*verts)
    return (min(xs), min(ys), min(zs)), (max(xs), max(ys), max(zs))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("-o", "--output", required=True, help="output .3mf path")
    ap.add_argument("--plate", type=float, default=256.0, help="square plate size in mm (Bambu X1/P1 = 256)")
    ap.add_argument("--gap", type=float, default=6.0, help="gap between objects in mm")
    ap.add_argument("--cols", type=int, default=0, help="optional max columns per row on build plate (0 = single row)")
    ap.add_argument("--keep-coords", action="store_true", help="preserve exact CAD coordinates (for assembly viewer)")
    ap.add_argument("items", nargs="+", help="STL files, each optionally preceded by --name NAME")
    # allow interleaved --name NAME file.stl pairs
    argv = sys.argv[1:]
    names, files, pending, rest = [], [], None, []
    i = 0
    while i < len(argv):
        if argv[i] == "--name":
            pending = argv[i + 1]
            i += 2
            continue
        if argv[i].lower().endswith(".stl"):
            files.append(argv[i])
            names.append(pending or os.path.splitext(os.path.basename(argv[i]))[0])
            pending = None
        else:
            rest.append(argv[i])
        i += 1
    args = ap.parse_args(rest + files)

    meshes = []
    for name, path in zip(names, files):
        if not os.path.exists(path) or os.path.getsize(path) == 0:
            continue
        verts, faces = index_mesh(read_stl(path))
        if not faces:
            if args.keep_coords:
                continue
            sys.exit(f"error: {path} has no triangles")
        meshes.append((name, verts, faces, bbox(verts)))

    if not meshes:
        sys.exit("error: no non-empty STL meshes provided")

    if args.keep_coords:
        placements = [(0.0, 0.0)] * len(meshes)
    else:
        cols = args.cols if args.cols > 0 else len(meshes)
        rows = [meshes[r : r + cols] for r in range(0, len(meshes), cols)]
        row_ws = [sum(b[1][0] - b[0][0] for _, _, _, b in row) + args.gap * (len(row) - 1) for row in rows]
        row_hs = [max(b[1][1] - b[0][1] for _, _, _, b in row) for row in rows]
        total_w = max(row_ws)
        total_h = sum(row_hs) + args.gap * (len(rows) - 1)
        if total_w > args.plate or total_h > args.plate:
            print(f"warning: layout {total_w:.1f} x {total_h:.1f} mm exceeds {args.plate} mm plate", file=sys.stderr)
        placements = []
        y_cursor = args.plate / 2 - total_h / 2
        for row, rw, rh in zip(rows, row_ws, row_hs):
            x_cursor = args.plate / 2 - rw / 2
            for _, _, _, (lo, hi) in row:
                w_obj = hi[0] - lo[0]
                h_obj = hi[1] - lo[1]
                placements.append((x_cursor, y_cursor + (rh - h_obj) / 2))
                x_cursor += w_obj + args.gap
            y_cursor += rh + args.gap

    objects, items = [], []
    for oid, ((name, verts, faces, (lo, hi)), (tx, ty)) in enumerate(zip(meshes, placements), start=1):
        if args.keep_coords:
            vx = "\n".join(f'     <vertex x="{x:.5f}" y="{y:.5f}" z="{z:.5f}"/>' for x, y, z in verts)
        else:
            # move mesh so its bbox min sits at origin; placement goes in the build transform
            vx = "\n".join(
                f'     <vertex x="{x - lo[0]:.5f}" y="{y - lo[1]:.5f}" z="{z - lo[2]:.5f}"/>' for x, y, z in verts
            )
        tr = "\n".join(f'     <triangle v1="{a}" v2="{b}" v3="{c}"/>' for a, b, c in faces)
        objects.append(
            f'  <object id="{oid}" name="{escape(name)}" type="model">\n   <mesh>\n    <vertices>\n{vx}\n'
            f"    </vertices>\n    <triangles>\n{tr}\n    </triangles>\n   </mesh>\n  </object>"
        )
        items.append(f'  <item objectid="{oid}" transform="1 0 0 0 1 0 0 0 1 {tx:.4f} {ty:.4f} 0"/>')
        print(f"  {name}: {len(verts)} verts, {len(faces)} tris, "
              f"{hi[0]-lo[0]:.2f} x {hi[1]-lo[1]:.2f} x {hi[2]-lo[2]:.2f} mm")

    model = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<model unit="millimeter" xml:lang="en-US" '
        'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n'
        ' <metadata name="Application">SlapRF device-case-design stl_to_3mf.py</metadata>\n'
        " <resources>\n" + "\n".join(objects) + "\n </resources>\n"
        " <build>\n" + "\n".join(items) + "\n </build>\n</model>\n"
    )
    content_types = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n'
        ' <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n'
        ' <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>\n'
        "</Types>\n"
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
        ' <Relationship Target="/3D/3dmodel.model" Id="rel0" '
        'Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n'
        "</Relationships>\n"
    )
    with zipfile.ZipFile(args.output, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", content_types)
        z.writestr("_rels/.rels", rels)
        z.writestr("3D/3dmodel.model", model)
    print(f"wrote {args.output} ({len(meshes)} objects)")


if __name__ == "__main__":
    main()
