---
title: Übersicht
weight: 1
audience: [pilots, race_directors, practice_directors]
---

Bei den meisten Trainings und Clubrennen fliegen Piloten einen Akku, ziehen die Brille ab und laufen zum Laptop am Zeitnahmetisch, nur um ihre Rundenzeiten zu prüfen, den nächsten Lauf nachzusehen oder die nächste Runde zu starten.

**SlapRF Link** bringt SlapRF direkt auf das Display der EdgeTX-Fernsteuerung in deinen Händen oder auf das Handy in deiner Tasche. Deine Fernsteuerung oder dein Handy verbindet sich über WLAN mit der SlapRF App am Tisch. So checken Piloten vom Stuhl aus ein, reihen sich in die Warteschlange ein und lesen ihre Runden ab, während Rennleiter das gesamte Event direkt von der Startlinie aus steuern.

Du kannst die Apps für Fernsteuerung und Handy direkt im Browser unter [slaprf.link](https://slaprf.link) zusammen mit [slaprf.app](https://slaprf.app) in einem zweiten Tab ausprobieren oder weitere [slaprf.link](https://slaprf.link)-Tabs öffnen, um mehrere Piloten gleichzeitig zu simulieren.

{{< tabs >}}
  {{< tab name="Radio Link (EdgeTX-Fernsteuerung)" >}}
  {{< themed-image light="/images/slaprf-setup-link.jpg" dark="/images/slaprf-setup-link-dark.jpg" alt="SlapRF Link Aufbau mit EdgeTX-Fernsteuerung" >}}
  {{< /tab >}}
  {{< tab name="Mobile Link (Handy oder Tablet)" >}}
  {{< themed-image light="/images/slaprf-setup-mobile-link.jpg" dark="/images/slaprf-setup-mobile-link-dark.jpg" alt="SlapRF Mobile Link Aufbau mit Handy und Tablet" >}}
  {{< /tab >}}
{{< /tabs >}}

## Drei Wege zur Verbindung

SlapRF Link funktioniert mit drei Arten von Piloten-Ausrüstung:

- **Radio Link**: Verbindet unterstützte EdgeTX-Fernsteuerungen mit integriertem ExpressLRS über das lokale WLAN. Piloten lesen Runden ab und synchronisieren VTX-Kanäle direkt an der Fernsteuerung, und Rennleiter steuern Läufe von der Startlinie aus.
- **Mobile Link**: Öffnet dieselben Pilotenbildschirme in jedem Handy-Browser im Strecken-WLAN. Ideal für Gastpiloten, Piloten ohne unterstützte Fernsteuerung oder alle, die in den Pits einen größeren Bildschirm wünschen.
- **Goggles Link**: Sendet Countdown-Signale, Rundenzeiten und Zielergebnisse über einen verbundenen SlapRF Hub direkt an das HDZero Goggles OSD.

Ein Pilot kann alle drei gleichzeitig nutzen. SlapRF erkennt jedes Gerät an derselben ExpressLRS-Bindephrase, sodass sich alle beim selben Pilotenprofil anmelden. Siehe [Pilotenidentität & Kopplung](../authentication-and-pairing/).

## Zusammenspiel der Komponenten

Unterstützte ExpressLRS-Fernsteuerungen besitzen zwei integrierte Chips: den **ExpressLRS TX**-Chip und den **ELRS Backpack**-Chip. SlapRF Link nutzt beide Chips gemeinsam. Der Radio-Flasher aktualisiert beide Chips in einem einzigen USB-Durchgang und behält deine bestehende Bindephrase sowie deine ExpressLRS-Einstellungen bei. Lade die Lua-App auf deine SD-Karte, und deine Fernsteuerung verbindet sich über das lokale WLAN direkt mit der SlapRF App.

```mermaid
flowchart LR
    subgraph FlightLine["Startlinie"]
        Radio["<b>Deine EdgeTX-Fernsteuerung</b><br/>Piloten-Login &amp; Rennsteuerung"]
        Phone["<b>Dein Handy</b><br/>Mobile Link"]
    end

    subgraph Bench["Zeitnahmetisch"]
        App["<b>SlapRF App</b><br/>Smartphone, Tablet oder Laptop"]
    end

    subgraph Track["FPV-Strecke"]
        Gates["<b>Gate-Timer</b><br/>Start / Ziel &amp; Splits"]
    end

    Radio <-->|"Lokales WLAN"| App
    Phone <-->|"Lokales WLAN"| App
    App <-->|"BLE, WLAN, USB oder PoE"| Gates
```

## Für Piloten: Einchecken und Runden verfolgen

Jeder Pilot bringt seine Fernsteuerung mit an die Strecke. Die Lua-App macht sie zur persönlichen Pit-Anzeige und zum eigenständigen Check-in-Bildschirm:

{{< themed-image light="/images/slaprf-link-pilot-screen.jpg" dark="/images/slaprf-link-pilot-screen-dark.jpg" alt="Pilotenansicht My Practice in der EdgeTX-Lua-App" >}}

- **Automatische Anmeldung**: Deine Fernsteuerung hat bereits ihre eigene ExpressLRS-Bindephrase. Öffnest du die Lua-App, erkennt SlapRF deine Fernsteuerung und meldet dich automatisch in deinem Pilotenprofil an.
- **Eigenständiger Check-in**: Sieh das aktive Training oder Rennen direkt auf deiner Fernsteuerung und tritt von deinem Stuhl aus bei.
- **Sofortiges Runden-Feedback**: Hör deine Rundenzeiten beim Fliegen über den Lautsprecher der Fernsteuerung. Nach dem Landen und Disarmen schaust du auf dein Display und prüfst jede Runde deines Akkus neben deiner persönlichen Bestzeit.
- **Laufplan und Warteschlange an der Startlinie**: Prüfe deinen nächsten Lauf und deinen zugewiesenen Videokanal. Markiere dich als **Bereit**, damit der Rennleiter dich einreihen kann, oder stelle dich bei einer offenen Qualifikation im ZippyQ-Stil direkt über die Fernsteuerung in die Warteschlange.
- **VTX-Kanal mit einem Tipp senden**: Sende deinen zugewiesenen Renn-Videokanal direkt aus der Lua-App an deinen Quad.

Piloten ohne unterstützte Fernsteuerung bekommen dieselben Bildschirme im Handy-Browser mit [Mobile Link](../pilot-companion/).

## Für Rennleiter: Die Strecke von der Startlinie aus leiten

Ein Rennen zu leiten fesselt sonst oft eine Person den ganzen Tag hinter einen Laptop-Tisch. Mit der Lua-App lässt der Rennleiter den Laptop am Tisch stehen, stellt sich an die Startlinie, fliegt seine eigenen Läufe mit und steuert den Zeitplan direkt über seine Fernsteuerung:

{{< themed-image light="/images/slaprf-link-director-screen.jpg" dark="/images/slaprf-link-director-screen-dark.jpg" alt="Rennleiter-Ansicht zur Laufsteuerung in der EdgeTX-Lua-App" >}}

- Starte, pausiere oder stoppe Trainingssessions und Rennläufe direkt von den Startblöcken aus.
- Löse den Start-Countdown per Schalter aus, sobald alle Piloten bereit sind.
- Bestätige Lauf-Ergebnisse und schalte den Turnierbaum zum nächsten Lauf weiter.

## Was du brauchst

| Voraussetzung | Details |
| :--- | :--- |
| Fernsteuerung | Eine [unterstützte EdgeTX-Fernsteuerung](../supported-radios/) mit integriertem ExpressLRS, darunter neuere Fernsteuerungen mit großem Farbdisplay und Monochrom-Fernsteuerungen mit ausreichend großem Display wie die RadioMaster Boxer. Für Mobile Link nicht nötig. |
| Handy | Ein beliebiges Android- oder iOS-Handy mit aktuellem Browser, für Mobile Link. |
| Lokales WLAN | Ein beliebiges `2.4 GHz`-WLAN, das mit dem Gerät der SlapRF App geteilt wird, etwa ein Smartphone-Hotspot, Laptop-Hotspot, Heim-WLAN oder Event-WLAN. |
| Erstinstallation | Etwa 3 Minuten im Webbrowser mit dem [Radio-Flasher](../flashing-and-installation/) und einem USB-C-Datenkabel. Mobile Link braucht keine Installation. |

## Nächste Schritte

{{< cards cols="2" >}}
  {{< card link="../pilot-link-settings" title="Optionen & Pilot Link" icon="adjustments" subtitle="Schalte Goggles Link, Radio Link und Mobile Link ein und verwalte verbundene Piloten." >}}
  {{< card link="../supported-radios" title="Unterstützte Fernsteuerungen" icon="device-mobile" subtitle="Prüfe, welche EdgeTX-Fernsteuerungen mit Farb-Touchscreen und Monochrom-Display mit SlapRF Link laufen." >}}
  {{< card link="../flashing-and-installation" title="Flashen & Installation" icon="lightning-bolt" subtitle="Flashe die ExpressLRS TX- und Backpack-Chips deiner Fernsteuerung und lade die Lua-App aus dem Browser." >}}
  {{< card link="../first-time-setup" title="Ersteinrichtung" icon="wifi" subtitle="Verbinde deine EdgeTX-Fernsteuerung oder dein Handy mit dem Strecken-WLAN und verknüpfe dein Pilotenprofil." >}}
  {{< card link="../running-events-as-director" title="Events als Rennleiter steuern" icon="flag" subtitle="Weise Rennleiter zu, öffne Sessions an der Startlinie und wechsle zwischen Rennleiter- und Pilotenansicht." >}}
  {{< card link="../mobile-link-guide" title="Mobile Link verwenden" icon="cursor-click" subtitle="Melde dich per Handy an und lerne jeden Trainings- und Rennbildschirm kennen." >}}
{{< /cards >}}
