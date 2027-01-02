---
title: Track Wi-Fi & Network Access
linkTitle: Track Wi-Fi & Access
weight: 3
audience: [race_directors, practice_directors, pilots]
---

When you run SlapRF on a timing computer and enable **Mobile Link** or **Radio Link**, SlapRF separates Race Director controls on your computer from a restricted **Pilot Sandbox** on track Wi-Fi. Pilots can check in and read live laps from their phones or radios, while Race Control settings, brackets, and timers stay protected on your computer.

```mermaid
flowchart LR
    Admin["<b>Timing Computer</b><br/>http://127.0.0.1:8090<br/>Full Race Control UI"]
    Sandbox["<b>Pilot Sandbox on Wi-Fi</b><br/>http://&lt;server-ip&gt;:8090<br/>Blocks Admin UI"]
    Phone["<b>Any Pilot Phone</b><br/>/fly/ or QR Code<br/>ELRS or 6+ Char Password"]
    Radio["<b>EdgeTX Radio</b><br/>SlapRF.lua<br/>Auto-Discovers Server"]
    Portal["<b>Radio Backpack Portal</b><br/>slaprf-link-xxxx.local<br/>Locked by Pilot Phrase"]

    Admin ---|"LAN Port 8090"| Sandbox
    Sandbox <-->|"Mobile Link"| Phone
    Sandbox <-->|"Radio Link"| Radio
    Radio ---|"Per-Radio Wi-Fi"| Portal
```

## Which Address to Open

| Who | Address | What It Opens |
| :--- | :--- | :--- |
| **Race Director (timing PC)** | `http://127.0.0.1:8090` | Full SlapRF App (heats, brackets, timers, settings), local to the timing PC |
| **Any Pilot's Phone** | `http://<server-ip>:8090/fly/` | Mobile Link check-in and voice lap callouts (Pilot Sandbox, works with or without ELRS) |
| **Pilot's EdgeTX Radio** | Auto-discovers `<server-ip>:8090` | `SlapRF.lua` pilot screens (and Director screens if assigned) inside the Pilot Sandbox |
| **Radio Owner (Setup)** | `http://slaprf-link-xxxx.local` | That radio's [Backpack Web Portal](../backpack-web-portal/), locked by that pilot's binding phrase |

## Default Protection: The Pilot Sandbox

When you start SlapRF Portable normally on Windows, macOS, or Linux, the full SlapRF App listens only on `127.0.0.1:8090` on that computer.

Turning on **Enable Mobile Link** or **Enable Radio Link** in **Settings -> SlapRF Link** opens port `8090` on your network adapter in **Pilot Sandbox** mode:

- Opening `http://<server-ip>:8090` or `http://<server-ip>:8090/fly/` from another phone, tablet, or laptop on Wi-Fi opens **Mobile Link** instead of the main Race Control app.
- Direct requests from Wi-Fi to Race Control settings, timer configuration, or bracket editing return `403 Forbidden`.
- Each switch controls its own surface: **Enable Mobile Link** allows phone browsers on `/fly/`, and **Enable Radio Link** allows EdgeTX radios and local auto-discovery (`mDNS` `_slaprf._tcp.local` and `UDP` port `5489`).

## Pilots Without ExpressLRS

Pilots flying Analog, DJI, HDZero, Walksnail, Crossfire, or Ghost do not need a supported EdgeTX radio or ExpressLRS hardware to check their lap times.

1. Turn on **Enable Mobile Link** in **Settings -> SlapRF Link**.
2. Open the **Pilot Link** page in the sidebar and click **Mobile Link QR**.
3. Have the pilot join track Wi-Fi and scan the QR code with their phone camera to open `/fly/`:
   - **Open Mode (default)**: The pilot enters their ExpressLRS binding phrase, or creates any personal password of `6` or more characters, then selects or creates their callsign.
   - **Authenticated Mode**: Save a `6+` character password (or binding phrase) on the pilot's row in **Pilots -> SlapRF Link**, and have the pilot sign in on `/fly/` with that same password.

> [!NOTE]
> Live voice lap callouts, heat schedules, leaderboards, and practice lap scratching all work on Mobile Link without ExpressLRS. Only **Goggles Link** OSD and **Sync VTX** require ExpressLRS hardware.

## Opening Race Control or Remote Displays on a Second Device

By default, opening `http://<server-ip>:8090` on a second tablet, laptop, or pit TV opens Mobile Link (`/fly/`).

To open the **full SlapRF App** or a full-screen leaderboard on another device on the same Wi-Fi network:

- **Windows, macOS, and Linux**: Start SlapRF Portable with the `-lan` flag (for example `slaprf.exe -lan` on Windows or `./slaprf -lan` on macOS and Linux).
- **Android and iOS**: Turn on LAN sharing in **Settings** inside the native mobile app.

> [!IMPORTANT]
> Starting with `-lan` exposes the full SlapRF App to every device on the Wi-Fi network. Turn on **Basic authentication** in **Settings -> Authentication** whenever you use `-lan` so only users with your admin username and password can open Race Control. Pilots can still use `/fly/` and Radio Link without entering your admin password. See [Enabling Authentication](/docs/journeys/authentication/).

## Radio Backpack Portal vs. SlapRF Server

Each flashed EdgeTX radio also receives its own IP address from your Wi-Fi router (such as `http://192.168.10.115` or `http://slaprf-link-xxxx.local`).

- That address belongs to the radio's internal [Backpack Web Portal](../backpack-web-portal/) for managing that radio's saved Wi-Fi networks and wireless firmware updates. Other pilots do not connect to it.
- If someone else on track Wi-Fi opens a radio's IP address in a browser, the portal is read-only and masks the pilot's `UID` (`••••••••••••`). Changing Wi-Fi settings, server targets, or firmware requires unlocking the portal with that pilot's ExpressLRS binding phrase, or selecting **Enable Backpack WiFi** inside the ExpressLRS Lua tool on the physical radio.
