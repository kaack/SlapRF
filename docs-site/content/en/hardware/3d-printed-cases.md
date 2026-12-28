---
title: 3D Printed Cases
description: "Interactive 3D enclosure previews, Bambu Studio and OrcaSlicer .3mf downloads, and MakerWorld links for all supported ESP32-C5 gate timer boards."
weight: 3
aliases:
  - /hardware/3d-prints/
---

Select your `ESP32-C5` board below to preview its supportless two-part snap-lid cases in 3D (`Closed`, `Open`, or `Print Plate`), download `.3mf` files for **Bambu Studio**, **OrcaSlicer**, or **PrusaSlicer**, or open the [SlapRF ESP32-C5 Cases Collection on MakerWorld](https://makerworld.com/en/collections/42867995-slaprf-esp32-c5-cases).

{{< board-selector >}}

{{< board-only id="xiao_c5" >}}
{{< case-viewer title="XIAO ESP32-C5 · Snap Case" model="models/slaprf-case-seeed-xiao-esp32c5-fpc.3mf" variants="FPC-ANT=models/slaprf-case-seeed-xiao-esp32c5-fpc.3mf|SMA-ANT=models/slaprf-case-seeed-xiao-esp32c5-sma.3mf" makerworld="https://makerworld.com/en/models/3735418-seeed-studio-xiao-esp32-c5-slim-snap-case" >}}

| Enclosure | Design Highlights | Model Link |
| :--- | :--- | :--- |
| SlapRF Case<span class="doc-enclosure-sub">FPC&#8209;ANT · SMA&#8209;ANT</span> | Supportless two-part snap-lid enclosure:<ul class="doc-table-list"><li><strong>FPC-ANT</strong> (<code>23.8 x 44.8 x 9.7 mm</code>): houses the included <code>40 x 20 mm</code> U.FL FPC sticker antenna in a flat under-board bay.</li><li><strong>SMA-ANT</strong> (<code>23.8 x 46.7 x 11.35 mm</code>): adds a reinforced rear <code>8.0 mm</code> hex SMA bulkhead tunnel below the sliding lid plus an under-board coax bay.</li><li><strong>Shared mechanics</strong>: print-in-place <code>BOOT</code>/<code>RESET</code> levers, <code>L</code>/<code>C</code> LED windows, blind rail stops, shield-aligned vents, and anti-rattle spring ribs.</li></ul> | [MakerWorld #3735418](https://makerworld.com/en/models/3735418-seeed-studio-xiao-esp32-c5-slim-snap-case) |
| Source Files<span class="doc-enclosure-sub">3MF &amp; OpenSCAD</span> | Pre-oriented Bambu Studio / OrcaSlicer `.3mf` plates (`FPC-ANT` and `SMA-ANT`) and parametric `case.scad` source in the SlapRF repository. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/seeed_xiao_esp32c5) |
| Biscuit Tube<span class="doc-enclosure-sub">18650 Community</span> | Community all-in-one tube enclosure that houses the XIAO ESP32-C5, internal antenna, and an integrated `18650` battery compartment in one unit. | [MakerWorld #2612343](https://makerworld.com/en/models/2612343-biscuit-diy-node-tube-case-seeed-xiao-esp32-c5) |
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
{{< case-viewer title="ESP32-C5-Zero · Snap Case" model="models/slaprf-case-waveshare-esp32-c5-zero-ceramic.3mf" variants="Ceramic=models/slaprf-case-waveshare-esp32-c5-zero-ceramic.3mf|FPC-ANT=models/slaprf-case-waveshare-esp32-c5-zero-fpc.3mf|SMA-ANT=models/slaprf-case-waveshare-esp32-c5-zero-sma.3mf" makerworld="https://makerworld.com/en/models/3735549-waveshare-esp32-c5-zero-slim-snap-case" >}}

| Enclosure | Design Highlights | Model Link |
| :--- | :--- | :--- |
| SlapRF Case<span class="doc-enclosure-sub">Ceramic · FPC&#8209;ANT · SMA&#8209;ANT</span> | Supportless two-part snap-lid enclosure:<ul class="doc-table-list"><li><strong>Ceramic</strong> (<code>21.6 x 35.0 x 7.5 mm</code>): ultra-slim shell for the onboard ceramic antenna with the flat PCB resting directly on the floor.</li><li><strong>FPC-ANT</strong> (<code>23.8 x 44.8 x 9.9 mm</code>): houses an internal <a href="https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&amp;tag=oneeyefpv-20">2.4 / 5.8 GHz IPEX-1 (U.FL) FPC sticker antenna</a> up to <code>40 x 20 mm</code> in a <code>2.4 mm</code> under-board bay.</li><li><strong>SMA-ANT</strong> (<code>23.8 x 51.0 x 11.35 mm</code>): adds a reinforced rear <code>8.0 mm</code> hex SMA bulkhead tunnel and under-board coax bay.</li><li><strong>Shared mechanics</strong>: D-post <code>RESET</code>/<code>BOOT</code> levers clear of the USB-C shell, <code>RGB</code> LED window, blind rail stops, and shield-aligned vents.</li></ul> | [MakerWorld #3735549](https://makerworld.com/en/models/3735549-waveshare-esp32-c5-zero-slim-snap-case) |
| Source Files<span class="doc-enclosure-sub">3MF &amp; OpenSCAD</span> | Pre-oriented Bambu Studio / OrcaSlicer `.3mf` plates (`Ceramic`, `FPC-ANT`, and `SMA-ANT`) and parametric `case.scad` source in the SlapRF repository. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_c5_zero) |
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
{{< case-viewer title="ESP32-C5-MINI-KIT · Snap Case" model="models/slaprf-case-waveshare-esp32-c5-mini-kit-fpc.3mf" variants="FPC-ANT=models/slaprf-case-waveshare-esp32-c5-mini-kit-fpc.3mf|PCB-ANT=models/slaprf-case-waveshare-esp32-c5-mini-kit-pcb.3mf|SMA-ANT=models/slaprf-case-waveshare-esp32-c5-mini-kit-sma.3mf" makerworld="https://makerworld.com/en/models/3735755-waveshare-esp32-c5-mini-kit-u-slim-snap-case" >}}

