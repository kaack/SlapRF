---
title: Práctica individual y de club
weight: 1
audience: [pilots, practice_directors]
---

Configura una sesión de práctica con un solo portal, vuela al instante con el detector IA integrado o con umbrales DSP tradicionales y escucha anuncios de vuelta por voz.

## Requisitos previos

Instala la [aplicación SlapRF](/docs/es/getting-started/installation/) en tu teléfono, tablet u ordenador y prepara un [timer Hub](/docs/es/hardware/flashing/) flasheado.

## Configuración de la práctica

{{% steps %}}

### Seleccionar y conectar el Hub

Abre **Red** y elige tu modo de conexión en el desplegable **Sistema de cronometraje**:
- **SlapRF (Bluetooth)**: alimenta tu Hub en el portal de Salida / Meta, toca **Vincular dispositivo** o **Conectar** y selecciona tu Hub.
- **SlapRF (Wi-Fi)**: alimenta tu Hub en el portal de Salida / Meta, conéctate a su punto de acceso Wi-Fi o a tu router compartido de `2.4 GHz`, y toca **Conectar** o **Descubrir**.
- **SlapRF (USB)**: conecta tu Hub al teléfono u ordenador por USB-C y toca **Conectar USB**.

Confirma que el chip del timer conectado muestre un indicador verde en línea.

### Añadir pilotos

Abre **Pilotos** e introduce el indicativo de cada piloto, su pronunciación fonética opcional para los anuncios de voz y su canal predeterminado de `5.8 GHz`.

### Configurar la pista y el detector de cruce

Abre **Práctica**, selecciona o crea una sesión de práctica y entra en su pestaña **Pista**:
- Confirma que tu timer activo esté sobre la línea de pista con la bandera a cuadros de Salida / Meta seleccionada.
- Elige **AI** o **DSP** en la tarjeta **Detector de cruce**. **AI** usa el modelo integrado `SlapRF Base` sin ajuste de umbrales. **DSP** usa umbrales tradicionales de entrada y salida en dBm.
- Ajusta las **Reglas de cronometraje** si lo necesitas. Cada sesión de práctica guarda su propio trazado y reglas de forma independiente.

### Empezar a volar

Abre **Pilotos** dentro de tu sesión de **Práctica** para asignar los canales activos, toca **Iniciar** y despega:
- **En modo IA**: arma tu dron y cruza el portal de Salida / Meta. `SlapRF Base` detecta los pases al instante sin calibración. Más adelante puedes ajustar o entrenar modelos propios en [Detección y entrenamiento IA](/docs/es/journeys/ai-crossing-detection/).
- **En modo DSP**: realiza 2 o 3 pases limpios por el portal. Los portales comienzan en `-58 dBm` de entrada y `-68 dBm` de salida, y permanecen fijos hasta que los cambies. Abre la pestaña **Señales** para arrastrar los controles de **Entrada** y **Salida** o toca **Calibrar** para ajustarlos en un clic con tus pases recientes.

{{% /steps %}}

## Ajuste de umbrales DSP

En modo **DSP**, los portales comienzan en `-58 dBm` de entrada y `-68 dBm` de salida y nunca se mueven solos. Para ajustar un portal tras unos pases, abre **Señales**, selecciona el chip de tu timer y arrastra los controles de **Entrada** y **Salida**, toca **Calibrar** o abre **Ajuste fino**:

| Parámetro | Guía de ajuste |
| :--- | :--- |
| Sensibilidad RF 5.8 GHz (`0%` a `100%`) | Ganancia de recepción VTX de `5.8 GHz` en hardware (`±20 dB`, `50%` por defecto; no afecta al enlace de `2.4 GHz`). Bájala hacia **`Indoor Whoop` (`0%`)** en interiores para reducir rebotes en paredes o techo e interferencias de carriles vecinos, o súbela hacia **`Campo abierto` (`100%`)** en portales exteriores amplios. |
| Umbral de entrada (`dBm`) | Nivel de señal que inicia un cruce. Súbelo hacia `0 dBm` si los carriles cercanos disparan vueltas falsas, o bájalo si se pierden pases rápidos. |
| Umbral de salida (`dBm`) | Nivel de señal que cierra la ventana de cruce. Mantenlo entre `6` y `12 dBm` por debajo de Entrada para evitar dobles disparos. |
| Tiempo mín. de vuelta (`s`) | Segundos mínimos entre vueltas válidas consecutivas de un mismo piloto. |

Cualquier timer con ajustes personalizados muestra un indicador azul celeste en **Señales** y **Pista**. Toca **Borrar calibración** en **Señales** en cualquier momento para restaurar los valores predeterminados.

## Anuncios de audio

Activa **Tono al cruzar** en la pestaña **Pista** de tu sesión para escuchar un tono inmediato en cada cruce registrado. Abre **Ajustes -> Locutor** para elegir la voz sin conexión, el volumen y el estilo de anuncios.

## Revisar vueltas y pausas de batería

Abre **Revisión** dentro de tu sesión de **Práctica** para anular vueltas con portales omitidos, corregir falsos disparos en la traza de señal o separar cambios de batería mediante una **Pausa**. Consulta [Gestión de vueltas y pausas](/docs/es/journeys/managing-laps/) para ver los detalles.
