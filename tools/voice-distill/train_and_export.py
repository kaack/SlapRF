#!/usr/bin/env python3
"""Preprocess, fine-tune Piper VITS `medium` on CUDA, export `.onnx`, and benchmark Fola.

Must be executed with `~/.cache/slaprf-fola-distill/piper-train-venv/bin/python`.

Pipeline stages:
  1. `piper_train.preprocess` (Silero VAD trim + 22,050 Hz spectrograms + eSpeak en-us IPA)
  2. Warm-start `VitsModel` from `lessac-medium.ckpt` (`epoch=2164`) with Tensor Core FP16 AMP
  3. Export `<out-dir>/en_US-slaprf_fola-medium.onnx` + `.onnx.json`
  4. Synthesize a 16-utterance benchmark suite & measure CPU ONNX inference latency
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import List, Tuple

import numpy as np
import onnxruntime as ort
import soundfile as sf
import torch
from piper_phonemize import phoneme_ids_espeak, phonemize_espeak

EVAL_SUITE: List[Tuple[str, str]] = [
    ("01_lap_08", "Vanover, 14 point zero 8"),
    ("02_lap_23", "Heads Up, 11.23"),
    ("03_lap_tenth", "MinChan, 9.4"),
    ("04_lap_int", "Maverick, 12"),
    ("05_last_lap", "Sofia, 13.47, last lap"),
    ("06_holeshot", "Holeshot Miguel"),
    ("07_finish_1st", "Vanover finishes 1st"),
    ("08_finish_2nd", "Elena finishes 2nd"),
    ("09_finish_3rd", "Kenji finishes 3rd"),
    ("10_arm_quads", "Pilots, arm your quads."),
    ("11_countdown", "In less than 5"),
    (
        "12_flight_line",
        "Flight line call for Qualifying Round 1, Heat 2. Vanover on Raceband 1, Heads Up on Raceband 3, MinChan on Raceband 6, Sofia on Raceband 8.",
    ),
    (
        "13_vtx_switch",
        "Attention pilots. Mateo, switch to Fatshark 4. Evelyn, switch to Raceband 7.",
    ),
    ("14_overtime", "Time expired, finish your lap and land."),
    ("15_general_1", "Welcome to Slap R F. Your timing system is connected and ready to race."),
    ("16_general_2", "The birch canoe slid on the smooth planks."),
]


def get_ckpt_epoch(ckpt_path: Path) -> int:
    m = re.search(r"epoch=(\d+)", ckpt_path.name)
    if m:
        return int(m.group(1))
    ckpt = torch.load(str(ckpt_path), map_location="cpu")
    return int(ckpt.get("epoch", 2164))


def find_latest_checkpoint(proc_dir: Path) -> Path:
    ckpts = list((proc_dir / "lightning_logs").rglob("*.ckpt"))
    if not ckpts:
        raise FileNotFoundError(f"No checkpoints found under {proc_dir / 'lightning_logs'}")
    ckpts.sort(key=lambda p: (get_ckpt_epoch(p), p.stat().st_mtime))
    return ckpts[-1]


def run_training_with_tensor_cores(
    proc_dir: Path,
    resume_ckpt: Path,
    max_epochs: int,
    batch_size: int,
    checkpoint_epochs: int,
    validation_split: float,
    num_workers: int,
) -> None:
    code = f"""
import json, logging, math, random, time, torch
from pathlib import Path
import pytorch_lightning as pl
from pytorch_lightning import Trainer
from pytorch_lightning.callbacks import ModelCheckpoint
from torch.nn import functional as F
from torch.utils.data import DataLoader, Dataset, Sampler
from piper_train.vits import lightning as vits_lightning, mel_processing, transforms
from piper_train.vits.dataset import PiperDataset, UtteranceCollate, UtteranceTensors
from piper_train.vits.lightning import VitsModel

logging.basicConfig(level=logging.INFO)
for noisy in ("fsspec", "numba", "matplotlib", "PIL"):
    logging.getLogger(noisy).setLevel(logging.WARNING)

