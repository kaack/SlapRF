# Local OmniVoice Setup & Voice Cloning on Ubuntu / Linux

SlapRF's 1080p 60 FPS tutorial videos (`cmd/build-tutorials`) use **[k2-fsa/OmniVoice](https://huggingface.co/k2-fsa/OmniVoice)** running locally on an NVIDIA CUDA GPU (`RTX 30xx/40xx+`, ~2–3 GB VRAM in `float16`) for fast, zero-rate-limit studio narration with deterministic zero-shot voice cloning.

Two reference character voices are tracked in the repository under `assets/voices/` so every tutorial video keeps an identical narrator timbre across sessions and machines:

| Character ID | Tracked Reference WAV | Role |
| :--- | :--- | :--- |
| **`fola`** *(default)* | `assets/voices/fola.wav` | Primary warm, clear female narrator used across SlapRF tutorials |
| **`orus`** | `assets/voices/orus.wav` | Calm, grounded male counterpart narrator for solo male videos or two-host dialogue |

---

## 1. Ubuntu / Debian System Prerequisites

Install `ffmpeg`, `xvfb`, X11 `libXtst` headers (for 120 Hz OS cursor choreography), `sox` / `libsndfile1` (for 24 kHz audio I/O), and `uv` (or `python3-venv`):

```bash
sudo apt-get update
sudo apt-get install -y \
  ffmpeg \
  xvfb \
  libx11-dev \
  libxtst-dev \
  libsndfile1 \
  sox \
  libsox-fmt-all \
  python3-venv
```

Verify an NVIDIA CUDA GPU is visible if hardware acceleration is available (CPU fallback works automatically in `float32`, though CUDA `float16` is ~15x faster):

```bash
nvidia-smi
```

---

## 2. Create the Auto-Discovered `~/.cache/slaprf-omnivoice-venv` Environment

`resolveOmniVoicePython()` in `cmd/build-tutorials/main.go` automatically discovers `~/.cache/slaprf-omnivoice-venv/bin/python` (or `OMNIVOICE_PYTHON=/custom/path/bin/python`).

Set up the isolated virtualenv using `uv` (recommended) or `python3 -m venv`:

```bash
# Install uv if not already on PATH:
command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh

# Create ~/.cache/slaprf-omnivoice-venv with Python 3.12:
uv venv ~/.cache/slaprf-omnivoice-venv --python 3.12

# Install CUDA-enabled PyTorch + OmniVoice + soundfile:
uv pip install --python ~/.cache/slaprf-omnivoice-venv/bin/python \
  torch torchaudio \
  omnivoice \
  soundfile \
  huggingface_hub
```

> **Note for Newer NVIDIA Drivers / CUDA 12.x–13.x**: If the default PyPI `torch` wheel does not detect `torch.cuda.is_available() == True`, install PyTorch from the matching CUDA wheel index (`--index-url https://download.pytorch.org/whl/cu124` or `cu128`) before installing `omnivoice`.

---

## 3. Warm Up Model Weights & Verify `fola` / `orus` Cloning

Run this one-liner once to download `k2-fsa/OmniVoice` into `~/.cache/huggingface/hub/` and verify both tracked character anchors (`fola` and `orus`) synthesize cleanly on CUDA:

```bash
~/.cache/slaprf-omnivoice-venv/bin/python - <<'PY'
import json, torch, soundfile as sf
from omnivoice import OmniVoice

print("PyTorch:", torch.__version__, "| CUDA available:", torch.cuda.is_available())
device = "cuda:0" if torch.cuda.is_available() else "cpu"
dtype = torch.float16 if torch.cuda.is_available() else torch.float32

model = OmniVoice.from_pretrained("k2-fsa/OmniVoice", device_map=device, dtype=dtype)
manifest = json.load(open("assets/voices/manifest.json", "r", encoding="utf-8"))
shared_ref_text = manifest["refText"]

for name, info in manifest["voices"].items():
    wav_path = f"assets/voices/{info['file']}"
    ref_text = info.get("refText") or shared_ref_text
    vcp = model.create_voice_clone_prompt(ref_audio=wav_path, ref_text=ref_text)
    torch.manual_seed(42)
    out = model.generate(
        text="Welcome to Slap R F. Your local OmniVoice narrator is ready.",
        language="en",
        voice_clone_prompt=vcp,
        normalize_text=False,
    )
    arr = out[0].squeeze()
    if hasattr(arr, "cpu"):
        arr = arr.cpu().numpy()
    sf.write(f"/tmp/verify-{name}.wav", arr, getattr(model, "sampling_rate", 24000))
    print(f"Verified character '{name}' -> /tmp/verify-{name}.wav ({len(arr)/24000:.2f}s)")
PY
```

