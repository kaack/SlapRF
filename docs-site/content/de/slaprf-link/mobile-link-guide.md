---
title: Mobile Link verwenden
weight: 12
---

Scanne im Strecken-WLAN den QR-Code des Rennleiters, um Mobile Link im Handy-Browser zu öffnen, dich in deinem Pilotenprofil anzumelden und Trainings oder Rennläufe von der Startlinie aus zu verfolgen.

Dein Rennleiter muss **Mobile Link** zuerst einschalten. Siehe [Optionen & Pilot Link](../pilot-link-settings/).

## Mobile Link auf dem Handy öffnen

1. Verbinde dein Handy mit demselben WLAN oder Hotspot wie den SlapRF Zeitnahme-Rechner.
2. Bitte den Rennleiter, den **Mobile Link QR**-Code auf der Konfigurationsseite **Pilot Link** in der SlapRF Haupt-App anzuzeigen.
3. Scanne den QR-Code mit der Handykamera und warte, bis der Ladebildschirm fertig ist.

Kann deine Kamera den Code nicht scannen, tippe die Adresse unter dem QR-Code in deinen Browser ein. Sie sieht etwa so aus: `http://192.168.1.26:8090/fly/`.

## In deinem Pilotenprofil anmelden

Die Anmeldung läuft in denselben drei Schritten wie in der EdgeTX-App auf der Fernsteuerung. Die untere Navigationsleiste erscheint, sobald du einem Event beitrittst.

### Schritt 1: Bindephrase eingeben

1. Gib deine ExpressLRS-Bindephrase oder deine 6-Byte-UID ein.
2. Tippe auf **Fortfahren** oder bei aktivierter Authentifizierung auf **Anmelden**.

Mobile Link merkt sich deine Phrase auf diesem Handy, sodass du sie beim nächsten Mal nicht neu eingeben musst.

### Schritt 2: Profil bestätigen

- Findet SlapRF ein Pilotenprofil zu deiner UID, tippe auf **Weiter als `<Callsign>`**.
- Gehört das Profil jemand anderem, tippe auf **Nicht ich**.
- Passt noch kein Profil zu deiner UID, tippe auf **Vorhandenes**, um dein Callsign aus der Liste zu wählen, oder auf **Profil erstellen**, um dich selbst anzulegen. Nach der Auswahl kehrst du zu **Weiter als `<Callsign>`** zurück.

Bei aktivierter Authentifizierung können Piloten selbst keine Profile wählen oder anlegen. Passt kein Profil zu deiner UID, bitte den Administrator, deine Bindephrase in der SlapRF Haupt-App in deinem Pilotenprofil einzutragen. Siehe [Authentifizierung & Piloten-Kopplung](../authentication-and-pairing/).

### Schritt 3: Aktivem Event beitreten

- Läuft ein Training oder ein Rennen, tippe auf **Training beitreten** oder **Rennen beitreten**.
- Läuft noch kein Event, zeigt der Bildschirm **Kein aktives Event**. Lass die Seite offen: Sie aktualisiert sich automatisch, sobald der Rennleiter eine Session startet.

### Später zurückkehren

Beim nächsten Öffnen von Mobile Link prüft der Bildschirm **Sitzung fortsetzen** den Server, dein gespeichertes Profil und das aktive Event. Tippe auf **Weiter**, um direkt wieder einzusteigen, oder auf **Einrichtung**, um wieder bei Schritt 1 zu starten.

## In Mobile Link navigieren

- **Untere Leiste**: Wische das untere Menü seitlich, um weitere Bildschirme zu erreichen. Tippe auf die drei Punkte (**⋮**) am rechten Rand, um die Schublade für **Optionen**, **Info**, den Design-Schalter und den Sprach-Schalter zu öffnen.
- **Zurück-Navigation**: Nutze die Zurück-Geste deines Handys oder tippe oben links auf den Zurück-Pfeil, um Schritt für Schritt zurückzugehen, genau wie auf der Fernsteuerung.
- **Obere Leiste**: Zeigt deine Pilotenfarbe und dein Callsign, die Ansager-Taste und deine aktuelle Streckenstatus-Pille. Tippe auf die Ansager-Taste, um gesprochene Rundenzeiten ein- oder auszuschalten.

