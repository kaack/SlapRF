---
name: i18n
description: >-
  Localize and maintain SlapRF's end-to-end Internationalization (i18n) system across the Web SPA,
  SlapRF Portable, Android/iOS builds, slaprf.link simulator chrome, embedded Docs widgets, and
  multilingual Hugo documentation (docs-site/content/<lang>/). Activate whenever adding a new
  language, translating or editing UI strings in web/i18n/*.yaml, adding or updating documentation
  in docs-site/content/<lang>/, touching language switchers, or auditing translation parity and drift.
---

# Internationalization (i18n) Architecture & Localization Playbook

SlapRF uses a unified, zero-dependency **YAML 1.2** localization system for UI catalogs and **per-language Markdown directories** for Hugo documentation, synchronized across every surface through a single preference key (`localStorage["slaprf.ui.locale.v1"]`).

Pair this skill with `technical-writing-ste` (short imperative sentences, active voice, zero em-dashes `—`, zero marketing filler) and `docs/i18n-glossary.md` (canonical FPV racing terminology per language).

---

## 1. Architecture Overview

### 1.1 Source of Truth vs. Compiled Build Artifacts

- **Only YAML and Markdown are tracked in Git** (never track compiled `.json` locale bundles):
  - `web/i18n/en.yaml`: Canonical English UI catalog (4,600+ keys across explicit domain keys and extracted UI phrases/templates).
  - `web/i18n/<lang>.yaml` (for example `web/i18n/es.yaml`): Single-file YAML 1.2 UI catalog for `<lang>`, maintaining 100% key, `{placeholder}`, and `<tag>` parity with `en.yaml`.
  - `docs-site/i18n/en.yaml` & `docs-site/i18n/<lang>.yaml`: Hugo documentation chrome strings (search, TOC, pagination, alert titles `note|tip|important|warning|caution`, flasher modal chrome, board selector, benchmark table headers).
  - `docs-site/content/en/**/*.md`: Canonical English documentation (`defaultContentLanguage: en`, `defaultContentLanguageInSubdir: false`, served at `/docs/...`).
  - `docs-site/content/<lang>/**/*.md`: Complete 1-to-1 translated Markdown tree (served at `/docs/<lang>/...`). Every enabled docs language **must have 100% file parity** with `content/en/` (zero untranslated English fallback pages).
- **Go Build-Time Compiler (`internal/i18ncatalog/catalog.go` & `cmd/i18n-check`)**:
  - Parses `web/i18n/<lang>.yaml` via `gopkg.in/yaml.v3` (zero client-side JS YAML parser is shipped to browsers).
  - Validates leaf types (strings or `Intl.PluralRules` maps with keys `zero|one|two|few|many|other`, requiring `other`), 100% key set equality against `en.yaml`, exact `{placeholder}` token equality, exact `<tag>` rich-slot equality, and 100% `.md` relative-path equality across `docs-site/content/<lang>/`.
  - Generates `web/src/i18n/generated_en.ts` (`TranslationKey` union + inline `EN_MESSAGES` so English boots synchronously with zero network fetch).
  - Emits compact runtime JSON payloads (`/i18n/<lang>.json`) containing:
    - `messages`: Flat dot-key dictionary (`"nav.routes.practice": "Práctica"`).
    - `phrases`: Exact and `{p0}`-parameterized `English -> <lang>` lookup table for automatic reversible DOM localization.
- **Where Compiled `/i18n/<lang>.json` Bundles Ship**:
  - `cmd/devserver`: Serves live-recompiled `/i18n/<lang>.json` from `web/i18n/*.yaml` on every reload (`internal/i18ncatalog.NewHTTPHandler`).
  - `cmd/build-web`: Writes `_site/i18n/<lang>.json` (automatically content-hashed into `sw.js` precache for offline PWA, SlapRF Portable `cmd/slaprf/site/`, Android APK `cmd/slaprf-android/site/`, and iOS IPA `cmd/slaprf-ios/site/`).
  - `internal/edgetxsim/link_bundle.go`: Writes `_site/link/i18n/<lang>.json` for standalone `https://slaprf.link`.
  - `cmd/build-docs`: Stages `docs-site/static/i18n/<lang>.json` (gitignored) into `_site/docs/i18n/<lang>.json` for all 6 embedded Docs widgets (`docs-flasher`, `docs-radio-flasher`, `docs-voice-tester`, `docs-case-viewer`, `docs-gatecam-viewer`, `docs-dsp-chart`).

### 1.2 Locale Detection, Shared Storage & Runtime Switching (`web/src/i18n/`)

1. **Resolution Priority (`resolveEffectiveLocale` in `web/src/i18n/index.ts`)**:
   - `?lang=<code>` URL query parameter (when valid, also persisted to `localStorage["slaprf.ui.locale.v1"]`).
   - `localStorage["slaprf.ui.locale.v1"]`: `"auto"` (default) or an explicit `LocaleCode` (`"en"`, `"es"`, etc.).
   - When `"auto"`: first matching BCP-47 tag in `navigator.languages` / `navigator.language` (for example `"es-MX"` -> `"es"`).
   - Fallback: `"en"`.
   - Sets `<html lang="<code>" dir="ltr|rtl">` immediately before mounting the UI.
2. **Dual Translation API (`web/src/i18n/index.ts`)**:
   - `t(key, params?)`: Plain string lookup with `{param}` interpolation and `Intl.PluralRules(locale)` selection when `{ count }` targets a plural map; falls back to `EN_MESSAGES[key]`.
   - `th(key, params?)`: HTML-escaped `t()` for safe interpolation inside template literals.
   - `tRich(key, params, slots)`: Safe rich-HTML slot interpolation (for example `<link>...</link>`) that escapes all untrusted text outside explicit slot callbacks.
   - `docsUrl(slugPath)`: Returns `/docs/<slug>` when `en` is active, or `/docs/<lang>/<slug>` when `<lang>` has `docsAvailable: true`.
   - `installDomI18nObserver()` + `translateDomSubtree(root)`: Microtask-batched `MutationObserver` that localizes rendered text nodes and `title` / `placeholder` / `aria-label` attributes using `phrases` (including multi-line whitespace normalization, `{p0}` template matching, and `" · "` compound summary badge segmentation such as `"4 pilots · 0 laps"`). Original English values are stored in a `WeakMap` so switching `<lang>` -> `en` restores original strings losslessly without reloading.
   - **DOM Exclusions**: Never translates `.mono`, `.pilot-callsign`, `.callsign`, `[data-no-i18n]`, `[data-callsign]`, `<code>`, `<pre>`, `<kbd>`, `<samp>`, `<textarea>`, `<script>`, `<style>`, or `<svg>`.
3. **Synchronized Language Switcher Surfaces**:
   - **Web App Compact Capsule (`renderCompactLanguagePillHtml` in `web/src/i18n/switcher.ts`)**: Rendered in Desktop Sidebar, Collapsed TopBar Nav Popover, and Mobile `More` bottom-sheet drawer. Uses a `64×30` 2-slot `[ 🌐 | Flag ]` capsule matching the exact width, height, and alignment of `.sidebar-theme-toggler`, with cross-platform inline vector country flags (`renderCountryFlagSvg` in `locales.ts`, avoiding broken Unicode flag emojis on Windows) and SlapRF's `.custom-select-popover` menu (`data-flag`).
   - **Settings (`#/setup`, `SetupView.ts`)**: Full `Language` card (`data-testid="setup-locale-select"`) kept interactive even during server disconnect lockout.
   - **Boot Login Card (`web/index.html` + `web/src/main.ts`)**: Pre-bundle auth screen language selector (`data-testid="boot-locale-select"`).
   - **`slaprf.link` Radio Simulator (`cmd/edgetx-sim/assets/src/sim.ts`)**: Localizes outer browser toolbar, pilot dropdown tags (`(director)`, `(unpaired)`), and keyboard shortcut footer while keeping on-radio simulated EdgeTX Lua firmware screens in concise international FPV English (matching physical Boxer `28.2 KB` STM32F407 SRAM and `5x7` ASCII bitmap font constraints).
   - **Hugo Documentation (`docs-site/hugo.yaml` + `layouts/_partials/language-switch.html` + `layouts/_partials/custom/head-end.html`)**: Top-navbar compact `[ 🌐 | Flag ]` capsule (`.doc-lang-pill`, height-aligned with `.doc-theme-switch`), bottom-left sidebar `[ Flag | Language ]` switcher, and flag-adorned dropdown menu (`layouts/_partials/custom/lang-flag.html`). `head-end.html` emits `<link rel="alternate" hreflang="...">` for every page, syncs clicks on `.hextra-language-options a[href]` back to `localStorage["slaprf.ui.locale.v1"]`, translates localized `#anchor` heading slugs across languages, and auto-redirects initial arrivals to the user's preferred/detected language while preserving `?query` and `#anchor` deep links.

---

## 2. Step-by-Step Process: Adding a New Language (`<lang>`)

Follow all 10 steps in order whenever onboarding a new language (for example `fr`, `de`, `pt`, `ja`):

1. **Extend the Glossary First (`docs/i18n-glossary.md`)**:
   - Add a canonical FPV terminology table for `<lang>` (`Heat`, `Round`, `Stage`, `Bracket`, `Open Qualifier`, `Lap`, `Holeshot`, `Section split`, `Gate`, `Pass`, `Pack`, `Threshold`, `Scratch lap`, `Callsign`, `Binding phrase`, `Flasher`, `Announcer`, `Settings`, `Datasource`) before translating a single file so parallel translators use identical domain nouns.
2. **Register Locale Metadata & Vector Country Flag (`web/src/i18n/locales.ts`)**:
   - Add `"<lang>"` to `export type LocaleCode`.
   - Append `<lang>` to `SUPPORTED_LOCALES` with its native endonym (`nativeName`, always in its own script so users can always find their way back), `englishName`, 2-letter `shortCode`, ISO country flag `countryCode` (ensure its vector SVG exists in `COUNTRY_FLAG_BODIES`), `dir` (`"ltr"` or `"rtl"`), and `docsAvailable: true` (set `true` once step 7 is complete).
3. **Update `slaprf.link` Outer Chrome & Boot HTML (`cmd/edgetx-sim/assets/src/sim.ts` & `web/index.html`)**:
   - Add `{ code: "<lang>", nativeName: "...", shortCode: "..." }` to `LINK_SUPPORTED_LOCALES` and tag matching in `detectLinkBrowserLocale` / `resolveLinkLocale` / `initLinkI18n` in `cmd/edgetx-sim/assets/src/sim.ts`.
   - Add `<option value="<lang>">...</option>` to `#slaprf-boot-auth-lang` in `web/index.html`.
4. **Declare Native OS Locales (`ios/` & `android/`)**:
   - Add `<string><lang></string>` to `CFBundleLocalizations` in `ios/Info.plist`.
   - Add `<locale android:name="<lang>" />` to `android/res/xml/locales_config.xml`.
5. **Create & Translate the Web UI YAML Catalog (`web/i18n/<lang>.yaml`)**:
   - Copy `web/i18n/en.yaml` to `web/i18n/<lang>.yaml` and translate every leaf value into `<lang>`.
   - Note: `internal/i18ncatalog` temporarily accepts `web/i18n/<lang>/*.yaml` fragment files if you split work across parallel translator subagents, **but always consolidate back into a single `web/i18n/<lang>.yaml` file and delete temporary fragment subdirectories before finishing**.
6. **Configure Hugo Multilingual & Docs Chrome (`docs-site/`)**:
   - Add `languages.<lang>` (`languageName`, `languageCode`, `contentDir: content/<lang>`, `weight`, localized `title`, `params.description`, `menu.main`, and `menu.sidebar`) to `docs-site/hugo.yaml`.
   - Copy `docs-site/i18n/en.yaml` to `docs-site/i18n/<lang>.yaml` and translate all Hugo UI chrome & shortcode keys (including `note`, `tip`, `important`, `warning`, `caution`, and the `dl*` OS download hub keys consumed by `app-downloads.html`).
   - Update `docs-site/layouts/_partials/custom/head-end.html` (`DOC_LANGS`) and `docs-site/layouts/_partials/custom/lang-flag.html` (vector country flag SVG for `<lang>`) to include `<lang>`. (Never hardcode language branches or strings inside Hugo `.html` shortcodes; always use `{{ T "..." }}` from `docs-site/i18n/<lang>.yaml`.)
7. **Translate 100% of Documentation Pages (`docs-site/content/<lang>/**/*.md`)**:
   - Copy every `.md` file from `docs-site/content/en/` to the **exact same relative folder and filename** under `docs-site/content/<lang>/`.
   - Strip English-only root `aliases:` (or prefix them with `/<lang>/...`) so legacy English redirects do not collide across languages.
   - Translate 100% of frontmatter (`title`, `linkTitle`, `description`) and prose across all pages (48 files). Never leave untranslated English pages in `content/<lang>/`.
8. **Run the Parity & Build Gate**:
   ```bash
   go run ./cmd/i18n-check
   go run ./cmd/build-docs -web ./web -docs ./docs-site -out ./_site/docs -base-url /docs/ -skip-firmware
   bash ./scripts/test.sh
   ```
9. **Verify with Playwright E2E (`e2e/component_i18n_test.go`)**:
   - Add or run E2E coverage verifying `Locale: "<lang>"` auto-detection, compact `[ 🌐 | Flag ]` pill switching, `/link/?lang=<lang>`, and `/docs/<lang>/` navigation:
   ```bash
   bash ./scripts/test-e2e.sh --run "TestComponent_I18n|TestDocs_"
   git checkout -- internal/api/generated/version.json
   ```
10. **Visual Screenshot Inspection**:
    - Inspect the generated Playwright milestone screenshots in `test-results/` (Dark + Light, Desktop + Mobile `390×844`) to verify no compact badges overflow, no English strings leaked, and the `[ 🌐 | Flag ]` capsule aligns with the theme switcher.

---

## 3. Invariant Terminology (Never Translate)

Keep the following tokens **verbatim** across every language in both `web/i18n/<lang>.yaml` and `docs-site/content/<lang>/**/*.md`:

| Category | Invariant Tokens (Do Not Translate) |
| :--- | :--- |
| **Product & Feature Names** | `SlapRF`, `SlapRF App`, `SlapRF Portable`, `SlapRF Server`, `SlapRF Link`, `GateCam` |
| **Ecosystem Brands & Protocols** | `EdgeTX`, `ExpressLRS`, `ELRS`, `HDZero`, `MultiGP`, `ZippyQ`, `RotorHazard`, `ImmersionRC`, `LapRF`, `LapRF 8-Way`, `FPVGate`, `Betaflight`, `MSP`, `CRSF`, `ESP-NOW`, `TDMA`, `Bluetooth LE`, `BLE`, `WebSerial`, `WebAudio`, `WebUSB`, `PoE`, `mDNS`, `MCP` |
| **Hardware Boards & Connectors** | `Seeed Studio XIAO ESP32-C5`, `Waveshare`, `ESP32-C5`, `ESP32-P4`, `ESP32-S3`, `ESP8285`, `ESP32-C3`, `RadioMaster TX16S`, `RadioMaster Boxer`, `RadioMaster Pocket`, `RadioMaster Zorro`, `RadioMaster GX12`, `Hub`, `Spoke`, `U.FL`, `IPEX-1`, `IPEX-4`, `SMA`, `USB-C`, `RJ45`, `802.3af` |
| **RF Bands, Channels & Units** | `R1`..`R8`, `F1`..`F8`, `E1`..`E8`, `A1`..`A8`, `B1`..`B8`, `I1`..`I8`, `Raceband`, `Fatshark`, `Boscam`, `IMD`, `5.8 GHz`, `2.4 GHz`, `RSSI`, `dBm`, `MHz`, `ms`, `s`, `Hz`, `FPS`, `KB`, `MB`, `V`, `mW` |
| **Compact Telemetry & Race Codes** | `PB`, `HS`, `DNF`, `DQ`, `DNS`, `S1`, `S2`, `S3`, `3C`, `2C`, `W1`, `L1`, `Q1`, `LCQ`, `UID`, `VTX`, `OSD`, `QR` |
| **Wire / Console / API Identifiers** | `/v1/...`, `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `STATUS?`, `SLAPRF?`, `BRIDGE?`, `BOOTLOG?`, `PANIC?`, JSON field names, CLI flags (`-addr`, `-db`, `-log-level`), binary filenames (`slaprf-windows-amd64.exe`, `slaprf-macos-arm64`, etc.) |
| **Physical EdgeTX On-Radio Labels** | Physical radio buttons (`SYS`, `MDL`, `TELE`, `RTN`, `PAGE>`, `PAGE<`, `ENTER`) and on-radio Lua UI labels (`My Practice`, `My Race`, `Queue`, `Laps`, `Channels`, `Pilots`, `Signals`, `Run`, `Sync VTX`, `Ready Up`, `DIR \| PILOT`). In translated docs, keep the exact on-radio label in backticks and add a brief localized clarification on first mention if helpful. |
| **Placeholders, Shortcodes & IDs** | `{p0}`, `{p1}`, `{count}`, `{lang}`, `{url}`, `<link>...</link>`, Hugo shortcodes (`{{< web-flasher >}}`, `{{< radio-flasher >}}`, `{{< board-selector >}}`, `{{< board-only id="xiao_c5" >}}`), 3MF model paths, and dataset IDs. |

