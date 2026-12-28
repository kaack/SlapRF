# SlapRF Internationalization (i18n) Glossary & Translation Guide

Use this glossary across `web/i18n/<lang>.yaml`, `docs-site/i18n/<lang>.yaml`, and `docs-site/content/<lang>/**/*.md` so terminology stays consistent across the Web App, Mobile/Portable builds, and Documentation.

## 1. Universal Rules (All Languages)

1. **Zero Em Dashes**: Never emit the em-dash character (`—`). Use colons (`:`), periods, commas, or parentheses.
2. **Preserve Placeholders & Rich Tags**:
   - Keep `{count}`, `{heat}`, `{p0}`, `{p1}`, `{lang}`, `{url}` variable names **exact** (never translate inside `{...}`).
   - Keep `<link>...</link>` or HTML/Hugo shortcode tags (`{{< web-flasher >}}`, `{{< radio-flasher >}}`, `{{< board-only ... >}}`, `{{< themed-image ... >}}`) intact.
3. **Preserve Invariant Technical Codes & Proper Nouns**:
   - **Brands & protocols**: `SlapRF`, `SlapRF Portable`, `SlapRF Link`, `GateCam`, `EdgeTX`, `ExpressLRS`, `ELRS`, `HDZero`, `MultiGP`, `ZippyQ`, `RotorHazard`, `ImmersionRC`, `LapRF`, `FPVGate`, `ESP-NOW`, `TDMA`, `WebSerial`, `Bluetooth LE`, `BLE`, `PoE`, `mDNS`.
   - **Hardware & bands**: `Seeed Studio XIAO ESP32-C5`, `Waveshare`, `RadioMaster TX16S`, `RadioMaster Boxer`, `R1`..`R8`, `F1`..`F8`, `E1`..`E8`, `A1`..`A8`, `B1`..`B8`, `I1`..`I8`, `5.8 GHz`, `2.4 GHz`, `RSSI`, `dBm`, `MHz`, `ms`, `Hz`, `FPS`.
   - **Compact motorsport/table codes**: `PB`, `HS`, `DNF`, `DQ`, `DNS`, `S1`, `S2`, `S3`, `3C`, `2C`, `UID`, `VTX`, `OSD`, `QR`.
4. **Markdown Frontmatter & Relative Links (`docs-site/content/<lang>/`)**:
   - Translate `title` and `linkTitle` in YAML frontmatter; preserve `weight`, `toc`, `aliases` (prefixing `/docs/<lang>/...` only if needed, or omitting English-only legacy `aliases` on translated pages so aliases don't collide with `en`!).
   - Keep folder and `.md` filenames **identical** to `docs-site/content/en/` so Hugo links English and translated pages 1-to-1 for the navbar language switcher.
   - Internal `/docs/...` links inside `content/<lang>/` should point to `/docs/<lang>/...` (for example `/docs/es/slaprf-link/flashing-and-installation/`).

---

## 2. Spanish (`es`) Canonical FPV Terminology

Use neutral, natural trackside FPV Spanish understood across Spain and Latin America:

| English Term | Canonical Spanish (`es`) | Notes |
| :--- | :--- | :--- |
| **Race / Races** | `Carrera` / `Carreras` | |
| **Practice (session)** | `Práctica` (`Sesión de práctica`) | |
| **Heat** | `Manga` | Never translate as `"calor"`. |
| **Round** | `Ronda` | |
| **Stage** | `Etapa` | |
| **Bracket** | `Bracket` (or `Cuadro` in explanatory prose) | `Winners Bracket` -> `Bracket de ganadores`, `Losers Bracket` -> `Bracket de perdedores` |
| **Mains / Finals** | `Finales` | `Chase the Ace` -> `Chase the Ace` |
| **Open Qualifier** | `Clasificatoria abierta` | `Qualifying` -> `Clasificación` |
| **Club Night (Continuous)** | `Noche de club (Continua)` | |
| **Standings / Leaderboard** | `Clasificación` / `Tabla de posiciones` | |
| **Seed / Seeding** | `Cabeza de serie` / `Siembra` | |
| **Seat (in a heat)** | `Puesto` / `Plaza` | |
| **Flight line / Queue** | `Línea de vuelo` / `Cola` | `Ready Up` -> `Listo` / `Marcar listo` |
| **Lap** | `Vuelta` | `Target laps` -> `Vueltas objetivo` |
| **Holeshot** | `Holeshot` | Standard FPV racing term; explain as salida/primer cruce if needed. |
| **Section split** | `Parcial` / `Parcial de sector` | `Split gate` -> `Portal parcial` |
| **Gate** | `Portal` (or `Puerta`) | `Start / Finish gate` -> `Portal de salida / meta` |
| **Pass / Crossing** | `Pase` / `Cruce` | |
| **Pack (battery flight)** | `Batería` / `Tanda` | `Auto-Pack Loop` -> `Separación automática de tandas` |
| **Gate timer / Timer** | `Timer` / `Cronómetro de portal` | Keep `Hub` and `Spoke` invariant (`Hub`, `Spoke`). |
| **PoE Bridge** | `Puente PoE` | |
| **Threshold (Enter / Exit)** | `Umbral` (`Umbral de entrada` / `Umbral de salida`) | |
| **Calibration / Calibrate** | `Calibración` / `Calibrar` | |
| **Signals / Waveform** | `Señales` / `Forma de onda` | `Spectrum` -> `Espectro`, `Waterfall` -> `Cascada` |
| **Scratch / Invalidate lap** | `Anular vuelta` / `Invalidar vuelta` | |
| **Marshal** | `Comisario` / `Arbitrar` | |
| **Callsign** | `Indicativo` (or `Nombre de piloto`) | |
| **Binding phrase** | `Frase de vinculación` | |
| **Flasher / Flash** | `Flasheador` / `Flashear` | Accepted embedded/FPV Spanish verb (`Flashear firmware`). |
| **Announcer** | `Locutor` | `Voice callouts` -> `Anuncios de voz` |
| **Armed / Disarmed** | `Armado` / `Desarmado` | `Arm` / `Disarm` -> `Armar` / `Desarmar` |
| **Settings** | `Ajustes` | |
| **Datasource** | `Origen de datos` | |
