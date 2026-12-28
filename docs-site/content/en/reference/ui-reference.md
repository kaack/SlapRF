---
title: App & UI Reference
weight: 1
---

Reference guide to the screens, live signal scope controls, and crossing detection parameters in the SlapRF Timing Application.

## App Screens

| Screen | Purpose |
| :--- | :--- |
| Practice | Practice sessions, pilot channels, per-session track layout, live laps, trends, signals, waveform review, and AI model training. |
| Races | Event creation, MultiGP import, per-race track and timing rules, visual Format Canvas brackets, staged-heat VTX channel push, live Race Control, and heat review. |
| Pilots | Pilot directory with callsigns, optional phonetic spellings for voice callouts, default 5.8 GHz channels, and ExpressLRS Backpack Goggles / Radio UIDs. |
| Network | Timing system selector, connection manager, Hub/Spoke topology graph, and live signal bars. |
| PoE Ethernet | Shown while connected to a PoE Hub in `SlapRF (Network)`. Shows link speed, IPv4 address, DHCP vs. static IP settings, and remote reboot controls. |
| Flasher | Built-in wizard on Android and desktop for flashing Hub and Spoke firmware, inspecting board configuration, or erasing boards over USB-C. |
| Debug | Live 5.8 GHz spectrum and waterfall analyzer, raw timer console, and RF health checks. |
| Simulator | Multi-pilot 5.8 GHz track simulator for testing track layouts, thresholds, and race brackets without hardware. |
| Settings | Datasource and Simulator toggles, AI Assistant, desktop MCP server, MultiGP API key, Announcer voice and speaker settings, ExpressLRS Backpack OSD and VTX push options, LapRF 8-Way emulator, Authentication, backups, and diagnostic logs. |

On desktop, signing in to a detected local AI harness enables the floating **AI Assistant** button (`Ctrl+K` / `Cmd+K` to talk, `Ctrl+Shift+K` / `Cmd+Shift+K` for chat). On mobile, entering a Gemini, Claude, or ChatGPT API key enables the same voice and chat assistant. See [AI Assistant & MCP Server](../../journeys/ai-and-mcp/).

On mobile, swipe left or right across the screen to move between **Races**, **Practice**, **Pilots**, **Network**, and secondary screens, or tap **More** on the right side of the bottom bar.

## Signals Controls

Available inside **Practice -> Signals** and **Race -> Signals**:

| Control | Behavior |
| :--- | :--- |
| `Prev \| Live \| Next` | Pause and scrub backward or forward through recorded RSSI history, or return to live streaming. |
| `Auto X` | Switch the horizontal scope span between `1 s`, `15 s`, `60 s`, `5 min`, `10 min`, or automatic fit. |
| `Auto Y` | Toggle automatic vertical dBm range fitting versus full dBm scale. |
| Timer Chips / Rows | Filter by `All`, `H1`, or `T1`-`T6` to inspect Enter and Exit lines. Select an individual timer (or use its row actions on mobile) to calibrate or open **Fine-tune**. |
| `Calibrate` | Appears for a selected timer once flight pass data is recorded. Computes Enter and Exit dBm levels from recent passes, with `Clear calibration` to restore defaults. |

## Crossing Detection & Rules

Each Practice session and Race **Track** tab includes a **Crossing detector** card that switches between **AI** mode and traditional **DSP** mode (see [AI Crossing Detection & Training](../../journeys/ai-crossing-detection)):
- **AI Mode**: Evaluates `5.8 GHz` RSSI waveforms with the built-in **`SlapRF Base (1P)`** neural model or a user-trained custom model from **Practice -> AI Training**, with an optional **`2L Tune`** adaptive head toggle and `Off | On` crossing beeps.
- **DSP Mode**: Runs a traditional hysteresis detector (`Enter dBm` -> peak tracking -> `Exit dBm`) with per-track, per-timer, and per-pilot-at-timer overrides in **Track** and **Signals -> Fine-tune**.

| Parameter | Role |
| :--- | :--- |
| Detector Mode (`AI` / `DSP`) | Selects neural waveform pass detection (`SlapRF Base` or custom model) or traditional `Enter` / `Exit` dBm threshold hysteresis. |
| 5.8 GHz RF Sensitivity (`Indoor Whoop` `0%` ↔ `Open Field` `100%`) | Hardware 5.8 GHz VTX receive gain (`±20 dB`, `50%` default; 2.4 GHz Hub/Spoke link unaffected). Turn down toward **`Indoor Whoop`** in reflective indoor spaces to prevent multipath saturation, or turn up toward **`Open Field`** on large outdoor tracks. |
| Enter Threshold (`dBm`, DSP) | RSSI level required to open a crossing window in **DSP** mode. |
| Exit Threshold (`dBm`, DSP) | RSSI level required to close the crossing window and record the peak timestamp in **DSP** mode (`6` to `12 dBm` below Enter prevents double-counting). |
| Min Crossing Time (`s`, DSP) | Minimum duration RSSI must remain inside the **DSP** crossing window, rejecting brief single-sample RF spikes (`SHORT`). |
| Min Lap Time (`s`) | Minimum valid lap time between consecutive Start / Finish crossings for the same pilot (`SHORT`). |
| Max Lap Time (`s`) | Maximum duration before a long pause (such as landing to swap batteries) starts a fresh out-lap instead of recording a slow lap (`LONG`). |
| Beep on Crossing | Plays an immediate confirmation tone when a gate crossing registers (`Off \| On` in **AI** mode; `Off \| Enter \| Peak \| Exit` in **DSP** mode). |
