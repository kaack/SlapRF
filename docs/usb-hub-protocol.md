# SlapRF USB Hub Serial Protocol Reference

Applies to SlapRF USB Hub and Spoke firmware images (`WIRE_PROTO_VER = 3`, `v0.1.8+`, such as `slaprf-xiao-c5.bin` and `slaprf-waveshare-c5-*-usb.bin`).

For wireless and Ethernet transports that tunnel this exact byte stream, see:
- [`ble-hub-protocol.md`](./ble-hub-protocol.md) (Bluetooth LE GATT transport)
- [`poe-bridge-protocol.md`](./poe-bridge-protocol.md) (`TCP/UDP :5480` PoE Ethernet Bridge transport)

---

## 1. USB Interface & Port-Open Rules

SlapRF ESP32-C5 timers enumerate using the chip's built-in **USB-Serial-JTAG / CDC-ACM** controller:

| Parameter | Value | Notes |
| :--- | :--- | :--- |
| **USB VID / PID** | `0x303A` / `0x1001` | Espressif native USB-Serial-JTAG / CDC |
| **Line Settings** | `115200 8N1` | Native USB transfers at USB Full-Speed regardless of nominal baud; auxiliary hardware UART pins run at `921600 8N1` |
| **Flow Control** | None (`XON/XOFF` off, `RTS/CTS` off) | `0x11`, `0x13`, and `0x1E` appear in binary payloads and must never be swallowed by software flow control |
| **DTR / RTS** | `DTR = false`, `RTS = false` | Must be cleared **before** opening the port (see warning below) |

> [!CAUTION]
> **Preventing Accidental ESP32-C5 Bootloader Resets (`DTR` / `RTS`)**
> The ESP32-C5 USB-Serial-JTAG hardware monitors `DTR` and `RTS` transitions to trigger chip resets and ROM download mode:
> 1. **Set `dtr = False` and `rts = False` before `open()`**: Opening the port with default `DTR=True`/`RTS=True` toggles the reset state machine and can latch the timer into ROM bootloader mode (`waiting for download`).
> 2. **Clear `HUPCL` on Linux (`/dev/ttyACM*`)**: Linux `cdc_acm` asserts hangup-on-close (`termios.HUPCL`) by default, dropping `DTR`/`RTS` on `close()` and resetting the timer. Clear `HUPCL` via `termios.tcgetattr` immediately after opening.
> 3. **Disarm Windows `usbser.sys` `(1,1)` Latch if Stuck**: If a previous tool left Windows `usbser.sys` latched, drive `rts = False; dtr = True; sleep(50ms); dtr = False; rts = False` once after opening.

---

## 2. Multiplexed Stream Framing

A single ordered byte stream carries ASCII commands (Host -> Hub) and multiplexed JSON replies plus binary telemetry records (Hub -> Host):

| Direction | Prefix / Framing | Format | Purpose |
| :--- | :--- | :--- | :--- |
| **Host -> Hub** | Printable ASCII + `\n` | `<COMMAND> [ARGS]\n` (`\r` is ignored; max `159` chars) | Queries status, configures pilot `5.8 GHz` frequencies, controls RF scans, or detaches cleanly |
| **Hub -> Host** | `@` ... `\n` | `@{"t":"..."}\n` | Single-line UTF-8 JSON command replies, pushed status snapshots, live debug sweeps, and spectrum scans |
| **Hub -> Host** | `0x1E <len: u8> <payload>` | `2`-byte header + `len` bytes (`0xC5 ... crc8`) | Binary Hub telemetry and slot-announcement frames (`len` is `4..180`; ASCII `0x1E` never appears in JSON lines) |
| **Hub -> Host** | `"SLAPRF02"` (`8` B) | Fixed `160`-byte binary struct | Raw flash configuration block returned **only** when the host sends `SLAPRF?\n` |
| **Hub -> Host** | Other ASCII ... `\n` | Plain text log line | ESP-IDF diagnostic log lines (emitted only if the host explicitly sends `LOG 1\n`) |

### Host Stream Parser State Machine

Treat the USB serial port as an arbitrary chunked byte stream (records and lines can split across `read()` calls):

