---
title: "Mobile Link: descripción general"
weight: 11
---

**Mobile Link** ofrece a cualquier piloto en Android o iOS el mismo registro, selección de canal de video, cola de mangas y tiempos de vuelta hablados que la app Lua SlapRF Link, directamente en el navegador de su teléfono. No hay nada que instalar.

Puedes probar Mobile Link en tu navegador en [slaprf.link](https://slaprf.link) (elige un teléfono como dispositivo) o en la demo de [slaprf.fly](https://slaprf.fly). En la pista, los pilotos lo abren desde el timer SlapRF al escanear un código QR.

## Cuándo usar Mobile Link

- Un piloto vuela con una radio sin ExpressLRS integrado o con una radio que SlapRF Link aún no admite.
- Un piloto invitado llega a una práctica o carrera de club y quiere unirse de inmediato al escanear un código QR.
- Un piloto ya usa **Radio Link** en su radio EdgeTX y también deja su teléfono abierto en boxes para ver en grande su historial de vueltas y la clasificación. Ambos dispositivos permanecen conectados al mismo perfil de piloto a la vez.

## Las mismas pantallas que en la radio

Mobile Link sigue la app Lua pantalla por pantalla, así que los pilotos pueden pasar de la radio al teléfono sin aprender una disposición nueva:

| Modo | Pantallas |
| :--- | :--- |
| **Práctica** | **Práctica**, **Canales**, **Vueltas**, **Perfil**, **Ajustes** |
| **Carrera** | **Carrera**, **Cola** (solo en clasificatoria abierta), **Planificación**, **Clasificación**, **Perfil**, **Ajustes** |

Los pasos de inicio de sesión también coinciden con la radio: introduce tu frase de vinculación, confirma tu perfil de piloto y únete al evento activo.

## Qué pueden hacer los pilotos

| Función | Detalles |
| :--- | :--- |
| **Práctica** | Elegir o compartir un canal VTX de `5.8 GHz`, enviarlo a tu dron con **Sincronizar VTX**, ver tu última vuelta con un minigráfico de ritmo y seguir **Mejor marca personal**, **Mejor 3-consec** y **Media**. |
| **Edición de vueltas** | Toca una vuelta para anularla o restaurarla. Una vuelta anulada muestra un botón de eliminar. |
| **Carrera** | Ver tu manga asignada, tu canal y la cuenta atrás, tocar **Marcar listo**, ocupar puestos libres de **Cola** en etapas de clasificatoria abierta y seguir la **Clasificación** en vivo. |
| **Audio** | Escuchar tonos de portal, tiempos de vuelta hablados y avisos de `En espera`, `Tu turno` y `Parada de emergencia` por auriculares o por el altavoz del teléfono. Elige una voz neuronal integrada o cualquier voz de tu teléfono. |
| **Alertas del director** | Recibir alertas **Vibrar** como sonido de vibración y ventanas emergentes de **Mensaje** del director de carrera. |
| **Pantalla** | La pantalla permanece encendida mientras Mobile Link está abierto. Funciona en vertical y en horizontal. |

## Cómo funciona Sincronizar VTX desde un teléfono

Tu teléfono no transmite a tu dron. Cuando tocas **Sincronizar VTX**, SlapRF envía el canal desde el Hub SlapRF al backpack ExpressLRS de tu radio, y tu radio configura el VTX de tu dron.

Para usar **Sincronizar VTX** desde Mobile Link:

- El Hub SlapRF debe estar conectado a la app SlapRF.
- Tu perfil de piloto debe tener tu frase de vinculación ExpressLRS real.
- Tu radio debe estar encendida y dentro del alcance del Hub.

## Siguientes pasos

{{< cards cols="2" >}}
  {{< card link="../mobile-link-guide" title="Usar Mobile Link" icon="cursor-click" subtitle="Inicia sesión desde un teléfono y conoce cada pantalla de práctica y carrera." >}}
  {{< card link="../pilot-link-settings" title="Ajustes y Pilot Link" icon="adjustments" subtitle="Activa Mobile Link y muestra el código QR a los pilotos." >}}
  {{< card link="../authentication-and-pairing" title="Autenticación y vinculación de pilotos" icon="lock-closed" subtitle="Cómo funcionan el inicio de sesión, Cambiar, Cerrar sesión y Desvincular." >}}
{{< /cards >}}
