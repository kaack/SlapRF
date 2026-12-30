---
title: Gestion des tours, passages et coupures
linkTitle: Gestion des tours et coupures
weight: 5
audience: [pilots, practice_directors, race_directors]
---

SlapRF conserve les passages bruts de porte comme source de vérité et calcule les tours dynamiquement. Chaque modification de passage, tour annulé ou coupure d'arrêt au stand recalcule immédiatement les partiels et le classement sans effacer la télémétrie RSSI enregistrée.

{{< themed-image light="images/lap-management-rssi.png" dark="images/lap-management-rssi-dark.png" alt="Trois cas d'édition de courbe RSSI : ignorer un faux déclenchement RF, annuler un tour avec porte manquée et insérer une coupure de changement de batterie" >}}

## Choisir la bonne correction

| Événement de vol | Action d'édition | Effet sur les tours voisins et les statistiques |
| :--- | :--- | :--- |
| **1. Faux déclenchement RF (tour trop court)** | Ignorer ou supprimer le **passage** parasite. | Ignore le faux passage à mi-tour et fusionne les deux segments dans le vrai temps au tour (`4.00s + 10.00s -> 14.00s`). |
| **2. Porte manquée sur un vrai tour** | **Entraînement / Qualif. meilleur tour** : annuler le tour.<br>**Départ groupé / Qualif. tours consécutifs** : invalider le passage. | L'annulation conserve les deux passages limites afin que les tours voisins restent exacts (et interrompt toute série consécutive). L'invalidation du passage fusionne `L2 + L3` en un seul tour plus long (`23.00s`). |
| **3. Atterrissage / Changement de batterie** | Insérer une **`Coupure`** (automatique via **`Temps max du tour`** ou manuelle sur la courbe RSSI). | Clôture le relais précédent au dernier passage de porte, écarte le temps passé au stand et traite le passage suivant après redécollage comme un nouveau départ. |

## Entraînement

Ouvrez **Entraînement -> Révision** pour modifier les tours du pilote sélectionné :

- **Annuler ou restaurer un tour** : cliquez sur **Annuler le tour** sur une ligne pour retirer un tour avec porte manquée du meilleur temps et de la moyenne tout en gardant les tours voisins intacts. Cliquez sur **Restaurer le tour** pour rétablir.
- **Modifier les passages sur le graphique RSSI** : cliquez sur **RSSI** sur une ligne puis sur l'icône **Cadenas** pour déverrouiller l'édition. Cliquez sur **`×`** pour supprimer un pic parasite, faites glisser un marqueur sur un sommet ou cliquez sur **`+`** pour ajouter un passage manqué.
- **Ajouter ou supprimer une coupure** : cliquez sur **RSSI** sur un tour long puis sur **Coupure** dans l'en-tête de la fenêtre, ou définissez **Temps max du tour** dans **Entraînement -> Piste** pour découper automatiquement les arrêts batterie. Cliquez sur supprimer sur une ligne `Coupure` dans **Révision** pour réunir les deux relais.

## Courses

Modifiez les tours dans **Course -> Contrôle** pendant une manche ou dans **Course -> Révision** après une manche (si une manche est **Confirmée**, rebasculez d'abord son sélecteur sur **Révision**) :

- **Cliquer sur une pastille de tour** : cliquez sur n'importe quelle pastille de tour sur la ligne d'un pilote pour basculer son état. En qualification au **meilleur tour unique**, cela annule uniquement ce tour ; en qualification sur **tours consécutifs** et en course à **départ groupé**, cela fusionne le passage avec le tour suivant.
- **Modifier le graphique RSSI** : cliquez sur l'icône de signal à côté du pseudo d'un pilote dans la **Révision de manche** pour ignorer ou supprimer un faux pic RF, déplacer un marqueur sur le sommet ou cliquer sur **`+`** pour ajouter un passage manqué, puis cliquez sur **Enregistrer**.
- **Définir le statut d'un pilote** : ouvrez le menu commissaire sur la ligne d'un pilote pour appliquer `DNF`, `DNS`, `DQ` ou une pénalité de temps, puis passez la manche sur **Confirmée**.
