# Contributing to SlapRF

Thank you for contributing to SlapRF. Follow the licensing, code, testing, and pull request requirements below so maintainers can review and merge your changes cleanly.

---

## 1. License Acceptance and Contributor License Agreement (Required)

SlapRF is maintained by **OneEyeFPV** and dual-licensed under:

- **GNU General Public License, version 3** ([`LICENSE-GPL`](LICENSE-GPL))
- **Fair Source License, version 0.9 (or later)** ([`LICENSE-FAIR-SOURCE`](LICENSE-FAIR-SOURCE))

See [`LICENSE`](LICENSE) for the dual-license notice.

### Mandatory CLA Before Merge

Every contributor must accept the **[SlapRF Contributor License Agreement (`CLA.md`)](CLA.md)** before any Pull Request can be merged:

1. Submitting a Contribution confirms that you accept SlapRF's dual-licensing model (`GPL-3.0` and `Fair Source License v0.9+`), grant OneEyeFPV the rights needed to distribute and sublicense your Contribution under both repository licenses and commercial licenses, and agree not to contest or dispute the repository's licenses.
2. Every commit in your Pull Request must use a Git author email address that is verified on your GitHub account so the automated CLA check can verify commit authorship.
3. When you open your first Pull Request, the **SlapRF CLA** GitHub Action posts instructions on the PR and holds the `CLA / Contributor License Agreement` status check until every commit author signs.
4. To sign, post a comment on your Pull Request with this exact line:

```text
I have read the SlapRF Contributor License Agreement (CLA.md) and I hereby sign and accept the CLA.
```

Once your GitHub account has signed `CLA.md`, future Pull Requests from the same GitHub account verify automatically.

### Third-Party Dependencies and Copyleft Rules

Because SlapRF is distributed under **both** `GPL-3.0` and `Fair Source License v0.9+`, every file in this repository must remain compatible with both licenses:

| Source Type | Policy |
| :--- | :--- |
| **Your original code** | Allowed once you sign [`CLA.md`](CLA.md). |
| **Permissive third-party libraries** (`MIT`, `BSD`, `Apache-2.0`, `ISC`) | Discuss in an Issue first; list the exact package and license in your PR description. |
| **Copyleft-only third-party code** (`GPL-only`, `LGPL`, `AGPL`, `MPL`) | **Do not include** without prior written approval from OneEyeFPV. |

---

## 2. How to Contribute

| Contribution Type | Before Opening a Pull Request |
| :--- | :--- |
| **Bug fix** | Open or reference a GitHub Issue with reproduction steps and relevant diagnostic logs (`slaprf.log` or `GET /v1/logs?format=text`). |
| **Small UI, docs, or test fix** | Submit a focused Pull Request directly. |
| **New feature, protocol change, or UI redesign** | Open an Issue or discuss in [Discord](https://discord.gg/zNrV3auRss) first so we align on design before you write code. |
| **Hardware or ESP32-C5 / ESP32-P4 firmware change** | Test on physical hardware when possible and document bench results (`STATUS?`, `SLAPRF?`, packet rates) in the PR. |

---

## 3. Development Setup and Local Verification

SlapRF uses a single Go 1.25+ toolchain (`github.com/evanw/esbuild` bundles TypeScript directly without `npm` or `node_modules`). See **[`docs/DEVELOPER.md`](docs/DEVELOPER.md)** and **[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)** for full environment setup and architecture details.

### Run Local Checks Before Opening a PR

Run the checks that match the files you touched:

```bash
# 1. Run Go and Chromium TypeScript unit tests (required for all code PRs)
go test ./...

# 2. Verify WASM browser demo compilation
GOOS=js GOARCH=wasm go build -o /dev/null ./cmd/slaprf-wasm

# 3. Build SlapRF Portable binary (if touching internal/, cmd/, or web/)
go run ./cmd/build-portable

# 4. Build Hugo documentation site (if touching docs-site/)
go run ./cmd/build-docs -skip-firmware

# 5. Run Playwright E2E suite (if touching UI workflows, REST/WS APIs, or WASM transport)
bash ./scripts/test-e2e.sh
```

### Repository Guardrails

1. **Do not delete or overwrite tracked firmware binaries or `.keep` files**:
   - Preserve `web/firmware/slaprf-xiao-c5.bin`.
   - Preserve `cmd/slaprf/site/.keep`, `cmd/slaprf-android/site/.keep`, and `cmd/slaprf-ios/site/.keep`.
2. **Revert timestamp-only version diffs**:
   - Running `cmd/build-web` updates the build timestamp in `internal/api/generated/version.json`. Run `git checkout -- internal/api/generated/version.json` before committing.
3. **Keep API specifications in sync**:
   - If you add or modify any `/v1` HTTP endpoint, `/v1/ws/stream` WebSocket payload, or persisted state field, update `cmd/slaprf-wasm` parity, TypeScript models (`web/src/types/models.ts`), `docs-site/static/specs/openapi.yaml`, and `docs-site/static/specs/asyncapi.yaml` in the same PR.
4. **Keep wire protocols in byte-level parity**:
   - If you change `0xC5` frames or `SLAPRF02` config structs in `firmware/`, update the Go decoders, mobile USB/BLE shims, and in-app hardware simulator together.
5. **Write clean technical prose**:
   - In `README.md`, `docs-site/`, API specs, and UI copy, use active voice, short factual sentences, concrete units (`50 Hz`, `5.8 GHz`, `115200 baud`), and zero em-dashes.

---

## 4. Commit and Pull Request Standards

1. **Use Conventional Commits**:
   Format commit titles as `<type>(<scope>): <imperative summary>`, for example:
   - `feat(race): add manual heat re-run confirmation`
   - `fix(ble): clear stale spoke slot on reconnect`
   - `docs: clarify PoE bridge static IP setup`
   - `test(dsp): cover dual-threshold hysteresis edge case`
2. **Keep Pull Requests focused**:
   Submit one logical fix or feature per PR rather than mixing unrelated refactors.
3. **Include automated tests**:
   Bug fixes and new behavior must include unit tests (`internal/.../*_test.go` or `web/src/__tests__/*.test.ts`) or E2E coverage (`e2e/`).
4. **Pass all required PR gates**:
   Every Pull Request must pass:
   - **`CLA / Contributor License Agreement`** (all commit authors signed [`CLA.md`](CLA.md))
   - **`Unit Tests, Build Sanity & E2E Suite`** (`.github/workflows/verify.yml`)
   - Maintainer code review from `@kaack`
