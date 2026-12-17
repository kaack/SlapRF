---
title: Radio Sweeps & TDMA
description: "How each ESP32-C5 timer shares its single radio across 20 ms cycles, coordinates Spokes with TDMA, and oversamples 5.8 GHz VTX channels on-chip."
weight: 3
---

Each `ESP32-C5` board has one radio shared between `5.8 GHz` drone detection and `2.4 GHz` wireless communication. Because the radio cannot measure `5.8 GHz` video channels and talk on `2.4 GHz` at the exact same instant, all timers on the track follow a shared `20 ms` schedule and oversample each `7 ms` sensing window on-chip before packing readings for the SlapRF app.

## How the Radio Splits Each `20 ms` Cycle

Select your connection mode below to see how the Hub timer divides each `20 ms` cycle between `5.8 GHz` drone sweeps and `2.4 GHz` links:

{{< tabs >}}
  {{< tab name="Bluetooth Mode" >}}
  {{< radio-schedule-chart mode="ble" title="Bluetooth Mode: 20 ms Radio Cycle" >}}

  - **`0.0 to 7.0 ms` (`5.8 GHz` Sensing)**: Shuts off the `2.4 GHz` transmitter and sweeps active pilot channels on `5.8 GHz` (`50` sweeps/s).
  - **`7.0 to 10.0 ms` (`2.4 GHz` Spokes)**: Switches to `2.4 GHz` to send the sync beacon and collect `100 Hz` readings from paired Spokes (`T1` to `T6`).
  - **`10.0 to 20.0 ms` (`2.4 GHz` Bluetooth & Guard)**: Listens on `2.4 GHz` for `8.5 ms` for Bluetooth LE polls, leaving `1.5 ms` for Spoke joins and retuning.

  > [!TIP]
  > When `0` wireless Spokes are paired, the Hub skips the `7.0 to 9.6 ms` Spoke TDMA slots and expands `5.8 GHz` sensing to **`48%` duty** (`9.6 ms` per `20 ms` cycle, `7 to 8` visits/sweep) while keeping `10.4 ms` continuous on `2.4 GHz` for phone BLE polls and automatic Spoke `JOIN` discovery.
  {{< /tab >}}
  {{< tab name="Wi-Fi Mode" >}}
  {{< radio-schedule-chart mode="wifi" title="Wi-Fi Mode: 20 ms Radio Cycle" >}}

  - **`0.0 to 7.0 ms` & `10.0 to 17.0 ms` (`5.8 GHz` Sensing)**: Runs two `7 ms` `5.8 GHz` sweeps per cycle (`100` sweeps/s) and packs both into one `20 ms` UDP packet.
  - **`7.0 to 10.0 ms` (`2.4 GHz` Spokes)**: Switches to `2.4 GHz` to send the sync beacon and collect `100 Hz` readings from paired Spokes (`T1` to `T6`).
  - **`17.0 to 20.0 ms` (`2.4 GHz` Wi-Fi & Guard)**: Sends a `2.0 ms` Wi-Fi burst to the app (Hotspot or Network), leaving `1.0 ms` for Spoke joins and retuning.

  > [!TIP]
  > When `0` wireless Spokes are paired, the Hub skips idle Spoke TDMA slots and expands `5.8 GHz` sensing to **`83%` duty** (`8.6 ms + 8.0 ms = 16.6 ms` per `20 ms` cycle, `7` visits/sweep, `700 Hz` hop rate) while keeping `1.4 ms` for Spoke `JOIN` discovery and `2.0 ms` for the Wi-Fi UDP packet.
  {{< /tab >}}
  {{< tab name="USB Mode" >}}
  {{< radio-schedule-chart mode="usb" title="USB Mode: 20 ms Radio Cycle" >}}

  - **`0.0 to 7.0 ms` & `10.0 to 17.0 ms` (`5.8 GHz` Sensing)**: Runs two `7 ms` `5.8 GHz` sweeps per cycle (`100` sweeps/s) and streams directly over USB-C (`0 ms` of `2.4 GHz` app airtime).
  - **`7.0 to 10.0 ms` (`2.4 GHz` Spokes)**: Switches to `2.4 GHz` to send the sync beacon and collect `100 Hz` readings from paired Spokes (`T1` to `T6`).
  - **`17.0 to 20.0 ms` (`2.4 GHz` Spoke Join & Guard)**: Keeps `2.4 GHz` open for `3.0 ms` to accept newly powered Spokes and send LED identify commands.

  > [!TIP]
  > When `0` wireless Spokes are paired on any USB Hub board, the timer skips idle `2.4 GHz` Spoke slots and expands `5.8 GHz` sensing to **`90%` duty** (`8.6 ms + 9.4 ms = 18.0 ms` per `20 ms` cycle, `7 to 8` visits/sweep, `800 Hz` hop rate). When a wireless Spoke powers on and joins, `H1` automatically returns to the `3.0 ms` TDMA schedule.
  {{< /tab >}}
  {{< tab name="Ethernet Mode" >}}
  {{< radio-schedule-chart mode="eth" title="Ethernet Mode: 20 ms Radio Cycle" >}}

  - **`0.0 to 7.0 ms` & `10.0 to 17.0 ms` (`5.8 GHz` Sensing)**: The onboard `ESP32-C5` coprocessor runs two `7 ms` `5.8 GHz` sweeps per cycle (`100` sweeps/s) and streams frames over internal UART to the `ESP32-P4` `100 Mbps` Ethernet port (`0 ms` of `2.4 GHz` app airtime).
  - **`7.0 to 10.0 ms` (`2.4 GHz` Spokes)**: Switches to `2.4 GHz` to send the sync beacon and collect `100 Hz` readings from paired Spokes (`T1` to `T6`).
  - **`17.0 to 20.0 ms` (`2.4 GHz` Spoke Join & Guard)**: Keeps `2.4 GHz` open for `3.0 ms` to accept newly powered Spokes and send LED identify commands.

  > [!TIP]
  > When `0` wireless Spokes are paired on the **Waveshare `ESP32-P4-NANO-WIFI6-DB`**, the dedicated `ESP32-C5` coprocessor skips idle `2.4 GHz` Spoke slots and expands `5.8 GHz` sensing to **`90%` duty** (`18.0 ms` per `20 ms` cycle, `600-800 Hz` channel hop rate). When a wireless Spoke powers on and joins, `H1` automatically returns to the `3.0 ms` TDMA schedule.
  {{< /tab >}}
{{< /tabs >}}

