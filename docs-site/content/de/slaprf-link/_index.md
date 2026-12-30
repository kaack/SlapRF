---
title: "SlapRF Link"
linkTitle: "SlapRF Link"
description: "SlapRF Link verbindet Piloten von der Startlinie aus mit der SlapRF App: über Goggles Link, Radio Link und Mobile Link."
weight: 5
sidebar:
  open: true
---

SlapRF Link verbindet Piloten von der Startlinie aus mit der SlapRF App. Es besteht aus drei Teilen. Du kannst unter **Optionen -> SlapRF Link** jede beliebige Kombination davon einschalten:

| Link | Läuft auf | Was Piloten bekommen |
| :--- | :--- | :--- |
| **Goggles Link** | HDZero Goggles mit ExpressLRS Backpack | Countdown-Signale, Rundenzeiten und Zielergebnisse im OSD der Brille. |
| **Radio Link** | EdgeTX-Fernsteuerungen mit integriertem ExpressLRS | Eine Lua-App für Check-in, Rundenzeiten, Lauf-Warteliste, VTX-Kanalsynchronisierung und komplette Rennsteuerung über die Fernsteuerung. |
| **Mobile Link** | Jeder Handy-Browser im Strecken-WLAN | Dieselben Pilotenbildschirme wie in der Lua-App, geöffnet per QR-Code-Scan. |

Teste die Apps für Fernsteuerung und Handy im Browser unter [slaprf.link](https://slaprf.link) zusammen mit [slaprf.app](https://slaprf.app) in einem zweiten Tab.

## Hier starten

{{< cards cols="2" >}}
  {{< card link="overview" title="Übersicht" icon="book-open" subtitle="Erfahre, wie Piloten und Rennleiter Fernsteuerungen, Handys und Brillen an der Strecke nutzen." >}}
  {{< card link="pilot-link-settings" title="Optionen & Pilot Link" icon="adjustments" subtitle="Schalte jeden Link ein und überwache, kontaktiere und benachrichtige verbundene Piloten." >}}
  {{< card link="authentication-and-pairing" title="Authentifizierung & Kopplung" icon="lock-closed" subtitle="Verstehe die Anmeldung per Bindephrase, Kopplung, Pilotenwechsel, Abmeldung und Entkoppeln." >}}
{{< /cards >}}

## Radio Link

{{< cards cols="2" >}}
  {{< card link="supported-radios" title="Unterstützte Fernsteuerungen" icon="device-mobile" subtitle="Prüfe, welche EdgeTX-Fernsteuerungen mit Farb-Touchscreen oder Monochrom-Display mit SlapRF Link funktionieren." >}}
  {{< card link="flashing-and-installation" title="Flashen & Installation" icon="lightning-bolt" subtitle="Flashe die integrierten ExpressLRS-TX- und Backpack-Chips deiner Fernsteuerung und installiere die Lua-App über den Browser." >}}
  {{< card link="first-time-setup" title="Ersteinrichtung" icon="wifi" subtitle="Verbinde dich mit dem lokalen WLAN und verknüpfe deine Fernsteuerung mit deinem Pilotenprofil." >}}
  {{< card link="controls-and-navigation" title="Steuerung & Navigation" icon="cursor-click" subtitle="Lerne, wie der neonfarbene Fokusrahmen, das Scrollrad und die Listennavigation mit ENTER und RTN funktionieren." >}}
  {{< card link="backpack-web-portal" title="Backpack-Webportal" icon="globe-alt" subtitle="Verwalte gespeicherte WLAN-Netzwerke, kabellose Updates und Einstellungen der Fernsteuerung." >}}
  {{< card link="running-events-as-director" title="Events als Rennleiter steuern" icon="flag" subtitle="Weise Rennleiter zu, öffne Sessions von der Startlinie aus und wechsle zwischen Rennleiter- und Pilotenansicht." >}}
  {{< card link="director-switches" title="Rennleiter-Schalter" icon="adjustments" subtitle="Belege physische Schalter oder logische EdgeTX-Schalter für Laufstarts mit aufgesetzter Brille und Not-Stopps." >}}
{{< /cards >}}

## Mobile Link

{{< cards cols="2" >}}
  {{< card link="pilot-companion" title="Mobile Link Übersicht" icon="device-mobile" subtitle="Ermögliche Piloten Check-in, VTX-Kanalwahl, Lauf-Warteliste und gesprochene Rundenzeiten in jedem Handy-Browser." >}}
  {{< card link="mobile-link-guide" title="Mobile Link verwenden" icon="cursor-click" subtitle="Anmeldung Schritt für Schritt und ein Rundgang durch alle Trainings- und Rennbildschirme auf dem Handy." >}}
  {{< card link="link-sim" title="SlapRF Link Sim" icon="desktop-computer" subtitle="Simuliere Fernsteuerungen, Handys und Tablets nebeneinander im Browser." >}}
{{< /cards >}}