---

## 4. Good vs. Bad Localization Examples

### 4.1 FPV Motorsport Domain Accuracy (Never Literal Machine Translation)
- **Bad (`es`)**: `"Iniciar calor 1"` / `"Anular regazo"` / `"Puerta dividida"` (literal dictionary translation of *heat*, *lap*, *split gate*).
- **Good (`es`)**: `"Iniciar manga 1"` / `"Anular vuelta"` / `"Portal parcial"`.

### 4.2 Placeholders, Punctuation & STE Style
- **Bad (`es`)**: `"¡Desbloquea sin esfuerzo {numero} mangas confirmadas — impulsado por tecnología de vanguardia!"`
  - Why it fails: Renamed `{p0}` to `{numero}` (breaks `i18n-check` and runtime interpolation!), uses an em-dash (`—`), exclamation mark, and banned AI marketing puffery (*"sin esfuerzo"*, *"desbloquea"*, *"de vanguardia"*).
- **Good (`es`)**: `"{p0} mangas confirmadas"`
  - Concise, neutral, exact `{p0}` token preserved, zero em-dashes.

### 4.3 Referencing On-Radio EdgeTX Lua Controls in Documentation
- **Bad (`es`)**: `Abre Mi Práctica en tu radio y pulsa Sincronizar transmisor de video.`
  - Why it fails: The physical EdgeTX Lua firmware displays `My Practice` and `Sync VTX` in English; a pilot looking for `"Mi Práctica"` on their radio screen will not find that button.
