# Offline Neural Announcer Voice Distillation Pipeline

This directory contains the generic Teacher-to-Student voice distillation scripts that compile any consented studio reference voice (`6–10 seconds` + verbatim transcript via `k2-fsa/OmniVoice`) into an offline, `< 85 ms` latency **Piper VITS `medium`** `.onnx` model (`22,050 Hz`) for the SlapRF Race Announcer (`web/src/services/piper_tts.ts`).

See [.agents/skills/announcer-voice-distill/SKILL.md](../../.agents/skills/announcer-voice-distill/SKILL.md) for consent guardrails, `get_espeak_map()` base checkpoint selection (`lessac` for female voices, `bryce` or `john` for male voices), private `#/voice-demo` auditioning, and Hugging Face Hub publishing.

## Scripts

1. **`build_corpus.py`**: Builds a 5,416-utterance single-speaker corpus (`corpus.jsonl` and LJSpeech `metadata.csv`) parameterized by `--id-prefix <slug>`:
   - FPV lap-time and split-number callouts (integers `3..99`, tenths `.1..9`, `.01..09` `"point zero X"` hundredths, all 81 `.11..99` two-digit decimals, and `last lap` suffixes).
   - 277 FPV pilot callsigns and international first names across solo start-gate passes, holeshots, and `1st..8th` ordinal finishes.
   - SlapRF Race Control announcements (bracket stages, flight-line calls, VTX channel switches across all legal 5.8 GHz bands, frequencies, countdowns, and system alerts).
   - Phonetically balanced general English sentences (IEEE Harvard Sentences, CMU Arctic, and general spoken numbers).
2. **`synthesize_voice.py`**: Runs `k2-fsa/OmniVoice` in FP16 on CUDA using either `--character <key>` from `assets/voices/manifest.json` or explicit `--ref-audio` + `--ref-text`, validates active speech duration and silence gaps with automatic seed retries, resamples `24,000 Hz` to `22,050 Hz` (`147/160` polyphase FIR), normalizes active speech RMS (`-18.8 dBFS`, `0.90` ceiling), and writes crash-resumable `PCM_16` WAVs.
3. **`train_and_export.py`**: Runs `piper_train.preprocess` (Silero VAD + spectrograms + `en-us` IPA IDs), warm-starts `VitsModel` (`medium`) from `--base-ckpt` with sync-free CUDA Tensor Core FP16 AMP and 64-wide length-bucketed RAM batching, exports `<voice-id>.onnx` + `.onnx.json`, synthesizes a 16-phrase latency/quality benchmark suite, and stages the model into `web/voices/` for local testing.
4. **`publish_hf.py`**: Uploads `.onnx` + `.onnx.json` model artifacts and an Apache-2.0 Hugging Face Hub model card (`README.md`) to `kaack/slaprf-voices` (`~/.hf_token` or `~/.config/slaprf/hf.env`) so browsers fetch models with CORS + immutable CDN caching outside GitHub Pages bandwidth caps.

## Quick Start

All intermediate datasets, virtual environments, and checkpoints live outside Git under `~/.cache/slaprf-<slug>-distill/`:

```bash
SLUG="fola"
WORK="$HOME/.cache/slaprf-${SLUG}-distill"

# 1. Build text corpus (5,416 utterances)
python3 tools/voice-distill/build_corpus.py --out-dir "$WORK/dataset" --id-prefix "$SLUG"

# 2. Synthesize 22,050 Hz mastered WAVs on CUDA (~38 min on RTX 4080 SUPER)
~/.cache/slaprf-omnivoice-venv/bin/python tools/voice-distill/synthesize_voice.py \
  --dataset-dir "$WORK/dataset" \
  --character "$SLUG"

# 3. Preprocess, fine-tune Piper VITS medium (~95 epochs), export ONNX, and stage to web/voices/
OMP_NUM_THREADS=12 PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True \
  ~/.cache/slaprf-fola-distill/piper-train-venv/bin/python tools/voice-distill/train_and_export.py \
  --work-dir "$WORK" \
  --epochs-delta 95 \
  --batch-size 64 \
  --voice-id "en_US-slaprf_${SLUG}-medium" \
  --dataset-label "slaprf_${SLUG}"
```
