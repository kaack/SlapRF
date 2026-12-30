---
title: "Mobile Link verwenden"
linkTitle: "Mobile Link verwenden"
description: "Öffne Mobile Link auf dem Handy, melde dich an und nutze alle Trainings- und Rennbildschirme."
weight: 12
---

Diese Seite zeigt Piloten, wie sie Mobile Link auf dem Handy öffnen, sich anmelden und jeden Bildschirm nutzen. Der Rennleiter muss **Mobile Link** zuerst einschalten. Siehe [Optionen & Pilot Link](../pilot-link-settings/).

## Mobile Link öffnen

1. Verbinde dein Handy mit demselben WLAN oder Hotspot wie den SlapRF-Timer.
2. Bitte den Rennleiter, den Code **Mobile Link QR** auf der Seite **Pilot Link** anzuzeigen.
3. Scanne den QR-Code mit der Kamera deines Handys.
4. Warte, bis der Ladebildschirm fertig ist.

Kannst du den Code nicht scannen, tippe die Adresse unter dem QR-Code in den Browser deines Handys ein. Sie sieht so aus: `http://192.168.1.26:8090/fly/`.

## Anmelden

Die Anmeldung hat drei Schritte, genau wie auf der Fernsteuerung. Das untere Menü erscheint erst, nachdem du einem Event beigetreten bist.

### Schritt 1: Bindephrase eingeben

1. Gib deine ExpressLRS-Bindephrase ein. Du kannst auch eine 6-Byte-UID eingeben.
2. Tippe auf **Fortfahren** oder, bei aktivierter Authentifizierung, auf **Anmelden**.

Mobile Link speichert deine Phrase auf diesem Handy, damit du diesen Schritt beim nächsten Mal überspringen kannst.

### Schritt 2: Pilotenprofil bestätigen

- Findet SlapRF ein Pilotenprofil mit deiner UID, tippe auf **Weiter als `<Callsign>`**.
- Ist das Profil nicht deins, tippe auf **Nicht ich**.
- Hat kein Profil deine UID, tippe auf **Vorhandenes**, um dein Callsign aus der Liste zu wählen, oder auf **Profil erstellen**, um ein neues anzulegen. Nach der Auswahl kommst du zurück zu **Weiter als `<Callsign>`**.

Bei aktivierter Authentifizierung können Piloten keine Profile wählen oder anlegen. Hat kein Profil deine UID, fordert dich der Bildschirm auf, den Administrator zu bitten, deine Bindephrase in dein Profil einzutragen. Siehe [Authentifizierung & Piloten-Kopplung](../authentication-and-pairing/).

### Schritt 3: Dem Event beitreten

- Läuft ein Training oder Rennen, tippe auf **Training beitreten** oder **Rennen beitreten**.
- Läuft nichts, zeigt der Bildschirm **Kein aktives Event**. Lass ihn geöffnet. Er aktualisiert sich, sobald der Rennleiter ein Event startet.

### Später zurückkehren

Wenn du Mobile Link erneut öffnest, prüft der Bildschirm **Sitzung fortsetzen** den Server, dein Profil und das aktive Event. Tippe auf **Weiter**, um direkt wieder einzusteigen, oder auf **Einrichtung**, um wieder bei Schritt 1 zu beginnen.

## In der App navigieren

- **Unteres Menü**: Wische das Menü seitlich, um weitere Bildschirme zu sehen. Tippe auf die drei Punkte (**⋮**) am rechten Rand, um die Schublade mit **Optionen**, **Info**, dem Design-Schalter und dem Sprach-Schalter zu öffnen.
- **Zurück**: Nutze die Zurück-Geste deines Handys oder den Zurück-Pfeil oben links. Mobile Link geht jeweils einen Bildschirm zurück, genau wie die App auf der Fernsteuerung.
- **Obere Leiste**: Zeigt deine Pilotenfarbe und dein Callsign, die Ansager-Taste und eine Status-Pille. Tippe auf die Ansager-Taste, um gesprochene Rundenzeiten ein- oder auszuschalten.

