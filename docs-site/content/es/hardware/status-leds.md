---
title: Patrones de LED de estado
description: "Referencia visual de destellos y colores RGB para los LEDs de estado de Hub y Spoke en timers de portal FPV SlapRF."
weight: 5
---

Cada timer de portal SlapRF utiliza su LED integrado para mostrar de un vistazo el estado de alimentación, enlace inalámbrico y posibles fallos.

{{< board-selector >}}

{{< board-only id="xiao_c5" >}}
El Seeed Studio XIAO ESP32-C5 cuenta con un único LED amarillo de estado junto al puerto USB-C:

{{< themed-image light="/images/xiao-c5-led.jpg" dark="/images/xiao-c5-led-dark.jpg" alt="Ubicación del LED de estado en Seeed Studio XIAO ESP32-C5" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
El Waveshare ESP32-C5-Zero cuenta con un LED RGB integrado debajo del botón `R` en el lado derecho de la placa:

{{< themed-image light="/images/c5-zero-led.jpg" dark="/images/c5-zero-led-dark.jpg" alt="Ubicación del LED RGB en Waveshare ESP32-C5-Zero" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
El Waveshare ESP32-C5-MINI-KIT cuenta con un LED de estado `RGB` integrado a la izquierda del puerto USB-C, encima de `RESET`:

{{< themed-image light="/images/c5-mini-kit-led.jpg" dark="/images/c5-mini-kit-led-dark.jpg" alt="Ubicación del LED de estado RGB en Waveshare ESP32-C5-MINI-KIT" >}}

> [!NOTE]
> Ignora el LED independiente de carga **`CHG`** situado a la derecha sobre `BOOT`. Lee el estado de SlapRF en el LED **`RGB`** situado sobre `RESET`.
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
El Waveshare ESP32-C5-Pico cuenta con un LED de estado `RGB` centrado justo encima del puerto USB-C:

{{< themed-image light="/images/c5-pico-led.jpg" dark="/images/c5-pico-led-dark.jpg" alt="Ubicación del LED de estado RGB en Waveshare ESP32-C5-Pico" >}}

> [!NOTE]
> Ignora los LEDs fijos rojo **`PWR`** y verde **`CHG`** situados junto al puerto USB-C. Lee el estado de SlapRF en el LED **`RGB`** centrado sobre el puerto USB-C.
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
El Waveshare ESP32-C5-WIFI6-KIT cuenta con un LED `RGB` integrado centrado entre los puertos `USB` y `UART`:

{{< themed-image light="/images/c5-wifi6-kit-led.jpg" dark="/images/c5-wifi6-kit-led-dark.jpg" alt="Ubicación del LED RGB en Waveshare ESP32-C5-WIFI6-KIT" >}}

> [!NOTE]
> Ignora los LEDs fijos rojo **`PWR`** y verde **`CHG`**. Lee el estado de SlapRF en el LED **`RGB`** centrado entre los dos puertos USB-C.
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
El Waveshare ESP32-P4-NANO-WIFI6-DB cuenta con un **LED rojo de alimentación de `5 V`** (etiquetado `USER` junto al puerto USB-C) y **LEDs de enlace y actividad Ethernet en el puerto RJ45**, sin LED RGB programable:

{{< themed-image light="/images/p4-nano-wifi6-db-led.jpg" dark="/images/p4-nano-wifi6-db-led-dark.jpg" alt="LEDs de alimentación y RJ45 en Waveshare ESP32-P4-NANO-WIFI6-DB" >}}

> [!NOTE]
> El LED rojo `USER` permanece encendido fijo siempre que haya alimentación por USB-C o PoE. Consulta el estado en vivo del Hub, los Spokes y el coprocesador de radio en las pantallas **Red** y Ethernet de la aplicación SlapRF.
{{< /board-only >}}

## Funcionamiento normal

{{< board-only id="xiao_c5" >}}
{{< led-pattern
  id="hub-active"
  title="Hub listo y activo"
  roles="Hub USB · Hub Wi-Fi · Hub Bluetooth conectado"
  summary="Un destello corto de 70 ms cada 2.0 segundos"
  timing="70 ms ON · 1930 ms OFF (ciclo de 2000 ms)"
  window="2000"
  pulses="0-70"
>}}
El Hub (`H1`) superó la autocomprobación de radio de 5.8 GHz y está listo para cronometrar. En un Hub USB o Hub Wi-Fi, este patrón comienza nada más arrancar. En un Hub Bluetooth, aparece cuando tu teléfono o portátil vinculado se conecta y autentica por Bluetooth LE.
{{< /led-pattern >}}

{{< led-pattern
  id="spoke-joined"
  title="Spoke enlazado y sincronizado"
  roles="Spoke (T1 a T6)"
  summary="Doble destello de 70 ms cada 2.0 segundos"
  timing="70 ms ON · 150 ms OFF · 70 ms ON · 1710 ms OFF (ciclo de 2000 ms)"
  window="2000"
  pulses="0-70,220-290"
>}}
El Spoke inalámbrico enganchó la baliza ESP-NOW de 2.4 GHz del Hub en los últimos `2.5 s`, sincronizó su reloj y transmite barridos RSSI de 5.8 GHz hacia el Hub.
{{< /led-pattern >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero waveshare_c5_mini_kit waveshare_c5_pico waveshare_c5_wifi6_kit" >}}
{{< led-pattern
  id="rgb-solid"
  color="green"
  title="Hub listo y activo (verde fijo)"
  roles="Hub USB · Hub Wi-Fi · Hub Bluetooth conectado"
  summary="Verde fijo (encendido continuo)"
  timing="Verde fijo mientras está listo (cero tráfico en bus RMT durante los barridos)"
  window="2000"
  pulses="solid"
>}}
El Hub (`H1`) superó la autocomprobación de radio de 5.8 GHz y está listo para cronometrar. En un Hub USB o Hub Wi-Fi, el verde fijo se enciende nada más arrancar. En un Hub Bluetooth, se ilumina en verde fijo en cuanto tu teléfono o portátil vinculado se conecta y autentica.
{{< /led-pattern >}}

{{< led-pattern
  id="rgb-solid"
  color="cyan"
  title="Spoke enlazado y sincronizado (cian fijo)"
  roles="Spoke (T1 a T6)"
  summary="Cian fijo (encendido continuo)"
  timing="Cian fijo mientras mantiene la baliza del Hub"
  window="2000"
  pulses="solid"
>}}
El Spoke inalámbrico enganchó la baliza ESP-NOW de 2.4 GHz del Hub en los últimos `2.5 s`, sincronizó su ranura TDMA y transmite barridos RSSI de 5.8 GHz. El color cian fijo distingue a los Spokes frente al verde fijo del Hub (`H1`).
{{< /led-pattern >}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
| Indicador físico / pantalla | Estado normal |
| :--- | :--- |
| **LED rojo de encendido (`USER`)** | **Rojo fijo** siempre que reciba `5 V` mediante PoE `802.3af` (módulo PoE del `KIT-B`) o `USB-C`. |
| **LEDs de enlace y actividad RJ45** | **Enlace fijo + parpadeo de actividad** al conectarse a un switch PoE, router o puerto Ethernet de `100 Mbps`. |
| **App SlapRF (`Red` y `#/poe`)** | Muestra el Hub `H1` **Activo** con barras RSSI en vivo, enlace de `100 Mbps`, dirección IPv4 y coprocesador `ESP32-C5` en línea. |
{{< /board-only >}}

## Vinculación y búsqueda

{{< board-only id="xiao_c5" >}}
{{< led-pattern
  id="ble-pairing"
  title="Hub Bluetooth: modo de vinculación (libre)"
  roles="Hub Bluetooth"
  summary="Doble parpadeo rápido cada 1.0 segundo"
  timing="80 ms ON · 100 ms OFF · 80 ms ON · 740 ms OFF (ciclo de 1000 ms)"
  window="2000"
  pulses="0-80,180-260,1000-1080,1180-1260"
>}}
El Hub Bluetooth aún no tiene ningún dispositivo vinculado y está abierto para vincularse al conectar. Abre **Red** en la aplicación SlapRF y conéctate; el primer dispositivo que se conecta reclama el Hub para evitar que espectadores cercanos tomen el control de tu timer en pista.
{{< /led-pattern >}}

{{< led-pattern
  id="waiting-1hz"
  title="Esperando enlace (parpadeo lento a 1 Hz)"
  roles="Spoke buscando · Hub Bluetooth vinculado desconectado"
  summary="Parpadeo constante a 1 Hz (ciclo de trabajo del 50%)"
  timing="500 ms ON · 500 ms OFF (ciclo de 1000 ms)"
  window="2000"
  pulses="0-500,1000-1500"
>}}
En un Spoke (`T1`-`T6`), la placa está buscando un Hub por ESP-NOW en 2.4 GHz. En un Hub Bluetooth reclamado (`H1`), la placa se anuncia por Bluetooth LE esperando a que su teléfono o portátil vinculado vuelva a conectarse.
{{< /led-pattern >}}

{{< led-pattern
  id="boot-reset"
  title="Borrar vinculación Bluetooth (mantener BOOT 3.0 s)"
  roles="Hub Bluetooth"
  summary="Encendido fijo al mantener BOOT -> ráfaga rápida de 800 ms -> modo de vinculación"
  timing="Mantener BOOT 3.0 s (fijo) -> ráfaga 60 ms ON / 60 ms OFF (800 ms) -> modo de vinculación"
  window="4800"
  pulses="300-3000,3060-3120,3180-3240,3300-3360,3420-3480,3540-3600,3660-3720,3800-3880,3980-4060"
>}}
Para vincular un Hub Bluetooth reclamado con otro teléfono o portátil, mantén pulsado el botón `BOOT` con la placa encendida. El LED amarillo permanece fijo mientras lo presionas, emite una ráfaga rápida de `800 ms` al cumplir `3.0 s` tras borrar la clave guardada y entra en modo de vinculación.
{{< /led-pattern >}}

{{< themed-image light="/images/xiao-c5-boot.jpg" dark="/images/xiao-c5-boot-dark.jpg" alt="Ubicación del botón BOOT en Seeed Studio XIAO ESP32-C5" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero waveshare_c5_mini_kit waveshare_c5_pico waveshare_c5_wifi6_kit" >}}
{{< led-pattern
  id="rgb-2hz"
  color="blue"
  title="Hub Bluetooth: modo de vinculación (parpadeo azul a 2 Hz)"
  roles="Hub Bluetooth"
  summary="Parpadeo azul a 2 Hz (250 ms ON · 250 ms OFF)"
  timing="250 ms ON · 250 ms OFF (ciclo de 500 ms)"
  window="2000"
  pulses="0-250,500-750,1000-1250,1500-1750"
>}}
El Hub Bluetooth aún no tiene ningún dispositivo vinculado y está abierto para reclamarse al conectar. Abre **Red** en la aplicación SlapRF y conéctate; el LED pasa a verde fijo una vez reclamado.
{{< /led-pattern >}}

{{< led-pattern
  id="rgb-1hz"
  color="amber"
  title="Esperando enlace (parpadeo ámbar a 1 Hz)"
  roles="Spoke buscando · Hub Bluetooth vinculado desconectado"
  summary="Parpadeo lento ámbar a 1 Hz (500 ms ON · 500 ms OFF)"
  timing="500 ms ON · 500 ms OFF (ciclo de 1000 ms)"
  window="2000"
  pulses="0-500,1000-1500"
>}}
En un Spoke (`T1`-`T6`), la placa está buscando al Hub `H1` por ESP-NOW en 2.4 GHz (pasa a cian fijo al enlazarse). En un Hub Bluetooth reclamado (`H1`), la placa se anuncia por Bluetooth LE esperando a su teléfono o portátil vinculado (pasa a verde fijo al reconectarse).
{{< /led-pattern >}}

{{< led-pattern
  id="rgb-boot-reset"
  color="blue"
  title="Borrar vinculación Bluetooth (mantener BOOT 3.0 s)"
  roles="Hub Bluetooth"
  summary="Azul fijo al mantener BOOT -> ráfaga azul de 800 ms -> vinculación a 2 Hz"
  timing="Mantener BOOT 3.0 s (azul fijo) -> ráfaga 60 ms ON / 60 ms OFF (800 ms) -> vinculación"
  window="4800"
  pulses="300-3000,3060-3120,3180-3240,3300-3360,3420-3480,3540-3600,3660-3720,3800-3880,3980-4060"
>}}
Para vincular un Hub Bluetooth reclamado con otro teléfono o portátil, mantén pulsado el botón `BOOT` con la placa encendida. El LED RGB se ilumina en azul fijo mientras lo presionas, emite una ráfaga rápida azul a los `3.0 s` al borrar la clave guardada y pasa al modo de vinculación azul a `2 Hz`.
{{< /led-pattern >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero" >}}
{{< themed-image light="/images/c5-zero-boot.jpg" dark="/images/c5-zero-boot-dark.jpg" alt="Ubicación del botón BOOT en Waveshare ESP32-C5-Zero" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_mini_kit" >}}
{{< themed-image light="/images/c5-mini-kit-boot.jpg" dark="/images/c5-mini-kit-boot-dark.jpg" alt="Ubicación del botón BOOT en Waveshare ESP32-C5-MINI-KIT" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_pico" >}}
{{< themed-image light="/images/c5-pico-boot.jpg" dark="/images/c5-pico-boot-dark.jpg" alt="Ubicación del botón BOOT en Waveshare ESP32-C5-Pico" >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_wifi6_kit" >}}
{{< themed-image light="/images/c5-wifi6-kit-boot.jpg" dark="/images/c5-wifi6-kit-boot-dark.jpg" alt="Ubicación del botón BOOT en Waveshare ESP32-C5-WIFI6-KIT" >}}
{{< /board-only >}}

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Cuando se flashea como **Hub Bluetooth**, el `ESP32-P4-NANO-WIFI6-DB` se anuncia automáticamente para vincularse tras arrancar (sin patrón de parpadeo LED). Para borrar un vínculo Bluetooth guardado y conectar otro teléfono o computadora, haz clic en **Olvidar dispositivo** en **Red** mientras estás conectado, o vuelve a flashear la placa en **Flasheador**.

{{< themed-image light="/images/p4-nano-wifi6-db-boot.jpg" dark="/images/p4-nano-wifi6-db-boot-dark.jpg" alt="Ubicación del botón BOOT en Waveshare ESP32-P4-NANO-WIFI6-DB" >}}
{{< /board-only >}}

## Diagnóstico y fallos

{{< board-only id="waveshare_p4_nano_wifi6_db" >}}
Como el `ESP32-P4-NANO-WIFI6-DB` no incluye un LED RGB programable, consulta el estado de diagnóstico directamente en la aplicación SlapRF:

| Pantalla | Qué muestra |
| :--- | :--- |
| **Red (`SlapRF (Network)` / `USB`)** | Barras RSSI de `5.8 GHz` en vivo, indicador en línea del Hub `H1` y Spokes inalámbricos vinculados (`T1` a `T6`). |
| **Ethernet / PoE (`#/poe`)** | Estado del enlace Ethernet de `100 Mbps`, dirección IPv4 activa (`DHCP`, `169.254.x.x` o estática), salud del coprocesador `ESP32-C5` integrado (en línea o actualizando) y botones de reinicio rápido para el coprocesador o el Hub PoE. |
| **Depuración (`#/debug`)** | Escaneo de espectro Raceband de `5.8 GHz` en vivo, gráfico de cascada y telemetría directa de consola (`STATUS?`, `BRIDGE?`). |
{{< /board-only >}}

{{< board-only id="xiao_c5" >}}
{{< led-pattern
  id="identify"
  title="Identificar timer (localizar mi portal)"
  roles="Todas las placas"
  summary="3 destellos rápidos de 50 ms seguidos de una pausa de 350 ms"
  timing="3 x (50 ms ON · 50 ms OFF) + 300 ms extra apagado (ciclo de 600 ms)"
  window="2000"
  pulses="0-50,100-150,200-250,600-650,700-750,800-850,1200-1250,1300-1350,1400-1450,1800-1850,1900-1950"
>}}
Se activa al pulsar **Identificar** sobre un timer en la interfaz de SlapRF para localizar qué placa física corresponde a `H1`, `T1` o `T2`. La pausa de `350 ms` entre grupos de tres destellos lo distingue del parpadeo continuo de fallo a `10 Hz`.
{{< /led-pattern >}}

{{< led-pattern
  id="diag-5hz"
  title="Flujo de espectro en vivo / depuración activo (5 Hz)"
  roles="Todas las placas"
  summary="Parpadeo rápido constante a 5 Hz"
  timing="100 ms ON · 100 ms OFF (ciclo de 200 ms)"
  window="2000"
  pulses="0-100,200-300,400-500,600-700,800-900,1000-1100,1200-1300,1400-1500,1600-1700,1800-1900"
>}}
Indica una transmisión activa de diagnóstico `LIVE` o de escaneo de espectro de banda ancha de 5.8 GHz `SCAN LIVE` por la consola USB, Wi-Fi o Bluetooth.
{{< /led-pattern >}}

{{< led-pattern
  id="fault-10hz"
  title="Fallo de autocomprobación de radio 5.8 GHz (10 Hz)"
  roles="Todas las placas"
  summary="Estroboscopio continuo rápido a 10 Hz (sin pausa)"
  timing="50 ms ON · 50 ms OFF continuo (ciclo de 100 ms)"
  window="2000"
  pulses="0-50,100-150,200-250,300-350,400-450,500-550,600-650,700-750,800-850,900-950,1000-1050,1100-1150,1200-1250,1300-1350,1400-1450,1500-1550,1600-1650,1700-1750,1800-1850,1900-1950"
>}}
La ruta de radio de 5.8 GHz del ESP32-C5 falló su comprobación de arranque o ejecución (`!rf_ok`). Desconecta la alimentación durante 5 segundos, comprueba que el suministro de `5 V` sea estable y vuelve a flashear el firmware más reciente de SlapRF si el parpadeo continúa.
{{< /led-pattern >}}
{{< /board-only >}}

{{< board-only id="waveshare_c5_zero waveshare_c5_mini_kit waveshare_c5_pico waveshare_c5_wifi6_kit" >}}
{{< led-pattern
  id="rgb-5hz"
  color="white"
  title="Identificar timer (estroboscopio blanco brillante a 5 Hz)"
  roles="Todas las placas"
  summary="Estroboscopio blanco brillante a 5 Hz (100 ms ON · 100 ms OFF)"
  timing="100 ms ON · 100 ms OFF (ciclo de 200 ms)"
  window="2000"
  pulses="0-100,200-300,400-500,600-700,800-900,1000-1100,1200-1300,1400-1500,1600-1700,1800-1900"
>}}
Se activa al pulsar **Identificar** sobre un timer en la interfaz de SlapRF para distinguir en pista qué timer físico corresponde a `H1`, `T1` o `T2`.
{{< /led-pattern >}}

{{< led-pattern
  id="rgb-2hz"
  color="purple"
  title="Flujo de espectro en vivo / depuración activo (parpadeo morado a 2 Hz)"
  roles="Todas las placas"
  summary="Parpadeo morado a 2 Hz (250 ms ON · 250 ms OFF)"
  timing="250 ms ON · 250 ms OFF (ciclo de 500 ms)"
  window="2000"
  pulses="0-250,500-750,1000-1250,1500-1750"
>}}
Indica una transmisión activa de diagnóstico `LIVE` o de escaneo de espectro de banda ancha de 5.8 GHz `SCAN LIVE` por la consola USB, Wi-Fi o Bluetooth.
{{< /led-pattern >}}

{{< led-pattern
  id="rgb-5hz"
  color="red"
  title="Fallo de autocomprobación de radio 5.8 GHz (parpadeo rojo a 5 Hz)"
  roles="Todas las placas"
  summary="Parpadeo rápido rojo a 5 Hz (100 ms ON · 100 ms OFF)"
  timing="100 ms ON · 100 ms OFF continuo (ciclo de 200 ms)"
  window="2000"
  pulses="0-100,200-300,400-500,600-700,800-900,1000-1100,1200-1300,1400-1500,1600-1700,1800-1900"
>}}
La ruta de radio de 5.8 GHz del ESP32-C5 falló su comprobación de arranque o ejecución (`!rf_ok`). Desconecta la alimentación durante 5 segundos, usa una fuente regulada de `5 V / 500 mA` y vuelve a flashear el firmware más reciente de SlapRF si el parpadeo rojo continúa.
{{< /led-pattern >}}
{{< /board-only >}}
