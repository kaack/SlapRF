---
title: Selección de placa y antena
weight: 1
---

Todas las placas compatibles usan la misma radio `ESP32-C5` de doble banda (`2.4 / 5 GHz`), el mismo firmware de SlapRF y bajo consumo, por lo que puedes combinarlas en la misma pista. Elige una placa según **el uso que le vayas a dar**:

1. **Tamaño y manejo**: placas diminutas para no estorbar en el portal (`XIAO C5`, `WS C5 Zero`), LEDs de estado `RGB` brillantes (todas las placas `WS` Waveshare) o placas más grandes con botones espaciados y doble puerto `USB-C` para Hubs de mesa (`WS C5 Pico`, `WS C5 WiFi6 Kit`).
2. **Entorno de pista y tipo de antena**: antenas **cerámicas** o de **pista en PCB** de baja ganancia para pistas interiores estrechas donde la baja ganancia evita interferencias entre portales, frente a antenas externas adhesivas **FPC** o de látigo vertical **SMA** para campos exteriores amplios.

Una vez elegida tu placa, continúa en [Piezas y montaje](../parts-and-assembly/) para ver opciones de batería y en [Carcasas impresas en 3D](../3d-printed-cases/) para descargar las carcasas a presión.

## Elegir una placa según el uso

`WS` en la tabla corresponde a Waveshare:

