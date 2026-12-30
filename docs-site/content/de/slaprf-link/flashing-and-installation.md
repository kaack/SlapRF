---
title: "Flashen & Installation"
linkTitle: "Flashen & Installation"
description: "Flashe die integrierten ExpressLRS-TX- und ELRS-Backpack-Chips deiner Fernsteuerung per USB und lade die EdgeTX-Lua-App auf die SD-Karte."
weight: 6
audience: [pilots, race_directors, practice_directors]
---

Installiere SlapRF Link in zwei Schritten: Flashe die SlapRF-Link-Firmware per USB auf die integrierten Chips **ExpressLRS TX** und **ELRS Backpack** deiner Fernsteuerung und lade die Lua-App auf die SD-Karte. Beide Schritte laufen direkt unten im Browser.

{{< radio-flasher >}}

> [!IMPORTANT]
> SlapRF Link nutzt beide integrierten Chips deiner Fernsteuerung: den **ExpressLRS TX**-Chip und den **ELRS Backpack**-Chip. Führe **`1. Radio Firmware`** einmalig per USB aus, auch wenn bereits offizielle ExpressLRS-Firmware installiert ist. Deine bestehende Bindephrase, Modelleinstellungen und die Kompatibilität mit `3.x`- / `4.x`-Empfängern bleiben vollständig erhalten.

## Voraussetzungen

- Eine [unterstützte EdgeTX-Fernsteuerung](../supported-radios/) mit integriertem ExpressLRS-Modul und ELRS-Backpack-Chip. Externe ExpressLRS-Module werden nicht unterstützt.
- Ein USB-Datenkabel am **USB-C-Datenanschluss** deiner Fernsteuerung (nicht am reinen Ladeanschluss).
- Ein aktives Modell auf deiner Fernsteuerung, das das integrierte ExpressLRS-Modul nutzt.

## Schritt 1: Firmware per USB flashen

### Option A: Komplettes USB-Flashen in einem Durchgang (empfohlen)

1. Schalte deine Fernsteuerung ein.
2. Verbinde deinen Computer mit dem **USB-C-Datenanschluss** der Fernsteuerung und wähle auf dem Display `USB Serial (VCP)`.
3. Klicke oben auf **Funksteuerungs-Flasher öffnen**, wähle **`1. Radio Firmware`** und wähle dein Fernsteuerungsmodell aus.
4. Klicke auf **`Flash Radio`** und wähle den USB-Port deiner Fernsteuerung. Der Flasher aktualisiert beide integrierten Chips in einem Durchgang:
   - **ExpressLRS-TX-Chip**: Erkennt ExpressLRS `3.x` oder `4.x`, aktualisiert den Chip für SlapRF Link und behält deine bestehende Bindephrase sowie alle Einstellungen bei. Spätere Updates überspringen diesen Schritt automatisch, sobald der Chip vorbereitet ist.
   - **ELRS-Backpack-Chip**: Installiert die WLAN-Firmware von SlapRF Link und verknüpft deine übernommene Bindephrase automatisch.

### Option B: Kabelloses Backpack-Update (bestehende SlapRF-Link-Installationen)

Nachdem du eine Fernsteuerung einmal per USB geflasht hast, kannst du spätere Updates für das **ELRS Backpack** per WLAN einspielen:

1. Öffne oben den **Radio-Flasher**, wähle **`1. Radio Firmware`**, wähle dein Fernsteuerungsmodell und klicke im letzten Schritt auf **`Download .bin`**.
2. Öffne die Lua-App **SlapRF Link** auf deiner Fernsteuerung und wähle auf dem WLAN-Bildschirm `More -> Web Portal -> Start Hotspot`.
3. Verbinde deinen Computer oder dein Smartphone mit dem WLAN-Hotspot des Backpacks (`SlapRF Link XXXX`, Passwort `slaprflink`).
4. Öffne im automatisch erscheinenden Portal (oder unter `http://10.0.0.1` / `http://slaprf-link-xxxx.local`) den Tab `Firmware`, lade die `.bin`-Datei hoch und warte einige Sekunden, bis das Backpack neu startet.

> [!NOTE]
> Das Backpack lässt seinen WLAN-Hotspot beim normalen Einschalten ausgeschaltet, damit Rennveranstaltungen frei von zusätzlichen `2.4 GHz`-Hotspots bleiben.

## Schritt 2: Lua-App auf die SD-Karte laden

1. Schalte deine Fernsteuerung ein und verbinde deinen Computer mit dem **USB-C-Datenanschluss** der Fernsteuerung.
2. Wähle auf dem Display `USB Storage (SD)`.
3. Klicke oben auf **Funksteuerungs-Flasher öffnen**, wähle **`2. EdgeTX Lua App`**, klicke auf **`Install Lua App`** und wähle das eingebundene SD-Karten-Laufwerk deiner Fernsteuerung aus. In Safari oder Firefox klicke auf **`Download .zip`** und entpacke das Archiv in das Hauptverzeichnis deiner SD-Karte.
4. Wirf die Laufwerke der Fernsteuerung am Computer sicher aus, ziehe das USB-Kabel ab und starte die Fernsteuerung neu.
5. Öffne `SYS -> Tools -> SlapRF Link`, um die Lua-App zu starten.
