---
title: Events als Rennleiter steuern
weight: 11
audience: [race_directors, practice_directors]
---

Renn- und Trainingsleiter können eine gesamte Session von der Startlinie aus führen und trotzdem ihre eigenen Akkus und Läufe mit derselben Fernsteuerung fliegen.

## Rennleiter-Rolle zuweisen

In der SlapRF App vergibst du die Rolle **Director** (Rennleiter) pro Rennen oder Trainingssession. Du kannst für dasselbe Event einen Rennleiter oder mehrere Co-Rennleiter freischalten.

1. Öffne **Piloten**, **Training -> Piloten** oder **Rennen -> Piloten** in der SlapRF App.
2. Klicke in der Pilotenzeile auf das **SlapRF Link**-Symbol.
3. Wähle den Tab **Rollen**.
4. Schalte **Director** für jedes Rennen und jede Trainingssession ein, die dieser Pilot leiten soll, und klicke auf **Speichern**.

Hat der Pilot **SlapRF Link** bereits auf seiner Fernsteuerung geöffnet, aktualisiert sich seine Rolle automatisch über das lokale WLAN.

## Events an der Fernsteuerung öffnen oder wechseln

Reguläre Piloten treten automatisch der Session bei, die gerade auf der Strecke aktiv ist. Piloten mit der Rolle **Director** erhalten auf der Fernsteuerung eine Event-Auswahl, mit der sie jede Session öffnen, prüfen oder starten können:

1. Wähle ein Rennen oder eine Trainingssession aus der Liste **Select Event**, um Status, Format und Pilotenanzahl zu prüfen.
2. Wähle **Open**, um dieses Event in der **Rennleiter-Ansicht** zu öffnen.
3. Öffne **Run**, um die Session zu starten, zu pausieren oder fortzusetzen. Läuft bereits ein anderes Event auf der Strecke, bestätige die Rückfrage, um das andere Event zuerst zu pausieren.
4. Um später zu einem anderen Rennen oder Training zu wechseln, drücke im Hauptmenü **RTN** oder tippe auf den Zurück-Pfeil, um zu **Select Event** zurückzukehren.

## Zwischen Rennleiter- und Pilotenansicht wechseln

Wenn du im selben Rennen oder Training mitfliegst, das du leitest, kannst du im Hauptmenü jederzeit zwischen **Rennleiter-Ansicht** und **Pilotenansicht** wechseln:

{{< themed-image light="/images/slaprf-link-director-role-switch.gif" dark="/images/slaprf-link-director-role-switch-dark.gif" alt="Wechsel zwischen Rennleiter-Ansicht und Pilotenansicht auf EdgeTX-Farbfernsteuerungen" >}}

- **Rennleiter-Ansicht (`DIR`)**: Streckenregeln anpassen, Piloten einchecken, Läufe steuern und `5.8 GHz`-RSSI-Durchflüge prüfen.
- **Pilotenansicht (`PILOT`)**: Öffne **My Race** oder **My Practice**, um deinen zugewiesenen Lauf und Kanal zu prüfen, deinen VTX-Kanal an deinen Quad zu senden, dich als **Bereit** zu markieren, der Warteschlange an der Startlinie beizutreten und deine persönlichen Sektor- und Rundenzeiten abzulesen.

### Farbfernsteuerungen

Nutze den Umschalter **`DIR | PILOT`** in der oberen Kopfleiste des Hauptmenüs. Tippe auf Touchscreen-Fernsteuerungen direkt auf **`PILOT`**, oder drehe das Scrollrad nach oben auf **`DIR | PILOT`** und drücke **ENTER**, um die Ansicht zu wechseln. Wähle an derselben Stelle **`DIR`**, um zur **Rennleiter-Ansicht** zurückzukehren.

### Monochrom-Fernsteuerungen

Monochrom-Fernsteuerungen bieten denselben Wechsel zwischen **`DIR`** und **`PILOT`** in beiden Menüstilen:

- **Karussell-Menü**: Drehe das Scrollrad nach oben auf das Abzeichen **`DIR`** oder **`PILOT`** oben rechts in der Kopfleiste und drücke **ENTER**. Drehe zum Umschalten und drücke **ENTER**, um die Ansicht zu wechseln.
- **Listenmenü**: Wähle ganz oben im Hauptmenü die Zeile **Current View**, drehe das Scrollrad zum Umschalten zwischen **`DIR`** und **`PILOT`** und drücke **ENTER**.

{{< themed-image light="/images/slaprf-link-director-mono-switch.png" dark="/images/slaprf-link-director-mono-switch-dark.png" alt="Wechsel zwischen Rennleiter-Ansicht und Pilotenansicht auf monochromen EdgeTX-Fernsteuerungen" >}}

> [!TIP]
> Belegte [Rennleiter-Schalter](../director-switches/) bleiben auch in der **Pilotenansicht** aktiv. Du kannst **Start / Stop Heat** auf den Startblöcken direkt aus deinem Bildschirm **My Race** auslösen, und **Emergency Stop** funktioniert auf jedem Rennbildschirm.

## Rennleiter-Werkzeuge an der Startlinie

| Bildschirm | Was du tun kannst |
| :--- | :--- |
| **Track** | Minimale Rundenzeit anpassen und den Status der Gate-Timer prüfen. |
| **Pilots** | Piloten in der Teilnehmerliste ein- oder auschecken und Videokanäle zuweisen. |
| **Queue** | Die Warteschlange der Piloten an der Startlinie in Phasen einer offenen Qualifikation verwalten. |
| **Run** | Gesetzte Piloten benachrichtigen, VTX-Kanäle senden, die Uhr starten oder pausieren und Lauf-Ergebnisse bestätigen. |
| **Schedule** | Abgeschlossene, aktive und kommende Läufe im gesamten Turnierbaum durchsuchen. |
| **Review** | Läufe entsperren oder letzte Trainingsrunden im **RSSI-Durchflug-Editor** öffnen, um Gate-Durchflüge hinzuzufügen, zu verschieben oder zu ignorieren. |
| **Standings** | Live-Ranglisten des Rennens oder Bestzeiten-Ranglisten im Training ansehen. |
| **Signals** | Live-`5.8 GHz`-RSSI-Balken und Kanalverläufe aktiver Piloten überwachen. |

## Piloten aus der SlapRF App benachrichtigen

Öffne am Zeitnahme-Rechner die Konfigurationsseite **Pilot Link** in der SlapRF Haupt-App, um einen einzelnen Piloten anzuvibrieren oder ihm eine Nachricht zu senden, oder sende eine Nachricht per Rundruf an alle verbundenen Fernsteuerungen und Handys. Siehe [Optionen & Pilot Link](../pilot-link-settings/#die-konfigurationsseite-pilot-link).