1. Inspect the earliest delimiter in your receive buffer among `0x1E` (binary record separator), `\n` (end of text/JSON line), and `"SLAPRF02"` (only if `SLAPRF?` was requested).
2. **If `0x1E` comes first**:
   - Wait until at least `2` bytes are buffered to read `pkt_len = buf[1]`.
   - Wait until `2 + pkt_len` bytes are buffered, extract `frame = buf[2 : 2 + pkt_len]`, verify `frame[0] == 0xC5` and `xor_crc8(frame) == 0`, and consume `2 + pkt_len` bytes.
   - If `pkt_len < 4`, `pkt_len > 180`, `frame[0] != 0xC5`, or `xor_crc8(frame) != 0`, discard the stray `0x1E` byte (`1` byte) to resynchronize without losing subsequent frames.
3. **If `"SLAPRF02"` comes first**:
   - Wait until `160` bytes are buffered, verify `xor_crc8(block[0..160]) == 0`, and consume `160` bytes.
4. **If `\n` comes first**:
   - Strip any trailing `\r`. If the line begins with `@`, parse `line[1:]` as JSON.

---

## 3. Session Lifecycle & Handshake

The Hub does **not** stream binary `0xC5` frames over USB until a host sends its first valid newline-terminated command. This keeps the USB TX FIFO idle when the board is powered from a wall brick or battery pack.

```mermaid
sequenceDiagram
    participant Host as Host Application
    participant Hub as Hub Timer (Slot 1)
    participant Spoke as Spoke Timers (Slots 2..7)

    Host->>Hub: Open USB CDC (115200 8N1, DTR=0, RTS=0)
    Host->>Hub: STATUS?\n
    Note over Hub: Marks USB host attached & enables Hub frame stream
    Hub-->>Host: @{"t":"status","role":1,"slot":1,"fp":"6D3C187F","label":"H1",...}\n
    Hub-->>Host: 0x1E 0x24 [0xC5 0x5A HELLO slot=1 fp=6D3C187F "H1"]
    Hub-->>Host: 0x1E 0x24 [0xC5 0x5A HELLO slot=2 fp=26A93EE7 "T1"]

    Host->>Hub: NETCHANNELS 5658,5695,5732,5769,5806,5843,5880,5917\n
    Hub-->>Host: @{"t":"ok","cmd":"netchannels"}\n
    Hub->>Spoke: 2.4 GHz ESP-NOW Sync Beacon + 8-Channel Table

    loop Continuous 100 Hz / 50 Hz RF Timing Stream
        Spoke->>Hub: 2.4 GHz TDMA Sliding Window (0xC5 0x60)
        Hub-->>Host: 0x1E 0x2C [0xC5 0x60 WINDOW slot=1, 4 sweeps]
        Hub-->>Host: 0x1E 0x2C [0xC5 0x60 WINDOW slot=2, 4 sweeps]
    end

    Host->>Hub: DETACH\n
    Note over Hub: Stops USB binary streaming cleanly
```

### Recommended Connection Sequence

1. **Attach & Discover Topology**: Send `STATUS?\n`.
   - The Hub replies with `@{"t":"status",...}\n` (containing its own `fp`, `label`, `fw`, `sweepHz`, `freqs`, and `spokes[]` array) and immediately replays cached `36`-byte `0xC5 0x5A` (`HELLO`) binary records for itself (`slot = 1`) and all joined Spokes (`slot = 2..7`).
   - Bind `(slot -> fingerprint)` from **both** `0xC5 0x5A` `HELLO` records and `@{"t":"status"}.spokes[]` entries (`msAgo < 5000`) so Spoke telemetry decodes immediately even before the next periodic `HELLO` refresh (`every ~2 s`).
2. **Push Pilot `5.8 GHz` Frequencies**: Send `NETCHANNELS <f1>,<f2>,<f3>,<f4>,<f5>,<f6>,<f7>,<f8>\n`.
   - Each `<fN>` is either a `5.8 GHz` frequency in MHz (`5180..5917`) or `0` to disable that pilot slot.
   - Example (4 pilots on Raceband `R1`, `R3`, `R5`, `R8`):
     ```text
     NETCHANNELS 5658,0,5732,0,5806,0,0,5917
     ```
   - The Hub tunes its local `5.8 GHz` receiver and broadcasts the channel table over `2.4 GHz` ESP-NOW to all Spokes automatically.
