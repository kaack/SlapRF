---
title: Ergebnisse & Methodik
description: "Veröffentlichte optische 240-FPS-Verifizierungsergebnisse und physische Testmethodik für SlapRF 5.8 GHz Gate-Timer."
weight: 1
---

Diese Seite zeigt, wie die Zeitmessgenauigkeit von SlapRF überprüft wird. Die Android-App enthält einen optionalen **GateCam**-Modus, der über die integrierte `240 FPS`-Zeitlupenkamera deines Smartphones optische Gate-Durchflüge parallel zu `5.8 GHz` RF-Durchflügen aufzeichnet und beide direkt miteinander vergleicht.

{{< themed-image light="/images/gatecam-setup.jpg" dark="/images/gatecam-setup-dark.jpg" alt="Optischer GateCam 240-FPS-Messaufbau" >}}

## Veröffentlichte Messergebnisse

{{< benchmark-results >}}

Öffne den [GateCam-Inspektor](/docs/de/timing-accuracy/gatecam-inspector/), um die `240 FPS`-Durchflugclips und synchronisierten `5.8 GHz` RSSI-Kurven jedes Durchflugs abzuspielen, oder sieh dir die Rohdaten auf [Hugging Face](https://huggingface.co/datasets/kaack/slaprf-gatecam-benchmarks) an.

## Video-Wiedergabe & RSSI-Diagramm lesen

Jeder Durchflug im [GateCam-Inspektor](/docs/de/timing-accuracy/gatecam-inspector/) kombiniert das `240 FPS`-Gate-Video mit einem `1.0 s` (`±500 ms`) breiten `5.8 GHz` RSSI-Diagramm, das auf den SlapRF-Durchflug (`0 ms`) zentriert ist. Die folgende Aufnahme aus **Indoor Tiny Whoop · USB #1** (`Pass #3`) zeigt einen Durchflug, bei dem das RF-Signal `96.1 ms` vor Erreichen des Gate-Rahmens ausgelöst hat:

{{< themed-image light="/images/gatecam-reading-guide.jpg" dark="/images/gatecam-reading-guide-dark.jpg" alt="Beschriftete GateCam 240-FPS-Wiedergabe und 5.8 GHz RSSI-Kurve" >}}

| Element | In der Videowiedergabe (links) | Im RSSI-Diagramm (rechts) |
| :--- | :--- | :--- |
| **RSSI-Kurve (`dBm`)** | Im Video nicht eingeblendet | Gelbe Kurve der `5.8 GHz`-Signalstärke (`dBm`), die beim Anflug auf das Gate steigt und beim Ausflug abfällt. |
| **RF-Durchflug (`0 ms`)** | Gelber **RF**-Punkt auf der grünen 2D-Flugbahn; markiert die Position des Copters zum Zeitpunkt der SlapRF-Erfassung. | Vertikale gestrichelte gelbe Linie mit der Beschriftung **RF** bei `0 ms` und gelbem Punkt auf der Kurve. |
| **Optischer Durchflug (`Cam`)** | Helle **Gate-Durchfluglinie** quer über die Gate-Öffnung, an der die grüne 2D-Flugbahn den Rahmen schneidet. | Vertikale gestrichelte grüne Linie und grüner Punkt zum Zeitpunkt des optischen Durchflugs (`+96.1 ms`). |
| **Verfolgter Copter & Abspielposition** | Grüner Rahmen um den Copter im aktiven `240 FPS`-Videobild (`+166.0 ms`). | Durchgezogener vertikaler Cursor mit `↔`-Ziehgriff am unteren Rand, synchron zum aktiven Videobild im grünen `240 FPS`-Clipfenster. |

## Methodik

Bei jedem einzelnen Durchflug <var>k</var> setzt sich die Differenz zwischen dem RF-Scheitelpunkt-Zeitstempel (<span class="doc-math-inline"><var>t</var><sub>RF</sub></span>) und dem Kamera-Durchflugzeitstempel (<span class="doc-math-inline"><var>t</var><sub>Cam</sub></span>) aus drei Anteilen zusammen: einem konstanten Uhrenversatz (<span class="doc-math-inline"><var>b</var><sub>clock</sub></span>), einem statischen Geometrieversatz zwischen Kamerasichtlinie und Antennenkeule (<span class="doc-math-inline"><var>b</var><sub>geom</sub></span>) sowie dem zufälligen Jitter des jeweiligen Durchflugs (<span class="doc-math-inline"><var>jitter</var>[<var>k</var>]</span>):

<div class="doc-math-block not-prose">
  <span class="doc-math-expr"><var>t</var><sub>RF</sub>[<var>k</var>] &minus; <var>t</var><sub>Cam</sub>[<var>k</var>] = <var>b</var><sub>clock</sub> + <var>b</var><sub>geom</sub> + <var>jitter</var>[<var>k</var>]</span>
  <span class="doc-math-tag">Einzel-Durchflugversatz</span>
</div>

Fliegt ein Pilot zwei aufeinanderfolgende Durchflüge <var>k</var> &minus; 1 und <var>k</var> durch dasselbe Start-/Ziel-Gate, heben sich beide konstanten Versätze (<span class="doc-math-inline"><var>b</var><sub>clock</sub></span> und <span class="doc-math-inline"><var>b</var><sub>geom</sub></span>) gegenseitig auf. Übrig bleibt ausschließlich der Jitter von Durchflug zu Durchflug:

<div class="doc-math-block not-prose">
  <span class="doc-math-expr">&Delta;<var>Lap</var>[<var>k</var>] = <var>Lap</var><sub>RF</sub>[<var>k</var>] &minus; <var>Lap</var><sub>Cam</sub>[<var>k</var>] = <var>jitter</var>[<var>k</var>] &minus; <var>jitter</var>[<var>k</var> &minus; 1]</span>
  <span class="doc-math-tag">Fehleraufhebung pro Runde</span>
</div>

| Kennzahl | Formel | Was gemessen wird |
| :--- | :--- | :--- |
| **Rundenfehler** | <span class="doc-math-inline"><var>Lap</var><sub>RF</sub> &minus; <var>Lap</var><sub>Cam</sub></span> | Echte Genauigkeit der Rundendauer (`ms`), unabhängig von statischer Stativausrichtung oder konstantem Uhrenversatz. |
| **Runden-Jitter (`1 SD`)** | <span class="doc-math-inline">SD(<var>Lap</var><sub>RF</sub> &minus; <var>Lap</var><sub>Cam</sub>)</span> | Wiederholgenauigkeit über aufeinanderfolgende Runden hinweg (`1 Frame = 4.17 ms` bei `240 FPS`). |
| **Gate-Durchflugversatz** | <span class="doc-math-inline"><var>t</var><sub>RF</sub> &minus; <var>t</var><sub>Cam</sub></span> | Einzel-Durchflugversatz (`ms`) zwischen dem `5.8 GHz`-Zeitstempel und der optischen Gate-Linie. |
