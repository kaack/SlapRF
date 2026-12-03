# Competitive Analysis

This document compares **SlapRF DIY (`ESP32-C5`)** hardware and the **SlapRF App** against **FPVGate**, **RotorHazard**, and the **ImmersionRC / Orqa LapRF 8-Way** timing system.

<sub>Sources and retail pricing verified from the linked project documentation sections, user manuals, and vendor product pages as of December 2026.</sub>

---

## Side-by-Side Summary

| Aspect | SlapRF DIY (`ESP32-C5`) | FPVGate | RotorHazard | ImmersionRC / Orqa LapRF 8-Way |
| :--- | :--- | :--- | :--- | :--- |
| **Part sourcing** | Off-the-shelf `$7-$12` board on Amazon, AliExpress, Seeed, or Waveshare | Official shop AIO, multi-board DIY, or USB-only bare `C5MK` (`XIAO C5` only) | Custom PCB + Raspberry Pi + up to 8 `RX5808` modules (or kit) | Commercial proprietary 8-channel unit |
| **Assembly** | Zero soldering; snap into 3D-printed case and flash in Chrome | Pre-assembled shop AIO, or solder `ESP32-S3` + RF module | Through-hole / SMD soldering, `RX5808` SPI mod, and Pi SD setup | Turnkey aluminum unit (`802.3at` PoE or DC input) |
| **1-gate field cost** | **`~$20-$30`** (with `5 V` BEC or USB-C power bank) | `~$50-$70` + shipping/battery (wireless AIO); `~$10` USB-only bare `C5MK` | `~$120-$255+` | `~$800-$1,030` |
| **3-gate section splits** | **`~$65-$90` total** (`2.4 GHz` ESP-NOW, no router) | `~$150-$210+` + shipping/batteries (Wi-Fi sync) | `$360-$765+` (secondary Pi + `RX5808` timers) | `$2,400+` (3 units + PoE switch) |
| **Host link** | **Bluetooth LE** (phone Wi-Fi stays free), USB-C, or `802.3af` PoE | Gate Wi-Fi AP (`192.168.4.1`), Wi-Fi Station, Ethernet, or USB | Pi Wi-Fi AP or field router web UI (`:5000`) | Ethernet (`802.3at` PoE), internal USB, or mobile app |
| **Crossing detection** | **Pre-trained AI neural detector** + optional `dBm` threshold filter | Peak / threshold calibration state machine | Per-node `EnterAt` / `ExitAt` RSSI threshold calibration | Programmable `0-32 dB` attenuation and gain/threshold presets |

---

## 1. Hardware Sourcing & Assembly