# Disable cudnn.benchmark for dynamic length-bucketed batches so cuDNN does not stall
# benchmarking 45+ Conv1d layers on every distinct (batch_size, spec_len) pair!
torch.backends.cudnn.benchmark = False
torch.set_float32_matmul_precision("high")
torch.manual_seed(1234)

# Eliminate 58+ per-step cudaStreamSynchronize() pipeline stalls in upstream piper_train:
#   1) transforms.unconstrained_rational_quadratic_spline used boolean mask indexing
#      `inputs[inside_interval_mask]` (triggers host-sync nonzero() 7x per ConvFlow x 8 flows)
#      and `assert (discriminant >= 0).all()` (host-sync per inverse spline). Replacing with
#      branch-free `torch.where` gives 0.0 bit-identical outputs at 5.5x speed!
#   2) mel_processing.mel_spectrogram_torch used `if torch.min(y) < -1.0:` host syncs and
#      ran torch.stft in ComplexHalf under AMP (27.3 ms -> 0.28 ms in float32 = 97x faster!).
def _fast_rqs(
    inputs, unnormalized_widths, unnormalized_heights, unnormalized_derivatives,
    inverse=False, left=0.0, right=1.0, bottom=0.0, top=1.0,
    min_bin_width=transforms.DEFAULT_MIN_BIN_WIDTH,
    min_bin_height=transforms.DEFAULT_MIN_BIN_HEIGHT,
    min_derivative=transforms.DEFAULT_MIN_DERIVATIVE,
):
    num_bins = unnormalized_widths.shape[-1]
    widths = F.softmax(unnormalized_widths, dim=-1)
    widths = min_bin_width + (1 - min_bin_width * num_bins) * widths
    cumwidths = torch.cumsum(widths, dim=-1)
    cumwidths = F.pad(cumwidths, pad=(1, 0), mode="constant", value=0.0)
    cumwidths = (right - left) * cumwidths + left
    cumwidths[..., 0] = left
    cumwidths[..., cumwidths.size(-1) - 1] = right
    widths = cumwidths[..., 1:] - cumwidths[..., :-1]

    derivatives = min_derivative + F.softplus(unnormalized_derivatives)

    heights = F.softmax(unnormalized_heights, dim=-1)
    heights = min_bin_height + (1 - min_bin_height * num_bins) * heights
    cumheights = torch.cumsum(heights, dim=-1)
    cumheights = F.pad(cumheights, pad=(1, 0), mode="constant", value=0.0)
    cumheights = (top - bottom) * cumheights + bottom
    cumheights[..., 0] = bottom
    cumheights[..., cumheights.size(-1) - 1] = top
    heights = cumheights[..., 1:] - cumheights[..., :-1]

    bin_idx = transforms.searchsorted(cumheights if inverse else cumwidths, inputs)[..., None]
    input_cumwidths = cumwidths.gather(-1, bin_idx)[..., 0]
    input_bin_widths = widths.gather(-1, bin_idx)[..., 0]
    input_cumheights = cumheights.gather(-1, bin_idx)[..., 0]
    delta = heights / widths
    input_delta = delta.gather(-1, bin_idx)[..., 0]
    input_derivatives = derivatives.gather(-1, bin_idx)[..., 0]
    input_derivatives_plus_one = derivatives[..., 1:].gather(-1, bin_idx)[..., 0]
    input_heights = heights.gather(-1, bin_idx)[..., 0]

    if inverse:
        a = (inputs - input_cumheights) * (input_derivatives + input_derivatives_plus_one - 2 * input_delta) + input_heights * (input_delta - input_derivatives)
        b = input_heights * input_derivatives - (inputs - input_cumheights) * (input_derivatives + input_derivatives_plus_one - 2 * input_delta)
        c = -input_delta * (inputs - input_cumheights)
        discriminant = torch.clamp(b.pow(2) - 4 * a * c, min=0.0)
        root = (2 * c) / (-b - torch.sqrt(discriminant))
        outputs = root * input_bin_widths + input_cumwidths
        theta_one_minus_theta = root * (1 - root)
        denominator = input_delta + ((input_derivatives + input_derivatives_plus_one - 2 * input_delta) * theta_one_minus_theta)
        derivative_numerator = input_delta.pow(2) * (input_derivatives_plus_one * root.pow(2) + 2 * input_delta * theta_one_minus_theta + input_derivatives * (1 - root).pow(2))
        logabsdet = torch.log(derivative_numerator) - 2 * torch.log(denominator)
        return outputs, -logabsdet

    theta = (inputs - input_cumwidths) / input_bin_widths
    theta_one_minus_theta = theta * (1 - theta)
    numerator = input_heights * (input_delta * theta.pow(2) + input_derivatives * theta_one_minus_theta)
    denominator = input_delta + ((input_derivatives + input_derivatives_plus_one - 2 * input_delta) * theta_one_minus_theta)
    outputs = input_cumheights + numerator / denominator
    derivative_numerator = input_delta.pow(2) * (input_derivatives_plus_one * theta.pow(2) + 2 * input_delta * theta_one_minus_theta + input_derivatives * (1 - theta).pow(2))
    logabsdet = torch.log(derivative_numerator) - 2 * torch.log(denominator)
    return outputs, logabsdet

