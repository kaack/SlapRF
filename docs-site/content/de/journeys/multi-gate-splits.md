---
title: Multi-Gate-Sektorzeiten
linkTitle: Multi-Gate-Splits
weight: 2
audience: [practice_directors, race_directors]
---

Ein einzelnes Gate misst die gesamte Rundenzeit. Mit zusätzlichen drahtlosen Spoke-Timern entlang der Strecke teilst du jede Runde in Sektorzeiten auf und siehst genau, in welchem Abschnitt du Zeit gewinnst oder verlierst.

## Funktionsweise von Sektorzeiten

Stehen Timer an aufeinanderfolgenden Gates entlang des Kurses, misst SlapRF jeden Sektor einzeln und schließt die Gesamtrunde am Start-/Ziel-Gate ab:

| Streckenabschnitt | Erfasste Sektorzeit |
| :--- | :--- |
| Start / Ziel -> Gate 2 | Sektor 1 (`S1`) |
| Gate 2 -> Gate 3 | Sektor 2 (`S2`) |
| Letztes Gate -> Start / Ziel | Letzter Sektor + abgeschlossene Rundenzeit |

Jeder Spoke überträgt seine `5.8 GHz`-Signalwerte per `2.4 GHz`-Funk an den Hub, während der Hub die Uhren aller Spokes synchron hält.

## Streckenaufbau

{{% steps %}}

### Spokes flashen

Vergib über den [Firmware-Flasher](../../hardware/flashing) oder den integrierten **Flasher** in der App für jedes Spoke-Board eine eindeutige Kennung von `T1` bis `T6` auf derselben Firmware-Version wie dein Hub. Spokes nutzen in allen Hub-Modi dieselbe universelle Firmware.

### Timer platzieren

Platziere im Bluetooth-, WLAN- oder PoE-Modus deinen Hub am Start-/Ziel-Gate und verteile die Spokes an den Sektor-Gates auf der Strecke. Lasse im USB-Modus den Hub am Tisch mit deinem Computer oder Smartphone verbunden, stelle `T1` an Start / Ziel und platziere weitere Spokes an den Sektor-Gates. Wenn der Hub am Tisch erhöht auf einem Tisch oder einer Kiste statt im feuchten Gras steht, verbessert sich die Funkreichweite.

### Gate-Reihenfolge festlegen

Öffne **Netzwerk** und prüfe, ob der Hub und alle eingeschalteten Spokes `Online` melden. Öffne **Training** oder **Rennen**, wechsle zum Tab **Strecke**, ziehe deine aktiven Timer in Flugrichtung auf die Streckenlinie und klicke auf die Zielflagge unter deinem Start-/Ziel-Gate. Jede Trainingssession und jedes Rennen speichert seine Gate-Reihenfolge unabhängig.

### Losfliegen

Tippe in deiner **Trainingssession** auf **Start**:
- **Im KI-Modus**: Fliege ohne Einzelkalibrierung direkt durch alle Gates. Siehe [KI-Erkennung & Training](../ai-crossing-detection).
- **Im DSP-Modus**: Fliege 2 bis 3 vollständige Runden durch alle Gates. Öffne **Signale**, wähle einen beliebigen Timer-Chip und ziehe die Regler **Eintritt** und **Austritt** oder tippe auf **Kalibrieren**.

{{% /steps %}}

## Sektorzeiten auswerten

Öffne nach einem Akku die Tabs **Runden** und **Trends** im Training, um deine Splits zu analysieren:

| Ansicht | Inhalt |
| :--- | :--- |
| Rundentabelle | Nebeneinander dargestellte Sektorzeiten jeder Runde samt theoretischer Bestrunde. |
| Sektorkonstanz | Streuungsdiagramme pro Sektor zeigen, welches Hindernis oder welche Kurve über den Akku am meisten Zeit kostet. |
| Feinabstimmung pro Gate | Wähle in **Signale** einen einzelnen Timer-Chip aus, um ein besonders enges oder schnelles Gate anzupassen, ohne die übrige Strecke zu verändern. |
