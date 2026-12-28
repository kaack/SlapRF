---
title: Board- & Antennenauswahl
weight: 1
---

Alle unterstützten Boards nutzen dasselbe `ESP32-C5` Dual-Band-Funkmodul (`2.4 / 5 GHz`), dieselbe SlapRF-Firmware und denselben geringen Stromverbrauch. Du kannst sie daher beliebig auf einer Strecke kombinieren. Wähle dein Board nach **Einsatzzweck**:

1. **Bauform und Handhabung**: daumengroße Module für minimale Störfläche im Gate (`XIAO C5`, `WS C5 Zero`), helle `RGB`-Status-LEDs (alle `WS`-Boards von Waveshare) oder größere Platinen mit gut erreichbaren Tastern und zwei `USB-C`-Ports als Tisch-Hub (`WS C5 Pico`, `WS C5 WiFi6 Kit`).
2. **Streckenort und Antennentyp**: integrierte **Keramik-** oder **PCB-Antennen** mit geringem Gewinn für enge Hallenstrecken ohne Übersprechen zwischen Nachbarspuren, oder externe **FPC-Klebeantennen** und aufrechte **SMA-Stabantennen** für weitläufige Außenstrecken.

Gehe nach der Auswahl weiter zu [Bauteile & Aufbau](../parts-and-assembly/) für Akku-Optionen und zu [3D-gedruckte Gehäuse](../3d-printed-cases/) für druckbare Snap-Gehäuse.

## Board nach Einsatzzweck wählen

`WS` steht in der Tabelle für Waveshare:

