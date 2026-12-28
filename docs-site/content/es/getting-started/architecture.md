---
title: Arquitectura y modos
weight: 1
---

SlapRF separa el software de cronometraje en tu teléfono o portátil de los pequeños sensores de 5.8 GHz situados en los portales. Esto mantiene el hardware de pista simple y económico mientras ofrece control completo de la carrera en la mesa de pilotos.

## Descripción del sistema

Cada timer de portal escucha las señales activas de video de drones en 5.8 GHz y transmite la intensidad de señal a tu teléfono o portátil. La aplicación SlapRF filtra esa señal en vivo, detecta pases por portal, calcula tiempos de vuelta y parciales, anuncia resultados por voz y guarda tus sesiones.

```mermaid
flowchart LR
    subgraph Bench["Mesa de pilotos"]
        App["<b>SlapRF App</b><br/>Teléfono o portátil"]
    end

    subgraph Track["Pista FPV"]
        H1["<b>Hub</b><br/>Portal de salida / meta"]
        T1["<b>Spoke 1</b><br/>Portal parcial"]
        T2["<b>Más Spokes</b><br/>Hasta 6 portales parciales"]
    end

    App <-->|"BLE, Wi-Fi, USB o PoE"| H1
    H1 <-->|"2.4 GHz<br/>Inalámbrico"| T1
    H1 <-->|"2.4 GHz<br/>Inalámbrico"| T2
```

## Modos de conexión del Hub

Toda pista SlapRF utiliza un timer principal **Hub** conectado a tu teléfono o portátil, más hasta 6 timers **Spoke** opcionales en otros portales para medir parciales. Todos los modos de Hub admiten vueltas con un solo portal y parciales con múltiples portales, y todos los Spokes ejecutan el mismo firmware sin importar el modo de Hub elegido.

Cambia entre las pestañas siguientes para comparar cómo se conecta cada modo de Hub:

