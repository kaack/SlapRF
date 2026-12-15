---
name: wire-protocols-and-sim-parity
description: >-
  Maintain byte-level parity across SlapRF ESP-NOW / USB / BLE firmware wire frames (WIRE_PROTO_VER=3,
  0xC5 packets, SLAPRF02 config block), Go ingest decoders, Android USB/BLE shims, external timer
  protocols (RotorHazard, LapRF :5403), and the in-app hardware simulator. Activate when modifying
  firmware packets, serial/BLE protocols, hardware links, or simulated hardware behavior.
---

# Wire Protocols, Hardware Links & Simulator Parity

SlapRF's simulator runs its simulated Hub and Spoke timers through the **exact same binary `HubFrameDecoder` (`internal/ingest/hub_frames.go`) and serial JSON console parser (`web/src/services/timer_console.ts`)** as physical hardware. Any protocol change must keep firmware, host decoders, mobile shims, and simulators aligned byte-for-byte.

## 1. SlapRF Binary Wire Protocol (`WIRE_PROTO_VER = 4`)

### Frame Types (`0xC5` Magic Byte 0, XOR CRC8 in Final Byte)
Defined across C (`firmware/slaprf_*_{usb,wifi}/components/slaprf_radio/` & `firmware/slaprf_*_ble/components/slaprf_ble_link/`) and Go (`internal/ingest/hub_frames.go`, `internal/firmware/`):

- `0xC5 0x5A` **HELLO (`36` bytes)**: `[magic0, magic1, slot, role, fp_u32_le, rsv, sweep_hz, label[24], rsv, crc8]`
- `0xC5 0x5B` **JOIN (`38` bytes, `spoke_join_frame_t`)**: Spoke join request over 2.4 GHz ESP-NOW (includes `proto_ver = 4`, `hub_group = 1..3`, and `fw_version[3]`; universal across USB, PoE, BLE, and Wi-Fi Hubs)
- `0xC5 0x5C` **ASSIGN (`9` bytes)**: Hub TDMA slot assignment to Spoke (includes `hub_group = 1..3`)
- `0xC5 0x5D` **SYNC BEACON (`5` or `21` bytes)**: Hub 2.4 GHz TDMA timing + channel-table beacon (`[0xC5, 0x5D, seq, hub_group, ..., crc8]`; `H1/H2/H3` default to 2.4 GHz channels `1/6/11`)
- `0xC5 0x5E` **CHANNELS (`19` bytes)**: `[0xC5, 0x5E, 8 x uint16_le MHz (0 = disabled), crc8]`
- `0xC5 0x5F` **IDENTIFY (`9` bytes)**: Hub -> Spoke LED strobe frame (`[0xC5, 0x5F, fp_u32_le, hub_group, on, crc8]`, sent in Gap 1 at `18.6 ms` clear of Gap 0 Spoke TDMA slots `7.3..9.7 ms`)
- `0xC5 0x60` **WINDOW (`7 + 9*N + 1` bytes)**: Sliding-window `0.5 dB` sweep recorder frame (`slot` carries `(hub_group << 4) | slot` on ESP-NOW and is stripped to `1..7` by Hub before USB/BLE forwarding)
- `0xC5 0x61` **SINGLE (`16` bytes)**: Single-sweep `0.5 dB` frame
- **USB Stream Framing**: Binary Hub packets multiplexed on USB CDC alongside ASCII console lines are prefixed with `0x1E <pkt_len_u8>`.

