---
title: OSD Lap Timing
weight: 8
aliases:
  - /journeys/elrs-backpack-osd/
audience: [pilots, practice_directors, race_directors]
---

SlapRF sends live lap times and race countdowns from your timer to your goggles OSD over ExpressLRS Backpack.

## What You Need

| Device | Minimum Version | Recommended | Notes |
| :--- | :--- | :--- | :--- |
| **Goggles Backpack** | `v1.4.0` | `v1.5.9+` | HDZero Goggles do not ship with Backpack firmware installed. Flash it once before enabling it. |

OSD callouts work on goggles that support ExpressLRS Backpack OSD and have been verified on HDZero Goggles.

## What Pilots See in Their OSD

Callouts appear centered along the top row of the goggles screen so the center of your view stays clear.

| Event | OSD Callout | Duration |
| :--- | :--- | :--- |
| Random start window | `IN LESS THAN 5` | Until start horn |
| Fixed countdown | `READY 3` -> `READY 2` -> `READY 1` | `1.0 s` per step |
| Start horn | `*** GO! ***` | `1.8 s` |
| First gate pass (practice) | `CROSSING` | `4.0 s` |
| Holeshot | `HS  2.14` | `3.0 s` |
| Lap pass | `L1  12.34` | `4.5 s` |
| Personal best lap | `L2  11.87  PB` | `4.5 s` |
| Final lap warning | `L2  12.10  LAST` | `4.5 s` |
| Heat finish | `1ST  3L  36.31` | `8.0 s` |
| Red flag or stop | `*** STOP ***` | `5.0 s` |

You can change the vertical row, toggle individual callouts, or turn Goggles Link off in **Settings -> SlapRF Link**.

## Set Up Your Goggles

> [!IMPORTANT]
> **HDZero Goggles do not ship with ExpressLRS Backpack firmware installed.**
> If turning on **ELRS -> Backpack** fails or shows a blank Bind UID, flash the Backpack firmware once using the steps below.

### Flash the Goggles Backpack Once (HDZero Goggles)

1. Open the ExpressLRS Configurator or ExpressLRS Web Flasher and select the **Backpack** tab.
2. Select version **`1.5.9`** or newer, choose **HDZero Goggles**, enter your binding phrase, and click **Build** to download the `.zip` file.
3. Extract the contents of the downloaded `.zip` file.
4. Format a microSD card as `FAT32`. If you use original HDZero Goggles v1, keep the partition at `32 GB` or smaller.
5. Create an `ELRS` folder at the top level of the SD card and copy the extracted files into it.
6. Insert the SD card into your goggles, open **Firmware -> Update ELRS**, wait for the update to finish, and reboot.

### Turn On and Bind the Backpack

1. Open your goggles menu and select **ELRS**.
2. Set **Backpack** to **On**.

To copy your ExpressLRS radio's binding phrase to the goggles over the air:

1. On your goggles, select **ELRS -> Bind**.
2. On your radio, open the **ExpressLRS Lua script** and select **Bind**.
3. Wait a few seconds until the goggles **Bind UID** updates to match your radio.

To set the binding phrase on the goggles without a radio:

1. Select **WiFi** inside the goggles **ELRS** menu.
2. Join the `ExpressLRS Backpack` Wi-Fi network using password `expresslrs` and open `http://10.0.0.1`.
3. Enter the same binding phrase you use on your radio, click **Save**, and reboot the goggles.

## Configure Pilots in SlapRF

You can enter a pilot's ExpressLRS binding phrase or their Bind UID in decimal or hex. SlapRF converts binding phrases to a Bind UID immediately and never saves plaintext phrases to disk or exports. Each pilot has one binding phrase that SlapRF uses for goggles, radio, and phone, so the goggles must use the same phrase as the pilot's radio.

1. Connect your SlapRF timer and turn on **Enable Goggles Link** in **Settings -> SlapRF Link**.
2. In the **Pilots** tab or in a practice or race **Pilot Roster**, click the **SlapRF Link** icon on a pilot row. On mobile in the **Pilots** tab, tap the pilot and select **SlapRF Link**.
3. Enter the pilot's ExpressLRS binding phrase or Bind UID. The field stays masked by default; click the eye icon to reveal what you typed.
4. Power on the goggles, open the **Goggles** tab, and click **Test OSD banner** to display a test lap banner in the OSD.
5. Adjust any per-pilot OSD row or callout toggles if needed, then click **Save**.

## Hub Connection Notes

USB, Bluetooth, PoE, and Wi-Fi Hotspot Hub modes work automatically with ExpressLRS Backpack. If your Hub joins an external field Wi-Fi router, set that `2.4 GHz` router to **Channel `1`**. If the router uses another channel, **Settings -> SlapRF Link** displays a warning.
