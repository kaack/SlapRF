# SlapRF Radio CRSF Binary Wire Protocol

This document specifies the exact binary wire protocol exchanged between **EdgeTX Lua (`SlapRF Link`)**, the **SlapRF Radio Link TX Backpack (`ESP8285`/`ESP32`)**, and the **SlapRF Go Server Binary BFF (`/v1/radio/frame`, `/v1/radio:frame`)**.

For the high-level system architecture and how radio actions synchronize with the web app, see **[`docs/slaprf-link-architecture.md`](slaprf-link-architecture.md)**.

---

## 1. CRSF `0x2D` Physical & Link Framing

EdgeTX exposes Crossfire telemetry to Lua scripts via `crossfireTelemetryPush(cmd, data)` and `crossfireTelemetryPop()`. All SlapRF traffic uses **CRSF Extended Frame Type `0x2D` (`CRSF_FRAMETYPE_PARAMETER_WRITE`)**.

### Wire Layout (Max 64 Bytes)

```text
Byte:   [0]     [1]     [2]      [3]       [4]       [5 .. 5+N-1]          [5+N]
Field:  Sync/   Frame   Type     ExtDest   ExtOrig   SlapRF Payload (N)    CRC8
        Addr    Len     0x2D     0xCE/0xEA 0xEA/0xCE (max 56 B; std 54 B)  DVB-S2
```

- **Addresses**:
  - `0xEA` (`RADIO_ADDR`): EdgeTX Handset / Lua script.
  - `0xCE` (`BP_ADDR`): ExpressLRS TX Backpack (`SlapRF-Link 1.1+`).
- **Frame Limit**: CRSF caps total frame size at `64` bytes → maximum extended payload is `56` bytes. SlapRF standardizes all server downlink pages at **`54` bytes** (`RadioDirectorFrameLen = 54`).
- **Lua 1-Based Array Offset Mapping**:
  - `crossfireTelemetryPop()` strips the outer CRSF sync, length, type, and CRC bytes, returning `(0x2D, d)` where:
    - `d[1]` = `0xEA` (ExtDest)
    - `d[2]` = `0xCE` (ExtOrig)
    - `d[3]` = **`pkt[0]`** (`0x53` `'S'` magic)
    - `d[4]` = **`pkt[1]`** (`pageId`)
    - `d[5..56]` = **`pkt[2..53]`** (52 payload bytes)
  - Rule of thumb: **`Lua d[k] == Go pkt[k - 3]`** (for `k >= 3`).

---

## 2. End-to-End CRSF ↔ HTTP Packet Flow

```mermaid
sequenceDiagram
    participant Lua as EdgeTX Lua (0xEA)
    participant ELRS as ELRS TX MCU
    participant BP as TX Backpack (0xCE)
    participant Go as Go BFF (:8090)

    Note over Lua,Go: 1. Polling a 54-byte Downlink Page
    Lua->>ELRS: push(0x2D, [CE EA 53 12 00 01 pageId pollOffset])
    ELRS->>BP: UART 460800 bps CRSF 0x2D
    alt pageId in {0x0E, 0x0F, 0x10} (Local Backpack Page)
        BP-->>ELRS: Local 54B/30B CRSF 0x2D reply (no Wi-Fi required)
    else Server Page (0x11..0x1F)
        alt Cache miss OR pollOffset changed (e.g. 0x40 Heartbeat toggled)
            BP->>Go: GET /v1/radio/frame?p=<hex>&o=<dec><br/>Header: X-SlapRF-UID: <12-hex>
            Go-->>BP: 200 OK (54 bytes raw binary)
        end
        BP-->>ELRS: CRSF 0x2D [EA CE <54 bytes>]
    end
    ELRS-->>Lua: pop() -> (0x2D, d[1..56])

    Note over Lua,Go: 2. Sending an Action Command
    Lua->>ELRS: push(0x2D, [CE EA 53 12 seq cmd arg0 arg1 extra...])
    ELRS->>BP: UART 460800 bps CRSF 0x2D
    alt cmd in {0x02..0x0B} (Local Backpack Command)
        BP-->>ELRS: Handled on-chip; echoes bpAckSeq on Page 0x0F/0x10
    else Server Command (0x10..0x51)
        BP->>Go: POST /v1/radio:frame (raw binary body)<br/>Header: X-SlapRF-UID: <12-hex>
        Go-->>BP: 200 OK (updated 54B page with ackSeq=seq, or Page 0x1E Error)
        BP-->>ELRS: CRSF 0x2D [EA CE <54 bytes>]
    end
    ELRS-->>Lua: pop() -> handleAck(ackSeq) clears txRetry
```

