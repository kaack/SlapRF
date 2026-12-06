---
title: Results & Methodology
description: "Published 240 FPS optical verification results and physical test methodology for SlapRF 5.8 GHz gate timers."
weight: 1
aliases:
  - /hardware/timing-accuracy/
---

SlapRF verifies `5.8 GHz` RF lap timing against `240 FPS` high-speed gate-plane video during live flight sessions. Each pass compares the timer's RF crossing timestamp against the camera frame where the drone crosses the physical Start/Finish gate plane.

## Published Verification Results

{{< benchmark-results >}}

Open [GateCam Inspector](/docs/timing-accuracy/gatecam-inspector/) to play back the `240 FPS` crossing clips and synchronized `5.8 GHz` RSSI curves for each pass, or browse the raw benchmark files on [Hugging Face](https://huggingface.co/datasets/kaack/slaprf-gatecam-benchmarks).

## Methodology

{{< themed-image light="/images/gatecam-setup.jpg" dark="/images/gatecam-setup-dark.jpg" alt="GateCam 240 FPS Optical Verification Setup" >}}

Each benchmark session uses one pilot flying consecutive laps through a square Start/Finish gate while a high-speed camera records the gate plane from the side:

1. **Under-Gate RF Timer**: The SlapRF timer sits on the ground centered directly beneath the square Start/Finish gate. It samples the passing drone's `5.8 GHz` video transmitter at `50 Hz` and refines each peak crossing timestamp (<span class="doc-math-inline"><var>t</var><sub>RF</sub></span>).
2. **Side-View `240 FPS` Camera**: An Android phone sits on a rigid tripod `1-4 m` to the side of the gate, aimed edge-on across the gate posts so the gate plane forms a single vertical reference line (<span class="doc-math-inline"><var>t</var><sub>Cam</sub></span>). The camera records at `240 FPS` (`4.17 ms` per frame) with locked manual focus.
3. **Direct USB Clock Lock**: A USB-C cable connects the SlapRF timer directly to the phone. Both the RF timing engine and the `Camera2` hardware sensor timestamps (`SENSOR_TIMESTAMP`) share the same monotonic device clock (`< 0.01 ms` sync offset) without wireless transport jitter.
4. **Sub-Frame Optical Crossing**: OpenCV tracks the drone horizontally across the vertical Gate Plane Line, compensates each detection for CMOS rolling-shutter row readout (`SENSOR_ROLLING_SHUTTER_SKEW`) plus half of `SENSOR_EXPOSURE_TIME`, and interpolates the zero-crossing between the two straddling frames:
   <div class="doc-math-block not-prose">
     <span class="doc-math-expr"><var>t</var><sub>frame</sub> = <var>t</var><sub>sensor</sub> + (<var>y</var><sub>row</sub> &middot; <var>t</var><sub>skew</sub>) + 0.5 &middot; <var>t</var><sub>exposure</sub> + <var>b</var><sub>clock</sub></span>
     <span class="doc-math-tag">Rolling-shutter compensation</span>
   </div>

### Why Lap Error Cancels Alignment Offset

On any single pass <var>k</var>, the difference between the RF peak timestamp (<span class="doc-math-inline"><var>t</var><sub>RF</sub></span>) and the optical gate-line timestamp (<span class="doc-math-inline"><var>t</var><sub>Cam</sub></span>) includes a constant geometric offset (<span class="doc-math-inline"><var>b</var><sub>geom</sub></span>) if the camera sightline sits slightly ahead of or behind the antenna's RF lobe center:

<div class="doc-math-block not-prose">
  <span class="doc-math-expr"><var>t</var><sub>RF</sub>[<var>k</var>] &minus; <var>t</var><sub>Cam</sub>[<var>k</var>] = <var>b</var><sub>clock</sub> + <var>b</var><sub>geom</sub> + <var>e</var>[<var>k</var>]</span>
  <span class="doc-math-tag">Single-crossing offset</span>
</div>

When the pilot completes consecutive passes <var>k</var> &minus; 1 and <var>k</var> through the same Start/Finish gate, both the constant clock offset (<span class="doc-math-inline"><var>b</var><sub>clock</sub></span>) and the static tripod-to-antenna offset (<span class="doc-math-inline"><var>b</var><sub>geom</sub></span>) cancel out:

<div class="doc-math-block not-prose">
  <span class="doc-math-expr">&Delta;<var>Lap</var>[<var>k</var>] = <var>Lap</var><sub>RF</sub>[<var>k</var>] &minus; <var>Lap</var><sub>Cam</sub>[<var>k</var>] = <var>e</var>[<var>k</var>] &minus; <var>e</var>[<var>k</var> &minus; 1]</span>
  <span class="doc-math-tag">Lap-error cancellation</span>
</div>

| Metric | Formula | What It Measures |
| :--- | :--- | :--- |
| **Lap Error** | <span class="doc-math-inline"><var>Lap</var><sub>RF</sub> &minus; <var>Lap</var><sub>Cam</sub></span> | True lap-duration accuracy (`ms`), independent of static tripod alignment or constant clock offset. |
| **Lap Jitter (`1 SD`)** | <span class="doc-math-inline">SD(<var>Lap</var><sub>RF</sub> &minus; <var>Lap</var><sub>Cam</sub>)</span> | Pass-to-pass timing repeatability across consecutive laps (`1 frame = 4.17 ms` at `240 FPS`). |
| **Gate Crossing Bias** | <span class="doc-math-inline"><var>t</var><sub>RF</sub> &minus; <var>t</var><sub>Cam</sub></span> | Single-crossing offset (`ms`) between the `5.8 GHz` crossing timestamp and the optical gate line. |
