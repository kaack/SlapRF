---
title: Architecture & Modes
weight: 1
---

SlapRF separates race logic on your phone or laptop from raw 5.8 GHz signal measurement at the gates, giving you low-cost hardware on the track and full race analytics at the pilot bench.

## System Overview

Gate timers (`H1` and `T1` through `T6`) sweep up to 8 active 5.8 GHz VTX frequencies and stream timestamped RSSI samples to the host device. The SlapRF app filters the live signal stream, detects gate crossings, computes lap and section split times (`S1`, `S2`, `S3`), announces spoken callouts, and stores all session history in `slaprf.db`.

```mermaid
flowchart LR
    subgraph Bench["Pilot Bench"]
        App["<b>SlapRF App</b><br/>Phone or Laptop"]
    end

    subgraph Track["FPV Track (5.8 GHz Gates)"]
        H1["<b>Hub (H1)</b><br/>Start Gate or Bench"]
        T1["<b>Spoke (T1)</b><br/>Split Gate 1"]
        T2["<b>Spokes (T2-T6)</b><br/>Split Gates 2-6"]
    end

    App <-->|"BLE, Wi-Fi, USB-C, or PoE"| H1
    H1 <-->|"2.4 GHz<br/>ESP-NOW"| T1
    H1 <-->|"2.4 GHz<br/>ESP-NOW"| T2
```

## Hub Connection Modes

A SlapRF track uses one Hub timer (`H1`) and up to 6 optional Spoke timers (`T1` through `T6`). Every Hub mode supports single-gate lap timing and multi-gate section splits. All Spokes run the same firmware and pair automatically with any Hub mode below.

{{< tabs >}}
  {{< tab name="Bluetooth Mode" >}}
  Bluetooth Mode removes all cables between the track and the pilot bench while keeping your phone or laptop on its normal Wi-Fi or cellular data.

  Power the Hub (`H1`) from a LiPo battery (`5 V` USB-C BEC) or USB power bank at the Start / Finish gate. Your phone, tablet, or laptop connects over Bluetooth LE from the bench, and optional Spokes (`T1` to `T6`) at split gates link to `H1` over `2.4 GHz` ESP-NOW.

  {{< themed-image light="/images/slaprf-setup-ble.jpg" dark="/images/slaprf-setup-ble-dark.jpg" alt="SlapRF Bluetooth Mode" >}}
  {{< /tab >}}
  {{< tab name="Wi-Fi Hotspot Mode" >}}
  Wi-Fi Hotspot Mode runs the Hub (`H1`) wirelessly at the Start / Finish gate at the full `100 Hz` sensing rate without needing a field router.

  Flash `H1` with **Create Hotspot** in the [Firmware Flasher](../../hardware/flashing/) and power it at the Start / Finish gate (`10-15 m` range with a whip antenna). Join the `SlapRF-H1-xxxx` hotspot on your device, open **Network**, select **`SlapRF (Wi-Fi)`**, and tap **Connect**.

  {{< themed-image light="/images/slaprf-setup-wifi-ap.jpg" dark="/images/slaprf-setup-wifi-ap-dark.jpg" alt="SlapRF Wi-Fi Hotspot Mode" >}}
  {{< /tab >}}
  {{< tab name="Wi-Fi Network Mode" >}}
  Wi-Fi Network Mode joins the Hub (`H1`) to an existing `2.4 GHz` Wi-Fi router so your phone, tablet, or laptop keeps full local network access.

  Flash `H1` with **Join Wi-Fi Network** in the [Firmware Flasher](../../hardware/flashing/), enter your `2.4 GHz` Wi-Fi credentials, and power `H1` at the Start / Finish gate. On a device joined to that router, open **Network**, select **`SlapRF (Wi-Fi)`**, and tap **Connect**.

  {{< themed-image light="/images/slaprf-setup-wifi-sta.jpg" dark="/images/slaprf-setup-wifi-sta-dark.jpg" alt="SlapRF Wi-Fi Network Mode" >}}
  {{< /tab >}}
  {{< tab name="USB Mode" >}}
  USB Mode connects the Hub (`H1`) directly to your laptop or Android device over a USB-C data cable for the lowest possible link latency.

  The host USB port powers `H1` directly at the bench with no battery needed. Battery-powered Spoke timers (`T1` to `T6`) sit at the track gates, including Start / Finish, or you can place `H1` at the Start / Finish gate whenever your USB-C cable reaches the gate.

  {{< themed-image light="/images/slaprf-setup.jpg" dark="/images/slaprf-setup-dark.jpg" alt="SlapRF USB Mode" >}}
  {{< /tab >}}
  {{< tab name="PoE Network Mode" >}}
  PoE Network Mode carries both power and `100 Mbps` Ethernet up to `100 m` to the Start / Finish gate over a single Cat5e or Cat6 cable.

  Plug a USB Hub (`H1`) into the `USB-A` port of a [PoE Ethernet Bridge](../../hardware/poe-bridge/) at the Start / Finish gate and connect it to an `802.3af` PoE switch at the bench. Neither gate board needs a battery, and optional Spokes (`T1` to `T6`) link over `2.4 GHz` ESP-NOW.

  {{< themed-image light="/images/slaprf-setup-poe.jpg" dark="/images/slaprf-setup-poe-dark.jpg" alt="SlapRF PoE Mode" >}}
  {{< /tab >}}
{{< /tabs >}}