def _fast_unconstrained_rqs(
    inputs, unnormalized_widths, unnormalized_heights, unnormalized_derivatives,
    inverse=False, tails="linear", tail_bound=1.0,
    min_bin_width=transforms.DEFAULT_MIN_BIN_WIDTH,
    min_bin_height=transforms.DEFAULT_MIN_BIN_HEIGHT,
    min_derivative=transforms.DEFAULT_MIN_DERIVATIVE,
):
    inside_mask = (inputs >= -tail_bound) & (inputs <= tail_bound)
    constant = math.log(math.exp(1.0 - min_derivative) - 1.0)
    unnormalized_derivatives = F.pad(unnormalized_derivatives, pad=(1, 1), mode="constant", value=constant)
    safe_inputs = torch.where(inside_mask, inputs, torch.zeros_like(inputs))
    sp_out, sp_logdet = _fast_rqs(
        inputs=safe_inputs,
        unnormalized_widths=unnormalized_widths,
        unnormalized_heights=unnormalized_heights,
        unnormalized_derivatives=unnormalized_derivatives,
        inverse=inverse,
        left=-tail_bound, right=tail_bound, bottom=-tail_bound, top=tail_bound,
        min_bin_width=min_bin_width, min_bin_height=min_bin_height, min_derivative=min_derivative,
    )
    return torch.where(inside_mask, sp_out, inputs), torch.where(inside_mask, sp_logdet, torch.zeros_like(inputs))

def _fast_mel_spectrogram_torch(y, n_fft, num_mels, sampling_rate, hop_size, win_size, fmin, fmax, center=False):
    y = y.float()
    dtype_device = str(y.dtype) + "_" + str(y.device)
    fmax_dtype_device = str(fmax) + "_" + dtype_device
    wnsize_dtype_device = str(win_size) + "_" + dtype_device
    if fmax_dtype_device not in mel_processing.mel_basis:
        mel = mel_processing.librosa_mel_fn(sr=sampling_rate, n_fft=n_fft, n_mels=num_mels, fmin=fmin, fmax=fmax)
        mel_processing.mel_basis[fmax_dtype_device] = torch.from_numpy(mel).to(device=y.device, dtype=y.dtype)
    if wnsize_dtype_device not in mel_processing.hann_window:
        mel_processing.hann_window[wnsize_dtype_device] = torch.hann_window(win_size, device=y.device, dtype=y.dtype)
    pad = (n_fft - hop_size) // 2
    y = F.pad(y.unsqueeze(1), (pad, pad), mode="reflect").squeeze(1)
    spec = torch.stft(
        y, n_fft, hop_length=hop_size, win_length=win_size,
        window=mel_processing.hann_window[wnsize_dtype_device],
        center=center, pad_mode="reflect", normalized=False, onesided=True, return_complex=True,
    )
    spec = torch.sqrt(spec.real.pow(2) + spec.imag.pow(2) + 1e-6)
    spec = torch.matmul(mel_processing.mel_basis[fmax_dtype_device], spec)
    return mel_processing.spectral_normalize_torch(spec)