### HTTP Transport Contract

| Endpoint | Method | Headers | Query / Body | Response |
| :--- | :--- | :--- | :--- | :--- |
| `/v1/radio/frame` | `GET` | `X-SlapRF-UID: <12-hex>` (or `?uid=`), optional `Authorization: Basic ...` | `?p=<hexPageId>&o=<decOffset>` (optional `&format=json`) | `54` bytes `application/octet-stream` (`pkt[0]='S'`, `pkt[1]=pageId`) |
| `/v1/radio:frame` | `POST` | `X-SlapRF-UID: <12-hex>`, optional `Authorization` | Raw binary `[53 12 seq cmd arg0 arg1 extra...]` (or JSON `RadioDirectorActionRequest`) | `54` bytes `application/octet-stream` (updated page or `Page 0x1E` error) |

---

## 3. Uplink Frame Format, Sequencing & Poll Control Bits

### Uplink Command Frame (`0x53 0x12`)

```text
Lua pkt[]:  [1]=0xCE  [2]=0xEA  [3]=0x53  [4]=0x12  [5]=seq  [6]=cmd  [7]=arg0  [8]=arg1  [9..56]=extra ASCII (0..48 B)
HTTP body:  [0]=0x53  [1]=0x12  [2]=seq   [3]=cmd   [4]=arg0 [5]=arg1 [6..53]=extra ASCII (0..48 B)
```

- **`seq` (`1..250`, `0` for `CMD_POLL`)**: Monotonically incremented per action command (`nextSeq = (nextSeq % 250) + 1`).
- **Idempotency / Deduplication**: Go stores `radioLastExecByID[uid]`. If the same non-zero `seq` arrives again due to a retry, Go skips re-executing the mutation and returns the latest state (or cached `Page 0x1E` error) with `ackSeq == seq`.
- **Reliable Retry (`txRetry` / `bpTxRetry`)**: Lua retries unacknowledged commands up to `5` times (`~320 ms` interval; `20 ms` backoff if CRSF TX buffer is busy). Receiving any downlink page with `ackSeq == txRetry.seq` clears `txRetry`.
- **Error Modal (`Page 0x1E`)**: If a command fails validation or hits a rule conflict, Go returns `Page 0x1E` (`54` bytes) carrying `errSeq`, `severity` (`1`=Warning, `2`=Error), HTTP status, `ackSeq`, 12-char title, and 35-char detail.

### `CMD_POLL (0x01)` Offset Bitfield (`arg1`)

When polling a server page (`cmd = 0x01`, `arg0 = pageId`), `arg1` encodes both scroll/sub-page selection and two out-of-band link flags:

| Bit(s) | Mask | Constant | Purpose |
| :--- | :--- | :--- | :--- |
| `7` | `0x80` | Sub-page / Extended Mode | Selects secondary page views (e.g., `0x11` Marshal RSSI waveform, `0x12` scrollable schedule, `0x15` multi-band channel grid, `0x16` scrollable 8-lap history, `0x1C` event directory). |
| `6` | `0x40` | `radioHeartbeatOffBit` | Toggled by Lua every `1.0 s` (`0.55 s` while discovering) so the Backpack's `(page, offset)` cache misses and performs a live HTTP `GET`. Stripped by Go before decoding `offset`. |
| `5` | `0x20` | `radioArmedOffBit` | On Pilot pages (`0x15..0x1A`), mirrors live ExpressLRS `CH5` arm switch (`getValue("ch5") > 150`) for shared-channel Practice lap attribution and mid-air VTX blast protection. Stripped by Go before decoding `offset`. |
| `4..0` | `0x1F` | Base Offset (`0..31`) | Scroll index, companion sub-page selector, or solo-pilot selector. |

