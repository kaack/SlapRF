---
title: Boîtiers imprimés en 3D
description: "Aperçus 3D interactifs des boîtiers, téléchargements .3mf pour Bambu Studio et OrcaSlicer, et liens MakerWorld pour toutes les cartes timer ESP32-C5 compatibles."
weight: 3
---

Sélectionnez votre carte `ESP32-C5` ci-dessous pour prévisualiser en 3D ses boîtiers clipsables en deux pièces sans supports (`Fermé`, `Ouvert` ou `Plateau d'impression`), télécharger les fichiers `.3mf` pour **Bambu Studio**, **OrcaSlicer** ou **PrusaSlicer**, ou ouvrir la [Collection de boîtiers ESP32-C5 SlapRF sur MakerWorld](https://makerworld.com/en/collections/42867995-slaprf-esp32-c5-cases).

{{< board-selector >}}

{{< board-only id="xiao_c5" >}}
{{< case-viewer title="XIAO ESP32-C5 · Boîtier clipsable" model="models/slaprf-case-seeed-xiao-esp32c5-fpc.3mf" variants="FPC-ANT=models/slaprf-case-seeed-xiao-esp32c5-fpc.3mf|SMA-ANT=models/slaprf-case-seeed-xiao-esp32c5-sma.3mf" makerworld="https://makerworld.com/en/models/3735418-seeed-studio-xiao-esp32-c5-slim-snap-case" >}}

| Boîtier | Points clés de conception | Lien du modèle |
| :--- | :--- | :--- |
| Boîtier SlapRF<span class="doc-enclosure-sub">FPC&#8209;ANT · SMA&#8209;ANT</span> | Boîtier en deux pièces à couvercle coulissant, sans supports :<ul class="doc-table-list"><li><strong>FPC-ANT</strong> (<code>23.8 x 44.8 x 9.7 mm</code>) : loge l'antenne autocollante FPC U.FL de <code>40 x 20 mm</code> fournie dans un logement plat sous la carte.</li><li><strong>SMA-ANT</strong> (<code>23.8 x 46.7 x 11.35 mm</code>) : ajoute un tunnel arrière renforcé pour embase SMA hexagonale de <code>8.0 mm</code> sous le couvercle coulissant ainsi qu'un logement coaxial sous la carte.</li><li><strong>Mécanique commune</strong> : leviers <code>BOOT</code>/<code>RESET</code> imprimés sur place, fenêtres LED <code>L</code>/<code>C</code>, butées de rail aveugles, aérations alignées sur le blindage et nervures élastiques anti-jeu.</li></ul> | [MakerWorld #3735418](https://makerworld.com/en/models/3735418-seeed-studio-xiao-esp32-c5-slim-snap-case) |
| Fichiers sources<span class="doc-enclosure-sub">3MF &amp; OpenSCAD</span> | Plateaux `.3mf` préorientés pour Bambu Studio / OrcaSlicer (`FPC-ANT` et `SMA-ANT`) et source paramétrique `case.scad` dans le dépôt SlapRF. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/seeed_xiao_esp32c5) |
| Tube Biscuit<span class="doc-enclosure-sub">Communauté 18650</span> | Boîtier tubulaire tout-en-un de la communauté qui réunit le XIAO ESP32-C5, l'antenne interne et un compartiment batterie `18650` intégré. | [MakerWorld #2612343](https://makerworld.com/en/models/2612343-biscuit-diy-node-tube-case-seeed-xiao-esp32-c5) |
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
{{< case-viewer title="ESP32-C5-Zero · Boîtier clipsable" model="models/slaprf-case-waveshare-esp32-c5-zero-ceramic.3mf" variants="Ceramic=models/slaprf-case-waveshare-esp32-c5-zero-ceramic.3mf|FPC-ANT=models/slaprf-case-waveshare-esp32-c5-zero-fpc.3mf|SMA-ANT=models/slaprf-case-waveshare-esp32-c5-zero-sma.3mf" makerworld="https://makerworld.com/en/models/3735549-waveshare-esp32-c5-zero-slim-snap-case" >}}

