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
  Bluetooth Mode removes all cables between the track and the pilot bench while keeping your phone or computer connected to its normal Wi-Fi or cellular internet.

  Power the Bluetooth Hub (`H1`) from a LiPo battery (via a `5 V` USB-C BEC) or USB power bank and place it directly at the Start / Finish gate. Your phone, tablet, or laptop stays with you at the bench and connects over Bluetooth Low Energy. Optional Spoke timers (`T1` to `T5`) at split gates link to `H1` over `2.4 GHz` ESP-NOW.

  {{< themed-image light="/images/slaprf-setup-ble.jpg" dark="/images/slaprf-setup-ble-dark.jpg" alt="SlapRF Bluetooth Mode" >}}
  {{< /tab >}}
  {{< tab name="Wi-Fi Hotspot Mode" >}}
  Wi-Fi Hotspot Mode runs `H1` wirelessly at the Start / Finish gate at the full `100 Hz` sensing rate when no field Wi-Fi router is available.

  Flash `H1` with **Create Hotspot** in the [Firmware Flasher](../../hardware/flashing/) and power it at the Start / Finish gate (`10 to 15 m` from the bench, external dual-band whip antenna recommended). `H1` hosts its own `2.4 GHz` Wi-Fi hotspot (`SlapRF-H1-xxxx` by default, with an optional WPA2 password and single-device connection lock). Join that hotspot on your phone, tablet, or laptop, open **Network**, select **`SlapRF (Wi-Fi)`**, and tap **Connect**.

  {{< themed-image light="/images/slaprf-setup-wifi-ap.jpg" dark="/images/slaprf-setup-wifi-ap-dark.jpg" alt="SlapRF Wi-Fi Hotspot Mode" >}}
  {{< /tab >}}
  {{< tab name="Wi-Fi Network Mode" >}}
  Wi-Fi Network Mode connects `H1` to an existing `2.4 GHz` Wi-Fi router so you get wireless `100 Hz` gate sensing while your phone, tablet, or laptop stays on the same Wi-Fi network.

  Flash `H1` with **Join Wi-Fi Network** in the [Firmware Flasher](../../hardware/flashing/), select or type your `2.4 GHz` Wi-Fi name and password, and power `H1` at the Start / Finish gate. Open **Network** on a device connected to that same network, select **`SlapRF (Wi-Fi)`**, and tap **Connect** or **Discover**.

  {{< themed-image light="/images/slaprf-setup-wifi-sta.jpg" dark="/images/slaprf-setup-wifi-sta-dark.jpg" alt="SlapRF Wi-Fi Network Mode" >}}
  {{< /tab >}}
  {{< tab name="USB Mode" >}}
  USB Mode connects the Hub directly to your laptop or Android phone over a USB-C data cable for minimum transport latency.

  The host USB port powers `H1` directly with no battery required at the bench. Battery-powered Spoke timers (`T1` to `T6`) sit at the track gates, including Start / Finish. If your USB cable reaches the Start / Finish gate, you can also place `H1` directly on the Start / Finish gate in your practice session or race **Track** tab.

  {{< themed-image light="/images/slaprf-setup.jpg" dark="/images/slaprf-setup-dark.jpg" alt="SlapRF USB Mode" >}}
  {{< /tab >}}
  {{< tab name="PoE Network Mode" >}}
  PoE Network Mode runs both power and `100 Mbps` Ethernet up to `100 m` over a single Cat5e or Cat6 cable to the Start / Finish gate.

  Plug a USB Hub (`H1`) into the `USB-A` port of a PoE Ethernet bridge at the Start / Finish gate and feed it from an `802.3af` PoE switch or injector at the pilot bench. Neither board at the gate needs a battery, and optional Spoke timers (`T1` to `T6`) link to `H1` over `2.4 GHz` ESP-NOW. See [PoE Ethernet Bridge](../../hardware/poe-bridge/) for the bill of materials and setup steps.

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

### Bluetooth vs. Wi-Fi: Why Sensing Speed Differs

Each `ESP32-C5` board has one radio shared between `5.8 GHz` drone detection and `2.4 GHz` wireless communication. Because the radio cannot listen to `5.8 GHz` and talk on `2.4 GHz` at the exact same instant, it splits every `20 ms` into short turns:

{{< radio-schedule-chart title="One Radio Taking Turns: 20 ms Hub Cycle" >}}

- **Wi-Fi Hub (`100 Hz`)**: The Hub sends its Wi-Fi data in one short `2 ms` burst, leaving time to check `5.8 GHz` drones **twice** every `20 ms` (`100` times per second).
- **Bluetooth Hub (`50 Hz`)**: Your phone or computer controls when Bluetooth polls arrive, so the Hub listens on `2.4 GHz` longer to catch them. That leaves time to check `5.8 GHz` drones **once** every `20 ms` (`50` times per second), while wireless Spokes at split gates still sample at `100 Hz`.
- **Same Spoke protocol everywhere**: All Spokes (`T1` to `T6`) run the same protocol and pair with any Hub (Bluetooth, Wi-Fi, USB, or PoE) without reflashing.

> [!TIP]
> **Which mode should you choose?**
> - **Bluetooth**: Quickest wireless setup on a phone or tablet with zero Wi-Fi switching.
> - **Wi-Fi**: Fastest wireless sensing (`100 Hz`) at the Start / Finish gate. Choose **Create Hotspot** in open fields, or **Join Wi-Fi Network** when a `2.4 GHz` router is nearby.
> - **USB or PoE**: Best for permanent tracks and official races where wired power and lowest delay matter most.
