---
title: Runden, Durchflüge & Pausen verwalten
linkTitle: Runden & Pausen verwalten
weight: 5
audience: [pilots, practice_directors, race_directors]
---

SlapRF speichert rohe Gate-Durchflüge als Datenbasis und berechnet alle Runden dynamisch. Jede Korrektur eines Durchflugs, jede gestrichene Runde und jede Akkuwechsel-Pause aktualisiert Sektorzeiten und Ranglisten sofort, während die aufgezeichnete RSSI-Telemetrie vollständig erhalten bleibt.

{{< themed-image light="images/lap-management-rssi.png" dark="images/lap-management-rssi-dark.png" alt="Drei Bearbeitungsfälle im RSSI-Signalverlauf: RF-Fehlauslösung ignorieren, Runde mit ausgelassenem Gate streichen und Akkuwechsel-Pause einfügen" >}}

## Die passende Korrektur wählen

| Flugereignis | Aktion | Auswirkung auf Nachbarrunden & Statistik |
| :--- | :--- | :--- |
| **1. RF-Fehlauslösung (Kurze Runde)** | Falschen **Durchflug** ignorieren oder löschen. | Überspringt den falschen Zwischenimpuls und führt die Teilzeiten wieder zur echten Rundenzeit zusammen (`4.00s + 10.00s -> 14.00s`). |
| **2. Gate auf einer echten Runde ausgelassen** | **Training / Einzelrunden-Quali**: Runde streichen.<br>**Heads-Up / Serienrunden-Quali**: Durchflug ungültig setzen. | Das Streichen behält beide Grenzdurchflüge bei, sodass Nachbarrunden exakt bleiben (und unterbricht laufende Rundenserien). Ein ungültiger Durchflug verbindet `L2 + L3` zu einer längeren Runde (`23.00s`). |
| **3. Landung / Akkuwechsel** | **`Pause`** einfügen (automatisch über **`Max. Rundenzeit`** oder manuell im RSSI-Diagramm). | Beendet den vorherigen Stint am letzten Gate-Durchflug, verwirft die Standzeit am Tisch und wertet den ersten Durchflug nach dem Neustart als neuen Start. |

## Training

Öffne **Training -> Auswertung**, um Runden des ausgewählten Piloten zu bearbeiten:

- **Runde streichen oder wiederherstellen**: Klicke in einer Zeile auf **Runde streichen**, um eine Runde mit ausgelassenem Gate aus `Bestzeit` und `Schnitt` zu nehmen, während angrenzende Runden unverändert bleiben. Klicke auf **Runde wiederherstellen**, um dies rückgängig zu machen.
- **Durchflüge im RSSI-Diagramm bearbeiten**: Klicke in einer Zeile auf **RSSI** und entsperre die Bearbeitung über das **Schloss**-Symbol. Klicke auf **`×`**, um eine Störspitze zu löschen, ziehe einen Marker auf das Signalmaximum oder klicke auf **`+`**, um einen fehlenden Durchflug zu ergänzen.
- **Pause hinzufügen oder entfernen**: Klicke bei einer langen Runde auf **RSSI** und oben im Dialog auf **Pause**, oder lege unter **Training -> Strecke** eine **Max. Rundenzeit** fest, um Boxenstopps automatisch zu trennen. Klicke in der **Auswertung** bei einer `Pause`-Zeile auf Entfernen, um Stints wieder zu verbinden.

## Rennen

Bearbeite Runden während eines Laufs unter **Rennen -> Steuerung** oder nach dem Lauf unter **Rennen -> Auswertung** (ist ein Lauf bereits **Bestätigt**, schalte ihn zuerst zurück auf **Auswertung**):

- **Runden-Chip anklicken**: Klicke in der Pilotenzeile auf einen Runden-Chip, um ihn umzuschalten. In Qualifikationen nach **Schnellster Einzelrunde** wird nur diese Runde gestrichen; in Qualifikationen nach **Aufeinanderfolgenden Runden** sowie in **Heads-Up**-Rennen wird der Durchflug mit der Folgerunde zusammengeführt.
- **RSSI-Diagramm bearbeiten**: Klicke in der **Lauf-Auswertung** auf das Signalsymbol neben dem Callsign eines Piloten, um eine RF-Störspitze zu ignorieren oder zu löschen, einen Marker auf das Maximum zu ziehen oder mit **`+`** einen fehlenden Durchflug einzufügen, und klicke auf **Speichern**.
- **Pilotenstatus setzen**: Öffne das Marshal-Menü in der Pilotenzeile, um `DNF`, `DNS`, `DQ` oder eine Zeitstrafe zuzuweisen, und stelle den Lauf anschließend auf **Bestätigt**.
