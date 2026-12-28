---
title: Choix de la carte et de l'antenne
weight: 1
---

Toutes les cartes compatibles utilisent la même radio bi-bande `ESP32-C5` (`2.4 / 5 GHz`), le même firmware SlapRF et la même faible consommation. Vous pouvez donc les combiner librement sur un même circuit. Choisissez une carte selon **votre usage sur le terrain** :

1. **Format et manipulation** : cartes miniatures au format timbre pour réduire l'encombrement au pied des portes (`XIAO C5`, `WS C5 Zero`), voyants d'état `RGB` lumineux (toutes les cartes Waveshare `WS`), ou cartes plus longues avec boutons espacés et double port `USB-C` pour un Hub sur la table de course (`WS C5 Pico`, `WS C5 WiFi6 Kit`).
2. **Lieu de vol et type d'antenne** : antennes intégrées à faible gain (**céramique** ou **piste PCB**) pour les circuits indoor serrés où un gain réduit évite les déclenchements croisés entre portes, ou antennes externes autocollantes **FPC** et fouets **SMA** verticaux pour les grands terrains extérieurs.

Une fois votre carte choisie ci-dessous, passez à [Composants et montage](../parts-and-assembly/) pour les options de batterie et à [Boîtiers imprimés en 3D](../3d-printed-cases/) pour les boîtiers clipsables.

## Choisir une carte selon l'usage

`WS` ci-dessous désigne Waveshare :

