# SlapRF Tutorial Recording Harness & Reference (`cmd/build-tutorials`)

Deep reference for the recording pipeline in [main.go](../../../cmd/build-tutorials/main.go), per-video directory loading in [spec.go](../../../internal/tutorialspec/spec.go) (`tutorials/catalog.json` + `tutorials/<id>/video.json` + `tutorials/<id>/assets/`), and common SlapRF UI selectors.

---

## 1. Recording Harness Capabilities & Architecture

1. **Isolated `1920x1080` Xvfb + Headed GPU Chrome + `60 FPS` `x11grab`**:
   - Never use Playwright's headless `RecordVideo` (which produces choppy variable-rate `~4-12 FPS` WebM captures without an OS cursor).
   - `cmd/build-tutorials` launches an isolated `Xvfb` display (`1920x1080x24`, `-nolisten tcp`), starts real headed Chrome in `--kiosk` mode with GPU rasterization (`--ozone-platform=x11 --enable-gpu-rasterization --ignore-gpu-blocklist --mute-audio`), calibrates any X11 client-area offset automatically via a `mousemove` probe, and records constant `60 FPS` video via `ffmpeg -f x11grab -framerate 60 -draw_mouse 1`.
   - Suppresses Node `DEP0169` (`url.parse()`) warnings from `playwright-go`'s bundled driver via `NODE_OPTIONS=--no-deprecation`.

2. **120 Hz Minimum-Jerk OS Cursor (`libXtst`)**:
   - Embedded Python `libX11` + `libXtst` helper drives the real X11 `DMZ-White` cursor along curved `10u^3 - 15u^4 + 6u^5` minimum-jerk trajectories at `120 Hz` (`780ms–1250ms` default human pace, customizable per action via `glideMs`).
   - `glideAndClickOS` tracks `curX, curY`: if `preHoverFirstActionTarget` already glided onto the target during `"after_narration"` speech (`dist < 4 px`), the click fires within `60ms` of speech completion instead of adding an extra `300ms` hover delay.

3. **Clean Startup Seeding & 8-Pilot Club Directory (`seedServerViaPage`)**:
   - Connects simulated USB Hub `H1` + timers `T1`, `T2`, `T3`, starts `/v1/sim`, **stops and deletes all pre-seeded demo Practice and Race sessions** (`POST /v1/practice/sessions/{sessionId}:stop` + `DELETE` + fallback stop if auto-recreated, plus `DELETE /v1/race/sessions/{raceId}`), trims the global pilot directory to slots `1..8`, configures a 1-gate `Start / Finish` course on `T1` (`timerId: 2`), and logs `clean seed verified: map[activePractice: practices:0 raceArmed:false races:0]`.
   - Preloads the in-browser `Piper` neural announcer voice (`piper:en_US-lessac-medium`) before frame 0 so the first heat countdown speaks immediately with zero cold-start model download delay.

4. **3D-Medallion Opening Title Card & Automatic YouTube Thumbnail**:
   - Mounts `#slaprf-video-title-card` over the fully booted `/#/races` screen using `assets/youtube/title-card-backdrop.png`, exports a clean `1920x1080` PNG thumbnail (`_tutorials/<thumbnailFile>`), narrates `introNarration`, and smoothly crossfades (`720ms` opacity transition) into the live workspace.
   - Pass `-skip-title-card` (optionally paired with `-include-docs` when recording `/docs/...` pages) to record direct app-audio UI clips starting immediately at frame 0 without narrator TTS or a title card.

