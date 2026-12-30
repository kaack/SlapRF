---
title: Partiels multi-portes par secteur
linkTitle: Partiels multi-portes
weight: 2
audience: [practice_directors, race_directors]
---

Une seule porte mesure le temps total au tour. En ajoutant des timers Spoke sans fil le long du tracé, chaque tour est découpé en partiels par secteur pour identifier précisément où vous gagnez ou perdez du temps.

## Fonctionnement des partiels

Lorsque des timers sont placés sur des portes successives le long du parcours, SlapRF chronomètre chaque secteur séparément avant de boucler le tour complet sur Départ / Arrivée :

| Segment de piste | Partiel enregistré |
| :--- | :--- |
| Départ / Arrivée -> Porte 2 | Secteur 1 (`S1`) |
| Porte 2 -> Porte 3 | Secteur 2 (`S2`) |
| Dernière porte -> Départ / Arrivée | Dernier secteur + temps du tour complet |

Chaque Spoke diffuse ses échantillons de signal `5.8 GHz` vers le Hub par liaison sans fil `2.4 GHz`, tandis que le Hub maintient l'horloge de tous les Spokes synchronisée.

## Configuration de la piste

{{% steps %}}

### Flasher les Spokes

Utilisez le [Flasheur de firmware](../../hardware/flashing) ou le **Flasheur** intégré à l'application pour attribuer à chaque carte Spoke un identifiant unique de `T1` à `T6` sur la même version de firmware que votre Hub. Les Spokes utilisent le même firmware universel quel que soit le mode du Hub.

### Placer les timers

En mode Bluetooth, Wi-Fi ou PoE, placez votre Hub à la porte Départ / Arrivée et vos Spokes aux portes partielles sur le circuit. En mode USB, gardez le Hub branché à votre ordinateur ou téléphone au stand, placez `T1` au Départ / Arrivée et répartissez les autres Spokes sur les portes partielles. Surélever un Hub au stand sur une table ou une caisse au-dessus de l'herbe humide améliore la portée radio.

### Définir l'ordre des portes

Ouvrez **Réseau** pour vérifier que le Hub et les Spokes allumés affichent `En ligne`. Ouvrez **Entraînement** ou **Courses**, allez dans l'onglet **Piste**, glissez vos timers actifs sur la ligne de piste dans l'ordre de vol et cliquez sur le drapeau à damier sous votre porte Départ / Arrivée. Chaque session et chaque course enregistre son propre ordre de portes indépendamment.

### Commencer à voler

Appuyez sur **Démarrer** dans votre session d'**Entraînement** :
- **En mode IA** : volez immédiatement à travers toutes les portes sans calibrage par porte. Voir [Détection IA et entraînement](../ai-crossing-detection).
- **En mode DSP** : effectuez 2 à 3 tours complets à travers chaque porte. Ouvrez **Signaux**, sélectionnez la pastille d'un timer et faites glisser ses curseurs **Entrée** et **Sortie** ou appuyez sur **Calibrer**.

{{% /steps %}}

## Lire les données de partiels

Après avoir volé un pack, ouvrez les onglets **Tours** et **Tendances** dans Entraînement pour analyser vos partiels :

| Vue | Contenu affiché |
| :--- | :--- |
| Tableau des tours | Partiels de chaque secteur côte à côte pour tous les tours, accompagnés de votre meilleur tour théorique. |
| Régularité par secteur | Graphiques de dispersion par secteur indiquant quel obstacle ou virage coûte le plus de temps sur un pack. |
| Réglage fin par porte | Sélectionnez la pastille d'un timer dans **Signaux** pour ajuster une porte étroite ou rapide sans modifier le reste du tracé. |
