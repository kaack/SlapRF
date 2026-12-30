---
title: First-Time Setup
weight: 7
audience: [pilots]
---

Connect your EdgeTX radio or your phone or tablet to track Wi-Fi, link your ExpressLRS binding phrase, and join the active practice or race.

{{< link-device-selector >}}

## Step 1: Connect to Track Wi-Fi

{{< link-device-only id="radio" >}}
Connect your EdgeTX radio to the same `2.4 GHz` Wi-Fi network as the phone, tablet, or laptop running the SlapRF app, such as a phone hotspot, laptop hotspot, home Wi-Fi, or event Wi-Fi. Once you have [flashed your radio](../flashing-and-installation/) and copied the Lua app to your SD card, open **SlapRF Link** on your radio:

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
{{< /link-device-only >}}

{{< link-device-only id="mobile" >}}
1. Connect your phone or tablet to the same Wi-Fi network or hotspot as the SlapRF timing computer.
2. Ask the Race Director to turn on **Mobile Link** and show the **Mobile Link QR** code from the **Pilot Link** config page in the main SlapRF app.
3. Scan the QR code with your camera to open Mobile Link in your browser.

If your camera cannot scan the code, type the address shown under the QR code into your browser (for example `http://192.168.1.26:8090/fly/`).
{{< /link-device-only >}}

## Step 2: Enter Your Binding Phrase

{{< link-device-only id="radio" >}}
SlapRF uses your ExpressLRS binding phrase to recognize your radio and match it to your pilot profile:

| How you flashed | What to do |
| :--- | :--- |
| Flashed over USB with the Radio Flasher | Nothing else needed. The flasher preserves your existing ExpressLRS binding phrase and links your backpack during flashing. |
| Updated wirelessly (`.bin`) or changed your binding phrase later | ExpressLRS `4.1+` syncs automatically when you open the Lua app. On ExpressLRS `3.x`, select **Sync from Radio** if prompted. |
{{< /link-device-only >}}

{{< link-device-only id="mobile" >}}
1. Type your ExpressLRS binding phrase into the sign-in field.
2. Tap **Continue**, or tap **Sign in** if the Race Director enabled [Authentication](../pilot-authentication/) for the event.

Mobile Link saves your binding phrase in your browser on this device so you can tap **Resume** on future visits.
{{< /link-device-only >}}

## Step 3: Confirm Your Pilot Profile & Join

{{< link-device-only id="radio" >}}
1. Make sure the SlapRF app is open on the timing laptop, tablet, or phone.
2. The Lua app discovers the SlapRF app on the Wi-Fi network automatically.
3. If your binding phrase already matches a pilot profile, tap **Continue as `<Callsign>`**, then join the active practice or race.
4. If this is your first time at an open session, pick your callsign from the pilot list (or create a new profile) to pair your radio. See [Pilot Identity & Pairing](../authentication-and-pairing/).
5. If a router blocks automatic discovery, select **More -> Server IP** on the radio's Wi-Fi screen (or open the [Backpack Web Portal](../backpack-web-portal/) under **Server -> SlapRF server**) and enter the SlapRF computer's IP address.
{{< /link-device-only >}}

{{< link-device-only id="mobile" >}}
1. If your binding phrase already matches a pilot profile, tap **Continue as `<Callsign>`**.
2. If this is your first visit at an open session, tap **Find existing** to pick your callsign from the roster, or **Create profile** to add yourself, then confirm **Continue as `<Callsign>`**. See [Pilot Identity & Pairing](../authentication-and-pairing/).
3. Tap **Join practice** or **Join race** once a session is running. If no session has started yet, keep the **No active event** screen open and it updates as soon as the Race Director starts one.

For a full tour of the Practice and Race screens on a phone or tablet, see [Using Mobile Link](../mobile-link-guide/).
{{< /link-device-only >}}
