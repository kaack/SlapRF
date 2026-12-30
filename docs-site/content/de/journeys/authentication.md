---
title: Authentifizierung aktivieren
weight: 10
audience: [race_directors, practice_directors]
---

Aktiviere die **Authentifizierung**, wenn du die Rennleiter-Steuerung mit einem Admin-Login schützen und die Pilotenanmeldung auf die von dir verwaltete Teilnehmerliste beschränken möchtest.

## Wann du die Authentifizierung aktivieren solltest

- **Authentifizierung ausgeschaltet lassen**: Für Einzeltraining, offene Trainingsabende und Clubtreffen, bei denen Piloten ihre eigene Fernsteuerung oder ihr Handy selbst koppeln und eigenständig einchecken.
- **Authentifizierung einschalten**: Für offizielle Turniere, geteiltes Veranstaltungs-WLAN oder Setups mit `-lan`, bei denen sich Zuschauer und Piloten das Netzwerk mit deinem Zeitnahme-Rechner teilen und weder Turnierbäume bearbeiten noch Streckenregeln ändern oder fremde Callsigns übernehmen dürfen.

## Was die Authentifizierung schützt

Das Einschalten der Authentifizierung ändert den Zugriff an zwei Stellen:

- **SlapRF Haupt-App**: Verlangt deinen Admin-Benutzernamen und dein Passwort vor dem Öffnen der Rennleiter-Ansichten sowie bei REST-API- und MCP-Anfragen.
- **Radio Link und Mobile Link**: Schaltet die eigenständige Profilkopplung und Profilerstellung automatisch aus. Jeder Pilot meldet sich auf seiner Fernsteuerung oder seinem Handy mit der ExpressLRS-Bindephrase an, die du in seinem Pilotenprofil hinterlegt hast.

## Authentifizierung einschalten

1. Öffne **Optionen** in der SlapRF Haupt-App und scrolle zu **Authentifizierung**.
2. Schalte **Basis-Authentifizierung** ein.
3. Gib einen Admin-**Benutzernamen** und ein **Passwort** ein.
4. Klicke auf **Speichern**. SlapRF lädt neu und fordert dich auf, dich mit deinen neuen Admin-Zugangsdaten anzumelden.

## Bindephrasen den Piloten zuweisen

Ist die Authentifizierung eingeschaltet, hinterlege die ExpressLRS-Bindephrase jedes Piloten in seinem Profil, damit er sich von der Startlinie aus anmelden kann:

1. Öffne **Piloten** in der SlapRF Haupt-App (oder den Tab **Piloten** innerhalb eines Trainings oder Rennens).
2. Klicke in der Zeile des Piloten auf das **SlapRF Link**-Symbol.
3. Gib die ExpressLRS-Bindephrase des Piloten ein und klicke auf **Speichern**.

Hat ein Pilot seine Bindephrase bereits auf seiner Fernsteuerung oder seinem Handy eingegeben und wartet auf dem Bildschirm **Pilotenprofil noch nicht in SlapRF**, erkennt sein Gerät die Zuordnung sofort nach dem Klick auf **Speichern**. Die Schritte zur Anmeldung auf Pilotenseite findest du unter [Mit Authentifizierung anmelden](/docs/de/slaprf-link/pilot-authentication/).

## Authentifizierung ausschalten oder vergessenes Passwort zurücksetzen

- **Über die Oberfläche ausschalten**: Öffne **Optionen -> Authentifizierung** und schalte **Basis-Authentifizierung** aus.
- **Bei Aussperrung am Desktop zurücksetzen**: Beende SlapRF Portable und starte es einmalig mit `-no-auth` (zum Beispiel `./slaprf -no-auth` oder `.\slaprf.exe -no-auth`), um den gespeicherten Admin-Benutzernamen und das Passwort zu löschen.
