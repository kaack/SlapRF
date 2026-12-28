---
title: Barridos de radio y TDMA
description: "Cómo cada timer ESP32-C5 comparte su radio única en ciclos de 20 ms, coordina los Spokes mediante TDMA y sobremuestrea los canales VTX de 5.8 GHz en el chip."
weight: 3
---

Cada placa `ESP32-C5` tiene una sola radio compartida entre la detección de drones en `5.8 GHz` y la comunicación inalámbrica en `2.4 GHz`. Como no puede escuchar en `5.8 GHz` y transmitir en `2.4 GHz` al mismo instante, todos los timers de la pista siguen un calendario sincronizado de `20 ms` y sobremuestrean cada ventana de medición de `7 ms` en el propio chip.

## Cómo divide la radio cada ciclo de `20 ms`

Selecciona un modo de conexión abajo para ver cómo el Hub reparte cada ciclo de `20 ms` entre los barridos de drones en `5.8 GHz` y los enlaces en `2.4 GHz`:

{{< tabs >}}
  {{< tab name="Modo Bluetooth" >}}
  {{< radio-schedule-chart mode="ble" title="Modo Bluetooth: ciclo de radio de 20 ms" >}}

  - **`0.0 a 7.0 ms` (Medición `5.8 GHz`)**: Apaga el transmisor de `2.4 GHz` y barre los canales activos de los pilotos a `50` barridos/s.
  - **`7.0 a 10.0 ms` (Spokes `2.4 GHz`)**: Envía la baliza de sincronización y recoge lecturas a `100 Hz` de los Spokes vinculados.
  - **`10.0 a 20.0 ms` (Bluetooth `2.4 GHz` y guarda)**: Escucha en `2.4 GHz` durante `8.5 ms` las consultas Bluetooth LE, dejando `1.5 ms` para uniones de Spokes y resintonización.

  > [!TIP]
  > Sin Spokes inalámbricos vinculados, el Hub omite las ranuras TDMA de Spokes y amplía la medición de `5.8 GHz` al **`48%` del ciclo** (`9.6 ms` por cada `20 ms`), manteniendo `10.4 ms` en `2.4 GHz` para Bluetooth y descubrimiento automático de Spokes.
  {{< /tab >}}
  {{< tab name="Modo Wi-Fi" >}}
  {{< radio-schedule-chart mode="wifi" title="Modo Wi-Fi: ciclo de radio de 20 ms" >}}

  - **`0.0 a 7.0 ms` y `10.0 a 17.0 ms` (Medición `5.8 GHz`)**: Ejecuta dos barridos de `7 ms` por ciclo (`100` barridos/s) y empaqueta ambos en un solo paquete UDP de `20 ms`.
  - **`7.0 a 10.0 ms` (Spokes `2.4 GHz`)**: Envía la baliza de sincronización y recoge lecturas a `100 Hz` de los Spokes vinculados.
  - **`17.0 a 20.0 ms` (Wi-Fi `2.4 GHz` y guarda)**: Envía una ráfaga Wi-Fi de `2.0 ms` a la aplicación, dejando `1.0 ms` para uniones de Spokes y resintonización.

  > [!TIP]
  > Sin Spokes inalámbricos vinculados, el Hub omite las ranuras TDMA inactivas y amplía la medición de `5.8 GHz` al **`83%` del ciclo** (`16.6 ms` por cada `20 ms`, tasa de salto de `700 Hz`), reservando `1.4 ms` para descubrimiento de Spokes y `2.0 ms` para Wi-Fi.
  {{< /tab >}}
  {{< tab name="Modo USB" >}}
  {{< radio-schedule-chart mode="usb" title="Modo USB: ciclo de radio de 20 ms" >}}

  - **`0.0 a 7.0 ms` y `10.0 a 17.0 ms` (Medición `5.8 GHz`)**: Ejecuta dos barridos de `7 ms` por ciclo (`100` barridos/s) y transmite directamente por USB-C con cero tiempo de aire hacia la aplicación en `2.4 GHz`.
  - **`7.0 a 10.0 ms` (Spokes `2.4 GHz`)**: Envía la baliza de sincronización y recoge lecturas a `100 Hz` de los Spokes vinculados.
  - **`17.0 a 20.0 ms` (Unión de Spokes `2.4 GHz` y guarda)**: Mantiene `2.4 GHz` abierto durante `3.0 ms` para aceptar Spokes recién encendidos y enviar comandos de LED.

  > [!TIP]
  > Sin Spokes inalámbricos vinculados, el Hub omite las ranuras TDMA inactivas y amplía la medición de `5.8 GHz` al **`90%` del ciclo** (`18.0 ms` por cada `20 ms`, tasa de salto de `800 Hz`). En cuanto un Spoke se enciende y se une, el Hub vuelve de forma automática al calendario TDMA de `3.0 ms`.
  {{< /tab >}}
  {{< tab name="Modo Ethernet" >}}
  {{< radio-schedule-chart mode="eth" title="Modo Ethernet: ciclo de radio de 20 ms" >}}

  - **`0.0 a 7.0 ms` y `10.0 a 17.0 ms` (Medición `5.8 GHz`)**: El coprocesador `ESP32-C5` integrado ejecuta dos barridos de `7 ms` por ciclo (`100` barridos/s) y envía las tramas al puerto Ethernet del `ESP32-P4` con cero tiempo de aire hacia la aplicación en `2.4 GHz`.
  - **`7.0 a 10.0 ms` (Spokes `2.4 GHz`)**: Envía la baliza de sincronización y recoge lecturas a `100 Hz` de los Spokes vinculados.
  - **`17.0 a 20.0 ms` (Unión de Spokes `2.4 GHz` y guarda)**: Mantiene `2.4 GHz` abierto durante `3.0 ms` para aceptar Spokes recién encendidos y enviar comandos de LED.

  > [!TIP]
  > Sin Spokes inalámbricos vinculados, el coprocesador `ESP32-C5` integrado omite las ranuras TDMA inactivas y amplía la medición de `5.8 GHz` al **`90%` del ciclo** (`18.0 ms` por cada `20 ms`, tasa de salto de `600-800 Hz`). En cuanto un Spoke se enciende y se une, vuelve de forma automática al calendario TDMA de `3.0 ms`.
  {{< /tab >}}
{{< /tabs >}}

