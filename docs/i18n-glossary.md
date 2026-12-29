# SlapRF Internationalization (i18n) Glossary & Translation Guide

Use this glossary across `web/i18n/<lang>.yaml`, `docs-site/i18n/<lang>.yaml`, and `docs-site/content/<lang>/**/*.md` so terminology stays consistent across the Web App, Mobile/Portable builds, and Documentation.

## 1. Universal Rules (All Languages)

1. **Zero Em Dashes**: Never emit the em-dash character (`—`). Use colons (`:`), periods, commas, or parentheses.
2. **Preserve Placeholders & Rich Tags**:
   - Keep `{count}`, `{heat}`, `{p0}`, `{p1}`, `{lang}`, `{url}` variable names **exact** (never translate inside `{...}`).
   - Keep `<link>...</link>` or HTML/Hugo shortcode tags (`{{< web-flasher >}}`, `{{< radio-flasher >}}`, `{{< board-only ... >}}`, `{{< themed-image ... >}}`) intact.
3. **Preserve Invariant Technical Codes & Proper Nouns**:
   - **Brands & protocols**: `SlapRF`, `SlapRF Portable`, `SlapRF Link`, `Mobile Link`, `Pilot Link`, `GateCam`, `EdgeTX`, `ExpressLRS`, `ELRS`, `HDZero`, `MultiGP`, `ZippyQ`, `RotorHazard`, `ImmersionRC`, `LapRF`, `FPVGate`, `ESP-NOW`, `TDMA`, `WebSerial`, `Bluetooth LE`, `BLE`, `PoE`, `mDNS`.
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

---

## 3. French (`fr`) Canonical FPV Terminology & Mobile Budgets

Use natural, concise trackside FPV French:

| English Term | Canonical French (`fr`) | Mobile / Compact Budget (`<= 360px`) |
| :--- | :--- | :--- |
| **Race / Races** | `Course` / `Courses` | `Course` (6 ch) |
| **Practice (session)** | `Entraînement` (`Session d'entraînement`) | `Pratique` or `Entraîn.` in tight tabs; `Pratique` (8 ch) for bottom 5-tab bar! |
| **Heat** | `Manche` | Never translate as `"chaleur"`. |
| **Round** | `Tour` (or `Série` when disambiguating from lap) | `Tour` |
| **Stage** | `Phase` | `Phase` |
| **Bracket** | `Tableau` / `Bracket` | `Winners` -> `Tableau principal`, `Losers` -> `Repêchage` |
| **Mains / Finals** | `Finales` | `Chase the Ace` -> `Chase the Ace` |
| **Open Qualifier** | `Qualification ouverte` | `Qualifying` -> `Qualification` (`Qualif.`) |
| **Club Night (Continuous)** | `Soirée club (Continue)` | |
| **Standings / Leaderboard** | `Classement` | `Classement` |
| **Seed / Seeding** | `Tête de série` / `Placement` | |
| **Seat (in a heat)** | `Place` | `+ Place` |
| **Flight line / Queue** | `Ligne de vol` / `File` | `Ready Up` -> `Prêt` |
| **Lap** | `Tour` | `Target laps` -> `Tours cibles` |
| **Holeshot** | `Holeshot` | |
| **Section split** | `Partiel` / `Secteur` | `Split gate` -> `Porte partielle` |
| **Gate** | `Porte` | `Start / Finish gate` -> `Porte départ / arrivée` |
| **Pass / Crossing** | `Passage` | |
| **Pack (battery flight)** | `Batterie` / `Pack` | `Auto-Pack Loop` -> `Découpe auto des packs` |
| **Gate timer / Timer** | `Timer` / `Chrono de porte` | Keep `Hub` and `Spoke` invariant. |
| **PoE Bridge** | `Pont PoE` | |
| **Threshold (Enter / Exit)** | `Seuil` (`Seuil d'entrée` / `Seuil de sortie`) | |
| **Calibration / Calibrate** | `Calibrage` / `Calibrer` | |
| **Signals / Waveform** | `Signaux` / `Onde` | `Spectrum` -> `Spectre`, `Waterfall` -> `Cascade` |
| **Scratch / Invalidate lap** | `Annuler le tour` / `Invalider` | `Annuler` |
| **Marshal** | `Commissaire` / `Arbitrer` | |
| **Callsign** | `Pseudo` (or `Indicatif`) | `Pseudo` |
| **Binding phrase** | `Phrase d'appairage` | |
| **Flasher / Flash** | `Flasheur` / `Flasher` | `Flasher le firmware` |
| **Announcer** | `Annonceur` | `Voice callouts` -> `Annonces vocales` |
| **Armed / Disarmed** | `Armé` / `Désarmé` | `Arm` / `Disarm` -> `Armer` / `Désarmer` |
| **Settings** | `Réglages` | `Réglages` (8 ch) |
| **Datasource** | `Source de données` | |
| **Mobile Critical Labels** | `Setup` tab -> `Format`; Lifecycle -> `Active \| Pause \| Arrêt`; `End` -> `Terminer`; `Reopen` -> `Rouvrir`; `Re-run` -> `Relancer`; Roster filter -> `Tous \| Libres \| Placés \| Hors`; `Elapsed` -> `Total`; `Auto (Navigateur : {lang})` | |