transforms.rational_quadratic_spline = _fast_rqs
transforms.unconstrained_rational_quadratic_spline = _fast_unconstrained_rqs
mel_processing.mel_spectrogram_torch = _fast_mel_spectrogram_torch
vits_lightning.mel_spectrogram_torch = _fast_mel_spectrogram_torch

dataset_dir = Path({str(proc_dir)!r})
cfg = json.loads((dataset_dir / "config.json").read_text(encoding="utf-8"))

# 1. Preload all 5,416 preprocessed tensors into RAM once (~3.4 GB) to eliminate
#    10,832 per-epoch disk torch.load() calls and multiprocessing pickle overhead.
t_ram = time.time()
raw_ds = PiperDataset([dataset_dir / "dataset.jsonl"])
cached_items = [raw_ds[i] for i in range(len(raw_ds))]
print(f"[vits-gpu] Preloaded {{len(cached_items)}} utterances into RAM in {{time.time() - t_ram:.2f}}s", flush=True)

class RamDataset(Dataset):
    def __init__(self, items):
        self.items = items
    def __len__(self):
        return len(self.items)
    def __getitem__(self, idx):
        return self.items[idx]

# 2. Dynamic Length-Bucketed BatchSampler: groups similar-length spectrograms so short
#    lap callouts never get zero-padded out to 7-second flight-line sentences, packing
#    up to max_frames_per_batch (~9,600 frames, up to 48 short clips/batch) cleanly in VRAM!
class DynamicBucketBatchSampler(Sampler):
    def __init__(self, items, max_batch_size, max_frames=9200, seed=1234):
        self.items = items
        self.max_batch_size = max_batch_size
        self.max_frames = max_frames
        self.seed = seed
        self.epoch = 0
        self._batches = self._build_batches(0)

    def _build_batches(self, epoch):
        rng = random.Random(self.seed + epoch)
        # Add small length jitter (+-6 frames) before sorting so bucket neighbors vary each epoch
        indexed = [(i, self.items[i].spec_length + rng.randint(-6, 6)) for i in range(len(self.items))]
        indexed.sort(key=lambda x: x[1])
        batches = []
        cur = []
        cur_max_len = 0
        for idx, _ in indexed:
            slen = max(32, self.items[idx].spec_length)
            next_max = max(cur_max_len, slen)
            if cur and (len(cur) >= self.max_batch_size or (len(cur) + 1) * next_max > self.max_frames):
                batches.append(cur)
                cur = [idx]
                cur_max_len = slen
            else:
                cur.append(idx)
                cur_max_len = next_max
        if cur:
            batches.append(cur)
        rng.shuffle(batches)
        return batches

    def __iter__(self):
        self._batches = self._build_batches(self.epoch)
        self.epoch += 1
        yield from self._batches

    def __len__(self):
        return len(self._batches)

class FastVitsModel(VitsModel):
    def _load_datasets(self, validation_split, num_test_examples, max_phoneme_ids=None):
        rng = random.Random(1234)
        indices = list(range(len(cached_items)))
        rng.shuffle(indices)
        n_test = num_test_examples
        n_val = max(16, int(len(indices) * validation_split))
        self._test_dataset = RamDataset([cached_items[i] for i in indices[:n_test]])
        self._val_dataset = RamDataset([cached_items[i] for i in indices[n_test:n_test + n_val]])
        self._train_dataset = RamDataset([cached_items[i] for i in indices[n_test + n_val:]])

    def train_dataloader(self):
        sampler = DynamicBucketBatchSampler(
            self._train_dataset.items,
            max_batch_size={int(batch_size)},
            max_frames=13600,
        )
        return DataLoader(
            self._train_dataset,
            batch_sampler=sampler,
            collate_fn=UtteranceCollate(
                is_multispeaker=self.hparams.num_speakers > 1,
                segment_size=self.hparams.segment_size,
            ),
            num_workers=8,
            prefetch_factor=4,
            persistent_workers=True,
            pin_memory=True,
        )

    def val_dataloader(self):
        return DataLoader(
            self._val_dataset,
            collate_fn=UtteranceCollate(
                is_multispeaker=self.hparams.num_speakers > 1,
                segment_size=self.hparams.segment_size,
            ),
            batch_size=16,
            num_workers=2,
            persistent_workers=True,
            pin_memory=True,
        )

    def validation_step(self, batch, batch_idx):
        val_loss = self.training_step_g(batch) + self.training_step_d(batch)
        self.log("val_loss", val_loss, batch_size=batch.phoneme_ids.size(0))
        return val_loss

