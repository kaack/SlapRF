# SlapRF Agent Engineering Guide

Technical architecture, build entrypoints, and repository guardrails for AI coding agents working on SlapRF.

## Architecture Map

SlapRF shares a single Go timing engine and TypeScript web UI across desktop, mobile, browser-only demo, and ESP32-C5 hardware targets:

- `internal/`: Core Go packages (`domain`, `dsp`, `tracker`, `race`, `ingest`, `firmware`, `serialport`, `slaprf` + `slaprf/{usb,bluetooth}`, `laprf` + `laprf/usb`, `rotorhazard` + `rotorhazard/usb`, `multigp`, `api`, `applog`, `storage`, `portable`, `devbundle`).
- `web/`: Zero-framework TypeScript SPA (`web/src/`), styles (`web/styles/`), firmware asset staging (`web/firmware/`), and Chromium unit tests (`web/src/__tests__/`). Bundled directly by Go via `github.com/evanw/esbuild` (no `npm install` or `node_modules` required for web builds).
- `docs-site/`: Hugo Extended (`0.170.1`, Hextra) documentation site served under `/docs/`, including an embedded WebSerial flasher (`cmd/build-docs`).
- `cmd/devserver/`: Local development server (`127.0.0.1:8090`) that compiles TypeScript and WASM on the fly with `Cache-Control: no-store`.
- `cmd/slaprf/`: Single-file cross-platform native Go server ("SlapRF Portable") embedding the compiled web UI (`cmd/slaprf/site/`).
- `cmd/slaprf-wasm/`: Standalone browser demo engine compiled to `GOOS=js GOARCH=wasm` (`slaprf.wasm`) for `https://slaprf.app`.
- `cmd/slaprf-android/` & `android/`: Native Android host (`libslaprf.so` + Java USB/BLE/WebView shims) packaged into a signed APK without Gradle by `cmd/build-android`.
- `cmd/slaprf-ios/` & `ios/`: Native iOS/iPadOS host (`libslaprf.a` + Swift `WKWebView` / `CoreBluetooth` / `AVAudioEngine` shims, `DisableUSB: true`) packaged into a sideloadable `.ipa` (or Simulator/Device `.app`) by `cmd/build-ios`.
- `firmware/`: Isolated ESP-IDF `v5.5.1` C projects (`_usb`, `_ble`, and `_wifi`) for Seeed Studio XIAO ESP32-C5 (`firmware/slaprf_xiao_c5_{usb,ble,wifi}`), Waveshare ESP32-C5-Zero (`firmware/slaprf_waveshare_c5_zero_{usb,ble,wifi}`), Waveshare ESP32-C5-MINI-KIT (`firmware/slaprf_waveshare_c5_mini_kit_{usb,ble,wifi}`), Waveshare ESP32-C5-Pico (`firmware/slaprf_waveshare_c5_pico_{usb,ble,wifi}`), Waveshare ESP32-C5-WIFI6-KIT (`firmware/slaprf_waveshare_c5_wifi6_kit_{usb,ble,wifi}`), and Waveshare ESP32-P4-NANO-WIFI6-DB (`firmware/slaprf_waveshare_p4_nano_wifi6_db_{usb,ble,wifi,p4_host,p4_prov}`), ESP-IDF `v5.5.6` `ESP32-P4` / `ESP32-S3` PoE Bridges (`firmware/slaprf_p4_poe_bridge`, `firmware/slaprf_s3_poe_bridge`), and bench utilities in `firmware/tools/`.
- `cases/`: Parametric OpenSCAD 3D-printed enclosures per supported board (`cases/<board_id>/case.scad` + `variants.tsv`), with committed Bambu Studio `.3mf` files and preview images rebuilt by `cases/build.sh`.
- `e2e/`: Playwright-Go end-to-end verification suite (`-tags=e2e`) covering REST/WASM API parity, UI components, and full race workflows.

## Repository Guardrails

1. **Protected Tracked Assets**:
   - `web/firmware/slaprf-xiao-c5.bin` is force-tracked in git even though `web/firmware/*.bin` is in `.gitignore`. Never delete it or overwrite it with a synthetic placeholder image.
   - `cmd/slaprf/site/.keep`, `cmd/slaprf-android/site/.keep`, and `cmd/slaprf-ios/site/.keep` are required so `//go:embed all:site` compiles on a clean checkout. Always preserve them.
2. **Generated Version Stamp**:
   - Running `cmd/build-web` updates the build timestamp in `internal/api/generated/version.json`. Before committing source changes, revert timestamp-only diffs with `git checkout -- internal/api/generated/version.json`.
3. **Windows Directory Locks on `_site`**:
   - `cmd/build-web` runs `os.RemoveAll("./_site")`. Never start a static file server with `./_site` as its current working directory on Windows; serve from the repo root (for example `python -m http.server 8099 --bind 127.0.0.1 -d ./_site`).