---

## 4. How Reference-Anchor Voice Cloning & Consistency Work

OmniVoice is a **zero-shot voice-cloning** model rather than a checkpoint fine-tuning pipeline: instead of training LoRA weights for hours, `model.create_voice_clone_prompt(ref_audio=..., ref_text=...)` extracts acoustic speaker/prosody tokens directly from a clean **5–10 second** reference WAV clip plus its exact spoken transcript (`refText`).

To guarantee **100% consistent timbre from video to video**:
1. **Committed Reference Anchors (`assets/voices/`)**:
   - `assets/voices/fola.wav` (`24 kHz`, 16-bit mono PCM, ~6.4s)
   - `assets/voices/orus.wav` (`24 kHz`, 16-bit mono PCM, ~6.8s)
   - `assets/voices/manifest.json` stores `defaultVoice` (`"fola"`), the exact `refText` spoken in those clips (`"Welcome to Slap R F. In this tutorial, I will walk you through setting up and running your race timing system."`), and each character's metadata.
2. **Preloaded Multi-Character Daemon in `cmd/build-tutorials`**:
   - On startup, `startOmniVoiceDaemon` loads `assets/voices/manifest.json` and pre-builds `voice_clone_prompt` tensors in VRAM for **every** entry in `voices` (`fola` and `orus`).
   - Each synthesized beat seeds `torch.manual_seed(seed + (hash(char_key + "|" + text) & 0xFFFF))` and caches the resulting WAV in `/tmp/slaprf-tts-cache/` keyed by `(anchorID, character, text)` so unchanged beats render in `0 ms` on re-runs.
3. **Solo vs Two-Host Back-and-Forth Dialogue**:
   - **Default (`fola` across all beats)**:
     ```bash
     go run ./cmd/build-tutorials -out ./_tutorials -id open-qualifier -tts-provider omnivoice -omnivoice-character fola -update-timestamps
     ```
   - **Solo `orus` video**: Pass `-omnivoice-character orus` on the CLI, or set `"voice": "orus"` at the top level of `tutorials/<id>/video.json`.
   - **Two-host dialogue in one video**: Set `"voice": "fola"` and `"voice": "orus"` on alternating objects in `steps[].beats[]` inside `video.json`; the daemon switches preloaded `voice_clone_prompt`s per beat with zero reload latency.
