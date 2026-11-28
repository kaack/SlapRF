---
name: tutorial-videos
description: >-
  Author, edit, record, verify, and publish SlapRF 1080p 60 FPS tutorial walkthrough videos from
  per-video directories in tutorials/<id>/video.json and tutorials/catalog.json using
  cmd/build-tutorials (isolated Xvfb X11 display, headed GPU Chrome, 120 Hz libXtst cursor
  choreography, local CUDA OmniVoice studio voiceover with cloned Fola/Orus characters and
  automatic edge-tts fallback, live WebAudio Race Announcer capture with automatic ducking, and
  anti-banded H.264 mastering). Activate whenever creating a new tutorial video, editing existing
  tutorial steps or timings, debugging tutorial audio/cursor sync, or updating #/tutorials,
  /docs/tutorials/, or YouTube channel assets.
---

# Authoring, Editing & Recording SlapRF Tutorial Videos

Each SlapRF tutorial video lives in its own self-contained directory under `tutorials/<video-id>/`:

```text
tutorials/
├── catalog.json                       # Channel metadata, categories[], and ordered videoIds[]
├── open-qualifier/
│   ├── video.json                     # Self-contained VideoSpec (metadata + steps[] + beats[])
│   └── assets/                        # Per-video assets (optional custom backdropFile, diagrams, fixtures)
└── managed-qualifier/
    ├── video.json
    └── assets/
```

[main.go](../../cmd/build-tutorials/main.go) (as well as `cmd/build-web` and `cmd/build-docs` via [spec.go](../../internal/tutorialspec/spec.go)) automatically compiles `tutorials/` into the slim public catalog JSON consumed by `#/tutorials` (`web/src/data/tutorials.json`) and Hugo `/docs/tutorials/` (`docs-site/data/tutorials.json`) without bundling Playwright selectors or recording beats into `dist/app.js`.

For the full `BeatSpec` / `ActionSpec` schema, harness internals, and SlapRF DOM selector catalog, read [harness-and-recipes.md](./references/harness-and-recipes.md).
For installing **OmniVoice** (`k2-fsa/OmniVoice`) locally on Ubuntu/Linux (`~/.cache/slaprf-omnivoice-venv`) and cloning/maintaining consistent **Fola** and **Orus** reference voices (`assets/voices/`), read [omnivoice-linux-setup.md](./references/omnivoice-linux-setup.md).

---

## 1. Mandatory Authoring & Review Workflow

Follow this exact sequence whenever creating or updating tutorial videos:

1. **Write Paired `stageDirection` + `narration` Screenplay Beats (Local OmniVoice + `edge-tts` Fallback)**:
   - Every object in `steps[].beats[]` **must** include both:
     - `"stageDirection"`: Concrete visual/audible direction describing what happens on screen and in app audio during the cue.
     - `"narration"`: Concise, natural spoken copy following `technical-writing-ste` (zero AI slop, zero em-dashes, accurate FPV race-director terminology).
   - **Dual-Character Local OmniVoice Narrators (`fola` & `orus`) + `edge-tts` Fallback**:
     - Two reference narrator anchors live in `assets/voices/`: **`fola`** (`assets/voices/fola.wav` — primary female narrator, used by default across all tutorials) and **`orus`** (`assets/voices/orus.wav` — male counterpart narrator).
     - When `~/.cache/slaprf-omnivoice-venv` (`k2-fsa/OmniVoice` on local CUDA) is present, `cmd/build-tutorials` uses OmniVoice automatically (`-tts-provider auto`) and preloads **both** `fola` and `orus` into VRAM. Set `"voice": "orus"` at the video level (`VideoSpec.Voice`) or pass `-omnivoice-character orus` for a solo male-narrated video, or set `"voice": "fola"` / `"voice": "orus"` per beat (`BeatSpec.Voice`) for two-host back-and-forth dialogue.
     - On machines without local OmniVoice, `-tts-provider auto` falls back automatically to Python `edge-tts` (see [omnivoice-linux-setup.md](./references/omnivoice-linux-setup.md) to install OmniVoice locally on Ubuntu/Linux).
     - **Inline Pronunciation Hints (`{word|spoken}`)**: When a heteronym or technical compound could be mispronounced by TTS (for example real-time `"live"` vs `"leave"`, `"read"`, or `"bass"`), wrap it in `{word|spoken}` inside `narration` using a phonetic respelling (`{live|lyve}`, `{read|red}`, `{SlapRF|Slap R F}`) or CMU ARPAbet (`{bass|B EY1 S}`). `cmd/build-tutorials` expands `{word|spoken}` for OmniVoice before hashing `/tmp/slaprf-tts-cache/` keys (and automatically rewrites standalone `live` -> `lyve` and `on-device` -> `on device`), while `tutorialspec.StripPronunciationHints` strips the markup back to plain `word` for public catalogs and `edge-tts`.
   - Call out deliberate demo shortcuts explicitly in narration (for example: wiring `Open Qualifier` straight to `Finals` for a short video instead of inserting `Multiple Mains`, `Single Elimination`, or `Double Elimination`; or muting qualifier lap-time announcements next to the clock only because simulated laps are accelerated, whereas real qualifiers keep lap-time callouts on and head-to-head brackets/mains/Finals keep them optional/off so crossings play beeps only).