---

## 4. Local Backpack Pages & Commands (Offline, On-Chip)

Handled directly by `firmware/slaprf_radio_link_backpack` (and simulated by `cmd/edgetx-sim`) with zero Wi-Fi/HTTP dependency.

### Local Downlink Pages

| Page ID | Length | Key Byte Layout (`pkt[0]='S'`, `pkt[1]=pageId`) |
| :--- | :--- | :--- |
| `0x0E` | `54 B` | `PAGE_BP_WIFI_PASS`: `pkt[2]=bpAckSeq`, `pkt[3]=len (0..48)`, `pkt[4..51]=saved Wi-Fi password ASCII` (returned on `0x09`). |
| `0x0F` | `54 B` | `PAGE_BP_WIFI_SCAN`: `pkt[2]=wifiState`, `pkt[3]=flags (bit0:serverKnown, bit1:scanning, bit2:savedView, bit3:connecting, bit6:atomicJoin)`, `pkt[4]=bpAckSeq`, `pkt[5]=offset`, `pkt[6]=totalItems`, `pkt[7]=savedCount`, `pkt[8..29]=row0[22]`, `pkt[30..51]=row1[22]`, `pkt[52..53]=ip2..ip3`. Each 22-byte row: `(netFlags, rssiAbsDbm, ssid[20])`. |
| `0x10` | `36 B` | `PAGE_BP_LINK`: `pkt[2]=wifiState (0=joining, 1=STA, 2=AP, 3=authFail)`, `pkt[3]=rssiAbsDbm`, `pkt[4..7]=bpIp[4]`, `pkt[8]=bpFlags`, `pkt[9]=bpAckSeq`, `pkt[10]=savedCount`, `pkt[11]=scanCount`, `pkt[12..29]=activeSsid[18]`, `pkt[30..33]=serverIp[4]`, `pkt[34..35]=uint16 LE serverPort`. |

### Local Backpack Uplink Commands (`0x02..0x0B`)

| Cmd | Name | Arguments / Extra | Behavior |
| :--- | :--- | :--- | :--- |
| `0x02` | `CMD_BP_WIFI_SCAN` | `arg0`: `0`=rescan 2.4 GHz APs, `1`=toggle saved profiles view | Starts async Wi-Fi scan or switches `0x0F` view. |
| `0x03` | `CMD_BP_WIFI_JOIN_IDX` | `arg0`=list index, `arg1`=1 reuse saved pass, `extra`=ASCII pass | Connects to scanned/saved network and persists to MRU EEPROM (`SRB2`). |
| `0x04` | `CMD_BP_WIFI_SET_SSID` | `extra`=ASCII SSID | Stages hidden/manual SSID for `0x05`. |
| `0x05` | `CMD_BP_WIFI_JOIN_MAN` | `extra`=ASCII password | Joins staged manual SSID. |
| `0x06` | `CMD_BP_WIFI_FORGET` | `arg0`=saved profile index | Removes profile from EEPROM. |
| `0x07` | `CMD_BP_SET_AUTH` | `extra`=Base64 `user:pass` | Sets HTTP Basic Auth header for protected SlapRF servers. |
| `0x08` | `CMD_BP_SET_SERVER_IP` | `extra`=ASCII `ip[:port]` (empty resets to mDNS) | Overrides mDNS server discovery with explicit host/IP. |
| `0x09` | `CMD_BP_WIFI_GET_PASS` | `arg0`=saved profile index | Returns saved password in `Page 0x0E`. |
| `0x0A` | `CMD_BP_TRACE` | `extra`=ASCII diagnostic line | Appends to Backpack 16-entry ring trace buffer. |
| `0x0B` | `CMD_BP_WIFI_JOIN_DIRECT` | `extra`=ASCII `ssid\0pass` | Atomic single-frame join (`atomicJoin` capability bit `0x40`). |