| Enclosure | Design Highlights | Model Link |
| :--- | :--- | :--- |
| SlapRF Case<span class="doc-enclosure-sub">FPC&#8209;ANT · PCB&#8209;ANT · SMA&#8209;ANT</span> | Supportless two-part snap-lid enclosure:<ul class="doc-table-list"><li><strong>FPC-ANT</strong> (<code>24.6 x 52.6 x 9.4 mm</code>): fits <code>ESP32-C5-MINI-KIT-U</code> with its included <code>48 x 10 mm</code> FPC sticker antenna in a <code>2.0 mm</code> under-board bay.</li><li><strong>PCB-ANT</strong> (<code>24.6 x 39.1 x 7.75 mm</code>): compact shell sized to the <code>5.75 mm</code> onboard PCB antenna overhang with zero extra rear or under-board space.</li><li><strong>SMA-ANT</strong> (<code>24.6 x 54.5 x 11.35 mm</code>): adds a reinforced rear <code>8.0 mm</code> hex SMA bulkhead tunnel and under-board coax bay.</li><li><strong>Shared mechanics</strong>: castellated side-wall indexing pegs, D-post <code>RESET</code>/<code>BOOT</code> levers, <code>RGB</code>/<code>CHG</code> LED windows, blind rail stops, and shield-aligned vents.</li></ul> | [MakerWorld #3735755](https://makerworld.com/en/models/3735755-waveshare-esp32-c5-mini-kit-u-slim-snap-case) |
| Source Files<span class="doc-enclosure-sub">3MF &amp; OpenSCAD</span> | Pre-oriented Bambu Studio / OrcaSlicer `.3mf` plates (`FPC-ANT`, `PCB-ANT`, and `SMA-ANT`) and parametric `case.scad` source in the SlapRF repository. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_c5_mini_kit) |
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
{{< case-viewer title="ESP32-C5-Pico · Snap Case" model="models/slaprf-case-waveshare-esp32-c5-pico-fpc.3mf" variants="FPC-ANT=models/slaprf-case-waveshare-esp32-c5-pico-fpc.3mf|SMA-ANT=models/slaprf-case-waveshare-esp32-c5-pico-sma.3mf|PCB-ANT=models/slaprf-case-waveshare-esp32-c5-pico-pcb.3mf" makerworld="https://makerworld.com/en/models/3735171-waveshare-esp32-c5-pico-c5-pico-u-slim-snap-case" >}}

