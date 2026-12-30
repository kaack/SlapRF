---
title: Control VTX en carrera
weight: 9
audience: [race_directors]
---

El control VTX en carrera está diseñado para eventos organizados donde el director de carrera quiere asegurar que cada piloto esté en el canal de video y potencia VTX asignados antes de iniciar una manga.

Al enviar los canales de la siguiente manga, SlapRF transmite el canal y la potencia asignados a la emisora ExpressLRS de cada piloto, y la emisora los reenvía por el enlace de control al VTX del dron.

## Qué necesitas

| Componente | Mínimo | Recomendado | Función |
| :--- | :--- | :--- | :--- |
| **Módulo ELRS TX de emisora** | `v3.3.0` | `v3.5.0+` | Recibe el comando de canal desde el TX Backpack y lo reenvía al dron mediante VTX Administrator. |
| **TX Backpack de emisora** | `v1.4.0` | `v1.5.9+` | Chip inalámbrico Backpack dentro del módulo de la emisora que escucha los envíos de canal del timer. |
| **Configuración VTX del dron** | Tabla de 48 canales | SmartAudio, Tramp o MSP VTX | Controladora de vuelo vinculada a la emisora del piloto con tabla VTX estándar de 48 canales configurada (`A, B, E, F, R, L`). |

## Configurar la emisora del piloto

1. Abre el script **ExpressLRS Lua** en la emisora del piloto y entra en **Backpack**.
2. Pon **Backpack** en **On**.
3. Comprueba la versión de firmware de **Backpack** mostrada en el menú. Debe ser **`1.4.0` o superior** (`1.5.9` recomendada).

> [!IMPORTANT]
> **El TX Backpack de tu emisora es un chip independiente del módulo principal ELRS TX.**
> Actualizar el firmware principal ExpressLRS TX no actualiza el TX Backpack. Muchas emisoras vienen de fábrica con firmware Backpack `1.3.x`, que ignora los envíos de canal VTX desde un cronómetro.

### Actualizar el TX Backpack de la emisora por Wi-Fi

Si la versión del Backpack de la emisora es anterior a `1.4.0`, actualízala una sola vez por Wi-Fi:

1. Abre ExpressLRS Configurator o ExpressLRS Web Flasher y selecciona la pestaña **Backpack**.
2. Elige la versión **`1.5.9`** o superior, selecciona el modelo de tu TX Backpack, elige **WIFI** como método de flasheo, deja en blanco la frase de vinculación y descarga el archivo de firmware (`.bin.gz` para emisoras `ESP8285` como Boxer, Pocket y TX16S; `.bin` para emisoras `ESP32-C3` como TX15, TX16S MK3 y GX12).
3. En la emisora, abre **ExpressLRS Lua -> WiFi Connectivity -> Enable Backpack WiFi**. Selecciona **Backpack WiFi**, no TX WiFi.
4. Conéctate a la red Wi-Fi `ExpressLRS TX Backpack` con la contraseña `expresslrs` y abre `http://10.0.0.1`.
5. Abre la pestaña **Update**, sube el archivo de firmware del paso 2 sin descomprimirlo, espera el mensaje **Update Success** y reinicia la emisora.
6. Confirma que **Backpack** esté en **On** dentro de **ExpressLRS Lua -> Backpack**. El módulo TX principal sincroniza automáticamente el Bind UID del piloto con el Backpack actualizado.

> [!TIP]
> Al dejar la frase de vinculación en blanco, un único archivo `.bin.gz` para `ESP8285` y un único archivo `.bin` para `ESP32-C3` guardados en tu teléfono sirven para actualizar la emisora de cualquier piloto en pista sin compilar para cada uno.

### Configurar la frase de vinculación de la emisora por Wi-Fi

El TX Backpack de la emisora hereda automáticamente el Bind UID del módulo principal ExpressLRS TX. Para definir o cambiar la frase de vinculación sin volver a flashear:

1. En la emisora, abre **ExpressLRS Lua -> WiFi Connectivity -> Enable WiFi** (selecciona el Wi-Fi del TX, no el del Backpack).
2. Conéctate a la red Wi-Fi `ExpressLRS TX` con la contraseña `expresslrs` y abre `http://10.0.0.1`.
3. Introduce tu frase de vinculación (**Binding Phrase**) y haz clic en **Save & Reboot**.

## Configurar pilotos en SlapRF

Puedes introducir la frase de vinculación ExpressLRS de un piloto o su Bind UID en formato decimal o hexadecimal. SlapRF convierte al instante las frases de vinculación en su Bind UID y nunca guarda ni exporta frases en texto plano. Cada piloto tiene una frase de vinculación que SlapRF usa tanto para la emisora como para las gafas.

1. Conecta tu timer SlapRF y activa la opción **Activar Enlace de radio** en **Ajustes -> SlapRF Link**.
2. En la pestaña **Pilotos** o en la **Lista de pilotos** de una práctica o carrera, haz clic en el icono **SlapRF Link** de la fila del piloto. En móvil, toca el piloto en **Pilotos** y selecciona **SlapRF Link**.
3. Introduce la frase de vinculación ExpressLRS o el Bind UID del piloto.
4. Abre la pestaña **Radio** y haz clic en **Probar envío VTX** para enviar un canal de prueba a la emisora.
5. Pide al piloto que abra **ExpressLRS Lua -> VTX Administrator** en su emisora para confirmar que el cambio de canal se aplicó.
6. Define la **Potencia al enviar VTX** específica del piloto si es necesario y haz clic en **Guardar**.

## Enviar canales VTX antes de una manga

Por defecto, SlapRF solicita `25 mW` de potencia de salida junto con el canal asignado para la carrera. Puedes cambiar ese valor predeterminado en **Ajustes -> SlapRF Link -> Envío de canal VTX** o personalizarlo por piloto.

1. Abre **Carrera -> Carrera** y selecciona la próxima manga en espera.
2. Haz clic en **Enviar canales** junto a **Iniciar manga**.
3. Revisa los pilotos y sus canales asignados. Si a un piloto le falta su UID, escribe su frase de vinculación o su Bind UID directamente en la fila.
4. Haz clic en **Enviar todo**. Si un piloto también tiene configurado Goggles Link, SlapRF cambia el canal receptor de sus gafas al mismo tiempo.

> [!IMPORTANT]
> **Bloqueo de seguridad en manga activa**: SlapRF desactiva **Enviar canales** mientras cualquier manga está en cuenta atrás o en curso para que los pilotos en vuelo nunca pierdan video.

## Notas de conexión del Hub

Los modos de Hub por USB, Bluetooth, PoE y punto de acceso Wi-Fi funcionan automáticamente con ExpressLRS Backpack. Si tu Hub se conecta a un router Wi-Fi externo de pista, configura ese router de `2.4 GHz` en el **Canal `1`**. Si el router usa otro canal, **Ajustes -> SlapRF Link** muestra una advertencia.