- **Good (`es`)**: ``Abre `My Practice` en tu radio y toca `Sync VTX` para enviar el canal asignado a tu dron.``

### 4.4 Hugo Shortcodes, Internal Links, Page Slugs vs. `#anchor` Slugs & Static Asset Paths
- **Page slugs vs. heading `#anchor` slugs**:
  - **Never translate page folder or `.md` filename slugs** (`hardware/flashing/`, `hardware/poe-ethernet/`): every language keeps identical page path slugs under `docs-site/content/<lang>/` so `/docs/<lang>/<slug>/` maps 1-to-1 across languages.
  - **DO localize `#anchor` heading fragments** (`#recommended-cases` -> `#carcasas-recomendadas` / `#boîtiers-recommandés` / `#empfohlene-gehäuse`, `../poe-ethernet/#setup` -> `../poe-ethernet/#einrichtung`) to match the exact Hugo-generated `id` of the translated target heading!
  - `docs-site/layouts/_markup/render-link.html` automatically resolves `/docs/<slug>` page links to the active language's `/docs/<lang>/<slug>/` without double-prefixing root static assets (`/docs/models/...`, `/docs/specs/...`, `/docs/skills/...`), `head-end.html` (`ordered-heading-ids.html`) maps cross-language heading `#anchor` slugs by 1-to-1 document-order `.Fragments.Headings` index when redirecting or switching languages, and `cmd/build-docs` (`ValidateBuiltDocsLinks`) fails the build if any internal link, page slug, static asset link, or localized `#anchor` is broken.
