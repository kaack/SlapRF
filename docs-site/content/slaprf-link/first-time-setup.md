---
title: First-Time Setup
weight: 3
---

After flashing the backpack and copying `SlapRF.lua` to the SD card, complete three quick steps: connect the backpack to `2.4 GHz` Wi-Fi, pair your ExpressLRS UID, and link to your SlapRF pilot profile.

## Step 1: Connect to 2.4 GHz Wi-Fi

The `ESP8285` backpack operates on `2.4 GHz` Wi-Fi only. Make sure your laptop or tablet running SlapRF and the `2.4 GHz` Wi-Fi network share the same local subnet without client isolation.

{{< tabs >}}

{{< tab name="On the Radio (SlapRF.lua)" >}}
1. On the radio, open **SYS -> Tools -> SlapRF Link**.
2. If the backpack is currently in Hotspot mode, tap **Turn off Hotspot & Continue**.
3. Wait for the `2.4 GHz` Wi-Fi scan to finish and select your venue network.
4. Enter the Wi-Fi password with the touch keyboard or scroll wheel and confirm.
5. Wait for the header status pill to show the assigned LAN IP address.
{{< /tab >}}

{{< tab name="Via Web Portal (Hotspot)" >}}
1. On the radio, open **ExpressLRS Lua -> WiFi Connectivity -> Enable Backpack WiFi**.
2. On your phone or laptop, join the Wi-Fi network named **`SlapRF Link XXXX`** (the last 4 hex characters of the backpack MAC) with password **`slaprflink`**.
3. Open **`http://10.0.0.1`** in your browser.
4. In the **Wi-Fi** tab, click the **Network** field to pick a nearby `2.4 GHz` network (or type the SSID), enter the password, and click **Save & connect**.
5. Switch your phone or laptop back to your normal Wi-Fi network.
{{< /tab >}}

{{< /tabs >}}

The backpack stores up to 5 Wi-Fi networks and automatically joins the strongest saved network on future boots.

## Step 2: Pair Your ExpressLRS UID

SlapRF identifies your radio by its 6-byte ExpressLRS UID (derived from your ExpressLRS binding phrase) so it can match your pilot profile automatically.

| Pairing path | How it works | When to use |
| :--- | :--- | :--- |
| Flashed with binding phrase | The backpack reads the `uid` from the ExpressLRS flash tail on first boot. | Default when flashed with ExpressLRS Configurator or SlapRF Flasher. |
| Sync from Radio in `SlapRF.lua` | `SlapRF.lua` finds the `Bind` command on your Main ELRS TX via CRSF, triggers Bind so the TX sends `MSP_ELRS_BIND` to the backpack, and cancels RF Bind after `500 ms`. | Fastest path after a raw flash without a binding phrase. |
| Backpack Web Portal | Open **ELRS & server -> Radio identity** and type your binding phrase (saves on blur or Enter), or click **Sync from radio**. | Convenient when setting up from a phone or laptop over Hotspot or LAN. |

> [!NOTE]
> Stock ExpressLRS TX firmware only emits `MSP_ELRS_BIND` when the handset triggers Bind over CRSF. If you click **Sync from radio** in the Web Portal, open `SlapRF.lua` on the radio (or tap **Bind** in ExpressLRS Lua) so the handset completes the 500 ms bind handshake.

## Step 3: Connect to SlapRF & Match Your Profile

1. Start the SlapRF app on your computer, tablet, or Raspberry Pi on the same local network.
2. On the radio, `SlapRF.lua` discovers the SlapRF server automatically using UDP broadcast (`:5489`) and mDNS (`_slaprf._tcp.local`).
3. If your ExpressLRS UID matches a pilot in the active SlapRF workspace, `SlapRF.lua` displays your matched callsign, pilot color, and UID. Tap **Continue** to enter Practice or Race view.
4. If no pilot matches yet, select your callsign from the pilot list to bind this radio UID to your profile.
5. If automatic discovery is blocked on a venue router, enter the SlapRF server IP and port manually in the Backpack Web Portal under **ELRS & server -> SlapRF server**.
