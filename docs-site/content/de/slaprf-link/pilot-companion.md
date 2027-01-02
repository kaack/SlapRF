---
title: Mobile Link Übersicht
weight: 13
audience: [pilots, race_directors, practice_directors]
---

Mit **Mobile Link** kann jeder Pilot auf Android oder iOS direkt im Handy-Browser einchecken, einen Videokanal wählen, Läufen beitreten und gesprochene Rundenzeiten hören. Es muss nichts installiert werden.

An der Strecke verbinden sich Piloten mit dem Strecken-WLAN und scannen den QR-Code des Rennleiters, um Mobile Link zu öffnen. Du kannst es auch sofort im Browser unter [slaprf.link](https://slaprf.link) ausprobieren, indem du ein Smartphone wählst, oder in der Demo unter [slaprf.fly](https://slaprf.fly).

## Wann du Mobile Link nutzen solltest

- Ein Pilot fliegt eine Fernsteuerung ohne integriertes ExpressLRS oder ein Modell, das Radio Link noch nicht unterstützt.
- Ein Gastpilot schaut beim Training oder Clubrennen vorbei und möchte sofort per QR-Code-Scan mitmachen.
- Ein Pilot nutzt bereits **Radio Link** auf einer EdgeTX-Fernsteuerung und wünscht sich in den Pits zusätzlich einen größeren Handybildschirm für Rundenverlauf und Rangliste. Beide Geräte bleiben gleichzeitig beim selben Pilotenprofil angemeldet.

## Passend zur App auf der Fernsteuerung

Mobile Link bildet die EdgeTX-Lua-App Bildschirm für Bildschirm ab, sodass sich der Wechsel zwischen Fernsteuerung und Handy sofort vertraut anfühlt:

- **Training**: **My Practice**, **Kanäle**, **Runden**, **Profil** und **Optionen**.
- **Rennen**: **My Race**, **Warteliste** (in Phasen einer offenen Qualifikation), **Zeitplan**, **Rangliste**, **Profil** und **Optionen**.

Auch der Anmeldeablauf entspricht der Fernsteuerung: Bindephrase eingeben, Pilotenprofil bestätigen und dem aktiven Event beitreten.

## Was Piloten an der Strecke bekommen

- **Trainings-Tracking**: Wähle oder teile einen `5.8 GHz`-VTX-Kanal, sende ihn mit **Sync VTX** an deinen Quad, sieh deine letzte Runde neben einer Tempo-Sparkline und verfolge **Persönliche Bestzeit**, **Beste 3-Folge** und **Schnitt**.
- **Schnelles Bereinigen von Runden**: Tippe auf eine Runde, um sie zu streichen oder wiederherzustellen, und tippe bei einer gestrichenen Runde auf die Löschtaste, um sie dauerhaft zu entfernen.
- **Ablauf am Renntag**: Sieh deinen nächsten Lauf, deinen zugewiesenen Kanal und den Countdown, tippe an der Startlinie auf **Bereit melden**, belege in Phasen einer offenen Qualifikation freie Plätze in der **Warteliste** und verfolge die Live-**Rangliste**.
- **Gesprochene Rundenansagen**: Hör Gate-Pieptöne, gesprochene Rundenzeiten sowie Ansagen wie `On deck`, `Up now` und `Emergency stop` über Kopfhörer oder Handylautsprecher, wahlweise mit einer integrierten neuronalen Stimme oder einer Stimme deines Handys.
- **Rennleiter-Hinweise und wacher Bildschirm**: Erhalte **Vibrieren**-Hinweise als Vibrationston und **Nachricht**-Popups vom Rennleiter. Mobile Link hält deinen Bildschirm wach, solange es geöffnet ist, und passt sich sauber an Hoch- und Querformat an.

## So funktioniert Sync VTX vom Handy

Dein Handy sendet nicht direkt an deinen Quad. Wenn du auf **Sync VTX** tippst, schickt SlapRF den Kanal vom SlapRF Hub an das ExpressLRS-Backpack in deiner Fernsteuerung, und deine Fernsteuerung stellt den VTX am Quad ein.

So nutzt du **Sync VTX** in Mobile Link:

- Verbinde den SlapRF Hub mit der SlapRF App.
- Speichere deine echte ExpressLRS-Bindephrase in deinem Pilotenprofil.
- Schalte deine Fernsteuerung in Reichweite des Hubs ein.

## Nächste Schritte

{{< cards cols="2" >}}
  {{< card link="../mobile-link-guide" title="Mobile Link verwenden" icon="cursor-click" subtitle="Melde dich per Handy an und gehe jeden Trainings- und Rennbildschirm durch." >}}
  {{< card link="../pilot-link-settings" title="Optionen & Pilot Link" icon="adjustments" subtitle="Schalte Mobile Link ein und zeige den QR-Code über die Konfigurationsseite Pilot Link." >}}
  {{< card link="../authentication-and-pairing" title="Pilotenidentität & Kopplung" icon="lock-closed" subtitle="So funktionieren die Kopplung per Bindephrase, Anmelden, Nicht ich und Abmelden." >}}
{{< /cards >}}