| Boîtier | Points clés de conception | Lien du modèle |
| :--- | :--- | :--- |
| Boîtier SlapRF<span class="doc-enclosure-sub">Ceramic · FPC&#8209;ANT · SMA&#8209;ANT</span> | Boîtier en deux pièces à couvercle coulissant, sans supports :<ul class="doc-table-list"><li><strong>Ceramic</strong> (<code>21.6 x 35.0 x 7.5 mm</code>) : coque ultra-plate pour l'antenne céramique intégrée, avec le PCB posé à plat directement sur le fond.</li><li><strong>FPC-ANT</strong> (<code>23.8 x 44.8 x 9.9 mm</code>) : loge une <a href="https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&amp;tag=oneeyefpv-20">antenne interne autocollante FPC IPEX-1 (U.FL) 2.4 / 5.8 GHz</a> jusqu'à <code>40 x 20 mm</code> dans un logement inférieur de <code>2.4 mm</code>.</li><li><strong>SMA-ANT</strong> (<code>23.8 x 51.0 x 11.35 mm</code>) : ajoute un tunnel arrière renforcé pour embase SMA hexagonale de <code>8.0 mm</code> et un logement coaxial sous la carte.</li><li><strong>Mécanique commune</strong> : leviers <code>RESET</code>/<code>BOOT</code> à tige en D dégagés de la prise USB-C, fenêtre LED <code>RGB</code>, butées de rail aveugles et aérations alignées sur le blindage.</li></ul> | [MakerWorld #3735549](https://makerworld.com/en/models/3735549-waveshare-esp32-c5-zero-slim-snap-case) |
| Fichiers sources<span class="doc-enclosure-sub">3MF &amp; OpenSCAD</span> | Plateaux `.3mf` préorientés pour Bambu Studio / OrcaSlicer (`Ceramic`, `FPC-ANT` et `SMA-ANT`) et source paramétrique `case.scad` dans le dépôt SlapRF. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_c5_zero) |
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
{{< case-viewer title="ESP32-C5-MINI-KIT · Boîtier clipsable" model="models/slaprf-case-waveshare-esp32-c5-mini-kit-fpc.3mf" variants="FPC-ANT=models/slaprf-case-waveshare-esp32-c5-mini-kit-fpc.3mf|PCB-ANT=models/slaprf-case-waveshare-esp32-c5-mini-kit-pcb.3mf|SMA-ANT=models/slaprf-case-waveshare-esp32-c5-mini-kit-sma.3mf" makerworld="https://makerworld.com/en/models/3735755-waveshare-esp32-c5-mini-kit-u-slim-snap-case" >}}

| Boîtier | Points clés de conception | Lien du modèle |
| :--- | :--- | :--- |
| Boîtier SlapRF<span class="doc-enclosure-sub">FPC&#8209;ANT · PCB&#8209;ANT · SMA&#8209;ANT</span> | Boîtier en deux pièces à couvercle coulissant, sans supports :<ul class="doc-table-list"><li><strong>FPC-ANT</strong> (<code>24.6 x 52.6 x 9.4 mm</code>) : accueille l'<code>ESP32-C5-MINI-KIT-U</code> et son antenne autocollante FPC de <code>48 x 10 mm</code> fournie dans un logement inférieur de <code>2.0 mm</code>.</li><li><strong>PCB-ANT</strong> (<code>24.6 x 39.1 x 7.75 mm</code>) : coque compacte ajustée au porte-à-faux de <code>5.75 mm</code> de l'antenne PCB intégrée sans volume inutile à l'arrière ni sous la carte.</li><li><strong>SMA-ANT</strong> (<code>24.6 x 54.5 x 11.35 mm</code>) : ajoute un tunnel arrière renforcé pour embase SMA hexagonale de <code>8.0 mm</code> et un logement coaxial sous la carte.</li><li><strong>Mécanique commune</strong> : ergots latéraux d'indexation sur bords crénelés, leviers <code>RESET</code>/<code>BOOT</code> à tige en D, fenêtres LED <code>RGB</code>/<code>CHG</code>, butées de rail aveugles et aérations alignées sur le blindage.</li></ul> | [MakerWorld #3735755](https://makerworld.com/en/models/3735755-waveshare-esp32-c5-mini-kit-u-slim-snap-case) |
| Fichiers sources<span class="doc-enclosure-sub">3MF &amp; OpenSCAD</span> | Plateaux `.3mf` préorientés pour Bambu Studio / OrcaSlicer (`FPC-ANT`, `PCB-ANT` et `SMA-ANT`) et source paramétrique `case.scad` dans le dépôt SlapRF. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_c5_mini_kit) |
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
{{< case-viewer title="ESP32-C5-Pico · Boîtier clipsable" model="models/slaprf-case-waveshare-esp32-c5-pico-fpc.3mf" variants="FPC-ANT=models/slaprf-case-waveshare-esp32-c5-pico-fpc.3mf|SMA-ANT=models/slaprf-case-waveshare-esp32-c5-pico-sma.3mf|PCB-ANT=models/slaprf-case-waveshare-esp32-c5-pico-pcb.3mf" makerworld="https://makerworld.com/en/models/3735171-waveshare-esp32-c5-pico-c5-pico-u-slim-snap-case" >}}

