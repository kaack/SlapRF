---
title: Réglages et Pilot Link
weight: 2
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
- **Sécurité des alertes en vol** : retient les vibrations, les messages et les déconnexions à distance jusqu'au désarmement du pilote, afin qu'aucune alerte ne le distraie en vol.
- **Autoriser l'auto-association des pilotes** : permet aux radios et téléphones non appairés de s'associer eux-mêmes à un profil pilote lors de la connexion. Lorsque **Authentification** est activée dans Réglages, l'auto-association se désactive automatiquement.

## Définir la phrase d'appairage de chaque pilote

SlapRF utilise une seule phrase d'appairage ExpressLRS par pilote pour identifier ses lunettes, sa radio et son téléphone.

1. Ouvrez **Pilotes** dans l'application principale SlapRF et cliquez sur l'icône **SlapRF Link** sur la ligne du pilote.
2. Saisissez la phrase d'appairage ExpressLRS du pilote ou son UID de 6 octets.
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

> [!TIP]
> Laissez **Sécurité des alertes en vol** activée pendant les courses afin que les vibrations et les messages attendent l'atterrissage et le désarmement du pilote.

## Accès réseau réservé aux pilotes

Lorsque **Radio Link** ou **Mobile Link** est activé, SlapRF ouvre automatiquement un accès réservé aux pilotes sur le réseau Wi-Fi local. Les pilotes sur le Wi-Fi de la piste peuvent ouvrir Mobile Link à l'adresse `/fly/` et récupérer leurs données radio et leurs temps au tour, tandis que les écrans du directeur de course restent privés sur l'ordinateur de chronométrage.

Si un pilote supprime `/fly/` de l'adresse du navigateur, SlapRF le redirige immédiatement vers Mobile Link. L'accès complet à distance à l'application directeur reste désactivé tant que vous n'activez pas le partage LAN complet.
