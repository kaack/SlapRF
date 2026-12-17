---
title: Status LED Patterns
description: "Visual blink and RGB color reference for Hub, Spoke, and PoE Bridge status LEDs on SlapRF ESP32-C5 FPV gate timers."
weight: 5
---

Every SlapRF gate timer drives its onboard status LED from an independent `10 ms` hardware timer in the firmware, keeping status feedback exact regardless of channel sweep load.

{{< board-selector >}}

{{< board-only id="xiao_c5" >}}
The Seeed Studio XIAO ESP32-C5 uses a single yellow user LED (`L`, top-right beside USB-C), encoding operational state into crisp pulse rhythms:

{{< themed-image light="/images/xiao-c5-led.jpg" dark="/images/xiao-c5-led-dark.jpg" alt="Seeed Studio XIAO ESP32-C5 Status LED Location" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
The Waveshare ESP32-C5-Zero uses an onboard RGB LED (below the `R` button on the right side of the PCB), pairing distinct colors with simple solid or blink cadences so you can read board state at a glance without counting blips:

{{< themed-image light="/images/c5-zero-led.jpg" dark="/images/c5-zero-led-dark.jpg" alt="Waveshare ESP32-C5-Zero RGB LED Location" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
The Waveshare ESP32-C5-MINI-KIT uses an onboard RGB status LED (`RGB`, on the left side of the USB-C port above `RESET`), pairing distinct colors with simple solid or blink cadences:

{{< themed-image light="/images/c5-mini-kit-led.jpg" dark="/images/c5-mini-kit-led-dark.jpg" alt="Waveshare ESP32-C5-MINI-KIT RGB Status LED Location" >}}

> [!NOTE]
> The ESP32-C5-MINI-KIT also has a separate **`CHG`** battery-charger indicator LED on the right side above `BOOT`. Read SlapRF operational status from the **`RGB`** LED on the left side above `RESET`.
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
The Waveshare ESP32-C5-Pico uses an onboard RGB status LED (`RGB`, centered directly above the USB-C port), pairing distinct colors with simple solid or blink cadences:

{{< themed-image light="/images/c5-pico-led.jpg" dark="/images/c5-pico-led-dark.jpg" alt="Waveshare ESP32-C5-Pico RGB Status LED Location" >}}

> [!NOTE]
> The ESP32-C5-Pico also has hardwired **`PWR`** (red power LED on the right side of the USB-C port) and **`CHG`** (green battery-charger LED on the left side of the USB-C port) indicators. Read SlapRF operational status from the centered **`RGB`** LED right above the USB-C port.
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
The Waveshare ESP32-C5-WIFI6-KIT uses an onboard RGB LED (`RGB`, centered right between the `USB` and `UART` Type-C ports), pairing the same colors and simple cadences as the ESP32-C5-Zero:

{{< themed-image light="/images/c5-wifi6-kit-led.jpg" dark="/images/c5-wifi6-kit-led-dark.jpg" alt="Waveshare ESP32-C5-WIFI6-KIT RGB LED Location" >}}

> [!NOTE]
> The ESP32-C5-WIFI6-KIT also has two small hardwired power/charger indicator LEDs that cannot be turned off in software: **`PWR`** (red power LED next to `RST`) and **`CHG`** (green battery-charger LED next to `BOOT`). Read SlapRF status from the **`RGB`** LED centered between the `USB` and `UART` Type-C ports.
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
The Waveshare ESP32-P4-NANO-WIFI6-DB does not include a software-controlled user or RGB LED. Instead, it provides a hardwired red **`5 V` Power LED** (silkscreened `USER` next to the USB-C port) and built-in **RJ45 Ethernet Link & Activity LEDs**:

{{< themed-image light="/images/p4-nano-wifi6-db-led.jpg" dark="/images/p4-nano-wifi6-db-led-dark.jpg" alt="Waveshare ESP32-P4-NANO-WIFI6-DB Power and RJ45 LEDs" >}}

> [!NOTE]
> Even though the top SMD LED is silkscreened `USER`, it is wired directly to the `5 V` power rail on the PCB and stays solid red whenever `5 V` USB-C or `802.3af` PoE power is present. Check live Hub, Spoke, and onboard `ESP32-C5` coprocessor state in the **Network** and **PoE Bridge** screens of the SlapRF app.
{{< /board-only >}}

## Normal Operation

{{< board-only id="xiao_c5" >}}
{{< led-pattern
  id="hub-active"
  title="Hub Ready & Active"
  roles="USB Hub · Wi-Fi Hub · Connected Bluetooth Hub"
  summary="Single 70 ms blip every 2.0 seconds"
  timing="70 ms ON · 1930 ms OFF (2000 ms cycle)"
  window="2000"
  pulses="0-70"
>}}
The Hub (`H1`) passed its 5.8 GHz radio self-check and is ready for timing. On a USB Hub or Wi-Fi Hub, this pattern starts immediately after boot. On a Bluetooth Hub, it appears once your paired phone or laptop connects and authenticates over Bluetooth LE.
{{< /led-pattern >}}

{{< led-pattern
  id="spoke-joined"
  title="Spoke Joined & Synced"
  roles="Spoke (T1 to T6)"
  summary="Double 70 ms blip every 2.0 seconds"
  timing="70 ms ON · 150 ms OFF · 70 ms ON · 1710 ms OFF (2000 ms cycle)"
  window="2000"
  pulses="0-70,220-290"
>}}
The wireless Spoke locked onto the Hub's 2.4 GHz ESP-NOW beacon within the last `2.5 s`, synchronized its clock, and is streaming 5.8 GHz RSSI sweeps to the Hub.
{{< /led-pattern >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero waveshare_c5_mini_kit waveshare_c5_pico waveshare_c5_wifi6_kit" >}}
{{< led-pattern
  id="rgb-solid"
  color="green"
  title="Hub Ready & Active (Solid Green)"
  roles="USB Hub · Wi-Fi Hub · Connected Bluetooth Hub"
  summary="Steady green (continuous ON)"
  timing="Solid green while ready (zero RMT bus traffic during sweeps)"
  window="2000"
  pulses="solid"
>}}
The Hub (`H1`) passed its 5.8 GHz radio self-check and is ready for timing. On a USB Hub or Wi-Fi Hub, solid green lights immediately after boot. On a Bluetooth Hub, solid green lights as soon as your paired phone or laptop connects and authenticates.
{{< /led-pattern >}}

{{< led-pattern
  id="rgb-solid"
  color="cyan"
  title="Spoke Joined & Synced (Solid Cyan)"
  roles="Spoke (T1 to T6)"
  summary="Steady cyan (continuous ON)"
  timing="Solid cyan while locked onto Hub beacon"
  window="2000"
  pulses="solid"
>}}
The wireless Spoke locked onto the Hub's 2.4 GHz ESP-NOW beacon within the last `2.5 s`, synchronized its TDMA slot, and is streaming 5.8 GHz RSSI sweeps. Solid cyan distinguishes Spokes from the solid green Hub (`H1`).
{{< /led-pattern >}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
| Hardware Indicator / Screen | Normal State |
| :--- | :--- |
| **Red Power LED (`USER`)** | **Solid red** whenever `5 V` power is supplied over `802.3af` PoE (`PoE Module (C)`) or `USB-C`. |
| **RJ45 Link & Activity LEDs** | **Solid link + blinking activity** when connected to a `100 Mbps` PoE switch, router, or computer Ethernet port. |
| **SlapRF App (`Network` & `PoE Bridge`)** | Shows Hub `H1` **Active** with live RSSI bars, `100 Mbps` link status, IPv4 address, and onboard `ESP32-C5` coprocessor status (`Online`). |
{{< /board-only >}}

## Pairing & Search

{{< board-only id="xiao_c5" >}}
{{< led-pattern
  id="ble-pairing"
  title="Bluetooth Hub: Pairing Mode (Unclaimed)"
  roles="Bluetooth Hub"
  summary="Fast double-blink every 1.0 second"
  timing="80 ms ON · 100 ms OFF · 80 ms ON · 740 ms OFF (1000 ms cycle)"
  window="2000"
  pulses="0-80,180-260,1000-1080,1180-1260"
>}}
The Bluetooth Hub has no saved host bond yet and is open for Claim-on-Pair. Open **Network** in the SlapRF app and connect; the first device to connect claims the Hub so nearby spectators cannot take over your timer at the field.
{{< /led-pattern >}}

{{< led-pattern
  id="waiting-1hz"
  title="Waiting for Link (1 Hz Slow Blink)"
  roles="Spoke Searching · Paired Bluetooth Hub Disconnected"
  summary="Steady 1 Hz blink (50% duty cycle)"
  timing="500 ms ON · 500 ms OFF (1000 ms cycle)"
  window="2000"
  pulses="0-500,1000-1500"
>}}
On a Spoke (`T1`-`T6`), the board is searching for a Hub over 2.4 GHz ESP-NOW. On a claimed Bluetooth Hub (`H1`), the board is advertising over Bluetooth LE and waiting for its paired phone or laptop to reconnect.
{{< /led-pattern >}}

{{< led-pattern
  id="boot-reset"
  title="Clear Bluetooth Pairing (Hold BOOT for 3.0 s)"
  roles="Bluetooth Hub"
  summary="Solid ON while holding BOOT -> 800 ms rapid burst -> Pairing Mode"
  timing="Hold BOOT 3.0 s (Solid ON) -> 60 ms ON / 60 ms OFF burst (800 ms) -> Pairing Mode"
  window="4800"
  pulses="300-3000,3060-3120,3180-3240,3300-3360,3420-3480,3540-3600,3660-3720,3800-3880,3980-4060"
>}}
To pair a claimed Bluetooth Hub with a different phone or laptop, hold the `BOOT` button while powered. The yellow LED stays solid ON while held, flashes a rapid `800 ms` burst at `3.0 s` when the saved host key is cleared, and enters Pairing Mode.
{{< /led-pattern >}}

{{< themed-image light="/images/xiao-c5-boot.jpg" dark="/images/xiao-c5-boot-dark.jpg" alt="Seeed Studio XIAO ESP32-C5 BOOT Button Location" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero waveshare_c5_mini_kit waveshare_c5_pico waveshare_c5_wifi6_kit" >}}
{{< led-pattern
  id="rgb-2hz"
  color="blue"
  title="Bluetooth Hub: Pairing Mode (2 Hz Blue Blink)"
  roles="Bluetooth Hub"
  summary="Blue 2 Hz blink (250 ms ON · 250 ms OFF)"
  timing="250 ms ON · 250 ms OFF (500 ms cycle)"
  window="2000"
  pulses="0-250,500-750,1000-1250,1500-1750"
>}}
The Bluetooth Hub has no saved host bond yet and is open for Claim-on-Pair. Open **Network** in the SlapRF app and connect; the LED turns solid green once claimed.
{{< /led-pattern >}}

{{< led-pattern
  id="rgb-1hz"
  color="amber"
  title="Waiting for Link (1 Hz Amber Blink)"
  roles="Spoke Searching · Paired Bluetooth Hub Disconnected"
  summary="Amber 1 Hz slow blink (500 ms ON · 500 ms OFF)"
  timing="500 ms ON · 500 ms OFF (1000 ms cycle)"
  window="2000"
  pulses="0-500,1000-1500"
>}}
On a Spoke (`T1`-`T6`), the board is searching for Hub `H1` over 2.4 GHz ESP-NOW (turning solid cyan once joined). On a claimed Bluetooth Hub (`H1`), the board is advertising over Bluetooth LE and waiting for its paired phone or laptop to reconnect (turning solid green once connected).
{{< /led-pattern >}}

{{< led-pattern
  id="rgb-boot-reset"
  color="blue"
  title="Clear Bluetooth Pairing (Hold BOOT for 3.0 s)"
  roles="Bluetooth Hub"
  summary="Solid blue while holding BOOT -> 800 ms rapid blue flash -> 2 Hz Pairing Mode"
  timing="Hold BOOT 3.0 s (Solid Blue) -> 60 ms ON / 60 ms OFF burst (800 ms) -> Pairing Mode"
  window="4800"
  pulses="300-3000,3060-3120,3180-3240,3300-3360,3420-3480,3540-3600,3660-3720,3800-3880,3980-4060"
>}}
To pair a claimed Bluetooth Hub with a different phone or laptop, hold the `BOOT` button while powered. The RGB LED lights solid blue while held, flashes a rapid blue burst at `3.0 s` when the saved host key is cleared, and enters `2 Hz` blue Pairing Mode.
{{< /led-pattern >}}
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
{{< themed-image light="/images/c5-wifi6-kit-boot.jpg" dark="/images/c5-wifi6-kit-boot-dark.jpg" alt="Waveshare ESP32-C5-WIFI6-KIT BOOT Button Location" >}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
When flashed as a **Bluetooth Hub**, the `ESP32-P4-NANO-WIFI6-DB` advertises for Claim-on-Pair automatically after boot (without an LED blink pattern). To clear a saved Bluetooth bond and pair with a different phone or computer, click **Forget Device** in **Network** while connected, or re-flash the board in **Flasher**.

{{< themed-image light="/images/p4-nano-wifi6-db-boot.jpg" dark="/images/p4-nano-wifi6-db-boot-dark.jpg" alt="Waveshare ESP32-P4-NANO-WIFI6-DB BOOT Button Location" >}}
{{< /board-only >}}

## Diagnostics & Faults

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Because the `ESP32-P4-NANO-WIFI6-DB` has no programmable RGB LED, check diagnostic state directly in the SlapRF app:

| Screen | What It Shows |
| :--- | :--- |
| **Network (`SlapRF (Network)` / `USB`)** | Live `5.8 GHz` RSSI bars, Hub `H1` online badge, and paired wireless Spokes (`T1` to `T6`). |
| **PoE Bridge (`#/poe`)** | `100 Mbps` Ethernet link state, active IPv4 address (`DHCP`, `169.254.x.x`, or Static), onboard `ESP32-C5` coprocessor health (`Online` / `Updating`), and 1-click coprocessor or PoE Hub restart buttons. |
| **Debug (`#/debug`)** | Live `5.8 GHz` Raceband spectrum scan, waterfall chart, and raw console telemetry (`STATUS?`, `BRIDGE?`). |
{{< /board-only >}}

{{< board-only id="xiao_c5" >}}
{{< led-pattern
  id="identify"
  title="Identify Timer (Find My Gate)"
  roles="All Boards"
  summary="3 quick 50 ms flashes followed by a 350 ms pause"
  timing="3 x (50 ms ON · 50 ms OFF) + 300 ms extra dark pause (600 ms cycle)"
  window="2000"
  pulses="0-50,100-150,200-250,600-650,700-750,800-850,1200-1250,1300-1350,1400-1450,1800-1850,1900-1950"
>}}
Triggered when you click **Identify** on a timer in the SlapRF UI to locate which physical board corresponds to `H1`, `T1`, or `T2`. The `350 ms` pause between 3-flash groups distinguishes it from the continuous `10 Hz` fault strobe.
{{< /led-pattern >}}

{{< led-pattern
  id="diag-5hz"
  title="Live Spectrum / Debug Stream Active (5 Hz)"
  roles="All Boards"
  summary="Steady 5 Hz fast blink"
  timing="100 ms ON · 100 ms OFF (200 ms cycle)"
  window="2000"
  pulses="0-100,200-300,400-500,600-700,800-900,1000-1100,1200-1300,1400-1500,1600-1700,1800-1900"
>}}
Indicates an active diagnostic `LIVE` or wideband 5.8 GHz spectrum `SCAN LIVE` stream over the USB, Wi-Fi, or Bluetooth console.
{{< /led-pattern >}}

{{< led-pattern
  id="fault-10hz"
  title="5.8 GHz Radio Self-Check Fault (10 Hz)"
  roles="All Boards"
  summary="Continuous 10 Hz rapid strobe (no pause)"
  timing="50 ms ON · 50 ms OFF continuous (100 ms cycle)"
  window="2000"
  pulses="0-50,100-150,200-250,300-350,400-450,500-550,600-650,700-750,800-850,900-950,1000-1050,1100-1150,1200-1250,1300-1350,1400-1450,1500-1550,1600-1650,1700-1750,1800-1850,1900-1950"
>}}
The ESP32-C5 5.8 GHz radio path failed its boot or runtime health check (`!rf_ok`). Unplug power for 5 seconds, verify stable `5 V` supply voltage, and re-flash the latest SlapRF firmware if the strobe continues.
{{< /led-pattern >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero waveshare_c5_mini_kit waveshare_c5_pico waveshare_c5_wifi6_kit" >}}
{{< led-pattern
  id="rgb-5hz"
  color="white"
  title="Identify Timer (5 Hz Bright White Strobe)"
  roles="All Boards"
  summary="Bright white 5 Hz strobe (100 ms ON · 100 ms OFF)"
  timing="100 ms ON · 100 ms OFF (200 ms cycle)"
  window="2000"
  pulses="0-100,200-300,400-500,600-700,800-900,1000-1100,1200-1300,1400-1500,1600-1700,1800-1900"
>}}
Triggered when you click **Identify** on a timer in the SlapRF UI to spot which physical gate timer corresponds to `H1`, `T1`, or `T2` across the field.
{{< /led-pattern >}}

{{< led-pattern
  id="rgb-2hz"
  color="purple"
  title="Live Spectrum / Debug Stream Active (2 Hz Purple Blink)"
  roles="All Boards"
  summary="Purple 2 Hz blink (250 ms ON · 250 ms OFF)"
  timing="250 ms ON · 250 ms OFF (500 ms cycle)"
  window="2000"
  pulses="0-250,500-750,1000-1250,1500-1750"
>}}
Indicates an active diagnostic `LIVE` or wideband 5.8 GHz spectrum `SCAN LIVE` stream over the USB, Wi-Fi, or Bluetooth console.
{{< /led-pattern >}}

{{< led-pattern
  id="rgb-5hz"
  color="red"
  title="5.8 GHz Radio Self-Check Fault (5 Hz Red Blink)"
  roles="All Boards"
  summary="Red 5 Hz fast blink (100 ms ON · 100 ms OFF)"
  timing="100 ms ON · 100 ms OFF continuous (200 ms cycle)"
  window="2000"
  pulses="0-100,200-300,400-500,600-700,800-900,1000-1100,1200-1300,1400-1500,1600-1700,1800-1900"
>}}
The ESP32-C5 5.8 GHz radio path failed its boot or runtime health check (`!rf_ok`). Unplug power for 5 seconds, connect to a regulated `5 V / 500 mA` supply, and re-flash the latest SlapRF firmware if the red blink continues.
{{< /led-pattern >}}
{{< /board-only >}}
