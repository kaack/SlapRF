---
title: Strecken-WLAN & Netzwerkzugriff
linkTitle: Strecken-WLAN & Zugriff
weight: 3
audience: [race_directors, practice_directors, pilots]
---

Wenn du SlapRF auf einem Zeitnahme-Rechner startest und **Mobile Link** oder **Radio Link** einschaltest, trennt SlapRF die Rennleiter-Steuerung auf deinem Rechner von einer geschützten **Piloten-Sandbox** im Strecken-WLAN. Piloten können sich per Handy oder Fernsteuerung einchecken und Live-Rundenzeiten abrufen, während Rennsteuerung, Turnierbäume und Timer auf deinem Rechner geschützt bleiben.

```mermaid
flowchart LR
    Admin["<b>Zeitnahme-Rechner</b><br/>http://127.0.0.1:8090<br/>Volle SlapRF App"]
    Sandbox["<b>Piloten-Sandbox im WLAN</b><br/>http://&lt;server-ip&gt;:8090<br/>Blockiert Admin-UI"]
    Phone["<b>Jedes Piloten-Handy</b><br/>/fly/ oder QR-Code<br/>ELRS oder Passwort 6+"]
    Radio["<b>EdgeTX-Fernsteuerung</b><br/>SlapRF.lua<br/>Findet Server automatisch"]
    Portal["<b>Backpack-Portal Funke</b><br/>slaprf-link-xxxx.local<br/>Gesperrt mit Phrase"]

    Admin ---|"LAN-Port 8090"| Sandbox
    Sandbox <-->|"Mobile Link"| Phone
    Sandbox <-->|"Radio Link"| Radio
    Radio ---|"WLAN dieser Funke"| Portal
```

## Welche Adresse für wen?

| Wer | Adresse | Was geöffnet wird |
| :--- | :--- | :--- |
| **Rennleiter (Zeitnahme-PC)** | `http://127.0.0.1:8090` | Volle SlapRF App (Läufe, Turnierbäume, Timer, Optionen), nur lokal am Rechner |
| **Handy jedes Piloten** | `http://<server-ip>:8090/fly/` | Mobile Link Check-in und Sprachansagen (Piloten-Sandbox, mit oder ohne ELRS) |
| **EdgeTX-Fernsteuerung** | Findet `<server-ip>:8090` | `SlapRF.lua` Piloten-Ansichten (und Rennleiter-Ansichten mit Rolle) in der Sandbox |
| **Besitzer der Funke (Setup)** | `http://slaprf-link-xxxx.local` | [Backpack-Webportal](../backpack-web-portal/) dieser Fernsteuerung, gesperrt mit der Piloten-Bindephrase |

## Standardschutz: Die Piloten-Sandbox

Wenn du SlapRF Portable normal unter Windows, macOS oder Linux startest, lauscht die volle SlapRF App ausschließlich lokal auf `127.0.0.1:8090` auf diesem Rechner.

Schaltest du unter **Optionen -> SlapRF Link** die Funktion **Mobile Link aktivieren** oder **Radio Link aktivieren** ein, öffnet SlapRF den Port `8090` auf deiner Netzwerkkarte im **Piloten-Sandbox**-Modus:

- Ruft jemand im WLAN `http://<server-ip>:8090` oder `http://<server-ip>:8090/fly/` auf einem Handy, Tablet oder Laptop auf, öffnet sich **Mobile Link** statt der Rennleiter-Oberfläche.
- Zugriffe aus dem WLAN auf Rennoptionen, Timer-Einstellungen oder Turnierbäume werden mit `403 Forbidden` abgewiesen.
- Beide Schalter arbeiten unabhängig: **Mobile Link aktivieren** schaltet Handy-Browser auf `/fly/` frei, und **Radio Link aktivieren** schaltet EdgeTX-Fernsteuerungen sowie die automatische Suche im lokalen Netz frei (`mDNS` `_slaprf._tcp.local` und `UDP`-Port `5489`).

