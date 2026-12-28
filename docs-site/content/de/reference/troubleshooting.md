---
title: Fehlerbehebung
description: "Schnelle Diagnose und Lösungen für USB-Firmware-Flashen, drahtlose 2.4 GHz Spoke-Verbindungen, Powerbanks und 5.8 GHz Gate-Durchflugerkennung."
weight: 3
---

Schnelle Diagnose und Lösungen für USB-Flashen, Funkverbindungen, Stromversorgung und Gate-Erkennung.

{{< board-selector >}}

## USB & Flashen

### USB-Port fehlt

Wenn dein `ESP32-C5`-Board nicht in der seriellen Portauswahl des Browsers erscheint:

1. Wechsle auf ein geprüftes USB-C-Datenkabel (viele mitgelieferte Kabel sind reine Ladekabel ohne Datenleitungen).
2. Stecke das Board direkt an dein Android-Smartphone (mit der SlapRF App) oder einen USB-Port am Computer an statt über einen passiven USB-Hub oder ein Dock. Nutze am Desktop Chrome, Edge oder Opera, wenn du im Browser flashst.
3. Prüfe unter Linux, ob dein Benutzer in der Gruppe `dialout` oder `uucp` ist, damit `/dev/ttyACM0` geöffnet werden kann.
4. Reagiert ein Board nicht, halte die kleine `BOOT`-Taste (`B`) beim Einstecken des USB-C-Kabels gedrückt, lasse `BOOT` los und klicke auf **Auf USB flashen**:

{{< board-only id="xiao_c5" >}}
{{< themed-image light="/images/xiao-c5-boot.jpg" dark="/images/xiao-c5-boot-dark.jpg" alt="Position der BOOT-Taste am Seeed Studio XIAO ESP32-C5" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
{{< themed-image light="/images/c5-zero-boot.jpg" dark="/images/c5-zero-boot-dark.jpg" alt="Position der BOOT-Taste am Waveshare ESP32-C5-Zero" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
{{< themed-image light="/images/c5-mini-kit-boot.jpg" dark="/images/c5-mini-kit-boot-dark.jpg" alt="Position der BOOT-Taste am Waveshare ESP32-C5-MINI-KIT" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
{{< themed-image light="/images/c5-pico-boot.jpg" dark="/images/c5-pico-boot-dark.jpg" alt="Position der BOOT-Taste am Waveshare ESP32-C5-Pico" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
> [!IMPORTANT]
> Stecke das USB-C-Kabel beim Waveshare ESP32-C5-WIFI6-KIT in die Buchse **`USB`** (neben **`RST`**), nicht in die Buchse `UART` neben `BOOT`. SlapRF flasht und überträgt Daten über den nativen `USB`-Port (`303A:1001`).

{{< themed-image light="/images/c5-wifi6-kit-boot.jpg" dark="/images/c5-wifi6-kit-boot-dark.jpg" alt="Position der BOOT-Taste am Waveshare ESP32-C5-WIFI6-KIT" >}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
> [!IMPORTANT]
> Stecke dein USB-C-Datenkabel in den oberen **USB-C**-Port (`USB & Power`, `USB Single Serial`), nicht in den unteren USB-A-Host-Port. Lass das USB-C-Kabel nach Abschluss des Flashvorgangs noch `10 bis 15 Sekunden` eingesteckt, damit das Board das Update seines integrierten `ESP32-C5`-Koprozessors abschließt.

{{< themed-image light="/images/p4-nano-wifi6-db-boot.jpg" dark="/images/p4-nano-wifi6-db-boot-dark.jpg" alt="Position der BOOT-Taste am Waveshare ESP32-P4-NANO-WIFI6-DB" >}}
{{< /board-only >}}

### Abgebrochener Flashvorgang

Bricht das Flashen mittendrin ab oder starten Boards am USB-Port unerwartet neu, ziehe alle weiteren XIAO-Boards ab, sodass jeweils nur ein einzelnes Board angeschlossen ist. Wenn mehrere ESP32-C5-Funkmodule gleichzeitig auf `2.4 GHz` kalibrieren, kann eine gemeinsame `5 V`-Laptop-Schiene kurzzeitig einbrechen.

## Drahtlose Hubs & Spokes

### Bluetooth-Hub wird nicht gefunden

Wenn dein Smartphone oder Laptop den Bluetooth-Hub unter **Netzwerk** nicht findet:

1. Prüfe, ob das Board als **Bluetooth-Hub** geflasht wurde und entweder den Kopplungsmodus (schnelles gelbes Doppelblinken oder `2 Hz` blaues Blinken) oder das Warten auf Verbindung (`1 Hz` langsames Blinken) anzeigt.
2. Öffne **Netzwerk** und stelle sicher, dass im Auswahlfeld **Zeitmesssystem** die Option **SlapRF (Bluetooth)** gewählt ist. Ist noch ein anderer Timer aktiv, klicke zuerst auf **Trennen**, um das Auswahlfeld freizugeben.
3. Trenne jedes andere Smartphone oder Browserfenster, das bereits mit dem Hub verbunden ist (BLE-Advertising pausiert während einer aktiven Host-Verbindung). Um den Hub auf ein neues Smartphone, einen Computer oder einen Raspberry Pi umzuziehen, klicke auf dem bisherigen Gerät unter **Netzwerk** auf **Gerät vergessen** oder halte `BOOT` am Hub für `3.0 s` gedrückt, bis das schnelle LED-Aufblinken die gespeicherte Bindung löscht.
4. Unter Linux schaltet SlapRF den Standard-BlueZ-Adapter automatisch ein. Besitzt dein Host mehrere Bluetooth-Controller, führe `bluetoothctl list` aus und setze bei Bedarf `SLAPRF_BLE_ADAPTER=hci1` (oder deinen aktiven Adapternamen).

### Wi-Fi-Hub wird nicht gefunden

Wenn **Verbinden** oder **Suchen** unter **Netzwerk** deinen Wi-Fi-Hub nicht findet:

1. Prüfe, ob der Hub im **Flasher** mit **Hotspot erstellen** oder **WLAN beitreten** geflasht wurde und ob **Zeitmesssystem** unter **Netzwerk** auf **`SlapRF (Wi-Fi)`** steht.
2. Öffne im Modus **Hotspot erstellen** die WLAN-Einstellungen deines Geräts, verbinde dich mit dem `2.4 GHz`-Hotspot des Hubs (`SlapRF-H1-xxxx` oder deinem eigenen Namen) und klicke auf **Verbinden**.
3. Stelle im Modus **WLAN beitreten** sicher, dass der Router ein `2.4 GHz`-WLAN ohne Client-Isolation ausstrahlt, verbinde dein Gerät mit demselben Netzwerk und klicke auf **Suchen**.
4. Trenne jedes andere Smartphone, Tablet oder Notebook vom Hub. Ein Wi-Fi-Hub lässt jeweils nur eine aktive Host-Verbindung gleichzeitig zu.

### Raspberry Pi Bluetooth verbindet nicht oder bricht ab

Beim Raspberry Pi 4 teilen sich `2.4 GHz`-WLAN und Bluetooth LE ein einziges Funkmodul samt Platinenantenne. Sowohl `2.4 GHz`-WLAN-Datenverkehr als auch Übersteuerung im Nahbereich können Bluetooth-Hub-Verbindungen blockieren:

1. **Verwende am Raspberry Pi kein `2.4 GHz`-WLAN.** Verbinde den Pi per **`5 GHz`-WLAN oder Netzwerkkabel** und deaktiviere die automatische Verbindung für `2.4 GHz`-WLANs, damit Browser-Traffic Bluetooth nicht unterbricht:
   ```bash
   # Aktive WLAN-Frequenz prüfen (~5xxx MHz = 5 GHz, ~24xx MHz = 2.4 GHz)
   nmcli -f IN-USE,SSID,CHAN,FREQ dev wifi
   # Automatische Verbindung für ein 2.4-GHz-Profil deaktivieren
   sudo nmcli connection modify "<2.4GHz-SSID>" connection.autoconnect no
   ```
   Steht an deiner Strecke nur `2.4 GHz`-WLAN zur Verfügung, flashe den Hub stattdessen im Modus **USB-Kabel** neu und verbinde ihn per USB-C-Datenkabel mit dem Raspberry Pi.
2. **Halte `30 cm` bis `1 m` Abstand zwischen Hub und Raspberry Pi.** Liegt die Timer-Antenne direkt neben dem Raspberry Pi, übersteuert dessen `2.4 GHz`-Empfänger und bricht Bluetooth-Handshakes ab.
3. **Verwende ein eigenes `5 V / 3 A` USB-C-Netzteil.** Versorge Raspberry Pi und Gate-Timer nicht gemeinsam über denselben USB-Hub.

### Spoke bleibt offline

Wenn ein Spoke langsam mit `1 Hz` blinkt und unter **Netzwerk** offline bleibt:

1. Schalte zuerst den Hub ein und prüfe, ob er online ist.
2. Flashe den Hub und alle Spokes mit derselben SlapRF-Version neu, damit ihr Funkprotokoll übereinstimmt.
3. Prüfe die Antennenkonfiguration auf beiden Boards und stelle sicher, dass keine zwei Spokes dieselbe Slot-ID nutzen:

{{< board-only id="xiao_c5" >}}
{{< themed-image light="/images/xiao-c5-antenna.jpg" dark="/images/xiao-c5-antenna-dark.jpg" alt="U.FL-Antennenbuchse am XIAO ESP32-C5" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
> [!IMPORTANT]
> Prüfe beim Waveshare ESP32-C5-Zero, dass die Einstellung **5.8 GHz-Antenne** im **Flasher** zu deinem Board passt: Wähle **Integrierte Keramikantenne**, wenn die `IPEX-1`-Buchse frei ist, oder **Externe U.FL / IPEX** nur dann, wenn eine externe Antenne auf `IPEX-1` aufgesteckt ist.

{{< themed-image light="/images/c5-zero-antenna.jpg" dark="/images/c5-zero-antenna-dark.jpg" alt="Beide Antennenpfade am Waveshare ESP32-C5-Zero" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
> [!IMPORTANT]
> Wenn du die `-U`-Variante des Waveshare ESP32-C5-MINI-KIT für externe Antennen nutzt (`ESP32-C5-MINI-KIT-U`), prüfe, ob die Dualband-Antenne mit `IPEX-4` (`MHF4`) fest auf der Modulbuchse sitzt.

{{< themed-image light="/images/c5-mini-kit-antenna.jpg" dark="/images/c5-mini-kit-antenna-dark.jpg" alt="IPEX-4-Antennenbuchse am Waveshare ESP32-C5-MINI-KIT" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
> [!IMPORTANT]
> Wenn du die `-U`-Variante des Waveshare ESP32-C5-Pico für externe Antennen nutzt (`ESP32-C5-Pico-U`), prüfe, ob die Dualband-Antenne mit `IPEX-4` (`MHF4`) fest auf der Modulbuchse sitzt.

{{< themed-image light="/images/c5-pico-antenna.jpg" dark="/images/c5-pico-antenna-dark.jpg" alt="IPEX-4-Antennenbuchse am Waveshare ESP32-C5-Pico" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
> [!IMPORTANT]
> Wenn du die `-U`- oder `-UM`-Variante des Waveshare ESP32-C5-WIFI6-KIT für externe Antennen nutzt (`ESP32-C5-WROOM-1U`), prüfe, ob die Dualband-`U.FL`-Antenne fest auf der Modulbuchse eingerastet ist. Standard-`WROOM-1`-Boards nutzen die integrierte Platinenantenne ohne externes Kabel.
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
> [!IMPORTANT]
> Prüfe, ob die mitgelieferte Dualband-`2.4 / 5 GHz`-Antenne mit `IPEX-4` (`MHF4`) fest auf der Buchse des integrierten `ESP32-C5-MINI-1U` sitzt. Ohne aufgesteckte Antenne sinken sowohl die `5.8 GHz`-VTX-Empfindlichkeit als auch die `2.4 GHz`-Spoke-Reichweite drastisch.

{{< themed-image light="/images/p4-nano-wifi6-db-antenna.jpg" dark="/images/p4-nano-wifi6-db-antenna-dark.jpg" alt="IPEX-4-Antennenbuchse am Waveshare ESP32-P4-NANO-WIFI6-DB" >}}
{{< /board-only >}}

### Abschaltung der Powerbank

Da ein XIAO ESP32-C5 weniger als `100 mA` aufnimmt, erkennen manche Smartphone-Powerbanks keinen Verbraucher und schalten sich nach 30 bis 60 Sekunden ab. Versorge Gate-Timer über einen 3S-6S-LiPo-Akku mit XT60-auf-USB-C-`5 V`-BEC (schaltet niemals ab) oder aktiviere den Erhaltungslademodus deiner Powerbank.

### PoE-Ethernet-Hub wird nicht gefunden

Wenn **Suchen** unter **Netzwerk** (`SlapRF (Network)` oder `FPVGate (Network)`) deinen `Waveshare ESP32-P4-NANO-WIFI6-DB` PoE-Hub nicht auflistet:

1. Ist das Netzwerkkabel direkt mit deinem Computer oder einem nicht verwalteten PoE-Switch ohne DHCP-Router verbunden, warte nach dem Link-Aufbau 5 bis 15 Sekunden, bis beide Seiten Link-Local-Auto-IP-Adressen im Bereich **`169.254.x.x`** vergeben haben, und klicke erneut auf **Suchen**. Stelle sicher, dass der Ethernet-Adapter deines Computers auf **Automatisch (DHCP)** steht und nicht auf ein abweichendes statisches Subnetz.
2. Prüfe, ob sowohl die rote `USER`-Betriebs-LED als auch die RJ45-Link-LEDs leuchten. Vergewissere dich, dass das aufsteckbare PoE-Modul sowohl auf der 4-poligen `PoE`-Stiftleiste als auch auf der 2-poligen `5V/GND`-Stiftleiste sitzt und das Board mit **Hub -> P4 + C5 Board -> Ethernet** geflasht wurde.
3. Öffne nach dem Verbinden den Ethernet-Hardware-Tab (`#/poe`), falls du eine feste statische IPv4-Adresse (zum Beispiel `192.168.10.50`) vergeben oder den Status des integrierten `ESP32-C5`-Koprozessors prüfen möchtest. Siehe [PoE-Ethernet](../../hardware/poe-ethernet/).

## Gate-Erkennung

### Fehlerhafte Runden durch Nachbarbahnen

Wenn der Vorbeiflug auf einer Nachbarbahn Runden an einem angrenzenden Gate auslöst:

1. Fliege 2 bis 3 saubere Durchflüge durch das Gate und klicke auf **Kalibrieren**, oder öffne **Feinabstimmung** und hebe die Eintrittsschwelle näher Richtung `0 dBm` an (zum Beispiel von `-58 dBm` auf `-50 dBm`).
2. Stelle die **Minimale Rundenzeit** knapp unter deine schnellste realistische Runde auf der Strecke ein.
3. Setze den Timer auf engen Strecken in eine flache, oben offene Metallschale oder eine mit Alufolie ausgekleidete Wanne unter dem Gate, um seitliche Abstrahlung benachbarter Flugbahnen abzuschirmen.

### Verpasste schnelle Durchflüge

Wenn schnelle Durchflüge durch ein Gate nicht gezählt werden:

1. Prüfe unter **Piloten**, ob der eingestellte Kanal exakt mit VTX-Band und Frequenz übereinstimmt und der Pit Mode deaktiviert ist.
2. Entferne inaktive Pilotenplätze aus der Session, damit die Timer weniger Frequenzen abtasten und jeden aktiven Piloten häufiger messen.
3. Öffne **Feinabstimmung** für diesen Gate-Timer und senke die Eintrittsschwelle leicht ab (zum Beispiel von `-48 dBm` auf `-55 dBm`).

## Diagnoseprotokolle

### Betriebsprotokolle in der App

SlapRF protokolliert Benutzeraktionen, Renn- und Trainingsereignisse, abgeschlossene Runden und Hardware-Verbindungswechsel auf Desktop, Android und iOS fortlaufend in einer `slaprf.log`-Datei neben der App (sowie in einem auf `1,000` Zeilen begrenzten Speicherpuffer im eigenständigen Browser-Demo-Modus). Simulierte Aktivitäten werden mit `[SIM]` markiert:

1. Öffne **Optionen** und scrolle ans Seitenende zum Abschnitt **Diagnose**.
2. Stelle die Protokollstufe vor dem Nachstellen eines Fehlers von `INFO (default)` auf `DEBUG` oder `TRACE` um.
3. Klicke auf **Herunterladen**, um `slaprf-YYYY-MM-DD.log` zur Analyse oder für Fehlerberichte zu speichern, und setze die Stufe danach wieder auf `INFO (default)` zurück.

### Android-App startet nicht

Wenn sich die Android-App sofort wieder schließt oder über den Launcher nicht startet:

1. Erscheint der Bildschirm **SlapRF Startup Diagnostic**, tippe auf **Share Log** oder **Save File...**, um `slaprf-startup-log.txt` zu speichern.
2. Erscheint kein Bildschirm, tippe ein weiteres Mal auf das **SlapRF**-App-Symbol, damit SlapRF das Protokoll des zuvor fehlgeschlagenen Starts nach **`Downloads/slaprf-startup-log.txt`** exportiert.
3. Öffne die Android-App **Dateien**, wähle **Downloads** und suche `slaprf-startup-log.txt` (diese Datei enthält Android-Build, Start-Checkpoints, nativen Beendigungsgrund und das Ende von `slaprf.log` ohne persönliche Renndaten).
4. Erstelle einen Fehlerbericht unter [GitHub Issues](https://github.com/kaack/SlapRF/issues/new) und hänge `slaprf-startup-log.txt` an.