### Packed Struct, Size & TDMA Slot-Binding Invariants
- Always mark wire structs `__attribute__((packed))` in C and add `_Static_assert(sizeof(...) == EXPECTED_LEN, ...)` in C plus matching length constants and unit tests in `internal/ingest/hub_frames_test.go`. A 1-byte struct padding mismatch silently drops every frame at `validCRC8()`!
- **Dual-Path TDMA Slot Binding (`0xC5 0x5A` HELLO + `STATUS?` `spokes`)**:
  - `NetworkView` channel bars read raw `0xC5 0x60` window frames keyed by TDMA `slot` (`1..7`), whereas the timing engine (`timers[]`, `gates[]`, and Practice/Race `Signals`) requires `HubFrameDecoder` (`r.slots[slot]`) to map `TDMA slot -> 8-hex Fingerprint -> Engine TimerID`.
  - Whenever `Engine.RegisterTimerHello` registers a Hub or active Spoke from an authoritative `STATUS?` JSON push (`spokes[]` with real non-`53504Bxx` fingerprint and `msAgo < 5000`) or `SLAPRF02` readout, **`HubFrameDecoder.BindSlotHello` (`internal/slaprf/manager_io.go`) and `TimerConsole.syncHubHellosFromStatus` (`web/src/services/timer_console.ts`) MUST also bind `(slot -> fp)` idempotently** — never resetting `seenSeq` or `timelines` when `(slot, fp, label)` is already bound — so a missed binary `0xC5 0x5A` frame never leaves a timer online with `0` Engine RX samples.
  - **Fingerprint-Verified `timerID` Ownership (`HasDetectedTimerFingerprint`)**: Always verify `Engine.HasDetectedTimerFingerprint(timerID, fpHex)` (never bare `HasDetectedTimer(timerID)`) in `HubFrameDecoder` (`IngestPacket`, `applyHello`, `resolveSlotLocked`), evict stale `otherSlot` aliases in `registerHello`, and call `ClearSlotBindings()` + `RebindConnectedTimers()` on storage reset/import so `timerID` reuse after a wipe or timer deletion can never misroute one Spoke's frames into another Spoke's `timerID`.
- **Scoped Track Refresh Invariant**: Whenever `Engine.loadTrackAndRulesIntoLiveEngineLocked` (`internal/tracker/scoped_track.go`) refreshes `e.gates` from a Practice/Race `TrackSnapshot` (including during `/v1/state` `PracticeSnapshot()`), preserve monotonic `FramesRxCount` for unchanged `(GateID, AssignedTimerID)` pairs.
- **Host Pairing Identity Across Data Resets**: Hardware pairing keys (`hw.ble_host_key` + `slaprf.db.hostkey` in `internal/slaprf/known_timers.go`) represent host identity rather than session data and must always be preserved by `BoltStore.Wipe()` (`POST /v1/storage:reset`).

---

## 2. `SLAPRF02` 160-Byte Flash Configuration Block

Shared by `firmware/`, `internal/firmware/image.go` (`PatchImage`, `RepairAppImage`), and `web/src/services/esp_flasher.ts` (`buildOrPatchFirmwareBin`, `parseSlaprfConfigBlock`):
- Offsets, XOR CRC byte (`[159]`), ESP-IDF image segment checksum, and trailing 32-byte SHA-256 digest calculation **must remain identical** in Go and TypeScript.
- Run both `go test ./internal/firmware/...` and `go test ./web/...` after any config block change.

---

## 3. Hardware Transport Packages, BLE Hub GATT & Android Shims

When changing BLE Hub GATT characteristics, MTU framing, Claim-on-Pair `AUTH`, or USB serial control lines:
- **Firmware**: `firmware/slaprf_*_ble/components/slaprf_ble_link/` & `docs/ble-hub-protocol.md`
- **OS Serial Primitive**: `internal/serialport/` (`go.bug.st/serial` + `/dev/serial/by-id` enrichment on Linux)
- **SlapRF Transports**: `internal/slaprf/` (`Manager`, `KnownTimerRegistry`), `internal/slaprf/usb/`, and `internal/slaprf/bluetooth/` (`ble_port.go`, `ports_ble_desktop.go`, `ble_adapter_linux.go`)
- **External USB Transports**: `internal/laprf/usb/` and `internal/rotorhazard/usb/`
- **Android Shims**: `android/java/app/slaprf/SlapRFBleShim.java` & `SlapRFUsbShim.java` + `cmd/slaprf-android/`
- **UI & Console**: `web/src/services/timer_console.ts` (`/v1/slaprf/{usb,bluetooth}/*`, `ble:<FINGERPRINT>` port handles)

---

## 4. Mandatory Simulator Parity Checklist

Whenever you add or alter a firmware console command (`STATUS?`, `LIVE`, `SCAN`, `CHANNELS MASK`, `IDENTIFY`, etc.), Hub binary frame, RotorHazard Socket.IO/USB message, or LapRF `:5403` record:
1. Update the Go track simulator (`internal/ingest/simulator.go`) and/or simulated serial/hardware links (`web/src/services/sim_serial_port.ts`, `rh_hardware_link.ts`, `laprf_hardware_link.ts`).
2. Verify in Demo/Simulator mode before testing on physical hardware so automated tests (`web/src/__tests__/slaprf_ble.test.ts`, `rotorhazard.test.ts`, `internal/laprf/server_test.go`) guard the behavior permanently.