- **Bad (`es`)**:
  ```markdown
  {{< board-only id="waveshare_c5_cero" >}}
  Consulta la [guía de flasheo](/docs/hardware/flasheo/#configuracion) y descarga [el modelo](/docs/es/models/slaprf-case-seeed-xiao-esp32c5-fpc.3mf).
  {{< themed-image light="/docs/es/images/xiao-c5.jpg" dark="/docs/es/images/xiao-c5-dark.jpg" alt="Placa XIAO" >}}
  {{< /board-only >}}
  ```
  - Why it fails: Translated board ID `waveshare_c5_zero` -> `waveshare_c5_cero` (breaks `data-doc-board` selector!), translated the page slug `flashing` -> `flasheo` (404!) and left `/docs/` without `/es/`, and broke static asset paths by adding `/es/` to `/docs/models/...` and `images/...`.
- **Good (`es`)**:
  ```markdown
  {{< board-only id="waveshare_c5_zero" >}}
  Consulta la [guía de flasheo](/docs/es/hardware/flashing/) y descarga [el modelo](/docs/models/slaprf-case-seeed-xiao-esp32c5-fpc.3mf).
  {{< themed-image light="images/xiao-c5.jpg" dark="images/xiao-c5-dark.jpg" alt="Placa XIAO ESP32-C5" >}}
  {{< /board-only >}}
  ```

