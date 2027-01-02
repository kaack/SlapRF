---
title: Interruptores de radio del director
weight: 12
audience: [race_directors]
---

Asigna interruptores físicos o interruptores lógicos de EdgeTX en tu radio para iniciar, cancelar, finalizar o detener de emergencia una manga de carrera sin soltar los sticks.

## Configurar interruptores

1. Asigna a tu perfil de piloto el [rol de Director](../running-events-as-director/) y abre la carrera en **SlapRF Link** desde tu radio.
2. Abre `Settings` (Ajustes) desde el menú de director de carrera.
3. Selecciona `Start / Stop Heat` (Iniciar / detener manga) o `Emergency Stop` (Parada de emergencia) y pulsa `ENTER` para editar la asignación.
4. Elige un interruptor con cualquiera de estos dos métodos:
   - **Detección automática**: Acciona un interruptor físico o activa un interruptor lógico. El cuadro se actualiza en vivo con el nombre y la posición del interruptor mientras permanece en modo de edición para que puedas probar cada posición.
   - **Rueda de desplazamiento**: Gira la rueda para elegir `OFF`, una posición de interruptor físico o un interruptor lógico de `L01` a `L16`.
5. Pulsa `ENTER` para guardar o pulsa `RTN` para cancelar.

SlapRF Link guarda tus asignaciones en la tarjeta SD de la radio. Los interruptores funcionan siempre que SlapRF Link esté abierto en la pantalla de tu radio y tengas el rol de Director en la carrera activa.

## Acciones de los interruptores

| Asignación | Estado de la manga | Acción | Activo con el dron armado |
| :--- | :--- | :--- | :---: |
| **`Start / Stop Heat`** | Preparada | Inicia la cuenta atrás de la manga | {{< no >}} |
| **`Start / Stop Heat`** | Cuenta atrás | Cancela la cuenta atrás | {{< no >}} |
| **`Start / Stop Heat`** | En curso | Finaliza la manga | {{< no >}} |
| **`Emergency Stop`** | Cualquiera | Detiene la manga e indica a los pilotos mantenerse en plataforma | {{< yes >}} |

### Dónde funciona cada interruptor

- **`Start / Stop Heat`**:
  - Pantalla `Run` en la vista de director de carrera
  - Pantalla `My Race` en la vista de piloto de carrera
- **`Emergency Stop`**:
  - Cualquier pantalla en la vista de director o de piloto de carrera, excepto `Settings`

## Tipos de interruptores compatibles

SlapRF Link dispara la acción una sola vez en cada transición hacia la posición asignada.

- **Interruptor momentáneo**: Pulsa una vez para activar y suelta. Ideal para `Start / Stop Heat`, por ejemplo `SH ↓`.
- **Interruptor de 2 posiciones**: Cambia a la posición asignada para activar. Regresa a la posición anterior y vuelve a accionarlo para activarlo de nuevo.
- **Interruptor de 3 posiciones**: Asigna la posición arriba, centro o abajo. Si asignas la posición central, se activa al pasar de arriba al centro o de abajo al centro.
- **Interruptor lógico**: Asigna de `L01` a `L16`. Se activa cada vez que el interruptor lógico pasa a verdadero.

## Ejemplo: Combinación de dos interruptores para parada de emergencia

Combina dos interruptores en EdgeTX para exigir la pulsación deliberada de ambos antes de activar `Emergency Stop`:

1. Abre `Model Setup -> Logical Switches` en tu radio.
2. Configura `L01` con `Func = AND`, `V1 = SH↓` y `V2 = SF↓`.
3. Opcionalmente, ajusta `Delay` en `0.3` para exigir mantenerlos pulsados brevemente.
4. Abre `SlapRF Link -> Race Director -> Settings -> Emergency Stop` y pulsa `ENTER`.
5. Acciona `SH↓` y `SF↓` a la vez hasta que aparezca `L01`, y pulsa `ENTER` para guardar.