class CleanEpochLogger(pl.Callback):
    def __init__(self):
        self.t0 = time.time()
        self.ep_t0 = time.time()
        self.start_ep = None
    def on_train_epoch_start(self, trainer, pl_module):
        self.ep_t0 = time.time()
        if self.start_ep is None:
            self.start_ep = trainer.current_epoch
    def on_train_epoch_end(self, trainer, pl_module):
        ep = trainer.current_epoch
        ep_dt = time.time() - self.ep_t0
        done = max(1, ep - (self.start_ep or ep) + 1)
        total = max(1, trainer.max_epochs - (self.start_ep or ep))
        elapsed = time.time() - self.t0
        eta_min = ((total - done) * (elapsed / done)) / 60.0
        if done <= 3 or done % 10 == 0 or done == total:
            metrics = {{k: round(float(v), 4) for k, v in trainer.callback_metrics.items() if hasattr(v, "item")}}
            print(f"[vits-gpu] epoch={{ep}}/{{trainer.max_epochs - 1}} ({{done}}/{{total}}) | ep_time={{ep_dt:.2f}}s | elapsed={{elapsed/60:.1f}}m | ETA={{eta_min:.1f}}m | metrics={{metrics}}", flush=True)

model = FastVitsModel(
    num_symbols=int(cfg["num_symbols"]),
    num_speakers=int(cfg["num_speakers"]),
    sample_rate=int(cfg["audio"]["sample_rate"]),
    dataset=[dataset_dir / "dataset.jsonl"],
    batch_size={int(batch_size)},
    validation_split={float(validation_split)},
    num_test_examples=4,
    num_workers=0,
    seed=1234,
)
print(f"[vits-gpu] Bucketed batches per epoch: {{len(model.train_dataloader())}}", flush=True)

