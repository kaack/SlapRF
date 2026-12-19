---
title: HDZero OSD & ELRS Backpack
weight: 8
---

SlapRF sends live lap times, race staging alerts, and VTX channel changes directly from your ESP32-C5 Hub to ExpressLRS Backpacks over `2.4 GHz` ESP-NOW. You need no extra dongle or second microcontroller at the flight line.

## Firmware Requirements

Before you configure pilots in SlapRF, verify that your goggles and radio meet these minimum ExpressLRS versions:

| Device | Minimum Firmware | Recommended | Notes |
| :--- | :--- | :--- | :--- |
| **HDZero Goggles (OSD & VRX)** | ELRS Backpack `v1.4.0` | `v1.5.9+` | **Not pre-flashed from the factory.** You must flash the internal ESP32 Backpack once before enabling it. |
| **ExpressLRS Radio TX Module** | ExpressLRS `v3.3.0` | Latest `3.x.x` | Any `3.x.x` TX works with `3.x.x` drone receivers. Do not upgrade to `4.x` unless you also upgrade your drones. |
| **ExpressLRS Radio TX Backpack** | ELRS Backpack `v1.4.0` | `v1.5.9+` | Separate chip from the main TX. Factory `1.3.x` firmware ignores incoming VTX channel commands from a timer. |

## How Single-Hub Transmission Works

Every `10 ms` TDMA frame on a SlapRF Hub already switches from `5.8 GHz` Raceband scanning to `2.4 GHz` Channel `1` during Gap 1 (`~1.2 ms`) to collect Spoke telemetry. When a lap or staging event occurs, the Hub sends a `250-byte` ExpressLRS Backpack `MSP` packet on Channel `1` inside that same `2.4 GHz` window.

- **Full `100 Hz` timing rate**: Normal flights add zero radio overhead. A crossing adds `< 0.5 ms` inside one Gap 1 slot.
- **Top-row layout**: Callouts appear centered on **Row `0`** of the `50 x 18` HDZero OSD canvas so the center of the pilot view stays clear.
- **Dual Backpack targets**: Each pilot can share one binding phrase across goggles and radio, or enter a separate phrase for their Radio TX Backpack.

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

The `[prop]` icon uses character `0x04` from the built-in HDZero `BTFL_000` font. Adjust **OSD vertical position (`Row 0-17`)**, individual callout toggles, and **Default VTX channel push power** in **Settings -> ELRS Backpack**.

## Set Up HDZero Goggles

> [!IMPORTANT]
> **HDZero Goggles do not ship with ExpressLRS Backpack firmware pre-flashed.**
> If you turn on **ELRS -> Backpack** on stock goggles and see `Failed` or a blank Bind UID, flash the internal ESP32 Backpack once using the steps below.

### Flash the HDZero Goggles Backpack (One-Time Setup)

1. Open the **ExpressLRS Configurator** (or ExpressLRS Web Flasher) and select the **Backpack** tab.
2. Select release **`1.5.9`** (or newer), choose **HDZero Goggles**, enter your binding phrase, and click **Build** to generate `firmware.bin`.
3. Prepare a microSD card formatted as `FAT32`. On original **HDZero Goggles v1**, use a `FAT32` partition of **`32 GB` or smaller** (large `64 GB+` partitions are ignored by the v1 bootloader).
4. Create an `ELRS` folder at the root of the SD card and copy `firmware.bin` to `ELRS/firmware.bin`.
5. Insert the SD card into the goggles, open **Firmware -> Update ELRS**, wait for the flash to finish, and reboot the goggles.

### Enable the Backpack and Read the Bind UID

1. Power on your HDZero Goggles, open the main menu, and select **ELRS**.
2. Set **Backpack** to **On**.
3. Check the `6-byte` **Bind UID** shown at the bottom of the **ELRS** menu (for example `0,47,110,115,1,30`).

To change the binding phrase later without an SD card:

1. In the HDZero **ELRS** menu, select **WiFi** to start the `ExpressLRS Backpack` hotspot.
2. Join `ExpressLRS Backpack` from your phone or laptop (password `expresslrs`) and open `http://10.0.0.1`.
3. Enter your binding phrase, click **Save**, and reboot the goggles.

## Set Up Your ExpressLRS Radio TX Backpack

Drone VTX channel pushes travel from the SlapRF Hub to your radio's **TX Backpack** over ESP-NOW, and then over the ExpressLRS control link to your quad.

> [!IMPORTANT]
> **The TX Backpack is a separate chip from your main ELRS TX module.**
> Updating the main ExpressLRS TX firmware (`3.x.x`) does **not** update the TX Backpack. Many radios (such as the RadioMaster Boxer) ship with factory `1.3.x` Backpack firmware, which ignores incoming `MSP_SET_VTX_CONFIG` commands. Update the TX Backpack to **`1.4.0+`** (recommended **`1.5.9`**) before using Radio TX VTX pushes.

### Update the Radio TX Backpack Over Wi-Fi

