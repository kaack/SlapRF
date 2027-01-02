---
title: Backpack Web Portal
weight: 10
aliases:
  - /slaprf-link/web-portal-and-security/
audience: [pilots, race_directors, practice_directors]
---

After you flash your radio with SlapRF Link, the backpack firmware runs a built-in web portal for managing saved Wi-Fi networks, SlapRF server settings, and wireless firmware updates from a phone or computer.

## Opening the Web Portal

Open the **SlapRF Link** Lua app on your radio, and on the Wi-Fi screen select **More -> Web Portal**:

- **Connected to local Wi-Fi**: The screen displays your radio's `http://slaprf-link-xxxx.local` address and IP address so you can open the portal from any phone or computer on the same Wi-Fi network.
- **Not connected to Wi-Fi (or if a router blocks device-to-device access)**: Select **Start Hotspot** on that screen and join your radio's hotspot (`SlapRF Link XXXX`, password `slaprflink`). Most phones and laptops open the portal automatically; if yours does not, open `http://slaprf-link-xxxx.local` or `http://10.0.0.1`.

| Radio Wi-Fi mode | Address to open |
| :--- | :--- |
| Connected to local `2.4 GHz` Wi-Fi | `http://slaprf-link-xxxx.local` or `http://<radio-ip>` |
| Hotspot mode (`SlapRF Link XXXX`, password `slaprflink`) | `http://slaprf-link-xxxx.local` or `http://10.0.0.1` |

Once your radio is synced with your binding phrase, network access over local Wi-Fi is restricted and requires your binding phrase.

## What You Can Manage

### Wi-Fi Tab

- **Wi-Fi network**: Pick a nearby `2.4 GHz` network or type a hidden network name, enter its password, and click **Save & connect**. Click the magnifier icon inside the box to rescan.
- **Saved networks**: View up to 5 saved Wi-Fi networks, switch between them with **Join**, or remove old ones with **Forget**.

### Server Tab

- **SlapRF server**: Leave **Host** blank for automatic discovery on the local network. If a router blocks discovery, enter the SlapRF computer's IP address and port.
- **Server login**: Optional username and password if the race director password-protected the SlapRF server.

### Firmware Tab

- **Firmware update**: Upload a `.bin` file downloaded from the Radio Flasher to update the backpack wirelessly.
- **Trace log**: Live diagnostic log of recent Wi-Fi and radio connection events, useful when troubleshooting a tricky router.
- **Device**: **Reboot** restarts the backpack chip; **Factory reset** clears all saved Wi-Fi networks, server settings, and your linked binding phrase.
