---
title: Rundenzeiten im OSD
weight: 8
audience: [pilots, practice_directors, race_directors]
---

SlapRF überträgt Live-Rundenzeiten und Start-Countdowns direkt vom Timer über ExpressLRS Backpack in das OSD deiner FPV-Brille.

## Was du benötigst

| Gerät | Mindestversion | Empfohlen | Hinweise |
| :--- | :--- | :--- | :--- |
| **Brillen-Backpack** | `v1.4.0` | `v1.5.9+` | HDZero Goggles werden ab Werk ohne Backpack-Firmware ausgeliefert. Flashe sie einmalig vor der Aktivierung. |

OSD-Einblendungen funktionieren auf FPV-Brillen mit ExpressLRS-Backpack-OSD-Unterstützung und sind auf HDZero Goggles verifiziert.

## Was Piloten im OSD sehen

Alle Einblendungen erscheinen zentriert in der obersten Zeile des Brillenbildschirms, damit das Sichtfeld in der Mitte frei bleibt.

| Ereignis | OSD-Einblendung | Dauer |
| :--- | :--- | :--- |
| Zufälliges Startfenster | `IN LESS THAN 5` | Bis zum Startsignal |
| Fester Countdown | `READY 3` -> `READY 2` -> `READY 1` | `1.0 s` pro Schritt |
| Startsignal | `*** GO! ***` | `1.8 s` |
| Erster Gate-Durchflug (Training) | `CROSSING` | `4.0 s` |
| Holeshot | `HS  2.14` | `3.0 s` |
| Rundendurchflug | `L1  12.34` | `4.5 s` |
| Persönliche Bestrunde | `L2  11.87  PB` | `4.5 s` |
| Hinweis letzte Runde | `L2  12.10  LAST` | `4.5 s` |
| Zieleinlauf im Lauf | `1ST  3L  36.31` | `8.0 s` |
| Rote Flagge oder Abbruch | `*** STOP ***` | `5.0 s` |

Unter **Optionen -> SlapRF Link** kannst du die vertikale Zeile ändern, einzelne Einblendungen umschalten oder Goggles Link deaktivieren.

## FPV-Brille einrichten

> [!IMPORTANT]
> **HDZero Goggles werden ab Werk ohne installierte ExpressLRS-Backpack-Firmware ausgeliefert.**
> Schlägt das Einschalten von **ELRS -> Backpack** fehl oder bleibt die Bind UID leer, flashe die Backpack-Firmware einmalig mit den folgenden Schritten.

### Brillen-Backpack einmalig flashen (HDZero Goggles)

1. Öffne den ExpressLRS Configurator oder den ExpressLRS Web Flasher und wähle den Tab **Backpack**.
2. Wähle Version **`1.5.9`** oder neuer, wähle **HDZero Goggles**, gib deine Bindephrase ein und klicke auf **Build**, um die `.zip`-Datei herunterzuladen.
3. Entpacke den Inhalt der heruntergeladenen `.zip`-Datei.
4. Formatiere eine microSD-Karte mit `FAT32`. Bei der ursprünglichen HDZero Goggles v1 darf die Partition maximal `32 GB` groß sein.
5. Erstelle im Stammverzeichnis der SD-Karte einen Ordner namens `ELRS` und kopiere die entpackten Dateien hinein.
6. Stecke die SD-Karte in deine Brille, öffne **Firmware -> Update ELRS**, warte bis das Update abgeschlossen ist, und starte die Brille neu.

### Backpack aktivieren und binden

1. Öffne das Brillenmenü und wähle **ELRS**.
2. Stelle **Backpack** auf **On**.

So überträgst du die Bindephrase deiner ExpressLRS-Fernsteuerung drahtlos auf die Brille:

1. Wähle an der Brille **ELRS -> Bind**.
2. Öffne auf deiner Fernsteuerung das **ExpressLRS-Lua-Skript** und wähle **Bind**.
3. Warte einige Sekunden, bis die **Bind UID** der Brille mit deiner Fernsteuerung übereinstimmt.

So richtest du ohne Fernsteuerung die Bindephrase auf der Brille ein:

1. Wähle im **ELRS**-Menü der Brille **WiFi**.
2. Verbinde dich mit dem WLAN `ExpressLRS Backpack` (Passwort `expresslrs`) und öffne `http://10.0.0.1`.
3. Gib dieselbe Bindephrase ein, die du auf deiner Fernsteuerung nutzt, klicke auf **Save** und starte die Brille neu.

## Piloten in SlapRF einrichten

Du kannst entweder die ExpressLRS-Bindephrase eines Piloten oder seine Bind UID (dezimal oder hexadezimal) eingeben. SlapRF wandelt Bindephrasen sofort in eine Bind UID um und speichert niemals Klartextphrasen auf der Festplatte oder in Exportdateien. Jeder Pilot hat eine einzige Bindephrase, die SlapRF für Brille, Fernsteuerung und Handy verwendet. Die Brille muss daher dieselbe Phrase nutzen wie die Fernsteuerung des Piloten.

1. Verbinde deinen SlapRF-Timer und schalte unter **Optionen -> SlapRF Link** die Option **Brillen-Link aktivieren** ein.
2. Klicke im Tab **Piloten** oder in der **Pilotenliste** eines Trainings bzw. Rennens auf das **SlapRF Link**-Symbol in der Pilotenzeile. Tippe auf Mobilgeräten im Tab **Piloten** auf den Piloten und wähle **SlapRF Link**.
3. Gib die ExpressLRS-Bindephrase oder Bind UID des Piloten ein. Das Feld ist standardmäßig maskiert; klicke auf das Augensymbol, um deine Eingabe einzublenden.
4. Schalte die FPV-Brille ein, öffne den Tab **Videobrille** und klicke auf **OSD-Einblendung testen**, um ein Testbanner im OSD anzuzeigen.
5. Passe bei Bedarf die OSD-Zeile oder einzelne Einblendungen pro Pilot an und klicke auf **Speichern**.

## Hinweise zur Hub-Verbindung

Die Hub-Modi USB, Bluetooth, PoE und WLAN-Hotspot funktionieren automatisch mit ExpressLRS Backpack. Verbindet sich dein Hub mit einem externen WLAN-Router am Flugfeld, stelle diesen `2.4 GHz`-Router fest auf **Kanal `1`**. Nutzt der Router einen anderen Kanal, zeigt **Optionen -> SlapRF Link** eine Warnung an.
