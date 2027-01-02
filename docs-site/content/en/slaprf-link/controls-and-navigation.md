---
title: Controls & Navigation
weight: 9
audience: [pilots, race_directors, practice_directors]
---

You can operate every screen in the **SlapRF Link** Lua app one-handed with your radio's **jog wheel** and **RTN** button. On color touchscreen radios, you can also tap any button or row directly.

## Physical Controls & Touchscreen

| Control | What it does |
| :--- | :--- |
| **Jog Wheel (Roll)** | Moves focus across the controls on the current screen, or scrolls through rows inside an active list. |
| **ENTER (Press Wheel)** | Activates the focused button, steps inside a focused list or graph, or selects the highlighted row. |
| **RTN** | Steps out of an active list, graph, or modal. From the top-level page controls, returns to the previous screen. |
| **`PAGE>` / `PAGE<`** | Jumps directly between tabs on multi-tab screens such as Track Setup and Standings. |
| **Touchscreen** | Taps any button, tab, or list row directly on color touch radios, or drags up and down to scroll lists. |

## Reading the Focus Indicator

Rolling the jog wheel moves a focus highlight that shows which control responds when you press **ENTER**:

- **Color screens**: A **neon Volt border** outlines the active button, tab, list box, or row, with a matching Volt bar along the left edge of focused cards.
- **Monochrome screens**: Top-level list boxes show a **solid rectangular outline** and active bottom buttons invert. Inside a list, the active row highlights as a **solid inverted bar**.

## Navigating Screens with Lists

Many screens pair a scrollable list with action buttons below it, such as **Scan**, **Saved**, and **More**. SlapRF Link separates page focus from list scrolling into two levels:

{{< themed-image light="/images/slaprf-link-navigation.gif" dark="/images/slaprf-link-navigation-dark.gif" alt="Two-Level List and Control Navigation on Color EdgeTX Radios" >}}

1. **Move across page controls**: When a screen opens, focus starts on the outer **list box**. Roll the jog wheel to move between the list box and the buttons on the screen.
2. **Step inside the list**: With the outer list box highlighted, press **ENTER**. Focus moves to the first row inside the list. Roll the jog wheel to scroll through the rows, and press **ENTER** on a row to select it.
3. **Step back out**: Press **RTN** once to leave the list and return focus to the outer list box. Press **RTN** a second time to return to the previous screen.

> [!TIP]
> The bottom status bar on color screens shows your current focus level: **`ENTER list to scroll`** outside a list, and **`ENTER select | RTN exit list`** inside a list. On touchscreen radios, tap any visible row directly to select it in one tap.

### Monochrome List Focus

Monochrome radios such as the RadioMaster Boxer follow the same **ENTER** to step in and **RTN** to step out pattern:

{{< themed-image light="/images/slaprf-link-mono-navigation.png" dark="/images/slaprf-link-mono-navigation-dark.png" alt="List Box Focus vs Inside-List Row Selection on Monochrome EdgeTX Radios" >}}

## Graphs & Menu Styles

- **RSSI Crossing Editor**: Highlight the waveform frame and press **ENTER** to step inside. Roll the jog wheel to pan across the `5.8 GHz` RSSI trace or move a selected crossing marker, then press **RTN** to step back out to the toolbar buttons.
- **Carousel vs. List Main Menu**: Both color and monochrome radios include a large icon **Carousel** menu and a compact **List** menu. Switch between them under **Settings -> Menu Style**.
- **Safety Lock While Armed**: If your quad is armed while SlapRF Link is open, the app locks interactive controls so accidental inputs cannot change channels or stop a heat mid-flight.
