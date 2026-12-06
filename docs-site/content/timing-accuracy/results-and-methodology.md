---
title: Results & Methodology
description: "Published 240 FPS optical verification results, lap-error math, and reproducible single-pilot testing steps for SlapRF 5.8 GHz gate timers."
weight: 1
aliases:
  - /hardware/timing-accuracy/
---

SlapRF includes **GateCam**, a built-in `240 FPS` Android high-speed camera verifier (`Setup -> GateCam`) that benchmarks `5.8 GHz` RF lap timing against optical gate-plane video. Each test run exports a self-contained `.zip` archive signed with `SHA256SUMS` so anyone can inspect the raw `240 FPS` camera frames and `50 Hz` RSSI traces or run the same single-pilot test on their own gate.

## Published Verification Results

{{< benchmark-results >}}

- **Interactive Evidence Browser**: [Open GateCam Inspector](/docs/timing-accuracy/gatecam-inspector/) to scrub `240 FPS` crossing frames, inspect `50 Hz` RSSI curves, or audit any local `gatecam-verification.zip` file.
- **Public Benchmark Dataset**: Raw signed archives and tabular CSV summaries are hosted in [`kaack/slaprf-gatecam-benchmarks`](https://huggingface.co/datasets/kaack/slaprf-gatecam-benchmarks).

## Why Lap Delta Is the Primary Accuracy Metric

A timing verification run uses **one pilot flying consecutive laps** through the Start/Finish gate while a tripod phone records edge-on across the gate plane.

An RF gate timer records when the drone's `5.8 GHz` video transmitter peak crosses the Start/Finish antenna plane (`t_RF`). The camera records when the airframe crosses the aligned Gate Plane Line (`t_Cam`). Each single crossing includes a constant geometric offset (`b_geom`) if the camera sightline sits ahead of or behind the RF lobe center:

```text
t_RF[k] - t_Cam[k] = b_clock + b_geom + jitter[k]
```

When the pilot completes consecutive passes `k - 1` and `k` through the same Start/Finish gate, both the constant clock offset (`b_clock`) and the static antenna-to-camera offset (`b_geom`) cancel out:

```text
dLap[k] = Lap_RF[k] - Lap_Cam[k] = jitter[k] - jitter[k - 1]
```

GateCam reports four metrics for every solo verification pack:

| Metric | Formula | What It Measures |
| :--- | :--- | :--- |
| **Lap Error (`dLap`)** | `Lap_RF - Lap_Cam` | True lap-duration accuracy (`ms`), independent of static tripod alignment or constant clock offset. |
| **Lap Jitter (`1 SD`)** | `SD(Lap_RF - Lap_Cam)` | Pass-to-pass timing repeatability across consecutive laps (`1 frame = 4.17 ms` at `240 FPS`). |
| **Gate Bias** | `t_RF - t_Cam` | Single-crossing offset (`ms` and `cm`) between the `5.8 GHz` crossing timestamp and the optical gate line. |
| **Speed vs. Bias** | Gate Bias grouped by pass hold time | Checks whether fast passes (`< 130 ms` hold) shift the RF crossing relative to slow passes (`> 250 ms` hold). |

## How GateCam Measures Optical Ground Truth

On Android, GateCam runs directly inside the SlapRF process alongside native `Camera2`, `MediaCodec` high-speed ring capture, and `OpenCV` (`4.12.0`):

1. **Hardware Monotonic Frame Timestamps**: GateCam reads `CaptureResult.SENSOR_TIMESTAMP` (`4.17 ms` per frame at `240 FPS`, `8.33 ms` at `120 FPS`) and locks manual focus (`1 m`, `3 m`, or infinity) so passing drones never trigger autofocus hunting.
2. **Rolling-Shutter Row Compensation**: CMOS phone sensors read rows sequentially from top to bottom over `4-10 ms` (`SENSOR_ROLLING_SHUTTER_SKEW`). GateCam measures the drone's normalized sensor row (`y_row` in `0..1`) at each detection and adds the row readout offset plus half of `SENSOR_EXPOSURE_TIME` before solving the crossing:
   ```text
   t_frame = t_sensorStart + (y_row * t_skew) + (0.5 * t_exposure) + clockOffset
   ```
3. **In-Process Zero-Overhead Clock Lock**: Because the timing engine and GateCam share the same native Go process on Android, GateCam locks `eng.NowUs()` directly against the hardware camera sensor clock with `< 0.01 ms` synchronization error (and falls back to Cristian minimum-RTT polling `< 1.5 ms` if linked over Wi-Fi to an external laptop).
4. **Sub-Frame Zero-Crossing Solver**: When SlapRF emits a Start/Finish `crossing` event, GateCam decodes a high-speed H.264 lookback burst around `t_RF`, segments forward-moving motion tracks (`MOG2` / `KNN`) across the gate corridor, and interpolates `d(t) = 0` across the two frames straddling the Gate Plane Line.

## Reproducing the Test on Your Own Gate

Anyone can run an independent single-pilot verification session with the SlapRF Android app (`slaprf-android-arm64.apk`) on a phone that supports `120 FPS` or `240 FPS` `Camera2` capture:

1. **Enable GateCam**: Open **Setup** in SlapRF, turn on **GateCam**, and tap **Open GateCam**.
2. **Connect the Timer Over USB**: Plug your SlapRF Hub timer into the phone over USB OTG (`< 1.5 ms` transport floor) so single-pass Gate Bias reflects pure antenna geometry without Bluetooth LE packet transit delay.
3. **Position the Tripod**: Mount the phone on a rigid tripod `1-4 m` to the side of the Start/Finish gate, looking edge-on through both gate posts so the gate arch forms a single vertical plane.
4. **Align and Lock the Gate Line**: Drag the yellow Gate Line onto the Start/Finish gate plane, set the flight direction arrow (`Flip`), select `240` (or `120`) FPS and the matching focus preset (`1m` or `3m`), and tap **Lock**.
5. **Fly a Solo Lap Pack**: Arm Practice mode and fly consecutive laps with one quad. GateCam solves each pass automatically and plots both the optical crossing (`Cam`) and RF crossing (`RF`) on the `240 FPS` video path and `50 Hz` RSSI trace in the **Review** tab.
6. **Export and Verify**: Open the **Accuracy** tab and tap **Export Verification ZIP**. Drop the exported `.zip` onto [GateCam Inspector](/docs/timing-accuracy/gatecam-inspector/) or verify its cryptographic digest manifest from a terminal:
   ```bash
   unzip gatecam-verification.zip -d audit-run
   cd audit-run && sha256sum -c SHA256SUMS
   ```
