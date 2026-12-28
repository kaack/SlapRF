---
title: PoE-Ethernet
weight: 6
---

Power over Ethernet (PoE) überträgt Strom und kabelgebundenes Netzwerk über ein einziges Ethernet-Kabel bis zu 100 Meter weit zu deinem Start-/Ziel-Gate. Du musst keinen Gate-Akku laden oder wechseln.

SlapRF setzt für kabelgebundene PoE-Aufbauten auf das Set [**Waveshare ESP32-P4-NANO-WIFI6-DB-KIT-B**](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm?sku=35556). Es vereint einen Ethernet-Anschluss, ein `5.8 GHz` ESP32-C5-Funkmodul und ein aufsteckbares PoE-Modul. Zusätzlich koppelt es sich drahtlos mit akkubetriebenen Spoke-Timern an weiteren Gates für Sektorzeiten.

{{< themed-image light="/images/slaprf-setup-poe.jpg" dark="/images/slaprf-setup-poe-dark.jpg" alt="SlapRF PoE-Ethernet Aufbau" >}}

## Stückliste

Das Board verbraucht unter `2 W`, sodass jeder handelsübliche `802.3af` PoE-Switch oder PoE-Injektor das Gate den ganzen Renntag über versorgt.

| Bauteil | Zweck | Bezugsquelle | Preis ca. |
| :--- | :--- | :--- | ---: |
| ESP32-P4-NANO-WIFI6-DB-KIT-B | Set aus `ESP32-P4-NANO-WIFI6-DB`, aufsteckbarem `802.3af` `PoE Module (C)`, M2-Abstandshaltern und `IPEX-4` Dual-Band-Antenne. Ein einziges PoE-Kabel wird direkt in `RJ45` gesteckt. | [Waveshare (`KIT-B`)](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm?sku=35556)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO-WIFI6-DB+PoE&tag=oneeyefpv-20)<br/>[Board-Wiki](https://www.waveshare.com/wiki/ESP32-P4-NANO-WIFI6-DB) | \$25 - \$29 |
| 802.3af PoE-Switch / -Injektor | Liefert Strom und `100 Mbps`-Netzwerk von der Rennleitung über ein einziges Ethernet-Kabel. | [PoE-Switch](https://www.amazon.com/s?k=5+port+802.3af+poe+switch&tag=oneeyefpv-20)<br/>[PoE-Injektor](https://www.amazon.com/s?k=802.3af+poe+injector&tag=oneeyefpv-20) | \$15 - \$28 |
| Cat5e- oder Cat6-Kabel | Verbindet Rennleitung und Start-/Ziel-Gate mit Strom und `100 Mbps`-Ethernet (bis zu `100 m`). | [Outdoor-Cat6](https://www.amazon.com/s?k=outdoor+cat6+ethernet+cable&tag=oneeyefpv-20) | \$10 - \$25 |

<p class="doc-table-note">Amazon-Links sind Affiliate-Links, die die Weiterentwicklung der SlapRF-App unterstützen.</p>

## Einrichtung

{{% steps %}}

### Antenne und PoE-Modul aufstecken

Stecke die mitgelieferte `2.4 / 5 GHz` `IPEX-4`-Klebeantenne (`MHF4`) auf die Buchse des integrierten `ESP32-C5-MINI-1U`-Moduls. Drücke das **`PoE Module (C)`** auf die gelbe 4-polige `PoE`-Stiftleiste und die 2-polige `5V/GND`-Stiftleiste und verschraube es mit den beiliegenden M2-Messingabstandshaltern (siehe [Bauteile & Aufbau](../parts-and-assembly/?board=waveshare_p4_nano_wifi6_db) für die Anschlussübersicht).

{{< themed-image light="/images/p4-nano-wifi6-db-antenna.jpg" dark="/images/p4-nano-wifi6-db-antenna-dark.jpg" alt="IPEX-4-Antennenbuchse am Waveshare ESP32-P4-NANO-WIFI6-DB" >}}

### Ethernet-Hub-Firmware flashen

Verbinde den oberen **USB-C**-Port (`USB & Power`) des `ESP32-P4-NANO-WIFI6-DB` über ein USB-C-Datenkabel mit dem Computer. Klicke unten auf **Firmware-Flasher öffnen** (wählt automatisch **Hub -> P4 + C5 Board -> Ethernet** vor) und starte den Vorgang über **H1 per USB flashen**:

{{< web-flasher role="poe_timer" >}}

Lass das USB-C-Kabel nach Abschluss des `ESP32-P4`-Schreibvorgangs noch etwa `10 bis 15 Sekunden` angesteckt, während das Board automatisch seinen integrierten `ESP32-C5`-Funk-Coprozessor aktualisiert.

### PoE-Kabel am Gate anschließen

Ziehe das USB-C-Programmierkabel ab und stecke das Cat5e- oder Cat6-Kabel vom `802.3af` PoE-Switch bzw. PoE-Injektor direkt in die **RJ45**-Buchse am Start-/Ziel-Gate. Prüfe, ob die rote `USER`-LED und die RJ45-Link-LEDs leuchten, und öffne dann **Netzwerk** in der SlapRF-App im selben Netzwerk:

1. Stelle **Zeitmesssystem** auf **`SlapRF (Network)`**.
2. Klicke auf **Suchen**, wähle den gefundenen PoE-Hub aus und klicke auf **Verbinden**.
3. Prüfe, ob Hub `H1` als **Aktiv** mit Live-RSSI-Balken angezeigt wird.

{{% /steps %}}

## IP-Adressen & Direktverbindung (`169.254.x.x`)

Das `ESP32-P4-NANO-WIFI6-DB` nutzt standardmäßig DHCP und wechselt automatisch auf Link-Local Auto-IP nach RFC 3927 (`169.254.x.x/16`), wenn kein DHCP-Router am Ethernet-Kabel angeschlossen ist:

| Aufbau | Zugewiesene IPv4 | Verbindung in SlapRF |
| :--- | :--- | :--- |
| **DHCP-Router** | Subnetz des Routers (z. B. `192.168.1.x` oder `10.0.0.x`) | Klicke unter **Netzwerk** auf **Suchen** (`UDP :5480`) oder gib `<ip>:5480` manuell ein. |
| **Direktkabel** | **`169.254.x.x`** (`255.255.0.0` Link-Local Auto-IP ohne Router oder am ungemanagten PoE-Switch) | Klicke unter **Netzwerk** auf **Suchen**. Dein Computer oder USB-C-Ethernet-Adapter weist sich nach 5 bis 15 Sekunden automatisch eine passende `169.254.x.x`-Adresse zu. |
| **Statische IP** | Eigene IPv4 (z. B. `192.168.10.50`) | Verbinde dich einmal über **Suchen**, öffne den Ethernet-Reiter in SlapRF, stelle **IPv4-Modus** auf **Statisch** und klicke auf **Speichern & anwenden**. |

> [!TIP]
> Sobald du über **`SlapRF (Network)`** verbunden bist, erscheint in der Navigationsleiste ein Ethernet-Reiter (`#/poe`). Dort kannst du die aktive IPv4-Adresse und den `100 Mbps`-Link prüfen, eine feste statische IPv4 vergeben, den integrierten `ESP32-C5`-Funk-Coprozessor neu starten oder den gesamten PoE-Hub aus der Ferne neu starten.
