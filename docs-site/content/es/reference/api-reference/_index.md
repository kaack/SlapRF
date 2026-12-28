---
title: Referencia de API
weight: 2
sidebar:
  open: true
---

SlapRF Portable y el servidor LAN de SlapRF en Android exponen una API HTTP REST versionada (`/v1/...`) y flujos WebSocket en tiempo real (`/v1/ws/...`) en el puerto `8090` para crear overlays personalizados de OBS, controladores LED de portal, marcadores de carrera y scripts de automatización.

## API REST (OpenAPI 3.1.0)

Endpoints `/v1/*` orientados a recursos que cubren estado del sistema, pilotos, timers de hardware, sesiones de práctica con sus pistas y reglas de cronometraje, sesiones de carrera con sus pistas y reglas de cronometraje, enlaces de hardware, controles del simulador y almacenamiento.

- **Referencia interactiva**: [Explorar documentación de la API REST](/docs/es/reference/api-reference/rest/)
- **Especificación OpenAPI**: [Descargar openapi.yaml](/docs/specs/openapi.yaml)

## API de streaming (AsyncAPI 3.0.0)

Flujos WebSocket en tiempo real (`/v1/ws/*`) que entregan eventos JSON (`crossing`, `lap`, `filtered`, `race`, `practice`, `config`) y lotes binarios de telemetría RSSI a `50 Hz`.

- **Referencia interactiva**: [Explorar documentación de la API de streaming](/docs/es/reference/api-reference/async/)
- **Especificación AsyncAPI**: [Descargar asyncapi.yaml](/docs/specs/asyncapi.yaml)

## URL base del servidor y autenticación

Por defecto, SlapRF Portable escucha en `http://127.0.0.1:8090`. Para permitir que otros dispositivos de la misma red local Wi-Fi o Ethernet, como un PC de retransmisión con OBS o un marcador en pista, accedan a los endpoints REST y WebSocket `/v1`, inicia SlapRF con `-lan`:

```bash
./slaprf -lan -addr 0.0.0.0:8090
```

Si la autenticación básica está activada en **Ajustes -> Autenticación**, envía una cabecera estándar `Authorization: Basic <base64(user:pass)>` en las peticiones REST o crea una sesión autenticada mediante `POST /v1/auth/sessions`.

## Ejemplos rápidos de REST

Consultar el estado activo y mostrar indicativos de pilotos y mejores vueltas:

```bash
curl -s http://localhost:8090/v1/state | jq '.summaries[] | {callsign, totalLaps, bestLapSec}'
```

Crear un nuevo piloto (`201 Created` + cabecera `Location`):

```bash
curl -i -X POST http://localhost:8090/v1/pilots \
  -H "Content-Type: application/json" \
  -d '{"callsign":"VORTEX","phoneticName":"vor-teks"}'
```

Iniciar la manga preparada actual en la sesión de carrera activa:

```bash
curl -s -X POST http://localhost:8090/v1/race/sessions/current/heats/current:control \
  -H "Content-Type: application/json" \
  -d '{"action":"start","preemptOngoing":true}'
```

## Formato binario de telemetría por WebSocket (`/v1/ws/stream`)

Todos los mensajes JSON de eventos (`crossing`, `lap`, `filtered`, `race`, `practice`, `config`, `usbStatus`) están documentados de forma interactiva en la página de referencia [API WebSocket (AsyncAPI 3.0)](/docs/es/reference/api-reference/async/). Además, `/v1/ws/stream` multiplexa lotes de telemetría RSSI de `5.8 GHz` a `50 Hz` (`20 ms`) como **tramas binarias WebSocket** compactas en orden little-endian (`application/octet-stream`).

### Estructura de trama binaria de telemetría a 50 Hz

Cada mensaje binario de WebSocket comienza con una cabecera little-endian de 4 bytes seguida de `count` registros empaquetados (`20 + 4 * rssiCount` bytes por registro; `52` bytes por registro cuando `rssiCount == 8`):

| Desplazamiento (bytes) | Tipo (Little-Endian) | Campo | Descripción |
| :--- | :--- | :--- | :--- |
| `0` | `uint8` | `version` | Versión del protocolo binario (siempre `1`). |
| `1` | `uint8` | `rssiCount` | Número de valores `float` de canal RSSI por registro (normalmente `8`). |
| `2..3` | `uint16` | `count` | Número de registros de telemetría empaquetados en este lote. |
| `4 + i*stride + 0` | `uint8` | `timerId` | ID físico del timer (`1` = Hub `H1`, `2..7` = Spokes `T1..T6`). |
| `4 + i*stride + 1` | `uint8` | `reserved` | Siempre `0`. |
| `4 + i*stride + 2..3` | `uint16` | `batteryMv` | Tensión de alimentación del timer en milivoltios (por ejemplo, `4120`). |
| `4 + i*stride + 4..7` | `uint32` | `seqNum` | Contador monotónico de secuencia de barrido del timer. |
| `4 + i*stride + 8..15` | `float64` | `timestampUs` | Marca de tiempo en microsegundos en la base de tiempo del servidor. |
| `4 + i*stride + 16..19` | `float32` | `noiseFloorDbm` | Piso de ruido estimado en `5.8 GHz` en `dBm` (por ejemplo, `-94.5`). |
| `4 + i*stride + 20..` | `float32[rssiCount]` | `rssi` | Valores RSSI suavizados por ranura en `dBm`. |

### Ejemplo de cliente WebSocket en JavaScript / TypeScript

```javascript
const ws = new WebSocket("ws://localhost:8090/v1/ws/stream");
ws.binaryType = "arraybuffer";

ws.addEventListener("message", (event) => {
  if (typeof event.data === "string") {
    const msg = JSON.parse(event.data);
    if (msg.type === "lap") {
      const { lap } = msg.payload;
      console.log(`[LAP] ${lap.callsign} Lap ${lap.lapNumber}: ${lap.lapTimeSec.toFixed(3)}s`);
    } else if (msg.type === "crossing") {
      const c = msg.payload;
      console.log(`[GATE] ${c.callsign} -> ${c.gateName} (${c.peakRssiDbm.toFixed(1)} dBm)`);
    }
    return;
  }

  // Decodificar lote binario de telemetría RSSI a 50 Hz
  const view = new DataView(event.data);
  if (view.byteLength < 4 || view.getUint8(0) !== 1) return;
  const rssiCount = view.getUint8(1);
  const count = view.getUint16(2, true);
  const stride = 20 + 4 * rssiCount;

  for (let i = 0; i < count; i++) {
    const base = 4 + i * stride;
    const timerId = view.getUint8(base);
    const batteryMv = view.getUint16(base + 2, true);
    const seqNum = view.getUint32(base + 4, true);
    const timestampUs = view.getFloat64(base + 8, true);
    const noiseFloorDbm = view.getFloat32(base + 16, true);
    const rssi = [];
    for (let ch = 0; ch < rssiCount; ch++) {
      rssi.push(view.getFloat32(base + 20 + ch * 4, true));
    }
    // Usar { timerId, batteryMv, seqNum, timestampUs, noiseFloorDbm, rssi }
  }
});
```
