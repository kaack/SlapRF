---
title: Signalfilterung & Sprachansagen
description: "Wie SlapRF verrauschte 5.8 GHz VTX-Signale in präzise Rundenzeiten und verzögerungsfreie Sprachansagen umwandelt."
weight: 4
---

Ein `5.8 GHz`-Videosignal verläuft beim Durchflug eines Quads durch ein Gate nur selten als glatte Kurve:

- **Paket-Bursts**: Digitale Videosysteme (wie DJI im Race Mode) senden schnelle Paketstöße mit tiefen Einbrüchen dazwischen statt eines konstanten Trägers.
- **Reflexionseinbrüche**: Boden, Wände und Metallträger reflektieren Funkwellen und erzeugen plötzliche Signaleinbrüche mitten in der Gate-Öffnung.
- **Schnelle Durchflüge**: Bei über `145 km/h` (`90+ mph`) bleibt ein Race-Quad weniger als eine Zehntelsekunde im Signalmaximum.

Wechsle unten zwischen diesen drei Flugbedingungen, schalte einzelne Filterstufen ein oder aus oder klicke auf **Vergrößern** für eine größere Ansicht:

{{< dsp-filter-chart title="Wie SlapRF einen Gate-Durchflug misst" >}}

## Wie die App den exakten Durchflugzeitpunkt bestimmt

Sobald die vorbereinigten `100 Hz`- oder `50 Hz`-Messwerte aus [Funk-Sweeps & TDMA](../radio-sweeps/) auf deinem Smartphone oder Computer eintreffen, bestimmt der **DSP**-Detektor von SlapRF (mit Eintritts- und Austrittsschwelle) die Gate-Mitte in drei Schritten:

### 1. Einzelne Funkstörer verwerfen (`Spike Filter`)

Ein kurzer Wi-Fi- oder Bluetooth-Impuls kann den Empfänger für einen einzelnen `10 ms`-Messwert ausschlagen lassen, während dein Quad auf der anderen Seite des Feldes fliegt. Der **Spike-Filter** prüft ein kurzes `70 ms`-Fenster und verwirft isolierte Einzelspitzen, bevor sie das Gate fälschlich auslösen.

### 2. Schnell steigen, sanft abklingen (`Gate Envelope`)

Eine herkömmliche Glättung mittelt steigende und fallende Signale gleich schnell: Sie reagiert dadurch entweder zu träge auf schnelle Durchflüge oder bricht zwischen digitalen VTX-Bursts ein. SlapRF arbeitet stattdessen mit zwei unterschiedlichen Zeitkonstanten:

- **Schneller Anstieg (`14 ms`)**: Sobald echte VTX-Pakete eintreffen, folgt die Kurve sofort nach oben, um kurze Bursts und schnelle Durchflüge mit voller Signalstärke zu erfassen.
- **Sanftes Abklingen (`85 ms`)**: Bricht das Signal zwischen Paket-Bursts oder in einer Reflexionssenke im Gate kurz ein, gleitet die Hüllkurve über die Senke hinweg, statt unter die Austrittsschwelle zu fallen und einen Durchflug in zwei Runden zu teilen.
- **Frühe Durchflugbestätigung**: Abzuwarten, bis das Signal beim Wegfliegen vollständig unter die Austrittsschwelle sinkt, kann eine halbe Sekunde oder länger dauern. Sobald das Signal seinen Scheitelpunkt überschritten hat und für `~140 ms` deutlich abfällt, bestätigt SlapRF den Durchflug sofort und setzt das Gate in einen kurzen **Cooldown**, bis dein Signal die Austrittsschwelle unterschreitet.

### 3. Glättungsverzögerung aufheben (`Zero-Lag Peak`)

Jede Live-Glättungskurve hinkt der Realität leicht hinterher, weil sie neue Messwerte mit älteren verrechnet. Würde SlapRF direkt das Maximum der orangen Live-Kurve nutzen, wäre dein Zeitstempel minimal verspätet.

Sobald dein Durchflug bestätigt ist (`~140 ms` hinter dem Gate), liegt der zugehörige `~300 ms`-Abschnitt bereits im Speicher. SlapRF glättet diesen gespeicherten Abschnitt **einmal zeitlich vorwärts und anschließend einmal zeitlich rückwärts**:

- Die Glättung **vorwärts** verschiebt den Scheitelpunkt leicht nach hinten.
- Die Glättung **rückwärts** zieht den Scheitelpunkt um exakt denselben Betrag wieder nach vorn.

Beide Verschiebungen heben sich auf `0 ms` auf (**Zero-Lag Peak**, die grün gestrichelte Kurve) und setzen deine Rundenzeit exakt auf die Mitte des Gates.

## Warum Sprachansagen sofort erklingen

SlapRF trennt das Gate-Audio in zwei Pfade, damit du unmittelbares Feedback ohne Fehlansagen beim Vorbeiflug an Nachbar-Gates erhältst:

- **Live-Gate-Piepton**: Optionale Durchflugtöne (**`Enter`**, **`Peak`** oder **`Exit`**) laufen direkt auf dem Live-Signal, sodass du im Moment des Durchflugs einen Ton hörst.
- **Vorgeladene Sprachclips**: Text-to-Speech erst nach der Ziellinie zu berechnen, erzeugt spürbare Verzögerung. SlapRF erzeugt daher schon vor dem Start im Arbeitsspeicher Audioclips für alle aktiven Pilotennamen sowie jede Zahl von `0` bis `99`. Sobald dein Durchflug bestätigt ist (`~140 ms` hinter dem Gate), fügt die App `"Vanover"` und `"14.08"` ohne Wartezeit direkt aneinander.
- **Lautsprecher-Wachhaltung**: Bluetooth-Lautsprecher und PA-Endstufen wechseln in ruhigen Phasen oft in den Energiesparmodus und verschlucken den Anfang des Pilotennamens. Solange der Ansager aktiv ist, sendet SlapRF ein unhörbares Hintergrundsignal, das den Lautsprecher zwischen den Runden wach hält.
