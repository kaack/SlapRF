#!/usr/bin/env python3
"""Build a genuine multi-plate Bambu Studio Print Profile .3mf for MakerWorld.

Profile preset:
  - Printer:  Bambu Lab X1 Carbon 0.4 nozzle (256 x 256 x 256 mm, Textured PEI Plate)
  - Process:  0.20mm Standard @BBL X1C (0.20 mm layer height, 2 walls, 15% grid/gyroid standard infill, NO supports)
  - Filament: Bambu PLA Basic @BBL X1C

Each variant in cases/<board_id>/variants.tsv becomes its own named Plate (Plate 1, Plate 2, ...)
inside a single Bambu Studio project .3mf, validated by slicing every plate through bambu-studio CLI.
"""
import argparse
import glob
import io
import json
import os
import re
import shutil
import subprocess
import sys
import uuid
import xml.etree.ElementTree as ET
import zipfile
from PIL import Image

BBL_PROFILES_DIR = "/snap/bambu-studio/current/opt/bambu-studio/resources/profiles/BBL"
BAMBU_BIN = "/snap/bin/bambu-studio"
NS_CORE = "http://schemas.microsoft.com/3dmanufacturing/core/2015/02"
NS_PROD = "http://schemas.microsoft.com/3dmanufacturing/production/2015/06"
NS_BBL = "http://schemas.bambulab.com/package/2021"

ET.register_namespace("", NS_CORE)
ET.register_namespace("BambuStudio", NS_BBL)
ET.register_namespace("p", NS_PROD)


def build_profile_lookup(root_dir):
    lut = {}
    for sub in ("machine", "process", "filament"):
        for p in glob.glob(os.path.join(root_dir, sub, "*.json")):
            try:
                data = json.load(open(p, "r", encoding="utf-8"))
                name = data.get("name") or os.path.splitext(os.path.basename(p))[0]
                lut[(sub, name)] = data
            except Exception:
                pass
    return lut


def resolve_inherited_json(lut, category, name):
    chain = []
    cur = name
    seen = set()
    while cur and cur not in seen:
        seen.add(cur)
        d = lut.get((category, cur))
        if not d:
            break
        chain.append(d)
        cur = d.get("inherits", "")
    merged = {}
    for d in reversed(chain):
        merged.update(d)
    merged.pop("inherits", None)
    merged["from"] = "system"
    return merged


def variant_plate_label(stem, assign):
    m = re.search(r'variant="([^"]+)"', assign)
    v = (m.group(1) if m else stem).lower()
    if v == "ceramic" or stem.endswith("-ceramic"):
        return "Ceramic"
    if v == "pcb" or stem.endswith("-pcb") or (v == "pcb" or stem == "slaprf-case-waveshare-esp32-c5-pico"):
        return "PCB-ANT"
    if v == "sma" or stem.endswith("-sma"):
        return "SMA-ANT"
    return "FPC-ANT"


