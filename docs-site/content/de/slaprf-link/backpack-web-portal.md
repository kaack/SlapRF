---
title: "Backpack-Webportal"
linkTitle: "Backpack-Webportal"
description: "Verwalte gespeicherte WLAN-Netzwerke, SlapRF-Servereinstellungen und kabellose Firmware-Updates über das integrierte Backpack-Webportal."
weight: 10
aliases:
  - /de/slaprf-link/web-portal-and-security/
audience: [pilots, race_directors, practice_directors]
---

Nachdem du deine Fernsteuerung mit SlapRF Link geflasht hast, stellt die Backpack-Firmware ein integriertes Webportal bereit. Darüber verwaltest du gespeicherte WLAN-Netzwerke, SlapRF-Servereinstellungen und kabellose Firmware-Updates per Smartphone oder Computer.

## Webportal öffnen

Öffne die Lua-App **SlapRF Link** auf deiner Fernsteuerung und wähle auf dem WLAN-Bildschirm `More -> Web Portal`:

- **Mit lokalem WLAN verbunden**: Das Display zeigt die Adresse `http://slaprf-link-xxxx.local` sowie die IP-Adresse deiner Fernsteuerung an. Öffne das Portal von einem beliebigen Smartphone oder Computer im selben WLAN.
- **Nicht mit dem WLAN verbunden (oder falls der Router direkten Gerätezugriff blockiert)**: Wähle auf diesem Bildschirm `Start Hotspot` und verbinde dich mit dem Hotspot deiner Fernsteuerung (`SlapRF Link XXXX`, Passwort `slaprflink`). Die meisten Smartphones und Laptops öffnen das Portal automatisch. Andernfalls rufe `http://slaprf-link-xxxx.local` oder `http://10.0.0.1` auf.

| WLAN-Modus der Fernsteuerung | Aufzurufende Adresse |
| :--- | :--- |
| Mit lokalem `2.4 GHz`-WLAN verbunden | `http://slaprf-link-xxxx.local` oder `http://<ip-der-fernsteuerung>` |
| Hotspot-Modus (`SlapRF Link XXXX`, Passwort `slaprflink`) | `http://slaprf-link-xxxx.local` oder `http://10.0.0.1` |

Sobald deine Fernsteuerung mit deiner Bindephrase synchronisiert ist, ist der Netzwerkzugriff im lokalen WLAN geschützt und erfordert deine Bindephrase.

## Verfügbare Einstellungen

### Tab `Wi-Fi`

- **WLAN-Netzwerk**: Wähle ein `2.4 GHz`-Netzwerk in Reichweite oder gib den Namen eines versteckten Netzwerks ein, trage das Passwort ein und klicke auf `Save & connect`. Klicke auf das Lupensymbol im Feld, um erneut zu suchen.
- **Gespeicherte Netzwerke**: Zeige bis zu 5 gespeicherte WLAN-Netzwerke an, wechsle mit `Join` zwischen ihnen oder entferne alte Einträge mit `Forget`.

### Tab `Server`

- **SlapRF-Server**: Lass `Host` für die automatische Erkennung im lokalen Netzwerk leer. Falls ein Router die Erkennung blockiert, trage IP-Adresse und Port des SlapRF-Computers ein.
- **Server-Anmeldung**: Optionaler Benutzername und Passwort, falls der Rennleiter den SlapRF-Server mit einem Passwort geschützt hat.

### Tab `Firmware`

- **Firmware-Update**: Lade eine im Radio-Flasher heruntergeladene `.bin`-Datei hoch, um das Backpack kabellos zu aktualisieren.
- **Diagnoseprotokoll**: Live-Protokoll aktueller WLAN- und Verbindungsereignisse der Fernsteuerung zur Fehlersuche bei schwierigen Routern.
- **Gerät**: `Reboot` startet den Backpack-Chip neu; `Factory reset` löscht alle gespeicherten WLAN-Netzwerke, Servereinstellungen und deine verknüpfte Bindephrase.