{{< tabs >}}
  {{< tab name="Modo Bluetooth" >}}
  El modo Bluetooth elimina todos los cables entre la pista y la mesa de pilotos mientras mantiene tu teléfono o portátil conectado a su red Wi-Fi o datos móviles habituales.

  Coloca un Hub alimentado por batería en el portal de salida / meta y conéctate desde tu teléfono, tableta o portátil mediante Bluetooth. Los timers Spoke opcionales en otros portales se enlazan con el Hub de forma inalámbrica.

  {{< themed-image light="/images/slaprf-setup-ble.jpg" dark="/images/slaprf-setup-ble-dark.jpg" alt="Modo Bluetooth de SlapRF" >}}

  | Especificación | Modo Bluetooth |
  | :--- | :--- |
  | Opción en el flasheador | `Bluetooth` |
  | Enlace con el host | Bluetooth LE |
  | Tasa de barrido del Hub | `50 Hz` |
  | Tasa de barrido del Spoke | `100 Hz` |
  | Placas compatibles | Las 6 placas DIY de timer de portal |
  | Alimentación del Hub | Batería o batería externa USB |
  | Ubicación del Hub | Portal de salida / meta |
  | Máx. portales en pista | Hasta `7` |
  | Acceso a internet | Activo por Wi-Fi normal o datos móviles |
  | Retardo del enlace | `15-20 ms` |
  {{< /tab >}}
  {{< tab name="Modo punto de acceso Wi-Fi" >}}
  El modo punto de acceso Wi-Fi opera el Hub de forma inalámbrica en el portal de salida / meta a la tasa completa de barrido de `100 Hz` sin requerir un router de campo.

  Flashea el Hub con **Create Hotspot** en el [Flasheador de firmware](../../hardware/flashing/) y aliméntalo en el portal de salida / meta. Conecta tu dispositivo a la red Wi-Fi del timer, abre **Red**, selecciona **`SlapRF (Wi-Fi)`** y toca **Conectar**.

  {{< themed-image light="/images/slaprf-setup-wifi-ap.jpg" dark="/images/slaprf-setup-wifi-ap-dark.jpg" alt="Modo punto de acceso Wi-Fi de SlapRF" >}}

  | Especificación | Modo punto de acceso Wi-Fi |
  | :--- | :--- |
  | Opción en el flasheador | `Create Hotspot` |
  | Enlace con el host | Punto de acceso del timer en `2.4 GHz` |
  | Tasa de barrido del Hub | `100 Hz` |
  | Tasa de barrido del Spoke | `100 Hz` |
  | Placas compatibles | Las 6 placas DIY de timer de portal |
  | Alimentación del Hub | Batería o batería externa USB |
  | Ubicación del Hub | Portal de salida / meta, alcance de `10-15 m` |
  | Máx. portales en pista | Hasta `7` |
  | Acceso a internet | Sin conexión en dispositivos solo Wi-Fi |
  | Retardo del enlace | `8-20 ms` |
  {{< /tab >}}
  {{< tab name="Modo red Wi-Fi" >}}
  El modo red Wi-Fi une el Hub a un router Wi-Fi existente de `2.4 GHz` para que tu teléfono, tableta o portátil conserve acceso completo a la red local y a internet.

  Flashea el Hub con **Join Wi-Fi Network** en el [Flasheador de firmware](../../hardware/flashing/), introduce tus credenciales Wi-Fi y aliméntalo en el portal de salida / meta. En un dispositivo conectado a ese mismo router, abre **Red**, selecciona **`SlapRF (Wi-Fi)`** y toca **Conectar**.

  {{< themed-image light="/images/slaprf-setup-wifi-sta.jpg" dark="/images/slaprf-setup-wifi-sta-dark.jpg" alt="Modo red Wi-Fi de SlapRF" >}}

  | Especificación | Modo red Wi-Fi |
  | :--- | :--- |
  | Opción en el flasheador | `Join Wi-Fi Network` |
  | Enlace con el host | Router Wi-Fi compartido de `2.4 GHz` |
  | Tasa de barrido del Hub | `100 Hz` |
  | Tasa de barrido del Spoke | `100 Hz` |
  | Placas compatibles | Las 6 placas DIY de timer de portal |
  | Alimentación del Hub | Batería o batería externa USB |
  | Ubicación del Hub | Portal de salida / meta, dentro del alcance del router |
  | Máx. portales en pista | Hasta `7` |
  | Acceso a internet | Activo mediante el router Wi-Fi compartido |
  | Retardo del enlace | `8-20 ms` |
  {{< /tab >}}
  {{< tab name="Modo USB" >}}
  El modo USB conecta el Hub directamente a tu portátil o dispositivo Android mediante un cable de datos USB-C para lograr el menor retardo posible.

  Tu portátil o dispositivo Android alimenta el Hub por USB sin necesidad de batería. Coloca timers Spoke alimentados por batería en los portales de la pista, o coloca el propio Hub en el portal de salida / meta si el cable USB alcanza.

  {{< themed-image light="/images/slaprf-setup.jpg" dark="/images/slaprf-setup-dark.jpg" alt="Modo USB de SlapRF" >}}

  | Especificación | Modo USB |
  | :--- | :--- |
  | Opción en el flasheador | `USB cable` |
  | Enlace con el host | Cable de datos USB-C |
  | Tasa de barrido del Hub | `100 Hz` |
  | Tasa de barrido del Spoke | `100 Hz` |
  | Placas compatibles | Las 6 placas DIY de timer de portal |
  | Alimentación del Hub | Puerto USB del dispositivo host |
  | Ubicación del Hub | Mesa de pilotos o portal de salida / meta |
  | Máx. portales en pista | Hasta `7` |
  | Acceso a internet | Activo por Wi-Fi, Ethernet o red móvil del host |
  | Retardo del enlace | `< 0.2 ms` |
  {{< /tab >}}
  {{< tab name="Modo red PoE" >}}
  El modo red PoE lleva alimentación y Ethernet por cable hasta `100 m` al portal de salida / meta mediante un solo cable de red.

  Flashea una placa `Waveshare ESP32-P4-NANO-WIFI6-DB-KIT-B` como Hub **Ethernet** y aliméntala desde un [switch PoE](../../hardware/poe-ethernet/) en la mesa. El portal de salida / meta no necesita batería y los timers Spoke opcionales se enlazan de forma inalámbrica desde otros portales.

  {{< themed-image light="/images/slaprf-setup-poe.jpg" dark="/images/slaprf-setup-poe-dark.jpg" alt="Modo PoE de SlapRF" >}}

  | Especificación | Modo red PoE |
  | :--- | :--- |
  | Opción en el flasheador | `Ethernet` |
  | Enlace con el host | Ethernet PoE por cable a `100 Mbps` |
  | Tasa de barrido del Hub | `100 Hz` |
  | Tasa de barrido del Spoke | `100 Hz` |
  | Placas compatibles | `Waveshare ESP32-P4-NANO-WIFI6-DB-KIT-B` |
  | Alimentación del Hub | Cable Ethernet PoE `802.3af` |
  | Ubicación del Hub | Portal de salida / meta, cable de hasta `100 m` |
  | Máx. portales en pista | Hasta `7` |
  | Acceso a internet | Activo por Wi-Fi del host o router LAN |
  | Retardo del enlace | `< 0.5 ms` |
  {{< /tab >}}
{{< /tabs >}}

Consulta [Barridos de radio y TDMA](../../timing-accuracy/radio-sweeps/) para ver de forma interactiva cómo la radio del timer divide el tiempo entre la detección de drones en 5.8 GHz y la comunicación inalámbrica en 2.4 GHz. Durante esa misma ventana de `2.4 GHz`, el Hub también puede enviar tiempos de vuelta en vivo y cambios de canal VTX directamente a las gafas de los pilotos y emisoras ExpressLRS; consulta [Tiempos de vuelta en OSD](../../journeys/osd-lap-timing/) y [Control de VTX en carrera](../../journeys/vtx-control/).

> [!TIP]
> **¿Qué modo debes elegir?**
> - **Bluetooth**: La configuración inalámbrica más rápida en un teléfono o tableta sin cambiar de red Wi-Fi.
> - **Wi-Fi**: Muestreo inalámbrico más rápido a `100 Hz` en el portal de salida / meta. Usa **Create Hotspot** en campo abierto o **Join Wi-Fi Network** cuando haya un router de `2.4 GHz` cerca.
> - **USB o PoE**: La mejor opción para pistas permanentes y carreras organizadas donde priman la alimentación por cable y la mínima latencia.
