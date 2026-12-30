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
     - Two reference narrator anchors live in `assets/voices/`: **`fola`** (`assets/voices/fola.wav`, primary female narrator, used by default across all tutorials) and **`orus`** (`assets/voices/orus.wav`, male counterpart narrator).
     - When `~/.cache/slaprf-omnivoice-venv` (`k2-fsa/OmniVoice` on local CUDA) is present, `cmd/build-tutorials` uses OmniVoice automatically (`-tts-provider auto`) and preloads **both** `fola` and `orus` into VRAM. Set `"voice": "orus"` at the video level (`VideoSpec.Voice`) or pass `-omnivoice-character orus` for a solo male-narrated video, or set `"voice": "fola"` / `"voice": "orus"` per beat (`BeatSpec.Voice`) for two-host back-and-forth dialogue.
     - On machines without local OmniVoice, `-tts-provider auto` falls back automatically to Python `edge-tts` (see [omnivoice-linux-setup.md](./references/omnivoice-linux-setup.md) to install OmniVoice locally on Ubuntu/Linux).
     - **Inline Pronunciation Hints (`{word|spoken}`) & Built-In Technical Pronunciations**:
       - `cmd/build-tutorials` automatically pronounces `SlapRF Link` smoothly without a mid-name pause (`"Slap R F Link"`, never comma-separated), `ELRS` (and `ExpressLRS`, which scripts should always write as `ELRS`) using single-word `[IY2 EH0 L AA0 R EH1 S]` on studio voices (`fola`/`orus`) and raw `"ELRS"` on `-omnivoice-ref` human voice clones, `EdgeTX` as a single continuous word (`[EH1 JH T IY2 EH2 K S]`), `RSSI` as `"R-S-S-I"`, standalone `live` as `"lyve"`, and `on-device` as `"on device"`.
       - Always write `{SYS|system} button` when referring to the EdgeTX `SYS` key (raw `SYS` can be mispronounced by TTS). For other heteronyms or acronyms, wrap `{word|spoken}` using a phonetic respelling (`{R4|R four}`, `{TX16S|T X sixteen S}`, `{slaprf.link|Slap R F dot link}`) or CMU ARPAbet (`{bass|B EY1 S}`). `tutorialspec.StripPronunciationHints` strips the markup back to plain `word` for public catalogs and `edge-tts`.
     - **Clear Third-Person Persona Framing & Pacing Across Transitions**:
       - In multi-persona tutorials (for example, a Race Director or session host on the SlapRF computer and an arriving pilot on an EdgeTX radio), always introduce every persona switch explicitly in third person (for example, *"Now let's pretend we are a race pilot who just arrived at the flight line, and bring up that pilot's EdgeTX radio"* or *"Now let's switch to the Race Director's screen in SlapRF Race Control"*). Never use ambiguous first-person shifts (*"Now I switch to here"*), and focus narration on the **action** (*"The pilot enters their callsign"*, *"Enable a couple of pilots who are already flying"*) rather than treating fixture callsigns as mandatory inputs (only name a specific callsign when pointing out a concrete example on screen, such as *"For example, let's switch MeWo to R4"*).
       - Never write fast run-on sentences across screen transitions. End sentences cleanly with a period or split screen transitions into separate beats so each page has natural breathing room.
     - **Terminology & Product Boundaries**:
       - Always say **"local Wi-Fi"** (never *"venue Wi-Fi"*), **"channel switcher"** (never *"channel chooser"*), and never hardcode `"CH5"` or `"SF"` when describing quad arming (arming switches and channels are user-configurable).
       - Remember that the SlapRF Link radio flasher is **browser-based in the docs** (`/docs/slaprf-link/flashing-and-installation/`), never inside the portable/desktop SlapRF timing app.
   - Call out deliberate demo shortcuts explicitly in narration (for example: wiring `Open Qualifier` straight to `Finals` for a short video instead of inserting `Multiple Mains`, `Single Elimination`, or `Double Elimination`; or muting qualifier lap-time announcements next to the clock only because simulated laps are accelerated, whereas real qualifiers keep lap-time callouts on and head-to-head brackets/mains/Finals keep them optional/off so crossings play beeps only).

