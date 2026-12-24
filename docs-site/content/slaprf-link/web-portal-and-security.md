---
title: Web Portal & Security
weight: 5
---

Your radio's TX Backpack includes a built-in web page for managing saved Wi-Fi networks, your ExpressLRS binding phrase, SlapRF server settings, and wireless firmware updates from a phone or computer.

## Opening the Web Portal

| Radio Wi-Fi mode | Address to open |
| :--- | :--- |
| Hotspot mode (`SlapRF Link XXXX`, password `slaprflink`) | `http://10.0.0.1` |
| Connected to venue `2.4 GHz` Wi-Fi | `http://elrs_txbp.local` or `http://<radio-ip>` |

*(Your radio's current IP address is shown at the top of the Lua app once connected to Wi-Fi.)*

## Keeping Your Radio Settings Private on Shared Wi-Fi

At a race or practice day, dozens of people share the same venue Wi-Fi network. As soon as your radio has a binding phrase linked, the web portal locks its settings on venue Wi-Fi so nobody else on the network can change your Wi-Fi settings or flash your radio.

| When you open the portal | What you see |
| :--- | :--- |
| Brand-new flash (no binding phrase set yet) | Full settings open right away for initial setup. |
| Hotspot mode (`http://10.0.0.1`) | Full settings open right away (since someone had to turn on Hotspot physically on your radio). |
| Venue Wi-Fi after linking your binding phrase | Status summary and an **Unlock admin controls** prompt. Settings stay hidden until you unlock. |

### Unlocking on Venue Wi-Fi

1. Open `http://elrs_txbp.local` (or your radio's IP address) in your browser.
2. Enter your **ExpressLRS binding phrase** (or 12-character hex UID) and click **Unlock**.
3. Your browser stays unlocked until you close the tab.

Even after unlocking, your **ELRS UID** stays masked (`••••••••••••`) on screen until you click the eye icon next to it.

## What You Can Manage

### Wi-Fi Tab

- **Wi-Fi network**: Pick a nearby `2.4 GHz` network from the dropdown (click the magnifier icon inside the box to scan again) or type a hidden network name, enter its password, and click **Save & connect**.
- **Saved networks**: View up to 5 saved Wi-Fi networks, switch between them with **Join**, or remove old ones with **Forget**.

### ELRS & Server Tab

- **Radio identity**:
  - **Binding phrase**: Type a new ExpressLRS binding phrase and press Enter (or click outside the box) to save immediately.
  - **Sync from radio**: Click **Sync from radio** while the Lua app is open on your radio to pull the radio's current binding phrase automatically.
  - **Clear synced UID**: Unlinks the saved binding phrase so you can pair a different one.
- **SlapRF server**: Leave **Host** blank to find the SlapRF app automatically on the local network, or enter a specific IP address and port (`8090` by default) if a venue router blocks discovery.
- **Server login**: Optional username and password if the race director password-protected the SlapRF server.

### Firmware Tab

- **Firmware update**: Upload a `.bin` file downloaded from the Radio Flasher to update the backpack wirelessly.
- **Trace log**: Live diagnostic log of recent Wi-Fi and radio connection events, useful when troubleshooting a tricky venue router.
- **Device**: **Reboot** restarts the backpack chip; **Factory reset** clears all saved Wi-Fi networks, server settings, and your linked binding phrase.
