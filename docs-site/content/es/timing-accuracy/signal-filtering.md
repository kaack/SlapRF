---
title: Filtrado de señal y anuncios
description: "Cómo SlapRF convierte señales VTX ruidosas de 5.8 GHz en tiempos de vuelta precisos y anuncios de voz inmediatos."
weight: 4
---

Una señal de video de `5.8 GHz` rara vez forma una curva limpia cuando un dron cruza un portal:

- **Ráfagas de paquetes**: Los sistemas digitales, como DJI en modo carrera, envían ráfagas rápidas de paquetes con caídas profundas entre ellas en lugar de una portadora continua.
- **Caídas por reflexión**: El suelo, las paredes y las estructuras metálicas rebotan las ondas de radio y provocan caídas bruscas de señal justo dentro de la abertura del portal.
- **Pases a alta velocidad**: A más de `145 km/h` (`90+ mph`), un dron de carreras permanece menos de una décima de segundo en el pico de intensidad de señal.

Alterna abajo entre esas tres condiciones de vuelo, activa o desactiva cada etapa o haz clic en **Expand** para ampliar la gráfica:

{{< dsp-filter-chart title="Cómo cronometra SlapRF un pase por portal" >}}

## Cómo encuentra la aplicación el instante exacto de cruce

Cuando las lecturas prefiltradas a `100 Hz` o `50 Hz` de [Barridos de radio y TDMA](../radio-sweeps/) llegan desde el timer a tu teléfono u ordenador, el detector **DSP** de SlapRF (umbrales `Enter` y `Exit`) localiza el centro del portal en tres pasos:

### 1. Ignorar picos espurios de radio (`Spike Filter`)

Una interferencia puntual de Wi-Fi o Bluetooth puede disparar el receptor durante una sola lectura de `10 ms` mientras tu dron está al otro lado de la pista. El filtro de picos (**Spike Filter**) revisa una ventana corta de `70 ms` y descarta muestras aisladas antes de que provoquen un cruce falso en el portal.

### 2. Subida rápida, caída suave (`Gate Envelope`)

Un suavizado convencional promedia las subidas y las bajadas a la misma velocidad: o reacciona demasiado lento ante pases rápidos, o cae entre las ráfagas de un VTX digital. SlapRF aplica dos velocidades distintas:

- **Rápida al subir (`14 ms`)**: En cuanto llegan paquetes VTX reales, la curva sube de inmediato para capturar ráfagas breves y pases a `90+ mph` con toda su intensidad.
- **Suave al bajar (`85 ms`)**: Cuando la señal cae entre ráfagas de paquetes o atraviesa un nulo por reflexión dentro del portal, la curva planea sobre el hueco sin caer por debajo de `Exit` ni dividir un pase en dos vueltas.
- **Confirmación temprana del pase**: Esperar a que la señal baje por completo del umbral `Exit` mientras te alejas puede tardar medio segundo o más. En cuanto la señal alcanza el pico y desciende con claridad durante `~140 ms`, SlapRF confirma el pase al instante y pone el portal en un breve enfriamiento (**Cooldown**) hasta que la señal baje de `Exit`.

### 3. Eliminar el retardo del suavizado (`Zero-Lag Peak`)

Cualquier curva de suavizado en tiempo real va ligeramente retrasada respecto a la señal real porque promedia lecturas nuevas con muestras anteriores. Si SlapRF usara directamente el pico de la curva naranja en vivo, la marca de tiempo registrada llegaría con un leve retraso.

Una vez confirmado el pase (`~140 ms` después del portal), ese tramo de `~300 ms` de lecturas ya está guardado en memoria. SlapRF suaviza ese tramo guardado **una vez hacia adelante en el tiempo y después una vez hacia atrás**:

- El suavizado **hacia adelante** desplaza el pico ligeramente hacia tarde.
- El suavizado **hacia atrás** desplaza el pico hacia atrás en la misma magnitud exacta.

Ambos desplazamientos se cancelan a `0 ms` (**Zero-Lag Peak**, la curva verde discontinua) y sitúan tu tiempo de vuelta justo en el centro del portal.

## Por qué los anuncios de voz suenan de inmediato

SlapRF divide el audio del portal en dos partes para ofrecer respuesta inmediata sin anuncios falsos al volar cerca de un portal contiguo:

- **Tono de portal en vivo**: Los tonos opcionales de cruce (**`Enter`**, **`Peak`** o **`Exit`**) se disparan directamente sobre la señal en vivo para que escuches un pitido en el instante en que atraviesas el portal.
- **Clips de voz precargados**: Generar síntesis de voz en el momento añade una demora perceptible tras cruzar la meta. Antes del despegue, SlapRF pregenera en memoria los clips de audio con el nombre de cada piloto activo y todos los números del `0` al `99`. En cuanto se confirma tu pase (`~140 ms` después del portal), une `"Vanover"` y `"14.08"` sin espera de generación de voz.
- **Mantenimiento activo del altavoz**: Los altavoces Bluetooth y amplificadores de megafonía suelen entrar en reposo durante periodos de silencio y recortan el inicio del nombre del piloto. Mientras el locutor está activo, SlapRF envía una señal de fondo inaudible que mantiene despierto el altavoz entre vueltas.
