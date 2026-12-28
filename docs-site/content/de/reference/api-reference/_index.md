---
title: API-Referenz
weight: 2
sidebar:
  open: true
---

SlapRF Portable und der SlapRF Android-LAN-Host stellen auf Port `8090` eine versionierte HTTP-REST-API (`/v1/...`) sowie Echtzeit-WebSocket-Streams (`/v1/ws/...`) bereit, mit denen sich eigene OBS-Stream-Overlays, LED-Gate-Controller, Anzeigetafeln und Automatisierungsskripte anbinden lassen.

## REST-API (OpenAPI 3.1.0)

Ressourcenorientierte `/v1/*`-Endpunkte für Systemstatus, Piloten, Hardware-Timer, Trainingssessions (einschließlich Strecken und Zeitmessregeln pro Session), Rennsessions (einschließlich Strecken und Zeitmessregeln pro Rennen), Hardware-Verbindungen, Simulatorsteuerung und Datenspeicher.

- **Interaktive Referenz**: [REST-API-Dokumentation öffnen](/docs/de/reference/api-reference/rest/)
- **OpenAPI-Spezifikation**: [openapi.yaml herunterladen](/docs/specs/openapi.yaml)

## Stream-API (AsyncAPI 3.0.0)

Echtzeit-WebSocket-Streams (`/v1/ws/*`) für JSON-Ereignispakete (`crossing`, `lap`, `filtered`, `race`, `practice`, `config`) sowie binäre `50 Hz` RSSI-Telemetrie-Batches.

- **Interaktive Referenz**: [Stream-API-Dokumentation öffnen](/docs/de/reference/api-reference/async/)
- **AsyncAPI-Spezifikation**: [asyncapi.yaml herunterladen](/docs/specs/asyncapi.yaml)

## Server-Basis-URL & Authentifizierung

Standardmäßig bindet SlapRF Portable an `http://127.0.0.1:8090`. Damit externe Geräte im selben WLAN oder Ethernet-LAN (etwa ein OBS-Streaming-PC oder eine Anzeigetafel am Feld) auf die `/v1`-REST- und WebSocket-Endpunkte zugreifen können, starte SlapRF mit `-lan`:

```bash
./slaprf -lan -addr 0.0.0.0:8090
```

Wenn Basic Auth unter **Optionen -> Authentifizierung** aktiviert ist, übergib bei REST-Anfragen einen regulären Header `Authorization: Basic <base64(user:pass)>` (oder prüfe eine authentifizierte Sitzung über `POST /v1/auth/sessions`).

## REST-Schnellstartbeispiele

Aktiven Status abrufen sowie Callsigns und Bestzeiten der Piloten ausgeben:

```bash
curl -s http://localhost:8090/v1/state | jq '.summaries[] | {callsign, totalLaps, bestLapSec}'
```

Neuen Piloten anlegen (`201 Created` + `Location`-Header):

```bash
curl -i -X POST http://localhost:8090/v1/pilots \
  -H "Content-Type: application/json" \
  -d '{"callsign":"VORTEX","phoneticName":"vor-teks"}'
```

Aktuell bereitgestellten Lauf in der aktiven Rennsession starten:

```bash
curl -s -X POST http://localhost:8090/v1/race/sessions/current/heats/current:control \
  -H "Content-Type: application/json" \
  -d '{"action":"start","preemptOngoing":true}'
```

## Binäres WebSocket-Telemetrieformat (`/v1/ws/stream`)

Während alle JSON-Ereignispakete (`crossing`, `lap`, `filtered`, `race`, `practice`, `config`, `usbStatus`) interaktiv auf der Referenzseite [WebSocket-API (AsyncAPI 3.0)](/docs/de/reference/api-reference/async/) dokumentiert sind, überträgt `/v1/ws/stream` zusätzlich hochfrequente `5.8 GHz` RSSI-Telemetrie-Batches mit `50 Hz` (`20 ms`) als kompakte Little-Endian-**WebSocket-Binärframes** (`application/octet-stream`).

### Aufbau eines binären 50-Hz-Telemetrieframes

Jede binäre WebSocket-Nachricht beginnt mit einem 4 Byte großen Little-Endian-Header, gefolgt von `count` gepackten Frame-Datensätzen (`20 + 4 * rssiCount` Bytes pro Datensatz; `52` Bytes pro Datensatz bei `rssiCount == 8`):

| Byte-Offset | Typ (Little-Endian) | Feld | Beschreibung |
| :--- | :--- | :--- | :--- |
| `0` | `uint8` | `version` | Version des Binärformats (immer `1`). |
| `1` | `uint8` | `rssiCount` | Anzahl der RSSI-Kanalwerte (`float32`) pro Datensatz (typischerweise `8`). |
| `2..3` | `uint16` | `count` | Anzahl der gepackten Telemetriedatensätze in diesem Batch. |
| `4 + i*stride + 0` | `uint8` | `timerId` | Physische Timer-ID (`1` = Hub `H1`, `2..7` = Spokes `T1..T6`). |
| `4 + i*stride + 1` | `uint8` | `reserved` | Immer `0`. |
| `4 + i*stride + 2..3` | `uint16` | `batteryMv` | Versorgungsspannung des Timers in Millivolt (zum Beispiel `4120`). |
| `4 + i*stride + 4..7` | `uint32` | `seqNum` | Monoton steigender Sweep-Sequenzzähler des Timers. |
| `4 + i*stride + 8..15` | `float64` | `timestampUs` | Mikrosekunden-Zeitstempel in der Server-Zeitbasis. |
| `4 + i*stride + 16..19` | `float32` | `noiseFloorDbm` | Geschätztes `5.8 GHz`-Grundrauschen in `dBm` (zum Beispiel `-94.5`). |
| `4 + i*stride + 20..` | `float32[rssiCount]` | `rssi` | Geglättete RSSI-Werte pro Pilotenplatz in `dBm`. |

### JavaScript- / TypeScript-WebSocket-Client-Beispiel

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

  // Binären 50-Hz-RSSI-Telemetrie-Batch dekodieren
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
    // { timerId, batteryMv, seqNum, timestampUs, noiseFloorDbm, rssi } weiterverarbeiten
  }
});
```
