---
title: Flashear firmware
description: "Flashea el firmware de Hub (Ethernet, USB, Wi-Fi, Bluetooth) y Spoke (T1-T6) de SlapRF por USB-C desde Chrome, Edge o la aplicación SlapRF para Android."
weight: 4
---

Flashea el firmware de Hub y Spoke en tus placas de timer directamente desde esta página por USB-C, o desde la pantalla **Flasheador** dentro de la aplicación SlapRF. No necesitas instalar programas ni controladores adicionales.

{{< board-selector >}}

## Flasheador en el navegador

{{< board-only id="xiao_c5" >}}
Conecta tu Seeed Studio XIAO ESP32-C5 a la computadora con un cable de datos USB-C y abre esta página en Chrome, Edge u Opera para flashear. También puedes flashear desde la pantalla **Flasheador** de la aplicación SlapRF:
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
Conecta tu Waveshare ESP32-C5-Zero a la computadora con un cable de datos USB-C y abre esta página en Chrome, Edge u Opera para flashear. También puedes flashear desde la pantalla **Flasheador** de la aplicación SlapRF:
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
Conecta tu Waveshare ESP32-C5-MINI-KIT a la computadora con un cable de datos USB-C y abre esta página en Chrome, Edge u Opera para flashear. También puedes flashear desde la pantalla **Flasheador** de la aplicación SlapRF:
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
Conecta tu Waveshare ESP32-C5-Pico a la computadora con un cable de datos USB-C y abre esta página en Chrome, Edge u Opera para flashear. También puedes flashear desde la pantalla **Flasheador** de la aplicación SlapRF:
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
Conecta tu Waveshare ESP32-C5-WIFI6-KIT a la computadora con un cable de datos USB-C enchufado al puerto **`USB`** junto a **`RST`** (no en `UART`), y abre esta página en Chrome, Edge u Opera para flashear. También puedes flashear desde la pantalla **Flasheador** de la aplicación SlapRF:
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Conecta tu Waveshare ESP32-P4-NANO-WIFI6-DB a la computadora con un cable de datos USB-C enchufado al puerto superior **`USB & Power`**, y abre esta página en Chrome, Edge u Opera para flashear. También puedes flashear desde la pantalla **Flasheador** de la aplicación SlapRF:
{{< /board-only >}}

{{< web-flasher >}}

> [!WARNING]
> Conecta solo una placa de timer a la vez mientras flasheas. Varias placas en un concentrador USB sin alimentación propia pueden provocar caídas en la línea de `5 V` e interrumpir la escritura.

## Antes de flashear

| Requisito | Detalles |
| :--- | :--- |
| Dispositivo compatible | **Flasheador** integrado en la aplicación SlapRF para Android o escritorio, o Chrome, Edge u Opera de escritorio para el flasheador web superior. |
| Cable de datos USB-C | Conéctalo directamente al puerto USB de tu computadora o teléfono. Evita cables de solo carga y concentradores USB sin alimentación. |
| Versiones coincidentes | Al actualizar el firmware, vuelve a flashear tanto el Hub como todos los Spokes para que su protocolo inalámbrico coincida. Los Spokes usan un único firmware universal para todos los modos de Hub. |

## Pasos de flasheo

{{< board-only id="xiao_c5" >}}
{{% steps %}}

### Abrir el flasheador

Haz clic en **Abrir Flasheador de Firmware** arriba para iniciar el asistente de firmware.

### Seleccionar rol y conexión

1. Elige **Hub** para tu timer principal de salida / meta, o **Spoke** para un portal parcial adicional.
2. Elige **Placa C5** o haz clic en **Detección automática**.
3. Deja la placa en **Detección automática** o selecciona **Seeed Studio XIAO ESP32-C5**. Para un Hub, elige el modo de conexión. Para un Spoke, elige una etiqueta de portal de `T1` a `T6`.

### Flashear por USB

Haz clic en **Flashear por USB**, selecciona el puerto serie USB en la ventana del navegador y haz clic en **Conectar**. El proceso termina en unos 20 segundos sin mantener pulsado el botón `BOOT`.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
{{% steps %}}

### Abrir el flasheador

Haz clic en **Abrir Flasheador de Firmware** arriba para iniciar el asistente de firmware.

### Seleccionar rol y antena

1. Elige **Hub** para tu timer principal de salida / meta, o **Spoke** para un portal parcial adicional.
2. Elige **Placa C5** o haz clic en **Detección automática**.
3. Deja la placa en **Detección automática** o selecciona **Waveshare ESP32-C5-Zero**, elige el modo de conexión del Hub o la etiqueta del Spoke, y ajusta la **antena de 5.8 GHz** en **Cerámica integrada** o **U.FL / IPEX externa** según tu antena física.

### Flashear por USB

Haz clic en **Flashear por USB**, selecciona el puerto serie USB en la ventana del navegador y haz clic en **Conectar**. El proceso termina en unos 20 segundos sin mantener pulsado el botón `BOOT`.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
{{% steps %}}

### Abrir el flasheador

Haz clic en **Abrir Flasheador de Firmware** arriba para iniciar el asistente de firmware.

