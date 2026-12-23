# EdgeTX Binary BFF Protocol & Demo Recording Recipes

Reference companion to [SKILL.md](../SKILL.md) covering the `54`-byte CRSF binary page layouts in [radio_bff_handlers.go](../../../internal/api/radio_bff_handlers.go), ESP8285 Backpack framing in [main.cpp](../../../firmware/slaprf_radio_link_backpack/src/main.cpp), and automated demo capture recipes.

---

## 1. CRSF `0x2D` Framing & Hardware Limits

- **CRSF Addresses**: EdgeTX Handset / Lua = `0xEA` (`RADIO_ADDR`), ExpressLRS TX Backpack = `0xCE` (`BP_ADDR`), Frame Type = `0x2D` (`CRSF_FRAMETYPE_PARAMETER_WRITE`).
- **64-Byte Wire Limit**: Maximum CRSF frame size is `64` bytes (`[dest, len, type=0x2D, extDest, extOrig, payload..., crc8_dvb_s2]`). Maximum `payload` length is `56` bytes. SlapRF standardizes all BFF downlink pages at **`54` bytes** (`luaData` array length = `56` including `[0xEA, 0xCE]`).
- **Local Backpack Link & Wi-Fi Scanner Pages (`0x10` and `0x0F`)**: Generated locally by `firmware/slaprf_radio_link_backpack` (`SlapRF-Link 1.1+`) and `cmd/edgetx-sim` over UART without requiring Wi-Fi or HTTP connectivity:
  - `Page 0x10` (`30` bytes): `{'S' (0x53), 0x10, wifiState (0=joining, 1=STA, 2=AP, 3=authFailed), rssiAbsDbm, ip0..ip3, bpFlags, bpAckSeq, savedCount, scanCount, activeSsid[18]}`.
  - `Page 0x0F` (`54` bytes): `{'S' (0x53), 0x0F, wifiState, flags, bpAckSeq, offset, totalItems, savedCount, row0[22], row1[22], ip2, ip3}`, where each `22`-byte row packs `(netFlags, rssiAbsDbm, ssid[20])` for in-radio venue 2.4 GHz Wi-Fi scanning and 5-profile MRU EEPROM management.

---

## 2. Paged `54`-Byte Downlink Pages (`GET /v1/radio/frame?p=<hex>&o=<offset>`)

Every downlink payload begins with `'S'` (`0x53`) at byte `0` (`d[3]` in Lua `crossfireTelemetryPop` where `d[1]=0xEA, d[2]=0xCE`) and `pageId` at byte `1` (`d[4]` in Lua).

| Page ID | Constant | Consumer Script | Contents Summary |
| :--- | :--- | :--- | :--- |
| `0x11` | `PAGE_RACE_RUN` | `SlapRF_RaceDir.lua` | Race flags, phase (`0..7`), `uint16` clock seconds, `ackSeq`, `targetLaps`, `8`-char heat label, 4 seats x `9` bytes (`callsign[5]`, `bandCh+readyBit`, `finBit+laps`, `uint16` last/status centiseconds), `heatIdx`, `heatTotal`. |
| `0x12` | `PAGE_RACE_HEATS` | `SlapRF_RaceDir.lua` | Selected heat index/total, `6`-char current & on-deck short labels, 4x `(bandCh, 3-char callsign)` previews for both current and on-deck heats. |
| `0x13` | `PAGE_PRAC_LIVE` | `SlapRF_PracDir.lua` | Running/auto-pack flags, `packNum`, `quietSec`, `uint16` clock seconds, `ackSeq`, `totalLaps`, `rbMask` (`R1..R8` occupancy bitmask), 4 active pilots (`slot`, `callsign[5]`, `bandCh+activeBit`, `laps`, `uint16` last lap cs). |
| `0x14` | `PAGE_PRAC_LAPS` | `SlapRF_PracDir.lua` | `minLapSec`, `rfSensPct`, `ackSeq`, `lapCount`, last 4 crossings (`uint16` lapId, `callsign[5]`, `bandCh`, `scratchBit+lapNum`, `uint16` lap cs). |
| `0x15` | `PAGE_PRAC_PILOT_MAIN` | `SlapRF_PracPilot.lua` | Pilot `slot`, `bandCh`, `vtxPushSeq` (triggers `MSP_SET_VTX_CONFIG` `0x0059` on change), `onTrack`/`newPb` flags, `callsign[6]`, `packNum`, `laps`, `uint16` `lastCs`, `pbCs`, `best3Cs`, `freqMhz`, plus `8` RaceBand channel slot states (`0=OPEN`, `1=YOU`, `2=TAKEN` + `3`-char owner). |
| `0x16` | `PAGE_PRAC_PILOT_HIST` | `SlapRF_PracPilot.lua` | Pilot's last 3 laps (`uint16` lapId, `lapNum`, `pb`/`scratched` flags, `uint16` cs) + top 4 session fastest-lap leaderboard rows. |
| `0x17` | `PAGE_RACE_PILOT_MAIN` | `SlapRF_RacePilot.lua` | Pilot `slot`, `bandCh`, `seated`/`ready`/`alert` flags, `callsign[6]`, `awayHeats` (`0=UP NOW`, `1=ON DECK`), `heatLabel[8]`, `rank`, `totalPilots`, `uint16` `metricCs`, `pbCs`, `lastCs`, `freqMhz`, `vtxPushSeq`, `laps`, `targetLaps`, `cutline`, `clockSec`. |
| `0x18` | `PAGE_RACE_PILOT_BOARD` | `SlapRF_RacePilot.lua` | ZippyQ / Heat Matrix window (`o=boardOffset`): `3` pack columns x `4` channel rows (`0=+ JOIN`, `1=YOU`, `2=CLOSED`, or `3`-char occupant callsign), `packNums[3]`, `rowCh[4]`, `nowCol`. |
| `0x19` | `PAGE_RACE_PILOT_STATS` | `SlapRF_RacePilot.lua` | Top 5 qualifier/stage standings window (always pinning the requesting pilot if ranked outside top 4): `isMeBit+rank`, `callsign[4]`, `uint16` `metricCs`, `uint16` `pbCs`. |
| `0x1A` | `PAGE_CLAIM_UID` | `SlapRF_*Pilot.lua` | Returned automatically when `X-SlapRF-UID` is unpaired: `claimCount`, `offset`, `totalPilots`, up to 6x `(slotIndex, bandCh, callsign[5])` entries for 1-tap radio pairing. |
| `0x1B` | `PAGE_RACE_MARSHAL_RSSI` | `SlapRF_RaceDir.lua` | Marshal RSSI waveform (`54` bytes; also addressable via `?p=0x11&o=0x80|sel` for zero-reflash `SlapRF-Link 1.0` compatibility): `seatFlags`, `ackSeq`, `enterLevel`, `seatLaps`, `uint16` `seatCode`, `spanSec`, up to `5` crossing peak pins (`bin1`, `scratched`, `isHoleshot`), `(firstValidLap<<4)|firstOrdinal`, and `52` x `6-bit` (`-98..-35 dBm`) peak-preserving RSSI bins (`39` bytes). |
| `0x1E` | `PAGE_ERROR` | All 4 `SlapRF_*.lua` | On-screen error modal frame (`54` bytes) returned whenever a `POST /v1/radio:frame` command fails validation or hits a rule conflict: `errSeq` (`1..250`), `severity` (`1`=Notice/Warning, `2`=Error), `uint16` HTTP status code, `ackSeq`, `12`-byte uppercase ASCII title (`pkt[7..18]`), and `35`-byte detail message (`pkt[19..53]`). |

