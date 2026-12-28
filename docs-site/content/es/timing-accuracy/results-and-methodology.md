---
title: Resultados y metodología
description: "Resultados publicados de verificación óptica a 240 FPS y metodología física de prueba para los timers de portal SlapRF de 5.8 GHz."
weight: 1
aliases:
  - /es/hardware/timing-accuracy/
---

Esta página muestra cómo se verifica la precisión de cronometraje de SlapRF. La aplicación para Android incluye un modo opcional **GateCam** que utiliza la cámara lenta integrada de `240 FPS` del teléfono para capturar cruces visuales de portal junto con los cruces RF de `5.8 GHz` y compararlos entre sí.

{{< themed-image light="/images/gatecam-setup.jpg" dark="/images/gatecam-setup-dark.jpg" alt="Montaje de verificación óptica a 240 FPS con GateCam" >}}

## Resultados de verificación publicados

{{< benchmark-results >}}

Abre el [Inspector GateCam](/docs/es/timing-accuracy/gatecam-inspector/) para reproducir los clips de cruce a `240 FPS` y las curvas RSSI sincronizadas de `5.8 GHz` de cada pase, o explora los archivos originales de prueba en [Hugging Face](https://huggingface.co/datasets/kaack/slaprf-gatecam-benchmarks).

## Cómo leer el video y la gráfica RSSI

Cada pase en el [Inspector GateCam](/docs/es/timing-accuracy/gatecam-inspector/) combina el video del portal a `240 FPS` con una gráfica RSSI de `5.8 GHz` de `1.0 s` (`±500 ms`) centrada en el cruce de SlapRF (`0 ms`). La captura siguiente de **Indoor Tiny Whoop · USB #1** (`Pass #3`) muestra un pase en el que la señal RF se activó `96.1 ms` antes de que el dron alcanzara el aro del portal:

{{< themed-image light="/images/gatecam-reading-guide.jpg" dark="/images/gatecam-reading-guide-dark.jpg" alt="Guía anotada de reproducción GateCam a 240 FPS y gráfica RSSI de 5.8 GHz" >}}

| Elemento | En la reproducción de video (izquierda) | En la gráfica RSSI (derecha) |
| :--- | :--- | :--- |
| **Curva RSSI (`dBm`)** | No se muestra en el video | Curva ámbar que muestra la intensidad de señal de `5.8 GHz` (`dBm`) subiendo al acercarse al portal y bajando al salir. |
| **Cruce RF (`0 ms`)** | Punto ámbar **RF** sobre la trayectoria de vuelo 2D verde, indicando dónde estaba el dron cuando SlapRF registró el pase. | Línea vertical discontinua ámbar etiquetada **RF** dentro de la gráfica, fijada en `0 ms` con un punto ámbar sobre la curva. |
| **Cruce visual (`Cam`)** | **Línea de cruce del portal** brillante trazada sobre la abertura del portal donde la trayectoria 2D verde cruza el aro. | Línea vertical discontinua verde y punto verde que marcan el instante en que el dron cruzó la línea óptica del portal (`+96.1 ms`). |
| **Dron rastreado y cursor** | Recuadro verde que sigue al dron en el fotograma activo de video a `240 FPS` (`+166.0 ms`). | Cursor vertical continuo y control inferior `↔` sincronizados con el fotograma activo dentro de la ventana verde del clip a `240 FPS`. |

## Metodología

En cualquier pase individual <var>k</var>, la diferencia entre la marca de tiempo del pico RF (<span class="doc-math-inline"><var>t</var><sub>RF</sub></span>) y la marca de tiempo del cruce en cámara (<span class="doc-math-inline"><var>t</var><sub>Cam</sub></span>) combina tres términos: cualquier desfase constante de reloj (<span class="doc-math-inline"><var>b</var><sub>clock</sub></span>), cualquier desfase geométrico fijo entre la línea visual de la cámara y el centro del lóbulo RF de la antena (<span class="doc-math-inline"><var>b</var><sub>geom</sub></span>), y la variación aleatoria entre pases en ese cruce (<span class="doc-math-inline"><var>jitter</var>[<var>k</var>]</span>):

<div class="doc-math-block not-prose">
  <span class="doc-math-expr"><var>t</var><sub>RF</sub>[<var>k</var>] &minus; <var>t</var><sub>Cam</sub>[<var>k</var>] = <var>b</var><sub>clock</sub> + <var>b</var><sub>geom</sub> + <var>jitter</var>[<var>k</var>]</span>
  <span class="doc-math-tag">Desfase de cruce único</span>
</div>

Cuando un piloto vuela pases consecutivos <var>k</var> &minus; 1 y <var>k</var> por el mismo portal de salida / meta, ambos desfases constantes (<span class="doc-math-inline"><var>b</var><sub>clock</sub></span> y <span class="doc-math-inline"><var>b</var><sub>geom</sub></span>) se cancelan entre sí y queda únicamente el jitter entre pases:

<div class="doc-math-block not-prose">
  <span class="doc-math-expr">&Delta;<var>Lap</var>[<var>k</var>] = <var>Lap</var><sub>RF</sub>[<var>k</var>] &minus; <var>Lap</var><sub>Cam</sub>[<var>k</var>] = <var>jitter</var>[<var>k</var>] &minus; <var>jitter</var>[<var>k</var> &minus; 1]</span>
  <span class="doc-math-tag">Cancelación de error por vuelta</span>
</div>

| Métrica | Fórmula | Qué mide |
| :--- | :--- | :--- |
| **Error de vuelta** | <span class="doc-math-inline"><var>Lap</var><sub>RF</sub> &minus; <var>Lap</var><sub>Cam</sub></span> | Precisión real de la duración de vuelta (`ms`), independiente de la alineación fija del trípode o del desfase constante de reloj. |
| **Jitter de vuelta (`1 SD`)** | <span class="doc-math-inline">SD(<var>Lap</var><sub>RF</sub> &minus; <var>Lap</var><sub>Cam</sub>)</span> | Repetibilidad del cronometraje pase tras pase en vueltas consecutivas (`1 fotograma = 4.17 ms` a `240 FPS`). |
| **Sesgo de cruce de portal** | <span class="doc-math-inline"><var>t</var><sub>RF</sub> &minus; <var>t</var><sub>Cam</sub></span> | Desfase de cruce individual (`ms`) entre la marca de tiempo RF de `5.8 GHz` y la línea óptica del portal. |
