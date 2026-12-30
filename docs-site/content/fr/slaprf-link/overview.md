---
title: Présentation
linkTitle: Présentation
description: Découvrez comment les pilotes se connectent avec leur radio EdgeTX ou leur téléphone, rejoignent la file, consultent leurs tours et gèrent les sessions depuis la ligne de vol.
weight: 1
---

Lors de la plupart des sessions d'entraînement et courses de club, les pilotes vident un pack, retirent leurs lunettes et marchent jusqu'à l'ordinateur de la table de chronométrage juste pour voir leurs temps au tour, vérifier la prochaine manche ou lancer la série suivante.

**SlapRF Link** affiche SlapRF directement sur l'écran de la radio EdgeTX que vous tenez déjà en main, ou sur le téléphone dans votre poche. Votre radio ou votre téléphone se connecte en Wi-Fi à l'app SlapRF posée sur la table : les pilotes s'inscrivent, rejoignent la file et consultent leurs tours depuis leur siège, tandis que les directeurs de course gèrent tout l'événement depuis la ligne de vol.

Vous pouvez essayer les apps radio et téléphone directement dans votre navigateur sur [slaprf.link](https://slaprf.link) en parallèle de [slaprf.app](https://slaprf.app) dans un autre onglet, ou ouvrir plusieurs onglets [slaprf.link](https://slaprf.link) pour simuler plusieurs pilotes simultanément.

{{< themed-image light="/images/slaprf-setup-link.jpg" dark="/images/slaprf-setup-link-dark.jpg" alt="Configuration de contrôle radio avec SlapRF Link" >}}

## Trois façons de se connecter

| Liaison | Appareil | Idéal pour |
| :--- | :--- | :--- |
| **Radio Link** | Radio EdgeTX avec ExpressLRS intégré | Les pilotes qui veulent leurs tours, l'état des manches et la synchronisation VTX sur la radio qu'ils tiennent en main, et les directeurs qui gèrent l'événement depuis la ligne de vol. |
| **Mobile Link** | Tout navigateur de téléphone sur le Wi-Fi du terrain | Les pilotes sans radio compatible, les invités et les pilotes qui veulent un plus grand écran aux stands. |
| **Goggles Link** | HDZero Goggles avec ExpressLRS Backpack | Les signaux de compte à rebours et les temps au tour dans l'OSD pendant le vol. |

Un pilote peut utiliser les trois en même temps. Chacune identifie le pilote avec la même phrase d'appairage ExpressLRS, donc toutes se connectent au même profil pilote. Consultez [Authentification et appairage des pilotes](../authentication-and-pairing/).

## Comment l'ensemble fonctionne

Les radios ExpressLRS compatibles intègrent deux puces : la puce **ExpressLRS TX** et la puce **ELRS Backpack**. SlapRF Link fait travailler ces deux puces ensemble. Le Flasheur Radio met à jour les deux puces en une seule passe USB tout en conservant votre phrase d'appairage et vos réglages ExpressLRS intacts. Copiez l'app Lua sur votre carte SD et votre radio se connecte directement à l'app SlapRF via le Wi-Fi local.

```mermaid
flowchart LR
    subgraph FlightLine["Ligne de vol"]
        Radio["<b>Votre radio EdgeTX</b><br/>Connexion pilote &amp; contrôle de course"]
        Phone["<b>Votre téléphone</b><br/>Mobile Link"]
    end

    subgraph Bench["Table de chronométrage"]
        App["<b>App SlapRF</b><br/>Téléphone, tablette ou PC"]
    end

    subgraph Track["Circuit FPV"]
        Gates["<b>Timers de porte</b><br/>Départ / arrivée &amp; partiels"]
    end

    Radio <-->|"Wi-Fi local"| App
    Phone <-->|"Wi-Fi local"| App
    App <-->|"BLE, Wi-Fi, USB ou PoE"| Gates
```

## Pour les pilotes : s'inscrire et suivre ses tours

Chaque pilote apporte sa radio en bord de piste. L'app Lua transforme cette radio en écran personnel de stands et d'inscription autonome :

{{< themed-image light="/images/slaprf-link-pilot-screen.jpg" dark="/images/slaprf-link-pilot-screen-dark.jpg" alt="Vue pilote My Practice dans l'app Lua EdgeTX" >}}

- **Connexion automatique** : Votre radio possède déjà sa propre phrase d'appairage ExpressLRS. À l'ouverture de l'app Lua, SlapRF reconnaît votre radio et vous connecte automatiquement à votre profil pilote.
- **Inscription autonome** : Visualisez la session d'entraînement ou la course active directement sur votre radio et rejoignez-la sans quitter votre siège.
- **Chronos instantanés** : Écoutez l'annonce vocale de vos temps au tour sur le haut-parleur de la radio en plein vol, puis posez-vous, désarmez et lisez sur votre écran chaque tour de votre pack à côté de votre record personnel (`PB`).
- **Programme des manches et file de ligne de vol** : Consultez votre prochaine manche et votre canal vidéo attribué. Indiquez que vous êtes prêt avec `Ready` pour prévenir le directeur de course, ou placez-vous directement dans la file lors d'une qualification ouverte de type ZippyQ depuis votre radio.
- **Synchronisation du canal vidéo en un geste** : Envoyez le canal vidéo attribué pour la course directement depuis l'app Lua vers votre drone avec `Sync VTX`.

Les pilotes sans radio compatible obtiennent les mêmes écrans dans un navigateur de téléphone avec [Mobile Link](../pilot-companion/).

## Pour les directeurs de course : piloter la piste depuis la ligne de départ

Organiser une course bloque souvent une personne derrière la table de l'ordinateur toute la journée. Avec l'app Lua, le directeur de course laisse l'ordinateur sur la table, reste sur la ligne de vol, vole ses propres manches et gère le déroulement directement depuis sa radio :

{{< themed-image light="/images/slaprf-link-director-screen.jpg" dark="/images/slaprf-link-director-screen-dark.jpg" alt="Vue de contrôle des manches du directeur de course dans l'app Lua EdgeTX" >}}

- Lancez, mettez en pause ou arrêtez les sessions d'entraînement et les manches de course depuis les plots de départ.
- Déclenchez le compte à rebours de départ d'un coup d'interrupteur dès que tous les pilotes sont prêts.
- Validez l'arrivée des manches et faites avancer le tableau vers la manche suivante.

## Ce dont vous avez besoin

| Prérequis | Détails |
| :--- | :--- |
| Radio | Une [radio EdgeTX compatible](../supported-radios/) avec ExpressLRS intégré, y compris les radios récentes à grand écran couleur et les radios monochromes dotées d'un écran suffisant comme la RadioMaster Boxer. Inutile pour Mobile Link. |
| Téléphone | Tout téléphone Android ou iOS avec un navigateur à jour, pour Mobile Link. |
| Wi-Fi local | Tout réseau Wi-Fi `2.4 GHz` partagé avec l'appareil exécutant l'app SlapRF, comme un partage de connexion mobile ou PC, un Wi-Fi domestique ou le Wi-Fi de l'événement. |
| Première installation | Environ 3 minutes dans votre navigateur web avec le [Flasheur Radio](../flashing-and-installation/) et un câble USB-C de données. Mobile Link ne demande aucune installation. |

## Étapes suivantes

{{< cards cols="2" >}}
  {{< card link="../pilot-link-settings" title="Réglages et Lien pilote" icon="adjustments" subtitle="Activez chaque liaison et surveillez les pilotes connectés." >}}
  {{< card link="../supported-radios" title="Radios compatibles" icon="device-mobile" subtitle="Vérifiez quelles radios EdgeTX tactiles couleur et monochromes fonctionnent avec SlapRF Link." >}}
  {{< card link="../flashing-and-installation" title="Flash et installation" icon="lightning-bolt" subtitle="Flashez les puces ExpressLRS TX et Backpack de votre radio et installez l'app Lua depuis votre navigateur." >}}
  {{< card link="../first-time-setup" title="Configuration initiale" icon="wifi" subtitle="Connectez-vous au Wi-Fi local et associez votre radio à votre profil pilote." >}}
  {{< card link="../running-events-as-director" title="Gérer un événement comme directeur" icon="flag" subtitle="Attribuez des directeurs, ouvrez des sessions depuis la ligne de vol et basculez entre la vue directeur et la vue pilote." >}}
  {{< card link="../mobile-link-guide" title="Utiliser Mobile Link" icon="cursor-click" subtitle="Connectez-vous depuis un téléphone et découvrez chaque écran Entraînement et Course." >}}
{{< /cards >}}
