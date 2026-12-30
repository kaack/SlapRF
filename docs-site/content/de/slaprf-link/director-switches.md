---
title: "Rennleiter-Schalter"
linkTitle: "Rennleiter-Schalter"
description: "Belege physische Schalter oder logische EdgeTX-Schalter an deiner Fernsteuerung, um Läufe mit den Händen an den Sticks zu starten oder per Not-Stopp abzubrechen."
weight: 11
audience: [race_directors]
---

Belege physische Schalter oder logische EdgeTX-Schalter an deiner Fernsteuerung, um einen Lauf mit den Händen an den Sticks zu starten, abzubrechen, zu beenden oder per Not-Stopp anzuhalten.

## Schalter konfigurieren

1. Weise deinem Pilotenprofil die [Rennleiter-Rolle](../running-events-as-director/) zu und öffne das Rennen in **SlapRF Link** auf deiner Fernsteuerung.
2. Öffne `Settings` im Rennleiter-Menü.
3. Wähle `Start / Stop Heat` (Lauf starten / stoppen) oder `Emergency Stop` (Not-Stopp) und drücke `ENTER`, um die Belegung zu bearbeiten.
4. Wähle einen Schalter über eine der beiden Methoden:
   - **Automatische Erkennung**: Betätige einen physischen Schalter oder löse einen logischen Schalter aus. Das Feld zeigt Schalter und Position sofort live an und bleibt im Bearbeitungsmodus, damit du jede Stellung testen kannst.
   - **Scrollrad**: Drehe das Rad, um `OFF`, eine physische Schalterstellung oder einen logischen Schalter von `L01` bis `L16` auszuwählen.
5. Drücke `ENTER` zum Speichern oder `RTN` zum Abbrechen.

SlapRF Link speichert deine Schalterbelegungen auf der SD-Karte der Fernsteuerung. Die Schalter sind aktiv, solange SlapRF Link auf dem Display geöffnet ist und du für das aktive Rennen die Rennleiter-Rolle besitzt.

## Schalteraktionen

| Belegung | Laufstatus | Aktion | Aktiv wenn Armed |
| :--- | :--- | :--- | :---: |
| **`Start / Stop Heat`** | Bereitgestellt | Startet den Lauf-Countdown | {{< no >}} |
| **`Start / Stop Heat`** | Countdown | Bricht den Countdown ab | {{< no >}} |
| **`Start / Stop Heat`** | Läuft | Beendet den Lauf | {{< no >}} |
| **`Emergency Stop`** | Beliebig | Stoppt den Lauf sofort und weist Piloten an, auf den Startplätzen zu bleiben | {{< yes >}} |

### Wo jeder Schalter aktiv ist

- **`Start / Stop Heat`**:
  - Bildschirm `Run` in der Rennleiter-Ansicht
  - Bildschirm `My Race` in der Pilotenansicht
- **`Emergency Stop`**:
  - Jeder Bildschirm in der Rennleiter- oder Pilotenansicht, außer `Settings`

## Unterstützte Schaltertypen

SlapRF Link löst bei jedem Wechsel in die zugewiesene Stellung genau einmal aus.

- **Taster (Momentary)**: Einmal ziehen oder drücken zum Auslösen, dann loslassen. Ideal für `Start / Stop Heat`, zum Beispiel `SH ↓`.
- **2-Stufen-Schalter**: Zum Auslösen in die belegte Stellung umlegen. Zum erneuten Auslösen zurückstellen und wieder umlegen.
- **3-Stufen-Schalter**: Obere, mittlere oder untere Stellung belegen. Die Mittelstellung löst sowohl beim Wechsel von oben in die Mitte als auch von unten in die Mitte aus.
- **Logischer Schalter**: `L01` bis `L16` belegen. Löst jedes Mal aus, wenn der logische Schalter aktiv (`true`) wird.

## Beispiel: Zwei-Schalter-Kombination für Not-Stopp

Kombiniere zwei Schalter in EdgeTX, damit `Emergency Stop` nur bei gleichzeitigem Ziehen beider Schalter auslöst:

1. Öffne `Model Setup -> Logical Switches` auf deiner Fernsteuerung.
2. Konfiguriere `L01` mit `Func = AND`, `V1 = SH↓` und `V2 = SF↓`.
3. Setze `Delay` optional auf `0.3`, um ein kurzes Halten zu verlangen.
4. Öffne `SlapRF Link -> Race Director -> Settings -> Emergency Stop` und drücke `ENTER`.
5. Ziehe `SH↓` und `SF↓` gleichzeitig, bis `L01` erscheint, und drücke `ENTER` zum Speichern.
