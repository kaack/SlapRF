---
title: Authentication & Pilot Pairing
weight: 3
---

**Radio Link** (on EdgeTX radios) and **Mobile Link** (in phone browsers) use your **ExpressLRS binding phrase** to identify you and match your device to your pilot profile. How sign-in, pairing, and sign-out behave depends on whether **Authentication** is turned off or on in the main SlapRF app.

## How ExpressLRS Identity Works

1. Your radio firmware or phone browser hashes your ExpressLRS binding phrase locally into a 6-byte ExpressLRS UID (`XX:XX:XX:XX:XX:XX`).
2. SlapRF matches that 6-byte UID against the ExpressLRS UID stored on your pilot profile. The raw binding phrase is never sent as your polling header.
3. Because both your radio and your phone derive the same 6-byte UID from your binding phrase, you can keep both devices signed into your pilot profile at the same time.
4. SlapRF stores one binding phrase per pilot and uses it for goggles, radio, and phone. Keep the same phrase on all of your ExpressLRS gear.

The **Profile** tab shows your UID two ways: colon hex marked **(Hex)**, and comma-separated numbers marked **(Dec.)**. Use either one to compare with the UID in the ExpressLRS Lua script or Configurator.

> [!TIP]
> In open mode (when **Authentication** is off), pilots who do not fly ExpressLRS can enter any personal passphrase of 6 or more characters in **Mobile Link** to derive a consistent 6-byte UID on their phone. That passphrase works for check-in and lap tracking only. Goggles Link and VTX channel pushes need your real ExpressLRS binding phrase.

## Open Mode vs. Authenticated Mode

| Setting in SlapRF | How pilots sign in | Self-service pairing | Best for |
| :--- | :--- | :--- | :--- |
| **Authentication Off** (default) | Enter any binding phrase or sync from the radio, then pick or create a callsign. | Enabled by default (**Allow pilot self-claim** can be turned off separately in **Settings -> SlapRF Link**). | Open practice nights and casual club races where pilots check themselves in. |
| **Authentication On** | Sign in with the ExpressLRS binding phrase saved on your pilot profile by the admin. | Turned off automatically. Pilots cannot claim unpaired profiles or create new profiles. | Sanctioned races and managed events where the admin controls the roster and credentials. |

### Signing In When Authentication Is Enabled

When **Authentication** is enabled in **Settings** on the main SlapRF app, the admin username and password protect the Race Director app, while pilots use their **ExpressLRS binding phrase** as their pilot credential:

1. Open **Mobile Link** (`http://<server-ip>:8090/fly/`) on your phone or **SlapRF Link** on your radio.
2. Enter your ExpressLRS binding phrase (or sync your radio UID) and tap **Sign in**.
3. If your pilot profile already exists in SlapRF with that binding phrase, tap **Continue as `<Callsign>`** to proceed to the active event.
4. If no profile in SlapRF has your UID yet, the screen displays **Pilot profile not in SlapRF yet** and instructs you to ask the admin to add your profile with your binding phrase.
5. In the main SlapRF app, the admin opens **Pilots**, adds or selects your callsign, opens the **SlapRF Link** dialog, enters your **ExpressLRS binding phrase**, and clicks **Save**.
6. Your waiting phone or radio detects the match automatically within a second (or when you tap **Sign in**) and lets you continue into the event.

## Pairing, Switching, Signing Out, and Unpairing

Each profile action affects your active session, your device storage, and your server pilot profile differently:

| Action | When shown | Active event roster | Local device phrase / UID | Server pilot profile UID |
| :--- | :--- | :--- | :--- | :--- |
| **Pair** | Open mode (first-time setup or **Not me**) | Unchanged until you join the event | Saved on device | Saves your 6-byte UID onto the chosen pilot profile |
| **Not me** (on confirmation card) | Always on `Continue as <Callsign>` | Unchanged | Open mode: kept so you can pair another slot. Authenticated mode: cleared so another pilot can sign in | Unchanged |
| **Switch** | **Profile** tab when Authentication is **Off** | Checks you out of the active practice or race | Kept on device for quick re-entry | Kept on your server pilot profile |
| **Sign out** | **Profile** tab when Authentication is **On** | Checks you out of the active practice or race | Cleared from phone browser storage (returns to login screen) | Kept on your server pilot profile so your login continues to work |
| **Unpair** | **Profile** tab when Authentication is **Off** | Checks you out and releases your practice VTX channel | Kept on radio backpack; cleared from active session | **Erased** from your pilot profile on the SlapRF server |

### Why Unpair Is Hidden When Authentication Is Enabled

In open mode, pilots pair themselves to a callsign, so **Unpair** gives them a way to remove their ExpressLRS UID from a profile if they picked the wrong callsign or lent a radio to another pilot.

When **Authentication** is enabled, your ExpressLRS binding phrase on the server is your login credential and self-claim is locked. Erasing that UID from the server would lock you out of your own profile until the admin manually re-entered your binding phrase in **Pilots**. For that reason, **Unpair** is hidden in authenticated mode, and **Sign out** safely logs you out on your device without deleting your server credential.

> [!IMPORTANT]
> If you already have heats in an active race, tapping **Switch**, **Sign out**, or **Unpair** asks for confirmation first. Checking out of an ongoing race forfeits your remaining heats and marks you **Did Not Complete (`DNC`)**.

## Joining Active Events

Pilots on **Mobile Link** and **Radio Link** can join an event only while a practice session or race is actively running on the server:

- If all sessions on the server are paused, unstarted, or completed, Step 3 displays **No active event** (`Wait for the Director to start a race or practice`).
- As soon as the Director starts or resumes a session, the screen updates to **Join practice** or **Join race**.
- Pilots assigned the [Director role](../running-events-as-director/) on an EdgeTX radio still see paused and draft sessions in **Select Event** so they can open and start them from the flight line.
