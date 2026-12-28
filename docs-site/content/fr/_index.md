---
title: Documentation SlapRF
linkTitle: Présentation
type: docs
cascade:
  type: docs
---

SlapRF est un système open source de chronométrage et de gestion de course de drones FPV `5.8 GHz`, conçu pour l'entraînement solo, les sessions en club et les courses organisées.

SlapRF se compose de deux parties utilisables ensemble ou séparément :

| Composant | Résumé |
| :--- | :--- |
| SlapRF App | Application native de chronométrage et de contrôle de course pour Android, iOS, iPadOS, Windows, macOS et Linux. |
| Matériel SlapRF | Timers de porte DIY `5.8 GHz` assemblés à partir de cartes `ESP32-C5` du commerce, sans soudure ni PCB sur mesure. |

> [!IMPORTANT]
> L'application SlapRF et les timers de porte SlapRF sont optimisés pour fonctionner ensemble, en particulier pour les partiels sans fil sur plusieurs portes. La prise en charge de FPVGate, RotorHazard et ImmersionRC LapRF 8-Way est incluse pour les pilotes et les clubs déjà équipés de ces systèmes.

## Guides de documentation

{{< cards >}}
  {{< card link="downloads" title="Téléchargements" icon="download" subtitle="Téléchargez l'application SlapRF pour Windows, macOS, Linux, Raspberry Pi, Android et iOS." >}}
  {{< card link="getting-started/installation" title="Installer l'application" icon="terminal" subtitle="Installation pas à pas sur Android, iOS, iPadOS, Windows, macOS, Linux et Raspberry Pi." >}}
  {{< card link="getting-started/supported-hardware" title="Matériel pris en charge" icon="chip" subtitle="Comparez les cartes timer ESP32-C5 et ESP32-P4-NANO vérifiées ainsi que les timers tiers." >}}
  {{< card link="tutorials" title="Tutoriels vidéo" icon="play" subtitle="Suivez des guides vidéo pas à pas sur le flash, la détection IA, les qualifications et les tableaux." >}}
  {{< card link="hardware/board-and-antenna-selection" title="Choix de carte et d'antenne" icon="wifi" subtitle="Comparez la taille des cartes timer et choisissez une antenne céramique, PCB, FPC ou SMA." >}}
  {{< card link="hardware/parts-and-assembly" title="Assembler le matériel SlapRF" icon="chip" subtitle="Assemblez des timers de porte sans fil ou PoE sans aucune soudure." >}}
  {{< card link="hardware/3d-printed-cases" title="Boîtiers imprimés en 3D" icon="cube" subtitle="Prévisualisez les boîtiers clipsables en 3D interactive et téléchargez les fichiers .3mf par carte." >}}
  {{< card link="hardware/flashing" title="Flasher le firmware" icon="lightning-bolt" subtitle="Flashez les cartes Hub Ethernet, USB, Wi-Fi, Bluetooth et les cartes Spoke depuis votre navigateur." >}}
  {{< card link="hardware/poe-ethernet" title="Ethernet PoE" icon="server" subtitle="Alimentez et reliez votre porte départ / arrivée en Ethernet filaire avec un seul câble réseau." >}}
  {{< card link="hardware/status-leds" title="Voyants LED d'état" icon="sparkles" subtitle="Consultez les animations en direct des LED d'état jaune XIAO et RGB Waveshare." >}}
  {{< card link="timing-accuracy/results-and-methodology" title="Précision du chronométrage" icon="chart-bar" subtitle="Consultez les mesures de précision optique à 240 FPS sur porte et reproduisez les tests." >}}
  {{< card link="journeys/practice" title="Entraînement solo et club" icon="play" subtitle="Connectez votre timer et volez immédiatement avec l'IA SlapRF Base ou des seuils DSP calibrés." >}}
  {{< card link="journeys/multi-gate-splits" title="Partiels multi-portes" icon="chart-bar" subtitle="Placez des timers supplémentaires sur le circuit pour mesurer les temps partiels par secteur." >}}
  {{< card link="journeys/ai-crossing-detection" title="Détection IA et entraînement" icon="sparkles" subtitle="Volez directement avec SlapRF Base, affinez vos propres modèles ou utilisez les seuils DSP." >}}
  {{< card link="journeys/race-events" title="Organiser une course" icon="flag" subtitle="Gérez les tableaux, les manches, les signaux de départ, l'arbitrage sur onde et la synchro MultiGP." >}}
  {{< card link="journeys/managing-laps" title="Gérer les tours et les packs" icon="adjustments" subtitle="Corrigez les faux déclenchements RF, annulez les tours ratés et découpez les arrêts batterie sur la trace RSSI." >}}
  {{< card link="journeys/third-party-timers" title="Timers tiers" icon="server" subtitle="Connectez le logiciel SlapRF à vos timers FPVGate, RotorHazard ou LapRF 8-Way existants." >}}
  {{< card link="slaprf-link" title="SlapRF Link (EdgeTX)" icon="wifi" subtitle="Flashez les puces ExpressLRS TX et Backpack de votre radio, installez l'app Lua et pilotez vos sessions." >}}
  {{< card link="journeys/ai-and-mcp" title="Assistant IA et MCP" icon="terminal" subtitle="Pilotez les courses, l'entraînement, les timers et l'interface à la voix ou depuis Antigravity, Claude et Codex." >}}
  {{< card link="journeys/osd-lap-timing" title="Chronos dans l'OSD" icon="eye" subtitle="Affichez les temps au tour en direct et les comptes à rebours dans l'OSD de vos lunettes via ExpressLRS Backpack." >}}
  {{< card link="journeys/vtx-control" title="Contrôle VTX en course" icon="wifi" subtitle="Vérifiez que chaque pilote utilise le bon canal vidéo et la bonne puissance VTX avant de lancer une manche." >}}
  {{< card link="reference/troubleshooting" title="Dépannage" icon="support" subtitle="Résolvez les problèmes de flash USB, de liaison Bluetooth et Wi-Fi, de calibrage et d'alimentation." >}}
{{< /cards >}}
