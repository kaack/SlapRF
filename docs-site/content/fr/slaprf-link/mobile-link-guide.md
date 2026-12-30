---
title: Utiliser Mobile Link
weight: 12
---

Scannez le code QR du directeur de course sur le Wi-Fi de la piste pour ouvrir Mobile Link dans le navigateur de votre téléphone, connectez-vous à votre profil pilote et suivez vos entraînements ou vos manches depuis la ligne de vol.

Votre directeur de course doit d'abord activer **Mobile Link**. Voir [Réglages et Pilot Link](../pilot-link-settings/).

## Ouvrir Mobile Link sur votre téléphone

1. Connectez votre téléphone au même réseau Wi-Fi ou partage de connexion que l'ordinateur de chronométrage SlapRF.
2. Demandez au directeur de course d'afficher le code **QR Mobile Link** depuis la page de configuration **Pilot Link** dans l'application principale SlapRF.
3. Scannez le code QR avec l'appareil photo de votre téléphone et attendez la fin du chargement.

Si votre appareil photo ne parvient pas à scanner le code, saisissez dans votre navigateur l'adresse imprimée sous le code QR. Elle ressemble à `http://192.168.1.26:8090/fly/`.

## Se connecter à votre profil pilote

La connexion suit les mêmes trois étapes que sur l'application radio EdgeTX. La barre de navigation inférieure apparaît dès que vous rejoignez un événement.

### Étape 1 : Saisir votre phrase d'appairage

1. Saisissez votre phrase d'appairage ExpressLRS ou votre UID de 6 octets.
2. Touchez **Continuer**, ou **Connexion** si l'authentification est activée.

Mobile Link mémorise votre phrase sur ce téléphone pour vous éviter de la ressaisir la prochaine fois.

### Étape 2 : Confirmer votre profil

- Si SlapRF trouve un profil pilote correspondant à votre UID, touchez **Continuer en tant que `<Pseudo>`**.
- Si ce profil appartient à quelqu'un d'autre, touchez **Pas moi**.
- Si aucun profil ne correspond encore à votre UID, touchez **Existant** pour choisir votre pseudo dans la liste, ou **Créer un profil** pour vous ajouter. Une fois votre profil choisi, vous revenez sur **Continuer en tant que `<Pseudo>`**.

Lorsque l'authentification est activée, les pilotes ne peuvent ni sélectionner ni créer de profil eux-mêmes. Si aucun profil ne correspond à votre UID, demandez à l'administrateur d'ajouter votre phrase d'appairage sur votre profil pilote dans l'application principale SlapRF. Voir [Authentification et appairage des pilotes](../authentication-and-pairing/).

### Étape 3 : Rejoindre l'événement actif

- Si une session d'entraînement ou une course est en cours, touchez **Rejoindre l'entraînement** ou **Rejoindre la course**.
- Si aucun événement n'est encore lancé, l'écran affiche **Aucune épreuve active**. Laissez la page ouverte : elle se met à jour automatiquement dès que le directeur de course démarre une session.

### Revenir plus tard

Lors de votre prochaine visite dans Mobile Link, l'écran **Reprise de session** vérifie le serveur, votre profil enregistré et l'événement actif. Touchez **Reprendre** pour revenir directement dans la session, ou **Configuration** pour repartir de l'étape 1.

## Naviguer dans Mobile Link

- **Barre inférieure** : faites glisser le menu du bas latéralement pour accéder aux autres écrans. Touchez les trois points (**⋮**) à droite pour ouvrir le panneau donnant accès à **Réglages**, **À propos**, au changement de thème et au changement de langue.
- **Navigation retour** : utilisez le geste retour de votre téléphone ou touchez la flèche retour en haut à gauche pour reculer d'un écran à la fois, comme sur la radio.
- **Barre supérieure** : affiche votre couleur de pilote, votre pseudo, le bouton de l'annonceur et la pastille d'état en piste. Touchez le bouton de l'annonceur pour activer ou couper l'annonce vocale des temps au tour.

## Écrans d'entraînement

- **My Practice** : affiche votre dernier temps au tour à côté d'une courbe de tendance de vos derniers tours dans votre couleur de pilote, votre canal vidéo actuel et votre état en piste. En dessous, consultez votre **Meilleur tour**, votre **Meill. 3-conséc**, votre **Moyenne** et vos derniers tours. Touchez **Sync VTX** pour envoyer votre canal à votre drone, ou **Libérer** pour rendre votre canal lorsque vous avez fini de voler.
- **Canaux** : choisissez une bande vidéo, puis touchez un canal. Mobile Link laisse les autres pilotes sur leurs canaux attribués et n'affiche dans votre bande que les canaux qui ne chevauchent pas ceux déjà utilisés. Touchez un canal occupé si vous souhaitez le partager avec ce pilote.
- **Tours** : faites défiler tous vos tours enregistrés. Touchez un tour pour l'annuler, puis touchez-le à nouveau pour le restaurer. Une fois un tour annulé, touchez son bouton de suppression et confirmez pour l'effacer définitivement. Touchez **Meilleur** pour aller à votre meilleur tour, ou **Haut** pour revenir au tour le plus récent.

## Écrans de course

- **My Race** : affiche votre prochaine manche, votre canal attribué, votre position et le décompte de départ. Touchez **Je suis prêt** en arrivant sur la ligne de vol, et touchez **Sync VTX** pour envoyer votre canal de course à votre drone. Pendant la manche, suivez ici votre nombre de tours et vos temps en direct.
- **File** : apparaît pendant les phases de qualification ouverte. Touchez une place libre pour rejoindre une manche, ou touchez **Quitter la file** pour sortir. Votre place affiche **Vous** dans votre couleur de pilote.
- **Programme** : liste toutes les manches et les pilotes placés dans chacune, repérés par une barre colorée de leur couleur pilote. Touchez **Aller à ma manche** ou **Manche actuelle** pour vous repérer rapidement.
- **Classement** : affiche le classement en direct et la ligne de qualification, avec votre ligne mise en avant dans votre couleur de pilote.

## Profil et réglages

- **Profil** : affiche votre pseudo, votre canal vidéo et votre UID ExpressLRS aux formats **(Hex)** et **(Dec.)**. Touchez **Changer** pour changer de pilote, ou **Dissocier** pour effacer votre UID du profil. Lorsque l'authentification est activée, le bouton **Déconnexion** s'affiche à la place.
- **Réglages** : réglez **Audio des tours** sur **Voix**, **Bip** ou **Désactivé**, et choisissez une **Voix de l'annonceur**. Mobile Link prononce « Annonceur actif » ou « Annonceur coupé » lorsque vous passez entre le mode vocal et les autres modes audio.

## Alertes du directeur de course

Le directeur de course peut vous joindre depuis la page de configuration **Pilot Link** dans l'application principale SlapRF :

- **Vibration** : joue un son de vibration téléphonique pour que vous remarquiez l'alerte aussi bien sur les navigateurs iOS qu'Android.
- **Message** : ouvre une fenêtre avec le message du directeur jusqu'à ce que vous touchiez **Bien reçu**.
- **Déconnexion** : déconnecte votre téléphone et vous renvoie à l'écran de profil.

> [!TIP]
> Gardez le volume de votre téléphone monté et laissez Mobile Link ouvert à l'écran. Les navigateurs mobiles mettent l'audio en pause lorsqu'un onglet passe en arrière-plan ou que le téléphone se verrouille. Mobile Link maintient votre écran allumé tant qu'il reste affiché.
