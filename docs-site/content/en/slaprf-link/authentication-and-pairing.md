---
title: Authentication & Pilot Pairing
weight: 3
---

**Radio Link**, **Mobile Link**, and **Goggles Link** all use your **ExpressLRS binding phrase** to recognize you and match your gear to your pilot profile. How sign-in, pairing, and sign-out work depends on whether **Authentication** is turned off or on in the main SlapRF app.

## One Binding Phrase Across Your Gear

SlapRF stores one ExpressLRS binding phrase per pilot and uses it across your goggles, radio, and phone:

- Keep the same ExpressLRS binding phrase on your radio and goggles, and enter that same phrase when signing in on **Mobile Link**.
- Because your radio and phone use the same binding phrase, both devices can stay signed in to your pilot profile at the same time.

> [!TIP]
> When **Authentication** is off, pilots who do not fly ExpressLRS can type any personal phrase of 6 or more characters into **Mobile Link** to check in and track laps on their phone. **Goggles Link** and **Sync VTX** require a real ExpressLRS binding phrase.

## Open Mode vs. Authenticated Mode

- **Open mode (Authentication Off, default)**: Best for practice nights and casual club races where pilots check themselves in. Pilots enter their binding phrase (or use the one already on their radio), then pick their callsign from the roster or create a new profile. If you want to stop new devices from claiming profiles on their own, turn off **Allow pilot self-claim** in **Settings -> SlapRF Link**.
- **Authenticated mode (Authentication On)**: Best for managed races where the Race Director controls the roster. In **Settings**, an admin username and password protect the main SlapRF app, while pilots sign in on their radio or phone using the **ExpressLRS binding phrase** saved on their pilot profile by the Race Director.

### Signing In When Authentication Is On

1. Open **Mobile Link** on your phone or **SlapRF Link** on your radio.
2. Enter your ExpressLRS binding phrase (on a radio it loads from your radio automatically) and tap **Sign in**.
3. If the Race Director already saved your binding phrase on your pilot profile, tap **Continue as `<Callsign>`** to join the active event.
4. If your binding phrase is not on any profile yet, the screen shows **Pilot profile not in SlapRF yet**. Ask the Race Director to open **Pilots** in the main SlapRF app, click **SlapRF Link** on your row, enter your binding phrase, and click **Save**.
5. Your waiting phone or radio picks up the match right away and lets you continue into the event.

## Pairing, Switching, Signing Out, and Unpairing

- **Pair** (open mode only): Links your binding phrase to the pilot profile you chose so SlapRF recognizes you automatically next time.
- **Not me** (on the `Continue as <Callsign>` screen): Lets someone else use the device. In open mode it lets you choose a different pilot profile; when Authentication is on it returns to the sign-in screen.
- **Switch** (in **Profile** when Authentication is off): Checks you out of the active practice or race while keeping your binding phrase linked to your pilot profile for next time.
- **Sign out** (in **Profile** when Authentication is on): Checks you out of the active practice or race and clears your saved phrase from the phone browser, while keeping your binding phrase on your SlapRF pilot profile so you can sign back in later.
- **Unpair** (in **Profile** when Authentication is off): Checks you out, frees your practice video channel, and removes your binding phrase from that pilot profile in SlapRF. Use this if you picked the wrong callsign or lent your radio to another pilot.

### Why Unpair Is Hidden When Authentication Is On

When **Authentication** is on, the binding phrase saved on your pilot profile in SlapRF acts as your pilot password, and pilots cannot re-pair themselves. Removing it from your profile would lock you out until the Race Director entered your binding phrase again in **Pilots**. For that reason, SlapRF hides **Unpair** when Authentication is on and shows **Sign out** instead.

> [!IMPORTANT]
> If you already have heats in an active race, tapping **Switch**, **Sign out**, or **Unpair** asks for confirmation first. Leaving an ongoing race forfeits your remaining heats and marks you **Did Not Complete (`DNC`)**.

## Joining Active Events

Pilots on **Mobile Link** and **Radio Link** join an event only while a practice session or race is running:

- If every session on the server is paused, unstarted, or finished, the screen waits on **No active event**.
- As soon as the Race Director starts or resumes a session, the screen updates to **Join practice** or **Join race**.
- Pilots with the [Director role](../running-events-as-director/) on an EdgeTX radio still see paused and draft sessions in **Select Event** so they can start them from the flight line.