3. **Optional Receiver Gain Sync**: Send `NETGAINS <default_gain> [<FP_HEX>:<gain>,...]\n` (`12..68`, default `64`) if overriding front-end RF gain per timer.
4. **Ingest `0xC5 0x60` Sliding-Window Records**: Decode incoming `0x1E <len> <0xC5 0x60 ...>` frames for `slot = 1..7`.
5. **Clean Disconnect**: Send `DETACH\n` before closing the serial port so the Hub stops writing telemetry frames to an unread USB endpoint.

---

## 4. Binary Hub Frame Specifications (`WIRE_PROTO_VER = 3`)

All multi-byte integers are **little-endian**. Every `0xC5` frame ends with a 1-byte **XOR checksum** (`crc8`) equal to the bitwise XOR of all preceding bytes in the frame (excluding the outer `0x1E <len>` USB record prefix). Equivalently, XORing all bytes of a valid frame (including `crc8`) yields `0x00`.

### 4.1 `0xC5 0x5A` · `HELLO` Slot Announcement (`36` bytes, `0x1E 0x24 ...`)

Maps a compact TDMA `slot` (`1` = Hub, `2..7` = Spokes) to a board's permanent 32-bit hardware `fingerprint`, role, sweep rate, and human-readable label. Sent on `STATUS?`, whenever a Spoke joins, and repeated periodically (`~2 s`).

| Byte Offset | Size | Type | Field | Description |
| :--- | :--- | :--- | :--- | :--- |
| `0` | `1 B` | `uint8` | `magic0` | `0xC5` |
| `1` | `1 B` | `uint8` | `magic1` | `0x5A` (`FRAME_MAGIC_HELLO`) |
| `2` | `1 B` | `uint8` | `slot` | TDMA slot (`1` = Hub, `2..7` = Spoke) |
| `3` | `1 B` | `uint8` | `role` | `1` = Hub (`ROLE_HUB_TIMER`), `2` = Spoke (`ROLE_SPOKE_TIMER`) |
| `4..7` | `4 B` | `uint32 LE` | `fingerprint` | Non-zero 32-bit board identity (format as 8-char uppercase hex `%08X`) |
| `8` | `1 B` | `uint8` | `reserved0` | `0` |
| `9` | `1 B` | `uint8` | `sweep_hz` | Nominal per-channel sweep rate in Hz (for example `100` or `50`) |
| `10..33` | `24 B` | `char[24]` | `timer_label` | Null-padded ASCII label (for example `"H1"`, `"T1"`) |
| `34` | `1 B` | `uint8` | `reserved1` | `0` |
| `35` | `1 B` | `uint8` | `crc8` | XOR of bytes `0..34` |

### 4.2 `0xC5 0x60` · `WINDOW` Sliding-Window RSSI Frame (`7 + 9*N + 1` bytes)

Carries `N` (`1..6`, default `N = 4` -> `44` bytes, wrapped as `0x1E 0x2C ...`) chronological `8`-channel `5.8 GHz` RSSI sweeps from one timer (`slot = 1..7`).

Because each wireless Spoke packet re-sends a sliding window of the most recent `4` sweeps while transmitting every `2` sweeps, up to `50%` of over-the-air `2.4 GHz` packets can drop with **zero lost `5.8 GHz` samples** once deduplicated by `seq_num`.

