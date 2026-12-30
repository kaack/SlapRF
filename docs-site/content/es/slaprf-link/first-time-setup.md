---
title: Configuración inicial
weight: 7
audience: [pilots]
---

Conecta tu radio EdgeTX o tu teléfono o tableta al Wi-Fi de la pista, vincula tu frase de vinculación ExpressLRS y únete a la práctica o carrera activa.

{{< link-device-selector >}}

## Paso 1: Conectarse al Wi-Fi de la pista

{{< link-device-only id="radio" >}}
Conecta tu radio EdgeTX a la misma red Wi-Fi de `2.4 GHz` que el teléfono, tableta o portátil donde se ejecuta la app SlapRF, como el punto de acceso de un teléfono o portátil, el Wi-Fi de casa o el Wi-Fi del evento. Una vez que hayas [flasheado tu radio](../flashing-and-installation/) y copiado la app Lua en tu tarjeta SD, abre **SlapRF Link** en tu radio:

{{< tabs >}}

{{< tab name="En la radio" >}}
1. Abre la app Lua **SlapRF Link** en tu radio.
2. Si el punto de acceso del backpack está activo, selecciona `Turn Off Hotspot`.
3. Elige tu red Wi-Fi de `2.4 GHz` en la lista escaneada, o selecciona `More -> Hidden SSID` si es una red oculta. Para desplazarte por la lista con la rueda selectora, pulsa primero **ENTER** sobre el cuadro de lista resaltado. Consulta [Controles y navegación](../controls-and-navigation/).
4. Introduce la contraseña del Wi-Fi y confirma.
{{< /tab >}}

{{< tab name="Desde un teléfono o portátil" >}}
1. Abre la app Lua **SlapRF Link** en tu radio y selecciona `More -> Web Portal -> Start Hotspot` en la pantalla de Wi-Fi.
2. En tu teléfono o portátil, conéctate al punto de acceso Wi-Fi **`SlapRF Link XXXX`** que muestra tu radio con la contraseña **`slaprflink`**.
3. Espera a que el portal se abra automáticamente, o abre **`http://10.0.0.1`** (`http://slaprf-link-xxxx.local`) en tu navegador.
4. Elige tu red Wi-Fi de `2.4 GHz`, introduce su contraseña y haz clic en `Save & connect`.
5. Vuelve a conectar tu teléfono o portátil a tu red Wi-Fi habitual.
{{< /tab >}}

{{< /tabs >}}

Tu radio recuerda hasta 5 redes Wi-Fi y se reconecta automáticamente la próxima vez que la enciendas.
{{< /link-device-only >}}

{{< link-device-only id="mobile" >}}
1. Conecta tu teléfono o tableta a la misma red Wi-Fi o punto de acceso que la computadora de cronometraje de SlapRF.
2. Pide al director de carrera que active **Mobile Link** y muestre el código **Mobile Link QR** desde la página de configuración **Pilot Link** en la app principal de SlapRF.
3. Escanea el código QR con tu cámara para abrir Mobile Link en el navegador.

Si tu cámara no puede escanear el código, escribe en el navegador la dirección que aparece debajo del código QR (por ejemplo `http://192.168.1.26:8090/fly/`).
{{< /link-device-only >}}

## Paso 2: Ingresar tu frase de vinculación

{{< link-device-only id="radio" >}}
SlapRF usa tu frase de vinculación ExpressLRS para reconocer tu radio y asociarla con tu perfil de piloto:

| Cómo flasheaste | Qué hacer |
| :--- | :--- |
| Flasheo por USB con el Flasheador de Radio | No hace falta nada más. El flasheador conserva tu frase de vinculación ExpressLRS actual y vincula tu backpack durante el flasheo. |
| Actualización inalámbrica (`.bin`) o cambio posterior de frase de vinculación | ExpressLRS `4.1+` se sincroniza automáticamente al abrir la app Lua. En ExpressLRS `3.x`, selecciona `Sync from Radio` si la pantalla lo solicita. |
{{< /link-device-only >}}

{{< link-device-only id="mobile" >}}
1. Escribe tu frase de vinculación ExpressLRS en el campo de inicio de sesión.
2. Toca **Continuar**, o toca **Acceder** si el director de carrera activó la [Autenticación](../pilot-authentication/) para el evento.

Mobile Link guarda tu frase de vinculación en el navegador de este dispositivo para que puedas tocar **Reanudar** en futuras visitas.
{{< /link-device-only >}}

## Paso 3: Confirmar tu perfil de piloto y unirse

{{< link-device-only id="radio" >}}
1. Asegúrate de que la app SlapRF esté abierta en el portátil, tableta o teléfono de cronometraje.
2. La app Lua descubre automáticamente la app SlapRF en la red Wi-Fi.
3. Si tu frase de vinculación ya coincide con un perfil de piloto, toca `Continue as <Callsign>` y únete a la práctica o carrera activa.
4. Si es tu primera vez en una sesión abierta, elige tu indicativo en la lista de pilotos (o crea un perfil nuevo) para vincular tu radio. Consulta [Identidad y vinculación de pilotos](../authentication-and-pairing/).
5. Si un router bloquea el descubrimiento automático, selecciona `More -> Server IP` en la pantalla de Wi-Fi de la radio (o abre el [Portal web del Backpack](../backpack-web-portal/) en `Server -> SlapRF server`) e introduce la dirección IP de la computadora con SlapRF.
{{< /link-device-only >}}

{{< link-device-only id="mobile" >}}
1. Si tu frase de vinculación ya coincide con un perfil de piloto, toca **Continuar como `<Indicativo>`**.
2. Si es tu primera visita en una sesión abierta, toca **Buscar existente** para elegir tu indicativo en la lista, o **Crear perfil** para añadirte, y confirma **Continuar como `<Indicativo>`**. Consulta [Identidad y vinculación de pilotos](../authentication-and-pairing/).
3. Toca **Unirse a práctica** o **Unirse a carrera** cuando haya una sesión en curso. Si aún no ha comenzado ninguna sesión, deja abierta la pantalla **Sin evento activo** y se actualizará en cuanto el director de carrera inicie una.

Para recorrer todas las pantallas de Práctica y Carrera en un teléfono o tableta, consulta [Cómo usar Mobile Link](../mobile-link-guide/).
{{< /link-device-only >}}
