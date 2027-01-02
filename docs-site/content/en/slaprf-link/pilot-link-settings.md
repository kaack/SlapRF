---
title: Settings & Pilot Link
weight: 2
audience: [race_directors, practice_directors]
---

SlapRF Link gives pilots three ways to stay connected to the timing table from the flight line:

- **Goggles Link** sends start countdowns, lap times, and finish results straight to HDZero Goggles OSD through a connected SlapRF Hub.
- **Radio Link** connects EdgeTX radios running the SlapRF Link Lua app over local Wi-Fi so pilots can check in, pick channels, and hear lap times, and race directors can run heats from the start line.
- **Mobile Link** lets pilots open the same check-in, channel, queue, and lap screens in their phone browser by scanning a QR code on track Wi-Fi.

You can turn on just one of these links or run all three together.

## Turn On the Links You Need

Open **Settings -> SlapRF Link** in the main SlapRF app. Each link has its own switch:

- **Enable Goggles Link**: Sends live OSD updates to paired HDZero Goggles. Requires a connected SlapRF Hub. See [OSD Lap Timing](/docs/journeys/osd-lap-timing/).
- **Enable Radio Link**: Lets supported EdgeTX radios connect over local Wi-Fi.
- **Enable Mobile Link**: Lets pilots open Mobile Link in a phone browser over local Wi-Fi.

## Shared Track Options

The remaining options in **Settings -> SlapRF Link** apply across every enabled link:

- **Server IP address**: Displays the local network address of the SlapRF app. Share this address with pilots if automatic discovery is blocked on your track Wi-Fi.
- **VTX channel push**: Controls what happens to transmit power when SlapRF pushes heat channels to pilot radios and goggles. Choose **Set 25 mW** to enforce race power, or **Keep pilot VTX power** to change only the channel.
- **Allow pilot self-claim**: Lets unpaired radios and phones link themselves to a pilot profile during sign-in. When [Authentication](/docs/journeys/authentication/) is turned on in Settings, self-claim turns off automatically.

## Set Each Pilot's Binding Phrase

SlapRF uses one ExpressLRS binding phrase per pilot to identify their goggles, radio, and phone.

1. Open **Pilots** in the main SlapRF app and click the **SlapRF Link** icon on the pilot row.
2. Enter the pilot's ExpressLRS binding phrase.
3. Use the **Goggles** tab to test an OSD banner, the **Radio** tab to test a VTX channel push, and the **Roles** tab to assign the [Director role](../running-events-as-director/).
4. Click **Save**.

> [!IMPORTANT]
> Goggles, radio, and phone must share the same binding phrase. If a pilot uses a different phrase on their goggles, update the goggles to match their radio.

## The Pilot Link Config Page

Once you enable **Radio Link** or **Mobile Link**, a **Pilot Link** config page appears in the sidebar of the main SlapRF app. Open it at the timing table to see who is connected, share the Mobile Link QR code, and reach pilots out on the flight line.

- **See connected devices**: Each pilot row shows a radio icon, a phone icon, or both, along with their callsign, video channel, and live connection status.
- **Buzz a pilot**: Plays a short alert on their radio or a vibration sound on their phone.
- **Message a pilot**: Sends a short text of up to 36 characters. The message stays on their screen until they tap **Acknowledge**.
- **Broadcast to everyone**: Sends one message to every connected radio and phone at once.
- **Show the Mobile Link QR code**: Click the **Mobile Link QR** button at the bottom left of the config page so pilots can scan in from their phones.

> [!NOTE]
> SlapRF holds buzzes, messages, and remote sign-outs until a pilot lands and disarms, so alerts do not distract pilots while they fly.

## Getting Pilots Connected

Once your links are turned on, get pilots onto the same local Wi-Fi network or hotspot as your timing computer:

- **EdgeTX radios**: Pilots connect their radio to your `2.4 GHz` track Wi-Fi and open the **SlapRF Link** Lua app. Their radios discover SlapRF automatically. If your router blocks automatic discovery, share the **Server IP address** shown in **Settings -> SlapRF Link**.
- **Phones and tablets**: Open the **Pilot Link** config page and click **Mobile Link QR** at the bottom left. Pilots on track Wi-Fi scan that QR code with their phone camera to open Mobile Link in their browser and sign right in.

For how track Wi-Fi isolation, non-ELRS phone sign-in, and `-lan` remote displays work, see [Track Wi-Fi & Network Access](../track-wifi-and-access/). For the pilot-side walkthrough on both radios and phones, share [First-Time Setup](../first-time-setup/).
