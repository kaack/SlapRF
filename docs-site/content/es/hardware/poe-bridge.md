---
title: Puente Ethernet PoE
sidebar:
  exclude: true
excludeSearch: true
build:
  list: never
prev: false
next: false
---

Combina un Hub USB `ESP32-C5` independiente (`H1`) con un puente Waveshare `ESP32-P4-WIFI6-POE-ETH` (`SKU 32832`) en el portal de salida / meta hasta a `100 m` (`328 ft`) de distancia mediante Ethernet PoE `802.3af`.

{{< themed-image light="/images/slaprf-setup-poe-bridge.jpg" dark="/images/slaprf-setup-poe-bridge-dark.jpg" alt="Configuración del Puente Ethernet PoE de SlapRF" >}}

## Lista de materiales

| Pieza | Función | Fuente de ejemplo | Costo aprox. |
| :--- | :--- | :--- | ---: |
| ESP32-P4-WIFI6-POE-ETH | Conecta el Hub `H1` por USB-A a Ethernet de `100 Mbps` con alimentación PoE `802.3af` integrada en placa (`SKU 32832` Kit básico). | [Waveshare](https://www.waveshare.com/esp32-p4-wifi6-poe-eth.htm?sku=32832)<br/>[Amazon](https://www.amazon.com/ESP32-P4-WIFI6-POE-ETH-ESP32-P4-ESP32-C6-Supports-Integrated/dp/B0GFJQSN9B/?tag=oneeyefpv-20) | \$25 - \$30 |
| Timer de portal ESP32-C5 | Timer Hub `H1` en el portal de salida / meta flasheado con el firmware de Hub por cable USB. | [Piezas y montaje](../parts-and-assembly/) | \$6.90 - \$11.99 |
| Cable corto USB-A a USB-C | Cable de datos que conecta el puerto USB-A del puente con el Hub `H1`. | [USB-A a USB-C](https://www.amazon.com/s?k=short+usb-a+to+usb-c+data+cable&tag=oneeyefpv-20) | \$5 - \$8 |

## Montaje y puesta en marcha

{{% steps %}}

### Flashear el Puente PoE

Conecta el puerto **USB-C** de tu Waveshare `ESP32-P4-WIFI6-POE-ETH` a la computadora con un cable de datos USB-C y flashea la imagen del puente a continuación:

{{< web-flasher role="poe_bridge" label="Abrir Flasheador de Puente PoE" >}}

### Conectar en el portal

Desconecta el cable USB-C de programación. Conecta tu Hub USB `ESP32-C5` (`H1`) al puerto **USB-A** del `ESP32-P4-WIFI6-POE-ETH` y enchufa el cable Ethernet PoE `802.3af` al puerto **RJ45**.

### Conectar en SlapRF

Abre **Red**, selecciona **`SlapRF (Network)`** como **Sistema de cronometraje**, haz clic en **Descubrir** y pulsa **Conectar**.

{{% /steps %}}

## Carcasa

| Carcasa | Detalles de diseño | Enlace del modelo |
| :--- | :--- | :--- |
| Carcasa Puente PoE ESP32-P4 | Carcasa a medida para `ESP32-P4-WIFI6-POE-ETH` con aberturas para RJ45, USB-A, USB-C y LEDs de estado. | [MakerWorld #3645555](https://makerworld.com/en/models/3645555-waveshare-esp32-p4-wifi6-poe-eth-case) |
