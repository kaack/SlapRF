---
title: Ethernet PoE
weight: 6
---

La alimentación a través de Ethernet (PoE) envía energía y red cableada a tu portal de salida / meta por un único cable de red de hasta 100 metros. Olvídate de cargar o cambiar baterías en el portal.

SlapRF utiliza el lote [**Waveshare ESP32-P4-NANO-WIFI6-DB-KIT-B**](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm?sku=35556) para montajes PoE cableados. Este kit integra un puerto Ethernet, una radio ESP32-C5 de 5.8 GHz y un módulo PoE acoplable. También se enlaza de forma inalámbrica con timers Spoke a batería en otros portales para cronometrar parciales de sector.

{{< themed-image light="/images/slaprf-setup-poe.jpg" dark="/images/slaprf-setup-poe-dark.jpg" alt="Configuración de Ethernet PoE en SlapRF" >}}

## Lista de materiales

La placa consume menos de `2 W`, por lo que cualquier switch o inyector PoE estándar `802.3af` alimenta el portal durante toda la jornada.

| Pieza | Función | Fuente de ejemplo | Costo aprox. |
| :--- | :--- | :--- | ---: |
| ESP32-P4-NANO-WIFI6-DB-KIT-B | Lote con `ESP32-P4-NANO-WIFI6-DB`, módulo acoplable `802.3af` `PoE Module (C)`, separadores M2 y antena de doble banda `IPEX-4`. Un solo cable PoE entra directo al puerto `RJ45`. | [Waveshare (`KIT-B`)](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm?sku=35556)<br/>[Amazon](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO-WIFI6-DB+PoE&tag=oneeyefpv-20)<br/>[Wiki de la placa](https://www.waveshare.com/wiki/ESP32-P4-NANO-WIFI6-DB) | \$25 - \$29 |
| Switch o inyector PoE 802.3af | Suministra energía y red de `100 Mbps` desde la mesa de pilotos por un único cable Ethernet. | [Switch PoE](https://www.amazon.com/s?k=5+port+802.3af+poe+switch&tag=oneeyefpv-20)<br/>[Inyector PoE](https://www.amazon.com/s?k=802.3af+poe+injector&tag=oneeyefpv-20) | \$15 - \$28 |
| Cable Cat5e o Cat6 | Lleva energía y Ethernet de `100 Mbps` entre la mesa de pilotos y el portal de salida / meta (hasta `100 m`). | [Cat6 exterior](https://www.amazon.com/s?k=outdoor+cat6+ethernet+cable&tag=oneeyefpv-20) | \$10 - \$25 |

<p class="doc-table-note">Los enlaces de Amazon son enlaces de afiliado que ayudan a financiar el desarrollo de SlapRF.</p>

## Montaje y puesta en marcha

{{% steps %}}

### Conectar la antena y el módulo PoE acoplable

Encaja la antena adhesiva `IPEX-4` (`MHF4`) de `2.4 / 5 GHz` incluida en el conector del módulo `ESP32-C5-MINI-1U` integrado. Presiona el **`PoE Module (C)`** sobre el cabezal amarillo `PoE` de 4 pines y el cabezal `5V/GND` de 2 pines, y asegúralo con los separadores de latón M2 incluidos (consulta [Piezas y montaje](../parts-and-assembly/?board=waveshare_p4_nano_wifi6_db) para ver el diagrama de conectores).

{{< themed-image light="/images/p4-nano-wifi6-db-antenna.jpg" dark="/images/p4-nano-wifi6-db-antenna-dark.jpg" alt="Conector de antena IPEX-4 del Waveshare ESP32-P4-NANO-WIFI6-DB" >}}

### Flashear el firmware de Hub Ethernet

Conecta el puerto **USB-C** superior (`USB & Power`) del `ESP32-P4-NANO-WIFI6-DB` a tu computadora con un cable de datos USB-C. Haz clic en **Abrir Flasheador de Firmware** abajo (que preselecciona **Hub -> Placa P4 + C5 -> Ethernet**) y pulsa **Flashear H1 por USB**:

{{< web-flasher role="poe_timer" >}}

Cuando termine la escritura del `ESP32-P4`, mantén el cable USB-C conectado durante unos `10 a 15 segundos` mientras la placa actualiza automáticamente su coprocesador de radio `ESP32-C5` integrado.

### Conectar el cable PoE en el portal

Desconecta el cable USB-C de programación y conecta el cable Cat5e o Cat6 desde tu switch o inyector PoE `802.3af` directamente al puerto **RJ45** de la placa en el portal de salida / meta. Comprueba que se enciendan el LED rojo de alimentación `USER` y los LEDs de enlace del puerto RJ45, y abre **Red** en la aplicación SlapRF conectada a la misma red:

1. Ajusta **Sistema de cronometraje** en **`SlapRF (Network)`**.
2. Haz clic en **Descubrir**, selecciona el Hub PoE detectado y haz clic en **Conectar**.
3. Confirma que el Hub `H1` aparezca como **Activo** con barras de RSSI en vivo.

{{% /steps %}}

## Direcciones IP y Ethernet directo (`169.254.x.x`)

El `ESP32-P4-NANO-WIFI6-DB` usa DHCP de forma predeterminada y recurre a una IP automática de enlace local RFC 3927 (`169.254.x.x/16`) cuando no detecta ningún router DHCP en el cable Ethernet:

| Configuración | IPv4 asignada | Cómo conectarse |
| :--- | :--- | :--- |
| **Router DHCP** | Subred del router (por ejemplo `192.168.1.x` o `10.0.0.x`) | Haz clic en **Descubrir** en **Red** (`UDP :5480`), o escribe `<ip>:5480` manualmente. |
| **Cable directo** | **`169.254.x.x`** (`255.255.0.0` Auto-IP local sin router o con un switch PoE no gestionado) | Haz clic en **Descubrir** en **Red**. Tu computadora o adaptador Ethernet USB-C se asigna automáticamente una dirección `169.254.x.x` compatible tras 5 a 15 segundos. |
| **IP estática** | IPv4 personalizada (por ejemplo `192.168.10.50`) | Conéctate una vez con **Descubrir**, abre la pestaña de gestión Ethernet en SlapRF, cambia el **Modo IPv4** a **Estática** y haz clic en **Guardar y aplicar**. |

> [!TIP]
> Al conectarte mediante **`SlapRF (Network)`**, aparece una pestaña de hardware Ethernet (`#/poe`) en la barra de navegación para consultar la dirección IPv4 activa y el enlace de `100 Mbps`, asignar una IPv4 estática permanente, reiniciar el coprocesador de radio `ESP32-C5` integrado o reiniciar el Hub PoE a distancia.
