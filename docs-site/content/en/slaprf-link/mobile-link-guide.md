---
title: Using Mobile Link
weight: 12
---

Scan the Race Director's QR code on track Wi-Fi to open Mobile Link in your phone browser, sign in to your pilot profile, and follow practice or race heats from the flight line.

Your Race Director needs to turn on **Mobile Link** first. See [Settings & Pilot Link](../pilot-link-settings/).

## Open Mobile Link on Your Phone

1. Connect your phone to the same Wi-Fi network or hotspot as the SlapRF timing computer.
2. Ask the Race Director to show the **Mobile Link QR** code from the **Pilot Link** config page in the main SlapRF app.
3. Scan the QR code with your phone camera and wait for the loading screen to finish.

If your camera cannot scan the code, type the address printed under the QR code into your browser. It looks like `http://192.168.1.26:8090/fly/`.

## Sign In to Your Pilot Profile

Sign-in follows the same three steps as the EdgeTX radio app. The bottom navigation bar appears once you join an event.

### Step 1: Enter Your Binding Phrase

1. Type your ExpressLRS binding phrase, or enter your 6-byte UID.
2. Tap **Continue**, or **Sign in** if Authentication is enabled.

Mobile Link remembers your phrase on this phone so you do not have to type it again next time.

### Step 2: Confirm Your Profile

- If SlapRF finds a pilot profile matching your UID, tap **Continue as `<Callsign>`**.
- If that profile belongs to someone else, tap **Not me**.
- If no profile matches your UID yet, tap **Find existing** to pick your callsign from the roster, or **Create profile** to add yourself. After you pick a profile, you return to **Continue as `<Callsign>`**.

When Authentication is on, pilots cannot pick or create profiles on their own. If no profile matches your UID, ask the admin to add your binding phrase to your pilot profile in the main SlapRF app. See [Authentication & Pilot Pairing](../authentication-and-pairing/).

### Step 3: Join the Active Event

- If a practice session or race is running, tap **Join practice** or **Join race**.
- If no event is running yet, the screen shows **No active event**. Leave the page open and it updates automatically as soon as the Race Director starts a session.

### Returning Later

The next time you open Mobile Link, the **Resuming session** screen checks the server, your saved profile, and the active event. Tap **Resume** to jump straight back in, or **Full setup** to start from Step 1.

## Moving Around Mobile Link

- **Bottom bar**: Swipe the bottom menu sideways to reach more screens. Tap the three dots (**⋮**) on the right edge to open the drawer for **Settings**, **About**, the theme switch, and the language switch.
- **Back navigation**: Use your phone's back gesture or tap the back arrow at the top left to step back one screen at a time, just like on the radio.
- **Top bar**: Shows your pilot color and callsign, the announcer toggle button, and your current track status pill. Tap the announcer button to turn spoken lap times on or off.

## Practice Screens

- **My Practice**: Shows your last lap time next to a recent-lap sparkline in your pilot color, your current video channel, and your track state. Below that, check your **Personal best**, **Best 3-consec**, **Avg lap**, and recent laps. Tap **Sync VTX** to push your channel to your quad, or **Release** to free your channel when you finish flying.
- **Channels**: Pick a video band, then tap a channel. Mobile Link keeps other pilots on their assigned channels and shows only channels in your chosen band that do not overlap channels already in use. Tap an occupied channel if you want to share it with that pilot.
- **Laps**: Scroll through every recorded lap. Tap a lap to scratch it, and tap again to restore it. Once a lap is scratched, tap its delete button and confirm to remove it permanently. Tap **Best** to jump to your fastest lap, or **Top** to return to the newest lap.

## Race Screens

- **My Race**: Shows your next heat, assigned channel, position, and start countdown. Tap **Ready up** when you reach the flight line, and tap **Sync VTX** to push your race channel to your quad. During a heat, follow your live lap count and lap times here.
- **Queue**: Appears during Open Qualifier stages. Tap an open seat to join a heat, or tap **Leave queue** to step out. Your seat shows **You** in your pilot color.
- **Schedule**: Lists every heat and the pilots seated in each one, marked with a light bar in each pilot's color. Tap **Jump to my heat** or **Current heat** to find your place quickly.
- **Standings**: Shows live rankings and the cutoff line, with your row highlighted in your pilot color.

## Profile and Settings

- **Profile**: Displays your callsign, video channel, and ExpressLRS UID in both **(Hex)** and **(Dec.)** formats. Tap **Switch** to change pilots, or **Unpair** to clear your UID from the profile. When Authentication is on, you see **Sign out** instead.
- **Settings**: Set **Lap audio** to **Voice**, **Beep**, or **Off**, and choose an **Announcer voice**. Mobile Link speaks "Announcer on" or "Announcer off" when you switch between voice and the other audio modes.

## Alerts from the Race Director

The Race Director can reach you from the **Pilot Link** config page in the main SlapRF app:

- **Buzz**: Plays a phone vibration sound so you notice the alert even across iOS and Android browsers.
- **Message**: Opens a popup with the director's message until you tap **Acknowledge**.
- **Sign out**: Signs your phone out and returns you to the profile screen.

> [!TIP]
> Keep your phone volume up and leave Mobile Link open on screen. Mobile browsers pause audio when a tab goes to the background or the phone locks. Mobile Link keeps your screen awake while it is open.
