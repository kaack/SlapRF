---
title: Status-LED-Muster
description: "Visuelle Übersicht der Blinkmuster und RGB-Farben für Hub- und Spoke-Status-LEDs an SlapRF FPV-Gate-Timern."
weight: 5
---

Jeder SlapRF Gate-Timer zeigt über seine integrierte LED auf einen Blick Stromversorgung, Funkverbindung und mögliche Fehlerzustände an.

{{< board-selector >}}

{{< board-only id="xiao_c5" >}}
Der Seeed Studio XIAO ESP32-C5 besitzt eine einzelne gelbe Status-LED direkt neben dem USB-C-Port:

{{< themed-image light="/images/xiao-c5-led.jpg" dark="/images/xiao-c5-led-dark.jpg" alt="Position der Status-LED am Seeed Studio XIAO ESP32-C5" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
Der Waveshare ESP32-C5-Zero besitzt eine integrierte RGB-LED unterhalb der `R`-Taste auf der rechten Platinenseite:

{{< themed-image light="/images/c5-zero-led.jpg" dark="/images/c5-zero-led-dark.jpg" alt="Position der RGB-LED am Waveshare ESP32-C5-Zero" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
Das Waveshare ESP32-C5-MINI-KIT besitzt eine integrierte `RGB`-Status-LED links neben dem USB-C-Port über `RESET`:

{{< themed-image light="/images/c5-mini-kit-led.jpg" dark="/images/c5-mini-kit-led-dark.jpg" alt="Position der RGB-Status-LED am Waveshare ESP32-C5-MINI-KIT" >}}

> [!NOTE]
> Ignoriere die separate **`CHG`**-Lade-LED rechts über `BOOT`. Lies den SlapRF-Status ausschließlich an der **`RGB`**-LED über `RESET` ab.
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
Der Waveshare ESP32-C5-Pico besitzt eine mittige `RGB`-Status-LED direkt über dem USB-C-Port:

{{< themed-image light="/images/c5-pico-led.jpg" dark="/images/c5-pico-led-dark.jpg" alt="Position der RGB-Status-LED am Waveshare ESP32-C5-Pico" >}}

> [!NOTE]
> Ignoriere die fest verdrahtete rote **`PWR`**- und grüne **`CHG`**-LED neben dem USB-C-Port. Lies den SlapRF-Status an der mittigen **`RGB`**-LED über dem USB-C-Port ab.
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
Das Waveshare ESP32-C5-WIFI6-KIT besitzt eine integrierte `RGB`-LED mittig zwischen dem `USB`- und dem `UART`-Port:

{{< themed-image light="/images/c5-wifi6-kit-led.jpg" dark="/images/c5-wifi6-kit-led-dark.jpg" alt="Position der RGB-LED am Waveshare ESP32-C5-WIFI6-KIT" >}}

> [!NOTE]
> Ignoriere die fest verdrahtete rote **`PWR`**- und grüne **`CHG`**-LED. Lies den SlapRF-Status an der mittigen **`RGB`**-LED zwischen beiden USB-C-Ports ab.
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Das Waveshare ESP32-P4-NANO-WIFI6-DB besitzt eine rote **`5 V` Power-LED** (beschriftet mit `USER` neben dem USB-C-Port) sowie integrierte **RJ45-Ethernet-Link- und Aktivitäts-LEDs**, jedoch keine programmierbare RGB-LED:

{{< themed-image light="/images/p4-nano-wifi6-db-led.jpg" dark="/images/p4-nano-wifi6-db-led-dark.jpg" alt="Power- und RJ45-LEDs am Waveshare ESP32-P4-NANO-WIFI6-DB" >}}

> [!NOTE]
> Die rote `USER`-LED leuchtet dauerhaft, sobald Strom über USB-C oder PoE anliegt. Prüfe den Live-Status von Hub, Spokes und Funk-Coprozessor in den Ansichten **Netzwerk** und Ethernet der SlapRF-App.
{{< /board-only >}}

## Normalbetrieb

{{< board-only id="xiao_c5" >}}
{{< led-pattern
  id="hub-active"
  title="Hub bereit & aktiv"
  roles="USB-Hub · WLAN-Hub · Verbundener Bluetooth-Hub"
  summary="Einzelner 70-ms-Impuls alle 2.0 Sekunden"
  timing="70 ms ON · 1930 ms OFF (2000 ms Zyklus)"
  window="2000"
  pulses="0-70"
>}}
Der Hub (`H1`) hat den 5.8-GHz-Funkselbsttest bestanden und ist bereit für die Zeitmessung. Bei einem USB- oder WLAN-Hub startet dieses Muster direkt nach dem Einschalten. Bei einem Bluetooth-Hub erscheint es, sobald sich dein gekoppeltes Smartphone oder Notebook per Bluetooth LE verbindet und authentifiziert.
{{< /led-pattern >}}

{{< led-pattern
  id="spoke-joined"
  title="Spoke verbunden & synchronisiert"
  roles="Spoke (T1 bis T6)"
  summary="Doppelter 70-ms-Impuls alle 2.0 Sekunden"
  timing="70 ms ON · 150 ms OFF · 70 ms ON · 1710 ms OFF (2000 ms Zyklus)"
  window="2000"
  pulses="0-70,220-290"
>}}
Der drahtlose Spoke hat innerhalb der letzten `2.5 s` das 2.4-GHz-ESP-NOW-Signal des Hubs empfangen, seine Uhr synchronisiert und überträgt laufend 5.8-GHz-RSSI-Messungen an den Hub.
{{< /led-pattern >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero waveshare_c5_mini_kit waveshare_c5_pico waveshare_c5_wifi6_kit" >}}
{{< led-pattern
  id="rgb-solid"
  color="green"
  title="Hub bereit & aktiv (Dauerhaft Grün)"
  roles="USB-Hub · WLAN-Hub · Verbundener Bluetooth-Hub"
  summary="Dauerhaft grün (durchgehend ON)"
  timing="Dauerhaft grün im Betrieb (kein RMT-Busverkehr während der Messzyklen)"
  window="2000"
  pulses="solid"
>}}
Der Hub (`H1`) hat den 5.8-GHz-Funkselbsttest bestanden und ist bereit für die Zeitmessung. Bei einem USB- oder WLAN-Hub leuchtet die LED direkt nach dem Start dauerhaft grün. Bei einem Bluetooth-Hub wechselt sie auf dauerhaft grün, sobald dein gekoppeltes Smartphone oder Notebook verbunden und authentifiziert ist.
{{< /led-pattern >}}

{{< led-pattern
  id="rgb-solid"
  color="cyan"
  title="Spoke verbunden & synchronisiert (Dauerhaft Cyan)"
  roles="Spoke (T1 bis T6)"
  summary="Dauerhaft cyan (durchgehend ON)"
  timing="Dauerhaft cyan bei aktiver Hub-Synchronisation"
  window="2000"
  pulses="solid"
>}}
Der drahtlose Spoke hat innerhalb der letzten `2.5 s` das 2.4-GHz-ESP-NOW-Signal des Hubs empfangen, seinen TDMA-Zeitschlitz synchronisiert und sendet 5.8-GHz-RSSI-Messwerte. Dauerhaftes Cyan unterscheidet Spokes klar vom grün leuchtenden Hub (`H1`).
{{< /led-pattern >}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
| Hardware-Anzeige / Ansicht | Normalzustand |
| :--- | :--- |
| **Rote Power-LED (`USER`)** | **Dauerhaft rot**, sobald `5 V` über `802.3af` PoE (`KIT-B` PoE-Modul) oder `USB-C` anliegen. |
| **RJ45 Link- & Aktivitäts-LEDs** | **Dauerhaft Link + blinkende Aktivität** bei Verbindung mit einem `100 Mbps` PoE-Switch, Router oder Computer. |
| **SlapRF-App (`Netzwerk` & `#/poe`)** | Zeigt Hub `H1` als **Aktiv** mit Live-RSSI-Balken, `100 Mbps`-Linkstatus, IPv4-Adresse und `ESP32-C5`-Coprozessorstatus (`Online`). |
{{< /board-only >}}

## Kopplung & Suche

{{< board-only id="xiao_c5" >}}
{{< led-pattern
  id="ble-pairing"
  title="Bluetooth-Hub: Kopplungsmodus (Frei)"
  roles="Bluetooth-Hub"
  summary="Schnelles Doppelblinken jede 1.0 Sekunde"
  timing="80 ms ON · 100 ms OFF · 80 ms ON · 740 ms OFF (1000 ms Zyklus)"
  window="2000"
  pulses="0-80,180-260,1000-1080,1180-1260"
>}}
Der Bluetooth-Hub ist noch an keinen Host gebunden und bereit für Claim-on-Pair. Öffne **Netzwerk** in der SlapRF-App und verbinde dich; das erste verbundene Gerät übernimmt den Hub exklusiv, damit Zuschauer an der Strecke deinen Timer nicht kapern können.
{{< /led-pattern >}}

{{< led-pattern
  id="waiting-1hz"
  title="Wartet auf Verbindung (1 Hz langsames Blinken)"
  roles="Spoke sucht · Gekoppelter Bluetooth-Hub getrennt"
  summary="Gleichmäßiges 1-Hz-Blinken (50 % Tastverhältnis)"
  timing="500 ms ON · 500 ms OFF (1000 ms Zyklus)"
  window="2000"
  pulses="0-500,1000-1500"
>}}
Bei einem Spoke (`T1`-`T6`) sucht das Board über 2.4 GHz ESP-NOW nach einem Hub. Bei einem bereits gekoppelten Bluetooth-Hub (`H1`) sendet das Board per Bluetooth LE und wartet auf die Wiederverbindung seines gekoppelten Smartphones oder Notebooks.
{{< /led-pattern >}}

{{< led-pattern
  id="boot-reset"
  title="Bluetooth-Kopplung löschen (BOOT 3.0 s halten)"
  roles="Bluetooth-Hub"
  summary="Dauerhaft ON beim Halten von BOOT -> 800 ms schnelles Blitzen -> Kopplungsmodus"
  timing="BOOT 3.0 s halten (Dauerhaft ON) -> 60 ms ON / 60 ms OFF Salve (800 ms) -> Kopplungsmodus"
  window="4800"
  pulses="300-3000,3060-3120,3180-3240,3300-3360,3420-3480,3540-3600,3660-3720,3800-3880,3980-4060"
>}}
Um einen gebundenen Bluetooth-Hub mit einem anderen Smartphone oder Notebook zu koppeln, halte im eingeschalteten Zustand die `BOOT`-Taste gedrückt. Die gelbe LED leuchtet beim Halten durchgehend, blitzt nach `3.0 s` für `800 ms` schnell auf, sobald der gespeicherte Host-Schlüssel gelöscht ist, und wechselt in den Kopplungsmodus.
{{< /led-pattern >}}

{{< themed-image light="/images/xiao-c5-boot.jpg" dark="/images/xiao-c5-boot-dark.jpg" alt="Position der BOOT-Taste am Seeed Studio XIAO ESP32-C5" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero waveshare_c5_mini_kit waveshare_c5_pico waveshare_c5_wifi6_kit" >}}
{{< led-pattern
  id="rgb-2hz"
  color="blue"
  title="Bluetooth-Hub: Kopplungsmodus (2 Hz Blaues Blinken)"
  roles="Bluetooth-Hub"
  summary="Blaues 2-Hz-Blinken (250 ms ON · 250 ms OFF)"
  timing="250 ms ON · 250 ms OFF (500 ms Zyklus)"
  window="2000"
  pulses="0-250,500-750,1000-1250,1500-1750"
>}}
Der Bluetooth-Hub ist noch an keinen Host gebunden und bereit für Claim-on-Pair. Öffne **Netzwerk** in der SlapRF-App und verbinde dich; nach der Kopplung wechselt die LED auf dauerhaft grün.
{{< /led-pattern >}}

{{< led-pattern
  id="rgb-1hz"
  color="amber"
  title="Wartet auf Verbindung (1 Hz Gelbes Blinken)"
  roles="Spoke sucht · Gekoppelter Bluetooth-Hub getrennt"
  summary="Gelbes langsames 1-Hz-Blinken (500 ms ON · 500 ms OFF)"
  timing="500 ms ON · 500 ms OFF (1000 ms Zyklus)"
  window="2000"
  pulses="0-500,1000-1500"
>}}
Bei einem Spoke (`T1`-`T6`) sucht das Board über 2.4 GHz ESP-NOW nach Hub `H1` (und wechselt nach dem Verbinden auf dauerhaft cyan). Bei einem gebundenen Bluetooth-Hub (`H1`) wartet das Board per Bluetooth LE auf die Wiederverbindung seines gekoppelten Smartphones oder Notebooks (und wechselt dann auf dauerhaft grün).
{{< /led-pattern >}}

{{< led-pattern
  id="rgb-boot-reset"
  color="blue"
  title="Bluetooth-Kopplung löschen (BOOT 3.0 s halten)"
  roles="Bluetooth-Hub"
  summary="Dauerhaft blau beim Halten von BOOT -> 800 ms schnelles blaues Blitzen -> 2 Hz Kopplungsmodus"
  timing="BOOT 3.0 s halten (Dauerhaft Blau) -> 60 ms ON / 60 ms OFF Salve (800 ms) -> Kopplungsmodus"
  window="4800"
  pulses="300-3000,3060-3120,3180-3240,3300-3360,3420-3480,3540-3600,3660-3720,3800-3880,3980-4060"
>}}
Um einen gebundenen Bluetooth-Hub mit einem anderen Smartphone oder Notebook zu koppeln, halte im eingeschalteten Zustand die `BOOT`-Taste gedrückt. Die RGB-LED leuchtet beim Halten dauerhaft blau, blitzt nach `3.0 s` schnell blau auf, sobald der gespeicherte Host-Schlüssel gelöscht ist, und wechselt in den blauen `2 Hz`-Kopplungsmodus.
{{< /led-pattern >}}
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
{{< themed-image light="/images/c5-wifi6-kit-boot.jpg" dark="/images/c5-wifi6-kit-boot-dark.jpg" alt="Position der BOOT-Taste am Waveshare ESP32-C5-WIFI6-KIT" >}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Wird das `ESP32-P4-NANO-WIFI6-DB` als **Bluetooth-Hub** geflasht, meldet es sich nach dem Start automatisch für Claim-on-Pair an (ohne eigenes LED-Blinkmuster). Um eine gespeicherte Bluetooth-Bindung zu löschen und ein anderes Gerät zu koppeln, klicke bei aktiver Verbindung unter **Netzwerk** auf **Gerät vergessen** oder flashe das Board im **Flasher** neu.

{{< themed-image light="/images/p4-nano-wifi6-db-boot.jpg" dark="/images/p4-nano-wifi6-db-boot-dark.jpg" alt="Position der BOOT-Taste am Waveshare ESP32-P4-NANO-WIFI6-DB" >}}
{{< /board-only >}}

## Diagnose & Fehler

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Da das `ESP32-P4-NANO-WIFI6-DB` keine programmierbare RGB-LED besitzt, liest du Diagnosewerte direkt in der SlapRF-App ab:

| Ansicht | Angezeigte Informationen |
| :--- | :--- |
| **Netzwerk (`SlapRF (Network)` / `USB`)** | Live-`5.8 GHz`-RSSI-Balken, Online-Status für Hub `H1` und verbundene drahtlose Spokes (`T1` bis `T6`). |
| **Ethernet / PoE (`#/poe`)** | `100 Mbps`-Ethernet-Linkstatus, aktive IPv4-Adresse (`DHCP`, `169.254.x.x` oder Statisch), Zustand des integrierten `ESP32-C5`-Coprozessors (`Online` / `Updating`) sowie Neustart-Schaltflächen für Coprozessor und PoE-Hub. |
| **Debug (`#/debug`)** | Live-`5.8 GHz`-Raceband-Spektrumscan, Wasserfalldiagramm und Rohdaten der Konsole (`STATUS?`, `BRIDGE?`). |
{{< /board-only >}}

{{< board-only id="xiao_c5" >}}
{{< led-pattern
  id="identify"
  title="Timer identifizieren (Gate finden)"
  roles="Alle Boards"
  summary="3 kurze 50-ms-Blitze gefolgt von 350 ms Pause"
  timing="3 x (50 ms ON · 50 ms OFF) + 300 ms Zusatzpause (600 ms Zyklus)"
  window="2000"
  pulses="0-50,100-150,200-250,600-650,700-750,800-850,1200-1250,1300-1350,1400-1450,1800-1850,1900-1950"
>}}
Wird ausgelöst, wenn du in der SlapRF-Oberfläche bei einem Timer auf **Identifizieren** klickst, um vor Ort zu prüfen, welches Board zu `H1`, `T1` oder `T2` gehört. Die `350 ms` Pause zwischen den Dreiergruppen unterscheidet das Signal vom durchgehenden `10 Hz`-Fehlerblitzen.
{{< /led-pattern >}}

{{< led-pattern
  id="diag-5hz"
  title="Live-Spektrum / Debug-Stream aktiv (5 Hz)"
  roles="Alle Boards"
  summary="Gleichmäßiges schnelles 5-Hz-Blinken"
  timing="100 ms ON · 100 ms OFF (200 ms Zyklus)"
  window="2000"
  pulses="0-100,200-300,400-500,600-700,800-900,1000-1100,1200-1300,1400-1500,1600-1700,1800-1900"
>}}
Zeigt einen aktiven `LIVE`-Diagnosestream oder breitbandigen 5.8-GHz-Spektrumscan (`SCAN LIVE`) über die USB-, WLAN- oder Bluetooth-Konsole an.
{{< /led-pattern >}}

{{< led-pattern
  id="fault-10hz"
  title="5.8-GHz-Funkselbsttest-Fehler (10 Hz)"
  roles="Alle Boards"
  summary="Durchgehendes schnelles 10-Hz-Blitzen (ohne Pause)"
  timing="50 ms ON · 50 ms OFF durchgehend (100 ms Zyklus)"
  window="2000"
  pulses="0-50,100-150,200-250,300-350,400-450,500-550,600-650,700-750,800-850,900-950,1000-1050,1100-1150,1200-1250,1300-1350,1400-1450,1500-1550,1600-1650,1700-1750,1800-1850,1900-1950"
>}}
Der 5.8-GHz-Funkpfad des ESP32-C5 hat den Selbsttest beim Start oder im Betrieb nicht bestanden (`!rf_ok`). Trenne die Stromversorgung für 5 Sekunden, prüfe eine stabile `5 V`-Versorgung und flashe bei anhaltendem Blitzen die aktuelle SlapRF-Firmware neu.
{{< /led-pattern >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero waveshare_c5_mini_kit waveshare_c5_pico waveshare_c5_wifi6_kit" >}}
{{< led-pattern
  id="rgb-5hz"
  color="white"
  title="Timer identifizieren (5 Hz Weißes Blitzen)"
  roles="Alle Boards"
  summary="Helles weißes 5-Hz-Blitzen (100 ms ON · 100 ms OFF)"
  timing="100 ms ON · 100 ms OFF (200 ms Zyklus)"
  window="2000"
  pulses="0-100,200-300,400-500,600-700,800-900,1000-1100,1200-1300,1400-1500,1600-1700,1800-1900"
>}}
Wird ausgelöst, wenn du in der SlapRF-Oberfläche bei einem Timer auf **Identifizieren** klickst, um auf dem Feld zu erkennen, welcher Gate-Timer zu `H1`, `T1` oder `T2` gehört.
{{< /led-pattern >}}

{{< led-pattern
  id="rgb-2hz"
  color="purple"
  title="Live-Spektrum / Debug-Stream aktiv (2 Hz Violettes Blinken)"
  roles="Alle Boards"
  summary="Violettes 2-Hz-Blinken (250 ms ON · 250 ms OFF)"
  timing="250 ms ON · 250 ms OFF (500 ms Zyklus)"
  window="2000"
  pulses="0-250,500-750,1000-1250,1500-1750"
>}}
Zeigt einen aktiven `LIVE`-Diagnosestream oder breitbandigen 5.8-GHz-Spektrumscan (`SCAN LIVE`) über die USB-, WLAN- oder Bluetooth-Konsole an.
{{< /led-pattern >}}

{{< led-pattern
  id="rgb-5hz"
  color="red"
  title="5.8-GHz-Funkselbsttest-Fehler (5 Hz Rotes Blinken)"
  roles="Alle Boards"
  summary="Schnelles rotes 5-Hz-Blinken (100 ms ON · 100 ms OFF)"
  timing="100 ms ON · 100 ms OFF durchgehend (200 ms Zyklus)"
  window="2000"
  pulses="0-100,200-300,400-500,600-700,800-900,1000-1100,1200-1300,1400-1500,1600-1700,1800-1900"
>}}
Der 5.8-GHz-Funkpfad des ESP32-C5 hat den Selbsttest beim Start oder im Betrieb nicht bestanden (`!rf_ok`). Trenne die Stromversorgung für 5 Sekunden, schließe eine geregelte `5 V / 500 mA`-Stromquelle an und flashe bei anhaltendem roten Blinken die aktuelle SlapRF-Firmware neu.
{{< /led-pattern >}}
{{< /board-only >}}
