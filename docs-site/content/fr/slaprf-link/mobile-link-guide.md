---
title: Utiliser Mobile Link
linkTitle: Utiliser Mobile Link
weight: 12
---

Cette page explique aux pilotes comment ouvrir Mobile Link sur un téléphone, se connecter et utiliser chaque écran. Le directeur de course doit d'abord activer **Mobile Link**. Consultez [Réglages et Lien pilote](../pilot-link-settings/).

## Ouvrir Mobile Link

1. Connectez votre téléphone au même réseau Wi-Fi ou partage de connexion que le timer SlapRF.
2. Demandez au directeur de course d'afficher le code **QR Mobile Link** depuis la page **Lien pilote**.
3. Scannez le code QR avec l'appareil photo de votre téléphone.
4. Attendez la fin de l'écran de chargement.

Si vous ne pouvez pas scanner le code, saisissez dans le navigateur de votre téléphone l'adresse affichée sous le code QR. Elle ressemble à `http://192.168.1.26:8090/fly/`.

## Se connecter

La connexion comporte trois étapes, comme sur la radio. Le menu du bas apparaît seulement après que vous avez rejoint un événement.

### Étape 1 : Saisir votre phrase d'appairage

1. Saisissez votre phrase d'appairage ExpressLRS. Vous pouvez aussi saisir un UID de 6 octets.
2. Appuyez sur **Continuer**, ou sur **Connexion** si l'authentification est activée.

Mobile Link enregistre votre phrase sur ce téléphone pour que vous puissiez passer cette étape la prochaine fois.

### Étape 2 : Confirmer votre profil pilote

- Si SlapRF trouve un profil pilote avec votre UID, appuyez sur **Continuer en tant que `<Pseudo>`**.
- Si ce profil n'est pas le vôtre, appuyez sur **Pas moi**.
- Si aucun profil n'a votre UID, appuyez sur **Existant** pour choisir votre pseudo dans la liste, ou sur **Créer un profil** pour en ajouter un nouveau. Après votre choix, vous revenez à **Continuer en tant que `<Pseudo>`**.

Quand l'authentification est activée, les pilotes ne peuvent ni choisir ni créer de profil. Si aucun profil n'a votre UID, l'écran vous demande de faire ajouter votre phrase d'appairage à votre profil par l'administrateur. Consultez [Authentification et appairage des pilotes](../authentication-and-pairing/).

### Étape 3 : Rejoindre l'événement

- Si un entraînement ou une course est en cours, appuyez sur **Rejoindre l'entraînement** ou **Rejoindre la course**.
- Si aucun événement n'est en cours, l'écran affiche **Aucune épreuve active**. Laissez-le ouvert. Il se met à jour quand le directeur de course démarre un événement.

### Revenir plus tard

Quand vous rouvrez Mobile Link, l'écran **Reprise de session** vérifie le serveur, votre profil et l'événement actif. Appuyez sur **Reprendre** pour revenir directement dans l'app, ou sur **Configuration** pour recommencer depuis l'étape 1.

## Se déplacer dans l'app

- **Menu du bas** : Faites glisser le menu sur le côté pour voir d'autres écrans. Appuyez sur les trois points (**⋮**) sur le bord droit pour ouvrir le tiroir avec **Réglages**, **À propos**, le sélecteur de thème et le sélecteur de langue.
- **Retour** : Utilisez le geste retour de votre téléphone ou la flèche de retour en haut à gauche. Mobile Link revient en arrière d'un écran à la fois, comme l'app radio.
- **Barre du haut** : Affiche la couleur et le pseudo du pilote, le bouton de l'annonceur et une pastille d'état. Appuyez sur le bouton de l'annonceur pour activer ou couper l'annonce vocale des temps au tour.

## Écrans d'entraînement

| Écran | Ce que vous pouvez faire |
| :--- | :--- |
| **Essais** | Voyez votre dernier tour avec une courbe de vos tours récents dans votre couleur de pilote, votre canal et votre état sur la piste. Lisez **Record personnel**, **Meill. 3-conséc** et **Moyenne**. Appuyez sur **Sync VTX** pour envoyer votre canal à votre drone, ou sur **Libérer** pour libérer votre canal. Vos tours récents s'affichent en dessous. |
| **Canaux** | Choisissez une bande, puis appuyez sur un canal. Mobile Link laisse les autres pilotes sur leurs canaux et affiche seulement les canaux de cette bande qui ne chevauchent pas les canaux déjà utilisés. Appuyez sur un canal occupé pour le partager avec ce pilote. |
| **Tours** | Faites défiler tous vos tours. Appuyez sur un tour pour l'annuler, puis appuyez de nouveau pour le rétablir. Un tour annulé affiche un bouton de suppression, et la suppression demande une confirmation. Appuyez sur **Meilleur** pour aller à votre tour le plus rapide, et sur **Haut** pour revenir au tour le plus récent. |

## Écrans de course

| Écran | Ce que vous pouvez faire |
| :--- | :--- |
| **Course** | Voyez votre prochaine manche, votre canal, votre position et le compte à rebours. Appuyez sur **Je suis prêt** quand vous êtes sur la ligne de vol, et sur **Sync VTX** pour envoyer votre canal de course. Pendant une manche, suivez en direct votre nombre de tours et vos temps au tour. |
| **File** | Phases de qualification ouverte uniquement. Appuyez sur une place libre pour rejoindre une manche, ou appuyez sur **Quitter la file**. Votre case affiche **Vous** dans votre couleur de pilote. |
| **Programme** | Voyez chaque manche avec le pilote de chaque place. Une barre claire dans la couleur de chaque pilote marque chaque place. Appuyez sur **Aller à ma manche** ou **Manche actuelle**. |
| **Classement** | Voyez le classement en direct avec la ligne de qualification. Votre ligne s'affiche dans votre couleur de pilote. |

## Profil et réglages

- **Profil** : Affiche votre pseudo, votre canal et votre UID ExpressLRS aux formats **(Hex)** et **(Déc.)**. Appuyez sur **Changer** pour changer de pilote, ou sur **Dissocier** pour retirer votre UID du profil. Quand l'authentification est activée, vous voyez **Déconnexion** à la place.
- **Réglages** : Réglez **Audio des tours** sur **Voix**, **Bip** ou **Désactivé**, et choisissez une **Voix de l'annonceur**. Mobile Link annonce « Annonceur actif » ou « Annonceur coupé » quand vous passez de la voix à un autre mode, ou inversement.

## Alertes du directeur de course

| Alerte | Ce qui se passe sur votre téléphone |
| :--- | :--- |
| **Vibrer** | Votre téléphone joue un son de vibration. |
| **Message** | Une fenêtre affiche le message jusqu'à ce que vous appuyiez sur **Bien reçu**. |
| **Déconnexion** | Mobile Link vous ramène à l'écran du profil. |

> [!TIP]
> Gardez le volume de votre téléphone élevé et Mobile Link ouvert. Les navigateurs coupent le son quand l'app est en arrière-plan ou que le téléphone est verrouillé. Mobile Link garde l'écran allumé tant qu'il est ouvert.
