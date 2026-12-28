---
title: Architecture et modes
weight: 1
---

SlapRF sépare le logiciel de chronométrage installé sur votre téléphone ou ordinateur portable des petits capteurs `5.8 GHz` placés sur les portes. Le matériel sur la piste reste ainsi simple et abordable, tout en offrant un contrôle complet de la course depuis la table des pilotes.

## Vue d'ensemble du système

Chaque timer de porte écoute les signaux vidéo `5.8 GHz` actifs des drones et transmet l'intensité du signal à votre téléphone ou ordinateur portable. L'application SlapRF filtre ce signal en direct, détecte les passages de porte, calcule les temps au tour et les partiels, prononce les annonces vocales et enregistre vos sessions.

```mermaid
flowchart LR
    subgraph Bench["Table des pilotes"]
        App["<b>SlapRF App</b><br/>Téléphone ou portable"]
    end

    subgraph Track["Piste FPV"]
        H1["<b>Hub</b><br/>Porte départ / arrivée"]
        T1["<b>Spoke 1</b><br/>Porte partielle"]
        T2["<b>Autres Spokes</b><br/>Jusqu'à 6 portes partielles"]
    end

    App <-->|"BLE, Wi-Fi, USB ou PoE"| H1
    H1 <-->|"2.4 GHz<br/>Sans fil"| T1
    H1 <-->|"2.4 GHz<br/>Sans fil"| T2
```

## Modes de connexion du Hub

Chaque piste SlapRF utilise un timer principal **Hub** connecté à votre téléphone ou ordinateur portable, ainsi que jusqu'à 6 timers **Spoke** optionnels sur d'autres portes pour mesurer les partiels. Tous les modes Hub prennent en charge les tours sur porte unique et les partiels multi-portes, et tous les Spokes exécutent le même firmware quel que soit le mode Hub choisi.

Changez d'onglet ci-dessous pour comparer la connexion de chaque mode Hub :

