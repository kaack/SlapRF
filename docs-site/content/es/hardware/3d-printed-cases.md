---
title: Carcasas impresas en 3D
description: "Vistas previas 3D interactivas de carcasas, descargas .3mf para Bambu Studio y OrcaSlicer, y enlaces a MakerWorld para todas las placas de timer ESP32-C5 compatibles."
weight: 3
---

Selecciona tu placa `ESP32-C5` abajo para previsualizar en 3D sus carcasas de dos piezas con tapa a presión y sin soportes (`Cerrada`, `Abierta` o `Placa de impresión`), descargar archivos `.3mf` para **Bambu Studio**, **OrcaSlicer** o **PrusaSlicer**, o abrir la [Colección de carcasas ESP32-C5 de SlapRF en MakerWorld](https://makerworld.com/en/collections/42867995-slaprf-esp32-c5-cases).

{{< board-selector >}}

{{< board-only id="xiao_c5" >}}
{{< case-viewer title="XIAO ESP32-C5 · Carcasa a presión" model="models/slaprf-case-seeed-xiao-esp32c5-fpc.3mf" variants="FPC-ANT=models/slaprf-case-seeed-xiao-esp32c5-fpc.3mf|SMA-ANT=models/slaprf-case-seeed-xiao-esp32c5-sma.3mf" makerworld="https://makerworld.com/en/models/3735418-seeed-studio-xiao-esp32-c5-slim-snap-case" >}}

| Carcasa | Detalles de diseño | Enlace del modelo |
| :--- | :--- | :--- |
| Carcasa SlapRF<span class="doc-enclosure-sub">FPC&#8209;ANT · SMA&#8209;ANT</span> | Carcasa de dos piezas con tapa a presión y sin soportes:<ul class="doc-table-list"><li><strong>FPC-ANT</strong> (<code>23.8 x 44.8 x 9.7 mm</code>): aloja la antena adhesiva FPC U.FL incluida de <code>40 x 20 mm</code> en un compartimento plano bajo la placa.</li><li><strong>SMA-ANT</strong> (<code>23.8 x 46.7 x 11.35 mm</code>): añade un túnel trasero reforzado para conector pasachasis SMA hexagonal de <code>8.0 mm</code> bajo la tapa deslizante y un compartimento inferior para el coaxial.</li><li><strong>Mecánica común</strong>: palancas <code>BOOT</code>/<code>RESET</code> impresas en una pieza, ventanas LED <code>L</code>/<code>C</code>, topes de riel ciegos, ranuras de ventilación alineadas con el blindaje y nervaduras elásticas antivibración.</li></ul> | [MakerWorld #3735418](https://makerworld.com/en/models/3735418-seeed-studio-xiao-esp32-c5-slim-snap-case) |
| Archivos fuente<span class="doc-enclosure-sub">3MF y OpenSCAD</span> | Placas `.3mf` preorientadas para Bambu Studio / OrcaSlicer (`FPC-ANT` y `SMA-ANT`) y código fuente paramétrico `case.scad` en el repositorio de SlapRF. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/seeed_xiao_esp32c5) |
| Tubo Biscuit<span class="doc-enclosure-sub">Comunidad 18650</span> | Carcasa tubular todo en uno de la comunidad que aloja el XIAO ESP32-C5, la antena interna y un compartimento integrado para batería `18650` en una sola unidad. | [MakerWorld #2612343](https://makerworld.com/en/models/2612343-biscuit-diy-node-tube-case-seeed-xiao-esp32-c5) |
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
{{< case-viewer title="ESP32-C5-Zero · Carcasa a presión" model="models/slaprf-case-waveshare-esp32-c5-zero-ceramic.3mf" variants="Ceramic=models/slaprf-case-waveshare-esp32-c5-zero-ceramic.3mf|FPC-ANT=models/slaprf-case-waveshare-esp32-c5-zero-fpc.3mf|SMA-ANT=models/slaprf-case-waveshare-esp32-c5-zero-sma.3mf" makerworld="https://makerworld.com/en/models/3735549-waveshare-esp32-c5-zero-slim-snap-case" >}}

| Carcasa | Detalles de diseño | Enlace del modelo |
| :--- | :--- | :--- |
| Carcasa SlapRF<span class="doc-enclosure-sub">Ceramic · FPC&#8209;ANT · SMA&#8209;ANT</span> | Carcasa de dos piezas con tapa a presión y sin soportes:<ul class="doc-table-list"><li><strong>Ceramic</strong> (<code>21.6 x 35.0 x 7.5 mm</code>): carcasa ultradelgada para la antena cerámica integrada, con la PCB plana apoyada directamente sobre la base.</li><li><strong>FPC-ANT</strong> (<code>23.8 x 44.8 x 9.9 mm</code>): aloja una <a href="https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&amp;tag=oneeyefpv-20">antena interna adhesiva FPC IPEX-1 (U.FL) de 2.4 / 5.8 GHz</a> de hasta <code>40 x 20 mm</code> en un compartimento inferior de <code>2.4 mm</code>.</li><li><strong>SMA-ANT</strong> (<code>23.8 x 51.0 x 11.35 mm</code>): añade un túnel trasero reforzado para pasachasis SMA hexagonal de <code>8.0 mm</code> y compartimento inferior para el coaxial.</li><li><strong>Mecánica común</strong>: palancas <code>RESET</code>/<code>BOOT</code> con vástago en D separadas del conector USB-C, ventana para LED <code>RGB</code>, topes de riel ciegos y ventilación alineada con el blindaje.</li></ul> | [MakerWorld #3735549](https://makerworld.com/en/models/3735549-waveshare-esp32-c5-zero-slim-snap-case) |
| Archivos fuente<span class="doc-enclosure-sub">3MF y OpenSCAD</span> | Placas `.3mf` preorientadas para Bambu Studio / OrcaSlicer (`Ceramic`, `FPC-ANT` y `SMA-ANT`) y código fuente paramétrico `case.scad` en el repositorio de SlapRF. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_c5_zero) |
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
{{< case-viewer title="ESP32-C5-MINI-KIT · Carcasa a presión" model="models/slaprf-case-waveshare-esp32-c5-mini-kit-fpc.3mf" variants="FPC-ANT=models/slaprf-case-waveshare-esp32-c5-mini-kit-fpc.3mf|PCB-ANT=models/slaprf-case-waveshare-esp32-c5-mini-kit-pcb.3mf|SMA-ANT=models/slaprf-case-waveshare-esp32-c5-mini-kit-sma.3mf" makerworld="https://makerworld.com/en/models/3735755-waveshare-esp32-c5-mini-kit-u-slim-snap-case" >}}

