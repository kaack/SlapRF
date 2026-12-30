---
title: Autenticación y vinculación de pilotos
weight: 3
---

**Radio Link**, **Mobile Link** y **Goggles Link** usan tu **frase de vinculación ExpressLRS** para reconocerte y asociar tu equipo con tu perfil de piloto. El funcionamiento del inicio de sesión, la vinculación y el cierre de sesión depende de si la opción **Autenticación** está desactivada o activada en la aplicación principal de SlapRF.

## Una sola frase de vinculación en todo tu equipo

SlapRF guarda una frase de vinculación ExpressLRS por piloto y la usa en tus gafas, tu radio y tu teléfono:

- Mantén la misma frase de vinculación ExpressLRS en tu radio y en tus gafas, e ingresa esa misma frase al iniciar sesión en **Mobile Link**.
- Como tu radio y tu teléfono usan la misma frase de vinculación, ambos dispositivos pueden permanecer conectados a tu perfil de piloto al mismo tiempo.

> [!TIP]
> Cuando la **Autenticación** está desactivada, los pilotos que no vuelan con ExpressLRS pueden escribir cualquier frase personal de 6 o más caracteres en **Mobile Link** para registrarse y seguir sus vueltas en el teléfono. **Goggles Link** y **Sync VTX** requieren una frase de vinculación ExpressLRS real.

## Modo abierto frente a modo autenticado

- **Modo abierto (Autenticación desactivada, predeterminado)**: Ideal para noches de práctica y carreras informales de club donde cada piloto se registra por su cuenta. Los pilotos ingresan su frase de vinculación (o usan la que ya está en su radio) y luego eligen su indicativo de la lista o crean un perfil nuevo. Si quieres evitar que dispositivos nuevos reclamen perfiles por su cuenta, desactiva **Permitir autovinculación de pilotos** en **Ajustes -> SlapRF Link**.
- **Modo autenticado (Autenticación activada)**: Ideal para carreras gestionadas donde el director de carrera controla la lista de pilotos. En **Ajustes**, un usuario y contraseña de administrador protegen la app principal de SlapRF, mientras que los pilotos inician sesión en su radio o teléfono con la **frase de vinculación ExpressLRS** guardada en su perfil de piloto por el director de carrera.

### Cómo iniciar sesión cuando la autenticación está activada

1. Abre **Mobile Link** en tu teléfono o **SlapRF Link** en tu radio.
2. Ingresa tu frase de vinculación ExpressLRS (en una radio se carga automáticamente desde la radio) y toca **Acceder**.
3. Si el director de carrera ya guardó tu frase de vinculación en tu perfil de piloto, toca **Continuar como `<Indicativo>`** para unirte al evento activo.
4. Si tu frase de vinculación aún no está en ningún perfil, la pantalla muestra **Tu perfil aún no está en SlapRF**. Pide al director de carrera que abra **Pilotos** en la app principal de SlapRF, haga clic en **SlapRF Link** en tu fila, escriba tu frase de vinculación y haga clic en **Guardar**.
5. Tu teléfono o radio en espera detecta la coincidencia de inmediato y te permite pasar al evento.

## Vincular, cambiar, cerrar sesión y desvincular

- **Vincular** (solo en modo abierto): Asocia tu frase de vinculación con el perfil de piloto que elegiste para que SlapRF te reconozca automáticamente la próxima vez.
- **No soy yo** (en la pantalla `Continuar como <Indicativo>`): Permite que otra persona use el dispositivo. En modo abierto te deja elegir otro perfil de piloto; cuando la Autenticación está activada te devuelve a la pantalla de acceso.
- **Cambiar** (en **Perfil** cuando la Autenticación está desactivada): Te retira de la práctica o carrera activa mientras mantiene tu frase de vinculación asociada a tu perfil de piloto para la próxima vez.
- **Cerrar sesión** (en **Perfil** cuando la Autenticación está activada): Te retira de la práctica o carrera activa y borra la frase guardada del navegador del teléfono, pero conserva tu frase de vinculación en tu perfil de piloto de SlapRF para que puedas volver a iniciar sesión más tarde.
- **Desvincular** (en **Perfil** cuando la Autenticación está desactivada): Te retira del evento, libera tu canal de video de práctica y elimina tu frase de vinculación de ese perfil de piloto en SlapRF. Úsalo si elegiste el indicativo equivocado o le prestaste tu radio a otro piloto.

### Por qué Desvincular se oculta cuando la autenticación está activada

Cuando la **Autenticación** está activada, la frase de vinculación guardada en tu perfil de piloto en SlapRF funciona como tu contraseña de piloto, y los pilotos no pueden volver a vincularse por su cuenta. Si se eliminara de tu perfil, quedarías sin acceso hasta que el director de carrera volviera a escribir tu frase de vinculación en **Pilotos**. Por ese motivo, SlapRF oculta **Desvincular** cuando la Autenticación está activada y muestra **Cerrar sesión** en su lugar.

> [!IMPORTANT]
> Si ya tienes mangas en una carrera activa, tocar **Cambiar**, **Cerrar sesión** o **Desvincular** pide confirmación primero. Retirarte de una carrera en curso abandona tus mangas restantes y te marca como **No completó (`DNC`)**.

## Unirse a eventos activos

Los pilotos en **Mobile Link** y **Radio Link** solo se unen a un evento mientras haya una sesión de práctica o una carrera en curso:

- Si todas las sesiones del servidor están en pausa, sin iniciar o finalizadas, la pantalla espera en **Sin evento activo**.
- En cuanto el director de carrera inicia o reanuda una sesión, la pantalla cambia a **Unirse a práctica** o **Unirse a carrera**.
- Los pilotos con el [rol de director](../running-events-as-director/) en una radio EdgeTX siguen viendo las sesiones en pausa y en borrador en **Select Event** para poder iniciarlas desde la línea de vuelo.
