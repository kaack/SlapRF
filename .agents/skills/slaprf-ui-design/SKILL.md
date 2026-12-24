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
<!-- Correct: secondary -->
<button type="button" class="btn">${icons.refresh(14)}<span>Refresh</span></button>
<!-- Correct: toolbar icon-only -->
<button type="button" class="btn btn-sm btn-icon btn-ghost" title="Clear log" aria-label="Clear log">${icons.trash(17)}</button>
```

### 1.2 Almost never use red
- Red (`--bad`) clashes with the volt theme and pulls attention to controls that should stay calm.
- **Destructive controls are NOT red.** `.btn-danger` is intentionally neutral (`--surface-3` + `--text`); a unit
  test (`theme_and_ui_controls.test.ts`) asserts its text color equals `--text`. Signal danger with the label,
  a `trash` / `reset` icon, and a `confirm()` / modal, not with color.
- An "active hazard" state (for example track walker running) uses **amber** (`--warn`, see `.btn-danger-active`).
- `--bad` is reserved for **data**, never chrome: a failed self-test result, an invalid lap value, an error line
  inside a log. No red buttons, red borders, red card backgrounds, red pills, or red outlines.

### 1.3 No shouting, no decoration
- Sentence case everywhere: "Saved networks", "Upload & flash". No `ALL CAPS` headings and no letter-spaced
  uppercase labels (the whole app has about 6 `text-transform: uppercase` rules, only on tiny badges and tags).
- No emoji, ★, 🔒, ⚡ glyphs in UI. Use `icons.*` SVGs, or plain words ("Saved · Secured · −54 dBm").
- No gradients, glows on cards, colored card backgrounds, drop shadows in dark mode (`--card-shadow: none`),
  or thick colored borders. Status glow exists only on the 8px `.dot.is-live`.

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
| `--warn` | Warning dots and badges, active-hazard state, locked notice tint (5% mix) | Buttons at rest |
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
- **Destructive rows** (Reboot, Factory reset): settings-style row with title + one-line consequence + neutral `.btn-sm`
  with an icon. Confirm before acting.
- **Toasts**: `--panel-glass` + `--panel-shadow`, 10px radius, neutral border, short sentence ending in a period.

## 4. Icons
- Only `web/src/core/icons.ts` shapes (copy the SVG body when the surface cannot import it).
- In labelled buttons: icon first, 13–15px, then `<span>Label</span>`. Icon-only buttons: 17px in `.btn-sm.btn-icon`,
  always with `title` and `aria-label`.
- Common pairs: `play` Start, `stop`/`pause`, `refresh` Refresh/Scan, `wifi` network actions, `plus` Add, `check`
  Save/Confirm, `upload`/`download`, `trash` Clear/Delete/Forget, `reset` Reset, `power` Reboot, `copy`.

## 5. Copy
Follow `technical-writing-ste` for wording: short, literal, sentence case, no marketing tone, no exclamation marks.
Labels name the action ("Save & connect"), hints say one useful fact.

---

## 6. Review Checklist (run before you say a UI task is done)

1. Is there any `.btn-primary` / neon-filled button outside a Settings card? → replace with `.btn-armed` + icon.
2. Is any control, border, or background red? → make it neutral; use amber only for an active hazard.
3. Any ALL CAPS heading, letter-spaced label, emoji, or decorative glyph? → sentence case + `icons.*`.
4. Any hex color not from `tokens.css`? Does it work in the light theme?
5. Do card paddings, row dividers, and headings line up across all cards (check at 480px width too)?
6. Native unstyled controls left (file input, select arrows, checkboxes)? → use the app components.
7. Empty / locked / loading states all render a real sentence?
8. Take a screenshot in the browser (dark + light) and compare it side-by-side with an existing SlapRF view.
