---
title: Overview
weight: 1
---

SlapRF Link turns an EdgeTX transmitter with an internal ExpressLRS TX Backpack into a live control and pilot terminal for SlapRF. Instead of walking back to the timing laptop between packs, pilots and race directors manage practice sessions and race events straight from the radio screen over `2.4 GHz` Wi-Fi.

## How It Works

SlapRF Link replaces the stock ExpressLRS TX Backpack firmware with the `SlapRF-Link` bridge firmware and adds the `SlapRF.lua` tool to EdgeTX (`SYS -> Tools -> SlapRF Link`):

| Layer | Role |
| :--- | :--- |
| EdgeTX Handset (`SlapRF.lua`) | Renders the Practice and Race screens on the radio LCD (Color LCD touch on TX16S and TX15; monochrome jog wheel on Boxer and Zorro). |
| Internal TX Backpack (`ESP8285`) | Connects to the venue `2.4 GHz` Wi-Fi network, discovers the SlapRF server automatically, and relays compact binary frames between the radio and SlapRF. |
| SlapRF Server | Matches each radio by its ExpressLRS UID, tracks live laps and heat brackets, and pushes updates back to every connected handset. |

## Self-Service Pilot Experience

Every pilot already carries their radio to the flight line. SlapRF Link uses that radio as a personal login and pit display:

- **Radio login with ExpressLRS UID**: Your radio's 6-byte ExpressLRS UID identifies you automatically when `SlapRF.lua` connects. You do not need to type a username or password at the field.
- **Self-service session join**: Browse active practice sessions or race events and join or check in directly from the radio.
- **Lap times and personal bests**: Review your lap splits, best lap, and pack summary on the handset right after landing.
- **Heat status and queueing**: See your upcoming heat, seat assignment, and VTX channel, ready up on the flight line, or join the Open Qualifier flight-line queue from your radio.
- **Automatic VTX channel sync**: Push your assigned Raceband channel to your quad over ExpressLRS VTX Admin (`MSP_SET_VTX_CONFIG`) without opening a separate menu.

## Race Director Control from the Flight Line

Race directors can run a practice night or tournament without staying tethered to the timing table:

- Start, pause, stop, and reset practice sessions or race heats from the start line.
- Confirm heat results and advance brackets to the next heat right on the handset.
- Monitor pilot readiness and active heat state while keeping eyes on the track.

## Supported Hardware

- **Color LCD touch radios**: RadioMaster TX16S, TX15, and other `480x272` EdgeTX touch transmitters.
- **Monochrome radios**: RadioMaster Boxer, Zorro, and other `128x64` EdgeTX transmitters.
- **Internal RF module**: ExpressLRS `2.4 GHz` TX module with an `ESP8285` TX Backpack (Internal RF set to `CRSF`).

## Next Steps

{{< cards cols="3" >}}
  {{< card link="../flashing-and-installation" title="Flashing & Installation" icon="lightning-bolt" subtitle="Flash the TX Backpack and install SlapRF.lua straight from your browser." >}}
  {{< card link="../first-time-setup" title="First-Time Setup" icon="wifi" subtitle="Join 2.4 GHz Wi-Fi, pair your ExpressLRS UID, and match your pilot profile." >}}
  {{< card link="../web-portal-and-security" title="Web Portal & Security" icon="shield-check" subtitle="Manage saved Wi-Fi networks, server host, OTA updates, and UID access control." >}}
{{< /cards >}}