5. **Dual-Track Audio Capture, Turn-Taking & Ducking**:
   - **Narrator Voice (`edge-tts`)**: Each `introNarration` and `beats[].narration` is synthesized to `48 kHz` stereo WAV and silence-trimmed (`-46 dB`) so sample `0` is exact speech onset.
   - **In-App Race Announcer (`WebAudio` Init Hook)**: `webAudioCaptureInitJS` tees SlapRF's WebAudio master graph into both a `48 kHz` PCM recorder (`window.__stopSlaprfAudioCapture`) and a real-time `AnalyserNode` (`window.__isSlaprfAudioQuiet(quietForMs)` above `-80 dBFS` `keepAwake`).
   - **Genuine `5s` Countdown (`"In less than 5"`)**: `startHeat` and `startHeatUntilFinished` preserve `countdownSec: 5` and switch `/v1/sim` to `1.0x` real-time speed during countdown so *"Pilots, arm your quads"*, *"In less than 5"*, and the `0.95s` start horn play uncut before accelerating laps to `simSpeedMultiplier` (`8x`).
   - **Automatic Volume Ducking (`buildDuckingVolumeExpr`)**: During final `ffmpeg` muxing, in-app audio smoothly ducks (`80ms` attack, `240ms` release) to `0.16` (`-16 dB`) whenever a narrator clip is active and restores to `0.96` in the foreground whenever the narrator is silent.
   - **Zero-Drift Wall-Clock Sync**: Frame-0 wall time is anchored from `qSentWall - rawDurMs` to eliminate `ffmpeg` `x11grab` startup skew, and H.264 encoding uses `gradfun=strength=1.35:radius=16,noise=c0s=1:allf=t` + `-crf 17 -x264-params aq-mode=3:aq-strength=1.2:deblock=-1,-1` for band-free dark gradients.

---

## 2. `BeatSpec` & `ActionSpec` Schema

```json
{
  "stageDirection": "Pre-hover 'Continue with Visual Nodes' while narrator speaks, then click after narration ends.",
  "narration": "And click Continue with Visual Nodes.",
  "actionTiming": "after_narration",
  "holdMs": 450,
  "actions": [
    {
      "type": "click",
      "selector": "button[data-setup-view-confirm]",
      "atMs": 0,
      "glideMs": 850,
      "pauseBeforeMs": 80,
      "pauseAfterMs": 420
    }
  ]
}
```

### Beat Fields
- `stageDirection` (`string`, **required by convention**): Human-readable visual/audio stage direction logged during synthesis/execution.
- `narration` (`string`): Spoken sentence for this cue (may be `""` for silent action-only beats).
- `actionTiming` (`"" | "with_narration" | "after_narration"`):
  - Default (`""` / `"with_narration"`): Voice onset and cursor glide start simultaneously at `t = 0`. Supports per-action `"atMs"` offsets from beat start.
  - `"after_narration"`: Pre-hovers `actions[0]` while the narrator speaks, waits `speechDur + 180ms`, executes `actions[]` with announcer audio at full `0.96` foreground level, and waits for any non-running announcer phrase (`waitUntilAnnouncerQuiet`) before the next beat.
- `speedrunMultiplier` (`float64`, optional, e.g. `5`): Records `actions[]` normally with a subtle `Fast-Forward` pill, then post-edits that raw video slice at `speedrunMultiplier`x speed (clamped so it never ends before `narration` finishes), silences app audio during the fast-forward, plays normal-speed `narration` over it, and remaps all subsequent narrator/step timestamps seamlessly.
- `holdMs` (`int`, default `900`): Breathing pause after both speech and actions complete.

### Top-Level `VideoSpec` Pre-Setup, Seed & UI Scale Fields
- `simSeed` (`int64`, default `42`): Deterministic simulator PRNG seed passed to `PATCH /v1/sim` so every heat produces reproducible lap times and winners.
- `uiScale` (`float64`, default `1.4`): Chrome `--force-device-scale-factor` on the `1920x1080` Xvfb display (`1.4` = crisp `1371x771` desktop layout with 2-point X11 HiDPI mouse calibration and `1 / devicePixelRatio` full-bleed `1920x1080` Title Card).
- `preSetup` (`object`, optional): Executed before Title Card mount, WebAudio capture, and `x11grab` frame 0:
  - `apiCalls[]`: `{ "method": "POST", "path": "/v1/...", "body": {...}, "saveAs": "varName" }` (supports `{{varName.nested.field}}` interpolation in subsequent `path`, `body`, `localStorage`, `startHash`, and `actions`).
  - `localStorage` / `localStorageRemove` / `sessionStorage` / `sessionStorageRemove`: Storage state applied before reload.
  - `startHash`: Target route (e.g. `"#/races"`, `"#/network"`, `"#/practice"`) loaded and settled before frame 0.
  - `actions[]`: Silent UI `ActionSpec` steps (e.g. `startHeatUntilFinished`) completed before recording starts.
