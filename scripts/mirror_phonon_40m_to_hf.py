#!/usr/bin/env python3
"""
Mirrors unmodified Gradium Phonon 40M language checkpoints (`es`, `fr`, `de`) and their
CC BY-NC 4.0 attribution `.license.md` + `LICENSE.txt` files into `kaack/slaprf-voices`
so SlapRF's browser Announcer can download them on demand after the user accepts CC BY-NC 4.0.

Prerequisites (one-time):
  1. Log into Hugging Face in your browser and click "Agree and access repository" on:
       - https://huggingface.co/gradium/phonon-40m-es
       - https://huggingface.co/gradium/phonon-40m-fr
       - https://huggingface.co/gradium/phonon-40m-de
  2. Export `HF_TOKEN=<token with write access to kaack/slaprf-voices>` (or `hf auth login`),
     and optionally `HF_SOURCE_TOKEN=<token that accepted the gated repos>` if different.
  3. Run:
       python3 scripts/mirror_phonon_40m_to_hf.py
"""

from __future__ import annotations

import os
import shutil
import sys
import tempfile
from pathlib import Path

try:
    from huggingface_hub import HfApi, hf_hub_download
except ImportError:
    sys.stderr.write(
        "Missing `huggingface_hub`. Install with: python3 -m pip install huggingface_hub\n"
    )
    sys.exit(1)

DEST_REPO = os.environ.get("SLAPRF_VOICES_REPO", "kaack/slaprf-voices")

MODELS = [
    {
        "model_id": "phonon-40m-es",
        "language_label": "Spanish",
        "upstream_repo": "gradium/phonon-40m-es",
        "upstream_sha": "3ffa68d07e8203f1058afb55cd376baf829b2e44",
    },
    {
        "model_id": "phonon-40m-fr",
        "language_label": "French",
        "upstream_repo": "gradium/phonon-40m-fr",
        "upstream_sha": "dfb11c3a9bf695b4276d3fa6a79c99030e96813e",
    },
    {
        "model_id": "phonon-40m-de",
        "language_label": "German",
        "upstream_repo": "gradium/phonon-40m-de",
        "upstream_sha": "4af226d8b0db2edc9d192378e044afa60a0477fb",
    },
]

UPSTREAM_FILES = ["model.q8.gguf", "tokenizer.json", "config.json"]


def build_license_md(spec: dict[str, str]) -> str:
    model_id = spec["model_id"]
    lang = spec["language_label"]
    repo = spec["upstream_repo"]
    sha = spec["upstream_sha"]
    return f"""---
title: "Phonon 40M ({lang}) · CC BY-NC 4.0"
version: "1.1"
provenance_label: "gradium/{model_id}"
provenance_url: "https://huggingface.co/{repo}"
lead: "none"
---

## 1. Attribution (Gradium · CC BY-NC 4.0)
Unmodified {model_id} weights (~71 MB) by Gradium (https://huggingface.co/{repo}, commit {sha[:12]}), licensed under CC BY-NC 4.0 (https://creativecommons.org/licenses/by-nc/4.0/). Speaker embeddings from gradium/phonon-voices (Apache 2.0).

## 2. Non-Commercial Use Only
Free to download, cache, share, and run for personal practice, hobbyists, and non-commercial club events. Commercial use requires separate authorization from Gradium (https://gradium.ai).

## 3. Responsible Use & Disclaimer
Do not use to impersonate real people or deceive listeners. Provided "as-is" without warranty of any kind.
"""


def build_license_txt(spec: dict[str, str]) -> str:
    return (
        f"Gradium Phonon 40M ({spec['language_label']})\n"
        f"Source: https://huggingface.co/{spec['upstream_repo']}\n"
        f"Commit: {spec['upstream_sha']}\n"
        f"Files redistributed unmodified: model.q8.gguf, tokenizer.json, config.json\n"
        f"License: Creative Commons Attribution-NonCommercial 4.0 International (CC BY-NC 4.0)\n"
        f"https://creativecommons.org/licenses/by-nc/4.0/\n"
    )


def main() -> None:
    write_token = os.environ.get("HF_TOKEN") or None
    read_token = os.environ.get("HF_SOURCE_TOKEN") or write_token
    api = HfApi(token=write_token)

    with tempfile.TemporaryDirectory(prefix="slaprf-phonon-mirror-") as tmp:
        stage_root = Path(tmp)
        for spec in MODELS:
            model_id = spec["model_id"]
            out_dir = stage_root / model_id
            out_dir.mkdir(parents=True, exist_ok=True)
            print(f"[{model_id}] Downloading unmodified q8 files from {spec['upstream_repo']}@{spec['upstream_sha'][:12]}...")
            for fname in UPSTREAM_FILES:
                cached = hf_hub_download(
                    repo_id=spec["upstream_repo"],
                    filename=fname,
                    revision=spec["upstream_sha"],
                    token=read_token,
                )
                shutil.copy2(cached, out_dir / fname)
            (out_dir / f"{model_id}.license.md").write_text(build_license_md(spec), encoding="utf-8")
            (out_dir / "LICENSE.txt").write_text(build_license_txt(spec), encoding="utf-8")

        print(f"Uploading phonon-40m-{{es,fr,de}} + CC BY-NC 4.0 attribution files to {DEST_REPO}...")
        api.upload_folder(
            repo_id=DEST_REPO,
            repo_type="model",
            folder_path=str(stage_root),
            commit_message="Add unmodified Gradium Phonon 40M (ES, FR, DE) q8 models with CC BY-NC 4.0 attribution",
        )
    print("Done!")


if __name__ == "__main__":
    main()