### 4.5 Mobile Copy-Fitting & Narrow Viewport Budgets (`360×800`)
Localization is **UI copy-fitting**, never word-for-word translation. Romance and Germanic languages routinely expand 25%–45% if translated literally, causing mobile headers, segmented filters, ribbon tabs, and footer bars to overflow or collide on `360px` phones.

1. **Match English's Mobile Character Budget**:
   - **Ribbon & bottom navigation tabs** (`5–8` chars max): Translate Race `Setup` as `"Formato"` (7 chars) rather than `"Configuración"` (13 chars, which pushes `Control` off-screen on `360px` phones).
   - **Multi-way `.segmented` bars** (`5–8` chars per segment):
     - Race lifecycle header (`Active | Paused | Emergency`): Use `"Activa | Pausa | Parada"` (17 chars total) rather than `"Activa | En pausa | Emergencia"` (24 chars, which pushes the adjacent End button off-screen).
     - 4-way roster filter (`All | Unseated | Seated | Out`): Use `"Todos | Libres | Puestos | Fuera"` rather than `"Todas | Sin puesto | Con puesto | Fuera"` (which collides inside a `300px` segmented pill).
   - **Dual Desktop/Mobile Labels (`.rc-lbl-full` + `.rc-lbl-short`)**:
     - SlapRF pairs full desktop labels with compact mobile labels (`Confirm Heat` / `Confirm`, `Re-run Heat` / `Re-run`, `End Race` / `End`, `Reopen Race` / `Reopen`, `Complete Qualifier` / `End Qualifier`).
     - Always translate `.rc-lbl-short` entries to a **single short verb or noun** (`"Confirmar"`, `"Repetir"`, `"Terminar"`, `"Reabrir"`, `"Cerrar clasif."`), never a multi-word phrase!
   - **Single-line mobile banners, table headers & dropdown options**:
     - Inactive status banners (`<= 38` chars): `"Carrera inactiva · sin contar vueltas"` (fits `360px` untruncated) instead of `"La carrera está inactiva: las vueltas no se cuentan"`.
     - 4-column mobile lap feed headers (`Pilot | Lap | Time | Elapsed`): Use `"Total"` (5 chars) instead of `"Transcurrido"` (12 chars).
     - Mobile Settings `Auto` option (`<= 26` chars): `"Auto (Navegador: {lang})"` instead of `"Automático (Idioma del navegador: {lang})"`.
     - Action button bars (such as `Import from MultiGP` / `Import from CSV` / `Export as CSV`): Use `"Importar MultiGP"` / `"Importar CSV"` / `"Exportar CSV"` and ensure mobile action containers allow `flex-wrap: wrap`.
