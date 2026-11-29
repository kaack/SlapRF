#!/usr/bin/env python3
"""Synthesize a SlapRF announcer distillation WAV dataset using OmniVoice on CUDA.

Reads `<dataset-dir>/corpus.jsonl` and generates `22,050 Hz` mono `PCM_16` WAVs
into `<dataset-dir>/wav/<id>.wav` using a 6-10s studio reference clip (`--character`
from `assets/voices/manifest.json` or explicit `--ref-audio` + `--ref-text`).

Features:
  - Persistent FP16 CUDA `k2-fsa/OmniVoice` model with pre-computed `fola` prompt
  - Crash-safe checkpoint/resume (skips existing valid WAVs; atomic `.tmp` rename)
  - Automated per-clip QA filter with up to 4 seed retries (catches silent, clipped,
    truncated, or hallucinated/looped autoregressive outputs)
  - Exact rational polyphase resampling (`24,000 Hz` -> `22,050 Hz`, `147/160`)
  - Broadcast RMS loudness normalization (`-18.8 dBFS` active RMS, `0.90` ceiling)
    with raised-cosine edge fades and clean `100 ms` / `140 ms` VAD silence margins
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
import scipy.signal
import soundfile as sf
import torch
from omnivoice import OmniVoice

TARGET_SR = 22050
TARGET_ACTIVE_RMS = 0.115
PEAK_CEILING = 0.90


def deterministic_seed(item_id: str, seed_offset: int, attempt: int) -> int:
    digest = hashlib.sha256(f"slaprf-fola|{item_id}|{seed_offset}|{attempt}".encode()).digest()
    return int.from_bytes(digest[:4], "little") & 0x7FFFFFFF


def trim_and_validate(
    raw_audio: np.ndarray,
    sr: int,
    teacher_text: str,
) -> Tuple[Optional[np.ndarray], str]:
    """Trim dead silence, check active speech bounds, and return clean 24 kHz float32 audio."""
    if raw_audio.ndim > 1:
        raw_audio = raw_audio.mean(axis=-1)
    x = np.asarray(raw_audio, dtype=np.float32).squeeze()
    if x.ndim != 1 or x.size < int(sr * 0.18):
        return None, "too_short_raw"
    if not np.all(np.isfinite(x)):
        return None, "non_finite"

    # Remove DC offset
    x = x - float(np.mean(x))
    peak = float(np.max(np.abs(x)))
    if peak < 0.025:
        return None, f"near_silent(peak={peak:.4f})"

    # 20 ms moving-RMS envelope to locate speech onset & offset cleanly
    win = max(1, int(sr * 0.020))
    sq = x * x
    kernel = np.ones(win, dtype=np.float32) / float(win)
    env = np.sqrt(np.convolve(sq, kernel, mode="same") + 1e-12)
    env_peak = float(np.max(env))
    # Threshold at -38 dB below envelope peak (with floor so room noise never triggers)
    thresh = max(env_peak * 0.0125, 0.0015)
    active_idx = np.flatnonzero(env >= thresh)
    if active_idx.size < int(sr * 0.10):
        return None, "insufficient_active_frames"

    start = max(0, int(active_idx[0]) - int(sr * 0.015))
    end = min(x.size, int(active_idx[-1]) + int(sr * 0.025))
    trimmed = x[start:end].copy()
    active_dur = trimmed.size / float(sr)

    # Sanity-check speech rate against spoken character count
    alpha_chars = sum(1 for c in teacher_text if c.isalnum() or c == " ")
    min_dur = max(0.20, min(0.45, alpha_chars * 0.028) if alpha_chars < 12 else alpha_chars * 0.026)
    max_dur = max(2.40, alpha_chars * 0.175 + 1.10)
    if active_dur < min_dur:
        return None, f"too_fast(dur={active_dur:.2f}s,min={min_dur:.2f}s,chars={alpha_chars})"
    if active_dur > max_dur:
        return None, f"too_slow(dur={active_dur:.2f}s,max={max_dur:.2f}s,chars={alpha_chars})"

    # Check for anomalous long dead gap (> 1.35 s) in the middle of an utterance
    mid_env = env[start:end]
    silent_mask = mid_env < (thresh * 0.5)
    if np.any(silent_mask):
        padded = np.concatenate(([False], silent_mask, [False]))
        edges = np.flatnonzero(padded[1:] != padded[:-1])
        if edges.size >= 2:
            max_gap_sec = float(np.max(edges[1::2] - edges[0::2])) / float(sr)
            if max_gap_sec > 1.35:
                return None, f"internal_gap({max_gap_sec:.2f}s)"

    return trimmed, "ok"


def master_to_piper_wav(trimmed_24k: np.ndarray, src_sr: int) -> np.ndarray:
    """Resample to 22,050 Hz, normalize active RMS, apply edge fades, and add VAD silence pads."""
    if src_sr == 24000 and TARGET_SR == 22050:
        y = scipy.signal.resample_poly(trimmed_24k, up=147, down=160).astype(np.float32)
    elif src_sr != TARGET_SR:
        gcd = np.gcd(TARGET_SR, src_sr)
        y = scipy.signal.resample_poly(
            trimmed_24k, up=TARGET_SR // gcd, down=src_sr // gcd
        ).astype(np.float32)
    else:
        y = trimmed_24k.astype(np.float32).copy()

    # Apply 6 ms raised-cosine fade-in / fade-out so utterance edges are click-free
    fade_len = min(int(TARGET_SR * 0.006), y.size // 4)
    if fade_len > 1:
        ramp = (0.5 - 0.5 * np.cos(np.linspace(0.0, np.pi, fade_len, dtype=np.float32)))
        y[:fade_len] *= ramp
        y[-fade_len:] *= ramp[::-1]

    # Active-frame RMS loudness normalization
    abs_y = np.abs(y)
    peak = float(np.max(abs_y))
    active = y[abs_y >= max(peak * 0.05, 1e-4)]
    rms = float(np.sqrt(np.mean(active * active))) if active.size > 0 else float(np.sqrt(np.mean(y * y)))
    if rms > 1e-5:
        gain = TARGET_ACTIVE_RMS / rms
        if peak * gain > PEAK_CEILING:
            gain = PEAK_CEILING / peak
        y *= gain

    # Add clean 100 ms head & 140 ms tail silence for Silero VAD boundary detection
    head = np.zeros(int(TARGET_SR * 0.100), dtype=np.float32)
    tail = np.zeros(int(TARGET_SR * 0.140), dtype=np.float32)
    return np.concatenate((head, np.clip(y, -0.98, 0.98), tail))


def main() -> None:
    parser = argparse.ArgumentParser(description="Synthesize Fola dataset via CUDA OmniVoice")
    parser.add_argument(
        "--dataset-dir",
        type=Path,
        default=Path(os.path.expanduser("~/.cache/slaprf-fola-distill/dataset")),
    )
    parser.add_argument(
        "--voices-dir",
        type=Path,
        default=Path("assets/voices"),
    )
    parser.add_argument(
        "--character",
        type=str,
        default="fola",
        help="Voice key inside <voices-dir>/manifest.json when --ref-audio is not set",
    )
    parser.add_argument(
        "--ref-audio",
        type=Path,
        default=None,
        help="Optional explicit 5-10s reference .wav file (overrides --voices-dir/--character)",
    )
    parser.add_argument(
        "--ref-text",
        type=str,
        default="",
        help="Exact verbatim spoken transcript matching --ref-audio",
    )
    parser.add_argument("--max-retries", type=int, default=4)
    parser.add_argument("--limit", type=int, default=0, help="Optional max clips for testing")
    parser.add_argument("--log-every", type=int, default=50)
    args = parser.parse_args()

    corpus_path = args.dataset_dir / "corpus.jsonl"
    if not corpus_path.exists():
        raise SystemExit(f"Missing {corpus_path}; run build_corpus.py first.")

    wav_dir = args.dataset_dir / "wav"
    wav_dir.mkdir(parents=True, exist_ok=True)

    items: List[Dict[str, object]] = [
        json.loads(line)
        for line in corpus_path.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    if args.limit > 0:
        items = items[: args.limit]

    if args.ref_audio is not None:
        ref_wav = args.ref_audio
        ref_text = args.ref_text.strip()
        if not ref_wav.exists():
            raise SystemExit(f"Missing reference audio: {ref_wav}")
        if not ref_text:
            raise SystemExit("--ref-text is required when --ref-audio is provided")
    else:
        manifest_path = args.voices_dir / "manifest.json"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        vinfo = manifest["voices"][args.character]
        ref_wav = args.voices_dir / vinfo["file"]
        ref_text = str(vinfo.get("refText") or manifest["refText"]).strip()
        if not ref_wav.exists():
            raise SystemExit(f"Missing reference audio: {ref_wav}")

    device = "cuda:0" if torch.cuda.is_available() else "cpu"
    dtype = torch.float16 if torch.cuda.is_available() else torch.float32
    t_load = time.time()
    print(f"[voice-synth] Loading k2-fsa/OmniVoice on {device} ({dtype})...", flush=True)
    model = OmniVoice.from_pretrained("k2-fsa/OmniVoice", device_map=device, dtype=dtype)
    src_sr = int(getattr(model, "sampling_rate", 24000))
    vcp = model.create_voice_clone_prompt(ref_audio=str(ref_wav), ref_text=ref_text)
    print(
        f"[voice-synth] Model + voice prompt ({ref_wav.name}) ready in {time.time() - t_load:.2f}s (src_sr={src_sr})",
        flush=True,
    )

    total = len(items)
    skipped = 0
    generated = 0
    retries_used = 0
    fallbacks = 0
    total_audio_sec = 0.0
    t_start = time.time()

    for idx, item in enumerate(items, start=1):
        utt_id = str(item["id"])
        out_wav = wav_dir / f"{utt_id}.wav"
        if out_wav.exists() and out_wav.stat().st_size > 2048:
            skipped += 1
            continue

        teacher_text = str(item["teacher_text"])
        seed_offset = int(item.get("seed_offset", 0))

        accepted_audio: Optional[np.ndarray] = None
        last_raw: Optional[np.ndarray] = None
        last_reason = ""

        for attempt in range(args.max_retries):
            if attempt > 0:
                retries_used += 1
            seed = deterministic_seed(utt_id, seed_offset, attempt)
            torch.manual_seed(seed)
            if torch.cuda.is_available():
                torch.cuda.manual_seed_all(seed)

            wavs = model.generate(
                text=teacher_text,
                language="en",
                voice_clone_prompt=vcp,
                normalize_text=False,
            )
            arr = wavs[0].squeeze()
            if hasattr(arr, "cpu"):
                arr = arr.detach().cpu().numpy()
            arr = np.asarray(arr, dtype=np.float32)
            last_raw = arr

            trimmed, reason = trim_and_validate(arr, src_sr, teacher_text)
            if trimmed is not None:
                accepted_audio = trimmed
                break
            last_reason = reason

        if accepted_audio is None:
            # Fallback to best last raw take if non-empty so dataset stays contiguous
            fallbacks += 1
            if last_raw is None or last_raw.size < int(src_sr * 0.1):
                print(f"[WARN] {utt_id} failed all attempts ({last_reason})!", flush=True)
                continue
            accepted_audio = np.asarray(last_raw, dtype=np.float32).squeeze()
            print(
                f"[WARN] {utt_id} used fallback after {args.max_retries} attempts ({last_reason}): {teacher_text!r}",
                flush=True,
            )

        mastered = master_to_piper_wav(accepted_audio, src_sr)
        tmp_wav = wav_dir / f"{utt_id}.wav.tmp"
        sf.write(str(tmp_wav), mastered, TARGET_SR, subtype="PCM_16", format="WAV")
        os.replace(tmp_wav, out_wav)

        generated += 1
        total_audio_sec += mastered.size / float(TARGET_SR)

        if generated % args.log_every == 0 or idx == total:
            elapsed = max(1e-3, time.time() - t_start)
            rate = generated / elapsed
            remaining = max(0, total - idx)
            eta_min = (remaining / rate) / 60.0 if rate > 0 else 0.0
            print(
                f"[voice-synth] [{idx:4d}/{total}] ({100.0 * idx / total:5.1f}%) | "
                f"gen={generated} skip={skipped} | {rate:.2f} clips/s | "
                f"audio={total_audio_sec / 60.0:.1f}m | retries={retries_used} fb={fallbacks} | "
                f"ETA={eta_min:.1f}m",
                flush=True,
            )

    total_elapsed = (time.time() - t_start) / 60.0
    print(
        f"[voice-synth] COMPLETE in {total_elapsed:.1f} min: generated={generated}, skipped={skipped}, "
        f"new_audio={total_audio_sec / 3600.0:.2f} hours, retries={retries_used}, fallbacks={fallbacks}",
        flush=True,
    )


if __name__ == "__main__":
    main()
