---
title: Results & Methodology
description: "Published 120 FPS optical verification results, lap-error math, and reproducible single-pilot testing protocol for SlapRF 5.8 GHz gate timers."
weight: 1
aliases:
  - /hardware/timing-accuracy/
---

SlapRF pairs with **SlapRF GateCam** (`slaprf-gatecam.apk`), a companion `120 FPS` Android high-speed camera verifier, to benchmark `5.8 GHz` RF lap timing against optical gate-plane video. Each test run exports a self-contained `gatecam-verification.zip` archive signed with `SHA256SUMS` so anyone who questions the timer's accuracy can inspect our raw camera frames and `50 Hz` RSSI traces or run the same single-pilot test on their own gate.

## Published Verification Results

{{< benchmark-results >}}

- **Interactive Evidence Browser**: [Open GateCam Inspector](/docs/timing-accuracy/gatecam-inspector/) to scrub `120 FPS` crossing frames, inspect `50 Hz` RSSI curves, or open any local `gatecam-verification.zip` file.

## Why Lap Delta Is the Primary Accuracy Metric

A timing verification run uses **one pilot flying consecutive laps** through the Start/Finish gate while a tripod phone records edge-on across the gate plane.

An RF gate timer records when the drone's `5.8 GHz` video transmitter peak crosses the Start/Finish antenna plane (`t_RF`). The camera records when the airframe crosses the aligned Gate Plane Line (`t_Cam`). Each single crossing includes a constant geometric offset (`b_geom`) if the camera sightline sits a few centimeters ahead of or behind the RF lobe center:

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
| **Lap Jitter (`1 SD`)** | `SD(Lap_RF - Lap_Cam)` | Pass-to-pass timing repeatability across consecutive laps (`1 frame = 8.33 ms` at `120 FPS`). |
| **Gate Bias** | `t_RF - t_Cam` | Single-crossing offset (`ms` and `cm`) between the `5.8 GHz` peak timestamp and the optical gate line. |
| **Speed vs. Bias** | Gate Bias grouped by pass hold time | Checks whether fast passes (`< 130 ms` hold) shift the RF crossing relative to slow passes (`> 250 ms` hold). |

## How GateCam Measures Optical Ground Truth

GateCam runs an isolated Go verification server (`:18095`) alongside native Android `Camera2` and `OpenCV` (`4.12.0`) JNI capture:

1. **Hardware Monotonic Frame Timestamps**: GateCam reads `CaptureResult.SENSOR_TIMESTAMP` anchored to `CLOCK_MONOTONIC` (`8.33 ms` per frame at `120 FPS`) and locks manual focus at the gate hyperfocal distance (`~2.8 m`) so passing drones never trigger autofocus hunting.
2. **Rolling-Shutter Row Compensation**: CMOS phone sensors read rows sequentially from top to bottom over `5-10 ms` (`SENSOR_ROLLING_SHUTTER_SKEW`). GateCam measures the drone's normalized sensor row (`y_row` in `0..1`) at each detection and adds the row readout offset plus half of `SENSOR_EXPOSURE_TIME` before solving the crossing:
   ```text
   t_frame = t_sensorStart + (y_row * t_skew) + (0.5 * t_exposure) + clockOffset
   ```
3. **Cristian Minimum-RTT Clock Lock**: GateCam polls SlapRF's `GET /v1/status?lite=1` every `5 s` using `7` back-to-back probes and selects the sample with the lowest round-trip time (`RTT_min`). This bounds clock synchronization error to `+/- RTT_min / 2` (`~0.2 ms` on same-phone loopback, `< 1.5 ms` over local Wi-Fi).
4. **Sub-Frame Zero-Crossing Solver**: When SlapRF emits a Start/Finish `crossing` event on `/v1/ws/stream`, GateCam slices a `+/-450 ms` lookback burst from its `Camera2` ring buffer, segments forward-moving motion tracks (`MOG2` / `KNN` + optical flow) inside the gate corridor, and interpolates `d(t) = 0` across the two frames straddling the Gate Plane Line.

## Reproducing the Test on Your Own Gate

Anyone can run an independent single-pilot verification session with an Android phone that supports `120 FPS` `Camera2` capture:

1. **Install GateCam**: Download `slaprf-gatecam.apk` from [GitHub Releases](https://github.com/kaack/SlapRF/releases) and install it on an Android phone.
2. **Position the Tripod**: Set the phone on a rigid tripod `3-5 m` to the side of the Start/Finish gate, looking edge-on through both gate posts so the gate arch forms a single vertical plane.
3. **Connect to SlapRF**: Open **SlapRF GateCam**. If SlapRF runs on the same Android phone, GateCam locks onto `http://127.0.0.1:18090` automatically. If SlapRF runs on a MacBook, iPad, or laptop on the same Wi-Fi LAN, enter `http://<host-ip>:8090` in the **Link** tab and confirm `Clock Locked` turns green.
4. **Align and Lock the Gate Line**: Drag the two endpoints (`P1`, `P2`) onto the front edge of the Start/Finish gate posts, set the forward flight arrow, select `120 FPS` and `1/1000 s` or `1/2000 s` shutter in sunlit outdoor conditions, and tap **Lock Gate**.
5. **Fly a Solo Lap Pack**: Arm Practice mode in SlapRF and fly `10+` consecutive laps with a single quad across slow, cruising, and full-throttle gate entries. GateCam saves the crossing thumbnail and `+/-3` bracketing `120 FPS` frames to flash storage on every pass.
6. **Export and Inspect**: Open the **Accuracy** tab and tap **ZIP** to save `gatecam-verification.zip`. Open [GateCam Inspector](/docs/timing-accuracy/gatecam-inspector/) and drop the `.zip` onto the page, or verify its cryptographic digest manifest from a terminal:
   ```bash
   unzip gatecam-verification.zip -d audit-run
   cd audit-run && sha256sum -c SHA256SUMS
   ```
