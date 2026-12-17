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

A SlapRF track uses one Hub timer (`H1`) and up to 6 optional Spoke timers (`T1` through `T6`). Every Hub mode supports single-gate lap timing and multi-gate section splits, and all Spokes run the same firmware across every mode. Switch tabs below to view the setup diagram and specifications for each mode:

{{< tabs >}}
  {{< tab name="Bluetooth Mode" >}}
  Bluetooth Mode removes all cables between the track and the pilot bench while keeping your phone or laptop on its normal Wi-Fi or cellular data.

  Power the Hub (`H1`) from a LiPo battery (`5 V` USB-C BEC) or USB power bank at the Start / Finish gate. Your phone, tablet, or laptop connects over Bluetooth LE from the bench, and optional Spokes (`T1` to `T6`) at split gates link to `H1` over `2.4 GHz` ESP-NOW.

  {{< themed-image light="/images/slaprf-setup-ble.jpg" dark="/images/slaprf-setup-ble-dark.jpg" alt="SlapRF Bluetooth Mode" >}}

  | Specification | Bluetooth Mode |
  | :--- | :--- |
  | Flasher Option | `Bluetooth` |
  | Host Link | Bluetooth Low Energy (BLE) |
  | Hub Sweep Rate | `50 Hz` (`1` sweep per `20 ms` cycle) |
  | Spoke Sweep Rate | `100 Hz` (`2` sweeps per `20 ms` cycle) |
  | Supported Boards | All 6 DIY gate timer boards |
  | Hub Power | LiPo + `5 V` BEC or USB power bank |
  | Hub Placement | At the Start / Finish gate |
  | Max Track Gates | `7` (`H1` + `6` Spokes `T1`-`T6`) |
  | Internet Access | Active via normal Wi-Fi or cellular data |
  | Link Delay | `15-20 ms` |
  {{< /tab >}}
  {{< tab name="Wi-Fi Hotspot Mode" >}}
  Wi-Fi Hotspot Mode runs the Hub (`H1`) wirelessly at the Start / Finish gate at the full `100 Hz` sweep rate without needing a field router.

  Flash `H1` with **Create Hotspot** in the [Firmware Flasher](../../hardware/flashing/) and power it at the Start / Finish gate (`10-15 m` range with a whip antenna). Join the `SlapRF-H1-xxxx` hotspot on your device, open **Network**, select **`SlapRF (Wi-Fi)`**, and tap **Connect**.

  {{< themed-image light="/images/slaprf-setup-wifi-ap.jpg" dark="/images/slaprf-setup-wifi-ap-dark.jpg" alt="SlapRF Wi-Fi Hotspot Mode" >}}

  | Specification | Wi-Fi Hotspot Mode |
  | :--- | :--- |
  | Flasher Option | `Create Hotspot` |
  | Host Link | `2.4 GHz` timer hotspot (`SlapRF-H1-xxxx`, UDP `:5480`) |
  | Hub Sweep Rate | `100 Hz` (`2` sweeps per `20 ms` cycle) |
  | Spoke Sweep Rate | `100 Hz` (`2` sweeps per `20 ms` cycle) |
  | Supported Boards | All 6 DIY gate timer boards |
  | Hub Power | LiPo + `5 V` BEC or USB power bank |
  | Hub Placement | At the Start / Finish gate (`10-15 m`, whip antenna) |
  | Max Track Gates | `7` (`H1` + `6` Spokes `T1`-`T6`) |
  | Internet Access | Offline on Wi-Fi-only devices (active if device has cellular or Ethernet) |
  | Link Delay | `8-20 ms` |
  {{< /tab >}}
  {{< tab name="Wi-Fi Network Mode" >}}
  Wi-Fi Network Mode joins the Hub (`H1`) to an existing `2.4 GHz` Wi-Fi router so your phone, tablet, or laptop keeps full local network access.

  Flash `H1` with **Join Wi-Fi Network** in the [Firmware Flasher](../../hardware/flashing/), enter your `2.4 GHz` Wi-Fi credentials, and power `H1` at the Start / Finish gate. On a device joined to that router, open **Network**, select **`SlapRF (Wi-Fi)`**, and tap **Connect**.

  {{< themed-image light="/images/slaprf-setup-wifi-sta.jpg" dark="/images/slaprf-setup-wifi-sta-dark.jpg" alt="SlapRF Wi-Fi Network Mode" >}}

  | Specification | Wi-Fi Network Mode |
  | :--- | :--- |
  | Flasher Option | `Join Wi-Fi Network` |
  | Host Link | Shared `2.4 GHz` Wi-Fi router (UDP `:5480`) |
  | Hub Sweep Rate | `100 Hz` (`2` sweeps per `20 ms` cycle) |
  | Spoke Sweep Rate | `100 Hz` (`2` sweeps per `20 ms` cycle) |
  | Supported Boards | All 6 DIY gate timer boards |
  | Hub Power | LiPo + `5 V` BEC or USB power bank |
  | Hub Placement | At the Start / Finish gate (within router `2.4 GHz` coverage) |
  | Max Track Gates | `7` (`H1` + `6` Spokes `T1`-`T6`) |
  | Internet Access | Active via shared Wi-Fi router |
  | Link Delay | `8-20 ms` |
  {{< /tab >}}
  {{< tab name="USB Mode" >}}
  USB Mode connects the Hub (`H1`) directly to your laptop or Android device over a USB-C data cable for the lowest possible link latency.

  The host USB port powers `H1` directly at the bench with no battery needed. Battery-powered Spoke timers (`T1` to `T6`) sit at the track gates, including Start / Finish, or you can place `H1` at the Start / Finish gate whenever your USB-C cable reaches the gate.

  {{< themed-image light="/images/slaprf-setup.jpg" dark="/images/slaprf-setup-dark.jpg" alt="SlapRF USB Mode" >}}

  | Specification | USB Mode |
  | :--- | :--- |
  | Flasher Option | `USB cable` |
  | Host Link | Wired USB-C data cable |
  | Hub Sweep Rate | `100 Hz` (`2` sweeps per `20 ms` cycle; `90%` `5.8 GHz` duty on `P4-NANO` with `0` Spokes) |
  | Spoke Sweep Rate | `100 Hz` (`2` sweeps per `20 ms` cycle) |
  | Supported Boards | All 6 DIY gate timer boards (laptop or Android host; not supported on iOS) |
  | Hub Power | Powered directly by host USB port |
  | Hub Placement | At the pilot bench (or Start / Finish gate if cable reaches) |
  | Max Track Gates | `7` (`H1` + `6` Spokes `T1`-`T6`) |
  | Internet Access | Active via host Wi-Fi, Ethernet, or cellular data |
  | Link Delay | `< 0.2 ms` |
  {{< /tab >}}
  {{< tab name="PoE Network Mode" >}}
  PoE Network Mode carries both power and `100 Mbps` Ethernet up to `100 m` to the Start / Finish gate over a single Cat5e or Cat6 cable.

  Flash a `Waveshare ESP32-P4-NANO-WIFI6-DB` (with its snap-on `802.3af` `PoE Module (C)`) as an **Ethernet / PoE** Hub (`H1`) and connect it to a [PoE switch](../../hardware/poe-bridge/) at the bench. The gate needs no battery, and optional Spokes (`T1` to `T6`) link over `2.4 GHz` ESP-NOW.

  {{< themed-image light="/images/slaprf-setup-poe.jpg" dark="/images/slaprf-setup-poe-dark.jpg" alt="SlapRF PoE Mode" >}}

  | Specification | PoE Network Mode |
  | :--- | :--- |
  | Flasher Option | `Ethernet / PoE` on `ESP32-P4-NANO-WIFI6-DB` (or `PoE Bridge` + `USB cable` for 2-board bridge) |
  | Host Link | Wired `100 Mbps` PoE Ethernet (`:5480`) |
  | Hub Sweep Rate | `100 Hz` (`2` sweeps per `20 ms` cycle; `90%` `5.8 GHz` duty on `P4-NANO` with `0` Spokes) |
  | Spoke Sweep Rate | `100 Hz` (`2` sweeps per `20 ms` cycle) |
  | Supported Boards | `Waveshare ESP32-P4-NANO-WIFI6-DB` (recommended) or `ESP32-C5` + PoE Bridge |
  | Hub Power | Powered over `802.3af` PoE Ethernet cable (no gate battery) |
  | Hub Placement | At the Start / Finish gate (up to `100 m` cable run) |
  | Max Track Gates | `7` (`H1` + `6` Spokes `T1`-`T6`) |
  | Internet Access | Active via host Wi-Fi or LAN router |
  | Link Delay | `< 0.5 ms` |
  {{< /tab >}}
{{< /tabs >}}

See [Radio Sweeps & TDMA](../../timing-accuracy/radio-sweeps/) for an interactive look at how the `ESP32-C5` shares its single radio between `5.8 GHz` drone sweeps (`100 Hz` vs. `50 Hz`) and `2.4 GHz` Spoke TDMA slots.

> [!TIP]
> **Which mode should you choose?**
> - **Bluetooth**: Quickest wireless setup on a phone or tablet with zero Wi-Fi switching.
> - **Wi-Fi**: Fastest wireless sensing (`100 Hz`) at the Start / Finish gate. Choose **Create Hotspot** in open fields, or **Join Wi-Fi Network** when a `2.4 GHz` router is nearby.
> - **USB or PoE**: Best for permanent tracks and official races where wired power and lowest delay matter most.