| Byte Offset | Size | Type | Field | Description |
| :--- | :--- | :--- | :--- | :--- |
| `0` | `1 B` | `uint8` | `magic0` | `0xC5` |
| `1` | `1 B` | `uint8` | `magic1` | `0x60` (`FRAME_MAGIC_WINDOW`, `0.5 dB` resolution) |
| `2` | `1 B` | `uint8` | `slot` | TDMA slot (`1` = Hub, `2..7` = Spoke; strip upper nibble `& 0x0F` defensively) |
| `3` | `1 B` | `uint8` | `sample_count` | Number of `9`-byte sweep samples `N` (`1..6`), ordered oldest (`i = 0`) to newest (`i = N-1`) |
| `4..5` | `2 B` | `uint16 LE` | `battery_mv` | Board supply / LiPo voltage in millivolts (`0` if unsensed) |
| `6` | `1 B` | `int8` | `noise_floor_dbm` | Ambient `5.8 GHz` noise floor estimate in dBm (signed, for example `-91`) |
| `7 + 9*i` | `1 B` | `uint8` | `samples[i].seq_num` | Wrapping 8-bit sweep counter (`0..255`, increments by `1` per sweep) |
| `8 + 9*i .. 15 + 9*i` | `8 B` | `uint8[8]` | `samples[i].rssi_half_dbm` | Half-dBm RSSI code for pilot slots `0..7` (see formula below) |
| `7 + 9*N` | `1 B` | `uint8` | `crc8` | XOR of bytes `0 .. (7 + 9*N - 1)` |

#### Converting `rssi_half_dbm` to `dBm`

For each pilot slot `k` (`0..7`):
- `code == 0`: Channel disabled / unmeasured (treat as `-127.0 dBm`).
- `code in 1..255`:
  $$\text{RSSI}_{\text{dBm}} = -127.5 + 0.5 \times \text{code}$$
  *(For example: `code = 75` -> `-90.0 dBm`; `code = 175` -> `-40.0 dBm`.)*

#### Deduplicating Sliding-Window Samples (`seq_num`)

Track `last_seq` (`uint8`) independently per `slot` (or per timer `fingerprint`):

1. On the first frame for a timer, ingest all `N` samples (`i = 0 .. N-1`) and set `last_seq = samples[N-1].seq_num`.
2. On subsequent frames, compute signed 8-bit modular distance for each sample:
   ```c
   int8_t delta = (int8_t)(sample.seq_num - last_seq);
   ```
   - If `delta <= 0`: already ingested in an earlier overlapping window; skip it.
   - If `delta > 0`: new sweep; advance timestamp by `delta * (1_000_000 / sweep_hz)` microseconds, ingest `rssi_half_dbm[0..7]`, and update `last_seq = sample.seq_num`.
   - *(Note: if no frames arrived from a timer for `> 1.5 s`, reset its `last_seq` tracking in case the Spoke rebooted.)*

### 4.3 `0xC5 0x61` · `SINGLE` Sweep Frame (`16` bytes, `0x1E 0x10 ...`)

Single-sweep `0.5 dB` record (equivalent to a 1-sample window):

| Byte Offset | Size | Type | Field | Description |
| :--- | :--- | :--- | :--- | :--- |
| `0..1` | `2 B` | `uint8[2]` | `magic` | `0xC5 0x61` (`FRAME_MAGIC_SINGLE`) |
| `2` | `1 B` | `uint8` | `slot` | Timer slot (`1..7`) |
| `3` | `1 B` | `uint8` | `seq_num` | Wrapping 8-bit sweep counter |
| `4..5` | `2 B` | `uint16 LE` | `battery_mv` | Supply voltage in millivolts |
| `6` | `1 B` | `int8` | `noise_floor_dbm` | Ambient noise floor in dBm |
| `7..14` | `8 B` | `uint8[8]` | `rssi_half_dbm` | `0` = disabled, `1..255` = `-127.5 + 0.5 * code` dBm |
| `15` | `1 B` | `uint8` | `crc8` | XOR of bytes `0..14` |

*(Legacy `1 dB` firmware prior to `WIRE_PROTO_VER = 3` used `0xC5 0x59` for window frames and `0xC5 0x58` for single frames, where each sample byte was a signed `int8` dBm value directly with `-128` indicating disabled.)*

### 4.4 `SLAPRF02` · Flash Configuration Block (`160` bytes)

Returned verbatim as `160` raw bytes when the host sends `SLAPRF?\n`:

