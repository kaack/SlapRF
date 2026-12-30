---
title: Detección de cruces y entrenamiento IA
linkTitle: Detección y entrenamiento IA
weight: 3
audience: [practice_directors, race_directors]
---

SlapRF ofrece dos modos de detección de cruce de portal: un detector **IA** y un detector tradicional de umbrales **DSP**. Los timers de portal transmiten lecturas de señal de `5.8 GHz` sin procesar, mientras que el detector se ejecuta en la aplicación SlapRF en tu teléfono, tablet u ordenador. Puedes cambiar entre IA y DSP en cualquier momento desde la pestaña **Pista**.

## Detección IA vs. DSP

| Modo | Cómo funciona | Ideal para |
| :--- | :--- | :--- |
| **IA** | Reconoce la forma de un pase de portal en `5.8 GHz` mediante una red neuronal (`1D-TCN`) sin configurar umbrales en dBm. | Volar al instante con distintas potencias VTX, pistas con varios portales y recintos interiores con rebotes. |
| **DSP** | Inicia un cruce cuando la señal supera `Entrada dBm`, sigue el pico y cierra cuando cae por debajo de `Salida dBm`. | Control manual de corte en dBm, pruebas a pie en banco y configuraciones con líneas de umbral explícitas. |

## Volar al instante con `SlapRF Base`

SlapRF incluye un modelo integrado llamado **`SlapRF Base (1P)`**, preentrenado con telemetría real de vuelos en múltiples portales. No necesitas calibrar umbrales antes de despegar.

1. Abre la pestaña **Pista** de tu sesión en **Práctica** o **Carrera**.
2. En la tarjeta **Detector de cruce**, selecciona **`AI`**.
3. Confirma que **`SlapRF Base (1P)`** esté seleccionado en el menú de modelos.
4. En **Reglas de cronometraje**, activa o desactiva **Tono al cruzar**.

> [!TIP]
> Mantén **`2L Tune`** desactivado para vuelos normales con `SlapRF Base` o con un modelo personalizado. Actívalo solo si quieres que el modelo se adapte en vivo tras tus dos primeras vueltas en un trazado nuevo.

## Cambiar a umbrales DSP tradicionales

Si prefieres líneas manuales de umbral de entrada y salida, cambia el detector a **DSP**. Consulta [Filtrado de señal y anuncios](/docs/es/timing-accuracy/signal-filtering/) para explorar de forma interactiva cómo el DSP limpia señales VTX ruidosas.

1. Abre la pestaña **Pista** en **Práctica** o **Carrera** y selecciona **`DSP`** en la tarjeta **Detector de cruce**.
2. Inicia tu sesión y realiza 2 o 3 pases por el portal. Los portales comienzan en `-58 dBm` de entrada y `-68 dBm` de salida, y permanecen fijos hasta que los modifiques.
3. Abre **Señales**, selecciona el chip de un timer y arrastra los controles de **Entrada** y **Salida**, toca **Calibrar** o abre **Ajuste fino**:
   - **Umbral de entrada (`dBm`)**: súbelo hacia `0 dBm` si los carriles cercanos provocan falsos disparos. Bájalo si se pierden pases rápidos o abiertos.
   - **Umbral de salida (`dBm`)**: mantenlo entre `6 dB` y `12 dB` por debajo de **Entrada** para que las caídas breves de señal no dividan un pase en dos cruces.
   - **Tono al cruzar**: elige **`Desactivado`**, **`Entrada`**, **`Pico`** o **`Salida`**.

## Entrenar o ajustar un modelo IA personalizado

Aunque `SlapRF Base` funciona desde el primer vuelo, puedes ajustar `SlapRF Base` o entrenar un modelo propio con tus sesiones para adaptarlo a una potencia VTX específica, polarización de antena, recinto cerrado o portales muy próximos.

SlapRF graba automáticamente las formas de onda RSSI en formato `.rfbin` durante cada sesión de **Práctica**.

{{% steps %}}

### Grabar una sesión de práctica

Conecta tus timers, inicia una sesión de **Práctica** y vuela una o más baterías a ritmo normal. Pausa la sesión al terminar.

### Revisar y limpiar los cruces

Abre la pestaña **Revisión** dentro de tu sesión de **Práctica** y haz clic en **RSSI** en la vuelta 1 para abrir el editor de forma de onda por vuelta:
- Usa **Anterior** y **Siguiente** en la barra del gráfico para recorrer cada vuelta.
- Si cambiaste de batería a mitad de sesión sin pausar, haz clic en **Pausa** en la cabecera del editor durante el intervalo inactivo para excluir ese tiempo muerto de las vueltas y del entrenamiento.
- Para corregir un pase omitido o sobrante, desbloquea el gráfico (icono de candado), haz clic en **`+`** sobre la cresta RSSI para añadir un pase, arrastra los marcadores al pico real o haz clic en **`×`** sobre falsos disparos.
- En versiones de escritorio, también puedes hacer clic en **Autoetiquetar** para etiquetar los pases de portal en orden de pista automáticamente.

### Ajustar o entrenar en Entrenamiento IA

Abre la pestaña **Entrenamiento IA** dentro de tu sesión de **Práctica**:
- **Ajustar un modelo existente (recomendado)**: selecciona **`SlapRF Base`** (o cualquier modelo entrenado) en la lista. Marca **Incluir otras prácticas** si deseas combinar varias sesiones y haz clic en **Ajustar (Fine-Tune)**. SlapRF conserva intacto el modelo original, guarda una copia nueva llamada **`SlapRF Base FT`** (seguida de **`SlapRF Base FT (1)`**, **`SlapRF Base FT (2)`** en ejecuciones posteriores) y la selecciona automáticamente.
- **Añadir un modelo con nombre (entrenar desde cero o ajustar)**: escribe un nombre en **Buscar o añadir modelo...** y haz clic en **`+ Añadir`**. Elige **`Vacío (entrenar desde cero)`** en **Modelo base** y haz clic en **Entrenar**, o selecciona cualquier modelo entrenado en **Modelo base** y haz clic en **Ajustar (Fine-Tune)**.

### Comparar precisión y activar

Cuando finalice el entrenamiento (normalmente en menos de 90 segundos en portátil o teléfono), revisa la tabla comparativa **DSP vs. IA** (`Pases detectados`, `Falsos disparos` y `Precisión`). Selecciona tu nuevo modelo en el menú **Pista -> Detector de cruce** para volar con él en **Práctica** o **Carrera**.

{{% /steps %}}

## Compartir modelos y conjuntos de datos entre dispositivos

En la parte inferior de la pestaña **Entrenamiento IA**, usa **Exportar paquete** e **Importar paquete** para transferir un archivo `.tar.gz` portátil con tus sesiones de práctica etiquetadas, formas de onda `.rfbin` y modelos entrenados entre tu teléfono y tu ordenador.
