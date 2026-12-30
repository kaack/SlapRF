---
title: Autenticación y vinculación de pilotos
weight: 3
---

**Radio Link** (en radios EdgeTX) y **Mobile Link** (en el navegador del teléfono) usan tu **frase de vinculación ExpressLRS** para identificarte y asociar tu dispositivo con tu perfil de piloto. El funcionamiento del acceso, la vinculación y el cierre de sesión depende de si la opción **Autenticación** está desactivada o activada en la aplicación principal de SlapRF.

## Cómo funciona la identidad ExpressLRS

1. El firmware de tu radio o el navegador de tu teléfono convierte localmente tu frase de vinculación ExpressLRS en un UID ExpressLRS de 6 bytes (`XX:XX:XX:XX:XX:XX`).
2. SlapRF compara ese UID de 6 bytes con el UID ExpressLRS guardado en tu perfil de piloto. La frase original nunca se envía como encabezado de sondeo.
3. Como tanto tu radio como tu teléfono generan el mismo UID de 6 bytes a partir de tu frase de vinculación, puedes mantener ambos dispositivos conectados a tu perfil de piloto al mismo tiempo.
4. SlapRF guarda una frase de vinculación por piloto y la usa para las gafas, la radio y el teléfono. Mantén la misma frase en todo tu equipo ExpressLRS.

La pestaña **Perfil** muestra tu UID de dos formas: en hexadecimal con dos puntos, marcado como **(Hex)**, y en números separados por comas, marcado como **(Dec.)**. Usa cualquiera de las dos para compararlo con el UID del script Lua de ExpressLRS o del Configurator.

> [!TIP]
> En modo abierto (cuando la **Autenticación** está desactivada), los pilotos que no vuelan con ExpressLRS pueden ingresar cualquier frase personal de 6 o más caracteres en **Mobile Link** para generar un UID fijo de 6 bytes en su teléfono. Esa frase solo sirve para el registro y el seguimiento de vueltas. Goggles Link y el envío de canales VTX necesitan tu frase de vinculación ExpressLRS real.

## Modo abierto frente a modo autenticado

| Ajuste en SlapRF | Cómo acceden los pilotos | Vinculación autónoma | Ideal para |
| :--- | :--- | :--- | :--- |
| **Autenticación desactivada** (predeterminado) | Ingresa cualquier frase de vinculación o sincronízala desde la radio, y luego elige o crea un indicativo. | Activada por defecto (**Permitir autovinculación de pilotos** se puede desactivar por separado en **Ajustes -> SlapRF Link**). | Noches de práctica abierta y carreras de club donde cada piloto se registra por su cuenta. |
| **Autenticación activada** | Inicia sesión con la frase de vinculación ExpressLRS guardada en tu perfil de piloto por el administrador. | Se desactiva automáticamente. Los pilotos no pueden reclamar perfiles libres ni crear perfiles nuevos. | Carreras oficiales y eventos gestionados donde el administrador controla la lista de pilotos y sus credenciales. |

### Cómo iniciar sesión cuando la autenticación está activada

Cuando **Autenticación** está activada en **Ajustes** de la app principal de SlapRF, el usuario y contraseña de administrador protegen la app del director de carrera, mientras que los pilotos usan su **frase de vinculación ExpressLRS** como credencial:

1. Abre **Mobile Link** (`http://<ip-del-servidor>:8090/fly/`) en tu teléfono o **SlapRF Link** en tu radio.
2. Ingresa tu frase de vinculación ExpressLRS (o sincroniza el UID de tu radio) y toca **Acceder**.
3. Si tu perfil de piloto ya existe en SlapRF con esa frase de vinculación, toca **Continuar como `<Indicativo>`** para pasar al evento activo.
4. Si ningún perfil en SlapRF tiene aún tu UID, la pantalla muestra **Tu perfil aún no está en SlapRF** y te indica que pidas al administrador que agregue tu perfil con tu frase de vinculación.
5. En la app principal de SlapRF, el administrador abre **Pilotos**, agrega o selecciona tu indicativo, abre el diálogo **SlapRF Link**, escribe tu **frase de vinculación ExpressLRS** y hace clic en **Guardar**.
6. Tu teléfono o radio en espera detecta la coincidencia automáticamente en un segundo (o al tocar **Acceder**) y te permite entrar al evento.