| Byte Offset | Size | Type | Field | Description |
| :--- | :--- | :--- | :--- | :--- |
| `0..7` | `8 B` | `char[8]` | `magic` | ASCII `"SLAPRF02"` |
| `8..10` | `3 B` | `uint8[3]` | `version` | Firmware version `[major, minor, patch]` |
| `11` | `1 B` | `uint8` | `role` | `1` = Hub, `2` = Spoke |
| `12` | `1 B` | `uint8` | `reserved0` | `0` |
| `13` | `1 B` | `uint8` | `wifi_mode` | `0` = default, `1` = station |
| `14..17` | `4 B` | `uint32 LE` | `fingerprint` | Non-zero 32-bit board identity |
| `18..33` | `16 B` | `uint16 LE[8]` | `slot_freqs_mhz` | Default 8 pilot frequencies in MHz |
| `34..66` | `33 B` | `char[33]` | `wifi_ssid` | Reserved Wi-Fi SSID |
| `67..106` | `40 B` | `char[40]` | `wifi_pass` | Reserved Wi-Fi passphrase |
| `107..130` | `24 B` | `char[24]` | `timer_label` | Null-padded ASCII timer label (`"H1"`, `"T1"`, ...) |
| `131` | `1 B` | `uint8` | `antenna_mode` | `0` = onboard ceramic/PCB antenna, `1` = external U.FL / IPEX-1 |
| `132` | `1 B` | `uint8` | `hub_group` | `0`/`1` = `H1` (`2.4 GHz` ch `1`), `2` = `H2` (ch `6`), `3` = `H3` (ch `11`) |
| `133..158` | `26 B` | `uint8[26]` | `reserved` | `0` |
| `159` | `1 B` | `uint8` | `crc8` | XOR of bytes `0..158` |

---

## 5. Host -> Hub ASCII Command Reference

All commands end with `\n` (`0x0A`). Unknown or malformed commands return `@{"t":"err","msg":"..."}\n`.

### Core Timing & Network Commands

| Command | Example | JSON Reply (`@{...}\n`) | Description |
| :--- | :--- | :--- | :--- |
| `STATUS?` | `STATUS?` | `@{"t":"status","fw":"v0.1.8","role":1,"fp":"6D3C187F","label":"H1","sweepHz":100,"freqs":[...],"spokes":[...],...}` | Attaches the host, returns full Hub/Spoke status JSON, and replays cached `0xC5 0x5A` `HELLO` binary records for slots `1..7`. |
| `NETCHANNELS <8 freqs>` | `NETCHANNELS 5658,5695,5732,5769,0,0,0,0` | `@{"t":"ok","cmd":"netchannels"}` | Tunes the Hub's 8 pilot slots (`5180..5917` MHz, or `0` to disable) and broadcasts the table over ESP-NOW to all Spokes. |
| `NETGAINS <def> [FP:g,...]` | `NETGAINS 64 26A93EE7:58` | `@{"t":"ok","cmd":"netgains","gain":64,"defaultGain":64,"overrides":1}` | Sets the network-wide default `5.8 GHz` receiver gain (`12..68`) plus optional per-timer `<8-hex-FP>:<gain>` overrides across Hub and Spokes. |
| `IDENTIFY <FP_HEX> 1\|0` | `IDENTIFY 26A93EE7 1` | `@{"t":"ok","cmd":"identify","fp":"26A93EE7","on":true}` | Rapidly strobes the status LED on the Hub (if `FP_HEX` matches the Hub) or relays an ESP-NOW `0xC5 0x5F` identify strobe to the target Spoke. Send `0` to stop. |
| `DETACH` | `DETACH` | *(no reply)* | Marks the USB host detached and stops binary telemetry streaming cleanly before closing the serial port. |

### Local Bench, Spectrum Scan & Diagnostic Commands

