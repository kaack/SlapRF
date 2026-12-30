---
title: "Übersicht"
linkTitle: "Übersicht"
description: "Erfahre, wie SlapRF Link Piloten-Check-in, Rundenzeiten, VTX-Kanalsynchronisierung und komplette Rennsteuerung auf deine EdgeTX-Fernsteuerung bringt."
weight: 1
---

Bei den meisten Trainings und Clubrennen fliegen Piloten einen Akku, setzen die Brille ab und laufen zum Laptop am Zeitnahmetisch, nur um ihre Rundenzeiten zu prüfen, den nächsten Lauf nachzusehen oder die nächste Runde zu starten.

**SlapRF Link** bringt SlapRF direkt auf das Display der EdgeTX-Fernsteuerung in deinen Händen oder auf das Handy in deiner Tasche. Deine Fernsteuerung oder dein Handy verbindet sich per WLAN mit der SlapRF App am Tisch: Piloten checken vom Stuhl aus ein, reihen sich in die Warteschlange ein und lesen ihre Runden ab, während Rennleiter das gesamte Event direkt von der Startlinie aus steuern.

Du kannst die Apps für Fernsteuerung und Handy direkt im Browser unter [slaprf.link](https://slaprf.link) zusammen mit [slaprf.app](https://slaprf.app) in einem zweiten Tab ausprobieren oder mehrere [slaprf.link](https://slaprf.link)-Tabs öffnen, um mehrere Piloten gleichzeitig zu simulieren.

{{< themed-image light="/images/slaprf-setup-link.jpg" dark="/images/slaprf-setup-link-dark.jpg" alt="SlapRF Link Steuerung über die EdgeTX-Fernsteuerung" >}}

## Drei Wege zur Verbindung

| Link | Gerät | Ideal für |
| :--- | :--- | :--- |
| **Radio Link** | EdgeTX-Fernsteuerung mit integriertem ExpressLRS | Piloten, die Runden, Laufstatus und VTX-Synchronisierung auf der Fernsteuerung in ihren Händen sehen wollen, und Rennleiter, die das Event von der Startlinie aus steuern. |
| **Mobile Link** | Jeder Handy-Browser im Strecken-WLAN | Piloten ohne unterstützte Fernsteuerung, Gastpiloten und Piloten, die in den Pits einen größeren Bildschirm wollen. |
| **Goggles Link** | HDZero Goggles mit ExpressLRS Backpack | Countdown-Signale und Rundenzeiten im OSD während des Flugs. |

Ein Pilot kann alle drei gleichzeitig nutzen. Jeder Link erkennt den Piloten an derselben ExpressLRS-Bindephrase, daher melden sich alle beim selben Pilotenprofil an. Siehe [Authentifizierung & Piloten-Kopplung](../authentication-and-pairing/).

## Zusammenspiel der Komponenten

Unterstützte ExpressLRS-Fernsteuerungen besitzen zwei integrierte Chips: den **ExpressLRS TX**-Chip und den **ELRS Backpack**-Chip. SlapRF Link nutzt beide Chips gemeinsam. Der Radio-Flasher aktualisiert beide Chips in einem einzigen USB-Durchgang und lässt deine bestehende Bindephrase sowie deine ExpressLRS-Einstellungen unangetastet. Lade anschließend die Lua-App auf die SD-Karte und deine Fernsteuerung verbindet sich über das lokale WLAN direkt mit der SlapRF App.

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

Jeder Pilot bringt seine Fernsteuerung mit an die Strecke. Die Lua-App macht diese Fernsteuerung zur persönlichen Pit-Anzeige und zum eigenständigen Check-in-Bildschirm:

{{< themed-image light="/images/slaprf-link-pilot-screen.jpg" dark="/images/slaprf-link-pilot-screen-dark.jpg" alt="Pilotenansicht My Practice in der EdgeTX-Lua-App" >}}

- **Automatische Anmeldung**: Deine Fernsteuerung besitzt bereits eine eigene ExpressLRS-Bindephrase. Beim Öffnen der Lua-App erkennt SlapRF deine Fernsteuerung und meldet dich automatisch in deinem Pilotenprofil an.
- **Eigenständiger Check-in**: Sieh das aktive Training oder Rennen direkt auf deiner Fernsteuerung und tritt bequem vom Stuhl aus bei.
- **Sofortiges Runden-Feedback**: Lass dir deine Rundenzeiten im Flug über den Lautsprecher der Fernsteuerung ansagen. Nach dem Landen und Disarmen siehst du auf dem Display jede Runde deines Akkus zusammen mit deiner persönlichen Bestzeit (`PB`).
- **Laufplan und Warteschlange an der Startlinie**: Prüfe deinen nächsten Lauf und deinen zugewiesenen Videokanal. Markiere dich mit `Ready` als startklar für den Rennleiter oder reihe dich bei einer offenen Qualifikation im ZippyQ-Stil direkt über die Fernsteuerung ein.
- **VTX-Kanal per Tastendruck senden**: Übertrage deinen zugewiesenen Renn-Videokanal direkt aus der Lua-App auf deinen Quad.

Piloten ohne unterstützte Fernsteuerung erhalten dieselben Bildschirme im Handy-Browser mit [Mobile Link](../pilot-companion/).

## Für Rennleiter: Strecke von der Startlinie aus leiten

Die Rennleitung fesselt sonst oft eine Person den ganzen Tag an den Laptop-Tisch. Mit der Lua-App lässt der Rennleiter den Laptop am Tisch stehen, stellt sich an die Startlinie, fliegt seine eigenen Läufe mit und steuert den gesamten Zeitplan direkt über seine Fernsteuerung:

{{< themed-image light="/images/slaprf-link-director-screen.jpg" dark="/images/slaprf-link-director-screen-dark.jpg" alt="Rennleiter-Ansicht zur Laufsteuerung in der EdgeTX-Lua-App" >}}

- Starte, pausiere oder stoppe Trainingssessions und Rennläufe direkt von den Startblöcken aus.
- Löse den Start-Countdown per Schalter aus, sobald alle Piloten bereit sind.
- Bestätige beendete Läufe und schalte den Turnierbaum zum nächsten Lauf weiter.

## Was du brauchst

| Voraussetzung | Details |
| :--- | :--- |
| Fernsteuerung | Eine [unterstützte EdgeTX-Fernsteuerung](../supported-radios/) mit integriertem ExpressLRS, darunter aktuelle Modelle mit großem Farbdisplay sowie Monochrom-Fernsteuerungen mit ausreichend großem Display wie die RadioMaster Boxer. Für Mobile Link nicht nötig. |
| Handy | Ein beliebiges Android- oder iOS-Handy mit aktuellem Browser, für Mobile Link. |
| Lokales WLAN | Ein beliebiges `2.4 GHz`-WLAN, das mit dem Gerät der SlapRF App geteilt wird, etwa ein Smartphone-Hotspot, Laptop-Hotspot, Heim-WLAN oder Event-WLAN. |
| Erstinstallation | Rund 3 Minuten im Webbrowser mit dem [Radio-Flasher](../flashing-and-installation/) und einem USB-C-Datenkabel. Mobile Link braucht keine Installation. |

## Nächste Schritte

{{< cards cols="2" >}}
  {{< card link="../pilot-link-settings" title="Optionen & Pilot Link" icon="adjustments" subtitle="Schalte jeden Link ein und überwache verbundene Piloten." >}}
  {{< card link="../supported-radios" title="Unterstützte Fernsteuerungen" icon="device-mobile" subtitle="Prüfe, welche EdgeTX-Fernsteuerungen mit Farb-Touchscreen oder Monochrom-Display mit SlapRF Link funktionieren." >}}
  {{< card link="../flashing-and-installation" title="Flashen & Installation" icon="lightning-bolt" subtitle="Flashe die ExpressLRS-TX- und Backpack-Chips deiner Fernsteuerung und installiere die Lua-App über den Browser." >}}
  {{< card link="../first-time-setup" title="Ersteinrichtung" icon="wifi" subtitle="Verbinde dich mit dem lokalen WLAN und verknüpfe deine Fernsteuerung mit deinem Pilotenprofil." >}}
  {{< card link="../running-events-as-director" title="Events als Rennleiter steuern" icon="flag" subtitle="Weise Rennleiter zu, öffne Sessions von der Startlinie aus und wechsle zwischen Rennleiter- und Pilotenansicht." >}}
  {{< card link="../mobile-link-guide" title="Mobile Link verwenden" icon="cursor-click" subtitle="Melde dich per Handy an und lerne alle Trainings- und Rennbildschirme kennen." >}}
{{< /cards >}}
