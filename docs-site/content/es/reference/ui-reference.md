---
title: Referencia de aplicación e interfaz
weight: 1
---

Guía de referencia de las pantallas, controles del visor de señales en vivo y parámetros de detección de cruces de la aplicación de cronometraje SlapRF.

## Pantallas de la aplicación

| Pantalla | Función |
| :--- | :--- |
| Práctica | Sesiones de práctica, canales de pilotos, diseño de pista por sesión, vueltas en vivo, tendencias, señales, revisión de formas de onda y entrenamiento de modelos de IA. |
| Carrera | Creación de eventos, importación desde MultiGP, pista y reglas de cronometraje por carrera, lienzo visual de formatos y brackets, envío de canal VTX a mangas preparadas, control de carrera en vivo y revisión de mangas. |
| Pilotos | Directorio de pilotos con indicativos, pronunciación fonética opcional para anuncios de voz, canales predeterminados de `5.8 GHz` y UIDs de ExpressLRS Backpack para gafas y emisora. |
| Red | Selector de sistema de cronometraje, gestor de conexiones, grafo de topología Hub / Spoke y barras de señal en vivo. |
| Puente PoE | Visible mientras estás conectado a un Hub PoE en `SlapRF (Network)`. Muestra velocidad de enlace, dirección IPv4, ajustes DHCP o IP estática y reinicio remoto. |
| Flasheador | Asistente integrado en Android y escritorio para flashear firmware de Hub y Spoke, inspeccionar la configuración de una placa o borrar placas por USB-C. |
| Depuración | Analizador de espectro y cascada de `5.8 GHz` en vivo, consola serie del timer y comprobaciones de estado RF. |
| Simulador | Simulador de pista multipiloto en `5.8 GHz` para probar diseños de circuito, umbrales y brackets de carrera sin hardware. |
| Ajustes | Origen de datos y simulador, Asistente IA, servidor MCP de escritorio, clave API de MultiGP, voz y altavoz del locutor, opciones OSD y cambio de VTX por ExpressLRS Backpack, emulador LapRF 8-Way, autenticación, copias de seguridad y registros de diagnóstico. |

En escritorio, iniciar sesión en un entorno local de IA compatible activa el botón flotante **Asistente IA** (`Ctrl+K` / `Cmd+K` para hablar, `Ctrl+Shift+K` / `Cmd+Shift+K` para chatear). En dispositivos móviles, introducir una clave API de Gemini, Claude o ChatGPT habilita el mismo asistente por voz y chat. Consulta [Asistente IA y servidor MCP](../../journeys/ai-and-mcp/).

En móviles, desliza hacia la izquierda o hacia la derecha para cambiar entre **Carrera**, **Práctica**, **Pilotos**, **Red** y pantallas secundarias, o toca **Más** en el extremo derecho de la barra inferior.

## Controles de señales

Disponibles dentro de **Práctica -> Señales** y **Carrera -> Señales**:

| Control | Comportamiento |
| :--- | :--- |
| `Prev \| Live \| Next` | Pausa y recorre hacia atrás o adelante el historial RSSI grabado, o vuelve a la transmisión en vivo. |
| `Auto X` | Cambia la ventana horizontal entre `1 s`, `15 s`, `60 s`, `5 min`, `10 min` o ajuste automático. |
| `Auto Y` | Alterna entre el ajuste vertical automático de rango `dBm` y la escala completa de `dBm`. |
| Chips / filas de timers | Filtra por `All`, `H1` o `T1`-`T6` para inspeccionar las líneas de umbral de entrada y salida. Selecciona un timer concreto, o usa las acciones de su fila en móvil, para calibrar o abrir **Ajuste fino**. |
| `Calibrar` | Aparece en el timer seleccionado tras registrar pases de vuelo. Calcula los niveles `dBm` de entrada y salida a partir de los pases recientes e incluye `Borrar calibración` para restaurar los valores predeterminados. |

## Detección de cruces y reglas

La pestaña **Pista** de cada sesión de práctica y carrera incluye una tarjeta **Detector de cruces** que permite elegir entre el modo **IA** y el modo **DSP** tradicional. Consulta [Detección de cruces con IA y entrenamiento](../../journeys/ai-crossing-detection):
- **Modo IA**: Evalúa las formas de onda RSSI de `5.8 GHz` con el modelo neuronal integrado **`SlapRF Base (1P)`** o con un modelo personalizado entrenado por el usuario en **Práctica -> Entrenamiento IA**, con cabezal adaptativo opcional **`2L Tune`** y tonos de cruce `Off | On`.
- **Modo DSP**: Ejecuta un detector clásico por histéresis (`Umbral de entrada dBm` -> seguimiento de pico -> `Umbral de salida dBm`) con ajustes específicos por pista, por timer y por piloto en cada timer desde **Pista** y **Señales -> Ajuste fino**.

| Parámetro | Función |
| :--- | :--- |
| Modo de detector (`AI` / `DSP`) | Selecciona detección neuronal de pases sobre la forma de onda (`SlapRF Base` o modelo propio) o histéresis tradicional por umbrales `Enter` / `Exit` en `dBm`. |
| Sensibilidad RF 5.8 GHz (`Indoor Whoop` `0%` ↔ `Open Field` `100%`) | Ganancia de recepción de hardware para VTX en `5.8 GHz` (`±20 dB`, `50%` por defecto; no afecta al enlace Hub / Spoke en `2.4 GHz`). Bájala hacia **`Indoor Whoop`** en interiores reflectantes para evitar saturación por multitrayecto, o súbela hacia **`Open Field`** en pistas exteriores amplias. |
| Umbral de entrada (`dBm`, DSP) | Nivel RSSI necesario para abrir una ventana de cruce en modo **DSP**. |
| Umbral de salida (`dBm`, DSP) | Nivel RSSI necesario para cerrar la ventana de cruce y registrar la marca de tiempo del pico en modo **DSP**. Fijarlo de `6` a `12 dBm` por debajo de la entrada evita conteos dobles. |
| Tiempo mínimo de cruce (`s`, DSP) | Duración mínima que el RSSI debe permanecer dentro de la ventana de cruce **DSP**, descartando picos RF breves de una sola muestra (`SHORT`). |
| Tiempo mínimo de vuelta (`s`) | Tiempo mínimo válido entre dos cruces consecutivos de salida / meta del mismo piloto (`SHORT`). |
| Tiempo máximo de vuelta (`s`) | Duración máxima antes de que una pausa larga, como aterrizar para cambiar batería, inicie una nueva vuelta de salida en lugar de registrar una vuelta lenta (`LONG`). |
| Tono al cruzar | Reproduce un tono inmediato de confirmación cuando se registra un cruce de portal (`Off \| On` en modo **AI**; `Off \| Enter \| Peak \| Exit` en modo **DSP**). |