| Command | Example | JSON Reply / Output | Description |
| :--- | :--- | :--- | :--- |
| `SLAPRF?` | `SLAPRF?` | Raw `160`-byte `SLAPRF02` binary block | Dumps the board's flash configuration block (see Section 4.4). |
| `LIVE 0\|1\|2` | `LIVE 1` | `@{"t":"ok","cmd":"live","on":true}` + `@{"t":"live","n":...,"us":...,"dbm":[...],"pk":[...],"floor":[...],"hits":[...]}` | Streams local JSON RSSI debug lines (`0` = off, `1` = ~10 Hz decimated, `2` = full sweep rate). Leave `LIVE 0` during normal binary timing. |
| `SCAN <start> <stop> <step>` | `SCAN 5645 5945 3` | `@{"t":"scan","start":5645,"step":3,"ms":...,"dbm":[...]}` | Runs a single `5.8 GHz` spectrum analyzer sweep (`5180..5917` MHz, max `200` points). |
| `SCAN LIVE <start> <stop> <step>` | `SCAN LIVE 5650 5920 3` | `@{"t":"ok","cmd":"scan","live":true}` + continuous `@{"t":"scan",...}` | Runs continuous spectrum sweeps (pauses normal binary `0xC5 0x60` pilot timing until `SCAN STOP`). |
| `SCAN STOP` | `SCAN STOP` | `@{"t":"ok","cmd":"scan","live":false}` | Stops `SCAN LIVE` and resumes normal pilot channel sweeping. |
| `CHANNELS <8 freqs>` | `CHANNELS 5658,0,0,0,0,0,0,0` | `@{"t":"ok","cmd":"channels","temporary":true,"chanMask":1}` | Temporarily overrides local receiver channels without broadcasting to Spokes. Restore with `CHANNELS RESET`. |
| `CHANNELS MASK <0..255>` | `CHANNELS MASK 15` | `@{"t":"ok","cmd":"channels","temporary":true,"chanMask":15}` | Enables a bitmask of the 8 local pilot slots (`bit i = 1` enables slot `i`). |
| `CHANNELS RESET` | `CHANNELS RESET` | `@{"t":"ok","cmd":"channels","temporary":false,"chanMask":255}` | Clears temporary `CHANNELS` / `CHANNELS MASK` overrides. |
| `GAIN [12..68\|RESET]` | `GAIN?` or `GAIN 56` | `@{"t":"ok","cmd":"gain","gain":56,"temporary":true}` | Queries or temporarily overrides local `5.8 GHz` receiver gain (`GAIN RESET` restores network/default gain). |
| `RF 0\|1` | `RF 1` | `@{"t":"ok","cmd":"rf","on":true}` | Disables (`0`) or enables (`1`) the local `5.8 GHz` receiver front-end. Always leave `RF 1` enabled for timing. |
| `ANTENNA` / `ANTENNA 0\|1` | `ANTENNA 1` | `@{"t":"ok","cmd":"antenna",...}` | Queries or switches RF antenna routing on boards with software-controlled antenna switches (`0` = onboard, `1` = external IPEX). |
| `LINKRATE <phy>` | `LINKRATE 6m` | `@{"t":"ok","cmd":"linkrate","saved":true}` | Persists ESP-NOW wireless PHY rate (`lr250`, `lr500`, `1m`, `6m`, `mcs0`). |
| `TXPOWER <2..20>` | `TXPOWER 20` | `@{"t":"ok","cmd":"txpower","saved":true}` | Persists `2.4 GHz` ESP-NOW TX power in dBm (`2..20`). `LINKRESET` restores default `LINKRATE` and `TXPOWER`. |
| `BOOTLOG?` / `LASTLOG?` | `BOOTLOG?` | `@{"t":"bootlog","which":"current","boots":4,"reset":"POWERON","text":"..."}` | Reads the current boot ring buffer (`BOOTLOG?`) or previous crash/reboot ring (`LASTLOG?`). |
| `PANIC?` | `PANIC?` | `@{"t":"panic","none":true}` or register dump | Reports saved RISC-V exception registers if the previous boot panicked. |
| `LOG 0\|1` | `LOG 0` | `@{"t":"ok","cmd":"log","on":false}` | Enables or disables raw ESP-IDF log mirroring on USB. |
| `REBOOT` | `REBOOT` | `@{"t":"ok","cmd":"reboot"}` | Cleanly restarts the timer (`esp_restart()`). |
| `BOOTLOADER` | `BOOTLOADER` | `@{"t":"ok","cmd":"bootloader"}` | Reboots the ESP32-C5 into USB ROM download mode for `esptool` flashing without pressing physical buttons. |

---

## 6. Minimal Python Reference Client

Requires `pyserial` (`pip install pyserial`):

