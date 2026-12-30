---
title: "Authentifizierung & Piloten-Kopplung"
linkTitle: "Authentifizierung & Kopplung"
description: "Verstehe die Anmeldung per ExpressLRS-Bindephrase, Kopplung, Pilotenwechsel, Abmeldung und Entkoppeln."
weight: 3
---

**Radio Link** (auf EdgeTX-Fernsteuerungen) und **Mobile Link** (im Handy-Browser) verwenden deine **ExpressLRS-Bindephrase**, um dich zu identifizieren und dein Gerät deinem Pilotenprofil zuzuordnen. Wie sich Anmeldung, Kopplung und Abmeldung verhalten, hängt davon ab, ob **Authentifizierung** in der SlapRF-Hauptanwendung deaktiviert oder aktiviert ist.

## Wie die ExpressLRS-Identität funktioniert

1. Die Firmware deiner Fernsteuerung oder dein Handy-Browser berechnet lokal aus deiner ExpressLRS-Bindephrase eine 6-Byte-ExpressLRS-UID (`XX:XX:XX:XX:XX:XX`).
2. SlapRF gleicht diese 6-Byte-UID mit der ExpressLRS-UID in deinem Pilotenprofil ab. Die Bindephrase selbst wird beim Abfragen nicht als Klartext-Header übertragen.
3. Da sowohl deine Fernsteuerung als auch dein Handy aus deiner Bindephrase dieselbe 6-Byte-UID ableiten, können beide Geräte gleichzeitig mit deinem Pilotenprofil angemeldet bleiben.
4. SlapRF speichert eine Bindephrase pro Pilot und verwendet sie für Brille, Fernsteuerung und Handy. Nutze auf deiner gesamten ExpressLRS-Ausrüstung dieselbe Phrase.

Der Tab **Profil** zeigt deine UID auf zwei Arten: als Hex-Wert mit Doppelpunkten, markiert mit **(Hex)**, und als kommagetrennte Zahlen, markiert mit **(Dez.)**. Vergleiche eine der beiden mit der UID im ExpressLRS-Lua-Skript oder im Configurator.

> [!TIP]
> Im offenen Modus (wenn **Authentifizierung** deaktiviert ist) können Piloten ohne ExpressLRS in **Mobile Link** eine beliebige persönliche Phrase mit mindestens 6 Zeichen eingeben, um auf ihrem Handy eine feste 6-Byte-UID zu erzeugen. Diese Phrase funktioniert nur für Check-in und Rundenerfassung. Goggles Link und das Senden von VTX-Kanälen brauchen deine echte ExpressLRS-Bindephrase.

## Offener Modus vs. Authentifizierter Modus

| Einstellung in SlapRF | Wie sich Piloten anmelden | Eigenständige Kopplung | Ideal für |
| :--- | :--- | :--- | :--- |
| **Authentifizierung Aus** (Standard) | Beliebige Bindephrase eingeben oder von der Fernsteuerung synchronisieren, dann Callsign wählen oder neu anlegen. | Standardmäßig aktiv (**Selbstzuordnung für Piloten erlauben** kann unter **Einstellungen -> SlapRF Link** separat deaktiviert werden). | Offene Trainingsabende und lockere Clubrennen, bei denen sich Piloten selbst einchecken. |
| **Authentifizierung Ein** | Anmeldung mit der ExpressLRS-Bindephrase, die der Administrator in deinem Pilotenprofil hinterlegt hat. | Automatisch deaktiviert. Piloten können weder freie Profile beanspruchen noch neue Profile anlegen. | Offizielle Rennen und organisierte Events, bei denen der Administrator Teilnehmerliste und Zugangsdaten verwaltet. |

### Anmelden bei aktivierter Authentifizierung

Wenn **Authentifizierung** in den **Einstellungen** der SlapRF-Hauptanwendung aktiviert ist, schützen Benutzername und Passwort des Administrators die Rennleiter-Oberfläche, während Piloten ihre **ExpressLRS-Bindephrase** als Zugangsdaten nutzen:

1. Öffne **Mobile Link** (`http://<server-ip>:8090/fly/`) auf deinem Handy oder **SlapRF Link** auf deiner Fernsteuerung.
2. Gib deine ExpressLRS-Bindephrase ein (oder synchronisiere die UID deiner Fernsteuerung) und tippe auf **Anmelden**.
3. Wenn dein Pilotenprofil mit dieser Bindephrase bereits in SlapRF vorhanden ist, tippe auf **Weiter als `<Callsign>`**, um zum aktiven Event zu wechseln.
4. Wenn in SlapRF noch kein Profil mit deiner UID existiert, zeigt der Bildschirm **Pilotenprofil noch nicht in SlapRF** und bittet dich, dein Profil mit deiner Bindephrase vom Administrator hinzufügen zu lassen.
5. In der SlapRF-Hauptanwendung öffnet der Administrator **Piloten**, legt dein Callsign an oder wählt es aus, öffnet den Dialog **SlapRF Link**, trägt deine **ExpressLRS-Bindephrase** ein und klickt auf **Speichern**.
6. Dein wartendes Handy oder deine Fernsteuerung erkennt die Zuordnung innerhalb einer Sekunde automatisch (oder beim Tippen auf **Anmelden**) und lässt dich direkt dem Event beitreten.

