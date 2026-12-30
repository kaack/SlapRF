---
title: Présentation
weight: 1
audience: [pilots, race_directors, practice_directors]
---

Lors de la plupart des entraînements et des courses de club, les pilotes volent un pack, retirent leurs lunettes et marchent jusqu'au PC portable de la table de chronométrage juste pour vérifier leurs temps au tour, voir quelle manche passe ensuite ou lancer la manche suivante.

**SlapRF Link** affiche SlapRF directement sur l'écran de la radio EdgeTX que vous avez déjà en main, ou sur le téléphone dans votre poche. Votre radio ou votre téléphone se connecte en Wi-Fi à l'application SlapRF sur la table : les pilotes s'inscrivent, rejoignent la file et consultent leurs tours depuis leur chaise, tandis que les directeurs de course pilotent tout l'événement depuis la ligne de vol.

Vous pouvez essayer les applications radio et téléphone directement dans votre navigateur sur [slaprf.link](https://slaprf.link) avec [slaprf.app](https://slaprf.app) ouvert dans un autre onglet, ou ouvrir plusieurs onglets [slaprf.link](https://slaprf.link) pour simuler plusieurs pilotes en même temps.

{{< tabs >}}
  {{< tab name="Radio Link (Radio EdgeTX)" >}}
  {{< themed-image light="/images/slaprf-setup-link.jpg" dark="/images/slaprf-setup-link-dark.jpg" alt="Configuration de contrôle radio SlapRF Link" >}}
  {{< /tab >}}
  {{< tab name="Mobile Link (Téléphone ou tablette)" >}}
  {{< themed-image light="/images/slaprf-setup-mobile-link.jpg" dark="/images/slaprf-setup-mobile-link-dark.jpg" alt="Configuration téléphone et tablette SlapRF Mobile Link" >}}
  {{< /tab >}}
{{< /tabs >}}

## Trois façons de se connecter

SlapRF Link fonctionne sur trois types d'équipement pilote :

- **Radio Link** : connecte les radios EdgeTX compatibles avec ExpressLRS intégré sur le Wi-Fi local pour lire ses tours, synchroniser son canal VTX et, pour les directeurs, lancer les manches depuis la ligne de départ.
- **Mobile Link** : ouvre les mêmes écrans pilote dans n'importe quel navigateur de téléphone sur le Wi-Fi de la piste. Idéal pour les invités, les pilotes sans radio compatible ou ceux qui préfèrent un écran plus grand aux stands.
- **Goggles Link** : envoie les signaux de départ, les temps au tour et les résultats d'arrivée directement sur l'OSD des lunettes HDZero via un Hub SlapRF connecté.

Un pilote peut utiliser les trois en même temps. SlapRF reconnaît chaque appareil grâce à la même phrase d'appairage ExpressLRS et les connecte tous au même profil pilote. Voir [Identité et appairage des pilotes](../authentication-and-pairing/).

## Comment tout fonctionne ensemble

Les radios ExpressLRS compatibles intègrent deux puces : la puce **ExpressLRS TX** et la puce **ELRS Backpack**. SlapRF Link utilise ces deux puces ensemble. Le flasheur radio met à jour les deux puces en un seul branchement USB tout en conservant votre phrase d'appairage et vos réglages ExpressLRS. Copiez l'application Lua sur votre carte SD, et votre radio se connecte directement à l'application SlapRF via le Wi-Fi local.

```mermaid
flowchart LR
    subgraph FlightLine["Ligne de vol"]
        Radio["<b>Votre radio EdgeTX</b><br/>Connexion pilote &amp; contrôle course"]
        Phone["<b>Votre téléphone</b><br/>Mobile Link"]
    end

    subgraph Bench["Table de chronométrage"]
        App["<b>Application SlapRF</b><br/>Téléphone, tablette ou PC"]
    end

    subgraph Track["Piste FPV"]
        Gates["<b>Chronos de porte</b><br/>Départ / Arrivée &amp; partiels"]
    end

    Radio <-->|"Wi-Fi local"| App
    Phone <-->|"Wi-Fi local"| App
    App <-->|"BLE, Wi-Fi, USB ou PoE"| Gates
```

## Pour les pilotes : s'inscrire et suivre ses tours

Chaque pilote apporte sa radio sur la piste. L'application Lua transforme cette radio en écran de stands personnel et en borne d'inscription autonome :

{{< themed-image light="/images/slaprf-link-pilot-screen.jpg" dark="/images/slaprf-link-pilot-screen-dark.jpg" alt="Vue pilote My Practice dans l'application Lua EdgeTX" >}}

- **Connexion automatique** : votre radio possède déjà sa propre phrase d'appairage ExpressLRS. Quand vous ouvrez l'application Lua, SlapRF reconnaît votre radio et vous connecte automatiquement à votre profil pilote.
- **Inscription autonome** : consultez la session d'entraînement ou la course active directement sur votre radio et inscrivez-vous depuis votre chaise.
- **Retour immédiat sur vos tours** : entendez vos temps au tour annoncés par le haut-parleur de votre radio en vol, puis posez-vous, désarmez et regardez votre écran pour revoir chaque tour de votre pack avec votre record personnel.
- **Programme des manches et file de vol** : vérifiez votre prochaine manche et votre canal vidéo attribué. Marquez-vous **Prêt** pour indiquer au directeur de course qu'il peut vous placer, ou entrez directement dans la file pendant une qualification ouverte de type ZippyQ depuis votre radio.
- **Synchronisation VTX en un geste** : envoyez votre canal vidéo de course directement depuis l'application Lua vers votre drone.

Les pilotes sans radio compatible disposent des mêmes écrans dans le navigateur de leur téléphone avec [Mobile Link](../pilot-companion/).

## Pour les directeurs de course : gérer la piste depuis la ligne de départ

Organiser une course bloque souvent une personne derrière un ordinateur toute la journée. Avec l'application Lua, le directeur de course peut laisser le PC sur la table, rester sur la ligne de vol, voler ses propres manches et gérer le programme directement depuis sa radio :

{{< themed-image light="/images/slaprf-link-director-screen.jpg" dark="/images/slaprf-link-director-screen-dark.jpg" alt="Vue directeur de contrôle de manche dans l'application Lua EdgeTX" >}}

- Démarrez, mettez en pause ou arrêtez les sessions d'entraînement et les manches depuis les plots de départ.
- Lancez le décompte de départ d'un simple basculement d'interrupteur dès que tous les pilotes sont prêts.
- Validez les arrivées de manche et faites avancer le tableau vers la manche suivante.

## Ce dont vous avez besoin

| Prérequis | Détails |
| :--- | :--- |
| Radio | Une [radio EdgeTX compatible](../supported-radios/) avec ExpressLRS intégré, incluant les modèles récents à grand écran couleur et les radios monochromes à écran suffisamment grand comme la RadioMaster Boxer. Non requise pour Mobile Link. |
| Téléphone | Tout téléphone Android ou iOS avec un navigateur à jour, pour Mobile Link. |
| Wi-Fi local | Tout réseau Wi-Fi `2.4 GHz` partagé avec l'appareil qui exécute l'application SlapRF (partage de connexion mobile, point d'accès PC, Wi-Fi domestique ou Wi-Fi de l'événement). |
| Première installation | Environ 3 minutes dans votre navigateur avec le [flasheur radio](../flashing-and-installation/) et un câble USB-C de données. Mobile Link ne nécessite aucune installation. |

## Étapes suivantes

{{< cards cols="2" >}}
  {{< card link="../pilot-link-settings" title="Réglages et Pilot Link" icon="adjustments" subtitle="Activez Goggles Link, Radio Link et Mobile Link, puis gérez les pilotes connectés." >}}
  {{< card link="../supported-radios" title="Radios compatibles" icon="device-mobile" subtitle="Vérifiez quelles radios EdgeTX couleur tactiles et monochromes fonctionnent avec SlapRF Link." >}}
  {{< card link="../flashing-and-installation" title="Flashage et installation" icon="lightning-bolt" subtitle="Flashez les puces ExpressLRS TX et Backpack de votre radio et chargez l'app Lua depuis votre navigateur." >}}
  {{< card link="../first-time-setup" title="Première configuration" icon="wifi" subtitle="Connectez votre radio EdgeTX ou votre téléphone au Wi-Fi de la piste et associez votre profil pilote." >}}
  {{< card link="../running-events-as-director" title="Diriger des événements" icon="flag" subtitle="Attribuez des directeurs, ouvrez des sessions depuis la ligne de vol et basculez entre vue Directeur et vue Pilote." >}}
  {{< card link="../mobile-link-guide" title="Utiliser Mobile Link" icon="cursor-click" subtitle="Connectez-vous depuis un téléphone et découvrez chaque écran d'entraînement et de course." >}}
{{< /cards >}}
