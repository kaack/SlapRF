---
name: edgetx-lua-testing
description: >-
  Write, organize, and run unit, UI interaction, simulated-BFF, static guard, and binary protocol
  regression tests for SlapRF's EdgeTX Lua 5.2 apps using Go + Fengari (tools/edgetx/tests/*_test.lua,
  tools/edgetx/lua_regression_test.go, and internal/api/radio_bff*_test.go). Activate whenever adding
  tests, fixing EdgeTX Lua bugs, refactoring radio UI logic, or verifying CRSF binary BFF behavior.
---

# EdgeTX Lua & Radio BFF Testing Guide

SlapRF tests its EdgeTX Lua 5.2 apps without requiring physical radio hardware or a separate Lua install by running every Lua script inside **Fengari** (`cmd/edgetx-sim/assets/vendor/fengari/fengari-web.js` — the exact Lua 5.3 VM used by the EdgeTX Studio simulator), orchestrated by `go test`.

---

## 1. Test Architecture & File Layout

| Layer | Location | Purpose |
| :--- | :--- | :--- |
| **Go Test Driver & Static Guards** | [tools/edgetx/lua_regression_test.go](../../tools/edgetx/lua_regression_test.go) | Discovers `tests/*_test.lua` as Go subtests (`t.Run`), runs Fengari syntax checks, and enforces static regex/AST-like guards across all 14 Lua files. |
| **Shared EdgeTX Host Harness** | [tools/edgetx/tests/harness.lua](../../tools/edgetx/tests/harness.lua) | Mocks EdgeTX globals (`lcd`, `bit32`, `getTime`, `loadScript`, `crossfireTelemetryPush/Pop`), provides `test(name, fn)` isolation + assertions. |
| **Standalone Lua Test Suites** | `tools/edgetx/tests/*_test.lua` | Isolated, syntax-highlighted Lua test files loaded dynamically on the fly by Go: `boot_and_directors_test.lua`, `signals_test.lua`, `practice_pilot_test.lua`. |
| **Go Binary BFF Tests** | `internal/api/radio_bff*_test.go` | Tests Go-side `/v1/radio:frame` opcodes, binary page encoding/decoding, pagination, and multi-pilot isolation against a real `Server` + `Engine`. |

---

## 2. The 4 Types of Tests You Can Create

### Type 1: Automatic Syntax & 200-Local-Limit Checks
- **Test**: `TestLuaScriptsSyntaxWithFengari` in `tools/edgetx/lua_regression_test.go`.
- **Automatic**: Every `.lua` file under `tools/edgetx/SlapRF/` plus `tools/edgetx/SlapRF.lua` is automatically compiled with `luaL_loadbuffer`.
- **Catches**: Syntax errors, bad escape sequences, and Lua's hard 200-local-variable-per-chunk limit.

### Type 2: Static Regression Guards (Go)
- **Where**: `TestLuaDirectorRegressions` in [tools/edgetx/lua_regression_test.go](../../tools/edgetx/lua_regression_test.go).
- **When to use**: Invariants that must hold across **all** Lua files (e.g., no forward calls to undeclared `local function`s, uniform `C_TEXT + SMLSIZE` modal body styling, forbidden legacy symbols/bitmasks, opcode constants matching Go backend, reconnect re-hydration).
- **Why**: Static guards catch regressions even on code paths a runtime test doesn't execute.

