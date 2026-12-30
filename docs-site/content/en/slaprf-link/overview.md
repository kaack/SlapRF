---
title: Overview
weight: 1
audience: [pilots, race_directors, practice_directors]
---

At most practice sessions and club races, pilots fly a pack, pull off their goggles, and walk over to a laptop on the timing table just to check their lap times, find out which heat is up next, or press Start on the next round.

**SlapRF Link** puts SlapRF right on the screen of the EdgeTX radio already in your hands, or on the phone in your pocket. Your radio or phone connects over Wi-Fi to the SlapRF app at the bench so pilots can check in, queue up, and read their laps from their chair, and race directors can run the entire event from the flight line.

You can try the radio and phone apps directly in your browser at [slaprf.link](https://slaprf.link) alongside [slaprf.app](https://slaprf.app) in another tab, or open extra [slaprf.link](https://slaprf.link) tabs to simulate several pilots at once.

{{< tabs >}}
  {{< tab name="Radio Link (EdgeTX Radio)" >}}
  {{< themed-image light="/images/slaprf-setup-link.jpg" dark="/images/slaprf-setup-link-dark.jpg" alt="SlapRF Link Radio Control Setup" >}}
  {{< /tab >}}
  {{< tab name="Mobile Link (Phone or Tablet)" >}}
  {{< themed-image light="/images/slaprf-setup-mobile-link.jpg" dark="/images/slaprf-setup-mobile-link-dark.jpg" alt="SlapRF Mobile Link Phone and Tablet Setup" >}}
  {{< /tab >}}
{{< /tabs >}}

## Three Ways to Connect

SlapRF Link works across three kinds of pilot gear:

- **Radio Link**: Connects supported EdgeTX radios with built-in ExpressLRS over local Wi-Fi so pilots can read laps and sync VTX channels from their radio, and directors can run heats from the start line.
- **Mobile Link**: Opens the same pilot screens in any phone browser on track Wi-Fi, ideal for guests, pilots without a supported radio, or anyone who wants a larger screen in the pits.
- **Goggles Link**: Sends countdown cues, lap times, and finish results straight to HDZero Goggles OSD through a connected SlapRF Hub.

A pilot can use all three at the same time. SlapRF recognizes each device by the same ExpressLRS binding phrase, so they all sign in to the same pilot profile. See [Pilot Identity & Pairing](../authentication-and-pairing/).

## How Everything Fits Together

Supported ExpressLRS radios have two built-in chips: the **ExpressLRS TX** chip and the **ELRS Backpack** chip. SlapRF Link uses both chips together. The Radio Flasher updates both chips in one USB pass while keeping your existing binding phrase and ExpressLRS settings intact. Load the Lua app onto your SD card, and your radio connects straight to the SlapRF app over local Wi-Fi.

```mermaid
flowchart LR
    subgraph FlightLine["Flight Line"]
        Radio["<b>Your EdgeTX Radio</b><br/>Pilot Login &amp; Race Control"]
        Phone["<b>Your Phone</b><br/>Mobile Link"]
    end

    subgraph Bench["Timing Table"]
        App["<b>SlapRF App</b><br/>Phone, Tablet, or Laptop"]
    end

    subgraph Track["FPV Track"]
        Gates["<b>Gate Timers</b><br/>Start / Finish &amp; Splits"]
    end

    Radio <-->|"Local Wi-Fi"| App
    Phone <-->|"Local Wi-Fi"| App
    App <-->|"BLE, Wi-Fi, USB, or PoE"| Gates
```

## For Pilots: Check In and Track Laps

Every pilot brings their radio to the track. The Lua app turns that radio into a personal pit display and self-service check-in screen:

{{< themed-image light="/images/slaprf-link-pilot-screen.jpg" dark="/images/slaprf-link-pilot-screen-dark.jpg" alt="Pilot My Practice View in the EdgeTX Lua App" >}}

- **Automatic login**: Your radio already has its own ExpressLRS binding phrase. When you open the Lua app, SlapRF recognizes your radio and signs you into your pilot profile automatically.
- **Self-service check-in**: See the active practice session or race event right on your radio and join from your chair.
- **Instant lap feedback**: Hear your lap times called out over your radio speaker while you fly, then land, disarm, and look down at your screen to review every lap from your pack alongside your personal best.
- **Heat schedule and flight-line queue**: Check your next heat and assigned video channel. Mark yourself **Ready** so the race director knows they can queue you up, or put yourself straight in line during a ZippyQ-style open qualifier right from your radio.
- **One-tap video channel sync**: Push your assigned race video channel straight from the Lua app to your quad.

Pilots without a supported radio get the same screens in a phone browser with [Mobile Link](../pilot-companion/).

## For Race Directors: Run the Track from the Start Line

Running a race usually traps one person behind a laptop table all day. With the Lua app, the race director can leave the laptop on the bench, stand out at the flight line, fly their own heats, and run the schedule directly from their radio:

{{< themed-image light="/images/slaprf-link-director-screen.jpg" dark="/images/slaprf-link-director-screen-dark.jpg" alt="Race Director Heat Control View in the EdgeTX Lua App" >}}

- Start, pause, or stop practice sessions and race heats from the start blocks.
- Trigger the start countdown with the flip of a switch once every pilot is ready.
- Confirm heat finishes and advance the bracket to the next heat.

## What You Need

| Requirement | Details |
| :--- | :--- |
| Radio | A [supported EdgeTX radio](../supported-radios/) with built-in ExpressLRS, including newer radios with large color screens and monochrome radios with a large enough screen such as the RadioMaster Boxer. Not needed for Mobile Link. |
| Phone | Any Android or iOS phone with a current browser, for Mobile Link. |
| Local Wi-Fi | Any `2.4 GHz` Wi-Fi network shared with the device running the SlapRF app, such as a phone hotspot, laptop hotspot, home Wi-Fi, or event Wi-Fi. |
| First-Time Install | About 3 minutes in your web browser using the [Radio Flasher](../flashing-and-installation/) and a USB-C data cable. Mobile Link needs no install. |

## Next Steps

{{< cards cols="2" >}}
  {{< card link="../pilot-link-settings" title="Settings & Pilot Link" icon="adjustments" subtitle="Turn on Goggles Link, Radio Link, and Mobile Link, then manage connected pilots." >}}
  {{< card link="../supported-radios" title="Supported Radios" icon="device-mobile" subtitle="Check which color touch and monochrome EdgeTX radios work with SlapRF Link." >}}
  {{< card link="../flashing-and-installation" title="Flashing & Installation" icon="lightning-bolt" subtitle="Flash your radio's ExpressLRS TX & Backpack chips and load the Lua app from your browser." >}}
  {{< card link="../first-time-setup" title="First-Time Setup" icon="wifi" subtitle="Connect your EdgeTX radio or phone to track Wi-Fi and link your pilot profile." >}}
  {{< card link="../running-events-as-director" title="Running Events as a Director" icon="flag" subtitle="Assign directors, open sessions from the flight line, and flip between Director and Pilot views." >}}
  {{< card link="../mobile-link-guide" title="Using Mobile Link" icon="cursor-click" subtitle="Sign in from a phone and learn every Practice and Race screen." >}}
{{< /cards >}}
