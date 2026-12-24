---
title: Flashing & Installation
weight: 2
---

Install SlapRF Link in two steps: flash the `SlapRF-Link` firmware onto the radio's internal ExpressLRS TX Backpack, and copy the EdgeTX Lua tool onto the radio SD card. Both run directly in your browser below without installing the SlapRF app.

{{< radio-flasher >}}

## Prerequisites

- An EdgeTX radio with a built-in ExpressLRS `2.4 GHz` module and TX Backpack (`ESP8285` on RadioMaster TX16S MKII, Boxer, Zorro, and Pocket; `ESP32-C3` on RadioMaster TX15 and GX12). External ExpressLRS modules in the rear JR bay are not supported.
- A USB data cable connected to the radio's **USB-C data port** (the top USB-C port on RadioMaster radios; the bottom USB-C port is for charging only).
- An active EdgeTX model that uses the built-in ExpressLRS module (`Internal RF` set to `CRSF`).

## Step 1: Flash the TX Backpack

Choose one of two flashing paths depending on whether you want your ExpressLRS binding phrase baked into the image at flash time.

| Flashing method | Binding phrase on first boot | Best for |
| :--- | :--- | :--- |
| ExpressLRS Configurator or SlapRF Flasher | Read automatically from the flash configuration (`uidSynced = true`). | First-time setup with zero manual UID sync. |
| Raw `.bin` or `.bin.gz` (OTA or USB VCP) | Not set yet (`uidSynced = false`). Portal stays open until paired. | Direct OTA updates or recovery flashing. |

### Option A: Wireless OTA over Existing Backpack Wi-Fi

1. On the radio, open **ExpressLRS Lua -> WiFi Connectivity -> Enable Backpack WiFi**.
2. Connect your computer or phone to the backpack's Wi-Fi hotspot (stock ExpressLRS uses `ExpressLRS TX Backpack`; SlapRF Link uses `SlapRF Link XXXX` with password `slaprflink`).
3. Open `http://10.0.0.1` in your browser.
4. Upload the matching `.bin` or `.bin.gz` image (`ESP8285` or `ESP32-C3`) on the Firmware update card.
5. Wait 5 to 10 seconds for the backpack to flash and reboot.

### Option B: First-Time or Recovery Flash over USB Serial (VCP)

1. Power on the radio with a model that uses the built-in ExpressLRS module.
2. Connect your computer to the radio's **USB-C data port** and select **USB Serial (VCP)** on the radio screen.
3. Open the **Radio Flasher** above, choose **1. TX Backpack**, select your radio model, and click **Flash TX Backpack**.

> [!NOTE]
> The SlapRF Link backpack does not automatically broadcast a Wi-Fi hotspot on boot. This matches stock ExpressLRS Backpack behavior and keeps race venues free of stray `2.4 GHz` access points.

## Step 2: Install `SlapRF.lua` on the SD Card

1. Power on the radio and connect your computer to the radio's **USB-C data port**.
2. Select **USB Storage (SD)** on the radio screen.
3. Copy `SlapRF.lua` and the `SlapRF/` folder into `/SCRIPTS/TOOLS/` on the radio SD card.
4. Delete any old `/SCRIPTS/TOOLS/SlapRF*.luac` bytecode files so EdgeTX compiles fresh bytecode.
5. On macOS, remove any `._SlapRF*` AppleDouble files from `/SCRIPTS/TOOLS/`.
6. Safely eject both mounted drives (`NO NAME` and `RM TX16S`), unplug the USB cable, and power-cycle the radio.
7. Open **SYS -> Tools -> SlapRF Link** to confirm the app launches.
