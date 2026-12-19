---
title: Race VTX Control
weight: 9
---

Race VTX Control is designed for organized races where the race director wants to make sure every pilot is on the right video channel and VTX power before starting a heat.

When you push channels for an upcoming heat, SlapRF sends each pilot's assigned channel and power setting to their ExpressLRS radio, which forwards it over the control link to the drone's VTX.

## What You Need

| Component | Minimum | Recommended | Role |
| :--- | :--- | :--- | :--- |
| **Radio ELRS TX** | `v3.3.0` | `v3.5.0+` | Receives the channel command from the TX Backpack and forwards it to the drone through VTX Administrator. |
| **Radio TX Backpack** | `v1.4.0` | `v1.5.9+` | Wireless Backpack chip inside the radio module that listens for channel pushes from the timer. |
| **Drone VTX Setup** | 48-channel table | SmartAudio, Tramp, or MSP VTX | Flight controller bound to the pilot's radio with a standard 48-channel VTX table configured (`A, B, E, F, R, L`). |

## Set Up the Pilot Radio

1. Open the **ExpressLRS Lua** script on the pilot's radio and open **Backpack**.
2. Set **Backpack** to **On**.
3. Check the **Backpack** firmware version shown in the menu. It must be **`1.4.0` or newer** (`1.5.9` recommended).

> [!IMPORTANT]
> **Your radio's TX Backpack is a separate chip from the main ELRS TX module.**
> Updating the main ExpressLRS TX firmware does not update the TX Backpack. Many radios ship with factory `1.3.x` Backpack firmware, which ignores incoming VTX channel pushes from a lap timer.

### Update the Radio TX Backpack Over Wi-Fi

If the radio's Backpack version is older than `1.4.0`, update it once over Wi-Fi:

1. Open the ExpressLRS Configurator or ExpressLRS Web Flasher and select the **Backpack** tab.
2. Select version **`1.5.9`** or newer, choose your TX Backpack target, select **WIFI** as the flashing method, enter the pilot's binding phrase, and download the `.bin.gz` file.
3. On the radio, open **ExpressLRS Lua -> WiFi Connectivity -> Enable Backpack WiFi**. Select **Backpack WiFi**, not TX WiFi.
4. Join the `ExpressLRS TX Backpack` Wi-Fi network using password `expresslrs` and open `http://10.0.0.1`.
5. Open the **Update** tab, upload the `.bin.gz` file directly without uncompressing it, wait for **Update Success**, and reboot the radio.

## Configure Pilots in SlapRF

You can enter a pilot's ExpressLRS binding phrase or their Bind UID in decimal or hex. SlapRF converts binding phrases to a Bind UID immediately and never saves plaintext phrases to disk or exports.

1. Open **Pilots** or a race's **Pilot Roster**.
2. Click the ELRS icon on a pilot row. On mobile, tap the pilot and select **Configure ELRS Backpack**.
3. Click into **Radio TX** and enter the pilot's radio binding phrase or Bind UID. If the pilot also uses [OSD Lap Timing](../osd-lap-timing/) with the same phrase, enter it in **Goggles** and **Radio TX** mirrors it automatically.
4. Click **Test** beside **Radio TX** to send a test channel to the radio. Reopen **ExpressLRS Lua -> VTX Administrator** on the radio to confirm the band and channel changed.
5. Set per-pilot **VTX push power** if needed, then click **Save**.

## Push VTX Channels Before a Heat

You can set the default VTX push power across all heats in **Settings -> ELRS Backpack -> Default VTX channel push power**, or choose it each time you push a heat:

1. Open **Races -> Race** and select an upcoming staged heat.
2. Click **Push Channels** beside **Start Heat**.
3. Review the pilots and their assigned channels. If a pilot is missing a UID, click **+ Set UID** right in the list.
4. Choose **VTX power**:
   - **Keep pilot power**: Changes band and channel only.
   - **Set 25 mW**: Also requests `25 mW` output power on the drone VTX.
5. Click **Push**. If a pilot also has a Goggles Backpack configured, SlapRF switches their goggles receiver channel at the same time.

> [!IMPORTANT]
> **Active-Heat Safety Lock**: SlapRF disables **Push Channels** while any race heat is in countdown or running so airborne pilots never lose video.

## Hub Connection Notes

USB, Bluetooth, PoE, and Wi-Fi Hotspot Hub modes work automatically with ExpressLRS Backpack. If your Hub joins an external field Wi-Fi router, set that `2.4 GHz` router to **Channel `1`**. If the router uses another channel, **Settings -> ELRS Backpack** displays a warning.
