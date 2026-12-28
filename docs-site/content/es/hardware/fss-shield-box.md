---
title: Caja de blindaje FSS de 5.8 GHz
description: "Construye una caja de portal de 5 PCB con superficie selectiva en frecuencia que bloquea rebotes interiores de 5.8 GHz y deja pasar enlaces Wi-Fi, Bluetooth y OSD ExpressLRS de 2.4 GHz."
weight: 7
---

La caja de blindaje con superficie selectiva en frecuencia (FSS) de `5.8 GHz` coloca pantallas direccionales de radio alrededor de tu timer de portal. Cinco placas PCB idénticas de `62 x 62 mm` bloquean los rebotes laterales e inferiores de video en `5.8 GHz`, permiten la entrada de los pases verticales de `5.8 GHz` por la parte superior abierta y dejan pasar los enlaces inalámbricos de `2.4 GHz` a través de las paredes.

{{< themed-image light="images/fss-shield-principle.jpg" dark="images/fss-shield-principle-dark.jpg" alt="Cómo filtra las señales la caja de blindaje FSS de 5 PCB a 5.8 GHz" >}}

## ¿Por qué no usar papel metálico?

Cada timer `ESP32-C5` comparte una misma ruta de radio para el cronometraje de vueltas en `5.8 GHz` y los datos inalámbricos en `2.4 GHz`. Envolver un timer en papel de aluminio o cobre bloquea los rebotes laterales de `5.8 GHz`, pero también corta los paquetes de `2.4 GHz` de Wi-Fi, Bluetooth, ESP-NOW y OSD de ExpressLRS Backpack.

| Configuración | `5.8 GHz` desde arriba (portal) | `5.8 GHz` lateral y suelo | Enlaces inalámbricos `2.4 GHz` |
| :--- | :--- | :--- | :--- |
| Solo carcasa estándar | Pasa | Pasa (capta ecos de paredes y carriles vecinos) | Pasa |
| Papel metálico sólido | Pasa | Bloqueado | **Bloqueado** (corta Wi-Fi, BLE y OSD) |
| **Caja de blindaje FSS de 5.8 GHz** | **Pasa (refuerzo inferior de `+3.2 dB`)** | **Atenuado (`~5 a 8 dB`)** | **Pasa** |

Cada panel FR-4 de `62 x 62 mm` incorpora `34` resonadores de bucle de cobre grabados y sintonizados a `5.8 GHz` (`170` resonadores entre los cinco paneles). A `5.8 GHz`, los bucles resuenan y reflejan la energía de video hacia afuera. A `2.4 GHz`, los bucles son eléctricamente pequeños y dejan pasar los paquetes de datos con pérdida despreciable.

## Resultados medidos en vuelo interior (`~8 dB` de ganancia)

{{< themed-image light="images/fss-measured-passes.jpg" dark="images/fss-measured-passes-dark.jpg" alt="Cruces de portal en interior medidos sin y con la caja de blindaje FSS de 5 PCB" >}}

Probamos la caja ensamblada de 5 PCB en interiores en tandas consecutivas con el mismo timer `XIAO ESP32-C5`, antena plana `FPC`, trazado de pista y `0%` de sensibilidad RF (umbral de entrada de `-76.7 dBm`):

| Medición | Sin caja FSS | Con caja FSS sintonizada de 5 PCB | Cambio medido |
| :--- | :--- | :--- | :--- |
| **Pico vertical en el portal** | `-69.6 dBm` | **`-66.4 dBm`** | **`+3.2 dB` más fuerte** (la base FSS refleja hacia arriba) |
| **Piso de ruido de la sala** | `-81.6 dBm` | **`-86.9 dBm`** (toca piso de `-89 dBm`) | **`-5.3 dB` más silencioso** (`~70%` de potencia de eco bloqueada) |
| **Contraste portal-sala** | `12.0 dB` (solo por distancia) | **`20.5 dB`** (`12.0 + 8.5 dB`) | **`+8.5 dB` (`~86%` de ganancia en contraste de potencia)** |
| **Bloqueo directo de panel (tapa cubierta)** | `-66.4 dBm` (abierta arriba) | **`-73.7 dBm`** (6.º panel arriba) | **`-7.3 dB` de atenuación** (`~81%` de potencia `5.8 GHz` bloqueada) |
| **Peor eco de pared fuera del portal** | `-69.4 dBm` (falso cruce sobre umbral) | **Bajo el umbral de `-76.7 dBm`** | **`0` falsos cruces** en `12` vueltas consecutivas en interior |

¿Por qué una caja abierta de `62 mm` mide `5 a 8 dB` de atenuación en lugar de los valores ideales de una pared infinita simulada? En una caja compacta abierta por arriba, las ondas de `5.8 GHz` aún se difractan levemente por el borde superior y rebotan hacia abajo en el techo. Aun así, sumar `-5.3 dB` de supresión lateral con `+3.2 dB` de reflexión vertical en la base aporta **`+8.5 dB`** (`~7x` de separación de potencia) adicionales sobre la caída natural por distancia. Esto convierte trazas interiores ruidosas en cruces limpios de un solo pico, mientras la telemetría Wi-Fi a `100 Hz` y el OSD de gafas ExpressLRS funcionan sin cortes.

## Modelo 3D interactivo y descargas

