---
name: edgetx-mono-sram-optimization
description: >-
  Architect, optimize, and debug EdgeTX Lua 5.2 scripts for memory-constrained STM32F407 Monochrome
  transmitters (RadioMaster Boxer, Pocket, Zorro, TX12, Taranis 128x64 / 212x64 with 192 KB total
  SRAM and no external SDRAM). Covers the two-stage SlapRF.lua + m_core.luac + 1-page-at-a-time
  .luac architecture, first-boot splash precompilation, hard unstripped/stripped bytecode & 512-instruction
  luaM_growaux_ ceilings, Lua 5.2/5.3 bytecode surgery (integer tuple state, Proto consolidation,
  upvalue pruning, zero-allocation base-32 icon bitpacks), missing Monochrome stdlibs (no table/os/utf8,
  FIL* userdata io.* rules), stdlcd FORCE vs SOLID/ROUND quirks, and luamin distribution minification.
  Activate whenever creating, editing, or fixing any Monochrome EdgeTX Lua script (tools/edgetx/SlapRF.lua
  or tools/edgetx/SlapRF/m*.lua) or troubleshooting "not enough memory" / Boxer RAM budget failures.
---

# EdgeTX Monochrome (`128x64` / `212x64`) STM32F407 SRAM & Bytecode Optimization Guide

Use this skill whenever touching `tools/edgetx/SlapRF.lua` or any Monochrome module under `tools/edgetx/SlapRF/m*.lua`. Unlike Color LCD transmitters (`480x272` TX16S / TX15) which have `8 MB` of external SDRAM, Monochrome transmitters (**RadioMaster Boxer, Pocket, Zorro, TX12, Jumper T-Lite, FrSky Taranis**) run on an **STM32F407 with `192 KB` of total internal SRAM** shared across FreeRTOS/ChibiOS, the OpenTX/EdgeTX channel mixer, CRSF telemetry queues, FatFs SD buffers, and the Lua 5.2 VM heap (~`56–64 KB` free, often fragmented).

If a Lua chunk or page transition spikes above that fragmented heap ceiling even for a single millisecond during compilation, EdgeTX either aborts with `not enough memory` or triggers a hard watchdog reboot—which is unacceptable on a flight transmitter.

---

## 1. Architecture: Two-Stage Bootstrap + Splash Precompiler + 1-Page-at-a-Time `.luac`

SlapRF guarantees bounded, deterministic SRAM usage on Monochrome radios via three architectural invariants:

1. **Ultra-Thin `SlapRF.lua` Bootstrap (`~2.1 KB` minified, `< 5.5 KB` unstripped bytecode)**:
   - On the very first launch after copying `.lua` files to the SD card, EdgeTX compiles `SlapRF.lua` from source, keeping its **unstripped** `Proto` resident in SRAM for that entire first session.
   - `SlapRF.lua` contains **zero** shared UI/networking helpers. Its sole job on Monochrome is running the Splash Screen Precompiler and then delegating to `m_core.luac`.
   - **Rule**: Never add file I/O preferences (such as `/LOGS/slaprf_menu.txt`), protocol parsers, or UI helpers to `SlapRF.lua`. Put one-time startup reads inside a transient page like `mb_boot.lua` that unloads right after boot.

2. **First-Boot Splash Screen Precompiler (`1` Module Per Tick, Draw/Compile Split)**:
   - Before loading `m_core.luac`, `SlapRF.lua` checks `fstat("/SCRIPTS/TOOLS/SlapRF/m<page>.luac")` across all 25 Monochrome modules (`MPS`).
   - Any missing `.luac` files are compiled **one module per `run()` tick** while displaying the `SLAPRF / LINK v0.1.0` splash screen and progress bar:
     - **Tick A (Draw tick)**: Renders the splash progress bar, sets `U[8] = 1`, and returns `0` immediately (no `loadScript` in a draw tick).
     - **Tick B (Compile tick)**: Calls `pcall(collectgarbage)`, calls `loadScript("/SCRIPTS/TOOLS/SlapRF/" .. cPg .. ".lua", "bt")` (which forces EdgeTX C firmware to compile and write the stripped `.luac` file to SD), **immediately drops the returned function (`fn = nil`) without executing it**, and advances to the next module.
   - Because `m_core.luac` is not loaded into SRAM until *after* all 25 `.luac` files exist on SD, first-boot compile peak is `SlapRF.lua (unstripped) + single_module (unstripped) <= 32,000 B` (down from `51.3 KB`, eliminating first-boot `ERR mb_boot: not enough memory`).
   - Even on subsequent launches when all `.luac` files already exist, `SlapRF.lua` still displays the same `SLAPRF` splash screen with a fast animated progress bar before entering `m_core.luac` for consistent UX.

