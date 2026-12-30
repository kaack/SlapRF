---
title: Descripción general
weight: 1
---

En la mayoría de sesiones de práctica y carreras de club, los pilotos vuelan una batería, se quitan las gafas y caminan hasta un portátil en la mesa de cronometraje solo para revisar sus tiempos de vuelta, ver qué manga sigue o pulsar iniciar en la siguiente ronda.

**SlapRF Link** lleva SlapRF directamente a la pantalla de la radio EdgeTX que ya tienes en las manos, o al teléfono que llevas en el bolsillo. Tu radio o tu teléfono se conecta por Wi-Fi a la app SlapRF de la mesa para que los pilotos se registren, entren en cola y consulten sus vueltas desde su silla, mientras los directores de carrera dirigen todo el evento desde la línea de vuelo.

Puedes probar las apps de radio y de teléfono directamente en el navegador en [slaprf.link](https://slaprf.link) junto con [slaprf.app](https://slaprf.app) en otra pestaña, o abrir varias pestañas de [slaprf.link](https://slaprf.link) para simular varios pilotos a la vez.

{{< themed-image light="/images/slaprf-setup-link.jpg" dark="/images/slaprf-setup-link-dark.jpg" alt="Configuración de control desde la radio con SlapRF Link" >}}

## Tres formas de conectarse

| Enlace | Dispositivo | Ideal para |
| :--- | :--- | :--- |
| **Radio Link** | Radio EdgeTX con ExpressLRS integrado | Pilotos que quieren ver vueltas, el estado de las mangas y sincronizar el VTX en la radio que tienen en las manos, y directores que dirigen el evento desde la línea de vuelo. |
| **Mobile Link** | Cualquier navegador de teléfono en el Wi-Fi de pista | Pilotos sin una radio compatible, invitados y pilotos que quieren una pantalla más grande en boxes. |
| **Goggles Link** | HDZero Goggles con ExpressLRS Backpack | Avisos de cuenta atrás y tiempos de vuelta en el OSD mientras vuelas. |

Un piloto puede usar los tres a la vez. Cada uno identifica al piloto con la misma frase de vinculación ExpressLRS, así que todos inician sesión en el mismo perfil de piloto. Consulta [Autenticación y vinculación de pilotos](../authentication-and-pairing/).

## Cómo se conecta todo

Las radios ExpressLRS compatibles cuentan con dos chips integrados: el chip **ExpressLRS TX** y el chip **ELRS Backpack**. SlapRF Link utiliza ambos chips de forma conjunta. El Flasheador de Radio actualiza los dos chips en una sola pasada por USB y conserva intactos tu frase de vinculación y tus ajustes actuales de ExpressLRS. Copia la app Lua en tu tarjeta SD y tu radio se conectará directamente a la app SlapRF por el Wi-Fi local.

```mermaid
flowchart LR
    subgraph FlightLine["Línea de vuelo"]
        Radio["<b>Tu radio EdgeTX</b><br/>Inicio de sesión y control de carrera"]
        Phone["<b>Tu teléfono</b><br/>Mobile Link"]
    end

    subgraph Bench["Mesa de cronometraje"]
        App["<b>App SlapRF</b><br/>Teléfono, tablet o portátil"]
    end

    subgraph Track["Pista FPV"]
        Gates["<b>Timers de portal</b><br/>Salida / meta y parciales"]
    end

    Radio <-->|"Wi-Fi local"| App
    Phone <-->|"Wi-Fi local"| App
    App <-->|"BLE, Wi-Fi, USB o PoE"| Gates
```

## Para pilotos: registrarse y revisar vueltas

Cada piloto lleva su radio a la pista. La app Lua convierte esa radio en una pantalla personal de boxes y registro autónomo:

{{< themed-image light="/images/slaprf-link-pilot-screen.jpg" dark="/images/slaprf-link-pilot-screen-dark.jpg" alt="Vista My Practice del piloto en la app Lua de EdgeTX" >}}

- **Inicio de sesión automático**: Tu radio ya tiene su propia frase de vinculación de ExpressLRS. Al abrir la app Lua, SlapRF reconoce tu radio e inicia sesión en tu perfil de piloto automáticamente.
- **Registro autónomo**: Consulta la sesión de práctica o carrera activa directamente en tu radio y únete desde tu silla.
- **Tiempos de vuelta al instante**: Escucha tus tiempos de vuelta por el altavoz de la radio mientras vuelas; después aterriza, desarma y mira la pantalla para revisar cada vuelta de tu tanda junto a tu mejor marca personal (`PB`).
- **Calendario de mangas y cola de línea de vuelo**: Revisa tu próxima manga y tu canal de video asignado. Márcate como listo con `Ready` para avisar al director de carrera, o ponte directamente en la cola durante una clasificatoria abierta estilo ZippyQ desde tu radio.
- **Sincronización del canal de video con un toque**: Envía el canal de video asignado en carrera directamente desde la app Lua a tu dron.

Los pilotos sin una radio compatible tienen las mismas pantallas en el navegador del teléfono con [Mobile Link](../pilot-companion/).

## Para directores de carrera: dirigir la pista desde la línea de salida

Dirigir una carrera suele atar a una persona detrás de la mesa del portátil todo el día. Con la app Lua, el director de carrera puede dejar el portátil en la mesa, situarse en la línea de vuelo, volar sus propias mangas y controlar el evento directamente desde su radio:

{{< themed-image light="/images/slaprf-link-director-screen.jpg" dark="/images/slaprf-link-director-screen-dark.jpg" alt="Vista de control de mangas del director de carrera en la app Lua de EdgeTX" >}}

- Inicia, pausa o detén sesiones de práctica y mangas de carrera desde las plataformas de salida.
- Dispara la cuenta atrás de salida con un interruptor de la radio en cuanto todos los pilotos estén listos.
- Confirma el final de cada manga y avanza el bracket hacia la siguiente manga.

## Qué necesitas

| Requisito | Detalles |
| :--- | :--- |
| Radio | Una [radio EdgeTX compatible](../supported-radios/) con ExpressLRS integrado, incluidas las radios recientes con pantallas grandes a color y radios monocromáticas con pantalla suficiente como la RadioMaster Boxer. No se necesita para Mobile Link. |
| Teléfono | Cualquier teléfono Android o iOS con un navegador actualizado, para Mobile Link. |
| Wi-Fi local | Cualquier red Wi-Fi de `2.4 GHz` compartida con el dispositivo que ejecuta la app SlapRF, como el punto de acceso de un teléfono o portátil, el Wi-Fi de casa o el Wi-Fi del evento. |
| Instalación inicial | Unos 3 minutos en tu navegador web con el [Flasheador de Radio](../flashing-and-installation/) y un cable de datos USB-C. Mobile Link no necesita instalación. |

## Siguientes pasos

{{< cards cols="2" >}}
  {{< card link="../pilot-link-settings" title="Ajustes y Pilot Link" icon="adjustments" subtitle="Activa cada enlace y supervisa a los pilotos conectados." >}}
  {{< card link="../supported-radios" title="Radios compatibles" icon="device-mobile" subtitle="Consulta qué radios EdgeTX táctiles a color y monocromáticas funcionan con SlapRF Link." >}}
  {{< card link="../flashing-and-installation" title="Flasheo e instalación" icon="lightning-bolt" subtitle="Flashea los chips ExpressLRS TX y Backpack de tu radio e instala la app Lua desde el navegador." >}}
  {{< card link="../first-time-setup" title="Configuración inicial" icon="wifi" subtitle="Conéctate al Wi-Fi local y vincula tu radio con tu perfil de piloto." >}}
  {{< card link="../running-events-as-director" title="Dirigir eventos como director" icon="flag" subtitle="Asigna directores, abre sesiones desde la línea de vuelo y alterna entre la vista de director y la de piloto." >}}
  {{< card link="../mobile-link-guide" title="Usar Mobile Link" icon="cursor-click" subtitle="Inicia sesión desde un teléfono y conoce cada pantalla de práctica y carrera." >}}
{{< /cards >}}
