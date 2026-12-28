---
title: Référence API
weight: 2
sidebar:
  open: true
---

SlapRF Portable et le serveur LAN Android SlapRF exposent une API HTTP REST versionnée (`/v1/...`) ainsi que des flux WebSocket en temps réel (`/v1/ws/...`) sur le port `8090` pour concevoir des overlays OBS personnalisés, des contrôleurs LED de porte, des tableaux d'affichage en bord de piste et des scripts d'automatisation.

## API REST (OpenAPI 3.1.0)

Points d'accès `/v1/*` orientés ressources couvrant l'état système, les pilotes, les timers matériels, les sessions d'entraînement (avec tracés et règles de chronométrage par session), les sessions de course (avec tracés et règles de chronométrage par course), les liaisons matérielles, le contrôle du simulateur et le stockage.

- **Référence interactive** : [Parcourir la documentation API REST](/docs/fr/reference/api-reference/rest/)
- **Spécification OpenAPI** : [Télécharger openapi.yaml](/docs/specs/openapi.yaml)

## API de flux (AsyncAPI 3.0.0)

Flux WebSocket en temps réel (`/v1/ws/*`) diffusant des événements JSON (`crossing`, `lap`, `filtered`, `race`, `practice`, `config`) ainsi que des lots binaires de télémétrie RSSI à `50 Hz`.

- **Référence interactive** : [Parcourir la documentation API de flux](/docs/fr/reference/api-reference/async/)
- **Spécification AsyncAPI** : [Télécharger asyncapi.yaml](/docs/specs/asyncapi.yaml)

## URL de base du serveur et authentification

Par défaut, SlapRF Portable écoute sur `http://127.0.0.1:8090`. Pour autoriser d'autres appareils du même réseau local Wi-Fi ou Ethernet (comme un PC de diffusion OBS ou un écran de classement en bord de piste) à interroger les points d'accès REST et WebSocket `/v1`, lancez SlapRF avec l'option `-lan` :

```bash
./slaprf -lan -addr 0.0.0.0:8090
```

Si l'authentification Basic Auth est activée dans **Réglages -> Authentification**, transmettez un en-tête standard `Authorization: Basic <base64(user:pass)>` sur vos requêtes REST (ou ouvrez une session authentifiée via `POST /v1/auth/sessions`).

## Exemples rapides REST

Récupérer l'état actif et afficher les pseudos des pilotes ainsi que leurs meilleurs tours :

```bash
curl -s http://localhost:8090/v1/state | jq '.summaries[] | {callsign, totalLaps, bestLapSec}'
```

Créer un nouveau pilote (`201 Created` + en-tête `Location`) :

```bash
curl -i -X POST http://localhost:8090/v1/pilots \
  -H "Content-Type: application/json" \
  -d '{"callsign":"VORTEX","phoneticName":"vor-teks"}'
```

Démarrer la manche actuellement préparée dans la session de course active :

```bash
curl -s -X POST http://localhost:8090/v1/race/sessions/current/heats/current:control \
  -H "Content-Type: application/json" \
  -d '{"action":"start","preemptOngoing":true}'
```

## Format binaire de télémétrie WebSocket (`/v1/ws/stream`)

Tous les événements JSON (`crossing`, `lap`, `filtered`, `race`, `practice`, `config`, `usbStatus`) sont documentés de façon interactive sur la page [API WebSocket (AsyncAPI 3.0)](/docs/fr/reference/api-reference/async/). En parallèle, `/v1/ws/stream` multiplexe des lots de télémétrie RSSI `5.8 GHz` à haute cadence (`50 Hz`, soit `20 ms`) sous forme de **trames binaires WebSocket** compactes en little-endian (`application/octet-stream`).

### Structure d'une trame binaire de télémétrie 50 Hz

Chaque message binaire WebSocket commence par un en-tête little-endian de 4 octets suivi de `count` enregistrements consécutifs (`20 + 4 * rssiCount` octets par enregistrement ; `52` octets par enregistrement lorsque `rssiCount == 8`) :

| Position (octets) | Type (Little-Endian) | Champ | Description |
| :--- | :--- | :--- | :--- |
| `0` | `uint8` | `version` | Version du format binaire (toujours `1`). |
| `1` | `uint8` | `rssiCount` | Nombre de valeurs flottantes RSSI par enregistrement (généralement `8`). |
| `2..3` | `uint16` | `count` | Nombre d'enregistrements de télémétrie regroupés dans ce lot. |
| `4 + i*stride + 0` | `uint8` | `timerId` | Identifiant physique du timer (`1` = Hub `H1`, `2..7` = Spokes `T1..T6`). |
| `4 + i*stride + 1` | `uint8` | `reserved` | Toujours `0`. |
| `4 + i*stride + 2..3` | `uint16` | `batteryMv` | Tension d'alimentation du timer en millivolts (par exemple `4120`). |
| `4 + i*stride + 4..7` | `uint32` | `seqNum` | Compteur monotone de séquence de balayage du timer. |
| `4 + i*stride + 8..15` | `float64` | `timestampUs` | Horodatage en microsecondes dans la base de temps du serveur. |
| `4 + i*stride + 16..19` | `float32` | `noiseFloorDbm` | Plancher de bruit `5.8 GHz` estimé en `dBm` (par exemple `-94.5`). |
| `4 + i*stride + 20..` | `float32[rssiCount]` | `rssi` | Valeurs RSSI lissées par place pilote en `dBm`. |

### Exemple de client WebSocket JavaScript / TypeScript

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

  // Décoder un lot binaire de télémétrie RSSI 50 Hz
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
    // Utiliser { timerId, batteryMv, seqNum, timestampUs, noiseFloorDbm, rssi }
  }
});
```
