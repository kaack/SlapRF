---
title: App- & UI-Referenz
weight: 1
---

Referenzhandbuch zu den Ansichten, Steuerelementen der Live-Signalanzeige und Parametern der Durchflugerkennung in der SlapRF App.

## App-Ansichten

| Ansicht | Funktion |
| :--- | :--- |
| Training | Trainingssessions, Pilotenkanäle, Streckenlayout pro Session, Live-Runden, Trends, Signale, Signalverlauf-Prüfung und KI-Modelltraining. |
| Rennen | Event-Erstellung, MultiGP-Import, Strecken- und Zeitmessregeln pro Rennen, visueller Turnierbaum im Format-Editor, VTX-Kanal-Push für anstehende Läufe, Live-Rennleitung und Laufprüfung. |
| Piloten | Pilotenverzeichnis mit Callsigns, optionaler Lautschrift für Sprachansagen, Standard-`5.8 GHz`-Kanälen sowie ExpressLRS-Backpack-UIDs für Videobrille und Fernsteuerung. |
| Netzwerk | Auswahl des Zeitmesssystems, Verbindungsmanager, Hub/Spoke-Topologieansicht und Live-Signalbalken. |
| PoE-Ethernet | Sichtbar bei aktiver Verbindung zu einem PoE-Hub unter `SlapRF (Network)`. Zeigt Link-Geschwindigkeit, IPv4-Adresse, DHCP- oder statische IP-Konfiguration sowie Neustart-Steuerung. |
| Flasher | Integrierter Assistent auf Android und Desktop zum Flashen von Hub- und Spoke-Firmware, Auslesen der Board-Konfiguration oder Löschen von Boards über USB-C. |
| Debug | Live-`5.8 GHz`-Spektrum- und Wasserfall-Analysator, Rohdaten-Konsole der Timer und RF-Zustandsprüfungen. |
| Simulator | Mehrpiloten-`5.8 GHz`-Streckensimulator zum Testen von Streckenlayouts, Schwellen und Turnierbäumen ohne Hardware. |
| Optionen | Umschalter für Datenquelle und Simulator, KI-Assistent, Desktop-MCP-Server, MultiGP-API-Schlüssel, Ansager-Stimme und Lautsprechereinstellungen, ExpressLRS-Backpack-OSD und VTX-Push, LapRF-8-Way-Emulator, Authentifizierung, Backups und Diagnoseprotokolle. |

Am Desktop aktiviert die Anmeldung an einer erkannten lokalen KI-Umgebung die schwebende Schaltfläche **KI-Assistent** (`Ctrl+K` / `Cmd+K` zum Sprechen, `Ctrl+Shift+K` / `Cmd+Shift+K` für den Chat). Auf Mobilgeräten schaltet die Eingabe eines API-Schlüssels für Gemini, Claude oder ChatGPT denselben Sprach- und Chat-Assistenten frei. Siehe [KI-Assistent & MCP-Server](../../journeys/ai-and-mcp/).

Wische auf Mobilgeräten nach links oder rechts, um zwischen **Rennen**, **Training**, **Piloten**, **Netzwerk** und weiteren Ansichten zu wechseln, oder tippe rechts in der unteren Leiste auf **Mehr**.

## Steuerung unter Signale

Verfügbar unter **Training -> Signale** und **Rennen -> Signale**:

| Steuerelement | Verhalten |
| :--- | :--- |
| `Prev \| Live \| Next` | Pausiert die Anzeige, spult im aufgezeichneten RSSI-Verlauf zurück oder vor oder kehrt zum Live-Stream zurück. |
| `Auto X` | Schaltet den horizontalen Zeitbereich zwischen `1 s`, `15 s`, `60 s`, `5 min`, `10 min` oder automatischer Anpassung um. |
| `Auto Y` | Wechselt zwischen automatischer vertikaler dBm-Skalierung und voller dBm-Skala. |
| Timer-Chips / Zeilen | Filtert nach `All`, `H1` oder `T1`-`T6`, um Eintritts- und Austrittslinien zu prüfen. Wähle einen einzelnen Timer aus (oder nutze auf Mobilgeräten die Zeilenaktionen), um ihn zu kalibrieren oder **Feinabstimmung** zu öffnen. |
| `Kalibrieren` | Erscheint für einen ausgewählten Timer, sobald Durchflugdaten vorliegen. Berechnet Eintritts- und Austrittsschwellen in dBm aus aktuellen Durchflügen; `Kalibrierung zurücksetzen` stellt die Standardwerte wieder her. |

