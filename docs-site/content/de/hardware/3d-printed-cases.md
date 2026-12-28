---
title: 3D-gedruckte Gehäuse
description: "Interaktive 3D-Gehäusevorschauen, .3mf-Downloads für Bambu Studio und OrcaSlicer sowie MakerWorld-Links für alle unterstützten ESP32-C5 Gate-Timer-Boards."
weight: 3
---

Wähle unten dein `ESP32-C5`-Board aus, um die zweiteiligen Snap-Gehäuse ohne Stützstrukturen in 3D anzusehen (`Closed`, `Open` oder `Print Plate`), `.3mf`-Dateien für **Bambu Studio**, **OrcaSlicer** oder **PrusaSlicer** herunterzuladen oder die [SlapRF ESP32-C5 Gehäuse-Kollektion auf MakerWorld](https://makerworld.com/en/collections/42867995-slaprf-esp32-c5-cases) zu öffnen.

{{< board-selector >}}

{{< board-only id="xiao_c5" >}}
{{< case-viewer title="XIAO ESP32-C5 · Snap-Gehäuse" model="models/slaprf-case-seeed-xiao-esp32c5-fpc.3mf" variants="FPC-ANT=models/slaprf-case-seeed-xiao-esp32c5-fpc.3mf|SMA-ANT=models/slaprf-case-seeed-xiao-esp32c5-sma.3mf" makerworld="https://makerworld.com/en/models/3735418-seeed-studio-xiao-esp32-c5-slim-snap-case" >}}

| Gehäuse | Konstruktionsmerkmale | Modell-Link |
| :--- | :--- | :--- |
| SlapRF-Gehäuse<span class="doc-enclosure-sub">FPC&#8209;ANT · SMA&#8209;ANT</span> | Zweiteiliges Snap-Gehäuse ohne Stützstrukturen:<ul class="doc-table-list"><li><strong>FPC-ANT</strong> (<code>23.8 x 44.8 x 9.7 mm</code>): nimmt die mitgelieferte <code>40 x 20 mm</code> U.FL-FPC-Klebeantenne flach im Fach unter der Platine auf.</li><li><strong>SMA-ANT</strong> (<code>23.8 x 46.7 x 11.35 mm</code>): ergänzt eine verstärkte hintere <code>8.0 mm</code> Sechskant-SMA-Aufnahme unter dem Schiebedeckel sowie ein Koaxialfach unter der Platine.</li><li><strong>Gemeinsame Mechanik</strong>: mitgedruckte <code>BOOT</code>/<code>RESET</code>-Tasterhebel, <code>L</code>/<code>C</code>-LED-Sichtfenster, verdeckte Schienenanschläge, Lüftungsschlitze über dem Abschirmblech und klapperfreie Federrippen.</li></ul> | [MakerWorld #3735418](https://makerworld.com/en/models/3735418-seeed-studio-xiao-esp32-c5-slim-snap-case) |
| Quelldateien<span class="doc-enclosure-sub">3MF &amp; OpenSCAD</span> | Vorausgerichtete `.3mf`-Druckplatten für Bambu Studio / OrcaSlicer (`FPC-ANT` und `SMA-ANT`) sowie parametrischer `case.scad`-Quellcode im SlapRF-Repository. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/seeed_xiao_esp32c5) |
| Biscuit Tube<span class="doc-enclosure-sub">18650 Community</span> | All-in-One-Röhrengehäuse aus der Community für XIAO ESP32-C5, interne Antenne und integriertes `18650`-Akkufach in einer Einheit. | [MakerWorld #2612343](https://makerworld.com/en/models/2612343-biscuit-diy-node-tube-case-seeed-xiao-esp32-c5) |
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
{{< case-viewer title="ESP32-C5-Zero · Snap-Gehäuse" model="models/slaprf-case-waveshare-esp32-c5-zero-ceramic.3mf" variants="Ceramic=models/slaprf-case-waveshare-esp32-c5-zero-ceramic.3mf|FPC-ANT=models/slaprf-case-waveshare-esp32-c5-zero-fpc.3mf|SMA-ANT=models/slaprf-case-waveshare-esp32-c5-zero-sma.3mf" makerworld="https://makerworld.com/en/models/3735549-waveshare-esp32-c5-zero-slim-snap-case" >}}

| Gehäuse | Konstruktionsmerkmale | Modell-Link |
| :--- | :--- | :--- |
| SlapRF-Gehäuse<span class="doc-enclosure-sub">Ceramic · FPC&#8209;ANT · SMA&#8209;ANT</span> | Zweiteiliges Snap-Gehäuse ohne Stützstrukturen:<ul class="doc-table-list"><li><strong>Ceramic</strong> (<code>21.6 x 35.0 x 7.5 mm</code>): ultraflache Schale für die integrierte Keramikantenne, bei der die Platine direkt auf dem Gehäuseboden aufliegt.</li><li><strong>FPC-ANT</strong> (<code>23.8 x 44.8 x 9.9 mm</code>): nimmt eine interne <a href="https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&amp;tag=oneeyefpv-20">2.4 / 5.8 GHz IPEX-1 (U.FL) FPC-Klebeantenne</a> bis <code>40 x 20 mm</code> in einem <code>2.4 mm</code> hohen Bodenfach auf.</li><li><strong>SMA-ANT</strong> (<code>23.8 x 51.0 x 11.35 mm</code>): ergänzt eine verstärkte hintere <code>8.0 mm</code> Sechskant-SMA-Aufnahme und ein Koaxialfach unter der Platine.</li><li><strong>Gemeinsame Mechanik</strong>: D-förmige <code>RESET</code>/<code>BOOT</code>-Hebel frei vom USB-C-Stecker, <code>RGB</code>-LED-Fenster, verdeckte Schienenanschläge und Lüftungsschlitze über dem Abschirmblech.</li></ul> | [MakerWorld #3735549](https://makerworld.com/en/models/3735549-waveshare-esp32-c5-zero-slim-snap-case) |
| Quelldateien<span class="doc-enclosure-sub">3MF &amp; OpenSCAD</span> | Vorausgerichtete `.3mf`-Druckplatten für Bambu Studio / OrcaSlicer (`Ceramic`, `FPC-ANT` und `SMA-ANT`) sowie parametrischer `case.scad`-Quellcode im SlapRF-Repository. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_c5_zero) |
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
{{< case-viewer title="ESP32-C5-MINI-KIT · Snap-Gehäuse" model="models/slaprf-case-waveshare-esp32-c5-mini-kit-fpc.3mf" variants="FPC-ANT=models/slaprf-case-waveshare-esp32-c5-mini-kit-fpc.3mf|PCB-ANT=models/slaprf-case-waveshare-esp32-c5-mini-kit-pcb.3mf|SMA-ANT=models/slaprf-case-waveshare-esp32-c5-mini-kit-sma.3mf" makerworld="https://makerworld.com/en/models/3735755-waveshare-esp32-c5-mini-kit-u-slim-snap-case" >}}

