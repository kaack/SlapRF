---
title: "Optionen & Pilot Link"
linkTitle: "Optionen & Pilot Link"
description: "Schalte Goggles Link, Radio Link und Mobile Link ein und benachrichtige verbundene Piloten über die Seite Pilot Link."
weight: 2
---

Rennleiter schalten jeden Teil von SlapRF Link in der SlapRF App ein. Auf der Seite **Pilot Link** sehen sie dann jede verbundene Fernsteuerung und jedes verbundene Handy und senden Hinweise an Piloten.

## Jeden Link einschalten

Öffne **Optionen -> SlapRF Link** in der SlapRF App. Jeder Link hat einen eigenen Schalter:

| Einstellung | Was sie einschaltet |
| :--- | :--- |
| **Brillen-Link aktivieren** | Sendet Countdown-Signale, Rundenzeiten und Zielergebnisse über den SlapRF Hub an das OSD der HDZero Goggles. Braucht einen verbundenen SlapRF Hub. Siehe [Rundenzeiten im OSD](/docs/de/journeys/osd-lap-timing/). |
| **Radio Link aktivieren** | EdgeTX-Fernsteuerungen mit der SlapRF Link Lua-App verbinden sich über das lokale WLAN. |
| **Mobile Link aktivieren** | Handys im lokalen WLAN öffnen Mobile Link per QR-Code-Scan. |

Wenn **Radio Link** oder **Mobile Link** eingeschaltet ist, zeigt die Seitenleiste **Pilot Link**.

### Gemeinsame Optionen

| Einstellung | Funktion |
| :--- | :--- |
| **Server-IP-Adresse** | Zeigt die Adresse, über die Fernsteuerungen und Handys diese SlapRF App erreichen. Gib Piloten diese Adresse, wenn die automatische Erkennung nicht funktioniert. |
| **VTX-Kanal-Push** | Legt die Standardleistung fest, wenn SlapRF Laufkanäle an Fernsteuerungen und Brillen der Piloten sendet: **Auf 25 mW setzen** oder **VTX-Leistung behalten (nur Kanal)**. |
| **Flugsicherheit bei Warnungen** | Hält Vibrieren-Hinweise, Nachrichten und Fern-Abmeldungen zurück, bis der Pilot disarmt. |
| **Selbstzuordnung für Piloten erlauben** | Nicht gekoppelte Fernsteuerungen und Handys koppeln sich bei der Anmeldung selbst mit einem Pilotenprofil. Bei aktivierter **Authentifizierung** ist die Selbstzuordnung immer aus. |

### Bindephrase für jeden Piloten festlegen

Jeder Pilot hat **eine** ExpressLRS-Bindephrase, die SlapRF für Brille, Fernsteuerung und Handy verwendet.

1. Öffne **Piloten** und klicke in der Pilotenzeile auf das **SlapRF Link**-Symbol.
2. Gib die ExpressLRS-Bindephrase oder die 6-Byte-UID des Piloten ein.
3. Teste im Tab **Videobrille** das OSD-Banner, im Tab **Funk** einen VTX-Push und weise im Tab **Rollen** die [Rennleiter-Rolle](../running-events-as-director/) zu.
4. Klicke auf **Speichern**.

> [!IMPORTANT]
> Brille, Fernsteuerung und Handy müssen alle dieselbe Bindephrase nutzen. Hat ein Pilot auf seiner Brille eine andere Phrase eingestellt, muss er sie an seine Fernsteuerung anpassen.

## Pilot-Link-Seite

Öffne **Pilot Link** in der Seitenleiste, um jede Fernsteuerung und jedes Handy zu sehen, das sich mit SlapRF verbunden hat.

- **Verbundene Geräte**: Jede Pilotenzeile zeigt ein Fernsteuerungssymbol, ein Handysymbol oder beide, zusammen mit Callsign, Kanal und Verbindungsstatus des Piloten.
- **Vibrieren**: Spielt einen kurzen Hinweis auf der Fernsteuerung oder dem Handy des Piloten ab. Auf Handys ist das ein Vibrationston.
- **Nachricht**: Sendet einen kurzen Text mit bis zu 36 Zeichen. Der Pilot sieht ihn in einem Popup und tippt auf **Verstanden**.
- **Rundruf**: Sendet eine Nachricht an alle verbundenen Fernsteuerungen und Handys.
- **Mobile Link QR**: Öffnet einen QR-Code, den Piloten scannen, um Mobile Link zu öffnen. Die Taste befindet sich unten links auf der Seite.

> [!TIP]
> Ist **Flugsicherheit bei Warnungen** eingeschaltet, stellt SlapRF Vibrieren-Hinweise und Nachrichten erst zu, nachdem der Pilot disarmt hat. So lenken Hinweise Piloten in der Luft nicht ab.

## Netzwerkzugang nur für Piloten

Wenn **Radio Link** oder **Mobile Link** eingeschaltet ist, öffnet SlapRF automatisch einen Piloten-Zugang im lokalen Netzwerk. Geräte im Strecken-WLAN erreichen nur:

- Mobile Link unter `/fly/`.
- Den Piloten-Endpunkt, über den Fernsteuerungen und Handys ihre Daten austauschen.

Entfernt ein Pilot `/fly/` aus der Adresse, kehrt der Browser sofort zu Mobile Link zurück. Rennleiter-Seiten und Verwaltungs-APIs bleiben auf dem Timing-Rechner, solange du die vollständige LAN-Freigabe nicht einschaltest.
