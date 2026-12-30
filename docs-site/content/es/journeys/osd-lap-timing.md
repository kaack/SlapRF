---
title: Tiempos de vuelta en OSD
weight: 8
aliases:
  - /es/journeys/elrs-backpack-osd/
audience: [pilots, practice_directors, race_directors]
---

SlapRF envía tiempos de vuelta en vivo y cuentas atrás de carrera desde tu timer al OSD de tus gafas mediante ExpressLRS Backpack.

## Qué necesitas

| Dispositivo | Versión mínima | Recomendada | Notas |
| :--- | :--- | :--- | :--- |
| **Goggles Backpack** | `v1.4.0` | `v1.5.9+` | Las gafas HDZero no incluyen firmware Backpack de fábrica. Flashéalo una vez antes de activarlo. |

Los avisos en OSD funcionan en gafas compatibles con OSD de ExpressLRS Backpack y han sido verificados en gafas HDZero.

## Qué ven los pilotos en su OSD

Los avisos aparecen centrados en la fila superior de la pantalla de las gafas para mantener despejado el centro de visión.

| Evento | Aviso en OSD | Duración |
| :--- | :--- | :--- |
| Ventana aleatoria de salida | `IN LESS THAN 5` | Hasta la bocina de salida |
| Cuenta atrás fija | `READY 3` -> `READY 2` -> `READY 1` | `1.0 s` por paso |
| Bocina de salida | `*** GO! ***` | `1.8 s` |
| Primer cruce de portal (práctica) | `CROSSING` | `4.0 s` |
| Holeshot | `HS  2.14` | `3.0 s` |
| Cruce de vuelta | `L1  12.34` | `4.5 s` |
| Mejor vuelta personal | `L2  11.87  PB` | `4.5 s` |
| Aviso de última vuelta | `L2  12.10  LAST` | `4.5 s` |
| Fin de manga | `1ST  3L  36.31` | `8.0 s` |
| Bandera roja o parada | `*** STOP ***` | `5.0 s` |

Puedes cambiar la fila vertical, activar o desactivar avisos individuales o apagar Goggles Link en **Ajustes -> SlapRF Link**.

## Configurar tus gafas

> [!IMPORTANT]
> **Las gafas HDZero no traen instalado de fábrica el firmware ExpressLRS Backpack.**
> Si al activar **ELRS -> Backpack** falla o aparece un UID en blanco, flashea el firmware Backpack una sola vez siguiendo estos pasos.

### Flashear el Backpack de las gafas (HDZero Goggles)

1. Abre ExpressLRS Configurator o ExpressLRS Web Flasher y selecciona la pestaña **Backpack**.
2. Selecciona la versión **`1.5.9`** o superior, elige **HDZero Goggles**, introduce tu frase de vinculación y haz clic en **Build** para descargar el archivo `.zip`.
3. Extrae el contenido del archivo `.zip` descargado.
4. Formatea una tarjeta microSD en `FAT32`. Si usas las gafas HDZero v1 originales, mantén la partición en `32 GB` o menos.
5. Crea una carpeta `ELRS` en la raíz de la tarjeta SD y copia dentro los archivos extraídos.
6. Inserta la tarjeta SD en tus gafas, abre **Firmware -> Update ELRS**, espera a que termine la actualización y reinicia.

### Activar y vincular el Backpack

1. Abre el menú de tus gafas y selecciona **ELRS**.
2. Pon **Backpack** en **On**.

Para copiar por aire la frase de vinculación de tu emisora ExpressLRS a las gafas:

1. En tus gafas, selecciona **ELRS -> Bind**.
2. En tu emisora, abre el script **ExpressLRS Lua** y selecciona **Bind**.
3. Espera unos segundos hasta que el **Bind UID** de las gafas se actualice y coincida con tu emisora.

Para configurar la frase de vinculación en las gafas sin emisora:

1. Selecciona **WiFi** dentro del menú **ELRS** de las gafas.
2. Conéctate a la red Wi-Fi `ExpressLRS Backpack` con la contraseña `expresslrs` y abre `http://10.0.0.1`.
3. Introduce la misma frase de vinculación que usas en tu emisora, haz clic en **Save** y reinicia las gafas.

## Configurar pilotos en SlapRF

Puedes introducir la frase de vinculación ExpressLRS de cada piloto o su Bind UID en formato decimal o hexadecimal. SlapRF convierte al instante las frases de vinculación en su Bind UID y nunca guarda ni exporta frases en texto plano. Cada piloto tiene una frase de vinculación que SlapRF usa para las gafas, la emisora y el teléfono, así que las gafas deben usar la misma frase que la emisora del piloto.

1. Conecta tu timer SlapRF y activa la opción **Activar enlace de gafas** en **Ajustes -> SlapRF Link**.
2. En la pestaña **Pilotos** o en la **Lista de pilotos** de una práctica o carrera, haz clic en el icono **SlapRF Link** de la fila del piloto. En móvil, toca el piloto en **Pilotos** y selecciona **SlapRF Link**.
3. Introduce la frase de vinculación ExpressLRS o el Bind UID del piloto. El campo permanece oculto por defecto; haz clic en el icono del ojo para ver lo que escribiste.
4. Enciende las gafas, abre la pestaña **Gafas** y haz clic en **Probar aviso OSD** para mostrar un aviso de vuelta de prueba en el OSD.
5. Ajusta la fila del OSD o los avisos individuales del piloto si lo necesitas y haz clic en **Guardar**.

## Notas de conexión del Hub

Los modos de Hub por USB, Bluetooth, PoE y punto de acceso Wi-Fi funcionan automáticamente con ExpressLRS Backpack. Si tu Hub se conecta a un router Wi-Fi externo de pista, configura ese router de `2.4 GHz` en el **Canal `1`**. Si el router usa otro canal, **Ajustes -> SlapRF Link** muestra una advertencia.
