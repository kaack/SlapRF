---
title: Balayages radio et TDMA
description: "Comment chaque timer ESP32-C5 partage sa radio unique sur des cycles de 20 ms, coordonne les Spokes en TDMA et suréchantillonne les canaux VTX 5.8 GHz sur puce."
weight: 3
---

Chaque carte `ESP32-C5` possède une seule radio partagée entre la détection des drones en `5.8 GHz` et la communication sans fil en `2.4 GHz`. Comme elle ne peut pas écouter en `5.8 GHz` et émettre en `2.4 GHz` au même instant, tous les timers de la piste suivent un cycle synchronisé de `20 ms` et suréchantillonnent chaque fenêtre de mesure de `7 ms` directement sur puce.

## Découpage radio de chaque cycle de `20 ms`

Sélectionnez un mode de connexion ci-dessous pour voir comment le Hub répartit chaque cycle de `20 ms` entre les balayages drones `5.8 GHz` et les liaisons `2.4 GHz` :

{{< tabs >}}
  {{< tab name="Mode Bluetooth" >}}
  {{< radio-schedule-chart mode="ble" title="Mode Bluetooth : cycle radio de 20 ms" >}}

  - **`0.0 à 7.0 ms` (Mesure `5.8 GHz`)** : Coupe l'émetteur `2.4 GHz` et balaie les canaux des pilotes actifs à `50` balayages/s.
  - **`7.0 à 10.0 ms` (Spokes `2.4 GHz`)** : Envoie la balise de synchronisation et collecte les mesures `100 Hz` des Spokes appairés.
  - **`10.0 à 20.0 ms` (Bluetooth `2.4 GHz` et garde)** : Écoute en `2.4 GHz` pendant `8.5 ms` pour les requêtes Bluetooth LE, en réservant `1.5 ms` à la découverte des Spokes et au changement de fréquence.

  > [!TIP]
  > Lorsqu'aucun Spoke sans fil n'est appairé, le Hub ignore les créneaux TDMA Spoke et étend l'écoute `5.8 GHz` à **`48%` du cycle** (`9.6 ms` par cycle de `20 ms`), tout en conservant `10.4 ms` en `2.4 GHz` pour le Bluetooth et la découverte automatique de Spokes.
  {{< /tab >}}
  {{< tab name="Mode Wi-Fi" >}}
  {{< radio-schedule-chart mode="wifi" title="Mode Wi-Fi : cycle radio de 20 ms" >}}

  - **`0.0 à 7.0 ms` et `10.0 à 17.0 ms` (Mesure `5.8 GHz`)** : Exécute deux balayages de `7 ms` par cycle (`100` balayages/s) et les regroupe dans un seul paquet UDP de `20 ms`.
  - **`7.0 à 10.0 ms` (Spokes `2.4 GHz`)** : Envoie la balise de synchronisation et collecte les mesures `100 Hz` des Spokes appairés.
  - **`17.0 à 20.0 ms` (Wi-Fi `2.4 GHz` et garde)** : Envoie une rafale Wi-Fi de `2.0 ms` vers l'application et laisse `1.0 ms` pour l'arrivée des Spokes et le changement de fréquence.

  > [!TIP]
  > Lorsqu'aucun Spoke sans fil n'est appairé, le Hub ignore les créneaux TDMA inutilisés et étend l'écoute `5.8 GHz` à **`83%` du cycle** (`16.6 ms` par cycle de `20 ms`, cadence de saut de `700 Hz`), tout en gardant `1.4 ms` pour la découverte des Spokes et `2.0 ms` pour le Wi-Fi.
  {{< /tab >}}
  {{< tab name="Mode USB" >}}
  {{< radio-schedule-chart mode="usb" title="Mode USB : cycle radio de 20 ms" >}}

  - **`0.0 à 7.0 ms` et `10.0 à 17.0 ms` (Mesure `5.8 GHz`)** : Exécute deux balayages de `7 ms` par cycle (`100` balayages/s) et transmet directement en USB-C sans aucun temps d'antenne `2.4 GHz` pour l'application.
  - **`7.0 à 10.0 ms` (Spokes `2.4 GHz`)** : Envoie la balise de synchronisation et collecte les mesures `100 Hz` des Spokes appairés.
  - **`17.0 à 20.0 ms` (Connexion Spoke `2.4 GHz` et garde)** : Maintient le `2.4 GHz` ouvert pendant `3.0 ms` pour accueillir les nouveaux Spokes allumés et envoyer les commandes LED.

  > [!TIP]
  > Lorsqu'aucun Spoke sans fil n'est appairé, le Hub ignore les créneaux TDMA inutilisés et étend l'écoute `5.8 GHz` à **`90%` du cycle** (`18.0 ms` par cycle de `20 ms`, cadence de saut de `800 Hz`). Dès qu'un Spoke s'allume et rejoint le réseau, le Hub reprend automatiquement le créneau TDMA de `3.0 ms`.
  {{< /tab >}}
  {{< tab name="Mode Ethernet" >}}
  {{< radio-schedule-chart mode="eth" title="Mode Ethernet : cycle radio de 20 ms" >}}

  - **`0.0 à 7.0 ms` et `10.0 à 17.0 ms` (Mesure `5.8 GHz`)** : Le coprocesseur `ESP32-C5` intégré exécute deux balayages de `7 ms` par cycle (`100` balayages/s) et transmet les trames vers le port Ethernet `ESP32-P4` sans occuper le `2.4 GHz`.
  - **`7.0 à 10.0 ms` (Spokes `2.4 GHz`)** : Envoie la balise de synchronisation et collecte les mesures `100 Hz` des Spokes appairés.
  - **`17.0 à 20.0 ms` (Connexion Spoke `2.4 GHz` et garde)** : Maintient le `2.4 GHz` ouvert pendant `3.0 ms` pour accueillir les nouveaux Spokes allumés et envoyer les commandes LED.

  > [!TIP]
  > Lorsqu'aucun Spoke sans fil n'est appairé, le coprocesseur `ESP32-C5` intégré ignore les créneaux TDMA inutilisés et étend l'écoute `5.8 GHz` à **`90%` du cycle** (`18.0 ms` par cycle de `20 ms`, cadence de saut de `600-800 Hz`). Dès qu'un Spoke s'allume et rejoint le réseau, il reprend automatiquement le créneau TDMA de `3.0 ms`.
  {{< /tab >}}
{{< /tabs >}}

