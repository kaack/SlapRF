---
title: Boîtier blindé FSS 5.8 GHz
description: "Assemblez un boîtier de porte à 5 PCB à surface sélective en fréquence qui bloque les réflexions murales 5.8 GHz en salle tout en laissant passer le Wi-Fi, le Bluetooth et l'OSD ExpressLRS en 2.4 GHz."
weight: 7
---

Le boîtier blindé à surface sélective en fréquence (FSS) `5.8 GHz` place des œillères radio directionnelles autour de votre timer de porte. Cinq PCB identiques de `62 x 62 mm` bloquent les réflexions vidéo `5.8 GHz` parasites venant des côtés et du sol, tout en laissant entrer les passages verticaux `5.8 GHz` par le dessus ouvert et en laissant traverser les liaisons sans fil `2.4 GHz` à travers les parois.

{{< themed-image light="images/fss-shield-principle.jpg" dark="images/fss-shield-principle-dark.jpg" alt="Principe de filtrage du boîtier blindé FSS 5.8 GHz à 5 PCB" >}}

## Pourquoi ne pas utiliser de feuille métallique ?

Chaque timer `ESP32-C5` utilise un seul chemin radio partagé pour le chronométrage des tours en `5.8 GHz` et les données sans fil en `2.4 GHz`. Envelopper un timer dans une feuille d'aluminium ou de cuivre bloque bien les échos latéraux `5.8 GHz`, mais coupe aussi les paquets `2.4 GHz` du Wi-Fi, du Bluetooth, d'ESP-NOW et de l'OSD ExpressLRS Backpack.

| Configuration | `5.8 GHz` par le haut (porte) | `5.8 GHz` côtés et sol | Liaisons sans fil `2.4 GHz` |
| :--- | :--- | :--- | :--- |
| Boîtier standard seul | Passe | Passe (capte les échos muraux et les couloirs voisins) | Passe |
| Feuille métallique pleine | Passe | Bloqué | **Bloqué** (coupe Wi-Fi, BLE et OSD) |
| **Boîtier blindé FSS 5.8 GHz** | **Passe (gain de fond `+3.2 dB`)** | **Atténué (`~5 à 8 dB`)** | **Passe** |

