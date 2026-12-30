---
title: Settings & Pilot Link
weight: 2
---

Race directors turn on each part of SlapRF Link in the SlapRF app, then use the **Pilot Link** page to see every connected radio and phone and send alerts to pilots.

## Turn On Each Link

Open **Settings -> SlapRF Link** in the SlapRF app. Each link has its own switch:

| Setting | What it turns on |
| :--- | :--- |
| **Enable Goggles Link** | Sends countdown cues, lap times, and finish results to HDZero Goggles OSD through the SlapRF Hub. Needs a connected SlapRF Hub. See [OSD Lap Timing](/docs/journeys/osd-lap-timing/). |
| **Enable Radio Link** | Lets EdgeTX radios running the SlapRF Link Lua app connect over local Wi-Fi. |
| **Enable Mobile Link** | Lets phones on local Wi-Fi open Mobile Link by scanning a QR code. |

When **Radio Link** or **Mobile Link** is on, the sidebar shows **Pilot Link**.

### Shared Options

| Setting | What it does |
| :--- | :--- |
| **Server IP address** | Shows the address radios and phones use to reach this SlapRF app. Give this address to pilots if automatic discovery does not work. |
| **VTX channel push** | Sets the default power when SlapRF pushes heat channels to pilot radios and goggles: **Set 25 mW** or **Keep pilot VTX power** (channel only). |
| **In-flight alert safety** | Holds buzzes, messages, and remote sign-outs until the pilot disarms. |
| **Allow pilot self-claim** | Lets unpaired radios and phones pair themselves to a pilot profile during sign-in. When **Authentication** is on, self-claim is always off. |

### Set Each Pilot's Binding Phrase

Each pilot has **one** ExpressLRS binding phrase that SlapRF uses for goggles, radio, and phone.

1. Open **Pilots** and click the **SlapRF Link** icon on the pilot row.
2. Enter the pilot's ExpressLRS binding phrase or 6-byte UID.
3. Use the **Goggles** tab to test the OSD banner, the **Radio** tab to test a VTX push, and the **Roles** tab to assign the [Director role](../running-events-as-director/).
4. Click **Save**.

> [!IMPORTANT]
> Goggles, radio, and phone must all use the same binding phrase. If a pilot set a different phrase on their goggles, they must change it to match their radio.

## Pilot Link Page

Open **Pilot Link** in the sidebar to see every radio and phone that connected to SlapRF.

- **Connected devices**: Each pilot row shows a radio icon, a phone icon, or both, with the pilot's callsign, channel, and connection status.
- **Buzz**: Plays a short alert on that pilot's radio or phone. On phones it plays a vibration sound.
- **Message**: Sends a short text of up to 36 characters. The pilot sees it in a popup and taps **Acknowledge**.
- **Broadcast**: Sends one message to every online radio and phone.
- **Mobile Link QR**: Opens a QR code that pilots scan to open Mobile Link. The button sits at the bottom left of the page.

> [!TIP]
> If **In-flight alert safety** is on, SlapRF delivers buzzes and messages after the pilot disarms, so alerts do not distract pilots in the air.

## Pilot-Only Network Access

When **Radio Link** or **Mobile Link** is on, SlapRF opens a pilot listener on the local network automatically. Devices on track Wi-Fi can reach only:

- Mobile Link at `/fly/`.
- The pilot radio endpoint that radios and phones use for their data.

If a pilot removes `/fly/` from the address, the browser goes straight back to Mobile Link. Race Director pages and management APIs stay on the timing computer unless you turn on full LAN sharing.
