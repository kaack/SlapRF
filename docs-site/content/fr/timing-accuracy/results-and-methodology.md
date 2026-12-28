---
title: Résultats et méthodologie
description: "Résultats publiés de vérification optique à 240 FPS et méthodologie de test physique pour les timers de porte SlapRF 5.8 GHz."
weight: 1
---

Cette page explique comment la précision du chronométrage SlapRF est vérifiée. L'application Android inclut un mode optionnel **GateCam** qui utilise la caméra ralenti `240 FPS` intégrée au téléphone pour filmer les passages visuels de porte en parallèle des passages RF `5.8 GHz` et les comparer directement.

{{< themed-image light="/images/gatecam-setup.jpg" dark="/images/gatecam-setup-dark.jpg" alt="Installation de vérification optique GateCam à 240 FPS" >}}

## Résultats de vérification publiés

{{< benchmark-results >}}

Ouvrez l'[Inspecteur GateCam](/docs/fr/timing-accuracy/gatecam-inspector/) pour relire les vidéos de passage à `240 FPS` et les courbes RSSI `5.8 GHz` synchronisées de chaque passage, ou parcourez les fichiers bruts de test sur [Hugging Face](https://huggingface.co/datasets/kaack/slaprf-gatecam-benchmarks).

## Lecture de la vidéo et du graphique RSSI

Chaque passage dans l'[Inspecteur GateCam](/docs/fr/timing-accuracy/gatecam-inspector/) associe la vidéo de porte à `240 FPS` à un graphique RSSI `5.8 GHz` de `1.0 s` (`±500 ms`) centré sur le passage SlapRF (`0 ms`). La capture ci-dessous issue de **Indoor Tiny Whoop · USB #1** (`Pass #3`) montre un passage où la détection RF s'est déclenchée `96.1 ms` avant que le drone n'atteigne l'arche de la porte :

{{< themed-image light="/images/gatecam-reading-guide.jpg" dark="/images/gatecam-reading-guide-dark.jpg" alt="Guide annoté de lecture vidéo GateCam 240 FPS et graphique RSSI 5.8 GHz" >}}

| Élément | Dans le lecteur vidéo (gauche) | Sur le graphique RSSI (droite) |
| :--- | :--- | :--- |
| **Courbe RSSI (`dBm`)** | Non affichée sur la vidéo | Courbe ambre représentant la puissance du signal `5.8 GHz` (`dBm`) qui monte à l'approche de la porte et redescend en sortie. |
| **Passage RF (`0 ms`)** | Point ambre **RF** sur la trajectoire 2D verte, indiquant la position du drone lorsque SlapRF a enregistré le passage. | Ligne verticale ambre en pointillés marquée **RF**, fixée à `0 ms` avec un point ambre sur la courbe. |
| **Passage visuel (`Cam`)** | **Ligne de passage de porte** lumineuse tracée à travers l'ouverture là où la trajectoire 2D verte franchit l'arche. | Ligne verticale verte en pointillés et point vert marquant l'instant où le drone a franchi la ligne optique de porte (`+96.1 ms`). |
| **Drone suivi et curseur** | Cadre vert suivant le drone sur l'image vidéo active à `240 FPS` (`+166.0 ms`). | Curseur vertical plein et poignée inférieure `↔` synchronisés sur l'image vidéo active dans la fenêtre verte du clip `240 FPS`. |

## Méthodologie

Sur un passage individuel <var>k</var>, l'écart entre l'horodatage du pic RF (<span class="doc-math-inline"><var>t</var><sub>RF</sub></span>) et l'horodatage du franchissement caméra (<span class="doc-math-inline"><var>t</var><sub>Cam</sub></span>) réunit trois composantes : un éventuel décalage constant d'horloge (<span class="doc-math-inline"><var>b</var><sub>clock</sub></span>), un décalage géométrique fixe entre l'axe de visée de la caméra et le centre du lobe RF de l'antenne (<span class="doc-math-inline"><var>b</var><sub>geom</sub></span>), ainsi que la gigue aléatoire propre à ce passage (<span class="doc-math-inline"><var>jitter</var>[<var>k</var>]</span>) :

<div class="doc-math-block not-prose">
  <span class="doc-math-expr"><var>t</var><sub>RF</sub>[<var>k</var>] &minus; <var>t</var><sub>Cam</sub>[<var>k</var>] = <var>b</var><sub>clock</sub> + <var>b</var><sub>geom</sub> + <var>jitter</var>[<var>k</var>]</span>
  <span class="doc-math-tag">Décalage sur un passage unique</span>
</div>

Lorsqu'un pilote enchaîne les passages consécutifs <var>k</var> &minus; 1 et <var>k</var> dans la même porte départ / arrivée, les deux décalages constants (<span class="doc-math-inline"><var>b</var><sub>clock</sub></span> et <span class="doc-math-inline"><var>b</var><sub>geom</sub></span>) s'annulent, ne laissant que la gigue d'un passage à l'autre :

<div class="doc-math-block not-prose">
  <span class="doc-math-expr">&Delta;<var>Lap</var>[<var>k</var>] = <var>Lap</var><sub>RF</sub>[<var>k</var>] &minus; <var>Lap</var><sub>Cam</sub>[<var>k</var>] = <var>jitter</var>[<var>k</var>] &minus; <var>jitter</var>[<var>k</var> &minus; 1]</span>
  <span class="doc-math-tag">Annulation de l'erreur sur un tour</span>
</div>

| Mesure | Formule | Ce qu'elle évalue |
| :--- | :--- | :--- |
| **Erreur de tour** | <span class="doc-math-inline"><var>Lap</var><sub>RF</sub> &minus; <var>Lap</var><sub>Cam</sub></span> | Précision réelle de la durée du tour (`ms`), indépendante de l'alignement fixe du trépied ou du décalage constant d'horloge. |
| **Gigue de tour (`1 SD`)** | <span class="doc-math-inline">SD(<var>Lap</var><sub>RF</sub> &minus; <var>Lap</var><sub>Cam</sub>)</span> | Répétabilité du chronométrage d'un passage à l'autre sur des tours consécutifs (`1 image = 4.17 ms` à `240 FPS`). |
| **Biais de passage de porte** | <span class="doc-math-inline"><var>t</var><sub>RF</sub> &minus; <var>t</var><sub>Cam</sub></span> | Décalage individuel (`ms`) entre l'horodatage de passage `5.8 GHz` et la ligne optique de la porte. |
