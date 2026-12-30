---
title: Rennevent durchführen
weight: 4
audience: [race_directors]
---

SlapRF bietet eine vollständige Rennsteuerung für Clubrennen, Qualifikationen, K.-o.-Turnierbäume und offizielle MultiGP-Chapter-Events.

## Erstellen oder importieren

Öffne in der Hauptnavigation **Rennen**, um ein neues Event anzulegen:

| Option | Ablauf |
| :--- | :--- |
| Integrierte Vorlagen | Starte mit Qualifikation + Finale, Doppel-K.-o., Einzel-K.-o., Offene Qualifikation, Punkte-Finale, Chase the Ace oder einem leeren benutzerdefinierten Format. |
| MultiGP-Import | Hinterlege unter **Einstellungen -> MultiGP** den API-Schlüssel deines Chapters, um angemeldete Piloten, VTX-Kanäle und Runden direkt aus MultiGP abzurufen. |

## Strecke & Zeitnahmeregeln

Öffne innerhalb eines Events den Tab **Strecke**, um den Kurs für dieses Rennen festzulegen:

- Ziehe aktive Timer in Flugrichtung auf die Streckenlinie und klicke auf die Zielflagge unter dem Start-/Ziel-Gate.
- Wähle bei SlapRF-Timern unter **Durchflugdetektor** zwischen **AI** und **DSP**. Siehe [KI-Erkennung & Training](../ai-crossing-detection).
- Lege streckenweite **Zeitnahmeregeln** fest oder wähle einen einzelnen Timer-Chip aus, um Regeln gezielt für ein Gate anzupassen.

Jedes Rennen speichert seine Strecke und Zeitnahmeregeln unabhängig. Sobald ein Rennen abgeschlossen oder verworfen wird, werden Strecke und Regeln schreibgeschützt gesperrt.

## Format & Läufe

Öffne im Event den Tab **Format**, um Phasen, Aufstiegsregeln und Laufbesetzungen in einem der beiden Editoren einzurichten:

- **Format-Arbeitsfläche**: Ziehe Phasenknoten und verbinde Aufstiegspfade visuell, etwa um die Top 8 aus der Qualifikation in das Haupt-Doppel-K.-o. und die Plätze 9 bis 16 in die Trostrunde zu leiten.
- **Format-Tabelle**: Bearbeite Laufanzahl, Plätze pro Lauf, VTX-Kanäle, Laufdauer und Wertungsmodus.

> [!TIP]
> Aktiviere vor dem Renntag den **Simulator**-Modus, um eigene Phasenübergänge, Aufstiegsregeln und Tie-Breaker komplett ohne angeschlossene Hardware durchzutesten.

## Live-Rennsteuerung

Wechsle zum Tab **Rennen**, sobald die Piloten an die Startlinie treten:

1. Wähle den nächsten Lauf und prüfe die zugewiesenen VTX-Kanäle der Piloten. Nutzen die Piloten ExpressLRS Backpacks, klicke auf **Kanäle senden**, um Brillen- und Copter-VTX-Kanäle vor dem Armen per Funk zu setzen (siehe [VTX-Steuerung im Rennen](../vtx-control/)).
2. Klicke auf **Lauf starten**. SlapRF spielt die Startvorbereitungs-Ansage ab, wartet die eingestellte Startverzögerung ab, löst das Startsignal aus und schaltet die Durchflugerkennung scharf.
3. Während des Laufs aktualisieren sich Rangliste, Sektor-Abstände sowie Führungs- und Rundenansagen in Echtzeit. Läuft die Uhr ab, ertönt das Schlusssignal, während die Zeitnahme offen bleibt, bis alle aktiven Piloten ihre laufende Runde beendet haben.
4. Klicke auf **Nächster Lauf**, um fortzufahren. Sobald eine Phase abgeschlossen ist, werden nachfolgende Turnierbäume automatisch besetzt.

## Marshal-Prüfung

Reklamiert ein Pilot einen fehlenden Durchflug oder einen Frühstart, öffne in der **Rennsteuerung** die Auswertung des beendeten Laufs, um den aufgezeichneten RSSI-Signalverlauf am Start-/Ziel-Gate samt allen Durchflugmarkern zu prüfen. Rennleiter können einen falschen Durchflug ungültig setzen, einen fehlenden Durchflug exakt auf der Signalspitze einfügen oder eine Wiederholung des Laufs ansetzen; die Rangliste aktualisiert sich sofort (siehe [Runden, Durchflüge & Pausen verwalten](../managing-laps)).

## Ergebnisse & MultiGP

Öffne jederzeit die Podiumsansicht, um die Gesamtrangliste des Events einzusehen. Klicke bei MultiGP-Chapter-Rennen auf **Zu MultiGP hochladen**, um abgeschlossene Rundenzeiten und Endplatzierungen direkt auf deine MultiGP-Eventseite zu übertragen.