| Gehäuse | Konstruktionsmerkmale | Modell-Link |
| :--- | :--- | :--- |
| SlapRF-Gehäuse<span class="doc-enclosure-sub">FPC&#8209;ANT · PCB&#8209;ANT · SMA&#8209;ANT</span> | Zweiteiliges Snap-Gehäuse ohne Stützstrukturen:<ul class="doc-table-list"><li><strong>FPC-ANT</strong> (<code>24.6 x 52.6 x 9.4 mm</code>): passend für das <code>ESP32-C5-MINI-KIT-U</code> samt mitgelieferter <code>48 x 10 mm</code> FPC-Klebeantenne in einem <code>2.0 mm</code> hohen Bodenfach.</li><li><strong>PCB-ANT</strong> (<code>24.6 x 39.1 x 7.75 mm</code>): kompakte Schale exakt auf den <code>5.75 mm</code> Überstand der integrierten PCB-Antenne abgestimmt, ohne unnötigen Bauraum.</li><li><strong>SMA-ANT</strong> (<code>24.6 x 54.5 x 11.35 mm</code>): ergänzt eine verstärkte hintere <code>8.0 mm</code> Sechskant-SMA-Aufnahme und ein Koaxialfach unter der Platine.</li><li><strong>Gemeinsame Mechanik</strong>: seitliche Führungsstifte für die Halbloch-Kontakte, D-förmige <code>RESET</code>/<code>BOOT</code>-Hebel, <code>RGB</code>/<code>CHG</code>-LED-Fenster, verdeckte Schienenanschläge und Lüftungsschlitze.</li></ul> | [MakerWorld #3735755](https://makerworld.com/en/models/3735755-waveshare-esp32-c5-mini-kit-u-slim-snap-case) |
| Quelldateien<span class="doc-enclosure-sub">3MF &amp; OpenSCAD</span> | Vorausgerichtete `.3mf`-Druckplatten für Bambu Studio / OrcaSlicer (`FPC-ANT`, `PCB-ANT` und `SMA-ANT`) sowie parametrischer `case.scad`-Quellcode im SlapRF-Repository. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_c5_mini_kit) |
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
{{< case-viewer title="ESP32-C5-Pico · Snap-Gehäuse" model="models/slaprf-case-waveshare-esp32-c5-pico-fpc.3mf" variants="FPC-ANT=models/slaprf-case-waveshare-esp32-c5-pico-fpc.3mf|SMA-ANT=models/slaprf-case-waveshare-esp32-c5-pico-sma.3mf|PCB-ANT=models/slaprf-case-waveshare-esp32-c5-pico-pcb.3mf" makerworld="https://makerworld.com/en/models/3735171-waveshare-esp32-c5-pico-c5-pico-u-slim-snap-case" >}}