## Multiplexage temporel des Spokes (TDMA)

Sur une piste à plusieurs portes, jusqu'à `7` timers partagent un même canal `2.4 GHz`. Si les Spokes émettaient à des instants aléatoires, leurs paquets entreraient en collision et brouilleraient les portes voisines pendant leur écoute des drones en `5.8 GHz`.

SlapRF élimine ces collisions grâce au **TDMA (Time-Division Multiple Access)**. Toutes les `20 ms`, l'ensemble des timers quittent le `2.4 GHz` simultanément pour mesurer le `5.8 GHz` en silence radio, puis reviennent en `2.4 GHz` à `7.0 ms` et parlent chacun leur tour à la microseconde près :

{{< tdma-slot-chart title="Vue agrandie : fenêtre TDMA Spoke de 3.0 ms (7.0 à 10.0 ms)" >}}

1. **Balise de synchronisation du Hub (`7.0 à 7.3 ms`, `300 us`)** : Dès la fin du balayage #1 à `7.0 ms`, `H1` diffuse une balise de synchronisation de `27 octets` contenant la table active des `8` fréquences `5.8 GHz` et le gain RF propre à chaque Spoke. Chaque Spoke cale son horloge locale à la microseconde sur l'arrivée de cette balise (`t_cycle = t_beacon - 7000 us`), maintenant les `7` timers synchronisés sans GPS ni câble.
2. **Créneaux dédiés de `400 us` par Spoke (`7.3 à 9.7 ms`)** : Lorsqu'un Spoke s'appaire, `H1` lui attribue l'un des six créneaux fixes de `400 us` (`T1` à `7.3 ms` jusqu'à `T6` à `9.3 ms`). En OFDM `6 Mbps`, le paquet de `62 octets` d'un Spoke occupe `~160 us` dans l'air, laissant `~240 us` de silence de garde avant l'émission du Spoke suivant.
3. **Redondance glissante 3x des paquets** : Bien que chaque Spoke n'émette qu'une fois toutes les `20 ms` (`2` nouveaux balayages à `100 Hz`), son paquet de `62 octets` embarque ses **`6` derniers balayages (`60 ms` d'historique)**. Chaque mesure de `10 ms` voyage dans `3` paquets consécutifs : même deux paquets sans fil perdus d'affilée n'entraînent aucune perte d'échantillon sur une porte partielle.
4. **Fenêtre d'appairage séparée (`19.0 à 19.5 ms`)** : Les Spokes nouvellement allumés envoient leurs requêtes `JOIN` dans des créneaux décalés de `80 us` en fin de cycle de `20 ms`, isolant totalement le trafic de découverte des créneaux de télémétrie en direct (`7.3 à 9.7 ms`).

## À l'intérieur d'un balayage de `7 ms` (suréchantillonnage sur puce)

Chaque timer envoie un paquet compact à l'application SlapRF toutes les `20 ms` (`50` paquets par seconde). Les timers USB, Ethernet, Wi-Fi et Spoke regroupent **deux** balayages de `7 ms` par paquet de `20 ms` (`100 Hz`), tandis qu'un Hub Bluetooth transmet **un** balayage de `7 ms` par paquet de `20 ms` (`50 Hz`).

Même un seul balayage de `7 ms` contient bien plus qu'une mesure instantanée. Cliquez sur **Play** ci-dessous (ou mettez en pause et cliquez sur un bloc de visite) pour observer l'`ESP32-C5` alterner en aller-retour sur une manche à `4` pilotes (`R1`, `R3`, `R6`, `R8`), capturer `512` échantillons par visite et écarter les valeurs extrêmes avant de coder `1 octet` par pilote :

{{< sweep-pingpong-chart title="Manche à 4 pilotes : détail d'un balayage 5.8 GHz de 7.0 ms" >}}

Pendant chaque fenêtre `5.8 GHz` de `7 ms`, la radio exécute trois étapes sur puce :

1. **`5 à 6` visites réparties sur la fenêtre de `7 ms`** : Le verrouillage du synthétiseur analogique `5.8 GHz` d'une fréquence pilote à la suivante prend `~68 us`. Sur une manche active, la radio effectue `5 à 6` allers-retours par fenêtre de `7 ms` (espacés d'au moins `0.8 ms`) afin de capter les courtes rafales des VTX numériques sur toute la durée de la fenêtre.
2. **Courte rafale d'onde de `3.2 à 12.8 us` par visite** : Un seul échantillon ADC de `12.5 ns` ne permet pas de distinguer votre pilote d'un autre quad émettant sur un canal Raceband voisin à `37 MHz`. Une fois accordée, chaque visite capture une tranche continue de `256` à `1,024` échantillons (`3.2` à `12.8 us`) à `80 MS/s` et applique un filtre fréquentiel sur puce (DFT) qui isole uniquement le signal vidéo `~10 MHz` de ce pilote.
3. **Écrêtage des valeurs aberrantes et codage sur `1 octet` (`0.5 dB`)** : Le timer trie sur puce les `5 à 6` mesures collectées, supprime la plus haute et la plus basse (éliminant les transitoires de saut ou les creux de synchronisation vidéo), calcule la moyenne des visites centrales et encode la puissance de chaque pilote sur **`1 octet` (pas de `0.5 dB`)**. Jusqu'à `6` balayages tiennent dans un paquet sans fil de `62 octets` toutes les `20 ms`, réduisant l'occupation radio sans sacrifier la précision.

| Pilotes | Échantillons / visite | Visites / `7 ms` | Total d'échantillons / pilote |
| :---: | :---: | :---: | :---: |
| `1` | `1,024` | `5 à 6` | `5,120 à 6,144` |
| `2 à 4` | `512` | `5` | `2,560` |
| `5 à 8` | `256` | `5` | `1,280` |

Une fois ces mesures transmises à votre téléphone ou ordinateur, consultez [Filtrage du signal et annonces vocales](../signal-filtering/) pour voir comment l'application SlapRF élimine le retard de lissage et déclenche les annonces vocales.
