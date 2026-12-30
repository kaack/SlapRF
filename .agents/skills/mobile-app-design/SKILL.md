---
name: mobile-app-design
description: >-
  Design, build, and test SlapRF mobile and tablet web experiences, especially Mobile Link (/fly/),
  responsive portrait and landscape layouts, floating swipeable bottom navigation docks, intrinsic
  viewport-bounded lists, touch/autofill/haptic/wake-lock UX, and 1:1 phone/tablet + virtual-keyboard
  testing in SlapRF Link Sim (cmd/link-sim and /link/). Activate whenever building or modifying
  mobile views, /fly/, portrait/landscape CSS, mobile lists, or SlapRF Link Sim mobile devices.
---

# Mobile & Tablet App Design (`Mobile Link` & Responsive Touch UX)

Pair this skill with [slaprf-ui-design](../slaprf-ui-design/SKILL.md) (tokens, `.btn-armed`, neutral surfaces, custom selects, zero emoji, sentence case) and [i18n](../i18n/SKILL.md) (4-locale copy-fitting down to `360×800`).

---

## 1. Cross-Surface Parity with EdgeTX Radio Link

Pilots move directly between an EdgeTX radio (`SlapRF.lua`) and their phone browser (`Mobile Link` at `/fly/`). Keep terminology, tab order, icons, and onboarding state transitions 1-to-1 so pilots never relearn the app across devices:

1. **Onboarding & Session Resume State Machine (`FlyApp.ts`)**:
   - **Step 1 (`uid_entry`)**: Enter ExpressLRS binding phrase or 6-byte UID.
   - **Step 2 (`profile_confirm` / unified `pick_pilot`)**:
     - When paired or staged: confirm identity (`Sign in as <Callsign>` | `Not me`).
     - When unpaired (and self-claim is allowed) or after tapping `Not me`: show the **single unified Search-or-Create screen** (`fly-claim-roster-card`) with a callsign input that filters existing directory profiles live and surfaces `+ Create new profile "<callsign>"` whenever no exact match exists.
     - **Safety vs. Friction Rule**: Creating a brand-new callsign that the pilot typed themselves advances **straight to `event_confirm` (`Join practice` / `Join race`)** without bouncing back to `Sign in as <Callsign>`. Picking (or typing an exact match of) an **existing** profile from the directory list **must always route through `profile_confirm` (`Sign in as <Callsign>` | `Not me`)** before claiming its UID.
     - Even when Authentication is enabled, keep `Not me` on `profile_confirm` (returning to `uid_entry`) so a pilot can switch accounts. If no profile matches the entered phrase while self-claim is locked / Authentication is on, tell the pilot their profile does not exist in SlapRF yet and ask the admin to add it.
   - **No Desktop HTML `title="..."` Tooltips on Mobile Surfaces**:
     - Never render HTML `title="..."` attributes inside Mobile Link (`/fly/`) or on simulated mobile/tablet `<iframe class="mobile-rig-iframe">` wrappers (use `aria-label="..."` for accessibility instead), because real phones have no hover `title` tooltips and hovering a simulated phone in `SlapRF Link Sim` or PiP demos would otherwise pop up native browser tooltip boxes.
   - **Step 3 (`event_confirm`)**: Pure event confirmation (`Join practice` / `Join race`) with **no `Not me` button**.
     - Pilots can only join an event that is **actively running**. If all events are paused, unstarted, or completed, show `No active event` and wait there until the Director starts one.
   - **Fast Re-Entry (`resume`)**: When reopening with a saved UID and `lastTarget`, show the 3-row status check (`SlapRF server`, `Pilot profile`, `Active event`) with `Resume` | `Full setup`.
   - **Main App Gate**: **Never render the bottom navigation dock during onboarding**; show it only after entering the main app (`screen === "app"`).
   - **`Switch` vs. `Sign out` & Leading Icons on Every Big Action Button**:
     - Label the profile exit button **`Switch`** (paired with **`Unpair`**) when Authentication is off. Label it **`Sign out`** (and omit **`Unpair`**, since the binding phrase is an admin-assigned credential) only when Authentication is enabled.
     - Match EdgeTX Color Lua (`addIconBtn`): **every** big action button (`.fly-lua-btn` and `.fly-lua-btn-sec`, whether primary `.btn-armed`, secondary neutral `.btn`, or `:disabled`) must carry its leading `15px` SVG icon (`arrowRight` on `Resume`, `steps` on `Full setup` / `Find existing` / `Change UID`, `swap` on `Not me` / `Switch` / `Change binding phrase`, `unlink` on `Unpair`, `pause` on `Release` / `Leave queue` / `Step away`, `zap` on `Current heat`, `radioWaves` on `Sync VTX`, `check` on `Continue` / `Ready up` / `Queue up`, `plus` on `Create` / `Pick channel` / `Quick join`).
