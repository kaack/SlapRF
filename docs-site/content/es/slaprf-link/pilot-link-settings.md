---
title: Ajustes y Pilot Link
weight: 2
---

Los directores de carrera activan cada parte de SlapRF Link en la app SlapRF. Después usan la página **Pilot Link** para ver cada radio y teléfono conectado y enviar alertas a los pilotos.

## Activar cada enlace

Abre **Ajustes -> SlapRF Link** en la app SlapRF. Cada enlace tiene su propio interruptor:

| Ajuste | Qué activa |
| :--- | :--- |
| **Activar enlace de gafas** | Envía avisos de cuenta atrás, tiempos de vuelta y resultados finales al OSD de las HDZero Goggles a través del Hub SlapRF. Necesita un Hub SlapRF conectado. Consulta [Tiempos de vuelta en OSD](/docs/es/journeys/osd-lap-timing/). |
| **Activar Enlace de radio** | Permite que las radios EdgeTX con la app Lua SlapRF Link se conecten por el Wi-Fi local. |
| **Activar Mobile Link** | Permite que los teléfonos en el Wi-Fi local abran Mobile Link al escanear un código QR. |

Cuando **Radio Link** o **Mobile Link** está activado, la barra lateral muestra **Pilot Link**.

### Opciones compartidas

| Ajuste | Qué hace |
| :--- | :--- |
| **Dirección IP del servidor** | Muestra la dirección que usan las radios y los teléfonos para llegar a esta app SlapRF. Da esta dirección a los pilotos si la detección automática no funciona. |
| **Envío de canal VTX** | Define la potencia predeterminada cuando SlapRF envía los canales de manga a las radios y gafas de los pilotos: **Fijar 25 mW** o **Mantener potencia VTX del piloto (solo canal)**. |
| **Seguridad de alertas en vuelo** | Retiene vibraciones, mensajes y cierres de sesión remotos hasta que el piloto desarma. |
| **Permitir autovinculación de pilotos** | Permite que radios y teléfonos sin vincular se asocien a un perfil de piloto al iniciar sesión. Cuando la **Autenticación** está activada, la autovinculación siempre está desactivada. |

### Definir la frase de vinculación de cada piloto

Cada piloto tiene **una** frase de vinculación ExpressLRS que SlapRF usa para las gafas, la radio y el teléfono.

1. Abre **Pilotos** y haz clic en el icono **SlapRF Link** de la fila del piloto.
2. Introduce la frase de vinculación ExpressLRS o el UID de 6 bytes del piloto.
3. Usa la pestaña **Gafas** para probar el aviso OSD, la pestaña **Radio** para probar un envío VTX y la pestaña **Roles** para asignar el [rol de director](../running-events-as-director/).
4. Haz clic en **Guardar**.

> [!IMPORTANT]
> Las gafas, la radio y el teléfono deben usar la misma frase de vinculación. Si un piloto configuró una frase distinta en sus gafas, debe cambiarla para que coincida con la de su radio.

## Página Pilot Link

Abre **Pilot Link** en la barra lateral para ver cada radio y teléfono que se conectó a SlapRF.

- **Dispositivos conectados**: Cada fila de piloto muestra un icono de radio, un icono de teléfono o ambos, con el indicativo, el canal y el estado de conexión del piloto.
- **Vibrar**: Reproduce una alerta corta en la radio o el teléfono de ese piloto. En los teléfonos reproduce un sonido de vibración.
- **Mensaje**: Envía un texto corto de hasta 36 caracteres. El piloto lo ve en una ventana emergente y toca **Entendido**.
- **Difundir**: Envía un mensaje a todas las radios y teléfonos en línea.
- **QR Mobile Link**: Abre un código QR que los pilotos escanean para abrir Mobile Link. El botón está en la parte inferior izquierda de la página.

> [!TIP]
> Si **Seguridad de alertas en vuelo** está activada, SlapRF entrega las vibraciones y los mensajes después de que el piloto desarma, para que las alertas no distraigan a los pilotos en el aire.

## Acceso de red solo para pilotos

Cuando **Radio Link** o **Mobile Link** está activado, SlapRF abre automáticamente un puerto para pilotos en la red local. Los dispositivos en el Wi-Fi de pista solo pueden acceder a:

- Mobile Link en `/fly/`.
- El endpoint de radio de pilotos que usan las radios y los teléfonos para sus datos.

Si un piloto borra `/fly/` de la dirección, el navegador vuelve directamente a Mobile Link. Las páginas del director de carrera y las API de gestión permanecen en el equipo de cronometraje salvo que actives el uso compartido completo en la LAN.
