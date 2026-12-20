# SlapRF 3D-Printed Cases

Slim, supportless two-part cases (base + sliding lid) for the boards that SlapRF supports. Every
case uses the same design language: a drop-in PCB cradle, a drop-and-slide lid with a snap
detent, print-in-place button levers, LED windows, and a flush USB-C opening.

Browse real print photos and download published `.3mf` plates on MakerWorld in the **[SlapRF ESP32-C5 Cases Collection](https://makerworld.com/en/collections/42867995-slaprf-esp32-c5-cases)**.

| Board | Variants | Size (W x L x H) | Files | MakerWorld |
|---|---|---|---|---|
| Waveshare ESP32-C5-Pico | `FPC-ANT` (`-fpc`, IPEX + FPC antenna inside), `PCB-ANT` (`-pcb`), `SMA-ANT` (`-sma`, `IPEX -> SMA/RP-SMA` pigtail via rear hex tunnel) | 24.6 x 58.3 x 10.9 mm (`FPC-ANT`), 24.6 x 61.15 x 9.5 mm (`PCB-ANT`), 24.6 x 71.7 x 11.35 mm (`SMA-ANT`) | [waveshare_esp32_c5_pico/](./waveshare_esp32_c5_pico/) | [MakerWorld #3735171](https://makerworld.com/en/models/3735171-waveshare-esp32-c5-pico-c5-pico-u-slim-snap-case) |
| Seeed Studio XIAO ESP32-C5 | `FPC-ANT` (`-fpc`, included 40 x 20 mm U.FL FPC antenna inside), `SMA-ANT` (`-sma`, `U.FL -> SMA/RP-SMA` pigtail via rear hex tunnel) | 23.8 x 44.8 x 9.7 mm (`FPC-ANT`), 23.8 x 46.7 x 11.35 mm (`SMA-ANT`) | [seeed_xiao_esp32c5/](./seeed_xiao_esp32c5/) | [MakerWorld #3735418](https://makerworld.com/en/models/3735418-seeed-studio-xiao-esp32-c5-slim-snap-case) |
| Waveshare ESP32-C5-Zero | `Ceramic` (`-ceramic`, ultra-slim onboard ceramic), `FPC-ANT` (`-fpc`, external IPEX-1 40 x 20 mm FPC sticker), `SMA-ANT` (`-sma`, `IPEX-1 -> SMA/RP-SMA` pigtail via rear hex tunnel) | 21.6 x 35.0 x 7.5 mm (`Ceramic`), 23.8 x 44.8 x 9.9 mm (`FPC-ANT`), 23.8 x 51.0 x 11.35 mm (`SMA-ANT`) | [waveshare_esp32_c5_zero/](./waveshare_esp32_c5_zero/) | [MakerWorld #3735549](https://makerworld.com/en/models/3735549-waveshare-esp32-c5-zero-slim-snap-case) |
| Waveshare ESP32-C5-MINI-KIT | `FPC-ANT` (`-fpc`, `-U` `OA-FW4810` 48 x 10 mm FPC sticker), `PCB-ANT` (`-pcb`, `5.75 mm` PCB-antenna overhang), `SMA-ANT` (`-sma`, `-U` pigtail via rear hex tunnel) | 24.6 x 52.6 x 9.4 mm (`FPC-ANT`), 24.6 x 39.1 x 7.75 mm (`PCB-ANT`), 24.6 x 54.5 x 11.35 mm (`SMA-ANT`) | [waveshare_esp32_c5_mini_kit/](./waveshare_esp32_c5_mini_kit/) | [MakerWorld #3735755](https://makerworld.com/en/models/3735755-waveshare-esp32-c5-mini-kit-u-slim-snap-case) |
| Waveshare ESP32-C5-WIFI6-KIT | `FPC-ANT` (`-fpc`, under-board FPC sticker), `PCB-ANT` (`-pcb`, slim `WROOM-1` PCB-antenna fit), `SMA-ANT` (`-sma`, `U.FL -> RP-SMA/SMA` pigtail via rear hex tunnel) | 29.0 x 67.6 x 10.8 mm (`FPC-ANT`), 29.0 x 65.1 x 9.2 mm (`PCB-ANT`), 29.0 x 79.0 x 11.35 mm (`SMA-ANT`) | [waveshare_esp32_c5_wifi6_kit/](./waveshare_esp32_c5_wifi6_kit/) | [MakerWorld #3736027](https://makerworld.com/en/models/3736027-waveshare-esp32-c5-wifi6-kit-slim-sma-snap-case) |
| Waveshare ESP32-P4-NANO-WIFI6-DB | `FPC-ANT` (`-fpc`, symmetric hollow double-wall pockets for included 47 x 10 mm `IPEX-4` FPC antenna), `SMA-ANT` (`-sma`, hollow double-wall cradle + rear `8.18 mm` hex SMA/RP-SMA bulkhead tunnel clearing `PoE Module C`) | 63.05 x 55.40 x 21.29 mm (`FPC-ANT`), 60.45 x 56.45 x 21.29 mm (`SMA-ANT`) | [waveshare_esp32_p4_nano_wifi6_db/](./waveshare_esp32_p4_nano_wifi6_db/) | — |

### Standalone Custom Cases

| Boards | Variants | Size (W x L x H) | Files | MakerWorld |
|---|---|---|---|---|
| Waveshare ESP32-S3-ETH + PoE HAT + Seeed XIAO ESP32-C5 | `FPC-ANT` (`-fpc`, dual symmetric side-wall FPC antenna pockets) | 31.48 x 78.09 x 25.75 mm | [waveshare_esp32_s3_eth_xiao_c5/](./waveshare_esp32_s3_eth_xiao_c5/) | [MakerWorld #3781330](https://makerworld.com/en/models/3781330-esp32-s3-eth-poe-xiao-esp32-c5-fpv-timer-case) |

### Optional RF Gate Accessories

| Accessory | Description | Size (W x L x H) | Files |
|---|---|---|---|
| 5.8 GHz FSS 5-PCB Shield Box | Supportless 9-part friction-fit corner frame (`1` Velcro `Flat Base` + `4` `B` Bottom Corner Caps + `4` `T` Top Corner Caps) + `62 x 62 mm` JLCPCB Gerber `.zip` (`1` 5-pack builds all `5` faces) | 69.3 x 69.3 x 70.7 mm | [fss_pcb_shield/](./fss_pcb_shield/) |

## Print

Open the `.3mf` in Bambu Studio (or OrcaSlicer / PrusaSlicer). Base and lid load as two separate
objects that are already oriented and placed on the plate.

- Material: PLA or PETG
- 0.4 mm nozzle, 0.16-0.20 mm layer height
- **No supports**
- Print the lid first and check LED and button alignment on your board before you print the base.

## Edit and rebuild

Each case directory contains:

- `case.scad`: the parametric OpenSCAD source. Measured board values are at the top.
- `variants.tsv`: one line per printable variant (`<output-name><TAB><openscad -D assignment>`).
- `<name>.3mf` and `images/`: generated outputs, committed so that people without OpenSCAD can print.

```bash
sudo apt install openscad
cases/build.sh                          # rebuild all cases (interference checks + 3MF + previews)
cases/build.sh waveshare_esp32_c5_pico  # rebuild one case
QT_QPA_PLATFORM=xcb openscad cases/waveshare_esp32_c5_pico/case.scad   # GUI (Window -> Customizer)
```

`build.sh` stops if an interference check fails. Commit the `.scad`, `.3mf` and `images/`
together.

## Add a case for a new board

Follow the agent skill [`.agents/skills/device-case-design`](../.agents/skills/device-case-design/SKILL.md):
get an orthographic dimension drawing, convert it to millimetres, caliper-measure the heights,
copy an existing `case.scad` as the starting point, then run `cases/build.sh`.

## Publish or update on MakerWorld

Each case stores `makerworld.json` and `description.html` alongside its `.3mf` outputs so any CLI
or coding agent can upload or update drafts on MakerWorld over Chrome DevTools Protocol (see
[`.agents/skills/makerworld-publish`](../.agents/skills/makerworld-publish/SKILL.md)):

```bash
go run ./cmd/publish-makerworld -case waveshare_esp32_c5_pico -dry-run
go run ./cmd/publish-makerworld -launch-chrome
go run ./cmd/publish-makerworld -case waveshare_esp32_c5_pico
```
