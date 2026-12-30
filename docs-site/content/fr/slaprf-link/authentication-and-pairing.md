---
title: Authentification et appairage des pilotes
linkTitle: Authentification et appairage
description: Comprenez la connexion par phrase d'appairage ExpressLRS, l'appairage, le changement de pilote, la déconnexion et le désappairage.
weight: 3
---

**Radio Link** (sur les radios EdgeTX) et **Mobile Link** (dans le navigateur du téléphone) utilisent votre **phrase d'appairage ExpressLRS** pour vous identifier et associer votre appareil à votre profil pilote. Le fonctionnement de la connexion, de l'appairage et de la déconnexion dépend de l'activation ou non de l'option **Authentification** dans l'application principale SlapRF.

## Comment fonctionne l'identité ExpressLRS

1. Le firmware de votre radio ou le navigateur de votre téléphone convertit localement votre phrase d'appairage ExpressLRS en un UID ExpressLRS de 6 octets (`XX:XX:XX:XX:XX:XX`).
2. SlapRF compare cet UID de 6 octets à l'UID ExpressLRS enregistré sur votre profil pilote. La phrase brute n'est jamais envoyée dans les en-têtes de requête.
3. Comme votre radio et votre téléphone dérivent le même UID de 6 octets à partir de votre phrase d'appairage, les deux appareils peuvent rester connectés à votre profil pilote en même temps.
4. SlapRF enregistre une seule phrase d'appairage par pilote et l'utilise pour les lunettes, la radio et le téléphone. Gardez la même phrase sur tout votre matériel ExpressLRS.

L'onglet **Profil** affiche votre UID de deux façons : en hexadécimal séparé par des deux-points, marqué **(Hex)**, et en nombres séparés par des virgules, marqué **(Déc.)**. Utilisez l'un ou l'autre pour comparer avec l'UID affiché dans le script Lua ExpressLRS ou dans ExpressLRS Configurator.

> [!TIP]
> En mode ouvert (lorsque **Authentification** est désactivée), les pilotes qui ne volent pas en ExpressLRS peuvent saisir n'importe quelle phrase personnelle de 6 caractères ou plus dans **Mobile Link** pour générer un UID fixe de 6 octets sur leur téléphone. Cette phrase sert uniquement à l'inscription et au suivi des tours. Goggles Link et l'envoi des canaux VTX exigent votre vraie phrase d'appairage ExpressLRS.

## Mode ouvert ou mode authentifié

| Réglage dans SlapRF | Comment les pilotes se connectent | Appairage autonome | Idéal pour |
| :--- | :--- | :--- | :--- |
| **Authentification désactivée** (par défaut) | Saisissez une phrase d'appairage ou synchronisez depuis la radio, puis choisissez ou créez un pseudo. | Activé par défaut (**Autoriser l'auto-association des pilotes** peut être désactivé séparément dans **Réglages -> SlapRF Link**). | Soirées d'entraînement ouvertes et courses de club où les pilotes s'inscrivent eux-mêmes. |
| **Authentification activée** | Connectez-vous avec la phrase d'appairage ExpressLRS enregistrée sur votre profil pilote par l'administrateur. | Désactivé automatiquement. Les pilotes ne peuvent ni réclamer un profil libre ni créer de nouveau profil. | Courses officielles et événements encadrés où l'administrateur gère la liste des pilotes et leurs identifiants. |

### Se connecter lorsque l'authentification est activée

Lorsque **Authentification** est activée dans **Réglages** de l'app principale SlapRF, l'identifiant et le mot de passe administrateur protègent l'app du directeur de course, tandis que les pilotes utilisent leur **phrase d'appairage ExpressLRS** comme identifiant pilote :