2. **Mandatory `360×800` Mobile E2E Verification (`TestComponent_I18nMobileCopyFittingAudit`)**:
   - Every onboarded language must run `TestComponent_I18nMobileCopyFittingAudit` (`e2e/component_i18n_test.go`) at `360×800` portrait across Race `Run` (Ready, Countdown, Running, Paused, Review, Confirmed), `Pilots`, `Track`, `Format`, `Standings`, `Practice`, `Pilots Directory`, `Network`, and `Settings`, asserting **zero** `OUT_OF_VIEWPORT`, `OVERFLOW_CLIP`, `MULTI_LINE_WRAP`, or `DOC_HORIZONTAL_SCROLL` violations and inspecting the captured mobile screenshots visually.

---

## 5. Keeping Localized Files in Sync & Detecting Drift

### 5.1 Automated Catalog & Docs File Parity (`cmd/i18n-check`)
Run `go run ./cmd/i18n-check` (also enforced automatically in `scripts/test.sh` and CI `verify.yml`). It fails with exact key/file names whenever any of the following drift occurs:
1. **Missing or Extra YAML Keys**: Any key added to `web/i18n/en.yaml` (or removed from `en.yaml`) without a matching update in every `web/i18n/<lang>.yaml`.
2. **Placeholder or Rich-Tag Mismatch**: Any `{param}` or `<tag>` present in `en.yaml` that is missing, misspelled, or duplicated in `<lang>.yaml`.
3. **Plural Map Structure Drift**: A plural map in `<lang>.yaml` missing the mandatory `other` category or using a non-CLDR plural key.
4. **Markdown Page Drift**: Any `.md` file added, renamed, or deleted under `docs-site/content/en/` without the exact same relative `.md` path under `docs-site/content/<lang>/`.
5. **Stale TypeScript Key Definitions**: Regenerates `web/src/i18n/generated_en.ts` whenever `web/i18n/en.yaml` changes.

