---
title: HDZero OSD & ELRS Backpack
weight: 8
---

SlapRF sends live lap times, race staging alerts, and VTX channel changes directly from your ESP32-C5 Hub to ExpressLRS Backpacks over `2.4 GHz` ESP-NOW. You need no extra dongle or second microcontroller at the flight line.

## How Single-Hub Transmission Works

Every `10 ms` TDMA frame on a SlapRF Hub already switches from `5.8 GHz` Raceband scanning to `2.4 GHz` Channel 1 during Gap 1 (`~1.2 ms`) to collect Spoke telemetry. When a lap or staging event occurs, the Hub sends a `250-byte` ExpressLRS Backpack `MSP` packet on Channel 1 inside that same `2.4 GHz` window.

- **Full `100 Hz` timing rate**: Normal flights add zero radio overhead. A crossing adds `< 0.5 ms` inside one Gap 1 slot.
- **Top-row layout**: Callouts appear centered on **Row `0`** of the `50 x 18` HDZero OSD canvas so the center of the pilot view stays clear.
- **Dual Backpack targets**: Each pilot can share one binding phrase across goggles and radio, or configure a separate phrase for their Radio TX Backpack.

## What Pilots See in HDZero Goggles

| Event | Row 0 OSD Callout | Default Duration |
| :--- | :--- | :--- |
| Random start window | `IN LESS THAN 5` | Until start horn |
| Fixed countdown | `READY 3` -> `READY 2` -> `READY 1` | `1.0 s` per step |
| Start horn | `*** GO! ***` | `1.8 s` |
| Holeshot | `HOLESHOT  [prop] 2.14` | `3.5 s` |
| Lap pass | `L1  [prop] 12.34` | `4.5 s` |
| Personal best lap | `L2  [prop] 11.87  PB` | `4.5 s` |
| Penultimate race lap | `L2  [prop] 12.10  LAST` | `4.5 s` |
| Heat finish | `1ST  3L  [prop] 36.31` | `8.0 s` |
| Red flag or stop | `*** STOP ***` | `5.0 s` |

The `[prop]` icon uses character `0x04` from the built-in HDZero `BTFL_000` font. Adjust **OSD Row (`0-17`)**, **Lap Display Time**, **Finish Result Time**, and individual event toggles in **Settings -> ExpressLRS Backpack**.

## Set Up HDZero Goggles

Before flying, verify that your HDZero Goggles run recent ExpressLRS Backpack firmware and have the Backpack switched on.

1. Power on your HDZero Goggles, open the main menu, and select **ELRS**.
2. Set **Backpack** to **On**.
3. Check the `6-byte` **Bind UID** shown at the bottom of the **ELRS** menu (for example `00:2F:6E:73:01:1E`).

> [!TIP]
> **If the HDZero ELRS menu shows `Failed` or a blank UID:**
> Update the internal ESP32 Backpack firmware from the ExpressLRS Configurator (`HDZero Goggles -> Build` to generate `firmware.bin`). On original **HDZero Goggles v1**, format the SD card with a `FAT32` partition of `32 GB` or smaller, place `firmware.bin` in an `ELRS/` folder at the card root (`ELRS/firmware.bin`), and run **Firmware -> Update ELRS**.

To bind your goggles to a new phrase without flashing an SD card:

1. In the HDZero **ELRS** menu, select **WiFi** to start the `ExpressLRS Backpack` hotspot.
2. Join `ExpressLRS Backpack` from your phone or laptop and open `http://10.0.0.1`.
3. Enter your binding phrase, click **Save**, and reboot the goggles.

## Configure Pilots in SlapRF

You can enter either a pilot's ExpressLRS **binding phrase** or their `6-byte` **Bind UID**. SlapRF hashes binding phrases immediately to the `6-byte` UID in memory and never saves plaintext phrases to disk or CSV exports.

1. Open **Pilots** (or the **Pilot Roster** inside a **Race** workspace).
2. Click **`+ELRS`** on the pilot row (or tap the pilot card on mobile and tap **Configure ELRS Backpack**).
3. Enter the pilot's **Goggles / OSD** binding phrase or `6-byte` UID (`00:2F:6E:73:01:1E`). Check that the derived `6-byte` UID matches the goggles screen.
4. If the pilot's radio uses a different ExpressLRS binding phrase than their goggles, select **Radio TX Backpack uses a different binding phrase or UID** and enter the radio phrase or UID.
5. Click **Test OSD** while the goggles are powered on to display a test banner on Row `0`, then click **Save**.

## Push VTX Channels Before a Heat

During organized races, the race director can set both the pilot's HDZero Goggles receiver channel and their drone's VTX channel over the air before arming the heat.

### Pilot Requirements for Drone VTX Changes

- **HDZero Goggles**: Changes the goggles `5.8 GHz` receiver channel directly when the pilot's Goggles UID is set.
- **Drone VTX**: Requires an ExpressLRS radio with **TX Backpack** turned **On**, bound to the quad receiver, and a `48-channel` (`A, B, E, F, R, L`) VTX table configured in Betaflight (`SmartAudio`, `IRC Tramp`, or `MSP VTX`).

### How to Push Channels

1. Open **Races -> Race** and select an upcoming staged heat (`pending`).
2. Click **Push Channels** beside **Start Heat**.
3. Review the target heats, channels, and configured pilot UIDs. If a pilot has no UID yet, click **`+ Set ELRS UID`** inline.
4. Select **VTX Power**:
   - **Keep pilot VTX power** (default): Changes band and channel only.
   - **Set 25 mW (`Index 1`)**: Requests power index `1` on the flight controller VTX table.
   - **Enable Pitmode**: Requests VTX pitmode on the flight controller.
5. Click **Push Channels**. SlapRF sends `MSP_SET_VTX_CONFIG` to each pilot's Goggles UID and, when distinct, to their Radio TX Backpack UID.

> [!IMPORTANT]
> **Active-Heat Safety Lock**: SlapRF disables **Push Channels** (and returns `HTTP 409 Conflict` on `POST /v1/elrs-backpack:push-vtx`) whenever any race heat is in countdown or running so active airborne video links cannot be changed by mistake.

## Hub Mode Compatibility

ExpressLRS Backpacks listen for ESP-NOW packets on `2.4 GHz` Wi-Fi **Channel `1`**.

| Hub Connection Mode | OSD & VTX Push Support | Requirement |
| :--- | :--- | :--- |
| **USB Mode** | Supported | Works automatically on all 6 ESP32-C5 boards. |
| **Bluetooth Mode** | Supported | Works automatically on all 6 ESP32-C5 boards. |
| **PoE Network Mode** | Supported | Works automatically on `Waveshare ESP32-P4-NANO-WIFI6-DB`. |
| **Wi-Fi Hotspot Mode** | Supported | Hub SoftAP runs on `2.4 GHz` Channel `1`. |
| **Wi-Fi Network Mode** | Supported on Channel `1` | Configure your `2.4 GHz` field router to **Channel `1`** (`2412 MHz`). If the router uses Channel `2-13`, **Settings -> ExpressLRS Backpack** displays a channel warning. |
