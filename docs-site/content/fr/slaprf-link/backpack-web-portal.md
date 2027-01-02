---
title: Portail web du Backpack
linkTitle: Portail web du Backpack
description: Gérez les réseaux Wi-Fi enregistrés, les réglages du serveur SlapRF et les mises à jour sans fil du firmware depuis le portail intégré.
weight: 10
aliases:
  - /fr/slaprf-link/web-portal-and-security/
audience: [pilots, race_directors, practice_directors]
---

Une fois votre radio flashée avec SlapRF Link, le firmware du Backpack héberge un portail web intégré pour gérer les réseaux Wi-Fi enregistrés, les réglages du serveur SlapRF et les mises à jour sans fil du firmware depuis un téléphone ou un ordinateur.

## Ouvrir le portail web

Ouvrez l'app Lua **SlapRF Link** sur votre radio et, sur l'écran Wi-Fi, sélectionnez `More -> Web Portal` :

- **Connectée au Wi-Fi local** : L'écran affiche l'adresse `http://slaprf-link-xxxx.local` et l'adresse IP de votre radio afin d'ouvrir le portail depuis n'importe quel téléphone ou ordinateur sur le même réseau Wi-Fi.
- **Non connectée au Wi-Fi (ou si un routeur bloque la communication entre appareils)** : Sélectionnez `Start Hotspot` sur cet écran et rejoignez le point d'accès de votre radio (`SlapRF Link XXXX`, mot de passe `slaprflink`). La plupart des téléphones et ordinateurs ouvrent le portail automatiquement ; sinon, ouvrez `http://slaprf-link-xxxx.local` ou `http://10.0.0.1`.

| Mode Wi-Fi de la radio | Adresse à ouvrir |
| :--- | :--- |
| Connectée au Wi-Fi local `2.4 GHz` | `http://slaprf-link-xxxx.local` ou `http://<ip-radio>` |
| Mode point d'accès (`SlapRF Link XXXX`, mot de passe `slaprflink`) | `http://slaprf-link-xxxx.local` ou `http://10.0.0.1` |

Dès que votre radio est synchronisée avec votre phrase d'appairage, l'accès réseau via le Wi-Fi local est restreint et exige votre phrase d'appairage.

## Ce que vous pouvez gérer

### Onglet `Wi-Fi`

- **Réseau Wi-Fi** : Choisissez un réseau `2.4 GHz` à proximité ou saisissez le nom d'un réseau masqué, entrez son mot de passe et cliquez sur `Save & connect`. Cliquez sur l'icône de loupe dans le champ pour relancer le scan.
- **Réseaux enregistrés** : Consultez jusqu'à 5 réseaux Wi-Fi enregistrés, basculez entre eux avec `Join` ou supprimez les anciens avec `Forget`.

### Onglet `Server`

- **Serveur SlapRF** : Laissez `Host` vide pour utiliser la détection automatique sur le réseau local. Si un routeur bloque la détection, saisissez l'adresse IP et le port de l'ordinateur exécutant SlapRF.
- **Identifiants serveur** : Nom d'utilisateur et mot de passe facultatifs si le directeur de course a protégé le serveur SlapRF par mot de passe.

### Onglet `Firmware`

- **Mise à jour du firmware** : Téléversez un fichier `.bin` téléchargé depuis le Flasheur Radio pour mettre à jour le Backpack sans fil.
- **Journal de trace** : Journal de diagnostic en direct des événements récents de connexion Wi-Fi et radio, utile pour dépanner un routeur capricieux.
- **Appareil** : `Reboot` redémarre la puce du Backpack ; `Factory reset` efface tous les réseaux Wi-Fi enregistrés, les réglages serveur et votre phrase d'appairage associée.