Chaque panneau FR-4 de `62 x 62 mm` comporte `34` résonateurs à boucle de cuivre gravés et accordés sur `5.8 GHz` (`170` résonateurs sur l'ensemble des cinq panneaux). À `5.8 GHz`, les boucles entrent en résonance et réfléchissent l'énergie vidéo vers l'extérieur. À `2.4 GHz`, ces boucles sont électriquement petites et laissent passer les paquets de données avec une perte négligeable.

## Résultats mesurés en vol indoor (`~8 dB` de gain)

{{< themed-image light="images/fss-measured-passes.jpg" dark="images/fss-measured-passes-dark.jpg" alt="Passages de porte indoor mesurés sans et avec le boîtier blindé FSS à 5 PCB" >}}

Nous avons testé le boîtier assemblé à 5 PCB en salle sur des packs consécutifs avec le même timer `XIAO ESP32-C5`, la même antenne plate `FPC`, le même tracé et une sensibilité RF à `0%` (seuil d'entrée à `-76.7 dBm`) :

| Mesure | Sans boîtier FSS | Avec boîtier FSS accordé à 5 PCB | Écart mesuré |
| :--- | :--- | :--- | :--- |
| **Pic vertical dans la porte** | `-69.6 dBm` | **`-66.4 dBm`** | **`+3.2 dB` plus fort** (le fond FSS réfléchit vers le haut) |
| **Bruit de fond dans la salle** | `-81.6 dBm` | **`-86.9 dBm`** (atteint le plancher `-89 dBm`) | **`-5.3 dB` plus bas** (`~70%` de puissance d'écho bloquée) |
| **Contraste porte / salle** | `12.0 dB` (distance seule) | **`20.5 dB`** (`12.0 + 8.5 dB`) | **`+8.5 dB` (`~86%` de gain en contraste de puissance)** |
| **Atténuation directe d'un panneau (dessus fermé)** | `-66.4 dBm` (dessus ouvert) | **`-73.7 dBm`** (6e panneau posé dessus) | **`-7.3 dB` d'atténuation** (`~81%` de puissance `5.8 GHz` bloquée) |
| **Pire écho mural hors porte** | `-69.4 dBm` (faux déclenchement au-dessus du seuil) | **Reste sous le seuil d'entrée `-76.7 dBm`** | **`0` faux déclenchement** sur `12` tours indoor consécutifs |

Pourquoi un boîtier ouvert de `62 mm` mesure-t-il `5 à 8 dB` d'atténuation au lieu des chiffres théoriques d'une paroi infinie simulée ? Sur un boîtier compact ouvert par le haut, les ondes `5.8 GHz` diffractent légèrement sur le rebord supérieur et se réfléchissent sur le plafond. Malgré cela, combiner `-5.3 dB` de réjection latérale et `+3.2 dB` de réflexion verticale par le fond ajoute **`+8.5 dB`** (`~7x` de séparation en puissance) à l'atténuation naturelle liée à la distance. Les courbes indoor bruitées deviennent des passages nets à pic unique, tandis que la télémétrie Wi-Fi `100 Hz` et l'OSD des lunettes ExpressLRS fonctionnent sans coupure.

## Modèle 3D interactif et téléchargements

Faites glisser pour pivoter le boîtier à 5 PCB, basculez entre **Assemblé**, **Éclaté** et **Plateau d'impression**, ou cliquez sur **Châssis 3D**, **5 PCB FSS** et **Timer** pour inspecter l'intérieur en vue transparente. Utilisez les boutons en bas à droite pour télécharger le châssis imprimable en 3D (`.3mf`) et l'archive de fabrication des PCB (`Gerber .zip`) :

{{< case-viewer title="Boîtier blindé FSS 5.8 GHz à 5 PCB" model="models/slaprf-fss-pcb-frame.3mf" gerber="models/jlcpcb-slaprf-fss-5g8-panel.zip" >}}

## Matériel nécessaire

| Élément | Quantité | Notes et paramètres |
| :--- | :--- | :--- |
| **Lot de 5 PCB FSS** | `1` lot (`5` cartes identiques de `62 x 62 mm`) | Importez [`jlcpcb-slaprf-fss-5g8-panel.zip`](/docs/models/jlcpcb-slaprf-fss-5g8-panel.zip) chez JLCPCB ou tout fabricant de PCB : `2 couches`, épaisseur FR-4 `1.6 mm`, cuivre `1 oz`, finition `HASL`, `Qté = 5`. Un lot promotionnel standard de 5 cartes suffit pour assembler un boîtier complet (`1` fond + `4` parois). |
| **Châssis imprimé en 3D** | `1` plateau (`9` pièces, `~22 g`) | Imprimez [`slaprf-fss-pcb-frame.3mf`](/docs/models/slaprf-fss-pcb-frame.3mf) en `PLA` ou `PETG` avec une hauteur de couche de `0.20 mm`, `15%` de remplissage et **sans supports**. Comprend `1` base plate (`USB`), `4` coins inférieurs (`B`) et `4` coins supérieurs (`T`). |
| **Velcro double-face** | `1` bande courte (`~20 x 30 mm`) | Maintient à plat un timer **WS C5 Zero**, **XIAO ESP32-C5** ou **WS C5 Mini Kit** dans son boîtier sur la base plate (les cartes plus longues `WS C5 Pico` et `WS C5 WiFi6 Kit` ne rentrent pas dans l'espace de `62 x 62 mm`). |

## Étapes de montage

{{< themed-image light="images/fss-shield-assembly-steps.jpg" dark="images/fss-shield-assembly-steps-dark.jpg" alt="Montage en 3 étapes du boîtier blindé FSS 5.8 GHz à 5 PCB" >}}

Chaque pièce imprimée comporte un repère gravé (`USB` sur la base plate, `B` sous les quatre coins inférieurs et `T` sur le dessus des quatre coins supérieurs). Aucune vis, colle ni outil n'est nécessaire :

1. **Imprimez le châssis** : Imprimez `slaprf-fss-pcb-frame.3mf` en `PLA` ou `PETG` sans supports. Les neuf pièces sont déjà orientées à plat sur le plateau.
2. **Verrouillez le fond dans les coins `B`** : Posez la base plate imprimée (repère `USB` vers le haut) directement sur un PCB FSS (PCB de fond n°1) en alignant leurs encoches `USB`. Glissez horizontalement les quatre coins inférieurs **`B`** sur les quatre angles jusqu'à ce que les nervures de friction maintiennent l'ensemble.
3. **Fixez le timer à plat au fond** : Collez votre timer dans son boîtier avec son antenne bien à plat au centre de la base avec du Velcro double-face. Faites sortir le câble d'alimentation `USB-C` par l'encoche inférieure `USB`.
4. **Insérez les quatre PCB latéraux encoche vers le haut** : Glissez les quatre PCB FSS restants dans les fentes verticales des coins **`B`** en orientant **les quatre encoches vers le haut**, sur le bord supérieur.
5. **Clipsez les coins supérieurs `T`** : Enfoncez les quatre coins supérieurs **`T`** sur les angles du haut pour solidariser les quatre parois en un cube rigide.

## Règles de placement essentielles

Les essais en vol indoor montrent que deux détails d'installation font l'essentiel de l'atténuation réelle :

- **Gardez le timer et l'antenne à plat sur le fond** : Ne dressez pas d'antenne verticalement vers l'ouverture supérieure. Fixer le timer et l'antenne à plat sur la base maintient l'antenne à l'ombre des quatre parois FSS de `62 mm` et permet au PCB de fond de réfléchir le gain (`+3.2 dB`) droit vers la porte.
- **Orientez les quatre parois latérales encoche vers le haut** : Chaque panneau de `62 x 62 mm` possède une encoche de `13.4 x 8.2 mm` afin que les cinq panneaux partagent un seul dessin de PCB identique. Seul le fond utilise cette encoche pour faire passer le câble `USB-C` sous la paroi avant. Insérer les quatre parois verticales avec l'encoche en haut supprime toute ouverture basse au niveau de l'antenne.
- **Laissez la batterie externe hors du boîtier** : Posez votre batterie externe USB au sol à l'extérieur du boîtier FSS pour que ses cellules métalliques ne se trouvent ni au-dessus ni à côté de l'antenne du timer.

## Référence

La géométrie du résonateur en boucle carrée convolutée à quatre branches est adaptée de travaux sur les surfaces sélectives en fréquence sur substrat FR-4 de `1.6 mm` (voir T.Y. Hong et al., *"Study of 5.8 GHz Band-Stop Frequency Selective Surface (FSS)"*, *International Journal of Integrated Engineering*, Vol. 11, No. 4, pp. 244-251, 2019, [DOI: 10.30880/ijie.2019.11.04.028](https://doi.org/10.30880/ijie.2019.11.04.028)).
