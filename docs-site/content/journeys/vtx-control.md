---
title: Race VTX Control
weight: 9
---

Race VTX Control is designed for organized races where the race director wants to make sure every pilot is on the right video channel and VTX power before starting a heat.

## What You Need

| Device | Minimum Version | Recommended | Notes |
| :--- | :--- | :--- | :--- |
| **Radio ELRS TX** | `v3.3.0` | Latest `3.x.x` | Any `3.x.x` TX works with `3.x.x` drones. Stay on `3.x.x` if your drones run `3.x.x`. |
| **Radio TX Backpack** | `v1.4.0` | `v1.5.9+` | Separate chip from the main TX. Older `1.3.x` factory firmware ignores incoming channel pushes. |

To change the drone's VTX automatically, the pilot's radio must be bound to the quad and the flight controller must have a standard 48-channel VTX table configured.

## Set Up Your Radio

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

1. Open **Pilots** or a race's **Pilot Roster**.
2. Click the ELRS icon on a pilot row. On mobile, tap the pilot and select **Configure ELRS Backpack**.
3. Enter the pilot's binding phrase or Bind UID in **Goggles**. By default, **Radio TX** mirrors **Goggles** automatically.
4. If the pilot's radio uses a different binding phrase or UID than their goggles, click the `x` inside **Radio TX** and enter the separate value.
5. Click **Test** beside **Radio TX** to send a test channel to the radio. Reopen **ExpressLRS Lua -> VTX Administrator** on the radio to confirm the band and channel changed.
6. Adjust per-pilot **VTX push power** if needed, then click **Save**.

## Push VTX Channels Before a Heat

1. Open **Races -> Race** and select an upcoming staged heat.
2. Click **Push Channels** beside **Start Heat**.
3. Review the pilots and channels. If a pilot is missing a UID, click **+ Set UID** right in the list.
4. Choose **VTX power**:
   - **Keep pilot power**: Changes band and channel only.
   - **Set 25 mW**: Also requests `25 mW` output power on the drone VTX.
5. Click **Push**. If a pilot also has a Goggles Backpack configured, SlapRF switches their goggles receiver channel at the same time.

> [!IMPORTANT]
> **Active-Heat Safety Lock**: SlapRF disables **Push Channels** while any race heat is in countdown or running so airborne pilots never lose video.

## Hub Connection Notes

USB, Bluetooth, PoE, and Wi-Fi Hotspot Hub modes work automatically with ExpressLRS Backpack. If your Hub joins an external field Wi-Fi router, set that `2.4 GHz` router to **Channel `1`**. If the router uses another channel, **Settings -> ELRS Backpack** displays a warning.
