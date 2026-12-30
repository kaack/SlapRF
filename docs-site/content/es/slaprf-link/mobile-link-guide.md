---
title: Usar Mobile Link
weight: 12
---

Esta página explica a los pilotos cómo abrir Mobile Link en un teléfono, iniciar sesión y usar cada pantalla. El director de carrera debe activar primero **Mobile Link**. Consulta [Ajustes y Pilot Link](../pilot-link-settings/).

## Abrir Mobile Link

1. Conecta tu teléfono a la misma red Wi-Fi o punto de acceso que el timer SlapRF.
2. Pide al director de carrera que muestre el código **QR Mobile Link** desde la página **Pilot Link**.
3. Escanea el código QR con la cámara de tu teléfono.
4. Espera a que termine la pantalla de carga.

Si no puedes escanear el código, escribe en el navegador de tu teléfono la dirección que aparece debajo del código QR. Tiene este formato: `http://192.168.1.26:8090/fly/`.

## Iniciar sesión

El inicio de sesión tiene tres pasos, igual que en la radio. El menú inferior aparece solo después de unirte a un evento.

### Paso 1: Introducir tu frase de vinculación

1. Escribe tu frase de vinculación ExpressLRS. También puedes introducir un UID de 6 bytes.
2. Toca **Continuar**, o **Entrar** si la Autenticación está activada.

Mobile Link guarda tu frase en este teléfono para que puedas saltar este paso la próxima vez.

### Paso 2: Confirmar tu perfil de piloto

- Si SlapRF encuentra un perfil de piloto con tu UID, toca **Continuar como `<Indicativo>`**.
- Si el perfil no es tuyo, toca **No soy yo**.
- Si ningún perfil tiene tu UID, toca **Buscar existente** para elegir tu indicativo de la lista, o **Crear perfil** para añadir uno nuevo. Después de elegir uno, vuelves a **Continuar como `<Indicativo>`**.

Cuando la Autenticación está activada, los pilotos no pueden elegir ni crear perfiles. Si ningún perfil tiene tu UID, la pantalla te indica que pidas al administrador que añada tu frase de vinculación a tu perfil. Consulta [Autenticación y vinculación de pilotos](../authentication-and-pairing/).

### Paso 3: Unirte al evento

- Si hay una práctica o carrera en curso, toca **Entrar a práctica** o **Entrar a carrera**.
- Si no hay nada en curso, la pantalla muestra **Sin evento activo**. Déjala abierta. Se actualiza cuando el director de carrera inicia un evento.

### Volver más tarde

Cuando vuelves a abrir Mobile Link, la pantalla **Reanudando sesión** comprueba el servidor, tu perfil y el evento activo. Toca **Reanudar** para entrar directamente, o **Asistente** para empezar de nuevo desde el paso 1.

## Moverse por la app

- **Menú inferior**: Desliza el menú hacia los lados para ver más pantallas. Toca los tres puntos (**⋮**) del borde derecho para abrir el panel con **Ajustes**, **Acerca de**, el cambio de tema y el cambio de idioma.
- **Atrás**: Usa el gesto de volver de tu teléfono o la flecha de volver arriba a la izquierda. Mobile Link retrocede una pantalla cada vez, igual que la app de la radio.
- **Barra superior**: Muestra tu color de piloto y tu indicativo, el botón del locutor y una etiqueta de estado. Toca el botón del locutor para activar o desactivar los tiempos de vuelta hablados.

## Pantallas de práctica

| Pantalla | Qué puedes hacer |
| :--- | :--- |
| **Práctica** | Ver tu última vuelta con un minigráfico de tus vueltas recientes en tu color de piloto, tu canal y tu estado en pista. Consultar **Mejor marca personal**, **Mejor 3-consec** y **Media**. Toca **Sincronizar VTX** para enviar tu canal a tu dron, o **Liberar** para dejar libre tu canal. Tus vueltas recientes aparecen debajo. |
| **Canales** | Elige una banda y luego toca un canal. Mobile Link mantiene a los demás pilotos en sus canales y muestra solo los canales de esa banda que no se solapan con canales en uso. Toca un canal ocupado para compartirlo con ese piloto. |
| **Vueltas** | Desplázate por todas tus vueltas. Toca una vuelta para anularla y tócala otra vez para restaurarla. Una vuelta anulada muestra un botón de eliminar, y eliminarla pide confirmación. Toca **Mejor** para ir a tu vuelta más rápida e **Inicio** para volver a la vuelta más reciente. |

## Pantallas de carrera

| Pantalla | Qué puedes hacer |
| :--- | :--- |
| **Carrera** | Ver tu próxima manga, canal, posición y cuenta atrás. Toca **Marcar listo** cuando estés en la línea de vuelo y **Sincronizar VTX** para enviar tu canal de carrera. Durante una manga, sigue en vivo tu número de vueltas y tus tiempos de vuelta. |
| **Cola** | Solo en etapas de clasificatoria abierta. Toca un puesto libre para unirte a una manga, o toca **Salir de la cola**. Tu celda muestra **Tú** en tu color de piloto. |
| **Planificación** | Ver todas las mangas con el piloto de cada puesto. Una barra clara en el color de cada piloto marca cada puesto. Toca **Ir a mi manga** o **Manga actual**. |
| **Clasificación** | Ver la clasificación en vivo con la línea de corte. Tu fila aparece en tu color de piloto. |

## Perfil y ajustes

- **Perfil**: Muestra tu indicativo, tu canal y tu UID ExpressLRS en formato **(Hex)** y **(Dec.)**. Toca **Cambiar** para cambiar de piloto, o **Desvincular** para quitar tu UID del perfil. Cuando la Autenticación está activada, ves **Cerrar sesión** en su lugar.
- **Ajustes**: Pon **Audio de vueltas** en **Voz**, **Pitido** o **Apagado**, y elige una **Voz del locutor**. Mobile Link dice "Locutor activado" o "Locutor desactivado" cuando cambias entre voz y los otros modos.

## Alertas del director de carrera

| Alerta | Qué pasa en tu teléfono |
| :--- | :--- |
| **Vibrar** | Tu teléfono reproduce un sonido de vibración. |
| **Mensaje** | Una ventana emergente muestra el mensaje hasta que tocas **Entendido**. |
| **Cerrar sesión** | Mobile Link te devuelve a la pantalla de perfil. |

> [!TIP]
> Mantén el volumen del teléfono alto y Mobile Link abierto. Los navegadores pausan el sonido cuando la app está en segundo plano o el teléfono está bloqueado. Mobile Link mantiene la pantalla encendida mientras está abierto.
