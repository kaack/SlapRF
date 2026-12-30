---
title: App-Installation
weight: 2
---

Lade die aktuelle native SlapRF-Version für dein Betriebssystem auf der Seite [Herunterladen](../../downloads/) herunter. Jedes Paket ist eigenständig und benötigt keine externe Laufzeitumgebung oder Datenbank.

> [!NOTE]
> Die Online-Vorschau unter `https://slaprf.app` simuliert eine Strecke zum Ausprobieren der Oberfläche. Da Webbrowser Hintergrund-Tabs und Audio drosseln, installiere für echte Flüge die native Android-App, die per Sideload installierte iOS-/iPadOS-App oder das Desktop-Programm unten.

## Verifizierte Plattformen

| Plattform | BLE | Wi-Fi | USB | Flasher | LAN | Download & Hinweise |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| Android (`ARM64`) | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | [slaprf-android-arm64.apk](https://github.com/kaack/SlapRF/releases/latest/download/slaprf-android-arm64.apk)<br/>Nutze ein USB-C-OTG-Datenkabel für USB-Hub und den integrierten Flasher. |
| iOS / iPadOS (`ARM64`) | {{< yes >}} | {{< yes >}} | {{< no >}} | {{< no >}} | {{< yes >}} | [slaprf-ios-arm64.ipa](https://github.com/kaack/SlapRF/releases/latest/download/slaprf-ios-arm64.ipa)<br/>iOS und iPadOS `16.0+` (kostenloser Sideload über Sideloadly, SideStore oder Xcode). |
| Windows 11 (`x86_64`) | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | [slaprf-windows-amd64.exe](https://github.com/kaack/SlapRF/releases/latest/download/slaprf-windows-amd64.exe)<br/>Portables Einzelprogramm, keine Installation nötig. |
| macOS | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | [slaprf-macos-arm64](https://github.com/kaack/SlapRF/releases/latest/download/slaprf-macos-arm64) · [slaprf-macos-amd64](https://github.com/kaack/SlapRF/releases/latest/download/slaprf-macos-amd64)<br/>Native Versionen für Apple Silicon (`arm64`) und Intel (`amd64`). |
| Linux (`x86_64`) | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | [slaprf-linux-amd64](https://github.com/kaack/SlapRF/releases/latest/download/slaprf-linux-amd64)<br/>Einzeldatei-Binary für Ubuntu, Debian, Fedora und Arch. |
| Raspberry Pi 4 (`ARM64`) | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | {{< yes >}} | [slaprf-linux-arm64](https://github.com/kaack/SlapRF/releases/latest/download/slaprf-linux-arm64)<br/>`64-bit` Raspberry Pi OS; nutze `5 GHz`-WLAN oder Ethernet für Bluetooth-Hubs. |

<div class="doc-status-legend not-prose" aria-label="Legende zur Plattformunterstützung">
  <span class="doc-status-legend-item">{{< yes >}} <span>Auf echter Hardware verifiziert</span></span>
  <span class="doc-status-legend-item">{{< no >}} <span>Nicht unterstützt</span></span>
</div>

## Einrichtung nach Plattform

{{< tabs >}}
  {{< tab name="Android" >}}
  ### Android

  1. Öffne [GitHub Releases](https://github.com/kaack/SlapRF/releases/latest) auf deinem Smartphone oder Tablet und lade `slaprf-android-arm64.apk` herunter.
  2. Tippe auf die heruntergeladene `.apk`-Datei, um sie zu installieren, und erlaube bei Aufforderung die Installation aus deinem Browser oder Dateimanager.
  3. Öffne **SlapRF**. Die App führt die Go-Zeitmess-Engine lokal auf deinem Gerät aus, inklusive Offline-Speicher, Sprachansagen, Bluetooth LE und serieller USB-OTG-Unterstützung.

  > [!TIP]
  > Über die integrierte **Flasher**-Ansicht in der SlapRF App kannst du `ESP32-C5`-Gate-Timer per USB-C-Datenkabel direkt von deinem Android-Smartphone oder -Tablet aus flashen.
  {{< /tab >}}
  {{< tab name="iOS / iPadOS" >}}
  ### iOS und iPadOS (Kostenloser Sideload)

  SlapRF stellt `slaprf-ios-arm64.ipa` für iPhones und iPads ab iOS bzw. iPadOS `16.0` bereit. Die Installation funktioniert mit einer kostenlosen Apple-ID (kein kostenpflichtiges Entwicklerkonto erforderlich).

  #### Option A: Sideloadly (Empfohlen für Windows und macOS)
  1. Installiere [Sideloadly](https://sideloadly.io/) auf deinem Windows-PC oder Mac, verbinde dein iPhone oder iPad einmalig per USB und tippe auf **Diesem Computer vertrauen**.
  2. Lade `slaprf-ios-arm64.ipa` von [GitHub Releases](https://github.com/kaack/SlapRF/releases/latest) herunter (oder klicke unter `https://slaprf.app` in **Optionen -> Datenquelle** auf **Über Sideloadly installieren**), gib deine Apple-ID in Sideloadly ein und klicke auf **Start**.
  3. Aktiviere auf deinem iPhone oder iPad **Einstellungen -> Datenschutz & Sicherheit -> Entwicklermodus** (erscheint nach dem ersten Sideload ganz unten unter **Sicherheit**), starte das Gerät neu, öffne danach **Einstellungen -> Allgemein -> VPN und Geräteverwaltung**, wähle dein Apple-ID-Profil und tippe auf **Vertrauen**.
  4. Lass Sideloadly mit aktiviertem **Wi-Fi auto-refresh** im Hintergrund auf deinem Computer laufen, damit sich die kostenlose 7-Tage-Signatur automatisch über dein Heim-WLAN ohne Kabel erneuert.

  #### Option B: SideStore oder AltStore (Updates direkt auf dem Gerät)
  Füge die SlapRF-Quell-URL in SideStore oder AltStore hinzu, um die App mit einem Tippen zu installieren und zu aktualisieren:
  ```text
  https://slaprf.app/altstore-source.json
  ```

  #### Unterstützte Hardware auf iPhone und iPad
  - **SlapRF Bluetooth-Hub**: Öffne **Netzwerk**, wähle **SlapRF (Bluetooth)**, tippe auf **Verbinden** und erlaube den Bluetooth-Zugriff.
  - **SlapRF Wi-Fi-Hub**: Verbinde dich mit dem WLAN-Hotspot des Hubs oder demselben `2.4 GHz`-Router, öffne **Netzwerk**, wähle **SlapRF (Wi-Fi)** und tippe auf **Verbinden** oder **Suchen**.
  - **SlapRF PoE-Ethernet-Hub**: Verbinde dein iPhone oder iPad mit demselben lokalen Netzwerk, wähle **SlapRF (Network)** und tippe auf **Verbinden**.
  - **Direktes USB-C-Seriell**: iOS stellt keine generischen seriellen USB-Treiber bereit. USB-Hub-Verbindungen und USB-Firmware-Flashen sind unter iOS daher ausgeblendet. Flashe Boards einmalig über Chrome, Edge, Opera oder Android, bevor du sie unter iOS verbindest.
  {{< /tab >}}
  {{< tab name="Windows" >}}
  ### Windows

  1. Lade `slaprf-windows-amd64.exe` von [GitHub Releases](https://github.com/kaack/SlapRF/releases/latest) herunter.
  2. Verschiebe die Datei in einen eigenen Ordner, entferne die Download-Sperre und starte sie in PowerShell (oder verschiebe sie im Explorer und starte sie per Doppelklick):
     ```powershell
     New-Item -ItemType Directory -Force -Path "$HOME\SlapRF" | Out-Null
     Move-Item -Force "$HOME\Downloads\slaprf-windows-amd64.exe" "$HOME\SlapRF\slaprf.exe"
     Unblock-File "$HOME\SlapRF\slaprf.exe"
     Set-Location "$HOME\SlapRF"
     .\slaprf.exe
     ```
  3. SlapRF legt `slaprf.db` in diesem Ordner an, startet auf `http://127.0.0.1:8090` und öffnet automatisch deinen Standardbrowser.
  {{< /tab >}}
  {{< tab name="macOS" >}}
  ### macOS

  1. Lade `slaprf-macos-arm64` (Apple Silicon) oder `slaprf-macos-amd64` (Intel) von [GitHub Releases](https://github.com/kaack/SlapRF/releases/latest) herunter.
  2. Verschiebe das Binary in einen eigenen Ordner, entferne das macOS-Quarantäne-Attribut und starte es:
     ```bash
     mkdir -p ~/SlapRF && mv ~/Downloads/slaprf-macos-* ~/SlapRF/slaprf
     cd ~/SlapRF
     xattr -d com.apple.quarantine ./slaprf 2>/dev/null || true
     chmod +x ./slaprf
     ./slaprf
     ```
  3. SlapRF startet auf `http://127.0.0.1:8090` und öffnet deinen Browser. Erlaube beim ersten Verbinden eines SlapRF Bluetooth-Hubs deiner Terminal-App den Bluetooth-Zugriff, sobald macOS danach fragt. Nutze Chrome, Edge oder Opera, um Firmware im **Flasher** über USB zu flashen.
  {{< /tab >}}
  {{< tab name="Linux" >}}
  ### Linux (`x86_64`-Desktop)

  1. Lade `slaprf-linux-amd64` von [GitHub Releases](https://github.com/kaack/SlapRF/releases/latest) herunter.
  2. Verschiebe das Binary in einen eigenen Ordner, mache es ausführbar und starte es:
     ```bash
     mkdir -p ~/SlapRF && mv ~/Downloads/slaprf-linux-amd64 ~/SlapRF/slaprf
     cd ~/SlapRF
     chmod +x ./slaprf
     ./slaprf
     ```
     SlapRF startet auf `http://127.0.0.1:8090` und öffnet deinen Standardbrowser.
  3. Füge für serielle USB-Timer (`/dev/ttyACM*`) deinen Benutzer zur Gruppe `dialout` (Ubuntu/Debian) bzw. `uucp` (Arch) hinzu und melde dich einmal ab und wieder an:
     ```bash
     sudo usermod -aG dialout $USER
     ```
     Für sofortigen Zugriff auf `ESP32-C5`-Boards (`303a:1001`) ohne Abmelden legst du eine `udev`-Regel vor `73-seat-late.rules` an:
     ```bash
     echo 'SUBSYSTEM=="tty", ENV{ID_VENDOR_ID}=="303a", ENV{ID_MODEL_ID}=="1001", MODE="0660", GROUP="dialout", TAG+="uaccess"' | sudo tee /etc/udev/rules.d/70-slaprf-esp32c5.rules
     sudo udevadm control --reload-rules && sudo udevadm trigger --subsystem-match=tty
     ```
  4. Im Bluetooth-Hub-Modus aktiviert SlapRF BlueZ automatisch und wählt den ersten aktiven Adapter. Hat dein PC mehrere Bluetooth-Controller, wähle über `SLAPRF_BLE_ADAPTER=hci1` gezielt einen Adapter aus.
  {{< /tab >}}
  {{< tab name="Raspberry Pi" >}}
  ### Raspberry Pi (`ARM64`)

  > [!NOTE]
  > Getestet auf dem **Raspberry Pi 4 Model B** unter **64-bit Raspberry Pi OS**. Das 32-bit Raspberry Pi OS wird nicht unterstützt.

  1. Verbinde den Raspberry Pi mit **`5 GHz`-WLAN oder Ethernet-Kabel** und lade `slaprf-linux-arm64` von [GitHub Releases](https://github.com/kaack/SlapRF/releases/latest) auf den Pi herunter:
     ```bash
     mkdir -p ~/SlapRF && cd ~/SlapRF
     curl -fLO https://github.com/kaack/SlapRF/releases/latest/download/slaprf-linux-arm64
     chmod +x ./slaprf-linux-arm64
     ./slaprf-linux-arm64
     ```
  2. Im Headless-Betrieb über SSH oder `systemd` aktiviert SlapRF automatisch den LAN-Modus und gibt die Browser-URL aus, zum Beispiel `http://raspberrypi.local:8090`.
  3. Für den USB-Hub-Modus ist dein Benutzer unter Raspberry Pi OS standardmäßig in der Gruppe `dialout`, sodass `/dev/ttyACM0` sofort ohne Zusatzregeln funktioniert.

  > [!IMPORTANT]
  > **Anforderungen für Raspberry Pi 4 + Bluetooth-Hub:**
  > - **Nutze `5 GHz`-WLAN oder Ethernet am Pi.** Der Raspberry Pi 4 teilt sich ein Funkmodul und eine PCB-Antenne für `2.4 GHz`-WLAN und Bluetooth; `2.4 GHz`-WLAN stört daher Bluetooth-Hubs.
  > - **Halte `30 cm` bis `1 m` Abstand zwischen Pi und Hub.** Liegt die Hub-Antenne direkt neben der Raspberry-Pi-Platine, übersteuert sie den Empfänger und blockiert Bluetooth-Verbindungen.
  > - **Verwende ein eigenes `5 V / 3 A` USB-C-Netzteil für den Pi.** Versorge den Pi und Gate-Timer nicht über denselben USB-Hub.
  {{< /tab >}}
{{< /tabs >}}

## Freigabe im lokalen Netzwerk (LAN)

Standardmäßig bindet sich das Desktop-Binary für die lokale Nutzung an `127.0.0.1:8090`. Um SlapRF auf einem Laptop an der Strecke oder einem Headless-Raspberry-Pi bereitzustellen, damit Piloten und Zuschauer die Live-Rangliste per WLAN abrufen können, übergebe `-lan`:

{{< tabs >}}
  {{< tab name="Windows" >}}
  ```powershell
  .\slaprf.exe -lan
  ```
  {{< /tab >}}
  {{< tab name="macOS / Linux" >}}
  ```bash
  ./slaprf -lan
  ```
  {{< /tab >}}
{{< /tabs >}}

SlapRF lauscht auf `0.0.0.0:8090` und gibt seine lokale Netzwerk-URL aus (etwa `http://192.168.1.42:8090`). Öffne in der Oberfläche **Optionen -> Authentifizierung**, um Benutzername und Passwort für HTTP Basic Auth zu setzen, damit Zuschauer keine Renneinstellungen ändern können (siehe [Authentifizierung aktivieren](/docs/de/journeys/authentication/)). Falls du dich aussperrst, starte das Binary einmalig mit `-no-auth`, um gespeicherte Zugangsdaten zurückzusetzen.

## Kommandozeilenoptionen (CLI)

| Option | Standard | Beschreibung |
| :--- | :--- | :--- |
| `-addr` | `127.0.0.1:8090` | HTTP-Adresse und Port. |
| `-lan` | `false` | Bindet an `0.0.0.0:8090` für WLAN-LAN-Zugriff (impliziert `-no-browser`). |
| `-db` | `slaprf.db` | Pfad zur Datenbankdatei für Piloten, Sessions und Rennen. |
| `-no-browser` | `false` | Öffnet beim Start kein Browserfenster automatisch. |
| `-no-auth` | `false` | Löscht beim Start gespeicherte Zugangsdaten für HTTP Basic Auth. |
| `-version` | `false` | Gibt die Build-Version aus und beendet das Programm. |