## Piloten ohne ExpressLRS

Piloten mit Analog, DJI, HDZero, Walksnail, Crossfire oder Ghost benötigen weder eine unterstützte EdgeTX-Fernsteuerung noch ExpressLRS-Hardware, um ihre Rundenzeiten zu sehen.

1. Schalte unter **Optionen -> SlapRF Link** die Option **Mobile Link aktivieren** ein.
2. Öffne in der Seitenleiste die Seite **Pilot Link** und klicke auf **Mobile Link QR**.
3. Der Pilot verbindet sein Handy mit dem Strecken-WLAN und scannt den QR-Code mit der Kamera, um `/fly/` zu öffnen:
   - **Offener Modus (Standard)**: Der Pilot gibt seine ExpressLRS-Bindephrase ein oder wählt ein eigenes Passwort ab `6` Zeichen und wählt oder erstellt anschließend sein Callsign.
   - **Mit aktivierter Authentifizierung**: Hinterlege in der Pilotenzeile unter **Piloten -> SlapRF Link** ein Passwort ab `6` Zeichen (oder eine Bindephrase), mit dem sich der Pilot unter `/fly/` anmeldet.

> [!NOTE]
> Sprachansagen für Rundenzeiten, Laufpläne, Ranglisten und das Streichen eigener Trainingsrunden funktionieren in Mobile Link auch ohne ExpressLRS. Nur das **Goggles Link** `OSD` und **Sync VTX** setzen ExpressLRS-Hardware voraus.

## Rennsteuerung oder Externe Anzeigen auf einem zweiten Gerät öffnen

Standardmäßig öffnet `http://<server-ip>:8090` auf einem zweiten Tablet, Laptop oder Fernseher im Fahrerlager immer Mobile Link (`/fly/`).

Wenn du die **volle SlapRF App** oder eine Ranglisten-Anzeige auf einem weiteren Gerät im selben WLAN öffnen möchtest:

- **Windows, macOS und Linux**: Starte SlapRF Portable mit dem Parameter `-lan` (zum Beispiel `slaprf.exe -lan` unter Windows oder `./slaprf -lan` unter macOS und Linux).
- **Android und iOS**: Schalte die lokale Netzwerkfreigabe in den **Optionen** der nativen Mobil-App ein.

> [!IMPORTANT]
> Der Start mit `-lan` macht die volle SlapRF App für alle Geräte im WLAN erreichbar. Schalte unter **Optionen -> Authentifizierung** immer die **Basis-Authentifizierung** ein, wenn du `-lan` nutzt, damit nur Personen mit deinem Admin-Benutzernamen und Passwort die Rennsteuerung öffnen können. Piloten nutzen `/fly/` und Radio Link weiterhin ohne dein Admin-Passwort. Siehe [Authentifizierung aktivieren](/docs/de/journeys/authentication/).

## Backpack-Webportal der Fernsteuerung vs. SlapRF Server

Jede geflashte EdgeTX-Fernsteuerung erhält vom WLAN-Router ebenfalls eine eigene IP-Adresse (zum Beispiel `http://192.168.10.115` oder `http://slaprf-link-xxxx.local`).

- Diese Adresse gehört zum internen [Backpack-Webportal](../backpack-web-portal/) der jeweiligen Fernsteuerung, über das gespeicherte WLANs und kabellose Firmware-Updates dieser Funke verwaltet werden. Andere Piloten verbinden sich nicht mit dieser Adresse.
- Öffnet jemand anderes im Strecken-WLAN die IP-Adresse einer Fernsteuerung im Browser, zeigt das Portal nur den Verbindungsstatus im Lesemodus und blendet die `UID` aus (`••••••••••••`). Änderungen an WLAN, Server-Ziel oder Firmware sind gesperrt, bis das Portal mit der geheimen ExpressLRS-Bindephrase dieses Piloten entsperrt wird (oder direkt an der Fernsteuerung im ExpressLRS Lua-Skript über **Enable Backpack WiFi**).