---

## 4. German (`de`) Canonical FPV Terminology & Mobile Budgets

Use natural, concise trackside FPV German (German compound words expand rapidly; strictly obey mobile budgets on buttons, tabs, and segmented pills!):

| English Term | Canonical German (`de`) | Mobile / Compact Budget (`<= 360px`) |
| :--- | :--- | :--- |
| **Race / Races** | `Rennen` | `Rennen` (6 ch) |
| **Practice (session)** | `Training` (`Trainingssession`) | `Training` (8 ch) |
| **Heat** | `Lauf` (or `Heat` in codes) | `Lauf` (4 ch — never `"Hitze"`!) |
| **Round** | `Runde` | `Runde` |
| **Stage** | `Phase` | `Phase` |
| **Bracket** | `Turnierbaum` / `Bracket` | `Winners Bracket` -> `Winners-Bracket`, `Losers Bracket` -> `Losers-Bracket` |
| **Mains / Finals** | `Finale` | `Chase the Ace` -> `Chase the Ace` |
| **Open Qualifier** | `Offene Qualifikation` | `Qualifying` -> `Qualifikation` (`Quali`) |
| **Club Night (Continuous)** | `Clubabend (Fortlaufend)` | |
| **Standings / Leaderboard** | `Rangliste` | `Rangliste` |
| **Seed / Seeding** | `Setzplatz` / `Setzung` | |
| **Seat (in a heat)** | `Platz` | `+ Platz` |
| **Flight line / Queue** | `Startlinie` / `Warteschlange` | `Queue` tab -> `Warteliste` / `Reihe`; `Ready Up` -> `Bereit` |
| **Lap** | `Runde` | `Target laps` -> `Zielrunden` |
| **Holeshot** | `Holeshot` | |
| **Section split** | `Sektorzeit` / `Split` | `Split gate` -> `Sektor-Gate` |
| **Gate** | `Gate` (or `Tor`) | `Start / Finish gate` -> `Start-/Ziel-Gate` |
| **Pass / Crossing** | `Durchflug` | |
| **Pack (battery flight)** | `Akku` / `Pack` | `Auto-Pack Loop` -> `Auto-Pack-Trennung` |
| **Gate timer / Timer** | `Timer` / `Gate-Timer` | Keep `Hub` and `Spoke` invariant. |
| **PoE Bridge** | `PoE-Bridge` | |
| **Threshold (Enter / Exit)** | `Schwelle` (`Eintrittsschwelle` / `Austrittsschwelle`) | |
| **Calibration / Calibrate** | `Kalibrierung` / `Kalibrieren` | |
| **Signals / Waveform** | `Signale` / `Signalverlauf` | `Spectrum` -> `Spektrum`, `Waterfall` -> `Wasserfall` |
| **Scratch / Invalidate lap** | `Runde streichen` / `Ungültig` | `Streichen` |
| **Marshal** | `Marshal` / `Werten` | |
| **Callsign** | `Callsign` (or `Pilotenname`) | `Callsign` |
| **Binding phrase** | `Bindephrase` | |
| **Flasher / Flash** | `Flasher` / `Flashen` | `Firmware flashen` |
| **Announcer** | `Ansager` | `Voice callouts` -> `Sprachansagen` |
| **Armed / Disarmed** | `Armed` / `Disarmed` (or `Scharf` / `Entsichert`) | `Armen` / `Disarmen` |
| **Settings** | `Optionen` (nav/mobile tab, 8 ch!) / `Einstellungen` (page prose) | Use **`Optionen`** in `nav.routes.setup` so the 5-tab mobile bottom bar never clips `"Einstellungen"` (13 ch)! |
| **Datasource** | `Datenquelle` | |
| **Mobile Critical Labels** | `Setup` tab -> `Format`; Lifecycle -> `Aktiv \| Pause \| Stopp`; `End` -> `Beenden`; `Reopen` -> `Öffnen`; `Re-run` -> `Neu`; Roster filter -> `Alle \| Frei \| Gesetzt \| Raus`; `Elapsed` -> `Gesamt`; `Auto (Browser: {lang})` | |
