---
title: Controles y navegación
weight: 9
audience: [pilots, race_directors, practice_directors]
---

Puedes manejar todas las pantallas de la app Lua **SlapRF Link** con una sola mano mediante la **rueda de desplazamiento** de tu radio y el botón `RTN`. En radios con pantalla táctil a color, también puedes tocar directamente cualquier botón o fila.

## Controles físicos y pantalla táctil

| Control | Función |
| :--- | :--- |
| **Rueda de desplazamiento (girar)** | Mueve el foco entre los controles de la pantalla actual o desplaza las filas dentro de una lista activa. |
| **`ENTER` (pulsar rueda)** | Activa el botón enfocado, entra en una lista o gráfica enfocada, o selecciona la fila resaltada. |
| **`RTN`** | Sale de una lista, gráfica o ventana emergente activa. Desde los controles superiores de la página, vuelve a la pantalla anterior. |
| **`PAGE>` / `PAGE<`** | Salta directamente entre pestañas en pantallas con varias pestañas, como la configuración de pista y la clasificación. |
| **Pantalla táctil** | Toca directamente cualquier botón, pestaña o fila en radios táctiles a color, o arrastra hacia arriba y abajo para desplazar listas. |

## Leer el indicador de foco

Al girar la rueda de desplazamiento, se mueve un resaltado de foco que indica qué control responde al pulsar `ENTER`:

- **Pantallas a color**: Un **borde neón color Volt** rodea el botón, pestaña, cuadro de lista o fila activa, con una barra Volt en el borde izquierdo de las tarjetas enfocadas.
- **Pantallas monocromáticas**: Los cuadros de lista de nivel superior muestran un **contorno rectangular sólido** y los botones inferiores activos invierten sus colores. Dentro de una lista, la fila activa se resalta como una **barra sólida invertida**.

## Navegar en pantallas con listas

Muchas pantallas combinan una lista desplazable con botones de acción debajo, como `Scan`, `Saved` y `More`. SlapRF Link separa el foco de la página y el desplazamiento de la lista en dos niveles:

{{< themed-image light="/images/slaprf-link-navigation.gif" dark="/images/slaprf-link-navigation-dark.gif" alt="Navegación en dos niveles para listas y controles en radios EdgeTX a color" >}}

1. **Moverse por los controles de la página**: Al abrir una pantalla, el foco comienza en el **cuadro exterior de la lista**. Gira la rueda de desplazamiento para alternar entre el cuadro de lista y los botones de la pantalla.
2. **Entrar en la lista**: Con el cuadro exterior de la lista resaltado, pulsa `ENTER`. El foco pasa a la primera fila dentro de la lista. Gira la rueda para desplazarte por las filas y pulsa `ENTER` en una fila para seleccionarla.
3. **Salir de la lista**: Pulsa `RTN` una vez para salir de la lista y devolver el foco al cuadro exterior. Pulsa `RTN` una segunda vez para regresar a la pantalla anterior.

> [!TIP]
> La barra de estado inferior en pantallas a color muestra tu nivel de foco actual: **`ENTER list to scroll`** fuera de una lista y **`ENTER select | RTN exit list`** dentro de una lista. En radios táctiles, toca cualquier fila visible para seleccionarla con un solo toque.

### Foco de listas en pantallas monocromáticas

Las radios monocromáticas como la RadioMaster Boxer siguen el mismo patrón: `ENTER` para entrar en la lista y `RTN` para salir:

{{< themed-image light="/images/slaprf-link-mono-navigation.png" dark="/images/slaprf-link-mono-navigation-dark.png" alt="Foco del cuadro de lista frente a selección de filas en radios EdgeTX monocromáticas" >}}

## Gráficas y estilos de menú

- **Editor de cruces RSSI**: Resalta el marco de la forma de onda y pulsa `ENTER` para entrar. Gira la rueda de desplazamiento para recorrer la traza RSSI de `5.8 GHz` o mover un marcador de cruce seleccionado, y pulsa `RTN` para volver a los botones de la barra de herramientas.
- **Menú principal en carrusel o lista**: Tanto las radios a color como las monocromáticas incluyen un menú de iconos grandes (`Carousel`) y un menú compacto en lista (`List`). Cambia entre ambos en `Settings -> Menu Style`.
- **Bloqueo de seguridad con el dron armado**: Si armas tu dron mientras SlapRF Link está abierto, la app bloquea los controles interactivos para que una pulsación accidental no cambie canales ni detenga una manga en pleno vuelo.
