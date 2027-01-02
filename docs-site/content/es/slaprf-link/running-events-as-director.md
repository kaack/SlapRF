---
title: Dirigir eventos como director
weight: 11
audience: [race_directors, practice_directors]
---

Los directores de carrera y de práctica pueden dirigir una sesión completa desde la línea de vuelo y seguir volando sus propias tandas y mangas con la misma radio.

## Asigna el rol de director

En la app SlapRF, el rol de **Director** se asigna por carrera o por sesión de práctica. Puedes activar un solo director o varios codirectores en el mismo evento.

1. Abre **Pilotos**, **Práctica -> Pilotos** o **Carreras -> Pilotos** en la app SlapRF.
2. Haz clic en el icono **SlapRF Link** en la fila del piloto.
3. Selecciona la pestaña **Roles**.
4. Activa **Director** en cada carrera o sesión de práctica que dirigirá ese piloto y haz clic en **Guardar**.

Si el piloto ya tiene abierto **SlapRF Link** en su radio, su rol se actualiza automáticamente por Wi-Fi local.

## Abre o cambia de evento en la radio

Los pilotos estándar se unen a la sesión que esté activa en la pista. Los pilotos con el rol de **Director** tienen un selector de eventos en la radio para abrir, revisar o iniciar cualquier sesión:

1. Selecciona una carrera o sesión de práctica en la lista **Seleccionar evento** para revisar su estado, formato y cantidad de pilotos.
2. Selecciona **Abrir** para entrar a ese evento en **Vista de director**.
3. Abre **Operar** para iniciar, pausar o reanudar la sesión. Si ya hay otro evento activo en la pista, confirma el aviso para pausar primero el otro evento.
4. Para cambiar a otra carrera o sesión de práctica más adelante, pulsa **RTN** o toca la flecha atrás desde el menú principal para volver a **Seleccionar evento**.

## Alterna entre Vista de director y Vista de piloto

Cuando vuelas en la misma carrera o sesión de práctica que diriges, puedes cambiar entre **Vista de director** y **Vista de piloto** en cualquier momento desde el menú principal:

{{< themed-image light="/images/slaprf-link-director-role-switch.gif" dark="/images/slaprf-link-director-role-switch-dark.gif" alt="Cambio entre Vista de director y Vista de piloto en radios EdgeTX a color" >}}

- **Vista de director (`DIR`)**: Ajusta las reglas de pista, registra pilotos, opera mangas y revisa cruces RSSI de `5.8 GHz`.
- **Vista de piloto (`PILOT`)**: Abre **My Race** o **My Practice** para ver tu manga y canal asignados, enviar tu canal VTX a tu dron, marcarte como **Listo**, unirte a la cola de la línea de vuelo y leer tus parciales personales.

### Radios a color

Usa el interruptor **`DIR | PILOT`** en la barra superior del menú principal. Toca **`PILOT`** directo en radios táctiles, o gira la rueda selectora hasta **`DIR | PILOT`** y pulsa **ENTER** para cambiar de vista. Selecciona **`DIR`** en el mismo lugar para volver a **Vista de director**.

### Radios monocromáticas

Las radios monocromáticas ofrecen el mismo cambio entre **`DIR`** y **`PILOT`** en ambos estilos de menú:

- **Menú carrusel**: Gira la rueda selectora hasta la insignia **`DIR`** o **`PILOT`** en la esquina superior derecha de la barra de encabezado y pulsa **ENTER**. Gira para cambiar la insignia y vuelve a pulsar **ENTER** para cambiar de vista.
- **Menú de lista**: Selecciona la fila **Vista actual** en la parte superior del menú principal, gira la rueda selectora para alternar entre **`DIR`** y **`PILOT`**, y pulsa **ENTER**.

{{< themed-image light="/images/slaprf-link-director-mono-switch.png" dark="/images/slaprf-link-director-mono-switch-dark.png" alt="Cambio entre Vista de director y Vista de piloto en radios EdgeTX monocromáticas" >}}

> [!TIP]
> Los [interruptores de radio del director](../director-switches/) vinculados siguen activos mientras estás en **Vista de piloto**. Puedes activar **Iniciar / Detener manga** directo desde tu pantalla **My Race** en los bloques de salida, y **Parada de emergencia** funciona desde cualquier pantalla de carrera.

## Herramientas de director en la línea de vuelo

| Pantalla | Qué puedes hacer |
| :--- | :--- |
| **Pista** | Ajustar el tiempo mínimo de vuelta y comprobar el estado de los timers de portal. |
| **Pilotos** | Registrar o retirar pilotos de la lista y asignar canales de video. |
| **Cola** | Gestionar la cola de pilotos en la línea de vuelo durante etapas de Clasificatoria abierta. |
| **Operar** | Avisar a los pilotos asignados, enviar canales VTX, iniciar o pausar el reloj y confirmar resultados de manga. |
| **Calendario** | Recorrer mangas completadas, activas y próximas en todo el bracket. |
| **Revisar** | Desbloquear mangas o abrir vueltas de práctica recientes en el **Editor de cruces RSSI** para añadir, mover o ignorar pases por portal. |
| **Clasificación** | Consultar la tabla de posiciones en vivo o la clasificación de vueltas más rápidas en práctica. |
| **Señales** | Supervisar barras RSSI en vivo de `5.8 GHz` y trazas por canal de los pilotos activos. |

## Envía alertas a los pilotos desde la app SlapRF

Desde la computadora de cronometraje, abre la página de configuración **Pilot Link** en la app principal de SlapRF para hacer vibrar o enviar un mensaje a un solo piloto, o para difundir un mensaje a todas las radios y teléfonos en línea. Consulta [Ajustes y Pilot Link](../pilot-link-settings/#la-página-de-configuración-pilot-link).