2. **Enforce Synchronized Clicks, Pointers, Pre-Setup & Speedruns**:
   - **Never dismiss a modal, wizard, or callout while the narrator is still talking about it.** Set `"actionTiming": "after_narration"` on any beat that clicks `Setup` (opening a modal), `Continue`, `Continue with Visual Nodes / Table Format`, `Start Heat`, `Finish Heat`, or `Confirm Heat`. The cursor pre-glides onto the button during speech and clicks immediately *after* the sentence ends.
   - **Keep the Graph/Table switcher hint suppressed (`slaprf.rc.setupSwitcherBubbleSeen.v2 = "1"`).** `cmd/build-tutorials` suppresses the first-run switcher coachmark by default so recorded videos never waste a beat clicking `Got it`.
   - **Use declarative `"preSetup"` in `video.json` whenever a tutorial starts from an existing state.** `preSetup` supports `apiCalls[]` (with `saveAs` and `{{var.field}}` interpolation), `localStorage` / `sessionStorage` overrides, `startHash`, and silent UI `actions[]` executed before frame 0 and before WebAudio capture begins.
   - **Use `"speedrunMultiplier": 5` on repetitive middle heats.** Instead of forcing viewers to sit through multiple routine heats in real time, group repetitive middle heats (`startHeatUntilFinished`, `confirmHeat`, ...) into a beat with `"speedrunMultiplier": 5` and a voiceover explaining that we are speeding up through those heats; post-editing accelerates that segment (`setpts`), mutes chipmunk app audio during the fast-forward, and remaps all subsequent timestamps with sub-millisecond accuracy.
   - **Deterministic Simulation (`"simSeed": 42`) & Crisp HiDPI Framing (`"uiScale": 1.4`).** Every video seeds `PATCH /v1/sim` deterministically (`simSeed`, default `42`) so heat winners are 100% reproducible, and renders Chrome at `1.4x` HiDPI (`1371x771` logical desktop viewport) inside `1920x1080` so Race Control fills the frame cleanly without tiny text or wide empty margins.
   - **Explicitly click option cards before clicking Continue.** For example, in `"How would you like to configure this race?"`, use one beat to click `button[data-pick-setup-view="graph"]` (`Visual Nodes`) or `"table"` (`Table Format`), and a separate `"after_narration"` beat to click `button[data-setup-view-confirm]`.
   - **Point the cursor at visual landmarks and zoom into nodes when 4+ nodes are on screen (`zoomNode`).**
     - When `< 4` nodes are on screen, or when demonstrating structural graph changes where the whole bracket must stay visible for context (checking in batches of pilots to watch rounds/lanes appear, wiring rounds, or appending a new round), keep the full `Fit View` (`button[data-rc-ui="fit-view"]`).
     - Whenever `>= 4` nodes are on screen and the narrator describes or interacts with details inside a specific node (seats, bump-up slots, round pills, manual heat edits, late check-ins, or Finals settings), use `"type": "zoomNode"` on that node/card first: with `4` nodes it pans and zooms in slightly (`~0.80x`), and with `5+` nodes it glides the cursor onto that node and zooms in (`~1.0x`) to center it legibly on screen, then click `Fit View` (`button[data-rc-ui="fit-view"]`) when zooming back out.
     - On Visual Nodes (`graph`) tutorials, manage pilot check-in, `AWY`, and `DNC` directly on the **Pilots Roster** card (`[data-round-node="stage1-pilots-in"]`) in `Setup` rather than switching to the `Pilots` tab (which is primarily for Table view).
     - Never snap scrollable modals or lists in 1 frame: `scrollLocatorIntoClearView` animates `scrollTop` smoothly at 60 FPS (`requestAnimationFrame` minimum-jerk) before moving and clicking the target control.
   - **Never talk over the Race Announcer's countdown, finish horn, or champion callout.** Always set `"actionTiming": "after_narration"` on `startHeat`, `startHeatUntilFinished`, `stopHeat`, and `confirmHeat` beats. Keep SlapRF's genuine `5s` countdown (`"In less than 5"`) intact; the harness automatically ducks background gate-pass beeps to `-16 dB` (`0.16`) during narrator speech and restores app audio to `0.96` in the foreground when the narrator pauses.