### Type 3: Lua Runtime Unit, UI & Simulated-BFF Tests (`tools/edgetx/tests/*_test.lua`)
- **Where**: Add a `test("...", function() ... end)` to an existing `*_test.lua` file or create a new `tools/edgetx/tests/<feature>_test.lua` file (automatically discovered by `filepath.Glob("tests/*_test.lua")`).
- **Sub-categories**:
  1. **Pure logic unit tests**: Directly call exported functions on `prim` (`ui_prim.lua`), `netUi` (`ui_net.lua`), or `ui_sig.lua` (e.g. `prim.buildMergedBandCells(...)` slot-stability tests).
  2. **UI state & navigation tests**: Drive an app's `init()` + `run(event, touch)` with `EVT_VIRTUAL_NEXT/PREV/ENTER/EXIT` and `EVT_TOUCH_TAP` / `EVT_TOUCH_BREAK`, asserting rendered strings via `captureDrawText(...)`.
  3. **Simulated BFF round-trip tests**: Attach an `onTxPush(cmd, pkt)` callback that acts as a miniature Go BFF server, decoding outgoing `0x2D` CRSF frames and pushing synthetic binary replies onto `rxQueue` to verify polling, prefetching, seeking, ACK handling, and zero-stall scrolling.
  4. **Monochrome `128x64` tests**: Set `LCD_W, LCD_H = 128, 64` and `lcd.RGB = nil` inside a `test(...)` block to verify `m*.lua` scripts. (The harness automatically restores `480x272` and `lcd.RGB` before the next test.) Whenever editing Monochrome scripts or hitting `TestMonoScriptsFitBoxerRAMBudget` / `"not enough memory"` ceilings, also read [edgetx-mono-sram-optimization](../edgetx-mono-sram-optimization/SKILL.md).

### Type 4: Go Binary BFF Protocol Tests (`internal/api/radio_bff*_test.go`)
- **Where**: [internal/api/radio_bff_signals_test.go](../../internal/api/radio_bff_signals_test.go) or a dedicated `radio_bff_<area>_test.go`.
- **When to use**: Whenever adding or modifying a binary page (`0x10..0x1F`) or command opcode (`0x20..0x5F`) in `internal/api/radio_bff_handlers.go`. Verifies exact byte offsets, bitfields, clamping, deduplication (`seq`), and side effects on `Engine` / `Store`.

---

## 3. Harness API Reference (`tools/edgetx/tests/harness.lua`)

### Test Lifecycle & Isolation
- `test(name, fn)`: Registers a named test case. Before each test runs, `runTests()` automatically resets:
  - `nowTick = 100`
  - `LCD_W, LCD_H = 480, 272`
  - `lcd.RGB = defaultRgb`
  - `rxQueue = {}`, `txLog = {}`, `onTxPush = nil`
- All registered tests run via `xpcall(fn, debug.traceback)` so one failure does not hide subsequent tests in the same file.

### Assertions
- `assertEq(got, want, msg)` — fails with `"<msg>: got <X>, want <Y>"`.
- `assertTrue(cond, msg)` / `assertFalse(cond, msg)` — boolean checks.
- `assertContains(drawn, target, msg)` — asserts `target` was drawn via `lcd.drawText`.
- `assertNotContains(drawn, target, msg)` — asserts `target` was **not** drawn via `lcd.drawText`.

### Host Simulation Globals & Helpers
- `nowTick` — simulated EdgeTX `getTime()` clock in 10 ms ticks (`+20` = 200 ms).
- `EVT_VIRTUAL_NEXT`, `EVT_VIRTUAL_PREV`, `EVT_VIRTUAL_ENTER`, `EVT_VIRTUAL_ENTER_LONG`, `EVT_VIRTUAL_EXIT`, `EVT_TOUCH_FIRST`, `EVT_TOUCH_BREAK`, `EVT_TOUCH_TAP` — input events passed to `app.run(event, touch)`.
- `rxQueue` — FIFO of `{ cmd = 0x2D, data = { ... } }` frames returned by `crossfireTelemetryPop()`.
- `txLog` — array of every `{ cmd, data }` sent via `crossfireTelemetryPush(cmd, data)`.
- `onTxPush = function(cmd, pkt) ... end` — optional hook called synchronously on every `crossfireTelemetryPush`; use it to build reactive mock BFF responders.
- `captureDrawText(fn)` — runs `fn()` and returns an array of all strings passed to `lcd.drawText` during that call.
- `hasText(list, target)` — boolean helper for checking `captureDrawText` output.
- `pushLiveSigFrame(isRace)` — queues a valid `0x1F` Live Signals telemetry frame.
- `prim`, `netUi` — pre-loaded instances of `ui_prim.lua` and `ui_net.lua`.