---

## 3. Outbound Action Commands (`POST /v1/radio:frame`)

Lua sends `[0xCE, 0xEA, 'S' (0x53), 0x12, seq, cmd, arg0, arg1]` via `crossfireTelemetryPush(0x2D, ...)`:

- **Local Backpack Wi-Fi Management (`0x02..0x06`, handled on-chip in `SlapRF-Link 1.1`)**: `0x02` Scan 2.4 GHz APs (`arg0=0` rescan, `arg0=1` toggle saved profiles view), `0x03` Join Scanned/Saved Network (`arg0=idx`, `arg1=1` reuse saved password or `extra=ASCII password`), `0x04` Stage Hidden/Manual SSID (`extra=ASCII ssid`), `0x05` Join Staged Manual SSID (`extra=ASCII password`), `0x06` Forget Saved Wi-Fi (`arg0=idx`). Backpack EEPROM (`SRB2`) stores the 5 most recently used Wi-Fi profiles and auto-roams onto saved networks or `SlapRF-Field` (`slaprf123`) on boot.
- **Polling, Live Heartbeat & Arm State**: `0x01` (`CMD_POLL`, `arg0 = pageId`, `arg1 = offset`). Polling `arg0 = 0x0F` returns `Page 0x0F` directly from the backpack. All four Lua scripts toggle bit `6` (`0x40`, `HB_OFFSET_BIT`) on server page `offset` once per second (`0.55 s` while discovering or reconnecting) to force `SlapRF-Link` backpacks to execute a live HTTP `GET /v1/radio/frame` round-trip. On Pilot pages (`0x15..0x1A`), bit `5` (`0x20`, `ARMED_OFFSET_BIT`) also carries the live ExpressLRS `CH5` arm switch state so multiple pilots can share a Practice channel while SlapRF attributes laps and Goggles OSD exclusively to whoever is armed.
- **Race Director**: `0x10` Start/Resume, `0x11` Stop, `0x12` E-Stop, `0x13` Restart/Re-run, `0x14` Confirm & Next, `0x15` Prev Heat, `0x16` Next Heat, `0x18` Pause, `0x19` Alert + Push VTX (`arg0=0` current heat, `arg0=1` on-deck buzz), `0x1A` Marshal Seat (`arg0=seat 1..4`, `arg1=1:DNF, 2:DNS, 3:DQ, 4:+1 Lap, 5:Scratch, 6:Clear, 0x80|cxOrdinal:Toggle Crossing Peak`), `0x1B` Marshal Waveform Edit (`arg0=(op<<4)|(winMode<<2)|seatZero`, `arg1=cxOrd` or `bin1`: `op=1` nudge left, `op=2` nudge right, `op=3` delete crossing, `op=4` add manual crossing at `bin1` with RF peak snap).
- **Practice Director**: `0x20` Start, `0x21` Pause, `0x22` Seal New Pack, `0x23` Clear Laps, `0x24` Toggle Auto-Pack, `0x25` Push All VTX, `0x26` Assign Pilot Channel (`arg0=slot`, `arg1=bandCh`), `0x27` Scratch Lap (`arg0=idLo`, `arg1=idHi`), `0x28` Min-Lap (`0=-1s, 1=+1s`), `0x29` RF Sensitivity (`0=-5%, 1=+5%`).
- **Mode Switch**: `0x30` (`arg0=1` Race, `arg0=0` Practice).
- **Pilot Self-Service & Practice Onboarding Wizard**: `0x40` Claim UID (`arg0=pilotSlot`), `0x41` Unbind Radio UID, `0x42` Toggle `I'M READY`, `0x43` Sync My VTX, `0x44` Quick-Join Next Open Heat, `0x45` Toggle ZippyQ Board Cell (`arg0=absHeatIdx`, `arg1=seatNum 1..4`), `0x46` Leave Queued Slot, `0x47` Claim or Share Practice Channel (`arg0=bandCh`; allows multiple pilots to share a channel with mid-air VTX blast protection), `0x48` Toggle Pit Mute, `0x49` Scratch Own Practice Lap, `0x4A` Create & Pair New Pilot (`extra=ASCII callsign`, `arg1=1` joins active Practice), `0x4B` Configure ExpressLRS Binding Phrase (`arg0=0` hashes `extra=ASCII phrase` to 6-byte UID for Goggles OSD & VTX push; `arg0=1` links `X-SlapRF-UID`), `0x4C` Instant Radio Arm Transition (`arg0=1` armed, `0` disarmed).