1. Ouvrez **Mobile Link** (`http://<ip-serveur>:8090/fly/`) sur votre téléphone ou **SlapRF Link** sur votre radio.
2. Saisissez votre phrase d'appairage ExpressLRS (ou synchronisez l'UID de votre radio) et appuyez sur **Se connecter**.
3. Si votre profil pilote existe déjà dans SlapRF avec cette phrase d'appairage, appuyez sur **Continuer en tant que `<Pseudo>`** pour accéder à l'événement actif.
4. Si aucun profil dans SlapRF ne possède encore votre UID, l'écran affiche **Profil pilote pas encore dans SlapRF** et vous invite à demander à l'administrateur d'ajouter votre profil avec votre phrase d'appairage.
5. Dans l'app principale SlapRF, l'administrateur ouvre **Pilotes**, ajoute ou sélectionne votre pseudo, ouvre la fenêtre **SlapRF Link**, saisit votre **phrase d'appairage ExpressLRS**, puis clique sur **Enregistrer**.
6. Votre téléphone ou radio en attente détecte automatiquement la correspondance en une seconde (ou lorsque vous appuyez sur **Se connecter**) et vous permet de rejoindre l'événement.

## Appairer, changer, se déconnecter et désappairer

Chaque action du profil agit différemment sur votre session active, le stockage local de l'appareil et votre profil pilote sur le serveur :

| Action | Quand elle s'affiche | Liste de l'événement actif | Phrase / UID local de l'appareil | UID du profil sur le serveur |
| :--- | :--- | :--- | :--- | :--- |
| **Appairer** (`Pair`) | Mode ouvert (première connexion ou **Pas moi**) | Inchangée tant que vous n'avez pas rejoint l'événement | Enregistré sur l'appareil | Enregistre votre UID de 6 octets sur le profil pilote choisi |
| **Pas moi** (sur l'écran de confirmation) | Toujours à côté de `Continuer en tant que <Pseudo>` | Inchangée | Mode ouvert : conservé pour associer un autre emplacement. Mode authentifié : effacé pour qu'un autre pilote se connecte | Inchangé |
| **Changer** (`Switch`) | Onglet **Profil** avec Authentification **désactivée** | Vous retire de l'entraînement ou de la course active | Conservé sur l'appareil pour revenir rapidement | Conservé sur votre profil serveur |
| **Déconnexion** (`Sign out`) | Onglet **Profil** avec Authentification **activée** | Vous retire de l'entraînement ou de la course active | Effacé du stockage du navigateur (retour à l'écran de connexion) | Conservé sur votre profil serveur afin que votre identifiant reste valide |
| **Désappairer** (`Unpair`) | Onglet **Profil** avec Authentification **désactivée** | Vous retire et libère votre canal VTX d'entraînement | Conservé sur le backpack radio ; retiré de la session active | **Effacé** de votre profil pilote sur le serveur SlapRF |

### Pourquoi Désappairer est masqué lorsque l'authentification est activée

En mode ouvert, les pilotes s'associent eux-mêmes à un pseudo : **Désappairer** leur permet de retirer leur UID ExpressLRS d'un profil s'ils ont choisi le mauvais pseudo ou prêté une radio.

Lorsque **Authentification** est activée, la phrase d'appairage ExpressLRS enregistrée sur le serveur constitue votre identifiant de connexion et l'auto-association est verrouillée. Effacer cet UID du serveur vous bloquerait l'accès à votre propre profil jusqu'à ce que l'administrateur ressaisisse manuellement votre phrase dans **Pilotes**. C'est pourquoi **Désappairer** est masqué en mode authentifié, tandis que **Déconnexion** ferme votre session sur l'appareil sans supprimer votre identifiant sur le serveur.

> [!IMPORTANT]
> Si vous avez déjà des manches dans une course active, appuyer sur **Changer**, **Déconnexion** ou **Désappairer** demande d'abord une confirmation. Quitter une course en cours déclare forfait pour vos manches restantes et vous marque **Non terminé (`DNC`)**.

## Rejoindre un événement actif

Les pilotes sur **Mobile Link** et **Radio Link** ne peuvent rejoindre un événement que lorsqu'une session d'entraînement ou une course est activement en cours sur le serveur :

- Si toutes les sessions du serveur sont en pause, non démarrées ou terminées, l'étape 3 affiche **Aucun événement actif** et attend que le directeur en lance ou en reprenne un.
- Dès que le directeur démarre ou reprend une session, l'écran passe automatiquement à **Rejoindre l'entraînement** ou **Rejoindre la course**.
- Les pilotes disposant du [rôle de directeur](../running-events-as-director/) sur une radio EdgeTX continuent de voir les sessions en pause ou en brouillon dans **Select Event** afin de pouvoir les ouvrir et les démarrer depuis la ligne de vol.