- `radioOverlay` (`object`, optional): Mounts the interactive photo-realistic RadioMaster TX16S PiP overlay (`#slaprf-tx16s-pip-root`, `hideHud: true` during recordings) over the live SlapRF workspace before Title Card mount (stripped from public catalogs):
  - `script`: Unified Lua entrypoint `"SlapRF.lua"` in `tools/edgetx/`.
  - `uid`: 12-hex ExpressLRS 6-byte UID sent in `X-SlapRF-UID` (defaults to `"44F381E29B0D"`).
  - `label`: Docked badge label (for example `"TX16S · Race Pilot"`).
  - `modelName`: EdgeTX Model Home screen title when `bootToHome: true` (for example `"5IN RACER"`).
  - `corner`: `"bottom-right"` (default), `"bottom-left"`, or `"top-right"`.
  - `initialState`: `"docked"` (default corner PiP), `"expanded"` (center hero stage), or `"hidden"`.
  - `bootToHome`: Start on the EdgeTX Model Home screen (`true`, recommended) so the video shows pressing `SYS` -> `TOOLS` -> `SlapRF Link`.
  - `speakLapCallouts`: **Set `true` whenever demonstrating spoken EdgeTX radio lap-time callouts (`playNumber` / `playFile`)**; without `"speakLapCallouts": true`, `vm.ts` suppresses `/__edgetx_sim/tts.wav` WebAudio synthesis for `playNumber`!
  - `linkOffline` / `authRequired` / `ch5Armed`: Start offline on the `Connect to Wi-Fi (1/3)` step (`true`), require HTTP Basic Auth (`true`), or start armed (`true`). Note: `locators` prefixed with `linkSim:` resolve inside `#slaprf-link-sim-frame` when interacting with the embedded `/link/` browser simulator.

