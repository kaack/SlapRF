---
title: Using Mobile Link
weight: 12
---

This page shows pilots how to open Mobile Link on a phone, sign in, and use each screen. The Race Director must turn on **Mobile Link** first. See [Settings & Pilot Link](../pilot-link-settings/).

## Open Mobile Link

1. Connect your phone to the same Wi-Fi network or hotspot as the SlapRF timer.
2. Ask the Race Director to show the **Mobile Link QR** code from the **Pilot Link** page.
3. Scan the QR code with your phone camera.
4. Wait for the loading screen to finish.

If you cannot scan the code, type the address shown under the QR code into your phone browser. It looks like `http://192.168.1.26:8090/fly/`.

## Sign In

Sign-in has three steps, the same as on the radio. The bottom menu appears only after you join an event.

### Step 1: Enter Your Binding Phrase

1. Type your ExpressLRS binding phrase. You can also enter a 6-byte UID.
2. Tap **Continue**, or **Sign in** if Authentication is on.

Mobile Link saves your phrase on this phone so you can skip this step next time.

### Step 2: Confirm Your Pilot Profile

- If SlapRF finds a pilot profile with your UID, tap **Continue as `<Callsign>`**.
- If the profile is not yours, tap **Not me**.
- If no profile has your UID, tap **Find existing** to pick your callsign from the list, or **Create profile** to add a new one. After you pick one, you come back to **Continue as `<Callsign>`**.

When Authentication is on, pilots cannot pick or create profiles. If no profile has your UID, the screen tells you to ask the admin to add your binding phrase to your profile. See [Authentication & Pilot Pairing](../authentication-and-pairing/).

### Step 3: Join the Event

- If a practice or race is running, tap **Join practice** or **Join race**.
- If nothing is running, the screen shows **No active event**. Keep it open. It updates when the Race Director starts an event.

### Coming Back Later

When you open Mobile Link again, the **Resuming session** screen checks the server, your profile, and the active event. Tap **Resume** to go straight back in, or **Full setup** to start again from Step 1.

## Move Around the App

- **Bottom menu**: Swipe the menu sideways to see more screens. Tap the three dots (**⋮**) on the right edge to open the drawer with **Settings**, **About**, the theme switch, and the language switch.
- **Back**: Use your phone's back gesture or the back arrow at the top left. Mobile Link goes back one screen at a time, the same way the radio app does.
- **Top bar**: Shows your pilot color and callsign, the announcer button, and a status pill. Tap the announcer button to turn spoken lap times on or off.

## Practice Screens

| Screen | What you can do |
| :--- | :--- |
| **My Practice** | See your last lap with a sparkline of recent laps in your pilot color, your channel, and your track state. Read **Personal best**, **Best 3-consec**, and **Avg lap**. Tap **Sync VTX** to push your channel to your quad, or **Release** to free your channel. Your recent laps show below. |
| **Channels** | Pick a band, then tap a channel. Mobile Link keeps other pilots on their channels and shows only channels in that band that do not overlap channels already in use. Tap a taken channel to share it with that pilot. |
| **Laps** | Scroll through every lap. Tap a lap to scratch it, tap again to restore it. A scratched lap shows a delete button, and deleting asks for confirmation. Tap **Best** to jump to your fastest lap, and **Top** to go back to the newest lap. |

## Race Screens

| Screen | What you can do |
| :--- | :--- |
| **My Race** | See your next heat, channel, position, and countdown. Tap **Ready up** when you are on the flight line, and **Sync VTX** to push your race channel. During a heat, follow your live lap count and lap times. |
| **Queue** | Open Qualifier stages only. Tap an open seat to join a heat, or tap **Leave queue**. Your cell shows **You** in your pilot color. |
| **Schedule** | See every heat with the pilot in each seat. A light bar in each pilot's color marks every seat. Tap **Jump to my heat** or **Current heat**. |
| **Standings** | See live rankings with the cutoff line. Your row shows in your pilot color. |

## Profile and Settings

- **Profile**: Shows your callsign, channel, and ExpressLRS UID in **(Hex)** and **(Dec.)** format. Tap **Switch** to change pilots, or **Unpair** to remove your UID from the profile. When Authentication is on, you see **Sign out** instead.
- **Settings**: Set **Lap audio** to **Voice**, **Beep**, or **Off**, and pick an **Announcer voice**. Mobile Link says "Announcer on" or "Announcer off" when you change between voice and the other modes.

## Alerts from the Race Director

| Alert | What happens on your phone |
| :--- | :--- |
| **Buzz** | Your phone plays a vibration sound. |
| **Message** | A popup shows the message until you tap **Acknowledge**. |
| **Sign out** | Mobile Link returns you to the profile screen. |

> [!TIP]
> Keep your phone volume up and Mobile Link open. Browsers pause sound when the app is in the background or the phone is locked. Mobile Link keeps the screen on while it is open.