| Carte | Usage idéal et atouts | Amazon |
| :--- | :--- | :--- |
| XIAO C5<span class="doc-enclosure-sub">Seeed Studio</span> | **Choix compact par défaut.** Livrée avec une antenne clipsable dans la boîte pour assembler immédiatement un timer indoor ou outdoor, ou monter un fouet `SMA` plus tard. Utilise une seule LED jaune d'état. | [XIAO C5](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20) |
| WS C5 Zero<span class="doc-enclosure-sub">Waveshare</span> | **Polyvalence indoor et outdoor.** Intègre à la fois une antenne céramique pour les montages indoor ultra-plats et un connecteur d'antenne externe pour la portée en extérieur, avec une LED RGB. | [WS C5 Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20) |
| WS C5 Mini Kit<span class="doc-enclosure-sub">Waveshare</span> | **Petit format avec LED RGB.** Choisissez la version PCB pour une porte indoor simple sans câble coaxial, ou la version `-U` pour brancher une antenne externe FPC ou SMA. | [Modèle PCB](https://www.amazon.com/s?k=Waveshare+ESP32-C5-MINI-KIT&tag=oneeyefpv-20)<br/>[Modèle -U](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20) |
| WS C5 Pico<span class="doc-enclosure-sub">Waveshare</span> | **Manipulation aisée à la table.** Le format Pico offre des boutons `RESET` et `BOOT` bien espacés et des voyants LED visibles, pratique comme Hub USB de table ou matériel de prêt en club. | [Modèle PCB](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico&tag=oneeyefpv-20)<br/>[Modèle -U](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico-U&tag=oneeyefpv-20) |
| WS C5 WiFi6 Kit<span class="doc-enclosure-sub">Waveshare</span> | **Portes outdoor SMA et Hubs USB de table.** Le modèle `-U` utilise une prise `U.FL` standard pour laquelle les rallonges coaxiales sont plus courantes que le format miniature `IPEX-4`, avec double port USB-C et LED RGB. | [Modèle PCB](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT&tag=oneeyefpv-20)<br/>[Modèle -U](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT-N32R8-U&tag=oneeyefpv-20) |
| WS P4 Nano WiFi6 (`KIT-B`)<span class="doc-enclosure-sub">Waveshare</span> | **Hub Ethernet PoE filaire.** Réunit un port Ethernet, une radio `ESP32-C5` intégrée et un module PoE enfichable pour transporter alimentation et données sur un seul câble jusqu'à `100 m`. Voir [Ethernet PoE](../poe-ethernet/). | [Waveshare (`KIT-B`)](https://www.waveshare.com/esp32-p4-nano-wifi6-db.htm?sku=35556)<br/>[WS P4 Nano](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO-WIFI6-DB+PoE&tag=oneeyefpv-20) |

<p class="doc-table-note">Les liens Amazon sont des liens affiliés qui soutiennent le développement de l'application SlapRF.</p>

## Choisir un type d'antenne

Chaque timer `ESP32-C5` utilise une antenne unique partagée entre `5.8 GHz` et `2.4 GHz` : les passages de drones sont détectés en `5.8 GHz`, tandis que la télémétrie sans fil transite en `2.4 GHz`.

| Type d'antenne | Variante de boîtier | Environnement et tracé idéaux | Exemples de cartes et kits |
| :--- | :--- | :--- | :--- |
| Céramique intégrée<span class="doc-enclosure-sub">Faible gain</span> | `Ceramic` | Circuits indoor Tiny Whoop serrés et micro-portes où un gain faible évite la diaphonie avec les couloirs voisins dans un boîtier ultra-plat. | [WS C5 Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20) |
| Piste PCB intégrée<span class="doc-enclosure-sub">Gain faible à modéré</span> | `PCB-ANT` | Gymnases, portes d'entraînement de jardin et tracés compacts (`20 à 30 m` du Hub) sans aucun câble coaxial à clipser. | [WS C5 Mini Kit](https://www.amazon.com/s?k=Waveshare+ESP32-C5-MINI-KIT&tag=oneeyefpv-20)<br/>[WS C5 Pico](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico&tag=oneeyefpv-20)<br/>[WS C5 WiFi6 Kit](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT&tag=oneeyefpv-20) |
| Autocollante FPC interne<span class="doc-enclosure-sub">Gain modéré</span> | `FPC-ANT` | Polyvalente en salle et sur terrains de club extérieurs de taille moyenne. Protège l'antenne bi-bande adhésive à l'intérieur du boîtier contre les coups d'hélices. | [XIAO C5](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20)<br/>[WS C5 Mini Kit (-U)](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20)<br/>[WS C5 Pico (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico-U&tag=oneeyefpv-20)<br/>[WS C5 WiFi6 Kit (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT-N32R8-U&tag=oneeyefpv-20)<br/>[Antenne FPC IPEX-1](https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&tag=oneeyefpv-20) |
| Fouet SMA externe<span class="doc-enclosure-sub">Gain supérieur</span> | `SMA-ANT` | Grands terrains extérieurs où les Spokes sont placés à `30 à 100+ m` du Hub, ou lorsque la table des pilotes est éloignée de la porte départ / arrivée. | [XIAO C5](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20)<br/>[WS C5 Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20)<br/>[Kit fouet SMA U.FL](https://www.amazon.com/s?k=2.4GHz+5.8GHz+dual+band+SMA+antenna+U.FL+IPEX+pigtail&tag=oneeyefpv-20)<br/>[Kit fouet SMA IPEX-4](https://www.amazon.com/s?k=2.4GHz+5.8GHz+dual+band+SMA+antenna+MHF4+IPEX4+pigtail&tag=oneeyefpv-20) |

## Compromis entre piste indoor et terrain outdoor

### Salles indoor et portes rapprochées

En salle, les portes sont souvent espacées de `2 à 5 m`, les murs et charpentes métalliques réfléchissent les signaux vidéo `5.8 GHz`, et la table des pilotes se trouve généralement à `5 à 20 m` de chaque timer.

- **Éviter les déclenchements sur couloir voisin** : Une antenne à gain élevé capte les lobes latéraux lorsqu'un drone franchit un couloir adjacent ou une porte partielle proche, ce qui relève le plancher RSSI et risque de créer de faux passages. Les cartes à **antenne céramique intégrée** ([WS C5 Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20)) ou à **piste PCB intégrée** ([WS C5 Mini Kit](https://www.amazon.com/s?k=Waveshare+ESP32-C5-MINI-KIT&tag=oneeyefpv-20), [WS C5 Pico](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico&tag=oneeyefpv-20), [WS C5 WiFi6 Kit](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT&tag=oneeyefpv-20)) concentrent la détection sur l'ouverture de la porte.
- **Boîtiers plats sans coaxial** : Les antennes céramique et PCB intégrées n'ont aucun connecteur coaxial susceptible de se déclipser lors d'un crash et tiennent dans les coques plates `Ceramic` et `PCB-ANT`.
- **Blindage latéral directionnel en option** : Sur les tracés indoor très serrés sujets aux échos muraux, placez un timer compact `WS C5 Zero`, `XIAO ESP32-C5` ou `WS C5 Mini Kit` dans le [Boîtier blindé FSS 5.8 GHz](../fss-shield-box/) DIY pour gagner `+8.5 dB` d'isolation entre la porte et la salle sans couper les liaisons `2.4 GHz` Wi-Fi, Bluetooth ou OSD ExpressLRS.

### Terrains extérieurs et longues distances au Hub

Sur les grands circuits extérieurs, les portes sont espacées de `30 à 100+ m` sur l'herbe, et la direction de course place souvent le Hub `H1` ou la zone pilotes loin de la porte départ / arrivée.

- **Compenser l'absorption du sol en `2.4 GHz`** : L'herbe humide et la terre absorbent fortement la télémétrie sans fil `2.4 GHz` lorsqu'une petite antenne imprimée repose à plat au ras du sol.
- **FPC interne ou fouet SMA vertical** : Pour l'entraînement au jardin ou un terrain de taille moyenne, une **antenne autocollante FPC interne** (`FPC-ANT`) offre une ouverture équilibrée en `2.4 / 5 GHz` tout en restant protégée dans le boîtier. Sur les grands terrains ou avec une régie éloignée, un **fouet `SMA` bi-bande externe** (`SMA-ANT`) surélève l'élément rayonnant à la verticale au-dessus de l'herbe pour maximiser la marge de liaison `2.4 GHz` entre le Hub et les Spokes.

> [!TIP]
> Vous pouvez panacher les cartes et les types d'antennes sur un même circuit. Monter un fouet **`SMA-ANT`** sur le Hub `H1` (à la table des pilotes ou sur la porte départ / arrivée) améliore la réception `2.4 GHz` de tous les Spokes sans fil du terrain, même si vos portes partielles (`T1`-`T6`) utilisent des boîtiers compacts `FPC-ANT`, `PCB-ANT` ou `Ceramic`.

## Tailles de connecteurs coaxiaux pour antennes FPC et SMA

Avant de commander une rallonge coaxiale d'embase `SMA` bi-bande (`2.4 / 5.8 GHz`, coaxial `RG1.13` de `5 à 8 cm`) ou une antenne autocollante FPC de rechange, vérifiez le diamètre du connecteur de votre carte :

| Standard de connecteur | Diamètre de bague | Cartes correspondantes | Exemples d'antennes |
| :--- | :--- | :--- | :--- |
| `U.FL` / `IPEX-1` (`MHF1`) | `2.0 mm` | [XIAO C5](https://www.amazon.com/s?k=Seeed+Studio+XIAO+ESP32C5&tag=oneeyefpv-20)<br/>[WS C5 Zero](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Zero&tag=oneeyefpv-20)<br/>[WS C5 WiFi6 Kit (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-WIFI6-KIT-N32R8-U&tag=oneeyefpv-20) | [FPC IPEX-1](https://www.amazon.com/s?k=2.4GHz+5.8GHz+IPEX+MHF1+U.FL+FPC+internal+antenna&tag=oneeyefpv-20)<br/>[Fouet SMA U.FL](https://www.amazon.com/s?k=2.4GHz+5.8GHz+dual+band+SMA+antenna+U.FL+IPEX+pigtail&tag=oneeyefpv-20) |
| `IPEX-4` (`MHF4`) | `1.5 mm` | [WS P4 Nano WiFi6](https://www.amazon.com/s?k=Waveshare+ESP32-P4-NANO-WIFI6-DB&tag=oneeyefpv-20)<br/>[WS C5 Mini Kit (-U)](https://www.amazon.com/dp/B0HG9WQGRP?tag=oneeyefpv-20)<br/>[WS C5 Pico (-U)](https://www.amazon.com/s?k=Waveshare+ESP32-C5-Pico-U&tag=oneeyefpv-20) | [FPC IPEX-4](https://www.amazon.com/s?k=2.4GHz+5.8GHz+MHF4+IPEX4+FPC+internal+antenna&tag=oneeyefpv-20)<br/>[Fouet SMA IPEX-4](https://www.amazon.com/s?k=2.4GHz+5.8GHz+dual+band+SMA+antenna+MHF4+IPEX4+pigtail&tag=oneeyefpv-20) |

> [!IMPORTANT]
> Achetez toujours des antennes et rallonges **bi-bande `2.4 / 5.8 GHz`** (Wi-Fi 6). Une antenne monobande `2.4 GHz` atténue fortement les passages de drones en `5.8 GHz`, et une antenne vidéo FPV `5.8 GHz` affaiblit la télémétrie sans fil `2.4 GHz`.
