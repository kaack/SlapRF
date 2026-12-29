---
title: Mobile Link (App mobile pilote)
linkTitle: Mobile Link (App mobile)
description: Inscription autonome des pilotes, choix du canal VTX, file ZippyQ et annonces vocales des tours directement dans le navigateur mobile.
weight: 9
---

**Mobile Link** offre à tout pilote sur Android ou iOS la même inscription autonome **SlapRF Link**, le choix du canal vidéo, la file d'attente des manches et l'annonce vocale des tours directement dans le navigateur de son téléphone.

Vous pouvez essayer Mobile Link en ligne sur [slaprf.fly](https://slaprf.fly) en parallèle de [slaprf.app](https://slaprf.app) et [slaprf.link](https://slaprf.link) dans d'autres onglets du navigateur.

## Quand utiliser Mobile Link

- Un pilote utilise une radio compacte ou un système non ExpressLRS et souhaite quand même s'inscrire seul, rejoindre la file ZippyQ et écouter ses tours au casque.
- Un pilote invité arrive à une session d'entraînement ou une course de club et veut rejoindre immédiatement en scannant un code QR avec l'appareil photo de son téléphone.
- Un pilote utilise déjà **Lien radio** sur sa radio EdgeTX et garde aussi son téléphone ouvert aux stands pour consulter l'historique complet de ses tours et le classement. Les deux appareils peuvent rester connectés simultanément sur la même place pilote.

## Se connecter au terrain

1. Sur l'ordinateur, la tablette ou le téléphone de chronométrage, activez **Mobile Link** dans **Réglages -> SlapRF Link**.
2. Ouvrez **Lien pilote** dans la barre latérale et cliquez sur **QR Mobile Link**.
3. Connectez le téléphone du pilote au même réseau Wi-Fi ou partage de connexion que le timer SlapRF.
4. Scannez le code QR avec l'appareil photo du téléphone pour ouvrir `http://<timer-ip>:8090/fly/`.
5. Saisissez votre **phrase d'appairage ExpressLRS** (ou un mot de passe personnel d'au moins 6 caractères si vous ne volez pas en ExpressLRS) et appuyez sur **Continuer**. Votre navigateur calcule localement l'UID de 6 octets sans transmettre la phrase brute comme en-tête d'identité.
6. Choisissez votre pseudo dans la liste, ou appuyez sur **Ajouter un pilote** pour créer et réclamer une nouvelle place.

## Ce que les pilotes peuvent faire

| Mode | Fonctions dans Mobile Link |
| :--- | :--- |
| **Entraînement** | Choisir ou partager un canal VTX `5.8 GHz`, basculer entre l'état en vol et aux stands, suivre **Dernier tour**, **Meilleur**, **3 conséc.** et **Moyenne**, et annuler ou supprimer ses propres tours dans **Historique**. |
| **Course** | Voir sa manche attribuée, son canal et le compte à rebours, se déclarer **Prêt**, choisir une place libre **ZippyQ** dans **File** et consulter le **Classement** en direct. |
| **Audio de poche** | Entendre les bips de passage à faible latence, les temps au tour annoncés, les records personnels et les alertes `En attente`, `En piste` et `Arrêt d'urgence` dans des écouteurs ou sur le haut-parleur du téléphone. |

## Isolation réseau réservée aux pilotes

Lorsque **Mobile Link** est activé, SlapRF ouvre automatiquement un accès local cloisonné pour les pilotes :

- Les appareils sur le Wi-Fi du terrain accèdent uniquement à `/fly/` et au protocole binaire pilote (`/v1/radio/*`).
- Retirer `/fly/` de l'URL redirige immédiatement vers `/fly/`.
- Les écrans du directeur de course et les API d'administration `/v1/*` restent limités à l'appareil de chronométrage, sauf si le partage LAN complet est activé explicitement.

Pour savoir comment fonctionnent la connexion par phrase ExpressLRS, l'appairage, **Changer**, **Déconnexion** et **Désappairer** lorsque **Authentification** est activée ou désactivée, consultez [Authentification et appairage des pilotes](../authentication-and-pairing/).