## Trainingsbildschirme

| Bildschirm | Was du tun kannst |
| :--- | :--- |
| **Training** | Sieh deine letzte Runde mit einer Sparkline der letzten Runden in deiner Pilotenfarbe, deinen Kanal und deinen Streckenstatus. Lies **Persönliche Bestzeit**, **Beste 3-Folge** und **Schnitt** ab. Tippe auf **Sync VTX**, um deinen Kanal an deinen Quad zu senden, oder auf **Freigeben**, um deinen Kanal freizugeben. Deine letzten Runden stehen darunter. |
| **Kanäle** | Wähle ein Band und tippe dann auf einen Kanal. Mobile Link lässt andere Piloten auf ihren Kanälen und zeigt in diesem Band nur Kanäle, die sich nicht mit belegten Kanälen überschneiden. Tippe auf einen belegten Kanal, um ihn mit diesem Piloten zu teilen. |
| **Runden** | Scrolle durch alle Runden. Tippe auf eine Runde, um sie zu streichen, und erneut, um sie wiederherzustellen. Eine gestrichene Runde zeigt eine Löschtaste, und das Löschen fragt nach einer Bestätigung. Tippe auf **Beste**, um zu deiner schnellsten Runde zu springen, und auf **Oben**, um zur neuesten Runde zurückzukehren. |

## Rennbildschirme

| Bildschirm | Was du tun kannst |
| :--- | :--- |
| **Rennen** | Sieh deinen nächsten Lauf, Kanal, Platz und Countdown. Tippe auf **Bereit melden**, wenn du an der Startlinie bist, und auf **Sync VTX**, um deinen Rennkanal zu senden. Verfolge während eines Laufs deine Live-Rundenzahl und Rundenzeiten. |
| **Warteliste** | Nur in Phasen einer offenen Qualifikation. Tippe auf einen freien Platz, um einem Lauf beizutreten, oder auf **Warteliste verlassen**. Deine Zelle zeigt **Du** in deiner Pilotenfarbe. |
| **Zeitplan** | Sieh jeden Lauf mit dem Piloten auf jedem Platz. Ein heller Balken in der Farbe des jeweiligen Piloten markiert jeden Platz. Tippe auf **Zu meinem Lauf** oder **Aktueller Lauf**. |
| **Rangliste** | Sieh die Live-Rangliste mit der Cutoff-Linie. Deine Zeile erscheint in deiner Pilotenfarbe. |

## Profil und Optionen

- **Profil**: Zeigt dein Callsign, deinen Kanal und deine ExpressLRS-UID im Format **(Hex)** und **(Dez.)**. Tippe auf **Wechseln**, um den Piloten zu wechseln, oder auf **Entkoppeln**, um deine UID aus dem Profil zu entfernen. Bei aktivierter Authentifizierung siehst du stattdessen **Abmelden**.
- **Optionen**: Stelle **Runden-Audio** auf **Stimme**, **Piepton** oder **Aus** und wähle eine **Ansagestimme**. Mobile Link sagt "Ansager ein" oder "Ansager aus", wenn du zwischen Stimme und den anderen Modi wechselst.

## Hinweise vom Rennleiter

| Hinweis | Was auf deinem Handy passiert |
| :--- | :--- |
| **Vibrieren** | Dein Handy spielt einen Vibrationston ab. |
| **Nachricht** | Ein Popup zeigt die Nachricht, bis du auf **Verstanden** tippst. |
| **Abmelden** | Mobile Link bringt dich zurück zum Profilbildschirm. |

> [!TIP]
> Lass die Lautstärke deines Handys hoch und Mobile Link geöffnet. Browser pausieren den Ton, wenn die App im Hintergrund läuft oder das Handy gesperrt ist. Mobile Link hält den Bildschirm an, solange die App geöffnet ist.
