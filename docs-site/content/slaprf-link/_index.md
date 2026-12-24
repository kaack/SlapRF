---
title: SlapRF Link
weight: 5
sidebar:
  open: true
---

SlapRF Link connects an EdgeTX radio transmitter directly to the SlapRF server over `2.4 GHz` Wi-Fi using the radio's internal ExpressLRS TX Backpack. Pilots and race directors can view lap times, change VTX channels, check in to heats, and control practice or race sessions right from the handset screen.

SlapRF Link has two parts:

| Component | Purpose |
| :--- | :--- |
| SlapRF Link Backpack firmware | Runs on the transmitter's internal `ESP8285` ExpressLRS TX Backpack and bridges EdgeTX CRSF frames to the SlapRF server over `2.4 GHz` Wi-Fi. |
| `SlapRF.lua` EdgeTX tool | Runs on the EdgeTX handset (`SYS -> Tools -> SlapRF Link`) for Color LCD touch radios (TX16S, TX15) and monochrome radios (Boxer, Zorro). |

{{< cards cols="2" >}}
  {{< card link="overview" title="Overview" icon="book-open" subtitle="How SlapRF Link connects EdgeTX radios to SlapRF for self-service pilot login, queueing, and race control." >}}
  {{< card link="flashing-and-installation" title="Flashing & Installation" icon="lightning-bolt" subtitle="Flash the TX Backpack firmware and copy SlapRF.lua onto the radio SD card." >}}
  {{< card link="first-time-setup" title="First-Time Setup" icon="wifi" subtitle="Join 2.4 GHz Wi-Fi, pair your ExpressLRS UID, and connect to the SlapRF server." >}}
  {{< card link="web-portal-and-security" title="Web Portal & Security" icon="shield-check" subtitle="Manage Wi-Fi, server host, OTA updates, trace logs, and UID access control." >}}
{{< /cards >}}