| Gehäuse | Konstruktionsmerkmale | Modell-Link |
| :--- | :--- | :--- |
| SlapRF-Gehäuse<span class="doc-enclosure-sub">FPC&#8209;ANT · SMA&#8209;ANT · PCB&#8209;ANT</span> | Zweiteiliges Snap-Gehäuse ohne Stützstrukturen:<ul class="doc-table-list"><li><strong>FPC-ANT</strong> (<code>24.6 x 58.3 x 10.9 mm</code>): nimmt die interne FPC-Klebeantenne des <code>ESP32-C5-Pico-U</code> in einem <code>2.0 mm</code> hohen Bodenfach auf.</li><li><strong>SMA-ANT</strong> (<code>24.6 x 71.7 x 11.35 mm</code>): ergänzt eine verstärkte hintere <code>8.0 mm</code> Sechskant-SMA-Aufnahme und ein Koaxialfach unter der Platine.</li><li><strong>PCB-ANT</strong> (<code>24.6 x 61.15 x 9.5 mm</code>): passgenaue Schale für den <code>5.85 mm</code> Überstand der integrierten PCB-Antenne.</li><li><strong>Gemeinsame Mechanik</strong>: mitgedruckte <code>RESET</code>/<code>BOOT</code>-Hebel, vier LED-Sichtfenster, verdeckte Schienenanschläge, Lüftungsschlitze und klapperfreie Federrippen.</li></ul> | [MakerWorld #3735171](https://makerworld.com/en/models/3735171-waveshare-esp32-c5-pico-c5-pico-u-slim-snap-case) |
| Quelldateien<span class="doc-enclosure-sub">3MF &amp; OpenSCAD</span> | Vorausgerichtete `.3mf`-Druckplatten für Bambu Studio / OrcaSlicer (`FPC-ANT`, `SMA-ANT` und `PCB-ANT`) sowie parametrischer `case.scad`-Quellcode im SlapRF-Repository. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_c5_pico) |
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
{{< case-viewer title="ESP32-C5-WIFI6-KIT · Snap-Gehäuse" model="models/slaprf-case-waveshare-esp32-c5-wifi6-kit-sma.3mf" variants="SMA-ANT=models/slaprf-case-waveshare-esp32-c5-wifi6-kit-sma.3mf|FPC-ANT=models/slaprf-case-waveshare-esp32-c5-wifi6-kit-fpc.3mf|PCB-ANT=models/slaprf-case-waveshare-esp32-c5-wifi6-kit-pcb.3mf" makerworld="https://makerworld.com/en/models/3736027-waveshare-esp32-c5-wifi6-kit-slim-sma-snap-case" >}}

