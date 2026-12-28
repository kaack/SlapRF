---
title: Eigene Messung durchführen
description: "Schritt-für-Schritt-Anleitung zum Einrichten von GateCam auf einem Android-Smartphone mit Stativ, um die SlapRF 5.8 GHz Gate-Zeitmessung mit 120 oder 240 FPS zu überprüfen."
weight: 5
---

Nutze **GateCam** in der SlapRF Android-App, um dein eigenes Gate-Setup mit `120 FPS`- oder `240 FPS`-Hochgeschwindigkeitsvideos zu vermessen.

## Was du brauchst

- **Android-Smartphone**: Ein Android-Smartphone mit `120 FPS`- oder `240 FPS`-Videoaufnahme und installierter [SlapRF Android-App](../../getting-started/installation). Die meisten Smartphones mit einem **Zeitlupen**-Modus in der Kamera-App unterstützen `120 FPS` oder `240 FPS`.
- **Stativ & Querformat-Halterung**: Hält die Kamera ruhig, damit die Hintergrundsubtraktion nur den fliegenden Copter isoliert.
- **Per USB verbundener Timer**: Ein SlapRF-Timer mit [USB-Firmware](../../hardware/flashing) und einem USB-C-Kabel, das von der Mitte des Gates bis zum Stativ reicht. USB eliminiert Funklaufzeiten, sodass der Einzel-Durchflugversatz allein die Antennengeometrie widerspiegelt.
- **Ein FPV-Quad**: Ein einzelner Copter, der auf einem konfigurierten `5.8 GHz`-Kanal sendet.

## Einrichtung Schritt für Schritt

{{% steps %}}

### Timer platzieren & Stativ ausrichten

1. Lege den SlapRF-Timer mittig auf den Boden direkt unter die Öffnung des Start-/Ziel-Gates.
2. Montiere dein Android-Smartphone waagerecht auf einem stabilen Stativ `1-4 m` seitlich neben dem Gate und richte es im `90°`-Winkel quer über beide vertikalen Gate-Pfosten aus, sodass der vordere Pfosten exakt vor dem hinteren Pfosten liegt und eine einzige vertikale Ebene bildet.
3. Verbinde das USB-C-Kabel vom Timer mit dem Smartphone, öffne **Netzwerk** in SlapRF, wähle **SlapRF (USB)** und tippe auf **USB verbinden**.

### GateCam aktivieren

Öffne **Optionen** (**Mehr -> Optionen** auf Smartphones), scrolle zum Abschnitt **GateCam**, aktiviere **Optische GateCam-Verifizierung** und tippe auf **GateCam öffnen**.

### Gate-Linie ausrichten & sperren

Auf dem Tab **Live** in GateCam:
- Ziehe die beiden gelben Endpunkte, bis die gelbe Gate-Linie gerade entlang des ausgerichteten Pfostens des Start-/Ziel-Gates verläuft.
- Tippe bei Bedarf auf **Umkehren**, damit der gelbe Pfeil in die Flugrichtung deines Copters durch das Gate zeigt.
- Wähle eine manuelle **Fokus**-Voreinstellung passend zum Stativabstand (**`1m`** für Indoor-Tiny-Whoop-Gates, **`3m`** für Standard-Gates oder **`∞`** für weite Outdoor-Setups), damit der Autofokus während eines Durchflugs nicht nachregelt.
- Wähle **`240`** (oder **`120`**) unter **FPS** und tippe anschließend auf **Sperren**, um die Gate-Linie zu fixieren.

### Aufeinanderfolgende Runden fliegen

Öffne **Training**, weise den `5.8 GHz`-Kanal deines Piloten zu, tippe auf **Start** und fliege `5-15` aufeinanderfolgende Runden mit einem Copter, ohne das Stativ zu bewegen. Bei jedem erfassten Durchflug am Start-/Ziel-Gate dekodiert GateCam automatisch die zugehörige Hochgeschwindigkeits-Videosequenz und berechnet den optischen Durchflug auf Sub-Frame-Ebene.

### Durchflüge prüfen & exportieren

1. Kehre zu **GateCam** zurück und öffne den Tab **Prüfen**. Nutze **`<`**, **`Play`** und **`>`**, um von Durchflug zu Durchflug zu wechseln und die grüne Flugbahn, den gelben räumlichen **`RF`**-Durchflugpunkt sowie die `5.8 GHz` RSSI-Kurve zu prüfen.
2. Falls schwaches Licht bei einem Durchflug den Status **REVIEW** auslöst, ziehe den Zeitachsen-Regler auf das Einzelbild, in dem der Copter die gelbe Linie kreuzt, und tippe auf **Fixieren**, oder tippe auf **Ausschließen**, um einen abgebrochenen Durchflug zu verwerfen.
3. Öffne den Tab **Genauigkeit**, um die **Mittlere Rundenabweichung** und den **Gate-Jitter** der gesamten Session einzusehen, oder tippe auf **ZIP exportieren**, um ein eigenständiges `.zip`-Paket zu speichern, das du jederzeit im [GateCam-Inspektor](../gatecam-inspector/) über **Lokale .zip prüfen** öffnen kannst.

{{% /steps %}}