4. **FPV Technical Pronunciation Cookbook (CMU ARPAbet & Respelling Rules)**:
   - OmniVoice supports two complementary ways to control pronunciation:
     1. **Single-bracket CMU ARPAbet (`[PHONEME1 PHONEME2 ...]`)**: Forces exact phonemes as **one continuous prosodic word** with stress digits (`1` = primary stress, `2` = secondary stress, `0` = unstressed/reduced vowel so rapid acronyms glide together instead of sounding spelled out). Use a single `[...]` bracket when two morphemes join cleanly across consonants (like `EdgeTX` -> `[EH1 JH T IY2 EH2 K S]`), and keep a stem outside `[...]` when a final `S` + initial vowel inside one bracket would resyllabify (like `Express` + `LRS` -> `Express [EH1 L AA1 R EH1 S]` on studio voices, or `Express-L-R-S` / `E-L-R-S` on human voice clones).
     2. **Hyphenated / spaced letter respellings or inline `{word|spoken}` hints**: Use `{word|spoken}` in `video.json` so `tutorialspec.StripPronunciationHints` keeps clean display spelling (`word`) in `web/src/data/tutorials.json` and `docs-site/data/tutorials.json` while `prepareNarrationForOmniVoice` feeds `spoken` (or `[ARPAbet]`) to OmniVoice.
   - **Canonical Pronunciations Built Into `cmd/build-tutorials` (`prepareNarrationForOmniVoice` & `clean_for_speech`)**:

     | Term in `video.json` | Raw TTS Failure Mode | Exact OmniVoice Expansion | Why It Works |
     | :--- | :--- | :--- | :--- |
     | `ELRS` *(always prefer `ELRS` over `ExpressLRS` in scripts)* | Raw `ELRS` slurs as *"elmers"*, `E-L-R-S` sounds choppy on studio voices, and `[EH1 L ...]` omits the `"EE"` (`IY`) vowel and says *"L-R-S"* | `[IY2 EH0 L AA0 R EH1 S]` *(studio `fola`/`orus`)* / `E-L-R-S` *(human voice clone `-omnivoice-ref`)* | Letter `E` is `IY2` (not `EH`); `[IY2 EH0 L AA0 R EH1 S]` fuses `"ee-el-ar-ESS"` into one smooth natural acronym word (`ExpressLRS` also maps here automatically) |
     | `EdgeTX` | Says *"Edge Tee Text"* (`"Edge T X"`) or three separate words (`"Edge Tee Ex"`) | `[EH1 JH T IY2 EH2 K S]` | Single `[...]` span fuses `Edge` + `TX` (`JH + T` has no vowel resyllabification) into one crisp word without trailing *"Text"* |
     | `RSSI` | Reads as word *"rissy"* (`rssi`) or slow spaced letters | `R-S-S-I` | Hyphenated uppercase `R-S-S-I` cues fast natural acronym prosody (`"ar-ess-ess-eye"`) without word-boundary gaps |
     | `SlapRF Link` | Unnatural mid-brand pause when comma-separated | `Slap R F Link` | Keep `Slap R F` and `Link` adjacent with zero punctuation so they flow together like *"Google Chrome"* |
     | `{SYS\|system}` | Raw `SYS` sounds like *"U-wise"* or *"sis"* | `system` | Always author `{SYS\|system} button` in `video.json` |
     | `live` / `{live\|lyve}` | Heteronym misread as verb *"leave"* | `lyve` | Built-in regex rewrites standalone `live` -> `lyve` |

   - **Important ARPAbet Adjacency Rule**: Never place two `[...]` ARPAbet blocks directly adjacent with only whitespace between them (for example `"[EH0 K S ...] [EH1 JH ...]"` from `"ExpressLRS EdgeTX"`), which can cause zero-shot voice clones to stutter at the bracket boundary. Always keep at least one plain English word between them (for example, *"your EdgeTX radio running ExpressLRS"*).

---

## 5. Cloning / Adding a New Character or Human Voice Clone (`-omnivoice-ref`)

If you ever want to add another narrator character or narrate a video with a real human voice clone (`-omnivoice-ref` + `-omnivoice-ref-text`):

1. **Use an authentic conversational speech sample (never warm-up pangrams!)**:
   - Capture or slice an **8-12 second** natural conversational intro clip (for example, *"Hey everyone, in this video I want to show you..."*) free of background music, echo, or clipping.
   - **Critical pitfall**: Never include stiff pangrams (*"The quick brown fox jumps over the lazy dog"*) in the reference WAV, and **never pass a mismatched or approximate `-omnivoice-ref-text`**. Even a minor transcript mismatch causes OmniVoice to distort the speaker's accent or hallucinate garbled syllables at the start of generated clips.
2. **Normalize to `24 kHz` 16-bit mono PCM WAV** with gentle leading/trailing silence trim using `ffmpeg`:
   ```bash
   ffmpeg -y -i raw_sample.wav \
     -af "silenceremove=start_periods=1:start_silence=0.08:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_silence=0.12:start_threshold=-45dB,areverse,loudnorm=I=-18:TP=-1.5:LRA=9" \
     -ar 24000 -ac 1 -c:a pcm_s16le \
     assets/voices/<character>.wav
   ```
3. **Register in `assets/voices/manifest.json` or pass via `-omnivoice-ref`**:
   - For a reusable character, add an entry under `"voices"` in `assets/voices/manifest.json` with `"file"`, `"gender"`, `"description"`, and exact `"refText"`.
   - For a standalone video narrated with a human voice clone, pass `-omnivoice-ref /path/to/ref_11s.wav -omnivoice-ref-text "Exact verbatim transcript..."` (note the flag name is `-omnivoice-ref`, not `-omnivoice-ref-audio`).
