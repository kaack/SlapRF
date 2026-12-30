---
title: Resumen
weight: 1
audience: [pilots, race_directors, practice_directors]
---

En la mayoría de las prácticas y carreras de club, los pilotos vuelan una tanda, se quitan las gafas y caminan hasta la computadora de la mesa de cronometraje solo para revisar sus tiempos de vuelta, ver qué manga sigue o pulsar Iniciar en la siguiente ronda.

**SlapRF Link** lleva SlapRF directo a la pantalla de la radio EdgeTX que ya tienes en las manos o al teléfono en tu bolsillo. Tu radio o teléfono se conecta por Wi-Fi a la app SlapRF en la mesa para que los pilotos se registren, se anoten en la cola y revisen sus vueltas desde su silla, mientras los directores de carrera operan todo el evento desde la línea de vuelo.

Puedes probar las apps de radio y teléfono directo en tu navegador en [slaprf.link](https://slaprf.link) junto con [slaprf.app](https://slaprf.app) en otra pestaña, o abrir varias pestañas de [slaprf.link](https://slaprf.link) para simular a varios pilotos a la vez.

{{< tabs >}}
  {{< tab name="Radio Link (Radio EdgeTX)" >}}
  {{< themed-image light="/images/slaprf-setup-link.jpg" dark="/images/slaprf-setup-link-dark.jpg" alt="Configuración de control por radio con SlapRF Link" >}}
  {{< /tab >}}
  {{< tab name="Mobile Link (Teléfono o tableta)" >}}
  {{< themed-image light="/images/slaprf-setup-mobile-link.jpg" dark="/images/slaprf-setup-mobile-link-dark.jpg" alt="Configuración de teléfono y tableta con SlapRF Mobile Link" >}}
  {{< /tab >}}
{{< /tabs >}}

## Tres formas de conectarse

SlapRF Link funciona con tres tipos de equipo de piloto:

- **Radio Link**: Conecta radios EdgeTX compatibles con ExpressLRS integrado por Wi-Fi local para que los pilotos vean sus vueltas y sincronicen canales VTX desde su radio, y los directores operen mangas desde la línea de salida.
- **Mobile Link**: Abre las mismas pantallas de piloto en el navegador de cualquier teléfono conectado al Wi-Fi de la pista. Es ideal para invitados, pilotos sin una radio compatible o cualquiera que prefiera una pantalla más grande en boxes.
- **Goggles Link**: Envía avisos de cuenta regresiva, tiempos de vuelta y resultados finales directo al OSD de gafas HDZero mediante un Hub SlapRF conectado.

Un piloto puede usar los tres al mismo tiempo. SlapRF reconoce cada dispositivo con la misma frase de vinculación ExpressLRS, así que todos inician sesión en el mismo perfil de piloto. Consulta [Identidad y vinculación de pilotos](../authentication-and-pairing/).

## Cómo funciona todo en conjunto

Las radios ExpressLRS compatibles tienen dos chips internos: el chip **ExpressLRS TX** y el chip **ELRS Backpack**. SlapRF Link usa ambos chips en conjunto. El Flasheador de radio actualiza los dos chips en un solo paso por USB y conserva tu frase de vinculación y tus ajustes de ExpressLRS intactos. Carga la app Lua en tu tarjeta SD y tu radio se conectará directo a la app SlapRF por Wi-Fi local.

```mermaid
flowchart LR
    subgraph FlightLine["Línea de vuelo"]
        Radio["<b>Tu radio EdgeTX</b><br/>Acceso de piloto y control de carrera"]
        Phone["<b>Tu teléfono</b><br/>Mobile Link"]
    end

    subgraph Bench["Mesa de cronometraje"]
        App["<b>App SlapRF</b><br/>Teléfono, tableta o portátil"]
    end

    subgraph Track["Pista FPV"]
        Gates["<b>Timers de portal</b><br/>Salida / Meta y parciales"]
    end

    Radio <-->|"Wi-Fi local"| App
    Phone <-->|"Wi-Fi local"| App
    App <-->|"BLE, Wi-Fi, USB o PoE"| Gates
```

## Para pilotos: regístrate y consulta tus vueltas

Cada piloto lleva su radio a la pista. La app Lua convierte esa radio en una pantalla personal de boxes y un punto de registro autónomo:

{{< themed-image light="/images/slaprf-link-pilot-screen.jpg" dark="/images/slaprf-link-pilot-screen-dark.jpg" alt="Vista My Practice del piloto en la app Lua de EdgeTX" >}}

- **Inicio de sesión automático**: Tu radio ya tiene su propia frase de vinculación ExpressLRS. Cuando abres la app Lua, SlapRF reconoce tu radio e inicia sesión en tu perfil de piloto automáticamente.
- **Registro autónomo**: Ve la sesión de práctica o la carrera activa directo en tu radio y únete desde tu silla.
- **Vueltas al instante**: Escucha tus tiempos de vuelta por el altavoz de la radio mientras vuelas; al aterrizar y desarmar, mira la pantalla para revisar cada vuelta de tu tanda junto a tu mejor marca personal.
- **Calendario de mangas y cola de vuelo**: Consulta tu próxima manga y tu canal de video asignado. Márcate como **Listo** para que el director sepa que puede encolarte, o anótate tú mismo en la cola durante una clasificatoria abierta estilo ZippyQ directo desde tu radio.
- **Sincronización de canal de video en un toque**: Envía tu canal de video de carrera directo desde la app Lua a tu dron.

Los pilotos sin una radio compatible tienen las mismas pantallas en el navegador del teléfono con [Mobile Link](../pilot-companion/).

## Para directores de carrera: controla la pista desde la línea de salida

Organizar una carrera suele dejar a una persona atrapada tras una computadora todo el día. Con la app Lua, el director de carrera puede dejar la computadora en la mesa, pararse en la línea de vuelo, volar sus propias mangas y llevar el cronograma directo desde su radio:

{{< themed-image light="/images/slaprf-link-director-screen.jpg" dark="/images/slaprf-link-director-screen-dark.jpg" alt="Vista de control de manga del director de carrera en la app Lua de EdgeTX" >}}

- Inicia, pausa o detiene sesiones de práctica y mangas de carrera desde los bloques de salida.
- Lanza la cuenta regresiva con solo accionar un interruptor cuando todos los pilotos estén listos.
- Confirma los resultados de la manga y avanza el bracket a la siguiente manga.

## Qué necesitas

| Requisito | Detalles |
| :--- | :--- |
| Radio | Una [radio EdgeTX compatible](../supported-radios/) con ExpressLRS integrado, incluidas radios modernas con pantalla táctil a color y radios monocromáticas con pantalla amplia como la RadioMaster Boxer. No es necesaria para Mobile Link. |
| Teléfono | Cualquier teléfono Android o iOS con un navegador actual, para Mobile Link. |
| Wi-Fi local | Cualquier red Wi-Fi de `2.4 GHz` compartida con el dispositivo que ejecuta la app SlapRF, como un punto de acceso de teléfono, un portátil, el Wi-Fi de casa o el Wi-Fi del evento. |
| Instalación inicial | Unos 3 minutos en tu navegador web con el [Flasheador de radio](../flashing-and-installation/) y un cable de datos USB-C. Mobile Link no requiere instalación. |

## Siguientes pasos

{{< cards cols="2" >}}
  {{< card link="../pilot-link-settings" title="Ajustes y Pilot Link" icon="adjustments" subtitle="Activa Goggles Link, Radio Link y Mobile Link, y gestiona los pilotos conectados." >}}
  {{< card link="../supported-radios" title="Radios compatibles" icon="device-mobile" subtitle="Comprueba qué radios EdgeTX con pantalla táctil a color y monocromática funcionan con SlapRF Link." >}}
  {{< card link="../flashing-and-installation" title="Flasheo e instalación" icon="lightning-bolt" subtitle="Flashea los chips ExpressLRS TX y Backpack de tu radio y carga la app Lua desde tu navegador." >}}
  {{< card link="../first-time-setup" title="Configuración inicial" icon="wifi" subtitle="Conecta tu radio EdgeTX o tu teléfono al Wi-Fi de la pista y vincula tu perfil de piloto." >}}
  {{< card link="../running-events-as-director" title="Dirigir eventos como director" icon="flag" subtitle="Asigna directores, abre sesiones desde la línea de vuelo y alterna entre Vista de director y Vista de piloto." >}}
  {{< card link="../mobile-link-guide" title="Cómo usar Mobile Link" icon="cursor-click" subtitle="Inicia sesión desde tu teléfono y conoce cada pantalla de Práctica y Carrera." >}}
{{< /cards >}}
