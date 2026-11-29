---
name: announcer-voice-distill
description: >-
  Distill any consented announcer voice (from a 6-10s studio reference WAV or public voicepack)
  into a low-latency (< 85 ms) offline Piper VITS medium .onnx model (22,050 Hz) for SlapRF's
  in-browser/mobile Race Announcer (web/src/services/piper_tts.ts). Covers consent & provenance
  verification (including private unlisted #/voice-demo auditioning and Discord consent
  corroboration), eSpeak IPA map parity (lessac for female, bryce/john for male), CUDA OmniVoice
  5,416-clip synthesis, sync-free Tensor Core VITS fine-tuning, 120 ms clause-pause tightening,
  and Hugging Face Hub hosting. Activate whenever adding, training, previewing, or publishing a
  custom neural announcer voice.
---

# Custom Offline Announcer Voice Distillation

Use this skill to turn a short studio reference recording (`6–10 seconds` + verbatim transcript) into an offline, `< 85 ms` latency **Piper VITS `medium`** `.onnx` model (`~60.6 MB`) running inside SlapRF's WebAssembly ONNX Worker (`web/src/services/piper_tts.ts`).

---

## 1. Consent, Privacy, & Provenance Guardrails (Mandatory)

1. **Public Voices Require Explicit Consent**:
   - Never add a real person's voice or name to the public `PIPER_VOICES` list in [piper_tts.ts](../../../web/src/services/piper_tts.ts) without explicit written consent from that person.
   - Record approved public voice provenance (`consent`, `attribution`, `file`, `refText`) in [assets/voices/manifest.json](../../../assets/voices/manifest.json).
2. **Private Evaluation & Query-Param Consent Preview (`/docs/announcer/?voice=<slug>`)**:
   - When building a private evaluation demo to show a creator while requesting their consent (for example over Discord):
     - Keep all intermediate audio, anchors, and checkpoints outside Git under `~/.cache/slaprf-<slug>-distill/`.
     - Use a neutral, unnamed slug (for example `guest1` -> `en_US-slaprf_guest1-medium.onnx` uploaded to `kaack/slaprf-voices`). Do **not** hardcode unapproved voices in `PIPER_VOICES` or anywhere in source code.
     - Share the unlisted full-column Voice Tester link `https://slaprf.app/docs/announcer/?voice=<slug>`. `/docs/announcer/` is excluded from the docs sidebar and search index; by default it lists only approved public voices (`Fola Studio`, `Lessac`, `Ryan`, `Amy`, `HFC Male`), and when `?voice=<slug>` is passed it dynamically prepends `"Evaluation Preview Voice (Offline)"` and loads `en_US-slaprf_<slug>-medium.onnx` from `kaack/slaprf-voices`.
     - Corroborate explicit written consent (for example in the Discord thread) before promoting the voice to `PIPER_VOICES`. If the creator declines, delete the preview `.onnx` from Hugging Face immediately.

---

## 2. Base Checkpoint Selection (`get_espeak_map()` Parity Rule)

SlapRF's browser WASM phonemizer (`@diffusionstudio/piper-wasm@1.0.0`) and `piper_train.preprocess` both use `piper-phonemize`'s default 256-symbol `en-us` IPA `phoneme_id_map`.

**Critical**: Older checkpoints like `ryan/medium` and `hfc_male/medium` use custom phoneme ID maps (`matches_default_espeak_map == False`) and **must not** be used as warm-start bases. Always warm-start from a checkpoint whose `config.json` `phoneme_id_map` matches `piper_phonemize.get_espeak_map()` 1:1:

| Voice Pitch / Profile | Official `rhasspy/piper-checkpoints` Base (`22,050 Hz`, `medium`) |
| :--- | :--- |
| **Female** | `en/en_US/lessac/medium/epoch=2164-step=1355540.ckpt` |
| **Male** | `en/en_US/bryce/medium/bryce-3499.ckpt` (or `en/en_US/john/medium/john-2599.ckpt`) |

---

## 3. Preparing the 6–10 Second Studio Reference Anchor

1. Choose clean, uncompressed studio speech (`>= 24 kHz`, zero background music, zero room echo, steady conversational/announcer delivery, `6–10 seconds` total).
2. Resample to `24,000 Hz` mono `PCM_16` WAV (`-1 dBFS` ceiling).
3. **Listen to the assembled `.wav` from start to finish** (via `read_file` audio inspection or playback) and transcribe **every single spoken word verbatim** for `--ref-text`. Never rely solely on filenames; an incomplete `ref_text` causes zero-shot teachers to leak leftover prompt words into generated clips.