Arrastra para girar la caja de 5 PCB ensamblada, alterna entre **Ensamblada**, **Explosionada** y **Placa de impresión**, o selecciona **Bastidor 3D**, **5 PCB FSS** y **Timer** para inspeccionar el interior en vista de rayos X. Usa los botones de la esquina inferior derecha para descargar el bastidor imprimible en 3D (`.3mf`) y el archivo de fabricación de PCB (`Gerber .zip`):

{{< case-viewer title="Caja de blindaje FSS de 5.8 GHz (5 PCB)" model="models/slaprf-fss-pcb-frame.3mf" gerber="models/jlcpcb-slaprf-fss-5g8-panel.zip" >}}

## Qué necesitas

| Componente | Cantidad | Notas y parámetros |
| :--- | :--- | :--- |
| **Paquete de 5 PCB FSS** | `1` lote (`5` placas idénticas de `62 x 62 mm`) | Sube [`jlcpcb-slaprf-fss-5g8-panel.zip`](/docs/models/jlcpcb-slaprf-fss-5g8-panel.zip) a JLCPCB o cualquier fabricante de PCB: `2 capas`, FR-4 de `1.6 mm`, cobre de `1 oz`, acabado `HASL`, `Cant. = 5`. Un lote promocional estándar de 5 unidades construye una caja completa (`1` suelo + `4` paredes). |
| **Bastidor impreso en 3D** | `1` cama (`9` piezas, `~22 g`) | Imprime [`slaprf-fss-pcb-frame.3mf`](/docs/models/slaprf-fss-pcb-frame.3mf) en `PLA` o `PETG` con capa de `0.20 mm`, `15%` de relleno y **sin soportes**. Incluye `1` base plana (`USB`), `4` esquineros inferiores (`B`) y `4` esquineros superiores (`T`). |
| **Velcro de doble cara** | `1` tira corta (`~20 x 30 mm`) | Fija un timer **WS C5 Zero**, **XIAO ESP32-C5** o **WS C5 Mini Kit** con su carcasa sobre la base plana (las placas largas `WS C5 Pico` y `WS C5 WiFi6 Kit` no caben en el hueco de `62 x 62 mm`). |

## Pasos de montaje

{{< themed-image light="images/fss-shield-assembly-steps.jpg" dark="images/fss-shield-assembly-steps-dark.jpg" alt="Montaje en 3 pasos de la caja de blindaje FSS de 5 PCB a 5.8 GHz" >}}

Cada pieza impresa lleva una marca grabada de alineación (`USB` en la base plana, `B` debajo de los cuatro esquineros inferiores y `T` encima de los cuatro esquineros superiores). No requiere tornillos, pegamento ni herramientas:

1. **Imprime el bastidor**: Imprime `slaprf-fss-pcb-frame.3mf` en `PLA` o `PETG` sin soportes. Las nueve piezas cargan preorientadas planas sobre la cama.
2. **Encaja la base en los esquineros `B`**: Coloca la base plana impresa (marca `USB` hacia arriba) encima de una PCB FSS (PCB de suelo n.º 1) alineando sus muescas `USB`. Desliza horizontalmente los cuatro esquineros inferiores **`B`** en las cuatro esquinas hasta que las nervaduras sujeten ambas piezas.
3. **Fija el timer plano en el fondo**: Sujeta el timer en su carcasa y la antena planos en el centro de la base con velcro de doble cara. Pasa el cable de alimentación `USB-C` por la muesca inferior `USB`.
4. **Inserta las cuatro PCB laterales con la muesca hacia arriba**: Desliza las cuatro PCB FSS restantes en las ranuras verticales de los esquineros **`B`** con **las cuatro muescas mirando hacia arriba** en el borde superior.
5. **Presiona los esquineros superiores `T`**: Encaja hacia abajo los cuatro esquineros superiores **`T`** en las esquinas superiores para bloquear las cuatro paredes formando un cubo rígido.

## Reglas clave de colocación

Las pruebas de vuelo en interior demostraron que dos detalles marcan la mayor diferencia en la atenuación real:

- **Mantén el timer y la antena planos sobre el fondo**: No coloques la antena en vertical hacia la abertura superior. Fijar el timer y la antena planos sobre la base mantiene la antena resguardada tras las cuatro paredes FSS de `62 mm` y permite que la PCB inferior refleje ganancia hacia arriba (`+3.2 dB`) directo hacia el portal.
- **Orienta las cuatro paredes laterales con sus muescas hacia arriba**: Cada panel de `62 x 62 mm` tiene una muesca de `13.4 x 8.2 mm` para que los cinco paneles compartan un mismo diseño de PCB. Solo la base inferior usa esa muesca para sacar el cable `USB-C` bajo la pared frontal. Colocar las cuatro paredes verticales con la muesca arriba elimina huecos laterales bajos junto a la antena.
- **Deja las baterías externas fuera de la caja**: Coloca tu batería externa USB en el suelo fuera de la caja FSS para que las celdas metálicas no queden encima ni al lado de la antena del timer.

## Referencia

La geometría del resonador de bucle cuadrado convolucionado de cuatro brazos está adaptada de investigaciones sobre superficies selectivas en frecuencia en sustratos FR-4 de `1.6 mm` (véase T.Y. Hong et al., *"Study of 5.8 GHz Band-Stop Frequency Selective Surface (FSS)"*, *International Journal of Integrated Engineering*, Vol. 11, N.º 4, págs. 244-251, 2019, [DOI: 10.30880/ijie.2019.11.04.028](https://doi.org/10.30880/ijie.2019.11.04.028)).