| Placa | Mejor uso y por qué elegirla | Amazon |
| :--- | :--- | :--- |
| XIAO C5<span class="doc-enclosure-sub">Seeed Studio</span> | **Opción compacta recomendada.** Incluye una antena a presión en la caja para armar un timer interior o exterior de inmediato, o cambiar a un látigo `SMA` más adelante. Usa un único LED amarillo de estado. | [XIAO C5](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20) |
| WS C5 Zero<span class="doc-enclosure-sub">Waveshare</span> | **Flexibilidad en interior y exterior.** Incluye antena cerámica integrada para montajes interiores mínimos y conector de antena externa para alcance en exteriores, además de LED RGB. | [WS C5 Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20) |
| WS C5 Mini Kit<span class="doc-enclosure-sub">Waveshare</span> | **Formato pequeño con LED RGB.** Elige el modelo PCB para un portal interior sencillo sin cables, o el modelo `-U` cuando quieras antena externa FPC o SMA. | [Modelo PCB](https://www.amazon.com/s?k=Waveshare+ESP32-C5-MINI-KIT&tag=oneeyefpv-20)<br/>[Modelo -U](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20) |
| WS C5 Pico<span class="doc-enclosure-sub">Waveshare</span> | **Manejo cómodo en mesa.** El formato Pico completo ofrece botones `RESET` y `BOOT` separados y LEDs visibles, ideal como Hub USB de mesa o equipo de préstamo para clubes. | [Modelo PCB](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico&tag=oneeyefpv-20)<br/>[Modelo -U](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico-U&tag=oneeyefpv-20) |
| WS C5 WiFi6 Kit<span class="doc-enclosure-sub">Waveshare</span> | **Portales exteriores SMA y Hubs USB de mesa.** Usa un conector `U.FL` estándar en los modelos `-U` para el que es más fácil encontrar latiguillos que el diminuto `IPEX-4`, además de doble puerto USB-C y LED RGB. | [Modelo PCB](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT&tag=oneeyefpv-20)<br/>[Modelo -U](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT-N32R8-U&tag=oneeyefpv-20) |
| WS P4 Nano WiFi6 (`KIT-B`)<span class="doc-enclosure-sub">Waveshare</span> | **Hub Ethernet PoE cableado.** Combina Ethernet, radio `ESP32-C5` integrada y un módulo PoE acoplable para llevar energía y datos hasta a `100 m` de la mesa por un solo cable. Consulta [Ethernet PoE](../poe-ethernet/). | [Waveshare (`KIT-B`)](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm?sku=35556)<br/>[WS P4 Nano](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO-WIFI6-DB+PoE&tag=oneeyefpv-20) |

<p class="doc-table-note">Los enlaces de Amazon son enlaces de afiliado que ayudan a financiar el desarrollo de SlapRF.</p>

## Elegir un tipo de antena

Cada timer `ESP32-C5` utiliza una sola antena compartida para `5.8 GHz` y `2.4 GHz`: detecta los cruces de drones en `5.8 GHz` y transmite la telemetría inalámbrica en `2.4 GHz`.

| Tipo de antena | Variante de carcasa | Mejor entorno y trazado de pista | Ejemplos de placas y kits |
| :--- | :--- | :--- | :--- |
| Cerámica integrada<span class="doc-enclosure-sub">Baja ganancia</span> | `Ceramic` | Pistas interiores estrechas de whoops y microportales donde la baja ganancia evita lecturas de carriles vecinos en la carcasa más plana posible. | [WS C5 Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20) |
| Pista en PCB integrada<span class="doc-enclosure-sub">Ganancia baja-moderada</span> | `PCB-ANT` | Gimnasios cubiertos, portales de práctica en jardín y pistas compactas (`20 a 30 m` al Hub) sin cables coaxiales que conectar. | [WS C5 Mini Kit](https://www.amazon.com/s?k=Waveshare+ESP32-C5-MINI-KIT&tag=oneeyefpv-20)<br/>[WS C5 Pico](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico&tag=oneeyefpv-20)<br/>[WS C5 WiFi6 Kit](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT&tag=oneeyefpv-20) |
| Adhesiva FPC interna<span class="doc-enclosure-sub">Ganancia moderada</span> | `FPC-ANT` | Uso polivalente en interior y pistas exteriores medianas de club. Protege la antena adhesiva de doble banda dentro de la carcasa frente a golpes de hélice. | [XIAO C5](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20)<br/>[WS C5 Mini Kit (-U)](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20)<br/>[WS C5 Pico (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico-U&tag=oneeyefpv-20)<br/>[WS C5 WiFi6 Kit (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT-N32R8-U&tag=oneeyefpv-20)<br/>[Antena FPC IPEX-1](https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&tag=oneeyefpv-20) |
| Látigo SMA externo<span class="doc-enclosure-sub">Mayor ganancia</span> | `SMA-ANT` | Campos exteriores grandes donde los Spokes están a `30 a 100+ m` del Hub, o donde la zona de pilotos queda lejos de la línea de salida / meta. | [XIAO C5](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20)<br/>[WS C5 Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20)<br/>[Kit látigo SMA U.FL](https://www.amazon.com/s?k=2.4GHz+5.8GHz+dual+band+SMA+antenna+U.FL+IPEX+pigtail&tag=oneeyefpv-20)<br/>[Kit látigo SMA IPEX-4](https://www.amazon.com/s?k=2.4GHz+5.8GHz+dual+band+SMA+antenna+MHF4+IPEX4+pigtail&tag=oneeyefpv-20) |

## Diferencias entre pistas interiores y exteriores

### Recintos interiores y portales muy juntos

En pistas interiores, los portales suelen situarse a `2 a 5 m` entre sí, las paredes y vigas metálicas reflejan las señales de video de `5.8 GHz`, y la mesa de pilotos suele estar a `5 a 20 m` de cada timer.

- **Evita lecturas cruzadas entre portales**: Las antenas de alta ganancia captan energía lateral intensa cuando un dron pasa por un carril contiguo o un portal parcial cercano, elevando el RSSI base y arriesgando falsos cruces. Las placas con **cerámica integrada** de baja ganancia ([WS C5 Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20)) y **pista en PCB integrada** ([WS C5 Mini Kit](https://www.amazon.com/s?k=Waveshare+ESP32-C5-MINI-KIT&tag=oneeyefpv-20), [WS C5 Pico](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico&tag=oneeyefpv-20), [WS C5 WiFi6 Kit](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT&tag=oneeyefpv-20)) concentran la sensibilidad junto a la abertura del portal.
- **Carcasas delgadas sin cable coaxial**: Las antenas cerámicas y de PCB integradas no tienen conectores coaxiales que puedan soltarse en un choque y caben en carcasas planas `Ceramic` y `PCB-ANT`.
- **Blindaje lateral direccional opcional**: En pistas interiores estrechas con fuertes rebotes en paredes o carriles pegados, coloca un timer compacto `WS C5 Zero`, `XIAO ESP32-C5` o `WS C5 Mini Kit` dentro de la [Caja de blindaje FSS de 5.8 GHz](../fss-shield-box/) DIY para ganar `+8.5 dB` de separación respecto a la sala sin bloquear enlaces de `2.4 GHz` por Wi-Fi, Bluetooth o OSD ExpressLRS.

### Campos exteriores y largas distancias al Hub

En pistas exteriores grandes, los portales se sitúan a `30 a 100+ m` sobre césped abierto, y la dirección de carrera suele ubicar el Hub `H1` o la mesa de pilotos lejos del portal de salida / meta.

- **Supera la absorción del suelo en `2.4 GHz`**: El césped húmedo y la tierra absorben la telemetría inalámbrica de `2.4 GHz` cuando una antena pequeña descansa plana sobre el suelo.
- **FPC interna frente a látigo SMA vertical**: Para jardines y parques medianos, una **antena adhesiva FPC interna** (`FPC-ANT`) ofrece buena apertura en `2.4 / 5 GHz` y queda protegida dentro de la carcasa. Para campos amplios o mesas de pilotos alejadas, un **látigo `SMA` externo de doble banda** (`SMA-ANT`) eleva el elemento radiante en vertical sobre el césped y maximiza el margen de enlace de `2.4 GHz` entre Hub y Spokes.

> [!TIP]
> Puedes combinar distintas placas y tipos de antena en la misma pista. Montar un látigo **`SMA-ANT`** en el Hub `H1` (en la mesa de pilotos o en el portal de salida / meta) mejora la recepción de `2.4 GHz` para todos los Spokes inalámbricos del campo, incluso si los portales parciales (`T1`-`T6`) usan carcasas compactas `FPC-ANT`, `PCB-ANT` o `Ceramic`.

## Tamaños de conector coaxial para mejoras FPC y SMA

Al pedir un latiguillo pasachasis `SMA` de doble banda (`2.4 / 5.8 GHz`, coaxial `RG1.13` de `5 a 8 cm`) o una antena adhesiva FPC de repuesto, verifica el diámetro del conector de tu placa:

| Estándar de conector | Diámetro del anillo | Placas compatibles | Antenas de ejemplo |
| :--- | :--- | :--- | :--- |
| `U.FL` / `IPEX-1` (`MHF1`) | `2.0 mm` | [XIAO C5](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20)<br/>[WS C5 Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20)<br/>[WS C5 WiFi6 Kit (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT-N32R8-U&tag=oneeyefpv-20) | [FPC IPEX-1](https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&tag=oneeyefpv-20)<br/>[Látigo SMA U.FL](https://www.amazon.com/s?k=2.4GHz+5.8GHz+dual+band+SMA+antenna+U.FL+IPEX+pigtail&tag=oneeyefpv-20) |
| `IPEX-4` (`MHF4`) | `1.5 mm` | [WS P4 Nano WiFi6](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO-WIFI6-DB&tag=oneeyefpv-20)<br/>[WS C5 Mini Kit (-U)](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20)<br/>[WS C5 Pico (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico-U&tag=oneeyefpv-20) | [FPC IPEX-4](https://www.amazon.com/s?k=2.4GHz+5.8GHz+MHF4+IPEX4+FPC+internal+antenna&tag=oneeyefpv-20)<br/>[Látigo SMA IPEX-4](https://www.amazon.com/s?k=2.4GHz+5.8GHz+dual+band+SMA+antenna+MHF4+IPEX4+pigtail&tag=oneeyefpv-20) |

> [!IMPORTANT]
> Compra siempre antenas y latiguillos de **doble banda `2.4 / 5.8 GHz`** (Wi-Fi 6). Las antenas de una sola banda de `2.4 GHz` atenúan los cruces de drones en `5.8 GHz`, y las antenas de video FPV de `5.8 GHz` debilitan la telemetría inalámbrica de `2.4 GHz`.
