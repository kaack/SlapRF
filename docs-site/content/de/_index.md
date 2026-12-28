---
title: SlapRF-Dokumentation
linkTitle: Übersicht
type: docs
cascade:
  type: docs
---

SlapRF ist ein Open-Source-System zur 5.8 GHz FPV-Zeitmessung und Rennleitung für Solo-Training, Clubsessions und organisierte Rennen.

SlapRF besteht aus zwei Teilen, die du zusammen oder getrennt nutzen kannst:

| Komponente | Übersicht |
| :--- | :--- |
| SlapRF App | Native App für Zeitmessung und Rennleitung unter Android, iOS, iPadOS, Windows, macOS und Linux. |
| SlapRF-Hardware | DIY 5.8 GHz Gate-Timer aus handelsüblichen `ESP32-C5`-Boards ganz ohne Löten oder eigene Platinen. |

> [!IMPORTANT]
> Die SlapRF-Zeitmess-App und die SlapRF-Gate-Hardware sind aufeinander abgestimmt, insbesondere für die kabellose Messung von Sektorzeiten über mehrere Gates. Unterstützung für FPVGate, RotorHazard und ImmersionRC LapRF 8-Way ist für Piloten und Clubs enthalten, die diese Systeme bereits nutzen.

## Dokumentationsleitfäden

{{< cards >}}
  {{< card link="downloads" title="Herunterladen" icon="download" subtitle="Lade die SlapRF App für Windows, macOS, Linux, Raspberry Pi, Android und iOS herunter." >}}
  {{< card link="getting-started/installation" title="App-Installation" icon="terminal" subtitle="Schritt-für-Schritt-Einrichtung unter Android, iOS, iPadOS, Windows, macOS, Linux und Raspberry Pi." >}}
  {{< card link="getting-started/supported-hardware" title="Unterstützte Hardware" icon="chip" subtitle="Vergleiche verifizierte ESP32-C5- und ESP32-P4-NANO-Gate-Timer-Boards sowie Drittanbieter-Timer." >}}
  {{< card link="tutorials" title="Video-Tutorials" icon="play" subtitle="Schritt-für-Schritt-Videos zu Flashen, KI-Erkennung, Qualifikationen und Turnierbäumen." >}}
  {{< card link="hardware/board-and-antenna-selection" title="Board- & Antennenauswahl" icon="wifi" subtitle="Vergleiche Baugrößen der Gate-Timer-Boards und wähle Keramik-, PCB-, FPC- oder SMA-Antennen." >}}
  {{< card link="hardware/parts-and-assembly" title="SlapRF-Hardware bauen" icon="chip" subtitle="Baue kabellose oder PoE-Gate-Timer ganz ohne Löten zusammen." >}}
  {{< card link="hardware/3d-printed-cases" title="3D-gedruckte Gehäuse" icon="cube" subtitle="Sieh dir Snap-Fit-Gehäuse interaktiv in 3D an und lade .3mf-Dateien pro Board herunter." >}}
  {{< card link="hardware/flashing" title="Firmware flashen" icon="lightning-bolt" subtitle="Flashe Ethernet-, USB-, Wi-Fi-, Bluetooth-Hub- und Spoke-Boards direkt im Browser." >}}
  {{< card link="hardware/poe-ethernet" title="PoE-Ethernet" icon="server" subtitle="Versorge dein Start-/Ziel-Gate über ein einziges Netzwerkkabel mit Strom und Ethernet." >}}
  {{< card link="hardware/status-leds" title="Status-LED-Muster" icon="sparkles" subtitle="Live-Animationen und Zeitdiagramme für die gelbe XIAO-LED und die Waveshare-RGB-LED." >}}
  {{< card link="timing-accuracy/results-and-methodology" title="Messgenauigkeit" icon="chart-bar" subtitle="Prüfe optische 240-FPS-GateCam-Benchmarks zur Rundengenauigkeit und wiederhole die Tests selbst." >}}
  {{< card link="journeys/practice" title="Solo- & Club-Training" icon="play" subtitle="Verbinde deinen Timer und fliege sofort mit der SlapRF-Base-KI oder kalibrierten DSP-Schwellenwerten." >}}
  {{< card link="journeys/multi-gate-splits" title="Multi-Gate-Sektorzeiten" icon="chart-bar" subtitle="Platziere zusätzliche Timer entlang der Strecke, um Sektorzeiten zu messen." >}}
  {{< card link="journeys/ai-crossing-detection" title="KI-Erkennung & Training" icon="sparkles" subtitle="Fliege direkt mit SlapRF Base, trainiere eigene Modelle oder nutze DSP-Schwellenwerte." >}}
  {{< card link="journeys/race-events" title="Rennen durchführen" icon="flag" subtitle="Verwalte Turnierbäume, Läufe, Startsignale, Signalverläufe für Marshals und MultiGP-Sync." >}}
  {{< card link="journeys/managing-laps" title="Runden & Pausen verwalten" icon="adjustments" subtitle="Korrigiere RF-Fehlauslösungen, streiche Runden mit ausgelassenem Gate und trenne Akkuwechsel im RSSI-Verlauf." >}}
  {{< card link="journeys/third-party-timers" title="Drittanbieter-Timer" icon="server" subtitle="Verbinde die SlapRF-Software mit vorhandenen Timern von FPVGate, RotorHazard oder LapRF 8-Way." >}}
  {{< card link="slaprf-link" title="SlapRF Link (EdgeTX)" icon="wifi" subtitle="Flashe ExpressLRS-TX- und Backpack-Chips deiner Fernsteuerung, installiere die Lua-App und steuere Sessions vom Sender." >}}
  {{< card link="journeys/ai-and-mcp" title="KI-Assistent & MCP" icon="terminal" subtitle="Steuere Rennen, Training, Timer und Ansichten per Sprache oder über Antigravity, Claude und Codex." >}}
  {{< card link="journeys/osd-lap-timing" title="OSD-Rundenzeiten" icon="eye" subtitle="Zeige Live-Rundenzeiten und Renn-Countdowns über das ExpressLRS Backpack im Brillen-OSD an." >}}
  {{< card link="journeys/vtx-control" title="VTX-Steuerung im Rennen" icon="wifi" subtitle="Stelle vor jedem Lauf sicher, dass alle Piloten auf dem richtigen Videokanal und der richtigen VTX-Leistung senden." >}}
  {{< card link="reference/troubleshooting" title="Fehlerbehebung" icon="support" subtitle="Löse Probleme beim USB-Flashen, bei Bluetooth- und Wi-Fi-Verbindungen, Kalibrierung und Stromversorgung." >}}
{{< /cards >}}
