# SlapRF Link Architecture

**SlapRF Link** is SlapRF's unified EdgeTX radio application that turns any ExpressLRS-equipped FPV handset (Color `480×272` touch radios like RadioMaster TX16S/TX15 and Monochrome `128×64` / `212×64` radios like Boxer/Zorro/TX12/X9D) into a live **Race Director**, **Practice Director**, **Race Pilot**, and **Practice Pilot** controller — completely synchronized with the SlapRF server and web app.

For the exact byte-level CRSF framing, page layouts, and command opcodes, see **[`docs/radio-crsf-protocol.md`](radio-crsf-protocol.md)**.

---

## 1. End-to-End System Topology

Every action taken on a radio flows through five layers and lands in the **exact same `Engine` and `Store`** that power the SlapRF Web App and MCP server. There is no duplicate race/practice business logic for radios.

```mermaid
flowchart LR
    subgraph Handset["1. EdgeTX Handset (Lua 5.2)"]
        Shell["SlapRF.lua<br/>(Thin Hot-Loader)"]
        Mods["boot / rd / pd / rp / pp<br/>({color,mono}.lua) + ui_*"]
        Shell --> Mods
    end

    subgraph ELRS["2. Internal ELRS TX"]
        TXMCU["ELRS TX MCU<br/>CRSF 0x2D Passthrough<br/>+ MSPv2 VTX Sync"]
        BP["SlapRF Radio Link Backpack<br/>(ESP8285 / ESP32)<br/>Wi-Fi STA/AP + mDNS + RAM Cache"]
        TXMCU <-->|"UART 460800 bps<br/>CRSF / MSPv2"| BP
    end

    subgraph Server["3. SlapRF Go Server (:8090)"]
        BFF["Radio Binary BFF<br/>GET /v1/radio/frame<br/>POST /v1/radio:frame"]
        Mux["Internal HTTP API Mux<br/>(/v1/race, /v1/practice, /v1/pilots)"]
        Eng["Timing Engine & SQLite Store"]
        WS["WebSocket Hub<br/>/ws/events & /ws/telemetry"]
        BFF <--> Mux
        Mux <--> Eng
        Eng --> WS
    end

    subgraph Web["4. SlapRF Web App / Mobile"]
        UI["Browser UI<br/>(Desktop / Tablet / Phone)"]
    end

    Mods <-->|"crossfireTelemetryPush/Pop<br/>(CRSF 0x2D, <= 64 B)"| TXMCU
    BP <-->|"2.4 GHz Wi-Fi<br/>HTTP 54-byte Binary"| BFF
    WS <-->|"Real-time JSON Events"| UI
```

### How Radio ↔ Web App Synchronization Works

```mermaid
sequenceDiagram
    participant Radio as EdgeTX Lua (SlapRF Link)
    participant BP as TX Backpack (ESP8285/32)
    participant BFF as Go Radio BFF (/v1/radio)
    participant Eng as Engine & SQLite Store
    participant Web as SlapRF Web App

    Note over Radio,Web: Example 1: Pilot claims channel R4 on radio
    Radio->>BP: CRSF 0x2D [53 12 seq 0x47 0x14 0x00]
    BP->>BFF: POST /v1/radio:frame (X-SlapRF-UID)
    BFF->>Eng: Internal API dispatch (update practice pilot channel)
    Eng-->>Web: WebSocket broadcast (practice_state updated)
    Eng-->>BFF: Updated snapshot
    BFF-->>BP: 54-byte Page 0x15 (with ackSeq = seq)
    BP-->>Radio: CRSF 0x2D [EA CE 53 15 ...]
    Note over Radio: Instant optimistic UI confirmed by ackSeq

    Note over Radio,Web: Example 2: Director starts heat in Web App
    Web->>Eng: POST /v1/race/sessions/current/heats/current:start
    Eng-->>Web: WebSocket broadcast (heat_started)
    Radio->>BP: CRSF 0x2D CMD_POLL (0x01) with 1s Heartbeat bit (0x40)
    BP->>BFF: GET /v1/radio/frame?p=17&o=64 (cache bypassed)
    BFF->>Eng: Read live RaceSnapshot()
    BFF-->>BP: 54-byte Page 0x17 (alert = UP NOW, clock running)
    BP-->>Radio: CRSF 0x2D [EA CE 53 17 ...]
    Note over Radio: Audio + haptic alert, live heat clock synced
```

---

## 2. Layer-by-Layer Architecture

### Layer 1: EdgeTX Lua 5.2 Application (`tools/edgetx/`)

EdgeTX handsets have strict runtime constraints:
- **Lua 5.2 VM** on STM32 microcontrollers with limited RAM (as low as ~40–80 KB free on monochrome radios) and a hard **200-local-variable-per-chunk** limit.
- **STM32 `WDG_DURATION = 500 ms` Watchdog**: on EdgeTX 2.10/2.11 Color LCD (`StandaloneLuaWindow`), every `lcd.drawFilledRectangle` invokes LVGL `lv_canvas_draw_rect` (`init_fake_disp` + `malloc` + `free`). Exceeding ~170 LVGL calls in a single `run()` frame trips EdgeTX Emergency Mode.

