---
title: Running Events as a Director
weight: 11
audience: [race_directors, practice_directors]
---

Race and practice directors can run an entire session from the flight line while still flying their own packs and heats on the same radio.

## Assign the Director Role

In the SlapRF app, you assign the **Director** role per race or practice session. You can enable one director or several co-directors on the same event.

1. Open **Pilots**, **Practice -> Pilots**, or **Races -> Pilots** in the SlapRF app.
2. Click the **SlapRF Link** icon on the pilot row.
3. Select the **Roles** tab.
4. Set **Director** to **On** for each race or practice session that pilot will run, then click **Save**.

If the pilot already has **SlapRF Link** open on their radio, their role updates automatically over local Wi-Fi.

## Open or Switch Events on the Radio

Standard pilots join whichever session is currently active on the track. Pilots with the **Director** role get an event picker on the radio so they can open, inspect, or start any session:

1. Select a race or practice session from the **Select Event** list to inspect its status, format, and pilot count.
2. Select **Open** to enter that event in **Director View**.
3. Open **Run** to start, pause, or resume the session. If another event is already active on the track, confirm the prompt to pause the other event first.
4. To switch to another race or practice session later, press **RTN** or tap the back chevron from the main menu to return to **Select Event**.

## Switch Between Director View and Pilot View

When you fly in the same race or practice session you direct, you can flip between **Director View** and **Pilot View** at any time on the main menu:

{{< themed-image light="/images/slaprf-link-director-role-switch.gif" dark="/images/slaprf-link-director-role-switch-dark.gif" alt="Switching Between Director View and Pilot View on Color EdgeTX Radios" >}}

- **Director View (`DIR`)**: Manage track rules, check in pilots, run heats, and review `5.8 GHz` RSSI crossings.
- **Pilot View (`PILOT`)**: Open **My Race** or **My Practice** to check your assigned heat and channel, push your VTX channel to your quad, mark yourself **Ready**, join the flight-line queue, and read your personal lap splits.

### Color Radios

Use the **`DIR | PILOT`** toggle in the top header bar of the main menu. Tap **`PILOT`** directly on touchscreen radios, or roll the jog wheel up to **`DIR | PILOT`** and press **ENTER** to switch views. Select **`DIR`** in the same spot to return to **Director View**.

### Monochrome Radios

Monochrome radios provide the same **`DIR`** and **`PILOT`** switch in both menu styles:

- **Carousel menu**: Roll the jog wheel up to the **`DIR`** or **`PILOT`** badge in the top-right corner of the header bar and press **ENTER**. Roll to flip the badge, then press **ENTER** to switch views.
- **List menu**: Select the **Current View** row at the top of the main menu, roll the jog wheel to toggle between **`DIR`** and **`PILOT`**, and press **ENTER**.

{{< themed-image light="/images/slaprf-link-director-mono-switch.png" dark="/images/slaprf-link-director-mono-switch-dark.png" alt="Switching Between Director View and Pilot View on Monochrome EdgeTX Radios" >}}

> [!TIP]
> Bound [Director Radio Switches](../director-switches/) remain active while you are in **Pilot View**. You can trigger **Start / Stop Heat** straight from your **My Race** screen on the start blocks, and **Emergency Stop** works from any race screen.

## Flight-Line Director Tools

| Screen | What you can do |
| :--- | :--- |
| **Track** | Adjust minimum lap time and check gate timer status. |
| **Pilots** | Check pilots in or out of the roster and assign video channels. |
| **Queue** | Manage the flight-line pilot queue during Open Qualifier stages. |
| **Run** | Alert seated pilots, push VTX channels, start or pause the clock, and confirm heat finishes. |
| **Schedule** | Browse completed, active, and upcoming heats across the bracket. |
| **Review** | Unlock heats or open recent practice laps in the **RSSI Crossing Editor** to add, move, or ignore gate passes. |
| **Standings** | View live race rankings or fastest-lap practice leaderboards. |
| **Signals** | Monitor live `5.8 GHz` RSSI bars and per-channel traces across active pilots. |

## Alert Pilots from the SlapRF App

From the timing computer, open the **Pilot Link** config page in the main SlapRF app to buzz or message a single pilot, or broadcast a message to every online radio and phone. See [Settings & Pilot Link](../pilot-link-settings/#the-pilot-link-config-page).