### Mode Comparison

| Aspect | Bluetooth Hub | Wi-Fi Hub | USB Hub | PoE Bridge |
| :--- | :--- | :--- | :--- | :--- |
| Flasher Option | `Bluetooth` | `Create Hotspot` or `Join Wi-Fi Network` | `USB cable` | `PoE Bridge` + `USB cable` Hub |
| Host Link | Bluetooth LE | `2.4 GHz` Hotspot or LAN (`:5480`) | USB-C cable | PoE Ethernet (`:5480`) |
| Hub Sensing Rate | `50 Hz` | `100 Hz` | `100 Hz` | `100 Hz` |
| Spoke Sensing Rate | `100 Hz` | `100 Hz` | `100 Hz` | `100 Hz` |
| Supported Boards | All 5 `ESP32-C5` boards | All 5 `ESP32-C5` boards | All 5 `ESP32-C5` boards | All 5 `ESP32-C5` boards + Bridge |
| Hub Power | LiPo + BEC or power bank | LiPo + BEC or power bank | Host USB port | `802.3af` PoE cable |
| Placement | Start / Finish gate | Start / Finish (`10-15 m`, whip) | Bench or Start / Finish | Start / Finish (up to `100 m`) |
| Max Gates | 6 (Hub + 5 Spokes) | 7 (Hub + 6 Spokes) | 7 (Hub + 6 Spokes) | 7 (Hub + 6 Spokes) |
| Internet Access | Active via Wi-Fi or cellular | Active in Network mode (cellular/Ethernet on Hotspot) | Active via Wi-Fi or Ethernet | Active via Wi-Fi or LAN |
| Link Delay | `15-20 ms` | `8-20 ms` | `< 0.2 ms` | `< 0.5 ms` |

### How the Radio Splits Each `20 ms` Cycle

Each `ESP32-C5` board has one radio shared between `5.8 GHz` drone detection and `2.4 GHz` wireless communication. Because the radio cannot listen to `5.8 GHz` and talk on `2.4 GHz` at the exact same instant, it splits every `20 ms` cycle into short turns:

{{< radio-schedule-chart title="One Radio Taking Turns: 20 ms Cycle" >}}

- **USB & PoE (`100 Hz`)**: App data travels over the USB-C or Ethernet cable (`0 ms` of radio time). The Hub still switches to `2.4 GHz` during the `3 ms` Spoke window (and `17 to 20 ms` join window) to sync and receive wireless Spoke split gates, leaving two `7 ms` `5.8 GHz` sweeps per `20 ms` (`100` sweeps per second).
- **Wi-Fi (`100 Hz`)**: Tucks its `2 ms` Wi-Fi burst to the app into that second `17 to 20 ms` gap without touching either `7 ms` `5.8 GHz` sweep, matching USB's full `100` sweeps per second wirelessly.
- **Bluetooth (`50 Hz`)**: Your phone or computer controls when Bluetooth polls arrive, so the timer listens on `2.4 GHz` longer (`8.5 ms`) to catch them. That leaves time for **one** `7 ms` `5.8 GHz` sweep in each `20 ms` cycle (`50` sweeps per second), while wireless Spokes at split gates still run two sweeps per `20 ms` (`100 Hz`).
- **Same Spoke protocol everywhere**: All Spokes (`T1` to `T6`) run the same protocol and pair with any Hub (Bluetooth, Wi-Fi, USB, or PoE) without reflashing.

#### What Happens Inside Each `7 ms` Sweep

Each `7 ms` sweep produces one `0.5 dB` reading per pilot, but on-chip it combines thousands of raw RF samples rather than a single instant snapshot:

1. **Multi-pass RF oversampling (`5 to 6` visits per `7 ms`)**: Retuning between pilot channels takes `~68 us`, allowing `5 to 6` ping-pong visits across the `7 ms` block. On each visit, the `ESP32-C5` captures a `3.2 to 12.8 us` (`256` to `1,024`-sample) `80 MS/s` waveform burst so its on-chip frequency filter can isolate that pilot's VTX from neighboring channels.
2. **On-chip outlier trimming and `1-byte` packing**: Before sending anything over the air, the timer discards the highest and lowest sub-pass readings on-chip, averages the clean middle readings into **`1 byte` (`0.5 dB` resolution)** per pilot, and packs them into one compact `20 ms` frame. That keeps wireless traffic tiny while preserving gate-crossing precision (see [Signal Filtering & Callouts](../../timing-accuracy/signal-filtering/)).

> [!TIP]
> **Which mode should you choose?**
> - **Bluetooth**: Quickest wireless setup on a phone or tablet with zero Wi-Fi switching.
> - **Wi-Fi**: Fastest wireless sensing (`100 Hz`) at the Start / Finish gate. Choose **Create Hotspot** in open fields, or **Join Wi-Fi Network** when a `2.4 GHz` router is nearby.
> - **USB or PoE**: Best for permanent tracks and official races where wired power and lowest delay matter most.
