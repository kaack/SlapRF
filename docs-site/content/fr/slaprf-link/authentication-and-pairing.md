---
title: Authentification et appairage des pilotes
linkTitle: Authentification et appairage
description: Comprenez la connexion par phrase d'appairage ExpressLRS, l'appairage, le changement de pilote, la déconnexion et la dissociation.
weight: 3
---

**Radio Link**, **Mobile Link** et **Goggles Link** utilisent tous votre **phrase d'appairage ExpressLRS** pour vous reconnaître et associer votre équipement à votre profil pilote. Le fonctionnement de la connexion, de l'appairage et de la déconnexion dépend de l'activation ou non de l'option **Authentification** dans l'application principale SlapRF.

## Une seule phrase d'appairage sur tout votre équipement

SlapRF enregistre une seule phrase d'appairage ExpressLRS par pilote et l'utilise pour vos lunettes, votre radio et votre téléphone :

- Gardez la même phrase d'appairage ExpressLRS sur votre radio et vos lunettes, et saisissez cette même phrase lors de la connexion sur **Mobile Link**.
- Comme votre radio et votre téléphone utilisent la même phrase d'appairage, les deux appareils peuvent rester connectés à votre profil pilote en même temps.

> [!TIP]
> Lorsque **Authentification** est désactivée, les pilotes qui ne volent pas en ExpressLRS peuvent saisir n'importe quelle phrase personnelle de 6 caractères ou plus dans **Mobile Link** pour s'inscrire et suivre leurs tours sur leur téléphone. **Goggles Link** et **Sync VTX** nécessitent une véritable phrase d'appairage ExpressLRS.

## Mode ouvert ou mode authentifié

- **Mode ouvert (Authentification désactivée, par défaut)** : idéal pour les soirées d'entraînement et les courses de club conviviales où les pilotes s'inscrivent eux-mêmes. Les pilotes saisissent leur phrase d'appairage (ou utilisent celle déjà enregistrée sur leur radio), puis choisissent leur pseudo dans la liste ou créent un nouveau profil. Si vous souhaitez empêcher les nouveaux appareils de s'associer eux-mêmes à un profil, désactivez **Autoriser l'auto-association des pilotes** dans **Réglages -> SlapRF Link**.
- **Mode authentifié (Authentification activée)** : idéal pour les courses encadrées où le directeur de course gère la liste des pilotes. Dans **Réglages**, un identifiant et un mot de passe administrateur protègent l'application principale SlapRF, tandis que les pilotes se connectent sur leur radio ou leur téléphone à l'aide de la **phrase d'appairage ExpressLRS** enregistrée sur leur profil pilote par le directeur de course.

### Se connecter lorsque l'authentification est activée

1. Ouvrez **Mobile Link** sur votre téléphone ou **SlapRF Link** sur votre radio.
2. Saisissez votre phrase d'appairage ExpressLRS (sur une radio, elle se charge automatiquement depuis la radio) et touchez **Connexion**.
3. Si le directeur de course a déjà enregistré votre phrase d'appairage sur votre profil pilote, touchez **Continuer en tant que `<Pseudo>`** pour rejoindre l'événement actif.
4. Si votre phrase d'appairage n'est encore enregistrée sur aucun profil, l'écran affiche **Profil pilote pas encore dans SlapRF**. Demandez au directeur de course d'ouvrir **Pilotes** dans l'application principale SlapRF, de cliquer sur **SlapRF Link** sur votre ligne, de saisir votre phrase d'appairage et de cliquer sur **Enregistrer**.
5. Votre téléphone ou votre radio en attente détecte aussitôt la correspondance et vous permet d'accéder à l'événement.

## Associer, changer, se déconnecter et dissocier

- **Associer** (mode ouvert uniquement) : lie votre phrase d'appairage au profil pilote choisi afin que SlapRF vous reconnaisse automatiquement la prochaine fois.
- **Pas moi** (sur l'écran `Continuer en tant que <Pseudo>`) : permet à une autre personne d'utiliser l'appareil. En mode ouvert, cela permet de choisir un autre profil pilote ; lorsque l'authentification est activée, cela ramène à l'écran de connexion.
- **Changer** (dans **Profil** lorsque l'authentification est désactivée) : vous retire de l'entraînement ou de la course active tout en conservant votre phrase d'appairage liée à votre profil pilote pour la prochaine fois.
- **Déconnexion** (dans **Profil** lorsque l'authentification est activée) : vous retire de l'entraînement ou de la course active et efface votre phrase enregistrée du navigateur du téléphone, tout en conservant votre phrase d'appairage sur votre profil pilote SlapRF afin que vous puissiez vous reconnecter plus tard.
- **Dissocier** (dans **Profil** lorsque l'authentification est désactivée) : vous retire de la session, libère votre canal vidéo d'entraînement et supprime votre phrase d'appairage de ce profil pilote dans SlapRF. Utilisez cette option si vous avez choisi le mauvais pseudo ou prêté votre radio à un autre pilote.

### Pourquoi Dissocier est masqué lorsque l'authentification est activée

Lorsque **Authentification** est activée, la phrase d'appairage enregistrée sur votre profil pilote dans SlapRF sert de mot de passe pilote, et les pilotes ne peuvent pas s'associer à nouveau eux-mêmes. La retirer de votre profil vous bloquerait l'accès jusqu'à ce que le directeur de course saisisse à nouveau votre phrase d'appairage dans **Pilotes**. C'est pourquoi SlapRF masque **Dissocier** lorsque l'authentification est activée et affiche **Déconnexion** à la place.

> [!IMPORTANT]
> Si vous avez déjà des manches dans une course active, toucher **Changer**, **Déconnexion** ou **Dissocier** demande d'abord une confirmation. Quitter une course en cours déclare forfait pour vos manches restantes et vous marque **Non terminé (`DNC`)**.

## Rejoindre un événement actif

Les pilotes sur **Mobile Link** et **Radio Link** ne rejoignent un événement que lorsqu'une session d'entraînement ou une course est en cours :

- Si toutes les sessions du serveur sont en pause, non démarrées ou terminées, l'écran patiente sur **Aucune épreuve active**.
- Dès que le directeur de course démarre ou reprend une session, l'écran passe à **Rejoindre l'entraînement** ou **Rejoindre la course**.
- Les pilotes disposant du [rôle de directeur](../running-events-as-director/) sur une radio EdgeTX continuent de voir les sessions en pause et en brouillon dans **Select Event** afin de pouvoir les démarrer depuis la ligne de vol.