---

## 4. Recipes for Adding New Tests

### Recipe A: Pure Helper Unit Test
```lua
test("buildMergedBandCells never swaps existing cells on claim", function()
  local before = prim.buildMergedBandCells({ { band = 1, ch = 1, busy = true } }, 4)
  local after  = prim.buildMergedBandCells({ { band = 1, ch = 1, busy = true }, { band = 4, ch = 5, isCur = true } }, 4)
  for slot = 1, 8 do
    assertEq(after[slot].band, before[slot].band, "slot " .. slot .. " band")
    assertEq(after[slot].ch,   before[slot].ch,   "slot " .. slot .. " ch")
  end
end)
```

### Recipe B: UI Interaction & Touch/Jog-Wheel Test
```lua
test("Laps CLEAR pill opens confirmation modal", function()
  local pp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pp_color.lua"))(prim, netUi)
  pp.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 1, myName = "OneEye" })
  pp.run(0, nil)
  -- Navigate to Laps tab and inject lap data onto rxQueue...
  nowTick = nowTick + 20
  local drawn = captureDrawText(function() pp.run(EVT_TOUCH_TAP, { x = 160, y = 18 }) end)
  assertContains(drawn, "CLEAR YOUR LAPS?", "CLEAR pill should open modal")
end)
```

### Recipe C: Reactive Mock BFF Round-Trip Test
```lua
test("seek + fast scroll stays hydrated", function()
  onTxPush = function(cmd, pkt)
    if cmd == 0x2D and pkt[6] == 0x50 then -- PILOT_HIST_SEEK
      rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeLapPkt(pkt[5]) }
    end
  end
  -- Drive app.run(...) and assertNotContains(drawn, "...", "no loading placeholder")
end)
```

---

## 5. Running & Filtering Tests

```bash
# Run all EdgeTX Lua syntax checks, static guards, and standalone *_test.lua suites
go test -v -count=1 ./tools/edgetx/...

# Run a single Lua test file (each file is a Go subtest)
go test -v -count=1 ./tools/edgetx -run TestLuaRuntimeTestsWithFengari/practice_pilot_test.lua

# Run Go binary BFF protocol tests
go test -v -count=1 ./internal/api -run "TestRadio|TestComputeMarshalRssiWindowPaged"

# Run full Playwright + EdgeTX Studio E2E User Journeys (J1-J10: Color, Split-Screen Web+Radio, and Boxer 128x64 Mono)
# Records video.webm, trace.zip, and screenshots to test-results/latest.html
bash ./scripts/test-e2e.sh --edgetx-only --skip-build
```

---

## 6. Common Pitfalls & Best Practices

1. **Mandatory regression test for every user-reported bug**: Whenever fixing a reported EdgeTX Lua or BFF bug, add a test that fails without the fix and passes with it in the **same commit**.
2. **Respect the 20-tick (`200 ms`) idle redraw throttle**: Color apps skip `drawColorUI` when `event == 0`, `not uiDirty`, and `(now - lastDrawTick) < 20`. Either wrap the event call itself in `captureDrawText(function() app.run(EVT_..., touch) end)` or advance `nowTick = nowTick + 20` before calling `app.run(0, nil)`.
3. **Synchronous `onTxPush` runs before `pollTelemetry()`**: Because `handleEvents()` executes before `pollTelemetry()` inside `app.run()`, any packet pushed onto `rxQueue` by `onTxPush` during an event is popped and rendered in that **same** `app.run()` call.
4. **Keep test files focused by screen/module**: Put new Race Pilot tests in `tools/edgetx/tests/race_pilot_test.lua`, Practice Director tests in `practice_director_test.lua`, etc. Go will pick them up automatically with zero edits to `lua_regression_test.go`.