## División de tiempo de Spokes (TDMA)

En una pista con múltiples portales, hasta `7` timers comparten un único canal de `2.4 GHz`. Si los Spokes transmitieran en instantes aleatorios, sus paquetes chocarían en el aire e interferirían con los portales cercanos que intentan medir drones en `5.8 GHz`.

SlapRF evita colisiones mediante **TDMA (acceso múltiple por división de tiempo)**. Cada `20 ms`, todos los timers salen juntos de `2.4 GHz` para medir `5.8 GHz` en silencio de radio, y luego regresan a `2.4 GHz` en el instante `7.0 ms` para transmitir por turnos fijos de microsegundos:

{{< tdma-slot-chart title="Detalle: ventana TDMA de Spokes de 3.0 ms (7.0 a 10.0 ms)" >}}

1. **Baliza de sincronización del Hub (`7.0 a 7.3 ms`, `300 us`)**: Justo cuando termina el Barrido #1 en `7.0 ms`, `H1` emite una baliza de sincronización de `27 bytes` con la lista activa de frecuencias de `5.8 GHz` para `8 pilotos` y los ajustes de ganancia RF de cada Spoke. Cada Spoke sincroniza su reloj local de microsegundos con la llegada de esa baliza (`t_cycle = t_beacon - 7000 us`), manteniendo los `7` timers alineados sin GPS ni cables.
2. **Turnos dedicados de `400 us` por Spoke (`7.3 a 9.7 ms`)**: Cuando un Spoke se vincula, `H1` le asigna una de seis ranuras fijas de `400 us` (`T1` en `7.3 ms` hasta `T6` en `9.3 ms`). Con modulación OFDM a `6 Mbps`, el paquete de `62 bytes` de un Spoke ocupa `~160 us` en el aire y deja `~240 us` de margen silencioso de guarda antes de que transmita el siguiente Spoke.
3. **Redundancia 3x por ventana deslizante**: Aunque cada Spoke transmite una vez cada `20 ms` (`2` nuevos barridos a `100 Hz`), su paquete de `62 bytes` incluye sus **últimos `6` barridos (`60 ms` de historial)**. Cada lectura de `10 ms` viaja en `3` paquetes consecutivos, por lo que incluso dos paquetes inalámbricos perdidos seguidos no pierden ninguna muestra en los portales parciales.
4. **Ventana separada de unión (`19.0 a 19.5 ms`)**: Los Spokes recién encendidos envían solicitudes `JOIN` en ranuras escalonadas de `80 us` cerca del final del ciclo de `20 ms`, manteniendo el tráfico de descubrimiento fuera de las ranuras de datos en vivo de `7.3 a 9.7 ms`.

