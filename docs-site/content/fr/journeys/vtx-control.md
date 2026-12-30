---
title: Contrôle VTX en course
weight: 9
audience: [race_directors]
---

Le contrôle VTX en course est conçu pour les compétitions organisées où le directeur de course veut s'assurer que chaque pilote est réglé sur le bon canal vidéo et la bonne puissance VTX avant le départ d'une manche.

Lorsque vous envoyez les canaux d'une prochaine manche, SlapRF transmet le canal et la puissance attribués à la radio ExpressLRS de chaque pilote, qui les relaie par la liaison radio jusqu'au VTX du drone.

## Prérequis

| Composant | Minimum | Recommandé | Rôle |
| :--- | :--- | :--- | :--- |
| **Radio ELRS TX** | `v3.3.0` | `v3.5.0+` | Reçoit la commande de canal depuis le TX Backpack et la transmet au drone via VTX Administrator. |
| **Radio TX Backpack** | `v1.4.0` | `v1.5.9+` | Puce sans fil Backpack intégrée au module radio qui écoute les envois de canaux du timer. |
| **Configuration VTX du drone** | Table 48 canaux | VTX SmartAudio, Tramp ou MSP | Contrôleur de vol appairé à la radio du pilote avec une table VTX standard 48 canaux configurée (`A, B, E, F, R, L`). |

## Configurer la radio du pilote

1. Ouvrez le script **ExpressLRS Lua** sur la radio du pilote puis ouvrez **Backpack**.
2. Réglez **Backpack** sur **On**.
3. Vérifiez la version de firmware **Backpack** affichée dans le menu. Elle doit être **`1.4.0` ou plus récente** (`1.5.9` recommandée).

> [!IMPORTANT]
> **Le TX Backpack de votre radio est une puce distincte du module principal ELRS TX.**
> La mise à jour du firmware principal ExpressLRS TX ne met pas à jour le TX Backpack. De nombreuses radios sont livrées d'usine avec un firmware Backpack `1.3.x`, qui ignore les envois de canaux VTX provenant d'un timer.

### Mettre à jour le TX Backpack de la radio en Wi-Fi

Si la version Backpack de la radio est antérieure à `1.4.0`, mettez-la à jour une fois en Wi-Fi :

1. Ouvrez ExpressLRS Configurator ou ExpressLRS Web Flasher et sélectionnez l'onglet **Backpack**.
2. Sélectionnez la version **`1.5.9`** ou plus récente, choisissez la cible correspondant à votre TX Backpack, sélectionnez **WIFI** comme méthode de flash, laissez la phrase d'appairage vide et téléchargez le fichier firmware (`.bin.gz` pour les radios `ESP8285` comme Boxer, Pocket et TX16S ; `.bin` pour les radios `ESP32-C3` comme TX15, TX16S MK3 et GX12).
3. Sur la radio, ouvrez **ExpressLRS Lua -> WiFi Connectivity -> Enable Backpack WiFi**. Sélectionnez bien **Backpack WiFi**, et non TX WiFi.
4. Connectez-vous au réseau Wi-Fi `ExpressLRS TX Backpack` avec le mot de passe `expresslrs` et ouvrez `http://10.0.0.1`.
5. Ouvrez l'onglet **Update**, envoyez le fichier firmware de l'étape 2 (ne le décompressez pas), attendez **Update Success** puis redémarrez la radio.
6. Vérifiez que **Backpack** est sur **On** dans **ExpressLRS Lua -> Backpack**. Le module TX principal synchronise automatiquement le Bind UID du pilote vers le Backpack mis à jour.

> [!TIP]
> Comme la phrase d'appairage est laissée vide, un seul fichier `.bin.gz` `ESP8285` et un seul fichier `.bin` `ESP32-C3` enregistrés sur votre téléphone suffisent pour mettre à jour la radio de n'importe quel pilote sur le terrain sans recompiler pour chacun.

### Définir la phrase d'appairage de la radio en Wi-Fi

Le TX Backpack de votre radio hérite automatiquement du Bind UID du module principal ExpressLRS TX. Pour définir ou modifier la phrase d'appairage sans reflasher :

1. Sur la radio, ouvrez **ExpressLRS Lua -> WiFi Connectivity -> Enable WiFi** (sélectionnez le Wi-Fi du TX, et non Backpack Wi-Fi).
2. Connectez-vous au réseau Wi-Fi `ExpressLRS TX` avec le mot de passe `expresslrs` et ouvrez `http://10.0.0.1`.
3. Saisissez votre **Binding Phrase** et cliquez sur **Save & Reboot**.

## Configurer les pilotes dans SlapRF

Vous pouvez saisir la phrase d'appairage ExpressLRS d'un pilote ou son Bind UID en décimal ou en hexadécimal. SlapRF convertit immédiatement la phrase d'appairage en Bind UID et n'enregistre jamais la phrase en clair sur le disque ni dans les exports. Chaque pilote a une seule phrase d'appairage que SlapRF utilise pour la radio et les lunettes.

1. Connectez votre timer SlapRF et activez **Activer Lien radio** dans **Réglages -> SlapRF Link**.
2. Dans l'onglet **Pilotes** ou dans la liste des pilotes d'un entraînement ou d'une course, cliquez sur l'icône **SlapRF Link** sur la ligne du pilote. Sur mobile dans l'onglet **Pilotes**, appuyez sur le pilote et sélectionnez **SlapRF Link**.
3. Saisissez la phrase d'appairage ExpressLRS ou le Bind UID du pilote.
4. Ouvrez l'onglet **Radio** et cliquez sur **Tester l'envoi VTX** pour envoyer un canal de test à la radio.
5. Demandez au pilote d'ouvrir **ExpressLRS Lua -> VTX Administrator** sur sa radio afin de confirmer que le changement de canal a bien été appliqué.
6. Définissez si besoin la **puissance d'envoi VTX** propre au pilote, puis cliquez sur **Enregistrer**.

## Envoyer les canaux VTX avant une manche

Par défaut, SlapRF demande une puissance d'émission de `25 mW` en même temps que le canal attribué pour la manche. Vous pouvez modifier cette valeur par défaut dans **Réglages -> SlapRF Link -> Envoi du canal VTX** ou la surcharger par pilote.

1. Ouvrez **Courses -> Course** et sélectionnez une prochaine manche en attente.
2. Cliquez sur **Envoyer les canaux** à côté de **Démarrer la manche**.
3. Vérifiez les pilotes et leurs canaux attribués. S'il manque un UID à un pilote, saisissez directement sa phrase d'appairage ou son Bind UID sur sa ligne.
4. Cliquez sur **Tout envoyer**. Si un pilote a également configuré Goggles Link, SlapRF bascule simultanément le canal du récepteur de ses lunettes.

> [!IMPORTANT]
> **Verrouillage de sécurité en manche active** : SlapRF désactive **Envoyer les canaux** dès qu'une manche est en compte à rebours ou en cours afin qu'aucun pilote en vol ne perde son retour vidéo.

## Notes sur la connexion du Hub

Les modes Hub USB, Bluetooth, PoE et point d'accès Wi-Fi fonctionnent automatiquement avec ExpressLRS Backpack. Si votre Hub rejoint un routeur Wi-Fi externe sur le terrain, réglez ce routeur `2.4 GHz` sur le **canal `1`**. Si le routeur utilise un autre canal, **Réglages -> SlapRF Link** affiche un avertissement.