## Spoke Time-Division (TDMA)

On a multi-gate track, up to `7` timers (`H1` plus `T1` through `T6`) share one `2.4 GHz` channel. If Spokes transmitted at random moments, their packets would collide in mid-air, trigger Wi-Fi retries, and spray `2.4 GHz` radio energy while nearby gates were trying to measure `5.8 GHz` drones.

SlapRF avoids collisions with **TDMA (Time-Division Multiple Access)**. Every `20 ms`, all `7` timers leave `2.4 GHz` together to measure `5.8 GHz` in radio silence, then return to `2.4 GHz` together at `7.0 ms` and speak in fixed microsecond turns:

{{< tdma-slot-chart title="Zoomed In: 3.0 ms Spoke TDMA Window (7.0 to 10.0 ms)" >}}

1. **Hub sync beacon (`7.0 to 7.3 ms`, `300 us`)**: Right as Sweep #1 ends at `7.0 ms`, `H1` broadcasts a `27-byte` sync beacon containing the active `8-pilot` `5.8 GHz` frequency list and per-Spoke RF gain settings. Every Spoke locks its local microsecond clock to the arrival of that beacon (`t_cycle = t_beacon - 7000 us`), keeping all `7` timers synchronized without GPS or wires.
2. **Dedicated `400 us` Spoke turns (`7.3 to 9.7 ms`)**: When a Spoke pairs, `H1` assigns it one of six fixed `400 us` slots (`T1` at `7.3 ms` through `T6` at `9.3 ms`). At `6 Mbps` OFDM, a Spoke's `62-byte` packet takes `~160 us` on air, leaving `~240 us` of silent guard buffer before the next Spoke transmits.
3. **3x sliding-window packet redundancy**: Although each Spoke transmits once every `20 ms` (`2` new `100 Hz` sweeps), its `62-byte` packet carries its **last `6` sweeps (`60 ms` of history)**. Every `10 ms` reading rides in `3` consecutive packets, so even two dropped wireless packets in a row lose zero split-gate samples.
4. **Separate Join window (`19.0 to 19.5 ms`)**: Newly powered Spokes send `JOIN` requests in staggered `80 us` slots near the end of the `20 ms` cycle, keeping discovery traffic completely outside the `7.3 to 9.7 ms` live data slots.

## Inside Each `7 ms` Sweep (On-Chip Oversampling)

Every timer sends one compact packet to the SlapRF app every `20 ms` (`50` packets per second). USB, Ethernet, Wi-Fi, and Spoke timers pack **two** `7 ms` sweeps into each `20 ms` packet (`100 Hz`), while a Bluetooth Hub packs **one** `7 ms` sweep per `20 ms` packet (`50 Hz`).

Even a single `7 ms` sweep is far more than one instant snapshot. Click **Play** below (or pause and click any visit block) to watch the `ESP32-C5` ping-pong across a `4-pilot` heat (`R1`, `R3`, `R6`, `R8`), collect `512` samples on each visit, and trim outliers before packing `1 byte` per pilot:

{{< sweep-pingpong-chart title="4-Pilot Heat: Inside One 7.0 ms 5.8 GHz Sweep" >}}

During each `7 ms` `5.8 GHz` window, the radio runs three steps on-chip:

1. **`5 to 6` visits spread across the `7 ms` window**: Retuning the analog `5.8 GHz` synthesizer from one pilot's frequency to the next takes `~68 us`. Across an active heat, the radio sweeps back and forth `5 to 6` times per `7 ms` window (spaced at least `0.8 ms` apart) so brief digital VTX packet bursts are caught across the whole window.
2. **Short `3.2 to 12.8 us` waveform burst per visit**: A single `12.5 ns` ADC sample cannot distinguish your pilot from another quad transmitting on an adjacent Raceband channel `37 MHz` away. Once tuned, each visit captures a contiguous `256` to `1,024`-sample (`3.2` to `12.8 us`) `80 MS/s` waveform slice and runs an on-chip frequency filter (DFT) that isolates only that pilot's `~10 MHz` video signal.
3. **Outlier trim and `1-byte` (`0.5 dB`) packing**: The timer sorts the `5 to 6` visit readings on-chip, drops the highest and lowest outliers (removing hop transients or video sync dips), averages the middle visits, and packs each pilot's power into **`1 byte` (`0.5 dB` steps)**. Up to `6` sweeps ride together in one `62-byte` `20 ms` wireless packet so link airtime stays low without losing timing accuracy.

| Pilots | Samples / Visit | Visits / `7 ms` | Total Samples / Pilot |
| :---: | :---: | :---: | :---: |
| `1` | `1,024` | `5 to 6` | `5,120 to 6,144` |
| `2 to 4` | `512` | `5` | `2,560` |
| `5 to 8` | `256` | `5` | `1,280` |

Once those packed readings arrive at your phone or computer, see [Signal Filtering & Callouts](../signal-filtering/) for how the SlapRF app removes smoothing delay and triggers voice callouts.