---

## 4. End-to-End Distillation Commands ([tools/voice-distill/](../../../tools/voice-distill/README.md))

Run all heavy steps in `~/.cache/slaprf-<slug>-distill/` on a CUDA GPU (`RTX 4080 SUPER` or equivalent):

```bash
SLUG="guest1"
WORK="$HOME/.cache/slaprf-${SLUG}-distill"
mkdir -p "$WORK/base"

# 1. Generate 5,416-utterance corpus (lap numbers, .0X/.XY decimals, 277 pilot names,
#    all SlapRF bracket/VTX announcements, plus IEEE Harvard + CMU Arctic general English)
python3 tools/voice-distill/build_corpus.py \
  --corpora-dir "$HOME/.cache/slaprf-fola-distill/corpora" \
  --out-dir "$WORK/dataset" \
  --id-prefix "$SLUG"

# 2. Synthesize 22,050 Hz mastered WAVs via CUDA FP16 OmniVoice (~38 min on RTX 4080 SUPER)
"$HOME/.cache/slaprf-omnivoice-venv/bin/python" tools/voice-distill/synthesize_voice.py \
  --dataset-dir "$WORK/dataset" \
  --ref-audio "$WORK/anchor/${SLUG}_ref.wav" \
  --ref-text "Exact verbatim transcript of the reference clip." \
  --log-every 100

# 3. Preprocess (Silero VAD + STFT cache), fine-tune VITS medium (~80-100 epochs = ~450k-530k
#    clip updates on 5,304 train clips), export .onnx + .onnx.json, and benchmark latency
OMP_NUM_THREADS=12 PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True \
  "$HOME/.cache/slaprf-fola-distill/piper-train-venv/bin/python" tools/voice-distill/train_and_export.py \
  --work-dir "$WORK" \
  --base-ckpt "$WORK/base/bryce-medium.ckpt" \
  --epochs-delta 95 \
  --batch-size 64 \
  --checkpoint-epochs 20 \
  --voice-id "en_US-slaprf_${SLUG}-medium" \
  --dataset-label "slaprf_${SLUG}"
```

### Key Performance & Quality Notes
- **Dual `piper_text` vs. `teacher_text`**: `build_corpus.py` feeds spelled-out words (`"fourteen point two three"`) to `OmniVoice` while writing runtime strings (`"14.23"`) to `metadata.csv`, guaranteeing 1:1 alignment with `espeak-ng`.
- **120 ms Snappy Callout Pause**: `prepareTextForPiper()` and `tightenPiperClausePauses()` in [piper_tts.ts](../../../web/src/services/piper_tts.ts) convert callout commas `, ` to `; ` for crisp word-final articulation and cap internal clause silence to **`120 ms / rate`**.
- **Convergence Check**: On the 5,416-clip corpus (`5,304` train clips), validation loss typically plateaus around **`+75` to `+95` epochs (`~35–42 minutes`)**. Always inspect `val_loss` and listen to `exported/eval_wavs/*.wav` (`01_lap_08.wav`, `12_flight_line.wav`, `15_general_1.wav`, `16_general_2.wav`) before publishing.

---

## 5. Hosting on Hugging Face Hub (`kaack/slaprf-voices`)

Never commit `60 MB` `.onnx` models to Git or push them to GitHub Pages (`100 GB/month` soft bandwidth cap). Host public and unlisted preview `.onnx` + `.onnx.json` pairs in the official **`kaack/slaprf-voices`** Hugging Face Hub repository (`https://huggingface.co/kaack/slaprf-voices/resolve/main/<voiceId>.onnx`):

1. Store the Hugging Face Write token outside Git in `~/.hf_token` or `~/.config/slaprf/hf.env` (`chmod 600`).
2. Upload `.onnx` and `.onnx.json` via `tools/voice-distill/publish_hf.py`:
   ```bash
   "$HOME/.cache/slaprf-omnivoice-venv/bin/python" tools/voice-distill/publish_hf.py \
     --repo-id "kaack/slaprf-voices" \
     --export-dir "$WORK/exported" \
     --voice-id "en_US-slaprf_${SLUG}-medium"
   ```
3. Point `modelPath` in [piper_tts.ts](../../../web/src/services/piper_tts.ts) to `${SLAPRF_HF_VOICES_BASE}/<voiceId>.onnx` (keeping `localModelPath: "./voices/<voiceId>.onnx"` for instant `localhost` / `127.0.0.1` `devserver` testing).
4. Run `go test ./web/...` to verify URL resolution and Announcer integration.
