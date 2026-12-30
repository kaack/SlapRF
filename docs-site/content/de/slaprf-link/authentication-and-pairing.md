---
title: Pilotenidentität & Kopplung
weight: 3
audience: [pilots, race_directors, practice_directors]
---

SlapRF erkennt Piloten über **Goggles Link**, **Radio Link** und **Mobile Link** hinweg anhand einer einzigen **ExpressLRS-Bindephrase**.

## Wie SlapRF Piloten erkennt

Jeder ExpressLRS-Pilot legt bereits eine Bindephrase für seine Funkstrecke fest. SlapRF nutzt genau diese Phrase, um die Ausrüstung eines Piloten seinem Pilotenprofil auf dem Zeitnahme-Server zuzuordnen:

- Eine einzige ExpressLRS-Bindephrase verbindet die HDZero Goggles, die EdgeTX-Fernsteuerung sowie den Browser auf Smartphone oder Tablet mit demselben Pilotenprofil.
- Da Fernsteuerung und Handy dieselbe Bindephrase nutzen, kann ein Pilot **Radio Link** und **Mobile Link** gleichzeitig mit seinem Profil angemeldet lassen.
- Piloten sollten auf ihrer Fernsteuerung und ihrer Brille dieselbe Bindephrase eintragen, damit OSD-Einblendungen über **Goggles Link** und Kanalwechsel über **Sync VTX** ihre Ausrüstung erreichen.

> [!TIP]
> Bei offenen Sessions können Piloten ohne ExpressLRS in **Mobile Link** eine beliebige persönliche Phrase mit mindestens 6 Zeichen eingeben, um einzuchecken und Runden auf dem Handy zu verfolgen. **Goggles Link** und **Sync VTX** erfordern eine echte ExpressLRS-Bindephrase.

## Koppeln im offenen Modus (Standard)

Standardmäßig läuft SlapRF im **offenen Modus** für Trainingsabende mit Selbst-Check-in und lockere Clubrennen. Piloten koppeln ihre Fernsteuerung oder ihr Handy beim ersten Verbinden selbst:

1. Öffne **SlapRF Link** auf deiner EdgeTX-Fernsteuerung oder **Mobile Link** im Handy-Browser.
2. Lade deine Bindephrase von der Fernsteuerung oder gib sie auf dem Handy ein und tippe auf **Fortfahren**.
3. Ist in SlapRF bereits ein Profil mit deiner Bindephrase verknüpft, tippe auf **Anmelden als `<Callsign>`**.
4. Bist du zum ersten Mal dabei, wähle **Vorhandenes**, um dein Callsign aus der Teilnehmerliste zu wählen, oder **Profil erstellen**, um ein neues Pilotenprofil anzulegen, und bestätige mit **Anmelden als `<Callsign>`**.

### Gekoppeltes Profil verwalten

Sobald dein Gerät im offenen Modus gekoppelt ist, kannst du steuern, welcher Pilot auf deiner Fernsteuerung oder deinem Handy aktiv ist:

- **Nicht ich** (auf der Bestätigungskarte `Anmelden als <Callsign>`): Lässt dich auf diesem Gerät ein anderes Pilotenprofil auswählen oder koppeln.
- **Wechseln** (im Tab **Profil**): Meldet dich aus dem aktiven Training oder Rennen ab, behält deine Bindephrase aber für das nächste Mal mit deinem Pilotenprofil gekoppelt.
- **Entkoppeln** (im Tab **Profil**): Meldet dich ab, gibt deinen Trainings-Videokanal frei und entfernt deine Bindephrase aus diesem Pilotenprofil in SlapRF. Nutze **Entkoppeln**, wenn du das falsche Callsign gekoppelt oder deine Fernsteuerung an einen anderen Piloten verliehen hast.

> [!IMPORTANT]
> Wenn du bereits Läufe in einem aktiven Rennen hast, fragen **Wechseln** und **Entkoppeln** zuerst nach einer Bestätigung. Verlässt du ein laufendes Rennen, gibst du deine verbleibenden Läufe auf und wirst als **Did Not Complete (`DNC`)** gewertet.

## Einem aktiven Event beitreten

Nachdem du dein Pilotenprofil bestätigt hast, trittst du der aktuell auf der Strecke laufenden Session bei:

- Läuft eine Trainingssession oder ein Rennen, tippe auf **Training beitreten** oder **Rennen beitreten**.
- Sind alle Sessions auf dem Server pausiert oder noch nicht gestartet, wartet der Bildschirm bei **Kein aktives Event** und aktualisiert sich automatisch, sobald der Rennleiter eine Session startet.
- Piloten mit der [Rennleiter-Rolle](../running-events-as-director/) auf einer EdgeTX-Fernsteuerung können über **Select Event** auch pausierte Sessions oder Entwürfe öffnen, um sie direkt von der Startlinie aus zu starten.

## Offener Modus vs. Authentifizierter Modus

SlapRF unterstützt je nach Art der Veranstaltung zwei Zugriffsmodi:

- **Offener Modus (Standard)**: Piloten koppeln ihre eigenen Geräte, wählen oder erstellen Callsigns und checken selbst ein. Veranstalter können unter **Optionen -> SlapRF Link** auch **Selbstzuordnung für Piloten erlauben** ausschalten, wenn sie Profile am Zeitnahmetisch zuweisen möchten, ohne ein vollständiges Admin-Login zu aktivieren.
- **Authentifizierter Modus**: Ausgelegt für geleitete Rennen und öffentliche WLAN-Netzwerke. Ein Admin-Benutzername und Passwort schützen die SlapRF Haupt-App, die eigenständige Kopplung schaltet sich automatisch aus, und Piloten melden sich mit der ExpressLRS-Bindephrase an, die der Rennleiter in ihrem Pilotenprofil hinterlegt hat.

Weiterführende Anleitungen für geleitete Events:

- **Für Rennleiter & Veranstalter**: [Authentifizierung aktivieren](/docs/de/journeys/authentication/)
- **Für Piloten**: [Mit Authentifizierung anmelden](../pilot-authentication/)