{{< tabs >}}
  {{< tab name="Mode Bluetooth" >}}
  Le mode Bluetooth supprime tous les câbles entre la piste et la table des pilotes tout en laissant votre téléphone ou ordinateur connecté à son réseau Wi-Fi ou mobile habituel.

  Placez un Hub sur batterie au niveau de la porte départ / arrivée et connectez-vous en Bluetooth depuis votre téléphone, tablette ou ordinateur portable. Les timers Spoke optionnels placés sur les autres portes se relient au Hub sans fil.

  {{< themed-image light="/images/slaprf-setup-ble.jpg" dark="/images/slaprf-setup-ble-dark.jpg" alt="Mode Bluetooth SlapRF" >}}

  | Caractéristique | Mode Bluetooth |
  | :--- | :--- |
  | Option du flasheur | `Bluetooth` |
  | Liaison hôte | Bluetooth LE |
  | Fréquence de balayage Hub | `50 Hz` |
  | Fréquence de balayage Spoke | `100 Hz` |
  | Cartes compatibles | Les 6 cartes timer DIY |
  | Alimentation du Hub | Batterie ou batterie externe USB |
  | Emplacement du Hub | Porte départ / arrivée |
  | Portes max. sur piste | Jusqu'à `7` |
  | Accès Internet | Actif via le Wi-Fi habituel ou les données mobiles |
  | Délai de liaison | `15-20 ms` |
  {{< /tab >}}
  {{< tab name="Mode point d'accès Wi-Fi" >}}
  Le mode point d'accès Wi-Fi fait fonctionner le Hub sans fil sur la porte départ / arrivée à la fréquence maximale de `100 Hz`, sans routeur de terrain.

  Flashez le Hub avec **Create Hotspot** dans le [Flasheur de firmware](../../hardware/flashing/) et alimentez-le sur la porte départ / arrivée. Connectez votre appareil au point d'accès Wi-Fi du timer, ouvrez **Réseau**, sélectionnez **`SlapRF (Wi-Fi)`** et appuyez sur **Connecter**.

  {{< themed-image light="/images/slaprf-setup-wifi-ap.jpg" dark="/images/slaprf-setup-wifi-ap-dark.jpg" alt="Mode point d'accès Wi-Fi SlapRF" >}}

  | Caractéristique | Mode point d'accès Wi-Fi |
  | :--- | :--- |
  | Option du flasheur | `Create Hotspot` |
  | Liaison hôte | Point d'accès `2.4 GHz` du timer |
  | Fréquence de balayage Hub | `100 Hz` |
  | Fréquence de balayage Spoke | `100 Hz` |
  | Cartes compatibles | Les 6 cartes timer DIY |
  | Alimentation du Hub | Batterie ou batterie externe USB |
  | Emplacement du Hub | Porte départ / arrivée, portée `10-15 m` |
  | Portes max. sur piste | Jusqu'à `7` |
  | Accès Internet | Hors ligne sur les appareils Wi-Fi uniquement |
  | Délai de liaison | `8-20 ms` |
  {{< /tab >}}
  {{< tab name="Mode réseau Wi-Fi" >}}
  Le mode réseau Wi-Fi connecte le Hub à un routeur Wi-Fi `2.4 GHz` existant afin que votre téléphone, tablette ou ordinateur conserve l'accès au réseau local et à Internet.

  Flashez le Hub avec **Join Wi-Fi Network** dans le [Flasheur de firmware](../../hardware/flashing/), saisissez vos identifiants Wi-Fi et alimentez-le sur la porte départ / arrivée. Depuis un appareil connecté à ce même routeur, ouvrez **Réseau**, sélectionnez **`SlapRF (Wi-Fi)`** et appuyez sur **Connecter**.

  {{< themed-image light="/images/slaprf-setup-wifi-sta.jpg" dark="/images/slaprf-setup-wifi-sta-dark.jpg" alt="Mode réseau Wi-Fi SlapRF" >}}

  | Caractéristique | Mode réseau Wi-Fi |
  | :--- | :--- |
  | Option du flasheur | `Join Wi-Fi Network` |
  | Liaison hôte | Routeur Wi-Fi `2.4 GHz` partagé |
  | Fréquence de balayage Hub | `100 Hz` |
  | Fréquence de balayage Spoke | `100 Hz` |
  | Cartes compatibles | Les 6 cartes timer DIY |
  | Alimentation du Hub | Batterie ou batterie externe USB |
  | Emplacement du Hub | Porte départ / arrivée, à portée du routeur |
  | Portes max. sur piste | Jusqu'à `7` |
  | Accès Internet | Actif via le routeur Wi-Fi partagé |
  | Délai de liaison | `8-20 ms` |
  {{< /tab >}}
  {{< tab name="Mode USB" >}}
  Le mode USB relie directement le Hub à votre ordinateur portable ou appareil Android via un câble de données USB-C pour obtenir le délai le plus faible possible.

  Votre ordinateur portable ou appareil Android alimente le Hub par USB sans batterie supplémentaire. Placez des timers Spoke sur batterie aux portes de la piste, ou installez le Hub directement sur la porte départ / arrivée si votre câble USB est assez long.

  {{< themed-image light="/images/slaprf-setup.jpg" dark="/images/slaprf-setup-dark.jpg" alt="Mode USB SlapRF" >}}

  | Caractéristique | Mode USB |
  | :--- | :--- |
  | Option du flasheur | `USB cable` |
  | Liaison hôte | Câble de données USB-C filaire |
  | Fréquence de balayage Hub | `100 Hz` |
  | Fréquence de balayage Spoke | `100 Hz` |
  | Cartes compatibles | Les 6 cartes timer DIY |
  | Alimentation du Hub | Alimenté par le port USB hôte |
  | Emplacement du Hub | Table des pilotes ou porte départ / arrivée |
  | Portes max. sur piste | Jusqu'à `7` |
  | Accès Internet | Actif via le Wi-Fi, l'Ethernet ou la 4G/5G de l'hôte |
  | Délai de liaison | `< 0.2 ms` |
  {{< /tab >}}
  {{< tab name="Mode réseau PoE" >}}
  Le mode réseau PoE transporte à la fois l'alimentation et l'Ethernet filaire jusqu'à `100 m` vers la porte départ / arrivée sur un seul câble réseau.

  Flashez une carte `Waveshare ESP32-P4-NANO-WIFI6-DB-KIT-B` en tant que Hub **Ethernet** et alimentez-la depuis un [switch PoE](../../hardware/poe-ethernet/) installé à la table des pilotes. La porte départ / arrivée n'a besoin d'aucune batterie, et les timers Spoke optionnels se connectent sans fil depuis les autres portes.

  {{< themed-image light="/images/slaprf-setup-poe.jpg" dark="/images/slaprf-setup-poe-dark.jpg" alt="Mode PoE SlapRF" >}}

  | Caractéristique | Mode réseau PoE |
  | :--- | :--- |
  | Option du flasheur | `Ethernet` |
  | Liaison hôte | Ethernet PoE filaire `100 Mbps` |
  | Fréquence de balayage Hub | `100 Hz` |
  | Fréquence de balayage Spoke | `100 Hz` |
  | Cartes compatibles | `Waveshare ESP32-P4-NANO-WIFI6-DB-KIT-B` |
  | Alimentation du Hub | Câble Ethernet PoE `802.3af` |
  | Emplacement du Hub | Porte départ / arrivée, câble jusqu'à `100 m` |
  | Portes max. sur piste | Jusqu'à `7` |
  | Accès Internet | Actif via le Wi-Fi hôte ou le routeur LAN |
  | Délai de liaison | `< 0.5 ms` |
  {{< /tab >}}
{{< /tabs >}}

Consultez [Balayage radio et TDMA](../../timing-accuracy/radio-sweeps/) pour visualiser de manière interactive le partage du temps radio entre la détection vidéo `5.8 GHz` et la liaison sans fil `2.4 GHz`. Pendant cette même fenêtre `2.4 GHz`, le Hub peut aussi transmettre les temps au tour en direct et les changements de canal VTX directement aux lunettes des pilotes et aux radios ExpressLRS ; voir [Chronos dans l'OSD](../../journeys/osd-lap-timing/) et [Contrôle VTX en course](../../journeys/vtx-control/).

> [!TIP]
> **Quel mode choisir ?**
> - **Bluetooth** : mise en place sans fil la plus rapide sur téléphone ou tablette, sans changer de réseau Wi-Fi.
> - **Wi-Fi** : mesure sans fil à `100 Hz` sur la porte départ / arrivée. Utilisez **Create Hotspot** en plein champ, ou **Join Wi-Fi Network** lorsqu'un routeur `2.4 GHz` est disponible.
> - **USB ou PoE** : idéal pour les pistes permanentes et les courses officielles où l'alimentation filaire et la latence minimale priment.
