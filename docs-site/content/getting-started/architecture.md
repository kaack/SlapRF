---
title: Architecture & Modes
weight: 1
---

SlapRF separates race timing software on your phone or laptop from small 5.8 GHz sensors at the gates. That keeps track hardware simple and affordable while giving you full race control at the pilot bench.

## System Overview

Each gate timer listens to active 5.8 GHz drone video signals and streams signal strength back to your phone or laptop. The SlapRF app filters that live signal, detects gate passes, calculates lap and split times, calls out results, and saves your sessions.

```mermaid
flowchart LR
    subgraph Bench["Pilot Bench"]
        App["<b>SlapRF App</b><br/>Phone or Laptop"]
    end

    subgraph Track["FPV Track (5.8 GHz Gates)"]
        H1["<b>Hub</b><br/>Start / Finish Gate"]
        T1["<b>Spoke 1</b><br/>Split Gate"]
        T2["<b>More Spokes</b><br/>Up to 6 Split Gates"]
    end

    App <-->|"BLE, Wi-Fi, USB, or PoE"| H1
    H1 <-->|"2.4 GHz<br/>Wireless"| T1
    H1 <-->|"2.4 GHz<br/>Wireless"| T2
```

## Hub Connection Modes

Every SlapRF track uses one main **Hub** timer connected to your phone or laptop, plus up to 6 optional **Spoke** timers on other gates for split times. Every Hub mode supports single-gate laps and multi-gate splits, and all Spokes run the same firmware regardless of which Hub mode you choose.

Switch tabs below to compare how each Hub mode connects:

{{< tabs >}}
  {{< tab name="Bluetooth Mode" >}}
  Bluetooth Mode removes all cables between the track and the pilot bench while keeping your phone or laptop on its normal Wi-Fi or cellular connection.

  Place a battery-powered Hub at the Start / Finish gate and connect from your phone, tablet, or laptop over Bluetooth. Optional Spoke timers on other gates link back to the Hub wirelessly.

  {{< themed-image light="/images/slaprf-setup-ble.jpg" dark="/images/slaprf-setup-ble-dark.jpg" alt="SlapRF Bluetooth Mode" >}}

  | Specification | Bluetooth Mode |
  | :--- | :--- |
  | Flasher Option | `Bluetooth` |
  | Host Link | Bluetooth LE |
  | Hub Sweep Rate | `50 Hz` (`48%` duty with no Spokes) |
  | Spoke Sweep Rate | `100 Hz` |
  | Supported Boards | All 6 DIY gate timer boards |
  | Hub Power | Battery or USB power bank |
  | Hub Placement | Start / Finish gate |
  | Max Track Gates | `7` (1 Hub + 6 Spokes) |
  | Internet Access | Active via normal Wi-Fi or cellular data |
  | Link Delay | `15-20 ms` |
  {{< /tab >}}
  {{< tab name="Wi-Fi Hotspot Mode" >}}
  Wi-Fi Hotspot Mode runs the Hub wirelessly at the Start / Finish gate at the full `100 Hz` sweep rate without needing a field router.

  Flash the Hub with **Create Hotspot** in the [Firmware Flasher](../../hardware/flashing/) and power it at the Start / Finish gate. Join the timer's Wi-Fi hotspot on your device, open **Network**, select **`SlapRF (Wi-Fi)`**, and tap **Connect**.

  {{< themed-image light="/images/slaprf-setup-wifi-ap.jpg" dark="/images/slaprf-setup-wifi-ap-dark.jpg" alt="SlapRF Wi-Fi Hotspot Mode" >}}

  | Specification | Wi-Fi Hotspot Mode |
  | :--- | :--- |
  | Flasher Option | `Create Hotspot` |
  | Host Link | `2.4 GHz` timer hotspot (`SlapRF-H1-xxxx`) |
  | Hub Sweep Rate | `100 Hz` (`83%` duty with no Spokes) |
  | Spoke Sweep Rate | `100 Hz` |
  | Supported Boards | All 6 DIY gate timer boards |
  | Hub Power | Battery or USB power bank |
  | Hub Placement | Start / Finish gate (`10-15 m` range) |
  | Max Track Gates | `7` (1 Hub + 6 Spokes) |
  | Internet Access | Offline on Wi-Fi-only devices |
  | Link Delay | `8-20 ms` |
  {{< /tab >}}
  {{< tab name="Wi-Fi Network Mode" >}}
  Wi-Fi Network Mode joins the Hub to an existing `2.4 GHz` Wi-Fi router so your phone, tablet, or laptop keeps full local network and internet access.

  Flash the Hub with **Join Wi-Fi Network** in the [Firmware Flasher](../../hardware/flashing/), enter your Wi-Fi credentials, and power it at the Start / Finish gate. On a device connected to that same router, open **Network**, select **`SlapRF (Wi-Fi)`**, and tap **Connect**.

  {{< themed-image light="/images/slaprf-setup-wifi-sta.jpg" dark="/images/slaprf-setup-wifi-sta-dark.jpg" alt="SlapRF Wi-Fi Network Mode" >}}

  | Specification | Wi-Fi Network Mode |
  | :--- | :--- |
  | Flasher Option | `Join Wi-Fi Network` |
  | Host Link | Shared `2.4 GHz` Wi-Fi router |
  | Hub Sweep Rate | `100 Hz` (`83%` duty with no Spokes) |
  | Spoke Sweep Rate | `100 Hz` |
  | Supported Boards | All 6 DIY gate timer boards |
  | Hub Power | Battery or USB power bank |
  | Hub Placement | Start / Finish gate (within router range) |
  | Max Track Gates | `7` (1 Hub + 6 Spokes) |
  | Internet Access | Active via shared Wi-Fi router |
  | Link Delay | `8-20 ms` |
  {{< /tab >}}
  {{< tab name="USB Mode" >}}
  USB Mode connects the Hub directly to your laptop or Android device over a USB-C data cable for the lowest possible delay.

  Your laptop or Android device powers the Hub over USB with no battery needed. Place battery-powered Spoke timers at the track gates, or place the Hub itself at the Start / Finish gate if your USB cable reaches.

  {{< themed-image light="/images/slaprf-setup.jpg" dark="/images/slaprf-setup-dark.jpg" alt="SlapRF USB Mode" >}}

  | Specification | USB Mode |
  | :--- | :--- |
  | Flasher Option | `USB cable` |
  | Host Link | Wired USB-C data cable |
  | Hub Sweep Rate | `100 Hz` (`90%` duty with no Spokes) |
  | Spoke Sweep Rate | `100 Hz` |
  | Supported Boards | All 6 DIY gate timer boards (not supported on iOS) |
  | Hub Power | Powered by host USB port |
  | Hub Placement | Pilot bench or Start / Finish gate |
  | Max Track Gates | `7` (1 Hub + 6 Spokes) |
  | Internet Access | Active via host Wi-Fi, Ethernet, or cellular |
  | Link Delay | `< 0.2 ms` |
  {{< /tab >}}
  {{< tab name="PoE Network Mode" >}}
  PoE Network Mode carries both power and wired Ethernet up to `100 m` to the Start / Finish gate over a single network cable.

  Flash a `Waveshare ESP32-P4-NANO-WIFI6-DB-KIT-B` as an **Ethernet** Hub and power it from a [PoE switch](../../hardware/poe-ethernet/) at the bench. The Start / Finish gate needs no battery, and optional Spoke timers link wirelessly from other gates.

  {{< themed-image light="/images/slaprf-setup-poe.jpg" dark="/images/slaprf-setup-poe-dark.jpg" alt="SlapRF PoE Mode" >}}

  | Specification | PoE Network Mode |
  | :--- | :--- |
  | Flasher Option | `Ethernet` |
  | Host Link | Wired `100 Mbps` PoE Ethernet |
  | Hub Sweep Rate | `100 Hz` (`90%` duty with no Spokes) |
  | Spoke Sweep Rate | `100 Hz` |
  | Supported Boards | `Waveshare ESP32-P4-NANO-WIFI6-DB-KIT-B` |
  | Hub Power | `802.3af` PoE Ethernet cable |
  | Hub Placement | Start / Finish gate (up to `100 m` cable run) |
  | Max Track Gates | `7` (1 Hub + 6 Spokes) |
  | Internet Access | Active via host Wi-Fi or LAN router |
  | Link Delay | `< 0.5 ms` |
  {{< /tab >}}
{{< /tabs >}}

See [Radio Sweeps & TDMA](../../timing-accuracy/radio-sweeps/) for an interactive look at how the timer radio splits time between 5.8 GHz drone detection and 2.4 GHz wireless communication.

> [!TIP]
> **Which mode should you choose?**
> - **Bluetooth**: Quickest wireless setup on a phone or tablet with zero Wi-Fi switching.
> - **Wi-Fi**: Faster `100 Hz` wireless sensing at the Start / Finish gate. Use **Create Hotspot** in open fields, or **Join Wi-Fi Network** when a `2.4 GHz` router is nearby.
> - **USB or PoE**: Best for permanent tracks and organized races where wired power and lowest delay matter most.
