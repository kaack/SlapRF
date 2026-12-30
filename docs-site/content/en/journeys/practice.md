---
title: Solo & Club Practice
weight: 1
audience: [pilots, practice_directors]
---

Set up a single-gate practice session, fly right away with the built-in AI detector or traditional DSP thresholds, and hear spoken lap callouts.

## Prerequisites

Install the [SlapRF App](../../getting-started/installation) on your phone, tablet, or computer and prepare one flashed [Hub timer](../../hardware/flashing).

## Practice Setup

{{% steps %}}

### Select & Connect Hub

Open **Network** and choose your connection mode in the **Timing system** dropdown:
- **SlapRF (Bluetooth)**: Power your Hub at the Start / Finish gate, tap **Pair Device** or **Connect**, and select your Hub.
- **SlapRF (Wi-Fi)**: Power your Hub at the Start / Finish gate, join its Wi-Fi hotspot or your shared `2.4 GHz` router, and tap **Connect** or **Discover**.
- **SlapRF (USB)**: Plug your Hub into your phone or computer over USB-C and tap **Connect USB**.

Confirm the connected timer chip shows a green live indicator.

### Add Pilots

Open **Pilots** and enter each pilot's callsign, optional phonetic spelling for voice callouts, and default 5.8 GHz channel.

### Configure Session Track & Crossing Detector

Open **Practice**, select or create a practice session, and open its **Track** tab:
- Confirm your active gate timer sits on the track line with the checkered Start / Finish flag selected.
- Choose **AI** or **DSP** in the **Crossing detector** card. **AI** uses the built-in `SlapRF Base` model with no threshold setup. **DSP** uses traditional `Enter` and `Exit` dBm thresholds.
- Adjust **Timing rules** if needed. Each practice session stores its own track layout and timing rules independently.

### Start Flying

Open **Pilots** in your **Practice** session to assign active pilot channels, tap **Start**, and fly:
- **In AI mode**: Arm your quad and fly through the Start / Finish gate. `SlapRF Base` detects passes right away with no calibration. You can fine-tune or train custom models later in [AI Detection & Training](../ai-crossing-detection).
- **In DSP mode**: Fly 2 to 3 clean passes through the gate. Gates start at `-58 dBm` Enter and `-68 dBm` Exit and stay fixed until you change them. Open the **Signals** tab to drag the **Enter** and **Exit** pills or tap **Calibrate** for a one-click fit from your recent passes.

{{% /steps %}}

## DSP Threshold Tuning

In **DSP** mode, gates start at `-58 dBm` Enter and `-68 dBm` Exit and never shift on their own. To tune a gate after a few passes, open **Signals**, select your timer chip, and drag the **Enter** and **Exit** pills, tap **Calibrate**, or open **Fine-tune**:

| Parameter | Adjustment Guide |
| :--- | :--- |
| 5.8 GHz RF Sensitivity (`0%`–`100%`) | Hardware 5.8 GHz VTX receive gain (`±20 dB`, `50%` default; 2.4 GHz link unaffected). Slide down toward **`Indoor Whoop` (`0%`)** indoors to suppress wall/ceiling multipath reflections and adjacent-lane crosstalk, or slide up toward **`Open Field` (`100%`)** on wide outdoor gates. |
| Enter Threshold (`dBm`) | Signal level that starts a crossing. Raise it closer to `0 dBm` if nearby lanes trigger false laps, or lower it if fast passes are missed. |
| Exit Threshold (`dBm`) | Signal level that closes the crossing window. Keep it `6` to `12 dBm` below Enter to prevent double-triggers. |
| Min Lap Time (`s`) | Minimum seconds between consecutive valid laps for the same pilot. |

Any timer with custom overrides shows a sky-blue indicator in **Signals** and **Track**. Tap **Clear calibration** in **Signals** at any time to restore default values.

## Audio Callouts

Enable **Beep on crossing** in your session's **Track** tab for an immediate tone when a pass registers. Open **Settings -> Announcer** to choose your offline voice, volume, and callout style.

## Review Laps & Pit-Stop Breaks

Open **Review** inside your **Practice** session to scratch missed-gate laps, fix false triggers on the signal trace, or split battery-swap pit stops with a **Break**. See [Managing Laps & Breaks](../managing-laps) for details.
