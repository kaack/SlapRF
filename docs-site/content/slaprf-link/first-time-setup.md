---
title: First-Time Setup
weight: 4
---

Once you flash the backpack and load the Lua app onto your SD card, open **SYS -> Tools -> SlapRF Link** on your radio to join the venue Wi-Fi and link your pilot profile.

## Step 1: Join the Venue Wi-Fi

Connect your radio to the same `2.4 GHz` Wi-Fi network as the phone, tablet, or laptop running the SlapRF app.

{{< tabs >}}

{{< tab name="On the Radio" >}}
1. Open **SYS -> Tools -> SlapRF Link** on your radio.
2. If the backpack hotspot is on, tap **Turn off Hotspot & Continue**.
3. Pick your venue Wi-Fi network from the scan list.
4. Enter the Wi-Fi password and confirm.
{{< /tab >}}

{{< tab name="From a Phone or Laptop" >}}
1. On your radio, open **ExpressLRS Lua -> WiFi Connectivity -> Enable Backpack WiFi**.
2. On your phone or laptop, connect to the **`SlapRF Link XXXX`** Wi-Fi hotspot using password **`slaprflink`**.
3. Open **`http://10.0.0.1`** in your browser.
4. Pick your venue `2.4 GHz` Wi-Fi network, enter its password, and click **Save & connect**.
5. Reconnect your phone or laptop to your normal Wi-Fi network.
{{< /tab >}}

{{< /tabs >}}

Your radio remembers up to 5 Wi-Fi networks and reconnects automatically the next time you power it on.

## Step 2: Link Your Binding Phrase

SlapRF uses your ExpressLRS binding phrase to recognize your radio and sign you into your pilot profile.

| How you flashed | What to do |
| :--- | :--- |
| Entered binding phrase in the Radio Flasher | Nothing else needed. Your radio is already linked. |
| Left binding phrase blank | Tap **Sync from Radio** when prompted inside the Lua app. |
| Setting up from the Web Portal | Open **ELRS & server -> Radio identity** and type your binding phrase, or click **Sync from radio** while the Lua app is open. |

## Step 3: Pick Your Pilot Profile

1. Make sure the SlapRF app is open on the timing laptop, tablet, or phone.
2. The Lua app finds the SlapRF app on the Wi-Fi network automatically.
3. If your binding phrase is already saved on your SlapRF pilot profile, the Lua app signs you right in. Tap **Continue** to jump into the active practice or race.
4. If this is your first time at the track, select your callsign from the pilot list (or create one) to link this radio to your profile.
5. If a venue router blocks automatic discovery, open the Backpack Web Portal and enter the SlapRF computer's IP address under **ELRS & server -> SlapRF server**.