| Boîtier | Points clés de conception | Lien du modèle |
| :--- | :--- | :--- |
| Boîtier SlapRF<span class="doc-enclosure-sub">FPC&#8209;ANT · SMA&#8209;ANT · PCB&#8209;ANT</span> | Boîtier en deux pièces à couvercle coulissant, sans supports :<ul class="doc-table-list"><li><strong>FPC-ANT</strong> (<code>24.6 x 58.3 x 10.9 mm</code>) : loge l'antenne interne autocollante FPC de l'<code>ESP32-C5-Pico-U</code> dans un logement inférieur de <code>2.0 mm</code>.</li><li><strong>SMA-ANT</strong> (<code>24.6 x 71.7 x 11.35 mm</code>) : ajoute un tunnel arrière renforcé pour embase SMA hexagonale de <code>8.0 mm</code> et un logement coaxial sous la carte.</li><li><strong>PCB-ANT</strong> (<code>24.6 x 61.15 x 9.5 mm</code>) : coque ajustée au porte-à-faux de <code>5.85 mm</code> de l'antenne PCB intégrée.</li><li><strong>Mécanique commune</strong> : leviers <code>RESET</code>/<code>BOOT</code> imprimés sur place, quatre fenêtres LED, butées de rail aveugles, aérations alignées sur le blindage et nervures élastiques anti-jeu.</li></ul> | [MakerWorld #3735171](https://makerworld.com/en/models/3735171-waveshare-esp32-c5-pico-c5-pico-u-slim-snap-case) |
| Fichiers sources<span class="doc-enclosure-sub">3MF &amp; OpenSCAD</span> | Plateaux `.3mf` préorientés pour Bambu Studio / OrcaSlicer (`FPC-ANT`, `SMA-ANT` et `PCB-ANT`) et source paramétrique `case.scad` dans le dépôt SlapRF. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_c5_pico) |
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
{{< case-viewer title="ESP32-C5-WIFI6-KIT · Boîtier clipsable" model="models/slaprf-case-waveshare-esp32-c5-wifi6-kit-sma.3mf" variants="SMA-ANT=models/slaprf-case-waveshare-esp32-c5-wifi6-kit-sma.3mf|FPC-ANT=models/slaprf-case-waveshare-esp32-c5-wifi6-kit-fpc.3mf|PCB-ANT=models/slaprf-case-waveshare-esp32-c5-wifi6-kit-pcb.3mf" makerworld="https://makerworld.com/en/models/3736027-waveshare-esp32-c5-wifi6-kit-slim-sma-snap-case" >}}

