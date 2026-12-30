---
title: "Authentifizierung & Piloten-Kopplung"
linkTitle: "Authentifizierung & Kopplung"
description: "Verstehe die Anmeldung per ExpressLRS-Bindephrase, Kopplung, Pilotenwechsel, Abmeldung und Entkoppeln."
weight: 3
---

**Radio Link**, **Mobile Link** und **Goggles Link** nutzen alle deine **ExpressLRS-Bindephrase**, um dich zu erkennen und deine Ausrüstung deinem Pilotenprofil zuzuordnen. Wie Anmeldung, Kopplung und Abmeldung funktionieren, hängt davon ab, ob **Authentifizierung** in der SlapRF Haupt-App aus- oder eingeschaltet ist.

## Eine Bindephrase für deine gesamte Ausrüstung

SlapRF speichert eine ExpressLRS-Bindephrase pro Pilot und nutzt sie für Brille, Fernsteuerung und Handy:

- Nutze auf deiner Fernsteuerung und deiner Brille dieselbe ExpressLRS-Bindephrase und gib genau diese Phrase auch bei der Anmeldung in **Mobile Link** ein.
- Da deine Fernsteuerung und dein Handy dieselbe Bindephrase verwenden, können beide Geräte gleichzeitig mit deinem Pilotenprofil angemeldet bleiben.

> [!TIP]
> Ist **Authentifizierung** ausgeschaltet, können Piloten ohne ExpressLRS in **Mobile Link** eine beliebige persönliche Phrase mit mindestens 6 Zeichen eingeben, um auf ihrem Handy einzuchecken und Rundenzeiten zu verfolgen. **Goggles Link** und **Sync VTX** erfordern eine echte ExpressLRS-Bindephrase.

## Offener Modus vs. Authentifizierter Modus

- **Offener Modus (Authentifizierung Aus, Standard)**: Ideal für Trainingsabende und lockere Clubrennen, bei denen sich Piloten selbst einchecken. Piloten geben ihre Bindephrase ein (oder nutzen die bereits auf ihrer Fernsteuerung hinterlegte Phrase) und wählen dann ihr Callsign aus der Teilnehmerliste oder legen ein neues Profil an. Wenn neue Geräte keine Profile mehr selbstständig übernehmen sollen, schalte **Selbstzuordnung für Piloten erlauben** unter **Optionen -> SlapRF Link** aus.
- **Authentifizierter Modus (Authentifizierung Ein)**: Ideal für geleitete Rennen, bei denen der Rennleiter die Teilnehmerliste verwaltet. Unter **Optionen** schützen Administrator-Benutzername und Passwort die SlapRF Haupt-App, während sich Piloten auf ihrer Fernsteuerung oder ihrem Handy mit der **ExpressLRS-Bindephrase** anmelden, die der Rennleiter in ihrem Pilotenprofil gespeichert hat.

### Anmelden bei aktivierter Authentifizierung

1. Öffne **Mobile Link** auf deinem Handy oder **SlapRF Link** auf deiner Fernsteuerung.
2. Gib deine ExpressLRS-Bindephrase ein (auf einer Fernsteuerung wird sie automatisch von der Fernsteuerung geladen) und tippe auf **Anmelden**.
3. Hat der Rennleiter deine Bindephrase bereits in deinem Pilotenprofil gespeichert, tippe auf **Weiter als `<Callsign>`**, um dem aktiven Event beizutreten.
4. Ist deine Bindephrase noch in keinem Profil hinterlegt, zeigt der Bildschirm **Pilotenprofil noch nicht in SlapRF**. Bitte den Rennleiter, in der SlapRF Haupt-App **Piloten** zu öffnen, in deiner Zeile auf **SlapRF Link** zu klicken, deine Bindephrase einzugeben und auf **Speichern** zu klicken.
5. Dein wartendes Handy oder deine Fernsteuerung erkennt die Zuordnung sofort und lässt dich direkt ins Event weitergehen.

## Koppeln, Wechseln, Abmelden und Entkoppeln

- **Koppeln** (nur im offenen Modus): Verknüpft deine Bindephrase mit dem gewählten Pilotenprofil, damit SlapRF dich beim nächsten Mal automatisch erkennt.
- **Nicht ich** (auf dem Bildschirm `Weiter als <Callsign>`): Lässt eine andere Person das Gerät nutzen. Im offenen Modus kannst du ein anderes Pilotenprofil wählen; bei aktivierter Authentifizierung kehrst du zum Anmeldebildschirm zurück.
- **Wechseln** (unter **Profil** bei ausgeschalteter Authentifizierung): Meldet dich aus dem aktiven Training oder Rennen ab, behält deine Bindephrase aber für das nächste Mal mit deinem Pilotenprofil verknüpft.
- **Abmelden** (unter **Profil** bei aktivierter Authentifizierung): Meldet dich aus dem aktiven Training oder Rennen ab und löscht deine gespeicherte Phrase aus dem Handy-Browser, behält deine Bindephrase aber in deinem SlapRF-Pilotenprofil, damit du dich später wieder anmelden kannst.
- **Entkoppeln** (unter **Profil** bei ausgeschalteter Authentifizierung): Meldet dich ab, gibt deinen Trainings-Videokanal frei und entfernt deine Bindephrase aus diesem Pilotenprofil in SlapRF. Nutze diese Option, wenn du das falsche Callsign gewählt oder deine Fernsteuerung an einen anderen Piloten verliehen hast.

### Warum Entkoppeln bei aktivierter Authentifizierung ausgeblendet ist

Ist **Authentifizierung** eingeschaltet, dient die in deinem SlapRF-Pilotenprofil gespeicherte Bindephrase als dein Piloten-Passwort, und Piloten können sich nicht selbst neu koppeln. Würdest du sie aus deinem Profil entfernen, würdest du dich selbst aussperren, bis der Rennleiter deine Bindephrase unter **Piloten** erneut einträgt. Aus diesem Grund blendet SlapRF **Entkoppeln** bei aktivierter Authentifizierung aus und zeigt stattdessen **Abmelden**.

> [!IMPORTANT]
> Wenn du bereits Läufe in einem aktiven Rennen hast, fragen **Wechseln**, **Abmelden** und **Entkoppeln** zuerst nach einer Bestätigung. Verlässt du ein laufendes Rennen, gibst du deine verbleibenden Läufe auf und wirst als **Did Not Complete (`DNC`)** gewertet.

## Aktiven Events beitreten

Piloten in **Mobile Link** und **Radio Link** treten einem Event nur bei, solange eine Trainingssession oder ein Rennen läuft:

- Wenn jede Session auf dem Server pausiert, noch nicht gestartet oder beendet ist, wartet der Bildschirm bei **Kein aktives Event**.
- Sobald der Rennleiter eine Session startet oder fortsetzt, wechselt die Anzeige auf **Training beitreten** oder **Rennen beitreten**.
- Piloten mit der [Rennleiter-Rolle](../running-events-as-director/) auf einer EdgeTX-Fernsteuerung sehen pausierte Sessions und Entwürfe weiterhin unter **Select Event**, damit sie diese direkt von der Startlinie aus starten können.