| Carcasa | Detalles de diseño | Enlace del modelo |
| :--- | :--- | :--- |
| Carcasa SlapRF<span class="doc-enclosure-sub">FPC&#8209;ANT · PCB&#8209;ANT · SMA&#8209;ANT</span> | Carcasa de dos piezas con tapa a presión y sin soportes:<ul class="doc-table-list"><li><strong>FPC-ANT</strong> (<code>24.6 x 52.6 x 9.4 mm</code>): compatible con <code>ESP32-C5-MINI-KIT-U</code> y su antena adhesiva FPC incluida de <code>48 x 10 mm</code> en un compartimento inferior de <code>2.0 mm</code>.</li><li><strong>PCB-ANT</strong> (<code>24.6 x 39.1 x 7.75 mm</code>): carcasa compacta ajustada al saliente de <code>5.75 mm</code> de la antena PCB integrada sin espacio trasero ni inferior adicional.</li><li><strong>SMA-ANT</strong> (<code>24.6 x 54.5 x 11.35 mm</code>): añade un túnel trasero reforzado para pasachasis SMA hexagonal de <code>8.0 mm</code> y compartimento inferior para el coaxial.</li><li><strong>Mecánica común</strong>: tetones laterales para bordes almenados, palancas <code>RESET</code>/<code>BOOT</code> con vástago en D, ventanas LED <code>RGB</code>/<code>CHG</code>, topes de riel ciegos y ventilación alineada con el blindaje.</li></ul> | [MakerWorld #3735755](https://makerworld.com/en/models/3735755-waveshare-esp32-c5-mini-kit-u-slim-snap-case) |
| Archivos fuente<span class="doc-enclosure-sub">3MF y OpenSCAD</span> | Placas `.3mf` preorientadas para Bambu Studio / OrcaSlicer (`FPC-ANT`, `PCB-ANT` y `SMA-ANT`) y código fuente paramétrico `case.scad` en el repositorio de SlapRF. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_c5_mini_kit) |
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
{{< case-viewer title="ESP32-C5-Pico · Carcasa a presión" model="models/slaprf-case-waveshare-esp32-c5-pico-fpc.3mf" variants="FPC-ANT=models/slaprf-case-waveshare-esp32-c5-pico-fpc.3mf|SMA-ANT=models/slaprf-case-waveshare-esp32-c5-pico-sma.3mf|PCB-ANT=models/slaprf-case-waveshare-esp32-c5-pico-pcb.3mf" makerworld="https://makerworld.com/en/models/3735171-waveshare-esp32-c5-pico-c5-pico-u-slim-snap-case" >}}

