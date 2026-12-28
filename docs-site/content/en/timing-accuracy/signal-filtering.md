---
title: Signal Filtering & Callouts
description: "How SlapRF turns noisy 5.8 GHz VTX signals into accurate lap times and fast voice callouts."
weight: 4
---

A `5.8 GHz` video signal rarely looks like a smooth curve when a quad flies through a gate:

- **Packet bursts**: Digital systems (such as DJI in Race Mode) send rapid bursts of packets with deep drops in between rather than a steady signal.
- **Reflection dips**: Ground, walls, and metal structures bounce radio waves, creating sudden signal dips right inside the gate opening.
- **High-speed passes**: At `90+ mph`, a race quad spends less than a tenth of a second at peak signal strength.

Switch between those three flight conditions below, turn individual steps on or off, or click **Expand** for a larger view:

{{< dsp-filter-chart title="How SlapRF Times a Gate Pass" >}}

## How the App Finds the Exact Crossing Time

Once the timer's pre-cleaned `100 Hz` or `50 Hz` [Radio Sweeps & TDMA](../radio-sweeps/) readings arrive at your phone or computer, SlapRF's **DSP** detector (`Enter` and `Exit` thresholds) locks onto the gate center in three steps:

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
