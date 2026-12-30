---
title: Configuración inicial
weight: 6
---

Después de flashear el firmware de tu radio y copiar la app Lua en la tarjeta SD, abre la app Lua **SlapRF Link** en tu radio para conectarte al Wi-Fi local y vincular tu perfil de piloto.

> [!NOTE]
> ¿Usas un teléfono en lugar de una radio? Consulta [Usar Mobile Link](../mobile-link-guide/).

## Paso 1: Conectarse al Wi-Fi local

Conecta tu radio a la misma red Wi-Fi de `2.4 GHz` que el teléfono, tablet o portátil donde se ejecuta la app SlapRF, como el punto de acceso de un teléfono o portátil, el Wi-Fi de casa o el Wi-Fi del evento.

{{< tabs >}}

{{< tab name="En la radio" >}}
1. Abre la app Lua **SlapRF Link** en tu radio.
2. Si el punto de acceso del Backpack está encendido, selecciona `Turn Off Hotspot`.
3. Elige tu red Wi-Fi de `2.4 GHz` en la lista escaneada, o selecciona `More -> Hidden SSID` si es una red oculta. Para desplazarte por la lista con la rueda, pulsa primero `ENTER` sobre el cuadro de lista resaltado. Consulta [Controles y navegación](../controls-and-navigation/).
4. Introduce la contraseña del Wi-Fi y confirma.
{{< /tab >}}

{{< tab name="Desde un teléfono o portátil" >}}
1. Abre la app Lua **SlapRF Link** en tu radio y selecciona `More -> Web Portal -> Start Hotspot` en la pantalla de Wi-Fi.
2. En tu teléfono o portátil, conéctate al punto de acceso Wi-Fi **`SlapRF Link XXXX`** que muestra la radio con la contraseña **`slaprflink`**.
3. Espera a que el portal se abra automáticamente, o abre **`http://10.0.0.1`** (`http://slaprf-link-xxxx.local`) en el navegador.
4. Elige tu red Wi-Fi de `2.4 GHz`, introduce su contraseña y haz clic en `Save & connect`.
5. Vuelve a conectar tu teléfono o portátil a tu red Wi-Fi habitual.
{{< /tab >}}

{{< /tabs >}}

Tu radio recuerda hasta 5 redes Wi-Fi y se reconecta automáticamente la próxima vez que la enciendas.

## Paso 2: Vincular tu frase de vinculación

SlapRF usa tu frase de vinculación de ExpressLRS para reconocer tu radio e iniciar sesión en tu perfil de piloto.

| Cómo flasheaste | Qué hacer |
| :--- | :--- |
| Flasheo por USB con el Flasheador de Radio | No hace falta nada más. El flasheador conserva automáticamente tu frase de vinculación actual de ExpressLRS y vincula tu Backpack durante el flasheo. |
| Actualización inalámbrica (`.bin`) o cambio posterior de frase de vinculación | ExpressLRS `4.1+` se sincroniza automáticamente al abrir la app Lua; en ExpressLRS `3.x`, toca `Sync from Radio` si la pantalla lo solicita. |

## Paso 3: Elegir tu perfil de piloto

1. Asegúrate de que la app SlapRF esté abierta en el portátil, tablet o teléfono de cronometraje.
2. La app Lua detecta automáticamente la app SlapRF en la red Wi-Fi.
3. Si tu frase de vinculación ya está guardada en tu perfil de piloto de SlapRF, la app Lua inicia tu sesión de inmediato. Toca `Continue` para entrar en la sesión de práctica o carrera activa.
4. Si es tu primera vez en la pista, selecciona tu indicativo en la lista de pilotos, o crea uno nuevo, para vincular esta radio con tu perfil.
5. Si un router bloquea la detección automática, selecciona `More -> Server IP` en la pantalla de Wi-Fi de la radio, o abre el [Portal web del Backpack](../backpack-web-portal/) en `Server -> SlapRF server`, e introduce la dirección IP del ordenador con SlapRF.