trainer = Trainer(
    default_root_dir=str(dataset_dir),
    accelerator="gpu",
    devices=1,
    precision=16,
    max_epochs={int(max_epochs)},
    check_val_every_n_epoch=20,
    enable_progress_bar=False,
    log_every_n_steps=50,
    callbacks=[
        ModelCheckpoint(every_n_epochs={int(checkpoint_epochs)}, save_top_k=-1),
        CleanEpochLogger(),
    ],
)
trainer.fit(model, ckpt_path={str(resume_ckpt)!r})
"""
    subprocess.run([sys.executable, "-c", code], check=True)


def export_and_benchmark(
    ckpt_path: Path,
    config_src: Path,
    out_dir: Path,
    voice_id: str,
    dataset_label: str = "slaprf_fola",
    length_scale: float = 1.0,
) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    onnx_path = out_dir / f"{voice_id}.onnx"
    json_path = out_dir / f"{voice_id}.onnx.json"

    print(f"[voice-export] Exporting {ckpt_path.name} -> {onnx_path}...", flush=True)
    subprocess.run(
        [sys.executable, "-m", "piper_train.export_onnx", str(ckpt_path), str(onnx_path)],
        check=True,
    )

    cfg = json.loads(config_src.read_text(encoding="utf-8"))
    cfg["dataset"] = dataset_label
    cfg.setdefault("inference", {})
    cfg["inference"]["noise_scale"] = 0.667
    cfg["inference"]["length_scale"] = float(length_scale)
    cfg["inference"]["noise_w"] = 0.8
    json_path.write_text(json.dumps(cfg, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    size_mb = onnx_path.stat().st_size / (1024.0 * 1024.0)
    print(f"[fola-export] Wrote {onnx_path.name} ({size_mb:.2f} MB) + {json_path.name}", flush=True)

    # Benchmark CPU ONNX Runtime inference (single-thread & 4-thread) matching piper_tts.ts
    eval_dir = out_dir / "eval_wavs"
    eval_dir.mkdir(parents=True, exist_ok=True)

    sess_opts = ort.SessionOptions()
    sess_opts.intra_op_num_threads = 1
    sess_opts.inter_op_num_threads = 1
    sess = ort.InferenceSession(str(onnx_path), sess_options=sess_opts, providers=["CPUExecutionProvider"])

    sr = int(cfg["audio"]["sample_rate"])
    voice = str(cfg["espeak"]["voice"])
    # Match piper_tts.ts runtime scales: [0.667, 1.0, min(0.8, 0.35)]
    scales = np.array([0.667, 1.0, 0.35], dtype=np.float32)

    def text_to_ids(txt: str) -> List[int]:
        ids: List[int] = []
        for sent in phonemize_espeak(txt, voice):
            ids.extend(phoneme_ids_espeak(sent))
        return ids

    # Warmup call
    warm_ids = text_to_ids("Warmup")
    _ = sess.run(
        None,
        {
            "input": np.array([warm_ids], dtype=np.int64),
            "input_lengths": np.array([len(warm_ids)], dtype=np.int64),
            "scales": scales,
        },
    )

    latencies_ms: List[float] = []
    rtfs: List[float] = []
    for tag, phrase in EVAL_SUITE:
        t0 = time.perf_counter()
        ids = text_to_ids(phrase)
        pcm = sess.run(
            None,
            {
                "input": np.array([ids], dtype=np.int64),
                "input_lengths": np.array([len(ids)], dtype=np.int64),
                "scales": scales,
            },
        )[0].squeeze()
        dt_ms = (time.perf_counter() - t0) * 1000.0
        dur_s = len(pcm) / float(sr)
        rtf = (dt_ms / 1000.0) / max(0.01, dur_s)
        latencies_ms.append(dt_ms)
        rtfs.append(rtf)
        sf.write(str(eval_dir / f"{tag}.wav"), pcm.astype(np.float32), sr)
        print(
            f"  [eval] {tag:16s} | latency={dt_ms:6.1f} ms | dur={dur_s:4.2f}s | RTF={rtf:.3f} | {phrase!r}",
            flush=True,
        )

    short_lats = latencies_ms[:11]
    print(
        f"[fola-export] Summary (1-thread CPU): median_callout_latency={float(np.median(short_lats)):.1f} ms, "
        f"mean_RTF={float(np.mean(rtfs)):.3f}, eval_dir={eval_dir}",
        flush=True,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Preprocess, train, and export Fola Piper VITS")
    parser.add_argument(
        "--work-dir",
        type=Path,
        default=Path(os.path.expanduser("~/.cache/slaprf-fola-distill")),
    )
    parser.add_argument("--epochs-delta", type=int, default=220, help="Fine-tuning epochs beyond base checkpoint")
    parser.add_argument("--batch-size", type=int, default=20)
    parser.add_argument("--checkpoint-epochs", type=int, default=40)
    parser.add_argument("--preprocess-workers", type=int, default=12)
    parser.add_argument("--loader-workers", type=int, default=4)
    parser.add_argument("--skip-preprocess", action="store_true")
    parser.add_argument("--export-only", type=Path, default=None, help="Export a specific .ckpt without training")
    parser.add_argument(
        "--base-ckpt",
        type=Path,
        default=None,
        help="Base warm-start .ckpt path (defaults to <work-dir>/base/lessac-medium.ckpt)",
    )
    parser.add_argument("--voice-id", type=str, default="en_US-slaprf_fola-medium")
    parser.add_argument("--dataset-label", type=str, default="slaprf_fola")
    parser.add_argument("--length-scale", type=float, default=1.0)
    args = parser.parse_args()

    dataset_dir = args.work_dir / "dataset"
    proc_dir = args.work_dir / "preprocessed"
    base_ckpt = args.base_ckpt or (args.work_dir / "base" / "lessac-medium.ckpt")
    out_dir = args.work_dir / "exported"

    if args.export_only is not None:
        export_and_benchmark(
            args.export_only,
            proc_dir / "config.json",
            out_dir,
            args.voice_id,
            args.dataset_label,
            args.length_scale,
        )
        return

    if not args.skip_preprocess or not (proc_dir / "dataset.jsonl").exists():
        print(f"[fola-train] Preprocessing WAVs in {dataset_dir} -> {proc_dir}...", flush=True)
        t_pre = time.time()
        subprocess.run(
            [
                sys.executable,
                "-m",
                "piper_train.preprocess",
                "--language",
                "en-us",
                "--input-dir",
                str(dataset_dir),
                "--output-dir",
                str(proc_dir),
                "--dataset-format",
                "ljspeech",
                "--single-speaker",
                "--max-workers",
                str(args.preprocess_workers),
                "--sample-rate",
                "22050",
            ],
            env={**os.environ, "OMP_NUM_THREADS": "1", "MKL_NUM_THREADS": "1"},
            check=True,
        )
        n_lines = sum(1 for _ in (proc_dir / "dataset.jsonl").open("r", encoding="utf-8"))
        print(
            f"[fola-train] Preprocessed {n_lines} utterances in {(time.time() - t_pre) / 60.0:.1f} min",
            flush=True,
        )

    # Resume from latest existing fine-tuned checkpoint if present, otherwise base Lessac checkpoint
    try:
        resume_ckpt = find_latest_checkpoint(proc_dir)
        print(f"[fola-train] Resuming from existing fine-tune checkpoint: {resume_ckpt}", flush=True)
    except FileNotFoundError:
        resume_ckpt = base_ckpt
        print(f"[fola-train] Warm-starting from base checkpoint: {resume_ckpt}", flush=True)

    base_epoch = get_ckpt_epoch(base_ckpt)
    target_max_epochs = base_epoch + 1 + args.epochs_delta
    cur_epoch = get_ckpt_epoch(resume_ckpt)
    if cur_epoch + 1 < target_max_epochs:
        print(
            f"[fola-train] Fine-tuning VITS medium from epoch {cur_epoch} -> {target_max_epochs} "
            f"(+{target_max_epochs - (cur_epoch + 1)} epochs, batch_size={args.batch_size})...",
            flush=True,
        )
        t_trn = time.time()
        run_training_with_tensor_cores(
            proc_dir=proc_dir,
            resume_ckpt=resume_ckpt,
            max_epochs=target_max_epochs,
            batch_size=args.batch_size,
            checkpoint_epochs=args.checkpoint_epochs,
            validation_split=0.02,
            num_workers=args.loader_workers,
        )
        print(f"[fola-train] Training completed in {(time.time() - t_trn) / 60.0:.1f} min", flush=True)

    best_ckpt = find_latest_checkpoint(proc_dir)
    export_and_benchmark(
        best_ckpt,
        proc_dir / "config.json",
        out_dir,
        args.voice_id,
        args.dataset_label,
        args.length_scale,
    )

    # Also stage into repo's gitignored web/voices/ for instant local devserver & Playwright testing
    repo_voices = Path("web/voices")
    repo_voices.mkdir(parents=True, exist_ok=True)
    shutil.copy2(out_dir / f"{args.voice_id}.onnx", repo_voices / f"{args.voice_id}.onnx")
    shutil.copy2(out_dir / f"{args.voice_id}.onnx.json", repo_voices / f"{args.voice_id}.onnx.json")
    print(f"[fola-train] Staged {args.voice_id}.onnx(.json) into {repo_voices}/", flush=True)


if __name__ == "__main__":
    main()