---

## 5. Server Downlink `54`-Byte Pages (`0x11..0x1F`)

Every server downlink page starts with `pkt[0] = 0x53 ('S')` and `pkt[1] = pageId`. All multi-byte integers are **little-endian**.

| Page ID | Constant | Consumer | Sub-Pages / Offset Modes & Binary Payload Summary |
| :--- | :--- | :--- | :--- |
| `0x11` | `PAGE_RACE_RUN` | `rd_*` | **Default (`o=0`)**: `pkt[2]=flags`, `pkt[3]=(isOpenQual<<3)\|phase(0..7)`, `pkt[4..5]=14-bit clockSec \| (raceLifecycle<<14)`, `pkt[6]=ackSeq`, `pkt[7]=targetLaps`, `pkt[8..15]=heatLabel[8]`, `pkt[16..51]=4×9B seats (name[5], bandCh\|readyBit, finBit\|laps, uint16 code)`, `pkt[52]=heatIdx`, `pkt[53]=heatTotal`.<br/>**`o=1` / `o=2`**: Track Rules & Gate Order sub-pages.<br/>**`o=0x18..0x1C`**: Live Signals (`Page 0x1F`) for All (`0x18`) or Solo seat `0..3` (`0x19..0x1C`).<br/>**`o & 0x80`**: Marshal 52-bin RSSI Waveform (`Page 0x1B` zero-reflash alias). |
| `0x12` | `PAGE_RACE_HEATS` | `rd_*` | **Default**: Current + On-Deck heat 4-seat previews.<br/>**`o & 0x80` (`pairIdx=o&0x1F`)**: Scrollable schedule (2 heats/frame, up to 64 heats) or full 4-seat heat detail (`Page 0x1D`). |
| `0x13` | `PAGE_PRAC_LIVE` | `pd_*` | **Default**: Session running/paused/auto-pack flags, `packNum`, `quietSec`, `clockSec`, `ackSeq`, `totalLaps`, `rbMask`, 4 active pilots.<br/>**`o=0x18..0x1C`**: Live Signals (`Page 0x1F`) for All or Solo pilot `0..3`.<br/>**`o=0x1F` / `0x11..0x17`**: Track Rules & per-gate overrides (`All` or gate `1..7`). |
| `0x14` | `PAGE_PRAC_LAPS` | `pd_*` | Track timing rules (`minLapSec`, `rfSensPct`), `ackSeq`, `lapCount`, paginated recent laps (`uint16 lapId`, `callsign[5]`, `bandCh`, `scratchBit\|lapNum`, `uint16 cs`). |
| `0x15` | `PAGE_PRAC_PILOT_MAIN` | `pp_*` | **Default (`o=0`)**: Pilot `flags`, `slot`, `bandCh`, `vtxPushSeq`, `ackSeq`, `packNum`, `name[7]`, `laps`, `lastCs`, `pbCs`, `best3Cs`, plus 8×4B RaceBand channel slots.<br/>**`o=2` (`pkt[3]=0xFE`)**: Pilot Profile with hashed 6-byte ELRS Goggles & Radio UIDs.<br/>**`o=3` (`pkt[3]=0xFD`)**: Active Practice session summary (Confirm Practice step).<br/>**`o=4` (`pkt[22]=0xFD`)**: Extended My Practice card (`avgCs` + last 3 laps `{uint16 num, uint16 cs}`).<br/>**`o & 0x80`**: Multi-band 8-cell channel occupancy (`viewBand` in bits `1..3`) alternating with companion **`0xFF`** full 6-char owner callsigns (`bit 0`). |
| `0x16` | `PAGE_PRAC_PILOT_HIST` | `pp_*` | **Scrollable Laps (`o & 0x80`, `relStart = o & 0x1F`)**: `pkt[2] = 0x80 \| ((tot>>8)&7)<<4 \| (cnt&0x0F)` (11-bit total `0..2047`), `pkt[3]=ackSeq`, `pkt[4]=tot&0xFF`, `pkt[5]=relStart`, `pkt[6..53]=8×6B laps` (`idLo`, `idHi`, `numLo`, `scratched\|(pb<<1)\|(numHi<<2)` [14-bit lap number `0..16,383`], `csLo`, `csHi`).<br/>**Splits & Breaks Companion (`o = 1..31`, `pkt[2] = 0xFE`)**: `pkt[3]=ackSeq`, `pkt[4]=(maxSectors&7)\|((pbIdx12>>8)&0x0F)<<4`, `pkt[5]=relOff`, `pkt[6..45]=5×4×2B sector splits` (`14-bit cs \| (2-bit F1 badge<<14)`), `pkt[46..47]=pbCs`, `pkt[48]=pbIdx12&0xFF`, `pkt[49..53]=5 per-row break durations` (`1..240`=exact sec, `241..255`=`240+(c-240)*60`s). |
| `0x17` | `PAGE_RACE_PILOT_MAIN` | `rp_*` | Pilot `slot`, `bandCh`, `seated`/`ready`/`alert` (`0=None, 1=OnDeck, 2=UpNow, 3=VtxPush, 4=EStop`), `callsign[6]`, `awayHeats`, `heatLabel[8]`, `rank`/`totalPilots`, `metricCs`, `pbCs`, `lastCs`, `freqMhz`, `vtxPushSeq`, `laps`/`targetLaps`, `cutline`, `clockSec`. |
| `0x18` | `PAGE_RACE_PILOT_BOARD` | `rp_*` | ZippyQ / Open Qualifier 3×4 heat matrix (`o=boardOffset`): 3 pack columns × 4 channel rows (`0=+JOIN, 1=YOU, 2=CLOSED`, or 3-char callsign), `packNums[3]`, `rowCh[4]`, `nowCol`. |
| `0x19` | `PAGE_RACE_PILOT_STATS` | `rp_*` | Top 5 standings window (always pinning requesting pilot if outside top 4): `isMeBit\|rank`, `callsign[4]`, `uint16 metricCs`, `uint16 pbCs`. |
| `0x1A` | `PAGE_CLAIM_UID` | `*_pilot` / `boot_*` | Unpaired pilot directory (`o=offset`): `claimCount`, `respOff`, `totalPilots`, `ackSeq`, 5×9B entries (`slot`, `hasElrs\|bandCh`, `name[7]`). |
| `0x1B` | `PAGE_RACE_MARSHAL_RSSI` | `rd_*` | Single-seat Marshal RSSI waveform: `seatFlags`, `ackSeq`, `enterLevel`, `seatLaps`, `uint16 seatCode`, `spanSec`, 5 crossing peak pins, `(firstValidLap<<4)\|firstOrdinal`, and `52×6-bit` (`-98..-35 dBm`) RSSI bins (`39 B`). |
| `0x1C` | `PAGE_DIR_SESSIONS` | `boot_*` / `rd_*` / `pd_*` | Active event/session summary & paginated Race/Practice directory for Fast Re-Entry and Event Picker. |
| `0x1D` | `PAGE_RACE_DIR_HEAT_FULL` | `rd_color` | Full 9-char callsign 4-seat single-heat card for Race Director Color review/schedule. |
| `0x1E` | `PAGE_ERROR` | All apps | `pkt[2]=errSeq (1..250)`, `pkt[3]=severity (1=Warn, 2=Err)`, `pkt[4..5]=uint16 httpStatus`, `pkt[6]=ackSeq`, `pkt[7..18]=title[12]`, `pkt[19..53]=detail[35]`. |
| `0x1F` | `PAGE_LIVE_SIGNALS` | `ui_sig.lua` | Start/Finish gate live 10 Hz oscilloscope: `pkt[2]=ackSeq`, `pkt[3]=flags (bit7:isRace, bit6:scaleHi, bit5:scaleLo, bit4:hasCrossings, bit3:armed, bits0..2:pilotCount)`, `pkt[4]=activeGateId`, `pkt[5..6]=frameSeq`, `pkt[7]=enterEnc`, `pkt[8]=exitEnc`, `pkt[9]=peakEnc`, `pkt[10..17]=4×(slot, bandCh)`, `pkt[18..50]=33B` packed RSSI samples, `pkt[51..52]=crossing marker bins`, `pkt[53]=customThreshMask`. Supports 3 hardware scales: `0`=SlapRF dBm (`-98..-35`), `1`=RotorHazard/FPVGate numeric (`0..255`), `2`=LapRF peak (Enter-only). |

