---
title: SlapRF Documentation
linkTitle: Overview
type: docs
cascade:
  type: docs
---

SlapRF is an open-source 5.8 GHz FPV drone timing and race management system built for solo practice, club sessions, and organized race events.

SlapRF consists of two parts that you can use together or separately:

| Component | Summary |
| :--- | :--- |
| SlapRF App | Native timing and race control app for Android, iOS, iPadOS, Windows, macOS, and Linux. |
| SlapRF Hardware | DIY 5.8 GHz gate timers built from off-the-shelf `ESP32-C5` boards with zero soldering or custom PCBs. |

> [!IMPORTANT]
> The SlapRF Timing Application and SlapRF Gate Hardware are tuned to work together, especially for wireless multi-gate section split timing. Support for FPVGate, RotorHazard, and ImmersionRC LapRF 8-Way is included for pilots and clubs who already own those systems.

## Documentation Guides

{{< cards >}}
  {{< card link="downloads" title="Downloads" icon="download" subtitle="Download the SlapRF app for Windows, macOS, Linux, Raspberry Pi, Android, and iOS." >}}
  {{< card link="getting-started/installation" title="Install the App" icon="terminal" subtitle="Step-by-step setup on Android, iOS, iPadOS, Windows, macOS, Linux, and Raspberry Pi." >}}
  {{< card link="getting-started/supported-hardware" title="Supported Hardware" icon="chip" subtitle="Compare verified ESP32-C5 and ESP32-P4-NANO gate timer boards and third-party timers." >}}
  {{< card link="tutorials" title="Video Tutorials" icon="play" subtitle="Watch step-by-step video walkthroughs for flashing, AI detection, qualifiers, and brackets." >}}
  {{< card link="hardware/board-and-antenna-selection" title="Board & Antenna Selection" icon="wifi" subtitle="Compare gate timer board sizes and choose ceramic, PCB, FPC, or SMA whip antennas." >}}
  {{< card link="hardware/parts-and-assembly" title="Build SlapRF Hardware" icon="chip" subtitle="Assemble wireless or PoE gate timers with zero soldering." >}}
  {{< card link="hardware/3d-printed-cases" title="3D Printed Cases" icon="cube" subtitle="Preview snap-lid enclosures in interactive 3D and download .3mf files per board." >}}
  {{< card link="hardware/flashing" title="Flash Firmware" icon="lightning-bolt" subtitle="Flash Ethernet, USB, Wi-Fi, Bluetooth Hub, and Spoke boards from your browser." >}}
  {{< card link="hardware/poe-ethernet" title="PoE Ethernet" icon="server" subtitle="Run power and wired Ethernet to your Start / Finish gate over a single network cable." >}}
  {{< card link="hardware/status-leds" title="Status LED Patterns" icon="sparkles" subtitle="View live animations and timing strips for XIAO yellow and Waveshare RGB status LEDs." >}}
  {{< card link="timing-accuracy/results-and-methodology" title="Timing Accuracy" icon="chart-bar" subtitle="Review 240 FPS optical gate-camera lap accuracy benchmarks and reproduce tests independently." >}}
  {{< card link="journeys/practice" title="Solo & Club Practice" icon="play" subtitle="Connect your timer and fly immediately with SlapRF Base AI or calibrated DSP thresholds." >}}
  {{< card link="journeys/multi-gate-splits" title="Multi-Gate Splits" icon="chart-bar" subtitle="Place extra timers around the track to measure section split times." >}}
  {{< card link="journeys/ai-crossing-detection" title="AI Detection & Training" icon="sparkles" subtitle="Fly out of the box with SlapRF Base, fine-tune custom models, or use DSP thresholds." >}}
  {{< card link="journeys/race-events" title="Run a Race Event" icon="flag" subtitle="Manage brackets, heats, horns, Marshal Review waveforms, and MultiGP sync." >}}
  {{< card link="journeys/managing-laps" title="Managing Laps & Breaks" icon="adjustments" subtitle="Fix false RF triggers, scratch missed-gate laps, and split battery-swap pit stops on the RSSI trace." >}}
  {{< card link="journeys/third-party-timers" title="Third-Party Timers" icon="server" subtitle="Connect the SlapRF software to existing FPVGate, RotorHazard, or LapRF 8-Way timers." >}}
  {{< card link="slaprf-link" title="SlapRF Link (EdgeTX)" icon="wifi" subtitle="Flash your radio's ExpressLRS TX & Backpack chips, install the Lua app, and control sessions from your radio." >}}
  {{< card link="journeys/ai-and-mcp" title="AI Assistant & MCP" icon="terminal" subtitle="Control races, practice, timers, and UI screens by voice or from Antigravity, Claude, and Codex." >}}
  {{< card link="journeys/osd-lap-timing" title="OSD Lap Timing" icon="eye" subtitle="Show live lap times and race countdowns in your goggles OSD over ExpressLRS Backpack." >}}
  {{< card link="journeys/vtx-control" title="Race VTX Control" icon="wifi" subtitle="Make sure every pilot is on the right video channel and VTX power before starting a heat." >}}
  {{< card link="reference/troubleshooting" title="Troubleshooting" icon="support" subtitle="Fix USB flashing, Bluetooth and Wi-Fi links, calibration, and power issues." >}}
{{< /cards >}}

