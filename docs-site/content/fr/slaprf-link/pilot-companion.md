---
title: Présentation de Mobile Link
linkTitle: Présentation de Mobile Link
description: Inscription des pilotes, choix du canal VTX, file des manches et annonces vocales des tours directement dans le navigateur du téléphone.
weight: 11
---

**Mobile Link** offre à tout pilote sur Android ou iOS la même inscription, le même choix du canal vidéo, la même file des manches et les mêmes annonces vocales des tours que l'app Lua SlapRF Link, directement dans le navigateur de son téléphone. Il n'y a rien à installer.

Vous pouvez essayer Mobile Link dans votre navigateur sur [slaprf.link](https://slaprf.link) (choisissez un téléphone comme appareil) ou avec la démo [slaprf.fly](https://slaprf.fly). Sur le terrain, les pilotes l'ouvrent depuis le timer SlapRF en scannant un code QR.

## Quand utiliser Mobile Link

- Un pilote utilise une radio sans ExpressLRS intégré ou une radio que SlapRF Link ne prend pas encore en charge.
- Un pilote invité arrive à une session d'entraînement ou une course de club et veut rejoindre tout de suite en scannant un code QR.
- Un pilote utilise déjà **Radio Link** sur sa radio EdgeTX et garde aussi son téléphone ouvert aux stands pour voir l'historique des tours et le classement sur un plus grand écran. Les deux appareils restent connectés au même profil pilote en même temps.

## Les mêmes écrans que sur la radio

Mobile Link reprend l'app Lua écran par écran. Les pilotes passent de la radio au téléphone sans apprendre une nouvelle disposition :

| Mode | Écrans |
| :--- | :--- |
| **Entraînement** | **Essais** (`My Practice`), **Canaux** (`Channels`), **Tours** (`Laps`), **Profil**, **Réglages** |
| **Course** | **Course** (`My Race`), **File** (`Queue`, qualification ouverte uniquement), **Programme** (`Schedule`), **Classement** (`Standings`), **Profil**, **Réglages** |

Les étapes de connexion sont aussi les mêmes que sur la radio : saisissez votre phrase d'appairage, confirmez votre profil pilote, puis rejoignez l'événement actif.

## Ce que les pilotes peuvent faire

| Fonction | Détails |
| :--- | :--- |
| **Entraînement** | Choisir ou partager un canal VTX `5.8 GHz`, l'envoyer à votre drone avec **Sync VTX**, voir votre dernier tour avec une courbe de rythme, et suivre **Record personnel**, **Meill. 3-conséc** et **Moyenne**. |
| **Modifier les tours** | Appuyez sur un tour pour l'annuler ou le rétablir. Un tour annulé affiche un bouton de suppression. |
| **Course** | Voir votre manche attribuée, votre canal et le compte à rebours, appuyer sur **Je suis prêt**, rejoindre les places libres de **File** pendant les phases de qualification ouverte et suivre le **Classement** en direct. |
| **Audio** | Entendre les bips de porte, les temps au tour annoncés et les annonces `En attente`, `En piste` et `Arrêt d'urgence` dans des écouteurs ou sur le haut-parleur du téléphone. Choisissez une voix neuronale intégrée ou n'importe quelle voix de votre téléphone. |
| **Alertes du directeur** | Recevez les alertes **Vibrer** sous forme de son de vibration et les fenêtres **Message** du directeur de course. |
| **Écran** | L'écran reste allumé tant que Mobile Link est ouvert. Les modes portrait et paysage fonctionnent tous les deux. |

## Fonctionnement de Sync VTX depuis un téléphone

Votre téléphone n'émet rien vers votre drone. Quand vous appuyez sur **Sync VTX**, SlapRF envoie le canal depuis le Hub SlapRF vers le backpack ExpressLRS de votre radio, puis votre radio règle le VTX de votre drone.

Pour utiliser **Sync VTX** depuis Mobile Link :

- Le Hub SlapRF doit être connecté à l'app SlapRF.
- Votre profil pilote doit contenir votre vraie phrase d'appairage ExpressLRS.
- Votre radio doit être allumée et à portée du Hub.

## Étapes suivantes

{{< cards cols="2" >}}
  {{< card link="../mobile-link-guide" title="Utiliser Mobile Link" icon="cursor-click" subtitle="Connectez-vous depuis un téléphone et découvrez chaque écran Entraînement et Course." >}}
  {{< card link="../pilot-link-settings" title="Réglages et Lien pilote" icon="adjustments" subtitle="Activez Mobile Link et montrez le code QR aux pilotes." >}}
  {{< card link="../authentication-and-pairing" title="Authentification et appairage" icon="lock-closed" subtitle="Fonctionnement de la connexion, de Changer, Déconnexion et Dissocier." >}}
{{< /cards >}}