2. **Browser Back, Edge-Swipe Stack & In-Page Drill-Down Back Chevron (`history.pushState` / `popstate`)**:
   - Maintain an explicit route stack (`navStack`) synced with browser history so mobile OS edge-swipe back navigates backward through visited tabs and onboarding steps (matching Lua's `RTN` behavior) instead of closing `/fly/`.
   - Whenever an **in-page button or header shortcut** navigates the user to another page (such as `Pick channel` or the top-right channel pill on `My Practice` opening `Channels`), tag that history entry with `showBack: true` and render the top-left `<` back chevron (`[data-testid="fly-back-btn"]`) just like the onboarding wizard, so both tapping `<` and swiping back return directly to the previous page. (Direct taps on the bottom navigation dock keep `showBack: false` so top-level tab switches keep the SlapRF brand mark.)

---

## 2. Floating Swipeable Bottom Navigation Dock & `More` (`⋮`) Drawer

Reference: `.fly-bottom-dock` in `web/styles/fly.css` and `.sidebar` mobile dock in `web/styles/layout.css`.

1. **Pill Geometry & Breathing Room**:
   - Center a floating bevelled pill (`max-width: 404px` on phones, `472px` on tablets, `width: calc(100vw - 24px)`, `margin: 0 auto`) above `env(safe-area-inset-bottom)` so it spans nearly the portrait width while preserving comfortable left/right margins.
2. **Native Swipe Track + Pinned Vertical `⋮` Overflow Button**:
   - Never add a wide `"More..."` tile inside the tab track. Place a compact vertical 3-dots (`⋮`) button (`22px` wide) along the right edge of the dock to open the bottom-sheet drawer (`Settings`, `About`, `Theme`, and compact `[ 🌐 | Flag ]` `Language` pill).
   - When the user selects an overflow page (such as `About`) from the drawer, swap the last visible tab slot in the dock to show that active item (matching `Sidebar.ts` in the main web app).
   - Use **100% native CSS horizontal touch scrolling** (`overflow-x: auto; touch-action: pan-x; overscroll-behavior-x: contain; scrollbar-width: none`) on mobile touch devices. Attach JS pointer-drag scrolling **only** when `e.pointerType === "mouse"` for desktop browsers. JS touch interception makes ribbon swiping twitchy.
3. **Never Stretch or Flatten the Dock in Landscape**:
   - Keep the exact same centered `max-width: 404px` pill and vertical icon-over-label tab layout in Landscape as in Portrait. Do not stretch the dock across a wide landscape screen or switch tabs into horizontal icon+label bars.

---

## 3. Viewport Locking & Intrinsic-Height Bounded Lists

Trackside pilots glancing at a phone between packs should almost **never** scroll the outer web page.

1. **Lock Outer Viewport (`100dvh`) Except on `Settings` and `About`**:
   - Lock `#fly-app` and `.fly-shell:not(.is-page-scroll)` to `height: 100dvh; max-height: 100dvh; overflow: hidden;`, enabling normal document scrolling (`.is-page-scroll`) **only** on `Settings` and `About`.
   - Set `display: none` on `:empty` optional slots and `display: contents` on zero-height fixed-overlay wrappers (`.fly-dock-slot`, `[data-fly-overlays]`) inside flex column shells so invisible children do not add phantom flex `gap` spacing.
2. **Content-Sized Lists with Max-Height Scroll Ceiling (`flex: 0 1 auto; min-height: 0; max-height: 100%`)**:
   - **Never stretch empty states or 2-row lists (`flex: 1 1 0%`) down to the bottom dock**, which creates tall empty boxes.
   - Give bounded list cards (`.fly-bounded-card`), inner table wrappers (`.fly-laps-table`, `.fly-standings-table`, `.fly-matrix`), and scroll bodies (`.fly-scroll-body`) **`flex: 0 1 auto; min-height: 0; max-height: 100%;`**.
   - Result: short lists and empty states wrap snugly around their content, while long lists stop growing right above the bottom dock and scroll continuously inside `.fly-scroll-body` (`overflow-y: auto; overscroll-behavior: contain`) with pinned table headers, a slim `5px` Lua-style scroll thumb, and header quick-jump pills (`Best 13.45s`, plus `Clear all` automatically swapping to `Top` once scrolled down) with **no bottom pagination bar**.
   - Snapshot and restore `scrollTop` on `[data-fly-scroll]` elements across same-screen telemetry re-renders so live 500 ms updates never jump the user's scroll position.

---

## 4. Disciplined Landscape Adaptation

Landscape mode has wide horizontal room and tight vertical height (`~375px–412px` on phones). Use horizontal space purposefully without stretching every card edge-to-edge:

1. **Split Only True Two-Panel Dashboards into 2 Columns**:
   - Views that stack two distinct content panels in Portrait (`My Practice` with Hero/Stats/VTX Actions + Recent Laps table, and `My Race` when `Heat lineup` is present) render side-by-side in Landscape (`grid-template-columns: minmax(0, 1fr) minmax(0, 1.08fr); grid-template-rows: minmax(0, 1fr); align-items: start; max-width: 920px`).
2. **Keep Action Buttons Below Single-Panel Views (`1` Column)**:
   - Views that already fit comfortably in one panel (`Profile`, `Set ExpressLRS UID`, `Choose profile`, `Join event`, `Resuming session`, `Create pilot`, `Queue / Schedule`, `My Race` without lineup) **must stay 1-column centered (`max-width: 460px` to `620px`) with their action buttons directly below the panel**. Never move action buttons into a second side column.
3. **Pure Lua Continuous-Scroll Data Tables (`Laps`, `Standings`, `Queue / Schedule`, `Find existing pilot`)**:
   - Match EdgeTX Color Lua (`ui_laps.lua` and `drawStandingsTable`): **never split chronological laps or ranked standings into 2 side-by-side columns**, and **omit bottom pagination footers** so 5 full rows fit above the bottom dock on landscape phones (`852×393` / `915×412`).
   - Never stretch tabular pages edge-to-edge across `850px` to `1200px` of landscape width, and avoid narrow `400px` portrait slivers. Style standalone table/list cards in Landscape as one centered widescreen column (`width: fit-content; min-width: min(100%, clamp(560px, 68vw, 640px)); max-width: 100%; margin-inline: auto;` with `width: 100%` on the inner table so flexible columns fill the card cleanly while preserving a single top-to-bottom vertical scan line).
   - Hydrate rows continuously across BFF windows into one unbroken `.fly-scroll-body` stream, using header quick-jump pills (`Best <time>` smooth-scrolling to and flashing `.is-jump-flash` on the PB row, and `Clear all` swapping in-place to `Top` when `scrollTop > 12`).
   - **CSS Containment Pitfall**: Reset `container-type: normal` on tables inside a `width: fit-content` card (`container-type: inline-size` applies inline size containment and collapses `fit-content` width to `0`). Keep `container-type: inline-size` for fixed-track tables (such as `My Practice` Recent Laps) so `@container` rules can hide secondary columns like wall-clock `Clock` only when `2` to `4` sector-split columns would cramp a narrow column.
4. **Settings in Portrait vs. Landscape**:
   - Keep `Theme` and `Language` exclusively in the bottom navigation `More` (`⋮`) drawer; do **not** duplicate them inside the `Settings` tab (which stays focused on `Lap audio` and `Announcer voice`).
   - Keep Settings **single-column** in both orientations (never a 2-column grid of settings controls).
   - In **Portrait**, show only `setting title` + `control` (no multi-line descriptions, no extra decorative icons beside dropdowns).
   - In **Landscape**, reveal a concise 1-line `.fly-settings-sub` description beneath each setting title inside a `fit-content` (`min-width: 440px; max-width: 580px`) centered card.
5. **Hardware Cutout & Virtual Keyboard Clearance**:
   - Respect left/right safe areas (`viewport-fit=cover`, `env(safe-area-inset-left)` / `env(safe-area-inset-right)`, plus simulated Dynamic Island `52px` and punch-hole `36px` left insets in Landscape).
   - When the virtual keyboard opens (`html[data-kb-open="1"]`, driven by `window.visualViewport` on real mobile browsers and `--sim-kb-height` in `SlapRF Link Sim`), hide `.fly-bottom-dock`, allow `.fly-main` to scroll (`overflow-y: auto`), and `scrollIntoView({ block: "nearest" })` the focused field.

---

## 5. Touch Controls, Forms, Audio, Haptics & Wake Lock

1. **No Sticky `:hover` or Latched Press States on Touch Screens**:
   - Gate hover highlights behind `@media (hover: hover)` (or reset `:hover:not(:active)` under `@media (hover: none)`) and call `.blur()` on momentary action buttons (`Sync VTX`) on click.
2. **Binding Phrase Inputs Without Browser "Save Password?" Popups**:
   - Render ExpressLRS binding phrase inputs as `<input type="text">` inside a `<div role="group">` (never `<form>` or `type="password"`), masked via `.is-masked-key` (`-webkit-text-security: disc`) with `autocomplete="off"`, `data-lpignore="true"`, `data-1p-ignore="true"`, inline Clear `X` + Eye reveal buttons (`e.preventDefault()` on `pointerdown` so tapping Eye/Clear never blurs the open keyboard), and only the compact right-aligned derived UID preview beneath the field (no technical `"Hashed locally in your browser."` footnote). Persist the phrase explicitly in `localStorage`.
   - Show the pilot's 6-byte ELRS UID unmasked on their personal `Profile` tab.
3. **Direct Tap-to-Scratch & Guarded Delete on Lap Rows**:
   - Omit per-row `"Scratch"` buttons. Tapping a lap row toggles scratch (strike-through) without re-triggering TTS announcement of the previous lap, and reveals the `trash` delete icon button **only** while that row is scratched (confirming via modal before deletion).
4. **Announcer Toggle, Lua-Style Time Speech & Cross-Platform Buzz**:
   - Top-bar announcer toggle is an icon-only button (`icons.speaker` / `icons.speakerOff`, `.btn-armed` when active, playing the on/off chime with no toast and no expanding text label).
   - Speak lap times in EdgeTX Lua format (`"<whole> <decimals>"`, e.g. `"13 28"` for `13.28s`) across both offline Phonon neural voices and device `speechSynthesis` voices.
   - For Director buzz alerts: trigger `navigator.vibrate` on Android, and play `FlyPocketAudio`'s synthesized tabletop phone-vibration sound on iOS/desktop where `navigator.vibrate` is unsupported.
5. **Screen Wake Lock**:
   - Hold `navigator.wakeLock` (`setWakeLockEnabled(true)`) while inside the active main app on real devices so phones stay awake on the flight line.

---

## 6. Testing Phones, Tablets & Virtual Keyboards in `SlapRF Link Sim`

Both internal `cmd/link-sim` (`http://127.0.0.1:8095`) and `/link/` (`https://slaprf.link`) simulate **Radios** (`TX16S`, `Boxer`, `X9D`), **Phones** (`Google Pixel 9` `412×915`, `iPhone 16 Pro` `393×852`), and **Tablets** (`iPad Air` `820×1180`, `Pixel Tablet` `800×1280`):

1. **1:1 Native CSS Pixel Sizing (`mobile_rig.ts`)**:
   - Render mobile and tablet frames at `scale = 1` (`transform: none`) whenever horizontal card width allows so text, borders, and hit targets appear at true physical size without fractional downscaling blur.
   - Hide outer `ELRS Binding Phrase` / `ExpressLRS UID` fields when a Phone or Tablet is selected (those mimic internal radio TX hardware); use inside-screen sign-in, `Pilot` quick-select, `Orientation` (`Portrait | Landscape`), `Viewport` presets, and `Wipe device`.
   - In Simulation mode, tapping the top-left SlapRF logo button inside Mobile Link (`[data-testid="fly-sim-arm-btn"]`) arms/disarms the simulated quad without locking the phone UI.
2. **Emulated Android Gboard & iOS Virtual Keyboards (`web/src/fly/sim_keyboard.ts`)**:
   - Focusing any editable `<input>` inside a simulated Phone/Tablet opens a platform-matched virtual keyboard (`data-vk-platform="android" | "ios"`), shrinks `#fly-app` / `.fly-shell` by `--sim-kb-height`, and posts `slaprf-fly-sim-kb` so the outer simulator scrolls the keyboard into view.
   - **Event Ordering Rule**: Virtual keyboard buttons must call `e.preventDefault()` on `pointerdown`/`mousedown` (keeping caret focus inside `<input>`) and execute key actions / DOM re-renders / dismiss on **`click`** (never detach or replace `innerHTML` during `pointerdown`, which hangs browser/Playwright click gestures).
3. **Verification Suite**:
   ```bash
   go test ./web/... ./cmd/edgetx-sim/... ./internal/edgetxsim/...
   bash ./scripts/test-e2e.sh --run "TestComponent_LinkSimRadiosPhonesAndTablets|TestComponent_FlyCompanionSandboxedLANAndCoexistence"
   ```
