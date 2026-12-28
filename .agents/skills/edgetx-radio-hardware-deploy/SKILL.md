---
name: edgetx-radio-hardware-deploy
description: >-
  Deploy, test, and debug SlapRF EdgeTX Lua 5.2 apps (tools/edgetx/SlapRF_*.lua) and SlapRF Radio
  Link Backpack firmware (firmware/slaprf_radio_link_backpack) on physical EdgeTX transmitters
  (RadioMaster TX16S, TX15, Boxer, Zorro; Boxer is the smallest supported screen). Covers USB port selection, SD card .lua push,
  .luac bytecode cache invalidation, macOS Spotlight unmount handling, ExpressLRS VCP passthrough
  backup/flashing, 2.4 GHz Wi-Fi + mDNS link checks, and STM32 500 ms watchdog / Color LCD rules.
  Activate whenever deploying Lua scripts or Backpack firmware to a physical radio or debugging
  real-hardware EdgeTX crashes and display artifacts.
---

# Physical EdgeTX Radio Deployment, Flashing & Hardware Testing

Use this skill when testing `tools/edgetx/SlapRF_*.lua` or `firmware/slaprf_radio_link_backpack` on a physical EdgeTX transmitter. For fast desktop iteration and automated multi-radio video/screenshot capture before pushing to hardware, pair this workflow with [edgetx-radio-lua-simulator](../edgetx-radio-lua-simulator/SKILL.md). When editing Monochrome (`128x64` / `212x64`) scripts (`SlapRF.lua` or `SlapRF/m*.lua`) or debugging Boxer SRAM / bytecode limits, also read [edgetx-mono-sram-optimization](../edgetx-mono-sram-optimization/SKILL.md).

---

## 1. Physical USB Ports & EdgeTX USB Modes

RadioMaster transmitters (such as the **TX16S** and **Boxer**) expose **two** USB-C ports with distinct hardware wiring:

| Port Location | Function | Required Cable |
| :--- | :--- | :--- |
| **Top USB-C Port** | STM32 EdgeTX data port (`USB Storage (SD)` and `USB Serial (VCP)`) | USB-A-to-USB-C cable (or USB-C adapter; some C-to-C cables fail CC resistor detection on older TX16S boards) |
| **Bottom USB-C Port** | 2S Li-Ion balance charger only (no data lines) | Charging only |

Always power the radio **ON** first, plug the data cable into the **Top USB-C Port**, and select the mode matching your task on the EdgeTX popup:
- **`USB Storage (SD)`**: Mounts the SD card (`NO NAME`) and internal flash (`RM TX16S`) as USB mass-storage volumes for deploying `.lua` scripts.
- **`USB Serial (VCP)`**: Exposes a virtual COM / `/dev/cu.usbmodem*` serial port for EdgeTX CLI and ExpressLRS internal TX / TX Backpack passthrough flashing.

---

## 2. Deploying Lua Scripts to the Radio SD Card (`USB Storage (SD)`)

SlapRF ships four grouped EdgeTX Tools scripts in `tools/edgetx/`:

| File | EdgeTX `SYS -> Tools` Menu Entry (`TNS\|...\|TNE`) |
| :--- | :--- |
| `SlapRF_PracDir.lua` | `SlapRF: Practice - Director` |
| `SlapRF_PracPilot.lua` | `SlapRF: Practice - Pilot` |
| `SlapRF_RaceDir.lua` | `SlapRF: Race - Director` |
| `SlapRF_RacePilot.lua` | `SlapRF: Race - Pilot` |

### One-Command Push & Safe Unmount (macOS / Linux)

Run `./scripts/deploy-edgetx.sh` from the repository root once the radio is connected in **`USB Storage (SD)`** mode:

```bash
./scripts/deploy-edgetx.sh
```

Or pass an explicit SD mount path (for example `/media/$USER/EDGETX` on Linux):

```bash
./scripts/deploy-edgetx.sh "/Volumes/NO NAME"
```

### Mandatory SD Card Deployment Rules (Enforced by `scripts/deploy-edgetx.sh`)

1. **Always Delete Cached `.luac` Bytecode Files**:
   - EdgeTX compiles `Foo.lua` into `Foo.luac` on first launch and loads cached `.luac` bytecode on subsequent runs if timestamps collide on FAT32 (2-second FAT timestamp granularity, or unset RTC date `Jan 1 1980`).
   - Always delete `/SCRIPTS/TOOLS/SlapRF*.luac` whenever copying updated `.lua` sources so EdgeTX recompiles fresh bytecode.
2. **Strip macOS AppleDouble `._*` Files**:
   - macOS writes hidden `._SlapRF_*.lua` resource-fork files onto FAT32 volumes. Remove `._SlapRF*` (or run `dot_clean -m`) before unmounting.
