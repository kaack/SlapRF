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

Your bindings are saved on the radio's SD card at `/LOGS/slaprf_dir_sw.txt` and apply automatically across both **Race Director** and **Race Pilot** views whenever you have the Director role for the active event.

## Switch Actions & Safety Rules

| Binding | Heat State | Action on Trigger | Active While CH5 Armed? | Active Over Modals? |
| :--- | :--- | :--- | :--- | :--- |
| **Start / Stop Heat** | Staged | Starts the heat countdown | No (blocked in flight) | No |
| **Start / Stop Heat** | Countdown | Cancels the countdown | No (blocked in flight) | No |
| **Start / Stop Heat** | Running | Finishes / stops the heat | No (blocked in flight) | No |
| **Emergency Stop** | Any | Immediately triggers Emergency Stop (pilots hold on pads) | **Yes** | **Yes** |

{{< callout type="info" >}}
Both switches are paused while you are inside **Director Settings**, so flipping switches to bind them will never accidentally start or stop a heat.
{{< /callout >}}

## Supported Switch Types (Edge-Triggered)

SlapRF Link triggers strictly on the **transition** into the bound position (`inactive → active`) with a `0.6 s` debounce cooldown — never on the resting state of a switch:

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

## How Detection Works

EdgeTX Lua scripts run while the SlapRF Link app is open in the foreground (`~20–30 Hz`). On each tick, SlapRF Link reads your configured switches via EdgeTX's `getValue()` API (`<50 ms` latency) and sends the corresponding CRSF command over your radio's Wi-Fi backpack. If you exit the SlapRF Link app back to EdgeTX's main telemetry screen, EdgeTX suspends the script until you reopen it.