To stay well inside these limits, SlapRF Link uses a **thin hot-loader + modular screen architecture**:

| File | Role |
| :--- | :--- |
| [`tools/edgetx/SlapRF.lua`](../tools/edgetx/SlapRF.lua) | Entry-point tool shell. Detects screen type (`IS_COLOR = lcd.RGB ~= nil and LCD_W >= 320`), loads shared primitives (`ui_prim.lua`, `ui_net.lua`), boots `boot_{color,mono}.lua`, and hot-swaps active role modules (`rd`, `pd`, `rp`, `pp`) while running `collectgarbage("collect")` between transitions. |
| `SlapRF/boot_{color,mono}.lua` | Startup splash, offline Wi-Fi/server discovery, **Fast Re-Entry** card (1-tap resume into last role/event), identity pairing, and event/session picker. |
| `SlapRF/rd_{color,mono}.lua` | **Race Director**: Track rules & gate order, Live Signals oscilloscope, Pilots roster, Heat Run & Marshal, Schedule, Heat Review & RSSI Waveform Editor, Profile/Role switch. |
| `SlapRF/pd_{color,mono}.lua` | **Practice Director**: Track rules, Live Signals, Pilots & multi-band channels, Session Run/Auto-Pack, Laps review, Profile/Role switch. |
| `SlapRF/rp_{color,mono}.lua` | **Race Pilot**: My Race alerts (`UP NOW` / `ON DECK`), `I'M READY` / ZippyQ board self-seating, Standings & Cutline, VTX Sync, Profile. |
| `SlapRF/pp_{color,mono}.lua` | **Practice Pilot**: My Practice (`LAST LAP`, recent 3 laps, `PB`, `BEST 3-CONSEC`, `AVG LAP`), 6-band non-overlapping `Channels` chooser, unlimited-scroll tabular `Laps` (with sector splits, zigzag pack breaks, direct scratch/delete, `CLEAR ALL`), Profile. |
| `SlapRF/ui_prim.lua` | Shared **0-LVGL-op** drawing primitives (`drawBox` using only 2 rect fills + direct-RAM `lcd.drawPoint` rounded corners, 16×16 action icons, 6-band VTX frequency tables & stable slot merger, pixel-width clipping, `vcenter`). |
| `SlapRF/ui_net.lua` | Shared Wi-Fi manager, on-screen QWERTY keyboard, splash screen, offline modal, and jog-wheel `cycleWheel` focus engine. |
| `SlapRF/ui_sig.lua` | Shared Live Signals oscilloscope module (60-bin scrolling waveform, chronological pass-to-pass jumping, Enter/Exit jog-wheel drag handles, multi-hardware scale support for SlapRF dBm, RotorHazard/FPVGate numeric, and LapRF peak). |

Key Lua UI engineering invariants:
- **LVGL Budget**: `<= 135` LVGL ops/frame (enforced by `cmd/edgetx-sim` watchdog). Waveforms, icons, chevrons, and zigzag break dividers render via `lcd.drawPoint` (0 LVGL ops).
- **Idle Redraw Gating**: Color apps skip redrawing when `event == 0`, `not uiDirty`, and `< 200 ms` since the last frame.
- **Navigation Stack (`navStack`)**: Cross-page shortcuts (e.g. `My Practice → PICK CHANNEL → Channels`) push onto `navStack` so pressing `RTN` pops back to the caller rather than jumping to the root menu.
- **Optimistic Local Updates**: Channel claims, pit releases, and lap scratches update local state immediately for snappy UX and reconcile cleanly once `ackSeq` returns from the server.

---

### Layer 2: Internal ELRS TX Module & SlapRF Radio Link Backpack (`firmware/slaprf_radio_link_backpack/`)

EdgeTX handsets have no Wi-Fi radio of their own. Instead, SlapRF leverages the **ESP8285 / ESP32 TX Backpack** already built into ExpressLRS TX modules:

1. **CRSF Passthrough**: EdgeTX Lua calls `crossfireTelemetryPush(0x2D, { 0xCE, 0xEA, 'S', 0x12, ... })`. The ELRS TX MCU sees destination `0xCE` (`CRSF_ADDRESS_CRSF_TRANSMITTER` / Backpack) and forwards the extended frame verbatim over internal UART (`460800 bps`) to the Backpack.
2. **Offline On-Chip Pages (`0x0E`, `0x0F`, `0x10`)**: Before Wi-Fi is even connected, the Backpack handles local link status (`0x10`), 2.4 GHz Wi-Fi AP scanning & 5-profile MRU EEPROM management (`0x0F`, `SRB2`), and saved-password recall (`0x0E`) directly on-chip — so pilots can join a venue Wi-Fi network from the radio screen without a laptop.
3. **Server Discovery**: Once connected in Wi-Fi STA mode (or falling back to `SlapRF-Field` / `SlapRF-Radio-Link` AP), the Backpack discovers the SlapRF server via **mDNS** (`_slaprf._tcp.local`, port `8090`), or uses a manually entered server IP (`CMD_BP_SET_SERVER_IP = 0x08`) persisted in EEPROM.
4. **HTTP Bridging & RAM Frame Cache**:
   - On `CMD_POLL (0x01)`, the Backpack checks its RAM cache for `(pageId, offset)`. To prevent stale reads while keeping UART responsive, EdgeTX Lua toggles **bit 6 (`0x40`, Heartbeat bit)** on `offset` every `1.0 s` (or `0.55 s` while discovering), forcing the Backpack to execute a live `GET /v1/radio/frame?p=<hex>&o=<dec>` HTTP round-trip.
   - On any action opcode (`>= 0x10`), the Backpack immediately executes `POST /v1/radio:frame` with header `X-SlapRF-UID: <12-hex-elrs-uid>` (and optional Basic Auth) and pushes the 54-byte HTTP response directly back over CRSF `0x2D` to the handset.
