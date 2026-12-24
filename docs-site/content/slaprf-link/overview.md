---
title: Overview
weight: 1
---

At most practice sessions and club races, pilots fly a pack, pull off their goggles, and walk over to a laptop on the timing table just to check their lap times, find out which heat is up next, or press Start on the next round.

**SlapRF Link** puts SlapRF right on the screen of the EdgeTX radio already in your hands. Your radio connects over Wi-Fi to the SlapRF app at the bench so pilots can check in, queue up, and read their laps from their chair, and race directors can run the entire event from the flight line.

{{< themed-image light="/images/slaprf-setup-link.jpg" dark="/images/slaprf-setup-link-dark.jpg" alt="SlapRF Link Radio Control Setup" >}}

## How Everything Fits Together

Most ExpressLRS radios already have a small built-in Wi-Fi chip inside the transmitter called the **ELRS Backpack**. Once you flash the SlapRF Link firmware onto that ELRS Backpack chip and load the Lua app onto your radio, the Lua app talks straight to the SlapRF timing app over the venue Wi-Fi.

```mermaid
flowchart LR
    subgraph FlightLine["Flight Line"]
        Radio["<b>Your EdgeTX Radio</b><br/>Pilot Login &amp; Race Control"]
    end

    subgraph Bench["Timing Table"]
        App["<b>SlapRF App</b><br/>Phone, Tablet, or Laptop"]
    end

    subgraph Track["FPV Track"]
        Gates["<b>Gate Timers</b><br/>Start / Finish &amp; Splits"]
    end

    Radio <-->|"Venue Wi-Fi"| App
    App <-->|"BLE, Wi-Fi, USB, or PoE"| Gates
```

## For Pilots: Your Radio Is Your Pit Pass

Every pilot brings their radio to the track. The Lua app turns that radio into a personal pit display and self-service check-in screen:

{{< themed-image light="/images/slaprf-link-pilot-screen.jpg" dark="/images/slaprf-link-pilot-screen-dark.jpg" alt="Pilot My Practice View in the EdgeTX Lua App" >}}

- **Automatic login**: Your radio already has its own ExpressLRS binding phrase. When you open the Lua app, SlapRF recognizes your radio and signs you into your pilot profile automatically.
- **Self-service check-in**: See the active practice session or race event right on your radio and join from your chair.
- **Instant lap feedback**: Hear your lap times called out over your radio speaker while you fly, then land, disarm, and look down at your screen to review every lap from your pack alongside your personal best.
- **Heat schedule and flight-line queue**: Check your next heat and assigned video channel. Mark yourself **Ready** so the race director knows they can queue you up, or put yourself straight in line during a ZippyQ-style open qualifier right from your radio.
- **One-tap video channel sync**: Push your assigned race video channel straight from the Lua app to your quad.

## For Race Directors: Run the Track from the Start Line

Running a race usually traps one person behind a laptop table all day. With the Lua app, the race director can leave the laptop on the bench, stand out at the flight line, fly their own heats, and run the schedule directly from their radio:

{{< themed-image light="/images/slaprf-link-director-screen.jpg" dark="/images/slaprf-link-director-screen-dark.jpg" alt="Race Director Heat Control View in the EdgeTX Lua App" >}}

- Start, pause, or stop practice sessions and race heats from the start blocks.
- Trigger the start countdown with the flip of a switch once every pilot is ready.
- Confirm heat finishes and advance the bracket to the next heat.

## What You Need

| Requirement | Details |
| :--- | :--- |
| Radio | A [supported EdgeTX radio](../supported-radios/) with a built-in ExpressLRS Wi-Fi backpack (`480 × 272` or higher Color Touch, or `128 × 64` Monochrome). |
| Venue Wi-Fi | Any standard `2.4 GHz` Wi-Fi router or phone hotspot shared with the device running the SlapRF app. |
| First-Time Install | About 3 minutes in your web browser using the [Radio Flasher](../flashing-and-installation/) and a USB-C data cable. |

## Next Steps

{{< cards cols="2" >}}
  {{< card link="../supported-radios" title="Supported Radios" icon="device-mobile" subtitle="Check verified EdgeTX radios, backpack chips, screen sizes, and resolutions." >}}
  {{< card link="../flashing-and-installation" title="Flashing & Installation" icon="lightning-bolt" subtitle="Flash your radio's ELRS Backpack chip and load the Lua app from your browser." >}}
  {{< card link="../first-time-setup" title="First-Time Setup" icon="wifi" subtitle="Join the venue Wi-Fi and link your radio to your pilot profile." >}}
  {{< card link="../web-portal-and-security" title="Web Portal & Security" icon="shield-check" subtitle="Manage saved Wi-Fi networks, wireless updates, and radio settings." >}}
{{< /cards >}}