3. **Record & Iterate One Video at a Time (`-id <video-id>`)**:
   - When creating or revising multiple videos, render **only the first target video** (`-id <id>`), verify it, and let the user review and approve it before spending 5 minutes rendering the next video. Fixes discovered on Video 1 (UI bugs, tab order, pacing) carry straight into Video 2.
   ```bash
   go run ./cmd/build-tutorials -out ./_tutorials -id open-qualifier -update-timestamps
   ```

4. **Corroborate Logs, Audio & Extracted PNG Frames Before Presenting**:
   - Verify in `build-tutorials` stdout:
     - `clean seed verified: map[activePractice: practices:0 raceArmed:false races:0]` (guarantees zero background practice announcer chatter at `0:00`).
     - `captured live app Announcer audio: ... max_volume: ...` (confirms live WebAudio capture succeeded).
     - Zero Node deprecation warnings (`NODE_OPTIONS=--no-deprecation` is set automatically).
   - Extract key PNG frames with `ffmpeg -ss <sec> -i ./_tutorials/<file>.mp4 -frames:v 1` and inspect them via `read_file` to catch any UI layout bugs, unseated heats, clipped callouts, or mistimed clicks before showing the user. If a frame reveals an underlying SlapRF bug, fix and unit-test the app code first, then re-record.

5. **Strict User Approval Gate Before YouTube Upload (`youtube-publish` Skill)**:
   - **Never upload to YouTube until the user has reviewed and approved the local `.mp4` file(s) in `./_tutorials/`.**
   - Once approved, use `go run ./cmd/publish-youtube` (see [SKILL.md](../youtube-publish/SKILL.md)) to upload new tutorials (`-media-dir ./_tutorials`) or replace an updated tutorial (`-media-dir ./_tutorials -replace <id>`, which uploads the new MP4 + thumbnail, swaps its slot in the `SlapRF Tutorials` playlist, marks the old video `Unlisted`, updates `youtubeVideoId` in `tutorials/<id>/video.json`, and syncs `web/src/data/tutorials.json` and `docs-site/data/tutorials.json`), then run `go test ./...`.

---

## 2. Common Recipes