---

## 4. `cmd/edgetx-sim` URL Query Parameters & Demo Recipes

| Query Param | Values | Purpose |
| :--- | :--- | :--- |
| `stage` | `1` / `0` | Hides per-handset config dropdowns and centers virtual radios for video/GIF recording. |
| `clean` | `1` / `0` | When paired with `stage=1`, hides the top studio toolbar (hover bottom-right `Show Toolbar` to restore). |
| `dual` | `1` / `0` | `1` renders Handset A and Handset B side-by-side; `0` renders Handset A centered solo. |
| `split` | `1` / `0` | Embeds live SlapRF (`appHash`) on the left and virtual EdgeTX radio(s) on the right. |
| `appHash` | `/races`, `/practice` | Target hash route inside the left SlapRF preview pane when `split=1`. |
| `sound` | `1` / `0` | `1` unmutes WebAudio `playTone` and `playHaptic` synthesis for tutorial audio capture. |
| `target` | `http://127.0.0.1:8090` | Overrides the upstream SlapRF server URL. |
| `a`, `b` | `SlapRF_RaceDir.lua`, ... | Script filename loaded into Handset A or Handset B. |
| `aForm`, `bForm` | `tx16s_color`, `boxer_mono`, `x9d_mono` | Screen resolution and input model (`480x272` touch, `128x64` B&W, `212x64` B&W). |
| `aBl`, `bBl` | `white_oled`, `ice_blue`, `amber`, `classic_lcd` | Monochrome backlight palette for `boxer_mono` or `x9d_mono`. |
| `aUid`, `bUid` | `44F381E29B0D` | 12-hex ExpressLRS 6-byte UID sent in `X-SlapRF-UID`. |
| `aLabel`, `bLabel` | `Race Director (TX16S)` | Display header above the handset bezel. |
| `aOffline`, `bOffline` | `1` / `0` | Starts Handset A or Handset B with its simulated server link dropped (`LINK OFF`) to test or record the `CONNECTION LOST` modal overlay. |

### Example `cmd/build-tutorials` Beat Targeting Virtual Touch & Boxer Controls

Start `cmd/edgetx-sim` alongside the tutorial target server (or navigate via `preSetup.startHash` to `http://127.0.0.1:8095/?stage=1&clean=1&dual=1&sound=1&a=SlapRF_RaceDir.lua&aForm=tx16s_color&b=SlapRF_RacePilot.lua&bForm=tx16s_color`), then drive virtual LCD taps with standard `click` actions:

```json
{
  "stageDirection": "Pilot taps I'M READY on Handset B, then Race Director taps START HEAT on Handset A.",
  "narration": "Each pilot taps I'm Ready on their radio, and the race director starts the heat without walking back to the laptop.",
  "actionTiming": "with_narration",
  "holdMs": 650,
  "actions": [
    {
      "type": "click",
      "selector": "[data-etx-hit=\"B\"][data-etx-target=\"I'M READY\"]",
      "glideMs": 800,
      "pauseAfterMs": 550
    },
    {
      "type": "click",
      "selector": "[data-etx-hit=\"A\"][data-etx-target=\"START HEAT\"]",
      "glideMs": 850,
      "pauseAfterMs": 600
    }
  ]
}
```