4. **Evidence-First Debugging, Log Corroboration & Live Instrumentation**:
   - Corroborate every bug report against actual diagnostic logs (`slaprf.log`, `GET /v1/logs?format=text`, `adb logcat -s SlapRFGo` on Android) and live runtime state (`/v1/*` + WS snapshots, or Chrome DevTools Protocol via `live-chrome-cdp` for browser UI/canvas/WASM) before guessing from static code.
   - Escalate runtime log severity (`PUT /v1/logs/config` with `{"level":"debug"}` or `"trace"`, `-log-level debug`, or `SLAPRF_LOG_LEVEL=debug`) whenever deeper request, state, or wire-frame traces are needed.
   - When existing logs do not isolate a live issue, instrument the suspect code path with targeted diagnostic logs (`internal/applog`), redeploy (`cmd/devserver`, `cmd/build-portable -skip-web`, or `cmd/build-android -skip-web`), corroborate the root cause and fix against live logs, and either keep high-value diagnostics gated at `DEBUG`/`TRACE` or remove temporary probes before committing.
5. **Git Checkpointing, Conventional Commits, Local Verification & Rebase Hygiene**:
   - Always compile and verify Go, web, and ESP-IDF firmware (`~/esp/esp-idf`, targets `esp32c5,esp32p4`) **locally** before pushing to GitHub.
   - Commit locally early and often at logical, tested milestones using **Conventional Commits** (`feat(scope): ...`, `fix(scope): ...`, `docs: ...`, `ci: ...`, `test: ...`, `chore: ...`) so work-in-progress is never lost, even when holding `git push` for user preview.
   - Stage explicit file paths (never blind `git add -A`), and rebase/autosquash noisy unpushed fixup commits onto `origin/main` before pushing (`git-and-github-hygiene` skill).

## On-Demand AI SDLC Skills (`.agents/skills/`)

Activate the relevant skill below whenever a task involves environment setup, building/testing, API/protocol changes, UI performance, browser debugging, documentation/STE writing, screenshots, Android deployment, firmware, hardware bench debugging, Git hygiene, or CI/releases:

- `dev-setup` (`.agents/skills/dev-setup/SKILL.md`): Install and verify Go, Hugo Extended, Playwright Chromium, `gh`, Python `pyserial`/`esptool`, Android SDK/NDK/JDK 17, and ESP-IDF `v5.5.1`.
- `build-and-test` (`.agents/skills/build-and-test/SKILL.md`): Run `devserver`, build web/docs/portable/Android targets, inspect/escalate `slaprf.log` & live instrumentation, and execute Go, frontend, and Playwright E2E test suites.
- `api-and-specs-sync` (`.agents/skills/api-and-specs-sync/SKILL.md`): Keep `/v1` Go REST/WS handlers, WASM bridge, IndexedDB persistence, TypeScript models, and OpenAPI 3.1 / AsyncAPI 3.0 specs in lockstep.
- `wire-protocols-and-sim-parity` (`.agents/skills/wire-protocols-and-sim-parity/SKILL.md`): Maintain byte-level parity across ESP32-C5 `0xC5` / `SLAPRF02` C structs, Go decoders, Android USB/BLE shims, RotorHazard/LapRF links, and simulators.
- `realtime-ui-and-mobile-perf` (`.agents/skills/realtime-ui-and-mobile-perf/SKILL.md`): 60 FPS canvas telemetry rules, cached view `onActivate`/`onDeactivate` lifecycle, gesture-safe audio/TTS unlock, and mobile touch UX.
- `live-chrome-cdp` (`.agents/skills/live-chrome-cdp/SKILL.md`): Attach to the user's visible Chrome session over CDP to inspect DOM, canvas, store, and WASM state in real time.
- `technical-writing-ste` (`.agents/skills/technical-writing-ste/SKILL.md`): ASD-STE100 Simplified Technical English rules and anti-AI-slop guardrails for `README.md`, `docs-site/`, API specs, and UI copy.
- `docs-site-authoring` (`.agents/skills/docs-site-authoring/SKILL.md`): Hugo + Hextra shortcodes (`themed-image`, `board-selector`, `board-only`, `led-pattern`, `web-flasher`, `api-spec-viewer`), 3-way `Light`/`Auto`/`Dark` theme switcher, dark-slate diagrams, and `cmd/build-docs`.
- `setup-diagrams` (`.agents/skills/setup-diagrams/SKILL.md`): Render matched Light and Dark `1800x1344` Retina isometric setup mode diagrams (`slaprf-setup-*.jpg`) from clean unannotated `.webp` base scenes + `4x` supersampled programmatic HTML/CSS + SVG callouts and curved ribbon arrows (`render_setup_diagrams.py`).
- `doc-screenshots` (`.agents/skills/doc-screenshots/SKILL.md`): Generate crisp `2x` Retina matched Dark and Light screenshots for `README.md` and `docs-site/` via `capture_retina.go`.
- `tutorial-videos` (`.agents/skills/tutorial-videos/SKILL.md`): Author, edit, verify, and publish 1080p 60 FPS narrated MP4 tutorial walkthroughs (`cmd/build-tutorials`) from per-video directories under `tutorials/<id>/video.json` (`stageDirection` + `narration` beats, `after_narration` click/announcer turn-taking, `atMs` cursor choreography, WebAudio ducking, and one-at-a-time review before YouTube upload).
- `youtube-publish` (`.agents/skills/youtube-publish/SKILL.md`): Authenticate with the YouTube Data API v3 over OAuth 2.0 PKCE (`cmd/publish-youtube`), upload tutorial MP4s and custom Retina thumbnails directly from the CLI without browser automation, manage the ordered `SlapRF Tutorials` playlist, and replace updated videos (`-replace <id>`: upload new version, swap playlist position, unlist old video, and sync catalogs).
- `android-wifi-deploy` (`.agents/skills/android-wifi-deploy/SKILL.md`): Build the signed Android APK, pair/connect wireless `adb` over Wi-Fi (`adb mdns services`), install/launch `app.slaprf`, triage live Hub/Spoke `/v1` + WS streams over `:18090`, stream `logcat`, and attach CDP to the Android WebView.
- `ios-device-deploy` (`.agents/skills/ios-device-deploy/SKILL.md`): Build `slaprf-ios-arm64.ipa` or Simulator/Device `.app` (`cmd/build-ios` locally or over `ssh mac-lan`), onboard/sign via free Apple ID Personal Team (`xcrun devicectl`), capture physical Retina screenshots & lock state, and drive `/v1` + CoreBluetooth/PoE links remotely over Wi-Fi Pocket LAN (`:8090`).
- `board-onboarding` (`.agents/skills/board-onboarding/SKILL.md`): End-to-end recipe and reusable scripts (`board_cutout.py`, `render_board_diagrams.py`, `specs/*.json`, `probe_c5_ram.py`) for onboarding a new ESP32-C5 board variant across firmware, USB auto-detect, CI, diagrams, and Hugo docs.
- `esp32c5-firmware-build` (`.agents/skills/esp32c5-firmware-build/SKILL.md`): Compile XIAO (`slaprf-xiao-c5*.bin`), Waveshare C5-Zero (`slaprf-waveshare-c5-zero-*.bin`), Waveshare C5-MINI-KIT (`slaprf-waveshare-c5-mini-kit-*.bin`), Waveshare C5-Pico (`slaprf-waveshare-c5-pico-*.bin`), Waveshare C5-WIFI6-KIT (`slaprf-waveshare-c5-wifi6-kit-*.bin`), and ESP32-P4 PoE Bridge (`slaprf-p4-poe-bridge.bin`) firmware locally (`~/esp/esp-idf-v5.5.1` for `esp32c5`, `~/esp/esp-idf` for `esp32p4`).
- `usb-timer-debug-and-flash` (`.agents/skills/usb-timer-debug-and-flash/SKILL.md`): Discover XIAO ESP32-C5 USB ports, avoid port locks and `usbser.sys` boot-latch pitfalls, flash/patch `SLAPRF02` images, and run live USB console/RF diagnostics.
- `git-and-github-hygiene` (`.agents/skills/git-and-github-hygiene/SKILL.md`): Conventional Commits conventions, frequent local checkpoint commits, staging discipline, and rebasing/autosquashing before pushing.
- `ci-and-release` (`.agents/skills/ci-and-release/SKILL.md`): Trigger and monitor GitHub Actions workflows (`verify`, `docs`, `pages`, `firmware`, `release`), author `docs/releases/vX.Y.Z.md` release notes, and publish `vX.Y.Z` releases.
- `discord-admin` (`.agents/skills/discord-admin/SKILL.md`): Administer the official SlapRF Discord server (`1573225738059124837`) via `SlapBot` (`1573393823617515624`, token in `~/.config/slaprf/discord.env`): list/create/update channels & categories and post/pin announcements.
- `discord-developer-agent` (`.agents/skills/discord-developer-agent/SKILL.md`): Human-in-the-loop Discord inbox and reply workflow for the dedicated SlapRF Developer Agent bot account (token in `~/.config/slaprf/discord-dev-agent.env`): scan mentions/replies for review and post user-approved quote-replies with attachments.
- `announcer-voice-distill` (`.agents/skills/announcer-voice-distill/SKILL.md`): Distill consented studio reference voices into `< 85 ms` offline Piper VITS `medium` `.onnx` models (`22,050 Hz`), stage private `#/voice-demo` consent previews, and publish to Hugging Face Hub.
- `device-case-design` (`.agents/skills/device-case-design/SKILL.md`): Design slim 3D-printable OpenSCAD cases for boards/devices: orthographic vendor drawings -> mm (`photo_to_mm.py`), caliper height checklist, drop-in PCB cradle, drop-and-slide snap lid, print-in-place button levers, LED windows, flush USB-C opening, antenna bay, `check_case.sh` interference checks, and `cases/build.sh` / `export_case.sh` multi-object 3MF for Bambu Studio, stored under `cases/<board_id>/`.
- `makerworld-publish` (`.agents/skills/makerworld-publish/SKILL.md`): Validate and upload/update/publish SlapRF 3D-printed case models (`.3mf`, `.scad`, renders, real print photos, and STE-validated rich HTML descriptions) on MakerWorld (`@oneeyefpv`) over Chrome DevTools Protocol (`cmd/publish-makerworld -launch-chrome` / `127.0.0.1:9224`).
