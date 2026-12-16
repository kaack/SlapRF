---
title: Radio Sweeps
description: "How each ESP32-C5 timer time-shares its single radio across 20 ms cycles and oversamples 5.8 GHz VTX channels on-chip."
weight: 3
---

Each `ESP32-C5` board has one radio shared between `5.8 GHz` drone detection and `2.4 GHz` wireless communication. Because the radio cannot measure `5.8 GHz` video channels and talk on `2.4 GHz` at the exact same instant, it divides time into `20 ms` cycles and oversamples each `7 ms` sensing window on-chip before packing readings for the SlapRF app.

## How the Radio Splits Each `20 ms` Cycle

Hover across the `20 ms` timeline below or filter by connection mode (`USB`, `Wi-Fi`, or `Bluetooth`) to compare how each Hub schedules `5.8 GHz` sensing against `2.4 GHz` wireless links:

{{< radio-schedule-chart title="One Radio Taking Turns: 20 ms Cycle" >}}

- **USB & PoE (`100 Hz`)**: App data travels over the USB-C or Ethernet cable (`0 ms` of radio time). The Hub still switches to `2.4 GHz` during the `3 ms` Spoke window (and `17 to 20 ms` join window) to sync and receive wireless Spoke split gates, leaving two `7 ms` `5.8 GHz` sweeps per `20 ms` (`100` sweeps per second).
- **Wi-Fi (`100 Hz`)**: Tucks its `2 ms` Wi-Fi burst to the app into that second `17 to 20 ms` gap without touching either `7 ms` `5.8 GHz` sweep, matching USB's full `100` sweeps per second wirelessly.
- **Bluetooth (`50 Hz`)**: Your phone or computer controls when Bluetooth polls arrive, so the timer listens on `2.4 GHz` longer (`8.5 ms`) to catch them. That leaves time for **one** `7 ms` `5.8 GHz` sweep in each `20 ms` cycle (`50` sweeps per second), while wireless Spokes at split gates still run two sweeps per `20 ms` (`100 Hz`).
- **Same Spoke protocol everywhere**: All Spokes (`T1` to `T6`) run the same protocol and pair with any Hub (Bluetooth, Wi-Fi, USB, or PoE) without reflashing.

## Inside Each `7 ms` Sweep (On-Chip Oversampling)

Every timer sends one compact packet to the SlapRF app every `20 ms` (`50` packets per second). USB, Wi-Fi, PoE, and Spoke timers pack **two** `7 ms` sweeps into each `20 ms` packet (`100 Hz`), while a Bluetooth Hub packs **one** `7 ms` sweep per `20 ms` packet (`50 Hz`).

Even a single `7 ms` sweep is far more than one instant snapshot. During each `7 ms` `5.8 GHz` window, the `ESP32-C5` hops across active channels as fast as its analog tuner allows and filters each visit on-chip:

1. **`5 to 6` visits spread across the `7 ms` window**: Retuning the analog `5.8 GHz` synthesizer from one pilot's frequency to the next takes `~68 us`. Across an active heat, the radio sweeps back and forth `5 to 6` times per `7 ms` window (spaced at least `0.8 ms` apart) so brief digital VTX packet bursts are caught across the whole window.
2. **Short `3.2 to 12.8 us` waveform burst per visit**: A single `12.5 ns` ADC sample cannot distinguish your pilot from another quad transmitting on an adjacent Raceband channel `37 MHz` away. Once tuned, each visit captures a contiguous `256` to `1,024`-sample (`3.2` to `12.8 us`) `80 MS/s` waveform slice and runs an on-chip frequency filter (DFT) that isolates only that pilot's `~10 MHz` video signal.
3. **Outlier trim and `1-byte` (`0.5 dB`) packing**: The timer sorts the `5 to 6` visit readings on-chip, drops the highest and lowest outliers (removing hop transients or video sync dips), averages the middle visits, and packs each pilot's power into **`1 byte` (`0.5 dB` steps)**. Up to `6` sweeps ride together in one `62-byte` `20 ms` wireless packet so link airtime stays low without losing timing accuracy.

| Pilots | Samples / Visit | Visits / `7 ms` | Total Samples / Pilot |
| :---: | :---: | :---: | :---: |
| `1` | `1,024` | `5 to 6` | `5,120 to 6,144` |
| `2 to 4` | `512` | `5` | `2,560` |
| `5 to 8` | `256` | `5` | `1,280` |

Once those packed readings arrive at your phone or computer, see [Signal Filtering & Callouts](../signal-filtering/) for how the SlapRF app removes smoothing delay and triggers voice callouts.
