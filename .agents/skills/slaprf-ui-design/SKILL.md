---
name: slaprf-ui-design
description: >-
  SlapRF visual design system and UX conventions for every UI surface: the web SPA (web/src, web/styles),
  the backpack/ESP config portals (firmware/*/web), edgetx-sim Studio, docs widgets, and EdgeTX Color Lua
  screens. Activate before creating or restyling ANY page, card, form, button, list, modal, or status
  element so new UI matches the existing app instead of generic "AI dashboard" styling.
---

# SlapRF UI Design Conventions

SlapRF looks like a quiet, dense instrument panel: near-black surfaces, thin borders, neutral text, and
exactly **one** neon "volt" accent used sparingly. Anything loud, colorful, shouty, or decorated is wrong.

The source of truth is the real CSS. Read it before you invent anything:

| File | What it defines |
| :--- | :--- |
| `web/styles/tokens.css` | Every color, radius, font, and the light theme. Never hard-code other hex values. |
| `web/styles/base.css` | Body type (13px Plus Jakarta Sans), `.mono`, focus ring, selection. |
| `web/styles/components.css` | `.card`, `.card-head`, `.stat-row`, `.btn*`, `.pill`, `.dot`, `.badge`, `.segmented`, `.table`, `.input`, `.field`, `.switch`, `.empty`. |
| `web/src/core/icons.ts` | The only icon set (Lucide-style stroke SVG, including `icons.slaprf` brand mark). |

If a surface cannot load `web/styles` (for example an ESP8285 portal), copy the token values verbatim and add a
comment saying where they come from. Do not "approximate" them.

For mobile and tablet companion layouts (`Mobile Link` at `/fly/`), Portrait vs. Landscape adaptation (2-column splits only for two-panel dashboards, `fit-content` tables with portrait `min-width`, single-column panels keeping action buttons below, untouched centered bottom dock), `100dvh` viewport locking with intrinsic-height bounded lists (`flex: 0 1 auto; max-height: 100%`), touch/autofill/haptic/wake-lock UX, and `1:1` phone/tablet + virtual-keyboard testing in `SlapRF Link Sim`, also read [mobile-app-design](../mobile-app-design/SKILL.md).

---

## 1. Hard Rules (most frequent mistakes)

### 1.1 Neon-filled buttons are for Settings only
- `.btn-primary` (solid `--accent` fill, dark ink) appears **only** inside Settings cards (for example
  `DataSourceCard`, `McpSettingsCard`) and rare confirmation modals.
- Everywhere else, the main action uses **`.btn` + `.btn-armed` + a leading icon**. The button stays neutral
  (`--surface-3`, `--text`); only the **icon** renders in neon (`.btn-armed svg { color: var(--accent) }`).
  Example: race Start / Stop / Confirm (`RacesView.ts`, `race-btn-primary-slot`).
- Secondary actions use plain `.btn` (icon in `--icon`), `.btn-unarmed` (muted icon), or `.btn-ghost`.
- Never make full-width neon bars, never place two neon-filled buttons next to each other.

```html
<!-- Correct: main action outside Settings -->
<button type="button" class="btn btn-armed">${icons.play(14)}<span>Start</span></button>
<!-- Correct: secondary (text only, see 1.4) -->
<button type="button" class="btn">Cancel</button>
<!-- Correct: toolbar icon-only -->
<button type="button" class="btn btn-sm btn-icon btn-ghost" title="Copy report" aria-label="Copy report">${icons.copy(17)}</button>
```

### 1.2 Almost never use red
- Red (`--bad`) clashes with the volt theme and pulls attention to controls that should stay calm.
- **Destructive controls are NOT red.** `.btn-danger` is intentionally neutral (`--surface-3` + `--text`); a unit
  test (`theme_and_ui_controls.test.ts`) asserts its text color equals `--text`. Signal danger with the label,
  a fitting icon (see 4, `trash` only for irreversible deletion), and a `confirm()` / modal, not with color.
- An "active hazard" state (for example track walker running) uses **amber** (`--warn`, see `.btn-danger-active`).
- `--bad` is reserved for **data**, never chrome: a failed self-test result, an invalid lap value, an error line
  inside a log. No red buttons, red borders, red card backgrounds, red pills, or red outlines.

### 1.3 No shouting, no decoration
- Sentence case everywhere: "Saved networks", "Upload & flash". No `ALL CAPS` headings and no letter-spaced
  uppercase labels (the whole app has about 6 `text-transform: uppercase` rules, only on tiny badges and tags).
- No emoji, ★, 🔒, ⚡ glyphs in UI. Use `icons.*` SVGs, or plain words ("Saved · Secured · −54 dBm").
- No gradients, glows on cards, colored card backgrounds, drop shadows in dark mode (`--card-shadow: none`),
  or thick colored borders. Status glow exists only on the 8px `.dot.is-live`.

### 1.4 Icons only on major buttons
- An icon marks a button as important. Only the main action of a card or view gets a leading icon (usually
  `.btn-armed`), plus icon-only toolbar buttons where the icon is the label.
- Minor and secondary buttons are **text only**: device maintenance rows (Reboot, Reset), the secondary button next
  to a main action ("Clear UID" beside "Apply phrase"), Cancel, Back, row actions in long lists.
- If every button has an icon, none of them stands out. Count the icons in a card: usually one.
- Exception that always wins: **title-bar actions** are one consistent style everywhere: `.btn .btn-sm` with a leading
  icon (Scan, Refresh, Add). Never mix an outlined icon button in one panel's title bar with a ghost text button in
  the next (see 1.6).

### 1.5 Avoid horizontal separators inside panels
- A row of `<hr>` lines or `border-top` dividers splitting a card into sub-sections is a smell. It means the content
  is really either:
  - **tabular** → render it as a `.table` (or a list whose rows share the same columns), where row lines are part of
    the table; or
  - **separate topics** → split it into separate cards/panels, each with its own title.
- Inside a card, group related controls with spacing (12–16px gaps, `.option-row` stacks), not lines.
- Allowed lines: the panel title bar bottom border (3.1), table/list row lines, and the `.settings-section` divider
  between Settings sections.

### 1.6 Consistency beats local taste
- The same kind of control looks and behaves the same **within a page and across similar pages**. A user who learned
  one panel must not relearn the next one.
- Same role → same class: every title-bar action is `.btn-sm` + icon; every card footer action (the bottom-right
  `.actions` slot) is `.btn-armed` + icon, whether it says Save, Connect, or Clear; every row action in a list is
  `.btn-sm` with the same variant; peer buttons that sit side by side as equals (Join / Forget, Edit / Remove) share one style. Do
  not make one of them ghost and the other outlined.
- Before adding a control, find the closest existing one in the app (or on the same page) and copy its markup.

### 1.7 Status as indicators, not bare words
- Show state with an indicator first: an 8px `.dot` LED (`.dot.is-live` + `--c` tone, hollow / dim when off) before
  the item name, or a 3px vertical light bar on the row's left edge for selected / active rows.
- If a word is needed, put it in a **colored pill whose color matches the state**. The pill palette is the one in
  `.race-state-pill` (`views.css`), and only these four:
  | Pill | Use | Examples |
  | :--- | :--- | :--- |
  | Gray (default `.badge`, `is-waiting` / `is-ready`) | Neutral or inactive state, plain info | Locked, Not synced, Saved, Ready |
  | Green (`.badge-good`, `is-live` / `is-done`) | Healthy, live, complete | Synced, Live, Connected device |
  | Sky blue (`is-review`, `rgba(56,189,248,.11)` + `#7dd3fc`) | Informational / configured / under review | Configured, Review |
  | Indigo (`is-paused`, `rgba(129,140,248,.12)` + `#a5b4fc`) | Paused / held / reference | Paused, Reference |
- Do **not** use amber (`.badge-warn`, "poop" yellow-brown) or volt (`.badge-accent`) pills for ordinary states, and
  never red pills. Amber appears only in rare true-warning cases (for example a scratched lap); "locked" or
  "not synced" are not warnings, they are gray.
- **One LED per thing.** A view shows a given status once (for example the link LED in the header pill). Do not repeat
  it as more LEDs in stat tiles, subtitles, or cards. The exception is a table or list where each row has its own
  state; then every row gets its own LED.
- **Hidden values are masked, not labeled.** A secret the user is not allowed to see (UID, key) renders as plain masked
  dots without separators (`••••••••••••`), so it does not hint at the format, never as a word like "Locked" or "Hidden".
- Never print bare status text such as "Connected", "Online", "Offline", "Synced" in `--text-3` meta. Meta text is
  for facts (RSSI, IP, counts), not state.

### 1.8 Prefer a clear icon over a word
- When an icon states a property unambiguously, use the icon instead of spelling it out: `lock` for secured /
  password-protected, `wifi` / `signal` for link strength, `plug` / `plugOff` for wired connection, `cpu` for a device.
  Give the icon a `title` + `aria-label` with the word so it stays accessible.
- Icons in rows are muted (`--text-3`, 13–14px) and sit in a fixed-width slot so columns stay aligned when the icon is
  absent.
- Keep words for things no icon says clearly ("Saved" pill, mode names, counts, units such as dBm).

---

## 2. Color Usage

| Token | Use for | Never for |
| :--- | :--- | :--- |
| `--bg` | Page background, **input fields** (inputs are darker than their card) | Cards |
| `--surface` / `-2` / `-3` | Cards / default buttons, hover rows / armed buttons, active segmented tab | Large tinted areas |
| `--border` / `--border-strong` | Card + row dividers / buttons + inputs | Emphasis |
| `--text` / `-2` / `-3` | Values + titles / card titles + body / labels, hints, meta | — |
| `--accent` | Armed-button icons, brand mark, focus ring (`--accent-line`), active progress, `.badge-accent`, settings `.btn-primary` | Text paragraphs, borders of whole cards, backgrounds |
| `--good` | Live/online dots, "Synced"/"Connected" badges | Buttons |
| `--warn` | Rare true warnings (scratched lap), active-hazard state | Buttons, ordinary status pills ("Locked" is gray) |
| `--bad` | Data-level errors only (see 1.2) | Any control |

Light theme swaps accent to Signal Cobalt (`#2563eb`). Always style with tokens so both themes work.

---

## 3. Component Patterns

- **Page chrome**: `.brand-mark` (38px tile, `--surface-2`, `--border-strong`, accent `icons.slaprf`) + `.brand-name`
  (15px / 650). Connection status as `.pill` with a leading `.dot` (`.dot.is-live` + `--c` tone).
- **Cards**: `.card` (14px radius, 18/20px padding). Header is `.card-head` with an `h2` (13px / 500, `--text-2`)
  and optional `p` description (12.5px, `--text-3`). Lists and tables go in `.card-flush` with divider rows.
- **Stats**: one joined `.stat-row` grid (1px `--border` gaps), not separate floating tiles. Label 12px `--text-3`,
  value 20–26px / 600 with tight tracking, `.mono` for IPs, UIDs, ports, and numbers.
- **Tabs / view switches**: `.segmented` (inline, compact, active = `--surface-3`). Not full-width colored bars.
- **Forms**: `.field` (12px `--text-3` label above) + `.input` (32px, `--bg` fill, `--border-strong`). Actions
  right-aligned below the form. Use custom file pickers (dashed drop area), never the raw native "Choose File".
- **Lists**: rows with 1px top divider, 52px min height, title 600 `--text`, meta 12px `--text-3` (`.mono` for numbers),
  hover `--surface-2`. Row actions are `.btn-sm`.
- **Badges**: `.badge` (20px, 5px radius) with `-good`, `-warn`, `-accent` tints at 14%. Use for state, not decoration.
- **Empty states**: `.empty` centered 12.5px `--text-3` sentence. Never leave a stale "Loading…".
- **Notices**: quiet card with a status `.dot` + short title + one sentence, tinted at most 5% toward the tone.
- **Destructive rows** (Reboot, Factory reset): settings-style row with title + one-line consequence + neutral text-only
  `.btn-sm` (no icon, see 1.4). Stack the rows with spacing, not divider lines (see 1.5).
  with an icon. Confirm before acting.
- **Toasts**: `--panel-glass` + `--panel-shadow`, 10px radius, neutral border, short sentence ending in a period.

### 3.1 Panel title bars
Reference: `.rc-panel-header` (race control), `.practice-pop-head`, `.race-flightline-head`, `.dir-filter-toolbar`.
- The title bar is a **separate band with a different color from the body**: `background: var(--surface-2)`,
  `border-bottom: 1px solid var(--border)`, top corners rounded to `calc(var(--radius-lg) - 1px)`, padding about
  `8px 12px`. The body below stays `--surface`. Do not fake it with a heavier border or a colored strip.
- Content: an optional 14px muted icon (`--text-2`), the panel title (13px, `--text`, `<strong>`), and at most a small
  count `.badge`. That is all.
- Actions: **zero, one, or at most two** small buttons on the right (`.btn-sm`, usually `.btn-icon .btn-ghost` with
  `title` + `aria-label`). Never put toolbars, filters, tabs, search, or long status text in a title bar. Move extra
  actions into the body, a `moreHorizontal` overflow menu, or a filter toolbar row under the title bar.

### 3.2 Settings page layout
Reference: `SetupView` + `.settings-section`, `.option-row`, `.option-title`, `.option-sub`.
- Each section is a 2-column grid (`260px | 1fr`, 32px gap, 28px vertical padding, 1px `--border` top divider).
  Left: section `h2` + one-paragraph description (`.settings-intro`). Right: stacked `.card`s.
- Inside cards, every setting is an `.option-row`: title (600) + `.option-sub` description on the left, the control
  on the right (switch, `.segmented`, custom select, or `.btn` with an icon such as "Preview").
- Settings take effect immediately (see 3.4). This page is the only place `.btn-primary` is allowed (1.1).

### 3.3 Form controls
- **Dropdowns**: never ship a native-looking `<select>` popup. Write a normal `<select class="input">` and let
  `installCustomSelects()` / `scanCustomSelects(root)` (`web/src/core/custom_select.ts`) upgrade it to
  `.custom-select-trigger` (button styled as `.input`, `.custom-select-trigger-caret`) + `.custom-select-popover` with
  `.custom-select-option` / `.is-selected`. Escape and outside-click close it. Surfaces that cannot import the module
  must reproduce the same trigger + popover look.
- **Pick from a list or type a value** (Wi-Fi SSID, server host): one combobox field, not a separate list card plus a
  form. Reference: `TimerFlasher.renderWifiSettingsSection` (`.flasher-wifi-combobox`). Text input with inline clear X
  + chevron, popover `.flasher-wifi-menu` (rows: LED, name, pills/icons, metric) . Field-level actions such as scan / refresh go
  **inside the field** as inline icon buttons (`search` magnifier before the chevron), never as a row or footer inside
  the dropdown, where they look like an option. Escape closes the popover from anywhere. Dependent fields react to the choice: Wi-Fi password is disabled with
  placeholder "Open network" for open networks and says "Saved" for known ones. Cards must not use
  `overflow: hidden`, or the popover gets clipped; round the title bar and last row corners instead.
- **Password / secret fields** (Wi-Fi password, API key, binding phrase): wrap in `.flasher-pass-wrap
  .ai-key-pass-wrap` with input `.input .flasher-pass-input .mono`. Put inline buttons inside the field in
  `.ai-key-inline-actions` (absolute, right 6px, vertically centered). The reveal button is `.ai-key-inline-btn` with
  `icons.eye(15)` / `icons.eyeOff(15)` and a `title`/`aria-label` of "Show …" / "Hide …". Masking uses
  `type="password"` or `.is-masked-key` (`-webkit-text-security: disc`) when browser autofill must stay off.
- **Clear-field X**: an `.ai-key-inline-btn .ai-key-clear-btn` with `icons.close(14)` **inside** the field, left of
  the eye. Show it only when the field has a value (`hidden` otherwise; add `.has-clear` on the wrapper to reserve
  padding, `.has-two-actions` for clear + eye). Never a separate "Clear" button next to the input.
- **Placeholders must fit the field at its narrowest layout**, after subtracting the space taken by inline buttons
  (each inline icon is about 28px). A truncated placeholder looks broken. Keep half-width fields with inline icons to
  about 24 characters ("Select or type a network"); move extra detail to the empty-list message or description.
- **Placeholders never show a real or realistic secret** (UID, key, password, binding phrase). Describe the format
  instead ("12 characters, 0-9 and A-F"). A placeholder that looks like a value reads as already filled in and can
  leak a real key.
- **Inline reset to default**: `.field-reset-btn` with `icons.reset(12)` next to the field label, only when the value
  differs from the default (see `AnnouncerSettings.ts`).
- Inline buttons are 26px, transparent, `--text-3`; hover `--surface-3` + `--text`. No borders.

### 3.4 Auto-commit, not Save buttons
- Default: **a setting takes effect as soon as the user commits it**, with no Save button.
  - Toggles, segmented controls, and dropdowns commit on `change`.
  - Text and number inputs commit on `focusout` (Enter blurs the field). Skip the write if the value equals
    `data-original-value`; if the user empties a required field, restore the original value. Reference:
    `TimingRulesEditor.ts`.
  - Long secrets can also commit after a short debounce on `input` (about 650 ms, minimum length) and immediately on
    Enter. Reference: `McpSettingsCard.ts` API keys.
- Use an explicit Save / Connect / Apply button **only for atomicity**: several values must take effect together
  (Wi-Fi SSID + password, server host + port + login, a modal form). That button is `.btn-armed` + icon outside
  Settings cards (1.1).
- After an auto-commit, confirm quietly (a short toast or an inline state change). Never ask the user to "remember
  to save".

### 3.5 Long descriptions: (see more) / (see less)
- Section and option descriptions collapse to one line with `… (see more)` when the layout stacks into one column
  (`max-width: 1260px`, always on mobile). Clicking expands the full text with a `(see less)` link. Expanded state is
  remembered in `localStorage` (`slaprf.ui.intros_expanded.v1`).
- Use the existing implementation: `installSettingsIntroCollapse()` / `scanSettingsIntroCollapse(root)` in
  `web/src/core/settings_intro.ts`, markup `.settings-intro` (sections) and `.option-sub` (options), toggles
  `.settings-intro-toggle.settings-intro-more` / `.option-sub-more`. Do not hand-roll clamps or "Read more" buttons.
- Write descriptions so the first sentence alone is useful when collapsed.

## 4. Icons
- Only `web/src/core/icons.ts` shapes (copy the SVG body when the surface cannot import it).
- Icons go on major buttons only (1.4).
- In labelled buttons: icon first, 13–15px, then `<span>Label</span>`.
- **Icon-only buttons: make the icon as large as fits the box**, because the icon is the whole label. Leave only about
  4px of padding per side: 17px in `.btn-sm.btn-icon` (30×28), 18px in 26px inline field buttons (clear X, eye,
  scan, chevron). Never ship a 13–15px icon floating in a 26–30px button. Always add `title` and `aria-label`.
- Common pairs: `play` Start, `stop`/`pause`, `reset` Refresh/Scan, `search` Scan, `wifi` network actions, `plus` Add,
  `check` Save/Confirm, `upload`/`download`, `copy`, `close` clear a field, `ban` clear / unset / disable a value.
- **`trash` is reserved for real, irreversible deletion** (delete a session, a pilot, recorded laps). Do not use it for
  clearing, unsetting, resetting, unpairing, or forgetting something the user can easily put back (for example
  "Clear synced UID", which the user restores by typing the binding phrase again). Use `ban` (circle with a
  diagonal line), `close`, or `reset` for those.

## 5. Copy
Follow `technical-writing-ste` for wording: short, literal, sentence case, no marketing tone, no exclamation marks.
Labels name the action ("Save & connect"), hints say one useful fact.
- Descriptions say only what the UI does **not** already show. Never narrate the controls: no "Host and port take
  effect together" above a single Save button, no "then tap Save", no "Select one to…" when rows are obviously
  clickable. Do explain hidden behavior: auto-commit on blur, what a blank field means, how to remove a value.
- If a description has nothing non-obvious to say, delete it. An empty card body is better than filler.

---

## 6. Review Checklist (run before you say a UI task is done)

1. Is there any `.btn-primary` / neon-filled button outside a Settings card? → replace with `.btn-armed` + icon.
2. Is any control, border, or background red? → make it neutral; use amber only for an active hazard.
3. Any ALL CAPS heading, letter-spaced label, emoji, or decorative glyph? → sentence case + `icons.*`.
4. Any hex color not from `tokens.css`? Does it work in the light theme?
5. Do card paddings, row dividers, and headings line up across all cards (check at 480px width too)?
6. Native unstyled controls left (file input, select arrows, checkboxes)? → use the app components.
7. Empty / locked / loading states all render a real sentence?
8. Panel title bars: `--surface-2` band over a `--surface` body, title + at most 2 small actions?
9. Any Save button that guards a single value? → auto-commit on change / focusout instead.
10. Password or secret fields have the inline eye; text fields that users often clear have the inline X?
11. Dropdowns use the custom select, not the native popup? Long descriptions use (see more) on mobile?
12. More than one icon button per card, or icons on minor buttons? → remove them (1.4). Title-bar actions are the
    exception: all `.btn-sm` + icon.
13. Divider lines splitting a card into sub-sections? → make it a table or separate cards (1.5).
14. Same-role controls (title-bar actions, row actions, peer buttons) styled identically on this page and on similar
    pages (1.6)?
15. Any bare status word ("Connected", "Synced")? → LED dot / light bar, or a tone-matched pill (1.7). Any
    word an icon says better ("Secured")? → icon with a `title` (1.8).
16. Take a screenshot in the browser (dark + light, desktop + 420px) and compare it side by side with an existing
    SlapRF view.
