---
title: Timing Accuracy & GateCam
description: "Verify SlapRF 5.8 GHz lap-time accuracy against 120 FPS Camera2 optical crossings using SlapRF GateCam and tamper-evident SHA-256 verification bundles."
weight: 6
---

SlapRF pairs with **SlapRF GateCam** (`slaprf-gatecam.apk`), a companion `120 FPS` Android high-speed camera verifier, to measure `5.8 GHz` RF timing accuracy against optical gate-plane video. Every exported session produces a self-contained `gatecam-verification.zip` archive signed with `SHA256SUMS` so race directors and independent testers can audit raw frames, `50 Hz` RSSI curves, and lap deltas directly in the browser.

## Interactive Benchmark Inspector

Select a verification bundle below, or click **Inspect Local .zip** (or drag any `gatecam-verification.zip` file onto the card) to verify its `SHA-256` manifest and scrub `120 FPS` gate crossings frame by frame.

{{< gatecam-viewer title="GateCam 120 FPS Timing Verification" >}}

## Why Lap Delta Is the Primary Competition Metric

An RF gate timer measures when a drone's `5.8 GHz` video transmitter peak crosses the Start/Finish antenna plane (`t_RF`). A tripod camera pointed edge-on through the gate arch measures when the airframe crosses the user-aligned Gate Plane Line (`t_Cam`).

Each single crossing includes a fixed geometric offset (`b_geom`) if the camera sightline sits a few centimeters ahead of or behind the RF lobe center:

```text
t_RF[k] - t_Cam[k] = b_clock + b_geom + jitter[k]
```

When the same pilot completes consecutive passes `k - 1` and `k` through the Start/Finish gate, any constant clock offset (`b_clock`) and static antenna-to-camera placement offset (`b_geom`) cancel out:

```text
dLap[k] = Lap_RF[k] - Lap_Cam[k] = jitter[k] - jitter[k - 1]
```

GateCam reports four complementary accuracy metrics:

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

## Reproducible Field Verification Protocol

Any club or pilot can run an independent GateCam audit with an Android phone that supports `120 FPS` `Camera2` capture:

1. **Install GateCam**: Download `slaprf-gatecam.apk` from the [GitHub Releases](https://github.com/kaack/SlapRF/releases) page and install it on an Android phone.
2. **Position the Tripod**: Set the phone on a rigid tripod `3-5 m` to the side of the Start/Finish gate, looking edge-on through both gate posts so the gate arch forms a single vertical plane.
3. **Connect to SlapRF**: Open **SlapRF GateCam**. If SlapRF runs on the same Android phone, GateCam locks onto `http://127.0.0.1:18090` automatically. If SlapRF runs on a MacBook, iPad, or PoE laptop on the same Wi-Fi LAN, enter `http://<host-ip>:8090` in the **Link** tab and confirm `Clock Locked` turns green.
4. **Align and Lock the Gate Line**: Drag the two endpoints (`P1`, `P2`) onto the front edge of the Start/Finish gate posts, set the forward flight arrow, select `120 FPS` and `1/1000 s` or `1/2000 s` shutter in sunlit outdoor conditions, and tap **Lock Gate**.
5. **Fly Multi-Lap Packs**: Arm Practice or Race mode in SlapRF and fly `10+` consecutive laps across slow, cruising, and full-throttle gate entries. GateCam persists the crossing thumbnail and `+/-3` bracketing `120 FPS` frames to flash storage on every pass.
6. **Export and Verify**: Open the **Accuracy** tab and tap **ZIP** to save `gatecam-verification.zip`. Drop the `.zip` onto the inspector at the top of this page, or verify its cryptographic digest manifest from a terminal:
   ```bash
   unzip gatecam-verification.zip -d audit-run
   cd audit-run && sha256sum -c SHA256SUMS
   ```
