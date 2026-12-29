---
title: "Mobile Link (Handy-App für Piloten)"
linkTitle: "Mobile Link (Handy-App)"
description: "Eigenständiger Piloten-Check-in, VTX-Kanalwahl, ZippyQ-Warteliste und gesprochene Rundenzeiten direkt im Handy-Browser."
weight: 9
---

**Mobile Link** bietet jedem Piloten auf Android oder iOS denselben eigenständigen **SlapRF Link**-Check-in, die Videokanalwahl, die Lauf-Warteliste und gesprochene Rundenzeiten direkt im Browser auf dem Smartphone.

Du kannst Mobile Link online unter [slaprf.fly](https://slaprf.fly) zusammen mit [slaprf.app](https://slaprf.app) und [slaprf.link](https://slaprf.link) in weiteren Browser-Tabs testen.

## Wann Mobile Link sinnvoll ist

- Ein Pilot fliegt eine kompakte Fernsteuerung oder ein System ohne ExpressLRS und möchte sich trotzdem selbst anmelden, in die ZippyQ-Warteliste einreihen und Rundenzeiten per Ohrhörer hören.
- Ein Gastpilot kommt zum Training oder Clubrennen und möchte sofort teilnehmen, indem er einen QR-Code mit der Handykamera scannt.
- Ein Pilot nutzt bereits **Radio Link** auf seiner EdgeTX-Fernsteuerung und lässt zusätzlich sein Handy in den Pits offen, um den Rundenverlauf und die Rangliste zu prüfen. Beide Geräte können gleichzeitig mit demselben Pilotenplatz verbunden sein.

## Verbindung an der Strecke

1. Aktiviere auf dem Timing-Laptop, Tablet oder Smartphone unter **Einstellungen -> SlapRF Link** die Option **Mobile Link**.
2. Öffne in der Seitenleiste **Pilot Link** und klicke auf **Mobile Link QR**.
3. Verbinde das Smartphone des Piloten mit demselben Strecken-WLAN oder Hotspot wie den SlapRF-Timer.
4. Scanne den QR-Code mit der Kamera-App des Handys, um `http://<timer-ip>:8090/fly/` zu öffnen.
5. Gib deine **ExpressLRS-Bindephrase** ein (oder ein eigenes Kennwort mit mindestens 6 Zeichen, falls du kein ExpressLRS nutzt) und tippe auf **Weiter**. Dein Browser berechnet lokal die 6-Byte-UID und sendet die Phrase nicht als Identitäts-Header.
6. Wähle dein Callsign aus der Pilotenliste oder tippe auf **Pilot hinzufügen**, um einen neuen Platz anzulegen.

## Funktionen für Piloten

| Modus | Möglichkeiten in Mobile Link |
| :--- | :--- |
| **Training** | Einen `5.8 GHz`-VTX-Kanal wählen oder teilen, Flug- oder Pit-Status umschalten, **Letzte Runde**, **Bestzeit**, **3-Serie** und **Schnitt** prüfen sowie eigene Runden im **Verlauf** streichen oder löschen. |
| **Rennen** | Zugewiesenen Lauf, Kanal und Countdown sehen, sich **Bereit** melden, freie **ZippyQ**-Plätze in der **Warteliste** belegen und die Live-**Rangliste** verfolgen. |
| **Taschen-Audio** | Verzögerungsarme Durchflugtöne, gesprochene Rundenzeiten, Bestzeit-Hinweise sowie Aufrufe für `Bereithalten`, `Jetzt dran` und `Not-Stopp` über Kopfhörer oder Handylautsprecher hören. |

## Netzwerk-Isolierung nur für Piloten

Sobald **Mobile Link** eingeschaltet ist, öffnet SlapRF im lokalen Netzwerk automatisch einen abgeschirmten Piloten-Zugang:

- Geräte im Strecken-WLAN erreichen ausschließlich `/fly/` sowie den binären Piloten-Endpunkt (`/v1/radio/*`).
- Wird `/fly/` aus der Adresse entfernt, leitet der Server sofort zurück auf `/fly/`.
- Alle Rennleiter-Seiten und `/v1/*`-Verwaltungs-APIs bleiben auf den Timing-Rechner beschränkt, solange die vollständige LAN-Freigabe nicht ausdrücklich aktiviert wird.

Details dazu, wie die Anmeldung per ExpressLRS-Bindephrase, die Kopplung sowie **Wechseln**, **Abmelden** und **Entkoppeln** bei aktivierter oder deaktivierter **Authentifizierung** funktionieren, findest du unter [Authentifizierung & Piloten-Kopplung](../authentication-and-pairing/).
