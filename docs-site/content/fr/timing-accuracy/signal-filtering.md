---
title: Filtrage du signal et annonces vocales
description: "Comment SlapRF transforme des signaux VTX 5.8 GHz bruités en temps au tour précis et en annonces vocales instantanées."
weight: 4
---

Un signal vidéo `5.8 GHz` ressemble rarement à une courbe lisse lorsqu'un drone traverse une porte :

- **Rafales de paquets** : Les systèmes numériques (comme DJI en mode Race) émettent des rafales rapides séparées par des creux profonds plutôt qu'une porteuse continue.
- **Creux par réflexion** : Le sol, les murs et les structures métalliques réfléchissent les ondes radio et créent des chutes brusques de signal au cœur même de la porte.
- **Passages à haute vitesse** : À plus de `145 km/h` (`90+ mph`), un quad de course reste moins d'un dixième de seconde au pic de puissance du signal.

Basculez entre ces trois profils de vol ci-dessous, activez ou désactivez chaque étape, ou cliquez sur **Expand** pour agrandir la vue :

{{< dsp-filter-chart title="Comment SlapRF chronomètre un passage de porte" >}}

## Comment l'application détermine l'instant exact du passage

Dès que les mesures `100 Hz` ou `50 Hz` pré-filtrées par le timer ([Balayages radio et TDMA](../radio-sweeps/)) arrivent sur votre téléphone ou ordinateur, le détecteur **DSP** de SlapRF (seuils d'entrée `Enter` et de sortie `Exit`) verrouille le centre de la porte en trois étapes :

### 1. Ignorer les parasites radio isolés (`Spike Filter`)

Une impulsion Wi-Fi ou Bluetooth parasite peut provoquer un pic isolé sur un seul échantillon de `10 ms` alors que votre drone vole à l'autre bout du terrain. Le **Spike Filter** inspecte une courte fenêtre de `70 ms` et rejette les impulsions d'un seul échantillon avant qu'elles ne déclenchent un faux passage.

### 2. Montée rapide, descente douce (`Gate Envelope`)

Un lissage classique moyenne la montée et la descente du signal à la même vitesse : soit il réagit trop lentement aux passages rapides, soit il décroche entre deux rafales d'un VTX numérique. SlapRF applique deux constantes de temps distinctes :

- **Montée rapide (`14 ms`)** : Dès l'arrivée de vrais paquets VTX, la courbe grimpe immédiatement pour capter les rafales brèves et les passages à haute vitesse à pleine amplitude.
- **Descente douce (`85 ms`)** : Lorsque le signal chute entre deux rafales ou traverse une zone d'ombre par réflexion dans la porte, la courbe survole le creux sans passer sous le seuil `Exit`, évitant de découper un passage en deux tours.
- **Confirmation anticipée du passage** : Attendre que le signal redescende complètement sous `Exit` pendant que le drone s'éloigne peut prendre une demi-seconde ou plus. Dès que le signal franchit son sommet puis redescend nettement pendant `~140 ms`, SlapRF valide immédiatement le passage et place la porte en bref **Cooldown** jusqu'au retour sous `Exit`.

### 3. Éliminer le retard de lissage (`Zero-Lag Peak`)

Toute courbe de lissage en temps réel accuse un léger retard car elle moyenne chaque nouvelle mesure avec les précédentes. Si SlapRF utilisait directement le sommet de la courbe orange en direct, l'horodatage enregistré serait légèrement en retard.

Une fois le passage confirmé (`~140 ms` après la porte), cette tranche de `~300 ms` de mesures est déjà conservée en mémoire. SlapRF lisse cette tranche enregistrée **une première fois dans le sens chronologique, puis une seconde fois à rebours** :

- Le lissage **aller** décale légèrement le pic vers l'avant.
- Le lissage **retour** ramène le pic en arrière d'exactement la même valeur.

Les deux décalages s'annulent à `0 ms` (**Zero-Lag Peak**, courbe verte en pointillés), plaçant votre temps au tour exactement au centre de la porte.

## Pourquoi les annonces vocales sont immédiates

SlapRF sépare le retour sonore en deux niveaux pour offrir un ressenti instantané sans fausses annonces lorsqu'un drone longe une porte voisine :

- **Bip de porte en direct** : Les bips de porte optionnels (**`Enter`**, **`Peak`** ou **`Exit`**) s'exécutent directement sur le signal en direct afin d'émettre un son à l'instant même du franchissement.
- **Clips vocaux préchargés** : Générer une synthèse vocale à la volée ajoute une latence perceptible après la ligne d'arrivée. Avant le décollage, SlapRF pré-génère en mémoire les extraits audio du pseudo de chaque pilote actif et de tous les nombres de `0` à `99`. Dès la confirmation du passage (`~140 ms` après la porte), l'application assemble `"Vanover"` et `"14.08"` sans aucun délai de synthèse.
- **Maintien d'éveil du haut-parleur** : Les enceintes Bluetooth et amplificateurs de sonorisation se mettent souvent en veille pendant les temps calmes et tronquent le début du nom du pilote. Tant que l'annonceur est actif, SlapRF diffuse un signal de fond inaudible qui maintient l'enceinte éveillée entre les tours.
