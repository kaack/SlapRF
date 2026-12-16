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

## Bluetooth, Wi-Fi, USB, and PoE Modes

A SlapRF track uses one Hub timer (`H1`) and up to 6 optional Spoke timers (`T1` through `T6`). All four Hub transport modes support single-gate lap timing and multi-gate section split timing, and all Spokes run one universal Spoke firmware regardless of how `H1` connects to the host.

{{< tabs >}}
  {{< tab name="Bluetooth Mode" >}}
  Bluetooth Mode removes all cables between the track and the pilot bench while keeping your phone or computer connected to its normal Wi-Fi or cellular internet.

  Power the Bluetooth Hub (`H1`) from a LiPo battery (via a `5 V` USB-C BEC) or USB power bank and place it directly at the Start / Finish gate. Your phone or laptop stays with you at the bench and connects over Bluetooth Low Energy. Optional Spoke timers (`T1` to `T5`) at split gates link to the Hub over `2.4 GHz` ESP-NOW, and the Hub forwards every gate reading over Bluetooth.

  {{< themed-image light="/images/slaprf-setup-ble.jpg" dark="/images/slaprf-setup-ble-dark.jpg" alt="SlapRF Bluetooth Mode" >}}
  {{< /tab >}}
  {{< tab name="Wi-Fi Mode" >}}
  Wi-Fi Mode runs `H1` wirelessly at the Start / Finish gate at the full `100 Hz` sweep rate (`10 to 15 m` from the bench, external `2.4 / 5 GHz` whip antenna recommended). When flashing `H1` in the [Firmware Flasher](../../hardware/flashing/), pick between two `2.4 GHz` Wi-Fi options:

  - **Create Hotspot**: `H1` hosts its own `2.4 GHz` Wi-Fi hotspot (`SlapRF-H1-xxxx` by default, with a customizable **Wi-Fi Network ID** and optional WPA2 password) at `192.168.4.1:5480`. No external router is needed at the field, and only one host device can connect at a time.
  - **Join Wi-Fi Network**: `H1` connects to an existing `2.4 GHz` Wi-Fi router (`UDP :5480`, single-host claim lock). Your phone, tablet, or computer stays on the same Wi-Fi network and keeps internet access for MultiGP and AI Assistant.

  Open **Network**, select **`SlapRF (Wi-Fi)`**, and click **Connect** (or click **Discover** to scan for Wi-Fi Hubs on your local network). Optional wireless Spokes (`T1` to `T6`) pair automatically with `H1` using the standard Spoke firmware.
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

| Aspect | Bluetooth Hub | Wi-Fi Hub | USB Hub | PoE Bridge + USB Hub |
| :--- | :--- | :--- | :--- | :--- |
| Flasher Selection | `Hub -> Bluetooth` | `Hub -> Create Hotspot` or `Join Wi-Fi Network` | `Hub -> USB cable` | `PoE Bridge` + `Hub -> USB cable` |
| Host Connection | Wireless Bluetooth LE | `2.4 GHz` Wi-Fi Hotspot or LAN (`UDP :5480`) | USB-C data cable | `100 Mbps` PoE Ethernet (`TCP/UDP :5480`) |
| Hub `5.8 GHz` Sweep Rate | `50 Hz` (`20 ms` period, `3-4` sub-passes) | `100 Hz` (`10 ms` period, `5-6` sub-passes) | `100 Hz` (`10 ms` period) | `100 Hz` (`10 ms` period) |
| Spoke `5.8 GHz` Sweep Rate | `100 Hz` (`10 ms` period) | `100 Hz` (`10 ms` period) | `100 Hz` (`10 ms` period) | `100 Hz` (`10 ms` period) |
| Supported Boards | All 5 supported `ESP32-C5` boards | All 5 supported `ESP32-C5` boards | All 5 supported `ESP32-C5` boards | All 5 `ESP32-C5` boards + PoE Bridge |
| Hub Power Source | LiPo + `5 V` BEC (or power bank) | LiPo + `5 V` BEC (or power bank) | Host phone or computer USB port | `802.3af` PoE switch or injector |
| Typical Placement | Start / Finish gate | Start / Finish gate (`10-15 m`, whip antenna) | Pilot bench (or Start / Finish via cable) | Up to `100 m` away at Start / Finish |
| Wireless Spokes | Up to 5 Spokes + Hub (6 gates) | Up to 6 Spokes + Hub (7 gates) | Up to 6 Spokes + Hub (7 gates) | Up to 6 Spokes + Hub (7 gates) |
| Host Internet Access | Stays connected over Wi-Fi or cellular | Stays online via `Join Wi-Fi Network` (or Ethernet/cellular on Hotspot) | Stays connected over Wi-Fi or Ethernet | Stays connected over Wi-Fi or LAN |
| Transport Latency | `15-20 ms` BLE interval | `8-20 ms` Wi-Fi UDP (`100-200 ms` if OS Wi-Fi power-save is active) | `< 0.2 ms` USB | `< 0.5 ms` wired LAN |

