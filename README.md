<div align="center">
  <a href="https://slaprf.app#gh-dark-mode-only">
    <img src="docs-site/static/images/logo-dark.svg#gh-dark-mode-only" width="64" height="64" alt="SlapRF Logo" />
  </a>
  <a href="https://slaprf.app#gh-light-mode-only">
    <img src="docs-site/static/images/logo-light.svg#gh-light-mode-only" width="64" height="64" alt="SlapRF Logo" />
  </a>

  <h1>SlapRF</h1>

  <p>
    <strong>Open-source lap timing, section splits, and race control for 5.8 GHz FPV drones.</strong><br />
    Slap together ~$25 wireless field timers with a <a href="https://slaprf.app/docs/getting-started/supported-hardware/">supported ESP32-C5 board</a>, zero soldering, and no custom PCBs.
  </p>

  <p>
    <a href="https://github.com/kaack/SlapRF/releases/latest"><img src="https://img.shields.io/github/v/release/kaack/SlapRF?label=release&amp;color=2ea44f" alt="Latest Release" /></a>
    <a href="https://github.com/kaack/SlapRF/actions/workflows/release.yml"><img src="https://github.com/kaack/SlapRF/actions/workflows/release.yml/badge.svg" alt="Release CI" /></a>
    <a href="https://github.com/kaack/SlapRF/actions/workflows/firmware.yml"><img src="https://github.com/kaack/SlapRF/actions/workflows/firmware.yml/badge.svg" alt="Firmware CI" /></a>
    <a href="https://slaprf.app/docs/"><img src="https://img.shields.io/badge/docs-slaprf.app%2Fdocs-2563eb" alt="Documentation" /></a>
    <a href="https://www.youtube.com/playlist?list=PLEYSmMR_O0r8"><img src="https://img.shields.io/badge/YouTube-Tutorials-FF0000?logo=youtube&amp;logoColor=white" alt="YouTube Tutorials" /></a>
    <a href="https://discord.gg/zNrV3auRss"><img src="https://img.shields.io/badge/Discord-Join%20Community-5865F2?logo=discord&amp;logoColor=white" alt="Discord" /></a>
  </p>

  <p>
    <a href="https://slaprf.app"><strong>Browser Demo</strong></a> ·
    <a href="https://slaprf.app/docs/downloads/"><strong>Downloads</strong></a> ·
    <a href="https://slaprf.app/docs/"><strong>Documentation</strong></a> ·
    <a href="https://slaprf.app/docs/timing-accuracy/results-and-methodology/"><strong>Timing Accuracy</strong></a> ·
    <a href="https://www.youtube.com/playlist?list=PLEYSmMR_O0r8"><strong>Video Tutorials</strong></a><br />
    <a href="https://slaprf.app/docs/hardware/3d-printed-cases/"><strong>3D-Printed Cases</strong></a> ·
    <a href="https://slaprf.app/docs/hardware/flashing/"><strong>Firmware Flasher</strong></a> ·
    <a href="https://slaprf.app/docs/reference/api-reference/"><strong>API Reference</strong></a> ·
    <a href="https://discord.gg/zNrV3auRss"><strong>Discord</strong></a>
  </p>
</div>

<div align="center">
  <a href="docs/slaprf-practice-2x-dark.png?raw=1#gh-dark-mode-only">
    <img src="docs/slaprf-practice-2x-dark.png#gh-dark-mode-only" alt="SlapRF Practice and Section Splits" />
  </a>
  <a href="docs/slaprf-practice-2x-light.png?raw=1#gh-light-mode-only">
    <img src="docs/slaprf-practice-2x-light.png#gh-light-mode-only" alt="SlapRF Practice and Section Splits" />
  </a>
</div>

---

## Overview

SlapRF combines native race control software with low-cost wireless field timers:

1. **SlapRF App**: Timing and race control software for Android, iOS, iPadOS, Windows, macOS, and Linux. It runs as a single file with no external runtime or database, and connects to your Hub (`H1`) over Bluetooth LE, `2.4 GHz` Wi-Fi (Hotspot or local Wi-Fi network), USB-C, or Power over Ethernet (PoE).
2. **SlapRF DIY Timers (~$25 per field timer, recommended)**: Wireless `5.8 GHz` timers built on **[supported ESP32-C5 boards](https://slaprf.app/docs/getting-started/supported-hardware/)** with no soldering. Place one Hub (`H1`) at the Start/Finish gate to time laps. Add up to 6 battery-powered Spokes (`T1`-`T6`) on the track to record `S1`, `S2`, and `S3` section splits over `2.4 GHz` ESP-NOW.

## Slap It Together

The name **SlapRF** is literal: you slap a field timer together from one single **ESP32-C5 board** and a 3D-printed snap case. Order the board directly from Amazon, AliExpress, Seeed Studio, or Waveshare, flash it in your browser, and fly with zero soldering, no custom PCBs, no Raspberry Pi SD cards, and no specialty boards from hobby shops.

Your phone or computer connects to the timers over **Bluetooth**, **`2.4 GHz` Wi-Fi** (Hub Hotspot with no field router, or an existing `2.4 GHz` Wi-Fi network, `100 Hz` Hub + Spokes), **PoE Ethernet**, or **USB-C**. SlapRF is also the only FPV lap timer that uses a **neural network for crossing detection** instead of traditional enter-and-exit RSSI thresholding. For a full comparison with other lap timing systems, read the **[Competitive Analysis](docs/COMPETITIVE_ANALYSIS.md)**.

## Quick Start

| Task | Steps |
| :--- | :--- |
| **Try the browser demo** | Open **[slaprf.app](https://slaprf.app)** to test the track simulator, practice splits, and race brackets (demo only; install the app to time live flights). |
| **Watch video tutorials** | Open the **[SlapRF Tutorials Playlist](https://www.youtube.com/playlist?list=PLEYSmMR_O0r8)** on the **[@SlapRF YouTube channel](https://www.youtube.com/@SlapRF)** for step-by-step walkthroughs on flashing, AI crossing detection, qualifiers, and brackets. |
| **Build a ~$25 field timer** | Pick a **[supported ESP32-C5 board](https://slaprf.app/docs/getting-started/supported-hardware/)**, print a matching **[3D-printed snap case](https://makerworld.com/en/collections/42867995-slaprf-esp32-c5-cases)**, and flash Hub or Spoke firmware from the **[Web Firmware Flasher](https://slaprf.app/docs/hardware/flashing/)**. |
| **Connect and fly** | Download the app from **[SlapRF Downloads](https://slaprf.app/docs/downloads/)**. Open **Network** and connect your Hub (`H1`) over Bluetooth LE, `2.4 GHz` Wi-Fi (Hotspot or local Wi-Fi), USB-C, or **[PoE Ethernet](https://slaprf.app/docs/hardware/poe-ethernet/)**. |

---

## Practice and Race Control

| Tournament Brackets | Race Control |
| :---: | :---: |
| <a href="docs/slaprf-bracket-2x-dark.png?raw=1#gh-dark-mode-only"><img src="docs/slaprf-bracket-2x-dark.png#gh-dark-mode-only" alt="Tournament Bracket Canvas" /></a><a href="docs/slaprf-bracket-2x-light.png?raw=1#gh-light-mode-only"><img src="docs/slaprf-bracket-2x-light.png#gh-light-mode-only" alt="Tournament Bracket Canvas" /></a> | <a href="docs/slaprf-cockpit-2x-dark.png?raw=1#gh-dark-mode-only"><img src="docs/slaprf-cockpit-2x-dark.png#gh-dark-mode-only" alt="Race Control Cockpit" /></a><a href="docs/slaprf-cockpit-2x-light.png?raw=1#gh-light-mode-only"><img src="docs/slaprf-cockpit-2x-light.png#gh-light-mode-only" alt="Race Control Cockpit" /></a> |
| Build qualifying, redemption, and finals stages on the bracket graph. | Run start horns, record holeshots and laps, and monitor 50 Hz RSSI. |

<div align="center">
  <a href="https://slaprf.app#gh-dark-mode-only">
    <img src="docs/slaprf-signals-2x-dark.gif#gh-dark-mode-only" alt="SlapRF Live 50 Hz Multi-Gate RSSI Scope and Section Crossing Markers" />
  </a>
  <a href="https://slaprf.app#gh-light-mode-only">
    <img src="docs/slaprf-signals-2x-light.gif#gh-light-mode-only" alt="SlapRF Live 50 Hz Multi-Gate RSSI Scope and Section Crossing Markers" />
  </a>
</div>

- **Practice and Section Splits**: Configure an independent track layout and timing rules per session, and record best laps, 3-lap and 5-lap averages, consistency spread, and `S1`/`S2`/`S3` section deltas with voice callouts.
- **AI and DSP Crossing Detection**: Fly out of the box with the pre-trained `SlapRF Base` neural crossing detector, train or fine-tune custom models on your own `.rfbin` practice sessions, or switch to traditional `Enter` and `Exit` dBm threshold detection.
- **Tournament Formats**: Run Controlled Qualifying, Double-Elimination brackets, Chase-the-Ace finals, and Open Qualifier (ZippyQ) queues, each with its own race track and timing rules.
- **OSD Lap Timing and Race VTX Control**: Send live lap times, personal bests, start countdowns, and finish placements directly to pilot **[goggles OSD](https://slaprf.app/docs/journeys/osd-lap-timing/)**, and push heat **[VTX channels and power settings](https://slaprf.app/docs/journeys/vtx-control/)** before starting a race heat.
- **Waveform Review**: Inspect recorded `5.8 GHz` RSSI pass curves after a heat. Add missed crossings, remove false triggers, or apply time penalties.
- **MultiGP RaceSync**: Import chapters, pilot rosters, and schedules from MultiGP. Send heat results and event standings back to MultiGP.
- **AI Assistant (Desktop & Mobile) and MCP Server**: Talk to the floating voice or chat **AI Assistant** (`Ctrl+K` on desktop, tap on mobile). Desktop builds use your installed local coding harness (**Antigravity**, **Codex**, or **Claude Code**) with separate **Output device** routing and 1-click **[Model Context Protocol (`/mcp` and `slaprf mcp`)](https://slaprf.app/docs/journeys/ai-and-mcp/)** setup. Mobile builds (`Android`, `iOS`, `iPadOS`) use your own API key (**Gemini** free tier, **Claude**, or **ChatGPT**).
- **External Software and APIs**: Stream crossings over the LapRF 8-Way TCP (`:5403`) server, the **[REST API (OpenAPI 3.1)](https://slaprf.app/docs/reference/api-reference/rest/)**, and the **[WebSocket Stream API (AsyncAPI 3.0)](https://slaprf.app/docs/reference/api-reference/async/)**.

### Post-Heat RSSI Crossing Editor

Before confirming a heat, open any pilot's recorded `5.8 GHz` RSSI trace to cross out false mid-lap triggers, drop missed passes on unmarked peaks, drag crossing pins onto signal crests, and recalculate splits and standings live:

<div align="center">
  <a href="https://slaprf.app#gh-dark-mode-only">
    <img src="docs/slaprf-rssi-editor-2x-dark.gif#gh-dark-mode-only" width="760" alt="SlapRF Post-Heat RSSI Waveform Crossing Editor" />
  </a>
  <a href="https://slaprf.app#gh-light-mode-only">
    <img src="docs/slaprf-rssi-editor-2x-light.gif#gh-light-mode-only" width="760" alt="SlapRF Post-Heat RSSI Waveform Crossing Editor" />
  </a>
</div>

---

## Timing Accuracy (240 FPS GateCam)

The Android app includes an optional **GateCam** mode that uses your phone's `240 FPS` slow-motion camera (`4.17 ms` per frame) to record optical gate crossings in sync with `5.8 GHz` RF crossings. Across published indoor Tiny Whoop benchmark runs, SlapRF recorded **`+1.83 ms` to `+2.84 ms` mean lap error** against the `240 FPS` optical reference.

<div align="center">
  <a href="https://slaprf.app/docs/timing-accuracy/gatecam-inspector/#gh-dark-mode-only">
    <img src="docs/slaprf-gatecam-2x-dark.gif#gh-dark-mode-only" alt="SlapRF 240 FPS GateCam Inspector and Synchronized 5.8 GHz RSSI Playback" />
  </a>
  <a href="https://slaprf.app/docs/timing-accuracy/gatecam-inspector/#gh-light-mode-only">
    <img src="docs/slaprf-gatecam-2x-light.gif#gh-light-mode-only" alt="SlapRF 240 FPS GateCam Inspector and Synchronized 5.8 GHz RSSI Playback" />
  </a>
</div>

- **[Results and Methodology](https://slaprf.app/docs/timing-accuracy/results-and-methodology/)**: Published `240 FPS` benchmark runs, lap-error cancellation math, and how to read the RSSI graph.
- **[GateCam Inspector](https://slaprf.app/docs/timing-accuracy/gatecam-inspector/)**: Play back every `240 FPS` gate pass and `5.8 GHz` RSSI trace in your browser with client-side `SHA-256` verification.
- **[Run Your Own Verification](https://slaprf.app/docs/timing-accuracy/gatecam-setup/)**: Mount your Android phone on a tripod beside the Start/Finish gate and export your own `.zip` verification bundle.

---

## DIY Timers (ESP32-C5)

Each SlapRF timer uses the `2.4 GHz` and `5 GHz` radio on a **[supported ESP32-C5 development board](https://slaprf.app/docs/getting-started/supported-hardware/)** to scan `5.8 GHz` Raceband channels with no custom PCB or soldering. Power each timer over `5 V` USB-C from a spare `3S-6S` flight LiPo with a BEC, or a `10,000 mAh` power bank (`50 to 60 hours` per charge).

| Wireless Hub Mode (Bluetooth or Wi-Fi) | USB Hub Mode |
| :---: | :---: |
| <a href="docs-site/static/images/slaprf-setup-ble-dark.jpg?raw=1#gh-dark-mode-only"><img src="docs-site/static/images/slaprf-setup-ble-dark.jpg#gh-dark-mode-only" alt="SlapRF Wireless Hub Setup" /></a><a href="docs-site/static/images/slaprf-setup-ble.jpg?raw=1#gh-light-mode-only"><img src="docs-site/static/images/slaprf-setup-ble.jpg#gh-light-mode-only" alt="SlapRF Wireless Hub Setup" /></a> | <a href="docs-site/static/images/slaprf-setup-dark.jpg?raw=1#gh-dark-mode-only"><img src="docs-site/static/images/slaprf-setup-dark.jpg#gh-dark-mode-only" alt="SlapRF USB Mode Setup" /></a><a href="docs-site/static/images/slaprf-setup.jpg?raw=1#gh-light-mode-only"><img src="docs-site/static/images/slaprf-setup.jpg#gh-light-mode-only" alt="SlapRF USB Mode Setup" /></a> |
| Power `H1` from a spare LiPo + BEC or USB-C power bank at the Start/Finish gate and connect over Bluetooth LE or `2.4 GHz` Wi-Fi. | Connect `H1` over USB-C at the flight line while wireless Spokes (`T1`-`T6`) stay on the track. |

### Power over Ethernet (PoE)

To place Hub `H1` up to `100 m` (`328 ft`) away at the Start/Finish gate with no battery at the gate, use the **[Waveshare ESP32-P4-NANO-WIFI6-DB](https://slaprf.app/docs/hardware/poe-ethernet/)** (either `KIT-B`, which bundles the snap-on `802.3af` PoE module, or the base board paired with an inline `5 V` USB-C PoE splitter). One board handles both `100 Mbps` Ethernet and `5.8 GHz` `ESP32-C5` sensing (`90%` radio duty when `0` wireless Spokes are paired).

<div align="center">
  <a href="docs-site/static/images/slaprf-setup-poe-dark.jpg?raw=1#gh-dark-mode-only">
    <img src="docs-site/static/images/slaprf-setup-poe-dark.jpg#gh-dark-mode-only" width="760" alt="SlapRF Single-Board PoE Ethernet Setup" />
  </a>
  <a href="docs-site/static/images/slaprf-setup-poe.jpg?raw=1#gh-light-mode-only">
    <img src="docs-site/static/images/slaprf-setup-poe.jpg#gh-light-mode-only" width="760" alt="SlapRF Single-Board PoE Ethernet Setup" />
  </a>
</div>

### Board Guide

> **Note**: The diagram below shows the Seeed Studio XIAO ESP32-C5 as one example. Other `ESP32-C5` boards are also supported; see **[Supported Hardware](https://slaprf.app/docs/getting-started/supported-hardware/)** for all supported boards and wiring guides.

<div align="center">
  <a href="docs-site/static/images/xiao-c5-board-guide-dark.jpg?raw=1#gh-dark-mode-only">
    <img src="docs-site/static/images/xiao-c5-board-guide-dark.jpg#gh-dark-mode-only" width="760" alt="Seeed Studio XIAO ESP32-C5 Board Guide" />
  </a>
  <a href="docs-site/static/images/xiao-c5-board-guide.jpg?raw=1#gh-light-mode-only">
    <img src="docs-site/static/images/xiao-c5-board-guide.jpg#gh-light-mode-only" width="760" alt="Seeed Studio XIAO ESP32-C5 Board Guide" />
  </a>
</div>

### 3D-Printed Cases

Each supported `ESP32-C5` board has custom two-part snap-lid cases (`cases/`) for onboard ceramic/PCB antennas (`Ceramic`, `PCB-ANT`), internal `2.4 / 5 GHz` FPC sticker antennas (`FPC-ANT`), and external whip antennas (`SMA-ANT`), requiring no screws or print supports. Inspect each enclosure in 3D (`Open`, `Closed`, `Print Plate`, and `X-ray`) on **[3D Printed Cases](https://slaprf.app/docs/hardware/3d-printed-cases/)**, or download Bambu Studio `.3mf` plates and OpenSCAD files from the **[SlapRF ESP32-C5 Cases Collection on MakerWorld](https://makerworld.com/en/collections/42867995-slaprf-esp32-c5-cases)**:

<div align="center">
  <a href="https://slaprf.app/docs/hardware/3d-printed-cases/#gh-dark-mode-only">
    <img src="docs/slaprf-case-3d-2x-dark.gif#gh-dark-mode-only" width="760" alt="Interactive 3D ESP32-C5 Snap-Lid Case Viewer" />
  </a>
  <a href="https://slaprf.app/docs/hardware/3d-printed-cases/#gh-light-mode-only">
    <img src="docs/slaprf-case-3d-2x-light.gif#gh-light-mode-only" width="760" alt="Interactive 3D ESP32-C5 Snap-Lid Case Viewer" />
  </a>
</div>

| Board | Case Variants | MakerWorld & Source |
| :--- | :--- | :--- |
| **Seeed Studio XIAO ESP32-C5** | `FPC-ANT` · `SMA-ANT` | **[MakerWorld #3735418](https://makerworld.com/en/models/3735418-seeed-studio-xiao-esp32-c5-slim-snap-case)** · [`cases/seeed_xiao_esp32c5`](cases/seeed_xiao_esp32c5) |
| **Waveshare ESP32-C5-Zero** | `Ceramic` · `FPC-ANT` · `SMA-ANT` | **[MakerWorld #3735549](https://makerworld.com/en/models/3735549-waveshare-esp32-c5-zero-slim-snap-case)** · [`cases/waveshare_esp32_c5_zero`](cases/waveshare_esp32_c5_zero) |
| **Waveshare ESP32-C5-MINI-KIT** | `FPC-ANT` · `PCB-ANT` · `SMA-ANT` | **[MakerWorld #3735755](https://makerworld.com/en/models/3735755-waveshare-esp32-c5-mini-kit-u-slim-snap-case)** · [`cases/waveshare_esp32_c5_mini_kit`](cases/waveshare_esp32_c5_mini_kit) |
| **Waveshare ESP32-C5-Pico** | `FPC-ANT` · `SMA-ANT` · `PCB-ANT` | **[MakerWorld #3735171](https://makerworld.com/en/models/3735171-waveshare-esp32-c5-pico-c5-pico-u-slim-snap-case)** · [`cases/waveshare_esp32_c5_pico`](cases/waveshare_esp32_c5_pico) |
| **Waveshare ESP32-C5-WIFI6-KIT** | `SMA-ANT` · `FPC-ANT` · `PCB-ANT` | **[MakerWorld #3736027](https://makerworld.com/en/models/3736027-waveshare-esp32-c5-wifi6-kit-slim-sma-snap-case)** · [`cases/waveshare_esp32_c5_wifi6_kit`](cases/waveshare_esp32_c5_wifi6_kit) |
| **Waveshare ESP32-P4-NANO-WIFI6-DB** | `FPC-ANT` · `SMA-ANT` | [`cases/waveshare_esp32_p4_nano_wifi6_db`](cases/waveshare_esp32_p4_nano_wifi6_db) |

- **[Board and Antenna Selection](https://slaprf.app/docs/hardware/board-and-antenna-selection/)**: Compare `ESP32-C5` and `ESP32-P4-NANO` board sizes and choose ceramic, PCB, internal FPC, or external SMA whip antennas for indoor and outdoor tracks.
- **[Parts and Assembly](https://slaprf.app/docs/hardware/parts-and-assembly/)**: Field LiPo, USB-C power bank, and PoE bills of materials, 3D-printable cases, and track placement.
- **[PoE Ethernet](https://slaprf.app/docs/hardware/poe-ethernet/)**: Single-board `ESP32-P4-NANO-WIFI6-DB` PoE Hub setup (`KIT-B` PoE bundle or `5 V` USB-C PoE splitter), bill of materials, and browser flashing.
- **[Web Firmware Flasher](https://slaprf.app/docs/hardware/flashing/)**: Flash Ethernet / PoE Hub, USB Hub, Wi-Fi Hub, Bluetooth Hub, or Spoke (`T1`-`T6`) firmware from Chrome, Edge, Opera, or the SlapRF app.
- **[Status LED Guide](https://slaprf.app/docs/hardware/status-leds/)**: LED blink patterns for boot, channel scan, Bluetooth connection, and ESP-NOW link state.

---

## Downloads

Download the latest build for your operating system from **[SlapRF Downloads](https://slaprf.app/docs/downloads/)**. Each build stores data locally in an embedded `bbolt` database and needs no external runtime.

| Platform | Release File | Notes |
| :--- | :--- | :--- |
| **Android** (`ARM64`) | `slaprf-android-arm64.apk` | USB-C serial, Bluetooth LE Hub, Wi-Fi Hub, PoE Ethernet over LAN, `240 FPS` GateCam, voice callouts, and `-lan` Wi-Fi server |
| **iOS and iPadOS** (`ARM64`) | `slaprf-ios-arm64.ipa` | Free sideload via Sideloadly or SideStore; Bluetooth LE Hub, Wi-Fi Hub, PoE Ethernet over LAN, voice callouts, and Wi-Fi server |
| **Windows** (`x86_64`) | `slaprf-windows-amd64.exe` | Portable executable with USB serial, Bluetooth LE, Wi-Fi Hub, and PoE Ethernet support |
| **macOS** (`Apple Silicon` / `Intel`) | `slaprf-macos-arm64` / `slaprf-macos-amd64` | Single binary for Apple Silicon and Intel Macs |
| **Linux and Raspberry Pi** (`x86_64` / `ARM64`) | `slaprf-linux-amd64` / `slaprf-linux-arm64` | Desktop app or headless LAN server (`./slaprf -lan -addr 0.0.0.0:8090`) |

See **[Installation and LAN Sharing](https://slaprf.app/docs/getting-started/installation/)** for USB and Bluetooth permissions, `-lan` network access, and HTTP Basic Auth.

---

## Documentation

- **Getting Started**: [Overview](https://slaprf.app/docs/) · [Downloads](https://slaprf.app/docs/downloads/) · [Architecture and Modes](https://slaprf.app/docs/getting-started/architecture/) · [Supported Hardware](https://slaprf.app/docs/getting-started/supported-hardware/) · [Installation and LAN Sharing](https://slaprf.app/docs/getting-started/installation/)
- **Video Tutorials**: [SlapRF Tutorials Playlist](https://www.youtube.com/playlist?list=PLEYSmMR_O0r8) · [@SlapRF YouTube Channel](https://www.youtube.com/@SlapRF) · [Docs Video Catalog](https://slaprf.app/docs/tutorials/)
- **Hardware**: [Board and Antenna Selection](https://slaprf.app/docs/hardware/board-and-antenna-selection/) · [Parts and Assembly](https://slaprf.app/docs/hardware/parts-and-assembly/) · [3D Printed Cases](https://slaprf.app/docs/hardware/3d-printed-cases/) · [PoE Ethernet](https://slaprf.app/docs/hardware/poe-ethernet/) · [Web Firmware Flasher](https://slaprf.app/docs/hardware/flashing/) · [Status LED Guide](https://slaprf.app/docs/hardware/status-leds/)
- **Timing Accuracy**: [Results and Methodology](https://slaprf.app/docs/timing-accuracy/results-and-methodology/) · [GateCam Inspector](https://slaprf.app/docs/timing-accuracy/gatecam-inspector/) · [Run Your Own Verification](https://slaprf.app/docs/timing-accuracy/gatecam-setup/)
- **Guides**: [Practice](https://slaprf.app/docs/journeys/practice/) · [Multi-Gate Section Splits](https://slaprf.app/docs/journeys/multi-gate-splits/) · [AI Detection and Training](https://slaprf.app/docs/journeys/ai-crossing-detection/) · [Race Events](https://slaprf.app/docs/journeys/race-events/) · [Managing Laps and Breaks](https://slaprf.app/docs/journeys/managing-laps/) · [Third-Party Timers](https://slaprf.app/docs/journeys/third-party-timers/) · [AI Assistant and MCP](https://slaprf.app/docs/journeys/ai-and-mcp/) · [OSD Lap Timing](https://slaprf.app/docs/journeys/osd-lap-timing/) · [Race VTX Control](https://slaprf.app/docs/journeys/vtx-control/)
- **Reference**: [UI Reference](https://slaprf.app/docs/reference/ui-reference/) · [REST API (OpenAPI 3.1)](https://slaprf.app/docs/reference/api-reference/rest/) · [Stream API (AsyncAPI 3.0)](https://slaprf.app/docs/reference/api-reference/async/) · [Troubleshooting](https://slaprf.app/docs/reference/troubleshooting/)

---

## Build from Source

```bash
# Run Go and TypeScript tests
go test ./...

# Build a SlapRF Portable binary for the current OS
go run ./cmd/build-portable

# Build the browser demo and documentation site into ./_site
go run ./cmd/build-web -web ./web -out ./_site
```

See **[docs/DEVELOPER.md](docs/DEVELOPER.md)** and **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** for ESP-IDF firmware builds, Android APK builds, and system architecture.

### Related ESP32-C5 5.8 GHz Projects

- **[FPVGate (`LouisHitchcock/FPVGateC5MK`)](https://github.com/LouisHitchcock/FPVGateC5MK)**: ESP32-C5 `5.8 GHz` FPV lap timing firmware and radio reference.
- **[Widscan58 (`CapnBry/widscan58`)](https://github.com/CapnBry/widscan58)**: Wideband `5.8 GHz` FPV spectrum scanner on the ESP32-C5.
- **[C5VRX (`Twotoz/C5VRX`)](https://github.com/Twotoz/C5VRX)**: Experimental `5.8 GHz` analog FPV video receiver on the ESP32-C5.
- **[ESP-SDR (`ESPARGOS/esp-sdr`)](https://github.com/ESPARGOS/esp-sdr)**: Raw I/Q capture on the ESP32-C5 radio ADC test path.

---

## Contributing and License

SlapRF is maintained by **OneEyeFPV** and dual-licensed under the **[GNU General Public License v3.0](LICENSE-GPL)** and the **[Fair Source License v0.9 (or later)](LICENSE-FAIR-SOURCE)**; see **[LICENSE](LICENSE)**.

Before opening a Pull Request, read **[CONTRIBUTING.md](CONTRIBUTING.md)**. All contributors must accept the **[SlapRF Contributor License Agreement (`CLA.md`)](CLA.md)** before a Pull Request can be merged.
