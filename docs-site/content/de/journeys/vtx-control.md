---
title: VTX-Steuerung im Rennen
weight: 9
audience: [race_directors]
---

Die VTX-Steuerung im Rennen ist für organisierte Wettbewerbe gedacht, bei denen die Rennleitung vor dem Start eines Laufs sicherstellen möchte, dass jeder Pilot auf dem zugewiesenen Videokanal und der richtigen VTX-Sendeleistung funkt.

Wenn du vor einem anstehenden Lauf die Kanäle sendest, überträgt SlapRF den zugewiesenen Kanal und die Leistungsstufe jedes Piloten an dessen ExpressLRS-Fernsteuerung, die den Befehl über die Steuerverbindung an den VTX des Copters weiterleitet.

## Was du benötigst

| Komponente | Minimum | Empfohlen | Aufgabe |
| :--- | :--- | :--- | :--- |
| **Radio ELRS TX** | `v3.3.0` | `v3.5.0+` | Empfängt den Kanalbefehl vom TX-Backpack und leitet ihn über den VTX Administrator an den Copter weiter. |
| **Radio-TX-Backpack** | `v1.4.0` | `v1.5.9+` | Funk-Backpack-Chip im Sendemodul der Fernsteuerung, der Kanalbefehle vom Timer empfängt. |
| **Copter-VTX-Setup** | 48-Kanal-Tabelle | SmartAudio, Tramp oder MSP VTX | Mit der Fernsteuerung gebundener Flight Controller mit konfigurierter 48-Kanal-Standard-VTX-Tabelle (`A, B, E, F, R, L`). |

## Fernsteuerung des Piloten einrichten

1. Öffne auf der Fernsteuerung des Piloten das **ExpressLRS-Lua**-Skript und wähle **Backpack**.
2. Stelle **Backpack** auf **On**.
3. Prüfe die im Menü angezeigte **Backpack**-Firmware-Version. Sie muss **`1.4.0` oder neuer** sein (`1.5.9` empfohlen).

> [!IMPORTANT]
> **Das TX-Backpack deiner Fernsteuerung ist ein eigener Chip neben dem ELRS-Hauptsendemodul.**
> Ein Update der ExpressLRS-TX-Hauptfirmware aktualisiert nicht das TX-Backpack. Viele Fernsteuerungen werden ab Werk mit Backpack-Firmware `1.3.x` ausgeliefert, die eingehende VTX-Kanalbefehle eines Timers ignoriert.

### Radio-TX-Backpack per WLAN aktualisieren

Ist die Backpack-Version der Fernsteuerung älter als `1.4.0`, aktualisiere sie einmalig per WLAN:

1. Öffne den ExpressLRS Configurator oder den ExpressLRS Web Flasher und wähle den Tab **Backpack**.
2. Wähle Version **`1.5.9`** oder neuer, wähle dein TX-Backpack-Zielgerät, stelle als Flash-Methode **WIFI** ein, lasse die Bindephrase leer und lade die Firmware-Datei herunter (`.bin.gz` für `ESP8285`-Fernsteuerungen wie Boxer, Pocket und TX16S; `.bin` für `ESP32-C3`-Fernsteuerungen wie TX15, TX16S MK3 und GX12).
3. Öffne auf der Fernsteuerung **ExpressLRS Lua -> WiFi Connectivity -> Enable Backpack WiFi**. Wähle **Backpack WiFi**, nicht TX WiFi.
4. Verbinde dich mit dem WLAN `ExpressLRS TX Backpack` (Passwort `expresslrs`) und öffne `http://10.0.0.1`.
5. Öffne den Tab **Update**, lade die Firmware-Datei aus Schritt 2 hoch (nicht entpacken), warte auf **Update Success** und starte die Fernsteuerung neu.
6. Prüfe unter **ExpressLRS Lua -> Backpack**, dass **Backpack** auf **On** steht. Das TX-Hauptmodul synchronisiert die Bind UID des Piloten automatisch mit dem aktualisierten Backpack.