### Action Types (`actions[].type`)
| `type` | Key Fields | Behavior |
| :--- | :--- | :--- |
| `fill` | `selector`, `value`, `typeDelayMs` (`56`), `pauseAfterMs` | Glides to input, clicks, clears, and types character-by-character. |
| `click` | `selector`, `glideMs`, `pauseBeforeMs`, `pauseAfterMs`, `atMs` | Waits for visible selector, scrolls into view if needed, glides, hovers, and clicks. |
| `clickIfVisible` | `selector`, `pauseBeforeMs`, `pauseAfterMs` | Clicks if visible within `1600ms`; no-ops cleanly otherwise. |
| `hover` | `selector`, `optionId` (`"lcd:<x>,<y>"`), `dx`, `dy`, `glideMs`, `pauseAfterMs`, `atMs` | Glides onto element center (or exact `480x272` LCD coordinate `(x,y)` when `selector` is `[data-testid="etx-A-canvas"]` and `optionId` is `"lcd:x,y"`) without clicking. |
| `apiCall` | `method`, `path`, `body`, `atMs`, `pauseAfterMs` | Executes an in-page `fetch(path, {method, body})` mid-video (e.g. `PATCH /v1/sim {"speedMultiplier": 1}` before live RSSI view, or `POST /v1/sim/pilots/<slot>:action`). |
| `openTemplates` | *(none)* | Opens the Race Setup Format Picker modal (`[data-dte-open-templates]` or `[data-rc-ui="open-templates"]`). |
| `wireDrop` | `fromSelector`, `optionId`, `dx` (`180`), `dy` (`-165`) | Presses mouse down on output port, drags wire onto canvas, releases, and clicks `[data-wire-drop-opt="<optionId>"]`. |
| `startHeat` | `minElapsedMs` (`3000`), `optionId` (`"expand_radio_live"`) | Runs `5s` countdown + start horn at `1x` real-time speed, then switches to `simSpeedMultiplier` for `minElapsedMs`. When `optionId` is `"expand_radio_live"`, immediately parks cursor, arms quad, and expands the pilot's radio right after clicking `Start Heat` so viewers watch the pre-horn countdown flip to `GO!` on the horn and end in `IN REVIEW`. |
| `startHeatUntilFinished` | *(none)* | Runs `5s` countdown + start horn at `1x`, accelerates head-to-head heat (`<= 5x`) until `Confirm Heat` is enabled, and waits for *"Race complete, land safely"* to finish. |
| `waitHeatFinished` | *(none)* | Waits until `button[data-ctrl="confirm"]:not([disabled])` is visible. |
| `stopHeat` | *(none)* | Clicks `Finish Heat` (`button[data-ctrl="stop"]`) and waits for *"Race complete, land safely"* to finish. |
| `confirmHeat` | `pauseAfterMs` | Captures `targetHeatID`, clicks `Confirm Heat`, verifies `targetHeatID` reached `"confirmed"`, and waits for any champion/stage callout to finish. |
| `panCanvas` | `dx`, `dy`, `selector`, `glideMs` | Smoothly middle-mouse pans `[data-rc-viewport]` by `(dx, dy)` CSS px or centers `selector` inside `[data-rc-viewport]`. |
| `scrollContainer` | `selector`, `glideMs` (`2200`), `pauseBeforeMs`, `pauseAfterMs` | Glides cursor inside a scrollable container and animates `scrollTop` smoothly to the bottom at 60 FPS (`10u^3 - 15u^4 + 6u^5`). |
| `expandRadio` | `optionId` (`"park_cursor"`), `pauseBeforeMs`, `pauseAfterMs`, `atMs` | Programmatically expands the TX16S PiP (`window.__slaprfRadioOverlay.expand()`) at 60 FPS GPU transform without breaking the fourth wall or moving the cursor early (unless `optionId: "park_cursor"`). |
| `dockRadio` | `pauseBeforeMs`, `pauseAfterMs`, `atMs` | Programmatically docks the TX16S PiP (`window.__slaprfRadioOverlay.dock()`) back into its configured corner without breaking the fourth wall. |
| `setRadioArmed` | `value` (`"true"` / `"false"`), `atMs`, `pauseAfterMs` | Arms or disarms the simulated EdgeTX radio (parking the cursor off-bezel when arming so live HUD stats stay unobstructed, and sending CRSF `0x4C` `PILOT_ARM_STATE`). Always use this instead of clicking `[data-testid="etx-A-arm"]`. |
| `waitRadioLaps` | `optionId` (pilot `slotIndex`, e.g. `"7"`), `ms` (target lap count, e.g. `3`), `pauseAfterMs` | Waits until the active practice session records `ms` valid laps for `optionId`, immediately restores `/v1/sim` to `1x` so no extra lap fires, and awaits `window.__slaprfRadioAudioChain` (`__slaprfSpokenLapCount >= ms`) so all spoken radio lap callouts finish cleanly. |
| `showLinkCallout` | `url`, `value` (subtitle), `atMs`, `pauseAfterMs` | Fades to `#05070c` black with the `https://slaprf.link` callout large and centered (`scale(1.62)`) while pre-warming `/link/` onto Color TX16S `Resuming Session` underneath. |
| `revealLinkSimulator` | `atMs`, `pauseAfterMs` | Fades the pre-warmed `/link/` iframe in underneath while gliding the `https://slaprf.link` callout badge smoothly to the bottom-right corner. |
| `radioType` | `value`, `confirm`, `typeDelayMs` (`210`), `optionId` (`"clear"`) | Taps each character on the EdgeTX Lua on-screen keyboard (`KEY_<ch>` / `KB_SPACE`), auto-cycling `KB_CAPS` (`abc` / `ABC` / `#+=`) when needed, and taps `KB_SUBMIT` when `confirm: true`. |
| `setRadioCorner` | `value` (`"bottom-right"`, `"bottom-left"`, `"top-right"`) | Slides the docked TX16S PiP to a different screen corner. |
| `switchRadio` | `value` (script), `optionId` (UID), `selector` (label) | Reconfigures the mounted TX16S PiP overlay mid-video to a different `.lua` script or pilot UID. |
| `waitVisible` | `selector`, `ms` (`45000`), `pauseAfterMs` | Waits until `selector` is visible (up to `ms` timeout) before continuing. |
| `goto` / `wait` | `url` / `ms` | Navigates to URL or sleeps `ms` milliseconds. |