3. **Handle macOS Spotlight (`mds` / `mdsync`) Unmount Dissent**:
   - Calling `diskutil eject` or `diskutil unmount` immediately after `cp` often fails with `dissented by PID ... (mds / mdsync)`.
   - Flush writes with `sync`, sleep `2` seconds without touching any files on the volume, and unmount both `/Volumes/NO NAME` and `/Volumes/RM TX16S` before telling the user to unplug USB.
4. **Windows PowerShell Deployment Equivalent**:
   ```powershell
   $sd = "E:\SCRIPTS\TOOLS"
   Remove-Item "$sd\SlapRF*.luac", "$sd\SlapRF.lua" -ErrorAction SilentlyContinue
   Copy-Item .\tools\edgetx\SlapRF_*.lua $sd -Force
   ```

---

## 3. Live Wi-Fi + CRSF Field Link Verification

1. **Start SlapRF on `0.0.0.0:8090` and Advertise `_slaprf._tcp` mDNS**:
   - The ESP8285 TX Backpack (`SlapRF-Link`) discovers the SlapRF server automatically via `_slaprf._tcp.local` mDNS (falling back to cached server IP).
   - `cmd/slaprf -addr 0.0.0.0:8090 -lan` advertises mDNS natively. When testing against `cmd/devserver` on macOS, advertise port `8090` explicitly:
     ```bash
     # Terminal 1: Dev server bound to all interfaces
     go run ./cmd/devserver -web ./web -addr 0.0.0.0:8090

     # Terminal 2 (macOS): Advertise _slaprf._tcp on port 8090
     /usr/bin/dns-sd -R "SlapRF" _slaprf._tcp local 8090
     ```
2. **2.4 GHz Wi-Fi Band Requirement**:
   - Internal ExpressLRS TX Backpacks (`ESP8285` / `ESP32-C3`) operate on **2.4 GHz Wi-Fi only**.
   - Ensure the laptop (`en0`) and the 2.4 GHz SSID share the same L2 subnet without AP client isolation, and verify the active model on the radio has **Internal RF = CRSF** enabled so the TX module and Backpack receive power.
3. **Verify Link Status on the Handset**:
   - On launch, the top-right status pill transitions from `CONNECTING` to `IP <backpack-ip>` once Backpack Wi-Fi associates, and then to emerald `LINK ONLINE` once `/v1/radio/frame` responds (`< 3.5 s` freshness window).

---

## 4. SlapRF Radio Link Backpack Flashing Recipes (OTA & USB VCP)

### macOS Apple Silicon Toolchain Prerequisites

PlatformIO's ESP8266 toolchain (`toolchain-xtensa` / `xtensa-lx106-elf-gcc`) is distributed as an `x86_64` macOS binary. On Apple Silicon Macs, ensure **Rosetta 2** is installed once before running `pio`:

```bash
softwareupdate --install-rosetta --agree-to-license
```

If `pio` is not on your default `$PATH`, invoke the SlapRF virtual-env binary directly at `~/.slaprf/py-bench/bin/pio`.

### Build the Compressed ESP8285 OTA Image

Build `firmware.bin.gz` from `firmware/slaprf_radio_link_backpack`:

```bash
cd firmware/slaprf_radio_link_backpack
PIO=$(command -v pio || echo "$HOME/.slaprf/py-bench/bin/pio")
"$PIO" run -e slaprf_txbp_esp8285
gzip -9 -c .pio/build/slaprf_txbp_esp8285/firmware.bin > .pio/build/slaprf_txbp_esp8285/firmware.bin.gz
```

### Recipe A: LAN Wireless OTA (`slaprf-link-xxxx.local` or `<backpack-ip>`)

When the Backpack is already connected to the local 2.4 GHz Wi-Fi network, inspect live diagnostics (`/status` and `/trace`) and push `firmware.bin.gz` directly over LAN without changing the host computer's Wi-Fi:

```bash
BP_HOST="slaprf-link-9b0d.local" # replace 9b0d with radio's 4-hex suffix, or use LAN IP such as 192.168.1.28
BP_KEY="44F381E29B0D"     # radio's 12-hex ELRS UID (or enable Backpack Wi-Fi Mode in elrsV3.lua)
curl -s -H "X-Backpack-Key: ${BP_KEY}" "http://${BP_HOST}/status"
curl -s -H "X-Backpack-Key: ${BP_KEY}" "http://${BP_HOST}/trace"
curl -s -m 30 -H "X-Backpack-Key: ${BP_KEY}" -F "update=@.pio/build/slaprf_txbp_esp8285/firmware.bin.gz;filename=firmware.bin.gz" "http://${BP_HOST}/update"
# Expected response: {"status":"ok","msg":"Flashed! Rebooting..."}
```

