---
title: Signal Filtering & Callouts
description: "How SlapRF turns noisy 5.8 GHz VTX signals into accurate lap times and fast voice callouts."
weight: 3
---

A `5.8 GHz` video signal rarely looks like a smooth curve when a quad flies through a gate:

- **Packet bursts**: Digital systems (such as DJI in Race Mode) send rapid bursts of packets with deep drops in between rather than a steady signal.
- **Reflection dips**: Ground, walls, and metal structures bounce radio waves, creating sudden signal dips right inside the gate opening.
- **High-speed passes**: At `90+ mph`, a race quad spends less than a tenth of a second at peak signal strength.

Switch between those three flight conditions below, turn individual steps on or off, or click **Expand** for a larger view:

{{< dsp-filter-chart title="How SlapRF Times a Gate Pass" >}}

## On-Chip Oversampling (Inside Each `7 ms` Sweep)

`100 Hz` (every `10 ms` on USB, Wi-Fi, PoE, and Spokes) and `50 Hz` (every `20 ms` on a Bluetooth Hub) are the **report rates** streamed to the SlapRF app, not single-point measurements.

During each `7 ms` `5.8 GHz` sensing window, the `ESP32-C5` timer captures thousands of raw radio samples on-chip and packs them before transmission:

1. **`5 to 6` ping-pong visits per channel**: The radio hops across active pilot frequencies in `~68 us` steps, visiting every active channel `5 to 6` times across the `7 ms` window (`~500 Hz` sub-pass rate) so brief digital VTX bursts and analog video lines are sampled repeatedly.
2. **`80 MS/s` I/Q capture and DFT band-power filter**: Each visit captures `256` to `1,024` raw `80 MS/s` I/Q samples directly into SRAM and runs a Hann-windowed `~10 MHz` DFT to measure in-band video power while rejecting adjacent channels.
3. **Outlier trim and `1-byte` (`0.5 dB`) packing**: The timer sorts the `5 to 6` sub-pass readings on-chip, drops the highest and lowest outliers (filtering out PLL hop spikes or video sync dips), averages the middle readings, and encodes each pilot's power in **`1 byte` (`0.5 dB` steps)**. Up to `6` sweeps ride together in one `62-byte` `20 ms` wireless packet so link airtime stays low without losing timing resolution.

| Active Pilots on Track | Raw `80 MS/s` Samples / Visit | Visits per `7 ms` Sweep | Raw RF Samples / Pilot / Sweep | Packed Size Sent to App |
| :--- | :--- | :--- | :--- | :--- |
| `1` pilot | `1,024` I/Q samples | `5-6` passes | `5,120-6,144` raw samples | `1 byte` (`0.5 dB` step) |
| `2-4` pilots (standard heat) | `512` I/Q samples | `5` passes | `2,560` raw samples | `1 byte` (`0.5 dB` step) |
| `5-8` pilots | `256` I/Q samples | `5` passes | `1,280` raw samples | `1 byte` (`0.5 dB` step) |

## How the App Finds the Exact Crossing Time

Once those pre-cleaned `100 Hz` (`50 Hz` on Bluetooth) readings arrive at your phone or computer, SlapRF's **DSP** detector (`Enter` and `Exit` thresholds) locks onto the gate center in three steps:

### 1. Ignore Stray Radio Blips (`Spike Filter`)

A stray Wi-Fi or Bluetooth blip can briefly spike a receiver for a single `10 ms` reading while your quad is across the field. The **Spike Filter** checks a short `70 ms` window of readings and throws out isolated one-sample blips before they can false-trigger the gate.

### 2. Rise Fast, Glide Slow (`Gate Envelope`)

Normal smoothing averages rising and falling signals at the same speed, which either reacts too slowly to fast passes or drops out between digital VTX bursts. SlapRF uses two different speeds instead:

- **Fast on the way up (`14 ms`)**: As soon as real VTX packets arrive, the curve jumps straight up to catch brief bursts and `90+ mph` passes at full strength.
- **Slow on the way down (`85 ms`)**: When the signal dips between packet bursts or hits a reflection dead spot inside the gate, the curve glides smoothly across the dip instead of dropping below `Exit` and splitting one pass into two laps.
- **Early pass confirmation**: Waiting for your signal to fade all the way below `Exit` as you fly away can take half a second or more. Instead, as soon as the signal peaks and drops clearly for `~140 ms`, SlapRF locks in the pass right away and puts the gate in a brief **Cooldown** until you fly below `Exit`.

### 3. Remove Smoothing Delay (`Zero-Lag Peak`)

Any live smoothing curve lags slightly behind real life because it averages new readings with older ones behind it. If SlapRF used the live orange curve's peak directly, your recorded timestamp would be slightly late.

Once your pass is confirmed (`~140 ms` past the gate), that `~300 ms` slice of readings is already saved in memory. SlapRF smooths that saved slice **once forward in time, and then once backward in time**:

- Smoothing **forward** shifts the peak slightly late.
- Smoothing **backward** pulls the peak back by the exact same amount.

The two shifts cancel out to `0 ms` (**Zero-Lag Peak**, the green dashed curve), placing your lap time right on the center of the gate.

## Why Voice Callouts Sound Immediate

SlapRF splits gate audio into two parts so you get instant feedback without false callouts when flying past a nearby gate:

- **Live Gate Beep**: Optional gate beeps (**`Enter`**, **`Peak`**, or **`Exit`**) run directly on the live signal so you hear a tone the instant you hit the gate.
- **Pre-Loaded Voice Clips**: Generating text-to-speech audio on the fly adds noticeable lag after you cross the finish line. Instead, before you take off, SlapRF pre-generates audio clips in memory for every active pilot's name and every number from `0` to `99`. The moment your pass confirms (`~140 ms` past the gate), it snaps `"Vanover"` and `"14.08"` together with zero speech-generation wait.
- **Speaker Keep-Awake**: Bluetooth speakers and PA amps often go to sleep during quiet stretches and cut off the start of a pilot's name. While the announcer is on, SlapRF sends an inaudible background signal that keeps the speaker awake between laps.