def make_square_png(src_path, size):
    im = Image.open(src_path).convert("RGBA")
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    im.thumbnail((int(size * 0.90), int(size * 0.90)), Image.Resampling.LANCZOS)
    canvas.paste(im, ((size - im.width) // 2, (size - im.height) // 2), im)
    buf = io.BytesIO()
    canvas.save(buf, format="PNG")
    return buf.getvalue()


def build_case_profile(case_dir, work_dir, out_3mf):
    lut = build_profile_lookup(BBL_PROFILES_DIR)
    mach = resolve_inherited_json(lut, "machine", "Bambu Lab X1 Carbon 0.4 nozzle")
    proc = resolve_inherited_json(lut, "process", "0.20mm Standard @BBL X1C")
    fila = resolve_inherited_json(lut, "filament", "Bambu PLA Basic @BBL X1C")

    proc["enable_support"] = "0"
    proc["sparse_infill_density"] = "15%"
    proc["curr_bed_type"] = "Textured PEI Plate"

    os.makedirs(work_dir, exist_ok=True)
    mach_p = os.path.join(work_dir, "machine_x1c.json")
    proc_p = os.path.join(work_dir, "process_020_std.json")
    fila_p = os.path.join(work_dir, "filament_pla.json")
    json.dump(mach, open(mach_p, "w"), indent=2)
    json.dump(proc, open(proc_p, "w"), indent=2)
    json.dump(fila, open(fila_p, "w"), indent=2)

    variants = []
    with open(os.path.join(case_dir, "variants.tsv"), "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            parts = line.split("\t")
            stem = parts[0].strip()
            assign = parts[1].strip() if len(parts) > 1 else ""
            variants.append((stem, variant_plate_label(stem, assign)))

    if not variants:
        raise RuntimeError(f"no variants in {case_dir}/variants.tsv")

    # 1. Arrange & slice each variant individually on X1C 256x256 so each variant gets exact
    # centered build coordinates, object meshes, and plate_i.json bounding boxes.
    single_3mfs = []
    for idx, (stem, label) in enumerate(variants, start=1):
        src_3mf = os.path.join(case_dir, f"{stem}.3mf")
        tmp_name = f"single_{idx}.3mf"
        tmp_out = os.path.join(work_dir, tmp_name)
        if os.path.exists(tmp_out):
            os.remove(tmp_out)
        subprocess.run(
            [
                BAMBU_BIN,
                "--load-settings", f"{mach_p};{proc_p}",
                "--load-filaments", fila_p,
                "--arrange", "1",
                "--orient", "0",
                "--slice", "0",
                "--outputdir", work_dir,
                "--export-3mf", tmp_name,
                src_3mf,
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        single_3mfs.append((idx, stem, label, tmp_out))

    # Bambu Studio arranges multi-plate X1C (256x256) beds on a 2-column grid with stride 256 * 1.2 = 307.2 mm:
    #   Plate 1: (0, 0), Plate 2: (+307.2, 0), Plate 3: (0, -307.2), Plate 4: (+307.2, -307.2)
    PLATE_STRIDE = 256.0 * 1.2

    base_z = zipfile.ZipFile(single_3mfs[0][3], "r")
    proj_cfg = base_z.read("Metadata/project_settings.config")
    fila_seq = base_z.read("Metadata/filament_sequence.json")
    cut_xml = base_z.read("Metadata/cut_information.xml")

    combined_objects_models = {}
    rels_3d_lines = []
    res_xml_blocks = []
    build_item_lines = []
    ms_object_blocks = []
    ms_plate_blocks = []
    assemble_lines = []
    plate_assets = {}

    next_mesh_file_idx = 1
    next_obj_id = 2
    next_part_id = 1
    next_identify_id = 10

    for plate_idx, stem, label, s3mf in single_3mfs:
        col = (plate_idx - 1) % 2
        row = (plate_idx - 1) // 2
        dx = col * PLATE_STRIDE
        dy = -row * PLATE_STRIDE
        zf = zipfile.ZipFile(s3mf, "r")
        root_3d = ET.fromstring(zf.read("3D/3dmodel.model"))
        ms_root = ET.fromstring(zf.read("Metadata/model_settings.config"))
        pj = json.loads(zf.read("Metadata/plate_1.json").decode("utf-8"))
        pj["bed_type"] = "textured_plate"

        # Map old component path & old object id -> globally unique (2*k-1 part id, 2*k parent id)
        path_map = {}
        part_id_by_old_path = {}
        for name in sorted(zf.namelist()):
            if name.startswith("3D/Objects/") and name.endswith(".model"):
                k = next_mesh_file_idx
                next_mesh_file_idx += 1
                part_oid = str(2 * k - 1)
                new_rel = f"3D/Objects/object_{k}.model"
                path_map["/" + name] = "/" + new_rel
                part_id_by_old_path["/" + name] = part_oid
                raw_m = zf.read(name).decode("utf-8")
                raw_m = re.sub(r'<object id="\d+"', f'<object id="{part_oid}"', raw_m, count=1)
                combined_objects_models[new_rel] = raw_m.encode("utf-8")
                rels_3d_lines.append(
                    f' <Relationship Target="/{new_rel}" Id="rel-{k}" '
                    f'Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>'
                )

        oid_map = {}
        part_oid_by_new_oid = {}
        res_el = root_3d.find(f"{{{NS_CORE}}}resources")
        for obj_el in res_el.findall(f"{{{NS_CORE}}}object"):
            old_oid = obj_el.attrib["id"]
            comp = obj_el.find(f"{{{NS_CORE}}}components/{{{NS_CORE}}}component")
            old_p = comp.attrib.get(f"{{{NS_PROD}}}path", "")
            new_p = path_map[old_p]
            part_oid = part_id_by_old_path[old_p]
            new_oid = str(int(part_oid) + 1)
            oid_map[old_oid] = new_oid
            part_oid_by_new_oid[new_oid] = part_oid
            res_xml_blocks.append(
                f'  <object id="{new_oid}" p:UUID="{uuid.uuid4()}" type="model">\n'
                f'   <components>\n'
                f'    <component p:path="{new_p}" objectid="{part_oid}" p:UUID="{uuid.uuid4()}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>\n'
                f'   </components>\n'
                f'  </object>'
            )

        build_el = root_3d.find(f"{{{NS_CORE}}}build")
        for item_el in build_el.findall(f"{{{NS_CORE}}}item"):
            old_oid = item_el.attrib["objectid"]
            new_oid = oid_map[old_oid]
            tf = item_el.attrib["transform"].split()
            tx = float(tf[9]) + dx
            ty = float(tf[10]) + dy
            tz = float(tf[11])
            tf_str = " ".join(tf[:9] + [f"{tx:.5f}", f"{ty:.5f}", f"{tz:.5f}"])
            build_item_lines.append(
                f'  <item objectid="{new_oid}" p:UUID="{uuid.uuid4()}" transform="{tf_str}" printable="1"/>'
            )
            assemble_lines.append(
                f'   <assemble_item object_id="{new_oid}" instance_id="0" transform="1 0 0 0 1 0 0 0 1 {tx:.5f} {ty:.5f} {tz:.5f}" offset="0 0 0" />'
            )

        for ms_obj in ms_root.findall("object"):
            old_oid = ms_obj.attrib["id"]
            new_oid = oid_map[old_oid]
            ms_obj.attrib["id"] = new_oid
            for pt in ms_obj.findall("part"):
                pt.attrib["id"] = part_oid_by_new_oid[new_oid]
                pt.attrib["uuid"] = str(uuid.uuid4())
            ms_object_blocks.append("  " + ET.tostring(ms_obj, encoding="unicode").strip())

        inst_lines = []
        ms_plate = ms_root.find("plate")
        for mi in ms_plate.findall("model_instance"):
            old_oid = None
            for md in mi.findall("metadata"):
                if md.attrib.get("key") == "object_id":
                    old_oid = md.attrib["value"]
            new_oid = oid_map[old_oid]
            ident_id = next_identify_id
            next_identify_id += 5
            inst_lines.append(
                f'    <model_instance>\n'
                f'      <metadata key="object_id" value="{new_oid}"/>\n'
                f'      <metadata key="instance_id" value="0"/>\n'
                f'      <metadata key="identify_id" value="{ident_id}"/>\n'
                f'    </model_instance>'
            )

        ms_plate_blocks.append(
            f'  <plate>\n'
            f'    <metadata key="plater_id" value="{plate_idx}"/>\n'
            f'    <metadata key="plater_name" value="{label}"/>\n'
            f'    <metadata key="locked" value="false"/>\n'
            f'    <metadata key="filament_map_mode" value="Auto For Flush"/>\n'
            f'    <metadata key="filament_maps" value="1"/>\n'
            f'    <metadata key="filament_volume_maps" value="0"/>\n'
            f'    <metadata key="thumbnail_file" value="Metadata/plate_{plate_idx}.png"/>\n'
            f'    <metadata key="thumbnail_no_light_file" value="Metadata/plate_no_light_{plate_idx}.png"/>\n'
            f'    <metadata key="top_file" value="Metadata/top_{plate_idx}.png"/>\n'
            f'    <metadata key="pick_file" value="Metadata/pick_{plate_idx}.png"/>\n'
            + "\n".join(inst_lines) + "\n"
            f'  </plate>'
        )

        plate_img = os.path.join(case_dir, "images", f"{stem}-plate.png")
        top_img = os.path.join(case_dir, "images", f"{stem}-top.png")
        p512 = make_square_png(plate_img, 512)
        p128 = make_square_png(plate_img, 128)
        t512 = make_square_png(top_img, 512)
        plate_assets[f"Metadata/plate_{plate_idx}.png"] = p512
        plate_assets[f"Metadata/plate_{plate_idx}_small.png"] = p128
        plate_assets[f"Metadata/plate_no_light_{plate_idx}.png"] = p512
        plate_assets[f"Metadata/top_{plate_idx}.png"] = t512
        plate_assets[f"Metadata/pick_{plate_idx}.png"] = t512
        plate_assets[f"Metadata/plate_{plate_idx}.json"] = json.dumps(pj).encode("utf-8")

    model_3d_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        f'<model unit="millimeter" xml:lang="en-US" xmlns="{NS_CORE}" '
        f'xmlns:BambuStudio="{NS_BBL}" xmlns:p="{NS_PROD}" requiredextensions="p">\n'
        ' <metadata name="Application">BambuStudio-02.09.02.62</metadata>\n'
        ' <metadata name="BambuStudio:3mfVersion">1</metadata>\n'
        ' <metadata name="Title"></metadata>\n'
        ' <resources>\n' + "\n".join(res_xml_blocks) + '\n </resources>\n'
        f' <build p:UUID="{uuid.uuid4()}">\n' + "\n".join(build_item_lines) + '\n </build>\n'
        '</model>\n'
    ).encode("utf-8")

    rels_3d_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
        + "\n".join(rels_3d_lines) + "\n</Relationships>\n"
    ).encode("utf-8")

    ms_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<config>\n'
        + "\n".join(ms_object_blocks) + "\n"
        + "\n".join(ms_plate_blocks) + "\n"
        + "  <assemble>\n" + "\n".join(assemble_lines) + "\n  </assemble>\n"
        + "</config>\n"
    ).encode("utf-8")

    root_rels = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
        ' <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>',
        ' <Relationship Target="/Metadata/plate_1.png" Id="rel-2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail"/>',
    ]
    rel_n = 3
    for plate_idx, _, _, _ in single_3mfs:
        root_rels.append(f' <Relationship Target="/Metadata/plate_{plate_idx}.png" Id="rel-{rel_n}" Type="http://schemas.bambulab.com/package/2021/cover-thumbnail-middle"/>')
        rel_n += 1
        root_rels.append(f' <Relationship Target="/Metadata/plate_{plate_idx}_small.png" Id="rel-{rel_n}" Type="http://schemas.bambulab.com/package/2021/cover-thumbnail-small"/>')
        rel_n += 1
    root_rels.append("</Relationships>")

    content_types = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n'
        ' <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n'
        ' <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>\n'
        ' <Default Extension="png" ContentType="image/png"/>\n'
        ' <Default Extension="gcode" ContentType="text/x.gcode"/>\n'
        '</Types>\n'
    ).encode("utf-8")

    slice_info = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<config>\n'
        '  <header>\n'
        '    <header_item key="X-BBL-Client-Type" value="slicer"/>\n'
        '    <header_item key="X-BBL-Client-Version" value="02.09.02.62"/>\n'
        '  </header>\n'
        '</config>\n'
    ).encode("utf-8")

    os.makedirs(os.path.dirname(os.path.abspath(out_3mf)), exist_ok=True)
    with zipfile.ZipFile(out_3mf, "w", zipfile.ZIP_DEFLATED) as zout:
        zout.writestr("[Content_Types].xml", content_types)
        zout.writestr("_rels/.rels", "\n".join(root_rels).encode("utf-8"))
        zout.writestr("3D/3dmodel.model", model_3d_xml)
        zout.writestr("3D/_rels/3dmodel.model.rels", rels_3d_xml)
        for rel_p, mbytes in combined_objects_models.items():
            zout.writestr(rel_p, mbytes)
        zout.writestr("Metadata/project_settings.config", proj_cfg)
        zout.writestr("Metadata/model_settings.config", ms_xml)
        zout.writestr("Metadata/slice_info.config", slice_info)
        zout.writestr("Metadata/filament_sequence.json", fila_seq)
        zout.writestr("Metadata/cut_information.xml", cut_xml)
        for rel_p, abytes in plate_assets.items():
            zout.writestr(rel_p, abytes)

    # Verify by slicing ALL plates of out_3mf in Bambu Studio CLI to guarantee 0 outside/collision errors!
    verify_out = os.path.join(work_dir, "verify_sliced.3mf")
    if os.path.exists(verify_out):
        os.remove(verify_out)
    subprocess.run(
        [
            BAMBU_BIN,
            "--arrange", "0",
            "--orient", "0",
            "--slice", "0",
            "--outputdir", work_dir,
            "--export-3mf", "verify_sliced.3mf",
            out_3mf,
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    vz = zipfile.ZipFile(verify_out, "r")
    v_si = ET.fromstring(vz.read("Metadata/slice_info.config"))
    sliced_plates = v_si.findall("plate")
    if len(sliced_plates) != len(single_3mfs):
        raise RuntimeError(f"{out_3mf}: expected {len(single_3mfs)} sliced plates, got {len(sliced_plates)}")
    for sp in sliced_plates:
        outside = any(m.attrib.get("key") == "outside" and m.attrib.get("value") == "true" for m in sp.findall("metadata"))
        sup = any(m.attrib.get("key") == "support_used" and m.attrib.get("value") == "true" for m in sp.findall("metadata"))
        if outside:
            raise RuntimeError(f"{out_3mf}: plate has objects outside bed!")
        if sup:
            raise RuntimeError(f"{out_3mf}: plate unexpectedly used supports!")

    labels = ", ".join(f"Plate {i}: {lbl}" for i, _, lbl, _ in single_3mfs)
    print(f"[build_bambu_profile] OK {out_3mf} ({os.path.getsize(out_3mf) // 1024} KB) -> {labels}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--case-dir", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--work-dir", default=os.path.expanduser("~/snap/bambu-studio/common/profile_build"))
    args = ap.parse_args()
    case_work = os.path.join(args.work_dir, os.path.basename(os.path.normpath(args.case_dir)))
    if os.path.exists(case_work):
        shutil.rmtree(case_work)
    build_case_profile(args.case_dir, case_work, args.out)


if __name__ == "__main__":
    main()
