---
title: Troubleshooting
description: "Quick diagnostics and fixes for USB firmware flashing, 2.4 GHz wireless Spoke links, power banks, and 5.8 GHz gate crossing detection."
weight: 3
---

Quick diagnostics and fixes for USB flashing, wireless connectivity, power supplies, and gate detection.

{{< board-selector >}}

## USB & Flashing

### USB Port Missing

If your `ESP32-C5` board does not appear in the browser serial port chooser:

1. Swap to a known USB-C data cable (many bundled cables are charge-only with no data wires).
2. Plug directly into your Android phone (using the SlapRF app) or a computer USB port rather than an unpowered hub or dock (use desktop Chrome, Edge, or Opera if flashing from a web browser).
3. On Linux, confirm your user is in the `dialout` or `uucp` group so `/dev/ttyACM0` can be opened.
4. If a board is unresponsive, hold the tiny `BOOT` button (`B`) while plugging in USB-C, release `BOOT`, and click **Flash to USB**:

{{< board-only id="xiao_c5" >}}
{{< themed-image light="/images/xiao-c5-boot.jpg" dark="/images/xiao-c5-boot-dark.jpg" alt="Seeed Studio XIAO ESP32-C5 BOOT Button Location" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
{{< themed-image light="/images/c5-zero-boot.jpg" dark="/images/c5-zero-boot-dark.jpg" alt="Waveshare ESP32-C5-Zero BOOT Button Location" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
{{< themed-image light="/images/c5-mini-kit-boot.jpg" dark="/images/c5-mini-kit-boot-dark.jpg" alt="Waveshare ESP32-C5-MINI-KIT BOOT Button Location" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
{{< themed-image light="/images/c5-pico-boot.jpg" dark="/images/c5-pico-boot-dark.jpg" alt="Waveshare ESP32-C5-Pico BOOT Button Location" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
> [!IMPORTANT]
> On the Waveshare ESP32-C5-WIFI6-KIT, make sure your USB-C cable is plugged into the port labeled **`USB`** (next to **`RST`**), not the `UART` port next to `BOOT`. SlapRF flashes and streams over the native `USB` port (`303A:1001`).

{{< themed-image light="/images/c5-wifi6-kit-boot.jpg" dark="/images/c5-wifi6-kit-boot-dark.jpg" alt="Waveshare ESP32-C5-WIFI6-KIT BOOT Button Location" >}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
> [!IMPORTANT]
> Plug your USB-C data cable into the top **USB-C** port (`USB & Power`, `USB Single Serial`), not the lower USB-A host port. After flashing finishes, keep USB-C connected for `10 to 15 seconds` so the board completes its onboard `ESP32-C5` coprocessor update.

{{< themed-image light="/images/p4-nano-wifi6-db-boot.jpg" dark="/images/p4-nano-wifi6-db-boot-dark.jpg" alt="Waveshare ESP32-P4-NANO-WIFI6-DB BOOT Button Location" >}}
{{< /board-only >}}

### Interrupted Flash

If flashing halts partway through or boards reset randomly on USB, unplug any extra XIAO boards so only one board is connected at a time. Multiple ESP32-C5 radios calibrating on 2.4 GHz simultaneously can droop a shared laptop `5 V` rail.

## Wireless Hubs & Spokes

### Bluetooth Hub Not Found

If your phone or laptop does not discover the Bluetooth Hub in **Network**:

1. Verify the board was flashed as a **Bluetooth Hub** and shows either Pairing Mode (fast yellow double-blink or `2 Hz` blue blink) or Waiting for Link (`1 Hz` slow blink).
2. Open **Network** and confirm the **Timing system** dropdown is set to **SlapRF (Bluetooth)** (if another timer is active, click **Disconnect** first to unlock the dropdown).
3. Disconnect any other phone or browser tab already linked to the Hub (BLE advertising pauses while an active host is connected). To switch the Hub to a new phone, computer, or Raspberry Pi, click **Forget Device** in **Network** while connected on the old device, or hold `BOOT` on the Hub for `3.0 s` until the rapid LED burst clears the previous bond.
4. On Linux, SlapRF powers on the default BlueZ adapter automatically. If your host has more than one Bluetooth controller, run `bluetoothctl list` and set `SLAPRF_BLE_ADAPTER=hci1` (or your active adapter name) if needed.

### Wi-Fi Hub Not Found

If **Connect** or **Discover** in **Network** (`SlapRF (Wi-Fi)`) does not find your Wi-Fi Hub:

1. Verify the Hub (`H1`) was flashed with **Create Hotspot** or **Join Wi-Fi Network** in **Flasher**, and that **Timing system** in **Network** is set to **`SlapRF (Wi-Fi)`**.
2. In **Create Hotspot** mode, open your operating system Wi-Fi settings and join the Hub's `2.4 GHz` network (`SlapRF-H1-xxxx` or your custom **Wi-Fi Network ID**), then click **Connect**.
3. In **Join Wi-Fi Network** mode, confirm the router broadcasts a `2.4 GHz` network (not `5 GHz`-only) with client isolation turned off, connect your phone, tablet, or computer to the same network, and click **Discover**.
4. Disconnect any other phone, tablet, or laptop already connected to the Hub. A SlapRF Wi-Fi Hub allows only one active host connection at a time so nearby devices cannot take over race control.

### Raspberry Pi Bluetooth Fails to Connect or Drops

On Raspberry Pi 4 (`CYW43455`, and other Raspberry Pi models with a shared wireless chip), `2.4 GHz` Wi-Fi and Bluetooth LE share a single onboard `2.4 GHz` radio and unshielded PCB antenna. Both `2.4 GHz` Wi-Fi traffic and close-range RF overload block Bluetooth Hub (`slaprf_ble`) connections (`le-connection-abort-by-local`):

1. **Do not use `2.4 GHz` Wi-Fi on the Raspberry Pi.** Connect the Pi to **`5 GHz` Wi-Fi or wired Ethernet** and disable `2.4 GHz` Wi-Fi autoconnect so live browser traffic does not preempt Bluetooth LE packets:
   ```bash
   # Check active Wi-Fi frequency (~5xxx MHz = 5 GHz, ~24xx MHz = 2.4 GHz)
   nmcli -f IN-USE,SSID,CHAN,FREQ dev wifi
   # Disable autoconnect on a 2.4 GHz network profile
   sudo nmcli connection modify "<2.4GHz-SSID>" connection.autoconnect no
   ```
   If only `2.4 GHz` Wi-Fi is available at your track, re-flash the Hub (`H1`) in **USB cable** mode and connect it to the Raspberry Pi with a USB-C data cable instead of Bluetooth.
2. **Move the Hub `30 cm` to `1 m` (`1` to `3 ft`) away from the Raspberry Pi.** Setting the XIAO ESP32-C5 whip antenna within a few inches of the Raspberry Pi drives `2.4 GHz` RSSI above `-30 dBm`, saturating the Pi's receiver and dropping GATT handshakes.
3. **Use a dedicated `5 V / 3 A` USB-C power supply.** Do not power both a Raspberry Pi and XIAO ESP32-C5 timers from the same computer USB hub, as `2.4 GHz` radio calibration bursts can droop a shared `5 V` rail.

### Spoke Stays Offline

If a Spoke (`T1`-`T6`) blinks slowly at `1 Hz` and stays offline in **Network**:

1. Power on the Hub (`H1`) first and verify it is online.
2. Re-flash the Hub and all Spokes from the same SlapRF release so their ESP-NOW packet versions match.
3. Check the `2.4 / 5 GHz` antenna setup on both boards and verify that no two Spokes share the same slot ID (`T1`-`T6`):

{{< board-only id="xiao_c5" >}}
{{< themed-image light="/images/xiao-c5-antenna.jpg" dark="/images/xiao-c5-antenna-dark.jpg" alt="XIAO ESP32-C5 U.FL Antenna Socket" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
> [!IMPORTANT]
> On the Waveshare ESP32-C5-Zero, confirm that **5.8 GHz antenna** in **Flasher** matches your board: use **Onboard ceramic** when the `IPEX-1` socket is empty, or **External U.FL / IPEX** only when an external antenna is snapped onto `IPEX-1`.

{{< themed-image light="/images/c5-zero-antenna.jpg" dark="/images/c5-zero-antenna-dark.jpg" alt="Waveshare ESP32-C5-Zero Dual Antenna Paths" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
> [!IMPORTANT]
> If you have the `-U` external-antenna version of the Waveshare ESP32-C5-MINI-KIT (`ESP32-C5-MINI-KIT-U`), verify that the dual-band `IPEX-4` (`MHF4`) antenna is clicked onto the module socket.

{{< themed-image light="/images/c5-mini-kit-antenna.jpg" dark="/images/c5-mini-kit-antenna-dark.jpg" alt="Waveshare ESP32-C5-MINI-KIT IPEX-4 Antenna Socket" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
> [!IMPORTANT]
> If you have the `-U` external-antenna version of the Waveshare ESP32-C5-Pico (`ESP32-C5-Pico-U`), verify that the dual-band `IPEX-4` (`MHF4`) antenna is clicked onto the module socket.

{{< themed-image light="/images/c5-pico-antenna.jpg" dark="/images/c5-pico-antenna-dark.jpg" alt="Waveshare ESP32-C5-Pico IPEX-4 Antenna Socket" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
> [!IMPORTANT]
> If you have the `-U` or `-UM` external-antenna version of the Waveshare ESP32-C5-WIFI6-KIT (`ESP32-C5-WROOM-1U`), verify that the dual-band `U.FL` antenna is clicked onto the module socket. Standard `WROOM-1` boards use the built-in PCB antenna with no external cable needed.
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
> [!IMPORTANT]
> Verify that the included dual-band `2.4 / 5 GHz` `IPEX-4` (`MHF4`) antenna is clicked firmly onto the onboard `ESP32-C5-MINI-1U` socket. Without the antenna attached, both `5.8 GHz` VTX sensitivity and `2.4 GHz` Spoke range drop sharply.

{{< themed-image light="/images/p4-nano-wifi6-db-antenna.jpg" dark="/images/p4-nano-wifi6-db-antenna-dark.jpg" alt="Waveshare ESP32-P4-NANO-WIFI6-DB IPEX-4 Antenna Socket" >}}
{{< /board-only >}}

### Power Bank Shutoff

Because a XIAO ESP32-C5 draws under `100 mA`, some phone power banks assume nothing is connected and shut off after 30 to 60 seconds. Power gate timers from a 3S-6S LiPo pack with an XT60-to-USB-C `5 V` BEC (which never auto-sleeps), or enable trickle-charge mode on your power bank.

### PoE Hub or Ethernet Bridge Not Discovered

If **Discover** in **Network** (`SlapRF (Network)` or `FPVGate (Network)`) does not list your `Waveshare ESP32-P4-NANO-WIFI6-DB` PoE Hub (or `ESP32-P4-WIFI6-POE-ETH` / `ESP32-S3-ETH` bridge):

1. If you plugged the Ethernet cable directly into your computer or an unmanaged PoE switch with no DHCP router, wait 5 to 15 seconds after link-up so both sides assign **`169.254.x.x`** Link-Local Auto-IP addresses, then click **Discover** again. Confirm your computer's Ethernet adapter is set to **Automatic (DHCP)** rather than a mismatched static subnet.
2. Verify both the red `USER` power LED and the RJ45 link LEDs are lit. On `ESP32-P4-NANO-WIFI6-DB`, confirm the snap-on **`PoE Module (C)`** is seated on both the 4-pin `PoE` header and 2-pin `5V/GND` header and that the board was flashed with **Gate Timer -> Hub -> Ethernet / PoE**.
3. If you are using the 2-board `ESP32-P4-WIFI6-POE-ETH` bridge instead, confirm Hub `H1` is plugged into the **USB-A** port with a USB data cable and flashed with the `USB cable` Hub image.
4. Once connected, open the **PoE Bridge** tab if you want to assign a fixed Static IPv4 address (for example `192.168.10.50`) or inspect onboard `ESP32-C5` coprocessor status. See [PoE Ethernet](../../hardware/poe-bridge/).

## Gate Detection

### False Adjacent Laps

If flying on a nearby lane triggers laps on an adjacent gate:

1. Fly 2 to 3 clean passes through the gate and click **Calibrate**, or open **Fine-tune** and raise the Enter threshold closer to `0 dBm` (for example, `-58 dBm` to `-50 dBm`).
2. Set **Min Lap Time** just below your fastest realistic lap on the track.
3. On tight tracks, set the timer inside a shallow open-top metal cup or foil-lined tray under the gate to block side-lobe RF from neighboring lanes.

### Missed Fast Passes

If high-speed passes through a gate do not register:

1. Confirm the pilot's channel in **Pilots** matches the exact VTX band and frequency (and that Pit Mode is off).
2. Remove inactive pilot slots from the session so timers sweep fewer frequencies and sample each active pilot faster.
3. Open **Fine-tune** on that gate timer and lower the Enter threshold slightly (for example, `-48 dBm` to `-55 dBm`).

## Diagnostic Logs

### In-App Operational Logs

SlapRF records user actions, race and practice events, completed laps, and hardware link transitions in a rolling `slaprf.log` file alongside the app on desktop, Android, and iOS (and in a bounded `1,000`-line in-memory buffer in standalone Browser Demo Mode), tagging simulated activity with `[SIM]`:

1. Open **Settings** and scroll to the **Diagnostics** section at the bottom of the page.
2. Change the log level from `INFO (default)` to `DEBUG` or `TRACE` before reproducing an issue.
3. Click **Download** to save `slaprf-YYYY-MM-DD.log` for inspection or bug reports, then switch the level back to `INFO (default)`.

### Android App Does Not Open

If the Android app closes immediately or fails to open from the launcher:

1. If the **SlapRF Startup Diagnostic** screen appears, tap **Share Log** or **Save File...** to save `slaprf-startup-log.txt`.
2. If no screen appears, tap the **SlapRF** app icon one more time so SlapRF exports the previous failed launch trace to **`Downloads/slaprf-startup-log.txt`**.
3. Open the Android **Files** app, select **Downloads**, and locate `slaprf-startup-log.txt` (this file records the Android build, startup checkpoints, native exit reason, and `slaprf.log` tail with no personal race data).
4. Open a bug report on [GitHub Issues](https://github.com/kaack/SlapRF/issues/new) and attach `slaprf-startup-log.txt`.