## Trainingsbildschirme

- **My Practice**: Zeigt deine letzte Rundenzeit neben einer Sparkline der letzten Runden in deiner Pilotenfarbe, deinen aktuellen Videokanal und deinen Streckenstatus. Darunter siehst du **Persönliche Bestzeit**, **Beste 3-Folge**, **Schnitt** und deine letzten Runden. Tippe auf **Sync VTX**, um deinen Kanal auf deinen Quad zu senden, oder auf **Freigeben**, um deinen Kanal nach dem Fliegen freizugeben.
- **Kanäle**: Wähle ein Videoband und tippe dann auf einen Kanal. Mobile Link lässt andere Piloten auf ihren zugewiesenen Kanälen und zeigt in deinem gewählten Band nur Kanäle, die sich nicht mit bereits belegten Kanälen überschneiden. Tippe auf einen belegten Kanal, wenn du ihn mit diesem Piloten teilen willst.
- **Runden**: Scrolle durch jede aufgezeichnete Runde. Tippe auf eine Runde, um sie zu streichen, und erneut, um sie wiederherzustellen. Ist eine Runde gestrichen, tippe auf die Löschtaste und bestätige, um sie endgültig zu entfernen. Tippe auf **Beste**, um zu deiner schnellsten Runde zu springen, oder auf **Oben**, um zur neuesten Runde zurückzukehren.

## Rennbildschirme

- **My Race**: Zeigt deinen nächsten Lauf, deinen zugewiesenen Kanal, deine Position und den Start-Countdown. Tippe auf **Bereit melden**, sobald du an der Startlinie bist, und auf **Sync VTX**, um deinen Rennkanal auf deinen Quad zu senden. Während eines Laufs verfolgst du hier live deine Rundenzahl und Rundenzeiten.
- **Warteliste**: Erscheint in Phasen einer offenen Qualifikation. Tippe auf einen freien Platz, um einem Lauf beizutreten, oder auf **Warteliste verlassen**, um auszusteigen. Dein Platz zeigt **Du** in deiner Pilotenfarbe.
- **Zeitplan**: Listet jeden Lauf und die darin gesetzten Piloten auf, markiert mit einem hellen Balken in der Farbe jedes Piloten. Tippe auf **Zu meinem Lauf** oder **Aktueller Lauf**, um deinen Platz schnell zu finden.
- **Rangliste**: Zeigt die Live-Rangliste und die Cutoff-Linie, wobei deine Zeile in deiner Pilotenfarbe hervorgehoben ist.

## Profil und Optionen

- **Profil**: Zeigt dein Callsign, deinen Videokanal und deine ExpressLRS-UID sowohl im Format **(Hex)** als auch **(Dec.)**. Tippe auf **Wechseln**, um den Piloten zu wechseln, oder auf **Entkoppeln**, um deine UID aus dem Profil zu löschen. Bei aktivierter Authentifizierung siehst du stattdessen **Abmelden**.
- **Optionen**: Stelle **Runden-Audio** auf **Stimme**, **Piepton** oder **Aus** und wähle eine **Ansagestimme**. Mobile Link sagt „Ansager ein“ oder „Ansager aus“, wenn du zwischen Stimme und den anderen Audio-Modi wechselst.

## Hinweise vom Rennleiter

Der Rennleiter kann dich über die Konfigurationsseite **Pilot Link** in der SlapRF Haupt-App erreichen:

- **Vibrieren**: Spielt einen Vibrationston auf dem Handy ab, sodass du den Hinweis zuverlässig in iOS- und Android-Browsern bemerkst.
- **Nachricht**: Öffnet ein Popup mit der Nachricht des Rennleiters, bis du auf **Verstanden** tippst.
- **Abmelden**: Meldet dein Handy ab und bringt dich zurück zum Profilbildschirm.

> [!TIP]
> Lass die Lautstärke deines Handys hoch und Mobile Link auf dem Bildschirm geöffnet. Mobile Browser pausieren den Ton, wenn ein Tab in den Hintergrund wechselt oder das Handy gesperrt wird. Mobile Link hält deinen Bildschirm wach, solange es geöffnet ist.
