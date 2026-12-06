---
title: Run Your Own Verification
description: "Step-by-step guide to setting up GateCam on an Android phone and tripod to benchmark SlapRF 5.8 GHz gate timing at 120 or 240 FPS."
weight: 3
---

Use **GateCam** in the SlapRF Android app to benchmark your own gate setup with high-speed `120 FPS` or `240 FPS` video.

## What You Need

- **Android Phone**: An Android phone capable of recording `120 FPS` or `240 FPS` video, with the [SlapRF Android app](../../getting-started/installation) installed. Most phones that include a **Slow Motion** mode in their camera app support `120 FPS` or `240 FPS`.
- **Tripod & Landscape Mount**: Keeps the camera stationary so background subtraction isolates only the moving drone.
- **USB-Connected Timer**: One SlapRF timer flashed with [USB firmware](../../hardware/flashing) and a USB-C cable long enough to reach from the center of the gate to the tripod (`USB` avoids wireless packet transit delay so single-pass Gate Crossing Bias reflects pure antenna geometry).
- **One FPV Quad**: A single drone transmitting on a configured `5.8 GHz` channel.

## Step-by-Step Setup

{{% steps %}}

### Place the Timer & Position the Tripod

1. Place your SlapRF timer on the ground centered directly underneath the square Start / Finish gate opening.
2. Mount your Android phone horizontally on a rigid tripod `1-4 m` to the side of the gate, aimed `90°` edge-on across both vertical gate posts so the near post aligns directly over the far post as a single vertical plane.
3. Connect the USB-C cable from the timer to the phone, open **Network** in SlapRF, select **SlapRF (USB)**, and tap **Connect USB**.

### Enable GateCam

Open **Settings** (**More -> Settings** on phones), scroll to the **GateCam** section, turn on **GateCam optical verification**, and tap **Open GateCam**.

### Align & Lock the Gate Line

On the **Live** tab inside GateCam:
- Drag the two yellow endpoints until the yellow Gate Line runs straight down the aligned Start / Finish gate post.
- Tap **Flip** if needed so the yellow arrow points in the direction your drone will fly through the gate.
- Choose a manual **Focus** preset matching your tripod distance (**`1m`** for indoor Tiny Whoop gates, **`3m`** for standard gates, or **`∞`** for wide outdoor setups) so autofocus never hunts during a pass.
- Select **`240`** (or **`120`**) under **FPS**, then tap **Lock** to freeze the gate line.

### Fly Consecutive Laps

Open **Practice**, assign your pilot's `5.8 GHz` channel, tap **Start**, and fly `5-15` consecutive laps with one drone without moving the tripod. Each time SlapRF records a Start / Finish crossing, GateCam decodes the surrounding high-speed video burst and solves the sub-frame visual crossing automatically.

### Review Passes & Export

1. Return to **GateCam** and open the **Review** tab. Use **`<`**, **`Play`**, and **`>`** to step from pass to pass and inspect the green drone path, the yellow **`RF`** spatial crossing dot, and the `5.8 GHz` RSSI curve.
2. If poor lighting causes a pass to show **REVIEW**, drag the timeline slider to the frame where the drone crosses the yellow line and tap **Pin**, or tap **Exclude** to omit an aborted pass.
3. Open the **Accuracy** tab to view session-wide **Mean Lap Delta** and **Gate Jitter**, or tap **Export ZIP** to save a self-contained `.zip` bundle that you can open anytime in [GateCam Inspector](../gatecam-inspector/) via **Inspect Local .zip**.

{{% /steps %}}