### Seleccionar rol y conexión

1. Elige **Hub** para tu timer principal de salida / meta, o **Spoke** para un portal parcial adicional.
2. Elige **Placa C5** o haz clic en **Detección automática**.
3. Deja la placa en **Detección automática** o selecciona **Waveshare ESP32-C5-MINI-KIT**, y elige el modo de conexión del Hub o la etiqueta del Spoke. Tanto el modelo con antena PCB como el modelo `-U` con antena externa usan el mismo firmware.

### Flashear por USB

Haz clic en **Flashear por USB**, selecciona el puerto `USB JTAG/serial debug unit` en la ventana del navegador y haz clic en **Conectar**. El proceso termina en unos 20 segundos sin mantener pulsado el botón `BOOT`.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
{{% steps %}}

### Abrir el flasheador

Haz clic en **Abrir Flasheador de Firmware** arriba para iniciar el asistente de firmware.

### Seleccionar rol y conexión

1. Elige **Hub** para tu timer principal de salida / meta, o **Spoke** para un portal parcial adicional.
2. Elige **Placa C5** o haz clic en **Detección automática**.
3. Deja la placa en **Detección automática** o selecciona **Waveshare ESP32-C5-Pico**, y elige el modo de conexión del Hub o la etiqueta del Spoke. Tanto el modelo con antena PCB como el modelo `-U` con antena externa usan el mismo firmware.

### Flashear por USB

Haz clic en **Flashear por USB**, selecciona el puerto `USB JTAG/serial debug unit` en la ventana del navegador y haz clic en **Conectar**. El proceso termina en unos 20 segundos sin mantener pulsado el botón `BOOT`.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
{{% steps %}}

### Abrir el flasheador

Conecta tu cable de datos USB-C al puerto **`USB`** situado junto a **`RST`** (deja `UART` desconectado) y haz clic en **Abrir Flasheador de Firmware** arriba.

### Seleccionar rol y conexión

1. Elige **Hub** para tu timer principal de salida / meta, o **Spoke** para un portal parcial adicional.
2. Elige **Placa C5** o haz clic en **Detección automática**.
3. Deja la placa en **Detección automática** o selecciona **Waveshare ESP32-C5-WIFI6-KIT**, y elige el modo de conexión del Hub o la etiqueta del Spoke. Tanto el modelo con antena PCB como el modelo `-U` con antena externa usan el mismo firmware.

### Flashear por USB

Haz clic en **Flashear por USB**, selecciona el puerto `USB JTAG/serial debug unit` en la ventana del navegador y haz clic en **Conectar**. El proceso termina en unos 20 segundos sin mantener pulsado el botón `BOOT`.

{{% /steps %}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
{{% steps %}}

### Abrir el flasheador

Conecta tu cable de datos USB-C al puerto superior **`USB & Power`** de tu Waveshare ESP32-P4-NANO-WIFI6-DB y haz clic en **Abrir Flasheador de Firmware** arriba.

### Seleccionar rol y enlace del Hub

1. Elige **Hub** para tu timer principal de salida / meta, o **Spoke** para un portal parcial adicional.
2. Elige **Placa P4 + C5** o haz clic en **Detección automática**.
3. Deja la placa en **Detección automática** o selecciona **Waveshare ESP32-P4-NANO-WIFI6-DB**. Para un Hub, elige **Ethernet** para portales PoE, o selecciona otro modo de conexión.

### Flashear por USB y esperar la sincronización del coprocesador

Haz clic en **Flashear por USB**, selecciona el puerto `USB Single Serial` en la ventana del navegador y haz clic en **Conectar**. Mantén el cable USB-C conectado de 10 a 15 segundos tras finalizar la escritura para que la placa actualice automáticamente su radio `ESP32-C5` integrada.

{{% /steps %}}
{{< /board-only >}}

## Ajustes de Hub Wi-Fi

Si eliges **Crear punto de acceso** o **Unirse a red Wi-Fi** para un Hub, el Paso 3 muestra dos campos Wi-Fi que se graban directamente en el firmware:

| Opción | Nombre de red Wi-Fi | Contraseña de red Wi-Fi |
| :--- | :--- | :--- |
| **Crear punto de acceso** | Nombre predefinido (`SlapRF-H1-xxxx`, hasta `32` caracteres). Edítalo si quieres un nombre personalizado. | Contraseña WPA2 opcional (`8` a `39` caracteres), o déjalo vacío para una red abierta. Solo admite un cliente conectado a la vez. |
| **Unirse a red Wi-Fi** | Nombre obligatorio de la red del router de `2.4 GHz` (`32` caracteres máx.). En la app de escritorio, usa la flecha desplegable para elegir una red Wi-Fi cercana de `2.4 GHz`, o escríbelo manualmente. | Contraseña WPA2 (`8` a `39` caracteres) del router de `2.4 GHz`, o déjalo vacío si la red es abierta. |

## Referencia de LEDs

Al terminar el flasheo, la placa se reinicia automáticamente e indica su rol y estado de enlace mediante el LED integrado. Abre [Patrones de LED de estado](../status-leds/) para consultar las animaciones en vivo y códigos de estado de tu placa.
