---
title: Gestión de vueltas, cruces y pausas
linkTitle: Gestión de vueltas y pausas
weight: 5
audience: [pilots, practice_directors, race_directors]
---

SlapRF guarda los cruces de portal sin procesar como fuente de verdad y calcula las vueltas de forma dinámica. Cada edición de cruce, vuelta anulada o pausa de cambio de batería recalcula al instante los parciales y la clasificación sin borrar la telemetría RSSI grabada.

{{< themed-image light="images/lap-management-rssi.png" dark="images/lap-management-rssi-dark.png" alt="Tres casos de edición de forma de onda RSSI: ignorar un falso disparo RF, anular una vuelta con portal omitido e insertar una pausa por cambio de batería" >}}

## Elegir la edición adecuada

| Evento de vuelo | Acción de edición | Efecto en vueltas vecinas y estadísticas |
| :--- | :--- | :--- |
| **1. Falso disparo RF (vuelta corta)** | Ignorar o eliminar el **cruce** espurio. | Omite el falso pase intermedio y une los tramos en el tiempo real de la vuelta (`4.00s + 10.00s -> 14.00s`). |
| **2. Portal omitido en una vuelta real** | **Práctica / Clasificación a vuelta rápida**: anular la vuelta.<br>**Salida simultánea / Clasificación por vueltas consecutivas**: invalidar el cruce. | Anular la vuelta conserva ambos cruces límite para que las vueltas vecinas sigan intactas (y corta cualquier racha consecutiva). Invalidar el cruce une `L2 + L3` en una sola vuelta más larga (`23.00s`). |
| **3. Aterrizaje / Cambio de batería** | Insertar una **`Pausa`** (automática mediante **`Tiempo máx. de vuelta`** o manual en el gráfico RSSI). | Cierra la tanda anterior en el último pase de portal, descarta la espera en mesa y toma el siguiente pase tras despegar como una nueva salida. |

## Práctica

Abre **Práctica -> Revisión** para editar las vueltas del piloto seleccionado:

- **Anular o restaurar una vuelta**: haz clic en **Anular vuelta** en una fila para excluir una vuelta con portal omitido del mejor tiempo y del promedio, manteniendo intactas las vueltas contiguas. Haz clic en **Restaurar vuelta** para deshacer.
- **Editar cruces en el gráfico RSSI**: haz clic en **RSSI** en una fila y pulsa el icono del candado para desbloquear la edición. Haz clic en **`×`** para eliminar un pico falso, arrastra un marcador al pico real o haz clic en **`+`** para añadir un pase omitido.
- **Añadir o quitar una pausa**: haz clic en **RSSI** en una vuelta larga y pulsa **Pausa** en la cabecera del editor, o configura **Tiempo máx. de vuelta** en **Práctica -> Pista** para separar paradas automáticamente. Haz clic en quitar sobre cualquier fila de `Pausa` en **Revisión** para volver a unir dos tandas.

## Carreras

Edita vueltas en **Carrera -> Control** durante una manga o en **Carrera -> Revisión** al terminar (si la manga ya está **Confirmada**, cambia primero su selector a **Revisión**):

- **Hacer clic en una etiqueta de vuelta**: haz clic en cualquier vuelta de la fila de un piloto para alternar su estado. En clasificatorias a **Vuelta más rápida**, esto anula solo esa vuelta; en clasificatorias por **Vueltas consecutivas** y carreras de **Salida simultánea**, une ese pase con la vuelta siguiente.
- **Editar el gráfico RSSI**: haz clic en el icono de señal junto al indicativo del piloto en la revisión de la manga para ignorar o eliminar un pico RF falso, arrastrar un marcador al pico o pulsar **`+`** para añadir un pase omitido, y luego haz clic en **Guardar**.
- **Definir estado del piloto**: abre el menú de comisario en la fila del piloto para aplicar `DNF`, `DNS`, `DQ` o una penalización de tiempo, y luego cambia la manga a **Confirmada**.
