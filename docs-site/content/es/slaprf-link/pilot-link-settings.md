---
title: Ajustes y Pilot Link
weight: 2
---

SlapRF Link ofrece a los pilotos tres formas de mantenerse conectados con la mesa de cronometraje desde la línea de vuelo:

- **Goggles Link** envía cuentas regresivas, tiempos de vuelta y resultados finales directo al OSD de gafas HDZero a través de un Hub SlapRF conectado.
- **Radio Link** conecta radios EdgeTX con la app Lua SlapRF Link por Wi-Fi local para que los pilotos se registren, elijan canales y escuchen sus tiempos de vuelta, y los directores de carrera operen mangas desde la línea de salida.
- **Mobile Link** permite a los pilotos abrir las mismas pantallas de registro, canales, cola y vueltas en el navegador de su teléfono escaneando un código QR en el Wi-Fi de la pista.

Puedes activar solo uno de estos enlaces o usar los tres a la vez.

## Activa los enlaces que necesitas

Abre **Ajustes -> SlapRF Link** en la app principal de SlapRF. Cada enlace tiene su propio interruptor:

- **Activar Goggles Link**: Envía avisos OSD en vivo a las gafas HDZero vinculadas. Requiere un Hub SlapRF conectado. Consulta [Cronometraje de vueltas en OSD](/docs/es/journeys/osd-lap-timing/).
- **Activar Radio Link**: Permite que las radios EdgeTX compatibles se conecten por Wi-Fi local.
- **Activar Mobile Link**: Permite que los pilotos abran Mobile Link en el navegador de su teléfono por Wi-Fi local.

## Opciones compartidas de pista

Las demás opciones en **Ajustes -> SlapRF Link** se aplican a todos los enlaces activos:

- **Dirección IP del servidor**: Muestra la dirección de red local de la app SlapRF. Comparte esta dirección con los pilotos si el Wi-Fi de tu pista bloquea el descubrimiento automático.
- **Envío de canal VTX**: Controla qué ocurre con la potencia de transmisión cuando SlapRF envía canales de manga a las radios y gafas de los pilotos. Elige **Fijar 25 mW** para exigir potencia de carrera, o **Mantener potencia VTX del piloto** para cambiar solo el canal.
- **Seguridad de alertas en vuelo**: Retiene vibraciones, mensajes y cierres de sesión remotos hasta que el piloto desarma, evitando distracciones durante el vuelo.
- **Permitir autovinculación de pilotos**: Permite que radios y teléfonos sin vincular se asocien a un perfil de piloto durante el inicio de sesión. Cuando activas **Autenticación** en Ajustes, la autovinculación se desactiva automáticamente.

## Configura la frase de vinculación de cada piloto

SlapRF usa una sola frase de vinculación ExpressLRS por piloto para identificar sus gafas, su radio y su teléfono.

1. Abre **Pilotos** en la app principal de SlapRF y haz clic en el icono **SlapRF Link** en la fila del piloto.
2. Ingresa la frase de vinculación ExpressLRS del piloto o su UID de 6 bytes.
3. Usa la pestaña **Gafas** para probar un aviso OSD, la pestaña **Radio** para probar un envío de canal VTX y la pestaña **Roles** para asignar el [rol de director](../running-events-as-director/).
4. Haz clic en **Guardar**.

> [!IMPORTANT]
> Las gafas, la radio y el teléfono deben compartir la misma frase de vinculación. Si un piloto usa una frase diferente en sus gafas, actualiza las gafas para que coincidan con su radio.

## La página de configuración Pilot Link

Al activar **Radio Link** o **Mobile Link**, aparece la página de configuración **Pilot Link** en la barra lateral de la app principal de SlapRF. Ábrela desde la mesa de cronometraje para ver quién está conectado, compartir el código QR de Mobile Link y comunicarte con los pilotos en la línea de vuelo.

- **Ver dispositivos conectados**: Cada fila de piloto muestra un icono de radio, uno de teléfono o ambos, junto con su indicativo, su canal de video y su estado de conexión en vivo.
- **Hacer vibrar a un piloto**: Reproduce una alerta breve en su radio o un sonido de vibración en su teléfono.
- **Enviar mensaje a un piloto**: Envía un texto corto de hasta 36 caracteres. El mensaje permanece en su pantalla hasta que toque **Entendido**.
- **Difundir a todos**: Envía un mismo mensaje a todas las radios y teléfonos conectados a la vez.
- **Mostrar el código QR de Mobile Link**: Haz clic en el botón **Mobile Link QR** en la esquina inferior izquierda de la página de configuración para que los pilotos escaneen y entren desde sus teléfonos.

> [!TIP]
> Deja activada **Seguridad de alertas en vuelo** durante las carreras para que las vibraciones y mensajes esperen hasta que el piloto aterrice y desarme.

## Acceso de red solo para pilotos

Cuando **Radio Link** o **Mobile Link** está activo, SlapRF abre automáticamente un puerto exclusivo para pilotos en la red Wi-Fi local. Los pilotos en el Wi-Fi de la pista pueden abrir Mobile Link en `/fly/` y consultar los datos de su radio y sus vueltas, mientras las pantallas del director de carrera permanecen privadas en la computadora de cronometraje.

Si un piloto borra `/fly/` de la dirección del navegador, SlapRF lo redirige de inmediato de vuelta a Mobile Link. El acceso remoto completo a la app del director de carrera permanece desactivado a menos que actives el uso compartido completo en red local.
