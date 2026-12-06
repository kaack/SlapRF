# SlapRF GateCam Verification Bundles (`benchmarks/`)

Place field-recorded `gatecam-verification.zip` bundles exported from the **SlapRF GateCam** Android app (`GET /v1/gatecam/export.zip`) in this directory to publish them on `/docs/hardware/timing-accuracy/`.

## Publishing a Field Session

1. Record gate passes with **SlapRF GateCam** (`120 FPS`) paired to a live SlapRF timing session.
2. Tap **ZIP** in GateCam to export `gatecam-verification.zip` (containing `gatecam-report.json`, `gatecam-passes.csv`, `passes/*.jpg`, and `SHA256SUMS`).
3. Copy the archive into `benchmarks/` with a descriptive name:
   ```bash
   cp ~/Downloads/gatecam-verification.zip benchmarks/2026-12-field-120fps.zip
   ```
4. *(Optional)* Add a custom tab label in `benchmarks/manifest.json`:
   ```json
   {
     "2026-12-field-120fps.zip": "Field Session · 120 FPS (XIAO C5)"
   }
   ```
5. Run `go run ./cmd/build-docs -web ./web -docs ./docs-site -out ./_site/docs -base-url /docs/ -skip-firmware` to verify locally, then commit and push. Field bundles appear automatically ahead of the simulated walkthrough tab.
