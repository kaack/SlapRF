---
title: Results & Methodology
description: "Published 240 FPS optical verification results and physical test methodology for SlapRF 5.8 GHz gate timers."
weight: 1
aliases:
  - /hardware/timing-accuracy/
---

This page shows how SlapRF timing accuracy is verified. The Android app includes an optional **GateCam** mode that uses your phone's built-in `240 FPS` slow-motion camera to capture visual gate crossings alongside `5.8 GHz` RF crossings and compare them against each other.

{{< themed-image light="/images/gatecam-setup.jpg" dark="/images/gatecam-setup-dark.jpg" alt="GateCam 240 FPS Optical Verification Setup" >}}

## Published Verification Results

{{< benchmark-results >}}

Open [GateCam Inspector](/docs/timing-accuracy/gatecam-inspector/) to play back the `240 FPS` crossing clips and synchronized `5.8 GHz` RSSI curves for each pass, or browse the raw benchmark files on [Hugging Face](https://huggingface.co/datasets/kaack/slaprf-gatecam-benchmarks).

## Methodology

On any single pass <var>k</var>, the difference between the RF peak timestamp (<span class="doc-math-inline"><var>t</var><sub>RF</sub></span>) and the camera crossing timestamp (<span class="doc-math-inline"><var>t</var><sub>Cam</sub></span>) combines three terms: any constant clock offset (<span class="doc-math-inline"><var>b</var><sub>clock</sub></span>), any static alignment offset between the camera sightline and the antenna's RF lobe center (<span class="doc-math-inline"><var>b</var><sub>geom</sub></span>), and the random pass-to-pass timing jitter on that pass (<span class="doc-math-inline"><var>jitter</var>[<var>k</var>]</span>):

<div class="doc-math-block not-prose">
  <span class="doc-math-expr"><var>t</var><sub>RF</sub>[<var>k</var>] &minus; <var>t</var><sub>Cam</sub>[<var>k</var>] = <var>b</var><sub>clock</sub> + <var>b</var><sub>geom</sub> + <var>jitter</var>[<var>k</var>]</span>
  <span class="doc-math-tag">Single-crossing offset</span>
</div>

When one pilot flies consecutive passes <var>k</var> &minus; 1 and <var>k</var> through the same Start/Finish gate, both constant offsets (<span class="doc-math-inline"><var>b</var><sub>clock</sub></span> and <span class="doc-math-inline"><var>b</var><sub>geom</sub></span>) cancel out, leaving only the pass-to-pass jitter:

<div class="doc-math-block not-prose">
  <span class="doc-math-expr">&Delta;<var>Lap</var>[<var>k</var>] = <var>Lap</var><sub>RF</sub>[<var>k</var>] &minus; <var>Lap</var><sub>Cam</sub>[<var>k</var>] = <var>jitter</var>[<var>k</var>] &minus; <var>jitter</var>[<var>k</var> &minus; 1]</span>
  <span class="doc-math-tag">Lap-error cancellation</span>
</div>

| Metric | Formula | What It Measures |
| :--- | :--- | :--- |
| **Lap Error** | <span class="doc-math-inline"><var>Lap</var><sub>RF</sub> &minus; <var>Lap</var><sub>Cam</sub></span> | True lap-duration accuracy (`ms`), independent of static tripod alignment or constant clock offset. |
| **Lap Jitter (`1 SD`)** | <span class="doc-math-inline">SD(<var>Lap</var><sub>RF</sub> &minus; <var>Lap</var><sub>Cam</sub>)</span> | Pass-to-pass timing repeatability across consecutive laps (`1 frame = 4.17 ms` at `240 FPS`). |
| **Gate Crossing Bias** | <span class="doc-math-inline"><var>t</var><sub>RF</sub> &minus; <var>t</var><sub>Cam</sub></span> | Single-crossing offset (`ms`) between the `5.8 GHz` crossing timestamp and the optical gate line. |
