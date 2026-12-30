---
title: Flash et installation
linkTitle: Flash et installation
description: Flashez les puces intégrées ExpressLRS TX et ELRS Backpack de votre radio et installez l'app Lua depuis votre navigateur.
weight: 6
audience: [pilots, race_directors, practice_directors]
---

Installez SlapRF Link en deux étapes : flashez le firmware radio SlapRF Link sur les puces intégrées **ExpressLRS TX** et **ELRS Backpack** de votre radio en USB, puis copiez l'app Lua sur la carte SD de la radio. Les deux étapes s'effectuent directement depuis votre navigateur ci-dessous.

{{< radio-flasher >}}

> [!IMPORTANT]
> SlapRF Link utilise les deux puces intégrées de votre radio : la puce **ExpressLRS TX** et la puce **ELRS Backpack**. Exécutez **`1. Radio Firmware`** une première fois en USB même si votre radio dispose déjà du firmware officiel ExpressLRS. Votre phrase d'appairage actuelle, les réglages de vos modèles et la compatibilité avec les récepteurs `3.x` / `4.x` restent intacts.

## Avant de commencer

- Une [radio EdgeTX compatible](../supported-radios/) dotée d'un module ExpressLRS intégré et d'une puce ELRS Backpack. Les modules ExpressLRS externes ne sont pas pris en charge.
- Un câble USB de données branché sur le **port USB-C de données** de votre radio (et non sur le port de charge uniquement).
- Un modèle actif sur votre radio utilisant le module ExpressLRS intégré.

## Étape 1 : Flasher le firmware radio en USB

### Option A : Flash USB en une passe (recommandé)

1. Allumez votre radio.
2. Branchez votre ordinateur au **port USB-C de données** de la radio et sélectionnez `USB Serial (VCP)` sur l'écran de la radio.
3. Cliquez sur **Ouvrir le Flasheur Radio** ci-dessus, choisissez **`1. Radio Firmware`** et sélectionnez votre modèle de radio.
4. Cliquez sur **`Flash Radio`** et sélectionnez le port USB de votre radio. Le flasheur met à jour les deux puces intégrées en une seule passe :
   - **Puce ExpressLRS TX** : Détecte ExpressLRS `3.x` ou `4.x`, met à jour la puce pour SlapRF Link et conserve votre phrase d'appairage ainsi que vos réglages actuels. Les mises à jour suivantes ignorent automatiquement cette étape une fois la puce prête.
   - **Puce ELRS Backpack** : Installe le firmware Wi-Fi SlapRF Link et associe automatiquement votre phrase d'appairage conservée.

### Option B : Mise à jour sans fil du Backpack (installations SlapRF Link existantes)

Une fois la radio flashée une première fois en USB, vous pouvez installer les mises à jour suivantes de l'**ELRS Backpack** en Wi-Fi :

1. Ouvrez le **Flasheur Radio** ci-dessus, choisissez **`1. Radio Firmware`**, sélectionnez votre modèle de radio et cliquez sur **`Download .bin`** à la dernière étape.
2. Ouvrez l'app Lua **SlapRF Link** sur votre radio et sélectionnez `More -> Web Portal -> Start Hotspot` sur l'écran Wi-Fi.
3. Connectez votre ordinateur ou votre téléphone au point d'accès Wi-Fi du Backpack (`SlapRF Link XXXX`, mot de passe `slaprflink`).
4. Dans le portail qui s'ouvre automatiquement (ou sur `http://10.0.0.1` / `http://slaprf-link-xxxx.local`), ouvrez l'onglet `Firmware`, téléversez le fichier `.bin` et patientez quelques secondes pendant le redémarrage du Backpack.

> [!NOTE]
> Le Backpack garde son point d'accès Wi-Fi éteint lors du démarrage normal afin de ne pas encombrer la bande `2.4 GHz` sur les terrains de course.

## Étape 2 : Installer l'app Lua sur la carte SD

1. Allumez votre radio et branchez votre ordinateur au **port USB-C de données** de la radio.
2. Sélectionnez `USB Storage (SD)` sur l'écran de la radio.
3. Cliquez sur **Ouvrir le Flasheur Radio** ci-dessus, choisissez **`2. EdgeTX Lua App`**, cliquez sur **`Install Lua App`** et sélectionnez le lecteur monté de la carte SD de votre radio. Sur Safari ou Firefox, cliquez sur **`Download .zip`** et extrayez l'archive à la racine de votre carte SD.
4. Éjectez proprement les lecteurs de la radio depuis votre ordinateur, débranchez le câble USB et redémarrez votre radio.
5. Ouvrez `SYS -> Tools -> SlapRF Link` pour lancer l'app Lua.