## Koppeln, Wechseln, Abmelden und Entkoppeln

Jede Profilaktion wirkt sich unterschiedlich auf deine aktive Session, den lokalen Gerätespeicher und dein Pilotenprofil auf dem Server aus:

| Aktion | Wann sichtbar | Aktive Teilnehmerliste | Lokale Phrase / UID auf dem Gerät | Profil-UID auf dem Server |
| :--- | :--- | :--- | :--- | :--- |
| **Koppeln** (`Pair`) | Offener Modus (Ersteinrichtung oder **Nicht ich**) | Unverändert bis zum Beitritt zum Event | Auf dem Gerät gespeichert | Speichert deine 6-Byte-UID im gewählten Pilotenprofil |
| **Nicht ich** (auf der Bestätigungskarte) | Immer neben `Weiter als <Callsign>` | Unverändert | Offener Modus: bleibt erhalten, um einen anderen Platz zu wählen. Authentifizierter Modus: wird gelöscht, damit sich ein anderer Pilot anmelden kann | Unverändert |
| **Wechseln** (`Switch`) | Tab **Profil** bei **deaktivierter** Authentifizierung | Meldet dich aus dem aktiven Training oder Rennen ab | Bleibt für schnellen Wiedereinstieg gespeichert | Bleibt im Serverprofil gespeichert |
| **Abmelden** (`Sign out`) | Tab **Profil** bei **aktivierter** Authentifizierung | Meldet dich aus dem aktiven Training oder Rennen ab | Wird aus dem Browser-Speicher gelöscht (zurück zum Anmeldebildschirm) | Bleibt im Serverprofil erhalten, damit dein Login weiter funktioniert |
| **Entkoppeln** (`Unpair`) | Tab **Profil** bei **deaktivierter** Authentifizierung | Meldet dich ab und gibt deinen Trainings-VTX-Kanal frei | Bleibt auf dem Radio-Backpack; aus der aktiven Session entfernt | Wird aus deinem Pilotenprofil auf dem SlapRF-Server **gelöscht** |

### Warum Entkoppeln bei aktivierter Authentifizierung ausgeblendet ist

Im offenen Modus ordnen sich Piloten selbst einem Callsign zu. **Entkoppeln** ermöglicht es ihnen daher, ihre ExpressLRS-UID wieder aus einem Profil zu entfernen, falls sie das falsche Callsign gewählt oder eine Fernsteuerung verliehen haben.

Bei aktivierter **Authentifizierung** ist die auf dem Server hinterlegte ExpressLRS-Bindephrase dein Login und die Selbstzuordnung ist gesperrt. Würdest du diese UID vom Server löschen, würdest du dich selbst aus deinem Profil aussperren, bis der Administrator deine Bindephrase unter **Piloten** erneut einträgt. Deshalb wird **Entkoppeln** im authentifizierten Modus ausgeblendet, während **Abmelden** dich auf deinem Gerät sicher abmeldet, ohne deine Server-Zugangsdaten zu löschen.

> [!IMPORTANT]
> Wenn du bereits Läufe in einem aktiven Rennen hast, fragen **Wechseln**, **Abmelden** und **Entkoppeln** vorab nach einer Bestätigung. Das Verlassen eines laufenden Rennens gibt verbleibende Läufe auf und wertet dich als **Did Not Complete (`DNC`)**.

## Aktiven Events beitreten

Piloten können über **Mobile Link** und **Radio Link** nur dann einem Event beitreten, wenn auf dem Server gerade ein Training oder ein Rennen aktiv läuft:

- Wenn alle Sessions auf dem Server pausiert, noch nicht gestartet oder abgeschlossen sind, zeigt Schritt 3 **Kein aktives Event** und wartet, bis die Rennleitung eine Session startet oder fortsetzt.
- Sobald die Rennleitung eine Session startet oder fortsetzt, wechselt die Anzeige auf **Training beitreten** oder **Rennen beitreten**.
- Piloten mit zugewiesener [Rennleiter-Rolle](../running-events-as-director/) sehen auf einer EdgeTX-Fernsteuerung unter **Select Event** weiterhin pausierte Sessions und Entwürfe, um sie direkt von der Startlinie aus zu öffnen und zu starten.
