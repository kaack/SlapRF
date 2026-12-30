---
title: "Events als Rennleiter steuern"
linkTitle: "Events als Rennleiter steuern"
description: "Weise Piloten die Rennleiter-Rolle zu, öffne Trainings und Rennen an der Startlinie und wechsle zwischen Rennleiter- und Pilotenansicht."
weight: 9
---

Renn- und Trainingsleiter können eine komplette Session von der Startlinie aus führen und gleichzeitig ihre eigenen Akkus und Läufe mit derselben Fernsteuerung fliegen.

## Rennleiter-Rolle zuweisen

In der SlapRF App vergibst du die Rolle **Director** (Rennleiter) pro Rennen oder Trainingssession. Du kannst für ein Event einen einzelnen Rennleiter oder mehrere Co-Rennleiter freischalten.

1. Öffne **Piloten**, **Training -> Piloten** oder **Rennen -> Piloten** in der SlapRF App.
2. Klicke in der Zeile des Piloten auf das **SlapRF Link**-Symbol.
3. Wähle den Tab **Rollen**.
4. Schalte **Director** für jedes Rennen und jede Trainingssession ein, die dieser Pilot leiten soll, und klicke auf **Speichern**.

Hat der Pilot **SlapRF Link** bereits auf seiner Fernsteuerung geöffnet, aktualisiert sich seine Rolle automatisch über das lokale WLAN.

## Events an der Fernsteuerung öffnen oder wechseln

Reguläre Piloten treten automatisch der aktuell auf der Strecke laufenden Session bei. Piloten mit der Rolle **Director** erhalten auf der Fernsteuerung eine Event-Auswahl, über die sie jede Session öffnen, prüfen oder starten können:

1. Wähle in der Liste `Select Event` ein Rennen oder eine Trainingssession aus, um Status, Format und Pilotenanzahl zu prüfen.
2. Wähle `Open`, um dieses Event in der **Rennleiter-Ansicht** zu betreten.
3. Öffne `Run`, um die Session zu starten, zu pausieren oder fortzusetzen. Läuft bereits ein anderes Event auf der Strecke, bestätige den Hinweis, um das andere Event zuerst zu pausieren.
4. Um später zu einem anderen Rennen oder Training zu wechseln, drücke im Hauptmenü `RTN` oder tippe auf den Zurück-Pfeil, um zu `Select Event` zurückzukehren.

## Zwischen Rennleiter- und Pilotenansicht wechseln

Wenn du im selben Rennen oder Training mitfliegst, das du leitest, kannst du im Hauptmenü jederzeit zwischen **Rennleiter-Ansicht** und **Pilotenansicht** umschalten:

{{< themed-image light="/images/slaprf-link-director-role-switch.gif" dark="/images/slaprf-link-director-role-switch-dark.gif" alt="Wechsel zwischen Rennleiter-Ansicht und Pilotenansicht auf EdgeTX-Farbfernsteuerungen" >}}

- **Rennleiter-Ansicht (`DIR`)**: Streckenregeln anpassen, Piloten einchecken, Läufe steuern und `5.8 GHz`-RSSI-Durchflüge prüfen.
- **Pilotenansicht (`PILOT`)**: Öffne `My Race` oder `My Practice`, um deinen zugewiesenen Lauf und Kanal zu sehen, deinen VTX-Kanal mit `Sync VTX` an den Quad zu senden, dich mit `Ready` startklar zu melden, dich in die Warteschlange einzureihen und deine Runden- und Sektorzeiten abzulesen.

### Farbfernsteuerungen

Nutze den Umschalter **`DIR | PILOT`** in der oberen Kopfleiste des Hauptmenüs. Tippe auf Touchscreen-Fernsteuerungen direkt auf **`PILOT`** oder drehe das Scrollrad nach oben auf **`DIR | PILOT`** und drücke `ENTER`, um die Ansicht zu wechseln. Wähle an derselben Stelle **`DIR`**, um zur **Rennleiter-Ansicht** zurückzukehren.

### Monochrom-Fernsteuerungen

Monochrom-Fernsteuerungen bieten denselben Wechsel zwischen **`DIR`** und **`PILOT`** in beiden Menüstilen:

- **Karussell-Menü (`Carousel`)**: Drehe das Scrollrad nach oben auf das Abzeichen **`DIR`** oder **`PILOT`** oben rechts in der Kopfleiste und drücke `ENTER`. Drehe das Rad zum Umschalten und bestätige mit `ENTER`.
- **Listenmenü (`List`)**: Wähle ganz oben im Hauptmenü die Zeile `Current View`, drehe das Scrollrad zum Umschalten zwischen **`DIR`** und **`PILOT`** und drücke `ENTER`.

{{< themed-image light="/images/slaprf-link-director-mono-switch.png" dark="/images/slaprf-link-director-mono-switch-dark.png" alt="Wechsel zwischen Rennleiter-Ansicht und Pilotenansicht auf monochromen EdgeTX-Fernsteuerungen" >}}

> [!TIP]
> Zugewiesene [Rennleiter-Schalter](../director-switches/) bleiben auch in der **Pilotenansicht** aktiv. Du kannst `Start / Stop Heat` auf den Startblöcken direkt aus deinem Bildschirm `My Race` heraus auslösen, und `Emergency Stop` funktioniert auf jedem Rennbildschirm.

## Rennleiter-Werkzeuge an der Startlinie

| Bildschirm | Funktionen |
| :--- | :--- |
| **`Track`** | Minimale Rundenzeit anpassen und den Status der Gate-Timer prüfen. |
| **`Pilots`** | Piloten in der Teilnehmerliste ein- oder auschecken und Videokanäle zuweisen. |
| **`Queue`** | Warteschlange der Piloten an der Startlinie während Phasen einer offenen Qualifikation verwalten. |
| **`Run`** | Gesetzte Piloten aufrufen, VTX-Kanäle senden, die Uhr starten oder pausieren und Lauf-Ergebnisse bestätigen. |
| **`Schedule`** | Abgeschlossene, aktive und kommende Läufe im gesamten Turnierbaum durchsuchen. |
| **`Review`** | Läufe entsperren oder letzte Trainingsrunden im **RSSI-Durchflug-Editor** öffnen, um Gate-Durchflüge hinzuzufügen, zu verschieben oder zu streichen. |
| **`Standings`** | Live-Rangliste des Rennens oder Bestzeiten-Rangliste im Training ansehen. |
| **`Signals`** | Live-`5.8 GHz`-RSSI-Balken und Kanalverläufe aller aktiven Piloten überwachen. |

## Piloten aus der SlapRF App benachrichtigen

Öffne am Timing-Rechner **Pilot Link**, um einen einzelnen Piloten anzupingen (**Vibrieren**) oder ihm eine Nachricht zu senden, oder sende per **Rundruf** eine Nachricht an alle verbundenen Fernsteuerungen und Handys. Siehe [Optionen & Pilot Link](../pilot-link-settings/#pilot-link-seite).
