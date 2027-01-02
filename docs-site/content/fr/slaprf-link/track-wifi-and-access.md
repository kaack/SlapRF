---
title: Wi-Fi de Piste et Accès Réseau
linkTitle: Wi-Fi de Piste et Accès
weight: 3
audience: [race_directors, practice_directors, pilots]
---

Lorsque vous exécutez SlapRF sur un ordinateur de chronométrage et activez **Mobile Link** ou **Radio Link**, SlapRF sépare les commandes du directeur de course sur votre ordinateur d'un **espace pilote isolé** sur le Wi-Fi de la piste. Les pilotes peuvent s'enregistrer et suivre leurs tours en direct sur leur téléphone ou leur radio, tandis que les réglages de course, les tableaux et les timers restent protégés sur votre ordinateur.

```mermaid
flowchart LR
    Admin["<b>PC de Chronométrage</b><br/>http://127.0.0.1:8090<br/>Application SlapRF Complète"]
    Sandbox["<b>Espace Pilote sur Wi-Fi</b><br/>http://&lt;server-ip&gt;:8090<br/>Bloque l'Interface Admin"]
    Phone["<b>Smartphone du Pilote</b><br/>/fly/ ou Code QR<br/>ELRS ou Mot de Passe 6+"]
    Radio["<b>Radio EdgeTX</b><br/>SlapRF.lua<br/>Découverte Automatique"]
    Portal["<b>Portail Backpack Radio</b><br/>slaprf-link-xxxx.local<br/>Verrouillé par Phrase"]

    Admin ---|"Port LAN 8090"| Sandbox
    Sandbox <-->|"Mobile Link"| Phone
    Sandbox <-->|"Radio Link"| Radio
    Radio ---|"Wi-Fi de cette Radio"| Portal
```

## Quelle Adresse Ouvrir

| Qui | Adresse | Ce Qui s'Ouvre |
| :--- | :--- | :--- |
| **Directeur de course (PC)** | `http://127.0.0.1:8090` | Application SlapRF complète (manches, tableaux, timers, réglages), locale au PC |
| **Téléphone de tout pilote** | `http://<server-ip>:8090/fly/` | Enregistrement Mobile Link et annonces vocales des tours (avec ou sans ELRS, espace isolé) |
| **Radio EdgeTX du pilote** | Détecte `<server-ip>:8090` | Écrans pilote `SlapRF.lua` (et écrans directeur si attribués) dans l'espace isolé |
| **Propriétaire radio (Réglages)** | `http://slaprf-link-xxxx.local` | [Portail web du Backpack](../backpack-web-portal/) de cette radio, protégé par la phrase du pilote |

## Protection par Défaut : l'Espace Pilote Isolé

Lorsque vous démarrez SlapRF Portable normalement sous Windows, macOS ou Linux, l'application complète SlapRF écoute uniquement sur `127.0.0.1:8090` sur cet ordinateur.

L'activation de **Activer Mobile Link** ou **Activer Radio Link** dans **Réglages -> SlapRF Link** ouvre le port `8090` sur votre carte réseau en mode espace pilote isolé :

- Ouvrir `http://<server-ip>:8090` ou `http://<server-ip>:8090/fly/` depuis un autre téléphone, une tablette ou un ordinateur sur le Wi-Fi affiche **Mobile Link** au lieu de l'interface principale de direction de course.
- Les requêtes envoyées depuis le Wi-Fi vers les réglages de course, la configuration des timers ou la modification des tableaux renvoient `403 Forbidden`.
- Chaque interrupteur contrôle son propre accès : **Activer Mobile Link** autorise les navigateurs mobiles sur `/fly/`, et **Activer Radio Link** autorise les radios EdgeTX ainsi que la découverte automatique locale (`mDNS` `_slaprf._tcp.local` et port `UDP` `5489`).

## Pilotes sans ExpressLRS

Les pilotes volant en Analog, DJI, HDZero, Walksnail, Crossfire ou Ghost n'ont besoin ni d'une radio EdgeTX compatible ni de matériel ExpressLRS pour consulter leurs temps au tour.

1. Activez **Activer Mobile Link** dans **Réglages -> SlapRF Link**.
2. Ouvrez la page **Pilot Link** dans la barre latérale et cliquez sur **QR Mobile Link**.
3. Invitez le pilote à rejoindre le Wi-Fi de la piste et à scanner le code QR avec l'appareil photo de son téléphone pour ouvrir `/fly/` :
   - **Mode ouvert (par défaut)** : le pilote saisit sa phrase d'appairage ExpressLRS ou choisit n'importe quel mot de passe personnel de `6` caractères ou plus, puis sélectionne ou crée son pseudo.
   - **Mode authentifié** : enregistrez un mot de passe de `6+` caractères (ou une phrase d'appairage) sur la ligne du pilote dans **Pilotes -> SlapRF Link**, afin qu'il se connecte sur `/fly/` avec ce même mot de passe.

> [!NOTE]
> Les annonces vocales des tours, le programme des manches, le classement et l'annulation des tours d'entraînement fonctionnent sur Mobile Link sans ExpressLRS. Seuls l'`OSD` **Goggles Link** et **Sync VTX** nécessitent du matériel ExpressLRS.

## Ouvrir la Direction de Course ou un Écran Externe sur un Second Appareil

Par défaut, ouvrir `http://<server-ip>:8090` sur une seconde tablette, un ordinateur portable ou un écran dans les stands affiche Mobile Link (`/fly/`).

Pour afficher l'**application SlapRF complète** ou un tableau de classement grand écran sur un autre appareil du même réseau Wi-Fi :

- **Windows, macOS et Linux** : lancez SlapRF Portable avec l'option `-lan` (par exemple `slaprf.exe -lan` sous Windows ou `./slaprf -lan` sous macOS et Linux).
- **Android et iOS** : activez le partage sur le réseau local dans **Réglages** au sein de l'application mobile native.

> [!IMPORTANT]
> L'option `-lan` expose l'application SlapRF complète à tous les appareils du réseau Wi-Fi. Activez l'**Authentification basique** dans **Réglages -> Authentification** dès que vous utilisez `-lan`, afin que seuls les utilisateurs disposant de votre identifiant et mot de passe administrateur puissent ouvrir la direction de course. Les pilotes continuent d'utiliser `/fly/` et Radio Link sans saisir le mot de passe administrateur. Consultez [Activer l'authentification](/docs/fr/journeys/authentication/).

## Portail Backpack de la Radio et Serveur SlapRF

Chaque radio EdgeTX flashée reçoit également sa propre adresse IP sur votre routeur Wi-Fi (par exemple `http://192.168.10.115` ou `http://slaprf-link-xxxx.local`).

- Cette adresse correspond au [Portail web du Backpack](../backpack-web-portal/) interne de la radio, destiné à gérer ses réseaux Wi-Fi enregistrés et ses mises à jour firmware sans fil. Les autres pilotes ne s'y connectent pas.
- Si une autre personne sur le Wi-Fi de la piste ouvre l'adresse IP d'une radio dans un navigateur, le portail reste en lecture seule et masque l'`UID` du pilote (`••••••••••••`). Toute modification du Wi-Fi, du serveur cible ou du firmware exige le déverrouillage avec la phrase d'appairage ExpressLRS de ce pilote, ou l'activation de **Enable Backpack WiFi** depuis le script Lua ExpressLRS directement sur la radio.
