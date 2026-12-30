---
title: Managing Laps, Crossings & Breaks
linkTitle: Managing Laps & Breaks
weight: 5
audience: [pilots, practice_directors, race_directors]
---

SlapRF stores raw gate crossings as the source of truth and computes laps dynamically. Every crossing edit, scratched lap, or pit-stop break recalculates split times and standings immediately without erasing recorded RSSI telemetry.

{{< themed-image light="images/lap-management-rssi.png" dark="images/lap-management-rssi-dark.png" alt="Three RSSI waveform edit cases: ignoring a false RF trigger, scratching a missed-gate lap, and inserting a battery-swap break" >}}

## Choose the Right Edit

| Flight Event | Edit Action | Effect on Neighboring Laps & Stats |
| :--- | :--- | :--- |
| **1. False RF Trigger (Short Lap)** | Ignore or delete the spurious **crossing**. | Skips the false mid-lap pass and merges the split back into the true lap time (`4.00s + 10.00s -> 14.00s`). |
| **2. Missed Gate on a Real Lap** | **Practice / Single-Lap Qualifier**: Scratch the lap.<br>**Heads-Up / Consecutive Qualifier**: Invalidate the crossing. | Scratching keeps both boundary crossings so neighboring laps stay exact (and breaks any consecutive streak). Invalidating the crossing merges `L2 + L3` into one longer lap (`23.00s`). |
| **3. Landing / Battery Swap** | Insert a **`Break`** (automatic via **`Max lap time`** or manual on the RSSI chart). | Ends the previous stint at the last gate pass, discards the bench gap, and treats the next pass after relaunch as a fresh start. |

## Practice

Open **Practice -> Review** to edit laps for the selected pilot:

- **Scratch or restore a lap**: Click **Scratch lap** on a row to drop a missed-gate lap from `Best` and `Avg` while keeping adjacent laps unchanged. Click **Restore lap** to undo.
- **Edit crossings on the RSSI chart**: Click **RSSI** on a row and click the **Lock** icon to unlock editing. Click **`×`** to delete a false spike, drag a marker to a peak, or click **`+`** to add a missed pass.
- **Add or remove a Break**: Click **RSSI** on a long lap and click **Break** in the modal header, or set **Max lap time** in **Practice -> Track** to split pit stops automatically. Click remove on any `Break` row in **Review** to rejoin stints.

## Races

Edit laps in **Race -> Control** during a heat or in **Race -> Review** after a heat (if a heat is **Confirmed**, switch its toggle back to **Review** first):

- **Click a lap chip**: Click any lap chip on a pilot's row to toggle it. In **Single Fastest Lap** qualifiers, this scratches only that lap; in **Consecutive-Lap** qualifiers and **Heads-Up** races, it merges the pass into the next lap.
- **Edit the RSSI chart**: Click the signal icon next to a pilot's callsign in **Heat Review** to ignore or delete a false RF spike, drag a marker onto the peak, or click **`+`** to add a missed pass, then click **Save**.
- **Set pilot status**: Open the marshal menu on a pilot's row to apply `DNF`, `DNS`, `DQ`, or a time penalty, then switch the heat to **Confirmed**.