| Boîtier | Points clés de conception | Lien du modèle |
| :--- | :--- | :--- |
| Boîtier SlapRF<span class="doc-enclosure-sub">SMA&#8209;ANT · FPC&#8209;ANT · PCB&#8209;ANT</span> | Boîtier en deux pièces à couvercle coulissant, sans supports :<ul class="doc-table-list"><li><strong>SMA-ANT</strong> (<code>29.0 x 79.0 x 11.35 mm</code>) : loge la rallonge coaxiale de l'antenne fouet <code>-U</code> dans un tunnel interne pour embase SMA hexagonale de <code>8.0 mm</code> sous le couvercle coulissant.</li><li><strong>FPC-ANT</strong> (<code>29.0 x 67.6 x 10.8 mm</code>) : intègre un logement inférieur de <code>2.0 mm</code> et un passage arrière pour la boucle coaxiale d'une antenne interne autocollante FPC <code>U.FL</code>.</li><li><strong>PCB-ANT</strong> (<code>29.0 x 65.1 x 9.2 mm</code>) : coque fine ajustée aux cartes <code>WROOM-1</code> à antenne PCB intégrée sans volume supplémentaire à l'arrière ni sous la carte.</li><li><strong>Mécanique commune</strong> : double ouverture USB-C, leviers <code>RST</code>/<code>BOOT</code>, fenêtres LED <code>RGB</code>/<code>PWR</code>/<code>CHG</code>, butées de rail aveugles et aérations alignées sur le blindage.</li></ul> | [MakerWorld #3736027](https://makerworld.com/en/models/3736027-waveshare-esp32-c5-wifi6-kit-slim-sma-snap-case) |
| Fichiers sources<span class="doc-enclosure-sub">3MF &amp; OpenSCAD</span> | Plateaux `.3mf` préorientés pour Bambu Studio / OrcaSlicer (`SMA-ANT`, `FPC-ANT` et `PCB-ANT`) et source unique personnalisable `case.scad` dans le dépôt SlapRF. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_c5_wifi6_kit) |
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
{{< case-viewer title="ESP32-P4-NANO-WIFI6-DB · Boîtier clipsable" model="models/slaprf-case-waveshare-esp32-p4-nano-wifi6-db-fpc.3mf" variants="FPC-ANT=models/slaprf-case-waveshare-esp32-p4-nano-wifi6-db-fpc.3mf|SMA-ANT=models/slaprf-case-waveshare-esp32-p4-nano-wifi6-db-sma.3mf" >}}

| Boîtier | Points clés de conception | Lien du modèle |
| :--- | :--- | :--- |
| Boîtier SlapRF<span class="doc-enclosure-sub">FPC&#8209;ANT · SMA&#8209;ANT</span> | Boîtier symétrique en deux pièces à couvercle coulissant, sans supports (compatible `KIT-B` avec `PoE Module (C)` installé) :<ul class="doc-table-list"><li><strong>FPC-ANT</strong> (<code>63.05 x 55.40 x 21.29 mm</code>) : les doubles parois latérales creuses symétriques logent l'antenne FPC bi-bande <code>IPEX-4</code> de <code>47 x 10 mm</code> fournie d'un côté ou de l'autre derrière les rails internes.</li><li><strong>SMA-ANT</strong> (<code>60.45 x 56.45 x 21.29 mm</code>) : conserve le berceau latéral à double paroi creuse et ajoute un tunnel interne hexagonal anti-rotation de <code>8.18 mm</code> pour embase SMA / RP-SMA aligné entre les connecteurs MIPI <code>LCD</code> et <code>CAM</code> face au module <code>PoE Module (C)</code>.</li><li><strong>Mécanique commune</strong> : cadre arrière incliné pour <code>USB-C</code> + berceau avant clipsable à double paroi creuse (ouverture supérieure avant pour <code>RJ45 100 Mbps</code> + encoche verticale en U pour <code>USB-A</code> fermée à fleur par le couvercle coulissant, rebords inférieurs continus et ergots avant clipsables), languettes verticales inférieures <code>BOOT</code>/<code>RESET</code> imprimées sur place, cran arrière central du couvercle, fenêtre pour LED rouge d'alimentation, butées de rail aveugles et aérations <code>ESP32-P4</code>.</li></ul> | [FPC `.3mf`](/docs/models/slaprf-case-waveshare-esp32-p4-nano-wifi6-db-fpc.3mf) · [SMA `.3mf`](/docs/models/slaprf-case-waveshare-esp32-p4-nano-wifi6-db-sma.3mf) |
| Fichiers sources<span class="doc-enclosure-sub">3MF &amp; OpenSCAD</span> | Plateaux `.3mf` préorientés pour Bambu Studio / OrcaSlicer (`FPC-ANT` et `SMA-ANT`) et source paramétrique `case.scad` dans le dépôt SlapRF. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_p4_nano_wifi6_db) |
{{< /board-only >}}

## Réglages du trancheur

| Paramètre | Valeur recommandée |
| :--- | :--- |
| Matériau | `PETG` (recommandé en extérieur face au soleil et à la chaleur) ou `PLA` |
| Hauteur de couche | `0.20 mm` (buse `0.4 mm`) |
| Supports | Désactivés (`0` support ; la base et le couvercle sont préorientés à plat sur le plateau) |
| Montage de la carte | Carte non soudée sans broches (les leviers `BOOT` et `RESET` sont imprimés sur place) |