### Recipe B: On-Demand SoftAP Auto-Watcher OTA (`SlapRF Link XXXX` at `10.0.0.1`)

To avoid 2.4 GHz RF interference at race venues, the Backpack **never** auto-starts SoftAP on boot or timeout (matching stock ExpressLRS Backpack behavior). Trigger SoftAP explicitly from the radio via **ExpressLRS Lua -> WiFi Connectivity -> Enable Backpack WiFi**:
- **SSID**: `SlapRF Link XXXX` (last 4 hex digits of the backpack MAC so multiple radios never collide)
- **Password**: `slaprflink` (WPA2-PSK requires at least 8 characters)
- **Backpack IP**: `http://10.0.0.1`

Because switching the developer's Mac/PC Wi-Fi to `SlapRF-Radio-Link` temporarily drops internet connectivity (pausing cloud agent turns until the user switches back), **always start a 600-second background auto-watcher loop BEFORE asking the user to join `SlapRF-Radio-Link`**:

```bash
FW="/path/to/firmware.bin.gz"
for i in $(seq 1 600); do
  ST=$(curl -s -m 1 http://10.0.0.1/status 2>/dev/null || true)
  if [ -n "$ST" ]; then
    echo "Status: $ST"
    curl -s -m 2 http://10.0.0.1/trace 2>/dev/null || true
    RESP=$(curl -s -m 30 -F "update=@${FW};filename=firmware.bin.gz" http://10.0.0.1/update)
    echo "OTA response: $RESP"
    echo "$RESP" | grep -q '"ok"' && exit 0
  fi
  sleep 1
done
exit 1
```

Workflow with the user:
1. Start the background watcher task (`600 s` timeout).
2. Ask the user to power on the radio (with **Internal RF = CRSF**) and connect their laptop Wi-Fi to **`SlapRF-Radio-Link`** (password `expresslrs`).
3. As soon as `10.0.0.1` responds, the watcher captures `/status` + `/trace`, flashes the new firmware in ~3 seconds, and exits `0` automatically.
4. Tell the user immediately when the task completes so they can switch their laptop Wi-Fi back to their main network.

### Recipe C: First-Time / Recovery Flashing Over `USB Serial (VCP)`

When provisioning a stock internal TX Backpack for the first time (or recovering a non-booting Backpack) over EdgeTX USB VCP passthrough:

1. **Prepare the Radio Model Before Connecting USB**:
   - Set **Model Setup -> Internal RF -> Mode = `CRSF`** (baud `400k` or `1.87M`) and **External RF = `OFF`**.
   - Plug into the **Top USB-C Port** and select **`USB Serial (VCP)`** (`/dev/cu.usbmodem*` on macOS, `COMx` on Windows, `/dev/ttyACM*` on Linux).
2. **Back Up Existing Flash Before First Overwrite**:
   - Enter EdgeTX serial passthrough (`serialpassthrough rfmod 0 <baud>` on the EdgeTX CLI prompt) before running `esptool.py read_flash 0x0 0x100000 backup.bin` (for `1 MB` ESP8285) or `0x400000` (for `4 MB` ESP32 internal TX).
   - Keep TX module backups and Backpack backups labeled separately; internal TX modules (ESP32) and TX Backpacks (ESP8285) sit on separate boot pins inside the RF bay.
3. **Protocol Note**:
   - `SlapRF-Link` dedicates RAM and flash to low-latency `54`-byte binary CRSF (`0xCE <-> 0xEA`) <-> HTTP BFF (`/v1/radio/frame`) bridging, local CRSF `0x0F` Wi-Fi management, and MSP `0x0059` VTX channel pushes (while also answering `MSP_ELRS_GET_BACKPACK_VERSION` `0x0010` and embedding the `ESP_TX_BACKPACK` OTA target marker).

---

## 5. Physical EdgeTX STM32 Hardware Pitfalls & Guardrails

Every rule below was root-caused on physical TX16S Color LCD hardware and is enforced automatically by `cmd/edgetx-sim`:

1. **STM32 `500 ms` Watchdog (`Emergency Mode`) Budget (`<= 135` LVGL Ops/Frame)**:
   - On EdgeTX 2.10/2.11 Color LCD (`StandaloneLuaWindow`), `run()` executes synchronously on the UI thread under a hard `500 ms` STM32 Independent Watchdog (`WDG_DURATION = 500` in `watchdog_driver.h`).
   - Every call to `lcd.drawFilledRectangle`, `lcd.drawLine`, `lcd.drawFilledCircle`, or `lcd.drawText` on a standalone Lua canvas invokes `lv_canvas_draw_*`, which allocates and tears down a temporary LVGL fake display (`init_fake_disp` + `malloc` + `free`). Exceeding ~`170` LVGL canvas calls in one `run()` frame stalls the UI thread past `500 ms` and reboots the radio into **Emergency Mode**.
   - **Rule**: Draw rounded boxes (`drawBox`) with only **2** `lcd.drawFilledRectangle` calls (`bord` + `bg`) plus direct-RAM `lcd.drawPoint` corner sculpting (`BitmapBuffer::drawPixel` writes `*p = value` directly to SDRAM with zero LVGL overhead), and gate idle `event == 0` redraws with `uiDirty` + a `200 ms` heartbeat.