| Enclosure | Design Highlights | Model Link |
| :--- | :--- | :--- |
| SlapRF Case<span class="doc-enclosure-sub">FPC&#8209;ANT · SMA&#8209;ANT · PCB&#8209;ANT</span> | Supportless two-part snap-lid enclosure:<ul class="doc-table-list"><li><strong>FPC-ANT</strong> (<code>24.6 x 58.3 x 10.9 mm</code>): houses the <code>ESP32-C5-Pico-U</code> internal FPC sticker antenna in a <code>2.0 mm</code> under-board bay.</li><li><strong>SMA-ANT</strong> (<code>24.6 x 71.7 x 11.35 mm</code>): adds a reinforced rear <code>8.0 mm</code> hex SMA bulkhead tunnel and under-board coax bay.</li><li><strong>PCB-ANT</strong> (<code>24.6 x 61.15 x 9.5 mm</code>): exact-fit shell for the <code>5.85 mm</code> onboard PCB antenna overhang.</li><li><strong>Shared mechanics</strong>: print-in-place <code>RESET</code>/<code>BOOT</code> levers, four LED windows, blind rail stops, shield-aligned vents, and anti-rattle spring ribs.</li></ul> | [MakerWorld #3735171](https://makerworld.com/en/models/3735171-waveshare-esp32-c5-pico-c5-pico-u-slim-snap-case) |
| Source Files<span class="doc-enclosure-sub">3MF &amp; OpenSCAD</span> | Pre-oriented Bambu Studio / OrcaSlicer `.3mf` plates (`FPC-ANT`, `SMA-ANT`, and `PCB-ANT`) and parametric `case.scad` source in the SlapRF repository. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_c5_pico) |
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
{{< case-viewer title="ESP32-C5-WIFI6-KIT · Snap Case" model="models/slaprf-case-waveshare-esp32-c5-wifi6-kit-sma.3mf" variants="SMA-ANT=models/slaprf-case-waveshare-esp32-c5-wifi6-kit-sma.3mf|FPC-ANT=models/slaprf-case-waveshare-esp32-c5-wifi6-kit-fpc.3mf|PCB-ANT=models/slaprf-case-waveshare-esp32-c5-wifi6-kit-pcb.3mf" makerworld="https://makerworld.com/en/models/3736027-waveshare-esp32-c5-wifi6-kit-slim-sma-snap-case" >}}