### 5.2 Detecting Unextracted Hardcoded UI Strings (Code -> YAML Drift)
Whenever adding or editing UI views/widgets under `web/src/`:
1. Prefer `t("domain.key")` / `th("domain.key")` (adding the new key to `web/i18n/en.yaml` and every `web/i18n/<lang>.yaml`, then running `go run ./cmd/i18n-check`).
2. Audit `web/src/` for newly introduced hardcoded English UI literals not yet covered by `web/i18n/en.yaml`:
   ```bash
   go run ./cmd/i18n-check -emit-out /tmp/slaprf_i18n_audit
   python3 - <<'PY'
   import glob, json, re
   en = json.load(open("/tmp/slaprf_i18n_audit/en.json"))
   known = set(en.get("phrases", {}).keys()) | {v for v in en["messages"].values() if isinstance(v, str)}
   for p in sorted(glob.glob("web/src/**/*.ts", recursive=True)):
       if "__tests__" in p or "/i18n/" in p or p.endswith(".d.ts"): continue
       for i, line in enumerate(open(p), 1):
           for m in re.finditer(r'>([^<${}\n]{3,120})<', line):
               s = re.sub(r"\s+", " ", m.group(1)).strip()
               if re.search(r"[A-Za-z]{3,}", s) and s not in known:
                   print(f"{p}:{i}: unlocalized HTML text: {s!r}")
   PY
   ```

### 5.3 Detecting Documentation Content & Structural Drift (`content/en/` vs `content/<lang>/`)
Because `cmd/i18n-check` verifies file-level parity, also audit **section/shortcode/content parity** whenever editing English docs or reviewing translations:

1. **When Updating an English Doc Page**:
   Every PR or commit that modifies `docs-site/content/en/<path>.md` **must update `docs-site/content/<lang>/<path>.md` in the same change**. Check recent English doc edits against translated counterparts with:
   ```bash
   git log -n 5 --name-only -- docs-site/content/en/
   ```
2. **Structural Shortcode, Heading, Code-Block & Style Audit**:
   Run this check to catch shortcode count mismatches, heading hierarchy drift, leaked em-dashes (`—`), or untranslated frontmatter titles between `en` and `<lang>`:
   ```bash
   python3 - <<'PY'
   import glob, os, re
   LANG = "es"
   INVARIANT_TITLES = {"SlapRF Link"}
   for en_p in sorted(glob.glob("docs-site/content/en/**/*.md", recursive=True)):
       rel = os.path.relpath(en_p, "docs-site/content/en")
       tr_p = os.path.join(f"docs-site/content/{LANG}", rel)
       en_s, tr_s = open(en_p).read(), open(tr_p).read()
       en_sc = re.findall(r"\{\{<[#/]?\s*([a-zA-Z0-9_-]+)", en_s)
       tr_sc = re.findall(r"\{\{<[#/]?\s*([a-zA-Z0-9_-]+)", tr_s)
       if en_sc != tr_sc:
           print(f"[DRIFT] Shortcode sequence mismatch in {rel}: en={en_sc} vs {LANG}={tr_sc}")
       en_h = len(re.findall(r"^#{2,4}\s+", en_s, re.M))
       tr_h = len(re.findall(r"^#{2,4}\s+", tr_s, re.M))
       if en_h != tr_h:
           print(f"[DRIFT] Heading count mismatch in {rel}: en={en_h} vs {LANG}={tr_h}")
       if "—" in tr_s:
           print(f"[STYLE] Em-dash found in {tr_p}")
       m_en = re.search(r'^title:\s*"?([^"\n]+)"?', en_s, re.M)
       m_tr = re.search(r'^title:\s*"?([^"\n]+)"?', tr_s, re.M)
       if m_en and m_tr and m_en.group(1).strip() == m_tr.group(1).strip() and m_en.group(1).strip() not in INVARIANT_TITLES:
           print(f"[UNTRANSLATED] Identical title in {rel}: {m_tr.group(1)!r}")
   PY
   ```
