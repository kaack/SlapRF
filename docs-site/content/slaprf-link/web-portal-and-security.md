---
title: Web Portal & Security
weight: 4
---

The SlapRF Link TX Backpack serves a built-in web portal for managing Wi-Fi networks, ExpressLRS identity, SlapRF server settings, wireless OTA firmware updates, and live trace logs.

## Opening the Web Portal

| Backpack Wi-Fi mode | Portal URL |
| :--- | :--- |
| Hotspot mode (`SlapRF Link XXXX`, password `slaprflink`) | `http://10.0.0.1` |
| Connected to local `2.4 GHz` Wi-Fi | `http://elrs_txbp.local` or `http://<backpack-ip>` |

## Access Control & Unlocking

To prevent other devices on a shared venue Wi-Fi network from changing your radio settings or flashing firmware, all configuration and diagnostic endpoints are protected once your ExpressLRS UID is synced.

| Backpack state | Web portal UI | API endpoints |
| :--- | :--- | :--- |
| Unsynced (`uidSynced = false`, fresh raw flash or after Clear UID) | Full UI open immediately, no login prompt. | Open for first-time setup. |
| Hotspot or ELRS Wi-Fi mode | Full UI open immediately. | Open (physical action required on the radio to enable Hotspot). |
| Synced on LAN (`uidSynced = true`) | Displays status tiles and the **Unlock admin controls** card only. All admin tabs stay hidden until unlocked. | Requires `X-Backpack-Key` header matching the 12-hex UID (`401 Unauthorized` otherwise). |

### How to Unlock on LAN

1. Open `http://elrs_txbp.local` (or the backpack's LAN IP).
2. In the **Unlock admin controls** card, enter either:
   - Your **ExpressLRS binding phrase** (hashed in the browser to your 12-character hex UID), or
   - Your **12-character hex UID** (with or without colons).
3. Click **Unlock**. The browser caches the derived key in `sessionStorage` for the active tab.

Even when unlocked, the **ELRS UID** status tile stays masked (`••••••••••••`) until you click the eye icon next to the label.

## Portal Sections

### Wi-Fi Tab

- **Wi-Fi network**: Combobox that scans nearby `2.4 GHz` networks (click the magnifier icon inside the field to rescan) or accepts a typed hidden SSID. The password field disables automatically for open networks and pre-fills for saved networks.
- **Saved networks**: Lists up to 5 stored Wi-Fi profiles with a green LED on the active network and **Join** / **Forget** actions.

### ELRS & Server Tab

- **Radio identity**:
  - **Binding phrase**: Type your ExpressLRS binding phrase and leave the field (or press Enter) to save immediately. Setting a phrase updates the cached session key so your browser stays unlocked.
  - **Sync from radio**: Arms a 30-second sync window on the backpack. If `SlapRF.lua` is open on the radio, it runs the CRSF bind handshake automatically; otherwise tap **Bind** in ExpressLRS Lua.
  - **Clear synced UID**: Resets the backpack back to its MAC address (`uidSynced = false`) so you can re-pair or test first-time setup from scratch.
- **SlapRF server**: Leave **Host** blank for automatic LAN discovery (`_slaprf._tcp.local` mDNS + UDP `:5489`), or set an explicit IP/hostname and port (default `8090`).
- **Server login**: Optional HTTP Basic Auth credentials if your SlapRF server requires a password. Clear both fields and click **Save** to remove the login.

### Firmware Tab

- **Firmware update**: Upload a `.bin` or `.bin.gz` SlapRF Link build to flash wirelessly. The backpack reboots automatically when the upload finishes.
- **Trace log**: Fixed-height scrollable console showing the last 32 on-chip Wi-Fi and CRSF events, with a **Refresh** button and last-updated timestamp.
- **Device**: **Reboot** restarts the backpack while keeping all settings; **Factory reset** erases saved Wi-Fi networks, server settings, and the synced ELRS UID.