5. **ExpressLRS VTX Sync (`MSPv2 0x0059`)**: When a pilot's downlink page increments `vtxPushSeq` (or the pilot taps `SYNC VTX`), the Backpack sends `MSP_SET_VTX_CONFIG (0x0059)` over UART/ESP-NOW to tune the pilot's VTX and goggles automatically.

---

### Layer 3: Go Binary BFF (`internal/api/radio_bff_handlers.go`)

The Go server exposes two ultra-lightweight endpoints specifically for radios:
- `GET /v1/radio/frame?p=<hex>&o=<dec>` — builds and returns the exact **54-byte** binary page for the requesting radio (`X-SlapRF-UID`). Also supports `?format=json` for diagnostics.
- `POST /v1/radio:frame` — accepts raw binary (`53 12 seq cmd arg0 arg1 [extra...]`) or JSON/hex (for tests/debugging), executes the command, and immediately returns the updated 54-byte binary page (or `Page 0x1E` error modal if rejected).

Key BFF behaviors:
- **Identity Binding (`X-SlapRF-UID`)**: Every radio sends its 6-byte ExpressLRS UID as 12 hex characters. The BFF resolves this UID to a `Pilot` slot in the workspace. Unpaired radios automatically receive `Page 0x1A` (`PAGE_CLAIM_UID`) so the pilot can claim or create their callsign in one tap.
- **Zero Business-Logic Duplication**: Action handlers dispatch through `s.internalRadioMux()` (the exact same `http.ServeMux` routes used by the Web UI) and `Engine` methods, guaranteeing identical validation, rule enforcement, bracket progression, and WebSocket event broadcasts.
- **Idempotency & Sequence Deduplication**: Per-client `radioLastExecByID[uid]` ensures retransmitted CRSF commands with the same `seq` (`1..250`) are never executed twice (e.g., `+1 Lap` or `Seal Pack` won't double-fire on a flaky Wi-Fi retry).
- **Per-Client Stateful Cursors**: Tracks per-radio pagination/filter state (`radioHistBaseByID`, `radioClaimFilter`, `radioRosterFilter`, `radioRaceQueueFilter`, `radioReviewHeatByID`) so multiple directors and pilots can browse independently without interfering with each other.
- **Shared-Channel Arm Attribution**: Bit 5 (`0x20`) on Pilot `CMD_POLL` offsets and instant `0x4C` (`PILOT_ARM_STATE`) frames report each pilot's live `CH5` arm switch state, allowing multiple Practice pilots to share a single VTX frequency safely with automatic lap attribution and mid-air VTX sync lockout.

---

### Layer 4: Local Development Simulator & Automated Tests

- **EdgeTX Lua Studio (`cmd/edgetx-sim`)**: Runs the real Lua scripts unmodified inside a browser **Fengari** Lua 5.3 VM, projects `hitboxes()` as clickable DOM overlays over `<canvas>`, simulates the Backpack's offline `0x0E`/`0x0F`/`0x10` pages, and proxies `/v1/radio/frame` and `/v1/radio:frame` straight to a live SlapRF server (`:8090`). Supports dual-handset (`TX16S` + `Boxer`) and split-screen live Web App side-by-side views.
- **Automated Regression Tests (`tools/edgetx/`)**:
  - `go test -v ./tools/edgetx/...` runs Fengari syntax & 200-local checks, static guards (forward-reference detector, modal style uniformity, opcode checks), and standalone Lua test files under [`tools/edgetx/tests/*_test.lua`](../tools/edgetx/tests/) with a mocked EdgeTX host (`harness.lua`).
  - `go test -v ./internal/api -run TestRadio` verifies Go BFF binary packing, opcodes, and multi-pilot isolation.

---

## 3. Related Documentation

- **[`docs/radio-crsf-protocol.md`](radio-crsf-protocol.md)** — Complete CRSF `0x2D` framing, 54-byte page byte maps (`0x0E..0x1F`), and command opcode reference (`0x01..0x51`).
- **[`docs/ARCHITECTURE.md`](ARCHITECTURE.md)** — Overall SlapRF server, ESP32-C5 hub/spoke RF timing, DSP crossing detector, and web app architecture.
- **[`docs/DEVELOPER.md`](DEVELOPER.md)** — Local build, devserver, and test suite setup.
