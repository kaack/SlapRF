---
title: Activar la autenticación
weight: 10
audience: [race_directors, practice_directors]
---

Activa **Autenticación** cuando quieras proteger los controles del director de carrera con una cuenta de administrador y limitar el acceso de pilotos a la lista que tú gestionas.

## Cuándo activar la autenticación

- **Deja la autenticación desactivada** en prácticas individuales, noches de práctica informales y encuentros de club donde cada piloto vincula su propia radio o teléfono y se registra por su cuenta.
- **Activa la autenticación** en torneos oficiales, redes Wi-Fi compartidas del recinto o configuraciones con `-lan` donde espectadores y pilotos comparten la red con tu computadora de cronometraje y no deben editar brackets, cambiar reglas de pista ni reclamar el indicativo de otros pilotos.

## Qué protege la autenticación

Activar la autenticación cambia el acceso en dos superficies:

- **App principal de SlapRF**: Solicita tu usuario y contraseña de administrador antes de abrir las pantallas del director de carrera, y exige esas credenciales en las peticiones de la API REST y MCP.
- **Radio Link y Mobile Link**: Desactiva automáticamente la autovinculación y la creación de perfiles. Cada piloto inicia sesión en su radio o teléfono con la frase de vinculación ExpressLRS que guardas en su perfil de piloto.

## Cómo activar la autenticación

1. Abre **Ajustes** en la app principal de SlapRF y desplázate hasta **Autenticación**.
2. Activa **Autenticación básica**.
3. Introduce un **Usuario** y una **Contraseña** de administrador.
4. Haz clic en **Guardar**. SlapRF se recarga y te pide iniciar sesión con tus nuevas credenciales de administrador.

## Asignar frases de vinculación a los pilotos

Con la autenticación activa, añade la frase de vinculación ExpressLRS de cada piloto a su perfil para que pueda iniciar sesión desde la línea de vuelo:

1. Abre **Pilotos** en la app principal de SlapRF (o la pestaña **Pilotos** dentro de una práctica o carrera).
2. Haz clic en el icono **SlapRF Link** en la fila del piloto.
3. Introduce la frase de vinculación ExpressLRS del piloto y haz clic en **Guardar**.

Si un piloto ya introdujo su frase de vinculación en su radio o teléfono y espera en la pantalla **Tu perfil aún no está en SlapRF**, su dispositivo detecta la coincidencia de inmediato cuando haces clic en **Guardar**. Para consultar los pasos de acceso del piloto, ve a [Iniciar sesión con autenticación](/docs/es/slaprf-link/pilot-authentication/).

## Desactivar la autenticación o restablecer una contraseña olvidada

- **Desactivar desde la interfaz**: Abre **Ajustes -> Autenticación** y desactiva **Autenticación básica**.
- **Restablecer si perdiste el acceso en escritorio**: Detén SlapRF Portable e inícialo una vez con `-no-auth` (por ejemplo `./slaprf -no-auth` o `.\slaprf.exe -no-auth`) para borrar el usuario y la contraseña de administrador guardados.
