---
title: Diriger des événements en tant que directeur
weight: 11
audience: [race_directors, practice_directors]
---

Les directeurs de course et d'entraînement peuvent gérer toute une session depuis la ligne de vol tout en continuant à voler leurs propres packs et manches avec la même radio.

## Attribuer le rôle de directeur

Dans l'application SlapRF, vous attribuez le rôle **Directeur** par course ou par session d'entraînement. Vous pouvez activer un seul directeur ou plusieurs codirecteurs sur le même événement.

1. Ouvrez **Pilotes**, **Entraînement -> Pilotes** ou **Courses -> Pilotes** dans l'application SlapRF.
2. Cliquez sur l'icône **SlapRF Link** sur la ligne du pilote.
3. Sélectionnez l'onglet **Rôles**.
4. Activez **Directeur** pour chaque course ou session d'entraînement que ce pilote doit diriger, puis cliquez sur **Enregistrer**.

Si le pilote a déjà **SlapRF Link** ouvert sur sa radio, son rôle se met à jour automatiquement via le Wi-Fi local.

## Ouvrir ou changer d'événement sur la radio

Les pilotes standard rejoignent la session actuellement active sur la piste. Les pilotes ayant le rôle **Directeur** disposent d'un sélecteur d'événements sur la radio pour ouvrir, inspecter ou démarrer n'importe quelle session :

1. Sélectionnez une course ou une session d'entraînement dans la liste **Sélectionner un événement** pour consulter son statut, son format et le nombre de pilotes.
2. Sélectionnez **Ouvrir** pour entrer dans cet événement en **Vue Directeur**.
3. Ouvrez **Lancer** pour démarrer, mettre en pause ou reprendre la session. Si un autre événement est déjà actif sur la piste, confirmez l'invite pour le mettre en pause d'abord.
4. Pour passer ensuite à une autre course ou session d'entraînement, appuyez sur **RTN** ou touchez la flèche retour depuis le menu principal pour revenir à **Sélectionner un événement**.

## Basculer entre la vue Directeur et la vue Pilote

Lorsque vous volez dans la course ou la session d'entraînement que vous dirigez, vous pouvez basculer à tout moment entre la **Vue Directeur** et la **Vue Pilote** depuis le menu principal :

{{< themed-image light="/images/slaprf-link-director-role-switch.gif" dark="/images/slaprf-link-director-role-switch-dark.gif" alt="Bascule entre la vue Directeur et la vue Pilote sur les radios EdgeTX couleur" >}}

- **Vue Directeur (`DIR`)** : ajustez les règles de piste, enregistrez la présence des pilotes, lancez les manches et examinez les passages RSSI `5.8 GHz`.
- **Vue Pilote (`PILOT`)** : ouvrez **My Race** ou **My Practice** pour voir votre manche et votre canal attribués, envoyer votre canal VTX à votre drone, vous marquer **Prêt**, rejoindre la file de vol et consulter vos partiels personnels.

### Radios couleur

Utilisez le sélecteur **`DIR | PILOT`** dans la barre d'en-tête du menu principal. Touchez directement **`PILOT`** sur les radios tactiles, ou faites tourner la molette jusqu'à **`DIR | PILOT`** et appuyez sur **ENTER** pour changer de vue. Sélectionnez **`DIR`** au même endroit pour revenir en **Vue Directeur**.

### Radios monochromes

Les radios monochromes proposent la même bascule **`DIR`** et **`PILOT`** dans les deux styles de menu :

- **Menu carrousel** : faites tourner la molette jusqu'au badge **`DIR`** ou **`PILOT`** en haut à droite de la barre d'en-tête et appuyez sur **ENTER**. Tournez la molette pour inverser le badge, puis appuyez sur **ENTER** pour changer de vue.
- **Menu liste** : sélectionnez la ligne **Vue actuelle** en haut du menu principal, tournez la molette pour basculer entre **`DIR`** et **`PILOT`**, puis appuyez sur **ENTER**.

{{< themed-image light="/images/slaprf-link-director-mono-switch.png" dark="/images/slaprf-link-director-mono-switch-dark.png" alt="Bascule entre la vue Directeur et la vue Pilote sur les radios EdgeTX monochromes" >}}

> [!TIP]
> Les [interrupteurs directeur](../director-switches/) configurés restent actifs lorsque vous êtes en **Vue Pilote**. Vous pouvez déclencher **Démarrer / Arrêter la manche** directement depuis votre écran **My Race** sur les plots de départ, et **Arrêt d'urgence** fonctionne depuis n'importe quel écran de course.

## Outils directeur sur la ligne de vol

| Écran | Ce que vous pouvez faire |
| :--- | :--- |
| **Piste** | Régler le temps de tour minimum et vérifier l'état des chronos de porte. |
| **Pilotes** | Pointer l'arrivée ou le départ des pilotes et attribuer les canaux vidéo. |
| **File** | Gérer la file de vol des pilotes pendant les phases de qualification ouverte. |
| **Lancer** | Alerter les pilotes placés, envoyer les canaux VTX, démarrer ou mettre en pause le chrono et valider les arrivées de manche. |
| **Programme** | Parcourir les manches terminées, en cours et à venir dans le tableau. |
| **Révision** | Déverrouiller des manches ou ouvrir les tours d'entraînement récents dans l'**éditeur de passages RSSI** pour ajouter, déplacer ou ignorer des passages de porte. |
| **Classement** | Consulter le classement de course en direct ou le tableau des meilleurs tours en entraînement. |
| **Signaux** | Surveiller en direct les barres RSSI `5.8 GHz` et les courbes par canal des pilotes actifs. |

## Alerter les pilotes depuis l'application SlapRF

Depuis l'ordinateur de chronométrage, ouvrez la page de configuration **Pilot Link** dans l'application principale SlapRF pour envoyer une alerte vibrante ou un message à un pilote, ou diffuser un message à toutes les radios et tous les téléphones en ligne. Voir [Réglages et Pilot Link](../pilot-link-settings/#la-page-de-configuration-pilot-link).
