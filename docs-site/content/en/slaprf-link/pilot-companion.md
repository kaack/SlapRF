---
title: Mobile Link Overview
weight: 12
audience: [pilots, race_directors, practice_directors]
---

**Mobile Link** lets any pilot on Android or iOS check in, pick a video channel, join heats, and hear spoken lap times straight from their phone browser. There is nothing to install.

At the track, pilots connect to track Wi-Fi and scan the Race Director's QR code to open Mobile Link. You can also try it right now in your browser at [slaprf.link](https://slaprf.link) by choosing a phone device, or at the [slaprf.fly](https://slaprf.fly) demo.

## When to Use Mobile Link

- A pilot flies a radio without built-in ExpressLRS or a radio that Radio Link does not support yet.
- A guest pilot drops in for a practice night or club race and wants to join right away by scanning a QR code.
- A pilot already uses **Radio Link** on an EdgeTX radio and also wants a bigger phone screen in the pits for lap history and standings. Both devices stay signed in to the same pilot profile at once.

## Built to Match the Radio App

Mobile Link follows the EdgeTX Lua app screen for screen, so switching between radio and phone feels familiar:

- **Practice**: **My Practice**, **Channels**, **Laps**, **Profile**, and **Settings**.
- **Race**: **My Race**, **Queue** (during Open Qualifier stages), **Schedule**, **Standings**, **Profile**, and **Settings**.

The sign-in flow also matches the radio: enter your binding phrase, confirm your pilot profile, and join the active event.

## What Pilots Get at the Track

- **Practice tracking**: Pick or share a `5.8 GHz` VTX channel, push it to your quad with **Sync VTX**, watch your last lap beside a pace sparkline, and follow **Personal best**, **Best 3-consec**, and **Avg lap**.
- **Quick lap cleanup**: Tap any lap to scratch or restore it, then tap the delete button on a scratched lap to remove it permanently.
- **Race day flow**: See your next heat, assigned channel, and countdown clock, tap **Ready up** on the flight line, jump into open **Queue** seats during Open Qualifier stages, and follow live **Standings**.
- **Spoken lap audio**: Hear gate beeps, spoken lap times, and `On deck`, `Up now`, and `Emergency stop` calls through earbuds or your phone speaker, using a built-in neural voice or any voice installed on your phone.
- **Director alerts and awake screen**: Receive **Buzz** alerts as a phone vibration sound and **Message** popups from the Race Director. Mobile Link keeps your screen awake while open and adapts cleanly to portrait and landscape.

## How Sync VTX Works from a Phone

Your phone does not transmit to your quad. When you tap **Sync VTX**, SlapRF sends the channel from the SlapRF Hub to the ExpressLRS backpack inside your radio, and your radio sets the VTX on your quad.

To use **Sync VTX** from Mobile Link:

- Connect the SlapRF Hub to the SlapRF app.
- Save your real ExpressLRS binding phrase on your pilot profile.
- Power on your radio within range of the Hub.

## Next Steps

{{< cards cols="2" >}}
  {{< card link="../mobile-link-guide" title="Using Mobile Link" icon="cursor-click" subtitle="Sign in from a phone and walk through every Practice and Race screen." >}}
  {{< card link="../pilot-link-settings" title="Settings & Pilot Link" icon="adjustments" subtitle="Turn on Mobile Link and show the QR code from the Pilot Link config page." >}}
  {{< card link="../authentication-and-pairing" title="Pilot Identity & Pairing" icon="lock-closed" subtitle="How binding-phrase pairing, Sign in, Not me, and Sign out work." >}}
{{< /cards >}}
