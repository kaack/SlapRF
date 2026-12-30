---
title: Gérer un événement comme directeur
linkTitle: Gérer un événement comme directeur
description: Attribuez le rôle de directeur, ouvrez des sessions depuis la ligne de vol et basculez entre la vue directeur et la vue pilote.
weight: 9
---

Les directeurs de course et d'entraînement peuvent gérer toute une session depuis la ligne de vol tout en volant leurs propres packs et manches avec la même radio.

## Attribuer le rôle de Directeur

Dans l'app SlapRF, le rôle de **Directeur** s'attribue par course ou par session d'entraînement. Vous pouvez désigner un seul directeur ou plusieurs codirecteurs sur un même événement.

1. Ouvrez **Pilotes**, **Entraînement -> Pilotes** ou **Courses -> Pilotes** dans l'app SlapRF.
2. Cliquez sur l'icône **SlapRF Link** sur la ligne du pilote.
3. Sélectionnez l'onglet **Rôles**.
4. Activez **Directeur** pour chaque course ou session d'entraînement que ce pilote dirigera, puis cliquez sur **Enregistrer**.

Si le pilote a déjà **SlapRF Link** ouvert sur sa radio, son rôle se met à jour automatiquement via le Wi-Fi local.

## Ouvrir ou changer d'événement sur la radio

Les pilotes standard rejoignent automatiquement la session active sur le circuit. Les pilotes disposant du rôle de **Directeur** accèdent à un sélecteur d'événements sur la radio pour ouvrir, inspecter ou démarrer n'importe quelle session :

1. Sélectionnez une course ou une session d'entraînement dans la liste `Select Event` pour vérifier son statut, son format et le nombre de pilotes.
2. Sélectionnez `Open` pour entrer dans cet événement en **vue directeur**.
3. Ouvrez `Run` pour démarrer, mettre en pause ou reprendre la session. Si un autre événement est déjà actif sur la piste, confirmez l'invite afin de mettre d'abord cet autre événement en pause.
4. Pour passer plus tard à une autre course ou session d'entraînement, appuyez sur `RTN` ou touchez le chevron de retour depuis le menu principal pour revenir à `Select Event`.

## Basculer entre la vue directeur et la vue pilote

Lorsque vous volez dans la course ou la session d'entraînement que vous dirigez, vous pouvez basculer à tout moment entre la **vue directeur** et la **vue pilote** depuis le menu principal :

{{< themed-image light="/images/slaprf-link-director-role-switch.gif" dark="/images/slaprf-link-director-role-switch-dark.gif" alt="Bascule entre la vue directeur et la vue pilote sur radios EdgeTX couleur" >}}

- **Vue directeur (`DIR`)** : Gérez les règles de piste, pointez les pilotes présents, lancez les manches et vérifiez les passages RSSI `5.8 GHz`.
- **Vue pilote (`PILOT`)** : Ouvrez `My Race` ou `My Practice` pour consulter votre manche et votre canal attribués, envoyer le canal VTX à votre drone avec `Sync VTX`, vous déclarer prêt avec `Ready`, rejoindre la file de ligne de vol et lire vos tours et partiels personnels.

### Radios couleur

Utilisez le sélecteur **`DIR | PILOT`** dans la barre supérieure du menu principal. Touchez directement **`PILOT`** sur les radios tactiles, ou montez avec la molette jusqu'à **`DIR | PILOT`** et appuyez sur `ENTER` pour changer de vue. Sélectionnez **`DIR`** au même endroit pour revenir à la **vue directeur**.

### Radios monochromes

Les radios monochromes proposent le même sélecteur **`DIR`** et **`PILOT`** dans les deux styles de menu :

- **Menu en carrousel (`Carousel`)** : Montez avec la molette jusqu'au badge **`DIR`** ou **`PILOT`** dans le coin supérieur droit de l'en-tête et appuyez sur `ENTER`. Tournez la molette pour inverser le badge, puis appuyez sur `ENTER` pour changer de vue.
- **Menu en liste (`List`)** : Sélectionnez la ligne `Current View` en haut du menu principal, tournez la molette pour basculer entre **`DIR`** et **`PILOT`**, puis appuyez sur `ENTER`.

{{< themed-image light="/images/slaprf-link-director-mono-switch.png" dark="/images/slaprf-link-director-mono-switch-dark.png" alt="Bascule entre la vue directeur et la vue pilote sur radios EdgeTX monochromes" >}}

> [!TIP]
> Les [interrupteurs radio du directeur](../director-switches/) associés restent actifs lorsque vous êtes en **vue pilote**. Vous pouvez déclencher `Start / Stop Heat` directement depuis votre écran `My Race` sur les plots de départ, et `Emergency Stop` fonctionne depuis n'importe quel écran de course.

## Outils du directeur en ligne de vol

| Écran | Ce que vous pouvez faire |
| :--- | :--- |
| **`Track`** | Ajuster le temps minimum au tour et vérifier l'état des timers de porte. |
| **`Pilots`** | Pointer les pilotes présents ou absents et attribuer les canaux vidéo. |
| **`Queue`** | Gérer la file des pilotes en ligne de vol pendant les phases de qualification ouverte. |
| **`Run`** | Alerter les pilotes placés, envoyer les canaux VTX, démarrer ou mettre en pause le chrono et confirmer l'arrivée des manches. |
| **`Schedule`** | Parcourir les manches terminées, en cours et à venir dans tout le tableau. |
| **`Review`** | Déverrouiller des manches ou ouvrir des tours d'entraînement récents dans l'**Éditeur de passages RSSI** pour ajouter, déplacer ou ignorer des passages de porte. |
| **`Standings`** | Consulter le classement de course en direct ou les meilleurs tours d'entraînement. |
| **`Signals`** | Surveiller en direct les barres RSSI `5.8 GHz` et les courbes par canal des pilotes actifs. |

## Alerter les pilotes depuis l'app SlapRF

Depuis l'ordinateur de chronométrage, ouvrez **Lien pilote** pour envoyer une alerte **Vibrer** ou un message à un seul pilote, ou pour diffuser un message à toutes les radios et tous les téléphones en ligne. Consultez [Réglages et Lien pilote](../pilot-link-settings/#page-lien-pilote).