| Carcasa | Detalles de diseño | Enlace del modelo |
| :--- | :--- | :--- |
| Carcasa SlapRF<span class="doc-enclosure-sub">FPC&#8209;ANT · SMA&#8209;ANT · PCB&#8209;ANT</span> | Carcasa de dos piezas con tapa a presión y sin soportes:<ul class="doc-table-list"><li><strong>FPC-ANT</strong> (<code>24.6 x 58.3 x 10.9 mm</code>): aloja la antena interna adhesiva FPC del <code>ESP32-C5-Pico-U</code> en un compartimento inferior de <code>2.0 mm</code>.</li><li><strong>SMA-ANT</strong> (<code>24.6 x 71.7 x 11.35 mm</code>): añade un túnel trasero reforzado para pasachasis SMA hexagonal de <code>8.0 mm</code> y compartimento inferior para el coaxial.</li><li><strong>PCB-ANT</strong> (<code>24.6 x 61.15 x 9.5 mm</code>): carcasa de ajuste exacto para el saliente de <code>5.85 mm</code> de la antena PCB integrada.</li><li><strong>Mecánica común</strong>: palancas <code>RESET</code>/<code>BOOT</code> impresas en una pieza, cuatro ventanas LED, topes de riel ciegos, ventilación alineada con el blindaje y nervaduras elásticas antivibración.</li></ul> | [MakerWorld #3735171](https://makerworld.com/en/models/3735171-waveshare-esp32-c5-pico-c5-pico-u-slim-snap-case) |
| Archivos fuente<span class="doc-enclosure-sub">3MF y OpenSCAD</span> | Placas `.3mf` preorientadas para Bambu Studio / OrcaSlicer (`FPC-ANT`, `SMA-ANT` y `PCB-ANT`) y código fuente paramétrico `case.scad` en el repositorio de SlapRF. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_c5_pico) |
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
{{< case-viewer title="ESP32-C5-WIFI6-KIT · Carcasa a presión" model="models/slaprf-case-waveshare-esp32-c5-wifi6-kit-sma.3mf" variants="SMA-ANT=models/slaprf-case-waveshare-esp32-c5-wifi6-kit-sma.3mf|FPC-ANT=models/slaprf-case-waveshare-esp32-c5-wifi6-kit-fpc.3mf|PCB-ANT=models/slaprf-case-waveshare-esp32-c5-wifi6-kit-pcb.3mf" makerworld="https://makerworld.com/en/models/3736027-waveshare-esp32-c5-wifi6-kit-slim-sma-snap-case" >}}