---

## 6. Server Uplink Command Opcodes (`0x10..0x51`)

### Race Director (`0x10..0x1F`, `0x36..0x39`)

| Cmd | Name | Arguments / Extra |
| :--- | :--- | :--- |
| `0x10` | `RACE_START_OR_RESUME` | Starts or resumes current heat. |
| `0x11` | `RACE_STOP` | Stops current heat normally. |
| `0x12` | `RACE_ESTOP` | Emergency stops active heat (`alert = E-STOP`). |
| `0x13` | `RACE_RESTART` | Resets & restarts current heat. |
| `0x14` | `RACE_CONFIRM_NEXT` | Confirms heat results and advances to next heat. |
| `0x15` / `0x16` | `RACE_PREV_HEAT` / `RACE_NEXT_HEAT` | Previous/next heat, or direct 1-based heat index (`cmd=0x16, arg0>=1`; `arg1=1` unstages). |
| `0x17` | `RACE_TOGGLE_DNF` | `arg0` = seat `1..4`. |
| `0x18` | `RACE_PAUSE` | Pauses current heat clock. |
| `0x19` | `RACE_ALERT_AND_PUSH_VTX` | `arg0`: `0`=alert + push VTX current/on-deck, `1`=buzz on-deck only. |
| `0x1A` | `RACE_MARSHAL_SEAT` | `arg0`=seat `1..4`; `arg1`: `1`=DNF, `2`=DNS, `3`=DQ, `4`=+1 Lap, `5`=Scratch last, `6`=Clear override, `0x80\|cxOrd`=Toggle crossing peak. |
| `0x1B` | `RACE_MARSHAL_WAVE` | `arg0=(op<<4)\|(winMode<<2)\|seatZero`, `arg1=cxOrd` or `bin1` (`op`: `1`=nudge left, `2`=nudge right, `3`=delete crossing, `4`=add crossing at `bin1`). |
| `0x1C` | `RACE_SET_PILOT_ATT` | `arg0=slot`, `arg1`: `0`=OUT, `1`=IN, `2`=away, `3`=DNC, `4`=DQ. |
| `0x1D` | `RACE_SET_PILOT_CH` / `AUTO_SEAT` | `arg0=slot`; `arg1=0xFF` auto-seats pilot, else `(band<<4)\|ch`. |
| `0x1E` | `RACE_SET_ROSTER_FILTER` | `arg0`: `0`=all, `1`=unassigned, `2`=seated, `3`=out; `extra`=search query. |
| `0x1F` | `RACE_ADD_PILOT` | `extra`=ASCII callsign (creates/reuses pilot & checks into race). |
| `0x36` | `RACE_QUEUE_ACT` | `arg0=slot/scope`, `arg1`: `1`=enqueue, `2`=dequeue, `3`=away, `4`=ready, `5`=filter/scope, `6`=add+enqueue. |
| `0x37` | `RACE_TRACK_RULE` | `arg0=val`, `arg1=(scopeTimerID<<4)\|ruleId` (`1`=minLap, `2`=rfSens, `3`=maxLap5s, `4`=minCrossCs, `5`=beepMode). |
| `0x38` | `RACE_REVIEW_ACT` | `arg0=1-based heatIdx` (`0`=clear), `arg1`: `0`=select, `1`=confirm, `2`=unlock. |
| `0x39` | `RACE_LIFECYCLE` | `arg0`: `1`=Active, `2`=Paused, `3`=Emergency, `4`=End Race, `5`=End Qualifier stage. |

