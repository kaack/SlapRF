---
title: Organizar una carrera
weight: 4
audience: [race_directors]
---

SlapRF incluye un espacio completo de control de carrera para eventos de club, clasificatorias, brackets eliminatorios y carreras oficiales de capítulos MultiGP.

## Crear o importar

Abre **Carrera** en la navegación principal para iniciar un evento nuevo:

| Opción | Flujo de trabajo |
| :--- | :--- |
| Plantillas integradas | Empieza con Clasificación + Finales, Doble eliminación, Eliminación simple, Clasificatoria abierta, Finales por puntos, Chase the Ace o un formato personalizado en blanco. |
| Importación MultiGP | Añade la clave API de tu capítulo en **Ajustes -> MultiGP** para descargar pilotos inscritos, canales VTX y rondas directamente desde MultiGP. |

## Pista y reglas de cronometraje

Dentro del evento, abre **Pista** para configurar el circuito de esa carrera:

- Arrastra los timers activos a la línea de pista en orden de vuelo y haz clic en la bandera a cuadros bajo el portal de Salida / Meta.
- Con timers SlapRF, selecciona **AI** o **DSP** en **Detector de cruce**. Consulta [Detección y entrenamiento IA](/docs/es/journeys/ai-crossing-detection/).
- Define las **Reglas de cronometraje** globales de la pista o selecciona el chip de un timer individual para aplicar reglas específicas a un portal.

Cada carrera guarda su propia pista y reglas de cronometraje de forma independiente. Cuando una carrera se marca como completada o descartada, su pista y reglas quedan bloqueadas en modo de solo lectura.

## Formato y mangas

Dentro del evento, abre **Configuración** para definir etapas, reglas de avance y alineaciones de mangas con cualquiera de los dos editores:

- **Lienzo de formato**: arrastra nodos de etapa y conecta cables de avance visualmente, por ejemplo enviando al Top 8 de Clasificación al bracket principal de Doble eliminación y de los puestos 9 al 16 a Consolación.
- **Tabla de configuración**: edita el número de mangas, puestos por manga, canales VTX, duración de manga y criterio de puntuación.

> [!TIP]
> Activa el modo **Simulador** antes del día del evento para probar progresiones de etapas, reglas de avance y desempates de principio a fin sin hardware conectado.

## Control de carrera en vivo

Cambia a la pestaña **Carrera** cuando los pilotos suban a la línea de vuelo:

1. Selecciona la siguiente manga y confirma los canales VTX asignados. Si los pilotos usan ExpressLRS Backpack, haz clic en **Enviar canales** para configurar por aire el canal de sus gafas y el VTX de su dron antes de armar (consulta [Control VTX en carrera](/docs/es/journeys/vtx-control/)).
2. Haz clic en **Iniciar manga**. SlapRF anuncia la preparación, ejecuta el retardo de salida configurado, hace sonar la bocina de salida y arma la detección de cruces.
3. Durante la manga, la tabla de posiciones, las diferencias de parciales y los anuncios de líder y vueltas se actualizan en tiempo real. Al agotarse el reloj, suena la bocina de fin de tiempo mientras el cronometraje sigue abierto hasta que los pilotos en pista terminen su vuelta actual.
4. Haz clic en **Siguiente manga** para avanzar; al completarse una etapa, los siguientes brackets asignan sus puestos automáticamente.

## Revisión de comisario

Si un piloto reclama un cruce no contado o una salida adelantada, abre el panel de revisión de la manga terminada en **Control de carrera** para inspeccionar la forma de onda RSSI de Salida / Meta junto a cada marcador de cruce. El director de carrera puede invalidar un pase falso, insertar un cruce omitido en su pico exacto o programar una repetición de manga, actualizando la clasificación al instante (consulta [Gestión de vueltas, cruces y pausas](/docs/es/journeys/managing-laps/)).

## Resultados y MultiGP

Abre la vista de podio en cualquier momento para consultar la clasificación general del evento. En carreras de capítulos MultiGP, haz clic en **Subir a MultiGP** para publicar los tiempos de rondas completadas y las posiciones finales en la página oficial del evento en MultiGP.
