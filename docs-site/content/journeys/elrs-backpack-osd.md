---
title: OSD Lap Timing
weight: 8
---

SlapRF sends live lap times, race countdowns, and VTX channel changes directly from your timer to your goggles OSD and radio over ExpressLRS Backpack. You need no extra dongle or hardware at the flight line.

## What You Need

Verify that your goggles and radio meet these minimum ExpressLRS versions before you configure pilots in SlapRF:

| Device | Minimum Version | Recommended | Notes |
| :--- | :--- | :--- | :--- |
| **Goggles Backpack** | `v1.4.0` | `v1.5.9+` | HDZero Goggles do not ship with Backpack firmware installed. Flash it once before enabling it. |
| **Radio ELRS TX** | `v3.3.0` | Latest `3.x.x` | Any `3.x.x` TX works with `3.x.x` drones. Stay on `3.x.x` if your drones run `3.x.x`. |
| **Radio TX Backpack** | `v1.4.0` | `v1.5.9+` | Separate chip from the main TX. Older `1.3.x` factory firmware ignores incoming channel pushes. |

OSD callouts work on goggles that support ExpressLRS Backpack OSD and have been verified on HDZero Goggles.

## What Pilots See in Their OSD

Callouts appear centered along the top row of the goggles screen so the center of your view stays clear.

| Event | OSD Callout | Duration |
| :--- | :--- | :--- |
| Random start window | `IN LESS THAN 5` | Until start horn |
| Fixed countdown | `READY 3` -> `READY 2` -> `READY 1` | `1.0 s` per step |
| Start horn | `*** GO! ***` | `1.8 s` |
| Holeshot | `HOLESHOT  2.14` | `3.5 s` |
| Lap pass | `L1  12.34` | `4.5 s` |
| Personal best lap | `L2  11.87  PB` | `4.5 s` |
| Final lap warning | `L2  12.10  LAST` | `4.5 s` |
| Heat finish | `1ST  3L  36.31` | `8.0 s` |
| Red flag or stop | `*** STOP ***` | `5.0 s` |

You can change the vertical row, toggle individual callouts, or turn ELRS Backpack off in **Settings -> ELRS Backpack**.

## Set Up Your Goggles

> [!IMPORTANT]
> **HDZero Goggles do not ship with ExpressLRS Backpack firmware installed.**
> If turning on **ELRS -> Backpack** fails or shows a blank Bind UID, flash the Backpack firmware once using the steps below.

### Flash the Goggles Backpack Once (HDZero Goggles)

1. Open the ExpressLRS Configurator or ExpressLRS Web Flasher and select the **Backpack** tab.
2. Select version **`1.5.9`** or newer, choose **HDZero Goggles**, enter your binding phrase, and click **Build** to create `firmware.bin`.
3. Format a microSD card as `FAT32`. If you use original HDZero Goggles v1, keep the partition at `32 GB` or smaller.
4. Create an `ELRS` folder at the root of the SD card and copy `firmware.bin` inside it.
5. Insert the SD card into your goggles, open **Firmware -> Update ELRS**, wait for the update to finish, and reboot.

### Turn On the Backpack

1. Open your goggles menu and select **ELRS**.
2. Set **Backpack** to **On**.
3. Note your binding phrase or the Bind UID shown in the **ELRS** menu.

To change your goggles binding phrase later without an SD card:

1. Select **WiFi** inside the goggles **ELRS** menu.
2. Join the `ExpressLRS Backpack` Wi-Fi network using password `expresslrs` and open `http://10.0.0.1`.
3. Enter your new binding phrase, click **Save**, and reboot the goggles.

## Set Up Your Radio for VTX Channel Push

> [!IMPORTANT]
> **Your radio's TX Backpack is a separate chip from the main ELRS TX module.**
> Updating the main ExpressLRS TX firmware does not update the TX Backpack. Many radios ship with factory `1.3.x` Backpack firmware, which ignores incoming VTX channel pushes from a lap timer.

### Update the Radio TX Backpack Over Wi-Fi

1. Open the ExpressLRS Configurator or ExpressLRS Web Flasher and select the **Backpack** tab.
2. Select version **`1.5.9`** or newer, choose your TX Backpack target, select **WIFI** as the flashing method, enter your binding phrase, and download the `.bin.gz` file.
3. On your radio, open **ExpressLRS Lua -> WiFi Connectivity -> Enable Backpack WiFi**. Select **Backpack WiFi**, not TX WiFi.
4. Join the `ExpressLRS TX Backpack` Wi-Fi network using password `expresslrs` and open `http://10.0.0.1`.
5. Open the **Update** tab, upload the `.bin.gz` file directly without uncompressing it, wait for **Update Success**, and reboot the radio.
6. Open **ExpressLRS Lua -> Backpack**, confirm the version shows **`1.5.9`** or newer, and set **Backpack** to **On**.

## Configure Pilots in SlapRF

You can enter a pilot's ExpressLRS binding phrase or their Bind UID in decimal or hex. SlapRF converts binding phrases to a Bind UID immediately and never saves plaintext phrases to disk or exports.

1. Open **Pilots** or a race's **Pilot Roster**.
2. Click the ELRS icon on a pilot row. On mobile, tap the pilot and select **Configure ELRS Backpack**.
3. Enter the pilot's **Goggles** binding phrase or Bind UID. Both fields stay masked by default; click the eye icon to reveal what you typed.
4. By default, **Radio TX** mirrors **Goggles** automatically. If the pilot's radio uses a different phrase or UID, click the `x` inside **Radio TX** and enter the separate value.
5. Test both links before saving:
   - Click **Test** beside **Goggles** to display a test lap banner in the powered-on goggles.
   - Click **Test** beside **Radio TX** to send a test channel to the radio. Reopen **ExpressLRS Lua -> VTX Administrator** on the radio to confirm the band and channel changed.
6. Adjust any per-pilot OSD or VTX power settings if needed, then click **Save**.

## Push VTX Channels Before a Heat

Before a heat starts, the race director can push assigned video channels to both pilot goggles and drones over the air.

1. Open **Races -> Race** and select an upcoming staged heat.
2. Click **Push Channels** beside **Start Heat**.
3. Review the pilots and channels. If a pilot is missing a UID, click **+ Set UID** right in the list.
4. Choose **VTX power**:
   - **Keep pilot power**: Changes band and channel only.
   - **Set 25 mW**: Also requests `25 mW` output power on the drone VTX.
5. Click **Push**.

To change the drone's VTX automatically, the pilot's radio must be bound to the quad and the flight controller must have a standard 48-channel VTX table configured.

> [!IMPORTANT]
> **Active-Heat Safety Lock**: SlapRF disables **Push Channels** while any race heat is in countdown or running so airborne pilots never lose video.

## Hub Connection Notes

USB, Bluetooth, PoE, and Wi-Fi Hotspot Hub modes work automatically with ExpressLRS Backpack. If your Hub joins an external field Wi-Fi router, set that `2.4 GHz` router to **Channel `1`**. If the router uses another channel, **Settings -> ELRS Backpack** displays a warning.