| Enclosure | Design Highlights | Model Link |
| :--- | :--- | :--- |
| SlapRF Case<span class="doc-enclosure-sub">SMA&#8209;ANT · FPC&#8209;ANT · PCB&#8209;ANT</span> | Supportless two-part snap-lid enclosure:<ul class="doc-table-list"><li><strong>SMA-ANT</strong> (<code>29.0 x 79.0 x 11.35 mm</code>): houses the <code>-U</code> whip antenna pigtail in an internal <code>8.0 mm</code> hex SMA bulkhead tunnel below the sliding lid.</li><li><strong>FPC-ANT</strong> (<code>29.0 x 67.6 x 10.8 mm</code>): includes a <code>2.0 mm</code> under-board bay and rear coax loop gap for an internal <code>U.FL</code> FPC sticker antenna.</li><li><strong>PCB-ANT</strong> (<code>29.0 x 65.1 x 9.2 mm</code>): slim exact-fit shell for <code>WROOM-1</code> onboard PCB antenna boards with zero extra rear or under-board space.</li><li><strong>Shared mechanics</strong>: dual USB-C openings, <code>RST</code>/<code>BOOT</code> levers, <code>RGB</code>/<code>PWR</code>/<code>CHG</code> LED windows, blind rail stops, and shield-aligned vents.</li></ul> | [MakerWorld #3736027](https://makerworld.com/en/models/3736027-waveshare-esp32-c5-wifi6-kit-slim-sma-snap-case) |
| Source Files<span class="doc-enclosure-sub">3MF &amp; OpenSCAD</span> | Pre-oriented Bambu Studio / OrcaSlicer `.3mf` plates (`SMA-ANT`, `FPC-ANT`, and `PCB-ANT`) and single customizable `case.scad` source in the SlapRF repository. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_c5_wifi6_kit) |
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
{{< case-viewer title="ESP32-P4-NANO-WIFI6-DB · Snap Case" model="models/slaprf-case-waveshare-esp32-p4-nano-wifi6-db-fpc.3mf" variants="FPC-ANT=models/slaprf-case-waveshare-esp32-p4-nano-wifi6-db-fpc.3mf|SMA-ANT=models/slaprf-case-waveshare-esp32-p4-nano-wifi6-db-sma.3mf" >}}

| Enclosure | Design Highlights | Model Link |
| :--- | :--- | :--- |
| SlapRF Case<span class="doc-enclosure-sub">FPC&#8209;ANT · SMA&#8209;ANT</span> | Supportless two-part symmetric snap-lid enclosure (fits `KIT-B` with `PoE Module (C)` installed):<ul class="doc-table-list"><li><strong>FPC-ANT</strong> (<code>63.05 x 55.40 x 21.29 mm</code>): symmetric hollow double side walls house the included <code>47 x 10 mm</code> <code>IPEX-4</code> dual-band FPC antenna on either side behind uniform-height inner cradle rails.</li><li><strong>SMA-ANT</strong> (<code>60.45 x 56.45 x 21.29 mm</code>): keeps the hollow double-wall side cradle and adds an internal pointy-bottom <code>8.18 mm</code> anti-spin hex SMA / RP-SMA bulkhead tunnel aligned between the <code>LCD</code> and <code>CAM</code> MIPI connectors opposite the <code>PoE Module (C)</code> hat.</li><li><strong>Shared mechanics</strong>: tilt-in rear <code>USB-C</code> bezel + front snap-down hollow double-wall cradle (open-top front <code>100 Mbps RJ45</code> + vertical <code>USB-A</code> U-slot roofed flush by the sliding lid, continuous full-length bottom ledges, and front corner snap wedges), print-in-place vertical bottom-edge <code>BOOT</code>/<code>RESET</code> push tabs, centered rear lid snap detent tab, red power LED window, blind rail stops, and <code>ESP32-P4</code> vents.</li></ul> | [FPC `.3mf`](/docs/models/slaprf-case-waveshare-esp32-p4-nano-wifi6-db-fpc.3mf) · [SMA `.3mf`](/docs/models/slaprf-case-waveshare-esp32-p4-nano-wifi6-db-sma.3mf) |
| Source Files<span class="doc-enclosure-sub">3MF &amp; OpenSCAD</span> | Pre-oriented Bambu Studio / OrcaSlicer `.3mf` plates (`FPC-ANT` and `SMA-ANT`) and parametric `case.scad` source in the SlapRF repository. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_p4_nano_wifi6_db) |
{{< /board-only >}}

## Slicer Settings

| Setting | Recommended Value |
| :--- | :--- |
| Material | `PETG` (recommended for outdoor sun and heat) or `PLA` |
| Layer Height | `0.20 mm` (`0.4 mm` nozzle) |
| Supports | Disabled (`0` supports; base and lid are pre-oriented flat on the plate) |
| Board Fit | Unsoldered board without pin headers (`BOOT` and `RESET` levers print in place) |
