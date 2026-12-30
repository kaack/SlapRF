---
title: Configuration initiale
linkTitle: Configuration initiale
description: Connectez votre radio au Wi-Fi local et associez votre phrase d'appairage ExpressLRS à votre profil pilote.
weight: 6
---

Une fois le firmware radio flashé et l'app Lua copiée sur votre carte SD, ouvrez l'app Lua **SlapRF Link** sur votre radio pour rejoindre le Wi-Fi local et associer votre profil pilote.

> [!NOTE]
> Vous utilisez un téléphone plutôt qu'une radio ? Consultez [Utiliser Mobile Link](../mobile-link-guide/).

## Étape 1 : Se connecter au Wi-Fi local

Connectez votre radio au même réseau Wi-Fi `2.4 GHz` que le téléphone, la tablette ou l'ordinateur portable qui exécute l'app SlapRF, comme un partage de connexion mobile ou PC, un Wi-Fi domestique ou le Wi-Fi du terrain.

{{< tabs >}}

{{< tab name="Sur la radio" >}}
1. Ouvrez l'app Lua **SlapRF Link** sur votre radio.
2. Si le point d'accès du Backpack est actif, sélectionnez `Turn Off Hotspot`.
3. Choisissez votre réseau Wi-Fi `2.4 GHz` dans la liste détectée, ou sélectionnez `More -> Hidden SSID` pour un réseau masqué. Pour faire défiler la liste à la molette, appuyez d'abord sur `ENTER` sur le cadre de liste sélectionné. Consultez [Commandes et navigation](../controls-and-navigation/).
4. Saisissez le mot de passe Wi-Fi et validez.
{{< /tab >}}

{{< tab name="Depuis un téléphone ou un ordinateur" >}}
1. Ouvrez l'app Lua **SlapRF Link** sur votre radio et sélectionnez `More -> Web Portal -> Start Hotspot` sur l'écran Wi-Fi.
2. Sur votre téléphone ou ordinateur, connectez-vous au point d'accès Wi-Fi **`SlapRF Link XXXX`** affiché sur votre radio avec le mot de passe **`slaprflink`**.
3. Attendez l'ouverture automatique du portail, ou ouvrez **`http://10.0.0.1`** (`http://slaprf-link-xxxx.local`) dans votre navigateur.
4. Choisissez votre réseau Wi-Fi `2.4 GHz`, saisissez son mot de passe et cliquez sur `Save & connect`.
5. Reconnectez votre téléphone ou ordinateur à votre réseau Wi-Fi habituel.
{{< /tab >}}

{{< /tabs >}}

Votre radio mémorise jusqu'à 5 réseaux Wi-Fi et se reconnecte automatiquement au prochain allumage.

## Étape 2 : Associer votre phrase d'appairage

SlapRF utilise votre phrase d'appairage ExpressLRS pour identifier votre radio et vous connecter à votre profil pilote.

| Méthode de flash utilisée | Marche à suivre |
| :--- | :--- |
| Flash en USB avec le Flasheur Radio | Aucune action requise. Le flasheur conserve automatiquement votre phrase d'appairage ExpressLRS existante et l'associe à votre Backpack pendant le flash. |
| Mise à jour sans fil (`.bin`) ou changement ultérieur de phrase d'appairage | ExpressLRS `4.1+` se synchronise automatiquement à l'ouverture de l'app Lua ; sous ExpressLRS `3.x`, touchez `Sync from Radio` si l'écran le demande. |

## Étape 3 : Choisir votre profil pilote

1. Vérifiez que l'app SlapRF est ouverte sur l'ordinateur, la tablette ou le téléphone de chronométrage.
2. L'app Lua détecte automatiquement l'app SlapRF sur le réseau Wi-Fi.
3. Si votre phrase d'appairage est déjà enregistrée sur votre profil pilote SlapRF, l'app Lua vous connecte immédiatement. Touchez `Continue` pour rejoindre l'entraînement ou la course active.
4. S'il s'agit de votre première visite sur le terrain, sélectionnez votre pseudo dans la liste des pilotes (ou créez-en un) pour associer cette radio à votre profil.
5. Si un routeur bloque la détection automatique, sélectionnez `More -> Server IP` sur l'écran Wi-Fi de la radio (ou ouvrez le [Portail web du Backpack](../backpack-web-portal/) sous `Server -> SlapRF server`) et saisissez l'adresse IP de l'ordinateur SlapRF.
