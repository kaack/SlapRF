---
title: Identité et appairage des pilotes
weight: 3
audience: [pilots, race_directors, practice_directors]
---

SlapRF identifie chaque pilote sur **Goggles Link**, **Radio Link** et **Mobile Link** à l'aide d'une seule **phrase d'appairage ExpressLRS**.

## Comment SlapRF identifie les pilotes

Chaque pilote ExpressLRS choisit déjà une phrase d'appairage pour sa liaison radio. SlapRF utilise cette même phrase pour associer l'équipement du pilote à son profil sur le serveur de chronométrage :

- Une seule phrase d'appairage ExpressLRS relie les lunettes HDZero, la radio EdgeTX et le navigateur du téléphone ou de la tablette au même profil pilote.
- Comme la radio et le téléphone partagent cette phrase d'appairage, un pilote peut garder **Radio Link** et **Mobile Link** connectés à son profil en même temps.
- Les pilotes doivent configurer la même phrase d'appairage sur leur radio et sur leurs lunettes afin que les annonces OSD de **Goggles Link** et les envois de canal **Sync VTX** parviennent à leur équipement.

> [!TIP]
> Lors des sessions ouvertes, les pilotes qui ne volent pas en ExpressLRS peuvent saisir n'importe quelle phrase personnelle de 6 caractères ou plus dans **Mobile Link** pour s'inscrire et suivre leurs tours sur leur téléphone. **Goggles Link** et **Sync VTX** nécessitent une véritable phrase d'appairage ExpressLRS.

## Appairage en mode ouvert (par défaut)

Par défaut, SlapRF fonctionne en **mode ouvert** pour les soirées d'entraînement en libre-service et les courses de club conviviales. Les pilotes appairent eux-mêmes leur radio ou leur téléphone lors de leur première connexion :

1. Ouvrez **SlapRF Link** sur votre radio EdgeTX ou ouvrez **Mobile Link** dans le navigateur de votre téléphone.
2. Chargez votre phrase d'appairage depuis la radio, ou saisissez votre phrase d'appairage sur votre téléphone et touchez **Continuer**.
3. Si SlapRF possède déjà un profil associé à votre phrase d'appairage, touchez **Continuer en tant que `<Pseudo>`**.
4. S'il s'agit de votre première visite, sélectionnez **Existant** pour choisir votre pseudo dans la liste, ou **Créer un profil** pour ajouter un nouveau profil pilote, puis confirmez avec **Continuer en tant que `<Pseudo>`**.

### Gérer votre profil appairé

Une fois appairé en mode ouvert, vous pouvez gérer quel pilote est actif sur votre radio ou votre téléphone :

- **Pas moi** (sur l'écran de confirmation `Continuer en tant que <Pseudo>`) : permet de sélectionner ou d'appairer un autre profil pilote sur cet appareil.
- **Changer** (dans l'onglet **Profil**) : vous retire de l'entraînement ou de la course active tout en conservant votre phrase d'appairage associée à votre profil pilote pour la prochaine fois.
- **Dissocier** (dans l'onglet **Profil**) : vous retire de la session, libère votre canal vidéo d'entraînement et supprime votre phrase d'appairage de ce profil pilote dans SlapRF. Utilisez **Dissocier** si vous avez choisi le mauvais pseudo ou prêté votre radio à un autre pilote.

> [!IMPORTANT]
> Si vous avez déjà des manches dans une course active, toucher **Changer** ou **Dissocier** demande d'abord une confirmation. Quitter une course en cours déclare forfait pour vos manches restantes et vous marque **Non terminé (`DNC`)**.

## Rejoindre un événement actif

Une fois votre profil pilote confirmé, vous rejoignez la session en cours sur la piste :

- Lorsqu'une session d'entraînement ou une course est en cours, touchez **Rejoindre l'entraînement** ou **Rejoindre la course**.
- Lorsque toutes les sessions sur le serveur sont en pause ou non démarrées, l'écran patiente sur **Aucune épreuve active** et se met à jour automatiquement dès que le directeur de course démarre une session.
- Les pilotes disposant du [rôle de directeur](../running-events-as-director/) sur une radio EdgeTX peuvent également ouvrir les sessions en pause ou en brouillon depuis **Select Event** pour les démarrer depuis la ligne de vol.

## Mode ouvert ou mode authentifié

SlapRF propose deux modes d'accès selon l'organisation de l'événement :

- **Mode ouvert (par défaut)** : les pilotes appairent eux-mêmes leurs appareils, choisissent ou créent leur pseudo et s'inscrivent en autonomie. Les organisateurs peuvent aussi désactiver **Autoriser l'auto-association des pilotes** dans **Réglages -> SlapRF Link** s'ils préfèrent attribuer les profils à la table de chronométrage sans activer de compte administrateur complet.
- **Mode authentifié** : conçu pour les courses encadrées et les réseaux Wi-Fi publics. Un identifiant et un mot de passe administrateur protègent l'application principale SlapRF, l'appairage en libre-service se désactive automatiquement et les pilotes se connectent à l'aide de la phrase d'appairage ExpressLRS enregistrée sur leur profil pilote par le directeur de course.

Pour les événements encadrés, consultez :

- **Pour les directeurs de course et organisateurs** : [Activer l'authentification](/docs/fr/journeys/authentication/)
- **Pour les pilotes** : [Se connecter avec l'authentification](../pilot-authentication/)
