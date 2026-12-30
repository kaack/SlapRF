---
title: Mobile Link Overview
weight: 11
---

**Mobile Link** gives any pilot on Android or iOS the same check-in, video channel selection, heat queueing, and spoken lap times as the SlapRF Link Lua app, directly in their phone browser. There is nothing to install.

You can try Mobile Link in your browser at [slaprf.link](https://slaprf.link) (choose a phone as the device) or at the [slaprf.fly](https://slaprf.fly) demo. At the track, pilots open it from the SlapRF timer by scanning a QR code.

## When to Use Mobile Link

- A pilot flies a radio without built-in ExpressLRS or a radio that SlapRF Link does not support yet.
- A guest pilot arrives at a practice night or club race and wants to join right away by scanning a QR code.
- A pilot already uses **Radio Link** on their EdgeTX radio and also keeps their phone open in the pits for a bigger view of lap history and standings. Both devices stay signed in to the same pilot profile at the same time.

## Same Screens as the Radio

Mobile Link follows the Lua app screen for screen, so pilots can switch between radio and phone without learning a new layout:

| Mode | Screens |
| :--- | :--- |
| **Practice** | **My Practice**, **Channels**, **Laps**, **Profile**, **Settings** |
| **Race** | **My Race**, **Queue** (Open Qualifier only), **Schedule**, **Standings**, **Profile**, **Settings** |

The sign-in steps also match the radio: enter your binding phrase, confirm your pilot profile, then join the active event.

## What Pilots Can Do

| Feature | Details |
| :--- | :--- |
| **Practice** | Pick or share a `5.8 GHz` VTX channel, push it to your quad with **Sync VTX**, see your last lap with a pace sparkline, and track **Personal best**, **Best 3-consec**, and **Avg lap**. |
| **Lap editing** | Tap a lap to scratch or restore it. A scratched lap shows a delete button. |
| **Race** | See your assigned heat, channel, and countdown, tap **Ready up**, join open **Queue** seats in Open Qualifier stages, and follow live **Standings**. |
| **Audio** | Hear gate beeps, spoken lap times, and `On deck`, `Up now`, and `Emergency stop` calls through earbuds or the phone speaker. Choose a built-in neural voice or any voice on your phone. |
| **Director alerts** | Get **Buzz** alerts as a vibration sound and **Message** popups from the Race Director. |
| **Screen** | The screen stays on while Mobile Link is open. Portrait and landscape both work. |

## How Sync VTX Works from a Phone

Your phone does not transmit to your quad. When you tap **Sync VTX**, SlapRF sends the channel from the SlapRF Hub to the ExpressLRS backpack in your radio, and your radio sets the VTX on your quad.

To use **Sync VTX** from Mobile Link:

- The SlapRF Hub must be connected to the SlapRF app.
- Your pilot profile must have your real ExpressLRS binding phrase.
- Your radio must be on and in range of the Hub.

## Next Steps

{{< cards cols="2" >}}
  {{< card link="../mobile-link-guide" title="Using Mobile Link" icon="cursor-click" subtitle="Sign in from a phone and learn every Practice and Race screen." >}}
  {{< card link="../pilot-link-settings" title="Settings & Pilot Link" icon="adjustments" subtitle="Turn on Mobile Link and show the QR code to pilots." >}}
  {{< card link="../authentication-and-pairing" title="Authentication & Pilot Pairing" icon="lock-closed" subtitle="How sign-in, Switch, Sign out, and Unpair work." >}}
{{< /cards >}}
