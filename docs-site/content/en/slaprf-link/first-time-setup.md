---
title: First-Time Setup
weight: 6
---

Once you flash your radio firmware and load the Lua app onto your SD card, open the **SlapRF Link** Lua app on your radio to connect to local Wi-Fi and link your pilot profile.

> [!NOTE]
> Using a phone instead of a radio? See [Using Mobile Link](../mobile-link-guide/).

## Step 1: Connect to Local Wi-Fi

Connect your radio to the same `2.4 GHz` Wi-Fi network as the phone, tablet, or laptop running the SlapRF app, such as a phone hotspot, laptop hotspot, home Wi-Fi, or event Wi-Fi.

{{< tabs >}}

{{< tab name="On the Radio" >}}
1. Open the **SlapRF Link** Lua app on your radio.
2. If the backpack hotspot is on, select **Turn Off Hotspot**.
3. Pick your `2.4 GHz` Wi-Fi network from the scan list, or select **More -> Hidden SSID** for a hidden network. To scroll the list with the jog wheel, press **ENTER** on the highlighted list box first. See [Controls & Navigation](../controls-and-navigation/).
4. Enter the Wi-Fi password and confirm.
{{< /tab >}}

{{< tab name="From a Phone or Laptop" >}}
1. Open the **SlapRF Link** Lua app on your radio and select **More -> Web Portal -> Start Hotspot** on the Wi-Fi screen.
2. On your phone or laptop, connect to the **`SlapRF Link XXXX`** Wi-Fi hotspot shown on your radio using password **`slaprflink`**.
3. Wait for the portal to open automatically, or open **`http://10.0.0.1`** (`http://slaprf-link-xxxx.local`) in your browser.
4. Pick your `2.4 GHz` Wi-Fi network, enter its password, and click **Save & connect**.
5. Reconnect your phone or laptop to your normal Wi-Fi network.
{{< /tab >}}

{{< /tabs >}}

Your radio remembers up to 5 Wi-Fi networks and reconnects automatically the next time you power it on.

## Step 2: Link Your Binding Phrase

SlapRF uses your ExpressLRS binding phrase to recognize your radio and sign you into your pilot profile.

| How you flashed | What to do |
| :--- | :--- |
| Flashed over USB with the Radio Flasher | Nothing else needed. The flasher automatically preserves your existing ExpressLRS binding phrase and links your backpack during flashing. |
| Updated wirelessly (`.bin`) or changed your binding phrase later | ExpressLRS `4.1+` syncs automatically when you open the Lua app; on ExpressLRS `3.x`, tap **Sync from Radio** if prompted. |

## Step 3: Pick Your Pilot Profile

1. Make sure the SlapRF app is open on the timing laptop, tablet, or phone.
2. The Lua app finds the SlapRF app on the Wi-Fi network automatically.
3. If your binding phrase is already saved on your SlapRF pilot profile, the Lua app signs you right in. Tap **Continue** to jump into the active practice or race.
4. If this is your first time at the track, select your callsign from the pilot list (or create one) to link this radio to your profile.
5. If a router blocks automatic discovery, select **More -> Server IP** on the radio's Wi-Fi screen (or open the [Backpack Web Portal](../backpack-web-portal/) under **Server -> SlapRF server**) and enter the SlapRF computer's IP address.
