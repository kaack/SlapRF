---
title: Director Radio Switches
weight: 6
---

When a Race Director is flying in a heat with goggles on, reaching for the touchscreen or a laptop isn't practical. **Director Radio Switches** let you bind physical switches or EdgeTX logical switches (`L01`–`L16`) to start, cancel, finish, or emergency-stop a heat straight from your hands on the sticks.

## Configuring Switches

1. Open **SlapRF Link** on your EdgeTX radio and join a race where you have the **Director** role.
2. From the Race Director menu, scroll down and open **Settings**.
3. Select **Start / Stop Heat** or **Emergency Stop** and press **Enter** (or tap the value box) to enter edit mode.
4. Bind a switch in either of two ways:
   - **Auto-detect**: Flip any physical switch (`SA`–`SH`) or trigger a logical switch (`L01`–`L16`). The box updates live with the switch name and position (`↑`, `–`, or `↓`) while staying in edit mode so you can cycle through positions freely.
   - **Jog wheel**: Turn the wheel to scroll through `OFF`, physical switch positions, and logical switches `L01`–`L16`.
5. Press **Enter** to save (or **RTN** to cancel).

Your bindings are saved on your radio's SD card and apply automatically whenever **SlapRF Link** is open on screen and you have the Director role for the active event.

## Switch Actions & Safety Rules

| Binding | Heat State | Action on Trigger | Where Active | Active While Armed? |
| :--- | :--- | :--- | :--- | :--- |
| **Start / Stop Heat** | Staged | Starts the heat countdown | **Run** (Director) / **My Race** (Pilot) | No (blocked in flight) |
| **Start / Stop Heat** | Countdown | Cancels the countdown | **Run** (Director) / **My Race** (Pilot) | No (blocked in flight) |
| **Start / Stop Heat** | Running | Finishes / stops the heat | **Run** (Director) / **My Race** (Pilot) | No (blocked in flight) |
| **Emergency Stop** | Any | Immediately triggers Emergency Stop (pilots hold on pads) | Anywhere in the event (except **Settings**) | **Yes** |

## Supported Switch Types (Edge-Triggered)

SlapRF Link triggers strictly on the **transition** into the bound position — never on the resting state of a switch:

- **Momentary switch (recommended for Start / Stop Heat, e.g. `SH ↓`)**: Press once to trigger; spring-returns automatically.
- **2-way switch (e.g. `SF ↓`)**: Triggers once when flipped into the bound position. Leaving the switch in that position does nothing until you flip it away and back again.
- **3-way switch (e.g. `SD ↑`, `SD –`, `SD ↓`)**: Works in any position. Binding the middle position (`SD –`) triggers on transitions from **either** `↑ → –` or `↓ → –`.
- **Logical switches (`L01`–`L16`)**: Triggers on the `FALSE → TRUE` transition of any EdgeTX logical switch.

## Example: Two-Switch Emergency Stop Combo (`L01`)

To prevent accidental bumps during a race while keeping Emergency Stop available mid-flight, create a logical switch in EdgeTX that requires two switches at once (or a short hold):

1. Open **Model Setup → Logical Switches** on your EdgeTX radio.
2. Configure `L01`:
   - **Func**: `AND`
   - **V1**: `SH↓`
   - **V2**: `SF↓`
   - *(Optional)* **Delay**: `0.3` (requires holding both for 0.3 s)
3. Open **SlapRF Link → Race Director → Settings → Emergency Stop**, press **Enter**, trigger your `SH↓ + SF↓` combo (`L01` appears automatically), and press **Enter** to save.