---

## 3. High-Value SlapRF UI Selectors for Tutorials

- **Race Directory (`/races`)**:
  - Name/search input: `[data-race-dir-search]`
  - Inline `+ Add` button: `button[data-race-act="create-race-inline"]`
  - Row `Setup` button: `button[data-race-act="open-race-format"]`
- **Workspace Navigation Bar (Chronological Order)**:
  - `Setup`: `.rc-topleft-seg [data-race-tab="edit"]`
  - `Track`: `.rc-topleft-seg [data-race-tab="track"]`
  - `Pilots`: `.rc-topleft-seg [data-race-tab="pilots"]`
  - `Queue` (Open Qualifier): `.rc-topleft-seg button[data-mobile-ctrl-nav="queue"]`
  - `Run`: `.rc-topleft-seg button[data-mobile-ctrl-nav="live"]`
  - `Schedule`: `.rc-topleft-seg button[data-mobile-ctrl-nav="schedule"]`
  - `Standings`: `.rc-topleft-seg button[data-mobile-ctrl-nav="standings"]`
  - `Review`: `.rc-topleft-seg [data-race-tab="review"]`
  - Live heat jump banner: `[data-ws-live-jump="race"]`
- **Setup Modals, Switcher & Graph**:
  - Format template option: `.slaprf-modal-backdrop button[data-modal-pick-tpl="<tpl_id>"]` (`open_qualifier`, `qual_chase_the_ace`, `qual_double_elim`, `single_elimination`, `double_elimination`)
  - Format modal `Continue`: `.slaprf-modal-backdrop button[data-tpl-confirm]`
  - Layout wizard cards: `button[data-pick-setup-view="graph"]` (`Visual Nodes`), `button[data-pick-setup-view="table"]` (`Table Format`), confirm `button[data-setup-view-confirm]`
  - One-time switcher bubble dismiss: `button[data-setup-intro-act="dismiss"]`
  - Top-right `Graph` / `Table` toggle: `button[data-setup-view="graph"]`, `button[data-setup-view="table"]`
  - Canvas `Fit View`: `button[data-rc-ui="fit-view"]`
  - Round output wire port: `[data-round-node]:not(.is-pilots-node) button.bkt-port.is-out[data-round-out]`
- **Track & Pilots**:
  - `Single Timer` / `Multiple Timers`: `button[data-track-mode="single"]`, `button[data-track-mode="multi"]`
  - Active Start/Finish checkered flag: `button.gate-node-start-btn.is-active`
  - Per-pilot left check-in switch: `button[data-pilots-checkin-toggle="<slotIndex>"]`
  - Attendance pills (`AWY`, `DQ`, `DNC`): `button[data-att-status="away"][data-slot-index="<slot>"]`, `"dq"`, `"dnc"`
- **Open Qualifier Queue & Race Control (`Run`)**:
  - Queue single pilot / Queue all: `button[data-oq-act="enqueue"][data-pilot-slot="<slot>"]`, `button[data-oq-act="enqueue_all"]`
  - Queue filter pills: `button[data-oq-queue-filter="all"]`, `"queued"`, `"flying"`, `"away"`
  - Complete Open Qualifier: `button[data-oq-act="complete_qualifier"]:not([disabled])` + `.slaprf-modal-backdrop button[data-modal-confirm]`
  - Lap-time callouts megaphone toggle: `button[data-toggle-race-lap-callouts]`
