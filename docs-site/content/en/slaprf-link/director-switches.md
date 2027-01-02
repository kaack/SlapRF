---
title: Director Radio Switches
weight: 12
audience: [race_directors]
---

Map physical switches or EdgeTX logical switches on your radio to start, cancel, finish, or emergency-stop a race heat with your hands on the sticks.

## Configure Switches

1. Assign your pilot profile the [Director role](../running-events-as-director/) and open the race in **SlapRF Link** on your radio.
2. Open **Settings** from the Race Director menu.
3. Select **Start / Stop Heat** or **Emergency Stop** and press **Enter** to edit the binding.
4. Choose a switch using either method:
   - **Auto-detect**: Flip a physical switch or trigger a logical switch. The box updates live with the switch name and position while staying in edit mode so you can test each position.
   - **Jog wheel**: Turn the wheel to pick `OFF`, a physical switch position, or a logical switch from `L01` to `L16`.
5. Press **Enter** to save, or press **RTN** to cancel.

SlapRF Link stores your bindings on the radio SD card. Your switches work whenever SlapRF Link is open on your radio screen and you hold the Director role for the active race.

## Switch Actions

| Binding | Heat State | Action | Active While Armed |
| :--- | :--- | :--- | :--- |
| **Start / Stop Heat** | Staged | Starts the heat countdown | {{< no >}} |
| **Start / Stop Heat** | Countdown | Cancels the countdown | {{< no >}} |
| **Start / Stop Heat** | Running | Finishes the heat | {{< no >}} |
| **Emergency Stop** | Any | Halts the heat and tells pilots to hold on the pads | {{< yes >}} |

### Where Each Switch Works

- **Start / Stop Heat**:
  - **Run** screen in Race Director view
  - **My Race** screen in Race Pilot view
- **Emergency Stop**:
  - Any screen in Race Director or Race Pilot view, except **Settings**

## Supported Switch Types

SlapRF Link triggers once on each transition into the bound position.

- **Momentary switch**: Press once to trigger, then release. Ideal for **Start / Stop Heat**, such as `SH ↓`.
- **2-way switch**: Flip into the bound position to trigger. Flip back and return to trigger again.
- **3-way switch**: Bind the up, middle, or down position. Binding the middle position triggers when moving from up to middle or from down to middle.
- **Logical switch**: Bind `L01` through `L16`. Triggers each time the logical switch turns true.

## Example: Two-Switch Emergency Stop Combo

Combine two switches in EdgeTX to require a deliberate two-switch press for **Emergency Stop**:

1. Open **Model Setup -> Logical Switches** on your radio.
2. Configure `L01` with `Func = AND`, `V1 = SH↓`, and `V2 = SF↓`.
3. Optionally set **Delay** to `0.3` to require a short hold.
4. Open **SlapRF Link -> Race Director -> Settings -> Emergency Stop** and press **Enter**.
5. Pull both `SH↓` and `SF↓` together until `L01` appears, then press **Enter** to save.