### Bluetooth vs. Wi-Fi: Sensing and Radio Differences

Every `ESP32-C5` board shares a single RF synthesizer between `5.8 GHz` VTX sensing and `2.4 GHz` wireless communication. While the timer measures `5.8 GHz` channels, it cannot transmit or receive on `2.4 GHz`. That hardware constraint produces the key tradeoff between the two wireless Hub modes:

- **Radio Clock Ownership (`100 Hz` on Wi-Fi vs. `50 Hz` on Bluetooth)**:
  - In **Wi-Fi** mode (**Create Hotspot** or **Join Wi-Fi Network**), Hub `H1` aligns all `2.4 GHz` Spoke `ESP-NOW` slots onto its active `2.4 GHz` Wi-Fi channel inside a single `2.4 ms` window (`7.3 to 9.7 ms`), sweeps `5.8 GHz` during both halves of every `20 ms` superframe (`0 to 7.0 ms` and `10.0 to 17.0 ms` = **`100 Hz`**), and transmits `UDP` telemetry in a `1.9 ms` window (`17.0 to 18.9 ms`). Inside each `7.0 ms` sweep, `H1` sorts active channels by frequency in ping-pong order to complete `5 to 6` sub-passes (`500 to 600 Hz` inner RF hop rate).
  - In **Bluetooth** mode, the phone or computer acts as the BLE Central master clock. Because Apple CoreBluetooth (`iOS` and `macOS`) enforces `15 ms` BLE connection intervals that drift across a `10 ms` grid, `H1` holds a quiet `2.4 GHz` window (`10.0 to 18.5 ms`) every `20 ms` superframe so it never drops BLE polls. As a result, `H1` sweeps its own gate at **`50 Hz`** while paired wireless Spokes still sweep split gates at **`100 Hz`**.
- **Throughput and Range**:
  - **Wi-Fi** carries `3x` sliding-window replay frames (`6` sweeps per Spoke frame) over `802.11` `UDP` with high airtime headroom at `10 to 15 m` when paired with a dual-band whip antenna (`SMA-ANT`).
  - **Bluetooth** uses link-layer-acknowledged GATT notifications (`15 to 20 ms` intervals) with zero OS network switching, keeping your phone or single-Wi-Fi laptop online for MultiGP sync or cloud tools.
- **Universal Spoke Firmware**:
  - All Spokes (`T1` through `T6`) run the same protocol-v4 Spoke firmware and pair with **USB**, **PoE Bridge**, **Bluetooth**, and **Wi-Fi** Hubs without reflashing when you switch Hub transport modes.

> [!TIP]
> Use **Bluetooth Mode** on phones, tablets, and single-Wi-Fi laptops when you want 1-click pairing with cellular or `5 GHz` Wi-Fi internet active. Use **Wi-Fi Mode** with an external whip antenna when you want wireless **`100 Hz`** sensing directly at a high-speed Start / Finish gate (**Create Hotspot** for open fields with no router, or **Join Wi-Fi Network** when a `2.4 GHz` router is available). For fixed race setups where wired power and lowest latency matter most, use a **USB Hub** or a **PoE Bridge**.
