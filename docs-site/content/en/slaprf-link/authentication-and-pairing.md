---
title: Pilot Identity & Pairing
weight: 3
audience: [pilots, race_directors, practice_directors]
---

SlapRF identifies pilots across **Goggles Link**, **Radio Link**, and **Mobile Link** using a single **ExpressLRS binding phrase**.

## How SlapRF Identifies Pilots

Every ExpressLRS pilot already chooses a binding phrase for their radio link. SlapRF uses that same phrase to match a pilot's gear to their pilot profile on the timing server:

- One ExpressLRS binding phrase connects a pilot's HDZero Goggles, EdgeTX radio, and phone or tablet browser to the same pilot profile.
- Because the radio and phone share that binding phrase, a pilot can keep **Radio Link** and **Mobile Link** signed in to their profile at the same time.
- Pilots should configure the same binding phrase on both their radio and their goggles so **Goggles Link** OSD callouts and **Sync VTX** channel pushes reach their gear.

> [!TIP]
> At open sessions, pilots who do not fly ExpressLRS can enter any personal phrase of 6 or more characters in **Mobile Link** to check in and track laps on their phone. **Goggles Link** and **Sync VTX** require a real ExpressLRS binding phrase.

## Pairing in Open Mode (Default)

By default, SlapRF runs in **Open Mode** for self-service practice nights and casual club races. Pilots pair their own radio or phone the first time they connect:

1. Open **SlapRF Link** on your EdgeTX radio or open **Mobile Link** in your phone browser.
2. Load your binding phrase from the radio, or type your binding phrase on your phone and tap **Continue**.
3. If SlapRF already has a profile linked to your binding phrase, tap **Continue as `<Callsign>`**.
4. If this is your first visit, select **Find existing** to choose your callsign from the roster, or **Create profile** to add a new pilot profile, then confirm **Continue as `<Callsign>`**.

### Managing Your Paired Profile

Once paired in Open Mode, you can manage which pilot is active on your radio or phone:

- **Not me** (on the `Continue as <Callsign>` confirmation card): Lets you select or pair a different pilot profile on that device.
- **Switch** (in the **Profile** tab): Checks you out of the active practice or race while keeping your binding phrase paired to your pilot profile for next time.
- **Unpair** (in the **Profile** tab): Checks you out, releases your practice video channel, and removes your binding phrase from that pilot profile in SlapRF. Use **Unpair** if you paired to the wrong callsign or lent your radio to another pilot.

> [!IMPORTANT]
> If you already have heats in an active race, tapping **Switch** or **Unpair** asks for confirmation first. Leaving an ongoing race forfeits your remaining heats and marks you **Did Not Complete (`DNC`)**.

## Joining an Active Event

After confirming your pilot profile, you join whichever session is running on the track:

- When a practice session or race is running, tap **Join practice** or **Join race**.
- When all sessions on the server are paused or unstarted, the screen waits at **No active event** and updates automatically as soon as the Race Director starts a session.
- Pilots assigned the [Director role](../running-events-as-director/) on an EdgeTX radio can also open paused or draft sessions from **Select Event** to start them from the flight line.

## Open Mode vs. Authenticated Mode

SlapRF supports two access modes depending on how an event is run:

- **Open Mode (default)**: Pilots pair their own devices, pick or create callsigns, and check themselves in. Event organizers can also turn off **Allow pilot self-claim** in **Settings -> SlapRF Link** if they want to assign profiles at the timing table without enabling a full admin login.
- **Authenticated Mode**: Designed for managed races and public Wi-Fi networks. An admin username and password protect the main SlapRF app, self-service pairing turns off automatically, and pilots sign in using the ExpressLRS binding phrase saved on their pilot profile by the Race Director.

For managed events, see:

- **For Race Directors & Organizers**: [Enabling Authentication](/docs/journeys/authentication/)
- **For Pilots**: [Signing In with Authentication](../pilot-authentication/)