2. **Enforce Synchronized Clicks, Pointers, Pre-Setup & Speedruns**:
   - **Never dismiss a modal, wizard, or callout while the narrator is still talking about it.** Set `"actionTiming": "after_narration"` on any beat that clicks `Setup` (opening a modal), `Continue`, `Continue with Visual Nodes / Table Format`, `Start Heat`, `Finish Heat`, or `Confirm Heat`. The cursor pre-glides onto the button during speech and clicks immediately *after* the sentence ends.
   - **Keep the Graph/Table switcher hint suppressed (`slaprf.rc.setupSwitcherBubbleSeen.v2 = "1"`).** `cmd/build-tutorials` suppresses the first-run switcher coachmark by default so recorded videos never waste a beat clicking `Got it`.
   - **Use declarative `"preSetup"` in `video.json` whenever a tutorial starts from an existing state.** `preSetup` supports `apiCalls[]` (with `saveAs` and `{{var.field}}` interpolation), `localStorage` / `sessionStorage` overrides, `startHash`, and silent UI `actions[]` executed before frame 0 and before WebAudio capture begins.
   - **Use `"speedrunMultiplier": 5` on repetitive middle heats.** Instead of forcing viewers to sit through multiple routine heats in real time, group repetitive middle heats (`startHeatUntilFinished`, `confirmHeat`, ...) into a beat with `"speedrunMultiplier": 5` and a voiceover explaining that we are speeding up through those heats; post-editing accelerates that segment (`setpts`), mutes chipmunk app audio during the fast-forward, and remaps all subsequent timestamps with sub-millisecond accuracy.
   - **Deterministic Simulation (`"simSeed": 42`) & Crisp HiDPI Framing (`"uiScale": 1.4`).** Every video seeds `PATCH /v1/sim` deterministically (`simSeed`, default `42`) so heat winners are 100% reproducible, and renders Chrome at `1.4x` HiDPI (`1371x771` logical desktop viewport) inside `1920x1080` so Race Control fills the frame cleanly without tiny text or wide empty margins.
   - **Explicitly click option cards before clicking Continue.** For example, in `"How would you like to configure this race?"`, use one beat to click `button[data-pick-setup-view="graph"]` (`Visual Nodes`) or `"table"` (`Table Format`), and a separate `"after_narration"` beat to click `button[data-setup-view-confirm]`.
   - **Eliminate dead air on navigation transitions and point the cursor at visual landmarks**:
     - Never leave the screen static during a long 7-10 second sentence waiting for `"after_narration"`. Keep `"after_narration"` transition beats concise (*"Next, let's head over to the Run tab"*, clicking right after the short sentence and explaining the tab in the next beat), OR start moving/clicking on the transition phrase using `"atMs"` (*"Returning to the menu, the director opens Signals..."* with `BACK` at the start of the sentence).
     - Whenever narration calls out passive UI controls or status badges without clicking them (for example Practice `Pause`/`Stop` buttons, a pilot's green `Ready` pill in the Flight Line `Status` column `tr[data-seat-slot="<slot>"] .is-table-status-pill`, or the radio's `LAP_AUDIO_TOGGLE` button), add `"type": "hover"` timed with `"atMs"` so the cursor guides the viewer's eye in sync with the voiceover.
     - For non-interactive cards drawn on the `480x272` EdgeTX LCD canvas (such as `PERSONAL BEST`, `BEST 3-CONSEC`, and `AVG LAP` on `My Practice`), use `"type": "hover"` on `"[data-testid=\"etx-A-canvas\"]"` with `"optionId": "lcd:<x>,<y>"` (for example `"lcd:83,144"`, `"lcd:240,144"`, `"lcd:397,144"`).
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
   - When uploading ahead of a software release so videos can be flipped public at launch time, pass `-privacy unlisted` to `cmd/publish-youtube` (see [SKILL.md](../youtube-publish/SKILL.md)). For live replacements of already-public catalog tutorials, use `go run ./cmd/publish-youtube -media-dir ./_tutorials -replace <id>`, then run `go test ./...`.

---

## 2. Common Recipes

### Recipe A: Create a New Tutorial Video
1. Create `tutorials/<new-id>/video.json` and `tutorials/<new-id>/assets/.keep`, then append `"<new-id>"` to `"videoIds"` in [catalog.json](../../tutorials/catalog.json).
2. Populate `tutorials/<new-id>/video.json` with `id` (matching the directory name), `title`, `category` (`getting-started`, `practice`, `qualifying`, `race-setup`, or `hardware`), `categoryLabel`, `tryHash`, `summary`, `outputFile` (`<new-id>-tutorial.mp4`), `thumbnailFile` (`<new-id>-thumbnail.png`), optional `backdropFile` (`assets/<file>.png` if overriding the default backdrop), 2-line `introTitle`, `introNarration`, `maxDurationSec` (`300`–`360`), `voice` (`en-US-AndrewNeural`), `voiceRate` (`-5%`), and `simSpeedMultiplier` (`8`).
3. Break the workflow into `4`–`7` logical `steps[]`, each containing short, single-thought `beats[]` with `stageDirection`, `narration`, optional `actionTiming: "after_narration"`, and `1`–`3` `actions[]` (see [harness-and-recipes.md](./references/harness-and-recipes.md) for all action types and selectors).
4. Remember that newly created races in SlapRF start with **zero checked-in pilots (`checkedIn: false`)**, so include checking in arriving pilots via `button[data-pilots-checkin-toggle="<slot>"]` in `Pilots`!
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

