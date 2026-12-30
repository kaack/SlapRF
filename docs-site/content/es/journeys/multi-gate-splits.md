---
title: Parciales de sector con múltiples portales
linkTitle: Parciales multi-portal
weight: 2
audience: [practice_directors, race_directors]
---

Un solo portal mide el tiempo total por vuelta. Añadir timers Spoke inalámbricos a lo largo de la pista divide cada vuelta en parciales de sector para ver con exactitud dónde ganas o pierdes tiempo.

## Cómo funcionan los parciales

Cuando colocas timers en portales secuenciales del circuito, SlapRF cronometra cada tramo de forma independiente antes de cerrar la vuelta completa en Salida / Meta:

| Tramo de pista | Parcial registrado |
| :--- | :--- |
| Salida / Meta -> Portal 2 | Sector 1 (`S1`) |
| Portal 2 -> Portal 3 | Sector 2 (`S2`) |
| Último portal -> Salida / Meta | Sector final + tiempo de vuelta completa |

Cada Spoke envía sus muestras de señal de `5.8 GHz` al Hub mediante enlace inalámbrico de `2.4 GHz`, mientras el Hub mantiene sincronizado el reloj de todos los Spokes.

## Configuración de pista

{{% steps %}}

### Flashear los Spokes

Usa el [Flasheador de firmware](/docs/es/hardware/flashing/) o el **Flasheador** integrado en la aplicación para asignar a cada placa Spoke una etiqueta única de `T1` a `T6` con la misma versión de firmware que tu Hub. Los Spokes usan el mismo firmware universal en todos los modos del Hub.

### Colocar los timers

En modo Bluetooth, Wi-Fi o PoE, coloca el Hub en el portal de Salida / Meta y distribuye los Spokes en los portales parciales del trazado. En modo USB, deja el Hub conectado a tu ordenador o teléfono en la mesa, coloca `T1` en Salida / Meta y ubica los demás Spokes en los portales parciales. Elevar el Hub sobre una mesa o caja lejos del césped húmedo mejora el alcance inalámbrico.

### Definir el orden de portales

Abre **Red** para confirmar que el Hub y los Spokes encendidos aparecen `En línea`. Abre **Práctica** o **Carrera**, entra en la pestaña **Pista**, arrastra los timers activos a la línea de pista en orden de vuelo y haz clic en la bandera a cuadros bajo tu portal de Salida / Meta. Cada sesión de práctica y cada carrera guardan su propio orden de portales de forma independiente.

### Empezar a volar

Toca **Iniciar** en tu sesión de **Práctica**:
- **En modo IA**: vuela de inmediato por todos los portales sin calibrar cada portal. Consulta [Detección y entrenamiento IA](/docs/es/journeys/ai-crossing-detection/).
- **En modo DSP**: vuela 2 o 3 vueltas completas pasando por todos los portales. Abre **Señales**, selecciona el chip de cualquier timer y arrastra sus controles de **Entrada** y **Salida** o toca **Calibrar**.

{{% /steps %}}

## Lectura de parciales

Tras volar una batería, abre las pestañas **Vueltas** y **Tendencias** en Práctica para analizar tus parciales:

| Vista | Qué muestra |
| :--- | :--- |
| Tabla de vueltas | Parciales de sector comparados en cada vuelta junto a tu mejor vuelta teórica. |
| Consistencia por sector | Gráficos de variación por tramo que muestran qué obstáculo o giro cuesta más tiempo durante una tanda. |
| Ajuste fino por portal | Selecciona el chip de un timer individual en **Señales** para ajustar un portal cerrado o rápido sin alterar el resto de la pista. |