## Durchflugerkennung & Regeln

Jede Trainingssession und jeder Tab **Strecke** im Rennen enthält die Karte **Durchflugdetektor**, mit der zwischen **KI**-Modus und klassischem **DSP**-Modus umgeschaltet wird (siehe [KI-Durchflugerkennung & Training](../../journeys/ai-crossing-detection)):
- **KI-Modus**: Wertet `5.8 GHz` RSSI-Signalverläufe mit dem integrierten neuronalen Modell **`SlapRF Base (1P)`** oder einem selbst trainierten Modell aus **Training -> KI-Training** aus, inklusive optionaler adaptiver **`2L Tune`**-Anpassung und `Off | On`-Durchflugtönen.
- **DSP-Modus**: Nutzt einen klassischen Hysterese-Detektor (`Eintritt dBm` -> Scheitelpunktverfolgung -> `Austritt dBm`) mit Überschreibungen pro Strecke, pro Timer und pro Pilot am Timer unter **Strecke** sowie **Signale -> Feinabstimmung**.

| Parameter | Funktion |
| :--- | :--- |
| Detektormodus (`AI` / `DSP`) | Wählt zwischen neuronaler Signalverlauf-Erkennung (`SlapRF Base` oder eigenes Modell) und klassischer `Enter` / `Exit`-dBm-Schwellenhysterese. |
| 5.8 GHz RF-Empfindlichkeit (`Indoor Whoop` `0%` ↔ `Open Field` `100%`) | Hardware-Empfangsverstärkung für `5.8 GHz`-VTX (`±20 dB`, Standard `50%`; die `2.4 GHz`-Hub/Spoke-Verbindung bleibt unverändert). Regle in stark reflektierenden Innenräumen Richtung **`Indoor Whoop`** herunter, um Mehrwege-Übersteuerung zu vermeiden, oder auf weitläufigen Außenstrecken Richtung **`Open Field`** hoch. |
| Eintrittsschwelle (`dBm`, DSP) | Erforderlicher RSSI-Pegel zum Öffnen eines Durchflugfensters im **DSP**-Modus. |
| Austrittsschwelle (`dBm`, DSP) | Erforderlicher RSSI-Pegel zum Schließen des Durchflugfensters und Speichern des Scheitelpunkt-Zeitstempels im **DSP**-Modus (`6` bis `12 dBm` unter der Eintrittsschwelle verhindert Doppelzählungen). |
| Minimale Durchflugdauer (`s`, DSP) | Mindestdauer, die das RSSI-Signal im **DSP**-Durchflugfenster verbleiben muss; verwirft kurze Einzelspitzen (`SHORT`). |
| Minimale Rundenzeit (`s`) | Kürzeste gültige Rundenzeit zwischen zwei aufeinanderfolgenden Durchflügen am Start-/Ziel-Gate für denselben Piloten (`SHORT`). |
| Maximale Rundenzeit (`s`) | Maximale Dauer, nach der eine längere Pause (etwa eine Landung zum Akkuwechsel) eine neue Einfliegrunde startet, statt eine überlange Runde zu werten (`LONG`). |
| Ton bei Durchflug | Spielt sofort einen Bestätigungston ab, sobald ein Gate-Durchflug erfasst wird (`Off \| On` im **KI**-Modus; `Off \| Enter \| Peak \| Exit` im **DSP**-Modus). |