### Recipe A: Create a New Tutorial Video
1. Create `tutorials/<new-id>/video.json` and `tutorials/<new-id>/assets/.keep`, then append `"<new-id>"` to `"videoIds"` in [catalog.json](../../tutorials/catalog.json).
2. Populate `tutorials/<new-id>/video.json` with `id` (matching the directory name), `title`, `category` (`getting-started`, `practice`, `qualifying`, `race-setup`, or `hardware`), `categoryLabel`, `tryHash`, `summary`, `outputFile` (`<new-id>-tutorial.mp4`), `thumbnailFile` (`<new-id>-thumbnail.png`), optional `backdropFile` (`assets/<file>.png` if overriding the default backdrop), 2-line `introTitle`, `introNarration`, `maxDurationSec` (`300`–`360`), `voice` (`en-US-AndrewNeural`), `voiceRate` (`-5%`), and `simSpeedMultiplier` (`8`).
3. Break the workflow into `4`–`7` logical `steps[]`, each containing short, single-thought `beats[]` with `stageDirection`, `narration`, optional `actionTiming: "after_narration"`, and `1`–`3` `actions[]` (see [harness-and-recipes.md](./references/harness-and-recipes.md) for all action types and selectors).
4. Remember that newly created races in SlapRF start with **zero checked-in pilots (`checkedIn: false`)** — include checking in arriving pilots via `button[data-pilots-checkin-toggle="<slot>"]` in `Pilots`!
5. Run `go run ./cmd/build-tutorials -out ./_tutorials -id <new-id> -update-timestamps`, which writes measured `durationSec`, `durationLabel`, and per-step `startSec` back to `tutorials/<new-id>/video.json` only, syncs the slim public catalogs in `web/src/data/tutorials.json` and `docs-site/data/tutorials.json`, and reverts `internal/api/generated/version.json`.

### Recipe B: Edit or Re-Time an Existing Tutorial Video
1. Open `tutorials/<id>/video.json` and locate the target `step` and `beat`.
2. If a modal or tooltip closes while the narrator is still speaking, split the selection click and confirmation click into two beats and add `"actionTiming": "after_narration"` to the confirmation beat.
3. Re-run `go run ./cmd/build-tutorials -out ./_tutorials -id <id> -update-timestamps` (or `go run ./cmd/build-tutorials -sync-only` if you only edited catalog text / `youtubeVideoId` without changing recorded video timing).

### Recipe C: Choreograph Word-Exact Hover Tours (`atMs`)
When a single sentence names multiple UI controls in sequence (for example, touring workspace tabs), measure exact `WordBoundary` offsets from `edge-tts` and set `"atMs"` (`~550ms` before each target word so the `~520ms` minimum-jerk glide lands right on the word):
```bash
uvx --from edge-tts python3 -c '
import asyncio, edge_tts
async def main():
    c = edge_tts.Communicate(
        "Notice how the navigation tabs follow the order you run an event: set up the race in Setup, configure your Track, check in Pilots, queue walk-ups in Queue, and run heats in Run.",
        "en-US-AndrewNeural", rate="-5%", boundary="WordBoundary"
    )
    async for m in c.stream():
        if m["type"] == "WordBoundary":
            print(f"{int(m[\"offset\"]/10000)}ms: {m[\"text\"]}")
asyncio.run(main())
'
```

### Recipe D: Post-Render Verification Commands
```bash
# 1. Verify 1920x1080 @ 60/1 FPS H.264 + AAC streams and total duration:
ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate -show_entries format=duration -of compact ./_tutorials/<id>-tutorial.mp4

# 2. Verify quiet title-fade gap vs active 5s countdown announcer audio:
ffmpeg -v info -ss 12.7 -t 1.2 -i ./_tutorials/<id>-tutorial.mp4 -af volumedetect -f null - 2>&1 | grep -E "mean_volume|max_volume"
ffmpeg -v info -ss 145 -t 12 -i ./_tutorials/<id>-tutorial.mp4 -af volumedetect -f null - 2>&1 | grep -E "mean_volume|max_volume"

# 3. Extract verification frames to scratch/ and inspect with read_file:
ffmpeg -y -v error -ss 35 -i ./_tutorials/<id>-tutorial.mp4 -frames:v 1 /tmp/verify_frame.png
```
