# SlapRF GateCam Verification Bundles (`benchmarks/`)

Place field-recorded `gatecam-verification.zip` bundles exported from the **SlapRF GateCam** Android app (`GET /v1/gatecam/export.zip`) in this directory to publish their summary metrics on `/docs/hardware/timing-accuracy/` and stage them in **GateCam Inspector** (`/docs/reference/gatecam-inspector/`).

## Publishing a Solo Field Verification Run

1. Fly a single-pilot multi-lap session with **SlapRF GateCam** (`120 FPS`) paired to SlapRF.
2. Tap **ZIP** in GateCam to export `gatecam-verification.zip` (containing `gatecam-report.json`, `gatecam-passes.csv`, `passes/*.jpg`, and `SHA256SUMS`).
3. Copy the archive into `benchmarks/` with a descriptive name:
   ```bash
   cp ~/Downloads/gatecam-verification.zip benchmarks/2026-12-xiao-c5-120fps.zip
   ```
4. *(Optional)* Add a custom run label in `benchmarks/manifest.json`:
   ```json
   {
     "2026-12-xiao-c5-120fps.zip": "XIAO ESP32-C5 · 120 FPS Solo Pack"
   }
   ```
5. Run `go run ./cmd/build-docs -web ./web -docs ./docs-site -out ./_site/docs -base-url /docs/ -skip-firmware` to verify locally, then commit and push. `cmd/build-docs` extracts the summary statistics into `/docs/hardware/timing-accuracy/` and stages the full `.zip` in **GateCam Inspector** ahead of the simulated demo pack.
