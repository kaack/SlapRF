---
title: Dirigir eventos como director
weight: 9
---

Los directores de carrera y de práctica pueden dirigir toda una sesión desde la línea de vuelo y, al mismo tiempo, volar sus propias tandas y mangas con la misma radio.

## Asignar el rol de Director

En la app SlapRF, el rol de **Director** se asigna por carrera o sesión de práctica. Puedes habilitar un único director o varios codirectores en el mismo evento.

1. Abre **Pilotos**, **Práctica -> Pilotos** o **Carreras -> Pilotos** en la app SlapRF.
2. Haz clic en el icono de **SlapRF Link** en la fila del piloto.
3. Selecciona la pestaña **Roles**.
4. Activa **Director** en cada carrera o sesión de práctica que ese piloto vaya a dirigir y haz clic en **Guardar**.

Si el piloto ya tiene **SlapRF Link** abierto en su radio, su rol se actualiza automáticamente por el Wi-Fi local.

## Abrir o cambiar de evento en la radio

Los pilotos estándar entran directamente en la sesión activa en la pista. Los pilotos con rol de **Director** disponen de un selector de eventos en la radio para abrir, inspeccionar o iniciar cualquier sesión:

1. Selecciona una carrera o sesión de práctica en la lista `Select Event` para consultar su estado, formato y número de pilotos.
2. Selecciona `Open` para entrar en ese evento en la **vista de director**.
3. Abre `Run` para iniciar, pausar o reanudar la sesión. Si ya hay otro evento activo en la pista, confirma el aviso para pausar primero el otro evento.
4. Para cambiar más tarde a otra carrera o sesión de práctica, pulsa `RTN` o toca la flecha de retroceso en el menú principal para volver a `Select Event`.

## Alternar entre vista de director y vista de piloto

Cuando vuelas en la misma carrera o sesión de práctica que diriges, puedes alternar entre la **vista de director** y la **vista de piloto** en cualquier momento desde el menú principal:

{{< themed-image light="/images/slaprf-link-director-role-switch.gif" dark="/images/slaprf-link-director-role-switch-dark.gif" alt="Cambio entre vista de director y vista de piloto en radios EdgeTX a color" >}}

- **Vista de director (`DIR`)**: Gestiona las reglas de pista, registra pilotos, dirige mangas y revisa cruces RSSI de `5.8 GHz`.
- **Vista de piloto (`PILOT`)**: Abre `My Race` (Mi carrera) o `My Practice` (Mi práctica) para ver tu manga y canal asignados, enviar el canal VTX a tu dron, marcarte como listo con `Ready`, entrar en la cola de línea de vuelo y consultar tus parciales de vuelta.

### Radios a color

Usa el selector **`DIR | PILOT`** en la barra superior del menú principal. Toca **`PILOT`** directamente en radios táctiles, o gira la rueda de desplazamiento hasta **`DIR | PILOT`** y pulsa `ENTER` para cambiar de vista. Selecciona **`DIR`** en el mismo lugar para volver a la **vista de director**.

### Radios monocromáticas

Las radios monocromáticas ofrecen el mismo selector entre **`DIR`** y **`PILOT`** en ambos estilos de menú:

- **Menú en carrusel (`Carousel`)**: Gira la rueda de desplazamiento hasta la insignia **`DIR`** o **`PILOT`** en la esquina superior derecha de la barra de encabezado y pulsa `ENTER`. Gira la rueda para cambiar la insignia y pulsa `ENTER` para alternar la vista.
- **Menú en lista (`List`)**: Selecciona la fila `Current View` en la parte superior del menú principal, gira la rueda de desplazamiento para alternar entre **`DIR`** y **`PILOT`**, y pulsa `ENTER`.

{{< themed-image light="/images/slaprf-link-director-mono-switch.png" dark="/images/slaprf-link-director-mono-switch-dark.png" alt="Cambio entre vista de director y vista de piloto en radios EdgeTX monocromáticas" >}}

> [!TIP]
> Los [interruptores de radio del director](../director-switches/) asignados siguen activos mientras estás en la **vista de piloto**. Puedes accionar `Start / Stop Heat` directamente desde tu pantalla `My Race` en las plataformas de salida, y `Emergency Stop` funciona desde cualquier pantalla de carrera.

## Herramientas del director en línea de vuelo

| Pantalla | Qué puedes hacer |
| :--- | :--- |
| **`Track`** | Ajustar el tiempo mínimo de vuelta y comprobar el estado de los timers de portal. |
| **`Pilots`** | Registrar o dar de baja pilotos en la lista y asignar canales de video. |
| **`Queue`** | Gestionar la cola de pilotos en línea de vuelo durante etapas de clasificatoria abierta. |
| **`Run`** | Avisar a los pilotos asignados a puesto, enviar canales VTX, iniciar o pausar el reloj y confirmar finales de manga. |
| **`Schedule`** | Consultar las mangas completadas, activas y próximas en todo el bracket. |
| **`Review`** | Desbloquear mangas o abrir vueltas recientes de práctica en el **Editor de cruces RSSI** para añadir, mover o ignorar pases de portal. |
| **`Standings`** | Ver la clasificación de carrera en vivo o las tablas de vuelta rápida en práctica. |
| **`Signals`** | Supervisar en vivo las barras RSSI de `5.8 GHz` y las trazas por canal de los pilotos activos. |

## Alertar a los pilotos desde la app SlapRF

Desde el equipo de cronometraje, abre **Pilot Link** para hacer vibrar o enviar un mensaje a un solo piloto, o para difundir un mensaje a todas las radios y teléfonos en línea. Consulta [Ajustes y Pilot Link](../pilot-link-settings/#página-pilot-link).
