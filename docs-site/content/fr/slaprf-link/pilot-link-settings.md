---
title: Réglages et Pilot Link
weight: 2
audience: [race_directors, practice_directors]
---

SlapRF Link offre aux pilotes trois moyens de rester connectés à la table de chronométrage depuis la ligne de vol :

- **Goggles Link** envoie les décomptes de départ, les temps au tour et les résultats d'arrivée directement sur l'OSD des lunettes HDZero via un Hub SlapRF connecté.
- **Radio Link** connecte les radios EdgeTX exécutant l'application Lua SlapRF Link sur le Wi-Fi local afin que les pilotes s'inscrivent, choisissent leur canal et entendent leurs temps au tour, et que les directeurs de course lancent les manches depuis la ligne de départ.
- **Mobile Link** permet aux pilotes d'ouvrir les mêmes écrans d'inscription, de canaux, de file et de tours dans le navigateur de leur téléphone en scannant un code QR sur le Wi-Fi de la piste.

Vous pouvez activer une seule de ces liaisons ou utiliser les trois en même temps.

## Activer les liaisons souhaitées

Ouvrez **Réglages -> SlapRF Link** dans l'application principale SlapRF. Chaque liaison dispose de son propre interrupteur :

- **Activer Goggles Link** : envoie les mises à jour OSD en direct aux lunettes HDZero appairées. Nécessite un Hub SlapRF connecté. Voir [Chronométrage OSD](/docs/fr/journeys/osd-lap-timing/).
- **Activer Radio Link** : autorise la connexion des radios EdgeTX compatibles via le Wi-Fi local.
- **Activer Mobile Link** : permet aux pilotes d'ouvrir Mobile Link dans un navigateur mobile via le Wi-Fi local.

## Options partagées de la piste

Les autres réglages de **Réglages -> SlapRF Link** s'appliquent à toutes les liaisons activées :

- **Adresse IP du serveur** : affiche l'adresse réseau locale de l'application SlapRF. Partagez cette adresse avec les pilotes si la découverte automatique est bloquée sur le Wi-Fi de la piste.
- **Envoi du canal VTX** : détermine la puissance d'émission appliquée lorsque SlapRF envoie les canaux de manche aux radios et aux lunettes. Choisissez **Forcer 25 mW** pour imposer la puissance de course, ou **Garder la puissance VTX du pilote** pour ne modifier que le canal.
- **Autoriser l'auto-association des pilotes** : permet aux radios et téléphones non appairés de s'associer eux-mêmes à un profil pilote lors de la connexion. Lorsque l'[Authentification](/docs/fr/journeys/authentication/) est activée dans Réglages, l'auto-association se désactive automatiquement.

## Définir la phrase d'appairage de chaque pilote

SlapRF utilise une seule phrase d'appairage ExpressLRS par pilote pour identifier ses lunettes, sa radio et son téléphone.

1. Ouvrez **Pilotes** dans l'application principale SlapRF et cliquez sur l'icône **SlapRF Link** sur la ligne du pilote.
2. Saisissez la phrase d'appairage ExpressLRS du pilote.
3. Utilisez l'onglet **Lunettes** pour tester une bannière OSD, l'onglet **Radio** pour tester un envoi de canal VTX, et l'onglet **Rôles** pour attribuer le [rôle de directeur](../running-events-as-director/).
4. Cliquez sur **Enregistrer**.

> [!IMPORTANT]
> Les lunettes, la radio et le téléphone doivent partager la même phrase d'appairage. Si un pilote utilise une autre phrase sur ses lunettes, mettez-la à jour pour qu'elle corresponde à sa radio.

## La page de configuration Pilot Link

Dès que vous activez **Radio Link** ou **Mobile Link**, une page de configuration **Pilot Link** apparaît dans la barre latérale de l'application principale SlapRF. Ouvrez-la à la table de chronométrage pour voir qui est connecté, afficher le code QR de Mobile Link et joindre les pilotes sur la ligne de vol.

- **Voir les appareils connectés** : chaque ligne pilote affiche une icône radio, une icône téléphone ou les deux, ainsi que son pseudo, son canal vidéo et son état de connexion en direct.
- **Envoyer une alerte vibrante** : déclenche une courte alerte sur la radio du pilote ou un son de vibration sur son téléphone.
- **Envoyer un message** : transmet un court texte de 36 caractères maximum. Le message reste affiché sur l'écran du pilote jusqu'à ce qu'il appuie sur **Bien reçu**.
- **Diffuser à tous** : envoie un même message à toutes les radios et tous les téléphones connectés simultanément.
- **Afficher le code QR Mobile Link** : cliquez sur le bouton **QR Mobile Link** en bas à gauche de la page de configuration pour que les pilotes puissent scanner le code avec leur téléphone.

> [!NOTE]
> SlapRF retient les vibrations, les messages et les déconnexions à distance jusqu'à l'atterrissage et au désarmement du pilote, afin qu'aucune alerte ne le distraie en vol.

## Connecter les pilotes sur la piste

Une fois vos liaisons activées, invitez les pilotes à rejoindre le même réseau Wi-Fi local ou partage de connexion que votre ordinateur de chronométrage :

- **Radios EdgeTX** : les pilotes connectent leur radio au Wi-Fi `2.4 GHz` de la piste et ouvrent l'application Lua **SlapRF Link**. Leurs radios détectent SlapRF automatiquement. Si votre routeur bloque la découverte automatique, communiquez l'**Adresse IP du serveur** affichée dans **Réglages -> SlapRF Link**.
- **Téléphones et tablettes** : ouvrez la page de configuration **Pilot Link** et cliquez sur **QR Mobile Link** en bas à gauche. Les pilotes sur le Wi-Fi de la piste scannent ce code QR avec l'appareil photo de leur téléphone pour ouvrir Mobile Link dans leur navigateur et se connecter immédiatement.

Pour comprendre l'isolation sur le Wi-Fi de la piste, la connexion mobile sans ELRS et les écrans externes avec `-lan`, consultez [Wi-Fi de Piste et Accès Réseau](../track-wifi-and-access/). Pour les étapes côté pilote sur radio comme sur téléphone, consultez [Première configuration](../first-time-setup/).