| Gehäuse | Konstruktionsmerkmale | Modell-Link |
| :--- | :--- | :--- |
| SlapRF-Gehäuse<span class="doc-enclosure-sub">SMA&#8209;ANT · FPC&#8209;ANT · PCB&#8209;ANT</span> | Zweiteiliges Snap-Gehäuse ohne Stützstrukturen:<ul class="doc-table-list"><li><strong>SMA-ANT</strong> (<code>29.0 x 79.0 x 11.35 mm</code>): führt das Pigtail der <code>-U</code>-Stabantenne durch eine interne <code>8.0 mm</code> Sechskant-SMA-Aufnahme unter dem Schiebedeckel.</li><li><strong>FPC-ANT</strong> (<code>29.0 x 67.6 x 10.8 mm</code>): enthält ein <code>2.0 mm</code> hohes Bodenfach und einen hinteren Koaxialdurchlass für eine interne <code>U.FL</code>-FPC-Klebeantenne.</li><li><strong>PCB-ANT</strong> (<code>29.0 x 65.1 x 9.2 mm</code>): flache, passgenaue Schale für <code>WROOM-1</code>-Boards mit integrierter PCB-Antenne ohne zusätzlichen Bauraum.</li><li><strong>Gemeinsame Mechanik</strong>: zwei USB-C-Öffnungen, <code>RST</code>/<code>BOOT</code>-Hebel, <code>RGB</code>/<code>PWR</code>/<code>CHG</code>-LED-Fenster, verdeckte Schienenanschläge und Lüftungsschlitze.</li></ul> | [MakerWorld #3736027](https://makerworld.com/en/models/3736027-waveshare-esp32-c5-wifi6-kit-slim-sma-snap-case) |
| Quelldateien<span class="doc-enclosure-sub">3MF &amp; OpenSCAD</span> | Vorausgerichtete `.3mf`-Druckplatten für Bambu Studio / OrcaSlicer (`SMA-ANT`, `FPC-ANT` und `PCB-ANT`) sowie anpassbarer `case.scad`-Quellcode im SlapRF-Repository. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_c5_wifi6_kit) |
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
{{< case-viewer title="ESP32-P4-NANO-WIFI6-DB · Snap-Gehäuse" model="models/slaprf-case-waveshare-esp32-p4-nano-wifi6-db-fpc.3mf" variants="FPC-ANT=models/slaprf-case-waveshare-esp32-p4-nano-wifi6-db-fpc.3mf|SMA-ANT=models/slaprf-case-waveshare-esp32-p4-nano-wifi6-db-sma.3mf" >}}

| Gehäuse | Konstruktionsmerkmale | Modell-Link |
| :--- | :--- | :--- |
| SlapRF-Gehäuse<span class="doc-enclosure-sub">FPC&#8209;ANT · SMA&#8209;ANT</span> | Zweiteiliges symmetrisches Snap-Gehäuse ohne Stützstrukturen (passend für `KIT-B` mit aufgestecktem `PoE Module (C)`):<ul class="doc-table-list"><li><strong>FPC-ANT</strong> (<code>63.05 x 55.40 x 21.29 mm</code>): symmetrische hohle Doppelseitenwände nehmen die mitgelieferte <code>47 x 10 mm</code> <code>IPEX-4</code>-Dual-Band-FPC-Antenne wahlweise links oder rechts hinter durchgehenden inneren Tragschienen auf.</li><li><strong>SMA-ANT</strong> (<code>60.45 x 56.45 x 21.29 mm</code>): behält die doppelwandige Halterung bei und ergänzt eine verdrehsichere <code>8.18 mm</code> Sechskant-SMA-/RP-SMA-Aufnahme zwischen den <code>LCD</code>- und <code>CAM</code>-MIPI-Anschlüssen gegenüber dem <code>PoE Module (C)</code>.</li><li><strong>Gemeinsame Mechanik</strong>: hintere Einschwenk-Blende für <code>USB-C</code> + vordere Einrast-Halterung (oben offene Aussparung für <code>100 Mbps RJ45</code> + vertikaler <code>USB-A</code>-Schlitz, bündig abgedeckt durch den Schiebedeckel, durchgehende Bodenauflagen und vordere Rastkeile), mitgedruckte vertikale <code>BOOT</code>/<code>RESET</code>-Tasterlaschen an der Unterkante, mittige Deckelrastnase, Sichtfenster für die rote Power-LED, verdeckte Schienenanschläge und <code>ESP32-P4</code>-Lüftungsschlitze.</li></ul> | [FPC `.3mf`](/docs/models/slaprf-case-waveshare-esp32-p4-nano-wifi6-db-fpc.3mf) · [SMA `.3mf`](/docs/models/slaprf-case-waveshare-esp32-p4-nano-wifi6-db-sma.3mf) |
| Quelldateien<span class="doc-enclosure-sub">3MF &amp; OpenSCAD</span> | Vorausgerichtete `.3mf`-Druckplatten für Bambu Studio / OrcaSlicer (`FPC-ANT` und `SMA-ANT`) sowie parametrischer `case.scad`-Quellcode im SlapRF-Repository. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_p4_nano_wifi6_db) |
{{< /board-only >}}

## Slicer-Einstellungen

| Einstellung | Empfohlener Wert |
| :--- | :--- |
| Material | `PETG` (empfohlen für Sonne und Hitze im Freien) oder `PLA` |
| Schichthöhe | `0.20 mm` (`0.4 mm` Düse) |
| Stützstrukturen | Deaktiviert (`0` Supports; Unterteil und Deckel liegen flach vorausgerichtet auf dem Druckbett) |
| Platinenform | Ungelötetes Board ohne Stiftleisten (`BOOT`- und `RESET`-Hebel werden direkt mitgedruckt) |
