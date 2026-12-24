---
title: Flashing & Installation
weight: 3
---

Install SlapRF Link in two steps: flash the SlapRF Link firmware onto your radio's built-in ExpressLRS Backpack chip, and load the Lua app onto your radio SD card. Both steps run directly in your browser below.

{{< radio-flasher >}}

> [!IMPORTANT]
> SlapRF Link uses its own TX Backpack firmware, which is different from the official ExpressLRS Backpack firmware. Flash the SlapRF Link backpack firmware even if your radio already has ExpressLRS Backpack firmware installed.

## Before You Start

- A [supported EdgeTX radio](../supported-radios/) with a built-in ExpressLRS module and TX Backpack. External ExpressLRS modules are not supported.
- A USB data cable connected to your radio's **USB-C data port** (not a charge-only port).
- An active model on your radio that uses the built-in ExpressLRS module.

## Step 1: Flash the TX Backpack

### Option A: Flash over USB (Recommended)

1. Power on your radio.
2. Connect your computer to the radio's **USB-C data port** and select **USB Serial (VCP)** on the radio screen.
3. Click **Open Radio Flasher** above, choose **1. TX Backpack**, and pick your radio model.
4. Enter your ExpressLRS binding phrase if you want it saved during flashing, or leave it blank to sync from your radio later.
5. Click **Flash TX Backpack** and select your radio's USB port when prompted.

### Option B: Flash Wirelessly over Backpack Wi-Fi

1. In the **Radio Flasher** above, choose **1. TX Backpack**, pick your radio model, and click **Download .bin** on the final step.
2. On your radio, open **ExpressLRS Lua -> WiFi Connectivity -> Enable Backpack WiFi**.
3. Connect your computer or phone to the backpack's Wi-Fi hotspot (`ExpressLRS TX Backpack` on stock firmware, or `SlapRF Link XXXX` with password `slaprflink` if updating an existing SlapRF Link install).
4. Open `http://10.0.0.1` in your browser, upload the `.bin` file, and wait a few seconds for the backpack to reboot.

> [!NOTE]
> The backpack keeps its Wi-Fi hotspot turned off during normal startup so race venues stay clear of extra `2.4 GHz` hotspots.

## Step 2: Load the Lua App onto the SD Card

1. Power on your radio and connect your computer to the radio's **USB-C data port**.
2. Select **USB Storage (SD)** on the radio screen.
3. Click **Open Radio Flasher** above, choose **2. EdgeTX Lua App**, click **Select SD Card & Install**, and pick your mounted radio SD card drive. In Safari or Firefox, click **Download .zip** and extract it to the root of your SD card.
4. Safely eject the mounted radio drive(s) from your computer, unplug the USB cable, and reboot your radio.
5. Open **SYS -> Tools -> SlapRF Link** to launch the Lua app.
