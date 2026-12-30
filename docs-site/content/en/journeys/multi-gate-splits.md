---
title: Multi-Gate Section Splits
linkTitle: Multi-Gate Splits
weight: 2
audience: [practice_directors, race_directors]
---

A single gate measures total lap time. Adding wireless Spoke timers around the track breaks each lap into section splits so you can see exactly where you gain or lose time.

## How Splits Work

When timers sit at sequential gates along the course, SlapRF times each section independently before closing the full lap at Start / Finish:

| Track Segment | Recorded Split |
| :--- | :--- |
| Start / Finish -> Gate 2 | Section 1 (`S1`) |
| Gate 2 -> Gate 3 | Section 2 (`S2`) |
| Last Gate -> Start / Finish | Final section + completed lap time |

Each Spoke streams its 5.8 GHz signal samples back to the Hub over 2.4 GHz wireless while the Hub keeps every Spoke clock synchronized.

## Track Setup

{{% steps %}}

### Flash Spokes

Use the [Firmware Flasher](../../hardware/flashing) or the built-in **Flasher** in the app to give each Spoke board a unique label from `T1` to `T6` on the same firmware version as your Hub. Spokes run the same universal firmware across every Hub mode.

### Place Timers

In Bluetooth, Wi-Fi, or PoE mode, place your Hub at Start / Finish and place Spokes at split gates around the track. In USB mode, keep the Hub plugged into your computer or phone at the bench, place `T1` at Start / Finish, and place extra Spokes at split gates. Raising a bench Hub onto a table or crate off damp grass improves wireless range.

### Set Gate Order

Open **Network** to confirm your Hub and powered Spokes report `Online`. Open **Practice** or **Races**, go to the **Track** tab, drag your active timers onto the track line in flight order, and click the checkered flag under your Start / Finish gate. Each session and race saves its own gate order independently.

### Start Flying

Tap **Start** in your **Practice** session:
- **In AI mode**: Fly right away through all gates with no per-gate calibration. See [AI Detection & Training](../ai-crossing-detection).
- **In DSP mode**: Fly 2 to 3 complete laps through every gate. Open **Signals**, select any timer chip, and drag its **Enter** and **Exit** pills or tap **Calibrate**.

{{% /steps %}}

## Reading Split Data

After flying a pack, open the **Laps** and **Trends** tabs in Practice to inspect your splits:

| View | What It Shows |
| :--- | :--- |
| Lap Table | Side-by-side section splits for every lap alongside your Theoretical Best Lap. |
| Section Consistency | Per-section variance charts showing which obstacle or turn costs the most time across a pack. |
| Per-Gate Fine-Tune | Select an individual timer chip in **Signals** to adjust one tight or fast gate without changing the rest of the track. |
