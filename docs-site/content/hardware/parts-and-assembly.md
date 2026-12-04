---
title: Parts & Assembly
weight: 1
---

Each battery-powered SlapRF Gate Timer snaps together from off-the-shelf parts with no soldering or custom PCBs required, and fits inside a compact 3D-printed case for field durability.

{{< board-selector >}}

## Board Layout

{{< board-only id="xiao_c5" >}}
Use this callout diagram to locate the USB-C port, yellow status LED (`L`), U.FL antenna connector, `BOOT` button (`B`), and `RESET` button (`R`) on the XIAO ESP32-C5:

{{< themed-image light="/images/xiao-c5-board-guide.jpg" dark="/images/xiao-c5-board-guide-dark.jpg" alt="Seeed Studio XIAO ESP32-C5 Board Layout" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
Use this callout diagram to locate the USB-C port, top-left `BOOT` button (`B`), top-right `RESET` button (`R`), RGB status LED, `IPEX-1` (`U.FL`) external antenna socket, and red onboard ceramic antenna on the Waveshare ESP32-C5-Zero:

{{< themed-image light="/images/c5-zero-board-guide.jpg" dark="/images/c5-zero-board-guide-dark.jpg" alt="Waveshare ESP32-C5-Zero Board Layout" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
Use this callout diagram to locate the USB-C port, `RGB` status LED (left side above `RESET`), `CHG` battery-charger LED (right side above `BOOT`), `BOOT` button, `RESET` button, and gold `IPEX-4` (`MHF4`) antenna socket on the Waveshare ESP32-C5-MINI-KIT (`-U`):

{{< themed-image light="/images/c5-mini-kit-board-guide.jpg" dark="/images/c5-mini-kit-board-guide-dark.jpg" alt="Waveshare ESP32-C5-MINI-KIT (-U) Board Layout" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
Use this callout diagram to locate the USB-C port, centered `RGB` status LED (above the USB-C port), `PWR` and `CHG` power/charger LEDs, center-left `RESET` button, center-right `BOOT` button, and gold `IPEX-4` (`MHF4`) antenna socket on the Waveshare ESP32-C5-Pico (`-U`):

{{< themed-image light="/images/c5-pico-board-guide.jpg" dark="/images/c5-pico-board-guide-dark.jpg" alt="Waveshare ESP32-C5-Pico (-U) Board Layout" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
Use this callout diagram to locate the native **`USB`** port (next to `RST`), the RGB status LED (centered between the two USB-C ports), the `BOOT` button, the `RESET` button (`RST`), and the gold `U.FL` antenna socket (`ANT1`) on the `ESP32-C5-WROOM-1U` module:

{{< themed-image light="/images/c5-wifi6-kit-board-guide.jpg" dark="/images/c5-wifi6-kit-board-guide-dark.jpg" alt="Waveshare ESP32-C5-WIFI6-KIT (-U) Board Layout" >}}
{{< /board-only >}}

## Bill of Materials

Choose **Using Field LiPo** (if you already carry spare XT60 flight packs) or **Using Power Bank** (a self-contained `10,000 mAh` USB-C battery with an included cable that runs one timer for **50 to 60 hours** per charge):

{{< tabs >}}
  {{< tab name="Using Field LiPo" >}}
  {{< board-only id="xiao_c5" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| XIAO ESP32-C5 | Measures 5.8 GHz VTX RSSI and communicates over ESP-NOW, Bluetooth LE, or USB-C (includes snap-on U.FL antenna). | [Seeed Studio](https://www.seeedstudio.com/Seeed-Studio-XIAO-ESP32C5-p-6609.html)<br/>[Amazon](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20) | \$6.90 |
| 5 V USB-C BEC | Steps down 3S-6S LiPo voltage to regulated `5 V` USB-C power. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[XT60 USB-C BEC](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Short USB-C Cable | Short USB-C cable connecting the `5 V` BEC output to the XIAO ESP32-C5. | [Short USB-C](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| 3S-6S LiPo Pack | Any spare XT60 flight pack from your field bag (`650 mAh` 3S runs one timer for ~8 hours). | Spare flight pack | \$0 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_zero" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-C5-Zero | Measures 5.8 GHz VTX RSSI and communicates over ESP-NOW, Bluetooth LE, or USB-C (unsoldered pinless version recommended). | [Waveshare](https://www.waveshare.com/esp32-c5-zero.htm)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20) | \$6.99 |
| IPEX-1 FPC Antenna | Recommended external `2.4 / 5.8 GHz` `IPEX-1` (`U.FL` / `MHF1`, up to `40 x 20 mm`) peel-and-stick FPC antenna that fits inside the unified SlapRF case for clean `5.8 GHz` gate peaks and `2.4 GHz` field range (do not buy smaller `IPEX-4` / `MHF4` plugs; onboard ceramic antenna is only recommended for bench testing). | [IPEX-1 FPC Antenna](https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&tag=oneeyefpv-20) | \$3 - \$6 |
| 5 V USB-C BEC | Regulated `5 V` (`>= 500 mA`) XT60-to-USB-C adapter for 3S-6S LiPo packs. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[XT60 USB-C BEC](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Short USB-C Cable | Short USB-C cable connecting the `5 V` BEC output to the ESP32-C5-Zero. | [Short USB-C](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| 3S-6S LiPo Pack | Any spare XT60 flight pack from your field bag (`650 mAh` 3S runs one timer for ~8 hours). | Spare flight pack | \$0 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_mini_kit" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-C5-MINI-KIT (-U) | Measures 5.8 GHz VTX RSSI and communicates over ESP-NOW, Bluetooth LE, or USB-C (unsoldered `-U` model with included external `2.4 / 5 GHz` `IPEX-4` antenna). | [Waveshare (-U)](https://www.waveshare.com/esp32-c5-mini-kit.htm)<br/>[Amazon (-U)](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20) | \$7.99 - \$13.79 |
| 5 V USB-C BEC | Regulated `5 V` (`>= 500 mA`) XT60-to-USB-C adapter for 3S-6S LiPo packs. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[XT60 USB-C BEC](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Short USB-C Cable | Short USB-C cable connecting the `5 V` BEC output to the ESP32-C5-MINI-KIT. | [Short USB-C](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| 3S-6S LiPo Pack | Any spare XT60 flight pack from your field bag (`650 mAh` 3S runs one timer for ~8 hours). | Spare flight pack | \$0 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_pico" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-C5-Pico (-U) | Measures 5.8 GHz VTX RSSI and communicates over ESP-NOW, Bluetooth LE, or USB-C (unsoldered `-U` model with included external `2.4 / 5 GHz` `IPEX-4` antenna). | [Waveshare (-U)](https://www.waveshare.com/esp32-c5-pico.htm?sku=35532)<br/>[Amazon (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico-U&tag=oneeyefpv-20) | \$9.99 - \$14.99 |
| 5 V USB-C BEC | Regulated `5 V` (`>= 500 mA`) XT60-to-USB-C adapter for 3S-6S LiPo packs. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[XT60 USB-C BEC](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Short USB-C Cable | Short USB-C cable connecting the `5 V` BEC output to the ESP32-C5-Pico. | [Short USB-C](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| 3S-6S LiPo Pack | Any spare XT60 flight pack from your field bag (`650 mAh` 3S runs one timer for ~8 hours). | Spare flight pack | \$0 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_wifi6_kit" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-C5-WIFI6-KIT (-U) | Measures 5.8 GHz VTX RSSI and communicates over ESP-NOW, Bluetooth LE, or USB-C (unsoldered `-U` model with included external `2.4 / 5 GHz` `U.FL` antenna). | [Waveshare (-U)](https://www.waveshare.com/esp32-c5-wifi6-kit-n16r4.htm?sku=34455)<br/>[Amazon (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT-N32R8-U&tag=oneeyefpv-20) | \$11.99 |
| 5 V USB-C BEC | Regulated `5 V` (`>= 500 mA`) XT60-to-USB-C adapter for 3S-6S LiPo packs. | [SpeedyBee BEC](https://www.amazon.com/s?k=SpeedyBee+Goggles+BEC&tag=oneeyefpv-20)<br/>[XT60 USB-C BEC](https://www.amazon.com/s?k=XT60+to+USB-C+5V+adapter&tag=oneeyefpv-20) | \$8 - \$20 |
| Short USB-C Cable | Short USB-C cable connecting the `5 V` BEC output to the **`USB`** port (next to `RST`). | [Short USB-C](https://www.amazon.com/s?k=short+usb-c+pd-cable&tag=oneeyefpv-20) | \$5 - \$9 |
| 3S-6S LiPo Pack | Any spare XT60 flight pack from your field bag (`650 mAh` 3S runs one timer for ~8 hours). | Spare flight pack | \$0 |
  {{< /board-only >}}
  {{< /tab >}}

  {{< tab name="Using Power Bank" >}}
  {{< board-only id="xiao_c5" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| XIAO ESP32-C5 | Measures 5.8 GHz VTX RSSI and communicates over ESP-NOW, Bluetooth LE, or USB-C (includes snap-on U.FL antenna). | [Seeed Studio](https://www.seeedstudio.com/Seeed-Studio-XIAO-ESP32C5-p-6609.html)<br/>[Amazon](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20) | \$6.90 |
| 10,000 mAh USB-C Power Bank | Runs one timer for **50 to 60 hours** on a full charge (`37 Wh`) with low-current support and an **included detachable USB-C cable** (no BEC or extra cable needed). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_zero" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-C5-Zero | Measures 5.8 GHz VTX RSSI and communicates over ESP-NOW, Bluetooth LE, or USB-C (unsoldered pinless version recommended). | [Waveshare](https://www.waveshare.com/esp32-c5-zero.htm)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20) | \$6.99 |
| IPEX-1 FPC Antenna | Recommended external `2.4 / 5.8 GHz` `IPEX-1` (`U.FL` / `MHF1`, up to `40 x 20 mm`) peel-and-stick FPC antenna that fits inside the unified SlapRF case for clean `5.8 GHz` gate peaks and `2.4 GHz` field range (do not buy smaller `IPEX-4` / `MHF4` plugs; onboard ceramic antenna is only recommended for bench testing). | [IPEX-1 FPC Antenna](https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&tag=oneeyefpv-20) | \$3 - \$6 |
| 10,000 mAh USB-C Power Bank | Runs one timer for **50 to 60 hours** on a full charge (`37 Wh`) with low-current support and an **included detachable USB-C cable** (no BEC or extra cable needed). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_mini_kit" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-C5-MINI-KIT (-U) | Measures 5.8 GHz VTX RSSI and communicates over ESP-NOW, Bluetooth LE, or USB-C (unsoldered `-U` model with included external `2.4 / 5 GHz` `IPEX-4` antenna). | [Waveshare (-U)](https://www.waveshare.com/esp32-c5-mini-kit.htm)<br/>[Amazon (-U)](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20) | \$7.99 - \$13.79 |
| 10,000 mAh USB-C Power Bank | Runs one timer for **50 to 60 hours** on a full charge (`37 Wh`) with low-current support and an **included detachable USB-C cable** (no BEC or extra cable needed). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_pico" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-C5-Pico (-U) | Measures 5.8 GHz VTX RSSI and communicates over ESP-NOW, Bluetooth LE, or USB-C (unsoldered `-U` model with included external `2.4 / 5 GHz` `IPEX-4` antenna). | [Waveshare (-U)](https://www.waveshare.com/esp32-c5-pico.htm?sku=35532)<br/>[Amazon (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico-U&tag=oneeyefpv-20) | \$9.99 - \$14.99 |
| 10,000 mAh USB-C Power Bank | Runs one timer for **50 to 60 hours** on a full charge (`37 Wh`) with low-current support and an **included detachable USB-C cable** (no BEC or extra cable needed). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}

  {{< board-only id="waveshare_c5_wifi6_kit" >}}
| Part | Purpose | Example Source | Est. Cost |
| :--- | :--- | :--- | ---: |
| ESP32-C5-WIFI6-KIT (-U) | Measures 5.8 GHz VTX RSSI and communicates over ESP-NOW, Bluetooth LE, or USB-C (unsoldered `-U` model with included external `2.4 / 5 GHz` `U.FL` antenna). | [Waveshare (-U)](https://www.waveshare.com/esp32-c5-wifi6-kit-n16r4.htm?sku=34455)<br/>[Amazon (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT-N32R8-U&tag=oneeyefpv-20) | \$11.99 |
| 10,000 mAh USB-C Power Bank | Runs one timer for **50 to 60 hours** on a full charge (`37 Wh`) with low-current support and an **included detachable USB-C cable** plugged into the **`USB`** port (no BEC or extra cable needed). | [INIU 10,000 mAh](https://www.amazon.com/dp/B0DC9PV394/?tag=oneeyefpv-20) | \$18 - \$22 |
  {{< /board-only >}}
  {{< /tab >}}
{{< /tabs >}}

<p class="doc-table-note">Amazon links are affiliate links that help support the SlapRF application development.</p>

{{< board-only id="xiao_c5" >}}
> [!IMPORTANT]
> Always power the timer through regulated `5 V` USB-C (never connect raw LiPo voltage straight to the board). One XIAO ESP32-C5 draws roughly `90 to 120 mA` at `5 V`: a `650 mAh` 3S LiPo runs a gate timer for ~8 hours, and a `10,000 mAh` (`37 Wh`) USB-C power bank runs it for **50 to 60 hours** (if using a third-party power bank that auto-sleeps on low current, enable its trickle-charge mode).
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
> [!IMPORTANT]
> Always power the timer through regulated `5 V` (`>= 500 mA`) USB-C (never connect raw LiPo voltage straight to `5V` or `3V3`). One Waveshare ESP32-C5-Zero draws roughly `100 mA` average with `+20 dBm` `2.4 GHz` transmit peaks up to `350 mA`, so a `10,000 mAh` power bank runs it for **50 to 60 hours** per charge.
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
> [!WARNING]
> **Order the `-U` external-antenna version (`ESP32-C5-MINI-KIT-U`), not the PCB-antenna version.** Waveshare also sells a non-`-U` variant (`ESP32-C5-MINI-1`) without an external antenna socket. If you already own the PCB-antenna board, it runs the same SlapRF firmware, **but do not buy the PCB-antenna version if you are building from scratch**. Always power the timer through regulated `5 V` (`>= 500 mA`) USB-C (never connect raw 3S-6S LiPo voltage straight to `BAT`, `5V`, or `3V3`).
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
> [!WARNING]
> **Order the `-U` external-antenna version (`ESP32-C5-Pico-U`), not the PCB-antenna version.** Waveshare also sells a non-`-U` variant (`ESP32-C5-Pico`) without an external antenna socket. If you already own the PCB-antenna board, it runs the same SlapRF firmware, **but do not buy the PCB-antenna version if you are building from scratch**. Always power the timer through regulated `5 V` (`>= 500 mA`) USB-C (never connect raw 3S-6S LiPo voltage straight to `BAT`, `VSYS`, or `3V3`).
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
> [!WARNING]
> **Order the `-U` external-antenna version (`ESP32-C5-WIFI6-KIT-N32R8-U`), not the PCB-antenna version.** Waveshare also sells an older PCB-antenna variant without a `U.FL` connector (`N16R4` / `N16R8` / `N32R8` without `-U`). If you already own the PCB-antenna board, it still runs the same SlapRF firmware fine, **but do not buy the PCB-antenna version if you are building from scratch**. Always power the timer through regulated `5 V` (`>= 500 mA`) USB-C plugged into the **`USB`** port (never connect raw LiPo voltage straight to `5V` or `3V3`).
{{< /board-only >}}

### Example Track Costs

| Setup | Boards Needed | Field LiPo (Spare Packs) | Power Bank Included |
| :--- | :--- | ---: | ---: |
| 1-Gate Bluetooth | 1 Bluetooth Hub (`H1`) | \$20 - \$36 | \$25 - \$34 |
| 3-Gate Bluetooth | 1 Bluetooth Hub + 2 Spokes (`T1`, `T2`) | \$60 - \$108 | \$75 - \$102 |
| 3-Gate Wired USB | 1 USB Hub (laptop-powered) + 3 Spokes (`T1`-`T3`) | \$67 - \$115 | \$82 - \$109 |

> [!TIP]
> You can mix **Seeed Studio XIAO ESP32-C5**, **Waveshare ESP32-C5-Zero**, **Waveshare ESP32-C5-MINI-KIT**, **Waveshare ESP32-C5-Pico**, and **Waveshare ESP32-C5-WIFI6-KIT** timers on the same track when all boards run the same SlapRF firmware version.

## Hardware Assembly

{{< board-only id="xiao_c5" >}}
The setup below shows how to assemble a XIAO ESP32-C5 gate timer with a `5 V` USB-C adapter and a spare LiPo pack. Enclose the board and U.FL antenna in a 3D-printed case (see [Recommended Cases](#recommended-cases)) to protect them from prop strikes, dust, and wet grass.

```mermaid
flowchart LR
    subgraph Power["Field Power"]
        LiPo["<b>3S-6S LiPo Pack</b><br/>XT60 Flight Battery"]
        BEC["<b>5V USB-C BEC</b><br/>Voltage Adapter"]
    end

    subgraph Timer["SlapRF Gate Timer"]
        XIAO["<b>XIAO ESP32-C5</b><br/>5.8 GHz Gate Node"]
        Ant["<b>2.4 / 5 GHz Antenna</b><br/>Included Dual-Band"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"Short USB-C"| XIAO
    XIAO ---|"Snap-on U.FL"| Ant
```

{{% steps %}}

### Attach Antenna

Align the included dual-band (`2.4 / 5 GHz`) U.FL antenna plug flat over the gold receptacle on the XIAO ESP32-C5 and press straight down until it clicks into place.

{{< themed-image light="/images/xiao-c5-antenna.jpg" dark="/images/xiao-c5-antenna-dark.jpg" alt="XIAO ESP32-C5 U.FL Antenna Socket" >}}

> [!WARNING]
> Always snap on the U.FL antenna before applying power. Operating without the antenna reduces both 5.8 GHz VTX sensitivity and 2.4 GHz wireless range.

### Flash Firmware

Connect one XIAO ESP32-C5 at a time over USB-C to your phone (in the SlapRF Android app) or computer and flash its role using the in-app **Flasher** or the [Flashing Firmware](../flashing/) page. Mark each board (`H1`, `T1`, `T2`, `T3`) with tape or a paint pen for quick field setup.

### Connect Power

Plug a 3S-6S LiPo battery into your `5 V` XT60-to-USB-C BEC and connect the short USB-C cable (or plug in a `10,000 mAh` USB-C power bank using its built-in USB-C cable). Set the timer flat on the ground centered inside the gate opening.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
The Waveshare ESP32-C5-Zero includes both a gold `IPEX-1` (`U.FL`) socket and a built-in `2.4 / 5 GHz` ceramic antenna selected in software when flashing. While the onboard ceramic antenna is supported for bench setup, **attaching an external `2.4 / 5 GHz` `IPEX-1` (`U.FL`) antenna and selecting `External U.FL / IPEX` when flashing is strongly recommended** for clean `5.8 GHz` gate peaks and reliable `2.4 GHz` Spoke range on track.

```mermaid
flowchart LR
    subgraph Power["Field Power"]
        LiPo["<b>3S-6S LiPo Pack</b><br/>XT60 Flight Battery"]
        BEC["<b>5V USB-C BEC</b><br/>500 mA+ Adapter"]
    end

    subgraph Timer["SlapRF Gate Timer"]
        ZERO["<b>ESP32-C5-Zero</b><br/>5.8 GHz Gate Node"]
        Ant["<b>IPEX-1 Antenna</b><br/>Recommended External"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"Short USB-C"| ZERO
    ZERO ---|"Snap-on IPEX-1 (U.FL)"| Ant
```

{{% steps %}}

### Choose Antenna Path

For field gate timing, press a `2.4 / 5 GHz` `IPEX-1` (`U.FL`) antenna plug straight down onto the gold socket until it clicks and select **External U.FL / IPEX** when flashing. Leave the socket empty (`Onboard ceramic`) only for bench testing.

{{< themed-image light="/images/c5-zero-antenna.jpg" dark="/images/c5-zero-antenna-dark.jpg" alt="Waveshare ESP32-C5-Zero Dual Antenna Paths" >}}

> [!IMPORTANT]
> Match your Flasher setting to your physical antenna. Selecting **External U.FL / IPEX** switches the board away from its onboard ceramic antenna. Never select **External U.FL / IPEX** unless an antenna is plugged into the `IPEX-1` socket.

### Flash Firmware

Connect one Waveshare ESP32-C5-Zero at a time over USB-C, open **Flasher** (or the [Flashing Firmware](../flashing/?board=waveshare_c5_zero) page), select **Waveshare ESP32-C5-Zero** in Step 3, choose **Onboard ceramic** or **External U.FL / IPEX**, and flash its role (`H1` or `T1`-`T6`).

### Connect Power

Plug a 3S-6S LiPo battery into your `5 V` (`>= 500 mA`) XT60-to-USB-C BEC and connect the short USB-C cable to the ESP32-C5-Zero (or plug in a `10,000 mAh` USB-C power bank directly). The RGB status LED lights **solid green** on a ready Hub or **solid cyan** on a synced Spoke.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
When buying a Waveshare ESP32-C5-MINI-KIT for gate timing, **order the `-U` external-antenna model** (`ESP32-C5-MINI-KIT-U`, which ships with a snap-on `2.4 / 5 GHz` `IPEX-4` FPC antenna) rather than the PCB-antenna version. Both models run the same SlapRF firmware with no software antenna switch, so PCB-antenna boards still work on the bench, but an external antenna gives cleaner `5.8 GHz` gate detection and `2.4 GHz` range on track.

```mermaid
flowchart LR
    subgraph Power["Field Power"]
        LiPo["<b>3S-6S LiPo Pack</b><br/>XT60 Flight Battery"]
        BEC["<b>5V USB-C BEC</b><br/>500 mA+ Adapter"]
    end

    subgraph Timer["SlapRF Gate Timer"]
        MINI["<b>ESP32-C5-MINI-KIT (-U)</b><br/>5.8 GHz Gate Node"]
        Ant["<b>IPEX-4 Antenna</b><br/>Included With -U Model"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"Short USB-C"| MINI
    MINI ---|"Snap-on IPEX-4"| Ant
```

{{% steps %}}

### Attach Antenna

Align the included dual-band (`2.4 / 5 GHz`) `IPEX-4` (`MHF4`) antenna plug flat over the gold socket at the top-right corner of the `ESP32-C5-MINI-1U` module and press straight down until it clicks into place (note that `IPEX-4` is smaller than standard `U.FL` / `IPEX-1`; use the included `IPEX-4` antenna).

{{< themed-image light="/images/c5-mini-kit-antenna.jpg" dark="/images/c5-mini-kit-antenna-dark.jpg" alt="Waveshare ESP32-C5-MINI-KIT IPEX-4 Antenna Socket" >}}

### Flash Firmware

Connect one Waveshare ESP32-C5-MINI-KIT at a time over USB-C, open **Flasher** (or the [Flashing Firmware](../flashing/?board=waveshare_c5_mini_kit) page), leave **C5 Board** on **Auto-detect** (or click **Detect** / select **Waveshare ESP32-C5-MINI-KIT**), and flash its role (`H1` or `T1`-`T6`).

### Connect Power

Plug a 3S-6S LiPo battery into your `5 V` (`>= 500 mA`) XT60-to-USB-C BEC and connect the short USB-C cable to the ESP32-C5-MINI-KIT (or plug in a `10,000 mAh` USB-C power bank directly). The `RGB` status LED (left side above `RESET`) lights **solid green** on a ready Hub or **solid cyan** on a synced Spoke.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
When buying a Waveshare ESP32-C5-Pico for gate timing, **order the `-U` external-antenna model** (`ESP32-C5-Pico-U`, which uses a snap-on `2.4 / 5 GHz` `IPEX-4` antenna) rather than the PCB-antenna version. Both models run the same SlapRF firmware with no software antenna switch, so PCB-antenna boards still work on the bench, but an external antenna gives cleaner `5.8 GHz` gate detection and `2.4 GHz` range on track.

```mermaid
flowchart LR
    subgraph Power["Field Power"]
        LiPo["<b>3S-6S LiPo Pack</b><br/>XT60 Flight Battery"]
        BEC["<b>5V USB-C BEC</b><br/>500 mA+ Adapter"]
    end

    subgraph Timer["SlapRF Gate Timer"]
        PICO["<b>ESP32-C5-Pico (-U)</b><br/>5.8 GHz Gate Node"]
        Ant["<b>IPEX-4 Antenna</b><br/>2.4 / 5 GHz External"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"Short USB-C"| PICO
    PICO ---|"Snap-on IPEX-4"| Ant
```

{{% steps %}}

### Attach Antenna

Align the included dual-band (`2.4 / 5 GHz`) `IPEX-4` (`MHF4`) antenna plug flat over the gold socket at the top-right corner of the `ESP32-C5-MINI-1U` module and press straight down until it clicks into place (note that `IPEX-4` is smaller than standard `U.FL` / `IPEX-1`; use the included `IPEX-4` antenna).

{{< themed-image light="/images/c5-pico-antenna.jpg" dark="/images/c5-pico-antenna-dark.jpg" alt="Waveshare ESP32-C5-Pico IPEX-4 Antenna Socket" >}}

### Flash Firmware

Connect one Waveshare ESP32-C5-Pico at a time over USB-C, open **Flasher** (or the [Flashing Firmware](../flashing/?board=waveshare_c5_pico) page), leave **C5 Board** on **Auto-detect** (or click **Detect** / select **Waveshare ESP32-C5-Pico**), and flash its role (`H1` or `T1`-`T6`).

### Connect Power

Plug a 3S-6S LiPo battery into your `5 V` (`>= 500 mA`) XT60-to-USB-C BEC and connect the short USB-C cable to the ESP32-C5-Pico (or plug in a `10,000 mAh` USB-C power bank directly). The centered `RGB` status LED (above the USB-C port) lights **solid green** on a ready Hub or **solid cyan** on a synced Spoke.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
When buying a Waveshare ESP32-C5-WIFI6-KIT for gate timing, **order the `-U` or `-UM` external-antenna model** (`ESP32-C5-WROOM-1U`, which ships with a snap-on `2.4 / 5 GHz` `U.FL` antenna) rather than the PCB-antenna version. Both models run the same SlapRF firmware with no software antenna switch, so PCB-antenna boards still work on the bench, but an external `U.FL` antenna gives much cleaner `5.8 GHz` gate detection and `2.4 GHz` range on track.

```mermaid
flowchart LR
    subgraph Power["Field Power"]
        LiPo["<b>3S-6S LiPo Pack</b><br/>XT60 Flight Battery"]
        BEC["<b>5V USB-C BEC</b><br/>500 mA+ Adapter"]
    end

    subgraph Timer["SlapRF Gate Timer"]
        KIT["<b>ESP32-C5-WIFI6-KIT (-U)</b><br/>5.8 GHz Gate Node"]
        Ant["<b>U.FL Antenna</b><br/>Included With -U Model"]
    end

    LiPo -->|"XT60"| BEC
    BEC -->|"Short USB-C (USB Port)"| KIT
    KIT ---|"Snap-on U.FL"| Ant
```

{{% steps %}}

### Attach Antenna & Check USB Port

Align the included dual-band (`2.4 / 5 GHz`) `U.FL` antenna plug flat over the gold `ANT1` socket on the `ESP32-C5-WROOM-1U` module and press straight down until it clicks into place (if you already own the older PCB-antenna board, skip antenna attachment). Always plug USB-C cables into the port labeled **`USB`** (next to **`RST`**), not `UART`.

{{< themed-image light="/images/c5-wifi6-kit-antenna.jpg" dark="/images/c5-wifi6-kit-antenna-dark.jpg" alt="Waveshare ESP32-C5-WIFI6-KIT U.FL Antenna Socket" >}}

### Flash Firmware

Connect one Waveshare ESP32-C5-WIFI6-KIT at a time via its **`USB`** port (next to **`RST`**), open **Flasher** (or the [Flashing Firmware](../flashing/?board=waveshare_c5_wifi6_kit) page), confirm **Waveshare ESP32-C5-WIFI6-KIT** is selected in Step 3, and flash its role (`H1` or `T1`-`T6`).

### Connect Power

Plug a 3S-6S LiPo battery into your `5 V` (`>= 500 mA`) XT60-to-USB-C BEC and connect the short USB-C cable to the **`USB`** port (next to **`RST`**) on the ESP32-C5-WIFI6-KIT (or plug a `10,000 mAh` USB-C power bank into the **`USB`** port). The middle RGB LED (between the two USB-C ports) lights **solid green** on a ready Hub or **solid cyan** on a synced Spoke.

{{% /steps %}}
{{< /board-only >}}

## Recommended Cases

Browse real print photos and download all official SlapRF enclosures in one place from the **[SlapRF ESP32-C5 Cases Collection on MakerWorld](https://makerworld.com/en/collections/42867995-slaprf-esp32-c5-cases)**.

{{< board-only id="xiao_c5" >}}
Enclosing each timer keeps the snap-on U.FL antenna strain-relieved and shields the electronics at the base of the gate. Inspect the official SlapRF enclosure in 3D below (`Closed`, `Open`, or `Print Plate`), switch between **`FPC-ANT`** (internal FPC sticker) and **`SMA-ANT`** (rear SMA bulkhead tunnel), and print it in PETG or PLA (avoid carbon-fiber filament, which blocks RF):

{{< case-viewer title="XIAO ESP32-C5 · Snap Case" model="models/slaprf-case-seeed-xiao-esp32c5.3mf" variants="FPC-ANT=models/slaprf-case-seeed-xiao-esp32c5.3mf|SMA-ANT=models/slaprf-case-seeed-xiao-esp32c5-sma.3mf" makerworld="https://makerworld.com/en/models/3735418-seeed-studio-xiao-esp32-c5-slim-snap-case" >}}

| Enclosure | Design Highlights | Model Link |
| :--- | :--- | :--- |
| SlapRF Case<span class="doc-enclosure-sub">FPC&#8209;ANT · SMA&#8209;ANT</span> | Supportless two-part snap-lid enclosure:<ul class="doc-table-list"><li><strong>FPC-ANT</strong> (<code>23.8 x 44.8 x 9.7 mm</code>): houses the included <code>40 x 20 mm</code> U.FL FPC sticker antenna in a flat under-board bay.</li><li><strong>SMA-ANT</strong> (<code>23.8 x 46.7 x 11.35 mm</code>): adds a reinforced rear <code>8.0 mm</code> hex SMA bulkhead tunnel below the sliding lid plus an under-board coax bay.</li><li><strong>Shared mechanics</strong>: print-in-place <code>BOOT</code>/<code>RESET</code> levers, <code>L</code>/<code>C</code> LED windows, blind rail stops, shield-aligned vents, and anti-rattle spring ribs.</li></ul> | [MakerWorld #3735418](https://makerworld.com/en/models/3735418-seeed-studio-xiao-esp32-c5-slim-snap-case) |
| Source Files<span class="doc-enclosure-sub">3MF &amp; OpenSCAD</span> | Pre-oriented Bambu Studio / OrcaSlicer `.3mf` plates (`FPC-ANT` and `SMA-ANT`) and parametric `case.scad` source in the SlapRF repository. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/seeed_xiao_esp32c5) |
| Biscuit Tube<span class="doc-enclosure-sub">18650 Community</span> | Community all-in-one tube enclosure that houses the XIAO ESP32-C5, internal antenna, and an integrated `18650` battery compartment in one unit. | [MakerWorld #2612343](https://makerworld.com/en/models/2612343-biscuit-diy-node-tube-case-seeed-xiao-esp32-c5) |
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
The Waveshare ESP32-C5-Zero measures `18.0 x 28.0 mm`, which is 4.5 mm longer than the `ESP32-S3-Zero` and `ESP32-C6-Zero` to fit the ceramic antenna and `IPEX-1` socket. Order the **unsoldered** version without pin headers, inspect all three official SlapRF enclosure variants in 3D below (ultra-slim **`Ceramic`**, **`FPC-ANT`**, or **`SMA-ANT`**), and print in PETG or PLA (avoid carbon-fiber filament, which blocks RF):

{{< case-viewer title="ESP32-C5-Zero · Snap Case" model="models/slaprf-case-waveshare-esp32-c5-zero-ceramic.3mf" variants="Ceramic=models/slaprf-case-waveshare-esp32-c5-zero-ceramic.3mf|FPC-ANT=models/slaprf-case-waveshare-esp32-c5-zero.3mf|SMA-ANT=models/slaprf-case-waveshare-esp32-c5-zero-sma.3mf" makerworld="https://makerworld.com/en/models/3735549-waveshare-esp32-c5-zero-slim-snap-case" >}}

| Enclosure | Design Highlights | Model Link |
| :--- | :--- | :--- |
| SlapRF Case<span class="doc-enclosure-sub">Ceramic · FPC&#8209;ANT · SMA&#8209;ANT</span> | Supportless two-part snap-lid enclosure:<ul class="doc-table-list"><li><strong>Ceramic</strong> (<code>21.6 x 35.0 x 7.5 mm</code>): ultra-slim shell for the onboard ceramic antenna with the flat PCB resting directly on the floor.</li><li><strong>FPC-ANT</strong> (<code>23.8 x 44.8 x 9.9 mm</code>): houses an internal <a href="https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&amp;tag=oneeyefpv-20">2.4 / 5.8 GHz IPEX-1 (U.FL) FPC sticker antenna</a> up to <code>40 x 20 mm</code> in a <code>2.4 mm</code> under-board bay.</li><li><strong>SMA-ANT</strong> (<code>23.8 x 51.0 x 11.35 mm</code>): adds a reinforced rear <code>8.0 mm</code> hex SMA bulkhead tunnel and under-board coax bay.</li><li><strong>Shared mechanics</strong>: D-post <code>RESET</code>/<code>BOOT</code> levers clear of the USB-C shell, <code>RGB</code> LED window, blind rail stops, and shield-aligned vents.</li></ul> | [MakerWorld #3735549](https://makerworld.com/en/models/3735549-waveshare-esp32-c5-zero-slim-snap-case) |
| Source Files<span class="doc-enclosure-sub">3MF &amp; OpenSCAD</span> | Pre-oriented Bambu Studio / OrcaSlicer `.3mf` plates (`Ceramic`, `FPC-ANT`, and `SMA-ANT`) and parametric `case.scad` source in the SlapRF repository. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_c5_zero) |
| SMA Bulkhead<span class="doc-enclosure-sub">Community Case</span> | Community modular enclosure for the ESP32-C5-Zero with internal `IPEX-1` (`U.FL`) pigtail routing and an external `SMA` antenna mount. | [MakerWorld #3339303](https://makerworld.com/en/models/3339303-esp32-c5-mini-development-board-case-enclosure) |
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
Order the **unsoldered** `-U` version (`ESP32-C5-MINI-KIT-U` without pin headers) so the compact `21.0 x 28.5 mm` board fits flat inside the official SlapRF enclosure (`FPC-ANT` for internal FPC sticker, ultra-compact `PCB-ANT` for the PCB-antenna version, or `SMA-ANT` for an external whip antenna) printed in PETG or PLA (avoid carbon-fiber filament, which blocks RF):

{{< case-viewer title="ESP32-C5-MINI-KIT · Snap Case" model="models/slaprf-case-waveshare-esp32-c5-mini-kit.3mf" variants="FPC-ANT=models/slaprf-case-waveshare-esp32-c5-mini-kit.3mf|PCB-ANT=models/slaprf-case-waveshare-esp32-c5-mini-kit-pcb.3mf|SMA-ANT=models/slaprf-case-waveshare-esp32-c5-mini-kit-sma.3mf" makerworld="https://makerworld.com/en/models/3735755-waveshare-esp32-c5-mini-kit-u-slim-snap-case" >}}

| Enclosure | Design Highlights | Model Link |
| :--- | :--- | :--- |
| SlapRF Case<span class="doc-enclosure-sub">FPC&#8209;ANT · PCB&#8209;ANT · SMA&#8209;ANT</span> | Supportless two-part snap-lid enclosure:<ul class="doc-table-list"><li><strong>FPC-ANT</strong> (<code>24.6 x 52.6 x 9.4 mm</code>): fits <code>ESP32-C5-MINI-KIT-U</code> with its included <code>48 x 10 mm</code> FPC sticker antenna in a <code>2.0 mm</code> under-board bay.</li><li><strong>PCB-ANT</strong> (<code>24.6 x 39.1 x 7.75 mm</code>): compact shell sized to the <code>5.75 mm</code> PCB-antenna overhang with zero extra rear or under-board space.</li><li><strong>SMA-ANT</strong> (<code>24.6 x 54.5 x 11.35 mm</code>): adds a reinforced rear <code>8.0 mm</code> hex SMA bulkhead tunnel and under-board coax bay.</li><li><strong>Shared mechanics</strong>: castellated side-wall indexing pegs, D-post <code>RESET</code>/<code>BOOT</code> levers, <code>RGB</code>/<code>CHG</code> LED windows, blind rail stops, and shield-aligned vents.</li></ul> | [MakerWorld #3735755](https://makerworld.com/en/models/3735755-waveshare-esp32-c5-mini-kit-u-slim-snap-case) |
| Source Files<span class="doc-enclosure-sub">3MF &amp; OpenSCAD</span> | Pre-oriented Bambu Studio / OrcaSlicer `.3mf` plates (`FPC-ANT`, `PCB-ANT`, and `SMA-ANT`) and parametric `case.scad` source in the SlapRF repository. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_c5_mini_kit) |
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
Order the **unsoldered** `-U` version (`ESP32-C5-Pico-U` without pin headers) so the `21.0 x 51.0 mm` board fits flat inside protective shells (`FPC-ANT` internal FPC, `SMA-ANT` external whip antenna, or `PCB-ANT`) printed in PETG or PLA (avoid carbon-fiber filament, which blocks RF):

{{< case-viewer title="ESP32-C5-Pico · Snap Case" model="models/slaprf-case-waveshare-esp32-c5-pico-u.3mf" variants="FPC-ANT=models/slaprf-case-waveshare-esp32-c5-pico-u.3mf|SMA-ANT=models/slaprf-case-waveshare-esp32-c5-pico-sma.3mf|PCB-ANT=models/slaprf-case-waveshare-esp32-c5-pico.3mf" makerworld="https://makerworld.com/en/models/3735171-waveshare-esp32-c5-pico-c5-pico-u-slim-snap-case" >}}

| Enclosure | Design Highlights | Model Link |
| :--- | :--- | :--- |
| SlapRF Case<span class="doc-enclosure-sub">FPC&#8209;ANT · SMA&#8209;ANT · PCB&#8209;ANT</span> | Supportless two-part snap-lid enclosure:<ul class="doc-table-list"><li><strong>FPC-ANT</strong> (<code>24.6 x 58.3 x 10.9 mm</code>): houses the <code>ESP32-C5-Pico-U</code> internal FPC sticker antenna in a <code>2.0 mm</code> under-board bay.</li><li><strong>SMA-ANT</strong> (<code>24.6 x 71.7 x 11.35 mm</code>): adds a reinforced rear <code>8.0 mm</code> hex SMA bulkhead tunnel and under-board coax bay.</li><li><strong>PCB-ANT</strong> (<code>24.6 x 61.15 x 9.5 mm</code>): exact-fit shell for the <code>5.85 mm</code> PCB-antenna overhang.</li><li><strong>Shared mechanics</strong>: print-in-place <code>RESET</code>/<code>BOOT</code> levers, four LED windows, blind rail stops, shield-aligned vents, and anti-rattle spring ribs.</li></ul> | [MakerWorld #3735171](https://makerworld.com/en/models/3735171-waveshare-esp32-c5-pico-c5-pico-u-slim-snap-case) |
| Source Files<span class="doc-enclosure-sub">3MF &amp; OpenSCAD</span> | Pre-oriented Bambu Studio / OrcaSlicer `.3mf` plates (`FPC-ANT`, `SMA-ANT`, and `PCB-ANT`) and parametric `case.scad` source in the SlapRF repository. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_c5_pico) |
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
Order the **unsoldered** `-U` version (`ESP32-C5-WIFI6-KIT-N32R8-U` without pin headers) so the `25.4 x 61.4 mm` board fits flat inside the official SlapRF enclosure (`SMA-ANT`, `FPC-ANT`, or `PCB-ANT`) printed in PETG or PLA (avoid carbon-fiber filament, which blocks RF):

{{< case-viewer title="ESP32-C5-WIFI6-KIT · Snap Case" model="models/slaprf-case-waveshare-esp32-c5-wifi6-kit-sma.3mf" variants="SMA-ANT=models/slaprf-case-waveshare-esp32-c5-wifi6-kit-sma.3mf|FPC-ANT=models/slaprf-case-waveshare-esp32-c5-wifi6-kit.3mf|PCB-ANT=models/slaprf-case-waveshare-esp32-c5-wifi6-kit-pcb.3mf" makerworld="https://makerworld.com/en/models/3736027-waveshare-esp32-c5-wifi6-kit-slim-sma-snap-case" >}}

| Enclosure | Design Highlights | Model Link |
| :--- | :--- | :--- |
| SlapRF Case<span class="doc-enclosure-sub">SMA&#8209;ANT · FPC&#8209;ANT · PCB&#8209;ANT</span> | Supportless two-part snap-lid enclosure:<ul class="doc-table-list"><li><strong>SMA-ANT</strong> (<code>29.0 x 79.0 x 11.35 mm</code>): houses the <code>-U</code> whip antenna pigtail in an internal <code>8.0 mm</code> hex SMA bulkhead tunnel below the sliding lid.</li><li><strong>FPC-ANT</strong> (<code>29.0 x 67.6 x 10.8 mm</code>): includes a <code>2.0 mm</code> under-board bay and rear coax loop gap for an internal <code>U.FL</code> FPC sticker antenna.</li><li><strong>PCB-ANT</strong> (<code>29.0 x 65.1 x 9.2 mm</code>): slim exact-fit shell for <code>WROOM-1</code> PCB-antenna boards with zero extra rear or under-board space.</li><li><strong>Shared mechanics</strong>: dual USB-C openings, <code>RST</code>/<code>BOOT</code> levers, <code>RGB</code>/<code>PWR</code>/<code>CHG</code> LED windows, blind rail stops, and shield-aligned vents.</li></ul> | [MakerWorld #3736027](https://makerworld.com/en/models/3736027-waveshare-esp32-c5-wifi6-kit-slim-sma-snap-case) |
| Source Files<span class="doc-enclosure-sub">3MF &amp; OpenSCAD</span> | Pre-oriented Bambu Studio / OrcaSlicer `.3mf` plates (`SMA-ANT`, `FPC-ANT`, and `PCB-ANT`) and single customizable `case.scad` source in the SlapRF repository. | [GitHub `cases/`](https://github.com/kaack/SlapRF/tree/main/cases/waveshare_esp32_c5_wifi6_kit) |
{{< /board-only >}}

## Track Placement

Center each gate timer on the ground at the base of its gate with the antenna facing upward toward the flight path. Keep pilot pits and powered VTX benches at least 5 to 10 meters away from active gates so parked quads do not hold channel RSSI elevated.

On tight technical tracks where an adjacent lane passes right beside a gate, placing the timer inside a shallow open-top metal cup or foil-lined tray shields side-lobe RF energy so only direct overhead passes register a peak.
