---
title: Effectuer votre propre vérification
description: "Guide étape par étape pour installer GateCam sur un smartphone Android avec trépied afin de mesurer la précision 5.8 GHz de SlapRF à 120 ou 240 FPS."
weight: 5
---

Utilisez **GateCam** dans l'application Android SlapRF pour mesurer votre propre installation de porte avec une vidéo haute vitesse à `120 FPS` ou `240 FPS`.

## Matériel requis

- **Smartphone Android** : Un téléphone Android capable d'enregistrer en `120 FPS` ou `240 FPS`, avec l'[application Android SlapRF](../../getting-started/installation) installée. La plupart des téléphones dotés d'un mode **Ralenti** dans l'appareil photo prennent en charge `120 FPS` ou `240 FPS`.
- **Trépied et support horizontal** : Maintient la caméra parfaitement fixe afin que la soustraction d'arrière-plan isole uniquement le drone en mouvement.
- **Timer connecté en USB** : Un timer SlapRF flashé avec le [firmware USB](../../hardware/flashing) et un câble USB-C assez long pour relier le centre de la porte au trépied. L'USB supprime le délai de transmission sans fil afin que l'écart de passage reflète uniquement la géométrie d'antenne.
- **Un drone FPV** : Un seul quad émettant sur un canal `5.8 GHz` configuré.

## Installation étape par étape

{{% steps %}}

### Placer le timer et positionner le trépied

1. Posez votre timer SlapRF au sol, centré directement sous l'ouverture de la porte départ / arrivée.
2. Fixez votre téléphone Android à l'horizontale sur un trépied rigide à `1-4 m` sur le côté de la porte, orienté à `90°` de profil face aux deux montants verticaux afin que le montant proche s'aligne exactement sur le montant opposé en un seul plan vertical.
3. Branchez le câble USB-C du timer au téléphone, ouvrez **Réseau** dans SlapRF, sélectionnez **SlapRF (USB)** et appuyez sur **Connecter USB**.

### Activer GateCam

Ouvrez **Réglages** (**Plus -> Réglages** sur smartphone), descendez jusqu'à la section **GateCam**, activez **Vérification optique GateCam**, puis appuyez sur **Ouvrir GateCam**.

### Aligner et verrouiller la ligne de porte

Dans l'onglet **Live** de GateCam :
- Faites glisser les deux extrémités jaunes jusqu'à ce que la ligne de porte jaune descende droit le long du montant aligné de la porte départ / arrivée.
- Appuyez sur **Flip** si nécessaire afin que la flèche jaune pointe dans le sens de passage du drone.
- Choisissez un préréglage manuel de **Focus** adapté à la distance du trépied (**`1m`** pour les portes Tiny Whoop en intérieur, **`3m`** pour les portes standard ou **`∞`** en grand espace extérieur) afin d'éviter tout pompage d'autofocus pendant un passage.
- Sélectionnez **`240`** (ou **`120`**) sous **FPS**, puis appuyez sur **Lock** pour figer la ligne de porte.

### Voler des tours consécutifs

Ouvrez **Entraînement**, attribuez le canal `5.8 GHz` de votre pilote, appuyez sur **Démarrer** et enchaînez `5-15` tours consécutifs avec un seul drone sans déplacer le trépied. À chaque passage départ / arrivée enregistré par SlapRF, GateCam décode la rafale vidéo haute vitesse correspondante et calcule automatiquement l'instant exact du franchissement visuel à la sous-image près.

### Vérifier les passages et exporter

1. Revenez dans **GateCam** et ouvrez l'onglet **Review**. Utilisez **`<`**, **`Play`** et **`>`** pour parcourir chaque passage et inspecter la trajectoire verte du drone, le point jaune de passage spatial **`RF`** et la courbe RSSI `5.8 GHz`.
2. Si un faible éclairage affiche **REVIEW** sur un passage, déplacez le curseur temporel jusqu'à l'image où le drone franchit la ligne jaune et appuyez sur **Pin**, ou appuyez sur **Exclude** pour écarter un passage interrompu.
3. Ouvrez l'onglet **Accuracy** pour consulter l'écart moyen de tour (**Mean Lap Delta**) et la gigue de porte (**Gate Jitter**) sur la session, ou appuyez sur **Export ZIP** pour enregistrer une archive `.zip` autonome que vous pourrez rouvrir à tout moment dans l'[Inspecteur GateCam](../gatecam-inspector/) via **Inspect Local .zip**.

{{% /steps %}}
