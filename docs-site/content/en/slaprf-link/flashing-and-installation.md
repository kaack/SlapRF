---
title: Flashing & Installation
weight: 6
audience: [pilots, race_directors, practice_directors]
---

Install SlapRF Link in two steps: flash the SlapRF Link radio firmware onto your radio's built-in **ExpressLRS TX** and **ELRS Backpack** chips over USB, and load the Lua app onto your radio SD card. Both steps run directly in your browser below.

{{< radio-flasher >}}

> [!IMPORTANT]
> SlapRF Link uses both built-in chips on your radio: the **ExpressLRS TX** chip and the **ELRS Backpack** chip. Run **1. Radio Firmware** once over USB even if your radio already has official ExpressLRS firmware installed. Your existing binding phrase, model settings, and `3.x` / `4.x` receiver compatibility stay intact.

## Before You Start

- A [supported EdgeTX radio](../supported-radios/) with a built-in ExpressLRS module and ELRS Backpack chip. External ExpressLRS modules are not supported.
- A USB data cable connected to your radio's **USB-C data port** (not a charge-only port).
- An active model on your radio that uses the built-in ExpressLRS module.

## Step 1: Flash Radio Firmware over USB

### Option A: One-Shot USB Flash (Recommended)

1. Power on your radio.
2. Connect your computer to the radio's **USB-C data port** and select **USB Serial (VCP)** on the radio screen.
3. Click **Open Radio Flasher** above, choose **1. Radio Firmware**, and pick your radio model.
4. Click **Flash Radio** and select your radio's USB port. The flasher updates both built-in chips in one pass:
   - **ExpressLRS TX chip**: Detects ExpressLRS `3.x` or `4.x`, updates the chip for SlapRF Link, and preserves your existing binding phrase and settings. Later updates skip this step automatically once the chip is ready.
   - **ELRS Backpack chip**: Installs the SlapRF Link Wi-Fi firmware and links your preserved binding phrase automatically.

### Option B: Wireless Backpack Update (Existing SlapRF Link Installs)

After you flash a radio over USB once, you can install future **ELRS Backpack** updates over Wi-Fi:

1. Open the **Radio Flasher** above, choose **1. Radio Firmware**, pick your radio model, and click **Download .bin** on the final step.
2. Open the **SlapRF Link** Lua app on your radio and select **More -> Web Portal -> Start Hotspot** on the Wi-Fi screen.
3. Connect your computer or phone to the backpack's Wi-Fi hotspot (`SlapRF Link XXXX`, password `slaprflink`).
4. In the portal that opens automatically (or at `http://10.0.0.1` / `http://slaprf-link-xxxx.local`), go to the **Firmware** tab, upload the `.bin` file, and wait a few seconds for the backpack to reboot.

> [!NOTE]
> The backpack keeps its Wi-Fi hotspot turned off during normal startup so race venues stay clear of extra `2.4 GHz` hotspots.

## Step 2: Load the Lua App onto the SD Card

1. Power on your radio and connect your computer to the radio's **USB-C data port**.
2. Select **USB Storage (SD)** on the radio screen.
3. Click **Open Radio Flasher** above, choose **2. EdgeTX Lua App**, click **Install Lua App**, and pick your mounted radio SD card drive. In Safari or Firefox, click **Download .zip** and extract it to the root of your SD card.
4. Safely eject the mounted radio drive(s) from your computer, unplug the USB cable, and reboot your radio.
5. Open **SYS -> Tools -> SlapRF Link** to launch the Lua app.