| Carcasa | Detalles de diseño | Enlace del modelo |
| :--- | :--- | :--- |
| Carcasa SlapRF<span class="doc-enclosure-sub">SMA&#8209;ANT · FPC&#8209;ANT · PCB&#8209;ANT</span> | Carcasa de dos piezas con tapa a presión y sin soportes:<ul class="doc-table-list"><li><strong>SMA-ANT</strong> (<code>29.0 x 79.0 x 11.35 mm</code>): aloja el latiguillo de la antena de látigo <code>-U</code> en un túnel interno para pasachasis SMA hexagonal de <code>8.0 mm</code> bajo la tapa deslizante.</li><li><strong>FPC-ANT</strong> (<code>29.0 x 67.6 x 10.8 mm</code>): incluye un compartimento inferior de <code>2.0 mm</code> y paso trasero para el coaxial de una antena interna adhesiva FPC <code>U.FL</code>.</li><li><strong>PCB-ANT</strong> (<code>29.0 x 65.1 x 9.2 mm</code>): carcasa delgada de ajuste exacto para placas <code>WROOM-1</code> con antena PCB integrada sin espacio trasero ni inferior adicional.</li><li><strong>Mecánica común</strong>: doble abertura USB-C, palancas <code>RST</code>/<code>BOOT</code>, ventanas LED <code>RGB</code>/<code>PWR</code>/<code>CHG</code>, topes de riel ciegos y ventilación alineada con el blindaje.</li></ul> | [MakerWorld #3736027](https://makerworld.com/en/models/3736027-waveshare-esp32-c5-wifi6-kit-slim-sma-snap-case) |
| Archivos fuente<span class="doc-enclosure-sub">3MF y OpenSCAD</span> | Placas `.3mf` preorientadas para Bambu Studio / OrcaSlicer (`SMA-ANT`, `FPC-ANT` y `PCB-ANT`) y un único archivo personalizable `case.scad` en el repositorio de SlapRF. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_c5_wifi6_kit) |
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
{{< case-viewer title="ESP32-P4-NANO-WIFI6-DB · Carcasa a presión" model="models/slaprf-case-waveshare-esp32-p4-nano-wifi6-db-fpc.3mf" variants="FPC-ANT=models/slaprf-case-waveshare-esp32-p4-nano-wifi6-db-fpc.3mf|SMA-ANT=models/slaprf-case-waveshare-esp32-p4-nano-wifi6-db-sma.3mf" >}}

| Carcasa | Detalles de diseño | Enlace del modelo |
| :--- | :--- | :--- |
| Carcasa SlapRF<span class="doc-enclosure-sub">FPC&#8209;ANT · SMA&#8209;ANT</span> | Carcasa simétrica de dos piezas con tapa a presión y sin soportes (compatible con `KIT-B` con el `PoE Module (C)` instalado):<ul class="doc-table-list"><li><strong>FPC-ANT</strong> (<code>63.05 x 55.40 x 21.29 mm</code>): las paredes laterales dobles huecas y simétricas alojan la antena FPC de doble banda <code>IPEX-4</code> de <code>47 x 10 mm</code> incluida en cualquiera de los dos lados detrás de los rieles internos.</li><li><strong>SMA-ANT</strong> (<code>60.45 x 56.45 x 21.29 mm</code>): mantiene la cuna lateral de doble pared hueca y añade un túnel interno hexagonal antigiro de <code>8.18 mm</code> para pasachasis SMA / RP-SMA alineado entre los conectores MIPI <code>LCD</code> y <code>CAM</code> frente al módulo <code>PoE Module (C)</code>.</li><li><strong>Mecánica común</strong>: bisel trasero inclinable para <code>USB-C</code> y cuna frontal encajable de doble pared hueca (abertura frontal superior para <code>RJ45 de 100 Mbps</code> y ranura vertical en U para <code>USB-A</code> cerrada a ras por la tapa deslizante, repisas inferiores continuas y cuñas frontales a presión), pestañas verticales inferiores <code>BOOT</code>/<code>RESET</code> impresas en una pieza, pestaña trasera de cierre, ventana para LED rojo de encendido, topes de riel ciegos y ventilación para <code>ESP32-P4</code>.</li></ul> | [FPC `.3mf`](/docs/models/slaprf-case-waveshare-esp32-p4-nano-wifi6-db-fpc.3mf) · [SMA `.3mf`](/docs/models/slaprf-case-waveshare-esp32-p4-nano-wifi6-db-sma.3mf) |
| Archivos fuente<span class="doc-enclosure-sub">3MF y OpenSCAD</span> | Placas `.3mf` preorientadas para Bambu Studio / OrcaSlicer (`FPC-ANT` y `SMA-ANT`) y código fuente paramétrico `case.scad` en el repositorio de SlapRF. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_p4_nano_wifi6_db) |
{{< /board-only >}}

## Ajustes del laminador

| Parámetro | Valor recomendado |
| :--- | :--- |
| Material | `PETG` (recomendado para sol y calor en exteriores) o `PLA` |
| Altura de capa | `0.20 mm` (boquilla de `0.4 mm`) |
| Soportes | Desactivados (`0` soportes; la base y la tapa ya vienen orientadas planas sobre la cama) |
| Ajuste de placa | Placa sin soldar y sin tiras de pines (las palancas `BOOT` y `RESET` se imprimen en el sitio) |