3. **1-Page-at-a-Time Steady State (`m_core.lua`)**:
   - At runtime, only **`SlapRF.lua` (stripped) + `m_core.luac` (stripped) + 1 active page (`m*.luac`, stripped)** ever coexist in SRAM.
   - On every page transition (`m_core.lua`), the router:
     1. Nils out the outgoing page closure (`U[1] = nil`) and prunes cross-page caches (`S.rd`, `S.pd`, `S.rp`, `S.pp` non-essential sub-tables).
     2. Waits across a dedicated GC tick (`U[2] = 19`, running `collectgarbage()`) before calling `loadScript(..., "bt")` on the incoming page.

---

## 2. Hard Bytecode & SRAM Ceilings (Dual-Gated in CI)

Every Monochrome change must pass **both** gates in `go test ./tools/edgetx/...`:
1. **`TestMonoScriptsFitBoxerRAMBudget`** ([tools/edgetx/lua_regression_test.go](../../tools/edgetx/lua_regression_test.go)) — measures the `luamin`-minified scripts distributed to radios.
2. **`TestLuaRuntimeTestsWithFengari`** ([tools/edgetx/tests/harness.lua](../../tools/edgetx/tests/harness.lua)) — enforces per-file limits on **unminified** `.lua` sources during development tests (`loadScript` returns `"not enough memory"` if exceeded!).

| Metric | `SlapRF.lua` | `SlapRF/m_core.lua` | Any Page (`SlapRF/m*.lua`) | Why This Limit Exists |
| :--- | :--- | :--- | :--- | :--- |
| **Raw source (unminified)** | `<= 16,500 B` | `<= 16,500 B` | **`<= 16,500 B`** | `harness.lua` unminified source guard |
| **Minified source (`luamin`)** | `<= 3,500 B` | `<= 15,500 B` | **`<= 14,000 B`** | FAT32 cluster read + Lua lexer buffer |
| **Unstripped bytecode (`full`)** | `<= 7,500 B` | `<= 26,000 B` | **`<= 21,200 B`** *(practical `<= 20,990 B`)* | `loadScript("bt")` builds full unstripped `Proto` in SRAM before stripping to `.luac` |
| **Stripped bytecode (`strip`)** | `<= 4,200 B` | `<= 14,500 B` | **`<= 12,500 B`** *(practical `<= 11,390 B`)* | Resident `.luac` footprint while running |
| **First-boot precompile peak** | — | `bootFull + full <= 32,000 B` | **`bootFull + full <= 32,000 B`** | First-boot `SlapRF.lua` (unstripped) precompiling each module |
| **Steady-state resident** | — | — | **`routerStrip + strip <= 28,200 B`** | `SlapRF.luac` + `m_core.luac` (`~16.8 KB`) + 1 active page |
| **Steady-state compile peak** | — | — | **`routerStrip + full <= 37,800 B`** | Recompiling a page while `SlapRF.luac` + `m_core.luac` are resident |
| **Instructions per function** | **`<= 512`** | **`<= 512`** | **`<= 512`** | Lua 5.2 `luaM_growaux_` `512 -> 1024` power-of-two `realloc` cliff |

> **Why `512` instructions per function is a hard cliff**: While compiling a function, Lua 5.2 grows `Proto.code` (`4 B`/op) and `Proto.lineinfo` (`4 B`/op) in powers of two (`64 -> 128 -> 256 -> 512 -> 1024`). At instruction `513`, `luaM_growaux_` requests new contiguous `4 KB` arrays while the old arrays are still pinned, spiking peak contiguous SRAM by `~8–12 KB` and crashing fragmented Boxer heaps even when total file size looks small.

---

## 3. Monochrome EdgeTX Runtime & `stdlcd` Hardware Rules

