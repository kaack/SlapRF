---
title: "Mobile Link Übersicht"
linkTitle: "Mobile Link Übersicht"
description: "Check-in, VTX-Kanalwahl, Lauf-Warteliste und gesprochene Rundenzeiten wie in der SlapRF Link Lua-App, direkt im Handy-Browser."
weight: 11
---

**Mobile Link** bietet jedem Piloten auf Android oder iOS denselben Check-in, dieselbe Videokanalwahl, dieselbe Lauf-Warteliste und dieselben gesprochenen Rundenzeiten wie die SlapRF Link Lua-App, direkt im Browser auf dem Handy. Du musst nichts installieren.

Du kannst Mobile Link im Browser unter [slaprf.link](https://slaprf.link) testen (wähle ein Handy als Gerät) oder in der Demo unter [slaprf.fly](https://slaprf.fly). An der Strecke öffnen Piloten Mobile Link über den SlapRF-Timer, indem sie einen QR-Code scannen.

## Wann Mobile Link sinnvoll ist

- Ein Pilot fliegt eine Fernsteuerung ohne integriertes ExpressLRS oder eine Fernsteuerung, die SlapRF Link noch nicht unterstützt.
- Ein Gastpilot kommt zum Training oder Clubrennen und möchte sofort teilnehmen, indem er einen QR-Code scannt.
- Ein Pilot nutzt bereits **Radio Link** auf seiner EdgeTX-Fernsteuerung und lässt zusätzlich sein Handy in den Pits offen, um Rundenverlauf und Rangliste größer zu sehen. Beide Geräte bleiben gleichzeitig beim selben Pilotenprofil angemeldet.

## Dieselben Bildschirme wie auf der Fernsteuerung

Mobile Link folgt der Lua-App Bildschirm für Bildschirm. So wechseln Piloten zwischen Fernsteuerung und Handy, ohne ein neues Layout zu lernen:

| Modus | Bildschirme |
| :--- | :--- |
| **Training** | **Training** (`My Practice`), **Kanäle**, **Runden**, **Profil**, **Optionen** |
| **Rennen** | **Rennen** (`My Race`), **Warteliste** (nur offene Qualifikation), **Zeitplan**, **Rangliste**, **Profil**, **Optionen** |

Auch die Anmeldeschritte entsprechen der Fernsteuerung: Bindephrase eingeben, Pilotenprofil bestätigen und dann dem aktiven Event beitreten.

## Funktionen für Piloten

| Funktion | Details |
| :--- | :--- |
| **Training** | Einen `5.8 GHz`-VTX-Kanal wählen oder teilen, ihn mit **Sync VTX** an deinen Quad senden, deine letzte Runde mit Tempo-Sparkline sehen und **Persönliche Bestzeit**, **Beste 3-Folge** und **Schnitt** verfolgen. |
| **Runden bearbeiten** | Tippe auf eine Runde, um sie zu streichen oder wiederherzustellen. Eine gestrichene Runde zeigt eine Löschtaste. |
| **Rennen** | Zugewiesenen Lauf, Kanal und Countdown sehen, auf **Bereit melden** tippen, freie Plätze in der **Warteliste** bei Phasen einer offenen Qualifikation belegen und die Live-**Rangliste** verfolgen. |
| **Audio** | Gate-Töne, gesprochene Rundenzeiten sowie Aufrufe für `Bereithalten`, `Jetzt dran` und `Not-Stopp` über Kopfhörer oder Handylautsprecher hören. Wähle eine integrierte neuronale Stimme oder eine beliebige Stimme deines Handys. |
| **Hinweise der Rennleitung** | **Vibrieren**-Hinweise als Vibrationston und **Nachricht**-Popups vom Rennleiter erhalten. |
| **Bildschirm** | Der Bildschirm bleibt an, solange Mobile Link geöffnet ist. Hoch- und Querformat funktionieren beide. |

## So funktioniert Sync VTX vom Handy

Dein Handy sendet nicht an deinen Quad. Wenn du auf **Sync VTX** tippst, sendet SlapRF den Kanal vom SlapRF Hub an das ExpressLRS-Backpack in deiner Fernsteuerung, und deine Fernsteuerung stellt den VTX an deinem Quad ein.

So nutzt du **Sync VTX** in Mobile Link:

- Der SlapRF Hub muss mit der SlapRF App verbunden sein.
- Dein Pilotenprofil muss deine echte ExpressLRS-Bindephrase enthalten.
- Deine Fernsteuerung muss eingeschaltet und in Reichweite des Hubs sein.

## Nächste Schritte

{{< cards cols="2" >}}
  {{< card link="../mobile-link-guide" title="Mobile Link verwenden" icon="cursor-click" subtitle="Melde dich per Handy an und lerne alle Trainings- und Rennbildschirme kennen." >}}
  {{< card link="../pilot-link-settings" title="Optionen & Pilot Link" icon="adjustments" subtitle="Schalte Mobile Link ein und zeige Piloten den QR-Code." >}}
  {{< card link="../authentication-and-pairing" title="Authentifizierung & Piloten-Kopplung" icon="lock-closed" subtitle="So funktionieren Anmeldung, Wechseln, Abmelden und Entkoppeln." >}}
{{< /cards >}}