### Recipe D: Record Dual SlapRF App + EdgeTX Radio (TX16S PiP) Tutorials
When a tutorial demonstrates both the SlapRF App and SlapRF Link on an EdgeTX transmitter (`tools/edgetx/SlapRF.lua`), mount the interactive **RadioMaster TX16S Picture-in-Picture (PiP) Overlay** directly in `video.json`:
1. Add `"radioOverlay"` at the top level of `tutorials/<id>/video.json` with `"script": "SlapRF.lua"`, `"bootToHome": true`, and `"linkOffline": true` so the radio starts on the realistic EdgeTX Model Home screen and walks through the genuine connection wizard:
   ```json
   "radioOverlay": {
     "script": "SlapRF.lua",
     "uid": "B400DB169319",
     "label": "TX16S · Race Pilot",
     "modelName": "5IN RACER",
     "corner": "bottom-left",
     "initialState": "docked",
     "bootToHome": true,
     "linkOffline": true
   }
   ```
   - `cmd/build-tutorials` mounts the PiP overlay with `hideHud: true` (hiding floating `Quad Arm` / `Dock Radio` chrome so fourth-wall controls never appear on camera) and shares a dedicated non-ducking radio audio bus or muted background announcer when needed so radio UI beeps and spoken EdgeTX lap callouts never fight background Race Announcer speech.
   - Choose `"corner": "bottom-left"` (or call `"type": "setRadioCorner", "value": "bottom-left"`) whenever the docked PiP would otherwise cover right-hand table columns like the Flight Line `Status` (`Ready` / `Staged`) pill.
2. **Cue `expandRadio` strictly at the end of the persona-introduction beat**:
   - Set `"actionTiming": "after_narration"` on the beat ending with *"...and bring up their EdgeTX radio."* `expandRadio` does not move the OS cursor prematurely while the narrator speaks and smoothly zooms the TX16S into center focus right as the sentence finishes.
3. **Show every real EdgeTX launch, Wi-Fi list selection, and Server Connected screen**:
   - Press `[data-testid="etx-A-sys"]` to open EdgeTX `TOOLS` (note: pressing `SYS` while already inside a running Lua app is intentionally a no-op, matching real EdgeTX) and tap `[data-etx-hit="A"][data-etx-target="TOOL_SlapRF.lua"]`.
   - **Never single-tap a Wi-Fi row in 1 frame**: first press `[data-testid="etx-A-enter"]` to enter `WIFI_LIST`, press `[data-testid="etx-A-next"]` (if selecting row 2, e.g. `SlapRF-Field | SAVED`) and hold `~750-850ms` so the yellow selection border clearly shows the network selected in the list, then press `[data-testid="etx-A-enter"]` (or tap the row) so `CONNECTING TO WI-FI` -> `WI-FI CONNECTED` (`WIFI_CONTINUE`) -> `SLAPRF SERVER CONNECTED` (`DISCOVER_CONTINUE`) -> Step 2 Profile confirmation (`CONTINUE AS <CALLSIGN>`, `CONTINUE`) each display legibly.
   - When confirming the on-screen keyboard (`"type": "radioType"` or `KB_SUBMIT`), say *"tap confirm"* (matching the checkmark key, not *"tap Join Wi-Fi"*).
   - Toggle simulated quad arming via `"type": "setRadioArmed"` (`"value": "true"` / `"false"`), never by clicking `[data-testid="etx-A-arm"]` (which is hidden under `hideHud: true`).
4. **Live Heat Countdown -> `GO!` -> `IN REVIEW` Choreography (`startHeat` with `optionId: "expand_radio_live"`)**:
   - On Race Pilot live heat tutorials, pass `"optionId": "expand_radio_live"` on `startHeat`: right after clicking `Start Heat`, the harness parks the OS cursor outside the bezel (`x=84, y=620` so it never covers the live Lap counter), arms the quad, and expands the pilot's radio **before** the start horn so viewers watch the 5-second countdown (`STARTING SOON` / `IN 5s..1s`) flip live to **`GO!`** on the horn, track live laps in flight, and see `My Race` enter **`IN REVIEW`** (with provisional Fastest Lap and Best 3-Consecutive) before docking back to the Race Director screen to click `Confirm Heat`.