2. **Never Combine `BOLD` With Size Flags on Color LCD**:
   - On EdgeTX Color LCD (`gui/colorlcd/fonts.h`), font sizes are an exclusive 4-bit index (`STD=0x0000`, `BOLD=0x0100`, `TINSIZE=0x0200`, `SMLSIZE=0x0300`, `MIDSIZE=0x0400`, `DBLSIZE=0x0500`), not a bitmask.
   - Writing `SMLSIZE + BOLD` (`0x0300 + 0x0100 = 0x0400`) shifts the font index to giant `MIDSIZE` (`24 pt`) and overflows containers. Use `BOLD` only for standard-size bold text.
3. **Never Use `lcd.drawFilledCircle` for Rounded Box Corners**:
   - On EdgeTX 2.11 LVGL (`lv_canvas_draw_arc`), `lcd.drawFilledCircle` renders a 360-degree anti-aliased circle whose inner arc leaves four visible circular rings inside button corners. Reserve `lcd.drawFilledCircle` strictly for standalone `2-4 px` status dots.
4. **Calibrated Physical TX16S Typography & Icon Spacing**:
   - Use `SMLSIZE` (`13 pt` Roboto) rather than microscopic `TINSIZE` (`9 pt`) for UI pills and IP/callsign chips.
   - Use physical TX16S optical cap-box heights in `vcenter(y, h, fh)` (`FH_TIN = 9`, `FH_SML = 17`, `FH_STD = 20`, `FH_MID = 29`, `FH_DBL = 36`).
   - In icon action buttons (`addIconBtn`), measure label width via `lcd.sizeText(lbl, szFl)` and draw the label **left-aligned** (`fg + szFl`, without `CENTER`) after a `10 px` gap so wide uppercase Roboto glyphs never expand leftward into the icon.
5. **Staggered `loadScript("bt")` Precompilation & Post-USB-Storage Reboot Rule**:
   - Load modules with `loadScript(path, "bt")` staggered one module per tick (with draw frames separated from `loadScript` frames and zero post-`loadScript` calls in the same tick) so EdgeTX compiles and caches stripped `.luac` bytecode during the boot splash screen on both Color and Monochrome radios, and keep `.metadata_never_index` on the SD root so macOS Spotlight (`mds`) does not block `diskutil unmount`.
   - On EdgeTX `2.7.1`, always power-cycle the radio after unplugging from `USB Storage (SD)` before launching Tools scripts (avoids EdgeTX `2.7.1`'s FatFs SDIO remount crash).
6. **EdgeTX `54`-Byte CRSF Limit, `outputTelemetryBuffer` Contention & ESP8285 Scan Deferral**:
   - Backpack-to-radio CRSF payloads (`sendCrsfToRadio`) must be **at most `54` bytes** (`60` wire bytes total); `56`-byte payloads are silently dropped by EdgeTX's Lua CRSF FIFO.
   - Always check the boolean return value of `crossfireTelemetryPush(0x2D, pkt)`: when `outputTelemetryBuffer.isAvailable()` is `false`, retry in `20 ms` without decrementing wire retry attempts, and pause background `CMD_POLL` traffic whenever a command retry is active or the keyboard is open.
   - On ESP8285 NonOS SDK, never call `WiFi.begin()` while `WiFi.scanComplete() == WIFI_SCAN_RUNNING`; defer `WiFi.begin()` until the in-flight channel scan finishes and tear down SoftAP (`WiFi.softAPdisconnect(true)` -> `WIFI_STA`) during association.
7. **Touch Keyboard Responsiveness & Audible Key Clicks**:
   - Fire typing keys immediately on `EVT_TOUCH_FIRST` (swallowing the matching finger-up `TAP`/`BREAK`), do zero redraws on `EVT_TOUCH_SLIDE` or idle keyboard ticks, and use `playTone(1560, 34, 0, PLAY_NOW, -18)` (`>= 30 ms` + `PLAY_NOW`) so key taps remain crisp and audible even when EdgeTX `Beep Length` is set to `Short` or `Extra Short`.
8. **Pre-Flight Check Before Copying to SD Card**:
   ```bash
   go test ./cmd/edgetx-sim ./internal/api -run "TestSimulator|TestRadio" -count=1
   ```
   Also validate Lua + CRSF buffer contention offline before mounting the radio SD card.
