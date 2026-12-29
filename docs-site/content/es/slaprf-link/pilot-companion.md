---
title: Mobile Link (App móvil para pilotos)
weight: 9
---

**Mobile Link** ofrece a cualquier piloto en Android o iOS el mismo registro autónomo de **SlapRF Link**, selección de canal de video, cola de mangas y tiempos de vuelta hablados directamente en el navegador de su teléfono.

Puedes probar Mobile Link en línea en [slaprf.fly](https://slaprf.fly) junto con [slaprf.app](https://slaprf.app) y [slaprf.link](https://slaprf.link) en pestañas separadas del navegador.

## Cuándo usar Mobile Link

- Un piloto vuela con una radio compacta o un sistema sin ExpressLRS y quiere registrarse por su cuenta, entrar en la cola ZippyQ y escuchar sus vueltas con el teléfono en el bolsillo.
- Un piloto invitado llega a una práctica o carrera de club y quiere unirse al instante escaneando un código QR con la cámara de su teléfono.
- Un piloto ya usa **Radio Link** en su radio EdgeTX y también deja su teléfono abierto en boxes para revisar su historial de vueltas y la clasificación. Ambos dispositivos pueden permanecer conectados al mismo puesto de piloto a la vez.

## Cómo conectarse en la pista

1. En la laptop, tablet o teléfono de cronometraje, activa **Mobile Link** en **Ajustes -> SlapRF Link**.
2. Abre **Pilot Link** en la barra lateral y pulsa **QR Mobile Link**.
3. Conecta el teléfono del piloto a la misma red Wi-Fi de pista o punto de acceso que usa el timer SlapRF.
4. Escanea el código QR con la cámara del teléfono para abrir `http://<timer-ip>:8090/fly/`.
5. Escribe tu **frase de vinculación ExpressLRS** (o cualquier clave personal de 6 o más caracteres si no usas ExpressLRS) y toca **Continuar**. Tu navegador calcula localmente el UID de 6 bytes sin enviar la frase como cabecera de identidad.
6. Reclama tu indicativo en la lista o toca **Añadir piloto** para crear y reclamar un puesto nuevo.

## Qué pueden hacer los pilotos

| Modo | Funciones en Mobile Link |
| :--- | :--- |
| **Práctica** | Elegir o compartir un canal VTX de `5.8 GHz`, marcar estado en vuelo o en boxes, ver **Última vuelta**, **Mejor**, **3 consec.** y **Promedio**, y anular o eliminar tus propias vueltas en **Historial**. |
| **Carrera** | Ver tu manga asignada, canal y reloj de cuenta regresiva, marcarte **Listo**, elegir puestos libres de **ZippyQ** en **Cola** y seguir la **Clasificación** en vivo. |
| **Audio de bolsillo** | Escuchar tonos de cruce de baja latencia, tiempos de vuelta hablados, avisos de récord personal y alertas de `En espera`, `Tu turno` y `Parada de emergencia` por auriculares o altavoz. |

## Aislamiento de red solo para pilotos

Cuando **Mobile Link** está activado, SlapRF abre automáticamente un puerto aislado para pilotos en la red local:

- Los teléfonos en el Wi-Fi de pista solo pueden acceder a `/fly/` y al endpoint binario de pilotos (`/v1/radio/*`).
- Si alguien borra `/fly/` de la dirección URL, el servidor redirige de inmediato de vuelta a `/fly/`.
- Las pantallas del director de carrera y las rutas administrativas `/v1/*` permanecen restringidas al equipo de cronometraje salvo que se active explícitamente el servidor LAN completo.

Para consultar cómo funcionan el acceso con frase ExpressLRS, la vinculación, **Cambiar**, **Cerrar sesión** y **Desvincular** cuando la **Autenticación** está activada o desactivada, consulta [Autenticación y vinculación de pilotos](../authentication-and-pairing/).