- **SlapRF DIY (`ESP32-C5`)**: Uses unmodified, off-the-shelf `ESP32-C5` development boards from [Seeed Studio](https://www.seeedstudio.com/Seeed-Studio-XIAO-ESP32C5-p-6609.html), [Waveshare](https://www.waveshare.com/esp32-c5-zero.htm), Amazon, or AliExpress (`$6.90-$11.99`; see [Supported Hardware: DIY Gate Timers](https://slaprf.app/docs/getting-started/supported-hardware/#diy-gate-timers)). Snap the antenna onto the board, drop both into a supportless [3D-printed snap case](https://slaprf.app/docs/hardware/parts-and-assembly/#recommended-cases) ([MakerWorld Collection](https://makerworld.com/en/collections/42867995-slaprf-esp32-c5-cases)), and flash Hub or Spoke firmware from Chrome with the [Web Firmware Flasher](https://slaprf.app/docs/hardware/flashing/). Zero soldering, zero custom PCBs, and zero dependency on hobby-shop batch runs.
- **FPVGate**: Wireless standalone operation uses a dual-chip architecture (`ESP32-S3` host + `ESP32-C5` or `RX5808` radio), sold pre-assembled as the [`FPVGate C5MK AIO`](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO) or [`FPVGate Novacore AIO`](https://fpvgate.xyz/shop?id=FPVGate-AIO), or wired by hand from separate modules ([FPVGate Docs: Hardware Setup](https://fpvgate.xyz/docs#hardware), [C5 Boards & UART Wiring](https://fpvgate.xyz/c5#boards), [GitHub: Get the Hardware](https://github.com/LouisHitchcock/FPVGate#1-get-the-hardware)). FPVGate also offers single-board firmware for the bare [`C5MK`](https://fpvgate.xyz/c5#rotorhazard) (`XIAO C5` only), which connects directly over wired USB serial without an `ESP32-S3` or network gate.
- **RotorHazard**: Requires a custom carrier PCB (such as the [`$19.99` Tiny's LEDs `S32_BPill` PCB Kit](https://tinysleds.com/products/rotorhazard-race-timer-hardware-s32_bpill-node-board-pcb-copy) or a [NuclearHazard Fission Kit](https://nuclearquads.com/instructions/kitinstructions/#required-parts)), a Raspberry Pi with a configured Linux SD card ([Pi OS Setup](https://nuclearquads.com/instructions/kitinstructions/#pi-os)), and 1 to 8 `RX5808` `5.8 GHz` modules modified for SPI tuning ([RotorHazard: RX5808 Video Receivers](https://github.com/RotorHazard/RotorHazard/blob/main/doc/Hardware%20Setup.md#rx5808-video-receivers), [Build Resources: S32_BPill](https://github.com/RotorHazard/RotorHazard/blob/main/resources/README.md#full-featured-s32_bpill)).
- **ImmersionRC / Orqa LapRF 8-Way**: Ships as a sealed, waterproof anodized-aluminum 8-channel unit powered over `802.3at` PoE (or `10-20 V` DC input on earlier/V2 specs; [LapRF 8 User Manual v1.1, Sec. 2, p. 4](https://cdn.shopify.com/s/files/1/0046/2969/2489/files/LapRF_8_-_User_Manual_v1.1.pdf?v=1737454682#page=4), [HobbyRC product specs](https://www.hobbyrc.co.uk/orqa-laprf-8-way-racing-system)). No assembly is needed, though retail stock frequently sells out between production runs.

---

## 2. Field Cost & Multi-Gate Section Splits

- **SlapRF DIY (`ESP32-C5`)**:
  - **Single gate (`~$20-$30`)**: One `ESP32-C5` board (`$6.90-$11.99`) powered over `5 V` USB-C from either a spare `3S-6S` flight LiPo + USB-C BEC or a USB-C power bank ([Parts and Assembly: Bill of Materials](https://slaprf.app/docs/hardware/parts-and-assembly/#bill-of-materials)).
  - **3-gate section splits (`~$65-$90` total)**: One Hub (`H1`) plus two battery-powered Spokes (`T1`, `T2`) record `S1`, `S2`, and `S3` section splits over `2.4 GHz` ESP-NOW with microsecond clock sync and no field Wi-Fi router ([Multi-Gate Splits: How Splits Work](https://slaprf.app/docs/journeys/multi-gate-splits/#how-splits-work)).
- **FPVGate**:
  - **Single gate**: Pre-assembled wireless boards list at [`£37.99` (`~$50`) for the `C5MK AIO`](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO) and [`£54.99` (`~$70`) for the `Novacore AIO`](https://fpvgate.xyz/shop?id=FPVGate-AIO) before UK/international shipping and field battery power. A bare [`C5MK` (`XIAO C5` only, `£8.99`)](https://fpvgate.xyz/shop?id=SeedStudio+XIAO+C5) costs `~$10` for tethered USB serial use ([Direct USB to RotorHazard](https://fpvgate.xyz/c5#rotorhazard)).
  - **3-gate section splits (`~$150-$210+` before shipping and batteries)**: Uses three wireless FPVGate units synchronized over Wi-Fi ([FPVGate Docs: Multi-Timer Sync](https://fpvgate.xyz/docs#multipilot)).
- **RotorHazard**:
  - **Single gate (`~$120-$255+`)**: Partial DIY PCB kits (`~$20-$65`) require adding a Raspberry Pi, SD card, case, and `RX5808` modules ([Required Parts](https://nuclearquads.com/instructions/kitinstructions/#required-parts)), while complete pre-assembled timers start around `$255+` ([NuclearQuads: Which Timer Should I Buy?](https://nuclearquads.com/shop/shop/#which-timer-should-i-buy)).
  - **3-gate section splits (`$360-$765+`)**: Requires secondary RotorHazard timers networked into a primary/secondary cluster ([RotorHazard: Secondary / Split Timers](https://github.com/RotorHazard/RotorHazard/blob/main/doc/Cluster.md#secondary--split-timers)).
- **ImmersionRC / Orqa LapRF 8-Way**:
  - **Single gate (`~$800-$1,030`)**: Listed at [`$802.99` on Pyrodrone](https://pyrodrone.com/products/immersionrc-laprf-8-way-personal-race-timing-system#product) and [`£813.85` on HobbyRC](https://www.hobbyrc.co.uk/orqa-laprf-8-way-racing-system).
  - **3-gate section splits (`$2,400+`)**: Each unit covers one checkpoint, requiring three 8-Way units and a PoE network switch ([LapRF 8 User Manual v1.1, Sec. 3.1, p. 5](https://cdn.shopify.com/s/files/1/0046/2969/2489/files/LapRF_8_-_User_Manual_v1.1.pdf?v=1737454682#page=5)).

---

## 3. Host Connectivity (Bluetooth LE vs. Wi-Fi AP)

- **SlapRF DIY (`ESP32-C5`)**: Connects directly to the native iOS, Android, Windows, macOS, or Linux app over **Bluetooth LE** (leaving your phone or laptop Wi-Fi and mobile data active), **USB-C**, or `100 m` **`802.3af` PoE Ethernet** ([Architecture: Bluetooth, USB, and PoE Modes](https://slaprf.app/docs/getting-started/architecture/#bluetooth-usb-and-poe-network-modes), [PoE Ethernet Bridge](https://slaprf.app/docs/hardware/poe-bridge/)).
- **FPVGate**: Boots by default as a standalone **Wi-Fi Access Point** (`192.168.4.1`), which occupies your phone's Wi-Fi connection unless you reconfigure the gate into **Station mode** (`WiFi & Connection`) to join a mobile hotspot or external field router; also supports Ethernet and USB networking ([FPVGate Docs: Configuration](https://fpvgate.xyz/docs#configuration)).
- **RotorHazard**: Serves a browser UI on port `:5000` ([Running the RotorHazard Server](https://github.com/RotorHazard/RotorHazard/blob/main/doc/Software%20Setup.md#running-the-rotorhazard-server)) over the Raspberry Pi's Wi-Fi hotspot ([Raspberry Pi Wireless Access Point](https://github.com/RotorHazard/RotorHazard/blob/main/doc/Raspberry%20Pi%20Reference.md#wireless-access-point)) or an external field router, or connects standalone node boards over serial ([USB Nodes](https://github.com/RotorHazard/RotorHazard/blob/main/doc/USB%20Nodes.md#usb-nodes)).
- **ImmersionRC / Orqa LapRF 8-Way**: Connects to scoring software and mobile apps over RJ45 Ethernet (`802.3at` PoE), internal USB, or Bluetooth ([LapRF 8 User Manual v1.1, Sec. 2 & Sec. 5, pp. 4-6](https://cdn.shopify.com/s/files/1/0046/2969/2489/files/LapRF_8_-_User_Manual_v1.1.pdf?v=1737454682#page=6)).

---

## 4. Crossing Detection (AI Neural Detector vs. Thresholds)

- **SlapRF**: Detects gate crossings primarily with a **pre-trained AI neural crossing detector** (`SlapRF Base`) that identifies pass peak shapes out of the box without manual calibration laps, supports in-app custom model training on recorded `.rfbin` sessions, and includes optional `dBm` threshold filtering ([AI Detection: AI vs. DSP Detection](https://slaprf.app/docs/journeys/ai-crossing-detection/#ai-vs-dsp-detection)).
- **FPVGate**: Uses an onboard RSSI peak and threshold crossing state machine configured through its Calibration Wizard ([FPVGate Docs: Calibration](https://fpvgate.xyz/docs#calibration), [GitHub: How It Works](https://github.com/LouisHitchcock/FPVGate#how-it-works)).
- **RotorHazard**: Uses per-node `EnterAt` and `ExitAt` RSSI thresholds tuned via calibration passes ([RotorHazard: Calibration and Sensor Tuning Parameters](https://github.com/RotorHazard/RotorHazard/blob/main/doc/Tuning%20Parameters.md#parameters)).
- **ImmersionRC / Orqa LapRF 8-Way**: Uses `0-32 dB` programmable RF attenuation ([LapRF 8 User Manual v1.1, Sec. 2, p. 4](https://cdn.shopify.com/s/files/1/0046/2969/2489/files/LapRF_8_-_User_Manual_v1.1.pdf?v=1737454682#page=4)) paired with numeric gain and RSSI threshold settings ([Sec. 3.1, p. 5](https://cdn.shopify.com/s/files/1/0046/2969/2489/files/LapRF_8_-_User_Manual_v1.1.pdf?v=1737454682#page=5)).

---

## 5. Using Existing Timers with the SlapRF App

If you or your club already own **FPVGate**, **RotorHazard**, or **ImmersionRC / Orqa LapRF 8-Way** hardware, you can connect all three directly to the SlapRF app over Wi-Fi, Ethernet, USB Net, or USB serial without modifying your timer firmware. See **[Third-Party Timers: Choose Your Mode](https://slaprf.app/docs/journeys/third-party-timers/#choose-your-mode)** for setup instructions.
