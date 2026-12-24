"""PlatformIO pre-build script: gzip-compresses web/index.html into include/web_portal_gz.h."""

import gzip
import os

Import("env")  # noqa: F821 (injected by PlatformIO SCons)

project_dir = env.subst("$PROJECT_DIR")
src_html = os.path.join(project_dir, "web", "index.html")
out_dir = os.path.join(project_dir, "include")
out_hdr = os.path.join(out_dir, "web_portal_gz.h")

os.makedirs(out_dir, exist_ok=True)

with open(src_html, "rb") as f:
    raw = f.read()

gz = gzip.compress(raw, compresslevel=9, mtime=0)

lines = [
    "// Auto-generated at compile time from web/index.html by scripts/embed_web.py",
    "#pragma once",
    "#include <Arduino.h>",
    f"static constexpr size_t INDEX_HTML_GZ_LEN = {len(gz)};",
    "static const uint8_t INDEX_HTML_GZ[] PROGMEM = {",
]

for i in range(0, len(gz), 16):
    chunk = ", ".join(f"0x{b:02X}" for b in gz[i : i + 16])
    lines.append(f"  {chunk},")

lines.append("};")
content = "\n".join(lines) + "\n"

# Only rewrite if changed so incremental builds skip unnecessary recompilation
if not os.path.exists(out_hdr) or open(out_hdr, "r", encoding="utf-8").read() != content:
    with open(out_hdr, "w", encoding="utf-8") as f:
        f.write(content)
    print(f"[embed_web] {src_html} ({len(raw)} B) -> {out_hdr} ({len(gz)} B gzip)")
