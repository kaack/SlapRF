---
title: Timers de terceros (FPVGate, RotorHazard y LapRF)
linkTitle: Timers de terceros
weight: 6
aliases:
  - /es/journeys/external-timers/
audience: [practice_directors, race_directors]
---

Conecta la aplicación SlapRF a timers FPVGate, RotorHazard o ImmersionRC LapRF 8-Way por Wi-Fi, Ethernet o USB manteniendo el firmware actual de tu timer.

## Elegir tu modo

Abre **Red** en la aplicación SlapRF y selecciona tu hardware en el desplegable **Sistema de cronometraje**:

| Opción del desplegable | Conexión | Hardware y cuándo elegirlo |
| :--- | :--- | :--- |
| **FPVGate (Network)** | Wi-Fi o Ethernet | [FPVGate C5MK AIO](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO), [Novacore AIO](https://fpvgate.xyz/shop?id=FPVGate-AIO) o timer DIY S3 por Wi-Fi o Ethernet en cualquier plataforma. |
| **FPVGate (USB Net)** | USB-C del S3 (`RNDIS`) | [FPVGate C5MK AIO](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO), [Novacore AIO](https://fpvgate.xyz/shop?id=FPVGate-AIO) o timer DIY S3 conectado a Windows o Linux por el puerto USB-C **S3**. |
| **FPVGate (USB Serial)** | USB serie | Placa receptora [FPVGate C5MK Standalone](https://fpvgate.xyz/c5.html) conectada a un ordenador o teléfono Android por USB-C sin placa S3. |
| **RotorHazard (Network)** | Wi-Fi o Ethernet | Servidor RotorHazard completo en la red local. |
| **RotorHazard (USB)** | USB serie | Placa de nodos RotorHazard autónoma conectada directamente por USB sin Raspberry Pi. |
| **LapRF 8-Way (Network)** | LAN Ethernet | Unidad ImmersionRC LapRF 8-Way conectada a un router de pista o switch de red. |
| **LapRF 8-Way (USB)** | USB serie | Unidad ImmersionRC LapRF 8-Way conectada directamente a tu teléfono u ordenador por USB. |

> [!NOTE]
> Mientras haya un timer conectado, el desplegable **Sistema de cronometraje** se bloquea para evitar cambios accidentales a mitad de sesión. Haz clic en **Desconectar** junto al desplegable para cambiar de sistema.

## Configuración de FPVGate

{{< tabs >}}
  {{< tab name="FPVGate (Red)" >}}
  ### FPVGate (Network)

  Usa **FPVGate (Network)** para conectar timers [FPVGate C5MK AIO](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO), [Novacore AIO](https://fpvgate.xyz/shop?id=FPVGate-AIO) y FPVGate S3 DIY por Wi-Fi o Ethernet en Windows, macOS, Linux, iOS o Android. SlapRF conecta directamente con la interfaz HTTP + Server-Sent Events (SSE) `/api/rh/*` del timer sin requerir un servidor RotorHazard.

  1. Conecta tu dispositivo a la red del timer mediante una de estas tres opciones:
     - **Punto de acceso Wi-Fi del timer**: únete a la red Wi-Fi del timer (`FPVGate_xxxx`) desde tu portátil, teléfono o tablet. El timer escucha en `192.168.4.1`. Puedes alimentarlo con una batería externa USB mientras cronometras por Wi-Fi.
     - **Red Wi-Fi de pista**: conecta uno o varios timers FPVGate en modo estación a un router Wi-Fi compartido en pista para enlazar varios portales y medir parciales (`192.168.1.x`).
     - **Ethernet (`S3-ETH`)**: conecta un timer `Waveshare ESP32-S3-ETH` a tu switch LAN o al puerto Ethernet del ordenador. Con router, el timer recibe una dirección DHCP (`192.168.x.x`). Con cable directo o switch PoE sin DHCP, el timer se asigna automáticamente una dirección Link-Local **`169.254.x.x`** (o `192.168.8.1` de respaldo) y responde por mDNS en `fpvgate.local`.
  2. Abre **Red** y selecciona **FPVGate (Network)** en **Sistema de cronometraje**.
  3. Haz clic en **Descubrir** para escanear `192.168.4.1`, `192.168.8.1`, `fpvgate.local`, enlaces Ethernet `169.254.x.x` y tu subred LAN automáticamente, o escribe la dirección IP del timer y haz clic en **Conectar**.
  4. Verifica que la tarjeta del timer muestre `10-bit C5 · 8 nodes` (para [FPVGate C5MK AIO](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO)) o `RX5808 · 1 node`, estado de reloj `Sincronizado` en microsegundos y barras RSSI en vivo de `0` a `255` (`20 Hz` con retención de pico).
  5. Opcional: activa **LED/Audio del timer** en la tarjeta para reflejar las salidas y paradas de carrera de SlapRF en los LEDs WS2812, el altavoz y la pantalla LCD del timer.
  {{< /tab >}}
  {{< tab name="FPVGate (USB Net)" >}}
  ### FPVGate (USB Net)

  Usa **FPVGate (USB Net)** al conectar un cable de datos USB-C al puerto USB-C **S3** de un timer [FPVGate C5MK AIO](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO), [Novacore AIO](https://fpvgate.xyz/shop?id=FPVGate-AIO) o FPVGate S3 DIY en **Windows** o **Linux**. El firmware S3 expone una interfaz USB Ethernet (`RNDIS`) automáticamente, por lo que no necesitas introducir ninguna dirección IP.

  1. Conecta un cable de datos USB-C al puerto USB-C **S3** del timer y enchúfalo a tu ordenador con Windows o Linux.
  2. Abre **Red** y selecciona **FPVGate (USB Net)** en **Sistema de cronometraje**.
  3. Haz clic en **Conectar USB**.
  4. Verifica que la tarjeta muestre `USB Net`, `10-bit C5 · 8 nodes` (o `RX5808 · 1 node`), reloj `Sincronizado` y barras RSSI en vivo de `0` a `255`.

  > [!NOTE]
  > macOS, iOS y Android no incluyen controladores integrados para redes USB `RNDIS` del S3. En esas plataformas, alimenta el timer por USB si lo deseas, únete a su red Wi-Fi (`FPVGate_xxxx`) y selecciona **FPVGate (Network)**.
  {{< /tab >}}
  {{< tab name="FPVGate (USB Serial)" >}}
  ### FPVGate (USB Serial)

  Usa **FPVGate (USB Serial)** al conectar directamente una placa receptora [FPVGate C5MK Standalone](https://fpvgate.xyz/c5.html) ([XIAO C5](https://fpvgate.xyz/shop?id=SeedStudio+XIAO+C5)) (o el puerto USB-C **C5** de un [FPVGate C5MK AIO](https://fpvgate.xyz/shop?id=FPVGate+C5MK+AIO) con firmware NodeMode) mediante protocolo serie binario `API 36`.

  1. Conecta un cable de datos USB-C al puerto USB-C **C5** de la placa.
  2. Abre **Red** y selecciona **FPVGate (USB Serial)** en **Sistema de cronometraje**.
  3. Haz clic en **Conectar USB** junto al desplegable y elige el puerto serie.
  4. Confirma que la tarjeta indique `Conectado`, número de nodos, RTT serie y barras RSSI en vivo de `0` a `255`. También puedes ejecutar barridos de espectro de `5180` a `5945 MHz` y gráficos de cascada en **Depuración**.
  {{< /tab >}}
{{< /tabs >}}

## Configuración de RotorHazard

{{< tabs >}}
  {{< tab name="RotorHazard (Red)" >}}
  ### RotorHazard (Network)

  Usa **RotorHazard (Network)** cuando tu timer RotorHazard ejecute un servidor Raspberry Pi por Wi-Fi o Ethernet.

  1. Abre **Red** y selecciona **RotorHazard (Network)** en **Sistema de cronometraje**.
  2. Haz clic en **Conectar** junto al desplegable para buscar servidores RotorHazard en la red local en el puerto `5000`, o introduce manualmente la IP y el puerto (por ejemplo, `192.168.1.101` y `5000`).
  3. Cuando aparezca el diálogo de acceso, introduce el usuario y contraseña de administrador de RotorHazard (por defecto `admin` / `rotorhazard`) y haz clic en **Iniciar sesión y conectar**.
  4. Verifica que la tarjeta muestre `Admin`, barras RSSI en vivo de `0` a `255` y sincronización de reloj. Asigna los canales VTX en **Pilotos** (o en una manga de **Carrera**) y vuela en **Práctica** o **Carrera**.
  {{< /tab >}}
  {{< tab name="RotorHazard (USB)" >}}
  ### RotorHazard (USB)

  Usa **RotorHazard (USB)** al conectar una placa de nodos serie RotorHazard autónoma (protocolo binario `API 36`, de 1 a 8 receptores RX5808) directamente a tu ordenador o teléfono Android por USB-C.

  1. Conecta la placa de nodos RotorHazard a tu dispositivo con un cable de datos USB.
  2. Abre **Red** y selecciona **RotorHazard (USB)** en **Sistema de cronometraje**.
  3. Haz clic en **Conectar USB** junto al desplegable, deja **Velocidad en baudios** en `Auto (115200 / 921600)` (o elige `115200` / `921600`) y selecciona el puerto serie.
  4. Confirma que la tarjeta indique `Conectado`, número de nodos, RTT serie y barras RSSI en vivo de `0` a `255`. También puedes ejecutar barridos de espectro de `5180` a `5945 MHz` y gráficos de cascada en **Depuración**.
  {{< /tab >}}
{{< /tabs >}}

## Configuración de LapRF 8-Way

{{< tabs >}}
  {{< tab name="LapRF 8-Way (Red)" >}}
  ### LapRF 8-Way (Network)

  Usa **LapRF 8-Way (Network)** cuando tu unidad LapRF 8-Way esté conectada al mismo router Wi-Fi o switch Ethernet que tu portátil, Raspberry Pi o teléfono.

  1. Abre **Red** y selecciona **LapRF 8-Way (Network)** en **Sistema de cronometraje**.
  2. Haz clic en **Conectar** junto al desplegable para descubrir unidades encendidas en `TCP :5403`, o introduce manualmente la dirección IP (por defecto `192.168.1.2`) y el puerto (`5403`).
  3. Confirma que la tarjeta muestre el voltaje de alimentación, estado de reloj `Sincronizado` y barras RSSI en vivo de `300` a `3500` en los 8 receptores. SlapRF envía automáticamente las frecuencias y umbrales de los pilotos al iniciar una sesión o manga.
  {{< /tab >}}
  {{< tab name="LapRF 8-Way (USB)" >}}
  ### LapRF 8-Way (USB)

  Usa **LapRF 8-Way (USB)** al conectar una unidad LapRF 8-Way directamente a tu portátil, Raspberry Pi o teléfono Android por USB (`115200` baudios serie CDC). Ten en cuenta que el LapRF 8-Way sigue necesitando alimentación externa de `10 V` a `25 V` DC por su conector XT60 para alimentar sus receptores RF de `5.8 GHz`.

  1. Alimenta el LapRF 8-Way con una batería LiPo por XT60 y conecta su puerto USB a tu dispositivo.
  2. Abre **Red** y selecciona **LapRF 8-Way (USB)** en **Sistema de cronometraje**.
  3. Haz clic en **Conectar USB** junto al desplegable y selecciona el puerto serie del LapRF.
  4. Confirma que la tarjeta indique voltaje de alimentación, estado de reloj `Sincronizado` y lecturas RSSI en vivo de los 8 canales.
  {{< /tab >}}
{{< /tabs >}}

## Pistas con varios timers y parciales de sector

La mayoría de los clubes coloca un timer FPVGate, RotorHazard o LapRF 8-Way de 8 canales en el portal de Salida / Meta. Si conectas dos o más timers FPVGate, RotorHazard o LapRF al mismo tiempo, abre tu sesión de **Práctica** o espacio de **Carrera**, entra en la pestaña **Pista** y arrastra cada unidad a la línea de pista en orden de vuelo para registrar parciales `S1`, `S2` y `S3`. Para instalar portales parciales inalámbricos por todo el campo sin tender cables ni routers LAN hasta cada portal, usa [timers DIY SlapRF](/docs/es/hardware/parts-and-assembly/) alimentados por batería.

## Emulador LapRF 8-Way

Cuando cronometras con hardware DIY SlapRF, FPVGate o RotorHazard en Windows, macOS, Linux o Android, abre **Ajustes -> Emulador LapRF 8-Way** para alojar un servidor local ImmersionRC LapRF 8-Way en `TCP :5403`. Otros programas compatibles con LapRF (como LiveTime) y superposiciones de retransmisión pueden conectarse al puerto `5403` para recibir los cruces de SlapRF en tiempo real. El emulador se oculta automáticamente mientras **LapRF 8-Way (Network)** o **LapRF 8-Way (USB)** está activo para evitar bucles en el puerto `5403`.
