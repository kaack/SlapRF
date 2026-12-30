---
title: Race VTX Control
weight: 9
audience: [race_directors]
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
2. Select version **`1.5.9`** or newer, choose your TX Backpack target, select **WIFI** as the flashing method, leave the binding phrase blank, and download the firmware file (`.bin.gz` for `ESP8285` radios such as Boxer, Pocket, and TX16S; `.bin` for `ESP32-C3` radios such as TX15, TX16S MK3, and GX12).
3. On the radio, open **ExpressLRS Lua -> WiFi Connectivity -> Enable Backpack WiFi**. Select **Backpack WiFi**, not TX WiFi.
4. Join the `ExpressLRS TX Backpack` Wi-Fi network using password `expresslrs` and open `http://10.0.0.1`.
5. Open the **Update** tab, upload the firmware file from step 2 (do not uncompress it), wait for **Update Success**, and reboot the radio.
6. Confirm **Backpack** is **On** in **ExpressLRS Lua -> Backpack**. The main TX module automatically syncs the pilot's Bind UID to the updated Backpack.

> [!TIP]
> Because the binding phrase is left blank, a single `ESP8285` `.bin.gz` file and a single `ESP32-C3` `.bin` file on your phone can update any pilot's radio at the field without rebuilding per pilot.

### Set the Radio Binding Phrase Over Wi-Fi

Your radio's TX Backpack automatically inherits its Bind UID from the main ExpressLRS TX module. To set or change the binding phrase without reflashing:

1. On the radio, open **ExpressLRS Lua -> WiFi Connectivity -> Enable WiFi** (select TX Wi-Fi, not Backpack Wi-Fi).
2. Join the `ExpressLRS TX` Wi-Fi network using password `expresslrs` and open `http://10.0.0.1`.
3. Enter your **Binding Phrase** and click **Save & Reboot**.

## Configure Pilots in SlapRF

You can enter a pilot's ExpressLRS binding phrase or their Bind UID in decimal or hex. SlapRF converts binding phrases to a Bind UID immediately and never saves plaintext phrases to disk or exports. Each pilot has one binding phrase that SlapRF uses for both radio and goggles.

1. Connect your SlapRF timer and turn on **Enable Radio Link** in **Settings -> SlapRF Link**.
2. In the **Pilots** tab or in a practice or race **Pilot Roster**, click the **SlapRF Link** icon on a pilot row. On mobile in the **Pilots** tab, tap the pilot and select **SlapRF Link**.
3. Enter the pilot's ExpressLRS binding phrase or Bind UID.
4. Open the **Radio** tab and click **Test VTX push** to send a test channel to the radio.
5. Have the pilot open **ExpressLRS Lua -> VTX Administrator** on their radio to confirm the channel change took effect.
6. Set per-pilot **VTX push power** if needed, then click **Save**.

## Push VTX Channels Before a Heat

By default, SlapRF requests `25 mW` output power alongside the assigned race channel. You can change that default in **Settings -> SlapRF Link -> VTX channel push** or override it per pilot.

1. Open **Races -> Race** and select an upcoming staged heat.
2. Click **Push Channels** beside **Start Heat**.
3. Review the pilots and their assigned channels. If a pilot is missing a UID, type their binding phrase or Bind UID directly into the row.
4. Click **Push All**. If a pilot also has Goggles Link set up, SlapRF switches their goggles receiver channel at the same time.

> [!IMPORTANT]
> **Active-Heat Safety Lock**: SlapRF disables **Push Channels** while any race heat is in countdown or running so airborne pilots never lose video.

## Hub Connection Notes

USB, Bluetooth, PoE, and Wi-Fi Hotspot Hub modes work automatically with ExpressLRS Backpack. If your Hub joins an external field Wi-Fi router, set that `2.4 GHz` router to **Channel `1`**. If the router uses another channel, **Settings -> SlapRF Link** displays a warning.
