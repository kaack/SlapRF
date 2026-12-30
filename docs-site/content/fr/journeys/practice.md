---
title: Entraînement solo et en club
weight: 1
audience: [pilots, practice_directors]
---

Configurez une session d'entraînement à une porte, volez immédiatement avec le détecteur IA intégré ou les seuils DSP classiques, et écoutez les annonces vocales de vos tours.

## Prérequis

Installez [SlapRF App](../../getting-started/installation) sur votre téléphone, tablette ou ordinateur et préparez un [timer Hub](../../hardware/flashing) flashé.

## Configuration de l'entraînement

{{% steps %}}

### Sélectionner et connecter le Hub

Ouvrez **Réseau** et choisissez votre mode de connexion dans le menu **Système de chronométrage** :
- **SlapRF (Bluetooth)** : alimentez votre Hub à la porte Départ / Arrivée, appuyez sur **Appairer un appareil** ou **Connecter**, puis sélectionnez votre Hub.
- **SlapRF (Wi-Fi)** : alimentez votre Hub à la porte Départ / Arrivée, rejoignez son point d'accès Wi-Fi ou votre routeur `2.4 GHz` partagé, puis appuyez sur **Connecter** ou **Découvrir**.
- **SlapRF (USB)** : branchez votre Hub à votre téléphone ou ordinateur en USB-C et appuyez sur **Connecter USB**.

Vérifiez que la pastille du timer connecté affiche un voyant vert en direct.

### Ajouter les pilotes

Ouvrez **Pilotes** et saisissez le pseudo de chaque pilote, une prononciation phonétique facultative pour les annonces vocales et son canal `5.8 GHz` par défaut.

### Configurer la piste et le détecteur de passage

Ouvrez **Entraînement**, sélectionnez ou créez une session d'entraînement et ouvrez son onglet **Piste** :
- Vérifiez que votre timer de porte actif figure sur la ligne de piste avec le drapeau à damier Départ / Arrivée sélectionné.
- Choisissez **IA** ou **DSP** dans la carte **Détecteur de passage**. **IA** utilise le modèle intégré `SlapRF Base` sans réglage de seuils. **DSP** utilise des seuils classiques d'entrée et de sortie en dBm.
- Ajustez les **Règles de chronométrage** si nécessaire. Chaque session d'entraînement enregistre son tracé et ses règles indépendamment.

### Commencer à voler

Ouvrez **Pilotes** dans votre session d'**Entraînement** pour attribuer les canaux actifs, appuyez sur **Démarrer** et décollez :
- **En mode IA** : armez votre drone et franchissez la porte Départ / Arrivée. `SlapRF Base` détecte les passages immédiatement sans calibrage. Vous pourrez affiner ou entraîner vos propres modèles plus tard dans [Détection IA et entraînement](../ai-crossing-detection).
- **En mode DSP** : effectuez 2 à 3 passages propres dans la porte. Les portes démarrent à `-58 dBm` en entrée et `-68 dBm` en sortie, et restent fixes tant que vous ne les modifiez pas. Ouvrez l'onglet **Signaux** pour déplacer les curseurs **Entrée** et **Sortie** ou appuyez sur **Calibrer** pour un ajustement en un clic sur vos derniers passages.

{{% /steps %}}

## Réglage des seuils DSP

En mode **DSP**, les portes démarrent à `-58 dBm` en entrée et `-68 dBm` en sortie sans jamais dériver toutes seules. Pour régler une porte après quelques passages, ouvrez **Signaux**, sélectionnez la pastille de votre timer et faites glisser les curseurs **Entrée** et **Sortie**, appuyez sur **Calibrer** ou ouvrez **Réglage fin** :

| Paramètre | Guide de réglage |
| :--- | :--- |
| Sensibilité RF 5.8 GHz (`0%`-`100%`) | Gain matériel de réception VTX `5.8 GHz` (`±20 dB`, `50%` par défaut ; liaison `2.4 GHz` non affectée). Baissez vers **`Indoor Whoop` (`0%`)** en intérieur pour réduire les réflexions murs/plafond et la diaphonie des couloirs voisins, ou montez vers **`Open Field` (`100%`)** sur de larges portes extérieures. |
| Seuil d'entrée (`dBm`) | Niveau de signal qui ouvre un passage. Remontez-le vers `0 dBm` si les couloirs voisins déclenchent de faux tours, ou abaissez-le si des passages rapides sont manqués. |
| Seuil de sortie (`dBm`) | Niveau de signal qui referme la fenêtre de passage. Gardez-le `6` à `12 dBm` sous le seuil d'entrée pour éviter les doubles déclenchements. |
| Temps min du tour (`s`) | Durée minimale en secondes entre deux tours valides consécutifs pour un même pilote. |

Tout timer doté de réglages personnalisés affiche un indicateur bleu ciel dans **Signaux** et **Piste**. Appuyez sur **Effacer le calibrage** dans **Signaux** à tout moment pour rétablir les valeurs par défaut.

## Annonces audio

Activez **Bip au passage** dans l'onglet **Piste** de votre session pour entendre un signal sonore immédiat à chaque passage détecté. Ouvrez **Réglages -> Annonceur** pour choisir la voix hors ligne, le volume et le style d'annonces.

## Vérifier les tours et les arrêts batterie

Ouvrez **Révision** dans votre session d'**Entraînement** pour annuler les tours avec porte manquée, corriger de faux déclenchements sur la trace de signal ou découper les changements de batterie avec une **Coupure**. Consultez [Gestion des tours et coupures](../managing-laps) pour plus de détails.
