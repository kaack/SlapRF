#!/usr/bin/env python3
"""Patch or inspect the ExpressLRS Backpack UID on an HDZero Goggles SD card.

Examples:
  hdzero-elrs-uid "morbid" --eject          # Set UID from binding phrase & eject SD card
  hdzero-elrs-uid "D6:A5:FA:FE:C8:29"       # Set explicit 6-byte hex UID
  hdzero-elrs-uid "214,165,250,254,200,41"  # Set explicit 6-byte decimal UID
  hdzero-elrs-uid --clear --eject           # Remove hardcoded UID (blank field-kit mode)
  hdzero-elrs-uid --show                    # Show current UID on the mounted SD card
"""

from __future__ import annotations

import argparse
import glob
import hashlib
import json
import os
import re
import struct
import subprocess
import sys
from pathlib import Path

OPTIONS_BLOCK_LEN = 512


def derive_uid_from_phrase(phrase: str) -> list[int]:
    digest = bytearray(hashlib.md5(f'-DMY_BINDING_PHRASE="{phrase}"'.encode("utf-8")).digest()[:6])
    digest[0] &= ~0x01  # Unicast MAC required by ExpressLRS Backpack
    return list(digest)


def parse_uid_or_phrase(raw: str) -> tuple[list[int], str]:
    s = raw.strip()
    if not s:
        raise ValueError("Empty binding phrase or UID.")

    # 12 contiguous hex chars (e.g. D6A5FAFEC829)
    if re.fullmatch(r"[0-9a-fA-F]{12}", s):
        b = [int(s[i : i + 2], 16) for i in range(0, 12, 2)]
        b[0] &= ~0x01
        return b, "hex UID"

    # 6 separated tokens (colon/hyphen hex or comma/space decimal)
    tokens = [t for t in re.split(r"[,:\-\s]+", s) if t]
    if len(tokens) == 6:
        if ":" in s or "-" in s or any(re.search(r"[a-fA-F]", t) or t.lower().startswith("0x") for t in tokens):
            try:
                b = [int(t, 16) for t in tokens]
                if all(0 <= x <= 255 for x in b):
                    b[0] &= ~0x01
                    return b, "hex UID"
            except ValueError:
                pass
        elif all(t.isdigit() for t in tokens):
            b = [int(t, 10) for t in tokens]
            if all(0 <= x <= 255 for x in b):
                b[0] &= ~0x01
                return b, "decimal UID"

    return derive_uid_from_phrase(s), f'binding phrase "{s}"'


def find_firmware_file(explicit_file: str | None, explicit_volume: str | None) -> tuple[Path, Path | None]:
    if explicit_file:
        p = Path(explicit_file).expanduser().resolve()
        if not p.is_file():
            raise FileNotFoundError(f"Firmware file not found: {p}")
        return p, None

    if explicit_volume:
        vol = Path(explicit_volume).expanduser().resolve()
        p = vol / "ELRS" / "firmware.bin"
        if not p.is_file():
            raise FileNotFoundError(f"ELRS/firmware.bin not found in volume: {vol}")
        return p, vol

    candidates: list[tuple[Path, Path]] = []
    for vol_str in sorted(glob.glob("/Volumes/*")):
        vol = Path(vol_str)
        if vol.name == "Macintosh HD" or not vol.is_dir():
            continue
        fw = vol / "ELRS" / "firmware.bin"
        if fw.is_file():
            candidates.append((fw, vol))

    if not candidates:
        raise FileNotFoundError(
            "No mounted SD card with ELRS/firmware.bin found under /Volumes/. "
            "Insert the HDZero SD card or pass --file /path/to/firmware.bin."
        )
    if len(candidates) > 1:
        names = ", ".join(str(v) for _, v in candidates)
        raise RuntimeError(f"Multiple SD cards with ELRS/firmware.bin found ({names}); pass --volume.")
    return candidates[0]