## Vincular, cambiar, cerrar sesión y desvincular

Cada acción del perfil afecta de forma distinta a tu sesión activa, a los datos guardados en el dispositivo y a tu perfil en el servidor:

| Acción | Cuándo aparece | Lista del evento activo | Frase / UID local del dispositivo | UID del perfil en el servidor |
| :--- | :--- | :--- | :--- | :--- |
| **Vincular** (`Pair`) | Modo abierto (configuración inicial o **No soy yo**) | Sin cambios hasta que te unas al evento | Se guarda en el dispositivo | Guarda tu UID de 6 bytes en el perfil de piloto elegido |
| **No soy yo** (en la tarjeta de confirmación) | Siempre junto a `Continuar como <Indicativo>` | Sin cambios | Modo abierto: se conserva para vincular otro puesto. Modo autenticado: se borra para que otro piloto inicie sesión | Sin cambios |
| **Cambiar** (`Switch`) | Pestaña **Perfil** con Autenticación **desactivada** | Te retira de la práctica o carrera activa | Se conserva en el dispositivo para volver rápido | Se conserva en tu perfil del servidor |
| **Cerrar sesión** (`Sign out`) | Pestaña **Perfil** con Autenticación **activada** | Te retira de la práctica o carrera activa | Se borra del almacenamiento del navegador (vuelve a la pantalla de acceso) | Se conserva en tu perfil del servidor para que puedas volver a acceder |
| **Desvincular** (`Unpair`) | Pestaña **Perfil** con Autenticación **desactivada** | Te retira y libera tu canal VTX de práctica | Se conserva en el backpack de la radio; se limpia de la sesión activa | **Se borra** de tu perfil de piloto en el servidor SlapRF |

### Por qué Desvincular se oculta cuando la autenticación está activada

En modo abierto, los propios pilotos se vinculan a un indicativo, por lo que **Desvincular** les permite quitar su UID ExpressLRS de un perfil si eligieron el indicativo equivocado o prestaron una radio.

Cuando la **Autenticación** está activada, la frase de vinculación ExpressLRS guardada en el servidor es tu credencial de acceso y la autovinculación está bloqueada. Si borraras ese UID del servidor, quedarías bloqueado fuera de tu propio perfil hasta que el administrador volviera a escribir manualmente tu frase de vinculación en **Pilotos**. Por eso **Desvincular** se oculta en modo autenticado y **Cerrar sesión** cierra tu sesión en el dispositivo sin borrar tu credencial del servidor.

> [!IMPORTANT]
> Si ya tienes mangas en una carrera activa, tocar **Cambiar**, **Cerrar sesión** o **Desvincular** pide confirmación primero. Retirarte de una carrera en curso abandona tus mangas restantes y te marca como **No completó (`DNC`)**.

## Unirse a eventos activos

Los pilotos en **Mobile Link** y **Radio Link** solo pueden unirse a un evento mientras haya una sesión de práctica o una carrera activa en el servidor:

- Si todas las sesiones del servidor están en pausa, sin iniciar o finalizadas, el paso 3 muestra **Sin evento activo** y espera a que el director inicie o reanude uno.
- En cuanto el director inicia o reanuda una sesión, la pantalla cambia automáticamente a **Unirse a práctica** o **Unirse a carrera**.
- Los pilotos con el [rol de director](../running-events-as-director/) en una radio EdgeTX siguen viendo las sesiones en pausa o en borrador en **Select Event** para poder abrirlas e iniciarlas desde la línea de vuelo.