| Board | Bester Einsatzzweck & Vorteile | Amazon |
| :--- | :--- | :--- |
| XIAO C5<span class="doc-enclosure-sub">Seeed Studio</span> | **Kompakter Standard.** Wird mit aufsteckbarer Antenne geliefert, sodass du sofort einen Indoor- oder Outdoor-Timer bauen oder später auf eine `SMA`-Stabantenne wechseln kannst. Besitzt eine einzelne gelbe Status-LED. | [XIAO C5](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20) |
| WS C5 Zero<span class="doc-enclosure-sub">Waveshare</span> | **Flexibel für Halle und Feld.** Kombiniert eine integrierte Keramikantenne für winzige Indoor-Timer mit einer Antennenbuchse für große Reichweite im Freien sowie einer RGB-LED. | [WS C5 Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20) |
| WS C5 Mini Kit<span class="doc-enclosure-sub">Waveshare</span> | **Kleines Format mit RGB-LED.** Wähle das PCB-Modell für ein kabelloses Hallen-Gate oder das `-U`-Modell für externe FPC- oder SMA-Antennen. | [PCB-Modell](https://www.amazon.com/s?k=Waveshare+ESP32-C5-MINI-KIT&tag=oneeyefpv-20)<br/>[-U-Modell](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20) |
| WS C5 Pico<span class="doc-enclosure-sub">Waveshare</span> | **Bequeme Handhabung am Tisch.** Das Pico-Format bietet klar getrennte `RESET`- und `BOOT`-Taster sowie gut sichtbare LEDs, ideal als USB-Hub an der Startlinie oder als Vereinsgerät. | [PCB-Modell](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico&tag=oneeyefpv-20)<br/>[-U-Modell](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico-U&tag=oneeyefpv-20) |
| WS C5 WiFi6 Kit<span class="doc-enclosure-sub">Waveshare</span> | **Outdoor-SMA-Gates und Tisch-Hubs.** Nutzt beim `-U`-Modell eine vollwertige `U.FL`-Buchse (leichter passende Pigtails zu finden als für winziges `IPEX-4`), zwei USB-C-Ports und eine RGB-LED. | [PCB-Modell](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT&tag=oneeyefpv-20)<br/>[-U-Modell](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT-N32R8-U&tag=oneeyefpv-20) |
| WS P4 Nano WiFi6 (`KIT-B`)<span class="doc-enclosure-sub">Waveshare</span> | **Kabelgebundener PoE-Ethernet-Hub.** Vereint Ethernet, ein integriertes `ESP32-C5`-Funkmodul und ein aufsteckbares PoE-Modul, sodass ein einziges Kabel Strom und Daten bis zu `100 m` weit überträgt. Siehe [PoE-Ethernet](../poe-ethernet/). | [Waveshare (`KIT-B`)](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm?sku=35556)<br/>[WS P4 Nano](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO-WIFI6-DB+PoE&tag=oneeyefpv-20) |

<p class="doc-table-note">Amazon-Links sind Affiliate-Links, die die Weiterentwicklung der SlapRF-App unterstützen.</p>

## Antennentyp wählen

Jeder `ESP32-C5`-Timer nutzt eine gemeinsame Antenne für `5.8 GHz` und `2.4 GHz`: Durchflüge werden auf `5.8 GHz` gemessen, während die Funktelemetrie über `2.4 GHz` läuft.

| Antennentyp | Gehäusevariante | Bester Einsatzort & Streckenlayout | Beispiel-Boards & Kits |
| :--- | :--- | :--- | :--- |
| Keramikantenne (onboard)<span class="doc-enclosure-sub">Geringer Gewinn</span> | `Ceramic` | Enge Indoor-Whoop-Strecken und Micro-Gates, bei denen geringer Antennengewinn Übersprechen von Nachbarspuren im flachsten Gehäuse verhindert. | [WS C5 Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20) |
| PCB-Leiterbahnantenne<span class="doc-enclosure-sub">Geringer bis mittlerer Gewinn</span> | `PCB-ANT` | Sporthallen, Trainings-Gates im Garten und kompakte Kurse (`20 bis 30 m` Abstand zum Hub) ganz ohne gestecktes Koaxialkabel. | [WS C5 Mini Kit](https://www.amazon.com/s?k=Waveshare+ESP32-C5-MINI-KIT&tag=oneeyefpv-20)<br/>[WS C5 Pico](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico&tag=oneeyefpv-20)<br/>[WS C5 WiFi6 Kit](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT&tag=oneeyefpv-20) |
| Interne FPC-Klebeantenne<span class="doc-enclosure-sub">Mittlerer Gewinn</span> | `FPC-ANT` | Allrounder für Hallen und mittelgroße Vereinsstrecken im Freien. Schützt die eingeklebte Dual-Band-Antenne im Gehäuse vor Propellertreffern. | [XIAO C5](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20)<br/>[WS C5 Mini Kit (-U)](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20)<br/>[WS C5 Pico (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico-U&tag=oneeyefpv-20)<br/>[WS C5 WiFi6 Kit (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT-N32R8-U&tag=oneeyefpv-20)<br/>[IPEX-1 FPC-Antenne](https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&tag=oneeyefpv-20) |
| Externe SMA-Stabantenne<span class="doc-enclosure-sub">Höherer Gewinn</span> | `SMA-ANT` | Große Außenfelder mit `30 bis 100+ m` Abstand zwischen Spokes und Hub oder weit entfernter Rennleitung hinter dem Start-/Ziel-Gate. | [XIAO C5](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20)<br/>[WS C5 Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20)<br/>[U.FL SMA-Stabantennen-Kit](https://www.amazon.com/s?k=2.4GHz+5.8GHz+dual+band+SMA+antenna+U.FL+IPEX+pigtail&tag=oneeyefpv-20)<br/>[IPEX-4 SMA-Stabantennen-Kit](https://www.amazon.com/s?k=2.4GHz+5.8GHz+dual+band+SMA+antenna+MHF4+IPEX4+pigtail&tag=oneeyefpv-20) |

## Abwägung: Halle vs. Außenstrecke

### Hallenstrecken und enge Gate-Abstände

In Hallen stehen Gates oft nur `2 bis 5 m` auseinander, Wände und Metallträger reflektieren `5.8 GHz`-Videosignale und das Pilotendepot liegt meist nur `5 bis 20 m` von jedem Timer entfernt.

- **Übersprechen zwischen Gates vermeiden**: Antennen mit hohem Gewinn fangen starke Seitenkeulen ein, wenn ein Quad auf der Nachbarspur oder durch ein nahes Sektor-Gate fliegt. Das hebt das Grund-RSSI an und begünstigt Fehlauslösungen. **Integrierte Keramikantennen** ([WS C5 Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20)) und **PCB-Antennen** ([WS C5 Mini Kit](https://www.amazon.com/s?k=Waveshare+ESP32-C5-MINI-KIT&tag=oneeyefpv-20), [WS C5 Pico](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico&tag=oneeyefpv-20), [WS C5 WiFi6 Kit](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT&tag=oneeyefpv-20)) bündeln die Empfindlichkeit direkt in der Gate-Öffnung.
- **Flache Gehäuse ohne Koaxialkabel**: Fest integrierte Keramik- und PCB-Antennen haben keinen Koaxialstecker, der sich bei einem Crash lösen kann, und passen in flache `Ceramic`- und `PCB-ANT`-Gehäuse.
- **Optionale seitliche Richtabschirmung**: Bei engen Hallenkursen mit starken Wandreflexionen kannst du einen kompakten `WS C5 Zero`, `XIAO ESP32-C5` oder `WS C5 Mini Kit` in die [5.8 GHz FSS-Abschirmbox](../fss-shield-box/) setzen. Das bringt `+8.5 dB` zusätzliche Trennung zwischen Gate und Raum, ohne `2.4 GHz` WLAN, Bluetooth oder ExpressLRS-OSD zu blockieren.

### Außenfelder und große Hub-Distanzen

Auf großen Outdoor-Strecken liegen Gates `30 bis 100+ m` über offener Wiese auseinander, und Hub `H1` oder die Rennleitung stehen oft deutlich abseits vom Start-/Ziel-Gate.

- **Bodendämpfung auf `2.4 GHz` ausgleichen**: Nasses Gras und Erdreich dämpfen `2.4 GHz`-Telemetriesignale stark, wenn eine kleine Leiterbahnantenne flach auf dem Boden liegt.
- **Interne FPC- vs. aufrechte SMA-Stabantenne**: Für Garten- und mittlere Vereinsstrecken liefert eine **interne FPC-Klebeantenne** (`FPC-ANT`) guten `2.4 / 5 GHz`-Empfang geschützt im Kunststoffgehäuse. Auf weiten Feldern hebt eine **externe Dual-Band-`SMA`-Stabantenne** (`SMA-ANT`) das Strahlungselement senkrecht über das Gras und maximiert die `2.4 GHz`-Verbindungsreserve zwischen Hub und Spokes.

> [!TIP]
> Du kannst Boards und Antennentypen auf derselben Strecke frei mischen. Eine **`SMA-ANT`**-Stabantenne am Hub `H1` (am Tisch der Rennleitung oder am Start-/Ziel-Gate) verbessert den `2.4 GHz`-Empfang zu allen drahtlosen Spokes auf dem Feld, selbst wenn die Sektor-Gates (`T1`-`T6`) kompakte `FPC-ANT`-, `PCB-ANT`- oder `Ceramic`-Gehäuse nutzen.

## Koaxialstecker-Größen für FPC- und SMA-Upgrades

Achte beim Bestellen eines Dual-Band-`SMA`-Einbaupigtails (`2.4 / 5.8 GHz`, `5 bis 8 cm` `RG1.13`-Kabel) oder einer Ersatz-FPC-Klebeantenne auf den passenden Buchsendurchmesser deines Boards:

| Steckerstandard | Ringdurchmesser | Passende Boards | Beispielantennen |
| :--- | :--- | :--- | :--- |
| `U.FL` / `IPEX-1` (`MHF1`) | `2.0 mm` | [XIAO C5](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20)<br/>[WS C5 Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20)<br/>[WS C5 WiFi6 Kit (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT-N32R8-U&tag=oneeyefpv-20) | [IPEX-1 FPC](https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&tag=oneeyefpv-20)<br/>[U.FL SMA-Stabantenne](https://www.amazon.com/s?k=2.4GHz+5.8GHz+dual+band+SMA+antenna+U.FL+IPEX+pigtail&tag=oneeyefpv-20) |
| `IPEX-4` (`MHF4`) | `1.5 mm` | [WS P4 Nano WiFi6](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO-WIFI6-DB&tag=oneeyefpv-20)<br/>[WS C5 Mini Kit (-U)](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20)<br/>[WS C5 Pico (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico-U&tag=oneeyefpv-20) | [IPEX-4 FPC](https://www.amazon.com/s?k=2.4GHz+5.8GHz+MHF4+IPEX4+FPC+internal+antenna&tag=oneeyefpv-20)<br/>[IPEX-4 SMA-Stabantenne](https://www.amazon.com/s?k=2.4GHz+5.8GHz+dual+band+SMA+antenna+MHF4+IPEX4+pigtail&tag=oneeyefpv-20) |

> [!IMPORTANT]
> Kaufe ausschließlich **Dual-Band-Antennen und -Pigtails für `2.4 / 5.8 GHz`** (Wi-Fi 6). Reine `2.4 GHz`-Antennen dämpfen `5.8 GHz`-Durchflüge stark ab, und reine `5.8 GHz`-FPV-Videoantennen schwächen die `2.4 GHz`-Funktelemetrie.
