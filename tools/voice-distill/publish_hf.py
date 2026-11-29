#!/usr/bin/env python3
"""Upload exported SlapRF Piper `.onnx` + `.onnx.json` models to Hugging Face Hub.

Reads `HF_TOKEN` from the environment, `~/.config/slaprf/hf.env`, or the cached
`hf auth login` token. Never commit tokens to Git.
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path
from typing import Optional

from huggingface_hub import HfApi


def resolve_hf_token() -> Optional[str]:
    if tok := os.environ.get("HF_TOKEN", "").strip():
        return tok
    for candidate in ("~/.hf_token", "~/.config/slaprf/hf.env"):
        env_file = Path(os.path.expanduser(candidate))
        if env_file.exists():
            for line in env_file.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if not line or line.startswith("#"):
                    continue
                if line.startswith("HF_TOKEN="):
                    return line.split("=", 1)[1].strip().strip('"').strip("'")
                if line.startswith("hf_"):
                    return line
    return None


DEFAULT_MODEL_CARD = """---
license: apache-2.0
language:
  - en
library_name: onnx
pipeline_tag: text-to-speech
tags:
  - piper
  - vits
  - onnx
  - tts
  - fpv
  - slaprf
---

# SlapRF Offline Neural Announcer Voices

Low-latency (`< 85 ms` CPU inference, `22,050 Hz`) **Piper VITS `medium`** ONNX voice models for the [SlapRF](https://slaprf.app) FPV Drone Race Timing System (`@diffusionstudio/piper-wasm`).

All synthesis runs 100% locally on-device in WebAssembly and Origin Private File System (OPFS) cache; zero cloud API calls occur during live races.

## Voices

| Model | Sample Rate | Quality | License |
| :--- | :--- | :--- | :--- |
| `en_US-slaprf_fola-medium.onnx` | `22,050 Hz` | `medium` (`60.6 MB`) | Apache-2.0 |
| `en_US-slaprf_orus-medium.onnx` | `22,050 Hz` | `medium` (`60.6 MB`) | Apache-2.0 |
"""


def main() -> None:
    parser = argparse.ArgumentParser(description="Upload SlapRF Piper ONNX voice to Hugging Face Hub")
    parser.add_argument("--repo-id", required=True, help="Target HF repo, e.g. <username>/slaprf-voices")
    parser.add_argument(
        "--export-dir",
        type=Path,
        required=True,
        help="Directory containing <voice-id>.onnx and <voice-id>.onnx.json",
    )
    parser.add_argument("--voice-id", required=True, help="Voice basename, e.g. en_US-slaprf_fola-medium")
    parser.add_argument("--private", action="store_true", help="Create repo as private if it does not exist")
    parser.add_argument("--write-card", action="store_true", help="Upload default README.md model card")
    args = parser.parse_args()

    onnx_file = args.export_dir / f"{args.voice_id}.onnx"
    json_file = args.export_dir / f"{args.voice_id}.onnx.json"
    license_file = args.export_dir / f"{args.voice_id}.license.md"
    if not onnx_file.exists() or not json_file.exists():
        raise SystemExit(f"Missing {onnx_file} or {json_file}")

    token = resolve_hf_token()
    api = HfApi(token=token)
    who = api.whoami()
    print(f"[hf-publish] Authenticated as: {who.get('name')}")

    api.create_repo(repo_id=args.repo_id, repo_type="model", private=args.private, exist_ok=True)

    if args.write_card:
        api.upload_file(
            path_or_fileobj=DEFAULT_MODEL_CARD.encode("utf-8"),
            path_in_repo="README.md",
            repo_id=args.repo_id,
            repo_type="model",
            commit_message="Update SlapRF voices model card",
        )

    files_to_upload = [json_file, onnx_file]
    if license_file.exists():
        files_to_upload.insert(0, license_file)

    for path in files_to_upload:
        print(f"[hf-publish] Uploading {path.name} ({path.stat().st_size / (1024 * 1024):.2f} MB) -> {args.repo_id}...")
        api.upload_file(
            path_or_fileobj=str(path),
            path_in_repo=path.name,
            repo_id=args.repo_id,
            repo_type="model",
            commit_message=f"Upload {path.name}",
        )

    base_url = f"https://huggingface.co/{args.repo_id}/resolve/main/{args.voice_id}.onnx"
    print(f"[hf-publish] Published! Direct CORS modelPath:\n  {base_url}")


if __name__ == "__main__":
    main()
