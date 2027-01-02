---
title: "Steuerung & Navigation"
linkTitle: "Steuerung & Navigation"
description: "Bediene die SlapRF-Link-Lua-App einhändig per Scrollrad, RTN-Taste oder Farb-Touchscreen mit zweistufiger Listennavigation."
weight: 9
audience: [pilots, race_directors, practice_directors]
---

Du kannst jeden Bildschirm der Lua-App **SlapRF Link** einhändig mit dem **Scrollrad** und der Taste `RTN` deiner Fernsteuerung bedienen. Auf Fernsteuerungen mit Farb-Touchscreen kannst du Schaltflächen und Zeilen auch direkt antippen.

## Physische Bedienelemente & Touchscreen

| Bedienelement | Funktion |
| :--- | :--- |
| **Scrollrad (drehen)** | Bewegt den Fokus über die Steuerelemente des aktuellen Bildschirms oder scrollt durch die Zeilen einer aktiven Liste. |
| **`ENTER` (Scrollrad drücken)** | Aktiviert die fokussierte Schaltfläche, wechselt in eine fokussierte Liste oder Grafik oder wählt die markierte Zeile aus. |
| **`RTN`** | Verlässt eine aktive Liste, Grafik oder ein Dialogfenster. Auf oberster Seitenebene kehrt die Taste zum vorherigen Bildschirm zurück. |
| **`PAGE>` / `PAGE<`** | Springt auf Bildschirmen mit mehreren Tabs wie Strecken-Setup und Rangliste direkt zwischen den Tabs. |
| **Touchscreen** | Tippt Schaltflächen, Tabs oder Listenzeilen auf Farb-Touch-Fernsteuerungen direkt an oder zieht Listen nach oben und unten. |

## Fokus-Anzeige ablesen

Beim Drehen des Scrollrads wandert eine Fokus-Markierung mit, die zeigt, welches Element beim Drücken von `ENTER` reagiert:

- **Farbdisplays**: Ein **neonfarbener Volt-Rahmen** umrandet die aktive Schaltfläche, den Tab, das Listenfeld oder die Zeile, ergänzt durch einen Volt-Balken am linken Rand fokussierter Karten.
- **Monochrom-Displays**: Listenfelder auf oberster Ebene zeigen einen **durchgezogenen Rechteckrahmen** und aktive untere Schaltflächen werden invertiert dargestellt. Innerhalb einer Liste erscheint die aktive Zeile als **gefüllter invertierter Balken**.

## Bildschirme mit Listen bedienen

Viele Bildschirme kombinieren eine scrollbare Liste mit Aktionsschaltflächen darunter, etwa `Scan`, `Saved` und `More`. SlapRF Link trennt Seitenfokus und Listenscrollen in zwei Ebenen:

{{< themed-image light="/images/slaprf-link-navigation.gif" dark="/images/slaprf-link-navigation-dark.gif" alt="Zweistufige Listen- und Steuerelement-Navigation auf EdgeTX-Farbfernsteuerungen" >}}

1. **Zwischen Seitenelementen wechseln**: Beim Öffnen eines Bildschirms liegt der Fokus auf dem äußeren **Listenfeld**. Drehe das Scrollrad, um zwischen Listenfeld und Schaltflächen zu wechseln.
2. **In die Liste wechseln**: Drücke bei markiertem äußerem Listenfeld `ENTER`. Der Fokus springt auf die erste Zeile innerhalb der Liste. Drehe das Scrollrad zum Durchblättern der Zeilen und drücke `ENTER`, um eine Zeile auszuwählen.
3. **Liste wieder verlassen**: Drücke einmal `RTN`, um die Liste zu verlassen und den Fokus zurück auf das äußere Listenfeld zu setzen. Drücke ein zweites Mal `RTN`, um zum vorherigen Bildschirm zurückzukehren.

> [!TIP]
> Die untere Statusleiste auf Farbdisplays zeigt deine aktuelle Fokusebene an: **`ENTER list to scroll`** außerhalb einer Liste und **`ENTER select | RTN exit list`** innerhalb einer Liste. Auf Touchscreen-Fernsteuerungen wählst du jede sichtbare Zeile mit einem einzigen Tippen direkt aus.

### Listenfokus auf Monochrom-Displays

Monochrom-Fernsteuerungen wie die RadioMaster Boxer folgen demselben Muster mit `ENTER` zum Hineinwechseln und `RTN` zum Verlassen:

{{< themed-image light="/images/slaprf-link-mono-navigation.png" dark="/images/slaprf-link-mono-navigation-dark.png" alt="Listenfeld-Fokus im Vergleich zur Zeilenauswahl auf monochromen EdgeTX-Fernsteuerungen" >}}

## Grafiken & Menüstile

- **RSSI-Durchflug-Editor**: Markiere den Rahmen des Signalverlaufs und drücke `ENTER`, um hineinzugehen. Drehe das Scrollrad, um durch die `5.8 GHz`-RSSI-Kurve zu fahren oder eine ausgewählte Durchflug-Markierung zu verschieben, und drücke `RTN`, um zurück zur Werkzeugleiste zu wechseln.
- **Karussell- oder Listen-Hauptmenü**: Sowohl Farb- als auch Monochrom-Fernsteuerungen bieten ein großes Icon-Menü (`Carousel`) und ein kompaktes Listenmenü (`List`). Wechsle zwischen beiden unter `Settings -> Menu Style`.
- **Sicherheitssperre im Armed-Zustand**: Wenn dein Quad armed ist, während SlapRF Link geöffnet ist, sperrt die App interaktive Bedienelemente, damit versehentliche Eingaben im Flug weder Kanäle ändern noch einen Lauf stoppen.
