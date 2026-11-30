---
title: Architecture & Modes
weight: 1
---

SlapRF separates race logic on your phone or laptop from raw 5.8 GHz signal measurement at the gates, giving you low-cost hardware on the course and full race analytics at the pilot bench.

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

    App <-->|"BLE, USB-C, or PoE"| H1
    H1 <-->|"2.4 GHz<br/>ESP-NOW"| T1
    H1 <-->|"2.4 GHz<br/>ESP-NOW"| T2
```

## Bluetooth, USB, and PoE Network Modes

A SlapRF track uses one Hub timer (`H1`) and up to 6 optional Spoke timers (`T1` through `T6`). All three Hub transport modes support single-gate lap timing and multi-gate section split timing.

{{< tabs >}}
  {{< tab name="Bluetooth Mode" >}}
  Bluetooth Mode (`slaprf-xiao-c5-ble.bin`) removes all cables between the track and the pilot bench.

  Power the Bluetooth Hub (`H1`) from a LiPo battery (via a `5 V` USB-C BEC) or USB power bank and place it directly at the Start / Finish gate. Your phone or laptop stays with you at the bench and connects over Bluetooth Low Energy. Optional Spoke timers (`T1` to `T5`) at split gates link to the Hub over 2.4 GHz ESP-NOW, and the Hub forwards every gate reading over Bluetooth.

  {{< themed-image light="/images/slaprf-setup-ble.jpg" dark="/images/slaprf-setup-ble-dark.jpg" alt="SlapRF Bluetooth Mode" >}}
  {{< /tab >}}
  {{< tab name="USB Mode" >}}
  USB Mode (`slaprf-xiao-c5.bin`) connects the Hub directly to your laptop or Android phone over a USB-C data cable for minimum transport latency.

  The host USB port powers `H1` directly with no battery required at the bench. Battery-powered Spoke timers (`T1` to `T6`) sit at the track gates, including Start / Finish. If your USB cable reaches the Start / Finish gate, you can also place `H1` directly on the Start / Finish gate in your practice session or race **Track** tab.

  {{< themed-image light="/images/slaprf-setup.jpg" dark="/images/slaprf-setup-dark.jpg" alt="SlapRF USB Mode" >}}
  {{< /tab >}}
  {{< tab name="PoE Network Mode" >}}
  PoE Network Mode (`slaprf-p4-poe-bridge.bin` + `slaprf-xiao-c5.bin`) runs both power and `100 Mbps` Ethernet up to `100 m` over a single Cat5e or Cat6 cable to the Start / Finish gate.

  Plug a USB Hub (`H1`) into the USB-A port of a Waveshare `ESP32-P4-WIFI6-POE-ETH` board at the Start / Finish gate and feed it from an `802.3af` PoE switch or injector at the pilot bench. Neither board at the gate needs a battery, and optional Spoke timers (`T1` to `T6`) link to `H1` over `2.4 GHz` ESP-NOW. See [PoE Ethernet Bridge](../../hardware/poe-bridge/) for the bill of materials and setup steps.

  {{< themed-image light="/images/slaprf-setup-poe.jpg" dark="/images/slaprf-setup-poe-dark.jpg" alt="SlapRF PoE Mode" >}}
  {{< /tab >}}
{{< /tabs >}}

### Mode Comparison

| Aspect | Bluetooth Hub | USB Hub | PoE Bridge + USB Hub |
| :--- | :--- | :--- | :--- |
| Firmware Image | `slaprf-xiao-c5-ble.bin` | `slaprf-xiao-c5.bin` | `slaprf-p4-poe-bridge.bin` + `slaprf-xiao-c5.bin` |
| Host Connection | Wireless Bluetooth LE | USB-C data cable | `100 Mbps` PoE Ethernet (`TCP/UDP :5480`) |
| Hub Power Source | LiPo + `5 V` BEC (or power bank) | Host phone or laptop USB port | `802.3af` PoE switch or injector |
| Typical Placement | At the Start / Finish gate | At the pilot bench (or Start / Finish via cable) | Up to `100 m` away at the Start / Finish gate |
| Wireless Spokes | Up to 5 Spokes + Hub (6 gates) | Up to 6 Spokes | Up to 6 Spokes |
| Transport Latency | Low (ideal for solo & club practice) | Lowest (`< 0.2 ms` USB) | Sub-millisecond (`< 0.5 ms` wired LAN) |

> [!TIP]
> For everyday practice, Bluetooth Mode is the fastest field setup: place one battery-powered Hub at the Start / Finish gate, connect from your phone at the bench, and fly. For formal race heats where lowest wired latency matters most, use a USB Hub or a PoE Bridge.
