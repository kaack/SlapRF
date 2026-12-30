---
title: Identidad y vinculación de pilotos
weight: 3
audience: [pilots, race_directors, practice_directors]
---

SlapRF identifica a los pilotos en **Goggles Link**, **Radio Link** y **Mobile Link** mediante una sola **frase de vinculación ExpressLRS**.

## Cómo identifica SlapRF a los pilotos

Todo piloto de ExpressLRS elige una frase de vinculación para su enlace de radio. SlapRF usa esa misma frase para asociar el equipo del piloto con su perfil en el servidor de cronometraje:

- Una sola frase de vinculación ExpressLRS conecta las gafas HDZero, la radio EdgeTX y el navegador del teléfono o tableta de un piloto con el mismo perfil de piloto.
- Como la radio y el teléfono comparten esa frase de vinculación, un piloto puede mantener **Radio Link** y **Mobile Link** conectados a su perfil al mismo tiempo.
- Los pilotos deben configurar la misma frase de vinculación en su radio y en sus gafas para que los avisos OSD de **Goggles Link** y los envíos de canal de **Sync VTX** lleguen a su equipo.

> [!TIP]
> En sesiones abiertas, los pilotos que no vuelan con ExpressLRS pueden introducir cualquier frase personal de 6 o más caracteres en **Mobile Link** para registrarse y seguir sus vueltas en el teléfono. **Goggles Link** y **Sync VTX** requieren una frase de vinculación ExpressLRS real.

## Vinculación en modo abierto (predeterminado)

Por defecto, SlapRF funciona en **Modo abierto** para noches de práctica autónomas y carreras informales de club. Cada piloto vincula su propia radio o teléfono la primera vez que se conecta:

1. Abre **SlapRF Link** en tu radio EdgeTX o abre **Mobile Link** en el navegador de tu teléfono.
2. Carga tu frase de vinculación desde la radio, o escríbela en tu teléfono y toca **Continuar**.
3. Si SlapRF ya tiene un perfil asociado a tu frase de vinculación, toca **Continuar como `<Indicativo>`**.
4. Si es tu primera visita, selecciona **Buscar existente** para elegir tu indicativo en la lista, o **Crear perfil** para añadir un perfil de piloto nuevo, y luego confirma **Continuar como `<Indicativo>`**.

### Gestionar tu perfil vinculado

Una vez vinculado en modo abierto, puedes gestionar qué piloto está activo en tu radio o teléfono:

- **No soy yo** (en la tarjeta de confirmación `Continuar como <Indicativo>`): Te permite seleccionar o vincular otro perfil de piloto en ese dispositivo.
- **Cambiar** (en la pestaña **Perfil**): Te retira de la práctica o carrera activa mientras mantiene tu frase de vinculación asociada a tu perfil de piloto para la próxima vez.
- **Desvincular** (en la pestaña **Perfil**): Te retira del evento, libera tu canal de video de práctica y elimina tu frase de vinculación de ese perfil de piloto en SlapRF. Usa **Desvincular** si vinculaste el indicativo equivocado o prestaste tu radio a otro piloto.

> [!IMPORTANT]
> Si ya tienes mangas en una carrera activa, tocar **Cambiar** o **Desvincular** pide confirmación primero. Abandonar una carrera en curso cede tus mangas restantes y te marca como **No completó (`DNC`)**.

## Unirse a un evento activo

Tras confirmar tu perfil de piloto, te unes a la sesión que esté en marcha en la pista:

- Cuando hay una sesión de práctica o una carrera activa, toca **Unirse a práctica** o **Unirse a carrera**.
- Cuando todas las sesiones del servidor están en pausa o sin iniciar, la pantalla espera en **Sin evento activo** y se actualiza automáticamente en cuanto el director de carrera inicia una sesión.
- Los pilotos con el [rol de director](../running-events-as-director/) en una radio EdgeTX también pueden abrir sesiones en pausa o en borrador desde **Select Event** para iniciarlas desde la línea de vuelo.

## Modo abierto frente a modo autenticado

SlapRF ofrece dos modos de acceso según cómo se organice el evento:

- **Modo abierto (predeterminado)**: Los pilotos vinculan sus propios dispositivos, eligen o crean su indicativo y se registran por su cuenta. Los organizadores también pueden desactivar **Permitir autovinculación de pilotos** en **Ajustes -> SlapRF Link** si prefieren asignar los perfiles en la mesa de cronometraje sin activar una cuenta completa de administrador.
- **Modo autenticado**: Pensado para carreras gestionadas y redes Wi-Fi públicas. Un usuario y una contraseña de administrador protegen la app principal de SlapRF, la autovinculación se desactiva automáticamente y los pilotos inician sesión con la frase de vinculación ExpressLRS que el director de carrera guardó en su perfil.

Para eventos gestionados, consulta:

- **Para directores de carrera y organizadores**: [Activar la autenticación](/docs/es/journeys/authentication/)
- **Para pilotos**: [Iniciar sesión con autenticación](../pilot-authentication/)