1. **Missing Standard Libraries (`table`, `package`, `os`, `coroutine`, `utf8` are `nil`!)**:
   - Monochrome EdgeTX firmware (`radio/src/thirdparty/Lua/src/linit.c`) compiles out `table`, `os`, `package`, `coroutine`, and `utf8` to save flash.
   - **Never** use `table.insert`, `table.remove`, `table.concat`, `table.sort`, or `os.time`/`os.clock`.
   - Use `t[#t + 1] = v` for append, `t[#t] = nil` or index shifting for removal, `..` / loops for small string joins, and simple insertion sort loops when sorting.
   - `checkProtoGlobals` in `lua_regression_test.go` walks every compiled `OP_GETTABUP _ENV[K]` and `OP_SETTABUP _ENV[K]` instruction and fails CI if any unallowed global is read or mutated.

2. **`io.open` `FIL*` Userdata Has No Method Metatable**:
   - On EdgeTX, `local f = io.open(path, "r")` returns a raw FatFs `FIL*` userdata without `:read` / `:write` / `:close` methods. Indexing `f:read(...)` or `f.close` throws `"attempt to index a userdata value"`.
   - **Always** call `io.read(f, ...)`, `io.write(f, ...)`, and `io.close(f)`.

3. **`stdlcd` `SOLID` (`0xFF = FORCE | ROUND`) vs `FORCE` on `lcd.drawFilledRectangle`**:
   - On Monochrome `stdlcd`, `SOLID` equals `0xFF` (`FORCE | ROUND`), which **shaves 1 pixel off all 4 corners** of `lcd.drawFilledRectangle` (ruining small `2px` scrollbars, `10px` drag handles, and inverted pills!).
   - **Always** pass `FORCE` (`FRC = FORCE or 0`) or `ERASE` (`ERS = ERASE or 0`) to `lcd.drawFilledRectangle`. Reserve `SOLID` / `DOTTED` for `lcd.drawRectangle` and `lcd.drawLine`.

4. **Font Flag Restrictions & Dynamic `LCD_W` (`128` vs `212`)**:
   - Never combine `BOLD` with `TINSIZE` (`"never combine BOLD with TINSIZE"` error in EdgeTX), and keep `BOLD` separate from `SMLSIZE`.
   - Never hardcode `128` for screen width: always compute widths, columns, right-aligned labels, modals, and softkeys from `LCD_W` so `128x64` (Boxer/Pocket/Zorro) and `212x64` (Taranis X9D+) both render edge-to-edge.

---

## 4. Lua Bytecode Surgery Playbook (Squeezing Every Byte)

When adding features to a near-ceiling page (like `m_car.lua`, `mrd_rssi.lua`, `mrd_cfg.lua`, `mpd_laps.lua`, `mb_boot.lua`), apply these seven proven techniques in order of byte impact:

### Technique 1: Pack Module-Private State & Records into 1-Based Integer Tuples (`-1,000` to `-2,000 B`)
- **Why**: Every string field access (`r.enterLvl`, `r.hasSamples`, `mk.scratched`, `{ act = "chart" }`) embeds that string literal into `Proto.k` of **every function** that touches it (`20 keys × ~14 B × 5 functions = ~1,400 B` of duplicated constants!) and allocates `32 B` hash nodes at runtime instead of `16 B` array slots.
- **How**:
  - Keep string keys **only** where another module reads them (e.g., `rd.rssi.confirmed` read by `m_core.lua`).
  - Store module-private state in a single module-level array `local V = {}` (`V[1..16]`), data records as positional tuples (`mk = { px, scr, isHS, ord, lbl }`), and softkey/button registries as bare integer action enums (`bs[i] = 11` instead of `{ act = "chart" }`). Document the index map in a 2-line `-- V: 1=mode, 2=mvPx...` comment (stripped for free by `luamin` and Lua's compiler!).

### Technique 2: Consolidate Function `Proto`s to `6–8` Balanced Functions (`100–480` Instructions Each) (`-300 B` per Removed `Proto`)
- **Why**: Every `local function` emits a separate Lua `Proto` header (`~260–350 B` unstripped debug metadata + upvalue name table + call/return instructions). Having 16 tiny 5-line helpers (`bX`, `lY`, `eR`, `zB`) wastes `~3–4 KB` of `full` bytecode.
- **How**:
  - Inline trivial 1-call/2-call math helpers (`3 + mf(i * W / 51)`) and move one-time state setup directly into `init(opts)` instead of calling an `ensureState()` function on every frame.
  - Conversely, when a single `run()` or `drawUI()` function exceeds **`512` instructions** (e.g. `516` ops), **do not create a new `Proto`** if an existing `50–150`-instruction action dispatcher (`act(code)`) exists—move cohesive action branches (like `EVT_VIRTUAL_EXIT` routing or softkey actions `11..17`) into `act(code)` to balance both functions under `500` instructions with zero new `Proto` overhead.

### Technique 3: Prune Module-Scope Upvalues (`-500` to `-1,200 B` Unstripped)
- **Why**: In unstripped bytecode (`string.dump(fn, false)`), **every captured upvalue** writes a debug name entry (`~10–14 B`) into **every child `Proto`** that captures it. Caching 28 module-top `local` aliases across 10 functions burns `~2.5 KB` of unstripped debug tables, while `luamin` cannot remove upvalue slots!
- **How**:
  - Cache **only** high-frequency primitives used many times across functions (`M, S, lcd, mf, mn, mx, band, bor, bt, ls, rs`, `SML, DOT, FRC, ERS`).
  - Access low-frequency globals (`EVT_VIRTUAL_NEXT`, `EVT_VIRTUAL_PREV`, `EVT_VIRTUAL_ENTER`, `EVT_VIRTUAL_EXIT`, `SOLID`, `CENTER`, `RIGHT`, `INVERS`) directly through `_ENV` (which shares the single `_ENV` upvalue already present on the function!).
  - In near-ceiling files (`> 19.5 KB` unstripped), also use concise `1–2` character local names in source so **unminified** `TestLuaRuntimeTestsWithFengari` (`harness.lua`'s `21,200 B` `fullSz` check) passes alongside `luamin`.

### Technique 4: Zero-Allocation Base-32 ASCII Bitpacks for Pixel Art & Icons (`-4,000+ B` Heap & Bytecode)
- **Why**: Nested row/column Lua tables for `14×14` icons (`13 icons × 14 rows = 195 tables`) consume `> 10 KB` of SRAM and hundreds of `NEWTABLE`/`SETLIST` instructions.
- **How** (see `IC` in [tools/edgetx/SlapRF/m_car.lua](../../tools/edgetx/SlapRF/m_car.lua)):
  - Pack `5` 1-bit pixels per printable ASCII byte (`charCode = 40 + bits5`, avoiding quotes/backslashes) into one flat immutable string (`42` bytes per `14×14` icon = `546` bytes total for all 13 carousel icons, **zero** heap allocations!).
  - Decode on the fly with `sbyte(IC, p) - 40` and `bt(bits, mask)` while drawing directly via `lcd.drawFilledRectangle` / `lcd.drawPoint`.
  - Always generate and verify fixed-length bitpack strings programmatically in Node (`assert(enc.length === 546)`) rather than hand-splicing substrings.

### Technique 5: Generate Repetitive Option Tables in a Loop (`-400` to `-900 B`)
- Instead of literal arrays like `{"OFF","SA","SB","SC","SD","SE","SF","SG","SH","S1","S2","6P1","6P2","6P3","6P4","6P5","6P6","CH5",...}`, build them in a 3-line loop from `"ABCDEFGH"` / `1..16` (see `SW_OPTS` in `mrd_cfg.lua`).

### Technique 6: Hoist Packet-Length Checks & Strip Redundant `or 0` Nil-Coalesces (`-200` to `-400 B`)
- CRSF `0x2D` BFF packets carry `2` address bytes (`0xEA, 0xCE`) + `54` BFF payload bytes = **`56` bytes** (`#d >= 56`).
- Checking `if pg == 0x1B and #d >= 56 then` once at entry guarantees `d[5..56]` are numbers, letting you drop a dozen `d[k] or 0` branches inside bin/marker loops (`~25–35` fewer instructions).
- Likewise, once `bins[1..52]` and `enterLvl` are masked with `band(..., 63)` (`0..63`), never re-clamp them with `mx(0, mn(63, ...))` inside the 51-segment `lcd.drawLine` waveform loop.

### Technique 7: Zero Per-Frame Closures or Ephemeral Metadata Tables
- Never write `function(...) ... end` closures inside `run()` or `drawUI()` (churns the Lua GC every `35 ms` tick!).
- Keep `M.softkeys` (`aB`) and `M.keyModal` (`oM`) callbacks at module scope. Because `M.keyModal(m, ev, cb)` invokes `cb(m, item)` where `m.sel` is `1..N`, pass minimal `{ { lbl = "Move" }, { lbl = "Scratch" }, { lbl = "Delete" } }` items and branch on `m.sel` in `oM(m)` rather than attaching 5 metadata fields per item.

---

## 5. `luamin` Distribution Pipeline & Bytecode Inspection Commands

### How Minification Works in SlapRF
- Source files in `tools/edgetx/` stay readable and maintainable.
- At bundle/deploy time, [tools/edgetx/minify.go](../../tools/edgetx/minify.go) invokes the vendored third-party **`luamin` + `luaparse`** pipeline ([scripts/minify-edgetx-lua.cjs](../../scripts/minify-edgetx-lua.cjs)), preserving leading `-- TNS|...|TNE` EdgeTX Tools headers and caching results by SHA-256 digest.
- Used automatically by:
  - `edgetx.LoadScripts()` / `edgetx.LoadSupportModules()` (`GET /v1/radio/scripts`)
  - `cmd/build-docs` (`docs-site/static/firmware/slaprf-edgetx-lua.json` WebUSB/SD browser loader)
  - `./scripts/deploy-edgetx.sh` (physical SD card push, shrinking the 26 Mono files from `~290 KB` to `~205 KB`)
  - `TestLuaminMinifiedRuntimeSuites` (re-runs all Fengari Lua runtime test suites against the minified code to guarantee 100% behavioral parity).

### Instant Bytecode & Per-Function `Proto` Profiler (Node + Vendored Fengari)
Run this from the repository root whenever tuning a Monochrome script's SRAM / `512`-instruction budget:

```bash
node -e '
global.window = global;
const fengari = require("./cmd/edgetx-sim/assets/vendor/fengari/fengari-web.js");
const { minifyEdgeTXLua } = require("./scripts/minify-edgetx-lua.cjs");
const fs = require("fs");
const { lua, lauxlib, lualib, to_luastring } = fengari;

function inspect(file) {
  const raw = fs.readFileSync(file, "utf8");
  const min = minifyEdgeTXLua(raw);
  for (const [tag, src] of [["raw", raw], ["luamin", min]]) {
    const L = lauxlib.luaL_newstate(); lualib.luaL_openlibs(L);
    const buf = Buffer.from(src, "utf8");
    if (lauxlib.luaL_loadbuffer(L, buf, buf.length, to_luastring("@" + file)) !== 0) {
      throw new Error(fengari.to_jsstring(lua.lua_tolstring(L, -1)));
    }
    const cl = lua.lua_topointer(L, -1);
    let maxOps = 0;
    const walk = (p) => { if (p.code.length > maxOps) maxOps = p.code.length; p.p.forEach(walk); };
    walk(cl.p);
    lua.lua_setglobal(L, to_luastring("_FN"));
    lauxlib.luaL_dostring(L, to_luastring("_F=#string.dump(_FN,false);_S=#string.dump(_FN,true)"));
    lua.lua_getglobal(L, to_luastring("_F")); const full = lua.lua_tointeger(L, -1); lua.lua_pop(L, 1);
    lua.lua_getglobal(L, to_luastring("_S")); const strip = lua.lua_tointeger(L, -1); lua.lua_pop(L, 1);
    console.log(`${file} [${tag}]: src=${buf.length}B full=${full}B (<=20990) strip=${strip}B (<=11390) maxOps=${maxOps} (<=512)`);
    if (tag === "raw") {
      cl.p.p.forEach(p => console.log(`  L${p.linedefined}..${p.lastlinedefined}: ops=${p.code.length} k=${p.k.length} upvals=${p.upvalues.length} locals=${p.locvars.length}`));
    }
  }
}
inspect(process.argv[1]);
' tools/edgetx/SlapRF/mrd_rssi.lua
```

### Mandatory Verification Command After Any Monochrome Edit
```bash
ulimit -n 4096 && go test -count=1 ./tools/edgetx/...
```
(Runs Fengari syntax checks, static AST/opcode guards, `TestMonoScriptsFitBoxerRAMBudget`, unminified `TestLuaRuntimeTestsWithFengari`, and minified `TestLuaminMinifiedRuntimeSuites` in ~14 seconds.)