5. **Simulator Pacing, Background Announcer Muting & Default Track Hygiene**:
   - On Practice Pilot and Practice Promo videos where other pilots are already flying laps in the background from `0:00`, always mute the host computer's web Race/Practice Announcer in `preSetup.localStorage` (`"gate-timer.announcer": { "enabled": false, "keepScreenAwake": true, "qualifierLapCallouts": false, "raceLapCallouts": false, "rate": 1, "testPhrase": "", "voiceURI": "piper:en_US-lessac-medium", "volume": 0.95 }`) so background host announcer chatter never interrupts the narrator while keeping the EdgeTX radio's own speaker (`playTone` / `playNumber` / `playFile`) audible.
   - Connected Practice Pilot radios with `setRadioArmed: "false"` hold their simulated quad on the pad (`0` laps) so `My Practice` always opens clean before takeoff.
   - Note that `seedServerViaPage` creates a 1-gate `Start / Finish` track (`timerId: 2` = `T1`, while `timerId: 1` is USB Hub `H1`, and `timerId: 3, 4` are `T2, T3`), whereas default simulation has 3 gates unless reset; never assign `assignedTimerId: 2` to a new `SECTOR_GATE` (which steals `T1` from `Start / Finish`! Use `3` and `4` if adding split gates to a 1-gate track).
   - When demonstrating live `Signals` / `RSSI` graphs on the radio, temporarily set `/v1/sim` `speedMultiplier` back to `1` via `"type": "apiCall"` (`PATCH /v1/sim {"speedMultiplier": 1}`) so the RF bar and scrolling trace move at realistic human speed.

### Recipe F: Record Standalone Social Promotional Videos & `https://slaprf.link` Browser Finale
For social demo videos (`r/fpv`, Facebook, YouTube) narrated with a human voice clone (`-omnivoice-ref`):
1. Store the standalone spec in an isolated suite directory with `-skip-title-card` and pass `-omnivoice-ref <clean_conversational_10s.wav> -omnivoice-ref-text "<exact verbatim transcript>"` so public tutorial catalogs remain untouched.
2. Open with a warm conversational introduction that states what the system is and frames the specific workflow being demoed (never open abruptly mid-action, and never call out competing timing systems).
3. For the `https://slaprf.link` browser simulator call-to-action ending, use the two-stage GPU-composited transition:
   - Beat A (`"type": "showLinkCallout"`, `"url": "https://slaprf.link"`): Fades to `#05070c` black with the **`https://slaprf.link`** badge large and centered (`scale(1.62)`) right when calling out the URL, while pre-loading `/link/?aPhrase=morbidfpv&aForm=tx16s_color&aFresh=0` (with `slaprf_etx_sd:/LOGS/slaprf_last.txt = "pp"`) onto the Color TX16S **Resuming Session** screen underneath.
   - Beat B (`"type": "revealLinkSimulator"` + `linkSim:` actions): Fades the live browser simulator in underneath while `https://slaprf.link` smoothly glides out of the way to the bottom-right corner, clicks `linkSim:[data-etx-hit="A"][data-etx-target="RE_RESUME"]` (`RESUME`), and scrolls across the Color TX16S **SlapRF Carousel Menu** (`linkSim:[data-testid="etx-A-next"]`) as the hero ending.

### Recipe E: Post-Render Verification Commands
```bash
# 1. Verify 1920x1080 @ 60/1 FPS H.264 + AAC streams and total duration:
ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate -show_entries format=duration -of compact ./_tutorials/<id>-tutorial.mp4

# 2. Verify quiet title-fade gap vs active 5s countdown announcer audio:
ffmpeg -v info -ss 12.7 -t 1.2 -i ./_tutorials/<id>-tutorial.mp4 -af volumedetect -f null - 2>&1 | grep -E "mean_volume|max_volume"
ffmpeg -v info -ss 145 -t 12 -i ./_tutorials/<id>-tutorial.mp4 -af volumedetect -f null - 2>&1 | grep -E "mean_volume|max_volume"

# 3. Extract verification frames to scratch/ and inspect with read_file:
ffmpeg -y -v error -ss 35 -i ./_tutorials/<id>-tutorial.mp4 -frames:v 1 /tmp/verify_frame.png
```