1. Open the **ExpressLRS Configurator** (or ExpressLRS Web Flasher) and select the **Backpack** tab.
2. Select release **`1.5.9`** (or newer), choose your **TX Backpack** target (for example **Generic ESP8285 TX Backpack** for a RadioMaster Boxer), set **Flashing Method** to **`WIFI`**, enter your binding phrase, and click **Build** / **Download**. Keep the `.bin.gz` file compressed.
3. On your radio, open the **ExpressLRS Lua script -> WiFi Connectivity -> Enable Backpack WiFi** (select **Backpack WiFi**, not TX WiFi).
4. Join the **`ExpressLRS TX Backpack`** Wi-Fi network (password `expresslrs`) and open `http://10.0.0.1`.
5. Open the **Update** tab, upload the `.bin.gz` file directly without uncompressing it, wait for **Update Success**, and power-cycle the radio.
6. Confirm the version in **ExpressLRS Lua -> Backpack** shows **`1.5.9`** and set **Backpack** to **On**.

## Configure Pilots in SlapRF

You can enter either a pilot's ExpressLRS **binding phrase** or their `6-byte` **Bind UID**. SlapRF accepts `6-byte` UIDs in decimal (`0,47,110,115,1,30` as displayed in HDZero Goggles) or hex (`00:2F:6E:73:01:1E`, `00,2F,6E,73,01,1E`, `00 2F 6E 73 01 1E`, or `002F6E73011E`), separated by commas, colons, spaces, or hyphens. SlapRF hashes binding phrases to the `6-byte` UID in memory and never saves plaintext phrases to disk or CSV exports.

1. Open **Pilots** (or the **Pilot Roster** inside a **Race** workspace).
2. Click the **ELRS icon** on the pilot row (or tap the pilot card on mobile and tap **Configure ELRS Backpack**).
3. Enter the pilot's **Goggles** binding phrase or `6-byte` Bind UID. While typing, SlapRF previews the derived hex UID in parentheses next to the label (for example `Goggles (00:2F:6E:73:01:1E)`).
4. By default, **Radio TX** mirrors **Goggles** automatically. If the pilot's radio uses a different binding phrase or UID, click the inline **`x`** inside the **Radio TX** field (or click into the field) and enter the separate radio phrase or UID.
5. Verify both links before saving:
   - **Goggles -> Test**: Sends a live test lap banner to Row `0` on the powered-on HDZero Goggles.
   - **Radio TX -> Test**: Sends `MSP_SET_VTX_CONFIG` for the pilot's default channel (or `R1` if unassigned) exclusively to the Radio TX UID. Reopen **ExpressLRS Lua -> VTX Administrator** on the radio (or check the quad's VTX menu if powered on) to confirm **Band** and **Channel** updated.
6. Adjust any per-pilot overrides (`ELRS Backpack`, `OSD row`, `VTX push power`, `Start cues`, `Lap times`, `Finish results`) as needed, then click **Save**.

## Push VTX Channels Before a Heat

During organized races, the race director can set both the pilot's HDZero Goggles receiver channel and their drone's VTX channel over the air before arming the heat.

### Pilot Requirements for Drone VTX Changes

- **HDZero Goggles**: Changes the goggles `5.8 GHz` receiver channel directly when the pilot's Goggles UID is set.
- **Drone VTX**: Requires an ExpressLRS `v3.3.0+` radio with **TX Backpack `v1.4.0+`** turned **On**, bound to the quad receiver, and a `48-channel` (`A, B, E, F, R, L`) VTX table configured in Betaflight (`SmartAudio`, `IRC Tramp`, or `MSP VTX`).

### How to Push Channels

1. Open **Races -> Race** and select an upcoming staged heat (`pending`).
2. Click **Push Channels** beside **Start Heat**.
3. Review the target heats, channels, and configured pilot UIDs. If a pilot has no UID yet, click **`+ Set UID`** inline.
4. Select **VTX power**:
   - **Keep pilot power** (default): Changes band and channel only.
   - **Set 25 mW**: Requests power index `1` on the flight controller VTX table.
5. Click **Push**. SlapRF sends `MSP_SET_VTX_CONFIG` to each pilot's Goggles UID and, when distinct, to their Radio TX Backpack UID.

> [!IMPORTANT]
> **Active-Heat Safety Lock**: SlapRF disables **Push Channels** (and returns `HTTP 409 Conflict` on `POST /v1/elrs-backpack:push-vtx` and `POST /v1/elrs-backpack:test-vtx`) whenever any race heat is in countdown or running so active airborne video links cannot be changed by mistake.

## Hub Mode Compatibility

ExpressLRS Backpacks listen for ESP-NOW packets on `2.4 GHz` Wi-Fi **Channel `1`**.

| Hub Connection Mode | OSD & VTX Push Support | Requirement |
| :--- | :--- | :--- |
| **USB Mode** | Supported | Works automatically on all 6 ESP32-C5 boards. |
| **Bluetooth Mode** | Supported | Works automatically on all 6 ESP32-C5 boards. |
| **PoE Network Mode** | Supported | Works automatically on `Waveshare ESP32-P4-NANO-WIFI6-DB`. |
| **Wi-Fi Hotspot Mode** | Supported | Hub SoftAP runs on `2.4 GHz` Channel `1`. |
| **Wi-Fi Network Mode** | Supported on Channel `1` | Configure your `2.4 GHz` field router to **Channel `1`** (`2412 MHz`). If the router uses Channel `2-13`, **Settings -> ELRS Backpack** displays a channel warning. |
