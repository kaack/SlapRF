---
title: Solo & Club Practice
weight: 1
---

Set up a single-gate practice session, fly immediately with the pre-trained `SlapRF Base` AI detector (or calibrated DSP thresholds), and hear spoken lap callouts.

## Prerequisites

Install the [SlapRF Timing Application](../../getting-started/installation) on your Android phone, iOS device, or computer and prepare one flashed Hub timer (`H1`: [Bluetooth, Wi-Fi, or USB](../../hardware/flashing)).

## Practice Setup

{{% steps %}}

### Select & Connect Hub

Open **Network** and choose your mode in the **Timing system** dropdown:
- **SlapRF (Bluetooth)**: Power `H1` at the Start / Finish gate, click **Pair Device** (or **Connect** for a previously paired Hub), and select your Hub.
- **SlapRF (Wi-Fi)**: Power `H1` at the Start / Finish gate, join the Hub's `2.4 GHz` hotspot (`SlapRF-H1-xxxx`) or connect to the same `2.4 GHz` Wi-Fi router (**Join Wi-Fi Network** mode), and click **Connect** (or **Discover**).
- **SlapRF (USB)**: Plug `H1` into your phone or computer over USB-C (with `T1` powered at Start / Finish, or `H1` placed directly at the gate) and click **Connect USB**.

Confirm the connected timer chip shows a green live indicator.

### Add Pilots

Open **Pilots** and enter each pilot's callsign, optional phonetic spelling for text-to-speech pronunciation, and default 5.8 GHz channel (such as `R1 5658` or `F4 5800`).

### Configure Session Track & Crossing Detector

Open **Practice**, select or create a practice session, and open its **Track** tab:
- Confirm your active gate timer (`H1` or `T1`) sits on the track line with the checkered Start / Finish flag selected.
- Choose **AI** or **DSP** in the **Crossing detector** card. **AI** uses the pre-trained **`SlapRF Base (1P)`** model with no dBm threshold setup. **DSP** uses traditional `Enter` and `Exit` dBm hysteresis thresholds.
- Adjust track-wide or per-timer **Timing rules** (`Min lap time`, `Max lap time`, `Min crossing time`, and `Beep on crossing`) if needed. Each practice session stores its own track layout and timing rules independently.

### Start Flying

Open **Pilots** in your **Practice** session to assign active pilot channels, tap **Start**, and fly:
- **In AI mode**: Arm your quad and fly through the Start / Finish gate. `SlapRF Base` detects gate crossings immediately with no threshold calibration. You can later fine-tune or train custom models in **Review** and **AI Training** (see [AI Crossing Detection & Training](../ai-crossing-detection)).
- **In DSP mode**: Fly 2 to 3 clean passes through the gate. Gates start at `-58 dBm` Enter and `-68 dBm` Exit and stay fixed unless you change them. Open the **Signals** tab to drag the **Enter** and **Exit** pills, click **Calibrate** on your selected timer for a one-click fit from recent passes, or adjust **5.8 GHz RF sensitivity** in **Fine-tune**.

{{% /steps %}}

## DSP Threshold Tuning

In **DSP** mode, gates start at `-58 dBm` Enter and `-68 dBm` Exit and never shift on their own in the background. To tune a gate after a few passes, open the **Signals** tab within the **Practice** page and select your timer chip (`H1` or `T1`-`T6`). Drag the **Enter** and **Exit** pills on the chart, click **Calibrate** to compute static thresholds once from recent passes, or open **Fine-tune** to adjust **5.8 GHz RF sensitivity** and timing rules:

| Parameter | Adjustment Guide |
| :--- | :--- |
| Enter Threshold (`dBm`) | Signal level that starts a crossing. Raise it (closer to `0 dBm`) if nearby lanes trigger false laps; lower it if fast passes are missed. |
| Exit Threshold (`dBm`) | Signal level that closes the crossing window (`6` to `12 dBm` below Enter prevents double-triggers). |
| Min Lap Time (`s`) | Minimum seconds between consecutive valid laps for the same pilot. |

Any timer with custom threshold or timing overrides displays a sky-blue indicator in **Signals** and **Track**. Tap **Clear calibration** on that timer in **Signals** at any time to restore default values.

## Audio Callouts

Enable **Beep on crossing** in your session's **Track** tab (`Off | On` in **AI** mode, or `Off | Enter | Peak | Exit` in **DSP** mode) for an immediate confirmation tone when a gate pass registers. Open **Settings -> Announcer** to choose your offline voice, volume, and whether spoken callouts read pilot name plus lap time or lap time alone.

## Review Laps & Pit-Stop Breaks

Open **Review** inside your **Practice** session after or during a pack to scratch missed-gate laps, fix false triggers on the `dBm` RSSI trace, or split battery-swap pit stops with a **Break** (see [Managing Laps, Crossings & Breaks](../managing-laps)).
