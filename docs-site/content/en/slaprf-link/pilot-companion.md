---
title: Mobile Link (Phone Companion)
weight: 9
---

**Mobile Link** gives any pilot on Android or iOS the same self-service **SlapRF Link** check-in, video channel selection, heat queueing, and spoken lap feedback directly in their phone browser.

You can try Mobile Link online at [slaprf.fly](https://slaprf.fly) alongside [slaprf.app](https://slaprf.app) and [slaprf.link](https://slaprf.link) in separate browser tabs.

## When to Use Mobile Link

- A pilot flies a smaller radio or non-ExpressLRS system and still wants self-service check-in, ZippyQ queueing, and pocket lap callouts.
- A guest pilot arrives at a practice night or club race and wants to join immediately by scanning a QR code with their phone camera.
- A pilot already uses **Radio Link** on their EdgeTX radio and also keeps their phone open in the pits to review full lap history and leaderboard standings. Both devices can stay signed in to the same pilot slot at the same time.

## Joining at the Track

1. On the timing laptop, tablet, or phone, turn on **Mobile Link** in **Settings -> SlapRF Link**.
2. Open **Pilot Link** in the sidebar and click **Mobile Link QR**.
3. Connect the pilot's phone to the same track Wi-Fi network or hotspot as the SlapRF timer.
4. Scan the QR code with the phone's camera app to open `http://<timer-ip>:8090/fly/`.
5. Enter your **ExpressLRS binding phrase** (or any personal passphrase of 6 or more characters if you do not fly ExpressLRS) and tap **Continue**. Your browser hashes the phrase locally into a 6-byte UID and never sends the raw phrase as your identity header.
6. Claim your callsign from the roster, or tap **Add pilot** to create and claim a new slot.

## What Pilots Can Do

| Mode | Capabilities in Mobile Link |
| :--- | :--- |
| **Practice** | Pick or share a `5.8 GHz` VTX channel, toggle flying or pit state, view live **Last lap**, **Best**, **3-Consec**, and **Average** stats, and scratch or delete your own laps in **History**. |
| **Race** | See your assigned heat, channel, and countdown clock, mark yourself **Ready**, self-slot into open **ZippyQ** seats in **Queue**, and track live qualification **Standings**. |
| **Pocket Audio** | Hear low-latency crossing beeps, spoken lap times, personal best alerts, and `On deck` / `Up now` / `Emergency stop` announcements through earbuds or your phone speaker. |

## Pilot-Only Network Isolation

When **Mobile Link** is turned on, SlapRF automatically opens a pilot-sandboxed listener on the local network:

- Visitors on track Wi-Fi can access only `/fly/` and the binary pilot radio endpoint (`/v1/radio/*`).
- Removing `/fly/` from the URL redirects straight back to `/fly/`.
- Full Race Director pages and `/v1/*` management APIs stay restricted to the timing computer itself unless full LAN sharing is explicitly enabled.

For details on how ExpressLRS binding-phrase login, pilot pairing, **Switch**, **Sign out**, and **Unpair** behave when **Authentication** is off or on, see [Authentication & Pilot Pairing](../authentication-and-pairing/).