## Dentro de cada barrido de `7 ms` (sobremuestreo en chip)

Cada timer envía un paquete compacto a la aplicación SlapRF cada `20 ms` (`50` paquetes por segundo). Los timers USB, Ethernet, Wi-Fi y Spoke empaquetan **dos** barridos de `7 ms` en cada paquete de `20 ms` (`100 Hz`), mientras que un Hub Bluetooth empaqueta **un** barrido de `7 ms` por paquete de `20 ms` (`50 Hz`).

Un solo barrido de `7 ms` es mucho más que una captura instantánea. Haz clic en **Play** abajo, o pausa y selecciona cualquier bloque de visita, para ver cómo el `ESP32-C5` alterna entre los canales de una manga de `4 pilotos` (`R1`, `R3`, `R6`, `R8`), recoge `512` muestras en cada visita y descarta valores extremos antes de empaquetar `1 byte` por piloto:

{{< sweep-pingpong-chart title="Manga de 4 pilotos: dentro de un barrido de 5.8 GHz de 7.0 ms" >}}

Durante cada ventana de `7 ms` en `5.8 GHz`, la radio ejecuta tres pasos en el chip:

1. **`5 a 6` visitas repartidas en la ventana de `7 ms`**: Resintonizar el sintetizador analógico de `5.8 GHz` de la frecuencia de un piloto a la siguiente tarda `~68 us`. En una manga activa, la radio recorre los canales de ida y vuelta `5 a 6` veces por cada ventana de `7 ms`, con al menos `0.8 ms` de separación, para capturar las ráfagas breves de paquetes de los VTX digitales a lo largo de toda la ventana.
2. **Ráfaga corta de forma de onda de `3.2 a 12.8 us` por visita**: Una única muestra ADC de `12.5 ns` no puede distinguir a tu piloto de otro dron que transmita en un canal Raceband adyacente a `37 MHz` de distancia. Una vez sintonizada la frecuencia, cada visita captura un bloque continuo de `256` a `1,024` muestras (`3.2` a `12.8 us`) a `80 MS/s` y aplica un filtro de frecuencia en el chip (DFT) que aísla únicamente la señal de video de `~10 MHz` de ese piloto.
3. **Recorte de valores atípicos y empaquetado en `1 byte` (`0.5 dB`)**: El timer ordena en el chip las `5 a 6` lecturas de visita, descarta el valor más alto y el más bajo para eliminar transitorios de salto o caídas de sincronismo de video, promedia las visitas centrales y empaqueta la potencia de cada piloto en **`1 byte` (pasos de `0.5 dB`)**. Hasta `6` barridos viajan juntos en un paquete inalámbrico de `62 bytes` cada `20 ms`, reduciendo el tiempo de aire sin perder precisión de cronometraje.

| Pilotos | Muestras / Visita | Visitas / `7 ms` | Muestras totales / Piloto |
| :---: | :---: | :---: | :---: |
| `1` | `1,024` | `5 a 6` | `5,120 a 6,144` |
| `2 a 4` | `512` | `5` | `2,560` |
| `5 a 8` | `256` | `5` | `1,280` |

Consulta [Filtrado de señal y anuncios](../signal-filtering/) para ver cómo la aplicación SlapRF recibe estas lecturas empaquetadas en tu teléfono u ordenador, elimina el retardo de suavizado y activa los anuncios de voz.
