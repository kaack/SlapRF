---
title: Overview
weight: 1
---

At most practice sessions and club races, pilots fly a pack, pull off their goggles, and walk over to a laptop on the timing table just to check their lap times, find out which heat is up next, or press Start on the next round.

**SlapRF Link** puts SlapRF right on the screen of the EdgeTX radio already in your hands. Your radio connects over Wi-Fi to the SlapRF app at the bench so pilots can check in, queue up, and read their laps from their chair, and race directors can run the entire event from the flight line.

{{< themed-image light="/images/slaprf-setup-link.jpg" dark="/images/slaprf-setup-link-dark.jpg" alt="SlapRF Link Radio Control Setup" >}}

## How Everything Fits Together

Most ExpressLRS radios already have a small built-in Wi-Fi chip inside the transmitter (called the **TX Backpack**). Once you load the SlapRF Link update onto that Wi-Fi chip and add the **SlapRF Link** app to your radio's Tools menu, your radio talks straight to the SlapRF timing app over the venue Wi-Fi.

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

Every pilot brings their radio to the track. SlapRF Link turns that radio into a personal pit display and self-service check-in terminal:

{{< themed-image light="/images/slaprf-link-pilot-screen.jpg" dark="/images/slaprf-link-pilot-screen-dark.jpg" alt="SlapRF Link Pilot My Practice View on EdgeTX Radio" >}}

- **Automatic login**: Your radio already has its own ExpressLRS binding phrase. SlapRF recognizes your radio as soon as you open the app and signs you into your pilot profile, with no usernames or passwords to type at the field.
- **Self-service check-in**: Browse open practice sessions or today's race event and join from your chair without asking the race director to add you on the laptop.
- **Instant lap feedback**: Land, disarm, and look down at your radio screen to see every lap from your pack alongside your personal best.
- **Heat schedule and flight-line queue**: Check your next heat, seat number, and assigned video channel. Put yourself in line for the next Open Qualifier pack or mark yourself **Ready** so the race director knows everyone is on the blocks.
- **One-tap video channel sync**: Push your assigned race channel straight from your radio to your quad without digging through extra menus.

## For Race Directors: Run the Track from the Start Line

Running a race usually traps one person behind a laptop table all day. With SlapRF Link, the race director can leave the laptop unattended at the bench, stand out at the flight line, fly their own heats, and run the schedule directly from their radio:

{{< themed-image light="/images/slaprf-link-director-screen.jpg" dark="/images/slaprf-link-director-screen-dark.jpg" alt="SlapRF Link Race Director Heat Control View on EdgeTX Radio" >}}

- Start, pause, or stop practice sessions and race heats from the start blocks.
- Trigger the start countdown and horn once every pilot is ready.
- Confirm heat finishes and advance the bracket to the next heat without walking back to the table.

## What You Need

| Requirement | Details |
| :--- | :--- |
| Radio | An EdgeTX radio with a built-in ExpressLRS Wi-Fi backpack, including color touch radios (RadioMaster TX16S, TX15) and compact monochrome radios (RadioMaster Boxer, Zorro). |
| Venue Wi-Fi | Any standard `2.4 GHz` Wi-Fi router or phone hotspot shared with the device running the SlapRF app. |
| First-Time Install | About 3 minutes in your web browser using the [Radio Flasher](../flashing-and-installation/) and a USB-C data cable. |

## Next Steps

{{< cards cols="3" >}}
  {{< card link="../flashing-and-installation" title="Flashing & Installation" icon="lightning-bolt" subtitle="Update your radio's Wi-Fi backpack and install the radio app from your browser." >}}
  {{< card link="../first-time-setup" title="First-Time Setup" icon="wifi" subtitle="Join the venue Wi-Fi and link your radio to your pilot profile." >}}
  {{< card link="../web-portal-and-security" title="Web Portal & Security" icon="shield-check" subtitle="Manage saved Wi-Fi networks, wireless updates, and radio settings." >}}
{{< /cards >}}
