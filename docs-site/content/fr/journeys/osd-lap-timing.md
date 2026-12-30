---
title: Chronométrage des tours sur OSD
weight: 8
audience: [pilots, practice_directors, race_directors]
---

SlapRF envoie en direct les temps au tour et le compte à rebours de départ depuis votre timer vers l'OSD de vos lunettes via ExpressLRS Backpack.

## Prérequis

| Appareil | Version minimale | Recommandée | Notes |
| :--- | :--- | :--- | :--- |
| **Goggles Backpack** | `v1.4.0` | `v1.5.9+` | Les lunettes HDZero Goggles sont livrées sans firmware Backpack installé. Flashez-le une fois avant de l'activer. |

Les annonces OSD fonctionnent sur les lunettes compatibles avec l'OSD ExpressLRS Backpack et ont été validées sur les lunettes HDZero Goggles.

## Affichage dans l'OSD du pilote

Les messages s'affichent centrés sur la ligne supérieure de l'écran des lunettes afin de laisser le centre de votre champ de vision dégagé.

| Événement | Message OSD | Durée |
| :--- | :--- | :--- |
| Fenêtre de départ aléatoire | `IN LESS THAN 5` | Jusqu'à la sirène de départ |
| Compte à rebours fixe | `READY 3` -> `READY 2` -> `READY 1` | `1.0 s` par palier |
| Sirène de départ | `*** GO! ***` | `1.8 s` |
| Premier passage de porte (entraînement) | `CROSSING` | `4.0 s` |
| Holeshot | `HS  2.14` | `3.0 s` |
| Passage d'un tour | `L1  12.34` | `4.5 s` |
| Record personnel au tour | `L2  11.87  PB` | `4.5 s` |
| Avertissement dernier tour | `L2  12.10  LAST` | `4.5 s` |
| Arrivée de la manche | `1ST  3L  36.31` | `8.0 s` |
| Drapeau rouge ou arrêt | `*** STOP ***` | `5.0 s` |

Vous pouvez modifier la ligne verticale, activer ou désactiver chaque message individuellement ou couper Goggles Link dans **Réglages -> SlapRF Link**.

## Configurer vos lunettes

> [!IMPORTANT]
> **Les lunettes HDZero Goggles sont livrées sans firmware ExpressLRS Backpack préinstallé.**
> Si l'activation de **ELRS -> Backpack** échoue ou affiche un Bind UID vide, flashez une première fois le firmware Backpack en suivant les étapes ci-dessous.

### Flasher le Backpack des lunettes une fois (HDZero Goggles)

1. Ouvrez ExpressLRS Configurator ou ExpressLRS Web Flasher et sélectionnez l'onglet **Backpack**.
2. Sélectionnez la version **`1.5.9`** ou plus récente, choisissez **HDZero Goggles**, saisissez votre phrase d'appairage et cliquez sur **Build** pour télécharger l'archive `.zip`.
3. Extrayez le contenu du fichier `.zip` téléchargé.
4. Formatez une carte microSD en `FAT32`. Sur les HDZero Goggles v1 d'origine, utilisez une partition de `32 GB` maximum.
5. Créez un dossier `ELRS` à la racine de la carte SD et copiez-y les fichiers extraits.
6. Insérez la carte SD dans vos lunettes, ouvrez **Firmware -> Update ELRS**, attendez la fin de la mise à jour puis redémarrez.

### Activer et appairer le Backpack

1. Ouvrez le menu de vos lunettes et sélectionnez **ELRS**.
2. Réglez **Backpack** sur **On**.

Pour copier sans fil la phrase d'appairage de votre radio ExpressLRS vers les lunettes :

1. Sur vos lunettes, sélectionnez **ELRS -> Bind**.
2. Sur votre radio, ouvrez le **script Lua ExpressLRS** et sélectionnez **Bind**.
3. Patientez quelques secondes jusqu'à ce que le **Bind UID** des lunettes se mette à jour pour correspondre à votre radio.

Pour définir la phrase d'appairage sur les lunettes sans radio :

1. Sélectionnez **WiFi** dans le menu **ELRS** des lunettes.
2. Connectez-vous au réseau Wi-Fi `ExpressLRS Backpack` avec le mot de passe `expresslrs` et ouvrez `http://10.0.0.1`.
3. Saisissez la même phrase d'appairage que sur votre radio, cliquez sur **Save** et redémarrez les lunettes.

## Configurer les pilotes dans SlapRF

Vous pouvez saisir la phrase d'appairage ExpressLRS d'un pilote ou son Bind UID en décimal ou en hexadécimal. SlapRF convertit immédiatement la phrase d'appairage en Bind UID et n'enregistre jamais la phrase en clair sur le disque ni dans les exports. Chaque pilote a une seule phrase d'appairage que SlapRF utilise pour les lunettes, la radio et le téléphone. Les lunettes doivent donc utiliser la même phrase que la radio du pilote.

1. Connectez votre timer SlapRF et activez **Activer la liaison lunettes** dans **Réglages -> SlapRF Link**.
2. Dans l'onglet **Pilotes** ou dans la liste des pilotes d'un entraînement ou d'une course, cliquez sur l'icône **SlapRF Link** sur la ligne du pilote. Sur mobile dans l'onglet **Pilotes**, appuyez sur le pilote et sélectionnez **SlapRF Link**.
3. Saisissez la phrase d'appairage ExpressLRS ou le Bind UID du pilote. Le champ est masqué par défaut ; cliquez sur l'icône d'œil pour vérifier votre saisie.
4. Allumez les lunettes, ouvrez l'onglet **Lunettes** et cliquez sur **Tester la bannière OSD** pour afficher une bannière de test dans l'OSD.
5. Ajustez si besoin la ligne d'OSD ou les annonces propres au pilote, puis cliquez sur **Enregistrer**.

## Notes sur la connexion du Hub

Les modes Hub USB, Bluetooth, PoE et point d'accès Wi-Fi fonctionnent automatiquement avec ExpressLRS Backpack. Si votre Hub rejoint un routeur Wi-Fi externe sur le terrain, réglez ce routeur `2.4 GHz` sur le **canal `1`**. Si le routeur utilise un autre canal, **Réglages -> SlapRF Link** affiche un avertissement.