> [!TIP]
> Da die Bindephrase leer bleibt, genügen eine einzige `ESP8285`-`.bin.gz`-Datei und eine einzige `ESP32-C3`-`.bin`-Datei auf deinem Smartphone, um am Flugfeld die Fernsteuerung jedes beliebigen Piloten ohne Einzel-Build zu aktualisieren.

### Bindephrase der Fernsteuerung per WLAN setzen

Das TX-Backpack der Fernsteuerung übernimmt seine Bind UID automatisch vom ExpressLRS-TX-Hauptmodul. So setzt oder änderst du die Bindephrase ohne erneutes Flashen:

1. Öffne auf der Fernsteuerung **ExpressLRS Lua -> WiFi Connectivity -> Enable WiFi** (wähle TX Wi-Fi, nicht Backpack Wi-Fi).
2. Verbinde dich mit dem WLAN `ExpressLRS TX` (Passwort `expresslrs`) und öffne `http://10.0.0.1`.
3. Gib deine **Binding Phrase** ein und klicke auf **Save & Reboot**.

## Piloten in SlapRF einrichten

Du kannst entweder die ExpressLRS-Bindephrase eines Piloten oder seine Bind UID (dezimal oder hexadezimal) eingeben. SlapRF wandelt Bindephrasen sofort in eine Bind UID um und speichert niemals Klartextphrasen auf der Festplatte oder in Exportdateien. Jeder Pilot hat eine einzige Bindephrase, die SlapRF für Fernsteuerung und Brille verwendet.

1. Verbinde deinen SlapRF-Timer und schalte unter **Optionen -> SlapRF Link** die Option **Radio Link aktivieren** ein.
2. Klicke im Tab **Piloten** oder in der **Pilotenliste** eines Trainings bzw. Rennens auf das **SlapRF Link**-Symbol in der Pilotenzeile. Tippe auf Mobilgeräten im Tab **Piloten** auf den Piloten und wähle **SlapRF Link**.
3. Gib die ExpressLRS-Bindephrase oder Bind UID des Piloten ein.
4. Öffne den Tab **Funk** und klicke auf **VTX-Push testen**, um einen Testkanal an die Fernsteuerung zu senden.
5. Bitte den Piloten, auf seiner Fernsteuerung **ExpressLRS Lua -> VTX Administrator** zu öffnen und den Kanalwechsel zu bestätigen.
6. Lege bei Bedarf eine eigene **VTX-Sendeleistung** pro Pilot fest und klicke auf **Speichern**.

## VTX-Kanäle vor einem Lauf senden

Standardmäßig fordert SlapRF zusammen mit dem zugewiesenen Rennkanal eine Sendeleistung von `25 mW` an. Du kannst diesen Standardwert unter **Optionen -> SlapRF Link -> VTX-Kanal-Push** anpassen oder pro Pilot überschreiben.

1. Öffne **Rennen -> Rennen** und wähle einen anstehenden vorbereiteten Lauf.
2. Klicke neben **Lauf starten** auf **Kanäle senden**.
3. Prüfe die Piloten und ihre zugewiesenen Kanäle. Fehlt bei einem Piloten noch eine UID, trage seine Bindephrase oder Bind UID direkt in der Zeile ein.
4. Klicke auf **Alle senden**. Ist bei einem Piloten zusätzlich Goggles Link eingerichtet, schaltet SlapRF gleichzeitig auch den Empfängerkanal der FPV-Brille um.

> [!IMPORTANT]
> **Sicherheitssperre bei aktivem Lauf**: SlapRF sperrt **Kanäle senden**, sobald sich ein Rennlauf im Countdown befindet oder aktiv läuft, damit fliegende Piloten niemals ihr Videobild verlieren.

## Hinweise zur Hub-Verbindung

Die Hub-Modi USB, Bluetooth, PoE und WLAN-Hotspot funktionieren automatisch mit ExpressLRS Backpack. Verbindet sich dein Hub mit einem externen WLAN-Router am Flugfeld, stelle diesen `2.4 GHz`-Router fest auf **Kanal `1`**. Nutzt der Router einen anderen Kanal, zeigt **Optionen -> SlapRF Link** eine Warnung an.