### Practice Director (`0x20..0x2F`, `0x35`, `0x3A`, `0x3B`)

| Cmd | Name | Arguments / Extra |
| :--- | :--- | :--- |
| `0x20` / `0x21` | `PRAC_START_OR_RESUME` / `PRAC_PAUSE` | Starts, resumes, or pauses active Practice session. |
| `0x22` | `PRAC_SPLIT_PACK` | Seals current pack and opens next pack. |
| `0x23` | `PRAC_CLEAR_LAPS` | Clears all laps in the active Practice session. |
| `0x24` | `PRAC_TOGGLE_AUTOPACK` | Toggles automatic quiet-track pack splitting. |
| `0x25` | `PRAC_ASSIGN_CHANNEL` | `arg0=slot`, `arg1=(band<<4)\|ch` (`0`=PIT/OFF). |
| `0x26` | `PRAC_PUSH_ALL_VTX` | Broadcasts VTX channel sync to all checked-in Practice pilots. |
| `0x27` | `PRAC_TOGGLE_SCRATCH_LAP` | `arg0=idLo`, `arg1=idHi` (`lapIdLo16`). |
| `0x28` | `PRAC_NUDGE_MIN_LAP` | `arg1=1`: exact seconds `arg0` (`2..120`); `arg1=0`: `0`=-1s, `1`=+1s. |
| `0x29` | `PRAC_NUDGE_RF_SENS` | `arg1=1`: exact percent `arg0` (`0..100`); `arg1=0`: `0`=-5%, `1`=+5%. |
| `0x2A` | `PRAC_SET_MAX_LAP` | `uint16` seconds (`arg0=lo, arg1=hi`; `0`=Off, `10..600`). |
| `0x2B` | `PRAC_SET_MIN_CROSS` | `arg0` = centiseconds (`0..200` → `0.00..2.00 s`). |
| `0x2C` | `PRAC_SET_BEEP_MODE` | `arg0`: `0`=off, `1`=enter, `2`=peak, `3`=exit. |
| `0x2D` | `PRAC_SET_PILOT_CHECKIN` | `arg0=slot`, `arg1`: `1`=check in, `0`=check out. |
| `0x2E` | `PRAC_SET_ROSTER_FILTER` | `arg0`: `0`=all, `1`=active only; `extra`=search query. |
| `0x2F` | `PRAC_ADD_PILOT` | `extra`=ASCII callsign (creates/reuses pilot & checks into Practice). |
| `0x35` | `DIR_PRAC_LAP_FILTER` | `arg0=slot` (`0`=all pilots). |
| `0x3A` | `TRACK_GATE_ACT` | `arg0=timerID (1..7)`, `arg1`: bit7 (`0`=race, `1`=practice), bits0..3 (`1`=add, `2`=remove, `3`=moveUp, `4`=moveDown, `5`=resetGateRules). |
| `0x3B` | `PRAC_TRACK_RULE` | Same encoding as `0x37` for Practice track rules / per-gate overrides. |

