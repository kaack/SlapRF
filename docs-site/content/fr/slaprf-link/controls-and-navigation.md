---
title: Commandes et navigation
linkTitle: Commandes et navigation
description: Utilisez la molette de défilement, le cadre de sélection néon et la navigation de listes à deux niveaux avec ENTER et RTN.
weight: 9
audience: [pilots, race_directors, practice_directors]
---

Vous pouvez piloter tous les écrans de l'app Lua **SlapRF Link** d'une seule main avec la **molette** de votre radio et le bouton `RTN`. Sur les radios à écran tactile couleur, vous pouvez aussi toucher directement n'importe quel bouton ou ligne.

## Commandes physiques et écran tactile

| Commande | Action |
| :--- | :--- |
| **Molette (rotation)** | Déplace la sélection entre les commandes de l'écran actif ou fait défiler les lignes dans une liste ouverte. |
| **`ENTER` (appui molette)** | Active le bouton sélectionné, entre dans une liste ou un graphique sélectionné, ou valide la ligne en surbrillance. |
| **`RTN`** | Sort d'une liste, d'un graphique ou d'une fenêtre active. Depuis les commandes de premier niveau, revient à l'écran précédent. |
| **`PAGE>` / `PAGE<`** | Passe directement d'un onglet à l'autre sur les écrans multi-onglets comme la configuration de piste et le classement. |
| **Écran tactile** | Touche directement un bouton, un onglet ou une ligne sur les radios tactiles couleur, ou fait glisser une liste verticalement. |

## Lire l'indicateur de sélection

Tourner la molette déplace un indicateur visuel qui montre quelle commande réagit lorsque vous appuyez sur `ENTER` :

- **Écrans couleur** : Une **bordure néon Volt** entoure le bouton, l'onglet, le cadre de liste ou la ligne active, accompagnée d'une barre Volt sur le bord gauche des cartes sélectionnées.
- **Écrans monochromes** : Les cadres de liste de premier niveau affichent un **contour rectangulaire plein** et les boutons inférieurs actifs s'inversent. À l'intérieur d'une liste, la ligne active s'affiche sous forme de **barre pleine inversée**.

## Naviguer dans les écrans avec listes

De nombreux écrans associent une liste déroulante à des boutons d'action situés en dessous, tels que `Scan`, `Saved` et `More`. SlapRF Link sépare la navigation de la page et le défilement de la liste en deux niveaux :

{{< themed-image light="/images/slaprf-link-navigation.gif" dark="/images/slaprf-link-navigation-dark.gif" alt="Navigation à deux niveaux dans les listes et commandes sur radios EdgeTX couleur" >}}

1. **Parcourir les commandes de la page** : À l'ouverture d'un écran, la sélection est placée sur le **cadre extérieur de la liste**. Tournez la molette pour passer du cadre de liste aux boutons de l'écran.
2. **Entrer dans la liste** : Avec le cadre extérieur de la liste sélectionné, appuyez sur `ENTER`. La sélection passe sur la première ligne de la liste. Tournez la molette pour parcourir les lignes, puis appuyez sur `ENTER` sur une ligne pour la valider.
3. **Ressortir de la liste** : Appuyez une fois sur `RTN` pour quitter la liste et replacer la sélection sur le cadre extérieur. Appuyez une seconde fois sur `RTN` pour revenir à l'écran précédent.

> [!TIP]
> La barre d'état inférieure sur les écrans couleur indique votre niveau actuel : **`ENTER list to scroll`** hors d'une liste, et **`ENTER select | RTN exit list`** à l'intérieur d'une liste. Sur les radios tactiles, touchez directement n'importe quelle ligne visible pour la sélectionner d'un geste.

### Sélection des listes sur écran monochrome

Les radios monochromes comme la RadioMaster Boxer suivent le même principe : `ENTER` pour entrer dans la liste et `RTN` pour en sortir :

{{< themed-image light="/images/slaprf-link-mono-navigation.png" dark="/images/slaprf-link-mono-navigation-dark.png" alt="Sélection du cadre de liste et d'une ligne interne sur radios EdgeTX monochromes" >}}

## Graphiques et styles de menu

- **Éditeur de passages RSSI** : Sélectionnez le cadre de l'onde et appuyez sur `ENTER` pour y entrer. Tournez la molette pour parcourir la courbe RSSI `5.8 GHz` ou déplacer un marqueur de passage sélectionné, puis appuyez sur `RTN` pour revenir aux boutons de la barre d'outils.
- **Menu principal en carrousel ou en liste** : Les radios couleur et monochromes proposent toutes deux un menu à grandes icônes (`Carousel`) et un menu compact en liste (`List`). Basculez de l'un à l'autre dans `Settings -> Menu Style`.
- **Verrouillage de sécurité quad armé** : Si votre drone est armé pendant que SlapRF Link est ouvert, l'app verrouille les commandes interactives afin d'éviter tout changement de canal ou arrêt de manche accidentel en vol.
