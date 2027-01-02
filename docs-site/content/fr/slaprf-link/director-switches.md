---
title: Interrupteurs radio du directeur
linkTitle: Interrupteurs radio du directeur
description: Associez des interrupteurs physiques ou logiques EdgeTX pour lancer des manches et déclencher un arrêt d'urgence lunettes sur les yeux.
weight: 12
audience: [race_directors]
---

Associez des interrupteurs physiques ou des interrupteurs logiques EdgeTX sur votre radio pour lancer, annuler, terminer ou arrêter d'urgence une manche de course sans lâcher les sticks.

## Configurer les interrupteurs

1. Attribuez le [rôle de Directeur](../running-events-as-director/) à votre profil pilote et ouvrez la course dans **SlapRF Link** sur votre radio.
2. Ouvrez `Settings` (Réglages) depuis le menu du directeur de course.
3. Sélectionnez `Start / Stop Heat` (Lancer / arrêter la manche) ou `Emergency Stop` (Arrêt d'urgence) et appuyez sur `ENTER` pour modifier l'attribution.
4. Choisissez un interrupteur avec l'une des deux méthodes :
   - **Détection automatique** : Basculez un interrupteur physique ou activez un interrupteur logique. Le champ affiche en direct le nom et la position de l'interrupteur tout en restant en mode édition pour vous permettre de tester chaque position.
   - **Molette** : Tournez la molette pour choisir `OFF`, une position d'interrupteur physique ou un interrupteur logique de `L01` à `L16`.
5. Appuyez sur `ENTER` pour enregistrer, ou sur `RTN` pour annuler.

SlapRF Link enregistre vos attributions sur la carte SD de la radio. Vos interrupteurs fonctionnent dès que SlapRF Link est affiché sur l'écran de votre radio et que vous détenez le rôle de Directeur sur la course active.

## Actions des interrupteurs

| Attribution | État de la manche | Action | Actif quad armé |
| :--- | :--- | :--- | :---: |
| **`Start / Stop Heat`** | Prête au départ | Lance le compte à rebours de la manche | {{< no >}} |
| **`Start / Stop Heat`** | Compte à rebours | Annule le compte à rebours | {{< no >}} |
| **`Start / Stop Heat`** | En cours | Termine la manche | {{< no >}} |
| **`Emergency Stop`** | Tous | Interrompt la manche et demande aux pilotes de rester au plot | {{< yes >}} |

### Écrans où chaque interrupteur est actif

- **`Start / Stop Heat`** :
  - Écran `Run` en vue directeur de course
  - Écran `My Race` en vue pilote de course
- **`Emergency Stop`** :
  - Tous les écrans en vue directeur ou pilote de course, sauf `Settings`

## Types d'interrupteurs pris en charge

SlapRF Link déclenche l'action une seule fois à chaque passage vers la position associée.

- **Interrupteur momentané** : Tirez ou appuyez une fois pour déclencher, puis relâchez. Idéal pour `Start / Stop Heat`, par exemple `SH ↓`.
- **Interrupteur 2 positions** : Basculez vers la position associée pour déclencher. Revenez en arrière puis basculez à nouveau pour redéclencher.
- **Interrupteur 3 positions** : Associez la position haute, centrale ou basse. La position centrale se déclenche lors d'un passage du haut vers le centre ou du bas vers le centre.
- **Interrupteur logique** : Associez `L01` à `L16`. Se déclenche chaque fois que l'interrupteur logique passe à vrai.

## Exemple : Combinaison de deux interrupteurs pour l'arrêt d'urgence

Combinez deux interrupteurs dans EdgeTX afin d'exiger une action simultanée volontaire pour déclencher `Emergency Stop` :

1. Ouvrez `Model Setup -> Logical Switches` sur votre radio.
2. Configurez `L01` avec `Func = AND`, `V1 = SH↓` et `V2 = SF↓`.
3. Réglez éventuellement `Delay` sur `0.3` pour exiger un court maintien.
4. Ouvrez `SlapRF Link -> Race Director -> Settings -> Emergency Stop` et appuyez sur `ENTER`.
5. Tirez `SH↓` et `SF↓` ensemble jusqu'à ce que `L01` s'affiche, puis appuyez sur `ENTER` pour enregistrer.