```python
#!/usr/bin/env python3
"""Minimal SlapRF USB Hub client: attaches, pushes 4 Raceband channels, and prints 100 Hz telemetry."""
import json, struct, sys, time
import serial

def xor_crc8(data: bytes) -> int:
    c = 0
    for b in data:
        c ^= b
    return c

def open_hub(port_name: str) -> serial.Serial:
    s = serial.Serial()
    s.port = port_name
    s.baudrate = 115200
    s.timeout = 0.05
    s.dtr = False
    s.rts = False
    s.open()
    if sys.platform.startswith("linux"):
        import termios
        attrs = termios.tcgetattr(s.fd)
        attrs[2] &= ~termios.HUPCL
        termios.tcsetattr(s.fd, termios.TCSANOW, attrs)
    return s

def main(port_name: str) -> None:
    slots = {}     # slot -> (fp_hex, label, sweep_hz)
    last_seq = {}  # slot -> uint8 seq_num
    buf = bytearray()

    with open_hub(port_name) as s:
        s.write(b"STATUS?\n")
        s.write(b"NETCHANNELS 5658,5732,5806,5917,0,0,0,0\n")
        try:
            while True:
                chunk = s.read(512)
                if chunk:
                    buf.extend(chunk)
                while buf:
                    rec_at = buf.find(0x1E)
                    nl_at = buf.find(0x0A)
                    if rec_at == -1 and nl_at == -1:
                        break
                    if rec_at != -1 and (nl_at == -1 or rec_at < nl_at):
                        if rec_at > 0:
                            del buf[:rec_at]
                        if len(buf) < 2:
                            break
                        pkt_len = buf[1]
                        if pkt_len < 4 or pkt_len > 180:
                            del buf[:1]
                            continue
                        if len(buf) < 2 + pkt_len:
                            break
                        frame = bytes(buf[2 : 2 + pkt_len])
                        del buf[: 2 + pkt_len]
                        if frame[0] != 0xC5 or xor_crc8(frame) != 0:
                            continue
                        kind = frame[1]
                        if kind == 0x5A and len(frame) == 36:
                            slot, role, fp, _, hz, raw_lbl = struct.unpack_from("<BBIBB24s", frame, 2)
                            lbl = raw_lbl.split(b"\x00", 1)[0].decode("ascii", "replace")
                            slots[slot] = (f"{fp:08X}", lbl, hz)
                            print(f"[HELLO] slot={slot} role={role} fp={fp:08X} label={lbl!r} {hz}Hz")
                        elif kind == 0x60 and len(frame) >= 17:
                            slot = frame[2] & 0x0F
                            count = frame[3]
                            batt_mv, floor_dbm = struct.unpack_from("<Hb", frame, 4)
                            if len(frame) != 7 + count * 9 + 1:
                                continue
                            for i in range(count):
                                off = 7 + i * 9
                                seq = frame[off]
                                prev = last_seq.get(slot)
                                if prev is not None and ((seq - prev + 128) % 256 - 128) <= 0:
                                    continue
                                last_seq[slot] = seq
                                codes = frame[off + 1 : off + 9]
                                dbm = [None if c == 0 else -127.5 + 0.5 * c for c in codes[:4]]
                                tag = slots.get(slot, (f"slot{slot}", "?", 100))[1]
                                if seq % 50 == 0:
                                    print(f"[{tag} seq={seq:3d} {batt_mv}mV floor={floor_dbm}dBm] {dbm}")
                    else:
                        line = bytes(buf[:nl_at]).rstrip(b"\r")
                        del buf[: nl_at + 1]
                        if line.startswith(b"@"):
                            msg = json.loads(line[1:].decode("utf-8", "replace"))
                            if msg.get("t") == "status":
                                slots.setdefault(1, (msg["fp"], msg["label"], msg.get("sweepHz", 100)))
                                for sp in msg.get("spokes", []):
                                    if sp.get("msAgo", 9999) < 5000:
                                        slots[sp["slot"]] = (sp["fp"], sp["label"], msg.get("sweepHz", 100))
                            print("[JSON]", msg.get("t"), msg.get("cmd", ""))
        except KeyboardInterrupt:
            s.write(b"DETACH\n")
            time.sleep(0.05)

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "/dev/ttyACM0")
```
