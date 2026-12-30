---
title: Cómo usar Mobile Link
weight: 12
---

Escanea el código QR del director de carrera en el Wi-Fi de la pista para abrir Mobile Link en el navegador de tu teléfono, iniciar sesión en tu perfil de piloto y seguir tus prácticas o mangas de carrera desde la línea de vuelo.

Tu director de carrera debe activar primero **Mobile Link**. Consulta [Ajustes y Pilot Link](../pilot-link-settings/).

## Abre Mobile Link en tu teléfono

1. Conecta tu teléfono a la misma red Wi-Fi o punto de acceso que la computadora de cronometraje de SlapRF.
2. Pide al director de carrera que muestre el código **Mobile Link QR** desde la página de configuración **Pilot Link** en la app principal de SlapRF.
3. Escanea el código QR con la cámara de tu teléfono y espera a que termine la pantalla de carga.

Si tu cámara no puede escanear el código, escribe en el navegador la dirección impresa debajo del código QR. Tiene un formato como `http://192.168.1.26:8090/fly/`.

## Inicia sesión en tu perfil de piloto

El inicio de sesión sigue los mismos tres pasos que la app de radio EdgeTX. La barra de navegación inferior aparece en cuanto te unes a un evento.

### Paso 1: Ingresa tu frase de vinculación

1. Escribe tu frase de vinculación ExpressLRS o ingresa tu UID de 6 bytes.
2. Toca **Continuar**, o **Acceder** si la Autenticación está activada.

Mobile Link recuerda tu frase en este teléfono para que no tengas que volver a escribirla la próxima vez.

### Paso 2: Confirma tu perfil

- Si SlapRF encuentra un perfil de piloto que coincide con tu UID, toca **Continuar como `<Indicativo>`**.
- Si ese perfil pertenece a otra persona, toca **No soy yo**.
- Si aún no hay ningún perfil con tu UID, toca **Buscar existente** para elegir tu indicativo de la lista, o **Crear perfil** para añadirte. Después de elegir un perfil, vuelves a **Continuar como `<Indicativo>`**.

Cuando la Autenticación está activada, los pilotos no pueden elegir ni crear perfiles por su cuenta. Si ningún perfil coincide con tu UID, pide al administrador que añada tu frase de vinculación a tu perfil de piloto en la app principal de SlapRF. Consulta [Autenticación y vinculación de pilotos](../authentication-and-pairing/).

### Paso 3: Únete al evento activo

- Si hay una sesión de práctica o una carrera en curso, toca **Unirse a práctica** o **Unirse a carrera**.
- Si todavía no hay ningún evento en marcha, la pantalla muestra **Sin evento activo**. Deja la página abierta y se actualizará automáticamente en cuanto el director inicie una sesión.

### Al volver más tarde

La próxima vez que abras Mobile Link, la pantalla **Reanudando sesión** comprueba el servidor, tu perfil guardado y el evento activo. Toca **Reanudar** para volver directo a tu sesión, o **Configuración completa** para empezar desde el Paso 1.

## Cómo moverte por Mobile Link

- **Barra inferior**: Desliza el menú inferior hacia los lados para llegar a más pantallas. Toca los tres puntos (**⋮**) en el borde derecho para abrir el panel de **Ajustes**, **Acerca de**, el selector de tema y el selector de idioma.
- **Navegación hacia atrás**: Usa el gesto de retroceso de tu teléfono o toca la flecha atrás arriba a la izquierda para retroceder una pantalla a la vez, igual que en la radio.
- **Barra superior**: Muestra tu color e indicativo de piloto, el botón del locutor y la etiqueta con el estado actual de la pista. Toca el botón del locutor para activar o desactivar los tiempos de vuelta hablados.

## Pantallas de práctica

- **My Practice**: Muestra tu última vuelta junto a un minigráfico reciente en tu color de piloto, tu canal de video actual y el estado de la pista. Debajo puedes ver tu **Mejor marca personal**, **Mejor 3 consec.**, **Promedio** y las vueltas recientes. Toca **Sync VTX** para enviar tu canal a tu dron, o **Liberar** para soltar tu canal cuando termines de volar.
- **Canales**: Elige una banda de video y luego toca un canal. Mobile Link mantiene a los demás pilotos en sus canales asignados y muestra solo los canales de tu banda elegida que no se superponen con los ya ocupados. Toca un canal ocupado si quieres compartirlo con ese piloto.
- **Vueltas**: Desplázate por todas las vueltas registradas. Toca una vuelta para anularla y vuelve a tocarla para restaurarla. Cuando una vuelta está anulada, toca su botón de eliminar y confirma para borrarla de forma permanente. Toca **Mejor** para ir a tu vuelta más rápida, o **Inicio** para volver a la vuelta más reciente.

## Pantallas de carrera

- **My Race**: Muestra tu próxima manga, tu canal asignado, tu posición y la cuenta regresiva de salida. Toca **Marcar listo** cuando llegues a la línea de vuelo y toca **Sync VTX** para enviar tu canal de carrera a tu dron. Durante una manga, sigue aquí tu conteo y tus tiempos de vuelta en vivo.
- **Cola**: Aparece durante las etapas de Clasificatoria abierta. Toca un puesto libre para unirte a una manga, o toca **Salir de la cola** para retirarte. Tu puesto muestra **Tú** en tu color de piloto.
- **Calendario**: Lista todas las mangas y los pilotos asignados a cada una, marcados con una barra del color de cada piloto. Toca **Ir a mi manga** o **Manga actual** para ubicarte rápido.
- **Clasificación**: Muestra la tabla de posiciones en vivo y la línea de corte, con tu fila resaltada en tu color de piloto.

## Perfil y ajustes

- **Perfil**: Muestra tu indicativo, tu canal de video y tu UID ExpressLRS en formato **(Hex)** y **(Dec.)**. Toca **Cambiar** para pasar a otro piloto, o **Desvincular** para borrar tu UID del perfil. Cuando la Autenticación está activada, verás **Cerrar sesión** en su lugar.
- **Ajustes**: Configura **Audio de vueltas** en **Voz**, **Pitido** o **Apagado**, y elige una **Voz del locutor**. Mobile Link anuncia cuando activas o desactivas el locutor al cambiar entre voz y los otros modos de audio.

## Alertas del director de carrera

El director de carrera puede comunicarse contigo desde la página de configuración **Pilot Link** en la app principal de SlapRF:

- **Vibrar**: Reproduce un sonido de vibración de teléfono para que notes el aviso tanto en navegadores iOS como Android.
- **Mensaje**: Abre una ventana emergente con el mensaje del director hasta que toques **Entendido**.
- **Cerrar sesión**: Cierra la sesión en tu teléfono y te devuelve a la pantalla de perfil.

> [!TIP]
> Mantén alto el volumen de tu teléfono y deja Mobile Link abierto en pantalla. Los navegadores móviles pausan el audio si pasas la pestaña a segundo plano o bloqueas el teléfono. Mobile Link mantiene la pantalla encendida mientras está abierto.