def find_options_offset(data: bytes) -> int:
    if len(data) < 24 + OPTIONS_BLOCK_LEN or data[0] != 0xE9:
        raise ValueError("File is not a valid ESP32 firmware.bin image (missing 0xE9 magic).")
    seg_count = data[1]
    hash_appended = data[23] == 1
    pos = 24
    for _ in range(seg_count):
        if pos + 8 > len(data):
            raise ValueError("Truncated ESP32 segment header.")
        seg_len = struct.unpack_from("<I", data, pos + 4)[0]
        pos += 8 + seg_len
        if pos > len(data):
            raise ValueError("Truncated ESP32 segment payload.")
    pos += 15 - (pos % 16)
    img_end = pos + 1 + (32 if hash_appended else 0)
    if len(data) - img_end != OPTIONS_BLOCK_LEN:
        raise ValueError(
            f"Unexpected trailing options size ({len(data) - img_end} bytes; expected {OPTIONS_BLOCK_LEN})."
        )
    return img_end


def format_uid(uid: list[int]) -> str:
    hex_str = ":".join(f"{b:02X}" for b in uid)
    dec_str = ",".join(str(b) for b in uid)
    return f"{hex_str}  (decimal: {dec_str})"


def main() -> int:
    ap = argparse.ArgumentParser(description="Set or inspect ExpressLRS Backpack UID on an HDZero Goggles SD card.")
    ap.add_argument("value", nargs="?", help='Binding phrase (e.g. "morbid") or 6-byte UID (hex or decimal)')
    ap.add_argument("--show", action="store_true", help="Inspect current options/UID without modifying the file")
    ap.add_argument("--clear", action="store_true", help="Remove hardcoded UID (restore blank-UID field kit mode)")
    ap.add_argument("--eject", action="store_true", help="Safely eject the SD card after patching (macOS)")
    ap.add_argument("--volume", help="Path to mounted SD card volume (e.g. /Volumes/HDZERO)")
    ap.add_argument("--file", help="Path to ELRS/firmware.bin directly")
    args = ap.parse_args()

    if not args.show and not args.clear and not args.value:
        ap.error("Provide a binding phrase/UID, or use --show or --clear.")

    try:
        fw_path, vol_path = find_firmware_file(args.file, args.volume)
        data = bytearray(fw_path.read_bytes())
        opts_off = find_options_offset(bytes(data))
        raw_json = bytes(data[opts_off:]).split(b"\x00", 1)[0].decode("utf-8")
        opts = json.loads(raw_json)
    except Exception as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    if args.show:
        print(f"File:    {fw_path}")
        print(f"Product: {opts.get('product-name', '(unknown)')}")
        print(f"Discrim: {opts.get('flash-discriminator')}")
        if isinstance(opts.get("uid"), list) and len(opts["uid"]) == 6:
            print(f"UID:     {format_uid(opts['uid'])}")
        else:
            print("UID:     (none — blank/bind-mode firmware)")
        return 0

    if args.clear:
        opts.pop("uid", None)
        action_desc = "Cleared hardcoded UID (blank field-kit mode)"
    else:
        try:
            uid, source = parse_uid_or_phrase(args.value)
        except Exception as exc:
            print(f"Error: {exc}", file=sys.stderr)
            return 1
        opts["uid"] = uid
        action_desc = f"Set UID from {source}: {format_uid(uid)}"

    opts["flash-discriminator"] = (int(opts.get("flash-discriminator", 1133052105)) + 1) & 0x7FFFFFFF
    encoded = json.dumps(opts, separators=(",", ":")).encode("utf-8")
    if len(encoded) >= OPTIONS_BLOCK_LEN:
        print("Error: encoded options JSON exceeds 512 bytes.", file=sys.stderr)
        return 1

    data[opts_off:] = encoded + b"\x00" * (OPTIONS_BLOCK_LEN - len(encoded))
    with open(fw_path, "wb") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())

    print(f"File:    {fw_path}")
    print(f"Result:  {action_desc}")
    print(f"Options: {encoded.decode('utf-8')}")

    if args.eject and vol_path is not None:
        res = subprocess.run(["diskutil", "eject", str(vol_path)], capture_output=True, text=True)
        if res.returncode == 0:
            print(f"Ejected: {vol_path}")
        else:
            print(f"Warning: could not eject {vol_path}: {res.stderr.strip()}", file=sys.stderr)
            return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
