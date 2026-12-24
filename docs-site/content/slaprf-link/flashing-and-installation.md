---
title: Flashing & Installation
weight: 2
---

Install SlapRF Link in two steps: flash the `SlapRF-Link` firmware onto the radio's internal ExpressLRS TX Backpack, and copy the EdgeTX Lua tool onto the radio SD card. Both run directly in your browser below without installing the SlapRF app.

{{< radio-flasher >}}

## Prerequisites

- An EdgeTX transmitter with an internal ExpressLRS `2.4 GHz` TX module and `ESP8285` TX Backpack (such as RadioMaster TX16S, TX15, Boxer, or Zorro).
- A data-capable USB cable plugged into the **Top USB-C Port** of the radio. The bottom USB-C port is for battery charging only.
- On the active EdgeTX model, set **Model Setup -> Internal RF -> Mode** to `CRSF` so the internal TX module and backpack receive power.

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
4. Upload `firmware.bin.gz` (`slaprf_txbp_esp8285`) on the Firmware update card.
5. Wait 5 to 10 seconds for the backpack to flash and reboot.

### Option B: First-Time or Recovery Flash over USB Serial (VCP)

1. Power on the radio with **Internal RF = `CRSF`** enabled and **External RF = `OFF`**.
2. Plug a data USB cable into the **Top USB-C Port** and select **USB Serial (VCP)** on the radio popup.
3. Back up the stock `1 MB` ESP8285 flash before overwriting it for the first time.
4. Flash the `slaprf_txbp_esp8285` firmware through EdgeTX serial passthrough (`serialpassthrough rfmod 0 460800`).

> [!NOTE]
> The SlapRF Link backpack does not automatically broadcast a Wi-Fi hotspot on boot. This matches stock ExpressLRS Backpack behavior and keeps race venues free of stray `2.4 GHz` access points.

## Step 2: Install `SlapRF.lua` on the SD Card

1. Power on the radio and connect the **Top USB-C Port** to your computer.
2. Select **USB Storage (SD)** on the radio popup.
3. Copy `SlapRF.lua` and the `SlapRF/` folder into `/SCRIPTS/TOOLS/` on the radio SD card.
4. Delete any old `/SCRIPTS/TOOLS/SlapRF*.luac` bytecode files so EdgeTX compiles fresh bytecode.
5. On macOS, remove any `._SlapRF*` AppleDouble files from `/SCRIPTS/TOOLS/`.
6. Safely eject both mounted drives (`NO NAME` and `RM TX16S`), unplug the USB cable, and power-cycle the radio.
7. Open **SYS -> Tools -> SlapRF Link** to confirm the app launches.
