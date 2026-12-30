---
title: Optionen & Pilot Link
weight: 2
---

SlapRF Link bietet Piloten drei Wege, von der Startlinie aus mit dem Zeitnahmetisch verbunden zu bleiben:

- **Goggles Link** sendet Start-Countdowns, Rundenzeiten und Zielergebnisse über einen verbundenen SlapRF Hub direkt an das HDZero Goggles OSD.
- **Radio Link** verbindet EdgeTX-Fernsteuerungen mit der SlapRF Link Lua-App über das lokale WLAN. Piloten können einchecken, Kanäle wählen und Rundenzeiten hören, und Rennleiter steuern Läufe direkt von der Startlinie aus.
- **Mobile Link** öffnet dieselben Bildschirme für Check-in, Kanäle, Warteliste und Runden im Handy-Browser, indem Piloten im Strecken-WLAN einen QR-Code scannen.

Du kannst nur einen dieser Links einschalten oder alle drei gemeinsam nutzen.

## Die gewünschten Links einschalten

Öffne **Optionen -> SlapRF Link** in der SlapRF Haupt-App. Jeder Link hat einen eigenen Schalter:

- **Goggles Link aktivieren**: Sendet Live-OSD-Updates an gekoppelte HDZero Goggles. Erfordert einen verbundenen SlapRF Hub. Siehe [Rundenzeiten im OSD](/docs/de/journeys/osd-lap-timing/).
- **Radio Link aktivieren**: Lässt unterstützte EdgeTX-Fernsteuerungen über das lokale WLAN verbinden.
- **Mobile Link aktivieren**: Lässt Piloten Mobile Link im Handy-Browser über das lokale WLAN öffnen.

## Gemeinsame Streckenoptionen

Die übrigen Optionen unter **Optionen -> SlapRF Link** gelten für alle aktivierten Links:

- **Server-IP-Adresse**: Zeigt die lokale Netzwerkadresse der SlapRF App an. Gib diese Adresse an Piloten weiter, falls die automatische Erkennung im Strecken-WLAN blockiert ist.
- **VTX-Kanal-Push**: Legt fest, was mit der Sendeleistung passiert, wenn SlapRF Laufkanäle an Fernsteuerungen und Brillen sendet. Wähle **Auf 25 mW setzen**, um Rennleistung zu erzwingen, oder **VTX-Leistung des Piloten behalten**, um nur den Kanal zu wechseln.
- **Flugsicherheit bei Warnungen**: Hält Vibrieren-Hinweise, Nachrichten und Fern-Abmeldungen zurück, bis der Pilot disarmt. So lenken Hinweise während des Flugs nicht ab.
- **Selbstzuordnung für Piloten erlauben**: Lässt ungekoppelte Fernsteuerungen und Handys sich bei der Anmeldung selbst mit einem Pilotenprofil verknüpfen. Ist **Authentifizierung** in den Einstellungen eingeschaltet, schaltet sich die Selbstzuordnung automatisch aus.

## Bindephrase für jeden Piloten festlegen

SlapRF nutzt eine einzige ExpressLRS-Bindephrase pro Pilot, um Brille, Fernsteuerung und Handy zu erkennen.

1. Öffne **Piloten** in der SlapRF Haupt-App und klicke in der Pilotenzeile auf das **SlapRF Link**-Symbol.
2. Gib die ExpressLRS-Bindephrase oder die 6-Byte-UID des Piloten ein.
3. Teste im Tab **Videobrille** ein OSD-Banner, im Tab **Funk** einen VTX-Kanal-Push und weise im Tab **Rollen** die [Rennleiter-Rolle](../running-events-as-director/) zu.
4. Klicke auf **Speichern**.

> [!IMPORTANT]
> Brille, Fernsteuerung und Handy müssen dieselbe Bindephrase verwenden. Nutzt ein Pilot auf seiner Brille eine andere Phrase, passe die Brille an seine Fernsteuerung an.

## Die Konfigurationsseite Pilot Link

Sobald du **Radio Link** oder **Mobile Link** einschaltest, erscheint in der Seitenleiste der SlapRF Haupt-App die Konfigurationsseite **Pilot Link**. Öffne sie am Zeitnahmetisch, um verbundene Piloten zu sehen, den Mobile Link QR-Code zu teilen und Piloten an der Startlinie zu erreichen.

- **Verbundene Geräte sehen**: Jede Pilotenzeile zeigt ein Fernsteuerungssymbol, ein Handysymbol oder beide, zusammen mit Callsign, Videokanal und Live-Verbindungsstatus.
- **Piloten anvibrieren**: Spielt einen kurzen Hinweis auf der Fernsteuerung oder einen Vibrationston auf dem Handy ab.
- **Nachricht an Piloten senden**: Sendet einen kurzen Text mit bis zu 36 Zeichen. Die Nachricht bleibt auf dem Bildschirm, bis der Pilot auf **Verstanden** tippt.
- **Rundruf an alle**: Sendet eine Nachricht gleichzeitig an alle verbundenen Fernsteuerungen und Handys.
- **Mobile Link QR-Code anzeigen**: Klicke unten links auf der Konfigurationsseite auf **Mobile Link QR**, damit Piloten den Code mit ihrem Handy scannen können.

> [!TIP]
> Lass **Flugsicherheit bei Warnungen** bei Rennen eingeschaltet, damit Vibrieren-Hinweise und Nachrichten warten, bis der Pilot landet und disarmt.

## Netzwerkzugang nur für Piloten

Wenn **Radio Link** oder **Mobile Link** eingeschaltet ist, öffnet SlapRF automatisch einen reinen Piloten-Zugang im lokalen WLAN. Piloten im Strecken-WLAN erreichen Mobile Link unter `/fly/` und rufen ihre eigenen Funk- und Rundendaten ab, während Rennleiter-Bildschirme auf dem Zeitnahme-Rechner privat bleiben.

Entfernt ein Pilot `/fly/` aus der Browser-Adresse, leitet SlapRF ihn direkt zurück zu Mobile Link. Der volle Fernzugriff auf die Rennleiter-App bleibt aus, solange du die vollständige LAN-Freigabe nicht einschaltest.