### Mode & Event Directory (`0x30..0x34`)

| Cmd | Name | Arguments / Extra |
| :--- | :--- | :--- |
| `0x30` | `SWITCH_MODE` | `arg0`: `0`=Practice, `1`=Race. |
| `0x31` | `DIR_SELECT_RACE` | `arg0`=1-based index; `arg1` low 7 bits (`0`=select, `1`=select+auto-gen, `2`=select+activate), bit7 (`0x80`)=check in flying director. |
| `0x32` | `DIR_CREATE_RACE` | `arg0`: `0`=open_qualifier, `1`=double_elimination; `extra`=event name. |
| `0x33` | `DIR_SELECT_PRAC` | `arg0`=1-based index; `arg1` low 7 bits=`1` start/resume, bit7 (`0x80`)=check in flying director. |
| `0x34` | `DIR_CREATE_PRAC` | `extra`=session name. |

### Pilot Self-Service (`0x40..0x51`)

| Cmd | Name | Arguments / Extra |
| :--- | :--- | :--- |
| `0x40` | `PILOT_CLAIM_SLOT` | `arg0=slot`, `arg1` low nibble (`1`=Flying Director, `2`=Practice Pilot, `3`=Race Pilot), bit4 (`0x10`)=pairOnly; `extra`=optional ELRS binding phrase. |
| `0x41` | `PILOT_UNBIND_UID` | `arg0=1` director; `arg1` bit1 (`0x02`)=sign-out keeping ELRS UID bind. |
| `0x42` | `PILOT_TOGGLE_READY` | Toggles `I'M READY` (or enqueues/dequeues in Open Qualifier). |
| `0x43` | `PILOT_SYNC_MY_VTX` | Triggers immediate `MSP_SET_VTX_CONFIG` sync for calling pilot's channel. |
| `0x44` | `PILOT_ZIPPYQ_QUICK_JOIN` | Auto-seats pilot into next open editable heat. |
| `0x45` | `PILOT_ZIPPYQ_JOIN_CELL` | `arg0=heatIdxHint`, `arg1=seat (1..4)`, `extra`=heat label/ID. |
| `0x46` | `PILOT_ZIPPYQ_LEAVE` | Removes pilot from all upcoming editable heats. |
| `0x47` | `PILOT_PRAC_CLAIM_CH` | `arg0=(band<<4)\|ch`. Supports safe shared channels via radio arm state. |
| `0x48` | `PILOT_PRAC_TOGGLE_PIT` | Toggles between PIT mute (`OFF`) and last claimed channel. |
| `0x49` | `PILOT_PRAC_SCRATCH_OWN_LAP` | `arg0=idLo`, `arg1=idHi` (calling pilot's own lap only). |
| `0x4A` | `PILOT_CREATE_AND_CLAIM` | `extra`=ASCII callsign, `arg0`=optional `bandCh`, `arg1`=flags (`bit0`=practice, `bit1`=director, `bit4`=pairOnly). |
| `0x4B` | `PILOT_SET_BINDING_PHRASE` | `arg0=0`: hashes `extra` phrase/UID to 6-byte ELRS UID; `arg0=1`: binds radio's `X-SlapRF-UID`. |
| `0x4C` | `PILOT_ARM_STATE` | `arg0`: `1`=armed, `0`=disarmed (instant `CH5` transition). |
| `0x4D` | `PILOT_CLAIM_FILTER` | `extra`=case-insensitive callsign filter for `Page 0x1A` (empty clears). |
| `0x4E` | `PILOT_JOIN_EVENT` | `arg0`: `0`=check into Practice, `1`=check into Race. |
| `0x4F` | `PILOT_PRAC_DELETE_OWN_LAP` | `arg0=idLo`, `arg1=idHi` (permanently deletes calling pilot's own lap). |
| `0x50` | `PILOT_HIST_SEEK` | `arg0=baseLo`, `arg1=((relVis&0x1F)<<3)\|(baseHi&0x07)`. Sets per-client sliding window base (`0..2047`) for `Page 0x16` and immediately returns the 8 laps starting at `base + relVis`. |
| `0x51` | `PILOT_PRAC_CLEAR_OWN_LAPS` | Deletes all recorded laps for the calling pilot's slot only (leaves other pilots untouched). |
