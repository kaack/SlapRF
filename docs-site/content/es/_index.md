---
title: Documentación de SlapRF
linkTitle: Descripción general
type: docs
cascade:
  type: docs
---

SlapRF es un sistema de código abierto de cronometraje y gestión de carreras de drones FPV a 5.8 GHz diseñado para práctica individual, sesiones de club y eventos de carreras organizados.

SlapRF consta de dos partes que puedes usar juntas o por separado:

| Componente | Resumen |
| :--- | :--- |
| SlapRF App | Aplicación nativa de cronometraje y control de carrera para Android, iOS, iPadOS, Windows, macOS y Linux. |
| Hardware SlapRF | Timers de portal DIY de 5.8 GHz armados con placas comerciales `ESP32-C5`, sin soldaduras ni PCBs personalizadas. |

> [!IMPORTANT]
> La aplicación de cronometraje SlapRF y el hardware de portales SlapRF están optimizados para funcionar juntos, especialmente para el cronometraje inalámbrico de parciales con múltiples portales. Se incluye compatibilidad con FPVGate, RotorHazard e ImmersionRC LapRF 8-Way para pilotos y clubes que ya cuentan con esos sistemas.

## Guías de documentación

{{< cards >}}
  {{< card link="downloads" title="Descargas" icon="download" subtitle="Descarga la aplicación SlapRF para Windows, macOS, Linux, Raspberry Pi, Android e iOS." >}}
  {{< card link="getting-started/installation" title="Instalar la aplicación" icon="terminal" subtitle="Configuración paso a paso en Android, iOS, iPadOS, Windows, macOS, Linux y Raspberry Pi." >}}
  {{< card link="getting-started/supported-hardware" title="Hardware compatible" icon="chip" subtitle="Compara placas verificadas ESP32-C5 y ESP32-P4-NANO para timers de portal y sistemas de terceros." >}}
  {{< card link="tutorials" title="Tutoriales en video" icon="play" subtitle="Mira guías en video paso a paso sobre flasheo, detección por IA, clasificatorias y brackets." >}}
  {{< card link="hardware/board-and-antenna-selection" title="Selección de placa y antena" icon="wifi" subtitle="Compara tamaños de placas de timer y elige antenas cerámicas, PCB, FPC o látigo SMA." >}}
  {{< card link="hardware/parts-and-assembly" title="Armar hardware SlapRF" icon="chip" subtitle="Ensambla timers de portal inalámbricos o PoE sin soldar." >}}
  {{< card link="hardware/3d-printed-cases" title="Carcasas impresas en 3D" icon="cube" subtitle="Previsualiza carcasas de cierre a presión en 3D interactivo y descarga archivos .3mf por placa." >}}
  {{< card link="hardware/flashing" title="Flashear firmware" icon="lightning-bolt" subtitle="Flashea placas Hub y Spoke por Ethernet, USB, Wi-Fi o Bluetooth desde el navegador." >}}
  {{< card link="hardware/poe-ethernet" title="Ethernet PoE" icon="server" subtitle="Lleva alimentación y Ethernet por cable al portal de salida / meta con un solo cable de red." >}}
  {{< card link="hardware/status-leds" title="Patrones de LED de estado" icon="sparkles" subtitle="Consulta animaciones en vivo y secuencias para el LED amarillo del XIAO y el LED RGB de Waveshare." >}}
  {{< card link="timing-accuracy/results-and-methodology" title="Precisión de cronometraje" icon="chart-bar" subtitle="Revisa pruebas ópticas de precisión a 240 FPS con cámara en meta y reproduce los ensayos de forma independiente." >}}
  {{< card link="journeys/practice" title="Práctica individual y de club" icon="play" subtitle="Conecta tu timer y vuela al instante con la IA SlapRF Base o umbrales DSP calibrados." >}}
  {{< card link="journeys/multi-gate-splits" title="Parciales con múltiples portales" icon="chart-bar" subtitle="Coloca timers adicionales en la pista para medir parciales de sector." >}}
  {{< card link="journeys/ai-crossing-detection" title="Detección y entrenamiento IA" icon="sparkles" subtitle="Vuela de inmediato con SlapRF Base, ajusta modelos personalizados o usa umbrales DSP." >}}
  {{< card link="journeys/race-events" title="Organizar una carrera" icon="flag" subtitle="Gestiona brackets, mangas, bocinas de salida, formas de onda para comisarios y sincronización MultiGP." >}}
  {{< card link="journeys/managing-laps" title="Gestión de vueltas y pausas" icon="adjustments" subtitle="Corrige falsos disparos RF, anula vueltas con portal omitido y divide cambios de batería en la traza RSSI." >}}
  {{< card link="journeys/third-party-timers" title="Timers de terceros" icon="server" subtitle="Conecta el software SlapRF a timers existentes FPVGate, RotorHazard o LapRF 8-Way." >}}
  {{< card link="slaprf-link" title="SlapRF Link (EdgeTX)" icon="wifi" subtitle="Flashea los chips ExpressLRS TX y Backpack de tu emisora, instala la app Lua y controla sesiones desde la radio." >}}
  {{< card link="journeys/ai-and-mcp" title="Asistente IA y MCP" icon="terminal" subtitle="Controla carreras, prácticas, timers y pantallas por voz o desde Antigravity, Claude y Codex." >}}
  {{< card link="journeys/osd-lap-timing" title="Tiempos de vuelta en OSD" icon="eye" subtitle="Muestra tiempos de vuelta en vivo y cuentas regresivas en el OSD de tus gafas mediante ExpressLRS Backpack." >}}
  {{< card link="journeys/vtx-control" title="Control de VTX en carrera" icon="wifi" subtitle="Asegura que cada piloto esté en el canal de video y potencia VTX correctos antes de iniciar una manga." >}}
  {{< card link="reference/troubleshooting" title="Solución de problemas" icon="support" subtitle="Resuelve problemas de flasheo USB, enlaces Bluetooth y Wi-Fi, calibración y alimentación." >}}
{{< /cards >}}
